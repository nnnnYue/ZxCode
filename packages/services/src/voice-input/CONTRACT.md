# voice-input-service

Composer 语音输入（specs/composer-voice-input-custom-asr.md）的本机 Host 服务：缓存 renderer 采集的 PCM16 音频，`finish` 时拼装 WAV 并上传到用户自配的转写接口，把转写结果转成 `VoiceInputEvent`。接口地址与请求体按 `protocol` 二选一：`openai-transcriptions` 发 `POST {baseUrl}/audio/transcriptions`（multipart），`chat-completions` 发 `POST {baseUrl}/chat/completions`（JSON `input_audio`，Base64 WAV）；接口地址先剥已知端点后缀再按协议拼接，填根地址或完整端点均可。

- `IVoiceInputService`（通道 `voice-input`）：`start`、`sendAudio`、`finish`、`cancel`，结果经 `onEvent` 发出 `started` / `completed` / `error`。一次性上传，没有中间 `result` 事件；`language` 接受但忽略。
- `createVoiceInputService({ fetch, loadConfig })`（`node.ts`）：HTTP 请求走 `HostApiNetworkTransport.fetch`（与其它 Host API 共用 AppSettings 的代理、No Proxy 与自定义 CA），超时 60 秒；`loadConfig` 从设置与凭据服务解析运行时配置，未配置完整时返回 null。

不变量：

- 唯一数据源是当前 attempt；同一时间只有一个 attempt，新的 `start` 取消旧的（中止上传、不再发事件）。旧 attempt 的回调和事件直接丢弃。
- 每个 attempt 最多发出一个终态事件（`completed` 或 `error`）；`cancel` 后不再发出事件。
- `sendAudio` 按调用顺序缓存，缓冲时长达到 `maxDurationSec` 后继续丢弃；未知、已结束或已取消的 attempt 的 chunk 忽略。
- `finish` 对空缓存发 `audio_too_short`；否则按协议上传（Bearer API Key）。finish 先于配置就绪到达时挂起，`started` 后再判短 / 上传。错误码映射与响应取字规则见 spec「错误映射」表。
- 日志不记录 API Key、音频字节和识别文本；attempt 生命周期用 info，失败用 warn（`{ attemptId, code, httpStatus }`）。
- 只在桌面 base 连接暴露给 renderer，不进入远程 workspace RPC 合同和手机白名单。
