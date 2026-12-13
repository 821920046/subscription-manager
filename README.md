# subscription-manager
Modular TypeScript Version

基于 Cloudflare Workers 的多渠道订阅管理与通知系统。支持公历/农历订阅管理、多渠道推送（Telegram, NotifyX, WeNotify, 企业微信, 邮件, Bark等）、JWT 鉴权、Web UI 管理。

## ✨ 特性

- **智能多路推送**：支持对不同订阅设置独立的推送目标。
  - **WeNotify Edge**：支持多用户分发（由 `|` 分隔）及订阅级定向。
  - **企业微信机器人**：支持多 Webhook 及根据 Webhook Key 进行订阅级匹配推送。
  - **邮件通知**：支持多收件人及订阅级收件人设置。
- **农历支持**：完全支持农历日期订阅与循环（如农历生日提醒）。
- **订阅日历**：月视图展示每月到期；提供标准 iCal 订阅源（农历自动换算公历），可导入手机日历 App 做第二重提醒。
- **完整备份与恢复**：一键导出/导入订阅与业务配置；密钥类配置永不进备份，杜绝备份泄露接管会话。
- **最晚取消日提醒**：为订阅设置取消截止日，临近时在到期提醒之外单独提醒，避免错过取消时限。
- **多币种与预算**：订阅金额支持多币种，按手动维护的汇率归一化到基础货币（不接外部汇率服务）；支持月度预算执行进度。
- **模块化架构**：TypeScript 编写，逻辑分离，易于维护与扩展。
- **Web UI 管理**：
  - 仪表盘：概览订阅状态、近期到期提醒。
  - 订阅管理：增删改查，支持自定义周期（年/月/日）。
  - 配置中心：Web 界面配置所有通知渠道与系统参数。
  - 调试工具：内置调试页面检查 KV 绑定与环境状态。
- **精确调度**：Durable Object alarm 在提醒时刻准点唤醒（每天 1–3 次），取代原来的每分钟轮询；另有每小时 cron 心跳做自愈兜底。
- **自动任务**：到期检查与推送按配置时区在设定的 `HH:mm` 触发。
- **安全鉴权**：基于 JWT 的登录认证系统，密码使用 WebCrypto PBKDF2 存储。
- **无外部 CDN**：样式在构建期预编译并内联，图标走内联 SVG sprite，不依赖任何第三方静态资源。

## 🆕 最近更新

- **功能扩展 (v2.7.0)**：
  - 新增订阅日历（月视图）与标准 iCal 订阅源，农历订阅自动换算为公历日期。
  - 新增完整备份/恢复（订阅 + 白名单配置），密钥类配置永不进备份。
  - 订阅支持「最晚取消日」，临近时在到期提醒外单独提醒。
  - 多币种支持（手动汇率表）与月度预算执行进度。
- **安全性与边界正确性审计 (v2.6.1)**：
  - 移除可用伪造 Host 头触发的管理员密码重置端点；登出改为需有效会话，杜绝匿名强制全站掉线。
  - 第三方通知 Token 持久化，修复不同 isolate 鉴权不一致导致的间歇 403。
  - 调度器心跳检查真实 alarm、发送异常仍重排、失败释放幂等标记，消除三类漏提醒路径。
  - 统一按配置时区取日期，修复非 UTC 用户农历差一天与自动续期偏差。
  - CI 全绿：Prettier 成为正式门禁，Actions 升级到 Node 22 对应的新版本。
- **CPU 收敛与移动端优化 (v2.6.0)**：
  - **热路径 O(1) 化**：日期差改为批量计算（base 时区只换算一次），农历反算从暴力三重循环改为前缀和直接换算；200 条订阅不再因重复构造 `Intl.DateTimeFormat` 撑爆免费档 10 ms CPU 预算。
  - **登录 CPU 回到预算内**：PBKDF2 迭代从 100,000 调整为 5,000（约 50 ms → 3.8 ms），历史哈希仍可验证并自动迁移；哈希串自带迭代次数，后续可上调。
  - **代码瘦身**：删除 bcrypt 哈希入口、`daysToLunar()` 等死代码，合并重复时区实现与 `jsonResponse`，去掉 `nodejs_compat`（产物减少约 14 KiB / gzip 5 KiB）。
  - **农历边界修正**：数据表实际覆盖 1900–2049，推算与错误提示按真实边界生成；农历续期按配置时区取日期，修复非 UTC 用户可能差一天的问题。
  - **手机端 UI**：输入框统一 16px 避免 iOS 自动缩放；触控目标 40–44px；工具条三段式布局；弹窗单列 + 吸顶标题 + 吸底操作栏；适配 `safe-area-inset`，图标按钮补全无障碍标签。
  - **性能复盘**：`docs/100x-plan.md` 记录真实插桩数据、收益评估、验证方法与「不该做的优化」清单。
