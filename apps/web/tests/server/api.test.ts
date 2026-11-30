import { afterEach, describe, expect, it, vi } from "vitest";

import { POST as chat } from "@/app/api/chat/route";
import { POST as submit } from "@/app/api/reports/[id]/submit/route";
import { GET as coverage } from "@/app/api/coverage/route";
import { GET as domains } from "@/app/api/domains/route";
import { GET as health } from "@/app/api/health/route";
import { answer, type AnswerChunk } from "@/server/answer";
import { allowRequest } from "@/server/chat";
import { query, vectorLiteral } from "@/server/db";
import { keywordIntent } from "@/server/intent";
import * as llmModule from "@/server/llm";
import { fakeEmbedding, type Llm } from "@/server/llm";
import { verifySpoken } from "@/server/speech/sign";
import {
  GUIDANCE_CLOSING,
  GUIDANCE_OPENING,
  NOT_FOUND_LINE,
  REFUSAL_LINE,
  SPOKEN_ID,
} from "@/server/spoken";
import type { PlanTask } from "@/server/plan";
import * as retrieveModule from "@/server/retrieve";
import type { Hit } from "@/server/retrieve";
import { tokenize } from "@/server/thai";
import { SAMPLE_CASE_IDS, getDemoCase, getDemoReport } from "@/lib/demo-cases";
import type { Report, SpokenData } from "@/lib/chat-types";

type Chunk = { type: string; [key: string]: unknown };

async function events(response: Response): Promise<Chunk[]> {
  const lines = (await response.text()).split("\n").filter((line) => line.startsWith("data: ")).map((line) => line.slice(6));
  expect(lines.at(-1)).toBe("[DONE]");
  // `data-block` parts (hotline, quick replies, …) ride alongside the answer; the sequence tests below
  // are about the answer's own parts, and block selection is covered by src/server/blocks.test.ts.
  return lines
    .slice(0, -1)
    .map((line) => JSON.parse(line) as Chunk)
    .filter((chunk) => chunk.type !== "data-block");
}

function post(text: string, locale = "th", extra: Record<string, unknown> = {}) {
  return chat(
    new Request("http://test/api/chat", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ messages: [{ role: "user", text }], locale, thread_id: "t1", ...extra }),
    }),
  );
}

/** The calendar day in Bangkok, as readers see dates. */
const bangkokDay = (date: Date) => new Date(date.getTime() + 7 * 3_600_000).toISOString().slice(0, 10);

async function addPage(
  domain: string,
  url: string,
  text: string,
  options: { status?: string; daysOld?: number; fetchedAt?: Date } = {},
) {
  const fetched = options.fetchedAt ?? new Date(Date.now() - (options.daysOld ?? 1) * 86_400_000);
  await query(
    "insert into domains (domain, tier, status, name_th, scope, crawl_tier) values ($1,'T1',$2,'สำนักงานเขตตัวอย่าง','bangkok','A') on conflict do nothing",
    [domain, options.status ?? "active"],
  );
  await query("insert into pages (url, domain, status) values ($1,$2,'indexed')", [url, domain]);
  const [document] = await query<{ id: string }>(
    `insert into documents (page_url, domain, canonical_url, title, content_hash, fetched_at, scope, kind)
     values ($1,$2,$1,'การแจ้งย้ายที่อยู่',$3,$4,'bangkok','service_info') returning id`,
    [url, domain, `hash-${url}`, fetched],
  );
  await query(
    `insert into chunks (document_id, ordinal, heading_path, text, token_count, embedding, tsv)
     values ($1,0,'การแจ้งย้าย',$2,20,$3::vector,to_tsvector('simple',$4))`,
    [document.id, text, vectorLiteral(fakeEmbedding(text, 1024)), tokenize(text).join(" ").toLowerCase()],
  );
}

afterEach(() => vi.restoreAllMocks());

describe("health and coverage", () => {
  it("report an empty index honestly", async () => {
    expect(await (await health()).json()).toEqual({ status: "ok", provider: "fake", last_crawl_at: null });
    expect(await (await coverage()).json()).toEqual({
      domains: 0, domains_with_pages: 0, pages: 0, chunks: 0, by_level: {}, by_tier: {}, last_crawl_at: null,
    });
  });
});

describe("POST /api/chat", () => {
  it("answers not-found on an empty index and never guesses", async () => {
    const response = await post("ย้ายมาอยู่เขตบางนา ต้องไปทำอะไรที่สำนักงานเขตบ้าง");
    expect(response.status).toBe(200);
    expect(response.headers.get("x-vercel-ai-ui-message-stream")).toBe("v1");
    expect(response.headers.get("content-type")).toContain("text/event-stream");
    const chunks = await events(response);
    expect(chunks.map((chunk) => chunk.type)).toEqual(["start", "data-intent", "data-answer", "finish"]);
    expect(chunks[1]).toEqual({ type: "data-intent", data: { intent: "ask", confidence: 0.6 }, transient: true });
    expect(chunks[2].data).toMatchObject({ not_found: true, citations: [], as_of: null });
  });

  it("cites only retrieved pages on active official domains", async () => {
    const text = "การแจ้งย้ายที่อยู่ ต้องแจ้งย้ายเข้าที่สำนักงานเขตภายใน 15 วัน พร้อมบัตรประชาชนและทะเบียนบ้าน";
    await addPage("example.go.th", "https://example.go.th/move", text, { daysOld: 3 });
    await addPage("flagged.go.th", "https://flagged.go.th/move", text, { status: "flagged" });
    const chunks = await events(await post("แจ้งย้ายที่อยู่ ต้องใช้เอกสารอะไร ที่สำนักงานเขต"));
    const types = chunks.map((chunk) => chunk.type);
    expect(types.slice(0, 3)).toEqual(["start", "data-intent", "text-start"]);
    expect(types.slice(-3)).toEqual(["source-url", "data-answer", "finish"]);
    const streamed = chunks.filter((chunk) => chunk.type === "text-delta").map((chunk) => chunk.delta).join("");
    expect(streamed.endsWith("[1]")).toBe(true);
    expect(chunks.find((chunk) => chunk.type === "source-url")).toEqual({
      type: "source-url", sourceId: "1", url: "https://example.go.th/move", title: "การแจ้งย้ายที่อยู่",
    });
    const answer = chunks.at(-2)?.data as { not_found: boolean; translated: boolean; as_of: string; citations: { domain: string; trust_tier: string; is_stale: boolean }[] };
    expect(answer.not_found).toBe(false);
    expect(answer.translated).toBe(false);
    expect(answer.citations.map((citation) => citation.domain)).toEqual(["example.go.th"]); // the flagged domain is never cited
    expect(answer.citations[0]).toMatchObject({ trust_tier: "T1", is_stale: false });
    expect(answer.as_of).toBe(bangkokDay(new Date(Date.now() - 3 * 86_400_000)));
  });

  it("dates the answer by the Bangkok day of its oldest source, not the UTC day", async () => {
    // 03:00 in Bangkok is 20:00 the day before in UTC.
    const day = bangkokDay(new Date(Date.now() - 2 * 86_400_000));
    const fetchedAt = new Date(`${day}T03:00:00+07:00`);
    expect(fetchedAt.toISOString().slice(0, 10)).not.toBe(day);
    const text = "การแจ้งย้ายที่อยู่ ต้องแจ้งย้ายเข้าที่สำนักงานเขตภายใน 15 วัน พร้อมบัตรประชาชนและทะเบียนบ้าน";
    await addPage("example.go.th", "https://example.go.th/move", text, { fetchedAt });
    const chunks = await events(await post("แจ้งย้ายที่อยู่ ต้องใช้เอกสารอะไร ที่สำนักงานเขต"));
    const answer = chunks.find((chunk) => chunk.type === "data-answer")?.data as { as_of: string | null; citations: unknown[] };
    expect(answer.citations).toHaveLength(1);
    expect(answer.as_of).toBe(day);
  });

  it("marks a stale source, and a translated answer in English", async () => {
    await addPage("example.go.th", "https://example.go.th/id", "ค่าธรรมเนียมการทำบัตรประจำตัวประชาชน กรณีบัตรหาย 100 บาท", { daysOld: 45 });
    const thai = await events(await post("ทำบัตรประชาชนใหม่ บัตรหาย ค่าธรรมเนียมเท่าไหร่"));
    expect((thai.at(-2)?.data as { citations: { is_stale: boolean }[] }).citations[0].is_stale).toBe(true);
    const english = await events(await post("ค่าธรรมเนียม บัตรประชาชน บัตรหาย", "en"));
    expect((english.at(-2)?.data as { translated: boolean }).translated).toBe(true);
  });

  it("asks back when the intent is unclear, and routes report and status messages", async () => {
    expect((await events(await post("??"))).map((chunk) => chunk.type)).toEqual(["start", "data-intent", "data-clarify", "finish"]);
    expect((await events(await post("เสาไฟหน้าปากซอยเอียง ทางเท้าทรุด")))[1].data).toMatchObject({ intent: "report" });
    expect((await events(await post("เรื่องที่แจ้งไว้ถึงไหนแล้ว")))[1].data).toMatchObject({ intent: "status" });
  });

  it("explains what it can do, with live coverage, when asked about itself", async () => {
    await addPage("example.go.th", "https://example.go.th/a", "การแจ้งย้ายที่อยู่ ต้องแจ้งที่สำนักงานเขตภายใน 15 วัน");
    const chunks = await events(await post("ตอบอะไรได้บ้าง"));
    expect(chunks.map((chunk) => chunk.type)).toEqual(["start", "data-intent", "text-start", "text-delta", "text-end", "finish"]);
    expect(chunks[1].data).toMatchObject({ intent: "help" });
    const text = String(chunks[3].delta);
    expect(text).toContain("ค้นได้ 1 หน้า จาก 1 เว็บไซต์ราชการ");
    expect(text).toContain("สำนักงานเขตตัวอย่าง");
    expect(text).toContain("คำแนะนำทั่วไปจาก AI");
    expect(text).not.toContain("เท่านั้น");
    expect(text).not.toContain("ไม่พบข้อมูล");
    // Report and status work now, as simulations.
    expect(text).not.toContain("อยู่ระหว่างพัฒนา");
    expect(text).toContain("จำลอง");
    const english = await events(await post("hello, what can you do?", "en"));
    expect(String(english[3].delta)).toContain("1 pages from 1 official websites");
    expect(String(english[3].delta)).not.toContain("still being built");
    expect(String(english[3].delta)).toMatch(/simulated/);
  });

  it("rejects a message that is too long, or a thread that does not end with the user", async () => {
    expect((await post("ก".repeat(1001))).status).toBe(422);
    const assistantLast = await chat(
      new Request("http://test/api/chat", { method: "POST", body: JSON.stringify({ messages: [{ role: "assistant", text: "hi" }] }) }),
    );
    expect(assistantLast.status).toBe(422);
    expect((await chat(new Request("http://test/api/chat", { method: "POST", body: "not json" }))).status).toBe(422);
  });

  it("does not log the question text", async () => {
    const logged: string[] = [];
    vi.spyOn(console, "log").mockImplementation((line: unknown) => void logged.push(String(line)));
    await events(await post("ข้อความลับเฉพาะการทดสอบ 0812345678"));
    expect(logged.some((line) => line.includes('"event":"chat"'))).toBe(true);
    expect(logged.join("\n")).not.toContain("0812345678");
  });

  it("ends the reply as a generic error, never as a finished answer, when the provider fails mid-reply", async () => {
    const logged: string[] = [];
    vi.spyOn(console, "log").mockImplementation((line: unknown) => void logged.push(String(line)));
    const failing: Llm = {
      name: "openai",
      object: () => Promise.reject(new Error("not used")),
      async *text() {
        yield "ขั้นตอนแรกคือ";
        throw new llmModule.ProviderError("model request failed: APICallError 500");
      },
      embed: (text) => Promise.resolve(fakeEmbedding(text, 1024)),
    };
    vi.spyOn(llmModule, "getLlm").mockReturnValue(failing);
    const chunks = await events(await post("แจ้งย้ายที่อยู่ ต้องใช้เอกสารอะไร 0812345678"));
    const types = chunks.map((chunk) => chunk.type);
    expect(types).toContain("text-delta");
    expect(types).toContain("error");
    expect(types).not.toContain("data-answer");
    expect(chunks.find((chunk) => chunk.type === "error")?.errorText).toBe("ขออภัย เกิดข้อผิดพลาด กรุณาลองใหม่อีกครั้ง");
    expect(logged.join("\n")).not.toContain("0812345678");
    expect(logged.some((line) => line.includes('"event":"chat_error"') && line.includes("ProviderError"))).toBe(true);
  });

  it("does not log the question even when LOG_QUESTIONS=true is still set in the environment", async () => {
    process.env.LOG_QUESTIONS = "true";
    try {
      const logged: string[] = [];
      vi.spyOn(console, "log").mockImplementation((line: unknown) => void logged.push(String(line)));
      await events(await post("ข้อความลับเฉพาะการทดสอบ 0812345678"));
      const line = logged.find((entry) => entry.includes('"event":"chat"'));
      expect(line).toBeDefined();
      expect(Object.keys(JSON.parse(line ?? "{}")).sort()).toEqual(["event", "intent", "locale", "ms", "stages", "thread_id"]);
      expect(logged.join("\n")).not.toContain("0812345678");
    } finally {
      process.env.LOG_QUESTIONS = "false";
    }
  });

  it("logs how long each stage took, as numbers only", async () => {
    await addPage("example.go.th", "https://example.go.th/move", "การแจ้งย้ายที่อยู่ ต้องแจ้งย้ายเข้าที่สำนักงานเขตภายใน 15 วัน");
    const logged: string[] = [];
    vi.spyOn(console, "log").mockImplementation((line: unknown) => void logged.push(String(line)));
    await events(await post("แจ้งย้ายที่อยู่ ต้องใช้เอกสารอะไร 0812345678"));
    const line = JSON.parse(logged.find((entry) => entry.includes('"event":"chat"')) ?? "{}") as { stages: Record<string, unknown> };
    expect(Object.keys(line.stages)).toEqual(expect.arrayContaining(["classify_ms", "embed_ms", "search_ms", "retrieve_ms", "first_text_ms"]));
    expect(Object.values(line.stages).every((value) => typeof value === "number" && value >= 0)).toBe(true);
    expect(logged.join("\n")).not.toContain("0812345678");
  });

  it("keeps the question out of the error log, which records only the error type", async () => {
    const logged: string[] = [];
    vi.spyOn(console, "log").mockImplementation((line: unknown) => void logged.push(String(line)));
    vi.spyOn(llmModule, "getLlm").mockImplementation(() => {
      throw new Error("provider rejected prompt: ข้อความลับเฉพาะการทดสอบ 0812345678");
    });
    const body = await (await post("ข้อความลับเฉพาะการทดสอบ 0812345678")).text();
    expect(body).not.toContain("0812345678"); // the client gets the generic text only
    const line = logged.find((entry) => entry.includes('"event":"chat_error"'));
    expect(line).toBeDefined();
    expect(JSON.parse(line ?? "{}")).toEqual({ event: "chat_error", thread_id: "t1", error: "Error" });
    expect(logged.join("\n")).not.toContain("0812345678");
  });
});

