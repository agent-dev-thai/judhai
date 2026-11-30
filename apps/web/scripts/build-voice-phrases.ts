/**
 * Makes the fixed phrases voice mode plays from bundled clips: `public/voice/<name>.pcm` (24 kHz 16-bit
 * mono PCM, what the player decodes) plus `public/voice/manifest.json` (name, catalog key, text, provider,
 * voice, model, speed, bytes).
 *
 *   pnpm voice:phrases                            # OpenAI voice, or Paxa when TTS_PROVIDER=paxa; --provider overrides
 *   pnpm voice:phrases --provider paxa            # Paxa voice; needs PAXA_PUBLIC_OUTPUT=on
 *   pnpm voice:phrases --force                    # remake every clip
 *   pnpm voice:phrases --only wait,offline        # remake these (a clip still missing is made too)
 *
 * (`pnpm voice:phrases` is `node scripts/build-voice-phrases.ts`: Node runs the TypeScript directly.)
 *
 * The words come from the Thai message catalog (`src/lib/voice/phrase-catalog.ts` says which key), so
 * the screen shows the sentence the clip says. Idempotent: a clip whose text, provider, voice, model and
 * speed match the manifest, and whose file is intact, is kept without a request. One request per clip
 * that changed. The start tone and the thinking cue are synthesised here, not spoken.
 *
 * Keys come from the environment or the repo-root `.env`, and are never printed. Nothing spoken is
 * logged beyond the phrase name.
 */
