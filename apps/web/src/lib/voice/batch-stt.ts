/**
 * Listening for `STT_PROVIDER=paxa`: Paxa's live STT is a WebSocket the browser cannot authenticate to,
 * so each turn is recorded here and sent whole to POST /api/voice/transcribe, which forwards it to
 * Paxa's batch STT. It implements the same `Listener` as the OpenAI realtime path (realtime-stt.ts), so
 * the voice controller does not know which one it has.
 *
 * Differences a user can notice: no live words while speaking (`onPartial` never fires), and the end of
 * a turn is found here from the mic level (a pause of `SILENCE_MS` after speech), not by a server.
 * The recording is kept in memory only until it is sent.
 */
import { API_URL } from "@/lib/api";
import { sharedAudioContext } from "@/lib/voice/pcm-player";
import type { ListenErrorKind, ListenOptions, Listener, ListeningSession, ReadyInfo } from "@/lib/voice/realtime-stt";

export const NO_SPEECH_MS = 8_000;
export const MAX_LISTEN_MS = 60_000;
/** Older speakers pause between phrases; the OpenAI path waits the same 1.2 s. */
export const SILENCE_MS = 1_200;
/** From the end of the recording to the text. */
export const TRANSCRIBE_TIMEOUT_MS = 20_000;
export const IDLE_CLOSE_MS = 5 * 60_000;
const POLL_MS = 50;
/** The first part of a turn measures the room's noise, so the speech threshold follows it. */
const CALIBRATE_POLLS = 6;
const MIN_THRESHOLD = 0.02;
const MAX_THRESHOLD = 0.08;
/** Loud polls in a row (about 150 ms) before it counts as speech: a click or a cough is not a question. */
const SPEECH_POLLS = 3;
const LEVEL_GAIN = 4;
const MIME_TYPES = ["audio/webm;codecs=opus", "audio/webm", "audio/mp4", "audio/ogg;codecs=opus"];

export type BatchDeps = {
  getUserMedia: (constraints: MediaStreamConstraints) => Promise<MediaStream>;
  MediaRecorder: typeof MediaRecorder;
  fetch: typeof fetch;
  audioContext?: AudioContext;
  now?: () => number;
};

export type BatchOptions = {
  transcribeUrl?: string;
  deps?: Partial<BatchDeps>;
  closeOnPageHide?: boolean;
};

class ListenError extends Error {
  constructor(readonly kind: ListenErrorKind) {
    super(kind);
  }
}

function defaultDeps(): BatchDeps {
  return {
    getUserMedia: (constraints) => navigator.mediaDevices.getUserMedia(constraints),
    MediaRecorder: globalThis.MediaRecorder,
    fetch: (...args) => fetch(...args),
  };
}

function micErrorKind(error: unknown): ListenErrorKind {
  const name = error instanceof Error || error instanceof DOMException ? error.name : "";
  return name === "NotAllowedError" || name === "SecurityError" ? "permission" : "unavailable";
}

type Mic = { stream: MediaStream; setOn(on: boolean): void; rms(): number; close(): void };

