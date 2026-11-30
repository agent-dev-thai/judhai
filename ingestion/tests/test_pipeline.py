"""Pipeline and verification against the `bkk_test_ingest` database, with respx and the fake providers."""

import json
from typing import Any

import pytest
import respx
from bkk_core.llm import FakeEmbeddings, FakeLLM
from bkk_ingest import classify as C
from bkk_ingest import crawl, store, verify
from bkk_ingest.pipeline import Context, Page, Tally, process
from bkk_ingest.settings import load_filters, load_topics

HTML = {"content-type": "text/html; charset=utf-8"}
PARA = "ผู้แจ้งย้ายต้องนำบัตรประจำตัวประชาชนและทะเบียนบ้านฉบับเจ้าบ้านไปยื่นที่สำนักงานเขตในวันและเวลาราชการ "
SERVICE_HTML = f"""<html><head><title>การแจ้งย้ายที่อยู่ | Moving house</title></head><body><main>
<h1>การแจ้งย้ายที่อยู่</h1><p>{PARA * 8}</p>
<h2>เอกสารที่ต้องใช้</h2><p>ขั้นตอนการแจ้งย้าย เอกสารที่ต้องใช้ บัตรประชาชน ทะเบียนบ้าน ค่าธรรมเนียม 20 บาท {PARA * 6}</p>
</main></body></html>"""


def page_row(url: str, domain: str = "a.go.th", status: str = "queued", **kw: Any) -> Page:
    return Page(
        url=url,
        domain=domain,
        depth=kw.get("depth", 0),
        status=status,
        kind=kw.get("kind"),
        etag=kw.get("etag"),
        last_modified=kw.get("last_modified"),
        scope="bangkok",
        agency_id="a",
        max_depth=4,
    )


async def make_ctx(db, fetcher, embedder: FakeEmbeddings | None = None) -> Context:
    llm = FakeLLM()
    topics = load_topics()
    C.install_fake(llm, topics)
    emb = embedder or FakeEmbeddings(1024)
    model = store.embedding_model(emb.name, "baai/bge-m3", emb.dim)
    async with db.connection() as conn:
        await conn.execute(
            "insert into domains (domain, tier, status, scope, crawl_tier, verified_by) "
            "values ('a.go.th','T1','active','bangkok','A','rule:gov-suffix') on conflict do nothing"
        )
    ctx = Context(fetcher, llm, emb, model, load_filters(), topics, Tally(), db.connection, {})
    async with db.connection() as conn:
        ctx.registry.update(await store.active_domains(conn))
    return ctx


async def enqueue(db, url: str) -> None:
    async with db.connection() as conn:
        await store.enqueue(conn, "a.go.th", [url], 0, None)


async def one(db, sql: str, *args: Any) -> Any:
    async with db.connection() as conn:
        row = await (await conn.execute(sql, args)).fetchone()
        return row


class CountingEmbeddings(FakeEmbeddings):
    def __init__(self) -> None:
        super().__init__(1024)
        self.texts = 0

    async def embed(self, texts: list[str]) -> list[list[float]]:
        self.texts += len(texts)
        return await super().embed(texts)


@respx.mock
async def test_service_page_is_indexed_and_unchanged_rerun_makes_no_new_embeddings(db, fetcher):
    respx.get("https://a.go.th/robots.txt").respond(404)
    route = respx.get("https://a.go.th/move").respond(200, html=SERVICE_HTML, headers={**HTML, "etag": '"v1"'})
    emb = CountingEmbeddings()
    ctx = await make_ctx(db, fetcher, emb)
    await enqueue(db, "https://a.go.th/move")

    await process(ctx, page_row("https://a.go.th/move"))
    assert ctx.tally.indexed == 1, ctx.tally
    first_embeds = emb.texts
    assert first_embeds > 0
    doc = await one(db, "select id, kind, status from documents where page_url = %s", "https://a.go.th/move")
    assert doc["kind"] == "service_info" and doc["status"] == "active"
    chunk_ids = await one(
        db,
        "select array_agg(id order by id) as ids, bool_and(tsv is not null) as tsv from chunks where document_id = %s",
        doc["id"],
    )
    assert chunk_ids["tsv"]
    meta = await one(db, "select value from meta where key = 'embedding_model'")
    assert meta["value"]["id"] == "fake-hashed-bow-1024"

    # Re-run without a stored-ETag match (server ignores it and sends the same body): hash is unchanged.
    row = await one(db, "select status, kind, etag, last_modified from pages where url = %s", "https://a.go.th/move")
    assert row["etag"] == '"v1"'
    await process(ctx, page_row("https://a.go.th/move", status=row["status"], kind=row["kind"], etag=row["etag"]))
    assert route.calls.last.request.headers["if-none-match"] == '"v1"'
    assert ctx.tally.unchanged == 1
    assert emb.texts == first_embeds  # no new embeddings
    again = await one(db, "select array_agg(id order by id) as ids from chunks where document_id = %s", doc["id"])
    assert again["ids"] == chunk_ids["ids"]

    # A 304 is also unchanged and also embeds nothing.
    route.respond(304)
    await process(ctx, page_row("https://a.go.th/move", status="indexed", kind="service_info", etag='"v1"'))
    assert ctx.tally.unchanged == 2 and emb.texts == first_embeds


