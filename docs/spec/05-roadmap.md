# 05 — Roadmap

Direction, not commitment. The demo already indexes nationally; what comes after is depth, freshness and real integrations.

## Stages

| Stage | Goal | Main work | Proof it worked |
| --- | --- | --- | --- |
| 0. Hackathon demo (2026-11-30) | Show one box over official Thai government sites, and report routing in Bangkok | This spec | Coverage count, routing accuracy, a 3-minute demo |
| 1. Fresh and complete index | Answers stay correct without anyone watching | Scheduled re-crawl with change detection; staleness alerts; OCR for scanned PDFs; every `.go.th` host discovered and classified; a review queue for `needs_review` items | Share of answers citing a page fetched in the last 30 days |
| 2. Bangkok pilot | Real residents; reports are real | Agreement with the BMA and the Traffy Fondue team on submitting reports and reading statuses; real ETA statistics; road-owner data from an authoritative map source; privacy review; hosting | Share of reports reaching the right agency first time |
| 3. Reports beyond Bangkok | Routing works in a second city | Generalise the jurisdiction model (below); one partner province or municipality | Days of work to onboard a new area |
| 4. Tasks, not only answers | Follow a case, start an application, find the nearest office | Deep links into agency e-services; location-aware office lookup; optional sign-in through the national digital ID | Tasks completed without leaving the thread |

## "Coming next" cards for the home page

Short versions of the stages above, shown as america.gov shows its roadmap: reports sent for real, more cities, live case tracking, nearest office by location. Each card says "planned", not a date.

## What has to generalise

- **Jurisdiction model.** Bangkok is a special administrative area with districts. Elsewhere the structure is province → district → local administrative organisation (municipality, subdistrict organisation, provincial organisation), beside national agencies and state enterprises. Rules need an "area" dimension. Keep them as data with evidence on every line.
- **Verification at scale.** Machine-checked evidence removes most manual work but leaves a `needs_review` queue. Past the demo that queue needs an owner and a small review tool. Longer term, agencies confirm their own entries.
- **Reporting channels.** Each area may use a different complaint system. The `channel` field on a case is where that plugs in. Route into the systems that exist; do not build a parallel one.
- **Languages.** Message files and `name_th` / `name_en` fields extend to other languages used by residents and migrant workers if there is demand.

## Things to settle before stage 2

- **Standing.** The project is unofficial. A pilot needs either a formal relationship with the agencies or very clear positioning as an independent guide. This affects the name, the domain and the disclaimer.
- **Crawling at scale.** A hackathon crawl of public pages at a polite rate is one thing; a permanent national crawler should be announced to the agencies and offer an opt-out.
- **Privacy.** Real reports contain locations and sometimes photos of people. Get a proper PDPA review before collecting anything; "store nothing" will not survive real case tracking.
- **Liability for wrong answers.** Cite-or-decline reduces the risk but does not remove it. Stale content needs an owner and an alert.
- **Data access.** Confirm which Traffy Fondue and agency data may be used and on what terms. Until then ETA figures stay MOCK.
- **Funding and ownership.** Who runs it after the hackathon.
