# 01 — Product

## One line

Describe what you need from government, in Thai or English, and get a clear answer that links to the official Thai government pages it uses. When no official page in the index covers the question, the reply is general guidance from AI, labelled as such and without a source. In Bangkok it also routes a problem report to the right agencies and explains case status.

Pitch line: "แจ้งครั้งเดียว ถึงคนที่ใช่" (Report once, reach the right people).

## Reference: america.gov

[america.gov](https://america.gov/) is a single prompt box ("Describe what you need") over official U.S. government websites. Its claims are the ones we copy:

| america.gov | Ours |
| --- | --- |
| "Whatever you need from government, start here." | One ask box on the home page; no menus to learn |
| "Every answer is exclusively sourced from federal, state, and local websites." | Answers cite only domains that pass the trust policy in [06](06-index-and-trust.md) |
| "29,000 websites into one." | A real count of indexed official sites and pages, shown on the home page |
| "No account required", "No conversations kept" | No accounts; chat text is not stored or logged by our server (it is sent to an AI service to write the answer) |
| Language selector | Thai / English switch |
| "More coming" roadmap cards | A short "coming next" section |

What we add that it does not have: report routing across agencies and case status, for Bangkok.

## Problem

1. **Government information is spread over thousands of sites.** Each ministry, department, province and district office publishes its own pages and PDFs. Finding what to bring, where to go and what it costs means knowing which agency to search.
2. **In Bangkok, nobody knows who owns a street problem.** One street can involve the BMA, the electricity and water authorities, the Department of Highways and the police. Reports go to the wrong place and get forwarded.
3. **Case status is opaque.** "Forwarded" does not say who has the case or how long it usually takes.

Pitch numbers (from v2, verified 2026-03-04 by BMA): 1,229,503 Traffy Fondue reports, 81% resolved, 89,146 (7%) forwarded to other agencies. Source: [Posttoday](https://www.posttoday.com/smart-city/738864). Re-check before putting them on a slide.

## Users

| User | Needs | Flow |
| --- | --- | --- |
| Anyone in Thailand with a government task | What to do, what to bring, where, cost | Ask (national index) |
| Bangkok resident with a district-office task | The same, for their district | Ask (Bangkok index) |
| Bangkok resident with a street problem | Report once without knowing the agency | Report |
| Bangkok resident waiting on a case | Who has it and when it should be done | Status |
| Foreign resident or visitor | All of the above in English | `/en` |

## Coverage tiers

"National, Bangkok first" means three depths of indexing. Details and page budgets are in [06](06-index-and-trust.md#crawl-tiers).

| Tier | What | Depth |
| --- | --- | --- |
| A. Bangkok | BMA, its departments, the 50 district offices, and the agencies reports are routed to | Deep |
| B. National services | Ministries and departments, and the central citizen-manual portal | Service pages |
| C. Long tail | Other `.go.th` sites discovered while crawling | Shallow |

Ask works across all tiers. Report and status are Bangkok only; outside Bangkok the assistant says so and answers as a question instead.

## Principles

1. **Cite when the index has it; otherwise say so and still help.** An answer backed by official pages shows numbered citation links, its sources and "Information as of {date}" (the date is shown in the reader's language; Thai uses the Buddhist year). When no official page in the index covers the question, the assistant still replies, as general guidance from the model's own knowledge, under a visible label: "General guidance from AI: no official page in the index confirms this. Check with the agency before you act." General guidance arrives as its own typed part (`data-guidance`) and is shown in a separate labelled section, never mixed into cited text. It never presents general guidance as sourced, and gives a fee, deadline, phone number or web address only when confident. (Changed 2026-11-25, decision 16. The original rule was "no source, no answer"; `GENERAL_ANSWERS=off` restores it.) Before falling back to general guidance, the server looks for the answer on official sites live and cites those pages when it finds them (decision 20).
2. **Official sources only.** A page can be cited only if its domain is in the registry of trusted domains. News sites and private sites are never answer sources.
3. **Evidence over assertion.** Every AI-verified value (a domain, a routing rule, a district phone number) stores the URL and the quoted text that supports it, and code re-checks that the quote is on that page. Values that fail show an "unverified" tag.
4. **Not official.** No government emblems, wordmarks or logos; no `.go.th` domain for ourselves. The header shows a short "Demo, not a government service" status on every page; the first-visit notice and the privacy page say it in full (changed 2026-11-25 in the UX stabilization; decision 12 had moved it to the privacy page only).
5. **Mocks are labelled.** Anything not backed by a real integration shows a MOCK tag and `is_mock: true`.
6. **Rules decide routing, not the model.** The LLM proposes issue types; `jurisdiction.yaml` decides the agency.
7. **No personal data.** No accounts, names or phone numbers. Pages that list people's personal data are not indexed. One exception, by the reader's own choice: an age band (never an exact age), asked once at the first question with "prefer not to say" offered, remembered in the browser, sent with each question so answers can be worded for that reader, and neither stored nor logged by the server (decision 19).
8. **No political content, no legal advice.**
9. **Thai sources are authoritative.** English answers are translations and say so.

## Scope

P0 must work on demo day. P1 ships if P0 is done by 2026-11-28. P2 is a README next step.

| Feature | Priority |
| --- | --- |
| Home page: ask box, example prompts, real coverage count, three entry tiles | P0 |
| Ask flow over the Tier A and Tier B index, streamed, with citations and as-of date | P0 |
| Domain trust policy, AI verification with evidence, crawler, page classifier | P0 |
| Report flow: split, route by rules, ETA, confirm, mock submit | P0 |
| Status flow: timeline and plain-language status for mock cases | P0 |
| Thai / English switch for UI chrome and assistant replies | P0 |
| Disclaimer, privacy page, MOCK and Demo-mode tags | P0 |
| Evals: routing accuracy, citation hit rate, breadth | P0 |
| `/sources` page: searchable list of indexed sites with evidence | P1 |
| Hybrid search (keyword + vector) | P1 |
| Tier C long-tail crawl | P1 |
| District pages for all 50 districts | P1 |
| Dark mode at WCAG AA | P1 |
| Feedback on answers | P1 |
| "How it works" and "Coming next" sections | P1 |
| Topic chips generated from AI page tags | P2 |
| Reranking, photo on a report, district from GPS, OCR for scanned PDFs | P2 |

## Out of scope

Accounts, real submission to Traffy Fondue or any government system, analytics, production deployment, scheduled re-crawling, report routing outside Bangkok, languages other than Thai and English.

## Success measures for the demo

Targets are proposals; tune them after the first eval run.

| Measure | How | Proposed target |
| --- | --- | --- |
| Official sites indexed | `GET /coverage` | ≥ 300 domains, ≥ 30,000 pages |
| Routing accuracy | `make evals`, report items | ≥ 90% |
| Citation hit rate, Bangkok | `make evals`, Bangkok ask items | ≥ 80% |
| Citation domain hit rate, national | `make evals`, breadth items | ≥ 70% |
| Citations from untrusted domains | `make evals`, every item | 0 |
| Demo run time | `docs/DEMO_SCRIPT.md` | Under 3 minutes |
| Unlabelled mock values | Manual pass | 0 |
