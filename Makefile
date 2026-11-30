# bkk-all-in-one — run `make help` for the list.
COMPOSE := docker compose -f infra/docker-compose.yml
UV := uv run

.PHONY: help db up down seed web test lint evals check-models crawl crawl-night verify-domains snapshot push-index deploy

help:            ## Show targets
	@grep -E '^[a-z-]+:.*##' $(MAKEFILE_LIST) | awk -F':.*## ' '{printf "  %-16s %s\n", $$1, $$2}'

db:              ## Start Postgres only (enough for local development)
	$(COMPOSE) up -d --wait db

up:              ## Start Postgres and the web app in containers
	$(COMPOSE) --profile full up -d --build --wait

down:            ## Stop containers (data volume is kept)
	$(COMPOSE) --profile full down

seed:            ## Apply the schema and load data/ into the database
	$(UV) bkk-ingest seed

web:             ## Run the app (pages and /api) on :3000
	cd apps/web && pnpm dev

test:            ## Python and web tests (fake provider, no network; needs `make db`)
	LLM_PROVIDER=fake uv run pytest -q
	cd apps/web && pnpm test && pnpm test:server

lint:            ## Ruff, mypy, ESLint, tsc
	uv run ruff check .
	uv run mypy packages/core/src ingestion/src
	cd apps/web && pnpm lint && pnpm exec tsc --noEmit

evals:           ## Run evals against the real provider
	$(UV) python evals/run_evals.py

check-models:    ## Prove the configured key and model ids work (three tiny real calls)
	$(UV) python -m bkk_core.llm.check

verify-domains:  ## Check seeds and queued candidates; rewrite data/domains.yaml
	$(UV) bkk-ingest verify-domains

crawl:           ## Crawl one tier: make crawl TIER=A BUDGET_MINUTES=480 [MAX_PAGES=200]
	$(UV) bkk-ingest crawl --tier $(or $(TIER),A) --budget-minutes $(or $(BUDGET_MINUTES),60) $(if $(MAX_PAGES),--max-pages $(MAX_PAGES),)

crawl-night:     ## Full overnight run in the background: verify, tiers B, C, A, snapshot
	nohup caffeinate -is sh scripts/crawl-night.sh >/dev/null 2>&1 &
	@echo "started; follow with: tail -f snapshots/crawl-*.log"

snapshot:        ## Dump the database to snapshots/
	$(COMPOSE) exec -T db pg_dump -U bkk -Fc bkk > snapshots/bkk-$$(date +%Y%m%d-%H%M).dump
	@ls -lh snapshots | tail -1

push-index:      ## Copy the local index to the hosted database (REMOTE_DATABASE_URL)
	sh scripts/push-index.sh

# The project's Vercel login is kept apart from the machine's default one. Override with VERCEL_CONFIG=<dir>.
VERCEL_CONFIG ?= $(HOME)/.vercel-poomsc

deploy:          ## Deploy apps/web to production on Vercel (code only; the index is `make push-index`)
	cd apps/web && vercel deploy --prod --yes -Q "$(VERCEL_CONFIG)"
