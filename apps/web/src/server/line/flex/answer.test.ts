import { describe, expect, it } from "vitest";
import th from "@/messages/th.json";
import type { FlexComponent } from "../types";
import { answerTextBubbles, guidanceBubble, guidanceBubbles, sourcesBubble, uncertainBubble } from "./answer";
import { AGENCY_DOT } from "./tokens";

const json = (x: unknown) => JSON.stringify(x);
const buttons = (x: unknown) => [...json(x).matchAll(/"action":(\{[^}]*\})/g)].map((m) => JSON.parse(m[1]));

describe("answerTextBubbles", () => {
  it("returns one bubble with the text and no header when no agency", () => {
    const [b] = answerTextBubbles("**สวัสดี** [1]", {});
    expect(b.type).toBe("bubble");
    expect(b.header).toBeUndefined();
    expect(json(b)).toContain("[1]");
  });
  it("adds the agency header with its dot", () => {
    const [b] = answerTextBubbles("ข้อความ", { agency: { name: "สำนักงานเขต", tag: "bma" } });
    expect(b.header).toMatchObject({ type: "box" });
    expect(json(b.header)).toContain("จาก สำนักงานเขต");
    expect(json(b.header)).toContain(AGENCY_DOT.bma);
  });
  it("pages with a (n/total) suffix and caps each page at 1800 chars", () => {
    const bubbles = answerTextBubbles("ก".repeat(4000), { agency: { name: "กทม." } });
    expect(bubbles).toHaveLength(3);
    expect(json(bubbles[1].header)).toContain("(2/3)");
    expect(json(bubbles[0])).not.toContain("ก".repeat(1801));
    expect(json(answerTextBubbles("สั้น", {})[0])).not.toContain("(1/1)");
  });
  it("caps 40 000 characters at 12 bubbles; the last links to the web", () => {
    const bubbles = answerTextBubbles("ก".repeat(40_000), {});
    expect(bubbles).toHaveLength(12);
    const uri = buttons(bubbles[11]).find((a) => a.type === "uri");
    expect(uri).toMatchObject({ uri: "https://bkk-aio.vercel.app/th", label: "ดูต่อบนเว็บ" });
    expect(buttons(bubbles[0])).toHaveLength(0);
  });
  it("has no web button when it fits in 12 pages", () => {
    const bubbles = answerTextBubbles("ก".repeat(1800 * 12), {});
    expect(bubbles).toHaveLength(12);
    expect(buttons(bubbles[11])).toHaveLength(0);
  });
  it("never produces a bubble over 45 000 characters, even for pathological markdown", () => {
    const nasty = "# a\n\n".repeat(1000) + "**b**".repeat(2000);
    for (const b of answerTextBubbles(nasty, { agency: { name: "x".repeat(500) } })) {
      expect(json(b).length).toBeLessThan(45_000);
    }
  });
  it("returns nothing for blank text and never contains the guidance label", () => {
    expect(answerTextBubbles("  ", {})).toEqual([]);
    expect(json(answerTextBubbles("ข้อความ", {}))).not.toContain(th.answer.generalTitle);
  });
});

const src = (n: number, over = {}) => ({ title: `หน้า ${n}`, url: `https://example.go.th/p/${n}`, id: String(n), ...over });

describe("sourcesBubble", () => {
  it("has one uri button per source with the exact url", () => {
    const sources = [src(1), src(2, { agency: "กทม." })];
    const b = sourcesBubble(sources, { numbered: true });
    const uris = buttons(b).filter((a) => a.type === "uri");
    expect(uris.map((a) => a.uri)).toEqual(sources.map((s) => s.url));
    expect(uris.every((a) => Array.from(a.label).length <= 20)).toBe(true);
    expect(json(b)).toContain("กทม.");
    expect(json(b)).toContain("example.go.th");
  });
  it("shows numbers only when numbered, using the source id", () => {
    expect(json(sourcesBubble([src(7)], { numbered: true }))).toContain('"text":"7"');
    expect(json(sourcesBubble([src(7)], { numbered: false }))).not.toContain('"text":"7"');
  });
  it("shows the as-of date in Buddhist year", () => {
    const j = json(sourcesBubble([src(1)], { numbered: true, asOf: "2026-11-27" }));
    expect(j).toContain("27 พ.ย. 2569");
    expect(j).toContain(th.answer.asOf.split("<")[0].trim());
    expect(j).not.toContain("<date>");
  });
  it("shows stale and translated notes only when asked", () => {
    const on = json(sourcesBubble([src(1)], { numbered: true, stale: true, translated: true }));
    expect(on).toContain(th.answer.stale);
    expect(on).toContain(th.answer.translated);
    const off = json(sourcesBubble([src(1)], { numbered: true, asOf: "2026-11-27" }));
    expect(off).not.toContain(th.answer.stale);
  });
  it("takes a heading in place of the source count (the not-found related pages)", () => {
    const j = json(sourcesBubble([src(1)], { numbered: false, title: th.answer.relatedTitle }));
    expect(j).toContain(th.answer.relatedTitle);
    expect(j).not.toContain("ใช้ 1 แหล่งข้อมูล");
  });
  it("drops the button for non-http urls", () => {
    const b = sourcesBubble([src(1, { url: "javascript:alert(1)" }), src(2, { url: "line://x" }), src(3)], { numbered: true });
    const uris = buttons(b).filter((a) => a.type === "uri");
    expect(uris).toHaveLength(1);
    expect(uris[0].uri).toBe("https://example.go.th/p/3");
    expect(json(b)).not.toContain("javascript:");
  });
  it("clamps long titles and domains and survives 40 sources", () => {
    const many = Array.from({ length: 40 }, (_, i) =>
      src(i + 1, { title: "ก".repeat(500), url: `https://${"a".repeat(200)}.example.com/${i}` }),
    );
    const b = sourcesBubble(many, { numbered: true, asOf: "2026-11-27" });
    expect(json(b).length).toBeLessThan(45_000);
    expect(json(b)).not.toContain("ก".repeat(121));
    expect(json(b)).toContain(`"text":"${"a".repeat(59)}…"`); // displayed domain clamped to 60 (the uri keeps the full url)
    expect(buttons(b).filter((a) => a.type === "uri").length).toBeLessThanOrEqual(12);
  });
  it("copes with an empty list", () => {
    expect(sourcesBubble([], { numbered: false }).type).toBe("bubble");
  });
});

