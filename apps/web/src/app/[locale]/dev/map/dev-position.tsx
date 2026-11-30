"use client";

import { useEffect } from "react";

import { setUserPosition } from "@/lib/user-position";

/** Dev only: `?me=1` puts the visitor near Ari BTS so the blue dot, route and distances can be checked. */
export function DevPosition() {
  useEffect(() => {
    if (new URLSearchParams(window.location.search).has("me")) setUserPosition({ lat: 13.7797, lng: 100.5449 });
  }, []);
  return null;
}
