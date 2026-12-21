import type {
  DesktopCommandId,
  DesktopZoomState,
  DesktopWindowChromeState,
  DesktopTitleBarTheme,
  CuaAccessibilitySettingsResult,
  OpenCuaPermissionOnboardingOptions,
  PrepareCuaHelperPermissionDragResult,
  AppSettings,
  BrowserViewOperationPayload,
  BrowserGuestAttachResult,
  BrowserViewScreenshotSurfacePreparePayload,
  BrowserViewScreenshotSurfaceReadyPayload,
  BrowserViewScreenshotSurfaceReleasePayload,
  BrowserViewViewportChangedPayload,
  BrowserViewCloseTabNotification,
  BrowserViewCloseTabRequest,
  BrowserViewPromoteDraftTabsRequest,
  BrowserViewResidencyReportPayload,
  BrowserViewResidencyTransitionPayload,
  BrowserViewRestoredTabShell,
  BrowserViewRestoreTabsRequest,
  BrowserViewportSize,
  ChromeBrowserDataImportResult,
  ChromeExtensionBridgeStatus,
  ChromeExtensionDirectoryOpenResult,
  BrowserExtensionsPageOpenResult,
  BrowserUseExtensionBrowser,
  DockerContainerInfo,
  EmbeddedBrowserOpenUrlRequest,
  EmbeddedBrowserPermissionPromptEvent,
  EmbeddedBrowserPermissionResolveRequest,
  EmbeddedBrowserSitePermissionUpdateRequest,
  EmbeddedBrowserSitePermissionResetRequest,
  EmbeddedBrowserSitePermissionsSnapshot,
  EditorInfo,
  ApplicationIconInfo,
  ApplicationIconRequest,
  Locale,
  WebRemoteControlContext,
  WebRemoteControlReconnectWorkspaceRequest,
  WebRemoteControlReconnectWorkspaceResult,
  WebRemoteControlStartOperationResult,
  WebRemoteControlStatus,
  WebRemoteControlTaskTarget,
  WebRemoteControlWorkspaceTarget,
  RemoteConnectionRuntimeLog,
  RemoteSessionClosedEvent,
  BotRemoteWorkspaceReconnectedEvent,
  RemoteTarget,
  SSHConfigAliasOption,
  RendererHeapSample,
  TaskNotificationPayload,
  WindowScreenshotResult,
  EmbeddedBrowserDataClearResult,
  WSLDistro,
  OpenInEditorOptions,
  FileApplicationInfo,
  FileApplicationTarget,
  CreateTempTextAttachmentRequest,
  CreateTempTextAttachmentResult,
  LoadCliMcpFromUserDirectoryRequest,
  LoadCliMcpFromUserDirectoryResult,
  SaveCliMcpToUserDirectoryRequest,
  MigrateLegacyCommonMcpRequest,
  MigrateLegacyCommonMcpResult,
  MobileRelayGrantRequest,
  MobileRelayGrantResult,
  MobileRelayStatus,
  WindowControlsOverlayMetrics,
  ZCodeStdioTapDevState,
} from "@zcode/shared";

/**
 * window.zxcode 类型定义 —— 仅包含需要 main 进程参与的平台操作
 *
 * 凭据管理已迁移到 ICredentialService（通过 RPC），不再经过此接口。
 */
