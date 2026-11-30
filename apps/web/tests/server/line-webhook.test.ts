import { createHmac } from "node:crypto";

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import type { LineClient } from "@/server/line/client";
import type { LineEvent } from "@/server/line/types";

const SECRET = "test-channel-secret";
const QUESTION = "ทำบัตรประชาชนใหม่ บัตรหาย ค่าธรรมเนียมเท่าไหร่";

// `after()` only works inside a Next request scope. Run its callback right away and keep the promise,
// so each test can await the deferred work before asserting.
const pending: Promise<unknown>[] = [];
const afterSpy = vi.fn((fn: () => unknown) => {
  pending.push(Promise.resolve().then(fn));
});
vi.mock("next/server", async (importOriginal) => ({
  ...(await importOriginal<typeof import("next/server")>()),
  after: (fn: () => unknown) => afterSpy(fn),
}));

const replyImpl = vi.fn<LineClient["reply"]>();
const makeClient = (): LineClient => ({
  reply: (token, messages) => replyImpl(token, messages),
  startLoading: async () => {},
  validateReply: async () => ({ ok: true }),
});
const createClient = vi.fn(makeClient);
vi.mock("@/server/line/client", () => ({ createLineClient: () => createClient() }));

// Spies that delegate to the real implementation unless a test overrides them.
vi.mock("@/server/line/handler", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/server/line/handler")>();
  return { ...actual, handleLineEvent: vi.fn(actual.handleLineEvent) };
});
vi.mock("@/server/line/threads", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/server/line/threads")>();
  return { ...actual, claimEvent: vi.fn(actual.claimEvent) };
});

import { POST } from "@/app/api/line/webhook/route";
import { query } from "@/server/db";
import { handleLineEvent } from "@/server/line/handler";
import { claimEvent, loadThread, saveThread, userKey } from "@/server/line/threads";

let seq = 0;
let users = 0;
let USER = "";
function textEvent(text: string, over: Partial<LineEvent> = {}): LineEvent {
  seq += 1;
  return {
    webhookEventId: `W${seq}`,
    replyToken: `token-${seq}`,
    source: { type: "user", userId: USER },
    type: "message",
    message: { type: "text", text },
    ...over,
  } as LineEvent;
}

const sign = (body: string, secret = SECRET) => createHmac("sha256", secret).update(body).digest("base64");

async function post(body: string, signature: string | null = sign(body)): Promise<Response> {
  const headers: Record<string, string> = { "content-type": "application/json" };
  if (signature !== null) headers["x-line-signature"] = signature;
  const response = await POST(new Request("http://localhost/api/line/webhook", { method: "POST", headers, body }));
  await Promise.all(pending.splice(0));
  return response;
}
const postEvents = (events: LineEvent[]) => post(JSON.stringify({ destination: "U0", events }));

beforeEach(() => {
  users += 1;
  USER = `U-webhook-${users}-${Date.now()}`;
  vi.stubEnv("LINE_CHANNEL_SECRET", SECRET);
  vi.stubEnv("LINE_CHANNEL_ACCESS_TOKEN", "test-access-token");
  vi.mocked(handleLineEvent).mockClear();
  vi.mocked(claimEvent).mockClear();
  afterSpy.mockClear();
  createClient.mockReset();
  createClient.mockImplementation(makeClient);
  replyImpl.mockReset();
  replyImpl.mockResolvedValue({ ok: true });
});

afterEach(() => {
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});

const tokens = () => replyImpl.mock.calls.map(([token]) => token);

