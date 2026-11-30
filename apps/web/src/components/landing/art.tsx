/**
 * Decorative Bangkok landmark graphics for the landing page.
 * Purely visual: everything here is aria-hidden, absolutely positioned by the caller,
 * and never changes layout. Shapes are stylised, not to scale.
 *
 * Symbols take colours from CSS variables on the <use>:
 *   --d detail lines, --g gold accents, --w stone/white parts, --sw stroke width (swing), --bite (MahaNakhon cut-outs)
 */
import type { CSSProperties } from "react";

const SPRITE = `
<symbol id="lp-prang" overflow="visible">
  <path d="M-112 0H112V-30H92V-62H74V-100H56C56-190 50-245 24-288L8-312 3-330 0-358-3-330-8-312-24-288C-50-245-56-190-56-100H-74V-62H-92V-30H-112Z"/>
  <path d="M0-356V-388M-8-382V-370H8V-382" fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="round" stroke-linejoin="round"/>
  <g style="fill:none;stroke:var(--d,none);stroke-width:2">
    <path d="M-56-128Q0-120 56-128M-56-156Q0-148 56-156M-54-184Q0-177 54-184M-51-212Q0-206 51-212M-45-240Q0-235 45-240M-35-266Q0-262 35-266M-20-292Q0-289 20-292M-56-100H56M-58-108H58"/>
    <path d="M-30-108C-30-180-24-250-8-300M30-108C30-180 24-250 8-300M0-108V-330"/>
    <path d="M-14-62V-86Q0-98 14-86V-62M-54-62V-80Q-46-90-38-80V-62M38-62V-80Q46-90 54-80V-62"/>
    <path d="M-8 0-6-100M8 0 6-100M-7-15H7M-7-30H7M-7-45H7M-7-60H7M-6-75H6M-6-90H6M-92-30H92M-74-62H74"/>
  </g>
</symbol>
<symbol id="lp-watarun" overflow="visible">
  <use href="#lp-prang" transform="translate(-170 0) scale(.42)"/>
  <use href="#lp-prang" transform="translate(170 0) scale(.42)"/>
  <path d="M-104 0V-34L-92-52H-82L-70-34V0ZM70 0V-34L82-52H92L104-34V0Z"/>
  <path d="M-87-52-87-76M87-52 87-76" stroke="currentColor" stroke-width="3"/>
  <use href="#lp-prang"/>
  <path d="M-220 0H220V-14H-220Z"/>
</symbol>
<symbol id="lp-chakri" overflow="visible">
  <path d="M-150 0V-60H-60V-80H60V-60H150V0Z"/>
  <path d="M-70-80-50-118H50L70-80ZM-52-114-36-142H36L52-114Z"/>
  <path d="M-150-60-132-90H-88L-70-60ZM-134-86-120-108H-100L-86-86ZM70-60 88-90H132L150-60ZM86-86 100-108H120L134-86Z"/>
  <g style="fill:var(--g)">
    <path d="M-16-142-14-162H-10L-9-182H-6L-5-200H-3L-1.5-225 0-262 1.5-225 3-200H5L6-182H9L10-162H14L16-142Z"/>
    <path d="M-120-108-118-124H-115L-114-140H-112L-111-155-110-190-109-155-108-140H-106L-105-124H-102L-100-108ZM100-108 102-124H105L106-140H108L109-155 110-190 111-155 112-140H114L115-124H118L120-108Z"/>
  </g>
  <g fill="none" style="stroke:var(--g)" stroke-width="2.5" stroke-linecap="round"><path d="M-36-142q-8-8-2-18M36-142q8-8 2-18M-50-118q-8-6-4-16M50-118q8-6 4-16M-132-90q-7-6-3-14M132-90q7-6 3-14M-88-90q7-6 3-14M88-90q-7-6-3-14"/></g>
  <g style="fill:none;stroke:var(--d,none);stroke-width:2"><path d="M-138-12v-30q6-8 12 0v30m18 0v-30q6-8 12 0v30m18 0v-30q6-8 12 0v30m24 0v-46q6-10 12 0v46m18 0v-46q6-10 12 0v46m18 0v-46q6-10 12 0v46m24 0v-30q6-8 12 0v30m18 0v-30q6-8 12 0v30m18 0v-30q6-8 12 0v30M-150-60H150"/></g>
</symbol>
<symbol id="lp-chedi" overflow="visible">
  <path d="M-48 0H48V-12H40V-22H-40V-12H-48Z"/>
  <path d="M-36-22C-36-72-20-96 0-100 20-96 36-72 36-22Z"/>
  <path d="M-10-100H10V-114H-10ZM-7-114 0-200 7-114Z"/>
  <g style="fill:none;stroke:var(--d,none);stroke-width:1.6"><path d="M-6-128H6M-5-142H5M-4-156H4M-3-170H3M-30-50Q0-58 30-50"/></g>
</symbol>
<symbol id="lp-mount" overflow="visible">
  <path d="M-210 0Q-130-6-96-56Q-60-108-36-118H36Q60-108 96-56Q130-6 210 0Z"/>
  <path d="M-40-118H40V-130H-40Z" style="fill:var(--w)"/>
  <path d="M-30-130H30L24-150H16C16-176 8-190 4-200L0-252-4-200C-8-190-16-176-16-150H-24Z" style="fill:var(--g)"/>
</symbol>
<symbol id="lp-demo" overflow="visible">
  <path d="M-96 0H96V-8H-96Z"/>
  <path d="M-78 0V-104Q-78-124-62-130V0ZM62 0V-130Q78-124 78-104V0Z"/>
  <path d="M-44 0V-118Q-44-136-30-142V0ZM30 0V-142Q44-136 44-118V0Z" opacity=".8"/>
  <path d="M-16 0V-86H16V0ZM-26-86H26L20-96H-20Z"/>
  <path d="M-12-96H12L8-104H-8ZM-8-104V-112H8V-104Z" style="fill:var(--g)"/>
</symbol>
<symbol id="lp-swing" overflow="visible">
  <path d="M-126 0H126V-10H108V-18H-108V-10H-126Z" style="fill:var(--w)"/>
  <path d="M-72-18H-58L-52-352H-62ZM72-18H58L52-352H62Z"/>
  <path d="M-112-18-64-150M-24-18-60-150M112-18 64-150M24-18 60-150" fill="none" stroke="currentColor" stroke-linecap="round" style="stroke-width:var(--sw,7)"/>
  <path d="M-120-18H-102V-26H-120ZM-34-18H-16V-26H-34ZM102-18H120V-26H102ZM16-18H34V-26H16Z" style="fill:var(--w)"/>
  <path d="M-90-354-82-364H82L90-354 82-347H-82Z"/>
  <path d="M-52-330Q-40-332-36-347M52-330Q40-332 36-347" fill="none" stroke="currentColor" stroke-width="4"/>
  <path d="M-26-364 0-390 26-364Z" style="fill:var(--g)"/>
  <path d="M-26-364q-8-2-6-10M26-364q8-2 6-10M0-390V-400" fill="none" style="stroke:var(--g)" stroke-width="2.5" stroke-linecap="round"/>
  <path d="M-63-364-57-380-51-364ZM51-364 57-380 63-364Z" style="fill:var(--g)"/>
  <g style="fill:none;stroke:var(--d,none);stroke-width:2"><path d="M-78-355H78M-14-370 0-383 14-370"/></g>
</symbol>
<symbol id="lp-baiyoke" overflow="visible">
  <path d="M-32 0V-305L-20-322V-340H20V-322L32-305V0Z"/><path d="M-26-340H26L20-350H-20Z"/><path d="M0-350V-415" stroke="currentColor" stroke-width="3"/>
  <g style="fill:none;stroke:var(--d,none);stroke-width:1.5"><path d="M-32-60H32M-32-120H32M-32-180H32M-32-240H32M-32-300H32"/></g>
</symbol>
<symbol id="lp-mahanakhon" overflow="visible">
  <path d="M-24 0V-150H-14V-178H-24V-262H-12V-292H-24V-376H4V-360H16V-334H24V-230H12V-204H24V0Z"/>
  <g style="fill:var(--bite,none)"><rect x="-14" y="-178" width="6" height="28"/><rect x="12" y="-230" width="6" height="26"/><rect x="-12" y="-292" width="6" height="30"/><rect x="4" y="-376" width="6" height="16"/></g>
</symbol>
<symbol id="lp-state" overflow="visible">
  <path d="M-42 0V-200H-34V-226H34V-200H42V0Z"/><path d="M-22-226H22V-250H-22Z"/>
  <path d="M-20-250Q-20-280 0-284 20-280 20-250Z" style="fill:var(--g)"/><path d="M0-284V-300" style="stroke:var(--g)" stroke-width="2.5"/>
  <g style="fill:none;stroke:var(--d,none);stroke-width:1.5"><path d="M-42-50H42M-42-100H42M-42-150H42"/></g>
</symbol>
<symbol id="lp-boat" overflow="visible">
  <path d="M-64 0Q0 16 74 0L90-12H-76Z"/><path d="M-30-12-22-34H32L40-12Z"/><path d="M80-8 150-26" stroke="currentColor" stroke-width="3" fill="none"/>
</symbol>
<symbol id="lp-tuktuk" overflow="visible">
  <path d="M-44-10H34Q44-10 46-20L48-30 36-30 30-44H-30Q-44-44-44-32Z" style="fill:var(--t1)"/>
  <path d="M-46-44H32Q42-44 42-52V-58H-40Q-48-58-48-50Z" style="fill:var(--t2)"/>
  <path d="M-40-44V-12M24-44 32-28" style="stroke:var(--t2)" stroke-width="3"/>
  <circle cx="-28" cy="-8" r="9" fill="#0F1B2D"/><circle cx="32" cy="-8" r="9" fill="#0F1B2D"/>
</symbol>
<symbol id="lp-cloud" overflow="visible">
  <path d="M0 0H130C152 0 150-28 126-26 124-48 94-52 84-34 74-58 36-58 30-32 12-38-2-24 6-12-8-14-10 0 0 0Z" style="fill:var(--c,#fff)"/>
  <path d="M30-32c8 6 16 2 14-6-1-6-9-6-9 0M84-34c4 7 14 6 14-1 0-5-7-6-8-1M126-26c-2 8 6 12 10 6" fill="none" stroke="#C9A24A" stroke-width="2" stroke-linecap="round"/>
</symbol>
<symbol id="lp-kite" overflow="visible">
  <path d="M0-34 9-10 34-8 14 6 21 32 0 18-21 32-14 6-34-8-9-10Z"/>
  <path d="M0 18Q10 60-14 100" fill="none" stroke="#3D4A5C" stroke-opacity=".4" stroke-width="1.2"/>
</symbol>
<pattern id="lp-wave" width="80" height="22" patternUnits="userSpaceOnUse"><path d="M0 11Q20 1 40 11T80 11" fill="none" stroke="#C9A24A" stroke-opacity=".5" stroke-width="2"/></pattern>
<linearGradient id="lp-dusk" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#F7E7C2" stop-opacity="0"/><stop offset="1" stop-color="#F5DDA6" stop-opacity=".9"/></linearGradient>
`;

