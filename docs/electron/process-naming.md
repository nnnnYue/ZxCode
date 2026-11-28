# 进程命名

## 目标

为了让开发态和运行态都能更快检索桌面端与 Agent 相关进程，应用内统一引入 `zxcode-*` 命名约定。

## 命名规则

- main 进程：`zxcode-main`
- renderer 进程：
  - 主窗口：`zxcode-renderer-main`
  - 远程窗口：`zxcode-renderer-remote-<host>`
  - Resource Manager（资源管理器）：`zxcode-renderer-resource-manager`
- host utility process：`zxcode-host-<label>`
- Agent 子进程：`zxcode-agent-<provider>-<workspace>`

统一的字符串拼装逻辑集中在 `packages/shared/src/process-names.ts`，避免 main / host / preload / services 各自散落硬编码。

## CLI 侧进程标题

CLI bundle 与插件宿主的 `process.title` 属同一命名约定（fork 品牌项，上游为 `zcode-*`，合并时 keep-ours）：

- 普通 CLI 与 Agent：`zxcode-cli`（`apps/zcode-cli/packages/cli/src/process-name.ts` `CLI_PROCESS_NAME`）
- MCP 插件宿主：`zxcode-mcp-<plugin-name>`，缺失或无效插件 ID 时回退 `zxcode-mcp`（同文件 `setPluginHostProcessTitle`）
- node_repl 宿主：`zxcode-node-repl-mcp`（`apps/zcode-cli/packages/node-repl-host/src/server.ts` `NODE_REPL_MCP_PROCESS_TITLE`）

desktop 与 CLI 两侧无共享拼装模块：CLI 标题在 `apps/zcode-cli/packages/cli/src/process-name.ts` 单点定义，desktop 侧在 `packages/shared/src/process-names.ts` 单点定义；两侧前缀必须保持一致，改名时同步更新对应 spec（`apps/zcode-cli/docs/design/v2/commands.md` §CLI Process Identity）与测试断言。

## 实现入口

- `process.title`
  - main / host / renderer preload 都会设置，提升 `ps` / `pgrep` 检索体验
- `utilityProcess.fork({ serviceName })`
  - 让 `app.getAppMetrics()` 和资源管理器里能拿到稳定的 host 名称
- `spawn({ argv0 })`
  - 给 Agent 子进程补统一的可检索入口

## 边界说明

- 开发态下，macOS Activity Monitor 或系统进程管理器的“外壳可执行名”仍可能显示为 `Electron` / `Electron Helper`
- `process.title` 更适合 `ps` / `pgrep` / 应用内资源管理器这种检索场景，不保证所有系统 GUI 都完全按这个名字展示
- GPU / Network Service 这类 Electron 内建子进程，应用内资源管理器会统一映射成 `zxcode-*`，但系统级展示仍受 Electron / Chromium 控制
- 进程发现与清理不得按进程名匹配：按 run-id / HOME 标记或 PID/进程树定位（见 `docs/desktop/e2e-process-lifecycle.md`），进程名仅用于检索展示
