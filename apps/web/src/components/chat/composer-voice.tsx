"use client";

import { useLocale, useTranslations } from "next-intl";

import { WaveformIcon } from "@/components/site/icons";
import { Link } from "@/i18n/navigation";
import { useVoiceAvailability } from "@/lib/voice/availability";
import { cn } from "@/lib/utils";

/**
 * The green voice button inside the composer pill: a 46px round icon on a phone, the "คุยด้วยเสียง"
 * pill from lg. Thai only, and only where voice can run; `forceShow` skips that check (dev demo).
 */
export function ComposerVoice({
  forceShow = false,
  className,
}: {
  forceShow?: boolean;
  className?: string;
}) {
  const t = useTranslations("voice");
  const thai = useLocale() === "th";
  const availability = useVoiceAvailability(thai && !forceShow);
  if (!forceShow && (!thai || !availability?.available)) return null;
  return (
    <Link
      href="/voice"
      aria-label={t("entry")}
      className={cn(
        "flex size-[46px] shrink-0 items-center justify-center rounded-full bg-primary text-[0.9375rem] font-semibold text-primary-foreground outline-none hover:bg-primary-hover focus-visible:ring-3 focus-visible:ring-ring lg:h-12 lg:w-auto lg:gap-2 lg:pr-[18px] lg:pl-3.5",
        className,
      )}
    >
      <WaveformIcon aria-hidden className="size-[22px] lg:size-5" />
      <span className="max-lg:sr-only">{t("entry")}</span>
    </Link>
  );
}
