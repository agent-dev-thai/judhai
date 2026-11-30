import { afterEach, describe, expect, it, vi } from "vitest";

import { messageText } from "@/lib/chat-transport";
import { SAMPLE_CASE_IDS } from "@/lib/demo-cases";
import { ChatRunError, foldChatStream, runChat } from "@/server/chat-fold";
import { query, vectorLiteral } from "@/server/db";
import * as intentModule from "@/server/intent";
import * as llmModule from "@/server/llm";
import { fakeEmbedding } from "@/server/llm";
import { CASE_QUESTION } from "@/server/report";
import { tokenize } from "@/server/thai";

const turn = (role: "user" | "assistant", text: string) => ({ role, text });
const body = (messages: { role: "user" | "assistant"; text: string }[]) => ({
  messages,
  locale: "th" as const,
  context: {},
});

afterEach(() => vi.restoreAllMocks());

describe("runChat", () => {
  it("folds a question into an answer message", async () => {
    const url = "https://example.go.th/id";
    const text = "ค่าธรรมเนียมการทำบัตรประจำตัวประชาชน กรณีบัตรหาย 100 บาท";
    await query(
      "insert into domains (domain, tier, status, name_th, scope, crawl_tier) values ('example.go.th','T1','active','สำนักงานเขตตัวอย่าง','bangkok','A')",
    );
    await query("insert into pages (url, domain, status) values ($1,'example.go.th','indexed')", [url]);
    const [document] = await query<{ id: string }>(
      `insert into documents (page_url, domain, canonical_url, title, content_hash, fetched_at, scope, kind)
       values ($1,'example.go.th',$1,'บัตรประชาชน','hash-id',now(),'bangkok','service_info') returning id`,
      [url],
    );
    await query(
      `insert into chunks (document_id, ordinal, heading_path, text, token_count, embedding, tsv)
       values ($1,0,'บัตรหาย',$2,20,$3::vector,to_tsvector('simple',$4))`,
      [document.id, text, vectorLiteral(fakeEmbedding(text, 1024)), tokenize(text).join(" ").toLowerCase()],
    );
    const message = await runChat(body([turn("user", "ทำบัตรประชาชนใหม่ บัตรหาย ค่าธรรมเนียมเท่าไหร่")]));
    expect(message.role).toBe("assistant");
    // The seeded page makes this a found answer (an empty index gives a not_found answer with no text).
    const answer = message.parts.find((part) => part.type === "data-answer");
    expect(answer?.type === "data-answer" && answer.data.not_found).toBe(false);
    expect(message.parts.map((part) => part.type)).toContain("text");
  });

  it("asks for the district, then files the report when it is given", async () => {
    const first = "ไฟดับหน้าบ้าน แจ้งปัญหา";
    const asked = await runChat(body([turn("user", first)]));
    const clarify = asked.parts.find((part) => part.type === "data-clarify");
    expect(clarify, "first turn should ask for the district").toBeDefined();
    expect(clarify?.type === "data-clarify" ? clarify.data.kind : undefined).toBe("district");

    const done = await runChat(
      body([turn("user", first), turn("assistant", messageText(asked)), turn("user", "บางนา")]),
    );
    expect(done.parts.some((part) => part.type === "data-report")).toBe(true);
  });

  it("returns the case status for a sample case id", async () => {
    const message = await runChat(
      body([turn("user", "ติดตามเรื่อง"), turn("assistant", CASE_QUESTION.th), turn("user", SAMPLE_CASE_IDS[0])]),
    );
    expect(message.parts.some((part) => part.type === "data-case-status")).toBe(true);
  });

  it("rejects with ChatRunError, without user text, when the pipeline fails", async () => {
    const question = "คำถามลับเฉพาะ 12345";
    vi.spyOn(llmModule, "getLlm").mockImplementation(() => {
      throw new Error(`provider failed on prompt: ${question}`);
    });
    vi.spyOn(console, "log").mockImplementation(() => undefined);
    const error = await runChat(body([turn("user", question)])).catch((caught: unknown) => caught);
    expect(error).toBeInstanceOf(ChatRunError);
    expect((error as Error).name).toBe("ChatRunError");
    expect((error as Error).message).not.toContain(question);
  });

  it("rejects with ChatRunError when the request is already aborted", async () => {
    const controller = new AbortController();
    controller.abort();
    await expect(runChat(body([turn("user", "ไฟดับหน้าบ้าน แจ้งปัญหา")]), controller.signal)).rejects.toBeInstanceOf(
      ChatRunError,
    );
  });

  it("rejects with ChatRunError('aborted') promptly when a model call hangs past the signal", async () => {
    vi.spyOn(console, "log").mockImplementation(() => undefined);
    // A classifier call that never settles and ignores the signal, like a stalled provider request.
    vi.spyOn(intentModule, "classify").mockImplementation(() => new Promise(() => undefined));
    const started = Date.now();
    const error = await runChat(body([turn("user", "สวัสดี")]), AbortSignal.timeout(50)).catch((caught: unknown) => caught);
    expect(error).toBeInstanceOf(ChatRunError);
    expect((error as Error).message).toContain("aborted");
    expect(Date.now() - started).toBeLessThan(2_000);
  });

  it("reports an abort that ends the stream with an error as 'aborted'", async () => {
    const controller = new AbortController();
    const stream = new ReadableStream({
      start(c) {
        c.enqueue({ type: "start" });
        controller.abort();
        c.enqueue({ type: "error", errorText: "aborted" });
        c.close();
      },
    });
    const error = await foldChatStream(stream, controller.signal).catch((caught: unknown) => caught);
    expect(error).toBeInstanceOf(ChatRunError);
    expect((error as Error).message).toContain("aborted");
  });

  it("rejects with ChatRunError on an empty stream", async () => {
    const stream = new ReadableStream({ start: (controller) => controller.close() });
    await expect(foldChatStream(stream)).rejects.toBeInstanceOf(ChatRunError);
  });
});
