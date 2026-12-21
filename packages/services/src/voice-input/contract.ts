import { ServiceChannels } from "@zcode/shared";
import type { Event } from "@zcode/rpc";
import { createServiceDescriptor } from "../descriptors.js";

/**
 * 语音输入失败原因（specs/composer-voice-input-custom-asr.md「错误映射」）。
 * UI 只按这里的分类给提示，不感知转写服务的原始错误。
 */
export type VoiceInputErrorCode =
  | "network"
  | "unauthorized"
  | "rate_limited"
  | "unavailable"
  | "upstream_timeout"
  | "audio_too_short"
  | "bad_request"
  | "not_configured"
  | "failed";

export type VoiceInputEvent =
  | { attemptId: string; type: "started" }
  | { attemptId: string; type: "completed"; text: string }
  | { attemptId: string; type: "error"; code: VoiceInputErrorCode };

/**
 * 桌面本机 Host 的语音输入服务：缓存 PCM16 音频，finish 时拼装 WAV 上传到
 * 用户自配的 OpenAI 兼容转写接口。同一时间只有一个 attempt；新的 start 会取消上一个。
 * 只在桌面 base 连接注册给 renderer。
 */
export interface IVoiceInputService {
  readonly onEvent: Event<VoiceInputEvent>;
  /** 立即返回；结果通过 onEvent 的 started / error 通知 */
  start(params: { attemptId: string; language: "zh-CN" | "en-US" }): Promise<void>;
  /** 16kHz 单声道 PCM16LE，按调用顺序缓存 */
  sendAudio(params: { attemptId: string; chunk: Uint8Array }): Promise<void>;
  /** 结束录音：上传已缓存的音频，等待 completed 或 error */
  finish(params: { attemptId: string }): Promise<void>;
  /** 取消本次识别，不再发出该 attempt 的事件 */
  cancel(params: { attemptId: string }): Promise<void>;
}

export const IVoiceInputService = createServiceDescriptor<IVoiceInputService>(
  ServiceChannels.VoiceInput,
);
