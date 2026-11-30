"""`bkk-ingest verify-domains | crawl | report`. See docs/spec/06-index-and-trust.md."""

import argparse
import asyncio
import logging
import sys
import time
from collections.abc import Sequence
from datetime import UTC, datetime
from typing import Any

from bkk_core import db
from bkk_core.config import get_settings
from bkk_core.llm import FakeEmbeddings, get_embedder, get_llm

from . import classify, crawl, store, verify
from . import settings as S
from .fetcher import Fetcher
from .pipeline import Context, Tally
from .render import Renderer
from .urls import url_filter_reason


def _login_guard(url: str) -> str | None:
    """Redirects into a login page are never followed (pages behind a login are never fetched)."""
    return "redirects to a login page" if url_filter_reason(url, S.load_filters()) == "login" else None


def _fetcher() -> Fetcher:
    # raises ConfigError when the contact is empty
    overrides = verify.seed_overrides()
    delays = {host: o["min_delay_s"] for host, o in overrides.items() if o.get("min_delay_s")}
    rendered = frozenset(host for host, o in overrides.items() if o.get("render"))
    contact = get_settings().crawler_contact
    renderer = Renderer(S.user_agent(contact)) if rendered else None  # the browser starts on first use
    return Fetcher(contact, redirect_guard=_login_guard, delays=delays, renderer=renderer, render_domains=rendered)


def _database_line() -> str:
    return f"database: {S.database_name(get_settings().database_url)}"


async def _register_foreign() -> int:
    print(_database_line())
    await db.apply_schema()
    await db.open_pool(min_size=1, max_size=2)
    async with db.connection() as conn:
        done = await verify.register_listed_foreign(conn)
    print(f"registered {len(done)} foreign government sites: {', '.join(done) or 'none'}")
    return 0


async def _verify_domains() -> int:
    settings = get_settings()
    fetcher = _fetcher()
    try:
        print(_database_line())
        await db.apply_schema()
        report = await verify.run(fetcher, get_llm(), db.connection, settings.crawl_concurrency)
        verify.print_report(report)
    finally:
        await fetcher.aclose()
        await db.close_pool()
    return 0


def _print_counts(data: dict[str, Any]) -> None:
    print("domains (crawl tier / tier / status):")
    for row in data["domains"]:
        print(f"  {row['crawl_tier']} {row['tier']} {row['status']:13} {row['n']}")
    print("T2 candidates:", ", ".join(f"{r['status']} {r['n']}" for r in data["candidates"]) or "none")
    print("pages:", ", ".join(f"{r['status']} {r['n']}" for r in data["pages"]) or "none")
    print("documents:", ", ".join(f"{r['status']} {r['n']}" for r in data["documents"]) or "none")
    print(f"chunks: {data['chunks']}")
    print("pages by result and kind (top 25):")
    for row in data["kinds"][:25]:
        print(f"  {row['status']:8} {row['kind']:24} {row['n']}")
    model = data["embedding_model"]
    print(f"embedding model in index: {model['id'] if model else '(none yet)'}")
    last = data["last_crawl"]
    if last:
        print(
            f"last crawl: tier {last.get('tier')} finished {last.get('finished_at')} "
            f"(classification {'FAKE' if last.get('fake') else 'real'})"
        )


async def _report() -> int:
    try:
        print(_database_line())
        async with db.connection() as conn:
            _print_counts(await store.counts(conn))
    finally:
        await db.close_pool()
    return 0