/** Render once per page; the other components reference these symbols by id. */
export function LandmarkSprite() {
  return <svg width="0" height="0" aria-hidden="true" style={{ position: "absolute" }}><defs dangerouslySetInnerHTML={{ __html: SPRITE }} /></svg>;
}

type V = CSSProperties & Record<`--${string}`, string>;
const at = (x: number, y: number, s = 1) => `translate(${x} ${y}) scale(${s})`;

/** Deterministic low-rise skyline (same on server and client). */
function blocks(seed: number, base: number, minH: number, maxH: number, cap: (x: number) => number) {
  let s = seed;
  const r = () => (s = (s * 16807) % 2147483647) / 2147483647;
  const out: [number, number, number, number][] = [];
  for (let x = 40; x < 1420;) {
    const w = 34 + r() * 40;
    const h = Math.min(minH + r() * (maxH - minH), cap(x));
    out.push([x, base - h, w, h]);
    x += w + (r() > 0.6 ? 5 : 0);
  }
  return out;
}
// keep the middle low so nothing sits behind the search box / example row
const capFar = (x: number) => (x > 500 && x < 940 ? 44 : x > 337 && x < 1104 ? 96 : 220);
const capMid = (x: number) => (x > 500 && x < 940 ? 30 : x > 337 && x < 1104 ? 70 : 110);
const FAR = blocks(7, 392, 60, 220, capFar);
const MID = blocks(21, 392, 24, 110, capMid);

