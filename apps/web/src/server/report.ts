/**
 * The mock report and status flows in the chat. Every object comes from the shared sample registry in
 * `lib/demo-cases.ts`, so the chat, the submit route and the detail pages agree. Nothing is sent to an
 * agency and nothing is stored.
 */
import type { UIMessageStreamWriter } from "ai";

import type { CaseStatus, ChatMessage, ClarifyData, Report } from "@/lib/chat-types";
import {
  SAMPLE_CASE_IDS,
  draftDemoReport,
  findDemoId,
  findDistrictInText,
  getDemoCase,
  getDemoReport,
  getDemoReportCases,
  isDemoDistrict,
  listDemoDistricts,
  needsIssueDetail,
  type DemoLocale,
} from "@/lib/demo-cases";
import type { Turn } from "@/server/llm";

type Writer = Pick<UIMessageStreamWriter<ChatMessage>, "write">;

export const DISTRICT_QUESTION: Record<DemoLocale, string> = {
  th: "ปัญหาอยู่ในเขตไหน",
  en: "Which district is this in?",
};

export const ISSUE_QUESTION: Record<DemoLocale, string> = {
  th: "ปัญหาที่พบคืออะไร เล่าสั้น ๆ ว่าเห็นอะไร อยู่ตรงไหน เช่นตัวอย่างด้านล่าง",
  en: "What is the problem? Say briefly what you see and where, like the examples below.",
};

const ISSUE_EXAMPLES: Record<DemoLocale, string[]> = {
  th: ["เสาไฟหน้าปากซอยเอียง สายไฟห้อยต่ำ", "ขยะไม่มีคนมาเก็บมา 3 วันแล้ว"],
  en: ["The lamp post at the mouth of my soi is leaning and its wires hang low", "Rubbish has not been collected for 3 days"],
};

export const CASE_QUESTION: Record<DemoLocale, string> = {
  th: "ขอหมายเลขเรื่องที่ได้รับ (ขึ้นต้นด้วย R- หรือ C-) หรือเลือกเรื่องตัวอย่างด้านล่าง ทุกเรื่องเป็นข้อมูลจำลอง",
  en: "Give the number you received (it starts with R- or C-), or pick a sample case below. All cases are sample data.",
};

const NOT_FOUND: Record<DemoLocale, (id: string) => string> = {
  th: (id) => `ไม่พบเรื่องหมายเลข ${id} ตรวจสอบหมายเลขอีกครั้ง หรือเลือกเรื่องตัวอย่างด้านล่าง`,
  en: (id) => `No case found with the number ${id}. Check the number, or pick a sample case below.`,
};

const NOT_SUBMITTED: Record<DemoLocale, (id: string) => string> = {
  th: (id) => `เรื่อง ${id} ยังเป็นฉบับร่างและยังไม่ได้ส่ง (จำลอง) จึงยังไม่มีสถานะให้ติดตาม กด “ส่งเรื่อง (จำลอง)” ที่การ์ดรายงานก่อน หรือเลือกเรื่องตัวอย่างด้านล่าง`,
  en: (id) => `Report ${id} is still a draft and has not been submitted (simulated), so there is no status to track yet. Use “Submit (mock)” on the report card first, or pick a sample case below.`,
};

/**
 * The turn just before the user's message, when it is the assistant's: a clarify turn arrives as its
 * question, a report or status turn as a short marker. Only that turn counts. An older question
 * further back was already answered, and a client that leaves out a data-only turn then shows two
 * user turns in a row, which is not an answer to anything either.
 */
function previousAssistant(history: Turn[]): string | undefined {
  const previous = history.at(-1);
  return previous?.role === "assistant" ? previous.content : undefined;
}

const isOneOf = (text: string | undefined, questions: Record<DemoLocale, string>) =>
  text !== undefined && Object.values(questions).includes(text.trim());

/** Longest reply still read as "a district name, maybe misspelt", such as "เขตบางนะ" or "Bang Na district". */
const SHORT_DISTRICT_REPLY = 40;

/**
 * True when a reply to the district question names a district: a known name or slug, or a short reply
 * that says "เขต…" / "… district" around a misspelt name, which the report flow then asks about again.
 * Anything else (a new question, a change of topic) is not an answer and goes to the classifier.
 */
function answersDistrict(message: string): boolean {
  const text = message.trim();
  if (findDistrictInText(text) || isDemoDistrict(text.toLowerCase())) {
    return true;
  }
  return text.length <= SHORT_DISTRICT_REPLY && /^เขต|\b(district|khet)\b/i.test(text) && !/[?？]/.test(text);
}

