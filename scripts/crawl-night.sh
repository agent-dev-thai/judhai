#!/bin/sh
# Overnight indexing run: re-check seeds, then national sites (tier B), the long tail (tier C) and
# Bangkok in depth (tier A), then a database snapshot.
#
# Safe to stop (Ctrl-C or kill) and start again: the crawl resumes from the database and pages that
# did not change are not embedded again. Each step has its own time and model-spend limit; the spend
# limits below add up to USD 22.
#
#   nohup caffeinate -is sh scripts/crawl-night.sh >/dev/null 2>&1 &
#   tail -f snapshots/crawl-*.log
set -u
cd "$(dirname "$0")/.." || exit 1
LOG="snapshots/crawl-$(date +%Y%m%d-%H%M).log"
run() {
  echo "=== $(date '+%F %T') $*"
  "$@"
  status=$?
  echo "=== $(date '+%F %T') exit $status"
}
{
  run env MODEL_BUDGET_USD=2 uv run bkk-ingest verify-domains
  run env MODEL_BUDGET_USD=6 uv run bkk-ingest crawl --tier B --budget-minutes 120
  run env MODEL_BUDGET_USD=3 uv run bkk-ingest crawl --tier C --budget-minutes 45
  run env MODEL_BUDGET_USD=11 uv run bkk-ingest crawl --tier A --budget-minutes 420
  run uv run bkk-ingest report
  run make snapshot
} >> "$LOG" 2>&1
