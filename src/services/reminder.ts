/**
 * 提醒执行器
 *
 * 定时任务（cron 兜底路径）与 Durable Object alarm（精确路径）共用同一套执行逻辑，
 * 差别只在"由谁在什么时刻叫醒我"。
 *
 * 幂等：每个 (本地日期, 时刻) 只允许发送一次，标记写进 KV 而不是 DO 存储，
 * 这样两条路径（alarm 与 cron 兜底）共享同一把锁，DO 存储被重建也不会重复发送。
 */

import { Env, Subscription } from '../types';
import { getConfig } from '../utils/config';
import { SubscriptionService } from './subscription';
import { formatNotificationContent, sendNotificationToAllChannels } from './notification';
import { zonedDateKey, slotsWithinWindow } from '../utils/timezone';
import { globalSlots, normalizeSlots } from '../utils/reminderTimes';
import { CONFIG } from '../config/constants';

export interface ReminderRunOptions {
  /** 指定触发时刻（alarm 已知自己为何而来）；缺省时按补发窗口推断 */
  slot?: string;
  /** 显式传入提醒时刻集合，避免重复读 KV */
  slots?: string[];
  /** 注入当前时刻，便于测试 */
  now?: number;
  /** 补发窗口（毫秒），默认 10 分钟；DO 未绑定时 cron 兜底放宽到 1 小时 */
  windowMs?: number;
  logPrefix?: string;
}

export interface ReminderRunResult {
  ran: boolean;
  reason: string;
  dueSlots: string[];
  matched: number;
  sent: boolean;
}

function sentMarkerKey(dateKey: string, slot: string): string {
  return `reminder:sent:${dateKey}:${slot}`;
}

/**
 * 抢占某个时刻的发送权。返回 true 表示本次调用负责发送。
 * KV 最终一致，极小概率两条路径同时抢占成功；实际只有 alarm 会准时触发，
 * cron 兜底为小时级，二者重叠概率可忽略，且重复发送的代价远低于漏发。
 */
async function claimSlot(env: Env, dateKey: string, slot: string): Promise<boolean> {
  if (!env.SUBSCRIPTIONS_KV) return true;
  const key = sentMarkerKey(dateKey, slot);
  const existing = await env.SUBSCRIPTIONS_KV.get(key);
  if (existing) return false;
  await env.SUBSCRIPTIONS_KV.put(key, new Date().toISOString(), {
    expirationTtl: CONFIG.REMINDER.SENT_MARKER_TTL,
  });
  return true;
}

/** 执行一次提醒检查：命中提醒时刻才读订阅、算日期、发通知。 */
export async function runReminderCheck(
  env: Env,
  options: ReminderRunOptions = {}
): Promise<ReminderRunResult> {
  const logPrefix = options.logPrefix || '[提醒]';
  const now = options.now ?? Date.now();
  const config = await getConfig(env);
  const timezone = config.timezone || 'UTC';
  const service = new SubscriptionService(env);

  const slots = options.slots ? normalizeSlots(options.slots) : await service.getReminderSlots();

  // 命中窗口内到点的时刻（含 alarm 迟到的情况）
  const windowMs = options.windowMs ?? CONFIG.REMINDER.CATCHUP_MS;
  const due = slotsWithinWindow(slots, timezone, now, windowMs);
  if (options.slot) {
    const explicit = due.find((d) => d.slot === options.slot);
    if (explicit) {
      due.length = 0;
      due.push(explicit);
    } else if (slots.includes(options.slot)) {
      // alarm 早于预定时刻触发（不应发生）时按原时刻处理
      due.push({ slot: options.slot, at: now });
    }
  }

  if (due.length === 0) {
    return { ran: false, reason: 'not-a-reminder-time', dueSlots: [], matched: 0, sent: false };
  }

  const claims: Array<{ dateKey: string; slot: string }> = [];
  for (const item of due) {
    const dateKey = zonedDateKey(timezone, item.at);
    if (await claimSlot(env, dateKey, item.slot)) claims.push({ dateKey, slot: item.slot });
  }
  if (claims.length === 0) {
    return {
      ran: true,
      reason: 'already-sent',
      dueSlots: due.map((d) => d.slot),
      matched: 0,
      sent: false,
    };
  }

  const pending = claims.map((c) => c.slot);
  try {
    const { notifications } = await service.checkExpiringSubscriptions();
    const fallbackSlots = globalSlots(config);

    // 每个订阅用自己的时段（未配置则用全局），再与本次待发时刻求交集
    const filtered = notifications.filter((n) => {
      const own = normalizeSlots(n.subscription.dailyReminderTimes || []);
      const effective = own.length > 0 ? own : fallbackSlots;
      return effective.some((slot) => pending.includes(slot));
    });

    if (filtered.length === 0) {
      return {
        ran: true,
        reason: 'no-expiring-subscription',
        dueSlots: pending,
        matched: 0,
        sent: false,
      };
    }

    filtered.sort((a, b) => a.daysUntil - b.daysUntil);
    const subscriptions: Subscription[] = filtered.map((n) => ({
      ...n.subscription,
      daysRemaining: n.daysUntil,
    }));

    const content = formatNotificationContent(subscriptions, config);
    await sendNotificationToAllChannels(
      '订阅到期提醒',
      content,
      config,
      env,
      `${logPrefix}[${pending.join(',')}]`,
      subscriptions
    );

    return {
      ran: true,
      reason: 'sent',
      dueSlots: pending,
      matched: subscriptions.length,
      sent: true,
    };
  } catch (error) {
    // 旧实现先写幂等标记再干活：中途任何 KV/网络异常都会让这一班提醒永久漏发。
    // 失败时释放本次占有的标记，让下一次心跳在同一窗口内安全重试。
    const kv = env.SUBSCRIPTIONS_KV;
    if (kv) {
      await Promise.allSettled(claims.map((c) => kv.delete(sentMarkerKey(c.dateKey, c.slot))));
    }
    throw error;
  }
}
