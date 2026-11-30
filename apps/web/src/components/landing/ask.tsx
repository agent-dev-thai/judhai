"use client";

import { useLocale, useTranslations } from "next-intl";
import { useState } from "react";

import { Link } from "@/i18n/navigation";

import { Ic, UpIc } from "./icons";
import { useOpenChat } from "./use-open-chat";

/** The in-page ask bar, at the very bottom of the landing page under the LINE section. */
export function Ask() {
  const t = useTranslations("landing.roadmap");
  const tHero = useTranslations("landing.hero");
  const voiceOn = useLocale() === "th"; // voice mode is Thai only
  const open = useOpenChat();
  const [q, setQ] = useState("");
  return (
    <section className="px-4 pt-[clamp(2.5rem,5vw,4rem)] pb-[clamp(5.5rem,10vw,8.5rem)]">
      <form
        onSubmit={(e) => { e.preventDefault(); open(q); }}
        id="lp-ask"
        className="mx-auto box-border flex h-[4.75rem] w-full max-w-[45rem] items-center gap-1.5 rounded-[2.375rem] border bg-white/94 pr-3 pl-[1.875rem] shadow-[0_20px_60px_rgba(15,27,45,0.16)] backdrop-blur-[1.25rem]"
        style={{ borderColor: "rgba(15,27,45,0.10)" }}
      >
        <label className="flex min-w-0 flex-1"><input aria-label={t("ask")} value={q} onChange={(e) => setQ(e.target.value)} placeholder={t("ask")} className="min-w-0 flex-1 border-none bg-transparent text-[1.25rem] text-foreground outline-none" /></label>
        {voiceOn ? <Link href="/voice" aria-label={tHero("voice")} className="flex size-12 items-center justify-center rounded-full"><Ic size={22} stroke="#0F1B2D"><rect x="9" y="2.5" width="6" height="12" rx="3" /><path d="M5 10.5a7 7 0 0 0 14 0M12 17.5V21" /></Ic></Link> : null}
        <button type="submit" aria-label={t("ask")} className="flex size-[3.25rem] cursor-pointer items-center justify-center rounded-full border-none transition-colors duration-200" style={{ background: q ? "#0B6B4B" : "#B8C5BF" }}><UpIc /></button>
      </form>
    </section>
  );
}
