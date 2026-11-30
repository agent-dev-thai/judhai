import { describe, expect, it } from "vitest";

import en from "@/messages/en.json";
import th from "@/messages/th.json";

function keys(value: unknown, prefix = ""): string[] {
  if (typeof value !== "object" || value === null) {
    return [prefix];
  }
  return Object.entries(value).flatMap(([key, child]) =>
    keys(child, prefix ? `${prefix}.${key}` : key),
  );
}

describe("block message catalogs", () => {
  it.each(["basics", "places", "flow"])("%s defines the same keys in Thai and English", async (group) => {
    const thBlocks = (await import(`./blocks/${group}.th.json`)).default;
    const enBlocks = (await import(`./blocks/${group}.en.json`)).default;
    expect(keys(enBlocks).sort()).toEqual(keys(thBlocks).sort());
  });
});

describe("message catalogs", () => {
  it("define the same keys in Thai and English", () => {
    expect(keys(en).sort()).toEqual(keys(th).sort());
  });
});

/** Every string under the trust, privacy and notice surfaces, with its key for failure messages. */
function strings(value: unknown, prefix = ""): [string, string][] {
  if (typeof value === "string") {
    return [[prefix, value]];
  }
  if (typeof value !== "object" || value === null) {
    return [];
  }
  return Object.entries(value).flatMap(([key, child]) => strings(child, prefix ? `${prefix}.${key}` : key));
}

const catalogs = { en, th } as const;

describe("trust and privacy copy matches what the service does", () => {
  // Claims that stopped being true: guidance without a source exists, messages go to an AI service,
  // and the server logs a chat id, intent, language, timing and error type.
  const FALSE_CLAIMS: Record<"en" | "th", RegExp[]> = {
    en: [
      /answers come only from/i,
      /only from the official/i,
      /every answer (links|has)/i,
      /nothing is stored/i,
      /not written to (a database or to )?logs/i,
      /does not guess/i,
      /processed in memory/i,
    ],
    th: [
      /คำตอบมาจากเว็บไซต์ราชการ.*เท่านั้น/,
      /คำตอบมาจากเว็บไซต์ราชการที่อยู่ในระบบเท่านั้น/,
      /ทุกคำตอบมีลิงก์/,
      /ไม่เดาคำตอบ/,
      /ประมวลผลในหน่วยความจำ/,
      /ไม่ถูกบันทึกลงฐานข้อมูลหรือบันทึกระบบ/,
    ],
  };

  for (const locale of ["en", "th"] as const) {
    it(`${locale}: no string still makes a claim the runtime breaks`, () => {
      const found = strings(catalogs[locale]).filter(([, text]) => FALSE_CLAIMS[locale].some((claim) => claim.test(text)));
      expect(found).toEqual([]);
    });

    it(`${locale}: privacy page says messages go to an AI service and what the server logs`, () => {
      const items = catalogs[locale].pages.privacy.items as Record<string, string>;
      expect(Object.keys(items)).toEqual(
        expect.arrayContaining(["noAccounts", "aiService", "voice", "noStorage", "logs", "browser", "guidance", "noPersonal", "mock"]),
      );
      expect(items.aiService).toMatch(/AI/);
      expect(items.logs).toMatch(locale === "en" ? /chat id/i : /รหัสแชต/);
      expect(items.logs).toMatch(locale === "en" ? /never/i : /ไม่มีข้อความ|ไม่เคย|ไม่บันทึก/);
      expect(items.guidance).toMatch(locale === "en" ? /official page/i : /หน้าราชการ|หน่วยงาน/);
    });

    it(`${locale}: the privacy page covers LINE, and every "not stored" claim says it is about the web`, () => {
      const catalog = catalogs[locale];
      const items = catalog.pages.privacy.items as Record<string, string>;
      // The LINE bot keeps the last 6 messages for 24 hours under a hashed key; the page must say so.
      expect(items.line).toMatch(/LINE/);
      expect(items.line).toMatch(locale === "en" ? /24 hours/ : /24 ชั่วโมง/);
      expect(items.line).toMatch(/ล้างประวัติ/);
      const web = locale === "en" ? /on the web/i : /บนเว็บ/;
      expect(items.noStorage).toMatch(web);
      expect(items.browser).toMatch(web);
      expect(catalog.notice.chat).toMatch(web);
      expect(catalog.home.reassuranceLg).toMatch(web);
      expect(catalog.home.reassurance).toMatch(web);
    });

    it(`${locale}: the welcome notice names AI guidance and the AI service`, () => {
      const notice = catalogs[locale].notice;
      expect(notice.sources).toMatch(locale === "en" ? /general guidance/i : /คำแนะนำทั่วไป/);
      expect(notice.chat).toMatch(/AI/);
    });

    it(`${locale}: voice mode says where the voice goes, who reads answers, that nothing is kept, and that the voice is AI`, () => {
      const catalog = catalogs[locale];
      const surfaces = {
        privacy: catalog.pages.privacy.items.voice,
        notice: catalog.notice.voice,
        intro: Object.values(catalog.voice.intro).join(" "),
      };
      for (const [where, text] of Object.entries(surfaces)) {
        // Speech to text: OpenAI. Reading aloud: Paxa Labs or OpenAI.
        expect(text, where).toMatch(/OpenAI/);
        expect(text, where).toMatch(/Paxa Labs/);
        // Audio and transcripts are neither stored nor logged.
        expect(text, where).toMatch(locale === "en" ? /(does not|do not|don't) store or log your voice or the words heard/i : /ไม่เก็บและไม่บันทึกเสียงหรือคำที่ถอดได้/);
        // An AI voice.
        expect(text, where).toMatch(locale === "en" ? /AI voice/ : /เสียง AI/);
      }
      expect(catalog.voice.aiVoice).toMatch(locale === "en" ? /AI voice/ : /เสียง AI/);
    });
  }
});

describe("microphone permission help", () => {
  for (const locale of ["en", "th"] as const) {
    it(`${locale}: names iPhone Safari's aA menu and Chrome's site settings icon, not only the lock`, () => {
      const help = catalogs[locale].voice.errors.permissionHelp;
      expect(help).toMatch(/Safari/);
      expect(help).toMatch(/aA/);
      expect(help).toMatch(locale === "en" ? /Website Settings/ : /การตั้งค่าเว็บไซต์/);
      expect(help).toMatch(/Chrome/);
      expect(help).toMatch(locale === "en" ? /site settings icon/i : /ไอคอนการตั้งค่าเว็บไซต์/);
    });
  }
});
