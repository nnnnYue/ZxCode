import {
  TID_SETTINGS_BACK_BUTTON,
  TID_SETTINGS_PAGE,
  TID_SETTINGS_SECTION_NAV,
  TID_SETTINGS_VOICE_INPUT_API_KEY,
  TID_SETTINGS_VOICE_INPUT_BASE_URL,
  TID_SETTINGS_VOICE_INPUT_ENABLED,
  TID_SETTINGS_VOICE_INPUT_HINT,
  TID_SETTINGS_VOICE_INPUT_MODEL,
  TID_SETTINGS_VOICE_INPUT_PROTOCOL,
  TID_SETTINGS_VOICE_INPUT_PROTOCOL_ITEM,
  TID_SETTINGS_VOICE_INPUT_SAVE,
  TID_TASK_SETTINGS_BUTTON,
  TID_V4_COMPOSER_INPUT,
  TID_V4_COMPOSER_SEND,
  TID_V4_COMPOSER_VOICE_INPUT,
  TID_V4_COMPOSER_VOICE_PERMISSION_GUIDE,
  TID_V4_COMPOSER_VOICE_WAVEFORM,
  testId,
} from "@zcode/shared/test-ids";
import {
  clickTestIdByDom,
  clickTestIdByWebDriver,
  readSettings,
  seedSettings,
  setInputValueByTestIdDom,
  waitForDefaultWorkspaceReady,
} from "#e2e/helpers/desktop-app";
import {
  VOICE_INPUT_E2E_CREDENTIAL_KEY,
  VOICE_INPUT_E2E_MODEL,
  type VoiceTranscriptionMockState,
  type VoiceTranscriptionScenario,
} from "#e2e/helpers/voice-transcription-mock-server";
import {
  clickV4Send,
  denyV4PermissionWithFeedback,
  hasV4PermissionDialog,
  getV4Messages,
  getV4PaneSnapshot,
  selectV4TaskById,
  sendV4Prompt,
  setV4ComposerText,
  startNewV4Draft,
  switchV4Mode,
  waitForV4Pane,
  waitForV4PermissionDialogInComposerDock,
  waitForV4TimelineContaining,
} from "#e2e/helpers/v4-conversation";
import { selectUpstreamModel, selectUpstreamThoughtLevel } from "#e2e/helpers/upstream-provider";
import { reloadElectronSessionSafely } from "#e2e/helpers/e2e-electron-reload";
import { waitForToastContaining } from "#e2e/helpers/conversation-session-toast";

// 规格：specs/composer-voice-input-custom-asr.md。麦克风由 wdio appArgs 的 Chromium 假设备提供（持续正弦音）；
// 转写替身由 wdio beforeSession 启动（prepareVoiceTranscriptionFixture），端口写进播种的 voiceInput.asr.baseUrl。
// 请求体按 asr.protocol 二选一（Whisper multipart / chat-completions JSON），都是一整次上传，
// 没有流式临时结果：录音中编辑器不变，结束后一次性写入最终文本。

type LexicalInputE2EElement = HTMLElement & {
  __zcodeLexicalInputE2E?: {
    getText: () => string;
    focus: () => void;
    setText: (text: string) => void;
  };
};

const PREFIX = "前缀";
const FINAL_TEXT = "你好世界";

const byId = (id: string) => $(`[data-testid="${id}"]`);

// 替身由 wdio beforeSession 在 Electron 启动前启动（prepareVoiceTranscriptionFixture）。
function mockOrigin(): string {
  const value = process.env.ZCODE_E2E_VOICE_TRANSCRIPTION_MOCK_URL;
  if (!value) throw new Error("缺少语音输入转写替身地址");
  return value;
}

// 控制端点请求必须带超时：替身与用例共用 worker 事件循环，悬挂的 keep-alive 请求
// 不能让整个 spec 静默卡死。
async function fetchMock(path: string, init?: RequestInit): Promise<Response> {
  return fetch(`${mockOrigin()}${path}`, { ...init, signal: AbortSignal.timeout(10_000) });
}

async function resetMock(scenario: VoiceTranscriptionScenario) {
  await fetchMock("/__e2e/asr/reset", {
    method: "POST",
    body: JSON.stringify(scenario),
  });
}

async function mockState(): Promise<VoiceTranscriptionMockState> {
  return (await (await fetchMock("/__e2e/asr/state")).json()) as VoiceTranscriptionMockState;
}

async function releaseHeldTranscriptions() {
  await fetchMock("/__e2e/asr/release", { method: "POST" });
}

async function voiceState(): Promise<string | null> {
  const button = await byId(TID_V4_COMPOSER_VOICE_INPUT);
  return (await button.isExisting()) ? button.getAttribute("data-voice-state") : null;
}

