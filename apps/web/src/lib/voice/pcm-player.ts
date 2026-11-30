/**
 * Plays signed spoken lines through /api/voice/speak (docs/superpowers/specs/2026-11-26-voice-mode-and-visual-pass-design.md
 * § Latency plan). Each line is fetched as streamed 16-bit little-endian mono PCM at 24 kHz, decoded
 * chunk by chunk into Web Audio buffers and scheduled back to back, so speech starts with the first
 * chunk and lines follow each other with no gap.
 *
 * Requests go out in line order with at most `maxInFlight` open at once (1 by default: the Paxa free
 * plan allows one concurrent request; 2 suits Paxa Starter). One voice per answer: once a line comes
 * back as the OpenAI voice, every later line asks for OpenAI too, and a later line already requested
 * without that hint is requested again.
 */
import { API_URL } from "@/lib/api";
import type { SpokenLine as StreamedLine } from "@/lib/chat-types";

export const SAMPLE_RATE = 24_000;
/** How far ahead of "now" the first chunk of a run, or a chunk after an underrun, is scheduled. */
export const LEAD_IN_S = 0.05;
/** A chunk due less than this far ahead is treated as late (an underrun). */
const MIN_AHEAD_S = 0.01;

/** A spoken line as the chat stream delivers it (`SpokenLine` in chat-types); the player needs only text and sig. */
export type SpokenLine = Pick<StreamedLine, "text" | "sig"> & Partial<Pick<StreamedLine, "kind">>;

export type Voice = "paxa" | "openai";
export type SpeakErrorKind = "rate_limited" | "unavailable" | "network";

export type PcmPlayer = {
  /** Queues a line; `speed` is the speaking rate the server asks the voice for (0.5–1.5). */
  enqueue(line: SpokenLine, speed: number): void;
  /** Aborts every request, silences scheduled audio at once and forgets the queue. No onIdle follows. */
  stop(): void;
  /** Everything queued has been played (or skipped). */
  onIdle(cb: () => void): void;
  /** A line's first audio is starting now; `voice` is the voice the server used for it. */
  onLineStart(cb: (line: SpokenLine, info: { voice: Voice }) => void): void;
  /** A line could not be spoken and was skipped. */
  onError(cb: (line: SpokenLine, kind: SpeakErrorKind) => void): void;
};

export type PcmPlayerOptions = {
  fetch?: typeof fetch;
  speakUrl?: string;
  /** Concurrent speak requests. 1 on the Paxa free plan, 2 with Paxa Starter. */
  maxInFlight?: number;
  /** Ask for this voice from the first line; "openai" skips Paxa. */
  voice?: Voice;
};

/** Int16 LE → Float32 in [-1, 1). Chunks may split a sample; the odd byte is carried to the next chunk. */
export function createPcmDecoder() {
  let carry: number | null = null;
  return {
    push(chunk: Uint8Array): Float32Array<ArrayBuffer> {
      let bytes = chunk;
      if (carry !== null) {
        bytes = new Uint8Array(chunk.length + 1);
        bytes[0] = carry;
        bytes.set(chunk, 1);
        carry = null;
      }
      const count = bytes.length >> 1;
      if (bytes.length % 2 === 1) {
        carry = bytes[bytes.length - 1];
      }
      const out = new Float32Array(count);
      const view = new DataView(bytes.buffer, bytes.byteOffset, count * 2);
      for (let i = 0; i < count; i++) {
        out[i] = view.getInt16(i * 2, true) / 32768;
      }
      return out;
    },
    reset() {
      carry = null;
    },
  };
}

/** Wraps decoded samples in an AudioBuffer at 24 kHz; the context resamples to its own rate. */
export function toAudioBuffer(ctx: BaseAudioContext, samples: Float32Array<ArrayBuffer>): AudioBuffer {
  const buffer = ctx.createBuffer(1, samples.length, SAMPLE_RATE);
  buffer.copyToChannel(samples, 0);
  return buffer;
}

type Job = {
  line: SpokenLine;
  speed: number;
  state: "pending" | "fetching" | "done";
  controller?: AbortController;
  reader?: ReadableStreamDefaultReader<Uint8Array>;
  hint?: "openai";
  voice?: Voice;
  chunks: Float32Array<ArrayBuffer>[];
  started: boolean;
  /** Reported through onError: never requested or played again. */
  failed: boolean;
};

