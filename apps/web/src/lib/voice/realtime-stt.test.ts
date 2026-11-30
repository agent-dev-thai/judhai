import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import {
  IDLE_CLEAR_MS,
  CONNECT_TIMEOUT_MS,
  DISCONNECT_GRACE_MS,
  IDLE_CLOSE_MS,
  MAX_LISTEN_MS,
  NO_SPEECH_MS,
  REALTIME_CALLS_URL,
  createListener,
  startListening,
  type ListeningDeps,
  type ListeningSession,
} from "@/lib/voice/realtime-stt";

// ---- fakes --------------------------------------------------------------------------------------

class FakeTrack {
  kind = "audio";
  enabled = true;
  stopped = false;
  stop() {
    this.stopped = true;
  }
}

class FakeStream {
  readonly track = new FakeTrack();
  getTracks() {
    return [this.track];
  }
  getAudioTracks() {
    return [this.track];
  }
}

class FakeChannel {
  readyState: "connecting" | "open" | "closed" = "connecting";
  sent: unknown[] = [];
  onopen: (() => void) | null = null;
  onmessage: ((event: { data: string }) => void) | null = null;
  onclose: (() => void) | null = null;
  constructor(readonly label: string) {}
  /** The server acknowledges a buffer clear, as the real one does. */
  ackClear = true;
  send(data: string) {
    const event = JSON.parse(data) as { type: string };
    this.sent.push(event);
    if (event.type === "input_audio_buffer.clear" && this.ackClear) {
      queueMicrotask(() => this.emit({ type: "input_audio_buffer.cleared" }));
    }
  }
  close() {
    this.readyState = "closed";
  }
  open() {
    this.readyState = "open";
    this.onopen?.();
    this.emit({ type: "session.created" });
  }
  emit(event: object) {
    this.onmessage?.({ data: JSON.stringify(event) });
  }
  drop() {
    this.readyState = "closed";
    this.onclose?.();
  }
}

class FakePeer {
  static last: FakePeer | undefined;
  tracks: unknown[] = [];
  channel: FakeChannel | undefined;
  local: unknown;
  remote: { type: string; sdp: string } | undefined;
  closed = false;
  connectionState = "new";
  onconnectionstatechange: (() => void) | null = null;
  constructor() {
    FakePeer.last = this;
  }
  addTrack(track: unknown) {
    this.tracks.push(track);
  }
  createDataChannel(label: string) {
    this.channel = new FakeChannel(label);
    return this.channel;
  }
  async createOffer() {
    return { type: "offer", sdp: "v=0 offer" };
  }
  async setLocalDescription(description: unknown) {
    this.local = description;
  }
  async setRemoteDescription(description: { type: string; sdp: string }) {
    this.remote = description;
  }
  close() {
    this.closed = true;
  }
  fail() {
    this.setState("failed");
  }
  setState(state: string) {
    this.connectionState = state;
    this.onconnectionstatechange?.();
  }
}

class FakeAnalyser {
  fftSize = 2048;
  value = 0;
  connected = true;
  getFloatTimeDomainData(target: Float32Array) {
    target.fill(this.value);
  }
  disconnect() {
    this.connected = false;
  }
}

class FakeAudioContext {
  analyser = new FakeAnalyser();
  source = { connect: vi.fn(), disconnect: vi.fn() };
  createMediaStreamSource() {
    return this.source;
  }
  createAnalyser() {
    return this.analyser;
  }
}

type FetchCall = { url: string; init: RequestInit };

function setup(overrides: { session?: () => Response | Promise<Response>; calls?: () => Response | Promise<Response> } = {}) {
  const stream = new FakeStream();
  const fetchCalls: FetchCall[] = [];
  const fetchImpl = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = String(input);
    fetchCalls.push({ url, init: init ?? {} });
    if (url === "/api/voice/session") {
      return overrides.session
        ? overrides.session()
        : Response.json({ secret: "ek_test", expires_at: 1, model: "gpt-transcribe" });
    }
    if (url === REALTIME_CALLS_URL) {
      return overrides.calls ? overrides.calls() : new Response("v=0 answer", { status: 201 });
    }
    throw new Error(`unexpected fetch ${url}`);
  });
  const audioContext = new FakeAudioContext();
  const deps: ListeningDeps = {
    getUserMedia: vi.fn(async () => stream as unknown as MediaStream),
    RTCPeerConnection: FakePeer as unknown as typeof RTCPeerConnection,
    fetch: fetchImpl as unknown as typeof fetch,
    audioContext: audioContext as unknown as AudioContext,
  };
  return { stream, fetchCalls, fetchImpl, deps, audioContext };
}

