"""Politeness: robots.txt, per-domain delay, retries, conditional requests, blocks, contact required."""

import asyncio
from urllib.parse import quote

import httpx
import pytest
import respx
from bkk_ingest import settings as S
from bkk_ingest.fetcher import Fetcher

HTML = {"content-type": "text/html; charset=utf-8"}


@respx.mock
async def test_robots_disallow_is_honoured_and_recorded(fetcher):
    respx.get("https://a.go.th/robots.txt").respond(200, text="User-agent: *\nDisallow: /private/\n")
    page = respx.get("https://a.go.th/private/x").respond(200, html="<p>x</p>", headers=HTML)
    ok = respx.get("https://a.go.th/public").respond(200, html="<p>x</p>", headers=HTML)

    blocked = await fetcher.fetch("https://a.go.th/private/x")
    assert blocked.outcome == "robots_disallowed"
    assert not page.called
    assert (await fetcher.fetch("https://a.go.th/public")).outcome == "ok"
    assert ok.called
    assert fetcher.robots_ok("a.go.th") is True


@respx.mock
async def test_robots_disallow_all_for_our_agent_sets_robots_ok_false(fetcher):
    respx.get("https://b.go.th/robots.txt").respond(
        200, text="User-agent: bkk-all-in-one-crawler\nDisallow: /\n\nUser-agent: *\nAllow: /\n"
    )
    home = respx.get("https://b.go.th/").respond(200, html="<p>x</p>", headers=HTML)
    assert (await fetcher.fetch("https://b.go.th/")).outcome == "robots_disallowed"
    assert not home.called
    assert fetcher.robots_ok("b.go.th") is False


@respx.mock
async def test_robots_403_means_leave_the_site_alone(fetcher):
    respx.get("https://c.go.th/robots.txt").respond(403)
    home = respx.get("https://c.go.th/").respond(200, html="<p>x</p>", headers=HTML)
    result = await fetcher.fetch("https://c.go.th/")
    assert result.outcome == "robots_unreachable"
    assert not home.called
    assert fetcher.robots_ok("c.go.th") is False
    assert fetcher.gave_up("c.go.th") == "robots_unreachable"


@respx.mock
async def test_missing_robots_allows_everything(fetcher):
    respx.get("https://d.go.th/robots.txt").respond(404)
    respx.get("https://d.go.th/").respond(200, html="<p>x</p>", headers=HTML)
    assert (await fetcher.fetch("https://d.go.th/")).outcome == "ok"
    assert fetcher.robots_ok("d.go.th") is True


@respx.mock
async def test_requests_to_one_domain_are_at_least_two_seconds_apart(fetcher, clock):
    respx.get("https://e.go.th/robots.txt").respond(404)
    respx.get(url__regex=r"https://e\.go\.th/p\d").respond(200, html="<p>x</p>", headers=HTML)
    times: list[float] = []
    respx.get("https://e.go.th/robots.txt").side_effect = lambda request: (
        times.append(clock.now),
        httpx.Response(404),
    )[1]
    respx.get(url__regex=r"https://e\.go\.th/p\d").side_effect = lambda request: (
        times.append(clock.now),
        httpx.Response(200, html="<p>x</p>", headers=HTML),
    )[1]

    await asyncio.gather(*(fetcher.fetch(f"https://e.go.th/p{i}") for i in range(4)))
    assert len(times) == 5  # robots.txt + 4 pages
    gaps = [b - a for a, b in zip(times, times[1:], strict=False)]
    assert all(gap >= S.MIN_DELAY_S for gap in gaps), gaps


@respx.mock
async def test_different_domains_do_not_wait_for_each_other(fetcher, clock):
    for host in ("f.go.th", "g.go.th"):
        respx.get(f"https://{host}/robots.txt").respond(404)
        respx.get(f"https://{host}/").respond(200, html="<p>x</p>", headers=HTML)
    await fetcher.fetch("https://f.go.th/")
    before = len(clock.sleeps)
    await fetcher.fetch("https://g.go.th/")
    # g.go.th: robots.txt, then its home page (one 2 s wait between them, none for f.go.th's requests)
    assert clock.sleeps[before:] == [S.MIN_DELAY_S]


@respx.mock
async def test_crawl_delay_from_robots_is_used(fetcher, clock):
    respx.get("https://h.go.th/robots.txt").respond(200, text="User-agent: *\nCrawl-delay: 7\n")
    respx.get(url__regex=r"https://h\.go\.th/p\d").respond(200, html="<p>x</p>", headers=HTML)
    await fetcher.fetch("https://h.go.th/p1")
    await fetcher.fetch("https://h.go.th/p2")
    assert clock.sleeps[-1] >= 7


