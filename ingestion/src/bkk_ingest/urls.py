"""URL canonicalisation and the pre-fetch URL filter."""

import re
from typing import Any
from urllib.parse import parse_qsl, quote, unquote, urljoin, urlsplit, urlunsplit

from bkk_core.trust import host_of

from .settings import Filters

_SAFE_PATH = "/%:@!$&'()*+,;=~-._"
_SAFE_QUERY = "/%:@!$'()*+,;=~-._?&"
_SESSION_IN_PATH = re.compile(r";jsessionid=[^/?#]*", re.IGNORECASE)
_EXTENSION = re.compile(r"\.([A-Za-z0-9]{1,5})$")
MAX_URL_CHARS = 500


def _dropped(name: str, drop: tuple[str, ...]) -> bool:
    name = name.lower()
    return any(name.startswith(d[:-1]) if d.endswith("*") else name == d for d in drop)


def canonicalise(url: str, base: str | None = None, drop_params: tuple[str, ...] = ()) -> str | None:
    """Absolute http(s) URL with no fragment, default port, session id or tracking parameters.

    Returns None for anything that is not a crawlable web address (mailto:, javascript:, ...).
    """
    url = url.strip()
    if not url or url.startswith("#"):
        return None
    try:
        parts = urlsplit(urljoin(base, url) if base else url)
        host = (parts.hostname or "").lower().rstrip(".")
        port = parts.port
    except ValueError:
        return None
    if parts.scheme not in ("http", "https") or "." not in host or parts.username or parts.password:
        return None
    if port and port != {"http": 80, "https": 443}[parts.scheme]:
        host = f"{host}:{port}"
    path = quote(_SESSION_IN_PATH.sub("", parts.path) or "/", safe=_SAFE_PATH)
    pairs = [p for p in parts.query.split("&") if p and not _dropped(p.split("=", 1)[0], drop_params)]
    query = quote("&".join(pairs), safe=_SAFE_QUERY)
    result = urlunsplit((parts.scheme, host, path, query, ""))
    return result if len(result) <= MAX_URL_CHARS else None


def url_filter_reason(url: str, filters: Filters) -> str | None:
    """Why this URL must not be fetched (`file_type`, `login`, `procurement`, ...), or None."""
    parts = urlsplit(url)
    path = unquote(parts.path)
    extension = _EXTENSION.search(path)
    if extension and extension.group(1).lower() in filters.skip_extensions:
        return "file_type"
    target = f"{path}?{unquote(parts.query)}" if parts.query else path
    for reason, pattern in filters.skip_patterns:
        if pattern.search(target):
            return reason
    return None


def is_under(host: str, parent: str) -> bool:
    return host == parent or host.endswith("." + parent)


_REDIRECT_PARAMS = ("url", "u", "link", "redirect", "redirect_url", "target", "goto")


def unwrap_redirector(url: str) -> str:
    """`https://a.go.th/link_portal?url=https://b.go.th/office` → `https://b.go.th/office`.

    Some sites route every outbound link through a redirect script. The wrapped address is the real
    link, and it goes through the same trust checks as any other link; the script itself is not fetched.
    """
    for key, value in parse_qsl(urlsplit(url).query):
        if key.lower() in _REDIRECT_PARAMS and value.startswith(("http://", "https://")):
            return canonicalise(value) or url
    return url


# A site's page budget is small next to its size, and news archives are usually the biggest part of it.
# Pages that look like services are fetched first; pages that look like news or galleries last.
_PREFER = re.compile(
    r"service|บริการ|คู่มือ|manual|guide|ขั้นตอน|how-?to|faq|คำถาม|ถามตอบ|ติดต่อ|contact|แบบฟอร์ม|แบบคำขอ|form|"
    r"download|ดาวน์โหลด|ใบอนุญาต|licen[cs]e|permit|ทะเบียน|regist|บัตร|ภาษี|tax|ค่าธรรมเนียม|fee|สิทธิ|สวัสดิการ|"
    r"welfare|benefit|ข้อมูลบริการ|ประชาชน|citizen|e-?service|callcenter|สายด่วน|หนังสือเดินทาง|passport|visa|วีซ่า",
    re.I,
)
_DEFER = re.compile(
    r"news|ข่าว|activit|กิจกรรม|atical|article|prakard|prakat|ประกาศ|gallery|แกลเลอรี|ภาพ|photo|album|blog|press|ประชาสัมพันธ์|"
    r"announce|event|book|วารสาร|journal|รายงาน|report|archive|video|วีดีโอ|วิดีโอ|ผู้บริหาร|executive|"
    r"/(19|20|25)\d\d/|[?&]page=\d",
    re.I,
)


def url_priority(url: str, link_text: str = "") -> int:
    """+1 for a likely service page, -1 for likely news or media, 0 otherwise. A guess that only orders the queue."""
    parts = urlsplit(url)
    haystack = f"{unquote(parts.path)} {unquote(parts.query)} {link_text}"
    score = 0
    if _PREFER.search(haystack):
        score += 1
    if _DEFER.search(haystack):
        score -= 1
    return score


def path_allowed(url: str, overrides: dict[str, dict[str, Any]]) -> bool:
    """False when seeds.yaml limits this URL's host to some paths (`allow_paths`) and the URL is outside them.
    A large foreign government site is read only in its visa sections, never as a whole."""
    allow = (overrides.get(host_of(url) or "", {}) or {}).get("allow_paths") or ()
    if not allow:
        return True
    path = urlsplit(url).path
    return any(path == prefix.rstrip("/") or path.startswith(prefix) for prefix in allow)