- **性能与架构升级 (v2.5.0)**：
  - **精确调度**：把每分钟一次的 cron 轮询（每天 1440 次唤醒）换成 Durable Object `setAlarm()` 在提醒时刻准点唤醒（每天 1–3 次），唤醒次数降低约 480 倍。
  - **KV 读门控**：新增 `reminder:times` 门控键，把"所有可能触发的 `HH:mm`"收敛成几十字节的小 key，非提醒时刻只花 1 次 KV 读即可提前返回。
  - **幂等补发**：`reminder:sent:<日期>:<时刻>` 标记保证同一时刻只发一次；alarm 迟到 10 分钟内仍按原时刻补发，不跨分钟漏发。
  - **心跳自愈**：每小时 cron 检查 alarm 是否还在，丢失则重算；DO 未绑定时自动退化为 cron 门控路径，功能不降级。
  - **前端零 CDN**：Tailwind 构建期预编译为内联样式 + 内容哈希长缓存（`/assets/app.css`），图标改为内联 SVG sprite，移除 Font Awesome 与 CDN 预连接。
  - **重复打开更快**：管理页使用弱 `ETag` + `Cache-Control: no-cache`，重复打开只付 304 的成本。
  - **通知并行化**：8 个渠道从串行改为 `Promise.allSettled` 并行扇出，单渠道失败不影响其余渠道。
  - **密码哈希升级**：WebCrypto PBKDF2 替代 bcryptjs，旧哈希在登录成功时自动渐进迁移（迭代次数于 v2.6.0 调整为 5,000）。
  - **时区换算纯标准库**：用 `Intl.DateTimeFormat` + 两次偏移迭代覆盖夏令时，不引入时区库。
- **智能通知分发系统 (2026-02-01)**：
  - **WeNotify 多用户分发**：全局配置支持多用户 ID，支持在添加/编辑订阅时指定 `weNotifyUserIds`，实现定向推送。
  - **企微机器人多路推送**：全局支持多个 Webhook URL，并根据订阅配置的 `wechatBotKeys` 与 Webhook URL 中的 `key` 参数进行智能匹配。
  - **邮件消息定向发送**：支持配置多个全局邮箱，并允许在订阅级别覆盖收件地址。
  - **Admin UI 升级**：订阅编辑弹窗新增“WeNotify 定向推送用户”、“企微机器人 Key”以及“邮件通知地址”配置字段，并修复了日期保存时的格式校验问题。
- **项目精简与代码瘦身 (2026-01-14)**：
  - **核心代码重构**：删除了未使用的 `ExportService`、`MonitoringService`、`RateLimiter`（已整合至主逻辑）以及 `AppError` 异常基类，使代码库更加轻量化。
  - **工具类清理**：移除了冗余的 `cache.ts`、`errors.ts` 和旧版皮肤模板，减少系统开销。
  - **CI/CD 部署加固**：优化了 GitHub Actions 部署脚本，引入 `npm ci` 确保环境一致性，并增加了 KV 绑定的自动化校验。
  - **文档体系升级**：新增了专用的 **`DEPLOYMENT.md`** 部署指南，涵盖从环境变量、KV 绑定到自动化流水线的完整方案。
- **UI/UX 体验升级**：
  - **移动端适配优化**：全新设计的移动端卡片式视图，解决表格在手机端显示不全的问题；操作按钮优化，触控更友好
  - **桌面端布局调整**：优化表格列宽与截断逻辑，解决服务名称与操作按钮被遮挡的问题；调整按钮顺序（编辑 -> 启/停用 -> 测试通知 -> 删除）符合操作习惯
  - **企业微信通知优化**：消息模板颜色升级，关键信息（服务名、到期日、状态）高亮显示，视觉层次更清晰
- **安全加固**：
  - **HTTP 安全头**：全站启用 HSTS、X-Frame-Options、X-XSS-Protection 等安全响应头，提升安全评分
  - **security.txt**：标准化安全联系方式 (`/.well-known/security.txt`)
