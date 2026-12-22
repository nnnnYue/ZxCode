import { Emitter } from "@zcode/rpc";
import type { VoiceInputAsrProtocol } from "@zcode/shared";
import { createServiceLogger } from "#src/logger/serviceLogger.js";
import type {
  IVoiceInputService,
  VoiceInputErrorCode,
  VoiceInputEvent,
} from "#src/voice-input/contract.js";

const log = createServiceLogger("voice-input");

const WAV_SAMPLE_RATE = 16_000;
/** 44 字节 RIFF 头 + PCM 数据 */
const WAV_HEADER_BYTES = 44;
/** 16kHz 单声道 PCM16 每秒 32000 字节 */
const PCM16_BYTES_PER_SEC = WAV_SAMPLE_RATE * 2;
const UPLOAD_TIMEOUT_MS = 60_000;

/** 上传超时用专用 reason 标记，与 cancel / dispose 的普通中止区分开。 */
const uploadTimeoutReason = new DOMException("voice input upload timed out", "TimeoutError");

export interface VoiceInputRuntimeConfig {
  baseUrl: string;
  model: string;
  apiKey: string;
  protocol: VoiceInputAsrProtocol;
  maxDurationSec: number;
}

interface Session {
  attemptId: string;
  language: "zh-CN" | "en-US";
  startedAt: number;
  /** 按调用顺序缓存的 PCM16LE 字节 */
  chunks: Uint8Array[];
  bufferedBytes: number;
  /** 缓存上限（字节），超过后继续丢弃；配置就绪前为 null（不设上限） */
  maxBytes: number | null;
  config: VoiceInputRuntimeConfig | null;
  /** 是否已发起 finish（判短 / 上传）；之后的 sendAudio / finish 忽略 */
  finished: boolean;
  /** finish 先于配置就绪到达时挂起，等 started 后再上传 */
  finishRequested: boolean;
  /** 已经发出终态事件（completed / error）或被取消 / 替换，之后不再发事件 */
  settled: boolean;
  /** 上传中的中止句柄；cancel / dispose / 新 start 时 abort */
  abort: AbortController | null;
}

type UploadOutcome =
  | { ok: true; text: string }
  | { ok: false; code: VoiceInputErrorCode; httpStatus?: number };

/** 44 字节标准 WAV 头（PCM、单声道、16kHz、16bit）+ 原始 PCM 字节。 */
function encodeWavPcm16(
  samples: Uint8Array,
  sampleRate = WAV_SAMPLE_RATE,
): Uint8Array<ArrayBuffer> {
  const wav = new Uint8Array(WAV_HEADER_BYTES + samples.byteLength);
  const view = new DataView(wav.buffer);
  const writeTag = (offset: number, tag: string) => {
    for (let i = 0; i < tag.length; i += 1) view.setUint8(offset + i, tag.charCodeAt(i));
  };
  writeTag(0, "RIFF");
  view.setUint32(4, 36 + samples.byteLength, true);
  writeTag(8, "WAVE");
  writeTag(12, "fmt ");
  view.setUint32(16, 16, true);
  view.setUint16(20, 1, true);
  view.setUint16(22, 1, true);
  view.setUint32(24, sampleRate, true);
  view.setUint32(28, sampleRate * 2, true);
  view.setUint16(32, 2, true);
  view.setUint16(34, 16, true);
  writeTag(36, "data");
  view.setUint32(40, samples.byteLength, true);
  wav.set(samples, WAV_HEADER_BYTES);
  return wav;
}

/** 接口地址填根地址或完整端点均可：统一剥离这些已知后缀后按协议重拼。 */
const KNOWN_ASR_ENDPOINT_SUFFIXES = ["/audio/transcriptions", "/chat/completions"] as const;

/** 接口地址按协议拼接出转写端点；不是可解析的 http(s) 地址时返回 null。 */
function resolveAsrEndpointUrl(baseUrl: string, protocol: VoiceInputAsrProtocol): string | null {
  let url: URL;
  try {
    url = new URL(baseUrl);
  } catch {
    return null;
  }
  if (url.protocol !== "http:" && url.protocol !== "https:") return null;
  let path = url.pathname.replace(/\/+$/, "");
  for (const suffix of KNOWN_ASR_ENDPOINT_SUFFIXES) {
    if (path.endsWith(suffix)) {
      path = path.slice(0, -suffix.length);
      break;
    }
  }
  const endpoint = protocol === "chat-completions" ? "/chat/completions" : "/audio/transcriptions";
  return `${url.origin}${path}${endpoint}`;
}

