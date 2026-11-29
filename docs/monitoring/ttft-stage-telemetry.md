# 桌面本地消息 TTFT 分阶段遥测

> 状态：远端上报面已随 fork 移除（见 REMOVALS.md 遥测域清扫章节）。本文仅保留休眠契约与本地链路面，供仍在使用的类型/协议参照。

Status: ready-for-agent

Issue-Tracker: local-markdown

## 生产本地诊断（2026-10）

桌面本地 continuous 发送默认记录本地 TTFT，不依赖灰度、OTLP 配置或上传成功。
复用下文 Ticket 01/02 合同的观测事实和关联，不改变已接纳输入、排队、请求重试或内容投影。
新增日志只写本机；既有云端开关仅控制原有遥测，发送起点冻结该决定。
本地采集开启不得顺带开启云端上传，也不得将新增的渲染诊断送入云端。

```text
有效提交 → Renderer 准备 → Host 就绪/配置/上下文 → CLI 收到/受理
 → 等待执行 → Context/Hooks/持久化/Compact/MCP/请求组装
 → 模型槽位等待 → attempt → 首有效内容 → 实际帧 → Store
 → 正文 DOM 提交 → 绘制机会估计
```

- 起点为有效提交处理开始，保留门禁前的本次处理时间；输入法确认、换行、未通过发送门禁不产生成功样本。
- `observationId` 关联一次发送，`commandId/queryId` 关联执行；`sessionId/turnId/productTurnId`
  隔离会话和轮次，`requestId/attempt` 区分物理请求。重试不得重置提交起点。
- Renderer 记录发送、首次内容、首次正文及阶段检查点；Host 记录命令收到、runtime 就绪、
  envelope 准备、provider 同步、浏览器上下文和 CLI 往返的开始/结束。
  CLI 复用已有准备阶段事实，补充模型槽位等待、attempt 和首个非空内容的本地日志。
- `model_first_content` 的旧遥测允许空 block start；新增本地有效内容日志必须过滤空开始，
  不修改旧遥测口径。SDK 首事件不代表网络首字节；模型等待不能进一步臆断成 DNS/TLS/推理时间。
- 前端只给与实际 online 首正文匹配的行记录 Store 应用、DOM 提交和绘制机会；
  重放、其他 session/turn、重复帧和历史行不产生样本。首思考/工具与首正文分别记录。
  DOM 提交不等于绘制；两次 animation frame 后的观测明确标作 `paint_estimate`，
  并记录文档前后台与元素可见性，不声称像素已经呈现。
- 每个边界、准备子阶段开始/结束、请求 attempt 各记录一次，不逐 token 记录。
  Renderer 首输出后仅补充首正文及其渲染观测；CLI 每个主请求和压缩请求保留固定数量的
  生命周期事件。失败、取消、拒绝、未收口保留已等待时长。
- App 日志使用 `[ttft]` 标记，CLI JSONL 使用 `ttft.*` event；沿用原日志目录、
  日期切分、导出与保留期。日志仅包含关联 ID、阶段、计时、状态、版本和模型标识。
  不包含正文、附件内容、原始路径、请求 Header/Body 或凭据。
- TTFT 写入使用有界异步队列；磁盘错误、丢弃、强杀导致的尾部缺失不能阻断发送。
  记录事件发生时刻，不能使用落盘时刻计算耗时。跨进程沿用现有时钟校准，
  缺失或失效时保留同进程耗时和质量标记，不强行相减。
- 本次边界仍为桌面本地；远程工作区、手机/Web 不建立本地提交观测。
- 按原职责登记四个 TTFT 模块：共享合同、Renderer 观测、Desktop 装配、CLI 事实记录。
  仅移动原 TTFT 文件并保持公共包导出，避免把整个旧模块纳入此次迁移；业务 owner 不变。

验证：生产日志门控；云端关闭/不可用仍落盘；正文、思考先到、失败取消、排队/重试归属；
渲染记录去重和跨会话隔离；异步日志写入故障不影响业务；真实 Electron Enter 发送后检查
最终 App/CLI 文件和对应 DOM。沿用 pending E2E，不自动晋升。

### 本地排查入口

App 日志默认在 `~/.zxcode/v2/logs/YYYY-MM-DD.log`，CLI 日志默认在
`~/.zxcode/cli/log/zcode-YYYY-MM-DD.jsonl`；自定义数据目录和测试环境沿用已有路径配置。
先搜索 App 的 `[ttft]`，按 `observationId` 找到一次发送，再用其 `requestId`
查询 CLI 的 `ttft.model.*`。同一输入的重试保持 observationId，通过 commandId 和
requestId/attempt 区分命令与物理请求。关联到日志后按 `at` 查看事件发生时间。

| 观察到的间隔或字段                                                              | 排查方向                                               |
| ------------------------------------------------------------------------------- | ------------------------------------------------------ |
| `start` → `dispatch` / `renderer_prepare`                                       | 输入准备、附件和发送前检查                             |
| `host.runtime/provider_sync/browser_context` 的开始到结束                       | 进程就绪、配置同步、浏览器上下文                       |
| CLI `receivedAt` → `admittedAt` → `executionAt`                                 | 命令受理与执行排队                                     |
| `ttft.phase` 的 context/hooks/persistence/compaction/mcp/tools/request_assembly | 执行前准备子阶段                                       |
| 模型 `queued` → `admitted`，`queuedMs`                                          | 模型并发槽位                                           |
| `fetch_started` → `response_headers` → `first_provider_event` → `first_content` | 网络请求及模型流等待；不能据此断言服务端内部耗时       |
| `output_return`                                                                 | CLI 首内容事实到 Renderer 实际帧接收，使用已有时钟校准 |
| `first_text` → `text.projected` → `text.committed` → `text.paint_estimate`      | Store、React 与浏览器绘制机会                          |

