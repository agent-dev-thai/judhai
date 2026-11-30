import type { SourceRef } from "@/components/blocks/types";
import type { AgencyTag } from "@/lib/chat-types";
import th from "@/messages/th.json";
import type { FlexComponent, LineAction } from "../types";
import { actionButton, box, bubble, dot, separator, txt, uriButton } from "./kit";
import { clamp } from "./limits";
import { markdownToFlex, paginate, thaiDate } from "./markdown";
import { AGENCY_DOT, COLOR } from "./tokens";

const WEB_URL = "https://bkk-aio.vercel.app/th";
const PAGE_CHARS = 1800;
const MAX_PAGES = 12;
const MAX_SOURCES = 12;
const MAX_TITLE = 120;
const MAX_DOMAIN = 60;
const MAX_LABEL = 20;
const MAX_URI = 1000;
/** Safety margin under LINE's 45 000-character Flex limit. */
const SAFE_JSON = 40_000;

const isHttp = (url: string) => /^https?:\/\/\S+$/i.test(url) && url.length <= MAX_URI;

function domainOf(url: string): string {
  try {
    return clamp(new URL(url).hostname.replace(/^www\./, ""), MAX_DOMAIN);
  } catch {
    return "";
  }
}

/** The page body; falls back to one plain text if markdown spans would push the JSON too large. */
function bodyOf(text: string, extra: FlexComponent[] = []): FlexComponent[] {
  const rich = [...extra, ...markdownToFlex(text)];
  return JSON.stringify(rich).length > SAFE_JSON ? [...extra, txt(text)] : rich;
}

function pageHeader(agency: { name: string; tag?: AgencyTag } | undefined, suffix: string): FlexComponent | undefined {
  const parts: FlexComponent[] = [];
  if (agency) {
    parts.push(dot(AGENCY_DOT[agency.tag ?? "other"]));
    parts.push(txt(`จาก ${clamp(agency.name, MAX_TITLE)}`, { size: "sm", weight: "bold", color: COLOR.muted, flex: 1 }));
  }
  if (suffix) parts.push(txt(suffix, { size: "sm", color: COLOR.muted, flex: 0 }));
  if (parts.length === 0) return undefined;
  return { ...box("horizontal", parts, { spacing: "sm", padding: "lg" }), alignItems: "center" };
}

/** Shared paging: pages of at most 1800 chars, at most 12 bubbles, "ดูต่อบนเว็บ" on the 12th when more remain. */
function pagedBubbles(
  text: string,
  build: (page: string, ctx: { suffix: string; isLast: boolean; footer: FlexComponent[] }) => FlexComponent,
): FlexComponent[] {
  const all = paginate(text, PAGE_CHARS)
    .map((p) => p.trim())
    .filter((p) => p !== "");
  const pages = all.slice(0, MAX_PAGES);
  return pages.map((page, i) => {
    const isLast = i === pages.length - 1;
    const overflow = isLast && all.length > MAX_PAGES;
    return build(page, {
      suffix: all.length > 1 ? `(${i + 1}/${all.length})` : "",
      isLast,
      footer: overflow ? [uriButton(clamp("ดูต่อบนเว็บ", MAX_LABEL), WEB_URL, { primary: true })] : [],
    });
  });
}

export function answerTextBubbles(text: string, o: { agency?: { name: string; tag?: AgencyTag } }): FlexComponent[] {
  return pagedBubbles(text, (page, { suffix, footer }) =>
    bubble({ header: pageHeader(o.agency, suffix), body: bodyOf(page), footer }),
  );
}

function sourceRow(s: SourceRef, index: number, numbered: boolean): FlexComponent {
  const who = s.agency?.trim() ? clamp(s.agency.trim(), MAX_DOMAIN) : domainOf(s.url);
  const info: FlexComponent[] = [txt(clamp(s.title.trim() || domainOf(s.url) || s.url, MAX_TITLE), { weight: "bold" })];
  if (who) info.push(txt(who, { size: "sm", color: COLOR.muted }));
  if (isHttp(s.url)) info.push(uriButton("เปิดแหล่งข้อมูล", s.url));
  const col = box("vertical", info, { spacing: "xs" });
  if (!numbered) return col;
  const n = clamp(s.id?.trim() || String(index + 1), 4);
  return box("horizontal", [txt(n, { weight: "bold", color: COLOR.primary, flex: 0 }), { ...col, flex: 1 }], { spacing: "md" });
}

