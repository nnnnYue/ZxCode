/**
 * Composer 语音输入（自配 OpenAI 兼容转写）的配置判定 —— 纯数据 + 纯函数，无任何 IO。
 * 话筒显隐与设置页「语音输入」卡片的补齐提示共用同一份判定（specs/composer-voice-input-custom-asr.md）。
 */
import type { AppSettings } from "./protocol.js";

/** API Key 在 credentialService 的键名；setting.json 只保存这个名字，不保存密钥本身。 */
export const VOICE_INPUT_ASR_API_KEY_CREDENTIAL_KEY = "voice-input:asr:api-key";
export const VOICE_INPUT_MAX_DURATION_SEC_DEFAULT = 30;
export const VOICE_INPUT_MAX_DURATION_SEC_MIN = 5;
export const VOICE_INPUT_MAX_DURATION_SEC_MAX = 600;

export type VoiceInputMissingItem = "baseUrl" | "apiKey" | "model";

export interface ResolvedVoiceInputConfig {
  /** 开关开启且接口地址、API Key、模型齐全 */
  readonly configured: boolean;
  readonly enabled: boolean;
  /** 去首尾空白与尾部斜杠 */
  readonly baseUrl: string;
  readonly apiKeyCredentialKey: string;
  readonly model: string;
  readonly maxDurationSec: number;
  /** 开关开启时仍缺的项，供设置页提示 */
  readonly missing: readonly VoiceInputMissingItem[];
}

/** 归一化录音时长：非法（非整数或越界）时回退默认值。 */
function normalizeMaxDurationSec(value: unknown): number {
  return typeof value === "number" &&
    Number.isInteger(value) &&
    value >= VOICE_INPUT_MAX_DURATION_SEC_MIN &&
    value <= VOICE_INPUT_MAX_DURATION_SEC_MAX
    ? value
    : VOICE_INPUT_MAX_DURATION_SEC_DEFAULT;
}

/** 去首尾空白与尾部斜杠；空串原样返回。 */
function normalizeBaseUrl(value: unknown): string {
  if (typeof value !== "string") {
    return "";
  }
  return value.trim().replace(/\/+$/, "");
}

export function resolveVoiceInputConfig(
  settings: Pick<AppSettings, "voiceInput"> | undefined | null,
): ResolvedVoiceInputConfig {
  const asr = settings?.voiceInput?.asr;
  const enabled = settings?.voiceInput?.enabled === true;
  const baseUrl = normalizeBaseUrl(asr?.baseUrl);
  const apiKeyCredentialKey =
    typeof asr?.apiKeyCredentialKey === "string" ? asr.apiKeyCredentialKey : "";
  const model = typeof asr?.model === "string" ? asr.model : "";
  const maxDurationSec = normalizeMaxDurationSec(asr?.maxDurationSec);

  const missing: VoiceInputMissingItem[] = [];
  if (!baseUrl) missing.push("baseUrl");
  if (!apiKeyCredentialKey.trim()) missing.push("apiKey");
  if (!model.trim()) missing.push("model");

  return {
    configured: enabled && missing.length === 0,
    enabled,
    baseUrl,
    apiKeyCredentialKey,
    model,
    maxDurationSec,
    missing,
  };
}
