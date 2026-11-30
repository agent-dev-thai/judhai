/**
 * Public service points the chat can show on a map (C08 map-list, C09 place card, the full map screen).
 * Data is static, official-source only (docs/TRUST_POLICY.md). The browser computes distances from the user's
 * in-memory position (src/lib/user-position.ts); the server never sees coordinates.
 */
export type Office = {
  id: string;
  /** Slug of the BMA district, as used by the districts API and `context.district`. */
  districtSlug: string;
  kind: "district-office" | "service-point";
  name_th: string;
  name_en: string;
  address_th: string;
  phone?: string;
  /** Plain-language opening line, e.g. "จันทร์–ศุกร์ 08:30–16:30" and a note when it is not confirmed. */
  hours_th: string;
  hours_en: string;
  /** Opening times as data, for the open/closed state: 0 = Sunday … 6 = Saturday, minutes from midnight. */
  schedule: { days: number[]; open: number; close: number }[];
  lat: number;
  lng: number;
  /** Official page this was taken from. */
  source_url: string;
  /** Date the source was checked (YYYY-MM-DD). */
  checked_at: string;
  /** false when any field (usually coordinates or hours) could not be confirmed from an official source. */
  verified: boolean;
};

/** Great-circle distance in km. */
export function distanceKm(a: { lat: number; lng: number }, b: { lat: number; lng: number }): number {
  const rad = (d: number) => (d * Math.PI) / 180;
  const dLat = rad(b.lat - a.lat);
  const dLng = rad(b.lng - a.lng);
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(rad(a.lat)) * Math.cos(rad(b.lat)) * Math.sin(dLng / 2) ** 2;
  return 2 * 6371 * Math.asin(Math.sqrt(h));
}

/** Filled by `src/lib/offices-data.ts` (generated/curated); import from there for the list. */
export { OFFICES } from "./offices-data";
