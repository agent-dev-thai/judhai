/** Counts and the domain registry, straight from the database. No rounding, no projections. */
import { query } from "@/server/db";

export type CoverageData = {
  domains: number;
  domains_with_pages: number;
  pages: number;
  chunks: number;
  by_level: Record<string, number>;
  by_tier: Record<string, number>;
  last_crawl_at: string | null;
};

export async function coverage(): Promise<CoverageData> {
  const [totals] = await query<{ domains: number; domains_with_pages: number; pages: number; chunks: number; last_crawl_at: Date | null }>(`
    select (select count(*)::int from domains where status = 'active') as domains,
           (select count(distinct domain)::int from documents where status = 'active') as domains_with_pages,
           (select count(*)::int from documents where status = 'active') as pages,
           (select count(*)::int from chunks) as chunks,
           (select max(fetched_at) from documents) as last_crawl_at`);
  const byLevel = await query<{ k: string; n: number }>(
    "select coalesce(level, 'unknown') as k, count(*)::int as n from domains where status = 'active' group by 1 order by 2 desc",
  );
  const byTier = await query<{ k: string; n: number }>(
    "select crawl_tier as k, count(*)::int as n from domains where status = 'active' group by 1 order by 1",
  );
  return {
    domains: totals.domains, // verified as official and allowed in the index
    domains_with_pages: totals.domains_with_pages, // of those, how many have content indexed so far
    pages: totals.pages,
    chunks: totals.chunks,
    by_level: Object.fromEntries(byLevel.map((row) => [row.k, row.n])),
    by_tier: Object.fromEntries(byTier.map((row) => [row.k, row.n])),
    last_crawl_at: totals.last_crawl_at ? totals.last_crawl_at.toISOString() : null,
  };
}

type DomainDbRow = {
  domain: string;
  tier: string;
  status: "active" | "flagged";
  scope: "bangkok" | "national";
  name_th: string | null;
  name_en: string | null;
  name_en_source: string | null;
  evidence: { url?: string; quote?: string; check?: string }[] | null;
  last_crawled_at: Date | null;
  pages_indexed: number;
  reached_url: string | null;
};

/** The registry for the sources page: every domain in use or excluded, and why it is trusted. */
export function homeUrl(domain: string, reachedUrl: string | null): string {
  if (reachedUrl) {
    try {
      return `${new URL(reachedUrl).origin}/`;
    } catch {
      // fall through
    }
  }
  return `https://${domain}/`;
}

export async function listDomains(input: { q: string; offset: number; limit: number; locale: "th" | "en" }) {
  const pattern = `%${input.q.trim().toLowerCase()}%`;
  const where = `dm.status in ('active', 'flagged')
    and (lower(dm.domain) like $1 or lower(coalesce(dm.name_th, '')) like $1 or lower(coalesce(dm.name_en, '')) like $1)`;
  const [{ n: total }] = await query<{ n: number }>(`select count(*)::int as n from domains dm where ${where}`, [pattern]);
  const rows = await query<DomainDbRow>(
    `select dm.domain, dm.tier, dm.status, dm.scope, dm.name_th, dm.name_en, dm.name_en_source,
            dm.evidence, dm.last_crawled_at, coalesce(x.n, 0)::int as pages_indexed,
            (select p.url from pages p
              where p.domain = dm.domain and p.status in ('indexed', 'skipped')
              order by p.depth, length(p.url) limit 1) as reached_url
     from domains dm
     left join (select domain, count(*) as n from documents where status = 'active' group by 1) x on x.domain = dm.domain
     where ${where}
     order by (dm.status = 'active') desc, pages_indexed desc, dm.domain
     limit $2 offset $3`,
    [pattern, input.limit, input.offset],
  );
  const items = rows.map((row) => {
    let name = row.name_th;
    if (input.locale === "en" && row.name_en) {
      // A generated English name is never shown without the Thai name beside it.
      name = row.name_en_source === "generated" && row.name_th ? `${row.name_en} (${row.name_th})` : row.name_en;
    }
    return {
      domain: row.domain,
      name,
      scope: row.scope,
      status: row.status,
      pages_indexed: row.pages_indexed,
      // The address the crawler actually reached. The registry key drops "www.", and some sites only
      // answer on www (customs.go.th, dlt.go.th, ...), so a link built from the key is dead.
      home_url: homeUrl(row.domain, row.reached_url),
      last_crawled_at: row.last_crawled_at ? row.last_crawled_at.toISOString() : null,
      trust: {
        kind: row.tier === "T1" ? ("gov_suffix" as const) : ("evidence" as const),
        // Only evidence that code re-checked is shown.
        evidence: (row.evidence ?? [])
          .filter((item) => item.check === "passed" && item.url)
          .map((item) => ({ url: item.url as string, quote: (item.quote ?? "").slice(0, 300) })),
      },
    };
  });
  return { total, offset: input.offset, items };
}

/** Agencies with the most searchable pages, for the "what can you answer" reply. */
export async function topAgencies(limit = 6): Promise<string[]> {
  const rows = await query<{ name: string }>(
    `select coalesce(dm.name_th, d.domain) as name
     from documents d join domains dm on dm.domain = d.domain
     where d.status = 'active' and dm.status = 'active'
     group by 1 order by count(*) desc, 1 limit $1`,
    [limit],
  );
  return rows.map((row) => row.name);
}
