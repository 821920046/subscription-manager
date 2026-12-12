/**
 * 时区换算测试
 *
 * 覆盖 P2 精确调度的地基：把"某时区的墙上时间 HH:mm"换算回绝对时刻。
 * 这里刻意把期望值写成硬编码的 ISO 时刻，而不是用被测函数互推，
 * 否则算错了也测不出来。
 */

import { describe, it, expect } from 'vitest';
import {
  getZonedParts,
  getTimeZoneOffsetMs,
  zonedToUtc,
  currentSlot,
  zonedDateKey,
  nextInstantForSlot,
  nextReminderInstant,
  slotsWithinWindow,
} from '../../src/utils/timezone';

const HOUR = 60 * 60 * 1000;
const MINUTE = 60 * 1000;

describe('getZonedParts', () => {
  it('应把 UTC 时刻换算为指定时区的墙上时间', () => {
    // 2026-01-01T00:00Z == 上海 2026-01-01 08:00
    const p = getZonedParts(Date.UTC(2026, 0, 1, 0, 0, 0), 'Asia/Shanghai');
    expect(p).toEqual({ year: 2026, month: 1, day: 1, hour: 8, minute: 0, second: 0 });
  });

  it('跨日边界应落到正确的自然日', () => {
    // 2026-01-01T16:30Z == 上海 2026-01-02 00:30
    const p = getZonedParts(Date.UTC(2026, 0, 1, 16, 30, 0), 'Asia/Shanghai');
    expect(p.day).toBe(2);
    expect(p.hour).toBe(0);
    expect(p.minute).toBe(30);
  });

  it('应接受 Date 入参', () => {
    const p = getZonedParts(new Date(Date.UTC(2026, 5, 1, 4, 0, 0)), 'UTC');
    expect(p.hour).toBe(4);
    expect(p.month).toBe(6);
  });

  it('非法时区应回退到 UTC 而不是抛错', () => {
    const instant = Date.UTC(2026, 0, 1, 3, 4, 5);
    expect(getZonedParts(instant, 'Not/AZone')).toEqual({
      year: 2026,
      month: 1,
      day: 1,
      hour: 3,
      minute: 4,
      second: 5,
    });
  });
});

describe('getTimeZoneOffsetMs', () => {
  it('东八区应为 +8 小时', () => {
    expect(getTimeZoneOffsetMs(Date.UTC(2026, 0, 1, 0, 0), 'Asia/Shanghai')).toBe(8 * HOUR);
  });

  it('UTC 偏移应为 0', () => {
    expect(getTimeZoneOffsetMs(Date.UTC(2026, 0, 1, 0, 0), 'UTC')).toBe(0);
  });

  it('应正确反映夏令时切换（美东 2026-03-08 起进入 EDT）', () => {
    const beforeDst = Date.UTC(2026, 2, 7, 12, 0); // EST：UTC-5
    const afterDst = Date.UTC(2026, 2, 9, 12, 0); // EDT：UTC-4
    expect(getTimeZoneOffsetMs(beforeDst, 'America/New_York')).toBe(-5 * HOUR);
    expect(getTimeZoneOffsetMs(afterDst, 'America/New_York')).toBe(-4 * HOUR);
  });
});

describe('zonedToUtc', () => {
  it('应把墙上时间换算为绝对时刻', () => {
    expect(zonedToUtc(2026, 1, 1, 8, 0, 'Asia/Shanghai')).toBe(Date.UTC(2026, 0, 1, 0, 0));
    expect(zonedToUtc(2026, 1, 1, 0, 0, 'UTC')).toBe(Date.UTC(2026, 0, 1, 0, 0));
  });

  it('夏令时切换前后应按各自的偏移量换算', () => {
    // 2026-03-07 09:00 EST(-5) => 14:00Z
    expect(zonedToUtc(2026, 3, 7, 9, 0, 'America/New_York')).toBe(Date.UTC(2026, 2, 7, 14, 0));
    // 2026-03-08 09:00 EDT(-4) => 13:00Z
    expect(zonedToUtc(2026, 3, 8, 9, 0, 'America/New_York')).toBe(Date.UTC(2026, 2, 8, 13, 0));
  });

  it('day 溢出应自然进位到下个月', () => {
    // 2026-01-32 等价于 2026-02-01
    expect(zonedToUtc(2026, 1, 32, 0, 0, 'UTC')).toBe(Date.UTC(2026, 1, 1, 0, 0));
  });
});