describe("POST /api/line/webhook", () => {
  it("returns 503 when LINE is not configured, before touching the signature or the handler", async () => {
    vi.stubEnv("LINE_CHANNEL_SECRET", "");
    const body = JSON.stringify({ events: [textEvent(QUESTION)] });
    // Signed with the empty secret: it would verify if the config check came second.
    const response = await post(body, sign(body, ""));
    expect(response.status).toBe(503);
    expect(await response.json()).toEqual({ error: { code: "line_not_configured", message: "LINE is not configured" } });
    expect(handleLineEvent).not.toHaveBeenCalled();
    expect(replyImpl).not.toHaveBeenCalled();
  });

  it("returns 401 for a wrong signature and runs nothing", async () => {
    const body = JSON.stringify({ events: [textEvent(QUESTION)] });
    const response = await post(body, sign(body, "another-secret"));
    expect(response.status).toBe(401);
    expect((await response.json()).error.code).toBe("invalid_signature");
    expect(handleLineEvent).not.toHaveBeenCalled();
    expect(claimEvent).not.toHaveBeenCalled();
    expect(replyImpl).not.toHaveBeenCalled();
    expect(await query("select 1 from line_events")).toHaveLength(0);
  });

  it("returns 401 when the signature header is missing", async () => {
    const response = await post(JSON.stringify({ events: [textEvent(QUESTION)] }), null);
    expect(response.status).toBe(401);
    expect(handleLineEvent).not.toHaveBeenCalled();
    expect(await query("select 1 from line_events")).toHaveLength(0);
  });

  it("accepts LINE's verify ping (signed, no events) and does nothing", async () => {
    const response = await postEvents([]);
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({});
    expect(handleLineEvent).not.toHaveBeenCalled();
    expect(replyImpl).not.toHaveBeenCalled();
  });

  it("deletes expired conversation rows on every request, even one with no events", async () => {
    const stale = userKey("stale-webhook-user", SECRET);
    const fresh = userKey("fresh-webhook-user", SECRET);
    await saveThread(stale, { history: [{ role: "user", text: "a" }], district: "bangna" });
    await saveThread(fresh, { history: [{ role: "user", text: "b" }] });
    await query("update line_threads set updated_at = now() - interval '25 hours' where user_key = $1", [stale]);
    const response = await postEvents([]);
    expect(response.status).toBe(200);
    expect(await query("select user_key from line_threads")).toEqual([{ user_key: fresh }]);
  });

  it("returns 200 and makes no client calls for a group-source event", async () => {
    const response = await postEvents([textEvent(QUESTION, { source: { type: "group", userId: USER } })]);
    expect(response.status).toBe(200);
    expect(replyImpl).not.toHaveBeenCalled();
  });

  it("answers a text question with exactly one reply", async () => {
    const response = await postEvents([textEvent(QUESTION)]);
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({});
    expect(replyImpl).toHaveBeenCalledTimes(1);
  });

  it("replies once when the same webhookEventId arrives twice", async () => {
    const event = textEvent(QUESTION);
    await postEvents([event]);
    await postEvents([event]);
    expect(replyImpl).toHaveBeenCalledTimes(1);
  });

  it("skips redelivered events", async () => {
    const response = await postEvents([textEvent(QUESTION, { deliveryContext: { isRedelivery: true } })]);
    expect(response.status).toBe(200);
    expect(replyImpl).not.toHaveBeenCalled();
    expect(await query("select 1 from line_events")).toHaveLength(0);
  });

  it("handles two events from one user in order: the second sees the first one's saved turn", async () => {
    const first = textEvent(QUESTION);
    const second = textEvent("ขอบคุณ");
    await postEvents([first, second]);
    expect(tokens()).toEqual([first.replyToken, second.replyToken]);
    const thread = await loadThread(userKey(USER, SECRET));
    // Both turns are stored, the first one's before the second's (a lost or reordered turn would break this).
    const users = thread.history.filter((turn) => turn.role === "user").map((turn) => turn.text);
    expect(users).toEqual([QUESTION, "ขอบคุณ"]);
    expect(thread.history.at(-1)?.role).toBe("assistant");
  });

  it("keeps going after one event's handler throws, and logs only the type and error name", async () => {
    const log = vi.spyOn(console, "error").mockImplementation(() => {});
    const first = textEvent("ข้อความลับที่ห้ามอยู่ในล็อก");
    const second = textEvent(QUESTION);
    vi.mocked(handleLineEvent).mockImplementationOnce(async () => {
      throw new TypeError("boom with ข้อความลับที่ห้ามอยู่ในล็อก");
    });
    const response = await postEvents([first, second]);
    expect(response.status).toBe(200);
    expect(tokens()).toEqual([second.replyToken]);
    const logged = JSON.stringify(log.mock.calls);
    expect(logged).toContain("line_webhook_error");
    expect(logged).toContain("TypeError");
    expect(logged).not.toContain("ข้อความลับ");
    expect(logged).not.toContain(USER);
    expect(logged).not.toContain(first.replyToken!);
  });

  it("returns 400 for invalid JSON with a valid signature", async () => {
    const response = await post("{not json");
    expect(response.status).toBe(400);
    expect(handleLineEvent).not.toHaveBeenCalled();
  });

  it("returns 400 when the body has no events array", async () => {
    const response = await post(JSON.stringify({ destination: "U0" }));
    expect(response.status).toBe(400);
    expect(handleLineEvent).not.toHaveBeenCalled();
  });

  it("still handles the event when the dedupe claim throws", async () => {
    const log = vi.spyOn(console, "error").mockImplementation(() => {});
    vi.mocked(claimEvent).mockRejectedValueOnce(new Error("connection refused"));
    await postEvents([textEvent(QUESTION)]);
    expect(replyImpl).toHaveBeenCalledTimes(1);
    expect(JSON.stringify(log.mock.calls)).toContain("line_dedupe_failed");
  });

  it("responds before the work finishes, and schedules the work with after() exactly once", async () => {
    let release!: () => void;
    const gate = new Promise<void>((resolve) => (release = resolve));
    let finished = false;
    vi.mocked(handleLineEvent).mockImplementationOnce(async () => {
      await gate;
      finished = true;
    });
    const body = JSON.stringify({ events: [textEvent(QUESTION)] });
    const response = await POST(
      new Request("http://localhost/api/line/webhook", { method: "POST", headers: { "x-line-signature": sign(body) }, body }),
    );
    expect(response.status).toBe(200);
    expect(afterSpy).toHaveBeenCalledTimes(1);
    expect(finished).toBe(false);
    release();
    await Promise.all(pending.splice(0));
    expect(finished).toBe(true);
  });

  it("stops at the time budget, handles nothing more, and logs one line with counts only", async () => {
    const log = vi.spyOn(console, "error").mockImplementation(() => {});
    let now = 1_000_000;
    vi.spyOn(Date, "now").mockImplementation(() => now);
    const first = textEvent("ข้อความลับที่ห้ามอยู่ในล็อก");
    const second = textEvent(QUESTION);
    vi.mocked(handleLineEvent).mockImplementationOnce(async () => {
      now += 51_000;
    });
    const response = await postEvents([first, second]);
    expect(response.status).toBe(200);
    expect(handleLineEvent).toHaveBeenCalledTimes(1);
    const lines = log.mock.calls.map(([line]) => String(line)).filter((line) => line.includes("line_webhook_deadline"));
    expect(lines).toHaveLength(1);
    expect(JSON.parse(lines[0]!)).toEqual({ event: "line_webhook_deadline", skipped: 1, handled: 1 });
    expect(lines[0]).not.toContain(USER);
    expect(lines[0]).not.toContain(second.webhookEventId);
    expect(replyImpl).not.toHaveBeenCalled();
  });

  it("logs a failing client constructor by error name and does not reject", async () => {
    const log = vi.spyOn(console, "error").mockImplementation(() => {});
    createClient.mockImplementation(() => {
      throw new RangeError("token-secret-value");
    });
    const response = await postEvents([textEvent(QUESTION)]);
    expect(response.status).toBe(200);
    expect(handleLineEvent).not.toHaveBeenCalled();
    expect(log).toHaveBeenCalledTimes(1);
    expect(JSON.parse(String(log.mock.calls[0]![0]))).toEqual({ event: "line_webhook_error", type: "client", error: "RangeError" });
  });
});
