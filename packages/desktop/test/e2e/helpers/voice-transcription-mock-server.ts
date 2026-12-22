/**
 * Composer 语音输入（自配转写）E2E 的转写端点替身
 * （specs/composer-voice-input-custom-asr.md）。
 *
 * 实现 Host 上传用的两种协议端点：`POST {baseUrl}/audio/transcriptions`（Whisper 风格
 * multipart：model + file=speech.wav）与 `POST {baseUrl}/chat/completions`（JSON：
 * messages + input_audio data URL），行为由共用 `scenario` 控制；其余路径返回 404。
 * 替身由 wdio beforeSession 在 Electron 启动前启动（prepareVoiceTranscriptionFixture），
 * 端口写进播种的 `voiceInput.asr.baseUrl`，测试经 `/__e2e/asr/*` 控制端点切换场景、读取记录。
 */
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { createServer, type IncomingMessage, type ServerResponse } from "node:http";
import type { AddressInfo } from "node:net";
import { dirname } from "node:path";

export type VoiceTranscriptionScenario =
  /** 延迟可选；hold 由 /__e2e/asr/release 放行后按 text 回 200 */
  | { kind: "ok"; text: string; delayMs?: number }
  /** 401：鉴权失败 */
  | { kind: "unauthorized" }
  /** 429：限流 */
  | { kind: "rateLimited" }
  /** 500：服务不可用 */
  | { kind: "unavailable" }
  /** 400：其余客户端错误 */
  | { kind: "badRequest" }
  /** 200 但 text 为空：提示没有识别到内容 */
  | { kind: "empty" }
  /** 收到请求后挂起，等 /__e2e/asr/release 按 text 回 200 */
  | { kind: "hold"; text: string }
  /** 读完整请求后直接断开连接：Host 走 network 错误 */
  | { kind: "drop" };

export interface VoiceTranscriptionRequestLog {
  model: string;
  authorization: string | undefined;
  filename: string | null;
  fileBytes: number;
  /** 按 WAV data 字节数折算：16000Hz 单声道 PCM16 每秒 32000 字节 */
  durationMs: number;
  /** 前 44 字节是否符合标准 RIFF/WAVE/PCM/单声道/16000Hz/16bit 头 */
  wavValid: boolean;
}

export interface VoiceTranscriptionMockState {
  scenario: VoiceTranscriptionScenario;
  requests: VoiceTranscriptionRequestLog[];
}

interface VoiceTranscriptionMockServer {
  baseUrl: string;
  close(): Promise<void>;
}

interface ParsedMultipart {
  fields: Record<string, string>;
  files: Array<{ name: string; filename: string | null; data: Buffer }>;
}

function readBody(request: IncomingMessage): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    const chunks: Buffer[] = [];
    // 客户端中途断开时只有 aborted/close，没有 end；不补监听会让 handler 永久悬挂。
    const finish = (error?: Error) => {
      request.removeAllListeners("data");
      if (error) reject(error);
      else resolve(Buffer.concat(chunks));
    };
    request.on("data", (chunk: Buffer) => chunks.push(chunk));
    request.on("end", () => finish());
    request.on("aborted", () => finish(new Error("request aborted before body completed")));
    request.on("error", finish);
  });
}

function readJsonBody<T>(request: IncomingMessage, fallback: T): Promise<T> {
  return readBody(request).then((body) => {
    if (body.length === 0) return fallback;
    return JSON.parse(body.toString("utf8")) as T;
  });
}

function writeJson(response: ServerResponse, payload: unknown, statusCode = 200) {
  // hold 场景放行时客户端可能已随 cancel 断开；写向已销毁的响应按丢弃处理，不让替身崩溃。
  if (response.destroyed) return;
  response.on("error", () => undefined);
  response.statusCode = statusCode;
  response.setHeader("Content-Type", "application/json");
  response.end(JSON.stringify(payload));
}

