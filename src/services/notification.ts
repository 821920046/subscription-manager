/* eslint-disable @typescript-eslint/no-unnecessary-type-assertion */
import { Env, Subscription, Config, WeChatOfficialAccountConfig } from '../types';
import { formatTimeInTimezone, formatTimezoneDisplay } from '../utils/date';
import { getZonedParts } from '../utils/timezone';
import { lunarCalendar } from '../utils/lunar';
import { requestWithRetry } from '../utils/http';
import { escapeHtml, escapeHtmlWithBreaks } from '../utils/html';
import { FailureLogEntry, parseFailureLogIndex } from '../utils/failureLog';
import { parseJson, parseStringMap } from '../utils/json';

// 外部 API 响应类型定义
interface WeChatAccessTokenResponse {
  access_token?: string;
  expires_in?: number;
  errcode?: number;
  errmsg?: string;
}

interface WeChatTemplateMessageResponse {
  errcode: number;
  errmsg: string;
  msgid?: string;
}

interface TelegramSendMessageResponse {
  ok: boolean;
  result?: unknown;
  description?: string;
  error_code?: number;
}

interface NotifyXApiResponse {
  status: 'queued' | 'sent' | 'failed';
  message?: string;
  id?: string;
}

interface BarkApiResponse {
  code: number;
  message: string;
  timestamp?: number;
  id?: string;
}

interface ResendEmailResponse {
  id: string;
  from: string;
  to: string | string[];
  created_at: string;
}

interface WeChatBotResponse {
  errcode: number;
  errmsg: string;
}

interface WeNotifyEdgeRequestBody {
  title: string;
  content: string;
  token: string;
  userid?: string;
  template_id?: string;
}

interface BarkPushRequestBody {
  title: string;
  body: string;
  device_key: string;
  isArchive?: number;
  sound?: string;
  icon?: string;
  group?: string;
  url?: string;
  copy?: string;
  autoCopy?: number;
}

type WeChatBotMessage =
  | {
      msgtype: 'text';
      text: { content: string; mentioned_list?: string[]; mentioned_mobile_list?: string[] };
    }
  | { msgtype: 'markdown'; markdown: { content: string } };

type WebhookPayloadMode = 'auto' | 'compat' | 'custom';

interface WeChatTemplateData {
  thing01?: { value: string };
  thing02?: { value: string };
  time01?: { value: string };
  number01?: { value: string };
  [key: string]: { value: string } | undefined;
}

// 多个通知格式化函数共用的小工具（保持输出与原内联实现逐字一致）
const PERIOD_UNIT_LABEL: Record<string, string> = { day: '天', month: '月', year: '年' };

function getTypeText(sub: Subscription): string {
  return sub.customType || '其他';
}

function formatPeriodText(sub: Subscription): string {
  return sub.periodValue && sub.periodUnit
    ? `(周期: ${sub.periodValue} ${PERIOD_UNIT_LABEL[sub.periodUnit] || sub.periodUnit})`
    : '';
}

/**
 * 订阅视图模型：把"每个格式化器各算一遍"的派生字段收敛到一处。
 * 4 个渠道的格式化器只负责各自的渲染，改文案/改状态判定只需要改这里。
 */
export interface SubscriptionView {
  name: string;
  typeText: string;
  periodText: string;
  /** `类型 周期` 拼接结果（周期为空时保留尾部空格，与原实现逐字一致） */
  typeLine: string;
  expiryText: string;
  /** 最晚取消日（配置时区），未设置时为空 */
  cancelText: string;
  lunarText: string;
  calendarType: string;
  autoRenewText: string;
  statusEmoji: string;
  statusText: string;
  /** 企微机器人精简格式的状态文案 */
  compactStatusText: string;
  isWarning: boolean;
  statusColor: string;
  notes: string;
}

