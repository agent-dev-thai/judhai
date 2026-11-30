/**
 * Live listening: the mic streams to OpenAI realtime transcription over WebRTC with a short-lived
 * secret from /api/voice/session (docs/superpowers/specs/2026-11-26-voice-mode-and-visual-pass-design.md
 * § Architecture). The session itself (model, Thai, server VAD) is fixed when the server mints the
 * secret; the browser only connects and reads events from the `oai-events` data channel.
 *
 * Setting up a connection takes seconds (mic, secret, SDP, ICE, data channel; measured 3.5 s cold in
 * headless Chrome), and anything said before it is open is lost. So a `Listener` keeps one
 * connection warm across turns: the mic track stays disabled between turns, the input buffer is
 * cleared when a turn ends and every 15 s while idle (so silence never piles up into a turn), and a
 * new turn just enables the track: it is ready at once.
 *
 * Server-VAD transcription models send text only after the speaker stops (measured 2026-11-26), so
 * `onPartial` may fire only just before `onFinal`. Drive the "listening" UI from `level()`.
 *
 * A turn can hold several VAD segments when the speaker pauses longer than the VAD silence; its text
 * is every segment, in order, once none is still being spoken or transcribed. A turn ends then, on
 * `stop()`, at 60 s, or with `no_speech` when nobody speaks for 8 s after ready.
 */
import { API_URL } from "@/lib/api";
import { sharedAudioContext } from "@/lib/voice/pcm-player";

export const REALTIME_CALLS_URL = "https://api.openai.com/v1/realtime/calls";
export const NO_SPEECH_MS = 8_000;
export const MAX_LISTEN_MS = 60_000;
/** From mic granted to the session being live. */
export const CONNECT_TIMEOUT_MS = 10_000;
/** From end of speech (or a manual commit) to the final transcript. */
export const FINAL_TIMEOUT_MS = 10_000;
/** While no turn is open, the (silent) input buffer is cleared this often. */
export const IDLE_CLEAR_MS = 15_000;
/** A warm connection with no turn for this long is closed (and the mic released). */
export const IDLE_CLOSE_MS = 5 * 60_000;
/** A connection that stays `disconnected` this long during a turn is treated as lost. */
export const DISCONNECT_GRACE_MS = 3_000;
/** A connection older than this is replaced at the next turn, well inside the session limit. */
export const MAX_CONNECTION_AGE_MS = 25 * 60_000;
/** RMS of normal speech near the mic is about 0.05–0.25; this gain makes it fill the meter. */
const LEVEL_GAIN = 4;

export type ListenErrorKind = "permission" | "no_speech" | "network" | "unavailable" | "rate_limited";

export type ReadyInfo = {
  /** From `listen()` (the tap) to ready. */
  ms: number;
  /** True when the turn reused an open connection. */
  warm: boolean;
};

export type ListeningSession = {
  /** Finish now: what was said so far is transcribed and delivered by `onFinal`. */
  stop(): void;
  /** Drop this turn; no callback fires afterwards. */
  cancel(): void;
  /** Audio now reaches the transcriber: only now tell the user to speak. */
  onReady(cb: (info: ReadyInfo) => void): void;
  onSpeechStart(cb: () => void): void;
  /** The server heard a pause; the text follows (more speech may follow too). */
  onSpeechEnd(cb: () => void): void;
  onPartial(cb: (text: string) => void): void;
  onFinal(cb: (text: string) => void): void;
  onError(cb: (kind: ListenErrorKind) => void): void;
  /** The turn is over (after a final text, an error or `stop()`); not called after `cancel()`. */
  onEnd(cb: () => void): void;
  /** Mic level, 0–1, for a meter. */
  level(): number;
};

export type ListenOptions = {
  /**
   * Runs once the connection is up and before the mic opens: a spoken cue plays here, so it is never
   * transcribed as the question. The mic, `onReady` and the no-speech timer wait for it to settle
   * (a rejection opens the mic all the same). A turn cancelled or stopped meanwhile never opens.
   */
  beforeOpen?: (info: ReadyInfo) => Promise<unknown>;
};

export type Listener = {
  /** Opens the mic and the connection ahead of the first turn. Rejects with the error kind. */
  prewarm(): Promise<void>;
  /** Starts one turn; near-instant when the connection is warm. */
  listen(options?: ListenOptions): ListeningSession;
  /** Closes the connection and releases the mic. A later `listen()` connects again. */
  close(): void;
  warm(): boolean;
};

