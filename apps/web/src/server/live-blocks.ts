/**
 * When and how the chat shows live data: C15 weather, C16 PM2.5, C17 city alert (TMD warnings).
 * Rules only, no model call. A weather or dust question with no service in it gets the block and a short
 * reply built from the data alone; a place answer gets C15 when rain is likely; C17 goes before the
 * answer. No data (fetch failed, timed out, or live data off) means no block, never an error.
 * See docs/spec/07-frontend-reference.md § Live blocks.
 */
import type { InferUIMessageChunk } from "ai";

import type { BlockData } from "@/components/blocks/types";
import type { ChatMessage } from "@/lib/chat-types";
import { findDistrictInText, getDemoDistrict } from "@/lib/demo-cases";
import { OFFICES } from "@/lib/offices-data";
import { isPlaceQuestion } from "@/server/blocks";
import { config } from "@/server/config";
import { newId } from "@/server/ids";
import {
  fetchAir,
  fetchForecast,
  fetchTmdWarnings,
  type AirHour,
  type Point,
  type TmdWarning,
  type WeatherHour,
} from "@/server/live-data";
import { createSpokenWriter } from "@/server/spoken";
import type { Timings } from "@/server/timing";

type Locale = "th" | "en";
type Chunk = InferUIMessageChunk<ChatMessage>;
type Out = { write: (chunk: Chunk) => void };
export type Day = "today" | "tomorrow";

// ───────────── triggers ─────────────

// "อากาศ" but not ท่าอากาศยาน (airport) or คุณภาพอากาศ / มลพิษทางอากาศ (dust); "rain" but not "train".
// prettier-ignore
const WEATHER = /ฝนตก|ฝนจะตก|ฝนฟ้าคะนอง|ฝนหนัก|(?<!ท่า|คุณภาพ|ทาง)อากาศ(?!ยาน)|พยากรณ์|อุณหภูมิ|ร้อนไหม|หนาวไหม|พายุ|\bweather\b|\brain|\bforecast|\btemperature|\bstorm/i;
const DUST = /ฝุ่น|pm\s?2\.?5|มลพิษ|คุณภาพอากาศ|หมอกควัน|air quality|\bsmog|\bdust|pollution/i;
// prettier-ignore
const ALERT = /น้ำท่วม|ท่วมขัง|ปิดถนน|ปิดการจราจร|ไฟดับ|ไฟฟ้าดับ|เตือนภัย|พายุ|ฝนตกหนัก|\bflood|road clos|power (cut|outage)|blackout|\bstorm|warning/i;
// A government service in the message: then the normal answer runs and live blocks only trail it.
// prettier-ignore
const SERVICE = /บัตร|ทะเบียน|เอกสาร|ใบอนุญาต|ใบขับขี่|ภาษี|สวัสดิการ|เบี้ย|ยื่น|คำร้อง|ค่าธรรมเนียม|สมัคร|แจ้งเกิด|แจ้งตาย|หนังสือเดินทาง|พาสปอร์ต|ประกันสังคม|ร้องเรียน|แจ้งปัญหา|\bcard\b|licen[cs]e|permit|\btax|passport|register|document|\bfee|benefit|\bapply|complain/i;
const TOMORROW = /พรุ่งนี้|tomorrow/i;

export type LiveTopic = {
  weather: boolean;
  air: boolean;
  /** Flood, road closure, power cut or storm words: an active warning is shown before the answer. */
  alertCue: boolean;
  /** Only weather or dust: answered from the data, without the classifier or the answer model. */
  pure: boolean;
  day: Day;
};

export function liveTopic(question: string): LiveTopic {
  const air = DUST.test(question);
  const weather = WEATHER.test(question);
  return {
    weather,
    air,
    alertCue: ALERT.test(question),
    pure: (weather || air) && !SERVICE.test(question) && !isPlaceQuestion(question),
    day: TOMORROW.test(question) ? "tomorrow" : "today",
  };
}

// ───────────── time and place ─────────────

