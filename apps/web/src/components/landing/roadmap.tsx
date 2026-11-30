"use client";

import { useTranslations } from "next-intl";
import { type ReactNode, useEffect, useRef, useState } from "react";


import { Ic, PhoneIc, ShieldIc } from "./icons";
import { Reveal } from "./reveal";
import { useParallax } from "./use-parallax";

const BORDER = "rgba(15,27,45,0.08)";
const CARD = "box-border rounded-[1.75rem] bg-white p-[1.625rem] shadow-[0_24px_60px_rgba(15,27,45,0.10),0_2px_6px_rgba(15,27,45,0.04)]";

type Pos = { l: string; t: string; w: string; k: number; d: number };
function Col({ p, i, children }: { p: Pos; i: number; children: (cls: string) => ReactNode }) {
  return (
    <div
      className="lp-col min-[73.8125rem]:absolute min-[73.8125rem]:top-(--t) min-[73.8125rem]:left-(--l) min-[73.8125rem]:w-(--w)"
      data-par={p.k * 6.5}
      style={{ ["--l" as string]: p.l, ["--t" as string]: p.t, ["--w" as string]: p.w }}
    >
      <Reveal style={{ transitionDelay: `${0.05 + i * 0.06}s` }}>
        <div className="lp-flo" style={{ animationDelay: `${p.d}s` }}>{children("")}</div>
      </Reveal>
    </div>
  );
}
const title = "mb-4 text-[1.0625rem] font-bold";

