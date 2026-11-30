"""District names, the portal's script redirects, queue order and the --only filter."""

from bkk_ingest import classify
from bkk_ingest.crawl import Limits, _wanted
from bkk_ingest.districts import DISTRICTS, canonical_district, district_of_url, queue_boost
from bkk_ingest.extract import extract_html, redirect_target
from bkk_ingest.verify import load_seeds, seed_overrides

PORTAL = "https://webportal.bangkok.go.th"


def test_there_are_fifty_districts_and_every_spelling_lands_on_one_slug():
    assert len(DISTRICTS) == 50
    # the variants that were in the index on 2026-11-27
    assert {canonical_district(v) for v in ("huaikhwang", "huai-khwang", "huaykhwang")} == {"huaikhwang"}
    assert canonical_district("khan-na-yao") == canonical_district("khannayao") == "khannayao"
    assert canonical_district("bangkho-laem") == "bangkholaem"
    assert canonical_district("nongkhame") == "nongkhaem"
    assert canonical_district("pranakorn") == "phranakhon"
    assert canonical_district("saphan-sung") == "saphansung"
    assert canonical_district("vadhana") == "watthana"
    assert canonical_district("donmuang") == "donmueang"
    assert canonical_district("ladkrabang") == "latkrabang"
    # other ways a district is named
    assert canonical_district("Bang Na") == "bangna"
    assert canonical_district("Lat Phrao District") == "latphrao"
    assert (
        canonical_district("บางนา")
        == canonical_district("เขตบางนา")
        == canonical_district("สำนักงานเขตบางนา")
        == "bangna"
    )
    assert canonical_district("ราษฎร์บูรณะ") == "ratburana"
    # not a district
    for value in (None, "", "bangkok", "public", "nonthaburi", "health", "เชียงใหม่"):
        assert canonical_district(value) is None
    assert all(canonical_district(slug) == slug for slug in DISTRICTS)


def test_a_portal_url_names_its_district_by_its_section():
    assert district_of_url(f"{PORTAL}/bangna/page/sub/1") == "bangna"
    assert district_of_url(f"{PORTAL}/pranakorn") == "phranakhon"
    assert district_of_url(f"{PORTAL}/saphan/page/main/9") == "saphansung"
    assert district_of_url(f"{PORTAL}/khlongsarn/index?cover=1") == "khlongsan"
    assert district_of_url(f"{PORTAL}/public/user_files_editor/53/bangna.pdf") is None  # shared file store
    assert district_of_url(f"{PORTAL}/health/page/1") is None
    assert district_of_url("https://www.dol.go.th/bangna") is None  # only the Bangkok portal is laid out this way


def test_the_classifier_can_only_name_a_real_district():
    topics = {"id_card"}
    base = {"kind": "service_info", "title": "t", "summary_th": "s", "topics": [], "language": "th"}
    assert classify.parse({**base, "district": "Huai-Khwang"}, topics).district == "huaikhwang"
    assert classify.parse({**base, "district": "vadhana"}, topics).district == "watthana"
    assert classify.parse({**base, "district": "samutprakan"}, topics).district is None
    assert classify.parse({**base, "district": None}, topics).district is None
    assert "latphrao" in classify.SYSTEM and "{districts}" not in classify.SYSTEM


def test_a_page_that_only_redirects_by_script_gives_its_target_as_a_link():
    body = b"\n\t\t\t\t<script>\n\t\t\t\twindow.location = '/bangkhae/coverpages';\n\t\t\t\t</script>\n\t\t\t\t"
    page = extract_html(body, f"{PORTAL}/bangkhae")
    assert [link.url for link in page.links] == [f"{PORTAL}/bangkhae/coverpages"]
    meta = b'<meta http-equiv="refresh" content="0;URL=/bangkhae" />'
    assert redirect_target(meta, "", f"{PORTAL}/bangkhae/page/main") == f"{PORTAL}/bangkhae"
    assert (
        redirect_target(b"<script>location.replace('https://webportal.bangkok.go.th/x')</script>", "", PORTAL)
        == f"{PORTAL}/x"
    )
    # a page that points at itself, or has content of its own, is not a redirect page
    assert redirect_target(b"<script>window.location = '/bangkhae';</script>", "", f"{PORTAL}/bangkhae") is None
    article = (
        "<html><body><p>"
        + "การแจ้งย้ายที่อยู่ ต้องแจ้งภายใน 15 วัน " * 10
        + "</p><script>var a = 1; window.location = '/x';</script></body></html>"
    )
    assert all(link.url != f"{PORTAL}/x" for link in extract_html(article.encode(), f"{PORTAL}/a").links)


