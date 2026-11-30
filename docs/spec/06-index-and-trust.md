# 06 — Index and trust

How we decide a site is official, how AI proves it, and how pages get from the web into search. This replaces the hand-picked allowlist in build prompt v2 §8. The v2 crawl-politeness rules, text extraction, normalisation and Thai chunking still apply.

## Trust policy

A page can be indexed and cited only if its domain is `active` in the domain registry. There are two ways in.

| Tier | Rule | Who decides | Examples |
| --- | --- | --- | --- |
| T1 `gov-suffix` | Host ends in `.go.th` (or `.รัฐบาล.ไทย`) | Code, by suffix. No model call | `bangkok.go.th`, `doh.go.th` |
| T2 `evidenced` | Any other domain, when a T1 page states or links to it as an agency's own site | AI finds the evidence; code re-checks it | State enterprises often sit outside `.go.th`; the Metropolitan Waterworks Authority publishes its site as `mwa.co.th` |
| Rejected | Everything else | Default | News sites, private companies, `.or.th` or `.co.th` with no evidence |

Why `.go.th` is trusted by suffix: THNIC's `.th` registration policy limits it to government agencies and their sub-units and projects, and the registry examines each request. The same policy puts public organisations, independent agencies and judicial agencies under `.or.th`, and state enterprises under `.co.th`, alongside non-government holders. So those two suffixes are never trusted by rule, and tier T2 is how such agencies get in. The quoted clauses are in [`../TRUST_POLICY.md`](../TRUST_POLICY.md).

Two limits on that trust:

- **Domain trust is not page trust.** Government sites get compromised and can carry injected spam pages. The page classifier (below) drops them and flags the domain.
- **`.gov` is the U.S. suffix.** It plays no part here. Thai agencies use `.go.th`.

## Source types

Tier says how a domain was trusted. Source type says who runs it, and every citation carries it (decision 18).

| Source type | What it is | How it gets in | Examples |
| --- | --- | --- | --- |
| `thai_gov` | A Thai government agency | Tier T1: the `.go.th` suffix | `bangkok.go.th`, `consular.mfa.go.th`, `dlt.go.th` |
| `thai_public` | A Thai state enterprise, public organisation, independent agency or Thai embassy outside `.go.th` | Tier T2: a `.go.th` page links to it; code re-checks the link | `mea.or.th`, `mwa.co.th`, `thaiembassy.org` |
| `foreign_gov` | A foreign government, its embassy in Thailand, or an international public body | Tier T2: evidence on a `.go.th` page, or a reviewed list in `data/seeds.yaml` where each entry states why the host belongs to that government (`listed_because`) and limits the crawl to its visa pages (`allow_paths`); `bkk-ingest register-foreign` | `gov.uk` (UK visitor visa), `home-affairs.ec.europa.eu` (Schengen), `bangkok.diplo.de` |
| `private` | A company providing a service for a government, such as a visa application centre | Never by the model alone: it waits as `needs_review` for a person | VFS Global, TLScontact |

- A `.go.th` host is always `thai_gov`; a T2 domain can never be `thai_gov`. The database enforces both.
- During verification the model proposes the type; it only counts with evidence that passed the code check.
- The foreign list exists because the Department of Protocol's diplomatic list is a PDF the evidence check cannot read. It is short and reviewed by a person; a site whose robots.txt blocks us (the US and Japanese embassies answer 403) is not listed.
- Search multiplies each result by a weight for its type (1, 0.95, 0.85, 0.7), so a Thai government page wins over an equally relevant page from elsewhere, and a clearly better page from elsewhere still wins.
- The answer prompt tells the model each source's type and to say whose information a non-Thai-government fact is ("according to the Embassy of France").
- A foreign government's pages count only for travel to its country. When the question names that country (its Thai name in the registry, or a common other name such as อังกฤษ for the UK or เชงเก้น for the EU), its sites are searched on their own as an extra candidate list and their results are boosted. Without this, Thai pages about visas *to* Thailand outranked the UK's own visitor-visa page for a question about visiting the UK.

