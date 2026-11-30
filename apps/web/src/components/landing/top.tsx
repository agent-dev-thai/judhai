"use client";

import { useLocale, useTranslations } from "next-intl";
import { type FormEvent, useEffect, useRef, useState } from "react";

import { Link, usePathname, useRouter } from "@/i18n/navigation";

import { HeroSkyline } from "./art";
import { LINE_ADD_URL } from "@/lib/line-link";

import { LineIc, MicIc, UpIc } from "./icons";
import { useOpenChat } from "./use-open-chat";
import { useParallax } from "./use-parallax";
import { lines, Reveal } from "./reveal";

export function ProgressBar() {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    let raf = 0;
    const on = () => {
      if (raf) return;
      raf = requestAnimationFrame(() => {
        raf = 0;
        const h = document.documentElement;
        const max = h.scrollHeight - window.innerHeight;
        if (ref.current) ref.current.style.transform = `scaleX(${max > 0 ? Math.min(1, (window.scrollY || h.scrollTop) / max) : 0})`;
      });
    };
    window.addEventListener("scroll", on, { passive: true });
    return () => window.removeEventListener("scroll", on);
  }, []);
  return <div ref={ref} aria-hidden="true" className="fixed top-0 right-0 left-0 z-60 h-[0.1875rem] origin-left scale-x-0 bg-primary" />;
}

export function Banner() {
  const t = useTranslations("landing.banner");
  const [open, setOpen] = useState(false);
  return (
    <div className="flex flex-col items-center px-4 pt-3.5">
      <button
        type="button"
        aria-expanded={open}
        onClick={() => setOpen(!open)}
        className="flex h-[2.125rem] max-w-full cursor-pointer items-center gap-2 rounded-full bg-[#F2F4F3] px-3.5 text-[0.875rem] text-[#3D4A5C]"
      >
        <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="#0B6B4B" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M3 21h18M5 21V10M19 21V10M9 21v-7M15 21v-7M2 10l10-6 10 6" /></svg>
        <span className="truncate">{t("label")}</span>
        <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="#3D4A5C" strokeWidth="2.6" strokeLinecap="round" aria-hidden="true" className={`shrink-0 transition-transform duration-300 ${open ? "rotate-180" : ""}`}><path d="M6 9l6 6 6-6" /></svg>
      </button>
      {open && (
        <div className="lp-pin mt-3 grid max-w-[47.5rem] grid-cols-[repeat(auto-fit,minmax(min(16.25rem,100%),1fr))] gap-5 rounded-[1.25rem] bg-[#F2F4F3] px-[1.375rem] py-[1.125rem] text-[0.9375rem] leading-[1.4375rem] text-[#3D4A5C]">
          <div><b className="text-foreground">{t("t1")}</b><br />{t("d1")}</div>
          <div><b className="text-foreground">{t("t2")}</b><br />{t("d2")}</div>
        </div>
      )}
    </div>
  );
}

