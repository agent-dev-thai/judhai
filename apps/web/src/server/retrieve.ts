/**
 * Hybrid search over the index: vector similarity plus Thai keywords, fused by
 * reciprocal rank. See docs/spec/06-index-and-trust.md § Search.
 */
import type { SourceType } from "@/lib/chat-types";
import { findDistrictInText, isDemoDistrict } from "@/lib/demo-cases";
import { config } from "@/server/config";
import { query, vectorLiteral } from "@/server/db";
import type { IntentResult } from "@/server/intent";
import type { Llm } from "@/server/llm";
import { tokenize } from "@/server/thai";
import { timed, type Timings } from "@/server/timing";

const CANDIDATES = 30;
const MAX_PER_DOCUMENT = 2;
const MAX_SOURCES = 5;
const RRF_K = 60;
const HINT_BOOST = 1.25;

/**
 * How much a source's owner counts in ranking (decision 18). Thai government pages come first when they
 * are about as relevant; a clearly better match from another kind of source still wins.
 */
const SOURCE_WEIGHT: Record<SourceType, number> = { thai_gov: 1, thai_public: 0.95, foreign_gov: 0.85, private: 0.7 };

export function sourceWeight(type: string | null | undefined): number {
  return SOURCE_WEIGHT[type as SourceType] ?? SOURCE_WEIGHT.private;
}

/**
 * A foreign government's pages only matter for travel to that country. Its Thai name minus the office
 * ("สถานเอกอัครราชทูตออสเตรเลีย ณ กรุงเทพฯ" → "ออสเตรเลีย") is matched against the question, together with the
 * other names people use for that country. Without this, a Thai question about visiting the UK ranked Thai
 * pages about visas *to Thailand* first, because they share most of its words (2026-11-28). When a country
 * is named, its sites are also searched on their own, so their best passage is always a candidate.
 */
const FOREIGN_MATCH_BOOST = 3;
const FOREIGN_CANDIDATES = 6;
const OFFICE_WORDS = /^(รัฐบาล|สถานเอกอัครราชทูต|สถานกงสุลใหญ่|กระทรวงมหาดไทย|กระทรวงการต่างประเทศ|คณะกรรมาธิการ)/;
/** Other names for a country, keyed by the word in the source's Thai name. */
const COUNTRY_NAMES: Record<string, string[]> = {
  สหราชอาณาจักร: ["อังกฤษ", "ยูเค", "สกอตแลนด์", "uk", "united kingdom", "britain", "england"],
  // Schengen rules apply to every Schengen country, so naming any of them finds the EU's Schengen pages.
  ยุโรป: [
    "เชงเก้น", "เชงเกน", "schengen", "สหภาพยุโรป", "eu", "europe",
    "ฝรั่งเศส", "อิตาลี", "สเปน", "สวิตเซอร์แลนด์", "เนเธอร์แลนด์", "ฮอลแลนด์", "เบลเยียม", "ออสเตรีย", "สวีเดน",
    "นอร์เวย์", "เดนมาร์ก", "ฟินแลนด์", "โปรตุเกส", "กรีซ", "เช็ก", "ฮังการี", "โปแลนด์", "ไอซ์แลนด์",
    "ปารีส", "โรม", "มิลาน", "บาร์เซโลนา", "มาดริด", "อัมสเตอร์ดัม", "ซูริก", "เวียนนา",
  ],
  ฝรั่งเศส: ["ปารีส", "paris", "france", "french"],
  เยอรมนี: ["เยอรมัน", "germany"],
  ออสเตรเลีย: ["australia"],
};

function countryIn(nameTh: string | null): string {
  return (nameTh ?? "")
    .replace(/\(.*?\)/g, "")
    .replace(OFFICE_WORDS, "")
    .replace(/\s*ณ\s.*$/, "")
    .trim();
}

export function foreignCountryNamed(nameTh: string | null, question: string): boolean {
  const country = countryIn(nameTh);
  if (country.length < 4) {
    return false;
  }
  const asked = question.toLowerCase();
  if (asked.includes(country)) {
    return true;
  }
  const words = tokenize(question).map((word) => word.toLowerCase());
  // "เยอรมนี" in the question, "สหพันธ์สาธารณรัฐเยอรมนี" in the name.
  if (words.some((word) => word.length >= 4 && country.includes(word))) {
    return true;
  }
  return Object.entries(COUNTRY_NAMES).some(
    ([key, others]) =>
      country.includes(key) &&
      others.some((other) => (/^[a-z ]+$/.test(other) ? words.includes(other) || asked.includes(` ${other} `) : asked.includes(other))),
  );
}

