import { afterEach, describe, expect, it, vi } from "vitest";
import type { BlockData } from "@/components/blocks/types";
import type { AnswerData, ChatMessage, Citation } from "@/lib/chat-types";
import { draftDemoReport, getDemoCase, SAMPLE_CASE_IDS } from "@/lib/demo-cases";
import th from "@/messages/th.json";
import flow from "@/messages/blocks/flow.th.json";
import type { LineMessage } from "../types";
import { guidanceBubbles } from "./answer";
import {
  clearedMessage,
  dailyLimitMessage,
  districtSetMessage,
  errorMessage,
  rateLimitMessage,
  toFallbackMessages,
  toLineMessages,
  tooLongMessage,
  unsupportedMessage,
  welcomeMessages,
} from "./compose";
import { MAX_BUBBLE_BYTES, MAX_CAROUSEL_BYTES, fitMessages, jsonBytes } from "./limits";

type Part = ChatMessage["parts"][number];

const json = (x: unknown) => JSON.stringify(x);
const msg = (parts: Part[]): ChatMessage => ({ id: "m1", role: "assistant", parts });
const text = (t: string): Part => ({ type: "text", text: t, state: "done" });
const block = (data: BlockData, id = "b"): Part => ({ type: "data-block", id, data });
const source = (n: number, url = `https://example${n}.go.th/page`): Part => ({
  type: "source-url",
  sourceId: String(n),
  url,
  title: `หน้าราชการ ${n}`,
});
const citation = (n: number, o: Partial<Citation> = {}): Citation => ({
  source_id: String(n),
  url: `https://example${n}.go.th/page`,
  title: `หน้าราชการ ${n}`,
  domain: `example${n}.go.th`,
  trust_tier: "T1",
  agency: { id: "dopa", name: "กรมการปกครอง" },
  fetched_at: "2026-11-20T03:00:00Z",
  is_stale: false,
  ...o,
});
const answer = (o: Partial<AnswerData> = {}): Part => ({
  type: "data-answer",
  data: { answer_id: "a1", not_found: false, refused: false, as_of: "2026-11-20", translated: false, citations: [], ...o },
});

const ANSWER_TEXT = "ทำบัตรประชาชนใหม่ได้ที่สำนักงานเขตใดก็ได้ [1] ค่าธรรมเนียม 100 บาท [2]";
const GUIDANCE_TEXT = "ควรไปแต่เช้าเพราะคิวยาวช่วงสาย";
const cited = (extra: Part[] = []) =>
  msg([
    text(ANSWER_TEXT),
    source(1),
    source(2),
    { type: "data-guidance", id: "g", data: { text: GUIDANCE_TEXT } },
    answer({ citations: [citation(1), citation(2)] }),
    ...extra,
  ]);

/** Every hard LINE limit, plus the copy rules that apply to every reply. */
function expectWithinLimits(messages: LineMessage[]) {
  expect(messages.length).toBeGreaterThan(0);
  expect(messages.length).toBeLessThanOrEqual(5);
  for (const m of messages) {
    const s = json(m);
    expect(s).not.toContain("undefined");
    expect(s).not.toContain("[object Object]");
    if (m.type === "text") {
      expect(m.text.trim()).not.toBe("");
      expect(Array.from(m.text).length).toBeLessThanOrEqual(5000);
    } else {
      expect(m.altText.trim()).not.toBe("");
      expect(Array.from(m.altText).length).toBeLessThanOrEqual(400);
      // LINE's limits are bytes of the JSON (30 KB a bubble, 50 KB a carousel); Thai is 3 bytes a character.
      expect(jsonBytes(m)).toBeLessThanOrEqual(MAX_CAROUSEL_BYTES);
      const bubbles = m.contents.type === "carousel" ? (m.contents.contents as unknown[]) : [m.contents];
      expect(bubbles.length).toBeGreaterThan(0);
      expect(bubbles.length).toBeLessThanOrEqual(12);
      for (const b of bubbles) expect(jsonBytes(b)).toBeLessThanOrEqual(MAX_BUBBLE_BYTES);
      // LINE accepts the location action only in quick replies.
      expect(json(m.contents)).not.toContain('"type":"location"');
    }
    for (const [, label] of s.matchAll(/"label":"([^"]*)"/g)) {
      expect(Array.from(label).length).toBeLessThanOrEqual(20);
      expect(label.trim()).not.toBe("");
    }
    if (m.quickReply) {
      expect(m.quickReply.items.length).toBeGreaterThan(0);
      expect(m.quickReply.items.length).toBeLessThanOrEqual(13);
      for (const item of m.quickReply.items) {
        if (item.action.type === "message") expect(item.action.text.trim()).not.toBe("");
      }
    }
  }
  // Nothing left for fitMessages to trim.
  expect(fitMessages(messages)).toEqual(messages);
}

