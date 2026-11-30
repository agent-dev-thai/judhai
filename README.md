# จัดให้ (repo: bkk-all-in-one)

One ask box over official Thai government websites: describe what you need, in Thai or English, and get an answer that cites only official sources. In Bangkok it also splits a problem report between the right agencies and explains case status.

> This is a hackathon demo (AI for Bangkok Hackathon, demo day 2026-11-30). It is not an official service of any government agency. Report submission, ETAs and case data are mocked and labelled MOCK.

The full spec is in [`docs/spec/`](docs/spec/README.md). Start there.

## Status

Ask flow, sources page and indexing work end to end. Report and status flows are not built yet. See [`docs/spec/04-build-plan.md`](docs/spec/04-build-plan.md).

## Layout

| Path | What |
| --- | --- |
| `apps/web` | The app: Next.js pages and its own API under `/api` (chat stream, coverage, sources). shadcn/ui, next-intl, AI SDK |
| `ingestion` | Python indexing tools: domain registry, polite crawler, page classifier, chunking, embedding. Run locally |
| `packages/core` | Shared Python for the indexing tools: settings, database pool, trust rule, Thai tokeniser, model providers |
| `data` | Seeds and the AI-verified registry and rule files |
| `infra` | `docker-compose.yml`, `Dockerfile.web`, `schema.sql` |
| `scripts` | `crawl-night.sh`, the full overnight indexing run |
| `evals` | Eval sets and runner |
| `docs` | Spec and reference material |

The app only reads the index. Indexing writes it and runs on a developer machine, not on the app host.

## Requirements

Docker, Python 3.12 with [uv](https://docs.astral.sh/uv/), Node 22 or later with pnpm 10.

## Setup

```sh
cp .env.example .env        # set CRAWLER_CONTACT and a model key (OPENAI_API_KEY or OPENROUTER_API_KEY)
uv sync
make db                     # Postgres 16 + pgvector on localhost:5433
make seed                   # apply the schema, load data/domains.yaml
make check-models           # prove the key and model ids work
(cd apps/web && pnpm install)
make web                    # http://localhost:3000 (pages and /api)
make crawl-night            # fill the index: runs for hours in the background
```

With `LLM_PROVIDER=fake` (the default) nothing is sent to a model provider: intent uses keyword rules and answers quote the best matching source. Set `LLM_PROVIDER=openai` or `openrouter` and a key for real answers. One `.env` at the repo root serves both the app and the indexing tools.

## Common commands

`make help` lists them all.

| Command | Does |
| --- | --- |
| `make test` | Python and web tests with the fake provider (needs `make db`) |
| `make lint` | Ruff, mypy, ESLint, tsc |
| `make verify-domains` | Check seeds and queued candidates against the trust policy |
| `make crawl TIER=A BUDGET_MINUTES=480` | Crawl one tier; resumable |
| `make snapshot` | Dump the database to `snapshots/` |

## Environment variables

Documented in [`.env.example`](.env.example) and [`docs/spec/03-api-data.md`](docs/spec/03-api-data.md#environment-variables). `.env` is never committed.

## Dependency policy

Python resolution is limited to releases at least 14 days old (`exclude-newer` in `pyproject.toml`); exact versions are in `uv.lock`.
