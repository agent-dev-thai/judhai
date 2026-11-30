import { describe, expect, it } from "vitest";

import { pm25Level } from "@/components/blocks/places/live";
import { activeBangkokWarning, bestWindow, liveTopic, pm25Band, type Day } from "@/server/live-blocks";
import { parseTmdWarnings, type WeatherHour } from "@/server/live-data";

describe("live triggers", () => {
  it.each<[string, { weather: boolean; air: boolean; pure: boolean; day?: Day }]>([
    ["วันนี้ฝุ่นเยอะไหม", { weather: false, air: true, pure: true, day: "today" }],
    ["พรุ่งนี้ฝนตกไหม จะไปเขตบางนา", { weather: true, air: false, pure: true, day: "tomorrow" }],
    ["PM 2.5 today?", { weather: false, air: true, pure: true }],
    ["บัตรประชาชนหาย ไปทำใหม่ที่ไหน", { weather: false, air: false, pure: false }],
    ["ฝนตก จะไปต่อใบขับขี่ได้ไหม", { weather: true, air: false, pure: false }],
    ["ไปท่าอากาศยานดอนเมืองยังไง", { weather: false, air: false, pure: false }],
    ["train to Bang Na", { weather: false, air: false, pure: false }],
  ])("%s", (question, expected) => {
    expect(liveTopic(question)).toMatchObject(expected);
  });
});

describe("PM2.5 bands", () => {
  it("cut where the C16 component colours", () => {
    const colour = { veryGood: "#7cc27c", good: "#7cc27c", moderate: "#f3c14b", sensitive: "#f08c3a", unhealthy: "#d64545" };
    for (const value of [0, 15, 15.1, 25, 25.1, 37.5, 37.6, 75, 75.1, 300]) {
      expect(pm25Level(value)).toEqual({ key: pm25Band(value), color: colour[pm25Band(value)] });
    }
    expect([15, 25, 37.5, 75, 76].map(pm25Band)).toEqual(["veryGood", "good", "moderate", "sensitive", "unhealthy"]);
  });
});

describe("best window", () => {
  const day = (pcts: Record<number, number>): WeatherHour[] =>
    Array.from({ length: 24 }, (_, hour) => ({
      time: `2026-11-30T${String(hour).padStart(2, "0")}:00`,
      tempC: 30,
      rainPct: pcts[hour] ?? 70,
      code: 95,
    }));

  it("is the driest two office hours, earliest on a tie", () => {
    expect(bestWindow(day({ 9: 10, 10: 10, 13: 10, 14: 10 }), 70)).toBe("09:00–11:00");
  });

  it("is left out when rain is unlikely or no window is clearly drier", () => {
    expect(bestWindow(day({}).map((hour) => ({ ...hour, rainPct: 20 })), 20)).toBeUndefined();
    expect(bestWindow(day({ 9: 65, 10: 65 }), 70)).toBeUndefined();
  });
});

describe("TMD warnings", () => {
  // The shape data.tmd.go.th returned on 2026-11-29: one warning, English fields as [Thai, English] pairs.
  const south = {
    IssueNo: "12",
    EffectStartDate: "2026-11-29 17:00:00",
    EffectEndDate: "2026-11-30 06:00:00",
    AnnounceDate: "2026-11-29 15:59:18",
    TitleThai: "ฝนตกหนักถึงหนักมากบริเวณภาคใต้  (มีผลกระทบจนถึงวันที่ 30 พฤศจิกายน 2569) ฉบับที่ 12 (336/2569)  ",
    HeadlineThai: "ในช่วงวันที่ 29-30 พฤศจิกายน 2569 ภาคใต้มีฝนตกหนักหลายพื้นที่",
    TitleEnglish: ["ฝนตกหนัก…", "Heavy to very heavy rains in the South No.12 (336/2026)"],
    HeadlineEnglish: ["ในช่วง…", "During 29-30 November 2026, scattered heavy rains are forecast in the South."],
  };
  const bangkok = { ...south, AnnounceDate: "2026-11-29 16:30:00", TitleThai: "พายุฤดูร้อนบริเวณประเทศไทยตอนบน ฉบับที่ 1", HeadlineThai: "กรุงเทพมหานครและปริมณฑลมีพายุฝนฟ้าคะนอง" };
  const now = new Date("2026-11-29T20:00:00+07:00");

  it("keeps only active warnings that cover Bangkok", () => {
    const [parsed] = parseTmdWarnings({ Warnings: {}, Warning: south });
    expect(parsed.titleEn).toBe("Heavy to very heavy rains in the South No.12 (336/2026)");
    expect(activeBangkokWarning([parsed], now)).toBeNull();
    const both = parseTmdWarnings({ Warning: [south, bangkok] });
    expect(activeBangkokWarning(both, now)?.titleTh).toContain("พายุฤดูร้อน");
    expect(activeBangkokWarning(both, new Date("2026-11-30T07:00:00+07:00"))).toBeNull();
  });
});
