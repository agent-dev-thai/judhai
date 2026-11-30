import { describe, expect, it } from "vitest";

import { bookingSlots, bookingStep, nextWorkingDay } from "@/server/booking";
import { OFFICES } from "@/lib/offices-data";
import { sampleQueue } from "@/lib/place-estimates";

const weekdays = [1, 2, 3, 4, 5];
const bangNa = OFFICES.find((office) => office.name_th === "สำนักงานเขตบางนา")!;
// Sunday 2026-11-29 15:00 and Friday 2026-11-27 10:00, Bangkok time.
const sunday = new Date("2026-11-29T08:00:00Z");
const friday = new Date("2026-11-27T03:00:00Z");

describe("booking slots", () => {
  it("offers two morning and two afternoon times inside the opening hours", () => {
    expect(bookingSlots([{ open: 510, close: 990 }])).toEqual(["09:30", "10:00", "13:30", "14:00"]);
    // 08:30–15:30 is the design's own example.
    expect(bookingSlots([{ open: 510, close: 930 }])).toEqual(["09:30", "10:00", "13:30", "14:00"]);
    // A Saturday with a lunch break: nothing within an hour of a window's opening or closing.
    expect(bookingSlots([{ open: 780, close: 960 }, { open: 480, close: 720 }])).toEqual(["09:00", "09:30", "14:00", "14:30"]);
    expect(bookingSlots([{ open: 480, close: 600 }])).toEqual(["09:00"]);
    expect(bookingSlots([])).toEqual([]);
  });

  it("books the next day the office opens, never today", () => {
    const office = { schedule: [{ days: weekdays, open: 510, close: 990 }] };
    expect(nextWorkingDay(office, sunday)).toMatchObject({ tomorrow: true, slots: ["09:30", "10:00", "13:30", "14:00"] });
    const fromFriday = nextWorkingDay(office, friday);
    expect(fromFriday?.tomorrow).toBe(false);
    expect(fromFriday?.date.toISOString().slice(0, 10)).toBe("2026-11-30");
  });
});

describe("booking steps", () => {
  const ask = "อยากจองคิวที่ สำนักงานเขตบางนา";
  const user = (content: string) => ({ role: "user" as const, content });
  const bot = (content: string) => ({ role: "assistant" as const, content });

  it("goes from the place card's ask to a time, then consent, then the result", () => {
    expect(bookingStep([], ask, sunday)).toMatchObject({ step: "pick", office: { id: bangNa.id } });
    expect(bookingStep([], "I'd like to book a queue slot at Bang Na District Office", sunday)?.step).toBe("pick");
    const picked = [user(ask), bot("เลือกเวลา")];
    expect(bookingStep(picked, "ยืนยันคิว 10:00", sunday)).toMatchObject({ step: "consent", slot: "10:00" });
    const consent = [...picked, user("ยืนยันคิว 10:00"), bot("ก่อนส่ง")];
    expect(bookingStep(consent, "ยินยอมและส่ง", sunday)).toMatchObject({ step: "done", agreed: true, slot: "10:00" });
    expect(bookingStep(consent, "ไม่ส่ง", sunday)).toMatchObject({ step: "done", agreed: false });
  });

  it("ignores the same words outside the flow, and a time the office does not offer", () => {
    expect(bookingStep([], "ยืนยันคิว 10:00", sunday)).toBeNull();
    expect(bookingStep([user(ask)], "ยืนยันคิว 07:00", sunday)).toBeNull();
    expect(bookingStep([user("บัตรหาย")], "ยินยอมและส่ง", sunday)).toBeNull();
    expect(bookingStep([], "อยากจองคิวที่โรงพยาบาล", sunday)).toBeNull();
  });
});

describe("sample queue", () => {
  it("is the same within the hour and stays in range", () => {
    const a = sampleQueue(bangNa.id, new Date("2026-11-30T03:05:00Z"));
    expect(sampleQueue(bangNa.id, new Date("2026-11-30T03:55:00Z"))).toEqual(a);
    expect(a.waiting).toBeGreaterThanOrEqual(3);
    expect(a.waiting).toBeLessThanOrEqual(18);
    expect(a.waitMin % 5).toBe(0);
  });
});
