/**
 * API 路由处理器
 * 处理所有 /api/* 路由
 */

import { Config, Env } from '../types';
import { SubscriptionService } from '../services/subscription';
import {
  sendNotificationToAllChannels,
  sendTelegramNotification,
  sendNotifyXNotification,
  sendWeNotifyEdgeNotification,
  sendWebhookNotification,
  sendWechatBotNotification,
  sendWeChatOfficialAccountNotification,
  sendEmailNotification,
  sendBarkNotification,
  formatNotificationContent,
  CHANNEL_LABELS,
} from '../services/notification';
import { getConfig, getRawConfig, clearConfigCache } from '../utils/config';
import {
  generateJWT,
  generateRandomSecret,
  hashPasswordPBKDF2,
  timingSafeEqual,
} from '../utils/auth';
import { verifyAdminPassword } from '../utils/config';
import { getSessionUser } from '../utils/session';
import { isRateLimited, getClientIP } from '../middleware/rateLimit';
import { CONFIG } from '../config/constants';
import { dayDiffInTimezone } from '../utils/date';
import { lunarCalendar, lunarBiz, LUNAR_MAX_YEAR } from '../utils/lunar';
import { requestReschedule } from '../services/scheduler';
import { z } from 'zod';
import {
  LoginSchema,
  ThirdPartyNotifySchema,
  ConfigSchema,
  TestNotificationSchema,
  SubscriptionSchema,
  SubscriptionUpdateSchema,
  CalcExpirySchema,
} from '../utils/validation';
import { jsonResponse, errorResponse, redirectResponse } from '../middleware/security';
import { FailureLogEntry, parseFailureLogEntry, parseFailureLogIndex } from '../utils/failureLog';
import { buildCalendarEvents, buildIcs } from '../utils/ical';
import { parseBackup, RESTORABLE_CONFIG_KEYS } from '../utils/backup';
import { addPeriodClamped } from '../utils/period';
import { BodyTooLargeError, MAX_BODY_BYTES, readBodyText } from '../utils/http';
import { parseJsonObject } from '../utils/json';

/**
 * API 路由上下文
 */
interface ApiContext {
  request: Request;
  env: Env;
  url: URL;
  path: string;
  method: string;
  config: Config;
  ip: string;
}

// 含敏感凭据的配置键：GET 时以掩码占位回传，POST/测试时若仍为掩码则视为“未修改”
const SECRET_CONFIG_KEYS = [
  'TG_BOT_TOKEN',
  'NOTIFYX_API_KEY',
  'WENOTIFY_TOKEN',
  'WECHAT_OA_APPSECRET',
  'RESEND_API_KEY',
  'BARK_DEVICE_KEY',
] as const;
const SECRET_MASK = '__SECRET_UNCHANGED__';

/**
 * CSRF 纵深防御：校验写请求的 Origin 是否与当前主机同源。
 * 无 Origin 头（多为非浏览器客户端）放行；浏览器发起的跨站写请求必带 Origin。
 */
function isSameOrigin(ctx: ApiContext): boolean {
  const origin = ctx.request.headers.get('Origin');
  if (!origin) return true;
  try {
    return new URL(origin).host === ctx.url.host;
  } catch {
    return false;
  }
}

/**
 * 健康检查端点（公开，不含任何敏感信息）
 */
function handleHealth(ctx: ApiContext): Response {
  return jsonResponse(
    {
      status: 'ok',
      kvBound: !!ctx.env.SUBSCRIPTIONS_KV,
      timestamp: new Date().toISOString(),
    },
    200,
    { 'Cache-Control': 'no-store' }
  );
}

type JsonBodyResult =
  | { ok: true; json: Record<string, unknown> }
  | { ok: false; response: Response };

/**
 * 读取 JSON 请求体并限制大小。
 *
 * 所有读取请求体的接口都应经由这里：Worker 内存上限只有 128 MB，而平台允许的请求体
 * 远大于此，不设上限时任何人都能用一个超大请求把 isolate 撑爆。超过上限返回 413。
 */
async function readJsonBody(
  ctx: ApiContext,
  maxBytes = MAX_BODY_BYTES.json
): Promise<JsonBodyResult> {
  let text: string;
  try {
    text = await readBodyText(ctx.request, maxBytes);
  } catch (error: unknown) {
    if (error instanceof BodyTooLargeError) {
      return { ok: false, response: errorResponse('请求体过大', 413) };
    }
    return { ok: false, response: errorResponse('无法读取请求体', 400) };
  }
  const json = parseJsonObject(text);
  if (!json) {
    return { ok: false, response: errorResponse('Invalid request', 400) };
  }
  return { ok: true, json };
}