/** 按协议从成功响应里取转写文本；取不到（字段缺失或类型不符）返回 undefined。 */
function extractTranscriptionText(
  body: unknown,
  protocol: VoiceInputAsrProtocol,
): string | undefined {
  if (protocol === "chat-completions") {
    const content = (body as { choices?: { message?: { content?: unknown } }[] } | null)
      ?.choices?.[0]?.message?.content;
    return typeof content === "string" ? content : undefined;
  }
  const text = (body as { text?: unknown } | null)?.text;
  return typeof text === "string" ? text : undefined;
}

function concatChunks(chunks: Uint8Array[], totalBytes: number): Uint8Array<ArrayBuffer> {
  const pcm = new Uint8Array(totalBytes);
  let offset = 0;
  for (const chunk of chunks) {
    pcm.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return pcm;
}

export function createVoiceInputService(deps: {
  /** 由 Host 网络 transport 提供，与其它 Host API 请求共用代理、No Proxy 与自定义 CA */
  fetch: (input: string, init: RequestInit) => Promise<Response>;
  loadConfig: () => Promise<VoiceInputRuntimeConfig | null>;
}): IVoiceInputService & { dispose(): void } {
  const emitter = new Emitter<VoiceInputEvent>();
  // 唯一数据源：当前 attempt。旧 attempt 的回调通过 `current !== session` 判断后丢弃。
  let current: Session | null = null;

  function emit(session: Session, event: VoiceInputEvent) {
    if (current !== session || session.settled) return;
    if (event.type === "completed" || event.type === "error") session.settled = true;
    emitter.fire(event);
  }

  function release(session: Session) {
    if (current === session) current = null;
  }

  function fail(session: Session, code: VoiceInputErrorCode, httpStatus?: number) {
    if (current !== session || session.settled) return;
    log.warn(undefined, "voice input failed", {
      attemptId: session.attemptId,
      code,
      httpStatus,
    });
    emit(session, { attemptId: session.attemptId, type: "error", code });
    release(session);
  }

  /** 新 start 接管时的旧 attempt 清理：中止上传，之后不再发事件。 */
  function replace(session: Session) {
    session.settled = true;
    session.abort?.abort();
    log.info(undefined, "voice input replaced", {
      attemptId: session.attemptId,
    });
    release(session);
  }

  async function prepare(session: Session) {
    // 配置读取失败与未配置同样 fail-closed，不发起转写请求。
    const config = await deps.loadConfig().catch((error: unknown) => {
      log.warn(undefined, "voice input config load failed", {
        attemptId: session.attemptId,
        error: error instanceof Error ? error.message : String(error),
      });
      return null;
    });
    if (current !== session || session.settled) return;
    if (!config) {
      fail(session, "not_configured");
      return;
    }
    session.config = config;
    session.maxBytes = config.maxDurationSec * PCM16_BYTES_PER_SEC;
    emit(session, { attemptId: session.attemptId, type: "started" });
    if (session.finishRequested) doFinish(session, config);
  }

  async function upload(
    session: Session,
    wav: Uint8Array<ArrayBuffer>,
    config: VoiceInputRuntimeConfig,
  ): Promise<UploadOutcome> {
    const url = resolveAsrEndpointUrl(config.baseUrl, config.protocol);
    if (!url) return { ok: false, code: "bad_request" };
    const controller = new AbortController();
    session.abort = controller;
    const timer = setTimeout(() => controller.abort(uploadTimeoutReason), UPLOAD_TIMEOUT_MS);
    try {
      const headers: Record<string, string> = {
        Authorization: `Bearer ${config.apiKey}`,
        Accept: "application/json",
      };
      // 两种协议共用同一状态码映射；请求体按协议分支：Whisper multipart / chat JSON。
      let body: FormData | string;
      if (config.protocol === "chat-completions") {
        headers["Content-Type"] = "application/json";
        body = JSON.stringify({
          model: config.model,
          messages: [
            {
              role: "user",
              content: [
                {
                  type: "input_audio",
                  input_audio: {
                    data: `data:audio/wav;base64,${Buffer.from(wav).toString("base64")}`,
                  },
                },
              ],
            },
          ],
        });
      } else {
        const form = new FormData();
        form.append("model", config.model);
        form.append("file", new Blob([wav], { type: "audio/wav" }), "speech.wav");
        body = form;
      }
      const response = await deps.fetch(url, {
        method: "POST",
        headers,
        body,
        signal: controller.signal,
      });
      if (response.status === 401 || response.status === 403) {
        return { ok: false, code: "unauthorized", httpStatus: response.status };
      }
      if (response.status === 429) {
        return { ok: false, code: "rate_limited", httpStatus: response.status };
      }
      if (response.status >= 500) {
        return { ok: false, code: "unavailable", httpStatus: response.status };
      }
      if (response.status >= 400) {
        return { ok: false, code: "bad_request", httpStatus: response.status };
      }
      const bodyJson = (await response.json().catch(() => null)) as unknown;
      const text = extractTranscriptionText(bodyJson, config.protocol);
      if (text === undefined) {
        return { ok: false, code: "failed", httpStatus: response.status };
      }
      return { ok: true, text };
    } catch {
      // 超时中止带专用 reason；其余 reject（DNS、断网、代理、transport 已释放）都归 network。
      if (controller.signal.aborted && controller.signal.reason === uploadTimeoutReason) {
        return { ok: false, code: "upstream_timeout" };
      }
      return { ok: false, code: "network" };
    } finally {
      clearTimeout(timer);
      if (session.abort === controller) session.abort = null;
    }
  }

  function doFinish(session: Session, config: VoiceInputRuntimeConfig) {
    log.info(undefined, "voice input finish", {
      attemptId: session.attemptId,
      durationMs: Date.now() - session.startedAt,
      bytes: session.bufferedBytes,
    });
    if (session.bufferedBytes === 0) {
      fail(session, "audio_too_short");
      return;
    }
    const wav = encodeWavPcm16(concatChunks(session.chunks, session.bufferedBytes));
    void upload(session, wav, config).then((outcome) => settle(session, outcome));
  }

  function settle(session: Session, outcome: UploadOutcome) {
    if (current !== session || session.settled) return;
    if (!outcome.ok) {
      fail(session, outcome.code, outcome.httpStatus);
      return;
    }
    log.info(undefined, "voice input completed", {
      attemptId: session.attemptId,
      length: outcome.text.length,
    });
    emit(session, {
      attemptId: session.attemptId,
      type: "completed",
      text: outcome.text,
    });
    release(session);
  }

  return {
    onEvent: emitter.event,
    async start({ attemptId, language }) {
      if (current) replace(current);
      const session: Session = {
        attemptId,
        language,
        startedAt: Date.now(),
        chunks: [],
        bufferedBytes: 0,
        maxBytes: null,
        config: null,
        finished: false,
        finishRequested: false,
        settled: false,
        abort: null,
      };
      current = session;
      log.info(undefined, "voice input start", { attemptId, language });
      void prepare(session);
    },
    async sendAudio({ attemptId, chunk }) {
      const session = current;
      if (!session || session.attemptId !== attemptId || session.finished || session.settled)
        return;
      const remaining =
        session.maxBytes === null ? chunk.byteLength : session.maxBytes - session.bufferedBytes;
      if (remaining <= 0) return;
      const kept = remaining >= chunk.byteLength ? chunk : chunk.subarray(0, remaining);
      session.chunks.push(kept);
      session.bufferedBytes += kept.byteLength;
    },
    async finish({ attemptId }) {
      const session = current;
      if (!session || session.attemptId !== attemptId || session.finished || session.settled)
        return;
      session.finished = true;
      // start 的配置读取尚未完成时挂起，等 started 后再判短 / 上传，避免把真实录音误判为空音频。
      if (session.config === null) {
        session.finishRequested = true;
        return;
      }
      doFinish(session, session.config);
    },
    async cancel({ attemptId }) {
      const session = current;
      if (!session || session.attemptId !== attemptId) return;
      log.info(undefined, "voice input cancelled", {
        attemptId: session.attemptId,
        durationMs: Date.now() - session.startedAt,
      });
      session.settled = true;
      session.abort?.abort();
      release(session);
    },
    dispose() {
      if (current) {
        current.settled = true;
        current.abort?.abort();
        release(current);
      }
      emitter.dispose();
    },
  };
}
