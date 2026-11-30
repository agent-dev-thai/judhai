import { describe, expect, it } from "vitest";
import type { CaseStatus, ClarifyData, Report, ReportCase } from "@/lib/chat-types";
import { SAMPLE_CASE_IDS, draftDemoReport, findDistrictInText, getDemoCase, listDemoDistricts } from "@/lib/demo-cases";
import th from "@/messages/th.json";
import type { FlexComponent } from "../types";
import { caseStatusBubbles, clarifyQuickReply, reportBubbles } from "./flow";

const json = (x: unknown) => JSON.stringify(x);
type Postback = { data: string; label: string; displayText?: string };
const postbacks = (x: unknown): Postback[] => {
  const found: Postback[] = [];
  const walk = (v: unknown) => {
    if (Array.isArray(v)) v.forEach(walk);
    else if (v && typeof v === "object") {
      const o = v as Record<string, unknown>;
      if (o.type === "postback") found.push(o as unknown as Postback);
      Object.values(o).forEach(walk);
    }
  };
  walk(x);
  return found;
};
const boxes = (x: unknown): FlexComponent[] => {
  const found: FlexComponent[] = [];
  const walk = (v: unknown) => {
    if (Array.isArray(v)) v.forEach(walk);
    else if (v && typeof v === "object") {
      const o = v as FlexComponent;
      if (o.type === "box") found.push(o);
      Object.values(o).forEach(walk);
    }
  };
  walk(x);
  return found;
};
const draft = () => draftDemoReport({ text: "ไฟดับ", district: "bangna", locale: "th" });
const aCase = (over: Partial<ReportCase> = {}): ReportCase => ({
  case_id: "C-1", issue_type: "x", issue_label: "ไฟดับ", agency: { id: "mea", name: "การไฟฟ้านครหลวง", tag: "mea" },
  reason: "เหตุผล", rule_verified: true, rule_source_url: null, is_default_route: false, note: null, eta_days: 2, eta_is_mock: true, channel: "โทร", ...over,
});
const report = (cases: ReportCase[], status: Report["status"] = "draft"): Report => ({
  report_id: "R-1", status, district: { slug: "bangna", name: "บางนา" }, created_at: "2026-11-27T00:00:00Z", is_mock: true, cases,
});
const step = (i: number) => ({ step: (["received", "forwarded", "in_progress", "needs_info", "done"] as const)[i % 5], date: "2026-11-27", agency_id: "a" });

