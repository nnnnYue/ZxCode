/**
 * web-selfhosted-relay 对外契约：自部署 relay 手机入口（`/?remote=<grantId>`）的
 * 移动壳接线、失效精确文案与断线恢复状态机。产品契约见 packages/relay/SPEC.md §3.6。
 *
 * 调用方（packages/web/src/main.tsx bootstrapWebApp）只需提供渲染口与连接端口；
 * 状态机、switcher 适配、任务列表合成本模块私有。
 */
import type { ReactNode } from "react";
import { connectViaWebSocket } from "@zcode/client";
import type { IPlatformService, WebRemoteControlFailure } from "@zcode/shared";
import type { WebRemoteControlTerminalTransportState as UiTransportState } from "@zcode/ui";

/** 自部署管道的 V4 services（web 包不直依赖 @zcode/services，从 client 连接结果推导）。 */
export type SelfHostedServices = Awaited<ReturnType<typeof connectViaWebSocket>>;

/** grant bootstrap 提供的工作区事实（relay 端点只读返回，缺 identity 表示本地工作区）。 */
export interface SelfHostedRelayGrantFacts {
  workspacePath: string;
  workspaceIdentity?: string;
  workspaceKey: string;
}

/** 手机端断线恢复状态机的渲染/连接端口；main.tsx 注入，模块内不做任何直接 DOM/网络假设。 */
export interface SelfHostedRelayFlowDeps {
  /** React root 渲染口：失败屏、加载态与移动壳共用同一挂载点。 */
  render(node: ReactNode): void;
  renderFailure(failure: WebRemoteControlFailure): void;
  renderLoading(state: UiTransportState): void;
  /** 模块级 transport store（@zcode/ui）：驱动已挂载壳的重连 banner，无需重渲染。 */
  setTransportState(state: UiTransportState): void;
  createPlatform(): IPlatformService;
  /** 建立 /ws/remote/<grant> 的 V4 连接；onClose 在 socket 断开时触发（含未 ready 的失败）。 */
  connect(wsUrl: string, options: { onClose: () => void }): Promise<SelfHostedServices>;
}

export type { UiTransportState };