const containing = (messages: LineMessage[], needle: string) => messages.filter((m) => json(m).includes(needle));

afterEach(() => {
  vi.restoreAllMocks();
});

describe("toLineMessages: answers", () => {
  it("the answer's altText is plain: no bold, heading, link syntax or [n] markers", () => {
    const markdown = "## **บัตรหาย** ไปที่[สำนักงานเขต](https://example.go.th/a) ได้เลย [1] ค่าธรรมเนียม _100_ บาท [2]\nบรรทัดสอง";
    const { messages } = toLineMessages(
      msg([text(markdown), source(1), source(2), answer({ citations: [citation(1), citation(2)] })]),
      {},
    );
    const first = messages[0];
    expect(first.type).toBe("flex");
    if (first.type !== "flex") return;
    expect(first.altText).toBe("บัตรหาย ไปที่สำนักงานเขต ได้เลย ค่าธรรมเนียม 100 บาท");
    // The card itself keeps its citation markers.
    expect(json(first.contents)).toContain("[1]");
  });

  it("an altText skips a first line that is only markers", () => {
    const { messages } = toLineMessages(msg([text("**[1]**\nค่าธรรมเนียม 100 บาท")]), {});
    const first = messages[0];
    if (first.type === "flex") expect(first.altText).toBe("ค่าธรรมเนียม 100 บาท");
    else expect(first.type).toBe("flex");
  });

  it("a cited answer gives one answer message, a sources bubble with the as-of date, and the guidance apart", () => {
    const { messages, askedForLocation } = toLineMessages(cited(), {});
    expectWithinLimits(messages);
    expect(askedForLocation).toBe(false);

    const answerMessages = containing(messages, "ทำบัตรประชาชนใหม่ได้ที่สำนักงานเขตใดก็ได้");
    expect(answerMessages).toHaveLength(1);
    const answerMessage = answerMessages[0];
    expect(messages[0]).toBe(answerMessage);
    expect(answerMessage.type).toBe("flex");
    // The [n] markers stay in the cited text, and the agency heads the card.
    expect(json(answerMessage)).toContain("[1]");
    expect(json(answerMessage)).toContain("กรมการปกครอง");
    // Guidance never inside the cited card.
    expect(json(answerMessage)).not.toContain(GUIDANCE_TEXT);
    expect(json(answerMessage)).not.toContain(th.answer.generalTitle);
    if (answerMessage.type === "flex") expect(answerMessage.altText).toContain("ทำบัตรประชาชนใหม่");

    const sources = containing(messages, "ใช้ 2 แหล่งข้อมูล");
    expect(sources).toHaveLength(1);
    expect(json(sources[0])).toContain("https://example1.go.th/page");
    expect(json(sources[0])).toContain("https://example2.go.th/page");
    expect(json(sources[0])).toContain("ข้อมูล ณ วันที่ 20 พ.ย. 2569");

    const guidance = containing(messages, GUIDANCE_TEXT);
    expect(guidance).toHaveLength(1);
    expect(json(guidance[0])).toContain(th.answer.generalTitle);
    // Order: answer, sources, guidance.
    expect(messages.indexOf(sources[0])).toBeGreaterThan(messages.indexOf(answerMessage));
    expect(messages.indexOf(guidance[0])).toBeGreaterThan(messages.indexOf(sources[0]));
    // The web's copy/like bar has no LINE card.
    expect(json(messages)).not.toContain("actions");
  });

  it("a guidance-only reply has no answer card, only the guidance card", () => {
    const { messages } = toLineMessages(msg([text(GUIDANCE_TEXT), answer({ general: true, as_of: null })]), {});
    expectWithinLimits(messages);
    expect(messages).toHaveLength(1);
    expect(json(messages[0])).toContain(th.answer.generalTitle);
    // The one card is exactly the guidance card: no cited answer bubble.
    expect(messages[0].type === "flex" && messages[0].contents).toEqual(guidanceBubbles(GUIDANCE_TEXT)[0]);
  });

  it("a not-found answer shows the uncertain card and related pages, never the hidden text", () => {
    const message = msg([
      text("ข้อความที่ต้องซ่อน"),
      block({ kind: "hotline", name: "สายด่วนสำนักงานเขต", number: "1555" }, "h"),
      answer({
        not_found: true,
        as_of: null,
        related: [
          { url: "https://bangkok.go.th/a", title: "หน้าใกล้เคียง ก", domain: "bangkok.go.th" },
          { url: "https://bangkok.go.th/b", title: "หน้าใกล้เคียง ข", domain: "bangkok.go.th" },
        ],
      }),
    ]);
    const { messages } = toLineMessages(message, {});
    expectWithinLimits(messages);
    expect(json(messages)).not.toContain("ข้อความที่ต้องซ่อน");
    const uncertain = containing(messages, th.answer.notFoundBody);
    expect(uncertain.length).toBeGreaterThan(0);
    expect(json(uncertain[0])).toContain("tel:1555");
    // The not-found lookup link is absolute so LINE can open it.
    expect(json(uncertain[0])).toContain("https://bkk-aio.vercel.app/th/sources");
    const related = containing(messages, "https://bangkok.go.th/a");
    expect(related).toHaveLength(1);
    expect(json(related[0])).toContain("https://bangkok.go.th/b");
    expect(json(related[0])).toContain(th.answer.relatedTitle);
    expect(messages.indexOf(related[0])).toBeGreaterThan(messages.indexOf(uncertain[0]));
  });

  it("a not-found answer in a known district links to the district page", () => {
    const { messages } = toLineMessages(msg([answer({ not_found: true, as_of: null })]), { district: "bangna" });
    expectWithinLimits(messages);
    expect(json(messages)).toContain("https://bkk-aio.vercel.app/th/districts/bangna");
  });

  it("a stale citation shows the stale tag with the sources", () => {
    const message = msg([text(ANSWER_TEXT), source(1), answer({ citations: [citation(1, { is_stale: true })] })]);
    const { messages } = toLineMessages(message, {});
    expectWithinLimits(messages);
    const sources = containing(messages, "ใช้ 1 แหล่งข้อมูล");
    expect(sources).toHaveLength(1);
    expect(json(sources[0])).toContain(th.answer.stale);
  });

  it("a 30 000-character answer with 12 sources stays within every LINE limit and keeps the sources", () => {
    const paragraph = "ขั้นตอนการยื่นคำขอมีรายละเอียดดังนี้ ผู้ยื่นต้องเตรียมเอกสารให้ครบถ้วน [1] ".repeat(6);
    const long = Array.from({ length: 80 }, () => paragraph).join("\n\n").slice(0, 30_000);
    expect(long.length).toBe(30_000);
    const sources = Array.from({ length: 12 }, (_, i) => source(i + 1));
    const message = msg([
      text(long),
      ...sources,
      { type: "data-guidance", id: "g", data: { text: GUIDANCE_TEXT.repeat(200) } },
      answer({ citations: Array.from({ length: 12 }, (_, i) => citation(i + 1)) }),
    ]);
    const { messages } = toLineMessages(message, {});
    expectWithinLimits(messages);
    expect(json(messages)).toContain("ดูต่อบนเว็บ");
    expect(containing(messages, "ใช้ 12 แหล่งข้อมูล")).toHaveLength(1);
    expect(json(messages)).toContain("https://example12.go.th/page");
    expect(json(messages)).toContain(th.answer.generalTitle);
  });
});

