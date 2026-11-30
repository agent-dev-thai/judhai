/** Pseudonymous LINE conversation store: rows are keyed by an HMAC of the LINE user ID, never the ID itself. */
import { createHmac } from "node:crypto";

import { MAX_TURNS } from "@/lib/chat-transport";
import { query } from "@/server/db";

/** A conversation snapshot. Saving replaces the whole row, so an omitted optional field is cleared. */
export type Thread = {
  history: { role: "user" | "assistant"; text: string }[];
  district?: string;
  reportId?: string;
  placeQuestion?: string;
};

type ThreadRow = {
  history: Thread["history"];
  district: string | null;
  report_id: string | null;
  place_question: string | null;
};

export function userKey(userId: string, secret: string): string {
  return createHmac("sha256", secret).update(userId).digest("hex");
}

export async function loadThread(key: string): Promise<Thread> {
  const rows = await query<ThreadRow>(
    `select history, district, report_id, place_question
       from line_threads
      where user_key = $1 and updated_at > now() - interval '24 hours'`,
    [key],
  );
  // Reads also purge, so the 24-hour promise holds while people only read (and the route purges on every request).
  await sweepExpiredThreads();
  const row = rows[0];
  if (!row) return { history: [] };
  const thread: Thread = { history: row.history };
  if (row.district) thread.district = row.district;
  if (row.report_id) thread.reportId = row.report_id;
  if (row.place_question) thread.placeQuestion = row.place_question;
  return thread;
}

/**
 * Full replace of the row for this key: callers pass the whole thread, including any
 * district, reportId or placeQuestion they want to keep. Omitting one clears it.
 */
export async function saveThread(key: string, thread: Thread): Promise<void> {
  await query(
    `insert into line_threads (user_key, history, district, report_id, place_question, updated_at)
     values ($1, $2::jsonb, $3, $4, $5, now())
     on conflict (user_key) do update
       set history = excluded.history,
           district = excluded.district,
           report_id = excluded.report_id,
           place_question = excluded.place_question,
           updated_at = now()`,
    [
      key,
      JSON.stringify(thread.history.slice(-MAX_TURNS)),
      thread.district ?? null,
      thread.reportId ?? null,
      thread.placeQuestion ?? null,
    ],
  );
  await sweepExpiredThreads();
}

/** Deletes every conversation older than 24 hours. Best effort: it never throws. */
export async function sweepExpiredThreads(): Promise<void> {
  await sweep("delete from line_threads where updated_at < now() - interval '24 hours'");
}

export async function clearThread(key: string): Promise<void> {
  await query("delete from line_threads where user_key = $1", [key]);
}

/** True only for the first claim of an event id; LINE redeliveries get false. */
export async function claimEvent(eventId: string): Promise<boolean> {
  const rows = await query(
    "insert into line_events (event_id) values ($1) on conflict do nothing returning event_id",
    [eventId],
  );
  await sweep("delete from line_events where created_at < now() - interval '1 day'");
  return rows.length === 1;
}

/** Housekeeping must never fail the main write; log only the error name, never row data. */
async function sweep(sql: string): Promise<void> {
  try {
    await query(sql);
  } catch (error) {
    console.error("line sweep failed", error instanceof Error ? error.name : "unknown");
  }
}
