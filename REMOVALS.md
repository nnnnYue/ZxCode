# 移除项清单：智谱登录、遥测与指纹

本仓库在开源代码基础上移除了与智谱（Z.ai / BigModel 平台，`zcode.z.ai`）相关的账号登录、遥测上报和设备指纹信息，以及插件商店的在线链路，主要改动见提交 `3c58a21` 与 `7b5ce75`。本文只列删除项；当前保留的能力与对外请求说明见 [README.md](README.md) 和 [NOTICE.md](NOTICE.md)。

## 一、平台账号登录

- Z.ai / BigModel OAuth 登录（`bigmodel-oauth.ts`、`browser.ts`）
- Web 端 OAuth 登录页与回调（`packages/web/src/auth/`）
- CLI 设备码（device flow）登录：`login` 命令、登录轮询与中止、TUI 登录态（`cli-oauth.ts`、`login-command.ts`、`auth-login*.ts`、`login-flow.ts`、`tui-auth.ts`、`tui-login-state.ts`）
- zhipu-account Provider 账号鉴权运行时（`standalone-account-provider-runtime.ts`）
- 启动登录门控：桌面端不再要求登录，直接进入工作台
- Coding Plan 嵌入式购买 / 升级 Webview 及登录恢复流程

## 二、zcode.z.ai 平台运行时调用

- 客户端配置与场景（client scenes）在线拉取（含下发的自动化模板目录）
- 单功能灰度下发（`singleFeatureRollout.ts`、`desktopContextPromptRollout.ts`）
- 官方 Coding Plan 网关改写（`official-coding-plan-gateway.ts`）
- 用量 / 订阅：Coding Plan 用量图表、Start Plan 余额与配额卡片、配额重置 store、套餐商品拉取
- 本地应用使用统计设置分区：App Usage 面板、热力图 / 趋势图与 `usageStats` 聚合服务
- 会话分享：分享确认 / 选择面板、分享附件服务、分享预检指纹、Web 端落地页与预览（`packages/web/src/share/`）
- 反馈工单、飞书反馈表单与社区链接跳转
- 闲时任务（off-peak）：工具、协议端口、失败重试策略与全部设置界面
- 插件商店官方市场在线自动刷新（`officialMarketplaceAutoRefresh.ts`），目录改为构建期内置离线清单
- 官方 MCP 凭据下发
- 端点工具函数死链（v3.14.3 同步审计确认零调用方后清理）：`buildRuntimeZCodeEndpointUrls`、`buildRuntimeZCodeApiUrl`、`buildBigModelApiUrl`、`buildZCodeEndpointUrls` 与 `ZCodeEndpointUrls` 接口；保留环境变量解析、provider 遗留配置导入与 `rewriteZCodeEndpointUrl` 等存活链路

## 三、自动更新链路

- `electron-updater` 依赖与 `autoUpdater.ts`
- 强更门控与提示（`forceUpdateGuard.ts`、`forceUpdatePrompt.ts`）、清单更新提供器
- 更新 IPC、更新状态窗口与设置项

## 四、遥测上报

- `/event/report` 通用事件上报端点与投递链路
- ARMS RUM：`@arms/rum-electron` 及其 patch、卫星模块与崩溃捕获；渲染进程会话遥测、用户行为轨迹、TTFT 统计
- CLI OTLP：`@zcode/telemetry` 整包（OTLP 导出器、Agent 追踪、模型 API 记录）及遥测契约
- 桌面 OTLP 导出链：资源、网络、稳定性、数据量、启动、数据库启动、MCP、会话创建等遥测源

## 五、指纹与设备标识上报

- `deviceMid` 上报：不再作为 ARMS `user.name` 上报（原 `armsUserIdentity.ts`）
- 崩溃指纹（`error_fingerprint`）上报链
- 会话分享预检指纹（`capabilitiesFingerprint` / `turnFingerprint`）

## 六、依赖与第三方声明

- 移除依赖：`@arms/rum-electron`、`electron-updater`、OpenTelemetry API 与 OTLP 导出器
- 重新生成 `THIRD-PARTY-NOTICES.md` 与第三方清单，移除上述组件的声明条目

## 七、插件商店后续清理

- 远端排序下发（`client/configs`、`pluginStoreOrder`），改为本地默认排序（`dd04568`）
- 14 个官方插件下线，移除资源与清单条目（`5879dd4`）：assess-credit、finance-search、find-clients、hexin、model-deals、pick-funds、read-macro、run-fpa、tianyancha、vet-companies、video-agent-kit、watch-positions、wind、write-research

## 八、v3.15.1 同步剔除（上游新增的已删域复活内容）

- 账号请求安全子系统：`apps/zcode-cli/packages/adapters` 的 `request-security(-edition)`、`account-request-retry`；`packages/shared/src/request-security-edition/`；desktop main 与 UI 侧同名 no-op 壳；`@zcode/telemetry` 包残留骨架（`request-observation-target` 等）与全部测试。runner 三件套（generate/stream/execution）中的账号重试与请求验证接线同步剥离
- zhipu-account Provider 规则：`config/provider/zxcode-builtin.json` 上游侧新增的 `account:zai-*`（个人/团队 Coding Plan、Start Plan、highspeed 卡）provider 规则不合入，仅保留 API key 模板
- 营销触达与奖励中心：`packages/services/src/marketing-touch/`、`packages/services/src/cloud-content/`、`packages/shared/src/{marketingTouch,rewardsBridge,rewardsEmbedded,cloudContent}.ts`、UI 侧 `components/marketing-touch/`、`rewards/`、`manual-claim-plan/`、`cloud-content-dialog/`、`global-notice/`、`sidebar-activity/`、营销导航 store 与相关 i18n key
- 高速卡（highspeed）营销分享面：分享卡（`HighspeedShareNoticeCard`）、到期自动分享链路、分享对话框与引流文案；加速执行与视觉反馈层保留为休眠态（fork 无账号 provider，永不激活）
- 会话分享 Web 落地：`packages/web-share/`、`packages/share-ui/`、`packages/web/src/share/` 页面与路由、`conversationShareInlineImages`
- Web 登录页：`packages/web/src/auth/`（WebLoginPage/WebCallbackPage/WebLoggedInWaitingPage、webAuthService、oauthStateCodec）
- 反馈工单 UI 残件：`packages/ui/src/feedback/` 剩余视图与 `useFeedbackStore` 接线、Windows 标题栏菜单组件（仅剩反馈/更新入口，fork 无消费方）
- 自动更新残留：`platformUpdate.ts`、`PostUpdateReleaseNotesDialog`、`desktopUpdateMenu`（web `remoteFrontendVersion.mjs` 保留：该文件是 `packages/web/vite.config.ts` 构建期解析 `__ZCODE_VERSION__` 的唯一依赖，删除后 web 构建直接报 `UNRESOLVED_IMPORT`；其中与自动更新无关的版本比较函数仍无消费方）
- Coding Plan 购买支付：`@stripe/*` 依赖、`CodingPlanBillingDiscount`、share-ui 内嵌购买页
- 平台端点运行时白名单新增：`packages/shared/test/pluginMarketplaces.test.ts`（插件市场 CDN `cdn-zcode.z.ai` 保留项的来源 fixture）

## 九、v3.16.2 同步剔除（随桌面 fork 基线恢复补齐）

- 桌面 fork 基线 removes：删除 fork 基线（3.15.1-ce.1，`23dae928`）不存在的 43 个上游新增 src 文件（Source Server 连接管理、database-startup、botRemoteWorkspaceResolver 等），desktop test/scripts/package.json 与根级构建配置一并恢复基线；上游改名残留的 e2e 用例清理
- 回潜清扫：上游复活的 6 个剔除域测试/helper 文件删除（electron-updater mock、`/event/report` 断言、ARMS patch bootstrap 测试、`zcode.z.ai` e2e helper 等），services/ui 两个被上游覆盖的基线测试恢复 fork 内容；`scripts/check-no-zai-runtime-endpoints.mjs` 归零
- 协议域残留：runtime headers 请求参数 schema（账号请求安全域）已随 `7b02617d` 剔除，对应的 4+1 个悬挂测试用例移除
- off-peak 休眠层遗留：上游协议整体合入带回 off-peak 休眠面（shared 协议 schema、共享迁移创建的 `off_peak_tasks` 表与 `tasks.off_peak_task_id` 列、`packages/services/src/session/offPeakResidentExecutions.ts` 等）。fork 无激活路径（桌面 Host 不下发 `offPeakToolEnabled`，工具簇不注册，UI 设置面不存在）；DB 层彻底剔除涉及共享迁移改造与基线 SQL 再生，需独立专项处理，`check-sqlite-schema.ts` 已排除未合入的 `OffPeakTaskRepo`

## 十、v3.17.2 同步剔除与补齐定案（2026-11-07，五阶段补齐工程后最终定案）

v3.17.2 合并（`11e88869`）沿用「协议/服务引擎层采纳、desktop main / ui / cli 整域保 fork 基线」策略，随后五阶段补齐工程（Phase 1–5，`4aa059db`…`11c5556f`）把非剔除域可视功能合并进 fork。本节为最终定案，全部不再跟进：

### 持续剔除域（上游新增部分一并拒入）

