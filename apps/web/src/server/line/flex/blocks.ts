import type { BlockData, Place } from "@/components/blocks/types";
import th from "@/messages/th.json";
import basics from "@/messages/blocks/basics.th.json";
import flow from "@/messages/blocks/flow.th.json";
import places from "@/messages/blocks/places.th.json";
import type { FlexComponent, LineAction } from "../types";
import { actionButton, box, bubble, dot, separator, txt, uriButton } from "./kit";
import { clamp } from "./limits";
import { markdownToFlex, paginate, thaiDate } from "./markdown";
import { MAX_ITEMS, MAX_LINE, MAX_TITLE, capped, labelValueRow, nonEmpty, note, pill, row, safeUri, stack, title } from "./shared";
import { COLOR } from "./tokens";

const MAX_BODY = 600;
const MAX_TEXT = 1800;
const MAX_LABEL = 20;
const MAX_PLAIN = 2000;
const MOCK_TAG = "จำลอง";
const EMPTY_PLAIN = "ไม่มีข้อมูลที่จะแสดง";

type Of<K extends BlockData["kind"]> = Extract<BlockData, { kind: K }>;
type Bubbles = FlexComponent[] | null;

// ── shared helpers ──────────────────────────────────────────────────────────

/** The dialable leading part of a phone string: optional "+", then digits; stops at the first other character (so "ต่อ 5" is never dialled). */
export function dialable(raw: string): string | null {
  const lead = /^\s*(\+?[\d\s\-.()]*)/.exec(raw)?.[1] ?? "";
  const digits = lead.replace(/\D/g, "");
  if (digits.length < 3) return null;
  return lead.startsWith("+") ? `+${digits}` : digits;
}
const telUri = (number: string): string | undefined => {
  const d = dialable(number);
  return d && safeUri(`tel:${d}`) ? `tel:${d}` : undefined;
};


const telButton = (label: string, uri: string, o: { color?: string } = {}) =>
  uriButton(clamp(label, MAX_LABEL), uri, { primary: true, ...(o.color ? { color: o.color } : {}) });

// ── cards ───────────────────────────────────────────────────────────────────

function textBubbles(b: Of<"text">): Bubbles {
  const pages = paginate(b.text, MAX_TEXT)
    .map((p) => p.trim())
    .filter(Boolean)
    .slice(0, MAX_ITEMS);
  return pages.length ? pages.map((p) => bubble({ body: markdownToFlex(p) })) : null;
}

function emergency(b: Of<"emergency">): Bubbles {
  const { shown, more } = capped(b.lines);
  if (shown.length === 0) return null;
  const body: FlexComponent[] = [txt(flow.emergencyTitle, { size: "lg", weight: "bold", color: COLOR.destructive })];
  for (const l of shown) {
    const uri = telUri(l.number);
    const call = uri ? [telButton(`โทร ${dialable(l.number)}`, uri, { color: COLOR.destructive })] : [];
    body.push(box("vertical", [txt(clamp(l.number.trim(), 40), { size: "lg", weight: "bold" }), txt(clamp(l.text, MAX_LINE)), ...call], { spacing: "sm" }));
  }
  body.push(...more, txt(clamp(b.reassure?.trim() || flow.emergencyStay, MAX_LINE)));
  return [bubble({ tone: "danger", body })];
}

function hotline(b: Of<"hotline">): Bubbles {
  const body = [title(b.name), txt(clamp(b.number, MAX_LABEL), { size: "xl", weight: "bold", color: COLOR.primary })];
  if (nonEmpty(b.intro)) body.push(note(b.intro));
  const uri = telUri(b.number);
  return [bubble({ body, footer: uri ? [telButton(`${flow.hotlineCall} ${dialable(b.number)}`, uri)] : [] })];
}

function privacyGuard(b: Of<"privacy-guard">): Bubbles {
  const notice = nonEmpty(b.notice) ? clamp(b.notice.trim(), MAX_LINE) : flow.privacyNotice;
  const inner = box("vertical", [txt(notice, { color: COLOR.primary })], { background: COLOR.accent, padding: "md", cornerRadius: "md" });
  return [bubble({ body: [inner] })];
}

