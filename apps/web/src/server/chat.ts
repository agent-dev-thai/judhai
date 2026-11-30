/**
 * POST /api/chat: intent → retrieve → answer, streamed in the AI SDK UI message
 * stream protocol. The server keeps nothing: the client sends the recent turns.
 */
import { createUIMessageStream, createUIMessageStreamResponse, type InferUIMessageChunk } from "ai";
import { z } from "zod";

import type { AnswerData, ChatMessage } from "@/lib/chat-types";
import { AGE_BANDS } from "@/lib/reader";
import { aboutReply, helpText } from "@/server/about";
import { answer, type AnswerChunk, type AnswerResult } from "@/server/answer";
import { bookingReply, bookingStep } from "@/server/booking";
import {
  detectEmergency,
  hotlineBlock,
  locationReplyDistrict,
  locationRequestBlock,
  placesBlock,
  privacyBlock,
  quickRepliesBlock,
  redact,
  wantsHotline,
  wantsPlace,
} from "@/server/blocks";
import { config } from "@/server/config";
import { docReaderReply, imageDataUrlSchema, parseImage, questionWithScene } from "@/server/doc-reader";
import { answerCards, cardReplyIntent } from "@/server/enrich";
import { newId } from "@/server/ids";
import { classify, keywordIntent, type IntentResult } from "@/server/intent";
import { liveSession } from "@/server/live-blocks";
import { getLlm, type Turn } from "@/server/llm";
import { clarifyText, isPlanReply, makePlan, mergeHits, type PlanTask } from "@/server/plan";
import { findPlaybook, pinnedHits, playbookPlan } from "@/server/playbook";
import { pendingIntent, reportReply, statusReply, type StatusOutcome } from "@/server/report";
import { type Hit, retrieve } from "@/server/retrieve";
import {
  caseStatusLines,
  clarifyLine,
  createSpokenWriter,
  DAILY_LIMIT_LINE,
  HELP_LINES,
  reportLines,
  STATUS_LINES,
} from "@/server/spoken";
import { signingAvailable } from "@/server/speech/sign";
import { newTimings, timed } from "@/server/timing";

export const MAX_MESSAGE_CHARS = 1000;

export const chatRequestSchema = z
  .object({
    messages: z
      .array(
        z.object({
          role: z.enum(["user", "assistant"]),
          text: z.string().max(8000),
          /** A photo of a document (C29), on the newest user message only. Read once, never kept. */
          image: imageDataUrlSchema.optional(),
        }),
      )
      .min(1)
      .max(12),
    locale: z.enum(["th", "en"]).default("th"),
    thread_id: z.string().max(64).optional(),
    context: z
      .object({
        district: z.string().max(64).optional(),
        report_id: z.string().max(16).optional(),
        /** The reader's own choice, kept in their browser. Shapes the answer's wording only; never logged. */
        age_band: z.enum(AGE_BANDS).optional(),
      })
      .default({}),
    /** Voice mode: also stream signed `data-spoken` lines, first. Honoured for Thai only. */
    voice: z.boolean().optional(),
  })
  .refine((body) => {
    const last = body.messages.at(-1);
    return last?.role === "user" && last.text.trim().length > 0 && last.text.length <= MAX_MESSAGE_CHARS;
  }, "the last message must be a non-empty user message of at most 1000 characters")
  .refine(
    (body) => body.messages.every((message, index) => !message.image || index === body.messages.length - 1),
    "only the newest message may carry an image",
  );

export type ChatRequest = z.infer<typeof chatRequestSchema>;

/** The searching block's last step, done when the plan's first text arrives, so something spins until then. */
const WRITING_STEP = { th: "กำลังเขียนแผน", en: "Writing the plan" };

const GENERIC_ERROR = {
  th: "ขออภัย เกิดข้อผิดพลาด กรุณาลองใหม่อีกครั้ง",
  en: "Sorry, something went wrong. Please try again.",
};
type Chunk = InferUIMessageChunk<ChatMessage>;

/** Fixed spoken lines for a reply that is not a model answer, built from its typed parts. */
function templateLines(chunks: Chunk[], status?: StatusOutcome): string[] {
  const lines: string[] = status === "not_found" || status === "not_submitted" ? [STATUS_LINES[status]] : [];
  for (const chunk of chunks) {
    if (chunk.type === "data-clarify") {
      lines.push(clarifyLine(chunk.data));
    } else if (chunk.type === "data-report") {
      lines.push(...reportLines(chunk.data));
    } else if (chunk.type === "data-case-status") {
      lines.push(...caseStatusLines(chunk.data.cases));
    }
  }
  return lines;
}

