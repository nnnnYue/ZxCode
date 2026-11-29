# 自部署手机远控 Relay — 规格（SPEC）

## 1. 产品规则

- 用户在自己的公网服务器上部署 `@zcode/relay`（单进程），桌面 ZxCode 主动出站连接 relay，手机浏览器经 relay 遥控桌面已有会话。**多桌面接入**：relay 按 deviceId 注册多台桌面控制连接（`controls: Map<deviceId, session>`），互相隔离；同一台桌面重启后以同 deviceId 顶替自己的旧连接（自愈）。
- 鉴权模型：**链接即凭证且长期有效**。桌面生成 grant（randomBytes(32)），手机打开 `https://<relay>/?remote=<grantId>` 即连；grant 只校验不消费，默认不存在任何时间上限（无「未使用/闲置超时失效」），刷新页面、闲置后重开、多台浏览器共用同一链接均可用。公网部署可用 `ZXCODE_RELAY_GRANT_UNUSED_TTL_MS` / `ZXCODE_RELAY_GRANT_IDLE_TTL_MS` 自设上限（语义同旧版：未使用 TTL / 首次接入后闲置 TTL，每次手机 WS 建立/断开重算）。安全代价需明示：授权链接等同长期凭证，泄露窗口等于链接寿命，请勿外传。**grant 绑定签发桌面**：签发时从控制连接上下文盖章 deviceId，手机接入后路由只发给该桌面，其他桌面不可见也不参与。
- 覆盖范围：本地工作区与远程（SSH/WSL/Docker）工作区都支持；手机附着**同一窗口 Host**，复用会话运行时，不另起 Agent、Local Host 或远程会话。
- 页面托管：relay 单进程内置托管手机静态页面（`ZXCODE_RELAY_WEB_ROOT` 指向 `packages/web` 构建产物）+ WS 转发，同进程同端口。
- relay 不解析 RPC、不保存任务队列/快照等业务状态；控制连接注册表与 attach ticket 仍是内存态。grant 落盘持久化（默认 `<cwd>/.zxcode-relay-grants.json`，0600，`ZXCODE_RELAY_STATE_FILE=off` 关闭），relay 重启后已签发的授权链接继续有效；该文件等同长期凭证库，须与部署环境同等保护。

## 2. 状态所有者

| 状态                                                                                          | 所有者                                                                     | 说明                                                                                                                                                                      |
| --------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| deployment token 校验、设备注册表 `controls: Map<deviceId, session>`、心跳                    | relay `/ws/host-control` 连接                                              | `ZXCODE_RELAY_TOKEN` + deviceId；每连接独立 reapTimer，心跳超时（60s）按 session 收割；同 deviceId 新连接顶替旧连接（superseded），旧连接的 pending attach 按离线收口     |
| grant（手机接入票据，链接即凭证，绑定签发 deviceId）                                          | relay `grantStore`（落盘 `ZXCODE_RELAY_STATE_FILE`）                        | randomBytes(32)、默认无时间上限（长期有效）；上限由 env 自设（未使用 TTL / 首次接入后闲置 TTL，每次 WS 建立/断开重算），只 peek/touch 不消费；payload={target, deviceId}；落盘重启恢复                                  |
| 一次性 attach ticket（桌面回连接票）                                                          | relay `grantStore`（独立 TTL 30s 实例）                                    | 桌面回连 `/ws/host-attach/:ticket` 时消费                                                                                                                                 |
| relay 客户端生命周期（启停/重连/心跳）                                                        | desktop main 单例 `desktopRelayClient`                                     | 由设置 `mobileRelay{enabled,serverUrl}` 驱动；app ready 启动、退出销毁                                                                                                    |
| 窗口 workspace 映射 `windowId → {workspacePath, workspaceIdentity, workspaceKey}`             | desktop main                                                               | renderer 经 `SyncWindowWorkspace` IPC 上报；main 不回查 renderer                                                                                                          |
| attach 执行（local: AttachServicePort replayable / remote: attachRemoteWorkspaceSessionHost） | desktop main `desktopRelayClient`                                          | 校验 target 与当前映射一致后才执行                                                                                                                                        |
| 远程 session presence 快照                                                                    | desktop main `desktopRemoteSessions` manager `listRemoteWorkspaceSessions` | 从 `routesBySessionId` 现算只读快照（windowId 反查 BrowserWindow），缺 workspace 身份的 route 跳过；presence 与 grant target 校验都消费它，manager 返回对象必须保留该方法 |
| 手机端连接                                                                                    | 手机 Web（零改动）                                                         | `?remote=<grantId>` → `/ws/remote/<grantId>` → 既有 ChannelClient                                                                                                         |

## 3. 接口

### 3.1 relay HTTP/WS 面（`packages/relay`）

