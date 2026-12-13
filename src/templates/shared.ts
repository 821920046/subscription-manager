/**
 * 模板共享片段
 *
 * 三个页面（登录 / 订阅列表 / 系统配置）原本各自复制一份导航、toast、图标与样式，
 * 改一处要改三遍。这里把外壳收敛到一处：图标走内联 SVG sprite（不再依赖 FontAwesome CDN），
 * 样式走构建期预编译的静态 CSS（不再依赖 Tailwind 在线编译器）。
 */

export type IconName =
  | 'calendar'
  | 'cog'
  | 'list'
  | 'logout'
  | 'warning'
  | 'plus'
  | 'search'
  | 'edit'
  | 'toggle-on'
  | 'toggle-off'
  | 'bell'
  | 'trash'
  | 'x'
  | 'save'
  | 'check'
  | 'error'
  | 'info'
  | 'download'
  | 'upload'
  | 'more'
  | 'refresh'
  | 'external'
  | 'calculator'
  | 'lock'
  | 'user'
  | 'arrow-up'
  | 'arrow-down'
  | 'phone'
  | 'globe'
  | 'clock'
  | 'send';

/** 24x24 描边图标路径（Heroicons 风格），统一 stroke 渲染 */
const ICON_PATHS: Record<IconName, string> = {
  calendar:
    '<rect x="3" y="4.5" width="18" height="16" rx="3"/><path d="M8 3v3M16 3v3M3 9.5h18"/><path d="M8.5 14.5l2 2 4-4"/>',
  cog: '<circle cx="12" cy="12" r="3.2"/><path d="M19.4 15a1.7 1.7 0 0 0 .34 1.87l.06.06a2 2 0 1 1-2.83 2.83l-.06-.06a1.7 1.7 0 0 0-1.87-.34 1.7 1.7 0 0 0-1.03 1.56V21a2 2 0 1 1-4 0v-.08A1.7 1.7 0 0 0 8.9 19.3a1.7 1.7 0 0 0-1.87.34l-.06.06a2 2 0 1 1-2.83-2.83l.06-.06A1.7 1.7 0 0 0 4.7 15a1.7 1.7 0 0 0-1.56-1.03H3a2 2 0 1 1 0-4h.08A1.7 1.7 0 0 0 4.7 8.9a1.7 1.7 0 0 0-.34-1.87l-.06-.06a2 2 0 1 1 2.83-2.83l.06.06A1.7 1.7 0 0 0 9 4.7h.08A1.7 1.7 0 0 0 10.1 3.1V3a2 2 0 1 1 4 0v.08a1.7 1.7 0 0 0 1.03 1.56 1.7 1.7 0 0 0 1.87-.34l.06-.06a2 2 0 1 1 2.83 2.83l-.06.06A1.7 1.7 0 0 0 19.3 9v.08a1.7 1.7 0 0 0 1.6 1.03H21a2 2 0 1 1 0 4h-.08a1.7 1.7 0 0 0-1.52 1.03z"/>',
  list: '<path d="M8 6h13M8 12h13M8 18h13"/><circle cx="3.5" cy="6" r="1"/><circle cx="3.5" cy="12" r="1"/><circle cx="3.5" cy="18" r="1"/>',
  logout:
    '<path d="M15 17l5-5-5-5"/><path d="M20 12H9"/><path d="M12 3H6a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h6"/>',
  warning:
    '<path d="M12 4.5 21 20H3z"/><path d="M12 10v4.5"/><circle cx="12" cy="17.4" r=".9" fill="currentColor" stroke="none"/>',
  plus: '<path d="M12 5v14M5 12h14"/>',
  search: '<circle cx="11" cy="11" r="6.5"/><path d="M16 16l4.5 4.5"/>',
  edit: '<path d="M4 20h4l10-10a2.5 2.5 0 0 0-3.5-3.5L4.5 16.5z"/><path d="M14.5 6.5 17.5 9.5"/>',
  'toggle-on':
    '<rect x="2.5" y="7" width="19" height="10" rx="5" fill="currentColor" stroke="none" opacity=".28"/><rect x="2.5" y="7" width="19" height="10" rx="5"/><circle cx="16.5" cy="12" r="3" fill="currentColor" stroke="none"/>',
  'toggle-off':
    '<rect x="2.5" y="7" width="19" height="10" rx="5"/><circle cx="7.5" cy="12" r="3" fill="currentColor" stroke="none"/>',
  bell: '<path d="M18 15.5V11a6 6 0 1 0-12 0v4.5L4.5 18h15z"/><path d="M10 21h4"/>',
  trash:
    '<path d="M4 7h16"/><path d="M9 7V4.8A.8.8 0 0 1 9.8 4h4.4a.8.8 0 0 1 .8.8V7"/><path d="M6.5 7l.8 12a2 2 0 0 0 2 1.9h5.4a2 2 0 0 0 2-1.9l.8-12"/><path d="M10.5 11v6M13.5 11v6"/>',
  x: '<path d="M6 6l12 12M18 6 6 18"/>',
  save: '<path d="M5 4h11l3 3v13H5z"/><path d="M8 4v5h7V4"/><rect x="8" y="13" width="8" height="6" rx="1"/>',
  check: '<circle cx="12" cy="12" r="9"/><path d="M8 12.5l2.6 2.6L16 9.5"/>',
  error: '<circle cx="12" cy="12" r="9"/><path d="M9 9l6 6M15 9l-6 6"/>',
  info: '<circle cx="12" cy="12" r="9"/><path d="M12 11v5.5"/><circle cx="12" cy="8" r=".9" fill="currentColor" stroke="none"/>',
  download: '<path d="M12 4v11"/><path d="M8 11.5l4 4 4-4"/><path d="M5 19h14"/>',
  upload: '<path d="M12 20V9"/><path d="M8 12.5l4-4 4 4"/><path d="M5 5h14"/>',
  more: '<circle cx="5" cy="12" r="1.6" fill="currentColor" stroke="none"/><circle cx="12" cy="12" r="1.6" fill="currentColor" stroke="none"/><circle cx="19" cy="12" r="1.6" fill="currentColor" stroke="none"/>',
  refresh: '<path d="M20 12a8 8 0 1 1-2.5-5.8"/><path d="M20 4.5V10h-5.5"/>',
  external:
    '<path d="M14 4h6v6"/><path d="M20 4l-8.5 8.5"/><path d="M18 14v4a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h4"/>',
  calculator:
    '<rect x="5" y="3" width="14" height="18" rx="2.5"/><path d="M8.5 7.5h7"/><path d="M9 12h.01M12 12h.01M15 12h.01M9 16h.01M12 16h.01M15 16h.01"/>',
  lock: '<rect x="4.5" y="10" width="15" height="10" rx="2.5"/><path d="M8.5 10V7.5a3.5 3.5 0 1 1 7 0V10"/>',
  user: '<circle cx="12" cy="8.5" r="3.8"/><path d="M4.5 20a7.5 7.5 0 0 1 15 0"/>',
  'arrow-up': '<path d="M12 19V5"/><path d="M6 11l6-6 6 6"/>',
  'arrow-down': '<path d="M12 5v14"/><path d="M6 13l6 6 6-6"/>',
  phone:
    '<path d="M6.5 3.5h3l1.5 4-2 1.5a11 11 0 0 0 6 6l1.5-2 4 1.5v3a2 2 0 0 1-2.2 2A17 17 0 0 1 4.5 5.7a2 2 0 0 1 2-2.2z"/>',
  globe:
    '<circle cx="12" cy="12" r="8.5"/><path d="M3.5 12h17"/><path d="M12 3.5c2.4 2.4 3.6 5.3 3.6 8.5S14.4 18.1 12 20.5c-2.4-2.4-3.6-5.3-3.6-8.5S9.6 5.9 12 3.5z"/>',
  clock: '<circle cx="12" cy="12" r="8.5"/><path d="M12 7.5V12l3.2 2"/>',
  send: '<path d="M20.5 3.5 10 14"/><path d="M20.5 3.5 14 20.5l-3.6-6.1-6.4-3.6z"/>',
};

