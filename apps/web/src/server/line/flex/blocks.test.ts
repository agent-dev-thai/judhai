import { describe, expect, it } from "vitest";
import { allFixtures } from "@/components/blocks/fixtures";
import type { BlockData } from "@/components/blocks/types";
import type { FlexComponent } from "../types";
import { blockBubbles, blockPlainText } from "./blocks";

const json = (x: unknown) => JSON.stringify(x);
const uris = (x: unknown) => [...json(x).matchAll(/"uri":"([^"]*)"/g)].map((m) => m[1]);
const labels = (x: unknown) => [...json(x).matchAll(/"label":"([^"]*)"/g)].map((m) => m[1]);
const texts = (x: unknown) => [...json(x).matchAll(/"text":"([^"]*)"/g)].map((m) => m[1]);
const fx = (kind: string) => allFixtures.find((f) => f.block.kind === kind)!.block;
const must = (b: BlockData): FlexComponent[] => {
  const out = blockBubbles(b);
  expect(out).not.toBeNull();
  return out!;
};

describe("every fixture", () => {
  for (const f of allFixtures) {
    it(`${f.code} ${f.title} (${f.block.kind})`, () => {
      const out = blockBubbles(f.block);
      if (out === null) {
        expect(blockPlainText(f.block).trim()).not.toBe("");
      } else {
        expect(out.length).toBeGreaterThan(0);
        for (const b of out) {
          expect(b.type).toBe("bubble");
          expect(json(b).length).toBeLessThan(45_000);
          if (b.header) expect(b.header).toMatchObject({ type: "box" });
          for (const u of uris(b)) expect(u).toMatch(/^(https?:\/\/|tel:)\S+$/);
          for (const l of labels(b)) expect(Array.from(l).length).toBeLessThanOrEqual(20);
        }
      }
    });
  }
});

describe("kinds without a card", () => {
  it("implements exactly the briefed kinds", () => {
    const mapped = allFixtures.filter((f) => blockBubbles(f.block) !== null).map((f) => f.block.kind);
    expect(new Set(mapped)).toEqual(
      new Set([
        "emergency", "hotline", "privacy-guard", "callout", "steps", "checklist", "text", "uncertain", "location-request",
        "map-list", "place-card", "table", "fees", "deadline", "status-tracker", "expandable", "clarify-pick",
      ]),
    );
  });
  it("mock weather falls back to plain text with จำลอง", () => {
    const b: BlockData = { kind: "weather", area: "เขตจตุจักร", when: "พรุ่งนี้", tempC: 32, summary: "ฝนฟ้าคะนอง", rainPct: 70, source: "กรมอุตุนิยมวิทยา", mock: true };
    expect(blockBubbles(b)).toBeNull();
    const t = blockPlainText(b);
    expect(t).toContain("จำลอง");
    expect(t).toContain("เขตจตุจักร");
    expect(t).toContain("32");
  });
  it("offline without text still has a Thai summary", () => {
    expect(blockPlainText({ kind: "offline" }).trim()).not.toBe("");
  });
});

describe("emergency", () => {
  it("has a tel uri per number with no spaces, and the reassure line", () => {
    const block: BlockData = {
      kind: "emergency",
      lines: [{ number: "1669", text: "เจ็บป่วย" }, { number: "02 245 1234", text: "ขอความช่วยเหลือ" }],
      reassure: "ใจเย็นๆ ค่ะ",
    };
    const [b] = must(block);
    expect(uris(b)).toEqual(["tel:1669", "tel:022451234"]);
    expect(json(b)).toContain("ใจเย็นๆ ค่ะ");
    expect(json(b)).toContain("#c8372d");
    expect(b.styles).toMatchObject({ body: { backgroundColor: "#fbe9e7" } });
  });
  it("fixture has all four numbers", () => {
    const j = json(must(fx("emergency")));
    for (const n of ["1669", "191", "1323", "1300"]) expect(j).toContain(`"tel:${n}"`);
  });
  it("empty lines returns null", () => {
    expect(blockBubbles({ kind: "emergency", lines: [] })).toBeNull();
  });
});

describe("emergency numbers", () => {
  const card = (number: string) => {
    const [b] = must({ kind: "emergency", lines: [{ number, text: "คำอธิบาย" }] });
    return b;
  };
  it("international number keeps a leading plus and shows the original text", () => {
    const b = card("+66 2 245 1234");
    expect(uris(b)).toEqual(["tel:+6622451234"]);
    expect(json(b)).toContain("+66 2 245 1234");
  });
  it("dash number", () => {
    const b = card("02-245-1234");
    expect(uris(b)).toEqual(["tel:022451234"]);
    expect(json(b)).toContain("02-245-1234");
  });
  it("extension is shown but never dialled", () => {
    const b = card("02 245 1234 ต่อ 5");
    expect(uris(b)).toEqual(["tel:022451234"]);
    expect(json(b)).toContain("ต่อ 5");
  });
  it("short number", () => {
    expect(uris(card("1669"))).toEqual(["tel:1669"]);
  });
  it("garbage has no button but the line is still shown", () => {
    const b = card("abc");
    expect(uris(b)).toEqual([]);
    expect(json(b)).toContain("abc");
    expect(json(b)).toContain("คำอธิบาย");
  });
  it("mid-string plus is dropped", () => {
    const b = card("123+456");
    expect(uris(b)).toEqual(["tel:123"]);
  });
  it("reassure is md and foreground", () => {
    const b = must({ kind: "emergency", lines: [{ number: "191", text: "x" }], reassure: "ใจเย็นๆ" })[0];
    const t = (b.body as { contents: { text?: string; size?: string; color?: string }[] }).contents.find((c) => c.text === "ใจเย็นๆ");
    expect(t).toMatchObject({ size: "md", color: "#0f1b2d" });
  });
});

