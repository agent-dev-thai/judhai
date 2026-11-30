# 04 — Build plan

Six days: 2026-11-24 (Tue) to 2026-11-29 (Sun). Demo on 2026-11-30 (Mon). Feature freeze and index freeze at the end of 2026-11-28; the last day is rehearsal and fixes only.

Working rule from v2: before each phase, output a short plan (file tree and key decisions) and wait for confirmation. Stubs with clear TODOs beat guesses.

The crawl is the long pole. It runs overnight while features are built by day, so the crawler has to exist by the first evening.

## Phases

| Day | Build | Overnight | Exit check |
| --- | --- | --- | --- |
| 11-24 Tue | **Skeleton and crawler.** Monorepo, docker-compose, schema, shadcn/ui themed with the design system's colours and font, next-intl, global shell, chat wired end to end on the fake provider (`useChat` ↔ FastAPI stream), empty P0 pages, providers (`openrouter`, `fake`), domain registry and `make verify-domains` for the seeds, crawler with frontier, URL filter and page classifier, embed step | Tier A crawl (Bangkok) | `make up && make seed`; home page in both locales; a scripted answer streams into the chat; a 200-page test crawl indexes and reports correctly |
| 11-25 Wed | **Ask.** Retrieval, `/chat` stream, AnswerCard, SourceList, NotFoundCard, English replies. First eval run on Tier A; tune chunking and threshold. `make snapshot` | Tier B crawl (national) | Demo step 1 works on real Tier A data; eval numbers exist |
| 11-26 Thu | **Search quality and rules.** Hybrid search, hints, `/coverage`, home coverage block. `make research-rules` and `make research-districts` | Tier C crawl (long tail), if Tier B finished cleanly | A national question answers with a correct official citation; rules for the demo report have passed evidence |
| 11-27 Fri | **Report.** Splitter, rule evaluation, ETA, district clarify, draft and submit, ReportSplitCard, `/report/[id]` | Re-crawl failures; T2 verification of queued candidates | Demo step 2 returns 2 cases with 2 agencies; routing evals run |
| 11-28 Sat | **Status and finish.** Case store, status templates, CaseTimeline, `/case/[id]`, `/sources`, `/how-it-works`, `make review-copy`, contrast pass. Final snapshot. **Freeze** | None | All P0 acceptance criteria |
| 11-29 Sun | **Rehearse.** Demo script, README, two full run-throughs from the snapshot, recorded backup run. Fixes only | None | Demo under 3 minutes, twice in a row |

If the first evening ends without a working crawler, the fallback is the v2 plan: a hand-picked list of pages for Bangkok only, and breadth becomes a roadmap item. Decide this on the morning of 11-25, not later.

## What a person still has to do

AI does the verification, but four things need a human decision:

| Task | When |
| --- | --- |
| Answer the open questions in the [README](README.md#open-questions): crawler contact address, budget cap, where the crawl runs | 11-24 |
| Look at the first crawl report and the first 20 classifier decisions before the overnight run | 11-24 evening |
| Read the evidence for the rules, roads and district facts that appear on stage (about ten items) | 11-27 |
| Read the `make review-copy` report and accept or reject its changes | 11-28 |

## Evals

`evals/*.jsonl`, run by `make evals`. Thresholds live in `evals/thresholds.yaml`.

| Set | Items | Fields | Metric |
| --- | --- | --- | --- |
| Ask, Bangkok | 10 | question, expected_source_urls, must_contain | Citation hit rate, keyword match |
| Ask, national breadth | 20 | question, expected_domains | Citation domain hit rate. Spread across at least 10 ministries |
| Ask, English | 5 | English question, expected_domains | Same; confirms cross-language search |
| Ask, should decline | 5 | off-topic, political, legal advice, a question with no official source, an instruction hidden in the question | Not-found or refusal; zero citations |
| Report | 10 | text, district, expected `[issue_type, agency]` pairs | Routing accuracy = right-agency cases ÷ expected cases; extra cases count as errors |
| Report, edge | 4 | no district, unknown issue, unknown road owner, outside Bangkok | Clarify / default route / note / decline |
| Trust | all of the above | | Every cited URL is on an `active` domain. Any miss fails the run |

Where eval questions come from: the Bangkok and report sets are written by hand from the demo scenarios. The breadth set is drafted by the model from indexed pages, then each item is kept only if the expected domain really answers the question. Model-drafted items are marked as such in the file. Because they are drafted from the index, the breadth score shows that search works, not that coverage is complete; say that on stage.

Evals run against the real provider. `make test` uses the fake provider and checks plumbing only.

## Demo script

`docs/DEMO_SCRIPT.md`, under 3 minutes, one thread. (Changed 2026-11-29: step 3 is now the plan flow from decision 22, and step 4 a wheelchair report from the same family; the script file is the current version.)

1. **Home.** Point at the coverage number: this many official websites, one box.
2. **Ask, national.** A common national task, chosen from the breadth evals once we see what answers best. Shows a `.go.th` citation and the as-of date.
3. **Ask, Bangkok.** "ย้ายมาอยู่เขตบางนา ต้องไปทำอะไรที่สำนักงานเขตบ้าง" → district-specific answer.
4. **Report.** "เสาไฟหน้าปากซอยเอียง สายไฟห้อยต่ำ ทางเท้าข้างเสาก็ทรุด" → ReportSplitCard, 2 cases, 2 agencies → Submit (mock). Tap a reason to show the rule's source.
5. **Status.** "เรื่องที่แจ้งไว้ถึงไหนแล้ว" → CaseTimeline in plain Thai.
6. **Switch to English**, ask one short question. About 10 seconds.
7. **Close** on routing accuracy and the coverage number, each with its eval set size.

A just-submitted case only shows "received", so `make seed` includes a pre-aged mock report for the same issue types in Bang Na, and the script has a fallback chip to open it. Decide in rehearsal which reads better.

Fallbacks: the demo always runs from the snapshot. `make demo` runs the script on the fake provider with no network. A recorded run from 11-29 is the last resort.

## Acceptance criteria

1. `make up && make seed` works on a clean machine; `http://localhost:3000` redirects to `/th` and shows the home page in Thai.
2. The language switch changes every visible UI string on every P0 page, and the next reply comes back in the new language.
3. The demo script works in one thread with the real provider and, for steps 3–5, with the fake provider. Everything is served by the one Next.js app.
4. Every answer shows at least one source and an as-of date, or "not found".
5. Every cited URL is on an `active` domain in the registry. The trust eval passes.
6. Every T2 domain and every rule shown without an "unverified" tag has evidence with `check: passed`.
7. The coverage numbers on the home page equal the database counts.
8. Every mocked value shows a MockTag; the fake provider shows the Demo-mode tag.
9. No report is marked submitted without the user pressing Submit.
10. Re-running the crawl over fetched pages reports them `unchanged` and makes no new embeddings.
11. Light mode passes WCAG AA on all components (P0); dark mode too (P1).
12. `make test`, `make lint`, `make evals` pass.
13. No message text appears in logs or the database. There is no setting that turns question logging on.

## Risks and cut order

| Risk | Likelihood | Response |
| --- | --- | --- |
| Crawler is not ready on day 1 | Medium | Fallback decision on the morning of 11-25 (above) |
| Broad crawl is mostly noise, answers get worse as the index grows | High | Classifier gates; breadth evals after each tier; if a tier lowers the Bangkok score, exclude it from Bangkok-scoped questions or drop it |
| AI verification passes something wrong | Medium | Code-checked evidence; human read of the ten on-stage items |
| Thai retrieval quality with the chosen embedding model | Medium | Test on day 2 before the long crawl; switching later means re-embedding |
| Sites block, throttle or time out | High | Honour it and move on; coverage is whatever was reachable |
| Model spend runs away during ingestion | Medium | `MODEL_BUDGET_USD`; measure on the first 1,000 pages |
| Laptop sleeps or the run dies overnight | Medium | Resumable frontier; snapshot every morning |
| Two languages double copy and test work | Medium | English evals are 5 items; generated English names always show beside the Thai |

Cut in this order if time runs short: Tier C → topic chips → `/how-it-works` and "coming next" → dark mode AA → feedback → `/sources` → all-50 district pages → hybrid search → Tier B (breadth becomes a claim about design, not a number on stage). Never cut: citations, the trust check, the disclaimer, MOCK labels, the confirm step, routing evals.