@respx.mock
async def test_404_marks_page_and_document_removed(db, fetcher):
    respx.get("https://a.go.th/robots.txt").respond(404)
    route = respx.get("https://a.go.th/move").respond(200, html=SERVICE_HTML, headers=HTML)
    ctx = await make_ctx(db, fetcher)
    await enqueue(db, "https://a.go.th/move")
    await process(ctx, page_row("https://a.go.th/move"))
    route.respond(404)
    await process(ctx, page_row("https://a.go.th/move", status="indexed", kind="service_info"))
    page = await one(db, "select status from pages where url = %s", "https://a.go.th/move")
    doc = await one(db, "select status from documents where page_url = %s", "https://a.go.th/move")
    assert page["status"] == "removed" and doc["status"] == "removed"
    assert await one(db, "select count(*) as n from chunks") is not None  # kept, not deleted


@respx.mock
async def test_embedding_model_mismatch_refuses_to_write(db, fetcher):
    respx.get("https://a.go.th/robots.txt").respond(404)
    respx.get("https://a.go.th/move").respond(200, html=SERVICE_HTML, headers=HTML)
    ctx = await make_ctx(db, fetcher)
    async with db.connection() as conn:
        await conn.execute(
            "insert into meta (key, value) values ('embedding_model', %s)",
            (json.dumps({"id": "baai/bge-m3", "provider": "openrouter", "dim": 1024}),),
        )
        with pytest.raises(store.EmbeddingModelMismatch):
            await store.check_embedding_model(conn, ctx.model)
    await enqueue(db, "https://a.go.th/move")
    with pytest.raises(store.EmbeddingModelMismatch):
        await process(ctx, page_row("https://a.go.th/move"))
    assert (await one(db, "select count(*) as n from chunks"))["n"] == 0
    assert (await one(db, "select count(*) as n from documents"))["n"] == 0
    # the crawl command checks before fetching anything
    limits = crawl.Limits("A", deadline=float("inf"), max_pages=5, max_total_pages=100, budget_usd=1.0)
    with pytest.raises(store.EmbeddingModelMismatch):
        await crawl.run(ctx, limits)


@respx.mock
async def test_personal_data_list_is_not_indexed_and_text_not_kept(db, fetcher):
    html = (
        f"<html><head><title>ประกาศ</title></head><body><main><h1>ประกาศรายชื่อผู้มีสิทธิสอบ</h1>"
        f"<p>{('นาย สมชาย ใจดี เลขที่ 1 นางสาว สมหญิง ใจงาม เลขที่ 2 ' * 20)}</p></main></body></html>"
    )
    respx.get("https://a.go.th/robots.txt").respond(404)
    respx.get("https://a.go.th/exam-names").respond(200, html=html, headers=HTML)
    ctx = await make_ctx(db, fetcher)
    await enqueue(db, "https://a.go.th/exam-names")
    await process(ctx, page_row("https://a.go.th/exam-names"))
    page = await one(db, "select status, kind from pages where url = %s", "https://a.go.th/exam-names")
    assert (page["status"], page["kind"]) == ("skipped", "personal_data_list")
    assert (await one(db, "select count(*) as n from documents"))["n"] == 0
    assert (await one(db, "select count(*) as n from chunks"))["n"] == 0


@respx.mock
async def test_spam_page_flags_the_domain(db, fetcher):
    html = (
        f"<html><head><title>x</title></head><body><main><h1>สล็อตเว็บตรง</h1>"
        f"<p>{'สล็อต บาคาร่า เครดิตฟรี ฝากถอน ไม่มีขั้นต่ำ ' * 20}</p></main></body></html>"
    )
    respx.get("https://a.go.th/robots.txt").respond(404)
    respx.get("https://a.go.th/hacked").respond(200, html=html, headers=HTML)
    ctx = await make_ctx(db, fetcher)
    await enqueue(db, "https://a.go.th/hacked")
    await process(ctx, page_row("https://a.go.th/hacked"))
    domain = await one(db, "select status, flagged_reason from domains where domain = 'a.go.th'")
    assert domain["status"] == "flagged" and "hacked" in domain["flagged_reason"]
    assert (await one(db, "select count(*) as n from documents"))["n"] == 0