export function buildSubscriptionView(sub: Subscription, config: Config): SubscriptionView {
  const timezone = config.timezone || 'UTC';
  const expiryDateObj = new Date(sub.expiryDate);
  const typeText = getTypeText(sub);
  const periodText = formatPeriodText(sub);

  // 农历日期必须按配置时区取，不能用 JS 运行时本地时区：
  // 同一 UTC 时刻在 UTC+8 与 UTC-8 下分别是不同公历日，通知里的农历会差一天。
  let lunarExpiry: ReturnType<typeof lunarCalendar.solar2lunar> = null;
  if (config.showLunarGlobal === true) {
    const zoned = getZonedParts(expiryDateObj, timezone);
    lunarExpiry = lunarCalendar.solar2lunar(zoned.year, zoned.month, zoned.day);
  }

  let statusEmoji = '📅';
  let statusText = `将在 ${sub.daysRemaining} 天后到期`;
  let compactStatusText = `📅 还有${sub.daysRemaining}天`;
  let isWarning = false;
  let statusColor = '#4caf50';

  if (sub.daysRemaining === 0) {
    statusEmoji = '⚠️';
    statusText = '今天到期！';
    compactStatusText = '⚠️ 今天到期！';
    isWarning = true;
    statusColor = '#ff9800';
  } else if (sub.daysRemaining !== undefined && sub.daysRemaining < 0) {
    statusEmoji = '🚨';
    statusText = `已过期 ${Math.abs(sub.daysRemaining)} 天`;
    compactStatusText = `🚨 已过期${Math.abs(sub.daysRemaining)}天`;
    isWarning = true;
    statusColor = '#f44336';
  }

  // 本次命中的是"最晚取消日"提醒：状态行强调取消而非到期，优先级高于到期状态
  if (sub.cancelDue === true) {
    statusEmoji = '⏳';
    statusText = `${sub.daysRemaining === 0 ? '今天' : `${sub.daysRemaining} 天后`}是最晚取消日，逾期将无法取消`;
    compactStatusText = `⏳ 最晚取消日还有${sub.daysRemaining}天`;
    isWarning = true;
    statusColor = '#ff9800';
  }

  return {
    name: sub.name,
    typeText,
    periodText,
    typeLine: `${typeText} ${periodText}`,
    expiryText: formatTimeInTimezone(expiryDateObj, timezone, 'date'),
    cancelText: sub.cancelByDate
      ? formatTimeInTimezone(new Date(sub.cancelByDate), timezone, 'date')
      : '',
    lunarText: lunarExpiry ? lunarExpiry.fullStr : '',
    calendarType: sub.useLunar ? '农历' : '公历',
    autoRenewText: sub.autoRenew ? '是' : '否',
    statusEmoji,
    statusText,
    compactStatusText,
    isWarning,
    statusColor,
    notes: sub.notes || '',
  };
}

/**
 * 获取微信公众号 Access Token
 */
async function getWeChatAccessToken(
  env: Env,
  config: WeChatOfficialAccountConfig
): Promise<string | null> {
  const key = 'wx_oa_access_token';
  const cached = await env.SUBSCRIPTIONS_KV.get(key);
  if (cached) return cached;

  const url = `https://api.weixin.qq.com/cgi-bin/token?grant_type=client_credential&appid=${config.appId}&secret=${config.appSecret}`;
  try {
    const resp = await requestWithRetry(url, { method: 'GET' }, 2, 5000);
    const data = (await resp.json()) as WeChatAccessTokenResponse;
    if (data.access_token) {
      // 缓存 Token，有效期 7200 秒，这里设置 7000 秒
      await env.SUBSCRIPTIONS_KV.put(key, data.access_token, { expirationTtl: 7000 });
      return data.access_token;
    }
    console.error('[WeChat Official Account] 获取 Access Token 失败:', data);
    return null;
  } catch (e) {
    console.error('[WeChat Official Account] 获取 Access Token 错误:', e);
    return null;
  }
}

/**
 * 格式化通知内容
 */
export function formatNotificationContent(subscriptions: Subscription[], config: Config): string {
  const timezone = config.timezone || 'UTC';
  let content = '';

  for (const sub of subscriptions) {
    const v = buildSubscriptionView(sub, config);
    const lunarLine = v.lunarText ? `\n农历日期: ${v.lunarText}` : '';

    const cancelLine = v.cancelText ? `\n最晚取消日: ${v.cancelText}` : '';

    const subscriptionContent = `${v.statusEmoji} **${v.name}**
类型: ${v.typeLine}
日历类型: ${v.calendarType}
到期日期: ${v.expiryText}${lunarLine}${cancelLine}
自动续期: ${v.autoRenewText}
到期状态: ${v.statusText}`;

    // 添加备注
    const finalContent = v.notes ? subscriptionContent + `\n备注: ${v.notes}` : subscriptionContent;

    content += finalContent + '\n\n';
  }

  // 添加发送时间和时区信息
  const currentTime = formatTimeInTimezone(new Date(), timezone, 'datetime');
  content += `发送时间: ${currentTime}\n当前时区: ${formatTimezoneDisplay(timezone)}`;

  return content;
}

/**
 * 格式化企业微信 Markdown 内容 (支持颜色)
 */
export function formatWeChatMarkdownContent(subscriptions: Subscription[], config: Config): string {
  const timezone = config.timezone || 'UTC';
  let content = '';

  for (const sub of subscriptions) {
    const v = buildSubscriptionView(sub, config);
    const lunarLine = v.lunarText ? `\n<font color="comment">农历日期:</font> ${v.lunarText}` : '';

    // 对到期状态应用颜色
    const finalStatusText = v.isWarning
      ? `<font color="warning">${v.statusText}</font>`
      : `<font color="info">${v.statusText}</font>`;

    // 标题颜色：警告状态用橙色，正常状态用绿色
    const titleColor = v.isWarning ? 'warning' : 'info';

    // 标签使用 comment (灰色) 颜色，标题和重要信息使用颜色高亮
    const subscriptionContent = `${v.statusEmoji} <font color="${titleColor}">**${v.name}**</font>
<font color="comment">类型:</font> ${v.typeLine}
<font color="comment">日历类型:</font> ${v.calendarType}
<font color="comment">到期日期:</font> **${v.expiryText}**${lunarLine}
<font color="comment">自动续期:</font> ${v.autoRenewText}
<font color="comment">到期状态:</font> ${finalStatusText}`;

    // 添加备注
    const finalContent = v.notes
      ? subscriptionContent + `\n<font color="comment">备注:</font> ${v.notes}`
      : subscriptionContent;

    content += finalContent + '\n\n';
  }

  // 添加发送时间和时区信息
  const currentTime = formatTimeInTimezone(new Date(), timezone, 'datetime');
  content += `<font color="comment">发送时间:</font> ${currentTime}\n<font color="comment">当前时区:</font> ${formatTimezoneDisplay(timezone)}`;

  return content;
}

