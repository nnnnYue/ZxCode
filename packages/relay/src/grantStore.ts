import { randomBytes } from "node:crypto";
import { chmod, mkdir, readFile, rename, writeFile } from "node:fs/promises";
import { dirname } from "node:path";
import { relayAttachTargetSchema } from "@zcode/shared/zcode-relay-protocol";
import type { RelayGrantPayload } from "./types.js";

/**
 * 票据存储：grant（手机接入，payload=attach target）与 attach ticket
 * （桌面回连，无 payload）共用实现 —— randomBytes(32)、TTL、惰性过期清理。
 * 两者的消费语义不同：attach ticket 仍一次性消费（consume，重放即失效）；
 * grant 自"链接即凭证"产品决策起不再消费，走 peek 校验 + touch 续期
 * （每次手机 WS 建立/断开把 TTL 从当前时刻重算），只在超时后失效。
 * 行为与 zcode-server-cli server-core 的 hostCapability 一致；
 * relay 不依赖 @zcode/services/@zcode/rpc，因此保留等价实现。
 */
export interface OneTimeTicketStoreOptions {
  ttlMs: number;
  now?: () => number;
  createTicket?: () => string;
}

export interface OneTimeTicket<Payload> {
  id: string;
  expiresAt: number;
  payload: Payload;
}

export interface OneTimeTicketStore<Payload> {
  issue(payload: Payload): OneTimeTicket<Payload>;
  /** 只读检查；不消费、不续期。 */
  peek(id: string | undefined): OneTimeTicket<Payload> | null;
  /**
   * 续期：仅当票据存在且未过期时，把 expiresAt 重算为 now + ttlMs 并返回票据；
   * 已过期/未知票据返回 null，不允许借续期复活。grant 用它实现闲置超时语义。
   */
  touch(id: string | undefined, ttlMs: number): OneTimeTicket<Payload> | null;
  /** 消费票据；只有首次且 TTL 内的消费返回票据本身（含 payload）。 */
  consume(id: string | undefined): OneTimeTicket<Payload> | null;
  /** 持久化恢复：按原 id/payload/expiresAt 直接插入（不生成新 id、不做 TTL 换算）。 */
  restore(id: string, payload: Payload, expiresAt: number): void;
  /** 持久化快照：当前全部未过期票据（含 Infinity 的长期票据）。 */
  snapshot(): Array<OneTimeTicket<Payload>>;
}

interface StoredTicket<Payload> {
  expiresAt: number;
  payload: Payload;
}

export function createOneTimeTicketStore<Payload>(
  options: OneTimeTicketStoreOptions,
): OneTimeTicketStore<Payload> {
  const now = options.now ?? Date.now;
  const createTicket = options.createTicket ?? (() => randomBytes(32).toString("base64url"));
  const storedById = new Map<string, StoredTicket<Payload>>();

  const purgeExpired = (at: number): void => {
    for (const [id, ticket] of storedById) {
      if (ticket.expiresAt <= at) storedById.delete(id);
    }
  };

  return {
    issue(payload) {
      const issuedAt = now();
      purgeExpired(issuedAt);
      const id = createTicket();
      const expiresAt = issuedAt + options.ttlMs;
      storedById.set(id, { expiresAt, payload });
      return { id, expiresAt, payload };
    },
    peek(id) {
      if (!id) return null;
      const ticket = storedById.get(id);
      if (!ticket || ticket.expiresAt <= now()) return null;
      return { id, expiresAt: ticket.expiresAt, payload: ticket.payload };
    },
    touch(id, ttlMs) {
      if (!id) return null;
      const touchedAt = now();
      const stored = storedById.get(id);
      // 过期票据不允许续期复活：闲置超时后的链接必须重新扫码签发。
      if (!stored || stored.expiresAt <= touchedAt) return null;
      stored.expiresAt = touchedAt + ttlMs;
      return { id, expiresAt: stored.expiresAt, payload: stored.payload };
    },
    consume(id) {
      if (!id) return null;
      const consumedAt = now();
      const ticket = storedById.get(id);
      // 无论成功、过期还是重放都先删除：只有首次且 TTL 内的消费生效，
      // 避免可重放的长期提权声明（grant 泄漏后也不能被二次使用）。
      storedById.delete(id);
      purgeExpired(consumedAt);
      if (!ticket || ticket.expiresAt <= consumedAt) return null;
      return { id, expiresAt: ticket.expiresAt, payload: ticket.payload };
    },
    restore(id, payload, expiresAt) {
      storedById.set(id, { expiresAt, payload });
    },
    snapshot() {
      const at = now();
      const tickets: Array<OneTimeTicket<Payload>> = [];
      for (const [id, stored] of storedById) {
        if (stored.expiresAt <= at) continue;
        tickets.push({ id, expiresAt: stored.expiresAt, payload: stored.payload });
      }
      return tickets;
    },
  };
}

