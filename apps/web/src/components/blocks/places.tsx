"use client";

import type { ReactNode } from "react";

import type { BlockData } from "./types";
import { AirQuality, CityAlert, LiveQueue, StatusTracker, Weather } from "./places/live";
import { LocationRequest } from "./places/location-request";
import { MapList } from "./places/map-list";
import { PlaceCard } from "./places/place-card";
import { Transit } from "./places/transit";

export function renderPlaces(block: BlockData): ReactNode | null {
  switch (block.kind) {
    case "location-request":
      return <LocationRequest districtPlaceholder={block.districtPlaceholder} />;
    case "map-list":
      return <MapList places={block.places} canBook={block.canBook} />;
    case "place-card":
      return <PlaceCard place={block.place} canBook={block.canBook} />;
    case "live-queue":
      return <LiveQueue {...block} />;
    case "weather":
      return <Weather {...block} />;
    case "air-quality":
      return <AirQuality {...block} />;
    case "city-alert":
      return <CityAlert {...block} />;
    case "status-tracker":
      return <StatusTracker {...block} />;
    case "transit":
      return <Transit {...block} />;
    default:
      return null;
  }
}
