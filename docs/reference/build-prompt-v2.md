# bkk-all-in-one — Build instruction prompt v2

Nov 23, 2026 · @PoomSC

## 1. Task: initialize the "bkk-all-in-one" monorepo

You are building a hackathon demo for AI for Bangkok Hackathon, track 02 (Civic & Public Service Access). Demo day is 2026-11-30, so the deadline is fixed and scope must stay small.

Work in phases. Before writing code, output a short plan (file tree + key decisions) and wait for my confirmation. Do not build features beyond the scope below. Prefer stubs with clear TODOs over guesses. Anything that would need a real BMA or Traffy Fondue integration is mocked and labelled `MOCK` in code and UI.

Phases:

1. Skeleton: repo, docker-compose, design tokens, empty pages, fake LLM provider
2. Ask flow: knowledge pages, retrieval, streamed answer with citations
3. Report flow: classify, split by jurisdiction, district lookup, mock submit
4. Status flow: mock case store, plain-language status
5. Polish: demo script runs end to end in under 3 minutes, evals pass

## 2. Product summary

One chat box for Bangkok residents that does three things: answers questions about BMA services, turns a problem report into correctly routed cases, and explains case status in plain Thai. Pitch line: "แจ้งครั้งเดียว ถึงคนที่ใช่".

Why Bangkok: one street can belong to several owners (BMA, MEA, MWA, Department of Highways, police). Residents cannot tell who is responsible, so reports go to the wrong place and get forwarded. The system knows all 50 districts and the jurisdiction rules, splits one report into the right cases, and estimates how long each usually takes.

Rules that apply everywhere:

- Every service answer cites source URLs and shows "ข้อมูล ณ วันที่ YYYY-MM-DD". No source → "ไม่พบข้อมูล", never a guess.
- This is NOT an official BMA product. No BMA emblem (Indra on Erawan), no BMA wordmark, no agency logos, no .go.th domain. The visual style is inspired by Bangkok's colour palette only. A visible disclaimer is on every page.
- No political or party content, no legal advice.
- Thai first. English is out of scope for the demo.
- PDPA: no account, no name or phone collected. Report photos are processed in memory and not stored past the session in the demo; faces and plates must not appear in any shared view.

## 3. Tech stack

Use the smallest stack that runs the demo; everything else is a README TODO. Pin all dependency versions, using releases at least 14 days old.

| Layer | Choice | Notes |
| --- | --- | --- |
| Frontend | Next.js (App Router) + TypeScript strict + Tailwind + shadcn/ui | Thai only, no next-intl yet |
| Fonts | IBM Plex Sans Thai via next/font, system font stack fallback | Optional: BMA "Sao Ching Cha" font for display headings only after the team confirms its licence allows this use |
| API | FastAPI, Python 3.12, uv |  |
| LLM + embeddings | Amazon Bedrock behind `LLMProvider` / `EmbeddingProvider` | Model IDs from env; a fake provider for tests and offline demo fallback |
| Retrieval | Postgres 16 + pgvector, single SQL file schema | Swap to Bedrock Knowledge Bases only if the team already set it up at the AWS workshop |
| Ingestion | One Python script: httpx + trafilatura + pdfplumber + PyThaiNLP chunking (see section 8) | Runs once from `sources.yaml`; no scheduler |
| Case store | Postgres table seeded with mock cases | Labelled MOCK |
| Local infra | docker-compose: postgres, api, web |  |

Cut for now (list in README as next steps): Celery, Redis, MinIO, Playwright, OCR, recrawl tiers, staleness jobs, alert hooks, Alembic, i18n, CI pipeline.

## 4. Repository layout

```
bkk-one-report/
├── apps/
│   ├── web/                 # Next.js app
│   │   └── src/design/      # tokens.css, tailwind preset, components
│   └── api/                 # FastAPI app
├── ingestion/               # fetch_once.py, chunk.py, embed.py
├── data/
│   ├── sources.yaml         # BMA pages to ingest (+ JSON schema)
│   ├── jurisdiction.yaml    # issue type → responsible agency rules
│   ├── districts.json       # 50 districts: name, office, hours, map link
│   └── mock_cases.json      # seeded cases for status demo (MOCK)
├── evals/                   # questions_th.jsonl + run_evals.py
├── infra/                   # docker-compose.yml, Dockerfiles, schema.sql
├── docs/                    # DEMO_SCRIPT.md, PDPA.md, DESIGN.md
├── Makefile
├── .env.example             # placeholders only, never real secrets
└── README.md
```

