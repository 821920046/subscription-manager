/**
 * 备份文件的校验与恢复计划
 *
 * KV 没有事务，导入无法做到真正原子。策略是：
 * 1) 先在内存里把整个备份校验完（any 在边界收窄为具体类型）；
 * 2) 校验通过后先写订阅条目，再写索引，最后写配置；
 *   即使中途失败，最坏情况是索引与条目暂时不一致，可用 reindex 自愈。
 * 3) 配置只恢复白名单键，绝不覆盖 JWT_SECRET / THIRD_PARTY_TOKEN /
 *    CALENDAR_TOKEN / TOKEN_VALID_FROM 等安全凭据，避免备份泄露导致会话被接管。
 */

import { Subscription } from '../types';
import { isRecord, parseJsonObject } from './json';

type RestorableValue = string | number | boolean | string[];

export interface BackupPayload {
  version: number;
  exportedAt: string;
  subscriptions: Subscription[];
  config?: Record<string, RestorableValue>;
}

/** 允许从备份恢复的配置键（仅展示/业务设置，不含任何密钥） */
export const RESTORABLE_CONFIG_KEYS = [
  'TIMEZONE',
  'REMINDER_TIMES',
  'SHOW_LUNAR',
  'ENABLED_NOTIFIERS',
  'BASE_CURRENCY',
  'EXCHANGE_RATES',
  'MONTHLY_BUDGET',
  'BARK_SERVER',
  'BARK_IS_ARCHIVE',
  'WECHATBOT_MSG_TYPE',
  'WECHATBOT_AT_ALL',
  'WEBHOOK_METHOD',
  'WEBHOOK_PAYLOAD_MODE',
  'WEBHOOK_HEADERS',
  'WEBHOOK_TEMPLATE',
] as const;

const STRING_KEYS = new Set<string>(RESTORABLE_CONFIG_KEYS);

function AsString(value: unknown): string | null {
  return typeof value === 'string' ? value : null;
}

function parseSubscription(value: unknown): Subscription | null {
  if (!isRecord(value)) return null;
  if (typeof value.id !== 'string' || !value.id) return null;
  if (typeof value.name !== 'string' || !value.name) return null;
  if (typeof value.expiryDate !== 'string' || !value.expiryDate) return null;
  if (Number.isNaN(new Date(value.expiryDate).getTime())) return null;

  const sub: Subscription = {
    id: value.id,
    name: value.name,
    expiryDate: value.expiryDate,
    isActive: value.isActive !== false,
    autoRenew: value.autoRenew !== false,
  };
  const optionalStrings = [
    'customType',
    'country',
    'phone',
    'notes',
    'cancelByDate',
    'weNotifyUserIds',
    'wechatBotKeys',
    'emailAddresses',
  ] as const;
  for (const key of optionalStrings) {
    const v = AsString(value[key]);
    if (v !== null) (sub as unknown as Record<string, unknown>)[key] = v;
  }
  if (typeof value.startDate === 'string') sub.startDate = value.startDate;
  if (typeof value.periodValue === 'number' && Number.isFinite(value.periodValue)) {
    sub.periodValue = value.periodValue;
  }
  if (value.periodUnit === 'day' || value.periodUnit === 'month' || value.periodUnit === 'year') {
    sub.periodUnit = value.periodUnit;
  }
  if (typeof value.price === 'number' && Number.isFinite(value.price)) sub.price = value.price;
  if (typeof value.reminderDays === 'number' && Number.isFinite(value.reminderDays)) {
    sub.reminderDays = value.reminderDays;
  }
  if (typeof value.useLunar === 'boolean') sub.useLunar = value.useLunar;
  if (Array.isArray(value.dailyReminderTimes)) {
    sub.dailyReminderTimes = value.dailyReminderTimes.filter(
      (s: unknown): s is string => typeof s === 'string' && /^\d{2}:\d{2}$/.test(s)
    );
  }
  return sub;
}

/** 解析并严格校验备份文本；任何一条订阅不合法就整体拒绝 */
export function parseBackup(text: string): BackupPayload | null {
  const obj = parseJsonObject(text);
  if (!obj || obj.version !== 1 || !Array.isArray(obj.subscriptions)) return null;
  const subscriptions: Subscription[] = [];
  const seen = new Set<string>();
  for (const raw of obj.subscriptions) {
    const sub = parseSubscription(raw);
    if (!sub || seen.has(sub.id)) return null;
    seen.add(sub.id);
    subscriptions.push(sub);
  }

  let config: Record<string, RestorableValue> | undefined;
  if (isRecord(obj.config)) {
    const result: Record<string, RestorableValue> = {};
    for (const [key, value] of Object.entries(obj.config)) {
      if (!STRING_KEYS.has(key)) continue;
      if (typeof value === 'string' || typeof value === 'number' || typeof value === 'boolean') {
        result[key] = value;
      } else if (Array.isArray(value)) {
        const strings = value.filter((v): v is string => typeof v === 'string');
        if (strings.length === value.length) {
          result[key] = strings;
        }
      }
    }
    config = result;
  }

  return {
    version: 1,
    exportedAt: typeof obj.exportedAt === 'string' ? obj.exportedAt : '',
    subscriptions,
    ...(config ? { config } : {}),
  };
}
