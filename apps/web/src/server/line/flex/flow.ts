import type { Agency, CaseStatus, ClarifyData, Report, ReportCase } from "@/lib/chat-types";
import { listDemoDistricts } from "@/lib/demo-cases";
import th from "@/messages/th.json";
import type { FlexComponent, LineAction, QuickReply } from "../types";
import { actionButton, box, bubble, dot, separator, txt, uriButton } from "./kit";
import { clamp } from "./limits";
import { thaiDate } from "./markdown";
import { MAX_ITEMS, MAX_TITLE, capped, nonEmpty, note, pill, pillRows, row, safeUri, title } from "./shared";
import { AGENCY_DOT, COLOR } from "./tokens";

const MAX_QUICK = 13;
const MAX_BODY = 600;
const MAX_ID = 60;
const MAX_LABEL = 20;
const MAX_ACTION_TEXT = 300;
const MOCK_TAG = "จำลอง";
const SAMPLE_TAG = "ตัวอย่าง";
const NOTHING = "ไม่มีเรื่องที่จะแสดง";
const LOCATION_LABEL = "ส่งตำแหน่ง";

// ── helpers ─────────────────────────────────────────────────────────────────

const mockPill = () => pill(MOCK_TAG, COLOR.muted, COLOR.secondary);

function agencyRow(agency: Agency): FlexComponent {
  const color = AGENCY_DOT[agency.tag ?? "other"] ?? AGENCY_DOT.other;
  return row([dot(color), { ...txt(clamp(agency.name.trim(), MAX_TITLE), { weight: "bold" }), flex: 1 }]);
}

// ── report ──────────────────────────────────────────────────────────────────

function caseBubble(item: ReportCase, report: Report): FlexComponent {
  const draft = report.status === "draft";
  const body: FlexComponent[] = [];
  if (report.is_mock) body.push(pillRows([mockPill()]));
  body.push(title(item.issue_label), agencyRow(item.agency));
  const badges: FlexComponent[] = [];
  if (item.is_default_route) badges.push(pill(th.report.defaultRoute, COLOR.info, COLOR.infoSoft));
  if (!item.rule_verified) badges.push(pill(th.report.unverifiedRule, COLOR.warning, COLOR.warningSoft));
  if (badges.length) body.push({ ...box("vertical", badges, { spacing: "sm" }) });
  if (nonEmpty(item.reason)) body.push(txt(clamp(item.reason.trim(), MAX_BODY)));
  if (nonEmpty(item.note)) body.push(note(item.note));
  const eta = item.eta_days === null || !Number.isFinite(item.eta_days) ? th.report.etaUnknown : th.report.eta.replace("{days, number}", String(item.eta_days));
  body.push(row([{ ...txt(eta, { size: "sm", color: COLOR.muted }), flex: 1 }, ...(item.eta_is_mock ? [pill(SAMPLE_TAG, COLOR.muted, COLOR.secondary)] : [])]));
  if (nonEmpty(item.channel)) body.push(note(th.report.channel.replace("{channel}", clamp(item.channel.trim(), MAX_TITLE))));
  if (!draft) body.push(note(`${th.report.caseId}: ${clamp(item.case_id, MAX_ID)}`, COLOR.foreground));
  const src = item.rule_verified && nonEmpty(item.rule_source_url) ? item.rule_source_url.trim() : "";
  const footer = src && safeUri(src) ? [uriButton(clamp(th.report.ruleSource, MAX_LABEL), src)] : [];
  return bubble({ body, footer });
}

function summaryBubble(report: Report, hidden: FlexComponent[]): FlexComponent {
  const draft = report.status === "draft";
  const district = clamp(report.district.name.trim(), MAX_TITLE);
  const body: FlexComponent[] = [];
  if (report.is_mock) body.push(pillRows([mockPill()]));
  if (draft) {
    body.push(
      title(th.report.title),
      note(`${th.report.district}: ${district}`),
      txt(th.report.summaryDraft.replace("{count, number}", String(report.cases.length))),
      note(th.report.notSentDraft),
    );
  } else {
    body.push(
      title(th.report.submittedTitle),
      txt(th.report.submittedNotSent),
      note(th.report.submittedSummary.replace("{count, number}", String(report.cases.length))),
      note(`${th.report.reportId}: ${clamp(report.report_id, MAX_ID)}`, COLOR.foreground),
    );
  }
  body.push(...hidden);
  const footer = draft
    ? [actionButton({ type: "postback", label: th.report.submit, data: `submit:${report.report_id}`, displayText: th.report.submit }, { primary: true })]
    : [];
  return bubble({ body, footer, tone: draft ? "default" : "info" });
}