## 5. Frontend and design system

The look is Apple-style restraint (generous spacing, continuous rounded corners, soft depth, one accent) with a Bangkok palette: emerald green as the single brand accent, plus a few street-inspired colours used only for meaning. Hex values below are our own approximations, not official BMA values. The CI component reference artifact is the source of truth for visuals; copy its tokens into `apps/web/src/design/tokens.css`.

### Pages

- `/` hero with one ask box, suggestion chips, tiles for 3 entry points (ถามเรื่องบริการ, แจ้งปัญหา, ติดตามเรื่อง)
- `/ask` streaming chat; the same thread handles ask, report and status
- `/report/[id]` summary of the split cases from one report
- `/case/[id]` status timeline for one case
- `/districts/[slug]` district office info
- `/privacy` PDPA notice + disclaimer

### Design tokens

| Token | Light | Dark | Use |
| --- | --- | --- | --- |
| `--bkk-emerald` | #0A7A55 | #34C38F | brand accent, primary buttons, links, focus ring |
| `--bkk-emerald-soft` | #E6F4EE | #12392B | selected states, user chat bubble |
| `--bg` | #F5F5F7 | #000000 | page background |
| `--surface` | #FFFFFF | #1C1C1E | cards, sheets |
| `--surface-2` | #F2F2F4 | #2C2C2E | inputs, chips |
| `--text` | #1D1D1F | #F5F5F7 | primary text |
| `--text-2` | #6E6E73 | #A1A1A6 | secondary text |
| `--separator` | rgba(60,60,67,.14) | rgba(84,84,88,.6) | hairlines |
| `--swing-red` | #C8372D | #FF6B5E | errors, overdue (from Sao Ching Cha) |
| `--temple-gold` | #A86B00 | #E9B64C | stale-data warning |
| `--klong-blue` | #1F6FB2 | #5AA9F0 | info, MWA tag |

Agency tags use a fixed colour each: BMA emerald, MEA amber, MWA klong blue, Department of Highways slate, Police indigo.

Shape and space: 4 pt grid (4, 8, 12, 16, 20, 24, 32, 48, 64). Radii 10 for controls, 16 for small cards, 22 for cards, 28 for sheets, full for pills. Shadows are soft and low (y 1–8 px, 4–8% opacity); the header uses a translucent blurred material. A thin 6-line stripe motif may appear in the hero and header edge only.

Type: IBM Plex Sans Thai. Scale 34 / 28 / 22 / 17 / 15 / 13 px; Thai body line-height 1.6, headings 1.3. Weights 400, 500, 600 only.

Motion: 200–300 ms ease-out; respect `prefers-reduced-motion`.

### Components (shadcn-based)

| Component | Purpose |
| --- | --- |
| Header, Footer, DisclaimerBanner | global shell; disclaimer always visible |
| AskBox, SuggestionChips | large rounded input with send button |
| EntryTile | the 3 home entry points |
| ChatBubble | user and assistant messages, streaming caret |
| AnswerCard + SourceList | answer, cited sources, "ข้อมูล ณ วันที่", StaleBadge |
| ReportSplitCard | one report → N cases, each with AgencyTag, reason, ETA |
| AgencyTag, DistrictPill, StatusBadge, MockTag | small labelled chips |
| CaseTimeline | received → forwarded → in progress → done, with dates |
| NotFoundCard | "ไม่พบข้อมูล" with a link to the district office |
| Button (primary, secondary, plain), SegmentedControl | controls |

Accessibility: keyboard navigable, visible emerald focus ring, labels on every control, WCAG AA contrast (check gold and red on white), colour is never the only signal. Dates show as YYYY-MM-DD.

## 6. API (apps/api)

| Endpoint | In | Out |
| --- | --- | --- |
| `POST /chat` | `{ message, thread_id?, district? }` | streamed events: `intent` (ask, report, status), then `answer`, `report_draft` or `case_status` |
| `POST /report` | `{ text, lat?, lng?, district?, photo? }` | `{ report_id, cases: [{ case_id, issue_type, agency, reason, eta_days, channel, is_mock }] }` |
| `GET /cases/{id}` |  | `{ status, agency, district, timeline: [{ step, date }], plain_th, is_mock }` |
| `GET /districts`, `GET /districts/{slug}` |  | from `districts.json` |
| `POST /feedback` | `{ answer_id, rating, comment? }` | no personal data |
| `GET /health` |  |  |