describe("toLineMessages: UTF-8 byte limits", () => {
  const SENTENCE = "ผู้ยื่นคำขอต้องเตรียมสำเนาบัตรประจำตัวประชาชนและทะเบียนบ้านไปด้วยทุกครั้ง ";
  const thaiText = (chars: number) => {
    const paragraphs: string[] = [];
    let length = 0;
    while (length < chars) {
      const p = SENTENCE.repeat(8).trim();
      paragraphs.push(p);
      length += p.length + 2;
    }
    return paragraphs.join("\n\n").slice(0, chars);
  };

  it("a 30 000-character all-Thai answer with 12 sources renders as cards within the byte limits", () => {
    const long = thaiText(30_000);
    expect(long.length).toBe(30_000);
    expect(/[A-Za-z0-9]/.test(long)).toBe(false);
    const message = msg([
      text(long),
      ...Array.from({ length: 12 }, (_, i) => source(i + 1)),
      answer({ citations: Array.from({ length: 12 }, (_, i) => citation(i + 1)) }),
    ]);
    const { messages } = toLineMessages(message, {});
    expectWithinLimits(messages);
    const answerCards = messages.filter((m) => m.type === "flex" && json(m).includes(SENTENCE.trim()));
    // 12 pages of Thai are about 70 KB: more than one carousel, never degraded to text.
    expect(answerCards.length).toBeGreaterThan(1);
    expect(messages.filter((m) => m.type === "text" && m.text.includes(SENTENCE.trim()))).toHaveLength(0);
    expect(json(answerCards[answerCards.length - 1])).toContain("ดูต่อบนเว็บ");
    expect(containing(messages, "ใช้ 12 แหล่งข้อมูล")).toHaveLength(1);
  });

  it("splits 12 Thai-heavy bubbles into more than one carousel, keeping every bubble", () => {
    const blocks = Array.from({ length: 12 }, (_, i) => block({ kind: "text", text: `ข้อที่${"ก".repeat(i + 1)}จบ ${thaiText(1700)}` }, `t${i}`));
    const { messages } = toLineMessages(msg(blocks), {});
    expectWithinLimits(messages);
    expect(messages.length).toBeGreaterThan(1);
    expect(messages.every((m) => m.type === "flex")).toBe(true);
    for (let i = 0; i < 12; i++) expect(json(messages)).toContain(`ข้อที่${"ก".repeat(i + 1)}จบ`);
  });

  it("a bubble over the bubble byte limit falls back to plain text and logs bubble_too_large", () => {
    const log = vi.spyOn(console, "log").mockImplementation(() => {});
    // 12 sections at the builder's own caps (120-character title, 600-character body) of Thai stay within
    // its character limits but are about 30 KB of JSON: only the byte check catches this bubble.
    const huge = { kind: "expandable", sections: Array.from({ length: 12 }, () => ({ title: "ห".repeat(120), body: "ส".repeat(600) })) } as BlockData;
    const { messages } = toLineMessages(msg([block(huge, "x"), block({ kind: "callout", tone: "info", text: "ยังแสดงได้" }, "c")]), {});
    expectWithinLimits(messages);
    expect(containing(messages, "ยังแสดงได้").some((m) => m.type === "flex")).toBe(true);
    expect(messages.some((m) => m.type === "text" && m.text.includes("สสสส"))).toBe(true);
    const lines = log.mock.calls.map((c) => String(c[0])).filter((l) => l.includes("line_compose_error"));
    expect(lines.map((l) => JSON.parse(l))).toEqual([{ event: "line_compose_error", kind: "expandable", error: "bubble_too_large" }]);
  });

  it("answer text whose markdown makes a page over the bubble limit is sent as text", () => {
    const log = vi.spyOn(console, "log").mockImplementation(() => {});
    const nasty = "# a\n\n".repeat(1000) + "**b**".repeat(2000);
    const { messages } = toLineMessages(msg([text(nasty), answer()]), {});
    expectWithinLimits(messages);
    expect(messages.some((m) => m.type === "text" && m.text.includes("**b**"))).toBe(true);
    const errors = log.mock.calls.map((c) => String(c[0])).filter((l) => l.includes("line_compose_error"));
    expect(errors.map((l) => JSON.parse(l))).toContainEqual({ event: "line_compose_error", kind: "text", error: "bubble_too_large" });
  });

  it("keeps the as-of, stale and translated notes when no sources card could be shown", () => {
    const message = msg([
      text(ANSWER_TEXT),
      source(1, "ftp://example1.go.th/page"),
      answer({ citations: [citation(1, { url: "ftp://example1.go.th/page", is_stale: true })], translated: true }),
    ]);
    const { messages } = toLineMessages(message, {});
    expectWithinLimits(messages);
    expect(json(messages)).not.toContain("ใช้ 1 แหล่งข้อมูล");
    const notes = messages.filter((m) => m.type === "text" && m.text.includes("ข้อมูล ณ วันที่ 20 พ.ย. 2569"));
    expect(notes).toHaveLength(1);
    expect(json(notes[0])).toContain(th.answer.stale);
    expect(json(notes[0])).toContain(th.answer.translated);
    expect(messages.indexOf(notes[0])).toBeGreaterThan(0);
  });

  it("does not add the notes when the sources card shows them", () => {
    const { messages } = toLineMessages(cited(), {});
    expect(messages.filter((m) => m.type === "text")).toHaveLength(0);
  });
});

