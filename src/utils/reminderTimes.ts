/**
 * 提醒时刻集合（`reminder:times`）
 *
 * 为什么需要它：定时任务的每一次唤醒都要判断"现在是不是提醒时刻"。原始实现每次唤醒
 * 都读配置 + 索引 + 全部订阅（N+2 次 KV 读），而 99.8% 的唤醒什么都不用做。
 * 把"所有可能触发的 HH:mm"预先收敛成一个几十字节的小 key，唤醒时只读它即可提前返回。
 *
 * 该集合是"上界"而非精确答案：命中后仍会按订阅各自的时段二次过滤，
 * 因此多存几个时刻只会带来极少量无谓唤醒，不会误发。
 */

import { Config, Env, Subscription } from '../types';
import { CONFIG } from '../config/constants';

export const REMINDER_TIMES_KEY = 'reminder:times';
export const TIME_SLOT_RE = /^([01]\d|2[0-3]):([0-5]\d)$/;

export function isValidSlot(value: string): boolean {
  return TIME_SLOT_RE.test(value);
}

/** 去重 + 过滤非法值 + 排序，保证集合稳定（便于比对与缓存）。 */
export function normalizeSlots(input: Iterable<unknown> | null | undefined): string[] {
  const set = new Set<string>();
  if (!input) return [];
  for (const raw of input) {
    if (typeof raw !== 'string') continue;
    const slot = raw.trim();
    if (isValidSlot(slot)) set.add(slot);
  }
  return [...set].sort();
}

/** 全局提醒时段；未配置时回落到默认 08:00。 */
export function globalSlots(config: Config): string[] {
  const configured = normalizeSlots(config.reminderTimes || []);
  return configured.length > 0 ? configured : [CONFIG.REMINDER.DEFAULT_TIME];
}

/** 由配置与全部订阅推导出"所有可能触发的时刻"。 */
export function collectSlots(config: Config, subscriptions: Subscription[]): string[] {
  const set = new Set<string>(globalSlots(config));
  for (const sub of subscriptions) {
    if (sub.isActive === false) continue;
    for (const slot of normalizeSlots(sub.dailyReminderTimes || [])) set.add(slot);
  }
  return [...set].sort();
}

export async function readSlots(kv: Env['SUBSCRIPTIONS_KV']): Promise<string[] | null> {
  const raw = await kv.get(REMINDER_TIMES_KEY);
  if (!raw) return null;
  try {
    const parsed: unknown = JSON.parse(raw);
    if (!Array.isArray(parsed)) return null;
    return normalizeSlots(parsed);
  } catch {
    return null;
  }
}

export async function writeSlots(kv: Env['SUBSCRIPTIONS_KV'], slots: string[]): Promise<string[]> {
  const normalized = normalizeSlots(slots);
  await kv.put(REMINDER_TIMES_KEY, JSON.stringify(normalized));
  return normalized;
}
