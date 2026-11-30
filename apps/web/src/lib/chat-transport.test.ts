import { afterEach, describe, expect, it, vi } from "vitest";

import {
  buildChatRequestBody,
  ChatRequestError,
  chatFailureOf,
  contextStart,
  createChatTransport,
  guardedFetch,
  isFailedSend,
  MAX_TURNS,
  parseChoiceMarker,
} from "@/lib/chat-transport";
import type { ChatMessage } from "@/lib/chat-types";
import { resetReaderForTest, saveAgeChoice } from "@/lib/reader";

afterEach(() => {
  vi.restoreAllMocks();
});

const state = { locale: "en" as const, threadId: "T-1", context: { district: "bangna" } };

function turn(i: number): ChatMessage {
  return {
    id: `m${i}`,
    role: i % 2 === 0 ? "user" : "assistant",
    parts: [{ type: "text", text: `turn ${i}` }],
  };
}

describe("buildChatRequestBody", () => {
  it("keeps the last six turns as text, newest last", () => {
    const messages = Array.from({ length: 9 }, (_, i) => turn(i));
    const body = buildChatRequestBody(messages, state);
    expect(body.messages).toHaveLength(MAX_TURNS);
    expect(body.messages.at(-1)).toEqual({ role: "user", text: "turn 8" });
    expect(body).toMatchObject({ locale: "en", thread_id: "T-1", context: { district: "bangna" } });
  });

  it("sends a document photo with its own turn only, and carries the reading forward as text", () => {
    const photo = "data:image/jpeg;base64,/9j/AAAA";
    const asked: ChatMessage = {
      id: "u1",
      role: "user",
      parts: [{ type: "file", mediaType: "image/jpeg", url: photo }, { type: "text", text: "what is this?" }],
    };
    expect(buildChatRequestBody([asked], state).messages).toEqual([{ role: "user", text: "what is this?", image: photo }]);
    const read: ChatMessage = {
      id: "a1",
      role: "assistant",
      parts: [
        { type: "data-block", data: { kind: "doc-reader", question: "Traffic fine", fields: [{ label: "Due", value: "15 Dec" }], photo: false } },
        { type: "text", text: "Pay by 15 Dec." },
      ],
    };
    const next = buildChatRequestBody([asked, read, { ...turn(2), id: "u2" }], state).messages;
    expect(next.map((message) => message.image)).toEqual([undefined, undefined, undefined]);
    expect(next[1].text).toBe("[document: Traffic fine; Due: 15 Dec]\n\nPay by 15 Dec.");
  });

  it("asks for spoken lines only in voice mode, and leaves the flag out otherwise", () => {
    const messages = [turn(0)];
    expect(buildChatRequestBody(messages, { ...state, voice: true }).voice).toBe(true);
    expect("voice" in buildChatRequestBody(messages, state)).toBe(false);
    expect("voice" in buildChatRequestBody(messages, { ...state, voice: false })).toBe(false);
  });

  it("sends a choice picker's question with the answer, so the next message reads as its reply", () => {
    const body = buildChatRequestBody(
      [
        { id: "u1", role: "user", parts: [{ type: "text", text: "เบี้ยยังชีพได้เท่าไหร่" }] },
        {
          id: "a1",
          role: "assistant",
          parts: [
            { type: "text", text: "ขึ้นกับอายุ" },
            { type: "data-block", id: "block-choice-picker", data: { kind: "choice-picker", question: "อายุเท่าไหร่", options: ["60–69", "70+"] } },
          ],
        },
        { id: "u2", role: "user", parts: [{ type: "text", text: "70+" }] },
      ],
      state,
    );
    expect(body.messages[1].text).toBe("ขึ้นกับอายุ\n\n[asked the reader: อายุเท่าไหร่ | 60–69 | 70+]");
    expect(parseChoiceMarker(body.messages[1].text)).toEqual({ question: "อายุเท่าไหร่", options: ["60–69", "70+"] });
  });

  it("never sends the chat's own age question as a turn", () => {
    const body = buildChatRequestBody(
      [
        { id: "u1", role: "user", parts: [{ type: "text", text: "ต่ออายุบัตรประชาชน" }] },
        {
          id: "a1",
          role: "assistant",
          parts: [{ type: "data-clarify", data: { kind: "age", question: "คุณอายุช่วงไหน", options: [{ value: "skip", label: "ไม่ระบุ" }] } }],
        },
        { id: "u2", role: "user", parts: [{ type: "text", text: "ที่เขตบางนา" }] },
      ],
      state,
    );
    expect(body.messages).toEqual([
      { role: "user", text: "ต่ออายุบัตรประชาชน" },
      { role: "user", text: "ที่เขตบางนา" },
    ]);
  });

  it("caps the newest user message at 1,000 characters", () => {
    const body = buildChatRequestBody(
      [{ id: "u", role: "user", parts: [{ type: "text", text: "ก".repeat(1500) }] }],
      state,
    );
    expect(body.messages[0].text).toHaveLength(1000);
  });

  it("sends a clarify-only assistant turn as its question and skips empty turns", () => {
    const body = buildChatRequestBody(
      [
        { id: "u1", role: "user", parts: [{ type: "text", text: "เสาไฟเอียง" }] },
        {
          id: "a1",
          role: "assistant",
          parts: [{ type: "data-clarify", data: { kind: "district", question: "ปัญหาอยู่ในเขตไหน" } }],
        },
        { id: "a2", role: "assistant", parts: [{ type: "data-answer", data: { answer_id: "A", not_found: true, refused: false, as_of: null, translated: false, citations: [] } }] },
        { id: "u2", role: "user", parts: [{ type: "text", text: "บางนา" }] },
      ],
      state,
    );
    expect(body.messages).toEqual([
      { role: "user", text: "เสาไฟเอียง" },
      { role: "assistant", text: "ปัญหาอยู่ในเขตไหน" },
      { role: "user", text: "บางนา" },
    ]);
  });

  it("keeps a voice reply cut off after its first spoken lines as those lines, so history does not drop it", () => {
    const body = buildChatRequestBody(
      [
        { id: "u1", role: "user", parts: [{ type: "text", text: "ต่อบัตรที่ไหน" }] },
        {
          id: "a1",
          role: "assistant",
          parts: [
            {
              type: "data-spoken",
              id: "spoken",
              data: {
                lines: [
                  { text: "อันนี้เป็นคำแนะนำทั่วไปนะคะ", sig: "a", kind: "opening" },
                  { text: "ไปที่สำนักงานเขตค่ะ", sig: "b", kind: "body" },
                ],
                general: true,
                done: false,
              },
            },
          ],
        },
        { id: "u2", role: "user", parts: [{ type: "text", text: "ใช้เอกสารอะไร" }] },
      ],
      state,
    );
    expect(body.messages[1]).toEqual({ role: "assistant", text: "อันนี้เป็นคำแนะนำทั่วไปนะคะ ไปที่สำนักงานเขตค่ะ" });
  });

  it("prefers the written answer over spoken lines", () => {
    const body = buildChatRequestBody(
      [
        {
          id: "a1",
          role: "assistant",
          parts: [
            { type: "data-spoken", id: "spoken", data: { lines: [{ text: "พูด", sig: "a", kind: "body" }], general: false, done: true } },
            { type: "text", text: "เขียน" },
          ],
        },
      ],
      state,
    );
    expect(body.messages).toEqual([{ role: "assistant", text: "เขียน" }]);
  });

  it("sends a report-only or status-only assistant turn as a short marker, so the server sees the flow ended", () => {
    const report = {
      report_id: "R-TEST0001",
      status: "draft" as const,
      district: { slug: "bangna", name: "บางนา" },
      created_at: "2026-11-25T00:00:00Z",
      is_mock: true,
      cases: [],
    };
    const body = buildChatRequestBody(
      [
        { id: "a1", role: "assistant", parts: [{ type: "data-report", data: report }] },
        {
          id: "a2",
          role: "assistant",
          parts: [{ type: "data-case-status", data: { cases: [{ case_id: "C-TEST0001" } as never, { case_id: "C-TEST0002" } as never] } }],
        },
        { id: "u1", role: "user", parts: [{ type: "text", text: "next" }] },
      ],
      state,
    );
    expect(body.messages).toEqual([
      { role: "assistant", text: "[sample report R-TEST0001: draft]" },
      { role: "assistant", text: "[sample case status: C-TEST0001, C-TEST0002]" },
      { role: "user", text: "next" },
    ]);
  });

  it("sends guidance as the assistant's turn: a guidance-only reply alone, a mixed reply after the official text", () => {
    const answer = { answer_id: "A", not_found: false, refused: false, as_of: null, translated: false, citations: [] };
    const body = buildChatRequestBody(
      [
        { id: "u1", role: "user", parts: [{ type: "text", text: "first question" }] },
        {
          id: "a1",
          role: "assistant",
          parts: [
            { type: "data-guidance", id: "G-1", data: { text: "general advice only" } },
            { type: "data-answer", data: answer },
          ],
        },
        { id: "u2", role: "user", parts: [{ type: "text", text: "second question" }] },
        {
          id: "a2",
          role: "assistant",
          parts: [
            { type: "text", text: "official part [1]", state: "done" },
            { type: "data-guidance", id: "G-2", data: { text: "and some guidance" } },
            { type: "data-answer", data: answer },
          ],
        },
        { id: "u3", role: "user", parts: [{ type: "text", text: "follow-up" }] },
      ],
      state,
    );
    expect(body.messages).toEqual([
      { role: "user", text: "first question" },
      { role: "assistant", text: "general advice only" },
      { role: "user", text: "second question" },
      { role: "assistant", text: "official part [1]\n\nand some guidance" },
      { role: "user", text: "follow-up" },
    ]);
  });
});