/** 手工拆 multipart/form-data（无依赖）：按 boundary 切分，解析每个 part 的 Disposition 头。 */
function parseMultipart(body: Buffer, contentType: string | undefined): ParsedMultipart | null {
  const match = /boundary=(?:"([^"]+)"|([^;,]+))/iu.exec(contentType ?? "");
  const boundary = match?.[1] ?? match?.[2];
  if (!boundary) return null;
  const delimiter = Buffer.from(`--${boundary}`, "utf8");
  const fields: Record<string, string> = {};
  const files: ParsedMultipart["files"] = [];
  let cursor = body.indexOf(delimiter);
  while (cursor !== -1) {
    const lineEnd = cursor + delimiter.length;
    // 结束分隔符 `--boundary--`：后面没有更多 part。
    if (
      body
        .slice(lineEnd, lineEnd + 2)
        .toString("latin1")
        .startsWith("--")
    )
      break;
    const headStart = lineEnd + 2; // 跳过分隔符后的 \r\n
    const headEnd = body.indexOf("\r\n\r\n", headStart);
    if (headEnd === -1) break;
    const disposition = body.slice(headStart, headEnd).toString("utf8");
    const nameMatch = /name="([^"]*)"/iu.exec(disposition);
    const filenameMatch = /filename="([^"]*)"/iu.exec(disposition);
    const name = nameMatch?.[1] ?? "";
    const next = body.indexOf(delimiter, headEnd + 4);
    if (next === -1) break;
    // part 内容在 \r\n\r\n 之后、下一个分隔符前的 \r\n 之前。
    const data = body.slice(headEnd + 4, next - 2);
    if (filenameMatch) {
      files.push({ name, filename: filenameMatch[1] ?? null, data });
    } else {
      fields[name] = data.toString("utf8");
    }
    cursor = next;
  }
  return { fields, files };
}

/** 标准 44 字节 WAV 头：RIFF/WAVE/fmt、PCM、单声道、16000Hz、16bit。 */
function isStandardWavHeader(data: Buffer): boolean {
  if (data.length < 44) return false;
  return (
    data.toString("latin1", 0, 4) === "RIFF" &&
    data.toString("latin1", 8, 12) === "WAVE" &&
    data.toString("latin1", 12, 16) === "fmt " &&
    data.readUInt32LE(16) === 16 &&
    data.readUInt16LE(20) === 1 &&
    data.readUInt16LE(22) === 1 &&
    data.readUInt32LE(24) === 16000 &&
    data.readUInt32LE(28) === 32000 &&
    data.readUInt16LE(32) === 2 &&
    data.readUInt16LE(34) === 16 &&
    data.toString("latin1", 36, 40) === "data"
  );
}

