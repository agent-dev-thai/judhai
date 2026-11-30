import type { FlexComponent } from "../types";
import { COLOR } from "./tokens";

type Span = { type: "span"; text: string; weight?: "bold" };

const INLINE = /\*\*(.+?)\*\*|__(.+?)__|\[([^\]\n]+)\]\((https?:\/\/[^)\s]+)\)/g;

/** Splits one line into spans. Unclosed markers stay as literal text; `[n]` markers are untouched. */
function inline(line: string, forceBold: boolean): Span[] {
  const out: Span[] = [];
  const push = (text: string, bold: boolean) => {
    if (!text) return;
    const weight = bold || forceBold ? ("bold" as const) : undefined;
    const last = out[out.length - 1];
    if (last && last.weight === weight) last.text += text;
    else out.push({ type: "span", text, ...(weight ? { weight } : {}) });
  };
  let at = 0;
  for (const m of line.matchAll(INLINE)) {
    push(line.slice(at, m.index), false);
    if (m[3] !== undefined) push(m[3], false);
    else push(m[1] ?? m[2], true);
    at = m.index + m[0].length;
  }
  push(line.slice(at), false);
  return out;
}

function lineSpans(line: string): Span[] {
  const heading = /^\s{0,3}#{1,6}\s+(.*)$/.exec(line);
  if (heading) return inline(heading[1].trim(), true);
  const item = /^\s*[-*•]\s+(.*)$/.exec(line);
  if (item) return inline(`• ${item[1]}`, false);
  return inline(line.trim(), false);
}

/** Markdown from the model → LINE Flex text components, one per paragraph. */
export function markdownToFlex(text: string): FlexComponent[] {
  const paragraphs = text.replace(/\r\n?/g, "\n").split(/\n\s*\n/);
  const out: FlexComponent[] = [];
  for (const p of paragraphs) {
    const lines = p.split("\n").filter((l) => l.trim() !== "");
    if (lines.length === 0) continue;
    const spans: Span[] = [];
    lines.forEach((line, i) => {
      if (i > 0) spans.push({ type: "span", text: "\n" });
      spans.push(...lineSpans(line));
    });
    const merged = spans.reduce<Span[]>((acc, s) => {
      const last = acc[acc.length - 1];
      if (last && last.weight === s.weight) last.text += s.text;
      else acc.push({ ...s });
      return acc;
    }, []);
    if (merged.every((s) => s.text.trim() === "")) continue;
    out.push({ type: "text", size: "md", color: COLOR.foreground, wrap: true, contents: merged });
  }
  return out;
}

const len = (s: string) => Array.from(s).length;

/** Pieces that each end where a split is natural, so concatenating them gives back `text`. */
function pieces(text: string, splitter: RegExp): string[] {
  return text.match(splitter) ?? [text];
}

function hardSplit(text: string, max: number): string[] {
  const chars = Array.from(text);
  const out: string[] = [];
  for (let i = 0; i < chars.length; i += max) out.push(chars.slice(i, i + max).join(""));
  return out;
}

/**
 * Splits on paragraphs, then sentences, then a hard limit so no page exceeds `max`
 * characters (code points). Lossless: `pages.join("") === text`.
 */
export function paginate(text: string, max: number): string[] {
  if (text === "") return [];
  const units: string[] = [];
  for (const para of pieces(text, /[\s\S]+?(?:\n[ \t]*\n\s*|$)/g)) {
    if (len(para) <= max) {
      units.push(para);
      continue;
    }
    for (const sentence of pieces(para, /[\s\S]+?(?:[.!?。]+\s+|\n|$)/g)) {
      if (len(sentence) <= max) units.push(sentence);
      else units.push(...hardSplit(sentence, max));
    }
  }
  const pages: string[] = [];
  let cur = "";
  let curLen = 0;
  for (const u of units) {
    const n = len(u);
    if (curLen + n > max && cur) {
      pages.push(cur);
      cur = "";
      curLen = 0;
    }
    cur += u;
    curLen += n;
  }
  if (cur) pages.push(cur);
  return pages;
}

const MONTHS = ["ม.ค.", "ก.พ.", "มี.ค.", "เม.ย.", "พ.ค.", "มิ.ย.", "ก.ค.", "ส.ค.", "ก.ย.", "ต.ค.", "พ.ย.", "ธ.ค."];

/** "2026-11-27" → "27 พ.ย. 2569". Anything that is not an ISO date is returned unchanged. */
export function thaiDate(iso: string): string {
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(iso);
  if (!m) return iso;
  const month = Number(m[2]);
  const day = Number(m[3]);
  if (month < 1 || month > 12 || day < 1 || day > 31) return iso;
  return `${day} ${MONTHS[month - 1]} ${Number(m[1]) + 543}`;
}
