"""SQL for the index tables in infra/schema.sql. Every function takes an open connection from bkk_core.db."""

import json
from collections.abc import Callable
from dataclasses import dataclass
from datetime import datetime
from typing import Any

from bkk_core.db import Conn
from bkk_core.thai import to_tsv_text
from pgvector import Vector

from .chunking import Chunk
from .urls import url_priority

EMBEDDING_META_KEY = "embedding_model"


class EmbeddingModelMismatch(RuntimeError):
    """The configured embedding model is not the one the stored chunks were made with."""


@dataclass(frozen=True)
class EmbeddingModel:
    id: str
    provider: str
    dim: int

    def as_json(self) -> dict[str, Any]:
        return {"id": self.id, "provider": self.provider, "dim": self.dim}


def embedding_model(provider_name: str, configured_id: str, dim: int) -> EmbeddingModel:
    """The id written to `meta`. Fake vectors get their own id so they can never pass for real ones."""
    model_id = f"fake-hashed-bow-{dim}" if provider_name == "fake" else configured_id
    return EmbeddingModel(model_id, provider_name, dim)


async def stored_embedding_model(conn: Conn) -> dict[str, Any] | None:
    row = await (await conn.execute("select value from meta where key = %s", (EMBEDDING_META_KEY,))).fetchone()
    return dict(row["value"]) if row else None


def _matches(stored: dict[str, Any], model: EmbeddingModel) -> bool:
    return stored.get("id") == model.id and int(stored.get("dim", -1)) == model.dim


async def check_embedding_model(conn: Conn, model: EmbeddingModel) -> None:
    """Raise when chunks were already written with a different model (read-only check, used at start)."""
    stored = await stored_embedding_model(conn)
    if stored is not None and not _matches(stored, model):
        raise EmbeddingModelMismatch(
            f"chunks in this database were embedded with {stored.get('id')!r} (dim {stored.get('dim')}); "
            f"the configured model is {model.id!r} (dim {model.dim}). Refusing to write. "
            "Rebuild the chunks table or point DATABASE_URL at another database."
        )


async def _claim_embedding_model(conn: Conn, model: EmbeddingModel) -> None:
    """Inside the write transaction: store the model id on first write, refuse a different one."""
    await conn.execute(
        "insert into meta (key, value) values (%s, %s) on conflict (key) do nothing",
        (EMBEDDING_META_KEY, json.dumps(model.as_json())),
    )
    row = await (
        await conn.execute("select value from meta where key = %s for update", (EMBEDDING_META_KEY,))
    ).fetchone()
    if row is None or not _matches(dict(row["value"]), model):
        await check_embedding_model(conn, model)
        raise EmbeddingModelMismatch("embedding model check failed")


# ---------- meta ----------


async def get_meta(conn: Conn, key: str) -> Any:
    row = await (await conn.execute("select value from meta where key = %s", (key,))).fetchone()
    return row["value"] if row else None


async def set_meta(conn: Conn, key: str, value: Any) -> None:
    await conn.execute(
        """insert into meta (key, value, updated_at) values (%s, %s, now())
           on conflict (key) do update set value = excluded.value, updated_at = now()""",
        (key, json.dumps(value, ensure_ascii=False, default=str)),
    )


# ---------- domains ----------


async def upsert_seed_domain(conn: Conn, entry: dict[str, Any]) -> None:
    """Write a domain verified from a seed. A `flagged` domain stays flagged: suffix rules do not clear spam."""
    await conn.execute(
        """
        insert into domains (domain, tier, source_type, status, agency_id, name_th, name_en, name_en_source, level,
                             scope, crawl_tier, evidence, verified_by, verified_at, robots_ok)
        values (%(domain)s, %(tier)s, %(source_type)s, %(status)s, %(agency_id)s, %(name_th)s, %(name_en)s,
                %(name_en_source)s, %(level)s, %(scope)s, %(crawl_tier)s, %(evidence)s, %(verified_by)s,
                %(verified_at)s, %(robots_ok)s)
        on conflict (domain) do update set
          tier = excluded.tier, source_type = excluded.source_type,
          status = case when domains.status = 'flagged' then 'flagged' else excluded.status end,
          agency_id = coalesce(domains.agency_id, excluded.agency_id),
          name_th = coalesce(excluded.name_th, domains.name_th),
          name_en = coalesce(excluded.name_en, domains.name_en),
          name_en_source = coalesce(excluded.name_en_source, domains.name_en_source),
          level = coalesce(excluded.level, domains.level),
          scope = excluded.scope, crawl_tier = excluded.crawl_tier,
          evidence = excluded.evidence, verified_by = excluded.verified_by, verified_at = excluded.verified_at,
          robots_ok = excluded.robots_ok
        """,
        {
            **entry,
            "source_type": source_type_for(entry),
            "evidence": json.dumps(entry.get("evidence") or [], ensure_ascii=False, default=str),
        },
    )