/* ── grant 落盘持久化 ──────────────────────────────────────────────
 * relay 重启后已签发的授权链接仍然有效。持久化的只有 grant 凭证本体
 * （attach target + 签发 deviceId），不含任何业务状态。文件等同长期
 * 凭证库，以 0600 权限落盘，部署方需把该文件与 relay 部署环境同等对待。
 * 写入策略：grant 签发是低频事件，每次签发后整体重写快照（tmp + rename
 * 原子替换），不做增量 append，避免崩溃留下半截记录。
 */

const GRANT_STATE_VERSION = 1;

interface PersistedGrantEntry {
  id: string;
  expiresAt: number | null;
  payload: RelayGrantPayload;
}

interface PersistedGrantFile {
  version: number;
  grants: PersistedGrantEntry[];
}

export interface PersistedGrant {
  id: string;
  expiresAt: number;
  payload: RelayGrantPayload;
}

/** 读取落盘 grant；文件不存在返回空数组，损坏文件按空处理（调用方 warn 后以内存态继续）。 */
export async function readPersistedGrants(file: string): Promise<PersistedGrant[]> {
  let raw: string;
  try {
    raw = await readFile(file, "utf8");
  } catch {
    return [];
  }
  try {
    const parsed = JSON.parse(raw) as PersistedGrantFile;
    if (parsed.version !== GRANT_STATE_VERSION || !Array.isArray(parsed.grants)) {
      return [];
    }
    const restored: PersistedGrant[] = [];
    for (const entry of parsed.grants) {
      // 落盘内容来自磁盘文件（可能被手改/损坏）：payload（=target + deviceId 包装层）
      // 按协议 schema 严格校验，残缺条目直接丢弃，不让坏数据进入路由（attach 会打到未知 deviceId）。
      const target = relayAttachTargetSchema.safeParse(entry?.payload?.target);
      const deviceId = typeof entry?.payload?.deviceId === "string" ? entry.payload.deviceId.trim() : "";
      if (typeof entry?.id !== "string" || !entry.id || !deviceId || !target.success) continue;
      restored.push({
        id: entry.id,
        // expiresAt: null = 长期票据（Infinity 不可 JSON 化，落盘用 null 表示）。
        expiresAt: entry.expiresAt === null ? Number.POSITIVE_INFINITY : entry.expiresAt,
        payload: { target: target.data, deviceId },
      });
    }
    return restored;
  } catch {
    return [];
  }
}

/** 把当前 grant 快照原子写入落盘文件（0600；目录不存在时逐级创建）。 */
export async function writePersistedGrants(
  file: string,
  grants: Array<{ id: string; expiresAt: number; payload: RelayGrantPayload }>,
): Promise<void> {
  const body: PersistedGrantFile = {
    version: GRANT_STATE_VERSION,
    grants: grants.map((grant) => ({
      id: grant.id,
      expiresAt: Number.isFinite(grant.expiresAt) ? grant.expiresAt : null,
      payload: grant.payload,
    })),
  };
  const tmp = `${file}.tmp`;
  await mkdir(dirname(file), { recursive: true });
  await writeFile(tmp, JSON.stringify(body, null, 2), { mode: 0o600 });
  // writeFile 的 mode 只作用于新建文件；已存在的 tmp 复用旧权限，显式收敛到 0600。
  await chmod(tmp, 0o600).catch(() => undefined);
  await rename(tmp, file);
}
