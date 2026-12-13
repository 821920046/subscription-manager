/**
 * 订阅日历页
 *
 * 按配置时区展示月视图；数据源是已有的 /api/subscriptions（含服务端算好的剩余天数）。
 * 页面只做渲染，不做日期换算——口径与列表页保持一致。
 */

import { APP_CSS_HASH } from '../styles/generated';
import {
  ICON_SPRITE,
  ICON_JS,
  TOAST_JS,
  CLOCK_JS,
  icon,
  renderNav,
  renderToastHost,
} from './shared';

export function renderCalendarPage(
  timezone: string,
  calendarToken: string,
  baseCurrency = 'CNY'
): string {
  return `<!DOCTYPE html>
<html lang="zh-CN">
<head>
  <meta charset="UTF-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0, viewport-fit=cover">
  <meta name="theme-color" content="#0b0e13">
  <title>订阅日历 - 订阅管理系统</title>
  <link rel="stylesheet" href="/assets/app.css?v=${APP_CSS_HASH}">
</head>
<body>
${ICON_SPRITE}
${renderNav('calendar')}

<main class="page">
  <div class="page-head">
    <div>
      <h1 class="page-title">订阅日历</h1>
      <p class="page-sub">按到期日展示未来订阅；农历订阅自动换算为对应公历日</p>
    </div>
  </div>

  <section class="card cal-toolbar">
    <button type="button" class="icon-btn" id="calPrev" aria-label="上个月">${icon('arrow-up')}</button>
    <h2 id="calTitle" class="cal-title">加载中…</h2>
    <button type="button" class="icon-btn" id="calNext" aria-label="下个月">${icon('arrow-down')}</button>
    <a class="btn" id="icalLink" href="#" title="复制此地址到手机日历 App 订阅">${icon('download')}<span>订阅日历</span></a>
  </section>

  <section class="card">
    <div class="cal-grid" id="calGrid"></div>
  </section>

  <section class="card">
    <div class="card-head"><h2>本月到期明细</h2><p id="calMonthHint"></p></div>
    <div class="table-wrap">
      <table class="table">
        <thead><tr><th>日期</th><th>订阅</th><th>金额</th><th>状态</th></tr></thead>
        <tbody id="calListBody"><tr><td colspan="4" class="table-empty">加载中…</td></tr></tbody>
      </table>
    </div>
  </section>

  <section class="card">
    <div class="card-head"><h2>iCal 订阅地址</h2><p>复制到手机日历 App 的"订阅日历"功能，即可自动同步到期提醒</p></div>
    <div class="card-body">
      <input class="input mono" id="icalUrl" readonly>
      <p class="hint">此地址含私密 token，请勿公开分享；不再使用时可联系管理员轮换。</p>
    </div>
  </section>
</main>

${renderToastHost()}

<script>
${ICON_JS}
${TOAST_JS}
${CLOCK_JS}

var TIMEZONE = ${JSON.stringify(timezone || 'UTC')};
var CALENDAR_TOKEN = ${JSON.stringify(calendarToken)};
// 订阅没填币种时按基础货币显示（与管理页、iCal 同一规则）
var BASE_CURRENCY = ${JSON.stringify((baseCurrency || 'CNY').toUpperCase())};
var icalUrl = location.origin + '/api/calendar.ics?token=' + encodeURIComponent(CALENDAR_TOKEN);

function pad(n) { return n < 10 ? '0' + n : String(n); }

function monthKeyOf(sub) {
  var raw = sub.expiryDate || '';
  var m = /^(\\d{4})-(\\d{2})-(\\d{2})$/.exec(raw.slice(0, 10));
  if (!m) return null;
  return { year: +m[1], month: +m[2], day: +m[3] };
}

function advanceByPeriod(parts, sub, anchorDay) {
  var value = sub.periodValue && sub.periodValue > 0 ? sub.periodValue : 1;
  var unit = sub.periodUnit || 'month';
  // 农历订阅无法在浏览器精确换算，日历页只展示首个到期日；
  // 完整展开（含农历公历换算）由服务端 iCal 订阅源负责。
  var d;
  if (unit === 'day') {
    d = new Date(Date.UTC(parts.year, parts.month - 1, parts.day));
    d.setUTCDate(d.getUTCDate() + value);
  } else {
    // 与服务端 addPeriodClamped 一致：目标月没有该日期时钳到月末（1-31 + 1 月 = 2-28），
    // 不溢出到 3 月；anchorDay 让月末日期在连续推进时保持在月末。
    d = new Date(Date.UTC(parts.year, parts.month - 1, 1));
    if (unit === 'month') d.setUTCMonth(d.getUTCMonth() + value);
    else d.setUTCFullYear(d.getUTCFullYear() + value);
    var lastDay = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + 1, 0)).getUTCDate();
    d.setUTCDate(Math.min(anchorDay, lastDay));
  }
  return { year: d.getUTCFullYear(), month: d.getUTCMonth() + 1, day: d.getUTCDate() };
}

var viewYear = new Date().getUTCFullYear();
var viewMonth = new Date().getUTCMonth() + 1;
var allSubs = [];

function eventsForMonth(year, month) {
  var out = [];
  for (var i = 0; i < allSubs.length; i++) {
    var sub = allSubs[i];
    if (sub.isActive === false) continue;
    var parts = monthKeyOf(sub);
    if (!parts) continue;
    var guard = 0;
    var anchorDay = parts.day;
    // 从订阅到期日向前推进到视图月份（最多 600 次，防止异常数据死循环）
    while ((parts.year < year || (parts.year === year && parts.month < month)) && guard++ < 600) {
      parts = advanceByPeriod(parts, sub, anchorDay);
    }
    if (guard >= 600) continue;
    if (parts.year === year && parts.month === month) {
      out.push({ day: parts.day, sub: sub, lunar: !!sub.useLunar });
    }
  }
  out.sort(function (a, b) { return a.day - b.day; });
  return out;
}

function renderCalendar() {
  var title = document.getElementById('calTitle');
  var grid = document.getElementById('calGrid');
  var listBody = document.getElementById('calListBody');
  var hint = document.getElementById('calMonthHint');
  title.textContent = viewYear + ' 年 ' + viewMonth + ' 月';

  var daysInMonth = new Date(Date.UTC(viewYear, viewMonth, 0)).getUTCDate();
  var firstWeekday = new Date(Date.UTC(viewYear, viewMonth - 1, 1)).getUTCDay();
  var events = eventsForMonth(viewYear, viewMonth);
  var byDay = {};
  for (var i = 0; i < events.length; i++) {
    var d = events[i].day;
    if (!byDay[d]) byDay[d] = [];
    byDay[d].push(events[i]);
  }

  var html = '<div class="cal-weekday">' +
    ['日', '一', '二', '三', '四', '五', '六'].map(function (w) { return '<span>' + w + '</span>'; }).join('') +
    '</div><div class="cal-days">';
  for (var b = 0; b < firstWeekday; b++) html += '<div class="cal-day is-blank"></div>';
  for (var day = 1; day <= daysInMonth; day++) {
    var items = byDay[day] || [];
    html += '<div class="cal-day' + (items.length ? ' has-event' : '') + '">' +
      '<span class="cal-daynum">' + day + '</span>';
    for (var k = 0; k < items.length && k < 3; k++) {
      html += '<span class="cal-chip" title="' + String(items[k].sub.name).replace(/"/g, '&quot;') + '">' +
        String(items[k].sub.name).slice(0, 8) + '</span>';
    }
    if (items.length > 3) html += '<span class="cal-more">+' + (items.length - 3) + '</span>';
    html += '</div>';
  }
  html += '</div>';
  grid.innerHTML = html;

  if (events.length === 0) {
    listBody.innerHTML = '<tr><td colspan="4" class="table-empty">本月无到期订阅</td></tr>';
    hint.textContent = '';
    return;
  }
  hint.textContent = '共 ' + events.length + ' 条';
  // 用 DOM 文本赋值避免 XSS：逐格 textContent，不拼接用户数据进 innerHTML
  listBody.innerHTML = '';
  for (var n = 0; n < events.length; n++) {
    var ev = events[n];
    var tr = document.createElement('tr');
    var cells = [
      pad(viewMonth) + '-' + pad(ev.day),
      ev.sub.name + (ev.lunar ? '（农历）' : ''),
      typeof ev.sub.price === 'number'
        ? (function () {
            var code = ev.sub.currency || BASE_CURRENCY;
            return (code === 'CNY' ? '¥' : code + ' ') + ev.sub.price;
          })()
        : '-',
      ev.sub.autoRenew ? '自动续期' : '需手动续期',
    ];
    cells.forEach(function (text, idx) {
      var td = document.createElement('td');
      td.textContent = text;
      if (idx === 0 || idx === 2) td.className = 'mono';
      tr.appendChild(td);
    });
    listBody.appendChild(tr);
  }
}

async function loadCalendar() {
  try {
    var res = await fetch('/api/subscriptions', { credentials: 'include' });
    allSubs = await res.json();
    if (!Array.isArray(allSubs)) allSubs = [];
    renderCalendar();
  } catch (e) {
    document.getElementById('calGrid').innerHTML = '<div class="empty">加载失败</div>';
  }
}

document.getElementById('calPrev').addEventListener('click', function () {
  viewMonth--; if (viewMonth < 1) { viewMonth = 12; viewYear--; }
  renderCalendar();
});
document.getElementById('calNext').addEventListener('click', function () {
  viewMonth++; if (viewMonth > 12) { viewMonth = 1; viewYear++; }
  renderCalendar();
});
document.getElementById('icalUrl').value = icalUrl;
document.getElementById('icalLink').href = icalUrl;
startClock(TIMEZONE);
loadCalendar();
</script>
</body>
</html>`;
}
