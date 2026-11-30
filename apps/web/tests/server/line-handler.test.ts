import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { allFixtures } from "@/components/blocks/fixtures";
import type { ChatMessage } from "@/lib/chat-types";
import { draftDemoReport, getDemoReport } from "@/lib/demo-cases";
import { OFFICES } from "@/lib/offices-data";
import { detectEmergency, privacyBlock } from "@/server/blocks";
import { ChatRunError, runChat } from "@/server/chat-fold";
import { query, vectorLiteral } from "@/server/db";
import * as intentModule from "@/server/intent";
import * as llmModule from "@/server/llm";
import { fakeEmbedding } from "@/server/llm";
import type { LineClient, LineResult } from "@/server/line/client";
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
} from "@/server/line/flex/compose";
import { galleryPage } from "@/server/line/gallery";
import { ASK_COMMAND, EMERGENCY_COMMAND, RICH_MENU_ENTRIES } from "@/server/line/rich-menu";
import { ASK_CHIP, askPromptMessage } from "@/server/line/shortcuts";
import { handleLineEvent, type LineDeps } from "@/server/line/handler";
import { loadThread, saveThread, userKey } from "@/server/line/threads";
import type { LineEvent, LineMessage } from "@/server/line/types";
import { DISTRICT_QUESTION } from "@/server/report";
import { tokenize } from "@/server/thai";

const SECRET = "test-channel-secret";
/** A fresh LINE user per test, so the in-memory per-user rate limit never carries over between tests. */
let USER = "";
let KEY = "";
let users = 0;
const QUESTION = "ทำบัตรประชาชนใหม่ บัตรหาย ค่าธรรมเนียมเท่าไหร่";
const REPORT = "ไฟดับหน้าบ้าน แจ้งปัญหา";
const BANGNA = OFFICES.find((office) => office.districtSlug === "bangna")!;

type Calls = { reply: { token: string; messages: LineMessage[] }[]; loading: string[] };

function fakeClient(results: LineResult[] = []): { client: LineClient; calls: Calls } {
  const calls: Calls = { reply: [], loading: [] };
  const client: LineClient = {
    async reply(token, messages) {
      calls.reply.push({ token, messages });
      return results.shift() ?? { ok: true };
    },
    async startLoading(userId) {
      calls.loading.push(userId);
    },
    async validateReply() {
      return { ok: true };
    },
  };
  return { client, calls };
}

let seq = 0;
function base(source: LineEvent["source"] = { type: "user", userId: USER }) {
  seq += 1;
  return { webhookEventId: `E${seq}`, replyToken: `token-${seq}`, source };
}
const textEvent = (text: string, source?: LineEvent["source"]): LineEvent => ({
  ...base(source),
  type: "message",
  message: { type: "text", text },
});
const locationEvent = (latitude: number, longitude: number): LineEvent => ({
  ...base(),
  type: "message",
  message: { type: "location", latitude, longitude },
});
const postbackEvent = (data: string): LineEvent => ({ ...base(), type: "postback", postback: { data } });

/** A fake client plus a `run` that counts pipeline calls while running the real pipeline (or `reply`). */
function setup(results: LineResult[] = [], reply?: ChatMessage) {
  const { client, calls } = fakeClient(results);
  const run = vi.fn(reply ? () => Promise.resolve(reply) : runChat);
  const deps: LineDeps = { client, secret: SECRET, run };
  return { deps, calls, run, handle: (event: LineEvent) => handleLineEvent(event, deps) };
}

const json = (value: unknown) => JSON.stringify(value);
const lastReply = (calls: Calls) => calls.reply.at(-1)!.messages;

async function seedPage() {
  const url = "https://example.go.th/id";
  const text = "ค่าธรรมเนียมการทำบัตรประจำตัวประชาชน กรณีบัตรหาย 100 บาท";
  await query(
    "insert into domains (domain, tier, status, name_th, scope, crawl_tier) values ('example.go.th','T1','active','สำนักงานเขตตัวอย่าง','bangkok','A')",
  );
  await query("insert into pages (url, domain, status) values ($1,'example.go.th','indexed')", [url]);
  const [document] = await query<{ id: string }>(
    `insert into documents (page_url, domain, canonical_url, title, content_hash, fetched_at, scope, kind)
     values ($1,'example.go.th',$1,'บัตรประชาชน','hash-id',now(),'bangkok','service_info') returning id`,
    [url],
  );
  await query(
    `insert into chunks (document_id, ordinal, heading_path, text, token_count, embedding, tsv)
     values ($1,0,'บัตรหาย',$2,20,$3::vector,to_tsvector('simple',$4))`,
    [document.id, text, vectorLiteral(fakeEmbedding(text, 1024)), tokenize(text).join(" ").toLowerCase()],
  );
}

let logged: string[] = [];
beforeEach(() => {
  users += 1;
  USER = `U${String(users).padStart(32, "0")}`;
  KEY = userKey(USER, SECRET);
  logged = [];
  // Pipeline and handler log lines are JSON on console.log; collect them so tests can check what they hold.
  vi.spyOn(console, "log").mockImplementation((line: unknown) => void logged.push(String(line)));
  vi.spyOn(console, "warn").mockImplementation((line: unknown) => void logged.push(String(line)));
  vi.spyOn(console, "error").mockImplementation((...args: unknown[]) => void logged.push(args.map(String).join(" ")));
});
afterEach(() => vi.restoreAllMocks());

