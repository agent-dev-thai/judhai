"""One page through the pipeline: fetch → extract → cheap rules → hash → classify → chunk → embed → write.

See docs/spec/06-index-and-trust.md § Pipeline and docs/reference/build-prompt-v2.md §8 steps 2–8.
"""

import hashlib
import logging
import re
from collections import Counter
from collections.abc import Callable
from dataclasses import dataclass, field
from typing import Any

from bkk_core.db import Conn
from bkk_core.llm import BadOutputError, EmbeddingProvider, LLMProvider, ProviderError
from bkk_core.thai import normalise
from bkk_core.trust import host_of, is_gov_suffix

from . import classify as C
from . import settings as S
from . import store
from .chunking import chunk_sections
from .districts import district_of_url, queue_boost
from .extract import Extracted, Link, extract_html, extract_pdf, split_name
from .fetcher import Fetched, Fetcher
from .settings import Filters
from .urls import is_under, path_allowed, unwrap_redirector, url_filter_reason

log = logging.getLogger(__name__)

BMA_DOMAIN = "bangkok.go.th"
_IP_HOST = re.compile(r"^(\d{1,3}\.){3}\d{1,3}(:\d+)?$|^\[")


@dataclass
class Tally:
    """What happened in one run, for the report."""

    fetched: int = 0  # HTTP requests for pages that got any answer
    indexed: int = 0  # new or changed documents written
    unchanged: int = 0  # 304 or same hash: no new embeddings
    removed: int = 0  # 404/410
    failed: int = 0
    chunks: int = 0
    scanned_pdfs: int = 0
    skipped: Counter[str] = field(default_factory=Counter)
    failures: Counter[str] = field(default_factory=Counter)
    new_domains: list[str] = field(default_factory=list)
    new_candidates: list[str] = field(default_factory=list)
    flagged: list[str] = field(default_factory=list)
    gave_up: dict[str, str] = field(default_factory=dict)
    welcome_pages: list[str] = field(default_factory=list)  # domains where a welcome page was clicked through
    provider_errors: int = 0
    examples: list[tuple[str, str, str]] = field(default_factory=list)  # (url, kind, result)


@dataclass
class Context:
    fetcher: Fetcher
    llm: LLMProvider
    embedder: EmbeddingProvider
    model: store.EmbeddingModel
    filters: Filters
    topics: dict[str, tuple[str, ...]]
    tally: Tally
    connection: Callable[[], Any]  # bkk_core.db.connection
    registry: dict[str, dict[str, Any]]  # domain -> row, kept in memory for link triage
    overrides: dict[str, dict[str, Any]] = field(default_factory=dict)  # per-domain seeds.yaml settings
    entered: set[str] = field(default_factory=set)  # domains whose welcome page was clicked through this run
    short_streak: dict[str, list[tuple[str, str]]] = field(default_factory=dict)  # domain -> [(digest, url)]
    backed_off: dict[str, str] = field(default_factory=dict)  # domain -> why the run stopped asking it


@dataclass
class Page:
    url: str
    domain: str
    depth: int
    status: str
    kind: str | None
    etag: str | None
    last_modified: str | None
    scope: str
    agency_id: str | None
    max_depth: int


def content_hash(text: str) -> str:
    return hashlib.sha256(normalise(text).encode("utf-8")).hexdigest()


MAX_EXAMPLES = 500

# A welcome (splash) page shown to first-time visitors: almost no text and an "enter the website" link.
_ENTER_LINK = re.compile(r"เข้าสู่เว็บไซต์|เข้าสู่หน้าหลัก|เข้าสู่เว็บ|enter\s+(the\s+)?(web\s*)?site|skip\s+intro", re.I)


# A site that is limiting a client often answers every URL with one short page ("too many requests",
# a challenge, a blank shell) and status 200. Each looks like an ordinary too-short page; the same one
# many times in a row does not. The run then stops asking that site and leaves the pages queued.
SAME_SHORT_PAGES_BEFORE_BACKING_OFF = 8


