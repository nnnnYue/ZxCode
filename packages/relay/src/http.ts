import { timingSafeEqual } from "node:crypto";
import { serve } from "@hono/node-server";
import { createNodeWebSocket } from "@hono/node-ws";
import { Hono } from "hono";
import type { WebSocket as NodeWebSocket } from "ws";
import {
  RELAY_ATTACH_TICKET_TTL_MS,
  RELAY_ATTACH_WAIT_DESKTOP_TIMEOUT_MS,
  RELAY_CONTROL_HEARTBEAT_REAP_AFTER_MS,
  RELAY_REMOTE_CLOSE_REASONS,
  ZXCODE_RELAY_PROTOCOL_VERSION,
  relayControlHelloSchema,
  relayHeartbeatSchema,
  relayIssueGrantRequestSchema,
  relayPresenceUpdateSchema,
  relayAttachResultSchema,
} from "@zcode/shared/zcode-relay-protocol";
import { SERVER_REMOTE_PROTOCOL_VERSION, type ServerRemoteInfo } from "@zcode/shared";
import { createOneTimeTicketStore, readPersistedGrants, writePersistedGrants } from "./grantStore.js";
import { connectPipedSides, createPendingPipeSide, type PendingPipeSide } from "./pipe.js";
import { registerRelayStaticRoute } from "./staticFiles.js";
import type { PendingRemote, RelayEnv, RelayGrantPayload } from "./types.js";
import type { RelayHttpServer, RelayHttpServerOptions } from "./types.js";

export type { RelayHttpServer, RelayHttpServerOptions } from "./types.js";

const WEBSOCKET_DRAIN_TIMEOUT_MS = 250;

function tokenEquals(presented: string, expected: string): boolean {
  const a = Buffer.from(presented, "utf8");
  const b = Buffer.from(expected, "utf8");
  if (a.length === 0 || a.length !== b.length) return false;
  return timingSafeEqual(a, b);
}

