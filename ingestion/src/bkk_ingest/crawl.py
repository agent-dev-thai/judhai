"""`bkk-ingest crawl`: one tier, resumable, polite, bounded by time, pages and model spend.

The frontier is the `pages` table. Each domain is crawled by one worker at a time (the fetcher also
serialises requests per domain); up to CRAWL_CONCURRENCY domains run in parallel.
"""

import asyncio
import logging
import time
from dataclasses import dataclass, replace
from datetime import UTC, datetime, timedelta
from typing import Any

from bkk_core.config import get_settings
from bkk_core.trust import host_of
from psycopg_pool import PoolTimeout

from . import settings as S
from . import sitemap, store
from .districts import queue_boost
from .pipeline import Context, Page, Tally, process
from .urls import canonicalise, url_filter_reason, url_priority

log = logging.getLogger(__name__)

RECHECK_AFTER = timedelta(hours=20)  # a page checked more recently than this is not fetched again
NEVER_CHECKED_BEFORE = datetime(2000, 1, 1, tzinfo=UTC)  # no page was checked before this: nothing is due


@dataclass
class Limits:
    tier: str
    deadline: float  # time.monotonic() value
    max_pages: int | None  # this run
    max_total_pages: int  # whole index
    budget_usd: float
    only: frozenset[str] = frozenset()  # crawl just these domains of the tier (empty: all of them)
    new_only: bool = False  # take queued pages only; do not spend the run re-checking pages already fetched
    service_only: bool = False  # take only queued pages that look like service pages (store.SERVICE_ONLY)


class Stop:
    """Shared stop decision for all workers."""

    def __init__(self, limits: Limits, ctx: Context, total_at_start: int) -> None:
        self.limits, self.ctx = limits, ctx
        self.total_at_start = total_at_start
        self.processed = 0
        self.reason: str | None = None

    def spend(self) -> float:
        return self.ctx.llm.meter.usd + self.ctx.embedder.meter.usd

    def check(self) -> bool:
        if self.reason:
            return True
        if time.monotonic() >= self.limits.deadline:
            self.reason = "time budget reached"
        elif self.limits.max_pages is not None and self.processed >= self.limits.max_pages:
            self.reason = f"--max-pages {self.limits.max_pages} reached"
        elif self.total_at_start + self.processed >= self.limits.max_total_pages:
            self.reason = f"MAX_TOTAL_PAGES {self.limits.max_total_pages} reached"
        elif self.spend() >= self.limits.budget_usd:
            self.reason = f"MODEL_BUDGET_USD {self.limits.budget_usd} reached"
        elif self.ctx.tally.provider_errors >= S.PROVIDER_ERRORS_BEFORE_STOP:
            self.reason = f"{S.PROVIDER_ERRORS_BEFORE_STOP} model errors in a row"
        return self.reason is not None

    def take(self) -> bool:
        """Reserve one page slot. False when the run must stop."""
        if self.check():
            return False
        self.processed += 1
        return True


async def _seed_frontier(ctx: Context, domain: dict[str, Any], tier_limits: S.TierLimits) -> None:
    """First visit to a domain: home page plus its sitemap URLs (depth 1), all inside the domain."""
    name = domain["domain"]
    async with ctx.connection() as conn:
        # Seed entry URLs first (idempotent): public pages on a host whose home page is unusable.
        entries = [u for u in ctx.overrides.get(name, {}).get("entry_urls", []) if host_of(u) == name]
        await store.enqueue(conn, name, entries, 1, "seed", None, lambda url: queue_boost(url, ctx.overrides))
        if await store.is_seeded(conn, name) or ctx.overrides.get(name, {}).get("allow_paths"):
            return  # a path-limited host starts from its entry pages only: no home page, no sitemap
    # One extra request per domain: find the working home page (and read robots.txt, which lists sitemaps).
    home = await _home_url(ctx, name) or f"https://{name}/"
    found = await sitemap.discover(ctx.fetcher, home, lambda url: host_of(url) == name)
    urls = []
    for raw in found:
        url = canonicalise(raw, home, ctx.filters.drop_query_params)
        if url and host_of(url) == name and url_filter_reason(url, ctx.filters) is None:
            urls.append(url)
    async with ctx.connection() as conn:
        await store.enqueue(conn, name, [home], 0, None)
        if urls and tier_limits.max_depth >= 1:
            # A sitemap can list thousands of posts: keep the likely service pages, not the first N alphabetically.
            best = sorted(urls, key=lambda u: -url_priority(u))[: tier_limits.max_pages * 2]
            await store.enqueue(conn, name, best, 1, "sitemap")


async def _home_url(ctx: Context, domain: str) -> str | None:
    """The working home page: try https://www.<d>/ and https://<d>/ (only same-domain redirects)."""
    for candidate in (f"https://www.{domain}/", f"https://{domain}/"):
        fetched = await ctx.fetcher.fetch(candidate)
        if fetched.outcome in ("ok", "not_modified"):
            return fetched.final_url if host_of(fetched.final_url) == domain else candidate
        if ctx.fetcher.gave_up(domain):
            return None
    return None