describe("text messages", () => {
  it("answers a question with the cited card, using the reply token once, and saves the turn", async () => {
    await seedPage();
    const { calls, handle } = setup();
    const event = textEvent(QUESTION);
    await handle(event);

    expect(calls.reply).toHaveLength(1);
    expect(calls.reply[0].token).toBe(event.replyToken);
    const messages = calls.reply[0].messages;
    expect(messages.length).toBeGreaterThan(0);
    expect(messages.length).toBeLessThanOrEqual(5);
    expect(messages.some((m) => m.type === "flex")).toBe(true);
    expect(json(messages)).toContain("https://example.go.th/id");
    expect(calls.loading).toEqual([USER]);

    const thread = await loadThread(KEY);
    expect(thread.history[0]).toEqual({ role: "user", text: QUESTION });
    expect(thread.history[1].role).toBe("assistant");
    expect(thread.history[1].text).toContain("100 บาท");
    expect(thread.placeQuestion).toBeUndefined();
  });

  it("stores no raw LINE user id anywhere", async () => {
    const { handle } = setup();
    await handle(textEvent(QUESTION));
    const rows = await query("select * from line_threads");
    expect(rows).toHaveLength(1);
    expect(json(rows)).not.toContain(USER);
    expect(logged.join("\n")).not.toContain(USER);
  });

  it.each(["ล้างประวัติ", " เริ่มใหม่ "])("%s clears the thread", async (command) => {
    await saveThread(KEY, { history: [{ role: "user", text: "เก่า" }], district: "bangna", reportId: "R-OLD" });
    const { calls, run, handle } = setup();
    await handle(textEvent(command));
    expect(await loadThread(KEY)).toEqual({ history: [] });
    expect(lastReply(calls)).toEqual([clearedMessage()]);
    expect(run).not.toHaveBeenCalled();
  });

  it("refuses a message over the length limit without running the pipeline", async () => {
    const { calls, run, handle } = setup();
    await handle(textEvent("ก".repeat(1200)));
    expect(calls.reply).toHaveLength(1);
    expect(lastReply(calls)).toEqual([tooLongMessage()]);
    expect(run).not.toHaveBeenCalled();
    expect(calls.loading).toEqual([]);
  });

  it("never stores or echoes a 13-digit ID, and shows the privacy notice", async () => {
    const { calls, handle } = setup();
    await handle(textEvent("บัตร 1234567890123 หาย"));
    const rows = await query("select * from line_threads");
    expect(json(rows)).not.toContain("1234567890123");
    expect(json(calls.reply)).not.toContain("1234567890123");
    const notice = privacyBlock("", "id", "th");
    expect(notice.kind === "privacy-guard" && notice.notice).toBeTruthy();
    expect(json(lastReply(calls))).toContain(notice.kind === "privacy-guard" ? notice.notice : "");
    const thread = await loadThread(KEY);
    expect(thread.history[0].text).not.toContain("1234567890123");
  });

  it("resends as plain text when LINE rejects the Flex reply, logging no message text", async () => {
    await seedPage();
    const { calls, handle } = setup([{ ok: false, status: 400 }]);
    await handle(textEvent(QUESTION));
    expect(calls.reply).toHaveLength(2);
    expect(calls.reply[1].token).toBe(calls.reply[0].token);
    expect(calls.reply[0].messages.some((m) => m.type === "flex")).toBe(true);
    expect(calls.reply[1].messages.length).toBeGreaterThan(0);
    expect(calls.reply[1].messages.every((m) => m.type === "text")).toBe(true);
    expect(json(calls.reply[1].messages)).toContain("100 บาท");
    const rejected = logged.filter((line) => line.includes("line_flex_rejected"));
    expect(rejected).toHaveLength(1);
    expect(JSON.parse(rejected[0])).toEqual({ event: "line_flex_rejected", status: 400 });
    expect(logged.join("\n")).not.toContain(QUESTION);
  });

  it("saves the thread even when the reply fails, and does not reply again", async () => {
    await seedPage();
    const { calls, handle } = setup([{ ok: false, status: 410 }]);
    await handle(textEvent(QUESTION));
    expect(calls.reply).toHaveLength(1);
    const thread = await loadThread(KEY);
    expect(thread.history.map((turn) => turn.role)).toEqual(["user", "assistant"]);
    const failed = logged.filter((line) => line.includes("line_reply_failed"));
    expect(failed.map((line) => JSON.parse(line))).toEqual([{ event: "line_reply_failed", status: 410 }]);
  });

  it("refuses a rate-limited user without running or saving the turn", async () => {
    process.env.RATE_LIMIT_PER_MIN = "0";
    try {
      const { calls, run, handle } = setup();
      await handle(textEvent(QUESTION));
      expect(lastReply(calls)).toEqual([rateLimitMessage()]);
      expect(run).not.toHaveBeenCalled();
      expect(await query("select * from line_threads")).toHaveLength(0);
    } finally {
      process.env.RATE_LIMIT_PER_MIN = "1000";
    }
  });

  it("saves a long assistant turn without splitting an emoji at the cut", async () => {
    const long = `${"ก".repeat(7999)}😀 ท้าย`;
    const reply: ChatMessage = { id: "M1", role: "assistant", parts: [{ type: "text", text: long }] };
    const { handle } = setup([], reply);
    await handle(textEvent(QUESTION));
    const thread = await loadThread(KEY);
    expect(thread.history).toHaveLength(2);
    const saved = thread.history[1].text;
    expect(saved.length).toBeLessThanOrEqual(8000);
    expect(saved).toBe("ก".repeat(7999));
    expect(/[\uD800-\uDFFF]/.test(saved)).toBe(false);
  });

  it("caps LINE answers per day", async () => {
    process.env.DAILY_LINE_LIMIT = "1";
    try {
      const { calls, run, handle } = setup();
      await handle(textEvent(QUESTION));
      expect(run).toHaveBeenCalledTimes(1);
      await handle(textEvent(QUESTION));
      expect(run).toHaveBeenCalledTimes(1);
      expect(lastReply(calls)).toEqual([dailyLimitMessage()]);
    } finally {
      delete process.env.DAILY_LINE_LIMIT;
    }
  });
});

