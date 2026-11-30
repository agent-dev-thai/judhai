"use client";

import { useTranslations } from "next-intl";

import { LINE_ADD_URL } from "@/lib/line-link";

import { LineIc } from "./icons";
import { Reveal } from "./reveal";

const TICK = (
  <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="#0B6B4B" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    <path d="M5 12l5 5 9-10" />
  </svg>
);

export function LineSection() {
  const t = useTranslations("landing.line");
  const items = t.raw("items") as string[];
  return (
    <section className="px-4 pb-[clamp(2rem,4vw,3rem)]">
      <div className="mx-auto grid max-w-[68rem] items-center gap-6 rounded-[2rem] bg-[#EAF3EE] px-[clamp(1.5rem,4vw,3rem)] py-[clamp(1.75rem,3.5vw,2.5rem)] md:grid-cols-[1fr_auto]">
        <div className="flex flex-col items-start gap-3.5">
          <Reveal as="h2" className="m-0 font-heading text-[clamp(1.625rem,3vw,2.25rem)] leading-[1.2] font-normal">
            {t("title")}
          </Reveal>
          <p className="m-0 text-[1.0625rem] leading-normal text-[#3D4A5C]">{t("sub")}</p>
          <ul className="m-0 flex list-none flex-col gap-2 p-0">
            {items.map((x) => (
              <li key={x} className="flex items-center gap-3 text-[1.0625rem] leading-[1.45] text-foreground">
                <span className="flex size-6 shrink-0 items-center justify-center rounded-full bg-white">{TICK}</span>
                {x}
              </li>
            ))}
          </ul>
          <a
            href={LINE_ADD_URL}
            target="_blank"
            rel="noopener noreferrer"
            className="mt-1 flex h-12 items-center gap-2.5 rounded-full bg-[#06C755] px-5 text-[1rem] font-semibold text-white hover:bg-[#05b34c]"
          >
            <LineIc size={22} />
            {t("add")}
          </a>
        </div>
        <div className="flex flex-col items-center gap-2 max-md:hidden">
          <div className="rounded-[1.25rem] bg-white p-3 shadow-[0_8px_24px_rgba(11,107,75,0.12)]">
            {/* eslint-disable-next-line @next/next/no-img-element -- a tiny static SVG; next/image adds nothing */}
            <img src="/line/qr.svg" alt={t("qrAlt")} width={136} height={136} className="block size-34" />
          </div>
          <div className="text-[0.875rem] font-semibold text-foreground">{t("scan")}</div>
        </div>
      </div>
    </section>
  );
}
