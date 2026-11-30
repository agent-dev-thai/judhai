import { describe, expect, it } from "vitest";

import type { Office } from "@/lib/offices";
import { detectEmergency, emergencyDirectory, isOpenNow, placesBlock, placesNear, redact, wantsPlace } from "@/server/blocks";

describe("detectEmergency", () => {
  it("flags clear emergencies", () => {
    expect(detectEmergency("ช่วยด้วย พ่อหมดสติ", "th")).toMatchObject({ kind: "emergency" });
    expect(detectEmergency("I think he is having a heart attack", "en")).toMatchObject({ kind: "emergency" });
    expect(detectEmergency("เกิดอุบัติเหตุตอนนี้ที่หน้าซอย", "th")).toMatchObject({ kind: "emergency" });
  });
  it("routes mental health to 1323", () => {
    const block = detectEmergency("อยากฆ่าตัวตาย", "th");
    expect(block && block.kind === "emergency" && block.lines[0].number).toBe("1323");
  });
  it("ignores paperwork questions", () => {
    expect(detectEmergency("เหตุฉุกเฉินน้ำท่วมในซอย แจ้งยังไง", "th")).toBeNull();
    expect(detectEmergency("ขอเอกสารรับรองอุบัติเหตุ ทำอย่างไร", "th")).toBeNull();
    expect(detectEmergency("ทำบัตรประชาชนใหม่ต้องใช้อะไร", "th")).toBeNull();
  });
});

describe("redact", () => {
  it("masks a Thai ID with or without separators", () => {
    expect(redact("เลขบัตร 1-2345-67890-12-3 หาย").text).toBe("เลขบัตร X-XXXX-XXXXX-XX-X หาย");
    expect(redact("1234567890123").kind).toBe("id");
  });
  it("masks passwords and OTPs but not questions about them", () => {
    expect(redact("รหัสผ่านคือ abc12345").text).toBe("รหัสผ่านคือ XXXXXXXX");
    expect(redact("OTP 482913").text).toBe("OTP XXXXXX");
    expect(redact("ลืมรหัสผ่านทำยังไง")).toEqual({ text: "ลืมรหัสผ่านทำยังไง", kind: null });
  });
  it("keeps phone numbers and short numbers", () => {
    expect(redact("โทร 0812345678 หรือ 1555").kind).toBeNull();
    expect(redact("บัญชี 123-4-56789-0").kind).toBe("account");
  });
});

describe("wantsPlace", () => {
  it("needs a place question and no district", () => {
    expect(wantsPlace("สำนักงานเขตใกล้ฉันอยู่ที่ไหน", undefined)).toBe(true);
    expect(wantsPlace("สำนักงานเขตใกล้ฉันอยู่ที่ไหน", "บางรัก")).toBe(false);
    expect(wantsPlace("ค่าธรรมเนียมเท่าไร", undefined)).toBe(false);
  });
  it("skips questions the district has no part in, such as a visa", () => {
    expect(wantsPlace("จะไปฝรั่งเศสต้องขอวีซ่า ที่ไหน อย่างไร เตรียมอะไรบ้าง", undefined)).toBe(false);
    expect(wantsPlace("Where do I apply for a visa to Japan?", undefined)).toBe(false);
  });
});

