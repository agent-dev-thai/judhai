/**
 * Live data for the C15–C17 blocks: Open-Meteo weather and PM2.5, and Thai Meteorological Department
 * warnings. Server-side only, with short timeouts and an in-memory cache per instance. Only a district
 * centre goes out (never the visitor's position or text), and nothing about the visitor is logged.
 * Any failure or timeout returns null: the chat then shows no live block.
 */
import { z } from "zod";

const TIMEOUT_MS = 2500;
const DATA_TTL_MS = 15 * 60_000;
/** A failed fetch is remembered briefly, so an outage does not add a timeout to every request. */
const FAIL_TTL_MS = 2 * 60_000;

type Entry = { until: number; value: Promise<unknown> };
const cache = new Map<string, Entry>();

/** The cached value for `key`, loading it once (concurrent callers share the request). */
function cached<T>(key: string, load: () => Promise<T>, now = Date.now()): Promise<T | null> {
  const hit = cache.get(key);
  if (hit && hit.until > now) {
    return hit.value as Promise<T | null>;
  }
  const value = load().catch(() => {
    cache.set(key, { until: Date.now() + FAIL_TTL_MS, value: Promise.resolve(null) });
    return null;
  });
  cache.set(key, { until: now + DATA_TTL_MS, value });
  return value;
}

/** Tests only. */
export function clearLiveCache() {
  cache.clear();
}

async function getJson(url: string): Promise<unknown> {
  const response = await fetch(url, { signal: AbortSignal.timeout(TIMEOUT_MS), cache: "no-store" });
  if (!response.ok) {
    throw new Error(`HTTP ${response.status}`);
  }
  // JSON is UTF-8 whatever the header says (data.tmd.go.th labels its UTF-8 body "tis620").
  return response.json();
}

// ───────────── Open-Meteo ─────────────

const num = z.number().nullable();

const forecastSchema = z.object({
  hourly: z.object({
    time: z.array(z.string()),
    temperature_2m: z.array(num),
    precipitation_probability: z.array(num),
    weather_code: z.array(num),
  }),
});

const airSchema = z.object({ hourly: z.object({ time: z.array(z.string()), pm2_5: z.array(num) }) });

/** One forecast hour, `time` in Bangkok local time ("2026-11-30T09:00"). */
export type WeatherHour = { time: string; tempC: number | null; rainPct: number | null; code: number | null };
export type AirHour = { time: string; pm25: number | null };
export type Point = { lat: number; lng: number };

const coord = (value: number) => value.toFixed(3);

/** Hourly temperature, chance of rain and WMO weather code for today and the next two days. */
export function fetchForecast(point: Point): Promise<WeatherHour[] | null> {
  const query = new URLSearchParams({
    latitude: coord(point.lat),
    longitude: coord(point.lng),
    hourly: "temperature_2m,precipitation_probability,weather_code",
    timezone: "Asia/Bangkok",
    forecast_days: "3",
  });
  return cached(`forecast:${query}`, async () => {
    const { hourly } = forecastSchema.parse(await getJson(`https://api.open-meteo.com/v1/forecast?${query}`));
    return hourly.time.map((time, i) => ({
      time,
      tempC: hourly.temperature_2m[i] ?? null,
      rainPct: hourly.precipitation_probability[i] ?? null,
      code: hourly.weather_code[i] ?? null,
    }));
  });
}

/** Hourly PM2.5 (µg/m³) from three days ago to three days ahead: a week around today. */
export function fetchAir(point: Point): Promise<AirHour[] | null> {
  const query = new URLSearchParams({
    latitude: coord(point.lat),
    longitude: coord(point.lng),
    hourly: "pm2_5",
    timezone: "Asia/Bangkok",
    past_days: "3",
    forecast_days: "4",
  });
  return cached(`air:${query}`, async () => {
    const { hourly } = airSchema.parse(await getJson(`https://air-quality-api.open-meteo.com/v1/air-quality?${query}`));
    return hourly.time.map((time, i) => ({ time, pm25: hourly.pm2_5[i] ?? null }));
  });
}

// ───────────── Thai Meteorological Department warnings ─────────────

/**
 * TMD's public warning API (WeatherWarningNews v2). `uid=api&ukey=api12345` is the open demo account
 * TMD publishes for it; TMD_UID / TMD_UKEY override it with a registered one.
 */
function tmdUrl(): string {
  const uid = process.env.TMD_UID || "api";
  const ukey = process.env.TMD_UKEY || "api12345";
  return `https://data.tmd.go.th/api/WeatherWarningNews/v2/?uid=${encodeURIComponent(uid)}&ukey=${encodeURIComponent(ukey)}&format=json`;
}

// Fields come as a string, null, or a [Thai, English] pair depending on the warning.
const field = z.union([z.string(), z.null(), z.array(z.string().nullable())]).optional();
const warningSchema = z.object({
  AnnounceDate: z.string(),
  EffectStartDate: z.string().nullish(),
  EffectEndDate: z.string().nullish(),
  TitleThai: field,
  HeadlineThai: field,
  TitleEnglish: field,
  HeadlineEnglish: field,
});
const tmdSchema = z.object({ Warning: z.union([warningSchema, z.array(warningSchema)]).optional() });

/** One TMD warning; times are Bangkok local ("2026-11-29 15:59:18"). */
export type TmdWarning = {
  announced: string;
  start: string | null;
  end: string | null;
  titleTh: string;
  headlineTh: string;
  titleEn: string;
  headlineEn: string;
};

function pick(value: z.infer<typeof field>, which: "first" | "last"): string {
  if (Array.isArray(value)) {
    const texts = value.filter((item): item is string => typeof item === "string" && item.trim() !== "");
    return (which === "first" ? texts[0] : texts.at(-1)) ?? "";
  }
  return value?.trim() ?? "";
}

/** The warnings in a WeatherWarningNews v2 response (one object or a list). */
export function parseTmdWarnings(body: unknown): TmdWarning[] {
  const parsed = tmdSchema.parse(body).Warning;
  const list = parsed ? (Array.isArray(parsed) ? parsed : [parsed]) : [];
  return list.map((item) => ({
    announced: item.AnnounceDate,
    start: item.EffectStartDate ?? null,
    end: item.EffectEndDate ?? null,
    titleTh: pick(item.TitleThai, "first"),
    headlineTh: pick(item.HeadlineThai, "first"),
    titleEn: pick(item.TitleEnglish, "last"),
    headlineEn: pick(item.HeadlineEnglish, "last"),
  }));
}

export function fetchTmdWarnings(): Promise<TmdWarning[] | null> {
  return cached("tmd-warnings", async () => parseTmdWarnings(await getJson(tmdUrl())));
}