function delay(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

/** chat-completions 协议的成功响应；content 即 Host 取的转写文本。 */
function chatCompletionResponse(text: string): unknown {
  return {
    choices: [{ index: 0, message: { role: "assistant", content: text } }],
  };
}

/** chat 请求里的音频：messages[0].content 里找 input_audio data URL，取 Base64 WAV 字节。 */
function extractChatAudio(body: unknown): Buffer | null {
  const messages = (body as { messages?: Array<{ content?: unknown }> } | null)?.messages;
  const content = messages?.[0]?.content;
  if (!Array.isArray(content)) return null;
  for (const part of content) {
    const inputAudio = (part as { type?: unknown; input_audio?: { data?: unknown } } | null)
      ?.input_audio;
    if (
      (part as { type?: unknown } | null)?.type === "input_audio" &&
      typeof inputAudio?.data === "string"
    ) {
      const base64 = inputAudio.data.replace(/^data:audio\/wav;base64,/, "");
      try {
        return Buffer.from(base64, "base64");
      } catch {
        return null;
      }
    }
  }
  return null;
}

/** 场景与错误注入对两种协议端点共用；成功响应由各端点按协议形状回写。 */
async function applyScenario(
  state: {
    scenario: VoiceTranscriptionScenario;
    requests: VoiceTranscriptionRequestLog[];
    held: Array<{ respond: (text: string) => void; text: string }>;
  },
  response: ServerResponse,
  respondText: (text: string) => void,
): Promise<void> {
  const scenario = state.scenario;
  switch (scenario.kind) {
    case "unauthorized":
      writeJson(response, { error: { message: "invalid api key" } }, 401);
      return;
    case "rateLimited":
      writeJson(response, { error: { message: "rate limited" } }, 429);
      return;
    case "unavailable":
      writeJson(response, { error: { message: "unavailable" } }, 500);
      return;
    case "badRequest":
      writeJson(response, { error: { message: "bad request" } }, 400);
      return;
    case "empty":
      respondText("");
      return;
    case "hold":
      // 客户端可能中途取消：respond 时若响应已销毁按丢弃处理。
      state.held.push({
        text: scenario.text,
        respond: (text) => respondText(text),
      });
      return;
    case "drop":
      // 客户端已完成上传；直接断开让它得到无响应的传输失败（Host 归为 network）。
      response.socket?.destroy();
      return;
    case "ok":
      if (scenario.delayMs) await delay(scenario.delayMs);
      respondText(scenario.text);
      return;
  }
}

export async function startVoiceTranscriptionMockServer(
  initialScenario: VoiceTranscriptionScenario,
): Promise<VoiceTranscriptionMockServer> {
  const state = {
    scenario: initialScenario,
    requests: [] as VoiceTranscriptionRequestLog[],
    held: [] as Array<{ respond: (text: string) => void; text: string }>,
  };
  const server = createServer(async (request, response) => {
    // 客户端断开等异常按 500 收口，不能让 async handler 的 rejection 冲垮 worker。
    try {
      await handleMockRequest(request, response, state);
    } catch {
      writeJson(response, { error: "mock handler failed" }, 500);
    }
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  const { port } = server.address() as AddressInfo;
  return {
    baseUrl: `http://127.0.0.1:${port}`,
    close: () =>
      new Promise<void>((resolve) => {
        server.close(() => resolve());
      }),
  };
}

async function handleMockRequest(
  request: IncomingMessage,
  response: ServerResponse,
  state: {
    scenario: VoiceTranscriptionScenario;
    requests: VoiceTranscriptionRequestLog[];
    held: Array<{ respond: (text: string) => void; text: string }>;
  },
) {
  const url = new URL(request.url ?? "/", "http://127.0.0.1");
  if (url.pathname === "/__e2e/asr/reset" && request.method === "POST") {
    state.scenario = await readJsonBody(request, {
      kind: "ok",
      text: "你好世界",
    } satisfies VoiceTranscriptionScenario);
    state.requests.length = 0;
    state.held.length = 0;
    writeJson(response, { ok: true });
    return;
  }
  if (url.pathname === "/__e2e/asr/scenario" && request.method === "POST") {
    state.scenario = await readJsonBody(request, {
      kind: "ok",
      text: "你好世界",
    } satisfies VoiceTranscriptionScenario);
    writeJson(response, { ok: true });
    return;
  }
  if (url.pathname === "/__e2e/asr/release" && request.method === "POST") {
    await readBody(request);
    const released = state.held.splice(0);
    for (const entry of released) entry.respond(entry.text);
    writeJson(response, { released: released.length });
    return;
  }
  if (url.pathname === "/__e2e/asr/state" && request.method === "GET") {
    writeJson(response, { scenario: state.scenario, requests: state.requests });
    return;
  }
  if (url.pathname === "/audio/transcriptions" && request.method === "POST") {
    const body = await readBody(request);
    const parsed = parseMultipart(body, request.headers["content-type"]);
    const file = parsed?.files.find((part) => part.name === "file") ?? null;
    const model = parsed?.fields.model ?? "";
    state.requests.push({
      model,
      authorization: request.headers.authorization,
      filename: file?.filename ?? null,
      fileBytes: file?.data.byteLength ?? 0,
      durationMs: file ? Math.round((file.data.byteLength / 32000) * 1000) : 0,
      wavValid: file ? isStandardWavHeader(file.data) : false,
    });
    await applyScenario(state, response, (text) => writeJson(response, { text }));
    return;
  }
  if (url.pathname === "/chat/completions" && request.method === "POST") {
    const body = await readJsonBody(request, null);
    const audio = extractChatAudio(body);
    const modelField = (body as { model?: unknown } | null)?.model;
    state.requests.push({
      model: typeof modelField === "string" ? modelField : "",
      authorization: request.headers.authorization,
      filename: null,
      fileBytes: audio?.byteLength ?? 0,
      durationMs: audio ? Math.round((audio.byteLength / 32000) * 1000) : 0,
      wavValid: audio ? isStandardWavHeader(audio) : false,
    });
    await applyScenario(state, response, (text) =>
      writeJson(response, chatCompletionResponse(text)),
    );
    return;
  }
  writeJson(response, { error: "not found" }, 404);
}

export const VOICE_TRANSCRIPTION_SPEC = "composer-voice-input-custom-asr.test.ts";
export const VOICE_TRANSCRIPTION_MOCK_URL_ENV = "ZCODE_E2E_VOICE_TRANSCRIPTION_MOCK_URL";
/** API Key 在 credentialService 的键名；setting.json 只保存这个名字。 */
export const VOICE_INPUT_E2E_CREDENTIAL_KEY = "voice-input:asr:api-key";
export const VOICE_INPUT_E2E_MODEL = "e2e-asr";
export const VOICE_INPUT_E2E_API_KEY = "e2e-asr-key";
/** 播种显式写协议，存量用例保持 Whisper 兼容路径；chat 用例按需覆盖。 */
export const VOICE_INPUT_E2E_PROTOCOL = "openai-transcriptions" as const;
export const VOICE_INPUT_E2E_MAX_DURATION_SEC = 30;

interface VoiceTranscriptionFixtureOptions {
  specs: string[];
  settingsFile: string;
  credentialsFile: string;
}

async function seedJsonFile(filePath: string, patch: Record<string, unknown>) {
  await mkdir(dirname(filePath), { recursive: true });
  const current = (await readFile(filePath, "utf8")
    .then((raw) => JSON.parse(raw) as Record<string, unknown>)
    .catch(() => ({}))) as Record<string, unknown>;
  await writeFile(filePath, JSON.stringify({ ...current, ...patch }), "utf8");
}

/**
 * 本 spec 专用接线：Electron 启动前启动替身，把端口写进播种的 voiceInput 配置，
 * 并把 API Key 明文写进 credentials.json（应用按凭据读取路径解密，与 seedCredentials 同一约定）。
 * 返回 null 表示本轮没有调度该 spec；返回的 stop 在 afterSession / onComplete 关闭替身并还原环境。
 */
export async function prepareVoiceTranscriptionFixture(
  options: VoiceTranscriptionFixtureOptions,
): Promise<(() => Promise<void>) | null> {
  const requested = options.specs.some((spec) =>
    spec.replaceAll("\\", "/").endsWith(`/${VOICE_TRANSCRIPTION_SPEC}`),
  );
  if (!requested) return null;
  const mock = await startVoiceTranscriptionMockServer({ kind: "ok", text: "你好世界" });
  const previousMockUrl = process.env[VOICE_TRANSCRIPTION_MOCK_URL_ENV];
  process.env[VOICE_TRANSCRIPTION_MOCK_URL_ENV] = mock.baseUrl;
  await seedJsonFile(options.settingsFile, {
    voiceInput: {
      enabled: true,
      asr: {
        baseUrl: mock.baseUrl,
        apiKeyCredentialKey: VOICE_INPUT_E2E_CREDENTIAL_KEY,
        model: VOICE_INPUT_E2E_MODEL,
        protocol: VOICE_INPUT_E2E_PROTOCOL,
        maxDurationSec: VOICE_INPUT_E2E_MAX_DURATION_SEC,
      },
    },
  });
  await seedJsonFile(options.credentialsFile, {
    [VOICE_INPUT_E2E_CREDENTIAL_KEY]: VOICE_INPUT_E2E_API_KEY,
  });
  return async () => {
    if (previousMockUrl === undefined) delete process.env[VOICE_TRANSCRIPTION_MOCK_URL_ENV];
    else process.env[VOICE_TRANSCRIPTION_MOCK_URL_ENV] = previousMockUrl;
    await mock.close();
  };
}
