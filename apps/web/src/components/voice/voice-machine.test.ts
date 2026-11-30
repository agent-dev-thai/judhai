import { describe, expect, it } from "vitest";

import type { Report, SpokenLine } from "@/lib/chat-types";

import {
  type AnswerInfo,
  type Effect,
  cueFor,
  initialVoiceState,
  transition,
  type VoiceEvent,
  type VoiceState,
} from "./voice-machine";

const line = (text: string, kind: SpokenLine["kind"] = "body"): SpokenLine => ({ text, sig: `sig-${text}`, kind });
const L1 = line("บรรทัดหนึ่งค่ะ");
const L2 = line("บรรทัดสองค่ะ");
const CLOSING = line("ข้อมูลจากกรมการปกครองค่ะ", "closing");
const ANSWER: AnswerInfo = { id: "M-1", written: "คำตอบเต็ม", report: false, choices: [] };

/** Runs events from a state and returns the final state and every effect, in order. */
function run(state: VoiceState, ...events: VoiceEvent[]) {
  const effects: Effect[] = [];
  for (const event of events) {
    const next = transition(state, event);
    state = next.state;
    effects.push(...next.effects);
  }
  return { state, effects };
}

const types = (effects: Effect[]) => effects.map((effect) => effect.type);

/** Idle, with the intro already dismissed. */
const idle = () => initialVoiceState(true);

/** Listening and ready on turn `turn`. */
function listening() {
  const { state } = run(idle(), { type: "mic" });
  return run(state, { type: "ready", turn: state.turn }).state;
}

/** Heard a question; the countdown is running and the chat request is out. */
function heard(text = "ต่อบัตรประชาชนที่ไหน") {
  const state = listening();
  return run(state, { type: "final", turn: state.turn, text }).state;
}

/** The countdown ended: committed and thinking. */
function thinking() {
  const state = heard();
  return run(state, { type: "countdown_done", turn: state.turn }).state;
}

describe("start and intro", () => {
  it("shows the intro on first use and idle once dismissed", () => {
    expect(initialVoiceState(false).phase).toBe("intro");
    expect(initialVoiceState(true).phase).toBe("idle");
  });

  it("the start tap unlocks audio first, then warms the listener", () => {
    const { state, effects } = run(initialVoiceState(false), { type: "start" });
    expect(state.phase).toBe("warming");
    expect(types(effects)).toEqual(["unlock", "remember_intro", "prewarm"]);
  });

  it("listens as soon as the listener is warm", () => {
    const { state, effects } = run(initialVoiceState(false), { type: "start" }, { type: "warmed" });
    expect(state.phase).toBe("listening");
    expect(state.ready).toBe(false);
    expect(types(effects)).toContain("listen");
  });

  it("a mic tap while warming listens on the same connection and the late warm-up does nothing", () => {
    const tapped = run(initialVoiceState(false), { type: "start" }, { type: "mic" });
    expect(tapped.state.phase).toBe("listening");
    expect(types(tapped.effects).filter((type) => type === "listen")).toHaveLength(1);
    const late = run(tapped.state, { type: "warmed" });
    expect(late.effects).toEqual([]);
    expect(late.state).toEqual(tapped.state);
  });

  it("a failed warm-up shows the error and says it", () => {
    const { state, effects } = run(initialVoiceState(false), { type: "start" }, { type: "warm_failed", error: "permission" });
    expect(state.phase).toBe("error");
    expect(state.error).toBe("permission");
    expect(effects.at(-1)).toEqual({ type: "phrase", name: "permission" });
  });

  it("ignores the mic on the intro screen", () => {
    const { state, effects } = run(initialVoiceState(false), { type: "mic" });
    expect(state.phase).toBe("intro");
    expect(effects).toEqual([]);
  });
});