export function Roadmap() {
  const t = useTranslations("landing.roadmap");
  const collageRef = useRef<HTMLDivElement>(null);
  useParallax(collageRef);
  const [slot, setSlot] = useState(1);
  const [booked, setBooked] = useState(false);
  const [th, setTh] = useState<"idle" | "loading" | "done">("idle");
  const [st, setSt] = useState(0);
  useEffect(() => {
    if (th !== "loading") return;
    const id = setTimeout(() => setTh("done"), 1400);
    return () => clearTimeout(id);
  }, [th]);
  const times = ["09:30", "10:00", "13:30", "14:00"];
  const ages = t.raw("ages") as string[];
  const rates = ["600", "700", "800", "1,000"];
  const days = t.raw("days") as string[];
  const bars: [number, string][] = [[26, "#F3C14B"], [40, "#F08C3A"], [46, "#F08C3A"], [34, "#F08C3A"], [22, "#F3C14B"], [15, "#7CC27C"], [12, "#7CC27C"]];
  const em = t.raw("em") as string[];
  const reqSteps = t.raw("reqSteps") as string[];
  const mark = "absolute flex size-7 items-center justify-center rounded-full border-[0.1875rem] border-white bg-primary text-[0.75rem] font-bold text-white box-border shadow-[0_3px_8px_rgba(15,27,45,0.2)]";
  const doc = (
    <span className="flex h-[5.625rem] w-[4.375rem] shrink-0 -rotate-3 flex-col gap-[0.3125rem] rounded-[0.625rem] border bg-[#FAFAFA] p-2.5" style={{ borderColor: BORDER }}>
      <span className="h-[0.3125rem] w-1/2 rounded-[0.1875rem] bg-[#9AA3AF]" />
      <span className="h-[0.1875rem] rounded-[0.125rem] bg-[#D5D9DF]" /><span className="h-[0.1875rem] rounded-[0.125rem] bg-[#D5D9DF]" />
      <span className="h-[0.1875rem] w-[70%] rounded-[0.125rem] bg-[#D5D9DF]" />
      <span className="mt-auto h-2 w-[60%] rounded-[0.125rem] bg-[#F3C14B]" />
    </span>
  );
  return (
    <section id="roadmap" className="overflow-hidden pt-[clamp(5rem,10vw,8.75rem)]">
      <div className="mx-auto flex max-w-[80.5rem] flex-col items-center gap-4 px-6 text-center">
        <Reveal as="h2" className="m-0 font-heading text-[clamp(2.625rem,6vw,5rem)] leading-[1.1] font-normal">{t("h")}</Reveal>
        <p className="m-0 max-w-[40rem] text-[1.1875rem] leading-[1.6] text-[#3D4A5C]">{t("p")}</p>
      </div>
      <div
        className="lp-collage relative mt-[4.5rem] mb-10 h-[54rem]"
        ref={collageRef}
      >
        <Col i={0} p={{ l: "-5%", t: "5rem", w: "21.25rem", k: 4.8, d: 0 }}>{() => (
          <div className={CARD}>
            <div className={title}>{t("near")}</div>
            <div className="overflow-hidden rounded-[1.125rem] border" style={{ borderColor: BORDER }}>
              <div className="relative h-[9.375rem] overflow-hidden bg-[#E9EFE4]">
                <svg width="100%" height="100%" viewBox="0 0 360 150" preserveAspectRatio="xMidYMid slice" aria-hidden="true" className="absolute inset-0">
                  <path d="M0 30 C 60 20, 90 80, 40 150 L0 150 Z" fill="#B9DAF2" /><path d="M240 150 C 260 100, 330 90, 360 110 L360 150 Z" fill="#CFE6C3" />
                  <path d="M-10 80 C 120 60, 220 110, 370 70" stroke="#FFFFFF" strokeWidth="7" fill="none" /><path d="M170 -10 C 180 60, 150 110, 200 160" stroke="#FFFFFF" strokeWidth="6" fill="none" />
                </svg>
                <span className="absolute top-1/2 left-[26%] size-3.5 rounded-full border-[0.1875rem] border-white bg-[#2F6FED] box-content shadow-[0_0_0_7px_rgba(47,111,237,0.16)]" style={{ boxSizing: "content-box", width: 8, height: 8 }} />
                <span className={mark} style={{ left: "52%", top: "22%" }}>1</span>
                <span className={mark} style={{ left: "72%", top: "58%" }}>2</span>
                <span className="absolute top-2.5 right-2.5 flex size-8 items-center justify-center rounded-full bg-white shadow-[0_2px_6px_rgba(15,27,45,0.12)]" aria-label={t("expand")}>
                  <Ic size={14} stroke="#0F1B2D"><path d="M15 3h6v6M9 21H3v-6M21 3l-7 7M3 21l7-7" /></Ic>
                </span>
              </div>
              <div className="flex items-center gap-2.5 border-b px-3.5 py-3" style={{ borderColor: BORDER }}>
                <span className="flex-1"><span className="block text-[0.875rem] font-semibold">{t("place1")}</span><span className="block text-[0.75rem] text-[#5B6573]"><span className="font-semibold text-[#1E6B43]">{t("open")}</span>{t("until")}</span></span>
                <span className="text-[0.75rem] text-[#5B6573]">{t("d1")}</span>
              </div>
              <div className="flex items-center gap-2.5 px-3.5 py-3">
                <span className="flex-1"><span className="block text-[0.875rem] font-semibold">{t("place2")}</span><span className="block text-[0.75rem] text-[#5B6573]">{t("hours")}</span></span>
                <span className="text-[0.75rem] text-[#5B6573]">{t("d2")}</span>
              </div>
            </div>
          </div>
        )}</Col>
        <Col i={1} p={{ l: "26%", t: "1.25rem", w: "20rem", k: -3.6, d: -1.1 }}>{() => (
          <div className={CARD}>
            <div className={title}>{t("stepsT")}</div>
            <div className="rounded-[1.125rem] border px-3.5 py-0.5" style={{ borderColor: BORDER }}>
              {[1, 2, 3].map((n) => (
                <div key={n} className="flex gap-3 py-[0.6875rem]" style={n < 3 ? { borderBottom: `0.0625rem solid ${BORDER}` } : undefined}>
                  <span className="flex size-[1.625rem] shrink-0 items-center justify-center rounded-full bg-primary text-[0.8125rem] font-bold text-white">{n}</span>
                  <span><span className="block text-[0.9375rem] font-semibold">{t(`s${n}` as "s1")}</span><span className="block text-[0.8125rem] text-[#5B6573]">{t(`s${n}d` as "s1d")}</span></span>
                </div>
              ))}
            </div>
            <span className="mt-3 inline-flex items-center gap-[0.3125rem] rounded-full bg-[#E8F3EE] px-2.5 py-[0.3125rem] text-[0.75rem] font-semibold text-primary"><ShieldIc size={13} />{t("src")}</span>
          </div>
        )}</Col>
        <Col i={2} p={{ l: "54.5%", t: "0rem", w: "21.25rem", k: 2.8, d: -2.2 }}>{() => (
          <div className={CARD}>
            <div className={title}>{t("rightsT")}</div>
            <div className="rounded-[1.125rem] bg-[#E8F3EE] p-4"><span className="text-[0.8125rem] font-semibold text-[#0A4D37]">{t("rightsL")}</span><br /><span className="font-heading text-[2.875rem] leading-[1.1] font-bold text-primary">700</span><span className="text-[1.0625rem] font-semibold">{t("unitMonth")}</span></div>
            <div className="mt-3 overflow-hidden rounded-[1.125rem] border" style={{ borderColor: BORDER }}>
              {ages.map((a, j) => (
                <div key={a} className={`flex justify-between px-3.5 py-2 text-[0.875rem] ${j === 1 ? "bg-[#E8F3EE] font-bold" : ""}`} style={j < 3 ? { borderBottom: `0.0625rem solid ${BORDER}` } : undefined}><span>{a}</span><span>{rates[j]}</span></div>
              ))}
            </div>
          </div>
        )}</Col>
        <Col i={3} p={{ l: "86%", t: "6.875rem", w: "21.25rem", k: 4.4, d: -3.3 }}>{() => (
          <div className={CARD}>
            <div className={title}>{t("dustT")}</div>
            <div className="flex items-center gap-3.5">
              <span className="flex size-[4.5rem] shrink-0 flex-col items-center justify-center rounded-full bg-[#F08C3A] text-white"><span className="font-heading text-[1.625rem] leading-none font-bold">52</span><span className="text-[0.625rem]">µg/m³</span></span>
              <span className="text-[0.875rem] leading-normal"><b>{t("dustL")}</b><br /><span className="text-[#5B6573]">{t("dustA")}</span></span>
            </div>
            <div className="mt-3.5 flex h-[4.125rem] items-end gap-[0.3125rem]">
              {bars.map(([h, c], j) => (
                <span key={j} className="flex flex-1 flex-col items-center gap-1"><span className="w-full rounded-[0.3125rem]" style={{ height: h, background: c }} /><span className="text-[0.625rem] text-[#5B6573]">{days[j]}</span></span>
              ))}
            </div>
          </div>
        )}</Col>
        <Col i={4} p={{ l: "-3%", t: "30.1875rem", w: "20rem", k: 3.2, d: -4.4 }}>{() => (
          <div className={CARD}>
            <div className={title}>{t("letterT")}</div>
            <div className="flex gap-3.5">
              {doc}
              <span className="flex-1">
                <span className="block font-heading text-[1rem] leading-[1.35] font-bold">{t("letterH")}</span>
                <span className="flex gap-2.5 pt-1.5 text-[0.8125rem]"><span className="w-11 text-[#5B6573]">{t("amount")}</span><b>{t("amountV")}</b></span>
                <span className="flex gap-2.5 pt-1.5 text-[0.8125rem]"><span className="w-11 text-[#5B6573]">{t("within")}</span><b>{t("withinV")}</b></span>
              </span>
            </div>
          </div>
        )}</Col>
        <Col i={5} p={{ l: "26%", t: "22.5rem", w: "20rem", k: -2.4, d: -5.5 }}>{() => (
          <div className={CARD}>
            <div className={title}>{t("bookT")}</div>
            <div className="grid grid-cols-2 gap-2">
              {times.map((x, j) => (
                <button key={x} type="button" onClick={() => { setSlot(j); setBooked(false); }} className="h-[2.625rem] cursor-pointer rounded-xl border text-[0.9375rem] font-semibold transition-all duration-200" style={{ borderColor: j === slot ? "#0B6B4B" : "#D5DAE1", background: j === slot ? "#0B6B4B" : "#FFFFFF", color: j === slot ? "#FFFFFF" : "#0F1B2D" }}>{x}</button>
              ))}
            </div>
            <button type="button" onClick={() => setBooked(true)} className="mt-3 h-[2.875rem] w-full cursor-pointer rounded-[1.4375rem] border-none bg-foreground text-[0.9375rem] font-semibold text-white">{booked ? t("bookedAt", { time: times[slot] }) : `${t("book")} ${times[slot]}`}</button>
          </div>
        )}</Col>
        <Col i={6} p={{ l: "86%", t: "25.6875rem", w: "21.25rem", k: 3.6, d: -6.6 }}>{() => (
          <div className={CARD}>
            <div className={title}>{t("emT")}</div>
            <div className="flex flex-col gap-2">
              {["1669", "191", "1323"].map((n, j) => {
                const red = j < 2;
                return (
                  <a key={n} href={`tel:${n}`} className={`flex items-center gap-3 rounded-[0.875rem] px-3.5 py-2.5 ${red ? "bg-[#B42318] text-white hover:text-white" : "border bg-white text-foreground hover:text-foreground"}`} style={red ? undefined : { borderColor: BORDER }}>
                    <span className="min-w-[3.375rem] font-heading text-[1.375rem] font-bold">{n}</span><span className="flex-1 text-[0.8125rem]">{em[j]}</span><PhoneIc stroke={red ? "#FFFFFF" : "#0F1B2D"} />
                  </a>
                );
              })}
            </div>
          </div>
        )}</Col>
        <Col i={7} p={{ l: "54.5%", t: "24rem", w: "14.375rem", k: 5.2, d: -7.7 }}>{() => (
          <div className={`${CARD} rounded-full py-3.5 pr-5 pl-3.5`}>
            <button type="button" onClick={() => th === "idle" ? setTh("loading") : setTh("idle")} className="flex w-full cursor-pointer items-center gap-3.5 border-none bg-transparent p-0 text-left">
              <span className="flex size-12 items-center justify-center rounded-full transition-colors duration-300" style={{ background: th === "done" ? "#0B6B4B" : th === "loading" ? "#5B6573" : "#0F1B2D" }}>
                {th === "loading" ? <span className="lp-spin size-4 rounded-full border-2 border-white/40 border-t-white" /> : <ShieldIc size={22} stroke="#FFFFFF" />}
              </span>
              <span className="text-[1.0625rem] font-bold text-foreground">{th === "idle" ? t("thaid") : th === "loading" ? t("thaidLoading") : t("thaidDone")}</span>
            </button>
          </div>
        )}</Col>
        <Col i={8} p={{ l: "54.5%", t: "31.875rem", w: "21.25rem", k: -3.2, d: -8.8 }}>{() => (
          <div className={CARD}>
            <div className="flex items-center gap-3.5">
              <span className="flex h-12 w-10 items-center justify-center rounded-lg bg-primary"><Ic size={18} stroke="#FFFFFF"><path d="M19 14c1.5-1.5 3-3.2 3-5.5A5.5 5.5 0 0 0 16.5 3c-1.8 0-3 .5-4.5 2-1.5-1.5-2.7-2-4.5-2A5.5 5.5 0 0 0 2 8.5c0 2.3 1.5 4 3 5.5l7 7z" /></Ic></span>
              <span><span className="block text-[1rem] font-bold">{t("reqT")}</span><span className="block text-[0.8125rem] text-[#5B6573]">{t("reqD")}</span></span>
            </div>
            <button type="button" aria-label={t("reqNext")} onClick={() => setSt((st + 1) % 3)} className="mt-4 grid w-full cursor-pointer grid-cols-3 gap-1.5 border-none bg-transparent p-0">
              {reqSteps.map((x, j) => (
                <span key={x} className="flex flex-col items-center gap-2">
                  <span className="h-[0.3125rem] w-full rounded-[0.1875rem] transition-colors duration-400" style={{ background: j < st ? "#0B6B4B" : j === st ? "#7FBFA0" : "#E2E5EA" }} />
                  <span className="text-[0.8125rem]" style={{ fontWeight: j <= st ? 700 : 400, color: j <= st ? "#0F1B2D" : "#5F6B7A" }}>{x}</span>
                </span>
              ))}
            </button>
          </div>
        )}</Col>
        <Col i={9} p={{ l: "26%", t: "40rem", w: "20rem", k: 2, d: -9.9 }}>{() => (
          <div className={`${CARD} bg-primary! text-white`}>
            <div className="text-[0.75rem] opacity-80">{t("sumL")}</div>
            <div className="mb-2.5 font-heading text-[1.25rem] font-bold">{t("sumT")}</div>
            <div className="rounded-[0.875rem] bg-white/12 px-3.5 py-0.5 text-[0.8125rem]">
              {([["goto", "goV"], ["take", "takeV"], ["money", "moneyV"]] as const).map(([a, b], j) => (
                <div key={a} className="flex gap-3 py-[0.4375rem]" style={j ? { borderTop: "0.0625rem solid rgba(255,255,255,0.18)" } : undefined}><span className="w-11 opacity-80">{t(a)}</span><b>{t(b)}</b></div>
              ))}
            </div>
          </div>
        )}</Col>
        <Col i={10} p={{ l: "54.5%", t: "44.75rem", w: "18.75rem", k: -4.4, d: -11 }}>{() => (
          <div className={`${CARD} rounded-[1.375rem] bg-[#FDECEC]! px-[1.125rem] py-4`}>
            <div className="flex gap-3 text-[#7A1E1E]">
              <Ic size={22} stroke="#B42318"><circle cx="12" cy="12" r="9.5" /><path d="M12 7.5v5M12 16.2h.01" /></Ic>
              <span className="text-[0.875rem] leading-[1.45]"><b>{t("floodT")}</b><br />{t("floodD")}</span>
            </div>
          </div>
        )}</Col>
      </div>
    </section>
  );
}
