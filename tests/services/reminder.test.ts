/**
 * 提醒执行器测试
 *
 * 关注三件事（P1 + P2 的核心不变量）：
 * 1. 门控：非提醒时刻必须零成本返回，不能去读订阅（省 KV 读）
 * 2. 二次过滤：全局时刻命中后，仍要按订阅自己的时段筛一遍（防误发）
 * 3. 幂等：同一 (本地日期, 时刻) 只发一次，alarm 与 cron 兜底共享同一把锁
 *
 * 通知发送与订阅查询全部 mock，只验证调度决策本身。
 */

import { describe, it, expect, beforeEach, vi } from 'vitest';

const mocks = vi.hoisted(() => ({
  checkExpiringSubscriptions: vi.fn(),
  getReminderSlots: vi.fn(),
  formatNotificationContent: vi.fn(() => 'CONTENT'),
  sendNotificationToAllChannels: vi.fn(async () => undefined),
  getConfig: vi.fn(),
}));

vi.mock('../../src/utils/config', () => ({ getConfig: mocks.getConfig }));

vi.mock('../../src/services/subscription', () => ({
  SubscriptionService: function MockSubscriptionService() {
    return {
      getReminderSlots: mocks.getReminderSlots,
      checkExpiringSubscriptions: mocks.checkExpiringSubscriptions,
    };
  },
}));

vi.mock('../../src/services/notification', () => ({
  formatNotificationContent: mocks.formatNotificationContent,
  sendNotificationToAllChannels: mocks.sendNotificationToAllChannels,
}));

import { runReminderCheck } from '../../src/services/reminder';
import { Env } from '../../src/types';

const MINUTE = 60 * 1000;

/** 上海时间（UTC+8）对应的绝对时刻，硬编码避免用被测逻辑自证 */
const SH_0700 = Date.parse('2026-01-01T23:00:00Z'); // 上海 2026-01-02 07:00
const SH_0800 = Date.parse('2026-01-02T00:00:00Z'); // 上海 2026-01-02 08:00
const SH_0805 = Date.parse('2026-01-02T00:05:00Z'); // 上海 2026-01-02 08:05
const SH_0820 = Date.parse('2026-01-02T00:20:00Z'); // 上海 2026-01-02 08:20
const SH_2000 = Date.parse('2026-01-02T12:00:00Z'); // 上海 2026-01-02 20:00

