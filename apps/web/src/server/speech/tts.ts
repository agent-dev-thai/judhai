/**
 * Text-to-speech behind one small interface, so the provider is a setting. Both providers stream
 * raw PCM: 24 kHz, 16-bit little-endian, mono, no header. Errors carry only the provider and
 * status: the spoken text never reaches an error message or a log.
 */
import { config } from "@/server/config";
import {
  OPENAI_INSTRUCTIONS,
  OPENAI_TTS_MODEL,
  OPENAI_VOICE,
  PAXA_MODEL,
  PAXA_TTS_URL,
  PCM_SAMPLE_RATE,
} from "@/server/speech/voices";

export { OPENAI_TTS_MODEL, OPENAI_VOICE, PAXA_MODEL, PAXA_TTS_URL, PCM_SAMPLE_RATE };
export const PCM_CONTENT_TYPE = `audio/pcm;rate=${PCM_SAMPLE_RATE}`;

/**
 * Longest wait for the first audio byte. Paxa's is about 0.4 s, so past 4 s it is stuck and OpenAI
 * takes over. OpenAI's is about 1 s; it is the last resort, so it gets longer.
 */
export const PAXA_FIRST_BYTE_MS = 4_000;
export const OPENAI_FIRST_BYTE_MS = 8_000;

export type TtsName = "paxa" | "openai";

export type SpeakOptions = { locale: "th" | "en"; speed: number; signal?: AbortSignal };

export interface TextToSpeech {
  name: TtsName;
  /** Resolves once the first audio bytes have arrived; rejects if the provider fails before that. */
  speak(text: string, opts: SpeakOptions): Promise<ReadableStream<Uint8Array>>;
}

export class SpeechError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "SpeechError";
  }
}

/** The caller went away (barge-in, closed tab). A provider timeout is not an abort: it is a failure. */
export function isAbort(error: unknown): boolean {
  return error instanceof Error && error.name === "AbortError";
}

function errorName(error: unknown): string {
  return error instanceof Error ? error.name : "unknown";
}

/** A provider's error body, reduced to a fixed machine code that is safe to log. */
async function errorCode(response: Response): Promise<string> {
  try {
    const body = (await response.json()) as { title?: unknown; error?: { code?: unknown; type?: unknown } };
    // Paxa: problem details `title` (`rate_limited`, …). OpenAI: `error.code` or `error.type`.
    const code = body.title ?? body.error?.code ?? body.error?.type;
    return typeof code === "string" && /^[a-z_]{1,40}$/.test(code) ? code : "error";
  } catch {
    return "error";
  }
}

/**
 * POSTs to a speech endpoint and waits for the first audio bytes, at most `firstByteMs`. The wait
 * covers a hang before the headers and a stalled body alike; once audio flows there is no limit,
 * since a long line can take seconds to stream. The returned stream replays the first bytes, then
 * passes the rest through. A failure after audio has started ends the stream early (a voice cannot
 * change mid-sentence) and logs only its type.
 */
