import { ControlHintTooltip } from "@/ControlHintTooltip.js";
import {
  useOptionalProjectSelectionDirectory,
  ProjectFolderIcon,
} from "@/project-sidebar/index.js";
import { resolveWorkspaceRemoteSessionId } from "@/lib/workspaceServiceResolver.js";
import { RemoteConnectionStateIcon } from "@/remote-connection/RemoteConnectionStateIcon.js";
import { useRemoteProjectPresentationFacts } from "@/hooks/RemoteProjectPresentationContext.js";
import { useRemoteWorkspaceSessionStore } from "@/store/remoteWorkspaceSessionStore.js";
import {
  formatRemoteDeviceName,
  resolveRemoteConnectionPresentation,
} from "@/lib/remoteConnectionPresentation.js";
import {
  WorkspaceGitDirectoryGroup,
  getDirectoryWorktreeId,
  WorkspaceGitActionDialog,
  useWorkspaceGitDirectories,
} from "@/WorkspaceHeaderSections/WorkspaceContextPath.js";
import { WorkspaceLastActivity } from "@/WorkspaceHeaderSections/WorkspaceLastActivity.js";
/* eslint-disable max-lines -- Header 标题区当前同时承载 task 菜单、路径上下文和 workspace 级状态提示，先保持单文件收口，避免菜单链路迁移时再引入回归。 */
import {
  parseRemoteWorkspaceIdentity,
  remoteHostIdFromWorkspaceIdentity,
  type ZCodeTaskMeta,
  type GitRepositorySummary,
} from "@zcode/shared";
import {
  TID_WORKSPACE_MORE_BUTTON,
  TID_WORKSPACE_PATH,
  TID_WORKSPACE_TITLE,
} from "@zcode/shared/test-ids";
import { useEffect, useMemo, useRef, useState } from "react";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover.js";
import { ServiceProvider } from "@/hooks/useServices.js";
import { cn } from "@/components/lib/utils.js";
import { Button } from "@/components/ui/button.js";
import { Ellipsis, FolderGit2, LoaderCircle } from "lucide-react";
import { formatWorktreeLabel } from "@/managed-worktrees/index.js";
import { useGlobalTaskList } from "@/hooks/useGlobalTaskList.js";
import {
  useBaseWorkspaceServices,
  useWorkspaceServices,
} from "@/hooks/useWorkspaceServices.js";
import { useTaskListItemContextActions } from "@/useTaskListItemContextActions.js";
import { TaskActionMenuContent } from "@/TaskActionMenuContent.js";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu.js";
import { useZCodeIntl } from "@/i18n/IntlProvider.js";
import {
  formatRemoteWorkspaceDisplayLabel,
  formatRemoteWorkspaceHeaderHostLabel,
} from "@/lib/remoteWorkspaceHistory.js";
import { resolveWorkspaceHeaderProvider } from "@/lib/workspaceHeaderProvider.js";
import { toast } from "@/components/ui/toast.js";
import { useModelTrajectoryStore } from "@/store/modelTrajectoryStore.js";
import { resolveGitBranchTriggerLabel } from "@/git-branch-switcher/display.js";
import type {
  WorkspaceHeaderState,
  WorkspaceHeaderTitleSectionProps,
} from "@/WorkspaceHeaderSections/shared.js";
import { applyTaskQueryCacheMutation } from "@/store/taskQueryCacheStore.js";
import { useZCodeSessionStore } from "@/store/zcodeSessionStore.js";
import { useRemotePinnedTaskStore } from "@/store/remotePinnedTaskStore.js";
import { useRemoteTimelineTaskStore } from "@/store/remoteTimelineTaskStore.js";
import { TaskRenameDialog } from "@/TaskRenameDialog.js";
import {
  RemoteSyncDialogs,
  RemoteSyncMenuItems,
  shouldShowRemoteSyncActions,
} from "@/settings/RemoteSyncActions.js";
import { invalidateDeferredDraftSessionForSkillChange } from "@/lib/zcodeDraftSkillInvalidation.js";
import { refreshSharedSkillStoreForWorkspace } from "@/lib/skillStoreRefresh.js";
import { refreshWorkspacePluginCapabilitiesAfterRemoteSync } from "@/lib/remotePluginSyncRefresh.js";
import { useMcpStore } from "@/store/mcpStore.js";
import { useConfirmDialog } from "@/hooks/useConfirmDialog.js";
import type { RemoteTarget } from "@zcode/shared";

export type { WorkspaceHeaderState, WorkspaceHeaderTitleSectionProps };
export {
  WorkspaceHeaderActionSection,
  type WorkspaceHeaderActionSectionProps,
} from "@/WorkspaceHeaderSections/WorkspaceHeaderActionSection.js";

export function shouldShowRemoteSkillSyncAction(params: {
  remoteSessionId?: string | null;
  remoteTarget?: RemoteTarget | null;
  clientMode?: "desktop-continuous" | "web-remote-replayable";
  hasLocalSourceService?: boolean;
}): boolean {
  return shouldShowRemoteSyncActions(params);
}

