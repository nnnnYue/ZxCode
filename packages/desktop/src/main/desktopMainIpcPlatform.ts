/* eslint-disable max-lines -- 桌面平台 IPC 集中装配，拆散会让权限边界更难审计；行数随平台能力增长。 */
import { app, BrowserWindow, dialog, ipcMain, nativeTheme } from "electron";
import { isAbsolute } from "node:path";
import { readZCodeStdioTapDevState } from "@zcode/services/node";
import {
  DesktopCommandIds,
  appSettingsPatchSchema,
  formatZodError,
  localeSchema,
  nonEmptyStringSchema,
  PlatformChannels,
  updateDataBaseDirPathSchema,
  rendererLogPayloadSchema,
  stringArraySchema,
  webRemoteControlTaskTargetsSchema,
  webRemoteControlWorkspaceTargetsSchema,
  type DesktopCommandId,
  type ApplicationIconRequest,
  type Locale,
  type LoadCliMcpFromUserDirectoryRequest,
  type MigrateLegacyCommonMcpRequest,
  type OpenInEditorOptions,
  type SaveCliMcpToUserDirectoryRequest,
  type CreateTempTextAttachmentRequest,
  type MaterializeWorkflowArtifactFileRequest,
  type WebRemoteControlTaskTarget,
  type WebRemoteControlWorkspaceTarget,
  type WindowControlsOverlayReadyPayload,
  type FileApplicationTarget,
} from "@zcode/shared";
import { z } from "zod";

const windowWorkspaceSyncPayloadSchema = z
  .object({
    workspacePath: nonEmptyStringSchema,
    workspaceIdentity: nonEmptyStringSchema.optional(),
    workspaceKey: nonEmptyStringSchema,
  })
  .strict();

const mobileRelayGrantRequestSchema = z
  .object({
    workspacePath: nonEmptyStringSchema,
    workspaceIdentity: nonEmptyStringSchema.optional(),
    remoteSessionId: nonEmptyStringSchema.optional(),
  })
  .strict();
import { getAppIconDataUrl, getInstalledEditors } from "./editors.js";
import {
  createFileApplicationService,
  type ConfirmExecutableFileOpen,
} from "@desktop/main/file-open-apps/index.js";
import { addCustomEditor, listCustomEditors, removeCustomEditor } from "./customEditors.js";
import { getApplicationIcon } from "./applicationIcons.js";
import { exportLogs } from "./exportLogs.js";
import { openInEditor } from "./openInEditor.js";
import {
  openResourceManager,
  getResourceUsageSnapshot,
  setResourceUsageSamplingActive,
} from "./resourceManagerWindow.js";
import { registerResourceManagerStorageIpc } from "./resourceManagerStorage.js";
import { registerResourceManagerNetworkIpc } from "./resourceManagerNetwork.js";
import { applyWindowsTitleBarTheme, getWindowOverlayTheme } from "./desktopWindowChrome.js";
import { syncWindowControlsOverlayForZoomLevel } from "./desktopWindowButtonPosition.js";
import { resolveDesktopZoomLevelFromFactor } from "./desktopZoom.js";
import { resolveDesktopWindowChromeState } from "./desktopWindowChromeState.js";
import { isWindowTransforming } from "./desktopWindowTransform.js";
import { handleWindowUnreadCountSync } from "./desktopWindowLifecycle.js";
import { captureWindowScreenshot, openPathInFileManager } from "./desktopMainIpcHelpers.js";
import { registerCuaPermissionIpcHandlers } from "./desktopCuaPermissionIpc.js";
import {
  registerDesktopBrowserIpcHandlers,
  type AttachBrowserGuest,
  type ReportBrowserScreenshotSurfaceReady,
  type UpdateBrowserGuestViewport,
  type BrowserViewResidencyIpcHandlers,
} from "./desktopBrowserViewIpc.js";
import {
  loadCliMcpFromUserDirectory,
  migrateLegacyCommonMcp,
  saveCliMcpToUserDirectory,
} from "./mcpUserDirectory/index.js";
import { createTempTextAttachment } from "./tempTextAttachment.js";
import { materializeWorkflowArtifactFile } from "./workflowArtifactFile.js";
import { registerDesktopSaveFileIpcHandler } from "./desktopSaveFile.js";
import { registerDesktopPrintToPdfIpcHandler } from "./desktopPrintToPdf.js";
// fork：microphone-access（voice-input 域）与 desktopCommandIpc 抽离重构（文件未随 fork 引入，
// ExecuteDesktopCommand 保持本文件内联 handler）不采纳；CaptureBrowserGuestPage（design 桥）采纳。
import { registerDesktopCaptureBrowserGuestPageIpcHandler } from "./desktopCaptureBrowserGuestPage.js";
import { registerCuaPipActiveSessionIpc } from "./desktopCuaPipIpc.js";

