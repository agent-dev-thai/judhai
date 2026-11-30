import { describe, expect, it } from "vitest";

import type { ChatMessage, SpokenLine } from "@/lib/chat-types";

import { newSpokenLines, replyChoices, writtenText } from "./voice-lab";

const reply = (parts: ChatMessage["parts"]): ChatMessage => ({ id: "a", role: "assistant", parts });
const line = (text: string, kind: SpokenLine["kind"] = "body"): SpokenLine => ({ text, sig: `sig-${text}`, kind });
const spoken = (lines: SpokenLine[], done = false): ChatMessage["parts"][number] => ({
  type: "data-spoken",
  id: "spoken",
  data: { lines, general: false, done },
});

describe("newSpokenLines", () => {
  it("hands over only the server's signed lines not yet spoken, in order", () => {
    const message = reply([spoken([line("อันนี้เป็นคำแนะนำทั่วไป", "opening"), line("ไปที่เขตค่ะ")]), { type: "text", text: "ไปที่เขต [1]" }]);
    expect(newSpokenLines(message, 0).map((item) => item.text)).toEqual(["อันนี้เป็นคำแนะนำทั่วไป", "ไปที่เขตค่ะ"]);
    expect(newSpokenLines(message, 1)).toEqual([line("ไปที่เขตค่ะ")]);
  });

  it("never speaks the written answer: no spoken part, nothing to say", () => {
    expect(newSpokenLines(reply([{ type: "text", text: "ใช้บัตรเดิม [1]" }]), 0)).toEqual([]);
  });
});

describe("writtenText", () => {
  it("shows official text, then guidance", () => {
    const message = reply([
      { type: "text", text: "ใช้บัตรเดิม [1]" },
      { type: "data-guidance", id: "g", data: { text: "ควรโทรถามก่อน" } },
    ]);
    expect(writtenText(message)).toBe("ใช้บัตรเดิม [1]\n\nควรโทรถามก่อน");
  });

  it("shows the clarifying question when there is no text", () => {
    expect(writtenText(reply([{ type: "data-clarify", data: { kind: "district", question: "ปัญหาอยู่ในเขตไหน" } }]))).toBe("ปัญหาอยู่ในเขตไหน");
  });
});

describe("replyChoices", () => {
  it("offers three choices when the intent is unclear", () => {
    const message = reply([{ type: "data-clarify", data: { kind: "intent", question: null } }]);
    expect(replyChoices(message)).toEqual({ options: ["ถามเรื่องบริการ", "แจ้งปัญหา", "ติดตามเรื่อง"], listen: false });
  });

  it("listens again by itself after the district question", () => {
    const message = reply([{ type: "data-clarify", data: { kind: "district", question: null } }]);
    expect(replyChoices(message)).toEqual({ options: [], listen: true });
  });

  it("has nothing for a reply without a question", () => {
    expect(replyChoices(reply([]))).toBeUndefined();
  });
});
