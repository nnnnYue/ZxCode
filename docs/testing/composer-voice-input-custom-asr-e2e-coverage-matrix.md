# Composer 语音输入（自配转写：OpenAI 兼容 / Chat Completions）E2E 覆盖矩阵

规格：`specs/composer-voice-input-custom-asr.md`。正式 spec：
`packages/desktop/test/e2e/ui-shell/composer/composer-voice-input-custom-asr.test.ts`；
转写替身：`packages/desktop/test/e2e/helpers/voice-transcription-mock-server.ts`。
替身在 wdio `beforeSession`（`prepareVoiceTranscriptionFixture`）随本 spec 启动：端口写进播种的
`voiceInput.asr.baseUrl`，协议默认播种 `openai-transcriptions`，API Key 明文写进隔离 HOME 的
`credentials.json`（键名 `voice-input:asr:api-key`），测试经 `/__e2e/asr/*` 控制端点切场景、读请求日志。
替身同时实现 `POST /audio/transcriptions`（Whisper multipart）与 `POST /chat/completions`
（JSON `input_audio`）两种协议端点，场景注入共用。
麦克风由 wdio appArgs 的 Chromium 假设备提供（持续正弦音）。

## 状态维度

| 维度           | 取值                                                                     |
| -------------- | ------------------------------------------------------------------------ |
| 语音状态机     | `idle`、`requesting`、`recording`、`finishing`、`idle`                   |
| 转写响应       | 200 文本、200 空文本、401、429、5xx、连接被断开、挂起（hold）、400       |
| 系统麦克风权限 | granted、denied                                                          |
| 配置完整性     | 开关关、开关开但缺模型、完整                                             |
| 上传协议       | `openai-transcriptions`（Whisper multipart）、`chat-completions`（JSON） |
| 会话边界       | 单会话、识别中切会话、输入框被审批卡片隐藏                               |
| 录音结束来源   | 再次点击、打字、发送、快捷键、最长录音到时、Escape 取消、卡片/切会话取消 |

## 已接受用例

| Case  | 场景                                                  | 断言要点                                                                                                                                                                                           | Spec                                      |
| ----- | ----------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------- |
| VI-01 | 点击录音再点击停止                                    | `idle→recording→finishing→idle`；文本写入光标处；恰好一次 `POST /audio/transcriptions`，`model=e2e-asr`、`Authorization: Bearer e2e-asr-key`、`speech.wav`、16kHz 单声道 PCM16 WAV、时长与录音相符 | `composer-voice-input-custom-asr.test.ts` |
| VI-02 | 录音中按 Escape                                       | 无请求、无文本、回到 `idle`                                                                                                                                                                        | 同上                                      |
| VI-04 | mock 返回空文本                                       | toast「没有识别到内容」；编辑器不变；回到 `idle`                                                                                                                                                   | 同上                                      |
| VI-05 | `getMediaAccessStatus` mock 为 denied                 | 权限引导浮层出现；无请求、无 toast                                                                                                                                                                 | 同上（Linux skip）                        |
| VI-06 | 录音中打字                                            | 录音走 finish；最终文本写入开始录音位置，用户输入保留                                                                                                                                              | 同上                                      |
| VI-07 | 录音中发送                                            | 发送等待识别；消息含最终文本                                                                                                                                                                       | 同上                                      |
| VI-08 | 识别中切会话（hold + release）                        | 新会话草稿不受污染；原会话未发出消息、草稿保留                                                                                                                                                     | 同上                                      |
| VI-18 | 快捷键（焦点在框外）                                  | 焦点移入输入框并开始录音；再按结束并写入文本                                                                                                                                                       | 同上                                      |
| VI-21 | 识别中按快捷键                                        | 不响应：状态停在 `finishing`，无第二次请求；放行后写入文本                                                                                                                                         | 同上                                      |
| VI-22 | 录音中出现审批卡片（fixture 延迟 8s 的 guarded Bash） | 录音取消、无上传请求、按钮禁用；卡片显示期间快捷键不开始录音；拒绝后草稿保留                                                                                                                       | 同上                                      |
| VI-C1 | 开关关 / 缺模型 / 完整                                | 话筒依次隐藏、隐藏、显示；缺模型时设置卡片显示补齐提示；完整配置经真实卡片保存（先凭据后设置）                                                                                                     | 同上                                      |
| VI-C2 | mock 401                                              | toast「语音识别鉴权失败」；回到 `idle`                                                                                                                                                             | 同上                                      |
| VI-C3 | mock 500 与连接被断开                                 | toast「语音识别服务暂不可用」「无法连接语音识别服务」；各自回到 `idle`                                                                                                                             | 同上                                      |
| VI-C4 | `maxDurationSec=5`                                    | 不点击自动结束；上传音频时长 ≤ 上限（Host 按字节丢弃超限部分）                                                                                                                                     | 同上                                      |
| VI-23 | chat-completions 协议端到端                           | 接口地址填含 `/chat/completions` 的完整端点（验证后缀归一）；mock 收到 `POST /chat/completions` JSON，`model`、Bearer、Base64 解出的 WAV 头有效、时长相符；文本写入光标处                          | 同上                                      |
| VI-24 | 设置卡片切换上传协议并保存                            | 下拉切到 `chat-completions`；保存后 `voiceInput.asr.protocol` 落盘 `setting.json`                                                                                                                  | 同上                                      |
| VI-25 | chat-completions 协议 mock 401                        | toast「语音识别鉴权失败」；回到 `idle`（错误映射与 Whisper 协议共用）                                                                                                                              | 同上                                      |