def same_short_page_again(ctx: "Context", page: "Page", text: str, size: int) -> list[str] | None:
    """Note a too-short page. Returns the URLs of the streak when it is long enough to back off."""
    digest = hashlib.sha256((text or f"<{size} bytes>").encode()).hexdigest()
    streak = ctx.short_streak.setdefault(page.domain, [])
    if streak and streak[-1][0] != digest:
        streak.clear()
    streak.append((digest, page.url))
    return [url for _, url in streak] if len(streak) >= SAME_SHORT_PAGES_BEFORE_BACKING_OFF else None


def welcome_link(ctx: "Context", page: "Page", links: list[Link]) -> str | None:
    """The same-domain "enter the website" link on a welcome page, if there is one."""
    for link in links:
        if (
            _ENTER_LINK.search(link.text or "")
            and host_of(link.url) == page.domain
            and url_filter_reason(link.url, ctx.filters) is None  # never a login link
        ):
            return link.url
    return None


def _example(ctx: Context, url: str, kind: str, result: str) -> None:
    if len(ctx.tally.examples) < MAX_EXAMPLES:
        ctx.tally.examples.append((url, kind, result))


async def _skip(ctx: Context, conn: Conn, page: Page, reason: str, fetched: Fetched | None = None) -> None:
    ctx.tally.skipped[reason] += 1
    await store.mark_page(
        conn,
        page.url,
        "skipped",
        reason,
        content_type=fetched.content_type if fetched else None,
        etag=fetched.etag if fetched else None,
        last_modified=fetched.last_modified if fetched else None,
    )
    _example(ctx, page.url, reason, "skipped")


async def triage_links(ctx: Context, conn: Conn, page: Page, links: list[Link]) -> None:
    """In-domain links join the frontier; other `.go.th` hosts join the registry as tier C;
    any other host goes to the T2 candidate queue. A link to another ACTIVE registry domain is queued in
    that domain's own frontier (depth 1), so path-hosted sites such as district offices are reachable from
    the pages that link to them. Nothing outside the page's own domain is fetched here."""
    same: list[str] = []
    texts: dict[str, str] = {}
    cross: dict[str, list[str]] = {}
    for raw in links:
        link = Link(unwrap_redirector(raw.url), raw.text)
        host = host_of(link.url)
        if not host:
            continue
        if not path_allowed(link.url, ctx.overrides):
            continue
        if host == page.domain:
            if page.depth + 1 <= page.max_depth and url_filter_reason(link.url, ctx.filters) is None:
                same.append(link.url)
                texts[link.url] = link.text or ""
            continue
        if host in ctx.registry:
            if ctx.registry[host].get("status") == "active" and url_filter_reason(link.url, ctx.filters) is None:
                cross.setdefault(host, []).append(link.url)
            continue
        if is_gov_suffix(host):
            bma = is_under(host, BMA_DOMAIN)
            scope = "bangkok" if bma else "national"
            # Spec 06 crawl tiers: BMA departments and district offices are tier A; other new hosts tier C.
            crawl_tier = "A" if bma else "C"
            if await store.add_discovered_gov_domain(conn, host, scope, crawl_tier):
                ctx.tally.new_domains.append(f"{host} (tier {crawl_tier})")
                ctx.registry[host] = {"domain": host, "tier": "T1", "status": "active", "scope": scope}
                if url_filter_reason(link.url, ctx.filters) is None:
                    cross.setdefault(host, []).append(link.url)
            else:
                # Already in the database but not in memory: status unknown here, so do not queue into it.
                ctx.registry[host] = {"domain": host, "tier": "T1", "status": "known", "scope": scope}
        elif _IP_HOST.match(host):
            continue  # a bare IP address is never an agency's own website
        elif not any(is_under(host, h) for h in ctx.filters.never_candidate_hosts):
            if await store.queue_candidate(conn, host, page.url, link.text):
                ctx.tally.new_candidates.append(host)
            ctx.registry[host] = {"domain": host, "tier": "T2", "status": "queued", "scope": page.scope}

    def boost(url: str) -> int:
        return queue_boost(url, ctx.overrides)

    await store.enqueue(conn, page.domain, same, page.depth + 1, page.url, texts, boost)
    for host, urls in cross.items():
        await store.enqueue(conn, host, urls, 1, page.url, None, boost)