- 会话分享 UI 全套（ConversationShare* 7 组件 + conversationShare* 9 helper + popover 模块）、Coding Plan/Start Plan 配额桶横幅与提醒 store、余额/用量面板、模型菜单套餐徽标、OffPeak 新任务入口与回合卡、Client Scenes 服务端推荐、会话遥测域（v4/telemetry ARMS 面）、自动更新新脚本（windows-update-publisher、macos-update-manifest 等）、highspeed 查看/分享按钮、营销/推荐 hooks（上游数据源 `clientConfigService.uiPluginRecommendations`，fork 无 clientConfig 域）
- Sites「部署」侧栏入口：依赖整个 `zcode-site-plugin` CLI 域（42 文件）与 ZCode Sites 云服务，连带上游 plugin-ui 的 Sites 接线 hunk 一并拒入
- 数据同步设置面 + 远程设备管理（source-server 域 19 文件与 2371 行连接向导编排）：`remoteProjectService` 为本地持久化实现（readDirectory 读组织库，空库返回空目录），远程项目 UI 路径按 stub 降级；fork 保留旧版 Remote\*SyncDialog 与自建 relay 承担远程故事
- CLI session-data 执行面（`bootstrap/src/zcode-protocol/session-data/` + `adapters/src/storage/session-data-files/`）：项目管理页「同时删除 ZxCode 数据」的 measure/purge 在 Host→CLI 请求处失败并按 failed 计数优雅降级，项目删除本体不受影响
- 上游 openFeedback 反馈入口按钮：fork 反馈工单域已删、desktop 实现为 no-op，不打死按钮
- `sidebar-activity/SidebarBottomActivity`：纯营销 banner + highspeed 分享卡仲裁（23 行），不落盘

### 拍板放弃（fork 主动决策，非遗漏）

- workspace tab 展开视图：项目树是唯一组织视图（`specs/sidebar-project-skeleton-swap.md`）。`SortableWorkspaceSidebar`/`WorkspaceSidebarItem`/`useWorkspaceTaskLists` 双数据源、`WebRemoteControlTaskIndex` 旧形态、`DeleteAllArchivedTasksButton` 等旧骨架 43 文件退役；已知代价：手机宽屏远控且无 bridge 附着时的任务索引视图消失（窄屏首页与附着后项目树不受影响）
- 打开方式采用「增强共存」而非替换：上游系统应用查询（file-open-apps）与 fork 自选应用列表同一菜单合并（系统应用默认置顶 → custom: → 静态编辑器），见 `specs/file-open-apps-enhancement.md`

### 补齐后的休眠面（协议/接线在、运行时多数场景不触发）

- workflow blocked 通知行、MCP 工作区信任 agent 边界（trust 落库在 CLI 剔除域，UI→host→services 三层已通）、初始化失败条与 /reload（CLI 不发射 lifecycle）、远程断连横幅（桌面远程项目未合并）、项目草稿归属管道（虚拟项目域未合入）

## 十一、rebrand 协议命名空间键（keep-ours，上游同步不得回退）

- MCP `_meta` 命名空间键 `com.zxcode/request-context`（rebrand 提交 `b8ea19cf` 自上游 `com.zcode/` 改名）是 fork 品牌项。client 写入方 `apps/zcode-cli/packages/adapters/src/mcp/index.ts`（`mcpRequestMeta`）与 host 读取方 `apps/zcode-cli/packages/node-repl-host/src/server.ts`（`buildRequestMeta`）必须同键。
- 事故：v3.15.1（`6ba801ec`）与 v3.16.2（`f785503b`/`00dbc590`）上游合并把 adapters 整文件覆盖回上游 `com.zcode/`，与 host 侧 `com.zxcode/` 劈叉。host 按"安全边界"静默降级 requestMeta 为 `{}`，普通 js 调用不受影响，但 Browser Use / Computer Use 的 bridge 因拿不到 `session_id` 报 `node_repl browser request is missing session_id metadata`。2026-11-09 修复（adapters 改回 `com.zxcode/`）。
- 合并判据：上游对 `adapters/src/mcp/index.ts` 的改动凡涉及该键字面量 → **keep-ours**。守护防线：`node-repl-host/test/request-context-key.test.ts`（两侧键一致）与 [specs/zxcode-path-consistency.md](specs/zxcode-path-consistency.md) 探针 5。

## 十二、v3.18.0 同步剔除（2026-11-12）

v3.18.0 合并（`b95ebaff` sync）沿用「引擎/新功能采纳、智谱联网域拒入」策略。本节记录本轮新增剔除与拍板：

### 新增剔除域（上游 v3.18.0 新功能中的智谱联网面）

- **voice-input 语音输入**：云端 ASR（`/api/v1/asr/tickets` + WS 转发 PCM16，`voiceInputService.ts`）+ `zcodejwttoken` 登录令牌双重命中剔除域。整域拒入：`packages/services/src/voice-input/`、`packages/ui/src/voice-input/`、`packages/desktop/src/main/microphone-access/`、node.ts 注册块、ConversationComposer 接线、i18n key、e2e（asr-mock-server）。TID 常量保留为休眠。【2026-12-21 修订：收窄为智谱云 ASR 面剔除，见 §十七】
- **Web 区域化登录**（`packages/web/src/auth/webRegionalOAuth.ts`，`chat.z.ai/oauth/authorize`）与 **Web 分享管理页**（`packages/web/src/share-manage/`，zcode-server 分享 API）：随登录/分享域拒入。
- **移动推送**：`mobilePushEnabled` 设置、`webRemoteControlV2Http` 的 `/api/v1/remote/notification/events` 上报、`mobilePushConnection`——依赖登录账号与官方推送服务，拒入（`web-remote-relay/` 整目录继续保 fork 删除，自部署 relay 不受影响）。
- **插件推荐设置**：`PluginAutoRecommendationSetting`（数据源 `useUiPluginRecommendations` 读 clientConfig 在线下发）。
- **i18n 新语言（ja-JP/ko-KR/ru-RU）中的剔除域 key**：三语言文件按 zh-CN/en-US 最终 key 集白名单裁剪（各删约 880+ 条：manualClaimPlan 分享、globalNotice.highspeed、highspeed `zcode.z.ai` 下载链接、conversationShare、mobilePush、login.\* 等）。

### 上游对既有剔除域的演进（全部拒入，维持 fork 现状）

- Coding Plan 配额/用量/购买（含 CONFIRMING(type) 确认页、highspeed-owner 账号域）、off-peak 激活面、营销（marketing-touch task-completion）、自动更新（autoUpdater `resolveZcodeJwtToken` 更新 feed 鉴权、forceUpdate、manifest provider、auto-update smoke 脚本与 `UpdateStatusDialog`）、遥测（desktopStabilityTelemetry 崩溃脱敏移出、`/event/report`）、source-server/数据同步 UI（`packages/ui/src/data-sync/` 复活已清）、zhipu 账号 provider 运行时、official-mcp 凭据、clientConfig/help 在线下发、Sites（site-analytics、official-command-endpoint 身份链路）、反馈工单。

### 本轮拍板（fork 主动决策）

- **web 远控前端保 fork 平铺结构**：上游 `packages/web/src/web-remote-control/` 子目录化重构（含 regional-login 接线）拒入；上游手机草稿恢复链（依赖 `webRemoteControlBridgeRecovery`）一并保 fork 旧恢复链路。
- **CLI 凭据侧未接 keyring v2**：`adapters/src/auth/{credential-cipher,shared-credentials}.ts` 上游演进与智谱账号域（saveZaiLoginCredentials、zcodejwttoken）深度耦合，保 fork 版（AES-GCM `enc:v1`）；桌面侧 credential-security（keyring v2）已采纳，读取 fork 凭据走 `createLegacyCredentialCipher` 兼容 v1 格式。
- **UI 组件保守取 fork 版**：AssistantPreviewCards、RemoteConnectionFields/ConnectingStep、WorkspaceSidebarFooter、DesktopTopOverlay、MemorySettingsPage（settings-scope 依赖）等上游重写未采纳（fork API 面不支持或依赖剔除域）；ToolCallBlocks 分组渲染器（changes/cua/execute-group）随上游渲染重构退役。
- **conversationTimeline 保 fork 数组版**：上游「历史+尾轮」分区管线（`getConversationRowsPartition`）依赖 conversationProjectionStore 上游版，fork 侧未引入，timeline/liveTail 按数组版对齐（仅缺上游性能优化，行为等价）。
- **data-sync e2e 保留**：fork 既有数据同步 e2e 用例（测自建 relay/stub 降级路径）随上游目录重组迁至 `remote/data-sync/`，属 fork 保留域（与 source-server UI 剔除不冲突）。
- **CLI v4 遥测契约休眠面**（`contracts/telemetry`、`conversation-telemetry-facts`、`zcode-protocol-v4/telemetry`）继续保留（v3.17.2 既定决策，本地会话指标，无上报链路）。
- **ZXCODE\_ 环境键族**：上游把 `ZXCODE_BASE_URL/ENDPOINT_ORIGIN/...` 等改回 `ZCODE_*`，fork 消费基线键名不回退（判据同 §十一，以 `git show 1ed5dd2d` 全族为准）；`ZCODE_CLIENT_LANGUAGE_ENV` 为拍板例外（按上游名）。

