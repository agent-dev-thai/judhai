/**
 * One LINE webhook event → at most one reply. Text runs the chat pipeline in-process; location (or a
 * district sent as text while a place question waits) sets the thread's district and continues the
 * question that needed it; postbacks retry or submit a mock report.
 * Logs carry event types, error names and status codes only: never message text, never a LINE user ID.
 */
import type { BlockData } from "@/components/blocks/types";
import { findDistrictInText, getDemoDistrict, getDemoReportCases, submitDemoReport } from "@/lib/demo-cases";
import { messageText, MAX_TURNS } from "@/lib/chat-transport";
import type { ChatMessage, Report } from "@/lib/chat-types";
import { nearestDistrict } from "@/lib/district-geo";
import { detectEmergency, emergencyDirectory, redact } from "@/server/blocks";
import { allowRequest, MAX_MESSAGE_CHARS, type ChatRequest } from "@/server/chat";
import { runChat } from "@/server/chat-fold";
import { config } from "@/server/config";
import { DISTRICT_QUESTION } from "@/server/report";
import { takeLineSlot } from "@/server/usage";
import type { LineClient } from "./client";
import {
  clearedMessage,
  dailyLimitMessage,
  districtSetMessage,
  errorMessage,
  rateLimitMessage,
  toFallbackMessages,
  toLineMessages,
  tooLongMessage,
  unsupportedMessage,
  welcomeMessages,
} from "./flex/compose";
import { fitMessages } from "./flex/limits";
import { galleryPage } from "./gallery";
import { clearThread, loadThread, saveThread, userKey, type Thread } from "./threads";
import { EMERGENCY_COMMAND } from "./rich-menu";
import { askPromptMessage, isAskCommand } from "./shortcuts";
import type { LineEvent, LineMessage } from "./types";

export type LineDeps = {
  client: LineClient;
  secret: string;
  run?: typeof runChat;
  /** For tests; PIPELINE_TIMEOUT_MS otherwise. */
  pipelineTimeoutMs?: number;
};

/** The pipeline's per-turn limit (`chatRequestSchema`). */
const MAX_TURN_CHARS = 8000;
/**
 * A run still going after this long is aborted and answered with the error card, so the turn is saved and
 * the reply sent well before the function's 60 s limit (the route stops starting new events at 50 s).
 */
const PIPELINE_TIMEOUT_MS = 40_000;
/** A reply holds at most 5 messages. */
const MAX_MESSAGES = 5;
const CLEAR_COMMANDS = new Set(["ล้างประวัติ", "เริ่มใหม่"]);
const GALLERY = /^!gallery(?:\s+(\d+))?$/i;

const OUTSIDE_BANGKOK = "ตำแหน่งนี้อยู่นอกกรุงเทพฯ ตอนนี้ระบบช่วยได้เฉพาะพื้นที่กรุงเทพฯ ค่ะ พิมพ์ชื่อเขตแทนได้เลย";
const NOTHING_TO_RETRY = "ไม่มีคำถามค้างให้ลองใหม่ค่ะ พิมพ์คำถามได้เลย";
const ALREADY_SUBMITTED = "เรื่องนี้ส่งแล้ว (จำลอง) พิมพ์ “ติดตามเรื่อง” เพื่อดูสถานะได้ค่ะ";
const REPORT_NOT_FOUND = "ไม่พบร่างเรื่องนี้ ลองแจ้งปัญหาใหม่อีกครั้งค่ะ";
const NO_GALLERY_PAGE = "ไม่มีหน้านี้ในแกลเลอรี";

type Turn = Thread["history"][number];

/** One event's state: the reply token is single-use, so `replied` is set before the first attempt. */
type Ctx = { deps: LineDeps; userId: string; key: string; token?: string; replied: boolean };

function log(fields: Record<string, unknown>) {
  console.log(JSON.stringify(fields));
}

const errorName = (error: unknown) => (error instanceof Error ? error.name : "unknown");
const text = (value: string): LineMessage => ({ type: "text", text: value });
/**
 * At most MAX_TURN_CHARS UTF-16 units (the schema's `max`), cut between code points: a lone surrogate
 * would make Postgres reject the jsonb history and lose the turn.
 */