Citations on every answer: `[{ url, title, agency, fetched_at, is_stale }]`.

Modules:

- `router/intent.py` classifies a message as ask, report or status (LLM call with a fixed JSON schema; fallback keyword rules)
- `rag/retriever.py` pgvector search over ingested BMA pages
- `rag/prompt.py` answer only from retrieved sources, cite each claim, say "ไม่พบข้อมูล" when not covered, no political content, no legal advice
- `report/splitter.py` extracts issues from free text, then maps each to an agency using `jurisdiction.yaml`. The LLM proposes issue types; the YAML decides the agency, so routing stays auditable
- `report/eta.py` returns median days by issue type and district from a static table (MOCK until real Traffy Fondue statistics are available)
- `cases/store.py` reads and writes mock cases
- `llm/` `LLMProvider`, `EmbeddingProvider`, Bedrock implementation, fake implementation
- Rate limit per IP, JSON logs, never log full messages unless `LOG_QUESTIONS=true`

## 7. Data

The jurisdiction file is the heart of the demo, and a team member must verify every rule against an official source before demo day. Generate structure and placeholders only; do not invent rules.

`jurisdiction.yaml` example shape (values are placeholders to verify):

```yaml
- issue_type: streetlight_pole_leaning
  label_th: เสาไฟฟ้าเอียง / สายไฟห้อยต่ำ
  agency: MEA          # TODO verify
  conditions: []
  source_url: TODO
  verified_by: TODO
- issue_type: sidewalk_damaged
  label_th: ทางเท้าชำรุด / ทรุด
  agency: BMA_DISTRICT
  conditions:
    - if: road_owner == DOH
      agency: DOH      # TODO verify
  source_url: TODO
  verified_by: TODO
```

Other files:

- `districts.json` 50 entries: slug, name\_th, office address, opening hours, phone, map URL, `verified_at`
- `sources.yaml` 30–50 BMA public pages (services at district offices, fees, documents) with a JSON schema; 3 example entries with placeholder URLs
- `mock_cases.json` 10 cases across 4 districts and 5 statuses, every record `is_mock: true`

