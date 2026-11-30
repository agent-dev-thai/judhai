"use client";

import { CircleAlertIcon, RotateCcwIcon } from "lucide-react";
import { useTranslations } from "next-intl";

import { Alert, AlertAction, AlertDescription } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { useRemote } from "@/hooks/use-remote";
import { Link } from "@/i18n/navigation";
import { getCoverage } from "@/lib/api";
import { cn } from "@/lib/utils";

/**
 * Numbers come from `GET /coverage`, never a placeholder number. While
 * loading, the block keeps its height empty so the page does not jump. If the
 * API is unreachable the home page hides the block (docs/spec/02-ux.md); the
 * sources page passes `whenUnavailable="retry"` and says so, with Retry.
 */
export function CoverageStat({
  showLink = true,
  whenUnavailable = "hide",
}: {
  showLink?: boolean;
  whenUnavailable?: "hide" | "retry";
}) {
  const t = useTranslations("home.coverage");
  const tc = useTranslations("common");
  const coverage = useRemote(getCoverage);
  // Two lines of text, plus the 44px link when it is shown.
  const height = showLink ? "min-h-27" : "min-h-15";

  if (coverage.status === "loading" && !coverage.data) {
    return (
      <section
        data-slot="coverage-stat"
        aria-busy="true"
        className={cn("w-full rounded-[22px] bg-accent lg:rounded-3xl", height)}
      />
    );
  }

  if (!coverage.data) {
    if (whenUnavailable === "hide") {
      return null;
    }
    return (
      <Alert data-slot="coverage-stat" variant="destructive" className="rounded-[22px] border-foreground/8 p-4">
        <CircleAlertIcon />
        <AlertDescription>{t("error")}</AlertDescription>
        <AlertAction>
          <Button
            variant="outline"
            className="min-h-11 rounded-full"
            onClick={coverage.retry}
          >
            <RotateCcwIcon />
            {tc("retry")}
          </Button>
        </AlertAction>
      </Alert>
    );
  }

  const data = coverage.data;
  return (
    <section
      data-slot="coverage-stat"
      className={cn("flex flex-col items-start gap-1 rounded-[22px] bg-accent p-5 text-accent-foreground lg:rounded-3xl lg:p-6", height)}
    >
      <h2 className="text-[1.5rem] leading-snug font-normal text-balance lg:text-[1.75rem]">
        {t("title", { domains: data.domains })}
      </h2>
      <p className="text-foreground/80">
        {t("pages", {
          sites: data.domains_with_pages,
          pages: data.pages,
        })}
      </p>
      {showLink ? (
        <Link
          href="/sources"
          className="inline-flex min-h-11 items-center font-medium text-primary underline underline-offset-4"
        >
          {t("link")}
        </Link>
      ) : null}
    </section>
  );
}