## Domain registry

`data/domains.yaml` is the single list of trusted and rejected domains. It is written by the verification command, not by hand.

```yaml
- domain: example.go.th
  tier: T1                      # T1 | T2
  status: active                # active | rejected | needs_review | flagged
  agency_id: example-dept
  name_th: TODO
  name_en: TODO
  name_en_source: official      # official (found on the agency's site) | generated
  level: department             # bma | bma_district | bma_department | state_enterprise |
                                # ministry | department | province | local | independent
  scope: national               # bangkok | national
  crawl_tier: B                 # A | B | C
  evidence: []                  # required for T2; optional for T1
  verified_by: rule:gov-suffix  # or ai:<model id>
  verified_at: 2026-11-24
```

Evidence entries:

```yaml
evidence:
  - url: https://some-agency.go.th/contact      # must itself be on a T1 domain
    quote: "the exact text or link target found on that page"
    fetched_at: 2026-11-24T03:00:00Z
    check: passed                                # set by code, not by the model
```

## AI verification

The same pattern is used for domains, routing rules, district data and English names: **the model proposes, code checks the proof.**

1. The model is given a claim to research (for example, "what is the official website of the Metropolitan Electricity Authority?") and may search and read only T1 pages.
2. It returns the answer plus an evidence URL and a verbatim quote or link target from that page.
3. Code fetches the evidence URL itself and confirms the quote or link is present, and that the URL is on a T1 domain.
4. Pass → the value is stored as verified with its evidence. Fail → `needs_review`, and the UI shows the "unverified" tag wherever the value appears.

The model never marks its own work as checked. A claim with no machine-checked evidence is not verified, however confident the model is.

| Command | Verifies | Output |
| --- | --- | --- |
| `make verify-domains` | Candidate domains | `data/domains.yaml` |
| `make research-rules` | Which agency handles each issue type, and under what conditions | `data/jurisdiction.yaml`, `data/road_owners.yaml` |
| `make research-districts` | Address, hours, phone and map link for 50 district offices | `data/districts.json` |
| `make review-copy` | Thai and English message files: missing keys (by code), tone, mistranslation | A report; fixes are applied after review |

Each command prints counts of passed, failed and needs-review, and is safe to re-run.

### Where candidates come from