function clampTurn(value: string): string {
  if (value.length <= MAX_TURN_CHARS) return value;
  const cut = value.slice(0, MAX_TURN_CHARS);
  return /[\uD800-\uDBFF]$/.test(cut) ? cut.slice(0, -1) : cut;
}

/**
 * Replies once. A 400 means LINE rejected the messages without using the token, so `fallback` (plain
 * text) is sent with the same token; any other failure is logged by status and dropped (never pushed).
 */
async function send(ctx: Ctx, messages: LineMessage[], fallback?: () => LineMessage[]): Promise<void> {
  if (ctx.replied || !ctx.token) return;
  ctx.replied = true;
  const result = await ctx.deps.client.reply(ctx.token, messages);
  if (result.ok) return;
  if (result.status === 400 && fallback) {
    log({ event: "line_flex_rejected", status: result.status });
    const second = await ctx.deps.client.reply(ctx.token, fallback());
    if (!second.ok) log({ event: "line_reply_failed", status: second.status });
    return;
  }
  log({ event: "line_reply_failed", status: result.status });
}

export async function handleLineEvent(event: LineEvent, deps: LineDeps): Promise<void> {
  let ctx: Ctx | undefined;
  try {
    const userId = event.source?.userId;
    if (event.source?.type !== "user" || typeof userId !== "string" || !userId) return;
    ctx = { deps, userId, key: userKey(userId, deps.secret), token: event.replyToken, replied: false };
    await dispatch(event, ctx);
  } catch (error) {
    log({ event: "line_error", type: event?.type, error: errorName(error) });
    if (!ctx) return;
    try {
      await send(ctx, [errorMessage()]);
    } catch (again) {
      log({ event: "line_error", type: event.type, error: errorName(again) });
    }
  }
}

async function dispatch(event: LineEvent, ctx: Ctx): Promise<void> {
  switch (event.type) {
    case "unfollow":
      await clearThread(ctx.key);
      return;
    case "follow":
      await send(ctx, welcomeMessages());
      return;
    case "postback": {
      const data: unknown = event.postback?.data;
      // A postback without data is not one of ours: ignored like any unknown postback.
      if (typeof data === "string") await onPostback(ctx, data);
      return;
    }
    case "message": {
      const message = event.message;
      if (message.type === "text") await onText(ctx, message.text);
      else if (message.type === "location") await onLocation(ctx, message.latitude, message.longitude);
      else await send(ctx, [unsupportedMessage()]);
      return;
    }
  }
}

async function onText(ctx: Ctx, raw: string): Promise<void> {
  const question = raw.trim();
  if (!question) return;
  if (CLEAR_COMMANDS.has(question)) {
    await clearThread(ctx.key);
    await send(ctx, [clearedMessage()]);
    return;
  }
  if (question === EMERGENCY_COMMAND) {
    // A static reply: no model, no rate limit, no daily slot and no thread access, so it always works.
    const message = emergencyMessage();
    await send(ctx, toLineMessages(message, {}).messages, () => toFallbackMessages(message));
    return;
  }
  if (isAskCommand(question)) {
    // Static too: a prompt with example questions instead of a guess at what the bare phrase means.
    await send(ctx, [askPromptMessage()]);
    return;
  }
  const gallery = config().line.devGallery ? GALLERY.exec(question) : null;
  if (gallery) {
    const { messages } = galleryPage(Number(gallery[1] ?? 1));
    await send(ctx, messages.length > 0 ? messages : [text(NO_GALLERY_PAGE)]);
    return;
  }
  const named = districtReply(question);
  if (named) {
    const thread = await loadThread(ctx.key);
    // A district chip or a typed district answers a waiting place question, as a location share does. The
    // report flow's own district question keeps its answer.
    const { placeQuestion } = thread;
    if (placeQuestion && !awaitsReportDistrict(thread)) {
      const next = { ...thread, district: named.slug, placeQuestion };
      await saveThread(ctx.key, next);
      await askPlaceQuestion(ctx, next, districtSetMessage(named.name_th));
      return;
    }
    await ask(ctx, question, { thread });
    return;
  }
  await ask(ctx, question);
}

/** Filler around a district name in a short reply: "เขต", "district", polite endings, spaces and punctuation. */
const DISTRICT_FILLER = /เขต|district|ค่ะ|ครับ|คะ|ค่า|นะ|จ้า|[\s\-.,()!?]/gi;