### 采纳面备注

- 桌面 `desktopNetworkPolicy` 采纳上游 X.509 完整链验证（pkijs），剥离 `electron-updater` import 与 auto-updater 出口规则（fork 无该依赖）。
- `config/provider/zxcode-builtin.json` 采纳 revision 44（新增 `gpt-6.1-terra` API key 模板；无 `account:zai-*` 规则）。
- `session-lifecycle`/`input-prediction`/`session-features`/`conversation-quote-context` 等 CLI 本地引擎域本轮采纳（此前 v3.17.2 保基线未合）。
- **node-repl-host 0.7.0 补全采纳**【2026-11-14】：v3.18.0 合并把该插件留在坏中间态——definition 已是 0.7.0，但包内 manifest/package.json 停在 0.6.1（v3.17.2 CLI 域 keep-ours 遗留），call-ledger 只合入半套（result.ts 反伪造强化在、server.ts 账本接线缺），node-repl-host vitest 3 个账本断言挂、运行时截图下标/CUA App 身份/会话能力标签三类可信 `_meta` 键永不写回、商店对已启用用户常驻 update-available 误报。本轮按「引擎/新功能采纳」补全整套：server.ts 账本接线、browser-bridge 主线程代理、cua-broker 按条目 token 鉴权、no-progress-guard（上游 0.6.2 特性随 0.7.0 一并进入）与账本行为回归测试全量采纳；rebrand 项按第十一节回写（`com.zxcode/request-context`、`ZXCODE_PLUGIN_ROOT`/`ZXCODE_CUA_*` env、`ZXCODE_MCP_*` 双名导入、`ZXCODE_CUA_HELPER_BUILD_ID` define）。plugin.json/package.json/`NODE_REPL_SERVER_VERSION` 三处对齐 0.7.0 并重建 dist；`bootstrap/test/official-plugin-defaults.test.ts` 新增「定义 version 与包内 plugin.json 一致」守护，`test/request-context-key.test.ts` 守护保留。

## 十三、v4.0.0 同步剔除与拍板（2026-11-26）

v4.0.0 合并（上游 squash 提交 `a4b44451`，2209 文件）沿用「引擎/新功能采纳、智谱联网域拒入」策略。本轮采纳预装文档工具链（preinstalled-tools，CDN 默认基址置空）、MCP 异步连接与动态目录缓存、Skill 实时目录、Workspace 插件信任门、子代理常驻后台、回复语言、Token 预算提醒、崩溃恢复、CLI 浏览器登录态注入、Windows CMD 只读判定、会话归档批量预检删除、会话遥测休眠契约演进（本地指标）、文档四插件 0.2.10/design 0.8.0/cua 0.6.6/browser-use 0.5.2/android-emulator 0.1.3、node-repl-host 0.7.1。zod 3→4 major 迁移随上游。

### 新增剔除域（上游 v4.0.0 中的智谱联网面）

- **voice-input 复活面**：`useVoiceInputShortcut` 快捷键与 composer 接线、`docs/chat/composer-voice-input.md`、e2e（asr-mock-server 接线）随 §十二继续拒入。【2026-12-21 修订：快捷键与 composer 接线改为采纳，见 §十七】
- **Web 区域化登录演进**（`webRegionalOAuth`、`chat.z.ai/oauth/authorize`）与登录区域（plugin store regions、`usePluginLoginRegion`）：随登录域拒入，contracts/protocol 的 regions 域整体剔除。
- **会话分享 v1 演进**：services conversation-share（rate-limit 等待、artifact 校验问题码）、UI `conversation-share-interaction/`（preflight 指纹搬家）、`conversationShare.issue.*` i18n key，随 §二/§八拒入。
- **PayPal 支付中继**：`desktopWindowChrome`/`desktopMainIpcRemote` 的 `CODING_PLAN_ZAI_PAYPAL_RELAY_HOSTS`（`api.z.ai`）hunk 拒入。
- **遥测抓取面复活**：merge 在 8 个 e2e spec 与 `V4InteractionDialogs` 复活的 `conversation-telemetry-parity-capture` 断言/上报全部摘除（helper fork 已删）。
- **插件图标/目录 CDN 回流**：marketplace 图标子系统与官方 no-refetch 守卫、`cdn-zcode.z.ai` 图标/目录 URL 按 fork「图标不写 seed、运行时无 CDN fetch」不变量摘除；`OFFICIAL_MARKETPLACE_OFFLINE_ENTRIES` seed 展开恢复。
- **providerProvisioningSource 账号 token 列表**：上游 LEGACY+OAuth 会话组 key（`zcodejwttoken`、`oauth:zai*`）不合入，allowlist 维持 fork 空列表。
- **automations live-bigmodel-team / live-zapi**：真实账号域 e2e 拒入。

### 品牌回写（本轮回归面）

- HOME 数据目录 `.zcode`：merge 新增 src 2 处（browser storage-state、skills catalog）回写 `.zxcode`；workspace 级 `.zcode/config.json` 与 `.zcode-plugin` 继续保护不动。
- `ZCODE_*` env 键族：8 个键（STORAGE*DIR、CREDENTIAL_SECRET、PLUGIN_ROOT、CUA*_、PLUGIN*DATA、PROJECT_DIR、PREINSTALLED_TOOLS*_、AVAILABLE）约 60 处回归 `ZXCODE_`；例外 `ZCODE_CLIENT_LANGUAGE*` 按上游名；desktop e2e agent 侧 env（wdio ensure-e2e 注入）保上游名。
- `com.zxcode/request-context`：adapters mcp/index.ts 与 node-repl-host server.ts 取上游后回写键；守护测试通过。
- **桌面 E2E builtin provider 注入键回写（模型目录层根因，2026-11-27）**：`wdio.conf.ts` runnerEnv 注入键 `ZCODE_BUILTIN_PROVIDER_CONFIG_FILE` 是 v3.15.1 上游同步带回的上游拼写，而应用读侧 `desktopProviderConfig.ts` 只认 `ZXCODE_BUILTIN_PROVIDER_CONFIG_FILE`（v3.17.2 剔除同步已把读取侧回写，漏掉注入侧）。注入落空后 main 回退 staged app 派生路径（`.e2e-cache/<runId>/app` 不携带 config/provider，必然不存在），Host `NodeZCodeBuiltinProviderConfigSource.read()` 抛 AggregateError「均不可用」，`ProviderRuntime.start()` 连带 `modelSelection.getView()` 全部拒绝——渲染层 `modelSelectionState` 恒为 error、模型选择触发器永远 disabled，六场景 spec 死在 `selectRegistryProviderModelById` 的 waitForClickable。注入键回写 `ZXCODE_`；该键不属于「agent 侧 env 保上游名」例外族（消费方是 desktop main，非 agent）。同族第三处：`E2E_DEFAULT_ZCODE_BUILTIN_PROVIDER_CONFIG_FILE` 的值指向不存在的 `config/provider/zcode-builtin.json`（仓库实际为 `zxcode-builtin.json`），改回带 X 文件名，`provider-opencode-go.test.ts` 的同族字面量同步；shard 包装器 `run-windows-e2e-shards.mjs` 向子进程注入的 `ZCODE_E2E_RUN_ID`/`ZCODE_E2E_ARTIFACT_DIR`（reporter 读侧 d88237c7 已回写带 X）导致绿 run 汇总落错目录被误判失败（假阴性），两键回写 `ZXCODE_` 并同步 `windows-e2e-shards.test.ts` 契约断言。另有 harness 陈旧交互修复（非品牌）：上游 v3.17+ 把思考档位收进模型菜单 effort 滑杆，E2E helper `selectUpstreamThoughtLevelValue` 仍按 v3.15.1 独立 Select 交互等待永不挂载的 testid，改为驱动当前模型菜单滑杆。遗留：`toolsearch-cli-process.ts:125` 的两处无 X 注入键（CLI 读侧只认带 X，当前被 CLI 自解析掩盖）留待 toolsearch spec 验证轮处理。运行时层注意：`pnpm typecheck` 的 `tsc -b tsconfig.host.json` 会向 `out/host` 发射非打包 JS 覆盖 tsup bundle（docs/testing/conversation-session-e2e-development-workflow.md 已有构建顺序警告），host 进程会在 utilityProcess 启动即死于 shared src 的 `.js` 后缀 import（Node strip 无重映射）；E2E 前需按正确顺序重建桌面产物。
- **会话改名 Controller 路由缺口修复（产品缺陷，fork 存量非合并回归，2026-11-27）**：renderer `mutateProjectTask` 在存在 controller 时一律经 `controller.mutateTask` 路由到 Host 的 `windowHostControllerService.executeMutation`，该 switch 只处理 pin/archive/delete/delete-archived(-batch)/mark-read(-unread)/open/resume，缺 `rename` 分支——exhaustive default 抛「未知 Controller mutation」，侧栏改名（右键菜单与双击入口）在 fork 桌面端自 controller 路由引入起必然失败：renderer 收到拒绝后对话框保持打开、标题不变、无任何用户可见反馈（rename 是 useProjectTaskActions 里唯一没有 try/catch+toast 的写操作）。修复：`windowHostControllerProjection.ts` 的 mutation 联合补 `{kind:"rename"; title}`、结果联合补 `ZCodeTaskMeta`（TaskList 用空 meta 判失败提示，与直连 `service.renameTask` 合同一致），`executeMutation` 补 rename 分支回传 meta，`useProjectTaskActions.rename` 补失败 toast；`deleteArchivedTasks` 的批次结果收窄改用 `deletedTaskIds in` 判定。诊断方法备注：渲染层生产构建日志禁用，`browser.getLogs("browser")`（chromedriver）可取到「Uncaught Error」的拒绝文本，是定位 renderer 静默失败的有效手段。
- **桌面 E2E relay 配对基建缺口（已知专项，非本轮修复）**：fork「移动端远程控制」入口只认 `settings.mobileRelay`（`shouldShowMobileRelayTrigger`，未配置 relay 时入口隐藏），配对链接指向 relay origin（`grantPageUrl`：`${relayOrigin}/?remote=grantId`，relay 自托管页面）并要求 host→relay 控制面（`/ws/host-control` 的 relay-control-hello/ack/issue-grant/heartbeat）。官方 relay 时代的 E2E fixture 家族（`web-remote-control-session-events-fixture` + `obtainUnreadPairingUrl` + loopback vite 手机页）两者皆不满足：不播种 mobileRelay、fake relay 只实现手机数据面 `/api/v1/remote/ws2`、配对 URL 期待 loopback web origin——因此依赖入口配对用例（PJM 系列 before 钩子、VP12、archive-management 等）在 fork 上自 relay 收口（2026-10-23 修订）起必然失败，属基建缺口而非产品回归。回绿需专项：fake relay 补控制面 + relay origin 手机页（或让夹具搭桥 loopback 前端）。项目空间场景改以 `conversation-session-virtual-project`（VP01-11）+ `conversation-session-task-created-project-row` 验证。