export async function createRelayHttpServer(
  options: RelayHttpServerOptions = {},
): Promise<RelayHttpServer> {
  const logger = options.logger ?? console;
  const now = options.now ?? Date.now;
  const host = options.host ?? "0.0.0.0";
  // grant 的 payload = 签发桌面声明的 attach target + 签发连接的 deviceId：
  // 手机消费 grant 后，relay 按 deviceId 把 attach request 只路由给签发桌面，
  // 自己不猜测、不改写 target（多桌面隔离的依据）。
  // 链接长期有效（产品决策：无未使用/闲置超时）；grantTtlMs/grantActiveIdleTtlMs
  // 是部署方自设的上限（Infinity = 不设限）。
  const grants = createOneTimeTicketStore<RelayGrantPayload>({
    ttlMs: options.grantTtlMs ?? Number.POSITIVE_INFINITY,
    now,
  });
  const grantActiveIdleTtlMs = options.grantActiveIdleTtlMs ?? Number.POSITIVE_INFINITY;
  if (options.grantStateFile) {
    const persisted = await readPersistedGrants(options.grantStateFile);
    for (const grant of persisted) {
      grants.restore(grant.id, grant.payload, grant.expiresAt);
    }
    if (persisted.length > 0) {
      logger.info(`[relay] restored ${persisted.length} grant(s) from ${options.grantStateFile}`);
    }
  }
  // 落盘写回串行化：grant 签发虽低频，但连续签发时避免并发写同一 tmp 文件。
  let persistChain: Promise<void> = Promise.resolve();
  const persistGrantsState = (): void => {
    if (!options.grantStateFile) return;
    persistChain = persistChain
      .then(() => writePersistedGrants(options.grantStateFile as string, grants.snapshot()))
      .catch((error: unknown) => {
        logger.warn("[relay] persist grants failed:", error);
      });
  };
  const tickets = createOneTimeTicketStore<null>({
    ttlMs: options.ticketTtlMs ?? RELAY_ATTACH_TICKET_TTL_MS,
    now,
  });
  const attachWaitTimeoutMs =
    options.attachWaitDesktopTimeoutMs ?? RELAY_ATTACH_WAIT_DESKTOP_TIMEOUT_MS;
  const controlReapAfterMs = options.controlReapAfterMs ?? RELAY_CONTROL_HEARTBEAT_REAP_AFTER_MS;

  const app = new Hono<RelayEnv>();
  const { injectWebSocket, upgradeWebSocket, wss } = createNodeWebSocket({
    app,
  });

  /** 桌面控制连接注册表：多桌面按 deviceId 并存，同 deviceId 的新连接顶替旧连接（桌面重启自愈）。 */
  const controls = new Map<
    string,
    {
      ws: NodeWebSocket;
      deviceId: string;
      lastSeenAt: number;
      reapTimer: ReturnType<typeof setInterval>;
    }
  >();
  /** 手机已消费 grant、等待桌面回连的连接（按 attach ticket 索引；记录归属桌面用于隔离收口）。 */
  const pendingRemoteByTicket = new Map<string, PendingRemote>();
  /** 桌面已回连的数据连接；与 pendingRemote 按 ticket 配对。 */
  const desktopSocketByTicket = new Map<string, PendingPipeSide>();

  const closeRemote = (pending: PendingRemote, reason: string): void => {
    clearTimeout(pending.timeout);
    try {
      pending.ws.close(1011, reason);
    } catch {
      // 忽略：连接可能已断。
    }
  };

  const dropControl = (
    session: {
      ws: NodeWebSocket;
      deviceId: string;
      reapTimer: ReturnType<typeof setInterval>;
    },
    reason: string,
  ): void => {
    // 顶替/收割竞态：注册表里的当前 session 已不是它，说明已被处理，直接跳过。
    if (controls.get(session.deviceId) !== session) return;
    clearInterval(session.reapTimer);
    controls.delete(session.deviceId);
    try {
      session.ws.close(1001, reason);
    } catch {
      // 忽略：连接可能已断。
    }
    // 该桌面失联后，等待它 attach 的手机连接无法被服务，按桌面离线拒绝；
    // 其他桌面的 pending 不受影响（多桌面隔离）。
    for (const [ticket, pending] of pendingRemoteByTicket) {
      if (pending.deviceId !== session.deviceId) continue;
      pendingRemoteByTicket.delete(ticket);
      closeRemote(pending, RELAY_REMOTE_CLOSE_REASONS.desktopOffline);
    }
  };

  const sendControl = (session: { ws: NodeWebSocket }, payload: unknown): boolean => {
    if (session.ws.readyState !== session.ws.OPEN) return false;
    try {
      session.ws.send(JSON.stringify(payload));
      return true;
    } catch (error) {
      logger.warn("[relay] send control message failed:", error);
      return false;
    }
  };

  const pairByTicket = (ticket: string): void => {
    const pending = pendingRemoteByTicket.get(ticket);
    const desktopSide = desktopSocketByTicket.get(ticket);
    if (!pending || !desktopSide) return;
    pendingRemoteByTicket.delete(ticket);
    desktopSocketByTicket.delete(ticket);
    logger.info(`[relay] piping attach ticket=${ticket.slice(0, 8)}…`);
    // 先回放配对前缓存的握手字节，再接直连管道。
    connectPipedSides(pending.side, desktopSide);
  };

  app.get("/api/server-info", (context) => {
    // 手机端 bootstrap 兼容：relay 模式下手机始终带 ?remote=<grant> 直连 WS，
    // 该端点只为对齐 packages/web 的探测协议存在。
    const info: ServerRemoteInfo = {
      serverId: "zxcode-relay",
      version: ZXCODE_RELAY_PROTOCOL_VERSION,
      protocolVersion: SERVER_REMOTE_PROTOCOL_VERSION,
      authRequired: false,
      workspaces: [],
      capabilities: {
        desktopContinuous: true,
        websocketRpc: true,
        processResourceTelemetry: false,
      },
    };
    return context.json(info);
  });

  // 手机端 bootstrap：grant 的 payload 就是桌面签发时声明的 attach target，
  // 手机据此拿到「该显示哪个工作区」，Root 才有 workspace tab 可渲染。
  // 只读不续期：grant 不再被任何端点消费（链接即凭证），失效只由超时决定。
  // 凭据仍是 grant 本身（32 字节随机串），持有者本来就能 attach 到该工作区。
  app.get("/api/remote/bootstrap/:grantId", (context) => {
    const grant = grants.peek(context.req.param("grantId"));
    if (!grant) {
      return context.json({ error: RELAY_REMOTE_CLOSE_REASONS.invalidGrant }, 404);
    }
    const target = grant.payload.target;
    return context.json({
      workspacePath: target.workspacePath,
      ...(target.workspaceIdentity ? { workspaceIdentity: target.workspaceIdentity } : {}),
      workspaceKey: target.workspaceKey,
      ...(Number.isFinite(grant.expiresAt) ? { expiresAt: grant.expiresAt } : {}),
    });
  });
  app.use("/ws/host-control", async (context, next) => {
    if (options.token) {
      const header = context.req.header("Authorization") ?? "";
      const presented = header.startsWith("Bearer ") ? header.slice(7) : "";
      // relay 部署在公网：token 比较必须常量时间，避免逐字节计时泄漏。
      if (!presented || !tokenEquals(presented, options.token)) {
        return context.json({ error: "Invalid relay token" }, 401);
      }
    }
    await next();
  });

  app.get(
    "/ws/host-control",
    upgradeWebSocket(() => ({
      onOpen(_event, socket) {
        const ws = socket.raw as NodeWebSocket;
        let helloed = false;
        // 本连接注册进 controls 后的会话引用；hello 前为 null。
        let session: {
          ws: NodeWebSocket;
          deviceId: string;
          lastSeenAt: number;
          reapTimer: ReturnType<typeof setInterval>;
        } | null = null;
        const reapTimer = setInterval(
          () => {
            // 多桌面：每个连接只检查自己的 lastSeenAt；未 hello 的连接由 hello-required 兜底。
            if (!session || controls.get(session.deviceId) !== session) return;
            if (now() - session.lastSeenAt > controlReapAfterMs) {
              logger.warn("[relay] control connection missed heartbeats; dropping");
              dropControl(session, "heartbeat-timeout");
            }
          },
          Math.ceil(controlReapAfterMs / 2),
        );

        ws.on("message", (raw) => {
          let parsed: unknown;
          try {
            parsed = JSON.parse(String(raw));
          } catch {
            logger.warn("[relay] control message is not JSON; dropping");
            ws.close(1002, "protocol-error");
            return;
          }
          const hello = relayControlHelloSchema.safeParse(parsed);
          if (hello.success) {
            if (hello.data.version !== ZXCODE_RELAY_PROTOCOL_VERSION) {
              ws.close(1002, "protocol-version-mismatch");
              return;
            }
            const deviceId = hello.data.deviceId;
            const existing = controls.get(deviceId);
            if (existing && existing.ws === ws) {
              // 同一连接重复 hello（客户端重试等）：按幂等处理，仅刷新注册与心跳；
              // 不能走 superseded 路径，否则会关闭自身连接并把 pending attach
              // 误按桌面离线收口，手机端在途授权全部失败。
              existing.lastSeenAt = now();
              helloed = true;
              ws.send(
                JSON.stringify({
                  type: "relay-control-ack",
                  deviceId,
                }),
              );
              return;
            }
            if (existing && existing.ws !== ws) {
              // 同 deviceId 的新连接顶替旧连接（桌面重启自愈）：只顶替自己的旧会话，
              // 其他 deviceId 的会话不受影响；旧连接名下的 pending attach 按离线收口，
              // 手机端需重新生成授权链接（v1 接受该竞态，桌面重启是罕见路径）。
              dropControl(existing, "superseded");
            }
            session = { ws, deviceId, lastSeenAt: now(), reapTimer };
            controls.set(deviceId, session);
            helloed = true;
            ws.send(
              JSON.stringify({
                type: "relay-control-ack",
                deviceId,
              }),
            );
            return;
          }
          if (!helloed || !session || controls.get(session.deviceId) !== session) {
            ws.close(1002, "hello-required");
            return;
          }
          session.lastSeenAt = now();
          const heartbeat = relayHeartbeatSchema.safeParse(parsed);
          if (heartbeat.success) {
            ws.send(
              JSON.stringify({
                type: "relay-heartbeat-ack",
                at: heartbeat.data.at,
              }),
            );
            return;
          }
          if (relayPresenceUpdateSchema.safeParse(parsed).success) {
            // presence 只用于桌面→relay 的在线声明；relay 不解析、不存储业务字段。
            return;
          }
          const grantRequest = relayIssueGrantRequestSchema.safeParse(parsed);
          if (grantRequest.success) {
            // grant 盖章签发连接的 deviceId：后续手机接入只路由给这台桌面。
            const grant = grants.issue({
              target: grantRequest.data.target,
              deviceId: session.deviceId,
            });
            persistGrantsState();
            ws.send(
              JSON.stringify({
                type: "relay-issue-grant-response",
                requestId: grantRequest.data.requestId,
                ok: true,
                grantId: grant.id,
                // 长期有效（Infinity）不带 expiresAt：协议层省略该字段，桌面 UI 显示长期有效。
                ...(Number.isFinite(grant.expiresAt) ? { expiresAt: grant.expiresAt } : {}),
              }),
            );
            return;
          }
          const attachResult = relayAttachResultSchema.safeParse(parsed);
          if (attachResult.success) {
            const pending = pendingRemoteByTicket.get(attachResult.data.ticket);
            // ok=true 时数据面已由 /ws/host-attach 配对，这里只处理失败路径：
            // 桌面明确拒绝 attach（target 校验失败等），立即关闭手机连接。
            if (!attachResult.data.ok && pending) {
              pendingRemoteByTicket.delete(attachResult.data.ticket);
              closeRemote(pending, RELAY_REMOTE_CLOSE_REASONS.desktopAttachFailed);
            }
            return;
          }
          logger.warn("[relay] unknown control message; ignoring");
        });

        ws.on("close", () => {
          clearInterval(reapTimer);
          if (session && controls.get(session.deviceId) === session) {
            dropControl(session, "control-closed");
          }
        });
        ws.on("error", () => {
          clearInterval(reapTimer);
          if (session && controls.get(session.deviceId) === session) {
            dropControl(session, "control-error");
          }
        });
      },
    })),
  );

  app.use("/ws/host-attach/:ticket", async (context, next) => {
    const ticket = context.req.param("ticket");
    if (!tickets.consume(ticket)) {
      return context.json({ error: "Invalid or expired attach ticket" }, 401);
    }
    await next();
  });

  app.get(
    "/ws/host-attach/:ticket",
    upgradeWebSocket((context) => {
      // ticket 已在 middleware 一次性消费；从 URL 恢复 id 做配对索引。
      const ticket = new URL(context.req.url).pathname.split("/").pop() ?? "";
      return {
        onOpen(_event, socket) {
          const ws = socket.raw as NodeWebSocket;
          // 桌面可能先于手机配对就发字节（Host 的 ready 帧）：先缓存，配对时回放。
          const side = createPendingPipeSide(ws);
          desktopSocketByTicket.set(ticket, side);
          ws.on("close", () => {
            // 配对前断开：让等待中的手机连接立即失败，不等到超时。
            if (desktopSocketByTicket.get(ticket) === side) {
              desktopSocketByTicket.delete(ticket);
              const pending = pendingRemoteByTicket.get(ticket);
              if (pending) {
                pendingRemoteByTicket.delete(ticket);
                closeRemote(pending, RELAY_REMOTE_CLOSE_REASONS.desktopAttachFailed);
              }
            }
          });
          pairByTicket(ticket);
        },
      };
    }),
  );

  app.use("/ws/remote/:grantId", async (context, next) => {
    // 产品决策「链接即凭证」：grant 只校验不消费，同一链接在失效前可被刷新与
    // 多端复用（多端同时 attach 时输入竞争由桌面 CommandInbox 串行收口）。
    // 安全代价需明示：授权链接在超时前等同长期凭证，泄露窗口与闲置时长一致。
    const grant = grants.peek(context.req.param("grantId"));
    if (!grant) {
      return context.json({ error: RELAY_REMOTE_CLOSE_REASONS.invalidGrant }, 401);
    }
    // 多桌面路由：只认 grant 签发桌面的控制连接；它离线时其他桌面也不会顶替接管。
    const session = controls.get(grant.payload.deviceId);
    if (!session || session.ws.readyState !== session.ws.OPEN) {
      return context.json({ error: RELAY_REMOTE_CLOSE_REASONS.desktopOffline }, 503);
    }
    context.set("resolvedGrant", grant.payload);
    await next();
  });

  app.get(
    "/ws/remote/:grantId",
    upgradeWebSocket((context) => ({
      onOpen(_event, socket) {
        const ws = socket.raw as NodeWebSocket;
        // 与 /ws/host-attach 一致：升级回调里从 URL 恢复 id，不依赖 param 绑定。
        const grantId = new URL(context.req.url).pathname.split("/").pop() ?? "";
        const grant = context.get("resolvedGrant");
        // 闲置上限每次接入都从当前时刻重算（部署方设置上限时生效；Infinity = 永不过期）。
        // close 时再续一次，闲置从最后一次断开起算，避免长连接跨过上限后刷新被拒。
        grants.touch(grantId, grantActiveIdleTtlMs);
        ws.on("close", () => {
          grants.touch(grantId, grantActiveIdleTtlMs);
        });
        const ticket = tickets.issue(null);
        const timeout = setTimeout(() => {
          const pending = pendingRemoteByTicket.get(ticket.id);
          if (!pending) return;
          pendingRemoteByTicket.delete(ticket.id);
          logger.warn("[relay] desktop attach timed out");
          closeRemote(pending, RELAY_REMOTE_CLOSE_REASONS.desktopAttachTimeout);
        }, attachWaitTimeoutMs);
        // 手机 WS open 后可能立刻发握手帧，而桌面回连要等一个往返：先缓存，配对时回放。
        pendingRemoteByTicket.set(ticket.id, {
          ws,
          timeout,
          side: createPendingPipeSide(ws),
          deviceId: grant.deviceId,
        });
        // 只把 attach request 发给签发桌面（middleware 已确认它在线）。
        const session = controls.get(grant.deviceId);
        const delivered = session
          ? sendControl(session, {
              type: "relay-attach-request",
              ticket: ticket.id,
              target: grant.target,
            })
          : false;
        if (!delivered) {
          const pending = pendingRemoteByTicket.get(ticket.id);
          if (pending) {
            pendingRemoteByTicket.delete(ticket.id);
            closeRemote(pending, RELAY_REMOTE_CLOSE_REASONS.desktopOffline);
          }
        }
      },
    })),
  );

  registerRelayStaticRoute(app, options.webRoot, logger);

  let resolveListening: (value: { port: number }) => void = () => undefined;
  const listening = new Promise<{ port: number }>((resolvePromise) => {
    resolveListening = resolvePromise;
  });
  const server = serve({ fetch: app.fetch, hostname: host, port: options.port ?? 0 }, () => {
    const address = server.address();
    resolveListening({
      port: typeof address === "object" && address ? address.port : (options.port ?? 0),
    });
  });
  injectWebSocket(server);
  const { port } = await listening;
  logger.info(`[relay] listening on ${host}:${port}`);

  return {
    host,
    port,
    close: async () => {
      // 多桌面：逐一注销所有控制连接（各自收口名下 pending 手机连接）。
      // dropControl 只删除当前 session 自身，Map 迭代中删除当前项是安全的。
      for (const session of controls.values()) {
        dropControl(session, "relay-shutting-down");
      }
      for (const [ticket, pending] of pendingRemoteByTicket) {
        pendingRemoteByTicket.delete(ticket);
        closeRemote(pending, RELAY_REMOTE_CLOSE_REASONS.relayShuttingDown);
      }
      for (const [ticket, side] of desktopSocketByTicket) {
        desktopSocketByTicket.delete(ticket);
        try {
          side.ws.close(1001, RELAY_REMOTE_CLOSE_REASONS.relayShuttingDown);
        } catch {
          // 忽略。
        }
      }
      // 先给正常客户端短暂排空窗口再 terminate，与 server-core 的关闭语义一致。
      const deadline = Date.now() + WEBSOCKET_DRAIN_TIMEOUT_MS;
      while (wss.clients.size > 0 && Date.now() < deadline) {
        await new Promise<void>((resolveWait) => setTimeout(resolveWait, 10));
      }
      for (const client of wss.clients) client.terminate();
      await new Promise<void>((resolveClose, rejectClose) =>
        wss.close((error?: Error) => (error ? rejectClose(error) : resolveClose())),
      );
      await new Promise<void>((resolveClose, rejectClose) =>
        server.close((error?: Error) => (error ? rejectClose(error) : resolveClose())),
      );
    },
  };
}
