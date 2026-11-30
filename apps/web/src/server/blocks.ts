/**
 * Answer blocks the server decides on (the client derives the rest): emergency, privacy-guard,
 * location-request, hotline, quick-replies. The cards built from the answer itself are in `server/enrich.ts`. Pure functions over the user's message; nothing here
 * logs or stores message text. See docs/spec/07-frontend-reference.md § Chat architecture.
 */
import type { BlockData } from "@/components/blocks/types";
import { OFFICES } from "@/lib/offices-data";
import { distanceKm, type Office } from "@/lib/offices";
import type { Sensitive } from "@/lib/redact";

export { detectEmergency, emergencyDirectory } from "@/lib/emergency";
export { redact } from "@/lib/redact";

type Locale = "th" | "en";

// ───────────── privacy guard (C27) ─────────────

const NOTICE: Record<Locale, Record<Sensitive, string>> = {
  th: {
    id: "เราปิดบังเลขบัตรประชาชนให้แล้ว ไม่ต้องใช้เลขนี้เพื่อสอบถามข้อมูล",
    account: "เราปิดบังเลขบัญชีให้แล้ว ไม่ต้องใช้เลขนี้เพื่อสอบถามข้อมูล",
    secret: "เราปิดบังรหัสผ่านหรือ OTP ให้แล้ว ไม่ต้องใช้รหัสนี้เพื่อสอบถามข้อมูล และอย่าบอกรหัสนี้กับใคร",
  },
  en: {
    id: "We hid your ID number. You do not need it to ask a question.",
    account: "We hid your account number. You do not need it to ask a question.",
    secret: "We hid your password or OTP. You do not need it to ask a question, and never share it with anyone.",
  },
};

/** The privacy-guard block. `original` is always empty: the raw value is never sent back. */
export function privacyBlock(redacted: string, kind: Sensitive, locale: Locale): BlockData {
  return { kind: "privacy-guard", original: "", text: redacted, notice: NOTICE[locale][kind] };
}

// ───────────── location request (C07) ─────────────

const PLACE_ASK = /ใกล้ฉัน|ใกล้ผม|ใกล้บ้าน|ใกล้ที่สุด|ที่ไหน|สำนักงานเขต|ไปทำที่ไหน|ติดต่อที่ไหน|nearest|near me|nearby|where (can|do|is|to)/i;

// Done abroad or at an embassy: the reader's district changes nothing, so no place is asked for.
const ABROAD = /วีซ่า|สถานทูต|สถานกงสุล|ต่างประเทศ|visa|embassy|consulate|abroad/i;

/** True when the user wants a place, no district is known, and the district matters to the answer. */
export function wantsPlace(message: string, district: string | undefined | null): boolean {
  return !district && PLACE_ASK.test(message) && !ABROAD.test(message);
}

export function locationRequestBlock(): BlockData {
  return { kind: "location-request" };
}

// The fixed text the web chat sends when the reader shares a location or picks a district in the
// location-request block (chat.tsx onShareLocation, label `derived.locationNearby`).
const LOCATION_REPLY = /^(?:ใกล้ฉัน \(เขต(.+)\)|near me \((.+) District\))$/i;

/** The district name in a location reply ("ใกล้ฉัน (เขตบางนา)" → "บางนา"), else null. */
export function locationReplyDistrict(message: string): string | null {
  const match = LOCATION_REPLY.exec(message.trim());
  return match ? (match[1] ?? match[2]).trim() : null;
}

// ───────────── places on the map (C08 map-list, C09 place-card) ─────────────

