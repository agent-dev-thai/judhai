/**
 * The reader's age band: asked once, at the first chat question, and kept in this browser's
 * `localStorage`. It is a band, never a number (product rule 7), and it only changes how an answer
 * is worded: the chat transport sends it as `context.age_band` and the server appends `readerNote`
 * to the answer instructions. The server neither stores nor logs it.
 */
import type { ChatMessage } from "@/lib/chat-types";

export const AGE_BANDS = ["under_20", "20_39", "40_59", "60_plus"] as const;

export type AgeBand = (typeof AGE_BANDS)[number];

/** What the reader answered. `skip` is "prefer not to say": remembered, so the question is not repeated. */
export type AgeChoice = AgeBand | "skip";

const KEY = "reader.age-band.v1";

// The choice when the write to storage failed: it still holds for this page view.
let unsaved: AgeChoice | undefined;

function isChoice(value: unknown): value is AgeChoice {
  return value === "skip" || AGE_BANDS.some((band) => band === value);
}

/** The stored choice; `null` when nothing valid is stored; `undefined` when storage cannot be read. */
function storedChoice(): AgeChoice | null | undefined {
  if (unsaved) {
    return unsaved;
  }
  try {
    const value = window.localStorage.getItem(KEY);
    return isChoice(value) ? value : null;
  } catch {
    return undefined;
  }
}

/** True only when storage is readable and holds no choice. Blocked storage never asks: it would ask on every visit. */
export function shouldAskAge(): boolean {
  return storedChoice() === null;
}

/** The band to send with a question; undefined for `skip`, nothing stored, or blocked storage. */
export function readerAgeBand(): AgeBand | undefined {
  const choice = storedChoice();
  return choice && choice !== "skip" ? choice : undefined;
}

export function saveAgeChoice(choice: AgeChoice): void {
  try {
    window.localStorage.setItem(KEY, choice);
    unsaved = undefined;
  } catch {
    // Storage blocked or full: remembered for this page view only.
    unsaved = choice;
  }
}

/** The clarify `kind` of the age question. */
export const AGE_ASK_KIND = "age";

/**
 * The choices of the chat's own age question, when `message` is that question: a local assistant
 * message that holds the reader's first question until they answer. The thread shows it as the usual
 * option chips, and a chip arrives as its label, so the chat matches the label against these.
 * Undefined for any other message.
 */
export function ageAskOptions(message: ChatMessage | undefined): { value: AgeChoice; label: string }[] | undefined {
  if (message?.role !== "assistant") {
    return undefined;
  }
  for (const part of message.parts) {
    if (part.type === "data-clarify" && part.data.kind === AGE_ASK_KIND) {
      // The message may come back from storage, so each option is checked again.
      return (part.data.options ?? []).flatMap((option) =>
        typeof option !== "string" && isChoice(option.value) ? [{ value: option.value, label: option.label }] : [],
      );
    }
  }
  return undefined;
}

/** A thread without a pending age question at its end. Voice mode starts from this: it never asks. */
export function withoutAgeAsk(messages: ChatMessage[]): ChatMessage[] {
  return ageAskOptions(messages.at(-1)) ? messages.slice(0, -1) : messages;
}