export function createPcmPlayer(ctx: AudioContext, options: PcmPlayerOptions = {}): PcmPlayer {
  const fetchImpl = options.fetch ?? ((...args: Parameters<typeof fetch>) => fetch(...args));
  const speakUrl = options.speakUrl ?? `${API_URL}/voice/speak`;
  const maxInFlight = Math.max(1, options.maxInFlight ?? 1);

  const idleListeners = new Set<() => void>();
  const startListeners = new Set<(line: SpokenLine, info: { voice: Voice }) => void>();
  const errorListeners = new Set<(line: SpokenLine, kind: SpeakErrorKind) => void>();

  let jobs: Job[] = [];
  let preferOpenai = options.voice === "openai";
  let nextTime = 0;
  let sources = new Set<AudioBufferSourceNode>();
  let timers = new Set<ReturnType<typeof setTimeout>>();
  let busy = false;

  function inFlight() {
    return jobs.filter((job) => job.state === "fetching").length;
  }

  function release(job: Job) {
    job.controller?.abort();
    void job.reader?.cancel().catch(() => {});
    job.controller = undefined;
    job.reader = undefined;
  }

  function fail(job: Job, kind: SpeakErrorKind) {
    job.failed = true;
    job.state = "done";
    job.chunks = [];
    for (const cb of errorListeners) cb(job.line, kind);
    pump();
  }

  /**
   * The answer now speaks with OpenAI. Every other line requested for Paxa that has not started
   * playing, earlier or later, is requested again; a line already reported as failed stays skipped.
   */
  function switchToOpenai(from: Job) {
    preferOpenai = true;
    for (const job of jobs) {
      if (job === from || job.started || job.failed) continue;
      if (job.state !== "pending" && job.hint !== "openai") {
        release(job);
        job.state = "pending";
        job.chunks = [];
        job.voice = undefined;
      }
    }
  }

  async function request(job: Job) {
    const controller = new AbortController();
    const decoder = createPcmDecoder();
    job.controller = controller;
    job.state = "fetching";
    job.hint = preferOpenai ? "openai" : undefined;
    const current = () => job.controller === controller && !controller.signal.aborted;

    let response: Response;
    try {
      response = await fetchImpl(speakUrl, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          text: job.line.text,
          sig: job.line.sig,
          speed: job.speed,
          ...(job.hint ? { voice: job.hint } : {}),
        }),
        signal: controller.signal,
      });
    } catch (error) {
      if (current()) fail(job, error instanceof TypeError ? "network" : "unavailable");
      return;
    }
    if (!current()) {
      void response.body?.cancel().catch(() => {});
      return;
    }
    if (!response.ok || !response.body) {
      void response.body?.cancel().catch(() => {});
      fail(job, response.status === 429 ? "rate_limited" : "unavailable");
      return;
    }

    job.voice = response.headers.get("x-voice") === "openai" ? "openai" : "paxa";
    if (job.voice === "openai" && !preferOpenai) {
      switchToOpenai(job);
    }
    const reader = response.body.getReader();
    job.reader = reader;
    pump();
    for (;;) {
      let result: ReadableStreamReadResult<Uint8Array>;
      try {
        result = await reader.read();
      } catch {
        // A body cut mid-stream keeps what already arrived.
        break;
      }
      if (!current()) return;
      if (result.done) break;
      const samples = decoder.push(result.value);
      if (samples.length) {
        job.chunks.push(samples);
        pump();
      }
    }
    if (!current()) return;
    job.state = "done";
    job.reader = undefined;
    pump();
  }

  function schedule(job: Job) {
    for (const samples of job.chunks) {
      const source = ctx.createBufferSource();
      source.buffer = toAudioBuffer(ctx, samples);
      source.connect(ctx.destination);
      const now = ctx.currentTime;
      const at = nextTime < now + MIN_AHEAD_S ? now + LEAD_IN_S : nextTime;
      source.onended = () => {
        sources.delete(source);
        pump();
      };
      sources.add(source);
      source.start(at);
      nextTime = at + samples.length / SAMPLE_RATE;

      if (!job.started) {
        job.started = true;
        const voice = job.voice ?? "paxa";
        const timer = setTimeout(
          () => {
            timers.delete(timer);
            for (const cb of startListeners) cb(job.line, { voice });
          },
          Math.max(0, (at - ctx.currentTime) * 1000),
        );
        timers.add(timer);
      }
    }
    job.chunks = [];
  }

  function pump() {
    // Start requests in line order, up to the cap.
    for (const job of jobs) {
      if (inFlight() >= maxInFlight) break;
      if (job.state === "pending") void request(job);
    }
    // Schedule the head line; move on once its body is complete.
    while (jobs.length) {
      const head = jobs[0];
      if (head.state === "pending") break;
      if (head.voice) schedule(head);
      if (head.state !== "done") break;
      jobs.shift();
      if (jobs.length) {
        for (const job of jobs) {
          if (inFlight() >= maxInFlight) break;
          if (job.state === "pending") void request(job);
        }
      }
    }
    if (busy && jobs.length === 0 && sources.size === 0) {
      busy = false;
      for (const cb of idleListeners) cb();
    }
  }

  return {
    enqueue(line, speed) {
      busy = true;
      jobs.push({ line, speed, state: "pending", chunks: [], started: false, failed: false });
      pump();
    },
    stop() {
      const old = jobs;
      jobs = [];
      for (const job of old) release(job);
      for (const source of sources) {
        source.onended = null;
        try {
          source.stop();
        } catch {
          // never started
        }
        source.disconnect();
      }
      sources = new Set();
      for (const timer of timers) clearTimeout(timer);
      timers = new Set();
      nextTime = 0;
      busy = false;
      preferOpenai = options.voice === "openai";
    },
    onIdle(cb) {
      idleListeners.add(cb);
    },
    onLineStart(cb) {
      startListeners.add(cb);
    },
    onError(cb) {
      errorListeners.add(cb);
    },
  };
}

let shared: AudioContext | undefined;

/** The context `unlockAudio` created, if any. */
export function sharedAudioContext(): AudioContext | undefined {
  return shared;
}

/**
 * Call from the first tap. Creates (once) and resumes the AudioContext and plays one silent sample,
 * which is what unlocks audio output on iOS Safari. Everything up to `resume()` runs synchronously
 * inside the gesture.
 */
export async function unlockAudio(): Promise<AudioContext> {
  if (!shared) {
    const Ctor =
      window.AudioContext ?? (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
    shared = new Ctor();
  }
  const ctx = shared;
  const resumed = ctx.state === "running" ? Promise.resolve() : ctx.resume();
  const silence = ctx.createBufferSource();
  silence.buffer = ctx.createBuffer(1, 1, SAMPLE_RATE);
  silence.connect(ctx.destination);
  silence.start(0);
  await resumed;
  return ctx;
}