- `GET /*` — 手机静态页面（SPA fallback）
- `GET /api/server-info` — 兼容手机端 bootstrap（`{serverId, version, authRequired:false, workspaces:[], capabilities}`）
- `GET /api/remote/bootstrap/:grantId` — 手机端工作区 bootstrap：回 grant payload（桌面签发时声明的 attach target）里的工作区事实 `{workspacePath, workspaceIdentity?, workspaceKey, expiresAt?}`（`expiresAt` 仅在部署方设置上限时返回，缺省 = 长期有效）；**只读不续期**（失效只由上限决定）；未知/过期 grant 返回 404
- `GET /ws/host-control` — 桌面控制连接（多桌面：按 deviceId 注册进 `controls` Map，互不顶替）；header `Authorization: Bearer <ZXCODE_RELAY_TOKEN>`；消息 = `zcode-relay-protocol` 控制帧
- `GET /ws/host-attach/:ticket` — 桌面数据回连（ticket 一次性、30s）
- `GET /ws/remote/:grantId` — 手机接入（grant 只校验不消费；默认无时间上限，上限由 env 自设；等桌面回连 15s 超时）
- 环境变量：`ZXCODE_RELAY_PORT`/`ZXCODE_RELAY_HOST`、`ZXCODE_RELAY_TOKEN`、`ZXCODE_RELAY_WEB_ROOT`、`ZXCODE_RELAY_STATE_FILE`（默认 `<cwd>/.zxcode-relay-grants.json`，`off` 关闭落盘）、`ZXCODE_RELAY_GRANT_UNUSED_TTL_MS`/`ZXCODE_RELAY_GRANT_IDLE_TTL_MS`（可选上限）、`ZXCODE_RELAY_TLS_CERT`/`ZXCODE_RELAY_TLS_KEY`（可选，主推 nginx/caddy 终结 TLS）

### 3.2 共享协议（`@zcode/shared/zcode-relay-protocol`）

控制帧（桌面 ↔ relay，JSON over WS）：

- `RelayControlHello{deviceId, relayToken, version}` → `RelayControlAck{deviceId}`（鉴权只看 HTTP `Authorization` 头；`relayToken` 允许为空串，仅为兼容字段保留）
- `RelayHeartbeat{at}` / `RelayHeartbeatAck{at}`
- `RelayPresenceUpdate{windows[]}`（windowId/workspacePath/workspaceIdentity/workspaceKey）
- `RelayIssueGrantRequest{requestId, target}` → `RelayIssueGrantResponse{requestId, ok, grantId?, expiresAt?, error?}`
- `RelayAttachRequest{ticket, target}`（relay → 桌面：手机已接入，要求回连）
- `RelayAttachResult{ticket, ok, error?}`（桌面 → relay：回连结果）

`RelayAttachTarget = {kind:"local", windowId, workspacePath, workspaceIdentity?, workspaceKey} | {kind:"remote", +remoteSessionId}`。

### 3.3 应用设置（`AppSettings.mobileRelay`）

`{enabled: boolean = false, serverUrl?: string, token?: string}`；main 启动读一次 + `SyncAppSettings` 即时生效（启停/换服务器重建控制连接）。

### 3.4 平台服务（`IPlatformService`，Desktop 实现，Web 返回 unsupported）

- `getMobileRelayStatus(): Promise<MobileRelayStatus>` — `{supported, enabled, connected, serverUrl?, lastError?}`
- `requestMobileRelayGrant(target): Promise<MobileRelayGrantResult>` — `{success, url?, expiresAt?, error?}`；UI 用返回 url 展示二维码。

### 3.5 桌面 IPC 通道

- `zxcode:sync-window-workspace`（renderer → main，on）— 上报 active workspace 三元组
- `zxcode:get-mobile-relay-status`（invoke）
- `zxcode:request-mobile-relay-grant`（invoke）

### 3.6 手机端 UI 契约（自部署入口 `?remote=<grantId>`）

自部署 relay 的手机页面不是普通 Web 应用窄屏化，而是完整走 web-remote-control 壳：

- **移动壳**：`?remote=` 入口以 web-remote-control shell 挂载（`webRemoteControlWorkspaceSwitcher` 必传），≤767px 视口渲染 `WebRemoteControlMobileShell`（任务首页 + 聊天页），宽视口保持 wide 布局；禁止回落到桌面壳。
- **单工作区 switcher**：v1 的 switcher 是 grant 绑定工作区的薄适配——`listWorkspaces` 用 grant facts + `zcodeTaskService.listTaskList` 合成任务列表，`onWorkspaceListUpdated` 订阅 `onDynamicWorkspaceEvent` 的 `workspace_task_list_changed`；`switchWorkspace` 只接受 grant 工作区；`startDraft`/`reconnectWorkspace` 为 no-op（工作区常驻 bridge，导航由壳内部完成）。
- **断线恢复状态机**（owner = 手机 web 入口）：WS close → `reconnecting` banner（旧页面保留保草稿，经模块级 transport store 触达）→ 每次重试前 probe bootstrap 定性：404 → `session-expired` 终态失败屏；其余 → 指数退避重连（1s→30s 上限），成功后重挂 Root 并由 replayable snapshot 恢复对话。probe 是链接有效性唯一事实源（WS 升级 503 在浏览器侧无法读取原因）。
- **失效文案**：grant 未知/过期（`ZXCODE_RELAY_STATE_FILE=off` 或文件丢失、自设上限超时）渲染 `session-expired` 精确失败屏，不再出现泛化「未知异常 + WebSocket connection failed」。