function createMockKV() {
  const store = new Map<string, string>();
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

function makeNotification(id: number, daysUntil: number, times: string[] = []) {
  return {
    subscription: {
      id,
      name: `sub-${id}`,
      expiryDate: '2026-01-05T00:00:00Z',
      isActive: true,
      dailyReminderTimes: times,
    },
    daysUntil,
    type: 'expiring' as const,
  };
}

describe('runReminderCheck', () => {
  let kv: ReturnType<typeof createMockKV>;
  let env: Env;

  beforeEach(() => {
    vi.clearAllMocks();
    kv = createMockKV();
    env = { SUBSCRIPTIONS_KV: kv } as unknown as Env;

    mocks.getConfig.mockResolvedValue({
      timezone: 'Asia/Shanghai',
      reminderTimes: ['08:00'],
      showLunarGlobal: false,
      enabledNotifiers: [],
    });
    mocks.getReminderSlots.mockResolvedValue(['08:00']);
    mocks.checkExpiringSubscriptions.mockResolvedValue({ notifications: [] });
  });

  describe('门控：非提醒时刻零成本返回', () => {
    it('未到提醒时刻应直接返回，且不查询订阅', async () => {
      const result = await runReminderCheck(env, { slots: ['08:00'], now: SH_0700 });

      expect(result.ran).toBe(false);
      expect(result.reason).toBe('not-a-reminder-time');
      expect(result.sent).toBe(false);
      // 关键：一次 KV 读都不该多花在订阅上
      expect(mocks.checkExpiringSubscriptions).not.toHaveBeenCalled();
      expect(mocks.sendNotificationToAllChannels).not.toHaveBeenCalled();
    });

    it('未命中时刻时不应写入任何幂等标记', async () => {
      await runReminderCheck(env, { slots: ['08:00'], now: SH_0700 });
      expect([...kv.store.keys()]).toEqual([]);
    });

    it('未显式传 slots 时应从订阅服务取门控集合', async () => {
      mocks.getReminderSlots.mockResolvedValue(['07:00']);
      const result = await runReminderCheck(env, { now: SH_0700 });

      expect(mocks.getReminderSlots).toHaveBeenCalled();
      expect(result.ran).toBe(true);
    });
  });

  describe('命中提醒时刻', () => {
    it('无到期订阅时应返回 no-expiring-subscription 且不发送', async () => {
      const result = await runReminderCheck(env, { slots: ['08:00'], now: SH_0800 });

      expect(result.ran).toBe(true);
      expect(result.reason).toBe('no-expiring-subscription');
      expect(result.dueSlots).toEqual(['08:00']);
      expect(result.sent).toBe(false);
      expect(mocks.sendNotificationToAllChannels).not.toHaveBeenCalled();
    });

    it('有到期订阅时应发送并按剩余天数升序排列', async () => {
      mocks.checkExpiringSubscriptions.mockResolvedValue({
        notifications: [makeNotification(1, 5), makeNotification(2, 1), makeNotification(3, 3)],
      });

      const result = await runReminderCheck(env, { slots: ['08:00'], now: SH_0800 });

      expect(result.reason).toBe('sent');
      expect(result.sent).toBe(true);
      expect(result.matched).toBe(3);
      expect(mocks.sendNotificationToAllChannels).toHaveBeenCalledTimes(1);

      const subscriptions = mocks.formatNotificationContent.mock.calls[0][0] as Array<{
        id: number;
        daysRemaining: number;
      }>;
      expect(subscriptions.map((s) => s.id)).toEqual([2, 3, 1]);
      // daysRemaining 应被回填，供通知模板渲染
      expect(subscriptions[0].daysRemaining).toBe(1);
    });
  });

  describe('幂等：同一时刻只发一次', () => {
    it('第二次同刻调用应返回 already-sent 且不重复发送', async () => {
      mocks.checkExpiringSubscriptions.mockResolvedValue({
        notifications: [makeNotification(1, 2)],
      });

      const first = await runReminderCheck(env, { slots: ['08:00'], now: SH_0800 });
      const second = await runReminderCheck(env, { slots: ['08:00'], now: SH_0800 });

      expect(first.reason).toBe('sent');
      expect(second.reason).toBe('already-sent');
      expect(second.sent).toBe(false);
      expect(mocks.sendNotificationToAllChannels).toHaveBeenCalledTimes(1);
    });

    it('幂等标记应落在 (本地日期, 时刻) 上并带 TTL', async () => {
      mocks.checkExpiringSubscriptions.mockResolvedValue({
        notifications: [makeNotification(1, 2)],
      });
      const putSpy = vi.spyOn(kv, 'put');

      await runReminderCheck(env, { slots: ['08:00'], now: SH_0800 });

      const markerKey = 'reminder:sent:2026-01-02:08:00';
      expect(kv.store.has(markerKey)).toBe(true);
      const markerPut = putSpy.mock.calls.find((c) => c[0] === markerKey);
      expect(markerPut).toBeDefined();
      expect(markerPut?.[2]).toEqual({ expirationTtl: expect.any(Number) });
    });

    it('发送阶段抛错应释放标记，让同一时刻可以被心跳安全重试', async () => {
      mocks.checkExpiringSubscriptions.mockResolvedValue({
        notifications: [makeNotification(1, 2)],
      });
      mocks.sendNotificationToAllChannels.mockRejectedValueOnce(new Error('boom'));
      const markerKey = 'reminder:sent:2026-01-02:08:00';

      await expect(
        runReminderCheck(env, { slots: ['08:00'], now: SH_0800 })
      ).rejects.toThrow('boom');
      expect(kv.store.has(markerKey)).toBe(false);

      const retry = await runReminderCheck(env, { slots: ['08:00'], now: SH_0800 });
      expect(retry.reason).toBe('sent');
      expect(mocks.sendNotificationToAllChannels).toHaveBeenCalledTimes(2);
    });

    it('不同日期的同一时刻应各自发送', async () => {
      mocks.checkExpiringSubscriptions.mockResolvedValue({
        notifications: [makeNotification(1, 2)],
      });

      await runReminderCheck(env, { slots: ['08:00'], now: SH_0800 });
      const nextDay = await runReminderCheck(env, { slots: ['08:00'], now: SH_0800 + 24 * 60 * MINUTE });

      expect(nextDay.reason).toBe('sent');
      expect(mocks.sendNotificationToAllChannels).toHaveBeenCalledTimes(2);
    });
  });

  describe('补发窗口', () => {
    it('alarm 迟到 5 分钟应仍在窗口内发送', async () => {
      mocks.checkExpiringSubscriptions.mockResolvedValue({
        notifications: [makeNotification(1, 2)],
      });

      const result = await runReminderCheck(env, { slots: ['08:00'], now: SH_0805 });

      expect(result.reason).toBe('sent');
      // 日期 key 应按原定触发时刻而非"现在"计算
      expect(kv.store.has('reminder:sent:2026-01-02:08:00')).toBe(true);
    });

    it('迟到超过窗口应视为未到点', async () => {
      const result = await runReminderCheck(env, {
        slots: ['08:00'],
        now: SH_0820,
        windowMs: 10 * MINUTE,
      });

      expect(result.reason).toBe('not-a-reminder-time');
      expect(mocks.checkExpiringSubscriptions).not.toHaveBeenCalled();
    });

    it('放宽窗口后同一迟到时刻应被补发（cron 兜底路径）', async () => {
      mocks.checkExpiringSubscriptions.mockResolvedValue({
        notifications: [makeNotification(1, 2)],
      });

      const result = await runReminderCheck(env, {
        slots: ['08:00'],
        now: SH_0820,
        windowMs: 60 * MINUTE,
      });

      expect(result.reason).toBe('sent');
    });
  });

  describe('二次过滤：订阅自己的提醒时段', () => {
    it('订阅自定义时段与本次待发时刻不符时不应发送', async () => {
      mocks.getConfig.mockResolvedValue({
        timezone: 'Asia/Shanghai',
        reminderTimes: ['08:00', '20:00'],
        showLunarGlobal: false,
        enabledNotifiers: [],
      });
      mocks.checkExpiringSubscriptions.mockResolvedValue({
        notifications: [makeNotification(1, 2, ['08:00'])],
      });

      // 20:00 命中全局门控，但该订阅只在 08:00 提醒
      const result = await runReminderCheck(env, {
        slots: ['08:00', '20:00'],
        now: SH_2000,
      });

      expect(result.reason).toBe('no-expiring-subscription');
      expect(result.matched).toBe(0);
      expect(mocks.sendNotificationToAllChannels).not.toHaveBeenCalled();
    });

    it('订阅自定义时段与本次待发时刻相符时应发送', async () => {
      mocks.getConfig.mockResolvedValue({
        timezone: 'Asia/Shanghai',
        reminderTimes: ['08:00', '20:00'],
        showLunarGlobal: false,
        enabledNotifiers: [],
      });
      mocks.checkExpiringSubscriptions.mockResolvedValue({
        notifications: [makeNotification(1, 2, ['20:00'])],
      });

      const result = await runReminderCheck(env, {
        slots: ['08:00', '20:00'],
        now: SH_2000,
      });

      expect(result.reason).toBe('sent');
      expect(result.matched).toBe(1);
    });

    it('订阅未配置自定义时段时应跟随全局时段', async () => {
      mocks.checkExpiringSubscriptions.mockResolvedValue({
        notifications: [makeNotification(1, 2, [])],
      });

      const result = await runReminderCheck(env, { slots: ['08:00'], now: SH_0800 });

      expect(result.reason).toBe('sent');
    });

    it('只应发送命中本次时刻的订阅，其余保持不发', async () => {
      mocks.getConfig.mockResolvedValue({
        timezone: 'Asia/Shanghai',
        reminderTimes: ['08:00', '20:00'],
        showLunarGlobal: false,
        enabledNotifiers: [],
      });
      mocks.checkExpiringSubscriptions.mockResolvedValue({
        notifications: [makeNotification(1, 2, ['08:00']), makeNotification(2, 4, ['20:00'])],
      });

      const result = await runReminderCheck(env, {
        slots: ['08:00', '20:00'],
        now: SH_2000,
      });

      expect(result.matched).toBe(1);
      const sent = mocks.formatNotificationContent.mock.calls[0][0] as Array<{ id: number }>;
      expect(sent.map((s) => s.id)).toEqual([2]);
    });
  });

  describe('alarm 显式指定时刻', () => {
    it('显式 slot 应优先于窗口内其它命中项', async () => {
      mocks.checkExpiringSubscriptions.mockResolvedValue({
        notifications: [makeNotification(1, 2)],
      });

      const result = await runReminderCheck(env, {
        slots: ['08:00', '08:05'],
        now: SH_0805,
        slot: '08:00',
        windowMs: 10 * MINUTE,
      });

      expect(result.dueSlots).toEqual(['08:00']);
      expect(kv.store.has('reminder:sent:2026-01-02:08:00')).toBe(true);
      expect(kv.store.has('reminder:sent:2026-01-02:08:05')).toBe(false);
    });
  });
});
