/**
 * PBKDF2 密码哈希测试（使用真实 WebCrypto，不做 mock）
 *
 * 这里同时守住「迭代次数必须留在免费档 CPU 预算内」这条不变量：
 * 100,000 次实测约 50 ms，是 10 ms 预算的 5 倍；5,000 次约 3.8 ms。
 */
import { describe, it, expect } from 'vitest';
import { hashPasswordPBKDF2, verifyPasswordPBKDF2 } from '../../src/utils/auth';

const EXPECTED_ITERATIONS = 5000;

describe('PBKDF2 密码哈希', () => {
  it('哈希串应包含算法、迭代次数、盐与摘要', async () => {
    const hashed = await hashPasswordPBKDF2('testpassword');
    const parts = hashed.split(':');

    expect(parts).toHaveLength(4);
    expect(parts[0]).toBe('PBKDF2');
    expect(Number(parts[1])).toBe(EXPECTED_ITERATIONS);
    expect(parts[2].length).toBeGreaterThan(0); // salt
    expect(parts[3].length).toBeGreaterThan(0); // digest
  });

  it('迭代次数必须留在免费档 CPU 预算内', async () => {
    const hashed = await hashPasswordPBKDF2('testpassword');
    const iterations = Number(hashed.split(':')[1]);

    // 10 ms 预算，单次哈希按 0.001 ms/次迭代的保守上界折算
    expect(iterations).toBeLessThanOrEqual(8000);
    expect(iterations).toBeGreaterThanOrEqual(1000);
  });

  it('相同密码应产生不同哈希（盐不同）', async () => {
    const h1 = await hashPasswordPBKDF2('password1');
    const h2 = await hashPasswordPBKDF2('password1');
    expect(h1).not.toBe(h2);
  });

  it('不同密码应产生不同哈希', async () => {
    const h1 = await hashPasswordPBKDF2('password1');
    const h2 = await hashPasswordPBKDF2('password2');
    expect(h1).not.toBe(h2);
  });

  it('应验证匹配的密码', async () => {
    const hashed = await hashPasswordPBKDF2('testpassword');
    expect(await verifyPasswordPBKDF2('testpassword', hashed)).toBe(true);
  });

  it('应拒绝不匹配的密码', async () => {
    const hashed = await hashPasswordPBKDF2('correctpassword');
    expect(await verifyPasswordPBKDF2('wrongpassword', hashed)).toBe(false);
  });

  it('应拒绝格式损坏或篡改的哈希串', async () => {
    expect(await verifyPasswordPBKDF2('test', 'not-a-hash')).toBe(false);
    expect(await verifyPasswordPBKDF2('test', 'PBKDF2:0:abc:def')).toBe(false);

    const hashed = await hashPasswordPBKDF2('testpassword');
    const parts = hashed.split(':');
    parts[3] = 'A'.repeat(parts[3].length);
    expect(await verifyPasswordPBKDF2('testpassword', parts.join(':'))).toBe(false);
  });

  it('历史 100k 迭代的哈希仍可无损验证（无需批量重算）', async () => {
    // 手工构造一个 100k 迭代的哈希，验证读取端按串内迭代次数工作
    const salt = crypto.getRandomValues(new Uint8Array(16));
    const km = await crypto.subtle.importKey('raw', new TextEncoder().encode('legacy'), 'PBKDF2', false, ['deriveBits']);
    const bits = await crypto.subtle.deriveBits(
      { name: 'PBKDF2', salt: salt as BufferSource, iterations: 100000, hash: 'SHA-256' },
      km,
      256
    );
    const toB64 = (bytes: Uint8Array) => btoa(String.fromCharCode(...bytes));
    const legacy = `PBKDF2:100000:${toB64(salt)}:${toB64(new Uint8Array(bits))}`;

    expect(await verifyPasswordPBKDF2('legacy', legacy)).toBe(true);
    expect(await verifyPasswordPBKDF2('wrong', legacy)).toBe(false);
  });
});
