import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { NO_SPEECH_MS, SILENCE_MS, createBatchListener, type BatchDeps } from "@/lib/voice/batch-stt";
import type { ListeningSession } from "@/lib/voice/realtime-stt";

class FakeTrack {
  enabled = true;
  stopped = false;
  stop() {
    this.stopped = true;
  }
}
const track = new FakeTrack();
const stream = { getTracks: () => [track] } as unknown as MediaStream;

/** The level the fake analyser reports; tests move it between silence and speech. */
let amplitude = 0;

class FakeRecorder {
  static isTypeSupported = () => true;
  state: "inactive" | "recording" = "inactive";
  mimeType = "audio/webm";
  ondataavailable: ((event: { data: Blob }) => void) | null = null;
  onstop: (() => void) | null = null;
  constructor(readonly stream: MediaStream) {}
  start() {
    this.state = "recording";
  }
  stop() {
    this.state = "inactive";
    this.ondataavailable?.({ data: new Blob([new Uint8Array([1, 2, 3])]) });
    queueMicrotask(() => this.onstop?.());
  }
}

const context = {
  createMediaStreamSource: () => ({ connect: () => {}, disconnect: () => {} }),
  createAnalyser: () => ({
    fftSize: 0,
    getFloatTimeDomainData: (out: Float32Array) => out.fill(amplitude),
    disconnect: () => {},
  }),
} as unknown as AudioContext;

function make(fetchImpl: () => Promise<Response>) {
  const fetch = vi.fn(fetchImpl);
  const deps: Partial<BatchDeps> = {
    getUserMedia: async () => stream,
    MediaRecorder: FakeRecorder as unknown as typeof MediaRecorder,
    fetch: fetch as unknown as typeof globalThis.fetch,
    audioContext: context,
  };
  return { listener: createBatchListener({ deps, closeOnPageHide: false }), fetch };
}

function track$(session: ListeningSession) {
  const seen = { final: [] as string[], error: [] as string[], ended: 0, ready: 0, speechEnd: 0 };
  session.onReady(() => seen.ready++);
  session.onSpeechEnd(() => seen.speechEnd++);
  session.onFinal((text) => seen.final.push(text));
  session.onError((kind) => seen.error.push(kind));
  session.onEnd(() => seen.ended++);
  return seen;
}

beforeEach(() => {
  vi.useFakeTimers();
  amplitude = 0;
  track.enabled = true;
  track.stopped = false;
});
afterEach(() => vi.useRealTimers());

/** Quiet room for the calibration, then speech, then a pause. */
async function speakThenPause() {
  await vi.advanceTimersByTimeAsync(400);
  amplitude = 0.1;
  await vi.advanceTimersByTimeAsync(500);
  amplitude = 0;
  await vi.advanceTimersByTimeAsync(SILENCE_MS + 100);
}

describe("createBatchListener (STT_PROVIDER=paxa)", () => {
  it("records, ends the turn on a pause, sends the audio and delivers the text", async () => {
    const { listener, fetch } = make(async () => Response.json({ text: "ทำบัตรประชาชน" }));
    const session = listener.listen();
    const seen = track$(session);
    await vi.advanceTimersByTimeAsync(0);
    expect(seen.ready).toBe(1);
    expect(track.enabled).toBe(true);
    await speakThenPause();
    expect(seen.speechEnd).toBe(1);
    expect(fetch).toHaveBeenCalledTimes(1);
    expect(fetch.mock.calls[0]).toBeDefined();
    expect(seen.final).toEqual(["ทำบัตรประชาชน"]);
    expect(seen.ended).toBe(1);
    // The mic is switched off again once the turn is over.
    expect(track.enabled).toBe(false);
  });

  it("reports no_speech without sending anything when nobody speaks", async () => {
    const { listener, fetch } = make(async () => Response.json({ text: "" }));
    const seen = track$(listener.listen());
    await vi.advanceTimersByTimeAsync(NO_SPEECH_MS + 100);
    expect(seen.error).toEqual(["no_speech"]);
    expect(fetch).not.toHaveBeenCalled();
  });

  it("maps a 429 to rate_limited and a server error to unavailable", async () => {
    for (const [status, kind] of [[429, "rate_limited"], [503, "unavailable"]] as const) {
      const { listener } = make(async () => new Response("{}", { status }));
      const seen = track$(listener.listen());
      await vi.advanceTimersByTimeAsync(0);
      await speakThenPause();
      expect(seen.error).toEqual([kind]);
      expect(seen.final).toEqual([]);
    }
  });

  it("stop() after speech sends what was said; cancel() sends nothing", async () => {
    const { listener, fetch } = make(async () => Response.json({ text: "สวัสดี" }));
    const session = listener.listen();
    const seen = track$(session);
    await vi.advanceTimersByTimeAsync(400);
    amplitude = 0.1;
    await vi.advanceTimersByTimeAsync(500);
    session.stop();
    await vi.advanceTimersByTimeAsync(10);
    expect(seen.final).toEqual(["สวัสดี"]);

    const second = listener.listen();
    const again = track$(second);
    await vi.advanceTimersByTimeAsync(10);
    second.cancel();
    await vi.advanceTimersByTimeAsync(SILENCE_MS * 2);
    expect(fetch).toHaveBeenCalledTimes(1);
    expect(again.ended).toBe(0);
  });
});
