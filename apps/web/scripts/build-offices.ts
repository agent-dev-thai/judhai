/**
 * Builds `src/lib/offices-data.ts`: the 50 Bangkok (BMA) district offices the chat shows on a map.
 *
 *   node --disable-warning=MODULE_TYPELESS_PACKAGE_JSON scripts/build-offices.ts
 *
 * Sources (official only, docs/TRUST_POLICY.md):
 *   - Address, phone and opening hours: the district's own site on https://webportal.bangkok.go.th/<portal-slug>
 *     (the footer block). A field the page does not state is left out, or marked unverified; nothing is invented.
 *   - Coordinates: OpenStreetMap Nominatim, looked up by the office name, and accepted only when the hit is named
 *     "สำนักงานเขต<ชื่อเขต>" and its address says it is inside that district. No official page lists coordinates.
 *   - `verified` is true only when address + phone + hours came from the official page AND the coordinates passed
 *     the check above.
 *
 * Polite: one request per office per host, >= 1.2 s apart, descriptive User-Agent. About 100 requests in all.
 * The district list (slug, Thai name, English name) must equal DISTRICTS in src/lib/demo-cases.ts; the verify
 * step at the bottom of this file only checks the count and uniqueness, so re-diff when that list changes.
 * `PORTAL_SLUG` holds the portal path where it differs from the app slug.
 */
import { readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const UA = "bkk-aio-data-build";
const CHECKED_AT = "2026-11-27";
const DELAY_MS = 1200;

// prettier-ignore
const DISTRICTS: [slug: string, th: string, en: string][] = [
  ["phranakhon", "พระนคร", "Phra Nakhon"], ["dusit", "ดุสิต", "Dusit"], ["nongchok", "หนองจอก", "Nong Chok"],
  ["bangrak", "บางรัก", "Bang Rak"], ["bangkhen", "บางเขน", "Bang Khen"], ["bangkapi", "บางกะปิ", "Bang Kapi"],
  ["pathumwan", "ปทุมวัน", "Pathum Wan"], ["pomprapsattruphai", "ป้อมปราบศัตรูพ่าย", "Pom Prap Sattru Phai"],
  ["phrakhanong", "พระโขนง", "Phra Khanong"], ["minburi", "มีนบุรี", "Min Buri"], ["latkrabang", "ลาดกระบัง", "Lat Krabang"],
  ["yannawa", "ยานนาวา", "Yan Nawa"], ["samphanthawong", "สัมพันธวงศ์", "Samphanthawong"], ["phayathai", "พญาไท", "Phaya Thai"],
  ["thonburi", "ธนบุรี", "Thon Buri"], ["bangkokyai", "บางกอกใหญ่", "Bangkok Yai"], ["huaikhwang", "ห้วยขวาง", "Huai Khwang"],
  ["khlongsan", "คลองสาน", "Khlong San"], ["talingchan", "ตลิ่งชัน", "Taling Chan"], ["bangkoknoi", "บางกอกน้อย", "Bangkok Noi"],
  ["bangkhunthian", "บางขุนเทียน", "Bang Khun Thian"], ["phasicharoen", "ภาษีเจริญ", "Phasi Charoen"],
  ["nongkhaem", "หนองแขม", "Nong Khaem"], ["ratburana", "ราษฎร์บูรณะ", "Rat Burana"], ["bangphlat", "บางพลัด", "Bang Phlat"],
  ["dindaeng", "ดินแดง", "Din Daeng"], ["buengkum", "บึงกุ่ม", "Bueng Kum"], ["sathon", "สาทร", "Sathon"],
  ["bangsue", "บางซื่อ", "Bang Sue"], ["chatuchak", "จตุจักร", "Chatuchak"], ["bangkholaem", "บางคอแหลม", "Bang Kho Laem"],
  ["prawet", "ประเวศ", "Prawet"], ["khlongtoei", "คลองเตย", "Khlong Toei"], ["suanluang", "สวนหลวง", "Suan Luang"],
  ["chomthong", "จอมทอง", "Chom Thong"], ["donmueang", "ดอนเมือง", "Don Mueang"], ["ratchathewi", "ราชเทวี", "Ratchathewi"],
  ["latphrao", "ลาดพร้าว", "Lat Phrao"], ["watthana", "วัฒนา", "Watthana"], ["bangkhae", "บางแค", "Bang Khae"],
  ["laksi", "หลักสี่", "Lak Si"], ["saimai", "สายไหม", "Sai Mai"], ["khannayao", "คันนายาว", "Khan Na Yao"],
  ["saphansung", "สะพานสูง", "Saphan Sung"], ["wangthonglang", "วังทองหลาง", "Wang Thonglang"],
  ["khlongsamwa", "คลองสามวา", "Khlong Sam Wa"], ["bangna", "บางนา", "Bang Na"], ["thawiwatthana", "ทวีวัฒนา", "Thawi Watthana"],
  ["thungkhru", "ทุ่งครุ", "Thung Khru"], ["bangbon", "บางบอน", "Bang Bon"],
];

/** Portal path when it differs from the app slug. Saphan Sung's portal path was not found (see report). */
const PORTAL_SLUG: Record<string, string | null> = {
  phranakhon: "pranakorn",
  latkrabang: "ladkrabang",
  khlongsan: "khlongsarn",
  nongkhaem: "nongkhame",
  watthana: "vadhana",
  saphansung: null,
};

/**
 * Hand-read from the official page when the footer parser cannot (written down so a refresh keeps them).
 * Pom Prap Sattru Phai's footer states Mon-Fri 08:00-16:00; Saturday 08:00-12:00 and 13:00-16:00 and
 * public holidays 08:00-16:00 for civil registration and ID cards only.
 */
const HOURS_OVERRIDE: Record<string, Hours> = {
  pomprapsattruphai: {
    th: "จันทร์–ศุกร์ 08:00–16:00 น. · เสาร์ 08:00–12:00 และ 13:00–16:00 น. และวันหยุดราชการ 08:00–16:00 น. เฉพาะงานทะเบียนราษฎรและบัตรประจำตัวประชาชน",
    en: "Mon–Fri 08:00–16:00 · Sat 08:00–12:00 and 13:00–16:00, and public holidays 08:00–16:00, civil registration and ID cards only",
    schedule: [
      { days: [1, 2, 3, 4, 5], open: 480, close: 960 },
      { days: [6], open: 480, close: 720 },
      { days: [6], open: 780, close: 960 },
    ],
  },
};

type Hours = { th: string; en: string; schedule: { days: number[]; open: number; close: number }[] };
type Office = {
  id: string;
  districtSlug: string;
  kind: "district-office" | "service-point";
  name_th: string;
  name_en: string;
  address_th: string;
  phone?: string;
  hours_th: string;
  hours_en: string;
  schedule: Hours["schedule"];
  lat: number;
  lng: number;
  source_url: string;
  checked_at: string;
  verified: boolean;
};

/** Approximate district centres from src/lib/district-geo.ts; an office >8 km from its centre is flagged and left unverified. */
const CENTROIDS: Record<string, [number, number]> = {};
{
  const src = readFileSync(join(dirname(fileURLToPath(import.meta.url)), "..", "src", "lib", "district-geo.ts"), "utf8");
  for (const m of src.matchAll(/(\w+): \[(\d+\.\d+), (\d+\.\d+)\]/g)) CENTROIDS[m[1]] = [+m[2], +m[3]];
}
function distKm(a: number, b: number, c: number, d: number): number {
  const r = Math.PI / 180;
  const h = Math.sin(((c - a) * r) / 2) ** 2 + Math.cos(a * r) * Math.cos(c * r) * Math.sin(((d - b) * r) / 2) ** 2;
  return 12742 * Math.asin(Math.sqrt(h));
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const thaiDigits = (s: string) => s.replace(/[๐-๙]/g, (d) => String(d.charCodeAt(0) - 0x0e50));

async function getText(url: string): Promise<string | null> {
  try {
    const res = await fetch(url, { headers: { "User-Agent": UA }, signal: AbortSignal.timeout(8_000) });
    return res.ok ? await res.text() : null;
  } catch {
    return null;
  }
}

/** Visible text of the page footer (the block with address and phone), digits normalised. */
function footerText(html: string): string {
  const i = html.indexOf("<footer");
  const part = (i >= 0 ? html.slice(i) : html).slice(0, 300_000);
  const text = part
    .replace(/<script[\s\S]*?<\/script>/g, " ")
    .replace(/<style[\s\S]*?<\/style>/g, " ")
    .replace(/<[^>]+>/g, " ")
    .replace(/&nbsp;|&#160;/g, " ")
    .replace(/&amp;/g, "&")
    .replace(/\s+/g, " ")
    .slice(0, 6000);
  return thaiDigits(text);
}

function parseAddress(foot: string): string | undefined {
  // Linear scan: find a postal code, take the 160 chars before it, start at the last "เลขที่" (or house number).
  for (let from = 0; ; ) {
    const m = /10\d{3}(?!\d)/.exec(foot.slice(from));
    if (!m) return undefined;
    const end = from + m.index + 5;
    from = end;
    const win = foot.slice(Math.max(0, end - 160), end);
    let start = win.lastIndexOf("เลขที่");
    if (start < 0) {
      const n = /\d[\d/-]*\s+(?:ถนน|ถ\.|ซอย|หมู่)/.exec(win);
      if (!n) continue;
      start = n.index;
    }
    const out = win.slice(start).replace(/\s+/g, " ").trim();
    if (/(ถนน|ถ\.|ซอย|แขวง|เขต)/.test(out)) return out;
  }
}

function parsePhone(foot: string): string | undefined {
  const i = foot.search(/โทรศัพท์(กลาง)?|โทร\b/);
  if (i < 0) return undefined;
  const m = foot.slice(i, i + 90).match(/0[\s-]*2[\s-]*(\d{3})[\s-]*(\d{4})/);
  return m ? `02-${m[1]}-${m[2]}` : undefined;
}

/** "เวลาทำการ 08.00-16.00 น." style statement on the page. */
function parseHours(foot: string): Hours | undefined {
  const m = foot.match(/เวลา(?:ทำการ|เปิดให้บริการ|ราชการ)\s*:?\s*(\d{1,2})[.:](\d{2})\s*[-–]\s*(\d{1,2})[.:](\d{2})/);
  if (!m) return undefined;
  const [, h1, m1, h2, m2] = m;
  const t = (h: string, mm: string) => `${h.padStart(2, "0")}:${mm}`;
  return {
    th: `เวลาทำการ ${t(h1, m1)}–${t(h2, m2)} น. (ตามที่เขตแจ้งบนเว็บไซต์)`,
    en: `Opening time ${t(h1, m1)}–${t(h2, m2)} (as stated on the district website)`,
    schedule: [{ days: [1, 2, 3, 4, 5], open: +h1 * 60 + +m1, close: +h2 * 60 + +m2 }],
  };
}

const FALLBACK_HOURS: Hours = {
  th: "โดยทั่วไป จันทร์–ศุกร์ 08:30–16:30 น. ยกเว้นวันหยุดราชการ (ยังไม่พบเวลาทำการบนหน้าเว็บของเขต โปรดโทรสอบถามก่อนไป)",
  en: "Usually Mon–Fri 08:30–16:30 except public holidays (the district website does not state opening hours; call before you go)",
  schedule: [{ days: [1, 2, 3, 4, 5], open: 510, close: 990 }],
};

type Geo = { lat: number; lng: number; exact: boolean; osmAddress?: string };

async function nominatim(q: string): Promise<Record<string, unknown>[]> {
  const url = `https://nominatim.openstreetmap.org/search?format=jsonv2&addressdetails=0&limit=8&countrycodes=th&accept-language=th&q=${encodeURIComponent(q)}`;
  await sleep(DELAY_MS);
  const text = await getText(url);
  try {
    return text ? (JSON.parse(text) as Record<string, unknown>[]) : [];
  } catch {
    return [];
  }
}

const inBangkok = (lat: number, lng: number) => lat > 13.5 && lat < 14.0 && lng > 100.3 && lng < 100.95;

/** The office building: named "สำนักงานเขต<ชื่อ>" and located inside that district. */
async function geocode(th: string): Promise<Geo | null> {
  for (const q of [`สำนักงานเขต${th}`, `สำนักงานเขต${th} กรุงเทพมหานคร`]) {
    const hits = await nominatim(q);
    for (const h of hits) {
      const name = String(h.name ?? "");
      const display = String(h.display_name ?? "");
      const lat = Number(h.lat);
      const lng = Number(h.lon);
      const exactName = name.replace(/\s/g, "") === `สำนักงานเขต${th}`;
      if (exactName && display.includes(`เขต${th},`) && display.includes("กรุงเทพมหานคร") && inBangkok(lat, lng)) {
        return { lat, lng, exact: true, osmAddress: display };
      }
    }
  }
  // approximate: the district itself (a boundary centre), never claimed as the office
  const hits = await nominatim(`เขต${th} กรุงเทพมหานคร`);
  for (const h of hits) {
    const lat = Number(h.lat);
    const lng = Number(h.lon);
    if (String(h.display_name ?? "").includes("กรุงเทพมหานคร") && inBangkok(lat, lng)) return { lat, lng, exact: false };
  }
  return null;
}

const CHECKPOINT = "/tmp/offices-partial.json";
const withTimeout = <T,>(p: Promise<T>, ms: number, label: string) =>
  Promise.race([p, new Promise<T>((_, rej) => setTimeout(() => rej(new Error(`timeout ${label}`)), ms))]);

async function build(): Promise<Office[]> {
  let out: Office[] = [];
  try {
    out = JSON.parse(readFileSync(CHECKPOINT, "utf8")) as Office[];
  } catch {}
  for (const [slug, th, en] of DISTRICTS) {
    if (out.some((o) => o.districtSlug === slug)) continue;
    const t0 = Date.now();
    try {
      out.push(await withTimeout(one(slug, th, en), 25_000, slug));
    } catch (e) {
      console.warn(`FAIL ${slug}: ${(e as Error).message} (${Date.now() - t0} ms)`);
      continue;
    }
    writeFileSync(CHECKPOINT, JSON.stringify(out));
    console.log(`${slug} ${Date.now() - t0} ms verified=${out[out.length - 1].verified}`);
  }
  return out;
}

async function one(slug: string, th: string, en: string): Promise<Office> {
  {
    const portal = slug in PORTAL_SLUG ? PORTAL_SLUG[slug] : slug;
    const source = portal ? `https://webportal.bangkok.go.th/${portal}` : "https://www.bangkok.go.th/";
    let foot = "";
    if (portal) {
      await sleep(DELAY_MS);
      // ?cover=1 skips the portal's cover page, which is a bare redirect for some districts
      const html = await getText(`${source}/index?cover=1`);
      if (html) foot = footerText(html);
    }
    const address = parseAddress(foot);
    const phone = parsePhone(foot);
    const hours = HOURS_OVERRIDE[slug] ?? parseHours(foot);
    const geo = await geocode(th);
    if (!geo) throw new Error(`no coordinates for ${slug}`);

    const c = CENTROIDS[slug];
    const km = c ? distKm(c[0], c[1], geo.lat, geo.lng) : 0;
    if (km > 8) console.warn(`FLAG ${slug}: ${km.toFixed(1)} km from centroid`);
    const verified = Boolean(address && phone && hours && geo.exact && km <= 8);
    return {
      id: `district-office-${slug}`,
      districtSlug: slug,
      kind: "district-office",
      name_th: `สำนักงานเขต${th}`,
      name_en: `${en} District Office`,
      // no official address found: fall back to the OSM label and leave verified false
      address_th: address ?? (geo.osmAddress ? geo.osmAddress.replace(/, ประเทศไทย$/, "") : `เขต${th} กรุงเทพมหานคร`),
      ...(phone ? { phone } : {}),
      hours_th: (hours ?? FALLBACK_HOURS).th,
      hours_en: (hours ?? FALLBACK_HOURS).en,
      schedule: (hours ?? FALLBACK_HOURS).schedule,
      lat: Math.round(geo.lat * 1e6) / 1e6,
      lng: Math.round(geo.lng * 1e6) / 1e6,
      source_url: source,
      checked_at: CHECKED_AT,
      verified,
    };
  }
}

const offices = await build();

const slugs = new Set(offices.map((o) => o.districtSlug));
const ids = new Set(offices.map((o) => o.id));
if (offices.length !== 50 || slugs.size !== 50 || ids.size !== 50) throw new Error("expected 50 unique offices");

const here = dirname(fileURLToPath(import.meta.url));
const file = join(here, "..", "src", "lib", "offices-data.ts");
const body = `import type { Office } from "./offices";

/**
 * Bangkok (BMA) district offices. GENERATED by \`scripts/build-offices.ts\` (checked ${CHECKED_AT}); edit the
 * script or its overrides, not this file. Address, phone and hours come from each district's page on
 * webportal.bangkok.go.th; coordinates come from OpenStreetMap (no official page lists them).
 * \`verified\` is false when any of address, phone, hours or the exact office coordinates is missing.
 */
// prettier-ignore
export const OFFICES: Office[] = ${JSON.stringify(offices, null, 2)};
`;
writeFileSync(file, body);
console.log(`wrote ${offices.length} offices (${offices.filter((o) => o.verified).length} verified) -> ${file}`);
