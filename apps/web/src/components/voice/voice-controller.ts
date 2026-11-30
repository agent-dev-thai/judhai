/**
 * Runs the voice machine's effects: the warm listener, the speculative chat request, the PCM player,
 * fixed phrases and the shared thread. Async results go back into the machine as events tagged with
 * their turn, so the machine drops anything that belongs to a turn the user has already left.
 *
 * Not a React hook: the screen subscribes with useSyncExternalStore. `dispose()` releases the mic,
 * audio and request; `revive()` undoes it (React Strict Mode unmounts and remounts once in development).
 */
import { readUIMessageStream } from "ai";

import { chatFailureOf, createChatTransport } from "@/lib/chat-transport";
import type { ChatMessage, Report, SpokenData, SpokenLine } from "@/lib/chat-types";
import { replaceReportPart, saveThread, type Thread } from "@/lib/thread-store";
import type { PcmPlayer, PcmPlayerOptions, SpeakErrorKind } from "@/lib/voice/pcm-player";
import { redact } from "@/lib/redact";
import type { PhraseName, PlayingPhrase } from "@/lib/voice/phrases";
import type { ListenErrorKind, Listener, ListeningSession } from "@/lib/voice/realtime-stt";

import {
  type AnswerInfo,
  COUNTDOWN_MS,
  cueFor,
  type Effect,
  FILLER_AFTER_MS,
  initialVoiceState,
  transition,
  type VoiceError,
  type VoiceEvent,
  type VoiceState,
} from "./voice-machine";

export const INTRO_KEY = "voice.intro.v1";

export type VoiceDeps = {
  createListener: () => Listener;
  createPlayer: (ctx: AudioContext, options: PcmPlayerOptions) => PcmPlayer;
  /** Called inside the tap: unlocks audio output on iOS. */
  unlockAudio: () => Promise<AudioContext>;
  playPhrase: (name: PhraseName) => PlayingPhrase;
  /** Fetches clips ahead of need. */
  preloadPhrases: (names: PhraseName[]) => void;
  /** The simulated submit (POST /api/reports/{id}/submit), keeping every case. */
  submitReport: (draftId: string) => Promise<Report>;
};

/** A spoken cue that has not finished by then (a slow clip) is cut, and the mic opens. */
export const CUE_MAX_MS = 4_000;

/** Clips every visit needs, fetched on the first tap so they play without a wait. */
const PRELOAD: PhraseName[] = ["start", "speak_now", "listening", "wait"];

export type ControllerOptions = {
  deps: VoiceDeps;
  /** Speak requests the player may run at once, as GET /api/voice/session says. */
  concurrency: number;
  introSeen: boolean;
  /** Read when a line is queued, so a speed change applies to the next line. */
  speed: () => number;
  thread: Thread;
  /** Labels for an intent question the server sends without options. */
  intentOptions: string[];
  /** A new turn starts: what the thread held before it, to show as earlier turns. */
  onTurnStart?: (messages: ChatMessage[]) => void;
};

function offline() {
  return typeof navigator !== "undefined" && navigator.onLine === false;
}

export function listenError(kind: Exclude<ListenErrorKind, "no_speech">): VoiceError {
  if (kind === "permission" || kind === "rate_limited") return kind;
  return kind === "network" && offline() ? "offline" : "unavailable";
}

function speakError(kind: SpeakErrorKind): VoiceError {
  if (kind === "rate_limited") return kind;
  return kind === "network" && offline() ? "offline" : "unavailable";
}

function chatError(error: unknown): VoiceError {
  const kind = chatFailureOf(error);
  return kind === "rate_limited" || kind === "offline" ? kind : "unavailable";
}

export function spokenPart(message: ChatMessage): SpokenData | undefined {
  const part = message.parts.find((item) => item.type === "data-spoken");
  return part?.type === "data-spoken" ? part.data : undefined;
}

/** The written reply: official text, then guidance, or the clarifying question. */
export function writtenText(message: ChatMessage): string {
  const text = message.parts.map((part) => (part.type === "text" ? part.text : "")).join("");
  const guidance = message.parts.map((part) => (part.type === "data-guidance" ? part.data.text : "")).join("");
  const written = [text, guidance].filter((part) => part.trim()).join("\n\n");
  if (written) return written;
  const clarify = message.parts.find((part) => part.type === "data-clarify");
  return clarify?.type === "data-clarify" ? (clarify.data.question ?? "") : "";
}

