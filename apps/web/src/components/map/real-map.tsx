"use client";

import "leaflet/dist/leaflet.css";
import "./real-map.css";

import type { Map as LMap, Marker, Polyline, LayerGroup, TileLayer } from "leaflet";
import { type ReactNode, useEffect, useRef, useState } from "react";

import { cn } from "cn";

export type RealMapPlace = { id: string; name: string; lat: number; lng: number; label?: string };

const TILE_URL = process.env.NEXT_PUBLIC_MAP_TILE_URL || "https://tile.openstreetmap.org/{z}/{x}/{y}.png";
const ATTRIBUTION =
  process.env.NEXT_PUBLIC_MAP_ATTRIBUTION ||
  '&copy; <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener noreferrer">OpenStreetMap</a> contributors';

type Pad = [top: number, right: number, bottom: number, left: number];

type Props = {
  places: RealMapPlace[];
  selectedIndex: number | null;
  onSelect: (index: number) => void;
  /** Visitor's position (browser memory only). Drawn as the blue dot and the dashed line to the selected place. */
  user?: { lat: number; lng: number } | null;
  /** Accessible name of the map region. */
  label: string;
  /** "จุดที่ 1: name" */
  pinLabel: (n: number, name: string) => string;
  /** Text for the "skip map" control, which calls `onSkip` (the list is the accessible alternative). */
  skipLabel?: string;
  onSkip?: () => void;
  /** Pixels to keep clear on each side when fitting, e.g. under floating buttons. */
  padding?: Pad;
  /** Bottom offset of the attribution so a bottom sheet does not hide it. */
  attributionBottom?: number;
  /** "panel" is the small in-chat map: pan/zoom stay locked until it is tapped or focused so page scroll still works. */
  variant?: "screen" | "panel";
  /** Bump to move the view onto the visitor. */
  recenterSignal?: number;
  /** Shown while Leaflet loads, and instead of it when it cannot start or tiles cannot load. */
  fallback?: ReactNode;
  className?: string;
};

const reducedMotion = () => typeof matchMedia === "function" && matchMedia("(prefers-reduced-motion: reduce)").matches;

