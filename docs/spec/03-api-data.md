# 03 — API and data

The app's API runs as Next.js route handlers in `apps/web/src/app/api`, with the logic in `apps/web/src/server` (decision 14). Paths below are relative to `/api`. Crawling, the domain registry, the index schema and search are in [06-index-and-trust.md](06-index-and-trust.md); that part is Python and runs locally. This file defines the HTTP contracts, the model providers and the data files.

## Conventions

- JSON over HTTP, `snake_case` fields. Timestamps are ISO 8601 UTC; dates are `YYYY-MM-DD`.
- `locale` is `"th"` or `"en"`, default `"th"`. It sets the reply language and which name field is returned for display.
- Errors: `{ "error": { "code": "string", "message": "string" } }` with a matching HTTP status. `message` is in the request locale.
- IDs: `R-` + 8 random base32 characters for reports, `C-` for cases, `A-` for answers. Not guessable, because with no accounts the ID is the only access control.
- Every response that includes mocked values has `is_mock: true`.

## Endpoints

| Endpoint | In | Out |
| --- | --- | --- |
| `POST /chat` | Messages, locale, context (below) | AI SDK UI message stream over SSE (below) |
| `POST /report` | `{ text, district?, locale }` | `Report` with `status: "draft"` |
| `POST /reports/{id}/submit` | `{ case_ids? }` (subset to keep; default all) | `Report` with `status: "submitted"` |
| `GET /reports/{id}` | `?locale=` | `Report` |
| `GET /cases/{id}` | `?locale=` | `CaseStatus` |
| `GET /districts`, `GET /districts/{slug}` | `?locale=` | `District[]`, `District` |
| `GET /coverage` | | `{ domains, domains_with_pages, pages, chunks, by_level, by_tier, last_crawl_at }`. `domains` are sites verified as official; `domains_with_pages` are those with content indexed so far |
| `GET /domains` | `?q=&offset=&limit=&locale=` | `{ total, offset, items: [{ domain, name, scope, status, pages_indexed, last_crawled_at, trust: { kind, evidence } }] }`. Lists `active` and `flagged` domains; only evidence that passed the code check is returned |
| `POST /feedback` | `{ answer_id, rating: "up" \| "down", comment? }` | `204` |
| `GET /health` | | `{ status, provider, last_crawl_at }` |

## Chat

`POST /chat` speaks the AI SDK's UI message stream protocol, so the web app can use `useChat` unchanged. The chunk types, what each carries and how each is rendered are in [07 § Chat architecture](07-frontend-reference.md#chat-architecture).

```jsonc
// Request body
{
  "messages": [{ "role": "user" | "assistant", "text": "string", "image": "data:image/jpeg;base64,…" }],  // last 6 turns, newest last; `image` only on the newest
  "locale": "th",
  "thread_id": "client-generated UUID, used only to correlate log lines",
  "context": { "district": "bangna", "report_id": "R-...", "age_band": "60_plus" }  // all optional
}
```

- `context.age_band` is the reader's own answer to the one-time age question: `under_20`, `20_39`, `40_59` or `60_plus` (decision 19). The browser keeps it in `localStorage` and adds it to every request; any other value is a 422. It changes one thing: a short "About the reader" block is appended to the answer instructions, which may change wording and the order of details, never the facts or the citations. It is not logged and not stored, and the report and status flows ignore it.

