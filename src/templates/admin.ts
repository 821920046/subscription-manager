/**
 * 订阅列表页
 *
 * 结构：顶部导航（共享） + 统计条 + 工具条 + 深色卡片列表 + 编辑弹窗 + 失败日志弹窗。
 * 样式全部来自构建期预编译的静态 CSS，图标走内联 SVG sprite，页面不再依赖任何 CDN。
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

/** 编辑弹窗（字段与原实现一一对应，新增 country / phone） */
function renderSubscriptionModal(): string {
  return `<div id="subscriptionModal" class="modal" hidden>
  <div class="modal-card" role="dialog" aria-modal="true" aria-labelledby="modalTitle">
    <div class="modal-head">
      <h2 id="modalTitle">添加订阅</h2>
      <button type="button" class="icon-btn" data-close="subscriptionModal" aria-label="关闭">${icon('x')}</button>
    </div>

    <form id="subscriptionForm" autocomplete="off">
      <input type="hidden" id="subscriptionId">

      <div class="form-grid">
        <div>
          <label class="label" for="name">服务名称</label>
          <input class="input" type="text" id="name" required maxlength="100" placeholder="如：中国移动 保号套餐">
        </div>
        <div>
          <label class="label" for="customType">类型</label>
          <input class="input" type="text" id="customType" maxlength="50" placeholder="如：流量保号 / 影视会员">
        </div>

        <div>
          <label class="label" for="country">运营商 · 国家/地区</label>
          <input class="input" type="text" id="country" maxlength="50" placeholder="如：中国移动 · 中国香港">
        </div>
        <div>
          <label class="label" for="phone">关联手机号</label>
          <input class="input mono" type="text" id="phone" maxlength="30" placeholder="列表中自动脱敏显示">
        </div>

        <div>
          <label class="label" for="startDate">开始日期</label>
          <input class="input" type="date" id="startDate">
          <p class="hint" id="startDateLunar"></p>
        </div>
        <div>
          <label class="label" for="expiryDate">到期日期</label>
          <input class="input" type="date" id="expiryDate" required>
          <p class="hint" id="expiryDateLunar"></p>
        </div>

        <div>
          <label class="label" for="cancelByDate">最晚取消日</label>
          <input class="input" type="date" id="cancelByDate">
          <p class="hint">选填；临近此日会在到期提醒之外单独提醒一次</p>
        </div>

        <div>
          <label class="label" for="periodValue">周期数值</label>
          <input class="input" type="number" id="periodValue" min="1" max="100" value="1" required>
        </div>
        <div>
          <label class="label" for="periodUnit">周期单位</label>
          <select class="select" id="periodUnit">
            <option value="month">月</option>
            <option value="year">年</option>
            <option value="day">天</option>
          </select>
        </div>

        <div>
          <label class="label" for="price">金额（每周期）</label>
          <div class="price-row">
            <input class="input" type="number" id="price" min="0" step="0.01" placeholder="例如 29.90">
            <select class="select price-currency" id="currency" aria-label="币种"></select>
          </div>
        </div>
        <div>
          <label class="label" for="reminderDays">提前提醒天数</label>
          <input class="input" type="number" id="reminderDays" min="0" max="365" value="7">
          <p class="hint">0 表示仅当天提醒</p>
        </div>

        <div class="full">
          <div class="check-row">
            <label class="check"><input type="checkbox" id="useLunar"><span>农历周期</span></label>
            <label class="check"><input type="checkbox" id="showLunar" checked><span>显示农历</span></label>
            <button type="button" class="btn btn-ghost btn-sm" id="calculateExpiryBtn">${icon('calculator')}<span>推算到期日</span></button>
          </div>
        </div>

        <div class="full">
          <label class="label" for="dailyReminderTimes">当天重复提醒时段</label>
          <input class="input mono" type="text" id="dailyReminderTimes" placeholder="08:00,12:00,18:00">
          <p class="hint">仅对该订阅生效，优先级高于全局提醒时段；格式 HH:mm，多个用逗号分隔</p>
          <p class="hint text-danger" id="dailyReminderError" hidden></p>
        </div>

        <div class="full">
          <label class="label" for="notes">备注</label>
          <textarea class="textarea" id="notes" rows="3" maxlength="200"></textarea>
          <p class="hint" id="notesCounter">0/200</p>
        </div>

        <div>
          <label class="label" for="weNotifyUserIds">WeNotify 定向用户</label>
          <input class="input" type="text" id="weNotifyUserIds" placeholder="user1|user2">
          <p class="hint">留空则推给全局配置的用户</p>
        </div>
        <div>
          <label class="label" for="wechatBotKeys">企微机器人 Key</label>
          <input class="input" type="text" id="wechatBotKeys" placeholder="key1|key2">
          <p class="hint">留空则推给全部机器人</p>
        </div>

        <div class="full">
          <label class="label" for="emailAddresses">邮件收件人</label>
          <input class="input" type="text" id="emailAddresses" placeholder="a@b.com,c@d.com">
          <p class="hint">留空则推给全局配置的收件人</p>
        </div>

        <div class="full">
          <div class="check-row">
            <label class="check"><input type="checkbox" id="autoRenew" checked><span>到期自动续期</span></label>
            <label class="check"><input type="checkbox" id="isActive" checked><span>启用</span></label>
          </div>
        </div>
      </div>

      <div class="form-actions">
        <button type="button" class="btn" data-close="subscriptionModal">取消</button>
        <button type="submit" class="btn btn-primary" id="saveBtn">${icon('save')}<span>保存订阅</span></button>
      </div>
    </form>
  </div>
</div>`;
}