describe("pipeline failure and retry", () => {
  it("replies with the error card, keeps the user turn, and retry answers it", async () => {
    await seedPage();
    const { calls, run, handle } = setup();
    // The fake provider fails once; the retry then runs against the working one.
    vi.spyOn(llmModule, "getLlm").mockImplementationOnce(() => {
      throw new Error(`provider down: ${QUESTION}`);
    });
    await handle(textEvent(QUESTION));
    expect(calls.reply).toHaveLength(1);
    expect(lastReply(calls)).toEqual([errorMessage()]);
    expect((await loadThread(KEY)).history).toEqual([{ role: "user", text: QUESTION }]);
    expect(logged.join("\n")).not.toContain(QUESTION);

    await handle(postbackEvent("retry"));
    expect(run).toHaveBeenCalledTimes(2);
    expect(calls.reply).toHaveLength(2);
    expect(json(lastReply(calls))).toContain("100 บาท");
    const thread = await loadThread(KEY);
    expect(thread.history.map((turn) => turn.role)).toEqual(["user", "assistant"]);
    expect(thread.history[0].text).toBe(QUESTION);
  });

  it("replies with the error card when the run hangs past the time limit, keeping the user turn", async () => {
    const { client, calls } = fakeClient();
    // Never settles unless its signal aborts, as runChat does.
    const run = vi.fn(
      (_body: unknown, signal?: AbortSignal) =>
        new Promise<ChatMessage>((_, reject) =>
          signal?.addEventListener("abort", () => reject(new ChatRunError("aborted"))),
        ),
    );
    const deps: LineDeps = { client, secret: SECRET, run, pipelineTimeoutMs: 50 };
    await handleLineEvent(textEvent(QUESTION), deps);
    expect(run.mock.calls[0][1]).toBeInstanceOf(AbortSignal);
    expect(calls.reply).toHaveLength(1);
    expect(lastReply(calls)).toEqual([errorMessage()]);
    expect((await loadThread(KEY)).history).toEqual([{ role: "user", text: QUESTION }]);
    expect(JSON.parse(logged.find((line) => line.includes("line_run_failed"))!)).toEqual({
      event: "line_run_failed",
      error: "ChatRunError",
    });
  });

  it("ends a real run whose model call hangs, with the error card", async () => {
    vi.spyOn(intentModule, "classify").mockImplementation(() => new Promise(() => undefined));
    const { client, calls } = fakeClient();
    const started = Date.now();
    await handleLineEvent(textEvent("สวัสดี"), { client, secret: SECRET, pipelineTimeoutMs: 50 });
    expect(Date.now() - started).toBeLessThan(2_000);
    expect(lastReply(calls)).toEqual([errorMessage()]);
    expect((await loadThread(KEY)).history).toEqual([{ role: "user", text: "สวัสดี" }]);
  });

  it("says there is nothing to retry when the last turn was answered", async () => {
    await saveThread(KEY, { history: [{ role: "user", text: "ถาม" }, { role: "assistant", text: "ตอบ" }] });
    const { calls, run, handle } = setup();
    await handle(postbackEvent("retry"));
    expect(run).not.toHaveBeenCalled();
    expect(calls.reply).toHaveLength(1);
    const [message] = lastReply(calls);
    expect(message.type).toBe("text");
    expect(lastReply(calls)).toHaveLength(1);
  });
});

