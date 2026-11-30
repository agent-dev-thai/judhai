import { describe, expect, it } from "vitest";

import {
  SAMPLE_CASE_IDS,
  demoRoutes,
  detectIssues,
  draftDemoReport,
  findDemoId,
  findDistrictInText,
  getDemoCase,
  getDemoDistrict,
  getDemoReport,
  getDemoReportCases,
  isDemoDistrict,
  listDemoDistricts,
  needsIssueDetail,
  sampleReports,
  submitDemoReport,
} from "@/lib/demo-cases";
import type { Report } from "@/lib/chat-types";

// 2026-11-25 10:00 in Bangkok.
const NOW = Date.UTC(2026, 10, 25, 3, 0, 0);
const DAY = 86_400_000;
const LAMP = "เสาไฟหน้าปากซอยเอียง สายไฟห้อยต่ำ ทางเท้าข้างเสาก็ทรุด";

function submitted(text: string, district: string, locale: "th" | "en" = "th", keep?: (report: Report) => string[]): Report {
  const draft = draftDemoReport({ text, district, locale, now: NOW });
  const result = submitDemoReport(draft.report_id, keep?.(draft), locale, NOW);
  if (!("report" in result)) {
    throw new Error(`expected a report, got ${result.error}`);
  }
  return result.report;
}

describe("districts", () => {
  it("lists all 50 Bangkok districts in the requested language", () => {
    const th = listDemoDistricts("th");
    expect(th).toHaveLength(50);
    expect(new Set(th.map((item) => item.slug)).size).toBe(50);
    expect(th).toContainEqual({ slug: "bangna", name: "บางนา" });
    expect(listDemoDistricts("en")).toContainEqual({ slug: "bangna", name: "Bang Na" });
    expect(isDemoDistrict("bangna")).toBe(true);
    expect(isDemoDistrict("atlantis")).toBe(false);
  });

  it("finds a district named in Thai or English text", () => {
    expect(findDistrictInText("ไฟดับที่เขตบางนา")).toBe("bangna");
    expect(findDistrictInText("pothole in Bang Na near the BTS")).toBe("bangna");
    expect(findDistrictInText("ขยะที่บางกอกน้อย")).toBe("bangkoknoi");
    // The longer name wins over the one it contains.
    expect(findDistrictInText("ทางเท้าทรุดแถวทวีวัฒนา")).toBe("thawiwatthana");
    expect(findDistrictInText("เสาไฟเอียงหน้าบ้าน")).toBeNull();
  });

  it("describes a district office and rejects an unknown slug", () => {
    expect(getDemoDistrict("bangna", "th")).toMatchObject({
      slug: "bangna",
      name: "บางนา",
      office: { id: "bma-district-bangna", name: "สำนักงานเขตบางนา", tag: "bma" },
    });
    expect(getDemoDistrict("bangna", "en")?.office.name).toBe("Bang Na District Office");
    expect(getDemoDistrict("atlantis", "th")).toBeNull();
  });

  it("lists where each known issue goes in a district, the same way a draft routes it", () => {
    const routes = demoRoutes("bangna", "en");
    expect(routes.map((route) => route.issue_type)).not.toContain("unknown");
    expect(routes.find((route) => route.issue_type === "pole_leaning")?.agency.id).toBe("mea");
    expect(routes.find((route) => route.issue_type === "garbage")?.agency.name).toBe("Bang Na District Office");
    const draft = draftDemoReport({ text: LAMP, district: "bangna", locale: "en", now: NOW });
    for (const item of draft.cases) {
      expect(routes.find((route) => route.issue_type === item.issue_type)?.agency).toEqual(item.agency);
    }
    expect(demoRoutes("atlantis", "th")).toEqual([]);
  });
});

describe("issue detection", () => {
  it("splits the demo sentence into an electricity case and a footpath case", () => {
    expect(detectIssues(LAMP)).toEqual(["pole_leaning", "sidewalk_damaged"]);
    expect(
      detectIssues("A lamp post at the entrance to my soi is leaning, its wires hang low, and the footpath beside it has sunk"),
    ).toEqual(["pole_leaning", "sidewalk_damaged"]);
  });

  it("tells a street light that is out from a leaning pole", () => {
    expect(detectIssues("the street light is out")).toEqual(["streetlight_out"]);
    expect(detectIssues("ไฟถนนหน้าบ้านดับมา 3 วัน")).toEqual(["streetlight_out"]);
  });

  it("asks for detail only when the text names no problem at all", () => {
    expect(needsIssueDetail("แจ้งปัญหา")).toBe(true);
    expect(needsIssueDetail("I want to report a problem")).toBe(true);
    expect(needsIssueDetail(LAMP)).toBe(false);
    expect(needsIssueDetail("มีคนมาจอดรถขวางหน้าบ้านทุกวันเลย")).toBe(false);
  });
});

