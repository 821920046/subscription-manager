/**
 * Admin 路由处理器
 * 处理所有 /admin/* 路由
 */

import { Env } from '../types';
import { renderAdminPageWithCurrency } from '../templates/admin';
import { renderCalendarPage } from '../templates/calendar';
import { renderConfigPage } from '../templates/config';
import { getConfig } from '../utils/config';
import { getSessionUser } from '../utils/session';
import { htmlResponse, redirectResponse } from '../middleware/security';

/**
 * 处理 Admin 请求
 *
 * 页面本身只有几十 KB 且依赖登录态，使用 `no-cache` + ETag 让浏览器每次校验、
 * 命中时返回 304 空体，从而把"重复打开"的传输量压到只剩 API JSON。
 */
export async function handleAdminRequest(request: Request, env: Env): Promise<Response> {
  try {
    const user = await getSessionUser(request, env);
    if (!user) {
      return redirectResponse('/');
    }

    const url = new URL(request.url);
    const isConfig = url.pathname === '/admin/config';
    const isCalendar = url.pathname === '/admin/calendar';
    // 时区在服务端注入页面：客户端不再自己猜时区，日期与"剩余天数"口径一致
    const config = await getConfig(env);
    const timezone = config.timezone || 'UTC';
    const html = isConfig
      ? renderConfigPage(timezone)
      : isCalendar
        ? renderCalendarPage(timezone, config.calendarToken || '', config.baseCurrency || 'CNY')
        : renderAdminPageWithCurrency(timezone, {
            base: config.baseCurrency || 'CNY',
            rates: config.exchangeRates || {},
            budget: config.monthlyBudget || 0,
          });

    // 弱校验 ETag：模板由常量与少量配置拼接，长度 + 路径足以区分版本
    const etag = `W/"${html.length}-${isConfig ? 'cfg' : isCalendar ? 'cal' : 'list'}"`;
    if (request.headers.get('If-None-Match') === etag) {
      return new Response(null, {
        status: 304,
        headers: { ETag: etag, 'Cache-Control': 'no-cache' },
      });
    }

    return htmlResponse(html, 200, {
      ETag: etag,
      'Cache-Control': 'no-cache',
    });
  } catch (error) {
    console.error('[Admin] Error:', error);
    return new Response('Internal Server Error', { status: 500 });
  }
}