/** Bangkok's date ("2026-11-29") and hour, `days` ahead. */
function bangkok(now: Date, days = 0): { date: string; hour: number } {
  const local = new Date(now.getTime() + 7 * 3_600_000 + days * 86_400_000);
  return { date: local.toISOString().slice(0, 10), hour: local.getUTCHours() };
}

const BANGKOK_CENTRE: Point = { lat: 13.7563, lng: 100.5018 };

type Area = { slug: string | null; point: Point; name: Record<Locale, string> };

/** The district's office coordinates (the only position ever sent out), else the city centre. */
export function areaFor(slug: string | null | undefined): Area {
  const office = slug ? OFFICES.find((item) => item.kind === "district-office" && item.districtSlug === slug) : undefined;
  const district = slug ? getDemoDistrict(slug, "th") : null;
  if (!office || !district) {
    return { slug: null, point: BANGKOK_CENTRE, name: { th: "กรุงเทพฯ", en: "Bangkok" } };
  }
  return {
    slug: district.slug,
    point: { lat: office.lat, lng: office.lng },
    name: { th: `เขต${district.name_th}`, en: district.name_en },
  };
}

const DAY_LABEL: Record<Locale, Record<Day, string>> = {
  th: { today: "วันนี้", tomorrow: "พรุ่งนี้" },
  en: { today: "Today", tomorrow: "Tomorrow" },
};

// ───────────── C15 weather ─────────────

/** Hours of the day to look at: the reader's day out, or office hours when they are going to an office. */
export type Window = "day" | "office";
const WINDOW: Record<Window, [number, number]> = { day: [6, 21], office: [8, 16] };

// WMO weather codes, worst first, with the plain wording.
const CONDITIONS: { codes: number[]; th: string; en: string }[] = [
  { codes: [95, 96, 99], th: "ฝนฟ้าคะนอง", en: "Thunderstorms" },
  { codes: [65, 67, 75, 82], th: "ฝนตกหนัก", en: "Heavy rain" },
  { codes: [61, 63, 66, 80, 81], th: "ฝนตก", en: "Rain" },
  { codes: [51, 53, 55, 56, 57], th: "ฝนปรอย", en: "Drizzle" },
  { codes: [45, 48], th: "มีหมอก", en: "Fog" },
  { codes: [3], th: "เมฆมาก", en: "Cloudy" },
  { codes: [1, 2], th: "มีเมฆบางส่วน", en: "Partly cloudy" },
  { codes: [0], th: "ท้องฟ้าแจ่มใส", en: "Clear sky" },
];
const RAIN_CONDITIONS = 4; // the first four entries are rain
const PERIODS: { from: number; th: string; en: string }[] = [
  { from: 0, th: "ช่วงเช้า", en: "in the morning" },
  { from: 12, th: "ช่วงบ่าย", en: "in the afternoon" },
  { from: 18, th: "ช่วงค่ำ", en: "in the evening" },
];

const hourOf = (time: string) => Number(time.slice(11, 13));
const pad = (hour: number) => `${String(hour).padStart(2, "0")}:00`;

function rank(code: number | null): number {
  const index = CONDITIONS.findIndex((condition) => code !== null && condition.codes.includes(code));
  return index === -1 ? CONDITIONS.length : index;
}

/** The plain summary: the worst rain and when it starts if rain is likely, else the commonest sky. */
export function summarize(hours: WeatherHour[], locale: Locale): string {
  const maxRain = Math.max(0, ...hours.map((hour) => hour.rainPct ?? 0));
  const worst = hours.reduce<WeatherHour | null>((best, hour) => (!best || rank(hour.code) < rank(best.code) ? hour : best), null);
  if (worst && maxRain >= 30 && rank(worst.code) < RAIN_CONDITIONS) {
    const period = PERIODS.findLast((item) => hourOf(worst.time) >= item.from) ?? PERIODS[0];
    const condition = CONDITIONS[rank(worst.code)];
    return locale === "th" ? `${condition.th}${period.th}` : `${condition.en} ${period.en}`;
  }
  const counts = new Map<number, number>();
  for (const hour of hours) {
    const index = Math.max(rank(hour.code), RAIN_CONDITIONS);
    counts.set(index, (counts.get(index) ?? 0) + 1);
  }
  const common = [...counts.entries()].sort((a, b) => b[1] - a[1] || a[0] - b[0])[0]?.[0];
  const condition = common !== undefined ? CONDITIONS[common] : undefined;
  return condition ? condition[locale] : "";
}

