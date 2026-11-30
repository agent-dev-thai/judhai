/**
 * Sample reports and case statuses for the demo. Nothing here reaches an agency and nothing is stored:
 * a report or case id encodes the district, the day, the issue types and whether it was submitted, so
 * the chat, the submit route and the detail pages rebuild the same object from the id alone. A few
 * fixed sample reports (dated relative to today) give the status flow something to show.
 *
 * Shared by the server (chat, `POST /api/reports/{id}/submit`) and the detail pages. The user's own
 * words are never kept: only the issue types detected in them.
 */
import type {
  Agency,
  CaseStatus,
  CaseStep,
  DistrictRef,
  Report,
  ReportCase,
} from "@/lib/chat-types";

export type DemoLocale = "th" | "en";

// --- Districts -------------------------------------------------------------------------------

type DistrictRow = [slug: string, th: string, en: string];

// The 50 districts of Bangkok. The order is part of the id format: append, never reorder.
// prettier-ignore
const DISTRICTS: DistrictRow[] = [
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

const DISTRICT_INDEX = new Map(DISTRICTS.map(([slug], index) => [slug, index]));

export type DemoDistrict = DistrictRef & { name_th: string; name_en: string; office: Agency };

function districtAt(index: number, locale: DemoLocale): DemoDistrict {
  const [slug, th, en] = DISTRICTS[index];
  return {
    slug,
    name: locale === "th" ? th : en,
    name_th: th,
    name_en: en,
    office: {
      id: `bma-district-${slug}`,
      name: locale === "th" ? `สำนักงานเขต${th}` : `${en} District Office`,
      tag: "bma",
    },
  };
}

export function isDemoDistrict(slug: string): boolean {
  return DISTRICT_INDEX.has(slug);
}

export function getDemoDistrict(slug: string, locale: DemoLocale): DemoDistrict | null {
  const index = DISTRICT_INDEX.get(slug);
  return index === undefined ? null : districtAt(index, locale);
}

/** All districts as picker options, sorted by name in the given language. */
export function listDemoDistricts(locale: DemoLocale): DistrictRef[] {
  return DISTRICTS.map((_, index) => {
    const { slug, name } = districtAt(index, locale);
    return { slug, name };
  }).sort((a, b) => a.name.localeCompare(b.name, locale));
}

const squash = (text: string) => text.toLowerCase().replace(/[\s\-.]/g, "");

/** The district named in the text, by Thai or English name. The longest match wins (ทวีวัฒนา over วัฒนา). */
export function findDistrictInText(text: string): string | null {
  const plain = squash(text);
  let best: { slug: string; length: number } | null = null;
  for (const [slug, th, en] of DISTRICTS) {
    for (const name of [th, squash(en)]) {
      if (plain.includes(name) && (!best || name.length > best.length)) {
        best = { slug, length: name.length };
      }
    }
  }
  return best?.slug ?? null;
}

// --- Issue types ------------------------------------------------------------------------------

type AgencyKey = "district" | "mea" | "mwa";

const AGENCIES: Record<Exclude<AgencyKey, "district">, Record<DemoLocale, Agency>> = {
  mea: {
    th: { id: "mea", name: "การไฟฟ้านครหลวง", tag: "mea" },
    en: { id: "mea", name: "Metropolitan Electricity Authority", tag: "mea" },
  },
  mwa: {
    th: { id: "mwa", name: "การประปานครหลวง", tag: "mwa" },
    en: { id: "mwa", name: "Metropolitan Waterworks Authority", tag: "mwa" },
  },
};

type Issue = {
  type: string;
  label: Record<DemoLocale, string>;
  agency: AgencyKey;
  /** Sample timeframe in days, or null when it is not known. */
  eta: number | null;
  reason: Record<DemoLocale, string>;
  note?: Record<DemoLocale, string>;
  /** Each inner list matches when all its words appear. ASCII words match at a word start. */
  words: string[][];
};

const ROAD_NOTE = {
  th: "อาจมีการส่งต่อ หากถนนอยู่ในความดูแลของหน่วยงานอื่น",
  en: "May be forwarded if another agency owns this road",
};

// The order is part of the id format (one bit per type): append, never reorder. `unknown` stays last.
// prettier-ignore
const ISSUES: Issue[] = [
  {
    type: "pole_leaning", agency: "mea", eta: 7,
    label: { th: "เสาไฟฟ้าเอียง / สายไฟห้อยต่ำ", en: "Leaning power pole / low wires" },
    reason: { th: "เสาและสายไฟฟ้าในกรุงเทพฯ อยู่ในความดูแลของการไฟฟ้านครหลวง (กฎตัวอย่าง)", en: "Power poles and lines in Bangkok belong to the Metropolitan Electricity Authority (sample rule)" },
    words: [["เสา", "เอียง"], ["เสา", "ล้ม"], ["สายไฟ", "ห้อย"], ["สายไฟ", "ต่ำ"], ["สายไฟ", "ขาด"], ["lamp post"], ["lamppost"], ["pole"], ["lean"], ["wires", "hang"], ["wire", "down"]],
  },
  {
    type: "streetlight_out", agency: "district", eta: 5,
    label: { th: "ไฟส่องสว่างทางสาธารณะดับ", en: "Street light out" },
    reason: { th: "ไฟส่องสว่างบนถนนและซอยสาธารณะ สำนักงานเขตรับเรื่องเป็นลำดับแรก (กฎตัวอย่าง)", en: "The district office takes reports of public street lights first (sample rule)" },
    words: [["ไฟ", "ดับ"], ["ไฟไม่ติด"], ["ไฟไม่สว่าง"], ["ไฟส่องสว่าง"], ["streetlight"], ["light", "out"], ["light", "not working"], ["light", "broken"]],
  },
  {
    type: "sidewalk_damaged", agency: "district", eta: 14,
    label: { th: "ทางเท้าชำรุด / ทรุด", en: "Damaged or sunken footpath" },
    reason: { th: "ทางเท้าในเขตอยู่ในความดูแลของสำนักงานเขต (กฎตัวอย่าง)", en: "Footpaths in the district belong to the district office (sample rule)" },
    words: [["ทางเท้า"], ["ฟุตบาท"], ["ฟุตปาธ"], ["บาทวิถี"], ["footpath"], ["sidewalk"], ["pavement"]],
  },
  {
    type: "road_damaged", agency: "district", eta: 10, note: ROAD_NOTE,
    label: { th: "ถนนชำรุด / เป็นหลุม", en: "Damaged road / pothole" },
    reason: { th: "ถนนในซอยอยู่ในความดูแลของสำนักงานเขตเป็นหลัก (กฎตัวอย่าง)", en: "Side roads are mostly looked after by the district office (sample rule)" },
    words: [["หลุม"], ["ถนน", "ทรุด"], ["ถนน", "พัง"], ["ถนน", "แตก"], ["ถนน", "ชำรุด"], ["pothole"], ["road", "damage"], ["road", "crack"], ["road", "sunk"]],
  },
  {
    type: "drain_blocked", agency: "district", eta: 3,
    label: { th: "ท่อระบายน้ำอุดตัน / น้ำท่วมขัง", en: "Blocked drain / standing water" },
    reason: { th: "ท่อระบายน้ำในซอยอยู่ในความดูแลของสำนักงานเขต (กฎตัวอย่าง)", en: "Drains in side streets belong to the district office (sample rule)" },
    words: [["ท่อตัน"], ["ท่อระบายน้ำ"], ["ฝาท่อ"], ["น้ำท่วม"], ["น้ำขัง"], ["drain"], ["flood"], ["standing water"]],
  },
  {
    type: "water_leak", agency: "mwa", eta: 2,
    label: { th: "ท่อประปาแตก / น้ำรั่ว", en: "Burst or leaking water pipe" },
    reason: { th: "ท่อประปาอยู่ในความดูแลของการประปานครหลวง (กฎตัวอย่าง)", en: "Water mains belong to the Metropolitan Waterworks Authority (sample rule)" },
    words: [["ท่อแตก"], ["ท่อประปา"], ["ประปา", "รั่ว"], ["น้ำรั่ว"], ["water pipe"], ["burst pipe"], ["pipe", "leak"], ["water", "leak"]],
  },
  {
    type: "garbage", agency: "district", eta: 2,
    label: { th: "ขยะตกค้าง", en: "Uncollected rubbish" },
    reason: { th: "การเก็บขยะในเขตเป็นงานของสำนักงานเขต (กฎตัวอย่าง)", en: "Rubbish collection is run by the district office (sample rule)" },
    words: [["ขยะ"], ["garbage"], ["rubbish"], ["trash"], ["litter"]],
  },
  {
    type: "tree_fallen", agency: "district", eta: 3,
    label: { th: "ต้นไม้ล้ม / กิ่งไม้หัก", en: "Fallen tree or branch" },
    reason: { th: "ต้นไม้ริมทางสาธารณะอยู่ในความดูแลของสำนักงานเขต (กฎตัวอย่าง)", en: "Trees along public ways belong to the district office (sample rule)" },
    words: [["ต้นไม้"], ["กิ่งไม้"], ["tree"], ["branch"]],
  },
  {
    type: "unknown", agency: "district", eta: null,
    label: { th: "ปัญหาอื่น (ยังไม่ระบุประเภท)", en: "Other problem (type not identified)" },
    reason: { th: "ยังไม่พบกฎที่ตรงกับปัญหานี้ จึงส่งให้สำนักงานเขตเป็นค่าเริ่มต้น", en: "No rule matches this problem yet, so it goes to the district office by default" },
    words: [],
  },
];

const UNKNOWN = ISSUES.length - 1;
const ISSUE_BY_TYPE = new Map(ISSUES.map((issue, index) => [issue.type, index]));

function hasWord(text: string, word: string): boolean {
  if (/^[\x00-\x7f]+$/.test(word)) {
    return new RegExp(`\\b${word.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}`, "i").test(text);
  }
  return text.includes(word);
}

/** Issue types named in the text, in a fixed order. Unknown is never returned here. */
export function detectIssues(text: string): string[] {
  return ISSUES.filter((issue) => issue.words.some((group) => group.every((word) => hasWord(text, word)))).map(
    (issue) => issue.type,
  );
}

// prettier-ignore
const FILLER_TH = ["แจ้งปัญหา", "แจ้งเรื่อง", "ร้องเรียน", "อยากแจ้ง", "ต้องการแจ้ง", "ขอแจ้ง", "แจ้ง", "ปัญหา", "เรื่อง",
  "ที่เขต", "เขต", "ครับ", "ค่ะ", "คะ", "หน่อย", "ด้วย", "อยาก", "ต้องการ", "ขอ"];
// prettier-ignore
const FILLER_EN = new Set(["i", "want", "to", "would", "like", "report", "a", "an", "the", "problem", "issue", "complaint",
  "please", "make", "file", "need", "can", "you", "help", "me", "in", "at", "district", "bangkok"]);

/** True when the text asks to report but says nothing about what is wrong. */
export function needsIssueDetail(text: string): boolean {
  if (detectIssues(text).length > 0) {
    return false;
  }
  let rest = text.toLowerCase();
  for (const [, th, en] of DISTRICTS) {
    rest = rest.replaceAll(th, " ").replaceAll(en.toLowerCase(), " ");
  }
  for (const word of FILLER_TH) {
    rest = rest.replaceAll(word, " ");
  }
  rest = rest
    .split(/[^\p{L}\p{M}]+/u)
    .filter((word) => word && !FILLER_EN.has(word))
    .join("");
  return rest.length < 4;
}

/** Where this demo sends each known issue type in a district, by the sample rules. Empty for an unknown district. */
export function demoRoutes(
  slug: string,
  locale: DemoLocale,
): { issue_type: string; issue_label: string; agency: Agency }[] {
  const district = getDemoDistrict(slug, locale);
  if (!district) {
    return [];
  }
  return ISSUES.slice(0, UNKNOWN).map((issue) => ({
    issue_type: issue.type,
    issue_label: issue.label[locale],
    agency: issue.agency === "district" ? district.office : AGENCIES[issue.agency][locale],
  }));
}

// --- Days -------------------------------------------------------------------------------------

const DAY_MS = 86_400_000;
const BANGKOK_OFFSET_MS = 7 * 3_600_000;
/** Day 0 of the id format: 2026-01-01 in Bangkok. 11 bits of days last until mid 2031. */
const EPOCH_DAY = Date.UTC(2026, 0, 1) / DAY_MS;
const MAX_DAY = 2 ** 11 - 1;

function bangkokDay(now: number): number {
  return Math.floor((now + BANGKOK_OFFSET_MS) / DAY_MS) - EPOCH_DAY;
}

/** `YYYY-MM-DD` of a day number. */
function dateOf(day: number): string {
  return new Date((EPOCH_DAY + day) * DAY_MS).toISOString().slice(0, 10);
}

/** Midnight in Bangkok of a day number, as an ISO timestamp. */
function startOf(day: number): string {
  return new Date((EPOCH_DAY + day) * DAY_MS - BANGKOK_OFFSET_MS).toISOString();
}

// --- Ids --------------------------------------------------------------------------------------
// An id is 8 characters of a 30-letter alphabet: 39 bits. They hold the payload and a checksum, mixed
// by an invertible permutation so that ids look random and a typo is almost always rejected.

const ALPHABET = "ABCDEFGHJKMNPQRSTVWXYZ23456789";
const BITS = BigInt(39);
const MASK = (BigInt(1) << BITS) - BigInt(1);
const SHIFT = BigInt(20);
const K1 = BigInt("0x3C6EF372B5");
const K2 = BigInt("0x2545F4914F");

function inverse(k: bigint): bigint {
  // Newton's iteration for the inverse of an odd number modulo 2^39.
  let x = k;
  for (let i = 0; i < 6; i++) {
    x = (x * (BigInt(2) - k * x)) & MASK;
  }
  return x;
}
const K1_INV = inverse(K1);
const K2_INV = inverse(K2);

/** x ^ (x >> 20) is its own inverse on 39 bits. */
const fold = (x: bigint) => x ^ (x >> SHIFT);
const mix = (x: bigint) => fold((fold((x * K1) & MASK) * K2) & MASK);
const unmix = (x: bigint) => (fold((fold(x) * K2_INV) & MASK) * K1_INV) & MASK;

function checksum(kind: string, payload: number, bits: number): number {
  let hash = 0x811c9dc5;
  for (const char of `${kind}:${payload}`) {
    hash = Math.imul(hash ^ char.charCodeAt(0), 0x01000193);
  }
  return (hash >>> 0) % 2 ** bits;
}

const CHECK_BITS = { R: 12, C: 8 } as const;
type Kind = keyof typeof CHECK_BITS;

function encode(kind: Kind, payload: number): string {
  const bits = CHECK_BITS[kind];
  let value = mix(BigInt(payload) * BigInt(2 ** bits) + BigInt(checksum(kind, payload, bits)));
  let out = "";
  for (let i = 0; i < 8; i++) {
    out = ALPHABET[Number(value % BigInt(30))] + out;
    value /= BigInt(30);
  }
  return `${kind}-${out}`;
}

function decode(kind: Kind, id: string): number | null {
  const match = new RegExp(`^${kind}-([${ALPHABET}]{8})$`).exec(id.toUpperCase());
  if (!match) {
    return null;
  }
  let value = BigInt(0);
  for (const char of match[1]) {
    value = value * BigInt(30) + BigInt(ALPHABET.indexOf(char));
  }
  if (value > MASK) {
    return null;
  }
  const bits = CHECK_BITS[kind];
  const plain = unmix(value);
  const payload = Number(plain / BigInt(2 ** bits));
  return checksum(kind, payload, bits) === Number(plain % BigInt(2 ** bits)) ? payload : null;
}

/** What a report id holds. `mask` has one bit per issue type, in `ISSUES` order. */
type ReportKey = { district: number; day: number; mask: number; submitted: boolean };

const packReport = (key: ReportKey) => ((key.district * 2 ** 11 + key.day) * 2 ** 9 + key.mask) * 2 + (key.submitted ? 1 : 0);

function unpackReport(payload: number): ReportKey | null {
  const submitted = payload % 2 === 1;
  let rest = Math.floor(payload / 2);
  const mask = rest % 2 ** 9;
  rest = Math.floor(rest / 2 ** 9);
  const day = rest % 2 ** 11;
  const district = Math.floor(rest / 2 ** 11);
  const unknownBit = 1 << UNKNOWN;
  const valid =
    district < DISTRICTS.length && mask > 0 && mask < 2 ** ISSUES.length && (!(mask & unknownBit) || mask === unknownBit);
  return valid ? { district, day, mask, submitted } : null;
}

const reportId = (key: ReportKey) => encode("R", packReport(key));
const caseId = (key: ReportKey, issue: number) => encode("C", packReport(key) * 16 + issue);

function issuesOf(mask: number): number[] {
  return ISSUES.map((_, index) => index).filter((index) => mask & (1 << index));
}

// --- Building objects -------------------------------------------------------------------------

const CHANNEL: Record<AgencyKey, Record<DemoLocale, string>> = {
  district: { th: "Traffy Fondue (จำลอง ไม่ได้ส่งจริง)", en: "Traffy Fondue (simulated, not sent)" },
  mea: { th: "MEA Call Center 1130 (จำลอง ไม่ได้ส่งจริง)", en: "MEA Call Center 1130 (simulated, not sent)" },
  mwa: { th: "MWA Call Center 1125 (จำลอง ไม่ได้ส่งจริง)", en: "MWA Call Center 1125 (simulated, not sent)" },
};

function agencyFor(issue: Issue, district: DemoDistrict, locale: DemoLocale): Agency {
  return issue.agency === "district" ? district.office : AGENCIES[issue.agency][locale];
}

function reportCase(id: string, issueIndex: number, district: DemoDistrict, locale: DemoLocale): ReportCase {
  const issue = ISSUES[issueIndex];
  return {
    case_id: id,
    issue_type: issue.type,
    issue_label: issue.label[locale],
    agency: agencyFor(issue, district, locale),
    reason: issue.reason[locale],
    rule_verified: false,
    rule_source_url: null,
    is_default_route: issueIndex === UNKNOWN,
    note: issue.note?.[locale] ?? null,
    eta_days: issue.eta,
    eta_is_mock: true,
    channel: CHANNEL[issue.agency][locale],
  };
}

function buildReport(key: ReportKey, locale: DemoLocale): Report {
  const district = districtAt(key.district, locale);
  return {
    report_id: reportId(key),
    status: key.submitted ? "submitted" : "draft",
    district: { slug: district.slug, name: district.name },
    created_at: startOf(key.day),
    is_mock: true,
    cases: issuesOf(key.mask).map((issue) => reportCase(caseId(key, issue), issue, district, locale)),
  };
}

/** A draft from the user's text. The same text, district and day always give the same draft. */
export function draftDemoReport(input: { text: string; district: string; locale: DemoLocale; now?: number }): Report {
  const district = DISTRICT_INDEX.get(input.district);
  if (district === undefined) {
    throw new Error("unknown district");
  }
  const found = detectIssues(input.text).map((type) => ISSUE_BY_TYPE.get(type) ?? UNKNOWN);
  const issues = found.length > 0 ? found : [UNKNOWN];
  const mask = issues.reduce((bits, index) => bits | (1 << index), 0);
  const day = Math.min(Math.max(bangkokDay(input.now ?? Date.now()), 0), MAX_DAY);
  return buildReport({ district, day, mask, submitted: false }, input.locale);
}

// --- Sample reports ---------------------------------------------------------------------------

type SampleCase = {
  id: string;
  issue: string;
  /** Days relative to today; each step's agency follows the step. */
  steps: [CaseStep, number][];
  expected: number | null;
  plain?: Record<DemoLocale, string>;
};
type SampleReport = { id: string; district: string; created: number; cases: SampleCase[] };

// prettier-ignore
const SAMPLES: SampleReport[] = [
  {
    id: "R-BANGNA26", district: "bangna", created: -3,
    cases: [
      { id: "C-BANGNA2A", issue: "pole_leaning", steps: [["received", -3], ["forwarded", -2], ["in_progress", -1]], expected: 4 },
      {
        id: "C-BANGNA2B", issue: "sidewalk_damaged", steps: [["received", -3], ["needs_info", -1]], expected: 11,
        plain: {
          th: "สำนักงานเขตบางนาต้องการรูปถ่ายจุดที่ทางเท้าทรุดเพื่อดำเนินการต่อ นี่เป็นสถานะตัวอย่าง ในเดโมนี้ไม่มีช่องทางส่งรูปจริง",
          en: "Bang Na District Office needs a photo of the sunken footpath to continue. This is a sample status: in this demo there is nowhere to send it.",
        },
      },
    ],
  },
  {
    id: "R-JATJAK26", district: "chatuchak", created: -12,
    cases: [
      { id: "C-JATJAK2A", issue: "garbage", steps: [["received", -12], ["in_progress", -11], ["done", -10]], expected: -10 },
      { id: "C-JATJAK2B", issue: "drain_blocked", steps: [["received", -12], ["in_progress", -10]], expected: -9 },
    ],
  },
  {
    id: "R-BANGKP26", district: "bangkapi", created: -1,
    cases: [
      { id: "C-BANGKP2A", issue: "water_leak", steps: [["received", -1], ["forwarded", 0]], expected: 1 },
      { id: "C-BANGKP2B", issue: "streetlight_out", steps: [["received", 0]], expected: 4 },
    ],
  },
];

export const SAMPLE_CASE_IDS: readonly string[] = SAMPLES.flatMap((sample) => sample.cases.map((item) => item.id));

function sampleReport(sample: SampleReport, locale: DemoLocale, today: number): Report {
  const district = getDemoDistrict(sample.district, locale) as DemoDistrict;
  return {
    report_id: sample.id,
    status: "submitted",
    district: { slug: district.slug, name: district.name },
    created_at: startOf(today + sample.created),
    is_mock: true,
    cases: sample.cases.map((item) => reportCase(item.id, ISSUE_BY_TYPE.get(item.issue) ?? UNKNOWN, district, locale)),
  };
}

/** The fixed sample reports, dated relative to `now`, so each case is always at the same step. */
export function sampleReports(locale: DemoLocale, now = Date.now()): Report[] {
  const today = bangkokDay(now);
  return SAMPLES.map((sample) => sampleReport(sample, locale, today));
}

// --- Case status ------------------------------------------------------------------------------

const PLAIN: Record<CaseStep, Record<DemoLocale, (agency: string) => string>> = {
  received: {
    th: (agency) => `${agency}ได้รับเรื่องแล้ว (สถานะตัวอย่าง)`,
    en: (agency) => `${agency} has received this case (sample status).`,
  },
  forwarded: {
    th: (agency) => `สำนักงานเขตส่งต่อเรื่องให้${agency}แล้ว (สถานะตัวอย่าง)`,
    en: (agency) => `The district office has forwarded this case to the ${agency} (sample status).`,
  },
  in_progress: {
    th: (agency) => `${agency}กำลังดำเนินการ (สถานะตัวอย่าง)`,
    en: (agency) => `The ${agency} is working on it (sample status).`,
  },
  needs_info: {
    th: (agency) => `${agency}ต้องการข้อมูลเพิ่มเติม (สถานะตัวอย่าง)`,
    en: (agency) => `The ${agency} needs more information (sample status).`,
  },
  done: {
    th: (agency) => `${agency}ดำเนินการเสร็จแล้ว (สถานะตัวอย่าง)`,
    en: (agency) => `The ${agency} marked this case as done (sample status).`,
  },
};

function caseStatus(
  report: Report,
  item: ReportCase,
  district: DemoDistrict,
  steps: { step: CaseStep; day: number }[],
  expected: number | null,
  today: number,
  locale: DemoLocale,
  plain?: string,
): CaseStatus {
  const timeline = steps
    .filter((entry) => entry.day <= today)
    .map((entry) => ({
      step: entry.step,
      date: dateOf(entry.day),
      agency_id: entry.step === "received" ? district.office.id : item.agency.id,
    }));
  const status = timeline.at(-1)?.step ?? "received";
  return {
    case_id: item.case_id,
    report_id: report.report_id,
    issue_label: item.issue_label,
    status,
    is_overdue: status !== "done" && expected !== null && today > expected,
    agency: item.agency,
    district: report.district,
    expected_done: expected === null ? null : dateOf(expected),
    timeline,
    plain: plain ?? PLAIN[status][locale](item.agency.name),
    is_mock: true,
  };
}

function sampleCase(id: string, locale: DemoLocale, today: number): CaseStatus | null {
  for (const sample of SAMPLES) {
    const index = sample.cases.findIndex((item) => item.id === id);
    if (index >= 0) {
      const spec = sample.cases[index];
      const report = sampleReport(sample, locale, today);
      const district = getDemoDistrict(sample.district, locale) as DemoDistrict;
      return caseStatus(
        report,
        report.cases[index],
        district,
        spec.steps.map(([step, offset]) => ({ step, day: today + offset })),
        spec.expected === null ? null : today + spec.expected,
        today,
        locale,
        spec.plain?.[locale],
      );
    }
  }
  return null;
}

/** A report by id: a sample, or a draft or submitted report rebuilt from its id. Null when unknown. */
export function getDemoReport(id: string, locale: DemoLocale, now = Date.now()): Report | null {
  const today = bangkokDay(now);
  const sample = SAMPLES.find((item) => item.id === id.toUpperCase());
  if (sample) {
    return sampleReport(sample, locale, today);
  }
  const payload = decode("R", id);
  const key = payload === null ? null : unpackReport(payload);
  return key && key.day <= today ? buildReport(key, locale) : null;
}

/** A case by id. Only cases of a submitted report can be tracked; null otherwise. */
export function getDemoCase(id: string, locale: DemoLocale, now = Date.now()): CaseStatus | null {
  const today = bangkokDay(now);
  const upper = id.toUpperCase();
  if (SAMPLE_CASE_IDS.includes(upper)) {
    return sampleCase(upper, locale, today);
  }
  const payload = decode("C", id);
  if (payload === null) {
    return null;
  }
  const key = unpackReport(Math.floor(payload / 16));
  const issue = payload % 16;
  if (!key || !key.submitted || key.day > today || !(key.mask & (1 << issue))) {
    return null;
  }
  const report = buildReport(key, locale);
  const item = report.cases.find((entry) => entry.case_id === upper);
  if (!item) {
    return null;
  }
  const district = districtAt(key.district, locale);
  const spec = ISSUES[issue];
  const external = spec.agency !== "district";
  const all: { step: CaseStep; day: number }[] = [
    { step: "received", day: key.day },
    ...(external ? [{ step: "forwarded" as const, day: key.day + 1 }] : []),
    { step: "in_progress", day: key.day + (external ? 2 : 1) },
  ];
  const steps = all.filter((entry) => spec.eta === null || entry.day < key.day + spec.eta);
  if (spec.eta !== null) {
    steps.push({ step: "done", day: key.day + spec.eta });
  }
  return caseStatus(report, item, district, steps, spec.eta === null ? null : key.day + spec.eta, today, locale);
}

/** Every case of a submitted report, or null when the report is unknown or still a draft. */
export function getDemoReportCases(id: string, locale: DemoLocale, now = Date.now()): CaseStatus[] | null {
  const report = getDemoReport(id, locale, now);
  if (!report || report.status !== "submitted") {
    return null;
  }
  return report.cases.map((item) => getDemoCase(item.case_id, locale, now)).filter((item) => item !== null);
}

export type SubmitResult = { report: Report } | { error: "not_found" | "already_submitted" | "invalid_cases" };

/**
 * Simulated submission: nothing is sent anywhere. Returns the submitted report, with its own id, holding
 * only the kept cases (all when `caseIds` is omitted).
 */
export function submitDemoReport(
  id: string,
  caseIds: string[] | undefined,
  locale: DemoLocale,
  now = Date.now(),
): SubmitResult {
  const draft = getDemoReport(id, locale, now);
  if (!draft) {
    return { error: "not_found" };
  }
  if (draft.status === "submitted") {
    return { error: "already_submitted" };
  }
  const key = unpackReport(decode("R", id) as number) as ReportKey;
  const kept = caseIds?.map((caseIdValue) => caseIdValue.toUpperCase()) ?? draft.cases.map((item) => item.case_id);
  const issues = draft.cases.map((item, index) => ({ id: item.case_id, issue: issuesOf(key.mask)[index] }));
  if (kept.length === 0 || kept.some((value) => !issues.some((item) => item.id === value))) {
    return { error: "invalid_cases" };
  }
  const mask = issues.filter((item) => kept.includes(item.id)).reduce((bits, item) => bits | (1 << item.issue), 0);
  return { report: buildReport({ ...key, mask, submitted: true }, locale) };
}

/** The first report or case id in a message, upper-cased. */
export function findDemoId(text: string): { kind: "report" | "case"; id: string } | null {
  const match = /\b([RC])-([A-Z0-9]{8})\b/.exec(text.toUpperCase());
  if (!match) {
    return null;
  }
  return { kind: match[1] === "R" ? "report" : "case", id: `${match[1]}-${match[2]}` };
}
