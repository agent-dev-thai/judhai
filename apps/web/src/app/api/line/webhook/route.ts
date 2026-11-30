import { after } from "next/server";

import { config, lineConfigured } from "@/server/config";
import { createLineClient } from "@/server/line/client";
import { handleLineEvent } from "@/server/line/handler";
import { verifyLineSignature } from "@/server/line/signature";
import { claimEvent, sweepExpiredThreads } from "@/server/line/threads";
import type { LineEvent } from "@/server/line/types";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 60;
/** Stop starting new events after this long, leaving headroom under maxDuration (60 s). */
const WORK_BUDGET_MS = 50_000;

const errorName = (error: unknown) => (error instanceof Error ? error.name : "unknown");

function fail(status: number, code: string, message: string) {
  return Response.json({ error: { code, message } }, { status });
}

/** True for the first claim of an event. A failed claim counts as new: a missed reply is worse than a rare double. */
async function isNew(eventId: string): Promise<boolean> {
  try {
    return await claimEvent(eventId);
  } catch (error) {
    console.error(JSON.stringify({ event: "line_dedupe_failed", error: errorName(error) }));
    return true;
  }
}

/**
 * POST /api/line/webhook: LINE delivers events here. Not configured → 503 (checked first: an empty secret
 * would make forged signatures computable). Bad signature → 401 and nothing else runs. Otherwise answer
 * 200 at once and handle the events in `after()`, one at a time and in order: LINE batches a user's quick
 * messages into one call, and parallel handling would lose turns. Each request also deletes conversations
 * older than 24 hours first. Logs never carry the body, ids or text.
 */
export async function POST(request: Request): Promise<Response> {
  if (!lineConfigured()) return fail(503, "line_not_configured", "LINE is not configured");
  const { channelSecret, accessToken } = config().line;

  const raw = await request.text();
  if (!verifyLineSignature(raw, request.headers.get("x-line-signature"), channelSecret)) {
    return fail(401, "invalid_signature", "Invalid signature");
  }

  let events: LineEvent[];
  try {
    const parsed: unknown = JSON.parse(raw);
    const list = (parsed as { events?: unknown } | null)?.events;
    if (!Array.isArray(list)) return fail(400, "invalid_body", "Expected an events array");
    events = list as LineEvent[];
  } catch {
    return fail(400, "invalid_body", "Body is not valid JSON");
  }

  after(async () => {
    const started = Date.now();
    // Every signed request (LINE's verify call included) purges conversations past 24 h. Best effort.
    await sweepExpiredThreads();
    let client: ReturnType<typeof createLineClient>;
    try {
      client = createLineClient(accessToken);
    } catch (error) {
      console.error(JSON.stringify({ event: "line_webhook_error", type: "client", error: errorName(error) }));
      return;
    }
    for (const [index, event] of events.entries()) {
      if (Date.now() - started > WORK_BUDGET_MS) {
        // The function is about to be cut off at maxDuration: stop and make the loss visible (counts only).
        console.error(JSON.stringify({ event: "line_webhook_deadline", skipped: events.length - index, handled: index }));
        return;
      }
      try {
        if (event.deliveryContext?.isRedelivery === true) continue;
        if (!event.webhookEventId) continue;
        if (!(await isNew(event.webhookEventId))) continue;
        await handleLineEvent(event, { client, secret: channelSecret });
      } catch (error) {
        console.error(JSON.stringify({ event: "line_webhook_error", type: event?.type, error: errorName(error) }));
      }
    }
  });

  return Response.json({});
}