describe("toLineMessages: blocks", () => {
  it("an emergency block sorts first even when it arrived last", () => {
    const message = cited([
      block({ kind: "emergency", lines: [{ number: "1669", text: "เจ็บป่วยฉุกเฉิน" }] }, "e"),
    ]);
    const { messages } = toLineMessages(message, {});
    expectWithinLimits(messages);
    expect(json(messages[0])).toContain("tel:1669");
    expect(json(messages[0])).not.toContain("ทำบัตรประชาชนใหม่");
  });

  it("the privacy notice comes after the emergency card and before the answer", () => {
    const message = cited([
      block({ kind: "privacy-guard", original: "", text: "บัตร X หาย", notice: "ปิดบังเลขบัตรให้แล้ว" }, "p"),
      block({ kind: "emergency", lines: [{ number: "191", text: "เหตุร้าย" }] }, "e"),
    ]);
    const { messages } = toLineMessages(message, {});
    expectWithinLimits(messages);
    expect(json(messages[0])).toContain("tel:191");
    expect(json(messages[1])).toContain("ปิดบังเลขบัตรให้แล้ว");
    expect(json(messages[2])).toContain("ทำบัตรประชาชนใหม่");
  });

  it("never exceeds 5 messages for a message with 30 blocks, and keeps the answer", () => {
    const kinds: BlockData[] = [
      { kind: "checklist", items: ["บัตรประชาชน", "ทะเบียนบ้าน"] },
      { kind: "callout", tone: "info", text: "เปิดวันเสาร์ด้วย" },
      { kind: "weather", area: "เขตจตุจักร", when: "พรุ่งนี้", tempC: 32, summary: "ฝน", rainPct: 70, source: "กรมอุตุฯ", mock: true },
      { kind: "hotline", name: "สายด่วน กทม.", number: "1555" },
      { kind: "deadline", dateIso: "2026-12-31", label: "ยื่นภายใน", daysLeft: 34 },
    ];
    const blocks = Array.from({ length: 30 }, (_, i) => block(kinds[i % kinds.length], `b${i}`));
    const { messages } = toLineMessages(cited(blocks), {});
    expectWithinLimits(messages);
    expect(json(messages[0])).toContain("ทำบัตรประชาชนใหม่");
    expect(containing(messages, "ใช้ 2 แหล่งข้อมูล")).toHaveLength(1);
    expect(containing(messages, GUIDANCE_TEXT)).toHaveLength(1);
  });

  it("never drops the guidance when it is the whole answer, even with many higher-priority cards", () => {
    const emergency = Array.from({ length: 13 }, (_, i) => block({ kind: "emergency", lines: [{ number: "1669", text: `เหตุ ${i}` }] }, `e${i}`));
    const broken = block({ kind: "emergency", lines: "1669" } as unknown as BlockData, "ex");
    const privacy = Array.from({ length: 13 }, (_, i) => block({ kind: "privacy-guard", original: "", text: "x", notice: `ปิดบัง ${i}` }, `p${i}`));
    const message = msg([...emergency, broken, ...privacy, text(GUIDANCE_TEXT), answer({ general: true, as_of: null })]);
    const { messages } = toLineMessages(message, {});
    expectWithinLimits(messages);
    expect(messages).toHaveLength(5);
    expect(json(messages[0])).toContain("tel:1669");
    expect(json(messages[messages.length - 1])).toContain(th.answer.generalTitle);
  });

  it("a block whose builder throws degrades to plain text and the other blocks still render", () => {
    const log = vi.spyOn(console, "log").mockImplementation(() => {});
    const broken = { kind: "fees", rows: [{ label: "ค่าธรรมเนียมลับ", value: "100 บาท" }] } as unknown as BlockData;
    const message = msg([
      text("ข้อมูลค่าธรรมเนียม"),
      block(broken, "f"),
      block({ kind: "checklist", items: ["บัตรประชาชน"] }, "c"),
      answer(),
    ]);
    const { messages } = toLineMessages(message, {});
    expectWithinLimits(messages);
    expect(json(messages)).toContain("ค่าธรรมเนียมลับ");
    expect(containing(messages, "บัตรประชาชน").some((m) => m.type === "flex")).toBe(true);
    const lines = log.mock.calls.map((c) => String(c[0]));
    const errorLine = lines.find((l) => l.includes("line_compose_error"));
    expect(errorLine).toBeDefined();
    expect(JSON.parse(errorLine!)).toEqual({ event: "line_compose_error", kind: "fees", error: "TypeError" });
    expect(lines.join("\n")).not.toContain("ค่าธรรมเนียมลับ");
  });

  it("a part that breaks deriveNodes falls back to the plain-text reply instead of throwing", () => {
    const log = vi.spyOn(console, "log").mockImplementation(() => {});
    const broken = { type: "text" } as unknown as Part;
    const message = msg([
      broken,
      block({ kind: "emergency", lines: [{ number: "1669", text: "เจ็บป่วยฉุกเฉิน" }] }, "e"),
      text(ANSWER_TEXT),
      answer(),
    ]);
    const { messages, askedForLocation } = toLineMessages(message, {});
    expectWithinLimits(messages);
    expect(askedForLocation).toBe(false);
    expect(messages.every((m) => m.type === "text")).toBe(true);
    expect(json(messages[0])).toContain("1669");
    expect(log.mock.calls.map((c) => String(c[0])).some((l) => l.includes("line_compose_error"))).toBe(true);
  });

  it("a kind without a card falls back to its plain text, keeping จำลอง", () => {
    const message = msg([
      block({ kind: "weather", area: "เขตจตุจักร", when: "พรุ่งนี้", tempC: 32, summary: "ฝนฟ้าคะนอง", rainPct: 70, source: "กรมอุตุฯ", mock: true }),
    ]);
    const { messages } = toLineMessages(message, {});
    expectWithinLimits(messages);
    expect(messages).toHaveLength(1);
    expect(messages[0].type).toBe("text");
    expect(json(messages[0])).toContain("จำลอง");
    expect(json(messages[0])).toContain("เขตจตุจักร");
  });

  it("the plan's searching list is not sent, in cards or in the plain-text fallback", () => {
    const searching = block({ kind: "searching", steps: [{ label: "บัตรคนพิการ", done: true }, { label: "กำลังเขียนแผน", done: true }] }, "block-plan-search");
    const message = msg([searching, text("**สัปดาห์แรก**\n1. ทำบัตรประจำตัวคนพิการ")]);
    const { messages } = toLineMessages(message, {});
    expectWithinLimits(messages);
    expect(json(messages)).toContain("สัปดาห์แรก");
    expect(json(messages)).not.toContain("กำลังเขียนแผน");
    expect(json(toFallbackMessages(message))).not.toContain("กำลังเขียนแผน");
  });

  it("a location-request block asks for the location in a quick reply, never inside Flex", () => {
    const message = msg([text("ศูนย์บริการที่ใกล้ที่สุด"), answer(), block({ kind: "location-request" }, "l")]);
    const { messages, askedForLocation } = toLineMessages(message, {});
    expectWithinLimits(messages);
    expect(askedForLocation).toBe(true);
    const last = messages[messages.length - 1];
    const actions = last.quickReply?.items.map((i) => i.action) ?? [];
    expect(actions[0]).toEqual({ type: "location", label: "ส่งตำแหน่ง" });
    expect(actions.length).toBe(13);
    for (const m of messages) if (m.type === "flex") expect(json(m.contents)).not.toContain('"type":"location"');
  });

  it("the location quick reply wins over follow-up chips", () => {
    const message = msg([
      text("ศูนย์บริการ"),
      answer(),
      block({ kind: "quick-replies", options: ["ต้องใช้เอกสารอะไร"] }, "q"),
      block({ kind: "location-request" }, "l"),
    ]);
    const { messages } = toLineMessages(message, {});
    const last = messages[messages.length - 1];
    expect(last.quickReply?.items[0].action.type).toBe("location");
    expect(json(last.quickReply)).not.toContain("ต้องใช้เอกสารอะไร");
  });

  it("quick-replies chips become the last message's quick reply, blank ones dropped", () => {
    const message = cited([block({ kind: "quick-replies", options: ["ต้องใช้เอกสารอะไร", "  ", "ไปทำที่ไหนได้บ้าง"] }, "q")]);
    const { messages } = toLineMessages(message, {});
    expectWithinLimits(messages);
    const last = messages[messages.length - 1];
    expect(last.quickReply?.items.map((i) => i.action)).toEqual([
      { type: "message", label: "ต้องใช้เอกสารอะไร", text: "ต้องใช้เอกสารอะไร" },
      { type: "message", label: "ไปทำที่ไหนได้บ้าง", text: "ไปทำที่ไหนได้บ้าง" },
    ]);
    for (const m of messages.slice(0, -1)) expect(m.quickReply).toBeUndefined();
  });
});