/** Text-only: LINE accepts the `location` action only as a quick reply, never inside Flex. Task 9 attaches it. */
function locationRequest(b: Of<"location-request">): Bubbles {
  const hint = nonEmpty(b.districtPlaceholder) ? b.districtPlaceholder : places.location.districtPlaceholder;
  const body = [
    title(places.location.title),
    txt(`กดปุ่ม “ส่งตำแหน่ง” ด้านล่าง หรือ${places.location.typeDistrict} ${clamp(hint.trim(), 40)}`),
    note(places.location.oneTime),
  ];
  return [bubble({ body })];
}

function callout(b: Of<"callout">): Bubbles {
  if (!nonEmpty(b.text)) return null;
  const color = { warning: COLOR.warning, info: COLOR.info, success: COLOR.primary }[b.tone] ?? COLOR.info;
  const content = [txt(basics.tone[b.tone] ?? basics.tone.info, { size: "sm", weight: "bold", color }), txt(clamp(b.text.trim(), MAX_TEXT))];
  if (b.tone === "success") {
    return [bubble({ body: [box("vertical", content, { spacing: "xs", background: COLOR.accent, padding: "md", cornerRadius: "md" })] })];
  }
  return [bubble({ tone: b.tone, body: content })];
}

function badge(n: number): FlexComponent {
  return {
    ...box("vertical", [txt(String(n), { size: "sm", weight: "bold", color: COLOR.white, flex: 0 })], { background: COLOR.primary, cornerRadius: "xxl" }),
    width: "28px",
    height: "28px",
    flex: 0,
    justifyContent: "center",
    alignItems: "center",
  };
}

function steps(b: Of<"steps">): Bubbles {
  const { shown, more } = capped(b.steps);
  if (shown.length === 0) return null;
  const numbered = b.numbered !== false;
  const rows = shown.map((s, i) => {
    const col = box("vertical", [title(s.title, { size: "md" }), ...(nonEmpty(s.detail) ? [note(s.detail)] : [])], { spacing: "xs" });
    return numbered ? box("horizontal", [badge(i + 1), { ...col, flex: 1 }], { spacing: "md" }) : col;
  });
  return [bubble({ body: [txt(basics.stepsLabel, { weight: "bold", color: COLOR.primary }), ...stack(rows), ...more] })];
}

function checklist(b: Of<"checklist">): Bubbles {
  const { shown, more } = capped(b.items.filter(nonEmpty));
  if (shown.length === 0) return null;
  const check: FlexComponent = { ...box("vertical", [], { cornerRadius: "sm" }), width: "18px", height: "18px", borderWidth: "2px", borderColor: COLOR.primary, flex: 0 };
  const rows = shown.map((item) => row([check, { ...txt(clamp(item.trim(), MAX_LINE)), flex: 1 }]));
  return [bubble({ body: [title(nonEmpty(b.title) ? b.title : basics.checklistTitle), ...rows, ...more] })];
}

function table(b: Of<"table">): Bubbles {
  const { shown, more } = capped(b.rows);
  if (shown.length === 0) return null;
  const head = b.headers ? [labelValueRow(b.headers[0], b.headers[1], { bold: true, color: COLOR.muted })] : [];
  const rows = shown.map((r, i) => (i === b.highlight ? labelValueRow(r.label, r.value, { bold: true, color: COLOR.primary, background: COLOR.accent }) : labelValueRow(r.label, r.value)));
  return [bubble({ body: [...head, ...stack(rows), ...more] })];
}

function fees(b: Of<"fees">): Bubbles {
  const { shown, more } = capped(b.rows);
  const total = labelValueRow(b.total.label, b.total.value, { bold: true, color: COLOR.primary, background: COLOR.accent });
  return [bubble({ body: [...stack(shown.map((r) => labelValueRow(r.label, r.value))), ...more, ...(shown.length ? [separator()] : []), total] })];
}

function deadline(b: Of<"deadline">): Bubbles {
  const n = b.daysLeft;
  const finite = Number.isFinite(n);
  const left = !finite ? "" : n > 0 ? basics.daysLeft.replace("{n}", String(n)) : n === 0 ? basics.dueToday : basics.overdue.replace("{n}", String(-n));
  const overdue = finite && n < 0;
  const tone = overdue ? COLOR.destructive : COLOR.primary;
  const body = [title(b.label), txt(clamp(thaiDate(b.dateIso), MAX_TITLE), { size: "xl", weight: "bold", color: tone })];
  if (left) body.push(txt(left, { weight: "bold", color: tone }));
  if (nonEmpty(b.note)) body.push(note(b.note));
  return [bubble({ tone: overdue ? "danger" : "default", body })];
}

