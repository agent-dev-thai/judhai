"use client";

import { useTranslations } from "next-intl";
import { useId, useRef, useState } from "react";

import { useBlockActions } from "@/components/blocks/context";
import { navigateUrl } from "@/components/blocks/places/place-card";
import {
  BackIcon,
  CalendarIcon,
  ClockIcon,
  DotsIcon,
  LocateIcon,
  NavDiamondIcon,
  PhoneIcon,
  ShareIcon,
  TextSizeIcon,
} from "@/components/blocks/places/icons";
import { SourceChip } from "@/components/blocks/places/shared";
import { cn } from "cn";
import { setUserPosition } from "@/lib/user-position";
import { MapArt, type MapPlace } from "./map-art";
import { RealMap } from "./real-map";
import { hasCoords, usePlacesByDistance } from "./use-places-by-distance";

const glass =
  "border border-foreground/[0.08] bg-card/[0.86] shadow-[0_4px_16px_rgba(15,27,45,0.07)] backdrop-blur-[18px] text-foreground";
const tile =
  "flex h-16 min-w-0 flex-col items-center justify-center gap-1 rounded-2xl text-[0.8125rem] font-semibold outline-none focus-visible:ring-3 focus-visible:ring-ring disabled:opacity-50";

/**
 * Board 04. Full-bleed stylised map with floating controls and a bottom sheet (mobile),
 * or map left / 420px panel right from 768px. `onClose` turns the back button into "close the overlay".
 */
