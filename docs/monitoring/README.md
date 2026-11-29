# Monitoring 文档入口

远端遥测上报链路（ARMS RUM、`/event/report`、CLI OTLP、桌面 OTLP 导出）已随 fork 移除，
删除项见 [REMOVALS.md](../../REMOVALS.md) 遥测域清扫章节。本目录仅保留本地诊断文档与
遥测休眠契约的参照文档。

## 保留文档

- [V4 对话埋点兼容规范](./conversation-telemetry-v4.md)：休眠事实合同（`conversationTelemetryFact`、
  `model.request.metrics`、`turn-admission`、`memoryEnabled`、首响归属）与归集器口径参照。
- [桌面本地消息 TTFT 分阶段遥测](./ttft-stage-telemetry.md)：本地 TTFT 诊断与 stdio
  `localTtftFacts` 事实合同。
- [进程内存本地诊断日志](./memory-diagnostics-log.md)。
- [Session 停止来源诊断](./session-stop-source-diagnostics.md)。

## 相邻目录

CLI Agent Trace 的休眠契约文档见 [`docs/trace/`](../trace/README.md)。本目录文档不得重新定义
其 Span、Attribute、Event、Metric 与隐私口径；相关变更统一更新
[`docs/trace/cli-agent-telemetry.md`](../trace/cli-agent-telemetry.md)。
