# 变更日志

本文档记录了 Subscription Manager 项目的所有重要变更。

格式基于 [Keep a Changelog](https://keepachangelog.com/zh-CN/1.0.0/)，
并且本项目遵循 [语义化版本](https://semver.org/lang/zh-CN/)。

## [2.8.0] - 2026-12-13

### 移除
- **CSV 导入导出**：管理页工具条只保留「备份 / 恢复」。CSV 只包含订阅的部分字段（不含每个订阅的通知对象与每日提醒时间），导入时只能逐条追加；完整备份包含订阅的全部字段与业务配置，才是可用于迁移和找回的全量副本。实现只涉及管理页前端，没有服务端接口变更。README 的「CSV 导入说明」替换为「备份与恢复」。

### 验证
- 新增 1 个模板测试，确认页面不再出现 CSV 入口；全量 **281 通过 / 2 跳过**。

## [2.7.1] - 2026-12-13

v2.7.0 上线后的一次体检（静态检查、全量测试、线上状态、新增代码审查、依赖审计）发现的缺陷修复。没有新功能。

### 修复
- **恢复备份会丢失订阅的币种**：导入时逐字段重建订阅，漏掉了 `currency`、`createdAt`、`updatedAt`。用 v2.7.0 生成的备份恢复后，外币订阅会全部按基础货币统计。现在三个字段都会保留，并新增「导出再导入后每个落库字段原样保留」的测试；以后给订阅新增字段而导入漏掉时，类型检查会直接报错。
- **月末与闰日日期漂移**（历史问题）：按月推进日期时，目标月没有对应日期会溢出到下个月——1 月 31 日 + 1 个月得到 3 月 3 日，此后一直停在每月 3 日，提醒因此晚于真实续费日。现在钳到目标月最后一天，连续推进时保持在月末：`1-31 → 2-28 → 3-31 → 4-30`；闰日按年推进同理（`2028-02-29 + 1 年 = 2029-02-28`）。自动续期、到期计算器、日历页、iCal 订阅源以及新建表单的默认到期日全部统一。
- **iCal 金额写死人民币符号**：美元订阅在日历 App 里显示成「金额: ¥9.99」。现在按订阅币种显示，未填币种时按基础货币；日历页同样改为回退到基础货币。
- **iCal 文本转义遗漏回车符**：订阅名称含换行时，日历文件里会残留裸回车，可能破坏文件结构。

### 加固
- **所有读取请求体的接口增加大小上限**：普通 JSON 接口 64 KB，备份导入 2 MB，超过返回 `413`。Worker 内存上限为 128 MB，而平台允许的请求体远大于此，此前没有限制。先按 `Content-Length` 拒绝（不读取内容），读取后再按实际字节数复核。
- **备份导入的校验补全**：周期值必须是正整数（0、负数或小数会让自动续期循环永远推不动）；币种必须是三位代码；日期类字段必须是合法日期。任一条不满足即整份备份拒绝。
- **自动续期循环的兜底**：对已经存入 KV 的旧数据，非法周期值按 1 推进，不再可能卡死请求。

### 说明
- `npm audit` 仍会报告 zod 的 GHSA-mrhx-c7xc-m3w5（受影响范围 4.6.6 以下，当前 3.25.76）：无长度上限的数组 schema 收到超大数组时会逐元素累积错误对象、耗尽内存。本项目只有登录后的订阅与配置接口使用这类 schema，未登录接口用不到；本次增加的请求体上限在解析之前就拦住了超大输入。实测在当前版本给数组加 `.max()` 并不能阻止累积，彻底修复需要升级到 zod 4.6.6 以上（破坏性升级，暂不执行）。

### 验证
- 新增 27 个测试（日期推进 9、备份 4、iCal 4、日历页 2、接口 6、订阅服务 2）；全量 **280 通过 / 2 跳过**；typecheck / lint（0 error 0 warning）/ format:check 通过；bundle `283.16 KiB / gzip 82.25 KiB`（+2.73 KiB）。

## [2.7.0] - 2026-12-13

参照同类开源项目（Wallos / renewlet / SubTracker / subtrackr / zublo）的功能设计，补齐四项高价值能力；全部在免费档约束内实现：不接外部付费 API、不增加 KV 结构性负担。

### 日历视图与 iCal 订阅源
- 新增 `/admin/calendar` 月视图：按配置时区展示每月到期，含当日明细表；公历订阅在视图中按周期推进，农历订阅展示首个到期日。
- 新增 `GET /api/calendar.ics?token=<CALENDAR_TOKEN>`：标准 VCALENDAR 输出。公历按周期展开未来 12 次到期；农历订阅逐次换算成公历具体日期（日历 App 不识别农历）。每个事件带提前 N 天的 VALARM。
- `CALENDAR_TOKEN` 自动生成并持久化（与 JWT/第三方 Token 同一套机制，合并一次 KV 写）；与第三方通知 Token 分离，泄露日历链接不会获得通知发送权限。接口带限流。

### 完整备份与恢复
- `/api/export` 升级为完整备份：订阅 + 白名单业务配置（时区/提醒/货币/渠道选择等）。
- 新增 `POST /api/import`：先整体校验后写入，任何一条订阅非法即整体拒绝；恢复时清理已不存在的旧订阅键，配置只恢复白名单键——**JWT_SECRET / THIRD_PARTY_TOKEN / CALENDAR_TOKEN / ADMIN_PASSWORD 等密钥类配置永不进备份、也永不覆盖**，防止备份文件泄露导致会话被接管。
- 管理页工具条新增「备份 / 恢复」按钮，恢复前需二次确认。

### 最晚取消日提醒
- 订阅新增可选 `cancelByDate` 字段（表单 / CSV / 备份均支持）。临近取消日（进入该订阅的提醒窗口）时，在到期提醒之外单独提醒一次，状态行标注「X 天后是最晚取消日，逾期将无法取消」，并保留「最晚取消日」行始终展示。
- 已过取消日或未进窗口不触发，旧数据输出逐字不变（格式快照测试保持通过）。

### 多币种与预算
- 配置页新增「货币与预算」：基础货币（11 种常用币种）、手动汇率表（`USD=7.25` 文本格式，不接外部汇率 API）、月度预算。
- 订阅金额支持选择币种（下拉选项来自汇率表 + 基础货币）；仪表盘"本月预估支出"按汇率归一化到基础货币，启用预算后显示执行百分比并按阈值变色；缺汇率的币种不计入并提示条数。
- CSV 与备份均带 `currency` / `cancelByDate` 列；旧 CSV 文件导入兼容。

### 验证
- 新增 29 个测试（iCal 9、日历模板 4、备份 5、导入接口 2、取消日 2、货币 7）；全量 **253 通过 / 2 跳过**；typecheck / lint（0 error 0 warning）/ format:check 通过；bundle `280.43 KiB / gzip 81.22 KiB`（+25 KiB，主要为日历页与新工具）。

## [2.6.3] - 2026-12-13

按用户反馈修正测试通知的可用性：入口藏得太深等于没有，而且提示会谎报成功。

### 可用性
- **订阅卡片常驻「测试通知」按钮**：原来测试通知藏在卡片右上角 `···` 菜单里，`···` 默认 `opacity: 0`，桌面端要先悬停卡片才浮出来，结果就是用户反馈「后台根本没有这个按钮」。现在改为卡片右侧常驻的铃铛按钮，桌面和手机都直接可见；`···` 菜单里移除重复入口。手机端按钮 40px 高、带焦点轮廓，不遮挡天数与状态徽标。
- 同步更新前端提示：成功时显示逐渠道结果明细，失败时显示具体原因，不再只说「发送失败」。

### 正确性
- **测试通知不再谎报成功**：`sendNotificationToAllChannels` 原本丢弃逐渠道结果，接口无条件返回 `success: true`，前端会弹「已发送」——即便所有渠道都没送到手机。现在函数返回 `ChannelSendResult[]`，接口据此返回真实结果与中文明细（如「Telegram 失败」），未启用任何渠道时明确提示先去配置页勾选。

### 验证
- 新增 3 个测试：模板契约 2（按钮常驻、菜单不重复）、接口 1（渠道失败时如实返回 `success: false`）；`sendNotificationToAllChannels` 的既有测试补上返回值断言。
- 全量 `npx vitest run`：**224 通过 / 2 跳过**；typecheck、lint、format:check 全绿，`build:css` 重新生成样式。

## [2.6.2] - 2026-12-13

类型安全收尾版本。功能、输出与线上行为不变，把 lint 的历史 `any` 告警清零，并给所有来自 KV 的 JSON 数据建立显式校验边界。

### 工程
- **新增 `src/utils/json.ts`**：`parseJson()` 先把 `JSON.parse()` 的结果收窄为 `unknown`，再由 `isRecord` / `parseJsonObject` / `parseJsonArray` / `asStringArray` / `parseStringMap` 逐层校验。损坏内容在边界变成 `null`/`[]`/`{}`，不再把 `any` 泄漏进业务代码。
- **新增 `src/utils/failureLog.ts`**：`api.ts` 与 `notification.ts` 原来各自定义失败日志形状并直接 `JSON.parse` 成 `any`，合并为统一的解析与校验入口；索引条目与渠道列表中的坏元素被过滤而不是整条丢弃。
- `config.ts` 的 `getRawConfig()` 走对象边界；`ENABLED_NOTIFIERS` 用 `asStringArray()` 收窄；通知渠道的自定义 headers / template 用安全解析。
- `lunar.ts` 消除最后一个 `let` 风格告警。
- 测试文件统一使用 Vitest 全局 API（配置原本就开启 `globals: true`），避免同一模块被解析成两个实例时测试收集为零的环境问题。
- **lint 从 11 warning 降到 0 error / 0 warning**，typecheck 与 format:check 同步通过。

### 验证
- 新增 16 个测试：JSON 解析边界 9、失败日志解析 6、损坏 config 回归 1。
- 全量 `npx vitest run`：**221 通过 / 2 跳过**（上版 205 通过 / 2 跳过）；`wrangler deploy --dry-run --minify` 通过，bundle `253.63 KiB / gzip 73.83 KiB`。

## [2.6.1] - 2026-12-13

上线后的深度审计修复。全部问题由代码走查发现，并各自补充了回归测试；功能不变，安全性与边界正确性提升。

### 安全
- **移除 `/api/dev/reset-login`**：旧端点仅用 `url.hostname === 'localhost'` 判断本地，该值来自请求 Host 头，线上存在被伪造后重置管理员密码的风险。本地应急重置改为直接改 KV，步骤见 `DEPLOYMENT.md`。
- **登出不再可被匿名滥用**：`/api/logout` 原本无鉴权即可写入 `TOKEN_VALID_FROM`，任何人都能让全站用户强制掉线。现在只有持有效会话且同源的请求才会触发服务端吸销；匿名请求仅清除本地 Cookie。
- **`THIRD_PARTY_TOKEN` 持久化**：此前每次缓存过期都重新随机生成且不落盘，不同 isolate 持有不同 token，第三方通知会间歇性 403。现在与 `JWT_SECRET` 一样生成一次并写入 KV，合并为单次写。
- **`security.txt` 去掉不存在的 PGP 端点声明**。

### 正确性
- **调度器真正检查 alarm**：`heartbeat()` 过去只比较 `state.nextAt`，alarm 丢失但 `nextAt` 仍在未来时会一直误判健康、永不重设。现在读取 DO 里实际安装的 alarm，不一致即重设且不重复补发。
- **alarm 异常不再终止调度**：`alarm()` 加 `try/finally`，发送失败仍会排下一次，避免一次异常让提醒永久停摆。
- **发送失败释放幂等标记**：`claimSlot()` 先写标记再干活，中途 KV/网络异常会让这一班提醒永久漏发。失败时释放标记，心跳可在同一窗口安全重试。
- **统一时区口径**：多处用 JS 运行时本地时区的 `getFullYear/getDate/new Date(y,m,d)/setHours`，改为配置时区的 `getZonedParts`、`Date.UTC` 与 `zonedToUtc`。修复非 UTC 用户农历日期差一天、自动续期基准偏差一周期的问题；通知里的农历显示同样按配置时区取日。
- **前端日期按配置时区解释**：表单与 CSV 导入不再把 `YYYY-MM-DD` 硬编码成 UTC 零点，改为按配置时区求当天零点（负时区用户此前会整体差一天）。新增模板契约测试，防止模板字符串吞掉正则反斜杠导致静默回退。
- **`configCache.kvId` 死字段删除**：原本注释声称用于区分 KV namespace，实际从未参与缓存判断。

### 工程
- Prettier 全仓统一（28 个文件），`format:check` 从 CI 的 `continue-on-error` 变为正式门禁。
- Actions 升级：`checkout@v7`、`setup-node@v7` + Node 22、`wrangler-action@v4`，消除 Node 20 弃用告警。

### 验证
- 新增 11 个回归测试（调度器 2、提醒回滚 1、配置持久化 3、API 安全 3、模板契约 2）；`npm run validate` 全绿，**205 通过 / 2 跳过**，lint 0 error，format:check 通过。

## [2.6.0] - 2026-12-12

按第一性原理复盘后的 CPU 收敛版本。不改架构、不加机器、不上付费；功能与输出保持不变，把免费档 10 ms CPU 预算里的浪费逐项清掉。分析与验证方法见 `docs/100x-plan.md`。

### CPU：热路径 O(1) 化
- **日期差批量化**：新增 `createDayDiffer(base, timezone)`，把「现在」的时区换算从每条订阅提到循环外；此前每条订阅都新建 `Intl.DateTimeFormat`（单次约 0.093 ms，而 `formatToParts` 仅 0.005 ms），200 条订阅约 40 ms，直接超出免费档预算。列表与提醒检查统一改走批量版本，跨时区/夏令时结果经 200 组与 DST 边界对照测试确认完全等价。
- **农历反算 O(1)**：`lunar2solar()` 从三重暴力循环（3 年 × 12 月 × 31 天，每次再调 `solar2lunar`）改为「年份前缀和 + 月内偏移」直接换算，实测约 13020 倍差距；新增 1900–2049 全量穷举往返测试（>5 万组，0 失败）。
- **登录 CPU 回到预算内**：PBKDF2 迭代从 100,000 降到 5,000（实测约 50 ms → 3.8 ms），旧哈希自带迭代次数仍可验证；历史 100k 哈希与新 5k 哈希均有测试覆盖。这是「免费档必须能登录」与「离线爆破成本」之间的明确取舍，哈希串自带迭代次数，日后上调无需迁移存量数据。
- **时区实现合并**：`date.ts` 的重复时区换算删除，统一走 `timezone.ts` 的缓存 formatter；农历续期分支改为按配置时区取日期，修复非 UTC 用户可能差一天的问题。

### 清理屎山
- 删除死代码：bcrypt 哈希入口 `hashPassword()`（只剩旧哈希兼容验证 `verifyPassword()`）、`daysToLunar()`、只在注释里出现的 `STALE_MS`。
- `scheduler.ts` 复用安全中间件的 `jsonResponse`，删掉本地重复实现。
- 去掉 `nodejs_compat`：唯一需要它的是已删除的 bcrypt `genSalt()`；`src/` 无 Node 内置模块依赖。打包体积 `247.78 KiB / gzip 72.05 KiB`（去 compat 前约多 14 KiB / gzip 5 KiB）。
- 农历数据表边界改为按表长推导（1900–2049），错误提示动态生成，不再宣称支持实际未覆盖的 2100 年。

### 手机端 UI
- 输入控件字号统一为 16px，消除 iOS Safari 聚焦时整页自动缩放。
- 所有可点区域达到 40–44px（导航、按钮、图标按钮、菜单项、复选框、渠道卡片）；触屏设备常驻显示卡片「更多」入口，不再依赖 hover。
- 工具条在 560px 以下改为「搜索 / 排序筛选 / 操作」三段式；统计卡、订阅卡片信息与徽标重排，给「更多」按钮预留空间避免遮挡。
- 弹窗改为单列表单 + 吸顶标题 + 吸底操作栏 + 内部滚动，避免键盘遮挡；按钮与导航栏适配 `safe-area-inset`，页面 meta 增加 `viewport-fit=cover`。
- 图标按钮补全 `aria-label` / `title`，窄屏隐藏文字后仍可识别与朗读。

### 验证
- `npm run typecheck`、`npm run lint`（0 error）、`npx vitest run`：**194 项测试，192 通过 / 2 跳过**；`wrangler deploy --dry-run --minify` 通过。
- 390px 手机视口实测四个页面（登录 / 列表 / 卡片 / 弹窗 / 配置）均无横向溢出（`innerWidth = scrollWidth = 390`）。

## [2.5.0] - 2026-02-08

本版本聚焦"空转受限"而非"算力受限"：把大量无效唤醒与重复传输消掉，不增加任何机器、不引入付费套餐，功能与正确性不降级。

### P1 调度：从每分钟轮询到准点唤醒
- **Durable Object 精确调度**：新增 `ReminderScheduler`（SQLite 后端，免费档可用），用 `setAlarm()` 在"下一个提醒时刻"唤醒。唤醒次数从每天 1440 次降到每天 1–3 次（≈480 倍）。
- **门控键 `reminder:times`**：把所有可能触发的 `HH:mm` 收敛成几十字节的小 key。非提醒时刻只需 1 次 KV 读即可返回，取代原先"读配置 + 读索引 + 读全部订阅"的 N+2 次读。
- **二次过滤**：门控命中后仍按每个订阅自己的 `dailyReminderTimes` 过滤，门控集合是"上界"，多存时刻只会多几次空唤醒，不会误发。
- **幂等补发**：`reminder:sent:<本地日期>:<时刻>` 标记（带 TTL）保证同一时刻只发一次，alarm 与 cron 兜底共享同一把锁。alarm 迟到 10 分钟内仍按原定时刻补发。
- **心跳自愈**：`crons` 改为每小时 `0 * * * *`，只负责检查 alarm 是否还在并重算；DO 未绑定时自动退化为 cron 门控路径（1 小时窗口），功能不降级。
- **迁移期补跑**：首次部署后到第一个整点心跳之间 DO 还没有 alarm，若期间正好有提醒时刻会被漏掉。心跳在「未初始化 / alarm 完全丢失」时改用 cron 间隔（1 小时）作为补跑窗口，宁可晚发也不漏发。
- **时区换算纯标准库**：新增 `utils/timezone.ts`，用 `Intl.DateTimeFormat` + 两次偏移迭代覆盖夏令时，不引入时区库。

### P2 通知与存储
- **8 渠道并行扇出**：`sendNotificationToAllChannels` 从串行改为 `Promise.allSettled` 并行，单渠道失败不影响其余渠道，总耗时由"各渠道之和"降为"最慢渠道"。
- **索引自愈**：`getAllSubscriptions` 在读取时检测并修复孤儿索引（仅在异常时多 1 次写）；`getSubscription` 未命中直接返回，不再全量扫描。
- **日期偏差修复**：`checkExpiringSubscriptions` 改用 `dayDiffInTimezone`，修掉跨时区 ±1 天偏差。

### P3 前端：去 CDN 与缓存化
- **Tailwind 构建期预编译**：新增 `src/styles/tailwind.css` 与 `scripts/build-css.mjs`，编译产物内联为 `src/styles/generated.ts`（含内容哈希）。
- **长缓存静态资源**：`/assets/app.css` 返回 `Cache-Control: public, max-age=31536000, immutable` + 内容哈希 ETag。
- **管理页 304**：管理页与配置页改用弱 `ETag` + `Cache-Control: no-cache`，重复打开只付 304 成本。
- **移除全部外部依赖**：Font Awesome CDN 与 CDN 预连接全部删除，图标改为内联 SVG sprite（30 个图标）。
- **管理页重做**：深色双列卡片（圆形渐变 Logo、类型徽标、`运营商 · 国家`、脱敏电话、右侧大号剩余天数）、统计条、搜索/排序/筛选、CSV 导入导出、原生 `input[type=date]`、服务端农历标签、`/api/calc-expiry` 推算。
- **新增字段**：`Subscription` 增加 `country`、`phone`。

### P4 可维护性
- **通知格式化合并**：新增 `SubscriptionView` 与 `buildSubscriptionView()`，4 个格式化器只做渲染；3 个分发器合并为通用 `distribute()`。输出经快照逐字节对照，零回归。
- **共享模板层**：新增 `src/templates/shared.ts`，集中图标、导航、弹窗、toast、时钟等重复片段。
- **删除死代码**：`utils/errors.ts`（256 行）、`types/api.ts`（187 行）、`constants.ts` 中零引用的 `HTTP_STATUS` / `CONTENT_TYPE`、`date.ts` 中 5 个零引用函数，以及无测试门禁的重复部署工作流。

### P5 安全
- **密码哈希升级**：WebCrypto PBKDF2（10 万次迭代）替代 bcryptjs，登录成功时把旧哈希渐进迁移（日志 `[登录] 旧密码哈希已迁移为 PBKDF2`）。
- **`/debug` 鉴权**：原先无鉴权暴露环境与绑定信息，现改为需登录，未登录返回 401。
- **会话校验抽取**：新增 `utils/session.ts` 的 `getSessionUser()`，统一 Cookie + JWT + `tokenValidFrom` 校验。

### 测试
- 新增 `tests/utils/timezone.test.ts`（26）、`tests/utils/reminderTimes.test.ts`（19）、`tests/services/reminder.test.ts`（16）、`tests/services/scheduler.test.ts`（23）、`tests/services/notification-format.test.ts`（2）。
- 单测总数从 90 增至 **176 通过 / 2 跳过**；`npm run lint` 从有 error 变为 **0 error**，并成为 CI 门禁。
- 打包体积：`461.12 KiB / gzip 94.49 KiB` → `434.68 KiB / gzip 97.19 KiB`。

### 迁移说明
1. `wrangler.toml` 新增 `[[durable_objects.bindings]] REMINDER_SCHEDULER` 与 `[[migrations]] tag="v1" new_sqlite_classes=["ReminderScheduler"]`（三套环境各一份）。
2. `crons` 从 `* * * * *` 改为 `0 * * * *`。
3. 部署前需执行 `npm run build:css`（CI 已内置该步骤）。
4. 首次部署后旧密码哈希会在首次登录时自动迁移，无需手工干预。

## [2.4.0] - 2026-07-06

### 修复：免费套餐 KV list 限额超出（回归）
- **病因**：v2.2.0 将订阅读取改为 KV `list()`；而定时任务每分钟触发（`* * * * *`）会调用 `getAllSubscriptions()` → 每天 ~1440 次 list，远超免费套餐的 **每日 1000 次 list** 上限，导致持续 429 告警。（免费额度：get 10 万/天、list 仅 1000/天）
- **修复**：读取热路径改回基于索引的 `get`（索引 + 各条目），**不再在热路径使用 list**；仅当索引缺失（首次/迁移）时用一次 list 重建并持久化。创建/删除同步维护索引。
- **自愈**：新增 `POST /api/reindex`（需登录），若索引与实际数据漂移可手动重建（单次仅 1 次 list）。
- **迁移**：从 v2.2.x（无索引）升级后，首次读取会自动用一次 list 重建索引，之后即零 list。
- **验证**：新增 KV 操作计数测试，证明定时任务路径在索引存在时 **0 次 list**；创建/删除/读取均不触发 list。

> 提示：若你不需要“分钟级”提醒精度，可将 `wrangler.toml` 的 `crons` 改为例如每 5 分钟 `"*/5 * * * *"` 以进一步降低读取次数（非必需，读取额度充足）。

## [2.3.0] - 2026-07-03

在 2.2.0 基础上继续完成可验证的 P1/P2 优化（均经 tsc + 运行时集成测试验证）。

### P0/P1 安全
- **JWT 服务端可吸销**：新增 `tokenValidFrom`（存于配置）；登出时写入当前时间，所有签发时间早于此的 token 立即失效。之前登出仅清除 Cookie，旧 token 到期前仍可用。（单管理员场景下为全局登出）

### P1 可维护性
- **通知格式化去重**：抽取 `getTypeText`/`formatPeriodText` 共用工具，消除 3 处重复；已用快照测试证明输出与重构前 **逐字节一致**（SHA-256 相同）。

### P2 数据安全
- **导出/备份端点**：新增 `GET /api/export`（需登录），以 `attachment` 下载全量订阅 JSON（含版本/时间/数量），便于备份。

### 测试
- 新增会话吸销、跨站写拦截、导出的路由测试（共 10 项 API 集成测试）。

## [2.2.0] - 2026-07-03

本版本实现了 P0 级安全/可靠性加固与部分 P2 可观测性（均已经 tsc + 运行时集成测试验证）。

### P0 安全与可靠性
- **并发一致性**：订阅存储改为按 KV 前缀列举（`list({prefix:'subscription:'})`），**彻底移除可变索引 `subscriptions:index` 的读-改-写竞态**（并发创建/删除可能丢数据）。创建/删除不再操作索引；legacy 数据仍自动迁移。
- **密钥掩码**：`GET /api/config` 对敏感凭据（TG/NotifyX/WeNotify/公众号密钥/Resend/Bark）以掩码占位回传；保存与测试时自动识别掩码并保留原值，不再向前端泄露明文密钥。
- **CSRF 纵深防御**：基于 Cookie 鉴权的写操作（POST/PUT/DELETE）校验同源 Origin，拒绝跨站写请求。
- **CSP 安全头（保守子集）**：`frame-ancestors 'none'; base-uri 'self'; object-src 'none'; form-action 'self'`（不影响现有内联脚本/CDN）。

### P2 可观测性
- 新增健康检查端点 `GET /api/health`（公开，返回状态/KV 绑定/时间，不含敏感信息）。

### 测试
- 新增 API 路由测试（健康检查/鉴权）；为 KV mock 补齐 `list()`。

> 说明：订阅读取改用 KV `list()`（最终一致，刚创建的条目可能在全球传播前短暂不在列表）；单条 `get-by-id` 仍为强一致。相比旧索引方案，以短暂列表延迟换取“不再丢数据”。

## [2.1.0] - 2026-07-03

本版本是一次面向“安全 + 正确性”的深度升级，在不改变现有功能的前提下修复了多个根因级问题。

### 安全（Security）
- **修复存储型 XSS（高危）**：后台列表/卡片/失败日志之前直接用 `innerHTML` 拼接未转义的订阅名称/备注/类型，恶意名称（如 `<img src=x onerror=...>`）会在管理员浏览器执行。新增 `escapeHtml` 并对所有用户数据转义。
- **修复邮件 HTML 注入**：邮件正文之前直接把含用户数据的内容 `replace(/\n/g,'<br>')` 插入 HTML，现已先转义。
- **调试页转义**：`/debug` 页面输出均经转义。
- **常数时间比较**：JWT 签名与第三方 API Token 改用 `timingSafeEqual`，防止时序攻击。
- **管理员密码哈希入库**：保存配置时对新密码进行 bcrypt 哈希（`HASHED:` 前缀），不再明文存储；兼容旧明文密码。
- **敏感配置禁缓存**：`GET /api/config` 返回 `Cache-Control: no-store`。

### 正确性（Correctness）
- **时区日期计算**：“剩余天数/今天到期”以前用服务器（UTC）本地午夜计算，对非 UTC 用户会出现±1 天偏差。新增 `dayDiffInTimezone`，按配置时区的自然日计算。
- **JWT 支持非 ASCII 用户名**：旧实现用 `btoa(JSON.stringify(...))`，遇到中文用户名会抛错导致无法登录；现改为 UTF-8 + base64url 编码。
- **部分配置更新不再清空其它字段**：`POST /api/config` 仅覆盖请求中显式提供的字段。
- **`reminderDays=0` 生效**：不再被 `|| 7` 误当作默认值。
- **Zod 错误访问前向兼容**：`error.errors` → `error.issues`（zod 3/4 均兼容）。

### 工程 / CI
- `wrangler.toml` 新增 `[env.staging]`/`[env.production]`（使 `deploy:staging`/`deploy:production` 可用），升级 `compatibility_date`。
- 合并两个重复且互相矛盾的 GitHub Actions 工作流为单一正确的 `deploy.yml`（typecheck+lint+test → 部署）。
- 删除误提交的 `test_output.txt`。
- 修复 `tests/services/notification.test.ts` 中无效的 mock 语句；新增 `html`/`date`/UTF-8 JWT 回归测试。

### ⚠️ 兼容性提示
- JWT 编码从 base64 改为 base64url，升级后现有登录会失效，用户需重新登录（一次性）。

## [2.0.0] - 2026-01-13

### 重大优化

#### 新增
- **TypeScript 严格模式**：启用完整的类型检查，提升代码质量
- **数据验证**：使用 Zod 库进行输入验证，保护系统安全
- **密码加密**：使用 bcrypt 对管理员密码进行哈希存储
- **增强的速率限制**：改进的速率限制机制，支持多类型限制
- **结构化日志**：统一的日志记录系统
- **错误处理体系**：完整的错误类层次结构
- **缓存机制**：内存缓存管理器，减少 KV 读取
- **单元测试**：使用 Vitest 添加测试覆盖
- **CI/CD**：GitHub Actions 自动化部署流程
- **代码质量工具**：ESLint 和 Prettier 配置
- **导出功能增强**：支持更多导出格式
- **监控和日志**：失败日志记录和管理员告警

#### 改进
- **性能优化**：批量 KV 操作，提升大量订阅时的性能
- **安全性增强**：
  - JWT Secret 最小长度验证
  - 密码哈希存储
  - 改进的速率限制
  - HTTP 安全头
- **代码组织**：
  - 模块化重构
  - 常量集中管理
  - 工具函数分离
- **类型安全**：消除 any 类型使用
- **文档完善**：
  - 添加贡献指南（CONTRIBUTING.md）
  - 添加变更日志（CHANGELOG.md）
  - API 文档改进

#### 修复
- 修复 KV 接口定义不完整的问题
- 修复速率限制配置属性名称
- 修复类型声明和导入问题

### 技术细节

#### 依赖更新
- 添加 `bcryptjs` ^2.4.3 - 密码加密
- 添加 `zod` ^3.22.4 - 数据验证
- 添加 `@cloudflare/workers-types` ^4.20241127.0 - 类型定义
- 添加 `typescript` ^5.3.3 - TypeScript 支持
- 添加 `vitest` ^1.1.3 - 测试框架
- 添加 `eslint` ^8.56.0 - 代码检查
- 添加 `prettier` ^3.1.1 - 代码格式化

#### 配置文件
- 添加 `tsconfig.json` - TypeScript 配置
- 添加 `.eslintrc.json` - ESLint 配置
- 添加 `.prettierrc.json` - Prettier 配置
- 添加 `vitest.config.ts` - Vitest 配置
- 添加 `.github/workflows/deploy.yml` - CI/CD 配置

#### 新文件结构
```
src/
├── config/
│   └── constants.ts       # 全局常量配置
├── utils/
│   ├── logger.ts          # 日志工具
│   ├── errors.ts          # 错误处理
│   ├── validation.ts      # 数据验证 Schema
│   ├── cache.ts           # 缓存管理
│   └── rateLimit.ts       # 速率限制
tests/
├── services/
│   └── subscription.test.ts
└── utils/
    └── validation.test.ts
```

## [2.0.0-beta] - 2025-12

### 新增
- UI/UX 体验升级：移动端适配优化，桌面端布局调整
- 企业微信通知优化：消息模板颜色升级
- 安全加固：HTTP 安全头，security.txt
- WeNotify 皮肤模板升级
- 核心性能优化：订阅列表并行查询
- 安全性增强：Web Crypto API 随机数生成
- 代码重构：统一农历/公历日期计算逻辑
- 仪表盘升级：动态仪表板状态
- 金额字段：每周期费用记录
- 本月预估支出：费用统计功能
- 单订阅测试通知：管理页面新功能
- 多时段提醒：支持多个每日提醒时段
- 订阅级重复提醒：单个订阅专属时段设置
- 备注输入优化：字符计数器，长备注截断
- 移动端适配增强：表单栅格优化
- 发送失败告警：失败日志记录和管理员通知
- 时间输入兼容性：支持中文标点规范化
- CSV 导入导出：批量订阅管理

### 修复
- 修复第三方 API 通知缺失订阅数据
- 修复手机端登录 Cookie 问题
- 修复部署配置 KV 绑定混乱
- 修复时间输入格式校验

## [1.0.0] - 2024

初始版本发布

### 功能
- 基本订阅管理（CRUD）
- 公历订阅支持
- 基础通知功能
- Web UI 界面
- JWT 认证

---

**说明**：
- **Added** - 新增功能
- **Changed** - 已有功能的变更
- **Deprecated** - 即将删除的功能
- **Removed** - 已删除的功能
- **Fixed** - Bug 修复
- **Security** - 安全性修复