/**
 * 处理 API 请求
 */
export async function handleApiRequest(request: Request, env: Env): Promise<Response> {
  const url = new URL(request.url);
  const path = url.pathname.slice(4); // Remove '/api'
  const method = request.method;
  const config = await getConfig(env);
  const ip = getClientIP(request);

  const ctx: ApiContext = { request, env, url, path, method, config, ip };

  // 公开 API 路由
  if (path === '/login' && method === 'POST') {
    return handleLogin(ctx);
  }

  if (path === '/logout' && (method === 'GET' || method === 'POST')) {
    return handleLogout(ctx);
  }

  if (path === '/health' && method === 'GET') {
    return handleHealth(ctx);
  }

  if (path.startsWith('/notify/') && method === 'POST') {
    return handleThirdPartyNotify(ctx);
  }

  // iCal 订阅源：日历 App 无法携带 Cookie，改用 URL token 鉴权
  if (path === '/calendar.ics' && method === 'GET') {
    return handleCalendarFeed(ctx);
  }

  // 需要认证的路由
  const user = await getSessionUser(request, env);
  if (!user) {
    return errorResponse('Unauthorized', 401);
  }

  // CSRF 纵深防御：对基于 Cookie 鉴权的写操作校验同源
  if ((method === 'POST' || method === 'PUT' || method === 'DELETE') && !isSameOrigin(ctx)) {
    return errorResponse('Cross-origin request forbidden', 403);
  }

  // 认证后的路由
  if (path === '/config') {
    return handleConfigApi(ctx, method);
  }

  if (path === '/failure-logs' && method === 'GET') {
    return handleFailureLogs(ctx);
  }

  if (path === '/test-notification' && method === 'POST') {
    return handleTestNotification(ctx);
  }

  if (path === '/subscriptions') {
    return handleSubscriptionsApi(ctx);
  }

  if (path.startsWith('/subscriptions/')) {
    return handleSubscriptionByIdApi(ctx);
  }

  if (path === '/export' && method === 'GET') {
    return handleExport(ctx);
  }

  if (path === '/import' && method === 'POST') {
    return handleImport(ctx);
  }

  if (path === '/lunar' && method === 'GET') {
    return handleLunarLookup(ctx);
  }

  if (path === '/calc-expiry' && method === 'POST') {
    return handleCalcExpiry(ctx);
  }

  if (path === '/reindex' && method === 'POST') {
    return handleReindex(ctx);
  }

  return errorResponse('Not Found', 404);
}

/**
 * 登录处理
 */
async function handleLogin(ctx: ApiContext): Promise<Response> {
  try {
    const limited = await isRateLimited(
      ctx.env.SUBSCRIPTIONS_KV,
      'login',
      ctx.ip,
      CONFIG.RATE_LIMIT.LOGIN.maxRequests
    );
    if (limited) {
      return errorResponse('请求过于频繁', 429);
    }

    const read = await readJsonBody(ctx);
    if (!read.ok) return read.response;
    const body = await LoginSchema.parseAsync(read.json);

    const expectedUser = ctx.config.adminUsername || 'admin';
    const expectedPass = ctx.config.adminPassword || 'password';
    const inputUser = body.username;
    const inputPass = body.password;

    const ok = inputUser === expectedUser && (await verifyAdminPassword(inputPass, expectedPass));

    if (ok) {
      await migrateLegacyPasswordHash(ctx, inputPass, expectedPass);
      const token = await generateJWT(body.username, ctx.config.jwtSecret!);
      const secureFlag = ctx.url.protocol === 'https:' ? '; Secure' : '';
      return jsonResponse({ success: true }, 200, {
        'Set-Cookie': `token=${token}; HttpOnly; Path=/; SameSite=Lax; Max-Age=86400${secureFlag}`,
      });
    } else {
      return jsonResponse({ success: false, message: '用户名或密码错误' });
    }
  } catch (e: unknown) {
    if (e instanceof z.ZodError) {
      return errorResponse(e.issues[0].message, 400);
    }
    return errorResponse('Invalid request', 400);
  }
}

