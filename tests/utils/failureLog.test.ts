/**
 * 失败日志解析边界
 *
 * 索引与日志条目都写在 KV 里，可能被旧版本写成不同形状。
 * 这里证明损坏数据会被跳过，而不是以 any 的形式进入渲染层。
 */
import { parseFailureLogIndex, parseFailureLogEntry } from '../../src/utils/failureLog';

describe('parseFailureLogIndex', () => {
  it('正常解析索引', () => {
    expect(
      parseFailureLogIndex('[{"key":"reminder_failure_1","id":1}]')
    ).toEqual([{ key: 'reminder_failure_1', id: 1 }]);
  });

  it('跳过形状不符的条目', () => {
    const raw = JSON.stringify([
      { key: 'ok', id: 1 },
      { key: 'missing-id' },
      { key: 123, id: 2 },
      null,
      'string',
    ]);
    expect(parseFailureLogIndex(raw)).toEqual([{ key: 'ok', id: 1 }]);
  });

  it('非法 JSON 返回空数组', () => {
    expect(parseFailureLogIndex('{bad')).toEqual([]);
    expect(parseFailureLogIndex('{}')).toEqual([]);
  });
});

describe('parseFailureLogEntry', () => {
  it('正常解析完整条目', () => {
    const raw = JSON.stringify({
      timestamp: '2026-01-01T00:00:00Z',
      title: '订阅到期提醒',
      failures: [{ channel: 'telegram', success: false }],
      successes: [{ channel: 'bark', success: true }],
    });
    expect(parseFailureLogEntry(raw)).toEqual({
      timestamp: '2026-01-01T00:00:00Z',
      title: '订阅到期提醒',
      failures: [{ channel: 'telegram', success: false }],
      successes: [{ channel: 'bark', success: true }],
    });
  });

  it('缺少必填字段时返回 null', () => {
    expect(parseFailureLogEntry('{"title":"x"}')).toBeNull();
    expect(parseFailureLogEntry('{"timestamp":"t"}')).toBeNull();
    expect(parseFailureLogEntry('[]')).toBeNull();
    expect(parseFailureLogEntry('broken')).toBeNull();
  });

  it('渠道列表被污染时过滤坏元素而不是整条丢弃', () => {
    const raw = JSON.stringify({
      timestamp: 't',
      title: 'x',
      failures: [{ channel: 'telegram', success: false }, { channel: 5 }, null],
      successes: 'not-an-array',
    });
    expect(parseFailureLogEntry(raw)).toEqual({
      timestamp: 't',
      title: 'x',
      failures: [{ channel: 'telegram', success: false }],
      successes: [],
    });
  });
});