describe("draft", () => {
  it("is deterministic: the same text, district and day give the same draft", () => {
    const one = draftDemoReport({ text: LAMP, district: "bangna", locale: "th", now: NOW });
    const two = draftDemoReport({ text: LAMP, district: "bangna", locale: "th", now: NOW + 3_600_000 });
    expect(one).toEqual(two);
    expect(one.status).toBe("draft");
    expect(one.is_mock).toBe(true);
    expect(one.report_id).toMatch(/^R-[A-Z0-9]{8}$/);
    expect(one.district).toEqual({ slug: "bangna", name: "บางนา" });
    expect(one.cases.map((item) => item.agency.id)).toEqual(["mea", "bma-district-bangna"]);
    for (const item of one.cases) {
      expect(item.case_id).toMatch(/^C-[A-Z0-9]{8}$/);
      expect(item.eta_is_mock).toBe(true);
      expect(item.rule_verified).toBe(false);
      expect(item.channel).toMatch(/จำลอง/);
    }
    // The draft resolves from its id alone; its language follows the request.
    expect(getDemoReport(one.report_id, "th", NOW)).toEqual(one);
    expect(getDemoReport(one.report_id, "en", NOW)?.district.name).toBe("Bang Na");
  });

  it("routes text with no known issue to the district office as a default route", () => {
    const report = draftDemoReport({ text: "มีคนจอดรถขวางหน้าบ้านทุกวัน", district: "bangna", locale: "th", now: NOW });
    expect(report.cases).toHaveLength(1);
    expect(report.cases[0]).toMatchObject({ issue_type: "unknown", is_default_route: true, eta_days: null });
  });

  it("never stores the user's text in the report", () => {
    const report = draftDemoReport({ text: "ท่อแตกหน้าบ้านเลขที่ 99/1 คุณสมชาย", district: "bangna", locale: "th", now: NOW });
    expect(JSON.stringify(report)).not.toContain("สมชาย");
  });

  it("a draft case cannot be tracked: nothing was submitted", () => {
    const draft = draftDemoReport({ text: LAMP, district: "bangna", locale: "th", now: NOW });
    expect(getDemoCase(draft.cases[0].case_id, "th", NOW)).toBeNull();
    expect(getDemoReportCases(draft.report_id, "th", NOW)).toBeNull();
  });
});

describe("simulated submit", () => {
  it("submits only the kept cases, and the submitted report resolves from its id alone", () => {
    const report = submitted(LAMP, "bangna", "th", (draft) => [draft.cases[1].case_id]);
    expect(report.status).toBe("submitted");
    expect(report.is_mock).toBe(true);
    expect(report.cases.map((item) => item.issue_type)).toEqual(["sidewalk_damaged"]);
    expect(getDemoReport(report.report_id, "th", NOW)).toEqual(report);
  });

  it("keeps every case when no subset is given, and gives the submitted report its own id", () => {
    const draft = draftDemoReport({ text: LAMP, district: "bangna", locale: "en", now: NOW });
    const report = submitted(LAMP, "bangna", "en");
    expect(report.cases.map((item) => item.issue_type)).toEqual(draft.cases.map((item) => item.issue_type));
    expect(report.report_id).not.toBe(draft.report_id);
    expect(report.district.name).toBe("Bang Na");
  });

  it("rejects an unknown report, an empty subset, a foreign case and a second submit", () => {
    const draft = draftDemoReport({ text: LAMP, district: "bangna", locale: "th", now: NOW });
    const other = draftDemoReport({ text: "ขยะเต็มซอย", district: "chatuchak", locale: "th", now: NOW });
    expect(submitDemoReport("R-AAAAAAAA", undefined, "th", NOW)).toEqual({ error: "not_found" });
    expect(submitDemoReport(draft.report_id, [], "th", NOW)).toEqual({ error: "invalid_cases" });
    expect(submitDemoReport(draft.report_id, [other.cases[0].case_id], "th", NOW)).toEqual({ error: "invalid_cases" });
    const done = submitted(LAMP, "bangna");
    expect(submitDemoReport(done.report_id, undefined, "th", NOW)).toEqual({ error: "already_submitted" });
    expect(submitDemoReport("R-BANGNA26", undefined, "th", NOW)).toEqual({ error: "already_submitted" });
  });
});