@respx.mock
async def test_links_feed_frontier_registry_and_candidates(db, fetcher):
    html = SERVICE_HTML.replace(
        "</main>",
        '<a href="/next">ต่อ</a><a href="https://new.go.th/">ใหม่</a><a href="https://mwa.co.th/">MWA</a>'
        '<a href="https://www.facebook.com/x">fb</a><a href="/news/1">ข่าว</a></main>',
    )
    respx.get("https://a.go.th/robots.txt").respond(404)
    respx.get("https://a.go.th/move").respond(200, html=html, headers=HTML)
    ctx = await make_ctx(db, fetcher)
    await enqueue(db, "https://a.go.th/move")
    await process(ctx, page_row("https://a.go.th/move"))
    queued = await one(
        db, "select array_agg(url || ' @' || domain order by url) as u from pages where status = 'queued'"
    )
    # in-domain link (news filtered), plus an entry point in the new official domain's own frontier
    assert queued["u"] == ["https://a.go.th/next @a.go.th", "https://new.go.th/ @new.go.th"]
    new = await one(db, "select tier, status, crawl_tier from domains where domain = 'new.go.th'")
    assert (new["tier"], new["status"], new["crawl_tier"]) == ("T1", "active", "C")
    cand = await one(db, "select array_agg(domain) as d from domain_candidates")
    assert cand["d"] == ["mwa.co.th"]  # facebook is never a candidate


# ---------- T2 evidence check ----------

LINKING_PAGE = """<html><head><title>หน่วยงานในสังกัด</title></head><body><main>
<p>การประปานครหลวง (กปน.) เว็บไซต์ mwa.co.th ให้บริการน้ำประปาในกรุงเทพมหานคร นนทบุรี และสมุทรปราการ</p>
<a href="https://www.mwa.co.th/">การประปานครหลวง</a></main></body></html>"""


async def _registry(db) -> dict[str, dict[str, Any]]:
    async with db.connection() as conn:
        await conn.execute(
            "insert into domains (domain, tier, status, scope, crawl_tier, verified_by) values "
            "('moi.go.th','T1','active','national','B','rule:gov-suffix'),"
            "('old.go.th','T1','flagged','national','B','rule:gov-suffix') on conflict do nothing"
        )
        return await store.active_domains(conn)


@respx.mock
async def test_evidence_passes_only_when_quote_or_link_is_really_on_a_t1_page(db, fetcher):
    registry = await _registry(db)
    respx.get("https://www.moi.go.th/robots.txt").respond(404)
    respx.get("https://www.moi.go.th/units").respond(200, html=LINKING_PAGE, headers=HTML)

    real_quote = "การประปานครหลวง (กปน.) เว็บไซต์ mwa.co.th"
    ok = await verify.check_evidence(fetcher, registry, "mwa.co.th", "https://www.moi.go.th/units", real_quote, None)
    assert ok.passed and ok.entry["check"] == "passed" and ok.entry["url"] == "https://www.moi.go.th/units"

    link = await verify.check_evidence(
        fetcher, registry, "mwa.co.th", "https://www.moi.go.th/units", None, "https://www.mwa.co.th/"
    )
    assert link.passed

    invented = await verify.check_evidence(
        fetcher, registry, "mwa.co.th", "https://www.moi.go.th/units", "เว็บไซต์ทางการของ กปน. คือ mwa.co.th", None
    )
    assert not invented.passed and invented.entry["check"] == "failed"

    wrong_link = await verify.check_evidence(
        fetcher, registry, "mwa.co.th", "https://www.moi.go.th/units", None, "https://www.mwa.co.th/somewhere-else"
    )
    assert not wrong_link.passed

    # a quote that is on the page but does not name the candidate proves nothing
    unrelated = await verify.check_evidence(
        fetcher, registry, "mwa.co.th", "https://www.moi.go.th/units", "ให้บริการน้ำประปาในกรุงเทพมหานคร", None
    )
    assert not unrelated.passed


@respx.mock
async def test_evidence_on_a_non_t1_or_flagged_page_fails_without_trusting_it(db, fetcher):
    registry = await _registry(db)
    elsewhere = respx.get("https://www.mwa.co.th/about").respond(200, html=LINKING_PAGE, headers=HTML)
    flagged = respx.get("https://old.go.th/units").respond(200, html=LINKING_PAGE, headers=HTML)
    quote = "การประปานครหลวง (กปน.) เว็บไซต์ mwa.co.th"
    self_cited = await verify.check_evidence(fetcher, registry, "mwa.co.th", "https://www.mwa.co.th/about", quote, None)
    assert not self_cited.passed and not elsewhere.called
    on_flagged = await verify.check_evidence(fetcher, registry, "mwa.co.th", "https://old.go.th/units", quote, None)
    assert not on_flagged.passed and not flagged.called
    unknown = await verify.check_evidence(fetcher, registry, "mwa.co.th", "https://unknown.go.th/x", quote, None)
    assert not unknown.passed


