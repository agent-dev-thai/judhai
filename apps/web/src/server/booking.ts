/**
 * The simulated queue booking (C21 booking → C33 consent → C04 callout), started by the place card's
 * "จองคิว" tile. Each step is a fixed reply to the chat's own button text, read from the recent user turns,
 * so it needs no model call and works on every front door that sends that text (web, map screen, LINE).
 * Nothing is booked, asked for, stored or sent: the replies say so. Pure functions; no logging.
 */
import type { InferUIMessageChunk } from "ai";

import type { BlockData } from "@/components/blocks/types";
import type { ChatMessage } from "@/lib/chat-types";
import { OFFICES } from "@/lib/offices-data";
import type { Office } from "@/lib/offices";
import type { Turn } from "@/server/llm";

type Locale = "th" | "en";
type Chunk = InferUIMessageChunk<ChatMessage>;
type Window = { open: number; close: number };

/** The first hour after opening is left for walk-ins and the last hour before closing is not offered. */
const LEAD_MIN = 60;
const STEP_MIN = 30;
const MORNING_END = 12 * 60;
const AFTERNOON_START = 13 * 60 + 30;
const SLOT_COUNT = 4;

const hhmm = (minutes: number) =>
  `${String(Math.floor(minutes / 60)).padStart(2, "0")}:${String(minutes % 60).padStart(2, "0")}`;

/**
 * Up to four start times inside the office's opening windows for one day: two in the morning and two
 * after lunch (as in the design's 09:30, 10:00, 13:30, 14:00), each at least an hour after opening and
 * an hour before closing, on the half hour. Filled from the remaining times when a half is short.
 */
export function bookingSlots(windows: Window[]): string[] {
  const candidates: number[] = [];
  for (const window of [...windows].sort((a, b) => a.open - b.open)) {
    const first = Math.ceil((window.open + LEAD_MIN) / STEP_MIN) * STEP_MIN;
    for (let t = first; t <= window.close - LEAD_MIN; t += STEP_MIN) {
      candidates.push(t);
    }
  }
  const morning = candidates.filter((t) => t < MORNING_END).slice(0, 2);
  const afternoon = candidates.filter((t) => t >= AFTERNOON_START).slice(0, 2);
  const picked = new Set([...morning, ...afternoon]);
  for (const t of candidates) {
    if (picked.size >= SLOT_COUNT) break;
    picked.add(t);
  }
  return [...picked].sort((a, b) => a - b).map(hhmm);
}

/** Bangkok midnight-based day `offset` days from `now`, as a Date at noon Bangkok time (safe for formatting). */
function bangkokDay(now: Date, offset: number): Date {
  const local = new Date(now.getTime() + 7 * 3_600_000);
  return new Date(Date.UTC(local.getUTCFullYear(), local.getUTCMonth(), local.getUTCDate() + offset, 5));
}

/**
 * The next day after today on which the office opens (public holidays are not known), with its slots.
 * Null when the schedule has no open day.
 */
export function nextWorkingDay(office: Pick<Office, "schedule">, now: Date): { date: Date; tomorrow: boolean; slots: string[] } | null {
  for (let offset = 1; offset <= 7; offset++) {
    const date = bangkokDay(now, offset);
    const day = new Date(date.getTime() + 7 * 3_600_000).getUTCDay();
    const windows = office.schedule.filter((slot) => slot.days.includes(day));
    const slots = bookingSlots(windows);
    if (slots.length > 0) {
      return { date, tomorrow: offset === 1, slots };
    }
  }
  return null;
}