/** A stand-in for a real model: replies with the given pieces, one stream chunk each. */
function scriptedLlm(pieces: string[]): Llm {
  return {
    name: "openai",
    object: () => Promise.reject(new Error("not used")),
    async *text() {
      for (const piece of pieces) {
        yield piece;
      }
    },
    embed: (text) => Promise.resolve(fakeEmbedding(text, 1024)),
  };
}

async function runAnswer(pieces: string[], question = "แจ้งย้ายที่อยู่ ต้องใช้เอกสารอะไร ที่สำนักงานเขต", options: { voice?: boolean } = {}) {
  const chunks: AnswerChunk[] = [];
  await answer(
    { llm: scriptedLlm(pieces), intent: { ...keywordIntent(question), intent: "ask" }, question, history: [], locale: "th", voice: options.voice },
    (chunk) => chunks.push(chunk),
  );
  const text = chunks.flatMap((chunk) => (chunk.type === "text-delta" ? [chunk.delta] : [])).join("");
  const meta = chunks.find((chunk) => chunk.type === "data-answer");
  const guidanceChunks = chunks.flatMap((chunk) => (chunk.type === "data-guidance" ? [chunk] : []));
  const spokenChunks = chunks.flatMap((chunk) => (chunk.type === "data-spoken" ? [chunk] : []));
  return {
    chunks,
    text,
    spoken: spokenChunks.at(-1)?.data,
    spokenChunks,
    guidance: guidanceChunks.at(-1)?.data.text,
    guidanceChunks,
    data: meta?.type === "data-answer" ? meta.data : undefined,
  };
}