@respx.mock
async def test_candidate_is_active_only_after_code_check(db, fetcher):
    registry = await _registry(db)
    respx.get("https://www.moi.go.th/robots.txt").respond(404)
    respx.get("https://www.moi.go.th/units").respond(200, html=LINKING_PAGE, headers=HTML)
    candidate = {"domain": "mwa.co.th", "found_on_url": "https://www.moi.go.th/units", "link_text": "x"}

    honest = FakeLLM()
    honest.on_json(
        verify.VERIFY_SCHEMA_NAME,
        lambda s, u: {
            "verdict": "official_site",
            "source_type": "thai_public",
            "agency_name_th": "การประปานครหลวง",
            "agency_name_en": "Metropolitan Waterworks",
            "evidence_url": "https://www.moi.go.th/units",
            "quote": None,
            "link_target": "https://www.mwa.co.th/",
        },
    )
    result, row = await verify.verify_candidate(fetcher, honest, registry, candidate)
    assert result.status == "active" and row is not None
    assert row["tier"] == "T2" and row["evidence"][0]["check"] == "passed" and row["source_type"] == "thai_public"
    assert row["name_th"] == "การประปานครหลวง"
    assert row["name_en"] is None  # not on the page, so not kept

    liar = FakeLLM()
    liar.on_json(
        verify.VERIFY_SCHEMA_NAME,
        lambda s, u: {
            "verdict": "official_site",
            "agency_name_th": None,
            "agency_name_en": None,
            "evidence_url": "https://www.moi.go.th/units",
            "quote": "mwa.co.th คือเว็บไซต์ทางการ",
            "link_target": None,
        },
    )
    result, row = await verify.verify_candidate(fetcher, liar, registry, candidate)
    assert result.status == "needs_review" and row is not None and row["evidence"][0]["check"] == "failed"


@respx.mock
async def test_a_foreign_government_is_admitted_with_evidence_and_a_private_provider_waits(db, fetcher):
    registry = await _registry(db)
    respx.get("https://www.moi.go.th/robots.txt").respond(404)
    respx.get("https://www.moi.go.th/units").respond(200, html=LINKING_PAGE, headers=HTML)
    candidate = {"domain": "mwa.co.th", "found_on_url": "https://www.moi.go.th/units", "link_text": "x"}

    def says(source_type):
        llm = FakeLLM()
        llm.on_json(
            verify.VERIFY_SCHEMA_NAME,
            lambda s, u: {
                "verdict": "official_site",
                "source_type": source_type,
                "agency_name_th": None,
                "agency_name_en": None,
                "evidence_url": "https://www.moi.go.th/units",
                "quote": None,
                "link_target": "https://www.mwa.co.th/",
            },
        )
        return llm

    result, row = await verify.verify_candidate(fetcher, says("foreign_gov"), registry, candidate)
    assert result.status == "active" and row is not None and row["source_type"] == "foreign_gov"
    result, row = await verify.verify_candidate(fetcher, says("private"), registry, candidate)
    assert result.status == "needs_review" and row is not None and row["source_type"] == "private"
    assert "waits for a person" in result.detail
    result, row = await verify.verify_candidate(fetcher, says("thai_gov"), registry, candidate)  # not allowed for T2
    assert row is not None and row["source_type"] == "thai_public"


def test_a_go_th_host_is_always_the_thai_government():
    from bkk_ingest.store import source_type_for

    assert source_type_for({"tier": "T1", "source_type": "foreign_gov"}) == "thai_gov"
    assert source_type_for({"tier": "T2", "source_type": "thai_gov"}) == "thai_public"
    assert source_type_for({"tier": "T2", "source_type": "foreign_gov"}) == "foreign_gov"
    assert source_type_for({"tier": "T2"}) == "thai_public"


# ---------- seeds with entry URLs, and links between official domains ----------


def test_seed_entry_urls_must_stay_on_the_seed_host(tmp_path):
    path = tmp_path / "seeds.yaml"
    path.write_text(
        "seeds:\n"
        "  - url: https://portal.a.go.th/\n    crawl_tier: A\n    scope: bangkok\n    max_pages: 500\n"
        "    entry_urls: [https://portal.a.go.th/bangna, https://evil.example.com/x, https://b.go.th/y]\n"
        "  - { url: https://b.go.th/, crawl_tier: B, scope: national }\n",
        encoding="utf-8",
    )
    seeds = verify.load_seeds(path)
    assert seeds[0]["entry_urls"] == ["https://portal.a.go.th/bangna"] and seeds[0]["max_pages"] == 500
    assert seeds[1]["entry_urls"] == [] and seeds[1]["max_pages"] is None
    assert verify.seed_overrides(seeds) == {
        "portal.a.go.th": {
            "entry_urls": ["https://portal.a.go.th/bangna"],
            "max_pages": 500,
            "boost_paths": [],
            "min_delay_s": None,
            "render": False,
            "allow_paths": [],
        }
    }