/**
 * A location shared in answer to the place request: the earlier question, asked again for that district.
 * Left to the classifier, "ใกล้ฉัน (เขตบางนา)" on its own reads as no question at all and gets the intent menu.
 */
function locationReply(history: Turn[], question: string): IntentResult | null {
  const district = locationReplyDistrict(question);
  const asked = history.findLast((turn) => turn.role === "user")?.content.trim();
  if (!district || !asked) {
    return null;
  }
  return {
    ...keywordIntent(asked),
    intent: "ask",
    confidence: 1,
    query_th: `${asked} เขต${district}`,
    district_mention: district,
    scope_hint: "bangkok",
  };
}

/** The "ask" option of the intent menu, as the chip sends it (messages/*.json, chat.intentOptions.ask). */
const MENU_ASK_LABELS = ["ถามเรื่องบริการ", "Ask about a service"];

/**
 * The menu's "ask" chip, picked after a message the classifier found unclear: the menu turn has no text,
 * so the history ends with that message. The chip alone says nothing to search for, so the question is
 * the earlier message. Null when the message is not the chip or there is no earlier message.
 */
function menuAskReply(history: Turn[], question: string): IntentResult | null {
  if (!MENU_ASK_LABELS.includes(question.trim())) {
    return null;
  }
  const last = history.at(-1);
  if (last?.role !== "user" || !last.content.trim()) {
    return null;
  }
  const asked = last.content.trim();
  return { ...keywordIntent(asked), intent: "ask", confidence: 1, query_th: asked };
}

/** Longest message still read as an answer to the plan question ("บัตรทอง", "ประกันสังคม ค่ะ"). */
const SHORT_PLAN_REPLY = 40;

/**
 * A reply to the planner's question, joined to the situation the user described before it: the reply alone
 * ("บัตรทอง") is nothing to plan or search for. Null when the last assistant turn is not that question, or
 * when the message is not an answer to it: a question, a longer message or a report goes to the classifier,
 * so a reader who changes topic is not forced into the plan (as the report flow's district question does).
 */
function planSituation(history: Turn[], question: string): string | null {
  if (!isPlanReply(history)) {
    return null;
  }
  const text = question.trim();
  const other = keywordIntent(text).intent;
  if (text.length > SHORT_PLAN_REPLY || /[?？]/.test(text) || other === "report" || other === "status") {
    return null;
  }
  const asked = history.findLast((turn) => turn.role === "user")?.content.trim();
  return asked ? `${asked}\n${question}` : question;
}

/**
 * The intent without asking the model, when the message already decides it: a reply to this flow's own
 * question, or a message that names a case id. Anything else goes to the classifier.
 */
function decidedIntent(history: Turn[], question: string, situation: string | null): IntentResult | null {
  const pending = pendingIntent(history, question);
  if (pending) {
    return { ...keywordIntent(question), intent: pending, confidence: 1 };
  }
  if (situation) {
    return { ...keywordIntent(situation), intent: "plan", confidence: 1, query_th: situation };
  }
  const shared = locationReply(history, question) ?? cardReplyIntent(history, question) ?? menuAskReply(history, question);
  if (shared) {
    return shared;
  }
  const keyword = keywordIntent(question);
  return keyword.intent === "status" && keyword.case_id_mention ? keyword : null;
}

/** One JSON line per event. Message text is never logged: only ids, intent, language, timing and error type. */
function log(event: string, fields: Record<string, unknown>) {
  console.log(JSON.stringify({ event, ...fields }));
}

