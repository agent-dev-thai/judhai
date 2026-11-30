import { describe, expect, it } from "vitest";

import { RICH_MENU_ENTRIES, RICH_MENU_HEIGHT, RICH_MENU_NAME, RICH_MENU_WIDTH, richMenuPayload } from "./rich-menu";

describe("richMenuPayload", () => {
  const menu = richMenuPayload();

  it("is the 2500x843 menu, selected, with a chat bar text LINE accepts", () => {
    expect(menu.size).toEqual({ width: RICH_MENU_WIDTH, height: RICH_MENU_HEIGHT });
    expect(menu.size).toEqual({ width: 2500, height: 843 });
    expect(menu.selected).toBe(true);
    expect(menu.name).toBe(RICH_MENU_NAME);
    expect(menu.chatBarText.length).toBeGreaterThan(0);
    expect(menu.chatBarText.length).toBeLessThanOrEqual(14);
  });

  it("has four areas that cover the canvas exactly, left to right", () => {
    expect(menu.areas).toHaveLength(4);
    let x = 0;
    for (const area of menu.areas) {
      expect(area.bounds.x).toBe(x);
      expect(area.bounds.y).toBe(0);
      expect(area.bounds.height).toBe(RICH_MENU_HEIGHT);
      expect(area.bounds.width).toBeGreaterThan(0);
      x += area.bounds.width;
    }
    expect(x).toBe(RICH_MENU_WIDTH);
    expect(menu.areas.map((a) => a.bounds.width)).toEqual([625, 625, 625, 625]);
  });

  it("sends a non-empty message per area, matching the entries", () => {
    for (const area of menu.areas) {
      expect(area.action.type).toBe("message");
      expect(area.action.text.trim()).not.toBe("");
      expect(Array.from(area.action.text).length).toBeLessThanOrEqual(300);
      expect(Array.from(area.action.label ?? "").length).toBeLessThanOrEqual(20);
    }
    expect(menu.areas.map((a) => a.action.text)).toEqual(RICH_MENU_ENTRIES.map((e) => e.text));
    expect(RICH_MENU_ENTRIES.map((e) => e.label)).toEqual(["ถามบริการ", "แจ้งปัญหา", "ติดตามเรื่อง", "เบอร์ฉุกเฉิน"]);
  });
});