export function answerInfo(message: ChatMessage | undefined, intentOptions: string[]): AnswerInfo {
  if (!message) return { id: "", written: "", report: false, choices: [] };
  const draft = message.parts.find((part) => part.type === "data-report" && part.data.status === "draft");
  let choices: string[] = [];
  for (const part of message.parts) {
    if (part.type !== "data-clarify") continue;
    // A district is answered by voice: fifty names do not fit as buttons.
    if (part.data.kind === "district") break;
    choices = (part.data.options ?? []).map((option) => (typeof option === "string" ? option : option.label));
    if (part.data.kind === "intent" && choices.length === 0) choices = intentOptions;
    break;
  }
  return {
    id: message.id,
    written: writtenText(message),
    report: draft !== undefined,
    ...(draft?.type === "data-report" ? { draft: draft.data } : {}),
    choices,
  };
}

function lastReportId(messages: ChatMessage[]): string | undefined {
  for (let i = messages.length - 1; i >= 0; i--) {
    for (const part of messages[i].parts) {
      if (part.type === "data-report") return part.data.report_id;
    }
  }
  return undefined;
}

type PlayerRecord = {
  turn: number;
  /** Every line handed to this player, in order: `onLineStart` gives back one of these. */
  lines: SpokenLine[];
  player?: PcmPlayer;
  stopped: boolean;
  ready: Promise<PcmPlayer | null>;
};

type Pending = {
  turn: number;
  base: ChatMessage[];
  user: ChatMessage;
  reply?: ChatMessage;
  committed: boolean;
};

export type VoiceController = ReturnType<typeof createVoiceController>;