/**
 * The two office hours (08:00–16:00) with the lowest chance of rain, earliest on a tie, when rain is
 * likely enough to plan around (30%+) and that window is clearly drier than the day.
 */
export function bestWindow(hours: WeatherHour[], rainPct: number): string | undefined {
  if (rainPct < 30) {
    return undefined;
  }
  let best: { start: number; pct: number } | null = null;
  for (let start = 8; start <= 14; start++) {
    const pair = hours.filter((hour) => hourOf(hour.time) === start || hourOf(hour.time) === start + 1);
    if (pair.length < 2 || pair.some((hour) => hour.rainPct === null)) {
      continue;
    }
    const pct = Math.max(...pair.map((hour) => hour.rainPct ?? 0));
    if (!best || pct < best.pct) {
      best = { start, pct };
    }
  }
  return best && best.pct <= rainPct - 10 ? `${pad(best.start)}–${pad(best.start + 2)}` : undefined;
}

export function weatherBlock(
  forecast: WeatherHour[],
  options: { day: Day; window: Window; area: Area; locale: Locale; now: Date },
): Extract<BlockData, { kind: "weather" }> | null {
  const { day, area, locale, now } = options;
  const today = bangkok(now);
  const date = day === "today" ? today.date : bangkok(now, 1).date;
  const [from, to] = WINDOW[options.window];
  // Today, only the hours still to come; late in the evening, the rest of the night.
  const start = day === "today" ? Math.max(from, today.hour) : from;
  const end = Math.max(to, start);
  const hours = forecast.filter((hour) => hour.time.startsWith(date) && hourOf(hour.time) >= start && hourOf(hour.time) <= end);
  if (hours.length === 0 || hours.some((hour) => hour.rainPct === null || hour.tempC === null)) {
    return null;
  }
  const rainPct = Math.max(...hours.map((hour) => hour.rainPct ?? 0));
  // Today: the temperature now. Tomorrow: the day's high, as a forecast reads.
  const tempC = Math.round(day === "today" ? (hours[0].tempC ?? 0) : Math.max(...hours.map((hour) => hour.tempC ?? 0)));
  const window = bestWindow(hours, rainPct);
  return {
    kind: "weather",
    area: area.name[locale],
    when: DAY_LABEL[locale][day],
    tempC,
    summary: summarize(hours, locale),
    rainPct,
    ...(window ? { bestWindow: window } : {}),
    source: "Open-Meteo",
    official: false,
  };
}

// ───────────── C16 PM2.5 ─────────────

export type Pm25Band = "veryGood" | "good" | "moderate" | "sensitive" | "unhealthy";

/** Thai PCD PM2.5 bands (24-hour average, µg/m³); the same cut-offs the C16 component colours by. */
export function pm25Band(value: number): Pm25Band {
  if (value <= 15) return "veryGood";
  if (value <= 25) return "good";
  if (value <= 37.5) return "moderate";
  if (value <= 75) return "sensitive";
  return "unhealthy";
}

