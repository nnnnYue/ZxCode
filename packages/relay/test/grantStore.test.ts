import { describe, expect, it } from "vitest";
import { createOneTimeTicketStore } from "../src/grantStore.js";

// fork 原 node:test 用例，vitest 全量接管后转为 vitest 断言，语义不变。

describe("one-time ticket store", () => {
  it("issue/peek/consume 遵循一次性语义", () => {
    let current = 1_000;
    const store = createOneTimeTicketStore<string>({
      ttlMs: 60_000,
      now: () => current,
      createTicket: () => `ticket-${current++}`,
    });
    const ticket = store.issue("payload-a");
    expect(ticket.payload).toBe("payload-a");

    expect(store.peek(ticket.id)).toBeTruthy();
    expect(store.consume(ticket.id)).toBeTruthy();
    // 一次性：重放（peek 与 consume）都失效。
    expect(store.peek(ticket.id)).toBeNull();
    expect(store.consume(ticket.id)).toBeNull();
    expect(store.consume(undefined)).toBeNull();
  });

  it("TTL 过期后消费失败且惰性清理", () => {
    let current = 5_000;
    const store = createOneTimeTicketStore<number>({
      ttlMs: 1_000,
      now: () => current,
      createTicket: () => `t-${current++}`,
    });
    const ticket = store.issue(42);
    current += 2_000;
    expect(store.peek(ticket.id)).toBeNull();
    expect(store.consume(ticket.id)).toBeNull();
  });

  it("不同票据互不影响；payload 随票据返回", () => {
    const store = createOneTimeTicketStore<{ id: number }>({
      ttlMs: 60_000,
      createTicket: (() => {
        let seq = 0;
        return () => `t-${seq++}`;
      })(),
    });
    const first = store.issue({ id: 1 });
    const second = store.issue({ id: 2 });
    const consumed = store.consume(second.id);
    expect(consumed).toBeTruthy();
    expect(consumed?.payload).toEqual({ id: 2 });
    expect(store.consume(first.id)).toBeTruthy();
  });

  it("touch 续期：未过期票据从当前时刻重算 TTL，过期/未知票据拒绝复活", () => {
    let current = 10_000;
    const store = createOneTimeTicketStore<string>({
      ttlMs: 1_000,
      now: () => current,
      createTicket: () => `t-${current++}`,
    });
    const ticket = store.issue("grant");

    // 未过期续期：expiresAt = now + 新 TTL，多次续期叠加有效。
    current += 800;
    expect(store.touch(ticket.id, 60_000)?.expiresAt).toBe(current + 60_000);
    current += 59_000;
    expect(store.peek(ticket.id)).toBeTruthy();
    expect(store.touch(ticket.id, 60_000)?.expiresAt).toBe(current + 60_000);

    // 过期后 touch 返回 null 且不允许复活 peek。
    current += 61_000;
    expect(store.touch(ticket.id, 60_000)).toBeNull();
    expect(store.peek(ticket.id)).toBeNull();
    expect(store.touch(undefined, 60_000)).toBeNull();
    expect(store.touch("no-such-ticket", 60_000)).toBeNull();
  });

  it("restore/snapshot：支持按原 id 恢复与全量导出（持久化用）", () => {
    let current = 20_000;
    const store = createOneTimeTicketStore<string>({
      // Infinity TTL = 长期票据（grant 默认语义）。
      ttlMs: Number.POSITIVE_INFINITY,
      now: () => current,
      createTicket: () => `t-${current++}`,
    });
    const live = store.issue("persisted");

    store.restore("restored-1", "from-disk", 30_000);
    current += 31_000;
    // 恢复的已过期条目不可用；长期票据跨任意时间仍可用。
    expect(store.peek("restored-1")).toBeNull();
    expect(store.peek(live.id)?.payload).toBe("persisted");

    store.restore("restored-2", "fresh", current + 60_000);
    const snapshot = store.snapshot();
    expect(snapshot.map((ticket) => ticket.id).sort()).toEqual(
      ["restored-2", live.id].sort(),
    );
    expect(snapshot.find((ticket) => ticket.id === live.id)?.expiresAt).toBe(
      Number.POSITIVE_INFINITY,
    );
  });
});