/**
 * 格式化企微机器人精简通知内容（避免微信端截断）
 * 只保留：服务名、到期日期、状态，其他信息省略
 */
export function formatWechatBotCompactContent(
  subscriptions: Subscription[],
  config: Config
): string {
  const timezone = config.timezone || 'UTC';
  let content = '';

  for (const sub of subscriptions) {
    const v = buildSubscriptionView(sub, config);

    // 备注（可选，有就显示）
    const notesText = v.notes ? ` | ${v.notes}` : '';

    // 每条订阅一行：服务名 + 到期日 + 状态 + 备注
    content += `${v.name} ${v.expiryText} ${v.compactStatusText}${notesText}\n`;
  }

  // 添加发送时间
  const currentTime = formatTimeInTimezone(new Date(), timezone, 'datetime');
  content += `\n⏰ ${currentTime}`;

  return content;
}

/**
 * 格式化 WeNotify Edge 结构化通知内容 (JSON)
 */
export function formatWeNotifyStructuredContent(
  subscriptions: Subscription[],
  config: Config
): string {
  const items = subscriptions.map((sub) => {
    const v = buildSubscriptionView(sub, config);
    return {
      name: v.name,
      type: v.typeLine,
      calendarType: v.calendarType,
      expiryDate: v.expiryText,
      lunarDate: v.lunarText,
      autoRenew: v.autoRenewText,
      statusText: v.statusText,
      statusColor: v.statusColor,
      notes: v.notes,
    };
  });

  return JSON.stringify(items);
}

/**
 * 通用分发：把每条订阅投递到它的目标集合；没有专属目标时回落到全局目标。
 * 三个渠道（WeNotify / 企微机器人 / 邮件）原本各写一份完全相同的循环，现统一到这里。
 */
function distribute(
  subscriptions: Subscription[],
  resolveTargets: (sub: Subscription) => string[],
  fallbackTargets: string[]
): Map<string, Subscription[]> {
  const distribution = new Map<string, Subscription[]>();
  const fallback = fallbackTargets.length > 0 ? fallbackTargets : [''];

  for (const sub of subscriptions) {
    const own = resolveTargets(sub);
    const targets = own.length > 0 ? own : fallback;
    for (const target of targets) {
      const bucket = distribution.get(target);
      if (bucket) bucket.push(sub);
      else distribution.set(target, [sub]);
    }
  }
  return distribution;
}

/** 按 `,` `;` `|` 拆分目标列表 */
function splitTargets(value: string | undefined): string[] {
  return (value || '')
    .split(/[,;|]/)
    .map((s) => s.trim())
    .filter(Boolean);
}

/**
 * 分发 WeNotify 通知内容
 */
export function distributeWeNotifyNotifications(
  subscriptions: Subscription[],
  config: Config
): Map<string, Subscription[]> {
  const globalUserIds = splitTargets(config.wenotify?.userid);
  return distribute(subscriptions, (sub) => splitTargets(sub.weNotifyUserIds), globalUserIds);
}

/**
 * 分发企微机器人通知内容
 */
export function distributeWechatBotNotifications(
  subscriptions: Subscription[],
  config: Config
): Map<string, Subscription[]> {
  const globalWebhooks = (config.wechatBot?.webhook || '')
    .split('|')
    .map((s) => s.trim())
    .filter(Boolean);

  return distribute(
    subscriptions,
    (sub) => {
      const targetKeys = splitTargets(sub.wechatBotKeys);
      if (targetKeys.length === 0) return [];
      // 匹配包含对应 Key 的 Webhook
      return globalWebhooks.filter((url) => {
        try {
          const key = new URL(url).searchParams.get('key');
          return !!key && targetKeys.includes(key);
        } catch {
          return false;
        }
      });
    },
    globalWebhooks
  );
}

/**
 * 分发邮件通知内容
 */
export function distributeEmailNotifications(
  subscriptions: Subscription[],
  config: Config
): Map<string, Subscription[]> {
  const globalEmails = splitTargets(config.email?.toEmail);
  return distribute(subscriptions, (sub) => splitTargets(sub.emailAddresses), globalEmails);
}

/**
 * 辅助函数：将长文本按行分割成多个较短的块
 * 大小限制设为 1000 字符 (对于文本消息足够安全)
 */
