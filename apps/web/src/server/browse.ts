/**
 * Live lookup when the index has nothing (decision 20): search the web limited to official domains,
 * fetch the pages ourselves, and hand their text to the answer as ordinary numbered sources. The model
 * never answers from search snippets: every cited fact comes from a page this server read just now.
 * A page is used only if its host passes the same trust rules as the index (decision 4) and its
 * robots.txt lets us read it and does not say `Content-Signal: ai-input=no`. As in the crawler, a site
 * with an expired or self-signed certificate is not read.
 */
import type { SourceType } from "@/lib/chat-types";
import { query } from "@/server/db";
import type { Llm } from "@/server/llm";
import type { Hit } from "@/server/retrieve";
import { tokenize } from "@/server/thai";

const MAX_PAGES = 3;
const FETCH_TRIES = 6;
/** Files the crawler reads, not this lookup: PDFs and office documents, and download endpoints. */
const FILE_URL = /\.(pdf|docx?|xlsx?|pptx?|zip|rar|jpe?g|png)(\?|#|$)|download|\/file\/get\//i;
const PAGE_TIMEOUT_MS = 7000;
const ROBOTS_TIMEOUT_MS = 3000;
const MAX_BYTES = 3_000_000;
const PASSAGE_CHARS = 1400;
const PASSAGES_PER_PAGE = 2;
const MIN_PAGE_CHARS = 200;
const USER_AGENT_TOKEN = "bkk-all-in-one-crawler";
const DOMAINS_TTL_MS = 10 * 60 * 1000;
/** The search alone usually takes 5 s; past this the reader has waited long enough. */
const SEARCH_TIMEOUT_MS = 15_000;

type DomainRow = {
  domain: string;
  status: string;
  tier: string;
  source_type: string | null;
  agency_id: string | null;
  name_th: string | null;
  name_en: string | null;
  name_en_source: string | null;
};

type Registry = { rows: DomainRow[]; at: number };
let registry: Registry | null = null;

async function domains(): Promise<DomainRow[]> {
  if (registry && Date.now() - registry.at < DOMAINS_TTL_MS) {
    return registry.rows;
  }
  const rows = await query<DomainRow>(
    `select domain, status, tier, source_type, agency_id, name_th, name_en, name_en_source from domains`,
  ).catch(() => [] as DomainRow[]);
  registry = { rows, at: Date.now() };
  return rows;
}

/** The registry row for `host`: the host itself or its closest parent domain. */
export function domainFor(host: string, rows: DomainRow[]): DomainRow | null {
  let best: DomainRow | null = null;
  for (const row of rows) {
    if ((host === row.domain || host.endsWith(`.${row.domain}`)) && (!best || row.domain.length > best.domain.length)) {
      best = row;
    }
  }
  return best;
}

/**
 * Whether a page on `host` may be cited: a `.go.th` host nobody flagged or rejected, or a Thai public body
 * whose domain is active in the registry. Foreign governments are read only inside their visa pages in the
 * index, so they are never looked up live.
 */
export function officialHost(host: string, row: DomainRow | null): boolean {
  if (row && (row.status === "flagged" || row.status === "rejected")) {
    return false;
  }
  if (host.endsWith(".go.th")) {
    return true;
  }
  return row?.status === "active" && row.source_type === "thai_public";
}

/** Where the search may look, and where not. The search API takes at most 100 of each. */
export function searchScope(rows: DomainRow[]): { allowed: string[]; blocked: string[] } {
  const publicBodies = rows.filter((row) => row.status === "active" && row.source_type === "thai_public").map((row) => row.domain);
  const blocked = rows
    .filter((row) => (row.status === "flagged" || row.status === "rejected") && row.domain.endsWith(".go.th"))
    .map((row) => row.domain);
  return { allowed: ["go.th", ...publicBodies].slice(0, 100), blocked: blocked.slice(0, 100) };
}

/**
 * robots.txt rules for our user-agent token (else the `*` group): may `path` be read, and does a
 * Content-Signal say the text must not reach a model? Allow/Disallow use the longest matching rule, with
 * `*` and `$` as in RFC 9309.
 */
export function robotsAllows(robotsTxt: string, path: string): boolean {
  type Group = { agents: string[]; rules: { allow: boolean; pattern: string }[]; signals: Record<string, string> };
  const groups: Group[] = [];
  let current: Group | null = null;
  let inAgents = false;
  for (const raw of robotsTxt.split(/\r?\n/)) {
    const line = raw.split("#", 1)[0].trim();
    const colon = line.indexOf(":");
    if (colon < 0) {
      continue;
    }
    const key = line.slice(0, colon).trim().toLowerCase();
    const value = line.slice(colon + 1).trim();
    if (key === "user-agent") {
      if (!inAgents || !current) {
        current = { agents: [], rules: [], signals: {} };
        groups.push(current);
      }
      current.agents.push(value.toLowerCase());
      inAgents = true;
      continue;
    }
    inAgents = false;
    if (!current) {
      continue;
    }
    if (key === "allow" || key === "disallow") {
      if (value) {
        current.rules.push({ allow: key === "allow", pattern: value });
      }
    } else if (key === "content-signal") {
      for (const pair of value.split(",")) {
        const [name, setting] = pair.split("=").map((part) => part?.trim().toLowerCase());
        if (name && setting) {
          current.signals[name] = setting;
        }
      }
    }
  }
  const mine = groups.filter((group) => group.agents.includes(USER_AGENT_TOKEN));
  const chosen = mine.length ? mine : groups.filter((group) => group.agents.includes("*"));
  if (chosen.some((group) => group.signals["ai-input"] === "no")) {
    return false;
  }
  let verdict = { allow: true, length: -1 };
  for (const rule of chosen.flatMap((group) => group.rules)) {
    const regex = new RegExp(
      `^${rule.pattern
        .split("*")
        .map((part) => part.replace(/[.+?^${}()|[\]\\]/g, "\\$&"))
        .join(".*")
        .replace(/\\\$$/, "$")}`,
    );
    if (regex.test(path) && (rule.pattern.length > verdict.length || (rule.pattern.length === verdict.length && rule.allow))) {
      verdict = { allow: rule.allow, length: rule.pattern.length };
    }
  }
  return verdict.allow;
}

const ENTITIES: Record<string, string> = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'", nbsp: " " };

function decodeEntities(text: string): string {
  return text.replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (whole, name: string) => {
    if (name[0] === "#") {
      const code = name[1] === "x" || name[1] === "X" ? parseInt(name.slice(2), 16) : parseInt(name.slice(1), 10);
      return Number.isFinite(code) && code > 0 && code < 0x110000 ? String.fromCodePoint(code) : whole;
    }
    return ENTITIES[name.toLowerCase()] ?? whole;
  });
}