1. A short seed file, `data/seeds.yaml`: the BMA site, and the official agency directories (the central citizen-manual portal `info.go.th`, run by DGA and OPDC, lists manuals by ministry and department; [DGA description](https://www.dga.or.th/en/?p=121601)).
2. Links found while crawling. A new `.go.th` host is added as T1. A new non-`.go.th` host linked from a T1 page goes into the candidate queue for T2 verification.
3. Agencies named in routing rules that have no domain yet.

### English names

Prefer the English name the agency uses on its own site, stored with evidence (`name_en_source: official`). If none is found, generate a transliteration, mark it `generated`, and never show it without the Thai name beside it.

## Crawl tiers

| Tier | Domains | Max pages per domain | Max depth | Order |
| --- | --- | --- | --- | --- |
| A. Bangkok | BMA main site, BMA departments, 50 district offices, agencies in routing rules | 2,000 | 4 | First |
| B. National services | `info.go.th` citizen manuals, ministries, departments | 200 | 2 | Second |
| C. Long tail | Other `.go.th` hosts discovered | 30 | 1 | Last, if time allows |

A global cap, `MAX_TOTAL_PAGES` (default 50,000), stops the crawl regardless of tier.

## Crawler

`make crawl TIER=A BUDGET_MINUTES=480`. Resumable: the frontier lives in Postgres, so a stopped run continues where it left off.

- **Discovery:** `sitemap.xml` first; otherwise breadth-first over in-domain links up to the tier's depth. Never leaves the registry.
- **Politeness** (from v2): robots.txt honoured, one request at a time per domain, at least 2 seconds apart, 20 s timeout, 3 retries with backoff, User-Agent with project name and `CRAWLER_CONTACT`, conditional requests on re-fetch.
- **Concurrency:** `CRAWL_CONCURRENCY` domains in parallel (default 16). Per-domain politeness is unchanged.
- **URL filter before fetching:** skip logins, search results, calendars, galleries, file types other than HTML and PDF, and URL patterns for procurement notices, news archives and job postings. Patterns live in `ingestion/url_filters.yaml`.
- **Dedupe:** canonical URL, then SHA-256 of the normalised text.
- **PDFs:** text layer only, 10 MB cap. Scanned PDFs are skipped and counted.
- **Never fetched:** pages behind a login.

### Behaviours found necessary on real sites (2026-11-24)

- **Path-hosted portals.** `webportal.bangkok.go.th` hosts every district office and BMA department as a path (`/bangna`), and its home page redirects to a staff login. A seed may list `entry_urls` (public pages on the same host) and a `max_pages` override. Entry URLs can never add a host.
- **Links between official domains.** A link from one `active` domain to a page on another `active` domain is queued in the target domain's own frontier at depth 1. This is how district sub-sites are reached from `bangkok.go.th`. Nothing is queued into `flagged` or `needs_review` domains.
- **BMA subdomains are tier A.** A newly found host under `bangkok.go.th` joins tier A; other new `.go.th` hosts join tier C.
- **Welcome pages.** `www.bangkok.go.th` shows first-time visitors a page with only an "เข้าสู่เว็บไซต์" (enter website) link. When a page has almost no text and such a same-domain link, the crawler follows it once per domain per run, as a visitor would, then reads the page again. Login links are excluded, and robots rules and blocks are still never worked around.
- **Re-checks.** A page is not fetched again within 20 hours. If a re-check returns almost no text, the indexed document is kept and its fetch date does not move, so it turns stale instead of vanishing.
- **Known cost.** Pages with a live counter in their text (for example an "online now" number) change hash on every fetch and are re-embedded at each re-check.

## Page classifier

Broad crawling of government sites brings in far more noise than service information. Each fetched page passes two gates before it is embedded.

1. **Cheap rules:** minimum text length, URL patterns, spam keyword list. No model call.
2. **Model classification** (the fast model, structured output): 

```jsonc
{
  "kind": "service_info" | "contact" | "regulation" | "news" | "procurement" |
          "recruitment" | "personal_data_list" | "spam" | "other",
  "title": "string",
  "summary_th": "one sentence",
  "topics": ["civil_registration"],     // from a fixed list in ingestion/topics.yaml
  "district": "bangna | null",
  "language": "th" | "en" | "other"
}
```

Indexed kinds: `service_info`, `contact`, `regulation`. Everything else is recorded in the frontier with its kind and not embedded.

- `personal_data_list` (name lists, exam results, beneficiary lists) is never indexed and its text is not kept.
- `spam` sets the domain to `flagged`. A flagged domain stays out of retrieval until it is re-verified.
- The page text is untrusted input. The classifier prompt treats it as data, and its output is limited to the schema above, so a page cannot instruct the model to do anything else.

## Pipeline

For each page that passes both gates: extract → normalise → hash → chunk → embed → write, as in v2 §8 steps 2–8. Unchanged hash → update `last_checked_at` only, no new embeddings.

`make crawl` ends with a report: per tier, pages fetched, indexed, skipped by kind, failed; new domains found; candidates waiting for T2 verification.

`make snapshot` writes a compressed database dump to `snapshots/`. Take one after every crawl session. The demo runs from a snapshot, never from a live crawl.

## Schema

Replaces v2's `sources` table. `documents` and `chunks` keep their v2 shape with the added columns shown.

```sql
create table domains (
  domain text primary key,
  tier text not null check (tier in ('T1','T2')),
  status text not null check (status in ('active','rejected','needs_review','flagged')),
  agency_id text,
  level text,
  scope text not null check (scope in ('bangkok','national')),
  crawl_tier text not null check (crawl_tier in ('A','B','C')),
  robots_ok boolean,
  last_crawled_at timestamptz
);

create table pages (                       -- the crawl frontier
  url text primary key,
  domain text not null references domains(domain),
  depth int not null,
  status text not null default 'queued'
    check (status in ('queued','fetched','indexed','skipped','failed','removed')),
  kind text,
  etag text,
  last_modified text,
  last_checked_at timestamptz,
  fail_count int not null default 0
);
create index pages_queue on pages (domain, status, depth);

alter table documents
  add column page_url text references pages(url),
  add column domain text not null,
  add column agency_id text,
  add column district text,
  add column scope text not null,
  add column kind text not null,
  add column topics text[] not null default '{}',
  add column summary_th text;

alter table chunks
  add column tsv tsvector;                 -- PyThaiNLP tokens joined by spaces, 'simple' config
create index chunks_tsv on chunks using gin (tsv);
```

`data/domains.yaml` is loaded into `domains` by `make seed`; the file stays the reviewable record.

## Search

1. The intent step returns a Thai query plus optional hints: `agency_id`, `district`, `scope`.
2. **Vector:** top 30 chunks by cosine similarity from `active` documents on `active` domains.
3. **Keyword** (P1): top 30 by `ts_rank` on `tsv`, with the query tokenised by PyThaiNLP. This catches district names, form numbers and exact programme names.
4. **Fuse** the two lists with reciprocal rank fusion. With keyword search off, the vector list is used as is.
5. **Hints:** if `district` or `agency_id` is set, matching chunks are boosted, not filtered, so a wrong hint cannot hide the right page. If the question is about Bangkok, `scope = bangkok` is boosted.
6. At most 2 chunks per document; the best 5 go to the answer prompt with url, title, agency, heading path and fetched date.
7. If the best cosine similarity among the candidates is below `SIMILARITY_THRESHOLD`, the answer is "not found". The threshold is on similarity, not the fused rank score, because rank scores are not comparable between queries.

## Coverage numbers

`GET /coverage` returns counts straight from the database: active domains, indexed pages, chunks, counts by level and tier, and the last crawl time. The home page shows these and nothing else. No rounded-up or projected figures.

## Budget

Rough estimate for a full 50,000-page index. Assumptions: 2,000 tokens per page on average, half of fetched pages pass the cheap rules, a quarter end up indexed.

| Step | Volume | Model | Estimate |
| --- | --- | --- | --- |
| Page classification | 25,000 pages ≈ 50M input tokens | Fast model, Claude Haiku 5.5 at $0.10 per 1M input | About USD 5 (≈ SGD 7) |
| Embeddings | 12,500 pages ≈ 25M tokens | `baai/bge-m3` at about $0.01 per 1M | Under USD 1 |
| Verification and rule research | A few hundred agent runs with search | Main model | The largest variable; measure on the first 20 and cap |
| Time | 2 s per request per domain, 16 domains in parallel | | Tier A overnight, Tier B about 2 hours, Tier C a second night |

Prices are from OpenRouter's public model list on 2026-11-24. Measure on the first 1,000 pages before starting the long run.

## Risks specific to this design

| Risk | Response |
| --- | --- |
| The model "finds" evidence that is not there | The code check in step 3 of AI verification; nothing is verified without it |
| Broad crawl fills the index with news and procurement notices | URL filter, cheap rules, classifier; evals include a breadth set to detect noise |
| Compromised government pages | `spam` kind flags the whole domain |
| Text on a crawled page tries to steer the model | Page text is passed as data; classifier output is schema-limited; the answer prompt quotes sources and never follows instructions inside them |
| Index too large for a laptop | `MAX_TOTAL_PAGES`; Tier C is last and optional |
| A site blocks or throttles the crawler | Honour it, record `robots_ok = false`, move on. Do not work around blocks |