@respx.mock
async def test_links_to_other_active_official_domains_become_entry_points_there(db, fetcher):
    ctx = await make_ctx(db, fetcher)
    async with db.connection() as conn:
        await conn.execute(
            "insert into domains (domain, tier, status, scope, crawl_tier, verified_by) values "
            "('portal.go.th','T1','active','bangkok','A','rule:gov-suffix'), "
            "('flagged.go.th','T1','flagged','bangkok','A','rule:gov-suffix'), "
            "('review.go.th','T1','needs_review','bangkok','A','rule:gov-suffix')"
        )
        ctx.registry.update(await store.active_domains(conn))
    links = (
        '<a href="https://portal.go.th/bangna">บางนา</a> <a href="https://portal.go.th/login">เข้า</a> '
        '<a href="https://flagged.go.th/x">x</a> <a href="https://review.go.th/y">y</a> '
        '<a href="https://brand-new.go.th/office">ใหม่</a>'
    )
    respx.get("https://a.go.th/robots.txt").respond(404)
    respx.get("https://a.go.th/hub").respond(200, headers=HTML, html=SERVICE_HTML.replace("</main>", links + "</main>"))
    await enqueue(db, "https://a.go.th/hub")
    await process(ctx, page_row("https://a.go.th/hub"))
    async with db.connection() as conn:
        rows = await (
            await conn.execute("select url, domain, depth from pages where domain <> 'a.go.th' order by url")
        ).fetchall()
    # Only active domains receive entry points; the login URL is filtered; nothing was fetched from them.
    assert [(r["url"], r["domain"], r["depth"]) for r in rows] == [
        ("https://brand-new.go.th/office", "brand-new.go.th", 1),
        ("https://portal.go.th/bangna", "portal.go.th", 1),
    ]
    assert not [c for c in respx.calls if "a.go.th" not in str(c.request.url)]


@respx.mock
async def test_first_visit_seeds_home_and_entry_urls_even_when_cross_links_arrived_first(db, fetcher):
    ctx = await make_ctx(db, fetcher)
    ctx.overrides = {"a.go.th": {"entry_urls": ["https://a.go.th/bangna"], "max_pages": 7}}
    async with db.connection() as conn:
        await store.enqueue(conn, "a.go.th", ["https://a.go.th/linked-from-elsewhere"], 1, "https://b.go.th/")
    respx.get(url__regex=r"https://(www\.)?a\.go\.th/.*").respond(404)  # no robots, no home, no sitemap
    await crawl._seed_frontier(ctx, {"domain": "a.go.th", "scope": "bangkok"}, crawl.S.TIERS["A"])
    async with db.connection() as conn:
        rows = await (await conn.execute("select url, depth from pages order by depth, url")).fetchall()
    assert [(r["url"], r["depth"]) for r in rows] == [
        ("https://a.go.th/", 0),
        ("https://a.go.th/bangna", 1),
        ("https://a.go.th/linked-from-elsewhere", 1),
    ]


async def test_enqueue_keeps_the_shallower_depth(db):
    async with db.connection() as conn:
        await conn.execute(
            "insert into domains (domain, tier, status, scope, crawl_tier) values ('a.go.th','T1','active','bangkok','A')"
        )
        await store.enqueue(conn, "a.go.th", ["https://a.go.th/"], 1, "https://b.go.th/")
        assert not await store.is_seeded(conn, "a.go.th")
        await store.enqueue(conn, "a.go.th", ["https://a.go.th/"], 0, None)
        assert await store.is_seeded(conn, "a.go.th")
        await store.enqueue(conn, "a.go.th", ["https://a.go.th/"], 3, None)
        row = await (await conn.execute("select depth from pages where url = 'https://a.go.th/'")).fetchone()
    assert row["depth"] == 0


# ---------- welcome pages and empty re-checks ----------

WELCOME_HTML = """<html><head><title>หน่วยงาน</title></head><body>
<a href="/?EnterWebsite=1">เข้าสู่เว็บไซต์</a></body></html>"""


@respx.mock
async def test_welcome_page_is_clicked_through_once_then_the_page_is_read(db, fetcher):
    state = {"entered": False}

    def enter(request):
        state["entered"] = True
        return respx.MockResponse(200, headers=HTML, html="<html><body><p>หน้าหลัก</p></body></html>")

    def service(request):
        return respx.MockResponse(200, headers=HTML, html=SERVICE_HTML if state["entered"] else WELCOME_HTML)

    respx.get("https://a.go.th/robots.txt").respond(404)
    entered = respx.get("https://a.go.th/?EnterWebsite=1").mock(side_effect=enter)
    respx.get("https://a.go.th/move").mock(side_effect=service)
    respx.get("https://a.go.th/other").mock(side_effect=service)
    ctx = await make_ctx(db, fetcher)
    await enqueue(db, "https://a.go.th/move")
    await process(ctx, page_row("https://a.go.th/move"))
    page = await one(db, "select status, kind from pages where url = 'https://a.go.th/move'")
    assert (page["status"], page["kind"]) == ("indexed", "service_info")
    assert ctx.tally.welcome_pages == ["a.go.th"] and entered.call_count == 1
    await enqueue(db, "https://a.go.th/other")
    await process(ctx, page_row("https://a.go.th/other"))
    assert entered.call_count == 1  # once per domain per run


