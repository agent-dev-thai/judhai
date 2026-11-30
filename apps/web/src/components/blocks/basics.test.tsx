import { fireEvent, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";

import { renderWithIntl } from "@/test/render";

import { renderBasics } from "./basics";
import { basicsFixtures } from "./fixtures-basics";
import type { BlockData } from "./types";

const show = (b: BlockData) => renderWithIntl(<>{renderBasics(b)}</>);

describe("basics blocks", () => {
  it("renders every fixture and returns null for other kinds", () => {
    for (const f of basicsFixtures) {
      const { container, unmount } = show(f.block);
      expect(container.innerHTML.length, f.code).toBeGreaterThan(0);
      unmount();
    }
    expect(renderBasics({ kind: "offline" })).toBeNull();
  });

  it("renders steps as an ordered list", () => {
    show({ kind: "steps", steps: [{ title: "ก" }, { title: "ข" }] });
    expect(screen.getAllByRole("listitem")).toHaveLength(2);
  });

  it("ticks checklist items", () => {
    show({ kind: "checklist", items: ["a", "b"] });
    const box = screen.getAllByRole("checkbox")[0] as HTMLInputElement;
    fireEvent.click(box);
    expect(box.checked).toBe(true);
    expect(screen.getByText("เตรียมแล้ว 1 จาก 2")).toBeTruthy();
  });

  it("links sources to the original", () => {
    show({ kind: "sources", sources: [{ title: "T", url: "https://x.test/a", agency: "กรม" }] });
    // One line first; the links open under it.
    expect(screen.queryByRole("link")).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: /1 แหล่งข้อมูล/ }));
    expect(screen.getByRole("link").getAttribute("href")).toBe("https://x.test/a");
  });

  it("labels each source with who runs it", () => {
    show({
      kind: "sources",
      numbered: true,
      sources: [
        { id: "1", title: "วีซ่าเชงเกน", url: "https://bangkok.diplo.de/a", agency: "สถานทูตเยอรมนี", sourceType: "foreign_gov" },
        { id: "2", title: "ขอใช้ไฟฟ้า", url: "https://www.mea.or.th/b", agency: "การไฟฟ้านครหลวง", sourceType: "thai_public" },
        { id: "3", title: "ใบขับขี่", url: "https://www.dlt.go.th/c", agency: "กรมการขนส่งทางบก", sourceType: "thai_gov" },
        { id: "4", title: "หน้าเก่า", url: "https://old.go.th/d", agency: "หน่วยงานเดิม" },
      ],
    });
    fireEvent.click(screen.getByRole("button", { name: /4 แหล่งข้อมูล/ }));
    const links = screen.getAllByRole("link");
    expect(links[0].textContent).toContain("รัฐบาลต่างประเทศ");
    expect(links[1].textContent).toContain("หน่วยงานรัฐ / รัฐวิสาหกิจ");
    expect(links[2].textContent).toContain("รัฐบาลไทย");
    expect(links[3].textContent).not.toMatch(/รัฐบาล|หน่วยงานรัฐ|เอกชน/); // no type known: no label
    expect(links[0].getAttribute("aria-label")).toContain("รัฐบาลต่างประเทศ");
  });

  it("marks the highlighted table row", () => {
    const { container } = show({ kind: "table", rows: [{ label: "a", value: "1" }, { label: "b", value: "2" }], highlight: 1 });
    expect(container.querySelector("tr[aria-current]")?.textContent).toContain("b");
  });

  it("shows the Buddhist-year date and an add-to-calendar button", () => {
    show({ kind: "deadline", dateIso: "2027-01-25", label: "ยื่น", daysLeft: 60 });
    expect(screen.getByText(/2570/)).toBeTruthy();
    expect(screen.getByRole("button", { name: "เพิ่มลงปฏิทิน" })).toBeTruthy();
  });

  it("toggles like and does not crash on actions", () => {
    show({ kind: "actions" });
    const like = screen.getByRole("button", { name: "มีประโยชน์" });
    fireEvent.click(like);
    expect(like.getAttribute("aria-pressed")).toBe("true");
    fireEvent.click(screen.getByRole("button", { name: "อ่านให้ฟัง" }));
  });

  it("opens an expandable section", () => {
    show({ kind: "expandable", sections: [{ title: "แรก", body: "ก" }, { title: "หัวข้อ", body: "เนื้อหา" }] });
    const trigger = screen.getByRole("button", { name: "หัวข้อ" });
    expect(trigger.getAttribute("aria-expanded")).toBe("false");
    fireEvent.click(trigger);
    expect(trigger.getAttribute("aria-expanded")).toBe("true");
  });
});