async def crawl_domain(ctx: Context, domain: dict[str, Any], stop: Stop, tier_limits: S.TierLimits) -> None:
    name = domain["domain"]
    cap = ctx.overrides.get(name, {}).get("max_pages")
    if cap:
        tier_limits = replace(tier_limits, max_pages=cap)  # seeds.yaml override for path-hosted portals
    try:
        await _seed_frontier(ctx, domain, tier_limits)
        # Re-checks are served before new pages. A run aimed at new content skips them: a site with
        # thousands of fetched pages would otherwise spend the whole run confirming they have not changed.
        since = NEVER_CHECKED_BEFORE if stop.limits.new_only else datetime.now(UTC) - RECHECK_AFTER
        while not stop.check():
            if ctx.registry.get(name, {}).get("status") == "flagged":
                break
            if name in ctx.backed_off:
                break
            reason = ctx.fetcher.gave_up(name)
            if reason:
                ctx.tally.gave_up[name] = reason
                break
            try:
                async with ctx.connection() as conn:
                    used = await store.pages_used(conn, name)
                    batch = await store.next_pages(
                        conn,
                        name,
                        since,
                        allow_new=used < tier_limits.max_pages,
                        min_priority=store.SERVICE_ONLY if stop.limits.service_only else None,
                    )
            except PoolTimeout:
                # The database is busy. Wait and ask again; never let this end the whole run.
                log.warning("no database connection for %s; retrying", name)
                ctx.tally.failures["db_busy"] += 1
                await asyncio.sleep(10)
                continue
            if not batch:
                break
            for row in batch:
                if row["status"] == "queued" and used >= tier_limits.max_pages:
                    continue
                if not stop.take():
                    break
                if row["status"] == "queued":
                    used += 1
                page = Page(
                    url=row["url"],
                    domain=name,
                    depth=row["depth"],
                    status=row["status"],
                    kind=row["kind"],
                    etag=row["etag"],
                    last_modified=row["last_modified"],
                    scope=domain["scope"],
                    agency_id=domain.get("agency_id"),
                    max_depth=tier_limits.max_depth,
                )
                try:
                    await process(ctx, page)
                except store.EmbeddingModelMismatch:
                    raise
                except Exception:  # one bad page must not stop the night's run
                    log.exception("page failed: %s", page.url)
                    ctx.tally.failed += 1
                    ctx.tally.failures["internal_error"] += 1
                    try:
                        async with ctx.connection() as conn:
                            await store.mark_page(conn, page.url, "failed", "internal_error", failed=True)
                    except Exception:
                        log.warning("could not record the failure of %s", page.url)
                if (
                    name in ctx.backed_off
                    or ctx.fetcher.gave_up(name)
                    or ctx.registry.get(name, {}).get("status") == "flagged"
                ):
                    break
    finally:
        try:
            async with ctx.connection() as conn:
                await store.finish_domain(conn, name, ctx.fetcher.robots_ok(name))
        except Exception:
            log.warning("could not record the end of the crawl for %s", name)


def _wanted(domains: list[dict[str, Any]], limits: Limits) -> list[dict[str, Any]]:
    return [d for d in domains if d["domain"] in limits.only] if limits.only else domains


async def run(ctx: Context, limits: Limits) -> tuple[Stop, list[str]]:
    settings = get_settings()
    tier_limits = S.TIERS[limits.tier]
    async with ctx.connection() as conn:
        await store.check_embedding_model(conn, ctx.model)  # refuse before fetching anything
        domains = _wanted(await store.domains_for_tier(conn, limits.tier), limits)
        total = await store.pages_used(conn)
        ctx.registry.update(await store.active_domains(conn))
    stop = Stop(limits, ctx, total)
    gate = asyncio.Semaphore(max(1, settings.crawl_concurrency))

    async def worker(domain: dict[str, Any]) -> None:
        if stop.check():
            return
        async with gate:
            if stop.check():
                return
            await crawl_domain(ctx, domain, stop, tier_limits)

    # Domains found during the run that belong to this tier (BMA subdomains in tier A) are crawled in
    # the same run: keep picking up new ones until none are left or a limit stops the run.
    started: set[str] = set()
    tasks: list[asyncio.Task[None]] = []
    try:
        while not stop.check():
            fresh = [d for d in domains if d["domain"] not in started]
            if not fresh:
                pending = [t for t in tasks if not t.done()]
                if not pending:
                    break
                await asyncio.wait(pending, return_when=asyncio.FIRST_COMPLETED)
                async with ctx.connection() as conn:
                    domains = _wanted(await store.domains_for_tier(conn, limits.tier), limits)
                continue
            for d in fresh:
                started.add(d["domain"])
                tasks.append(asyncio.create_task(worker(d)))
        # A worker that fails takes only its own domain with it; the others finish and the run reports.
        for name, outcome in zip(sorted(started), await asyncio.gather(*tasks, return_exceptions=True), strict=False):
            if isinstance(outcome, Exception):
                log.error("a domain worker stopped early (%s): %s", type(outcome).__name__, str(outcome)[:200])
                ctx.tally.failures["worker_stopped"] += 1
                del name
    except BaseException:
        for task in tasks:
            task.cancel()
        await asyncio.gather(*tasks, return_exceptions=True)
        raise
    return stop, sorted(started)


def tally_line(tally: Tally) -> str:
    return (
        f"fetched {tally.fetched}, indexed {tally.indexed} ({tally.chunks} chunks), unchanged {tally.unchanged}, "
        f"skipped {sum(tally.skipped.values())}, failed {tally.failed}, removed {tally.removed}"
    )