/**
 * 密码哈希渐进迁移
 *
 * 旧版本存的是 `HASHED:<bcrypt>` 或明文。这里在"验证成功之后"才重哈希为
 * WebCrypto PBKDF2 并写回，因此不需要停机、不需要强制改密。
 *
 * 注意：这里刻意**不用** `ctx.waitUntil()` 把写入挪到响应之后——CPU 预算是按整次
 * invocation 计的，waitUntil 只省用户感知延迟，不省 CPU。真正的修复是把 PBKDF2
 * 迭代降到 5,000：验证 3.8 ms + 重哈希 3.8 ms ≈ 7.6 ms，留在免费档 10 ms 内。
 * 写入本身是 I/O，等待时间不计入 CPU。
 */
async function migrateLegacyPasswordHash(
  ctx: ApiContext,
  plainPassword: string,
  storedPassword: string
): Promise<void> {
  if (storedPassword.startsWith('PBKDF2:')) return;
  try {
    const newHash = await hashPasswordPBKDF2(plainPassword);
    const raw = await getRawConfig(ctx.env);
    raw.ADMIN_PASSWORD = newHash;
    await ctx.env.SUBSCRIPTIONS_KV.put('config', JSON.stringify(raw));
    clearConfigCache();
    console.log('[登录] 旧密码哈希已迁移为 PBKDF2');
  } catch (error) {
    console.error('[登录] 密码哈希迁移失败（不影响本次登录）:', error);
  }
}

/**
 * 登出处理
 */
async function handleLogout(ctx: ApiContext): Promise<Response> {
  // 服务端吸销：将 TOKEN_VALID_FROM 置为当前时间，使所有已签发的旧 token 立即失效。
  // 登出是公开路由（不走统一 CSRF 门禁），因此必须自己校验：
  // 1) 请求方确实持有有效会话，否则任何人都可让全站用户强制掉线；
  // 2) 写操作同源，避免跨站诱导登出。
  // 无会话时仍然清除本地 Cookie，让匿名访问者能正常跳回登录页。
  const user = await getSessionUser(ctx.request, ctx.env);
  if (user && isSameOrigin(ctx)) {
    try {
      const raw = await getRawConfig(ctx.env);
      raw.TOKEN_VALID_FROM = Math.floor(Date.now() / 1000);
      await ctx.env.SUBSCRIPTIONS_KV.put('config', JSON.stringify(raw));
      clearConfigCache();
    } catch (e) {
      console.error('[Logout] 写入吸销时间失败', e);
    }
  }
  const secureFlag = ctx.url.protocol === 'https:' ? '; Secure' : '';
  return redirectResponse('/', 302, {
    'Set-Cookie': `token=; HttpOnly; Path=/; SameSite=Lax; Max-Age=0${secureFlag}`,
  });
}

/**
 * 第三方通知 API
 */
async function handleThirdPartyNotify(ctx: ApiContext): Promise<Response> {
  try {
    const limited = await isRateLimited(
      ctx.env.SUBSCRIPTIONS_KV,
      'notify',
      ctx.ip,
      CONFIG.RATE_LIMIT.NOTIFY.maxRequests
    );
    if (limited) {
      return errorResponse('请求过于频繁', 429);
    }

    const tokenHeader = ctx.request.headers.get('X-Notify-Token') || '';
    const tokenQuery = ctx.url.searchParams.get('token') || '';
    const providedToken = tokenHeader || tokenQuery;

    if (!providedToken || !timingSafeEqual(providedToken, ctx.config.thirdPartyToken || '')) {
      return errorResponse('Unauthorized', 403);
    }

    const read = await readJsonBody(ctx);
    if (!read.ok) return read.response;
    const body = await ThirdPartyNotifySchema.parseAsync(read.json);

    await sendNotificationToAllChannels(
      body.title,
      body.content,
      ctx.config,
      ctx.env,
      '[第三方API]'
    );

    return jsonResponse({
      message: '发送成功',
      response: { errcode: 0, errmsg: 'ok', msgid: 'MSGID' + Date.now() },
    });
  } catch (error: unknown) {
    if (error instanceof z.ZodError) {
      return errorResponse(error.issues[0].message, 400);
    }
    const message = error instanceof Error ? error.message : '未知错误';
    return jsonResponse(
      {
        message: '发送失败',
        response: { errcode: 1, errmsg: message },
      },
      500
    );
  }
}

/**
 * 配置 API
 */