### 本轮拍板（fork 主动决策）

- **no-progress-guard 跟随上游撤销**：上游 0.7.1 主动回退该特性，fork 随上游删除（§十二 0.7.0 补全工程中的 guard 部分退役，call-ledger 与鉴权保留），守护测试同步。
- **draftModelMigration 弃用**：上游草稿模型迁移依赖 clientConfig 在线下发域（fork 已删），整链不引入。
- **ConversationQuotaBanner 保 fork 休眠版**；SessionPane/ConversationRowView/TurnNavigator 保 fork 数组版渲染（上游 ItemView 分区管线不引入，同 §十二）。
- **session-data purge 演进采纳**：本地永久删除能力（`deletionPreviewBatch`），无联网面。
- **prepareAgentNodeBundle.test.ts 随上游删除**（脚本保留）。
- **offpeak-retry 激活测试继续拒入**（§九现状）。
- **SSH remote-release e2e 构建锁摘除**：`withE2EDesktopBuildLock` 属上游新增（fork ensure-e2e 无此导出），维持 fork 无锁基线；并行 runner 重建 mock-cdn 的竞争窗口为已知开发场景限制。
- **auth-config pending 车位**：`system-credential-auto-reset`（凭据安全，已采纳域）保留 pending；`logout-relaunch-login-gate`、`cn-login-stale-provider-family-domain`（登录域）删除。
- **上游 promoted pending specs（约 40 个 fork 曾裁剪用例）**：本地功能用例随上游目录整改复活，由 e2e-remote-target-specs 门禁排除出默认全量；引用已删 helper 的 19 个用例已删。

### 审计后拍板补登（2026-11-26，v4.0.0-ce.1 合并复核）

