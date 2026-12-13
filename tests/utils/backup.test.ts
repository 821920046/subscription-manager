/**
 * 备份恢复的边界校验
 *
 * 关键不变量：
 * 1) 任何一条订阅非法 → 整份备份拒绝，不写半截数据；
 * 2) 密钥类配置永不进入恢复白名单，防止备份泄露接管会话。
 */
import { parseBackup, RESTORABLE_CONFIG_KEYS } from '../../src/utils/backup';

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
