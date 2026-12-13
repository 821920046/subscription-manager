/**
 * 备份恢复的边界校验
 *
 * 关键不变量：
 * 1) 任何一条订阅非法 → 整份备份拒绝，不写半截数据；
 * 2) 密钥类配置永不进入恢复白名单，防止备份泄露接管会话。
 */
import { parseBackup, RESTORABLE_CONFIG_KEYS } from '../../src/utils/backup';
import { Subscription } from '../../src/types';

/** 订阅的全部落库字段（排除服务端计算的运行时字段），每项必填 */
type StoredKey = Exclude<keyof Subscription, 'daysRemaining' | 'cancelDue'>;
type FullSubscription = { [K in StoredKey]-?: NonNullable<Subscription[K]> };

function fullSubscription(): FullSubscription {
  return {
    id: 's1',
    name: 'Netflix',
    customType: '流媒体',
    country: '美国',
    phone: '13800000000',
    startDate: '2025-06-01T00:00:00.000Z',
    expiryDate: '2030-01-31T00:00:00.000Z',
    cancelByDate: '2030-01-25T00:00:00.000Z',
    periodValue: 1,
    periodUnit: 'month',
    price: 9.99,
    currency: 'USD',
    reminderDays: 7,
    dailyReminderTimes: ['08:00', '20:00'],
    notes: '家庭套餐',
    isActive: true,
    autoRenew: true,
    useLunar: false,
    weNotifyUserIds: 'u1',
    wechatBotKeys: 'k1',
    emailAddresses: 'a@b.com',
    createdAt: '2025-06-01T00:00:00.000Z',
    updatedAt: '2025-12-01T00:00:00.000Z',
  };
}

describe('parseBackup', () => {
  it('解析完整合法备份', () => {
    const raw = JSON.stringify({
      version: 1,
      exportedAt: '2026-01-01T00:00:00Z',
      subscriptions: [
        {
          id: 's1',
          name: 'Netflix',
          expiryDate: '2030-01-01T00:00:00Z',
          isActive: true,
          autoRenew: true,
          price: 29.9,
          periodValue: 1,
          periodUnit: 'month',
          reminderDays: 7,
          dailyReminderTimes: ['08:00', 'bad'],
        },
      ],
      config: { TIMEZONE: 'Asia/Shanghai', ENABLED_NOTIFIERS: ['bark'] },
    });
    const backup = parseBackup(raw);
    expect(backup).not.toBeNull();
    expect(backup!.subscriptions).toHaveLength(1);
    expect(backup!.subscriptions[0].dailyReminderTimes).toEqual(['08:00']);
    expect(backup!.config).toEqual({
      TIMEZONE: 'Asia/Shanghai',
      ENABLED_NOTIFIERS: ['bark'],
    });
  });

  it('任何一条订阅非法就整体拒绝', () => {
    const raw = JSON.stringify({
      version: 1,
      subscriptions: [
        { id: 's1', name: 'OK', expiryDate: '2030-01-01T00:00:00Z' },
        { id: 's2', name: '', expiryDate: '2030-01-01T00:00:00Z' },
      ],
    });
    expect(parseBackup(raw)).toBeNull();
  });

  it('重复 id 拒绝', () => {
    const item = { id: 's1', name: 'OK', expiryDate: '2030-01-01T00:00:00Z' };
    expect(parseBackup(JSON.stringify({ version: 1, subscriptions: [item, item] }))).toBeNull();
  });

  it('版本号不符或非法 JSON 拒绝', () => {
    expect(parseBackup('{bad')).toBeNull();
    expect(parseBackup('{"version":2,"subscriptions":[]}')).toBeNull();
  });

  it('导出再导入后，订阅的每个落库字段都原样保留', () => {
    const original = fullSubscription();
    const backup = parseBackup(
      JSON.stringify({ version: 1, exportedAt: 'x', subscriptions: [original] })
    );
    expect(backup!.subscriptions).toEqual([original]);
  });

  it('币种不是三位代码时拒绝', () => {
    const original = { ...fullSubscription(), currency: '美金' };
    expect(parseBackup(JSON.stringify({ version: 1, subscriptions: [original] }))).toBeNull();
  });

  it('周期值不是正整数时拒绝（0、负数、小数会让自动续期循环卡死）', () => {
    for (const periodValue of [0, -1, 1.5]) {
      const original = { ...fullSubscription(), periodValue };
      expect(parseBackup(JSON.stringify({ version: 1, subscriptions: [original] }))).toBeNull();
    }
  });

  it('日期类字段是脏数据时拒绝', () => {
    for (const key of ['startDate', 'cancelByDate', 'createdAt', 'updatedAt'] as const) {
      const original = { ...fullSubscription(), [key]: 'not-a-date' };
      expect(parseBackup(JSON.stringify({ version: 1, subscriptions: [original] }))).toBeNull();
    }
  });

  it('密钥类配置键不在恢复白名单中', () => {
    const forbidden = [
      'JWT_SECRET',
      'THIRD_PARTY_TOKEN',
      'CALENDAR_TOKEN',
      'TOKEN_VALID_FROM',
      'ADMIN_PASSWORD',
      'RESEND_API_KEY',
    ];
    for (const key of forbidden) {
      expect(RESTORABLE_CONFIG_KEYS).not.toContain(key);
    }
    const raw = JSON.stringify({
      version: 1,
      subscriptions: [],
      config: { TIMEZONE: 'UTC', JWT_SECRET: 'stolen', ADMIN_PASSWORD: 'hacked' },
    });
    const backup = parseBackup(raw);
    expect(backup!.config).toEqual({ TIMEZONE: 'UTC' });
  });
});
