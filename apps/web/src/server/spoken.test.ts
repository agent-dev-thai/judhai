import { describe, expect, it } from "vitest";

import type { AnswerData, CaseStatus, Report, SpokenData } from "@/lib/chat-types";
import { verifySpoken } from "@/server/speech/sign";
import {
  GUIDANCE_CLOSING,
  GUIDANCE_OPENING,
  NOT_FOUND_LINE,
  PARTLY_GUIDANCE_CLOSING,
  SPOKEN_ID,
  caseStatusLines,
  cleanSpokenLine,
  clarifyLine,
  closingLines,
  createSpokenWriter,
  leadLines,
  reportLines,
  spokenDigits,
  spokenThaiDate,
} from "@/server/spoken";

const answerData = (overrides: Partial<AnswerData> = {}): AnswerData => ({
  answer_id: "A-1",
  not_found: false,
  refused: false,
  as_of: null,
  translated: false,
  citations: [],
  ...overrides,
});

const citation = (agency: string, n = 1) => ({
  source_id: String(n),
  url: `https://example.go.th/${n}`,
  title: "หน้า",
  domain: "example.go.th",
  trust_tier: "T1",
  agency: { id: agency, name: agency },
  fetched_at: "2026-11-25T03:00:00.000Z",
  is_stale: false,
});

describe("spokenThaiDate", () => {
  it("says the day, the Thai month and the Buddhist-era year", () => {
    expect(spokenThaiDate("2026-11-25")).toBe("25 พฤศจิกายน 2569");
    expect(spokenThaiDate("2027-01-03")).toBe("3 มกราคม 2570");
  });
});

describe("spokenDigits", () => {
  it("reads a number one digit at a time, in Thai words", () => {
    expect(spokenDigits("02-123 4567")).toBe("ศูนย์ สอง หนึ่ง สอง สาม สี่ ห้า หก เจ็ด");
    expect(spokenDigits("1555")).toBe("หนึ่ง ห้า ห้า ห้า");
  });
});

describe("cleanSpokenLine", () => {
  it("drops citation markers, links and markdown, and reads phone numbers digit by digit", () => {
    expect(cleanSpokenLine("- **ข้อแรก** ไปที่เขต [1] ดู https://bma.go.th/x ค่ะ")).toBe("ข้อแรก ไปที่เขต ดู ค่ะ");
    expect(cleanSpokenLine("โทร 02-123-4567 ได้เลยค่ะ")).toBe("โทร ศูนย์ สอง หนึ่ง สอง สาม สี่ ห้า หก เจ็ด ได้เลยค่ะ");
    expect(cleanSpokenLine("ต้องแจ้งภายใน 15 วันค่ะ")).toBe("ต้องแจ้งภายใน 15 วันค่ะ");
  });

  it("never speaks a reply marker or a bare domain", () => {
    expect(cleanSpokenLine("ไปที่เขต GENERAL: ค่ะ WRITTEN: REFUSE")).toBe("ไปที่เขต ค่ะ");
    expect(cleanSpokenLine("ดูที่ bangna.go.th หรือ www.bangkok.go.th/x ค่ะ")).toBe("ดูที่ หรือ ค่ะ");
  });

  it("keeps every line within what /api/voice/speak accepts", () => {
    expect(cleanSpokenLine("ก ".repeat(400)).length).toBeLessThanOrEqual(400);
  });
});

describe("leadLines", () => {
  it("takes the first lines of a written answer, cleaned, without list-header colons", () => {
    expect(leadLines("โดยทั่วไปให้เตรียม:\n- บัตรประชาชน [1]\n- ทะเบียนบ้าน")).toEqual(["โดยทั่วไปให้เตรียม", "บัตรประชาชน"]);
    expect(leadLines("\n\n")).toEqual([]);
  });

  it("cuts a long line at a word boundary, never mid-word", () => {
    const long = "ผู้ที่ต้องการต่ออายุใบอนุญาตขับรถต้องเตรียมเอกสารให้ครบถ้วน".repeat(6);
    const [line] = leadLines(long);
    expect(line.length).toBeLessThanOrEqual(200);
    expect(long.startsWith(line)).toBe(true);
    const words = [...new Intl.Segmenter("th", { granularity: "word" }).segment(long)].map((part) => part.index);
    expect(words).toContain(line.length); // the cut falls on a word start
  });

  it("drops lines left as only a label once links are gone, and email addresses", () => {
    expect(leadLines("ที่มา: https://example.go.th/a\nติดต่อ info@bangna.go.th ได้ค่ะ\nไปที่เขตค่ะ")).toEqual(["ติดต่อ ได้ค่ะ", "ไปที่เขตค่ะ"]);
    expect(cleanSpokenLine("อีเมล saraban@bma.go.th ค่ะ")).toBe("อีเมล ค่ะ");
  });
});