// The texts the web chat, the map screen and LINE send for each step (messages/blocks/*.json:
// places.place.bookAsk, flow.bookingConfirm, flow.consentYes, flow.consentNo).
const BOOK_ASK = /^(?:อยากจองคิวที่\s*|I'd like to book a queue slot at\s+)(.+)$/i;
const CONFIRM = /^(?:ยืนยันคิว\s*|Confirm\s+)(\d{1,2})[:.](\d{2})(?:\s+slot)?$/i;
const CONSENT_YES = /^(?:ยินยอมและส่ง|Agree and send)$/i;
const CONSENT_NO = /^(?:ไม่ส่ง|Don't send)$/i;

/** The office a "book at …" message names: its full Thai or English name, or the district's name in it. */
export function bookedOffice(message: string, offices: Office[] = OFFICES): Office | null {
  const match = BOOK_ASK.exec(message.trim());
  if (!match) return null;
  const name = match[1].trim().toLowerCase();
  const exact = offices.find((office) => office.name_th === match[1].trim() || office.name_en.toLowerCase() === name);
  if (exact) return exact;
  const short = (office: Office) => [
    office.name_th.replace(/^สำนักงานเขต/, ""),
    office.name_en.replace(/ district office$/i, "").replace(/^district office of /i, "").toLowerCase(),
  ];
  // Longest name first, so a shorter district name inside a longer one does not win.
  return (
    [...offices]
      .sort((a, b) => b.name_th.length - a.name_th.length)
      .find((office) => short(office).some((part) => part.length > 1 && name.includes(part.toLowerCase()))) ?? null
  );
}

export type BookingStep =
  | { step: "pick"; office: Office }
  | { step: "consent"; office: Office; slot: string }
  | { step: "done"; office: Office; slot: string; agreed: boolean };

function confirmedSlot(message: string | undefined): string | null {
  const match = message ? CONFIRM.exec(message.trim()) : null;
  return match ? `${match[1].padStart(2, "0")}:${match[2]}` : null;
}

/**
 * Where the message stands in the booking flow, from it and the user turns before it, or null when it is
 * not a booking step. A time that is not one of the office's offered slots is not a step.
 */
export function bookingStep(history: Turn[], message: string, now: Date, offices: Office[] = OFFICES): BookingStep | null {
  const asked = history.filter((turn) => turn.role === "user").map((turn) => turn.content.trim());
  const office = bookedOffice(message, offices);
  if (office) {
    return nextWorkingDay(office, now) ? { step: "pick", office } : null;
  }
  const offered = (target: Office, slot: string | null) => slot !== null && (nextWorkingDay(target, now)?.slots.includes(slot) ?? false);
  const slot = confirmedSlot(message);
  const before = asked.at(-1) ? bookedOffice(asked.at(-1) as string, offices) : null;
  if (slot && before && offered(before, slot)) {
    return { step: "consent", office: before, slot };
  }
  const agreed = CONSENT_YES.test(message.trim());
  if (agreed || CONSENT_NO.test(message.trim())) {
    const chosen = confirmedSlot(asked.at(-1));
    const start = asked.at(-2) ? bookedOffice(asked.at(-2) as string, offices) : null;
    if (start && chosen && offered(start, chosen)) {
      return { step: "done", office: start, slot: chosen, agreed };
    }
  }
  return null;
}

const DAY = { th: "th-TH", en: "en-GB" } as const;

function dayText(date: Date, locale: Locale): string {
  return new Intl.DateTimeFormat(DAY[locale], { weekday: "long", day: "numeric", month: "short", timeZone: "Asia/Bangkok" }).format(date);
}

const COPY = {
  th: {
    tomorrow: "พรุ่งนี้",
    pick: (office: string, day: string) =>
      `เลือกเวลาที่สะดวก ${day} ในเวลาทำการของ${office} การจองนี้เป็นการจำลอง ยังไม่ได้เชื่อมกับระบบจองคิวของเขต`,
    consentIntro: (day: string, slot: string) =>
      `เวลา ${slot} ${day} ก่อนส่งคำขอจอง ดูให้แน่ใจว่าจะส่งข้อมูลอะไร ให้ใคร และเพื่ออะไร`,
    purpose: (day: string, slot: string) => `จองคิว ${day} เวลา ${slot}`,
    fields: ["ชื่อ–นามสกุล", "เบอร์โทรศัพท์", "เรื่องที่จะไปติดต่อ"],
    note: "นี่เป็นการจำลอง: ถ้าจองจริง ระบบของเขตจะขอข้อมูลเหล่านี้ ที่นี่จะไม่ขอ ไม่เก็บ และไม่ส่งข้อมูลของคุณ",
    done: (office: string, day: string, slot: string, phone?: string) =>
      `จองคิวแล้ว (จำลอง): ${office} ${day} เวลา ${slot} นี่เป็นการจำลอง ยังไม่ได้จองกับสำนักงานเขตจริง และไม่มีข้อมูลใดถูกส่งออกไป ถ้าจะจองจริง ใช้ระบบจองคิว BMA Q ของกรุงเทพมหานคร${phone ? ` หรือโทร ${phone}` : ""}`,
    declined: (office: string) => `ไม่ได้ส่งข้อมูลใด ๆ และไม่ได้จองคิว ไป${office}โดยไม่จองก็ได้ในเวลาทำการ`,
  },
  en: {
    tomorrow: "Tomorrow",
    pick: (office: string, day: string) =>
      `Pick a time on ${day}, within ${office}'s opening hours. This booking is a simulation and is not connected to the district's queue system.`,
    consentIntro: (day: string, slot: string) =>
      `${slot} on ${day}. Before the booking request is sent, check what would be sent, to whom and why.`,
    purpose: (day: string, slot: string) => `Book a queue slot on ${day} at ${slot}`,
    fields: ["Full name", "Phone number", "What you are coming for"],
    note: "This is a simulation: a real booking would ask for these details. Here nothing is asked for, stored or sent.",
    done: (office: string, day: string, slot: string, phone?: string) =>
      `Booked (simulated): ${office}, ${day} at ${slot}. This is a simulation. Nothing was booked with the real district office and no data was sent anywhere. To book for real, use the BMA Q queue booking of the Bangkok Metropolitan Administration${phone ? ` or call ${phone}` : ""}.`,
    declined: (office: string) => `Nothing was sent and no slot was booked. You can still go to ${office} without booking during opening hours.`,
  },
} as const;

/**
 * The reply for one booking step: its parts in order, and the lines voice mode speaks first. The text
 * part keeps the turn in the history the client sends back; the final callout stands alone.
 */
export function bookingReply(
  step: BookingStep,
  locale: Locale,
  now: Date,
  newTextId: () => string,
): { chunks: Chunk[]; lines: string[] } {
  const copy = COPY[locale];
  const office = locale === "th" ? step.office.name_th : step.office.name_en;
  const next = nextWorkingDay(step.office, now);
  const day = next ? dayText(next.date, locale) : "";
  const text = (value: string): Chunk[] => {
    const id = newTextId();
    return [
      { type: "text-start", id },
      { type: "text-delta", id, delta: value },
      { type: "text-end", id },
    ];
  };
  const block = (id: string, data: BlockData): Chunk => ({ type: "data-block", id, data });

  if (step.step === "pick") {
    const intro = copy.pick(office, day);
    const booking: BlockData = {
      kind: "booking",
      office,
      dayLabel: next?.tomorrow ? copy.tomorrow : day,
      slots: next?.slots ?? [],
      mock: true,
    };
    return { chunks: [...text(intro), block("block-booking", booking)], lines: [intro] };
  }
  if (step.step === "consent") {
    const intro = copy.consentIntro(day, step.slot);
    const consent: BlockData = {
      kind: "consent",
      to: office,
      purpose: copy.purpose(day, step.slot),
      fields: [...copy.fields],
      note: copy.note,
    };
    return { chunks: [...text(intro), block("block-consent", consent)], lines: [intro] };
  }
  const message = step.agreed ? copy.done(office, day, step.slot, step.office.phone) : copy.declined(office);
  const callout: BlockData = { kind: "callout", tone: step.agreed ? "success" : "info", text: message };
  return { chunks: [block("block-booking-result", callout)], lines: [message] };
}
