"""Async Postgres pool with pgvector support."""

from collections.abc import AsyncIterator
from contextlib import asynccontextmanager
from typing import Any

from pgvector.psycopg import register_vector_async
from psycopg import AsyncConnection
from psycopg.rows import DictRow, dict_row
from psycopg_pool import AsyncConnectionPool

from .config import get_settings, repo_root

Conn = AsyncConnection[DictRow]
_pool: AsyncConnectionPool[Conn] | None = None


async def _configure(conn: AsyncConnection[Any]) -> None:
    await register_vector_async(conn)


async def open_pool(min_size: int = 1, max_size: int = 10, wait_seconds: float = 30.0) -> AsyncConnectionPool[Conn]:
    """Open the shared pool once. Requires the `vector` extension to exist (see `apply_schema`)."""
    global _pool
    if _pool is None:
        _pool = AsyncConnectionPool(
            get_settings().database_url,
            min_size=min_size,
            max_size=max_size,
            timeout=wait_seconds,  # how long a caller waits for a free connection
            kwargs={"row_factory": dict_row, "autocommit": True},
            configure=_configure,
            open=False,
        )
        await _pool.open(wait=True, timeout=15)
    return _pool


async def close_pool() -> None:
    global _pool
    if _pool is not None:
        await _pool.close()
        _pool = None


@asynccontextmanager
async def connection() -> AsyncIterator[Conn]:
    pool = await open_pool()
    async with pool.connection() as conn:
        yield conn


async def apply_schema() -> None:
    """Run `infra/schema.sql`. Safe to run again: every statement is `if not exists`."""
    sql = (repo_root() / "infra" / "schema.sql").read_text(encoding="utf-8")
    async with await AsyncConnection.connect(get_settings().database_url, autocommit=True) as conn:
        await conn.execute(sql)  # type: ignore[arg-type]