describe("createChatTransport", () => {
  async function sentContext(): Promise<unknown> {
    const fetchMock = vi.fn().mockResolvedValue(new Response("data: [DONE]\n\n", { status: 200 }));
    vi.stubGlobal("fetch", fetchMock);
    const transport = createChatTransport(() => state, "/api/chat");
    await transport.sendMessages({
      trigger: "submit-message",
      chatId: "T-1",
      messageId: undefined,
      messages: [turn(0)],
      abortSignal: undefined,
    });
    vi.unstubAllGlobals();
    return JSON.parse(fetchMock.mock.calls[0][1].body).context;
  }

  it("adds the reader's stored age band to the context, and nothing when there is none", async () => {
    window.localStorage.clear();
    resetReaderForTest();
    expect(await sentContext()).toEqual({ district: "bangna" });
    saveAgeChoice("60_plus");
    expect(await sentContext()).toEqual({ district: "bangna", age_band: "60_plus" });
    saveAgeChoice("skip");
    expect(await sentContext()).toEqual({ district: "bangna" });
  });
});

describe("contextStart", () => {
  it("is the index of the oldest message the next answer uses, counting only turns that are sent", () => {
    // The next request carries the new question too, so only MAX_TURNS - 1 of the messages on screen go with it.
    const eight = Array.from({ length: 8 }, (_, i) => turn(i));
    expect(contextStart(eight)).toBe(3);
    // The same window buildChatRequestBody sends once the next question is added.
    const next: ChatMessage = { id: "m8", role: "user", parts: [{ type: "text", text: "turn 8" }] };
    expect(buildChatRequestBody([...eight, next], state).messages[0].text).toBe("turn 3");
    // An empty turn is not sent, so it does not use up the window.
    const withEmpty: ChatMessage[] = [...eight.slice(0, 4), { id: "e", role: "assistant", parts: [] }, ...eight.slice(4)];
    expect(contextStart(withEmpty)).toBe(3);
  });

  it("is 0 when every message fits in the window", () => {
    expect(contextStart([])).toBe(0);
    expect(contextStart(Array.from({ length: MAX_TURNS - 1 }, (_, i) => turn(i)))).toBe(0);
    expect(contextStart(Array.from({ length: MAX_TURNS }, (_, i) => turn(i)))).toBe(1);
  });

  it("does not move while a reply is still streaming", () => {
    const seven = Array.from({ length: 7 }, (_, i) => turn(i));
    // Seven messages, the newest a question; its reply starts streaming.
    const before = contextStart(seven);
    const streaming: ChatMessage = { id: "m7", role: "assistant", parts: [{ type: "text", text: "half a reply", state: "streaming" }] };
    expect(contextStart([...seven, streaming], { streaming: true })).toBe(before);
    // Once it is done, it is a turn like any other.
    expect(contextStart([...seven, { ...streaming, parts: [{ type: "text", text: "done", state: "done" }] }])).toBe(before + 1);
  });
});