export type Hit = {
  chunkId: number;
  documentId: number;
  text: string;
  headingPath: string | null;
  url: string;
  title: string | null;
  domain: string;
  district: string | null;
  scope: string;
  fetchedAt: Date;
  agencyId: string | null;
  tier: string;
  sourceType: SourceType;
  nameTh: string | null;
  nameEn: string | null;
  nameEnSource: string | null;
  similarity: number;
  score: number;
};

type Row = {
  id: string;
  document_id: string;
  text: string;
  heading_path: string | null;
  canonical_url: string;
  title: string | null;
  domain: string;
  district: string | null;
  scope: string;
  fetched_at: Date;
  agency_id: string | null;
  tier: string;
  source_type: string;
  name_th: string | null;
  name_en: string | null;
  name_en_source: string | null;
  similarity?: number;
};

// Only active documents on active domains are ever candidates, so a flagged domain cannot be cited.
const SELECT = `
  c.id, c.document_id, c.text, c.heading_path,
  d.canonical_url, d.title, d.domain, d.district, d.scope, d.fetched_at, d.agency_id,
  dm.tier, dm.source_type, dm.name_th, dm.name_en, dm.name_en_source
from chunks c
join documents d on d.id = c.document_id
join domains dm on dm.domain = d.domain
where d.status = 'active' and dm.status = 'active'`;

function toHit(row: Row): Hit {
  return {
    chunkId: Number(row.id),
    documentId: Number(row.document_id),
    text: row.text,
    headingPath: row.heading_path,
    url: row.canonical_url,
    title: row.title,
    domain: row.domain,
    district: row.district,
    scope: row.scope,
    fetchedAt: row.fetched_at,
    agencyId: row.agency_id,
    tier: row.tier,
    sourceType: (row.source_type ?? "thai_gov") as SourceType,
    nameTh: row.name_th,
    nameEn: row.name_en,
    nameEnSource: row.name_en_source,
    similarity: Number(row.similarity ?? 0),
    score: 0,
  };
}

/**
 * The district to favour, as the slug the index stores ("bangna"). The client may send one; otherwise it is
 * the district named in the message. The model reports that name as written ("บางนา", "Bang Na"), which never
 * equals a stored slug, so it is looked up in the district list.
 */
export function districtHint(
  district: string | undefined,
  intent: Pick<IntentResult, "district_mention" | "query_th">,
): string | null {
  if (district) {
    const sent = isDemoDistrict(district) ? district : findDistrictInText(district);
    if (sent) {
      return sent;
    }
  }
  return findDistrictInText(intent.district_mention ?? "") ?? findDistrictInText(intent.query_th);
}

