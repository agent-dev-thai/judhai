import type { BlockData } from "@/components/blocks/types";
import { deriveNodes, plainAnswer, type DeriveLabels } from "@/components/chat/derive-blocks";
import type { AnswerData, CaseStatus, ChatMessage, ClarifyData, Report } from "@/lib/chat-types";
import flow from "@/messages/blocks/flow.th.json";
import th from "@/messages/th.json";
import type { FlexComponent, LineMessage, QuickReply } from "../types";
import { answerTextBubbles, guidanceBubbles, sourcesBubble } from "./answer";
import { blockBubbles, blockPlainText } from "./blocks";
import { caseStatusBubbles, clarifyQuickReply, reportBubbles } from "./flow";
import { carousel } from "./kit";
import { MAX_BUBBLE_BYTES, MAX_CAROUSEL_BYTES, altTextOf, fitMessages, jsonBytes, quickReplyOf } from "./limits";
import { paginate, thaiDate } from "./markdown";
import { nonEmpty } from "./shared";

const WEB_URL = "https://bkk-aio.vercel.app/th";
const MAX_MESSAGES = 5;
const MAX_BUBBLES = 12;
const MAX_TEXT = 5000;
const MAX_FALLBACK_TEXT = 4500;
const MOCK_TAG = "จำลอง";
const NO_REPLY = th.chat.errorBody;

type Part = ChatMessage["parts"][number];
type Item = { kind: "bubbles"; bubbles: FlexComponent[]; alt?: string } | { kind: "text"; text: string };

/** Message groups in reading order, which is also the order they are kept in when there are more than 5 messages. */
const EMERGENCY = 0;
const PRIVACY = 1;
const ANSWER = 2;
const SOURCES = 3;
const GUIDANCE = 4;
const BLOCKS = 5;
const FLOWS = 6;

/** What `useDeriveLabels` builds, from th.json, with absolute links (LINE cannot open a relative path). */
function thaiDeriveLabels(district?: string): DeriveLabels {
  return {
    notFound: `${th.answer.notFound} ${th.answer.notFoundBody}`,
    lookup: district
      ? { label: th.answer.notFoundDistrictLink, href: `${WEB_URL}/districts/${encodeURIComponent(district)}` }
      : { label: th.answer.notFoundSourcesLink, href: `${WEB_URL}/sources` },
    callDistrict: th.chat.derived.callDistrict,
    askOther: th.chat.derived.askOther,
    askOtherText: th.chat.derived.askOtherText,
    intentQuestion: th.chat.intentQuestion,
    intentOptions: intentOptions(),
  };
}

const intentOptions = () => [th.chat.intentOptions.ask, th.chat.intentOptions.report, th.chat.intentOptions.status];

/** Logs the error type only: never message text. */
function logError(kind: string, error: unknown) {
  const name = typeof error === "string" ? error : error instanceof Error ? error.name : "unknown";
  console.log(JSON.stringify({ event: "line_compose_error", kind, error: name }));
}

function attempt(fn: () => string): string {
  try {
    return fn();
  } catch {
    return "";
  }
}

/**
 * Builds the bubbles. A builder that throws, has no card, or makes a bubble over LINE's bubble size falls back
 * to plain text, so content is never dropped and LINE never rejects the reply for one card.
 */
function convert(kind: string, build: () => FlexComponent[] | null, plain: () => string, alt?: string): Item {
  try {
    const bubbles = build();
    if (bubbles && bubbles.some((bubble) => jsonBytes(bubble) > MAX_BUBBLE_BYTES)) logError(kind, "bubble_too_large");
    else if (bubbles && bubbles.length > 0) return { kind: "bubbles", bubbles, alt };
  } catch (error) {
    logError(kind, error);
  }
  return { kind: "text", text: attempt(plain) };
}

/** The privacy card's plain text is its notice only: `original` must never be echoed. */
function plainOf(block: BlockData): string {
  if (block.kind === "privacy-guard") return nonEmpty(block.notice) ? block.notice.trim() : flow.privacyNotice;
  return blockPlainText(block);
}

const blockItem = (block: BlockData): Item => convert(block.kind, () => blockBubbles(block), () => plainOf(block));

/** Every visible string in a Flex component, in order. */
function flexText(component: unknown): string {
  const out: string[] = [];
  const walk = (v: unknown) => {
    if (Array.isArray(v)) v.forEach(walk);
    else if (v && typeof v === "object") {
      const o = v as Record<string, unknown>;
      if ((o.type === "text" || o.type === "span") && typeof o.text === "string") out.push(o.text);
      Object.values(o).forEach(walk);
    }
  };
  walk(component);
  return out.join(" ");
}