def test_district_pages_are_queued_ahead_and_seed_boosts_add_to_that():
    overrides = {"webportal.bangkok.go.th": {"boost_paths": ["/bangkhae/"]}}
    file_store = queue_boost(f"{PORTAL}/public/user_files_editor/1/a.pdf", overrides)
    district = queue_boost(f"{PORTAL}/bangna/page/sub/1", overrides)
    thin = queue_boost(f"{PORTAL}/bangkhae/page/sub/1", overrides)
    assert file_store == 0 < district < thin
    assert queue_boost(f"{PORTAL}/bangkhae", overrides) == thin  # the section's own front page too
    assert queue_boost("https://www.rd.go.th/bangkhae/1", overrides) == 0


def test_seeds_carry_the_district_entries_and_boosts(tmp_path):
    overrides = seed_overrides(load_seeds())
    portal = overrides["webportal.bangkok.go.th"]
    assert f"{PORTAL}/bangkhae/index?cover=1" in portal["entry_urls"]
    assert "/yannawa/" in portal["boost_paths"] and portal["max_pages"] == 20000
    assert overrides["bora.dopa.go.th"]["max_pages"] == 1100
    seeds = tmp_path / "seeds.yaml"
    seeds.write_text('seeds:\n  - { url: "https://a.go.th/", crawl_tier: B, boost_paths: ["/x/", "no-slash"] }\n')
    assert seed_overrides(load_seeds(seeds)) == {
        "a.go.th": {
            "entry_urls": [],
            "max_pages": None,
            "boost_paths": ["/x/"],
            "min_delay_s": None,
            "render": False,
            "allow_paths": [],
        }
    }
    assert overrides["bora.dopa.go.th"]["min_delay_s"] == 8
    assert overrides["dlt.go.th"]["render"] is True and not overrides["bora.dopa.go.th"]["render"]


def test_only_limits_a_crawl_to_the_named_domains():
    domains = [{"domain": "a.go.th"}, {"domain": "b.go.th"}, {"domain": "c.go.th"}]
    limits = Limits(tier="B", deadline=0.0, max_pages=None, max_total_pages=10, budget_usd=1.0)
    assert _wanted(domains, limits) == domains
    only = Limits(
        tier="B", deadline=0.0, max_pages=None, max_total_pages=10, budget_usd=1.0, only=frozenset({"b.go.th"})
    )
    assert _wanted(domains, only) == [{"domain": "b.go.th"}]


def test_the_same_near_empty_page_many_times_in_a_row_is_a_site_turning_us_away():
    from types import SimpleNamespace

    from bkk_ingest.pipeline import SAME_SHORT_PAGES_BEFORE_BACKING_OFF as LIMIT
    from bkk_ingest.pipeline import same_short_page_again

    ctx = SimpleNamespace(short_streak={})
    page = lambda n: SimpleNamespace(domain="a.go.th", url=f"https://a.go.th/{n}")  # noqa: E731
    # different short pages (photo posts, stubs) never add up
    for n in range(LIMIT * 3):
        assert same_short_page_again(ctx, page(n), f"ภาพกิจกรรม {n}", 900) is None
    # the same one does, and the streak names every page that got it
    out = None
    for n in range(LIMIT):
        out = same_short_page_again(ctx, page(f"b{n}"), "Too many requests", 300)
    assert out == [f"https://a.go.th/b{n}" for n in range(LIMIT)]
    # pages with no text at all are told apart by size
    ctx.short_streak.clear()
    for n in range(LIMIT * 2):
        assert same_short_page_again(ctx, page(f"c{n}"), "", 1000 + n) is None
    # another site's pages do not join this site's streak
    ctx.short_streak.clear()
    for n in range(LIMIT - 1):
        same_short_page_again(ctx, page(n), "Too many requests", 300)
    other = SimpleNamespace(domain="b.go.th", url="https://b.go.th/1")
    assert same_short_page_again(ctx, other, "Too many requests", 300) is None


def test_boosts_can_never_lift_a_page_into_the_service_only_queue():
    from bkk_ingest.districts import DISTRICT_BOOST, PATH_BOOST
    from bkk_ingest.store import SERVICE_ONLY, SERVICE_WEIGHT

    assert DISTRICT_BOOST + PATH_BOOST < SERVICE_WEIGHT == SERVICE_ONLY