/** At most MAX_SOURCES hits, or [] when nothing is similar enough. */
export async function retrieve(
  llm: Llm,
  intent: IntentResult,
  district: string | undefined,
  timings?: Timings,
): Promise<Hit[]> {
  const settings = config();
  const search = intent.query_th.trim();
  if (!search) {
    return [];
  }
  const tokens = tokenize(search)
    .map((token) => token.toLowerCase())
    .filter((token) => token.length > 1)
    .slice(0, 24);
  // The keyword search needs no vector, so it runs while the query is being embedded.
  const keywordRows =
    settings.hybridSearch && tokens.length
      ? timed(timings, "keyword_ms", () =>
          query<Row>(
            `select ${SELECT} and c.tsv @@ websearch_to_tsquery('simple', $1)
             order by ts_rank(c.tsv, websearch_to_tsquery('simple', $1)) desc limit $2`,
            [tokens.join(" or "), CANDIDATES],
          ),
        )
      : Promise.resolve(null);
  // Settled here so a failed embedding does not leave the keyword query's rejection unhandled.
  keywordRows.catch(() => {});
  const vector = vectorLiteral(await timed(timings, "embed_ms", () => llm.embed(search)));
  const hits = new Map<number, Hit>();
  const ranks = new Map<number, number>();

  const byVector = await timed(timings, "search_ms", () =>
    query<Row>(
      `select 1 - (c.embedding <=> $1::vector) as similarity, ${SELECT}
       order by c.embedding <=> $1::vector limit $2`,
      [vector, CANDIDATES],
    ),
  );
  byVector.forEach((row, rank) => {
    const hit = toHit(row);
    hits.set(hit.chunkId, hit);
    ranks.set(hit.chunkId, 1 / (RRF_K + rank + 1));
  });

  // A named foreign country: search its sites on their own too, so their best passage is a candidate.
  const foreign = await query<{ domain: string; name_th: string | null }>(
    `select domain, name_th from domains where status = 'active' and source_type = 'foreign_gov'`,
  ).catch(() => []);
  const named = foreign.filter((row) => foreignCountryNamed(row.name_th, search)).map((row) => row.domain);
  if (named.length) {
    const byCountry = await query<Row>(
      `select 1 - (c.embedding <=> $1::vector) as similarity, ${SELECT} and d.domain = any($3)
       order by c.embedding <=> $1::vector limit $2`,
      [vector, FOREIGN_CANDIDATES, named],
    );
    byCountry.forEach((row, rank) => {
      const hit = toHit(row);
      if (!hits.has(hit.chunkId)) {
        hits.set(hit.chunkId, hit);
      }
      ranks.set(hit.chunkId, (ranks.get(hit.chunkId) ?? 0) + 1 / (RRF_K + rank + 1));
    });
  }

  const byKeyword = await keywordRows;
  if (byKeyword) {
    byKeyword.forEach((row, rank) => {
      const hit = toHit(row);
      if (!hits.has(hit.chunkId)) {
        hits.set(hit.chunkId, hit);
      }
      ranks.set(hit.chunkId, (ranks.get(hit.chunkId) ?? 0) + 1 / (RRF_K + rank + 1));
    });
  }

  // The threshold is on similarity, not the fused rank score: rank scores are not comparable between queries.
  const best = Math.max(0, ...[...hits.values()].map((hit) => hit.similarity));
  if (!hits.size || best < settings.similarityThreshold) {
    return [];
  }

  const wantDistrict = districtHint(district, intent);
  for (const hit of hits.values()) {
    let boost = 1;
    // Hints boost, never filter, so a wrong hint cannot hide the right page.
    if (wantDistrict && hit.district === wantDistrict) {
      boost *= HINT_BOOST;
    }
    if (intent.scope_hint && hit.scope === intent.scope_hint) {
      boost *= HINT_BOOST;
    }
    if (intent.agency_hint && [hit.agencyId, hit.nameTh, hit.nameEn].includes(intent.agency_hint)) {
      boost *= HINT_BOOST;
    }
    if (hit.sourceType === "foreign_gov" && foreignCountryNamed(hit.nameTh, search)) {
      boost *= FOREIGN_MATCH_BOOST;
    }
    hit.score = (ranks.get(hit.chunkId) ?? 0) * boost * sourceWeight(hit.sourceType);
  }

  const chosen: Hit[] = [];
  const perDocument = new Map<number, number>();
  const seenText = new Set<string>();
  for (const hit of [...hits.values()].sort((a, b) => b.score - a.score)) {
    if ((perDocument.get(hit.documentId) ?? 0) >= MAX_PER_DOCUMENT) {
      continue;
    }
    if (seenText.has(hit.text)) {
      continue; // the same passage served at two URLs (for example ?lang= variants)
    }
    seenText.add(hit.text);
    perDocument.set(hit.documentId, (perDocument.get(hit.documentId) ?? 0) + 1);
    chosen.push(hit);
    if (chosen.length === MAX_SOURCES) {
      break;
    }
  }
  return chosen;
}

/**
 * The passage of one page that contains the most of `terms` (the page's first passage when none do), or
 * null when the page is not an active part of the index. Used for a playbook's pinned pages. Terms are
 * matched as plain text: the keyword index splits Thai differently ("การลดหย่อน" is one token there).
 */
export async function bestPassage(url: string, terms: string[]): Promise<Hit | null> {
  const rows = await query<Row>(
    `select ${SELECT} and d.canonical_url = $1
     order by (select count(*) from unnest($2::text[]) as term where strpos(c.text, term) > 0) desc, c.id limit 1`,
    [url, terms],
  );
  return rows[0] ? toHit(rows[0]) : null;
}