/** A real, interactive map (Leaflet + OpenStreetMap raster tiles) in the design's look. Coordinates never leave the browser. */
export function RealMap(props: Props) {
  const { fallback, className, variant = "screen", label, skipLabel, onSkip } = props;
  const [status, setStatus] = useState<"fallback" | "ready" | "failed">("fallback");
  const host = useRef<HTMLDivElement>(null);
  const mapRef = useRef<LMap | null>(null);
  const libRef = useRef<typeof import("leaflet") | null>(null);
  const layerRef = useRef<LayerGroup | null>(null);
  const markersRef = useRef<Marker[]>([]);
  const youRef = useRef<Marker | null>(null);
  const routeRef = useRef<Polyline | null>(null);
  const propsRef = useRef(props);
  // Latest props for map callbacks; written after render, not during it.
  useEffect(() => {
    propsRef.current = props;
  });

  // Create the map once, in the browser only.
  useEffect(() => {
    let cancelled = false;
    let observer: ResizeObserver | undefined;
    const el = host.current;
    if (!el) return;
    (async () => {
      try {
        const mod = await import("leaflet");
        const L = (mod as unknown as { default?: typeof mod }).default ?? mod;
        if (cancelled || !host.current) return;
        libRef.current = L;
        const panel = propsRef.current.variant === "panel";
        const map = L.map(host.current, {
          zoomControl: false,
          attributionControl: false,
          maxZoom: 19,
          minZoom: 9,
          zoomSnap: 0.5,
          // In the chat the map is a thumbnail: it must not steal page scroll until the visitor taps it.
          dragging: !panel,
          touchZoom: !panel,
          scrollWheelZoom: !panel,
          doubleClickZoom: !panel,
          boxZoom: false,
        });
        L.control.attribution({ position: "bottomleft", prefix: false }).addTo(map);
        const tiles: TileLayer = L.tileLayer(TILE_URL, { maxZoom: 19, attribution: ATTRIBUTION, crossOrigin: true }).addTo(map);
        let loaded = 0;
        let errors = 0;
        tiles.on("tileload", () => loaded++);
        tiles.on("tileerror", () => {
          errors++;
          if (loaded === 0 && errors >= 4 && !cancelled) {
            map.remove();
            mapRef.current = null;
            setStatus("failed");
          }
        });
        layerRef.current = L.layerGroup().addTo(map);
        const p = propsRef.current.places;
        if (p[0]) map.setView([p[0].lat, p[0].lng], 14, { animate: false });
        else map.setView([13.7563, 100.5018], 11, { animate: false });
        mapRef.current = map;

        if (panel) {
          const unlock = () => {
            map.dragging.enable();
            map.touchZoom.enable();
            map.scrollWheelZoom.enable();
            map.doubleClickZoom.enable();
          };
          const lock = () => {
            map.dragging.disable();
            map.touchZoom.disable();
            map.scrollWheelZoom.disable();
            map.doubleClickZoom.disable();
          };
          el.addEventListener("focusin", unlock);
          el.addEventListener("click", unlock);
          el.addEventListener("focusout", lock);
          el.addEventListener("mouseleave", lock);
        }
        if (typeof ResizeObserver !== "undefined") {
          observer = new ResizeObserver(() => map.invalidateSize({ animate: false }));
          observer.observe(el);
        }
        setStatus("ready");
      } catch {
        if (!cancelled) setStatus("failed");
      }
    })();
    return () => {
      cancelled = true;
      observer?.disconnect();
      mapRef.current?.remove();
      mapRef.current = null;
      markersRef.current = [];
      youRef.current = null;
      routeRef.current = null;
    };
  }, []);

  const placeKey = props.places.map((p) => `${p.id}:${p.lat},${p.lng}`).join("|");
  const userKey = props.user ? `${props.user.lat},${props.user.lng}` : "";

  // Pins and the "you are here" dot; fit the view to them.
  useEffect(() => {
    const L = libRef.current;
    const map = mapRef.current;
    const layer = layerRef.current;
    if (status !== "ready" || !L || !map || !layer) return;
    const { places, user, pinLabel, onSelect, padding = [48, 48, 48, 48] } = propsRef.current;
    layer.clearLayers();
    youRef.current = null;
    markersRef.current = places.map((p, i) => {
      const root = document.createElement("div");
      root.className = "bkk-pin-inner";
      root.style.cssText = "display:flex;align-items:center;justify-content:center;width:44px;height:44px";
      const dot = document.createElement("span");
      dot.className = "bkk-pin-dot";
      dot.textContent = String(i + 1);
      const text = document.createElement("span");
      text.className = "bkk-pin-label";
      text.textContent = p.label ?? p.name;
      root.append(dot, text);
      const marker = L.marker([p.lat, p.lng], {
        icon: L.divIcon({ className: "bkk-pin", html: root, iconSize: [44, 44], iconAnchor: [22, 22] }),
        keyboard: true,
        title: pinLabel(i + 1, p.name),
        alt: pinLabel(i + 1, p.name),
      });
      marker.on("click", () => onSelect(i));
      marker.addTo(layer);
      const node = marker.getElement();
      node?.setAttribute("role", "button");
      node?.setAttribute("aria-label", pinLabel(i + 1, p.name));
      return marker;
    });
    if (user) {
      youRef.current = L.marker([user.lat, user.lng], {
        icon: L.divIcon({ className: "bkk-you", html: "<span></span>", iconSize: [42, 42], iconAnchor: [21, 21] }),
        interactive: false,
        keyboard: false,
        zIndexOffset: -500,
      }).addTo(layer);
      youRef.current.getElement()?.setAttribute("aria-hidden", "true");
    }
    const points: [number, number][] = places.map((p) => [p.lat, p.lng]);
    if (user) points.push([user.lat, user.lng]);
    if (points.length === 1) map.setView(points[0], 15, { animate: false });
    else if (points.length > 1)
      map.fitBounds(L.latLngBounds(points), {
        paddingTopLeft: [padding[3], padding[0]],
        paddingBottomRight: [padding[1], padding[2]],
        maxZoom: 16,
        animate: false,
      });
  }, [status, placeKey, userKey]);

  // Selection: bigger pin, dashed route from the visitor, soft pan if the pin is near an edge.
  useEffect(() => {
    const L = libRef.current;
    const map = mapRef.current;
    if (status !== "ready" || !L || !map) return;
    const { places, user, selectedIndex, padding = [48, 48, 48, 48] } = propsRef.current;
    markersRef.current.forEach((m, i) => {
      const on = i === selectedIndex;
      m.getElement()?.classList.toggle("is-selected", on);
      m.setZIndexOffset(on ? 1000 : 0);
    });
    routeRef.current?.remove();
    routeRef.current = null;
    const sel = selectedIndex !== null ? places[selectedIndex] : undefined;
    if (!sel) return;
    if (user && layerRef.current) {
      routeRef.current = L.polyline(
        [
          [user.lat, user.lng],
          [sel.lat, sel.lng],
        ],
        { color: "#2f6fed", weight: 4, opacity: 0.85, dashArray: "1 9", lineCap: "round", interactive: false },
      ).addTo(layerRef.current);
    }
    map.panInside([sel.lat, sel.lng], {
      paddingTopLeft: [padding[3] + 24, padding[0] + 12],
      paddingBottomRight: [padding[1] + 24, padding[2] + 12],
      animate: !reducedMotion(),
    });
  }, [status, props.selectedIndex, placeKey, userKey]);

  // "Locate me": move the view onto the visitor.
  useEffect(() => {
    const map = mapRef.current;
    const user = propsRef.current.user;
    if (status !== "ready" || !map || !user || !props.recenterSignal) return;
    map.setView([user.lat, user.lng], Math.max(map.getZoom(), 15), { animate: !reducedMotion() });
  }, [status, props.recenterSignal]);

  return (
    <div
      className={cn("relative isolate overflow-hidden", className)}
      style={props.attributionBottom !== undefined ? ({ "--map-attr-bottom": `${props.attributionBottom}px` } as React.CSSProperties) : undefined}
    >
      {status !== "ready" ? fallback : null}
      {status === "ready" && skipLabel && onSkip ? (
        <button
          type="button"
          onClick={onSkip}
          className="sr-only absolute top-2 left-2 z-[1100] rounded-full bg-card px-3 py-2 text-[0.8125rem] font-semibold text-foreground shadow focus:not-sr-only focus-visible:ring-3 focus-visible:ring-ring"
        >
          {skipLabel}
        </button>
      ) : null}
      <div
        ref={host}
        role="application"
        aria-hidden={status !== "ready" || undefined}
        aria-label={label}
        data-labels={variant === "screen" ? "" : undefined}
        className={cn("bkk-map absolute inset-0", status !== "ready" && "invisible")}
      />
    </div>
  );
}