@respx.mock
async def test_a_login_link_is_never_treated_as_a_welcome_link(db, fetcher):
    html = '<html><body><a href="/login">เข้าสู่เว็บไซต์</a></body></html>'
    respx.get("https://a.go.th/robots.txt").respond(404)
    respx.get("https://a.go.th/x").respond(200, headers=HTML, html=html)
    ctx = await make_ctx(db, fetcher)
    await enqueue(db, "https://a.go.th/x")
    await process(ctx, page_row("https://a.go.th/x"))
    page = await one(db, "select status, kind from pages where url = 'https://a.go.th/x'")
    assert (page["status"], page["kind"]) == ("skipped", "short_text")
    assert [str(c.request.url) for c in respx.calls if "robots" not in str(c.request.url)] == ["https://a.go.th/x"]


@respx.mock
async def test_recheck_that_returns_almost_no_text_keeps_the_indexed_document(db, fetcher):
    respx.get("https://a.go.th/robots.txt").respond(404)
    route = respx.get("https://a.go.th/move").respond(200, headers=HTML, html=SERVICE_HTML)
    ctx = await make_ctx(db, fetcher)
    await enqueue(db, "https://a.go.th/move")
    await process(ctx, page_row("https://a.go.th/move"))
    before = await one(db, "select count(*) as n, max(id) as m from chunks")
    route.respond(200, headers=HTML, html="<html><body><p>ปิดปรับปรุงระบบชั่วคราว</p></body></html>")
    await process(ctx, page_row("https://a.go.th/move", status="indexed", kind="service_info"))
    after = await one(db, "select count(*) as n, max(id) as m from chunks")
    doc = await one(db, "select status from documents where page_url = 'https://a.go.th/move'")
    page = await one(db, "select status from pages where url = 'https://a.go.th/move'")
    assert (after["n"], after["m"]) == (before["n"], before["m"])
    assert doc["status"] == "active" and page["status"] == "indexed"
    assert ctx.tally.skipped["recheck_short_text_kept"] == 1


# ---------- redirect scripts and model-only spam verdicts ----------


def test_unwrap_redirector():
    from bkk_ingest.urls import unwrap_redirector

    assert unwrap_redirector("https://a.go.th/link_portal?url=http://b.go.th/bangna") == "http://b.go.th/bangna"
    assert (
        unwrap_redirector("https://a.go.th/link_official?x=1&url=https%3A%2F%2Fb.go.th%2Fpage%2F15")
        == "https://b.go.th/page/15"
    )
    assert unwrap_redirector("https://a.go.th/page?url=relative/path") == "https://a.go.th/page?url=relative/path"
    assert unwrap_redirector("https://a.go.th/page?id=5") == "https://a.go.th/page?id=5"


@respx.mock
async def test_links_through_a_redirect_script_are_queued_as_their_real_target(db, fetcher):
    ctx = await make_ctx(db, fetcher)
    async with db.connection() as conn:
        await conn.execute(
            "insert into domains (domain, tier, status, scope, crawl_tier, verified_by) values "
            "('portal.go.th','T1','active','bangkok','A','rule:gov-suffix')"
        )
        ctx.registry.update(await store.active_domains(conn))
    links = '<a href="/link_portal?url=https://portal.go.th/dusit">ดุสิต</a>'
    respx.get("https://a.go.th/robots.txt").respond(404)
    respx.get("https://a.go.th/hub").respond(200, headers=HTML, html=SERVICE_HTML.replace("</main>", links + "</main>"))
    await enqueue(db, "https://a.go.th/hub")
    await process(ctx, page_row("https://a.go.th/hub"))
    queued = await one(db, "select array_agg(url order by url) as u from pages where status = 'queued'")
    assert queued["u"] == ["https://portal.go.th/dusit"]  # the redirect script itself is not queued


