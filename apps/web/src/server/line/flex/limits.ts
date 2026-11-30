import type { LineMessage, QuickReply } from "../types";

const MAX_MESSAGES = 5;
/**
 * LINE limits Flex JSON by size in KB (a bubble 30 KB, a carousel 50 KB): bytes as sent, UTF-8, where Thai
 * is 3 bytes a character. The margin covers the docs not saying whether a KB is 1000 or 1024 bytes.
 */
export const MAX_BUBBLE_BYTES = 28_000;
export const MAX_CAROUSEL_BYTES = 45_000;
const MAX_BUBBLES = 12;
const MAX_QUICK_REPLIES = 13;
const MAX_LABEL = 20;
const MAX_ACTION_TEXT = 300;
const MAX_ALT = 400;

/** Truncates to `max` characters (code points), the last being "…" when cut. */
export function clamp(text: string, max: number): string {
  const chars = Array.from(text);
  if (chars.length <= max) return text;
  return chars.slice(0, Math.max(0, max - 1)).join("") + "…";
}

/** Size of `value` as JSON in UTF-8 bytes, the unit of LINE's Flex limits. */
export function jsonBytes(value: unknown): number {
  return Buffer.byteLength(JSON.stringify(value), "utf8");
}

export function altTextOf(text: string): string {
  const oneLine = text.replace(/\s+/g, " ").trim();
  return oneLine ? clamp(oneLine, MAX_ALT) : "ข้อความใหม่";
}

export function quickReplyOf(texts: string[]): QuickReply | undefined {
  const items = texts.slice(0, MAX_QUICK_REPLIES).map((t) => ({
    type: "action" as const,
    action: {
      type: "message" as const,
      label: clamp(t, MAX_LABEL),
      text: clamp(t, MAX_ACTION_TEXT),
    },
  }));
  return items.length > 0 ? { items } : undefined;
}

function fitFlex(message: LineMessage): LineMessage {
  if (message.type !== "flex" || message.contents.type !== "carousel") return message;
  const all = message.contents.contents;
  if (!Array.isArray(all)) return message;
  let n = Math.min(all.length, MAX_BUBBLES);
  const build = (count: number): LineMessage => ({
    ...message,
    contents: { ...message.contents, contents: all.slice(0, count) },
  });
  let out = n === all.length ? message : build(n);
  while (jsonBytes(out) > MAX_CAROUSEL_BYTES && n > 1) {
    n -= 1;
    out = build(n);
  }
  return out;
}

export function fitMessages(messages: LineMessage[]): LineMessage[] {
  let kept = messages.slice(0, MAX_MESSAGES);
  if (messages.length > MAX_MESSAGES) {
    const dropped = messages.slice(MAX_MESSAGES);
    const rescued = [...dropped].reverse().find((m) => m.quickReply)?.quickReply;
    const last = kept[kept.length - 1];
    if (rescued && !last.quickReply) {
      kept = [...kept.slice(0, -1), { ...last, quickReply: rescued }];
    }
  }
  return kept.map(fitFlex);
}
