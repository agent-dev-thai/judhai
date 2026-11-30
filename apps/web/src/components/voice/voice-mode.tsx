"use client";

/**
 * Voice mode (docs/superpowers/specs/2026-11-26-voice-mode-and-visual-pass-design.md § Voice mode
 * experience): one big mic, the last exchange in large text with captions line by line, and the state
 * always said in words under the mic. Shares this tab's thread with the typed chat. Thai only, and only
 * where voice can run; otherwise the visitor is sent to the chat.
 */
import { useLocale, useTranslations } from "next-intl";
import { useEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";

import type { BlockData } from "@/components/blocks";
import { deriveNodes } from "@/components/chat/derive-blocks";
import { useDeriveLabels } from "@/components/chat/use-derive-labels";

import { useRouter } from "@/i18n/navigation";
import { submitReport } from "@/lib/api";
import type { ChatMessage } from "@/lib/chat-types";
import { withoutAgeAsk } from "@/lib/reader";
import { loadThread } from "@/lib/thread-store";
import { useVoiceAvailability, type SttName } from "@/lib/voice/availability";
import { createPcmPlayer, unlockAudio } from "@/lib/voice/pcm-player";
import { DEFAULT_VOICE_SPEED } from "@/lib/voice/phrase-catalog";
import { playPhrase, preloadPhrases } from "@/lib/voice/phrases";
import { createBatchListener } from "@/lib/voice/batch-stt";
import { createListener, type Listener } from "@/lib/voice/realtime-stt";

import { createVoiceController, INTRO_KEY, type VoiceController, type VoiceDeps } from "./voice-controller";
import { MAX_SPEED, MIN_SPEED, VoiceView } from "./voice-view";

export { INTRO_KEY, type VoiceDeps };

export const SPEED_KEY = "voice.speed.v1";
/** The bundled phrases are made at this speed too (`pnpm voice:phrases`). */
export const DEFAULT_SPEED = DEFAULT_VOICE_SPEED;
export { MAX_SPEED, MIN_SPEED };

/** The listener the server's `STT_PROVIDER` asks for: OpenAI realtime (live) or Paxa batch (record, then send). */
const listenerFor = (stt: SttName) => (): Listener =>
  stt === "paxa" ? createBatchListener() : createListener({ locale: "th" });

const DEFAULT_DEPS: VoiceDeps = {
  createListener: listenerFor("openai"),
  createPlayer: (ctx, options) => createPcmPlayer(ctx, options),
  unlockAudio,
  playPhrase: (name) => playPhrase(name),
  preloadPhrases: (names) => preloadPhrases(names),
  // Voice mode is Thai only.
  submitReport: (draftId) => submitReport(draftId, undefined, "th"),
};

function readSpeed(): number {
  try {
    const stored = Number(window.localStorage.getItem(SPEED_KEY));
    if (stored >= MIN_SPEED && stored <= MAX_SPEED) return stored;
  } catch {
    // Storage blocked: the default speed.
  }
  return DEFAULT_SPEED;
}

function readIntroSeen(): boolean {
  try {
    return window.localStorage.getItem(INTRO_KEY) === "1";
  } catch {
    return false;
  }
}

const clampSpeed = (value: number) => Math.min(MAX_SPEED, Math.max(MIN_SPEED, Math.round(value * 100) / 100));

export function VoiceMode({ deps }: { deps?: Partial<VoiceDeps> }) {
  const t = useTranslations("voice");
  const router = useRouter();
  const thai = useLocale() === "th";
  const availability = useVoiceAvailability(thai);
  const hidden = !thai || availability?.available === false;

  useEffect(() => {
    if (hidden) router.replace("/ask");
  }, [hidden, router]);

  if (hidden) return null;
  if (!availability) {
    return (
      <div className="flex flex-1 items-center justify-center bg-background px-4 text-xl leading-[1.6]">
        <p className="text-muted-foreground">{t("loading")}</p>
      </div>
    );
  }
  return <VoiceScreen deps={{ ...DEFAULT_DEPS, createListener: listenerFor(availability.stt), ...deps }} concurrency={availability.concurrency} />;
}

function VoiceScreen({ deps, concurrency }: { deps: VoiceDeps; concurrency: number }) {
  const tc = useTranslations("chat");
  const [speed, setSpeed] = useState(readSpeed);
  const speedRef = useRef(speed);
  // Earlier turns: the thread as it stood when the current turn started (or when the screen opened).
  const [earlier, setEarlier] = useState<ChatMessage[]>(() => withoutAgeAsk(loadThread().messages));
  const [controller] = useState<VoiceController>(() => {
    // A first question still waiting on the chat's age question: voice mode does not ask, so the
    // question is dropped here and the next spoken turn follows the held message.
    const stored = loadThread();
    const thread = { ...stored, messages: withoutAgeAsk(stored.messages) };
    return createVoiceController({
      deps,
      concurrency,
      introSeen: readIntroSeen(),
      speed: () => speedRef.current,
      thread,
      intentOptions: [tc("intentOptions.ask"), tc("intentOptions.report"), tc("intentOptions.status")],
      onTurnStart: (messages) => setEarlier(messages),
    });
  });
  const state = useSyncExternalStore(controller.subscribe, controller.getState, controller.getState);
  const [level, setLevel] = useState(0);
  // "Voice reads only C01, other blocks on screen": the finished reply's blocks (steps, places, hotline,
  // emergency, ...) are drawn under the caption. The spoken lines and the machine are not involved.
  const labels = useDeriveLabels();
  const answerId = state.answer?.id;
  const settled = state.phase === "idle" || state.phase === "speaking";
  const answerBlocks = useMemo<BlockData[]>(() => {
    if (!answerId || !settled) return [];
    const message = loadThread().messages.find((item) => item.id === answerId);
    if (!message || message.role !== "assistant") return [];
    const general = message.parts.some((part) => part.type === "data-answer" && part.data.general === true);
    return deriveNodes(message, { streaming: false, complete: false, textIsGuidance: general, labels }).flatMap((node) =>
      node.type === "block" && node.block.kind !== "clarify-pick" ? [node.block] : [],
    );
  }, [answerId, settled, labels]);
  const micRef = useRef<HTMLButtonElement>(null);
  const rootRef = useRef<HTMLDivElement>(null);
  // Focus moves to the mic when the intro is dismissed in this visit, never on arrival.
  const [showedIntro] = useState(() => controller.getState().phase === "intro");

  useEffect(() => {
    speedRef.current = speed;
  }, [speed]);

  useEffect(() => {
    controller.revive();
    return () => controller.dispose();
  }, [controller]);

  // The level meter follows the voice while the mic is open.
  const metering = state.phase === "listening" && state.ready;
  useEffect(() => {
    if (!metering) return;
    let frame = requestAnimationFrame(function tick() {
      setLevel(controller.level());
      frame = requestAnimationFrame(tick);
    });
    return () => {
      cancelAnimationFrame(frame);
      setLevel(0);
    };
  }, [metering, controller]);

  // Inside the voice screen only, and only when no other layer (a dialog, a menu) handled the key:
  // Escape stops; Space or Enter anywhere but on another control toggles the mic.
  useEffect(() => {
    function onKey(event: KeyboardEvent) {
      if (event.defaultPrevented) return;
      const target = event.target instanceof Element ? event.target : null;
      if (!target || !rootRef.current?.contains(target)) return;
      if (event.key === "Escape") {
        controller.dispatch({ type: "stop" });
        return;
      }
      if (event.key !== " " && event.key !== "Enter") return;
      if (target.closest("button, a, input, textarea, select, [role='button'], [contenteditable='true']")) return;
      if (controller.getState().phase === "intro") return;
      event.preventDefault();
      controller.dispatch({ type: "mic" });
    }
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [controller]);

  const introDone = state.phase !== "intro";
  useEffect(() => {
    if (showedIntro && introDone) micRef.current?.focus({ preventScroll: true });
  }, [showedIntro, introDone]);

  // Keep the live exchange in view as it grows (not on arrival: the page opens at the top).
  // "ยังก่อน": the question is gone, so focus goes to the mic, the next thing to do.
  const declined = state.submit?.stage === "declined";
  useEffect(() => {
    if (declined) micRef.current?.focus({ preventScroll: true });
  }, [declined]);

  function changeSpeed(delta: number) {
    const next = clampSpeed(speed + delta);
    setSpeed(next);
    try {
      window.localStorage.setItem(SPEED_KEY, String(next));
    } catch {
      // Storage blocked: kept for this visit only.
    }
  }

  return (
    <VoiceView
      state={state}
      earlier={earlier}
      level={level}
      speed={speed}
      answerBlocks={answerBlocks}
      dispatch={controller.dispatch}
      onSpeed={changeSpeed}
      micRef={micRef}
      rootRef={rootRef}
    />
  );
}