describe("reportBubbles", () => {
  it("a draft report has exactly one submit postback and a submitted copy has none", () => {
    const r = draft();
    const out = reportBubbles(r);
    expect(postbacks(out)).toEqual([
      { type: "postback", label: "ส่งเรื่อง (จำลอง)", data: `submit:${r.report_id}`, displayText: "ส่งเรื่อง (จำลอง)" },
    ]);
    expect(postbacks(out[out.length - 1])).toHaveLength(1);
    const sent = reportBubbles({ ...r, status: "submitted" });
    expect(postbacks(sent)).toHaveLength(0);
    expect(json(sent)).toContain(r.report_id);
    expect(json(sent)).toContain("จำลอง");
    for (const c of r.cases) expect(json(sent)).toContain(c.case_id);
  });

  it("puts ตัวอย่าง in the same row as every mock ETA, and not on a real ETA", () => {
    const out = reportBubbles(report([aCase({ eta_days: 3, eta_is_mock: true }), aCase({ case_id: "C-2", eta_days: 5, eta_is_mock: false })]));
    const etaRows = boxes(out).filter((b) => b.layout === "horizontal" && json(b.contents).includes("ใช้เวลาประมาณ"));
    expect(etaRows).toHaveLength(2);
    expect(json(etaRows[0])).toContain("ใช้เวลาประมาณ 3 วัน");
    expect(json(etaRows[0])).toContain("ตัวอย่าง");
    expect(json(etaRows[1])).toContain("ใช้เวลาประมาณ 5 วัน");
    expect(json(etaRows[1])).not.toContain("ตัวอย่าง");
  });

  it("shows issue, agency dot, reason, note and the mock tag", () => {
    const [b] = reportBubbles(report([aCase({ note: "หมายเหตุ", is_default_route: true, rule_verified: false })]));
    const s = json(b);
    for (const x of ["ไฟดับ", "การไฟฟ้านครหลวง", "#946000", "เหตุผล", "หมายเหตุ", th.report.defaultRoute, th.report.unverifiedRule, "จำลอง"]) expect(s).toContain(x);
  });

  it("zero cases gives one bubble saying there is nothing to show, with no submit button", () => {
    const out = reportBubbles(report([]));
    expect(out).toHaveLength(1);
    expect(json(out)).toContain("ไม่มีเรื่องที่จะแสดง");
    expect(postbacks(out)).toHaveLength(0);
  });

  it("survives hostile reports: 13 cases and 5000-char fields", () => {
    const cases = Array.from({ length: 13 }, (_, i) => aCase({ case_id: `C-${i}`, reason: "ก".repeat(5000), note: "ข".repeat(5000), issue_label: "ง".repeat(5000) }));
    const out = reportBubbles(report(cases));
    expect(out.length).toBeLessThanOrEqual(12);
    for (const b of out) expect(json(b).length).toBeLessThan(45_000);
    expect(postbacks(out[out.length - 1])).toHaveLength(1);
    expect(json(out)).toContain("และอีก 2 รายการ");
    expect(json(out)).not.toContain('"type":"location"');
  });

  it("keeps every button label within 20 characters, including rule-source and submit", () => {
    const r = report([aCase({ rule_source_url: "https://a.go.th/x" }), aCase({ case_id: "C-2", rule_source_url: "https://b.go.th/y" })]);
    const labels: string[] = [];
    const walk = (v: unknown) => {
      if (Array.isArray(v)) v.forEach(walk);
      else if (v && typeof v === "object") {
        const o = v as Record<string, unknown>;
        if (o.type === "button") labels.push((o.action as { label: string }).label);
        Object.values(o).forEach(walk);
      }
    };
    walk(reportBubbles(r));
    expect(labels).toContain("ส่งเรื่อง (จำลอง)");
    expect(labels).toContain(th.report.ruleSource);
    expect(labels.length).toBeGreaterThanOrEqual(3);
    for (const l of labels) expect(Array.from(l).length).toBeLessThanOrEqual(20);
  });

  it("only offers http(s) rule sources", () => {
    const ok = json(reportBubbles(report([aCase({ rule_source_url: "https://a.go.th/x" })])));
    expect(ok).toContain('"uri":"https://a.go.th/x"');
    const bad = json(reportBubbles(report([aCase({ rule_source_url: "javascript:alert(1)" })])));
    expect(bad).not.toContain("javascript:");
  });
});

