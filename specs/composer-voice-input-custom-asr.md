# Composer 语音输入（自配 OpenAI 兼容转写）

## 产品规则

- 范围：仅桌面端。Web 与手机远控不显示话筒，也不接入 `voiceInputService`。
- 入口：设置 → 基础设置 → 「自定义」分区的「语音输入」卡片。开关 `voiceInput.enabled` 默认关闭；关闭时不显示配置表单、输入框不显示话筒，已保存的配置保留。
- 开启后展示配置表单，保存是配置字段的唯一写入路径：
  - 接口地址：http(s) 根地址，转写请求发往 `POST {接口地址}/audio/transcriptions`。
  - API Key：只写不读。已配置时输入框显示「已配置，留空保持不变」，密钥不载入渲染进程。
  - 模型：请求的 `model` 字段。
  - 最长录音：5–600 秒，默认 30。到时自动结束录音并转写。
- 话筒显示条件：开关开启、接口地址 / API Key / 模型三项齐全、Host 提供 `voiceInputService`、平台提供麦克风桥。开启但未配置完整时，卡片提示补齐。
- 交互沿用上游 Composer 语音输入。话筒位于模型选择器与停止 / 发送按钮之间，tooltip 带快捷键；录音时展开为胶囊，显示音量波形与停止按钮。快捷键命令 `toggleVoiceInput` 默认 `CmdOrCtrl+Shift+d`，可改绑。
- 状态机 `idle → requesting → recording → finishing → idle`，唯一 owner 是 `useComposerVoiceInput` 的 attempt：
  - 点击话筒或按快捷键：系统权限预检 → `start` → 打开麦克风。
  - 再次点击、录音中打字、录音中发送、到达最长录音：结束录音并转写。
  - 转写文本写入开始录音时的光标位置，只替换本次语音文字，不会自动发送。
  - 发送前先等转写结束，文本并入本次消息；等待期间按 Escape 放弃语音，消息照常发送。
  - Escape 取消并删除语音文字；切换会话或输入框被审批 / 问答卡片隐藏时取消，草稿保留。
- 无声音、音量过低、录音过短由渲染进程判定并提示，不上传。

## 状态所有者与接口

- 配置：`AppSettings.voiceInput`（`packages/shared/src/validationAppSettings.ts` 完整与 patch schema、`packages/shared/src/protocol.ts` 类型），经 `ISettingService` 写 `~/.zxcode/v2/setting.json`。
- API Key：`ICredentialService`，键名 `voice-input:asr:api-key`；`setting.json` 只存键名 `voiceInput.asr.apiKeyCredentialKey`。保存顺序为先写凭据、再写设置。
- 配置判定：`resolveVoiceInputConfig(settings)`（`packages/shared/src/voiceInputSettings.ts`），话筒显隐与设置页提示共用。
- 转写：`IVoiceInputService`（`packages/services/src/voice-input/contract.ts`，频道 `voice-input`），在 Host 进程执行，同一时刻只有一个 attempt：
  - `start`：读取配置与密钥，发出 `started`；配置不完整发出 `error: not_configured`。新的 `start` 取消上一个 attempt。
  - `sendAudio`：按序缓存 16kHz 单声道 PCM16，超过最长录音的部分丢弃。
  - `finish`：拼装 WAV（44 字节头 + PCM）并上传，结果经 `completed` 或 `error` 通知。
  - `cancel`：中止上传、丢弃缓存，该 attempt 不再发事件。
- 请求：multipart（`model`、`file=speech.wav`），`Authorization: Bearer {API Key}`，经 `hostApiNetworkTransport.fetch`，遵循 AppSettings 的代理与 CA 配置，超时 60 秒。
- 接入：`packages/services/src/node.ts` 注册；`IServiceAccessor.voiceInputService` 为可选成员，仅桌面 base 连接打开（`packages/client/src/remoteServiceAccess.ts` 能力开关，`packages/desktop/src/renderer/src/main.tsx` 声明）。
- 麦克风系统权限：`IPlatformService.microphone`（`ensureAccess` / `resetAccess` / `openSettings`），由 `packages/desktop/src/main/microphone-access/` 实现。

## 错误映射

| 情况              | 错误码             | 提示                                 |
| ----------------- | ------------------ | ------------------------------------ |
| 开始时配置不完整  | `not_configured`   | 请先完成语音输入配置                 |
| 连接失败          | `network`          | 无法连接语音识别服务                 |
| 60 秒未返回       | `upstream_timeout` | 语音识别超时                         |
| 401 / 403         | `unauthorized`     | 鉴权失败，请检查 API Key             |
| 429               | `rate_limited`     | 繁忙，请稍后再试                     |
| 5xx               | `unavailable`      | 服务暂不可用                         |
| 其余 4xx          | `bad_request`      | 请检查接口地址、模型名或录音时长上限 |
| 响应里没有 `text` | `failed`           | 识别失败                             |
| 返回空文本        | 无                 | 没有识别到内容                       |

## 不变量

- 不出现智谱云 ASR：不请求 `/api/v1/asr/tickets`、不建立 ASR WebSocket、不读取 `zcodejwttoken`（[REMOVALS.md](../REMOVALS.md) §十七）。
- API Key 不进 `setting.json`、不写日志；音频与识别文本不写日志。
- 开关关闭或配置不完整时，输入框没有话筒，快捷键不注册。
- `voice-input` 不在手机远控频道白名单内。
- `voiceInput` 的每个字段都有生产读写方（[REMOVALS.md](../REMOVALS.md) §十四）。

## 验收场景

E2E：`packages/desktop/test/e2e/ui-shell/composer/composer-voice-input-custom-asr.test.ts`，mock 为 `packages/desktop/test/e2e/helpers/voice-transcription-mock-server.ts`。

1. VI-01 点击录音再点击停止：状态走完四态，文本写入光标处；mock 收到一次请求，带 `model`、Bearer 头和 16kHz 单声道 PCM16 的 WAV。
2. VI-02 录音中按 Escape：不发请求、不写文本、回到 idle。
3. VI-04 mock 返回空文本：提示没有识别到内容。
4. VI-05 系统权限被拒：显示权限引导浮层。
5. VI-06 录音中打字：录音结束，文本写入开始录音时的光标位置，用户输入保留。
6. VI-07 录音中发送：等转写完成，发出的消息包含语音文本。
7. VI-08 识别中切换会话：结果不写入新会话草稿。
8. VI-18 快捷键：聚焦输入框并切换录音。
9. VI-21 识别中按快捷键：不响应。
10. VI-22 录音中出现审批卡片：取消并保留草稿。
11. VI-C1 开关关闭、缺模型、配置完整：话筒依次为隐藏、隐藏、显示。
12. VI-C2 mock 返回 401：提示鉴权失败，回到 idle。
13. VI-C3 mock 返回 500 或连接失败：提示对应文案，回到 idle。
14. VI-C4 录音到达最长时长：自动结束并转写，上传的音频时长不超过上限。

人工（打包版）：macOS 首次授权弹窗；权限拒绝后的引导浮层与重新授权；真实 GLM-ASR 配置下说话出文本；明暗主题与窄窗口下的胶囊布局。
