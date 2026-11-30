"use client";

import { useTranslations } from "next-intl";
import type { ComponentProps, ReactNode } from "react";

import { Card } from "@/components/ui/card";
import { cn } from "cn";
import { ShieldCheckIcon } from "./icons";

export type PlacesTone = "success" | "info" | "warning" | "destructive";

/** Solid fills (bars, circles) and the text colour that reads on them. */
export const toneSolid: Record<PlacesTone, string> = {
  success: "bg-primary text-primary-foreground",
  info: "bg-info text-background",
  warning: "bg-warning text-background",
  destructive: "bg-destructive text-background",
};

/** Stack of one block's card plus the chips and notes that sit under it (design gap 10px). */
export function Stack({ className, ...props }: ComponentProps<"div">) {
  return <div className={cn("flex w-full min-w-0 flex-col gap-2.5 leading-[normal]", className)} {...props} />;
}

/** The design's white card: 20px radius, hairline border, 16px padding. */
export function Panel({ className, ...props }: ComponentProps<typeof Card>) {
  return (
    <Card
      className={cn(
        "min-w-0 gap-3 rounded-[20px] border border-border p-4 text-[0.875rem] ring-0",
        className,
      )}
      {...props}
    />
  );
}

/** Small neutral "ข้อมูลจำลอง" marker for sample data. */
export function MockBadge() {
  const t = useTranslations("blocks.places");
  return (
    <p className="text-xs text-muted-foreground">{t("mock")}</p>
  );
}

/**
 * Green "checked source" pill under live blocks. A source that is not a Thai government site (`official`
 * false, e.g. Open-Meteo) gets a plain grey pill without the shield, so it never reads as official.
 */
export function SourceChip({ source, official = true }: { source: string; official?: boolean }) {
  const t = useTranslations("blocks.places");
  return (
    <div className="flex flex-wrap gap-1.5">
      <span
        className={
          official
            ? "inline-flex items-center gap-[5px] rounded-full bg-accent px-2.5 py-[5px] text-[0.8125rem] font-semibold text-accent-foreground"
            : "inline-flex items-center gap-[5px] rounded-full bg-muted px-2.5 py-[5px] text-[0.8125rem] font-semibold text-muted-foreground"
        }
      >
        {official ? <ShieldCheckIcon size={14} className="shrink-0" /> : null}
        <span className="sr-only">{t("sourceLabel")}</span>
        {source}
      </span>
    </div>
  );
}

export function BigNumber({ children, className }: { children: ReactNode; className?: string }) {
  return <span className={cn("font-heading tabular-nums", className, "leading-none")}>{children}</span>;
}