describe("listening", () => {
  it("a mic tap from idle unlocks audio and listens on a new turn, not yet ready", () => {
    const before = idle();
    const { state, effects } = run(before, { type: "mic" });
    expect(state.phase).toBe("listening");
    expect(state.ready).toBe(false);
    expect(state.turn).toBe(before.turn + 1);
    expect(types(effects)).toEqual(["unlock", "stop_audio", "listen"]);
  });

  it("the cue: the visit's first turn is invited with พูดได้เลยค่ะ, a reconnected turn says กำลังฟังค่ะ, others get the tone", () => {
    expect(cueFor(false, true)).toBe("speak_now");
    expect(cueFor(false, false)).toBe("speak_now");
    expect(cueFor(true, false)).toBe("listening");
    expect(cueFor(true, true)).toBe("start");
    expect(cueFor(true, undefined)).toBe("start");
  });

  it("is ready only when the listener says so (the mic is open); a spoken cue already played, so no sound then", () => {
    const { state } = run(idle(), { type: "mic" });
    const next = run(state, { type: "ready", turn: state.turn, spoken: true });
    expect(next.state.ready).toBe(true);
    expect(next.state.cued).toBe(true);
    expect(next.effects).toEqual([]);
  });

  it("ready without a spoken cue plays the short tone (it may overlap the open mic)", () => {
    const { state } = run(idle(), { type: "mic" });
    const next = run(state, { type: "ready", turn: state.turn });
    expect(next.effects).toEqual([{ type: "phrase", name: "start" }]);
    expect(next.state.cued).toBe(true);
  });

  it("a second tap while ready stops listening so the words so far are transcribed", () => {
    const { state, effects } = run(listening(), { type: "mic" });
    expect(state.phase).toBe("listening");
    expect(types(effects)).toEqual(["stop_listen"]);
  });

  it("a tap while still connecting cancels and goes back to idle", () => {
    const { state: connecting } = run(idle(), { type: "mic" });
    const { state, effects } = run(connecting, { type: "mic" });
    expect(state.phase).toBe("idle");
    // A cue still playing stops too.
    expect(types(effects)).toEqual(["cancel_listen", "stop_audio"]);
  });

  it("the end of a turn with no text returns to idle", () => {
    const state = listening();
    expect(run(state, { type: "listen_end", turn: state.turn }).state.phase).toBe("idle");
  });

  it("silence returns to idle with the no-speech notice, spoken", () => {
    const state = listening();
    const { state: next, effects } = run(state, { type: "listen_error", turn: state.turn, error: "no_speech" });
    expect(next.phase).toBe("idle");
    expect(next.notice).toBe("no_speech");
    expect(effects).toEqual([{ type: "phrase", name: "no_speech" }]);
  });

  it.each(["permission", "offline", "rate_limited", "unavailable"] as const)("%s is an error state, shown and spoken", (error) => {
    const state = listening();
    const { state: next, effects } = run(state, { type: "listen_error", turn: state.turn, error });
    expect(next.phase).toBe("error");
    expect(next.error).toBe(error);
    expect(effects).toEqual([{ type: "phrase", name: error }]);
  });

  it("a final text shows what was heard, asks at once and starts the countdown", () => {
    const state = listening();
    const { state: next, effects } = run(state, { type: "final", turn: state.turn, text: "ทะเบียนบ้าน" });
    expect(next.phase).toBe("heard");
    expect(next.heard).toBe("ทะเบียนบ้าน");
    expect(next.committed).toBe(false);
    expect(effects).toEqual([{ type: "ask", text: "ทะเบียนบ้าน" }, { type: "countdown" }]);
  });

  it("the end event after a final text does not leave the heard state", () => {
    const state = heard();
    expect(run(state, { type: "listen_end", turn: state.turn }).state.phase).toBe("heard");
  });
});

