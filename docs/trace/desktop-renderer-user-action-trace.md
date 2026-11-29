# Desktop Renderer 用户操作 Trace

## 状态

> 状态：远端上报面已随 fork 移除（见 REMOVALS.md 遥测域清扫章节）。本文仅保留休眠契约与本地链路面，供仍在使用的类型/协议参照。

- 本文保留 Electron Desktop Renderer 用户语义操作 Trace（`ui_action`）的 Catalog 与字段契约。
- 只涉及 `ui_action` Span；Web、手机、Host、CLI、RPC 与 ZCode Protocol 不接入。
- Main 批处理校验与 OTLP 导出、`/api/v1/client/configs` 灰度下发已随 fork 移除。

## 架构

```text
用户操作
  -> Renderer Feature Catalog
  -> Renderer 创建/结束 ui_action
  -> Renderer 有界批处理（休眠；无 OTLP 导出）
```

Main Broker 与 OTLP 导出面已随 fork 移除；「Main 不创建、结束、重采样、改写或重新挂接 Span；
Host/CLI 不接收 Trace Context」的边界不变。Catalog 与 schema 由
`packages/shared/src/rendererActionTrace.ts` 与 `packages/ui/src/lib/userActionTraceCatalog.ts`
承载，Renderer 批处理常量见 `packages/ui/src/lib/userActionTelemetry.ts`。

## Catalog

### Core：25 个叶子 feature

| feature_id                         | action                                                                                                              |
| ---------------------------------- | ------------------------------------------------------------------------------------------------------------------- |
| `workspace.local.lifecycle`        | `open` / `switch` / `close`                                                                                         |
| `workspace.remote.lifecycle`       | `open_dialog` / `connect` / `reconnect` / `disconnect`                                                              |
| `workspace.project_binding`        | `attach` / `detach` / `work_outside_project`                                                                        |
| `task.lifecycle`                   | `create` / `open` / `archive` / `rename` / `delete`                                                                 |
| `task.layout`                      | `open_split` / `split_right` / `split_down` / `close_pane`                                                          |
| `conversation.composer.message`    | `send` / `stop`                                                                                                     |
| `conversation.composer.attachment` | `add` / `remove` / `retry_upload`                                                                                   |
| `conversation.composer.config`     | `change_model` / `change_thought_level` / `change_mode`                                                             |
| `conversation.queue.item`          | `send_now` / `edit` / `remove` / `reorder`                                                                          |
| `conversation.queue.policy`        | `resume` / `toggle_auto_drain` / `toggle_followup` / `clear_and_send` / `keep_and_send`                             |
| `conversation.history.branch`      | `retry` / `edit` / `fork` / `rewind_files`                                                                          |
| `conversation.history.feedback`    | `like` / `dislike` / `clear_feedback` / `copy`                                                                      |
| `conversation.blocking.user_input` | `select_option` / `submit_text` / `cancel`                                                                          |
| `conversation.blocking.hook`       | `review` / `dismiss`                                                                                                |
| `conversation.navigation`          | `load_older` / `jump_bottom` / `open_turn`                                                                          |
| `conversation.subagent`            | `expand` / `open_side_pane` / `open_split`                                                                          |
| `conversation.background_work`     | `open` / `cancel`                                                                                                   |
| `workbench.file`                   | `open_tree` / `refresh` / `open_file` / `open_preview`                                                              |
| `workbench.terminal`               | `open` / `close`                                                                                                    |
| `workbench.browser`                | `open` / `navigate` / `back` / `forward` / `refresh` / `open_external`                                              |
| `workbench.git`                    | `open` / `commit` / `generate_commit_message` / `run_action`                                                        |
| `extension.plugin`                 | `open_store` / `search` / `open_detail` / `install` / `enable` / `disable` / `update` / `uninstall` / `save_config` |
| `extension.mcp`                    | `authorize` / `refresh` / `enable` / `disable`                                                                      |
| `automation.lifecycle`             | `create` / `update` / `run_now` / `enable` / `disable` / `pause` / `resume` / `delete`                              |