- **provider builtin 配置只在编译打包期联网刷新（二次拍板，废止同日首版「运行时保留、默认开启」拍板）**：客户端运行时不发起 `/api/v1/client/configs` 与 CDN 请求——bootstrap standalone 的 `zcodeBuiltinRemote` 接线拆除（`ProcessProviderRegistryRuntimeOptions.standalone` 仅保留凭据与旧配置导入），CLI 侧 `createCliProviderRefreshReporter` 删除，services 休眠消费方 `model-provider/zcodeBuiltinRemoteConfig.ts` 删除；provider-node 的 synchronizer/download 引擎随上游保留为休眠（无运行时激活路径，off-peak 同款）。刷新唯一路径：打包入口 `scripts/build-zcode.mjs` 自动执行 `scripts/update-builtin-provider-config.mjs`（拉索引→下载→去平台化清洗〔删 zcode.z.ai 网关模板、账号型 access、已下线平台管理外链，第三方外链保留，级联清模型规则〕→decode 校验→原子写回 `config/provider/zxcode-builtin.json`；远端 revision 不升号保留本地，网络失败保留快照并以 0 退出，不阻断离线构建）。运行时读取的始终是清洗后的仓库快照。
- **office-runtime 补采纳上游会话化 viewer**：撤销 v3.17.2「CLI 域整包回退」对本包的静默遗留（纯本地引擎、无联网面，判据「引擎/新功能采纳」）；文档四插件 0.2.10/0.2.11 版本号与引擎实现恢复一致，`.zcode/document-imports` 按品牌回写 `.zxcode`。
- **插件 MCP isolation 透传恢复**：官方插件 `isolation: "workspace"` 共享语义的生产端映射（`adapters/src/plugins/mcp.ts`）随合并恢复；消费端（`adapters/src/mcp/pool.ts`）已随上游在位，文档四插件 plugin.json 的声明不再是死配置。
- **slash 命令输入历史记录守卫恢复**：合并把 `command-center/history.ts` 的 `shouldRecordSlashCommand` 弱化成只记录 unknown（自定义）命令，已接受的内建 slash 命令（`/help`、`/model` 等）不再写入输入历史，TUI 输入召回丢记忆；按上游（与 v3.18.2 相同语义）恢复「接受的命令一律记录」，fork 已剔除 `/login`，上游对其 API-key 登录命令的排除分支无对应命令名。配套把 `packages/cli` 存量单测（cli.unit/provider-runtime-env 等）的旧品牌断言（`zcode`→`zxcode`、`.zcode`→`.zxcode`、`ZCODE_*`→`ZXCODE_*`）与随剔除域失效的期望（login/logout 不再运行 Core、遥测关闭回调、standalone providerRuntimeHeadersPort 转发已于 0c4bd7a8 拆除）清理回绿，cli.unit.test.ts 192/192。
- **CLI 用户可见文案品牌回写**：`hooks-trust-command.ts` 的 USAGE 与 trust grant 提示、`plugins-command-shared.ts` 的 scope 报错仍让用户照抄不存在的 `zcode` 命令，回写 `zxcode`；`process-name.ts` 的 `zcode-cli`/`zcode-mcp` 内部进程标题与上游逐字一致，保持不动。同轮把 `packages/cli` 兄弟套件的合并陈旧断言清理回绿：登录域整测 `tui-login-polling.test.ts` 删除（`tui-login-state.ts` 已随 3c58a218 剔除）、`tui-model-selection` 弃用该死 import 并内联 fork 生产同款判定、`tui-startup`/`browser-state-option`/`plugin-host-entry`/SEA 三件套（build-sea、sea-runtime-tools、build、upload-sea-smb）的旧品牌期望与 `__zxcode-plugin-host` 标记对齐，cli 包 46 个测试文件全绿。`packages/shared/package.json` 仍悬空导出 `"./request-security"`（目录已删、全仓无引用），留待下次剔除轮独立 commit 清除。
- **凭据装配 env 键品牌回写**：合并新并入的 `packages/shared/src/credential-security/credentialFile.ts` 把进程装配键带回上游名 `ZCODE_CREDENTIALS_FILE`（同族 `ZXCODE_CREDENTIAL_SECRET`/`ZXCODE_CREDENTIAL_SECRET_FILE` 均为 ZXCODE\_ 拼写），回写 `ZXCODE_CREDENTIALS_FILE`；setter（`zcode-server-cli` server-core）与消费端（`desktopDataBaseDirBootstrap` 清理、`services/paths.ts` 解析、SSH 共享凭据 e2e 字面量、`credential-security/CONTRACT.md` 与计划文档）同步更名。
- **回潜门禁回绿**：`check-no-zai-runtime-endpoints.mjs` 自 v3.18.0 同步起常红（5 处存量命中）且本地跑完 E2E 后必再增 6 处缓存误扫，哨兵失去回潜检测意义。处置：桌面 E2E 本地产物目录（`.e2e-cache`/`.e2e-home`/`.e2e-artifacts`/`.e2e-network-capture`）按构建产物跳过；`plugin-cdn-zip-marketplace.ts`（CDN 保留项 E2E fixture）与 `ensure-e2e-desktop-build.mjs`（记录性注释）补入允许清单；`desktopNetworkPolicy.ts` 两处注释改写去掉 `electron-updater` 字面量（保持哨兵对该符号的最强检测）；`general-coding-mode.test.ts`（v3.18.0 带入的上游用例）删除 `ui_mode_switch` 上报断言面——上报链路已随遥测域剔除，断言在 fork 无发送方必挂且未被任何门禁排除出正式集合，改写为仅保留界面模式切换行为断面。spec 同步：`specs/upstream-sync-policy.md` 门禁口径。
- **artifact scheme 劈叉修复（v4.0.0 合并回归，用户数据正确性）**：合并把读侧/扫描接线冲回上游方言——`sessions.ts` 的 `ARTIFACT_URI_SCHEME`/正则与 13 条 `instr` 引用扫描 SQL、`create-app.ts` 的 `readPromptAttachment` 与冷恢复附件门卫（基线为 30ce8b07 修复）全部回到 `zcode-artifact://`，而 fork 写侧（`adapters/storage/index.ts`）恒产出 `zxcode-artifact://`：彻底删除预检扫不到任何真实引用（purge 物理删除被引用附件、存活 fork 读不到附件），prompt 附件读取把 URI 当路径读必败。合并还把新增「批量删除预检」测试的夹具写成上游方言，掩盖该回归（同链路 `v4-gateway.ts`/`markdown-artifact-images.ts`/migrations 0026 未被冲掉，构成活劈叉）。全部回写 `zxcode-artifact://` 并恢复 fork 注释；`session-store.port.ts`/`server-operations.ts`/`session-data/index.ts` 描述性注释同步校正（migrations 0025 上游触发器按 0026 既定拍板保留）。
- **agent bundle 陈旧包护栏恢复**：合并重写 `prepare-agent-node-bundle.mjs`（83/159 行）丢掉 `9d2ff8de` 的 `buildStartedAtMs`/`mtimeMs` 陈旧包当场失败断言（产物名 split-brain 曾让旧 agent 静默进安装包）；按现行构建结构接回，暂存前校验 `zxcode.cjs` mtime 不早于本次构建开始。同轮删除 UI 侧合并带入的分享域死验收脚本 `share-selection-boundaries.mjs`（引用已剔除域 testid，全仓无对应组件）。
- **桌面 E2E harness 数据目录劈叉修复（v4.0.0 冒烟暴露的 rebrand 存量，非合并引入）**：隔离 HOME 的播种/夹具自 rebrand（b8ea19cf，2026-09-22）起写 `~/.zcode`，而 Desktop/CLI 的 HOME 级数据目录是 `~/.zxcode`——settings 播种永远读不到，应用全部落入 conversation backing workspace（`~/.zxcode/workspace/default`），所有依赖默认工作区的 E2E（含 v4.0.0 新采纳的六场景 spec）启动即挂，desktop E2E 此后在 fork 上从未真正回绿。已回写 `wdio.conf.ts` 的 `E2E_STORAGE_ROOT`、`helpers/desktop-app.ts` 共享根与 conversation-workspace matcher、以及六场景 spec 的 HOME 级字面量；workspace 级 `.zcode/config.json`、`.zcode-plugin`、`.zcode-e2e` 按 §155 保护不动。其余约 160 个 spec 文件的 HOME 级 `.zcode` 字面量为同一劈叉，列入后续 E2E 回绿专项（修正方向：跟随应用读取路径，逐文件区分 HOME/workspace 级）。
- **首次启动项目集合迁移接线恢复（v4.0.0 冒烟第二层根因）**：`0005_projects` 一次性迁移只消费传入的 settings，设计载体是 tasks-index 准备 worker（`prepareTasksIndexStorage` 第三参），但全链没人喂 settings——上游 main 只留 import 未调用，fork 侧 Host 从未接线，导致「上次打开的项目」永远迁不进项目树（离线复现：同一 settings 手工执行迁移可建出项目；E2E 现场 `projects` 表恒空）。已按既有设计接线：`prepareHostStorage`/`tasksStorageWorker` 透传 settings，`createHostDatabaseStartup.options.settings` 新增 getter，Host init-local 在 DB 启动协调器前创建 settingService 共享给 worker 与 `createLocalServices`。修后项目行出现，六场景推进到模型目录层（该层根因另查）。
- **E2E 手机 Web fixture 脚本补齐（第 5 处合并遗漏，2026-11-27）**：上游 `a4b44451` 携带的 `packages/desktop/scripts/e2e-mobile-web-server.mjs` 在合并裁决（desktop scripts 域保 fork 基线）中被丢弃，而引用它的 fixture `web-remote-control-session-events-fixture.ts` 随合并保留——手机远控 fixture 启动即死（`Mobile Web fixture exited before ready`），`conversation-session-project-management` 等依赖该 fixture 的用例文件级失败且零用例注册。按上游原文逐字节恢复该脚本，并把该 spec 的 7 处 HOME 级 `.zcode` 字面量回写 `.zxcode`（同 harness 劈叉批）。
- **web 远控 transport 测试缝合（第 6 处合并遗漏，2026-11-28）**：上游 `a4b44451` 的 `packages/web/test/webRemoteControlTransport.test.ts` 随合并保留，但导入指向 fork 拒入的 `#src/web-remote-control/index.js` 子目录桶（见「web 远控前端保 fork 平铺结构」裁决），根 vitest 收集该文件即崩，`test:engineering:affected --scope push` 在 glob 阶段失败，所有 push 被 pre-push 钩子挡下。处置：静态导入重定向至 fork 平铺 `src/webRemoteControlTransport.js`；文件尾 3 个依赖被拒模块 `createWebRemoteControlTaskViewPublisher`（上游 `webRemoteControlTaskView` 家族）的用例随模块一并删除；2 处断言回写 fork 权威语义（鉴权 URL 仅 `mid` query、身份由 `auth_init.role` 携带；waiting 超时收口 `invalid-mobile-connection`）。适配后 26/26 通过。
- **CLI 进程标题品牌收口（2026-11-28）**：废止 2026-11-26「`process-name.ts` 的 `zcode-cli`/`zcode-mcp` 与上游逐字一致，保持不动」拍板——desktop 进程名已统一 `zxcode-*`（rebrand `b8ea19cf`），CLI 侧遗留旧拼写导致 `ps` 检索出现两套前缀，且运行中的新 ZxCode.app 子进程仍以 `zcode-cli` 标题出现（用户验证发现）。全量改 `zxcode-` 前缀：`CLI_PROCESS_NAME` → `zxcode-cli`、`MCP_PROCESS_NAME` → `zxcode-mcp`（`apps/zcode-cli/packages/cli/src/process-name.ts`）、`NODE_REPL_MCP_PROCESS_TITLE` → `zxcode-node-repl-mcp`（`node-repl-host/server.ts`），spec（`apps/zcode-cli/docs/design/v2/commands.md` §CLI Process Identity、`docs/electron/process-naming.md`、`docs/monitoring/process-resource-telemetry.md`、`docs/mcp-stateless-node-repl.md`）与测试断言同步。品牌项 keep-ours，上游合并时按 fork 拼写保留。协议/格式标签（`zcode-mcp-v1`、`zcode-cli-memory-v1`、`provider: "zcode-cli"`）、module capability ID、localStorage 键、市场插件 ID、OTEL 服务名 `zcode-cli-agent` 等非 OS 进程名标识不在本次范围。

## 保留说明

- 模型推理仍可通过 API key 形式的 Provider 接入 Z.ai / BigModel（coding-plan 与标准 key），以及其他 OpenAI / Anthropic 兼容提供商。
- 桌面端本地仍会生成一个随机 `deviceMid`（存于 `~/.zxcode/v2/telemetry-state.json`），仅用作本地流式连接与手机 Relay 的连接标识，不会发送到智谱或任何遥测服务器。
- 模型请求仍会按所配提供商的协议要求附带认证与会话标识，具体见 [NOTICE.md](NOTICE.md) 的对外请求说明。
- v3.15.1 起 `packages/shared/src/zcodeEndpoint.ts` 恢复 `buildZCodeEndpointUrls` 裁剪版（仅 origin/apiBaseUrl/remoteUrl，供 web 远控前端 v3/v4 版本门槛使用）并新增 `resolveWebRemoteControlRelayWsUrl`（默认官方 relay 地址，自部署 relay 经设置覆盖）；上游 webRemoteControl manager 与 fork 自部署 `mobileRelayClient` 并存，互不替代。【2026-10-23 修订】左下角「移动端远程控制」入口已收口自部署 relay（removes 规范：不再生成 `zcode.z.ai` 官方二维码/凭据，未配置 relay 时入口隐藏），官方云中继 main 链路的整体删除为第二步专项（见 `specs/mobile-remote-entry-relay-only.md`）。
- 上游 v3.15.1 的 UI 插件、插件 UI 沙箱（`zcodePluginSandbox` preload 命名空间）、内联 Gen UI、vitest 测试体系为保留能力。

## 十四、AppSettings 死持久化字段与 toolGrouping 设置行清理（2026-11-28）

schema/协议声明了 11 个 AppSettings 字段，但全仓无生产读写方，全部移除（`validationAppSettings.ts` 完整/patch schema、protocol.ts 类型与相关默认值/归一化/迁移）：

