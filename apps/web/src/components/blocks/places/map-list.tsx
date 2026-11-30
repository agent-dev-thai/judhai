"use client";

import { useTranslations } from "next-intl";
import { useId, useRef, useState } from "react";

import type { Place } from "../types";
import { PlaceMapButton } from "@/components/map/map-overlay";
import { RealMap } from "@/components/map/real-map";
import { hasCoords, usePlacesByDistance } from "@/components/map/use-places-by-distance";
import { cn } from "cn";
import { ChevronRightIcon } from "./icons";
import { PlaceDetail } from "./place-card";
import { PlaceExtras } from "./place-extras";
import { Panel, Stack } from "./shared";

/** Design's pin centres for the 340 x 120 panel, in percent. Used when places carry no coordinates. */
const presetPins = [
  { x: 56.8, y: 29.2 },
  { x: 77.4, y: 74.2 },
  { x: 33, y: 62 },
  { x: 62, y: 84 },
  { x: 40, y: 24 },
];

/** Pin centres in percent of the panel. Real coordinates when every place has them, else the design's layout. */
export function pinPositions(places: Place[]): { x: number; y: number }[] {
  const n = places.length;
  const hasAll = n > 0 && places.every((p) => p.lat !== undefined && p.lng !== undefined);
  if (hasAll) {
    const lats = places.map((p) => p.lat as number);
    const lngs = places.map((p) => p.lng as number);
    const [minLat, maxLat] = [Math.min(...lats), Math.max(...lats)];
    const [minLng, maxLng] = [Math.min(...lngs), Math.max(...lngs)];
    const norm = (v: number, lo: number, hi: number) => (hi === lo ? 0.5 : (v - lo) / (hi - lo));
    return places.map((p) => ({
      x: 14 + norm(p.lng as number, minLng, maxLng) * 72,
      y: 22 + (1 - norm(p.lat as number, minLat, maxLat)) * 56,
    }));
  }
  return places.map((_, i) => presetPins[i % presetPins.length]);
}

/** "เปิดอยู่ · ถึง 20:00" for "until" hours, otherwise the hours text as written. */
export function openLine(place: Place, openLabel: string, closedLabel: string): string {
  if (!place.open) return `${closedLabel} · ${place.hours}`;
  return /^(ถึง|until)/i.test(place.hours) ? `${openLabel} · ${place.hours}` : place.hours;
}

/** The design's stylised street panel (340 x 120), drawn as SVG so it scales with the card. */
function MapBackdrop({ showYou }: { showYou: boolean }) {
  return (
    <svg
      aria-hidden
      viewBox="0 0 340 120"
      preserveAspectRatio="xMidYMid slice"
      className="absolute inset-0 size-full"
    >
      <rect width="340" height="120" fill="#eeede8" />
      <rect x="-20" y="56" width="420" height="9" fill="#fff" transform="rotate(-8 190 60.5)" />
      <rect x="140" y="-20" width="8" height="180" fill="#fff" transform="rotate(14 144 70)" />
      {showYou ? (
        <>
          <rect x="84" y="52" width="20" height="20" rx="7" fill="#fff" />
          <rect x="87" y="55" width="14" height="14" rx="4" fill="#2f6fed" />
        </>
      ) : null}
    </svg>
  );
}

