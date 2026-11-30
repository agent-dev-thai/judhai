import { notFound } from "next/navigation";
import { setRequestLocale } from "next-intl/server";
import { use } from "react";

import { PlaceMapScreen } from "@/components/map/place-map-screen";
import { boardPlaces } from "@/components/map/fixtures";
import { DevPosition } from "./dev-position";
import type { AppLocale } from "@/i18n/routing";

/** Development-only preview of board 04 (map screen); not found in production builds. */
export default function MapPage({ params }: PageProps<"/[locale]/dev/map">) {
  if (process.env.NODE_ENV === "production") {
    notFound();
  }
  const { locale } = use(params);
  setRequestLocale(locale as AppLocale);
  return (
    <div className="fixed inset-0 z-40 bg-background">
      <DevPosition />
      <PlaceMapScreen places={boardPlaces} initialIndex={0} />
    </div>
  );
}