describe("chat request failures", () => {
  const ok = () => new Response("data: [DONE]\n\n", { status: 200 });
  const status = (code: number) =>
    new Response(JSON.stringify({ error: { message: "Too many requests" } }), { status: code });

  it("names the failure from the HTTP status and never keeps the server text", async () => {
    for (const [code, kind] of [
      [429, "rate_limited"],
      [400, "invalid"],
      [422, "invalid"],
      [500, "generic"],
      [503, "generic"],
    ] as const) {
      const fetchImpl = vi.fn().mockResolvedValue(status(code));
      const error = await guardedFetch(fetchImpl)("/api/chat", {}).catch((e: unknown) => e);
      expect(error).toBeInstanceOf(ChatRequestError);
      expect(chatFailureOf(error)).toBe(kind);
      expect(String((error as Error).message)).not.toContain("Too many requests");
    }
  });

  it("calls a request that could not be made offline only when the device says it is offline", async () => {
    const fetchImpl = vi.fn().mockRejectedValue(new TypeError("Failed to fetch"));
    const onLine = vi.spyOn(navigator, "onLine", "get");

    onLine.mockReturnValue(false);
    const offline = await guardedFetch(fetchImpl)("/api/chat", {}).catch((e: unknown) => e);
    expect(offline).toBeInstanceOf(ChatRequestError);
    expect((offline as ChatRequestError).kind).toBe("offline");
    expect(chatFailureOf(offline)).toBe("offline");

    // Online, the same TypeError is a CORS, DNS or server-reset failure: generic, but still a failed send.
    onLine.mockReturnValue(true);
    const online = await guardedFetch(fetchImpl)("/api/chat", {}).catch((e: unknown) => e);
    expect(online).toBeInstanceOf(ChatRequestError);
    expect((online as ChatRequestError).kind).toBe("generic");
    expect(chatFailureOf(online)).toBe("generic");
    expect(isFailedSend(online)).toBe(true);
  });

  it("lets an abort through untouched, so Stop is not an error", async () => {
    const abort = new DOMException("Aborted", "AbortError");
    const fetchImpl = vi.fn().mockRejectedValue(abort);
    await expect(guardedFetch(fetchImpl)("/api/chat", {})).rejects.toBe(abort);
  });

  it("passes a successful response through", async () => {
    const response = ok();
    await expect(guardedFetch(vi.fn().mockResolvedValue(response))("/api/chat", {})).resolves.toBe(response);
  });

  it("calls anything else, such as a broken stream, generic and not a failed send", () => {
    expect(chatFailureOf(new Error("internal: database down"))).toBe("generic");
    expect(isFailedSend(new Error("internal: database down"))).toBe(false);
    expect(isFailedSend(new ChatRequestError("offline"))).toBe(true);
  });
});
