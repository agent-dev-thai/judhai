/**
 * Spoken answers (voice mode): the fixed lines the server writes, the Thai spoken forms of dates and
 * numbers, and the writer for the one growing `data-spoken` part. Provenance in speech always comes
 * from here, built from validated data, never from the model: the model's own lines say what to do,
 * and the server says where it came from (agency and date) or that it is only general guidance.
 * See docs/superpowers/specs/2026-11-26-voice-mode-and-visual-pass-design.md § Spoken answer.
 */
import type { AnswerData, CaseStatus, Citation, ClarifyData, Report, SpokenData, SpokenLine } from "@/lib/chat-types";
import { signSpoken } from "@/server/speech/sign";
import { markOnce, type Timings } from "@/server/timing";

/** The one `data-spoken` part of a reply. A reply holds one, so a fixed id is enough. */
export const SPOKEN_ID = "spoken";

/** /api/voice/speak accepts at most 400 characters per line. */
export const MAX_SPOKEN_CHARS = 400;

export const GUIDANCE_OPENING = "อันนี้เป็นคำแนะนำทั่วไป ยังไม่มีเว็บราชการยืนยันนะคะ";
export const GUIDANCE_CLOSING = "ส่วนนี้เป็นคำแนะนำทั่วไป ยังไม่มีเว็บราชการยืนยัน โปรดตรวจสอบกับหน่วยงานก่อนนะคะ";
/** A sourced answer that also has a guidance part: the agency line alone would over-claim. */
export const PARTLY_GUIDANCE_CLOSING = "บางส่วนเป็นคำแนะนำทั่วไป ยังไม่มีเว็บราชการยืนยัน โปรดตรวจสอบกับหน่วยงานก่อนนะคะ";
const OFFICIAL_SITE = "เว็บไซต์ราชการ";
export const NOT_FOUND_LINE = "ยังไม่พบข้อมูลเรื่องนี้ในเว็บไซต์ราชการที่มีในระบบค่ะ";
export const REFUSAL_LINE =
  "ขออภัยค่ะ ระบบนี้ให้ข้อมูลได้เฉพาะบริการของหน่วยงานรัฐ ไม่สามารถให้คำปรึกษาทางกฎหมายหรือความเห็นทางการเมืองได้ค่ะ";
/** Demo mode (no model) shows a quoted source; speech points at it instead of reading it out. */
export const DEMO_QUOTE_LINE = "ข้อความจากหน้าเว็บที่เกี่ยวข้องแสดงอยู่บนหน้าจอค่ะ";
export const DAILY_LIMIT_LINE = "ขออภัยค่ะ วันนี้ระบบสาธิตตอบคำถามครบจำนวนที่ตั้งไว้แล้ว ลองใหม่พรุ่งนี้นะคะ";

export const HELP_LINES = [
  "ระบบนี้ช่วยได้สามเรื่องค่ะ",
  "ข้อแรก ถามเรื่องบริการราชการ เช่น เอกสารที่ต้องใช้ ค่าธรรมเนียม และสถานที่ติดต่อค่ะ",
  "ข้อสอง แจ้งปัญหาในกรุงเทพฯ ซึ่งเป็นการจำลอง ยังไม่ส่งถึงหน่วยงานจริงค่ะ",
  "ข้อสาม ติดตามเรื่องที่แจ้งไว้ โดยสถานะเป็นข้อมูลตัวอย่างค่ะ",
];

const CLARIFY_LINES: Record<string, string> = {
  intent: "ต้องการถามเรื่องบริการ แจ้งปัญหา หรือติดตามเรื่องคะ",
  district: "ปัญหาอยู่ในเขตไหนคะ",
  issue: "ปัญหาที่พบคืออะไรคะ เล่าสั้น ๆ ว่าเห็นอะไร อยู่ตรงไหนค่ะ",
  case: "ขอหมายเลขเรื่องที่ได้รับ หรือเลือกเรื่องตัวอย่างบนหน้าจอค่ะ",
};