describe("report flow", () => {
  it("asks for the district, then drafts the report from the stored thread without a classifier call", async () => {
    const { calls, handle } = setup();
    await handle(textEvent(REPORT));
    expect(json(lastReply(calls))).toContain(DISTRICT_QUESTION.th);
    expect((await loadThread(KEY)).history.at(-1)).toEqual({ role: "assistant", text: DISTRICT_QUESTION.th });

    const classify = vi.spyOn(intentModule, "classify");
    await handle(textEvent("บางนา"));
    expect(classify).not.toHaveBeenCalled();
    const thread = await loadThread(KEY);
    expect(thread.reportId).toMatch(/^R-/);
    expect(getDemoReport(thread.reportId!, "th")?.district.slug).toBe("bangna");
    expect(json(lastReply(calls))).toContain(`submit:${thread.reportId}`);
  });

  it("a location share after the district question drafts the report for that district", async () => {
    const { calls, handle } = setup();
    await handle(textEvent(REPORT));
    const classify = vi.spyOn(intentModule, "classify");
    await handle(locationEvent(BANGNA.lat, BANGNA.lng));
    expect(classify).not.toHaveBeenCalled();
    const messages = lastReply(calls);
    expect(messages[0]).toEqual(districtSetMessage("บางนา"));
    expect(messages.length).toBeLessThanOrEqual(5);
    const thread = await loadThread(KEY);
    expect(thread.district).toBe("bangna");
    expect(getDemoReport(thread.reportId!, "th")?.district.slug).toBe("bangna");
    expect(json(messages)).toContain(`submit:${thread.reportId}`);
  });

  it("submits a draft from the card's postback and shows the submitted report and its cases", async () => {
    const draft = draftDemoReport({ text: "ไฟดับหน้าบ้าน", district: "bangna", locale: "th" });
    await saveThread(KEY, { history: [{ role: "user", text: REPORT }], district: "bangna", reportId: draft.report_id });
    const { calls, run, handle } = setup();
    await handle(postbackEvent(`submit:${draft.report_id}`));
    expect(run).not.toHaveBeenCalled();
    expect(calls.reply).toHaveLength(1);
    const thread = await loadThread(KEY);
    expect(thread.reportId).toMatch(/^R-/);
    expect(thread.reportId).not.toBe(draft.report_id);
    expect(getDemoReport(thread.reportId!, "th")?.status).toBe("submitted");
    expect(thread.district).toBe("bangna");
    expect(thread.history.at(-1)).toEqual({ role: "assistant", text: `[sample report ${thread.reportId}: submitted]` });
    const reply = json(lastReply(calls));
    expect(reply).toContain(thread.reportId);
    const caseId = getDemoReport(thread.reportId!, "th")!.cases[0].case_id;
    expect(reply).toContain(caseId);
    expect(reply).not.toContain(`submit:`);
  });

  it("answers an already submitted or unknown report with a short text", async () => {
    const draft = draftDemoReport({ text: "ไฟดับหน้าบ้าน", district: "bangna", locale: "th" });
    const { calls, handle } = setup();
    await handle(postbackEvent(`submit:${draft.report_id}`));
    const submitted = (await loadThread(KEY)).reportId!;
    await handle(postbackEvent(`submit:${submitted}`));
    expect(lastReply(calls)).toHaveLength(1);
    expect(lastReply(calls)[0].type).toBe("text");
    await handle(postbackEvent("submit:R-NOPE0000"));
    expect(lastReply(calls)).toHaveLength(1);
    expect(lastReply(calls)[0].type).toBe("text");
    expect(calls.reply).toHaveLength(3);
  });
});

