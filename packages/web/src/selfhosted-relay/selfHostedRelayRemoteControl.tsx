/**
 * 自部署 relay 手机端入口（`/?remote=<grantId>`）：移动壳接线 + 失效精确文案 + 断线恢复状态机。
 *
 * 与 external relay（上游 pairing，`bootstrapExternalRelayWebRemoteControl`）的区别：
 * 自部署管道是一条裸字节管道（/ws/remote/<grant> → 桌面 Host ChannelServer），没有
 * workspace-bridge/terminal-transport 协议面，因此 switcher 与恢复状态机直接建立在
 * `connectViaWebSocket` 返回的 V4 services 之上。产品契约见 packages/relay/SPEC.md §3.6。
 *
 * 状态机（唯一 owner，本模块）：
 *   probe(失效→终态) → connecting → paired
 *   paired --WS close--> reconnecting（旧页面保留保草稿，模块级 transport store 驱动重连 banner）
 *   reconnecting --probe 404--> session-expired 终态
 *   reconnecting --退避重连成功--> paired（重挂 Root，replayable snapshot 恢复对话）
 */
import {
  AppErrorBoundary,
  Root,
  ZCodeIntlProvider,
  type WebRemoteControlWorkspaceSwitcherApi,
} from "@zcode/ui";
import type {
  WebRemoteControlFailure,
  WebRemoteControlFailureReason,
  WebRemoteControlTaskTarget,
  WebRemoteControlWorkspaceListResult,
} from "@zcode/shared";
import type {
  SelfHostedRelayFlowDeps,
  SelfHostedRelayGrantFacts,
  SelfHostedServices,
} from "./contract.js";

export type {
  SelfHostedRelayFlowDeps,
  SelfHostedRelayGrantFacts,
  SelfHostedServices,
} from "./contract.js";

const RECONNECT_INITIAL_DELAY_MS = 1_000;
const RECONNECT_MAX_DELAY_MS = 30_000;
const PROBE_TIMEOUT_MS = 8_000;
const MOBILE_VIEW_STATE_STORAGE_PREFIX = "zcode-selfhosted-mobile-view-state:v1:";

type RemoteGrantProbeOutcome =
  | { outcome: "ok"; facts: SelfHostedRelayGrantFacts }
  /** grant 未知/过期（relay 重启、闲置超时）：终态，重试无意义。 */
  | { outcome: "invalid" }
  /** relay 不可达（网络抖动/桌面离线 503）：可重试，重连状态机继续。 */
  | { outcome: "unreachable" };

interface RemoteGrantBootstrapResponse {
  workspacePath?: string;
  workspaceIdentity?: string;
  workspaceKey?: string;
}

/**
 * probe bootstrap 定性链接有效性。它是重连状态机里链接有效性的唯一事实源：
 * WS 升级失败（401/503）在浏览器侧拿不到响应体，只能靠这个 HTTP 端点分类。
 */
async function probeRemoteGrant(grantId: string): Promise<RemoteGrantProbeOutcome> {
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), PROBE_TIMEOUT_MS);
  try {
    const response = await fetch(`/api/remote/bootstrap/${encodeURIComponent(grantId)}`, {
      cache: "no-store",
      signal: controller.signal,
    });
    if (response.status === 404) {
      return { outcome: "invalid" };
    }
    if (!response.ok) {
      return { outcome: "unreachable" };
    }
    const payload = (await response.json()) as RemoteGrantBootstrapResponse;
    const workspacePath = payload.workspacePath?.trim();
    const workspaceKey = payload.workspaceKey?.trim() || workspacePath;
    if (!workspacePath || !workspaceKey) {
      // grant 存在但 facts 残缺：按失效处理，避免壳挂到未知工作区。
      return { outcome: "invalid" };
    }
    const workspaceIdentity = payload.workspaceIdentity?.trim();
    return {
      outcome: "ok",
      facts: {
        workspacePath,
        workspaceKey,
        ...(workspaceIdentity ? { workspaceIdentity } : {}),
      },
    };
  } catch {
    return { outcome: "unreachable" };
  } finally {
    clearTimeout(timeout);
  }
}

