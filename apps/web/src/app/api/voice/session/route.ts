import { z } from "zod";

import { config } from "@/server/config";

import { clientKey } from "@/server/speech/limits";
import { signingAvailable } from "@/server/speech/sign";
import { allowSession, createTranscriptionSecret, takeSessionSlot, voiceEnabled } from "@/server/speech/stt-session";
import { SpeechError, pickTts } from "@/server/speech/tts";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const bodySchema = z.object({ locale: z.enum(["th", "en"]).default("th") });
const NO_STORE = { "cache-control": "no-store" };

/** With the OpenAI voice the client may run two speak requests at once: the next line is synthesised while one plays. */
const OPENAI_CONCURRENCY = 2;

/**
 * GET /api/voice/session: whether voice mode can run here, so the screen and its entry buttons can hide
 * themselves, which service listens (`stt`), and how many speak requests the client may run at once (`PAXA_CONCURRENCY` when answers
 * are read by Paxa, otherwise 2 for OpenAI). Cheap: no secret is minted and no daily slot is used.
 */
export async function GET() {
  const available = voiceEnabled() && signingAvailable();
  const { paxaConcurrency, sttProvider } = config();
  const paxaVoice = pickTts()[0]?.name === "paxa";
  return Response.json(
    { available, stt: sttProvider, concurrency: available ? (paxaVoice ? paxaConcurrency : OPENAI_CONCURRENCY) : 1 },
    { headers: NO_STORE },
  );
}

/** POST /api/voice/session: a short-lived secret for one realtime transcription session. Never logs. */
export async function POST(request: Request) {
  // With STT_PROVIDER=paxa there is no OpenAI session: listening goes through /api/voice/transcribe.
  if (!voiceEnabled() || config().sttProvider !== "openai") {
    return Response.json({ error: "disabled" }, { status: 404, headers: NO_STORE });
  }
  // Without a signing key no answer can be spoken: do not open a listening session either.
  if (!signingAvailable()) {
    console.warn(JSON.stringify({ event: "voice_signing_unavailable", route: "session" }));
    return Response.json({ error: "unavailable" }, { status: 503, headers: NO_STORE });
  }
  const raw = await request.text().catch(() => "");
  let json: unknown = {};
  try {
    json = raw.trim() ? JSON.parse(raw) : {};
  } catch {
    json = null;
  }
  const body = bodySchema.safeParse(json);
  if (!body.success) {
    return Response.json({ error: "invalid" }, { status: 400, headers: NO_STORE });
  }
  if (!allowSession(clientKey(request)) || !(await takeSessionSlot())) {
    return Response.json({ error: "rate_limited" }, { status: 429, headers: NO_STORE });
  }
  try {
    return Response.json(await createTranscriptionSecret(body.data.locale, request.signal), { headers: NO_STORE });
  } catch (error) {
    // SpeechError messages hold only the provider status; anything else is reduced to its type.
    const reason = error instanceof SpeechError ? error.message : error instanceof Error ? error.name : "unknown";
    console.warn(JSON.stringify({ event: "voice_session_error", error: reason }));
    return Response.json({ error: "unavailable" }, { status: 503, headers: NO_STORE });
  }
}