@respx.mock
async def test_5xx_is_retried_three_times_with_backoff(fetcher, clock):
    respx.get("https://i.go.th/robots.txt").respond(404)
    route = respx.get("https://i.go.th/x").respond(503)
    result = await fetcher.fetch("https://i.go.th/x")
    assert route.call_count == 1 + S.RETRIES
    assert result.outcome == "http_error" and result.status == 503
    assert [s for s in clock.sleeps if s in (2.0, 4.0, 8.0)].count(4.0) >= 1


@respx.mock
async def test_timeout_is_retried_then_reported(fetcher):
    respx.get("https://j.go.th/robots.txt").respond(404)
    route = respx.get("https://j.go.th/x").mock(side_effect=httpx.ReadTimeout("slow"))
    result = await fetcher.fetch("https://j.go.th/x")
    assert route.call_count == 1 + S.RETRIES
    assert result.outcome == "timeout"


@respx.mock
async def test_404_is_not_retried(fetcher):
    respx.get("https://k.go.th/robots.txt").respond(404)
    route = respx.get("https://k.go.th/x").respond(404)
    assert (await fetcher.fetch("https://k.go.th/x")).outcome == "gone"
    assert route.call_count == 1


@respx.mock
async def test_conditional_request_headers_and_304(fetcher):
    respx.get("https://l.go.th/robots.txt").respond(404)
    route = respx.get("https://l.go.th/x").respond(304)
    result = await fetcher.fetch("https://l.go.th/x", etag='"abc"', last_modified="Mon, 01 Jan 2024 00:00:00 GMT")
    assert result.outcome == "not_modified"
    sent = route.calls.last.request.headers
    assert sent["if-none-match"] == '"abc"'
    assert sent["if-modified-since"] == "Mon, 01 Jan 2024 00:00:00 GMT"


@respx.mock
async def test_user_agent_names_project_and_contact(fetcher):
    route = respx.get("https://m.go.th/robots.txt").respond(404)
    respx.get("https://m.go.th/").respond(200, html="<p>x</p>", headers=HTML)
    await fetcher.fetch("https://m.go.th/")
    assert route.calls.last.request.headers["user-agent"] == (
        "bkk-all-in-one-crawler/0.1 (hackathon research; contact: tests@example.org)"
    )


@respx.mock
async def test_repeated_403_and_429_make_the_crawler_give_up(fetcher):
    respx.get("https://n.go.th/robots.txt").respond(404)
    respx.get(url__regex=r"https://n\.go\.th/p\d").respond(403)
    for i in range(S.BLOCKS_BEFORE_GIVING_UP):
        assert (await fetcher.fetch(f"https://n.go.th/p{i}")).outcome == "blocked"
    assert fetcher.gave_up("n.go.th") == "blocked_or_throttled"
    assert fetcher.robots_ok("n.go.th") is False

    respx.get("https://o.go.th/robots.txt").respond(404)
    route = respx.get("https://o.go.th/x").respond(429)
    assert (await fetcher.fetch("https://o.go.th/x")).outcome == "throttled"
    assert route.call_count == 1  # never retried
    assert fetcher.gave_up("o.go.th") == "blocked_or_throttled"


@respx.mock
async def test_redirect_off_domain_is_not_followed(fetcher):
    respx.get("https://p.go.th/robots.txt").respond(404)
    respx.get("https://p.go.th/").respond(301, headers={"location": "https://p-agency.or.th/"})
    other = respx.get("https://p-agency.or.th/")
    result = await fetcher.fetch("https://p.go.th/")
    assert result.outcome == "redirect_out"
    assert result.redirect_to == "https://p-agency.or.th/"
    assert not other.called


def test_empty_contact_refuses_to_start():
    with pytest.raises(S.ConfigError):
        Fetcher("  ")


@respx.mock
async def test_oversized_pdf_is_not_downloaded(fetcher):
    respx.get("https://q.go.th/robots.txt").respond(404)
    respx.get("https://q.go.th/big.pdf").respond(
        200, content=b"%PDF-1.4", headers={"content-type": "application/pdf", "content-length": str(11 * 1024 * 1024)}
    )
    assert (await fetcher.fetch("https://q.go.th/big.pdf")).outcome == "too_large"