export function Nav() {
  const t = useTranslations("landing");
  const locale = useLocale();
  const pathname = usePathname();
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const links: [string, string][] = [
    ["/how-it-works", t.raw("footer.nav")[0]],
    ["/privacy", t.raw("footer.nav")[1]],
    ["/sources", "Sources"],
    ["/ask", t("nav.ask")],
  ];
  links[2][1] = locale === "th" ? "แหล่งข้อมูล" : "Sources";
  return (
    <header className="relative mx-auto flex max-w-[80.5rem] items-center justify-between gap-3 px-6 py-[1.125rem] max-sm:px-4">
      <Link href="/" className="flex items-center gap-2.5 text-foreground">
        <svg width="36" height="36" viewBox="0 0 40 40" role="img" aria-label={t("nav.logo")}>
          <circle cx="20" cy="20" r="19" fill="#0B6B4B" />
          <circle cx="20" cy="20" r="16" fill="none" stroke="#C9A24A" strokeWidth="1.2" />
          <path d="M11 22 L20 12 L29 22 M13.5 22 V28 H26.5 V22 M17.5 28 V24 H22.5 V28" fill="none" stroke="#FFFFFF" strokeWidth="1.8" strokeLinejoin="round" strokeLinecap="round" />
        </svg>
        <span className="font-heading text-[1.375rem] font-bold">BKK AIO</span>
      </Link>
      <div className="flex gap-2">
        <a
          href={LINE_ADD_URL}
          target="_blank"
          rel="noopener noreferrer"
          aria-label={t("hero.lineAdd")}
          className="flex h-10 items-center gap-1.5 rounded-full bg-[#06C755] px-3.5 text-[0.9375rem] font-semibold text-white hover:bg-[#05b34c]"
        >
          <LineIc size={18} />
          LINE
        </a>
        <button
          type="button"
          onClick={() => router.replace(pathname, { locale: locale === "th" ? "en" : "th" })}
          className="h-10 cursor-pointer rounded-full border border-[#D5DAE1] bg-white px-3.5 text-[0.9375rem] font-semibold text-foreground"
        >
          {t("nav.lang")}
        </button>
        <button
          type="button"
          aria-expanded={open}
          aria-controls="lp-menu"
          onClick={() => setOpen(!open)}
          className="h-10 cursor-pointer rounded-full bg-foreground px-4 text-[0.9375rem] font-semibold text-white"
        >
          {t("nav.menu")}
        </button>
      </div>
      {open && (
        <nav id="lp-menu" aria-label={t("nav.menuLabel")} className="lp-pin absolute top-[4.125rem] right-6 z-40 flex min-w-[13.75rem] flex-col rounded-[1.25rem] border border-[#E2E5EA] bg-white p-2 shadow-[0_16px_48px_rgba(15,27,45,0.12)] max-sm:right-4">
          {links.map(([href, label]) => (
            <Link key={href} href={href} className="rounded-xl px-4 py-3 text-[1rem] font-semibold text-foreground hover:bg-[#F2F4F3]">
              {label}
            </Link>
          ))}
        </nav>
      )}
    </header>
  );
}

const CHIPS: [number, string, string, number, string][] = [
  [0, "6%", "16%", 1.6, "0s"],
  [1, "79%", "13%", -1.3, "-2s"],
  [2, "3%", "56%", -1.8, "-4s"],
  [3, "81%", "50%", 1.4, "-1s"],
  [4, "8%", "86%", 1, "-3s"],
  [5, "76%", "86%", -1, "-5s"],
];
const ORDER = [0, 1, 2, 3, 4, 5];
// chip index -> example question index (ids: id, welfare, air, doc, house, light)
const CHIP_Q = [0, 1, 2, 3, 4, 5];

