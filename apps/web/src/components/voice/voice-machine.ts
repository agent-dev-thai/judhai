/**
 * The voice mode screen as a pure state machine (docs/superpowers/specs/2026-11-26-voice-mode-and-visual-pass-design.md
 * § Voice mode experience): `transition(state, event)` returns the next state and the side effects to
 * run, in order. The screen runs the effects (audio, listening, the chat request, the thread) and feeds
 * what happens back in as events.
 *
 * Every event that comes from async work carries the turn it belongs to. A new turn (a mic tap, "พูดใหม่",
 * Escape, a replay) bumps `turn`, so anything still arriving for an older turn changes nothing and
 * causes nothing: an aborted request is never spoken or saved, and stale audio never plays.
 */
import type { Report, SpokenLine } from "@/lib/chat-types";
import type { PhraseName } from "@/lib/voice/phrases";

/** "Heard" shows the transcript this long before the question counts; the request is already out. */
export const COUNTDOWN_MS = 1500;
/**
 * The cached filler plays if nothing is audible this long after the countdown. It does not wait for the
 * server's "answer is coming" signal: measured 2026-11-26, that signal took 6.6 s after a no-hit question.
 */
export const FILLER_AFTER_MS = 1500;

export type VoicePhase = "intro" | "warming" | "idle" | "listening" | "heard" | "thinking" | "speaking" | "error";
export type VoiceError = "permission" | "offline" | "rate_limited" | "unavailable";
export type VoiceNotice = "no_speech" | "nothing_to_say";

/** The finished reply, for the written fallback, "ดูคำตอบเต็ม", a report draft and clarify choices. */
export type AnswerInfo = {
  id: string;
  /** The written answer (official text, then guidance, or the clarifying question). */
  written: string;
  /** The reply holds a report draft. */
  report: boolean;
  /** That draft: voice mode asks "ส่งเรื่องเลยไหมคะ" and sends it only on a tap of "ส่ง". */
  draft?: Report;
  /** Options of a clarifying question, to tap. */
  choices: string[];
};

/**
 * Sending a report draft by voice: asked after the draft is spoken, sent only on a tap.
 * `declined` ("ยังก่อน") leaves the draft in the typed chat.
 */
export type SubmitState =
  | { stage: "confirm" | "sending" | "failed" | "declined" }
  | { stage: "sent"; report: Report };

export type VoiceState = {
  phase: VoicePhase;
  turn: number;
  /** The visit's first listening turn has been invited with "พูดได้เลยค่ะ"; later turns get the tone. */
  cued: boolean;
  /** Listening: the mic reaches the transcriber, so the screen may say "speak now". */
  ready: boolean;
  /** The question of this turn, as heard (or tapped). */
  heard: string;
  /** The reply's spoken lines so far. */
  lines: SpokenLine[];
  /** How many lines were handed to the player. */
  queued: number;
  /** Index of the line being spoken; -1 before the first. */
  current: number;
  /** The countdown ended: the question is in the thread and the reply may be spoken. */
  committed: boolean;
  fillerDue: boolean;
  filler: "none" | "playing" | "done";
  /** Some of the answer has been heard. */
  audible: boolean;
  streamDone: boolean;
  playerIdle: boolean;
  /** Spoken replies need a `data-spoken` part; false means the reply came without one. */
  spokenPart: boolean;
  /** A line could not be spoken. */
  speakFailed?: VoiceError;
  error?: VoiceError;
  notice?: VoiceNotice;
  answer?: AnswerInfo;
  submit?: SubmitState;
};

export type VoiceEvent =
  | { type: "start" }
  | { type: "warmed" }
  | { type: "warm_failed"; error: VoiceError }
  | { type: "mic" }
  /** The mic is open. `spoken`: a spoken cue already played before it opened, so no tone now. */
  | { type: "ready"; turn: number; spoken?: boolean }
  | { type: "final"; turn: number; text: string }
  | { type: "listen_end"; turn: number }
  | { type: "listen_error"; turn: number; error: VoiceError | "no_speech" }
  | { type: "redo" }
  | { type: "countdown_done"; turn: number }
  | { type: "choose"; text: string }
  | { type: "filler_due"; turn: number }
  | { type: "filler_done"; turn: number }
  | { type: "lines"; turn: number; lines: SpokenLine[] }
  | { type: "line_start"; turn: number; index: number }
  | { type: "player_idle"; turn: number }
  | { type: "speak_error"; turn: number; error: VoiceError }
  | { type: "stream_done"; turn: number; answer: AnswerInfo; spoken: boolean }
  | { type: "stream_error"; turn: number; error: VoiceError; answer?: AnswerInfo }
  | { type: "stop" }
  | { type: "replay" }
  | { type: "dismiss" }
  /** The "ส่ง" tap: the only way a report is sent from voice mode. */
  | { type: "send_report" }
  /** "ยังก่อน". */
  | { type: "keep_draft" }
  | { type: "report_sent"; turn: number; report: Report }
  | { type: "report_failed"; turn: number };

