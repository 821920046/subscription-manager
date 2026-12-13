import { Config, Env } from '../types';
import { generateRandomSecret, verifyPassword, verifyPasswordPBKDF2 } from './auth';
import { CONFIG } from '../config/constants';
import { asStringArray, parseJsonObject } from './json';
import { parseExchangeRates } from './currency';

// 密码哈希标记前缀，用于识别已哈希的密码
const HASH_PREFIX = 'HASHED:';

/**
 * 配置缓存
 * 注意：此缓存是模块级变量，会在同一个 Worker isolate 的多次请求间复用（直到 TTL 过期）。
 * 不同 isolate 之间不共享；配置更新后本 isolate 会调用 clearConfigCache() 立即失效，
 * 其余 isolate 最多在 CONFIG.CACHE.CONFIG_TTL 内看到旧值。
 */
interface ConfigCache {
  config: Config;
  timestamp: number;
}

let configCache: ConfigCache | null = null;

/**
 * 清除配置缓存（用于配置更新后）
 */
export function clearConfigCache(): void {
  configCache = null;
}

/**
 * 验证管理员密码（自动处理哈希）
 */
export async function verifyAdminPassword(
  inputPassword: string,
  storedPassword: string
): Promise<boolean> {
  if (!inputPassword || !storedPassword) {
    return false;
  }

  // WebCrypto PBKDF2 哈希（当前默认方案）
  if (storedPassword.startsWith('PBKDF2:')) {
    return await verifyPasswordPBKDF2(inputPassword, storedPassword);
  }

  // 旧版 bcrypt 哈希（兼容）
  if (storedPassword.startsWith(HASH_PREFIX)) {
    const hashed = storedPassword.substring(HASH_PREFIX.length);
    return await verifyPassword(inputPassword, hashed);
  }

  // 兼容未哈希的旧密码（明文比较）
  return inputPassword === storedPassword;
}

export async function getRawConfig(env: Env): Promise<Record<string, unknown>> {
  if (!env.SUBSCRIPTIONS_KV) {
    console.error('[配置] KV存储未绑定');
    return {};
  }
  const data = await env.SUBSCRIPTIONS_KV.get('config');
  return data ? (parseJsonObject(data) ?? {}) : {};
}