import { existsSync, mkdirSync, readFileSync, statSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

import { DEFAULT_VOICE_SPEED, PHRASE_NAMES, PHRASE_SAMPLE_RATE, type PhraseName, phraseKey, phraseText } from "../src/lib/voice/phrase-catalog.ts";
import {
  OPENAI_INSTRUCTIONS,
  OPENAI_TTS_MODEL,
  OPENAI_VOICE,
  PAXA_DEFAULT_VOICE,
  PAXA_MODEL,
  PAXA_TTS_URL,
} from "../src/server/speech/voices.ts";

const APP_DIR = join(dirname(fileURLToPath(import.meta.url)), "..");
const OUT_DIR = join(APP_DIR, "public", "voice");
const MANIFEST = join(OUT_DIR, "manifest.json");
const REPO_ENV = join(APP_DIR, "..", "..", ".env");

export type ManifestEntry = {
  name: PhraseName;
  /** Catalog key under `voice`; null for the synthesised tone. */
  key: string | null;
  text: string | null;
  provider: "openai" | "paxa" | "synth";
  voice: string | null;
  model: string | null;
  speed: number | null;
  /** Size of `<name>.pcm`. */
  bytes: number;
};

export type Manifest = { format: string; sample_rate: number; phrases: ManifestEntry[] };

type Provider = "openai" | "paxa";

function args() {
  const argv = process.argv.slice(2);
  const value = (flag: string) => {
    const at = argv.indexOf(flag);
    return at >= 0 ? argv[at + 1] : undefined;
  };
  const provider = (value("--provider") ?? (process.env.TTS_PROVIDER === "paxa" ? "paxa" : "openai")) as Provider;
  if (provider !== "openai" && provider !== "paxa") throw new Error(`unknown provider "${provider}" (openai or paxa)`);
  const only = value("--only")?.split(",").map((name) => name.trim()) as PhraseName[] | undefined;
  for (const name of only ?? []) {
    if (!PHRASE_NAMES.includes(name)) throw new Error(`unknown phrase "${name}"`);
  }
  return { provider, force: argv.includes("--force"), only };
}

function readManifest(): Manifest | null {
  try {
    return JSON.parse(readFileSync(MANIFEST, "utf8")) as Manifest;
  } catch {
    return null;
  }
}

// --- audio helpers --------------------------------------------------------------------------------

const toBytes = (samples: Int16Array) => new Uint8Array(samples.buffer, samples.byteOffset, samples.byteLength);

function fromBytes(bytes: Uint8Array): Int16Array {
  const even = bytes.byteLength - (bytes.byteLength % 2);
  const copy = new Uint8Array(even);
  copy.set(bytes.subarray(0, even));
  return new Int16Array(copy.buffer);
}

/**
 * Cuts leading and trailing silence (below about -40 dB), keeping a short lead-in and tail, and fades the
 * cut edges so they never click. Clips start sooner and the bundle stays small.
 */
export function trimSilence(samples: Int16Array, rate = PHRASE_SAMPLE_RATE): Int16Array {
  const threshold = 330;
  let start = 0;
  while (start < samples.length && Math.abs(samples[start]) < threshold) start++;
  let end = samples.length - 1;
  while (end > start && Math.abs(samples[end]) < threshold) end--;
  if (start >= end) return new Int16Array(0);
  const lead = Math.round(rate * 0.03);
  const tail = Math.round(rate * 0.15);
  const out = samples.slice(Math.max(0, start - lead), Math.min(samples.length, end + tail));
  const fade = Math.min(Math.round(rate * 0.01), Math.floor(out.length / 2));
  for (let i = 0; i < fade; i++) {
    const gain = i / fade;
    out[i] = Math.round(out[i] * gain);
    out[out.length - 1 - i] = Math.round(out[out.length - 1 - i] * gain);
  }
  return out;
}

/** A soft rising two-note chime (E5 then A5), about 0.45 s: the mic is open. */
export function chime(rate = PHRASE_SAMPLE_RATE): Int16Array {
  const notes = [
    { freq: 659.25, at: 0, length: 0.3 },
    { freq: 880, at: 0.14, length: 0.31 },
  ];
  const total = Math.round(rate * 0.45);
  const mix = new Float32Array(total);
  for (const note of notes) {
    const from = Math.round(note.at * rate);
    const count = Math.min(Math.round(note.length * rate), total - from);
    for (let i = 0; i < count; i++) {
      const t = i / rate;
      const attack = Math.min(1, t / 0.006);
      const decay = Math.exp(-t * 9);
      // A little of the octave makes it a bell rather than a beep.
      const tone = Math.sin(2 * Math.PI * note.freq * t) + 0.18 * Math.sin(4 * Math.PI * note.freq * t);
      mix[from + i] += tone * attack * decay;
    }
  }
  const out = new Int16Array(total);
  for (let i = 0; i < total; i++) {
    // Fade the last 20 ms to silence; peak about -11 dBFS, softer than speech.
    const end = Math.min(1, (total - 1 - i) / (rate * 0.02));
    out[i] = Math.round(Math.max(-1, Math.min(1, mix[i] * 0.24 * end)) * 32767);
  }
  return out;
}

/**
 * A quiet "thinking" cue, about 1.3 s: three soft low bubbles (C5, D5, C5) that sit well under speech.
 * It plays instead of a spoken "please wait" when the answer is slow to start.
 */
export function thinkingCue(rate = PHRASE_SAMPLE_RATE): Int16Array {
  const notes = [
    { freq: 523.25, at: 0, length: 0.4 },
    { freq: 587.33, at: 0.4, length: 0.4 },
    { freq: 523.25, at: 0.8, length: 0.5 },
  ];
  const total = Math.round(rate * 1.3);
  const mix = new Float32Array(total);
  for (const note of notes) {
    const from = Math.round(note.at * rate);
    const count = Math.min(Math.round(note.length * rate), total - from);
    for (let i = 0; i < count; i++) {
      const t = i / rate;
      const attack = Math.min(1, t / 0.02);
      const decay = Math.exp(-t * 7);
      mix[from + i] += Math.sin(2 * Math.PI * note.freq * t) * attack * decay;
    }
  }
  const out = new Int16Array(total);
  for (let i = 0; i < total; i++) {
    const end = Math.min(1, (total - 1 - i) / (rate * 0.03));
    out[i] = Math.round(Math.max(-1, Math.min(1, mix[i] * 0.14 * end)) * 32767);
  }
  return out;
}

// --- providers ------------------------------------------------------------------------------------

type Voice = { provider: Provider; voice: string; model: string; speed: number };

function voiceOf(provider: Provider): Voice {
  if (provider === "paxa") {
    return { provider, voice: process.env.TTS_VOICE || PAXA_DEFAULT_VOICE, model: PAXA_MODEL, speed: DEFAULT_VOICE_SPEED };
  }
  return { provider, voice: OPENAI_VOICE, model: OPENAI_TTS_MODEL, speed: DEFAULT_VOICE_SPEED };
}

async function synthesise(text: string, voice: Voice): Promise<Uint8Array> {
  let response: Response;
  if (voice.provider === "paxa") {
    const key = process.env.PAXA_API_KEY;
    if (!key) throw new Error("PAXA_API_KEY is not set");
    response = await fetch(PAXA_TTS_URL, {
      method: "POST",
      headers: { authorization: `Bearer ${key}`, "content-type": "application/json" },
      body: JSON.stringify({
        text,
        voice: voice.voice,
        model: voice.model,
        format: "pcm",
        sample_rate: PHRASE_SAMPLE_RATE,
        speed: voice.speed,
        stream: true,
        language: "th",
      }),
    });
  } else {
    const key = process.env.OPENAI_API_KEY;
    if (!key) throw new Error("OPENAI_API_KEY is not set");
    const base = process.env.OPENAI_BASE_URL || "https://api.openai.com/v1";
    response = await fetch(`${base}/audio/speech`, {
      method: "POST",
      headers: { authorization: `Bearer ${key}`, "content-type": "application/json" },
      body: JSON.stringify({
        model: voice.model,
        voice: voice.voice,
        input: text,
        response_format: "pcm",
        speed: voice.speed,
        instructions: OPENAI_INSTRUCTIONS,
      }),
    });
  }
  if (!response.ok) {
    // The status only: an error body can echo the request.
    throw new Error(`${voice.provider} speech failed with status ${response.status}`);
  }
  const type = response.headers.get("content-type") ?? "";
  if (/json|text\//.test(type)) throw new Error(`${voice.provider} returned ${type}, not audio`);
  return new Uint8Array(await response.arrayBuffer());
}

// --- main -----------------------------------------------------------------------------------------

function same(entry: ManifestEntry | undefined, want: Omit<ManifestEntry, "bytes">): entry is ManifestEntry {
  if (!entry) return false;
  const file = join(OUT_DIR, `${want.name}.pcm`);
  if (!existsSync(file) || statSync(file).size !== entry.bytes) return false;
  return (
    entry.key === want.key &&
    entry.text === want.text &&
    entry.provider === want.provider &&
    entry.voice === want.voice &&
    entry.model === want.model &&
    entry.speed === want.speed
  );
}

async function main() {
  const { provider, force, only } = args();
  if (existsSync(REPO_ENV)) process.loadEnvFile(REPO_ENV);
  if (provider === "paxa" && process.env.PAXA_PUBLIC_OUTPUT !== "on") {
    throw new Error("Paxa audio may be published only on a paid plan: set PAXA_PUBLIC_OUTPUT=on first");
  }
  const catalog = JSON.parse(readFileSync(join(APP_DIR, "src", "messages", "th.json"), "utf8")) as { voice: unknown };
  const voice = voiceOf(provider);
  const previous = new Map((readManifest()?.phrases ?? []).map((entry) => [entry.name, entry]));
  mkdirSync(OUT_DIR, { recursive: true });

  const entries: ManifestEntry[] = [];
  let requests = 0;
  for (const name of PHRASE_NAMES) {
    const key = phraseKey(name);
    const text = phraseText(catalog, name);
    if (key && !text) throw new Error(`no Thai text at voice.${key} for "${name}"`);
    const want: Omit<ManifestEntry, "bytes"> = key
      ? { name, key, text, provider: voice.provider, voice: voice.voice, model: voice.model, speed: voice.speed }
      : { name, key: null, text: null, provider: "synth", voice: null, model: null, speed: null };
    const old = previous.get(name);
    const skip = only ? !only.includes(name) : !force && same(old, want);
    if (skip && old) {
      entries.push(old);
      console.log(`keep  ${name}`);
      continue;
    }
    let samples: Int16Array;
    if (text) {
      requests++;
      samples = trimSilence(fromBytes(await synthesise(text, voice)));
      if (samples.length === 0) throw new Error(`"${name}" came back silent`);
    } else {
      samples = name === "wait" ? thinkingCue() : chime();
    }
    const bytes = toBytes(samples);
    writeFileSync(join(OUT_DIR, `${name}.pcm`), bytes);
    entries.push({ ...want, bytes: bytes.byteLength });
    console.log(`make  ${name}  ${(samples.length / PHRASE_SAMPLE_RATE).toFixed(2)} s  ${bytes.byteLength} bytes`);
  }

  const manifest: Manifest = { format: "pcm_s16le", sample_rate: PHRASE_SAMPLE_RATE, phrases: entries };
  writeFileSync(MANIFEST, `${JSON.stringify(manifest, null, 2)}\n`);
  const total = entries.reduce((sum, entry) => sum + entry.bytes, 0);
  console.log(`${entries.length} phrases, ${requests} speech requests, ${(total / 1024).toFixed(0)} KiB in total`);
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  main().catch((error: unknown) => {
    console.error(error instanceof Error ? error.message : "failed");
    process.exitCode = 1;
  });
}