describe("answers written by a model", () => {
  const page = "การแจ้งย้ายที่อยู่ ต้องแจ้งย้ายเข้าที่สำนักงานเขตภายใน 15 วัน พร้อมบัตรประชาชนและทะเบียนบ้าน";

  it("cites official pages when they answer the question", async () => {
    await addPage("example.go.th", "https://example.go.th/move", page);
    const { text, data, chunks } = await runAnswer(["ต้องแจ้งย้ายเข้า", "ภายใน 15 วัน [1]"]);
    expect(text).toBe("ต้องแจ้งย้ายเข้าภายใน 15 วัน [1]");
    expect(data).toMatchObject({ not_found: false, refused: false });
    expect(data?.general).toBeUndefined();
    expect(data?.citations.map((citation) => citation.url)).toEqual(["https://example.go.th/move"]);
    expect(chunks.some((chunk) => chunk.type === "source-url")).toBe(true);
  });

  it("gives general guidance as its own typed part when no official page covers the question, and never shows the marker", async () => {
    const { text, guidance, data, chunks } = await runAnswer(["GEN", "ERAL:", "\nติดต่อสำนักงานเขต", "ที่คุณมีชื่อในทะเบียนบ้าน"], "บัตรประชาชนหาย ทำไง");
    expect(guidance).toBe("ติดต่อสำนักงานเขตที่คุณมีชื่อในทะเบียนบ้าน");
    expect(text).toBe(""); // nothing is presented as official text
    expect(chunks.some((chunk) => chunk.type === "text-start")).toBe(false);
    expect(data).toMatchObject({ not_found: false, refused: false, citations: [], as_of: null });
    expect(data?.general).toBeUndefined();
    expect(chunks.some((chunk) => chunk.type === "source-url")).toBe(false);
  });

  it("separates the official part from general guidance when pages cover only part of the question", async () => {
    await addPage("example.go.th", "https://example.go.th/move", page);
    const { text, guidance, data, chunks } = await runAnswer([
      "ต้องแจ้งย้ายเข้าภายใน 15 วัน [1]\n",
      "GEN",
      "ERAL: ค่าธรรมเนียม",
      "โดยทั่วไปไม่เสีย",
    ]);
    expect(text).toBe("ต้องแจ้งย้ายเข้าภายใน 15 วัน [1]");
    expect(guidance).toBe("ค่าธรรมเนียมโดยทั่วไปไม่เสีย");
    expect(text).not.toContain("GENERAL");
    expect(data?.citations.map((citation) => citation.url)).toEqual(["https://example.go.th/move"]);
    expect(data?.general).toBeUndefined();
    expect(chunks.filter((chunk) => chunk.type === "source-url")).toHaveLength(1);
    // The official text part is closed before the guidance part is written.
    const types = chunks.map((chunk) => chunk.type);
    expect(types.indexOf("text-end")).toBeLessThan(types.indexOf("data-guidance"));
  });

  it("recognises the marker only at the start of a line", async () => {
    await addPage("example.go.th", "https://example.go.th/move", page);
    const { text, guidance } = await runAnswer(["ดูหัวข้อ GENERAL: ในหน้าเว็บ [1]"]);
    expect(text).toBe("ดูหัวข้อ GENERAL: ในหน้าเว็บ [1]");
    expect(guidance).toBeUndefined();
  });

  it("never counts or shows citation markers inside general guidance", async () => {
    await addPage("example.go.th", "https://example.go.th/move", page);
    const { guidance, data, chunks } = await runAnswer(["ข้อมูลทั่วไป\nGENERAL: ลองถามที่เขต [1] ก่อน"]);
    expect(guidance).toBe("ลองถามที่เขต ก่อน");
    expect(data?.citations).toEqual([]);
    expect(chunks.some((chunk) => chunk.type === "source-url")).toBe(false);
  });

  it("keeps the guidance text growing in one part, not one part per delta", async () => {
    const { guidanceChunks } = await runAnswer(["GENERAL: หนึ่ง ", "สอง ", "สาม"], "บัตรประชาชนหาย ทำไง");
    expect(new Set(guidanceChunks.map((chunk) => chunk.id)).size).toBe(1);
    expect(guidanceChunks.at(-1)?.data.text).toBe("หนึ่ง สอง สาม");
  });

  it("labels a reply as general when the model cites nothing, even without the marker", async () => {
    await addPage("example.go.th", "https://example.go.th/move", page);
    const { data } = await runAnswer(["ลองติดต่อสำนักงานเขตดูนะคะ [9]"]); // [9] is not a supplied source
    expect(data).toMatchObject({ general: true, citations: [] });
  });

  it("can be switched back to strict not-found, with the closest pages listed", async () => {
    process.env.GENERAL_ANSWERS = "off";
    try {
      await addPage("example.go.th", "https://example.go.th/move", page);
      const { data, guidanceChunks } = await runAnswer(["GENERAL: ลองติดต่อสำนักงานเขต"]);
      expect(guidanceChunks).toEqual([]);
      expect(data).toMatchObject({ not_found: true, citations: [] });
      expect(data?.related).toEqual([{ url: "https://example.go.th/move", title: "การแจ้งย้ายที่อยู่", domain: "example.go.th" }]);
    } finally {
      delete process.env.GENERAL_ANSWERS;
    }
  });

  it("drops guidance from a partly sourced answer when general answers are off", async () => {
    process.env.GENERAL_ANSWERS = "off";
    try {
      await addPage("example.go.th", "https://example.go.th/move", page);
      const { text, guidanceChunks, data } = await runAnswer(["ต้องแจ้งภายใน 15 วัน [1]\nGENERAL: เรื่องอื่น"]);
      expect(text).toBe("ต้องแจ้งภายใน 15 วัน [1]");
      expect(guidanceChunks).toEqual([]);
      expect(data?.citations).toHaveLength(1);
    } finally {
      delete process.env.GENERAL_ANSWERS;
    }
  });

  it("emits one source row per citation number even when two numbers share a page", async () => {
    await addPage("example.go.th", "https://example.go.th/move", page);
    await query(
      `insert into chunks (document_id, ordinal, heading_path, text, token_count, embedding, tsv)
       select id, 1, 'ค่าธรรมเนียม', $1, 20, $2::vector, to_tsvector('simple', $3) from documents where page_url = $4`,
      [`${page} และค่าธรรมเนียมการแจ้งย้ายที่อยู่`, vectorLiteral(fakeEmbedding(page, 1024)), tokenize(page).join(" ").toLowerCase(), "https://example.go.th/move"],
    );
    const { chunks, data } = await runAnswer(["แจ้งภายใน 15 วัน [1] และไม่เสียค่าธรรมเนียม [2]"]);
    const rows = chunks.flatMap((chunk) => (chunk.type === "source-url" ? [chunk] : []));
    expect(rows.map((row) => row.sourceId)).toEqual(["1", "2"]);
    expect(new Set(rows.map((row) => row.url)).size).toBe(1);
    expect(data?.citations.map((citation) => citation.source_id)).toEqual(["1", "2"]);
  });

  it("refuses legal advice and politics with a fixed message", async () => {
    const { text, data } = await runAnswer(["REF", "USE"], "พรรคไหนควรได้เป็นรัฐบาล");
    expect(text).toContain("ไม่สามารถให้คำปรึกษาทางกฎหมายหรือความเห็นทางการเมืองได้");
    expect(data).toMatchObject({ refused: true, citations: [] });
  });
});

/** The final state of the one `data-spoken` part, after checking it grew in place and only grew. */
function spokenOf(chunks: { type: string; id?: unknown; data?: unknown }[]): SpokenData | undefined {
  const parts = chunks.filter((chunk) => chunk.type === "data-spoken");
  expect(new Set(parts.map((chunk) => chunk.id))).toEqual(new Set(parts.length ? [SPOKEN_ID] : []));
  let previous: string[] = [];
  for (const chunk of parts) {
    const lines = (chunk.data as SpokenData).lines.map((line) => line.text);
    expect(lines.slice(0, previous.length)).toEqual(previous); // lines are only ever appended
    previous = lines;
  }
  const last = parts.at(-1)?.data as SpokenData | undefined;
  for (const line of last?.lines ?? []) {
    expect(verifySpoken(line.text, line.sig)).toBe(true);
    expect(line.text).not.toMatch(/https?:|\[\d+\]|GENERAL:|WRITTEN:/);
    expect(line.text.length).toBeLessThanOrEqual(400);
  }
  return last;
}

const bodyTexts = (data: SpokenData | undefined) => (data?.lines ?? []).filter((line) => line.kind === "body").map((line) => line.text);

