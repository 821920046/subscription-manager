export interface Subscription {
  id: string;
  name: string;
  customType?: string;
  /** 运营商 / 归属国家（可选，旧数据为空时前端自动隐藏该行） */
  country?: string;
  /** 关联手机号（可选，列表内脱敏展示） */
  phone?: string;
  startDate?: string | null;
  expiryDate: string; // ISO date string
  periodValue?: number;
  periodUnit?: 'year' | 'month' | 'day';
  price?: number;
  reminderDays?: number;
  dailyReminderTimes?: string[];
  notes?: string;
  isActive: boolean;
  autoRenew: boolean;
  useLunar?: boolean;
  weNotifyUserIds?: string;
  wechatBotKeys?: string;
  emailAddresses?: string;
  createdAt?: string;
  updatedAt?: string;
  /** 服务端按配置时区计算的剩余自然日（运行时字段，不落库） */
  daysRemaining?: number;
}

export interface ChannelConfig {
  enabled: boolean;
  [key: string]: string | number | boolean | undefined;
}

export interface TelegramConfig {
  botToken: string;
  chatId: string;
}

export interface NotifyXConfig {
  apiKey: string;
}

export interface WeNotifyConfig {
  url: string;
  token: string;
  userid?: string;
  templateId?: string;
  path?: string;
}

export interface WebhookConfig {
  url: string;
  method: string;
  headers?: string;
  template?: string;
  payloadMode?: 'auto' | 'compat' | 'custom';
}

export interface EmailConfig {
  resendApiKey: string;
  fromEmail: string;
  toEmail: string;
}

export interface BarkConfig {
  server: string;
  deviceKey: string;
  isArchive?: string;
}

export interface WeChatBotConfig {
  webhook: string;
  msgType: string;
  atMobiles?: string;
  atAll?: string;
}

export interface WeChatOfficialAccountConfig {
  appId: string;
  appSecret: string;
  templateId: string;
  userIds: string; // Supports multiple user IDs separated by |
}

export interface Config {
  adminUsername?: string;
  adminPassword?: string;
  jwtSecret?: string;
  thirdPartyToken?: string; // 第三方通知 API 专用 Token
  tokenValidFrom?: number; // JWT 最早有效签发时间（秒）；登出后置为当前时间以吸销旧会话
  timezone?: string;
  reminderTimes?: string[];
  showLunarGlobal?: boolean;
  enabledNotifiers: string[];
  telegram?: TelegramConfig;
  notifyx?: NotifyXConfig;
  wenotify?: WeNotifyConfig;
  wechatBot?: WeChatBotConfig;
  wechatOfficialAccount?: WeChatOfficialAccountConfig;
  webhook?: WebhookConfig;
  email?: EmailConfig;
  bark?: BarkConfig;
}

export interface Env {
  SUBSCRIPTIONS_KV: KVNamespace;
  JWT_SECRET?: string;
  /** 精确提醒调度器（Durable Object 单例）；未绑定时自动退化为 cron 门控路径 */
  REMINDER_SCHEDULER?: DurableObjectNamespace;
}

export interface KVListResult {
  keys: Array<{ name: string; expiration?: number; metadata?: unknown }>;
  list_complete: boolean;
  cursor?: string;
}

export interface KVNamespace {
  get(key: string): Promise<string | null>;
  put(
    key: string,
    value: string,
    options?: { expirationTtl?: number; expiration?: number }
  ): Promise<void>;
  delete(key: string): Promise<void>;
  list(options?: { prefix?: string; limit?: number; cursor?: string }): Promise<KVListResult>;
}