async function handleConfigApi(ctx: ApiContext, method: string): Promise<Response> {
  if (method === 'GET') {
    const rawConfig = await getRawConfig(ctx.env);
    const safeConfig = { ...rawConfig };
    delete safeConfig.JWT_SECRET;
    delete safeConfig.ADMIN_PASSWORD;
    delete safeConfig.THIRD_PARTY_TOKEN;
    delete safeConfig.CALENDAR_TOKEN;
    // 敏感凭据不回传明文：非空则以掩码占位，前端原样回填；保存/测试时掩码会被视为“未修改”
    for (const key of SECRET_CONFIG_KEYS) {
      const value = safeConfig[key];
      if (typeof value === 'string' && value.length > 0) {
        safeConfig[key] = SECRET_MASK;
      }
    }
    // 配置中含敏感凭据，禁止中间缓存/浏览器缓存
    return jsonResponse(safeConfig, 200, { 'Cache-Control': 'no-store' });
  }

  if (method === 'POST') {
    try {
      const read = await readJsonBody(ctx);
      if (!read.ok) return read.response;
      const body = await ConfigSchema.partial().parseAsync(read.json);
      const currentRawConfig = await getRawConfig(ctx.env);

      // 仅覆盖请求中显式提供的字段，避免部分更新时清空其它已保存配置
      const providedKeys = new Set(Object.keys(read.json));
      const bodyRecord = body as Record<string, unknown>;
      const updatedConfig: Record<string, unknown> = { ...currentRawConfig };
      for (const key of providedKeys) {
        if (key === 'ADMIN_PASSWORD') continue; // 密码单独处理
        if (!(key in bodyRecord)) continue;
        // 敏感字段仍为掩码占位 => 用户未修改，保留原值
        if (
          (SECRET_CONFIG_KEYS as readonly string[]).includes(key) &&
          bodyRecord[key] === SECRET_MASK
        ) {
          continue;
        }
        updatedConfig[key] = bodyRecord[key];
      }

      // 管理员密码：仅在显式提供且非空时更新，并以 WebCrypto PBKDF2 ���盐哈希后存储
      if (typeof body.ADMIN_PASSWORD === 'string' && body.ADMIN_PASSWORD.length > 0) {
        updatedConfig.ADMIN_PASSWORD = await hashPasswordPBKDF2(body.ADMIN_PASSWORD);
      }

      // 确保第三方 Token / JWT 密钥存在
      if (
        !updatedConfig.THIRD_PARTY_TOKEN ||
        updatedConfig.THIRD_PARTY_TOKEN === 'your-secret-key'
      ) {
        updatedConfig.THIRD_PARTY_TOKEN = generateRandomSecret();
      }

      if (!updatedConfig.JWT_SECRET || updatedConfig.JWT_SECRET === 'your-secret-key') {
        updatedConfig.JWT_SECRET = generateRandomSecret();
      }

      await ctx.env.SUBSCRIPTIONS_KV.put('config', JSON.stringify(updatedConfig));

      // 清除配置缓存
      clearConfigCache();

      // 提醒时段 / 时区可能变了：重算门控集合并让调度器重排
      await new SubscriptionService(ctx.env).syncReminderSlots();
      await requestReschedule(ctx.env);

      return jsonResponse({ success: true });
    } catch (error: unknown) {
      if (error instanceof z.ZodError) {
        return errorResponse(error.issues[0].message, 400);
      }
      const message = error instanceof Error ? error.message : '未知错误';
      return errorResponse(message, 400);
    }
  }

  return errorResponse('Method not allowed', 405);
}

/**
 * 失败日志 API
 */
async function handleFailureLogs(ctx: ApiContext): Promise<Response> {
  try {
    const idxRaw = await ctx.env.SUBSCRIPTIONS_KV.get('reminder_failure_index');
    const idx = idxRaw ? parseFailureLogIndex(idxRaw) : [];
    const limit = parseInt(ctx.url.searchParams.get('limit') || '50');
    const keys = idx.slice(-limit).reverse();
    const out: Array<FailureLogEntry & { key: string; id: number }> = [];

    for (const item of keys) {
      const raw = await ctx.env.SUBSCRIPTIONS_KV.get(item.key);
      if (!raw) continue;
      const entry = parseFailureLogEntry(raw);
      if (!entry) continue;
      out.push({ key: item.key, id: item.id, ...entry });
    }
    return jsonResponse(out);
  } catch (e: unknown) {
    const message = e instanceof Error ? e.message : '未知错误';
    return errorResponse(message, 500);
  }
}

/**
 * 测试通知 API
 */
