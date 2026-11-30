/**
 * Fixed phrases (start tone, thinking cue, prompts, no-speech, error and report lines) bundled with the
 * app as 24 kHz 16-bit mono PCM under /public/voice (made by `pnpm voice:phrases`), so they play at once
 * without /api/voice/speak. A missing clip is skipped silently: the screen always says the same thing in text.
 */
import { createPcmDecoder, sharedAudioContext, toAudioBuffer } from "@/lib/voice/pcm-player";
import type { PhraseName } from "@/lib/voice/phrase-catalog";

export type { PhraseName };

export type PlayingPhrase = {
  /** True when the clip played to the end; false when missing, stopped or without audio. */
  done: Promise<boolean>;
  stop(): void;
};

export type PhraseOptions = { ctx?: AudioContext; fetch?: typeof fetch };

const cache = new Map<PhraseName, Promise<Float32Array<ArrayBuffer> | null>>();

export function phraseUrl(name: PhraseName): string {
  return `/voice/${name}.pcm`;
}

/** For tests. */
export function clearPhraseCache() {
  cache.clear();
}

function load(name: PhraseName, fetchImpl: typeof fetch) {
  let clip = cache.get(name);
  if (!clip) {
    clip = fetchImpl(phraseUrl(name))
      .then(async (response) => {
        if (!response.ok) return null;
        const samples = createPcmDecoder().push(new Uint8Array(await response.arrayBuffer()));
        return samples.length ? samples : null;
      })
      .catch(() => null);
    // A failed load is retried next time.
    void clip.then((samples) => {
      if (!samples) cache.delete(name);
    });
    cache.set(name, clip);
  }
  return clip;
}

/** Fetches clips ahead of need (for example the filler and the offline line), so they play without a wait. */
export function preloadPhrases(names: PhraseName[], options: Pick<PhraseOptions, "fetch"> = {}) {
  const fetchImpl = options.fetch ?? ((...args: Parameters<typeof fetch>) => fetch(...args));
  for (const name of names) void load(name, fetchImpl);
}

export function playPhrase(name: PhraseName, options: PhraseOptions = {}): PlayingPhrase {
  const fetchImpl = options.fetch ?? ((...args: Parameters<typeof fetch>) => fetch(...args));
  let stopped = false;
  let source: AudioBufferSourceNode | undefined;
  let settle!: (played: boolean) => void;
  const done = new Promise<boolean>((resolve) => (settle = resolve));

  void load(name, fetchImpl).then((samples) => {
    const ctx = options.ctx ?? sharedAudioContext();
    if (stopped || !samples || !ctx) {
      settle(false);
      return;
    }
    source = ctx.createBufferSource();
    source.buffer = toAudioBuffer(ctx, samples);
    source.connect(ctx.destination);
    source.onended = () => settle(!stopped);
    source.start(ctx.currentTime);
  });

  return {
    done,
    stop() {
      stopped = true;
      if (source) {
        try {
          source.stop();
        } catch {
          // already ended
        }
      }
      settle(false);
    },
  };
}
