/**
 * 日历页契约：token 注入、导航、月视图容器
 */
import { renderCalendarPage } from '../../src/templates/calendar';

describe('renderCalendarPage', () => {
  const html = renderCalendarPage('Asia/Shanghai', 'token-abc');

  it('注入配置时区与日历 token', () => {
    expect(html).toContain('"Asia/Shanghai"');
    expect(html).toContain('"token-abc"');
  });

  it('iCal 地址由运行时 origin 拼接，不硬编码域名', () => {
    expect(html).toContain("location.origin + '/api/calendar.ics?token='");
  });

  it('月视图容器与导航入口存在', () => {
    expect(html).toContain('id="calGrid"');
    expect(html).toContain('/admin/calendar');
  });

  it('前端正则反斜杠没有被模板字符串吞掉', () => {
    expect(html).toContain('/^(\\d{4})-(\\d{2})-(\\d{2})$/');
    expect(html).not.toContain('/^(d{4})-(d{2})-(d{2})$/');
  });

  it('没填币种的订阅按基础货币显示金额，而不是写死人民币', () => {
    expect(html).toContain('var BASE_CURRENCY = "CNY"');
    const usd = renderCalendarPage('UTC', 'token-abc', 'USD');
    expect(usd).toContain('var BASE_CURRENCY = "USD"');
    expect(usd).toContain('ev.sub.currency || BASE_CURRENCY');
    expect(usd).not.toContain("ev.sub.currency || 'CNY'");
  });

  it('月末日期在页面上按钳到月末的规则推进', () => {
    expect(html).toContain('Math.min(anchorDay, lastDay)');
    expect(html).toContain('advanceByPeriod(parts, sub, anchorDay)');
  });
});
