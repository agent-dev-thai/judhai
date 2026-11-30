/**
 * The real `streamText` boundary, with only the provider's HTTP endpoint stubbed. A provider failure
 * must reach the caller as an error (so the chat shows its generic error and the reply is marked
 * incomplete), and nothing the user typed may reach any console output.
 */
import { inspect } from "node:util";

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { getLlm, ProviderError } from "@/server/llm";

const SECRET = "ข้อความลับเฉพาะการทดสอบ 0812345678";
const HISTORY_SECRET = "ประวัติลับ 0899999999";

const saved = { ...process.env };

beforeEach(() => {
  process.env.LLM_PROVIDER = "openai";
  process.env.OPENAI_API_KEY = "sk-test";
  process.env.OPENAI_BASE_URL = "http://provider.test/v1";
  process.env.LLM_MODEL_ID = "main-model";
  process.env.LLM_FAST_MODEL_ID = "fast-model";
});

afterEach(() => {
  process.env = { ...saved };
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

/** Everything reachable from a value, own and hidden properties included (JSON.stringify would skip them). */
function deep(value: unknown): string {
  return inspect(value, { depth: null, showHidden: true, maxStringLength: null, maxArrayLength: null });
}

function spyConsole() {
  const lines: string[] = [];
  for (const method of ["log", "info", "warn", "error", "debug"] as const) {
    vi.spyOn(console, method).mockImplementation((...args: unknown[]) => {
      lines.push(args.map((arg) => (typeof arg === "string" ? arg : deep(arg))).join(" "));
    });
  }
  return lines;
}

const encoder = new TextEncoder();

function chunk(content: string) {
  return `data: ${JSON.stringify({ id: "c1", object: "chat.completion.chunk", created: 1, model: "m", choices: [{ index: 0, delta: { content }, finish_reason: null }] })}\n\n`;
}

async function run() {
  const seen: string[] = [];
  let failure: unknown;
  try {
    for await (const delta of getLlm().text({
      role: "main",
      instructions: "be brief",
      messages: [
        { role: "user", content: HISTORY_SECRET },
        { role: "assistant", content: "ok" },
        { role: "user", content: SECRET },
      ],
    })) {
      seen.push(delta);
    }
  } catch (error) {
    failure = error;
  }
  return { seen, failure };
}

describe("llm.text provider failures", () => {
  it("throws a safe error when the request is rejected, and logs nothing the user typed", async () => {
    const logged = spyConsole();
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(new Response(JSON.stringify({ error: { message: "bad request" } }), { status: 400, headers: { "content-type": "application/json" } })));
    const { failure } = await run();
    expect(failure).toBeInstanceOf(ProviderError);
    expect(String((failure as Error).message)).not.toContain("0812345678");
    expect(deep(failure)).not.toContain("0812345678");
    expect(deep(failure)).not.toContain("0899999999");
    const output = logged.join("\n");
    expect(output).not.toContain("0812345678");
    expect(output).not.toContain("0899999999");
  });

  it("throws when the stream breaks after some text, instead of ending quietly", async () => {
    const logged = spyConsole();
    // `error()` drops chunks still queued, so fail on the pull after the first chunk was read.
    let pulls = 0;
    const body = new ReadableStream<Uint8Array>({
      async pull(controller) {
        pulls += 1;
        if (pulls === 1) {
          controller.enqueue(encoder.encode(chunk("ขั้นตอนแรก")));
        } else {
          await new Promise((resolve) => setTimeout(resolve, 50)); // let the first delta reach the reader
          controller.error(new TypeError("terminated"));
        }
      },
    });
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(new Response(body, { status: 200, headers: { "content-type": "text/event-stream" } })));
    const { seen, failure } = await run();
    expect(seen.join("")).toBe("ขั้นตอนแรก");
    expect(failure).toBeInstanceOf(ProviderError);
    expect(logged.join("\n")).not.toContain("0812345678");
    expect(logged.join("\n")).not.toContain("0899999999");
  });

  it("throws when the provider sends an error event mid-stream", async () => {
    const logged = spyConsole();
    const body = new ReadableStream<Uint8Array>({
      start(controller) {
        controller.enqueue(encoder.encode(chunk("ขั้นตอนแรก")));
        controller.enqueue(encoder.encode(`data: ${JSON.stringify({ error: { message: "upstream overloaded", type: "server_error" } })}\n\n`));
        controller.close();
      },
    });
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(new Response(body, { status: 200, headers: { "content-type": "text/event-stream" } })));
    const { seen, failure } = await run();
    expect(seen.join("")).toBe("ขั้นตอนแรก");
    expect(failure).toBeInstanceOf(ProviderError);
    expect(logged.join("\n")).not.toContain("0812345678");
  });

  it("still streams a healthy reply to the end without error", async () => {
    const logged = spyConsole();
    const body = new ReadableStream<Uint8Array>({
      start(controller) {
        controller.enqueue(encoder.encode(chunk("สวัสดี")));
        controller.enqueue(encoder.encode(chunk("ครับ")));
        controller.enqueue(encoder.encode(`data: ${JSON.stringify({ id: "c1", object: "chat.completion.chunk", created: 1, model: "m", choices: [{ index: 0, delta: {}, finish_reason: "stop" }] })}\n\n`));
        controller.enqueue(encoder.encode("data: [DONE]\n\n"));
        controller.close();
      },
    });
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(new Response(body, { status: 200, headers: { "content-type": "text/event-stream" } })));
    const { seen, failure } = await run();
    expect(failure).toBeUndefined();
    expect(seen.join("")).toBe("สวัสดีครับ");
    expect(logged).toEqual([]);
  });
});

