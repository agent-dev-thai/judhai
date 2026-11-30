import { describe, expect, it } from "vitest";
import { actionButton, bubble, box, carousel, dot, separator, txt, uriButton } from "./kit";
import { AGENCY_DOT, COLOR } from "./tokens";

describe("txt", () => {
  it("wraps unspaced Thai text by default", () => {
    const t = txt("ก".repeat(300));
    expect(t.type).toBe("text");
    expect(t.wrap).toBe(true);
    expect(t.size).toBe("md");
  });
  it("honours overrides", () => {
    const t = txt("x", { size: "sm", weight: "bold", color: COLOR.muted, wrap: false, flex: 2 });
    expect(t).toMatchObject({ size: "sm", weight: "bold", color: COLOR.muted, wrap: false, flex: 2 });
  });
});

describe("box and friends", () => {
  it("builds a box with options", () => {
    const b = box("vertical", [txt("a")], { spacing: "sm", background: COLOR.accent, cornerRadius: "lg" });
    expect(b).toMatchObject({ type: "box", layout: "vertical", spacing: "sm", backgroundColor: COLOR.accent, cornerRadius: "lg" });
    expect((b.contents as unknown[]).length).toBe(1);
  });
  it("dot is a small coloured rounded box", () => {
    expect(dot(AGENCY_DOT.mea)).toMatchObject({ type: "box", backgroundColor: COLOR.warning });
  });
  it("separator", () => {
    expect(separator().type).toBe("separator");
  });
  it("buttons carry actions", () => {
    expect(uriButton("เปิด", "https://x.test", { primary: true })).toMatchObject({
      type: "button",
      style: "primary",
      action: { type: "uri", label: "เปิด", uri: "https://x.test" },
    });
    expect(actionButton({ type: "message", label: "ถาม", text: "ถาม" })).toMatchObject({
      type: "button",
      style: "secondary",
      action: { type: "message" },
    });
  });
});

describe("bubble and carousel", () => {
  it("tone sets the body background from the soft colour", () => {
    const b = bubble({ body: [txt("a")], tone: "danger" });
    expect(b.type).toBe("bubble");
    expect(b.styles).toMatchObject({ body: { backgroundColor: COLOR.destructiveSoft } });
  });
  it("default tone is white; header and footer are optional", () => {
    const b = bubble({ body: [txt("a")], footer: [separator()], header: txt("h"), size: "giga" });
    expect(b.size).toBe("giga");
    expect(b.styles).toMatchObject({ body: { backgroundColor: COLOR.white } });
    expect(b.footer).toBeDefined();
    expect(b.header).toBeDefined();
    expect(bubble({ body: [] }).footer).toBeUndefined();
  });
  it("carousel wraps bubbles", () => {
    expect(carousel([bubble({ body: [] })])).toMatchObject({ type: "carousel" });
  });
});