function chunkMessage(content: string, limit: number = 1000): string[] {
  const chunks: string[] = [];
  let currentChunk = '';
  const lines = content.split('\n');
  for (const line of lines) {
    if (currentChunk.length + line.length + 1 > limit && currentChunk.length > 0) {
      chunks.push(currentChunk.trim());
      currentChunk = '';
    }
    currentChunk += (currentChunk ? '\n' : '') + line;
  }
  if (currentChunk.trim().length > 0) {
    chunks.push(currentChunk.trim());
  }
  return chunks;
}

interface ChannelTask {
  channel: string;
  run: () => Promise<boolean>;
  successLog: string;
  failureLog: string;
}

/** 去掉 Markdown 标记，供不支持富文本的渠道使用 */
function stripMarkdown(content: string): string {
  return content.replace(/(\**|\*|##|#|`)/g, '');
}

/**
 * 发送通知到所有启用的渠道
 *
 * 8 个渠道并行扇出：任一渠道超时/重试不再拖住其它渠道。
 * 原实现逐个 `await`，典型墙钟 2–12 秒、最坏 192 秒；并行后为最慢单渠道耗时。
 * 各渠道内部的重试与错误语义保持不变。
 */
export interface ChannelSendResult {
  channel: string;
  success: boolean;
}

export async function sendNotificationToAllChannels(
  title: string,
  commonContent: string,
  config: Config,
  env: Env | null = null,
  logPrefix = '[定时任务]',
  subscriptions: Subscription[] | null = null
): Promise<ChannelSendResult[]> {
  if (!config.enabledNotifiers || config.enabledNotifiers.length === 0) {
    console.log(`${logPrefix} 未启用任何通知渠道。`);
    return [];
  }

  const tasks: ChannelTask[] = [];
  const enabled = (name: string): boolean => config.enabledNotifiers.includes(name);
  const hasSubs = !!subscriptions && subscriptions.length > 0;

  if (enabled('notifyx')) {
    tasks.push({
      channel: 'notifyx',
      run: () =>
        sendNotifyXNotification(title, `## ${title}\n\n${commonContent}`, `订阅提醒`, config),
      successLog: '成功',
      failureLog: '失败',
    });
  }

  if (enabled('wenotify')) {
    tasks.push({
      channel: 'wenotify',
      run: async () => {
        const sends: Promise<boolean>[] = [];
        if (hasSubs) {
          for (const [userId, items] of distributeWeNotifyNotifications(
            subscriptions!,
            config
          ).entries()) {
            const userContent = formatWeNotifyStructuredContent(items, config);
            const target = userId === '' ? undefined : userId;
            sends.push(sendWeNotifyEdgeNotification(title, userContent, config, false, target));
          }
        } else {
          // 无订阅数据（如测试、报警），发送给全局用户
          const globalUserIds = splitTargets(config.wenotify?.userid);
          if (globalUserIds.length === 0) globalUserIds.push('');
          const content = stripMarkdown(commonContent);
          for (const userId of globalUserIds) {
            const target = userId === '' ? undefined : userId;
            sends.push(sendWeNotifyEdgeNotification(title, content, config, false, target));
          }
        }
        return anySuccess(await Promise.allSettled(sends));
      },
      successLog: '成功',
      failureLog: '部分/全部失败',
    });
  }

  if (enabled('wechatOfficialAccount')) {
    tasks.push({
      channel: 'wechatOfficialAccount',
      run: () =>
        sendWeChatOfficialAccountNotification(title, stripMarkdown(commonContent), config, env),
      successLog: '成功',
      failureLog: '失败',
    });
  }

  if (enabled('telegram')) {
    tasks.push({
      channel: 'telegram',
      run: () => sendTelegramNotification(`*${title}*\n\n${commonContent}`, config),
      successLog: '成功',
      failureLog: '失败',
    });
  }

  if (enabled('webhook')) {
    tasks.push({
      channel: 'webhook',
      run: () => sendWebhookNotification(title, stripMarkdown(commonContent), config),
      successLog: '成功',
      failureLog: '失败',
    });
  }

  if (enabled('wechatbot')) {
    tasks.push({
      channel: 'wechatbot',
      run: async () => {
        const sends: Promise<boolean>[] = [];
        if (hasSubs) {
          for (const [url, items] of distributeWechatBotNotifications(
            subscriptions!,
            config
          ).entries()) {
            // markdown 模式使用详细格式；纯文本也用详细格式，靠切片机制避免微信端截断
            const content =
              config.wechatBot?.msgType === 'markdown'
                ? formatWeChatMarkdownContent(items, config)
                : formatNotificationContent(items, config);
            sends.push(
              sendWechatBotNotification(title, content, config, url === '' ? undefined : url)
            );
          }
        } else {
          const globalWebhooks = (config.wechatBot?.webhook || '')
            .split('|')
            .map((s) => s.trim())
            .filter(Boolean);
          if (globalWebhooks.length === 0) globalWebhooks.push('');
          const content = stripMarkdown(commonContent).slice(0, 500);
          for (const url of globalWebhooks) {
            sends.push(
              sendWechatBotNotification(title, content, config, url === '' ? undefined : url)
            );
          }
        }
        return anySuccess(await Promise.allSettled(sends));
      },
      successLog: '成功',
      failureLog: '部分/全部失败',
    });
  }

  if (enabled('email')) {
    tasks.push({
      channel: 'email',
      run: async () => {
        const sends: Promise<boolean>[] = [];
        if (hasSubs) {
          for (const [email, items] of distributeEmailNotifications(
            subscriptions!,
            config
          ).entries()) {
            const content = formatNotificationContent(items, config);
            sends.push(
              sendEmailNotification(title, content, config, email === '' ? undefined : email)
            );
          }
        } else {
          const globalEmails = splitTargets(config.email?.toEmail);
          if (globalEmails.length === 0) globalEmails.push('');
          const content = stripMarkdown(commonContent);
          for (const email of globalEmails) {
            sends.push(
              sendEmailNotification(title, content, config, email === '' ? undefined : email)
            );
          }
        }
        return anySuccess(await Promise.allSettled(sends));
      },
      successLog: '成功',
      failureLog: '部分/全部失败',
    });
  }

  if (enabled('bark')) {
    tasks.push({
      channel: 'bark',
      run: () => sendBarkNotification(title, stripMarkdown(commonContent), config),
      successLog: '成功',
      failureLog: '失败',
    });
  }

  const settled = await Promise.allSettled(tasks.map((task) => task.run()));
  const results = tasks.map((task, index) => {
    const outcome = settled[index];
    const success = outcome.status === 'fulfilled' && outcome.value === true;
    console.log(
      `${logPrefix} 发送${CHANNEL_LABELS[task.channel] || task.channel}通知 ${success ? task.successLog : task.failureLog}`
    );
    return { channel: task.channel, success };
  });

  const failures = results.filter((r) => !r.success);
  if (failures.length > 0 && env?.SUBSCRIPTIONS_KV) {
    const payload: FailureLogEntry = {
      timestamp: new Date().toISOString(),
      title,
      failures,
      successes: results.filter((r) => r.success),
    };
    try {
      const id = Date.now();
      const key = `reminder_failure_${id}`;
      await env.SUBSCRIPTIONS_KV.put(key, JSON.stringify(payload));
      const idxRaw = await env.SUBSCRIPTIONS_KV.get('reminder_failure_index');
      const idx = idxRaw ? parseFailureLogIndex(idxRaw) : [];
      idx.push({ key, id });
      const trimmed = idx.slice(-100);
      await env.SUBSCRIPTIONS_KV.put('reminder_failure_index', JSON.stringify(trimmed));
    } catch (e) {
      console.error(`${logPrefix} 写入提醒失败日志到KV失败:`, e);
    }
    // try to alert admin using a primary available channel
    const summary = `提醒发送失败渠道: ${failures.map((f) => f.channel).join(', ')}`;
    const alertTitle = '提醒发送失败';
    const alertContent = `${summary}\n任务标题: ${title}\n时间: ${new Date().toLocaleString()}`;
    try {
      if (config.enabledNotifiers.includes('notifyx')) {
        await sendNotifyXNotification(
          alertTitle,
          `## ${alertTitle}\n\n${alertContent}`,
          '系统警报',
          config
        );
      } else if (config.enabledNotifiers.includes('wenotify')) {
        await sendWeNotifyEdgeNotification(alertTitle, alertContent, config);
      } else if (config.enabledNotifiers.includes('telegram')) {
        await sendTelegramNotification(`*${alertTitle}*\n\n${alertContent}`, config);
      } else if (config.enabledNotifiers.includes('wechatbot')) {
        await sendWechatBotNotification(alertTitle, alertContent, config);
      } else if (config.enabledNotifiers.includes('email')) {
        await sendEmailNotification(alertTitle, alertContent, config);
      } else if (config.enabledNotifiers.includes('bark')) {
        await sendBarkNotification(alertTitle, alertContent, config);
      }
    } catch (e) {
      console.error(`${logPrefix} 管理员告警发送失败:`, e);
    }
  }

  return results;
}

/** 任一子任务成功即视为该渠道成功（与原 per-target 聚合语义一致） */
function anySuccess(results: PromiseSettledResult<boolean>[]): boolean {
  return results.some((r) => r.status === 'fulfilled' && r.value === true);
}

export const CHANNEL_LABELS: Record<string, string> = {
  notifyx: 'NotifyX',
  wenotify: 'WeNotify Edge',
  wechatOfficialAccount: '微信公众号',
  telegram: 'Telegram',
  webhook: '企业微信应用',
  wechatbot: '企业微信机器人',
  email: '邮件',
  bark: 'Bark',
};

// Telegram
export async function sendTelegramNotification(message: string, config: Config): Promise<boolean> {
  try {
    if (!config.telegram?.botToken || !config.telegram?.chatId) {
      console.error('[Telegram] 通知未配置，缺少Bot Token或Chat ID');
      return false;
    }

    const url = 'https://api.telegram.org/bot' + config.telegram.botToken + '/sendMessage';
    const response = await requestWithRetry(
      url,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          chat_id: config.telegram.chatId,
          text: message,
          parse_mode: 'Markdown',
        }),
      },
      2,
      8000
    );

    const result = (await response.json()) as TelegramSendMessageResponse;
    return result.ok;
  } catch (error) {
    console.error('[Telegram] 发送通知失败:', error);
    return false;
  }
}