- WeNotify 皮肤模板升级：支持结构化数据与字段着色（到期日期/状态标红），视觉体验更佳
- 核心性能优化：订阅列表加载改为并行 KV 查询，大幅提升响应速度；Worker 定时任务引入 `ctx.waitUntil` 机制确保执行可靠性
- 安全性增强：全站随机数生成（密钥/ID）升级为 Web Crypto API，杜绝伪随机数风险
- 代码重构：统一农历/公历日期计算逻辑，消除重复代码；清理旧版通知冗余逻辑
- 修复第三方 API 通知：修正调用接口时缺失订阅数据的问题，确保外部集成功能正常
- 仪表盘升级为动态“仪表板状态”，四项卡片支持仪表显示与动画
- 新增“金额（每周期，¥）”字段；仪表盘新增“本月预估支出”，按订阅周期换算月度支出
- 本月预估支出计算规则：
  - 月周期：月支出 = 价格 ÷ 周期数值
  - 年周期：月支出 = 价格 ÷ (12 × 周期数值)
  - 天周期：月支出 ≈ 价格 × (30 ÷ 周期数值)
- 管理页支持单订阅“测试通知”按钮，便于渠道联调
- 默认管理员凭据更新为 `admin / password`，并提供本地预览重置接口 `/api/dev/reset-login`
- KV 与部署命令适配 Wrangler v4 语法（示例见下方）
- 订阅自动续期与到期计算的稳定性改进；UI 日历完善农历展示
- 每日到期提醒支持多时段（如早/中/晚或任意 HH:mm），在配置页新增“每日提醒时段”，按设定时区匹配触发；未配置时默认 08:00
- 定时任务策略更新：将计划任务配置为每分钟触发，并在代码中按配置的时段过滤执行，确保灵活提醒频率且避免非时段运行的推送
- 修复手机端登录：调整 Cookie SameSite 为 Lax，并在前端所有请求加入 `credentials: 'include'`，兼容微信/Safari 等移动浏览器
- 移动端性能优化：增加 CDN 预连接、Font Awesome 异步加载、隐藏未启用的配置区块、使用 content-visibility 优化首屏渲染
- 配置中心增强：支持通过 Web UI 保存 `REMINDER_TIMES` 到 KV，后端按 `Config.reminderTimes` 解析执行
- 订阅级当天重复提醒：可为单个订阅设置专属时段（如 `08:00,12:00,18:00`），仅该订阅在这些时段重复提醒；未设置的订阅按全局“每日提醒时段”执行
- 订阅编辑页支持“当天重复提醒时段”格式校验与即时错误提示，非法输入将阻止保存
- 备注输入优化：文本域支持滚动并显示 200 字计数器；列表页对长备注自动截断显示并保留完整提示
- 移动端适配增强：小屏幕下表单栅格改为单列、弹窗宽度自适应手机、输入控件更适合触控
- 发送失败告警与日志： 聚合失败渠道写入 KV（键名 `reminder_failure_时间戳`），并通过已启用主渠道发送管理员告警
- 部署配置优化：移除 `wrangler.toml` 的 `preview_id` 字段，避免环境切换时的 KV 绑定混乱
- 时间输入兼容性提升：支持中文逗号/冒号、全角数字与空格的自动规范化；允许单数字时段（如 `9:00`）；保存前严格校验 00:00–23:59
- 订阅编辑弹窗优化：移动端顶部对齐、最大高度 `85vh`、支持滚动，避免虚拟键盘或浏览器 UI 遮挡
- 列表布局优化：服务名/备注列限制宽度并自动截断，操作按钮在移动端保持可见
- 部署稳定性修复：修正模板字符串变量转义，避免构建/发布失败

## 📥 CSV 导入说明

系统支持通过 CSV 文件批量导入订阅。建议先在系统内手动添加一条完整数据的订阅，然后点击“导出CSV”作为模板。

### 字段格式表
CSV 文件需包含表头（Header），关键字段说明如下：

| 字段名 (Header) | 必填 | 类型/格式 | 说明 | 示例 |
| :--- | :---: | :--- | :--- | :--- |
| **name** | ✅ | 文本 | 订阅服务名称 | `Netflix` |
| **expiryDate** | ✅ | 日期 | 到期日期 (YYYY-MM-DD) | `2024-12-31` |
| cancelByDate | | 日期 | 最晚取消日 (YYYY-MM-DD)，临近时单独提醒 | `2024-12-28` |
| customType | | 文本 | 自定义类型 | `影视会员` |
| startDate | | 日期 | 开始日期 (YYYY-MM-DD) | `2024-01-01` |
| periodValue | | 数字 | 周期数值 | `1` |
| periodUnit | | 枚举 | 周期单位 (`month`, `year`, `day`) | `month` |
| price | | 数字 | 金额 (支持两位小数) | `29.99` |
| currency | | 文本 | 金额币种 (三位代码)，缺省为基础货币；需先在配置页汇率表中登记 | `USD` |
| reminderDays | | 数字 | 提前提醒天数 | `7` |
| notes | | 文本 | 备注信息 | `共享账号` |
| isActive | | 布尔 | 是否启用 (`true`/`false`) | `true` |
| autoRenew | | 布尔 | 自动续期 (`true`/`false`) | `true` |
| useLunar | | 布尔 | 农历周期 (`true`/`false`) | `false` |

