# web-selfhosted-relay

自部署 relay 手机入口（`/?remote=<grantId>`）的移动壳接线、失效精确文案与断线恢复状态机。产品契约：`packages/relay/SPEC.md` §3.6。

## 意图

把 `?remote=` 从「普通 Web 应用窄屏化」改为完整 web-remote-control 壳：≤767px 视口渲染 `WebRemoteControlMobileShell`，任务面经 V4 `zcodeTaskService` 合成单工作区列表；链接失效渲染 `session-expired` 精确失败屏；桌面/relay 断线后自动恢复，无需手动刷新。

## 不变量

- **probe 是链接有效性唯一事实源**：WS 升级失败（401/503）浏览器拿不到响应体；任何重试前先 probe `GET /api/remote/bootstrap/<grant>`，404 即 `session-expired` 终态，不再重试。
- **恢复 owner 唯一**：本模块状态机是唯一恢复路径；WS close → `reconnecting`（旧页面保留保草稿，经模块级 transport store 驱动 banner）→ 退避重连 → 重挂 Root（replayable snapshot 恢复）。`switcher.reconnectWorkspace` 是 no-op，不允许第二套恢复路径。
- **单工作区路由**：grant facts 是唯一工作区事实源；`switchWorkspace` 拒绝其他 key，`startDraft`/`reconnectWorkspace` 为 no-op（导航由壳内部完成）。
- **代际防串扰**：重连成功后旧 socket 的迟到 close 事件（陈旧 generation）不得触发状态机。

## 与其它模块的交集

- `@zcode/client`：`connectViaWebSocket` 建 V4 连接（services 类型由其返回值推导，不直依赖 @zcode/services）。
- `@zcode/ui`：`WebRemoteControlWorkspaceSwitcherApi`（壳契约）、`setWebRemoteControlTerminalTransportState`（重连 banner 外部 store）。
- `@zcode/shared`：失败 reason 词表（`session-expired` 复用上游词表，不新增）。
- 调用方仅 `packages/web/src/main.tsx`（`bootstrapWebApp` 顶部拦截 `?remote=`）。
