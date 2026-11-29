/**
 * web-selfhosted-relay 标准调用示例：agent 靠模仿写代码，这里放的就是该模仿的那份。
 * 真实接线见 packages/web/src/main.tsx 的 selfHostedRelayFlowDeps。
 */
import { connectViaWebSocket } from "@zcode/client";
import { setWebRemoteControlTerminalTransportState } from "@zcode/ui";
import { bootstrapSelfHostedRelayRemoteControl, type SelfHostedRelayFlowDeps } from "./index.js";

export function exampleBootstrapSelfHostedRelay(
  grantId: string,
  deps: Omit<SelfHostedRelayFlowDeps, "connect" | "setTransportState">,
): Promise<void> {
  const flowDeps: SelfHostedRelayFlowDeps = {
    ...deps,
    // 连接端口：/ws/remote/<grant> 的 V4 字节管道（relay 只转发，不解析 RPC）。
    connect: (wsUrl, options) => connectViaWebSocket(wsUrl, options),
    // 断线 banner 走 @zcode/ui 的模块级 transport store，已挂载壳无需重渲染即可响应。
    setTransportState: setWebRemoteControlTerminalTransportState,
  };
  // 入口不幂等：单页面只调用一次；终态（grant 失效失败屏）或持续运行（移动壳已挂载）后返回。
  return bootstrapSelfHostedRelayRemoteControl(flowDeps, grantId);
}