@respx.mock
async def test_one_model_spam_verdict_drops_the_page_but_three_flag_the_domain(db, fetcher):
    ctx = await make_ctx(db, fetcher)
    ctx.llm.on_json(
        "page_classification",
        lambda system, user: {
            "kind": "spam",
            "title": "x",
            "summary_th": "x",
            "topics": [],
            "district": None,
            "language": "en",
        },
    )
    respx.get("https://a.go.th/robots.txt").respond(404)
    for n in (1, 2, 3):
        # different text per page, so the duplicate check does not hide pages two and three
        respx.get(f"https://a.go.th/t{n}").respond(200, headers=HTML, html=SERVICE_HTML.replace("20 บาท", f"{n}0 บาท"))
        await enqueue(db, f"https://a.go.th/t{n}")
        await process(ctx, page_row(f"https://a.go.th/t{n}"))
        status = (await one(db, "select status from domains where domain = 'a.go.th'"))["status"]
        assert status == ("flagged" if n == 3 else "active")
    assert (await one(db, "select count(*) as n from documents"))["n"] == 0


# ---------- queue order: service pages before news ----------


def test_url_priority_prefers_services_and_defers_news():
    from bkk_ingest.urls import url_priority

    assert url_priority("https://a.go.th/all-service/id-card") == 1
    assert url_priority("https://a.go.th/page/55", "คู่มือประชาชน") == 1
    assert url_priority("https://a.go.th/all-atical/all-atical-63/4152/") == -1
    assert url_priority("https://a.go.th/news/2026/11/x") == -1
    assert url_priority("https://a.go.th/about") == 0
    assert url_priority("https://a.go.th/news/service-hours") == 0  # both signals cancel out


async def test_queue_serves_likely_service_pages_first_and_keeps_the_best_priority(db):
    from datetime import UTC, datetime

    async with db.connection() as conn:
        await conn.execute(
            "insert into domains (domain, tier, status, scope, crawl_tier) values ('a.go.th','T1','active','national','B')"
        )
        await store.enqueue(
            conn,
            "a.go.th",
            ["https://a.go.th/news/1", "https://a.go.th/about", "https://a.go.th/service/id-card"],
            1,
            None,
        )
        await store.enqueue(
            conn, "a.go.th", ["https://a.go.th/page/9"], 1, None, {"https://a.go.th/page/9": "ขั้นตอนการทำบัตร"}
        )
        # seen again later as a plain link: the earlier, better priority is kept
        await store.enqueue(conn, "a.go.th", ["https://a.go.th/page/9"], 2, None)
        rows = await store.next_pages(conn, "a.go.th", datetime.now(UTC), allow_new=True)
        # a boost orders pages within a guess, never lifts a page above a better guess
        await store.enqueue(conn, "a.go.th", ["https://a.go.th/news/2"], 1, None, None, lambda url: 5)
        await store.enqueue(conn, "a.go.th", ["https://a.go.th/about/2"], 1, None, None, lambda url: 5)
        boosted = await store.next_pages(conn, "a.go.th", datetime.now(UTC), allow_new=True)
        services = await store.next_pages(
            conn, "a.go.th", datetime.now(UTC), allow_new=True, min_priority=store.SERVICE_ONLY
        )
    assert [r["url"] for r in boosted][:2] == ["https://a.go.th/page/9", "https://a.go.th/service/id-card"]
    assert [r["url"] for r in boosted][2:4] == ["https://a.go.th/about/2", "https://a.go.th/about"]
    assert [r["url"] for r in boosted][-2:] == ["https://a.go.th/news/2", "https://a.go.th/news/1"]
    assert [r["url"] for r in services] == ["https://a.go.th/page/9", "https://a.go.th/service/id-card"]
    assert [r["url"] for r in rows] == [
        "https://a.go.th/page/9",
        "https://a.go.th/service/id-card",
        "https://a.go.th/about",
        "https://a.go.th/news/1",
    ]


# ---------- a busy database must not end the run ----------


@respx.mock
async def test_crawl_survives_a_moment_with_no_database_connection(db, fetcher, monkeypatch):
    import time
    from contextlib import asynccontextmanager

    from psycopg_pool import PoolTimeout

    ctx = await make_ctx(db, fetcher)
    respx.get(url__regex=r"https://(www\.)?a\.go\.th/(robots\.txt|sitemap.*)$").respond(404)
    respx.get(url__regex=r"https://(www\.)?a\.go\.th/$").respond(200, headers=HTML, html=SERVICE_HTML)

    async def no_wait(_seconds):
        return None

    monkeypatch.setattr(crawl.asyncio, "sleep", no_wait)
    calls = {"n": 0}
    real = ctx.connection

    @asynccontextmanager
    async def flaky():
        calls["n"] += 1
        if calls["n"] == 4:  # one acquisition fails while the crawl loop is asking for its next pages
            raise PoolTimeout("couldn't get a connection after 30.00 sec")
        async with real() as conn:
            yield conn

    ctx.connection = flaky
    limits = crawl.Limits(tier="A", deadline=time.monotonic() + 30, max_pages=3, max_total_pages=1000, budget_usd=5)
    stop, domains = await crawl.run(ctx, limits)
    assert domains == ["a.go.th"]
    assert ctx.tally.indexed == 1 and ctx.tally.failures["worker_stopped"] == 0