### 示例数据 (Template)
您可以复制以下内容保存为 `.csv` 文件进行测试：

```csv
name,customType,startDate,expiryDate,periodValue,periodUnit,price,reminderDays,notes,isActive,autoRenew,useLunar
Netflix,影视会员,2024-01-01,2024-02-01,1,month,15.90,3,家庭组车头,true,true,false
Spotify,音乐,2023-12-15,2024-12-15,1,year,99.00,7,个人独享,true,true,false
```

## 📂 目录结构

```text
src/
├── config/          # 系统常量
├── middleware/      # 限流、安全响应头
├── routes/          # HTTP 路由 (admin 页面 / api)
├── services/        # 核心业务逻辑
│   ├── subscription.ts   # 订阅 CRUD、索引维护、提醒时段同步
│   ├── notification.ts   # 8 渠道渲染与并行分发
│   ├── reminder.ts       # 提醒执行器（alarm 与 cron 共用）
│   └── scheduler.ts      # ReminderScheduler Durable Object
├── styles/          # Tailwind 源样式 + 构建产物 generated.ts
├── templates/       # HTML 界面模板 (Admin, Config, Login, Debug, shared)
├── utils/           # 工具函数 (Auth, Date, Lunar, Http, Logger, Timezone, Session)
├── types.ts         # TypeScript 类型定义
└── worker.ts        # Cloudflare Workers 入口 (路由分发、定时任务)
```

## 🚀 部署指南

> **💡 快速部署**：详细的 Cloudflare Workers 部署流程请参考专用的 [**部署文档 (DEPLOYMENT.md)**](./DEPLOYMENT.md)。

### 1. 环境准备

- Cloudflare 账号
- Node.js & npm
- Wrangler CLI (`npm install -g wrangler`)

### 2. 配置项目

修改 `wrangler.toml` 文件（如不存在请参考示例创建）：

```toml
name = "subscription-manager"
main = "src/worker.ts"
compatibility_date = "2024-09-23"
compatibility_flags = ["nodejs_compat"]

[[kv_namespaces]]
binding = "SUBSCRIPTIONS_KV"
id = "your-kv-id-here"   # 替换为你的 KV ID

# 精确提醒调度器（免费档可用的 SQLite 后端）
[[durable_objects.bindings]]
name = "REMINDER_SCHEDULER"
class_name = "ReminderScheduler"

[[migrations]]
tag = "v1"
new_sqlite_classes = ["ReminderScheduler"]

[triggers]
# 每小时一次心跳：让 alarm 自愈 + 门控兜底。
# 真正的提醒由 Durable Object 在精确时刻触发，无需每分钟轮询。
crons = ["0 * * * *"]
```

> **关于 Durable Object**：`REMINDER_SCHEDULER` 未绑定时系统会自动退化为 cron 门控路径（提醒可能延后至多一小时，但不会丢）。建议保留绑定以获得准点提醒。

### 3. 创建 KV Namespace

```bash
wrangler kv namespace create SUBSCRIPTIONS_KV
# 将输出的 ID 填入 wrangler.toml
```

### 4. 构建样式并部署

```bash
npm ci
npm run build:css     # 由 src/styles/tailwind.css 生成 src/styles/generated.ts
npx wrangler deploy
```

> `npm run build:css` 是构建期步骤，产物已随仓库提供；仅在修改了 `src/styles/tailwind.css` 或模板中的类名后需要重跑。

## ⚙️ 使用说明

1. **初始登录**：
   - 访问部署后的 Worker 域名。
   - 默认账号：`admin`
   - 默认密码：`password`

2. **系统配置**：
   - 登录后点击导航栏的 **"系统配置"**。
   - **强烈建议**：立即修改管理员密码。
   - 配置所需的通知渠道（Telegram Bot Token, Chat ID 等）。
   - 设置系统时区（默认 `Asia/Shanghai`）。
   - 如需全局多时段提醒，在“每日提醒时段”中填入多个 `HH:mm`，逗号分隔