describe("caseStatusBubbles", () => {
  it("contains every timeline step label of a sample case", () => {
    const c = getDemoCase(SAMPLE_CASE_IDS[0], "th")!;
    const s = json(caseStatusBubbles([c]));
    for (const e of c.timeline) expect(s).toContain(th.caseStatus.status[e.step]);
    expect(s).toContain(c.plain);
    expect(s).toContain(c.case_id);
  });

  const base = (over: Partial<CaseStatus> = {}): CaseStatus => ({
    case_id: "C-1", report_id: "R-1", issue_label: "ไฟดับ", status: "in_progress", is_overdue: true,
    agency: { id: "mea", name: "การไฟฟ้านครหลวง", tag: "mea" }, district: { slug: "bangna", name: "บางนา" },
    expected_done: "2026-12-01", timeline: [step(0), step(2)], plain: "กำลังดำเนินการ", is_mock: true, ...over,
  });

  it("shows overdue, mock tag and the Thai expected date", () => {
    const s = json(caseStatusBubbles([base()]));
    expect(s).toContain(th.caseStatus.overdue);
    expect(s).toContain("จำลอง");
    expect(s).toContain("1 ธ.ค. 2569");
    const quiet = json(caseStatusBubbles([base({ is_overdue: false, is_mock: false, expected_done: null })]));
    expect(quiet).not.toContain(th.caseStatus.overdue);
    expect(quiet).not.toContain("จำลอง");
    expect(quiet).not.toContain("คาดว่าจะเสร็จ");
  });

  it("never puts more than two pills in one row (needs_info + overdue + mock)", () => {
    const [b] = caseStatusBubbles([base({ status: "needs_info", is_overdue: true, is_mock: true })]);
    const s = json(b);
    for (const x of [th.caseStatus.status.needs_info, th.caseStatus.overdue, "จำลอง"]) expect(s).toContain(x);
    const isPill = (c: unknown) => !!c && typeof c === "object" && (c as FlexComponent).cornerRadius === "md" && (c as FlexComponent).flex === 0;
    const rows = boxes(b).filter((x) => x.layout === "horizontal");
    for (const r of rows) expect((r.contents as unknown[]).filter(isPill).length).toBeLessThanOrEqual(2);
    expect(rows.some((r) => (r.contents as unknown[]).filter(isPill).length === 2)).toBe(true);
    // The status pill is alone on its row.
    const statusRow = rows.find((r) => json(r.contents).includes(th.caseStatus.status.needs_info) && (r.contents as unknown[]).some(isPill))!;
    expect((statusRow.contents as unknown[]).filter(isPill)).toHaveLength(1);
  });

  it("survives hostile input: 13 cases, 60 steps, 5000-char text", () => {
    const cases = Array.from({ length: 13 }, (_, i) => base({ case_id: `C-${i}`, plain: "ก".repeat(5000), timeline: Array.from({ length: 60 }, (_, j) => step(j)) }));
    const out = caseStatusBubbles(cases);
    expect(out.length).toBeLessThanOrEqual(12);
    for (const b of out) expect(json(b).length).toBeLessThan(45_000);
    expect(json(out)).toContain("และอีก 48 รายการ");
    expect(json(out)).toContain("และอีก 1 รายการ");
  });

  it("empty list gives one bubble", () => {
    expect(caseStatusBubbles([])).toHaveLength(1);
  });
});

describe("clarifyQuickReply", () => {
  it("district: a location action then the first 12 districts", () => {
    const qr = clarifyQuickReply({ kind: "district", question: null })!;
    expect(qr.items).toHaveLength(13);
    expect(qr.items[0].action).toEqual({ type: "location", label: "ส่งตำแหน่ง" });
    const first12 = listDemoDistricts("th").slice(0, 12);
    qr.items.slice(1).forEach((item, i) => {
      expect(item.action.type).toBe("message");
      const a = item.action as { label: string; text: string };
      expect(a.label).toBe(first12[i].name);
      expect(findDistrictInText(a.text)).toBe(first12[i].slug);
    });
  });

  it("3 string options give 3 message actions", () => {
    const qr = clarifyQuickReply({ kind: "issue", question: "?", options: ["ก", "ข", "ค"] })!;
    expect(qr.items.map((i) => i.action)).toEqual([
      { type: "message", label: "ก", text: "ก" },
      { type: "message", label: "ข", text: "ข" },
      { type: "message", label: "ค", text: "ค" },
    ]);
  });

  it("keeps the value whole and clamps the label; drops blanks", () => {
    const value = "ฉ".repeat(100);
    const data: ClarifyData = { kind: "case", question: null, options: [{ value, label: "ย".repeat(50) }, "  ", { value: " ", label: "x" }, "ok"] };
    const items = clarifyQuickReply(data)!.items.map((i) => i.action as { label: string; text: string });
    expect(items).toHaveLength(2);
    expect(Array.from(items[0].label)).toHaveLength(20);
    expect(items[0].text).toBe(value);
    expect(items[1].text).toBe("ok");
  });

  it("caps at 13 and 300-char texts; undefined when nothing usable", () => {
    const many = Array.from({ length: 30 }, (_, i) => `o${i}`);
    expect(clarifyQuickReply({ kind: "issue", question: null, options: many })!.items).toHaveLength(13);
    const long = clarifyQuickReply({ kind: "issue", question: null, options: ["a".repeat(400)] })!.items[0].action as { text: string };
    expect(Array.from(long.text).length).toBeLessThanOrEqual(300);
    expect(clarifyQuickReply({ kind: "issue", question: null })).toBeUndefined();
    expect(clarifyQuickReply({ kind: "issue", question: null, options: [] })).toBeUndefined();
    expect(clarifyQuickReply({ kind: "issue", question: null, options: ["", "  "] })).toBeUndefined();
  });
});