// NotifyX
export async function sendNotifyXNotification(
  title: string,
  content: string,
  description: string,
  config: Config
): Promise<boolean> {
  try {
    if (!config.notifyx?.apiKey) {
      console.error('[NotifyX] 通知未配置，缺少API Key');
      return false;
    }

    const url = 'https://www.notifyx.cn/api/v1/send/' + config.notifyx.apiKey;
    const response = await requestWithRetry(
      url,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          title: title,
          content: content,
          description: description || '',
        }),
      },
      2,
      8000
    );

    const result = (await response.json()) as NotifyXApiResponse;
    return result.status === 'queued';
  } catch (error) {
    console.error('[NotifyX] 发送通知失败:', error);
    return false;
  }
}

// WeNotify Edge
export async function sendWeNotifyEdgeNotification(
  title: string,
  content: string,
  config: Config,
  throwOnError = false,
  targetUserId?: string
): Promise<boolean> {
  try {
    if (!config.wenotify?.url || !config.wenotify?.token) {
      const msg = '[WeNotify Edge] 通知未配置，缺少服务地址或Token';
      console.error(msg);
      if (throwOnError) throw new Error(msg);
      return false;
    }
    const base = config.wenotify.url.trim().replace(/\/+$/, '');

    const tokenStr = config.wenotify.token.trim();
    const path = (config.wenotify.path || '/wxsend').trim();
    const joined = base + (path.startsWith('/') ? '' : '/') + path;
    const addToken = (u: string): string =>
      u + (u.includes('?') ? '&' : '?') + 'token=' + encodeURIComponent(tokenStr);
    const primaryUrl = addToken(joined);

    const body: WeNotifyEdgeRequestBody = {
      title: title,
      content: content,
      token: tokenStr,
    };

    // 优先使用传入的目标用户，否则使用配置的用户
    const finalUserId = targetUserId !== undefined ? targetUserId : config.wenotify.userid;
    if (finalUserId) {
      body.userid = finalUserId;
    }
    if (config.wenotify.templateId) {
      body.template_id = config.wenotify.templateId;
    }
    const response = await requestWithRetry(
      primaryUrl,
      {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: tokenStr,
        },
        body: JSON.stringify(body),
      },
      2,
      8000
    );

    if (!response.ok) {
      const firstText = await response.text();
      const msg = `HTTP ${response.status}: ${firstText}`;
      if (throwOnError) throw new Error(msg);
      return false;
    }
    return true;
  } catch (error) {
    console.error('[WeNotify Edge] 发送通知失败:', error);
    if (throwOnError) throw error;
    return false;
  }
}