# Who runs a site (decision 18). Shown with every citation; Thai government sources rank first.
SOURCE_TYPES = ("thai_gov", "thai_public", "foreign_gov", "private")


def source_type_for(entry: dict[str, Any]) -> str:
    """A .go.th host (tier T1) is always the Thai government; others keep the type their evidence gave them."""
    if entry.get("tier") == "T1":
        return "thai_gov"
    given = entry.get("source_type")
    return given if given in SOURCE_TYPES and given != "thai_gov" else "thai_public"


async def add_discovered_gov_domain(conn: Conn, domain: str, scope: str, crawl_tier: str = "C") -> bool:
    """A new `.go.th` host found while crawling: T1 by suffix. Returns True when it was new."""
    cur = await conn.execute(
        """insert into domains (domain, tier, status, agency_id, scope, crawl_tier, verified_by, verified_at)
           values (%s, 'T1', 'active', %s, %s, %s, 'rule:gov-suffix', now())
           on conflict (domain) do nothing""",
        (domain, agency_id_for(domain), scope, crawl_tier),
    )
    return cur.rowcount == 1


def agency_id_for(domain: str) -> str:
    """A stable id derived from the host (not a name): `bora.dopa.go.th` → `bora-dopa`."""
    stem = domain.removesuffix(".go.th")
    return stem.replace(".", "-")


async def queue_candidate(conn: Conn, domain: str, found_on_url: str, link_text: str) -> bool:
    """Queue a non-`.go.th` host for T2 verification, unless it is already in the registry."""
    known = await (await conn.execute("select 1 from domains where domain = %s", (domain,))).fetchone()
    if known:
        return False
    cur = await conn.execute(
        """insert into domain_candidates (domain, found_on_url, link_text) values (%s, %s, %s)
           on conflict (domain) do update set seen_count = domain_candidates.seen_count + 1
           returning (xmax = 0) as inserted""",
        (domain, found_on_url, link_text[:200] or None),
    )
    row = await cur.fetchone()
    return bool(row and row["inserted"])


async def flag_domain(conn: Conn, domain: str, reason: str) -> None:
    await conn.execute(
        "update domains set status = 'flagged', flagged_reason = %s where domain = %s", (reason[:300], domain)
    )


async def count_pages_of_kind(conn: Conn, domain: str, kind: str) -> int:
    row = await (
        await conn.execute("select count(*) as n from pages where domain = %s and kind = %s", (domain, kind))
    ).fetchone()
    return int(row["n"]) if row else 0


async def domains_for_tier(conn: Conn, tier: str) -> list[dict[str, Any]]:
    cur = await conn.execute(
        """select domain, scope, agency_id, name_th, tier from domains
           where crawl_tier = %s and status = 'active' order by domain""",
        (tier,),
    )
    return list(await cur.fetchall())


async def active_domains(conn: Conn) -> dict[str, dict[str, Any]]:
    cur = await conn.execute("select domain, tier, status, scope, agency_id from domains")
    return {row["domain"]: dict(row) for row in await cur.fetchall()}


async def finish_domain(conn: Conn, domain: str, robots_ok: bool | None) -> None:
    await conn.execute(
        "update domains set last_crawled_at = now(), robots_ok = coalesce(%s, robots_ok) where domain = %s",
        (robots_ok, domain),
    )


async def fill_domain_name(conn: Conn, domain: str, name_th: str | None, name_en: str | None) -> None:
    """Name a domain from its own home page title, only when it has none yet."""
    if not name_th and not name_en:
        return
    await conn.execute(
        """update domains set name_th = coalesce(name_th, %s),
                              name_en = coalesce(name_en, %s),
                              name_en_source = case when name_en is null and %s::text is not null
                                                    then 'official' else name_en_source end
           where domain = %s""",
        (name_th, name_en, name_en, domain),
    )


# ---------- frontier ----------


