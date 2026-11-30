"use client";

import { useTranslations } from "next-intl";

import { Link } from "@/i18n/navigation";

import { FooterSkyline } from "./art";

// One per `landing.footer.nav` label, in order. Every target is a real page (or the roadmap section).
const HREFS = ["/how-it-works", "/privacy", "#roadmap", "/sources"];

export function Footer() {
  const t = useTranslations("landing.footer");
  const nav = t.raw("nav") as string[];
  return (
    <footer className="relative flex flex-col items-center gap-[1.375rem] border-t border-[#E2E5EA] px-6 pt-14 pb-[8.125rem] text-center">
      <nav className="flex flex-wrap justify-center gap-x-7 gap-y-2.5 text-[1rem]">
        {nav.map((x, i) => <Link key={x} href={HREFS[i]} className="text-foreground hover:text-primary-hover">{x}</Link>)}
      </nav>
      <div className="text-[0.9375rem] text-[#3D4A5C]">{t("by")} <b className="text-foreground">{t("bma")}</b></div>
      <div className="flex flex-wrap justify-center gap-x-[1.375rem] gap-y-2 text-[0.875rem] text-[#3D4A5C]">
        <Link href="/privacy" className="text-[#3D4A5C]">{t("pdpa")}</Link>
        <span>{t("langs")}</span>
      </div>
      <div className="max-w-[35rem] text-[0.8125rem] leading-[1.6] text-[#5F6B7A]">{t("disc")}</div>
      <FooterSkyline />
    </footer>
  );
}
