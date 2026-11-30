import { getDemoDistrict } from "./demo-cases";
import { OFFICES } from "./offices-data";

/**
 * Approximate centre (lat, lng) of each of the 50 BMA districts, keyed by the app's district slugs.
 * The values are rounded, well-known district-office / centre coordinates, NOT survey data.
 * The match is "nearest district centre", not boundary-exact: a point near a border can land in the
 * neighbouring district. Used in the browser only, so a position never has to leave the device.
 */
// prettier-ignore
const CENTROIDS: Record<string, [lat: number, lng: number]> = {
  phranakhon: [13.757, 100.499], dusit: [13.775, 100.519], nongchok: [13.855, 100.862],
  bangrak: [13.727, 100.523], bangkhen: [13.876, 100.596], bangkapi: [13.765, 100.647],
  pathumwan: [13.744, 100.53], pomprapsattruphai: [13.753, 100.513], phrakhanong: [13.705, 100.595],
  minburi: [13.813, 100.728], latkrabang: [13.722, 100.778], yannawa: [13.696, 100.54],
  samphanthawong: [13.74, 100.512], phayathai: [13.783, 100.543], thonburi: [13.723, 100.485],
  bangkokyai: [13.74, 100.47], huaikhwang: [13.778, 100.574], khlongsan: [13.727, 100.505],
  talingchan: [13.769, 100.44], bangkoknoi: [13.764, 100.465], bangkhunthian: [13.6, 100.43],
  phasicharoen: [13.716, 100.435], nongkhaem: [13.704, 100.355], ratburana: [13.683, 100.506],
  bangphlat: [13.8, 100.49], dindaeng: [13.769, 100.556], buengkum: [13.796, 100.67],
  sathon: [13.718, 100.528], bangsue: [13.82, 100.533], chatuchak: [13.83, 100.553],
  bangkholaem: [13.693, 100.5], prawet: [13.701, 100.69], khlongtoei: [13.712, 100.565],
  suanluang: [13.73, 100.65], chomthong: [13.66, 100.475], donmueang: [13.91, 100.59],
  ratchathewi: [13.764, 100.533], latphrao: [13.813, 100.605], watthana: [13.734, 100.58],
  bangkhae: [13.695, 100.4], laksi: [13.883, 100.57], saimai: [13.94, 100.66],
  khannayao: [13.83, 100.674], saphansung: [13.76, 100.69], wangthonglang: [13.787, 100.612],
  khlongsamwa: [13.861, 100.71], bangna: [13.669, 100.6], thawiwatthana: [13.78, 100.35],
  thungkhru: [13.61, 100.5], bangbon: [13.66, 100.39],
};

/** Farther than this from every centre means "not in Bangkok". */
const MAX_KM = 35;

function haversineKm(lat1: number, lng1: number, lat2: number, lng2: number): number {
  const rad = Math.PI / 180;
  const dLat = (lat2 - lat1) * rad;
  const dLng = (lng2 - lng1) * rad;
  const a = Math.sin(dLat / 2) ** 2 + Math.cos(lat1 * rad) * Math.cos(lat2 * rad) * Math.sin(dLng / 2) ** 2;
  return 12742 * Math.asin(Math.sqrt(a));
}

export type NearestDistrict = { slug: string; name_th: string; name_en: string; distanceKm: number };

/** The district whose centre is nearest to the point, or null when the point is outside Bangkok. */
export function nearestDistrict(lat: number, lng: number): NearestDistrict | null {
  if (!Number.isFinite(lat) || !Number.isFinite(lng)) return null;
  let best: { slug: string; km: number } | null = null;
  // Curated district-office coordinates win over the rounded centre table, slug by slug.
  const points = new Map<string, [number, number]>(Object.entries(CENTROIDS));
  for (const o of OFFICES) {
    if (o.kind === "district-office" && points.has(o.districtSlug)) points.set(o.districtSlug, [o.lat, o.lng]);
  }
  for (const [slug, [dLat, dLng]] of points) {
    const km = haversineKm(lat, lng, dLat, dLng);
    if (!best || km < best.km) best = { slug, km };
  }
  if (!best || best.km > MAX_KM) return null;
  const district = getDemoDistrict(best.slug, "th");
  if (!district) return null;
  return { slug: best.slug, name_th: district.name_th, name_en: district.name_en, distanceKm: best.km };
}