/** The readable text and title of an HTML page: no scripts, menus, headers or footers. */
export function htmlToText(html: string): { title: string | null; text: string } {
  const title = html.match(/<title[^>]*>([\s\S]*?)<\/title>/i)?.[1];
  const main = html.match(/<main[\s>][\s\S]*?<\/main>/i)?.[0] ?? html.match(/<body[\s>][\s\S]*<\/body>/i)?.[0] ?? html;
  const text = main
    .replace(/<!--[\s\S]*?-->/g, " ")
    .replace(/<(script|style|noscript|svg|nav|header|footer|form|iframe|template)[\s>][\s\S]*?<\/\1>/gi, " ")
    .replace(/<br\s*\/?>/gi, "\n")
    .replace(/<\/(p|div|li|tr|h[1-6]|section|article|table|ul|ol|dd|dt)>/gi, "\n")
    .replace(/<li\b/gi, "\n- <li")
    .replace(/<[^>]+>/g, " ");
  const lines = decodeEntities(text)
    .split("\n")
    .map((line) => line.replace(/[ \t\f\v ​]+/g, " ").trim())
    .filter((line) => line && line !== "-");
  return { title: title ? decodeEntities(title).replace(/\s+/g, " ").trim() || null : null, text: lines.join("\n") };
}

