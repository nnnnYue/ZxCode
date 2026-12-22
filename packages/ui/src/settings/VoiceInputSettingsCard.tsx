import { useCallback, useEffect, useMemo, useState } from "react";
import { Save } from "lucide-react";
import {
  normalizeVoiceInputAsrProtocol,
  resolveVoiceInputConfig,
  TID_SETTINGS_VOICE_INPUT_API_KEY,
  TID_SETTINGS_VOICE_INPUT_BASE_URL,
  TID_SETTINGS_VOICE_INPUT_ENABLED,
  TID_SETTINGS_VOICE_INPUT_HINT,
  TID_SETTINGS_VOICE_INPUT_MAX_DURATION,
  TID_SETTINGS_VOICE_INPUT_MODEL,
  TID_SETTINGS_VOICE_INPUT_PROTOCOL,
  TID_SETTINGS_VOICE_INPUT_PROTOCOL_ITEM,
  TID_SETTINGS_VOICE_INPUT_SAVE,
  testId,
  VOICE_INPUT_ASR_API_KEY_CREDENTIAL_KEY,
  VOICE_INPUT_ASR_PROTOCOLS,
  VOICE_INPUT_ASR_PROTOCOL_DEFAULT,
  VOICE_INPUT_MAX_DURATION_SEC_DEFAULT,
  VOICE_INPUT_MAX_DURATION_SEC_MAX,
  VOICE_INPUT_MAX_DURATION_SEC_MIN,
  type VoiceInputAsrProtocol,
} from "@zcode/shared";
import { Button } from "@/components/ui/button.js";
import { Input } from "@/components/ui/input.js";
import {
  Select,
  SelectContent,
  SelectRichItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select.js";
import { Switch } from "@/components/ui/switch.js";
import { toast } from "@/components/ui/toast.js";
import { logger } from "@/logger.js";
import { useZCodeIntl } from "@/i18n/IntlProvider.js";
import { useServices } from "@/hooks/useServices.js";
import { useSettings } from "@/hooks/useSettingService.js";
import { useShortcutCommandLabel } from "@/shortcuts/useShortcutBindings.js";
import { runUserActionAsync } from "@/lib/userActionTelemetry.js";
import { TECHNICAL_INPUT_ATTRIBUTES } from "@/lib/technicalInputAttributes.js";
import { ApiKeyInput } from "@/settings/model-provider-section/ApiKeyInput.js";
import { SettingsGroupCard, SettingsRow } from "@/settings/SettingsPageParts.js";

/** setting.json 里 voiceInput.asr 的落盘字段（保存为完整对象，读取侧按缺失降级）。 */
interface StoredVoiceInputAsr {
  baseUrl?: string;
  apiKeyCredentialKey?: string;
  model?: string;
  protocol?: string;
  maxDurationSec?: number;
}

/** 配置表单草稿；apiKey 只写不读，maxDurationSec 保留原始输入文本（空串回退默认值）。 */
interface VoiceInputDraft {
  baseUrl: string;
  apiKey: string;
  model: string;
  protocol: VoiceInputAsrProtocol;
  maxDurationSec: string;
}

/** 草稿跟随落盘值：API Key 永远从空输入开始，不把已存密钥载入渲染进程。 */
function toVoiceInputDraft(asr: StoredVoiceInputAsr | undefined): VoiceInputDraft {
  return {
    baseUrl: typeof asr?.baseUrl === "string" ? asr.baseUrl : "",
    apiKey: "",
    model: typeof asr?.model === "string" ? asr.model : "",
    protocol: normalizeVoiceInputAsrProtocol(asr?.protocol),
    maxDurationSec: typeof asr?.maxDurationSec === "number" ? String(asr.maxDurationSec) : "",
  };
}

/** 接口地址要求能被 new URL 解析且协议为 http(s)；空串解析失败同样无效。 */
function isValidVoiceInputBaseUrl(value: string): boolean {
  try {
    const url = new URL(value);
    return url.protocol === "http:" || url.protocol === "https:";
  } catch {
    return false;
  }
}

/** 最长录音：空输入回退默认值；非整数或越界视为无效。 */
function parseVoiceInputMaxDurationSec(value: string): number | undefined {
  const trimmed = value.trim();
  if (!trimmed) {
    return VOICE_INPUT_MAX_DURATION_SEC_DEFAULT;
  }
  const parsed = Number(trimmed);
  return Number.isInteger(parsed) &&
    parsed >= VOICE_INPUT_MAX_DURATION_SEC_MIN &&
    parsed <= VOICE_INPUT_MAX_DURATION_SEC_MAX
    ? parsed
    : undefined;
}

/**
 * 设置-基础设置-自定义-语音输入（specs/composer-voice-input-custom-asr.md）。
 * 配置状态所有者是 AppSettings.voiceInput（settingService 单一写入路径），API Key 存
 * credentialService（键名 voice-input:asr:api-key，只写不读，不进 setting.json）；
 * 这里的 draft 只是未提交草稿，保存是配置字段的唯一写入路径，先写凭据、再写设置。
 * 关闭开关时表单隐藏、已保存配置保留；补齐提示与输入框话筒共用
 * resolveVoiceInputConfig 的同一份配置判定。
 */
export function VoiceInputSettingsCard() {
  const { intl } = useZCodeIntl();
  const { settings, update } = useSettings();
  const { credentialService } = useServices();
  const storedEnabled = settings?.voiceInput?.enabled === true;
  // storedAsr 必须引用稳定：以 settings 快照为唯一依赖做 useMemo（同 CustomSection），
  // 若在渲染期直接取字段，每轮生成的新对象会成为下方 useEffect 的依赖，
  // 反复 setDraft 触发无限重渲染（React error #185）。
  const storedAsr = useMemo(() => settings?.voiceInput?.asr, [settings]);
  const [draft, setDraft] = useState<VoiceInputDraft>(() => toVoiceInputDraft(storedAsr));
  const [dirty, setDirty] = useState(false);
  const [saving, setSaving] = useState(false);
  const [apiKeyVisible, setApiKeyVisible] = useState(false);

  // 草稿只在「未编辑」时跟随落盘值，避免别处（其它窗口/远端）刷新覆盖正在编辑的内容。
  useEffect(() => {
    if (dirty) {
      return;
    }
    setDraft(toVoiceInputDraft(storedAsr));
  }, [dirty, storedAsr]);

  const voiceConfig = useMemo(() => resolveVoiceInputConfig(settings), [settings]);
  // 已存凭据键名即「API Key 已配置」；输入框不回读密钥，留空保存时保留原凭据。
  const hasStoredApiKey = voiceConfig.apiKeyCredentialKey.trim() !== "";
  const shortcutLabel = useShortcutCommandLabel("toggleVoiceInput");

  // 行内校验随草稿实时推导：保存按钮只在「已编辑且全部有效」时可用。
  const parsed = useMemo(() => {
    const baseUrl = draft.baseUrl.trim();
    const apiKey = draft.apiKey.trim();
    const model = draft.model.trim();
    const maxDurationSec = parseVoiceInputMaxDurationSec(draft.maxDurationSec);
    const baseUrlValid = isValidVoiceInputBaseUrl(baseUrl);
    const apiKeyValid = apiKey !== "" || hasStoredApiKey;
    const modelValid = model !== "";
    const maxDurationValid = maxDurationSec !== undefined;
    const valid = baseUrlValid && apiKeyValid && modelValid && maxDurationValid;
    return {
      errors: {
        baseUrl: !baseUrlValid,
        apiKey: !apiKeyValid,
        model: !modelValid,
        maxDuration: !maxDurationValid,
      },
      valid,
      value:
        valid && maxDurationSec !== undefined
          ? {
              baseUrl,
              // undefined = 用户留空，保留已存凭据
              apiKey: apiKey !== "" ? apiKey : undefined,
              model,
              protocol: draft.protocol,
              maxDurationSec,
            }
          : undefined,
    };
  }, [draft, hasStoredApiKey]);

  const canSave = dirty && parsed.valid;
  const showIncompleteHint = storedEnabled && !voiceConfig.configured;

  const handleToggle = useCallback(
    async (checked: boolean) => {
      await runUserActionAsync({
        input: {
          featureId: "settings.custom",
          action: "toggle_voice_input",
          trigger: "switch",
        },
        operation: () =>
          update({
            voiceInput: {
              enabled: checked,
              asr: storedAsr ?? {
                baseUrl: "",
                apiKeyCredentialKey: "",
                model: "",
                protocol: VOICE_INPUT_ASR_PROTOCOL_DEFAULT,
                maxDurationSec: VOICE_INPUT_MAX_DURATION_SEC_DEFAULT,
              },
            },
          }),
        completed: {
          resultSource: "setting_service",
          stateAfter: checked ? "enabled" : "disabled",
        },
        failureStage: "settings_commit",
      });
    },
    [update, storedAsr],
  );

  const handleDraftChange = useCallback(
    (field: "baseUrl" | "model" | "maxDurationSec", value: string) => {
      setDraft((prev) => ({ ...prev, [field]: value }));
      setDirty(true);
    },
    [],
  );

  const handleProtocolChange = useCallback(
    (rawValue: string) => {
      const next = normalizeVoiceInputAsrProtocol(rawValue);
      if (next === draft.protocol) return;
      setDraft((prev) => ({ ...prev, protocol: next }));
      setDirty(true);
    },
    [draft.protocol],
  );

  const handleApiKeyChange = useCallback((value: string) => {
    setDraft((prev) => ({ ...prev, apiKey: value }));
    setDirty(true);
  }, []);

  const handleSave = useCallback(async () => {
    const value = parsed.value;
    if (!dirty || !value) {
      return;
    }
    setSaving(true);
    try {
      await runUserActionAsync({
        input: {
          featureId: "settings.custom",
          action: "save_voice_input",
          trigger: "button",
        },
        operation: async () => {
          // 先写凭据、再写设置（specs/composer-voice-input-custom-asr.md）；凭据失败时
          // 不更新设置，避免留下指向不存在密钥的配置。
          if (value.apiKey !== undefined) {
            await credentialService.save(VOICE_INPUT_ASR_API_KEY_CREDENTIAL_KEY, value.apiKey);
          }
          await update({
            voiceInput: {
              enabled: true,
              asr: {
                baseUrl: value.baseUrl,
                apiKeyCredentialKey: VOICE_INPUT_ASR_API_KEY_CREDENTIAL_KEY,
                model: value.model,
                protocol: value.protocol,
                maxDurationSec: value.maxDurationSec,
              },
            },
          });
          setDirty(false);
        },
        completed: {
          resultSource: "setting_service",
          configured: true,
        },
        failureStage: "settings_commit",
      });
      toast(intl.formatMessage({ id: "settings.custom.voiceInput.saved" }));
    } catch (error) {
      logger.warn("保存语音输入配置失败", error);
      toast(intl.formatMessage({ id: "settings.custom.voiceInput.saveFailed" }));
    } finally {
      setSaving(false);
    }
  }, [parsed, dirty, credentialService, intl, update]);

  return (
    <SettingsGroupCard>
      <SettingsRow
        label={intl.formatMessage({ id: "settings.custom.voiceInput.title" })}
        description={
          <>
            {intl.formatMessage({ id: "settings.custom.voiceInput.description" })}
            {shortcutLabel ? (
              <span className="block">
                {intl.formatMessage(
                  { id: "settings.custom.voiceInput.shortcutHint" },
                  { shortcut: shortcutLabel },
                )}
              </span>
            ) : null}
          </>
        }
        control={
          <Switch
            aria-label={intl.formatMessage({ id: "settings.custom.voiceInput.title" })}
            checked={storedEnabled}
            data-testid={TID_SETTINGS_VOICE_INPUT_ENABLED}
            onCheckedChange={(checked) => void handleToggle(checked)}
          />
        }
      />
      {storedEnabled ? (
        <div className="space-y-3 border-t border-border px-4 py-3">
          {showIncompleteHint ? (
            <p
              className="text-ui-sm text-foreground-subtle"
              data-testid={TID_SETTINGS_VOICE_INPUT_HINT}
            >
              {intl.formatMessage({ id: "settings.custom.voiceInput.hint.incomplete" })}
            </p>
          ) : null}
          <div className="space-y-3">
            <div>
              <label className="mb-1 block text-ui-base text-foreground-subtle">
                {intl.formatMessage({ id: "settings.custom.voiceInput.protocol.label" })}
              </label>
              <Select value={draft.protocol} onValueChange={handleProtocolChange}>
                <SelectTrigger
                  size="lg"
                  className="w-full justify-between"
                  aria-label={intl.formatMessage({
                    id: "settings.custom.voiceInput.protocol.label",
                  })}
                  data-testid={TID_SETTINGS_VOICE_INPUT_PROTOCOL}
                >
                  <SelectValue />
                </SelectTrigger>
                <SelectContent
                  position="popper"
                  align="end"
                  sideOffset={4}
                  className="w-(--radix-select-trigger-width)"
                >
                  {VOICE_INPUT_ASR_PROTOCOLS.map((protocol) => (
                    <SelectRichItem
                      key={protocol}
                      value={protocol}
                      data-testid={testId(TID_SETTINGS_VOICE_INPUT_PROTOCOL_ITEM, protocol)}
                      title={intl.formatMessage({
                        id: `settings.custom.voiceInput.protocol.option.${protocol}.title`,
                      })}
                      description={intl.formatMessage({
                        id: `settings.custom.voiceInput.protocol.option.${protocol}.description`,
                      })}
                    />
                  ))}
                </SelectContent>
              </Select>
            </div>
            <div>
              <label className="mb-1 block text-ui-base text-foreground-subtle">
                {intl.formatMessage({ id: "settings.custom.voiceInput.baseUrl.label" })}
              </label>
              <Input
                {...TECHNICAL_INPUT_ATTRIBUTES}
                type="text"
                size="lg"
                data-testid={TID_SETTINGS_VOICE_INPUT_BASE_URL}
                value={draft.baseUrl}
                placeholder={intl.formatMessage({
                  id: "settings.custom.voiceInput.baseUrl.placeholder",
                })}
                onChange={(event) => handleDraftChange("baseUrl", event.target.value)}
              />
              {dirty && parsed.errors.baseUrl ? (
                <p className="mt-1 text-ui-sm text-destructive">
                  {intl.formatMessage({ id: "settings.custom.voiceInput.invalid.baseUrl" })}
                </p>
              ) : null}
            </div>
            <div>
              <label className="mb-1 block text-ui-base text-foreground-subtle">
                {intl.formatMessage({ id: "settings.custom.voiceInput.apiKey.label" })}
              </label>
              <ApiKeyInput
                value={draft.apiKey}
                visible={apiKeyVisible}
                placeholder={
                  hasStoredApiKey
                    ? intl.formatMessage({ id: "settings.custom.voiceInput.apiKey.configured" })
                    : intl.formatMessage({ id: "settings.custom.voiceInput.apiKey.placeholder" })
                }
                testId={TID_SETTINGS_VOICE_INPUT_API_KEY}
                onChange={handleApiKeyChange}
                onToggleVisibility={() => setApiKeyVisible((visible) => !visible)}
              />
              {dirty && parsed.errors.apiKey ? (
                <p className="mt-1 text-ui-sm text-destructive">
                  {intl.formatMessage({ id: "settings.custom.voiceInput.invalid.apiKey" })}
                </p>
              ) : null}
            </div>
            <div>
              <label className="mb-1 block text-ui-base text-foreground-subtle">
                {intl.formatMessage({ id: "settings.custom.voiceInput.model.label" })}
              </label>
              <Input
                {...TECHNICAL_INPUT_ATTRIBUTES}
                type="text"
                size="lg"
                data-testid={TID_SETTINGS_VOICE_INPUT_MODEL}
                value={draft.model}
                placeholder={intl.formatMessage({
                  id: "settings.custom.voiceInput.model.placeholder",
                })}
                onChange={(event) => handleDraftChange("model", event.target.value)}
              />
              {dirty && parsed.errors.model ? (
                <p className="mt-1 text-ui-sm text-destructive">
                  {intl.formatMessage({ id: "settings.custom.voiceInput.invalid.model" })}
                </p>
              ) : null}
            </div>
            <div>
              <label className="mb-1 block text-ui-base text-foreground-subtle">
                {intl.formatMessage({ id: "settings.custom.voiceInput.maxDuration.label" })}
              </label>
              <Input
                {...TECHNICAL_INPUT_ATTRIBUTES}
                type="number"
                size="lg"
                min={VOICE_INPUT_MAX_DURATION_SEC_MIN}
                max={VOICE_INPUT_MAX_DURATION_SEC_MAX}
                inputMode="numeric"
                data-testid={TID_SETTINGS_VOICE_INPUT_MAX_DURATION}
                value={draft.maxDurationSec}
                placeholder={String(VOICE_INPUT_MAX_DURATION_SEC_DEFAULT)}
                onChange={(event) => handleDraftChange("maxDurationSec", event.target.value)}
              />
              {dirty && parsed.errors.maxDuration ? (
                <p className="mt-1 text-ui-sm text-destructive">
                  {intl.formatMessage({ id: "settings.custom.voiceInput.invalid.maxDuration" })}
                </p>
              ) : null}
            </div>
          </div>
          <div className="flex items-center gap-2">
            <Button
              type="button"
              variant="default"
              size="sm"
              disabled={!canSave || saving}
              onClick={() => void handleSave()}
              data-testid={TID_SETTINGS_VOICE_INPUT_SAVE}
            >
              <Save className="size-4" />
              {intl.formatMessage({ id: "settings.custom.voiceInput.save" })}
            </Button>
          </div>
        </div>
      ) : null}
    </SettingsGroupCard>
  );
}
