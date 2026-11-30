/**
 * Emergency detection (block C30): pure functions over the user's message. The server uses them to put
 * the emergency numbers first in a reply; the chat uses `detectEmergency` so that a message describing
 * an emergency is never held back for the age question. Nothing here logs or stores message text.
 */
import type { BlockData } from "@/components/blocks/types";

type Locale = "th" | "en";

type Category = "medical" | "accident" | "danger" | "violence" | "mental";

// prettier-ignore
const STRONG: [RegExp, Category[]][] = [
  [/ช่วยด้วย|ช่วยฉันด้วย|help me/i, ["medical", "danger"]],
  [/หมดสติ|หายใจไม่ออก|หัวใจ(วาย|หยุด)|unconscious|can'?t breathe|cannot breathe|heart attack|not breathing|stroke/i, ["medical"]],
  [/ฆ่าตัวตาย|ทำร้ายตัวเอง|อยากตาย|ไม่อยากมีชีวิต|suicid|kill myself|self[- ]harm|hurt myself/i, ["mental"]],
  [/ถูกทำร้าย|โดนทำร้าย|ถูกขู่|โดนขู่|ถูกข่มขืน|โดนข่มขืน|being attacked|i'?m being threatened|someone is attacking|being threatened/i, ["danger", "violence"]],
];
// Only count with a "happening now" cue and no paperwork cue.
// prettier-ignore
const WEAK: [RegExp, Category[]][] = [
  [/ไฟไหม้|เพลิงไหม้|there'?s a fire|house is on fire|building is on fire/i, ["danger", "medical"]],
  [/อุบัติเหตุ|car (crash|accident)|road accident/i, ["accident"]],
  [/เจ็บหน้าอก|ชักเกร็ง|เลือดออกไม่หยุด|chest pain|bleeding heavily/i, ["medical"]],
];
const NOW_CUE = /เกิด|ตอนนี้|เมื่อกี้|เพิ่ง|กำลัง|มีคน|ด่วน|ที่หน้า|ใกล้ๆ|right now|just (happened|now)|happening|please/i;
// A paperwork or policy question, not an event. Suppresses the weak and the "being threatened" rules.
// prettier-ignore
const BUREAUCRATIC = /ประกัน|ขอเอกสาร|ขอใบรับรอง|ใบรับรอง|ค่าชดเชย|เงินเยียวยา|ขั้นตอน|สถิติ|กฎหมาย|น้ำท่วม|ขอรับ|ลงทะเบียน|insurance|certificate|statistics|procedure|claim|flood/i;
const DISTRESS = /หมดสติ|หายใจไม่ออก|ฆ่าตัวตาย|ทำร้ายตัวเอง|อยากตาย|ช่วยด้วย|suicid|kill myself|can'?t breathe|unconscious|self[- ]harm|help me/i;

const LINES: Record<Locale, Record<string, string>> = {
  th: {
    "1669": "เจ็บป่วยฉุกเฉิน / อุบัติเหตุ",
    "191": "เหตุร้าย / ถูกทำร้าย",
    "1323": "สายด่วนสุขภาพจิต (ความเครียด ความทุกข์ใจ)",
    "1300": "ถูกกระทำรุนแรง / ต้องการที่พักพิง",
  },
  en: {
    "1669": "Medical emergency / accident",
    "191": "Crime / being attacked",
    "1323": "Mental health hotline (stress, distress)",
    "1300": "Violence / need a safe place to stay",
  },
};
const REASSURE: Record<Locale, string> = {
  th: "ยังคุยกับเราต่อได้ เราอยู่ตรงนี้",
  en: "You can keep talking to us. We are right here.",
};
const NUMBERS: Record<Category, string[]> = {
  medical: ["1669"],
  accident: ["1669", "191"],
  danger: ["191"],
  violence: ["1300"],
  mental: ["1323", "1669"],
};

/** The emergency block for a message that describes an emergency happening now, else null. */
export function detectEmergency(message: string, locale: Locale): BlockData | null {
  const text = message.toLowerCase();
  const distress = DISTRESS.test(text);
  const paperwork = BUREAUCRATIC.test(text);
  const cats = new Set<Category>();
  for (const [pattern, categories] of STRONG) {
    if (pattern.test(text) && (distress && DISTRESS.test(text.match(pattern)?.[0] ?? "") ? true : !paperwork)) {
      categories.forEach((c) => cats.add(c));
    }
  }
  if (!paperwork && NOW_CUE.test(text)) {
    for (const [pattern, categories] of WEAK) {
      if (pattern.test(text)) {
        categories.forEach((c) => cats.add(c));
      }
    }
  }
  if (!cats.size) {
    return null;
  }
  const numbers = [...new Set([...cats].flatMap((c) => NUMBERS[c]))].slice(0, 3);
  return {
    kind: "emergency",
    lines: numbers.map((number) => ({ number, text: LINES[locale][number] })),
    reassure: REASSURE[locale],
  };
}

/** All four emergency numbers, for someone asking for the numbers rather than describing an emergency. */
export function emergencyDirectory(locale: Locale): BlockData {
  return {
    kind: "emergency",
    lines: ["1669", "191", "1323", "1300"].map((number) => ({ number, text: LINES[locale][number] })),
    reassure: REASSURE[locale],
  };
}
