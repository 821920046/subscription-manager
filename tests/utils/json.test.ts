/**
 * JSON 安全解析工具
 *
 * 这些函数是 KV 数据的入口边界：损坏内容必须在边界变成 null/[]/{}
 * 并带上正确的静态类型，而不是把 any 泄漏到业务代码里。
 */
import {
  parseJson,
  isRecord,
  parseJsonObject,
  parseJsonArray,
  asStringArray,
  parseStringMap,
} from '../../src/utils/json';

describe('parseJson', () => {
  it('合法 JSON 返回对应值，非法 JSON 返回 undefined', () => {
    expect(parseJson('{"a":1}')).toEqual({ a: 1 });
    expect(parseJson('[1,2]')).toEqual([1, 2]);
    expect(parseJson('{broken')).toBeUndefined();
    expect(parseJson('')).toBeUndefined();
  });

  it('保留 JSON 原生值类型，不把字符串误判成对象', () => {
    expect(parseJson('null')).toBeNull();
    expect(parseJson('123')).toBe(123);
    expect(parseJson('"text"')).toBe('text');
  });
});

describe('isRecord', () => {
  it('只接受普通对象', () => {
    expect(isRecord({ a: 1 })).toBe(true);
    expect(isRecord([])).toBe(false);
    expect(isRecord(null)).toBe(false);
    expect(isRecord('x')).toBe(false);
    expect(isRecord(42)).toBe(false);
  });
});

describe('parseJsonObject', () => {
  it('对象正常解析，数组与非法内容返回 null', () => {
    expect(parseJsonObject('{"a":1}')).toEqual({ a: 1 });
    expect(parseJsonObject('[]')).toBeNull();
    expect(parseJsonObject('null')).toBeNull();
    expect(parseJsonObject('nope')).toBeNull();
  });
});

describe('parseJsonArray', () => {
  it('数组正常解析，对象与非法内容返回 null', () => {
    expect(parseJsonArray('[{"a":1}]')).toEqual([{ a: 1 }]);
    expect(parseJsonArray('{}')).toBeNull();
    expect(parseJsonArray('bad')).toBeNull();
  });
});

describe('asStringArray', () => {
  it('过滤掉非字符串元素', () => {
    expect(asStringArray(['email', 'telegram', 1, null, {}])).toEqual(['email', 'telegram']);
  });

  it('非数组输入返回空数组', () => {
    expect(asStringArray('email')).toEqual([]);
    expect(asStringArray(null)).toEqual([]);
  });
});

describe('parseStringMap', () => {
  it('只保留字符串值', () => {
    expect(parseStringMap('{"Authorization":"Bearer x","n":1}')).toEqual({
      Authorization: 'Bearer x',
    });
  });

  it('非法 JSON 或非对象返回空对象', () => {
    expect(parseStringMap('{bad')).toEqual({});
    expect(parseStringMap('["a"]')).toEqual({});
  });
});
