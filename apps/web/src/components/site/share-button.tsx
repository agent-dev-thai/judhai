"use client";

import { useTranslations } from "next-intl";
import { useState } from "react";

import { ShareIcon } from "@/components/site/icons";
import { GLASS } from "@/components/site/glass";
import { cn } from "@/lib/utils";

/** Shares the page link with the device's share sheet, or copies it. Wide screens only (the kit's desktop top bar). */
export function ShareButton({ className }: { className?: string }) {
  const t = useTranslations("header");
  const [copied, setCopied] = useState(false);

  async function share() {
    const url = window.location.href;
    try {
      if (typeof navigator.share === "function") {
        await navigator.share({ title: t("shareTitle"), url });
        return;
      }
      await navigator.clipboard.writeText(url);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 2000);
    } catch {
      // Cancelled or blocked: nothing to report.
    }
  }

  return (
    <>
      <button
        type="button"
        onClick={() => void share()}
        className={cn(
          GLASS,
          "flex h-11 items-center gap-2 rounded-full px-4 text-[0.9375rem] font-semibold text-foreground outline-none hover:bg-card focus-visible:ring-3 focus-visible:ring-ring",
          className,
        )}
      >
        <ShareIcon className="size-[18px]" />
        {t("share")}
      </button>
      <span role="status" className="sr-only">
        {copied ? t("linkCopied") : ""}
      </span>
    </>
  );
}