export const STATUS_LINES = {
  not_found: "ไม่พบเรื่องหมายเลขนี้ค่ะ ลองตรวจหมายเลขอีกครั้ง หรือเลือกเรื่องตัวอย่างบนหน้าจอนะคะ",
  not_submitted: "เรื่องนี้ยังเป็นฉบับร่าง ยังไม่ได้ส่ง จึงยังไม่มีสถานะให้ติดตามค่ะ",
} as const;

const THAI_MONTHS = [
  "มกราคม", "กุมภาพันธ์", "มีนาคม", "เมษายน", "พฤษภาคม", "มิถุนายน",
  "กรกฎาคม", "สิงหาคม", "กันยายน", "ตุลาคม", "พฤศจิกายน", "ธันวาคม",
];

/** `YYYY-MM-DD` → "25 พฤศจิกายน 2569": the day, the Thai month and the Buddhist-era year. */
export function spokenThaiDate(iso: string): string {
  const [year, month, day] = iso.slice(0, 10).split("-").map(Number);
  return `${day} ${THAI_MONTHS[month - 1]} ${year + 543}`;
}

const THAI_DIGITS = ["ศูนย์", "หนึ่ง", "สอง", "สาม", "สี่", "ห้า", "หก", "เจ็ด", "แปด", "เก้า"];

/** "02-123 4567" → "ศูนย์ สอง หนึ่ง …": one Thai word per digit, so a voice never reads it as one large number. */
export function spokenDigits(value: string): string {
  return [...value].filter((char) => char >= "0" && char <= "9").map((digit) => THAI_DIGITS[Number(digit)]).join(" ");
}

// A Thai phone number (02-123-4567, 081 234 5678, 0812345678), or a short hotline right after โทร/สายด่วน.
const PHONE = /(?<!\d)0\d{1,2}[- ]?\d{3}[- ]?\d{3,4}(?!\d)/g;
const HOTLINE = /(สายด่วน|โทร(?:ศัพท์)?)(\s*)(\d{4,5})(?!\d)/g;

// A bare web address such as bangna.go.th or bangkok.go.th/service: a voice would spell it out.
const DOMAIN = /\b[a-z0-9-]+(?:\.[a-z0-9-]+)*\.(?:go\.th|or\.th|ac\.th|in\.th|co\.th|th|com|org|net)\b(?:\/\S*)?/gi;
const EMAIL = /[\w.+-]+@[\w-]+(?:\.[\w-]+)+/g;
// The reply's own markers, if the model wrote one mid-line.
const MARKERS = /\b(?:WRITTEN|GENERAL):|\bREFUSE\b/g;