/**
 * The district a reply consists of ("เขตคลองเตย", "บางนา", "Khlong Toei"). A longer message that only
 * mentions a district is a new question, so it is not one.
 */
function districtReply(text: string): { slug: string; name_th: string } | null {
  const slug = findDistrictInText(text);
  const district = slug ? getDemoDistrict(slug, "th") : null;
  if (!district) return null;
  const squashed = text.toLowerCase().replace(/[\s\-.]/g, "");
  const rest = squashed
    .replace(district.name_th, "")
    .replace(district.name_en.toLowerCase().replace(/[\s\-.]/g, ""), "")
    .replace(DISTRICT_FILLER, "");
  return rest === "" ? { slug: district.slug, name_th: district.name_th } : null;
}

const awaitsReportDistrict = (thread: Thread) => {
  const last = thread.history.at(-1);
  return last?.role === "assistant" && last.text === DISTRICT_QUESTION.th;
};

/** Runs the stored place question again for the thread's (new) district; the confirmation goes first when there is room. */
async function askPlaceQuestion(ctx: Ctx, thread: Thread & { placeQuestion: string }, confirm: LineMessage) {
  const { placeQuestion, ...rest } = thread;
  await ask(ctx, placeQuestion, { thread: rest, prefix: [confirm] });
}

function emergencyMessage(block: BlockData = emergencyDirectory("th")): ChatMessage {
  return { id: "line-emergency", role: "assistant", parts: [{ type: "data-block", data: block }] };
}

type Reply = (messages: LineMessage[], fallback?: () => LineMessage[]) => Promise<void>;

/**
 * The guarded pipeline call shared by text, retry and location: length, rate limit, daily cap, then the
 * run. `thread` is the state to build on (default: the stored one). `prefix` goes before a reply only
 * when there is room: a full reply keeps its own messages, so the card the prefix is about is never pushed out.
 *
 * A question that reads as an emergency gets the numbers card before a rate-limit, daily-limit or error
 * reply, so a guard or a failure never withholds the numbers. When the model runs, the pipeline shows the
 * card itself. Detection reads the text in memory only; it is never logged or stored.
 */
async function ask(ctx: Ctx, question: string, o: { thread?: Thread; prefix?: LineMessage[] } = {}): Promise<void> {
  const prefix = o.prefix ?? [];
  const withPrefix = (messages: LineMessage[]) =>
    fitMessages(messages.length + prefix.length <= MAX_MESSAGES ? [...prefix, ...messages] : messages);
  const reply: Reply = (messages, fallback) => send(ctx, withPrefix(messages), fallback && (() => withPrefix(fallback())));
  const block = detectEmergency(question, "th");
  const card = block ? emergencyMessage(block) : null;
  const notice = (message: LineMessage) =>
    card
      ? reply([...toLineMessages(card, {}).messages, message], () => [...toFallbackMessages(card), message])
      : reply([message]);

  if (!card) return answer(ctx, question, o.thread, reply, notice);
  try {
    await answer(ctx, question, o.thread, reply, notice);
  } catch (error) {
    // Any other failure (a database error, say) still sends the numbers, if nothing was sent yet.
    log({ event: "line_ask_failed", error: errorName(error) });
    await notice(errorMessage());
  }
}