const SVG = "absolute inset-0 h-full w-full";
const VB = "0 0 1440 420";

/** Bangkok skyline along the bottom of the hero card. Three parallax layers via data-par. */
export function HeroSkyline() {
  return (
    <div aria-hidden="true" className="pointer-events-none absolute -inset-x-8 bottom-0 z-0 h-[clamp(15rem,30vw,26rem)]">
      <div className="absolute inset-0" data-par={8}>
        <svg className={SVG} viewBox={VB} preserveAspectRatio="xMidYMax slice">
          <rect width="1440" height="392" fill="url(#lp-dusk)" />
          <circle cx="1180" cy="300" r="120" fill="#C9A24A" opacity=".13" />
          <circle cx="1180" cy="300" r="78" fill="#C9A24A" opacity=".18" />
          <g fill="#D2E5DA">{FAR.map(([x, y, w, h]) => <rect key={x} x={x} y={y} width={w} height={h} />)}</g>
          <use href="#lp-state" transform={at(300, 392, 0.55)} fill="#C3DACD" style={{ "--g": "#DDBF7C", "--d": "#D6E7DD" } as V} />
          <use href="#lp-baiyoke" transform={at(1135, 392, 0.62)} fill="#C3DACD" color="#C3DACD" style={{ "--d": "#D6E7DD" } as V} />
          <use href="#lp-mahanakhon" transform={at(1362, 392, 0.6)} fill="#BBD5C6" style={{ "--bite": "#F2EAD3" } as V} />
          <use href="#lp-mount" transform={at(965, 392, 0.3)} fill="#B7D5C4" style={{ "--g": "#D2AC52", "--w": "#F4EEE2" } as V} />
        </svg>
      </div>
      <div className="absolute inset-0" data-par={14}>
        <svg className={SVG} viewBox={VB} preserveAspectRatio="xMidYMax slice">
          <g fill="#A6CDB9">{MID.map(([x, y, w, h]) => <rect key={x} x={x} y={y} width={w} height={h} />)}</g>
          <use href="#lp-chedi" transform={at(395, 392, 0.5)} fill="#D2AC52" style={{ "--d": "#F1DDA4" } as V} />
          <use href="#lp-chakri" transform={at(470, 392, 0.34)} fill="#5E9F83" style={{ "--g": "#C9A24A", "--d": "#A8D1BD" } as V} />
          <use href="#lp-demo" transform={at(1045, 392, 0.5)} fill="#8DBBA4" style={{ "--g": "#C9A24A" } as V} />
          {/* BTS */}
          <g fill="#7FAF97">
            <rect x="545" y="352" width="350" height="7" rx="2" />
            {[600, 680, 760, 840].map((x) => <rect key={x} x={x} y="359" width="7" height="33" />)}
          </g>
          <clipPath id="lp-bts"><rect x="545" y="320" width="350" height="40" /></clipPath>
          <g clipPath="url(#lp-bts)">
            <g className="lp-train">
              <g transform="translate(545 334)">
                {[0, 62, 124].map((x) => <rect key={x} x={x} width="58" height="18" rx="5" fill="#fff" />)}
                <rect y="12" width="182" height="3" fill="#0B6B4B" />
                {[0, 62, 124].map((x) => <rect key={x} x={x + 5} y="4" width="48" height="5" rx="1.5" fill="#0F1B2D" opacity=".75" />)}
              </g>
            </g>
          </g>
        </svg>
      </div>
      <div className="absolute inset-0" data-par={22}>
        <svg className={SVG} viewBox={VB} preserveAspectRatio="xMidYMax slice">
          <use href="#lp-watarun" transform={at(200, 392, 0.78)} fill="#2E8C69" color="#2E8C69" style={{ "--d": "#86C7AA" } as V} />
          <use href="#lp-swing" transform={at(1250, 392, 0.66)} fill="#B23A2A" color="#B23A2A" style={{ "--w": "#F4EBDD", "--g": "#C9A24A", "--d": "#E2B866" } as V} />
          <rect y="384" width="1440" height="8" fill="#D9CDB2" />
          <g className="lp-tuk"><use href="#lp-tuktuk" transform={at(930, 388, 0.5)} style={{ "--t1": "#0B6B4B", "--t2": "#C9A24A" } as V} /></g>
          <rect y="392" width="1440" height="28" fill="#0B6B4B" />
          <rect y="392" width="1440" height="28" fill="url(#lp-wave)" />
          <g className="lp-drift"><use href="#lp-boat" transform={at(720, 410, 0.55)} fill="#06432F" color="#06432F" /></g>
        </svg>
      </div>
    </div>
  );
}