async function waitForVoiceState(state: string, timeoutMsg: string) {
  await browser.waitUntil(async () => (await voiceState()) === state, {
    interval: 100,
    timeout: 15_000,
    timeoutMsg: `${timeoutMsg}; latest=${await voiceState()}`,
  });
}

async function editorText(): Promise<string> {
  return browser.execute((id) => {
    const root = document.querySelector<LexicalInputE2EElement>(`[data-testid="${id}"]`);
    return root?.__zcodeLexicalInputE2E?.getText() ?? "";
  }, TID_V4_COMPOSER_INPUT);
}

/** 每个用例从固定草稿开始，光标在末尾，输入框保持焦点。 */
async function resetEditor() {
  await browser.execute(
    (id, text) => {
      const bridge = document.querySelector<LexicalInputE2EElement>(
        `[data-testid="${id}"]`,
      )?.__zcodeLexicalInputE2E;
      bridge?.setText(text);
      bridge?.focus();
    },
    TID_V4_COMPOSER_INPUT,
    PREFIX,
  );
  await browser.waitUntil(async () => (await editorText()) === PREFIX, {
    timeout: 5_000,
    timeoutMsg: "没有重置输入框",
  });
}

async function waitForEditorText(expected: string, timeoutMsg: string) {
  await browser.waitUntil(async () => (await editorText()) === expected, {
    timeout: 10_000,
    timeoutMsg: `${timeoutMsg}; latest=${JSON.stringify(await editorText())}`,
  });
}

/** 时间线里已发送的用户消息文本。 */
async function sentUserMessages(): Promise<string[]> {
  return (await getV4Messages("user")).map((message) => message.text);
}

/** 在新草稿里发送一条消息，得到一个真实会话并返回其 id。 */
async function createSession(seed: string): Promise<string> {
  await startNewV4Draft();
  await setV4ComposerText(seed);
  await clickV4Send();
  await waitForV4Pane(
    (snapshot) => Boolean(snapshot.sessionId) && snapshot.sessionId !== "draft",
    `发送 ${seed} 后没有生成会话`,
    30_000,
  );
  return (await getV4PaneSnapshot()).sessionId!;
}

async function mockMicrophonePermission(status: "granted" | "denied") {
  const mock = await browser.electron.mock("systemPreferences", "getMediaAccessStatus");
  await mock.mockReturnValue(status);
}

async function startRecording() {
  await (await byId(TID_V4_COMPOSER_VOICE_INPUT)).click();
  await waitForVoiceState("recording", "点击麦克风后没有进入录音状态");
}

/** 语音输入快捷键默认值：平台主修饰键 + Shift + D。browser.keys 走 CDP 真实输入管线。 */
async function pressVoiceShortcut() {
  const isMac = await browser.execute(() => /Mac|iPhone|iPad/.test(navigator.userAgent));
  await browser.keys([isMac ? "Command" : "Control", "Shift", "d"]);
}

async function isFocusInComposerInput(): Promise<boolean> {
  return browser.execute((id) => {
    const root = document.querySelector(`[data-testid="${id}"]`);
    return Boolean(root && document.activeElement && root.contains(document.activeElement));
  }, TID_V4_COMPOSER_INPUT);
}

/** 打开设置 → 基础设置 → 自定义分区，等语音输入卡片出现。 */
async function openVoiceInputSettingsCard() {
  await clickTestIdByDom(TID_TASK_SETTINGS_BUTTON, {
    timeout: 15_000,
    timeoutMsg: "没有找到设置入口按钮",
  });
  await byId(TID_SETTINGS_PAGE).waitForDisplayed({ timeout: 15_000 });
  await clickTestIdByDom(testId(TID_SETTINGS_SECTION_NAV, "custom"), {
    timeout: 15_000,
    timeoutMsg: "设置页没有出现自定义分区入口",
  });
  await byId(TID_SETTINGS_VOICE_INPUT_ENABLED).waitForDisplayed({
    timeout: 15_000,
    timeoutMsg: "自定义分区没有出现语音输入卡片",
  });
}