/**
 * When the previous turn was one of this flow's questions, the reply belongs to that flow: "บางนา"
 * answers the district question, not a new search. The district question keeps only a reply that names
 * a district, so a user who changes topic is not asked for the district again on every turn. The issue
 * question keeps any reply, since any description is the problem.
 */
export function pendingIntent(history: Turn[], message: string): "report" | "status" | null {
  const previous = previousAssistant(history);
  if (isOneOf(previous, DISTRICT_QUESTION) && answersDistrict(message)) {
    return "report";
  }
  if (isOneOf(previous, ISSUE_QUESTION)) {
    return "report";
  }
  if (isOneOf(previous, CASE_QUESTION) && findDemoId(message)) {
    return "status";
  }
  return null;
}

function writeText(writer: Writer, id: string, text: string) {
  writer.write({ type: "text-start", id });
  writer.write({ type: "text-delta", id, delta: text });
  writer.write({ type: "text-end", id });
}

function clarify(writer: Writer, data: ClarifyData) {
  writer.write({ type: "data-clarify", data });
}

/** The problem text: the message, or, when it answers the district question, the problem asked about before it. */
function problemText(history: Turn[], message: string): string {
  const previous = history.at(-1);
  if (previous?.role === "assistant" && isOneOf(previous.content, DISTRICT_QUESTION)) {
    const before = history.at(-2);
    if (before?.role === "user") {
      return `${before.content}\n${message}`;
    }
  }
  return message;
}

export function reportReply(
  input: { message: string; history: Turn[]; locale: DemoLocale; district?: string; newTextId: () => string },
  writer: Writer,
): Report | null {
  const { message, history, locale } = input;
  const text = problemText(history, message);
  const answeringIssue = isOneOf(previousAssistant(history), ISSUE_QUESTION);
  // The district named in this message wins, then the thread's district, then one named earlier.
  const district =
    findDistrictInText(message) ??
    (input.district && isDemoDistrict(input.district) ? input.district : null) ??
    findDistrictInText(text);

  if (!answeringIssue && needsIssueDetail(text)) {
    clarify(writer, { kind: "issue", question: ISSUE_QUESTION[locale], options: ISSUE_EXAMPLES[locale] });
    return null;
  }
  if (!district) {
    clarify(writer, {
      kind: "district",
      question: DISTRICT_QUESTION[locale],
      options: listDemoDistricts(locale).map((item) => ({ value: item.slug, label: item.name })),
    });
    return null;
  }
  const report = draftDemoReport({ text, district, locale });
  writer.write({ type: "data-report", data: report });
  return report;
}

function sampleOptions(locale: DemoLocale): string[] {
  return SAMPLE_CASE_IDS.map((id) => getDemoCase(id, locale))
    .filter((item) => item !== null)
    .map((item) => `${item.case_id} · ${item.issue_label} (${item.district.name})`);
}

function resolve(id: string, locale: DemoLocale): { cases: CaseStatus[] } | { draft: true } | null {
  if (id.startsWith("C-")) {
    const item = getDemoCase(id, locale);
    if (item) {
      return { cases: [item] };
    }
    // Unknown, mistyped, or a case of a draft that was never submitted: none has a status to show.
    return null;
  }
  const cases = getDemoReportCases(id, locale);
  if (cases) {
    return { cases };
  }
  return getDemoReport(id, locale) ? { draft: true } : null;
}

/** How a status reply ended, so voice mode can say it with a fixed line. */
export type StatusOutcome = "cases" | "ask" | "not_found" | "not_submitted";

export function statusReply(
  input: { message: string; locale: DemoLocale; caseIdMention: string | null; reportId?: string; newTextId: () => string },
  writer: Writer,
): StatusOutcome {
  const { locale } = input;
  const id = findDemoId(input.message)?.id ?? input.caseIdMention?.toUpperCase() ?? input.reportId?.toUpperCase();
  const askForId = () => clarify(writer, { kind: "case", question: CASE_QUESTION[locale], options: sampleOptions(locale) });

  if (!id) {
    askForId();
    return "ask";
  }
  const found = resolve(id, locale);
  if (found && "cases" in found) {
    writer.write({ type: "data-case-status", data: { cases: found.cases } });
    return "cases";
  }
  writeText(writer, input.newTextId(), found ? NOT_SUBMITTED[locale](id) : NOT_FOUND[locale](id));
  askForId();
  return found ? "not_submitted" : "not_found";
}