describe("spoken answers (voice mode)", () => {
  const page = "การแจ้งย้ายที่อยู่ ต้องแจ้งย้ายเข้าที่สำนักงานเขตภายใน 15 วัน พร้อมบัตรประชาชนและทะเบียนบ้าน";

  it("sends no spoken part unless the request asks for voice", async () => {
    await addPage("example.go.th", "https://example.go.th/move", page);
    const { chunks } = await runAnswer(["ต้องแจ้งย้ายเข้าภายใน 15 วัน [1]"]);
    expect(chunks.some((chunk) => chunk.type === "data-spoken")).toBe(false);
    const viaRoute = await events(await post("ตอบอะไรได้บ้าง"));
    expect(viaRoute.some((chunk) => chunk.type === "data-spoken")).toBe(false);
  });

  it("speaks the model's spoken section first, line by line, and keeps it out of the written answer", async () => {
    await addPage("example.go.th", "https://example.go.th/move", page);
    const { chunks, text, spoken, spokenChunks, data } = await runAnswer(
      ["ต้องแจ้งย้ายเข้าภายใน 15 วันค่ะ\nเอาบัตร", "ประชาชนไปด้วยค่ะ\nWRI", "TTEN:\nต้องแจ้งย้ายเข้า", "ภายใน 15 วัน [1]"],
      undefined,
      { voice: true },
    );
    expect(text).toBe("ต้องแจ้งย้ายเข้าภายใน 15 วัน [1]");
    expect(bodyTexts(spoken)).toEqual(["ต้องแจ้งย้ายเข้าภายใน 15 วันค่ะ", "เอาบัตรประชาชนไปด้วยค่ะ"]);
    expect(spoken?.lines.at(-1)).toMatchObject({ kind: "closing" });
    expect(spoken?.lines.at(-1)?.text).toMatch(/^ข้อมูลจากสำนักงานเขตตัวอย่าง ณ วันที่ \d{1,2} \S+ 25\d\d ค่ะ$/);
    expect(spoken).toMatchObject({ general: false, done: true });
    expect(spokenOf(chunks)).toEqual(spoken);
    expect(data?.citations).toHaveLength(1);
    // Each line goes out as soon as it is complete, all before the written answer starts.
    const index = (predicate: (chunk: AnswerChunk) => boolean) => chunks.findIndex(predicate);
    const firstBody = index((chunk) => chunk.type === "data-spoken" && chunk.data.lines.length === 1);
    const secondBody = index((chunk) => chunk.type === "data-spoken" && chunk.data.lines.length === 2);
    expect(firstBody).toBeGreaterThanOrEqual(0);
    expect(firstBody).toBeLessThan(secondBody);
    expect(secondBody).toBeLessThan(index((chunk) => chunk.type === "text-start"));
    expect(spokenChunks.at(-1)).toBe(chunks.at(-1)); // the closing comes after the validated data-answer
    expect(index((chunk) => chunk.type === "data-answer")).toBeLessThan(chunks.length - 1);
  });

  it("says first that the answer is general guidance when no official page matched, before any model line", async () => {
    const { chunks, spoken, guidance, text } = await runAnswer(
      ["ไปที่สำนักงานเขตค่ะ\n", "WRITTEN:\nGENERAL: ติดต่อสำนักงานเขต"],
      "บัตรประชาชนหาย ทำไง",
      { voice: true },
    );
    // The empty part goes out at once (the client's filler cue); the opening waits for the model's first line.
    const parts = chunks.flatMap((chunk) => (chunk.type === "data-spoken" ? [chunk.data.lines.map((line) => line.text)] : []));
    expect(parts[0]).toEqual([]);
    expect(parts.find((lines) => lines.length)).toEqual([GUIDANCE_OPENING]);
    expect(spoken?.lines.map((line) => [line.kind, line.text])).toEqual([
      ["opening", GUIDANCE_OPENING],
      ["body", "ไปที่สำนักงานเขตค่ะ"],
      ["closing", GUIDANCE_CLOSING],
    ]);
    expect(spoken?.general).toBe(true);
    expect(guidance).toBe("ติดต่อสำนักงานเขต");
    expect(text).toBe("");
  });

  it("closes as guidance when the model cited nothing, even with pages found", async () => {
    await addPage("example.go.th", "https://example.go.th/move", page);
    const { spoken, data } = await runAnswer(["ลองติดต่อเขตค่ะ\nWRITTEN: ลองติดต่อสำนักงานเขตดู"], undefined, { voice: true });
    expect(data).toMatchObject({ general: true });
    expect(spoken?.lines.map((line) => line.kind)).toEqual(["body", "closing"]);
    expect(spoken?.lines.at(-1)?.text).toBe(GUIDANCE_CLOSING);
    expect(spoken?.general).toBe(true);
  });

  it("never speaks citation markers, links or written text, even when the model puts them in the spoken section", async () => {
    await addPage("example.go.th", "https://example.go.th/move", page);
    const { chunks, text } = await runAnswer(
      ["- **ข้อแรก** แจ้งภายใน 15 วัน [1] ดู https://example.go.th/move ค่ะ\nWRITTEN:\nแจ้งภายใน 15 วัน [1]"],
      undefined,
      { voice: true },
    );
    expect(bodyTexts(spokenOf(chunks))).toEqual(["ข้อแรก แจ้งภายใน 15 วัน ดู ค่ะ"]);
    expect(text).toBe("แจ้งภายใน 15 วัน [1]");
  });

  it("still shows the whole reply when the model leaves out the spoken section", async () => {
    await addPage("example.go.th", "https://example.go.th/move", page);
    const { text, spoken, data } = await runAnswer(["ต้องแจ้งย้ายเข้า", "ภายใน 15 วัน [1]"], undefined, { voice: true });
    expect(text).toBe("ต้องแจ้งย้ายเข้าภายใน 15 วัน [1]");
    expect(data?.citations).toHaveLength(1);
    // Speech falls back to the start of the written answer, so the user hears more than the labels.
    expect(spoken?.lines.map((line) => [line.kind, line.text])).toEqual([
      ["body", "ต้องแจ้งย้ายเข้าภายใน 15 วัน"],
      ["closing", expect.stringMatching(/^ข้อมูลจากสำนักงานเขตตัวอย่าง/)],
    ]);
  });

  it("goes straight to guidance when the model starts with the marker, and keeps the guidance labelled", async () => {
    const { spoken, guidance } = await runAnswer(["GENERAL: ติดต่อสำนักงานเขต"], "บัตรประชาชนหาย ทำไง", { voice: true });
    expect(guidance).toBe("ติดต่อสำนักงานเขต");
    expect(spoken?.lines.map((line) => line.text)).toEqual([GUIDANCE_OPENING, "ติดต่อสำนักงานเขต", GUIDANCE_CLOSING]);
  });

  it("opens with the guidance line when pages were found but the model declares it answers from its own knowledge", async () => {
    await addPage("example.go.th", "https://example.go.th/move", page);
    const { chunks, spoken, guidance, text } = await runAnswer(
      ["GENERAL:\nไปที่สำนัก", "งานเขตค่ะ\nWRITTEN:\nGENERAL: ไปที่สำนักงานเขต"],
      undefined,
      { voice: true },
    );
    expect(spoken?.lines.map((line) => [line.kind, line.text])).toEqual([
      ["opening", GUIDANCE_OPENING],
      ["body", "ไปที่สำนักงานเขตค่ะ"],
      ["closing", GUIDANCE_CLOSING],
    ]);
    expect(spokenOf(chunks)?.general).toBe(true);
    expect(guidance).toBe("ไปที่สำนักงานเขต");
    expect(text).toBe("");
  });

  it("never opens with the guidance line for a cited answer", async () => {
    await addPage("example.go.th", "https://example.go.th/move", page);
    const { spoken } = await runAnswer(["แจ้งภายใน 15 วันค่ะ\nWRITTEN:\nแจ้งภายใน 15 วัน [1]"], undefined, { voice: true });
    expect(spoken?.lines.map((line) => line.kind)).toEqual(["body", "closing"]);
  });

  it("says the guidance opening first when pages were found but nothing was cited and no spoken section came", async () => {
    await addPage("example.go.th", "https://example.go.th/move", page);
    const guidanceOnly = await runAnswer(["GENERAL: ติดต่อสำนักงานเขต"], undefined, { voice: true });
    expect(guidanceOnly.spoken?.lines.map((line) => [line.kind, line.text])).toEqual([
      ["opening", GUIDANCE_OPENING],
      ["body", "ติดต่อสำนักงานเขต"],
      ["closing", GUIDANCE_CLOSING],
    ]);
    const uncited = await runAnswer(["ต้องแจ้งย้ายเข้า"], undefined, { voice: true });
    expect(uncited.data?.general).toBe(true);
    expect(uncited.spoken?.lines.map((line) => line.kind)).toEqual(["opening", "body", "closing"]);
    expect(uncited.spoken?.lines[0].text).toBe(GUIDANCE_OPENING);
  });

  it("keeps cited lines in the written answer when the model skips the marker and goes on to guidance", async () => {
    await addPage("example.go.th", "https://example.go.th/move", page);
    const { text, guidance, data } = await runAnswer(["แจ้งภายใน 15 วัน [1]\nGENERAL: โทรถามเขต"], undefined, { voice: true });
    expect(text).toBe("แจ้งภายใน 15 วัน [1]");
    expect(guidance).toBe("โทรถามเขต");
    expect(data?.citations).toHaveLength(1);
  });

  it("does not say the guidance opening before a refusal or a not-found when no page matched", async () => {
    const refused = await runAnswer(["REF", "USE"], "พรรคไหนควรได้เป็นรัฐบาล", { voice: true });
    expect(refused.spoken?.lines.map((line) => line.text)).toEqual([REFUSAL_LINE]);
    const empty = await runAnswer(["  "], "บัตรประชาชนหาย ทำไง", { voice: true });
    expect(empty.data?.not_found).toBe(true);
    expect(empty.spoken?.lines.map((line) => line.text)).toEqual([NOT_FOUND_LINE]);
    // The "answer is coming" signal still went out first.
    expect(empty.spokenChunks[0].data).toEqual({ lines: [], general: false, done: false });
  });

  it("streams a plain text reply when production has no signing secret", async () => {
    vi.stubEnv("NODE_ENV", "production");
    vi.stubEnv("VOICE_SIGNING_SECRET", "");
    try {
      await addPage("example.go.th", "https://example.go.th/move", page);
      const direct = await runAnswer(["แจ้งภายใน 15 วันค่ะ\nWRITTEN:\nแจ้งภายใน 15 วัน [1]"], undefined, { voice: true });
      expect(direct.spokenChunks).toEqual([]);
      const viaRoute = await events(await post("ตอบอะไรได้บ้าง", "th", { voice: true }));
      expect(viaRoute.some((chunk) => chunk.type === "data-spoken")).toBe(false);
      expect(viaRoute.map((chunk) => chunk.type)).toContain("text-delta");
      expect(viaRoute.map((chunk) => chunk.type)).not.toContain("error");
    } finally {
      vi.unstubAllEnvs();
    }
  });

  it("speaks the fixed refusal for legal advice and politics", async () => {
    await addPage("example.go.th", "https://example.go.th/move", page);
    const { spoken, text } = await runAnswer(["REF", "USE"], undefined, { voice: true });
    expect(spoken?.lines.map((line) => line.text)).toEqual([REFUSAL_LINE]);
    expect(text).toContain("ไม่สามารถให้คำปรึกษาทางกฎหมาย");
  });

  it("holds the spoken lines when general answers are off, and speaks not-found if nothing official backs them", async () => {
    process.env.GENERAL_ANSWERS = "off";
    try {
      await addPage("example.go.th", "https://example.go.th/move", page);
      const { spoken, spokenChunks, data } = await runAnswer(["ลองติดต่อเขตค่ะ\nWRITTEN:\nGENERAL: ลองติดต่อเขต"], undefined, { voice: true });
      expect(data?.not_found).toBe(true);
      expect(spokenChunks.every((chunk) => chunk.data.lines.every((line) => line.text !== "ลองติดต่อเขตค่ะ"))).toBe(true);
      expect(spoken?.lines.map((line) => line.text)).toEqual([NOT_FOUND_LINE]);
    } finally {
      delete process.env.GENERAL_ANSWERS;
    }
  });

  it("speaks the held lines when general answers are off and the answer is sourced", async () => {
    process.env.GENERAL_ANSWERS = "off";
    try {
      await addPage("example.go.th", "https://example.go.th/move", page);
      const { spoken } = await runAnswer(["แจ้งภายใน 15 วันค่ะ\nWRITTEN:\nแจ้งภายใน 15 วัน [1]"], undefined, { voice: true });
      expect(spoken?.lines.map((line) => line.kind)).toEqual(["body", "closing"]);
    } finally {
      delete process.env.GENERAL_ANSWERS;
    }
  });

  function voicePost(text: string, extra: Record<string, unknown> = {}, locale = "th") {
    return post(text, locale, { voice: true, ...extra });
  }

  /** In voice mode the spoken part comes before any written part. */
  function expectSpokenFirst(chunks: Chunk[]) {
    const types = chunks.map((chunk) => chunk.type);
    const spokenAt = types.indexOf("data-spoken");
    expect(spokenAt).toBeGreaterThan(0);
    for (const type of ["text-start", "data-guidance", "data-clarify", "data-report", "data-case-status"]) {
      if (types.includes(type)) {
        expect(spokenAt).toBeLessThan(types.indexOf(type));
      }
    }
  }

  it("speaks not-found on an empty index (demo mode), and only in Thai", async () => {
    const chunks = await events(await voicePost("ย้ายมาอยู่เขตบางนา ต้องไปทำอะไรที่สำนักงานเขตบ้าง"));
    expect(spokenOf(chunks)?.lines.map((line) => line.text)).toEqual([NOT_FOUND_LINE]);
    expect(spokenOf(chunks)?.done).toBe(true);
    const english = await events(await voicePost("what can you do", {}, "en"));
    expect(english.some((chunk) => chunk.type === "data-spoken")).toBe(false);
  });

  it("speaks a quoted source in demo mode with the agency and date, never the quote itself", async () => {
    await addPage("example.go.th", "https://example.go.th/move", page, { daysOld: 3 });
    const chunks = await events(await voicePost("แจ้งย้ายที่อยู่ ต้องใช้เอกสารอะไร ที่สำนักงานเขต"));
    expectSpokenFirst(chunks);
    const spoken = spokenOf(chunks);
    expect(spoken?.lines.at(-1)?.text).toMatch(/^ข้อมูลจากสำนักงานเขตตัวอย่าง ณ วันที่ /);
    expect(spoken?.lines.map((line) => line.text).join(" ")).not.toContain("ภายใน 15 วัน");
  });

  it("speaks fixed lines for help, an unclear message, the report flow and the status flow", async () => {
    const help = await events(await voicePost("ตอบอะไรได้บ้าง"));
    expectSpokenFirst(help);
    expect(spokenOf(help)?.lines[0].text).toBe("ระบบนี้ช่วยได้สามเรื่องค่ะ");

    const unclear = await events(await voicePost("??"));
    expectSpokenFirst(unclear);
    expect(spokenOf(unclear)?.lines.map((line) => line.text)).toEqual(["ต้องการถามเรื่องบริการ แจ้งปัญหา หรือติดตามเรื่องคะ"]);

    const district = await events(await voicePost(LAMP));
    expectSpokenFirst(district);
    expect(spokenOf(district)?.lines.map((line) => line.text)).toEqual(["ปัญหาอยู่ในเขตไหนคะ"]);

    const report = await events(await voicePost(LAMP, { context: { district: "bangna" } }));
    expectSpokenFirst(report);
    expect(spokenOf(report)?.lines[0].text).toBe("ร่างเรื่องแจ้งปัญหาในเขตบางนาให้แล้วค่ะ");

    const status = await events(await voicePost(`เรื่อง ${SAMPLE_CASE_IDS[0]} ถึงไหนแล้ว`));
    expectSpokenFirst(status);
    expect(spokenOf(status)?.lines.at(-1)?.text).toBe("สถานะทั้งหมดเป็นข้อมูลตัวอย่างค่ะ");

    const unknown = await events(await voicePost("เรื่อง C-ZZZZZZZZ ถึงไหนแล้ว"));
    expectSpokenFirst(unknown);
    expect(spokenOf(unknown)?.lines.map((line) => line.text)).toEqual([
      "ไม่พบเรื่องหมายเลขนี้ค่ะ ลองตรวจหมายเลขอีกครั้ง หรือเลือกเรื่องตัวอย่างบนหน้าจอนะคะ",
      "ขอหมายเลขเรื่องที่ได้รับ หรือเลือกเรื่องตัวอย่างบนหน้าจอค่ะ",
    ]);
  });

  it("a district answered by voice, as speech-to-text writes it, drafts the report and speaks its template", async () => {
    for (const heard of ["เขตบางนาค่ะ", "บางนา ค่ะ", "อยู่เขตบางนาค่ะ"]) {
      const chunks = await events(
        await chat(
          new Request("http://test/api/chat", {
            method: "POST",
            headers: { "content-type": "application/json" },
            body: JSON.stringify({
              messages: [
                { role: "user", text: LAMP },
                { role: "assistant", text: "ปัญหาอยู่ในเขตไหน" },
                { role: "user", text: heard },
              ],
              locale: "th",
              thread_id: "t1",
              context: {},
              voice: true,
            }),
          }),
        ),
      );
      expectSpokenFirst(chunks);
      expect(part<{ district: { slug: string }; status: string }>(chunks, "data-report"), heard).toMatchObject({
        status: "draft",
        district: { slug: "bangna" },
      });
      expect(spokenOf(chunks)?.lines[0].text, heard).toBe("ร่างเรื่องแจ้งปัญหาในเขตบางนาให้แล้วค่ะ");
    }
  });

  it("does not ask the classifier when the reply answers this flow's own question", async () => {
    const object = vi.fn(() => Promise.reject(new Error("not expected")));
    vi.spyOn(llmModule, "getLlm").mockReturnValue({ ...scriptedLlm([]), object });
    const chunks = await events(
      await thread([
        { role: "user", text: LAMP },
        { role: "assistant", text: "ปัญหาอยู่ในเขตไหน" },
        { role: "user", text: "บางนา" },
      ]),
    );
    expect(object).not.toHaveBeenCalled();
    expect(chunks[1].data).toMatchObject({ intent: "report" });
  });

  it("answers the earlier question for the shared district, without asking the classifier", async () => {
    const asked = "ฉันย้ายบ้าน จาก สุโขไทย ไปกทม ต้องทำอะไรบ้าง ต้องไปที่ไหนบ้าง";
    const object = vi.fn(() => Promise.reject(new Error("not expected")));
    const embed = vi.fn((text: string) => Promise.resolve(fakeEmbedding(text, 1024)));
    vi.spyOn(llmModule, "getLlm").mockReturnValue({ ...scriptedLlm(["ไปที่สำนักงานเขตบางนา"]), object, embed });
    for (const [reply, locale] of [
      ["ใกล้ฉัน (เขตบางนา)", "th"],
      ["near me (Bang Na District)", "en"],
    ] as const) {
      object.mockClear();
      embed.mockClear();
      const chunks = await events(
        await thread(
          [
            { role: "user", text: asked },
            { role: "assistant", text: "แจ้งย้ายปลายทางที่ฝ่ายทะเบียน สำนักงานเขตที่บ้านใหม่ตั้งอยู่" },
            { role: "user", text: reply },
          ],
          locale,
          { district: "bangna" },
        ),
      );
      expect(object, reply).not.toHaveBeenCalled();
      expect(chunks[1].data, reply).toMatchObject({ intent: "ask" });
      expect(chunks.some((chunk) => chunk.type === "data-clarify"), reply).toBe(false);
      // The search is for the earlier question in that district, not for the words "near me".
      expect(embed.mock.calls[0]?.[0], reply).toContain("ย้ายบ้าน");
    }
  });
});

