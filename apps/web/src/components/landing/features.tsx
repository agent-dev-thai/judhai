"use client";

import { useTranslations } from "next-intl";
import { useEffect, useState } from "react";

import { Link } from "@/i18n/navigation";

import { Ghost } from "./art";
import { tabCls } from "./persona";
import { lines, Reveal } from "./reveal";

const TXT = "flex min-w-0 flex-[1_1_376px] flex-col justify-center gap-4 px-2 py-6";
const VIS = "box-border flex min-h-[27.5rem] min-w-0 flex-[1_1_460px] items-center justify-center rounded-[2.5rem] p-10 max-sm:min-h-0 max-sm:p-5";
const H2 = "m-0 font-heading text-[clamp(2.125rem,4vw,3.25rem)] leading-[1.15] font-normal";
const P = "m-0 text-[1.1875rem] leading-[1.6] text-[#3D4A5C]";
const LINK = "text-primary hover:text-primary-hover underline underline-offset-4 text-[1.125rem] font-semibold";

export function Features() {
  return (
    <section className="mx-auto flex max-w-[80.5rem] flex-col gap-6 px-6">
      <Agencies />
      <PrivacyRow />
      <SourcesRow />
      <DeviceRow />
    </section>
  );
}

function Agencies() {
  const t = useTranslations("landing.agencies");
  const [count, setCount] = useState(0);
  const [go, setGo] = useState(false);
  useEffect(() => {
    if (!go) return;
    const id = setInterval(() => setCount((c) => (c >= 50 ? (clearInterval(id), 50) : c + 2)), 30);
    return () => clearInterval(id);
  }, [go]);
  const d = t.raw("districts") as string[];
  const a = t.raw("list") as string[];
  return (
    <div className="flex flex-wrap items-stretch gap-6">
      <Reveal v="l" onSeen={() => setGo(true)} className="box-border flex min-h-[27.5rem] min-w-0 flex-[1_1_460px] flex-col justify-center gap-3.5 overflow-hidden rounded-[2.5rem] bg-primary py-10 max-sm:min-h-0 relative isolate">
        <Ghost name="swing" className="-right-4 -bottom-3 h-[92%] opacity-40" />
        <div className="px-10 pb-2.5 text-white max-sm:px-6">
          <span className="font-heading text-[5.5rem] leading-none font-bold max-sm:text-[4rem]">{count}</span>
          <span className="ml-2.5 text-[1.375rem]">{t("unit")}</span>
        </div>
        <div className="lp-mqw overflow-hidden" aria-hidden="true">
          <div className="lp-mq">{[...d, ...d].map((x, i) => <span key={i} className="rounded-full bg-white/12 px-[1.125rem] py-2.5 text-[1rem] whitespace-nowrap text-white">{x}</span>)}</div>
        </div>
        <div className="lp-mqw overflow-hidden" aria-hidden="true">
          <div className="lp-mq rev">{[...a, ...a].map((x, i) => <span key={i} className="rounded-full bg-white px-[1.125rem] py-2.5 text-[1rem] font-semibold whitespace-nowrap text-primary">{x}</span>)}</div>
        </div>
      </Reveal>
      <Reveal className={TXT} style={{ transitionDelay: ".1s" }}>
        <h2 className={H2}>{lines(t("h"))}</h2>
        <p className={P}>{t("p")}</p>
        <Link href="/how-it-works" className={LINK}>{t("link")}</Link>
      </Reveal>
    </div>
  );
}

function PrivacyRow() {
  const t = useTranslations("landing.privacy");
  const b = t.raw("bubbles") as string[];
  const [state, setState] = useState<"idle" | "wiping" | "wiped">("idle");
  useEffect(() => {
    if (state !== "wiping") return;
    const id = setTimeout(() => setState("wiped"), 950);
    return () => clearTimeout(id);
  }, [state]);
  return (
    <div id="privacy" className="flex flex-wrap-reverse items-stretch gap-6">
      <Reveal className={TXT}>
        <h2 className={H2}>{lines(t("h"))}</h2>
        <p className={P}>{t("p")}</p>
      </Reveal>
      <Reveal v="r" className={`${VIS} relative isolate overflow-hidden bg-[#F2F4F3]`}>
        <Ghost name="chedi" className="-bottom-2 left-4 h-[80%] opacity-45" />
        <Ghost name="chedi" className="right-6 -bottom-2 h-[52%] opacity-30" />
        <div className="box-border flex min-h-[20rem] w-full max-w-[25rem] flex-col gap-2.5 rounded-[1.75rem] bg-white p-[1.375rem] shadow-[0_12px_40px_rgba(15,27,45,0.08)]">
          {state !== "wiped" ? (
            <>
              {b.map((x, j) => (
                <div key={x} className={`max-w-[82%] rounded-2xl px-3.5 py-2.5 text-[0.9375rem] leading-normal text-foreground ${j % 2 === 0 ? "self-end bg-[#EFEFF1]" : "self-start"} ${state === "wiping" ? "lp-gone" : ""}`} style={{ animationDelay: `${j * 0.08}s` }}>{x}</div>
              ))}
              <button type="button" onClick={() => setState("wiping")} className="mt-auto h-12 cursor-pointer rounded-full border-none bg-foreground text-[1rem] font-semibold text-white">{t("wipe")}</button>
            </>
          ) : (
            <div className="lp-pin flex flex-1 flex-col items-center justify-center gap-3 text-center">
              <div className="flex size-16 items-center justify-center rounded-full bg-[#EAF3EE]">
                <svg width="30" height="30" viewBox="0 0 24 24" fill="none" stroke="#0B6B4B" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M5 12l5 5 9-10" /></svg>
              </div>
              <div className="font-heading text-[1.5rem] font-bold">{t("wiped")}</div>
              <div className="text-[1rem] text-[#3D4A5C]">{t("wipedD")}</div>
              <button type="button" onClick={() => setState("idle")} className="h-11 cursor-pointer rounded-full border border-[#D5DAE1] bg-white px-5 text-[0.9375rem] font-semibold text-foreground">{t("again")}</button>
            </div>
          )}
        </div>
      </Reveal>
    </div>
  );
}

