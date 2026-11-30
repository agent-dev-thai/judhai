/**
 * WCAG contrast of the theme tokens in globals.css, light and dark, computed from the token values
 * themselves: field boundaries and focus indicators need 3:1 (1.4.11), text needs 4.5:1 (1.4.3).
 * Translucent tokens are composited over the surface they sit on.
 */
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";

import { describe, expect, it } from "vitest";

const SRC = join(process.cwd(), "src");
const css = readFileSync(join(SRC, "app/globals.css"), "utf8");

/** The custom properties inside the first block that opens at `start`. */
function block(start: number): Record<string, string> {
  const open = css.indexOf("{", start);
  let depth = 0;
  let end = open;
  for (; end < css.length; end++) {
    if (css[end] === "{") depth++;
    if (css[end] === "}" && --depth === 0) break;
  }
  const body = css.slice(open + 1, end);
  return Object.fromEntries(
    [...body.matchAll(/(--[\w-]+):\s*([^;]+);/g)].map(([, name, value]) => [name, value.trim()]),
  );
}

const light = block(css.search(/^:root\s*\{/m));
const dark = block(css.search(/^:root\[data-theme="dark"\]\s*\{/m));

it("reads two different themes", () => {
  expect(light["--background"]).toBe("#fafafa");
  expect(dark["--background"]).toBe("#0a0f16");
});

type Rgba = [number, number, number, number];

function parse(value: string): Rgba {
  const match = /^#([0-9a-f]{6})([0-9a-f]{2})?$/i.exec(value);
  if (!match) {
    throw new Error(`Expected a #rrggbb or #rrggbbaa token, got ${value}`);
  }
  const [r, g, b] = [0, 2, 4].map((i) => parseInt(match[1].slice(i, i + 2), 16));
  return [r, g, b, match[2] ? parseInt(match[2], 16) / 255 : 1];
}

function over(top: Rgba, under: Rgba): Rgba {
  const a = top[3];
  return [0, 1, 2].map((i) => top[i] * a + under[i] * (1 - a)).concat(1) as Rgba;
}

function luminance([r, g, b]: Rgba): number {
  const [lr, lg, lb] = [r, g, b].map((v) => {
    const c = v / 255;
    return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * lr + 0.7152 * lg + 0.0722 * lb;
}

/** Contrast of `fg` (composited over `surface`) against `surface`, or against `against` when given. */
function contrast(fg: string, surface: string, against?: string): number {
  const base = parse(surface);
  const a = luminance(over(parse(fg), base));
  const b = luminance(against ? over(parse(against), base) : base);
  return (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05);
}

describe.each([
  ["light", light],
  ["dark", dark],
] as const)("%s theme tokens", (_, t) => {
  it.each(["--background", "--card"])("separate a field boundary from %s by at least 3:1", (surface) => {
    expect(contrast(t["--input"], t[surface])).toBeGreaterThanOrEqual(3);
  });

  it.each(["--background", "--card", "--muted"])("show the focus ring at least 3:1 against %s", (surface) => {
    expect(contrast(t["--ring"], t[surface])).toBeGreaterThanOrEqual(3);
    // Destructive buttons and badges ring in their own color.
    expect(contrast(t["--destructive"], t[surface])).toBeGreaterThanOrEqual(3);
  });

  it.each(["--background", "--card"])("keep primary text 4.5:1 on the primary hover fill over %s", (surface) => {
    const fill = over(parse(t["--primary-hover"]), parse(t[surface]));
    const hex = `#${fill.slice(0, 3).map((v) => Math.round(v).toString(16).padStart(2, "0")).join("")}`;
    expect(contrast(t["--primary-foreground"], hex)).toBeGreaterThanOrEqual(4.5);
    expect(contrast(t["--primary-foreground"], t["--primary"])).toBeGreaterThanOrEqual(4.5);
  });

  it.each(["--background", "--card"])("keep muted text 4.5:1 on %s", (surface) => {
    expect(contrast(t["--muted-foreground"], t[surface])).toBeGreaterThanOrEqual(4.5);
  });
});

describe("dark fields", () => {
  // Inputs fill with `dark:bg-input/30`, so the placeholder sits on that fill, not on the card.
  it.each(["--background", "--card"])("keep placeholder text 4.5:1 on the field fill over %s", (surface) => {
    const [r, g, b, a] = parse(dark["--input"]);
    const fill = over([r, g, b, a * 0.3], parse(dark[surface]));
    const hex = `#${fill.slice(0, 3).map((v) => Math.round(v).toString(16).padStart(2, "0")).join("")}`;
    expect(contrast(dark["--muted-foreground"], hex)).toBeGreaterThanOrEqual(4.5);
  });
});

const toHex = (c: Rgba) => `#${c.slice(0, 3).map((v) => Math.round(v).toString(16).padStart(2, "0")).join("")}`;

/** `token` at `alpha` over `surface`, as an opaque hex. */
const tint = (token: string, alpha: number, surface: string) => {
  const [r, g, b, a] = parse(token);
  return toHex(over([r, g, b, a * alpha], parse(surface)));
};

// sRGB <-> OKLab (Ottosson), for `color-mix(in oklch, ...)`.
const toLinear = (v: number) => (v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4);
const fromLinear = (v: number) => (v <= 0.0031308 ? 12.92 * v : 1.055 * v ** (1 / 2.4) - 0.055);

function oklch(hex: string): [number, number, number] {
  const [r, g, b] = parse(hex).slice(0, 3).map((v) => toLinear(v / 255));
  const l = Math.cbrt(0.4122214708 * r + 0.5363325363 * g + 0.0514459929 * b);
  const m = Math.cbrt(0.2119034982 * r + 0.6806995451 * g + 0.1073969566 * b);
  const s = Math.cbrt(0.0883024619 * r + 0.2817188376 * g + 0.6299787005 * b);
  const L = 0.2104542553 * l + 0.793617785 * m - 0.0040720468 * s;
  const A = 1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s;
  const B = 0.0259040371 * l + 0.7827717662 * m - 0.808675766 * s;
  return [L, Math.hypot(A, B), (Math.atan2(B, A) * 180) / Math.PI];
}

function fromOklch([L, C, H]: [number, number, number]): string {
  const A = C * Math.cos((H * Math.PI) / 180);
  const B = C * Math.sin((H * Math.PI) / 180);
  const l = (L + 0.3963377774 * A + 0.2158037573 * B) ** 3;
  const m = (L - 0.1055613458 * A - 0.0638541728 * B) ** 3;
  const s = (L - 0.0894841775 * A - 1.291485548 * B) ** 3;
  const rgb = [
    4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s,
    -1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s,
    -0.0041960863 * l - 0.7034186147 * m + 1.707614701 * s,
  ].map((v) => Math.min(1, Math.max(0, fromLinear(v))) * 255);
  return toHex([rgb[0], rgb[1], rgb[2], 1]);
}

/**
 * `color-mix(in oklch, a, b pct%)`. A near-grey `b` may have its hue treated as missing, so both
 * readings are returned: hue interpolated along the shorter arc, and hue carried from `a`.
 */
function mixOklch(a: string, b: string, pct: number): string[] {
  const [la, ca, ha] = oklch(a);
  const [lb, cb, hb] = oklch(b);
  const w = pct / 100;
  let dh = hb - ha;
  if (dh > 180) dh -= 360;
  if (dh < -180) dh += 360;
  const L = la + (lb - la) * w;
  const C = ca + (cb - ca) * w;
  return [fromOklch([L, C, ha + dh * w]), fromOklch([L, C, ha])];
}

describe.each([
  ["light", light],
  ["dark", dark],
] as const)("%s destructive confirm button", (_, t) => {
  it("keeps its text 4.5:1 at rest and on hover", () => {
    expect(contrast(t["--primary-foreground"], t["--destructive"])).toBeGreaterThanOrEqual(4.5);
    for (const hover of mixOklch(t["--destructive"], t["--foreground"], 10)) {
      expect(contrast(t["--primary-foreground"], hover), hover).toBeGreaterThanOrEqual(4.5);
    }
  });
});

describe.each([
  ["light", light],
  ["dark", dark],
] as const)("%s fills that muted text sits on", (_, t) => {
  it.each(["--card", "--background"])("keep muted text 4.5:1 on a half-muted fill over %s", (surface) => {
    // Report confirmation box (`bg-muted/50`), table row hover.
    expect(contrast(t["--muted-foreground"], tint(t["--muted"], 0.5, t[surface]))).toBeGreaterThanOrEqual(4.5);
  });

  it.each(["--accent", "--muted"])("put readable text on %s", (fill) => {
    // The Sao Chingcha palette gives muted text 5.2:1 on both fills in light mode, so no fill needs a text swap.
    expect(contrast(t["--muted-foreground"], t[fill])).toBeGreaterThanOrEqual(4.5);
    expect(contrast(t["--foreground"], t[fill])).toBeGreaterThanOrEqual(4.5);
  });
});

describe.each([
  ["light", light],
  ["dark", dark],
] as const)("%s voice mode graphics", (_, t) => {
  // The level meter and countdown fill (bg-primary on bg-muted) and the listening ring (border-primary on
  // the card) carry state, so they need 3:1 (1.4.11). The caption being spoken is foreground on muted.
  it("separates the primary fill from the muted track and the card by at least 3:1", () => {
    expect(contrast(t["--primary"], t["--muted"])).toBeGreaterThanOrEqual(3);
    expect(contrast(t["--primary"], t["--card"])).toBeGreaterThanOrEqual(3);
  });

  it("keeps the current caption 4.5:1 on its muted highlight", () => {
    expect(contrast(t["--foreground"], t["--muted"])).toBeGreaterThanOrEqual(4.5);
  });
});

function sources(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const path = join(dir, name);
    if (statSync(path).isDirectory()) return sources(path);
    return /\.(tsx?|css)$/.test(name) && !/\.test\.tsx?$/.test(name) ? [path] : [];
  });
}

describe("focus and hover utilities", () => {
  // Half-strength rings (about 2:1 light, 2.9:1 dark) and the 80% primary hover (3.7:1) fail.
  const WEAK = [
    /\b(?:ring|outline)-ring\/\d+/,
    /focus-visible:ring-destructive\/\d+/,
    /hover:bg-primary\/\d+/,
    /text-muted-foreground\/\d+/,
    // Muted text on a muted hover fill is 4.46:1 in light.
    /hover:text-muted-foreground/,
  ];

  it.each(sources(SRC).map((path) => [path.slice(SRC.length + 1), path]))("%s uses full-strength focus, hover and muted-text colors", (_, path) => {
    const text = readFileSync(path, "utf8");
    for (const pattern of WEAK) {
      expect(text).not.toMatch(pattern);
    }
  });

  it("gives the destructive button a solid fill that darkens or lightens toward the text on hover", () => {
    const button = readFileSync(join(SRC, "components/ui/button.tsx"), "utf8");
    expect(button).toContain(
      'destructive:\n          "bg-destructive text-primary-foreground hover:bg-[color-mix(in_oklch,var(--destructive),var(--foreground)_10%)]',
    );
  });

  it("gives the primary button the hover token", () => {
    const button = readFileSync(join(SRC, "components/ui/button.tsx"), "utf8");
    expect(button).toMatch(/default: "bg-primary text-primary-foreground hover:bg-primary-hover"/);
    expect(css).toMatch(/--color-primary-hover: var\(--primary-hover\);/);
  });
});
