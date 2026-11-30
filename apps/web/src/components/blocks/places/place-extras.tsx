"use client";

import { useTranslations } from "next-intl";
import { useState } from "react";

import type { Place, TransitLeg } from "../types";
import { Button } from "@/components/ui/button";
import { hasCoords, useUserPosition } from "@/components/map/use-places-by-distance";
import { cn } from "cn";
import { sampleQueue, tripEstimate } from "@/lib/place-estimates";
import { LiveQueue } from "./live";
import { WalkIcon } from "./icons";
import { Transit } from "./transit";

/**
 * What sits under one place's detail (C09 card, the selected place of C08): the sample live queue (C10)
 * while a bookable office is open, and "how do I get there" (C35) once the reader's position is known.
 * Both are worked out here in the browser; the position never leaves it.
 */
export function PlaceExtras({ place, canBook }: { place: Place; canBook?: boolean }) {
  const t = useTranslations("blocks.places.transit");
  const user = useUserPosition();
  // Frozen at mount, so the sample does not change while the card is on screen.
  const [now] = useState(() => new Date());
  const [showTrip, setShowTrip] = useState(false);
  const queue = canBook && place.open ? sampleQueue(place.id, now) : null;
  const trip = user && hasCoords(place) ? tripEstimate(user, place) : null;

  if (!queue && !trip) return null;

  let legs: TransitLeg[] = [];
  // The leg title carries its minutes, as in the design ("เดิน 4 นาที"); the detail says where to.
  if (trip?.kind === "walk") {
    legs = [{ mode: "walk", title: t("walkLeg", { min: trip.walkMin }), detail: t("walkTo", { name: place.name, km: trip.km }), minutes: trip.walkMin }];
  } else if (trip) {
    legs = [
      { mode: "walk", title: t("walkLeg", { min: trip.toStopMin }), detail: t("toStop"), minutes: trip.toStopMin },
      {
        mode: "bus",
        title: t("ride", { min: trip.busMin }),
        detail: t("rideDetail", { name: place.name, taxi: trip.taxiMin, km: trip.km }),
        minutes: trip.busMin,
      },
    ];
  }

  return (
    <>
      {queue ? <LiveQueue office={place.name} {...queue} mock /> : null}
      {trip ? (
        <div className="flex flex-col gap-2.5">
          <div>
            <Button
              variant="outline"
              aria-expanded={showTrip}
              onClick={() => setShowTrip((open) => !open)}
              className={cn(
                "h-auto max-w-full rounded-full border-foreground/[0.08] bg-card px-3.5 py-[9px] text-sm leading-normal font-medium whitespace-normal text-foreground dark:border-foreground/[0.08] dark:bg-card",
                showTrip && "border-primary bg-accent text-accent-foreground dark:bg-accent",
              )}
            >
              <WalkIcon size={16} className="shrink-0" />
              {t("howToGo")}
            </Button>
          </div>
          {showTrip ? (
            <>
              <Transit destination={place.name} totalMin={trip.totalMin} legs={legs} />
              <p className="text-xs text-muted-foreground">{t("estimateNote")}</p>
            </>
          ) : null}
        </div>
      ) : null}
    </>
  );
}