@respx.mock
async def test_a_pdf_labelled_as_html_is_treated_as_a_pdf(fetcher):
    respx.get("https://q.go.th/robots.txt").respond(404)
    respx.get("https://q.go.th/doc/48641/").respond(200, content=b"%PDF-1.5\n%...", headers=HTML)
    respx.get("https://q.go.th/page").respond(200, html="<p>about %PDF-1.5 files</p>", headers=HTML)
    assert (await fetcher.fetch("https://q.go.th/doc/48641/")).media == "pdf"
    assert (await fetcher.fetch("https://q.go.th/page")).media == "html"


@respx.mock
async def test_refresh_header_redirect_is_followed_within_the_domain(fetcher):
    respx.get("https://r.go.th/robots.txt").respond(404)
    respx.get("https://r.go.th/").respond(302, headers={"refresh": "0;url=https://r.go.th/th"})
    respx.get("https://r.go.th/th").respond(200, html="<p>x</p>", headers=HTML)
    result = await fetcher.fetch("https://r.go.th/")
    assert result.outcome == "ok" and result.final_url == "https://r.go.th/th"


@respx.mock
async def test_redirect_into_a_login_page_is_refused(clock):
    from bkk_ingest.cli import _login_guard

    f = Fetcher("tests@example.org", clock=clock, sleep=clock.sleep, redirect_guard=_login_guard)
    respx.get("https://s.go.th/robots.txt").respond(404)
    respx.get("https://s.go.th/").respond(302, headers={"location": quote("/เข้าสู่ระบบ")})
    login = respx.get(url__regex=r"https://s\.go\.th/%E0.*")
    result = await f.fetch("https://s.go.th/")
    await f.aclose()
    assert result.outcome == "redirect_refused"
    assert not login.called


# ---- sites that are empty until their scripts run ----


class FakeBrowser:
    """Stands in for render.Renderer: returns what a browser would show, and records what it was asked."""

    def __init__(self, pages: dict[str, tuple[str, str] | None]) -> None:
        self.pages, self.asked, self.closed = pages, [], False

    async def render(self, url: str):
        from bkk_ingest.render import Rendered

        self.asked.append(url)
        page = self.pages.get(url)
        return Rendered(*page) if page else None

    async def aclose(self) -> None:
        self.closed = True


SHELL = "<html><body><div id='app'></div><script src='/_nuxt/a.js'></script></body></html>"


def _rendering_fetcher(clock, browser):
    from bkk_ingest.fetcher import Fetcher

    return Fetcher(
        "tests@example.org",
        clock=clock,
        sleep=clock.sleep,
        redirect_guard=lambda url: "login" if "/login" in url else None,
        renderer=browser,
        render_domains=frozenset({"spa.go.th"}),
    )


@respx.mock
async def test_a_site_marked_for_rendering_is_read_as_the_browser_shows_it(clock):
    full = "<html><body><h1>ใบอนุญาตขับรถ</h1><a href='/th/fees'>ค่าธรรมเนียม</a></body></html>"
    browser = FakeBrowser({"https://spa.go.th/th/license": ("https://spa.go.th/th/license", full)})
    respx.get("https://spa.go.th/robots.txt").respond(404)
    respx.get("https://spa.go.th/th/license").respond(200, html=SHELL, headers=HTML)
    respx.get("https://spa.go.th/form.pdf").respond(
        200, content=b"%PDF-1.4", headers={"content-type": "application/pdf"}
    )
    respx.get("https://plain.go.th/robots.txt").respond(404)
    respx.get("https://plain.go.th/a").respond(200, html="<p>plain</p>", headers=HTML)
    f = _rendering_fetcher(clock, browser)
    page = await f.fetch("https://spa.go.th/th/license")
    assert page.outcome == "ok" and "ใบอนุญาตขับรถ" in page.body.decode() and "_nuxt" not in page.body.decode()
    assert (await f.fetch("https://spa.go.th/form.pdf")).media == "pdf"  # files are not rendered
    assert b"plain" in (await f.fetch("https://plain.go.th/a")).body  # nor are other sites
    assert browser.asked == ["https://spa.go.th/th/license"]
    await f.aclose()
    assert browser.closed