// A "where do I go" question. Distances are never computed here: the browser sorts by the visitor's own position.
// prettier-ignore
const PLACE_QUESTION = /ไปที่ไหน|ที่ไหน|ใกล้ฉัน|ใกล้ผม|ใกล้บ้าน|จุดบริการ|ที่ทำบัตร|near me|nearest|nearby|where (do|can|should) i go|which office/i;
// Questions about another province get no Bangkok map.
const OTHER_PROVINCE = /เชียงใหม่|ภูเก็ต|ขอนแก่น|นนทบุรี|สมุทรปราการ|ปทุมธานี|ชลบุรี|พัทยา|หาดใหญ่|โคราช|นครราชสีมา|chiang mai|phuket|khon kaen|nonthaburi|pattaya/i;
const UNVERIFIED: Record<Locale, string> = {
  th: "ยังไม่ยืนยันเวลาทำการ โทรสอบถามก่อน",
  en: "Opening hours not confirmed. Call before you go.",
};
const BMA = "กรุงเทพมหานคร";

/** True when the message asks where to go (any province cue excluded). */
export function isPlaceQuestion(message: string): boolean {
  return PLACE_QUESTION.test(message) && !OTHER_PROVINCE.test(message);
}

/** Minutes from midnight and weekday (0 = Sunday) in Bangkok. */
function bangkokClock(now: Date): { day: number; minutes: number } {
  const local = new Date(now.getTime() + 7 * 3_600_000);
  return { day: local.getUTCDay(), minutes: local.getUTCHours() * 60 + local.getUTCMinutes() };
}

export function isOpenNow(office: Pick<Office, "schedule">, now: Date): boolean {
  const { day, minutes } = bangkokClock(now);
  return office.schedule.some((slot) => slot.days.includes(day) && minutes >= slot.open && minutes < slot.close);
}

/** The district's own office first, then the `n` nearest others by great-circle distance between offices. */
export function placesNear(slug: string, n: number, offices: Office[] = OFFICES): Office[] {
  const home = offices.find((office) => office.districtSlug === slug);
  if (!home) {
    return [];
  }
  const others = offices
    .filter((office) => office.id !== home.id)
    .map((office) => ({ office, km: distanceKm(home, office) }))
    .sort((a, b) => a.km - b.km)
    .slice(0, n)
    .map((entry) => entry.office);
  return [home, ...others];
}

function toPlace(office: Office, locale: Locale, now: Date) {
  const hours = locale === "th" ? office.hours_th : office.hours_en;
  return {
    id: office.id,
    name: locale === "th" ? office.name_th : office.name_en,
    hours: office.verified ? hours : `${hours} · ${UNVERIFIED[locale]}`,
    open: isOpenNow(office, now),
    agency: BMA,
    phone: office.phone,
    lat: office.lat,
    lng: office.lng,
  };
}

/** An office whose name appears in the message ("สำนักงานเขตบางนา" or "Bang Na"), for a single place card. */
function namedOffice(message: string, offices: Office[]): Office | undefined {
  const text = message.toLowerCase();
  const hits = offices.filter((office) => {
    const th = office.name_th.replace(/^สำนักงานเขต/, "").trim();
    const en = office.name_en.replace(/ district office$/i, "").replace(/^district office of /i, "").trim().toLowerCase();
    return (th.length > 1 && message.includes(th)) || (en.length > 2 && text.includes(en));
  });
  // Longest name wins, so "บางกอกน้อย" is not read as "บางกอก…" something shorter.
  return hits.sort((a, b) => b.name_th.length - a.name_th.length)[0];
}

/**
 * The map block for a place question: a place-card when one office is named, a map-list (the district's
 * office, then the nearest two) when the district is known, else null. No coordinates come from the visitor.
 */
export function placesBlock(
  message: string,
  district: string | undefined | null,
  locale: Locale,
  now: Date = new Date(),
  offices: Office[] = OFFICES,
): BlockData | null {
  if (!isPlaceQuestion(message)) {
    return null;
  }
  // A shared location names its district, but the reader asked what is near, not for that one office.
  const named = locationReplyDistrict(message) ? undefined : namedOffice(message, offices);
  // BMA district offices take advance bookings (BMA Q); the chat's booking flow is a simulation of it.
  if (named) {
    return { kind: "place-card", place: toPlace(named, locale, now), canBook: named.kind === "district-office" };
  }
  if (!district) {
    return null;
  }
  const list = placesNear(district, 2, offices);
  return list.length
    ? {
        kind: "map-list",
        places: list.map((office) => toPlace(office, locale, now)),
        canBook: list.every((office) => office.kind === "district-office"),
      }
    : null;
}