export function createBatchListener(options: BatchOptions = {}): Listener {
  const deps: BatchDeps = { ...defaultDeps(), ...options.deps };
  const now = deps.now ?? (() => performance.now());
  const transcribeUrl = options.transcribeUrl ?? `${API_URL}/voice/transcribe`;

  let mic: Mic | null = null;
  let opening: Promise<Mic> | null = null;
  /** Bumped by close(): a mic that opens afterwards is thrown away. */
  let epoch = 0;
  let idleTimer: ReturnType<typeof setTimeout> | undefined;
  let activeTurn: { cancel(): void; interrupt(): void } | null = null;

  async function openMic(): Promise<Mic> {
    const myEpoch = epoch;
    let stream: MediaStream;
    try {
      stream = await deps.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true } });
    } catch (error) {
      throw new ListenError(micErrorKind(error));
    }
    const tracks = stream.getTracks();
    if (myEpoch !== epoch) {
      tracks.forEach((track) => track.stop());
      throw new ListenError("unavailable");
    }
    // Nothing is recorded until a turn opens the mic.
    for (const track of tracks) track.enabled = false;

    let source: MediaStreamAudioSourceNode | undefined;
    let analyser: AnalyserNode | undefined;
    let ownContext: AudioContext | undefined;
    let samples: Float32Array<ArrayBuffer> | undefined;
    try {
      let context = deps.audioContext ?? sharedAudioContext();
      if (!context) context = ownContext = new AudioContext();
      source = context.createMediaStreamSource(stream);
      analyser = context.createAnalyser();
      analyser.fftSize = 1024;
      source.connect(analyser);
      samples = new Float32Array(analyser.fftSize);
    } catch {
      // No level: speech cannot be detected, so a turn would only end by tapping or by the time limit.
    }
    let closed = false;
    return {
      stream,
      setOn(on) {
        for (const track of tracks) track.enabled = on;
      },
      rms() {
        if (!analyser || !samples) return 0;
        analyser.getFloatTimeDomainData(samples);
        let sum = 0;
        for (const value of samples) sum += value * value;
        return Math.sqrt(sum / samples.length);
      },
      close() {
        if (closed) return;
        closed = true;
        tracks.forEach((track) => track.stop());
        source?.disconnect();
        analyser?.disconnect();
        void ownContext?.close().catch(() => {});
      },
    };
  }

  function getMic(): Promise<Mic> {
    if (mic) return Promise.resolve(mic);
    if (!opening) {
      const attempt = openMic().then(
        (opened) => {
          if (opening === attempt) {
            mic = opened;
            opening = null;
          } else opened.close();
          return opened;
        },
        (error) => {
          if (opening === attempt) opening = null;
          throw error;
        },
      );
      opening = attempt;
    }
    return opening;
  }

  function disarmIdle() {
    clearTimeout(idleTimer);
  }
  function armIdle() {
    disarmIdle();
    idleTimer = setTimeout(() => listener.close(), IDLE_CLOSE_MS);
  }

  function onPageHide() {
    listener.close();
  }
  function onVisibility() {
    if (document.visibilityState === "hidden") listener.close();
  }
  let watching = false;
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
    let closing = false;
    let current: Mic | null = null;
    let recorder: MediaRecorder | undefined;
    let poll: ReturnType<typeof setInterval> | undefined;
    const upload = new AbortController();
    const timers = new Map<string, ReturnType<typeof setTimeout>>();
    let level = 0;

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
      clearInterval(poll);
      poll = undefined;
      level = 0;
      upload.abort();
      if (recorder && recorder.state !== "inactive") {
        recorder.ondataavailable = null;
        recorder.onstop = null;
        try {
          recorder.stop();
        } catch {
          // Already stopping.
        }
      }
      current?.setOn(false);
      if (activeTurn === turn) activeTurn = null;
      if (mic) armIdle();
    }

    function finish(error?: ListenErrorKind) {
      if (ended) return;
      ended = true;
      release();
      if (error) for (const cb of listeners.error) cb(error);
      for (const cb of listeners.end) cb();
    }

    async function transcribe(audio: Blob) {
      const abort = new AbortController();
      upload.signal.addEventListener("abort", () => abort.abort(), { once: true });
      timer("final", TRANSCRIBE_TIMEOUT_MS, () => abort.abort());
      try {
        const body = new FormData();
        body.set("audio", audio, "turn");
        const response = await deps.fetch(transcribeUrl, { method: "POST", body, signal: abort.signal });
        if (ended) return;
        if (!response.ok) throw new ListenError(response.status === 429 ? "rate_limited" : "unavailable");
        const { text } = (await response.json()) as { text?: unknown };
        if (ended) return;
        const heardText = typeof text === "string" ? text.trim() : "";
        if (!heardText) {
          finish("no_speech");
          return;
        }
        for (const cb of listeners.final) cb(heardText);
        finish();
      } catch (error) {
        if (ended) return;
        if (error instanceof ListenError) finish(error.kind);
        else finish(error instanceof TypeError ? "network" : "unavailable");
      }
    }

    /** Stops recording; the chunks become one blob that goes to the server. */
    function sendRecording() {
      if (closing || ended || !recorder) return;
      closing = true;
      clearInterval(poll);
      poll = undefined;
      clearTimer("noSpeech");
      clearTimer("max");
      current?.setOn(false);
      const chunks: Blob[] = [];
      const active = recorder;
      active.ondataavailable = (event) => {
        if (event.data.size > 0) chunks.push(event.data);
      };
      active.onstop = () => {
        if (ended) return;
        const audio = new Blob(chunks, { type: active.mimeType || chunks[0]?.type || "audio/webm" });
        if (audio.size === 0) {
          finish("no_speech");
          return;
        }
        void transcribe(audio);
      };
      try {
        active.stop();
      } catch {
        finish("unavailable");
      }
    }

    /** One look at the mic: calibrate the room, then find where speech starts and where it pauses. */
    function watchLevel(opened: Mic) {
      let polls = 0;
      let floor = 0;
      let threshold = MIN_THRESHOLD;
      let loudRun = 0;
      let lastLoud = now();
      poll = setInterval(() => {
        if (ended || closing) return;
        const rms = opened.rms();
        level = Math.min(1, rms * LEVEL_GAIN);
        if (polls < CALIBRATE_POLLS) {
          floor += rms / CALIBRATE_POLLS;
          polls += 1;
          if (polls === CALIBRATE_POLLS) threshold = Math.min(MAX_THRESHOLD, Math.max(MIN_THRESHOLD, floor * 3));
          return;
        }
        const loud = rms > threshold;
        if (loud) {
          lastLoud = now();
          loudRun += 1;
          if (!heard && loudRun >= SPEECH_POLLS) {
            heard = true;
            clearTimer("noSpeech");
            for (const cb of listeners.speechStart) cb();
          }
        } else {
          loudRun = 0;
        }
        if (heard && now() - lastLoud >= SILENCE_MS) {
          for (const cb of listeners.speechEnd) cb();
          sendRecording();
        }
      }, POLL_MS);
    }

    async function begin() {
      const warm = mic !== null;
      try {
        current = await getMic();
      } catch (error) {
        finish(error instanceof ListenError ? error.kind : "unavailable");
        return;
      }
      if (ended) return;
      if (listenOptions.beforeOpen) {
        // The mic is still off: the cue cannot be recorded as the question.
        await listenOptions.beforeOpen({ ms: Math.round(now() - tapped), warm }).catch(() => {});
        if (ended) return;
      }
      const type = MIME_TYPES.find((candidate) => deps.MediaRecorder?.isTypeSupported?.(candidate));
      try {
        recorder = new deps.MediaRecorder(current.stream, type ? { mimeType: type } : undefined);
        current.setOn(true);
        recorder.start();
      } catch {
        finish("unavailable");
        return;
      }
      live = true;
      watchLevel(current);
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
        sendRecording();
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
      level: () => (live && !ended && !closing ? level : 0),
    };
    const turn = { cancel: () => session.cancel(), interrupt: () => finish() };
    activeTurn = turn;
    watchPage();

    void begin().catch(() => finish("unavailable"));
    return session;
  }

  const listener: Listener = {
    async prewarm() {
      disarmIdle();
      try {
        await getMic();
      } catch (error) {
        throw error instanceof ListenError ? error.kind : "unavailable";
      }
      watchPage();
      if (!activeTurn) armIdle();
    },
    listen,
    close() {
      epoch += 1;
      disarmIdle();
      unwatchPage();
      const turn = activeTurn;
      activeTurn = null;
      mic?.close();
      mic = null;
      opening = null;
      turn?.interrupt();
      disarmIdle();
    },
    warm: () => mic !== null,
  };
  return listener;
}
