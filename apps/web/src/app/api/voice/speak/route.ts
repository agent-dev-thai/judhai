import { z } from "zod";

import { clientKey, perMinute } from "@/server/speech/limits";
import { INSTANCE_ID, checkSpoken, keyFingerprint, signingAvailable } from "@/server/speech/sign";
import { PCM_CONTENT_TYPE, SpeechError, isAbort, pickTts } from "@/server/speech/tts";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 30;

const MAX_SPOKEN_CHARS = 400;
/** One answer is a handful of lines; this leaves room for replays and speed changes. */
const SPEAK_PER_MINUTE = 60;
const allowSpeak = perMinute(SPEAK_PER_MINUTE);

const bodySchema = z.object({
  text: z
    .string()
    .max(MAX_SPOKEN_CHARS)
    .refine((text) => text.trim().length > 0),
  sig: z.string().max(128),
  speed: z.number().min(0.5).max(1.5).default(1),
  voice: z.literal("openai").optional(),
});

const NO_STORE = { "cache-control": "no-store" };

/** One JSON line per event. Spoken text is never logged: only provider, timing and error type. */
function log(event: string, fields: Record<string, unknown>) {
  console.log(JSON.stringify({ event, ...fields }));
}

function reason(error: unknown): string {
  return error instanceof SpeechError ? error.message : error instanceof Error ? error.name : "unknown";
}

/**
 * POST /api/voice/speak: one signed spoken line as streamed PCM (24 kHz, 16-bit LE, mono). Paxa
 * when allowed, OpenAI otherwise or when Paxa fails before any audio; `x-voice` names the voice.
 */
export async function POST(request: Request) {
  if (!signingAvailable()) {
    log("voice_signing_unavailable", { route: "speak" });
    return Response.json({ error: "unavailable" }, { status: 503, headers: NO_STORE });
  }
  const body = bodySchema.safeParse(await request.json().catch(() => null));
  if (!body.success) {
    return Response.json({ error: "invalid" }, { status: 400, headers: NO_STORE });
  }
  const { text, sig, speed, voice } = body.data;
  const check = checkSpoken(text, sig);
  if (!check.ok) {
    // Never the text, signature or key: only why, which key, when, and the text's shape.
    log("voice_speak_bad_signature", {
      reason: check.reason,
      key_fp: keyFingerprint(),
      sig_exp: check.expiry,
      now: Math.floor(Date.now() / 1000),
      len: text.length,
      // A U+FFFD means the text was mangled in transit (bytes of one character split and decoded apart).
      replacement_char: text.includes("\uFFFD"),
      instance: INSTANCE_ID,
      deployment: process.env.VERCEL_DEPLOYMENT_ID ?? null,
    });
    return Response.json({ error: "bad_signature" }, { status: 403, headers: NO_STORE });
  }
  if (!allowSpeak(clientKey(request))) {
    return Response.json({ error: "rate_limited" }, { status: 429, headers: NO_STORE });
  }

  const started = Date.now();
  for (const tts of pickTts(voice)) {
    try {
      const audio = await tts.speak(text, { locale: "th", speed, signal: request.signal });
      log("voice_speak", { voice: tts.name, chars: text.length, ms: Date.now() - started });
      return new Response(audio, {
        headers: { "content-type": PCM_CONTENT_TYPE, "x-voice": tts.name, ...NO_STORE },
      });
    } catch (error) {
      if (request.signal.aborted || isAbort(error)) {
        return new Response(null, { status: 499, headers: NO_STORE });
      }
      log("voice_speak_failed", { voice: tts.name, error: reason(error) });
    }
  }
  return Response.json({ error: "unavailable" }, { status: 503, headers: NO_STORE });
}
