# 动态工作流本地 offer 与用户选择

## 背景

去平台化后 fork 不再有 z.ai 远端 `client/configs` 来源，也不再保留旧版
`AppSettings.dynamicWorkflowEnabled`「工作流（实验）」开关。动态工作流统一采用上游
4.2.0 的「提供 + 用户选择」模型，但提供（offer）只来自本地，不发起任何外部联网请求。

## 产品规则

- **设置入口**：设置 → Agent 能力 → 行为与工具 →「动态工作流」，260px 三模式下拉
  （关闭 / 通过命令启用 / 始终开启）。快照就绪且 `offeredMode` 可读时行始终渲染；
  `offeredMode = disabled` 也渲染，「默认」标签落在「关闭」上。快照加载中、读取失败、
  或旧 Host 未返回 `offeredMode` 时不渲染。
- **用户选择永远优先**：`AppSettings.dynamicWorkflowMode`（`disabled` / `onDemand` /
  `alwaysOn`，缺席表示跟随 offer）。选回与 offer 相同的模式会删除选择（空串哨兵）。
  修改立即生效：新会话/恢复会话使用新模式，在线 CLI 立即收到
  `workspace/updateDynamicWorkflowPolicy`，不需要重启应用。
- **本地 offer 档位**（desktop main 在 fork Host 前写定 `ZXCODE_DYNAMIC_WORKFLOW_MODE`，
  Host 只消费）：
  - 未打包 dev：shell 里的合法值优先透传；非法值丢弃。
  - 打包 preview：固定 `alwaysOn`，忽略 shell。
  - 打包 production：不写入，且继承值必须删除（防 shell 走私）。
  - 无 desktop main 的 Web/server Host：直接读自身进程环境。
  - env 缺失时 offer 为 `disabled`。不接回 `codingPlanSubscriptionService` /
    `/api/v1/client/configs`，动态工作流链路不发起外部联网请求。
- **旧数据迁移**：设置读取时，若存在旧键 `dynamicWorkflowEnabled === true` 且没有有效的
  `dynamicWorkflowMode`，一次性映射为 `alwaysOn` 并落盘删除旧键；false 直接删除旧键。
  迁移是读取边界上的纯函数，幂等。

## 状态所有者与接口

- 唯一持久化所有者：`AppSettings.dynamicWorkflowMode`，经 `ISettingService` 写
  `~/.zxcode/v2/setting.json`。
- Host offer：`resolveDynamicWorkflowOffer()` 进程内闩住一次，输入是
  `resolveDynamicWorkflowClientConfig({ remote: undefined, env: process.env })`。
- 生效模式：`applyDynamicWorkflowUserMode(offer, userMode)` 是唯一折叠实现。本机设置权威
  由 `resolveDynamicWorkflowUserMode` 每次现读；desktop-attached remote Host 使用
  desktop 推来的值（`syncDynamicWorkflowUserMode`）。
- renderer 只读投影：`getDynamicWorkflowClientConfig()` 返回 offer + 最新用户选择，
  与 `resolveDynamicWorkflowGate()` 共用同一计算；`dynamicWorkflowAvailabilityStore`
  是 renderer 唯一副本。
- 协议层的会话 flag `dynamicWorkflowEnabled` / `dynamicWorkflowMode` 保持不变，仍由 Host
  在 create/resume/policy 中按生效模式下发；本次删除的只是 AppSettings 的旧布尔开关。

## 不变量

- 无外部主动联网：动态工作流 offer 不请求远端配置；Host 折叠只读进程 env。
- UI `enabled` 与会话 gate 恒等（同一份 offer + 同一用户选择）。
- 设置行可见性只依赖快照 ready 与 `offeredMode` 可读，不依赖 offer 是否 enabled。
- production 不写 `ZXCODE_DYNAMIC_WORKFLOW_MODE`；preview 恒 `alwaysOn`；dev 只接受合法覆盖。
- 修改 `dynamicWorkflowMode` 不要求重启；旧 `dynamicWorkflowEnabled` 不再被读取或写入。

## 验收场景

1. 全新 production 配置：设置行可见，默认「关闭」；选「通过命令启用」后新会话获得
   onDemand 工具面，自动化页出现「工作流」tab，无需重启。
2. preview 打包：设置行默认「始终开启」。
3. dev shell 设置 `ZXCODE_DYNAMIC_WORKFLOW_MODE=onDemand`：设置行默认按需，用户选择可覆盖。
4. 旧配置 `dynamicWorkflowEnabled: true`：首次读取后 `dynamicWorkflowMode = alwaysOn`，
   旧键从 `setting.json` 消失。
5. 远端 workspace（SSH/WSL/Docker）：desktop 透传同一档位与用户选择，UI 与模型工具面一致。
6. 断网启动：功能入口与设置行不受影响；不产生 `/client/configs` 请求。