export type Effect =
  /** `unlockAudio()`: must run inside the tap (iOS). */
  | { type: "unlock" }
  | { type: "remember_intro" }
  | { type: "prewarm" }
  | { type: "listen" }
  | { type: "stop_listen" }
  | { type: "cancel_listen" }
  /** Start the chat request for this turn (speculative during the countdown). */
  | { type: "ask"; text: string }
  | { type: "countdown" }
  /** Put this turn's question (and the reply so far) in the shared thread. */
  | { type: "commit" }
  | { type: "filler_timer" }
  | { type: "play_filler" }
  | { type: "enqueue"; lines: SpokenLine[] }
  /** Stop the player and any phrase now; pending speak requests are aborted. */
  | { type: "stop_audio" }
  | { type: "abort_chat" }
  | { type: "phrase"; name: PhraseName }
  /** POST the draft to the submit route and swap the submitted report into the thread's message. */
  | { type: "submit_report"; draftId: string; messageId: string };

export type Transition = { state: VoiceState; effects: Effect[] };

/** Fields that belong to one turn, reset when a new one starts. */
function freshTurn(state: VoiceState, turn: number): VoiceState {
  return {
    ...state,
    turn,
    ready: false,
    heard: "",
    lines: [],
    queued: 0,
    current: -1,
    committed: false,
    fillerDue: false,
    filler: "none",
    audible: false,
    streamDone: false,
    playerIdle: true,
    spokenPart: true,
    speakFailed: undefined,
    error: undefined,
    notice: undefined,
    answer: undefined,
    submit: undefined,
  };
}

/**
 * The cue for a turn whose connection is up, played before the mic opens (a spoken cue must never reach
 * the transcriber): the visit's first turn is invited with "พูดได้เลยค่ะ", a turn that had to open a
 * new connection (the user saw "connecting") says "กำลังฟังค่ะ", any other turn gets the short tone.
 */
export function cueFor(cued: boolean, warm: boolean | undefined): PhraseName {
  if (!cued) return "speak_now";
  return warm === false ? "listening" : "start";
}

export function initialVoiceState(introSeen: boolean): VoiceState {
  return freshTurn({ phase: introSeen ? "idle" : "intro", cued: false } as VoiceState, 0);
}

const ANSWERING: readonly VoicePhase[] = ["heard", "thinking", "speaking"];

function same(state: VoiceState): Transition {
  return { state, effects: [] };
}

/** Hand new lines to the player once the question counts and no filler is playing. */
function flush(state: VoiceState, effects: Effect[]): VoiceState {
  if (!state.committed || state.filler === "playing") return state;
  if (state.phase !== "thinking" && state.phase !== "speaking") return state;
  if (state.queued >= state.lines.length) return state;
  effects.push({ type: "enqueue", lines: state.lines.slice(state.queued) });
  return { ...state, queued: state.lines.length, playerIdle: false };
}

function maybeFiller(state: VoiceState, effects: Effect[]): VoiceState {
  if (state.phase !== "thinking" || !state.fillerDue) return state;
  if (state.audible || state.queued > 0 || state.filler !== "none") return state;
  effects.push({ type: "play_filler" });
  return { ...state, filler: "playing" };
}

