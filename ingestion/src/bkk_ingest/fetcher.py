"""Polite fetching: robots.txt, one request at a time per domain, a delay between them, retries, size caps.

A block is honoured, never worked around: 401/403/429 and robots.txt rules are recorded and the
caller moves on. Redirects are followed by hand so that every hop passes the same checks.
"""

import asyncio
import logging
import re
import ssl
import time
from collections.abc import Awaitable, Callable
from dataclasses import dataclass, field
from typing import Any, Protocol
from urllib.parse import urlsplit

import httpx
import truststore
from bkk_core.trust import host_of
from protego import Protego

from . import settings as S
from .urls import canonicalise

log = logging.getLogger(__name__)

_REDIRECTS = {301, 302, 303, 307, 308}
_REFRESH_URL = re.compile(r"^\s*\d+\s*;\s*url\s*=\s*['\"]?([^'\"]+)", re.IGNORECASE)
_MAX_ROBOTS_BYTES = 500_000


class RendererLike(Protocol):
    async def render(self, url: str) -> Any: ...

    async def aclose(self) -> None: ...


@dataclass
class Fetched:
    url: str  # the URL that was asked for
    final_url: str  # after same-site redirects
    status: int  # HTTP status, 0 when no response was read
    # ok | not_modified | gone | blocked | throttled | http_error | timeout | network_error | too_large |
    # unsupported_type | redirect_out | redirect_refused | too_many_redirects | robots_disallowed | robots_unreachable |
    # crawl_delay_too_long
    outcome: str
    media: str = ""  # html | pdf | other
    content_type: str = ""
    body: bytes = b""
    etag: str | None = None
    last_modified: str | None = None
    redirect_to: str | None = None
    x_robots: str = ""
    detail: str = ""

    @property
    def reason(self) -> str:
        """Short label for reports and `pages.kind`."""
        if self.outcome in ("http_error", "blocked", "throttled") and self.status:
            return f"http_{self.status}"
        return self.outcome


@dataclass
class _Robots:
    state: str  # ok | missing | blocked | slow
    rules: Protego | None = None
    sitemaps: list[str] = field(default_factory=list)
    detail: str = ""
    no_ai_input: bool = False  # Content-Signal says ai-input=no: the site's text must not reach a model


def content_signals(robots_txt: str, token: str) -> dict[str, str]:
    """Content-Signal values (https://contentsignals.org) in the robots.txt groups that apply to us: a group
    naming our user-agent token, else the `*` group. {"search": "yes", "ai-train": "no", ...}"""
    groups: list[tuple[set[str], dict[str, str]]] = []
    agents: set[str] = set()
    signals: dict[str, str] = {}
    in_agents = False
    for raw in robots_txt.splitlines():
        line = raw.split("#", 1)[0].strip()
        if ":" not in line:
            continue
        key, value = (part.strip() for part in line.split(":", 1))
        key = key.lower()
        if key == "user-agent":
            if not in_agents:
                agents, signals = set(), {}
                groups.append((agents, signals))
            agents.add(value.lower())
            in_agents = True
            continue
        in_agents = False
        if key == "content-signal" and groups:
            for pair in value.split(","):
                if "=" in pair:
                    name, setting = (x.strip().lower() for x in pair.split("=", 1))
                    signals[name] = setting
    mine = [s for a, s in groups if token.lower() in a]
    star = [s for a, s in groups if "*" in a]
    chosen: dict[str, str] = {}
    for found in mine or star:
        chosen.update(found)
    return chosen


@dataclass
class _Site:
    lock: asyncio.Lock = field(default_factory=asyncio.Lock)
    last_request: float = float("-inf")
    delay: float = S.MIN_DELAY_S
    blocks: int = 0  # consecutive 401/403; a 429 jumps straight to the limit
    errors: int = 0  # consecutive timeouts / 5xx / network errors
    robots_ok: bool | None = None
    robots_state: str = ""  # ok | missing | blocked | slow, once robots.txt has been read


def _media(content_type: str, url: str) -> str:
    main = content_type.split(";")[0].strip().lower()
    if main in ("text/html", "application/xhtml+xml"):
        return "html"
    is_pdf_url = urlsplit(url).path.lower().endswith(".pdf")
    if main == "application/pdf" or (is_pdf_url and main in ("application/octet-stream", "application/x-download")):
        return "pdf"
    return "other" if main else ""


