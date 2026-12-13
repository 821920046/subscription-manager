export function getCookieValue(cookieString: string | null, key: string): string | null {
  if (!cookieString) return null;

  const match = cookieString.match(new RegExp('(^| )' + key + '=([^;]+)'));
  return match ? match[2] : null;
}

export async function requestWithRetry(
  url: string,
  options: RequestInit,
  retries = 1,
  timeoutMs = 8000
): Promise<Response> {
  let lastError: Error | null = null;
  for (let attempt = 0; attempt <= retries; attempt++) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    try {
      const resp = await fetch(url, { ...options, signal: controller.signal });
      clearTimeout(timer);
      if (resp.ok || attempt === retries) return resp;
      lastError = new Error('Request failed');
    } catch (e) {
      clearTimeout(timer);
      lastError = e instanceof Error ? e : new Error(String(e));
    }
  }
  throw lastError;
}

/** 请求体大小上限（字节）。正常请求远小于此，上限只用于阻止超大请求体占满 Worker 内存 */
export const MAX_BODY_BYTES = {
  /** 普通 JSON 接口（订阅、配置、登录等）：单条订阅含备注也只在几 KB 以内 */
  json: 64 * 1024,
  /** 备份导入：包含全部订阅与配置 */
  importBody: 2 * 1024 * 1024,
} as const;

export class BodyTooLargeError extends Error {
  constructor() {
    super('Request body too large');
    this.name = 'BodyTooLargeError';
  }
}

/**
 * 读取请求体文本；超过上限时抛出 BodyTooLargeError。
 *
 * 先看 Content-Length——此时还没开始读 body，可以零成本拒绝；读完后再按实际字节数复核，
 * 没带 Content-Length 的分块请求靠这一步拦住。
 */
export async function readBodyText(request: Request, maxBytes: number): Promise<string> {
  const declared = Number(request.headers.get('content-length'));
  if (Number.isFinite(declared) && declared > maxBytes) {
    throw new BodyTooLargeError();
  }
  const text = await request.text();
  // 字符数一定不超过字节数：字符数已超限可直接判定，否则再精确统计字节数
  if (text.length > maxBytes || new TextEncoder().encode(text).byteLength > maxBytes) {
    throw new BodyTooLargeError();
  }
  return text;
}