export function PlaceMapScreen({
  places: given,
  initialIndex = 0,
  onClose,
}: {
  places: MapPlace[];
  initialIndex?: number;
  onClose?: () => void;
}) {
  const t = useTranslations("blocks.places.mapScreen");
  const tp = useTranslations("blocks.places.place");
  const tm = useTranslations("blocks.places.map");
  const { ask, interactive } = useBlockActions();
  const [index, setIndex] = useState(Math.min(Math.max(initialIndex, 0), Math.max(given.length - 1, 0)));
  const [big, setBig] = useState(false);
  const [checked, setChecked] = useState<Record<string, boolean>>({});
  const tabsId = useId();
  const sheet = useRef<HTMLElement>(null);
  const [recenter, setRecenter] = useState(0);
  const [locating, setLocating] = useState(false);
  const [locateFailed, setLocateFailed] = useState(false);
  // Distances and order come from the visitor's in-memory position, computed in the browser.
  const { places, user } = usePlacesByDistance(given);
  const realMap = places.length > 0 && places.every(hasCoords);
  const place = places[index];
  if (!place) return null;

  const checklist = place.checklist ?? [];
  const hours = place.hoursDetail ?? place.hours;
  const facts = [
    place.service,
    place.distanceKm !== undefined ? tp("km", { km: place.distanceKm }) : null,
  ].filter(Boolean);
  function locate() {
    if (user) return setRecenter((n) => n + 1);
    if (!navigator.geolocation) return setLocateFailed(true);
    setLocating(true);
    setLocateFailed(false);
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        setLocating(false);
        setUserPosition({ lat: pos.coords.latitude, lng: pos.coords.longitude });
        setRecenter((n) => n + 1);
      },
      () => {
        setLocating(false);
        setLocateFailed(true);
      },
      { enableHighAccuracy: false, timeout: 10000, maximumAge: 60000 },
    );
  }

  const fs = big ? "text-[1.125rem]" : "text-[0.9375rem]";

  async function share() {
    const url = navigateUrl(place);
    try {
      if (navigator.share) await navigator.share({ title: place.name, url });
      else await navigator.clipboard?.writeText(url);
    } catch {
      /* cancelled or unavailable */
    }
  }

  return (
    <div className="relative h-dvh w-full overflow-hidden bg-[#eeede8] font-sans dark:bg-[#1b1f24] text-foreground md:flex">
      <div className="absolute inset-x-0 top-0 z-[5] flex h-[84px] items-start justify-between px-4 pt-3.5 md:right-[420px]">
        <button
          type="button"
          aria-label={t("back")}
          onClick={onClose ?? (() => window.history.back())}
          className={cn(glass, "flex size-12 items-center justify-center rounded-full outline-none focus-visible:ring-3 focus-visible:ring-ring")}
        >
          <BackIcon size={22} />
        </button>
        <div className={cn(glass, "flex h-12 items-center rounded-full px-0.5")}>
          <button
            type="button"
            aria-label={t("textSize")}
            aria-pressed={big}
            onClick={() => setBig((v) => !v)}
            className={cn(
              "flex size-11 items-center justify-center rounded-full outline-none focus-visible:ring-3 focus-visible:ring-ring",
              big ? "bg-foreground text-background" : "bg-transparent",
            )}
          >
            <TextSizeIcon size={21} />
          </button>
          <button
            type="button"
            aria-label={t("more")}
            className="flex size-11 items-center justify-center rounded-full outline-none focus-visible:ring-3 focus-visible:ring-ring"
          >
            <DotsIcon size={22} />
          </button>
        </div>
      </div>

      <div className="absolute inset-x-0 top-0 h-[336px] md:relative md:inset-auto md:h-auto md:min-w-0 md:flex-1">
        <RealMapOrArt
          realMap={realMap}
          places={places}
          index={index}
          setIndex={setIndex}
          user={user}
          recenter={recenter}
          onSkip={() => sheet.current?.focus()}
          label={t("mapLabel")}
          skipLabel={t("skip")}
          pinLabel={(n, name) => tm("pin", { n, name })}
        />
      </div>

      <button
        type="button"
        aria-label={t("locate")}
        aria-busy={locating}
        onClick={locate}
        className={cn(
          glass,
          "absolute right-4 top-[250px] z-[5] flex size-12 items-center justify-center rounded-full text-[#2f6fed] outline-none focus-visible:ring-3 focus-visible:ring-ring md:top-auto md:right-[436px] md:bottom-6",
        )}
      >
        <LocateIcon size={22} />
      </button>

      {locateFailed ? (
        <p role="status" className={cn(glass, "absolute top-[200px] right-4 z-[5] max-w-[70%] rounded-2xl px-3 py-2 text-[0.8125rem] md:top-auto md:right-[436px] md:bottom-[84px]")}>
          {t("locateUnavailable")}
        </p>
      ) : null}

      <section
        ref={sheet}
        tabIndex={-1}
        aria-label={place.name}
        className="absolute inset-x-0 top-[310px] bottom-0 z-[6] flex outline-none flex-col gap-4 overflow-y-auto rounded-t-[32px] bg-card px-5 pt-2 pb-7 shadow-[0_-8px_30px_rgba(15,27,45,0.10)] md:relative md:inset-auto md:top-auto md:w-[420px] md:shrink-0 md:rounded-none md:border-l md:border-border md:shadow-none"
      >
        <div className="h-[5px] w-10 shrink-0 self-center rounded-[3px] bg-[#d5d9df] dark:bg-border md:hidden" />

        {places.length > 1 ? (
          <div
            role="tablist"
            aria-label={t("tabs")}
            className="grid shrink-0 gap-0.5 rounded-[14px] bg-muted p-[3px]"
            style={{ gridTemplateColumns: `repeat(${Math.min(places.length, 3)}, minmax(0, 1fr))` }}
          >
            {places.map((p, i) => (
              <button
                key={p.id}
                type="button"
                role="tab"
                id={`${tabsId}-${i}`}
                aria-selected={i === index}
                onClick={() => setIndex(i)}
                className={cn(
                  "h-9 min-w-0 truncate rounded-[11px] px-1 text-[0.9375rem] font-semibold outline-none focus-visible:ring-3 focus-visible:ring-ring",
                  i === index ? "bg-card shadow-[0_1px_4px_rgba(15,27,45,0.14)]" : "bg-transparent",
                )}
              >
                {i + 1} · {p.shortName ?? p.name}
              </button>
            ))}
          </div>
        ) : null}

        <div role="tabpanel" aria-labelledby={`${tabsId}-${index}`} className="flex flex-col gap-4">
          <div>
            <h2 className={cn("font-heading leading-[1.3] font-bold", big ? "text-[1.625rem]" : "text-[1.375rem]")}>
              {place.name}
            </h2>
            <p className={cn("leading-normal text-muted-foreground", fs)}>
              {facts.map((f) => `${f} · `).join("")}
              {place.open ? (
                <>
                  <span className="font-semibold text-[#1e6b43] dark:text-primary">{tp("open")}</span> {place.hours}
                </>
              ) : (
                <>
                  {tp("closed")} {place.hours}
                </>
              )}
            </p>
          </div>

          <div className="grid grid-cols-4 gap-2">
            <a
              href={navigateUrl(place)}
              target="_blank"
              rel="noopener noreferrer"
              className={cn(tile, "bg-primary text-primary-foreground hover:bg-primary-hover")}
            >
              <NavDiamondIcon size={21} />
              {place.travelMin !== undefined ? tp("minutes", { min: place.travelMin }) : tp("navigate")}
              <span className="sr-only"> {tp("navigate")} {tp("opensInNewTab")}</span>
            </a>
            {place.phone ? (
              <a href={`tel:${place.phone.replace(/[^\d+]/g, "")}`} className={cn(tile, "bg-accent text-accent-foreground")}>
                <PhoneIcon size={21} />
                {tp("call")}
                <span className="sr-only"> {place.phone}</span>
              </a>
            ) : (
              <span aria-hidden />
            )}
            <button
              type="button"
              className={cn(tile, "bg-accent text-accent-foreground")}
              onClick={() => {
                if (!interactive || !ask) return;
                ask(tp("bookAsk", { name: place.name }));
                // The reply lands in the chat behind the map, so the map steps aside.
                onClose?.();
              }}
            >
              <CalendarIcon size={21} />
              {tp("book")}
            </button>
            <button type="button" className={cn(tile, "bg-accent text-accent-foreground")} onClick={share}>
              <ShareIcon size={21} />
              {t("share")}
            </button>
          </div>

          {checklist.length > 0 ? (
            <div className="rounded-[20px] bg-[#f6f7f8] px-4 py-1 dark:bg-muted">
              <div className="pt-2.5 pb-0.5 text-[0.8125rem] font-semibold text-muted-foreground">{t("prepare")}</div>
              {checklist.map((item, i) => (
                <label
                  key={item}
                  className={cn(
                    "flex min-h-[46px] items-center gap-3 leading-[1.4]",
                    fs,
                    i < checklist.length - 1 && "border-b border-foreground/[0.08]",
                  )}
                >
                  <input
                    type="checkbox"
                    checked={!!checked[`${place.id}:${item}`]}
                    onChange={(e) => setChecked((c) => ({ ...c, [`${place.id}:${item}`]: e.target.checked }))}
                    className="m-0 size-[22px] shrink-0 accent-primary"
                  />
                  {item}
                </label>
              ))}
            </div>
          ) : null}

          <div className={cn("flex items-start gap-3 leading-[1.6] whitespace-pre-line text-muted-foreground", fs)}>
            <ClockIcon size={20} className="mt-[3px] shrink-0" />
            <span className="min-w-0">{hours}</span>
          </div>

          {place.agency ? <SourceChip source={place.agency} /> : null}
        </div>
      </section>
    </div>
  );
}