async function handleTestNotification(ctx: ApiContext): Promise<Response> {
  try {
    const read = await readJsonBody(ctx);
    if (!read.ok) return read.response;
    // 使用 Zod 验证
    const body = await TestNotificationSchema.parseAsync(read.json);
    // 掩码占位视为“未修改”，回退到已保存的凭据
    const bodyRec = body as Record<string, unknown>;
    for (const key of SECRET_CONFIG_KEYS) {
      if (bodyRec[key] === SECRET_MASK) bodyRec[key] = '';
    }

    let success = false;
    const tempConfig = { ...ctx.config };

    switch (body.type) {
      case 'telegram':
        tempConfig.telegram = {
          botToken: body.TG_BOT_TOKEN || ctx.config.telegram?.botToken || '',
          chatId: body.TG_CHAT_ID || ctx.config.telegram?.chatId || '',
        };
        success = await sendTelegramNotification('*测试通知*\n\n这是一条测试通知...', tempConfig);
        break;

      case 'notifyx':
        tempConfig.notifyx = {
          apiKey: body.NOTIFYX_API_KEY || ctx.config.notifyx?.apiKey || '',
        };
        success = await sendNotifyXNotification(
          '测试通知',
          '## 测试通知...',
          '测试描述',
          tempConfig
        );
        break;

      case 'wenotify':
        tempConfig.wenotify = {
          url: body.WENOTIFY_URL || ctx.config.wenotify?.url || '',
          token: body.WENOTIFY_TOKEN || ctx.config.wenotify?.token || '',
          userid: body.WENOTIFY_USERID || ctx.config.wenotify?.userid || '',
          templateId: body.WENOTIFY_TEMPLATE_ID || ctx.config.wenotify?.templateId || '',
        };
        success = await sendWeNotifyEdgeNotification('测试通知', '测试通知...', tempConfig, true);
        break;

      case 'webhook':
        tempConfig.webhook = {
          url: body.WEBHOOK_URL || ctx.config.webhook?.url || '',
          method: body.WEBHOOK_METHOD || ctx.config.webhook?.method || 'POST',
          headers: body.WEBHOOK_HEADERS || ctx.config.webhook?.headers || '',
          template: body.WEBHOOK_TEMPLATE || ctx.config.webhook?.template || '',
          payloadMode: body.WEBHOOK_PAYLOAD_MODE || ctx.config.webhook?.payloadMode || 'auto',
        };
        success = await sendWebhookNotification('测试通知', '测试通知...', tempConfig);
        break;

      case 'wechatbot':
        tempConfig.wechatBot = {
          webhook: body.WECHATBOT_WEBHOOK || ctx.config.wechatBot?.webhook || '',
          msgType: body.WECHATBOT_MSG_TYPE || ctx.config.wechatBot?.msgType || 'text',
          atMobiles: body.WECHATBOT_AT_MOBILES || ctx.config.wechatBot?.atMobiles || '',
          atAll: body.WECHATBOT_AT_ALL || ctx.config.wechatBot?.atAll || 'false',
        };
        success = await sendWechatBotNotification('测试通知', '测试通知...', tempConfig);
        break;

      case 'wechatOfficialAccount':
        tempConfig.wechatOfficialAccount = {
          appId: body.WECHAT_OA_APPID || ctx.config.wechatOfficialAccount?.appId || '',
          appSecret: body.WECHAT_OA_APPSECRET || ctx.config.wechatOfficialAccount?.appSecret || '',
          templateId:
            body.WECHAT_OA_TEMPLATE_ID || ctx.config.wechatOfficialAccount?.templateId || '',
          userIds: body.WECHAT_OA_USERIDS || ctx.config.wechatOfficialAccount?.userIds || '',
        };
        success = await sendWeChatOfficialAccountNotification(
          '测试通知',
          '这是一条测试通知',
          tempConfig,
          ctx.env
        );
        break;

      case 'email':
        tempConfig.email = {
          resendApiKey: body.RESEND_API_KEY || ctx.config.email?.resendApiKey || '',
          fromEmail: body.EMAIL_FROM || ctx.config.email?.fromEmail || '',
          toEmail: body.EMAIL_TO || ctx.config.email?.toEmail || '',
        };
        success = await sendEmailNotification('测试通知', '测试通知...', tempConfig);
        break;

      case 'bark':
        tempConfig.bark = {
          server: body.BARK_SERVER || ctx.config.bark?.server || '',
          deviceKey: body.BARK_DEVICE_KEY || ctx.config.bark?.deviceKey || '',
          isArchive: body.BARK_IS_ARCHIVE || ctx.config.bark?.isArchive || 'false',
        };
        success = await sendBarkNotification('测试通知', '测试通知...', tempConfig);
        break;
    }

    return jsonResponse({
      success,
      message: success ? '发送成功' : '发送失败',
    });
  } catch (error: unknown) {
    if (error instanceof z.ZodError) {
      return errorResponse(error.issues[0].message, 400);
    }
    const message = error instanceof Error ? error.message : '未知错误';
    return jsonResponse({ success: false, message }, 200);
  }
}

