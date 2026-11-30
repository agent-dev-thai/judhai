"""The domain trust rule. See docs/spec/06-index-and-trust.md § Trust policy."""

from urllib.parse import urlsplit

GOV_SUFFIXES = (".go.th", ".รัฐบาล.ไทย", ".xn--12co0c3b4eva.xn--o3cw4h")


def host_of(url: str) -> str:
    """Lower-cased host of a URL, without port or a leading `www.`."""
    host = (urlsplit(url if "//" in url else f"//{url}").hostname or "").lower().rstrip(".")
    return host[4:] if host.startswith("www.") else host


def is_gov_suffix(host: str) -> bool:
    """True when the host is under `.go.th` (tier T1). Decided by suffix, never by a model."""
    host = host.lower().rstrip(".")
    return any(host.endswith(suffix) for suffix in GOV_SUFFIXES)
