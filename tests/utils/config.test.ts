/**
 * 配置读取的持久化契约
 *
 * JWT_SECRET 与 THIRD_PARTY_TOKEN 都是"首次使用时生成、之后必须稳定"的密钥。
 * 任何一个没落盘，都会在不同 isolate / 缓存过期后产生不一致的鉴权结果。
 */
import { getConfig, clearConfigCache } from '../../src/utils/config';
import { Env } from '../../src/types';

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
  };
}

describe('getConfig', () => {
  beforeEach(() => clearConfigCache());

  it('首次生成的 JWT_SECRET 与 THIRD_PARTY_TOKEN 必须写入 KV', async () => {
    const kv = createMockKV();
    const env = { SUBSCRIPTIONS_KV: kv } as unknown as Env;

    const config = await getConfig(env);
    const raw = JSON.parse((await kv.get('config'))!) as Record<string, string>;

    expect(raw.JWT_SECRET).toBe(config.jwtSecret);
    expect(raw.THIRD_PARTY_TOKEN).toBe(config.thirdPartyToken);
    expect(config.thirdPartyToken.length).toBeGreaterThanOrEqual(32);
  });

  it('缓存失效后两个密钥仍保持一致，不会重新随机生成', async () => {
    const kv = createMockKV();
    const env = { SUBSCRIPTIONS_KV: kv } as unknown as Env;

    const first = await getConfig(env);
    clearConfigCache();
    const second = await getConfig(env);

    expect(second.jwtSecret).toBe(first.jwtSecret);
    expect(second.thirdPartyToken).toBe(first.thirdPartyToken);
  });

  it('损坏的 config JSON 在解析边界被挡住，落到安全默认值', async () => {
    const kv = createMockKV();
    await kv.put('config', '{broken-json');
    const env = { SUBSCRIPTIONS_KV: kv } as unknown as Env;

    const config = await getConfig(env);

    expect(config.adminUsername).toBe('admin');
    expect(config.adminPassword).toBe('password');
    expect(config.timezone).toBe('UTC');
    expect(config.enabledNotifiers).toEqual(['notifyx']);
    // 损坏内容被重写为合法 JSON，后续请求不再重复走异常路径
    const repaired = await kv.get('config');
    expect(repaired).not.toBeNull();
    expect(() => JSON.parse(repaired!)).not.toThrow();
    expect((JSON.parse(repaired!) as Record<string, string>).JWT_SECRET).toBe(
      config.jwtSecret
    );
  });

  it('已有 THIRD_PARTY_TOKEN 时不得覆盖，且只必要的键才写回', async () => {
    const kv = createMockKV();
    const existing = {
      JWT_SECRET: 'existing-jwt-secret-1234567890',
      THIRD_PARTY_TOKEN: 'existing-third-party-token-1234567890',
    };
    await kv.put('config', JSON.stringify(existing));
    const env = { SUBSCRIPTIONS_KV: kv } as unknown as Env;

    const config = await getConfig(env);
    const raw = JSON.parse((await kv.get('config'))!) as Record<string, string>;

    expect(config.thirdPartyToken).toBe(existing.THIRD_PARTY_TOKEN);
    expect(raw.JWT_SECRET).toBe(existing.JWT_SECRET);
    expect(raw.THIRD_PARTY_TOKEN).toBe(existing.THIRD_PARTY_TOKEN);
  });
});