export type ListeningDeps = {
  getUserMedia: (constraints: MediaStreamConstraints) => Promise<MediaStream>;
  RTCPeerConnection: typeof RTCPeerConnection;
  fetch: typeof fetch;
  /** For the level meter; defaults to the context `unlockAudio` created, else a new one. */
  audioContext?: AudioContext;
  now?: () => number;
};

export type ListeningOptions = {
  locale?: "th" | "en";
  sessionUrl?: string;
  deps?: Partial<ListeningDeps>;
  /** Close when the page is hidden or left (default true). */
  closeOnPageHide?: boolean;
};

type RealtimeEvent = {
  type?: string;
  item_id?: string;
  delta?: string;
  transcript?: string;
  error?: { code?: string };
};

class ListenError extends Error {
  constructor(readonly kind: ListenErrorKind) {
    super(kind);
  }
}

function defaultDeps(): ListeningDeps {
  return {
    getUserMedia: (constraints) => navigator.mediaDevices.getUserMedia(constraints),
    RTCPeerConnection: globalThis.RTCPeerConnection,
    fetch: (...args) => fetch(...args),
  };
}

function micErrorKind(error: unknown): ListenErrorKind {
  const name = error instanceof Error || error instanceof DOMException ? error.name : "";
  return name === "NotAllowedError" || name === "SecurityError" ? "permission" : "unavailable";
}

/** One open WebRTC transcription session: mic, peer, data channel, meter. */
type Connection = {
  stream: MediaStream;
  channel: RTCDataChannel;
  openedAt: number;
  setMic(on: boolean): void;
  send(event: object): void;
  level(): number;
  /** Receives every data-channel event; the current turn sets it. */
  onEvent: ((event: RealtimeEvent) => void) | null;
  /** The connection dropped. */
  onLost: (() => void) | null;
  /** Still usable for a turn: channel open and the peer not disconnected, failed or closed. */
  healthy(): boolean;
  close(): void;
  closed: boolean;
};