/**
 * The passages of `text` that best match the question, in page order. A longer shared word counts for more
 * than a short one, and a block of short lines (a menu, a cookie notice) counts for less than prose.
 */
export function bestPassages(text: string, question: string, count = PASSAGES_PER_PAGE): string[] {
  const words = new Set(tokenize(question.toLowerCase()).filter((word) => word.trim().length > 2));
  const passages: string[] = [];
  let current = "";
  for (const line of text.split("\n")) {
    if (current && current.length + line.length > PASSAGE_CHARS) {
      passages.push(current);
      current = "";
    }
    current = current ? `${current}\n${line.slice(0, PASSAGE_CHARS)}` : line.slice(0, PASSAGE_CHARS);
  }
  if (current) {
    passages.push(current);
  }
  const scored = passages.map((passage, index) => {
    const lower = passage.toLowerCase();
    let score = 0;
    for (const word of words) {
      if (lower.includes(word)) {
        score += word.length;
      }
    }
    const lines = passage.split("\n");
    const averageLine = passage.length / lines.length;
    return { passage, index, score: averageLine < 25 ? score * 0.3 : score };
  });
  return scored
    .sort((a, b) => b.score - a.score || a.index - b.index)
    .slice(0, count)
    .sort((a, b) => a.index - b.index)
    .map((entry) => entry.passage);
}

function userAgent(): string {
  const contact = (process.env.CRAWLER_CONTACT ?? "").trim();
  return `${USER_AGENT_TOKEN}/0.1 (live lookup for one user question${contact ? `; contact: ${contact}` : ""})`;
}