export function sourcesBubble(
  sources: SourceRef[],
  o: { numbered: boolean; asOf?: string | null; stale?: boolean; translated?: boolean; /** Replaces "ใช้ N แหล่งข้อมูล". */ title?: string },
): FlexComponent {
  const shown = sources.slice(0, MAX_SOURCES);
  const heading = o.title?.trim() || th.answer.sources.replace(/\{count[^}]*\}/, String(sources.length));
  const body: FlexComponent[] = [txt(clamp(heading, MAX_TITLE), { weight: "bold", color: COLOR.primary })];
  shown.forEach((s, i) => {
    body.push(separator(), sourceRow(s, i, o.numbered));
  });
  if (sources.length > shown.length) {
    body.push(txt(`และอีก ${sources.length - shown.length} แหล่ง`, { size: "sm", color: COLOR.muted }));
  }
  const footer: FlexComponent[] = [];
  if (o.asOf) {
    footer.push(txt(th.answer.asOf.replace(/<date>.*?<\/date>/, thaiDate(o.asOf)), { size: "sm", color: COLOR.muted }));
  }
  if (o.stale) footer.push(txt(th.answer.stale, { size: "sm", weight: "bold", color: COLOR.warning }));
  if (o.translated) footer.push(txt(th.answer.translated, { size: "sm", color: COLOR.muted }));
  return bubble({ body, footer });
}

function guidancePage(page: string, suffix: string, isLast: boolean, extraFooter: FlexComponent[]): FlexComponent {
  const title = box(
    "horizontal",
    [
      txt(th.answer.generalTitle, { size: "lg", weight: "bold", color: COLOR.warning, flex: 1 }),
      ...(suffix ? [txt(suffix, { size: "sm", color: COLOR.warning, flex: 0 })] : []),
    ],
    { spacing: "sm" },
  );
  const header = box("vertical", [title, txt(th.answer.generalNote, { size: "sm", color: COLOR.warning })], {
    spacing: "xs",
    padding: "lg",
    background: COLOR.warningSoft,
  });
  const body = bodyOf(page);
  const footer = [
    ...(isLast ? [txt(th.answer.generalBody, { size: "sm", weight: "bold", color: COLOR.warning })] : []),
    ...extraFooter,
  ];
  return bubble({ tone: "warning", header, body: body.length > 0 ? body : [txt(th.answer.generalNote)], footer });
}

/**
 * General AI guidance as warning-toned bubbles, never mixed with cited answer text. Every page carries the
 * title and note; the `generalBody` footer sits on the last bubble. The composer (Task 9) uses this.
 */
export function guidanceBubbles(text: string): FlexComponent[] {
  return pagedBubbles(text, (page, { suffix, isLast, footer }) => guidancePage(page, suffix, isLast, footer));
}

/** One guidance page, clamped to 1800 characters. Prefer `guidanceBubbles` for model text of unknown length. */
export function guidanceBubble(text: string): FlexComponent {
  return guidancePage(clamp(text.trim(), PAGE_CHARS), "", true, []);
}

export function uncertainBubble(text: string, actions: { label: string; href?: string; ask?: string }[]): FlexComponent {
  const buttons: FlexComponent[] = [];
  for (const a of actions) {
    const label = clamp(a.label.trim(), MAX_LABEL);
    if (!a.label.trim()) continue;
    let action: LineAction | undefined;
    if (a.href && isHttp(a.href)) action = { type: "uri", label, uri: a.href };
    else if (a.ask?.trim()) action = { type: "message", label, text: clamp(a.ask.trim(), 300) };
    if (action) buttons.push(actionButton(action));
  }
  const head = [txt(th.answer.notFound, { size: "lg", weight: "bold" })];
  const message = text.trim() ? clamp(text.trim(), PAGE_CHARS) : th.answer.notFoundBody;
  return bubble({ tone: "info", body: bodyOf(message, head), footer: buttons.slice(0, 6) });
}
