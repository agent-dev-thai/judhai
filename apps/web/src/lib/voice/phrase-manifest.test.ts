/**
 * The bundled phrase clips match the catalog: every phrase has a clip, every spoken clip still says the
 * catalog's words (change the words, then run `pnpm voice:phrases`), all speech is one voice, and the
 * bundle stays small.
 */
import { readFileSync, statSync } from "node:fs";
import { join } from "node:path";

import { describe, expect, it } from "vitest";

import { chime, type Manifest, thinkingCue, trimSilence } from "../../../scripts/build-voice-phrases.ts";
import th from "@/messages/th.json";
import { DEFAULT_VOICE_SPEED, PHRASE_NAMES, PHRASE_SAMPLE_RATE, phraseKey, phraseText } from "@/lib/voice/phrase-catalog";
import { phraseUrl } from "@/lib/voice/phrases";

const PUBLIC = join(process.cwd(), "public");
const manifest = JSON.parse(readFileSync(join(PUBLIC, "voice", "manifest.json"), "utf8")) as Manifest;
const byName = new Map(manifest.phrases.map((entry) => [entry.name, entry]));

/** 2.5 MiB for every clip together (24 kHz 16-bit PCM is about 47 KiB a second). */
const BUDGET_BYTES = 2.5 * 1024 * 1024;

describe("bundled voice phrases", () => {
  it("are raw 24 kHz PCM, one clip per phrase and nothing else", () => {
    expect(manifest.format).toBe("pcm_s16le");
    expect(manifest.sample_rate).toBe(PHRASE_SAMPLE_RATE);
    expect(manifest.phrases.map((entry) => entry.name)).toEqual(PHRASE_NAMES);
  });

  it.each(PHRASE_NAMES)("%s: the file is there, whole, and the size the manifest says", (name) => {
    const entry = byName.get(name)!;
    const size = statSync(join(PUBLIC, phraseUrl(name))).size;
    expect(size).toBe(entry.bytes);
    expect(size % 2).toBe(0);
    expect(size).toBeGreaterThan(PHRASE_SAMPLE_RATE * 2 * 0.2);
  });

  it.each(PHRASE_NAMES)("%s: says what the Thai catalog says now", (name) => {
    const entry = byName.get(name)!;
    expect(entry.key).toBe(phraseKey(name));
    expect(entry.text).toBe(phraseText(th, name));
  });

  it("the start tone is synthesised; every spoken phrase is one voice at the screen's default speed", () => {
    expect(byName.get("start")).toMatchObject({ provider: "synth", text: null });
    const spoken = manifest.phrases.filter((entry) => entry.text !== null);
    expect(new Set(spoken.map((entry) => `${entry.provider}/${entry.voice}/${entry.model}`)).size).toBe(1);
    for (const entry of spoken) {
      expect(["openai", "paxa"]).toContain(entry.provider);
      expect(entry.speed).toBe(DEFAULT_VOICE_SPEED);
    }
  });

  it("the start tone file is the chime the build script makes", () => {
    const bytes = readFileSync(join(PUBLIC, phraseUrl("start")));
    const tone = chime();
    expect(Buffer.compare(bytes, Buffer.from(tone.buffer, tone.byteOffset, tone.byteLength))).toBe(0);
  });

  it("the thinking cue is synthesised too, has no words and is the cue the build script makes", () => {
    expect(byName.get("wait")).toMatchObject({ provider: "synth", text: null, key: null });
    const bytes = readFileSync(join(PUBLIC, phraseUrl("wait")));
    const cue = thinkingCue();
    expect(Buffer.compare(bytes, Buffer.from(cue.buffer, cue.byteOffset, cue.byteLength))).toBe(0);
  });

  it("every spoken phrase is polite Thai ending with ค่ะ or a ค่ะ/คะ particle", () => {
    for (const entry of manifest.phrases.filter((item) => item.text !== null)) {
      expect(entry.text, entry.name).toMatch(/(ค่ะ|คะ)$/);
    }
  });

  it("stays small", () => {
    const total = manifest.phrases.reduce((sum, entry) => sum + entry.bytes, 0);
    expect(total).toBeLessThan(BUDGET_BYTES);
  });
});

describe("phrase build helpers", () => {
  it("the chime is short, soft and ends in silence", () => {
    const tone = chime();
    expect(tone.length / PHRASE_SAMPLE_RATE).toBeCloseTo(0.45, 2);
    const peak = tone.reduce((max, value) => Math.max(max, Math.abs(value)), 0);
    expect(peak).toBeGreaterThan(3000);
    expect(peak).toBeLessThan(16384);
    expect(tone.at(-1)).toBe(0);
  });

  it("the thinking cue is quiet (softer than the chime) and ends in silence", () => {
    const cue = thinkingCue();
    const peak = cue.reduce((max, value) => Math.max(max, Math.abs(value)), 0);
    expect(peak).toBeGreaterThan(1500);
    expect(peak).toBeLessThan(chime().reduce((max, value) => Math.max(max, Math.abs(value)), 0));
    expect(cue.at(-1)).toBe(0);
  });

  it("trimming drops leading and trailing silence but keeps a short lead-in and tail", () => {
    const rate = 1000;
    const samples = new Int16Array(3000);
    samples.fill(8000, 1000, 2000);
    const trimmed = trimSilence(samples, rate);
    // 30 ms before, 150 ms after.
    expect(trimmed.length).toBe(30 + 1000 + 150 - 1);
    expect(trimmed[0]).toBe(0);
    expect(trimSilence(new Int16Array(500), rate).length).toBe(0);
  });
});