function SourcesRow() {
  const t = useTranslations("landing.sources");
  const s = t.raw("sentences") as string[];
  const chips = t.raw("chips") as string[];
  const hl = [0, 0, 1, 0];
  const [src, setSrc] = useState(0);
  return (
    <div id="sources" className="flex flex-wrap items-stretch gap-6">
      <Reveal v="l" className={`${VIS} relative isolate overflow-hidden bg-[#FFF4E3]`}>
        <Ghost name="chakri" className="inset-x-0 -bottom-2 mx-auto h-[62%] opacity-45" />
        <div className="flex w-full max-w-[29.25rem] flex-col gap-3.5 rounded-[1.75rem] bg-white p-6 shadow-[0_12px_40px_rgba(15,27,45,0.08)]">
          <div className="self-end rounded-[1.25rem] bg-[#EFEFF1] px-3.5 py-[0.5625rem] text-[1rem] text-foreground">{t("q")}</div>
          <p className="m-0 text-[1.125rem] leading-[1.8]">
            {s.map((x, j) => <span key={x}><span className={`lp-hl ${hl[j] === src ? "on" : ""}`}>{x}</span>{" "}</span>)}
          </p>
          <div className="text-[0.875rem] text-[#3D4A5C]">{t("hint")}</div>
          <div className="flex flex-wrap gap-2">
            {chips.map((c, j) => (
              <button key={c} type="button" onMouseEnter={() => setSrc(j)} onFocus={() => setSrc(j)} onClick={() => setSrc(j)}
                className="cursor-pointer rounded-[0.625rem] border px-3.5 py-2 text-[0.9375rem] font-semibold text-foreground transition-colors duration-250"
                style={{ borderColor: j === src ? "#E0A93A" : "#D5DAE1", background: j === src ? "#FFF4E3" : "#FFFFFF" }}>{c}</button>
            ))}
          </div>
        </div>
      </Reveal>
      <Reveal className={TXT} style={{ transitionDelay: ".1s" }}>
        <h2 className={H2}>{lines(t("h"))}</h2>
        <p className={P}>{t("p")}</p>
        <Link href="/sources" className={LINK}>{t("link")}</Link>
      </Reveal>
    </div>
  );
}

const DEV = { phone: ["10.625rem", "20rem", "1.875rem"], tablet: ["18.75rem", "23.75rem", "1.625rem"], desk: ["28.75rem", "18.75rem", "1.125rem"] } as const;

function DeviceRow() {
  const t = useTranslations("landing.devices");
  const tabs = t.raw("tabs") as string[];
  const ids = ["phone", "tablet", "desk"] as const;
  const [dev, setDev] = useState<(typeof ids)[number]>("phone");
  const [w, h, r] = DEV[dev];
  return (
    <div className="flex flex-wrap-reverse items-stretch gap-6">
      <Reveal className={`${TXT} items-start`}>
        <h2 className={H2}>{t("h")}</h2>
        <p className={P}>{t("p")}</p>
        <div className="flex flex-wrap gap-2">
          {ids.map((id, j) => <button key={id} type="button" aria-pressed={dev === id} className={tabCls(dev === id)} onClick={() => setDev(id)}>{tabs[j]}</button>)}
        </div>
        <Link href="/ask" className="mt-2 rounded-full bg-primary px-[1.625rem] py-3.5 text-[1.125rem] font-semibold text-white hover:text-white">{t("cta")}</Link>
      </Reveal>
      <Reveal v="r" className={`${VIS} relative isolate overflow-hidden bg-[#E9EEF7]`}>
        <Ghost name="towers" className="right-4 -bottom-2 h-[85%] opacity-40" />
        <div className="box-border flex max-w-full flex-col items-center justify-center gap-3 overflow-hidden border-8 border-foreground bg-white p-[1.125rem] transition-[width,height,border-radius] duration-600" style={{ width: w, height: h, borderRadius: r }}>
          <div className="font-heading text-[1.625rem] font-normal">{t("hello")}</div>
          <div className="box-border flex h-10 w-full max-w-[18.75rem] items-center justify-end rounded-[1.25rem] bg-[#F2F4F3] p-1"><span className="size-8 rounded-full bg-primary" /></div>
          <div className="flex flex-wrap justify-center gap-1.5">
            <span className="rounded-full bg-[#EAF3EE] px-2.5 py-[0.3125rem] text-[0.75rem]">{t("c1")}</span>
            <span className="rounded-full bg-[#EAF3EE] px-2.5 py-[0.3125rem] text-[0.75rem]">{t("c2")}</span>
          </div>
        </div>
      </Reveal>
    </div>
  );
}
