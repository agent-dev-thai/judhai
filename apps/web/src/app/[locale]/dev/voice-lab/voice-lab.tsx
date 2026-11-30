"use client";

/**
 * Development-only voice lab: realtime listening → /api/chat (voice mode) → the server's signed
 * `data-spoken` lines → /api/voice/speak, with the time of each leg. The lab never splits or signs
 * the written answer itself: what it speaks is exactly what the voice mode will speak.
 */
import { readUIMessageStream } from "ai";
import { MicIcon, SquareIcon } from "lucide-react";
import { useEffect, useRef, useState } from "react";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import { createChatTransport } from "@/lib/chat-transport";
import type { ChatMessage, SpokenLine } from "@/lib/chat-types";
import { createPcmPlayer, unlockAudio, type PcmPlayer, type Voice } from "@/lib/voice/pcm-player";
import {
  createListener,
  type ListenErrorKind,
  type Listener,
  type ListeningSession,
} from "@/lib/voice/realtime-stt";

type Phase = "idle" | "connecting" | "listening" | "transcribing" | "thinking" | "speaking";

type Marks = {
  speechEnd?: number;
  final?: number;
  asked?: number;
  /** The empty `data-spoken` part: the server has retrieved and an answer is on its way. */
  signal?: number;
  firstToken?: number;
  firstSentence?: number;
  firstAudio?: number;
  /** Tap → the mic reaches the transcriber, and whether the connection was already open. */
  readyMs?: number;
  warm?: boolean;
};

type Line = { text: string; voice?: Voice; error?: string };

const PHASE_LABEL: Record<Phase, string> = {
  idle: "แตะแล้วพูดได้เลย",
  connecting: "กำลังเชื่อมต่อ…",
  listening: "พูดได้เลย",
  transcribing: "กำลังถอดเสียง…",
  thinking: "กำลังหาคำตอบ…",
  speaking: "กำลังพูด · แตะไมค์เพื่อพูดแทรก",
};

const ERROR_LABEL: Record<ListenErrorKind, string> = {
  permission: "ไม่ได้รับอนุญาตให้ใช้ไมค์",
  no_speech: "ไม่ได้ยินเสียงค่ะ ลองแตะแล้วพูดใหม่นะคะ",
  network: "เชื่อมต่อไม่ได้ (network)",
  unavailable: "บริการฟังเสียงใช้ไม่ได้ตอนนี้",
  rate_limited: "ขอใช้บ่อยเกินไป รอสักครู่",
};

function ms(from?: number, to?: number): string {
  return from !== undefined && to !== undefined ? `${Math.round(to - from)} ms` : "—";
}

const INTENT_OPTIONS = ["ถามเรื่องบริการ", "แจ้งปัญหา", "ติดตามเรื่อง"];
const NOTHING_TO_SAY = "คำตอบนี้ไม่มีข้อความที่อ่านออกเสียงได้";

/** The reply's `data-spoken` part, if it has arrived. */
function spokenPart(message: ChatMessage) {
  const part = message.parts.find((item) => item.type === "data-spoken");
  return part?.type === "data-spoken" ? part.data : undefined;
}

/** Lines of the reply's spoken part not yet handed to the player. Lines are only ever appended. */
export function newSpokenLines(message: ChatMessage, already: number): SpokenLine[] {
  return spokenPart(message)?.lines.slice(already) ?? [];
}

/** The written reply to read along: official text, then guidance, or the clarifying question. */
export function writtenText(message: ChatMessage): string {
  const text = message.parts.map((part) => (part.type === "text" ? part.text : "")).join("");
  const guidance = message.parts.map((part) => (part.type === "data-guidance" ? part.data.text : "")).join("");
  const written = [text, guidance].filter((part) => part.trim()).join("\n\n");
  if (written) return written;
  const clarify = message.parts.find((part) => part.type === "data-clarify");
  return clarify?.type === "data-clarify" ? (clarify.data.question ?? "") : "";
}

export type ReplyChoices = { options: string[]; listen: boolean };

/** After a clarifying question: chips to tap, and whether to listen again by itself (a district). */
export function replyChoices(message: ChatMessage | undefined): ReplyChoices | undefined {
  for (const part of message?.parts ?? []) {
    if (part.type !== "data-clarify") continue;
    const options = (part.data.options ?? []).map((option) => (typeof option === "string" ? option : option.label));
    if (part.data.kind === "intent") return { options: options.length ? options : INTENT_OPTIONS, listen: false };
    if (part.data.kind === "district") return { options: [], listen: true };
    return { options, listen: options.length === 0 };
  }
  return undefined;
}

