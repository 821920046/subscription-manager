import { Env } from '../types';
import { getConfig } from '../utils/config';
import { getSessionUser } from '../utils/session';
import { escapeHtml } from '../utils/html';
import { errorResponse } from '../middleware/security';

/**
 * 调试信息页（仅管理员可见）
 *
 * 该页曾以公开形式泄露管理员用户名、JWT 密钥是否存在及长度，现改为必须登录。
 */
export async function handleDebugRequest(request: Request, env: Env): Promise<Response> {
  const user = await getSessionUser(request, env);
  if (!user) {
    return errorResponse('Unauthorized', 401);
  }

  try {
    const config = await getConfig(env);
    const reminderSchedulerBound = !!env.REMINDER_SCHEDULER;

    return new Response(
      `<!DOCTYPE html>
<html>
<head>
  <meta charset="UTF-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0, viewport-fit=cover">
  <title>调试信息</title>
  <style>
    body { font-family: ui-monospace, SFMono-Regular, Menlo, monospace; padding: 24px; background: #f5f5f5; color: #111827; }
    .info { background: #fff; padding: 16px; margin: 12px 0; border-radius: 8px; border: 1px solid #e5e7eb; }
    .ok { color: #059669; }
    .bad { color: #dc2626; }
    a { color: #4f46e5; }
  </style>
</head>
<body>
  <h1>系统调试信息</h1>
  <div class="info">
    <h3>基本信息</h3>
    <p>时间: ${escapeHtml(new Date().toISOString())}</p>
    <p>路径: ${escapeHtml(new URL(request.url).pathname)}</p>
    <p class="${env.SUBSCRIPTIONS_KV ? 'ok' : 'bad'}">KV 绑定: ${env.SUBSCRIPTIONS_KV ? '✓' : '✗'}</p>
    <p class="${reminderSchedulerBound ? 'ok' : 'bad'}">精确调度器 (ReminderScheduler): ${reminderSchedulerBound ? '✓' : '✗ 未绑定，退回 cron 门控'}</p>
  </div>
  <div class="info">
    <h3>配置信息</h3>
    <p class="ok">配置可读: ✓</p>
    <p>管理员用户名: ${escapeHtml(config.adminUsername || '')}</p>
    <p>时区: ${escapeHtml(config.timezone || 'UTC')}</p>
    <p>提醒时段: ${escapeHtml((config.reminderTimes || []).join(', ') || '（未配置，默认 08:00）')}</p>
    <p>启用渠道: ${escapeHtml((config.enabledNotifiers || []).join(', ') || '（无）')}</p>
  </div>
  <div class="info">
    <h3>排查步骤</h3>
    <p>1. 确认 KV 命名空间已绑定为 SUBSCRIPTIONS_KV</p>
    <p>2. 访问 <a href="/admin">/admin</a> 查看订阅列表</p>
    <p>3. 异常时查看 Cloudflare Workers 实时日志</p>
  </div>
</body>
</html>`,
      { headers: { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store' } }
    );
  } catch (error: unknown) {
    const message = error instanceof Error ? error.message : String(error);
    return new Response(`调试页面错误: ${escapeHtml(message)}`, {
      status: 500,
      headers: { 'Content-Type': 'text/plain; charset=utf-8' },
    });
  }
}
