import { describe, expect, it, vi } from "vitest";
import { createLineClient } from "./client";
import type { LineMessage } from "./types";

const messages: LineMessage[] = [{ type: "text", text: "hi" }];

function fakeFetch(status = 200, body: unknown = {}) {
  return vi.fn(async () => new Response(JSON.stringify(body), { status }));
}

function call(f: ReturnType<typeof fakeFetch>) {
  const [url, init] = f.mock.calls[0] as unknown as [string, RequestInit];
  return {
    url,
    init,
    headers: init.headers as Record<string, string>,
    body: JSON.parse(init.body as string),
  };
}

describe("createLineClient", () => {
  it("reply POSTs the reply endpoint with bearer auth", async () => {
    const f = fakeFetch();
    const res = await createLineClient("tok", f as unknown as typeof fetch).reply("rt", messages);
    const c = call(f);
    expect(res).toEqual({ ok: true });
    expect(c.url).toBe("https://api.line.me/v2/bot/message/reply");
    expect(c.init.method).toBe("POST");
    expect(c.headers.Authorization).toBe("Bearer tok");
    expect(c.headers["Content-Type"]).toBe("application/json");
    expect(c.body).toEqual({ replyToken: "rt", messages });
  });

  it("reply returns status on non-2xx", async () => {
    const res = await createLineClient("tok", fakeFetch(400) as unknown as typeof fetch).reply(
      "rt",
      messages,
    );
    expect(res).toEqual({ ok: false, status: 400 });
  });

  it("reply never throws on a network error", async () => {
    const f = vi.fn(async () => {
      throw new Error("boom");
    });
    const res = await createLineClient("tok", f as unknown as typeof fetch).reply("rt", messages);
    expect(res).toEqual({ ok: false, status: 0 });
  });

  it("startLoading POSTs chatId and loadingSeconds", async () => {
    const f = fakeFetch();
    await createLineClient("tok", f as unknown as typeof fetch).startLoading("U1");
    const c = call(f);
    expect(c.url).toBe("https://api.line.me/v2/bot/chat/loading/start");
    expect(c.body).toEqual({ chatId: "U1", loadingSeconds: 60 });
  });

  it("startLoading swallows failures", async () => {
    const bad = vi.fn(async () => {
      throw new Error("boom");
    });
    await expect(
      createLineClient("tok", bad as unknown as typeof fetch).startLoading("U1"),
    ).resolves.toBeUndefined();
    await expect(
      createLineClient("tok", fakeFetch(500) as unknown as typeof fetch).startLoading("U1"),
    ).resolves.toBeUndefined();
  });

  it("gives every call a timeout signal", async () => {
    const f = fakeFetch();
    await createLineClient("tok", f as unknown as typeof fetch).reply("rt", messages);
    expect(call(f).init.signal).toBeInstanceOf(AbortSignal);
  });

  it("turns a hung call into status 0 once the timeout fires", async () => {
    // Like fetch, the fake never settles on its own and rejects when its signal aborts.
    const hung = vi.fn(
      (_url: string, init: RequestInit) =>
        new Promise<Response>((_, reject) => init.signal?.addEventListener("abort", () => reject(init.signal?.reason))),
    );
    const client = createLineClient("tok", hung as unknown as typeof fetch, { timeoutMs: 20 });
    await expect(client.reply("rt", messages)).resolves.toEqual({ ok: false, status: 0 });
    await expect(client.validateReply(messages)).resolves.toEqual({ ok: false, status: 0 });
    await expect(client.startLoading("U1")).resolves.toBeUndefined();
  });

  it("validateReply POSTs the validate endpoint and returns detail on failure", async () => {
    const f = fakeFetch();
    const ok = await createLineClient("tok", f as unknown as typeof fetch).validateReply(messages);
    const c = call(f);
    expect(ok).toEqual({ ok: true });
    expect(c.url).toBe("https://api.line.me/v2/bot/message/validate/reply");
    expect(c.body).toEqual({ messages });

    const detail = { message: "bad" };
    const bad = await createLineClient("tok", fakeFetch(400, detail) as unknown as typeof fetch).validateReply(messages);
    expect(bad).toEqual({ ok: false, status: 400, detail });
  });
});