describe("heard: countdown", () => {
  it("ends in thinking, saves the question and starts the filler timer", () => {
    const state = heard();
    const { state: next, effects } = run(state, { type: "countdown_done", turn: state.turn });
    expect(next.phase).toBe("thinking");
    expect(next.committed).toBe(true);
    expect(types(effects)).toEqual(["commit", "filler_timer"]);
  });

  it("holds lines that arrive during the countdown and speaks them after it", () => {
    const state = heard();
    const during = run(state, { type: "lines", turn: state.turn, lines: [L1] });
    expect(types(during.effects)).not.toContain("enqueue");
    const after = run(during.state, { type: "countdown_done", turn: state.turn });
    expect(after.effects).toContainEqual({ type: "enqueue", lines: [L1] });
  });

  it("พูดใหม่ aborts the request and listens again; nothing from it is spoken or saved", () => {
    const state = heard();
    const old = state.turn;
    const redo = run(state, { type: "redo" });
    expect(redo.state.phase).toBe("listening");
    expect(redo.state.turn).toBe(old + 1);
    expect(types(redo.effects)).toEqual(["abort_chat", "stop_audio", "cancel_listen", "unlock", "listen"]);
    // Late events from the aborted request change nothing and cause nothing.
    const late = run(
      redo.state,
      { type: "lines", turn: old, lines: [L1] },
      { type: "countdown_done", turn: old },
      { type: "stream_done", turn: old, answer: ANSWER, spoken: true },
    );
    expect(late.effects).toEqual([]);
    expect(late.state).toEqual(redo.state);
  });

  it("Escape during the countdown aborts it and saves nothing", () => {
    const state = heard();
    const { state: next, effects } = run(state, { type: "stop" });
    expect(next.phase).toBe("idle");
    expect(types(effects)).not.toContain("commit");
    expect(types(effects)).toEqual(expect.arrayContaining(["abort_chat", "stop_audio"]));
  });

  it("Escape during the countdown forgets the aborted question and any reply that already arrived", () => {
    const state = heard("ผิดคำถาม");
    const withReply = run(
      state,
      { type: "lines", turn: state.turn, lines: [L1] },
      { type: "stream_done", turn: state.turn, answer: { ...ANSWER, report: true, choices: ["แจ้งปัญหา"] }, spoken: true },
    ).state;
    const { state: next } = run(withReply, { type: "stop" });
    expect(next.phase).toBe("idle");
    expect(next.turn).toBe(state.turn + 1);
    expect(next.heard).toBe("");
    expect(next.answer).toBeUndefined();
    expect(next.lines).toEqual([]);
  });

  it("a reply that finishes during the countdown is spoken after it", () => {
    const state = heard();
    const { state: next, effects } = run(
      state,
      { type: "lines", turn: state.turn, lines: [L1] },
      { type: "stream_done", turn: state.turn, answer: ANSWER, spoken: true },
      { type: "countdown_done", turn: state.turn },
      { type: "line_start", turn: state.turn, index: 0 },
      { type: "player_idle", turn: state.turn },
    );
    expect(effects).toContainEqual({ type: "enqueue", lines: [L1] });
    expect(next.phase).toBe("idle");
  });
});