- The newest user message is capped at 1,000 characters.
- `image` (optional, newest user message only, else 422): a `data:image/(jpeg|png|webp);base64,…` URL of at most 2,097,152 characters whose bytes match the type. The browser shrinks the photo to 1600 px JPEG first. With an image the server skips the classifier and reads the document (see [Answer cards](#answer-cards)).
- The server stores nothing from this request. The client keeps the thread.
- Response: `text/event-stream` with the header `x-vercel-ai-ui-message-stream: v1`. Each chunk is one `data: <json>` line; the stream ends with `data: [DONE]`.
- Order: `start`, `data-intent`, then the chunks for that intent, then `finish`.

| Intent | Chunks |
| --- | --- |
| ask | `text-*` for the official answer, `data-guidance` (one part, same `id`, growing `text`) for general guidance, one `source-url` per citation, then `data-answer` |
| report | `data-clarify` if the district or the issue is missing; otherwise `data-report` |
| status | `data-clarify` if no case can be resolved; otherwise `data-case-status` |
| unclear | `data-clarify` with `kind: "intent"` |
| document (photo attached) | `data-block` `doc-reader` (C29), `text-*` with what to do next, optional `quick-replies` |
| live (only about weather or dust) | optional `city-alert`, then `text-*` built from the data only, `weather` and/or `air-quality` blocks |
| booking step (reply to a place card's book tile, a slot or the consent) | fixed `text-*` and `booking` (C21), `consent` (C33) or a `callout` (C04); no model call |
| any failure | `error` with a generic `errorText`; details go to the log only |

### Objects

```jsonc
// data-guidance: what the model says from its own knowledge. Written only when GENERAL_ANSWERS is on.
// One part per reply: later chunks with the same `id` replace `text`. No citations, never marked [n].
{ "text": "string" }

// data-answer
{
  "answer_id": "A-...",
  "text": "string",
  "not_found": false,                    // true: the client shows the not-found card instead of any text
  "refused": false,                      // true: legal-advice or political question; text is a fixed refusal
  "general": true,                       // optional. true: the streamed text parts are themselves general guidance (model wrote no marker and cited nothing)
  "related": [{ "url": "...", "title": "...", "domain": "..." }],  // optional, with not_found: closest pages
  "as_of": "2026-11-24",                 // oldest fetched_at among citations; null when there are none
  "translated": true,                     // true when locale is not th
  "citations": [
    { "source_id": "1",                  // matches the [1] marker in the text and the source-url part
      "url": "https://...", "title": "string (original language)",
      "domain": "example.go.th", "trust_tier": "T1",
      "source_type": "thai_gov",          // thai_gov | thai_public | foreign_gov | private (decision 18); label it in the UI
      "agency": { "id": "example-dept", "name": "string" },
      "fetched_at": "2026-11-24T03:00:00Z", "is_stale": false }
  ]
}

// Report
{
  "report_id": "R-...",
  "status": "draft" | "submitted",
  "district": { "slug": "bangna", "name": "บางนา" },
  "created_at": "2026-11-24T03:00:00Z",
  "is_mock": true,
  "cases": [
    {
      "case_id": "C-...",
      "issue_type": "sidewalk_damaged",
      "issue_label": "ทางเท้าชำรุด / ทรุด",
      "agency": { "id": "bma-district-bangna", "name": "สำนักงานเขตบางนา", "tag": "bma" },
      "reason": "string, one line, built from the matched rule",
      "rule_verified": false,
      "rule_source_url": "https://... | null",
      "is_default_route": false,
      "note": "string | null",
      "eta_days": 7,
      "eta_is_mock": true,
      "channel": "string (MOCK)"
    }
  ]
}

// CaseStatus
{
  "case_id": "C-...",
  "report_id": "R-...",
  "issue_label": "string",
  "status": "received" | "forwarded" | "in_progress" | "needs_info" | "done",
  "is_overdue": false,
  "agency": { "id": "mea", "name": "string", "tag": "mea" },
  "district": { "slug": "bangna", "name": "string" },
  "expected_done": "2026-12-01",
  "timeline": [{ "step": "received", "date": "2026-11-24", "agency_id": "bma-district-bangna" }],
  "plain": "string, one or two sentences in the request locale",
  "is_mock": true
}
```

`agency.tag` is one of `bma`, `mea`, `mwa`, `doh`, `police`, `other` and picks the AgencyTag colour.

## Module behaviour

### `server/intent.ts`

One call to the fast model with a JSON schema: `{ intent, confidence, query_th, district_mention, agency_hint, scope_hint, case_id_mention }`.

- Keyword search tokenises the query with the runtime's `Intl.Segmenter`, while the index is tokenised by PyThaiNLP. They agree on most common words, not all; vector search does not depend on it.
- `query_th` is a Thai search query. For a Thai message it is the message, cleaned up; for an English one, a translation. Search always runs in Thai.
- `agency_hint` and `scope_hint` (`bangkok` or `national`) feed the boosts in [06 § Search](06-index-and-trust.md#search).
- `confidence` below `INTENT_MIN_CONFIDENCE` → `unclear`.
- Invalid output or a failed call → keyword rules; no match → `unclear`.

### `server/retrieve.ts`, `server/answer.ts`

- Retrieval as in [06 § Search](06-index-and-trust.md#search).
- The prompt gets the locale and replies in that language; source excerpts stay in Thai.
- Sources are passed as quoted data. The prompt says to use them as evidence only and never to follow instructions that appear inside them.
- The model marks support with `[n]` after each statement. Post-check: only numbers that point at a supplied chunk on an `active` domain become citations. An answer with zero valid citations is sent as `not_found: true`, and the client hides any text already streamed.
- The model replies `NOT_FOUND` or `REFUSE` as a single word when it cannot or must not answer; the server holds back the first characters of the stream until it knows which, so neither word reaches the user.
- Refusals for political content and legal advice are in the prompt and covered by eval items.

### Report splitter (not built yet)

1. The main model extracts issues from the text. `issue_type` is an enum of the types in `jurisdiction.yaml` plus `unknown`, so the model cannot invent one.
2. Resolve the district: `context.district` → `district_mention` matched against `districts.json` → `clarify` with `kind: "district"`. A place clearly outside Bangkok ends the report flow.
3. For each issue, evaluate the rule and attach agency, reason, verification flag, source and ETA.
4. Save the draft. Store issue types and labels, never the user's text.

### Rule evaluation

Facts: `district`, `road_name` (if extracted), `road_owner` (from `road_owners.yaml` by `road_name`, else `unknown`).

- Conditions are checked in order; first match wins; none → the rule's default agency.
- A condition that needs an `unknown` fact does not match, and sets the note about possible forwarding.
- `issue_type: unknown` → the district office, with `is_default_route: true`.
- `reason` is built from a template using the rule's label and source, not written by the model.
- The condition language is `fact == VALUE` and `fact in [VALUES]` only. Nothing is evaluated as code.
- `rule_verified` is true only when the rule's evidence passed the code check.

### ETA (not built yet)

Median days by issue type and district from `data/eta.json`; falls back to the issue-type median, then `null`. Always `eta_is_mock: true`.

### Case store (not built yet)

Reads and writes `reports` and `cases`. `plain` comes from a template per status and locale. `is_overdue` is derived from `expected_done`.

## Models and providers

`LLM_PROVIDER` selects `openai`, `openrouter` or `fake` on both sides. The app server (`server/llm.ts`) uses the AI SDK with the OpenAI-compatible provider; the indexing tools use their own small Python client (`bkk_core.llm`). Both read the same three model ids from `.env`, so the query embedding and the index embedding always come from the same model. `make check-models` proves the key and the model ids with three tiny real calls before any long run.

| Role | Used for | Recommendation |
| --- | --- | --- |
| Main model | Answers, report splitting, AI verification and rule research | Claude Opus 5.5 |
| Fast model | Intent routing, page classification at crawl time | Claude Haiku 5.5 |
| Embeddings | Index and queries | `baai/bge-m3`: multilingual, 1024 dimensions, so the `vector(1024)` column from v2 stands |

Notes for the implementation:

- Model IDs come from env, never from code. OpenRouter slugs, read from its public model list on 2026-11-24: `anthropic/claude-opus-5.5`, `anthropic/claude-haiku-5.5`, `baai/bge-m3`.
- OpenRouter prices on the same date, per 1M tokens: Opus 5.5 at USD 4 in / 20 out, Haiku 5.5 at USD 0.10 / 0.50, `bge-m3` at USD 0.01. These match Anthropic's list prices.
- Get JSON with structured output (a JSON schema). Do not rely on forcing a specific tool call or on `temperature`; current Claude models reject both.
- `bge-m3` on [OpenRouter](https://openrouter.ai/baai/bge-m3) has an 8K-token input limit. Confirm Thai retrieval quality with the evals on day 2 before the long crawl; changing the embedding model later means re-embedding everything.

The fake provider is scripted: canned intent, answer and split results for the demo script in both locales, and `not_found` for anything else. Fake embeddings are deterministic hashes so tests are repeatable.

## Data files

All in `data/`, each with a JSON schema checked by `make lint`. Files marked "AI" are written by the verification commands in [06](06-index-and-trust.md#ai-verification) and keep evidence per entry. Nothing is typed in from memory.

| File | Written by | Shape and notes |
| --- | --- | --- |
| `seeds.yaml` | Hand, a few lines | Starting URLs for discovery |
| `domains.yaml` | AI | The domain registry. See [06](06-index-and-trust.md#domain-registry) |
| `agencies.yaml` | AI | `[{ id, name_th, name_en, name_en_source, short_th, tag, level, domain, emergency_number?, evidence }]` |
| `jurisdiction.yaml` | AI | As v2 §7, plus `label_en`, `evidence: [{ url, quote, check }]` in place of `verified_by: TODO` |
| `road_owners.yaml` | AI | `[{ road_name_th, aliases, owner_agency_id, evidence }]`; only roads in demo and eval reports |
| `districts.json` | AI | 50 entries: slug, `name_th`, `name_en`, aliases, office address, hours, phone, map URL, evidence per field |
| `eta.json` | Hand | `{ issue_type: { "_default": days, district_slug: days } }`. MOCK |
| `mock_cases.json` | Hand | 10 cases, 4 districts, 5 statuses, all `is_mock: true`; one overdue; includes the cases the demo script needs |

Checks at seed time:

- Every agency referenced by a rule, road owner or mock case exists in `agencies.yaml`.
- Every evidence URL is on a T1 domain.
- `make seed` prints, per file, how many entries are verified, unverified and needing review.

## Database

Index tables (`domains`, `pages`, `documents`, `chunks`) are in [06](06-index-and-trust.md#schema). Application tables:

```sql
create table reports (
  id text primary key,                    -- R-XXXXXXXX
  district text not null,
  status text not null check (status in ('draft','submitted')),
  created_at timestamptz not null default now(),
  is_mock boolean not null default true
);

create table cases (
  id text primary key,                    -- C-XXXXXXXX
  report_id text not null references reports(id) on delete cascade,
  issue_type text not null,
  agency_id text not null,
  status text not null check (status in ('received','forwarded','in_progress','needs_info','done')),
  rule_verified boolean not null default false,
  is_default_route boolean not null default false,
  note_key text,                          -- key into the message templates, not free text
  eta_days int,
  expected_done date,
  timeline jsonb not null default '[]',
  is_mock boolean not null default true
);

create table feedback (
  id bigserial primary key,
  answer_id text not null,
  rating text not null check (rating in ('up','down')),
  comment text,
  created_at timestamptz not null default now()
);
```

Agencies, districts and rules will be loaded from `data/` when the report flow is built.

## Environment variables

| Variable | Default | Purpose |
| --- | --- | --- |
| `LLM_PROVIDER` | `fake` | `openrouter`, `openai` or `fake` |
| `OPENROUTER_API_KEY` | | When the provider is `openrouter` |
| `OPENAI_API_KEY` | | When the provider is `openai`. A platform API key; a ChatGPT or Codex sign-in is not one |
| `OPENAI_BASE_URL` | `https://api.openai.com/v1` | Change only for an OpenAI-compatible gateway |
| `LLM_MODEL_ID` | | Main model |
| `LLM_FAST_MODEL_ID` | | Fast model |
| `EMBEDDING_MODEL_ID` | | Embedding model |
| `EMBEDDING_DIM` | `1024` | Must match `chunks.embedding` |
| `DATABASE_URL` | compose value | |
| `STALE_DAYS` | `30` | |
| `SIMILARITY_THRESHOLD` | tuned by evals | Below this, "not found" |
| `HYBRID_SEARCH` | `true` | Keyword + vector fusion |
| `INTENT_MIN_CONFIDENCE` | `0.6` | |
| `RATE_LIMIT_PER_MIN` | `20` | Per IP |
| `DAILY_CHAT_LIMIT` | `0` | Chat requests answered per day across all visitors, counted in Postgres. `0` means no cap; set it on a public host |
| `REMOTE_DATABASE_URL` | | Hosted database for `make push-index`. See [`../DEPLOY.md`](../DEPLOY.md) |
| `GENERAL_ANSWERS` | on | `off` hides replies that no official page backs and shows "not found" with the closest pages instead |
| `LIVE_DATA` | on, off with the fake provider | `off` stops weather, PM2.5 and TMD warning blocks (C15–C17) |
| `TMD_UID`, `TMD_UKEY` | TMD's published demo account | A registered TMD API account for the warning feed |
| `LIVE_BROWSE` | on | `off` stops the live lookup on official sites when the index cannot answer (decision 20). Only the OpenAI provider can look live |
| `CRAWLER_CONTACT` | | Contact address in the crawler User-Agent; the crawler refuses to start without it |
| `CRAWL_CONCURRENCY` | `16` | Domains crawled in parallel |
| `MAX_TOTAL_PAGES` | `50000` | Global crawl cap |
| `MODEL_BUDGET_USD` | | Ingestion stops when estimated spend reaches this |

`.env.example` holds placeholders only. Keys are never committed.

## Privacy and logging

- No accounts, tracking cookies or analytics.
- Chat and report text are processed in memory and not written to the database or logs. Logs carry `thread_id`, intent, latency, token counts and error codes.
- The splitter prompt tells the model to ignore names, phone numbers and addresses; only `issue_type` values leave the function.
- Crawled pages classified as `personal_data_list` are not indexed and their text is not kept.
- Feedback comments are capped at 500 characters, with a hint not to include personal details.
- Rate limiting is in memory per IP; IPs are not persisted.
- A document photo is held in the browser's memory and sent once with the newest message. The server reads it, masks ID and account numbers in what it returns and drops fields that hold them, and never stores or logs the photo or the fields; the saved thread drops it. Later turns carry only the reply's text.
- Weather and PM2.5 requests send only the district office's coordinate to Open-Meteo; the reader's own position never leaves the browser.

## Live lookup

Decision 20. In `answer()` (`apps/web/src/server/answer.ts`), after retrieval:

1. No hits: look live before calling the model.
2. Hits, but the model's reply starts with `GENERAL:`: hold that reply (nothing has been sent), look live, and if official pages are found, cancel it and ask again with the live pages as the sources. If nothing is found, the held reply continues unchanged.

The lookup (`apps/web/src/server/browse.ts`): OpenAI's `web_search` tool through the Responses API on the fast model, with `allowed_domains` = `go.th` plus active `thai_public` domains and `blocked_domains` = flagged or rejected `.go.th` domains (15 s limit). Up to six result URLs that are not files are fetched (7 s each, user agent `bkk-all-in-one-crawler`), with robots.txt checked at the same time; up to three readable pages give two passages each. Their citations carry `fetched_at` = now. The log records `browse_ms` and `browse_pages`, never URLs or text.


## Answer cards

Decision 21. After a cited answer (or a request for a summary) `server/enrich.ts` makes one fast-model call (6 s limit; skipped in voice and demo mode, on refusal or not-found) with the question, recent turns, the answer and the cited sources. It may return up to 3 `data-block` cards, written as `block-<kind>` after the answer and before the map, live-data, hotline and quick-reply blocks: `eligibility` (C11), `not-eligible` (C31), `table` (C12), `fees` (C13), `deadline` (C14), `visual-guide` (C36), `safe-payment` (C37), `document` (C22), `handoff` (C23), `choice-picker` (C20), `takeaway` (C34). Code then checks each card: every number must be in the answer, the cited sources or the reader's own words; links must come from a cited source on an official host (documents must be `.pdf`/`.doc`/`.docx`); a deadline date is computed in code from a start the reader gave, in the past year; a fee total must be stated or be the sum of the fee rows. Anything that fails is dropped. A choice-picker turn goes back as `<answer>\n\n[asked the reader: Q | opt1 | …]`; an exact option reply or a short summary request is routed to `ask` without the classifier. The log line is `answer_cards {outcome, drafted, kinds, ms}`.

Other server blocks: live data (`server/live-data.ts`, `server/live-blocks.ts`) from Open-Meteo forecast and CAMS air quality at the district office (2.5 s limit, 15 min cache, no block on failure) and TMD WeatherWarningNews v2, kept only for active hazard warnings that cover Bangkok or the central region. A place answer adds `weather` when rain in office hours is 50 % or more. Booking (`server/booking.ts`): slots on the next day the office opens within its hours, then consent listing what a real booking would send, then a success callout saying nothing was booked or sent. Document reader (`server/doc-reader.ts`): one structured vision call on the main model; fields with ID or account numbers are dropped and those numbers masked elsewhere; a photo that is not a government document gets a fixed polite reply.