declare global {
  interface Window {
    /** 插件 UI 沙箱 preload 命名空间；旧 preload 下为 undefined。 */
    zcodePluginSandbox?: {
      setExecutionActive?(sandboxId: string, initId: number, active: boolean): Promise<void>;
      supportsRetainedMove?: boolean;
      copyImage?(
        input: import("@zcode/shared/mcp-apps").PluginSandboxCaptureRequest,
      ): Promise<void>;
      getOwnerWebContentsId(): Promise<number>;
      disposeSandbox(sandboxId: string, initId?: number): Promise<void>;
      consumeUserGesture(sandboxId: string): Promise<boolean>;
    };
    zxcode: {
      connectRemote(
        options: RemoteTarget,
        requestId?: string,
        // 与 IPlatformService.connectRemote 对齐：workspacePath 可选（web 平台无本机路径）；
        // confirmSourceServerInstall 为 v3.17.2 source-server 安装确认位（类型层已进）。
        context?: {
          workspacePath?: string;
          workspaceIdentity?: string;
          connectTrigger?: import("@zcode/shared").RemoteWorkspaceConnectTrigger;
          confirmSourceServerInstall?: boolean;
        },
      ): Promise<{ success: boolean; error?: string; sessionId?: string }>;
      /** 申请远端设备 source-settings attachment（设置页远端「用户」配置区） */
      requestSourceSettingsAttachment?(sourceServerId: string): Promise<{ attachmentId: string }>;
      /** 取消当前窗口尚未建立完成的远程连接 */
      cancelPendingRemoteConnection?(requestId?: string): Promise<void>;
      /**
       * 绑定远程 logical session 的 canonical workspace context。
       * fork：main 实现层尚未合并结构化 IpcResult（main handler 仍 resolve void，失败靠 reject
       * 传递），因此如实声明 Promise<void>；上游 IpcResult + unwrapRemoteWorkspaceBindResult
       * 升级随 main/host 存量专项一并接入。
       */
      bindRemoteWorkspaceSessionContext?(context: {
        remoteSessionId: string;
        workspacePath: string;
        workspaceIdentity?: string;
      }): Promise<void>;
      /** 为当前 workspace 开启 Web 远程控制 */
      startWebRemoteControl(
        context: WebRemoteControlContext,
      ): Promise<WebRemoteControlStartOperationResult>;
      /** 清除旧配对材料并重新生成 Web 远程控制二维码 */
      refreshWebRemoteControlPairing(
        context: WebRemoteControlContext,
      ): Promise<WebRemoteControlStartOperationResult>;
      /** 关闭当前窗口的 Web 远程控制 */
      stopWebRemoteControl(): Promise<void>;
      /** 查询当前窗口 Web 远程控制状态 */
      getWebRemoteControlStatus(): Promise<WebRemoteControlStatus>;
      /** 订阅当前窗口 Web 远程控制状态变化 */
      onWebRemoteControlStatusChanged?(
        handler: (status: WebRemoteControlStatus) => void,
      ): () => void;
      /** 释放当前窗口里的远程 session */
      disposeRemoteSession(sessionId: string): Promise<void>;
      /** 检查本机 Docker daemon 是否可用 */
      isDockerAvailable(): Promise<boolean>;
      /** 列出本机可用的 WSL 发行版 */
      listWSLDistros(): Promise<WSLDistro[]>;
      /** 列出当前可连接的 Docker 容器 */
      listDockerContainers(): Promise<DockerContainerInfo[]>;
      /** 列出当前机器 SSH config 里可用于快速填表的 alias */
      listSSHConfigAliases(): Promise<SSHConfigAliasOption[]>;
      /** 读取宿主环境中的原生 MCP 用户目录配置（preload 实测暴露，声明此前缺失致 TS2339） */
      loadMcpFromUserDirectory(
        payload?: LoadCliMcpFromUserDirectoryRequest,
      ): Promise<LoadCliMcpFromUserDirectoryResult>;
      /** 写入宿主环境中的原生 MCP 用户目录配置 */
      saveMcpToUserDirectory(
        payload: SaveCliMcpToUserDirectoryRequest,
      ): Promise<{ success: boolean; error?: string }>;
      /** 迁移旧版 Common MCP 配置 */
      migrateLegacyCommonMcp(
        payload?: MigrateLegacyCommonMcpRequest,
      ): Promise<MigrateLegacyCommonMcpResult>;
      /** 长文本粘贴落盘为真正的本地附件，避免正文和 prompt payload 被撑大 */
      createTempTextAttachment(
        payload: CreateTempTextAttachmentRequest,
      ): Promise<CreateTempTextAttachmentResult>;
      /** renderer 日志通过 IPC 传到 main 进程统一存储 */
      log(level: "info" | "warn" | "error", args: unknown[]): void;
      /** 打开系统目录选择框，返回选中路径或 null */
      selectDirectory(): Promise<string | null>;
      /** 登记并执行数据目录迁移（4.2.0 新增，主进程侧有确认弹窗） */
      updateDataBaseDir(dataBaseDir: string | undefined): Promise<void>;
      /** 打开系统多目录选择框；取消时返回空数组 */
      selectDirectories(): Promise<string[]>;
      /** 打开系统文件选择框，返回选中文件路径或 null */
      selectFile(): Promise<string | null>;
      /** 打开系统多文件选择框，返回选中文件路径；取消时返回空数组 */
      selectFiles?(): Promise<string[]>;
      /** 通过系统原生另存为对话框保存文件 */
      saveFile?(
        payload: import("@zcode/shared").SaveFileRequest,
      ): Promise<import("@zcode/shared").SaveFileResult>;
      /** 将当前页面的 print 媒体版面导出为 PDF（Chromium 打印引擎，矢量文本） */
      printPageToPdf?(): Promise<import("@zcode/shared").PrintPageToPdfResult>;
      /** 语音输入：检查并按需请求系统麦克风权限 */
      ensureMicrophoneAccess?(): Promise<import("@zcode/shared").MicrophoneAccessResult>;
      /** 语音输入：macOS 重置本 App 的麦克风授权记录并重新请求 */
      resetMicrophoneAccess?(): Promise<import("@zcode/shared").MicrophoneAccessResetResult>;
      /** 语音输入：打开系统麦克风权限 / 声音输入设置页 */
      openMicrophoneSettings?(
        target: import("@zcode/shared").MicrophoneSettingsTarget,
      ): Promise<boolean>;
      /** 在 main 截取内置浏览器 guest 当前视口为 PNG（renderer 侧 <webview>.capturePage 会崩溃） */
      captureBrowserGuestPage?(
        payload: import("@zcode/shared").CaptureBrowserGuestPageRequest,
      ): Promise<import("@zcode/shared").CaptureBrowserGuestPageResult>;
      /** 从系统拖拽/文件输入得到的 Web File 解析真实本地路径；File 跨 contextBridge 原型丢失，契约与 IPlatformService 一致按 unknown */
      getPathForFile?(file: unknown): string | null;
      /** dwf 产物「作为文件打开」：把某一版的字节落成本机副本，返回其路径 */
      materializeWorkflowArtifactFile(
        payload: import("@zcode/shared").MaterializeWorkflowArtifactFileRequest,
      ): Promise<import("@zcode/shared").MaterializeWorkflowArtifactFileResult>;
      /** 订阅当前窗口内远程连接过程日志，返回 disposer */
      onRemoteConnectionLog(handler: (entry: RemoteConnectionRuntimeLog) => void): () => void;
      /** 订阅远程 workspace session 关闭事件，返回 disposer */
      onRemoteSessionClosed(handler: (event: RemoteSessionClosedEvent) => void): () => void;
      /** 订阅 Bot 触发的远程 workspace 重连成功事件，返回 disposer */
      onBotRemoteWorkspaceReconnected(
        handler: (event: BotRemoteWorkspaceReconnectedEvent) => void,
      ): () => void;
      /** 检查目录是否已在其他窗口打开 */
      activateOrSetWorkspace?(path: string): Promise<{ activated: boolean }>;
      /** 同步当前窗口所有 tab 的 workspace 路径到 main 进程 */
      syncWindowTabs(paths: string[]): void;
      /** 同步当前窗口 active workspace 三元组（手机远控 relay presence 数据源） */
      syncWindowWorkspace?(payload: {
        workspacePath: string;
        workspaceIdentity?: string;
        workspaceKey: string;
      }): void;
      /** 查询自部署手机远控 relay 连接状态 */
      getMobileRelayStatus(): Promise<MobileRelayStatus>;
      /** 请求 relay 签发手机远控授权链接（链接即凭证，TTL 内复用同一链接） */
      requestMobileRelayGrant(payload: MobileRelayGrantRequest): Promise<MobileRelayGrantResult>;
      /** 同步当前窗口里 Web 远程控制允许切换的 workspace */
      syncWebRemoteControlWorkspaces?(workspaces: WebRemoteControlWorkspaceTarget[]): void;
      /** 同步当前窗口里 Web 远程控制可展示的 task 快照 */
      syncWebRemoteControlTasks?(tasks: WebRemoteControlTaskTarget[]): void;
      /** 注册手机端 Web 远控请求重连 workspace 的回调 */
      onWebRemoteControlReconnectWorkspace?(
        handler: (
          request: WebRemoteControlReconnectWorkspaceRequest,
        ) => Promise<WebRemoteControlReconnectWorkspaceResult>,
      ): () => void;
      /** 同步当前窗口的未读 task 数到 main 进程 */
      syncWindowUnreadCount(count: number): void;
      syncActiveTaskSession(sessionId: string | null): void;
      /** 同步需要 main 进程即时感知的应用设置 */
      syncAppSettings?(patch: Partial<AppSettings>): void;
      /** 查询关闭驻留托盘能力（Linux 置灰判断；spec：docs/desktop/linux-close-to-tray.md） */
      getCloseToTrayCapability?(): Promise<import("@zcode/shared").DesktopCloseToTrayCapability>;
      /** 快捷键设置页录制态开关：main 暂时摘除可配置菜单 accelerator，防止录制按键触发原命令 */
      setShortcutRecordingActive?(active: boolean): void;
      /** 注册 main 进程要求聚焦指定 workspace tab 的回调，返回 disposer */
      onFocusTab(handler: (path: string) => void): () => void;
      /** 注册 main 进程触发新建 tab 的回调，返回 disposer */
      onNewTab(handler: () => void): () => void;
      /** 注册 main 进程请求关闭当前上下文的回调，返回 disposer */
      onCloseActiveContextRequest?(handler: () => void): () => void;
      /** 注册内置浏览器 webview 请求打开新页面的回调，返回 disposer */
      onOpenBrowserUrl?(handler: (request: EmbeddedBrowserOpenUrlRequest) => void): () => void;
      /** 注册内置浏览器网页权限/源选择/设备选择弹窗请求，返回 disposer */
      onEmbeddedBrowserPermissionPrompt?(
        handler: (event: EmbeddedBrowserPermissionPromptEvent) => void,
      ): () => void;
      /** 回传用户对内置浏览器权限弹窗的决策 */
      resolveEmbeddedBrowserPermissionPrompt?(
        request: EmbeddedBrowserPermissionResolveRequest,
      ): void;
      /** 读取内置浏览器站点权限记录（设置页「网站权限」） */
      getEmbeddedBrowserSitePermissions?(): Promise<EmbeddedBrowserSitePermissionsSnapshot>;
      /** 修改/删除单条站点权限 */
      setEmbeddedBrowserSitePermission?(
        request: EmbeddedBrowserSitePermissionUpdateRequest,
      ): Promise<EmbeddedBrowserSitePermissionsSnapshot>;
      /** 清空全部站点权限记录 */
      clearEmbeddedBrowserSitePermissions?(): Promise<EmbeddedBrowserSitePermissionsSnapshot>;
      /** 重置单个站点的全部权限记录 */
      resetEmbeddedBrowserSitePermission?(
        request: EmbeddedBrowserSitePermissionResetRequest,
      ): Promise<EmbeddedBrowserSitePermissionsSnapshot>;
      onBrowserViewReady?(
        handler: (payload: {
          workspaceKey: string;
          remoteSessionId?: string;
          sessionId: string;
          tabId: string;
          browserId: string;
          browserGeneration: number;
        }) => void,
      ): () => void;
      onBrowserViewOperation?(handler: (payload: BrowserViewOperationPayload) => void): () => void;
      onBrowserViewVisibility?(
        handler: (payload: {
          visible: boolean;
          workspaceKey: string;
          remoteSessionId: string | undefined;
          sessionId: string;
          tabId?: string;
          browserId: string;
          browserGeneration: number;
        }) => void,
      ): () => void;
      onBrowserViewViewportChanged?(
        handler: (payload: BrowserViewViewportChangedPayload) => void,
      ): () => void;
      onBrowserViewScreenshotSurfacePrepare?(
        handler: (payload: BrowserViewScreenshotSurfacePreparePayload) => void,
      ): () => void;
      onBrowserViewScreenshotSurfaceRelease?(
        handler: (payload: BrowserViewScreenshotSurfaceReleasePayload) => void,
      ): () => void;
      browserViewScreenshotSurfaceReady?(payload: BrowserViewScreenshotSurfaceReadyPayload): void;
      onBrowserViewCloseTab?(
        handler: (payload: BrowserViewCloseTabNotification) => void,
      ): () => void;
      onBrowserViewSuspend?(
        handler: (payload: BrowserViewResidencyTransitionPayload) => void,
      ): () => void;
      onBrowserViewRestore?(
        handler: (payload: BrowserViewResidencyTransitionPayload) => void,
      ): () => void;
      /** 注册 main 进程触发新建任务的回调，返回 disposer */
      onNewTask(handler: () => void): () => void;
      /** 注册 main 进程触发打开工作区的回调，返回 disposer */
      onOpenWorkspace?(handler: () => void): () => void;
      /** 注册 main 进程通过 deep link 直接打开本地工作区目录的回调，返回 disposer */
      onOpenWorkspacePath?(handler: (path: string) => void): () => void;
      /** 注册 main 进程「用 ZxCode 打开」附件路径投递的回调，返回 disposer */
      onOpenAttachmentPaths?(handler: (paths: string[]) => void): () => void;
      /** 注册窗口全屏状态变化回调，返回 disposer */
      onWindowFullscreenChanged(handler: (isFullscreen: boolean) => void): () => void;
      /** 读取窗口最大化状态与系统原生圆角能力 */
      getDesktopWindowChromeState?(): Promise<DesktopWindowChromeState>;
      /** 订阅窗口最大化状态与系统原生圆角能力变化 */
      onDesktopWindowChromeStateChanged?(
        handler: (state: DesktopWindowChromeState) => void,
      ): () => void;
      /** 同步读取当前原生窗口控制区安全边距，用于首屏启动态初始化 */
      getWindowControlsOverlayMetrics?(): WindowControlsOverlayMetrics;
      /** 注册原生窗口控制区安全边距变化回调，返回 disposer */
      onWindowControlsOverlayChanged?(
        handler: (metrics: WindowControlsOverlayMetrics) => void,
      ): () => void;
      /** 读取当前桌面窗口页面缩放档位 */
      getDesktopZoomLevel?(): Promise<DesktopZoomState>;
      /** 订阅当前桌面窗口页面缩放档位变化 */
      onDesktopZoomLevelChanged?(handler: (state: DesktopZoomState) => void): () => void;
      /** 注册用户点击系统通知后跳转到对应任务的回调，返回 disposer */
      onTaskNotificationClick(handler: (taskId: string) => void): () => void;
      // fork：上游 v3.18.0 把 app-control navigation 挂在 window.zcode 上；fork preload 只暴露
      // window.zxcode（packages/desktop/src/preload/index.ts exposeInMainWorld("zxcode")），
      // 故类型与 renderer 调用统一收口到 zxcode 命名空间，防止运行时 undefined。
      /** 订阅 main 进程 app-control navigation 消息，返回 disposer */
      onAppControlNavigationMessage?(handler: (message: unknown) => void): () => void;
      /** 向 main 进程发送 app-control navigation 注册/注销/结果消息 */
      sendAppControlNavigation?(payload: unknown): void;
      /** 打开外部 URL */
      openExternal(url: string): void;
      /** 在系统文件管理器中打开指定路径 */
      openInFileManager(path: string): Promise<{ success: boolean; error?: string }>;
      /** 使用系统默认应用打开本地文件 */
      openExternalFile(path: string): Promise<{ success: boolean; error?: string }>;
      /** 打开 ZxCode Computer Use 完整权限引导 */
      openCuaPermissionOnboarding?(
        options?: OpenCuaPermissionOnboardingOptions,
      ): Promise<CuaAccessibilitySettingsResult>;
      /** 只取消当前 renderer 以 operationId 发起的 onboarding participant。 */
      cancelCuaPermissionOnboarding?(operationId: string): void;
      /** 预热并缓存已验证的 Helper 路径，使 dragstart 能同步 startDrag */
      prepareCuaHelperPermissionDrag?(): Promise<PrepareCuaHelperPermissionDragResult>;
      /** 从权限浮窗拖拽 Helper.app 到 macOS 权限列表 */
      startCuaHelperPermissionDrag?(): void;
      /** 注册支付 deep link 回调，返回 disposer */
      onPaymentCallback(cb: (url: string) => void): () => void;
      /** 通知 main process renderer 已就绪 */
      notifyRendererReady(): void;
      /** 主窗口 renderer 的 60 秒 heap 读数；单向 send，Main 不回执。 */
      reportRendererHeapSample?(sample: RendererHeapSample): void;
      /** 触发任务状态对应的系统通知 */
      showTaskNotification(payload: TaskNotificationPayload): void;
      /** 扩展的系统通知（docs/plugins/extension-host.md §18.1 H8）：Main 判断窗口焦点与平台支持后弹出 */
      showExtensionNotification(
        payload: import("@zcode/shared").ExtensionNotificationPayload,
      ): Promise<import("@zcode/shared").NotificationsShowResult>;
      /** 用户点了扩展通知：Main 恢复并聚焦窗口后回调，返回 disposer */
      onExtensionNotificationClick(
        handler: (click: import("@zcode/shared").ExtensionNotificationClick) => void,
      ): () => void;
      /** 导出日志：打包 ~/.zxcode/v2 及外部 agent 日志为 zip 并在 Finder 中显示 */
      exportLogs(): Promise<{
        success: boolean;
        path?: string;
        error?: string;
      }>;
      /** 截取当前窗口，用于错误反馈携带现场画面 */
      captureWindowScreenshot?(): Promise<WindowScreenshotResult | null>;
      /** main 验签后把本地预览地址还原为源 HTML 的 file URL；不可信或非 HTML 为 null */
      resolveBrowserPreviewSource?(url: string): Promise<string | null>;
      browserViewAttachGuest?(payload: {
        key: string;
        webContentsId: number;
        active?: boolean;
        workspaceKey?: string;
        remoteSessionId?: string;
        sessionId?: string;
        residencyGeneration?: number;
      }): Promise<BrowserGuestAttachResult>;
      /** 重建 `<webview>` 前让 main 精确断开旧 guest 的 CDP。 */
      browserViewDetachGuest?(payload: { key: string; webContentsId: number }): Promise<boolean>;
      browserViewCloseTab?(payload: BrowserViewCloseTabRequest): Promise<void>;
      browserViewReportResidency?(payload: BrowserViewResidencyReportPayload): Promise<void>;
      browserViewPromoteDraftTabs?(payload: BrowserViewPromoteDraftTabsRequest): Promise<string[]>;
      browserViewSuspendReady?(payload: { tabId: string; generation: number }): Promise<void>;
      browserViewEnsureResident?(payload: BrowserViewCloseTabRequest): Promise<void>;
      browserViewRestoreTabs?(
        payload: BrowserViewRestoreTabsRequest,
      ): Promise<BrowserViewRestoredTabShell[]>;
      /** renderer 自由尺寸回写 main。 */
      browserViewUpdateViewport?(payload: {
        tabId: string;
        viewport: BrowserViewportSize | null;
      }): Promise<void>;
      /** 从自动发现的 Chrome Profile 一次性导入内置浏览器数据。 */
      importChromeBrowserData?(
        options?: import("@zcode/shared").ChromeBrowserDataImportOptions,
      ): Promise<ChromeBrowserDataImportResult>;
      /** 清理内置浏览器缓存或全部站点数据。 */
      clearEmbeddedBrowserData?(mode: "cache" | "all"): Promise<EmbeddedBrowserDataClearResult>;
      /** 读取 Chrome 扩展连接器状态。 */
      getChromeExtensionBridgeStatus?(): Promise<ChromeExtensionBridgeStatus>;
      /** Chrome 扩展连接或断开时回调最新状态，返回 disposer。 */
      onChromeExtensionBridgeStatusChanged?(
        callback: (status: ChromeExtensionBridgeStatus) => void,
      ): () => void;
      /** 同步并打开 Chrome 扩展目录。 */
      openChromeExtensionDirectory?(): Promise<ChromeExtensionDirectoryOpenResult>;
      /** 打开所选浏览器的扩展页；macOS 直接打开，其他平台复制地址。 */
      openBrowserExtensionsPage?(
        browser: BrowserUseExtensionBrowser,
      ): Promise<BrowserExtensionsPageOpenResult>;
      /** 读取开发态 stdio tap proxy 开关状态 */
      getZCodeStdioTapDevState?(): Promise<ZCodeStdioTapDevState>;
      /** 注册应用语言变化，返回 disposer */
      onApplicationLocaleChanged?(callback: (locale: Locale) => void): () => void;
      /** 订阅 main 进程修改 settings 后的通知 */
      onSettingsChanged?(callback: () => void): () => void;
      /** 查询桌面端正在运行的会话数量 */
      getDesktopSessionActivity?(): Promise<{
        runningAgentSessionCount: number;
      }>;
      /** 获取已安装的编辑器/终端列表（含图标） */
      getInstalledEditors(): Promise<EditorInfo[]>;
      /** 查询系统为本机文件注册的打开应用（目录/远端/非本机路径返回空数组） */
      getFileApplications?(target: FileApplicationTarget): Promise<FileApplicationInfo[]>;
      /** 重新确认系统关联后，用指定系统应用打开本机文件 */
      openFileWithApplication?(
        applicationId: string,
        target: FileApplicationTarget,
      ): Promise<{ success: boolean; error?: string }>;
      /** 按兼容 bundle id 或结构化 locator 获取系统应用图标 */
      getApplicationIcon?(
        request: string | ApplicationIconRequest,
      ): Promise<ApplicationIconInfo | null>;
      /** 用指定编辑器打开路径 */
      openInEditor(
        editorId: string,
        path: string,
        options?: OpenInEditorOptions,
      ): Promise<{ success: boolean; error?: string }>;
      /** 弹出对话框选择本地应用并注册为自定义打开方式；取消返回 null */
      selectAndAddCustomEditor?(): Promise<EditorInfo | null>;
      /** 删除已注册的自定义打开方式 */
      removeCustomEditor?(editorId: string): Promise<{ success: boolean }>;
      /** 执行桌面窗口级命令 */
      executeDesktopCommand(command: DesktopCommandId): Promise<void>;
      /** 同步应用菜单语言 */
      setApplicationLocale(locale: Locale): Promise<void>;
      /** 保存 Agent 回复语言（空串清除） */
      setReplyLanguage(language: string): Promise<void>;
      /** 读取宿主系统语言 */
      getSystemLocale?(): Promise<Locale>;
      /** 同步标题栏亮暗色 */
      setTitleBarTheme(theme: DesktopTitleBarTheme): Promise<void>;
    };
  }
}
