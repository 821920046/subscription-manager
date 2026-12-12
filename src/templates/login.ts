/**
 * 登录页
 *
 * 去 CDN：样式来自构建期预编译的静态 CSS，图标走内联 SVG sprite。
 */

import { APP_CSS_HASH } from '../styles/generated';
import { ICON_SPRITE, TOAST_JS, renderToastHost, icon } from './shared';

export const loginPage = `<!DOCTYPE html>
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
<div class="login-wrap">
  <div class="login-card">
    <div class="login-brand">${icon('calendar')}<span>订阅管理系统</span></div>
    <p class="login-sub">登录后管理订阅提醒与推送渠道</p>

    <form id="loginForm">
      <div style="margin-bottom:14px">
        <label class="label" for="username">用户名</label>
        <input class="input" type="text" id="username" name="username" required autocomplete="username" autofocus>
      </div>
      <div>
        <label class="label" for="password">密码</label>
        <input class="input" type="password" id="password" name="password" required autocomplete="current-password">
      </div>
      <div class="login-error" id="errorMsg"></div>
      <button type="submit" class="btn btn-primary" id="loginBtn" style="width:100%;margin-top:8px">
        ${icon('lock')}<span>登录</span>
      </button>
    </form>
  </div>
</div>
${renderToastHost()}
<script>
function ic(name, cls) { return '<svg class="ic' + (cls ? ' ' + cls : '') + '" aria-hidden="true"><use href="#i-' + name + '"></use></svg>'; }
${TOAST_JS}

document.getElementById('loginForm').addEventListener('submit', async function (event) {
  event.preventDefault();
  var button = document.getElementById('loginBtn');
  var errorEl = document.getElementById('errorMsg');
  errorEl.textContent = '';
  button.disabled = true;
  try {
    var res = await fetch('/api/login', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      credentials: 'include',
      body: JSON.stringify({
        username: document.getElementById('username').value,
        password: document.getElementById('password').value
      })
    });
    var result = await res.json();
    if (result.success) {
      window.location.href = '/admin';
      return;
    }
    errorEl.textContent = result.message || '用户名或密码错误';
  } catch (e) {
    errorEl.textContent = '发生错误，请稍后再试';
  } finally {
    button.disabled = false;
  }
});
</script>
</body>
</html>`;