async function settle() {
  for (let i = 0; i < 20; i++) {
    await Promise.resolve();
  }
}

/** Starts a session and opens its data channel. */
async function live(env = setup(), locale: "th" | "en" = "th") {
  const session = startListening({ locale, deps: env.deps });
  const handlers = {
    ready: vi.fn(),
    partial: vi.fn(),
    final: vi.fn(),
    error: vi.fn(),
    end: vi.fn(),
    speechStart: vi.fn(),
    speechEnd: vi.fn(),
  };
  session.onReady(handlers.ready);
  session.onPartial(handlers.partial);
  session.onFinal(handlers.final);
  session.onError(handlers.error);
  session.onEnd(handlers.end);
  session.onSpeechStart(handlers.speechStart);
  session.onSpeechEnd(handlers.speechEnd);
  await settle();
  const peer = FakePeer.last as FakePeer;
  peer?.channel?.open();
  await settle();
  return { session, handlers, peer, channel: peer?.channel as FakeChannel, ...env };
}

// ---- tests --------------------------------------------------------------------------------------

describe("startListening", () => {
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout", "setInterval", "clearInterval"] });
    FakePeer.last = undefined;
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it("asks for the mic, then a session secret, then connects to OpenAI over WebRTC with it", async () => {
    const { deps, fetchCalls, peer, channel, stream, handlers } = await live(setup(), "en");

    expect(deps.getUserMedia).toHaveBeenCalledWith({
      audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true },
    });
    expect(fetchCalls[0].url).toBe("/api/voice/session");
    expect(fetchCalls[0].init.method).toBe("POST");
    expect(JSON.parse(String(fetchCalls[0].init.body))).toEqual({ locale: "en" });

    expect(fetchCalls[1].url).toBe("https://api.openai.com/v1/realtime/calls");
    expect(fetchCalls[1].init.method).toBe("POST");
    expect(fetchCalls[1].init.headers).toEqual({ Authorization: "Bearer ek_test", "Content-Type": "application/sdp" });
    expect(fetchCalls[1].init.body).toBe("v=0 offer");

    expect(peer.tracks).toEqual([stream.track]);
    expect(channel.label).toBe("oai-events");
    expect(peer.remote).toEqual({ type: "answer", sdp: "v=0 answer" });
    // Ready once the session is live and the mic is on.
    expect(channel.sent).toEqual([]);
    expect(stream.track.enabled).toBe(true);
    expect(handlers.ready).toHaveBeenCalledTimes(1);
    expect(handlers.ready.mock.calls[0][0]).toMatchObject({ warm: false });
  });

  it("maps speech, delta and completed events, then ends the session with the final text", async () => {
    const { channel, handlers, stream, peer } = await live();

    channel.emit({ type: "input_audio_buffer.speech_started", item_id: "a", audio_start_ms: 100 });
    expect(handlers.speechStart).toHaveBeenCalledTimes(1);

    channel.emit({ type: "input_audio_buffer.speech_stopped", item_id: "a", audio_end_ms: 2000 });
    expect(handlers.speechEnd).toHaveBeenCalledTimes(1);
    // The mic stays on: the speaker may go on after a pause.
    expect(stream.track.enabled).toBe(true);

    channel.emit({ type: "input_audio_buffer.committed", item_id: "a" });
    channel.emit({ type: "conversation.item.input_audio_transcription.delta", item_id: "a", content_index: 0, delta: "ทำบัตร" });
    channel.emit({ type: "conversation.item.input_audio_transcription.delta", item_id: "a", content_index: 0, delta: "ประชาชน" });
    expect(handlers.partial.mock.calls).toEqual([["ทำบัตร"], ["ทำบัตรประชาชน"]]);

    channel.emit({
      type: "conversation.item.input_audio_transcription.completed",
      item_id: "a",
      content_index: 0,
      transcript: "  ทำบัตรประชาชน  ",
    });
    expect(handlers.final).toHaveBeenCalledWith("ทำบัตรประชาชน");
    expect(handlers.end).toHaveBeenCalledTimes(1);
    expect(handlers.error).not.toHaveBeenCalled();
    expect(stream.track.stopped).toBe(true);
    expect(peer.closed).toBe(true);
  });

  it("treats an empty transcript as no speech", async () => {
    const { channel, handlers } = await live();
    channel.emit({ type: "input_audio_buffer.speech_started", item_id: "a" });
    channel.emit({ type: "input_audio_buffer.speech_stopped", item_id: "a" });
    channel.emit({ type: "conversation.item.input_audio_transcription.completed", item_id: "a", transcript: " " });
    expect(handlers.final).not.toHaveBeenCalled();
    expect(handlers.error).toHaveBeenCalledWith("no_speech");
  });

  it("reports no_speech after 8 s without speech and closes", async () => {
    const { handlers, stream, peer } = await live();
    await vi.advanceTimersByTimeAsync(NO_SPEECH_MS - 1);
    expect(handlers.error).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(1);
    expect(NO_SPEECH_MS).toBe(8000);
    expect(handlers.error).toHaveBeenCalledWith("no_speech");
    expect(handlers.end).toHaveBeenCalledTimes(1);
    expect(stream.track.stopped).toBe(true);
    expect(peer.closed).toBe(true);
  });

  it("does not report no_speech once speech has started", async () => {
    const { channel, handlers } = await live();
    channel.emit({ type: "input_audio_buffer.speech_started", item_id: "a" });
    await vi.advanceTimersByTimeAsync(NO_SPEECH_MS + 1000);
    expect(handlers.error).not.toHaveBeenCalled();
  });

  it("commits the audio at 60 s and still delivers the final text", async () => {
    const { channel, handlers, stream } = await live();
    channel.emit({ type: "input_audio_buffer.speech_started", item_id: "a" });
    await vi.advanceTimersByTimeAsync(MAX_LISTEN_MS);
    expect(MAX_LISTEN_MS).toBe(60_000);
    expect(channel.sent).toContainEqual({ type: "input_audio_buffer.commit" });
    expect(stream.track.enabled).toBe(false);
    channel.emit({ type: "conversation.item.input_audio_transcription.completed", item_id: "a", transcript: "ยาวมาก" });
    expect(handlers.final).toHaveBeenCalledWith("ยาวมาก");
  });

  it("stop() during speech commits and waits for the final text", async () => {
    const { session, channel, handlers } = await live();
    channel.emit({ type: "input_audio_buffer.speech_started", item_id: "a" });
    session.stop();
    expect(channel.sent).toContainEqual({ type: "input_audio_buffer.commit" });
    expect(handlers.end).not.toHaveBeenCalled();
    channel.emit({ type: "conversation.item.input_audio_transcription.completed", item_id: "a", transcript: "สวัสดี" });
    expect(handlers.final).toHaveBeenCalledWith("สวัสดี");
    expect(handlers.end).toHaveBeenCalledTimes(1);
  });

  it("stop() before any speech just ends, without an error", async () => {
    const { session, handlers, channel, peer } = await live();
    session.stop();
    expect(channel.sent).not.toContainEqual({ type: "input_audio_buffer.commit" });
    expect(handlers.end).toHaveBeenCalledTimes(1);
    expect(handlers.error).not.toHaveBeenCalled();
    expect(peer.closed).toBe(true);
  });

  it("cancel() closes everything and nothing is reported afterwards", async () => {
    const { session, channel, handlers, stream, peer } = await live();
    channel.emit({ type: "input_audio_buffer.speech_started", item_id: "a" });
    session.cancel();
    expect(stream.track.stopped).toBe(true);
    expect(peer.closed).toBe(true);
    channel.emit({ type: "conversation.item.input_audio_transcription.completed", item_id: "a", transcript: "สาย" });
    await vi.advanceTimersByTimeAsync(MAX_LISTEN_MS);
    expect(handlers.final).not.toHaveBeenCalled();
    expect(handlers.error).not.toHaveBeenCalled();
  });

  it("cancel() while the mic prompt is still open releases the mic when it arrives", async () => {
    const env = setup();
    let grant!: (stream: MediaStream) => void;
    env.deps.getUserMedia = vi.fn(() => new Promise<MediaStream>((resolve) => (grant = resolve)));
    const session = startListening({ deps: env.deps });
    session.cancel();
    grant(env.stream as unknown as MediaStream);
    await settle();
    expect(env.stream.track.stopped).toBe(true);
    expect(env.fetchImpl).not.toHaveBeenCalled();
  });

  it("reports permission when the mic is refused, without asking for a session", async () => {
    const env = setup();
    env.deps.getUserMedia = vi.fn(async () => {
      throw new DOMException("denied", "NotAllowedError");
    });
    const { handlers } = await live(env);
    expect(handlers.error).toHaveBeenCalledWith("permission");
    expect(env.fetchImpl).not.toHaveBeenCalled();
  });

  it("reports unavailable when there is no microphone", async () => {
    const env = setup();
    env.deps.getUserMedia = vi.fn(async () => {
      throw new DOMException("none", "NotFoundError");
    });
    const { handlers } = await live(env);
    expect(handlers.error).toHaveBeenCalledWith("unavailable");
  });

  it.each([
    [429, "rate_limited"],
    [503, "unavailable"],
    [404, "unavailable"],
  ] as const)("maps a session %i to %s and releases the mic", async (status, kind) => {
    const env = setup({ session: () => Response.json({ error: "x" }, { status }) });
    const { handlers } = await live(env);
    expect(handlers.error).toHaveBeenCalledWith(kind);
    expect(env.stream.track.stopped).toBe(true);
  });

  it("reports network when the session request cannot be sent", async () => {
    const env = setup({ session: () => Promise.reject(new TypeError("Failed to fetch")) });
    const { handlers } = await live(env);
    expect(handlers.error).toHaveBeenCalledWith("network");
  });

  it("reports unavailable when OpenAI refuses the SDP offer", async () => {
    const env = setup({ calls: () => new Response("bad", { status: 401 }) });
    const { handlers } = await live(env);
    expect(handlers.error).toHaveBeenCalledWith("unavailable");
    expect(FakePeer.last?.closed).toBe(true);
  });

  it("reports network when the connection fails or does not open in time", async () => {
    const first = await live();
    first.peer.fail();
    expect(first.handlers.error).toHaveBeenCalledWith("network");

    const env = setup();
    const session = startListening({ deps: env.deps });
    const error = vi.fn();
    session.onError(error);
    await settle();
    await vi.advanceTimersByTimeAsync(CONNECT_TIMEOUT_MS);
    expect(error).toHaveBeenCalledWith("network");
  });

  it("reports network when the data channel closes before the final text", async () => {
    const { channel, handlers } = await live();
    channel.emit({ type: "input_audio_buffer.speech_started", item_id: "a" });
    channel.drop();
    expect(handlers.error).toHaveBeenCalledWith("network");
  });

  it.each([
    { type: "conversation.item.input_audio_transcription.failed", item_id: "a", error: { message: "x" } },
    { type: "error", error: { type: "invalid_request_error", message: "x" } },
  ])("reports unavailable on $type", async (event) => {
    const { channel, handlers } = await live();
    channel.emit({ type: "input_audio_buffer.speech_started", item_id: "a" });
    channel.emit(event);
    expect(handlers.error).toHaveBeenCalledWith("unavailable");
    expect(handlers.end).toHaveBeenCalledTimes(1);
  });

  it("reports only the first error", async () => {
    const { channel, handlers } = await live();
    channel.emit({ type: "error", error: {} });
    channel.drop();
    await vi.advanceTimersByTimeAsync(NO_SPEECH_MS);
    expect(handlers.error).toHaveBeenCalledTimes(1);
  });

  it("level() is 0 before ready and follows the mic's RMS after", async () => {
    const env = setup();
    env.audioContext.analyser.value = 0.25;
    const session = startListening({ deps: env.deps });
    expect(session.level()).toBe(0);
    await settle();
    expect(session.level()).toBe(0);
    FakePeer.last!.channel!.open();
    await settle();
    expect(session.level()).toBeCloseTo(0.25 * 4, 5); // boosted so normal speech fills the meter
    env.audioContext.analyser.value = 0.9;
    expect(session.level()).toBe(1);
    session.cancel();
    expect(env.audioContext.analyser.connected).toBe(false);
    expect(session.level()).toBe(0);
  });

  it("keeps the mic off until the session is live", async () => {
    const env = setup();
    const session = startListening({ deps: env.deps });
    const ready = vi.fn();
    session.onReady(ready);
    await settle();
    expect(env.stream.track.enabled).toBe(false);
    expect(ready).not.toHaveBeenCalled();
    FakePeer.last!.channel!.open();
    await settle();
    expect(ready).toHaveBeenCalledTimes(1);
    expect(env.stream.track.enabled).toBe(true);
  });

  it("joins every segment of a turn, in spoken order, even when they finish out of order", async () => {
    const { channel, handlers } = await live();
    channel.emit({ type: "input_audio_buffer.speech_started", item_id: "a" });
    channel.emit({ type: "input_audio_buffer.speech_stopped", item_id: "a" });
    channel.emit({ type: "input_audio_buffer.committed", item_id: "a" });
    // The speaker goes on after a long pause, before the first segment's text arrives.
    channel.emit({ type: "input_audio_buffer.speech_started", item_id: "b" });
    channel.emit({ type: "conversation.item.input_audio_transcription.completed", item_id: "a", transcript: "ผมอยากต่อบัตรประชาชน" });
    expect(handlers.final).not.toHaveBeenCalled();
    channel.emit({ type: "input_audio_buffer.speech_stopped", item_id: "b" });
    channel.emit({ type: "input_audio_buffer.speech_started", item_id: "c" });
    channel.emit({ type: "input_audio_buffer.speech_stopped", item_id: "c" });
    channel.emit({ type: "conversation.item.input_audio_transcription.completed", item_id: "c", transcript: "ครับ" });
    expect(handlers.final).not.toHaveBeenCalled();
    channel.emit({ type: "conversation.item.input_audio_transcription.completed", item_id: "b", transcript: "ต้องไปเขตบางนาไหม" });
    expect(handlers.final).toHaveBeenCalledWith("ผมอยากต่อบัตรประชาชน ต้องไปเขตบางนาไหม ครับ");
    expect(handlers.end).toHaveBeenCalledTimes(1);
  });

  it("shows partial text across segments", async () => {
    const { channel, handlers } = await live();
    channel.emit({ type: "input_audio_buffer.speech_started", item_id: "a" });
    channel.emit({ type: "input_audio_buffer.speech_stopped", item_id: "a" });
    channel.emit({ type: "input_audio_buffer.speech_started", item_id: "b" });
    channel.emit({ type: "conversation.item.input_audio_transcription.completed", item_id: "a", transcript: "หนึ่ง" });
    channel.emit({ type: "conversation.item.input_audio_transcription.delta", item_id: "b", delta: "สอง" });
    expect(handlers.partial).toHaveBeenLastCalledWith("หนึ่ง สอง");
  });
});