describe("thinking: filler", () => {
  it("plays the filler 1.5 s after the countdown when nothing is audible yet", () => {
    // Measured 2026-11-26: the server's "answer is coming" signal can take 6 s or more after a
    // no-hit retrieval, so the filler does not wait for it.
    const state = thinking();
    const { state: next, effects } = run(state, { type: "filler_due", turn: state.turn });
    expect(next.filler).toBe("playing");
    expect(effects).toEqual([{ type: "play_filler" }]);
  });

  it("no filler before the countdown has ended", () => {
    const state = heard();
    expect(run(state, { type: "filler_due", turn: state.turn }).effects).toEqual([]);
  });

  it("no filler once the answer is already playing", () => {
    const state = thinking();
    const { effects } = run(
      state,
      { type: "lines", turn: state.turn, lines: [L1] },
      { type: "line_start", turn: state.turn, index: 0 },
      { type: "filler_due", turn: state.turn },
    );
    expect(types(effects)).not.toContain("play_filler");
  });

  it("lines wait for the filler to finish, then play", () => {
    const state = thinking();
    const playing = run(state, { type: "filler_due", turn: state.turn }).state;
    const during = run(playing, { type: "lines", turn: state.turn, lines: [L1] });
    expect(types(during.effects)).not.toContain("enqueue");
    const after = run(during.state, { type: "filler_done", turn: state.turn });
    expect(after.effects).toEqual([{ type: "enqueue", lines: [L1] }]);
  });

  it("plays the filler at most once", () => {
    const state = thinking();
    const { effects } = run(
      state,
      { type: "filler_due", turn: state.turn },
      { type: "filler_done", turn: state.turn },
      { type: "filler_due", turn: state.turn },
    );
    expect(types(effects).filter((type) => type === "play_filler")).toHaveLength(1);
  });
});

describe("speaking", () => {
  it("speaks each new line once, in order, and shows the current one", () => {
    const state = thinking();
    const { state: next, effects } = run(
      state,
      { type: "lines", turn: state.turn, lines: [L1] },
      { type: "lines", turn: state.turn, lines: [L1, L2] },
      { type: "line_start", turn: state.turn, index: 0 },
    );
    expect(effects.filter((effect) => effect.type === "enqueue")).toEqual([
      { type: "enqueue", lines: [L1] },
      { type: "enqueue", lines: [L2] },
    ]);
    expect(next.phase).toBe("speaking");
    expect(next.current).toBe(0);
    expect(run(next, { type: "line_start", turn: state.turn, index: 1 }).state.current).toBe(1);
  });

  it("idle between sentences is not the end while the reply is still streaming", () => {
    const state = thinking();
    const { state: next } = run(
      state,
      { type: "lines", turn: state.turn, lines: [L1] },
      { type: "line_start", turn: state.turn, index: 0 },
      { type: "player_idle", turn: state.turn },
    );
    expect(next.phase).toBe("speaking");
    const more = run(next, { type: "lines", turn: state.turn, lines: [L1, CLOSING] });
    expect(more.effects).toEqual([{ type: "enqueue", lines: [CLOSING] }]);
  });

  it("ends in idle when the stream is done and everything was said", () => {
    const state = thinking();
    const { state: next } = run(
      state,
      { type: "lines", turn: state.turn, lines: [L1, CLOSING] },
      { type: "line_start", turn: state.turn, index: 0 },
      { type: "stream_done", turn: state.turn, answer: ANSWER, spoken: true },
      { type: "line_start", turn: state.turn, index: 1 },
      { type: "player_idle", turn: state.turn },
    );
    expect(next.phase).toBe("idle");
    expect(next.answer).toEqual(ANSWER);
    expect(next.lines).toEqual([L1, CLOSING]);
  });

  it("ends when the player went idle before the stream finished", () => {
    const state = thinking();
    const { state: next } = run(
      state,
      { type: "lines", turn: state.turn, lines: [L1] },
      { type: "line_start", turn: state.turn, index: 0 },
      { type: "player_idle", turn: state.turn },
      { type: "stream_done", turn: state.turn, answer: ANSWER, spoken: true },
    );
    expect(next.phase).toBe("idle");
  });

  it("barge-in stops playback, aborts the stream and listens; stale audio events are ignored", () => {
    const state = thinking();
    const speaking = run(state, { type: "lines", turn: state.turn, lines: [L1, L2] }, { type: "line_start", turn: state.turn, index: 0 }).state;
    const { state: next, effects } = run(speaking, { type: "mic" });
    expect(next.phase).toBe("listening");
    expect(next.turn).toBe(state.turn + 1);
    expect(types(effects)).toEqual(["abort_chat", "stop_audio", "cancel_listen", "unlock", "listen"]);
    const late = run(next, { type: "line_start", turn: state.turn, index: 1 }, { type: "player_idle", turn: state.turn });
    expect(late.state).toEqual(next);
    expect(late.effects).toEqual([]);
  });

  it("barge-in while thinking also aborts and listens", () => {
    const { state, effects } = run(thinking(), { type: "mic" });
    expect(state.phase).toBe("listening");
    expect(types(effects)).toEqual(["abort_chat", "stop_audio", "cancel_listen", "unlock", "listen"]);
  });

  it("Escape stops playback and keeps only the lines already said", () => {
    const state = thinking();
    const speaking = run(state, { type: "lines", turn: state.turn, lines: [L1, L2] }, { type: "line_start", turn: state.turn, index: 0 }).state;
    const { state: next, effects } = run(speaking, { type: "stop" });
    expect(next.phase).toBe("idle");
    expect(next.lines).toEqual([L1]);
    expect(types(effects)).toEqual(["abort_chat", "stop_audio"]);
  });

  it("Escape while listening cancels the turn (and a cue still playing)", () => {
    const { state, effects } = run(listening(), { type: "stop" });
    expect(state.phase).toBe("idle");
    expect(types(effects)).toEqual(["cancel_listen", "stop_audio"]);
  });

  it("Escape in idle does nothing", () => {
    expect(run(idle(), { type: "stop" }).effects).toEqual([]);
  });
});