describe("closingLines", () => {
  it("names the cited agency and the date of the oldest source", () => {
    const data = answerData({ as_of: "2026-11-25", citations: [citation("สำนักงานเขตบางนา")] });
    expect(closingLines(data, { guidance: false })).toEqual(["ข้อมูลจากสำนักงานเขตบางนา ณ วันที่ 25 พฤศจิกายน 2569 ค่ะ"]);
  });

  it("says an official website rather than reading out a domain when the agency has no Thai name", () => {
    const data = answerData({ as_of: "2026-11-25", citations: [{ ...citation("example.go.th"), domain: "example.go.th" }] });
    expect(closingLines(data, { guidance: false })).toEqual(["ข้อมูลจากเว็บไซต์ราชการ ณ วันที่ 25 พฤศจิกายน 2569 ค่ะ"]);
  });

  it("names two agencies once each, and says when there were more", () => {
    const two = answerData({ as_of: "2026-11-25", citations: [citation("กรมการปกครอง", 1), citation("กรมการปกครอง", 2), citation("สำนักงานเขตบางนา", 3)] });
    expect(closingLines(two, { guidance: false })[0]).toBe("ข้อมูลจากกรมการปกครองและสำนักงานเขตบางนา ณ วันที่ 25 พฤศจิกายน 2569 ค่ะ");
    const three = answerData({ as_of: "2026-11-25", citations: [citation("ก", 1), citation("ข", 2), citation("ค", 3)] });
    expect(closingLines(three, { guidance: false })[0]).toBe("ข้อมูลจากก ข และหน่วยงานอื่น ณ วันที่ 25 พฤศจิกายน 2569 ค่ะ");
  });

  it("says a reply is only general guidance when nothing official backs it", () => {
    expect(closingLines(answerData({ general: true }), { guidance: false })).toEqual([GUIDANCE_CLOSING]);
    expect(closingLines(answerData(), { guidance: true })).toEqual([GUIDANCE_CLOSING]);
  });

  it("says part of a sourced reply is guidance when the reply has a guidance part", () => {
    const data = answerData({ as_of: "2026-11-25", citations: [citation("สำนักงานเขตบางนา")] });
    expect(closingLines(data, { guidance: true })).toEqual([
      "ข้อมูลจากสำนักงานเขตบางนา ณ วันที่ 25 พฤศจิกายน 2569 ค่ะ",
      PARTLY_GUIDANCE_CLOSING,
    ]);
  });

  it("uses the not-found template when nothing was found", () => {
    expect(closingLines(answerData({ not_found: true }), { guidance: false })).toEqual([NOT_FOUND_LINE]);
  });
});

describe("templates", () => {
  it("asks back with a fixed line for each clarify kind", () => {
    expect(clarifyLine({ kind: "intent", question: null })).toBe("ต้องการถามเรื่องบริการ แจ้งปัญหา หรือติดตามเรื่องคะ");
    expect(clarifyLine({ kind: "district", question: "ปัญหาอยู่ในเขตไหน" })).toBe("ปัญหาอยู่ในเขตไหนคะ");
  });

  it("speaks a drafted report from its typed data, and says it is simulated", () => {
    const report = {
      report_id: "R-1",
      status: "draft",
      district: { slug: "bangna", name: "บางนา" },
      created_at: "2026-11-25T03:00:00.000Z",
      is_mock: true,
      cases: [
        { agency: { id: "mea", name: "การไฟฟ้านครหลวง" } },
        { agency: { id: "bangna", name: "สำนักงานเขตบางนา" } },
      ],
    } as unknown as Report;
    const lines = reportLines(report);
    expect(lines[0]).toBe("ร่างเรื่องแจ้งปัญหาในเขตบางนาให้แล้วค่ะ");
    expect(lines[1]).toBe("แยกเป็น 2 เรื่อง ส่งให้การไฟฟ้านครหลวงและสำนักงานเขตบางนาค่ะ");
    expect(lines.at(-1)).toContain("จำลอง");
  });

  it("speaks case statuses without the on-screen bracket note, then says they are samples", () => {
    const item = { issue_label: "เสาไฟเอียง", plain: "การไฟฟ้านครหลวงกำลังดำเนินการ (สถานะตัวอย่าง)" } as CaseStatus;
    expect(caseStatusLines([item])).toEqual(["เรื่องเสาไฟเอียง การไฟฟ้านครหลวงกำลังดำเนินการค่ะ", "สถานะทั้งหมดเป็นข้อมูลตัวอย่างค่ะ"]);
  });
});

describe("createSpokenWriter", () => {
  it("grows one part with a fixed id, signs every line, and never repeats a line", () => {
    const written: { id: string; data: SpokenData }[] = [];
    const spoken = createSpokenWriter((chunk) => written.push(chunk));
    spoken.signal();
    spoken.add(GUIDANCE_OPENING, "opening");
    spoken.add("ไปที่เขต [1] ค่ะ", "body");
    spoken.add("   ", "body");
    spoken.finish();
    expect(new Set(written.map((chunk) => chunk.id))).toEqual(new Set([SPOKEN_ID]));
    expect(written[0].data).toEqual({ lines: [], general: false, done: false });
    const last = written.at(-1)!.data;
    expect(last.done).toBe(true);
    expect(last.general).toBe(true);
    expect(last.lines.map((line) => [line.kind, line.text])).toEqual([
      ["opening", GUIDANCE_OPENING],
      ["body", "ไปที่เขต ค่ะ"],
    ]);
    expect(last.lines.every((line) => verifySpoken(line.text, line.sig))).toBe(true);
  });
});