function getWorkspaceLabel(workspacePath: string): string {
  return workspacePath.split(/[\\/]/u).filter(Boolean).at(-1) ?? workspacePath;
}

function toSelfHostedFailure(
  reason: WebRemoteControlFailureReason,
  message?: string,
): WebRemoteControlFailure {
  return { reason, ...(message ? { message } : {}) };
}

/** switcher 的模块内扩展：任务索引事件驱动的列表刷新（不进公开契约）。 */
type SelfHostedSwitcher = WebRemoteControlWorkspaceSwitcherApi & {
  notifyTaskListChanged(): Promise<void>;
};

/**
 * 单工作区 switcher：grant 绑定的工作区常驻 bridge（Root 直接挂在它的 V4 services 上），
 * switchWorkspace/startDraft/reconnectWorkspace 是薄 no-op；任务面走 task service（SPEC §3.6）。
 */
function createSelfHostedWorkspaceSwitcher(params: {
  getFacts(): SelfHostedRelayGrantFacts;
  getServices(): SelfHostedServices;
  getActiveTaskId(): string | undefined;
  setActiveTaskId(taskId: string | undefined): void;
}): SelfHostedSwitcher {
  const listeners = new Set<(result: WebRemoteControlWorkspaceListResult) => void>();
  let listGeneration = 0;

  const buildList = async (): Promise<WebRemoteControlWorkspaceListResult> => {
    const facts = params.getFacts();
    const services = params.getServices();
    const result = await services.zcodeTaskService.listTaskList({
      kind: "all",
      workspaceScopes: [
        {
          workspacePath: facts.workspacePath,
          ...(facts.workspaceIdentity ? { workspaceIdentity: facts.workspaceIdentity } : {}),
        },
      ],
      sortBy: "updated",
    });
    const tasks: WebRemoteControlTaskTarget[] = result.items.map((item) => ({
      taskId: item.taskId,
      title: item.title,
      workspacePath: item.workspacePath,
      ...(item.workspaceIdentity ? { workspaceIdentity: item.workspaceIdentity } : {}),
      workspaceLabel: getWorkspaceLabel(facts.workspacePath),
      workspaceKind: "local" as const,
      createdAt: item.createdAt,
      updatedAt: item.updatedAt,
      ...(item.provider ? { provider: item.provider } : {}),
      ...(item.unreadAt ? { unreadAt: item.unreadAt } : {}),
      ...(item.status
        ? {
            displayStatus:
              item.status === "running"
                ? "running"
                : item.status === "error"
                  ? "error"
                  : "completed",
          }
        : {}),
    }));
    const workspaceKey = resolveGrantWorkspaceKey(facts);
    return {
      workspaces: [
        {
          workspacePath: facts.workspacePath,
          ...(facts.workspaceIdentity ? { workspaceIdentity: facts.workspaceIdentity } : {}),
          label: getWorkspaceLabel(facts.workspacePath),
          kind: "local",
          connectionState: "connected",
        },
      ],
      tasks,
      activeWorkspaceKey: workspaceKey,
      activeTaskId: params.getActiveTaskId(),
    };
  };

  const notifyListeners = async (): Promise<void> => {
    const myGeneration = ++listGeneration;
    try {
      const result = await buildList();
      if (myGeneration !== listGeneration) return;
      for (const listener of listeners) {
        listener(result);
      }
    } catch {
      // 任务列表刷新失败保旧值：首页等待下一次事件重试，不打断手机端浏览。
    }
  };

  return {
    listWorkspaces: buildList,
    onWorkspaceListUpdated(listener) {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
    async switchWorkspace(targetKey) {
      // v1 单工作区：grant 绑定的工作区常驻，其他 key 一律拒绝（SPEC §3.6）。
      if (targetKey !== resolveGrantWorkspaceKey(params.getFacts())) {
        throw new Error("Self-hosted relay grant is bound to a single workspace.");
      }
    },
    async startDraft() {
      // 工作区常驻 bridge：草稿即当前聊天页 composer，导航由壳内部完成（SPEC §3.6）。
    },
    async reconnectWorkspace() {
      // 恢复 owner 是外层状态机（probe + 重挂 Root），这里不做第二套恢复路径。
    },
    async updateMobileViewState(_workspaceKey, taskId) {
      params.setActiveTaskId(taskId);
      persistMobileViewStateByFacts(params.getFacts(), taskId);
    },
    notifyTaskListChanged: notifyListeners,
  };
}

function resolveGrantWorkspaceKey(facts: SelfHostedRelayGrantFacts): string {
  return facts.workspaceIdentity?.trim() || facts.workspacePath;
}

function persistMobileViewStateByFacts(facts: SelfHostedRelayGrantFacts, taskId?: string): void {
  try {
    window.localStorage.setItem(
      `${MOBILE_VIEW_STATE_STORAGE_PREFIX}${resolveGrantWorkspaceKey(facts)}`,
      JSON.stringify({ activeTaskId: taskId, updatedAt: Date.now() }),
    );
  } catch {
    // localStorage 不可用（iOS 隐私模式等）：视图状态退化为本会话内存态。
  }
}

function readPersistedMobileViewStateByFacts(facts: SelfHostedRelayGrantFacts): string | undefined {
  try {
    const raw = window.localStorage.getItem(
      `${MOBILE_VIEW_STATE_STORAGE_PREFIX}${resolveGrantWorkspaceKey(facts)}`,
    );
    if (!raw) return undefined;
    const parsed = JSON.parse(raw) as { activeTaskId?: string };
    return parsed.activeTaskId?.trim() || undefined;
  } catch {
    return undefined;
  }
}

export async function bootstrapSelfHostedRelayRemoteControl(
  deps: SelfHostedRelayFlowDeps,
  grantId: string,
): Promise<void> {
  const trimmedGrantId = grantId.trim();
  const wsUrl = `${window.location.protocol === "https:" ? "wss:" : "ws:"}//${window.location.host}/ws/remote/${encodeURIComponent(trimmedGrantId)}`;

  let generation = 0;
  let disposed = false;
  let retryDelayMs = RECONNECT_INITIAL_DELAY_MS;
  let retryTimer: ReturnType<typeof setTimeout> | null = null;
  let currentServices: SelfHostedServices | null = null;
  let workspaceEventDisposer: { dispose(): void } | null = null;
  let grantFacts: SelfHostedRelayGrantFacts | undefined;
  let activeTaskId: string | undefined;

  const failureTerminal = (failure: WebRemoteControlFailure): void => {
    disposed = true;
    generation += 1;
    if (retryTimer) {
      clearTimeout(retryTimer);
      retryTimer = null;
    }
    deps.setTransportState("error");
    deps.renderFailure(failure);
  };

  const switcher = createSelfHostedWorkspaceSwitcher({
    getFacts: () => {
      if (!grantFacts) {
        throw new Error("Self-hosted relay grant facts are not ready yet.");
      }
      return grantFacts;
    },
    getServices: () => {
      if (!currentServices) {
        throw new Error("Self-hosted relay services are not connected yet.");
      }
      return currentServices;
    },
    getActiveTaskId: () => activeTaskId,
    setActiveTaskId(taskId) {
      activeTaskId = taskId;
    },
  });

  const scheduleReconnect = (): void => {
    if (disposed || retryTimer) return;
    const delay = retryDelayMs;
    retryDelayMs = Math.min(retryDelayMs * 2, RECONNECT_MAX_DELAY_MS);
    retryTimer = setTimeout(() => {
      retryTimer = null;
      void reconnectAttempt();
    }, delay);
  };

  const reconnectAttempt = async (): Promise<void> => {
    if (disposed) return;
    // 每次重试前 probe 定性：链接失效不再空转重试（方案 3）；probe 成功顺带补齐 grant facts。
    const probe = await probeRemoteGrant(trimmedGrantId);
    if (disposed) return;
    if (probe.outcome === "invalid") {
      failureTerminal(toSelfHostedFailure("session-expired"));
      return;
    }
    if (probe.outcome === "ok" && !grantFacts) {
      grantFacts = probe.facts;
      activeTaskId = readPersistedMobileViewStateByFacts(grantFacts);
    }
    await connectAttempt();
  };

  const connectAttempt = async (): Promise<void> => {
    if (disposed || !grantFacts) return;
    const myGeneration = ++generation;
    try {
      const services = await deps.connect(wsUrl, {
        onClose: () => {
          // 陈旧代际的 close（重连成功后旧 socket 才断）不触发状态机。
          if (disposed || myGeneration !== generation) return;
          handleSocketClosed();
        },
      });
      if (disposed || myGeneration !== generation) return;
      currentServices = services;
      retryDelayMs = RECONNECT_INITIAL_DELAY_MS;
      mountShell(services, myGeneration);
    } catch {
      // 连接失败（桌面离线/网络断开）：旧页面保留，退避重试；分类由下次 probe 完成。
      if (disposed || myGeneration !== generation) return;
      scheduleReconnect();
    }
  };

  const handleSocketClosed = (): void => {
    deps.setTransportState("reconnecting");
    scheduleReconnect();
  };

  const mountShell = (services: SelfHostedServices, shellGeneration: number): void => {
    // grantFacts 在 connectAttempt 前已就绪（probe 成功才进入连接）。
    const facts = grantFacts as SelfHostedRelayGrantFacts;
    // 事件订阅绑定当前 services 的 RPC 通道：重连后旧通道已死，必须换订。
    workspaceEventDisposer?.dispose();
    workspaceEventDisposer = services.zcodeTaskService.onDynamicWorkspaceEvent({
      workspacePath: facts.workspacePath,
      ...(facts.workspaceIdentity ? { workspaceIdentity: facts.workspaceIdentity } : {}),
    })((event) => {
      if (event.type === "workspace_task_list_changed") {
        void switcher.notifyTaskListChanged();
      }
    });

    deps.setTransportState("paired");
    deps.render(
      <AppErrorBoundary key={`selfhosted-${shellGeneration}`}>
        <ZCodeIntlProvider
          settingService={services.settingService}
          broadcastService={services.broadcastService}
          preferSettingServiceLocale
        >
          <Root
            key={`selfhosted-root-${shellGeneration}`}
            services={services}
            platform={deps.createPlatform()}
            initialWorkspaceAbsPath={facts.workspacePath}
            initialWorkspaceIdentity={facts.workspaceIdentity}
            initialTaskId={activeTaskId}
            restoreSession={false}
            allowOpenWorkspace={false}
            preferDirectoryBrowser
            supportsEmbeddedBrowser={false}
            allowRemoteWorkspace={false}
            webRemoteControlWorkspaceSwitcher={switcher}
          />
        </ZCodeIntlProvider>
      </AppErrorBoundary>,
    );
  };

  // ── 启动：先 probe 定性，失效立即终态（方案 3 的精确文案）。 ──
  const firstProbe = await probeRemoteGrant(trimmedGrantId);
  if (firstProbe.outcome === "invalid") {
    failureTerminal(toSelfHostedFailure("session-expired"));
    return;
  }
  deps.renderLoading("connecting");
  deps.setTransportState("connecting");
  if (firstProbe.outcome === "ok") {
    grantFacts = firstProbe.facts;
    activeTaskId = readPersistedMobileViewStateByFacts(grantFacts);
    await connectAttempt();
  } else {
    // relay 暂不可达：进状态机，由 probe 重试补齐 facts 并连接。
    scheduleReconnect();
  }
}
