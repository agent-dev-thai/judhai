"use client";

import { Bus, Ship, TramFront } from "lucide-react";
import { useTranslations } from "next-intl";
import { useId } from "react";

import type { TransitLeg } from "../types";
import { cn } from "cn";
import { TrainIcon, WalkIcon } from "./icons";
import { BigNumber, MockBadge, Panel, Stack } from "./shared";

const icons = { walk: WalkIcon, bts: TrainIcon, mrt: TramFront, bus: Bus, boat: Ship } as const;
const modeFill: Record<TransitLeg["mode"], string> = {
  walk: "bg-muted-foreground text-white",
  bts: "bg-[#4c9a2a] text-white",
  mrt: "bg-info text-background",
  bus: "bg-warning text-background",
  boat: "bg-info text-background",
};

/** C35 */
export function Transit({
  destination,
  totalMin,
  legs,
  busMin,
  mock,
}: {
  destination: string;
  totalMin: number;
  legs: TransitLeg[];
  busMin?: number;
  mock?: boolean;
}) {
  const t = useTranslations("blocks.places.transit");
  const id = useId();
  const rail = legs.some((l) => l.mode === "bts" || l.mode === "mrt");
  return (
    <Stack>
      <Panel as="section" aria-labelledby={id} className="gap-0">
        <div className="flex flex-wrap items-baseline justify-between gap-x-3 pb-3">
          <h3 id={id} className="min-w-0 text-[0.9375rem] font-bold break-words">
            {t("to", { destination })}
          </h3>
          <BigNumber className="text-[1.375rem] font-bold text-primary">{t("minutes", { min: totalMin })}</BigNumber>
        </div>
        <ol>
          {legs.map((leg, i) => {
            const Icon = icons[leg.mode];
            return (
              <li key={`${i}-${leg.title}`} className="flex gap-3">
                <div aria-hidden className="flex flex-col items-center">
                  <span className={cn("flex size-[30px] shrink-0 items-center justify-center rounded-full", modeFill[leg.mode])}>
                    <Icon className="size-4" strokeWidth={2.2} size={16} />
                  </span>
                  <span className="min-h-3.5 w-0.5 flex-1 bg-[#d5d9df] dark:bg-border" />
                </div>
                <div className="min-w-0 pt-1 pb-3.5 text-[0.875rem] leading-[1.45] break-words">
                  <b>
                    <span className="sr-only">{t(`mode.${leg.mode}`)}: </span>
                    {leg.title}
                  </b>
                  {leg.detail ? (
                    <>
                      <br />
                      <span className="text-muted-foreground">{leg.detail}</span>
                    </>
                  ) : null}
                </div>
              </li>
            );
          })}
        </ol>
        <div className="flex flex-wrap gap-2 pt-1">
          <span className="rounded-full bg-accent px-3 py-[7px] text-[0.8125rem] font-semibold text-accent-foreground">
            {rail ? t("railTotal", { min: totalMin }) : t("totalOnly", { min: totalMin })}
          </span>
          {busMin !== undefined && rail ? (
            <span className="rounded-full border border-border bg-background px-3 py-[7px] text-[0.8125rem]">
              {t("busTotal", { min: busMin })}
            </span>
          ) : null}
        </div>
      </Panel>
      {mock ? <MockBadge /> : null}
    </Stack>
  );
}