export function renderAdminPage(timezone: string): string {
  return renderAdminPageWithCurrency(timezone, {
    base: 'CNY',
    rates: {},
    budget: 0,
  });
}

export interface CurrencyContext {
  base: string;
  rates: Record<string, number>;
  budget: number;
}

/** 服务端注入汇率上下文：前端统计归一化与表单货币下拉共用同一份数据 */
export function renderAdminPageWithCurrency(timezone: string, currency: CurrencyContext): string {
  return `<!DOCTYPE html>
<html lang="zh-CN">
<head>
  <meta charset="UTF-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0, viewport-fit=cover">
  <meta name="theme-color" content="#0b0e13">
  <title>订阅管理系统</title>
  <link rel="stylesheet" href="/assets/app.css?v=${APP_CSS_HASH}">
</head>
<body>
${ICON_SPRITE}
${renderNav('admin')}

<main class="page">
  <div class="page-head">
    <div>
      <h1 class="page-title">订阅列表</h1>
      <p class="page-sub">剩余天数按配置时区（<span id="tzLabel"></span>）计算，点击卡片可直接编辑</p>
    </div>
  </div>

  <section class="stats">
    <div class="stat">
      <p class="stat-label">总订阅数</p>
      <p class="stat-value" id="totalCount">-</p>
      <div class="bar"><div class="bar-fill" id="barTotal" style="background:#4f7cff"></div></div>
    </div>
    <div class="stat">
      <p class="stat-label">使用中</p>
      <p class="stat-value" id="activeCount">-</p>
      <div class="bar"><div class="bar-fill" id="barActive" style="background:#22c55e"></div></div>
    </div>
    <div class="stat">
      <p class="stat-label">即将到期（7 天）</p>
      <p class="stat-value" id="expiringCount">-</p>
      <div class="bar"><div class="bar-fill" id="barExpiring" style="background:#f59e0b"></div></div>
    </div>
    <div class="stat">
      <p class="stat-label">本月预估支出</p>
      <p class="stat-value" id="monthlyExpense">-</p>
      <div class="bar"><div class="bar-fill" id="barBudget" style="background:#22c55e"></div></div>
      <p class="stat-hint" id="yearlyHint"></p>
      <p class="stat-hint" id="rateHint"></p>
    </div>
  </section>

  <div class="toolbar">
    <div class="search-wrap">
      ${icon('search')}
      <input class="input" type="search" id="searchInput" placeholder="搜索名称 / 类型 / 国家 / 备注" aria-label="搜索订阅">
    </div>
    <div class="toolbar-sorts">
      <select class="select toolbar-select" id="sortSelect" aria-label="排序方式">
        <option value="expiryDate">按到期时间</option>
        <option value="name">按名称</option>
        <option value="price">按价格</option>
        <option value="daysRemaining">按剩余天数</option>
      </select>
      <button type="button" class="icon-btn" id="sortDirBtn" title="切换升序/降序" aria-label="切换排序方向">${icon('arrow-down')}</button>
      <select class="select toolbar-select" id="filterSelect" aria-label="筛选状态">
        <option value="all">全部</option>
        <option value="active">使用中</option>
        <option value="expiring">即将到期</option>
        <option value="expired">已过期</option>
        <option value="inactive">已停用</option>
      </select>
    </div>
    <div class="toolbar-actions">
      <button type="button" class="btn" id="exportCsvBtn" title="导出 CSV">${icon('download')}<span>导出</span></button>
      <label class="btn" title="导入 CSV">${icon('upload')}<span>导入</span>
        <input id="importCsvInput" type="file" accept=".csv,text/csv" hidden>
      </label>
      <button type="button" class="btn" id="backupBtn" title="下载完整备份（订阅+配置）">${icon('save')}<span>备份</span></button>
      <label class="btn" title="从完整备份恢复">${icon('refresh')}<span>恢复</span>
        <input id="importBackupInput" type="file" accept=".json,application/json" hidden>
      </label>
      <button type="button" class="btn btn-primary" id="addBtn">${icon('plus')}<span>添加订阅</span></button>
    </div>
  </div>

  <div class="cards" id="cards">
    <div class="empty">加载中…</div>
  </div>
</main>

${renderSubscriptionModal()}
${renderFailureLogsModal()}
${renderToastHost()}

<script>
${ICON_JS}
${TOAST_JS}
${CLOCK_JS}
${MODAL_JS}
${FAILURE_LOGS_JS}

var TIMEZONE = ${JSON.stringify(timezone || 'UTC')};
var CURRENCY = ${JSON.stringify(currency)};
var subscriptions = [];
var searchQuery = '';
var sortKey = 'expiryDate';
var sortDir = 'asc';
var filterKey = 'all';
var openMenuId = null;

function esc(value) {
  return String(value === null || value === undefined ? '' : value)
    .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;').replace(/'/g, '&#39;');
}

function formatDate(iso) {
  if (!iso) return '-';
  try {
    return new Date(iso).toLocaleDateString('zh-CN', {
      timeZone: TIMEZONE, year: 'numeric', month: '2-digit', day: '2-digit'
    });
  } catch (e) {
    return String(iso).slice(0, 10);
  }
}

function maskPhone(phone) {
  var digits = String(phone || '').replace(/\\s+/g, '');
  if (!digits) return '';
  if (digits.length < 7) return digits;
  return digits.slice(0, 3) + '****' + digits.slice(-4);
}

function logoStyle(name) {
  var hash = 0;
  var text = String(name || '?');
  for (var i = 0; i < text.length; i++) hash = (hash * 31 + text.charCodeAt(i)) % 360;
  var a = hash;
  var b = (hash + 42) % 360;
  return 'background:linear-gradient(135deg,hsl(' + a + ',68%,54%),hsl(' + b + ',70%,42%))';
}

function statusOf(sub) {
  var d = sub.daysRemaining;
  if (sub.isActive === false) return { cls: 'badge-gray', text: '已停用' };
  if (typeof d === 'number' && d < 0) return { cls: 'badge-red', text: '已过期' };
  if (typeof d === 'number' && d <= (sub.reminderDays === undefined ? 7 : sub.reminderDays)) {
    return { cls: 'badge-amber', text: '即将到期' };
  }
  return { cls: 'badge-green', text: '使用中' };
}

function unitLabel(unit) {
  return unit === 'year' ? '年' : unit === 'day' ? '天' : '月';
}

function renderCard(sub) {
  var status = statusOf(sub);
  var d = sub.daysRemaining;
  var daysClass = '';
  var daysNum = '-';
  var daysUnit = '天';
  if (typeof d === 'number') {
    if (d < 0) { daysClass = ' is-danger'; daysNum = String(Math.abs(d)); daysUnit = '天前'; }
    else { daysNum = String(d); daysClass = d <= 3 ? ' is-warn' : ''; }
  }
  var period = (sub.periodValue || 1) + unitLabel(sub.periodUnit);
  var typeText = sub.customType || '其他';
  var countryText = sub.country || '—';
  var phone = maskPhone(sub.phone);
  var meta1 = '<div class="sub-meta">' + ic('globe') + '<span>' + esc(typeText) + ' · ' + esc(countryText) + '</span></div>';
  var meta2 = '<div class="sub-meta">' + ic('clock') + '<span>' + esc(period) + ' · 到期 ' + esc(formatDate(sub.expiryDate)) + (sub.cancelByDate ? ' · 取消截止 ' + esc(formatDate(sub.cancelByDate)) : '') + '</span></div>';
  var meta3 = phone ? '<div class="sub-meta mono">' + ic('phone') + '<span>' + esc(phone) + '</span></div>' : '';
  var typeBadge = sub.customType ? '<span class="badge badge-blue">' + esc(sub.customType) + '</span>' : '';

  var menu = '';
  if (openMenuId === sub.id) {
    menu = '<div class="menu">' +
      '<button type="button" class="menu-item" data-action="toggle" data-id="' + esc(sub.id) + '">' +
        ic(sub.isActive === false ? 'toggle-off' : 'toggle-on') + '<span>' + (sub.isActive === false ? '启用' : '停用') + '</span></button>' +
      '<button type="button" class="menu-item danger" data-action="delete" data-id="' + esc(sub.id) + '">' +
        ic('trash') + '<span>删除</span></button>' +
    '</div>';
  }

  return '<article class="sub-card' + (sub.isActive === false ? ' is-inactive' : '') + '" data-id="' + esc(sub.id) + '">' +
    '<div class="sub-main">' +
      '<div class="logo" style="' + logoStyle(sub.name) + '">' + esc(String(sub.name || '?').slice(0, 1).toUpperCase()) + '</div>' +
      '<div class="sub-info">' +
        '<div class="sub-title"><h3 class="sub-name">' + esc(sub.name) + '</h3>' + typeBadge + '</div>' +
        meta1 + meta2 + meta3 +
      '</div>' +
    '</div>' +
    '<div class="sub-right">' +
      '<div class="days' + daysClass + '"><span class="days-num">' + daysNum + '</span><span class="days-unit">' + daysUnit + '</span></div>' +
      '<span class="badge ' + status.cls + '">' + status.text + '</span>' +
      '<button type="button" class="test-notify-btn" data-action="test" data-id="' + esc(sub.id) + '" title="发送一条真实提醒到所有已启用渠道" aria-label="测试通知">' +
        ic('bell') + '<span>测试通知</span>' +
      '</button>' +
    '</div>' +
    '<button type="button" class="more' + (openMenuId === sub.id ? ' is-open' : '') + '" data-action="menu" data-id="' + esc(sub.id) + '" aria-label="更多操作">' + ic('more') + '</button>' +
    menu +
  '</article>';
}

function visibleList() {
  var list = subscriptions.slice();
  if (searchQuery) {
    var q = searchQuery;
    list = list.filter(function (s) {
      var text = ((s.name || '') + ' ' + (s.customType || '') + ' ' + (s.country || '') + ' ' + (s.notes || '')).toLowerCase();
      return text.indexOf(q) !== -1;
    });
  }
  if (filterKey !== 'all') {
    list = list.filter(function (s) {
      var d = s.daysRemaining;
      if (filterKey === 'active') return s.isActive !== false && !(typeof d === 'number' && d < 0);
      if (filterKey === 'expiring') return s.isActive !== false && typeof d === 'number' && d >= 0 && d <= (s.reminderDays === undefined ? 7 : s.reminderDays);
      if (filterKey === 'expired') return typeof d === 'number' && d < 0;
      if (filterKey === 'inactive') return s.isActive === false;
      return true;
    });
  }
  var dir = sortDir === 'desc' ? -1 : 1;
  list.sort(function (a, b) {
    if (sortKey === 'name') return dir * String(a.name || '').localeCompare(String(b.name || ''));
    if (sortKey === 'price') {
      var pa = a.price === undefined ? Number.POSITIVE_INFINITY : Number(a.price);
      var pb = b.price === undefined ? Number.POSITIVE_INFINITY : Number(b.price);
      return dir * (pa - pb);
    }
    if (sortKey === 'daysRemaining') {
      var da = typeof a.daysRemaining === 'number' ? a.daysRemaining : 99999;
      var db = typeof b.daysRemaining === 'number' ? b.daysRemaining : 99999;
      return dir * (da - db);
    }
    return dir * (new Date(a.expiryDate) - new Date(b.expiryDate));
  });
  return list;
}

function renderCards() {
  var host = document.getElementById('cards');
  var list = visibleList();
  if (subscriptions.length === 0) {
    host.innerHTML = '<div class="empty">还没有订阅，点击右上角「添加订阅」开始</div>';
    return;
  }
  if (list.length === 0) {
    host.innerHTML = '<div class="empty">没有符合当前筛选条件的订阅</div>';
    return;
  }
  host.innerHTML = list.map(renderCard).join('');
}

function updateStats() {
  var total = subscriptions.length;
  var active = subscriptions.filter(function (s) { return s.isActive !== false; }).length;
  var expiring = subscriptions.filter(function (s) {
    return s.isActive !== false && typeof s.daysRemaining === 'number' && s.daysRemaining >= 0 && s.daysRemaining <= 7;
  }).length;
  var monthly = 0;
  var unknownRates = 0;
  subscriptions.forEach(function (s) {
    if (s.isActive === false) return;
    if (s.price === undefined || isNaN(Number(s.price))) return;
    var price = Number(s.price);
    var value = s.periodValue || 1;
    var unit = s.periodUnit || 'month';
    var perMonth;
    if (unit === 'month') perMonth = price / Math.max(1, value);
    else if (unit === 'year') perMonth = price / Math.max(1, value * 12);
    else perMonth = price * (30 / Math.max(1, value));
    // 按手动汇率归一化到基础货币；缺汇率的币种跳过并计数提示
    var cur = (s.currency || CURRENCY.base || 'CNY').toUpperCase();
    var normalized;
    if (cur === (CURRENCY.base || 'CNY').toUpperCase()) normalized = perMonth;
    else if (CURRENCY.rates && CURRENCY.rates[cur]) normalized = perMonth * CURRENCY.rates[cur];
    else { unknownRates++; return; }
    monthly += normalized;
  });

  var symbol = (CURRENCY.base || 'CNY') === 'CNY' ? '¥' : (CURRENCY.base || '') + ' ';
  document.getElementById('totalCount').textContent = String(total);
  document.getElementById('activeCount').textContent = String(active);
  document.getElementById('expiringCount').textContent = String(expiring);
  document.getElementById('monthlyExpense').textContent = symbol + monthly.toFixed(2);
  var budget = Number(CURRENCY.budget) || 0;
  if (budget > 0) {
    var pct = Math.round((monthly / budget) * 100);
    document.getElementById('yearlyHint').textContent = '预算 ' + symbol + budget.toFixed(0) + ' · 已用 ' + pct + '%';
    var bar = document.getElementById('barBudget');
    if (bar) {
      bar.style.width = Math.min(100, pct) + '%';
      bar.style.background = pct > 100 ? '#ef4444' : pct > 80 ? '#f59e0b' : '#22c55e';
    }
  } else {
    document.getElementById('yearlyHint').textContent = '约 ' + symbol + (monthly * 12).toFixed(0) + ' / 年';
  }
  if (unknownRates > 0) {
    var hint = document.getElementById('rateHint');
    if (hint) hint.textContent = unknownRates + ' 条订阅的币种缺少汇率，未计入统计';
  }

  document.getElementById('barTotal').style.width = Math.min(100, Math.round((total / 50) * 100)) + '%';
  document.getElementById('barActive').style.width = (total ? Math.round((active / total) * 100) : 0) + '%';
  document.getElementById('barExpiring').style.width = (total ? Math.round((expiring / total) * 100) : 0) + '%';
}

async function loadSubscriptions() {
  try {
    var res = await fetch('/api/subscriptions', { credentials: 'include' });
    if (res.status === 401) { window.location.href = '/'; return; }
    subscriptions = await res.json();
    if (!Array.isArray(subscriptions)) subscriptions = [];
    renderCards();
    updateStats();
  } catch (e) {
    document.getElementById('cards').innerHTML = '<div class="empty text-danger">加载失败，请刷新重试</div>';
  }
}

/* ---------- 弹窗 ---------- */
function fillCurrencySelect(selected) {
  var select = document.getElementById('currency');
  if (!select) return;
  var codes = [(CURRENCY.base || 'CNY')].concat(Object.keys(CURRENCY.rates || {}));
  var seen = {};
  var options = '';
  for (var i = 0; i < codes.length; i++) {
    var code = String(codes[i]).toUpperCase();
    if (seen[code]) continue;
    seen[code] = true;
    options += '<option value="' + code + '">' + code + '</option>';
  }
  select.innerHTML = options;
  var want = String(selected || CURRENCY.base || 'CNY').toUpperCase();
  if (!seen[want]) {
    select.insertAdjacentHTML('beforeend', '<option value="' + want + '">' + want + '</option>');
  }
  select.value = want;
}

function openModal(id) {
  var form = document.getElementById('subscriptionForm');
  form.reset();
  document.getElementById('subscriptionId').value = '';
  document.getElementById('modalTitle').textContent = '添加订阅';
  document.getElementById('isActive').checked = true;
  document.getElementById('autoRenew').checked = true;
  document.getElementById('periodValue').value = '1';
  document.getElementById('periodUnit').value = 'month';
  document.getElementById('reminderDays').value = '7';
  document.getElementById('useLunar').checked = false;
  document.getElementById('showLunar').checked = true;
  document.getElementById('price').value = '';
  document.getElementById('dailyReminderTimes').value = '';
  document.getElementById('dailyReminderError').hidden = true;
  document.getElementById('notes').value = '';
  document.getElementById('notesCounter').textContent = '0/200';
  document.getElementById('weNotifyUserIds').value = '';
  document.getElementById('wechatBotKeys').value = '';
  document.getElementById('emailAddresses').value = '';
  document.getElementById('country').value = '';
  document.getElementById('phone').value = '';

  var today = new Date();
  // 新建表单的默认到期日：一个月后的同一天；目标月没有该日期时取月末（1-31 → 2-28），不溢出到 3 月
  var nextMonth = new Date(today.getFullYear(), today.getMonth() + 1, 1);
  var lastDay = new Date(nextMonth.getFullYear(), nextMonth.getMonth() + 1, 0).getDate();
  var next = new Date(nextMonth.getFullYear(), nextMonth.getMonth(), Math.min(today.getDate(), lastDay));
  document.getElementById('startDate').value = toDateInput(today);
  document.getElementById('expiryDate').value = toDateInput(next);
  document.getElementById('cancelByDate').value = '';
  fillCurrencySelect((CURRENCY.base || 'CNY'));

  var sub = id ? subscriptions.find(function (s) { return s.id === id; }) : null;
  if (sub) {
    document.getElementById('modalTitle').textContent = '编辑订阅';
    document.getElementById('subscriptionId').value = sub.id;
    document.getElementById('name').value = sub.name || '';
    document.getElementById('customType').value = sub.customType || '';
    document.getElementById('country').value = sub.country || '';
    document.getElementById('phone').value = sub.phone || '';
    document.getElementById('startDate').value = sub.startDate ? String(sub.startDate).slice(0, 10) : '';
    document.getElementById('expiryDate').value = sub.expiryDate ? String(sub.expiryDate).slice(0, 10) : '';
    document.getElementById('cancelByDate').value = sub.cancelByDate ? String(sub.cancelByDate).slice(0, 10) : '';
    fillCurrencySelect(sub.currency);
    document.getElementById('periodValue').value = sub.periodValue || 1;
    document.getElementById('periodUnit').value = sub.periodUnit || 'month';
    document.getElementById('price').value = sub.price === undefined ? '' : String(sub.price);
    document.getElementById('reminderDays').value = sub.reminderDays === undefined ? 7 : sub.reminderDays;
    document.getElementById('dailyReminderTimes').value = (sub.dailyReminderTimes || []).join(',');
    document.getElementById('notes').value = sub.notes || '';
    document.getElementById('useLunar').checked = !!sub.useLunar;
    document.getElementById('isActive').checked = sub.isActive !== false;
    document.getElementById('autoRenew').checked = sub.autoRenew !== false;
    document.getElementById('weNotifyUserIds').value = sub.weNotifyUserIds || '';
    document.getElementById('wechatBotKeys').value = sub.wechatBotKeys || '';
    document.getElementById('emailAddresses').value = sub.emailAddresses || '';
    updateNotesCounter();
  }

  document.getElementById('subscriptionModal').hidden = false;
  updateLunarLabels();
}

function zonedParts(date) {
  var parts = {};
  new Intl.DateTimeFormat('en-CA', {
    timeZone: TIMEZONE, hourCycle: 'h23',
    year: 'numeric', month: '2-digit', day: '2-digit'
  }).formatToParts(date).forEach(function (part) { parts[part.type] = part.value; });
  return parts;
}

function toDateInput(date) {
  // 默认日期按配置时区取，浏览器在别处时不会给出"昨天/明天"
  var parts = zonedParts(date);
  return parts.year + '-' + parts.month + '-' + parts.day;
}

/**
 * date input 的 YYYY-MM-DD 必须按配置时区解释成绝对时刻。
 * 直接拼 T00:00:00Z 是 UTC 零点：对 UTC-5 的用户，按配置时区看是前一天，
 * 列表与提醒都会差一天。这里用两次偏移迭代求"配置时区当天零点"的 UTC 时刻，
 * 与服务端 utils/timezone.ts 的 zonedToUtc 同一口径。
 */
function dateInputToIso(dateStr) {
  if (!dateStr) return '';
  var match = /^(\\d{4})-(\\d{2})-(\\d{2})$/.exec(String(dateStr));
  if (!match) return new Date(dateStr).toISOString();
  var guess = Date.UTC(+match[1], +match[2] - 1, +match[3]);
  try {
    var fmt = new Intl.DateTimeFormat('en-CA', {
      timeZone: TIMEZONE, hourCycle: 'h23',
      year: 'numeric', month: '2-digit', day: '2-digit',
      hour: '2-digit', minute: '2-digit', second: '2-digit'
    });
    function offsetAt(ms) {
      var parts = {};
      fmt.formatToParts(new Date(ms)).forEach(function (part) { parts[part.type] = part.value; });
      return Date.UTC(+parts.year, +parts.month - 1, +parts.day,
        +parts.hour % 24, +parts.minute, +parts.second) - Math.floor(ms / 1000) * 1000;
    }
    var utc = guess - offsetAt(guess);
    utc = guess - offsetAt(utc);
    return new Date(utc).toISOString();
  } catch (e) {
    // 时区配置非法时退回旧行为，不让整个表单不可用
    return new Date(guess).toISOString();
  }
}

/* ---------- 农历标签（服务端换算，前端不再内联农历表） ---------- */
async function fetchLunarLabel(dateStr) {
  if (!dateStr) return '';
  try {
    var res = await fetch('/api/lunar?date=' + encodeURIComponent(dateStr), { credentials: 'include' });
    if (!res.ok) return '';
    var data = await res.json();
    return data && data.fullStr ? '农历 ' + data.fullStr : '';
  } catch (e) {
    return '';
  }
}

async function updateLunarLabels() {
  var show = document.getElementById('showLunar').checked;
  var startEl = document.getElementById('startDateLunar');
  var expiryEl = document.getElementById('expiryDateLunar');
  if (!show) { startEl.textContent = ''; expiryEl.textContent = ''; return; }
  var start = document.getElementById('startDate').value;
  var expiry = document.getElementById('expiryDate').value;
  var labels = await Promise.all([fetchLunarLabel(start), fetchLunarLabel(expiry)]);
  startEl.textContent = labels[0];
  expiryEl.textContent = labels[1];
}

/* ---------- 推算到期日（农历换算交给服务端） ---------- */
async function calculateExpiryDate() {
  var start = document.getElementById('startDate').value;
  var value = parseInt(document.getElementById('periodValue').value, 10);
  if (!start || !value) return;
  try {
    var res = await fetch('/api/calc-expiry', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      credentials: 'include',
      body: JSON.stringify({
        startDate: start,
        periodValue: value,
        periodUnit: document.getElementById('periodUnit').value,
        useLunar: document.getElementById('useLunar').checked
      })
    });
    var data = await res.json();
    if (data && data.expiryDate) {
      document.getElementById('expiryDate').value = data.expiryDate;
      updateLunarLabels();
    } else if (data && data.message) {
      showToast(data.message, 'error');
    }
  } catch (e) {
    showToast('推算失败', 'error');
  }
}

/* ---------- 提醒时段校验 ---------- */
function normalizeTimeStr(value) {
  if (!value) return '';
  var v = value.replace(/[\\uFF01-\\uFF5E]/g, function (ch) { return String.fromCharCode(ch.charCodeAt(0) - 0xFEE0); });
  v = v.replace(/\\s+/g, '').replace(/[，、；;]/g, ',').replace(/[：\\.]/g, ':');
  v = v.replace(/[^0-9:,]/g, '').replace(/,+/g, ',').replace(/^,+|,+$/g, '');
  return v;
}

function validateDailyTimes(showError) {
  var input = document.getElementById('dailyReminderTimes');
  var err = document.getElementById('dailyReminderError');
  var normalized = normalizeTimeStr((input.value || '').trim());
  if (!normalized) { input.classList.remove('is-invalid'); err.hidden = true; return true; }
  var parts = normalized.split(',');
  for (var i = 0; i < parts.length; i++) {
    var p = parts[i];
    if (!p) continue;
    var segs = p.split(':');
    var ok = segs.length === 2 && segs[1].length === 2;
    if (ok) {
      var h = parseInt(segs[0], 10);
      var m = parseInt(segs[1], 10);
      ok = !isNaN(h) && !isNaN(m) && h >= 0 && h <= 23 && m >= 0 && m <= 59;
    }
    if (!ok) {
      if (showError) { input.classList.add('is-invalid'); err.textContent = '格式错误：「' + p + '」应为 HH:mm'; err.hidden = false; }
      return false;
    }
  }
  input.classList.remove('is-invalid');
  err.hidden = true;
  return true;
}

/* ---------- 增删改 ---------- */
async function submitForm(event) {
  event.preventDefault();
  if (!validateDailyTimes(true)) { showToast('提醒时段格式错误', 'error'); return; }
  var id = document.getElementById('subscriptionId').value;
  var times = normalizeTimeStr(document.getElementById('dailyReminderTimes').value.trim());
  var startDate = document.getElementById('startDate').value;
  var expiryDate = document.getElementById('expiryDate').value;
  var cancelByDate = document.getElementById('cancelByDate').value;
  var priceValue = document.getElementById('price').value;

  var payload = {
    name: document.getElementById('name').value.trim(),
    customType: document.getElementById('customType').value.trim(),
    country: document.getElementById('country').value.trim(),
    phone: document.getElementById('phone').value.trim(),
    notes: document.getElementById('notes').value,
    isActive: document.getElementById('isActive').checked,
    autoRenew: document.getElementById('autoRenew').checked,
    startDate: startDate ? dateInputToIso(startDate) : null,
    expiryDate: expiryDate ? dateInputToIso(expiryDate) : '',
    cancelByDate: cancelByDate ? dateInputToIso(cancelByDate) : null,
    periodValue: parseInt(document.getElementById('periodValue').value, 10),
    periodUnit: document.getElementById('periodUnit').value,
    reminderDays: parseInt(document.getElementById('reminderDays').value, 10),
    dailyReminderTimes: times ? times.split(',').filter(function (s) { return s.length > 0; }) : [],
    weNotifyUserIds: document.getElementById('weNotifyUserIds').value.trim(),
    wechatBotKeys: document.getElementById('wechatBotKeys').value.trim(),
    emailAddresses: document.getElementById('emailAddresses').value.trim(),
    useLunar: document.getElementById('useLunar').checked,
    currency: document.getElementById('currency').value || undefined,
    price: priceValue ? parseFloat(priceValue) : undefined
  };

  var btn = document.getElementById('saveBtn');
  btn.disabled = true;
  try {
    var res = await fetch(id ? '/api/subscriptions/' + id : '/api/subscriptions', {
      method: id ? 'PUT' : 'POST',
      headers: { 'Content-Type': 'application/json' },
      credentials: 'include',
      body: JSON.stringify(payload)
    });
    var result = await res.json();
    if (result.success) {
      showToast('已保存', 'success');
      document.getElementById('subscriptionModal').hidden = true;
      loadSubscriptions();
    } else {
      showToast(result.message || '保存失败', 'error');
    }
  } catch (e) {
    showToast('保存失败', 'error');
  } finally {
    btn.disabled = false;
  }
}

async function deleteSubscription(id) {
  var sub = subscriptions.find(function (s) { return s.id === id; });
  if (!confirm('确定删除「' + (sub ? sub.name : id) + '」？')) return;
  try {
    var res = await fetch('/api/subscriptions/' + id, { method: 'DELETE', credentials: 'include' });
    var result = await res.json();
    if (result.success) { showToast('已删除', 'success'); loadSubscriptions(); }
    else showToast(result.message || '删除失败', 'error');
  } catch (e) {
    showToast('删除失败', 'error');
  }
}

async function toggleStatus(id) {
  var sub = subscriptions.find(function (s) { return s.id === id; });
  if (!sub) return;
  try {
    var res = await fetch('/api/subscriptions/' + id + '/toggle-status', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      credentials: 'include',
      body: JSON.stringify({ isActive: sub.isActive === false })
    });
    var result = await res.json();
    if (result.success) { showToast('状态已更新', 'success'); loadSubscriptions(); }
    else showToast(result.message || '更新失败', 'error');
  } catch (e) {
    showToast('更新失败', 'error');
  }
}

async function testNotify(id) {
  showToast('正在发送测试通知…', 'info');
  try {
    var res = await fetch('/api/subscriptions/' + id + '/test-notify', { method: 'POST', credentials: 'include' });
    var result = await res.json();
    showToast(result.message || (result.success ? '测试通知已发送' : '发送失败'), result.success ? 'success' : 'error');
  } catch (e) {
    showToast('测试失败，请检查网络后重试', 'error');
  }
}

/* ---------- CSV ---------- */
function toCSVRow(values) {
  return values.map(function (value) {
    var s = value === undefined || value === null ? '' : String(value);
    return /[",'\\n]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s;
  }).join(',');
}

function exportCSV() {
  var header = ['name', 'customType', 'country', 'phone', 'startDate', 'expiryDate', 'cancelByDate', 'periodValue', 'periodUnit', 'price', 'currency', 'reminderDays', 'notes', 'isActive', 'autoRenew', 'useLunar'];
  var rows = [toCSVRow(header)];
  subscriptions.forEach(function (s) {
    rows.push(toCSVRow([
      s.name || '', s.customType || '', s.country || '', s.phone || '',
      s.startDate ? String(s.startDate).slice(0, 10) : '',
      s.expiryDate ? String(s.expiryDate).slice(0, 10) : '',
      s.cancelByDate ? String(s.cancelByDate).slice(0, 10) : '',
      s.periodValue === undefined ? '' : s.periodValue, s.periodUnit || '',
      s.price === undefined ? '' : s.price,
      s.currency || '',
      s.reminderDays === undefined ? '' : s.reminderDays,
      s.notes || '', s.isActive ? 'true' : 'false', s.autoRenew ? 'true' : 'false', s.useLunar ? 'true' : 'false'
    ]));
  });
  var blob = new Blob([rows.join('\\r\\n')], { type: 'text/csv;charset=utf-8;' });
  var url = URL.createObjectURL(blob);
  var a = document.createElement('a');
  a.href = url;
  a.download = 'subscriptions.csv';
  document.body.appendChild(a);
  a.click();
  a.remove();
  URL.revokeObjectURL(url);
  showToast('已导出 CSV', 'success');
}

function parseCSV(text) {
  var rows = [];
  var row = [];
  var field = '';
  var inQuotes = false;
  for (var i = 0; i < text.length; i++) {
    var ch = text[i];
    if (inQuotes) {
      if (ch === '"') {
        if (text[i + 1] === '"') { field += '"'; i++; }
        else inQuotes = false;
      } else field += ch;
    } else if (ch === '"') inQuotes = true;
    else if (ch === ',') { row.push(field); field = ''; }
    else if (ch === '\\n' || ch === '\\r') {
      if (ch === '\\r' && text[i + 1] === '\\n') i++;
      row.push(field); field = '';
      rows.push(row); row = [];
    } else field += ch;
  }
  if (field.length > 0 || row.length > 0) { row.push(field); rows.push(row); }
  return rows.filter(function (r) { return r.some(function (c) { return String(c).trim().length > 0; }); });
}

async function importCSVFile(file) {
  try {
    var rows = parseCSV(await file.text());
    if (rows.length < 2) { showToast('CSV 内容为空', 'error'); return; }
    var header = rows[0].map(function (h) { return h.trim().toLowerCase(); });
    var col = function (name) { return header.indexOf(name.toLowerCase()); };
    if (col('name') < 0 || col('expiryDate') < 0) { showToast('缺少必填列 name 或 expiryDate', 'error'); return; }

    // CSV 里的日期多为 YYYY-MM-DD，按配置时区补齐成 ISO，与表单口径一致
    var toIso = function (value) {
      if (!value) return undefined;
      if (String(value).indexOf('T') > 0) return new Date(value).toISOString();
      return dateInputToIso(String(value));
    };

    var ok = 0, fail = 0;
    for (var r = 1; r < rows.length; r++) {
      var cells = rows[r];
      var get = function (name) {
        var index = col(name);
        if (index < 0 || index >= cells.length) return undefined;
        var value = String(cells[index]).trim();
        return value.length ? value : undefined;
      };
      var name = get('name');
      var expiryDate = get('expiryDate');
      if (!name || !expiryDate) { fail++; continue; }
      var payload = {
        name: name,
        customType: get('customType'),
        country: get('country'),
        phone: get('phone'),
        startDate: toIso(get('startDate')),
        expiryDate: toIso(expiryDate),
        cancelByDate: toIso(get('cancelByDate')) || null,
        periodValue: get('periodValue') ? parseInt(get('periodValue'), 10) : undefined,
        periodUnit: get('periodUnit') || 'month',
        price: get('price') ? parseFloat(get('price')) : undefined,
        currency: (get('currency') || '').toUpperCase() || undefined,
        reminderDays: get('reminderDays') ? parseInt(get('reminderDays'), 10) : undefined,
        notes: get('notes'),
        isActive: get('isActive') ? get('isActive').toLowerCase() === 'true' : true,
        autoRenew: get('autoRenew') ? get('autoRenew').toLowerCase() === 'true' : true,
        useLunar: get('useLunar') ? get('useLunar').toLowerCase() === 'true' : false
      };
      try {
        var res = await fetch('/api/subscriptions', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          credentials: 'include',
          body: JSON.stringify(payload)
        });
        var result = await res.json();
        if (result.success) ok++; else fail++;
      } catch (e) { fail++; }
    }
    showToast('导入完成：成功 ' + ok + ' 条，失败 ' + fail + ' 条', fail === 0 ? 'success' : 'info');
    loadSubscriptions();
  } catch (e) {
    showToast('导入失败', 'error');
  }
}

async function downloadBackup() {
  try {
    var res = await fetch('/api/export', { credentials: 'include' });
    if (!res.ok) throw new Error('download failed');
    var blob = await res.blob();
    var url = URL.createObjectURL(blob);
    var a = document.createElement('a');
    a.href = url;
    var disposition = res.headers.get('Content-Disposition') || '';
    var name = /filename="([^"]+)"/.exec(disposition);
    a.download = name ? name[1] : 'subscriptions-backup.json';
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(function () { URL.revokeObjectURL(url); }, 1000);
    showToast('完整备份已下载', 'success');
  } catch (e) {
    showToast('备份失败', 'error');
  }
}

async function importBackupFile(file) {
  if (!window.confirm('恢复会覆盖当前所有订阅和部分配置，确定继续？')) return;
  try {
    var text = await file.text();
    var res = await fetch('/api/import', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      credentials: 'include',
      body: text
    });
    var result = await res.json();
    if (result.success) {
      showToast('已恢复 ' + result.count + ' 条订阅', 'success');
      loadSubscriptions();
    } else {
      showToast(result.message || '恢复失败', 'error');
    }
  } catch (e) {
    showToast('恢复失败', 'error');
  }
}

/* ---------- 事件绑定 ---------- */
function bindEvents() {
  document.getElementById('addBtn').addEventListener('click', function () { openModal(null); });
  document.getElementById('subscriptionForm').addEventListener('submit', submitForm);
  document.getElementById('calculateExpiryBtn').addEventListener('click', calculateExpiryDate);
  document.getElementById('showLunar').addEventListener('change', updateLunarLabels);
  ['startDate', 'expiryDate'].forEach(function (id) {
    document.getElementById(id).addEventListener('change', updateLunarLabels);
  });

  document.getElementById('searchInput').addEventListener('input', function (e) {
    searchQuery = e.target.value.trim().toLowerCase();
    renderCards();
  });
  document.getElementById('sortSelect').addEventListener('change', function (e) {
    sortKey = e.target.value;
    renderCards();
  });
  document.getElementById('sortDirBtn').addEventListener('click', function () {
    sortDir = sortDir === 'asc' ? 'desc' : 'asc';
    document.getElementById('sortDirBtn').innerHTML = ic(sortDir === 'asc' ? 'arrow-down' : 'arrow-up');
    renderCards();
  });
  document.getElementById('filterSelect').addEventListener('change', function (e) {
    filterKey = e.target.value;
    renderCards();
  });
  document.getElementById('exportCsvBtn').addEventListener('click', exportCSV);
  document.getElementById('importCsvInput').addEventListener('change', function (e) {
    var file = e.target.files && e.target.files[0];
    if (file) importCSVFile(file);
    e.target.value = '';
  });
  document.getElementById('backupBtn').addEventListener('click', downloadBackup);
  document.getElementById('importBackupInput').addEventListener('change', function (e) {
    var file = e.target.files && e.target.files[0];
    if (file) importBackupFile(file);
    e.target.value = '';
  });

  var timesEl = document.getElementById('dailyReminderTimes');
  timesEl.addEventListener('blur', function () {
    var fixed = normalizeTimeStr(timesEl.value);
    if (fixed) timesEl.value = fixed;
    validateDailyTimes(true);
  });
  timesEl.addEventListener('input', function () { validateDailyTimes(false); });

  var notesEl = document.getElementById('notes');
  notesEl.addEventListener('input', updateNotesCounter);

  /* 卡片交互：点卡片编辑，点更多按钮开菜单，菜单项各自执行 */
  var cards = document.getElementById('cards');
  cards.addEventListener('click', function (event) {
    var actionEl = event.target.closest('[data-action]');
    if (actionEl) {
      event.stopPropagation();
      var action = actionEl.getAttribute('data-action');
      var id = actionEl.getAttribute('data-id');
      if (action === 'menu') {
        openMenuId = openMenuId === id ? null : id;
        renderCards();
        return;
      }
      openMenuId = null;
      if (action === 'toggle') toggleStatus(id);
      else if (action === 'test') testNotify(id);
      else if (action === 'delete') deleteSubscription(id);
      renderCards();
      return;
    }
    var card = event.target.closest('.sub-card');
    if (card) { openMenuId = null; openModal(card.getAttribute('data-id')); }
  });

  document.addEventListener('click', function (event) {
    if (openMenuId && !event.target.closest('.sub-card')) {
      openMenuId = null;
      renderCards();
    }
  });

  bindModals();
  bindFailureLogs();
}

function updateNotesCounter() {
  var notes = document.getElementById('notes');
  var counter = document.getElementById('notesCounter');
  if (!notes || !counter) return;
  counter.textContent = (notes.value || '').length + '/200';
}

document.addEventListener('DOMContentLoaded', function () {
  document.getElementById('tzLabel').textContent = TIMEZONE;
  startClock(TIMEZONE);
  bindEvents();
  loadSubscriptions();
});
</script>
</body>
</html>`;
}
