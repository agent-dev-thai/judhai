"use client";

import { useTranslations } from "next-intl";
import { useEffect, useState } from "react";

import { Ghost } from "./art";
import { lines, Reveal } from "./reveal";

export const tabCls = (on: boolean) =>
  `h-11 cursor-pointer rounded-full border px-[1.125rem] text-[1rem] font-semibold transition-colors duration-250 ${on ? "border-foreground bg-foreground text-white" : "border-[#D5DAE1] bg-white text-foreground"}`;

const bubble = "self-end rounded-[1.25rem] bg-[#EFEFF1] text-foreground";

export function Persona() {
  const t = useTranslations("landing.per");
  const tabs = t.raw("tabs") as { label: string; title: string; desc: string }[];
  const pts = t.raw("teenPoints") as string[];
  const [per, setPer] = useState(3);
  const [auto, setAuto] = useState(true);
  useEffect(() => {
    if (!auto) return;
    const id = setInterval(() => setPer((p) => (p + 1) % tabs.length), 4200);
    return () => clearInterval(id);
  }, [auto, tabs.length]);
  const cur = tabs[per];
  return (
    <section className="mx-auto max-w-[80.5rem] px-6 pb-[clamp(4.5rem,9vw,7.5rem)]">
      <Reveal className="flex flex-wrap items-center gap-12 relative isolate overflow-hidden rounded-[2.5rem] bg-[#F4F5F7] p-[clamp(2rem,5vw,4rem)] max-sm:gap-8 max-sm:p-6">
        <Ghost name="watarun" className="right-[30%] -bottom-2 h-[42%] opacity-45 max-lg:hidden" />
        <div className="flex min-w-0 flex-[1_1_380px] flex-col gap-5">
          <h2 className="m-0 font-heading text-[clamp(2.125rem,4vw,3.25rem)] leading-[1.15] font-normal">{lines(t("h"))}</h2>
          <p className="m-0 text-[1.1875rem] leading-[1.6] text-[#3D4A5C]">{t("p")}</p>
          <div className="flex flex-wrap gap-2" role="tablist">
            {tabs.map((p, j) => (
              <button key={p.label} role="tab" aria-selected={j === per} type="button" className={tabCls(j === per)} onClick={() => { setPer(j); setAuto(false); }}>
                {p.label}
              </button>
            ))}
          </div>
          <div className="h-1 overflow-hidden rounded-xs bg-[#E2E5EA]">
            <div className="h-full bg-primary transition-[width] duration-500" style={{ width: `${((per + 1) / tabs.length) * 100}%` }} />
          </div>
          <div key={per} className="lp-pin flex flex-col gap-1.5" aria-live="polite">
            <div className="font-heading text-[1.625rem] font-bold text-primary">{cur.title}</div>
            <div className="text-[1.125rem] leading-[1.6] text-[#3D4A5C]">{cur.desc}</div>
          </div>
        </div>
        <div className="mx-auto box-border h-[35rem] w-[20rem] max-w-full flex-[0_1_340px] rounded-[2.75rem] bg-foreground p-2.5">
          <div className="box-border flex size-full flex-col gap-3 overflow-hidden rounded-4xl bg-[#F4F5F7] px-4 py-[1.375rem]">
            <div key={per} className="lp-pin flex flex-col gap-2.5">
              {per === 0 && (
                <>
                  <div className={`${bubble} px-3 py-2 text-[0.9375rem]`}>{t("teenQ")}</div>
                  <div className="flex flex-col gap-2 rounded-2xl bg-white p-3.5 text-[0.9375rem]">
                    <b className="text-[1rem]">{t("teenSum")}</b>
                    {pts.map((p) => <div key={p}>{p}</div>)}
                  </div>
                  <div className="flex gap-2">
                    <span className="rounded-full bg-white px-3 py-[0.4375rem] text-[0.875rem] font-semibold">{t("share")}</span>
                    <span className="rounded-full bg-white px-3 py-[0.4375rem] text-[0.875rem] font-semibold">{t("save")}</span>
                  </div>
                </>
              )}
              {per === 1 && (
                <>
                  <div className={`${bubble} px-3 py-2 text-[0.9375rem]`}>{t("workQ")}</div>
                  <div className="flex flex-col gap-2 rounded-2xl bg-white p-3.5 text-[0.9375rem] leading-normal">
                    <div>{t("workA1")}<b>{t("workA2")}</b>{t("workA3")}</div>
                    <div className="rounded-[0.625rem] bg-[#F4F7F5] p-2.5">{t("workPrep")}</div>
                  </div>
                  <div className="rounded-xl bg-primary p-3 text-center text-[0.9375rem] font-bold text-white">{t("workCta")}</div>
                </>
              )}
              {per === 2 && (
                <>
                  <div className={`${bubble} px-3.5 py-2.5 text-[1.1875rem]`}>{t("oldQ")}</div>
                  <div className="rounded-2xl bg-white p-4 text-[1.375rem] leading-normal font-semibold">{t("oldA")}</div>
                  <div className="rounded-[0.875rem] bg-primary p-3.5 text-center text-[1.1875rem] font-bold text-white">{t("oldRead")}</div>
                  <div className="rounded-[0.875rem] border border-[#D5DAE1] bg-white p-3.5 text-center text-[1.1875rem] font-bold text-primary">{t("oldSend")}</div>
                </>
              )}
              {per === 3 && (
                <>
                  <div className="self-center rounded-full bg-[#FFF4E3] px-3 py-[0.3125rem] text-[0.8125rem] font-semibold text-[#8A5A0B]">{t("dialTag")}</div>
                  <div className={`${bubble} max-w-[85%] px-3 py-2 text-[0.9375rem]`}>{t("dialQ")}</div>
                  <div className="text-right text-[0.8125rem] text-[#3D4A5C]">{t("dialU")}</div>
                  <div className="rounded-2xl bg-white p-3.5 text-[0.9375rem] leading-[1.6]">{t("dialA")}</div>
                </>
              )}
            </div>
          </div>
        </div>
      </Reveal>
    </section>
  );
}
