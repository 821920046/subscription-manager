/**
 * 提醒时刻集合（reminder:times）测试
 *
 * 这是 P1 的"门控键"：把"所有可能触发的 HH:mm"收敛成一个几十字节的小 key，
 * 让 99%+ 的定时唤醒只花 1 次 KV 读就能提前返回。
 */

import { describe, it, expect } from 'vitest';
import {
  REMINDER_TIMES_KEY,
  isValidSlot,
  normalizeSlots,
  globalSlots,
  collectSlots,
  readSlots,
  writeSlots,
} from '../../src/utils/reminderTimes';
import { Config, Env, Subscription } from '../../src/types';
import { CONFIG } from '../../src/config/constants';

function createMockKV() {
  const store = new Map<string, string>();
  return {
    store,
    async get(key: string) {
      return store.get(key) ?? null;
    },
    async put(key: string, value: string) {
      store.set(key, value);
    },
    async delete(key: string) {
      store.delete(key);
    },
  };
}

/** 只填测试关心的字段，其余用不到 */
function makeConfig(reminderTimes: string[] = []): Config {
  return { timezone: 'UTC', reminderTimes } as Config;
}

function makeSub(id: number, isActive: boolean, times: string[] = []): Subscription {
  return {
    id,
    name: `sub-${id}`,
    expiryDate: '2026-12-31T00:00:00Z',
    isActive,
    dailyReminderTimes: times,
  } as Subscription;
}

describe('isValidSlot', () => {
  it('应接受合法的 HH:mm', () => {
    for (const slot of ['00:00', '08:00', '09:05', '23:59', '12:30']) {
      expect(isValidSlot(slot)).toBe(true);
    }
  });

  it('应拒绝非法格式', () => {
    for (const slot of ['24:00', '8:00', '08:60', '08:00:00', '', 'abc', ' 08:00', '08-00']) {
      expect(isValidSlot(slot)).toBe(false);
    }
  });
});

describe('normalizeSlots', () => {
  it('应去重、过滤非法值并排序', () => {
    expect(normalizeSlots(['20:00', '08:00', '20:00', 'bad', '25:00', '09:30'])).toEqual([
      '08:00',
      '09:30',
      '20:00',
    ]);
  });

  it('应去除首尾空白', () => {
    expect(normalizeSlots([' 08:00 '])).toEqual(['08:00']);
  });

  it('应忽略非字符串元素', () => {
    expect(normalizeSlots(['08:00', 8, null, undefined, {}])).toEqual(['08:00']);
  });

  it('空输入应返回空数组', () => {
    expect(normalizeSlots(null)).toEqual([]);
    expect(normalizeSlots(undefined)).toEqual([]);
    expect(normalizeSlots([])).toEqual([]);
  });
});

describe('globalSlots', () => {
  it('未配置时应回落到默认时刻', () => {
    expect(globalSlots(makeConfig([]))).toEqual([CONFIG.REMINDER.DEFAULT_TIME]);
  });

  it('配置了非法值时应回落到默认时刻', () => {
    expect(globalSlots(makeConfig(['99:99']))).toEqual([CONFIG.REMINDER.DEFAULT_TIME]);
  });

  it('应按配置返回去重排序后的时刻', () => {
    expect(globalSlots(makeConfig(['20:00', '08:00', '20:00']))).toEqual(['08:00', '20:00']);
  });
});

describe('collectSlots', () => {
  it('应合并全局时刻与启用订阅的自定义时刻', () => {
    const config = makeConfig(['08:00']);
    const subs = [makeSub(1, true, ['12:00']), makeSub(2, true, ['21:30', '12:00'])];
    expect(collectSlots(config, subs)).toEqual(['08:00', '12:00', '21:30']);
  });

  it('应跳过已停用的订阅', () => {
    const config = makeConfig(['08:00']);
    const subs = [makeSub(1, false, ['12:00'])];
    expect(collectSlots(config, subs)).toEqual(['08:00']);
  });

  it('订阅无自定义时刻时不应引入额外时刻', () => {
    const config = makeConfig(['08:00']);
    expect(collectSlots(config, [makeSub(1, true, [])])).toEqual(['08:00']);
  });

  it('全局未配置时应至少包含默认时刻', () => {
    const config = makeConfig([]);
    expect(collectSlots(config, [makeSub(1, true, ['12:00'])])).toEqual([
      CONFIG.REMINDER.DEFAULT_TIME,
      '12:00',
    ].sort());
  });

  it('空订阅列表应等价于全局时刻', () => {
    expect(collectSlots(makeConfig(['08:00', '20:00']), [])).toEqual(['08:00', '20:00']);
  });
});

describe('readSlots / writeSlots', () => {
  it('未写入时应返回 null', async () => {
    const kv = createMockKV();
    expect(await readSlots(kv as unknown as Env['SUBSCRIPTIONS_KV'])).toBeNull();
  });

  it('写入后应能读回并保持规范化', async () => {
    const kv = createMockKV();
    const written = await writeSlots(kv as unknown as Env['SUBSCRIPTIONS_KV'], ['20:00', '08:00', '20:00']);
    expect(written).toEqual(['08:00', '20:00']);

    const read = await readSlots(kv as unknown as Env['SUBSCRIPTIONS_KV']);
    expect(read).toEqual(['08:00', '20:00']);
    expect(kv.store.get(REMINDER_TIMES_KEY)).toBe('["08:00","20:00"]');
  });

  it('内容损坏（非 JSON）时应返回 null 而不是抛错', async () => {
    const kv = createMockKV();
    kv.store.set(REMINDER_TIMES_KEY, 'not-json');
    expect(await readSlots(kv as unknown as Env['SUBSCRIPTIONS_KV'])).toBeNull();
  });

  it('内容不是数组时应返回 null', async () => {
    const kv = createMockKV();
    kv.store.set(REMINDER_TIMES_KEY, '{"a":1}');
    expect(await readSlots(kv as unknown as Env['SUBSCRIPTIONS_KV'])).toBeNull();
  });

  it('数组中混入非法值时应被清洗', async () => {
    const kv = createMockKV();
    kv.store.set(REMINDER_TIMES_KEY, '["08:00","bad",42]');
    expect(await readSlots(kv as unknown as Env['SUBSCRIPTIONS_KV'])).toEqual(['08:00']);
  });
});
