/**
 * iCal 订阅源契约
 *
 * 日历 App 只认公历日期，农历订阅必须被展开成具体公历日；
 * 同时确认文本转义与 VALARM 的提前天数正确。
 */
import { Subscription } from '../../src/types';
import {
  escapeIcsText,
  toIcsDate,
  expandExpiryDates,
  buildCalendarEvents,
  buildIcs,
} from '../../src/utils/ical';

const base: Subscription = {
  id: 's1',
  name: 'Netflix',
  expiryDate: '2030-01-15T00:00:00.000Z',
  periodValue: 1,
  periodUnit: 'month',
  isActive: true,
  autoRenew: true,
  reminderDays: 7,
};

describe('iCal 工具', () => {
  it('转义 RFC 5545 特殊字符', () => {
    expect(escapeIcsText('a,b;c\\d\ne')).toBe('a\\,b\\;c\\\\d\\ne');
  });

  it('回车（CRLF 或单独 CR）不会残留在输出里', () => {
    expect(escapeIcsText('A\r\nB')).toBe('A\\nB');
    expect(escapeIcsText('A\rB')).toBe('A\\nB');
    expect(escapeIcsText('A\r\nB')).not.toContain('\r');
  });

  it('金额按订阅币种显示，没填币种时用基础货币', () => {
    const describe = (overrides: Partial<Subscription>, fallback?: string) =>
      buildCalendarEvents([{ ...base, price: 9.99, ...overrides }], 1, fallback)[0].description;

    expect(describe({ currency: 'USD' })).toContain('金额: USD 9.99');
    expect(describe({ currency: 'usd' })).toContain('金额: USD 9.99');
    expect(describe({ currency: 'CNY' })).toContain('金额: ¥9.99');
    expect(describe({}, 'CNY')).toContain('金额: ¥9.99');
    expect(describe({}, 'USD')).toContain('金额: USD 9.99');
    expect(describe({ currency: 'USD' })).not.toContain('¥');
  });

  it('日期转成 YYYYMMDD', () => {
    expect(toIcsDate('2030-01-15')).toBe('20300115');
  });

  it('公历订阅按月推进展开未来 3 次', () => {
    expect(expandExpiryDates(base, 3)).toEqual(['2030-01-15', '2030-02-15', '2030-03-15']);
  });

  it('公历订阅按天与按年推进', () => {
    expect(expandExpiryDates({ ...base, periodUnit: 'day', periodValue: 10 }, 3)).toEqual([
      '2030-01-15',
      '2030-01-25',
      '2030-02-04',
    ]);
    expect(expandExpiryDates({ ...base, periodUnit: 'year' }, 3)).toEqual([
      '2030-01-15',
      '2031-01-15',
      '2032-01-15',
    ]);
  });

  it('非法到期日返回空数组，不抛出异常', () => {
    expect(expandExpiryDates({ ...base, expiryDate: 'not-a-date' }, 3)).toEqual([]);
  });

  it('月末到期日连续推进保持在月末，不漂到下月初', () => {
    expect(expandExpiryDates({ ...base, expiryDate: '2026-01-31T00:00:00.000Z' }, 5)).toEqual([
      '2026-01-31',
      '2026-02-28',
      '2026-03-31',
      '2026-04-30',
      '2026-05-31',
    ]);
  });

  it('闰日按年推进钳到 2 月 28 日', () => {
    expect(expandExpiryDates({ ...base, expiryDate: '2028-02-29T00:00:00.000Z', periodUnit: 'year' }, 2)).toEqual([
      '2028-02-29',
      '2029-02-28',
    ]);
  });

  it('停用的订阅不进日历事件', () => {
    expect(buildCalendarEvents([{ ...base, isActive: false }], 3)).toEqual([]);
  });

  it('农历订阅被换算成公历具体日期', () => {
    const events = buildCalendarEvents(
      [{ ...base, useLunar: true, periodUnit: 'year', periodValue: 1 }],
      3
    );
    expect(events).toHaveLength(3);
    // 农历的变化幅度接近一年但不等于公历同日，关键是能产出合法公历日期
    for (const event of events) {
      expect(event.startDate).toMatch(/^\d{4}-\d{2}-\d{2}$/);
    }
    expect(events[0].startDate).toBe('2030-01-15');
  });

  it('生成标准 VCALENDAR，含 VALARM 与提前天数', () => {
    const ics = buildIcs(
      [{ uid: 's1@test', summary: 'Netflix 到期', description: '金额: ¥29', startDate: '2030-01-15', reminderDays: 7 }],
      '订阅提醒'
    );
    expect(ics).toContain('BEGIN:VCALENDAR\r\n');
    expect(ics).toContain('VERSION:2.0');
    expect(ics).toContain('DTSTART;VALUE=DATE:20300115');
    expect(ics).toContain('TRIGGER:-P7D');
    expect(ics).toContain('SUMMARY:Netflix 到期');
    expect(ics.trimEnd().endsWith('END:VCALENDAR')).toBe(true);
  });

  it('事件按到期日排序，0 天提醒仍产出当天 VALARM', () => {
    const events = [
      { uid: 'b', summary: 'B', description: '', startDate: '2031-01-01', reminderDays: 0 },
      { uid: 'a', summary: 'A', description: '', startDate: '2030-01-01', reminderDays: 0 },
    ];
    const ics = buildIcs(events);
    expect(ics.indexOf('UID:a')).toBeLessThan(ics.indexOf('UID:b'));
    expect(ics).toContain('TRIGGER:-P0D');
  });
});