describe("toLineMessages: flows", () => {
  it("an intent clarify with no options asks the question with the three th.json chips", () => {
    const { messages } = toLineMessages(msg([{ type: "data-clarify", data: { kind: "intent", question: null, options: [] } }]), {});
    expectWithinLimits(messages);
    expect(json(messages)).toContain(th.chat.intentQuestion);
    const last = messages[messages.length - 1];
    const options = [th.chat.intentOptions.ask, th.chat.intentOptions.report, th.chat.intentOptions.status];
    expect(last.quickReply?.items.map((i) => i.action)).toEqual(
      options.map((o) => ({ type: "message", label: o, text: o })),
    );
  });

  it("a district clarify offers the location button and the district chips", () => {
    const message = msg([text("เกิดเหตุที่เขตไหนคะ"), { type: "data-clarify", data: { kind: "district", question: "เกิดเหตุที่เขตไหนคะ" } }]);
    const { messages, askedForLocation } = toLineMessages(message, {});
    expectWithinLimits(messages);
    expect(askedForLocation).toBe(true);
    const items = messages[messages.length - 1].quickReply?.items ?? [];
    expect(items[0].action).toEqual({ type: "location", label: "ส่งตำแหน่ง" });
    expect(items.length).toBe(13);
  });

  it("a draft report yields the submit postback and its reportId", () => {
    const report = draftDemoReport({ text: "ไฟดับ", district: "bangna", locale: "th" });
    const message = msg([text("แยกเรื่องให้แล้วค่ะ"), { type: "data-report", data: report }]);
    const { messages, reportId } = toLineMessages(message, {});
    expectWithinLimits(messages);
    expect(reportId).toBe(report.report_id);
    expect(json(messages)).toContain(`"data":"submit:${report.report_id}"`);
    expect(json(messages)).toContain("จำลอง");
    // The report card comes after the text that introduces it.
    expect(json(messages[0])).toContain("แยกเรื่องให้แล้วค่ะ");
  });

  it("case-status cards render after the answer text", () => {
    const status = getDemoCase(SAMPLE_CASE_IDS[0], "th");
    expect(status).not.toBeNull();
    const message = msg([text("สถานะล่าสุดค่ะ"), { type: "data-case-status", data: { cases: [status!] } }]);
    const { messages, reportId } = toLineMessages(message, {});
    expectWithinLimits(messages);
    expect(reportId).toBeUndefined();
    expect(json(messages[messages.length - 1])).toContain(status!.case_id);
  });

  it("a message with only a data-intent part returns one short Thai text message", () => {
    const { messages } = toLineMessages(msg([{ type: "data-intent", data: { intent: "ask", confidence: 0.9 } }]), {});
    expectWithinLimits(messages);
    expect(messages).toHaveLength(1);
    expect(messages[0].type).toBe("text");
    if (messages[0].type === "text") expect(messages[0].text).toMatch(/[ก-๙]/);
  });
});

