import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { LEAD_IN_S, createPcmDecoder, createPcmPlayer, type SpokenLine } from "@/lib/voice/pcm-player";

// ---- fakes --------------------------------------------------------------------------------------

class FakeBuffer {
  readonly data: Float32Array;
  constructor(
    readonly numberOfChannels: number,
    readonly length: number,
    readonly sampleRate: number,
  ) {
    this.data = new Float32Array(length);
  }
  get duration() {
    return this.length / this.sampleRate;
  }
  getChannelData() {
    return this.data;
  }
  copyToChannel(source: Float32Array) {
    this.data.set(source);
  }
}

class FakeSource {
  buffer: FakeBuffer | null = null;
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
  }
  end() {
    this.onended?.();
  }
}

class FakeContext {
  currentTime = 0;
  sampleRate = 48_000;
  state = "running";
  destination = {};
  sources: FakeSource[] = [];
  createBuffer(channels: number, length: number, rate: number) {
    return new FakeBuffer(channels, length, rate);
  }
  createBufferSource() {
    const source = new FakeSource();
    this.sources.push(source);
    return source;
  }
  resume() {
    return Promise.resolve();
  }
}

/** A speak response whose body the test feeds chunk by chunk. */
function controlledResponse(voice: "paxa" | "openai", status = 200) {
  let controller!: ReadableStreamDefaultController<Uint8Array>;
  const body = new ReadableStream<Uint8Array>({
    start(c) {
      controller = c;
    },
  });
  const response = new Response(status === 200 ? body : JSON.stringify({ error: "unavailable" }), {
    status,
    headers: status === 200 ? { "content-type": "audio/pcm;rate=24000", "x-voice": voice } : {},
  });
  return {
    response,
    push(bytes: number[] | Uint8Array) {
      controller.enqueue(bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes));
    },
    end() {
      controller.close();
    },
  };
}

type Call = { url: string; body: { text: string; sig: string; speed: number; voice?: string }; signal: AbortSignal };

function fakeFetch() {
  const calls: Call[] = [];
  const responders: ((call: Call) => Response | Promise<Response>)[] = [];
  const fetchImpl = vi.fn((input: RequestInfo | URL, init?: RequestInit) => {
    const call: Call = {
      url: String(input),
      body: JSON.parse(String(init?.body)),
      signal: init!.signal!,
    };
    calls.push(call);
    const responder = responders.shift();
    if (!responder) {
      throw new Error("no response queued");
    }
    return new Promise<Response>((resolve, reject) => {
      if (call.signal.aborted) {
        reject(new DOMException("aborted", "AbortError"));
        return;
      }
      call.signal.addEventListener("abort", () => reject(new DOMException("aborted", "AbortError")));
      Promise.resolve(responder(call)).then(resolve, reject);
    });
  });
  return { fetchImpl, calls, respond: (fn: (call: Call) => Response | Promise<Response>) => responders.push(fn) };
}

const line = (n: number): SpokenLine => ({ text: `ประโยค ${n}`, sig: `sig-${n}` });

/** 0.1 s of 24 kHz 16-bit mono. */
const tenth = () => new Uint8Array(2400 * 2);

async function settle() {
  for (let i = 0; i < 20; i++) {
    await Promise.resolve();
    await new Promise((resolve) => setTimeout(resolve, 0));
  }
}

// ---- decoder ------------------------------------------------------------------------------------

describe("createPcmDecoder", () => {
  it("turns 16-bit little-endian samples into floats in [-1, 1)", () => {
    const decode = createPcmDecoder();
    const out = decode.push(new Uint8Array([0x00, 0x80, 0xff, 0x7f, 0x00, 0x00, 0x00, 0x40, 0x00, 0xc0]));
    expect(Array.from(out)).toEqual([-1, 32767 / 32768, 0, 0.5, -0.5]);
  });

  it("carries an odd trailing byte into the next chunk", () => {
    const decode = createPcmDecoder();
    expect(Array.from(decode.push(new Uint8Array([0x00])))).toEqual([]);
    expect(Array.from(decode.push(new Uint8Array([0x40, 0x00, 0x80, 0xff])))).toEqual([0.5, -1]);
    expect(Array.from(decode.push(new Uint8Array([0x7f])))).toEqual([32767 / 32768]);
  });
});

// ---- player -------------------------------------------------------------------------------------

