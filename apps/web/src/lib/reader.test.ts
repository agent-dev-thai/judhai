import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import {
  AGE_BANDS,
  ageChoiceFromText,
  readerAgeBand,
  readerNote,
  resetReaderForTest,
  saveAgeChoice,
  shouldAskAge,
  withoutAgeAsk,
} from "@/lib/reader";

const KEY = "reader.age-band.v1";

beforeEach(() => {
  window.localStorage.clear();
  resetReaderForTest();
});

afterEach(() => {
  vi.restoreAllMocks();
});

describe("the stored age choice", () => {
  it("asks when nothing is stored", () => {
    expect(shouldAskAge()).toBe(true);
    expect(readerAgeBand()).toBeUndefined();
  });

  it("keeps a band in this browser and stops asking", () => {
    saveAgeChoice("60_plus");
    expect(window.localStorage.getItem(KEY)).toBe("60_plus");
    expect(shouldAskAge()).toBe(false);
    expect(readerAgeBand()).toBe("60_plus");
  });

  it("remembers 'prefer not to say' without sending a band", () => {
    saveAgeChoice("skip");
    expect(shouldAskAge()).toBe(false);
    expect(readerAgeBand()).toBeUndefined();
  });

  it("treats an unknown stored value as nothing stored", () => {
    window.localStorage.setItem(KEY, "ninety");
    expect(shouldAskAge()).toBe(true);
    expect(readerAgeBand()).toBeUndefined();
  });

  it("never asks when storage cannot be read, or it would ask on every visit", () => {
    vi.spyOn(Storage.prototype, "getItem").mockImplementation(() => {
      throw new Error("blocked");
    });
    expect(shouldAskAge()).toBe(false);
    expect(readerAgeBand()).toBeUndefined();
  });

  it("keeps the choice for this page view when the write fails", () => {
    vi.spyOn(Storage.prototype, "setItem").mockImplementation(() => {
      throw new Error("full");
    });
    saveAgeChoice("under_20");
    expect(shouldAskAge()).toBe(false);
    expect(readerAgeBand()).toBe("under_20");
  });
});

describe("ageChoiceFromText", () => {
  it("reads a typed age as its band, in Arabic or Thai digits, with or without a unit", () => {
    expect(ageChoiceFromText("65")).toBe("60_plus");
    expect(ageChoiceFromText(" 19 ปี ")).toBe("under_20");
    expect(ageChoiceFromText("อายุ 20")).toBe("20_39");
    expect(ageChoiceFromText("๔๕ ปี")).toBe("40_59");
    expect(ageChoiceFromText("59 years old")).toBe("40_59");
  });

  it.each([
    ["65 ค่ะ", "60_plus"],
    ["65 ครับ", "60_plus"],
    ["อายุ 65 ปีครับ", "60_plus"],
    ["ผมอายุ 65", "60_plus"],
    ["ประมาณ 30 ค่ะ", "20_39"],
    ["I'm 65", "60_plus"],
    ["I am 60 years old", "60_plus"],
    ["about 45", "40_59"],
    ["65+", "60_plus"],
    ["60 กว่า", "60_plus"],
    ["60 ขึ้นไป", "60_plus"],
    ["over 60", "60_plus"],
    ["20-39", "20_39"],
    ["40–59 ปี", "40_59"],
    ["ต่ำกว่า 20", "under_20"],
    ["Under 20", "under_20"],
    ["60 OR OVER", "60_plus"],
  ])("reads the way people actually answer: %s", (text, band) => {
    expect(ageChoiceFromText(text)).toBe(band);
  });

  it.each(["ไม่บอก", "ไม่ระบุค่ะ", "ไม่อยากบอกครับ", "ขอไม่ตอบ", "ข้าม", "skip", "Prefer not to say", "no"])(
    "reads a typed decline as 'prefer not to say': %s",
    (text) => {
      expect(ageChoiceFromText(text)).toBe("skip");
    },
  );

  it("leaves anything that is not an answer to the question alone, so it is sent as a message", () => {
    expect(ageChoiceFromText("ที่เขตบางนา")).toBeUndefined();
    expect(ageChoiceFromText("บ้านเลขที่ 65")).toBeUndefined();
    expect(ageChoiceFromText("ไม่มีบัตรประชาชน")).toBeUndefined();
    expect(ageChoiceFromText("18-25")).toBeUndefined();
    expect(ageChoiceFromText("0")).toBeUndefined();
    expect(ageChoiceFromText("300")).toBeUndefined();
    expect(ageChoiceFromText("")).toBeUndefined();
  });
});

describe("withoutAgeAsk", () => {
  const held = { id: "u", role: "user" as const, parts: [{ type: "text" as const, text: "ต่ออายุบัตร" }] };
  const ask = {
    id: "a",
    role: "assistant" as const,
    parts: [{ type: "data-clarify" as const, data: { kind: "age", question: "คุณอายุช่วงไหน", options: [] } }],
  };

  it("drops a pending age question from the end of a thread and leaves any other thread as it is", () => {
    expect(withoutAgeAsk([held, ask])).toEqual([held]);
    const plain = [held];
    expect(withoutAgeAsk(plain)).toBe(plain);
  });
});

describe("readerNote", () => {
  it("tells the model never to mention the age, for every band", () => {
    for (const band of AGE_BANDS) {
      expect(readerNote(band)).toContain("Never mention");
    }
  });

  it("keeps age rules tied to the sources, or to the labelled general part", () => {
    for (const band of AGE_BANDS) {
      expect(readerNote(band)).toContain("Do not state an age rule, benefit or exemption that is not in the sources");
      expect(readerNote(band)).toContain("GENERAL:");
    }
  });

  it("describes each band differently", () => {
    expect(readerNote("60_plus")).toContain("60 or over");
    expect(readerNote("under_20")).toContain("under 20");
    expect(new Set(AGE_BANDS.map(readerNote)).size).toBe(AGE_BANDS.length);
  });

  it("asks for jargon to be explained and steps numbered for a reader aged 60 or over", () => {
    const note = readerNote("60_plus");
    expect(note).toContain("an abbreviation such as an agency's initials, or a technology word");
    expect(note).toContain("number them and keep to one action per step");
  });
});

describe("the chat request", () => {
  it("accepts a known age band and rejects anything else", async () => {
    const { chatRequestSchema } = await import("@/server/chat");
    const body = (age_band: string) => ({ messages: [{ role: "user", text: "ต่ออายุบัตรประชาชน" }], context: { age_band } });
    expect(chatRequestSchema.safeParse(body("60_plus")).data?.context.age_band).toBe("60_plus");
    expect(chatRequestSchema.safeParse(body("old")).success).toBe(false);
  });
});
