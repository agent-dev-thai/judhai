"use client";

import { useLocale, useTranslations } from "next-intl";
import { type FormEvent, useEffect, useState } from "react";

import { Link } from "@/i18n/navigation";

import { MicIc, UpIc } from "./icons";
import { useOpenChat } from "./use-open-chat";

/** Fixed ask bar. It appears once the hero is scrolled past and hides again near the in-page ask bar. */
export function useDockVisible() {
  const [on, setOn] = useState(false);
  useEffect(() => {
    let raf = 0;
    const calc = () => {
      raf = 0;
      const hero = document.getElementById("lp-hero");
      const ask = document.getElementById("lp-ask");
      const past = !!hero && hero.getBoundingClientRect().bottom < 0;
      let nearAsk = false;
      if (ask && getComputedStyle(ask).display !== "none") {
        const r = ask.getBoundingClientRect();
        nearAsk = r.top < window.innerHeight && r.bottom > 0;
      }
      setOn(past && !nearAsk);
    };
    const on_ = () => { if (!raf) raf = requestAnimationFrame(calc); };
    calc();
    window.addEventListener("scroll", on_, { passive: true });
    window.addEventListener("resize", on_);
    return () => { window.removeEventListener("scroll", on_); window.removeEventListener("resize", on_); };
  }, []);
  return on;
}

export function Dock({ on }: { on: boolean }) {
  const t = useTranslations("landing");
  const voiceOn = useLocale() === "th"; // voice mode is Thai only
  const open = useOpenChat();
  const [q, setQ] = useState("");
  const submit = (e: FormEvent) => { e.preventDefault(); open(q); };
  return (
    <div className={`lp-dock ${on ? "on" : ""}`} inert={!on}>
      <div className="flex w-full flex-col items-center gap-1.5">
        <form onSubmit={submit} className="box-border flex w-full items-center gap-2 rounded-full border border-[#E2E5EA] bg-white/92 py-2 pr-2 pl-[1.375rem] shadow-[0_10px_30px_rgba(15,27,45,0.14)] backdrop-blur-[1.25rem]">
          <label className="flex min-w-0 flex-1"><input aria-label={t("roadmap.ask")} value={q} onChange={(e) => setQ(e.target.value)} placeholder={t("roadmap.ask")} className="min-w-0 flex-1 border-none bg-transparent text-[1.0625rem] text-foreground outline-none" /></label>
          {voiceOn ? <Link href="/voice" aria-label={t("hero.voice")} className="flex size-11 items-center justify-center rounded-full bg-[#F2F4F3]"><MicIc size={20} /></Link> : null}
          <button type="submit" aria-label={t("hero.send")} className="flex size-11 cursor-pointer items-center justify-center rounded-full border-none bg-primary"><UpIc size={20} /></button>
        </form>
        <div className="rounded-full bg-white/85 px-2.5 py-0.5 text-[0.8125rem] text-[#3D4A5C]">
          <Link href="/privacy" className="text-[#3D4A5C] underline underline-offset-4">{t("nav.privacy")}</Link> · <Link href="/how-it-works" className="text-[#3D4A5C] underline underline-offset-4">{t("nav.how")}</Link>
        </div>
      </div>
    </div>
  );
}