_NOT_A_TITLE = re.compile(r"\.(pdf|docx?|xlsx?|pptx?)$|^microsoft word\b|^untitled\b", re.I)


def _best_title(page_title: str, model_title: str) -> str:
    """The page's own title, unless it is a file name or an export stamp ("Microsoft Word - 5.doc")."""
    page_title = (page_title or "").strip()
    if page_title and not _NOT_A_TITLE.search(page_title):
        return page_title
    return (model_title or page_title).strip()


def search_context(language: str, title: str, summary_th: str) -> str:
    """A Thai line put in front of each chunk of a page that is not in Thai, for search only.

    People ask in Thai. An English or German page about a UK visa scored below Thai pages about visas to
    Thailand for "คนไทยจะไปเที่ยวอังกฤษ ต้องขอวีซ่าแบบไหน" (2026-11-28), so it was not used. The title and
    the classifier's one-sentence Thai summary give it the Thai words people use. The stored text is unchanged."""
    if language == "th" or not summary_th:
        return ""
    return f"{title} — {summary_th}" if title else summary_th


def embedding_input(context: str, heading_path: str, text: str) -> str:
    return "\n".join(part for part in (context, heading_path, text) if part)


async def _embed(ctx: Context, texts: list[str]) -> list[list[float]]:
    vectors: list[list[float]] = []
    for i in range(0, len(texts), S.EMBED_BATCH):
        vectors.extend(await ctx.embedder.embed(texts[i : i + S.EMBED_BATCH]))
    return vectors


async def process(ctx: Context, page: Page) -> None:
    """Fetch and process one frontier row. Never raises for a page-level problem; records it instead."""
    tally = ctx.tally
    reason = url_filter_reason(page.url, ctx.filters)
    async with ctx.connection() as conn:
        if reason:  # the filter may have changed since the URL was queued
            await _skip(ctx, conn, page, reason)
            return
    conditional = page.status == "indexed"
    fetched = await ctx.fetcher.fetch(
        page.url,
        etag=page.etag if conditional else None,
        last_modified=page.last_modified if conditional else None,
    )
    if fetched.status:
        tally.fetched += 1
    async with ctx.connection() as conn:
        await _after_fetch(ctx, conn, page, fetched)


async def _after_fetch(ctx: Context, conn: Conn, page: Page, fetched: Fetched) -> None:
    tally = ctx.tally
    outcome = fetched.outcome
    if outcome == "not_modified":
        tally.unchanged += 1
        await store.touch_page(conn, page.url)
        _example(ctx, page.url, page.kind or "-", "unchanged (304)")
        return
    if outcome == "gone":
        tally.removed += 1
        await store.remove_page(conn, page.url)
        _example(ctx, page.url, page.kind or "-", f"removed (HTTP {fetched.status})")
        return
    if outcome == "redirect_out":
        target = fetched.redirect_to or ""
        host = host_of(target)
        if host and host != page.domain:
            await triage_links(ctx, conn, page, [Link(target, "redirect")])
        await _skip(ctx, conn, page, "redirect_out", fetched)
        return
    if outcome in ("robots_disallowed", "unsupported_type", "too_large", "too_many_redirects", "redirect_refused"):
        await _skip(ctx, conn, page, outcome, fetched)
        return
    if outcome != "ok":
        # blocked, throttled, timeout, network/http errors, robots unreachable: recorded, never worked around
        tally.failed += 1
        tally.failures[fetched.reason] += 1
        await store.mark_page(conn, page.url, "failed", fetched.reason, failed=True)
        _example(ctx, page.url, fetched.reason, "failed")
        return
    if "noindex" in fetched.x_robots or "none" in fetched.x_robots:
        await _skip(ctx, conn, page, "noindex", fetched)
        return

    if fetched.media == "pdf":
        extracted = extract_pdf(fetched.body, fetched.final_url, ctx.filters.min_text_chars)
        if extracted.scanned_pdf:
            tally.scanned_pdfs += 1
            await _skip(ctx, conn, page, "scanned_pdf", fetched)
            return
        if extracted.garbled_pdf:
            await store.retire_document(conn, page.url, delete=True)
            await _skip(ctx, conn, page, "unreadable_pdf", fetched)
            return
    else:
        extracted = extract_html(fetched.body, fetched.final_url, ctx.filters.drop_query_params)
        if page.depth == 0:
            name_th, name_en = split_name(extracted.site_name or extracted.title)
            await store.fill_domain_name(conn, page.domain, name_th, name_en)

    await _content(ctx, conn, page, fetched, extracted)