describe("location", () => {
  it("answers the stored place question with a places card", async () => {
    const { calls, handle } = setup();
    await handle(textEvent("สำนักงานเขตอยู่ที่ไหน"));
    expect(json(lastReply(calls))).toContain('"type":"location"');
    expect((await loadThread(KEY)).placeQuestion).toBe("สำนักงานเขตอยู่ที่ไหน");

    await handle(locationEvent(BANGNA.lat, BANGNA.lng));
    const messages = lastReply(calls);
    expect(messages[0]).toEqual(districtSetMessage("บางนา"));
    expect(messages.length).toBeLessThanOrEqual(5);
    expect(json(messages)).toContain(BANGNA.name_th);
    const thread = await loadThread(KEY);
    expect(thread.district).toBe("bangna");
    expect(thread.placeQuestion).toBeUndefined();
  });

  it("drops the confirmation, not the places card, when the continued answer fills all 5 messages", async () => {
    const block = (kind: string) => allFixtures.find((fixture) => fixture.block.kind === kind)!.block;
    const full: ChatMessage = {
      id: "M5",
      role: "assistant",
      parts: [
        { type: "data-block", id: "b1", data: block("privacy-guard") },
        { type: "data-block", id: "b2", data: block("text") },
        { type: "data-block", id: "b3", data: block("sources") },
        { type: "data-guidance", data: { text: "คำแนะนำทั่วไป" } },
        { type: "data-block", id: "b4", data: block("map-list") },
      ],
    };
    const composed = toLineMessages(full, { district: "bangna" }).messages;
    expect(composed).toHaveLength(5);
    const places = block("map-list");
    const placeName = places.kind === "map-list" ? places.places[0].name : "";
    expect(json(composed.at(-1))).toContain(placeName);

    await saveThread(KEY, {
      history: [{ role: "user", text: "สำนักงานเขตอยู่ที่ไหน" }, { role: "assistant", text: "ส่งตำแหน่ง" }],
      placeQuestion: "สำนักงานเขตอยู่ที่ไหน",
    });
    const { calls, run, handle } = setup([], full);
    await handle(locationEvent(BANGNA.lat, BANGNA.lng));
    expect(run).toHaveBeenCalledTimes(1);
    expect(run.mock.calls[0][0].context).toEqual({ district: "bangna" });
    const messages = lastReply(calls);
    expect(messages).toHaveLength(5);
    expect(messages).toEqual(composed);
    expect(messages).not.toContainEqual(districtSetMessage("บางนา"));
    expect((await loadThread(KEY)).district).toBe("bangna");
  });

  it("only confirms the district when nothing is waiting for it", async () => {
    await saveThread(KEY, { history: [{ role: "user", text: "ถาม" }, { role: "assistant", text: "ตอบ" }], reportId: "R-KEEP0000" });
    const { calls, run, handle } = setup();
    await handle(locationEvent(BANGNA.lat, BANGNA.lng));
    expect(run).not.toHaveBeenCalled();
    expect(lastReply(calls)).toEqual([districtSetMessage("บางนา")]);
    const thread = await loadThread(KEY);
    expect(thread.district).toBe("bangna");
    expect(thread.reportId).toBe("R-KEEP0000");
    expect(thread.history).toHaveLength(2);
  });

  it("answers the stored place question when a district chip is sent as text", async () => {
    const KHLONGTOEI = OFFICES.find((office) => office.districtSlug === "khlongtoei")!;
    const { calls, run, handle } = setup();
    await handle(textEvent("สำนักงานเขตใกล้ฉัน"));
    expect(json(lastReply(calls))).toContain('"text":"เขตคลองเตย"');
    expect((await loadThread(KEY)).placeQuestion).toBe("สำนักงานเขตใกล้ฉัน");

    await handle(textEvent("เขตคลองเตย"));
    expect(run).toHaveBeenCalledTimes(2);
    const body = run.mock.calls[1][0];
    expect(body.messages.at(-1)).toEqual({ role: "user", text: "สำนักงานเขตใกล้ฉัน" });
    expect(body.context).toEqual({ district: "khlongtoei" });
    const messages = lastReply(calls);
    expect(messages[0]).toEqual(districtSetMessage("คลองเตย"));
    expect(messages.length).toBeLessThanOrEqual(5);
    expect(json(messages)).toContain(KHLONGTOEI.name_th);
    const thread = await loadThread(KEY);
    expect(thread.district).toBe("khlongtoei");
    expect(thread.placeQuestion).toBeUndefined();
  });

  it("accepts a typed district name without the เขต prefix", async () => {
    await saveThread(KEY, {
      history: [{ role: "user", text: "สำนักงานเขตใกล้ฉัน" }, { role: "assistant", text: "ส่งตำแหน่ง" }],
      placeQuestion: "สำนักงานเขตใกล้ฉัน",
    });
    const { run, handle } = setup();
    await handle(textEvent(" บางนา "));
    expect(run).toHaveBeenCalledTimes(1);
    expect(run.mock.calls[0][0].messages.at(-1)?.text).toBe("สำนักงานเขตใกล้ฉัน");
    expect((await loadThread(KEY)).district).toBe("bangna");
  });

  it("does not hijack another question while a place question waits", async () => {
    await saveThread(KEY, {
      history: [{ role: "user", text: "สำนักงานเขตใกล้ฉัน" }, { role: "assistant", text: "ส่งตำแหน่ง" }],
      placeQuestion: "สำนักงานเขตใกล้ฉัน",
    });
    const { run, handle } = setup();
    await handle(textEvent(QUESTION));
    await handle(textEvent("ค่าธรรมเนียมทำบัตรที่เขตบางนาเท่าไหร่"));
    expect(run).toHaveBeenCalledTimes(2);
    expect(run.mock.calls[0][0].messages.at(-1)?.text).toBe(QUESTION);
    expect(run.mock.calls[0][0].context).toEqual({});
    expect(run.mock.calls[1][0].messages.at(-1)?.text).toBe("ค่าธรรมเนียมทำบัตรที่เขตบางนาเท่าไหร่");
    expect((await loadThread(KEY)).district).toBeUndefined();
  });

  it("leaves a district chip to the report flow when the district question is pending", async () => {
    await saveThread(KEY, {
      history: [{ role: "user", text: REPORT }, { role: "assistant", text: DISTRICT_QUESTION.th }],
      placeQuestion: "สำนักงานเขตใกล้ฉัน",
    });
    const { calls, run, handle } = setup();
    await handle(textEvent("เขตบางนา"));
    expect(run).toHaveBeenCalledTimes(1);
    expect(run.mock.calls[0][0].messages.at(-1)?.text).toBe("เขตบางนา");
    const thread = await loadThread(KEY);
    expect(thread.reportId).toMatch(/^R-/);
    expect(json(lastReply(calls))).toContain(`submit:${thread.reportId}`);
  });

  it("says when the location is outside Bangkok", async () => {
    const { calls, run, handle } = setup();
    await handle(locationEvent(18.7883, 98.9853));
    expect(run).not.toHaveBeenCalled();
    expect(lastReply(calls)).toHaveLength(1);
    expect(lastReply(calls)[0].type).toBe("text");
    expect((await loadThread(KEY)).district).toBeUndefined();
  });
});

