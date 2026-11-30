import { describe, expect, it } from "vitest";

import type { ChatMessage } from "@/lib/chat-types";

import { deriveNodes, plainAnswer, renumberCitations, splitAnswer, type DeriveLabels } from "./derive-blocks";

const labels: DeriveLabels = {
  notFound: "ไม่พบข้อมูลทางการ",
  callDistrict: "โทรถามเขต",
  askOther: "ถามเรื่องอื่น",
  askOtherText: "ขอถามเรื่องอื่น",
  intentQuestion: "ต้องการอะไร",
  intentOptions: ["ถาม", "แจ้ง", "สถานะ"],
};
const base = { streaming: false, complete: true, textIsGuidance: false, labels };
const answer = (not_found: boolean): ChatMessage["parts"][number] => ({
  type: "data-answer",
  data: { answer_id: "x", not_found, refused: false, as_of: null, translated: false, citations: [] },
});

describe("deriveNodes", () => {
  it("turns a markdown ordered list into steps, keeping the intro and the trailing text", () => {
    const message: ChatMessage = {
      id: "m",
      role: "assistant",
      parts: [
        { type: "text", text: "ทำได้ 2 ขั้นตอน\n\n1. **ยื่นคำขอ** ที่สำนักงานเขต\n2. ชำระเงิน: 100 บาท\n\nขอให้โชคดีค่ะ" },
        answer(false),
      ],
    };
    const nodes = deriveNodes(message, base);
    expect(nodes.map((node) => (node.type === "block" ? node.block.kind : node.type))).toEqual([
      "text",
      "steps",
      "text",
      "part",
      "actions",
    ]);
    const steps = nodes.find((node) => node.type === "block" && node.block.kind === "steps");
    expect(steps?.type === "block" && steps.block.kind === "steps" && steps.block.steps).toEqual([
      { title: "ยื่นคำขอ", detail: "ที่สำนักงานเขต" },
      { title: "ชำระเงิน", detail: "100 บาท" },
    ]);
  });

  it("leaves the list out when a visual guide shows the same steps", () => {
    const message: ChatMessage = {
      id: "m",
      role: "assistant",
      parts: [
        { type: "text", text: "สมัครในแอป\n\n1. เปิดแอป ThaiD\n2. กดลงทะเบียน\n\nเสร็จแล้ว" },
        answer(false),
        { type: "data-block", id: "block-visual-guide", data: { kind: "visual-guide", steps: [{ text: "เปิดแอป ThaiD" }, { text: "กดลงทะเบียน" }] } },
      ],
    };
    const kinds = deriveNodes(message, base).map((node) => (node.type === "block" ? node.block.kind : node.type));
    expect(kinds).toEqual(["text", "text", "part", "visual-guide", "actions"]);
  });

  it("turns not_found into an uncertain block that calls the hotline", () => {
    const message: ChatMessage = {
      id: "m",
      role: "assistant",
      parts: [
        { type: "text", text: "hidden" },
        { type: "data-block", id: "h", data: { kind: "hotline", name: "เขต", number: "1555" } },
        answer(true),
      ],
    };
    const nodes = deriveNodes(message, base);
    const uncertain = nodes.find((node) => node.type === "block" && node.block.kind === "uncertain");
    expect(uncertain?.type === "block" && uncertain.block.kind === "uncertain" && uncertain.block.actions).toEqual([
      { label: "โทรถามเขต", href: "tel:1555" },
      { label: "ถามเรื่องอื่น", ask: "ขอถามเรื่องอื่น" },
    ]);
    expect(nodes.some((node) => node.type === "text")).toBe(false);
  });
});

