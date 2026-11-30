import type { BlockData, SourceRef } from "@/components/blocks/types";
import type { ChatMessage, Citation } from "@/lib/chat-types";
import { hostnameOf, isHttpUrl } from "@/lib/text";
import { WARNING_LABEL } from "@/lib/answer-markup";
import { AGE_ASK_KIND } from "@/lib/reader";

/** Fixed UI copy the derivation needs; the caller passes it from the message files so this stays pure. */
export type DeriveLabels = {
  notFound: string;
  callDistrict: string;
  askOther: string;
  /** The text sent when the user taps "ask something else". */
  askOtherText: string;
  /** The legacy "see the district page / the source list" link shown with not-found. */
  lookup?: { label: string; href: string };
  intentQuestion: string;
  /** Labels of the intent question's fixed choices (ask, report, status). */
  intentOptions: string[];
};

type Part = ChatMessage["parts"][number];

/** One thing to draw, in order. `text` goes through the markdown renderer; `part` is a legacy part. */
export type Derived =
  | { type: "text"; key: string; text: string; streaming: boolean }
  | { type: "block"; key: string; block: BlockData }
  | { type: "part"; key: string; part: Part; hideAsOf?: boolean };

export type DeriveOptions = {
  streaming: boolean;
  /** True when the reply finished normally: only then is the C06 action bar added. */
  complete: boolean;
  /** Text parts are guidance (`data-answer.general`) and rendered elsewhere. */
  textIsGuidance: boolean;
  labels: DeriveLabels;
};

const ORDERED_ITEM = /^\s{0,3}(\d{1,2})[.)]\s+(.+)$/;
const BULLET_ITEM = /^\s{0,3}[-*+•]\s+(.+)$/;
const CITE_MARKER = /\s*\[\d{1,2}\]/g;
/** A `##`–`####` heading; the answer prompt asks for `### ` sections (C38). */
const HEADING = /^\s{0,3}#{2,4}\s+(.+?)[\s#]*$/;
/** The warning line the answer prompt asks for (C04): the label, optionally bold, quoted or with a sign, then a colon. */
const WARNING_LINE = new RegExp(
  `^\\s{0,3}(?:>\\s*)?(?:⚠️?\\s*)?(?:\\*\\*|__)?(?:${WARNING_LABEL.th}|${WARNING_LABEL.en})(?:\\*\\*|__)?\\s*[:：]\\s*(?:\\*\\*|__)?\\s*(.*)$`,
  "i",
);
/** A lead line that introduces documents or things to bring (C03), in Thai or English. */
const DOCS_LEAD = /เอกสาร|หลักฐาน|เตรียม|สิ่งที่ต้อง(?:ใช้|นำ)|ต้องนำ|นำ(?:ไป|มา)|\b(?:documents?|bring|prepare|what you need|required|requirements)\b/i;
/** …but not one that introduces steps, such as "ขั้นตอนการยื่นเอกสาร". */
const STEPS_LEAD = /ขั้นตอน|วิธี|\bsteps?\b|\bhow\b/i;
/** A lead longer than this is a sentence, not a title: it stays in the text. */
const MAX_TITLE = 80;