/** The turn is over once the reply is complete and everything queued has been said. */
function settle(state: VoiceState, effects: Effect[]): VoiceState {
  if (state.phase !== "thinking" && state.phase !== "speaking") return state;
  if (!state.committed || !state.streamDone || !state.playerIdle || state.filler === "playing") return state;
  if (state.queued < state.lines.length) return state;
  const error: VoiceError | undefined = !state.spokenPart ? "unavailable" : state.speakFailed;
  if (error) {
    effects.push({ type: "phrase", name: error });
    return { ...state, phase: "error", error, current: -1 };
  }
  const next: VoiceState = {
    ...state,
    phase: "idle",
    current: -1,
    notice: state.lines.length === 0 ? "nothing_to_say" : undefined,
  };
  // A spoken report draft: ask before anything is sent. Only the "ส่ง" tap sends it.
  if (state.answer?.draft && state.lines.length > 0 && state.submit?.stage !== "sent") {
    effects.push({ type: "phrase", name: "report_confirm" });
    return { ...next, submit: { stage: "confirm" } };
  }
  return next;
}

function listenAgain(state: VoiceState, effects: Effect[]): VoiceState {
  effects.push({ type: "unlock" }, { type: "listen" });
  return { ...freshTurn(state, state.turn + 1), phase: "listening" };
}