describe("toFallbackMessages", () => {
  it("a cited answer: plain answer text, guidance and each source as [n] title url", () => {
    const out = toFallbackMessages(cited());
    expect(out.length).toBeGreaterThan(0);
    expect(out.length).toBeLessThanOrEqual(5);
    const all = out.map((m) => (m.type === "text" ? m.text : "")).join("\n");
    for (const m of out) {
      expect(m.type).toBe("text");
      if (m.type === "text") expect(Array.from(m.text).length).toBeLessThanOrEqual(4500);
    }
    expect(all).toContain("ทำบัตรประชาชนใหม่ได้ที่สำนักงานเขตใดก็ได้");
    expect(all).toContain(GUIDANCE_TEXT);
    expect(all).toContain("[1] หน้าราชการ 1 https://example1.go.th/page");
    expect(all).toContain("[2] หน้าราชการ 2 https://example2.go.th/page");
  });

  it("emergency numbers come first and the hotline is kept", () => {
    const out = toFallbackMessages(
      cited([
        block({ kind: "hotline", name: "สายด่วน กทม.", number: "1555" }, "h"),
        block({ kind: "emergency", lines: [{ number: "1669", text: "เจ็บป่วยฉุกเฉิน" }] }, "e"),
      ]),
    );
    const first = out[0].type === "text" ? out[0].text : "";
    expect(first.startsWith(flow.emergencyTitle)).toBe(true);
    expect(first).toContain("1669");
    expect(json(out)).toContain("1555");
  });

  it("a malformed emergency block does not break the fallback; the rest is still sent", () => {
    const broken = block({ kind: "emergency", lines: "1669" } as unknown as BlockData, "e");
    const out = toFallbackMessages(cited([broken, { type: "text" } as unknown as Part, block(null as unknown as BlockData, "n")]));
    expect(out.length).toBeGreaterThan(0);
    const all = json(out);
    expect(all).toContain("https://example1.go.th/page");
    expect(all).toContain(GUIDANCE_TEXT);
    expect(all).not.toContain("undefined");
  });

  it("a very long answer stays within 5 messages of at most 4500 characters", () => {
    const out = toFallbackMessages(msg([text("ก".repeat(40_000)), answer()]));
    expect(out.length).toBeLessThanOrEqual(5);
    for (const m of out) if (m.type === "text") expect(Array.from(m.text).length).toBeLessThanOrEqual(4500);
  });

  it("an empty message still gives one Thai text", () => {
    const out = toFallbackMessages(msg([]));
    expect(out).toHaveLength(1);
  });
});

