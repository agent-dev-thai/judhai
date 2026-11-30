/**
 * Daily caps on chat requests and voice sessions, counted in Postgres so they hold across
 * serverless instances. Every answer costs model money; on a public demo this bounds the bill.
 */
import { config } from "@/server/config";
import { query } from "@/server/db";

/** Counts this request against today's allowance. False when today's cap is already used up. */
export async function takeDailySlot(): Promise<boolean> {
  const limit = config().dailyChatLimit;
  if (limit <= 0) {
    return true;
  }
  try {
    const rows = await query(
      `insert into usage_daily (day, chat_requests) values (current_date, 1)
       on conflict (day) do update set chat_requests = usage_daily.chat_requests + 1
       where usage_daily.chat_requests < $1
       returning chat_requests`,
      [limit],
    );
    return rows.length > 0;
  } catch (error) {
    // If the counter cannot be read the search cannot run either; let the request fail there.
    console.warn(JSON.stringify({ event: "usage_counter_failed", error: error instanceof Error ? error.name : "unknown" }));
    return true;
  }
}

/**
 * Counts one LINE request against today's LINE allowance (`DAILY_LINE_LIMIT`), separate from the web
 * chat cap. False when the cap is used up. Needs `usage_daily.line_requests` (infra/schema.sql); a
 * counter that cannot be read lets the request through.
 */
export async function takeLineSlot(): Promise<boolean> {
  const limit = config().line.dailyLimit;
  if (limit <= 0) {
    return true;
  }
  try {
    const rows = await query(
      `insert into usage_daily (day, line_requests) values (current_date, 1)
       on conflict (day) do update set line_requests = usage_daily.line_requests + 1
       where usage_daily.line_requests < $1
       returning line_requests`,
      [limit],
    );
    return rows.length > 0;
  } catch (error) {
    console.warn(JSON.stringify({ event: "line_counter_failed", error: error instanceof Error ? error.name : "unknown" }));
    return true;
  }
}

/**
 * Counts one voice transcription secret against today's allowance of `limit`. False when today's
 * cap is already used up. Needs `usage_daily.voice_sessions` (infra/schema.sql); like the chat cap,
 * a counter that cannot be read lets the request through.
 */
export async function takeVoiceSlot(limit: number): Promise<boolean> {
  if (limit <= 0) {
    return true;
  }
  try {
    const rows = await query(
      `insert into usage_daily (day, voice_sessions) values (current_date, 1)
       on conflict (day) do update set voice_sessions = usage_daily.voice_sessions + 1
       where usage_daily.voice_sessions < $1
       returning voice_sessions`,
      [limit],
    );
    return rows.length > 0;
  } catch (error) {
    console.warn(JSON.stringify({ event: "voice_counter_failed", error: error instanceof Error ? error.name : "unknown" }));
    return true;
  }
}