const BAND: Record<Pm25Band, Record<Locale, { level: string; advice: string }>> = {
  veryGood: {
    th: { level: "อากาศดีมาก", advice: "ทำกิจกรรมกลางแจ้งได้ตามปกติ" },
    en: { level: "very good", advice: "Outdoor activities are fine." },
  },
  good: {
    th: { level: "อากาศดี", advice: "ทำกิจกรรมกลางแจ้งได้ตามปกติ" },
    en: { level: "good", advice: "Outdoor activities are fine." },
  },
  moderate: {
    th: { level: "ปานกลาง", advice: "คนทั่วไปออกข้างนอกได้ ผู้ที่ไวต่อฝุ่นควรลดเวลากลางแจ้ง" },
    en: { level: "moderate", advice: "Fine for most people; sensitive groups should spend less time outdoors." },
  },
  sensitive: {
    th: { level: "เริ่มมีผลต่อสุขภาพ", advice: "ใส่หน้ากากกันฝุ่น ลดกิจกรรมกลางแจ้ง" },
    en: { level: "starting to affect health", advice: "Wear a dust mask and cut down outdoor activity." },
  },
  unhealthy: {
    th: { level: "มีผลต่อสุขภาพ", advice: "ทุกคนควรเลี่ยงกิจกรรมกลางแจ้ง ใส่หน้ากากกันฝุ่นเมื่อออกนอกอาคาร" },
    en: { level: "affecting health", advice: "Everyone should avoid outdoor activity and wear a dust mask outside." },
  },
};

const WEEKDAY: Record<Locale, string[]> = {
  th: ["อา", "จ", "อ", "พ", "พฤ", "ศ", "ส"],
  en: ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"],
};

/** Daily means of the hourly values, for days with at least 18 hours of data. */
function dailyPm25(series: AirHour[]): Map<string, number> {
  const days = new Map<string, number[]>();
  for (const hour of series) {
    if (hour.pm25 !== null) {
      const date = hour.time.slice(0, 10);
      days.set(date, [...(days.get(date) ?? []), hour.pm25]);
    }
  }
  const means = new Map<string, number>();
  for (const [date, values] of days) {
    if (values.length >= 18) {
      means.set(date, Math.round(values.reduce((sum, value) => sum + value, 0) / values.length));
    }
  }
  return means;
}

export function airBlock(
  series: AirHour[],
  options: { day: Day; area: Area; locale: Locale; now: Date },
): Extract<BlockData, { kind: "air-quality" }> | null {
  const { day, area, locale, now } = options;
  const daily = dailyPm25(series);
  const pm25 = daily.get(bangkok(now, day === "today" ? 0 : 1).date);
  if (pm25 === undefined) {
    return null;
  }
  const band = BAND[pm25Band(pm25)][locale];
  const week = [...daily.entries()]
    .sort(([a], [b]) => a.localeCompare(b))
    .slice(-7)
    .map(([date, value]) => ({ day: WEEKDAY[locale][new Date(`${date}T00:00:00Z`).getUTCDay()], pm25: value }));
  const summary =
    locale === "th"
      ? `เฉลี่ย${DAY_LABEL.th[day]} ${area.name.th}`
      : `${DAY_LABEL.en[day]}'s average, ${area.name.en}`;
  return { kind: "air-quality", pm25, summary, advice: band.advice, ...(week.length >= 2 ? { week } : {}), source: "Open-Meteo (CAMS)", official: false };
}

// ───────────── C17 city alert ─────────────

// Warnings that cover Bangkok, and hazards worth showing (not, say, a cool-weather notice).
const BANGKOK_AREA = /กรุงเทพ|ปริมณฑล|ภาคกลาง|ประเทศไทยตอนบน|ทั่วประเทศ|ทุกภาค/;
const HAZARD = /ฝนตกหนัก|พายุ|น้ำท่วม|น้ำป่า|ฝนฟ้าคะนอง|ลมกระโชกแรง|ลูกเห็บ|ร้อนจัด/;
const MONTHS_TH = ["ม.ค.", "ก.พ.", "มี.ค.", "เม.ย.", "พ.ค.", "มิ.ย.", "ก.ค.", "ส.ค.", "ก.ย.", "ต.ค.", "พ.ย.", "ธ.ค."];
const MONTHS_EN = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

/** Bangkok-local "2026-11-29 15:59:18" as a Date. */
const tmdTime = (text: string) => new Date(`${text.trim().replace(" ", "T").slice(0, 19)}+07:00`);

