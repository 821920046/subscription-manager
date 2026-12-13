/**
 * 系统配置页
 *
 * 与列表页共用同一套外壳（导航 / 图标 sprite / toast / 预编译样式 / 失败日志弹窗），
 * 不再依赖 Tailwind 在线编译器与 FontAwesome CDN。
 */

import { APP_CSS_HASH } from '../styles/generated';
import {
  ICON_SPRITE,
  ICON_JS,
  TOAST_JS,
  CLOCK_JS,
  MODAL_JS,
  FAILURE_LOGS_JS,
  icon,
  renderNav,
  renderFailureLogsModal,
  renderToastHost,
} from './shared';

interface ChannelMeta {
  key: string;
  label: string;
  sectionId: string;
}

const CHANNELS: ChannelMeta[] = [
  { key: 'notifyx', label: 'NotifyX', sectionId: 'notifyxConfig' },
  { key: 'telegram', label: 'Telegram', sectionId: 'telegramConfig' },
  { key: 'webhook', label: '企业微信应用', sectionId: 'webhookConfig' },
  { key: 'wechatbot', label: '企业微信机器人', sectionId: 'wechatbotConfig' },
  { key: 'wechatOfficialAccount', label: '微信公众号', sectionId: 'wechatOfficialAccountConfig' },
  { key: 'email', label: '邮件通知', sectionId: 'emailConfig' },
  { key: 'bark', label: 'Bark', sectionId: 'barkConfig' },
  { key: 'wenotify', label: 'WeNotify Edge', sectionId: 'wenotifyConfig' },
];

function renderChannelPicker(): string {
  return `<div class="channel-grid">${CHANNELS.map(
    (channel) => `<label class="channel" data-channel="${channel.key}">
        <input type="checkbox" name="enabledNotifiers" value="${channel.key}">
        <span>${channel.label}</span>
      </label>`
  ).join('')}</div>`;
}

/** 每个渠道的配置块（标题 + 字段 + 测试按钮） */
function renderSection(
  id: string,
  title: string,
  fields: string,
  testId: string,
  testLabel: string
): string {
  return `<section class="config-section" id="${id}">
    <h3 class="section-title">${title}</h3>
    ${fields}
    <div class="btn-row">
      <button type="button" class="btn btn-sm" id="${testId}">${icon('send')}<span>${testLabel}</span></button>
    </div>
  </section>`;
}

function field(label: string, inputHtml: string, hint = ''): string {
  return `<div>
    <label class="label">${label}</label>
    ${inputHtml}
    ${hint ? `<p class="hint">${hint}</p>` : ''}
  </div>`;
}

