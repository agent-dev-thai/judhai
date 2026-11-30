import { describe, expect, it } from "vitest";
import type { FlexComponent } from "../types";
import { markdownToFlex, paginate, thaiDate } from "./markdown";

const spans = (c: FlexComponent) => (c.contents as { type: string; text: string; weight?: string }[]) ?? [];
const allText = (cs: FlexComponent[]) => cs.flatMap(spans).map((s) => s.text).join("");

describe("markdownToFlex", () => {
  it("renders bold spans and keeps citation markers", () => {
    const out = markdownToFlex("**ค่าธรรมเนียม** 20 บาท [1]");
    const s = spans(out[0]);
    expect(s.find((x) => x.weight === "bold")?.text).toBe("ค่าธรรมเนียม");
    expect(allText(out)).toContain("[1]");
    expect(allText(out)).not.toContain("**");
  });
  it("supports __bold__", () => {
    expect(spans(markdownToFlex("__สำคัญ__ ครับ")[0])[0]).toMatchObject({ text: "สำคัญ", weight: "bold" });
  });
  it("turns list lines into bullets", () => {
    const text = allText(markdownToFlex("- หนึ่ง\n* สอง\n3. สาม"));
    expect(text).toContain("• หนึ่ง\n• สอง");
  });
  it("renders headings as bold without hashes", () => {
    const out = markdownToFlex("## หัวข้อ\nเนื้อหา");
    expect(spans(out[0])[0]).toMatchObject({ text: "หัวข้อ", weight: "bold" });
    expect(allText(out)).not.toContain("#");
  });
  it("replaces links with their label", () => {
    const t = allText(markdownToFlex("ดู [เว็บ กทม.](https://www.bangkok.go.th) ที่ [2]"));
    expect(t).toContain("เว็บ กทม.");
    expect(t).not.toContain("https");
    expect(t).toContain("[2]");
  });
  it("leaves an unclosed ** literal and never throws", () => {
    const t = allText(markdownToFlex("**ไม่ปิด และ [1"));
    expect(t).toBe("**ไม่ปิด และ [1");
  });
  it("splits paragraphs into separate text components, wrapped", () => {
    const out = markdownToFlex("ก\n\nข");
    expect(out).toHaveLength(2);
    expect(out[0]).toMatchObject({ type: "text", wrap: true, size: "md" });
  });
  it("returns nothing for empty or blank text", () => {
    expect(markdownToFlex("")).toEqual([]);
    expect(markdownToFlex(" \n\n ")).toEqual([]);
  });
});

describe("paginate", () => {
  it("never exceeds max and loses nothing (unspaced Thai)", () => {
    const text = "ก".repeat(5000);
    const pages = paginate(text, 1800);
    expect(pages.every((p) => Array.from(p).length <= 1800)).toBe(true);
    expect(pages.join("")).toBe(text);
  });
  it("splits on paragraphs first, then sentences", () => {
    const text = `${"ก".repeat(1000)}\n\n${"ข".repeat(1000)}`;
    expect(paginate(text, 1800)).toHaveLength(2);
    const sentences = Array.from({ length: 40 }, (_, i) => `ประโยคที่ ${i} จบแล้ว.`).join(" ");
    const pages = paginate(sentences, 100);
    expect(pages.every((p) => p.length <= 100)).toBe(true);
    expect(pages.join("")).toBe(sentences);
    expect(pages.slice(0, -1).every((p) => p.trimEnd().endsWith("."))).toBe(true);
  });
  it("counts emoji as one character and never splits a surrogate pair", () => {
    const text = "😀".repeat(50);
    const pages = paginate(text, 20);
    expect(pages.map((p) => Array.from(p).length)).toEqual([20, 20, 10]);
    expect(pages.join("")).toBe(text);
  });
  it("returns [] for empty text and one page when short", () => {
    expect(paginate("", 10)).toEqual([]);
    expect(paginate("สั้น", 10)).toEqual(["สั้น"]);
  });
});

describe("thaiDate", () => {
  it("formats with Buddhist year and short month", () => {
    expect(thaiDate("2026-11-27")).toBe("27 พ.ย. 2569");
    expect(thaiDate("2026-01-05")).toBe("5 ม.ค. 2569");
  });
  it("accepts full ISO timestamps", () => {
    expect(thaiDate("2026-11-27T23:30:00+07:00")).toBe("27 พ.ย. 2569");
  });
  it("returns the input when it is not a date", () => {
    expect(thaiDate("soon")).toBe("soon");
  });
});
