import { beforeEach, describe, expect, it, vi } from "vitest";

import { clearPhraseCache, phraseUrl, playPhrase, preloadPhrases } from "@/lib/voice/phrases";

class FakeSource {
  buffer: { length: number; sampleRate: number; data: Float32Array } | null = null;
  startedAt: number | null = null;
  stopped = false;
  onended: (() => void) | null = null;
  connect() {}
  disconnect() {}
  start(when = 0) {
    this.startedAt = when;
  }
  stop() {
    this.stopped = true;
    this.onended?.();
  }
}

class FakeContext {
  currentTime = 3;
  destination = {};
  sources: FakeSource[] = [];
  createBuffer(_channels: number, length: number, sampleRate: number) {
    const data = new Float32Array(length);
    return { length, sampleRate, data, getChannelData: () => data, copyToChannel: (s: Float32Array) => data.set(s) };
  }
  createBufferSource() {
    const source = new FakeSource();
    this.sources.push(source);
    return source;
  }
}

describe("playPhrase", () => {
  let ctx: FakeContext;

  beforeEach(() => {
    clearPhraseCache();
    ctx = new FakeContext();
  });

  it("serves bundled phrases as 24 kHz PCM files under /voice", () => {
    expect(phraseUrl("wait")).toBe("/voice/wait.pcm");
  });

  it("decodes the clip, plays it now, and resolves when it ends", async () => {
    const fetchImpl = vi.fn(async () => new Response(new Uint8Array([0x00, 0x40, 0x00, 0xc0])));
    const playing = playPhrase("wait", { ctx: ctx as unknown as AudioContext, fetch: fetchImpl as never });
    await vi.waitFor(() => expect(ctx.sources).toHaveLength(1));
    const [source] = ctx.sources;
    expect(fetchImpl).toHaveBeenCalledWith("/voice/wait.pcm");
    expect(source.startedAt).toBe(3);
    expect(source.buffer?.sampleRate).toBe(24_000);
    expect(Array.from(source.buffer!.data)).toEqual([0.5, -0.5]);
    source.onended?.();
    await expect(playing.done).resolves.toBe(true);
  });

  it("fetches each clip once", async () => {
    const fetchImpl = vi.fn(async () => new Response(new Uint8Array([0, 0])));
    const opts = { ctx: ctx as unknown as AudioContext, fetch: fetchImpl as never };
    const first = playPhrase("start", opts);
    await vi.waitFor(() => expect(ctx.sources).toHaveLength(1));
    ctx.sources[0].onended?.();
    await first.done;
    const second = playPhrase("start", opts);
    await vi.waitFor(() => expect(ctx.sources).toHaveLength(2));
    ctx.sources[1].onended?.();
    await second.done;
    expect(fetchImpl).toHaveBeenCalledTimes(1);
  });

  it("preloading fetches each clip once, and a later play uses it", async () => {
    const fetchImpl = vi.fn<(url: string) => Promise<Response>>(async () => new Response(new Uint8Array([0, 0])));
    preloadPhrases(["wait", "offline"], { fetch: fetchImpl as never });
    expect(fetchImpl.mock.calls.map(([url]) => url)).toEqual(["/voice/wait.pcm", "/voice/offline.pcm"]);
    const playing = playPhrase("wait", { ctx: ctx as unknown as AudioContext, fetch: fetchImpl as never });
    await vi.waitFor(() => expect(ctx.sources).toHaveLength(1));
    ctx.sources[0].onended?.();
    await expect(playing.done).resolves.toBe(true);
    expect(fetchImpl).toHaveBeenCalledTimes(2);
  });

  it("resolves false and plays nothing when the clip is missing", async () => {
    const fetchImpl = vi.fn(async () => new Response("not found", { status: 404 }));
    const playing = playPhrase("no_speech", { ctx: ctx as unknown as AudioContext, fetch: fetchImpl as never });
    await expect(playing.done).resolves.toBe(false);
    expect(ctx.sources).toHaveLength(0);
  });

  it("stop() silences the clip and resolves false", async () => {
    const fetchImpl = vi.fn(async () => new Response(new Uint8Array([0, 0])));
    const playing = playPhrase("offline", { ctx: ctx as unknown as AudioContext, fetch: fetchImpl as never });
    await vi.waitFor(() => expect(ctx.sources).toHaveLength(1));
    playing.stop();
    expect(ctx.sources[0].stopped).toBe(true);
    await expect(playing.done).resolves.toBe(false);
  });

  it("stop() before the clip loads means it never plays", async () => {
    const fetchImpl = vi.fn(async () => new Response(new Uint8Array([0, 0])));
    const playing = playPhrase("wait", { ctx: ctx as unknown as AudioContext, fetch: fetchImpl as never });
    playing.stop();
    await expect(playing.done).resolves.toBe(false);
    expect(ctx.sources).toHaveLength(0);
  });
});
