import type { FlexComponent } from "../types";
import { box, separator, txt } from "./kit";
import { clamp } from "./limits";
import { COLOR } from "./tokens";

export const MAX_ITEMS = 12;
export const MAX_TITLE = 120;
export const MAX_LINE = 300;
export const MAX_URI = 1000;

export const nonEmpty = (s: string | undefined | null): s is string => typeof s === "string" && s.trim() !== "";
/** The one uri allowlist for Flex buttons: http, https and tel. */
export const safeUri = (uri: string) => /^(https?:\/\/|tel:)\S+$/i.test(uri) && uri.length <= MAX_URI;

export function capped<T>(items: T[] | undefined, max = MAX_ITEMS): { shown: T[]; more: FlexComponent[] } {
  const all = Array.isArray(items) ? items : [];
  const more = all.length > max ? [txt(`และอีก ${all.length - max} รายการ`, { size: "sm", color: COLOR.muted })] : [];
  return { shown: all.slice(0, max), more };
}

export const title = (s: string, o: { color?: string; size?: "md" | "lg" | "xl" } = {}) =>
  txt(clamp(s.trim(), MAX_TITLE), { size: o.size ?? "lg", weight: "bold", ...(o.color ? { color: o.color } : {}) });
export const note = (s: string, color: string = COLOR.muted) => txt(clamp(s.trim(), MAX_LINE), { size: "sm", color });
export const pill = (s: string, color: string, background: string): FlexComponent => ({
  ...box("vertical", [txt(s, { size: "sm", weight: "bold", color })], { background, cornerRadius: "md", padding: "sm" }),
  flex: 0,
});
export const row = (parts: FlexComponent[]): FlexComponent => ({ ...box("horizontal", parts, { spacing: "md" }), alignItems: "center" });

/** Pills never sit more than two to a row (Flex boxes do not wrap, so a third would clip on a phone). */
export function pillRows(pills: FlexComponent[]): FlexComponent {
  const rows: FlexComponent[] = [];
  for (let i = 0; i < pills.length; i += 2) rows.push(box("horizontal", pills.slice(i, i + 2), { spacing: "sm" }));
  return box("vertical", rows, { spacing: "sm" });
}

/** The shared "label … value" row used by table and fees. */
export function labelValueRow(label: string, value: string, o: { bold?: boolean; color?: string; background?: string } = {}): FlexComponent {
  const parts = [
    txt(clamp(label, MAX_LINE), { weight: o.bold ? "bold" : "regular", color: o.color, flex: 3 }),
    { ...txt(clamp(value, MAX_LINE), { weight: "bold", color: o.color ?? COLOR.foreground, flex: 2 }), align: "end" },
  ];
  return box("horizontal", parts, { spacing: "md", ...(o.background ? { background: o.background, padding: "md", cornerRadius: "md" } : {}) });
}

export function stack(rows: FlexComponent[]): FlexComponent[] {
  return rows.flatMap((r, i) => (i === 0 ? [r] : [separator(), r]));
}
