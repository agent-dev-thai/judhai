import { describe, expect, it } from "vitest";
import type { LineMessage, QuickReply } from "../types";
import { bubble, carousel, txt } from "./kit";
import { MAX_BUBBLE_BYTES, MAX_CAROUSEL_BYTES, altTextOf, clamp, fitMessages, jsonBytes, quickReplyOf } from "./limits";

describe("jsonBytes", () => {
  it("counts UTF-8 bytes of the JSON, not characters", () => {
    const thai = "ก".repeat(10);
    expect(jsonBytes(thai)).toBe(32);
    expect(jsonBytes(thai)).toBeGreaterThan(JSON.stringify(thai).length);
    expect(jsonBytes({ a: 1 })).toBe(7);
  });
  it("keeps a margin under LINE's 30 KB bubble and 50 KB carousel", () => {
    expect(MAX_BUBBLE_BYTES).toBe(28_000);
    expect(MAX_CAROUSEL_BYTES).toBe(45_000);
  });
});

const qr = (t: string): QuickReply => quickReplyOf([t])!;
const text = (t: string, quickReply?: QuickReply): LineMessage => ({ type: "text", text: t, quickReply });
const bubblesOf = (m: LineMessage) => (m.type === "flex" ? (m.contents.contents as unknown[]) : []);

describe("clamp / altTextOf", () => {
  it("clamps with ellipsis", () => {
    expect(clamp("abcdef", 4)).toBe("abc…");
    expect(clamp("abc", 4)).toBe("abc");
  });
  it("altText falls back and is bounded and single-line", () => {
    expect(altTextOf("")).toBe("ข้อความใหม่");
    expect(altTextOf("  \n ")).toBe("ข้อความใหม่");
    expect(altTextOf("ก".repeat(1000)).length).toBeLessThanOrEqual(400);
    expect(altTextOf("a\nb\n\nc")).toBe("a b c");
  });
});

describe("quickReplyOf", () => {
  it("returns undefined for no input", () => {
    expect(quickReplyOf([])).toBeUndefined();
  });
  it("caps at 13 items", () => {
    const q = quickReplyOf(Array.from({ length: 15 }, (_, i) => `q${i}`))!;
    expect(q.items).toHaveLength(13);
  });
  it("label is exactly 20 chars ending in ellipsis, full text kept", () => {
    const long = "ข".repeat(40);
    const a = quickReplyOf([long])!.items[0].action;
    if (a.type !== "message") throw new Error("expected message action");
    expect(a.text).toBe(long);
    expect(a.label).toHaveLength(20);
    expect(a.label.endsWith("…")).toBe(true);
  });
  it("clamps action text to 300", () => {
    const a = quickReplyOf(["z".repeat(500)])!.items[0].action;
    if (a.type !== "message") throw new Error("expected message action");
    expect(a.text).toHaveLength(300);
  });
});

describe("fitMessages", () => {
  it("keeps 5 of 7 and moves the quick reply to the last kept, without mutating", () => {
    const q = qr("next");
    const input = Array.from({ length: 7 }, (_, i) => text(`m${i}`, i === 6 ? q : undefined));
    const out = fitMessages(input);
    expect(out).toHaveLength(5);
    expect(out[4].quickReply).toEqual(q);
    expect(input).toHaveLength(7);
    expect(input[4].quickReply).toBeUndefined();
  });
  it("keeps the kept message's own quick reply", () => {
    const own = qr("own");
    const input = [text("a"), text("b"), text("c"), text("d"), text("e", own), text("f", qr("other"))];
    expect(fitMessages(input)[4].quickReply).toEqual(own);
  });
  it("leaves short lists untouched", () => {
    const input = [text("a")];
    expect(fitMessages(input)).toEqual(input);
  });
  it("cuts carousel to 12 bubbles without mutating", () => {
    const bs = Array.from({ length: 14 }, (_, i) => bubble({ body: [txt(`b${i}`)] }));
    const msg: LineMessage = { type: "flex", altText: "x", contents: carousel(bs) };
    const out = fitMessages([msg])[0];
    expect(bubblesOf(out)).toHaveLength(12);
    expect(bubblesOf(msg)).toHaveLength(14);
    expect(bs).toHaveLength(14);
  });
  it("drops carousel bubbles from the end until under MAX_CAROUSEL_BYTES", () => {
    const bs = Array.from({ length: 8 }, (_, i) => bubble({ body: [txt(`${i}` + "ก".repeat(7500))] }));
    const msg: LineMessage = { type: "flex", altText: "x", contents: carousel(bs) };
    expect(jsonBytes(msg)).toBeGreaterThan(MAX_CAROUSEL_BYTES);
    const out = fitMessages([msg])[0];
    expect(jsonBytes(out)).toBeLessThanOrEqual(MAX_CAROUSEL_BYTES);
    const kept = bubblesOf(out) as { body: { contents: { text: string }[] } }[];
    expect(kept.length).toBeGreaterThan(0);
    expect(kept[0].body.contents[0].text.startsWith("0")).toBe(true);
    expect(bubblesOf(msg)).toHaveLength(8);
  });
  it("measures Thai by UTF-8 bytes: trims a carousel a character count would have passed", () => {
    const bs = Array.from({ length: 8 }, (_, i) => bubble({ body: [txt(`${i}` + "ก".repeat(2500))] }));
    const msg: LineMessage = { type: "flex", altText: "x", contents: carousel(bs) };
    expect(JSON.stringify(msg).length).toBeLessThan(MAX_CAROUSEL_BYTES);
    expect(jsonBytes(msg)).toBeGreaterThan(MAX_CAROUSEL_BYTES);
    const out = fitMessages([msg])[0];
    expect(bubblesOf(out).length).toBeLessThan(8);
    expect(jsonBytes(out)).toBeLessThanOrEqual(MAX_CAROUSEL_BYTES);
  });
  it("never drops below one bubble", () => {
    const msg: LineMessage = {
      type: "flex",
      altText: "x",
      contents: carousel([bubble({ body: [txt("ก".repeat(60000))] }), bubble({ body: [txt("y")] })]),
    };
    expect(bubblesOf(fitMessages([msg])[0])).toHaveLength(1);
  });
});
