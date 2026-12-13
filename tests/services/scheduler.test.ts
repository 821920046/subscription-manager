/**
 * 精确调度器（Durable Object）测试
 *
 * 验证 P2 的核心不变量：
 * 1. 排程：reschedule 必须把 alarm 设到"下一个提醒时刻"，而不是固定周期
 * 2. 自愈：alarm 丢失或已到点未响时，心跳能补跑 / 重排，不漏提醒
 * 3. 优雅退化：DO 未绑定时 getSchedulerStub 返回 null，调用方静默跳过
 *
 * Durable Object 运行时本身不可在单测里实例化，这里用一个最小的 state 假实现，
 * 保留 storage.get / put / getAlarm / setAlarm / deleteAlarm 五个被用到的能力。
 */

import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';

const mocks = vi.hoisted(() => ({
  runReminderCheck: vi.fn(),
  syncReminderSlots: vi.fn(),
  getConfig: vi.fn(),
}));

vi.mock('../../src/utils/config', () => ({ getConfig: mocks.getConfig }));

vi.mock('../../src/services/reminder', () => ({ runReminderCheck: mocks.runReminderCheck }));

vi.mock('../../src/services/subscription', () => ({
  SubscriptionService: function MockSubscriptionService() {
    return { syncReminderSlots: mocks.syncReminderSlots };
  },
}));

import {
  ReminderScheduler,
  getSchedulerStub,
  requestReschedule,
  SCHEDULER_NAME,
} from '../../src/services/scheduler';
import { Env } from '../../src/types';
import { CONFIG } from '../../src/config/constants';

const MINUTE = 60 * 1000;
const HOUR = 60 * MINUTE;

/** 上海 2026-01-02 07:00；下一个 08:00 提醒 == 2026-01-02T00:00Z */
const NOW = Date.parse('2026-01-01T23:00:00Z');
const NEXT_0800 = Date.parse('2026-01-02T00:00:00Z');

function createFakeState() {
  const store = new Map<string, unknown>();
  let alarmAt: number | null = null;

  return {
    store,
    getAlarm: () => alarmAt,
    storage: {
      async get(key: string) {
        return store.get(key) ?? undefined;
      },
      async put(key: string, value: unknown) {
        store.set(key, value);
      },
      async getAlarm() {
        return alarmAt;
      },
      async deleteAlarm() {
        alarmAt = null;
      },
      async setAlarm(at: number) {
        alarmAt = at;
      },
    },
  };
}

function createMockKV(initial?: Record<string, string>) {
  const store = new Map<string, string>(Object.entries(initial ?? {}));
  return {
    store,
    async get(key: string) {
      return store.get(key) ?? null;
    },
    async put(key: string, value: string) {
      store.set(key, value);
    },
    async delete(key: string) {
      store.delete(key);
    },
  };
}

function makeScheduler(kv: ReturnType<typeof createMockKV>) {
  const state = createFakeState();
  const env = { SUBSCRIPTIONS_KV: kv } as unknown as Env;
  const scheduler = new ReminderScheduler(
    state as unknown as DurableObjectState,
    env
  );
  return { scheduler, state, env };
}

function call(scheduler: ReminderScheduler, path: string): Promise<Response> {
  return scheduler.fetch(new Request(`https://scheduler${path}`, { method: 'POST' }));
}