/** 图标 sprite：整页只输出一次，后续用 `<use href="#i-xxx">` 引用 */
export const ICON_SPRITE = `<svg xmlns="http://www.w3.org/2000/svg" style="display:none" aria-hidden="true">${(
  Object.keys(ICON_PATHS) as IconName[]
)
  .map(
    (name) =>
      `<symbol id="i-${name}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round">${ICON_PATHS[name]}</symbol>`
  )
  .join('')}</svg>`;

/** 服务端渲染用的图标标记 */
export function icon(name: IconName, cls = ''): string {
  return `<svg class="ic${cls ? ' ' + cls : ''}" aria-hidden="true"><use href="#i-${name}"></use></svg>`;
}

/** 浏览器端可用的同名图标函数（内联脚本里用） */
export const ICON_JS = `function ic(name, cls) { return '<svg class="ic' + (cls ? ' ' + cls : '') + '" aria-hidden="true"><use href="#i-' + name + '"></use></svg>'; }`;

export type NavActive = 'admin' | 'calendar' | 'config';

/** 顶部导航（三个页面共用） */
export function renderNav(active: NavActive): string {
  // 窄屏下文字会被隐藏，aria-label/title 保证图标按钮仍可识别与朗读
  const link = (href: string, name: IconName, label: string, isActive: boolean): string =>
    `<a class="nav-link${isActive ? ' is-active' : ''}" href="${href}" aria-label="${label}" title="${label}">${icon(name)}<span>${label}</span></a>`;

  return `<header class="nav">
  <div class="nav-inner">
    <a class="brand" href="/admin">${icon('calendar')}<span>订阅管理系统</span></a>
    <div class="nav-actions">
      <span class="nav-clock" id="systemTimeDisplay"></span>
      ${link('/admin', 'list', '订阅列表', active === 'admin')}
      ${link('/admin/calendar', 'calendar', '日历', active === 'calendar')}
      ${link('/admin/config', 'cog', '系统配置', active === 'config')}
      <button type="button" class="nav-link" id="openFailureLogs" aria-label="失败日志" title="失败日志">${icon('warning')}<span>失败日志</span></button>
      <form action="/api/logout" method="POST" class="inline-form">
        <button type="submit" class="nav-link nav-danger" aria-label="退出" title="退出">${icon('logout')}<span>退出</span></button>
      </form>
    </div>
  </div>
</header>`;
}