describe("daily cap", () => {
  it("answers up to the cap, then says the allowance is used up without calling search or a model", async () => {
    process.env.DAILY_CHAT_LIMIT = "2";
    try {
      for (let i = 0; i < 2; i++) {
        const chunks = await events(await post("ต่อใบขับขี่ต้องใช้อะไรบ้าง"));
        expect(chunks.map((chunk) => chunk.type)).toContain("data-answer");
      }
      const over = await events(await post("ต่อใบขับขี่ต้องใช้อะไรบ้าง"));
      expect(over.map((chunk) => chunk.type)).toEqual(["start", "text-start", "text-delta", "text-end", "finish"]);
      expect(over[2].delta).toContain("กรุณาลองใหม่พรุ่งนี้");
      const [row] = await query<{ chat_requests: number }>("select chat_requests from usage_daily");
      expect(row.chat_requests).toBe(2);
    } finally {
      process.env.DAILY_CHAT_LIMIT = "0";
    }
  });
});

describe("GET /api/domains", () => {
  it("lists trust reason, page counts and only code-checked evidence", async () => {
    await addPage("example.go.th", "https://example.go.th/a", "การแจ้งย้ายที่อยู่ ต้องแจ้งที่สำนักงานเขตภายใน 15 วัน");
    const evidence = JSON.stringify([
      { url: "https://example.go.th/links", quote: "การประปานครหลวง mwa.co.th", check: "passed" },
      { url: "https://example.go.th/other", quote: "unchecked", check: "failed" },
    ]);
    await query(
      `insert into domains (domain, tier, status, name_th, name_en, name_en_source, scope, crawl_tier, evidence) values
       ('mwa.co.th','T2','active','การประปานครหลวง','MWA','generated','bangkok','A',$1),
       ('empty.go.th','T1','active',null,null,null,'national','B','[]'),
       ('spam.go.th','T1','flagged','x',null,null,'national','C','[]'),
       ('review.go.th','T1','needs_review','y',null,null,'national','C','[]')`,
      [evidence],
    );
    const body = await (await domains(new Request("http://test/api/domains"))).json();
    expect(body.total).toBe(4); // needs_review is not listed
    expect(body.items.map((item: { domain: string }) => item.domain)).toEqual(["example.go.th", "empty.go.th", "mwa.co.th", "spam.go.th"]);
    expect(body.items[0]).toMatchObject({ pages_indexed: 1, trust: { kind: "gov_suffix", evidence: [] } });
    expect(body.items[2].trust).toEqual({
      kind: "evidence",
      evidence: [{ url: "https://example.go.th/links", quote: "การประปานครหลวง mwa.co.th" }],
    });
    expect(body.items[3].status).toBe("flagged");
    const english = await (await domains(new Request(`http://test/api/domains?q=${encodeURIComponent("ประปา")}&locale=en`))).json();
    expect(english.total).toBe(1);
    expect(english.items[0].name).toBe("MWA (การประปานครหลวง)");
    expect((await domains(new Request("http://test/api/domains?limit=500"))).status).toBe(422);
    expect((await (await coverage()).json()).domains_with_pages).toBe(1);
  });
});

type Turn = { role: "user" | "assistant"; text: string };

function thread(messages: Turn[], locale = "th", context: Record<string, string> = {}) {
  return chat(
    new Request("http://test/api/chat", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ messages, locale, thread_id: "t1", context }),
    }),
  );
}

const LAMP = "เสาไฟหน้าปากซอยเอียง สายไฟห้อยต่ำ ทางเท้าข้างเสาก็ทรุด";
/** The data of the first part of this type. The caller names the shape it expects. */
function part<T>(chunks: Chunk[], type: string): T {
  return chunks.find((chunk) => chunk.type === type)?.data as T;
}
const texts = (chunks: Chunk[]) => chunks.filter((chunk) => chunk.type === "text-delta").map((chunk) => String(chunk.delta)).join("");

function submitRequest(id: string, body: unknown) {
  return submit(
    new Request(`http://test/api/reports/${id}/submit`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(body),
    }),
    { params: Promise.resolve({ id }) },
  );
}