describe('ReminderScheduler', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.useFakeTimers();
    vi.setSystemTime(NOW);

    mocks.getConfig.mockResolvedValue({
      timezone: 'Asia/Shanghai',
      reminderTimes: ['08:00'],
      showLunarGlobal: false,
      enabledNotifiers: [],
    });
    mocks.runReminderCheck.mockResolvedValue({
      ran: true,
      reason: 'sent',
      dueSlots: ['08:00'],
      matched: 1,
      sent: true,
    });
    mocks.syncReminderSlots.mockResolvedValue(['08:00']);
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  describe('排程', () => {
    it('/reschedule 应把 alarm 设到下一个提醒时刻', async () => {
      const { scheduler, state } = makeScheduler(createMockKV({ 'reminder:times': '["08:00"]' }));

      const res = await call(scheduler, '/reschedule');
      const body = (await res.json()) as { nextAt: number; nextSlot: string };

      expect(body.nextAt).toBe(NEXT_0800);
      expect(body.nextSlot).toBe('08:00');
      expect(state.getAlarm()).toBe(NEXT_0800);
    });

    it('多个时刻时应选最近的一个', async () => {
      mocks.getConfig.mockResolvedValue({
        timezone: 'Asia/Shanghai',
        reminderTimes: ['20:00', '09:00'],
        showLunarGlobal: false,
        enabledNotifiers: [],
      });
      const { scheduler, state } = makeScheduler(
        createMockKV({ 'reminder:times': '["09:00","20:00"]' })
      );

      await call(scheduler, '/reschedule');

      // 上海 09:00 == 01:00Z，早于 20:00
      expect(state.getAlarm()).toBe(Date.parse('2026-01-02T01:00:00Z'));
    });

    it('门控集合缺失时应按当前数据重建', async () => {
      const kv = createMockKV();
      const { scheduler, state } = makeScheduler(kv);

      await call(scheduler, '/reschedule');

      expect(mocks.syncReminderSlots).toHaveBeenCalled();
      expect(state.getAlarm()).toBe(NEXT_0800);
    });

    it('没有可用时刻时应清除 alarm', async () => {
      mocks.syncReminderSlots.mockResolvedValue([]);
      const { scheduler, state } = makeScheduler(createMockKV());

      const res = await call(scheduler, '/reschedule');
      const body = (await res.json()) as { nextAt: number | null };

      expect(body.nextAt).toBeNull();
      expect(state.getAlarm()).toBeNull();
    });

    it('未绑定 KV 时不应抛错，只是排不出时刻', async () => {
      const state = createFakeState();
      const scheduler = new ReminderScheduler(
        state as unknown as DurableObjectState,
        {} as Env
      );

      const res = await call(scheduler, '/reschedule');

      expect(res.status).toBe(200);
      expect(state.getAlarm()).toBeNull();
    });
  });

  describe('alarm', () => {
    it('应按已排程的时刻触发并携带 nextSlot', async () => {
      const { scheduler } = makeScheduler(createMockKV({ 'reminder:times': '["08:00"]' }));
      await call(scheduler, '/reschedule');

      await scheduler.alarm();

      expect(mocks.runReminderCheck).toHaveBeenCalledTimes(1);
      expect(mocks.runReminderCheck.mock.calls[0][1]).toMatchObject({ slot: '08:00' });
    });

    it('触发后应排下一次（滚到次日）', async () => {
      const { scheduler, state } = makeScheduler(createMockKV({ 'reminder:times': '["08:00"]' }));
      await call(scheduler, '/reschedule');
      expect(state.getAlarm()).toBe(NEXT_0800);

      vi.setSystemTime(NEXT_0800);
      await scheduler.alarm();

      expect(state.getAlarm()).toBe(Date.parse('2026-01-03T00:00:00Z'));
    });

    it('发送抛错时仍必须排下一次 alarm，否则提醒永久停摆', async () => {
      const { scheduler, state } = makeScheduler(createMockKV({ 'reminder:times': '["08:00"]' }));
      await call(scheduler, '/reschedule');
      vi.setSystemTime(NEXT_0800);
      mocks.runReminderCheck.mockRejectedValueOnce(new Error('notification failed'));

      await expect(scheduler.alarm()).resolves.toBeUndefined();

      // alarm() 吞掉发送异常但照常重排，下一次心跳/报警不会依赖人工介入
      expect(state.getAlarm()).toBe(Date.parse('2026-01-03T00:00:00Z'));
    });
  });

  describe('心跳自愈', () => {
    it('下次 alarm 在未来时应直接返回，不重排也不补跑', async () => {
      const { scheduler, state } = makeScheduler(createMockKV({ 'reminder:times': '["08:00"]' }));
      await call(scheduler, '/reschedule');
      mocks.runReminderCheck.mockClear();

      const res = await call(scheduler, '/heartbeat');
      const body = (await res.json()) as { healed: boolean; ran: boolean };

      expect(body.healed).toBe(false);
      expect(body.ran).toBe(false);
      expect(mocks.runReminderCheck).not.toHaveBeenCalled();
      expect(state.getAlarm()).toBe(NEXT_0800);
    });

    it('state 指向未来但 alarm 实际丢失时应重设，不能一直误判为健康', async () => {
      const { scheduler, state } = makeScheduler(createMockKV({ 'reminder:times': '["08:00"]' }));
      await call(scheduler, '/reschedule');
      expect(state.getAlarm()).toBe(NEXT_0800);

      // 模拟 alarm 从 DO 中丢失，而 state.nextAt 仍在未来
      await state.storage.deleteAlarm();
      mocks.runReminderCheck.mockClear();

      const res = await call(scheduler, '/heartbeat');
      const body = (await res.json()) as { healed: boolean; ran: boolean };

      expect(body.healed).toBe(true);
      expect(body.ran).toBe(false);
      expect(mocks.runReminderCheck).not.toHaveBeenCalled();
      expect(state.getAlarm()).toBe(NEXT_0800);
    });

    it('已到点但 alarm 没响时应补跑一次（窗口内）', async () => {
      const { scheduler, state } = makeScheduler(createMockKV({ 'reminder:times': '["08:00"]' }));
      await call(scheduler, '/reschedule');

      // 模拟 alarm 迟到 5 分钟仍未触发
      vi.setSystemTime(NEXT_0800 + 5 * MINUTE);
      const res = await call(scheduler, '/heartbeat');
      const body = (await res.json()) as { healed: boolean; ran: boolean };

      expect(body.healed).toBe(true);
      expect(body.ran).toBe(true);
      expect(mocks.runReminderCheck.mock.calls[0][1]).toMatchObject({ slot: '08:00' });
      // 补跑后应排到次日
      expect(state.getAlarm()).toBe(Date.parse('2026-01-03T00:00:00Z'));
    });

    it('超出补发窗口的陈旧 alarm 应改用 cron 窗口补跑一次再重排', async () => {
      const { scheduler, state } = makeScheduler(createMockKV({ 'reminder:times': '["08:00"]' }));
      await call(scheduler, '/reschedule');
      mocks.runReminderCheck.mockClear();

      // 已经过去 1 小时，远超 CATCHUP_MS
      vi.setSystemTime(NEXT_0800 + HOUR);
      const res = await call(scheduler, '/heartbeat');
      const body = (await res.json()) as { healed: boolean };

      expect(body.healed).toBe(true);
      // 用 cron 间隔窗口补跑：宁可发得晚，也不漏
      expect(mocks.runReminderCheck).toHaveBeenCalledTimes(1);
      expect(mocks.runReminderCheck.mock.calls[0][1]).toMatchObject({
        slot: '08:00',
        windowMs: CONFIG.REMINDER.CRON_WINDOW_MS,
      });
      // 已错过 08:00，下一次应滚到次日
      expect(state.getAlarm()).toBe(Date.parse('2026-01-03T00:00:00Z'));
      expect(CONFIG.REMINDER.CATCHUP_MS).toBeLessThan(HOUR);
    });

    it('首次部署（未初始化）时应按 cron 窗口补跑，避免漏掉刚部署时的提醒', async () => {
      const { scheduler, state } = makeScheduler(createMockKV({ 'reminder:times': '["08:00"]' }));

      // 从未 reschedule 过，DO 存储里没有 nextAt
      const res = await call(scheduler, '/heartbeat');
      const body = (await res.json()) as { healed: boolean };

      expect(body.healed).toBe(true);
      expect(mocks.runReminderCheck).toHaveBeenCalledTimes(1);
      expect(mocks.runReminderCheck.mock.calls[0][1]).toMatchObject({
        windowMs: CONFIG.REMINDER.CRON_WINDOW_MS,
      });
      // 补跑后仍需把 alarm 排上
      expect(state.getAlarm()).toBe(NEXT_0800);
    });
  });

  describe('重排时的补跑', () => {
    it('已到点且在窗口内时应先补跑再重排', async () => {
      const { scheduler } = makeScheduler(createMockKV({ 'reminder:times': '["08:00"]' }));
      await call(scheduler, '/reschedule');
      mocks.runReminderCheck.mockClear();

      vi.setSystemTime(NEXT_0800 + 2 * MINUTE);
      await call(scheduler, '/reschedule');

      expect(mocks.runReminderCheck).toHaveBeenCalledTimes(1);
    });

    it('未到点时应只重排、不补跑', async () => {
      const { scheduler } = makeScheduler(createMockKV({ 'reminder:times': '["08:00"]' }));

      await call(scheduler, '/reschedule');

      expect(mocks.runReminderCheck).not.toHaveBeenCalled();
    });
  });

  describe('路由', () => {
    it('/status 未排程时应返回空状态', async () => {
      const { scheduler } = makeScheduler(createMockKV());

      const res = await call(scheduler, '/status');
      const body = (await res.json()) as { nextAt: number | null; nextSlot: string | null };

      expect(body.nextAt).toBeNull();
      expect(body.nextSlot).toBeNull();
    });

    it('/status 应回显已排程时刻', async () => {
      const { scheduler } = makeScheduler(createMockKV({ 'reminder:times': '["08:00"]' }));
      await call(scheduler, '/reschedule');

      const body = (await (await call(scheduler, '/status')).json()) as {
        nextAt: number;
        nextSlot: string;
      };

      expect(body.nextAt).toBe(NEXT_0800);
      expect(body.nextSlot).toBe('08:00');
    });

    it('/run 应手动执行一次提醒并重排', async () => {
      const { scheduler, state } = makeScheduler(createMockKV({ 'reminder:times': '["08:00"]' }));

      const res = await call(scheduler, '/run');

      expect(res.status).toBe(200);
      expect(mocks.runReminderCheck).toHaveBeenCalledTimes(1);
      expect(state.getAlarm()).toBe(NEXT_0800);
    });

    it('未知路径应返回 404', async () => {
      const { scheduler } = makeScheduler(createMockKV());

      const res = await call(scheduler, '/nope');

      expect(res.status).toBe(404);
    });
  });
});