3. **添加订阅**：
   - 在仪表盘点击 **"添加订阅"**。
   - 支持公历与农历日期。
   - 设置提醒提前天数（如提前 7 天提醒）。
   - **智能推送配置 (定向推送)**：
     - **WeNotify**：在“WeNotify 定向推送用户”中填入用户 ID (如 `UserA|UserB`)，该订阅将仅推送给这些用户。
     - **企微机器人**：在“企微机器人 Key”中设置匹配标识，系统将自动匹配包含对应 Key 的 Webhook 进行推送。
     - **邮件通知**：在“邮件通知地址”中填入特定邮箱，覆盖全局默认设置。
     - *注：若留空，则默认推送到该渠道下配置的所有全局地址。*
   - 如需仅对当前订阅的当天重复提醒，在“当天重复提醒时段”中填入多个 `HH:mm`，逗号分隔（覆盖全局设置）

## 🔔 提醒策略说明

- 全局每日提醒时段：在“系统配置”中设置，作为所有订阅的默认重复提醒时段
- 订阅级当天重复提醒时段：在订阅编辑弹窗中设置，仅对该订阅生效，优先级高于全局设置
- **触发方式**：Durable Object 在“下一个提醒时刻”用 `setAlarm()` 精确唤醒，每天唤醒次数 = 配置的时段数（通常 1–3 次），不再每分钟轮询
- **门控与二次过滤**：唤醒时先读 `reminder:times` 门控键，命中后才读订阅，再按每个订阅自己的时段二次过滤，避免误发
- **补发窗口**：alarm 迟到 10 分钟内仍按原定时刻发送；`reminder:sent:<日期>:<时刻>` 标记保证同一时刻只发一次
- **自愈**：每小时 cron 心跳检查 alarm 是否还在，丢失则重算；DO 未绑定时 cron 按 1 小时窗口兜底
- 时区与格式：所有时段按系统时区计算（内部用 `Intl.DateTimeFormat` 换算，自动覆盖夏令时），格式为 `HH:mm`，多个用逗号分隔
4. **调试**：
   - 访问 `/debug` 路径可查看系统环境、KV 绑定、调度器绑定与提醒时段（**需登录**，未登录返回 401）

5. **本地重置登录（仅限预览环境）**：
   - 在本地预览（localhost/127.0.0.1）下可调用：`POST /api/dev/reset-login`
   - 重置为：用户名 `admin`，密码 `password`，并生成缺失的 JWT 密钥

## ❓ 常见问题

- 当天重复提醒时段提示“格式错误”：
  - 系统会自动将中文标点（，、：）与全角数字转为半角，并移除空格；请确保输入为 `HH:mm`，多个用逗号分隔
  - 例如：`08:00,12:00,18:00` 或 `8:00,21:00` 均可；若仍报错，请强制刷新浏览器缓存后重试

## 🛠️ 开发与构建

```bash
npm ci                # 安装依赖
npm run build:css     # 重新生成内联样式（改了 src/styles/tailwind.css 或模板类名后需要）
npm run dev           # 本地开发预览（wrangler dev）
npm run typecheck     # TypeScript 类型检查
npm run lint          # ESLint
npm run test:unit     # 单元测试
npm run validate      # typecheck + lint + test 一次跑完
```

> 单测覆盖调度门控、幂等补发、时区换算、通知格式等关键不变量；通知格式化输出有逐字节快照对照，改动渲染逻辑时应先确认快照一致。

## 📝 环境变量说明

所有配置均通过 Web UI (`/admin/config`) 管理并存储在 KV 中，无需在 Cloudflare Dashboard 设置环境变量（`SUBSCRIPTIONS_KV` 绑定除外）。

主要配置项（Web UI 中设置）：
- `ADMIN_USERNAME` / `ADMIN_PASSWORD`: 管理员凭据
- `JWT_SECRET`: JWT 签名密钥（自动生成，也可手动指定）
- `TG_BOT_TOKEN` / `TG_CHAT_ID`: Telegram 推送配置
- ... 其他渠道配置

## ❗ 失败日志与管理员告警

- 当任一通知渠道发送失败，系统将把失败详情写入 KV，键名形如 `reminder_failure_1736000000000`
- 日志内容包含：失败渠道列表、成功渠道列表、任务标题与时间戳
- 管理员告警将按启用的渠道择优发送（优先 NotifyX → WeNotify Edge → Telegram → 企业微信机器人 → 邮件 → Bark）

### 查看失败日志
- 管理页导航点击“失败日志”打开弹窗，支持刷新查看最近记录
- 接口：`GET /api/failure-logs?limit=50`（需登录），返回最近失败记录列表，按时间倒序
- 列说明：时间 / 标题 / 失败渠道 / 成功渠道
- 索引维护：系统在写入失败日志时同步维护 `reminder_failure_index`，默认最多保留最近 100 条
