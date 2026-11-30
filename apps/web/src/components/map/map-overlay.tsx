"use client";

import { Maximize2 } from "lucide-react";
import { useTranslations } from "next-intl";
import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";

import type { Place } from "@/components/blocks/types";
import type { MapPlace } from "./map-art";
import { PlaceMapScreen } from "./place-map-screen";

/** "ดูแผนที่" button that opens the full-screen map screen as an overlay (Esc or back closes it). */
export function PlaceMapButton({ places, initialIndex = 0 }: { places: (Place | MapPlace)[]; initialIndex?: number }) {
  const t = useTranslations("blocks.places.mapScreen");
  const [open, setOpen] = useState(false);
  const trigger = useRef<HTMLButtonElement>(null);
  const layer = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    layer.current?.querySelector<HTMLElement>("button")?.focus();
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") setOpen(false);
    };
    document.addEventListener("keydown", onKey);
    const button = trigger.current;
    return () => {
      document.body.style.overflow = prevOverflow;
      document.removeEventListener("keydown", onKey);
      button?.focus();
    };
  }, [open]);

  if (places.length === 0) return null;

  return (
    <>
      <button
        ref={trigger}
        type="button"
        onClick={() => setOpen(true)}
        className="inline-flex h-11 w-fit items-center gap-1.5 rounded-full border border-border bg-card px-4 text-[0.8125rem] font-semibold text-foreground outline-none focus-visible:ring-3 focus-visible:ring-ring"
      >
        <Maximize2 aria-hidden className="size-3.5" />
        {t("viewMap")}
      </button>
      {open
        ? createPortal(
            <div ref={layer} role="dialog" aria-modal="true" aria-label={t("title")} className="fixed inset-0 z-50 bg-background">
              <PlaceMapScreen places={places} initialIndex={initialIndex} onClose={() => setOpen(false)} />
            </div>,
            document.body,
          )
        : null}
    </>
  );
}