export function createListener(options: ListeningOptions = {}): Listener {
  const deps: ListeningDeps = { ...defaultDeps(), ...options.deps };
  const now = deps.now ?? (() => performance.now());
  const sessionUrl = options.sessionUrl ?? `${API_URL}/voice/session`;
  const locale = options.locale ?? "th";

  let connection: Connection | null = null;
  let connecting: Promise<Connection> | null = null;
  /** Bumped by close(): a connect that finishes afterwards is thrown away. */
  let epoch = 0;
  let idleTimer: ReturnType<typeof setTimeout> | undefined;
  let idleClear: ReturnType<typeof setInterval> | undefined;
  let activeTurn: { cancel(): void; interrupt(): void } | null = null;

  function disarmIdle() {
    clearTimeout(idleTimer);
    clearInterval(idleClear);
  }

  function armIdle() {
    disarmIdle();
    idleTimer = setTimeout(() => listener.close(), IDLE_CLOSE_MS);
    idleClear = setInterval(() => connection?.send({ type: "input_audio_buffer.clear" }), IDLE_CLEAR_MS);
  }

  async function connect(): Promise<Connection> {
    const myEpoch = epoch;
    const stale = () => myEpoch !== epoch;
    let stream: MediaStream;
    try {
      stream = await deps.getUserMedia({
        audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true },
      });
    } catch (error) {
      throw new ListenError(micErrorKind(error));
    }
    const tracks = stream.getTracks();
    const stopTracks = () => tracks.forEach((track) => track.stop());
    if (stale()) {
      stopTracks();
      throw new ListenError("unavailable");
    }
    // Nothing reaches the transcriber until a turn opens the mic.
    for (const track of tracks) track.enabled = false;

    let peer: RTCPeerConnection | undefined;
    let channel: RTCDataChannel | undefined;
    let micSource: MediaStreamAudioSourceNode | undefined;
    let analyser: AnalyserNode | undefined;
    let ownContext: AudioContext | undefined;
    let samples: Float32Array<ArrayBuffer> | undefined;

    const conn: Connection = {
      stream,
      channel: undefined as unknown as RTCDataChannel,
      openedAt: now(),
      closed: false,
      onEvent: null,
      onLost: null,
      setMic(on) {
        for (const track of tracks) track.enabled = on;
      },
      healthy() {
        if (conn.closed || channel?.readyState !== "open") return false;
        const state = peer?.connectionState;
        return state !== "disconnected" && state !== "failed" && state !== "closed";
      },
      send(event) {
        if (channel?.readyState === "open") channel.send(JSON.stringify(event));
      },
      level() {
        if (!analyser || !samples) return 0;
        analyser.getFloatTimeDomainData(samples);
        let sum = 0;
        for (const value of samples) sum += value * value;
        return Math.min(1, Math.sqrt(sum / samples.length) * LEVEL_GAIN);
      },
      close() {
        if (conn.closed) return;
        conn.closed = true;
        stopTracks();
        if (channel) {
          channel.onmessage = null;
          channel.onclose = null;
          channel.onopen = null;
          channel.close();
        }
        if (peer) {
          peer.onconnectionstatechange = null;
          peer.close();
        }
        micSource?.disconnect();
        analyser?.disconnect();
        analyser = undefined;
        void ownContext?.close().catch(() => {});
      },
    };
    const lost = () => {
      if (conn.closed) return;
      conn.close();
      if (connection === conn) connection = null;
      conn.onLost?.();
    };

    try {
      let context = deps.audioContext ?? sharedAudioContext();
      if (!context) {
        ownContext = new AudioContext();
        context = ownContext;
      }
      micSource = context.createMediaStreamSource(stream);
      analyser = context.createAnalyser();
      analyser.fftSize = 1024;
      micSource.connect(analyser);
      samples = new Float32Array(analyser.fftSize);
    } catch {
      // No meter; listening still works.
    }

    let connectTimer: ReturnType<typeof setTimeout> | undefined;
    try {
      const timedOut = new Promise<never>((_, reject) => {
        connectTimer = setTimeout(() => reject(new ListenError("network")), CONNECT_TIMEOUT_MS);
      });
      const live = (async () => {
        let secret: string;
        try {
          const response = await deps.fetch(sessionUrl, {
            method: "POST",
            headers: { "content-type": "application/json" },
            body: JSON.stringify({ locale }),
          });
          if (!response.ok) {
            throw new ListenError(response.status === 429 ? "rate_limited" : "unavailable");
          }
          ({ secret } = (await response.json()) as { secret: string });
        } catch (error) {
          if (error instanceof ListenError) throw error;
          throw new ListenError(error instanceof TypeError ? "network" : "unavailable");
        }
        if (stale() || conn.closed) throw new ListenError("unavailable");

        peer = new deps.RTCPeerConnection();
        // `disconnected` can recover (a network blip); after a short grace, or on `failed`/`closed`,
        // the connection is gone. A stale one is also caught by healthy() at the next turn.
        let grace: ReturnType<typeof setTimeout> | undefined;
        peer.onconnectionstatechange = () => {
          const state = peer?.connectionState;
          clearTimeout(grace);
          if (state === "failed" || state === "closed") lost();
          else if (state === "disconnected") grace = setTimeout(lost, DISCONNECT_GRACE_MS);
        };
        for (const track of stream.getAudioTracks()) peer.addTrack(track, stream);
        channel = peer.createDataChannel("oai-events");
        conn.channel = channel;
        // Live once the channel is open and the server has created the session.
        const created = new Promise<void>((resolve) => {
          channel!.onmessage = (message: MessageEvent) => {
            let event: RealtimeEvent;
            try {
              event = JSON.parse(String(message.data)) as RealtimeEvent;
            } catch {
              return;
            }
            if (event.type === "session.created" || event.type === "transcription_session.created") resolve();
            conn.onEvent?.(event);
          };
        });
        const opened = new Promise<void>((resolve) => {
          channel!.onopen = () => resolve();
        });
        channel.onclose = lost;

        const offer = await peer.createOffer();
        await peer.setLocalDescription(offer);
        let answer: Response;
        try {
          answer = await deps.fetch(REALTIME_CALLS_URL, {
            method: "POST",
            body: offer.sdp,
            headers: { Authorization: `Bearer ${secret}`, "Content-Type": "application/sdp" },
          });
        } catch (error) {
          throw new ListenError(error instanceof TypeError ? "network" : "unavailable");
        }
        if (!answer.ok) {
          void answer.body?.cancel().catch(() => {});
          throw new ListenError("unavailable");
        }
        const sdp = await answer.text();
        if (stale() || conn.closed) throw new ListenError("unavailable");
        await peer.setRemoteDescription({ type: "answer", sdp });
        await Promise.all([opened, created]);
        if (stale() || conn.closed) throw new ListenError("unavailable");
      })();
      // A failed connection while connecting is a network error too.
      const failed = new Promise<never>((_, reject) => {
        conn.onLost = () => reject(new ListenError("network"));
      });
      // The losers of the race may still settle later; nobody needs to hear about it.
      for (const pending of [live, timedOut, failed]) pending.catch(() => {});
      await Promise.race([live, timedOut, failed]);
      conn.onLost = null;
    } catch (error) {
      conn.close();
      throw error instanceof ListenError ? error : new ListenError("unavailable");
    } finally {
      clearTimeout(connectTimer);
    }
    conn.openedAt = now();
    return conn;
  }

  function getConnection(): Promise<Connection> {
    if (connection && connection.healthy() && now() - connection.openedAt < MAX_CONNECTION_AGE_MS) {
      return Promise.resolve(connection);
    }
    if (connection) {
      connection.close();
      connection = null;
    }
    if (!connecting) {
      watchPage();
      const myEpoch = epoch;
      connecting = connect().then(
        (conn) => {
          if (myEpoch === epoch) {
            connection = conn;
            connecting = null;
            // The turn that asked for it may be gone already: never leave the mic open untimed.
            if (!activeTurn) armIdle();
          }
          return conn;
        },
        (error: unknown) => {
          if (myEpoch === epoch) connecting = null;
          throw error;
        },
      );
    }
    return connecting;
  }

  function onPageHide() {
    listener.close();
  }
  function onVisibility() {
    if (document.visibilityState === "hidden") listener.close();
  }
  let watching = false;
  /** Close with the page while a connection exists; the listeners go with close(). */
  function watchPage() {
    if (watching || options.closeOnPageHide === false || typeof window === "undefined") return;
    watching = true;
    window.addEventListener("pagehide", onPageHide);
    document.addEventListener("visibilitychange", onVisibility);
  }
  function unwatchPage() {
    if (!watching) return;
    watching = false;
    window.removeEventListener("pagehide", onPageHide);
    document.removeEventListener("visibilitychange", onVisibility);
  }

  function listen(listenOptions: ListenOptions = {}): ListeningSession {
    activeTurn?.cancel();
    disarmIdle();
    const tapped = now();

    const listeners = {
      ready: new Set<(info: ReadyInfo) => void>(),
      speechStart: new Set<() => void>(),
      speechEnd: new Set<() => void>(),
      partial: new Set<(text: string) => void>(),
      final: new Set<(text: string) => void>(),
      error: new Set<(kind: ListenErrorKind) => void>(),
      end: new Set<() => void>(),
    };

    let ended = false;
    let live = false;
    let heard = false;
    /** The speaker is talking now (between speech_started and speech_stopped). */
    let speaking = false;
    /** stop() or the 60 s limit: no more speech is taken. */
    let closing = false;
    let conn: Connection | null = null;
    /** This turn's segments in spoken order, and the text of each once transcribed. */
    const order: string[] = [];
    const texts = new Map<string, string>();
    const partials = new Map<string, string>();
    const timers = new Map<string, ReturnType<typeof setTimeout>>();

    function timer(name: string, ms: number, run: () => void) {
      clearTimeout(timers.get(name));
      timers.set(name, setTimeout(run, ms));
    }
    function clearTimer(name: string) {
      clearTimeout(timers.get(name));
      timers.delete(name);
    }

    function release() {
      for (const handle of timers.values()) clearTimeout(handle);
      timers.clear();
      if (conn) {
        conn.setMic(false);
        conn.onEvent = null;
        conn.onLost = null;
        // Whatever this turn left uncommitted must not open the next one.
        if (!conn.closed) conn.send({ type: "input_audio_buffer.clear" });
      }
      if (activeTurn === turn) activeTurn = null;
      if (connection && !connection.closed) armIdle();
    }

    function finish(error?: ListenErrorKind) {
      if (ended) return;
      ended = true;
      release();
      if (error) for (const cb of listeners.error) cb(error);
      for (const cb of listeners.end) cb();
    }

    function track(id: string | undefined) {
      if (id && !order.includes(id)) order.push(id);
    }

    function text(): string {
      return order
        .map((id) => texts.get(id) ?? partials.get(id) ?? "")
        .map((part) => part.trim())
        .filter(Boolean)
        .join(" ");
    }

    /** Ends the turn once nothing is being said or transcribed. */
    function maybeDone() {
      if (speaking || !heard) return;
      if (order.some((id) => !texts.has(id))) return;
      const final = text();
      if (!final) {
        finish("no_speech");
        return;
      }
      for (const cb of listeners.final) cb(final);
      finish();
    }

    /** The 60 s cap ("max") stays armed: a pause followed by more speech is still one turn. */
    function awaitFinal() {
      timer("final", FINAL_TIMEOUT_MS, () => finish("unavailable"));
    }

    function handle(event: RealtimeEvent) {
      if (ended || !live) return;
      switch (event.type) {
        case "input_audio_buffer.speech_started":
          if (closing) return;
          heard = true;
          speaking = true;
          track(event.item_id);
          clearTimer("noSpeech");
          clearTimer("final");
          for (const cb of listeners.speechStart) cb();
          break;
        case "input_audio_buffer.speech_stopped":
          // Only for a segment that started in this turn: a late event from a cancelled turn is not ours.
          if (!event.item_id || !order.includes(event.item_id)) return;
          speaking = false;
          awaitFinal();
          for (const cb of listeners.speechEnd) cb();
          break;
        case "conversation.item.input_audio_transcription.delta": {
          const id = event.item_id ?? "";
          if (!order.includes(id)) return;
          partials.set(id, (partials.get(id) ?? "") + (event.delta ?? ""));
          const so_far = text();
          for (const cb of listeners.partial) cb(so_far);
          break;
        }
        case "conversation.item.input_audio_transcription.completed": {
          const id = event.item_id ?? "";
          if (!order.includes(id)) return; // from an earlier turn
          texts.set(id, event.transcript ?? "");
          maybeDone();
          break;
        }
        case "conversation.item.input_audio_transcription.failed":
          if (event.item_id && !order.includes(event.item_id)) return;
          finish("unavailable");
          break;
        case "error":
          // A manual commit that raced the server's own commit: the text is still coming.
          if (event.error?.code === "input_audio_buffer_commit_empty") {
            if (!heard) finish("no_speech");
            return;
          }
          finish("unavailable");
          break;
      }
    }

    async function begin() {
      const warm = Boolean(connection?.healthy());
      try {
        conn = await getConnection();
      } catch (error) {
        finish(error instanceof ListenError ? error.kind : "unavailable");
        return;
      }
      if (ended) return;
      conn.onLost = () => finish("network");
      if (listenOptions.beforeOpen) {
        // The mic is still off: the cue cannot reach the transcriber.
        await listenOptions.beforeOpen({ ms: Math.round(now() - tapped), warm }).catch(() => {});
        if (ended) return;
      }
      // The buffer holds at most a few seconds of silence (cleared at turn end and while idle), so
      // the mic opens straight away: clearing here would race the first words.
      conn.onEvent = handle;
      conn.setMic(true);
      live = true;
      timer("noSpeech", NO_SPEECH_MS, () => finish("no_speech"));
      timer("max", MAX_LISTEN_MS, () => session.stop());
      const info = { ms: Math.round(now() - tapped), warm };
      for (const cb of listeners.ready) cb(info);
    }

    const session: ListeningSession = {
      stop() {
        if (ended || closing) return;
        if (!live || !heard) {
          finish();
          return;
        }
        closing = true;
        conn?.setMic(false);
        if (speaking) {
          speaking = false;
          conn?.send({ type: "input_audio_buffer.commit" });
          awaitFinal();
        } else {
          awaitFinal();
          maybeDone();
        }
      },
      cancel() {
        if (ended) return;
        ended = true;
        release();
      },
      onReady: (cb) => void listeners.ready.add(cb),
      onSpeechStart: (cb) => void listeners.speechStart.add(cb),
      onSpeechEnd: (cb) => void listeners.speechEnd.add(cb),
      onPartial: (cb) => void listeners.partial.add(cb),
      onFinal: (cb) => void listeners.final.add(cb),
      onError: (cb) => void listeners.error.add(cb),
      onEnd: (cb) => void listeners.end.add(cb),
      level() {
        return live && !ended && conn ? conn.level() : 0;
      },
    };
    /** The listener closed under this turn (page hidden, close()): tell the caller it ended. */
    const turn = { cancel: () => session.cancel(), interrupt: () => finish() };
    activeTurn = turn;

    void begin().catch(() => finish("unavailable"));
    return session;
  }

  const listener: Listener = {
    async prewarm() {
      disarmIdle();
      try {
        await getConnection();
      } catch (error) {
        throw error instanceof ListenError ? error.kind : "unavailable";
      }
      if (!activeTurn) armIdle();
    },
    listen,
    close() {
      epoch += 1;
      disarmIdle();
      unwatchPage();
      const turn = activeTurn;
      activeTurn = null;
      connection?.close();
      connection = null;
      connecting = null;
      turn?.interrupt();
      disarmIdle();
    },
    warm: () => Boolean(connection?.healthy()),
  };
  return listener;
}

/** One turn on its own connection, closed when the turn ends. */
export function startListening(options: ListeningOptions = {}): ListeningSession {
  const listener = createListener({ ...options, closeOnPageHide: false });
  const session = listener.listen();
  session.onEnd(() => listener.close());
  const cancel = session.cancel;
  session.cancel = () => {
    cancel();
    listener.close();
  };
  return session;
}
