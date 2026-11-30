/** Typed calls to this app's own route handlers under /api (docs/spec/03-api-data.md). */
import type { Report } from "@/lib/chat-types";

/** Same origin: the route handlers live in this Next.js app. */
export const API_URL = "/api";

export type Health = {
  status: string;
  provider: string;
  last_crawl_at: string | null;
};

export type Coverage = {
  /** Sites verified as official and allowed in the index. */
  domains: number;
  /** Of those, sites that already have content indexed. */
  domains_with_pages: number;
  pages: number;
  chunks: number;
  by_level: Record<string, number>;
  by_tier: Record<string, number>;
  last_crawl_at: string | null;
};

export type District = { slug: string; name: string };

export type DomainRow = {
  domain: string;
  name: string | null;
  scope: "bangkok" | "national";
  status: "active" | "flagged";
  pages_indexed: number;
  /** Where to open the site: the address the crawler reached (some sites answer only on www.). */
  home_url?: string;
  last_crawled_at: string | null;
  trust: {
    kind: "gov_suffix" | "evidence";
    evidence: { url: string; quote: string }[];
  };
};

export type DomainPage = { total: number; offset: number; items: DomainRow[] };

export class ApiError extends Error {
  constructor(readonly status: number) {
    // The server's message is never shown to the user, so it is not kept.
    super(`API request failed with status ${status}`);
    this.name = "ApiError";
  }
}

async function request<T>(path: string, init?: RequestInit): Promise<T> {
  const response = await fetch(`${API_URL}${path}`, {
    ...init,
    headers: { accept: "application/json", ...init?.headers },
  });
  if (!response.ok) {
    throw new ApiError(response.status);
  }
  return (await response.json()) as T;
}

let health: Promise<Health> | undefined;

/** One request per page load, shared by the header and the footer. */
export function getHealth(): Promise<Health> {
  health ??= request<Health>("/health").catch((error: unknown) => {
    health = undefined;
    throw error;
  });
  return health;
}

export function getCoverage(): Promise<Coverage> {
  return request<Coverage>("/coverage");
}

export function getDomains(options: {
  q: string;
  offset: number;
  limit: number;
  locale: string;
}): Promise<DomainPage> {
  const query = new URLSearchParams({
    q: options.q,
    offset: String(options.offset),
    limit: String(options.limit),
    locale: options.locale,
  });
  return request<DomainPage>(`/domains?${query}`);
}

export function getDistricts(locale: string): Promise<District[]> {
  return request<District[]>(`/districts?locale=${encodeURIComponent(locale)}`);
}

/**
 * Simulated submission: nothing reaches an agency. Omitting `caseIds` keeps every case. The returned
 * report has its own id and is written in `locale`.
 */
export function submitReport(
  reportId: string,
  caseIds: string[] | undefined,
  locale: string,
): Promise<Report> {
  return request<Report>(`/reports/${encodeURIComponent(reportId)}/submit`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ ...(caseIds ? { case_ids: caseIds } : {}), locale }),
  });
}
