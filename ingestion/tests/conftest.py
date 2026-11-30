"""Ingestion tests: fake providers, respx for HTTP, and a separate `bkk_test_ingest` database (never `bkk`)."""

import os

import psycopg
import pytest

BASE = os.environ.get("TEST_DATABASE_SERVER", "postgresql://bkk:bkk@localhost:5433")
TEST_DB = "bkk_test_ingest"
os.environ["DATABASE_URL"] = f"{BASE}/{TEST_DB}"
os.environ["LLM_PROVIDER"] = "fake"
os.environ["CRAWLER_CONTACT"] = "tests@example.org"
os.environ["EMBEDDING_DIM"] = "1024"


@pytest.fixture(scope="session")
def _test_database() -> None:
    with psycopg.connect(f"{BASE}/postgres", autocommit=True) as conn:
        if not conn.execute("select 1 from pg_database where datname = %s", (TEST_DB,)).fetchone():
            conn.execute(f"create database {TEST_DB}")


@pytest.fixture
async def db(_test_database):
    """A clean schema in bkk_test_ingest. Yields bkk_core.db."""
    from bkk_core import db as core_db
    from bkk_core.config import get_settings

    get_settings.cache_clear()
    assert get_settings().database_url.endswith(f"/{TEST_DB}")
    await core_db.close_pool()
    await core_db.apply_schema()
    async with core_db.connection() as conn:
        await conn.execute("truncate chunks, documents, pages, domain_candidates, domains, meta cascade")
    yield core_db
    await core_db.close_pool()


class FakeClock:
    """Monotonic clock driven by the fetcher's own sleeps, so delays are measured without waiting."""

    def __init__(self) -> None:
        self.now = 1000.0
        self.sleeps: list[float] = []

    def __call__(self) -> float:
        return self.now

    async def sleep(self, seconds: float) -> None:
        self.sleeps.append(seconds)
        self.now += seconds


@pytest.fixture
def clock() -> FakeClock:
    return FakeClock()


@pytest.fixture
async def fetcher(clock):
    from bkk_ingest.fetcher import Fetcher

    f = Fetcher("tests@example.org", clock=clock, sleep=clock.sleep)
    yield f
    await f.aclose()