/** The newest TMD warning that covers Bangkok, names a hazard and is in effect now (or announced in the last 48 h). */
export function activeBangkokWarning(warnings: TmdWarning[], now: Date): TmdWarning | null {
  const live = warnings.filter((warning) => {
    const text = `${warning.titleTh} ${warning.headlineTh}`;
    if (!BANGKOK_AREA.test(text) || !HAZARD.test(text)) {
      return false;
    }
    const announced = tmdTime(warning.announced).getTime();
    const end = warning.end ? tmdTime(warning.end).getTime() : announced + 48 * 3_600_000;
    return Number.isFinite(announced) && announced <= now.getTime() && Number.isFinite(end) && end >= now.getTime();
  });
  return live.sort((a, b) => tmdTime(b.announced).getTime() - tmdTime(a.announced).getTime())[0] ?? null;
}

export function alertBlock(warning: TmdWarning, locale: Locale, now: Date): Extract<BlockData, { kind: "city-alert" }> {
  const announced = bangkok(tmdTime(warning.announced));
  const time = warning.announced.trim().slice(11, 16);
  const [, month, dayOfMonth] = announced.date.split("-").map(Number);
  const updatedAt =
    announced.date === bangkok(now).date
      ? time
      : locale === "th"
        ? `${dayOfMonth} ${MONTHS_TH[month - 1]} ${time}`
        : `${dayOfMonth} ${MONTHS_EN[month - 1]} ${time}`;
  // "ฝนตกหนัก… (มีผลกระทบจนถึงวันที่ 30 …) ฉบับที่ 12 (336/2569)" → "ฝนตกหนัก…"
  const clean = (text: string) => text.replace(/\s*\(มีผลกระทบ[^)]*\)|\s*ฉบับที่.*$|\s*No\.\s*\d+.*$/g, "").trim();
  const th = locale === "th" || !warning.titleEn;
  const title = clean(th ? warning.titleTh : warning.titleEn);
  const detail = (th ? warning.headlineTh : warning.headlineEn).trim();
  return {
    kind: "city-alert",
    title: title || detail.slice(0, 80),
    detail: detail.length > 240 ? `${detail.slice(0, 239)}…` : detail,
    updatedAt,
    source: locale === "th" ? "กรมอุตุนิยมวิทยา" : "Thai Meteorological Department",
  };
}

// ───────────── the chat's use ─────────────

const RAIN_NOTABLE = 50; // % chance in office hours that earns a weather block under a place answer

const NO_DATA: Record<Locale, string> = {
  th: "ขออภัย ตอนนี้ดึงข้อมูลสภาพอากาศไม่ได้ ดูพยากรณ์ล่าสุดได้ที่เว็บไซต์กรมอุตุนิยมวิทยา tmd.go.th หรือโทร 1182",
  en: "Sorry, live weather data is not available right now. See the latest forecast at tmd.go.th or call 1182.",
};

function weatherLine(block: Extract<BlockData, { kind: "weather" }>, locale: Locale): string {
  if (locale === "th") {
    const best = block.bestWindow ? ` ถ้าต้องออกไปทำธุระ ช่วง ${block.bestWindow} มีโอกาสฝนน้อยที่สุด` : "";
    return `${block.when}ที่${block.area} ${block.summary} โอกาสฝนสูงสุด ${block.rainPct}% อุณหภูมิราว ${block.tempC}°C${best}`;
  }
  const best = block.bestWindow ? ` If you need to go out, ${block.bestWindow} has the lowest chance of rain.` : "";
  return `${block.when} in ${block.area}: ${block.summary.toLowerCase()}, up to ${block.rainPct}% chance of rain, around ${block.tempC}°C.${best}`;
}

function airLine(block: Extract<BlockData, { kind: "air-quality" }>, day: Day, area: Area, locale: Locale): string {
  const band = BAND[pm25Band(block.pm25)][locale];
  return locale === "th"
    ? `${DAY_LABEL.th[day]}ที่${area.name.th} ค่าฝุ่น PM2.5 เฉลี่ยราว ${block.pm25} µg/m³ อยู่ในระดับ${band.level} ${band.advice}`
    : `${DAY_LABEL.en[day]} in ${area.name.en}, PM2.5 averages about ${block.pm25} µg/m³, which is ${band.level}. ${band.advice}`;
}