function RealMapOrArt({
  realMap,
  places,
  index,
  setIndex,
  user,
  recenter,
  onSkip,
  label,
  skipLabel,
  pinLabel,
}: {
  realMap: boolean;
  places: MapPlace[];
  index: number;
  setIndex: (i: number) => void;
  user: { lat: number; lng: number } | null;
  recenter: number;
  onSkip: () => void;
  label: string;
  skipLabel: string;
  pinLabel: (n: number, name: string) => string;
}) {
  const art = <MapArt place={places[index]} index={index} className="absolute inset-0 h-full w-full" />;
  if (!realMap) return <div className="absolute inset-0 overflow-hidden">{art}</div>;
  return (
    <RealMap
      className="absolute inset-0 [--map-attr-bottom:30px] md:[--map-attr-bottom:8px]"
      places={places.filter(hasCoords).map((p) => ({ id: p.id, name: p.name, lat: p.lat, lng: p.lng, label: p.mapLabel ?? p.shortName }))}
      selectedIndex={index}
      onSelect={setIndex}
      user={user}
      label={label}
      pinLabel={pinLabel}
      skipLabel={skipLabel}
      onSkip={onSkip}
      padding={[76, 32, 56, 32]}
      recenterSignal={recenter}
      fallback={art}
    />
  );
}
