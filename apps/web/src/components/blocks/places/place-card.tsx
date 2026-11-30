"use client";

import { useTranslations } from "next-intl";

import { useBlockActions } from "../context";
import type { Place } from "../types";
import { PlaceMapButton } from "@/components/map/map-overlay";
import { cn } from "cn";
import { CalendarIcon, NavDiamondIcon, PhoneIcon } from "./icons";
import { PlaceExtras } from "./place-extras";
import { Panel, Stack } from "./shared";

export function navigateUrl(place: Place): string {
  const destination =
    place.lat !== undefined && place.lng !== undefined
      ? `${place.lat},${place.lng}`
      : encodeURIComponent(place.name);
  return `https://www.google.com/maps/dir/?api=1&destination=${destination}`;
}

const tile =
  "flex h-[58px] min-w-0 flex-col items-center justify-center gap-[3px] rounded-[16px] px-1 text-center text-[0.8125rem] font-semibold leading-tight outline-none focus-visible:ring-3 focus-visible:ring-ring disabled:opacity-50";

/** Name, opening state and the navigate / call / book tiles of one place. */
export function PlaceDetail({
  place,
  canBook,
  headingId,
}: {
  place: Place;
  canBook?: boolean;
  headingId?: string;
}) {
  const t = useTranslations("blocks.places.place");
  const { ask, interactive } = useBlockActions();
  const facts = [place.hours, place.distanceKm !== undefined ? t("km", { km: place.distanceKm }) : null].filter(Boolean);
  const tiles = 1 + (place.phone ? 1 : 0) + (canBook ? 1 : 0);

  return (
    <div className="flex min-w-0 flex-col gap-3">
      <div>
        <h3 id={headingId} className="font-heading text-xl leading-[normal] font-bold break-words">
          {place.name}
        </h3>
        <p className="text-[0.875rem] text-muted-foreground">
          <span className={cn("font-semibold", place.open ? "text-[#1e6b43] dark:text-primary" : "text-foreground")}>
            {place.open ? t("open") : t("closed")}
          </span>
          {facts.length > 0 ? ` · ${facts.join(" · ")}` : null}
        </p>
        {place.agency ? <p className="text-xs text-muted-foreground">{place.agency}</p> : null}
      </div>
      <div className="grid gap-2" style={{ gridTemplateColumns: `repeat(${tiles}, minmax(0, 1fr))` }}>
        <a
          href={navigateUrl(place)}
          target="_blank"
          rel="noopener noreferrer"
          className={cn(tile, "bg-primary text-primary-foreground hover:bg-primary-hover")}
        >
          <NavDiamondIcon />
          {place.travelMin !== undefined ? t("minutes", { min: place.travelMin }) : t("navigate")}
          <span className="sr-only">
            {place.travelMin !== undefined ? ` · ${t("navigate")}` : ""} {t("opensInNewTab")}
          </span>
        </a>
        {place.phone ? (
          <a href={`tel:${place.phone.replace(/[^\d+]/g, "")}`} className={cn(tile, "bg-accent text-accent-foreground")}>
            <PhoneIcon />
            {t("call")}
            <span className="sr-only"> {place.phone}</span>
          </a>
        ) : null}
        {canBook ? (
          <button
            type="button"
            className={cn(tile, "bg-accent text-accent-foreground")}
            disabled={!interactive || !ask}
            onClick={() => ask?.(t("bookAsk", { name: place.name }))}
          >
            <CalendarIcon />
            {t("book")}
          </button>
        ) : null}
      </div>
    </div>
  );
}

/** C09 */
export function PlaceCard({ place, canBook }: { place: Place; canBook?: boolean }) {
  return (
    <Stack>
      <Panel as="article" aria-label={place.name}>
        <PlaceDetail place={place} canBook={canBook} />
      </Panel>
      <PlaceExtras place={place} canBook={canBook} />
      <PlaceMapButton places={[place]} />
    </Stack>
  );
}
