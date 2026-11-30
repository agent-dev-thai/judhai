"""Crawl constants and the two YAML files that tune the gates (`url_filters.yaml`, `topics.yaml`)."""

import re
from dataclasses import dataclass
from functools import lru_cache
from pathlib import Path
from typing import Any
from urllib.parse import urlsplit

import yaml
from bkk_core.config import repo_root

# --- politeness (docs/reference/build-prompt-v2.md §8, docs/spec/06-index-and-trust.md § Crawler) ---
USER_AGENT_TOKEN = "bkk-all-in-one-crawler"
MIN_DELAY_S = 2.0  # between two requests to the same domain
TIMEOUT_S = 20.0
TOTAL_TIMEOUT_S = 90.0  # hard stop for one slow download
RETRIES = 3  # on 5xx and timeouts only
BACKOFF_S = 2.0  # 2 s, 4 s, 8 s
MAX_REDIRECTS = 5
MAX_CRAWL_DELAY_S = 30.0  # a robots.txt asking for more is honoured by skipping the domain
MAX_HTML_BYTES = 5 * 1024 * 1024
MAX_PDF_BYTES = 10 * 1024 * 1024
MAX_PDF_PAGES = 150
BLOCKS_BEFORE_GIVING_UP = 3  # consecutive 401/403 answers from one domain
ERRORS_BEFORE_GIVING_UP = 5  # consecutive timeouts / 5xx / network errors from one domain

# --- pipeline ---
INDEXED_KINDS = ("service_info", "contact", "regulation")
CLASSIFIER_TEXT_CHARS = 5000
EMBED_BATCH = 32
PROVIDER_ERRORS_BEFORE_STOP = 12  # provider outages in a row (HTTP or network failures), not unusable replies
SPAM_PAGES_BEFORE_FLAG = 3  # model-judged spam pages on one domain before the whole domain is flagged


@dataclass(frozen=True)
class TierLimits:
    max_pages: int
    max_depth: int


TIERS = {"A": TierLimits(2000, 4), "B": TierLimits(500, 3), "C": TierLimits(30, 1)}


class ConfigError(RuntimeError):
    """The crawler is not allowed to start with this configuration."""


def user_agent(contact: str) -> str:
    if not contact.strip():
        raise ConfigError("CRAWLER_CONTACT is empty. Set it in .env; the crawler does not run anonymously.")
    return f"{USER_AGENT_TOKEN}/0.1 (hackathon research; contact: {contact.strip()})"


def database_name(database_url: str) -> str:
    """Database name only, so the URL (which holds a password) is never printed."""
    return urlsplit(database_url).path.lstrip("/")


@dataclass(frozen=True)
class Filters:
    skip_extensions: frozenset[str]
    drop_query_params: tuple[str, ...]
    skip_patterns: tuple[tuple[str, re.Pattern[str]], ...]  # (reason, pattern), matched on path?query
    spam_keywords: tuple[str, ...]
    spam_min_hits: int
    min_text_chars: int
    never_candidate_hosts: frozenset[str]


def _ingestion_dir() -> Path:
    return repo_root() / "ingestion"


def _read_yaml(path: Path) -> dict[str, Any]:
    data = yaml.safe_load(path.read_text(encoding="utf-8")) or {}
    if not isinstance(data, dict):
        raise ConfigError(f"{path.name}: expected a mapping at the top level")
    return data


@lru_cache
def load_filters(path: Path | None = None) -> Filters:
    data = _read_yaml(path or _ingestion_dir() / "url_filters.yaml")
    patterns = tuple(
        (str(reason), re.compile(str(pattern), re.IGNORECASE))
        for reason, items in (data.get("skip_patterns") or {}).items()
        for pattern in items or []
    )
    return Filters(
        skip_extensions=frozenset(str(e).lower().lstrip(".") for e in data.get("skip_extensions") or []),
        drop_query_params=tuple(str(p).lower() for p in data.get("drop_query_params") or []),
        skip_patterns=patterns,
        spam_keywords=tuple(str(k).lower() for k in data.get("spam_keywords") or []),
        spam_min_hits=int(data.get("spam_min_hits", 3)),
        min_text_chars=int(data.get("min_text_chars", 200)),
        never_candidate_hosts=frozenset(str(h).lower() for h in data.get("never_candidate_hosts") or []),
    )


@lru_cache
def load_topics(path: Path | None = None) -> dict[str, tuple[str, ...]]:
    """Topic id → keyword hints. The ids are the fixed list the classifier may choose from."""
    data = _read_yaml(path or _ingestion_dir() / "topics.yaml")
    topics: dict[str, tuple[str, ...]] = {}
    for item in data.get("topics") or []:
        topics[str(item["id"])] = tuple(str(k).lower() for k in item.get("keywords") or [])
    return topics