## 4. 事件顺序（attach）

```
桌面 hello（deviceId）→ relay controls[deviceId] = session（同 deviceId 旧连接 superseded 顶替）
桌面签发 grant → relay 盖章 controls 中该连接的 deviceId：grant = {target, deviceId, ttl}
手机打开授权 URL
  → 手机 GET /api/remote/bootstrap/<grant>（只读）→ 拿到该显示的工作区事实 → Root 注入 workspace tab
  → 手机连 /ws/remote/<grant> → relay 只校验不消费（peek），并 touch 把闲置上限从当前时刻重算（部署方设上限时生效；默认无上限）
  → relay 按 grant.deviceId 查 controls，把 RelayAttachRequest{ticket, target} 只发给签发桌面
    （签发桌面离线 → 手机连接被拒（503 desktopOffline），其他桌面不受影响也不参与）
  → 桌面校验 target（windowId 的当前 workspaceKey 一致 / remoteSessionId 路由存在且 attachable）
  → 桌面回连 /ws/host-attach/<ticket>（30s 内）→ relay 校验 ticket（一次性消费）
  → relay 把两端 ISocket 字节对接；桌面侧同时执行 attach：
      local:  Host AttachServicePort{clientMode:"web-remote-replayable", scope:{kind:"local"}} → port1
      remote: attachRemoteWorkspaceSessionHost() → port
  → SocketProtocol(wrapWebSocket(ws)) ↔ port 双向泵；任一侧 close → 关另一侧
  → 桌面发 RelayAttachResult；失败时 relay 关闭手机连接并回错误
  → 手机 WS 断开（刷新/断网/锁屏）时 relay 再 touch 一次：闲置从最后一次断开重算
  → 刷新或另一台浏览器打开同一 URL：grant 未过自设上限（默认永不过期）→ 重复上述流程重新 attach，链接继续有效
```

幂等/陈旧防护：ticket 一次性（重放即失效）；grant 只在部署方设置上限时按 touch 续期，过期后 touch 返回 null，不允许复活；target 校验失败拒绝 attach；桌面回连超时 15s relay 主动断开手机并回收 ticket。多端同时接入同一 grant 各自独立 attach，输入竞争由桌面 CommandInbox 串行收口。

多桌面隔离不变量：grant 的路由与可见性只由签发时的 deviceId 决定——A 的 grant 在 B 在线/离线的任何状态下都不会路由给 B；A 掉线只收口 A 名下 pending 的手机连接（按 pending 记录的 deviceId 过滤），B 的控制连接、B 的 grant、B 名下的手机连接均不受影响；A 以同 deviceId 重连即顶替自己的旧会话（自愈），A 名下手机重开链接即可恢复。

## 5. 验收场景

1. **设置驱动启停**：未配置 `mobileRelay.enabled` 时无任何出站连接；开启后建立控制连接并上报 presence；关闭后断开。
2. **本地工作区授权链路**：生成授权链接 → 第二浏览器窗口打开 → 手机端先经 `/api/remote/bootstrap/<grant>` 拿到工作区事实并注入 workspace tab（否则 Root 无 tab、页面只剩空壳）→ 手机 UI 正常渲染、replayable 快照恢复、busy 输入走 CommandInbox 串行。
3. **远程工作区授权链路**：SSH/WSL remote workspace 的 grant 打开后手机可附着同一远程会话。
4. **票据失效**：默认长期有效（无时间上限）；部署方设置 `ZXCODE_RELAY_GRANT_UNUSED_TTL_MS` / `ZXCODE_RELAY_GRANT_IDLE_TTL_MS` 后，超上限即失效且 touch/peek 均拒绝、不允许复活。ticket 重放、desktop 15s 未回连，均拒绝并给手机端明确错误。
5. **刷新与多端复用**：同一授权链接页面刷新、另一台电脑浏览器打开、断网恢复后重连、长期闲置后重开，均重新 attach 成功，无需重新扫码；桌面离线期间接入被拒（503）但 grant 不失效，桌面恢复后同一链接可继续接入。
6. **断线恢复**：手机端断网重连走既有 resync；relay 重启后桌面控制连接按指数退避重连。grant 落盘持久化（`ZXCODE_RELAY_STATE_FILE`，默认开启），relay 重启后链接继续有效；`off` 或文件丢失时链接失效，需重新扫码。
7. **桌面链路不受影响**：desktop-continuous 直连行为零变化（relay 桥接为旁路新增）。
8. **relay 无业务状态**：重启 relay 不丢数据（只丢在线态）；不解析 RPC 帧。
9. **多桌面接入与隔离**：两台桌面（不同 deviceId）同时连接同一 relay 均建立控制连接；A 签发的授权链接只路由给 A（B 的控制连接收不到 attach request）；A 掉线后 A 的链接拒绝接入（503）而 B 的链接照常工作；A 以同 deviceId 重连顶替自己的旧会话并恢复签发能力。