describe("mock report flow", () => {
  it("asks for the district with the full picker when none is known, and says nothing is sent", async () => {
    const chunks = await events(await post(LAMP));
    expect(chunks.map((chunk) => chunk.type)).toEqual(["start", "data-intent", "data-clarify", "finish"]);
    const clarify = part<{ kind: string; question: string; options: { value: string; label: string }[] }>(chunks, "data-clarify");
    expect(clarify.kind).toBe("district");
    expect(clarify.question).toBe("ปัญหาอยู่ในเขตไหน");
    expect(clarify.options).toHaveLength(50);
    expect(clarify.options).toContainEqual({ value: "bangna", label: "บางนา" });
    const english = part<{ question: string; options: { label: string }[] }>(await events(await post(LAMP, "en")), "data-clarify");
    expect(english.question).toBe("Which district is this in?");
    expect(english.options.map((option) => option.label)).toContain("Bang Na");
  });

  it("drafts a split report when the district is in the context", async () => {
    const chunks = await events(await post(LAMP, "th", { context: { district: "bangna" } }));
    expect(chunks.map((chunk) => chunk.type)).toEqual(["start", "data-intent", "data-report", "finish"]);
    const report = part<Report>(chunks, "data-report");
    expect(report).toMatchObject({ status: "draft", is_mock: true, district: { slug: "bangna", name: "บางนา" } });
    expect(report.cases.map((item) => item.agency.id)).toEqual(["mea", "bma-district-bangna"]);
    // The same draft comes back from the shared registry.
    expect(getDemoReport(report.report_id, "th")).toEqual(report);
  });

  it("drafts from a district named in the message", async () => {
    const report = part<Report>(await events(await post(`${LAMP} แถวเขตบางนา`)), "data-report");
    expect(report.district.slug).toBe("bangna");
  });

  it("the district named in the message wins over the thread's earlier district", async () => {
    const report = part<Report>(
      await events(await post("The street light is not working in Chatuchak", "en", { context: { district: "bangna" } })),
      "data-report",
    );
    expect(report.district).toEqual({ slug: "chatuchak", name: "Chatuchak" });
    expect(report.cases.map((item) => item.issue_type)).toEqual(["streetlight_out"]);
  });

  it("leaves the report flow once the draft is shown: the next question is answered as a question", async () => {
    const before = [
      { role: "user" as const, text: LAMP },
      { role: "assistant" as const, text: "ปัญหาอยู่ในเขตไหน" },
      { role: "user" as const, text: "บางนา" },
    ];
    // With the client's marker for the data-only report turn, and without it (an older client that drops it).
    for (const draftTurn of [[{ role: "assistant" as const, text: "[sample report R-AAAAAAAA: draft]" }], []]) {
      const chunks = await events(
        await thread([...before, ...draftTurn, { role: "user", text: "how do I renew my ID card?" }], "en", {
          district: "bangna",
        }),
      );
      expect(part<{ intent: string }>(chunks, "data-intent").intent).toBe("ask");
      expect(chunks.some((chunk) => chunk.type === "data-report")).toBe(false);
    }
  });

  it("answering the district question continues the report with the earlier problem", async () => {
    const chunks = await events(
      await thread(
        [
          { role: "user", text: LAMP },
          { role: "assistant", text: "ปัญหาอยู่ในเขตไหน" },
          { role: "user", text: "บางนา" },
        ],
        "th",
        { district: "bangna" },
      ),
    );
    const report = part<Report>(chunks, "data-report");
    expect(report.cases.map((item) => item.issue_type)).toEqual(["pole_leaning", "sidewalk_damaged"]);
    // A district typed rather than picked works too, in English.
    const typed = part<Report>(
      await events(
        await thread([
          { role: "user", text: "The footpath has sunk" },
          { role: "assistant", text: "Which district is this in?" },
          { role: "user", text: "Bang Na" },
        ], "en"),
      ),
      "data-report",
    );
    expect(typed.district).toEqual({ slug: "bangna", name: "Bang Na" });
    expect(typed.cases.map((item) => item.issue_type)).toEqual(["sidewalk_damaged"]);
  });

  it("lets a reply to the district question that names no district leave the report flow", async () => {
    const asked = [
      { role: "user" as const, text: LAMP },
      { role: "assistant" as const, text: "ปัญหาอยู่ในเขตไหน" },
    ];
    // A new question instead of a district: answered as a question, not asked for the district again.
    const chunks = await events(await thread([...asked, { role: "user", text: "how do I renew my ID card?" }], "en"));
    expect(part<{ intent: string }>(chunks, "data-intent").intent).toBe("ask");
    expect(chunks.some((chunk) => chunk.type === "data-clarify")).toBe(false);
    expect(chunks.some((chunk) => chunk.type === "data-report")).toBe(false);
    // A district answer still drafts, typed with "เขต" and in English.
    for (const reply of ["เขตบางนา", "bang na"]) {
      const report = part<Report>(await events(await thread([...asked, { role: "user", text: reply }])), "data-report");
      expect(report.district.slug).toBe("bangna");
    }
  });

  it("keeps a short reply that looks like a misspelt district in the report flow, and asks again", async () => {
    const chunks = await events(
      await thread([
        { role: "user", text: LAMP },
        { role: "assistant", text: "ปัญหาอยู่ในเขตไหน" },
        { role: "user", text: "เขตบางนะ" },
      ]),
    );
    // "เขต…" names a district even when the name is misspelt: the report flow asks once more.
    expect(part<{ intent: string }>(chunks, "data-intent").intent).toBe("report");
    expect(part<{ kind: string }>(chunks, "data-clarify").kind).toBe("district");
  });

  it("asks what the problem is, with examples, when the message names none", async () => {
    const chunks = await events(await post("แจ้งปัญหา", "th", { context: { district: "bangna" } }));
    const clarify = part<{ kind: string; question: string; options: string[] }>(chunks, "data-clarify");
    expect(clarify.kind).toBe("issue");
    expect(clarify.question).toBeTruthy();
    expect(clarify.options).toHaveLength(2);
    // The answer to that question is the problem, even when it matches no keyword.
    const answered = part<Report>(
      await events(
        await thread(
          [
            { role: "user", text: "แจ้งปัญหา" },
            { role: "assistant", text: clarify.question },
            { role: "user", text: "มีคนจอดรถขวางทางเข้าซอยทุกวัน" },
          ],
          "th",
          { district: "bangna" },
        ),
      ),
      "data-report",
    );
    expect(answered.cases[0]).toMatchObject({ issue_type: "unknown", is_default_route: true });
  });
});

describe("POST /api/reports/{id}/submit", () => {
  async function draft(): Promise<Report> {
    return part<Report>(await events(await post(LAMP, "th", { context: { district: "bangna" } })), "data-report");
  }

  it("simulates submission of the kept cases; the cases can then be tracked", async () => {
    const report = await draft();
    const response = await submitRequest(report.report_id, { case_ids: [report.cases[0].case_id], locale: "th" });
    expect(response.status).toBe(200);
    const submitted = (await response.json()) as Report;
    expect(submitted).toMatchObject({ status: "submitted", is_mock: true });
    expect(submitted.cases.map((item) => item.issue_type)).toEqual(["pole_leaning"]);
    expect(getDemoCase(submitted.cases[0].case_id, "th")?.report_id).toBe(submitted.report_id);
  });

  it("keeps all cases without a body and answers in English when asked", async () => {
    const report = await draft();
    const submitted = (await (await submitRequest(report.report_id, { locale: "en" })).json()) as Report;
    expect(submitted.cases).toHaveLength(2);
    expect(submitted.district.name).toBe("Bang Na");
  });

  it("rejects unknown, already submitted and invalid requests with error codes only", async () => {
    const report = await draft();
    expect((await submitRequest("R-AAAAAAAA", {})).status).toBe(404);
    expect(await (await submitRequest("R-AAAAAAAA", {})).json()).toEqual({ error: { code: "not_found", message: "Report not found" } });
    expect((await submitRequest("R-BANGNA26", {})).status).toBe(409);
    expect((await submitRequest(report.report_id, { case_ids: [] })).status).toBe(422);
    expect((await submitRequest(report.report_id, { case_ids: ["C-AAAAAAAA"] })).status).toBe(422);
    expect((await submitRequest(report.report_id, { case_ids: "x" })).status).toBe(422);
  });
});

describe("mock status flow", () => {
  it("leaves the status flow once a status is shown: the next question is answered as a question", async () => {
    const chunks = await events(
      await thread(
        [
          { role: "user", text: "where is my case?" },
          { role: "assistant", text: "Give the number you received (it starts with R- or C-), or pick a sample case below. All cases are sample data." },
          { role: "user", text: `${SAMPLE_CASE_IDS[0]}` },
          { role: "assistant", text: `[sample case status: ${SAMPLE_CASE_IDS[0]}]` },
          { role: "user", text: "how do I renew my ID card?" },
        ],
        "en",
      ),
    );
    expect(part<{ intent: string }>(chunks, "data-intent").intent).toBe("ask");
    expect(chunks.some((chunk) => chunk.type === "data-case-status")).toBe(false);
  });

  it("resolves a case id in the message", async () => {
    const chunks = await events(await post(`เรื่อง ${SAMPLE_CASE_IDS[0]} ถึงไหนแล้ว`));
    expect(chunks.map((chunk) => chunk.type)).toEqual(["start", "data-intent", "data-case-status", "finish"]);
    const { cases } = part<{ cases: { case_id: string; is_mock: boolean }[] }>(chunks, "data-case-status");
    expect(cases.map((item) => item.case_id)).toEqual([SAMPLE_CASE_IDS[0]]);
    expect(cases[0].is_mock).toBe(true);
  });

  it("resolves a report id in the message to all its cases", async () => {
    const { cases } = part<{ cases: { report_id: string }[] }>(await events(await post("status of R-BANGNA26", "en")), "data-case-status");
    expect(cases.length).toBe(2);
    expect(cases.every((item) => item.report_id === "R-BANGNA26")).toBe(true);
  });

  it("falls back to the thread's last report", async () => {
    const chunks = await events(await post("เรื่องที่แจ้งไว้ถึงไหนแล้ว", "th", { context: { report_id: "R-BANGNA26" } }));
    expect(part<{ cases: unknown[] }>(chunks, "data-case-status").cases).toHaveLength(2);
  });

  it("asks for a number and offers sample cases when nothing resolves", async () => {
    const chunks = await events(await post("เรื่องที่แจ้งไว้ถึงไหนแล้ว"));
    expect(chunks.map((chunk) => chunk.type)).toEqual(["start", "data-intent", "data-clarify", "finish"]);
    const clarify = part<{ kind: string; question: string; options: string[] }>(chunks, "data-clarify");
    expect(clarify.kind).toBe("case");
    expect(clarify.question).toMatch(/หมายเลข/);
    expect(clarify.options.length).toBeGreaterThanOrEqual(3);
    // Every option names a sample case id, so picking it resolves.
    for (const option of clarify.options) {
      expect(SAMPLE_CASE_IDS.some((id) => option.includes(id))).toBe(true);
    }
  });

  it("says so when the number is unknown, and still offers sample cases", async () => {
    const chunks = await events(await post("status of C-AAAAAAAA", "en"));
    expect(chunks.map((chunk) => chunk.type)).toEqual(["start", "data-intent", "text-start", "text-delta", "text-end", "data-clarify", "finish"]);
    expect(texts(chunks)).toContain("No case found with the number C-AAAAAAAA");
    expect(part<{ kind: string }>(chunks, "data-clarify").kind).toBe("case");
  });

  it("explains that a draft cannot be tracked yet", async () => {
    const report = part<Report>(await events(await post(LAMP, "en", { context: { district: "bangna" } })), "data-report");
    const chunks = await events(await post("where is my case?", "en", { context: { report_id: report.report_id } }));
    expect(texts(chunks)).toMatch(/not been submitted/);
    expect(part<{ kind: string }>(chunks, "data-clarify").kind).toBe("case");
  });
});

