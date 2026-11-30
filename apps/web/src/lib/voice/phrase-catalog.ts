/**
 * The fixed phrases voice mode plays from bundled clips under /public/voice, and where each one's words
 * live. The words are in the message catalogs (`voice.*` keys, so the screen shows the same sentence it
 * says); `scripts/build-voice-phrases.ts` reads them from there to make the clips, and a test checks
 * that every clip in `public/voice/manifest.json` still says what the catalog says.
 *
 * No imports: the build script runs this file directly with Node.
 */
export const PHRASES = {
  /** A short two-note chime, synthesised by the build script: the mic is open. */
  start: { tone: true },
  /** A soft synthesised cue (no words) while an answer is on its way: "still thinking". */
  wait: { tone: true },
  /** The first turn of a visit is ready: invites the user to speak. */
  speak_now: { key: "phrases.speakNow" },
  /** A later turn is ready after a fresh connection (the user saw "connecting"). */
  listening: { key: "phrases.listening" },
  no_speech: { key: "status.noSpeech" },
  permission: { key: "errors.permission" },
  offline: { key: "errors.offline" },
  rate_limited: { key: "errors.rate_limited" },
  unavailable: { key: "errors.unavailable" },
  report_confirm: { key: "submit.confirm" },
  report_sent: { key: "submit.sent" },
  report_failed: { key: "submit.failed" },
} as const satisfies Record<string, { tone: true } | { key: string }>;

export type PhraseName = keyof typeof PHRASES;

export const PHRASE_NAMES = Object.keys(PHRASES) as PhraseName[];

/** The catalog key (under `voice`) that holds a spoken phrase's words; null for the tone. */
export function phraseKey(name: PhraseName): string | null {
  const entry: { tone: true } | { key: string } = PHRASES[name];
  return "key" in entry ? entry.key : null;
}

/** A phrase's words from a message catalog, or null for the tone (or a missing key). */
export function phraseText(catalog: { voice: unknown }, name: PhraseName): string | null {
  const key = phraseKey(name);
  if (!key) return null;
  let value: unknown = catalog.voice;
  for (const part of key.split(".")) {
    value = typeof value === "object" && value !== null ? (value as Record<string, unknown>)[part] : undefined;
  }
  return typeof value === "string" ? value : null;
}

/** Bundled clips are raw PCM: 24 kHz, 16-bit little-endian, mono, no header (what the player decodes). */
export const PHRASE_SAMPLE_RATE = 24_000;

/** The voice screen's default reading speed; the clips are made at it. */
export const DEFAULT_VOICE_SPEED = 1;