describe("sources", () => {
  it("has no card; plain text lists title and url", () => {
    const b = fx("sources");
    expect(blockBubbles(b)).toBeNull();
    const t = blockPlainText(b);
    expect(t).toContain("การทำบัตรประชาชนกรณีบัตรหาย");
    expect(t).toContain("https://www.bora.dopa.go.th/");
  });
});

describe("hotline", () => {
  it("has a tel button", () => {
    expect(uris(must(fx("hotline")))).toEqual(["tel:1548"]);
  });
});

describe("place cards", () => {
  it("place-card shows name, hours, open tag, distance, tel and maps", () => {
    const [b] = must(fx("place-card"));
    const j = json(b);
    expect(j).toContain("สำนักงานเขตจตุจักร");
    expect(j).toContain("ปิด 15:30");
    expect(j).toContain("เปิดอยู่");
    expect(j).toContain("2.8 กม.");
    expect(uris(b)).toContain("tel:025412345" + "6");
    expect(uris(b)).toContain("https://www.google.com/maps/search/?api=1&query=13.8286,100.5604");
    expect(j).toContain("#e8f3ee");
    expect(b.styles).toBeDefined();
  });
  it("closed place gets the muted closed tag and no buttons without phone/coords", () => {
    const [b] = must({ kind: "place-card", place: { id: "x", name: "ที่ว่าการ", hours: "ปิดแล้ว", open: false } });
    expect(json(b)).toContain("ปิดอยู่");
    expect(json(b)).not.toContain("เปิดอยู่");
    expect(uris(b)).toEqual([]);
  });
  it("map-list is one bubble per place", () => {
    expect(must(fx("map-list"))).toHaveLength(2);
  });
});

describe("mock tag", () => {
  it("shows จำลอง on a mapped block with mock", () => {
    const b = { kind: "text", text: "สวัสดี", mock: true } as unknown as BlockData;
    expect(json(must(b))).toContain("จำลอง");
  });
  it("has none without mock", () => {
    expect(json(must(fx("text")))).not.toContain("จำลอง");
  });
});

describe("steps", () => {
  const steps = [{ title: "ขั้นแรก", detail: "รายละเอียด" }, { title: "ขั้นสอง" }, { title: "ขั้นสาม" }];
  it("numbered shows badges 1..3", () => {
    const t = texts(must({ kind: "steps", steps }));
    expect(t).toEqual(expect.arrayContaining(["1", "2", "3"]));
  });
  it("numbered: false has no numeric badges", () => {
    const t = texts(must({ kind: "steps", steps, numbered: false }));
    expect(t).toContain("ขั้นแรก");
    for (const n of ["1", "2", "3"]) expect(t).not.toContain(n);
  });
});

describe("other cards", () => {
  it("checklist, callout, table, fees, deadline, tracker, expandable, clarify, location, privacy carry their content", () => {
    expect(json(must(fx("checklist")))).toContain("เงิน 100 บาท");
    expect(json(must(allFixtures.find((f) => f.title.includes("เหลือง"))!.block))).toContain("#fbf1dc");
    expect(json(must(fx("table")))).toContain("700 บาท");
    const fees = json(must(fx("fees")));
    expect(fees).toContain("ต้องเตรียม (ยื่นตรงเวลา)");
    expect(fees).toContain("100 บาท");
    const dl = json(must(fx("deadline")));
    expect(dl).toContain("25 ม.ค. 2570");
    expect(dl).toContain("อีก 60 วัน");
    expect(json(must(fx("status-tracker")))).toContain("กำลังแก้ไข");
    expect(json(must(fx("expandable")))).toContain("ลดหย่อนอะไรได้บ้าง");
    const clarify = json(must(fx("clarify-pick")));
    expect(clarify).toContain("หมายถึงบัตรไหนคะ");
    expect(clarify).toContain("บัตรทอง");
    const loc = json(must(fx("location-request")));
    expect(loc).not.toContain('"type":"location"');
    expect(loc).toContain("ส่งตำแหน่ง");
    const pg = json(must(fx("privacy-guard")));
    expect(pg).toContain("เราปิดบังเลขบัตรประชาชนให้แล้ว");
    expect(pg).not.toContain("1-2345-67890");
  });
  it("uncertain keeps tel and drops non-http links", () => {
    const [b] = must(fx("uncertain"));
    expect(uris(b)).toEqual(["tel:021234567"]);
    const [c] = must({ kind: "uncertain", text: "x", actions: [{ label: "bad", href: "javascript:alert(1)" }] });
    expect(uris(c)).toEqual([]);
  });
  it("overdue deadline reads as overdue", () => {
    expect(json(must({ kind: "deadline", dateIso: "2026-01-01", label: "x", daysLeft: -3 }))).toContain("เกินกำหนดแล้ว 3 วัน");
  });
});