### Settings：17 个叶子 feature

| feature_id               | action                                                                                                                                                                                                              |
| ------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `settings.navigation`    | `open_section` / `back_to_workspace` / `open_onboarding`                                                                                                                                                            |
| `settings.locale`        | `change_locale`                                                                                                                                                                                                     |
| `settings.appearance`    | `change_theme` / `change_ui_font_size` / `change_code_light_theme` / `change_code_dark_theme` / `toggle_code_line_numbers` / `toggle_code_line_wrap` / `change_code_font_size`                                      |
| `settings.terminal`      | `toggle_system_profile` / `save_font_family` / `change_shell`                                                                                                                                                       |
| `settings.search`        | `toggle_native_search`                                                                                                                                                                                              |
| `settings.network`       | `save_http_proxy` / `save_no_proxy` / `save_ca_certificate`                                                                                                                                                         |
| `settings.desktop`       | `toggle_hardware_acceleration` / `toggle_close_to_tray` / `toggle_keep_awake`                                                                                                                                       |
| `settings.update`        | `toggle_preview_updates` / `toggle_auto_update`                                                                                                                                                                     |
| `settings.notification`  | `toggle_notification` / `toggle_notification_sound`                                                                                                                                                                 |
| `settings.conversation`  | `change_interaction_behavior` / `toggle_ask_user_auto_resolution` / `toggle_model_io_retention` / `toggle_show_reasoning` / `toggle_show_todos` / `toggle_total_tokens_reminder` / `toggle_agent_always_background` |
| `settings.tool_grouping` | `toggle_explore_grouping` / `toggle_terminal_grouping` / `toggle_changes_grouping`                                                                                                                                  |
| `settings.task`          | `toggle_auto_archive` / `change_auto_archive_days`                                                                                                                                                                  |
| `settings.storage`       | `change_data_directory`                                                                                                                                                                                             |
| `settings.memory`        | `toggle_memory` / `refresh_memory` / `change_memory_scope`                                                                                                                                                          |
| `settings.browser`       | `toggle_browser_use` / `import_browser_data` / `toggle_insecure_certificates` / `clear_cache` / `clear_all_data`                                                                                                    |

`toggle_*` 通过 `state_after=enabled|disabled` 表达目标值；`change_*` 只允许低基数枚举；
`save_*` 只在显式提交时开始。`toggle_memory` 不删除已有 Memory。

## 生命周期与字段

操作通过本地校验、即将产生真实语义副作用时开始。导航在目标视图提交后结束，设置在相应
偏好或服务写入成功后结束，Command 仅在 Renderer 收到 `accepted` ACK 后完成。确认型操作
从最终确认开始；超时或卸载为 `abandoned`。遥测异常不得改变业务结果。

固定 outcome：`completed` / `failed` / `rejected` / `cancelled` / `noop` / `abandoned`。

固定 result source：`local_commit` / `shared_settings` / `setting_service` /
`platform_result` / `authority_ack` / `optimistic_projection`。

Span Name 固定为 `ui_action`，service.name 固定为 `zcode-desktop-renderer`（休眠 OTLP 面默认值）。允许字段仅包括
Catalog 标识、surface/trigger、结果、受控状态、workspace/remote 类型和 action_id。禁止 prompt、
回复、文件内容、路径、workspaceIdentity、remoteSessionId、代理地址、证书路径、字体名称、
Cookie、浏览记录、Model I/O、完整错误和 stack。

## 灰度、批次与失败合同

> `client-configs` 灰度下发与 Main ingress / OTLP 导出合同已随 fork 移除；Renderer 侧有界批处理
> 常量（queue 256；batch 32 条/256 KiB；2 秒或满批触发；满队列、非法 DTO 只丢遥测不回压业务）
> 仍由 `packages/ui/src/lib/userActionTelemetry.ts` 与 shared schema 承载。

## 验收

- Catalog feature/action 唯一且完整。
- 无敏感字段；遥测异常不得改变业务结果。
- Host/CLI/RPC/Protocol 零改动。
