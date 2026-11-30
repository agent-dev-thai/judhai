#!/bin/sh
# Copy the local index to the hosted database that the deployed app reads.
#
# Reads REMOTE_DATABASE_URL from .env. Replaces the remote index tables (domains, pages, documents,
# chunks, meta, domain_candidates) with the local ones; application tables on the remote are kept.
# Run it again after each crawl. The local database is not changed.
#
# The copy is sent in small batches and continues after a dropped connection (scripts/push_index.py).
# Pass --resume to carry on an interrupted copy without emptying the remote first.
set -eu
cd "$(dirname "$0")/.."
exec uv run python scripts/push_index.py "$@"
