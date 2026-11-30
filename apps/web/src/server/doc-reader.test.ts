import { describe, expect, it } from "vitest";

import { chatRequestSchema } from "@/server/chat";
import { MAX_IMAGE_CHARS, redactReading, type Reading } from "@/server/doc-reader";

const dataUrl = (type: string, bytes: number[], pad = 0) =>
  `data:${type};base64,${Buffer.from([...bytes, ...new Array<number>(pad).fill(0)]).toString("base64")}`;
const JPEG = dataUrl("image/jpeg", [0xff, 0xd8, 0xff, 0xe0], 32);
const body = (messages: unknown[]) => ({ messages, locale: "th" });

describe("chat request with a photo", () => {
  it("accepts a JPEG, PNG or WebP on the newest user message only", () => {
    expect(chatRequestSchema.safeParse(body([{ role: "user", text: "นี่คืออะไร", image: JPEG }])).success).toBe(true);
    const png = dataUrl("image/png", [0x89, 0x50, 0x4e, 0x47], 32);
    expect(chatRequestSchema.safeParse(body([{ role: "user", text: "x", image: png }])).success).toBe(true);
    const older = [{ role: "user", text: "a", image: JPEG }, { role: "assistant", text: "b" }, { role: "user", text: "c" }];
    expect(chatRequestSchema.safeParse(body(older)).success).toBe(false);
  });

  it("rejects other types, bytes that do not match the type, and oversize images", () => {
    const gif = dataUrl("image/gif", [0x47, 0x49, 0x46, 0x38], 32);
    const mislabelled = dataUrl("image/jpeg", [0x89, 0x50, 0x4e, 0x47], 32);
    const huge = `data:image/jpeg;base64,/9j/${"A".repeat(MAX_IMAGE_CHARS)}`;
    for (const image of [gif, mislabelled, huge, "https://example.com/a.jpg"]) {
      expect(chatRequestSchema.safeParse(body([{ role: "user", text: "x", image }])).success).toBe(false);
    }
  });
});

describe("redactReading", () => {
  it("drops fields that hold an ID or account number and masks them in the text", () => {
    const reading: Reading = {
      kind: "government",
      title: "หมายเรียก",
      agency: "สถานีตำรวจ",
      fields: [
        { label: "จาก", value: "สถานีตำรวจนครบาลลุมพินี" },
        { label: "เลขบัตร", value: "1-2345-67890-12-3" },
        { label: "บัญชี", value: "123-4-56789-0" },
      ],
      due_date: "5 ม.ค. 2570",
      explanation: "ผู้ถือบัตร 1234567890123 ต้องไปพบพนักงานสอบสวน",
      follow_ups: ["โอนเงินเข้าบัญชี 1234567890 ได้ไหม"],
    };
    const clean = redactReading(reading);
    expect(clean.fields).toEqual([{ label: "จาก", value: "สถานีตำรวจนครบาลลุมพินี" }]);
    expect(JSON.stringify(clean)).not.toMatch(/\d{5}/);
  });
});