`durationMs` 是该事件说明的耗时；正文渲染事件的 `durationMs` 从提交起算，
`sinceReceivedMs` 从 Renderer 首正文接收起算。只有 `visible/foreground` 为 true 的
绘制估计才适合前台排查。Host ACK、准备子阶段和模型 attempt 可能重叠，不能全部相加。
质量缺失、后台、时钟异常或 `ttft.log.dropped` 出现时，保留不确定性，不把缺段当作零耗时。

## Ticket 01 实现合同（2026-09-14）

Renderer 是一次发送观测的唯一 owner；CLI 只记录有界、无正文的阶段事实，通过实际 continuous 内容帧携带。Main 只验证事实，不保存业务状态（其 OTLP 批量导出面已随 fork 移除）。命令的可选 `ttft` 上下文冻结启用决策和关联 ID；旧调用缺省关闭。不会改变 Agent Trace 的上下文或采样。

```text
Composer gate → Renderer prepare → command dispatch → CLI received → admitted
                                                            → execution → request → content
Renderer actual continuous content receipt ← Host passthrough ← content frame + timing facts
  └→ continue observing first text
```

测试 seam：真实 Composer 发送到最终本地事实与日志出口；仅协议、时钟和重复边界补单测。评审基点为开工 HEAD `5cc3713d3a35a404157b0ac513fba30cce18b08c`。

CLI 与 Renderer 使用 `performance.timeOrigin + performance.now()` 表达单调 epoch；命令查询返回进程实例和采样时钟，用 Renderer 往返区间给出 offset 和最大误差，最多 10ms、有效期 60 秒。校准不等待用户发送；传输握手、CLI 检查点和实际内容帧到达时若校准已过期都会重新探测。无可信校准时保留总 TTFT 和同进程 interval，跨进程阶段不进入成功分布，质量记为 missing 而非 clock_invalid。每个 interval 检查顺序和质量，不钳零。

灰度配置独立 `localTtftEnabled`，缺省 false；本机验证可显式设置 `ZCODE_LOCAL_TTFT_ENABLED=1`。配置由 Desktop 注入 Renderer，同一次发送携带至 CLI，不独立随机采样。Renderer 最多 128 个在途观测，CLI 分别保留最多 128 个活跃事实和 128 个末态事实、每个最多 6 个主阶段，5 分钟过期明确记为 expired 而非 failed；每批最多 32 条，出口最多 32 批。毫秒 Histogram 边界为 1、5、10、20、50、100、200、500、1000、2000、5000、10000、30000、60000、300000。

Ticket 01 只支持本地持续前台空闲发送无重试。排队/引导、重试、取消、失败、后台、恢复、关联缺失分别标记，不伪装完整样本。

协议兼容：只有 `commands/query` 请求显式携带 `clock:true` 才附带校准响应；旧查询响应、旧 conversation telemetry fact 形状和计数保持不变。CLI 源事件的 executionStartedAt 在 hooks/持久化之前捕获，仅新 TTFT observer 消费。

实现与验证入口：本节合同与 [Ticket 02 实施记录](../issues/ttft-stage-telemetry/02-queued-retry-and-failure-diagnostics.md)；查询合同、出口证据与 ARMS 平台验收文件已随遥测域清扫移除。

校准的 `clock:true` 请求只接受 null session 探测 key，不查命令账本或 admission gate，也不抢占 Host 的 command query workspace 绑定；普通命令查询继续执行原有工作区隔离校验。

### Ticket 02 实施补充

细分合同、统计单位、窗口、时钟质量和灰度资源边界的实施记录见 [Ticket 02](../issues/ttft-stage-telemetry/02-queued-retry-and-failure-diagnostics.md)（查询合同文件已随遥测域清扫移除）。保持原 accepted input 的关联与 CommandInbox owner，Core 通过可选 `observeLocalTurnPreparation` 合同观察真实准备区间；没有观察订阅时不启动准备计时。新增 V4 `localTtftFacts` 检查点走既有 stdio/service，不参与业务投影或首输出判断。`initial` 初始快照仅忽略；`recovery` 明确排除，不能把手机恢复语义带入桌面。桌面 continuous 因订阅缓冲溢出或投影重建产生的 online snapshot 同样无法唯一归因首输出，按独立结果 `resync` 排除，不记为 `recovery`。

根首输出结果只收口一次，后到阶段重新计算阶段质量；已输出 Metric 不回写、不重复。整个观察内事件使用稳定 identity，有界出口去重按 observation 整组保留。实际内容帧可以携带多个原输入的事实，以覆盖同一批里旧轮输出与队列转正并存。CLI明确退出按 workspace 收口 interrupted，未收到退出/terminal 的记录仍是 unclosed。实现和平台验收各自记录于 [Ticket 02](../issues/ttft-stage-telemetry/02-queued-retry-and-failure-diagnostics.md)。