/** The chat pipeline as a UI message chunk stream. The web route streams it; other front doors fold it. */
export function chatStream(body: ChatRequest, abortSignal?: AbortSignal): ReadableStream<Chunk> {
  const timings = newTimings();
  const started = timings.started;
  const { locale } = body;
  const rawQuestion = body.messages.at(-1)?.text.trim() ?? "";
  // Sensitive values (ID, account number, password, OTP) never reach the model, retrieval or the logs.
  const redacted = redact(rawQuestion);
  let question = redacted.text;
  const history: Turn[] = body.messages.slice(0, -1).map((message) => ({
    role: message.role,
    content: message.role === "user" ? redact(message.text).text : message.text,
  }));
  const emergency = detectEmergency(rawQuestion, locale);
  // Spoken answers are Thai only, and need a signing key (production without one streams text only).
  const voice = body.voice === true && locale === "th" && signingAvailable();
  let intentName = "error";
  let planTasks: number | undefined;

  return createUIMessageStream<ChatMessage>({
    // Details go to the log only; the client gets a generic message.
    onError: (error) => {
      // The error type only: provider errors can quote the prompt, which holds the question.
      log("chat_error", { thread_id: body.thread_id, error: error instanceof Error ? error.name : "unknown" });
      return GENERIC_ERROR[locale];
    },
    execute: async ({ writer }) => {
      try {
        writer.write({ type: "start", messageId: newId("M") });
        // Blocks that must come before anything else are written at once, before the classifier runs.
        if (emergency) {
          writer.write({ type: "data-block", id: "block-emergency", data: emergency });
        }
        if (redacted.kind) {
          writer.write({ type: "data-block", id: "block-privacy-guard", data: privacyBlock(question, redacted.kind, locale) });
        }
        // A step of the simulated queue booking (place card → time → consent) is a fixed reply, no model call.
        const booking = bookingStep(history, question, new Date());
        if (booking) {
          intentName = "booking";
          const reply = bookingReply(booking, locale, new Date(), () => newId("T"));
          if (voice) {
            const spoken = createSpokenWriter((chunk) => writer.write(chunk), timings);
            reply.lines.forEach((line) => spoken.add(line, "body"));
            spoken.finish();
          }
          reply.chunks.forEach((chunk) => writer.write(chunk));
          writer.write({ type: "finish" });
          return;
        }
        const llm = getLlm();
        const image = body.messages.at(-1)?.image;
        if (image) {
          // A photo of a document: read it, whatever the text says. Its question shapes the answer only.
          intentName = "document";
          const seen = await timed(timings, "vision_ms", () =>
            docReaderReply({ llm, image: parseImage(image), question, locale, abortSignal }, (chunk) => writer.write(chunk)),
          );
          if (!seen) {
            writer.write({ type: "finish" });
            return;
          }
          // A photo of a situation (a flooded house, a damaged road): what it shows is written above, and
          // the question is answered below from it like any typed question.
          question = questionWithScene(question, seen.scene, locale);
        }
        // Live weather, PM2.5 and warnings (C15–C17): fetches start now, alongside the classifier.
        const live = liveSession(question, body.context.district, locale);
        // A reply to this flow's own question stays in the flow, whatever the classifier would say, and
        // needs no model call; neither does a message that names a case id.
        // A reply to the planner's question carries the situation it answers; every later step uses both.
        const situation = planSituation(history, question);
        const early = decidedIntent(history, question, situation);
        // A question only about weather or dust is answered from the live data, without the model.
        if (!early && live.pure) {
          intentName = "live";
          await live.reply(writer, voice ? { timings } : undefined);
          writer.write({ type: "finish" });
          return;
        }
        const classified = early ?? (await timed(timings, "classify_ms", () => classify(llm, question, history)));
        // A situation a playbook knows is planned even when the classifier read it as one question.
        const decided: IntentResult =
          classified.intent === "ask" && findPlaybook(situation ?? question) ? { ...classified, intent: "plan" } : classified;
        // Voice mode and demo mode have no plan flow: a plan is answered as an ordinary question.
        const intent: IntentResult =
          decided.intent === "plan" && (voice || llm.name === "fake") ? { ...decided, intent: "ask" } : decided;
        intentName = intent.intent;
        writer.write({
          type: "data-intent",
          data: { intent: intent.intent, confidence: Math.round(intent.confidence * 100) / 100 },
          transient: true,
        });

        /**
         * A model answer, the cards built from it, and its trailing blocks: a place request, a human contact,
         * follow-up chips. `onFirstChunk` runs once, before the answer's first part, or when the answer ends
         * without one.
         */
        const runAsk = async (
          askIntent: IntentResult,
          asked: string,
          extra: { hits?: Hit[]; plan?: { tasks: PlanTask[]; taskOf: number[]; notes?: string } } = {},
          onFirstChunk?: () => void,
        ) => {
          await live.before(writer);
          let outcome: AnswerData | undefined;
          let result: AnswerResult | undefined;
          let pending = onFirstChunk;
          const settle = () => {
            const run = pending;
            pending = undefined;
            run?.();
          };
          try {
            await answer(
              {
                llm,
                intent: askIntent,
                question: asked,
                history,
                locale,
                district: body.context.district,
                ageBand: body.context.age_band,
                abortSignal,
                timings,
                voice,
                onDone: (done) => (result = done),
                ...extra,
              },
              (chunk: AnswerChunk) => {
                settle();
                if (chunk.type === "data-answer") {
                  outcome = chunk.data;
                }
                writer.write(chunk);
              },
            );
          } finally {
            settle();
          }
          const refused = outcome?.refused === true;
          const notFound = outcome?.not_found === true;
          // A plan carries no answer cards: they are built for one service, and would add a model call to a long reply.
          const cards =
            refused || notFound || extra.plan
              ? []
              : await answerCards({ llm, question: asked, history, locale, result, voice, abortSignal, timings });
          for (const card of cards) {
            writer.write({ type: "data-block", id: `block-${card.kind}`, data: card });
          }
          const cited = (outcome?.citations.length ?? 0) > 0;
          const map = refused ? null : placesBlock(asked, body.context.district, locale);
          if (map) {
            writer.write({ type: "data-block", id: "block-map", data: map });
          } else if (
            !refused &&
            // Done on the agency's own website (a handoff card): no office to find, so no location request.
            !cards.some((card) => card.kind === "handoff") &&
            wantsPlace(asked, body.context.district ?? askIntent.district_mention)
          ) {
            writer.write({ type: "data-block", id: "block-location-request", data: locationRequestBlock() });
          }
          if (!refused) {
            await live.after(writer, { place: map !== null });
          }
          const domains = outcome?.citations.map((citation) => citation.domain) ?? [];
          if (wantsHotline(asked, { refused, notFound, domains })) {
            writer.write({ type: "data-block", id: "block-hotline", data: hotlineBlock(asked, locale) });
          }
          // A screening question is the follow-up: no other chips beside it.
          if (cited && !refused && !notFound && !cards.some((card) => card.kind === "choice-picker")) {
            writer.write({ type: "data-block", id: "block-quick-replies", data: quickRepliesBlock(asked, locale) });
          }
          writer.write({ type: "finish" });
        };

        if (intent.intent === "plan") {
          const asked = situation ?? question;
          const askIntent: IntentResult = { ...intent, intent: "ask" };
          // A known situation takes its playbook's question and tasks; anything else asks the planner.
          const playbook = findPlaybook(asked);
          const scripted = playbook ? playbookPlan(playbook, locale, situation ? question : null, isPlanReply(history)) : null;
          const plan = scripted ?? (await timed(timings, "plan_ms", () => makePlan({ llm, question: asked, history, locale })));
          planTasks = plan?.tasks.length ?? 0;
          // Any planning failure answers the situation as an ordinary question.
          if (!plan) {
            await runAsk(askIntent, asked);
            return;
          }
          if (plan.clarify) {
            writer.write({
              type: "data-clarify",
              data: { kind: "plan", question: clarifyText(locale, plan.clarify.question), options: plan.clarify.options },
            });
            writer.write({ type: "finish" });
            return;
          }
          // One search per task, in parallel; the searching block is re-written as each one settles. Its last
          // step stays open until the plan's first text arrives.
          const steps = [...plan.tasks.map((task) => ({ label: task.label, done: false })), { label: WRITING_STEP[locale], done: false }];
          const writeSteps = () =>
            writer.write({
              type: "data-block",
              id: "block-plan-search",
              data: { kind: "searching", steps: steps.map((step) => ({ ...step })) },
            });
          writeSteps();
          const settled = await timed(timings, "retrieve_ms", () =>
            Promise.allSettled(
              plan.tasks.map((task, index) =>
                // The situation's agency, if any, is not every task's: each task searches across agencies.
                Promise.all([
                  retrieve(llm, { ...askIntent, agency_hint: null, query_th: task.query_th }, body.context.district, timings).catch(
                    // A failed search still leaves a playbook's pinned pages; with none, the task has no hits.
                    (error: unknown) => (scripted ? [] : Promise.reject(error)),
                  ),
                  scripted ? pinnedHits(scripted.tasks[index]) : Promise.resolve([]),
                ])
                  // Pinned pages come first, so they always reach the writer; a pinned passage found again is dropped.
                  .then(([found, pinned]) => [...pinned, ...found.filter((hit) => !pinned.some((pin) => pin.chunkId === hit.chunkId))])
                  .finally(() => {
                    steps[index].done = true;
                    writeSteps();
                  }),
              ),
            ),
          );
          // A task whose search failed counts as one with no hits.
          const { hits, taskOf } = mergeHits(settled.map((result) => (result.status === "fulfilled" ? result.value : [])));
          await runAsk(askIntent, asked, { hits, plan: { tasks: plan.tasks, taskOf, notes: scripted?.notes } }, () => {
            steps[steps.length - 1].done = true;
            writeSteps();
          });
          return;
        }
        if (intent.intent === "ask") {
          // A plan reply answered as a question (voice, demo mode) still needs its situation.
          await runAsk(intent, situation ?? menuAskReply(history, question)?.query_th ?? question);
          return;
        }
        // Not a model answer. In voice mode the reply is held back so its fixed spoken lines, built from
        // the typed parts, can go first.
        const held: Chunk[] = [];
        const out = voice ? { write: (chunk: Chunk) => void held.push(chunk) } : writer;
        let status: StatusOutcome | undefined;
        if (intent.intent === "help") {
          const textId = newId("T");
          out.write({ type: "text-start", id: textId });
          // The model writes this reply from a fact sheet. Voice, demo mode and a model failure before the
          // first text use the fixed text: speech is never improvised, and help must never come back empty.
          let wrote = false;
          if (!voice && llm.name !== "fake") {
            try {
              for await (const delta of aboutReply({ llm, question, history, locale, abortSignal })) {
                wrote = true;
                out.write({ type: "text-delta", id: textId, delta });
              }
            } catch (error) {
              if (wrote || abortSignal?.aborted) {
                throw error;
              }
              log("help_fallback", { thread_id: body.thread_id, error: error instanceof Error ? error.name : "unknown" });
            }
          }
          if (!wrote) {
            out.write({ type: "text-delta", id: textId, delta: await helpText(locale) });
          }
          out.write({ type: "text-end", id: textId });
          out.write({ type: "data-block", id: "block-hotline", data: hotlineBlock("", locale) });
        } else if (intent.intent === "unclear") {
          out.write({ type: "data-clarify", data: { kind: "intent", question: null, options: [] } });
        } else if (intent.intent === "report") {
          await live.before(out);
          reportReply({ message: question, history, locale, district: body.context.district, newTextId: () => newId("T") }, out);
        } else {
          status = statusReply(
            {
              message: question,
              locale,
              caseIdMention: intent.case_id_mention,
              reportId: body.context.report_id,
              newTextId: () => newId("T"),
            },
            out,
          );
        }
        if (voice) {
          const spoken = createSpokenWriter((chunk) => writer.write(chunk), timings);
          for (const line of intent.intent === "help" ? HELP_LINES : templateLines(held, status)) {
            spoken.add(line, "body");
          }
          spoken.finish();
          held.forEach((chunk) => writer.write(chunk));
        }
        writer.write({ type: "finish" });
      } finally {
        log("chat", {
          thread_id: body.thread_id,
          intent: intentName,
          locale,
          ms: Date.now() - started,
          stages: timings.stages,
          plan_tasks: planTasks,
        });
      }
    },
  });
}

