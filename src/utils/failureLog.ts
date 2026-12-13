/**
 * 失败日志的 KV 读写类型边界
 *
 * 索引与日志条目都来自 KV 中的 JSON。此前 api.ts 与 notification.ts
 * 各自定义了一份形状类型并直接 `JSON.parse` 成 any，两处都可能把
 * 损坏数据当成正常日志渲染。这里把解析与校验收敛到一处。
 */

import { isRecord, parseJsonArray, parseJsonObject } from './json';

export interface FailureLogChannel {
  channel: string;
  success: boolean;
}

export interface FailureLogEntry {
  timestamp: string;
  title: string;
  failures: FailureLogChannel[];
  successes: FailureLogChannel[];
}

export interface FailureLogIndexItem {
  key: string;
  id: number;
}

/** 解析提醒失败索引，跳过形状不符的条目。 */
export function parseFailureLogIndex(text: string): FailureLogIndexItem[] {
  const items = parseJsonArray(text);
  if (!items) return [];
  return items.flatMap((item: unknown): FailureLogIndexItem[] =>
    isRecord(item) && typeof item.key === 'string' && typeof item.id === 'number'
      ? [{ key: item.key, id: item.id }]
      : []
  );
}

function parseChannels(value: unknown): FailureLogChannel[] {
  if (!Array.isArray(value)) return [];
  return value.flatMap((item: unknown): FailureLogChannel[] =>
    isRecord(item) && typeof item.channel === 'string' && typeof item.success === 'boolean'
      ? [{ channel: item.channel, success: item.success }]
      : []
  );
}

/** 解析单条失败日志；缺少必要字段时返回 null。 */
export function parseFailureLogEntry(text: string): FailureLogEntry | null {
  const obj = parseJsonObject(text);
  if (!obj || typeof obj.timestamp !== 'string' || typeof obj.title !== 'string') {
    return null;
  }
  return {
    timestamp: obj.timestamp,
    title: obj.title,
    failures: parseChannels(obj.failures),
    successes: parseChannels(obj.successes),
  };
}