describe("replies with nothing to say, and errors", () => {
  it("a reply with an empty spoken part ends with the written answer shown", () => {
    const state = thinking();
    const { state: next } = run(state, { type: "stream_done", turn: state.turn, answer: ANSWER, spoken: true });
    expect(next.phase).toBe("idle");
    expect(next.notice).toBe("nothing_to_say");
    expect(next.answer).toEqual(ANSWER);
  });

  it("a reply with no spoken part at all is 'unavailable' with the written answer", () => {
    const state = thinking();
    const { state: next, effects } = run(state, { type: "stream_done", turn: state.turn, answer: ANSWER, spoken: false });
    expect(next.phase).toBe("error");
    expect(next.error).toBe("unavailable");
    expect(next.answer).toEqual(ANSWER);
    expect(effects).toContainEqual({ type: "phrase", name: "unavailable" });
  });

  it("speech that could not be played ends as 'unavailable' with the written answer", () => {
    const state = thinking();
    const { state: next } = run(
      state,
      { type: "lines", turn: state.turn, lines: [L1] },
      { type: "speak_error", turn: state.turn, error: "unavailable" },
      { type: "player_idle", turn: state.turn },
      { type: "stream_done", turn: state.turn, answer: ANSWER, spoken: true },
    );
    expect(next.phase).toBe("error");
    expect(next.error).toBe("unavailable");
  });

  it.each(["offline", "rate_limited", "unavailable"] as const)("a %s stream error ends speech at once and shows the error", (error) => {
    const state = thinking();
    const speaking = run(state, { type: "lines", turn: state.turn, lines: [L1, L2] }, { type: "line_start", turn: state.turn, index: 0 }).state;
    const { state: next, effects } = run(speaking, { type: "stream_error", turn: state.turn, error });
    expect(next.phase).toBe("error");
    expect(next.error).toBe(error);
    expect(types(effects)).toEqual(["stop_audio", "phrase"]);
    // Nothing more is spoken for that turn.
    const late = run(next, { type: "lines", turn: state.turn, lines: [L1, L2, CLOSING] });
    expect(late.effects).toEqual([]);
  });

  it("a stream error during the countdown is shown and nothing is saved", () => {
    const state = heard();
    const { state: next, effects } = run(state, { type: "stream_error", turn: state.turn, error: "offline" });
    expect(next.phase).toBe("error");
    expect(types(effects)).not.toContain("commit");
    expect(run(next, { type: "countdown_done", turn: state.turn }).effects).toEqual([]);
  });

  it("the error action listens again; dismiss goes to idle", () => {
    const state = listening();
    const failed = run(state, { type: "listen_error", turn: state.turn, error: "offline" }).state;
    expect(run(failed, { type: "mic" }).state.phase).toBe("listening");
    expect(run(failed, { type: "dismiss" }).state.phase).toBe("idle");
  });
});