function statusTracker(b: Of<"status-tracker">): Bubbles {
  const { shown, more } = capped(b.steps);
  if (shown.length === 0) return null;
  const current = shown.findIndex((s) => !s.done);
  const rows = shown.map((s, i) => {
    const state = s.done ? places.tracker.done : i === current ? places.tracker.current : places.tracker.todo;
    const color = s.done ? COLOR.primary : i === current ? COLOR.info : COLOR.muted;
    const info = [state, s.at, s.note].filter(nonEmpty).join(" · ");
    const col = box("vertical", [txt(clamp(s.label, MAX_LINE), { weight: s.done || i === current ? "bold" : "regular" }), note(info, color)], { spacing: "xs" });
    return box("horizontal", [{ ...dot(color), margin: "sm" }, { ...col, flex: 1 }], { spacing: "md" });
  });
  return [bubble({ body: [title(b.title), ...rows, ...more] })];
}

function expandable(b: Of<"expandable">): Bubbles {
  const { shown, more } = capped(b.sections);
  if (shown.length === 0) return null;
  const rows = shown.map((s) => box("vertical", [title(s.title, { size: "md", color: COLOR.primary }), txt(clamp(s.body.trim(), MAX_BODY))], { spacing: "xs" }));
  return [bubble({ body: [...stack(rows), ...more] })];
}

function clarifyPick(b: Of<"clarify-pick">): Bubbles {
  if (!nonEmpty(b.question)) return null;
  const { shown, more } = capped(b.options);
  const rows = shown.map((o) => box("vertical", [txt(clamp(o.label, MAX_LINE), { weight: "bold", color: COLOR.primary }), ...(nonEmpty(o.hint) ? [note(o.hint)] : [])], { spacing: "xs" }));
  return [bubble({ body: [title(b.question), ...rows, ...more, note(flow.clarifyOr)] })];
}

function uncertain(b: Of<"uncertain">): Bubbles {
  const buttons: FlexComponent[] = [];
  for (const a of b.actions ?? []) {
    if (!nonEmpty(a.label)) continue;
    const label = clamp(a.label.trim(), MAX_LABEL);
    let action: LineAction | undefined;
    if (nonEmpty(a.href) && safeUri(a.href.trim())) action = { type: "uri", label, uri: a.href.trim() };
    else if (nonEmpty(a.ask)) action = { type: "message", label, text: clamp(a.ask.trim(), MAX_LINE) };
    if (action) buttons.push(actionButton(action));
  }
  const text = nonEmpty(b.text) ? clamp(b.text.trim(), MAX_TEXT) : th.answer.notFoundBody;
  return [bubble({ tone: "info", body: [txt(flow.uncertain, { size: "lg", weight: "bold", color: COLOR.info }), txt(text)], footer: buttons.slice(0, 6) })];
}

// ── places ──────────────────────────────────────────────────────────────────

const mapsUri = (p: Place) =>
  Number.isFinite(p.lat) && Number.isFinite(p.lng) && Math.abs(p.lat!) <= 90 && Math.abs(p.lng!) <= 180
    ? `https://www.google.com/maps/search/?api=1&query=${p.lat},${p.lng}`
    : undefined;

function placeBubble(p: Place, o: { canBook?: boolean; extra?: FlexComponent[] } = {}): FlexComponent {
  const tag = p.open ? pill(places.place.open, COLOR.primary, COLOR.accent) : pill(places.place.closed, COLOR.muted, COLOR.secondary);
  const meta: FlexComponent[] = [tag];
  if (Number.isFinite(p.distanceKm) && p.distanceKm! >= 0) meta.push(txt(places.place.km.replace("{km}", p.distanceKm!.toFixed(1)), { size: "sm", color: COLOR.muted, flex: 0 }));
  if (Number.isFinite(p.travelMin) && p.travelMin! >= 0) meta.push(txt(places.place.minutes.replace("{min}", String(Math.round(p.travelMin!))), { size: "sm", color: COLOR.muted, flex: 0 }));
  const body = [title(p.name), ...(nonEmpty(p.hours) ? [txt(clamp(p.hours.trim(), MAX_LINE), { size: "sm", color: COLOR.muted })] : []), row(meta), ...(o.extra ?? [])];
  const footer: FlexComponent[] = [];
  const tel = nonEmpty(p.phone) ? telUri(p.phone) : undefined;
  if (tel) footer.push(telButton(places.place.call, tel, {}));
  const maps = mapsUri(p);
  if (maps) footer.push(uriButton(clamp(places.place.navigate, MAX_LABEL), maps));
  if (o.canBook) footer.push(actionButton({ type: "message", label: clamp(places.place.book, MAX_LABEL), text: clamp(places.place.bookAsk.replace("{name}", p.name), MAX_LINE) }));
  return bubble({ body, footer });
}

