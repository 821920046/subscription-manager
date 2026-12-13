/**
 * 按周期推进日期的边界
 *
 * 关键不变量：目标月没有对应日期时钳到月末，绝不溢出到下个月；
 * 之前 1 月 31 日按月推进会得到 3 月 3 日，并从此停在每月 3 号。
 */
import { addPeriodClamped } from '../../src/utils/period';

const utc = (y: number, m: number, d: number) => new Date(Date.UTC(y, m - 1, d));
const ymd = (date: Date) => date.toISOString().slice(0, 10);

describe('addPeriodClamped', () => {
  it('普通日期按月推进不变', () => {
    expect(ymd(addPeriodClamped(utc(2026, 1, 15), 'month', 1))).toBe('2026-02-15');
    expect(ymd(addPeriodClamped(utc(2026, 1, 15), 'month', 3))).toBe('2026-04-15');
  });

  it('月末日期钳到目标月最后一天，不溢出到下个月', () => {
    expect(ymd(addPeriodClamped(utc(2026, 1, 31), 'month', 1))).toBe('2026-02-28');
    expect(ymd(addPeriodClamped(utc(2026, 1, 30), 'month', 1))).toBe('2026-02-28');
    expect(ymd(addPeriodClamped(utc(2026, 3, 31), 'month', 1))).toBe('2026-04-30');
    expect(ymd(addPeriodClamped(utc(2026, 1, 31), 'month', 1))).not.toBe('2026-03-03');
  });

  it('闰年二月取 29 日', () => {
    expect(ymd(addPeriodClamped(utc(2028, 1, 31), 'month', 1))).toBe('2028-02-29');
  });

  it('跨年按月推进正确', () => {
    expect(ymd(addPeriodClamped(utc(2026, 12, 31), 'month', 2))).toBe('2027-02-28');
    expect(ymd(addPeriodClamped(utc(2026, 11, 15), 'month', 14))).toBe('2028-01-15');
  });

  it('闰日按年推进钳到 2 月 28 日', () => {
    expect(ymd(addPeriodClamped(utc(2028, 2, 29), 'year', 1))).toBe('2029-02-28');
    expect(ymd(addPeriodClamped(utc(2028, 2, 29), 'year', 4))).toBe('2032-02-29');
  });

  it('按天推进照常', () => {
    expect(ymd(addPeriodClamped(utc(2026, 2, 27), 'day', 3))).toBe('2026-03-02');
  });

  it('连续推进时 anchorDay 让月末保持在月末', () => {
    let d = utc(2026, 1, 31);
    const anchor = d.getUTCDate();
    const chain: string[] = [ymd(d)];
    for (let i = 0; i < 4; i++) {
      d = addPeriodClamped(d, 'month', 1, anchor);
      chain.push(ymd(d));
    }
    expect(chain).toEqual(['2026-01-31', '2026-02-28', '2026-03-31', '2026-04-30', '2026-05-31']);
  });

  it('不传 anchorDay 时以当前日期的"日"为准', () => {
    const feb = addPeriodClamped(utc(2026, 1, 31), 'month', 1);
    expect(ymd(addPeriodClamped(feb, 'month', 1))).toBe('2026-03-28');
  });

  it('保留时分秒，且不修改入参', () => {
    // Date.UTC 的月份从 0 开始：0 表示 1 月
    const source = new Date(Date.UTC(2026, 0, 31, 23, 59, 59));
    const out = addPeriodClamped(source, 'month', 1);
    expect(out.toISOString()).toBe('2026-02-28T23:59:59.000Z');
    expect(source.toISOString()).toBe('2026-01-31T23:59:59.000Z');
  });
});