describe("replay and choices", () => {
  function answered() {
    const state = thinking();
    return run(
      state,
      { type: "lines", turn: state.turn, lines: [L1, CLOSING] },
      { type: "line_start", turn: state.turn, index: 0 },
      { type: "line_start", turn: state.turn, index: 1 },
      { type: "stream_done", turn: state.turn, answer: ANSWER, spoken: true },
      { type: "player_idle", turn: state.turn },
    ).state;
  }

  it("ฟังอีกครั้ง speaks every line of the last answer again on a new turn", () => {
    const state = answered();
    const { state: next, effects } = run(state, { type: "replay" });
    expect(next.phase).toBe("speaking");
    expect(next.turn).toBe(state.turn + 1);
    expect(effects).toEqual([{ type: "unlock" }, { type: "stop_audio" }, { type: "enqueue", lines: [L1, CLOSING] }]);
    const done = run(next, { type: "line_start", turn: next.turn, index: 0 }, { type: "player_idle", turn: next.turn });
    expect(done.state.phase).toBe("idle");
  });

  it("replay does nothing without an answer", () => {
    expect(run(idle(), { type: "replay" }).effects).toEqual([]);
  });

  it("a tapped choice is asked straight away, saved, and thinking", () => {
    const { state, effects } = run(idle(), { type: "choose", text: "แจ้งปัญหา" });
    expect(state.phase).toBe("thinking");
    expect(state.heard).toBe("แจ้งปัญหา");
    expect(types(effects)).toEqual(["unlock", "stop_audio", "ask", "commit", "filler_timer"]);
  });
});