const stripMarkdown = (value: string) => value.replace(CITE_MARKER, "").replace(/\*\*|__/g, "").trim();
/** One line as plain text: no `[n]`, bold or code marks, heading or quote marks, or a trailing colon. */
const plainLine = (value: string) =>
  stripMarkdown(value.replace(/^\s{0,3}(?:#{1,6}|>)\s*/, "").replace(/`/g, "")).replace(/\s+/g, " ").replace(/\s*[:：]$/, "");

function toStep(raw: string): { title: string; detail?: string } {
  const text = raw.replace(CITE_MARKER, "").trim();
  const bold = /^(?:\*\*|__)(.+?)(?:\*\*|__)[\s:：\-–—]*(.*)$/.exec(text);
  if (bold) {
    const detail = stripMarkdown(bold[2]);
    return { title: stripMarkdown(bold[1]).replace(/[:：]$/, ""), ...(detail ? { detail } : {}) };
  }
  const plain = stripMarkdown(text);
  const clause = /^(.+?)(?:[:：;；]\s*|\s[-–—]\s|[.。!?]\s+|\s{2,})(.+)$/.exec(plain);
  if (clause) {
    return { title: clause[1].trim(), detail: clause[2].trim() };
  }
  return { title: plain };
}

/** A line that ends a list rather than continuing its last item. */
const ENDS_LIST = (line: string) =>
  /^\s*(?:[-*+•]\s|\d{1,2}[.)]\s|#|>)/.test(line) || WARNING_LINE.test(line);

/**
 * The first Markdown list of `item` lines at or after line `from`: its first and last line and its
 * items. Indented and lazy continuation lines join the item above; a blank line followed by another
 * item keeps the list going.
 */
function findList(lines: string[], item: RegExp, from = 0): { start: number; end: number; items: string[] } | null {
  let start = -1;
  let end = -1;
  const items: string[] = [];
  for (let i = from; i < lines.length; i++) {
    const match = item.exec(lines[i]);
    if (match) {
      if (start === -1) start = i;
      items.push(match[match.length - 1]);
      end = i;
      continue;
    }
    if (start === -1) continue;
    const next = lines.slice(i + 1).find((line) => line.trim() !== "");
    if (lines[i].trim() === "") {
      if (next !== undefined && item.test(next)) continue;
      break;
    }
    if (/^\s{2,}\S/.test(lines[i]) || !ENDS_LIST(lines[i])) {
      items[items.length - 1] += ` ${lines[i].trim().replace(/^(?:[-*+•]|\d{1,2}[.)])\s+/, "")}`;
      end = i;
      continue;
    }
    break;
  }
  return start === -1 ? null : { start, end, items };
}

/** The first Markdown ordered list with two or more items: text before, the steps, text after. */
export function splitOrderedList(
  text: string,
): { before: string; steps: { title: string; detail?: string }[]; after: string } | null {
  const lines = text.split("\n");
  const list = findList(lines, ORDERED_ITEM);
  if (!list || list.items.length < 2) return null;
  return {
    before: lines.slice(0, list.start).join("\n").trim(),
    steps: list.items.map(toStep),
    after: lines.slice(list.end + 1).join("\n").trim(),
  };
}

/** A block found in a text part, by line range (inclusive). */
type Found = { start: number; end: number; block: BlockData };

function findSteps(lines: string[]): Found | null {
  const list = findList(lines, ORDERED_ITEM);
  return list && list.items.length >= 2 ? { start: list.start, end: list.end, block: { kind: "steps", steps: list.items.map(toStep) } } : null;
}

/**
 * C03: the first bullet list whose lead line (the line just before it) names documents or things to
 * bring. A short lead becomes the checklist's title; a longer one stays in the text.
 */
function findChecklist(lines: string[]): Found | null {
  for (let from = 0; ; ) {
    const list = findList(lines, BULLET_ITEM, from);
    if (!list) return null;
    from = list.end + 1;
    let lead = list.start - 1;
    while (lead >= 0 && lines[lead].trim() === "") lead--;
    if (lead < 0 || BULLET_ITEM.test(lines[lead]) || ORDERED_ITEM.test(lines[lead])) continue;
    const title = plainLine(lines[lead]);
    if (!DOCS_LEAD.test(title) || STEPS_LEAD.test(title)) continue;
    const items = list.items.map(plainLine).filter(Boolean);
    if (items.length === 0) continue;
    const titled = title.length <= MAX_TITLE;
    return {
      start: titled ? lead : list.start,
      end: list.end,
      block: { kind: "checklist", ...(titled && title ? { title } : {}), items },
    };
  }
}

/** C04: the first labelled warning line, with any lines that continue its paragraph. The label is dropped. */
function findCallout(lines: string[]): Found | null {
  for (let i = 0; i < lines.length; i++) {
    const match = WARNING_LINE.exec(lines[i]);
    if (!match) continue;
    let end = i;
    const parts = [match[1]];
    while (end + 1 < lines.length && lines[end + 1].trim() !== "" && !/^\s*(?:[-*+•]\s|\d{1,2}[.)]\s|#)/.test(lines[end + 1])) {
      end++;
      parts.push(lines[end]);
    }
    const text = parts.map(plainLine).filter(Boolean).join(" ");
    if (text) return { start: i, end, block: { kind: "callout", tone: "warning", text } };
  }
  return null;
}

/** A section body for the C38 card, which draws plain paragraphs with **bold**: bullets become "•", no `[n]`, code marks or headings. */
const sectionBody = (lines: string[]) =>
  lines
    .map((line) =>
      line
        .replace(CITE_MARKER, "")
        .replace(/`/g, "")
        .replace(/^\s{0,3}[-*+]\s+/, "• ")
        .replace(/^\s{0,3}(?:#{1,6}|>)\s*/, "")
        .trimEnd(),
    )
    .join("\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim();

/**
 * C38: a reply that answers first and then has two or more headed sections. The text before the
 * first heading stays as it is; each heading and the lines under it become one section. A reply
 * that starts with a heading is laid out by its headings, not folded, so it is left alone.
 */
export function splitSections(text: string): { before: string; sections: { title: string; body: string }[] } | null {
  const lines = text.split("\n");
  const heads = lines.flatMap((line, i) => (HEADING.test(line) ? [i] : []));
  const before = heads.length ? lines.slice(0, heads[0]).join("\n").trim() : "";
  if (heads.length < 2 || !before) return null;
  const sections = heads
    .map((head, n) => ({ title: plainLine(lines[head]), body: sectionBody(lines.slice(head + 1, heads[n + 1] ?? lines.length)) }))
    .filter((section) => section.title);
  return sections.length >= 2 ? { before, sections } : null;
}

export type Segment = { type: "text"; text: string } | { type: "block"; block: BlockData };

/**
 * An answer's text, in order, as plain text and the blocks the design draws from it: the first
 * ordered list (C02 steps), a documents list (C03 checklist), one warning line (C04 callout) and
 * headed sections after the opening (C38 expandable). Steps and the warning are taken once, every
 * documents list becomes a checklist; the rest stays text.
 */
export function splitAnswer(text: string): Segment[] {
  const split = splitSections(text);
  const segments: Segment[] = [];
  const pushText = (value: string) => {
    if (value.trim()) segments.push({ type: "text", text: value.trim() });
  };
  let lines = (split ? split.before : text).split("\n");
  const finders = [findSteps, findChecklist, findCallout];
  for (;;) {
    let first: { found: Found; finder: number } | undefined;
    finders.forEach((find, finder) => {
      const found = find(lines);
      if (found && (!first || found.start < first.found.start)) first = { found, finder };
    });
    if (!first) break;
    const { found, finder } = first;
    pushText(lines.slice(0, found.start).join("\n"));
    segments.push({ type: "block", block: found.block });
    if (finders[finder] !== findChecklist) finders.splice(finder, 1);
    lines = lines.slice(found.end + 1);
  }
  pushText(lines.join("\n"));
  if (split) segments.push({ type: "block", block: { kind: "expandable", sections: split.sections } });
  return segments;
}

/**
 * Numbers the cited sources 1, 2, 3 in the order they are listed. The server keeps its search-hit
 * numbers, so one source can arrive as `[5]`, and the reader wonders where 1 to 4 went. The text's
 * markers, the source parts and the answer's citations are renumbered together. A marker with no
 * listed source is left as it is, unless its number now belongs to a listed source: then it is dropped.
 * Returns the same message when nothing changes.
 */
export function renumberCitations(message: ChatMessage): ChatMessage {
  const order = new Map<string, string>();
  for (const part of message.parts) {
    if (part.type === "source-url" && !order.has(part.sourceId)) {
      order.set(part.sourceId, String(order.size + 1));
    }
  }
  if ([...order].every(([from, to]) => from === to)) return message;
  const renumber = (id: string) => order.get(id) ?? id;
  const taken = new Set(order.values());
  const parts = message.parts.map((part): Part => {
    if (part.type === "text") {
      // An unlisted marker that would now read as a listed number is dropped rather than point at the wrong page.
      const text = part.text.replace(/(\s*)\[(\d{1,2})\]/g, (marker, space: string, id: string) =>
        order.has(id) ? `${space}[${renumber(id)}]` : taken.has(id) ? "" : marker,
      );
      return { ...part, text };
    }
    if (part.type === "source-url") return { ...part, sourceId: renumber(part.sourceId) };
    if (part.type === "data-answer") {
      return {
        ...part,
        data: { ...part.data, citations: part.data.citations.map((citation) => ({ ...citation, source_id: renumber(citation.source_id) })) },
      };
    }
    return part;
  });
  return { ...message, parts };
}

/** Blocks that carry the answer's own words (C01–C04, C38): a reply with one is an answer, not just cards. */
export const ANSWER_KINDS = new Set<BlockData["kind"]>(["text", "steps", "checklist", "callout", "expandable"]);

/** Plain text of the answer for copy, share and read-aloud: no markdown marks, no `[n]` markers. */
export function plainAnswer(message: ChatMessage): string {
  const texts = message.parts
    .map((part) => {
      if (part.type === "text") return part.text;
      if (part.type !== "data-block") return "";
      const block = part.data;
      switch (block.kind) {
        case "text":
          return block.text;
        case "steps":
          return block.steps
            .map((step, i) => `${block.numbered === false ? "-" : `${i + 1}.`} ${step.title}${step.detail ? ` ${step.detail}` : ""}`)
            .join("\n");
        case "checklist":
          return [block.title ?? "", ...block.items.map((item) => `- ${item}`)].filter(Boolean).join("\n");
        case "callout":
          return block.text;
        case "expandable":
          return block.sections.map((section) => `${section.title}\n${section.body}`).join("\n\n");
        default:
          return "";
      }
    })
    .filter((t) => t.trim());
  return texts
    .join("\n\n")
    .replace(CITE_MARKER, "")
    .replace(/\*\*|__/g, "")
    .replace(/^[ \t]{0,3}#{1,6}[ \t]+/gm, "")
    .trim();
}

function sourceRefs(
  sources: Extract<Part, { type: "source-url" }>[],
  citations: Citation[],
): SourceRef[] {
  const seen = new Set<string>();
  const refs: SourceRef[] = [];
  for (const source of sources) {
    if (!isHttpUrl(source.url) || seen.has(source.sourceId)) continue;
    seen.add(source.sourceId);
    const citation =
      citations.find((item) => item.source_id === source.sourceId) ?? citations.find((item) => item.url === source.url);
    const domain = citation?.domain ?? hostnameOf(source.url);
    const agency = citation && citation.agency.name !== domain ? citation.agency.name : domain;
    refs.push({
      id: source.sourceId,
      title: source.title ?? citation?.title ?? domain,
      url: source.url,
      agency,
      ...(citation?.fetched_at ? { checkedAt: citation.fetched_at } : {}),
      // Answers saved before source types existed carry none; every source then was a Thai government site.
      ...(citation ? { sourceType: citation.source_type ?? "thai_gov" } : {}),
    });
  }
  return refs;
}

/**
 * Turns an assistant message into an ordered list of things to draw (the design's blocks):
 * answer text is split by `splitAnswer` (C02 steps, C03 checklist, C04 callout, C38 sections; the
 * steps are left out when a C36 visual guide already shows them), source parts become C05, a not-found answer becomes C26, option questions become C32 and a
 * finished reply ends with the C06 action bar. Parts that are already
 * `data-block` pass through; legacy parts (report, case status, district picker) pass as `part`.
 */
export function deriveNodes(message: ChatMessage, options: DeriveOptions): Derived[] {
  const { streaming, complete, textIsGuidance, labels } = options;
  const answer = message.parts.find((part) => part.type === "data-answer")?.data;
  const notFound = answer?.not_found === true;
  const sources = message.parts.filter((part): part is Extract<Part, { type: "source-url" }> => part.type === "source-url");
  const blocks = message.parts.flatMap((part) => (part.type === "data-block" ? [part.data] : []));
  const hotline = blocks.find((block) => block.kind === "hotline");
  const firstSource = message.parts.findIndex((part) => part.type === "source-url");
  const refs = notFound ? [] : sourceRefs(sources, answer?.citations ?? []);
  const serverSources = blocks.some((block) => block.kind === "sources");
  const serverActions = blocks.some((block) => block.kind === "actions");
  // A server visual guide (C36) shows the answer's numbered list one step at a time: the list is not drawn twice.
  const guided = blocks.some((block) => block.kind === "visual-guide");

  const nodes: Derived[] = [];
  let hasAnswerContent = false;

  message.parts.forEach((part, index) => {
    const key = `${message.id}-${index}`;
    switch (part.type) {
      case "text": {
        if (notFound || textIsGuidance || !part.text.trim()) return;
        hasAnswerContent = true;
        const live = streaming && part.state === "streaming";
        const segments = splitAnswer(part.text);
        // Keys stay put as the text grows: the opening text keeps the part's key, each block its kind.
        let texts = 0;
        const seen = new Map<string, number>();
        segments.forEach((segment, n) => {
          if (segment.type === "block") {
            const kind = segment.block.kind;
            const count = (seen.get(kind) ?? 0) + 1;
            seen.set(kind, count);
            // A C36 visual guide in this message already shows the steps.
            if (guided && kind === "steps") return;
            nodes.push({ type: "block", key: count === 1 ? `${key}-${kind}` : `${key}-${kind}-${count}`, block: segment.block });
            return;
          }
          const textKey = texts === 0 ? key : `${key}-t${texts}`;
          texts += 1;
          nodes.push({ type: "text", key: textKey, text: segment.text, streaming: live && n === segments.length - 1 });
        });
        return;
      }
      case "source-url":
        if (index === firstSource && refs.length > 0 && !serverSources) {
          nodes.push({ type: "block", key, block: { kind: "sources", sources: refs, numbered: true } });
        }
        return;
      case "data-answer": {
        if (notFound) {
          const call = hotline?.kind === "hotline" ? hotline.number.replace(/[^\d+*#]/g, "") : "";
          nodes.push({
            type: "block",
            key,
            block: {
              kind: "uncertain",
              text: labels.notFound,
              actions: [
                ...(call ? [{ label: labels.callDistrict, href: `tel:${call}` }] : []),
                ...(labels.lookup ? [labels.lookup] : []),
                { label: labels.askOther, ask: labels.askOtherText },
              ],
            },
          });
          const related = (answer?.related ?? []).filter((page) => isHttpUrl(page.url));
          if (related.length > 0) {
            nodes.push({
              type: "block",
              key: `${key}-related`,
              block: {
                kind: "sources",
                sources: related.map((page) => ({ title: page.title, url: page.url, agency: page.domain })),
              },
            });
          }
          return;
        }
        nodes.push({
          type: "part",
          key,
          part,
          hideAsOf: refs.some((ref) => ref.checkedAt) && !serverSources ? true : undefined,
        });
        return;
      }
      case "data-clarify": {
        const data = part.data;
        let choices = (data.options ?? []).map((option) => (typeof option === "string" ? option : option.label));
        if (data.kind === "intent" && choices.length === 0) choices = labels.intentOptions;
        const question = data.question || (data.kind === "intent" ? labels.intentQuestion : "");
        if (data.kind !== "district" && question && choices.length >= 2 && choices.length <= 5) {
          nodes.push({
            type: "block",
            key,
            // The age question's options are all about the reader: one icon, not the positional set.
            block: {
              kind: "clarify-pick",
              question,
              options: choices.map((label) => (data.kind === AGE_ASK_KIND ? { label, icon: "id-card" as const } : { label })),
            },
          });
        } else {
          nodes.push({ type: "part", key, part });
        }
        return;
      }
      case "data-block":
        if (ANSWER_KINDS.has(part.data.kind)) hasAnswerContent = true;
        nodes.push({ type: "block", key, block: part.data });
        return;
      case "data-guidance":
      case "data-intent":
        return;
      default:
        nodes.push({ type: "part", key, part });
    }
  });

  if (complete && answer && !notFound && !serverActions && hasAnswerContent) {
    nodes.push({ type: "block", key: `${message.id}-actions`, block: { kind: "actions" } });
  }
  return nodes;
}