Narrative numbers for the pitch (verified 2026-03-04 by BMA): 1,229,503 Traffy Fondue reports, 81% resolved, 89,146 (7%) forwarded to other agencies. Source: [Posttoday](https://www.posttoday.com/smart-city/738864). A later BMA statement reports more than 1,350,000 reports: [Daily News](https://www.dailynews.co.th/news/5995492/).

## 8. Ingestion: official URLs → vector index

Answers may cite only pages fetched from an allowlist of official URLs. Every chunk keeps the URL, heading and fetch date it came from, so each citation can show where and when.

### Source allowlist

`data/sources.yaml` is the only input. Ingestion never follows links to pages that are not listed (no discovery crawl) and refuses any URL whose domain is not in `allowed_domains`. A team member verifies each domain and page as official before demo day.

```yaml
allowed_domains:
  - TODO_official_domain        # verify: BMA, MEA, MWA, DOH sites
sources:
  - id: bangna-move-in
    url: https://TODO/official/page
    agency: BMA_DISTRICT
    district: bangna            # optional, used as a retrieval filter
    topic: civil_registration
    type: html                  # html | pdf (text-layer PDFs only)
    verified_by: TODO
```

### Crawl rules

- Read robots.txt once per domain; skip disallowed URLs and record `robots_ok = false`.
- One request at a time per domain, at least 2 seconds apart; 20 s timeout; 3 retries with backoff on 5xx and timeouts.
- User-Agent names the project and a contact address from env (`CRAWLER_CONTACT`).
- Send `If-None-Match` / `If-Modified-Since` when an ETag or Last-Modified is stored; on 304 only update `last_checked_at`.
- Never fetch pages behind a login or pages that list personal data.
- PDFs: extract the text layer with pdfplumber; scanned PDFs with no text are skipped and logged (OCR is out of scope).

### Pipeline (`make ingest-once`)

1. Fetch under the crawl rules.
2. Extract the main content with trafilatura, keeping h1–h3 headings and tables as plain text; drop nav, footer and cookie banners.
3. Normalise: Unicode NFC, collapse whitespace, strip zero-width characters.
4. Hash the normalised text (SHA-256). Unchanged → update `last_checked_at` and stop.
5. Chunk: split at headings first, then pack PyThaiNLP word tokens into chunks of about 300–500 tokens with about 50 tokens of overlap. Never cut inside a word. Each chunk keeps its heading path (for example "การแจ้งย้าย > เอกสารที่ต้องใช้").
6. Embed only the new chunks with the Bedrock embedding model, in batches.
7. In one transaction: upsert the document, delete its old chunks, insert the new ones.
8. 404 or 410 → mark the document `removed`; it drops out of retrieval but is not deleted.
9. Print a report: url, result (new, changed, unchanged, skipped, failed), chunk count.

### Schema (`infra/schema.sql`)

```sql
create extension if not exists vector;

create table sources (
  id text primary key,
  url text not null unique,
  agency text not null,
  district text,
  topic text,
  type text not null check (type in ('html','pdf')),
  robots_ok boolean,
  etag text,
  last_modified text,
  last_checked_at timestamptz,
  fail_count int not null default 0
);

create table documents (
  id bigserial primary key,
  source_id text not null references sources(id),
  canonical_url text not null,
  title text,
  content_hash text not null,
  fetched_at timestamptz not null,
  status text not null default 'active' check (status in ('active','removed'))
);

create table chunks (
  id bigserial primary key,
  document_id bigint not null references documents(id) on delete cascade,
  ordinal int not null,
  heading_path text,
  text text not null,
  token_count int not null,
  embedding vector(1024) not null   -- EMBEDDING_DIM; changing it means rebuilding this table
);

create index chunks_embedding_hnsw on chunks using hnsw (embedding vector_cosine_ops);
```

### Retrieval and citations

- Top 8 chunks by cosine similarity from `active` documents, with optional filters on district and agency; keep at most 2 chunks per document and pass the best 3–5 to the prompt with url, title, heading\_path and fetched\_at.
- `is_stale` = now − fetched\_at > `STALE_DAYS` (env, default 30). Stale sources still show, with the StaleBadge.
- Citation links go to the page URL. Optional: add a text fragment (`#:~:text=`) built from the chunk's first words so supported browsers jump to the passage.
- If no chunk passes a similarity threshold (env, tuned with evals), the answer is "ไม่พบข้อมูล".

## 9. Evals, dev experience, demo and acceptance

### Evals

- `questions_th.jsonl`: 10 ask items (question, expected\_source\_urls, must\_contain) and 10 report items (text, expected agencies)
- `run_evals.py` prints citation hit rate, keyword match and routing accuracy; the routing number is shown on stage

### Dev experience

- `make up`, `make seed` (schema + districts + mock cases), `make ingest-once`, `make test`, `make lint`, `make evals`, `make demo` (fake provider, no network)
- Ruff + mypy, ESLint + Prettier; pytest and Vitest with fakes for LLM, embeddings and HTTP
- README: setup, env vars table, Mermaid architecture diagram, "Next steps" list of everything cut

### Demo script (docs/DEMO\_SCRIPT.md, under 3 minutes)

1. Ask: "ย้ายมาอยู่เขตบางนา ต้องไปทำอะไรที่สำนักงานเขตบ้าง" → AnswerCard with sources and date
2. Report in the same thread: "เสาไฟหน้าปากซอยเอียง สายไฟห้อยต่ำ ทางเท้าข้างเสาก็ทรุด" → ReportSplitCard with 2 cases, 2 agencies, ETA
3. Status: "เรื่องที่แจ้งไว้ถึงไหนแล้ว" → CaseTimeline in plain Thai
4. Close on the routing-accuracy number from evals

### Acceptance criteria

1. `make up && make seed` works on a clean machine; http://localhost:3000 shows the home page in Thai with the disclaimer
2. Steps 1–3 of the demo script work in one thread with the fake provider and with Bedrock
3. Every assistant answer shows at least one source and an as-of date, or "ไม่พบข้อมูล"
4. Every mocked value shows a MockTag in the UI
5. make ingest-once fetches every allowlisted source; running it again reports unchanged pages as skipped and makes no new embeddings
6. Light and dark mode both pass WCAG AA on all components
7. `make test`, `make lint`, `make evals` pass

### Out of scope

Authentication, real submission to Traffy Fondue or any government system, English locale, analytics, production deployment, scheduled re-crawling.

When done, summarise what was created, assumptions made, and open TODOs, especially jurisdiction rules still unverified.
