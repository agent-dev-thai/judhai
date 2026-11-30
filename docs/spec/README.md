# bkk-all-in-one — spec

Status: draft v0.3 · 2026-11-24 · demo day 2026-11-30

This spec turns [build prompt v2](../reference/build-prompt-v2.md) into a buildable plan. Where the two differ, this spec wins. The design system ("แจ้งครั้งเดียว") is the source for colours and the font; a copy of its tokens is in [`../reference/ci/`](../reference/ci/).

## Contents

| File | What it answers |
| --- | --- |
| [01-product.md](01-product.md) | What we are building, for whom, and what is in or out |
| [02-ux.md](02-ux.md) | Routes, pages, the four chat flows, language switching, UI copy, design-system gaps |
| [03-api-data.md](03-api-data.md) | Endpoints, stream events, model providers, data files, env vars |
| [04-build-plan.md](04-build-plan.md) | Day-by-day phases, evals, demo script, acceptance criteria, cut order |
| [05-roadmap.md](05-roadmap.md) | What comes after the demo |
| [06-index-and-trust.md](06-index-and-trust.md) | Which sites count as official, how AI verifies them, crawling, indexing, search |
| [07-frontend-reference.md](07-frontend-reference.md) | What we take from open-source chat UIs: shadcn components, theme mapping, chat stream protocol, folder structure |

## Decisions