describe("other events", () => {
  it("welcomes a follower and forgets an unfollower", async () => {
    const { calls, handle } = setup();
    await handle({ ...base(), type: "follow" });
    expect(lastReply(calls)).toEqual(welcomeMessages());
    await saveThread(KEY, { history: [{ role: "user", text: "เก่า" }] });
    await handle({ webhookEventId: "E-unfollow", source: { type: "user", userId: USER }, type: "unfollow" });
    expect(await query("select * from line_threads")).toHaveLength(0);
    expect(calls.reply).toHaveLength(1);
  });

  it("replies to an image with the text-and-location-only note", async () => {
    const { calls, run, handle } = setup();
    await handle({ ...base(), type: "message", message: { type: "other" } });
    expect(lastReply(calls)).toEqual([unsupportedMessage()]);
    expect(run).not.toHaveBeenCalled();
  });

  it("ignores group and room sources entirely", async () => {
    const { calls, run, handle } = setup();
    await handle(textEvent(QUESTION, { type: "group", userId: USER }));
    await handle(textEvent(QUESTION, { type: "room", userId: USER }));
    expect(calls.reply).toEqual([]);
    expect(calls.loading).toEqual([]);
    expect(run).not.toHaveBeenCalled();
    expect(await query("select * from line_threads")).toHaveLength(0);
  });

  it("ignores a postback without data and an event without a user id", async () => {
    const { calls, run, handle } = setup();
    await handle({ ...base(), type: "postback", postback: {} } as unknown as LineEvent);
    await expect(handle(textEvent(QUESTION, { type: "user" }))).resolves.toBeUndefined();
    expect(calls.reply).toEqual([]);
    expect(calls.loading).toEqual([]);
    expect(run).not.toHaveBeenCalled();
    expect(logged.filter((line) => line.includes("line_error"))).toEqual([]);
  });

  it("ignores an unknown postback", async () => {
    const { calls, run, handle } = setup();
    await handle(postbackEvent("something-else"));
    expect(calls.reply).toEqual([]);
    expect(run).not.toHaveBeenCalled();
  });

  it("never throws out of the handler, and logs only the error name", async () => {
    const { client, calls } = fakeClient();
    const failing: LineClient = {
      ...client,
      reply: async (token, messages) => {
        calls.reply.push({ token, messages });
        throw new TypeError("socket closed");
      },
    };
    await expect(handleLineEvent(textEvent(QUESTION), { client: failing, secret: SECRET })).resolves.toBeUndefined();
    expect(calls.reply).toHaveLength(1);
    const errors = logged.filter((line) => line.includes("line_error"));
    expect(errors.map((line) => JSON.parse(line))).toEqual([{ event: "line_error", type: "message", error: "TypeError" }]);
  });
});

describe("dev gallery", () => {
  afterEach(() => {
    delete process.env.LINE_DEV_GALLERY;
  });

  it("pages every fixture card, at most 5 messages a page", () => {
    let page = 1;
    let more = true;
    while (more) {
      const { messages, hasMore } = galleryPage(page);
      expect(messages.length).toBeGreaterThan(0);
      expect(messages.length).toBeLessThanOrEqual(5);
      more = hasMore;
      page += 1;
    }
    expect(page).toBeGreaterThan(3);
    expect(galleryPage(page).messages).toEqual([]);
  });

  it("replies with a gallery page when the flag is on", async () => {
    process.env.LINE_DEV_GALLERY = "on";
    const { calls, run, handle } = setup();
    await handle(textEvent("!gallery"));
    await handle(textEvent("!gallery 2"));
    expect(run).not.toHaveBeenCalled();
    expect(calls.reply[0].messages).toEqual(galleryPage(1).messages);
    expect(calls.reply[1].messages).toEqual(galleryPage(2).messages);
    expect(calls.reply[0].messages.length).toBeLessThanOrEqual(5);
    expect(json(calls.reply[0].messages)).not.toEqual(json(calls.reply[1].messages));
  });

  it("treats !gallery as an ordinary question when the flag is off", async () => {
    const { run, handle } = setup();
    await handle(textEvent("!gallery"));
    expect(run).toHaveBeenCalledTimes(1);
  });
});