async function streamSpeech(
  name: TtsName,
  url: string,
  init: { headers: Record<string, string>; body: string },
  firstByteMs: number,
  signal: AbortSignal | undefined,
): Promise<ReadableStream<Uint8Array>> {
  const timeout = new AbortController();
  const timer = setTimeout(() => timeout.abort(new DOMException(`${name} first byte timeout`, "TimeoutError")), firstByteMs);
  const combined = signal ? AbortSignal.any([signal, timeout.signal]) : timeout.signal;
  let reader: ReadableStreamDefaultReader<Uint8Array>;
  let first: Uint8Array;
  try {
    const response = await fetch(url, { method: "POST", headers: init.headers, body: init.body, signal: combined });
    if (!response.ok) {
      throw new SpeechError(`${name} speech failed: ${response.status} ${await errorCode(response)}`);
    }
    const type = response.headers.get("content-type") ?? "";
    if (!type.startsWith("audio/") || !response.body) {
      await response.body?.cancel().catch(() => {});
      throw new SpeechError(`${name} speech failed: not audio`);
    }
    reader = response.body.getReader();
    const read = await reader.read();
    if (read.done) {
      throw new SpeechError(`${name} speech failed: empty audio`);
    }
    first = read.value;
  } catch (error) {
    if (signal?.aborted) {
      throw signal.reason instanceof Error ? signal.reason : new DOMException("aborted", "AbortError");
    }
    if (error instanceof SpeechError) throw error;
    // Timeout, network failure: the type only.
    throw new SpeechError(`${name} speech failed: ${timeout.signal.aborted ? "TimeoutError" : errorName(error)}`);
  } finally {
    clearTimeout(timer);
  }

  return new ReadableStream<Uint8Array>({
    start(controller) {
      controller.enqueue(first);
    },
    async pull(controller) {
      try {
        const { done, value } = await reader.read();
        if (done) {
          controller.close();
        } else {
          controller.enqueue(value);
        }
      } catch (error) {
        if (!signal?.aborted) {
          console.warn(JSON.stringify({ event: "voice_speak_cut", voice: name, error: errorName(error) }));
        }
        controller.close();
      }
    },
    cancel(reason) {
      return reader.cancel(reason);
    },
  });
}

export function paxaTts(): TextToSpeech {
  const { paxaApiKey, ttsVoice } = config();
  return {
    name: "paxa",
    speak(text, { locale, speed, signal }) {
      return streamSpeech(
        "paxa",
        PAXA_TTS_URL,
        {
          headers: { authorization: `Bearer ${paxaApiKey}`, "content-type": "application/json" },
          body: JSON.stringify({
            text,
            voice: ttsVoice,
            model: PAXA_MODEL,
            format: "pcm",
            sample_rate: PCM_SAMPLE_RATE,
            speed,
            stream: true,
            language: locale,
          }),
        },
        PAXA_FIRST_BYTE_MS,
        signal,
      );
    },
  };
}

/**
 * OpenAI's speech endpoint streams its body, so this is a direct `fetch` rather than the AI SDK's
 * `generateSpeech`, which waits for the whole clip (first byte about 1 s instead of about 2 s).
 * PCM here is 24 kHz 16-bit LE mono. The endpoint has no language setting; it reads the text.
 * `speed` is honoured: measured 2026-11-26, 0.7 gives about 1.3 times the length of 1.0.
 */
export function openaiTts(): TextToSpeech {
  const { openaiApiKey, openaiBaseUrl } = config();
  return {
    name: "openai",
    speak(text, { speed, signal }) {
      return streamSpeech(
        "openai",
        `${openaiBaseUrl}/audio/speech`,
        {
          headers: { authorization: `Bearer ${openaiApiKey}`, "content-type": "application/json" },
          body: JSON.stringify({
            model: OPENAI_TTS_MODEL,
            voice: OPENAI_VOICE,
            input: text,
            response_format: "pcm",
            speed,
            instructions: OPENAI_INSTRUCTIONS,
          }),
        },
        OPENAI_FIRST_BYTE_MS,
        signal,
      );
    },
  };
}

/**
 * Providers to try, in order, from `TTS_PROVIDER`:
 * - `auto`: Paxa first only when its key is set and its output may be public; OpenAI whenever its key
 *   is set. `prefer: "openai"` keeps an answer that already switched voices on the OpenAI voice.
 * - `paxa` / `openai`: only that service. There is no silent fallback to the other one, so a visitor's
 *   text never reaches a provider the operator did not choose.
 */
export function pickTts(prefer?: "openai"): TextToSpeech[] {
  const settings = config();
  const paxaReady = Boolean(settings.paxaApiKey) && settings.paxaPublicOutput;
  const openaiReady = Boolean(settings.openaiApiKey);
  if (settings.ttsProvider === "paxa") return paxaReady ? [paxaTts()] : [];
  if (settings.ttsProvider === "openai") return openaiReady ? [openaiTts()] : [];
  const chain: TextToSpeech[] = [];
  if (prefer !== "openai" && paxaReady) chain.push(paxaTts());
  if (openaiReady) chain.push(openaiTts());
  return chain;
}