export async function getConfig(env: Env): Promise<Config> {
  // 检查缓存
  const now = Date.now();
  if (configCache && now - configCache.timestamp < CONFIG.CACHE.CONFIG_TTL) {
    console.log('[配置] 使用缓存配置');
    return configCache.config;
  }

  try {
    const config = await getRawConfig(env);
    console.log('[配置] 从KV读取配置:', Object.keys(config).length > 0 ? '成功' : '空配置');

    // 确保三个长期密钥的一致性：缺失时生成并持久化，合并为一次 KV 写。
    // 历史上 THIRD_PARTY_TOKEN 每次缓存过期都重新随机且不落盘，
    // 导致不同 isolate 持有不同 token，第三方通知会间歇性 403。
    // CALENDAR_TOKEN 同理：日历 App 靠 URL 里的 token 拉取，变了就会全部失效。
    const patches: Record<string, unknown> = {};

    let jwtSecret: string | undefined =
      typeof config.JWT_SECRET === 'string' ? config.JWT_SECRET : undefined;
    if (!jwtSecret || jwtSecret === 'your-secret-key') {
      jwtSecret = generateRandomSecret();
      patches.JWT_SECRET = jwtSecret;
      console.log('[配置] 生成新的 JWT 密钥');
    }

    let thirdPartyToken: string | undefined =
      typeof config.THIRD_PARTY_TOKEN === 'string' && config.THIRD_PARTY_TOKEN
        ? config.THIRD_PARTY_TOKEN
        : undefined;
    if (!thirdPartyToken) {
      thirdPartyToken = generateRandomSecret();
      patches.THIRD_PARTY_TOKEN = thirdPartyToken;
      console.log('[配置] 生成新的第三方通知 Token');
    }

    let calendarToken: string | undefined =
      typeof config.CALENDAR_TOKEN === 'string' && config.CALENDAR_TOKEN
        ? config.CALENDAR_TOKEN
        : undefined;
    if (!calendarToken) {
      calendarToken = generateRandomSecret();
      patches.CALENDAR_TOKEN = calendarToken;
      console.log('[配置] 生成新的日历订阅 Token');
    }

    if (Object.keys(patches).length > 0 && env.SUBSCRIPTIONS_KV) {
      await env.SUBSCRIPTIONS_KV.put('config', JSON.stringify({ ...config, ...patches }));
    }

    const webhookPayloadMode =
      config.WEBHOOK_PAYLOAD_MODE === 'compat' ||
      config.WEBHOOK_PAYLOAD_MODE === 'custom' ||
      config.WEBHOOK_PAYLOAD_MODE === 'auto'
        ? config.WEBHOOK_PAYLOAD_MODE
        : 'auto';

    const finalConfig: Config = {
      adminUsername:
        (typeof config.ADMIN_USERNAME === 'string' ? config.ADMIN_USERNAME : 'admin') || 'admin',
      adminPassword:
        (typeof config.ADMIN_PASSWORD === 'string' ? config.ADMIN_PASSWORD : 'password') ||
        'password',
      jwtSecret,
      thirdPartyToken,
      calendarToken,
      tokenValidFrom: typeof config.TOKEN_VALID_FROM === 'number' ? config.TOKEN_VALID_FROM : 0,
      timezone: (typeof config.TIMEZONE === 'string' ? config.TIMEZONE : undefined) || 'UTC',
      reminderTimes: (typeof config.REMINDER_TIMES === 'string' ? config.REMINDER_TIMES : '')
        .split(',')
        .map((s: string) => s.trim())
        .filter((s: string) => s.length > 0),
      showLunarGlobal: config.SHOW_LUNAR === true,
      baseCurrency:
        (typeof config.BASE_CURRENCY === 'string' ? config.BASE_CURRENCY : undefined) || 'CNY',
      exchangeRates: parseExchangeRates(
        typeof config.EXCHANGE_RATES === 'string' ? config.EXCHANGE_RATES : ''
      ),
      monthlyBudget:
        typeof config.MONTHLY_BUDGET === 'number' && Number.isFinite(config.MONTHLY_BUDGET)
          ? config.MONTHLY_BUDGET
          : 0,
      enabledNotifiers: ((): string[] => {
        const channels = asStringArray(config.ENABLED_NOTIFIERS);
        return channels.length > 0 ? channels : ['notifyx'];
      })(),

      telegram: {
        botToken: (typeof config.TG_BOT_TOKEN === 'string' ? config.TG_BOT_TOKEN : '') || '',
        chatId: (typeof config.TG_CHAT_ID === 'string' ? config.TG_CHAT_ID : '') || '',
      },

      notifyx: {
        apiKey: (typeof config.NOTIFYX_API_KEY === 'string' ? config.NOTIFYX_API_KEY : '') || '',
      },

      wenotify: {
        url: (typeof config.WENOTIFY_URL === 'string' ? config.WENOTIFY_URL : '') || '',
        token: (typeof config.WENOTIFY_TOKEN === 'string' ? config.WENOTIFY_TOKEN : '') || '',
        userid: (typeof config.WENOTIFY_USERID === 'string' ? config.WENOTIFY_USERID : '') || '',
        templateId:
          (typeof config.WENOTIFY_TEMPLATE_ID === 'string' ? config.WENOTIFY_TEMPLATE_ID : '') ||
          '',
        path:
          (typeof config.WENOTIFY_PATH === 'string' ? config.WENOTIFY_PATH : undefined) ||
          '/wxsend',
      },

      wechatBot: {
        webhook:
          (typeof config.WECHATBOT_WEBHOOK === 'string' ? config.WECHATBOT_WEBHOOK : '') || '',
        msgType:
          (typeof config.WECHATBOT_MSG_TYPE === 'string' ? config.WECHATBOT_MSG_TYPE : undefined) ||
          'text',
        atMobiles:
          (typeof config.WECHATBOT_AT_MOBILES === 'string' ? config.WECHATBOT_AT_MOBILES : '') ||
          '',
        atAll:
          (typeof config.WECHATBOT_AT_ALL === 'string' ? config.WECHATBOT_AT_ALL : undefined) ||
          'false',
      },

      wechatOfficialAccount: {
        appId: (typeof config.WECHAT_OA_APPID === 'string' ? config.WECHAT_OA_APPID : '') || '',
        appSecret:
          (typeof config.WECHAT_OA_APPSECRET === 'string' ? config.WECHAT_OA_APPSECRET : '') || '',
        templateId:
          (typeof config.WECHAT_OA_TEMPLATE_ID === 'string' ? config.WECHAT_OA_TEMPLATE_ID : '') ||
          '',
        userIds:
          (typeof config.WECHAT_OA_USERIDS === 'string' ? config.WECHAT_OA_USERIDS : '') || '',
      },

      webhook: {
        url: (typeof config.WEBHOOK_URL === 'string' ? config.WEBHOOK_URL : '') || '',
        method:
          (typeof config.WEBHOOK_METHOD === 'string' ? config.WEBHOOK_METHOD : undefined) || 'POST',
        headers:
          (typeof config.WEBHOOK_HEADERS === 'string' ? config.WEBHOOK_HEADERS : undefined) || '',
        template:
          (typeof config.WEBHOOK_TEMPLATE === 'string' ? config.WEBHOOK_TEMPLATE : undefined) || '',
        payloadMode: webhookPayloadMode,
      },

      email: {
        resendApiKey:
          (typeof config.RESEND_API_KEY === 'string' ? config.RESEND_API_KEY : '') || '',
        fromEmail: (typeof config.EMAIL_FROM === 'string' ? config.EMAIL_FROM : '') || '',
        toEmail: (typeof config.EMAIL_TO === 'string' ? config.EMAIL_TO : '') || '',
      },

      bark: {
        server:
          (typeof config.BARK_SERVER === 'string' ? config.BARK_SERVER : 'https://api.day.app') ||
          'https://api.day.app',
        deviceKey: (typeof config.BARK_DEVICE_KEY === 'string' ? config.BARK_DEVICE_KEY : '') || '',
        isArchive:
          (typeof config.BARK_IS_ARCHIVE === 'string' ? config.BARK_IS_ARCHIVE : 'false') ||
          'false',
      },
    };

    // 更新缓存
    configCache = {
      config: finalConfig,
      timestamp: Date.now(),
    };

    return finalConfig;
  } catch (error: unknown) {
    console.error('[配置] 获取配置失败:', error);
    const defaultJwtSecret = generateRandomSecret();

    return {
      adminUsername: 'admin',
      adminPassword: 'password',
      jwtSecret: defaultJwtSecret,
      thirdPartyToken: generateRandomSecret(),
      calendarToken: generateRandomSecret(),
      tokenValidFrom: 0,
      timezone: 'UTC',
      showLunarGlobal: true,
      baseCurrency: 'CNY',
      exchangeRates: {},
      monthlyBudget: 0,
      enabledNotifiers: ['notifyx'],
      telegram: { botToken: '', chatId: '' },
      notifyx: { apiKey: '' },
      wenotify: { url: '', token: '', userid: '', templateId: '', path: '/wxsend' },
      wechatBot: { webhook: '', msgType: 'text', atMobiles: '', atAll: 'false' },
      wechatOfficialAccount: { appId: '', appSecret: '', templateId: '', userIds: '' },
      webhook: { url: '', method: 'POST', headers: '', template: '', payloadMode: 'auto' },
      email: { resendApiKey: '', fromEmail: '', toEmail: '' },
      bark: { server: 'https://api.day.app', deviceKey: '', isArchive: 'false' },
    };
  }
}