- **移动推送**（§十二拒入后的遗留声明）：`mobilePushEnabled`；连带删除陈旧的 `mobile-event-push.test.ts` E2E、case/upstream fixtures 与 session-events fixture 的 `mobilePush` 选项分支（`settings-mobile-push-switch` 在 fork UI 不存在，该用例不可运行）。
- **自动更新域**（§三剔除后的遗留声明）：`receivePreviewUpdates`、`autoDownloadAndInstallUpdates`、`skippedElectronUpdateVersions`、`pendingPostUpdateReleaseNotes`；连带删除 `postUpdateReleaseNotesPayloadSchema`、`electronReleaseChannelSchema`、protocol 的 `ElectronReleaseChannel` 类型与 barrel 导出。
- **Source Server 启动静默重连/目录迁移**（fork 未引入 `runStartupReconnectBatch` 与 directory initialize）：`remoteStartupAutoReconnectEnabled`、`sourceServerDirectoryMigrationVersion`；9 个 E2E spec 的 seed/断言同步清理。
- **远程边界介绍已读**：`remoteBoundaryIntroAcknowledgedVersion`（剔除域 `useRemoteBoundaryAcknowledgement` 无消费方）；schema 迁移只保留 `remoteBoundaryOnboardingVersion` 存量 3→2 归位（SettingService 迁移判定仍读），`migrateRemoteBoundaryIntroAcknowledgement` 更名 `migrateRemoteBoundaryOnboardingVersion3`。
- **官方 V2 relay 设备身份**：`webRemoteControlRelayV2Device`（fork 已收口自部署 relay）；`webRemoteControlExternalRelayDevice` 为存活字段保留。
- **体验套餐推荐**：`startPlanRecommendationDismissed`（推荐 UI 域已删）；连带删除 E2E helper `seedStartPlanRecommendationDismissed` 及 highspeed 准备链中的调用。
- **内置 Agent CLI 启用列表**：`enabledBuiltinAgentCliProviders`（归一化恒等于单 ZCode Agent，无真实状态）；连带删除无消费方的 `useBuiltinAgentCli` hook 与 `lib/builtinAgentCli.ts`、`ZCODE_ENABLED_AGENT_PROVIDERS`、`normalizeAgentProvidersToZCodeAgent` 及 `migrateLegacyBuiltinAgentCliProviders` 迁移。

同轮清除三个 toolGrouping 死设置行（上游已退役工具分组渲染、上游已删设置行；SettingsPage/settingsPageHelpers/settingsSearchIndex/i18n 由对应清理提交承载）。相关 spec 文档已标注 fork 现状（mobile-event-push、auto-update 三篇、r3 架构 8.4.4、remote-device-connection-ux、relay-v2-pairing、coverage matrix/case catalog 的 MP 与 CR-01 节）。

## 十五、遥测域死代码与残留清扫（2026-11-28）

上游远端遥测链路（CLI OTLP、ARMS RUM、`/event/report`、自动更新）经 §一~§十三 已整体移除，本轮清除其残留的死代码、悬挂测试、构建配置与文档/第三方台账，无行为变化：

- **desktop 构建配置**：删除 tsup.config.ts 死函数 `resolveBuildPackagedAgentTelemetryEnv`（`service.name` 默认 `zcode-cli-agent`，唯一调用方为其自身测试）与私有 helper `resolveZCodeEnv`；拆除 `buildTimeConfigDefines` 接线并删除 `scripts/build-time-config.mjs` 及其测试（`__ZCODE_ARMS_RUM_ENDPOINT__`/`__ZCODE_TELEMETRY_REPORT_ENDPOINT__`/`__ZCODE_AUTO_UPDATE_ENABLED__` 生产源码零消费方）；vitest.config.ts 删事件上报 define 注入、`@arms/rum-electron` 悬挂别名（指向不存在的 mocks 文件）与 `scripts/ci/ci-telemetry-keyword-guard.test.mjs` include（目录不存在）；ensure-e2e-desktop-build.mjs 构建指纹删 `ZCODE_PACKAGED_AGENT_OTEL_*` 与 `CI`/`CI_COMMIT_*` 条目（唯一读取方为上述死函数）；build-desktop-agent-cli.mjs 删对已不存在目录的 `@zcode/telemetry` 登记（`bootstrap:with-remote` 路径会硬失败）；desktop package.json 删指向不存在脚本的 `e2e:telemetry:fields`。
- **desktop 测试**：tsupChunkIsolation.test.ts 删 OTLP env 映射 3 用例；删除 spawn 已不存在 `ttft-otlp-receiver.mjs` 的 conversation-session-ttft-stages/diagnostics 两 E2E、`ttft-otlp-fixture.ts`、cases/upstream fixtures 与 wdio.conf.ts 四处接线（本地日志版 conversation-session-ttft-local-logs 保留）；windows-agent-metric-probe-absence（PRT-024 红线守卫）保留，仅修注释中的文档引用。
- **CLI bootstrap**：整删双重悬挂的 tests/telemetry-bootstrap.test.ts（import 的 src 文件与 shared 导出均已不存在）；script-workflow-child-runtime / protocol-runtime-shutdown / zcode-protocol-telemetry-lifecycle 三测试剥离 `@zcode/telemetry` mock、死断言与 `ZCODE_TELEMETRY_RUNTIME_SURFACE` 注入后保留（协议生命周期等存活覆盖不变）；删除孤儿类型 `AgentTelemetryRuntimeOwner`（contracts）与死字段 `ZCodeAppOptions.telemetryOwner`（无 setter/reader）。
- **休眠契约保留拍板**（沿用 §十二/§十三）：core `RuntimeTelemetryFacade`/`NOOP_AGENT_EXECUTION_TELEMETRY` 与 contracts `AgentExecutionTelemetryPort` 注入缝、runtimeEnv 的 `OTEL_*` 子进程剔除名单（防泄漏 + 用户 Bash/tool 子进程仍经 passthrough 保留）、v4 本地 TTFT/会话指标 stdio 链路、deviceMid 仅本地生成，全部保留不动。
- **文档**：删除 docs/monitoring 28 个描述已移除远端链路的 A 类文档、dashboards 目录、3 个 local-ttft 证据 json、docs/trace/chat-error-banner-attribution.md、docs/desktop/build-time-optional-capabilities.md；瘦身保留 conversation-telemetry-v4.md、ttft-stage-telemetry.md、cli-agent-telemetry.md、trace/reference 三件、desktop-renderer-user-action-trace.md（删远端导出/验收/灰度面，保留休眠契约与本地链路面，头部加状态注）；monitoring/README 改写为存留文档索引；issues/ttft-stage-telemetry 01/02 加历史注；同步约 20 处入链（ConversationRowView/pluginManagementService 源码注释、feature-boundary-planner 技能 feature-graph 与 cross-products、docs/testing 断链、case-catalog/coverage-matrix 的 create-telemetry 条目、dynamic-workflow execution-engine 等）；docs/trace/archive 归档件与 superpowers 历史计划不动。
- **third-party 台账**：`node scripts/licenses.mjs notices` 按当前 lock 重新生成 THIRD-PARTY-NOTICES.md 与 third-party/inventory.json：`@arms/*` 三条与 16 条陈旧 `@opentelemetry` 导出器/sdk 条目随已删依赖消失，@sentry 链传递引入的 `@opentelemetry/api@1.9.0` 按实保留。

## 十六、v4.2.0 同步剔除与拍板（2026-12-08，合并 82a618d4）

合并上游 `82a618d4`（chore: sync ZCode source v4.2.0）后的剔除与回写台账。保留的新功能：Chrome 扩展桥（`chromeExtension` 模块 + MV3 扩展资源，品牌回写后采纳）、New Tab Launcher、Managed Worktrees 任务体系与设备级 inventory（fork 侧栏 ManagedWorktreesDialog 所需的 per-project 盘点方法在 services 契约中与上游新 inventory API 并存）、附件预览侧栏与「用 ZxCode 打开」文件关联、GitPane、feedback-privacy 脱敏纯函数（日志导出/诊断链路消费，非工单上传）、GLM-5.4 / MiniMax M4 / Gemini-4 / TokenHub 内置 provider（经 `update-builtin-provider-config` 清洗）、模型重复循环守卫、tasks-index sqlite 恢复与 WAL 完整性校验、数据目录迁移、chokidar awf 崩溃 patch、5 个新 locale。

