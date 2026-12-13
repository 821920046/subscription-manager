/**
 * 精确提醒调度器（单例 Durable Object）
 *
 * 原始实现靠"每分钟 cron 醒来看看是不是提醒时刻"，一天 1440 次唤醒里 99.8% 无事可做。
 * 这里把"下一次该在什么时候醒来"记在 Durable Object 里，用 `setAlarm()` 在精确时刻唤醒，
 * 唤醒次数降到每天 = 配置的提醒时段数（通常 1–3 次）。
 *
 * 自愈：Worker 侧还有每小时一次 cron 心跳，检查 alarm 是否还在；丢了就重算，
 * 因此 alarm 异常不会直接导致漏提醒。真正的发送幂等由 `reminder:sent:<日期>:<时刻>` 保证。
 */

import { Env } from '../types';
import { jsonResponse } from '../middleware/security';
import { getConfig } from '../utils/config';
import { readSlots } from '../utils/reminderTimes';
import { nextReminderInstant } from '../utils/timezone';
import { runReminderCheck } from './reminder';
import { SubscriptionService } from './subscription';
import { CONFIG } from '../config/constants';

const SCHEDULE_KEY = 'schedule';
/** 单例名：单管理员的订阅提醒只有一个调度器 */
export const SCHEDULER_NAME = 'reminder-scheduler';

interface ScheduleState {
  nextAt: number | null;
  nextSlot: string | null;
  updatedAt: number;
}

const EMPTY_STATE: ScheduleState = { nextAt: null, nextSlot: null, updatedAt: 0 };

export class ReminderScheduler implements DurableObject {
  constructor(
    private readonly state: DurableObjectState,
    private readonly env: Env
  ) {}

  async fetch(request: Request): Promise<Response> {
    const path = new URL(request.url).pathname;

    switch (path) {
      case '/status': {
        return jsonResponse(await this.readState());
      }
      case '/reschedule': {
        // 配置或订阅变化后调用：先处理"此刻已到点但还没发"的情况，再排下一次
        return jsonResponse(await this.reconcile());
      }
      case '/heartbeat': {
        // 每小时 cron 调用：只做自愈，不主动补发（补发由 alarm 窗口负责）
        return jsonResponse(await this.heartbeat());
      }
      case '/run': {
        const result = await runReminderCheck(this.env, { logPrefix: '[手动]' });
        await this.reschedule(Date.now());
        return jsonResponse(result);
      }
      default:
        return jsonResponse({ error: 'not found' }, 404);
    }
  }

  async alarm(): Promise<void> {
    const now = Date.now();
    const state = await this.readState();
    const scheduledSlot = state.nextSlot || undefined;

    try {
      await runReminderCheck(this.env, {
        slot: scheduledSlot,
        logPrefix: '[alarm]',
      });
    } catch (error) {
      // 发送失败不能连带把下一次 alarm 也弄丢，否则提醒会永久停摆。
      // runReminderCheck 会释放本次时刻的幂等标记，心跳/重排可以安全重试。
      console.error('[alarm] 提醒执行失败，等待心跳重试:', error);
    } finally {
      await this.reschedule(now);
    }
  }

  private async readState(): Promise<ScheduleState> {
    const stored = await this.state.storage.get<ScheduleState>(SCHEDULE_KEY);
    return stored ?? EMPTY_STATE;
  }

  /** 重算并设置下一次 alarm；没有可用时刻时清空 alarm。 */
  private async reschedule(afterMs: number): Promise<ScheduleState> {
    const slots = await this.resolveSlots();
    const config = await getConfig(this.env);
    const timezone = config.timezone || 'UTC';

    const next = slots.length > 0 ? nextReminderInstant(slots, timezone, afterMs) : null;

    if (!next) {
      await this.state.storage.deleteAlarm();
      const cleared: ScheduleState = { nextAt: null, nextSlot: null, updatedAt: Date.now() };
      await this.state.storage.put(SCHEDULE_KEY, cleared);
      return cleared;
    }

    await this.state.storage.setAlarm(next.at);
    const nextState: ScheduleState = {
      nextAt: next.at,
      nextSlot: next.slot,
      updatedAt: Date.now(),
    };
    await this.state.storage.put(SCHEDULE_KEY, nextState);
    return nextState;
  }