// ───────────── hotline (C24) ─────────────

const ID_TOPIC = /บัตรประชาชน|ทะเบียนบ้าน|บัตร ปชช|id card|identity card|house registration/i;

/** Only numbers already in the repo or the design: 1555 (BMA Call Center), 1548 (DOPA). */
export function hotlineBlock(message: string, locale: Locale): BlockData {
  const intro = locale === "th" ? "อยากคุยกับเจ้าหน้าที่" : "Want to talk to staff?";
  if (ID_TOPIC.test(message)) {
    return {
      kind: "hotline",
      name: locale === "th" ? "กรมการปกครอง (DOPA)" : "Department of Provincial Administration (DOPA)",
      number: "1548",
      intro,
    };
  }
  return { kind: "hotline", name: locale === "th" ? "กทม. Call Center" : "BMA Call Center", number: "1555", intro };
}

/** A cited answer that comes from a Bangkok Metropolitan Administration site, or an ID-topic answer. */
export function wantsHotline(
  message: string,
  outcome: { refused: boolean; notFound: boolean; domains: string[] },
): boolean {
  return (
    outcome.refused ||
    outcome.notFound ||
    ID_TOPIC.test(message) ||
    outcome.domains.some((domain) => domain === "bangkok.go.th" || domain.endsWith(".bangkok.go.th"))
  );
}

// ───────────── quick replies (C19) ─────────────

const ELDERLY = /ผู้สูงอายุ|เบี้ยยังชีพ|เบี้ยผู้สูงอายุ|elderly|senior|old[- ]age/i;

const REPLIES: Record<"idcard" | "elderly" | "generic", Record<Locale, string[]>> = {
  idcard: {
    th: ["ไปทำที่ไหนได้บ้าง", "ต้องใช้เอกสารอะไร", "ให้คนอื่นไปแทนได้ไหม"],
    en: ["Where can I do this?", "What documents do I need?", "Can someone else go for me?"],
  },
  elderly: {
    th: ["ใครมีสิทธิ์ได้รับบ้าง", "ต้องใช้เอกสารอะไร", "ลงทะเบียนที่ไหน"],
    en: ["Who is eligible?", "What documents do I need?", "Where do I register?"],
  },
  generic: {
    th: ["ต้องใช้เอกสารอะไร", "มีค่าธรรมเนียมไหม", "ไปติดต่อที่ไหน"],
    en: ["What documents do I need?", "Is there a fee?", "Where do I go?"],
  },
};

/** The chip that asks for the C34 take-away card; `isSummaryRequest` reads it, and any like it, as such. */
export const SUMMARY_ASK: Record<Locale, string> = { th: "สรุปให้หน่อย", en: "Sum it all up for me" };

const SUMMARY = /สรุป|summar(?:y|ise|ize)|sum (?:it |this |everything )?(?:all )?up/i;

/** True when the reader asks for a summary of the conversation, e.g. "สรุปให้หน่อย". */
export function isSummaryRequest(message: string): boolean {
  return SUMMARY.test(message);
}

/** Follow-up chips, ending with the summary chip (C34) unless the message already asked for one. */
export function quickRepliesBlock(message: string, locale: Locale): BlockData {
  const topic = ID_TOPIC.test(message) ? "idcard" : ELDERLY.test(message) ? "elderly" : "generic";
  const summary = isSummaryRequest(message) ? [] : [SUMMARY_ASK[locale]];
  return { kind: "quick-replies", options: [...REPLIES[topic][locale], ...summary] };
}