export function renderConfigPage(timezone: string): string {
  const grid = (inner: string): string => `<div class="form-grid">${inner}</div>`;

  return `<!DOCTYPE html>
<html lang="zh-CN">
<head>
  <meta charset="UTF-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0, viewport-fit=cover">
  <meta name="theme-color" content="#0b0e13">
  <title>系统配置 - 订阅管理系统</title>
  <link rel="stylesheet" href="/assets/app.css?v=${APP_CSS_HASH}">
</head>
<body>
${ICON_SPRITE}
${renderNav('config')}

<main class="page" style="max-width:860px">
  <div class="page-head">
    <div>
      <h1 class="page-title">系统配置</h1>
      <p class="page-sub">时区、提醒时段与各通知渠道凭据；敏感字段保存后以掩码回显，留空即保持不变</p>
    </div>
  </div>

  <form id="configForm">
    <section class="card">
      <div class="card-head"><h2>管理员账户</h2><p>修改后需重新登录</p></div>
      <div class="card-body">
        ${grid(
          field('用户名', '<input class="input" type="text" id="adminUsername" maxlength="50">') +
            field(
              '密码',
              '<input class="input" type="password" id="adminPassword" placeholder="留空表示不修改">',
              '留空表示不修改当前密码；新密码至少 6 位'
            )
        )}
      </div>
    </section>

    <section class="card">
      <div class="card-head"><h2>显示与时区</h2><p>剩余天数、提醒时刻均按此时区计算</p></div>
      <div class="card-body">
        <div class="form-grid">
          ${field(
            '时区',
            `<select class="select" id="timezone">
              <option value="UTC">世界标准时间（UTC+0）</option>
              <option value="Asia/Shanghai">中国标准时间（UTC+8）</option>
              <option value="Asia/Hong_Kong">中国香港时间（UTC+8）</option>
              <option value="Asia/Macau">中国澳门时间（UTC+8）</option>
              <option value="Asia/Taipei">中国台湾时间（UTC+8）</option>
              <option value="Asia/Singapore">新加坡时间（UTC+8）</option>
              <option value="Asia/Tokyo">日本时间（UTC+9）</option>
              <option value="Asia/Seoul">韩国时间（UTC+9）</option>
              <option value="America/New_York">美国东部时间（UTC-5）</option>
              <option value="America/Chicago">美国中部时间（UTC-6）</option>
              <option value="America/Denver">美国山地时间（UTC-7）</option>
              <option value="America/Los_Angeles">美国太平洋时间（UTC-8）</option>
              <option value="Europe/London">英国时间（UTC+0）</option>
              <option value="Europe/Paris">巴黎时间（UTC+1）</option>
              <option value="Europe/Berlin">柏林时间（UTC+1）</option>
              <option value="Europe/Moscow">莫斯科时间（UTC+3）</option>
              <option value="Australia/Sydney">悉尼时间（UTC+10）</option>
              <option value="Australia/Melbourne">墨尔本时间（UTC+10）</option>
              <option value="Pacific/Auckland">奥克兰时间（UTC+12）</option>
            </select>`,
            '切换时区后，列表与提醒会按新时区重新计算'
          )}
          ${field(
            '全局每日提醒时段',
            '<input class="input mono" type="text" id="reminderTimes" placeholder="08:00,12:00,18:00">',
            '作为默认提醒时段；订阅自身配置了「当天重复提醒时段」时以订阅为准'
          )}
        </div>
        <div class="check-row" style="margin-top:14px">
          <label class="check"><input type="checkbox" id="showLunarGlobal"><span>在通知中显示农历日期</span></label>
        </div>
      </div>
    </section>

    <section class="card">
      <div class="card-head"><h2>货币与预算</h2><p>统计口径；汇率手动维护，不接入外部汇率服务</p></div>
      <div class="card-body">
        <div class="form-grid">
          ${field(
            '基础货币',
            `<select class="select" id="baseCurrency">
              ${['CNY', 'USD', 'EUR', 'GBP', 'JPY', 'HKD', 'TWD', 'KRW', 'SGD', 'AUD', 'CAD']
                .map((c) => `<option value="${c}">${c}</option>`)
                .join('')}
            </select>`,
            '仪表盘统计与预算按此货币归一'
          )}
          ${field(
            '月度预算',
            '<input class="input" type="number" id="monthlyBudget" min="0" step="0.01" placeholder="例如 500">',
            '填 0 或留空表示不启用预算进度'
          )}
        </div>
        <div class="full">
          <label class="label" for="exchangeRates">汇率表（手动维护）</label>
          <textarea class="textarea mono" id="exchangeRates" rows="3" placeholder="USD=7.25, JPY=0.048"></textarea>
          <p class="hint">格式：币种=兑换为基础货币的数值，逗号分隔。例如基础货币为 CNY 时，USD=7.25 表示 1 美元兑 7.25 元。表单货币下拉的选项来自这里的币种。</p>
        </div>
      </div>
    </section>

    <section class="card">
      <div class="card-head"><h2>通知渠道</h2><p>可多选，勾选后展开对应配置；未勾选的渠道不会被调用</p></div>
      <div class="card-body">
        ${renderChannelPicker()}
        <div class="link-list">
          <a href="https://www.notifyx.cn/" target="_blank" rel="noopener">${icon('external')}NotifyX 官网</a>
          <a href="https://push.wangwangit.com" target="_blank" rel="noopener">${icon('external')}企业微信应用通知</a>
          <a href="https://developer.work.weixin.qq.com/document/path/91770" target="_blank" rel="noopener">${icon('external')}企微机器人文档</a>
          <a href="https://developers.cloudflare.com/workers/tutorials/send-emails-with-resend/" target="_blank" rel="noopener">${icon('external')}Resend API Key</a>
          <a href="https://apps.apple.com/cn/app/bark-customed-notifications/id1403753865" target="_blank" rel="noopener">${icon('external')}Bark iOS</a>
        </div>

        ${renderSection(
          'telegramConfig',
          'Telegram',
          grid(
            field(
              'Bot Token',
              '<input class="input" type="text" id="tgBotToken" placeholder="从 @BotFather 获取">'
            ) +
              field(
                'Chat ID',
                '<input class="input" type="text" id="tgChatId" placeholder="可从 @userinfobot 获取">'
              )
          ),
          'testTelegramBtn',
          '测试 Telegram'
        )}

        ${renderSection(
          'notifyxConfig',
          'NotifyX',
          field(
            'API Key',
            '<input class="input" type="text" id="notifyxApiKey" placeholder="NotifyX 平台 API Key">'
          ),
          'testNotifyXBtn',
          '测试 NotifyX'
        )}

        ${renderSection(
          'wenotifyConfig',
          'WeNotify Edge',
          grid(
            field(
              '服务地址',
              '<input class="input" type="url" id="wenotifyUrl" placeholder="https://your-domain.workers.dev">'
            ) +
              field(
                'API Token',
                '<input class="input" type="text" id="wenotifyToken" placeholder="WeNotify Edge 的 API_TOKEN">'
              ) +
              field(
                '端点路径',
                '<input class="input" type="text" id="wenotifyPath" value="/wxsend" placeholder="/wxsend">'
              ) +
              field(
                'UserID（可选）',
                '<input class="input" type="text" id="wenotifyUserid" placeholder="OPENID1|OPENID2">'
              ) +
              field(
                '模板 ID（可选）',
                '<input class="input" type="text" id="wenotifyTemplateId" placeholder="微信模板消息 ID">'
              )
          ),
          'testWeNotifyBtn',
          '测试 WeNotify Edge'
        )}

        ${renderSection(
          'webhookConfig',
          '企业微信应用通知',
          grid(
            `<div class="full">${field(
              '推送 URL',
              '<input class="input" type="url" id="webhookUrl" placeholder="https://push.wangwangit.com/api/send/your-key">',
              '从企业微信应用通知平台获取的推送地址'
            )}</div>` +
              field(
                '请求方法',
                '<select class="select" id="webhookMethod"><option value="POST">POST</option><option value="GET">GET</option><option value="PUT">PUT</option></select>'
              ) +
              field(
                '发送格式',
                `<select class="select" id="webhookPayloadMode">
                  <option value="auto">自动兼容微信端（推荐）</option>
                  <option value="compat">强制使用微信可读文本</option>
                  <option value="custom">保留自定义模板/旧格式</option>
                </select>`,
                '微信客户端只支持文本类应用消息，自动模式会把企微卡片模板降级为纯文本'
              ) +
              `<div class="full">${field(
                '自定义请求头（JSON，可选）',
                '<textarea class="textarea" id="webhookHeaders" rows="3" placeholder=\'{"Authorization": "Bearer your-token"}\'></textarea>'
              )}</div>` +
              `<div class="full">${field(
                '消息模板（JSON，可选）',
                '<textarea class="textarea" id="webhookTemplate" rows="4" placeholder=\'{"title": "{{title}}", "content": "{{content}}"}\'></textarea>',
                '支持 {{title}} / {{content}} / {{timestamp}}'
              )}</div>`
          ),
          'testWebhookBtn',
          '测试企业微信应用'
        )}

        ${renderSection(
          'wechatbotConfig',
          '企业微信机器人',
          grid(
            `<div class="full">${field(
              '机器人 Webhook',
              '<input class="input" type="url" id="wechatbotWebhook" placeholder="https://qyapi.weixin.qq.com/cgi-bin/webhook/send?key=your-key">',
              '多个机器人用 | 分隔'
            )}</div>` +
              field(
                '消息类型',
                `<select class="select" id="wechatbotMsgType">
                  <option value="text">文本消息</option>
                  <option value="markdown">Markdown 消息</option>
                </select>`,
                '需在个人微信查看时选「文本消息」，超长内容会自动切分'
              ) +
              field(
                '@手机号（可选）',
                '<input class="input" type="text" id="wechatbotAtMobiles" placeholder="13800138000,13900139000">'
              )
          ) +
            `<div class="check-row" style="margin-top:12px"><label class="check"><input type="checkbox" id="wechatbotAtAll"><span>@所有人</span></label></div>`,
          'testWechatBotBtn',
          '测试企业微信机器人'
        )}

        ${renderSection(
          'wechatOfficialAccountConfig',
          '微信公众号',
          grid(
            field(
              'AppID',
              '<input class="input" type="text" id="wechatOaAppId" placeholder="wx...">'
            ) +
              field(
                'AppSecret',
                '<input class="input" type="text" id="wechatOaAppSecret" placeholder="32 位密钥">'
              ) +
              field(
                '模板 ID',
                '<input class="input" type="text" id="wechatOaTemplateId" placeholder="模板消息 ID">'
              ) +
              field(
                '用户 OpenID',
                '<input class="input" type="text" id="wechatOaUserIds" placeholder="OPENID1|OPENID2">'
              )
          ),
          'testWeChatOABtn',
          '测试微信公众号'
        )}

        ${renderSection(
          'emailConfig',
          '邮件通知（Resend）',
          grid(
            field(
              'Resend API Key',
              '<input class="input" type="text" id="resendApiKey" placeholder="re_...">'
            ) +
              field(
                '发件人邮箱',
                '<input class="input" type="email" id="emailFrom" placeholder="onboarding@resend.dev">'
              ) +
              field(
                '发件人名称',
                '<input class="input" type="text" id="emailFromName" placeholder="订阅助手">'
              ) +
              field(
                '收件人邮箱',
                '<input class="input" type="email" id="emailTo" placeholder="your@email.com">'
              )
          ),
          'testEmailBtn',
          '测试邮件'
        )}

        ${renderSection(
          'barkConfig',
          'Bark',
          grid(
            field(
              '服务器地址',
              '<input class="input" type="url" id="barkServer" placeholder="https://api.day.app">'
            ) +
              field(
                '设备 Key',
                '<input class="input" type="text" id="barkDeviceKey" placeholder="Bark App 中的 Device Key">'
              )
          ) +
            `<div class="check-row" style="margin-top:12px"><label class="check"><input type="checkbox" id="barkIsArchive"><span>自动保存通知</span></label></div>`,
          'testBarkBtn',
          '测试 Bark'
        )}
      </div>
    </section>

    <div class="btn-row">
      <button type="submit" class="btn btn-primary" id="saveConfigBtn">${icon('save')}<span>保存配置</span></button>
    </div>
  </form>
</main>

${renderFailureLogsModal()}
${renderToastHost()}

<script>
${ICON_JS}
${TOAST_JS}
${CLOCK_JS}
${MODAL_JS}
${FAILURE_LOGS_JS}

var TIMEZONE = ${JSON.stringify(timezone || 'UTC')};
var SECRET_MASK = '__SECRET_UNCHANGED__';

function val(id) {
  var el = document.getElementById(id);
  return el ? el.value.trim() : '';
}
function checked(id) {
  var el = document.getElementById(id);
  return el ? el.checked : false;
}

function toggleSections(enabled) {
  var map = {
    telegram: 'telegramConfig',
    notifyx: 'notifyxConfig',
    wenotify: 'wenotifyConfig',
    webhook: 'webhookConfig',
    wechatbot: 'wechatbotConfig',
    wechatOfficialAccount: 'wechatOfficialAccountConfig',
    email: 'emailConfig',
    bark: 'barkConfig'
  };
  Object.keys(map).forEach(function (key) {
    var section = document.getElementById(map[key]);
    if (!section) return;
    section.classList.toggle('is-off', enabled.indexOf(key) === -1);
  });
  document.querySelectorAll('.channel').forEach(function (label) {
    var input = label.querySelector('input');
    label.classList.toggle('is-on', !!(input && input.checked));
  });
}

function currentChannels() {
  return Array.prototype.slice
    .call(document.querySelectorAll('input[name="enabledNotifiers"]:checked'))
    .map(function (input) { return input.value; });
}

async function loadConfig() {
  try {
    var res = await fetch('/api/config', { credentials: 'include' });
    if (res.status === 401) { window.location.href = '/'; return; }
    var config = await res.json();

    document.getElementById('adminUsername').value = config.ADMIN_USERNAME || '';
    document.getElementById('tgBotToken').value = config.TG_BOT_TOKEN || '';
    document.getElementById('tgChatId').value = config.TG_CHAT_ID || '';
    document.getElementById('notifyxApiKey').value = config.NOTIFYX_API_KEY || '';
    document.getElementById('wenotifyUrl').value = config.WENOTIFY_URL || '';
    document.getElementById('wenotifyToken').value = config.WENOTIFY_TOKEN || '';
    document.getElementById('wenotifyPath').value = config.WENOTIFY_PATH || '/wxsend';
    document.getElementById('wenotifyUserid').value = config.WENOTIFY_USERID || '';
    document.getElementById('wenotifyTemplateId').value = config.WENOTIFY_TEMPLATE_ID || '';
    document.getElementById('webhookUrl').value = config.WEBHOOK_URL || '';
    document.getElementById('webhookMethod').value = config.WEBHOOK_METHOD || 'POST';
    document.getElementById('webhookHeaders').value = config.WEBHOOK_HEADERS || '';
    document.getElementById('webhookTemplate').value = config.WEBHOOK_TEMPLATE || '';
    document.getElementById('webhookPayloadMode').value = config.WEBHOOK_PAYLOAD_MODE || 'auto';
    document.getElementById('showLunarGlobal').checked = config.SHOW_LUNAR === true;
    document.getElementById('wechatbotWebhook').value = config.WECHATBOT_WEBHOOK || '';
    document.getElementById('wechatbotMsgType').value = config.WECHATBOT_MSG_TYPE || 'text';
    document.getElementById('wechatbotAtMobiles').value = config.WECHATBOT_AT_MOBILES || '';
    document.getElementById('wechatbotAtAll').checked = config.WECHATBOT_AT_ALL === 'true';
    document.getElementById('wechatOaAppId').value = config.WECHAT_OA_APPID || '';
    document.getElementById('wechatOaAppSecret').value = config.WECHAT_OA_APPSECRET || '';
    document.getElementById('wechatOaTemplateId').value = config.WECHAT_OA_TEMPLATE_ID || '';
    document.getElementById('wechatOaUserIds').value = config.WECHAT_OA_USERIDS || '';
    document.getElementById('resendApiKey').value = config.RESEND_API_KEY || '';
    document.getElementById('emailFrom').value = config.EMAIL_FROM || '';
    document.getElementById('emailFromName').value = config.EMAIL_FROM_NAME || '';
    document.getElementById('emailTo').value = config.EMAIL_TO || '';
    document.getElementById('barkServer').value = config.BARK_SERVER || 'https://api.day.app';
    document.getElementById('barkDeviceKey').value = config.BARK_DEVICE_KEY || '';
    document.getElementById('barkIsArchive').checked = config.BARK_IS_ARCHIVE === 'true';
    document.getElementById('timezone').value = config.TIMEZONE || 'UTC';
    document.getElementById('reminderTimes').value = config.REMINDER_TIMES || '';
    document.getElementById('baseCurrency').value = config.BASE_CURRENCY || 'CNY';
    document.getElementById('monthlyBudget').value =
      config.MONTHLY_BUDGET === undefined || config.MONTHLY_BUDGET === null ? '' : String(config.MONTHLY_BUDGET);
    document.getElementById('exchangeRates').value = config.EXCHANGE_RATES || '';

    var enabled = Array.isArray(config.ENABLED_NOTIFIERS) && config.ENABLED_NOTIFIERS.length
      ? config.ENABLED_NOTIFIERS
      : ['notifyx'];
    document.querySelectorAll('input[name="enabledNotifiers"]').forEach(function (input) {
      input.checked = enabled.indexOf(input.value) !== -1;
    });
    toggleSections(enabled);
    TIMEZONE = config.TIMEZONE || 'UTC';
    startClock(TIMEZONE);
  } catch (e) {
    showToast('加载配置失败，请刷新重试', 'error');
  }
}

function buildConfig() {
  var config = {
    ADMIN_USERNAME: val('adminUsername'),
    TG_BOT_TOKEN: val('tgBotToken'),
    TG_CHAT_ID: val('tgChatId'),
    NOTIFYX_API_KEY: val('notifyxApiKey'),
    WENOTIFY_URL: val('wenotifyUrl'),
    WENOTIFY_TOKEN: val('wenotifyToken'),
    WENOTIFY_PATH: val('wenotifyPath') || '/wxsend',
    WENOTIFY_USERID: val('wenotifyUserid'),
    WENOTIFY_TEMPLATE_ID: val('wenotifyTemplateId'),
    WEBHOOK_URL: val('webhookUrl'),
    WEBHOOK_METHOD: document.getElementById('webhookMethod').value,
    WEBHOOK_HEADERS: document.getElementById('webhookHeaders').value.trim(),
    WEBHOOK_TEMPLATE: document.getElementById('webhookTemplate').value.trim(),
    WEBHOOK_PAYLOAD_MODE: document.getElementById('webhookPayloadMode').value,
    SHOW_LUNAR: checked('showLunarGlobal'),
    WECHATBOT_WEBHOOK: val('wechatbotWebhook'),
    WECHATBOT_MSG_TYPE: document.getElementById('wechatbotMsgType').value,
    WECHATBOT_AT_MOBILES: val('wechatbotAtMobiles'),
    WECHATBOT_AT_ALL: checked('wechatbotAtAll').toString(),
    WECHAT_OA_APPID: val('wechatOaAppId'),
    WECHAT_OA_APPSECRET: val('wechatOaAppSecret'),
    WECHAT_OA_TEMPLATE_ID: val('wechatOaTemplateId'),
    WECHAT_OA_USERIDS: val('wechatOaUserIds'),
    RESEND_API_KEY: val('resendApiKey'),
    EMAIL_FROM: val('emailFrom'),
    EMAIL_FROM_NAME: val('emailFromName'),
    EMAIL_TO: val('emailTo'),
    BARK_SERVER: val('barkServer') || 'https://api.day.app',
    BARK_DEVICE_KEY: val('barkDeviceKey'),
    BARK_IS_ARCHIVE: checked('barkIsArchive').toString(),
    ENABLED_NOTIFIERS: currentChannels(),
    TIMEZONE: document.getElementById('timezone').value,
    REMINDER_TIMES: val('reminderTimes').replace(/，/g, ',').replace(/：/g, ':'),
    BASE_CURRENCY: document.getElementById('baseCurrency').value,
    EXCHANGE_RATES: val('exchangeRates').replace(/，/g, ',').replace(/：/g, '=')
  };
  var budgetRaw = val('monthlyBudget');
  var budgetNum = budgetRaw ? parseFloat(budgetRaw) : NaN;
  if (Number.isFinite(budgetNum) && budgetNum >= 0) config.MONTHLY_BUDGET = budgetNum;
  // 掩码值原样回传，服务端会识别为"未修改"并保留原凭据
  Object.keys(config).forEach(function (key) {
    if (config[key] === SECRET_MASK) delete config[key];
  });
  var password = val('adminPassword');
  if (password) config.ADMIN_PASSWORD = password;
  return config;
}

async function saveConfig(event) {
  event.preventDefault();
  var config = buildConfig();
  if (!config.ENABLED_NOTIFIERS.length) { showToast('请至少选择一种通知方式', 'warning'); return; }

  var btn = document.getElementById('saveConfigBtn');
  btn.disabled = true;
  try {
    var res = await fetch('/api/config', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      credentials: 'include',
      body: JSON.stringify(config)
    });
    var result = await res.json();
    if (result.success) {
      showToast('配置已保存', 'success');
      document.getElementById('adminPassword').value = '';
      TIMEZONE = config.TIMEZONE;
      startClock(TIMEZONE);
    } else {
      showToast(result.message || '保存失败', 'error');
    }
  } catch (e) {
    showToast('保存失败，请稍后再试', 'error');
  } finally {
    btn.disabled = false;
  }
}

var TEST_FIELDS = {
  telegram: ['tgBotToken', 'tgChatId'],
  notifyx: ['notifyxApiKey'],
  wenotify: ['wenotifyUrl', 'wenotifyToken'],
  webhook: ['webhookUrl'],
  wechatbot: ['wechatbotWebhook'],
  wechatOfficialAccount: ['wechatOaAppId', 'wechatOaAppSecret', 'wechatOaTemplateId', 'wechatOaUserIds'],
  email: ['resendApiKey', 'emailFrom', 'emailTo'],
  bark: ['barkDeviceKey']
};

var TEST_BUTTONS = {
  telegram: ['testTelegramBtn', 'Telegram'],
  notifyx: ['testNotifyXBtn', 'NotifyX'],
  wenotify: ['testWeNotifyBtn', 'WeNotify Edge'],
  webhook: ['testWebhookBtn', '企业微信应用'],
  wechatbot: ['testWechatBotBtn', '企业微信机器人'],
  wechatOfficialAccount: ['testWeChatOABtn', '微信公众号'],
  email: ['testEmailBtn', '邮件通知'],
  bark: ['testBarkBtn', 'Bark']
};

var TEST_PAYLOAD = {
  telegram: function () { return { TG_BOT_TOKEN: val('tgBotToken'), TG_CHAT_ID: val('tgChatId') }; },
  notifyx: function () { return { NOTIFYX_API_KEY: val('notifyxApiKey') }; },
  wenotify: function () {
    return {
      WENOTIFY_URL: val('wenotifyUrl'), WENOTIFY_TOKEN: val('wenotifyToken'),
      WENOTIFY_USERID: val('wenotifyUserid'), WENOTIFY_TEMPLATE_ID: val('wenotifyTemplateId')
    };
  },
  webhook: function () {
    return {
      WEBHOOK_URL: val('webhookUrl'), WEBHOOK_METHOD: document.getElementById('webhookMethod').value,
      WEBHOOK_HEADERS: val('webhookHeaders'), WEBHOOK_TEMPLATE: val('webhookTemplate'),
      WEBHOOK_PAYLOAD_MODE: document.getElementById('webhookPayloadMode').value
    };
  },
  wechatbot: function () {
    return {
      WECHATBOT_WEBHOOK: val('wechatbotWebhook'), WECHATBOT_MSG_TYPE: document.getElementById('wechatbotMsgType').value,
      WECHATBOT_AT_MOBILES: val('wechatbotAtMobiles'), WECHATBOT_AT_ALL: checked('wechatbotAtAll').toString()
    };
  },
  wechatOfficialAccount: function () {
    return {
      WECHAT_OA_APPID: val('wechatOaAppId'), WECHAT_OA_APPSECRET: val('wechatOaAppSecret'),
      WECHAT_OA_TEMPLATE_ID: val('wechatOaTemplateId'), WECHAT_OA_USERIDS: val('wechatOaUserIds')
    };
  },
  email: function () {
    return {
      RESEND_API_KEY: val('resendApiKey'), EMAIL_FROM: val('emailFrom'),
      EMAIL_FROM_NAME: val('emailFromName'), EMAIL_TO: val('emailTo')
    };
  },
  bark: function () {
    return {
      BARK_SERVER: val('barkServer') || 'https://api.day.app',
      BARK_DEVICE_KEY: val('barkDeviceKey'), BARK_IS_ARCHIVE: checked('barkIsArchive').toString()
    };
  }
};

async function testNotification(type) {
  var meta = TEST_BUTTONS[type];
  if (!meta) return;
  var button = document.getElementById(meta[0]);
  if (!button) return;

  var missing = TEST_FIELDS[type].filter(function (id) { return !val(id) || val(id) === SECRET_MASK; });
  if (missing.length) {
    showToast('请先填写必填配置项', 'warning');
    return;
  }

  button.disabled = true;
  try {
    var res = await fetch('/api/test-notification', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      credentials: 'include',
      body: JSON.stringify(Object.assign({ type: type }, TEST_PAYLOAD[type]()))
    });
    var result = await res.json();
    showToast(meta[1] + (result.success ? ' 测试成功' : ' 测试失败：' + (result.message || '未知错误')), result.success ? 'success' : 'error');
  } catch (e) {
    showToast('测试失败，请稍后再试', 'error');
  } finally {
    button.disabled = false;
  }
}

document.addEventListener('DOMContentLoaded', function () {
  bindModals();
  bindFailureLogs();
  document.getElementById('configForm').addEventListener('submit', saveConfig);
  document.querySelectorAll('input[name="enabledNotifiers"]').forEach(function (input) {
    input.addEventListener('change', function () { toggleSections(currentChannels()); });
  });
  Object.keys(TEST_BUTTONS).forEach(function (type) {
    var button = document.getElementById(TEST_BUTTONS[type][0]);
    if (button) button.addEventListener('click', function () { testNotification(type); });
  });
  startClock(TIMEZONE);
  loadConfig();
});
</script>
</body>
</html>`;
}