async def _content(ctx: Context, conn: Conn, page: Page, fetched: Fetched, extracted: Extracted) -> None:
    tally = ctx.tally
    text = normalise(extracted.text)
    follow_links = not extracted.nofollow

    if extracted.noindex:
        if follow_links:
            await triage_links(ctx, conn, page, extracted.links)
        await _skip(ctx, conn, page, "noindex", fetched)
        return

    # gate 1: cheap rules
    reason = C.cheap_rules(page.url, text, ctx.filters)
    if reason == "spam_keywords":
        await store.retire_document(conn, page.url, delete=True)
        await store.flag_domain(conn, page.domain, f"spam keywords on {page.url}")
        tally.flagged.append(page.domain)
        ctx.registry.setdefault(page.domain, {})["status"] = "flagged"
        await _skip(ctx, conn, page, reason, fetched)
        return
    if follow_links:
        await triage_links(ctx, conn, page, extracted.links)
    if reason == "short_text" and page.domain not in ctx.entered:
        # Some sites show every first-time visitor a welcome page with an "enter the website" link.
        # Follow it once per domain per run, as a visitor would, then read the page again. This is an
        # ordinary public link; login pages, robots rules and blocks are still never worked around.
        enter = welcome_link(ctx, page, extracted.links)
        if enter:
            ctx.entered.add(page.domain)
            await ctx.fetcher.fetch(enter)
            again = await ctx.fetcher.fetch(page.url)
            if again.outcome == "ok" and again.media == "html":
                ctx.tally.welcome_pages.append(page.domain)
                retry = extract_html(again.body, again.final_url, ctx.filters.drop_query_params)
                await _content(ctx, conn, page, again, retry)
                return
    if reason != "short_text":
        ctx.short_streak.pop(page.domain, None)
    else:
        repeated = same_short_page_again(ctx, page, text, len(fetched.body or b""))
        if repeated:
            why = (
                f"{len(repeated)} pages in a row came back as the same near-empty page "
                f"({text[:80]!r}); the site is probably limiting this client"
            )
            log.warning("backing off %s: %s", page.domain, why)
            ctx.backed_off[page.domain] = tally.gave_up[page.domain] = why
            await store.requeue(conn, repeated)
            return
    if reason == "short_text" and page.status == "indexed":
        # A re-check came back nearly empty (a welcome page, an outage notice). Keep the indexed document;
        # its fetch date does not move, so it turns stale instead of silently vanishing or being re-dated.
        tally.skipped["recheck_short_text_kept"] += 1
        await store.touch_page(conn, page.url)
        _example(ctx, page.url, page.kind or "-", "kept (re-check returned almost no text)")
        return
    if reason:
        await _skip(ctx, conn, page, reason, fetched)
        return

    digest = content_hash(text)
    existing = await store.existing_document(conn, page.url)
    if existing and existing["content_hash"] == digest and existing["status"] == "active":
        tally.unchanged += 1
        await store.mark_page(
            conn,
            page.url,
            "indexed",
            page.kind,
            content_type=fetched.content_type,
            etag=fetched.etag,
            last_modified=fetched.last_modified,
        )
        await store.touch_page(conn, page.url)
        _example(ctx, page.url, page.kind or "-", "unchanged (same hash)")
        return
    if await store.duplicate_of(conn, page.url, digest):
        await _skip(ctx, conn, page, "duplicate", fetched)
        return

    # gate 2: the model
    try:
        result = await C.classify(ctx.llm, page.url, extracted.title, text, ctx.topics)
    except BadOutputError as exc:
        # The provider is fine; this page's reply was unusable. Fail the page only.
        tally.failures["model_bad_output"] += 1
        log.warning("classifier gave no usable answer for %s: %s", page.url, str(exc)[:200])
        await store.mark_page(conn, page.url, "failed", "model_bad_output", failed=True)
        return
    except ProviderError as exc:
        tally.provider_errors += 1
        tally.failures["model_error"] += 1
        log.warning("classifier failed for %s: %s", page.url, str(exc)[:200])
        await store.mark_page(conn, page.url, "failed", "model_error", failed=True)
        return
    tally.provider_errors = 0

    if result.kind == "spam":
        # One model verdict drops the page. The whole domain is flagged only when several pages agree:
        # a single template or placeholder page must not remove an agency from the index.
        await store.retire_document(conn, page.url, delete=True)
        await _skip(ctx, conn, page, "spam", fetched)
        if await store.count_pages_of_kind(conn, page.domain, "spam") >= S.SPAM_PAGES_BEFORE_FLAG:
            await store.flag_domain(conn, page.domain, f"classifier: spam on {S.SPAM_PAGES_BEFORE_FLAG}+ pages")
            tally.flagged.append(page.domain)
            ctx.registry.setdefault(page.domain, {})["status"] = "flagged"
        return
    if result.kind == "personal_data_list":
        await store.retire_document(conn, page.url, delete=True)  # text is not kept
        await _skip(ctx, conn, page, "personal_data_list", fetched)
        return
    if not result.indexed:
        await store.retire_document(conn, page.url)
        await _skip(ctx, conn, page, result.kind, fetched)
        return

    chunks = chunk_sections(extracted.sections)
    if not chunks:
        await _skip(ctx, conn, page, "no_chunks", fetched)
        return
    try:
        context = search_context(result.language, _best_title(extracted.title, result.title), result.summary_th)
        vectors = await _embed(ctx, [embedding_input(context, c.heading_path, c.text) for c in chunks])
    except ProviderError as exc:
        tally.provider_errors += 1
        tally.failures["embedding_error"] += 1
        log.warning("embedding failed for %s: %s", page.url, str(exc)[:200])
        await store.mark_page(conn, page.url, "failed", "embedding_error", failed=True)
        return
    doc = store.DocumentRow(
        page_url=page.url,
        domain=page.domain,
        canonical_url=fetched.final_url,
        title=_best_title(extracted.title, result.title)[:300],
        content_hash=digest,
        agency_id=page.agency_id,
        # A page inside a district office's section of the portal belongs to that district, whatever it says.
        district=(district_of_url(page.url) or result.district) if page.scope == "bangkok" else None,
        scope=page.scope,
        kind=result.kind,
        topics=result.topics,
        summary_th=result.summary_th,
        language=result.language,
    )
    await store.write_document(
        conn,
        doc,
        chunks,
        vectors,
        ctx.model,
        content_type=fetched.content_type,
        search_context=context,
        etag=fetched.etag,
        last_modified=fetched.last_modified,
    )
    tally.indexed += 1
    tally.chunks += len(chunks)
    _example(ctx, page.url, result.kind, f"indexed ({len(chunks)} chunks)")