describe('getSchedulerStub', () => {
  it('未绑定 Durable Object 时应返回 null（退化为 cron 门控路径）', () => {
    expect(getSchedulerStub({} as Env)).toBeNull();
  });

  it('已绑定时应按单例名取 stub', () => {
    const get = vi.fn(() => ({ id: 'stub' }));
    const idFromName = vi.fn(() => 'id-1');
    const env = {
      REMINDER_SCHEDULER: { get, idFromName },
    } as unknown as Env;

    const stub = getSchedulerStub(env);

    expect(idFromName).toHaveBeenCalledWith(SCHEDULER_NAME);
    expect(get).toHaveBeenCalledWith('id-1');
    expect(stub).toEqual({ id: 'stub' });
  });

  it('取 stub 抛错时应返回 null 而不是让请求失败', () => {
    const env = {
      REMINDER_SCHEDULER: {
        get: () => {
          throw new Error('boom');
        },
        idFromName: () => 'id-1',
      },
    } as unknown as Env;

    expect(getSchedulerStub(env)).toBeNull();
  });
});

describe('requestReschedule', () => {
  it('未绑定 DO 时应静默返回', async () => {
    await expect(requestReschedule({} as Env)).resolves.toBeUndefined();
  });

  it('应请求 /reschedule 端点', async () => {
    const fetchMock = vi.fn(async () => new Response('{}'));
    const env = {
      REMINDER_SCHEDULER: {
        get: () => ({ fetch: fetchMock }),
        idFromName: () => 'id-1',
      },
    } as unknown as Env;

    await requestReschedule(env);

    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(String(fetchMock.mock.calls[0][0])).toContain('/reschedule');
  });

  it('重排失败不应向调用方抛错', async () => {
    const env = {
      REMINDER_SCHEDULER: {
        get: () => ({
          fetch: async () => {
            throw new Error('network');
          },
        }),
        idFromName: () => 'id-1',
      },
    } as unknown as Env;

    await expect(requestReschedule(env)).resolves.toBeUndefined();
  });
});