describe("report and case relationship", () => {
  it("every case of a submitted report points back to it, and the report lists the same cases", () => {
    const report = submitted(LAMP, "bangna");
    const cases = getDemoReportCases(report.report_id, "th", NOW);
    expect(cases?.map((item) => item.case_id)).toEqual(report.cases.map((item) => item.case_id));
    for (const item of report.cases) {
      const status = getDemoCase(item.case_id, "th", NOW);
      expect(status?.report_id).toBe(report.report_id);
      expect(status?.issue_label).toBe(item.issue_label);
      expect(status?.agency).toEqual(item.agency);
      expect(status?.district).toEqual(report.district);
      expect(status?.is_mock).toBe(true);
    }
  });

  it("returns null for unknown, mistyped and malformed ids", () => {
    const report = submitted(LAMP, "bangna");
    const id = report.cases[0].case_id;
    const typo = `${id.slice(0, -1)}${id.endsWith("A") ? "B" : "A"}`;
    expect(getDemoCase(typo, "th", NOW)).toBeNull();
    expect(getDemoCase("C-AAAAAAAA", "th", NOW)).toBeNull();
    expect(getDemoCase(report.report_id, "th", NOW)).toBeNull();
    expect(getDemoReport(id, "th", NOW)).toBeNull();
    expect(getDemoReport("nonsense", "th", NOW)).toBeNull();
    expect(getDemoReport("R-ILOU0110", "th", NOW)).toBeNull();
    expect(getDemoReportCases("R-AAAAAAAA", "th", NOW)).toBeNull();
  });

  it("an id from a later day does not exist yet", () => {
    const later = draftDemoReport({ text: LAMP, district: "bangna", locale: "th", now: NOW + 2 * DAY });
    expect(getDemoReport(later.report_id, "th", NOW)).toBeNull();
  });
});

describe("case status over time", () => {
  it("a new case is received today, with the expected finish from the sample ETA", () => {
    const report = submitted("ขยะเต็มซอย", "chatuchak");
    const status = getDemoCase(report.cases[0].case_id, "th", NOW);
    expect(status).toMatchObject({ status: "received", is_overdue: false, expected_done: "2026-11-27" });
    expect(status?.timeline).toEqual([{ step: "received", date: "2026-11-25", agency_id: "bma-district-chatuchak" }]);
  });

  it("a case for another agency is forwarded, then in progress, then done", () => {
    const report = submitted("เสาไฟเอียง", "bangna", "en");
    const id = report.cases[0].case_id;
    expect(getDemoCase(id, "en", NOW + DAY)?.status).toBe("forwarded");
    expect(getDemoCase(id, "en", NOW + 2 * DAY)?.status).toBe("in_progress");
    const done = getDemoCase(id, "en", NOW + 30 * DAY);
    expect(done?.status).toBe("done");
    expect(done?.is_overdue).toBe(false);
    expect(done?.timeline.map((entry) => entry.step)).toEqual(["received", "forwarded", "in_progress", "done"]);
    expect(done?.plain).toContain("Metropolitan Electricity Authority");
  });

  it("the sample reports cover every step and exactly one overdue case, on any day", () => {
    for (const now of [NOW, NOW + 400 * DAY]) {
      const reports = sampleReports("th", now);
      expect(reports.length).toBeGreaterThanOrEqual(3);
      const cases = reports.flatMap((report) => getDemoReportCases(report.report_id, "th", now) ?? []);
      expect(cases.map((item) => item.case_id).sort()).toEqual([...SAMPLE_CASE_IDS].sort());
      expect(new Set(cases.map((item) => item.status))).toEqual(
        new Set(["received", "forwarded", "in_progress", "needs_info", "done"]),
      );
      expect(cases.filter((item) => item.is_overdue)).toHaveLength(1);
      expect(reports.every((report) => report.status === "submitted" && report.is_mock)).toBe(true);
    }
    expect(sampleReports("th", NOW)).toEqual(sampleReports("th", NOW));
  });

  it("a sample case that needs information says what is missing", () => {
    const needs = SAMPLE_CASE_IDS.map((id) => getDemoCase(id, "en", NOW)).find((item) => item?.status === "needs_info");
    expect(needs?.plain).toMatch(/photo/i);
    expect(needs?.plain).toMatch(/sample|simulated/i);
  });
});

describe("finding an id in a message", () => {
  it("reads report and case ids in any case", () => {
    expect(findDemoId("เรื่อง c-abcdefgh ถึงไหนแล้ว")).toEqual({ kind: "case", id: "C-ABCDEFGH" });
    expect(findDemoId("status of R-23456789 please")).toEqual({ kind: "report", id: "R-23456789" });
    expect(findDemoId("เรื่องที่แจ้งไว้ถึงไหนแล้ว")).toBeNull();
  });
});