**拒入（modify/delete 维持删除 100 项 + 3 项跟随上游删除）**：
- 账号/OAuth：`coding-plan-api-key.ts`、`standalone-account-provider-runtime.ts`、`auth-login.ts`、`accountProviderRequestAuthService.ts`、`desktopOAuthDeepLink` 并入 desktopDeepLink 的 OAuth 路由、`useOAuth`/`useRootOAuthEffects`/`webAuthService`/`browserOAuthCredentialRepo`、`WelcomeScreen`、login e2e 全套。
- zai 业务 token 链：`zai-business-token-cache.ts` 及测试随上游删除（fork 零引用，跟随删除）。
- 遥测：`shared/telemetry.ts`、`conversationShare`/`usage-stats`/`bigmodelUsageQuotaProvider`、`UpdateStatusDialog*`、`appTelemetry`、`UpdateStatusDialogController`、`/event/report` 断言面（conversation-session-telemetry failure-attribution / interrupt-source 两 e2e 与 `conversation-telemetry-parity-capture.ts` helper——上游 ARMS 事件上报验证面，非 fork 本地 TTFT 域）。
- 会话分享：`conversation-share` 服务三件、`conversation-share.ts`/`conversation-share-tool-presentation.ts`、`ConversationShareWarningGroups.tsx`、`web/share-manage/manageCopy.ts`、SessionPane/SettingsPage/settingsPageConfig 分享接线。
- 营销/权益：`globalNotice.highspeed.*` 分享引流文案 190 键（10 locale，含 `zcode.z.ai` 下载语，guard 脚本拦截）、Start Plan 推荐接线（`useStartPlanRecommendation`/SubagentsSection 注入/ChatErrorBanner team-plan 分支）、海外加油包原型三文档、`guide-coding-plan` skill。
- 自动更新：`autoUpdater.ts`、`update-signature.cpp` + 测试 + CMake 目标 + `--with-update-signature` 打包 flag、auto-update smoke 脚本、desktop package.json 复活的 `@arms/rum-electron`/`@opentelemetry/*`/`electron-updater` 依赖、`shared/update.ts`、PostUpdate/SkipUpdate/QuitAndInstall 通道。
- off-peak 激活面：host 装配（`OffPeakTaskRepo`/`getOffPeakRequestAuthBuilder`）、main 调度回调（forwardOffPeakRunResult/wakeOffPeakScheduler）、ConversationTurnGroup OffPeak 卡、TID_OFFPEAK_* 12 个 test-id、services `offPeakTaskService` 装配。休眠契约（offpeak-port stub、core off-peak 目录类型）沿用 §不变量。
- 其他：Coding Plan 购买 webview 通道（`CodingPlanWebviewChannels`）、feedback/tickets 通道、麦克风云 ASR 通道（麦克风系统权限的三个 IPC 通道自 §十七 起引入）、data-sync `DataSyncDialog`、Coding Plan quota banner 拒入延续（§十三）。

**品牌回写（合并带入的漂移，逐项回写 fork 拼写）**：
- `wdio.conf.ts` E2E 入口 `dist/zcode.cjs`→`dist/zxcode.cjs`（第 6 处同型漂移）；`installer.nsh` 卸载清理取上游两遍校验实现后全量回写 `ZXCODE_*` 常量与「ZxCode」文案；doctor 脚本 env/路径、`run-macos-stapler.sh` env 键、browser-use 规格文档同型回写。
- channels.ts IPC 键（zxcode: 前缀 + 新通道回写）、`desktopDeepLinkUrl` scheme `zxcode`、`shared/paths.ts`/`settingService.ts` 的 `.zxcode`/`ZXCODE_*`、`shared/model-selection.ts` 分隔符、`project-sidebar` 契约（ManagedWorktree 类型恢复）、`zcode-server-cli` cli/core 的 `ZXCODE_VERSION` 等 4 键、desktop `desktopHostProcess`/observer 的 `ZXCODE_*`、host/index 与 main/index 以基线重建后嫁接上游合法新增（chrome-extension、managed-worktree inventory router、UpdateDataBaseDir、附件打开全链、浏览器预览源地址）。
- `packages/client/src/globals.d.ts` 以基线重建 + 嫁接 `updateDataBaseDir`/`onOpenAttachmentPaths`/扩展通知声明（基线即缺的 window 声明补齐）。

**接入缝修复（悬空导入级）**：`packages/services/src/accessor.ts`（上游组装根带回 13 项剔除域服务字段，61 个 tsc 错）按基线重建 + 仅嫁接 `managedWorktreeInventoryService?`；`zcodeAgentService.ts`/`platform.ts`/`test-ids.ts` 同型重建（fork test-id 16 个恢复）；`architecture-policy.yaml` 与文件树重新对齐（上游登记的 fork 已删模块清账）。

**provider 配置**：`zcode-builtin.json`（上游改名前文件）经 rename-detection 冲突按「取上游 + 本地清洗」处理：GLM-5.4/MiniMax M4/Gemini-4/TokenHub/opencode-zen-google 等模板采纳，`account:zai-*`×5/`account:bigmodel-*`×5/zcode.z.ai 网关/zhipu-account access 全部由 `scripts/update-builtin-provider-config.mjs --local` 清洗（revision 48→53，decode 校验通过，违规字面量归零）；`zcode-builtin.test.json` 为清洗管线测试输入，按上游镜像整体取用。

**拍板延续与新增**：
- quota banner 三件套保 fork 版（§十三延续）；highspeed 加速执行域保留、营销分享面剔除（§八延续）；conversation-session-telemetry 两 e2e 判定为上游 `/event/report` 验证面，删除（修正本轮初审「fork 自有域」误判）。
- `subagent-selection.ts` GLM-5.3-Flash 默认规则保留：仅作用于用户自配 plan provider 的子代理默认模型选择，无购买/账号接线。
- desktop host 新增 `ZXCODE_REMOTE_MEDIA_RANGE_PREVIEW_ENABLED`/`ZCODE_PROCESS_LABEL` 统一为 `ZXCODE_*` 拼写（生产方与消费方同侧）。
- Sites 入口（new-tab-launcher 的 `useMarketPluginUi` 链）以 no-op 占位：Sites 部署域维持剔除（§二）；`settings.plugins.marketplace.recommendTitle`/`settings.memory.viewer.disabled` 两个 en 死键删除。
- feedback-privacy 脱敏模块保留并登记（消费方为 exportLogs/RemoteConnection/CLI 日志序列化，属隐私脱敏基础设施，非 §四遥测上传）。

**审查修复与接线缝合轮（同日，构建链验证后追加）**：
- core 测试 21 失败清零（5 处 src hunk 恢复 + 16 处测试方言修正，失败集为基线严格子集）；desktop 缝合 10 项（chrome-extension 资源品牌回写：manifest/_locales/icons；`windowHostAttachmentRpcPolicy` 频道白名单从 registry 拆出并登记架构豁免）；services `memoryService` 的 workspaceIdentity 数据根统一；合规面：guard 脚本拦截面增强、`third-party/inventory.json` 重生成（剔除域许可清账）、孤儿登录 e2e 删除、智谱版权文案回流清除。
- `apps/zcode-cli` 域三个漏网缝合点（旧守门只覆盖 `packages/` 主链与 desktop，构建链验证才暴露）：adapters 恢复上游保留域改动（`windows-executable.splitWindowsPath` Windows PATH 带引号修复、`runner-runtime-headers.RuntimeHeadersRefreshError` 请求前刷新流——此前被误裁而消费方已取上游）；shared `browser-use/commands.ts` 补回上游新增的 `openScope`/`releaseScope` 命令成员（错向保 fork 版致 node-repl-host 类型断裂）；bootstrap `zcode-protocol-entrypoint.ts` 按 fork 形态重做接线——该文件自 v4.0 同步起即整体取上游而依赖模块被拒入、从未编译通过（存量破损，本轮构建链首次暴露）：官方插件命令代理端点（上游 zcode-server 转发链）、ARMS 遥测引导、凭据 Host 桥接（`interaction/requestCredentialCipher` fork 桌面 Host 无实现且 fork 凭据仓库为同步接口）三域省略，官方 MCP 身份头端口桥接按上游重建为 `zcode-protocol/official-mcp-auth-port.ts`（host 未登录时结构化降级），`ZCODE_`→`ZXCODE_` env 拼写回写。
- provider-node 测试对齐（三个失败均为 f9efa70a 存量，非本合并引入）：ox-alpha/GLM 家族 Responses 值域按 modelRules+modelApiRules 叠加机制修正断言；`account:zai-start-plan` access 断言改为剔除断言（生产配置基线即 0 条 providerRules，引用 §十六 provider 清洗）；synchronizer mock 违例返回值按 `ZCodeBuiltinDownloadResult` 联合契约修正。
- `tools/prompt-trajectory` 4 处类型修复（基线存量欠债）：`ccRequestPath` 贯穿录制链、modelSelection 改标准 `{providerId, modelId, options}` shape（原对字符串做对象展开）、fixture 接口补 `modelProperties`。
- i18n：附件截断标记 `[内容过长，已截断]` 从 lib 硬编码改为 `chat.attachments.inlineTextTruncated` 键（10 locale 全量补译，截断标记进正文必须随界面语言）。
- bootstrap 测试域：`account-config-delivery` 的 zhipu 账号域交付用例按 §一/§八/§十六 改写为剔除断言（`providerUpdateAccountConfig` handler 已删、src 为编译 stub、宿主发送端 0 消费）；`cli-session-control/runtime.test.ts` 修复上游自带的测试/合同偏差（`createSession` 入参 `cwd` 不在 0.14 规格 strictObject、`mutationResultSchema` 要求回执 `requestId`）并补 `ZXCODE_STORAGE_DIR` 漏改。