async function answer(
  ctx: Ctx,
  question: string,
  stored: Thread | undefined,
  reply: Reply,
  notice: (message: LineMessage) => Promise<void>,
): Promise<void> {
  if (question.length > MAX_MESSAGE_CHARS) return reply([tooLongMessage()]);
  if (!allowRequest(ctx.key)) return notice(rateLimitMessage());
  if (!(await takeLineSlot())) return notice(dailyLimitMessage());
  startLoading(ctx);

  const thread = stored ?? (await loadThread(ctx.key));
  const userTurn: Turn = { role: "user", text: redact(question).text };
  const body: ChatRequest = {
    messages: [...thread.history.slice(-(MAX_TURNS - 1)), { role: "user", text: question }],
    locale: "th",
    context: {
      ...(thread.district ? { district: thread.district } : {}),
      ...(thread.reportId ? { report_id: thread.reportId } : {}),
    },
  };

  let message: ChatMessage;
  try {
    const signal = AbortSignal.timeout(ctx.deps.pipelineTimeoutMs ?? PIPELINE_TIMEOUT_MS);
    message = await (ctx.deps.run ?? runChat)(body, signal);
  } catch (error) {
    // The history ends with this user turn, so the error card's retry chip can run it again.
    log({ event: "line_run_failed", error: errorName(error) });
    await saveThread(ctx.key, { ...thread, history: [...thread.history, userTurn] });
    return notice(errorMessage());
  }

  const composed = toLineMessages(message, { district: thread.district });
  const assistant = clampTurn(messageText(message));
  const next: Thread = {
    history: [...thread.history, userTurn, ...(assistant ? [{ role: "assistant" as const, text: assistant }] : [])],
    ...(thread.district ? { district: thread.district } : {}),
    ...((composed.reportId ?? thread.reportId) ? { reportId: composed.reportId ?? thread.reportId } : {}),
    ...(composed.askedForLocation ? { placeQuestion: userTurn.text } : {}),
  };
  // Reply first (the token expires), but save the turn whatever happens to the reply.
  try {
    await reply(composed.messages, () => toFallbackMessages(message));
  } finally {
    await saveThread(ctx.key, next);
  }
}

/** Best effort: the loading animation never delays or fails the answer. */
function startLoading(ctx: Ctx) {
  try {
    void ctx.deps.client.startLoading(ctx.userId).catch(() => undefined);
  } catch {
    // ignored
  }
}

/**
 * Stores the district, then continues what was waiting for it: the report flow's district question
 * gets "เขต…" as the user's answer; a stored place question is asked again; otherwise a confirmation.
 */
async function onLocation(ctx: Ctx, latitude: number, longitude: number): Promise<void> {
  const found = nearestDistrict(latitude, longitude);
  if (!found) {
    await send(ctx, [text(OUTSIDE_BANGKOK)]);
    return;
  }
  const thread: Thread = { ...(await loadThread(ctx.key)), district: found.slug };
  // Saved first, so the district (and a waiting place question) survive a rate limit or the daily cap.
  await saveThread(ctx.key, thread);
  const confirm = districtSetMessage(found.name_th);
  if (awaitsReportDistrict(thread)) {
    await ask(ctx, `เขต${found.name_th}`, { thread, prefix: [confirm] });
  } else if (thread.placeQuestion) {
    await askPlaceQuestion(ctx, { ...thread, placeQuestion: thread.placeQuestion }, confirm);
  } else {
    await send(ctx, [confirm]);
  }
}

async function onPostback(ctx: Ctx, data: string): Promise<void> {
  if (data === "retry") {
    const thread = await loadThread(ctx.key);
    const last = thread.history.at(-1);
    if (last?.role !== "user") {
      await send(ctx, [text(NOTHING_TO_RETRY)]);
      return;
    }
    await ask(ctx, last.text, { thread: { ...thread, history: thread.history.slice(0, -1) } });
    return;
  }
  if (data.startsWith("submit:")) {
    await onSubmit(ctx, data.slice("submit:".length));
  }
  // Any other postback is not ours: no reply.
}

/** The mock submit, shown as the web shows it: the submitted report, then its cases' status. */
async function onSubmit(ctx: Ctx, id: string): Promise<void> {
  const result = submitDemoReport(id, undefined, "th");
  if ("error" in result) {
    await send(ctx, [text(result.error === "already_submitted" ? ALREADY_SUBMITTED : REPORT_NOT_FOUND)]);
    return;
  }
  const message = submittedMessage(result.report);
  const thread = await loadThread(ctx.key);
  const composed = toLineMessages(message, { district: thread.district });
  const next: Thread = {
    history: [...thread.history, { role: "assistant", text: clampTurn(messageText(message)) }],
    ...(thread.district ? { district: thread.district } : {}),
    reportId: result.report.report_id,
  };
  try {
    await send(ctx, composed.messages, () => toFallbackMessages(message));
  } finally {
    await saveThread(ctx.key, next);
  }
}

function submittedMessage(report: Report): ChatMessage {
  const cases = getDemoReportCases(report.report_id, "th") ?? [];
  return {
    id: `line-submit-${report.report_id}`,
    role: "assistant",
    parts: [
      { type: "data-report", data: report },
      ...(cases.length > 0 ? [{ type: "data-case-status" as const, data: { cases } }] : []),
    ],
  };
}
