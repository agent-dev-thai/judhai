"""Copy the local index to the hosted database that the deployed app reads.

The copy goes table by table in small batches, each in its own transaction, and always continues
after the last row the remote already holds. A dropped connection (laptop asleep, network gone) costs
one batch, not the whole copy: the script reconnects and carries on until every table matches.

    uv run python scripts/push_index.py            # replace the remote index with the local one
    uv run python scripts/push_index.py --resume   # continue an interrupted copy without emptying first

Reads DATABASE_URL (local) and REMOTE_DATABASE_URL from .env. The local database is not changed.
Application tables on the remote (reports, cases, feedback, usage_daily) are kept.
"""

import argparse
import re
import sys
import time
from pathlib import Path

import psycopg
from psycopg import sql

ROOT = Path(__file__).resolve().parent.parent
LOCAL_DEFAULT = "postgresql://bkk:bkk@localhost:5433/bkk"
# (table, primary key, rows per batch), parents before children. A chunk row carries a 1,024-number
# vector, so its batches are small enough to send in a few seconds.
TABLES = [
    ("domains", "domain", 2000),
    ("domain_candidates", "domain", 2000),
    ("meta", "key", 2000),
    ("pages", "url", 2000),
    ("documents", "id", 300),
    ("chunks", "id", 100),
]
RETRY_SECONDS = 5


def say(message: str) -> None:
    print(f"{time.strftime('%F %T')} {message}", flush=True)


def env(name: str) -> str:
    for line in (ROOT / ".env").read_text().splitlines():
        if line.startswith(f"{name}="):
            return re.sub(r"\s*#.*$", "", line.split("=", 1)[1]).strip().strip("\"'")
    return ""


def connect(url: str) -> psycopg.Connection:
    # Keepalives make a dead connection fail within seconds instead of hanging.
    return psycopg.connect(
        url, connect_timeout=15, keepalives=1, keepalives_idle=5, keepalives_interval=3, keepalives_count=3
    )


def key_expr(local: psycopg.Connection, table: str, key: str) -> sql.Composable:
    """The key to page by. Text keys are compared byte-wise so both databases agree on the order."""
    kind = local.execute(
        "select data_type from information_schema.columns where table_schema = 'public' and table_name = %s"
        " and column_name = %s",
        (table, key),
    ).fetchone()
    if kind and kind[0] == "text":
        return sql.SQL('{} collate "C"').format(sql.Identifier(key))
    return sql.Identifier(key)


def columns(local: psycopg.Connection, table: str) -> sql.Composable:
    names = [
        row[0]
        for row in local.execute(
            "select column_name from information_schema.columns where table_schema = 'public'"
            " and table_name = %s and is_generated = 'NEVER' order by ordinal_position",
            (table,),
        )
    ]
    return sql.SQL(", ").join(sql.Identifier(name) for name in names)


def prepare(remote: psycopg.Connection) -> None:
    """Empty index tables with the current schema, in one transaction."""
    with remote.transaction():
        remote.execute("create extension if not exists vector")
        for table, _, _ in reversed(TABLES):
            remote.execute(sql.SQL("drop table if exists {}").format(sql.Identifier(table)))
        remote.execute((ROOT / "infra" / "schema.sql").read_text())  # type: ignore[arg-type]


def copy_table(local: psycopg.Connection, remote: psycopg.Connection, table: str, key: str, size: int) -> None:
    name, key_sql, cols = sql.Identifier(table), key_expr(local, table, key), columns(local, table)
    total = local.execute(sql.SQL("select count(*) from {}").format(name)).fetchone()[0]  # type: ignore[index]
    batches = 0
    while True:
        after = remote.execute(sql.SQL("select max({}) from {}").format(key_sql, name)).fetchone()[0]  # type: ignore[index]
        remote.rollback()
        newer = sql.SQL("") if after is None else sql.SQL("where {} > {}").format(key_sql, sql.Literal(after))
        keys = local.execute(
            sql.SQL("select {} from {} {} order by 1 limit {}").format(key_sql, name, newer, sql.Literal(size))
        ).fetchall()
        if not keys:
            break
        upto = sql.SQL("{} <= {}").format(key_sql, sql.Literal(keys[-1][0]))
        where = sql.SQL("where {}").format(upto) if after is None else sql.SQL("{} and {}").format(newer, upto)
        with local.cursor().copy(sql.SQL("copy (select {} from {} {}) to stdout").format(cols, name, where)) as out:
            data = b"".join(bytes(block) for block in out)
        with remote.cursor() as cursor, cursor.copy(sql.SQL("copy {} ({}) from stdin").format(name, cols)) as into:
            into.write(data)
        remote.commit()
        batches += 1
        if batches % 10 == 0:
            done = remote.execute(sql.SQL("select count(*) from {}").format(name)).fetchone()[0]  # type: ignore[index]
            remote.rollback()
            say(f"{table}: {done} of {total} rows")
    say(f"{table}: done ({total} rows)")


def finish(local: psycopg.Connection, remote: psycopg.Connection) -> str:
    """Check every table arrived whole, move the id counters on, and describe the remote."""
    for table, _, _ in TABLES:
        count = sql.SQL("select count(*) from {}").format(sql.Identifier(table))
        here, there = local.execute(count).fetchone()[0], remote.execute(count).fetchone()[0]  # type: ignore[index]
        if here != there:
            raise SystemExit(f"{table}: local has {here} rows, remote has {there}. Run again without --resume.")
    for table in ("documents", "chunks"):
        remote.execute(
            sql.SQL("select setval(pg_get_serial_sequence({}, 'id'), greatest((select max(id) from {}), 1))").format(
                sql.Literal(table), sql.Identifier(table)
            )
        )
    remote.commit()
    return remote.execute(  # type: ignore[index]
        "select 'remote now has ' || (select count(*) from documents) || ' pages, ' || (select count(*) from chunks)"
        " || ' chunks, ' || pg_size_pretty(pg_database_size(current_database()))"
    ).fetchone()[0]


def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__.split("\n")[0])
    parser.add_argument("--resume", action="store_true", help="continue an interrupted copy; do not empty first")
    parser.add_argument("--hours", type=float, default=12.0, help="give up after this long (default 12)")
    args = parser.parse_args()
    remote_url = env("REMOTE_DATABASE_URL")
    if not remote_url:
        print("REMOTE_DATABASE_URL is not set in .env", file=sys.stderr)
        return 1
    local_url = env("DATABASE_URL")
    if not local_url.startswith("postgres") or "+" in local_url.split("://")[0]:
        local_url = LOCAL_DEFAULT

    prepared, deadline, failures = args.resume, time.time() + args.hours * 3600, 0
    while True:
        try:
            with connect(local_url) as local, connect(remote_url) as remote:
                local.autocommit = True
                if not prepared:
                    say("emptying the remote index tables")
                    prepare(remote)
                    prepared = True
                for table, key, size in TABLES:
                    copy_table(local, remote, table, key, size)
                summary = finish(local, remote)
            say(f"finished after {failures} interruption(s)")
            print(summary, flush=True)
            return 0
        except (psycopg.OperationalError, psycopg.InterfaceError, OSError) as error:
            failures += 1
            if time.time() > deadline:
                say(f"gave up after {args.hours} hours; the remote index is INCOMPLETE. Run again with --resume.")
                return 2
            if failures <= 3 or failures % 20 == 0:
                say(f"connection lost ({type(error).__name__}); continuing from where the remote is ({failures})")
            time.sleep(RETRY_SECONDS)


if __name__ == "__main__":
    sys.exit(main())
