/**
 * 管理页模板的关键契约
 *
 * 模板里的浏览器脚本写在 TS 模板字符串中，正则的反斜杠必须双写，
 * 否则下发到浏览器时会变成 /^(d{4}).../，日期输入永远匹配不上而静默退回 UTC 零点。
 */
import { renderAdminPage } from '../../src/templates/admin';

describe('renderAdminPage 的日期输入处理', () => {
  const html = renderAdminPage('UTC');

  it('dateInputToIso 的正则在下发到浏览器后仍然有效', () => {
    expect(html).toContain('/^(\\d{4})-(\\d{2})-(\\d{2})$/');
    expect(html).not.toContain('/^(d{4})-(d{2})-(d{2})$/');
  });

  it('表单提交不再把日期硬编码为 UTC 零点', () => {
    expect(html).not.toContain("new Date(startDate + 'T00:00:00Z')");
    expect(html).not.toContain("new Date(expiryDate + 'T00:00:00Z')");
  });
});

describe('管理页的数据导入导出入口', () => {
  const html = renderAdminPage('UTC');

  it('只保留完整备份与恢复，不再有 CSV 导入导出', () => {
    expect(html).toContain('id="backupBtn"');
    expect(html).toContain('id="importBackupInput"');
    expect(html).not.toContain('exportCsvBtn');
    expect(html).not.toContain('importCsvInput');
    expect(html).not.toContain('text/csv');
  });
});

describe('renderAdminPage 的测试通知入口', () => {
  const html = renderAdminPage('UTC');

  it('测试通知是卡片上常驻可见的按钮，不藏在 ··· 菜单里', () => {
    expect(html).toContain('class="test-notify-btn" data-action="test"');
    expect(html).toContain('<span>测试通知</span>');
  });

  it('··· 菜单里不再重复放测试通知，避免出现两个入口', () => {
    const menuBlock = html.slice(html.indexOf("'<div class=\"menu\">'"), html.indexOf("'</div>'"));
    expect(menuBlock).not.toContain('data-action="test"');
  });
});
