"use client";

import { useCallback, useEffect, useRef, useState } from "react";

import { startListening, type ListenErrorKind, type ListeningSession } from "@/lib/voice/realtime-stt";

export type DictationState = "idle" | "starting" | "listening" | "error";

/** Appends spoken text after any draft that was there when dictation began. */
export function joinDraft(base: string, spoken: string): string {
  const head = base.replace(/\s+$/, "");
  const tail = spoken.trim();
  if (!tail) return base;
  return head ? `${head} ${tail}` : tail;
}

/**
 * Dictation for the composer: speak, and the words land in the draft (the user edits and sends).
 * One turn at a time on its own connection (silence ends it, as does `stop`, Escape and unmount).
 * Audio is never stored; the text is ordinary draft text.
 */
export function useDictation({
  value,
  onChange,
  locale = "th",
  start = startListening,
}: {
  value: string;
  onChange: (value: string) => void;
  locale?: "th" | "en";
  /** For tests. */
  start?: typeof startListening;
}) {
  const [state, setState] = useState<DictationState>("idle");
  const [error, setError] = useState<Exclude<ListenErrorKind, "no_speech"> | null>(null);
  const session = useRef<ListeningSession | null>(null);
  const valueRef = useRef(value);
  const onChangeRef = useRef(onChange);
  useEffect(() => {
    valueRef.current = value;
    onChangeRef.current = onChange;
  });

  const stop = useCallback(() => {
    const current = session.current;
    session.current = null;
    current?.cancel();
    setState((s) => (s === "error" ? s : "idle"));
  }, []);

  const begin = useCallback(() => {
    session.current?.cancel();
    setError(null);
    setState("starting");
    const base = valueRef.current;
    let current: ListeningSession;
    try {
      current = start({ locale });
    } catch {
      setError("unavailable");
      setState("error");
      return;
    }
    session.current = current;
    const mine = () => session.current === current;
    const write = (text: string) => {
      if (mine()) onChangeRef.current(joinDraft(base, text));
    };
    current.onReady(() => mine() && setState("listening"));
    current.onPartial(write);
    current.onFinal(write);
    current.onError((kind) => {
      if (!mine()) return;
      session.current = null;
      if (kind === "no_speech") {
        setState("idle");
        return;
      }
      setError(kind);
      setState("error");
    });
    current.onEnd(() => {
      if (!mine()) return;
      session.current = null;
      setState((s) => (s === "error" ? s : "idle"));
    });
  }, [locale, start]);

  const toggle = useCallback(() => {
    if (session.current) {
      // Finish now: what was said so far is delivered by onFinal.
      session.current.stop();
      setState("idle");
      return;
    }
    begin();
  }, [begin]);

  const active = state === "starting" || state === "listening";
  useEffect(() => {
    if (!active) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") stop();
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [active, stop]);

  useEffect(() => () => session.current?.cancel(), []);

  return { state, error, toggle, stop, clearError: () => setError(null) };
}