const GHOST: Record<string, [string, string]> = {
  swing: ["lp-swing", "-135 -405 270 410"],
  chedi: ["lp-chedi", "-52 -205 104 210"],
  chakri: ["lp-chakri", "-155 -268 310 272"],
  watarun: ["lp-watarun", "-225 -392 450 396"],
};

/** Faint gold line drawing of a landmark, placed behind a card's content (parent needs `relative isolate`). */
export function Ghost({ name, className = "" }: { name: keyof typeof GHOST | "towers"; className?: string }) {
  const cls = `lp-line pointer-events-none absolute -z-10 ${className}`;
  if (name === "towers") {
    return (
      <svg aria-hidden="true" className={cls} viewBox="-60 -420 260 425">
        <use href="#lp-baiyoke" />
        <use href="#lp-mahanakhon" transform="translate(70 0)" />
        <use href="#lp-state" transform="translate(150 0) scale(.9)" />
      </svg>
    );
  }
  const [id, vb] = GHOST[name];
  return <svg aria-hidden="true" className={cls} viewBox={vb}><use href={`#${id}`} /></svg>;
}

/** Small floating Thai cloud / kite used around plain text sections. */
export function Cloud({ className = "" }: { className?: string }) {
  return <svg aria-hidden="true" className={`pointer-events-none absolute ${className}`} viewBox="-12 -60 168 64"><use href="#lp-cloud" style={{ "--c": "#EAF3EE" } as V} /></svg>;
}
export function Kite({ className = "", color = "#B23A2A" }: { className?: string; color?: string }) {
  return <svg aria-hidden="true" className={`pointer-events-none absolute ${className}`} viewBox="-36 -36 72 140"><use href="#lp-kite" fill={color} /></svg>;
}

/** Line skyline for the footer's bottom padding. */
export function FooterSkyline() {
  return (
    <svg aria-hidden="true" className="lp-line pointer-events-none absolute inset-x-0 bottom-0 h-[6.5rem] w-full opacity-60" viewBox="0 0 1440 160" preserveAspectRatio="xMidYMax slice">
      <use href="#lp-watarun" transform={at(240, 150, 0.36)} />
      <use href="#lp-chedi" transform={at(400, 150, 0.55)} />
      <use href="#lp-chakri" transform={at(540, 150, 0.45)} />
      <use href="#lp-mount" transform={at(720, 150, 0.4)} />
      <use href="#lp-demo" transform={at(880, 150, 0.6)} />
      <use href="#lp-baiyoke" transform={at(990, 150, 0.36)} />
      <use href="#lp-mahanakhon" transform={at(1050, 150, 0.36)} />
      <use href="#lp-swing" transform={at(1180, 150, 0.36)} />
      <use href="#lp-state" transform={at(1300, 150, 0.45)} />
      <path d="M0 150H1440" />
    </svg>
  );
}