/** What only makes sense on screen comes out: citation markers, links, markdown, list bullets, reply markers. */
function cleanSpoken(text: string): string {
  return text
    .replace(/\[([^\]]+)\]\([^)]*\)/g, "$1")
    .replace(EMAIL, "")
    .replace(/https?:\/\/\S+|www\.\S+/g, "")
    .replace(DOMAIN, "")
    .replace(MARKERS, "")
    .replace(/\s*\[\d{1,2}(?:\s*,\s*\d{1,2})*\]/g, "")
    .replace(/^\s*(?:#{1,6}\s+|>\s*|[-*•]\s+|\d+[.)]\s+)+/, "")
    .replace(/\*\*|__|`/g, "")
    .replace(PHONE, (phone) => spokenDigits(phone))
    .replace(HOTLINE, (_, word: string, space: string, digits: string) => `${word}${space || " "}${spokenDigits(digits)}`)
    .replace(/\s+/g, " ")
    .trim();
}

/** Cuts text into pieces /api/voice/speak accepts, at the last space before the limit where there is one. */
function fitSpoken(text: string): string[] {
  const pieces: string[] = [];
  let rest = text;
  while (rest.length > MAX_SPOKEN_CHARS) {
    const space = rest.lastIndexOf(" ", MAX_SPOKEN_CHARS);
    const cut = space > MAX_SPOKEN_CHARS / 2 ? space : MAX_SPOKEN_CHARS;
    pieces.push(rest.slice(0, cut).trim());
    rest = rest.slice(cut).trim();
  }
  if (rest) {
    pieces.push(rest);
  }
  return pieces;
}

/** One speakable line: cleaned, and no longer than /api/voice/speak accepts. */
export function cleanSpokenLine(text: string): string {
  return fitSpoken(cleanSpoken(text))[0] ?? "";
}

const LEAD_LINE_CHARS = 200;
// What is left of a line like "ที่มา: https://…" once the link is gone: a label with nothing to say.
const LABEL_ONLY = /^(?:ที่มา|แหล่งที่มา|อ้างอิง|แหล่งอ้างอิง|ดูเพิ่มเติม|ดูรายละเอียด|รายละเอียดเพิ่มเติม|เว็บไซต์|ลิงก์|ลิ้งก์|อีเมล|source|sources|link|website|email)$/i;
const THAI_WORDS = new Intl.Segmenter("th", { granularity: "word" });

/** The longest start of `line` within `max` characters that ends at a space or a Thai word boundary. */
function cutAtWord(line: string, max: number): string {
  if (line.length <= max) {
    return line;
  }
  let end = 0;
  for (const { index } of THAI_WORDS.segment(line)) {
    if (index > max) {
      break;
    }
    end = index;
  }
  const space = line.lastIndexOf(" ", max);
  // Prefer a space (a phrase boundary in Thai) when it is not much shorter than the word boundary.
  return line.slice(0, space > end - 40 && space > 0 ? space : end).trim();
}

/**
 * The first lines of a written answer, cleaned for speech: used when the model wrote no spoken section,
 * so the user hears the start of the answer and not only the labels. List headers lose their colon.
 */
export function leadLines(text: string, max = 2): string[] {
  const lines: string[] = [];
  for (const raw of text.split("\n")) {
    const line = cutAtWord(cleanSpoken(raw).replace(/[\s:：-]+$/, ""), LEAD_LINE_CHARS);
    if (line && !LABEL_ONLY.test(line)) {
      lines.push(line);
    }
    if (lines.length === max) {
      break;
    }
  }
  return lines;
}

/** "ก", "กและข", "ก ข และหน่วยงานอื่น". */
function thaiList(names: string[]): string {
  if (names.length <= 1) {
    return names[0] ?? "";
  }
  if (names.length === 2) {
    return `${names[0]}และ${names[1]}`;
  }
  return `${names[0]} ${names[1]} และหน่วยงานอื่น`;
}

/**
 * The server's last word on where an answer came from, from the validated `data-answer` only:
 * the cited agencies and the date of the oldest source; "general guidance" when nothing official
 * backs it; the fixed not-found or refusal line. `guidance` says the reply also had a guidance part.
 */
export function closingLines(data: AnswerData, { guidance }: { guidance: boolean }): string[] {
  if (data.not_found) {
    return [NOT_FOUND_LINE];
  }
  if (data.refused) {
    return [REFUSAL_LINE];
  }
  if (!data.citations.length || !data.as_of) {
    return [GUIDANCE_CLOSING];
  }
  // An agency without a Thai name is shown by its domain; a voice would spell that out letter by letter.
  const spokenName = (citation: Citation) =>
    citation.agency.name === citation.domain || new RegExp(`^${DOMAIN.source}$`, "i").test(citation.agency.name)
      ? OFFICIAL_SITE
      : citation.agency.name;
  const agencies = [...new Set(data.citations.map(spokenName))];
  const lines = [`ข้อมูลจาก${thaiList(agencies)} ณ วันที่ ${spokenThaiDate(data.as_of)} ค่ะ`];
  if (guidance || data.general) {
    lines.push(PARTLY_GUIDANCE_CLOSING);
  }
  return lines;
}

export function clarifyLine(data: ClarifyData): string {
  return CLARIFY_LINES[data.kind] ?? (data.question ? cleanSpokenLine(data.question) : CLARIFY_LINES.intent);
}

export function reportLines(report: Report): string[] {
  const agencies = [...new Set(report.cases.map((item) => item.agency.name))];
  const lines = [`ร่างเรื่องแจ้งปัญหาในเขต${report.district.name}ให้แล้วค่ะ`];
  if (report.cases.length === 1) {
    lines.push(`ส่งให้${agencies[0]}ดูแลค่ะ`);
  } else if (report.cases.length > 1) {
    lines.push(`แยกเป็น ${report.cases.length} เรื่อง ส่งให้${thaiList(agencies)}ค่ะ`);
  }
  lines.push("นี่เป็นการจำลอง ยังไม่ส่งถึงหน่วยงานจริง ตรวจดูแล้วกดส่งบนหน้าจอได้เลยค่ะ");
  return lines;
}

const MAX_SPOKEN_CASES = 3;

export function caseStatusLines(cases: CaseStatus[]): string[] {
  const lines = cases.slice(0, MAX_SPOKEN_CASES).map((item) => {
    // "(สถานะตัวอย่าง)" is an on-screen note; speech says it once at the end instead.
    const plain = item.plain.replace(/\s*\([^)]*\)/g, "").replace(/[\s.。]+$/, "");
    return `เรื่อง${item.issue_label} ${plain}ค่ะ`;
  });
  if (cases.length > MAX_SPOKEN_CASES) {
    lines.push(`และอีก ${cases.length - MAX_SPOKEN_CASES} เรื่อง ดูได้บนหน้าจอค่ะ`);
  }
  lines.push("สถานะทั้งหมดเป็นข้อมูลตัวอย่างค่ะ");
  return lines;
}

export type SpokenChunk = { type: "data-spoken"; id: string; data: SpokenData };

export type SpokenWriter = {
  /** Writes the part with no lines yet, if nothing was written: an answer is on its way. */
  signal(): void;
  /** Cleans, signs and appends a line (split if too long), then writes the part. Blank lines are dropped. */
  add(text: string, kind: SpokenLine["kind"]): void;
  /** Marks the reply as (partly) general guidance; carried by the next write. */
  markGeneral(): void;
  /** Appends the closing lines and writes the part one last time, marked done. */
  finish(closing?: string[]): void;
};

export function createSpokenWriter(write: (chunk: SpokenChunk) => void, timings?: Timings): SpokenWriter {
  const lines: SpokenLine[] = [];
  let general = false;
  let written = false;
  let done = false;

  const emit = () => {
    written = true;
    write({ type: "data-spoken", id: SPOKEN_ID, data: { lines: [...lines], general, done } });
  };
  const append = (text: string, kind: SpokenLine["kind"]): boolean => {
    const pieces = fitSpoken(cleanSpoken(text));
    for (const piece of pieces) {
      lines.push({ text: piece, sig: signSpoken(piece), kind });
    }
    if (pieces.length) {
      markOnce(timings, "first_spoken_ms");
      if (kind === "body") {
        markOnce(timings, "first_body_ms");
      }
    }
    if (kind === "opening" && pieces.length) {
      general = true; // the only opening line says the answer is general guidance
    }
    return pieces.length > 0;
  };

  return {
    signal() {
      if (!written && !done) {
        markOnce(timings, "spoken_signal_ms");
        emit();
      }
    },
    add(text, kind) {
      if (!done && append(text, kind)) {
        emit();
      }
    },
    markGeneral() {
      general = true;
    },
    finish(closing = []) {
      if (done) {
        return;
      }
      for (const text of closing) {
        append(text, "closing");
      }
      done = true;
      emit();
    },
  };
}
