/**
 * A short-lived OpenAI client secret for a realtime transcription session. The browser streams the
 * microphone straight to OpenAI with it (WebRTC), so our server never receives the audio, and the
 * API key never leaves the server.
 */
import { listDemoDistricts } from "@/lib/demo-cases";
import { config } from "@/server/config";
import { SpeechError, isAbort, pickTts } from "@/server/speech/tts";
import { perMinute } from "@/server/speech/limits";
import { takeVoiceSlot } from "@/server/usage";

/**
 * Checked against the live API on 2026-11-26: `gpt-transcribe`, `gpt-4o-transcribe` and
 * `gpt-4o-mini-transcribe` accept server VAD in a transcription session; `gpt-live-transcribe`
 * rejects any turn detection. `gpt-4o-transcribe` is listed for deprecation on 2027-02-26.
 */
export const TRANSCRIPTION_MODEL = "gpt-transcribe";
const SECRET_SECONDS = 600;
/**
 * Older speakers pause between phrases. At 700 ms the server cut a two-sentence question after its
 * first sentence; at 1200 ms it kept the whole question.
 */
const SILENCE_MS = 1200;
/**
 * Audio kept from before the detected start of speech. The 300 ms default clipped soft Thai
 * onsets in live testing (2026-11-26).
 */
const PREFIX_PADDING_MS = 500;
/**
 * Words the model should expect: the 50 district names and the services people ask about most.
 * `keywords` is the `gpt-transcribe` field for this (`prompt` is the gpt-4o-transcribe one); the live
 * API accepted it on 2026-11-26.
 */
export const THAI_KEYWORDS: readonly string[] = [
  ...listDemoDistricts("th").map((district) => district.name),
  "บัตรประชาชน",
  "หนังสือเดินทาง",
  "ทะเบียนบ้าน",
  "สำนักงานเขต",
];

export const SESSIONS_PER_MINUTE = 10;
export const SESSIONS_PER_DAY = 200;
/** 10 secrets a minute per client, in memory per instance like the chat route's limit. */
export const allowSession = perMinute(SESSIONS_PER_MINUTE);

/** 200 secrets a day across all clients and instances, counted in Postgres. */
export function takeSessionSlot(): Promise<boolean> {
  return takeVoiceSlot(SESSIONS_PER_DAY);
}

/** Listening can run: OpenAI needs its key; Paxa needs its key and public output (like its voice). */
export function sttReady(): boolean {
  const settings = config();
  return settings.sttProvider === "paxa"
    ? settings.paxaApiKey !== "" && settings.paxaPublicOutput
    : settings.openaiApiKey !== "";
}

/** Voice needs a real model provider, a way to listen (`STT_PROVIDER`) and a way to speak (`TTS_PROVIDER`). */
export function voiceEnabled(): boolean {
  return config().provider !== "fake" && sttReady() && pickTts().length > 0;
}

export type TranscriptionSecret = { secret: string; expires_at: number; model: string };

export async function createTranscriptionSecret(locale: "th" | "en", signal?: AbortSignal): Promise<TranscriptionSecret> {
  const { openaiApiKey, openaiBaseUrl } = config();
  let response: Response;
  try {
    response = await fetch(`${openaiBaseUrl}/realtime/client_secrets`, {
      method: "POST",
      headers: { authorization: `Bearer ${openaiApiKey}`, "content-type": "application/json" },
      body: JSON.stringify({
        expires_after: { anchor: "created_at", seconds: SECRET_SECONDS },
        session: {
          type: "transcription",
          audio: {
            input: {
              noise_reduction: { type: "near_field" },
              transcription: {
                model: TRANSCRIPTION_MODEL,
                language: locale,
                ...(locale === "th" ? { keywords: THAI_KEYWORDS } : {}),
              },
              turn_detection: {
                type: "server_vad",
                threshold: 0.5,
                prefix_padding_ms: PREFIX_PADDING_MS,
                silence_duration_ms: SILENCE_MS,
              },
            },
          },
        },
      }),
      signal,
    });
  } catch (error) {
    if (isAbort(error)) throw error;
    throw new SpeechError(`transcription secret failed: ${error instanceof Error ? error.name : "unknown"}`);
  }
  // The provider's reply is not logged: an error message can quote account details.
  if (!response.ok) {
    throw new SpeechError(`transcription secret failed: ${response.status}`);
  }
  const body = (await response.json().catch(() => null)) as { value?: unknown; expires_at?: unknown } | null;
  if (typeof body?.value !== "string" || typeof body.expires_at !== "number") {
    throw new SpeechError("transcription secret failed: unexpected response");
  }
  return { secret: body.value, expires_at: body.expires_at, model: TRANSCRIPTION_MODEL };
}
