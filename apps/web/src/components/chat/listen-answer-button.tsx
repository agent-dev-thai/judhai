"use client";

import { Volume2Icon } from "lucide-react";
import { useTranslations } from "next-intl";
import { useRef, useState } from "react";

import { useBlockActions } from "@/components/blocks";

/** The big "listen to this answer" button offered when the question was asked by voice. Reads the message aloud in the browser. */
export function ListenAnswerButton() {
  const t = useTranslations("chat");
  const ref = useRef<HTMLButtonElement>(null);
  const [speaking, setSpeaking] = useState(false);
  const { listen } = useBlockActions();

  function toggle() {
    // Inside a message the chat's listen action reads the whole answer; alone, this reads the page text around it.
    if (listen) {
      listen("", setSpeaking);
      return;
    }
    const synth = typeof window === "undefined" ? undefined : window.speechSynthesis;
    if (!synth) return;
    if (speaking) {
      synth.cancel();
      setSpeaking(false);
      return;
    }
    const root = ref.current?.closest<HTMLElement>("[data-slot=message-content]");
    const text = Array.from(root?.children ?? [])
      .filter((el) => el !== ref.current && !el.classList.contains("sr-only"))
      .map((el) => (el as HTMLElement).innerText)
      .join("\n")
      .trim();
    if (!text) return;
    const u = new SpeechSynthesisUtterance(text);
    u.lang = document.documentElement.lang === "en" ? "en-US" : "th-TH";
    u.onend = () => setSpeaking(false);
    u.onerror = () => setSpeaking(false);
    setSpeaking(true);
    synth.speak(u);
  }

  return (
    <button
      ref={ref}
      type="button"
      aria-pressed={speaking}
      onClick={toggle}
      className="flex h-14 w-full items-center justify-center gap-2.5 rounded-[28px] bg-accent text-[18px] leading-none font-bold text-accent-foreground outline-none hover:bg-accent/70 focus-visible:ring-3 focus-visible:ring-ring"
    >
      <Volume2Icon aria-hidden className="size-[22px]" />
      {speaking ? t("stopListening") : t("listenAnswer")}
    </button>
  );
}