function charsetOf(contentType: string, head: string): string {
  const fromHeader = contentType.match(/charset=["']?([\w-]+)/i)?.[1];
  const fromMeta = head.match(/<meta[^>]+charset=["']?([\w-]+)/i)?.[1];
  const label = (fromHeader ?? fromMeta ?? "utf-8").toLowerCase();
  return label === "tis-620" || label === "iso-8859-11" ? "windows-874" : label;
}

async function fetchWithin(url: string, ms: number, signal?: AbortSignal): Promise<Response> {
  const timeout = AbortSignal.timeout(ms);
  return fetch(url, {
    headers: { "User-Agent": userAgent(), Accept: "text/html,application/xhtml+xml;q=0.9,*/*;q=0.5", "Accept-Language": "th,en;q=0.8" },
    redirect: "follow",
    signal: signal ? AbortSignal.any([signal, timeout]) : timeout,
  });
}

async function robotsOk(url: URL, signal?: AbortSignal): Promise<boolean> {
  try {
    const response = await fetchWithin(`${url.origin}/robots.txt`, ROBOTS_TIMEOUT_MS, signal);
    if (!response.ok) {
      return true; // no robots.txt: nothing is disallowed (RFC 9309)
    }
    return robotsAllows(await response.text(), url.pathname + url.search);
  } catch {
    return true; // unreachable robots.txt: the page fetch decides
  }
}

type Page = { url: string; title: string | null; text: string; row: DomainRow | null; host: string };

async function readPage(url: URL, fallbackTitle: string | null, rows: DomainRow[], signal?: AbortSignal): Promise<Page | null> {
  const [allowed, response] = await Promise.all([
    robotsOk(url, signal),
    fetchWithin(url.href, PAGE_TIMEOUT_MS, signal).catch(() => null),
  ]);
  if (!allowed || !response?.ok) {
    return null;
  }
  // A redirect may leave the official domain: check where we ended up, not where we started.
  const final = new URL(response.url || url.href);
  const row = domainFor(final.hostname, rows);
  if (!officialHost(final.hostname, row)) {
    return null;
  }
  const contentType = response.headers.get("content-type") ?? "";
  if (!/html|xml/i.test(contentType)) {
    return null; // PDFs and other files are left to the crawler
  }
  const bytes = new Uint8Array(await response.arrayBuffer()).slice(0, MAX_BYTES);
  const head = new TextDecoder("latin1").decode(bytes.slice(0, 4096));
  let html: string;
  try {
    html = new TextDecoder(charsetOf(contentType, head)).decode(bytes);
  } catch {
    html = new TextDecoder("utf-8").decode(bytes);
  }
  const { title, text } = htmlToText(html);
  if (text.length < MIN_PAGE_CHARS) {
    return null; // an app shell or a login page
  }
  return { url: final.href, title: title ?? fallbackTitle, text, row, host: final.hostname };
}

/** Official pages found and read live for `question`, as hits for the answer prompt; [] when none. */
export async function browse(input: {
  llm: Llm;
  question: string;
  queryTh: string;
  abortSignal?: AbortSignal;
}): Promise<Hit[]> {
  const { llm, question, queryTh, abortSignal } = input;
  if (!llm.searchWeb) {
    return [];
  }
  const rows = await domains();
  const scope = searchScope(rows);
  const search = queryTh && queryTh !== question ? `${question}\n(${queryTh})` : question;
  const timeout = AbortSignal.timeout(SEARCH_TIMEOUT_MS);
  const results = await llm.searchWeb({
    query: search,
    allowedDomains: scope.allowed,
    blockedDomains: scope.blocked,
    abortSignal: abortSignal ? AbortSignal.any([abortSignal, timeout]) : timeout,
  });

  const candidates: { url: URL; title: string | null }[] = [];
  const seen = new Set<string>();
  for (const result of results) {
    let url: URL;
    try {
      url = new URL(result.url);
    } catch {
      continue;
    }
    // The search adds tracking parameters; the page is the same without them.
    for (const key of [...url.searchParams.keys()]) {
      if (key.startsWith("utm_")) {
        url.searchParams.delete(key);
      }
    }
    const key = `${url.hostname.replace(/^www\./, "")}${url.pathname}${url.search}`;
    if (
      (url.protocol === "https:" || url.protocol === "http:") &&
      !FILE_URL.test(url.pathname + url.search) &&
      !seen.has(key) &&
      officialHost(url.hostname, domainFor(url.hostname, rows))
    ) {
      seen.add(key);
      candidates.push({ url, title: result.title });
    }
    if (candidates.length === FETCH_TRIES) {
      break;
    }
  }
  const pages = (await Promise.all(candidates.map((candidate) => readPage(candidate.url, candidate.title, rows, abortSignal).catch(() => null))))
    .filter((page): page is Page => page !== null)
    .slice(0, MAX_PAGES);

  const now = new Date();
  const hits: Hit[] = [];
  pages.forEach((page, pageIndex) => {
    for (const passage of bestPassages(page.text, `${question} ${queryTh}`)) {
      hits.push({
        // Negative ids: never confused with indexed chunks.
        chunkId: -(hits.length + 1),
        documentId: -(pageIndex + 1),
        text: passage,
        headingPath: null,
        url: page.url,
        title: page.title,
        domain: page.host,
        district: null,
        scope: "national",
        fetchedAt: now,
        agencyId: page.row?.agency_id ?? null,
        tier: page.row?.tier ?? "T1",
        sourceType: (page.row?.source_type ?? "thai_gov") as SourceType,
        nameTh: page.row?.name_th ?? null,
        nameEn: page.row?.name_en ?? null,
        nameEnSource: page.row?.name_en_source ?? null,
        similarity: 0,
        score: 0,
      });
    }
  });
  return hits;
}