export type LiveSession = {
  /** Only weather or dust: reply with `reply` instead of classifying and answering. */
  pure: boolean;
  /** The whole reply to a weather or dust question: C17 if active, a short line from the data, C15 / C16. */
  reply(out: Out, voice?: { timings: Timings }): Promise<void>;
  /** Before an answer or a report: C17 when the question touches floods, roads, power, weather or going out. */
  before(out: Out): Promise<void>;
  /** After an answer: C15 / C16 the question asked for, or C15 under a place answer when rain is likely. */
  after(out: Out, shown: { place: boolean }): Promise<void>;
};

/**
 * Live blocks for one chat turn. Fetches start at once, so they overlap the classifier; the cache makes
 * repeats free. `contextDistrict` is the reader's chosen district; a district named in the question wins.
 */
export function liveSession(question: string, contextDistrict: string | undefined, locale: Locale, now = new Date()): LiveSession {
  const topic = liveTopic(question);
  const area = areaFor(findDistrictInText(question) ?? contextDistrict);
  const enabled = config().liveData;
  const place = isPlaceQuestion(question);
  const wantsWeather = topic.weather || place;
  const wantsAlert = topic.alertCue || topic.weather || place || topic.pure;
  const forecast = enabled && wantsWeather ? fetchForecast(area.point) : Promise.resolve(null);
  const air = enabled && topic.air ? fetchAir(area.point) : Promise.resolve(null);
  const warnings = enabled && wantsAlert ? fetchTmdWarnings() : Promise.resolve(null);
  let alertShown = false;

  const writeBlock = (out: Out, id: string, data: BlockData) => out.write({ type: "data-block", id, data });

  const alert = async (out: Out) => {
    const list = alertShown ? null : await warnings;
    const warning = list ? activeBangkokWarning(list, now) : null;
    if (warning) {
      alertShown = true;
      writeBlock(out, "block-city-alert", alertBlock(warning, locale, now));
    }
  };

  // Office hours for a trip to an office: tomorrow when asked, else today until mid-afternoon, then tomorrow.
  const tripDay: Day = topic.day === "tomorrow" || bangkok(now).hour >= 15 ? "tomorrow" : "today";

  return {
    pure: topic.pure,
    async reply(out, voice) {
      const [weatherData, airData] = await Promise.all([forecast, air]);
      const weather = weatherData ? weatherBlock(weatherData, { day: topic.day, window: "day", area, locale, now }) : null;
      const dust = airData ? airBlock(airData, { day: topic.day, area, locale, now }) : null;
      const lines = [
        ...(topic.weather && weather ? [weatherLine(weather, locale)] : []),
        ...(topic.air && dust ? [airLine(dust, topic.day, area, locale)] : []),
      ];
      const text = lines.length ? lines.join("\n\n") : NO_DATA[locale];
      if (voice) {
        const spoken = createSpokenWriter((chunk) => out.write(chunk), voice.timings);
        spoken.add(text, "body");
        spoken.finish();
      }
      await alert(out);
      const textId = newId("T");
      out.write({ type: "text-start", id: textId });
      out.write({ type: "text-delta", id: textId, delta: text });
      out.write({ type: "text-end", id: textId });
      if (topic.weather && weather) writeBlock(out, "block-weather", weather);
      if (topic.air && dust) writeBlock(out, "block-air-quality", dust);
    },
    async before(out) {
      if (wantsAlert) {
        await alert(out);
      }
    },
    async after(out, shown) {
      if (topic.weather || (shown.place && place)) {
        const data = await forecast;
        const block = data ? weatherBlock(data, { day: tripDay, window: "office", area, locale, now }) : null;
        if (block && (topic.weather || block.rainPct >= RAIN_NOTABLE)) {
          writeBlock(out, "block-weather", block);
        }
      }
      if (topic.air) {
        const data = await air;
        const block = data ? airBlock(data, { day: topic.day, area, locale, now }) : null;
        if (block) writeBlock(out, "block-air-quality", block);
      }
    },
  };
}
