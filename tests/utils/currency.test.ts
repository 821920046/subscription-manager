/**
 * 多币种换算契约
 *
 * 汇率由管理员手动维护（文本格式），此处锁定解析与归一化语义：
 * - 1 单位外币 = X 基础货币；
 * - 非法条目跳过而不是抛错；
 * - 缺汇率时返回 null 由调用方决定处理方式。
 */
import { parseExchangeRates, formatExchangeRates, toBaseCurrency } from '../../src/utils/currency';

describe('parseExchangeRates', () => {
  it('解析等号与冒号两种写法，忽略空白', () => {
    expect(parseExchangeRates('USD=7.25, JPY:0.048')).toEqual({ USD: 7.25, JPY: 0.048 });
  });

  it('支持换行分隔，非法条目跳过，重复取最后一次', () => {
    expect(parseExchangeRates('USD=7.25\nbad line\nusd=7.3')).toEqual({ USD: 7.3 });
  });

  it('非法数字与零负值跳过', () => {
    expect(parseExchangeRates('USD=abc, EUR=0, GBP=-1')).toEqual({});
  });
});

describe('formatExchangeRates', () => {
  it('按币种代码排序输出，往返稳定', () => {
    const rates = parseExchangeRates('JPY=0.048, USD=7.25');
    expect(formatExchangeRates(rates)).toBe('JPY=0.048, USD=7.25');
    expect(formatExchangeRates({})).toBe('');
  });
});

describe('toBaseCurrency', () => {
  const rates = { USD: 7.25 };
  const base = 'CNY';

  it('空币种或等于基础货币时原样返回', () => {
    expect(toBaseCurrency(100, undefined, base, rates)).toBe(100);
    expect(toBaseCurrency(100, 'cny', base, rates)).toBe(100);
  });

  it('外币按汇率换算', () => {
    expect(toBaseCurrency(10, 'USD', base, rates)).toBeCloseTo(72.5);
  });

  it('缺汇率返回 null，调用方决定如何展示', () => {
    expect(toBaseCurrency(10, 'EUR', base, rates)).toBeNull();
  });
});
