/**
 * Cloudflare Workers 入口文件
 * 负责请求分发和定时任务
 */

import { Env } from './types';
import { loginPage } from './templates/login';
import { handleDebugRequest } from './templates/debug';
import { handleApiRequest, handleAdminRequest } from './routes';
import { addSecurityHeaders, textResponse, htmlResponse } from './middleware/security';
import { APP_CSS, APP_CSS_HASH } from './styles/generated';
import { getSchedulerStub } from './services/scheduler';
import { runReminderCheck } from './services/reminder';
import { CONFIG } from './config/constants';

// Durable Object 必须从入口模块导出，wrangler 才能注册这个 class
export { ReminderScheduler } from './services/scheduler';

/** 预编译样式：内容哈希进 URL，可放心长缓存 */
function serveAppCss(): Response {
  return new Response(APP_CSS, {
    headers: {
      'Content-Type': 'text/css; charset=utf-8',
      'Cache-Control': 'public, max-age=31536000, immutable',
      ETag: `"${APP_CSS_HASH}"`,
    },
  });
}

export default {
  /**
   * HTTP 请求处理
   */
  async fetch(request: Request, env: Env, _ctx: ExecutionContext): Promise<Response> {
    const url = new URL(request.url);

    // 静态样式（构建期预编译产物）
    if (url.pathname === '/assets/app.css') {
      return serveAppCss();
    }

    // security.txt
    if (url.pathname === '/.well-known/security.txt') {
      // 只声明真实存在的联系方式；原先的 Encryption 指向一个并不存在的 /pgp-key.txt
      const content = `Contact: mailto:security@de5.net
Expires: 2027-01-01T00:00:00.000Z
Preferred-Languages: zh-cn, en
Canonical: https://${url.hostname}/.well-known/security.txt`;

      return textResponse(content);
    }

    // Debug page（需管理员登录）
    if (url.pathname === '/debug') {
      return addSecurityHeaders(await handleDebugRequest(request, env));
    }

    // API Routes
    if (url.pathname.startsWith('/api')) {
      return addSecurityHeaders(await handleApiRequest(request, env));
    }

    // Admin Routes
    if (url.pathname.startsWith('/admin')) {
      return addSecurityHeaders(await handleAdminRequest(request, env));
    }

    // Default: Login page
    return htmlResponse(loginPage, 200, { 'Cache-Control': 'no-store' });
  },

  /**
   * 定时任务（每小时一次心跳）
   *
   * 提醒的准时性由 Durable Object 的 alarm 负责；这里只做两件事：
   * 1) 让 DO 自愈：下次 alarm 丢了/已过期就重算；
   * 2) 门控兜底：只在"确实有提醒时刻落在窗口内"时才读订阅、发通知。
   *
   * 因此 1440 次/天的空转唤醒降到 24 次/天，且其中绝大多数只读 1 个小 key 就返回。
   */
  async scheduled(_event: ScheduledEvent, env: Env, ctx: ExecutionContext): Promise<void> {
    const stub = getSchedulerStub(env);

    if (stub) {
      try {
        await stub.fetch('https://scheduler/heartbeat', { method: 'POST' });
      } catch (error) {
        console.error('[定时任务] 调度器心跳失败，走门控兜底:', error);
      }
    }

    // 兜底路径：DO 未绑定时把窗口放宽到 1 小时，保证每小时的心跳能补上任意时刻的提醒
    const windowMs = stub ? CONFIG.REMINDER.CATCHUP_MS : CONFIG.REMINDER.CRON_WINDOW_MS;
    ctx.waitUntil(runReminderCheck(env, { logPrefix: '[cron]', windowMs }));
  },
};