/** C08 */
export function MapList({ places: given, canBook }: { places: Place[]; canBook?: boolean }) {
  const t = useTranslations("blocks.places.map");
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const headingId = useId();
  const listRef = useRef<HTMLDivElement>(null);
  // Distances and order come from the visitor's position, computed here in the browser.
  const { places, user } = usePlacesByDistance(given);
  const realMap = places.length > 0 && places.every(hasCoords);
  const pins = pinPositions(places);
  const selected = places.find((p) => p.id === selectedId) ?? null;
  const showYou = user !== null || places.some((p) => p.distanceKm !== undefined);

  const fallbackMap = (
    <>
      <MapBackdrop showYou={showYou} />
      {places.map((place, i) => (
        <button
          key={place.id}
          type="button"
          aria-label={t("pin", { n: i + 1, name: place.name })}
          aria-pressed={place.id === selectedId}
          onClick={() => setSelectedId(place.id)}
          style={{ left: `${pins[i].x}%`, top: `${pins[i].y}%` }}
          className="group absolute flex size-11 -translate-x-1/2 -translate-y-1/2 items-center justify-center rounded-full outline-none"
        >
          <span
            aria-hidden
            className={cn(
              "box-border flex size-[26px] items-center justify-center rounded-full border-[3px] border-white bg-[#0b6b4b] text-xs font-bold text-white transition-transform group-focus-visible:ring-3 group-focus-visible:ring-ring",
              place.id === selectedId && "scale-125 ring-2 ring-foreground",
            )}
          >
            {i + 1}
          </span>
        </button>
      ))}
    </>
  );

  if (places.length === 0) {
    return (
      <Stack>
        <Panel as="section" aria-label={t("title")}>
          <p className="text-[0.9375rem] text-muted-foreground">{t("empty")}</p>
        </Panel>
      </Stack>
    );
  }

  return (
    <Stack>
      <Panel as="section" aria-label={t("title")} className="gap-0 p-0">
        <div
          role={realMap ? undefined : "group"}
          aria-label={realMap ? undefined : t("mapLabel")}
          className="relative h-[120px] w-full overflow-hidden bg-[#eeede8] dark:bg-[#1b1f24]"
        >
          {realMap ? (
            <RealMap
              variant="panel"
              className="size-full"
              places={places.filter(hasCoords).map((p) => ({ id: p.id, name: p.name, lat: p.lat, lng: p.lng }))}
              selectedIndex={selectedId === null ? null : places.findIndex((p) => p.id === selectedId)}
              onSelect={(i) => setSelectedId(places[i].id)}
              user={user}
              label={t("mapLabel")}
              pinLabel={(n, name) => t("pin", { n, name })}
              skipLabel={t("skip")}
              onSkip={() => listRef.current?.querySelector<HTMLElement>("button")?.focus()}
              padding={[26, 26, 26, 26]}
              attributionBottom={2}
              fallback={fallbackMap}
            />
          ) : (
            fallbackMap
          )}
        </div>

        <div role="list" aria-label={t("listLabel")} ref={listRef}>
          {places.map((place, i) => (
            <div role="listitem" key={place.id} className={cn(i > 0 && "border-t border-border")}>
              <button
                type="button"
                aria-pressed={place.id === selectedId}
                onClick={() => setSelectedId(place.id)}
                className={cn(
                  "flex min-h-11 w-full items-center gap-2.5 px-3.5 py-3 text-left outline-none focus-visible:ring-3 focus-visible:ring-inset focus-visible:ring-ring",
                  place.id === selectedId && "bg-accent",
                )}
              >
                <span className="min-w-0 flex-1">
                  <span className="block text-[0.9375rem] font-semibold break-words">
                    {i + 1} · {place.name}
                  </span>
                  <span className="block text-[0.8125rem] text-muted-foreground">
                    {openLine(place, t("open"), t("closed"))}
                  </span>
                </span>
                {place.distanceKm !== undefined ? (
                  <span className="shrink-0 text-[0.8125rem] text-muted-foreground">{t("km", { km: place.distanceKm })}</span>
                ) : null}
                <ChevronRightIcon size={14} className="shrink-0 text-[#a0a7b1]" />
              </button>
            </div>
          ))}
        </div>
      </Panel>

      <div aria-live="polite">
        {selected ? (
          <Stack>
            <Panel as="section" aria-labelledby={headingId}>
              <PlaceDetail place={selected} canBook={canBook} headingId={headingId} />
            </Panel>
            <PlaceExtras key={selected.id} place={selected} canBook={canBook} />
          </Stack>
        ) : null}
      </div>
      <PlaceMapButton places={places} initialIndex={Math.max(0, places.findIndex((p) => p.id === selectedId))} />
    </Stack>
  );
}
