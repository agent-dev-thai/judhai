import { describe, expect, it } from "vitest";

import { bestPassages, domainFor, htmlToText, officialHost, robotsAllows, searchScope } from "@/server/browse";

const row = (domain: string, status: string, source_type = "thai_gov") => ({
  domain,
  status,
  tier: "T1",
  source_type,
  agency_id: null,
  name_th: null,
  name_en: null,
  name_en_source: null,
});

describe("officialHost", () => {
  const rows = [row("hrm.mol.go.th", "flagged"), row("mea.or.th", "active", "thai_public"), row("x.or.th", "needs_review", "thai_public")];
  it.each([
    ["www.rd.go.th", true],
    ["hrm.mol.go.th", false],
    ["a.hrm.mol.go.th", false],
    ["www.mea.or.th", true],
    ["x.or.th", false],
    ["evil-go.th.example.com", false],
    ["notgo.th", false],
  ])("%s → %s", (host, expected) => {
    expect(officialHost(host, domainFor(host, rows))).toBe(expected);
  });
  it("searches go.th and active public bodies, and blocks flagged government domains", () => {
    expect(searchScope(rows)).toEqual({ allowed: ["go.th", "mea.or.th"], blocked: ["hrm.mol.go.th"] });
  });
});

describe("robotsAllows", () => {
  it("follows the longest matching rule of the * group", () => {
    const txt = "User-agent: *\nDisallow: /private/\nAllow: /private/open\n";
    expect(robotsAllows(txt, "/service")).toBe(true);
    expect(robotsAllows(txt, "/private/x")).toBe(false);
    expect(robotsAllows(txt, "/private/open/1")).toBe(true);
  });
  it("prefers a group naming our crawler", () => {
    expect(robotsAllows("User-agent: *\nAllow: /\n\nUser-agent: bkk-all-in-one-crawler\nDisallow: /\n", "/a")).toBe(false);
  });
  it("refuses a site that says ai-input=no", () => {
    expect(robotsAllows("User-agent: *\nContent-Signal: search=yes, ai-input=no\nAllow: /\n", "/a")).toBe(false);
  });
});

describe("htmlToText", () => {
  it("keeps the main text and drops scripts, menus and entities", () => {
    const html = `<html><head><title>ขอคืนภาษี &amp; ยื่นแบบ</title><script>var x=1</script></head><body><nav>หน้าแรก</nav>
      <main><h1>ขั้นตอน</h1><p>ยื่นแบบออนไลน์&nbsp;ที่ efiling</p><ul><li>บัตรประชาชน</li></ul></main><footer>ติดต่อเรา</footer></body></html>`;
    expect(htmlToText(html)).toEqual({ title: "ขอคืนภาษี & ยื่นแบบ", text: "ขั้นตอน\nยื่นแบบออนไลน์ ที่ efiling\n- บัตรประชาชน" });
  });
});

describe("bestPassages", () => {
  it("prefers prose that shares the question's words over a menu", () => {
    const menu = Array.from({ length: 80 }, (_, i) => `เมนู ${i} ใบอนุญาต`).join("\n");
    const prose = "การขอใบอนุญาตขับขี่ต้องใช้บัตรประชาชนและใบรับรองแพทย์ที่ออกไม่เกินหนึ่งเดือน ยื่นได้ที่สำนักงานขนส่งทุกแห่ง";
    expect(bestPassages(`${menu}\n${prose}`, "ใบอนุญาตขับขี่ใช้เอกสารอะไร", 1)[0]).toContain(prose);
  });
});