describe("small pieces", () => {
  it("keyword intent rules", () => {
    expect(keywordIntent("สถานะเรื่อง C-ABCD2345").case_id_mention).toBe("C-ABCD2345");
    expect(keywordIntent("ทางเท้าหน้าบ้านทรุด").intent).toBe("report");
    expect(keywordIntent("ต่อใบขับขี่ต้องใช้อะไรบ้าง").intent).toBe("ask");
    expect(keywordIntent("ทำบัตรประชาชนที่เขตบางนา").scope_hint).toBe("bangkok");
  });

  it("rate limit is a sliding one-minute window per client", () => {
    process.env.RATE_LIMIT_PER_MIN = "2";
    expect([allowRequest("a", 0), allowRequest("a", 1000), allowRequest("a", 2000)]).toEqual([true, true, false]);
    expect(allowRequest("b", 2000)).toBe(true);
    expect(allowRequest("a", 61_500)).toBe(true);
    process.env.RATE_LIMIT_PER_MIN = "1000";
  });

  it("Thai text is split into words", () => {
    const tokens = tokenize("สำนักงานเขตบางนา เปิด 08:30");
    expect(tokens.length).toBeGreaterThan(2);
    expect(tokens.every((token) => token.trim() === token && token.length > 0)).toBe(true);
  });
});

describe("replies about the service itself", () => {
  const HELP = { intent: "help", confidence: 0.9, query_th: "", district_mention: null, agency_hint: null, scope_hint: null, case_id_mention: null } as const;

  function helpLlm(text: Llm["text"]): Llm {
    return { ...scriptedLlm([]), object: (() => Promise.resolve(HELP)) as Llm["object"], text };
  }

  it("lets the model write the reply from a fact sheet that holds the live numbers", async () => {
    await addPage("example.go.th", "https://example.go.th/a", "การแจ้งย้ายที่อยู่ ต้องแจ้งที่สำนักงานเขตภายใน 15 วัน");
    const seen: string[] = [];
    vi.spyOn(llmModule, "getLlm").mockReturnValue(
      helpLlm(async function* ({ instructions }) {
        seen.push(instructions);
        yield "ถามได้เลย ";
        yield "ช่วยได้ 3 เรื่อง";
      }),
    );
    const chunks = await events(await post("คุณทำอะไรได้บ้าง"));
    expect(chunks.map((chunk) => chunk.type)).toEqual(["start", "data-intent", "text-start", "text-delta", "text-delta", "text-end", "finish"]);
    expect(chunks.filter((chunk) => chunk.type === "text-delta").map((chunk) => chunk.delta).join("")).toBe("ถามได้เลย ช่วยได้ 3 เรื่อง");
    expect(seen[0]).toContain("1 pages from 1 official websites");
    expect(seen[0]).toMatch(/simulated/);
  });

  it("falls back to the fixed text when the model fails before any text", async () => {
    vi.spyOn(console, "log").mockImplementation(() => undefined);
    vi.spyOn(llmModule, "getLlm").mockReturnValue(
      helpLlm(async function* () {
        yield* [];
        throw new llmModule.ProviderError("down");
      }),
    );
    const chunks = await events(await post("ตอบอะไรได้บ้าง"));
    expect(chunks.map((chunk) => chunk.type)).toEqual(["start", "data-intent", "text-start", "text-delta", "text-end", "finish"]);
    expect(String(chunks[3].delta)).toContain("ระบบนี้ช่วยได้ 3 เรื่อง");
  });

  it("speaks the fixed lines in voice mode and does not call the model for the reply", async () => {
    const text = vi.fn(async function* () {
      yield "should not be used";
    });
    vi.spyOn(llmModule, "getLlm").mockReturnValue(helpLlm(text));
    process.env.VOICE_SIGNING_SECRET = "test-secret";
    try {
      const chunks = await events(await post("ตอบอะไรได้บ้าง", "th", { voice: true }));
      expect(text).not.toHaveBeenCalled();
      expect(chunks.some((chunk) => chunk.type === "data-spoken")).toBe(true);
      expect(String(chunks.find((chunk) => chunk.type === "text-delta")?.delta)).toContain("ระบบนี้ช่วยได้ 3 เรื่อง");
    } finally {
      delete process.env.VOICE_SIGNING_SECRET;
    }
  });

  it("sends a broad question about what Bangkok offers to the answer path, not to help", () => {
    expect(keywordIntent("กรุงเทพมีบริการอะไรบ้าง").intent).toBe("ask");
  });
});

describe("plan answer", () => {
  const fakeHit = (n: number, text: string): Hit => ({
    chunkId: n,
    documentId: n,
    text,
    headingPath: null,
    url: `https://example.go.th/${n}`,
    title: `หน้า ${n}`,
    domain: "example.go.th",
    district: null,
    scope: "city",
    fetchedAt: new Date("2026-11-01T00:00:00Z"),
    agencyId: null,
    tier: "A",
    sourceType: "thai_gov",
    nameTh: "หน่วยงาน",
    nameEn: null,
    nameEnSource: null,
    similarity: 0.9,
    score: 0.9,
  });

  async function runPlan(plan?: { tasks: PlanTask[]; taskOf: number[] }) {
    const seen: { instructions?: string; prompt?: string; maxOutputTokens?: number } = {};
    const embed = vi.fn((text: string) => Promise.resolve(fakeEmbedding(text, 1024)));
    const llm: Llm = {
      name: "openai",
      object: () => Promise.reject(new Error("not used")),
      async *text(input) {
        seen.instructions = input.instructions;
        seen.prompt = input.messages.at(-1)?.content;
        seen.maxOutputTokens = input.maxOutputTokens;
        yield "**สัปดาห์แรก**\n1. ไปที่สำนักงาน [1]";
      },
      embed,
    };
    const chunks: AnswerChunk[] = [];
    await answer(
      {
        llm,
        intent: { ...keywordIntent("พ่อเป็นอัมพาต"), intent: "ask" },
        question: "พ่อเป็นอัมพาต",
        history: [],
        locale: "th",
        hits: [fakeHit(1, "สิทธิรักษา ..."), fakeHit(2, "บัตรคนพิการ ...")],
        plan,
      },
      (chunk) => chunks.push(chunk),
    );
    return { seen, embed, chunks };
  }

  it("writes a plan from pre-fetched hits, grouped by task", async () => {
    const { seen, embed, chunks } = await runPlan({
      tasks: [
        { label: "สิทธิรักษา", query_th: "สิทธิรักษา" },
        { label: "บัตรคนพิการ", query_th: "บัตรคนพิการ" },
      ],
      taskOf: [0, 1],
    });
    expect(seen.instructions).toContain("bold heading");
    expect(seen.prompt).toContain("Task: สิทธิรักษา");
    expect(seen.prompt).toContain("Task: บัตรคนพิการ");
    expect(seen.prompt).toContain("[2] title: หน้า 2");
    expect(seen.maxOutputTokens).toBe(3500);
    expect(embed).not.toHaveBeenCalled();
    expect(part<{ citations: unknown[] }>(chunks as Chunk[], "data-answer").citations.length).toBeGreaterThan(0);
  });

  it("lists every task before the sources, marking a task with no source", async () => {
    const { seen } = await runPlan({
      tasks: [
        { label: "สิทธิรักษา", query_th: "สิทธิรักษา" },
        { label: "บัตรคนพิการ", query_th: "บัตรคนพิการ" },
        { label: "ลดหย่อนภาษี", query_th: "ลดหย่อนภาษี ผู้พิการ" },
      ],
      taskOf: [0, 1],
    });
    const prompt = seen.prompt ?? "";
    expect(prompt).toContain("1. สิทธิรักษา\n2. บัตรคนพิการ\n3. ลดหย่อนภาษี (no official page found)");
    expect(prompt.indexOf("3. ลดหย่อนภาษี")).toBeLessThan(prompt.indexOf("Sources:"));
  });

  it("leaves the prompt and token limit unchanged without a plan", async () => {
    const { seen, embed } = await runPlan();
    expect(seen.instructions).not.toContain("bold heading");
    expect(seen.prompt).not.toContain("Task:");
    expect(seen.maxOutputTokens).toBeUndefined();
    expect(embed).not.toHaveBeenCalled();
  });
});