/**
 * 农历换算（前端不再内联农历表与算法，统一走这里）
 * GET /api/lunar?date=YYYY-MM-DD
 */
function handleLunarLookup(ctx: ApiContext): Response {
  const date = ctx.url.searchParams.get('date') || '';
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(date);
  if (!match) {
    return errorResponse('日期格式应为 YYYY-MM-DD', 400);
  }
  const lunar = lunarCalendar.solar2lunar(Number(match[1]), Number(match[2]), Number(match[3]));
  if (!lunar) {
    return jsonResponse({ fullStr: '', monthStr: '', dayStr: '' });
  }
  return jsonResponse({
    fullStr: lunar.fullStr,
    monthStr: lunar.monthStr,
    dayStr: lunar.dayStr,
  });
}

/** 解析 `YYYY-MM-DD` 为 UTC 零点（与前端日期框口径一致） */
function parseDateOnly(value: string): Date | null {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value);
  if (!match) return null;
  const date = new Date(Date.UTC(Number(match[1]), Number(match[2]) - 1, Number(match[3])));
  return Number.isNaN(date.getTime()) ? null : date;
}

function formatDateOnly(date: Date): string {
  const year = date.getUTCFullYear();
  const month = String(date.getUTCMonth() + 1).padStart(2, '0');
  const day = String(date.getUTCDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

/**
 * 按周期推算到期日（含农历周期）
 * POST /api/calc-expiry { startDate, periodValue, periodUnit, useLunar }
 */
async function handleCalcExpiry(ctx: ApiContext): Promise<Response> {
  try {
    const read = await readJsonBody(ctx);
    if (!read.ok) return read.response;
    const body = await CalcExpirySchema.parseAsync(read.json);
    const start = parseDateOnly(body.startDate);
    if (!start) {
      return errorResponse('开始日期格式应为 YYYY-MM-DD', 400);
    }

    if (body.useLunar) {
      const lunar = lunarCalendar.solar2lunar(
        start.getUTCFullYear(),
        start.getUTCMonth() + 1,
        start.getUTCDate()
      );
      if (!lunar) {
        return errorResponse(`农历日期超出支持范围（1900-${LUNAR_MAX_YEAR} 年）`, 400);
      }
      const nextLunar = lunarBiz.addLunarPeriod(lunar, body.periodValue, body.periodUnit);
      const solar = lunarBiz.lunar2solar(nextLunar);
      if (!solar) {
        return errorResponse('农历换算失败，请检查日期', 400);
      }
      return jsonResponse({
        expiryDate: `${solar.year}-${String(solar.month).padStart(2, '0')}-${String(solar.day).padStart(2, '0')}`,
      });
    }

    // 目标月没有对应日期时钳到月末（1-31 + 1 月 = 2-28），不溢出到 3 月
    const next = addPeriodClamped(start, body.periodUnit, body.periodValue);
    return jsonResponse({ expiryDate: formatDateOnly(next) });
  } catch (error: unknown) {
    if (error instanceof z.ZodError) {
      return errorResponse(error.issues[0].message, 400);
    }
    const message = error instanceof Error ? error.message : '未知错误';
    return errorResponse(message, 400);
  }
}

/**
 * 手动重建订阅索引（自愈：若索引与实际数据不一致，调用一次即可）
 */
async function handleReindex(ctx: ApiContext): Promise<Response> {
  const service = new SubscriptionService(ctx.env);
  const count = await service.reindex();
  await service.syncReminderSlots();
  await requestReschedule(ctx.env);
  return jsonResponse({ success: true, count });
}

/**
 * iCal 订阅源：GET /api/calendar.ics?token=<CALENDAR_TOKEN>
 *
 * 日历 App 只能访问 URL，无法携带登录 Cookie，因此用独立 token 鉴权。
 * token 与第三方通知 token 分离：泄露日历链接不会连带获得通知发送权限。
 */
async function handleCalendarFeed(ctx: ApiContext): Promise<Response> {
  const limited = await isRateLimited(
    ctx.env.SUBSCRIPTIONS_KV,
    'calendar',
    ctx.ip,
    CONFIG.RATE_LIMIT.NOTIFY.maxRequests
  );
  if (limited) {
    return errorResponse('请求过于频繁', 429);
  }

  const provided = ctx.url.searchParams.get('token') || '';
  if (!provided || !timingSafeEqual(provided, ctx.config.calendarToken || '')) {
    return errorResponse('Unauthorized', 403);
  }

  const service = new SubscriptionService(ctx.env);
  const subscriptions = await service.getAllSubscriptions();
  const events = buildCalendarEvents(subscriptions, 12, ctx.config.baseCurrency || 'CNY');
  const ics = buildIcs(events, '订阅到期提醒');

  return new Response(ics, {
    status: 200,
    headers: {
      'Content-Type': 'text/calendar; charset=utf-8',
      'Cache-Control': 'no-store',
      'Content-Disposition': 'inline; filename="subscriptions.ics"',
    },
  });
}

/**
 * 导出/备份所有订阅（下载 JSON）
 */
async function handleExport(ctx: ApiContext): Promise<Response> {
  const service = new SubscriptionService(ctx.env);
  const subscriptions = await service.getAllSubscriptions();
  const raw = await getRawConfig(ctx.env);
  // 只导出可恢复的展示/业务配置；密钥与会话凭据永不进备份文件
  const config: Record<string, unknown> = {};
  for (const key of RESTORABLE_CONFIG_KEYS) {
    if (raw[key] !== undefined) config[key] = raw[key];
  }
  const payload = {
    version: 1,
    exportedAt: new Date().toISOString(),
    count: subscriptions.length,
    subscriptions,
    config,
  };
  const date = new Date().toISOString().slice(0, 10);
  return jsonResponse(payload, 200, {
    'Cache-Control': 'no-store',
    'Content-Disposition': `attachment; filename="subscriptions-backup-${date}.json"`,
  });
}

/**
 * 从完整备份恢复：POST /api/import
 *
 * 校验失败时不写任何数据；校验通过后先写订阅与索引、再合并配置白名单，
 * 最后清缓存并重排提醒。密钥类配置永不覆盖。
 */
async function handleImport(ctx: ApiContext): Promise<Response> {
  let text: string;
  try {
    text = await readBodyText(ctx.request, MAX_BODY_BYTES.importBody);
  } catch (error: unknown) {
    if (error instanceof BodyTooLargeError) {
      return errorResponse('备份文件过大，最多支持 2 MB', 413);
    }
    return errorResponse('无法读取备份文件', 400);
  }
  const backup = parseBackup(text);
  if (!backup) {
    return errorResponse('备份文件格式不正确或包含非法订阅数据', 400);
  }

  const kv = ctx.env.SUBSCRIPTIONS_KV;
  try {
    // 先写条目，再写索引；旧索引里已不存在的键在写完后清理
    const ids = backup.subscriptions.map((s) => s.id);
    const oldIndexRaw = await kv.get('subscriptions:index');
    let oldIds: string[] = [];
    if (oldIndexRaw) {
      const parsed = JSON.parse(oldIndexRaw) as unknown;
      if (Array.isArray(parsed)) oldIds = parsed.filter((x): x is string => typeof x === 'string');
    }

    await Promise.all(
      backup.subscriptions.map((s) => kv.put('subscription:' + s.id, JSON.stringify(s)))
    );
    const toDelete = oldIds.filter((id) => !ids.includes(id));
    if (toDelete.length > 0) {
      await Promise.all(toDelete.map((id) => kv.delete('subscription:' + id)));
    }
    await kv.put('subscriptions:index', JSON.stringify(ids));

    if (backup.config && Object.keys(backup.config).length > 0) {
      const raw = await getRawConfig(ctx.env);
      // 再确认一次白名单，防止未来有人误改 parseBackup 的过滤
      for (const key of RESTORABLE_CONFIG_KEYS) {
        if (backup.config[key] !== undefined) raw[key] = backup.config[key];
      }
      await kv.put('config', JSON.stringify(raw));
    }

    clearConfigCache();
    const service = new SubscriptionService(ctx.env);
    await service.syncReminderSlots();
    await requestReschedule(ctx.env);
    return jsonResponse({ success: true, count: backup.subscriptions.length });
  } catch (error: unknown) {
    const message = error instanceof Error ? error.message : '未知错误';
    console.error('[导入] 恢复失败:', error);
    return errorResponse('恢复失败：' + message, 500);
  }
}

/**
 * 订阅列表 API
 */
async function handleSubscriptionsApi(ctx: ApiContext): Promise<Response> {
  const subscriptionService = new SubscriptionService(ctx.env);

  if (ctx.method === 'GET') {
    // 剩余天数由服务端按配置时区计算，避免浏览器时区导致的 ±1 天偏差
    const subscriptions = await subscriptionService.listWithDaysRemaining();
    return jsonResponse(subscriptions);
  }

  if (ctx.method === 'POST') {
    try {
      const read = await readJsonBody(ctx);
      if (!read.ok) return read.response;
      const sub = await SubscriptionSchema.parseAsync(read.json);
      const result = await subscriptionService.createSubscription(sub);
      if (result.success) await requestReschedule(ctx.env);
      return jsonResponse(result, result.success ? 201 : 400);
    } catch (error: unknown) {
      if (error instanceof z.ZodError) {
        return errorResponse(error.issues[0].message, 400);
      }
      return errorResponse('Invalid request', 400);
    }
  }

  return errorResponse('Method not allowed', 405);
}

/**
 * 单个订阅 API
 */
async function handleSubscriptionByIdApi(ctx: ApiContext): Promise<Response> {
  const subscriptionService = new SubscriptionService(ctx.env);
  const parts = ctx.path.split('/');
  const id = parts[2];

  // 测试通知
  if (parts[3] === 'test-notify' && ctx.method === 'POST') {
    try {
      const sub = await subscriptionService.getSubscription(id);
      if (!sub) {
        return errorResponse('Subscription not found', 404);
      }

      const now = new Date();
      const expiry = new Date(sub.expiryDate);
      sub.daysRemaining = dayDiffInTimezone(expiry, now, ctx.config.timezone || 'UTC');

      const content = formatNotificationContent([sub], ctx.config);
      const results = await sendNotificationToAllChannels(
        '订阅提醒测试',
        content,
        ctx.config,
        ctx.env,
        '[手动测试]',
        [sub]
      );

      if (results.length === 0) {
        return jsonResponse({
          success: false,
          message: '未启用任何通知渠道，请先在配置页勾选并保存',
        });
      }
      const label = (channel: string): string => CHANNEL_LABELS[channel] || channel;
      const failed = results.filter((r) => !r.success);
      const success = failed.length === 0;
      const detail = results
        .map((r) => `${label(r.channel)} ${r.success ? '成功' : '失败'}`)
        .join('、');
      return jsonResponse({
        success,
        message: `${success ? '已发送到' : '部分渠道发送失败：'}${detail}`,
        channels: results,
      });
    } catch (e: unknown) {
      const message = e instanceof Error ? e.message : '未知错误';
      return errorResponse(message, 500);
    }
  }

  // 启用 / 停用
  if (parts[3] === 'toggle-status' && ctx.method === 'POST') {
    try {
      const read = await readJsonBody(ctx);
      if (!read.ok) return read.response;
      const isActive = typeof read.json.isActive === 'boolean' ? read.json.isActive : true;
      const result = await subscriptionService.toggleSubscriptionStatus(id, isActive);
      if (result.success) await requestReschedule(ctx.env);
      return jsonResponse(result, result.success ? 200 : 400);
    } catch {
      return errorResponse('Invalid request', 400);
    }
  }

  if (ctx.method === 'GET') {
    const sub = await subscriptionService.getSubscription(id);
    return jsonResponse(sub);
  }

  if (ctx.method === 'PUT') {
    try {
      const read = await readJsonBody(ctx);
      if (!read.ok) return read.response;
      const sub = await SubscriptionUpdateSchema.parseAsync(read.json);
      const result = await subscriptionService.updateSubscription(id, sub);
      if (result.success) await requestReschedule(ctx.env);
      return jsonResponse(result, result.success ? 200 : 400);
    } catch (error: unknown) {
      if (error instanceof z.ZodError) {
        return errorResponse(error.issues[0].message, 400);
      }
      return errorResponse('Invalid request', 400);
    }
  }

  if (ctx.method === 'DELETE') {
    const result = await subscriptionService.deleteSubscription(id);
    if (result.success) await requestReschedule(ctx.env);
    return jsonResponse(result, result.success ? 200 : 400);
  }

  return errorResponse('Method not allowed', 405);
}