export function VoiceLab() {
  const [phase, setPhase] = useState<Phase>("idle");
  const [level, setLevel] = useState(0);
  const [heard, setHeard] = useState("");
  const [answer, setAnswer] = useState("");
  const [lines, setLines] = useState<Line[]>([]);
  const [marks, setMarks] = useState<Marks>({});
  const [error, setError] = useState("");
  const [provider, setProvider] = useState<"auto" | "openai">("auto");
  const [speed, setSpeed] = useState(0.85);
  const [inFlight, setInFlight] = useState(1);
  const [typed, setTyped] = useState("");
  const [choices, setChoices] = useState<string[]>([]);

  const session = useRef<ListeningSession | null>(null);
  /** One warm transcription connection for the page, opened on the first tap or by prewarm. */
  const listener = useRef<Listener | null>(null);
  const player = useRef<PcmPlayer | null>(null);
  const chat = useRef<AbortController | null>(null);
  const turn = useRef(0);
  const history = useRef<ChatMessage[]>([]);
  const threadId = useRef<string | null>(null);
  const marksRef = useRef<Marks>({});
  /** Listen again by itself once the current line is spoken (a district question). */
  const listenAfter = useRef(false);

  function mark(update: Partial<Marks>) {
    marksRef.current = { ...marksRef.current, ...update };
    setMarks(marksRef.current);
  }

  // Level meter while listening.
  useEffect(() => {
    if (phase !== "listening" && phase !== "connecting") return;
    let frame = requestAnimationFrame(function tick() {
      setLevel(session.current?.level() ?? 0);
      frame = requestAnimationFrame(tick);
    });
    return () => {
      cancelAnimationFrame(frame);
      setLevel(0);
    };
  }, [phase]);

  useEffect(
    () => () => {
      session.current?.cancel();
      listener.current?.close();
      player.current?.stop();
      chat.current?.abort();
    },
    [],
  );

  /** Barge-in: silence the answer, drop its pending speech and the chat stream, stop listening. */
  function stopAll() {
    turn.current += 1;
    chat.current?.abort();
    chat.current = null;
    player.current?.stop();
    session.current?.cancel();
    session.current = null;
  }

  async function ask(question: string, ctx: AudioContext, keepMarks: Partial<Marks>) {
    const id = ++turn.current;
    const current = () => turn.current === id;
    marksRef.current = { ...keepMarks, asked: performance.now() };
    setMarks(marksRef.current);
    setAnswer("");
    setLines([]);
    setChoices([]);
    setError("");
    setPhase("thinking");
    listenAfter.current = false;

    player.current?.stop();
    const speaker = createPcmPlayer(ctx, { maxInFlight: inFlight, voice: provider === "openai" ? "openai" : undefined });
    player.current = speaker;
    let streamDone = false;
    let spoken = 0;
    let playerIdle = true;
    /** Everything is said: listen again by itself if the reply asked for a district. */
    const endTurn = () => {
      setPhase("idle");
      if (listenAfter.current) {
        listenAfter.current = false;
        listen(Promise.resolve(ctx));
      }
    };
    speaker.onLineStart((line, info) => {
      if (!current()) return;
      if (marksRef.current.firstAudio === undefined) mark({ firstAudio: performance.now() });
      setPhase("speaking");
      setLines((all) => all.map((item) => (item.text === line.text && !item.voice ? { ...item, voice: info.voice } : item)));
    });
    speaker.onError((line, kind) => {
      if (!current()) return;
      setLines((all) => all.map((item) => (item.text === line.text ? { ...item, error: kind } : item)));
    });
    speaker.onIdle(() => {
      playerIdle = true;
      if (current() && streamDone) endTurn();
    });

    const speak = (line: SpokenLine) => {
      spoken += 1;
      playerIdle = false;
      if (marksRef.current.firstSentence === undefined) mark({ firstSentence: performance.now() });
      setLines((all) => [...all, { text: line.text }]);
      speaker.enqueue(line, speed);
    };

    const user: ChatMessage = { id: crypto.randomUUID(), role: "user", parts: [{ type: "text", text: question }] };
    const controller = new AbortController();
    chat.current = controller;
    threadId.current ??= crypto.randomUUID();
    const transport = createChatTransport(() => ({ locale: "th", threadId: threadId.current!, context: {}, voice: true }));
    let last: ChatMessage | undefined;
    try {
      const chunks = await transport.sendMessages({
        trigger: "submit-message",
        chatId: "voice-lab",
        messageId: undefined,
        messages: [...history.current, user],
        abortSignal: controller.signal,
      });
      for await (const message of readUIMessageStream<ChatMessage>({ stream: chunks, terminateOnError: true })) {
        if (!current()) return;
        last = message;
        if (spokenPart(message) && marksRef.current.signal === undefined) mark({ signal: performance.now() });
        const written = writtenText(message);
        const fresh = newSpokenLines(message, spoken);
        if ((written.trim() || fresh.length) && marksRef.current.firstToken === undefined) mark({ firstToken: performance.now() });
        setAnswer(written);
        for (const line of fresh) speak(line);
      }
    } catch (caught) {
      if (!current()) return;
      setError(`แชตล้มเหลว: ${caught instanceof Error ? caught.name : "unknown"}`);
    }
    if (!current()) return;
    const reply = replyChoices(last);
    if (reply) {
      setChoices(reply.options);
      listenAfter.current = reply.listen;
    }
    if (spoken === 0 && last) setAnswer((now) => now || NOTHING_TO_SAY);
    if (last) history.current = [...history.current, user, last].slice(-12);
    streamDone = true;
    // The player may have gone idle before the stream ended (all lines said, closing still coming).
    if (spoken === 0) setPhase("idle");
    else if (playerIdle) endTurn();
  }

  function listen(ctxReady: Promise<AudioContext>) {
    stopAll();
    const id = turn.current;
    setHeard("");
    setError("");
    setPhase("connecting");
    marksRef.current = {};
    setMarks({});
    listener.current ??= createListener({ locale: "th" });
    const listening = listener.current.listen();
    session.current = listening;
    let speechEnd: number | undefined;
    let ready: Partial<Marks> = {};
    // "พูดได้เลย" only once the mic reaches the transcriber.
    listening.onReady((info) => {
      ready = { readyMs: info.ms, warm: info.warm };
      mark(ready);
      setPhase("listening");
    });
    listening.onSpeechStart(() => setPhase("listening"));
    listening.onSpeechEnd(() => {
      speechEnd = performance.now();
      setPhase("transcribing");
    });
    listening.onPartial((text) => setHeard(text));
    listening.onFinal((text) => {
      const final = performance.now();
      setHeard(text);
      session.current = null;
      void ctxReady.then((ctx) => {
        if (turn.current === id) void ask(text, ctx, { ...ready, speechEnd, final });
      });
    });
    listening.onError((kind) => {
      setError(ERROR_LABEL[kind]);
      setPhase("idle");
    });
    listening.onEnd(() => {
      if (session.current === listening) {
        session.current = null;
        setPhase((now) => (now === "listening" || now === "connecting" || now === "transcribing" ? "idle" : now));
      }
    });
  }

  function onMic() {
    // Must run inside the tap: unlocks audio output on iOS.
    const ctxReady = unlockAudio();
    if (phase === "listening" && session.current) {
      session.current.stop();
      return;
    }
    listen(ctxReady);
  }

  /** Opens the mic and the transcription connection now, so the first turn starts at once. */
  function onPrewarm() {
    void unlockAudio();
    listener.current ??= createListener({ locale: "th" });
    listener.current.prewarm().catch((kind: ListenErrorKind) => setError(ERROR_LABEL[kind]));
  }

  function onStop() {
    stopAll();
    setPhase("idle");
  }

  function onAsk() {
    const question = typed.trim();
    if (!question) return;
    const ctxReady = unlockAudio();
    stopAll();
    setHeard(question);
    void ctxReady.then((ctx) => ask(question, ctx, {}));
  }

  function onChoice(choice: string) {
    const ctxReady = unlockAudio();
    stopAll();
    setHeard(choice);
    void ctxReady.then((ctx) => ask(choice, ctx, {}));
  }

  const playedVoices = [...new Set(lines.map((line) => line.voice).filter(Boolean))];

  return (
    <div className="mx-auto flex w-full max-w-3xl flex-col gap-6 px-4 py-8">
      <div className="flex flex-col gap-1">
        <h1 className="text-3xl font-semibold">Voice lab</h1>
        <p className="text-muted-foreground text-sm">
          หน้าทดลองสำหรับนักพัฒนาเท่านั้น · ฟังด้วย OpenAI realtime · อ่านคำตอบด้วย Paxa หรือ OpenAI
        </p>
      </div>

      <div className="flex flex-col items-center gap-3">
        <Button
          type="button"
          className="size-24 rounded-full"
          aria-label={phase === "listening" ? "หยุดฟัง" : "เริ่มพูด"}
          onClick={onMic}
        >
          <MicIcon className="size-10" />
        </Button>
        <p role="status" className="text-lg">
          {PHASE_LABEL[phase]}
        </p>
        <div
          className="bg-muted h-3 w-full max-w-sm overflow-hidden rounded-full"
          role="meter"
          aria-label="ระดับเสียงไมค์"
          aria-valuemin={0}
          aria-valuemax={100}
          aria-valuenow={Math.round(level * 100)}
        >
          <div className="bg-primary h-full transition-[width] duration-75" style={{ width: `${Math.round(level * 100)}%` }} />
        </div>
        <Button type="button" variant="outline" onClick={onStop} disabled={phase === "idle"}>
          <SquareIcon /> หยุด
        </Button>
        <Button type="button" variant="ghost" size="sm" onClick={onPrewarm}>
          เตรียมไมค์ล่วงหน้า
        </Button>
        {error ? <p className="text-destructive">{error}</p> : null}
      </div>

      <div className="flex flex-col gap-2">
        <label htmlFor="voice-lab-typed" className="text-sm font-medium">
          พิมพ์คำถามแทน
        </label>
        <Textarea id="voice-lab-typed" value={typed} onChange={(event) => setTyped(event.target.value)} rows={2} />
        <Button type="button" variant="secondary" className="self-start" onClick={onAsk}>
          ถาม
        </Button>
      </div>

      <fieldset className="flex flex-wrap items-center gap-4 text-sm">
        <legend className="sr-only">ตั้งค่า</legend>
        <span className="flex items-center gap-2">
          เสียง:
          <Button type="button" size="sm" variant={provider === "auto" ? "default" : "outline"} aria-pressed={provider === "auto"} onClick={() => setProvider("auto")}>
            Paxa (ถ้าเปิดได้)
          </Button>
          <Button type="button" size="sm" variant={provider === "openai" ? "default" : "outline"} aria-pressed={provider === "openai"} onClick={() => setProvider("openai")}>
            OpenAI
          </Button>
        </span>
        <label className="flex items-center gap-2">
          ความเร็ว {speed.toFixed(2)}
          <input type="range" min={0.7} max={1.1} step={0.05} value={speed} onChange={(event) => setSpeed(Number(event.target.value))} />
        </label>
        <label className="flex items-center gap-2">
          คำขอเสียงพร้อมกัน
          <select className="rounded border px-1" value={inFlight} onChange={(event) => setInFlight(Number(event.target.value))}>
            <option value={1}>1</option>
            <option value={2}>2</option>
          </select>
        </label>
      </fieldset>

      <section className="flex flex-col gap-2">
        <h2 className="text-lg font-semibold">ได้ยินว่า</h2>
        <p data-testid="heard" className="text-xl">{heard || "—"}</p>
      </section>

      <section className="flex flex-col gap-2">
        <h2 className="text-lg font-semibold">
          คำตอบ{" "}
          {playedVoices.map((voice) => (
            <Badge key={voice} variant="secondary" data-testid="voice">
              {voice}
            </Badge>
          ))}
        </h2>
        <p className="whitespace-pre-wrap" data-testid="answer">
          {answer || "—"}
        </p>
        {choices.length ? (
          <div className="flex flex-wrap gap-2">
            {choices.map((choice) => (
              <Button key={choice} type="button" variant="outline" onClick={() => onChoice(choice)}>
                {choice}
              </Button>
            ))}
          </div>
        ) : null}
        <ol className="text-muted-foreground list-decimal pl-5 text-sm" data-testid="lines">
          {lines.map((line, index) => (
            <li key={index}>
              {line.text} {line.voice ? `· ${line.voice}` : ""} {line.error ? `· ผิดพลาด ${line.error}` : ""}
            </li>
          ))}
        </ol>
      </section>

      <section className="flex flex-col gap-2">
        <h2 className="text-lg font-semibold">เวลา</h2>
        <dl className="grid grid-cols-[1fr_auto] gap-x-4 gap-y-1 text-sm" data-testid="timings">
          <dt>แตะ → พร้อมฟัง</dt>
          <dd data-timing="ready">
            {marks.readyMs !== undefined ? `${marks.readyMs} ms (${marks.warm ? "warm" : "cold"})` : "—"}
          </dd>
          <dt>พูดจบ → ได้ข้อความ</dt>
          <dd data-timing="stt">{ms(marks.speechEnd, marks.final)}</dd>
          <dt>ได้ข้อความ → รู้ว่ากำลังตอบ (data-spoken)</dt>
          <dd data-timing="signal">{ms(marks.asked, marks.signal)}</dd>
          <dt>ได้ข้อความ → คำตอบคำแรก</dt>
          <dd data-timing="answer">{ms(marks.asked, marks.firstToken)}</dd>
          <dt>ประโยคแรกพร้อม → ได้ยินเสียง</dt>
          <dd data-timing="tts">{ms(marks.firstSentence, marks.firstAudio)}</dd>
          <dt>พูดจบ → ได้ยินเสียงแรก (รวม)</dt>
          <dd data-timing="total">{ms(marks.speechEnd, marks.firstAudio)}</dd>
        </dl>
      </section>
    </div>
  );
}