async def enqueue(
    conn: Conn,
    domain: str,
    urls: list[str],
    depth: int,
    discovered_from: str | None,
    link_texts: dict[str, str] | None = None,
    boost: Callable[[str], int] | None = None,
) -> int:
    """Add URLs to a domain's queue. `boost` moves a URL ahead of its site's other pages (districts.queue_boost)."""
    if not urls:
        return 0
    added = 0
    async with conn.cursor() as cur:
        for url in urls:
            await cur.execute(
                # A URL already queued deeper keeps its row but takes the shallower depth (breadth-first),
                # so a home page first seen as a link from another domain still becomes depth 0.
                """insert into pages (url, domain, depth, discovered_from, priority) values (%s, %s, %s, %s, %s)
                   on conflict (url) do update set depth = least(pages.depth, excluded.depth),
                                                   priority = greatest(pages.priority, excluded.priority)
                   where pages.depth > excluded.depth or pages.priority < excluded.priority""",
                (
                    url,
                    domain,
                    depth,
                    discovered_from,
                    SERVICE_WEIGHT * url_priority(url, (link_texts or {}).get(url, "")) + (boost(url) if boost else 0),
                ),
            )
            added += cur.rowcount
    return added


# A queued page's priority is SERVICE_WEIGHT x the service-page guess (-1, 0, +1) plus its boosts (0 to 5,
# never more than SERVICE_WEIGHT - 1). The guess always decides first; boosts order pages within it. A
# service-looking page is therefore at least SERVICE_WEIGHT, and any other page below it.
SERVICE_WEIGHT = 10
SERVICE_ONLY = SERVICE_WEIGHT


async def requeue(conn: Conn, urls: list[str]) -> None:
    """Pages whose answer could not be trusted go back in the queue as if never fetched."""
    await conn.execute(
        "update pages set status = 'queued', kind = null, etag = null, last_modified = null where url = any(%s)",
        (urls,),
    )


async def pages_used(conn: Conn, domain: str | None = None) -> int:
    """Pages already fetched at least once (anything not `queued`), for one domain or all."""
    if domain is None:
        row = await (await conn.execute("select count(*) as n from pages where status <> 'queued'")).fetchone()
    else:
        row = await (
            await conn.execute("select count(*) as n from pages where domain = %s and status <> 'queued'", (domain,))
        ).fetchone()
    return int(row["n"]) if row else 0


async def is_seeded(conn: Conn, domain: str) -> bool:
    """True once the home page (depth 0) is in the frontier. Deeper rows do not count: links from other
    domains and seed entry URLs arrive at depth 1 before a domain's first visit."""
    cur = await conn.execute("select 1 from pages where domain = %s and depth = 0 limit 1", (domain,))
    return bool(await cur.fetchone())


async def next_pages(
    conn: Conn, domain: str, recheck_before: datetime, allow_new: bool, limit: int = 25, min_priority: int | None = None
) -> list[dict[str, Any]]:
    """Re-checks first (pages fetched before `recheck_before`, sent as conditional requests), then queued
    pages: likely service pages before likely news (`priority`), then breadth-first by depth.
    A stopped run resumes here: recently checked pages are not fetched again."""
    cur = await conn.execute(
        """select url, depth, status, kind, etag, last_modified from pages
           where domain = %(d)s and (
                 (status = 'queued' and %(new)s and (%(minp)s::int is null or priority >= %(minp)s::int))
              or (status in ('indexed','skipped','fetched','failed') and fail_count < 3
                  and (last_checked_at is null or last_checked_at < %(before)s)))
           order by (status = 'queued'), priority desc, depth, url
           limit %(n)s""",
        {"d": domain, "new": allow_new, "before": recheck_before, "n": limit, "minp": min_priority},
    )
    return list(await cur.fetchall())


async def mark_page(
    conn: Conn,
    url: str,
    status: str,
    kind: str | None,
    *,
    content_type: str | None = None,
    etag: str | None = None,
    last_modified: str | None = None,
    failed: bool = False,
) -> None:
    await conn.execute(
        """update pages set status = %(status)s, kind = %(kind)s,
                  content_type = coalesce(%(ct)s, content_type),
                  etag = coalesce(%(etag)s, etag), last_modified = coalesce(%(lm)s, last_modified),
                  last_checked_at = now(),
                  fail_count = case when %(failed)s then fail_count + 1 else 0 end
           where url = %(url)s""",
        {
            "status": status,
            "kind": kind,
            "ct": content_type,
            "etag": etag,
            "lm": last_modified,
            "failed": failed,
            "url": url,
        },
    )


async def touch_page(conn: Conn, url: str) -> None:
    """A re-check that found nothing new (304 or unchanged hash): only `last_checked_at` moves."""
    await conn.execute("update pages set last_checked_at = now(), fail_count = 0 where url = %s", (url,))


async def remove_page(conn: Conn, url: str) -> None:
    """404/410: the page and its document drop out of retrieval; nothing is deleted."""
    await conn.execute("update pages set status = 'removed', last_checked_at = now() where url = %s", (url,))
    await conn.execute("update documents set status = 'removed' where page_url = %s", (url,))