function mapList(b: Of<"map-list">): Bubbles {
  const { shown, more } = capped(b.places);
  if (shown.length === 0) return null;
  return shown.map((p, i) => placeBubble(p, { extra: i === shown.length - 1 ? more : [] }));
}

// ── dispatch ────────────────────────────────────────────────────────────────

function build(block: BlockData): Bubbles {
  switch (block.kind) {
    case "text": return textBubbles(block);
    case "emergency": return emergency(block);
    case "hotline": return hotline(block);
    case "privacy-guard": return privacyGuard(block);
    case "location-request": return locationRequest(block);
    case "callout": return callout(block);
    case "steps": return steps(block);
    case "checklist": return checklist(block);
    case "table": return table(block);
    case "fees": return fees(block);
    case "deadline": return deadline(block);
    case "status-tracker": return statusTracker(block);
    case "expandable": return expandable(block);
    case "clarify-pick": return clarifyPick(block);
    case "uncertain": return uncertain(block);
    case "map-list": return mapList(block);
    case "place-card": return [placeBubble(block.place, { canBook: block.canBook })];
    default: return null;
  }
}

const isMock = (block: BlockData) => (block as { mock?: boolean }).mock === true;

/** Flex bubbles for a block, or `null` when the kind has no card (show `blockPlainText` instead). Never an empty array. */
export function blockBubbles(block: BlockData): FlexComponent[] | null {
  const out = build(block);
  if (!out || out.length === 0) return null;
  if (!isMock(block)) return out;
  const tag = row([pill(MOCK_TAG, COLOR.muted, COLOR.secondary)]);
  return out.map((b) => {
    const body = b.body as { contents: FlexComponent[] };
    return { ...b, body: { ...body, contents: [tag, ...body.contents] } };
  });
}

// ── plain text ──────────────────────────────────────────────────────────────

const SKIP = new Set(["kind", "mock", "icon", "imageUrl", "id", "lat", "lng", "open", "format", "numbered", "highlight", "done", "tone"]);
const UNIT: Record<string, string> = {
  tempC: " °C", rainPct: "% โอกาสฝน", pm25: " µg/m³ PM2.5", waiting: " คิวรอ", waitMin: " นาที", updatedAgoMin: " นาทีก่อน",
  daysLeft: " วัน", totalMin: " นาที", busMin: " นาที", minutes: " นาที", travelMin: " นาที", distanceKm: " กม.",
};

function flatten(value: unknown, key: string, depth: number): string {
  if (typeof value === "string") return value.trim();
  if (typeof value === "number") return Number.isFinite(value) ? `${value}${UNIT[key] ?? ""}` : "";
  if (Array.isArray(value)) return value.map((v) => flatten(v, key, depth + 1)).filter(Boolean).join("\n");
  if (value && typeof value === "object") {
    const parts = Object.entries(value).filter(([k]) => !SKIP.has(k)).map(([k, v]) => flatten(v, k, depth + 1)).filter(Boolean);
    return parts.join(depth === 0 ? "\n" : " · ");
  }
  return "";
}

/** A readable Thai summary of a block's fields; never empty. */
export function blockPlainText(block: BlockData): string {
  let body = block.kind === "actions" ? "" : flatten(block, "", 0);
  if (block.kind === "sources") body = block.sources.map((x) => [x.title, x.url].filter(nonEmpty).join("\n")).join("\n\n");
  if (!body && block.kind === "offline") body = `${flow.offlineTitle}\n${flow.offlineDefault}`;
  if (!body && block.kind === "map-list") body = places.map.empty;
  const text = clamp(body.trim() || EMPTY_PLAIN, MAX_PLAIN);
  return isMock(block) ? `[${MOCK_TAG}] ${text}` : text;
}
