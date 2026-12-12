/**
 * 通知格式化输出回归测试（P4 重构的逐字节对照）
 *
 * `notification-format.snapshot.json` 是重构前由基线实现生成的输出，
 * 重构后必须逐字节一致：格式化逻辑被抽成共享视图模型，但文案一个字都不能变。
 */
import { describe, it, expect, vi } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import {
  formatNotificationContent,
  formatWeChatMarkdownContent,
  formatWechatBotCompactContent,
  formatWeNotifyStructuredContent,
} from '../../src/services/notification';
import { FORMAT_CONFIG, FORMAT_SUBS, FORMAT_NOW } from '../fixtures/notificationFixture';

interface Snapshot {
  plain: string;
  markdown: string;
  compact: string;
  structured: string;
  plainNoLunar: string;
}

const expected: Snapshot = JSON.parse(
  readFileSync(resolve(__dirname, '../fixtures/notification-format.snapshot.json'), 'utf8')
) as Snapshot;

describe('通知格式化输出', () => {
  it('4 个格式化器输出与重构前快照逐字节一致', () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date(FORMAT_NOW));
    try {
      expect(formatNotificationContent(FORMAT_SUBS, FORMAT_CONFIG)).toBe(expected.plain);
      expect(formatWeChatMarkdownContent(FORMAT_SUBS, FORMAT_CONFIG)).toBe(expected.markdown);
      expect(formatWechatBotCompactContent(FORMAT_SUBS, FORMAT_CONFIG)).toBe(expected.compact);
      expect(formatWeNotifyStructuredContent(FORMAT_SUBS, FORMAT_CONFIG)).toBe(expected.structured);
    } finally {
      vi.useRealTimers();
    }
  });

  it('关闭农历显示时输出与重构前一致', () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date(FORMAT_NOW));
    try {
      expect(
        formatNotificationContent(FORMAT_SUBS, { ...FORMAT_CONFIG, showLunarGlobal: false })
      ).toBe(expected.plainNoLunar);
    } finally {
      vi.useRealTimers();
    }
  });
});