export function Hero({ dockOn }: { dockOn: boolean }) {
  // Voice mode is Thai only (/en/voice is not a page).
  const voiceOn = useLocale() === "th";
  const t = useTranslations("landing.hero");
  const open = useOpenChat();
  const heroRef = useRef<HTMLDivElement>(null);
  useParallax(heroRef);
  const ex = t.raw("examples") as string[];
  const chips = t.raw("chips") as string[];
  const [i, setI] = useState(3);
  const [q, setQ] = useState("");
  const touchX = useRef<number | null>(null);
  useEffect(() => {
    if (q) return;
    const id = setInterval(() => setI((n) => (n + 1) % ORDER.length), 4200);
    return () => clearInterval(id);
  }, [q]);
  const step = (d: number) => setI((n) => (n + d + ex.length) % ex.length);
  const submit = (e: FormEvent) => {
    e.preventDefault();
    open(q || ex[i]);
  };
  const circle = "flex size-10 max-sm:hidden shrink-0 cursor-pointer items-center justify-center rounded-full border-none bg-white";
  return (
    <section className="px-4">
      <div
        ref={heroRef}
        className="relative mx-auto max-w-[80.5rem] overflow-hidden rounded-[2.5rem] bg-[#EAF3EE] px-6 pt-[clamp(4rem,9vw,7.5rem)] pb-[clamp(3rem,6vw,5rem)]"
      >
        <HeroSkyline />
        {CHIPS.map(([k, left, top, d, delay]) => (
          <button
            key={k}
            type="button"
            onClick={() => open(ex[CHIP_Q[k]])}
            className="absolute z-1 cursor-pointer border-none bg-transparent p-0 max-[60rem]:hidden"
            data-par={d * 34}
            style={{ left, top }}
          >
            <span className="lp-bob rounded-full bg-white px-[1.125rem] py-2.5 text-[1rem] font-semibold text-foreground shadow-[0_8px_24px_rgba(11,107,75,0.14)]" style={{ animationDelay: delay }}>
              {chips[k]}
            </span>
          </button>
        ))}
        <div className="relative z-2 flex flex-col items-center gap-[1.375rem] text-center">
          <Reveal as="h1" className="m-0 font-heading text-[clamp(3.75rem,10vw,8.5rem)] leading-[1.05] font-normal tracking-[-0.02em]">
            {t("h1a")}<br />{t("h1b")}
          </Reveal>
          <Reveal as="p" className="m-0 text-[clamp(1.1875rem,2vw,1.5rem)] leading-normal text-[#3D4A5C]" style={{ transitionDelay: ".12s" }}>
            {t("sub")}
          </Reveal>
          <div id="lp-hero" className={`lp-hb mt-2 flex w-full max-w-[47.5rem] flex-col gap-3.5 ${dockOn ? "off" : ""}`}>
            <form onSubmit={submit} className="flex items-center gap-2.5 rounded-full bg-white py-2.5 pr-2.5 pl-6 shadow-[0_10px_36px_rgba(11,107,75,0.14)] max-sm:pl-4">
              <label className="flex min-w-0 flex-1">
                <input
                  aria-label={t("inputLabel")}
                  value={q}
                  onChange={(e) => setQ(e.target.value)}
                  placeholder={t("inputLabel")}
                  className="min-w-0 flex-1 border-none bg-transparent text-[1.1875rem] text-foreground outline-none max-sm:text-[1rem]"
                />
              </label>
              {voiceOn ? <Link href="/voice" aria-label={t("voice")} className="flex size-[3.25rem] shrink-0 items-center justify-center rounded-full bg-[#F2F4F3] max-sm:size-11"><MicIc /></Link> : null}
              <button type="submit" aria-label={t("send")} className="flex size-[3.25rem] shrink-0 cursor-pointer items-center justify-center rounded-full border-none bg-primary max-sm:size-11"><UpIc /></button>
            </form>
            <div
              className="flex flex-wrap items-center justify-center gap-2.5"
              onTouchStart={(e) => { touchX.current = e.touches[0].clientX; }}
              onTouchEnd={(e) => {
                if (touchX.current === null) return;
                const dx = e.changedTouches[0].clientX - touchX.current;
                touchX.current = null;
                if (Math.abs(dx) > 40) step(dx < 0 ? 1 : -1);
              }}
            >
              <button type="button" aria-label={t("prev")} onClick={() => step(-1)} className={circle}>
                <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="#0F1B2D" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M15 5l-7 7 7 7" /></svg>
              </button>
              <button type="button" onClick={() => open(ex[i])} className="cursor-pointer rounded-full border-none bg-white px-[1.125rem] py-[0.5625rem] text-[1rem] text-foreground">
                {t("try")} <b>“{ex[i]}”</b>
              </button>
              <button type="button" aria-label={t("next")} onClick={() => step(1)} className={circle}>
                <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="#0F1B2D" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M9 5l7 7-7 7" /></svg>
              </button>
            </div>
          </div>
        </div>
      </div>
    </section>
  );
}

export { lines };
