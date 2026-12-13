# Cloudflare Workers 部署指南

本指南将指导您如何将 `subscription-manager` 部署到 Cloudflare Workers。

## 1. 准备工作

*   **Cloudflare 账号**：如果您还没有，请在 [Cloudflare](https://dash.cloudflare.com/sign-up) 注册。
*   **Node.js 环境**：Node.js 18.x / 20.x。
*   **Wrangler CLI**：项目已内置为 devDependency，无需全局安装。

> 免费档即可运行：KV 免费额度 + Durable Object（SQLite 后端）免费额度足够单管理员使用。本项目**不需要**任何付费套餐或额外机器。

## 2. 配置 KV 存储（必选）

订阅数据与配置都存放在 Cloudflare KV。

```bash
npx wrangler kv namespace create SUBSCRIPTIONS_KV
```

命令会输出形如 `id = "a2827759fb114eb682d59a426c4c85b5"` 的结果，把该 ID 填入 `wrangler.toml` 对应环境的 `[[kv_namespaces]]`。

## 3. 配置 Durable Object（推荐，用于准点提醒）

提醒调度器是一个单例 Durable Object，负责在提醒时刻精确唤醒。`wrangler.toml` 已内置以下配置，**通常无需改动**：

```toml
[[durable_objects.bindings]]
name = "REMINDER_SCHEDULER"
class_name = "ReminderScheduler"

[[migrations]]
tag = "v1"
new_sqlite_classes = ["ReminderScheduler"]
```

注意：

*   `new_sqlite_classes` 是免费档可用的 SQLite 后端；写成 `new_classes` 会要求付费套餐。
*   该迁移标签 `v1` 在同一账号下**只需生效一次**，后续部署保持不变即可。
*   若不想启用，删除上述绑定后系统会自动退化为 cron 门控路径：提醒仍会发送，但可能延后至多一小时。

## 4. 修改 wrangler.toml

```toml
name = "subscription-manager"
main = "src/worker.ts"
compatibility_date = "2024-09-23"
compatibility_flags = ["nodejs_compat"]

[[kv_namespaces]]
binding = "SUBSCRIPTIONS_KV"
id = "您的_KV_NAMESPACE_ID"

[[durable_objects.bindings]]
name = "REMINDER_SCHEDULER"
class_name = "ReminderScheduler"

[[migrations]]
tag = "v1"
new_sqlite_classes = ["ReminderScheduler"]

[triggers]
crons = ["0 * * * *"]   # 每小时心跳；准点提醒由 Durable Object alarm 负责
```

多环境（`env.staging` / `env.production`）各自需要**独立的 KV Namespace**，并且各自保留 `durable_objects` 与 `migrations` 段。

## 5. 部署方式

### 方式 A：通过 GitHub Actions 自动化部署（推荐）

#### 1. 创建 Cloudflare API Token

1.  登录 [Cloudflare Dashboard](https://dash.cloudflare.com/)。
2.  右上角 **个人资料图标** -> **我的设置 (My Profile)** -> **API 令牌 (API Tokens)**。
3.  **创建令牌 (Create Token)** -> 使用模板 **编辑 Cloudflare Workers (Edit Cloudflare Workers)**。
4.  **配置权限**（模板通常已默认选好，请确认包含）：
    *   **账户** - **Workers 脚本** - **编辑**
    *   **账户** - **Workers KV 存储** - **编辑**
    *   **账户** - **Durable Objects** - **编辑**
    *   **用户** - **成员资格** - **读取**
    *   **用户** - **用户详细信息** - **读取**
5.  **账户资源** 选择您的账户，**继续以显示摘要** -> **创建令牌**。
6.  **立即复制并保存该令牌**（只出现一次）。

#### 2. 配置 GitHub Secrets

在仓库 **Settings** -> **Secrets and variables** -> **Actions** 中新建：

| Secret | 必填 | 说明 |
| :--- | :---: | :--- |
| `CLOUDFLARE_API_TOKEN` | ✅ | 上一步创建的 Token |
| `CLOUDFLARE_ACCOUNT_ID` | ✅ | 账户 ID（Dashboard Workers 页面右侧可见） |
| `CLOUDFLARE_KV_ID` | | 可选；替换 `wrangler.toml` **顶层**的 KV ID |
| `CLOUDFLARE_KV_ID_STAGING` | | 可选；部署 staging 时需要（否则 `wrangler.toml` 里的占位符会让流水线报错） |
| `CLOUDFLARE_KV_ID_PRODUCTION` | | 可选；部署 production 时需要 |

> 只有一处部署（单管理员常见情况）时，只需前两个 secret：`wrangler.toml` 顶层的 KV ID 已经是真实值，直接复用即可。

#### 3. 触发部署

**方式一：推送触发（默认部署顶层环境）**

推送到 `main` 或 `master` 分支即触发。流水线顺序为：

1.  `npm ci`
2.  `npm run build:css`（预编译样式）
3.  `npm run typecheck` / `npm run lint` / `npm run test:unit`
4.  `wrangler deploy`（顶层配置）

测试或类型检查不通过时不会部署。

**方式二：手动选择环境**

在 Actions 页面选 **CI & Deploy** -> **Run workflow**，从 `target_env` 下拉选择 `default` / `staging` / `production`。

部署前有一个「绑定检查」步骤：若目标环境的 KV ID 仍是 `REPLACE_WITH_*` 占位符，流水线会**直接失败并打印修复指令**，而不是让 `wrangler` 抛出难懂的绑定错误。修复方式二选一：

```bash
# 1) 本地创建并把输出的 id 填进 wrangler.toml
npx wrangler kv namespace create SUBSCRIPTIONS_KV --env staging
npx wrangler kv namespace create SUBSCRIPTIONS_KV --env production

# 2) 或者把 id 配成 CLOUDFLARE_KV_ID_STAGING / CLOUDFLARE_KV_ID_PRODUCTION secret
```

### 方式 B：本地手动部署

```bash
npm ci
npm run build:css          # 改了样式源或模板类名后必须执行
npx wrangler login
npx wrangler deploy        # 或 npm run deploy:staging / npm run deploy:production
```

部署前建议先本地验证：

```bash
npm run validate                    # typecheck + lint + 单测
npx wrangler deploy --dry-run       # 检查打包体积与绑定
```

## 6. 初始配置

部署成功后首次访问 Worker 域名：

*   **默认账号**：`admin`
*   **默认密码**：`password`
*   系统会自动生成随机 `JWT_SECRET` 与 `THIRD_PARTY_TOKEN` 并写入 KV（两者都必须持久化，否则不同 isolate 的鉴权结果会不一致）。

**安全建议**：登录后立即到“系统配置”修改管理员密码。密码以 WebCrypto PBKDF2 存储（默认 5,000 次迭代，单次约 3.8 ms，适配免费档 10 ms CPU 预算；哈希串自带迭代次数，日后可上调而无需迁移存量数据）；旧版 bcrypt 哈希会在登录成功时自动迁移。

**忘记密码**：旧版本的 `/api/dev/reset-login` 已移除（它依赖可伪造的 Host 头，线上属于管理员密码重置漏洞）。应急重置请直接改 KV：

```bash
npx wrangler kv key get config --binding=SUBSCRIPTIONS_KV > config.json
# 编辑 config.json，把 ADMIN_PASSWORD 临时改为 "password"
npx wrangler kv key put config --binding=SUBSCRIPTIONS_KV --path config.json
```

用临时密码登录后请立刻在“系统配置”改回强密码；下次登录会自动把明文迁移为 PBKDF2 哈希。

## 7. 验证部署是否生效

1.  **调度器已排程**：登录后访问 `/debug`，确认 `REMINDER_SCHEDULER` 显示为已绑定，并检查提醒时段。
2.  **样式已内联**：页面不再请求任何外部 CDN；`/assets/app.css` 应返回 `Cache-Control: public, max-age=31536000, immutable`。
3.  **准点提醒**：在“系统配置”把提醒时段改到几分钟后，等待一次触发；Worker 日志应出现 `[alarm]` 前缀。

## 8. 常见问题

*   **部署失败（类型检查 / 单测）**：先本地执行 `npm run validate` 定位。
*   **KV 绑定错误**：确认 `wrangler.toml` 中 `binding` 名为 `SUBSCRIPTIONS_KV`。
*   **提醒不发送**：
    *   确认“每日提醒时段”已配置（未配置时默认 `08:00`）。
    *   确认系统时区设置正确——时段按该时区解释。
    *   若 `REMINDER_SCHEDULER` 未绑定，提醒会退化为每小时 cron 兜底，最多延后一小时。
*   **提醒重复发送**：正常情况下由 `reminder:sent:<日期>:<时刻>` 拦截。若同一时刻收到两条，检查是否有多个 Worker 部署指向同一个 KV（幂等标记在 KV 里，多个部署会各自尝试）。
*   **Durable Object 迁移报错**：`migrations` 的 `tag` 必须单调递增且不可回退。已发布 `v1` 后不要修改其内容，需要变更时新增 `tag = "v2"`。
*   **样式没有生效**：忘记执行 `npm run build:css`。该步骤把 `src/styles/tailwind.css` 编译为 `src/styles/generated.ts` 并做内容哈希，改样式后必须重跑。