/** 失败日志弹窗（列表页与配置页共用） */
export function renderFailureLogsModal(): string {
  return `<div id="failureLogsModal" class="modal" hidden>
  <div class="modal-card modal-wide" role="dialog" aria-modal="true" aria-labelledby="failureLogsTitle">
    <div class="modal-head">
      <h2 id="failureLogsTitle">失败日志</h2>
      <div class="modal-head-actions">
        <button type="button" class="btn btn-ghost btn-sm" id="refreshFailureLogs">${icon('refresh')}<span>刷新</span></button>
        <button type="button" class="icon-btn" data-close="failureLogsModal" aria-label="关闭">${icon('x')}</button>
      </div>
    </div>
    <div class="table-wrap">
      <table class="table">
        <thead><tr><th>时间</th><th>标题</th><th>失败渠道</th><th>成功渠道</th></tr></thead>
        <tbody id="failureLogsBody"><tr><td colspan="4" class="table-empty">加载中…</td></tr></tbody>
      </table>
    </div>
  </div>
</div>`;
}

/** toast 容器与实现（各页面共用） */
export function renderToastHost(): string {
  return `<div id="toastHost" class="toast-host" aria-live="polite"></div>`;
}

export const TOAST_JS = `function showToast(message, type) {
  type = type || 'info';
  const host = document.getElementById('toastHost');
  if (!host) return;
  const iconName = type === 'success' ? 'check' : type === 'error' ? 'error' : type === 'warning' ? 'warning' : 'info';
  const el = document.createElement('div');
  el.className = 'toast toast-' + type;
  el.innerHTML = ic(iconName) + '<span></span>';
  el.querySelector('span').textContent = message;
  host.appendChild(el);
  requestAnimationFrame(function () { el.classList.add('is-visible'); });
  setTimeout(function () {
    el.classList.remove('is-visible');
    setTimeout(function () { el.remove(); }, 260);
  }, 3200);
}`;

