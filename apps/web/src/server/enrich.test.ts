import { describe, expect, it } from "vitest";

import type { AnswerResult } from "@/server/answer";
import { addPeriod, buildEvidence, cardReplyIntent, type CardsDraft, checkCards, listItems } from "@/server/enrich";
import type { Hit } from "@/server/retrieve";

const page = (url: string, text: string): Hit =>
  ({ url, text, domain: new URL(url).hostname, sourceType: "thai_gov", nameTh: "กรมการปกครอง", nameEn: null, nameEnSource: null }) as Hit;

const none: CardsDraft = {
  table: null,
  fees: null,
  deadline: null,
  document: null,
  handoff: null,
  payment: null,
  visual_guide: null,
  takeaway: null,
  screening: null,
  eligibility: null,
  not_eligible: null,
};

function evidence(question: string, result: Partial<AnswerResult> = {}) {
  return buildEvidence({
    question,
    history: [],
    locale: "th",
    now: new Date("2026-11-29T20:00:00+07:00"),
    result: {
      official: "แจ้งย้ายเข้าภายใน 15 วัน หากเกินปรับไม่เกิน 1,000 บาท [1]",
      guidance: "",
      sources: [
        {
          id: 1,
          hit: page("https://www.dopa.go.th/move", "แจ้งย้ายเข้าภายใน 15 วัน แบบฟอร์ม https://www.dopa.go.th/forms/bor-por-17.pdf ดูที่ https://scam.example.com/form.pdf"),
        },
      ],
      ...result,
    },
  });
}

describe("checkCards", () => {
  it("keeps cards whose numbers and links the answer backs, and drops invented ones", () => {
    const cards = checkCards(
      {
        ...none,
        fees: {
          items: [
            { label: "ค่าปรับ ถ้าเกิน 15 วัน", value: "ไม่เกิน 1,000 บาท", kind: "fine" },
            { label: "ค่าธรรมเนียม", value: "ไม่เสีย", kind: "fee" },
          ],
          total: { label: "ต้องเตรียม (ยื่นตรงเวลา)", value: "0 บาท" },
        },
        table: { headers: null, rows: [{ label: "60–69 ปี", value: "600 บาท" }, { label: "70–79 ปี", value: "700 บาท" }], highlight: null },
        document: { title: "แบบ บ.ป.17", url: "https://www.dopa.go.th/forms/bor-por-17.pdf" },
      },
      evidence("แจ้งย้ายเข้าต้องทำภายในกี่วัน ค่าปรับเท่าไหร่"),
    );
    // The table's amounts are in no source; the fee card puts the fee first and the fine after it.
    expect(cards.map((card) => card.kind)).toEqual(["fees", "document"]);
    expect(cards[0]).toMatchObject({ rows: [{ label: "ค่าธรรมเนียม" }, { label: "ค่าปรับ ถ้าเกิน 15 วัน" }] });
    expect(cards[1]).toMatchObject({ format: "PDF", meta: "กรมการปกครอง" });

    // A link that is not official, or not in any source, gives no card.
    for (const url of ["https://scam.example.com/form.pdf", "https://www.dopa.go.th/forms/other.pdf"]) {
      expect(checkCards({ ...none, document: { title: "แบบฟอร์ม", url } }, evidence("แบบฟอร์มแจ้งย้าย"))).toEqual([]);
    }
  });

  it("computes the deadline from the day the reader gave, and only then", () => {
    const deadline = { label: "วันสุดท้ายที่แจ้งย้ายเข้าได้", amount: 15, unit: "day" as const, start_date: "2026-11-28", start_quote: "เมื่อวาน", note: "นับจากวันที่ย้ายเข้า" };
    const [card] = checkCards({ ...none, deadline }, evidence("ย้ายเข้าบ้านใหม่เมื่อวาน ต้องแจ้งย้ายภายในวันไหน"));
    expect(card).toEqual({ kind: "deadline", dateIso: "2026-12-13", daysLeft: 14, label: deadline.label, note: deadline.note });
    // The reader never said when: no date is made up.
    expect(checkCards({ ...none, deadline }, evidence("แจ้งย้ายเข้าต้องทำภายในกี่วัน"))).toEqual([]);
    expect(addPeriod("2026-01-31", 1, "month")).toBe("2026-02-28");
  });

  it("asks one screening question at a time, never right after another", () => {
    const draft = { ...none, screening: { question: "ตอนนี้อายุเท่าไหร่", why: "ใช้คำนวณอัตรา ไม่บันทึก", options: ["60–69", "70–79"] } };
    const result = { official: "อายุ 60-69 ปี ได้ 600 บาท อายุ 70-79 ปี ได้ 700 บาท [1]" };
    expect(checkCards(draft, evidence("เบี้ยยังชีพได้เท่าไหร่", result)).map((card) => card.kind)).toEqual(["choice-picker"]);
    const after = buildEvidence({
      question: "70–79",
      history: [
        { role: "user", content: "เบี้ยยังชีพได้เท่าไหร่" },
        { role: "assistant", content: "ขึ้นกับอายุ\n\n[asked the reader: ตอนนี้อายุเท่าไหร่ | 60–69 | 70–79]" },
      ],
      locale: "th",
      result: { official: result.official, guidance: "", sources: [] },
    });
    expect(checkCards(draft, after)).toEqual([]);
  });
});

describe("cardReplyIntent", () => {
  it("reads a tapped option as the earlier question answered, and a summary request as the topic", () => {
    const history = [
      { role: "user" as const, content: "เบี้ยยังชีพผู้สูงอายุได้เดือนละเท่าไหร่" },
      { role: "assistant" as const, content: "ขึ้นกับอายุ\n\n[asked the reader: ตอนนี้อายุเท่าไหร่ | 60–69 | 70–79]" },
    ];
    expect(cardReplyIntent(history, "70–79")).toMatchObject({ intent: "ask", query_th: "เบี้ยยังชีพผู้สูงอายุได้เดือนละเท่าไหร่ ตอนนี้อายุเท่าไหร่ 70–79" });
    expect(cardReplyIntent(history, "สรุปให้หน่อย")).toMatchObject({ intent: "ask", query_th: "เบี้ยยังชีพผู้สูงอายุได้เดือนละเท่าไหร่" });
    expect(cardReplyIntent(history, "ทำบัตรประชาชนที่ไหน")).toBeNull();
  });
});

describe("listItems", () => {
  it("gives the first numbered list as plain text, links reduced to their words", () => {
    const text = "ยื่นออนไลน์ [1]\n\n1. เข้าเว็บไซต์ [www.rd.go.th](https://www.rd.go.th) แล้วเลือก **E-FILING** [3]\n2. ตั้งรหัส 8 หลัก เลี่ยง `1234`\n\nจบ";
    expect(listItems(text)).toEqual(["เข้าเว็บไซต์ www.rd.go.th แล้วเลือก E-FILING", "ตั้งรหัส 8 หลัก เลี่ยง 1234"]);
  });
});