export function chatResponse(body: ChatRequest, abortSignal?: AbortSignal): Response {
  return createUIMessageStreamResponse({ stream: chatStream(body, abortSignal) });
}

const DAILY_LIMIT_REACHED = {
  th: "ขออภัย วันนี้ระบบสาธิตตอบคำถามครบจำนวนที่ตั้งไว้แล้ว กรุณาลองใหม่พรุ่งนี้",
  en: "Sorry, this demo has answered its limit of questions for today. Please try again tomorrow.",
};

/** A normal reply that only says the daily allowance is used up, so the chat shows it as a message. */
export function dailyLimitResponse(locale: "th" | "en", voice = false): Response {
  const stream = createUIMessageStream<ChatMessage>({
    execute: ({ writer }) => {
      const textId = newId("T");
      writer.write({ type: "start", messageId: newId("M") });
      if (voice && locale === "th" && signingAvailable()) {
        const spoken = createSpokenWriter((chunk) => writer.write(chunk));
        spoken.add(DAILY_LIMIT_LINE, "body");
        spoken.finish();
      }
      writer.write({ type: "text-start", id: textId });
      writer.write({ type: "text-delta", id: textId, delta: DAILY_LIMIT_REACHED[locale] });
      writer.write({ type: "text-end", id: textId });
      writer.write({ type: "finish" });
    },
  });
  return createUIMessageStreamResponse({ stream });
}

// In-memory sliding window per client address. Best effort on serverless hosts, where each
// instance counts separately; nothing is persisted.
const hits = new Map<string, number[]>();

export function allowRequest(key: string, now = Date.now()): boolean {
  const recent = (hits.get(key) ?? []).filter((time) => now - time < 60_000);
  if (recent.length >= config().rateLimitPerMin) {
    hits.set(key, recent);
    return false;
  }
  recent.push(now);
  hits.set(key, recent);
  return true;
}