export function WorkspaceHeaderTitleSection({
  variant,
  readOnlyReason,
  workspaceAbsPath,
  remoteSessionId,
  workspaceIdentity,
  remoteTarget,
  localWorkspacePath,
  projectName,
  activeTaskTitle,
  activeTaskChangeSummary: _activeTaskChangeSummary,
  activeTaskId,
  activeTraceId: _activeTraceId,
  activeSessionId,
  activeTaskProvider,
  resolvedActiveTaskMeta,
  gitSummary,
  gitDirtyFileCount: _gitDirtyFileCount,
  sessionLogPath: _sessionLogPath,
  nativeSessionLogProvider: _nativeSessionLogProvider,
  nativeSessionLogPath: _nativeSessionLogPath,
  nativeSessionLogExists: _nativeSessionLogExists,
  nativeSessionLogLoading: _nativeSessionLogLoading,
  providerWorkspaceConfigPath: _providerWorkspaceConfigPath,
  providerWorkspaceConfigExists: _providerWorkspaceConfigExists,
  providerWorkspaceConfigLoading: _providerWorkspaceConfigLoading,
  reloadSessionPending,
  workspaceHeaderState,
  onRefreshGit,
  onOpenCodeViewer,
  isMacDesktop: _isMacDesktop,
  isMacFullscreen: _isMacFullscreen,
  isWindowsDesktop: _isWindowsDesktop,
  isWebRemoteControl = false,
  selectedEditor: _selectedEditor,
  simplifyForNarrowRemote = false,
  compact = false,
}: WorkspaceHeaderTitleSectionProps) {
  const { intl } = useZCodeIntl();
  const confirmDialog = useConfirmDialog();
  const services = useWorkspaceServices(workspaceAbsPath, remoteSessionId, workspaceIdentity);
  const baseServices = useBaseWorkspaceServices();
  const removeTaskState = useZCodeSessionStore((state) => state.removeTaskState);
  const upsertOptimisticTaskListItem = useZCodeSessionStore(
    (state) => state.upsertOptimisticTaskListItem,
  );
  const removeOptimisticTaskListItem = useZCodeSessionStore(
    (state) => state.removeOptimisticTaskListItem,
  );
  const setTaskUnreadIndicator = useZCodeSessionStore((state) => state.setTaskUnreadIndicator);
  const [taskMenuOpen, setTaskMenuOpen] = useState(false);
  const [workspaceContextOpen, setWorkspaceContextOpen] = useState(false);
  const contextPinned = useRef(false);
  const contextSkipFocus = useRef(false);
  const contextTrigger = useRef<HTMLButtonElement>(null);
  const contextContent = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!workspaceContextOpen) return;
    const move = (event: PointerEvent) => {
      if (event.pointerType === "touch" || contextPinned.current) return;
      const trigger = contextTrigger.current;
      const panel = contextContent.current;
      if (!trigger || !panel) return;
      if (
        event.target instanceof Node &&
        (trigger.contains(event.target) || panel.contains(event.target))
      )
        return;
      // 斜向移入会先离开小图标；只看 relatedTarget 会在到达面板前关闭。
      // 用按钮到面板近侧边缘的梯形连接命中区，不靠关闭延时或裁切外的伪元素。
      const from = trigger.getBoundingClientRect();
      const to = panel.getBoundingClientRect();
      const below = to.top >= from.bottom;
      const startY = below ? from.top : from.bottom;
      const endY = below ? to.top : to.bottom;
      const ratio = (event.clientY - startY) / (endY - startY);
      if (ratio >= 0 && ratio <= 1) {
        const left = from.left + (to.left - from.left) * ratio;
        const right = from.right + (to.right - from.right) * ratio;
        if (event.clientX >= left && event.clientX <= right) return;
      }
      setWorkspaceContextOpen(false);
    };
    document.addEventListener("pointermove", move);
    return () => document.removeEventListener("pointermove", move);
  }, [workspaceContextOpen]);
  const [gitContextRevision, setGitContextRevision] = useState(0);
  const actionScope = JSON.stringify([
    workspaceAbsPath,
    workspaceIdentity,
    remoteSessionId,
    activeTaskId,
  ]);
  const [gitAction, setGitAction] = useState<{
    summary: GitRepositorySummary;
    scope: string;
    sequence: number;
  } | null>(null);
  const gitActionSequence = useRef(0);
  useEffect(() => {
    // 切换任务/主机后丢弃旧打开意图，避免返回原任务时重新挂载并弹出旧对话框。
    setGitAction((current) => (current?.scope === actionScope ? current : null));
  }, [actionScope]);
  const directories = useWorkspaceGitDirectories({
    workspacePath: workspaceAbsPath,
    workspaceIdentity,
    remoteSessionId,
    taskId: activeTaskId,
    revision: gitContextRevision,
  });
  useEffect(() => {
    if (workspaceContextOpen) setGitContextRevision((value) => value + 1);
  }, [workspaceContextOpen]);
  const refreshContext = () => {
    setGitContextRevision((value) => value + 1);
    onRefreshGit();
  };
  const [renamingTaskId, setRenamingTaskId] = useState<string | null>(null);
  const [renameDraft, setRenameDraft] = useState("");
  const [remoteSkillSyncOpen, setRemoteSkillSyncOpen] = useState(false);
  const [remoteMcpSyncOpen, setRemoteMcpSyncOpen] = useState(false);
  const [remotePluginSyncOpen, setRemotePluginSyncOpen] = useState(false);
  const renameInputRef = useRef<HTMLInputElement | null>(null);
  const headerWorkspaceTabs = useMemo(
    () => [
      {
        id: `header-${workspaceIdentity?.trim() || workspaceAbsPath}`,
        kind: "workspace" as const,
        workspacePath: workspaceAbsPath,
        label: projectName,
        remoteSessionId,
        workspaceIdentity,
      },
    ],
    [projectName, remoteSessionId, workspaceAbsPath, workspaceIdentity],
  );
  const headerPinnedTaskList = useGlobalTaskList({
    kind: "pinned",
    // Header 常驻渲染，以前为了菜单里的 pin/unpin 文案会在启动时额外拉一份
    // pinned task 列表。只有打开更多菜单时才需要这个成员状态，延迟查询可以减少首屏
    // listTaskList 数量，并通过 useGlobalTaskList 的共享订阅复用 workspace 事件源。
    workspaceTabs: taskMenuOpen && activeTaskId ? headerWorkspaceTabs : [],
    sortBy: "updated",
    searchQuery: "",
    expanded: true,
    collapsedLimit: 20,
  });
  const pinnedTasks = headerPinnedTaskList.items;
  const activeTaskMeta = resolvedActiveTaskMeta ?? null;
  const isPinned = Boolean(
    activeTaskId && pinnedTasks.some((task) => task.taskId === activeTaskId),
  );
  const resolvedTaskActionTaskId = activeTaskMeta?.taskId ?? activeTaskId;
  // 新建任务在第一次写入数据库前没有稳定 taskId。
  // 之前 Header 更多菜单虽然点击后会被回调里的空 id guard 拦住，但 UI 仍显示为可点，
  // 用户会感知成“菜单无响应”；这里只禁用依赖已落库 task 的动作，保留 workspace 级入口。
  const disableTaskTargetActions = !resolvedTaskActionTaskId;
  const taskMenuMembershipLoading =
    taskMenuOpen && Boolean(resolvedTaskActionTaskId) && headerPinnedTaskList.loading;
  const workspaceHeaderProvider = resolveWorkspaceHeaderProvider(
    activeTaskProvider,
    workspaceHeaderState.selectedProvider,
  );
  const menuTaskProvider = activeTaskProvider ?? workspaceHeaderProvider;
  const {
    taskSessionFile,
    taskNativeSessionLogFile,
    providerConfigFile,
    fileManagerLabel,
    handleCopyText,
    handleOpenTaskPathInFileManager,
    handleOpenProviderConfig,
  } = useTaskListItemContextActions({
    workspacePath: workspaceAbsPath,
    remoteSessionId,
    workspaceIdentity,
    taskId: activeTaskId ?? "",
    // 任务日志查询与 Header 当前展示态使用同一个 provider。
    provider: menuTaskProvider,
    intl,
  });
  const remoteWorkspaceHostLabel = remoteTarget
    ? formatRemoteWorkspaceHeaderHostLabel(remoteTarget)
    : null;
  // 远控 tab 只携带身份，bridge 已在身份索引登记；直接读 tab sessionId 会误报断线。
  const attached = useRemoteWorkspaceSessionStore((state) => {
    const sessionId = resolveWorkspaceRemoteSessionId(
      { workspacePath: workspaceAbsPath, workspaceIdentity, remoteSessionId, remoteTarget },
      state,
    );
    return Boolean(sessionId && state.sessionsById[sessionId]?.services);
  });
  // 远控没有 Source 管理服务，设备名称复用窗口目录；精确 Host 身份避免同路径串设备。
  const projectDirectory = useOptionalProjectSelectionDirectory();
  const hostId = remoteHostIdFromWorkspaceIdentity(workspaceIdentity ?? "");
  const directoryTarget = projectDirectory?.directory.hosts.find(
    (host) => host.id === hostId,
  )?.target;
  const projectFacts = useRemoteProjectPresentationFacts(
    workspaceIdentity?.trim() || workspaceAbsPath,
  );
  const presentation = resolveRemoteConnectionPresentation({
    ...(directoryTarget ? { target: directoryTarget } : {}),
    attached,
    ...projectFacts,
  });
  const remoteStatusLabel = presentation.recovery
    ? intl.formatMessage({ id: presentation.recovery.messageId }, presentation.recovery.values)
    : intl.formatMessage({ id: presentation.shortMessageId });
  const workspaceDisplayLabel = formatRemoteWorkspaceDisplayLabel(projectName, remoteTarget);
  const remoteDeviceName =
    formatRemoteDeviceName(remoteTarget ?? directoryTarget ?? undefined, undefined) ??
    intl.formatMessage({ id: "workspaceSidebar.remoteProject" });
  // worktree 任务的头部标识只读当前任务的 worktree 根目录（docs/git/worktree.md §3.7）。
  const managedWorktreeLabel =
    activeTaskMeta?.taskId === activeTaskId
      ? formatWorktreeLabel(intl, activeTaskMeta?.worktreeRoot)
      : null;
  const managedWorktree = managedWorktreeLabel !== null;
  const workspaceContextLabel = managedWorktreeLabel ?? workspaceDisplayLabel;
  const workspaceBranchLabel = gitSummary.isRepository
    ? resolveGitBranchTriggerLabel({
        headRefType: gitSummary.headRefType,
        currentBranchName: gitSummary.branchName,
        detachedLabel: intl.formatMessage({ id: "git.head.detached" }),
        fallbackLabel: intl.formatMessage({ id: "git.branchSwitcher.label" }),
      })
    : null;
  const isRemoteWorkspace = Boolean(
    remoteWorkspaceHostLabel || workspaceIdentity?.trim() || remoteSessionId,
  );
  const showRemoteSkillSyncAction = shouldShowRemoteSkillSyncAction({
    remoteSessionId,
    remoteTarget,
    clientMode: isWebRemoteControl ? "web-remote-replayable" : "desktop-continuous",
    hasLocalSourceService: Boolean(
      baseServices.skillSyncService && baseServices.mcpSyncService && baseServices.pluginSyncService,
    ),
  });
  const workspaceActionLoading = reloadSessionPending;
  const workspaceActionLoadingTitle = intl.formatMessage({
    id: "appHeader.workspaceSessionActionLoading",
  });
  // 新任务草稿还没有稳定 task 作用域，header 再展示 workspace/分支会和空态主文案重复抢焦点。
  // 草稿态继续隐藏上下文入口；已有 task 将工作区与分支收进名称前的图标提示。
  const isDraftNewTask = variant ? variant === "draft" : activeTaskId === null;

  const handleStartRenameTask = () => {
    if (!resolvedTaskActionTaskId) {
      return;
    }
    setRenamingTaskId(resolvedTaskActionTaskId);
    setRenameDraft(activeTaskMeta?.title ?? activeTaskTitle ?? "");
  };

  const handleCancelRenameTask = () => {
    setRenamingTaskId(null);
    setRenameDraft("");
  };

  const buildHeaderTaskSnapshot = (
    fallbackTask: ZCodeTaskMeta,
    overrides?: Partial<ZCodeTaskMeta>,
  ): ZCodeTaskMeta => {
    if (activeTaskMeta) {
      return {
        ...activeTaskMeta,
        ...overrides,
      };
    }

    return {
      ...fallbackTask,
      title: activeTaskTitle ?? fallbackTask.title,
      ...overrides,
    };
  };

  const handleSubmitRenameTask = async () => {
    if (!renamingTaskId) {
      return;
    }

    const normalizedTitle = renameDraft.trim();
    const currentTitle = activeTaskMeta?.title ?? activeTaskTitle ?? "";
    if (normalizedTitle === currentTitle.trim()) {
      handleCancelRenameTask();
      return;
    }

    try {
      const renamedTask = await services.zcodeTaskService.renameTask({
        taskId: renamingTaskId,
        workspacePath: workspaceAbsPath,
        title: normalizedTitle,
        ...(workspaceIdentity ? { workspaceIdentity } : {}),
      });
      upsertOptimisticTaskListItem(workspaceAbsPath, renamedTask, workspaceIdentity);
      if (workspaceIdentity) {
        if (isPinned) {
          useRemotePinnedTaskStore.getState().upsertTask(renamedTask);
        } else {
          useRemoteTimelineTaskStore.getState().upsertTask(renamedTask);
        }
      }
      applyTaskQueryCacheMutation({
        previousTask: buildHeaderTaskSnapshot(renamedTask, {
          title: currentTitle,
        }),
        nextTask: renamedTask,
        previousState: { pinned: isPinned, archived: false },
        nextState: { pinned: isPinned, archived: false },
      });
      handleCancelRenameTask();
    } catch {
      toast(intl.formatMessage({ id: "taskList.renameFailed" }));
    }
  };

  const handleArchiveTask = async () => {
    if (!resolvedTaskActionTaskId) {
      return;
    }

    // Header 更多菜单之前点击“归档任务”会直接执行，
    // 和 Sidebar 的二次确认心智不一致，用户容易在查看菜单时误触归档。
    // 这里统一先走现成 ConfirmDialog，再复用原有归档链路。
    const confirmed = await confirmDialog({
      title: intl.formatMessage({ id: "confirmDialog.taskArchiveTitle" }),
      description: intl.formatMessage(
        { id: "confirmDialog.taskArchiveDescription" },
        {
          taskTitle:
            activeTaskMeta?.title?.trim() ||
            activeTaskTitle?.trim() ||
            intl.formatMessage({ id: "taskList.untitled" }),
        },
      ),
      confirmLabel: intl.formatMessage({ id: "taskList.archive" }),
    });
    if (!confirmed) {
      return;
    }

    handleCancelRenameTask();
    void services.zcodeTaskService
      .archiveTask({
        taskId: resolvedTaskActionTaskId,
        workspacePath: workspaceAbsPath,
        ...(workspaceIdentity ? { workspaceIdentity } : {}),
      })
      .then((meta) => {
        // Header 更多菜单不能只依赖 zcodeTaskMetaMerge：归档后只有旧列表状态被更新。
        // 这里改成和 Sidebar 一样同步清理运行态与 sqlite cache，避免 Header 操作后列表不刷新。
        removeTaskState(workspaceAbsPath, resolvedTaskActionTaskId, workspaceIdentity);
        if (workspaceIdentity) {
          useRemotePinnedTaskStore
            .getState()
            .removeTask(workspaceAbsPath, resolvedTaskActionTaskId, workspaceIdentity);
          useRemoteTimelineTaskStore
            .getState()
            .removeTask(workspaceAbsPath, resolvedTaskActionTaskId, workspaceIdentity);
        }
        applyTaskQueryCacheMutation({
          previousTask: buildHeaderTaskSnapshot(meta),
          nextTask: meta,
          previousState: { pinned: isPinned, archived: false },
          nextState: { pinned: false, archived: true },
        });
      });
  };

  return (
    <div
      className={cn(
        // 标题区必须按内容占宽，不能 flex-1 铺满整条 header。
        // 父级 header 是 drag 区域；如果 no-drag 的标题区铺满剩余空间，mac/Windows 标题栏空白处会无法拖动窗口。
        "flex min-w-0 items-center gap-2 overflow-hidden [app-region:no-drag]",
        simplifyForNarrowRemote && "max-md:gap-1",
      )}
    >
      <TaskRenameDialog
        open={!isDraftNewTask && renamingTaskId !== null}
        value={renameDraft}
        inputRef={renameInputRef}
        intl={intl}
        onOpenChange={(open) => {
          if (!open) {
            handleCancelRenameTask();
          }
        }}
        onChange={setRenameDraft}
        onCancel={handleCancelRenameTask}
        onConfirm={() => {
          void handleSubmitRenameTask();
        }}
      />
      {!isDraftNewTask || isRemoteWorkspace ? (
        <Popover
          open={workspaceContextOpen}
          onOpenChange={(open) => {
            setWorkspaceContextOpen(open);
            if (!open) contextPinned.current = false;
          }}
        >
          <PopoverTrigger asChild>
            <Button
              type="button"
              variant="ghost"
              size={isRemoteWorkspace ? "sm" : compact ? "icon-sm" : "icon-md"}
              className={
                isRemoteWorkspace || managedWorktree
                  ? "min-w-0 gap-1.5 px-1.5 text-foreground-subtle"
                  : undefined
              }
              ref={contextTrigger}
              data-testid={TID_WORKSPACE_PATH}
              data-workspace-abs-path={workspaceAbsPath}
              aria-description={isRemoteWorkspace ? remoteStatusLabel : undefined}
              aria-label={[workspaceContextLabel, workspaceBranchLabel].filter(Boolean).join(" · ")}
              onPointerEnter={(event) => {
                if (event.pointerType !== "touch") setWorkspaceContextOpen(true);
              }}
              onFocus={(event) => {
                if (contextSkipFocus.current) {
                  contextSkipFocus.current = false;
                  return;
                }
                if (event.target.matches(":focus-visible")) setWorkspaceContextOpen(true);
              }}
              onPointerDown={() => {
                contextPinned.current = true;
              }}
              onClick={(event) => {
                event.preventDefault();
                setWorkspaceContextOpen(true);
              }}
            >
              {managedWorktree ? (
                <FolderGit2 className="size-4 text-foreground-subtle" />
              ) : (
                <ProjectFolderIcon
                  rootCount={
                    projectDirectory?.allProjects.find(
                      (project) =>
                        project.id === directories?.projectId &&
                        project.hostId === (hostId ?? "local"),
                    )?.roots.length ??
                    directories?.paths.length ??
                    1
                  }
                  className="size-4 text-foreground-subtle"
                />
              )}
              {/* 顶部按钮只保留图标；ID 在浮层显示，避免挤占任务标题。 */}
              {isRemoteWorkspace ? (
                <>
                  <RemoteConnectionStateIcon presentation={presentation} project />
                  <span data-workspace-device-name="" className="max-w-32 truncate text-ui-sm">
                    {remoteDeviceName}
                  </span>
                </>
              ) : null}
            </Button>
          </PopoverTrigger>
          <PopoverContent
            side="bottom"
            align="start"
            sideOffset={4}
            ref={contextContent}
            data-testid="workspace-git-context"
            data-workspace-header-context-info=""
            className="w-80 max-w-[calc(100vw-1rem)] rounded-xl p-2"
            onOpenAutoFocus={(event) => event.preventDefault()}
            // Esc 会把焦点还给入口；该恢复焦点不能再次触发 hover 打开。
            onCloseAutoFocus={() => {
              contextSkipFocus.current = true;
            }}
            onPointerDownCapture={() => {
              contextPinned.current = true;
            }}
          >
            <ServiceProvider services={services}>
              <div className="max-h-[70vh] overflow-y-auto">
                {isRemoteWorkspace ? (
                  <div className="flex items-center gap-2 border-b border-border/50 px-2 py-2 text-ui-sm text-foreground-subtle">
                    <RemoteConnectionStateIcon presentation={presentation} project />
                    <span>
                      {remoteDeviceName} · {remoteStatusLabel}
                    </span>
                  </div>
                ) : null}
                {!directories ? (
                  <div className="p-2 text-ui-sm text-foreground-subtle">
                    {intl.formatMessage({ id: "common.loading" })}
                  </div>
                ) : directories.error ? (
                  <div role="alert" className="p-2 text-ui-sm text-destructive">
                    {intl.formatMessage({ id: "git.error.title" })}
                  </div>
                ) : (
                  directories.paths.map((path) => (
                    <WorkspaceGitDirectoryGroup
                      key={JSON.stringify([workspaceIdentity, remoteSessionId, activeTaskId, path])}
                      path={path}
                      worktreeId={getDirectoryWorktreeId(path, activeTaskMeta?.worktreeRoot)}
                      workspaceIdentity={workspaceIdentity}
                      remoteSessionId={remoteSessionId}
                      revision={gitContextRevision}
                      onRefresh={refreshContext}
                      onOpenGitAction={(summary) => {
                        setGitAction({
                          summary,
                          scope: actionScope,
                          sequence: ++gitActionSequence.current,
                        });
                        setWorkspaceContextOpen(false);
                        contextPinned.current = false;
                      }}
                      onOpenReview={(source) => {
                        onOpenCodeViewer?.(source);
                        setWorkspaceContextOpen(false);
                        contextPinned.current = false;
                      }}
                    />
                  ))
                )}
                <div className="px-2 pt-2 pb-1 text-ui-sm text-foreground-subtle">
                  <WorkspaceLastActivity
                    task={activeTaskMeta?.taskId === activeTaskId ? activeTaskMeta : null}
                  />
                </div>
              </div>
            </ServiceProvider>
          </PopoverContent>
        </Popover>
      ) : null}
      {gitAction?.scope === actionScope ? (
        <ServiceProvider services={services}>
          <WorkspaceGitActionDialog
            key={gitAction.sequence}
            summary={gitAction.summary}
            workspaceIdentity={workspaceIdentity}
            revision={gitContextRevision}
            onRefresh={refreshContext}
          />
        </ServiceProvider>
      ) : null}
      {!isDraftNewTask ? (
        <h1
          data-testid={TID_WORKSPACE_TITLE}
          className={cn(
            "flex min-w-12 max-w-100 shrink items-center gap-2 truncate font-semibold text-foreground @max-[560px]/workspace-header:max-w-[30vw] @max-[420px]/workspace-header:max-w-[22vw]",
            simplifyForNarrowRemote && "max-md:max-w-[42vw]",
            compact ? "text-[0.92rem]" : "text-ui-base",
          )}
          title={activeTaskTitle}
        >
          <span className="min-w-0 truncate">{activeTaskTitle}</span>
          {/* {activeTaskChangeSummary ? (
          <>
            {activeTaskChangeSummary.added > 0 ? (
              <span className="text-diff-added">
                +{activeTaskChangeSummary.added}
              </span>
            ) : null}
            {activeTaskChangeSummary.removed > 0 ? (
              <span className="text-diff-removed">
                -{activeTaskChangeSummary.removed}
              </span>
            ) : null}
          </>
        ) : null} */}
        </h1>
      ) : null}
      <div className="flex min-w-0 shrink-0 items-center gap-1">
        {!isDraftNewTask ? (
          <DropdownMenu open={taskMenuOpen} onOpenChange={setTaskMenuOpen}>
            <DropdownMenuTrigger asChild>
              <Button
                type="button"
                variant="ghost"
                size={compact ? "icon-sm" : "icon-md"}
                data-testid={TID_WORKSPACE_MORE_BUTTON}
                aria-label={intl.formatMessage({ id: "common.more" })}
              >
                <Ellipsis className="size-4" />
              </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="start" className="w-48">
              {showRemoteSkillSyncAction && remoteTarget ? (
                <>
                  <RemoteSyncMenuItems
                    canSyncSkills
                    canSyncMcp
                    canSyncPlugins
                    onOpenSkillSync={() => setRemoteSkillSyncOpen(true)}
                    onOpenMcpSync={() => setRemoteMcpSyncOpen(true)}
                    onOpenPluginSync={() => setRemotePluginSyncOpen(true)}
                  />
                  <DropdownMenuSeparator />
                </>
              ) : null}
              <TaskActionMenuContent
                intl={intl}
                isPinned={isPinned}
                fileManagerLabel={fileManagerLabel}
                taskSessionFile={taskSessionFile}
                activeSessionId={activeSessionId}
                taskNativeSessionLogFile={taskNativeSessionLogFile}
                providerConfigFile={providerConfigFile}
                disableTaskTargetActions={disableTaskTargetActions || taskMenuMembershipLoading}
                disableTaskActions={Boolean(readOnlyReason)}
                disabledReason={readOnlyReason}
                disablePinTaskAction={taskMenuMembershipLoading}
                hideMobileUnsupportedActions={simplifyForNarrowRemote}
                Item={DropdownMenuItem}
                Separator={DropdownMenuSeparator}
                onTogglePinTask={() => {
                  if (!resolvedTaskActionTaskId) {
                    return;
                  }
                  const optimisticTask = activeTaskMeta ?? null;
                  if (optimisticTask) {
                    // Bugfix: Header 里切换 pin 以前只等 RPC 成功后更新列表缓存，
                    // pinned 区会在请求期间被旧查询结果覆盖。先乐观切换，失败再回滚。
                    if (workspaceIdentity && !isPinned) {
                      useRemotePinnedTaskStore.getState().upsertTask(optimisticTask);
                      useRemoteTimelineTaskStore
                        .getState()
                        .removeTask(workspaceAbsPath, resolvedTaskActionTaskId, workspaceIdentity);
                    }
                    if (workspaceIdentity && isPinned) {
                      useRemotePinnedTaskStore
                        .getState()
                        .removeTask(workspaceAbsPath, resolvedTaskActionTaskId, workspaceIdentity);
                      useRemoteTimelineTaskStore.getState().upsertTask(optimisticTask);
                    }
                    applyTaskQueryCacheMutation({
                      previousTask: optimisticTask,
                      nextTask: optimisticTask,
                      previousState: { pinned: isPinned, archived: false },
                      nextState: { pinned: !isPinned, archived: false },
                    });
                  }
                  void services.zcodeTaskService
                    .setTaskPinned({
                      taskId: resolvedTaskActionTaskId,
                      workspacePath: workspaceAbsPath,
                      pinned: !isPinned,
                      ...(workspaceIdentity ? { workspaceIdentity } : {}),
                    })
                    .then((meta) => {
                      removeOptimisticTaskListItem(
                        workspaceAbsPath,
                        resolvedTaskActionTaskId,
                        workspaceIdentity,
                      );
                      if (workspaceIdentity && !isPinned) {
                        useRemotePinnedTaskStore.getState().upsertTask(meta);
                        useRemoteTimelineTaskStore
                          .getState()
                          .removeTask(
                            workspaceAbsPath,
                            resolvedTaskActionTaskId,
                            workspaceIdentity,
                          );
                      }
                      if (workspaceIdentity && isPinned) {
                        useRemotePinnedTaskStore
                          .getState()
                          .removeTask(
                            workspaceAbsPath,
                            resolvedTaskActionTaskId,
                            workspaceIdentity,
                          );
                        useRemoteTimelineTaskStore.getState().upsertTask(meta);
                      }
                      applyTaskQueryCacheMutation({
                        previousTask: buildHeaderTaskSnapshot(meta),
                        nextTask: meta,
                        previousState: { pinned: !isPinned, archived: false },
                        nextState: { pinned: !isPinned, archived: false },
                      });
                    })
                    .catch(() => {
                      if (optimisticTask) {
                        if (workspaceIdentity && !isPinned) {
                          useRemotePinnedTaskStore
                            .getState()
                            .removeTask(
                              workspaceAbsPath,
                              resolvedTaskActionTaskId,
                              workspaceIdentity,
                            );
                          useRemoteTimelineTaskStore.getState().upsertTask(optimisticTask);
                        }
                        if (workspaceIdentity && isPinned) {
                          useRemotePinnedTaskStore.getState().upsertTask(optimisticTask);
                          useRemoteTimelineTaskStore
                            .getState()
                            .removeTask(
                              workspaceAbsPath,
                              resolvedTaskActionTaskId,
                              workspaceIdentity,
                            );
                        }
                        applyTaskQueryCacheMutation({
                          previousTask: optimisticTask,
                          nextTask: optimisticTask,
                          previousState: { pinned: !isPinned, archived: false },
                          nextState: { pinned: isPinned, archived: false },
                        });
                      }
                      toast(intl.formatMessage({ id: "taskList.pinFailed" }));
                    });
                }}
                onStartRenameTask={handleStartRenameTask}
                onMarkTaskAsUnread={() => {
                  if (!resolvedTaskActionTaskId) {
                    return;
                  }
                  void services.zcodeTaskService
                    .setTaskUnread({
                      taskId: resolvedTaskActionTaskId,
                      workspacePath: workspaceAbsPath,
                      unread: true,
                      ...(workspaceIdentity ? { workspaceIdentity } : {}),
                    })
                    .then((meta) => {
                      setTaskUnreadIndicator(
                        workspaceAbsPath,
                        resolvedTaskActionTaskId,
                        true,
                        workspaceIdentity,
                      );
                      upsertOptimisticTaskListItem(workspaceAbsPath, meta, workspaceIdentity);
                      if (workspaceIdentity) {
                        if (isPinned) {
                          useRemotePinnedTaskStore.getState().upsertTask(meta);
                        } else {
                          useRemoteTimelineTaskStore.getState().upsertTask(meta);
                        }
                      }
                      applyTaskQueryCacheMutation({
                        previousTask: buildHeaderTaskSnapshot(meta),
                        nextTask: meta,
                        previousState: { pinned: isPinned, archived: false },
                        nextState: { pinned: isPinned, archived: false },
                      });
                    });
                }}
                onArchiveTask={() => {
                  void handleArchiveTask();
                }}
                onOpenTaskPathInFileManager={() => {
                  void handleOpenTaskPathInFileManager();
                }}
                onCopyWorkspacePath={() => {
                  void handleCopyText(
                    intl.formatMessage({ id: "appHeader.copyPath" }),
                    workspaceAbsPath,
                  );
                }}
                onCopyTaskPath={() => {
                  void handleCopyText(
                    intl.formatMessage({ id: "appHeader.copyTaskPath" }),
                    taskSessionFile.path,
                  );
                }}
                onCopyTaskLogPath={() => {
                  void handleCopyText(
                    intl.formatMessage({ id: "appHeader.copyLogPath" }),
                    taskNativeSessionLogFile.path,
                  );
                }}
                onCopySessionId={() => {
                  void handleCopyText(
                    intl.formatMessage({ id: "appHeader.copySessionId" }),
                    activeSessionId,
                  );
                }}
                onViewModelTrajectory={
                  resolvedTaskActionTaskId
                    ? () => {
                        useModelTrajectoryStore.getState().requestOpen({
                          taskId: resolvedTaskActionTaskId,
                          workspaceKey: workspaceIdentity?.trim() || workspaceAbsPath,
                          title: activeTaskMeta?.title ?? null,
                        });
                      }
                    : undefined
                }
                onOpenProviderConfig={() => {
                  void handleOpenProviderConfig();
                }}
              />
            </DropdownMenuContent>
          </DropdownMenu>
        ) : null}
        <RemoteSyncDialogs
          canSyncSkills={showRemoteSkillSyncAction}
          canSyncMcp={showRemoteSkillSyncAction}
          canSyncPlugins={showRemoteSkillSyncAction}
          skillOpen={remoteSkillSyncOpen}
          mcpOpen={remoteMcpSyncOpen}
          pluginOpen={remotePluginSyncOpen}
          onSkillOpenChange={setRemoteSkillSyncOpen}
          onMcpOpenChange={setRemoteMcpSyncOpen}
          onPluginOpenChange={setRemotePluginSyncOpen}
          localSkillSyncService={baseServices.skillSyncService}
          remoteSkillSyncService={services.skillSyncService}
          localMcpSyncService={baseServices.mcpSyncService}
          remoteMcpSyncService={services.mcpSyncService}
          localPluginSyncService={baseServices.pluginSyncService}
          remotePluginSyncService={services.pluginSyncService}
          localZCodeAgentService={baseServices.zcodeAgentService}
          remoteZCodeAgentService={services.zcodeAgentService}
          remoteTarget={remoteTarget}
          skillWorkspacePath={workspaceAbsPath}
          mcpWorkspacePath={workspaceAbsPath}
          pluginWorkspacePath={workspaceAbsPath}
          pluginLocalWorkspacePath={localWorkspacePath}
          mcpLocalWorkspacePath={localWorkspacePath}
          workspaceIdentity={workspaceIdentity}
          onSkillsSynced={async () => {
            await invalidateDeferredDraftSessionForSkillChange({
              zcodeSessionService: services.zcodeSessionService,
              workspacePath: workspaceAbsPath,
              workspaceIdentity,
              reason: "header-remote-skill-sync",
            });
            await refreshSharedSkillStoreForWorkspace({
              workspacePath: workspaceAbsPath,
              workspaceIdentity,
              skillsService: services.skillsService,
            });
          }}
          onMcpSynced={async () => {
            await useMcpStore
              .getState()
              .ensureLoadedForWorkspace(
                workspaceAbsPath,
                services.mcpSyncService,
                workspaceIdentity,
              );
          }}
          onPluginsSynced={async () => {
            await refreshWorkspacePluginCapabilitiesAfterRemoteSync({
              commandsService: services.commandsService,
              mcpSyncService: services.mcpSyncService,
              reason: "header-remote-plugin-sync",
              skillsService: services.skillsService,
              workspaceIdentity,
              workspacePath: workspaceAbsPath,
              zcodeAgentService: services.zcodeAgentService,
              zcodeSessionService: services.zcodeSessionService,
            });
          }}
        />
        {!isDraftNewTask && workspaceActionLoading ? (
          <ControlHintTooltip
            title={workspaceActionLoadingTitle}
            side="bottom"
            align="start"
            className="max-w-84 items-start px-2 py-1.5"
          >
            <span
              role="img"
              aria-label={workspaceActionLoadingTitle}
              className={cn(
                "inline-flex items-center justify-center rounded-full text-foreground-subtle",
                compact ? "size-6" : "size-7",
              )}
            >
              <LoaderCircle className={cn("animate-spin", compact ? "size-3.5" : "size-4")} />
            </span>
          </ControlHintTooltip>
        ) : null}
      </div>
    </div>
  );
}
