/**
 * Onboarding: what the person types, how it is checked in the browser, and the body sent to `PUT /api/profile`.
 * The rules mirror `profileSchema` in `server/profile.ts`; the server re-checks everything. Pure, so it is unit tested.
 */

export type Draft = {
  full_name: string;
  day: string;
  month: string; // "1".."12", or "" before a month is chosen
  year: string; // พ.ศ. or ค.ศ.; both are accepted
  phone: string;
  id_last4: string;
  district: string; // district slug
  address: string;
};

export const EMPTY_DRAFT: Draft = {
  full_name: "",
  day: "",
  month: "",
  year: "",
  phone: "",
  id_last4: "",
  district: "",
  address: "",
};

/** The profile as the API stores and returns it. */
export type ApiProfile = {
  full_name: string;
  birth_date: string; // YYYY-MM-DD, Gregorian
  phone: string;
  national_id_last4: string;
  district: string;
  address: string;
};

export type FieldError =
  | "required"
  | "birth_invalid"
  | "birth_future"
  | "phone_invalid"
  | "id_invalid";

export type Errors = Partial<Record<keyof Draft, FieldError>>;

export type StepKey = "name" | "contact" | "address";

const THAI_DIGITS = "๐๑๒๓๔๕๖๗๘๙";

/** Digits only. Thai numerals become 0-9, so a person typing ๐๘๑ gets the same result as 081. */
export function digitsOnly(value: string): string {
  return [...value]
    .map((ch) => {
      const thai = THAI_DIGITS.indexOf(ch);
      return thai >= 0 ? String(thai) : ch;
    })
    .join("")
    .replace(/\D/g, "");
}

/** 0812345678 from "081-234 5678", "+66 81 234 5678" or "๐๘๑ ๒๓๔ ๕๖๗๘". Anything else comes back as the digits typed. */
export function normalizePhone(value: string): string {
  const digits = digitsOnly(value);
  return digits.startsWith("66") && digits.length === 11 ? `0${digits.slice(2)}` : digits;
}

/**
 * The ISO date for a typed birthday, or why it is not one. A year of 2400 or more is read as พ.ศ.
 * (a person alive today has 2440 or later); anything lower is read as ค.ศ.
 */
export function parseBirth(
  day: string,
  month: string,
  year: string,
  today: Date = new Date(),
): { iso: string } | { error: "birth_invalid" | "birth_future" } {
  const d = Number(digitsOnly(day));
  const m = Number(digitsOnly(month));
  const typedYear = digitsOnly(year);
  if (!d || !m || typedYear.length !== 4) return { error: "birth_invalid" };
  const y = Number(typedYear);
  const gregorian = y >= 2400 ? y - 543 : y;
  const date = new Date(Date.UTC(gregorian, m - 1, d));
  const real = date.getUTCFullYear() === gregorian && date.getUTCMonth() === m - 1 && date.getUTCDate() === d;
  if (!real || gregorian < 1900) return { error: "birth_invalid" };
  if (date.getTime() > Date.UTC(today.getFullYear(), today.getMonth(), today.getDate())) {
    return { error: "birth_future" };
  }
  return { iso: date.toISOString().slice(0, 10) };
}

/** The last 4 digits when 4 or 13 digits were typed (a full number is cut to 4 here and never leaves the browser). */
export function normalizeIdLast4(value: string): string | null {
  const digits = digitsOnly(value);
  return digits.length === 4 || digits.length === 13 ? digits.slice(-4) : null;
}

const STEP_FIELDS: Record<StepKey, (keyof Draft)[]> = {
  name: ["full_name", "day", "month", "year"],
  contact: ["phone", "id_last4"],
  address: ["district", "address"],
};

export const STEP_ORDER: StepKey[] = ["name", "contact", "address"];

export function validateStep(step: StepKey, draft: Draft, today: Date = new Date()): Errors {
  const errors: Errors = {};
  if (step === "name") {
    if (!draft.full_name.trim()) errors.full_name = "required";
    const birth = parseBirth(draft.day, draft.month, draft.year, today);
    if ("error" in birth) {
      const blank = !draft.day.trim() && !draft.month && !draft.year.trim();
      errors.day = blank ? "required" : birth.error;
    }
  } else if (step === "contact") {
    if (!draft.phone.trim()) errors.phone = "required";
    else if (!/^0\d{8,9}$/.test(normalizePhone(draft.phone))) errors.phone = "phone_invalid";
    if (!draft.id_last4.trim()) errors.id_last4 = "required";
    else if (!normalizeIdLast4(draft.id_last4)) errors.id_last4 = "id_invalid";
  } else {
    if (!draft.district) errors.district = "required";
    if (!draft.address.trim()) errors.address = "required";
  }
  return errors;
}

/** The first field with an error, in the order the form shows them: where focus goes after a failed Next. */
export function firstErrorField(step: StepKey, errors: Errors): keyof Draft | null {
  return STEP_FIELDS[step].find((field) => errors[field]) ?? null;
}

/** Every step's errors at once, for the review screen's last check before saving. */
export function validateAll(draft: Draft, today: Date = new Date()): { step: StepKey; errors: Errors } | null {
  for (const step of STEP_ORDER) {
    const errors = validateStep(step, draft, today);
    if (Object.keys(errors).length > 0) return { step, errors };
  }
  return null;
}

/** The API body for a draft that passed `validateAll`. Throws if it did not, which would be a bug in the caller. */
export function toProfile(draft: Draft, today: Date = new Date()): ApiProfile {
  const birth = parseBirth(draft.day, draft.month, draft.year, today);
  const last4 = normalizeIdLast4(draft.id_last4);
  if ("error" in birth || !last4) throw new Error("toProfile called with an invalid draft");
  return {
    full_name: draft.full_name.trim(),
    birth_date: birth.iso,
    phone: normalizePhone(draft.phone),
    national_id_last4: last4,
    district: draft.district,
    address: draft.address.trim(),
  };
}

/** A draft from a saved profile, with the year shown as พ.ศ. for Thai and ค.ศ. otherwise. */
export function fromProfile(profile: ApiProfile, locale: "th" | "en"): Draft {
  const [y, m, d] = profile.birth_date.split("-");
  return {
    full_name: profile.full_name,
    day: String(Number(d)),
    month: String(Number(m)),
    year: locale === "th" ? String(Number(y) + 543) : y,
    phone: profile.phone,
    id_last4: profile.national_id_last4,
    district: profile.district,
    address: profile.address,
  };
}