/** 等待设置落盘并与预期 voiceInput 配置一致。 */
async function waitForStoredVoiceInput(
  predicate: (
    asr: {
      baseUrl: string;
      apiKeyCredentialKey: string;
      model: string;
      protocol?: string;
      maxDurationSec?: number;
    },
    enabled: boolean,
  ) => boolean,
  timeoutMsg: string,
) {
  await browser.waitUntil(
    async () => {
      const settings = await readSettings();
      const asr = settings.voiceInput?.asr;
      if (!asr) return false;
      return predicate(
        {
          baseUrl: String(asr.baseUrl ?? ""),
          apiKeyCredentialKey: String(asr.apiKeyCredentialKey ?? ""),
          model: String(asr.model ?? ""),
          protocol: typeof asr.protocol === "string" ? asr.protocol : undefined,
          maxDurationSec: asr.maxDurationSec,
        },
        settings.voiceInput?.enabled === true,
      );
    },
    {
      timeout: 15_000,
      timeoutMsg: `${timeoutMsg}; latest=${JSON.stringify(await readSettings())}`,
    },
  );
}

describe("Composer 语音输入（自配转写：OpenAI 兼容 / Chat Completions）", () => {
  let originalSettings: Awaited<ReturnType<typeof readSettings>>;

  before(async () => {
    // 与上游语音输入 spec 相同的轻准备：等默认工作区就绪并固定 zh-CN。
    // 语音链路只依赖 Composer 与 voiceInputService；发送类用例（VI-07/08/22）各自
    // 先调用 ensureUpstreamProviderForE2E 选择回放 provider 的模型。
    originalSettings = await readSettings();
    await waitForDefaultWorkspaceReady(30_000);
    await seedSettings({ locale: "zh-CN", localePreference: "zh-CN" });
    await browser.refresh();
    await waitForDefaultWorkspaceReady(30_000);
    await byId(TID_V4_COMPOSER_INPUT).waitForDisplayed({
      timeout: 30_000,
      timeoutMsg: "默认工作区草稿没有出现 Composer 输入框",
    });
  });

  /** 发送类用例前置：回放 provider 已由 beforeSession 播种，这里完成工具栏模型选择。
   * 不走 ensureUpstreamProviderForE2E：它开头的 waitForDefaultWorkspaceReady 只在启动态
   * 的 ZCodeProject 徽标下成立，会话切换后 header 徽标是会话/草稿虚拟路径，永远 pending。 */
  async function prepareUpstreamModelForSend() {
    await selectUpstreamModel();
    await selectUpstreamThoughtLevel();
  }

  /** 用例中段改播种设置：完整重启 Electron（plain refresh 会破坏 prelaunched 桥），等 Composer 回来。 */
  async function restartElectronWithSettings(patch: Parameters<typeof seedSettings>[0]) {
    await reloadElectronSessionSafely(browser, {
      afterElectronProcessExit: async () => {
        await seedSettings(patch);
      },
    });
    await byId(TID_V4_COMPOSER_INPUT).waitForDisplayed({
      timeout: 60_000,
      timeoutMsg: "重启后 Composer 输入框没有出现",
    });
  }

  beforeEach(async () => {
    await resetMock({ kind: "ok", text: FINAL_TEXT });
    await mockMicrophonePermission("granted");
    await byId(TID_V4_COMPOSER_VOICE_INPUT).waitForDisplayed({
      timeout: 15_000,
      timeoutMsg: "配置完整时输入框没有显示语音输入按钮",
    });
    await resetEditor();
  });

  afterEach(async () => {
    await browser.keys("Escape");
    await browser.electron.restoreAllMocks();
  });

  after(async () => {
    await seedSettings(originalSettings);
  });

  it("VI-01: 点击录音再点击停止，四态走完，文本写入光标处，mock 收到一次合法转写请求", async () => {
    // hold 扣住响应让 finishing 停留可观察；ok 场景下 finishing 只有几十毫秒，轮询必漏。
    await resetMock({ kind: "hold", text: FINAL_TEXT });
    expect(await voiceState()).toBe("idle");
    await startRecording();
    // 录音中显示音量点阵；点阵随假设备信号的静音段起伏，不强制要求出现有音量的点。
    await byId(TID_V4_COMPOSER_VOICE_WAVEFORM).waitForDisplayed({
      timeout: 5_000,
      timeoutMsg: "录音中没有显示音量点阵",
    });
    // 采集超过 300ms 才不会被判为说话时间太短。
    await browser.pause(1_000);
    await (await byId(TID_V4_COMPOSER_VOICE_INPUT)).click();
    await waitForVoiceState("finishing", "点击停止后没有进入识别中");

    // 上传已到达 mock：恰好一次请求，带 model、Bearer 头和合法的 16kHz 单声道 PCM16 WAV。
    const held = await mockState();
    expect(held.requests).toHaveLength(1);
    const request = held.requests[0]!;
    expect(request.model).toBe(VOICE_INPUT_E2E_MODEL);
    expect(request.authorization).toBe("Bearer e2e-asr-key");
    expect(request.filename).toBe("speech.wav");
    expect(request.wavValid).toBe(true);
    // 录音约 1 秒；假设备持续输出，不应出现 0 时长或超长音频。
    expect(request.durationMs).toBeGreaterThan(700);
    expect(request.durationMs).toBeLessThan(15_000);

    await releaseHeldTranscriptions();
    await waitForVoiceState("idle", "识别完成后没有回到空闲");
    // 最终文本写入开始录音的光标位置（前缀之后），且不自动发送。
    await waitForEditorText(`${PREFIX}${FINAL_TEXT}`, "最终文本没有写入光标处");
    expect(await byId(TID_V4_COMPOSER_VOICE_WAVEFORM).isExisting()).toBe(false);
    expect((await mockState()).requests).toHaveLength(1);
  });

  it("VI-02: 录音中按 Escape 取消，不发请求、不写文本、回到空闲", async () => {
    await startRecording();
    await browser.keys("Escape");
    await waitForVoiceState("idle", "Escape 后没有回到空闲");
    expect(await editorText()).toBe(PREFIX);
    expect((await mockState()).requests).toHaveLength(0);
  });

  it("VI-04: mock 返回空文本时提示没有识别到内容", async () => {
    await resetMock({ kind: "empty" });
    await startRecording();
    // 采集超过 300ms 才不会被判为说话时间太短。
    await browser.pause(1_000);
    await (await byId(TID_V4_COMPOSER_VOICE_INPUT)).click();
    await waitForVoiceState("idle", "空结果后没有回到空闲");
    await waitForToastContaining("没有识别到内容", "空结果后没有提示");
    expect(await editorText()).toBe(PREFIX);
    expect((await mockState()).requests).toHaveLength(1);
  });

  it("VI-05: 系统拒绝麦克风权限时显示引导浮层，不发起转写请求", async function () {
    if (process.platform === "linux") this.skip();
    await browser.electron.restoreAllMocks();
    await mockMicrophonePermission("denied");
    await (await byId(TID_V4_COMPOSER_VOICE_INPUT)).click();
    await byId(TID_V4_COMPOSER_VOICE_PERMISSION_GUIDE).waitForDisplayed({
      timeout: 5_000,
      timeoutMsg: "权限被拒后没有显示引导浮层",
    });
    // 系统权限被拒时不发出转写请求，改走引导浮层而不是失败 toast。
    // 不断言 toast 宿主为空：上一用例的提示可能仍在展示窗口内。
    expect((await mockState()).requests).toHaveLength(0);
  });

  it("VI-06: 录音中打字结束录音，最终文本写入开始录音位置且用户输入保留", async () => {
    await startRecording();
    // 采集超过 300ms 才不会被判为说话时间太短。
    await browser.pause(1_000);
    await browser.keys("abc");
    await waitForVoiceState("idle", "用户输入后语音输入没有结束");
    // 走 finish 而不是 cancel：最终文本替换语音文字（此前还没有文字），用户输入保留在其后。
    expect((await mockState()).requests).toHaveLength(1);
    await waitForEditorText(
      `${PREFIX}${FINAL_TEXT}abc`,
      "最终文本没有插在录音开始处或用户输入丢失",
    );
  });

  it("VI-07: 录音中点击发送时先等识别完成，发出的消息包含最终文本", async function () {
    this.timeout(240_000);
    await prepareUpstreamModelForSend();
    await startRecording();
    // 采集超过 300ms 才不会被判为说话时间太短。
    await browser.pause(1_000);
    await (await byId(TID_V4_COMPOSER_SEND)).click();
    let sent: string[] = [];
    await browser.waitUntil(
      async () => {
        sent = await sentUserMessages();
        return sent.some((text) => text.includes(`${PREFIX}${FINAL_TEXT}`));
      },
      {
        timeout: 20_000,
        timeoutMsg: `发送的消息不是语音识别的最终文本; sent=${JSON.stringify(sent)}`,
      },
    );
    expect((await mockState()).requests).toHaveLength(1);
  });

  it("VI-08: 识别中切换会话，结果不写入新会话草稿，原会话也没有发出消息", async function () {
    this.timeout(240_000);
    await prepareUpstreamModelForSend();
    const sessionA = await createSession("VI08-A");
    const sessionB = await createSession("VI08-B");
    // B 有独立草稿：切回 B 时会恢复它。
    await setV4ComposerText("B草稿");
    await selectV4TaskById(sessionA);
    const userMessagesA = await sentUserMessages();

    await resetMock({ kind: "hold", text: "切换后不应出现" });
    await resetEditor();
    await startRecording();
    // 采集超过 300ms 才不会被判为说话时间太短。
    await browser.pause(1_000);
    await (await byId(TID_V4_COMPOSER_SEND)).click();
    // 上传已被 mock 扣住：发送正在等待识别结果。
    await browser.waitUntil(async () => (await mockState()).requests.length === 1, {
      timeout: 5_000,
      timeoutMsg: "点击发送后没有发出转写请求",
    });

    await selectV4TaskById(sessionB);
    await releaseHeldTranscriptions();
    await browser.pause(1_500);
    // B：草稿仍在，没有收到 A 的语音文本，也没有被发送清空。
    expect(await editorText()).toBe("B草稿");
    expect(await sentUserMessages()).toEqual(
      expect.not.arrayContaining([
        expect.stringContaining(FINAL_TEXT),
        expect.stringContaining("B草稿"),
      ]),
    );

    await selectV4TaskById(sessionA);
    // A：切走后提交被中止，没有新消息；草稿保留开始录音时输入的前缀。
    await browser.waitUntil(async () => (await sentUserMessages()).length > 0, {
      timeout: 20_000,
      timeoutMsg: "切回 A 后时间线没有加载",
    });
    expect(await sentUserMessages()).toEqual(userMessagesA);
    expect(await editorText()).toBe(PREFIX);
  });

  it("VI-18: 焦点在输入框外时按快捷键，焦点移入输入框并开始录音，再按一次结束", async () => {
    // 焦点离开输入框：事件目标是 body，不在任何对话区域内，由主区焦点 pane 的 Composer 处理。
    await browser.execute(() => (document.activeElement as HTMLElement | null)?.blur());
    expect(await isFocusInComposerInput()).toBe(false);

    await pressVoiceShortcut();
    // WebDriver 偶发丢键：状态未变时补按一次（第一次按键若生效会进入 recording，重按只发生在 idle）。
    await browser
      .waitUntil(async () => (await voiceState()) === "recording", {
        timeout: 3_000,
        interval: 100,
        timeoutMsg: "按快捷键后没有进入录音状态",
      })
      .catch(async () => {
        await pressVoiceShortcut();
        await waitForVoiceState("recording", "按快捷键后没有进入录音状态");
      });
    // 快捷键先聚焦再 toggle；Lexical 的 focus 在后续帧生效，轮询等待而不是瞬时断言。
    await browser.waitUntil(isFocusInComposerInput, {
      timeout: 5_000,
      interval: 100,
      timeoutMsg: "按快捷键后焦点没有移入 Composer 输入框",
    });
    // 采集超过 300ms 才不会被判为说话时间太短。
    await browser.pause(1_000);
    await pressVoiceShortcut();
    await waitForVoiceState("idle", "再按快捷键后识别没有结束");
    await waitForEditorText(`${PREFIX}${FINAL_TEXT}`, "快捷键结束后最终文本没有写入光标处");
    expect((await mockState()).requests).toHaveLength(1);
  });

  it("VI-21: 识别中按快捷键不响应，状态停在识别中", async () => {
    await resetMock({ kind: "hold", text: FINAL_TEXT });
    await startRecording();
    // 采集超过 300ms 才不会被判为说话时间太短。
    await browser.pause(1_000);
    await (await byId(TID_V4_COMPOSER_VOICE_INPUT)).click();
    await waitForVoiceState("finishing", "点击停止后没有进入识别中");

    await pressVoiceShortcut();
    await browser.pause(500);
    // 识别中快捷键与按钮一致完全不响应：状态不变，也没有第二次请求。
    expect(await voiceState()).toBe("finishing");
    expect((await mockState()).requests).toHaveLength(1);

    await releaseHeldTranscriptions();
    await waitForVoiceState("idle", "放行结果后没有回到空闲");
    await waitForEditorText(`${PREFIX}${FINAL_TEXT}`, "最终文本没有替换语音文字");
  });

  // 发送、审批卡片与拒绝后的回合收尾串行等待，慢机上可能接近默认 120 秒预算。
  it("VI-22: 录音中出现审批卡片时取消录音，卡片显示期间快捷键不开始录音，草稿保留", async function () {
    this.timeout(240_000);
    await prepareUpstreamModelForSend();
    // fixture（fixtures/upstream/ui-shell/composer-voice-input-custom-asr.json）延迟 8 秒返回需要
    // 审批的 Bash 调用，guarded 模式下递归删除必定弹出审批卡片；录音在这 8 秒内开始。
    await startNewV4Draft();
    await switchV4Mode("guarded");
    await sendV4Prompt("E2E_VOICE_BLOCKED Execute the fixture command once.");
    // 草稿转正会换 sessionId，而切换会话本身就会取消录音；先等转正完成、按钮可用，
    // 确保下面观察到的取消来自审批卡片。
    await waitForV4Pane(
      (snapshot) => Boolean(snapshot.sessionId) && snapshot.sessionId !== "draft",
      "VI-22 发送后没有生成会话",
      30_000,
    );
    await browser.waitUntil(
      async () =>
        (await (await byId(TID_V4_COMPOSER_VOICE_INPUT)).getAttribute("disabled")) === null,
      { timeout: 10_000, timeoutMsg: "会话连接后麦克风按钮没有变为可用" },
    );
    await startRecording();

    // 审批卡片替换并隐藏 Composer：录音取消（没有上传请求），按钮禁用。
    await waitForV4PermissionDialogInComposerDock();
    try {
      await waitForVoiceState("idle", "审批卡片出现后录音没有取消");
      expect(
        await (await byId(TID_V4_COMPOSER_VOICE_INPUT)).getAttribute("disabled"),
      ).not.toBeNull();
      expect((await mockState()).requests).toHaveLength(0);

      // 卡片显示期间按快捷键：不开始录音，也不发出请求。
      await pressVoiceShortcut();
      await browser.pause(1_000);
      expect(await voiceState()).toBe("idle");
      expect((await mockState()).requests).toHaveLength(0);
    } finally {
      // 断言失败时也要结束审批，否则卡片一直隐藏 Composer，后续用例找不到麦克风按钮。
      if (await hasV4PermissionDialog()) {
        await denyV4PermissionWithFeedback("VI-22: do not execute.");
      }
    }

    // 拒绝后回合结束，Composer 恢复显示；录音在写入任何文字前就被取消，新草稿保持为空。
    await waitForV4TimelineContaining("E2E_VOICE_BLOCKED_DONE");
    await byId(TID_V4_COMPOSER_INPUT).waitForDisplayed({
      timeout: 10_000,
      timeoutMsg: "拒绝审批后 Composer 没有恢复显示",
    });
    expect(await editorText()).toBe("");
  });

  // 配置可见性用刻度：开关状态与完整配置走真实设置卡片；「开启但残缺」无法经表单保存
  // （保存校验拦截），只能重启 Electron 前改播种的 setting.json（plain refresh 会破坏
  // prelaunched 桥，重启后由设置文件重读）。
  it("VI-C1: 开关关闭或配置残缺时隐藏话筒，配置完整后话筒出现", async function () {
    this.timeout(300_000);
    // 开关关闭（配置保留）：走真实卡片开关。
    await openVoiceInputSettingsCard();
    await (await byId(TID_SETTINGS_VOICE_INPUT_ENABLED)).click();
    await waitForStoredVoiceInput((_asr, enabled) => enabled === false, "开关没有写回关闭");
    await clickTestIdByDom(TID_SETTINGS_BACK_BUTTON, {
      timeout: 15_000,
      timeoutMsg: "设置页没有返回按钮",
    });
    expect(await byId(TID_V4_COMPOSER_VOICE_INPUT).isExisting()).toBe(false);

    // 开关开启但模型缺失：话筒隐藏，卡片显示补齐提示。
    await restartElectronWithSettings({
      voiceInput: {
        enabled: true,
        asr: {
          baseUrl: mockOrigin(),
          apiKeyCredentialKey: VOICE_INPUT_E2E_CREDENTIAL_KEY,
          model: "",
          protocol: "openai-transcriptions",
          maxDurationSec: 30,
        },
      },
    });
    expect(await byId(TID_V4_COMPOSER_VOICE_INPUT).isExisting()).toBe(false);
    await openVoiceInputSettingsCard();
    await byId(TID_SETTINGS_VOICE_INPUT_HINT).waitForDisplayed({
      timeout: 10_000,
      timeoutMsg: "开启但配置不完整时没有显示补齐提示",
    });

    // 在真实卡片里补齐配置并保存：保存先写凭据、再写设置，成功后话筒出现。
    await setInputValueByTestIdDom(TID_SETTINGS_VOICE_INPUT_BASE_URL, mockOrigin(), {
      timeout: 15_000,
      timeoutMsg: "接口地址输入框没有出现",
    });
    await setInputValueByTestIdDom(TID_SETTINGS_VOICE_INPUT_API_KEY, "e2e-asr-key", {
      timeout: 15_000,
      timeoutMsg: "API Key 输入框没有出现",
    });
    await setInputValueByTestIdDom(TID_SETTINGS_VOICE_INPUT_MODEL, VOICE_INPUT_E2E_MODEL, {
      timeout: 15_000,
      timeoutMsg: "模型输入框没有出现",
    });
    await clickTestIdByDom(TID_SETTINGS_VOICE_INPUT_SAVE, {
      timeout: 15_000,
      timeoutMsg: "保存按钮没有出现或不可点击",
    });
    // settings 只在凭据写入成功后才更新：读到完整配置即证明保存链路（含凭据）成功。
    await waitForStoredVoiceInput(
      (asr, enabled) =>
        enabled &&
        asr.baseUrl === mockOrigin() &&
        asr.apiKeyCredentialKey === VOICE_INPUT_E2E_CREDENTIAL_KEY &&
        asr.model === VOICE_INPUT_E2E_MODEL,
      "完整配置没有经保存写回 setting.json",
    );
    await clickTestIdByDom(TID_SETTINGS_BACK_BUTTON, {
      timeout: 15_000,
      timeoutMsg: "设置页没有返回按钮",
    });
    await byId(TID_V4_COMPOSER_VOICE_INPUT).waitForDisplayed({
      timeout: 15_000,
      timeoutMsg: "配置完整后输入框没有显示语音输入按钮",
    });
  });

  /** 错误映射用例：点击开始录音，录音约 1 秒后再点击停止，错误在止停后的上传阶段出现。 */
  async function recordAndStopForError(toastText: string, timeoutMsg: string) {
    await (await byId(TID_V4_COMPOSER_VOICE_INPUT)).click();
    await waitForVoiceState("recording", "点击麦克风后没有进入录音状态");
    // 采集超过 300ms 才不会被判为说话时间太短。
    await browser.pause(1_000);
    await (await byId(TID_V4_COMPOSER_VOICE_INPUT)).click();
    await waitForVoiceState("idle", "错误提示后没有回到空闲");
    await waitForToastContaining(toastText, timeoutMsg);
  }

  it("VI-C2: mock 返回 401 时提示鉴权失败并回到空闲", async () => {
    await resetMock({ kind: "unauthorized" });
    await recordAndStopForError("语音识别鉴权失败", "401 后没有提示鉴权失败");
    expect((await mockState()).requests).toHaveLength(1);
  });

  it("VI-C3: mock 返回 500 与连接被断开时提示对应文案并回到空闲", async () => {
    await resetMock({ kind: "unavailable" });
    await recordAndStopForError("语音识别服务暂不可用", "500 后没有提示服务不可用");

    await resetMock({ kind: "drop" });
    // reset 清空请求日志：断言的是本次 drop 录音的那一次请求。
    await recordAndStopForError("无法连接语音识别服务", "连接被断开后没有提示网络问题");
    expect((await mockState()).requests).toHaveLength(1);
  });

  it("VI-C4: 最长录音 5 秒到时自动结束并转写，上传音频不超过上限", async function () {
    this.timeout(300_000);
    // 最长录音是启动时读的配置：重启 Electron 前改播种，渲染进程定时器与 Host 字节上限都按 5 秒生效。
    await restartElectronWithSettings({
      voiceInput: {
        enabled: true,
        asr: {
          baseUrl: mockOrigin(),
          apiKeyCredentialKey: VOICE_INPUT_E2E_CREDENTIAL_KEY,
          model: VOICE_INPUT_E2E_MODEL,
          protocol: "openai-transcriptions",
          maxDurationSec: 5,
        },
      },
    });
    await byId(TID_V4_COMPOSER_VOICE_INPUT).waitForDisplayed({
      timeout: 15_000,
      timeoutMsg: "重启后没有显示语音输入按钮",
    });
    await resetEditor();

    await startRecording();
    // 不点击：等待到时自动结束并转写。
    await waitForVoiceState("idle", "到达最长录音后没有自动结束");
    await waitForEditorText(`${PREFIX}${FINAL_TEXT}`, "自动结束后最终文本没有写入光标处");
    const state = await mockState();
    expect(state.requests).toHaveLength(1);
    expect(state.requests[0]!.wavValid).toBe(true);
    // Host 按上限丢弃超限音频：5 秒上限对应 160000 字节（5000ms），加上尾块与调度误差仍在 5 秒附近。
    expect(state.requests[0]!.durationMs).toBeGreaterThanOrEqual(3500);
    expect(state.requests[0]!.durationMs).toBeLessThanOrEqual(5600);
  });

  it("VI-23: chat-completions 协议上传 JSON input_audio，完整端点地址归一后仍请求 chat 接口", async function () {
    this.timeout(300_000);
    // 接口地址填含 /chat/completions 的完整端点：Host 剥已知后缀后重拼，验证归一规则；
    // 请求体是 JSON + input_audio data URL，mock 校验 Base64 解出的 44 字节 WAV 头。
    await restartElectronWithSettings({
      voiceInput: {
        enabled: true,
        asr: {
          baseUrl: `${mockOrigin()}/chat/completions`,
          apiKeyCredentialKey: VOICE_INPUT_E2E_CREDENTIAL_KEY,
          model: VOICE_INPUT_E2E_MODEL,
          protocol: "chat-completions",
          maxDurationSec: 30,
        },
      },
    });
    await byId(TID_V4_COMPOSER_VOICE_INPUT).waitForDisplayed({
      timeout: 15_000,
      timeoutMsg: "重启后没有显示语音输入按钮",
    });
    await resetEditor();
    await startRecording();
    await browser.pause(1_000);
    await (await byId(TID_V4_COMPOSER_VOICE_INPUT)).click();
    await waitForVoiceState("idle", "chat 协议识别完成后没有回到空闲");
    await waitForEditorText(`${PREFIX}${FINAL_TEXT}`, "chat 协议最终文本没有写入光标处");

    const state = await mockState();
    expect(state.requests).toHaveLength(1);
    const request = state.requests[0]!;
    expect(request.model).toBe(VOICE_INPUT_E2E_MODEL);
    expect(request.authorization).toBe("Bearer e2e-asr-key");
    // chat 协议没有文件名字段；音频经 Base64 data URL 传入，WAV 头校验在 mock 侧完成。
    expect(request.filename).toBe(null);
    expect(request.wavValid).toBe(true);
    expect(request.durationMs).toBeGreaterThan(700);
    expect(request.durationMs).toBeLessThan(15_000);
  });

  it("VI-24: 设置卡片切换上传协议并保存，protocol 落盘 setting.json", async function () {
    this.timeout(300_000);
    // 前序用例把协议留在了 chat-completions；重启回 openai-transcriptions 保证本用例从确定状态开始。
    await restartElectronWithSettings({
      voiceInput: {
        enabled: true,
        asr: {
          baseUrl: mockOrigin(),
          apiKeyCredentialKey: VOICE_INPUT_E2E_CREDENTIAL_KEY,
          model: VOICE_INPUT_E2E_MODEL,
          protocol: "openai-transcriptions",
          maxDurationSec: 30,
        },
      },
    });
    await openVoiceInputSettingsCard();
    await clickTestIdByWebDriver(TID_SETTINGS_VOICE_INPUT_PROTOCOL, {
      timeout: 15_000,
      timeoutMsg: "协议下拉触发器没有出现",
    });
    await clickTestIdByDom(testId(TID_SETTINGS_VOICE_INPUT_PROTOCOL_ITEM, "chat-completions"), {
      timeout: 15_000,
      timeoutMsg: "协议下拉没有 chat-completions 项",
    });
    await clickTestIdByDom(TID_SETTINGS_VOICE_INPUT_SAVE, {
      timeout: 15_000,
      timeoutMsg: "保存按钮没有出现或不可点击",
    });
    await waitForStoredVoiceInput(
      (asr) => asr.protocol === "chat-completions",
      "协议没有经保存写回 setting.json",
    );
    // 返回工作区：后续用例的 beforeEach 在 Composer 上找话筒按钮，停留在设置页会找不到。
    await clickTestIdByDom(TID_SETTINGS_BACK_BUTTON, {
      timeout: 15_000,
      timeoutMsg: "设置页没有返回按钮",
    });
    await byId(TID_V4_COMPOSER_VOICE_INPUT).waitForDisplayed({
      timeout: 15_000,
      timeoutMsg: "返回工作区后没有显示语音输入按钮",
    });
  });

  it("VI-25: chat-completions 协议下 mock 返回 401，提示鉴权失败并回到空闲", async function () {
    this.timeout(300_000);
    // 错误映射两种协议共用：chat 协议换 401 场景，走同一 unauthorized 提示。
    await restartElectronWithSettings({
      voiceInput: {
        enabled: true,
        asr: {
          baseUrl: mockOrigin(),
          apiKeyCredentialKey: VOICE_INPUT_E2E_CREDENTIAL_KEY,
          model: VOICE_INPUT_E2E_MODEL,
          protocol: "chat-completions",
          maxDurationSec: 30,
        },
      },
    });
    await byId(TID_V4_COMPOSER_VOICE_INPUT).waitForDisplayed({
      timeout: 15_000,
      timeoutMsg: "重启后没有显示语音输入按钮",
    });
    await resetEditor();
    await resetMock({ kind: "unauthorized" });
    await recordAndStopForError("语音识别鉴权失败", "chat 协议 401 后没有提示鉴权失败");
    expect((await mockState()).requests).toHaveLength(1);
  });
});