**v4.2.0 审查清理轮（2026-12-09，红线扫描合规残留清理）**：
- OAuth 孤儿 e2e 删除收尾（补齐「孤儿登录 e2e 删除」未竟，删除前逐项 grep 零引用取证）：删 `auth-config/session/{access-token-401,jwt-401}-auto-logout.test.ts`、`auth-config/login/manual-review/pending/{login-page-layout,start-plan-cn-unlinked-login}.test.ts` 与对应 `fixtures/cases/auth-config/*.json` 5 个（无 spec 消费的 replay 数据）；`remote-control/authentication/web-remote-control-auth-gate.test.ts` 整删——fork renderer 已零渲染 `web-remote-control-auth-required`/`web-remote-control-login`/`TID_OAUTH_LOGIN_BUTTON`/`TID_OAUTH_CANCEL`（两条用例的断言对象全部不存在，非仅 :101 一段），relay auth-gate 域本身保留（`web-remote-control-auth-gate-fixture.ts` 仍被 mobile 会话 spec 与单测消费）。
- helper 接线连带：`oauth-completion-race-fixture.ts`/`access-token-401-fixture.ts` 并非零消费——`wdio.conf.ts` import + before/after 接线（本轮清单误判）；两 helper 的 spec 门控目标（oauth-completion-race/logout-relaunch-login-gate/credential-store-recovery/project-location-decrypt-recovery）全部不存在，删除两 helper 并同步摘除 wdio.conf 接线 18 行。
- 悬空登录 TID：删 `TID_OAUTH_LOGIN_BUTTON`/`TID_OAUTH_CANCEL`/`TID_OFFPEAK_CREATE_CARD`/`TID_OFFPEAK_CREATE_OPEN`（清单记作 TID_OFFPEAK_OPEN，实名 CREATE_OPEN；:884「fork：TID_OFFPEAK_* 随 off-peak 激活域剔除」注释自此成立）。`TID_LOGIN_TRIGGER`/`TID_LOGIN_USE_API_KEY_BUTTON` 保留：仍有 conversation-session 域 e2e 消费（branching/composer 文件属 v4 会话所有者，本轮不越域），其登录流断言在 fork renderer 上已不可达，待会话域清理时随行处理。
- 分享孤儿组件：删 `packages/ui/src/ConversationShareLinkRow.tsx`（全仓零消费，`conversationShare.*` locale 键已删，渲染必抛未知消息；无 barrel 导出需清理）。
- cli-diagnostic-evidence-smoke 修复：反馈归档 API `createFeedbackDiagnosticArchive` 已随 `3c58a218` 全仓消失，悬空不止清单一行——bundle 入口与 14 个归档检查（native-stack/runtime-diagnostics/usage-counts/upload-redaction 等）全部死路。重写为仅保留 CLI 内存诊断验收（manifest 哈希收敛到仍在用的 4 个源、`exit-*`/`capture-*` 保留、capture 只断言分配证据与 bundleSha256），`node packages/desktop/scripts/cli-diagnostic-evidence-smoke.mjs` 7 项检查全绿。
- web vite 死 define：删 `VITE_BIGMODEL_OAUTH_ORIGIN` define 与 `resolveBigModelApiOrigin` 调用点（src 零消费无出网；该函数在 shared 另有 legacyZCodeConfigProviderReader 活消费，函数保留）。
- PreviewPane 内联编辑死文件：删 `previewPaneFileEditContent.tsx`、`store/previewEditGuardStore.ts`（上游 v4.2.0 移除内联编辑与未保存守卫，fork 孤儿零引用，含 helper 导出与 barrel 核对）。
- `windowHostSessionsIndexObserver` mobile-push 死段裁剪：`onRunStarted`/`onNotification`、`notificationRuns`、live delta sha256 全无消费者（main/index 明示推送域不接线，唯一创建点 windowHostControllerService 不传回调）；`applyFrame` 的 `live` 参数、snapshot 内 run owner 簿记随行收敛，订阅/恢复/暂存逻辑不动。
- 用户可见品牌文案回写 ZCode→ZxCode（bb8efa37 先例延续；`official-marketplace-offline-entries.ts` 上游 CDN 署名按既有裁决豁免不动）：`permission/broker.ts`（权限拒绝文案）、`subagent/completion-notification.ts`（"was stopped by ZCode" 系统通知）、`tool/search/mcp-diagnostics.ts`、`mcp/runtime/session.ts`（"ZCode MCP settings"）、`tool/handlers/read.ts`（video input limit）、`tool/handlers/agent.ts`（"ZCode subagent" ×2）、`system-reminder/incoming-message.ts`（USER_STEER_SUFFIX + SUBAGENT_PERMISSION_GUIDANCE）、`runtime/helpers/conversation-quotes.ts`（bot 投影说明）、`context/sections/env-info.ts:226`（session context 附带说明）、`bootstrap/app/official-plugin-definitions.ts`（browser-use/restore-legacy-sessions/plugin-creator/skill-creator 描述 + ZCode Guide 全量展示文案，仅动品牌串，与并行 WIP 的 `mcpServerHostModule` hunk 无重叠）。断言面同步：core/cli/bootstrap 12 个测试文件的期望串、`runtime-input-presentation.json` user_steer 模板、plugin-discovery-search `catalog.json` 四个 fork 自有插件条目（CDN 上游条目不动）。`cli/src/headless-workflow.ts` 注释里引用的错误文案同型回写。
- 清理波及的 spec 名残留：`e2e-startup-credentials.ts` 摘 jwt-401 死分支（+`e2eStartupCredentials.test.ts` 对应用例）、`coding-plan-mock-env.ts` 摘 start-plan-cn-unlinked-login 死条目。
- 验证与残留披露：`npx oxlint` 全部改动文件 0 error（wdio.conf 3 个 warning 为并行改动域存量）；core 定向测试失败集经 stash 基线对比确认与改动前完全一致（存量漂移，非本轮引入）；cli `headless-workflow` 27/27（core dist 重建后）；desktop 工程测试 e2eWorkerEnvironmentResolution 4/4、e2eStartupCredentials 53/53、codingPlanE2EMockEnv 27/27。未清残留（登记待后续轮次）：`webRemoteControlAuthGateFixture.test.ts` 依赖的 `mapClientScenesToDraftSuggestedPromptItems` 在 ui v4 已不存在（并行会话域改动波及，19 failed 存量）；`env-info.ts` 的 "ZCode Desktop Context" section 命名域跨 3 个测试文件断言，未随本轮单行改动；e2e-startup-credentials/coding-plan-mock-env 列表中更早轮次的死条目（voice-input/marketing-touch-rewards/subagent-coding-plan-login-catalog-stale 等）非本轮删除波及，未越界清理。

## 十七、voice-input 重新引入：自配 OpenAI 兼容转写（2026-12-21）

§十二 / §十三 的「整域拒入」收窄为「智谱云 ASR 面继续剔除」。fork 的语音输入规格见 [specs/composer-voice-input-custom-asr.md](specs/composer-voice-input-custom-asr.md)。

**继续剔除**：

- 云端 ASR 链路：`/api/v1/asr/tickets`、`/api/v1/asr/realtime` WebSocket、`zcodejwttoken` 读取、登录门控（`useZCodeStore(state => state.user !== null)`）。
- 上游文档与 e2e：`docs/chat/composer-voice-input.md`、`packages/desktop/test/e2e/helpers/asr-mock-server.ts`、`composer-voice-input.test.ts` 及其 case / upstream fixtures。

**采纳上游**（合并时取上游，再重套 fork 改动）：

- `packages/ui/src/voice-input/`。fork 改动固定为：`useComposerVoiceInput.ts` 的登录门控换成 `resolveVoiceInputConfig(settings).configured`、录音到达 `maxDurationSec` 自动结束；`voiceInputFailure.ts` 的 `unauthorized` 改为 toast。
- `packages/desktop/src/main/microphone-access/` 原样。`MicrophoneAccess` / `ResetMicrophoneAccess` / `OpenMicrophoneSettings` 三个 IPC 通道随之引入，键名用 `zxcode:` 前缀。
- 接线：`ConversationComposer`、`SessionPane`、`LexicalChatInput`（`onUserInputStart`）、`ShortcutSettingsSection`、`shortcutCommands.ts`（`toggleVoiceInput`）、preload 与 renderer 平台桥、`voiceInput.*` i18n key。
- `allowEscapeStopOutsidePane` 布线：主对话区 `WorkspaceShellLayout` → `V4WorkspaceChatArea` → `WorkbenchShellBinding` → `WorkbenchLeafPane` → `SessionPane`，另一条 `WorkspaceShellLayout` → `V4ChatPane` → `SessionPane`。v4.2.0 合并只带入了 `SessionPane` 内的判定，上游两处传参都漏接，导致焦点在对话区外时 Esc 停止与 Composer 快捷键都不响应；随本节按上游补齐。

**fork 自有（keep-ours）**：

- `packages/services/src/voice-input/`：沿用 `IVoiceInputService` 合同，实现为缓存 PCM16、`finish` 时把整段 WAV 上传到用户配置的 `POST {baseUrl}/audio/transcriptions`。`ServiceChannels.VoiceInput`（`"voice-input"`）名称沿用，实现为 fork 版。
- `AppSettings.voiceInput`、`packages/shared/src/voiceInputSettings.ts`、设置页「自定义 → 语音输入」卡片、凭据键 `voice-input:asr:api-key`。
- e2e：`composer-voice-input-custom-asr.test.ts` 与 `voice-transcription-mock-server.ts`。

**边界**：仅桌面端。`voiceInputService` 只在桌面 base 连接接入（`packages/client/src/remoteServiceAccess.ts` 能力开关、`packages/client/src/messageport.ts` 连接选项、`packages/desktop/src/renderer/src/main.tsx`），不进 `windowHostAttachmentRpcPolicy` 的手机远控频道白名单。

**合并判据**：上游对「采纳上游」路径的改动取上游后重套上述 fork 改动；「fork 自有」路径 keep-ours；清扫轮不得再按 voice-input 剔除域删除以上路径。