describe("hostile input", () => {
  const long = "ก".repeat(5000);
  const many = <T>(f: (i: number) => T) => Array.from({ length: 60 }, (_, i) => f(i));
  const cases: { name: string; block: BlockData; items?: number }[] = [
    { name: "steps", block: { kind: "steps", steps: many((i) => ({ title: long + i, detail: long })) }, items: 12 },
    { name: "checklist", block: { kind: "checklist", title: long, items: many(() => long) }, items: 12 },
    { name: "table", block: { kind: "table", headers: [long, long], rows: many(() => ({ label: long, value: long })) }, items: 12 },
    { name: "fees", block: { kind: "fees", rows: many(() => ({ label: long, value: long })), total: { label: long, value: long } }, items: 12 },
    { name: "status-tracker", block: { kind: "status-tracker", title: long, steps: many(() => ({ label: long, at: long, note: long, done: false })) }, items: 12 },
    { name: "expandable", block: { kind: "expandable", sections: many(() => ({ title: long, body: long })) }, items: 12 },
    { name: "clarify-pick", block: { kind: "clarify-pick", question: long, options: many(() => ({ label: long, hint: long })) }, items: 12 },
    { name: "emergency", block: { kind: "emergency", lines: many((i) => ({ number: String(1000 + i), text: long })), reassure: long }, items: 12 },
    { name: "hotline", block: { kind: "hotline", name: long, number: "1" + "2".repeat(5000), intro: long } },
    { name: "callout", block: { kind: "callout", tone: "info", text: long } },
    { name: "text", block: { kind: "text", text: long.repeat(40) } },
    { name: "deadline", block: { kind: "deadline", dateIso: long, label: long, daysLeft: 3, note: long } },
    { name: "uncertain", block: { kind: "uncertain", text: long, actions: many(() => ({ label: long, ask: long })) } },
    { name: "privacy-guard", block: { kind: "privacy-guard", original: long, text: long, notice: long } },
    { name: "location-request", block: { kind: "location-request", districtPlaceholder: long } },
    {
      name: "place-card",
      block: { kind: "place-card", canBook: true, place: { id: "p", name: long, hours: long, open: true, phone: "0" + "9".repeat(5000), distanceKm: 1.234, lat: 13.1, lng: 100.2 } },
    },
  ];
  for (const c of cases) {
    it(`${c.name}: bounded size${c.items ? " and 12 items" : ""}`, () => {
      const out = must(c.block);
      for (const b of out) {
        expect(json(b).length).toBeLessThan(45_000);
        for (const l of labels(b)) expect(Array.from(l).length).toBeLessThanOrEqual(20);
        for (const u of uris(b)) expect(u.length).toBeLessThanOrEqual(1000);
      }
      if (c.items) {
        expect(json(out)).toContain("และอีก 48 รายการ");
        // at most 12 rendered rows: a row never repeats the long value more than a few times
        const rows = (json(out).match(/"text":"[^"]*"/g) ?? []).filter((t) => t.includes("ก".repeat(20)));
        expect(rows.length).toBeLessThanOrEqual(12 * 3 + 6);
      }
    });
  }
  it("map-list caps at 12 bubbles and says how many more", () => {
    const places = many((i) => ({ id: String(i), name: long, hours: long, open: i % 2 === 0, lat: 13, lng: 100 }));
    const out = must({ kind: "map-list", places });
    expect(out).toHaveLength(12);
    expect(json(out[11])).toContain("และอีก 48 รายการ");
    for (const b of out) expect(json(b).length).toBeLessThan(45_000);
  });
  it("plain text of a hostile block stays bounded", () => {
    expect(blockPlainText({ kind: "weather", area: long, when: long, tempC: 1, summary: long, rainPct: 1, source: long }).length).toBeLessThanOrEqual(4000);
  });
});

describe("empty lists", () => {
  const empties: BlockData[] = [
    { kind: "steps", steps: [] },
    { kind: "checklist", items: [] },
    { kind: "table", rows: [] },
    { kind: "status-tracker", title: "x", steps: [] },
    { kind: "expandable", sections: [] },
    { kind: "map-list", places: [] },
    { kind: "clarify-pick", question: "", options: [] },
    { kind: "text", text: "   " },
  ];
  for (const b of empties) {
    it(`${b.kind} returns null (falls back to text) and never an empty array`, () => {
      expect(() => blockBubbles(b)).not.toThrow();
      expect(blockBubbles(b)).toBeNull();
      expect(blockPlainText(b).trim()).not.toBe("");
    });
  }
});