describe('currentSlot / zonedDateKey', () => {
  it('currentSlot 应给出该时区的 HH:mm', () => {
    expect(currentSlot('Asia/Shanghai', Date.UTC(2026, 0, 1, 0, 5))).toBe('08:05');
    expect(currentSlot('Asia/Shanghai', Date.UTC(2026, 0, 1, 16, 0))).toBe('00:00');
  });

  it('zonedDateKey 应按时区取自然日', () => {
    // 同一绝对时刻，在 UTC 与上海属于不同的自然日
    const instant = Date.UTC(2026, 0, 1, 16, 30);
    expect(zonedDateKey('UTC', instant)).toBe('2026-01-01');
    expect(zonedDateKey('Asia/Shanghai', instant)).toBe('2026-01-02');
  });
});

describe('nextInstantForSlot', () => {
  it('应返回严格晚于基准时刻的下一次触发', () => {
    const after = Date.UTC(2026, 0, 1, 7, 0);
    expect(nextInstantForSlot('08:00', 'UTC', after)).toBe(Date.UTC(2026, 0, 1, 8, 0));
  });

  it('基准时刻正好等于触发时刻时应顺延到次日', () => {
    const after = Date.UTC(2026, 0, 1, 8, 0);
    expect(nextInstantForSlot('08:00', 'UTC', after)).toBe(Date.UTC(2026, 0, 2, 8, 0));
  });

  it('应按配置时区而非 UTC 计算', () => {
    // 上海 08:00 == 00:00Z；基准取 2025-12-31T23:00Z（上海 07:00）
    const after = Date.UTC(2025, 11, 31, 23, 0);
    expect(nextInstantForSlot('08:00', 'Asia/Shanghai', after)).toBe(Date.UTC(2026, 0, 1, 0, 0));
  });

  it('非法时刻应返回 null', () => {
    expect(nextInstantForSlot('24:00', 'UTC', Date.now())).toBeNull();
    expect(nextInstantForSlot('8:00', 'UTC', Date.now())).toBeNull();
  });
});

describe('nextReminderInstant', () => {
  it('应在多个时刻中选出最近的一次', () => {
    const after = Date.UTC(2026, 0, 1, 9, 0);
    expect(nextReminderInstant(['08:00', '20:00'], 'UTC', after)).toEqual({
      at: Date.UTC(2026, 0, 1, 20, 0),
      slot: '20:00',
    });
  });

  it('全部时刻都已过去时应滚到次日最早的一个', () => {
    const after = Date.UTC(2026, 0, 1, 21, 0);
    expect(nextReminderInstant(['20:00', '08:00'], 'UTC', after)).toEqual({
      at: Date.UTC(2026, 0, 2, 8, 0),
      slot: '08:00',
    });
  });

  it('空集合应返回 null', () => {
    expect(nextReminderInstant([], 'UTC', Date.now())).toBeNull();
  });
});

describe('slotsWithinWindow', () => {
  const tz = 'UTC';
  const slot = '08:00';
  const at0800 = Date.UTC(2026, 0, 1, 8, 0);

  it('恰好到点应命中', () => {
    const hits = slotsWithinWindow([slot], tz, at0800, 10 * MINUTE);
    expect(hits).toEqual([{ slot, at: at0800 }]);
  });

  it('窗口内迟到应命中（alarm 迟到补发）', () => {
    const hits = slotsWithinWindow([slot], tz, at0800 + 5 * MINUTE, 10 * MINUTE);
    expect(hits).toHaveLength(1);
    expect(hits[0].at).toBe(at0800);
  });

  it('超出窗口不应命中', () => {
    expect(slotsWithinWindow([slot], tz, at0800 + 11 * MINUTE, 10 * MINUTE)).toEqual([]);
  });

  it('尚未到点不应命中', () => {
    expect(slotsWithinWindow([slot], tz, at0800 - MINUTE, 10 * MINUTE)).toEqual([]);
  });

  it('窗口跨日时应回溯到前一天的时刻', () => {
    // 上海 2026-01-02 00:05 == 2026-01-01T16:05Z；前一天 23:30 == 2026-01-01T15:30Z
    const now = Date.UTC(2026, 0, 1, 16, 5);
    const hits = slotsWithinWindow(['23:30'], 'Asia/Shanghai', now, 60 * MINUTE);
    expect(hits).toEqual([{ slot: '23:30', at: Date.UTC(2026, 0, 1, 15, 30) }]);
  });

  it('多个命中应按时间升序返回', () => {
    const hits = slotsWithinWindow(
      ['07:55', '08:00', '07:58'],
      tz,
      at0800 + MINUTE,
      10 * MINUTE
    );
    expect(hits.map((h) => h.slot)).toEqual(['07:55', '07:58', '08:00']);
  });

  it('非法时刻应被忽略', () => {
    expect(slotsWithinWindow(['25:00', '08:60'], tz, at0800, 10 * MINUTE)).toEqual([]);
  });
});
