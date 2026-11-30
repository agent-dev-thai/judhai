/**
 * Numbers the place card shows that no public source gives yet. Both are labelled on screen:
 * - the live queue (C10) is SAMPLE data: BMA publishes only monthly booking counts per district
 *   (data.bangkok.go.th, "สถิติผู้จองคิวล่วงหน้าแยกตามสำนักงานเขต (BMA Q)"), no real-time queue;
 * - the trip time (C35) is an ESTIMATE from straight-line distance, not a timetable or a route.
 * Pure functions: the position passed in stays in the browser.
 */
import { distanceKm } from "@/lib/offices";

/** FNV-1a, so the same office in the same hour always shows the same sample. */
function hash(text: string): number {
  let h = 0x811c9dc5;
  for (let i = 0; i < text.length; i++) {
    h ^= text.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  return h >>> 0;
}

/** A stable sample queue for an office: the same for one office within one Bangkok clock hour. */
export function sampleQueue(officeId: string, now: Date): { waiting: number; waitMin: number; updatedAgoMin: number } {
  const local = new Date(now.getTime() + 7 * 3_600_000);
  const h = hash(`${officeId}:${local.toISOString().slice(0, 13)}`);
  const waiting = 3 + (h % 16);
  const perPerson = 2 + ((h >>> 8) % 2);
  return {
    waiting,
    waitMin: Math.max(5, Math.round((waiting * perPerson) / 5) * 5),
    updatedAgoMin: 1 + ((h >>> 12) % 9),
  };
}

/** Urban roads are longer than the straight line; speeds are rough Bangkok averages. */
const ROAD_FACTOR = 1.4;
const WALK_KMH = 4.5;
const BUS_KMH = 15;
const TAXI_KMH = 22;
/** Walking to a main road or a bus stop first, when the trip is not on foot. */
const TO_STOP_MIN = 5;
/** Up to this road distance the estimate is a walk. */
const WALK_MAX_KM = 1.2;

const roundUp5 = (minutes: number) => Math.max(5, Math.ceil(minutes / 5) * 5);

export type TripEstimate =
  | { kind: "walk"; km: number; walkMin: number; totalMin: number }
  | { kind: "ride"; km: number; toStopMin: number; busMin: number; taxiMin: number; totalMin: number };

/** A rough trip time from `from` to `to` by straight-line distance: a walk when close, else walk + bus or taxi. */
export function tripEstimate(from: { lat: number; lng: number }, to: { lat: number; lng: number }): TripEstimate {
  const straight = distanceKm(from, to);
  const road = straight * ROAD_FACTOR;
  const km = Math.round(straight * 10) / 10;
  if (road <= WALK_MAX_KM) {
    const walkMin = roundUp5((road / WALK_KMH) * 60);
    return { kind: "walk", km, walkMin, totalMin: walkMin };
  }
  const busMin = roundUp5((road / BUS_KMH) * 60);
  const taxiMin = roundUp5((road / TAXI_KMH) * 60);
  return { kind: "ride", km, toStopMin: TO_STOP_MIN, busMin, taxiMin, totalMin: TO_STOP_MIN + busMin };
}
