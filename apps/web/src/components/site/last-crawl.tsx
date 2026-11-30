"use client";

import { RotateCcwIcon } from "lucide-react";
import { useTranslations } from "next-intl";

import { LocalDate } from "@/components/site/local-date";
import { Button } from "@/components/ui/button";
import { useRemote } from "@/hooks/use-remote";
import { getHealth } from "@/lib/api";

/**
 * Date of the last crawl from the API; nothing while loading or when no crawl
 * has run. If the API is unreachable it shows nothing, or, with
 * `whenUnavailable="retry"`, says so and offers Retry.
 */
export function LastCrawl({
  whenUnavailable = "hide",
}: {
  whenUnavailable?: "hide" | "retry";
}) {
  const t = useTranslations("footer");
  const tc = useTranslations("common");
  const health = useRemote(getHealth);
  const date = health.data?.last_crawl_at;

  if (date) {
    return (
      <p>{t.rich("lastCrawl", { date: () => <LocalDate value={date} /> })}</p>
    );
  }

  if (health.status === "error" && whenUnavailable === "retry") {
    return (
      <p className="flex flex-wrap items-center gap-x-2">
        {t("lastCrawlError")}
        <Button variant="ghost" className="min-h-11" onClick={health.retry}>
          <RotateCcwIcon />
          {tc("retry")}
        </Button>
      </p>
    );
  }

  return null;
}