async def retire_document(conn: Conn, url: str, *, delete: bool = False) -> None:
    """A page that is no longer an indexed kind. `delete` (personal data) removes the text entirely."""
    if delete:
        await conn.execute("delete from documents where page_url = %s", (url,))
    else:
        await conn.execute("update documents set status = 'removed' where page_url = %s", (url,))


# ---------- documents ----------


async def existing_document(conn: Conn, url: str) -> dict[str, Any] | None:
    cur = await conn.execute("select id, content_hash, status from documents where page_url = %s", (url,))
    row = await cur.fetchone()
    return dict(row) if row else None


async def duplicate_of(conn: Conn, url: str, content_hash: str) -> str | None:
    cur = await conn.execute(
        "select page_url from documents where content_hash = %s and page_url <> %s and status = 'active' limit 1",
        (content_hash, url),
    )
    row = await cur.fetchone()
    return str(row["page_url"]) if row else None


@dataclass
class DocumentRow:
    page_url: str
    domain: str
    canonical_url: str
    title: str
    content_hash: str
    agency_id: str | None
    district: str | None
    scope: str
    kind: str
    topics: list[str]
    summary_th: str
    language: str


async def write_document(
    conn: Conn,
    doc: DocumentRow,
    chunks: list[Chunk],
    vectors: list[list[float]],
    model: EmbeddingModel,
    *,
    content_type: str | None,
    etag: str | None,
    last_modified: str | None,
    search_context: str = "",
) -> int:
    """One transaction: claim the embedding model, upsert the document, replace its chunks, mark the page.
    `search_context` (pipeline.search_context) is added to every chunk's keyword index, not to its text."""
    if len(chunks) != len(vectors) or any(len(v) != model.dim for v in vectors):
        raise ValueError("one vector of the model's dimension is needed per chunk")
    async with conn.transaction():
        await _claim_embedding_model(conn, model)
        row = await (
            await conn.execute(
                """
                insert into documents (page_url, domain, canonical_url, title, content_hash, fetched_at, status,
                                       agency_id, district, scope, kind, topics, summary_th, language)
                values (%(page_url)s, %(domain)s, %(canonical_url)s, %(title)s, %(content_hash)s, now(), 'active',
                        %(agency_id)s, %(district)s, %(scope)s, %(kind)s, %(topics)s, %(summary_th)s, %(language)s)
                on conflict (page_url) do update set
                  canonical_url = excluded.canonical_url, title = excluded.title,
                  content_hash = excluded.content_hash, fetched_at = now(), status = 'active',
                  agency_id = excluded.agency_id, district = excluded.district, scope = excluded.scope,
                  kind = excluded.kind, topics = excluded.topics, summary_th = excluded.summary_th,
                  language = excluded.language
                returning id
                """,
                doc.__dict__,
            )
        ).fetchone()
        assert row is not None
        document_id = int(row["id"])
        await conn.execute("delete from chunks where document_id = %s", (document_id,))
        async with conn.cursor() as cur:
            await cur.executemany(
                """insert into chunks (document_id, ordinal, heading_path, text, token_count, embedding, tsv)
                   values (%s, %s, %s, %s, %s, %s, to_tsvector('simple', %s))""",
                [
                    (
                        document_id,
                        c.ordinal,
                        c.heading_path or None,
                        c.text,
                        c.token_count,
                        Vector(v),
                        to_tsv_text(f"{search_context} {c.heading_path} {c.text}"),
                    )
                    for c, v in zip(chunks, vectors, strict=True)
                ],
            )
        await mark_page(
            conn, doc.page_url, "indexed", doc.kind, content_type=content_type, etag=etag, last_modified=last_modified
        )
    return document_id


# ---------- report ----------


async def counts(conn: Conn) -> dict[str, Any]:
    async def rows(sql: str) -> list[dict[str, Any]]:
        return list(await (await conn.execute(sql)).fetchall())  # type: ignore[arg-type]

    return {
        "domains": await rows(
            "select tier, status, crawl_tier, count(*) as n from domains group by 1,2,3 order by 3,1,2"
        ),
        "candidates": await rows("select status, count(*) as n from domain_candidates group by 1 order by 1"),
        "pages": await rows("select status, count(*) as n from pages group by 1 order by 1"),
        "kinds": await rows(
            "select status, coalesce(kind, '-') as kind, count(*) as n from pages where status <> 'queued' "
            "group by 1,2 order by 3 desc"
        ),
        "documents": await rows("select status, count(*) as n from documents group by 1 order by 1"),
        "chunks": (await rows("select count(*) as n from chunks"))[0]["n"],
        "embedding_model": await stored_embedding_model(conn),
        "last_crawl": await get_meta(conn, "last_crawl"),
    }