async def _crawl(
    tier: str,
    budget_minutes: float,
    max_pages: int | None,
    only: frozenset[str] = frozenset(),
    new_only: bool = False,
    service_only: bool = False,
) -> int:
    settings = get_settings()
    fetcher = _fetcher()
    llm, embedder = get_llm(), get_embedder()
    topics = S.load_topics()
    fake_classifier = classify.install_fake(llm, topics)
    fake_embeddings = isinstance(embedder, FakeEmbeddings)
    model = store.embedding_model(embedder.name, settings.embedding_model_id, embedder.dim)
    tally = Tally()
    ctx = Context(
        fetcher, llm, embedder, model, S.load_filters(), topics, tally, db.connection, {}, verify.seed_overrides()
    )
    started = time.monotonic()
    started_at = datetime.now(UTC)
    limits = crawl.Limits(
        tier=tier,
        deadline=started + budget_minutes * 60,
        max_pages=max_pages,
        max_total_pages=settings.max_total_pages,
        budget_usd=settings.model_budget_usd,
        only=only,
        new_only=new_only,
        service_only=service_only,
    )
    print(_database_line())
    if fake_classifier or fake_embeddings:
        print("!! LLM_PROVIDER=fake: classification is a keyword heuristic and embeddings are hashed bag-of-words.")
        print("!! Do not load this database into the demo index.")
    stop: crawl.Stop | None = None
    domains: list[str] = []
    interrupted = False
    try:
        await db.apply_schema()
        # Each domain worker holds one connection while a page is classified and embedded, which can take
        # minutes when the model is slow. Open them up front, leave headroom, and wait patiently for one:
        # a 30-second wait on a small pool is what stopped the first overnight Bangkok run.
        workers = settings.crawl_concurrency
        await db.open_pool(min_size=workers, max_size=workers * 2 + 8, wait_seconds=300.0)
        try:
            stop, domains = await crawl.run(ctx, limits)
        except store.EmbeddingModelMismatch as exc:
            print(f"refused: {exc}", file=sys.stderr)
            return 2
        except (KeyboardInterrupt, asyncio.CancelledError):
            interrupted = True
        minutes = (time.monotonic() - started) / 60
        async with db.connection() as conn:
            await store.set_meta(
                conn,
                "last_crawl",
                {
                    "tier": tier,
                    "started_at": started_at.isoformat(),
                    "finished_at": datetime.now(UTC).isoformat(),
                    "minutes": round(minutes, 1),
                    "fetched": tally.fetched,
                    "indexed": tally.indexed,
                    "fake": fake_classifier or fake_embeddings,
                    "stopped_because": "interrupted" if interrupted else (stop.reason if stop else None),
                },
            )
            data = await store.counts(conn)
            candidates = await (
                await conn.execute("select count(*) as n from domain_candidates where status = 'queued'")
            ).fetchone()
        _print_report(
            tier,
            tally,
            stop,
            domains,
            minutes,
            interrupted,
            fake_classifier,
            fake_embeddings,
            ctx.llm.meter.usd + ctx.embedder.meter.usd,
            int(candidates["n"]) if candidates else 0,
        )
        print()
        print("--- index totals ---")
        _print_counts(data)
    finally:
        await fetcher.aclose()
        await db.close_pool()
    return 130 if interrupted else 0