## 裁剪（pruned）

| Case                                                            | 理由                                                                                                                 |
| --------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------- |
| 上游云端 ASR 全部用例（ticket/WS/部分结果替换/重授权/代理断帧） | fork 不采智谱云 ASR（REMOVALS §十七）；流式临时结果、代理与重授权语义随云链路一并剔除，HTTP 一整次上传没有对应状态。 |
| 429 限流 toast（上游 VI-03）                                    | 本轮验收场景未收录；5xx 与断连分支由 VI-C3 覆盖，429 分支暂无用例，需要时按同一模式补。                              |
| 真实 GLM-ASR / 首次系统授权弹窗 / 明暗主题胶囊布局              | 规格划为打包版人工验收，不进 WDIO。                                                                                  |

## 验证记录

- 2026-12-22，协议可选（`openai-transcriptions` / `chat-completions`）改造后最终 run
  `desktop-e2e-20261221-175220-392`（macOS Electron arm64 dev build，隔离 HOME）：**17/17 通过**
  （原 14 + 新增 VI-23/24/25），产物 `packages/desktop/.e2e-artifacts/desktop-e2e-20261221-175220-392/`。
  首轮 run `desktop-e2e-20261221-174453-581` 为 15/17：VI-24 保存后未返回工作区导致 VI-25 的
  beforeEach 在设置页找不到话筒（用例缺陷，补返回导航后转绿）；VI-01 当轮被本地判短
  （假麦克风冷启动抖动，与上传协议无关——同 URL 的 VI-C2/VI-08/VI-21 当轮均通过，次轮复绿）。
- 2026-12-22，macOS Electron（arm64 dev build，隔离 HOME），首轮验收最终 run
  `desktop-e2e-20261221-161059-783`：**14/14 通过**，产物
  `packages/desktop/.e2e-artifacts/desktop-e2e-20261221-161059-783/`。
- VI-18 首跑失败的原因是 fork 源码缺口：v4.2.0 合并只带入了 `SessionPane` 内的
  `isKeyboardEventForPane` 判定，上游把 `allowEscapeStopOutsidePane` 传下来的两条路径都没接
  （主对话区 `WorkspaceShellLayout` → `V4WorkspaceChatArea` → `WorkbenchShellBinding` →
  `WorkbenchLeafPane` → `SessionPane`，另一条 `WorkspaceShellLayout` → `V4ChatPane` →
  `SessionPane`），焦点在对话区外时 `ownsComposerKeyboardShortcut` 恒 false。运行时探针确认
  `isWorkspaceVisible`、`focused` 为真且 `isSidePaneOpen` 为假，唯独 `SessionPane` 收不到该属性；
  补齐后转绿。VI-21 断言的是「不响应」，不能作为快捷键可用的对照。
- 定位过程中的 run：`desktop-e2e-20261221-154848-317` 与 `desktop-e2e-20261221-155456-834`
  （均 13/14，VI-18 失败）、`desktop-e2e-20261221-154510-662`（12/14，VI-C3 断言计数错误）
  为中间证据，结论以上方最终 run 为准。
- Windows / Linux 桌面与打包版人工验收路径未被本轮覆盖。