/** One line of markdown as plain text: link labels kept, [n] markers, heading marks and emphasis dropped. */
const plainLine = (line: string) =>
  line
    .replace(/\[([^\]\n]+)\]\([^)\s]*\)/g, "$1")
    .replace(/\[\d+(?:\s*[,\u2013-]\s*\d+)*\]/g, "")
    .replace(/^\s{0,3}#{1,6}\s+/, "")
    .replace(/\*\*|__/g, "")
    .replace(/(^|[\s(])[*_](\S(?:[^\n]*?\S)?)[*_](?=$|[\s).,!?:;])/g, "$1$2")
    .replace(/\s+/g, " ")
    .trim();

/** A notification preview (altText): the first line that has words once its markdown is removed. */
const firstLine = (text: string) => text.split("\n").map(plainLine).find((line) => line !== "") ?? "";

function textMessages(text: string, max: number): LineMessage[] {
  return paginate(text.trim(), max)
    .map((page) => page.trim())
    .filter(Boolean)
    .map((page) => ({ type: "text" as const, text: page }));
}

/**
 * Bubbles as Flex messages of at most 12 bubbles and at most MAX_CAROUSEL_BYTES each, counting the altText
 * and `reserve` bytes for a quick reply that may be attached later, so `fitMessages` never has to trim a
 * carousel's tail. A chunk too large even alone becomes text.
 */
function flexMessages(bubbles: FlexComponent[], alt: string | undefined, reserve: number): LineMessage[] {
  const build = (chunk: FlexComponent[], first: boolean): LineMessage => ({
    type: "flex",
    altText: altTextOf(first && alt ? alt : flexText(chunk[0])),
    contents: chunk.length === 1 ? chunk[0] : carousel(chunk),
  });
  const fits = (chunk: FlexComponent[], first: boolean) => jsonBytes(build(chunk, first)) + reserve <= MAX_CAROUSEL_BYTES;
  const chunks: FlexComponent[][] = [];
  let current: FlexComponent[] = [];
  for (const bubble of bubbles) {
    const next = [...current, bubble];
    if (current.length > 0 && (next.length > MAX_BUBBLES || !fits(next, chunks.length === 0))) {
      chunks.push(current);
      current = [bubble];
    } else {
      current = next;
    }
  }
  if (current.length > 0) chunks.push(current);
  return chunks.flatMap((chunk, i) => (fits(chunk, i === 0) ? [build(chunk, i === 0)] : textMessages(flexText(chunk), MAX_TEXT)));
}

/** One group: its bubbles in one carousel where they fit, then its plain-text fallbacks as one text. */
function groupMessages(items: Item[], reserve: number): LineMessage[] {
  const bubbles = items.flatMap((item) => (item.kind === "bubbles" ? item.bubbles : []));
  const alt = items.find((item) => item.kind === "bubbles")?.alt;
  const text = items
    .flatMap((item) => (item.kind === "text" && item.text.trim() ? [item.text.trim()] : []))
    .join("\n\n");
  return [...flexMessages(bubbles, alt, reserve), ...textMessages(text, MAX_TEXT)];
}

const chips = (labels: unknown): QuickReply | undefined =>
  Array.isArray(labels) ? quickReplyOf(labels.filter((l): l is string => nonEmpty(l)).map((l) => l.trim())) : undefined;

function reportPlain(report: Report): string {
  const head = `${th.report.title}${report.is_mock ? ` (${MOCK_TAG})` : ""}\n${th.report.reportId}: ${report.report_id}`;
  const cases = (report.cases ?? []).map((c) => `- ${c.issue_label} → ${c.agency.name}`);
  return [head, ...cases].join("\n");
}

const stepLabel = (step: string) => (th.caseStatus.status as Record<string, string>)[step] ?? step;

function casesPlain(cases: CaseStatus[]): string {
  return (cases ?? [])
    .map((c) => `${th.report.caseId}: ${c.case_id}${c.is_mock ? ` (${MOCK_TAG})` : ""}\n${c.issue_label} · ${stepLabel(c.status)}`)
    .join("\n\n");
}

const clarifyQuestion = (data: ClarifyData) => data.question?.trim() || (data.kind === "intent" ? th.chat.intentQuestion : "");

/**
 * One folded assistant message → at most 5 LINE messages, in the order emergency, privacy notice, answer,
 * sources, guidance, other blocks, report and case cards (also the order they are kept in when there are
 * too many). The quick reply goes on the last message: a place question wins over a clarify question, which
 * wins over follow-up chips. A message whose parts break the derivation as a whole is sent as plain text.
 */
export function toLineMessages(
  message: ChatMessage,
  o: { district?: string },
): { messages: LineMessage[]; askedForLocation: boolean; reportId?: string } {
  try {
    return compose(message, o);
  } catch (error) {
    logError("compose", error);
    let reportId: string | undefined;
    try {
      reportId = message.parts.find((part) => part?.type === "data-report")?.data?.report_id;
    } catch {
      reportId = undefined;
    }
    return { messages: toFallbackMessages(message), askedForLocation: false, ...(nonEmpty(reportId) ? { reportId } : {}) };
  }
}

/** The as-of, stale and translated notes as one text, for an answer whose sources card could not show them. */
function provenanceText(answer: AnswerData): string {
  return [
    answer.as_of ? th.answer.asOf.replace(/<date>.*?<\/date>/, thaiDate(answer.as_of)) : "",
    answer.citations?.some((c) => c.is_stale) ? th.answer.stale : "",
    answer.translated ? th.answer.translated : "",
  ]
    .filter(Boolean)
    .join("\n");
}

function compose(message: ChatMessage, o: { district?: string }): ReturnType<typeof toLineMessages> {
  const answer = message.parts.find((part) => part.type === "data-answer")?.data;
  const notFound = answer?.not_found === true;
  const textIsGuidance = answer?.general === true;
  const nodes = deriveNodes(message, { streaming: false, complete: true, textIsGuidance, labels: thaiDeriveLabels(o.district) });
  const groups: Item[][] = [[], [], [], [], [], [], []];
  const agency = answer?.citations?.[0]?.agency;
  let metaShown = false;
  let reportId: string | undefined;
  let locationReply: QuickReply | undefined;
  let clarifyReply: QuickReply | undefined;
  let chipReply: QuickReply | undefined;

  const onPart = (part: Part) => {
    if (part.type === "data-clarify") {
      if (part.data.kind === "district") locationReply = clarifyQuickReply(part.data);
      else clarifyReply = clarifyQuickReply(part.data) ?? clarifyReply;
      const question = clarifyQuestion(part.data);
      if (question) groups[BLOCKS].push({ kind: "text", text: question });
    } else if (part.type === "data-report") {
      reportId = part.data.report_id;
      const report = part.data;
      groups[FLOWS].push(convert("report", () => reportBubbles(report), () => reportPlain(report)));
    } else if (part.type === "data-case-status") {
      const cases = part.data.cases;
      groups[FLOWS].push(convert("case-status", () => caseStatusBubbles(cases), () => casesPlain(cases)));
    }
    // data-answer is shown through the sources footer; framing parts carry nothing to show.
  };

  for (const node of nodes) {
    if (node.type === "text") {
      const text = node.text;
      groups[ANSWER].push(convert("text", () => answerTextBubbles(text, { agency }), () => text, firstLine(text)));
      continue;
    }
    if (node.type === "part") {
      onPart(node.part);
      continue;
    }
    const block = node.block;
    switch (block.kind) {
      case "actions":
        break;
      // Progress for a live screen only: by the time LINE sends the reply, every search is done (decision 20).
      case "searching":
        break;
      case "quick-replies":
        chipReply = chips(block.options) ?? chipReply;
        break;
      case "sources": {
        // The first sources card of a found answer carries its as-of date and stale note (the web's hideAsOf).
        const meta = notFound
          ? { title: th.answer.relatedTitle }
          : metaShown
            ? {}
            : { asOf: answer?.as_of, stale: answer?.citations?.some((c) => c.is_stale) === true, translated: answer?.translated === true };
        const item = convert("sources", () => [sourcesBubble(block.sources, { numbered: block.numbered === true, ...meta })], () => blockPlainText(block));
        if (!notFound && item.kind === "bubbles") metaShown = true;
        groups[SOURCES].push(item);
        break;
      }
      case "location-request":
        locationReply = clarifyQuickReply({ kind: "district", question: null });
        groups[BLOCKS].push(blockItem(block));
        break;
      case "clarify-pick":
        clarifyReply = chips(block.options?.map((option) => option?.label)) ?? clarifyReply;
        groups[BLOCKS].push(blockItem(block));
        break;
      case "emergency":
        groups[EMERGENCY].push(blockItem(block));
        break;
      case "privacy-guard":
        groups[PRIVACY].push(blockItem(block));
        break;
      case "text":
      case "steps":
      case "checklist":
      case "callout":
      case "expandable":
      case "uncertain":
        groups[ANSWER].push(blockItem(block));
        break;
      default:
        groups[BLOCKS].push(blockItem(block));
    }
  }

  // Without a sources card the web's as-of line would be lost: say it in one short text after the answer.
  if (answer && !notFound && !metaShown) {
    const notes = attempt(() => provenanceText(answer));
    if (notes) groups[ANSWER].push({ kind: "text", text: notes });
  }

  const guidance = notFound ? "" : guidanceText(message, textIsGuidance);
  if (guidance) {
    groups[GUIDANCE].push(
      convert("guidance", () => guidanceBubbles(guidance), () => guidance, `${th.answer.generalTitle}: ${firstLine(guidance)}`),
    );
  }

  const quickReply = locationReply ?? clarifyReply ?? chipReply;
  // Any message may end up last and carry the quick reply, so every carousel leaves room for it.
  const reserve = quickReply ? jsonBytes({ quickReply }) : 0;
  const perGroup = groups.map((items) => groupMessages(items, reserve));
  // Guidance is never dropped when it is the whole answer.
  const reserved = perGroup[ANSWER].length === 0 && perGroup[GUIDANCE].length > 0 ? 1 : 0;
  const messages: LineMessage[] = [];
  perGroup.forEach((group, rank) => {
    const budget = MAX_MESSAGES - (rank < GUIDANCE ? reserved : 0);
    for (const m of group) if (messages.length < budget) messages.push(m);
  });
  if (messages.length === 0) messages.push({ type: "text", text: NO_REPLY });
  if (quickReply) messages[messages.length - 1] = { ...messages[messages.length - 1], quickReply };
  return { messages: fitMessages(messages), askedForLocation: locationReply !== undefined, ...(reportId ? { reportId } : {}) };
}

/** The web's guidance section: text parts of an uncited reply, then the `data-guidance` part. */
function guidanceText(message: ChatMessage, textIsGuidance: boolean): string {
  return message.parts
    .flatMap((part) => {
      if (part.type === "text" && textIsGuidance) return [part.text];
      if (part.type === "data-guidance") return [part.data.text];
      return [];
    })
    .filter((text) => text?.trim())
    .join("\n\n")
    .trim();
}

/**
 * The same reply as plain text, for when LINE rejects the Flex messages: emergency numbers first, then the
 * answer, sources as "[n] title url", guidance, other blocks, questions, report and case lines, the hotline.
 * It is the last resort, so it never throws: each section and each part is built on its own.
 */
export function toFallbackMessages(message: ChatMessage): LineMessage[] {
  const sections: string[] = [];
  const add = (build: () => string) => {
    const text = attempt(build).trim();
    if (text) sections.push(text);
  };
  let parts: Part[] = [];
  try {
    parts = Array.isArray(message.parts) ? message.parts.filter((part) => part && typeof part === "object") : [];
  } catch {
    parts = [];
  }
  const answer = parts.find((part) => part.type === "data-answer")?.data;
  const notFound = answer?.not_found === true;
  const general = answer?.general === true;
  const blocks = parts.flatMap((part) => (part.type === "data-block" && part.data && typeof part.data === "object" ? [part.data] : []));
  const safe = { ...message, parts };

  for (const b of blocks) {
    if (b.kind === "emergency") add(() => [flow.emergencyTitle, ...b.lines.map((l) => `${l.number} ${l.text}`), b.reassure ?? ""].join("\n"));
  }
  for (const b of blocks) if (b.kind === "privacy-guard") add(() => plainOf(b));
  if (notFound) {
    add(() => `${th.answer.notFound} ${th.answer.notFoundBody}`);
    add(() => {
      const related = (answer?.related ?? []).map((page) => `${page.title} ${page.url}`);
      return related.length > 0 ? [th.answer.relatedTitle, ...related].join("\n") : "";
    });
  } else {
    add(() => plainAnswer(general ? { ...safe, parts: parts.filter((p) => p.type !== "text") } : safe));
    add(() => {
      const seen = new Set<string>();
      const lines: string[] = [];
      for (const part of parts) {
        if (part.type !== "source-url" || seen.has(part.sourceId)) continue;
        seen.add(part.sourceId);
        const title = part.title ?? answer?.citations?.find((c) => c.source_id === part.sourceId)?.title ?? "";
        lines.push([`[${part.sourceId}]`, title, part.url].filter(Boolean).join(" "));
      }
      return lines.join("\n");
    });
    add(() => {
      const guidance = guidanceText(safe, general);
      return guidance ? `${th.answer.generalTitle} · ${th.answer.generalNote}\n${guidance}` : "";
    });
  }
  // plainAnswer already has the answer's own blocks.
  const skip = new Set(["emergency", "privacy-guard", "text", "steps", "checklist", "callout", "expandable", "sources", "actions", "quick-replies", "hotline", "location-request", "searching"]);
  for (const b of blocks) if (!skip.has(b.kind)) add(() => plainOf(b));
  for (const part of parts) {
    if (part.type === "data-clarify") {
      add(() => {
        const options = (part.data.options ?? []).map((x) => (typeof x === "string" ? x : x?.label)).filter(nonEmpty);
        const choices = part.data.kind === "intent" && options.length === 0 ? intentOptions() : options;
        return [clarifyQuestion(part.data), ...choices.slice(0, 12).map((c) => `- ${c}`)].join("\n");
      });
    } else if (part.type === "data-report") {
      add(() => reportPlain(part.data));
    } else if (part.type === "data-case-status") {
      add(() => casesPlain(part.data.cases));
    }
  }
  for (const b of blocks) if (b.kind === "hotline") add(() => `${b.name} ${b.number}`);

  const out = textMessages(sections.join("\n\n"), MAX_FALLBACK_TEXT).slice(0, MAX_MESSAGES);
  return out.length > 0 ? out : [{ type: "text", text: NO_REPLY }];
}

// ── system messages ─────────────────────────────────────────────────────────

/** The pipeline's per-message limit (`MAX_MESSAGE_CHARS` in server/chat.ts; not imported, it pulls in the whole pipeline). */
const MAX_MESSAGE_CHARS = 1000;
/** `DAILY_LIMIT_REACHED.th` in server/chat.ts, copied for the same reason. */
const DAILY_LIMIT_TEXT = "ขออภัย วันนี้ระบบสาธิตตอบคำถามครบจำนวนที่ตั้งไว้แล้ว กรุณาลองใหม่พรุ่งนี้";
const RETRY = th.chat.retry;

const plain = (text: string, quickReply?: QuickReply): LineMessage => ({ type: "text", text, ...(quickReply ? { quickReply } : {}) });

export function welcomeMessages(): LineMessage[] {
  const text = [
    th.chat.greetingTitle,
    th.chat.greetingBody,
    "เราเก็บข้อความล่าสุดในแชตนี้ เขตที่เลือก และเลขเรื่องที่แจ้ง ไว้ 24 ชั่วโมงเพื่อให้ถามต่อได้ พิมพ์ “ล้างประวัติ” เพื่อลบได้ทุกเมื่อ",
    th.chat.footerShort,
  ].join("\n\n");
  return [plain(text, quickReplyOf(intentOptions()))];
}

/** The retry chip is a postback (`data: "retry"`): the webhook re-runs the last question instead of sending this text to the pipeline. */
export function errorMessage(): LineMessage {
  const retry: QuickReply = {
    items: [{ type: "action", action: { type: "postback", label: RETRY, data: "retry", displayText: RETRY } }],
  };
  return plain(`ขออภัย เกิดข้อผิดพลาด ${th.chat.errorBody}`, retry);
}

export function unsupportedMessage(): LineMessage {
  return plain("ตอนนี้รับได้เฉพาะข้อความและตำแหน่งที่ตั้งค่ะ พิมพ์คำถามเป็นข้อความได้เลย");
}

export function tooLongMessage(): LineMessage {
  return plain(`ข้อความยาวเกิน ${MAX_MESSAGE_CHARS.toLocaleString("en-US")} ตัวอักษร ลองสรุปให้สั้นลงแล้วส่งใหม่ค่ะ`);
}

export function dailyLimitMessage(): LineMessage {
  return plain(DAILY_LIMIT_TEXT);
}

export function rateLimitMessage(): LineMessage {
  return plain(th.chat.errorRateLimited);
}

export function clearedMessage(): LineMessage {
  return plain("ล้างประวัติแชตแล้ว เริ่มถามใหม่ได้เลยค่ะ", quickReplyOf(intentOptions()));
}

export function districtSetMessage(name: string): LineMessage {
  const district = name.trim().replace(/^เขต/, "").slice(0, 60);
  return plain(district ? `บันทึกพื้นที่เป็นเขต${district}แล้วค่ะ` : "บันทึกพื้นที่แล้วค่ะ");
}