describe("reasoning effort", () => {
  function completion() {
    return new Response(
      JSON.stringify({
        id: "c1",
        object: "chat.completion",
        created: 1,
        model: "m",
        choices: [{ index: 0, message: { role: "assistant", content: '{"ok":true}' }, finish_reason: "stop" }],
        usage: { prompt_tokens: 1, completion_tokens: 1, total_tokens: 2 },
      }),
      { status: 200, headers: { "content-type": "application/json" } },
    );
  }

  async function sentBody(role: "main" | "fast"): Promise<Record<string, unknown>> {
    const fetchMock = vi.fn().mockResolvedValue(completion());
    vi.stubGlobal("fetch", fetchMock);
    const { z } = await import("zod");
    await getLlm().object({ role, instructions: "classify", prompt: "x", schema: z.object({ ok: z.boolean() }) });
    return JSON.parse(String(fetchMock.mock.calls[0][1].body)) as Record<string, unknown>;
  }

  it("asks the fast model for no reasoning by default, so the intent step stays quick", async () => {
    process.env.LLM_FAST_MODEL_ID = "gpt-6-luna";
    expect((await sentBody("fast")).reasoning_effort).toBe("none");
  });

  it("leaves the main model's reasoning at the provider default unless configured", async () => {
    process.env.LLM_MODEL_ID = "gpt-6.2-sol";
    expect((await sentBody("main")).reasoning_effort).toBeUndefined();
    process.env.LLM_MAIN_REASONING = "low";
    expect((await sentBody("main")).reasoning_effort).toBe("low");
  });

  it("leaves reasoning to the provider on OpenRouter unless configured", async () => {
    process.env.LLM_PROVIDER = "openrouter";
    process.env.OPENROUTER_API_KEY = "sk-test";
    process.env.LLM_FAST_MODEL_ID = "anthropic/claude-haiku-5.5";
    expect((await sentBody("fast")).reasoning_effort).toBeUndefined();
  });

  it("can hand the fast model's reasoning back to the provider default", async () => {
    process.env.LLM_FAST_MODEL_ID = "gpt-6-luna";
    process.env.LLM_FAST_REASONING = "provider-default";
    expect((await sentBody("fast")).reasoning_effort).toBeUndefined();
  });
});
