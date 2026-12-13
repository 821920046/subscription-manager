/**
 * 管理页模板的关键契约
 *
 * 模板里的浏览器脚本写在 TS 模板字符串中，正则的反斜杠必须双写，
 * 否则下发到浏览器时会变成 /^(d{4}).../，日期输入永远匹配不上而静默退回 UTC 零点。
 */
import { describe, it, expect } from 'vitest';
import { renderAdminPage } from '../../src/templates/admin';

describe('renderAdminPage 的日期输入处理', () => {
  const html = renderAdminPage('UTC');

  it('dateInputToIso 的正则在下发到浏览器后仍然有效', () => {
    expect(html).toContain('/^(\\d{4})-(\\d{2})-(\\d{2})$/');
    expect(html).not.toContain('/^(d{4})-(d{2})-(d{2})$/');
  });

  it('提交与 CSV 导入都不再把日期硬编码为 UTC 零点', () => {
    expect(html).not.toContain("new Date(startDate + 'T00:00:00Z')");
    expect(html).not.toContain("new Date(expiryDate + 'T00:00:00Z')");
    expect(html).not.toContain("new Date(String(value) + 'T00:00:00Z')");
  });
});