describe("plan flow", () => {
  // Not a playbook situation (playbook.ts), so the planner model is asked.
  const SITUATION = "แม่อายุ 70 เพิ่งย้ายมาอยู่กับเราที่กรุงเทพ ต้องทำเรื่องอะไรบ้าง";
  const PLAN_INTENT = { intent: "plan", confidence: 0.9, query_th: "ดูแลผู้ป่วยติดเตียงที่บ้าน", district_mention: null, agency_hint: null, scope_hint: null, case_id_mention: null } as const;
  const TASKS = [
    { label: "สิทธิผู้ป่วยติดเตียง", query_th: "สิทธิการรักษาผู้ป่วยติดเตียง" },
    { label: "บัตรคนพิการ", query_th: "ทำบัตรคนพิการ" },
    { label: "เบี้ยความพิการ", query_th: "เบี้ยความพิการ ลงทะเบียน" },
  ];
  const isPlanner = (instructions: string) => instructions.startsWith("You plan government tasks");

  type PlanResult = { clarify: { question: string; options: string[] } | null; tasks: { label: string; query_th: string }[] };

  /** A model that plans with `planner` and classifies every message as `plan`. */
  function planLlm(planner: () => Promise<PlanResult>, options: { embed?: Llm["embed"]; intent?: string; agency?: string } = {}) {
    const classifier = vi.fn(() =>
      Promise.resolve({ ...PLAN_INTENT, intent: options.intent ?? PLAN_INTENT.intent, agency_hint: options.agency ?? null }),
    );
    const llm: Llm = {
      name: "openai",
      object: ((input: { instructions: string }) => (isPlanner(input.instructions) ? planner() : classifier())) as Llm["object"],
      async *text() {
        yield "**สัปดาห์แรก**\n1. ทำบัตรคนพิการ [1]";
      },
      embed: options.embed ?? ((text) => Promise.resolve(fakeEmbedding(text, 1024))),
    };
    vi.spyOn(llmModule, "getLlm").mockReturnValue(llm);
    return { classifier };
  }

  /** Every part, `data-block` included (`events` drops blocks). */
  async function rawChunks(response: Response): Promise<Chunk[]> {
    const lines = (await response.text()).split("\n").filter((line) => line.startsWith("data: ")).map((line) => line.slice(6));
    expect(lines.at(-1)).toBe("[DONE]");
    return lines.slice(0, -1).map((line) => JSON.parse(line) as Chunk);
  }
  type Steps = { kind: string; steps: { label: string; done: boolean }[] };
  const searchWrites = (chunks: Chunk[]) =>
    chunks.filter((chunk) => chunk.type === "data-block" && chunk.id === "block-plan-search").map((chunk) => chunk.data as Steps);

  it("asks the plan question once", async () => {
    planLlm(() => Promise.resolve({ clarify: { question: "แม่ใช้สิทธิอะไร", options: ["บัตรทอง", "ประกันสังคม"] }, tasks: TASKS }));
    const chunks = await rawChunks(await post(SITUATION));
    expect(part<{ intent: string }>(chunks, "data-intent").intent).toBe("plan");
    const clarify = part<{ kind: string; question: string; options: string[] }>(chunks, "data-clarify");
    expect(clarify.kind).toBe("plan");
    expect(clarify.question.startsWith("ขอถามก่อนวางแผน: ")).toBe(true);
    expect(clarify.options).toEqual(["บัตรทอง", "ประกันสังคม"]);
    expect(chunks.some((chunk) => chunk.type === "data-answer")).toBe(false);
    expect(chunks.at(-1)?.type).toBe("finish");
  });

  it("a reply to the plan question goes straight to the plan", async () => {
    await addPage("example.go.th", "https://example.go.th/disability", "การทำบัตรคนพิการ ยื่นที่สำนักงานเขต พร้อมเอกสารรับรองความพิการ");
    const planner = vi.fn(() => Promise.resolve({ clarify: { question: "ไม่ควรถามซ้ำ", options: [] }, tasks: TASKS }));
    const { classifier } = planLlm(planner);
    const chunks = await rawChunks(
      await thread([
        { role: "user", text: SITUATION },
        { role: "assistant", text: "ขอถามก่อนวางแผน: แม่ใช้สิทธิอะไร" },
        { role: "user", text: "บัตรทอง" },
      ]),
    );
    expect(classifier).not.toHaveBeenCalled();
    expect(planner).toHaveBeenCalledOnce();
    expect(chunks.some((chunk) => chunk.type === "data-clarify")).toBe(false);
    const writes = searchWrites(chunks);
    expect(writes[0].kind).toBe("searching");
    expect(writes[0].steps).toEqual([...TASKS.map((task) => ({ label: task.label, done: false })), { label: "กำลังเขียนแผน", done: false }]);
    // Every search done, the writing step still open, until the plan's first text closes it.
    expect(writes.at(-2)?.steps.map((step) => step.done)).toEqual([true, true, true, false]);
    expect(writes.at(-1)?.steps.every((step) => step.done)).toBe(true);
    const lastWrite = chunks.findLastIndex((chunk) => chunk.type === "data-block" && chunk.id === "block-plan-search");
    expect(lastWrite).toBeLessThan(chunks.findIndex((chunk) => chunk.type === "text-delta"));
    expect(chunks.some((chunk) => chunk.type === "data-answer")).toBe(true);
  });

  it("a playbook situation takes its own question and tasks, with its pinned page first", async () => {
    const PLAYBOOK_SITUATION = "แม่ป่วยเส้นเลือดสมอง ใกล้ออกจาก รพ. ต้องดูแลที่บ้าน ต้องทำอะไรบ้าง";
    const card = "https://www.dep.go.th/th/rights-welfares-services/disabled-person-id-card";
    await addPage("www.dep.go.th", card, "บัตรประจำตัวคนพิการ ผู้ดูแลคนพิการที่จะใช้สิทธิลดหย่อนภาษีต้องมีชื่อเป็นผู้ดูแลในบัตร");
    const planner = vi.fn(() => Promise.resolve({ clarify: null, tasks: TASKS }));
    planLlm(planner, { intent: "ask" });
    const writer = vi.spyOn(llmModule.getLlm(), "text");
    const first = await rawChunks(await post(PLAYBOOK_SITUATION));
    expect(part<{ intent: string }>(first, "data-intent").intent).toBe("plan");
    expect(part<{ question: string; options: string[] }>(first, "data-clarify").options).toContain("บัตรทอง");

    const second = await rawChunks(
      await thread([
        { role: "user", text: PLAYBOOK_SITUATION },
        { role: "assistant", text: "ขอถามก่อนวางแผน: ผู้ป่วยใช้สิทธิรักษาแบบไหน" },
        { role: "user", text: "บัตรทอง" },
      ]),
    );
    expect(planner).not.toHaveBeenCalled();
    expect(searchWrites(second)[0].steps).toHaveLength(7);
    // The pinned passage reaches the writer, and so do the playbook's notes.
    const call = writer.mock.calls.at(-1)?.[0] as { instructions: string; messages: { content: string }[] };
    expect(call.messages.at(-1)?.content).toContain("ต้องมีชื่อเป็นผู้ดูแลในบัตร");
    expect(call.instructions).toContain("Notes for this situation");
  });

  it("a report after the plan question goes to the report flow", async () => {
    const planner = vi.fn(() => Promise.resolve({ clarify: null, tasks: TASKS }));
    const { classifier } = planLlm(planner, { intent: "report" });
    const chunks = await rawChunks(
      await thread([
        { role: "user", text: SITUATION },
        { role: "assistant", text: "ขอถามก่อนวางแผน: แม่ใช้สิทธิอะไร" },
        { role: "user", text: "ทางเท้าหน้าบ้านทรุด" },
      ]),
    );
    expect(classifier).toHaveBeenCalledOnce();
    expect(planner).not.toHaveBeenCalled();
    expect(part<{ intent: string }>(chunks, "data-intent").intent).toBe("report");
  });

  it("a new question after the plan question is classified", async () => {
    const planner = vi.fn(() => Promise.resolve({ clarify: null, tasks: TASKS }));
    const { classifier } = planLlm(planner, { intent: "ask" });
    const chunks = await rawChunks(
      await thread([
        { role: "user", text: SITUATION },
        { role: "assistant", text: "ขอถามก่อนวางแผน: แม่ใช้สิทธิอะไร" },
        { role: "user", text: "ทำพาสปอร์ตต้องใช้เอกสารอะไรบ้าง และไปทำได้ที่ไหนในกรุงเทพฯ" },
      ]),
    );
    expect(classifier).toHaveBeenCalledOnce();
    expect(planner).not.toHaveBeenCalled();
    expect(part<{ intent: string }>(chunks, "data-intent").intent).toBe("ask");
    expect(chunks.some((chunk) => chunk.type === "data-answer")).toBe(true);
  });

  it("falls back to ask when the planner fails", async () => {
    vi.spyOn(console, "warn").mockImplementation(() => undefined);
    planLlm(() => Promise.reject(new Error("down")));
    const chunks = await rawChunks(await post(SITUATION));
    expect(chunks.some((chunk) => chunk.type === "data-answer")).toBe(true);
    expect(searchWrites(chunks)).toHaveLength(0);
  });

  it("falls back to ask when the planner returns one task", async () => {
    planLlm(() => Promise.resolve({ clarify: null, tasks: TASKS.slice(0, 1) }));
    const chunks = await rawChunks(await post(SITUATION));
    expect(chunks.some((chunk) => chunk.type === "data-answer")).toBe(true);
    expect(searchWrites(chunks)).toHaveLength(0);
  });

  it("the situation's agency is not passed to every task search", async () => {
    const search = vi.spyOn(retrieveModule, "retrieve");
    planLlm(() => Promise.resolve({ clarify: null, tasks: TASKS }), { agency: "สปสช." });
    await rawChunks(await post(SITUATION));
    expect(search).toHaveBeenCalledTimes(TASKS.length);
    expect(search.mock.calls.map((call) => call[1].agency_hint)).toEqual(TASKS.map(() => null));
    expect(search.mock.calls.map((call) => call[1].query_th)).toEqual(TASKS.map((task) => task.query_th));
  });

  it("a failed task search counts as empty", async () => {
    planLlm(() => Promise.resolve({ clarify: null, tasks: TASKS }), {
      embed: (text) => (text === TASKS[1].query_th ? Promise.reject(new Error("embed down")) : Promise.resolve(fakeEmbedding(text, 1024))),
    });
    const chunks = await rawChunks(await post(SITUATION));
    expect(chunks.some((chunk) => chunk.type === "data-answer")).toBe(true);
    expect(searchWrites(chunks).at(-1)?.steps.every((step) => step.done)).toBe(true);
  });

  it("voice mode answers a plan as ask", async () => {
    const planner = vi.fn(() => Promise.resolve({ clarify: null, tasks: TASKS }));
    planLlm(planner);
    process.env.VOICE_SIGNING_SECRET = "test-secret";
    try {
      const chunks = await rawChunks(await post(SITUATION, "th", { voice: true }));
      expect(planner).not.toHaveBeenCalled();
      expect(searchWrites(chunks)).toHaveLength(0);
      expect(chunks.some((chunk) => chunk.type === "data-answer")).toBe(true);
    } finally {
      delete process.env.VOICE_SIGNING_SECRET;
    }
  });
});
