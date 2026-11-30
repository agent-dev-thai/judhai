/**
 * The answer-block catalogue from the ถามรัฐ design kit (boards C·0–C·8), C01–C38.
 * One chat part, `data-block`, carries one `BlockData`; the renderer switches on `kind`.
 * Strings are already in the user's language (the model writes them); fixed UI labels come from
 * the `blocks.*` message namespaces. Anything the design marks as sample data sets `mock: true`.
 */

import type { SourceType } from "@/lib/chat-types";

export type { SourceType };

export type Tone = "warning" | "info" | "success";

export type Place = {
  id: string;
  name: string;
  /** Plain-language opening line, e.g. "ถึง 20:00 · เปิดเสาร์–อาทิตย์". */
  hours: string;
  open: boolean;
  /** Straight-line or route distance in km, when the user's position is known. */
  distanceKm?: number;
  agency?: string;
  phone?: string;
  /** Minutes by the suggested route. */
  travelMin?: number;
  lat?: number;
  lng?: number;
};

export type SourceRef = {
  title: string;
  url: string;
  agency?: string;
  checkedAt?: string;
  /** The number in the answer's [n] marker. */
  id?: string;
  /** Who runs the site (decision 18); labelled on the chip. Absent for sources without a citation. */
  sourceType?: SourceType;
};

export type TransitLeg = {
  mode: "walk" | "bts" | "mrt" | "bus" | "boat";
  title: string;
  detail?: string;
  minutes: number;
};

export type BlockData =
  // ── C01–C06 basics ──
  | { kind: "text"; text: string } // C01
  | { kind: "steps"; steps: { title: string; detail?: string }[]; /** false: a plain list of bold titles, no numbers (benefit lists). */ numbered?: boolean } // C02
  | { kind: "checklist"; title?: string; items: string[] } // C03
  | { kind: "callout"; tone: Tone; text: string } // C04
  | { kind: "sources"; sources: SourceRef[]; /** Show each source's [n] number so chips match the inline markers. */ numbered?: boolean } // C05
  | { kind: "actions"; actions?: ("copy" | "like" | "dislike" | "listen" | "share")[] } // C06
  // ── C07–C10 places ──
  | { kind: "location-request"; districtPlaceholder?: string } // C07
  | { kind: "map-list"; places: Place[]; /** The places take bookings: the selected one's detail shows the book tile. */ canBook?: boolean } // C08
  | { kind: "place-card"; place: Place; canBook?: boolean } // C09
  | { kind: "live-queue"; office: string; waiting: number; waitMin: number; updatedAgoMin: number; mock?: boolean } // C10
  // ── C11–C14 numbers ──
  | { kind: "eligibility"; label: string; amount: string; unit: string; note?: string } // C11
  | { kind: "table"; headers?: [string, string]; rows: { label: string; value: string }[]; highlight?: number } // C12
  | { kind: "fees"; rows: { label: string; value: string }[]; total: { label: string; value: string } } // C13
  | { kind: "deadline"; dateIso: string; label: string; daysLeft: number; note?: string } // C14
  // ── C15–C18 live ──
  | { kind: "weather"; area: string; when: string; tempC: number; summary: string; rainPct: number; bestWindow?: string; source: string; /** false: not a Thai government source, so no "checked" shield. */ official?: boolean; mock?: boolean } // C15
  | { kind: "air-quality"; pm25: number; summary: string; advice: string; week?: { day: string; pm25: number }[]; source: string; official?: boolean; mock?: boolean } // C16
  | { kind: "city-alert"; title: string; detail: string; updatedAt: string; source: string } // C17
  | { kind: "status-tracker"; title: string; steps: { label: string; at?: string; note?: string; done: boolean }[] } // C18
  // ── C19–C24 interact ──
  | { kind: "quick-replies"; options: string[] } // C19
  | { kind: "choice-picker"; question: string; why?: string; options: string[] } // C20
  | { kind: "booking"; office: string; dayLabel: string; slots: string[]; mock?: boolean } // C21
  | { kind: "document"; title: string; meta: string; url: string; format?: "PDF" | "DOC" } // C22
  | { kind: "handoff"; domain: string; title: string; subtitle?: string; url: string; warning?: string; buttonLabel?: string } // C23
  | { kind: "hotline"; name: string; number: string; intro?: string } // C24
  // ── C25–C28 system states ──
  | { kind: "searching"; steps: { label: string; done: boolean }[] } // C25
  | { kind: "uncertain"; text: string; actions?: { label: string; href?: string; ask?: string }[] } // C26
  | { kind: "privacy-guard"; original: string; text: string; notice?: string } // C27
  | { kind: "offline"; text?: string } // C28
  // ── C29–C34 key cases ──
  | { kind: "doc-reader"; question: string; fields: { label: string; value: string }[]; mock?: boolean; imageUrl?: string; /** false: the photo is already in the reader's own message above, so no preview is drawn. */ photo?: false } // C29
  | { kind: "emergency"; lines: { number: string; text: string }[]; reassure?: string } // C30
  | { kind: "not-eligible"; title: string; reason: string; alternatives: string[]; actions?: { label: string; ask?: string; icon?: "calendar" | "heart" | "card" }[] } // C31
  | { kind: "clarify-pick"; question: string; options: { label: string; hint?: string; icon?: "id-card" | "heart" | "receipt" | "home" }[] } // C32
  | { kind: "consent"; to: string; purpose: string; fields: string[]; note?: string } // C33
  | { kind: "takeaway"; title: string; rows: { label: string; value: string }[]; qr?: string } // C34
  // ── C35–C38 easier use ──
  | { kind: "transit"; destination: string; totalMin: number; legs: TransitLeg[]; busMin?: number; mock?: boolean } // C35
  | { kind: "visual-guide"; title?: string; steps: { text: string; imageUrl?: string }[] } // C36
  | { kind: "safe-payment"; title: string; channels: string[]; official?: { domain: string }; warning: string } // C37
  | { kind: "expandable"; sections: { title: string; body: string }[] }; // C38

export type BlockKind = BlockData["kind"];