describe("createPcmPlayer", () => {
  let ctx: FakeContext;
  let net: ReturnType<typeof fakeFetch>;

  beforeEach(() => {
    ctx = new FakeContext();
    net = fakeFetch();
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  function player(maxInFlight?: number) {
    return createPcmPlayer(ctx as unknown as AudioContext, { fetch: net.fetchImpl, maxInFlight });
  }

  it("posts each line with its signature and speed to /api/voice/speak", async () => {
    const audio = controlledResponse("paxa");
    net.respond(() => audio.response);
    player().enqueue(line(1), 0.85);
    await settle();
    expect(net.calls).toHaveLength(1);
    expect(net.calls[0].url).toBe("/api/voice/speak");
    expect(net.calls[0].body).toEqual({ text: "ประโยค 1", sig: "sig-1", speed: 0.85 });
  });

  it("schedules chunks back to back with no gap, starting just after now", async () => {
    const audio = controlledResponse("paxa");
    net.respond(() => audio.response);
    ctx.currentTime = 2;
    player().enqueue(line(1), 1);
    await settle();
    audio.push(tenth());
    await settle();
    ctx.currentTime = 2.03;
    audio.push(tenth());
    await settle();

    expect(ctx.sources).toHaveLength(2);
    expect(ctx.sources[0].startedAt).toBeCloseTo(2 + LEAD_IN_S, 9);
    expect(ctx.sources[1].startedAt).toBeCloseTo(2 + LEAD_IN_S + 0.1, 9);
    expect(ctx.sources[0].buffer?.sampleRate).toBe(24_000);
    expect(ctx.sources[0].buffer?.length).toBe(2400);
  });

  it("starts the next line exactly where the previous one ends", async () => {
    const first = controlledResponse("paxa");
    const second = controlledResponse("paxa");
    net.respond(() => first.response);
    net.respond(() => second.response);
    const p = player();
    p.enqueue(line(1), 1);
    p.enqueue(line(2), 1);
    await settle();
    first.push(tenth());
    first.push(tenth());
    first.end();
    await settle();
    second.push(tenth());
    second.end();
    await settle();

    expect(ctx.sources.map((s) => s.startedAt)).toEqual([
      expect.closeTo(LEAD_IN_S, 9),
      expect.closeTo(LEAD_IN_S + 0.1, 9),
      expect.closeTo(LEAD_IN_S + 0.2, 9),
    ]);
  });

  it("after an underrun, schedules the late chunk from now instead of in the past", async () => {
    const audio = controlledResponse("paxa");
    net.respond(() => audio.response);
    player().enqueue(line(1), 1);
    await settle();
    audio.push(tenth());
    await settle();
    ctx.currentTime = 5;
    audio.push(tenth());
    await settle();
    expect(ctx.sources[1].startedAt).toBeCloseTo(5 + LEAD_IN_S, 9);
  });

  it("keeps one request in flight by default: the next line is fetched when the previous body ends", async () => {
    const first = controlledResponse("paxa");
    const second = controlledResponse("paxa");
    net.respond(() => first.response);
    net.respond(() => second.response);
    const p = player();
    p.enqueue(line(1), 1);
    p.enqueue(line(2), 1);
    p.enqueue(line(3), 1);
    await settle();
    expect(net.calls).toHaveLength(1);
    first.push(tenth());
    await settle();
    expect(net.calls).toHaveLength(1);
    first.end();
    await settle();
    expect(net.calls).toHaveLength(2);
    expect(net.calls[1].body.text).toBe("ประโยค 2");
  });

  it("allows two requests in flight when asked, and still plays the lines in order", async () => {
    const first = controlledResponse("paxa");
    const second = controlledResponse("paxa");
    net.respond(() => first.response);
    net.respond(() => second.response);
    const p = player(2);
    p.enqueue(line(1), 1);
    p.enqueue(line(2), 1);
    p.enqueue(line(3), 1);
    await settle();
    expect(net.calls.map((c) => c.body.text)).toEqual(["ประโยค 1", "ประโยค 2"]);

    // Line 2 arrives first; it must wait for line 1.
    second.push(tenth());
    second.end();
    await settle();
    expect(ctx.sources).toHaveLength(0);

    first.push(tenth());
    first.end();
    await settle();
    expect(ctx.sources).toHaveLength(2);
    expect(ctx.sources[0].startedAt).toBeCloseTo(LEAD_IN_S, 9);
    expect(ctx.sources[1].startedAt).toBeCloseTo(LEAD_IN_S + 0.1, 9);
  });

  it("stop() aborts pending requests, silences scheduled audio, and nothing plays after", async () => {
    const first = controlledResponse("paxa");
    const second = controlledResponse("paxa");
    net.respond(() => first.response);
    net.respond(() => second.response);
    const p = player(2);
    const idle = vi.fn();
    p.onIdle(idle);
    p.enqueue(line(1), 1);
    p.enqueue(line(2), 1);
    await settle();
    first.push(tenth());
    await settle();
    expect(ctx.sources).toHaveLength(1);

    p.stop();
    expect(ctx.sources[0].stopped).toBe(true);
    expect(net.calls.every((c) => c.signal.aborted)).toBe(true);

    // Late bytes from the old answer are ignored.
    try {
      first.push(tenth());
      second.push(tenth());
    } catch {
      // the stream may already be cancelled
    }
    await settle();
    expect(ctx.sources).toHaveLength(1);
    expect(idle).not.toHaveBeenCalled();
  });

  it("plays a new answer after stop()", async () => {
    const old = controlledResponse("paxa");
    const fresh = controlledResponse("paxa");
    net.respond(() => old.response);
    net.respond(() => fresh.response);
    const p = player();
    p.enqueue(line(1), 1);
    await settle();
    p.stop();
    p.enqueue(line(9), 1);
    await settle();
    expect(net.calls.at(-1)?.body.text).toBe("ประโยค 9");
    fresh.push(tenth());
    await settle();
    expect(ctx.sources).toHaveLength(1);
  });

  it("switches every later line to the OpenAI voice once a line comes back as openai", async () => {
    const first = controlledResponse("openai");
    const second = controlledResponse("openai");
    const third = controlledResponse("openai");
    net.respond(() => first.response);
    net.respond(() => second.response);
    net.respond(() => third.response);
    const p = player();
    p.enqueue(line(1), 0.85);
    p.enqueue(line(2), 0.85);
    await settle();
    expect(net.calls[0].body.voice).toBeUndefined();
    first.push(tenth());
    first.end();
    await settle();
    expect(net.calls[1].body).toEqual({ text: "ประโยค 2", sig: "sig-2", speed: 0.85, voice: "openai" });

    // It persists for the rest of the answer, including lines enqueued later.
    second.end();
    p.enqueue(line(3), 0.85);
    await settle();
    expect(net.calls[2].body.voice).toBe("openai");
  });

  it("re-requests a later line already in flight for Paxa once the answer switches to OpenAI", async () => {
    const first = controlledResponse("openai");
    const secondPaxa = controlledResponse("paxa");
    const secondOpenai = controlledResponse("openai");
    let answerFirst!: (response: Response) => void;
    net.respond(() => new Promise<Response>((resolve) => (answerFirst = resolve)));
    net.respond(() => secondPaxa.response);
    net.respond(() => secondOpenai.response);
    const p = player(2);
    const started = vi.fn();
    p.onLineStart(started);
    p.enqueue(line(1), 1);
    p.enqueue(line(2), 1);
    await settle();
    expect(net.calls).toHaveLength(2);
    secondPaxa.push(tenth());
    await settle();
    expect(ctx.sources).toHaveLength(0);

    answerFirst(first.response);
    first.push(tenth());
    first.end();
    await settle();
    expect(net.calls[1].signal.aborted).toBe(true);
    expect(net.calls).toHaveLength(3);
    expect(net.calls[2].body).toMatchObject({ text: "ประโยค 2", voice: "openai" });

    secondOpenai.push(tenth());
    secondOpenai.end();
    await settle();
    // Line 1 and the re-requested line 2 only; the Paxa copy of line 2 never played.
    expect(ctx.sources).toHaveLength(2);
    expect(ctx.sources[1].startedAt).toBeCloseTo(LEAD_IN_S + 0.1, 9);
  });

  it("with two in flight, re-requests an earlier line not yet playing so the answer keeps one voice", async () => {
    let answerFirst!: (response: Response) => void;
    const firstPaxa = controlledResponse("paxa");
    const second = controlledResponse("openai");
    const firstOpenai = controlledResponse("openai");
    net.respond(() => new Promise<Response>((resolve) => (answerFirst = resolve)));
    net.respond(() => second.response);
    net.respond(() => firstOpenai.response);
    const p = player(2);
    const started = vi.fn();
    p.onLineStart(started);
    p.enqueue(line(1), 1);
    p.enqueue(line(2), 1);
    await settle();
    // Line 2 came back as OpenAI before line 1 answered: line 1 is asked again for OpenAI.
    expect(net.calls[0].signal.aborted).toBe(true);
    expect(net.calls[2].body).toMatchObject({ text: "ประโยค 1", voice: "openai" });

    // The original Paxa reply for line 1 arrives late and is ignored.
    answerFirst(firstPaxa.response);
    firstPaxa.push(tenth());
    await settle();
    expect(ctx.sources).toHaveLength(0);

    firstOpenai.push(tenth());
    firstOpenai.end();
    second.push(tenth());
    second.end();
    await settle();
    expect(ctx.sources).toHaveLength(2);
    expect(ctx.sources[0].startedAt).toBeCloseTo(LEAD_IN_S, 9);
    expect(ctx.sources[1].startedAt).toBeCloseTo(LEAD_IN_S + 0.1, 9);
  });

  it("never re-requests or plays a line that already failed when the voice switches", async () => {
    let answerFirst!: (response: Response) => void;
    const first = controlledResponse("openai");
    const third = controlledResponse("openai");
    net.respond(() => new Promise<Response>((resolve) => (answerFirst = resolve)));
    net.respond(() => new Response(JSON.stringify({ error: "unavailable" }), { status: 503 }));
    net.respond(() => third.response);
    net.respond(() => first.response);
    const p = player(2);
    const errors = vi.fn();
    p.onError(errors);
    p.enqueue(line(1), 1);
    p.enqueue(line(2), 1);
    p.enqueue(line(3), 1);
    await settle();
    expect(errors).toHaveBeenCalledWith(line(2), "unavailable");
    // Line 3 came back as OpenAI: line 1 is re-requested, line 2 is not.
    const texts = net.calls.map((c) => c.body.text);
    expect(texts.filter((t) => t === "ประโยค 2")).toHaveLength(1);
    expect(texts.filter((t) => t === "ประโยค 1")).toHaveLength(2);
    answerFirst(controlledResponse("paxa").response);
    first.push(tenth());
    first.end();
    third.push(tenth());
    third.end();
    await settle();
    expect(errors).toHaveBeenCalledTimes(1);
    expect(ctx.sources).toHaveLength(2);
  });

  it("resets to the preferred voice after stop(), for the next answer", async () => {
    const first = controlledResponse("openai");
    const next = controlledResponse("paxa");
    net.respond(() => first.response);
    net.respond(() => next.response);
    const p = player();
    p.enqueue(line(1), 1);
    await settle();
    first.push(tenth());
    first.end();
    await settle();
    p.stop();
    p.enqueue(line(2), 1);
    await settle();
    expect(net.calls[1].body.voice).toBeUndefined();
  });

  it("asks for OpenAI from the first line when told to", async () => {
    const audio = controlledResponse("openai");
    net.respond(() => audio.response);
    const p = createPcmPlayer(ctx as unknown as AudioContext, { fetch: net.fetchImpl, voice: "openai" });
    p.enqueue(line(1), 1);
    await settle();
    expect(net.calls[0].body.voice).toBe("openai");
  });

  it("calls onLineStart with the voice when the line's first audio is due", async () => {
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    const first = controlledResponse("paxa");
    net.respond(() => first.response);
    const p = player();
    const started = vi.fn();
    p.onLineStart(started);
    p.enqueue(line(1), 1);
    for (let i = 0; i < 10; i++) await Promise.resolve();
    first.push(tenth());
    for (let i = 0; i < 10; i++) await Promise.resolve();
    expect(started).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(LEAD_IN_S * 1000 + 1);
    expect(started).toHaveBeenCalledWith(line(1), { voice: "paxa" });
  });

  it("calls onIdle once the last scheduled chunk has ended and nothing is pending", async () => {
    const first = controlledResponse("paxa");
    net.respond(() => first.response);
    const p = player();
    const idle = vi.fn();
    p.onIdle(idle);
    p.enqueue(line(1), 1);
    await settle();
    first.push(tenth());
    first.push(tenth());
    await settle();
    ctx.sources[0].end();
    ctx.sources[1].end();
    expect(idle).not.toHaveBeenCalled(); // body still open
    first.end();
    await settle();
    expect(idle).toHaveBeenCalledTimes(1);
  });

  it("skips a line the server refuses, reports it, and plays the next", async () => {
    const refused = controlledResponse("paxa", 503);
    const second = controlledResponse("paxa");
    net.respond(() => refused.response);
    net.respond(() => second.response);
    const p = player();
    const errors = vi.fn();
    p.onError(errors);
    p.enqueue(line(1), 1);
    p.enqueue(line(2), 1);
    await settle();
    expect(errors).toHaveBeenCalledWith(line(1), "unavailable");
    second.push(tenth());
    await settle();
    expect(ctx.sources).toHaveLength(1);
  });

  it("names a 429 as rate_limited and a network failure as network", async () => {
    net.respond(() => new Response(JSON.stringify({ error: "rate_limited" }), { status: 429 }));
    net.respond(() => Promise.reject(new TypeError("Failed to fetch")));
    const p = player();
    const errors = vi.fn();
    p.onError(errors);
    p.enqueue(line(1), 1);
    p.enqueue(line(2), 1);
    await settle();
    expect(errors.mock.calls).toEqual([
      [line(1), "rate_limited"],
      [line(2), "network"],
    ]);
  });
});
