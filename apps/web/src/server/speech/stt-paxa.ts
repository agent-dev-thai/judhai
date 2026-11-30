/**
 * Paxa Labs batch speech-to-text: one recorded turn in, the text out. Paxa's live STT is a WebSocket
 * the browser cannot authenticate to, so this is the Paxa path for voice mode: the browser records a
 * turn and our server forwards it. The audio and the text are never logged or stored; errors carry
 * only the provider status.
 */
import { config } from "@/server/config";
import { THAI_KEYWORDS } from "@/server/speech/stt-session";
import { SpeechError, isAbort } from "@/server/speech/tts";

export const PAXA_STT_URL = "https://api.paxalabs.com/v1/stt";
export const PAXA_STT_MODEL = "paxa-stt-lite-v1-preview";
const TIMEOUT_MS = 30_000;
/** Paxa takes at most 50 vocabulary words of at most 50 characters. */
const VOCABULARY_WORDS = 50;
const VOCABULARY_CHARS = 50;

function extFor(type: string): string {
  if (type.includes("webm")) return "webm";
  if (type.includes("mp4") || type.includes("m4a")) return "m4a";
  if (type.includes("ogg")) return "ogg";
  if (type.includes("wav")) return "wav";
  if (type.includes("mpeg") || type.includes("mp3")) return "mp3";
  return "webm";
}

export type PaxaTranscribeOptions = { locale: "th" | "en"; keywords: boolean; signal?: AbortSignal };

export async function paxaTranscribe(audio: Blob, { locale, keywords, signal }: PaxaTranscribeOptions): Promise<string> {
  const { paxaApiKey } = config();
  const body = new FormData();
  body.set("audio", audio, `clip.${extFor(audio.type)}`);
  body.set("model", PAXA_STT_MODEL);
  body.set("language", locale);
  if (keywords && locale === "th") {
    for (const word of THAI_KEYWORDS.slice(0, VOCABULARY_WORDS)) body.append("vocabulary", word.slice(0, VOCABULARY_CHARS));
  }
  const timeout = AbortSignal.timeout(TIMEOUT_MS);
  let response: Response;
  try {
    response = await fetch(PAXA_STT_URL, {
      method: "POST",
      headers: { authorization: `Bearer ${paxaApiKey}` },
      body,
      signal: signal ? AbortSignal.any([signal, timeout]) : timeout,
    });
  } catch (error) {
    if (isAbort(error) && signal?.aborted) throw error;
    throw new SpeechError(`paxa stt failed: ${error instanceof Error ? error.name : "unknown"}`);
  }
  if (!response.ok) throw new SpeechError(`paxa stt failed: ${response.status}`);
  const json = (await response.json().catch(() => null)) as { text?: unknown; title?: unknown } | null;
  // A long request may answer 200 with a problem document (its `title` is a fixed code).
  if (!json || typeof json.title === "string") throw new SpeechError("paxa stt failed: problem");
  return typeof json.text === "string" ? json.text.trim() : "";
}
