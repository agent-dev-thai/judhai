"use client";

import { useTranslations } from "next-intl";

import { Link } from "@/i18n/navigation";

import { Cloud, Kite } from "./art";
import { Reveal } from "./reveal";

export function Statement() {
  const t = useTranslations("landing.stmt");
  const pill = "mx-2 inline-block rounded-full bg-[#EAF3EE] px-[1.125rem] text-primary hover:text-primary-hover";
  return (
    <section className="relative mx-auto max-w-[68rem] px-6 py-[clamp(4.5rem,10vw,8.75rem)]">
      <Cloud className="top-[clamp(1.5rem,4vw,3rem)] -left-16 w-36 opacity-90 max-lg:hidden" />
      <Kite className="lp-flo -right-10 bottom-[clamp(1rem,3vw,2.5rem)] w-12 opacity-80 max-lg:hidden" />
      <Cloud className="-right-20 top-[clamp(2.5rem,6vw,5rem)] w-24 opacity-70 max-lg:hidden" />
      <Reveal as="p" className="m-0 text-center font-heading text-[clamp(1.875rem,4vw,3.125rem)] leading-[1.35] font-normal">
        {t("a")}
        <Link href="/sources" className={pill}>{t("l1")}</Link>
        {t("b")}
        <Link href="/privacy" className={pill}>{t("l2")}</Link>
        {t("c")}
      </Reveal>
    </section>
  );
}
