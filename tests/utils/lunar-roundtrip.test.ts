/**
 * 农历换算测试
 *
 * 重点守住两件事：
 * 1. O(1) 反算与原暴力实现完全等价（穷举全表 + 固定向量）
 * 2. 数据表真实边界是 1900-2049；越界必须返回 null，不能静默算错
 */
import { describe, it, expect } from 'vitest';
import {
  lunarCalendar,
  lunarBiz,
  LUNAR_MIN_YEAR,
  LUNAR_MAX_YEAR,
} from '../../src/utils/lunar';

/** 固定向量：公历 -> 农历，覆盖普通月、闰月、月末 */
const FIXED_VECTORS: Array<[number, number, number, number, number, number, boolean]> = [
  // [公历年, 月, 日, 农历年, 农历月, 农历日, 是否闰月]
  [2026, 1, 20, 2025, 12, 2, false],
  [2026, 2, 17, 2026, 1, 1, false],
  [2026, 12, 20, 2026, 11, 12, false],
  [2025, 7, 25, 2025, 6, 1, true], // 2025 闰六月初一
  [2000, 1, 1, 1999, 11, 25, false],
];

describe('农历边界', () => {
  it('表长与边界常量应一致', () => {
    expect(LUNAR_MIN_YEAR).toBe(1900);
    expect(LUNAR_MAX_YEAR).toBe(2049);
    expect(lunarCalendar.lunarInfo).toHaveLength(LUNAR_MAX_YEAR - LUNAR_MIN_YEAR + 1);
  });

  it('2050 及以后应返回 null，而不是静默给出错误农历', () => {
    for (const y of [2050, 2051, 2060, 2099, 2100]) {
      expect(lunarCalendar.solar2lunar(y, 6, 15)).toBeNull();
    }
  });

  it('1900 年以前也应返回 null', () => {
    expect(lunarCalendar.solar2lunar(1899, 12, 31)).toBeNull();
  });

  it('越界农历转公历应返回 null', () => {
    expect(lunarBiz.lunar2solar({ year: 2050, month: 1, day: 1, isLeap: false })).toBeNull();
    expect(lunarBiz.lunar2solar({ year: 2026, month: 13, day: 1, isLeap: false })).toBeNull();
  });

  it('不存在的闰月 / 超过当月天数的日期应返回 null', () => {
    // 2026 年无闰月
    expect(lunarBiz.lunar2solar({ year: 2026, month: 6, day: 1, isLeap: true })).toBeNull();
    // 农历月份只有 29 或 30 天
    expect(lunarBiz.lunar2solar({ year: 2026, month: 6, day: 31, isLeap: false })).toBeNull();
  });
});

describe('固定向量', () => {
  it.each(FIXED_VECTORS)(
    '公历 %i-%i-%i 应换算为农历 %i-%i-%i(闰=%s)',
    (sy, sm, sd, ly, lm, ld, leap) => {
      const lunar = lunarCalendar.solar2lunar(sy, sm, sd);
      expect(lunar).not.toBeNull();
      expect(lunar!.year).toBe(ly);
      expect(lunar!.month).toBe(lm);
      expect(lunar!.day).toBe(ld);
      expect(lunar!.isLeap).toBe(leap);

      const solar = lunarBiz.lunar2solar({ year: ly, month: lm, day: ld, isLeap: leap });
      expect(solar).toEqual({ year: sy, month: sm, day: sd });
    }
  );
});

describe('穷举往返（O(1) 反算的正确性证明）', () => {
  it('1900-2049 每个公历日 solar -> lunar -> solar 必须回到原日期', () => {
    const DAY_MS = 24 * 60 * 60 * 1000;
    const start = Date.UTC(LUNAR_MIN_YEAR, 1, 1);
    const end = Date.UTC(LUNAR_MAX_YEAR, 11, 31);

    let checked = 0;
    const failures: string[] = [];

    for (let t = start; t <= end; t += DAY_MS) {
      const d = new Date(t);
      const y = d.getUTCFullYear();
      const m = d.getUTCMonth() + 1;
      const day = d.getUTCDate();

      const lunar = lunarCalendar.solar2lunar(y, m, day);
      if (!lunar) continue;

      const back = lunarBiz.lunar2solar({
        year: lunar.year,
        month: lunar.month,
        day: lunar.day,
        isLeap: lunar.isLeap,
      });

      checked++;
      if (!back || back.year !== y || back.month !== m || back.day !== day) {
        if (failures.length < 5) {
          failures.push(`${y}-${m}-${day} -> ${JSON.stringify(back)} (${lunar.fullStr})`);
        }
      }
    }

    expect(checked).toBeGreaterThan(50000);
    expect(failures).toEqual([]);
  });
});

describe('周期推进', () => {
  it('公历月/年周期应正确推进', () => {
    const lunar = lunarCalendar.solar2lunar(2026, 2, 17)!;
    const nextMonth = lunarBiz.addLunarPeriod(lunar, 2, 'month');
    expect(nextMonth).toMatchObject({ year: 2026, month: 3, day: 1 });

    const nextYear = lunarBiz.addLunarPeriod(lunar, 1, 'year');
    expect(nextYear).toMatchObject({ year: 2027, month: 1, day: 1 });
  });

  it('农历周期推进后应能反算回公历（不再返回 null）', () => {
    const lunar = lunarCalendar.solar2lunar(2026, 2, 17)!;
    for (let i = 0; i < 12; i++) {
      const next = lunarBiz.addLunarPeriod(lunar, i, 'month');
      expect(lunarBiz.lunar2solar(next)).not.toBeNull();
    }
  });
});
