"use client";

import { MapPinIcon, SearchCheckIcon, UserRoundIcon } from "lucide-react";
import { useLocale, useTranslations } from "next-intl";
import type { ReactNode } from "react";

import {
  HeartIcon,
  HomeIcon,
  IdCardIcon,
  LockIcon,
  PinIcon,
  ReceiptIcon,
  ShieldCheckIcon,
  WaveformIcon,
} from "@/components/site/icons";
import { Badge } from "@/components/ui/badge";
import { Link } from "@/i18n/navigation";
import { LINE_ADD_URL } from "@/lib/line-link";
import { useVoiceAvailability } from "@/lib/voice/availability";

// The phone shows id, elderly, house, tax; from lg the kit swaps tax for "in the city".
const TOPICS = [
  ["id", IdCardIcon, "flex"],
  ["elderly", HeartIcon, "flex"],
  ["house", HomeIcon, "flex"],
  ["tax", ReceiptIcon, "flex lg:hidden"],
  ["city", PinIcon, "hidden lg:flex"],
] as const;

// The two Bangkok services keep their own starters (see lib/starter.ts) beside the topic tiles.
const SERVICES = [
  { key: "report", icon: MapPinIcon, href: "/ask?start=report" },
  { key: "track", icon: SearchCheckIcon, href: "/ask?start=status" },
  { key: "profile", icon: UserRoundIcon, href: "/onboard" },
] as const;

/**
 * The app's empty state (kit boards 01 and 07). Phone: greeting, 2x2 topics, voice hint and reassurance,
 * with `chips` and the `composer` pinned to the bottom of the screen over a fade. From lg: greeting,
 * composer, one row of four topics, reassurance, all centred. The Bangkok services sit below the fold.
 * The composer and chips are slots, so the chat's own Prompt is reused; tiles send through `onAsk`.
 */
export function AppHome({
  composer,
  chips,
  onAsk,
}: {
  composer: ReactNode;
  chips: ReactNode;
  onAsk: (text: string) => void;
}) {
  const t = useTranslations("home");

  return (
    <div className="flex w-full flex-1 flex-col">
      <div className="mx-auto flex min-h-[calc(100dvh-84px)] w-full max-w-180 lg:max-w-5xl flex-col gap-[22px] px-5 pt-5 lg:min-h-[calc(100dvh-76px)] lg:justify-center lg:gap-8 lg:px-10 lg:pt-0 lg:pb-16">
        <div className="lg:text-center">
          <h1 className="text-[2.5rem] leading-[1.15] font-normal lg:hidden">
            {t("title")}
          </h1>
          <h1 className="hidden text-[3rem] leading-[1.15] font-normal lg:block">
            {t("titleLg")}
          </h1>
          <p className="mt-2 text-[1.1875rem] leading-normal text-muted-foreground lg:hidden">
            {t("subtitle")}
          </p>
          <p className="mt-2.5 hidden text-[1.0625rem] text-muted-foreground lg:block">
            {t("subtitleLg")}
          </p>
        </div>

        <div className="lg:order-3">
          <Topics onAsk={onAsk} />
        </div>

        <div className="lg:hidden">
          <VoiceHint />
        </div>

        <p className="flex items-center gap-1.5 text-[0.8125rem] text-muted-foreground lg:order-6 lg:hidden">
          <LockIcon className="size-3.5 shrink-0" />
          {t("reassurance")}
        </p>
        <p className="hidden items-center justify-center gap-2 text-[0.875rem] text-muted-foreground lg:order-6 lg:flex">
          <ShieldCheckIcon className="size-4 shrink-0 text-primary" />
          {t("reassuranceLg")}
        </p>

        {/* Phone: pinned to the bottom of the first screen over a fade. From lg it sits under the greeting. */}
        <div className="-mx-5 mt-auto bg-linear-to-b from-transparent to-background to-30% px-4 pt-[18px] pb-7 lg:order-2 lg:mx-0 lg:mt-0 lg:bg-none lg:p-0">
          <div className="flex w-full flex-col gap-3 lg:mx-auto lg:max-w-195 lg:gap-2.5">
            {/* Phone only: the desktop board has no example chips. */}
            <div className="lg:hidden">{chips}</div>
            {composer}
          </div>
        </div>
      </div>

      <section
        aria-labelledby="services-label"
        className="mx-auto flex w-full max-w-195 flex-col gap-2 px-5 pb-10 max-lg:max-w-180 lg:px-0"
      >
        <h2 id="services-label" className="sr-only">
          {t("servicesLabel")}
        </h2>
        <ul className="grid gap-2 sm:grid-cols-2">
          {SERVICES.map(({ key, icon: Icon, href }) => (
            <li key={key}>
              <Link
                href={href}
                className="flex h-full min-h-11 items-start gap-3 rounded-[20px] border border-foreground/8 bg-card p-3.5 text-foreground outline-none hover:bg-accent focus-visible:ring-3 focus-visible:ring-ring"
              >
                <Icon
                  aria-hidden
                  className="mt-0.5 size-6 shrink-0 text-primary"
                />
                <span className="flex flex-col gap-0.5">
                  <span className="flex flex-wrap items-center gap-2 text-[1.0625rem] leading-[1.35] font-semibold">
                    {t(`tiles.${key}.title`)}
                    {key === "profile" ? null : <Badge variant="secondary">{t("tiles.bangkokOnly")}</Badge>}
                  </span>
                  <span className="text-[0.875rem] leading-[1.4] text-muted-foreground">
                    {t(`tiles.${key}.description`)}
                  </span>
                </span>
              </Link>
            </li>
          ))}
        </ul>
        <a
          href={LINE_ADD_URL}
          target="_blank"
          rel="noopener noreferrer"
          className="mt-1 flex flex-wrap items-center gap-3 rounded-[20px] border border-foreground/8 bg-card p-3.5 text-foreground outline-none hover:bg-accent focus-visible:ring-3 focus-visible:ring-ring"
        >
          <span
            aria-hidden
            className="flex size-10 shrink-0 items-center justify-center rounded-xl bg-[#06C755]"
          >
            <svg width="22" height="22" viewBox="0 0 24 24" fill="#fff">
              <path d="M12 3C6.5 3 2 6.6 2 11c0 3.1 2 5.8 5 7.3-.1.9-.5 2.2-1.4 3.2 2.3-.3 4.2-1.4 5.3-2.3.4 0 .7.1 1.1.1 5.5 0 10-3.6 10-8S17.5 3 12 3z" />
            </svg>
          </span>
          <span className="flex min-w-40 flex-1 flex-col gap-0.5">
            <span className="text-[1.0625rem] leading-[1.35] font-semibold">
              {t("line.title")}
            </span>
            <span className="text-[0.875rem] leading-[1.4] text-muted-foreground">
              {t("line.description")}
            </span>
          </span>
          <span className="inline-flex h-10 items-center rounded-full bg-[#06C755] px-5 text-[0.9375rem] font-semibold text-white max-sm:w-full max-sm:justify-center">
            {t("line.cta")}
          </span>
        </a>
      </section>
    </div>
  );
}

