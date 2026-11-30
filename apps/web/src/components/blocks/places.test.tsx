import { fireEvent, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { renderWithIntl } from "@/test/render";

import { BlockActionsProvider } from "./context";
import { placesFixtures } from "./fixtures-places";
import { renderPlaces } from "./places";
import { pm25Level } from "./places/live";
import { pinPositions } from "./places/map-list";
import type { BlockData } from "./types";

const fx = (kind: BlockData["kind"]) => placesFixtures.find((f) => f.block.kind === kind)!.block;

afterEach(() => vi.unstubAllGlobals());

describe("renderPlaces", () => {
  it("returns null for kinds it does not own", () => {
    expect(renderPlaces({ kind: "text", text: "x" })).toBeNull();
  });

  it.each(placesFixtures)("renders $code in both locales", ({ block }) => {
    for (const locale of ["th", "en"] as const) {
      const { container, unmount } = renderWithIntl(<>{renderPlaces(block)}</>, locale);
      expect(container.textContent?.length).toBeGreaterThan(0);
      unmount();
    }
  });
});

describe("C07 location request", () => {
  it("shares a position once from the browser", () => {
    const shareLocation = vi.fn();
    vi.stubGlobal("navigator", {
      geolocation: { getCurrentPosition: (ok: PositionCallback) => ok({ coords: { latitude: 13.8, longitude: 100.5 } } as GeolocationPosition) },
    });
    renderWithIntl(
      <BlockActionsProvider value={{ interactive: true, shareLocation }}>{renderPlaces(fx("location-request"))}</BlockActionsProvider>,
    );
    expect(screen.getByText("ใช้ครั้งเดียว ไม่บันทึก")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "ใช้ตำแหน่งตอนนี้" }));
    expect(shareLocation).toHaveBeenCalledWith({ lat: 13.8, lng: 100.5 });
  });

  it("falls back to a typed district when permission is denied", () => {
    const shareLocation = vi.fn();
    vi.stubGlobal("navigator", {
      geolocation: { getCurrentPosition: (_: PositionCallback, bad: PositionErrorCallback) => bad({ code: 1 } as GeolocationPositionError) },
    });
    renderWithIntl(
      <BlockActionsProvider value={{ interactive: true, shareLocation }}>{renderPlaces(fx("location-request"))}</BlockActionsProvider>,
    );
    fireEvent.click(screen.getByRole("button", { name: "ใช้ตำแหน่งตอนนี้" }));
    expect(screen.getByRole("status").textContent).toContain("พิมพ์ชื่อเขตแทน");
    fireEvent.change(screen.getByLabelText("ชื่อเขตหรือย่านที่คุณอยู่"), { target: { value: "จตุจักร" } });
    fireEvent.click(screen.getByRole("button", { name: "ส่ง" }));
    expect(shareLocation).toHaveBeenCalledWith({ district: "จตุจักร" });
  });

  it("is read-only when not interactive", () => {
    renderWithIntl(<>{renderPlaces(fx("location-request"))}</>);
    expect((screen.getByRole("button", { name: "ใช้ตำแหน่งตอนนี้" }) as HTMLButtonElement).disabled).toBe(true);
  });
});

describe("C08 map list", () => {
  it("selects a place from a row and shows navigate and call links", () => {
    renderWithIntl(<>{renderPlaces(fx("map-list"))}</>);
    fireEvent.click(screen.getByRole("button", { name: /2 · สำนักงานเขตจตุจักร/ }));
    const nav = screen.getByRole("link", { name: /12 นาที/ });
    expect(nav.getAttribute("href")).toBe("https://www.google.com/maps/dir/?api=1&destination=" + "13.8286,100.5622");
    expect(screen.getByRole("link", { name: /โทร/ }).getAttribute("href")).toBe("tel:025412345" + "6");
  });

  it("selects from a pin", () => {
    renderWithIntl(<>{renderPlaces(fx("map-list"))}</>);
    fireEvent.click(screen.getByRole("button", { name: /จุดที่ 1/ }));
    expect(screen.getByRole("link", { name: /นำทาง/ })).toBeTruthy();
  });

  it("spreads pins evenly without coordinates and normalises with them", () => {
    const bare = pinPositions([{ id: "a", name: "a", hours: "", open: true }, { id: "b", name: "b", hours: "", open: true }]);
    expect(bare[0].x).toBeLessThan(bare[1].x);
    const geo = pinPositions([
      { id: "a", name: "a", hours: "", open: true, lat: 1, lng: 1 },
      { id: "b", name: "b", hours: "", open: true, lat: 2, lng: 2 },
    ]);
    expect(geo[1].y).toBeLessThan(geo[0].y);
  });

  it("handles an empty list", () => {
    renderWithIntl(<>{renderPlaces({ kind: "map-list", places: [] })}</>);
    expect(screen.getByText("ยังไม่พบสถานที่ที่ตรงกัน")).toBeTruthy();
  });
});

describe("C09 place card", () => {
  it("falls back to the place name when there are no coordinates and books through ask", () => {
    const ask = vi.fn();
    renderWithIntl(
      <BlockActionsProvider value={{ interactive: true, ask }}>
        {renderPlaces({ kind: "place-card", canBook: true, place: { id: "x", name: "เขต บางรัก", hours: "ถึง 16:00", open: false } })}
      </BlockActionsProvider>,
    );
    expect(screen.getByRole("link", { name: /นำทาง/ }).getAttribute("href")).toContain("destination=" + encodeURIComponent("เขต บางรัก"));
    expect(screen.getByText("ปิดอยู่")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "จองคิว" }));
    expect(ask).toHaveBeenCalledOnce();
  });
});

describe("C16 PM2.5 levels", () => {
  it.each([
    [10, "veryGood"],
    [20, "good"],
    [30, "moderate"],
    [52, "sensitive"],
    [90, "unhealthy"],
  ])("%s is %s", (v, key) => expect(pm25Level(v).key).toBe(key));

  it("always shows the level word as text", () => {
    renderWithIntl(<>{renderPlaces(fx("air-quality"))}</>);
    expect(screen.getAllByText("เริ่มมีผลต่อสุขภาพ").length).toBeGreaterThan(0);
  });
});

describe("live and tracker blocks", () => {
  it("marks sample data", () => {
    renderWithIntl(<>{renderPlaces(fx("live-queue"))}</>);
    expect(screen.getByText("ตัวเลขในตัวอย่างเป็นข้อมูลจำลอง")).toBeTruthy();
  });

  it("C18 is an ordered list with the current step marked", () => {
    const { container } = renderWithIntl(<>{renderPlaces(fx("status-tracker"))}</>);
    expect(container.querySelectorAll("ol > li")).toHaveLength(4);
    expect(container.querySelector('[aria-current="step"]')?.textContent).toContain("กำลังแก้ไข");
  });

  it("C35 lists legs and both totals", () => {
    renderWithIntl(<>{renderPlaces(fx("transit"))}</>);
    expect(screen.getAllByRole("listitem")).toHaveLength(3);
    expect(screen.getByText("รถเมล์ 30 นาที")).toBeTruthy();
  });
});
