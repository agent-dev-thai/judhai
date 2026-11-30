import { config } from "@/server/config";

import { clientKey } from "@/server/speech/limits";
import { signingAvailable } from "@/server/speech/sign";
import { paxaTranscribe } from "@/server/speech/stt-paxa";
import { allowSession, takeSessionSlot, voiceEnabled } from "@/server/speech/stt-session";
import { SpeechError, isAbort } from "@/server/speech/tts";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const NO_STORE = { "cache-control": "no-store" };
/** 60 s of speech is well under 1 MB in any browser's recorder format. */
const MAX_BYTES = 4 * 1024 * 1024;

/**
 * POST /api/voice/transcribe (`STT_PROVIDER=paxa` only): one recorded turn as multipart `audio`, the text
 * back as `{ text }`. Shares the per-minute and per-day limits of the OpenAI session route, one slot per
 * turn. The audio and the text are never logged or stored.
 */
export async function POST(request: Request) {
  if (!voiceEnabled() || config().sttProvider !== "paxa") {
    return Response.json({ error: "disabled" }, { status: 404, headers: NO_STORE });
  }
  if (!signingAvailable()) {
    console.warn(JSON.stringify({ event: "voice_signing_unavailable", route: "transcribe" }));
    return Response.json({ error: "unavailable" }, { status: 503, headers: NO_STORE });
  }
  let form: FormData;
  try {
    form = await request.formData();
  } catch {
    return Response.json({ error: "invalid" }, { status: 400, headers: NO_STORE });
  }
  const audio = form.get("audio");
  if (!(audio instanceof Blob) || audio.size === 0) {
    return Response.json({ error: "invalid" }, { status: 400, headers: NO_STORE });
  }
  if (audio.size > MAX_BYTES) {
    return Response.json({ error: "too_large" }, { status: 413, headers: NO_STORE });
  }
  if (!allowSession(clientKey(request)) || !(await takeSessionSlot())) {
    return Response.json({ error: "rate_limited" }, { status: 429, headers: NO_STORE });
  }
  try {
    const text = await paxaTranscribe(audio, { locale: "th", keywords: true, signal: request.signal });
    return Response.json({ text }, { headers: NO_STORE });
  } catch (error) {
    if (request.signal.aborted || isAbort(error)) return new Response(null, { status: 499, headers: NO_STORE });
    const reason = error instanceof SpeechError ? error.message : error instanceof Error ? error.name : "unknown";
    console.warn(JSON.stringify({ event: "voice_transcribe_error", error: reason }));
    // Paxa's own 429 is passed on so the client can say "too many", not "broken".
    const limited = error instanceof SpeechError && error.message.endsWith(": 429");
    return Response.json({ error: limited ? "rate_limited" : "unavailable" }, { status: limited ? 429 : 503, headers: NO_STORE });
  }
}