describe("guidanceBubble", () => {
  it("is a labelled warning bubble with the footer line", () => {
    const b = guidanceBubble("**ลองสอบถาม** สำนักงานเขต");
    const j = json(b);
    expect(j).toContain(th.answer.generalTitle);
    expect(j).toContain(th.answer.generalNote);
    expect(j).toContain(th.answer.generalBody);
    expect(j).toContain("ลองสอบถาม");
    expect(j).toContain('"#fbf1dc"');
  });
  it("handles very long text within limits", () => {
    expect(json(guidanceBubble("ก".repeat(40_000))).length).toBeLessThan(45_000);
  });
});

describe("guidanceBubbles", () => {
  const texts = (b: unknown) => [...json(b).matchAll(/"text":"([^"]*)"/g)].map((m) => m[1]);

  it("pages 5000 characters into 3 bubbles without losing text", () => {
    const text = "ก".repeat(5000);
    const bubbles = guidanceBubbles(text);
    expect(bubbles).toHaveLength(3);
    const body = (b: FlexComponent) => json(b.body);
    const joined = bubbles.map((b) => texts(b.body).join("")).join("");
    expect(joined).toBe(text);
    expect(bubbles.every((b) => body(b).length > 0)).toBe(true);
  });
  it("labels every page as guidance and puts the footer on the last page only", () => {
    const bubbles = guidanceBubbles("ก".repeat(5000));
    for (const b of bubbles) expect(json(b)).toContain("คำแนะนำทั่วไปจาก AI");
    expect(json(bubbles[0].header)).toContain("(1/3)");
    expect(json(bubbles[2].header)).toContain("(3/3)");
    expect(bubbles.map((b) => json(b).includes(th.answer.generalBody))).toEqual([false, false, true]);
    for (const b of bubbles) expect(json(b)).toContain('"#fbf1dc"');
  });
  it("caps 40 000 characters at 12 bubbles; the 12th has the web button and the footer", () => {
    const bubbles = guidanceBubbles("ก".repeat(40_000));
    expect(bubbles).toHaveLength(12);
    expect(buttons(bubbles[11]).find((a) => a.type === "uri")).toMatchObject({ uri: "https://bkk-aio.vercel.app/th" });
    expect(json(bubbles[11])).toContain(th.answer.generalBody);
    expect(buttons(bubbles[0])).toHaveLength(0);
    for (const b of bubbles) expect(json(b).length).toBeLessThan(45_000);
  });
  it("a single short page has no suffix, and blank text gives nothing", () => {
    const [b] = guidanceBubbles("สั้น");
    expect(json(b)).not.toContain("(1/1)");
    expect(json(b)).toContain(th.answer.generalBody);
    expect(guidanceBubbles("  ")).toEqual([]);
  });
  it("never shares text with the answer cards", () => {
    const answerText = "ข้อความที่อ้างอิง [1]";
    const guidanceText = "คำแนะนำทั่วไปเท่านั้น";
    expect(json(guidanceBubbles(guidanceText))).not.toContain(answerText);
    expect(json(answerTextBubbles(answerText, {}))).not.toContain(guidanceText);
    expect(json(guidanceBubbles(guidanceText))).not.toContain("[1]");
  });
});

describe("uncertainBubble", () => {
  it("renders text and actions with clamped labels and exact values", () => {
    const b = uncertainBubble("ไม่แน่ใจ", [
      { label: "เปิดเว็บไซต์สำนักงานเขตบางรักเพื่อตรวจสอบ", href: "https://bangkok.go.th/x" },
      { label: "ถามใหม่", ask: "ขอรายละเอียดเพิ่มเติม" },
      { label: "  ", ask: "x" },
      { label: "ไม่มีค่า" },
      { label: "อันตราย", href: "javascript:alert(1)" },
    ]);
    const acts = buttons(b);
    expect(acts).toHaveLength(2);
    expect(acts[0]).toMatchObject({ type: "uri", uri: "https://bangkok.go.th/x" });
    expect(Array.from(acts[0].label).length).toBeLessThanOrEqual(20);
    expect(acts[1]).toMatchObject({ type: "message", text: "ขอรายละเอียดเพิ่มเติม" });
    expect(json(b)).toContain("ไม่แน่ใจ");
    expect(json(b)).toContain(th.answer.notFound);
  });
  it("falls back to the not-found body for blank text", () => {
    expect(json(uncertainBubble("", []))).toContain(th.answer.notFoundBody);
  });
});
