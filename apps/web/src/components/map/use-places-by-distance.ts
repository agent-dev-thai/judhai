"use client";

import { useMemo, useSyncExternalStore } from "react";

import type { Place } from "@/components/blocks/types";
import { distanceKm } from "@/lib/offices";
import { getUserPosition, subscribeUserPosition } from "@/lib/user-position";

export type LatLng = { lat: number; lng: number };

/** The visitor's in-memory position (null until they share it). Never leaves the browser. */
export function useUserPosition(): LatLng | null {
  return useSyncExternalStore(subscribeUserPosition, getUserPosition, () => null);
}

export function hasCoords<T extends Place>(p: T): p is T & { lat: number; lng: number } {
  return typeof p.lat === "number" && typeof p.lng === "number";
}

/**
 * With a position: distances computed here in the browser (1 decimal) and the list sorted nearest first
 * (places without coordinates last, order kept). Without one: the list as given, nothing invented.
 */
export function usePlacesByDistance<T extends Place>(places: T[]): { places: T[]; user: LatLng | null } {
  const user = useUserPosition();
  const sorted = useMemo(() => {
    if (!user) return places;
    return places
      .map((p, i) => ({
        p: hasCoords(p) ? { ...p, distanceKm: Math.round(distanceKm(user, p) * 10) / 10 } : p,
        i,
      }))
      .sort((a, b) => (a.p.distanceKm ?? Infinity) - (b.p.distanceKm ?? Infinity) || a.i - b.i)
      .map((x) => x.p);
  }, [places, user]);
  return { places: sorted, user };
}