describe("report by voice", () => {
  const DRAFT: Report = {
    report_id: "R-DRAFT001",
    status: "draft",
    district: { slug: "bangna", name: "บางนา" },
    created_at: "2026-11-26T10:00:00+07:00",
    is_mock: true,
    cases: [],
  };
  const SENT: Report = { ...DRAFT, report_id: "R-SENT0001", status: "submitted" };
  const REPORT_ANSWER: AnswerInfo = { id: "M-report", written: "", report: true, draft: DRAFT, choices: [] };
  const REPORT_LINES = [line("ร่างเรื่องแจ้งปัญหาในเขตบางนาให้แล้วค่ะ"), line("นี่เป็นการจำลอง ยังไม่ส่งถึงหน่วยงานจริง ตรวจดูแล้วกดส่งบนหน้าจอได้เลยค่ะ")];

  /** The draft's spoken template was said to the end. */
  function drafted() {
    const state = thinking();
    return run(
      state,
      { type: "lines", turn: state.turn, lines: REPORT_LINES },
      { type: "line_start", turn: state.turn, index: 0 },
      { type: "line_start", turn: state.turn, index: 1 },
      { type: "stream_done", turn: state.turn, answer: REPORT_ANSWER, spoken: true },
      { type: "player_idle", turn: state.turn },
    );
  }

  it("after the draft is spoken, asks ส่งเรื่องเลยไหมคะ and sends nothing", () => {
    const { state, effects } = drafted();
    expect(state.phase).toBe("idle");
    expect(state.submit).toEqual({ stage: "confirm" });
    expect(effects.at(-1)).toEqual({ type: "phrase", name: "report_confirm" });
    expect(types(effects)).not.toContain("submit_report");
  });

  it("does not ask while the draft is still being spoken", () => {
    const state = thinking();
    const { state: next, effects } = run(
      state,
      { type: "lines", turn: state.turn, lines: REPORT_LINES },
      { type: "stream_done", turn: state.turn, answer: REPORT_ANSWER, spoken: true },
      { type: "line_start", turn: state.turn, index: 0 },
    );
    expect(next.submit).toBeUndefined();
    expect(effects).not.toContainEqual({ type: "phrase", name: "report_confirm" });
  });

  it("a reply without a draft is never asked about", () => {
    const state = thinking();
    const { state: next } = run(
      state,
      { type: "lines", turn: state.turn, lines: [L1] },
      { type: "line_start", turn: state.turn, index: 0 },
      { type: "stream_done", turn: state.turn, answer: ANSWER, spoken: true },
      { type: "player_idle", turn: state.turn },
    );
    expect(next.submit).toBeUndefined();
  });

  it("ส่ง sends the draft of this answer, once; a second tap while sending does nothing", () => {
    const { state } = drafted();
    const tapped = run(state, { type: "send_report" });
    expect(tapped.state.submit).toEqual({ stage: "sending" });
    expect(tapped.effects).toEqual([
      { type: "stop_audio" },
      { type: "submit_report", draftId: "R-DRAFT001", messageId: "M-report" },
    ]);
    expect(run(tapped.state, { type: "send_report" }).effects).toEqual([]);
  });

  it("nothing is sent without the confirmation: ส่ง before it, or with no draft, does nothing", () => {
    expect(run(idle(), { type: "send_report" }).effects).toEqual([]);
    const state = thinking();
    const speaking = run(
      state,
      { type: "lines", turn: state.turn, lines: REPORT_LINES },
      { type: "stream_done", turn: state.turn, answer: REPORT_ANSWER, spoken: true },
      { type: "line_start", turn: state.turn, index: 0 },
    ).state;
    expect(run(speaking, { type: "send_report" }).effects).toEqual([]);
  });

  it("sent: says so and keeps the submitted report; a replay does not ask again", () => {
    const { state } = drafted();
    const sending = run(state, { type: "send_report" }).state;
    const sent = run(sending, { type: "report_sent", turn: sending.turn, report: SENT });
    expect(sent.state.submit).toEqual({ stage: "sent", report: SENT });
    expect(sent.effects).toEqual([{ type: "phrase", name: "report_sent" }]);
    const replayed = run(sent.state, { type: "replay" });
    const again = run(replayed.state, { type: "line_start", turn: replayed.state.turn, index: 0 }, { type: "player_idle", turn: replayed.state.turn });
    expect(again.state.submit).toEqual({ stage: "sent", report: SENT });
    expect(again.effects).not.toContainEqual({ type: "phrase", name: "report_confirm" });
  });

  it("failed: says so and lets ส่ง try again", () => {
    const { state } = drafted();
    const sending = run(state, { type: "send_report" }).state;
    const failed = run(sending, { type: "report_failed", turn: sending.turn });
    expect(failed.state.submit).toEqual({ stage: "failed" });
    expect(failed.effects).toEqual([{ type: "phrase", name: "report_failed" }]);
    expect(types(run(failed.state, { type: "send_report" }).effects)).toContain("submit_report");
  });

  it("ยังก่อน keeps the draft unsent and stops the question", () => {
    const { state } = drafted();
    const { state: next, effects } = run(state, { type: "keep_draft" });
    expect(next.submit).toEqual({ stage: "declined" });
    expect(effects).toEqual([{ type: "stop_audio" }]);
    expect(run(next, { type: "send_report" }).effects).toEqual([]);
  });

  it("a result for a turn the user already left changes nothing", () => {
    const { state } = drafted();
    const sending = run(state, { type: "send_report" }).state;
    const listeningAgain = run(sending, { type: "mic" }).state;
    expect(listeningAgain.submit).toBeUndefined();
    expect(run(listeningAgain, { type: "report_sent", turn: sending.turn, report: SENT }).effects).toEqual([]);
  });
});