// Bark
export async function sendBarkNotification(
  title: string,
  content: string,
  config: Config
): Promise<boolean> {
  try {
    if (!config.bark?.deviceKey) {
      console.error('[Bark] 通知未配置，缺少设备Key');
      return false;
    }

    const serverUrl = config.bark.server || 'https://api.day.app';
    const url = serverUrl + '/push';
    const payload: BarkPushRequestBody = {
      title: title,
      body: content,
      device_key: config.bark.deviceKey,
    };

    if (config.bark.isArchive === 'true') {
      payload.isArchive = 1;
    }

    const response = await requestWithRetry(
      url,
      {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json; charset=utf-8',
        },
        body: JSON.stringify(payload),
      },
      2,
      8000
    );

    const result = (await response.json()) as BarkApiResponse;
    return result.code === 200;
  } catch (error) {
    console.error('[Bark] 发送通知失败:', error);
    return false;
  }
}

// Email
export async function sendEmailNotification(
  title: string,
  content: string,
  config: Config,
  recipientEmail?: string
): Promise<boolean> {
  try {
    const finalToEmail = recipientEmail || config.email?.toEmail;
    if (!config.email?.resendApiKey || !config.email?.fromEmail || !finalToEmail) {
      console.error('[邮件通知] 通知未配置，缺少必要参数');
      return false;
    }

    // 生成HTML邮件内容
    const htmlContent = `
<!DOCTYPE html>
<html>
<head>
    <meta charset="UTF-8">
    <meta name="viewport" content="width=device-width, initial-scale=1.0">
    <title>${escapeHtml(title)}</title>
    <style>
        body { font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif; margin: 0; padding: 0; background-color: #f5f5f5; }
        .container { max-width: 600px; margin: 0 auto; background-color: #ffffff; }
        .header { background: linear-gradient(135deg, #667eea 0%, #764ba2 100%); padding: 30px 20px; text-align: center; }
        .header h1 { color: white; margin: 0; font-size: 24px; }
        .content { padding: 30px 20px; }
        .content h2 { color: #333; margin-top: 0; }
        .content p { color: #666; line-height: 1.6; margin: 16px 0; }
        .footer { background-color: #f8f9fa; padding: 20px; text-align: center; color: #666; font-size: 14px; }
        .highlight { background-color: #e3f2fd; padding: 15px; border-radius: 8px; margin: 20px 0; }
    </style>
</head>
<body>
    <div class="container">
        <div class="header">
            <h1>📅 ${escapeHtml(title)}</h1>
        </div>
        <div class="content">
            <div class="highlight">
                ${escapeHtmlWithBreaks(content)}
            </div>
            <p>此邮件由订阅管理系统自动发送，请及时处理相关订阅事务。</p>
        </div>
        <div class="footer">
            <p>订阅管理系统 | 发送时间: ${formatTimeInTimezone(new Date(), config.timezone || 'UTC', 'datetime')}</p>
        </div>
    </div>
</body>
</html>`;

    const fromEmail = config.email.fromEmail.includes('<')
      ? config.email.fromEmail
      : config.email.fromEmail
        ? `Notification <${config.email.fromEmail}>`
        : '';

    const response = await requestWithRetry(
      'https://api.resend.com/emails',
      {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${config.email.resendApiKey}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          from: fromEmail,
          to: finalToEmail,
          subject: title,
          html: htmlContent,
          text: content,
        }),
      },
      1,
      10000
    );

    const result = (await response.json()) as ResendEmailResponse;
    return response.ok && !!result.id;
  } catch (error) {
    console.error('[邮件通知] 发送邮件失败:', error);
    return false;
  }
}

