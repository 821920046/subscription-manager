/**
 * API 路由测试（健康检查 / 鉴权 / 会话吸销 / 导出）
 */
import { handleApiRequest } from '../../src/routes/api';
import { generateJWT } from '../../src/utils/auth';
import { clearConfigCache } from '../../src/utils/config';

const JWT = 'test-secret-1234567890abcdefghijklmnop';

function createMockKV() {
  const store = new Map<string, string>();
  return {
    store,
    async get(k: string) {
      return store.get(k) ?? null;
    },
    async put(k: string, v: string) {
      store.set(k, v);
    },
    async delete(k: string) {
      store.delete(k);
    },
    async list(o?: { prefix?: string }) {
      const p = o?.prefix || '';
      return {
        keys: [...store.keys()].filter((k) => k.startsWith(p)).map((name) => ({ name })),
        list_complete: true,
      };
    },
  };
}

describe('API routes', () => {
  // getConfig 有模块级缓存（生产中每 isolate 正常），测试间需清除以隔离
  beforeEach(() => clearConfigCache());

  it('GET /api/health 返回 ok 且不含敏感信息', async () => {
    const kv = createMockKV();
    const res = await handleApiRequest(
      new Request('https://example.com/api/health'),
      { SUBSCRIPTIONS_KV: kv } as never
    );
    expect(res.status).toBe(200);
    const body = (await res.json()) as { status: string; kvBound: boolean };
    expect(body.status).toBe('ok');
    expect(body.kvBound).toBe(true);
  });

  it('未认证的写请求返回 401', async () => {
    const kv = createMockKV();
    const res = await handleApiRequest(
      new Request('https://example.com/api/subscriptions', { method: 'POST', body: '{}' }),
      { SUBSCRIPTIONS_KV: kv } as never
    );
    expect(res.status).toBe(401);
  });

  it('会话被吸销（iat < tokenValidFrom）返回 401', async () => {
    const kv = createMockKV();
    await kv.put(
      'config',
      JSON.stringify({
        ADMIN_USERNAME: 'admin',
        JWT_SECRET: JWT,
        TOKEN_VALID_FROM: Math.floor(Date.now() / 1000) + 100,
      })
    );
    const token = await generateJWT('admin', JWT);
    const res = await handleApiRequest(
      new Request('https://example.com/api/config', { headers: { Cookie: `token=${token}` } }),
      { SUBSCRIPTIONS_KV: kv } as never
    );
    expect(res.status).toBe(401);
  });

  it('跨站写请求（Origin 不同源）返回 403', async () => {
    const kv = createMockKV();
    await kv.put('config', JSON.stringify({ ADMIN_USERNAME: 'admin', JWT_SECRET: JWT, TOKEN_VALID_FROM: 0 }));
    const token = await generateJWT('admin', JWT);
    const res = await handleApiRequest(
      new Request('https://example.com/api/subscriptions', {
        method: 'POST',
        headers: {
          Cookie: `token=${token}`,
          Origin: 'https://evil.example.net',
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({ name: 'x', expiryDate: '2030-01-01T00:00:00.000Z' }),
      }),
      { SUBSCRIPTIONS_KV: kv } as never
    );
    expect(res.status).toBe(403);
  });

  /** 带有效会话的同源 JSON 写请求 */
  async function authedJson(
    kv: ReturnType<typeof createMockKV>,
    path: string,
    payload: unknown,
    extraHeaders: Record<string, string> = {}
  ): Promise<Response> {
    await kv.put(
      'config',
      JSON.stringify({ ADMIN_USERNAME: 'admin', JWT_SECRET: JWT, TOKEN_VALID_FROM: 0 })
    );
    const token = await generateJWT('admin', JWT);
    return handleApiRequest(
      new Request('https://example.com/api' + path, {
        method: 'POST',
        headers: {
          Cookie: `token=${token}`,
          'Content-Type': 'application/json',
          ...extraHeaders,
        },
        body: JSON.stringify(payload),
      }),
      { SUBSCRIPTIONS_KV: kv } as never
    );
  }

  it('到期计算器：1 月 31 日 + 1 个月得到 2 月 28 日，而不是 3 月 3 日', async () => {
    const kv = createMockKV();
    const res = await authedJson(kv, '/calc-expiry', {
      startDate: '2026-01-31',
      periodValue: 1,
      periodUnit: 'month',
    });
    expect(res.status).toBe(200);
    expect(((await res.json()) as { expiryDate: string }).expiryDate).toBe('2026-02-28');
  });

  it('配置部分更新：只覆盖请求里给出的字段，其余配置保持不变', async () => {
    const kv = createMockKV();
    const res = await authedJson(kv, '/config', { TIMEZONE: 'Asia/Tokyo' });
    expect(res.status).toBe(200);
    const stored = JSON.parse((await kv.get('config')) ?? '{}') as Record<string, unknown>;
    expect(stored.TIMEZONE).toBe('Asia/Tokyo');
    expect(stored.JWT_SECRET).toBe(JWT);
    expect(stored.ADMIN_USERNAME).toBe('admin');
  });

  it('超限的请求体返回 413（Content-Length 声明过大，不读取内容）', async () => {
    const kv = createMockKV();
    const res = await authedJson(kv, '/calc-expiry', {}, { 'Content-Length': String(10 * 1024 * 1024) });
    expect(res.status).toBe(413);
  });

  it('超限的请求体返回 413（实际内容过大）', async () => {
    const kv = createMockKV();
    const res = await authedJson(kv, '/calc-expiry', { padding: 'x'.repeat(100 * 1024) });
    expect(res.status).toBe(413);
  });

  it('未登录的登录接口同样限制请求体大小', async () => {
    const kv = createMockKV();
    const res = await handleApiRequest(
      new Request('https://example.com/api/login', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ username: 'a', password: 'x'.repeat(100 * 1024) }),
      }),
      { SUBSCRIPTIONS_KV: kv } as never
    );
    expect(res.status).toBe(413);
  });

  it('备份导入上限 2 MB：超过返回 413，未超过但内容非法仍返回 400', async () => {
    const tooBig = createMockKV();
    const res1 = await authedJson(tooBig, '/import', { pad: 'x'.repeat(2 * 1024 * 1024 + 1024) });
    expect(res1.status).toBe(413);

    const small = createMockKV();
    const res2 = await authedJson(small, '/import', { version: 1, subscriptions: [{ id: 'x' }] });
    expect(res2.status).toBe(400);
  });

  it('/api/dev/reset-login 已移除，伪造 localhost Host 也无法重置管理员密码', async () => {
    const kv = createMockKV();
    const res = await handleApiRequest(
      new Request('http://localhost/api/dev/reset-login', { method: 'POST' }),
      { SUBSCRIPTIONS_KV: kv } as never
    );

    // 路由不存在 → 落到认证门禁。getConfig 会写入随机密钥，
    // 关键是旧端点会写入的 admin/password 凭据绝不能出现。
    expect(res.status).toBe(401);
    const raw = await kv.get('config');
    const config = JSON.parse(raw!) as Record<string, unknown>;
    expect(config.ADMIN_USERNAME).toBeUndefined();
    expect(config.ADMIN_PASSWORD).toBeUndefined();
  });

  it('POST /api/subscriptions/:id/test-notify 如实返回渠道结果，失败不谎报成功', async () => {
    const kv = createMockKV();
    await kv.put(
      'subscription:s1',
      JSON.stringify({
        id: 's1',
        name: 'Netflix',
        periodValue: 1,
        periodUnit: 'month',
        expiryDate: '2030-01-01',
        isActive: true,
        reminderDays: 7,
      })
    );
    await kv.put(
      'config',
      JSON.stringify({
        ADMIN_USERNAME: 'admin',
        ADMIN_PASSWORD: 'password',
        JWT_SECRET: JWT,
        TOKEN_VALID_FROM: 0,
        ENABLED_NOTIFIERS: ['telegram'],
        TG_BOT_TOKEN: 'token',
        TG_CHAT_ID: 'chat',
      })
    );
    const originalFetch = global.fetch;
    global.fetch = vi.fn().mockRejectedValue(new Error('network down')) as never;

    try {
      const res = await handleApiRequest(
        new Request('https://example.com/api/subscriptions/s1/test-notify', {
          method: 'POST',
          headers: {
            Cookie: `token=${await generateJWT('admin', JWT)}`,
            Origin: 'https://example.com',
          },
        }),
        { SUBSCRIPTIONS_KV: kv } as never
      );
      expect(res.status).toBe(200);
      const body = (await res.json()) as {
        success: boolean;
        message: string;
        channels: Array<{ channel: string; success: boolean }>;
      };
      expect(body.success).toBe(false);
      expect(body.message).toContain('Telegram 失败');
      expect(body.channels).toEqual([{ channel: 'telegram', success: false }]);
    } finally {
      global.fetch = originalFetch;
    }
  });

  it('POST /api/import 恢复备份但绝不覆盖密钥类配置', async () => {
    const kv = createMockKV();
    await kv.put(
      'config',
      JSON.stringify({
        ADMIN_USERNAME: 'admin',
        JWT_SECRET: JWT,
        TOKEN_VALID_FROM: 0,
        THIRD_PARTY_TOKEN: 'original-third-party-token',
        CALENDAR_TOKEN: 'original-calendar-token',
      })
    );
    await kv.put('subscriptions:index', JSON.stringify(['old']));
    await kv.put('subscription:old', JSON.stringify({ id: 'old', name: 'Old' }));

    const backup = JSON.stringify({
      version: 1,
      exportedAt: '2026-01-01T00:00:00Z',
      config: {
        TIMEZONE: 'Asia/Shanghai',
        JWT_SECRET: 'stolen-secret',
        CALENDAR_TOKEN: 'stolen-calendar',
        ADMIN_PASSWORD: 'hacked',
      },
      subscriptions: [
        { id: 'new', name: 'New', expiryDate: '2030-01-01T00:00:00.000Z', isActive: true, autoRenew: true },
      ],
    });
    const token = await generateJWT('admin', JWT);
    const res = await handleApiRequest(
      new Request('https://example.com/api/import', {
        method: 'POST',
        headers: {
          Cookie: `token=${token}`,
          Origin: 'https://example.com',
          'Content-Type': 'application/json',
        },
        body: backup,
      }),
      { SUBSCRIPTIONS_KV: kv } as never
    );

    expect(res.status).toBe(200);
    const body = (await res.json()) as { success: boolean; count: number };
    expect(body).toEqual({ success: true, count: 1 });
    const config = JSON.parse((await kv.get('config'))!) as Record<string, unknown>;
    expect(config.TIMEZONE).toBe('Asia/Shanghai');
    expect(config.JWT_SECRET).toBe(JWT);
    expect(config.THIRD_PARTY_TOKEN).toBe('original-third-party-token');
    expect(config.CALENDAR_TOKEN).toBe('original-calendar-token');
    expect(config.ADMIN_PASSWORD).toBeUndefined();
    expect(await kv.get('subscription:old')).toBeNull();
    expect(await kv.get('subscription:new')).not.toBeNull();
  });

  it('POST /api/import 拒绝非法备份且不改动现有数据', async () => {
    const kv = createMockKV();
    await kv.put(
      'config',
      JSON.stringify({ ADMIN_USERNAME: 'admin', JWT_SECRET: JWT, TOKEN_VALID_FROM: 0 })
    );
    await kv.put('subscriptions:index', JSON.stringify(['keep']));
    await kv.put('subscription:keep', JSON.stringify({ id: 'keep', name: 'Keep' }));

    const token = await generateJWT('admin', JWT);
    const res = await handleApiRequest(
      new Request('https://example.com/api/import', {
        method: 'POST',
        headers: {
          Cookie: `token=${token}`,
          Origin: 'https://example.com',
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({ version: 1, subscriptions: [{ id: 'bad' }] }),
      }),
      { SUBSCRIPTIONS_KV: kv } as never
    );

    expect(res.status).toBe(400);
    expect(await kv.get('subscription:keep')).not.toBeNull();
    expect(await kv.get('subscription:bad')).toBeNull();
  });

  it('未认证的 /api/logout 不得让全站 token 失效', async () => {
    const kv = createMockKV();
    await kv.put(
      'config',
      JSON.stringify({ ADMIN_USERNAME: 'admin', JWT_SECRET: JWT, TOKEN_VALID_FROM: 0 })
    );

    const res = await handleApiRequest(
      new Request('https://example.com/api/logout', { method: 'POST' }),
      { SUBSCRIPTIONS_KV: kv } as never
    );

    expect(res.status).toBe(302);
    const config = JSON.parse((await kv.get('config'))!) as { TOKEN_VALID_FROM: number };
    expect(config.TOKEN_VALID_FROM).toBe(0);
  });

  it('已登录且同源的 /api/logout 才会吸销旧 token', async () => {
    const kv = createMockKV();
    await kv.put(
      'config',
      JSON.stringify({ ADMIN_USERNAME: 'admin', JWT_SECRET: JWT, TOKEN_VALID_FROM: 0 })
    );
    const token = await generateJWT('admin', JWT);
    const res = await handleApiRequest(
      new Request('https://example.com/api/logout', {
        method: 'POST',
        headers: {
          Cookie: `token=${token}`,
          Origin: 'https://example.com',
        },
      }),
      { SUBSCRIPTIONS_KV: kv } as never
    );

    expect(res.status).toBe(302);
    const config = JSON.parse((await kv.get('config'))!) as { TOKEN_VALID_FROM: number };
    expect(config.TOKEN_VALID_FROM).toBeGreaterThan(0);
  });

  it('GET /api/export 下载备份 JSON', async () => {
    const kv = createMockKV();
    await kv.put('config', JSON.stringify({ ADMIN_USERNAME: 'admin', JWT_SECRET: JWT, TOKEN_VALID_FROM: 0 }));
    await kv.put(
      'subscription:abc',
      JSON.stringify({ id: 'abc', name: 'Netflix', expiryDate: '2030-01-01T00:00:00.000Z', isActive: true, autoRenew: true })
    );
    const token = await generateJWT('admin', JWT);
    const res = await handleApiRequest(
      new Request('https://example.com/api/export', { headers: { Cookie: `token=${token}` } }),
      { SUBSCRIPTIONS_KV: kv } as never
    );
    expect(res.status).toBe(200);
    const body = (await res.json()) as { count: number; subscriptions: Array<{ name: string }> };
    expect(body.count).toBe(1);
    expect(body.subscriptions[0].name).toBe('Netflix');
  });
});
