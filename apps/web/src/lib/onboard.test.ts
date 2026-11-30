import { describe, expect, it } from "vitest";

import {
  EMPTY_DRAFT,
  digitsOnly,
  firstErrorField,
  fromProfile,
  normalizeIdLast4,
  normalizePhone,
  parseBirth,
  toProfile,
  validateAll,
  validateStep,
  type Draft,
} from "@/lib/onboard";

const TODAY = new Date(2026, 10, 30); // 30 Nov 2026 (2569 BE)

const GOOD: Draft = {
  full_name: "  สมชาย ใจดี ",
  day: "2",
  month: "4",
  year: "2498",
  phone: "081-234 5678",
  id_last4: "1234",
  district: "bangrak",
  address: " 99 ถนนสีลม ",
};

describe("digitsOnly", () => {
  it("turns Thai numerals into ASCII digits and drops everything else", () => {
    expect(digitsOnly("๐๘๑-๒๓๔ ๕๖๗๘")).toBe("0812345678");
    expect(digitsOnly("abc")).toBe("");
  });
});

describe("normalizePhone", () => {
  it("accepts spaces, dashes, Thai numerals and the +66 form", () => {
    expect(normalizePhone("081-234 5678")).toBe("0812345678");
    expect(normalizePhone("+66 81 234 5678")).toBe("0812345678");
    expect(normalizePhone("๐๘๑๒๓๔๕๖๗๘")).toBe("0812345678");
  });
});

describe("parseBirth", () => {
  it("reads a พ.ศ. year and a ค.ศ. year to the same date", () => {
    expect(parseBirth("2", "4", "2498", TODAY)).toEqual({ iso: "1955-04-02" });
    expect(parseBirth("2", "4", "1955", TODAY)).toEqual({ iso: "1955-04-02" });
  });

  it("accepts Thai numerals", () => {
    expect(parseBirth("๒", "4", "๒๔๙๘", TODAY)).toEqual({ iso: "1955-04-02" });
  });

  it("rejects dates that do not exist, including 29 Feb of a non-leap year", () => {
    expect(parseBirth("31", "4", "2498", TODAY)).toEqual({ error: "birth_invalid" });
    expect(parseBirth("29", "2", "2498", TODAY)).toEqual({ error: "birth_invalid" }); // 1955
    expect(parseBirth("29", "2", "2499", TODAY)).toEqual({ iso: "1956-02-29" }); // 1956 is a leap year
  });

  it("rejects a short year, a missing part and years before 1900", () => {
    expect(parseBirth("2", "4", "98", TODAY)).toEqual({ error: "birth_invalid" });
    expect(parseBirth("", "4", "2498", TODAY)).toEqual({ error: "birth_invalid" });
    expect(parseBirth("2", "", "2498", TODAY)).toEqual({ error: "birth_invalid" });
    expect(parseBirth("2", "4", "1850", TODAY)).toEqual({ error: "birth_invalid" });
  });

  it("rejects a birthday after today but allows today", () => {
    expect(parseBirth("1", "12", "2569", TODAY)).toEqual({ error: "birth_future" });
    expect(parseBirth("30", "11", "2569", TODAY)).toEqual({ iso: "2026-11-30" });
  });
});

describe("normalizeIdLast4", () => {
  it("takes 4 digits as they are and cuts a full 13-digit number to its last 4", () => {
    expect(normalizeIdLast4("1234")).toBe("1234");
    expect(normalizeIdLast4("1-2345-67890-12-3")).toBe("0123");
  });

  it("refuses anything else", () => {
    expect(normalizeIdLast4("123")).toBeNull();
    expect(normalizeIdLast4("12345")).toBeNull();
    expect(normalizeIdLast4("")).toBeNull();
  });
});

describe("validateStep", () => {
  it("passes a good draft at every step", () => {
    expect(validateAll(GOOD, TODAY)).toBeNull();
  });

  it("asks for empty fields", () => {
    expect(validateStep("name", EMPTY_DRAFT, TODAY)).toEqual({ full_name: "required", day: "required" });
    expect(validateStep("contact", EMPTY_DRAFT, TODAY)).toEqual({ phone: "required", id_last4: "required" });
    expect(validateStep("address", EMPTY_DRAFT, TODAY)).toEqual({ district: "required", address: "required" });
  });

  it("names the problem for a wrong value", () => {
    expect(validateStep("contact", { ...GOOD, phone: "12" }, TODAY).phone).toBe("phone_invalid");
    expect(validateStep("contact", { ...GOOD, id_last4: "12" }, TODAY).id_last4).toBe("id_invalid");
    expect(validateStep("name", { ...GOOD, day: "31", month: "2" }, TODAY).day).toBe("birth_invalid");
  });

  it("reports the first step that fails, and the first failing field in display order", () => {
    const result = validateAll({ ...GOOD, phone: "", address: "" }, TODAY);
    expect(result?.step).toBe("contact");
    expect(firstErrorField("contact", result!.errors)).toBe("phone");
  });
});

describe("toProfile / fromProfile", () => {
  it("builds the API body from a draft", () => {
    expect(toProfile(GOOD, TODAY)).toEqual({
      full_name: "สมชาย ใจดี",
      birth_date: "1955-04-02",
      phone: "0812345678",
      national_id_last4: "1234",
      district: "bangrak",
      address: "99 ถนนสีลม",
    });
  });

  it("round-trips through the saved form in both languages", () => {
    const api = toProfile(GOOD, TODAY);
    expect(fromProfile(api, "th")).toMatchObject({ day: "2", month: "4", year: "2498", id_last4: "1234" });
    expect(fromProfile(api, "en")).toMatchObject({ year: "1955" });
    expect(toProfile(fromProfile(api, "th"), TODAY)).toEqual(api);
    expect(toProfile(fromProfile(api, "en"), TODAY)).toEqual(api);
  });

  it("throws on an invalid draft instead of sending a bad body", () => {
    expect(() => toProfile(EMPTY_DRAFT, TODAY)).toThrow();
  });
});