describe("places on the map", () => {
  const week = [{ days: [1, 2, 3, 4, 5], open: 8 * 60 + 30, close: 16 * 60 + 30 }];
  const make = (slug: string, th: string, en: string, lat: number, lng: number, verified = true): Office => ({
    id: `o-${slug}`,
    districtSlug: slug,
    kind: "district-office",
    name_th: `สำนักงานเขต${th}`,
    name_en: `${en} District Office`,
    address_th: "-",
    phone: "02-000-0000",
    hours_th: "จันทร์–ศุกร์ 08:30–16:30",
    hours_en: "Mon–Fri 08:30–16:30",
    schedule: week,
    lat,
    lng,
    source_url: "https://example.bangkok.go.th",
    checked_at: "2026-11-01",
    verified,
  });
  const offices = [
    make("bang-na", "บางนา", "Bang Na", 13.668, 100.604),
    make("phra-khanong", "พระโขนง", "Phra Khanong", 13.7, 100.6),
    make("prawet", "ประเวศ", "Prawet", 13.71, 100.69, false),
    make("bang-khen", "บางเขน", "Bang Khen", 13.87, 100.6),
  ];
  // 2026-11-24 is a Tuesday; 03:00 UTC = 10:00 in Bangkok. 2026-11-29 is a Sunday.
  const tuesday = new Date("2026-11-24T03:00:00Z");
  const sunday = new Date("2026-11-29T03:00:00Z");

  it("lists the own office first, then the nearest others", () => {
    expect(placesNear("bang-na", 2, offices).map((o) => o.districtSlug)).toEqual(["bang-na", "phra-khanong", "prawet"]);
    expect(placesNear("nowhere", 2, offices)).toEqual([]);
  });
  it("computes open or closed in Bangkok time", () => {
    expect(isOpenNow(offices[0], tuesday)).toBe(true);
    expect(isOpenNow(offices[0], sunday)).toBe(false);
    // Tuesday 18:00 UTC is already Wednesday 01:00 in Bangkok: closed.
    expect(isOpenNow(offices[0], new Date("2026-11-24T18:00:00Z"))).toBe(false);
  });
  it("emits a map-list with no distance and flags unverified hours", () => {
    const block = placesBlock("ไปทำบัตรประชาชนที่ไหนใกล้ฉัน", "bang-na", "th", tuesday, offices);
    expect(block?.kind).toBe("map-list");
    if (block?.kind !== "map-list") return;
    expect(block.places).toHaveLength(3);
    expect(block.places[0]).toMatchObject({ name: "สำนักงานเขตบางนา", open: true, agency: "กรุงเทพมหานคร", lat: 13.668 });
    expect(block.places.every((p) => !("distanceKm" in p))).toBe(true);
    expect(block.places[2].hours).toContain("ยังไม่ยืนยันเวลาทำการ โทรสอบถามก่อน");
    expect(block.places[0].hours).not.toContain("ยังไม่ยืนยัน");
  });
  it("uses English names and a place-card for one named office", () => {
    const list = placesBlock("Which office is nearest?", "bang-na", "en", tuesday, offices);
    expect(list?.kind === "map-list" && list.places[0].name).toBe("Bang Na District Office");
    const card = placesBlock("สำนักงานเขตบางนาอยู่ที่ไหน", undefined, "th", sunday, offices);
    expect(card).toMatchObject({ kind: "place-card", place: { id: "o-bang-na", open: false } });
  });
  it("lists nearby offices for a shared location, even though it carries the district's name", () => {
    for (const [reply, locale] of [
      ["ใกล้ฉัน (เขตบางนา)", "th"],
      ["near me (Bang Na District)", "en"],
    ] as const) {
      const block = placesBlock(reply, "bang-na", locale, tuesday, offices);
      expect(block?.kind, reply).toBe("map-list");
      expect(block?.kind === "map-list" && block.places.map((p) => p.id)[0], reply).toBe("o-bang-na");
    }
  });
  it("emits nothing without a place question, without a district, or for another province", () => {
    expect(placesBlock("ทำบัตรประชาชนต้องใช้เอกสารอะไร", "bang-na", "th", tuesday, offices)).toBeNull();
    expect(placesBlock("ที่ไหนใกล้ฉัน", undefined, "th", tuesday, offices)).toBeNull();
    expect(placesBlock("ทำบัตรที่เชียงใหม่ไปที่ไหน", "bang-na", "th", tuesday, offices)).toBeNull();
  });
});

describe("emergencyDirectory", () => {
  const numbers = ["1669", "191", "1323", "1300"];
  it.each(["th", "en"] as const)("lists all four numbers in order (%s)", (locale) => {
    const block = emergencyDirectory(locale);
    expect(block.kind).toBe("emergency");
    if (block.kind !== "emergency") return;
    expect(block.lines.map((line) => line.number)).toEqual(numbers);
    // Descriptions are the ones detectEmergency shows, not retyped copies.
    const known = new Map(
      [
        "ช่วยด้วย พ่อหมดสติ",
        "เกิดอุบัติเหตุตอนนี้ที่หน้าซอย",
        "ช่วยด้วย อยากตาย",
        "I think he is having a heart attack",
      ].flatMap((m) => {
        const b = detectEmergency(m, locale);
        return b && b.kind === "emergency" ? b.lines.map((l) => [l.number, l.text] as const) : [];
      }),
    );
    for (const line of block.lines) {
      expect(line.text).toBeTruthy();
      if (known.has(line.number)) expect(line.text).toBe(known.get(line.number));
    }
    expect(block.reassure).toBeTruthy();
  });
});
