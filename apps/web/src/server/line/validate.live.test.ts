// @vitest-environment node
/**
 * Live check of every message the LINE bot can produce against LINE's own validator
 * (`POST /v2/bot/message/validate/reply`). Nothing is sent to anyone. Skipped unless both
 * `LINE_VALIDATE_LIVE=on` and `LINE_CHANNEL_ACCESS_TOKEN` are set, so `pnpm test` stays offline.
 *
 *   LINE_CHANNEL_ACCESS_TOKEN=... pnpm line:validate     (the token may also be in the repo-root .env)
 *
 * Prints one line per fixture: OK, or REJECTED with the fixture code and LINE's error detail. Never
 * prints message text or the token.
 */
import { existsSync } from "node:fs";
import { join } from "node:path";

import { describe, expect, it } from "vitest";

import type { AnswerData, ChatMessage } from "@/lib/chat-types";
import { draftDemoReport, getDemoCase, SAMPLE_CASE_IDS } from "@/lib/demo-cases";
import { createLineClient } from "./client";
import {
  clearedMessage,
  dailyLimitMessage,
  districtSetMessage,
  errorMessage,
  rateLimitMessage,
  toLineMessages,
  tooLongMessage,
  unsupportedMessage,
  welcomeMessages,
} from "./flex/compose";
import { galleryPage } from "./gallery";
import type { LineMessage } from "./types";

const REPO_ENV = join(process.cwd(), "..", "..", ".env");
if (process.env.LINE_VALIDATE_LIVE === "on" && existsSync(REPO_ENV)) process.loadEnvFile(REPO_ENV);

const token = (process.env.LINE_CHANNEL_ACCESS_TOKEN ?? "").trim();
const live = process.env.LINE_VALIDATE_LIVE === "on" && token !== "";

type Part = ChatMessage["parts"][number];
const msg = (parts: Part[]): ChatMessage => ({ id: "m1", role: "assistant", parts });
const answerPart = (o: Partial<AnswerData>): Part => ({
  type: "data-answer",
  data: { answer_id: "a1", not_found: false, refused: false, as_of: "2026-11-20", translated: false, citations: [], ...o },
});

/** Realistic composed answers, built the way compose.test.ts builds them. */
function composed(): [string, LineMessage[]][] {
  const citation = (n: number) => ({
    source_id: String(n),
    url: `https://example${n}.go.th/page`,
    title: `หน้าราชการ ${n}`,
    domain: `example${n}.go.th`,
    trust_tier: "T1" as const,
    agency: { id: "dopa", name: "กรมการปกครอง" },
    fetched_at: "2026-11-20T03:00:00Z",
    is_stale: false,
  });
  const src = (n: number): Part => ({ type: "source-url", sourceId: String(n), url: `https://example${n}.go.th/page`, title: `หน้าราชการ ${n}` });
  const cited = msg([
    { type: "text", text: "ทำบัตรประชาชนใหม่ได้ที่สำนักงานเขตใดก็ได้ [1] ค่าธรรมเนียม 100 บาท [2]", state: "done" },
    src(1),
    src(2),
    { type: "data-guidance", id: "g", data: { text: "ควรไปแต่เช้าเพราะคิวยาวช่วงสาย" } },
    answerPart({ citations: [citation(1), citation(2)] }),
  ]);
  const notFound = msg([
    { type: "text", text: "ยังไม่พบข้อมูลเรื่องนี้ในเว็บไซต์ราชการที่ค้นได้", state: "done" },
    answerPart({ not_found: true }),
  ]);
  const report = draftDemoReport({ text: "ไฟดับ", district: "bangna", locale: "th" });
  const status = getDemoCase(SAMPLE_CASE_IDS[0], "th");
  const out: [string, LineMessage[]][] = [
    ["answer-cited", toLineMessages(cited, {}).messages],
    ["answer-not-found", toLineMessages(notFound, {}).messages],
    [
      "emergency",
      toLineMessages(
        msg([{ type: "data-block", id: "e", data: { kind: "emergency", lines: [{ number: "1669", text: "เจ็บป่วยฉุกเฉิน / อุบัติเหตุ" }] } }]),
        {},
      ).messages,
    ],
    ["report-draft", toLineMessages(msg([{ type: "text", text: "แยกเรื่องให้แล้วค่ะ", state: "done" }, { type: "data-report", data: report }]), {}).messages],
  ];
  if (status) {
    out.push(["case-status", toLineMessages(msg([{ type: "text", text: "สถานะล่าสุดค่ะ", state: "done" }, { type: "data-case-status", data: { cases: [status] } }]), {}).messages]);
  }
  return out;
}

function fixtures(): [string, LineMessage[]][] {
  const out: [string, LineMessage[]][] = [];
  for (let page = 1; ; page++) {
    const { messages, hasMore } = galleryPage(page);
    if (messages.length > 0) out.push([`gallery-page-${page}`, messages]);
    if (!hasMore) break;
  }
  out.push(
    ["welcome", welcomeMessages()],
    ["error", [errorMessage()]],
    ["unsupported", [unsupportedMessage()]],
    ["too-long", [tooLongMessage()]],
    ["daily-limit", [dailyLimitMessage()]],
    ["rate-limit", [rateLimitMessage()]],
    ["cleared", [clearedMessage()]],
    ["district-set", [districtSetMessage("บางนา")]],
  );
  return [...out, ...composed()];
}

describe.skipIf(!live)("LINE validate endpoint, live", () => {
  it("accepts every message the bot can produce", async () => {
    const client = createLineClient(token);
    const all = fixtures();
    expect(all.length).toBeGreaterThan(10);
    const rejected: string[] = [];
    for (const [code, messages] of all) {
      const result = await client.validateReply(messages);
      if (result.ok) {
        console.log(`OK        ${code} (${messages.length} message${messages.length === 1 ? "" : "s"})`);
      } else {
        const line = `REJECTED  ${code} status=${result.status} detail=${JSON.stringify(result.detail ?? null)}`;
        console.log(line);
        rejected.push(code);
      }
    }
    expect(rejected, `LINE rejected: ${rejected.join(", ")}`).toEqual([]);
  }, 120_000);
});

// Asked to run live without a token: fail, so `pnpm line:validate` never looks like a pass.
describe.runIf(process.env.LINE_VALIDATE_LIVE === "on" && token === "")("LINE validate endpoint, live (no token)", () => {
  it("needs LINE_CHANNEL_ACCESS_TOKEN", () => {
    throw new Error("LINE_CHANNEL_ACCESS_TOKEN is not set (environment or repo-root .env)");
  });
});

// The fixture list itself is checked offline so a broken builder fails `pnpm test`, not only the live run.
describe("live validation fixtures", () => {
  it("builds every fixture with at least one and at most five messages", () => {
    for (const [code, messages] of fixtures()) {
      expect(messages.length, code).toBeGreaterThan(0);
      expect(messages.length, code).toBeLessThanOrEqual(5);
    }
  });
});