describe("emergency numbers shortcut", () => {
  const NUMBERS = ["tel:1669", "tel:191", "tel:1323", "tel:1300"];
  const usage = async () =>
    query<{ line_requests: number }>("select line_requests from usage_daily where day = current_date");

  it("answers with the numbers card without the model, a slot, the loading animation or the thread", async () => {
    const history: { role: "user" | "assistant"; text: string }[] = [
      { role: "user", text: "สวัสดี" },
      { role: "assistant", text: "สวัสดีค่ะ" },
    ];
    await saveThread(KEY, { history, district: "bangna" });
    const before = await loadThread(KEY);
    const { calls, run, handle } = setup();
    const event = textEvent(EMERGENCY_COMMAND);
    await handle(event);

    expect(calls.reply).toHaveLength(1);
    expect(calls.reply[0].token).toBe(event.replyToken);
    const s = json(calls.reply[0].messages);
    for (const n of NUMBERS) expect(s).toContain(n);
    expect(s).not.toContain('"type":"location"');
    expect(run).not.toHaveBeenCalled();
    expect(calls.loading).toEqual([]);
    expect(await usage()).toHaveLength(0);
    expect(await loadThread(KEY)).toEqual(before);
    expect(logged.join("\n")).not.toContain(USER);
  });

  it("does not create a thread for a new user", async () => {
    const { handle } = setup();
    await handle(textEvent(EMERGENCY_COMMAND));
    expect(await query("select * from line_threads")).toHaveLength(0);
  });

  it("still answers with the daily cap exhausted", async () => {
    process.env.DAILY_LINE_LIMIT = "1";
    try {
      const { calls, run, handle } = setup();
      await handle(textEvent(QUESTION));
      expect(run).toHaveBeenCalledTimes(1);
      await handle(textEvent(EMERGENCY_COMMAND));
      expect(json(lastReply(calls))).toContain("tel:1669");
      expect((await usage())[0].line_requests).toBe(1);
    } finally {
      delete process.env.DAILY_LINE_LIMIT;
    }
  });

  it("still answers when rate limited", async () => {
    process.env.RATE_LIMIT_PER_MIN = "0";
    try {
      const { calls, handle } = setup();
      await handle(textEvent(EMERGENCY_COMMAND));
      expect(json(lastReply(calls))).toContain("tel:1300");
    } finally {
      process.env.RATE_LIMIT_PER_MIN = "1000";
    }
  });

  it("ignores surrounding whitespace", async () => {
    const { calls, run, handle } = setup();
    await handle(textEvent(` ${EMERGENCY_COMMAND} `));
    expect(json(lastReply(calls))).toContain("tel:191");
    expect(run).not.toHaveBeenCalled();
  });

  it("sends anything else through the normal pipeline", async () => {
    const { run, handle } = setup();
    await handle(textEvent(`${EMERGENCY_COMMAND} กทม.`));
    expect(run).toHaveBeenCalledTimes(1);
  });

  it("falls back to plain text with the four numbers when LINE rejects the card", async () => {
    const { calls, handle } = setup([{ ok: false, status: 400 }]);
    await handle(textEvent(EMERGENCY_COMMAND));
    expect(calls.reply).toHaveLength(2);
    expect(calls.reply[1].messages.every((m) => m.type === "text")).toBe(true);
    const s = json(calls.reply[1].messages);
    for (const n of ["1669", "191", "1323", "1300"]) expect(s).toContain(n);
  });
});

describe("distress wording when the model cannot answer", () => {
  const DISTRESS = "ช่วยด้วย หายใจไม่ออก";
  const count = (haystack: string, needle: string) => haystack.split(needle).length - 1;
  /** The card the pipeline itself would show first for this text. */
  const card = () => {
    const block = detectEmergency(DISTRESS, "th")!;
    const message: ChatMessage = { id: "e", role: "assistant", parts: [{ type: "data-block", data: block }] };
    return toLineMessages(message, {}).messages;
  };

  it("puts the numbers card before the daily-limit text", async () => {
    process.env.DAILY_LINE_LIMIT = "1";
    try {
      const { calls, run, handle } = setup();
      await handle(textEvent(QUESTION));
      await handle(textEvent(DISTRESS));
      expect(run).toHaveBeenCalledTimes(1);
      expect(calls.reply).toHaveLength(2);
      expect(lastReply(calls)).toEqual([...card(), dailyLimitMessage()]);
      expect(json(lastReply(calls))).toContain("tel:1669");
      expect(logged.join("\n")).not.toContain(DISTRESS);
    } finally {
      delete process.env.DAILY_LINE_LIMIT;
    }
  });

  it("puts the numbers card before the rate-limit text", async () => {
    process.env.RATE_LIMIT_PER_MIN = "0";
    try {
      const { calls, run, handle } = setup();
      await handle(textEvent(DISTRESS));
      expect(run).not.toHaveBeenCalled();
      expect(lastReply(calls)).toEqual([...card(), rateLimitMessage()]);
      expect(await query("select * from line_threads")).toHaveLength(0);
    } finally {
      process.env.RATE_LIMIT_PER_MIN = "1000";
    }
  });

  it("puts the numbers card before the error card when the run fails, and keeps the turn for retry", async () => {
    const { client, calls } = fakeClient();
    const run = vi.fn(() => Promise.reject(new ChatRunError("pipeline_error")));
    await handleLineEvent(textEvent(DISTRESS), { client, secret: SECRET, run });
    expect(lastReply(calls)).toEqual([...card(), errorMessage()]);
    expect(lastReply(calls).at(-1)?.quickReply).toEqual(errorMessage().quickReply);
    expect((await loadThread(KEY)).history).toEqual([{ role: "user", text: DISTRESS }]);
  });

  it("puts the numbers card before the error card when loading the thread fails", async () => {
    const { client, calls } = fakeClient();
    const run = vi.fn(runChat);
    const threads = await import("@/server/db");
    const spy = vi.spyOn(threads, "query").mockRejectedValue(new Error("relation line_threads does not exist"));
    await handleLineEvent(textEvent(DISTRESS), { client, secret: SECRET, run });
    spy.mockRestore();
    expect(run).not.toHaveBeenCalled();
    expect(lastReply(calls)).toEqual([...card(), errorMessage()]);
  });

  it("falls back to plain numbers and the limit text when LINE rejects the card", async () => {
    process.env.RATE_LIMIT_PER_MIN = "0";
    try {
      const { calls, handle } = setup([{ ok: false, status: 400 }]);
      await handle(textEvent(DISTRESS));
      expect(calls.reply).toHaveLength(2);
      expect(calls.reply[1].messages.every((m) => m.type === "text")).toBe(true);
      const s = json(calls.reply[1].messages);
      expect(s).toContain("1669");
      expect(calls.reply[1].messages.at(-1)).toEqual(rateLimitMessage());
    } finally {
      process.env.RATE_LIMIT_PER_MIN = "1000";
    }
  });

  it("shows the pipeline's own card once when the model answers", async () => {
    const { calls, run, handle } = setup();
    await handle(textEvent(DISTRESS));
    expect(run).toHaveBeenCalledTimes(1);
    const reply = json(lastReply(calls));
    expect(count(reply, "tel:1669")).toBe(count(json(card()), "tel:1669"));
  });

  it("adds no card to a normal question's limit text", async () => {
    process.env.RATE_LIMIT_PER_MIN = "0";
    try {
      const { calls, handle } = setup();
      await handle(textEvent(QUESTION));
      expect(lastReply(calls)).toEqual([rateLimitMessage()]);
    } finally {
      process.env.RATE_LIMIT_PER_MIN = "1000";
    }
  });
});

