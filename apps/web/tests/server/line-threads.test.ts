import { afterEach, describe, expect, it, vi } from "vitest";

import { MAX_TURNS } from "@/lib/chat-transport";
import * as db from "@/server/db";
import { query } from "@/server/db";
import { claimEvent, clearThread, loadThread, saveThread, sweepExpiredThreads, userKey } from "@/server/line/threads";

afterEach(() => vi.restoreAllMocks());

describe("userKey", () => {
  it("is 64 hex chars, stable, secret-dependent and hides the user id", () => {
    const key = userKey("U1234567890abcdef", "secret-a");
    expect(key).toMatch(/^[0-9a-f]{64}$/);
    expect(userKey("U1234567890abcdef", "secret-a")).toBe(key);
    expect(userKey("U1234567890abcdef", "secret-b")).not.toBe(key);
    expect(key).not.toContain("U1234567890abcdef");
  });
});

describe("threads", () => {
  it("keeps the last 6 turns in order with the extras intact", async () => {
    const key = userKey("save-user", "s");
    const history = Array.from({ length: 8 }, (_, i) => ({
      role: (i % 2 === 0 ? "user" : "assistant") as "user" | "assistant",
      text: `t${i}`,
    }));
    await saveThread(key, { history, district: "Bang Rak", reportId: "r1", placeQuestion: "cafe?" });
    const loaded = await loadThread(key);
    expect(loaded.history).toEqual(history.slice(-MAX_TURNS));
    expect(loaded.district).toBe("Bang Rak");
    expect(loaded.reportId).toBe("r1");
    expect(loaded.placeQuestion).toBe("cafe?");
  });

  it("replaces the whole row: omitted optional fields are cleared", async () => {
    const key = userKey("replace-user", "s");
    await saveThread(key, {
      history: [{ role: "user", text: "old" }],
      district: "Bang Rak",
      reportId: "r1",
      placeQuestion: "cafe?",
    });
    await saveThread(key, { history: [{ role: "user", text: "new" }] });
    const loaded = await loadThread(key);
    expect(loaded.history).toEqual([{ role: "user", text: "new" }]);
    expect(loaded.district).toBeUndefined();
    expect(loaded.reportId).toBeUndefined();
    expect(loaded.placeQuestion).toBeUndefined();
  });

  it("loads an empty thread for an unknown key or a row older than 24 h", async () => {
    expect(await loadThread(userKey("nobody", "s"))).toEqual({ history: [] });
    const key = userKey("old-user", "s");
    await saveThread(key, { history: [{ role: "user", text: "hi" }] });
    await query("update line_threads set updated_at = now() - interval '25 hours' where user_key = $1", [key]);
    expect(await loadThread(key)).toEqual({ history: [] });
  });

  it("deletes other users' rows older than 24 h on save", async () => {
    const stale = userKey("stale-user", "s");
    const fresh = userKey("fresh-user", "s");
    await saveThread(stale, { history: [{ role: "user", text: "a" }] });
    await query("update line_threads set updated_at = now() - interval '25 hours' where user_key = $1", [stale]);
    await saveThread(fresh, { history: [{ role: "user", text: "b" }] });
    expect(await query("select 1 from line_threads where user_key = $1", [stale])).toHaveLength(0);
    expect((await loadThread(fresh)).history).toHaveLength(1);
  });

  it("deletes other users' rows older than 24 h on load", async () => {
    const stale = userKey("stale-load-user", "s");
    await saveThread(stale, { history: [{ role: "user", text: "a" }], district: "bangna", placeQuestion: "q" });
    await query("update line_threads set updated_at = now() - interval '25 hours' where user_key = $1", [stale]);
    expect(await loadThread(userKey("reader", "s"))).toEqual({ history: [] });
    expect(await query("select 1 from line_threads where user_key = $1", [stale])).toHaveLength(0);
  });

  it("still loads when the sweep fails, logging only the error name", async () => {
    const key = userKey("sweep-fail-user", "s");
    await saveThread(key, { history: [{ role: "user", text: "kept" }] });
    const real = db.query;
    vi.spyOn(db, "query").mockImplementation((sql: string, params?: unknown[]) =>
      sql.trimStart().startsWith("delete") ? Promise.reject(new TypeError(`failed: ${key}`)) : real(sql, params),
    );
    const errors = vi.spyOn(console, "error").mockImplementation(() => undefined);
    expect((await loadThread(key)).history).toEqual([{ role: "user", text: "kept" }]);
    expect(errors).toHaveBeenCalledWith("line sweep failed", "TypeError");
    expect(JSON.stringify(errors.mock.calls)).not.toContain(key);
  });

  it("sweepExpiredThreads deletes only rows older than 24 h", async () => {
    const stale = userKey("stale-sweep-user", "s");
    const fresh = userKey("fresh-sweep-user", "s");
    await saveThread(stale, { history: [{ role: "user", text: "a" }] });
    await saveThread(fresh, { history: [{ role: "user", text: "b" }] });
    await query("update line_threads set updated_at = now() - interval '25 hours' where user_key = $1", [stale]);
    await sweepExpiredThreads();
    expect(await query("select user_key from line_threads")).toEqual([{ user_key: fresh }]);
  });

  it("clearThread removes the row", async () => {
    const key = userKey("clear-user", "s");
    await saveThread(key, { history: [{ role: "user", text: "a" }] });
    await clearThread(key);
    expect(await query("select 1 from line_threads where user_key = $1", [key])).toHaveLength(0);
    expect(await loadThread(key)).toEqual({ history: [] });
  });
});

// The server test setup truncates line_events before every test, so fixed event ids are safe here.
describe("claimEvent", () => {
  it("is true once then false, and sweeps events older than a day", async () => {
    expect(await claimEvent("e1")).toBe(true);
    expect(await claimEvent("e1")).toBe(false);
    await query("update line_events set created_at = now() - interval '2 days' where event_id = 'e1'");
    expect(await claimEvent("e2")).toBe(true);
    expect(await query("select 1 from line_events where event_id = 'e1'")).toHaveLength(0);
  });
});