describe("createListener (warm connection)", () => {
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout", "setInterval", "clearInterval"] });
    FakePeer.last = undefined;
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  async function warmListener(env = setup()) {
    const listener = createListener({ deps: env.deps, closeOnPageHide: false });
    const warming = listener.prewarm();
    await settle();
    const peer = FakePeer.last!;
    peer.channel!.open();
    await warming;
    return { listener, peer, channel: peer.channel!, ...env };
  }

  function turn(session: ListeningSession) {
    const handlers = { ready: vi.fn(), final: vi.fn(), end: vi.fn(), error: vi.fn() };
    session.onReady(handlers.ready);
    session.onFinal(handlers.final);
    session.onEnd(handlers.end);
    session.onError(handlers.error);
    return handlers;
  }

  it("prewarm opens the connection with the mic off", async () => {
    const { listener, stream, channel } = await warmListener();
    expect(listener.warm()).toBe(true);
    expect(stream.track.enabled).toBe(false);
    expect(channel.sent).toEqual([]);
  });

  it("a turn on a warm connection is ready after one clear, without a new secret", async () => {
    const { listener, channel, stream, fetchImpl } = await warmListener();
    const handlers = turn(listener.listen());
    await settle();
    expect(handlers.ready).toHaveBeenCalledTimes(1);
    expect(handlers.ready.mock.calls[0][0]).toMatchObject({ warm: true });
    expect(channel.sent).toEqual([]);
    expect(stream.track.enabled).toBe(true);
    expect(fetchImpl).toHaveBeenCalledTimes(2); // session + SDP, from prewarm only
  });

  it("a spoken cue plays before the mic opens: the mic stays off, ready and the no-speech timer wait for it", async () => {
    const { listener, channel, stream } = await warmListener();
    let cueDone!: () => void;
    const beforeOpen = vi.fn(() => new Promise<void>((resolve) => (cueDone = resolve)));
    const handlers = turn(listener.listen({ beforeOpen }));
    await settle();
    expect(beforeOpen).toHaveBeenCalledWith(expect.objectContaining({ warm: true }));
    expect(stream.track.enabled).toBe(false);
    expect(handlers.ready).not.toHaveBeenCalled();
    // Speech events while the cue plays are not this turn's (the mic is off; a stray event is ignored).
    channel.emit({ type: "input_audio_buffer.speech_started", item_id: "cue" });
    channel.emit({ type: "input_audio_buffer.speech_stopped", item_id: "cue" });
    channel.emit({ type: "conversation.item.input_audio_transcription.completed", item_id: "cue", transcript: "พูดได้เลยค่ะ" });
    expect(handlers.final).not.toHaveBeenCalled();
    // The cue lasts longer than the no-speech limit would allow if it counted.
    await vi.advanceTimersByTimeAsync(NO_SPEECH_MS + 1000);
    expect(handlers.error).not.toHaveBeenCalled();
    cueDone();
    await settle();
    expect(stream.track.enabled).toBe(true);
    expect(handlers.ready).toHaveBeenCalledTimes(1);
    await vi.advanceTimersByTimeAsync(NO_SPEECH_MS - 100);
    expect(handlers.error).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(200);
    expect(handlers.error).toHaveBeenCalledWith("no_speech");
  });

  it("cancel() or stop() during the cue leaves the mic off and never says ready", async () => {
    const { listener, stream } = await warmListener();
    let cueDone!: () => void;
    const session = listener.listen({ beforeOpen: () => new Promise<void>((resolve) => (cueDone = resolve)) });
    const handlers = turn(session);
    await settle();
    session.cancel();
    cueDone();
    await settle();
    expect(stream.track.enabled).toBe(false);
    expect(handlers.ready).not.toHaveBeenCalled();

    let secondDone!: () => void;
    const second = listener.listen({ beforeOpen: () => new Promise<void>((resolve) => (secondDone = resolve)) });
    const secondHandlers = turn(second);
    await settle();
    second.stop();
    secondDone();
    await settle();
    expect(stream.track.enabled).toBe(false);
    expect(secondHandlers.ready).not.toHaveBeenCalled();
    expect(secondHandlers.end).toHaveBeenCalledTimes(1);
  });

  it("a cue that fails opens the mic straight away", async () => {
    const { listener, stream } = await warmListener();
    const handlers = turn(listener.listen({ beforeOpen: () => Promise.reject(new Error("no clip")) }));
    await settle();
    expect(stream.track.enabled).toBe(true);
    expect(handlers.ready).toHaveBeenCalledTimes(1);
  });

  it("keeps the connection between turns, turns the mic off, and ignores text from an earlier turn", async () => {
    const { listener, channel, stream, peer, fetchImpl } = await warmListener();
    const first = turn(listener.listen());
    await settle();
    channel.emit({ type: "input_audio_buffer.speech_started", item_id: "a" });
    channel.emit({ type: "input_audio_buffer.speech_stopped", item_id: "a" });
    channel.emit({ type: "conversation.item.input_audio_transcription.completed", item_id: "a", transcript: "หนึ่ง" });
    expect(first.final).toHaveBeenCalledWith("หนึ่ง");
    expect(stream.track.enabled).toBe(false);
    // The buffer is cleared as the turn ends, so the next turn starts clean.
    expect(channel.sent).toEqual([{ type: "input_audio_buffer.clear" }]);
    expect(stream.track.stopped).toBe(false);
    expect(peer.closed).toBe(false);

    const second = turn(listener.listen());
    await settle();
    expect(second.ready).toHaveBeenCalled();
    // A late duplicate from the first turn is not this turn's text.
    channel.emit({ type: "conversation.item.input_audio_transcription.completed", item_id: "a", transcript: "หนึ่ง" });
    expect(second.final).not.toHaveBeenCalled();
    channel.emit({ type: "input_audio_buffer.speech_started", item_id: "b" });
    channel.emit({ type: "input_audio_buffer.speech_stopped", item_id: "b" });
    channel.emit({ type: "conversation.item.input_audio_transcription.completed", item_id: "b", transcript: "สอง" });
    expect(second.final).toHaveBeenCalledWith("สอง");
    expect(fetchImpl).toHaveBeenCalledTimes(2);
  });

  it("cancelling a turn keeps the connection warm", async () => {
    const { listener, stream, peer } = await warmListener();
    const session = listener.listen();
    await settle();
    session.cancel();
    expect(stream.track.enabled).toBe(false);
    expect(peer.closed).toBe(false);
    expect(listener.warm()).toBe(true);
  });

  it("reconnects on the next turn after the connection drops", async () => {
    const { listener, channel, fetchImpl } = await warmListener();
    const handlers = turn(listener.listen());
    await settle();
    channel.drop();
    expect(handlers.error).toHaveBeenCalledWith("network");
    expect(listener.warm()).toBe(false);

    const next = turn(listener.listen());
    await settle();
    FakePeer.last!.channel!.open();
    await settle();
    expect(next.ready.mock.calls[0][0]).toMatchObject({ warm: false });
    expect(fetchImpl).toHaveBeenCalledTimes(4);
  });

  it("clears the silent buffer while idle", async () => {
    const { channel } = await warmListener();
    await vi.advanceTimersByTimeAsync(IDLE_CLEAR_MS * 2);
    expect(channel.sent).toEqual([{ type: "input_audio_buffer.clear" }, { type: "input_audio_buffer.clear" }]);
  });

  it("closes an idle connection and releases the mic", async () => {
    const { listener, stream, peer } = await warmListener();
    await vi.advanceTimersByTimeAsync(IDLE_CLOSE_MS);
    expect(listener.warm()).toBe(false);
    expect(stream.track.stopped).toBe(true);
    expect(peer.closed).toBe(true);
  });

  it("close() ends the open turn with onEnd and releases everything", async () => {
    const { listener, stream, peer } = await warmListener();
    const handlers = turn(listener.listen());
    await settle();
    listener.close();
    expect(stream.track.stopped).toBe(true);
    expect(peer.closed).toBe(true);
    expect(handlers.end).toHaveBeenCalledTimes(1);
    expect(handlers.error).not.toHaveBeenCalled();
  });

  it("closes when the page is hidden, ends the open turn, and stops watching the page", async () => {
    const env = setup();
    const listener = createListener({ deps: env.deps });
    const warming = listener.prewarm();
    await settle();
    FakePeer.last!.channel!.open();
    await warming;
    const handlers = turn(listener.listen());
    await settle();
    const removed = vi.spyOn(window, "removeEventListener");
    window.dispatchEvent(new Event("pagehide"));
    expect(listener.warm()).toBe(false);
    expect(env.stream.track.stopped).toBe(true);
    expect(handlers.end).toHaveBeenCalledTimes(1);
    expect(removed).toHaveBeenCalledWith("pagehide", expect.any(Function));
  });

  it("arms the idle close when a connection lands after its turn was cancelled", async () => {
    const env = setup();
    const listener = createListener({ deps: env.deps, closeOnPageHide: false });
    const first = listener.listen();
    await settle();
    first.cancel(); // tapped, then cancelled while still connecting
    FakePeer.last!.channel!.open();
    await settle();
    expect(listener.warm()).toBe(true);
    expect(env.stream.track.enabled).toBe(false);
    await vi.advanceTimersByTimeAsync(IDLE_CLOSE_MS);
    expect(listener.warm()).toBe(false);
    expect(env.stream.track.stopped).toBe(true);
  });

  it("arms the idle close when a superseding turn is cancelled while connecting", async () => {
    const env = setup();
    const listener = createListener({ deps: env.deps, closeOnPageHide: false });
    listener.listen();
    await settle();
    const second = listener.listen();
    second.cancel();
    FakePeer.last!.channel!.open();
    await settle();
    await vi.advanceTimersByTimeAsync(IDLE_CLOSE_MS);
    expect(env.stream.track.stopped).toBe(true);
  });

  it("keeps the 60 s cap across segments", async () => {
    const { listener, channel } = await warmListener();
    const handlers = turn(listener.listen());
    await settle();
    channel.emit({ type: "input_audio_buffer.speech_started", item_id: "a" });
    await vi.advanceTimersByTimeAsync(5_000);
    channel.emit({ type: "input_audio_buffer.speech_stopped", item_id: "a" });
    channel.emit({ type: "input_audio_buffer.speech_started", item_id: "b" });
    await vi.advanceTimersByTimeAsync(MAX_LISTEN_MS - 5_000);
    expect(channel.sent).toContainEqual({ type: "input_audio_buffer.commit" });
    channel.emit({ type: "conversation.item.input_audio_transcription.completed", item_id: "a", transcript: "หนึ่ง" });
    channel.emit({ type: "conversation.item.input_audio_transcription.completed", item_id: "b", transcript: "สอง" });
    expect(handlers.final).toHaveBeenCalledWith("หนึ่ง สอง");
  });

  it("does not adopt late events of a cancelled turn's segment", async () => {
    const { listener, channel } = await warmListener();
    const first = listener.listen();
    await settle();
    channel.emit({ type: "input_audio_buffer.speech_started", item_id: "a" });
    first.cancel(); // barge-in style: the user taps again mid-speech
    const second = turn(listener.listen());
    await settle();
    channel.emit({ type: "input_audio_buffer.speech_started", item_id: "b" });
    channel.emit({ type: "input_audio_buffer.speech_stopped", item_id: "a" });
    channel.emit({ type: "input_audio_buffer.committed", item_id: "a" });
    channel.emit({ type: "conversation.item.input_audio_transcription.completed", item_id: "a", transcript: "เก่า" });
    channel.emit({ type: "input_audio_buffer.speech_stopped", item_id: "b" });
    channel.emit({ type: "conversation.item.input_audio_transcription.completed", item_id: "b", transcript: "ใหม่" });
    expect(second.final).toHaveBeenCalledWith("ใหม่");
  });

  it("reconnects instead of reusing a disconnected connection", async () => {
    const { listener, peer, fetchImpl } = await warmListener();
    peer.connectionState = "disconnected"; // e.g. after the laptop slept; no event yet
    expect(listener.warm()).toBe(false);
    const handlers = turn(listener.listen());
    await settle();
    expect(handlers.ready).not.toHaveBeenCalled();
    expect(peer.closed).toBe(true);
    FakePeer.last!.channel!.open();
    await settle();
    expect(handlers.ready.mock.calls[0][0]).toMatchObject({ warm: false });
    expect(fetchImpl).toHaveBeenCalledTimes(4);
  });

  it("ends a turn with network when the connection stays disconnected", async () => {
    const { listener, peer } = await warmListener();
    const handlers = turn(listener.listen());
    await settle();
    peer.setState("disconnected");
    await vi.advanceTimersByTimeAsync(DISCONNECT_GRACE_MS - 1);
    expect(handlers.error).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(1);
    expect(handlers.error).toHaveBeenCalledWith("network");
  });

  it("survives a short disconnect that recovers", async () => {
    const { listener, peer } = await warmListener();
    const handlers = turn(listener.listen());
    await settle();
    peer.setState("disconnected");
    peer.setState("connected");
    await vi.advanceTimersByTimeAsync(DISCONNECT_GRACE_MS * 2);
    expect(handlers.error).not.toHaveBeenCalled();
  });

  it("prewarm rejects with the error kind", async () => {
    const env = setup();
    env.deps.getUserMedia = vi.fn(async () => {
      throw new DOMException("denied", "NotAllowedError");
    });
    const listener = createListener({ deps: env.deps, closeOnPageHide: false });
    await expect(listener.prewarm()).rejects.toBe("permission");
  });
});
