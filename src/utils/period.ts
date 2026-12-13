/**
 * 按日历周期推进日期
 *
 * 全部使用 UTC 方法，与存储格式（UTC 零点）一致，不受运行时时区影响。
 *
 * 直接调用 `setUTCMonth` 会在目标月没有对应日期时溢出到下个月：
 * 1 月 31 日 + 1 个月得到 3 月 3 日，之后一路停在每月 3 号，提醒因此晚于真实续费日。
 * 这里改为钳到目标月的最后一天（1 月 31 日 → 2 月 28 日）。
 *
 * 连续推进时传入 anchorDay（首次日期的"日"），可以保持"每月最后一天"的语义：
 * 1-31 → 2-28 → 3-31 → 4-30。不传则每次以当前日期的"日"为准（1-31 → 2-28 → 3-28）。
 */

export type PeriodUnit = 'year' | 'month' | 'day';

export function addPeriodClamped(
  date: Date,
  unit: PeriodUnit,
  value: number,
  anchorDay?: number
): Date {
  const next = new Date(date.getTime());
  if (unit === 'day') {
    next.setUTCDate(next.getUTCDate() + value);
    return next;
  }

  const anchor = anchorDay ?? date.getUTCDate();
  // 先把"日"设为 1 号再改年月，否则 31 号在改月份时就已经溢出了
  next.setUTCDate(1);
  if (unit === 'month') {
    next.setUTCMonth(next.getUTCMonth() + value);
  } else {
    next.setUTCFullYear(next.getUTCFullYear() + value);
  }
  const lastDay = new Date(Date.UTC(next.getUTCFullYear(), next.getUTCMonth() + 1, 0)).getUTCDate();
  next.setUTCDate(Math.min(anchor, lastDay));
  return next;
}
