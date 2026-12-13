/**
 * 多币种换算（纯函数）
 *
 * 汇率表由管理员手动维护（文本格式 "USD=7.25, JPY=0.05"），
 * 含义是 1 单位该货币 = X 基础货币。刻意不接外部汇率 API：
 * 项目约束是不上付费、不引入额外网络依赖，手动汇率足够个人记账用。
 */

const RATE_LINE = /^([A-Za-z]{3})\s*[:=]\s*(\d+(?:\.\d+)?)$/;

/** 解析汇率文本；非法条目跳过，重复币种取最后一次 */
export function parseExchangeRates(text: string): Record<string, number> {
  const rates: Record<string, number> = {};
  for (const part of text.split(/[,\n;]/)) {
    const raw = part.trim();
    if (!raw) continue;
    const match = RATE_LINE.exec(raw.toUpperCase());
    if (!match) continue;
    const rate = Number(match[2]);
    if (Number.isFinite(rate) && rate > 0) {
      rates[match[1]] = rate;
    }
  }
  return rates;
}

/** 序列化回文本（配置页回显用），按币种代码排序保证输出稳定 */
export function formatExchangeRates(rates: Record<string, number>): string {
  return Object.keys(rates)
    .sort()
    .map((code) => `${code}=${rates[code]}`)
    .join(', ');
}

/**
 * 把任意货币金额归一化到基础货币。
 * - currency 为空或等于基础货币：原样返回；
 * - 汇率表缺失该货币：返回 null，由调用方决定是忽略还是按 0 计。
 */
export function toBaseCurrency(
  price: number,
  currency: string | undefined,
  baseCurrency: string,
  rates: Record<string, number>
): number | null {
  const cur = (currency || baseCurrency).toUpperCase();
  if (cur === baseCurrency.toUpperCase()) return price;
  const rate = rates[cur];
  if (rate === undefined || !Number.isFinite(rate) || rate <= 0) return null;
  return price * rate;
}
