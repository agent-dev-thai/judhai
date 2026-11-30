import { CircleSlashIcon, RotateCcwIcon } from "lucide-react";
import { useTranslations } from "next-intl";

import { Button } from "@/components/ui/button";

/** Shown under a reply that stopped before it was finished. Says nothing about why. */
export function IncompleteNotice({ onRetry }: { onRetry?: () => void }) {
  const t = useTranslations("answer");
  return (
    <div className="flex flex-wrap items-center gap-2 rounded-[16px] border border-dashed px-3 py-2 text-sm text-muted-foreground">
      <CircleSlashIcon className="size-4" aria-hidden />
      <p className="font-medium text-foreground">{t("incomplete")}</p>
      <p>{t("incompleteBody")}</p>
      {onRetry ? (
        <Button variant="outline" className="min-h-11 rounded-full" onClick={onRetry}>
          <RotateCcwIcon />
          {t("incompleteRetry")}
        </Button>
      ) : null}
    </div>
  );
}