describe("ask shortcut", () => {
  const usage = async () =>
    query<{ line_requests: number }>("select line_requests from usage_daily where day = current_date");

  it("covers the rich-menu cell and the welcome chip", () => {
    expect(RICH_MENU_ENTRIES[0].text).toBe(ASK_COMMAND);
    const chips = welcomeMessages()[0].quickReply!.items.map((item) => item.action);
    expect(chips.some((action) => action.type === "message" && action.text === ASK_CHIP)).toBe(true);
  });

  it("offers exactly 3 example questions that fit LINE's limits", () => {
    const message = askPromptMessage();
    expect(message.type).toBe("text");
    const items = message.quickReply!.items;
    expect(items).toHaveLength(3);
    for (const { action } of items) {
      expect(action.type).toBe("message");
      if (action.type !== "message") continue;
      expect(action.text.trim()).not.toBe("");
      expect(Array.from(action.text).length).toBeLessThanOrEqual(300);
      expect(Array.from(action.label).length).toBeLessThanOrEqual(20);
      // A label that had to be cut would end in "…": the chips show the whole question.
      expect(action.label).toBe(action.text);
    }
  });

  it.each([ASK_COMMAND, ASK_CHIP, `  ${ASK_COMMAND} `, ` ${ASK_CHIP}  `])(
    "answers %j with the prompt, no model, no slot and no thread access",
    async (command) => {
      const history: { role: "user" | "assistant"; text: string }[] = [
        { role: "user", text: "สวัสดี" },
        { role: "assistant", text: "สวัสดีค่ะ" },
      ];
      await saveThread(KEY, { history, district: "bangna", placeQuestion: "สำนักงานเขตใกล้ฉัน" });
      const before = await loadThread(KEY);
      const { calls, run, handle } = setup();
      const event = textEvent(command);
      await handle(event);
      expect(calls.reply).toHaveLength(1);
      expect(calls.reply[0].token).toBe(event.replyToken);
      expect(calls.reply[0].messages).toEqual([askPromptMessage()]);
      expect(run).not.toHaveBeenCalled();
      expect(calls.loading).toEqual([]);
      expect(await usage()).toHaveLength(0);
      expect(await loadThread(KEY)).toEqual(before);
    },
  );

  it("still answers with the daily cap exhausted and when rate limited", async () => {
    process.env.DAILY_LINE_LIMIT = "1";
    process.env.RATE_LIMIT_PER_MIN = "0";
    try {
      const { calls, run, handle } = setup();
      await handle(textEvent(ASK_COMMAND));
      await handle(textEvent(ASK_CHIP));
      expect(run).not.toHaveBeenCalled();
      expect(calls.reply.map((r) => r.messages)).toEqual([[askPromptMessage()], [askPromptMessage()]]);
    } finally {
      delete process.env.DAILY_LINE_LIMIT;
      process.env.RATE_LIMIT_PER_MIN = "1000";
    }
  });

  it("sends a longer message that contains the phrase through the pipeline", async () => {
    const { run, handle } = setup();
    await handle(textEvent(`${ASK_CHIP} ทำบัตรประชาชน`));
    await handle(textEvent(`${ASK_COMMAND}ค่ะ`));
    expect(run).toHaveBeenCalledTimes(2);
  });
});