def _print_report(
    tier: str,
    tally: Tally,
    stop: "crawl.Stop | None",
    domains: list[str],
    minutes: float,
    interrupted: bool,
    fake_classifier: bool,
    fake_embeddings: bool,
    spend: float,
    queued_candidates: int,
) -> None:
    print()
    print(f"=== crawl report: tier {tier} ===")
    print(f"classification: {'FAKE (keyword heuristic, LLM_PROVIDER=fake)' if fake_classifier else 'model'}")
    print(f"embeddings:     {'FAKE (hashed bag-of-words)' if fake_embeddings else 'model'}")
    reason = "interrupted (Ctrl-C)" if interrupted else (stop.reason if stop and stop.reason else "frontier empty")
    print(f"stopped because: {reason}")
    rate = tally.fetched / minutes if minutes > 0 else 0.0
    print(f"time: {minutes:.1f} min, {rate:.1f} pages fetched per minute, est. model spend ${spend:.4f}")
    print(f"domains in tier: {len(domains)}")
    print(crawl.tally_line(tally))
    if tally.scanned_pdfs:
        print(f"scanned PDFs skipped (no text layer): {tally.scanned_pdfs}")
    if tally.skipped:
        print("skipped by kind or reason: " + ", ".join(f"{k} {n}" for k, n in tally.skipped.most_common()))
    if tally.failures:
        print("failed by reason: " + ", ".join(f"{k} {n}" for k, n in tally.failures.most_common()))
    if tally.gave_up:
        print("domains left alone for the rest of the run (blocked, throttled or erroring):")
        for name, why in sorted(tally.gave_up.items()):
            print(f"  {name}: {why}")
    if tally.welcome_pages:
        print(
            "welcome page clicked through (ordinary 'enter website' link): "
            + ", ".join(sorted(set(tally.welcome_pages)))
        )
    if tally.flagged:
        print("domains FLAGGED as spam: " + ", ".join(sorted(set(tally.flagged))))
    print(f"new .go.th domains found (added as T1; BMA subdomains tier A, others tier C): {len(tally.new_domains)}")
    for name in sorted(tally.new_domains)[:30]:
        print(f"  {name}")
    if len(tally.new_domains) > 30:
        print(f"  ... and {len(tally.new_domains) - 30} more")
    print(
        f"new T2 candidates this run: {len(tally.new_candidates)}; waiting for T2 verification in total: "
        f"{queued_candidates}"
    )


def main(argv: Sequence[str] | None = None) -> int:
    parser = argparse.ArgumentParser(prog="bkk-ingest", description=__doc__)
    sub = parser.add_subparsers(dest="command", required=True)
    sub.add_parser("verify-domains", help="check seeds and queued candidates; rewrite data/domains.yaml")
    p_crawl = sub.add_parser("crawl", help="crawl one tier")
    p_crawl.add_argument("--tier", required=True, choices=sorted(S.TIERS))
    p_crawl.add_argument("--budget-minutes", type=float, required=True)
    p_crawl.add_argument("--max-pages", type=int, default=None)
    p_crawl.add_argument("--only", default="", help="comma-separated domains of the tier to crawl (default: all)")
    p_crawl.add_argument("--new-only", action="store_true", help="queued pages only; skip re-checking fetched pages")
    p_crawl.add_argument("--service-only", action="store_true", help="queued pages that look like service pages only")
    sub.add_parser("report", help="print index counts without crawling")
    sub.add_parser("register-foreign", help="register the foreign government sites listed in data/seeds.yaml")
    sub.add_parser("seed", help="apply the schema and load data/domains.yaml")
    p_crawl.add_argument("-v", "--verbose", action="store_true")
    args = parser.parse_args(argv)
    logging.basicConfig(
        level=logging.INFO if getattr(args, "verbose", False) else logging.WARNING,
        format="%(asctime)s %(levelname)s %(name)s: %(message)s",
    )
    logging.getLogger("httpx").setLevel(logging.WARNING)
    logging.getLogger("trafilatura").setLevel(logging.CRITICAL)  # "discarding data" on every short page
    try:
        if args.command == "verify-domains":
            return asyncio.run(_verify_domains())
        if args.command == "register-foreign":
            return asyncio.run(_register_foreign())
        if args.command == "seed":
            from . import seed

            return asyncio.run(seed.run())
        if args.command == "crawl":
            if args.budget_minutes <= 0 or (args.max_pages is not None and args.max_pages <= 0):
                parser.error("--budget-minutes and --max-pages must be positive")
            only = frozenset(d.strip().lower().removeprefix("www.") for d in args.only.split(",") if d.strip())
            return asyncio.run(
                _crawl(args.tier, args.budget_minutes, args.max_pages, only, args.new_only, args.service_only)
            )
        return asyncio.run(_report())
    except S.ConfigError as exc:
        print(f"refused: {exc}", file=sys.stderr)
        return 2
    except KeyboardInterrupt:
        return 130


if __name__ == "__main__":
    raise SystemExit(main())
