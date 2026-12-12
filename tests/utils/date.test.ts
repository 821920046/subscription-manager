/**
 * 时区日期工具测试（验证时区感知的天数计算）
 */
import { describe, it, expect } from 'vitest';
import { dayDiffInTimezone, createDayDiffer } from '../../src/utils/date';

describe('dayDiffInTimezone', () => {
  it('应在不同时区下给出不同的自然日差', () => {
    const now = '2026-01-01T20:00:00Z'; // UTC: 1日 ; Asia/Shanghai: 2日 04:00
    const expiry = '2026-01-02T00:00:00Z'; // UTC: 2日 ; Asia/Shanghai: 2日 08:00
    expect(dayDiffInTimezone(expiry, now, 'Asia/Shanghai')).toBe(0);
    expect(dayDiffInTimezone(expiry, now, 'UTC')).toBe(1);
  });

  it('当天到期在配置时区下应为 0', () => {
    expect(dayDiffInTimezone('2026-07-03T15:00:00Z', '2026-07-03T09:17:00Z', 'Asia/Shanghai')).toBe(0);
  });

  it('已过期应为负数', () => {
    expect(dayDiffInTimezone('2026-06-30T00:00:00Z', '2026-07-03T00:00:00Z', 'UTC')).toBe(-3);
  });

  it('无效时区应回退而不抛错', () => {
    expect(typeof dayDiffInTimezone('2026-07-10T00:00:00Z', '2026-07-03T00:00:00Z', 'Not/AZone')).toBe('number');
  });
});

describe('createDayDiffer', () => {
  // 批量版本把 base 的时区换算提到循环外，这里保证它与逐条调用完全等价，
  // 否则「省 CPU」要以跨时区/夏令时算错天数为代价，是不可接受的。
  it('200 个日期的结果与逐条 dayDiffInTimezone 完全一致', () => {
    const base = '2026-07-03T09:17:00Z';
    const dates = Array.from({ length: 200 }, (_, i) =>
      new Date(Date.parse(base) + i * 86400000).toISOString()
    );
    const differ = createDayDiffer(base, 'Asia/Shanghai');
    dates.forEach((date) => {
      expect(differ(date)).toBe(dayDiffInTimezone(date, base, 'Asia/Shanghai'));
    });
  });

  it('跨夏令时切换仍然等价', () => {
    const base = '2026-03-08T06:30:00Z'; // 美国 2026-03-08 进入夏令时
    const dates = [
      '2026-03-07T06:30:00Z',
      '2026-03-08T06:30:00Z',
      '2026-03-09T06:30:00Z',
      '2026-11-01T06:30:00Z', // 结束夏令时
    ];
    const differ = createDayDiffer(base, 'America/New_York');
    dates.forEach((date) => {
      expect(differ(date)).toBe(dayDiffInTimezone(date, base, 'America/New_York'));
    });
  });
});