/** One bubble per case, then a last bubble: the submit button (draft) or the ids (submitted). */
export function reportBubbles(report: Report): FlexComponent[] {
  const cases = Array.isArray(report.cases) ? report.cases : [];
  if (cases.length === 0) {
    const body: FlexComponent[] = [...(report.is_mock ? [pillRows([mockPill()])] : []), title(th.report.title), txt(NOTHING)];
    return [bubble({ body })];
  }
  // The last bubble is reserved, so at most 11 cases leave room for it within the 12-bubble carousel.
  const { shown, more } = capped(cases, MAX_ITEMS - 1);
  return [...shown.map((c) => caseBubble(c, report)), summaryBubble(report, more)];
}

// ── case status ─────────────────────────────────────────────────────────────

const STEP_COLOR: Record<string, string> = { needs_info: COLOR.warning, forwarded: COLOR.info, in_progress: COLOR.info };
const stepLabel = (step: string): string => (th.caseStatus.status as Record<string, string>)[step] ?? step;

function statusBubble(item: CaseStatus, hidden: FlexComponent[]): FlexComponent {
  const body: FlexComponent[] = [title(item.issue_label), agencyRow(item.agency), note(clamp(item.district.name.trim(), MAX_TITLE))];
  // The status pill sits on its own row; the short overdue and mock pills share the next one.
  body.push(pillRows([pill(stepLabel(item.status), STEP_COLOR[item.status] ?? COLOR.primary, item.status === "done" ? COLOR.accent : COLOR.secondary)]));
  const extra: FlexComponent[] = [];
  if (item.is_overdue) extra.push(pill(th.caseStatus.overdue, COLOR.destructive, COLOR.destructiveSoft));
  if (item.is_mock) extra.push(mockPill());
  if (extra.length) body.push(pillRows(extra));
  if (nonEmpty(item.plain)) body.push(txt(clamp(item.plain.trim(), MAX_BODY)));
  if (nonEmpty(item.expected_done)) {
    body.push(note(th.caseStatus.expectedDone.replace("<date></date>", clamp(thaiDate(item.expected_done.trim()), MAX_TITLE))));
  }
  const timeline = Array.isArray(item.timeline) ? item.timeline : [];
  if (timeline.length > 0) {
    // The latest steps matter most, so a long timeline keeps the newest 12.
    const shown = timeline.slice(-MAX_ITEMS);
    const { more } = capped(timeline, MAX_ITEMS);
    const lastIndex = shown.length - 1;
    body.push(separator(), txt(th.caseStatus.timeline, { size: "sm", weight: "bold", color: COLOR.primary }));
    body.push(...more);
    shown.forEach((entry, i) => {
      const current = i === lastIndex;
      const color = current ? COLOR.primary : COLOR.muted;
      body.push(
        row([
          { ...dot(color), margin: "sm" },
          { ...txt(stepLabel(entry.step), { weight: current ? "bold" : "regular", color: current ? COLOR.foreground : COLOR.muted }), flex: 1 },
          txt(clamp(thaiDate(String(entry.date)), MAX_TITLE), { size: "sm", color, flex: 0 }),
        ]),
      );
    });
  }
  body.push(separator(), note(`${th.report.caseId}: ${clamp(item.case_id, MAX_ID)}`, COLOR.foreground), note(`${th.report.reportId}: ${clamp(item.report_id, MAX_ID)}`));
  body.push(...hidden);
  return bubble({ body, tone: item.is_overdue ? "danger" : "default" });
}

/** One bubble per case. Beyond 12 cases the last bubble says how many are left out. */
export function caseStatusBubbles(cases: CaseStatus[]): FlexComponent[] {
  const all = Array.isArray(cases) ? cases : [];
  if (all.length === 0) return [bubble({ body: [title(th.caseStatus.timeline), txt(NOTHING)] })];
  const { shown, more } = capped(all, MAX_ITEMS);
  return shown.map((c, i) => statusBubble(c, i === shown.length - 1 ? more : []));
}

// ── clarify ─────────────────────────────────────────────────────────────────

const messageAction = (label: string, text: string): LineAction => ({
  type: "message",
  label: clamp(label, MAX_LABEL),
  text: clamp(text, MAX_ACTION_TEXT),
});

/** Quick replies for a clarify question; `undefined` when it has nothing to offer. */
export function clarifyQuickReply(data: ClarifyData): QuickReply | undefined {
  let actions: LineAction[];
  if (data.kind === "district") {
    // "เขต" + name is understood by the report flow's district question (findDistrictInText).
    const chips = listDemoDistricts("th").slice(0, MAX_ITEMS).map((d) => messageAction(d.name, `เขต${d.name}`));
    actions = [{ type: "location", label: LOCATION_LABEL }, ...chips];
  } else {
    actions = [];
    for (const option of data.options ?? []) {
      const value = typeof option === "string" ? option : option?.value;
      if (typeof value !== "string" || !nonEmpty(value)) continue;
      const label = typeof option === "string" || !nonEmpty(option.label) ? value : option.label;
      actions.push(messageAction(label.trim(), value.trim()));
      if (actions.length === MAX_QUICK) break;
    }
  }
  return actions.length > 0 ? { items: actions.map((action) => ({ type: "action" as const, action })) } : undefined;
}
