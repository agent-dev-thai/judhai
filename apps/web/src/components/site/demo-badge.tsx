"use client";

import { useTranslations } from "next-intl";

import { Badge } from "@/components/ui/badge";
import { useRemote } from "@/hooks/use-remote";
import { getHealth } from "@/lib/api";

/**
 * The demo status. "Demo, not a government service" is always shown, before
 * the API answers and when it does not. The offline note is added only when
 * the API reports the scripted (fake) provider. Badges wrap instead of
 * forcing one line, so the header stays inside a narrow viewport.
 */
export function DemoBadge() {
  const t = useTranslations("header");
  const health = useRemote(getHealth);

  return (
    <div className="flex flex-wrap items-center gap-1">
      {/* Neutral: it is a plain fact about the site, not a warning about the page. */}
      <Badge variant="secondary" className="h-auto py-1 whitespace-normal">
        {t("demoStatus")}
      </Badge>
      {health.data?.provider === "fake" ? (
        <Badge variant="outline" className="h-auto py-1 whitespace-normal">
          {t("demoMode")}
        </Badge>
      ) : null}
    </div>
  );
}