const THAI_DIGITS = "๐๑๒๓๔๕๖๗๘๙";
const POLITE_END = /\s*(?:ครับผม|ครับ|คับ|ค่ะ|คะ|ค่า|จ้ะ|จ้า|นะ|น่ะ)$/;
const DECLINE =
  /^(?:(?:ขอ)?ไม่(?:อยาก|ขอ|สะดวก)?(?:บอก|ระบุ|ตอบ)?|ข้าม|skip|pass|no|prefer not to say|(?:i'?d )?rather not(?: say)?)$/;
const LEAD = /^(?:ผม|ดิฉัน|ฉัน|หนู|เรา|i'?m|i am)?\s*(?:อายุ|aged?)?\s*(?:ประมาณ|ราว ?ๆ|น่าจะ|about|around)?\s*/;
const N = "(\\d{1,3})";
const UNIT = "(?:\\s*(?:ปี|ขวบ|years?(?: old)?|yrs?|y\\/?o))?";
const AGE_FORMS: [RegExp, (a: number, b: number) => number | undefined][] = [
  [new RegExp(`^(?:ต่ำกว่า|น้อยกว่า|ไม่ถึง|under|below|less than|<)\\s*${N}${UNIT}$`), (a) => a - 1],
  [new RegExp(`^(?:มากกว่า|เกิน|over|above|more than|>)\\s*${N}${UNIT}$`), (a) => a + 1],
  [new RegExp(`^${N}${UNIT}\\s*(?:\\+|กว่า|ขึ้นไป|or over|and over|or older|or above|plus)${UNIT}$`), (a) => a],
  // A range counts only when both ends fall in one band ("20-39"); "18-25" does not say which.
  [new RegExp(`^${N}\\s*(?:-|–|—|~|ถึง|to)\\s*${N}${UNIT}$`), (a, b) => (bandOf(a) === bandOf(b) ? a : undefined)],
  [new RegExp(`^${N}${UNIT}(?:\\s*แล้ว)?$`), (a) => a],
];

function bandOf(age: number | undefined): AgeBand | undefined {
  if (age === undefined || age < 1 || age > 120) {
    return undefined;
  }
  return age < 20 ? "under_20" : age < 40 ? "20_39" : age < 60 ? "40_59" : "60_plus";
}

/**
 * The choice in a reply typed to the age question instead of picking a chip: an age the way people
 * write it ("65", "อายุ 19 ปีครับ", "I'm 45", "60+", "20-39", Thai digits) is its band, and a short
 * decline ("ไม่บอก", "skip") is `skip`. Only the choice is kept: the reply itself is neither sent nor
 * stored. Undefined for any other text, which is then an ordinary message.
 */
export function ageChoiceFromText(text: string): AgeChoice | undefined {
  let reply = text.trim().toLowerCase();
  if (!reply || reply.length > 40) {
    return undefined;
  }
  reply = reply.replace(/[๐-๙]/g, (digit) => String(THAI_DIGITS.indexOf(digit)));
  while (POLITE_END.test(reply)) {
    reply = reply.replace(POLITE_END, "");
  }
  if (DECLINE.test(reply)) {
    return "skip";
  }
  reply = reply.replace(LEAD, "");
  for (const [form, age] of AGE_FORMS) {
    const match = form.exec(reply);
    if (match) {
      return bandOf(age(Number(match[1]), Number(match[2])));
    }
  }
  return undefined;
}

/** Forgets the in-memory copy, so each test starts from storage alone. */
export function resetReaderForTest(): void {
  unsaved = undefined;
}

const BAND_NOTE: Record<AgeBand, string> = {
  under_20:
    "The reader said they are under 20. Explain an official term in a few plain words the first time you use it. If the sources say a step needs a parent or legal guardian, or has a minimum age, say so with its [n].",
  "20_39": "The reader said they are aged 20 to 39.",
  "40_59": "The reader said they are aged 40 to 59.",
  "60_plus":
    "The reader said they are aged 60 or over. Use everyday words and keep each step short. The first time you use an official term, an abbreviation such as an agency's initials, or a technology word such as an app, e-Service, ThaiD or a QR code, add a few plain words saying what it is. When you list steps, number them and keep to one action per step. When there is a phone number or a place to go in person, give it before an online channel. If the sources mention a benefit, fee waiver or priority service for older people that applies to the question, point it out with its [n].",
};

/**
 * The block appended to the answer instructions for a reader who gave an age band. It may change
 * wording and the order of details only: never the facts, the citations or the choice between an
 * official answer and general guidance.
 */
export function readerNote(band: AgeBand): string {
  return `

About the reader:
- ${BAND_NOTE[band]}
- Use this only to choose your wording and which details come first. The facts, the [n] citations and the rules above do not change.
- Do not state an age rule, benefit or exemption that is not in the sources. One you know yourself may go only after GENERAL:, under the rules above.
- Never mention the reader's age or that you were told it.
- If the question is about someone else, such as a parent or a child, answer about that person.`;
}
