"use client";

import { MicIcon } from "lucide-react";
import { useLocale, useTranslations } from "next-intl";

import { buttonVariants } from "@/components/ui/button";
import { Link } from "@/i18n/navigation";
import { useVoiceAvailability } from "@/lib/voice/availability";
import { cn } from "@/lib/utils";

/**
 * The round green mic button that opens voice mode. Thai only, and only where voice can run (it is
 * hidden with the fake provider or without the voice keys).
 */
export function VoiceEntry({ className }: { className?: string }) {
  const t = useTranslations("voice");
  const thai = useLocale() === "th";
  const availability = useVoiceAvailability(thai);
  if (!thai || !availability?.available) return null;
  return (
    <Link
      href="/voice"
      aria-label={t("entry")}
      className={cn(
        buttonVariants({ variant: "default" }),
        // The design's round green mic button, bottom-right on every screen size.
        "fixed right-4 bottom-4 z-30 size-16 rounded-full p-0 shadow-lg md:right-8 md:bottom-8 md:size-[72px] [&_svg:not([class*='size-'])]:size-7",
        className,
      )}
    >
      <MicIcon aria-hidden />
    </Link>
  );
}