export function createVoiceController(options: ControllerOptions) {
  const { deps } = options;
  let state: VoiceState = initialVoiceState(options.introSeen);
  let thread = options.thread;
  const subscribers = new Set<() => void>();

  let listener: Listener | null = null;
  let session: ListeningSession | null = null;
  let audio: Promise<AudioContext> | null = null;
  let player: PlayerRecord | null = null;
  let phrase: PlayingPhrase | null = null;
  let chat: AbortController | null = null;
  let pending: Pending | null = null;
  const timers = new Set<ReturnType<typeof setTimeout>>();
  let disposed = false;
  let preloaded = false;
  /** Reports sent from this screen, by draft id: every later save keeps them sent. */
  const submitted = new Map<string, Report>();

  const getListener = () => (listener ??= deps.createListener());

  function dispatch(event: VoiceEvent) {
    if (disposed) return;
    const next = transition(state, event);
    if (next.state !== state) {
      state = next.state;
      subscribers.forEach((cb) => cb());
    }
    const turn = next.state.turn;
    for (const effect of next.effects) run(effect, turn);
  }

  function later(ms: number, fn: () => void) {
    const timer = setTimeout(() => {
      timers.delete(timer);
      fn();
    }, ms);
    timers.add(timer);
  }

  function unlock(): Promise<AudioContext> {
    const ready = deps.unlockAudio();
    ready.catch(() => {});
    audio = ready;
    return ready;
  }

  function stopPlayer() {
    if (!player) return;
    player.stopped = true;
    player.player?.stop();
    player = null;
  }

  function stopPhrase() {
    phrase?.stop();
    phrase = null;
  }

  function playerFor(turn: number): PlayerRecord {
    if (player && player.turn === turn) return player;
    stopPlayer();
    const record: PlayerRecord = { turn, lines: [], stopped: false, ready: Promise.resolve(null) };
    record.ready = (audio ?? unlock()).then(
      (ctx) => {
        if (record.stopped) return null;
        const created = deps.createPlayer(ctx, { maxInFlight: options.concurrency });
        created.onLineStart((line) => dispatch({ type: "line_start", turn, index: record.lines.findIndex((item) => item === line) }));
        created.onIdle(() => dispatch({ type: "player_idle", turn }));
        created.onError((_line, kind) => dispatch({ type: "speak_error", turn, error: speakError(kind) }));
        record.player = created;
        return created;
      },
      () => null,
    );
    player = record;
    return record;
  }

  function enqueue(turn: number, lines: SpokenLine[]) {
    const record = playerFor(turn);
    record.lines.push(...lines);
    const speed = options.speed();
    void record.ready.then((created) => {
      if (record.stopped) return;
      if (!created) {
        // No audio output at all: the written answer is shown instead.
        dispatch({ type: "speak_error", turn, error: "unavailable" });
        dispatch({ type: "player_idle", turn });
        return;
      }
      for (const line of lines) created.enqueue(line, speed);
    });
  }

  /** A reply with something to keep: any part beyond an empty spoken part (the "answer is coming" signal). */
  function worthKeeping(reply: ChatMessage | undefined): reply is ChatMessage {
    if (!reply) return false;
    return reply.parts.some((part) => (part.type === "data-spoken" ? part.data.lines.length > 0 : part.type !== "step-start"));
  }

  /** A draft sent meanwhile stays sent, even in a copy of the thread taken before it was. */
  function withSubmitted(messages: ChatMessage[]): ChatMessage[] {
    if (submitted.size === 0) return messages;
    return messages.map((message) => {
      let next = message;
      for (const [draftId, report] of submitted) next = replaceReportPart(next, draftId, report);
      return next;
    });
  }

  function save(turn: Pending) {
    const reply = worthKeeping(turn.reply) ? [turn.reply] : [];
    thread = { ...thread, messages: withSubmitted([...turn.base, turn.user, ...reply]) };
    saveThread(thread);
  }

  function preload() {
    if (preloaded) return;
    preloaded = true;
    deps.preloadPhrases(PRELOAD);
  }

  /**
   * Sends the draft (the machine asks for this only after the "ส่ง" tap) and puts the submitted report in
   * place of the draft in the shared thread, so the typed chat shows it as sent. The thread is updated
   * even if the user has moved on to another turn: the report was sent either way.
   */
  function submitDraft(turn: number, draftId: string, messageId: string) {
    deps.submitReport(draftId).then(
      (report) => {
        submitted.set(draftId, report);
        thread = {
          ...thread,
          messages: thread.messages.map((message) => (message.id === messageId ? replaceReportPart(message, draftId, report) : message)),
        };
        saveThread(thread);
        dispatch({ type: "report_sent", turn, report });
      },
      () => dispatch({ type: "report_failed", turn }),
    );
  }

  /**
   * Plays this turn's spoken cue while the mic is still off, and resolves when it has been said (the
   * listener opens the mic then). True when a spoken cue was heard; false for the tone, which plays once
   * the mic is open, or when the clip is missing, cut or the turn is gone.
   */
  async function cue(turn: number, warm: boolean): Promise<boolean> {
    if (disposed || state.turn !== turn || state.phase !== "listening") return false;
    const name = cueFor(state.cued, warm);
    if (name === "start") return false;
    stopPhrase();
    const playing = deps.playPhrase(name);
    phrase = playing;
    let timeout: ReturnType<typeof setTimeout> | undefined;
    const heard = await Promise.race([
      playing.done,
      new Promise<boolean>((resolve) => (timeout = setTimeout(() => resolve(false), CUE_MAX_MS))),
    ]);
    clearTimeout(timeout);
    if (phrase === playing) {
      playing.stop();
      phrase = null;
    }
    return heard;
  }

  function listen(turn: number) {
    session?.cancel();
    preload();
    options.onTurnStart?.(thread.messages);
    let spoken = false;
    const current = getListener().listen({
      beforeOpen: async (info) => {
        spoken = await cue(turn, info.warm);
      },
    });
    session = current;
    current.onReady(() => dispatch({ type: "ready", turn, spoken }));
    current.onFinal((text) => dispatch({ type: "final", turn, text }));
    current.onError((kind) =>
      dispatch({ type: "listen_error", turn, error: kind === "no_speech" ? "no_speech" : listenError(kind) }),
    );
    current.onEnd(() => {
      if (session === current) session = null;
      dispatch({ type: "listen_end", turn });
    });
  }

  function ask(turn: number, heard: string) {
    const text = redact(heard).text;
    const user: ChatMessage = { id: crypto.randomUUID(), role: "user", parts: [{ type: "text", text }] };
    const base = thread.messages;
    options.onTurnStart?.(base);
    const mine: Pending = { turn, base, user, committed: false };
    pending = mine;
    const abort = new AbortController();
    chat = abort;
    const reportId = lastReportId(base);
    const threadId = thread.id;
    const context = { ...thread.context, ...(reportId ? { report_id: reportId } : {}) };
    const transport = createChatTransport(() => ({ locale: "th", threadId, context, voice: true }));
    const stale = () => disposed || state.turn !== turn || abort.signal.aborted;

    void (async () => {
      let last: ChatMessage | undefined;
      let spoken: SpokenData | undefined;
      let count = -1;
      try {
        const stream = await transport.sendMessages({
          trigger: "submit-message",
          chatId: threadId,
          messageId: undefined,
          messages: [...base, user],
          abortSignal: abort.signal,
        });
        for await (const message of readUIMessageStream<ChatMessage>({ stream, terminateOnError: true })) {
          if (stale()) return;
          last = message;
          mine.reply = message;
          if (mine.committed) save(mine);
          spoken = spokenPart(message);
          if (spoken) {
            if (spoken.lines.length !== count) {
              count = spoken.lines.length;
              dispatch({ type: "lines", turn, lines: spoken.lines });
            }
          }
        }
      } catch (error) {
        if (stale()) return;
        // Speech that the server finished is complete even if the written part broke off.
        if (!spoken?.done) {
          dispatch({ type: "stream_error", turn, error: chatError(error), answer: last && answerInfo(last, options.intentOptions) });
          return;
        }
      }
      if (stale()) return;
      if (chat === abort) chat = null;
      dispatch({ type: "stream_done", turn, answer: answerInfo(last, options.intentOptions), spoken: spoken !== undefined });
    })();
  }

  function run(effect: Effect, turn: number) {
    switch (effect.type) {
      case "unlock":
        unlock();
        break;
      case "remember_intro":
        try {
          window.localStorage.setItem(INTRO_KEY, "1");
        } catch {
          // Storage blocked: the intro shows again next time.
        }
        break;
      case "prewarm":
        preload();
        // Never while a turn is open: a re-check could replace the connection under it.
        if (session) break;
        getListener()
          .prewarm()
          .then(
            () => dispatch({ type: "warmed" }),
            (kind: ListenErrorKind) =>
              dispatch({ type: "warm_failed", error: kind === "no_speech" ? "unavailable" : listenError(kind) }),
          );
        break;
      case "listen":
        listen(turn);
        break;
      case "stop_listen":
        session?.stop();
        break;
      case "cancel_listen":
        session?.cancel();
        session = null;
        break;
      case "ask":
        ask(turn, effect.text);
        break;
      case "countdown":
        later(COUNTDOWN_MS, () => dispatch({ type: "countdown_done", turn }));
        break;
      case "commit":
        if (pending?.turn === turn) {
          pending.committed = true;
          save(pending);
        }
        break;
      case "filler_timer":
        later(FILLER_AFTER_MS, () => dispatch({ type: "filler_due", turn }));
        break;
      case "play_filler": {
        stopPhrase();
        const filler = deps.playPhrase("wait");
        phrase = filler;
        void filler.done.then(() => {
          if (phrase === filler) phrase = null;
          dispatch({ type: "filler_done", turn });
        });
        break;
      }
      case "enqueue":
        enqueue(turn, effect.lines);
        break;
      case "stop_audio":
        stopPlayer();
        stopPhrase();
        break;
      case "abort_chat":
        chat?.abort();
        chat = null;
        for (const timer of timers) clearTimeout(timer);
        timers.clear();
        break;
      case "phrase":
        stopPhrase();
        phrase = deps.playPhrase(effect.name);
        break;
      case "submit_report":
        submitDraft(turn, effect.draftId, effect.messageId);
        break;
    }
  }

  return {
    getState: () => state,
    subscribe(cb: () => void) {
      subscribers.add(cb);
      return () => {
        subscribers.delete(cb);
      };
    },
    dispatch,
    /** Mic level 0–1 while listening. */
    level: () => session?.level() ?? 0,
    revive() {
      disposed = false;
    },
    dispose() {
      disposed = true;
      session?.cancel();
      session = null;
      listener?.close();
      listener = null;
      stopPlayer();
      stopPhrase();
      chat?.abort();
      chat = null;
      for (const timer of timers) clearTimeout(timer);
      timers.clear();
    },
  };
}
