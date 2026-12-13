/**
 * JSON 安全解析
 *
 * `JSON.parse()` 的返回类型是 `any`，直接赋给具体类型的变量等于绕过类型系统，
 * 也会让 ESLint 的 `no-unsafe-*` 规则失效。这里的工具统一先把结果视为 `unknown`，
 * 调用方必须显式校验形状后才能使用——损坏的 KV 数据会在边界被挡住，而不是
 * 在业务代码深处抛出一个难以定位的错误。
 */

/** 解析任意 JSON 值；非法 JSON 返回 undefined。 */
export function parseJson(text: string): unknown {
  try {
    return JSON.parse(text) as unknown;
  } catch {
    return undefined;
  }
}

/** 是否为普通对象（排除 null 与数组）。 */
export function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/** 解析为普通对象；非法 JSON 或形状不符时返回 null。 */
export function parseJsonObject(text: string): Record<string, unknown> | null {
  const value = parseJson(text);
  return isRecord(value) ? value : null;
}

/** 解析为数组；非法 JSON 或形状不符时返回 null。 */
export function parseJsonArray(text: string): unknown[] | null {
  const value = parseJson(text);
  return Array.isArray(value) ? value : null;
}

/** 从未知值中提取字符串数组，忽略非字符串元素。 */
export function asStringArray(value: unknown): string[] {
  if (!Array.isArray(value)) return [];
  return value.filter((item: unknown): item is string => typeof item === 'string');
}

/** 从 JSON 对象中解析字符串键/值对，忽略非字符串值（如自定义请求头）。 */
export function parseStringMap(text: string): Record<string, string> {
  const obj = parseJsonObject(text);
  const result: Record<string, string> = {};
  if (!obj) return result;
  for (const [key, value] of Object.entries(obj)) {
    if (typeof value === 'string') result[key] = value;
  }
  return result;
}