@respx.mock
async def test_rendering_never_gets_past_robots_and_never_follows_scripts_off_the_site(clock):
    browser = FakeBrowser(
        {
            "https://spa.go.th/account": ("https://spa.go.th/login?next=/account", "<form>password</form>"),
            "https://spa.go.th/go": ("https://elsewhere.example/landing", "<p>other site</p>"),
            "https://spa.go.th/broken": None,
        }
    )
    respx.get("https://spa.go.th/robots.txt").respond(200, text="User-agent: *\nDisallow: /private/")
    for path in ("account", "go", "broken"):
        respx.get(f"https://spa.go.th/{path}").respond(200, html=SHELL, headers=HTML)
    f = _rendering_fetcher(clock, browser)
    assert (await f.fetch("https://spa.go.th/private/x")).outcome == "robots_disallowed"
    refused = await f.fetch("https://spa.go.th/account")
    assert refused.outcome == "redirect_refused" and refused.body == b""
    away = await f.fetch("https://spa.go.th/go")
    assert (
        away.outcome == "redirect_out" and away.redirect_to == "https://elsewhere.example/landing" and away.body == b""
    )
    assert (await f.fetch("https://spa.go.th/broken")).outcome == "network_error"
    assert "https://spa.go.th/private/x" not in browser.asked  # a disallowed URL never reaches the browser
    await f.aclose()


@respx.mock
async def test_an_unreachable_second_address_does_not_end_the_crawl_of_the_site(fetcher):
    import httpx

    respx.get("https://www.m.go.th/robots.txt").respond(404)
    respx.get("https://www.m.go.th/laws").respond(200, html="<p>laws</p>", headers=HTML)
    respx.get("http://www.m.go.th/robots.txt").mock(side_effect=httpx.ConnectTimeout("port 80 closed"))
    respx.get("https://www.m.go.th/home").respond(200, html="<p>home</p>", headers=HTML)
    assert (await fetcher.fetch("https://www.m.go.th/laws")).outcome == "ok"
    assert (await fetcher.fetch("http://www.m.go.th/anonymouse/home")).outcome == "robots_unreachable"
    assert fetcher.gave_up("m.go.th") is None  # the site is still crawled
    assert (await fetcher.fetch("https://www.m.go.th/home")).outcome == "ok"


@respx.mock
async def test_a_site_whose_only_robots_file_is_unreachable_is_still_left_alone(fetcher):
    import httpx

    respx.get("https://n.go.th/robots.txt").mock(side_effect=httpx.ConnectTimeout("down"))
    assert (await fetcher.fetch("https://n.go.th/a")).outcome == "robots_unreachable"
    assert fetcher.gave_up("n.go.th") == "robots_unreachable"


@respx.mock
async def test_an_unreachable_http_address_seen_first_does_not_end_the_crawl_either(fetcher):
    import httpx

    respx.get("http://www.d.go.th/robots.txt").mock(side_effect=httpx.ConnectTimeout("port 80 closed"))
    respx.get("https://www.d.go.th/robots.txt").respond(404)
    respx.get("https://www.d.go.th/th/license").respond(200, html="<p>license</p>", headers=HTML)
    assert (await fetcher.fetch("http://www.d.go.th/th/e-form/")).outcome == "robots_unreachable"
    assert fetcher.gave_up("d.go.th") is None
    assert (await fetcher.fetch("https://www.d.go.th/th/license")).outcome == "ok"


def test_content_signals_are_read_from_the_group_that_applies_to_us():
    from bkk_ingest.fetcher import content_signals

    cloudflare = """# comments
User-agent: *
Content-Signal: search=yes,ai-train=no,use=reference
Allow: /
User-agent: ClaudeBot
Disallow: /
"""
    assert content_signals(cloudflare, "bkk-all-in-one-crawler") == {
        "search": "yes",
        "ai-train": "no",
        "use": "reference",
    }
    ours = "User-agent: *\nContent-Signal: ai-input=yes\n\nUser-agent: bkk-all-in-one-crawler\nContent-Signal: ai-input=no\n"
    assert content_signals(ours, "bkk-all-in-one-crawler")["ai-input"] == "no"
    assert content_signals("User-agent: *\nDisallow:\n", "bkk-all-in-one-crawler") == {}


@respx.mock
async def test_a_site_that_says_ai_input_no_is_not_read(fetcher):
    respx.get("https://s.go.th/robots.txt").respond(
        200, text="User-agent: *\nContent-Signal: search=yes, ai-input=no\nAllow: /\n"
    )
    respx.get("https://t.go.th/robots.txt").respond(
        200, text="User-agent: *\nContent-Signal: search=yes,ai-train=no,use=reference\nAllow: /\n"
    )
    respx.get("https://t.go.th/a").respond(200, html="<p>ok</p>", headers=HTML)
    assert (await fetcher.fetch("https://s.go.th/a")).outcome == "robots_disallowed"
    assert (await fetcher.fetch("https://t.go.th/a")).outcome == "ok"  # ai-train=no: we never train