  /**
   * 自愈：alarm 缺失（未初始化 / 已丢失 / 已到点未触发）时补跑并重算。
   *
   * 三种情况：
   * 1. 下次 alarm 在未来 → 无事可做
   * 2. 已到点且仍在补发窗口内 → 补跑一次（幂等标记会拦住重复发送）
   * 3. 未初始化或 alarm 完全丢失 → 用 cron 间隔作为窗口补跑一次，再重排。
   *    这一步是必要的：首次部署后到第一个整点心跳之间没有 alarm，
   *    若期间正好有提醒时刻，不补跑就会漏掉那一次。
   */
  private async heartbeat(): Promise<{ healed: boolean; ran: boolean; state: ScheduleState }> {
    const now = Date.now();
    const state = await this.readState();
    // 必须检查 DO 里真正安装的 alarm，不能只看 state。
    // 旧实现只比较 state.nextAt：alarm 丢失但 nextAt 仍在未来时会一直误判为健康，
    // 心跳永远不重设，提醒就此静默停摆。
    const installedAlarm = await this.state.storage.getAlarm();

    if (state.nextAt !== null && state.nextAt > now) {
      if (installedAlarm === null || Math.abs(installedAlarm - state.nextAt) > 1000) {
        await this.state.storage.setAlarm(state.nextAt);
        console.warn('[调度器] 检测到 alarm 丢失，已按 state 重设');
        return { healed: true, ran: false, state };
      }
      return { healed: false, ran: false, state };
    }

    if (state.nextAt !== null && now - state.nextAt <= CONFIG.REMINDER.CATCHUP_MS) {
      // 已到点但 alarm 没响（或正在响）：补跑一次，幂等标记会拦住重复发送
      const result = await runReminderCheck(this.env, {
        slot: state.nextSlot || undefined,
        logPrefix: '[心跳]',
      });
      const next = await this.reschedule(now);
      return { healed: true, ran: result.sent, state: next };
    }

    // 未初始化或 alarm 完全丢失：按 cron 间隔窗口补跑，避免漏掉刚部署时的提醒
    const result = await runReminderCheck(this.env, {
      slot: state.nextSlot || undefined,
      logPrefix: '[心跳]',
      windowMs: CONFIG.REMINDER.CRON_WINDOW_MS,
    });
    const next = await this.reschedule(now);
    return { healed: true, ran: result.sent, state: next };
  }

  /** 先补跑已到点的时刻，再排下一次。 */
  private async reconcile(): Promise<ScheduleState> {
    const now = Date.now();
    const state = await this.readState();

    if (
      state.nextAt !== null &&
      state.nextAt <= now &&
      now - state.nextAt <= CONFIG.REMINDER.CATCHUP_MS
    ) {
      await runReminderCheck(this.env, { slot: state.nextSlot || undefined, logPrefix: '[重排]' });
    }

    return this.reschedule(now);
  }

  /** 提醒时刻集合；KV 中缺失时按当前数据重建（写回 KV，供 cron 兜底路径复用）。 */
  private async resolveSlots(): Promise<string[]> {
    const kv = this.env.SUBSCRIPTIONS_KV;
    if (!kv) return [];
    const cached = await readSlots(kv);
    if (cached && cached.length > 0) return cached;

    return new SubscriptionService(this.env).syncReminderSlots();
  }
}

/** 取单例调度器 stub；未绑定 DO 时返回 null（自动退化为 cron 门控路径）。 */
export function getSchedulerStub(env: Env): DurableObjectStub | null {
  if (!env.REMINDER_SCHEDULER) return null;
  try {
    return env.REMINDER_SCHEDULER.get(env.REMINDER_SCHEDULER.idFromName(SCHEDULER_NAME));
  } catch (error) {
    console.error('[调度器] 获取 Durable Object 失败:', error);
    return null;
  }
}

/**
 * 通知调度器重排（配置/订阅变化后调用）。
 * 失败不影响主流程：alarm 仍会在旧时刻触发，心跳也会自愈。
 */
export async function requestReschedule(env: Env): Promise<void> {
  const stub = getSchedulerStub(env);
  if (!stub) return;
  try {
    await stub.fetch('https://scheduler/reschedule', { method: 'POST' });
  } catch (error) {
    console.error('[调度器] 重排失败（不影响主流程）:', error);
  }
}
