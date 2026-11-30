/** Redacts sensitive values (ID, account number, password, OTP). Pure; shared by the server and the client. */

export type Sensitive = "id" | "secret" | "account";

const THAI_ID = /(?<!\d)\d[\s-]?\d{4}[\s-]?\d{5}[\s-]?\d{2}[\s-]?\d(?!\d)/g;
// Not a phone number (starts with 0 and is at most 10 digits); 10-16 digits, optional single separators.
const ACCOUNT = /(?<!\d)\d(?:[\s-]?\d){9,15}(?!\d)/g;
const SECRET_KW = "(?:รหัสผ่าน|พาสเวิร์ด|password|passcode|otp|รหัส otp|pin)";
const SECRET_SEP = new RegExp(`(${SECRET_KW}\\s*(?:คือ|is|:|=)\\s*)([\\x21-\\x7e]{3,})`, "gi");
const SECRET_DIGITS = new RegExp(`(${SECRET_KW}\\s*)([\\x21-\\x7e]*\\d[\\x21-\\x7e]*)`, "gi");

const MASKED_ID = /(?<!X)X[\s-]?X{4}[\s-]?X{5}[\s-]?X{2}[\s-]?X(?!X)/;
const MASKED_ACCOUNT = /(?<!X)X(?:[\s-]?X){9,15}(?!X)/;
const MASKED_SECRET = new RegExp(`${SECRET_KW}\\s*(?:(?:คือ|is|:|=)\\s*)?X{3,}`, "i");

const mask = (value: string) => value.replace(/[^\s-]/g, "X");

/** The message with sensitive values masked, and the kind of the most serious one found. */
export function redact(message: string): { text: string; kind: Sensitive | null } {
  let kind: Sensitive | null = null;
  const rank: Sensitive[] = ["id", "secret", "account"];
  const note = (found: Sensitive) => {
    if (!kind || rank.indexOf(found) < rank.indexOf(kind)) {
      kind = found;
    }
  };
  let text = message.replace(THAI_ID, (m) => (note("id"), mask(m)));
  text = text.replace(SECRET_SEP, (_m, head: string, value: string) => (note("secret"), head + mask(value)));
  text = text.replace(SECRET_DIGITS, (_m, head: string, value: string) => (note("secret"), head + mask(value)));
  text = text.replace(ACCOUNT, (m) => {
    const digits = m.replace(/\D/g, "");
    if (digits.startsWith("0") && digits.length <= 10) {
      return m; // a phone number
    }
    note("account");
    return mask(m);
  });
  // Text the client already masked at send time: the server still tells the user it was hidden.
  if (!kind) {
    if (MASKED_ID.test(text)) note("id");
    else if (MASKED_SECRET.test(text)) note("secret");
    else if (MASKED_ACCOUNT.test(text)) note("account");
  }
  return { text, kind };
}