/** The topic tiles: 2x2 on a phone, one row of four from lg. Each sends its question to the chat. */
function Topics({ onAsk }: { onAsk: (text: string) => void }) {
  const t = useTranslations("home");

  return (
    <section aria-labelledby="topics-label">
      <h2 id="topics-label" className="sr-only">
        {t("topicsLabel")}
      </h2>
      <ul className="grid grid-cols-2 gap-3 lg:mx-auto lg:max-w-195 lg:grid-cols-4">
        {TOPICS.map(([key, Icon, show]) => (
          <li key={key} className={show}>
            <button
              type="button"
              onClick={() => onAsk(t(`topics.${key}.question`))}
              className="flex min-h-11 w-full flex-col items-start gap-3.5 rounded-3xl border border-foreground/8 bg-card p-4 text-left text-foreground outline-none hover:bg-accent focus-visible:ring-3 focus-visible:ring-ring lg:gap-[18px] lg:rounded-[22px] lg:p-[18px]"
            >
              <span className="flex size-[42px] shrink-0 items-center justify-center rounded-[14px] bg-accent text-primary">
                <Icon className="size-[22px]" />
              </span>
              <span className="flex flex-col">
                <span className="text-[1.0625rem] leading-[1.35] font-semibold lg:text-[0.8125rem] lg:leading-normal lg:text-muted-foreground">
                  {t(`topics.${key}.title`)}
                </span>
                {key === "city" ? null : (
                  <span className="text-[0.875rem] leading-[1.4] text-muted-foreground lg:hidden">
                    {t(`topics.${key}.hint`)}
                  </span>
                )}
                <span className="hidden text-[1.0625rem] leading-[1.45] font-semibold lg:block">
                  {t(`topics.${key}.question`)}
                </span>
              </span>
            </button>
          </li>
        ))}
      </ul>
    </section>
  );
}

/** Says the green button speaks, only where voice can run (Thai, and the voice keys are set). */
function VoiceHint() {
  const t = useTranslations("home");
  const thai = useLocale() === "th";
  const availability = useVoiceAvailability(thai);
  if (!thai || !availability?.available) {
    return null;
  }
  return (
    <div className="flex items-center gap-3 rounded-[20px] bg-accent px-4 py-3.5">
      <span className="flex size-10 shrink-0 items-center justify-center rounded-full bg-primary text-primary-foreground">
        <WaveformIcon className="size-5" />
      </span>
      <p className="text-[0.9375rem] leading-[1.45] text-[#0A4D37]">
        {t("voiceHint")}
      </p>
    </div>
  );
}