class Fetcher:
    def __init__(
        self,
        contact: str,
        *,
        min_delay: float = S.MIN_DELAY_S,
        timeout: float = S.TIMEOUT_S,
        retries: int = S.RETRIES,
        clock: Callable[[], float] = time.monotonic,
        sleep: Callable[[float], Awaitable[None]] = asyncio.sleep,
        redirect_guard: Callable[[str], str | None] | None = None,
        delays: dict[str, float] | None = None,
        renderer: "RendererLike | None" = None,
        render_domains: frozenset[str] = frozenset(),
    ) -> None:
        self.min_delay, self.retries = min_delay, retries
        self._delays = delays or {}  # domain -> seconds between requests, for sites that need a slower pace
        # Sites whose pages are empty until their scripts run are read in a browser (see render.py).
        self._renderer, self._render_domains = renderer, render_domains
        # Reason a redirect target must not be fetched (e.g. a login page), checked on every hop.
        self._redirect_guard = redirect_guard
        self._clock, self._sleep = clock, sleep
        self._sites: dict[str, _Site] = {}
        self._robots_cache: dict[str, _Robots] = {}
        self._client = httpx.AsyncClient(
            headers={
                "User-Agent": S.user_agent(contact),  # raises when the contact is empty
                "Accept": "text/html,application/xhtml+xml,application/pdf;q=0.9,*/*;q=0.1",
                "Accept-Language": "th,en;q=0.8",
            },
            timeout=httpx.Timeout(timeout),
            follow_redirects=False,
            # Certificates are checked against the operating system's trust store, as a browser does. Some
            # official sites send an incomplete certificate chain (dcy.go.th on 2026-11-27): the system
            # completes it, Python's bundled list cannot, and the site looked unreachable. Bad, expired or
            # self-signed certificates are still refused.
            verify=truststore.SSLContext(ssl.PROTOCOL_TLS_CLIENT),
        )

    async def aclose(self) -> None:
        await self._client.aclose()
        if self._renderer is not None:
            await self._renderer.aclose()

    # ---- what the crawler asks about a domain ----

    def _site(self, domain: str) -> _Site:
        if domain not in self._sites:
            self._sites[domain] = _Site(delay=max(self.min_delay, self._delays.get(domain, 0.0)))
        return self._sites[domain]

    def robots_ok(self, domain: str) -> bool | None:
        """True: robots.txt read (or absent) and the site answers us. False: disallowed, blocked or throttled."""
        return self._site(domain).robots_ok

    def gave_up(self, domain: str) -> str | None:
        """Why this domain should be left alone for the rest of the run, or None."""
        site = self._site(domain)
        if site.robots_state == "blocked":
            return "robots_unreachable"
        if site.robots_state == "slow":
            return "crawl_delay_too_long"
        if site.blocks >= S.BLOCKS_BEFORE_GIVING_UP:
            return "blocked_or_throttled"
        if site.errors >= S.ERRORS_BEFORE_GIVING_UP:
            return "repeated_errors"
        return None

    def sitemaps(self, url: str) -> list[str]:
        parts = urlsplit(url)
        robots = self._robots_cache.get(f"{parts.scheme}://{parts.netloc}")
        return list(robots.sitemaps) if robots else []

    # ---- fetching ----

    async def fetch(
        self,
        url: str,
        *,
        etag: str | None = None,
        last_modified: str | None = None,
        follow: Callable[[str], bool] | None = None,
        any_type: bool = False,
    ) -> Fetched:
        """GET one URL under the crawl rules. `follow` decides which redirect targets may be followed
        (default: the same domain only); a refused target comes back as `redirect_out`."""
        start_domain = host_of(url)
        follow = follow or (lambda target: host_of(target) == start_domain)
        headers = {}
        if etag:
            headers["If-None-Match"] = etag
        if last_modified:
            headers["If-Modified-Since"] = last_modified
        current = url
        for _ in range(S.MAX_REDIRECTS + 1):
            site = self._site(host_of(current))
            async with site.lock:  # one request at a time per domain
                robots = await self._robots(current, site)
                if robots.state in ("blocked", "slow"):
                    outcome = "robots_unreachable" if robots.state == "blocked" else "crawl_delay_too_long"
                    return Fetched(url, current, 0, outcome, detail=robots.detail)
                if robots.no_ai_input or (
                    robots.rules is not None and not robots.rules.can_fetch(current, S.USER_AGENT_TOKEN)
                ):
                    return Fetched(url, current, 0, "robots_disallowed")
                result = await self._request(site, current, headers, any_type)
                self._note(site, result)
                if result.outcome == "ok" and result.media == "html" and host_of(current) in self._render_domains:
                    await self._render(result)
            result.url = url
            if result.outcome != "redirect":
                return result
            target = canonicalise(result.redirect_to or "", current)
            if target is None:
                result.outcome, result.detail = "http_error", "redirect without a usable target"
                return result
            refused = self._redirect_guard(target) if self._redirect_guard else None
            if refused:
                result.outcome, result.redirect_to, result.detail = "redirect_refused", target, refused
                return result
            if not follow(target):
                result.outcome, result.redirect_to = "redirect_out", target
                return result
            current, headers = target, {}
        return Fetched(url, current, 0, "too_many_redirects")

    async def _render(self, result: Fetched) -> None:
        """Replace the shell the server sent with the page as a browser shows it. Called with the site lock
        held, after the plain GET was allowed and answered, so every crawl rule has already been applied."""
        if self._renderer is None:
            return
        rendered = await self._renderer.render(result.final_url)
        if rendered is None:
            result.outcome, result.body, result.detail = "network_error", b"", "the browser could not load the page"
            return
        landed = canonicalise(rendered.final_url, result.final_url) or result.final_url
        refused = self._redirect_guard(landed) if self._redirect_guard else None
        if refused:  # the page's scripts sent the browser to a login page
            result.outcome, result.body, result.redirect_to, result.detail = "redirect_refused", b"", landed, refused
            return
        if host_of(landed) != host_of(result.final_url):
            result.outcome, result.body, result.redirect_to = "redirect_out", b"", landed
            return
        body = rendered.html.encode("utf-8")
        if len(body) > S.MAX_HTML_BYTES:
            result.outcome, result.body = "too_large", b""
            return
        result.body, result.final_url = body, landed

    def _note(self, site: _Site, result: Fetched) -> None:
        if result.outcome == "throttled":
            site.blocks = S.BLOCKS_BEFORE_GIVING_UP
        elif result.outcome == "blocked":
            site.blocks += 1
        elif result.outcome in ("timeout", "network_error") or result.status >= 500:
            site.errors += 1
        elif result.status:
            site.blocks = site.errors = 0
        if site.blocks >= S.BLOCKS_BEFORE_GIVING_UP:
            site.robots_ok = False

    async def _robots(self, url: str, site: _Site) -> _Robots:
        """robots.txt for the URL's origin, fetched once. Called with the site lock held."""
        parts = urlsplit(url)
        origin = f"{parts.scheme}://{parts.netloc}"
        if origin in self._robots_cache:
            return self._robots_cache[origin]
        robots_url = f"{origin}/robots.txt"
        result = Fetched(robots_url, robots_url, 0, "network_error")
        for _ in range(S.MAX_REDIRECTS):
            result = await self._request(site, robots_url, {}, any_type=True, cap=_MAX_ROBOTS_BYTES)
            target = canonicalise(result.redirect_to or "", robots_url) if result.outcome == "redirect" else None
            if target is None or host_of(target) != host_of(robots_url):
                break
            robots_url = target
        if result.outcome == "ok":
            rules = Protego.parse(result.body.decode("utf-8", errors="ignore"))
            delay = rules.crawl_delay(S.USER_AGENT_TOKEN) or 0.0
            if delay > S.MAX_CRAWL_DELAY_S:
                robots = _Robots("slow", detail=f"robots.txt asks for {delay:.0f} s between requests")
            else:
                site.delay = max(site.delay, float(delay))
                robots = _Robots("ok", rules, [str(s) for s in rules.sitemaps])
                # Our answers are written by a model from the pages it is given: that is the "ai-input" use.
                # A site that says ai-input=no is not read at all.
                signals = content_signals(result.body.decode("utf-8", errors="ignore"), S.USER_AGENT_TOKEN)
                robots.no_ai_input = signals.get("ai-input") == "no"
                if robots.no_ai_input:
                    robots.detail = "robots.txt Content-Signal: ai-input=no"
        elif result.outcome in ("blocked", "throttled"):
            robots = _Robots("blocked", detail=f"robots.txt answered HTTP {result.status}")
        elif result.outcome in ("gone", "redirect") or 400 <= result.status < 500:
            robots = _Robots("missing")  # no robots.txt: nothing is disallowed
        else:
            robots = _Robots("blocked", detail=f"robots.txt unreachable ({result.reason})")
        self._robots_cache[origin] = robots
        if robots.state == "blocked" and parts.scheme == "http" and not site.robots_state:
            # The first link seen was http:// and plain http does not answer. Ask the https address
            # before deciding about the whole site (dlt.go.th's first queued page was such a link).
            secure = await self._robots(f"https://{parts.netloc}/", site)
            if secure.state in ("ok", "missing"):
                return robots
        if robots.state == "blocked" and site.robots_state in ("ok", "missing"):
            # Another address of this site (usually https) already answered. A link written as http:// to a
            # host that does not serve plain http must not end the crawl of the whole site: only URLs at
            # this address are refused (mol.go.th and dlt.go.th stopped this way on 2026-11-27).
            return robots
        site.robots_state = robots.state
        if site.robots_ok is None or robots.state in ("blocked", "slow"):
            root_allowed = robots.rules is None or robots.rules.can_fetch(f"{origin}/", S.USER_AGENT_TOKEN)
            site.robots_ok = robots.state in ("ok", "missing") and root_allowed
        return robots

    async def _pace(self, site: _Site) -> None:
        wait = site.last_request + site.delay - self._clock()
        if wait > 0:
            await self._sleep(wait)

    async def _request(
        self, site: _Site, url: str, headers: dict[str, str], any_type: bool, cap: int | None = None
    ) -> Fetched:
        """One GET with the per-domain delay and retries on 5xx and timeouts."""
        result = Fetched(url, url, 0, "network_error")
        for attempt in range(self.retries + 1):
            await self._pace(site)
            try:
                async with asyncio.timeout(S.TOTAL_TIMEOUT_S):
                    result = await self._once(url, headers, any_type, cap)
            except (httpx.TimeoutException, TimeoutError):
                result = Fetched(url, url, 0, "timeout")
            except (httpx.HTTPError, httpx.InvalidURL, ValueError) as exc:
                result = Fetched(url, url, 0, "network_error", detail=f"{type(exc).__name__}: {exc}"[:160])
            finally:
                site.last_request = self._clock()
            if not (result.outcome == "timeout" or result.status >= 500) or attempt == self.retries:
                break
            await self._sleep(S.BACKOFF_S * 2**attempt)
        return result

    async def _once(self, url: str, headers: dict[str, str], any_type: bool, cap: int | None) -> Fetched:
        async with self._client.stream("GET", url, headers=headers) as response:
            status = response.status_code
            content_type = response.headers.get("content-type", "")
            media = _media(content_type, url)
            result = Fetched(
                url,
                url,
                status,
                "http_error",
                media=media,
                content_type=content_type.split(";")[0].strip().lower(),
                etag=response.headers.get("etag"),
                last_modified=response.headers.get("last-modified"),
                x_robots=response.headers.get("x-robots-tag", "").lower(),
            )
            if status in _REDIRECTS:
                location = response.headers.get("location")
                if not location:  # some IIS sites send only "Refresh: 0;url=..."
                    match = _REFRESH_URL.match(response.headers.get("refresh", ""))
                    location = match.group(1).strip() if match else None
                result.outcome, result.redirect_to = "redirect", location
            elif status == 304:
                result.outcome = "not_modified"
            elif status in (404, 410):
                result.outcome = "gone"
            elif status in (401, 403):
                result.outcome = "blocked"
            elif status == 429:
                result.outcome = "throttled"
            if status != 200:
                return result
            if not any_type and media == "other":
                result.outcome = "unsupported_type"
                return result
            limit = cap or (S.MAX_PDF_BYTES if media == "pdf" else S.MAX_HTML_BYTES)
            declared = response.headers.get("content-length", "")
            if declared.isdigit() and int(declared) > limit:
                result.outcome = "too_large"
                return result
            parts: list[bytes] = []
            size = 0
            async for part in response.aiter_bytes():
                size += len(part)
                if size > limit:
                    result.outcome = "too_large"
                    return result
                parts.append(part)
            body = b"".join(parts)
            if not media:  # no Content-Type header: look at the first bytes
                head = body[:512].lstrip()
                result.media = "pdf" if head.startswith(b"%PDF-") else "html" if head.startswith(b"<") else "other"
                if not any_type and result.media == "other":
                    result.outcome = "unsupported_type"
                    return result
            elif result.media == "html" and body[:512].lstrip().startswith(b"%PDF-"):
                # A download link served under a page-like URL and labelled text/html is still a PDF.
                # Read as HTML it has no text, and the page was skipped as too short.
                result.media = "pdf"
            result.outcome, result.body = "ok", body
            return result