describe("system messages", () => {
  const all = (): [string, LineMessage[]][] => [
    ["welcome", welcomeMessages()],
    ["error", [errorMessage()]],
    ["unsupported", [unsupportedMessage()]],
    ["tooLong", [tooLongMessage()]],
    ["dailyLimit", [dailyLimitMessage()]],
    ["rateLimit", [rateLimitMessage()]],
    ["cleared", [clearedMessage()]],
    ["districtSet", [districtSetMessage("บางนา")]],
  ];

  it.each(all())("%s passes fitMessages unchanged and within limits", (_, messages) => {
    expectWithinLimits(messages);
    expect(fitMessages(messages)).toEqual(messages);
  });

  it("the welcome says what is kept for 24 hours and how to clear it, with the intent chips", () => {
    const messages = welcomeMessages();
    const s = json(messages);
    expect(s).toContain("24 ชั่วโมง");
    expect(s).toContain("ล้างประวัติ");
    const last = messages[messages.length - 1];
    expect(last.quickReply?.items.map((i) => i.action.label)).toEqual([
      th.chat.intentOptions.ask,
      th.chat.intentOptions.report,
      th.chat.intentOptions.status,
    ]);
  });

  it("the error message offers a retry", () => {
    const m = errorMessage();
    expect(json(m)).toContain("ขออภัย");
    // A postback: Task 10 re-runs the last question; a text chip would reach the pipeline as a new question.
    expect(m.quickReply?.items.map((i) => i.action)).toEqual([
      { type: "postback", label: "ลองอีกครั้ง", data: "retry", displayText: "ลองอีกครั้ง" },
    ]);
  });

  it("the too-long message names the 1000-character limit", () => {
    expect(json(tooLongMessage())).toMatch(/1,?000/);
  });

  it("the daily-limit message reuses the web wording", () => {
    expect(json(dailyLimitMessage())).toContain("ขออภัย วันนี้ระบบสาธิตตอบคำถามครบจำนวนที่ตั้งไว้แล้ว กรุณาลองใหม่พรุ่งนี้");
  });

  it("the district message names the district once", () => {
    const s = json(districtSetMessage("เขตบางนา"));
    expect(s).toContain("บางนา");
    expect(s).not.toContain("เขตเขต");
  });
});