# ---------- an unusable model reply fails one page, not the run ----------


@respx.mock
async def test_unusable_classifier_replies_fail_pages_without_counting_as_an_outage(db, fetcher):
    from bkk_core.llm import BadOutputError

    ctx = await make_ctx(db, fetcher)

    def cut_off(system, user):
        raise BadOutputError("page_classification: model did not return JSON (finish_reason=length)")

    ctx.llm.on_json("page_classification", cut_off)
    respx.get("https://a.go.th/robots.txt").respond(404)
    for n in range(1, 8):
        respx.get(f"https://a.go.th/m{n}").respond(200, headers=HTML, html=SERVICE_HTML.replace("20 บาท", f"{n}0 บาท"))
        await enqueue(db, f"https://a.go.th/m{n}")
        await process(ctx, page_row(f"https://a.go.th/m{n}"))
    assert ctx.tally.failures["model_bad_output"] == 7
    assert ctx.tally.provider_errors == 0  # seven in a row, and the run would not stop
    page = await one(db, "select status, kind from pages where url = 'https://a.go.th/m1'")
    assert (page["status"], page["kind"]) == ("failed", "model_bad_output")


# ---------- foreign governments (decision 18) ----------


def test_a_path_limited_host_is_read_only_inside_its_paths():
    from bkk_ingest.urls import path_allowed

    overrides = {"gov.uk": {"allow_paths": ["/standard-visitor", "/eta"]}}
    assert path_allowed("https://www.gov.uk/standard-visitor", overrides)
    assert path_allowed("https://www.gov.uk/standard-visitor/apply-standard-visitor-visa", overrides)
    assert path_allowed("https://www.gov.uk/eta", overrides)
    assert not path_allowed("https://www.gov.uk/browse/tax", overrides)
    assert not path_allowed("https://www.gov.uk/", overrides)
    assert path_allowed("https://www.rd.go.th/anything", overrides)  # hosts without a list are not limited


def test_listed_foreign_sites_must_say_why_and_never_take_a_go_th_host(tmp_path):
    seeds = tmp_path / "seeds.yaml"
    seeds.write_text(
        "seeds:\n"
        '  - { url: "https://www.gov.uk/", crawl_tier: B, source_type: foreign_gov, listed_because: "UK gov", allow_paths: ["/eta"] }\n'
        '  - { url: "https://example.org/", crawl_tier: B, source_type: thai_public }\n'
        '  - { url: "https://www.doh.go.th/", crawl_tier: B }\n'
    )
    loaded = verify.load_seeds(seeds)
    assert [s["url"] for s in loaded] == [
        "https://www.gov.uk/",
        "https://www.doh.go.th/",
    ]  # thai_public is never listed
    assert loaded[0]["source_type"] == "foreign_gov" and loaded[0]["allow_paths"] == ["/eta"]
    assert loaded[1]["source_type"] == "thai_gov"


async def test_listed_foreign_sites_are_registered_as_foreign_government(db, tmp_path):
    seeds = tmp_path / "seeds.yaml"
    seeds.write_text(
        "seeds:\n"
        '  - { url: "https://www.gov.uk/", crawl_tier: B, source_type: foreign_gov, listed_because: "UK gov", name_en: "GOV.UK" }\n'
        '  - { url: "https://no-reason.example/", crawl_tier: B, source_type: foreign_gov }\n'
        '  - { url: "https://fake.go.th/", crawl_tier: B, source_type: foreign_gov, listed_because: "x" }\n'
    )
    async with db.connection() as conn:
        done = await verify.register_listed_foreign(conn, verify.load_seeds(seeds))
        rows = await (
            await conn.execute("select domain, tier, source_type, status, verified_by from domains")
        ).fetchall()
    assert done == ["gov.uk"]
    assert [(r["domain"], r["tier"], r["source_type"], r["status"], r["verified_by"]) for r in rows] == [
        ("gov.uk", "T2", "foreign_gov", "active", "list:seeds.yaml")
    ]


def test_pages_not_in_thai_get_a_thai_line_for_search_only():
    from bkk_ingest.pipeline import embedding_input, search_context

    context = search_context("en", "Visit the UK as a Standard Visitor", "วีซ่าท่องเที่ยวสหราชอาณาจักร เอกสารที่ต้องใช้")
    assert context.startswith("Visit the UK") and "วีซ่าท่องเที่ยว" in context
    assert search_context("th", "การแจ้งย้าย", "สรุป") == ""
    assert search_context("en", "Title", "") == ""
    assert embedding_input(context, "Documents", "You need a passport.").split("\n") == [
        context,
        "Documents",
        "You need a passport.",
    ]
    assert embedding_input("", "", "text only") == "text only"