| # | Decision | Date |
| --- | --- | --- |
| 1 | The reference product is [america.gov](https://america.gov/): one box where you describe what you need and get an answer sourced only from official government websites. Ours is the same idea for Thailand, with Bangkok covered most deeply. | 2026-11-24 |
| 2 | Spec in English, in this repo. The UI switches between Thai and English; Thai is the default. | 2026-11-24 |
| 3 | Index as widely as we can: national government sites, with Bangkok first and deepest. Breadth is part of the pitch. | 2026-11-24 |
| 4 | A site is official if its domain is `.go.th`, or if AI finds evidence on a `.go.th` page that it is an agency's site. Code re-checks the evidence. No human allowlist. | 2026-11-24 |
| 5 | AI also researches jurisdiction rules, district data and English names, and reviews the Thai and English copy. Every AI-verified value keeps its evidence. | 2026-11-24 |
| 6 | Route reports to as many agencies as the evidence supports, not a fixed five. | 2026-11-24 |
| 7 | Demo spec plus a short roadmap. | 2026-11-24 |
| 8 | Models are called through OpenRouter or OpenAI's own API, whichever key is available; both use one shared client. The hackathon does not require Amazon Bedrock, so no Bedrock provider is built. | 2026-11-24 |
| 9 | Components are stock shadcn/ui. Only colours and the font come from the design system. | 2026-11-24 |
| 10 | Chat streaming uses the AI SDK UI message stream protocol (`useChat` on the client; first emitted by FastAPI, now by a Next.js route handler, see decision 14), following the open-source references in [07](07-frontend-reference.md). | 2026-11-24 |
| 11 | The product name on screen is "BKK AIO". "แจ้งครั้งเดียว ถึงคนที่ใช่" stays as the pitch line, and remains the title of the design-system artifact. | 2026-11-24 |
| 12 | The not-official notice is no longer shown as a banner or in the footer (owner's decision). It stays on the privacy page. This overrides the v2 rule "a visible disclaimer is on every page". The other parts of that rule stand: no government emblems, wordmarks or logos, and no `.go.th` domain. | 2026-11-25 |
| 13 | The footer is replaced by a one-time notice dialog with an OK button, to save space on every page. It carries the not-official line once. | 2026-11-25 |
| 14 | One deployable app: the API runs as Next.js route handlers under `/api` in `apps/web`. Python is used only for indexing (crawl, classify, embed), which runs locally and writes the database the app reads. This replaces the FastAPI service from v2; it is leaner for a hackathon and deploys as Vercel plus a hosted Postgres. | 2026-11-25 |
| 15 | The demo is deployed at <https://bkk-aio.vercel.app> (Vercel Hobby plus Neon, both in Singapore), with a cap of 300 answered questions per day. Indexing still runs locally and is copied up with `make push-index`. See [`../DEPLOY.md`](../DEPLOY.md). | 2026-11-25 |
| 16 | The assistant always replies in a conversational way. With official pages: a cited answer. Without: labelled general guidance from the model, not a dead-end "not found". The owner wants a chat that is useful to citizens; a strict "no source, no answer" rule left basic questions unanswered while the index is still small. Risk accepted: general guidance can be wrong, so it is labelled and can be switched off. | 2026-11-25 |
| 17 | Questions about the assistant itself ("what can you answer?"), greetings and thanks are answered by the model from a fixed fact sheet that holds the live coverage numbers, so it cannot claim more than the service does. Voice mode, demo mode and a model failure before the first text use the same facts as fixed text. A question about what Bangkok or an agency offers is an ordinary question, not a question about the assistant. (Changed 2026-11-29: the reply was first fixed text for everyone, and "what services does Bangkok have?" was routed to it and got a description of the service instead of an answer.) | 2026-11-25 |
| 18 | Every source carries a type: Thai government (`.go.th`), Thai public body or state enterprise (other domain, evidence on a `.go.th` page), foreign government (embassy, EU, foreign ministry; evidence on a `.go.th` page or a short reviewed list in `data/seeds.yaml`, read only inside its visa pages), or private provider acting for a government (never indexed without a person's approval). Thai government sources rank first; the type is sent with every citation for the UI to label, and an answer that cites a non-Thai-government source says whose information it is. See [06](06-index-and-trust.md#source-types). | 2026-11-28 |
| 19 | The chat asks the reader's age band once, at their first question (under 20, 20–39, 40–59, 60 or over, or prefer not to say), and adds a note about the reader to the answer instructions so wording suits them. The band stays in the browser's `localStorage`; the server does not store or log it. A message that describes an emergency is never held for it, and a chat opened to report a problem or track a case does not ask. A typed age is read as its band; the number is neither sent nor stored. Voice mode and LINE do not ask. Owner's request for simple personalisation; narrows rule 7 in [01](01-product.md). See [03](03-api-data.md#chat). | 2026-11-28 |
| 20 | When the index cannot answer a question (nothing matches, or the model starts a reply from its own knowledge although index pages matched), the server looks on official sites live: a web search limited to `.go.th` and active Thai public-body domains, then it fetches up to three of the pages found itself and answers from their text with ordinary citations. A page is used only if its final host passes decision 4, its robots.txt allows it and does not say `ai-input=no`, and its certificate is valid; PDFs are left to the crawler. Search snippets never reach the answer. Live pages are not stored in the index. Needs the OpenAI provider; `LIVE_BROWSE=off` turns it off. Costs about 5 to 15 s more on those questions. Owner's request for accurate answers beyond the index. See [03](03-api-data.md#live-lookup). | 2026-11-29 |
| 21 | The web chat uses all 38 answer blocks of the design kit (C01–C38). Text blocks (steps, checklist, warning, sections) are derived from the answer's own markdown; number and link cards (table, fees, deadline, form, official system, payment, guide, summary, eligibility screening) come from one fast-model call after the answer and are kept only when every number is in the answer, the cited sources or the reader's words and every link is in a cited official source. Weather and PM2.5 are real data from Open-Meteo, labelled as not a government source; city alerts only from TMD warnings that cover Bangkok. There is no public real-time queue or booking system, so the live queue, booking, consent and trip estimate are simulations, always labelled, and nothing is booked or sent. A photographed document is read by the main model once, ID and account numbers are masked, and the photo is never stored or logged (reverses the deferral of photo upload in change 11). LINE and voice mode keep their earlier blocks. Owner's request. See [03](03-api-data.md#answer-cards) and [07](07-frontend-reference.md#chat-architecture). | 2026-11-29 |
| 22 | A message that describes a life situation needing several services (a parent coming home to be cared for, a death in the family, a new baby, moving house) gets a plan, not a single answer. The assistant asks at most one short question back, only when the answer changes the plan; it starts with a fixed lead ("ขอถามก่อนวางแผน" / "Before I plan this"). It then splits the situation into up to 6 tasks, runs one search per task and shows the searches as they run, and writes one cited plan grouped by when to act, ending with a line of documents to have ready. Any planning failure falls back to the ordinary answer. Nothing is submitted and no personal data is asked for. Voice mode answers such messages as ordinary questions; LINE gets the question back as chips and the plan as text, without the searching list. Owner's request for an assistant that helps people get a job done, not only answer one question. See [02](02-ux.md#flow-d--plan). | 2026-11-29 |

## Changes from build prompt v2

| # | v2 says | This spec says | Why |
| --- | --- | --- | --- |
| 1 | 30–50 hand-picked pages; ingestion never follows links | A trust policy on domains, a resumable crawler that discovers pages inside trusted domains, and an AI page classifier. See [06](06-index-and-trust.md) | Decisions 3 and 4 |
| 2 | A team member verifies every domain, page and rule | AI proposes with evidence; code confirms the evidence is really on the page; anything that fails is tagged unverified | Decisions 4 and 5 |
| 3 | Vector search only | Hybrid search (vector + Thai keyword) with agency and district hints | A national index has many near-duplicate topics; names and form numbers need exact matches |
| 4 | Amazon Bedrock | `LLMProvider` with `openrouter` and `fake` implementations | Decision 8. One key for chat and embeddings; see [03](03-api-data.md#models-and-providers) |
| 5 | Thai only, no next-intl | Thai and English, `/th` and `/en` prefixes | Decision 2 |
| 6 | Five agencies with fixed tag colours | Open agency registry; the five keep their colours, all others use a neutral tag | Decision 6 |
| 7 | Root folder `bkk-one-report/` | `bkk-all-in-one/` | v2 uses both names |
| 8 | `POST /chat` with a server-side thread | Server keeps no chat history; the client sends recent turns and the current `report_id` | Matches "nothing stored past the session" |
| 9 | `POST /report` returns final cases | Draft first, then `POST /reports/{id}/submit` | The user confirms the split before anything is "sent" |
| 10 | `plain_th` | `plain` in the request locale, from templates | Two languages; deterministic |
| 11 | Photo upload, district from `lat`/`lng` | Both moved to stretch | No demo step needs them |
| 12 | Tokens, radii, shadows, type scale and a custom component list in v2 §5 | Stock shadcn/ui components. Colours and font from the design system's `tokens.json`, mapped onto shadcn's theme variables; everything else at shadcn defaults | Decision 9 |
| 13 | Optional Sao Ching Cha display font | Dropped | The design system uses IBM Plex Sans Thai only |
| 14 | Custom streamed events (`intent`, `answer`, `report_draft`, `case_status`) | The same data as AI SDK stream chunks: text, `source-url` and typed `data-*` parts | Decision 10 |

The earlier draft of this spec (v0.1) added a hand-written service directory. That is replaced by a coverage page and AI-tagged topics, because america.gov has no directory and hand-written entries do not scale to a national index.

## Open questions

| # | Question | Needed by | Default if no answer |
| --- | --- | --- | --- |
| 1 | Contact address for the crawler's User-Agent (`CRAWLER_CONTACT`). | 2026-11-24 | Blocks the first crawl |
| 2 | Is there a spending cap for model calls? A rough estimate for a 50,000-page index is in [06](06-index-and-trust.md#budget). | 2026-11-25 | Cap the crawl at 50,000 pages |
| 3 | Where does the crawl run? A laptop works but must stay on overnight for three nights. | 2026-11-24 | Laptop, with a database snapshot each morning |

## Assumptions

- america.gov is described here as fetched on 2026-11-24: a conversational assistant run by the U.S. General Services Administration that answers only from federal, state and local websites, with no account and a three-language selector.
- One builder working with Claude Code. Verification work that v2 gave to teammates is now done by AI with machine-checked evidence.
- The assistant replies in the UI language, not the language of the message.
- Dates are YYYY-MM-DD in both languages (Gregorian year).
- Privacy notes in this spec are engineering constraints, not legal advice.