// 企业微信应用通知 (Webhook)
function normalizeWebhookText(value: string): string {
  return value
    .replace(/\r\n/g, '\n')
    .replace(/\r/g, '\n')
    .replace(/[ \t]+\n/g, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

function buildCompatibleWebhookBody(title: string, content: string, timestamp: string): string {
  return JSON.stringify({
    title: normalizeWebhookText(title),
    content: normalizeWebhookText(content),
    timestamp,
  });
}

function buildLegacyWebhookBody(title: string, content: string): string {
  return JSON.stringify({
    msgtype: 'text',
    text: {
      content: `${title}\n\n${content}`,
    },
  });
}

function renderWebhookTemplate(
  template: unknown,
  title: string,
  content: string,
  timestamp: string
): string {
  return JSON.stringify(template)
    .replace(/{{title}}/g, title)
    .replace(/{{content}}/g, content)
    .replace(/{{timestamp}}/g, timestamp);
}

function getWebhookPayloadMode(config: Config): WebhookPayloadMode {
  const mode = config.webhook?.payloadMode;
  return mode === 'compat' || mode === 'custom' || mode === 'auto' ? mode : 'auto';
}

function isKnownWechatAppWebhook(url: string): boolean {
  try {
    const host = new URL(url).hostname.toLowerCase();
    return host === 'push.wangwangit.com' || host.endsWith('.wangwangit.com');
  } catch {
    return false;
  }
}

function hasWechatOnlyMessageType(template: unknown): boolean {
  if (!template || typeof template !== 'object' || Array.isArray(template)) {
    return false;
  }

  const msgType = (template as Record<string, unknown>).msgtype;
  return typeof msgType === 'string' && msgType !== 'text';
}

export async function sendWebhookNotification(
  title: string,
  content: string,
  config: Config
): Promise<boolean> {
  try {
    if (!config.webhook?.url) {
      console.error('[企业微信应用通知] 未配置 Webhook URL');
      return false;
    }

    const method = config.webhook.method || 'POST';
    const headers: Record<string, string> = config.webhook.headers
      ? parseStringMap(config.webhook.headers)
      : { 'Content-Type': 'application/json' };
    // 模板允许任意 JSON 形状，但必须先经过 unknown 边界再交给渲染函数
    const template: unknown = config.webhook.template ? parseJson(config.webhook.template) : null;
    const payloadMode = getWebhookPayloadMode(config);
    const timestamp = new Date().toISOString();
    const shouldUseCompatiblePayload =
      payloadMode === 'compat' ||
      (payloadMode === 'auto' &&
        (isKnownWechatAppWebhook(config.webhook.url) || hasWechatOnlyMessageType(template)));

    let success = true;
    const chunks = chunkMessage(content, 1000); // 长文本将被拆分为多条，避免微信客户端报错

    for (let i = 0; i < chunks.length; i++) {
      const chunkTitle = chunks.length > 1 ? `${title} (${i + 1}/${chunks.length})` : title;
      const chunkContent = chunks[i];

      let body: string;
      if (shouldUseCompatiblePayload) {
        body = buildCompatibleWebhookBody(chunkTitle, chunkContent, timestamp);
      } else if (template) {
        body = renderWebhookTemplate(template, chunkTitle, chunkContent, timestamp);
      } else {
        body = buildLegacyWebhookBody(chunkTitle, chunkContent);
      }

      const response = await requestWithRetry(
        config.webhook.url,
        {
          method: method,
          headers: headers,
          body: method !== 'GET' ? body : undefined,
        },
        2,
        8000
      );

      if (!response.ok) {
        success = false;
        console.error(`[企业微信应用通知] chunk ${i + 1} 发送失败`);
      }
    }

    return success;
  } catch (error) {
    console.error('[企业微信应用通知] 发送失败:', error);
    return false;
  }
}

// 企业微信机器人
export async function sendWechatBotNotification(
  title: string,
  content: string,
  config: Config,
  webhookUrl?: string
): Promise<boolean> {
  try {
    const finalWebhook = webhookUrl || config.wechatBot?.webhook;
    if (!finalWebhook) {
      console.error('[企业微信机器人] 未配置 Webhook URL');
      return false;
    }

    const msgType = config.wechatBot?.msgType || 'text';
    const chunks = chunkMessage(content, 1000); // 长文本将被拆分为多条，避免微信客户端报错
    let success = true;

    for (let i = 0; i < chunks.length; i++) {
      let messageData: WeChatBotMessage;
      const chunkTitle = chunks.length > 1 ? `${title} (${i + 1}/${chunks.length})` : title;
      const chunkContent = chunks[i];

      if (msgType === 'markdown') {
        const markdownContent = `### ${chunkTitle}\n\n${chunkContent}`;
        messageData = {
          msgtype: 'markdown',
          markdown: {
            content: markdownContent,
          },
        };
      } else {
        const textContent = `${chunkTitle}\n\n${chunkContent}`;
        messageData = {
          msgtype: 'text',
          text: {
            content: textContent,
          },
        };
      }

      if (config.wechatBot?.atAll === 'true') {
        if (msgType === 'text' && messageData.msgtype === 'text') {
          messageData.text.mentioned_list = ['@all'];
        }
      } else if (config.wechatBot?.atMobiles) {
        const mobiles = config.wechatBot.atMobiles
          .split(',')
          .map((m: string) => m.trim())
          .filter((m: string) => m);
        if (mobiles.length > 0) {
          if (msgType === 'text' && messageData.msgtype === 'text') {
            messageData.text.mentioned_mobile_list = mobiles;
          }
        }
      }

      const response = await requestWithRetry(
        finalWebhook,
        {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
          },
          body: JSON.stringify(messageData),
        },
        2,
        8000
      );

      const responseText = await response.text();
      if (response.ok) {
        try {
          const result = JSON.parse(responseText) as WeChatBotResponse;
          if (result.errcode !== 0) {
            success = false;
            console.error(`[企业微信机器人] chunk ${i + 1} 返回错误码: ${result.errcode}`);
          }
        } catch (parseError) {
          success = false;
        }
      } else {
        success = false;
      }
    }
    return success;
  } catch (error) {
    console.error('[企业微信机器人] 发送通知失败:', error);
    return false;
  }
}

// 微信公众号（服务号）通知
export async function sendWeChatOfficialAccountNotification(
  title: string,
  content: string,
  config: Config,
  env: Env | null
): Promise<boolean> {
  try {
    if (!env) {
      console.error('[WeChat Official Account] 缺少 Env 环境，无法使用 KV 缓存 Token');
      return false;
    }
    const oaConfig = config.wechatOfficialAccount;
    if (!oaConfig?.appId || !oaConfig?.appSecret || !oaConfig?.templateId || !oaConfig?.userIds) {
      console.error('[WeChat Official Account] 通知未配置，缺少必要参数');
      return false;
    }

    const token = await getWeChatAccessToken(env, oaConfig);
    if (!token) return false;

    const userIds = oaConfig.userIds
      .split('|')
      .map((id) => id.trim())
      .filter((id) => id);
    let successCount = 0;

    for (const userId of userIds) {
      // 构造符合微信模板消息的数据
      // 这里采用一种比较通用的映射方式，兼容 Plan 中提到的 thing01, time01, number01, thing02
      // 注意：微信对字段长度有限制，尤其是 thing 类型

      const payloadData: WeChatTemplateData = {
        thing01: { value: title.substring(0, 20) }, // 标题，截断到20字
        time01: { value: new Date().toISOString().split('T')[0] }, // 当前日期
        number01: { value: '1' }, // 这里的语义不太明确，暂时填1或者由外部传入
        thing02: { value: content.substring(0, 20) + (content.length > 20 ? '...' : '') }, // 内容，截断
      };

      // 尝试发送
      const resp = await requestWithRetry(
        `https://api.weixin.qq.com/cgi-bin/message/template/send?access_token=${token}`,
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            touser: userId,
            template_id: oaConfig.templateId,
            data: payloadData,
          }),
        },
        2,
        5000
      );

      if (resp.ok) {
        const resJson = (await resp.json()) as WeChatTemplateMessageResponse;
        if (resJson.errcode === 0) {
          successCount++;
        } else {
          console.error(`[WeChat Official Account] 发送给 ${userId} 失败:`, resJson);
        }
      }
    }

    return successCount > 0;
  } catch (error) {
    console.error('[WeChat Official Account] 发送通知失败:', error);
    return false;
  }
}