describe("splitAnswer", () => {
  const kinds = (text: string) => splitAnswer(text).map((segment) => (segment.type === "block" ? segment.block.kind : "text"));

  it("turns a documents list into a checklist titled by its lead, and the labelled warning into a callout, in text order", () => {
    const text = [
      "ทำบัตรใหม่ได้ที่สำนักงานเขต [1]",
      "**เอกสารที่ต้องเตรียม:**",
      "- บัตรประชาชนเดิม [1]",
      "- **สูติบัตร** (ถ้ามี)",
      "",
      "ข้อควรระวัง: บัตรหายต้องแจ้งความก่อน [2]",
      "",
      "ใช้เวลาประมาณ 15 นาที [1]",
    ].join("\n");
    expect(splitAnswer(text)).toEqual([
      { type: "text", text: "ทำบัตรใหม่ได้ที่สำนักงานเขต [1]" },
      { type: "block", block: { kind: "checklist", title: "เอกสารที่ต้องเตรียม", items: ["บัตรประชาชนเดิม", "สูติบัตร (ถ้ามี)"] } },
      { type: "block", block: { kind: "callout", tone: "warning", text: "บัตรหายต้องแจ้งความก่อน" } },
      { type: "text", text: "ใช้เวลาประมาณ 15 นาที [1]" },
    ]);
  });

  it("leaves a bullet list without a documents lead, and a steps lead, as text", () => {
    expect(kinds("ข้อดี:\n- เร็ว\n- ถูก")).toEqual(["text"]);
    expect(kinds("ขั้นตอนการยื่นเอกสาร:\n- ยื่น\n- รอ")).toEqual(["text"]);
  });

  it("folds headed sections after the opening into an expandable, keeping steps in the opening", () => {
    const text = "ยื่นภาษีออนไลน์ได้ภายใน 31 มี.ค. [1]\n\n1. เข้าเว็บ\n2. กรอกแบบ\n\n### ลดหย่อน\n- ประกันสังคม [2]\n\n### เอกสาร\nหนังสือรับรองการหักภาษี";
    expect(splitAnswer(text)).toEqual([
      { type: "text", text: "ยื่นภาษีออนไลน์ได้ภายใน 31 มี.ค. [1]" },
      { type: "block", block: { kind: "steps", steps: [{ title: "เข้าเว็บ" }, { title: "กรอกแบบ" }] } },
      {
        type: "block",
        block: { kind: "expandable", sections: [{ title: "ลดหย่อน", body: "• ประกันสังคม" }, { title: "เอกสาร", body: "หนังสือรับรองการหักภาษี" }] },
      },
    ]);
    // A reply that opens with a heading is laid out by its headings, not folded.
    expect(kinds("### ก\nหนึ่ง\n### ข\nสอง")).toEqual(["text"]);
  });

  it("plain answer drops heading marks and markers but keeps every line", () => {
    const message: ChatMessage = { id: "m", role: "assistant", parts: [{ type: "text", text: "สรุป [1]\n\n### ลดหย่อน\n- ประกันสังคม [2]" }] };
    expect(plainAnswer(message)).toBe("สรุป\n\nลดหย่อน\n- ประกันสังคม");
  });
});

describe("renumberCitations", () => {
  const source = (id: string, url: string) => ({ type: "source-url" as const, sourceId: id, url, title: url });
  it("numbers the listed sources from 1, in the text, the source parts and the citations", () => {
    const message: ChatMessage = {
      id: "m",
      role: "assistant",
      parts: [
        { type: "text", text: "ขึ้นกับจุดประสงค์ [5] และเอกสาร [7][5]" },
        source("5", "https://a.go.th"),
        source("7", "https://b.go.th"),
        {
          type: "data-answer",
          data: {
            answer_id: "x", not_found: false, refused: false, as_of: null, translated: false,
            citations: [{ source_id: "5", url: "https://a.go.th", title: "a", domain: "a.go.th", trust_tier: "1", agency: { id: "a", name: "a" }, fetched_at: "2026-11-01T00:00:00Z", is_stale: false }],
          },
        },
      ],
    };
    const out = renumberCitations(message);
    expect(out.parts[0]).toMatchObject({ text: "ขึ้นกับจุดประสงค์ [1] และเอกสาร [2][1]" });
    expect(out.parts.filter((p) => p.type === "source-url").map((p) => p.type === "source-url" && p.sourceId)).toEqual(["1", "2"]);
    expect(out.parts[3]).toMatchObject({ data: { citations: [{ source_id: "1" }] } });
  });

  it("drops an unlisted marker that would now point at a listed source", () => {
    const message: ChatMessage = {
      id: "m",
      role: "assistant",
      parts: [{ type: "text", text: "ก [1] ข [5]" }, source("5", "https://a.go.th")],
    };
    expect(renumberCitations(message).parts[0]).toMatchObject({ text: "ก ข [1]" });
  });

  it("returns the same message when the numbers already start at 1", () => {
    const message: ChatMessage = { id: "m", role: "assistant", parts: [{ type: "text", text: "ก [1]" }, source("1", "https://a.go.th")] };
    expect(renumberCitations(message)).toBe(message);
  });
});

describe("source chips", () => {
  const cite = (id: string, url: string, source_type?: "thai_gov" | "foreign_gov") => ({
    source_id: id, url, title: url, domain: new URL(url).hostname, trust_tier: "T1",
    ...(source_type ? { source_type } : {}),
    agency: { id: "a", name: `agency ${id}` }, fetched_at: "2026-11-01T00:00:00Z", is_stale: false,
  });
  it("carry each citation's source type, and a Thai government type for answers saved before types existed", () => {
    const message: ChatMessage = {
      id: "m",
      role: "assistant",
      parts: [
        { type: "text", text: "ข้อหนึ่ง [1] ข้อสอง [2]" },
        { type: "source-url", sourceId: "1", url: "https://bangkok.diplo.de/a", title: "a" },
        { type: "source-url", sourceId: "2", url: "https://www.dlt.go.th/b", title: "b" },
        {
          type: "data-answer",
          data: {
            answer_id: "x", not_found: false, refused: false, as_of: null, translated: false,
            citations: [cite("1", "https://bangkok.diplo.de/a", "foreign_gov"), cite("2", "https://www.dlt.go.th/b")],
          },
        },
      ],
    };
    const sources = deriveNodes(message, base).find((node) => node.type === "block" && node.block.kind === "sources");
    expect(sources?.type === "block" && sources.block.kind === "sources" && sources.block.sources.map((s) => s.sourceType)).toEqual([
      "foreign_gov",
      "thai_gov",
    ]);
  });
});
