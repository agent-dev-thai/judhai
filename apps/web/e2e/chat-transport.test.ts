/**
 * Drives the app's real transport against a real server for this checkout. The harness starts
 * that server itself (e2e/global-setup.ts) with the fake provider and an empty index, so every
 * question is answered `not_found` and "hi" is unclear, whatever runs on :3000.
 */
import { readUIMessageStream } from "ai";
import { describe, expect, inject, it } from "vitest";

import { createChatTransport } from "@/lib/chat-transport";
import type { ChatMessage } from "@/lib/chat-types";

const APP_URL = inject("fakeAppUrl");

async function send(text: string, locale: "th" | "en" = "th") {
  const intents: unknown[] = [];
  const transport = createChatTransport(() => ({
    locale,
    threadId: crypto.randomUUID(),
    context: {},
  }), `${APP_URL}/api/chat`);
  const user: ChatMessage = {
    id: "u1",
    role: "user",
    parts: [{ type: "text", text }],
  };
  const chunks = await transport.sendMessages({
    trigger: "submit-message",
    chatId: "e2e",
    messageId: undefined,
    messages: [user],
    abortSignal: undefined,
  });

  let last: ChatMessage | undefined;
  for await (const message of readUIMessageStream<ChatMessage>({
    stream: chunks.pipeThrough(
      new TransformStream({
        transform(chunk, controller) {
          if (chunk.type === "data-intent") intents.push(chunk);
          controller.enqueue(chunk);
        },
      }),
    ),
    terminateOnError: true,
  })) {
    last = message;
  }
  return { message: last, intents };
}

describe("POST /api/chat (fake provider, empty index)", () => {
  it("answers an ask with data-answer not_found: true", async () => {
    const { message, intents } = await send("ต่ออายุบัตรประชาชนต้องใช้เอกสารอะไรบ้าง");

    expect(message?.role).toBe("assistant");
    const answer = message?.parts.find((part) => part.type === "data-answer");
    expect(answer).toBeDefined();
    expect(answer?.type === "data-answer" && answer.data.not_found).toBe(true);

    // data-intent is transient: seen on the stream, not stored on the message.
    expect(intents).toHaveLength(1);
    expect(message?.parts.some((part) => part.type === "data-intent")).toBe(false);
  });

  it("answers an unclear message with a data-clarify part", async () => {
    const { message } = await send("hi", "en");
    const clarify = message?.parts.find((part) => part.type === "data-clarify");
    expect(clarify?.type === "data-clarify" && clarify.data.kind).toBe("intent");
  });
});
