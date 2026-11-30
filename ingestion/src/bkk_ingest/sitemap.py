"""Read sitemap.xml (and sitemap indexes) for one domain, under the same fetch rules as pages."""

import gzip
import logging
from collections.abc import Callable

from lxml import etree

from .fetcher import Fetcher
from .urls import canonicalise

log = logging.getLogger(__name__)

MAX_SITEMAPS = 20
MAX_URLS = 20_000
_PARSER = etree.XMLParser(resolve_entities=False, no_network=True, recover=True, huge_tree=False)


def parse_sitemap(body: bytes) -> tuple[list[str], list[str]]:
    """(page URLs, child sitemap URLs) from one sitemap or sitemap index document."""
    if body[:2] == b"\x1f\x8b":
        try:
            body = gzip.decompress(body)[: 50 * 1024 * 1024]
        except OSError:
            return [], []
    try:
        root = etree.fromstring(body, _PARSER)
    except etree.XMLSyntaxError:
        return [], []
    if root is None:
        return [], []
    locs = [str(t).strip() for t in root.xpath("//*[local-name()='loc']/text()")]
    if etree.QName(root).localname == "sitemapindex":
        return [], locs
    return locs, []


async def discover(fetcher: Fetcher, home: str, domain_ok: Callable[[str], bool]) -> list[str]:
    """Page URLs listed in the domain's sitemaps: robots.txt `Sitemap:` lines first, then /sitemap.xml."""
    origin = home.rstrip("/").split("/", 3)
    base = "/".join(origin[:3])
    queue = fetcher.sitemaps(home) or [f"{base}/sitemap.xml"]
    seen: set[str] = set()
    pages: list[str] = []
    while queue and len(seen) < MAX_SITEMAPS and len(pages) < MAX_URLS:
        url = canonicalise(queue.pop(0), home)
        if url is None or url in seen or not domain_ok(url):
            continue
        seen.add(url)
        result = await fetcher.fetch(url, any_type=True)
        if result.outcome != "ok":
            continue
        found, children = parse_sitemap(result.body)
        queue.extend(children)
        pages.extend(found)
    return pages[:MAX_URLS]
