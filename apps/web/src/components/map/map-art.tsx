import type { Place } from "@/components/blocks/types";

export type MapPlace = Place & {
  /** Short name for the tab, e.g. "หมอชิต". */
  shortName?: string;
  /** Label printed beside the pin, e.g. "สถานีหมอชิต". */
  mapLabel?: string;
  /** What the visit is for, shown before the distance: "ทำบัตรประชาชน". */
  service?: string;
  /** Opening hours, one line per rule. Falls back to `hours`. */
  hoursDetail?: string;
  /** "Get ready before you go" items. */
  checklist?: string[];
};

/** Pin spots on the 390 x 360 map, in SVG units. `end` puts the label on the pin's left. */
const spots = [
  { x: 233, y: 148, end: false },
  { x: 318, y: 196, end: true },
  { x: 160, y: 118, end: false },
  { x: 62, y: 190, end: false },
  { x: 290, y: 90, end: true },
];
const you = { x: 114, y: 286 };

export function pinSpot(index: number) {
  return spots[index % spots.length];
}

/** The design's stylised map: park, water, roads, route from you to the chosen pin. Inline SVG, no tiles. */
export function MapArt({ place, index, className }: { place: MapPlace; index: number; className?: string }) {
  const pin = pinSpot(index);
  const label = place.mapLabel ?? place.shortName ?? place.name;
  const route = `M${you.x} ${you.y - 2} L${you.x - 8} 246 L${pin.x + 9} 234 L${pin.x} ${pin.y + 12}`;
  return (
    <svg
      aria-hidden
      viewBox="0 0 390 360"
      preserveAspectRatio="xMidYMid slice"
      className={className}
      fontFamily="var(--font-sans), Sarabun, sans-serif"
    >
      <rect width="390" height="360" fill="#eeede8" />
      <path d="M250 0 C 270 90, 330 130, 390 140 L390 0 Z" fill="#d6e6cf" />
      <path d="M0 250 C 60 240, 110 270, 150 360 L0 360 Z" fill="#c9ddee" />
      <path d="M-10 170 L400 115" stroke="#f3dfae" strokeWidth="13" />
      <path d="M60 -10 L125 370" stroke="#fff" strokeWidth="9" />
      <path d="M220 -10 L248 370" stroke="#fff" strokeWidth="9" />
      <path d="M-10 250 L400 225" stroke="#fff" strokeWidth="7" />
      <path d="M300 -10 L336 370" stroke="#fff" strokeWidth="5" />
      <path d={route} fill="none" stroke="#2f6fed" strokeWidth="6" strokeLinecap="round" strokeLinejoin="round" />
      <circle cx={you.x} cy={you.y} r="18" fill="rgba(47,111,237,0.16)" />
      <circle cx={you.x} cy={you.y} r="8" fill="#2f6fed" stroke="#fff" strokeWidth="3" />
      <circle cx={pin.x} cy={pin.y} r="17" fill="#0b6b4b" stroke="#fff" strokeWidth="3" />
      <text x={pin.x} y={pin.y + 5} textAnchor="middle" fontSize="14" fontWeight="700" fill="#fff">
        {index + 1}
      </text>
      <text
        x={pin.end ? pin.x - 23 : pin.x + 23}
        y={pin.y - 3}
        textAnchor={pin.end ? "end" : "start"}
        fontSize="13"
        fontWeight="600"
        fill="#3d4a5c"
      >
        {label}
      </text>
    </svg>
  );
}