export function transition(state: VoiceState, event: VoiceEvent): Transition {
  const effects: Effect[] = [];
  const done = (next: VoiceState): Transition => ({ state: next, effects });
  // Events from async work for an older turn are ignored.
  if ("turn" in event && event.turn !== state.turn) return same(state);

  switch (event.type) {
    case "start":
      if (state.phase !== "intro") return same(state);
      effects.push({ type: "unlock" }, { type: "remember_intro" }, { type: "prewarm" });
      return done({ ...state, phase: "warming" });

    case "warmed":
      if (state.phase !== "warming") return same(state);
      effects.push({ type: "listen" });
      return done({ ...freshTurn(state, state.turn + 1), phase: "listening" });

    case "warm_failed":
      if (state.phase !== "warming") return same(state);
      effects.push({ type: "phrase", name: event.error });
      return done({ ...state, phase: "error", error: event.error });

    case "mic":
      switch (state.phase) {
        case "intro":
          return same(state);
        case "warming":
          // The warm-up's connection is reused by this turn.
          effects.push({ type: "listen" });
          return done({ ...freshTurn(state, state.turn + 1), phase: "listening" });
        case "listening":
          if (state.ready) {
            effects.push({ type: "stop_listen" });
            return done(state);
          }
          // A spoken cue may still be playing before the mic opens.
          effects.push({ type: "cancel_listen" }, { type: "stop_audio" });
          return done({ ...freshTurn(state, state.turn + 1), phase: "idle" });
        case "heard":
        case "thinking":
        case "speaking":
          // Barge-in.
          effects.push({ type: "abort_chat" }, { type: "stop_audio" }, { type: "cancel_listen" });
          return done(listenAgain(state, effects));
        default:
          effects.push({ type: "unlock" }, { type: "stop_audio" }, { type: "listen" });
          return done({ ...freshTurn(state, state.turn + 1), phase: "listening" });
      }

    case "ready":
      if (state.phase !== "listening" || state.ready) return same(state);
      // A spoken cue plays before the mic opens (see `cueFor`); the short tone may overlap it.
      if (!event.spoken) effects.push({ type: "phrase", name: "start" });
      return done({ ...state, ready: true, cued: true });

    case "final":
      if (state.phase !== "listening") return same(state);
      effects.push({ type: "ask", text: event.text }, { type: "countdown" });
      return done({ ...state, phase: "heard", heard: event.text });

    case "listen_end":
      if (state.phase !== "listening") return same(state);
      return done({ ...state, phase: "idle" });

    case "listen_error":
      if (state.phase !== "listening") return same(state);
      if (event.error === "no_speech") {
        effects.push({ type: "phrase", name: "no_speech" });
        return done({ ...state, phase: "idle", notice: "no_speech" });
      }
      effects.push({ type: "phrase", name: event.error });
      return done({ ...state, phase: "error", error: event.error });

    case "redo":
      if (state.phase !== "heard") return same(state);
      effects.push({ type: "abort_chat" }, { type: "stop_audio" }, { type: "cancel_listen" });
      return done(listenAgain(state, effects));

    case "countdown_done": {
      if (state.phase !== "heard") return same(state);
      effects.push({ type: "commit" }, { type: "filler_timer" });
      let next: VoiceState = { ...state, phase: "thinking", committed: true };
      next = flush(next, effects);
      return done(settle(next, effects));
    }

    case "choose":
      if (state.phase !== "idle" && state.phase !== "error") return same(state);
      effects.push(
        { type: "unlock" },
        { type: "stop_audio" },
        { type: "ask", text: event.text },
        { type: "commit" },
        { type: "filler_timer" },
      );
      return done({ ...freshTurn(state, state.turn + 1), phase: "thinking", heard: event.text, committed: true });

    case "filler_due":
      if (!ANSWERING.includes(state.phase)) return same(state);
      return done(maybeFiller({ ...state, fillerDue: true }, effects));

    case "filler_done": {
      if (!ANSWERING.includes(state.phase) || state.filler !== "playing") return same(state);
      const next = flush({ ...state, filler: "done" }, effects);
      return done(settle(next, effects));
    }

    case "lines":
      if (!ANSWERING.includes(state.phase)) return same(state);
      return done(flush({ ...state, lines: event.lines }, effects));

    case "line_start":
      if (state.phase !== "thinking" && state.phase !== "speaking") return same(state);
      return done({ ...state, phase: "speaking", current: event.index, audible: true });

    case "player_idle":
      if (!ANSWERING.includes(state.phase)) return same(state);
      return done(settle({ ...state, playerIdle: true }, effects));

    case "speak_error":
      if (!ANSWERING.includes(state.phase)) return same(state);
      return done({ ...state, speakFailed: state.speakFailed ?? event.error });

    case "stream_done":
      if (!ANSWERING.includes(state.phase)) return same(state);
      return done(settle({ ...state, streamDone: true, answer: event.answer, spokenPart: event.spoken }, effects));

    case "stream_error":
      if (!ANSWERING.includes(state.phase)) return same(state);
      effects.push({ type: "stop_audio" }, { type: "phrase", name: event.error });
      return done({
        ...state,
        phase: "error",
        error: event.error,
        answer: event.answer ?? state.answer,
        lines: state.lines.slice(0, state.current + 1),
        current: -1,
      });

    case "stop":
      switch (state.phase) {
        case "listening":
          effects.push({ type: "cancel_listen" }, { type: "stop_audio" });
          return done({ ...freshTurn(state, state.turn + 1), phase: "idle" });
        case "heard":
          // The question never counted: forget it and anything its reply already sent.
          effects.push({ type: "abort_chat" }, { type: "stop_audio" });
          return done({ ...freshTurn(state, state.turn + 1), phase: "idle" });
        case "thinking":
        case "speaking":
          effects.push({ type: "abort_chat" }, { type: "stop_audio" });
          return done({
            ...state,
            turn: state.turn + 1,
            phase: "idle",
            lines: state.lines.slice(0, state.current + 1),
            current: -1,
          });
        default:
          return same(state);
      }

    case "replay": {
      if ((state.phase !== "idle" && state.phase !== "error") || state.lines.length === 0) return same(state);
      effects.push({ type: "unlock" }, { type: "stop_audio" }, { type: "enqueue", lines: state.lines });
      return done({
        ...freshTurn(state, state.turn + 1),
        phase: "speaking",
        heard: state.heard,
        answer: state.answer,
        // A report already sent stays sent: the replay does not ask again.
        submit: state.submit?.stage === "sent" ? state.submit : undefined,
        lines: state.lines,
        queued: state.lines.length,
        committed: true,
        streamDone: true,
        playerIdle: false,
        filler: "done",
      });
    }

    case "dismiss":
      if (state.phase !== "error") return same(state);
      return done({ ...state, phase: "idle", error: undefined });

    case "send_report": {
      const draft = state.answer?.draft;
      if (state.phase !== "idle" || !draft || !state.answer) return same(state);
      if (state.submit?.stage !== "confirm" && state.submit?.stage !== "failed") return same(state);
      effects.push({ type: "stop_audio" }, { type: "submit_report", draftId: draft.report_id, messageId: state.answer.id });
      return done({ ...state, submit: { stage: "sending" } });
    }

    case "keep_draft":
      if (state.submit?.stage !== "confirm" && state.submit?.stage !== "failed") return same(state);
      effects.push({ type: "stop_audio" });
      return done({ ...state, submit: { stage: "declined" } });

    case "report_sent":
      if (state.submit?.stage !== "sending") return same(state);
      effects.push({ type: "phrase", name: "report_sent" });
      return done({ ...state, submit: { stage: "sent", report: event.report } });

    case "report_failed":
      if (state.submit?.stage !== "sending") return same(state);
      effects.push({ type: "phrase", name: "report_failed" });
      return done({ ...state, submit: { stage: "failed" } });
  }
}