export function registerPlatformIpcHandlers(options: {
  logger: {
    info: (...args: unknown[]) => void;
    warn: (...args: unknown[]) => void;
  };
  applyApplicationLocale: (locale: Locale) => Promise<void>;
  updateDataBaseDir: (win: BrowserWindow, dataBaseDir: string | undefined) => Promise<void>;
  /** 系统关联应用打开可执行类文件前的用户确认（见 file-open-apps/executableOpenGuard）。 */
  confirmExecutableFileOpen: ConfirmExecutableFileOpen;
  /** 保存 Agent 回复语言并推送给各窗口 Host；写盘失败时抛出。 */
  applyReplyLanguage: (language: string) => Promise<void>;
  resolveSystemLocale: () => Locale;
  focusWorkspaceInExistingWindow: (
    path: string,
    extra?: { skipWindowId?: number },
  ) => { activated: boolean; winId?: number };
  windowWorkspaceMap: Map<number, Set<string>>;
  windowUnreadCountMap: Map<number, number>;
  currentApplicationLocale: () => Locale;
  executeDesktopCommand: (
    command: DesktopCommandId,
    senderWindow?: BrowserWindow | null,
  ) => Promise<unknown>;
  syncActiveTaskSession: (windowId: number, sessionId: string | null) => void;
  syncTaskRealtimeWorkspaceKeys: (windowId: number, workspaceKeys: Iterable<string>) => void;
  restorePreviouslyEnabledWebRemoteControl: (
    windowId: number,
    contexts: Array<{ workspacePath: string }>,
  ) => void;
  syncWebRemoteControlWorkspaces: (
    windowId: number,
    workspaces: WebRemoteControlWorkspaceTarget[],
  ) => void;
  syncWebRemoteControlTasks: (windowId: number, tasks: WebRemoteControlTaskTarget[]) => void;
  getDesktopSessionActivity: () => {
    runningAgentSessionCount: number;
  };
  // fork 曾把参数放宽为 unknown，导致 index.ts 传入 (patch: Partial<AppSettings>) => void 时
  // 因逆变不兼容报 TS2322；恢复上游（与 merge-base 一致）的 schema 派生类型。
  syncAppSettings: (patch: ReturnType<typeof appSettingsPatchSchema.parse>) => void;
  /** renderer 上报当前窗口 active workspace 三元组（手机远控 presence 数据源）。 */
  syncWindowWorkspace?: (
    windowId: number,
    payload: { workspacePath: string; workspaceIdentity?: string; workspaceKey: string },
  ) => void;
  /** 自部署手机远控 relay 状态查询（设置页与授权入口共用）；supported 由 handler 统一补齐。 */
  getMobileRelayStatus?: () => {
    enabled: boolean;
    connected: boolean;
    serverUrl?: string;
    lastError?: string;
  };
  /** 请求 relay 签发一次性手机远控授权链接。 */
  requestMobileRelayGrant?: (payload: {
    workspacePath: string;
    workspaceIdentity?: string;
    remoteSessionId?: string;
  }) => Promise<{ success: boolean; url?: string; expiresAt?: number; error?: string }>;
  /** 关闭驻留托盘能力查询（spec：docs/desktop/linux-close-to-tray.md）；传入 monitor 的 refresh */
  refreshCloseToTrayCapability: () => Promise<import("@zcode/shared").DesktopCloseToTrayCapability>;
  /** 快捷键设置页录制态开关：true 时 main 重建菜单摘除可配置 accelerator（见 shortcut-settings-spec §7） */
  setShortcutRecordingActive?: (active: boolean, ownerWebContentsId?: number | null) => void;
  /** 桌面端设备标识符（基于 userData 路径的 SHA-256） */
  deviceMid: string;
  /** CDP-on-guest pivot：renderer `<webview>` 上报 guest webContentsId → main attach。 */
  attachBrowserGuest?: AttachBrowserGuest;
  /** renderer 自由尺寸变化 → 当前窗口所属的受控 tab。 */
  updateBrowserGuestViewport?: UpdateBrowserGuestViewport;
  /** 可信 owner renderer 上报的后台截图表面 ready。 */
  reportBrowserScreenshotSurfaceReady?: ReportBrowserScreenshotSurfaceReady;
  /** Browser tab 关闭、挂起、恢复与跨重启 shell IPC。 */
  browserViewResidencyHandlers?: BrowserViewResidencyIpcHandlers;
}) {
  ipcMain.handle(PlatformChannels.UpdateDataBaseDir, (event, payload: unknown) => {
    const win = BrowserWindow.fromWebContents(event.sender);
    if (!win || win.webContents !== event.sender || event.senderFrame !== event.sender.mainFrame) {
      throw new Error("Data directory migration requires a desktop window");
    }
    const parsed = updateDataBaseDirPathSchema.safeParse(payload);
    if (!parsed.success || (parsed.data !== undefined && !isAbsolute(parsed.data))) {
      throw new Error("Invalid data directory");
    }
    return options.updateDataBaseDir(win, parsed.data);
  });

  ipcMain.handle(PlatformChannels.SelectDirectory, async () => {
    const result = await dialog.showOpenDialog({
      properties: ["openDirectory", "createDirectory"],
    });
    if (result.canceled || result.filePaths.length === 0) {
      return null;
    }
    return result.filePaths[0];
  });

  // 恢复原因：v3.17.2 合并时桌面 src 整体回退到 fork 版本，本 handler 被一并丢掉，
  // 只剩 shared 的 SelectDirectories 频道与 ProjectEditor 调用方，导致桌面本地项目
  // 的「选择文件夹」退化为应用内 DirectoryBrowser（需手动输入路径）。
  ipcMain.handle(PlatformChannels.SelectDirectories, async () => {
    const result = await dialog.showOpenDialog({
      properties: ["openDirectory", "createDirectory", "multiSelections"],
    });
    return result.canceled ? [] : result.filePaths;
  });

  ipcMain.handle(PlatformChannels.SelectFile, async () => {
    const result = await dialog.showOpenDialog({
      properties: ["openFile"],
    });
    if (result.canceled || result.filePaths.length === 0) {
      return null;
    }
    return result.filePaths[0];
  });

  ipcMain.handle(PlatformChannels.SelectFiles, async () => {
    const result = await dialog.showOpenDialog({
      properties: ["openFile", "multiSelections"],
    });
    if (result.canceled || result.filePaths.length === 0) {
      return [];
    }
    return result.filePaths;
  });

  registerDesktopSaveFileIpcHandler(options.logger);
  registerDesktopPrintToPdfIpcHandler(options.logger);
  // fork：registerDesktopMicrophoneIpcHandlers 随 microphone-access（voice-input 域）剔除，
  // 残留的调用行一并删除（目录本就不存在，调用会在启动时抛 ReferenceError）。
  registerDesktopCaptureBrowserGuestPageIpcHandler(options.logger);

  ipcMain.handle(
    PlatformChannels.CreateTempTextAttachment,
    async (_event, payload: CreateTempTextAttachmentRequest) => {
      return createTempTextAttachment(payload);
    },
  );

  ipcMain.handle(
    PlatformChannels.MaterializeWorkflowArtifactFile,
    async (_event, payload: MaterializeWorkflowArtifactFileRequest) => {
      return materializeWorkflowArtifactFile(payload);
    },
  );

  registerDesktopBrowserIpcHandlers(
    options.attachBrowserGuest,
    options.updateBrowserGuestViewport,
    options.logger,
    options.reportBrowserScreenshotSurfaceReady,
    options.browserViewResidencyHandlers,
  );

  ipcMain.handle(PlatformChannels.ActivateOrSetWorkspace, (event, path: string) => {
    const validatedPath = nonEmptyStringSchema.parse(path);
    const senderWin = BrowserWindow.fromWebContents(event.sender);
    const activated = options.focusWorkspaceInExistingWindow(validatedPath, {
      skipWindowId: senderWin?.id,
    });
    if (activated.activated) {
      return { activated: true };
    }

    if (senderWin) {
      let pathSet = options.windowWorkspaceMap.get(senderWin.id);
      if (!pathSet) {
        pathSet = new Set();
        options.windowWorkspaceMap.set(senderWin.id, pathSet);
        senderWin.on("closed", () => options.windowWorkspaceMap.delete(senderWin.id));
      }
      pathSet.add(validatedPath);
      options.syncTaskRealtimeWorkspaceKeys(senderWin.id, pathSet);
    }
    return { activated: false };
  });

  ipcMain.handle(PlatformChannels.GetResourceUsageSnapshot, (event) =>
    getResourceUsageSnapshot(event.sender.id),
  );
  // 设置页 Linux 置灰判断入口；monitor 带 stale 缓存，用户装完扩展重开设置页即可解除置灰。
  ipcMain.handle(PlatformChannels.GetCloseToTrayCapability, () =>
    options.refreshCloseToTrayCapability(),
  );
  ipcMain.on(PlatformChannels.SetResourceUsageSamplingActive, (event, active: unknown) => {
    if (typeof active === "boolean") setResourceUsageSamplingActive(event.sender.id, active);
  });
  registerResourceManagerStorageIpc();
  registerResourceManagerNetworkIpc();
  ipcMain.handle(PlatformChannels.GetZCodeStdioTapDevState, () => readZCodeStdioTapDevState());
  ipcMain.on(PlatformChannels.OpenResourceManager, () => {
    openResourceManager();
  });

  ipcMain.handle(
    PlatformChannels.LoadMcpFromUserDirectory,
    async (_event, payload?: LoadCliMcpFromUserDirectoryRequest) => {
      return loadCliMcpFromUserDirectory(payload);
    },
  );

  ipcMain.handle(
    PlatformChannels.SaveMcpToUserDirectory,
    async (_event, payload: SaveCliMcpToUserDirectoryRequest) => {
      try {
        await saveCliMcpToUserDirectory(payload);
        return { success: true };
      } catch (error) {
        const message = error instanceof Error ? error.message : String(error);
        options.logger.warn("[mcp-user-directory] save failed", message);
        return { success: false, error: message };
      }
    },
  );

  ipcMain.handle(
    PlatformChannels.MigrateLegacyCommonMcp,
    async (_event, payload?: MigrateLegacyCommonMcpRequest) => {
      return migrateLegacyCommonMcp(payload);
    },
  );

  ipcMain.handle(PlatformChannels.SetTitleBarTheme, (event, theme: string) => {
    const senderWindow = BrowserWindow.fromWebContents(event.sender);
    if (!senderWindow) {
      return;
    }

    if (theme !== "light" && theme !== "dark" && theme !== "system") {
      options.logger.warn("[title-bar-theme] invalid theme:", theme);
      return;
    }

    nativeTheme.themeSource = theme;
    applyWindowsTitleBarTheme(senderWindow, theme === "system" ? getWindowOverlayTheme() : theme);
  });

  ipcMain.handle(PlatformChannels.SetApplicationLocale, (_event, locale: unknown) => {
    const result = localeSchema.safeParse(locale);
    if (!result.success) {
      options.logger.warn("[application-locale] invalid locale:", formatZodError(result.error));
      return;
    }

    return options.applyApplicationLocale(result.data);
  });

  ipcMain.handle(PlatformChannels.SetReplyLanguage, (_event, language: unknown) => {
    // 空串表示清除；长度由 applyReplyLanguage 按 schema 校验。非法值要让设置页收到失败并恢复原值。
    if (typeof language !== "string") throw new Error("Invalid reply language");
    return options.applyReplyLanguage(language);
  });

  ipcMain.handle(PlatformChannels.GetSystemLocale, () => options.resolveSystemLocale());
  // macOS 系统语言为中文时 app.getLocale() 可能仍是 en-US，所以优先读系统首选语言列表。
  ipcMain.handle(
    PlatformChannels.GetSystemLanguageTag,
    () => app.getPreferredSystemLanguages?.()[0] ?? app.getLocale() ?? null,
  );

  ipcMain.on(PlatformChannels.SyncWindowTabs, (event, paths: string[]) => {
    const result = stringArraySchema.safeParse(paths);
    if (!result.success) {
      options.logger.warn("[sync-window-tabs] invalid payload:", formatZodError(result.error));
      return;
    }
    const win = BrowserWindow.fromWebContents(event.sender);
    if (win) {
      options.windowWorkspaceMap.set(win.id, new Set(result.data));
      options.syncTaskRealtimeWorkspaceKeys(win.id, result.data);
      options.restorePreviouslyEnabledWebRemoteControl(
        win.id,
        result.data.map((workspacePath) => ({ workspacePath })),
      );
    }
  });

  ipcMain.on(PlatformChannels.SyncWebRemoteControlWorkspaces, (event, payload: unknown) => {
    const result = webRemoteControlWorkspaceTargetsSchema.safeParse(payload);
    if (!result.success) {
      options.logger.warn(
        "[sync-web-remote-control-workspaces] invalid payload:",
        formatZodError(result.error),
      );
      return;
    }

    const win = BrowserWindow.fromWebContents(event.sender);
    if (!win) {
      return;
    }

    options.syncWebRemoteControlWorkspaces(win.id, result.data);
  });

  ipcMain.on(PlatformChannels.SyncWebRemoteControlTasks, (event, payload: unknown) => {
    const result = webRemoteControlTaskTargetsSchema.safeParse(payload);
    if (!result.success) {
      options.logger.warn(
        "[sync-web-remote-control-tasks] invalid payload:",
        formatZodError(result.error),
      );
      return;
    }

    const win = BrowserWindow.fromWebContents(event.sender);
    if (!win) {
      return;
    }

    options.syncWebRemoteControlTasks(win.id, result.data);
  });

  ipcMain.on(PlatformChannels.SyncWindowUnreadCount, (event, payload: unknown) => {
    handleWindowUnreadCountSync(
      BrowserWindow.fromWebContents(event.sender),
      payload,
      options.windowUnreadCountMap,
      options.logger,
    );
  });
  registerCuaPipActiveSessionIpc({
    syncActiveTaskSession: options.syncActiveTaskSession,
    warn: (message) => options.logger.warn(message),
  });
  ipcMain.on(
    PlatformChannels.WindowControlsOverlayReady,
    (event, payload: WindowControlsOverlayReadyPayload) => {
      const senderWindow = BrowserWindow.fromWebContents(event.sender);
      if (!senderWindow || !Number.isFinite(payload.zoomLevel)) {
        return;
      }

      // preload 早于 React 页面运行，用它同步到的 zoom 档位先调整 macOS 红绿灯，
      // 避免等 RootStartupLoading 切到 App 页面后才重置位置。
      syncWindowControlsOverlayForZoomLevel(senderWindow, payload.zoomLevel);
    },
  );

  ipcMain.on(PlatformChannels.SyncAppSettings, (_event, payload: unknown) => {
    const result = appSettingsPatchSchema.safeParse(payload);
    if (!result.success) {
      options.logger.warn(
        "[settings] invalid app settings sync payload:",
        formatZodError(result.error),
      );
      return;
    }

    options.syncAppSettings(result.data);
  });

  ipcMain.on(PlatformChannels.SyncWindowWorkspace, (event, payload: unknown) => {
    const result = windowWorkspaceSyncPayloadSchema.safeParse(payload);
    if (!result.success) {
      options.logger.warn("[sync-window-workspace] invalid payload:", formatZodError(result.error));
      return;
    }
    const win = BrowserWindow.fromWebContents(event.sender);
    if (win) {
      options.syncWindowWorkspace?.(win.id, result.data);
    }
  });

  ipcMain.handle(PlatformChannels.GetMobileRelayStatus, () => ({
    supported: true,
    ...options.getMobileRelayStatus?.(),
  }));

  ipcMain.handle(PlatformChannels.RequestMobileRelayGrant, (_event, payload: unknown) => {
    const result = mobileRelayGrantRequestSchema.safeParse(payload);
    if (!result.success) {
      return {
        success: false,
        error: `invalid mobile relay grant request: ${formatZodError(result.error)}`,
      };
    }
    return (
      options.requestMobileRelayGrant?.(result.data) ?? {
        success: false,
        error: "mobile relay is not available",
      }
    );
  });

  // 快捷键录制态：renderer 设置页进入/退出录制时通知。macOS 系统菜单会先于 renderer
  // 吃掉按键，录制 menu 通道命令必须先摘掉可配置 accelerator，否则按键直接触发原命令。
  // 附带发起方 webContents id：录制中窗口销毁时 main 侧据此复位（见 index.ts）。
  ipcMain.on(PlatformChannels.SetShortcutRecordingActive, (event, payload: unknown) => {
    if (typeof payload !== "boolean") {
      options.logger.warn("[shortcuts] invalid recording-active payload:", payload);
      return;
    }
    options.setShortcutRecordingActive?.(payload, event.sender.id);
  });

  ipcMain.on(PlatformChannels.Log, (_event, payload: unknown) => {
    const result = rendererLogPayloadSchema.safeParse(payload);
    if (!result.success) {
      options.logger.warn("[renderer-log] invalid payload:", formatZodError(result.error));
      return;
    }
    (
      options.logger as unknown as { fromRenderer(level: string, args: unknown[]): void }
    ).fromRenderer?.(result.data.level, result.data.args);
  });

  ipcMain.handle(PlatformChannels.OpenInFileManager, async (_event, rawPath: string) =>
    openPathInFileManager(rawPath, options.logger),
  );

  registerCuaPermissionIpcHandlers({
    logger: options.logger,
    currentApplicationLocale: options.currentApplicationLocale,
  });

  ipcMain.handle(PlatformChannels.GetDesktopSessionActivity, () =>
    options.getDesktopSessionActivity(),
  );
  ipcMain.handle(PlatformChannels.GetDesktopZoomLevel, (event) => {
    const senderWindow = BrowserWindow.fromWebContents(event.sender);
    if (!senderWindow || senderWindow.isDestroyed()) {
      return { zoomLevel: 0 };
    }

    return {
      zoomLevel: resolveDesktopZoomLevelFromFactor(senderWindow.webContents.getZoomFactor()),
    };
  });
  ipcMain.handle(PlatformChannels.GetDesktopWindowChromeState, (event) => {
    const senderWindow = BrowserWindow.fromWebContents(event.sender);
    return resolveDesktopWindowChromeState(
      senderWindow?.isMaximized() ?? false,
      undefined,
      undefined,
      isWindowTransforming(senderWindow),
    );
  });
  // 自定义打开方式不进 editors.ts 的静态缓存（注册表可随时增删），在 IPC 边界现读合并；
  // 所有 open-with 消费面（workspace 头部、文件树、任务右键）因此同步可见。
  ipcMain.handle(PlatformChannels.GetInstalledEditors, async () => [
    ...(await getInstalledEditors()),
    ...listCustomEditors(),
  ]);
  // 系统关联应用查询（specs/file-open-apps-enhancement.md）：只接受本机真实文件，
  // 目录、远端身份与错误路径失败关闭；图标复用 editors.ts 的既有取图能力。
  const fileApplications = createFileApplicationService({
    confirmExecutableOpen: options.confirmExecutableFileOpen,
    getIcon: (id, path) => getAppIconDataUrl(id, path),
    logger: options.logger,
  });
  ipcMain.handle(PlatformChannels.GetFileApplications, (_event, target: FileApplicationTarget) =>
    fileApplications.getFileApplications(target),
  );
  ipcMain.handle(
    PlatformChannels.OpenFileWithApplication,
    (_event, payload: { applicationId: string; target: FileApplicationTarget }) =>
      fileApplications.openFileWithApplication(payload?.applicationId, payload?.target),
  );
  ipcMain.handle(
    PlatformChannels.GetApplicationIcon,
    (_event, request: string | ApplicationIconRequest) => getApplicationIcon(request),
  );
  ipcMain.handle(PlatformChannels.GetDeviceId, () => options.deviceMid);
  ipcMain.handle(PlatformChannels.ExportLogs, () => exportLogs());
  ipcMain.handle(PlatformChannels.CaptureWindowScreenshot, async (event) => {
    const senderWindow = BrowserWindow.fromWebContents(event.sender);
    return captureWindowScreenshot(senderWindow);
  });
  ipcMain.handle(
    PlatformChannels.OpenInEditor,
    (_event, payload: { editorId: string; path: string; options?: OpenInEditorOptions }) =>
      openInEditor(payload.editorId, payload.path, payload.options),
  );
  ipcMain.handle(PlatformChannels.SelectAndAddCustomEditor, async (event) => {
    // 文件选择对话框必须在 main 弹出：renderer 只收注册结果，永远不向 main 传可执行路径。
    // 挂到 sender window 保证对话框模态于发起的窗口。
    const filters =
      process.platform === "win32"
        ? [{ name: "Applications", extensions: ["exe"] }]
        : [{ name: "Applications", extensions: ["app"] }];
    const senderWindow = BrowserWindow.fromWebContents(event.sender);
    const result =
      senderWindow && !senderWindow.isDestroyed()
        ? await dialog.showOpenDialog(senderWindow, { properties: ["openFile"], filters })
        : await dialog.showOpenDialog({ properties: ["openFile"], filters });
    if (result.canceled || result.filePaths.length === 0) {
      return null;
    }
    return addCustomEditor(result.filePaths[0]!);
  });
  ipcMain.handle(PlatformChannels.RemoveCustomEditor, (_event, payload: unknown) => {
    const result = nonEmptyStringSchema.safeParse(
      (payload as { editorId?: unknown } | null | undefined)?.editorId,
    );
    if (!result.success) {
      options.logger.warn("[custom-editors] invalid remove payload:", payload);
      return { success: false };
    }
    return { success: removeCustomEditor(result.data) };
  });

  ipcMain.handle(PlatformChannels.ExecuteDesktopCommand, async (event, command: string) => {
    const senderWindow = BrowserWindow.fromWebContents(event.sender);
    const isKnownCommand = (Object.values(DesktopCommandIds) as string[]).includes(command);
    if (!isKnownCommand) {
      options.logger.warn("[desktop-command] invalid command:", command);
      return;
    }

    // 返回值直通 renderer 的 executeDesktopCommand promise（GetCuaOsSupport 依赖此行为）。
    return await options.executeDesktopCommand(command as DesktopCommandId, senderWindow);
  });
}
