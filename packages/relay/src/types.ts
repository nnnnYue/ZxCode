import type { WebSocket as NodeWebSocket } from "ws";
import type { RelayAttachTarget } from "@zcode/shared/zcode-relay-protocol";
import type { PendingPipeSide } from "./pipe.js";

export interface RelayHttpServerOptions {
  /** 监听地址；公网部署默认 0.0.0.0。 */
  host?: string;
  /** 监听端口；0 表示随机分配（测试用）。 */
  port?: number;
  /** deployment token；设置后 /ws/host-control 必须携带 Bearer token。 */
  token?: string;
  /** 手机静态页面根目录（packages/web 构建产物）；缺省时 GET / 返回引导页。 */
  webRoot?: string;
  /** grant 未使用有效期上限；缺省 Infinity = 长期有效（无时间上限）。 */
  grantTtlMs?: number;
  /** grant 首次接入后的闲置有效期上限；缺省 Infinity = 长期有效。 */
  grantActiveIdleTtlMs?: number;
  /**
   * grant 落盘文件（重启后链接仍有效的持久化存储）。缺省/undefined = 不持久化。
   * 文件内容是长期凭证（grant payload + deviceId），部署方需自行保证其安全。
   */
  grantStateFile?: string;
  ticketTtlMs?: number;
  attachWaitDesktopTimeoutMs?: number;
  controlReapAfterMs?: number;
  now?: () => number;
  logger?: Pick<Console, "info" | "warn" | "error">;
}

export interface RelayHttpServer {
  host: string;
  port: number;
  close: () => Promise<void>;
}

/**
 * grant payload：attach target 之外必须携带签发桌面的 deviceId。
 * 手机接入时 relay 据此把 attach request 只路由给签发桌面（多桌面隔离的核心依据）。
 */
export interface RelayGrantPayload {
  target: RelayAttachTarget;
  deviceId: string;
}

export interface PendingRemote {
  ws: NodeWebSocket;
  /** 桌面回连超时定时器；配对成功或提前失败时清理。 */
  timeout: ReturnType<typeof setTimeout>;
  /** 配对前的字节缓存侧：手机先到的握手帧在这里等桌面回连。 */
  side: PendingPipeSide;
  /** 该手机连接要 attach 到的桌面（来自 grant 签发盖章）；桌面掉线时只收口自己的 pending。 */
  deviceId: string;
}

export type RelayEnv = {
  Variables: {
    /** upgrade middleware 已校验的 grant payload（target + 签发 deviceId）。 */
    resolvedGrant: RelayGrantPayload;
  };
};