/** 时钟：按配置时区显示，取服务端注入的时区，避免浏览器时区与配置不一致 */
export const CLOCK_JS = `function startClock(timezone) {
  const el = document.getElementById('systemTimeDisplay');
  if (!el) return;
  function tick() {
    try {
      el.textContent = new Date().toLocaleString('zh-CN', {
        timeZone: timezone || 'UTC',
        year: 'numeric', month: '2-digit', day: '2-digit',
        hour: '2-digit', minute: '2-digit', second: '2-digit',
      });
    } catch (e) {
      el.textContent = new Date().toLocaleString();
    }
  }
  tick();
  setInterval(tick, 1000);
}`;

/** 失败日志加载（各页面共用） */
export const FAILURE_LOGS_JS = `async function loadFailureLogs() {
  const body = document.getElementById('failureLogsBody');
  if (!body) return;
  body.innerHTML = '<tr><td colspan="4" class="table-empty">加载中…</td></tr>';
  try {
    const res = await fetch('/api/failure-logs?limit=50', { credentials: 'include' });
    const items = await res.json();
    if (!Array.isArray(items) || items.length === 0) {
      body.innerHTML = '<tr><td colspan="4" class="table-empty">暂无失败记录</td></tr>';
      return;
    }
    body.innerHTML = '';
    for (const item of items) {
      const tr = document.createElement('tr');
      const time = item.timestamp || new Date(item.id || Date.now()).toISOString();
      const fails = (item.failures || []).map(function (f) { return f.channel; }).join(', ') || '-';
      const succs = (item.successes || []).map(function (s) { return s.channel; }).join(', ') || '-';
      const cells = [new Date(time).toLocaleString(), item.title || '-', fails, succs];
      cells.forEach(function (text, index) {
        const td = document.createElement('td');
        td.textContent = text;
        if (index === 2) td.className = 'text-danger';
        if (index === 3) td.className = 'text-ok';
        tr.appendChild(td);
      });
      body.appendChild(tr);
    }
  } catch (e) {
    body.innerHTML = '<tr><td colspan="4" class="table-empty text-danger">加载失败</td></tr>';
  }
}

function bindFailureLogs() {
  const openBtn = document.getElementById('openFailureLogs');
  const modal = document.getElementById('failureLogsModal');
  if (!openBtn || !modal) return;
  openBtn.addEventListener('click', function () {
    modal.hidden = false;
    loadFailureLogs();
  });
  const refresh = document.getElementById('refreshFailureLogs');
  if (refresh) refresh.addEventListener('click', loadFailureLogs);
}`;

/** 通用弹窗关闭绑定：点击遮罩、关闭按钮、Esc 都能关 */
export const MODAL_JS = `function bindModals() {
  document.querySelectorAll('[data-close]').forEach(function (btn) {
    btn.addEventListener('click', function () {
      const target = document.getElementById(btn.getAttribute('data-close'));
      if (target) target.hidden = true;
    });
  });
  document.querySelectorAll('.modal').forEach(function (modal) {
    modal.addEventListener('click', function (event) {
      if (event.target === modal) modal.hidden = true;
    });
  });
  document.addEventListener('keydown', function (event) {
    if (event.key !== 'Escape') return;
    document.querySelectorAll('.modal:not([hidden])').forEach(function (modal) { modal.hidden = true; });
  });
}`;
