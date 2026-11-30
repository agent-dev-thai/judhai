#!/bin/sh
# Keeps one crawl going until it finishes, and says what happens in snapshots/watch.log.
#
#   nohup sh scripts/crawl-watch.sh A 300 8 >/dev/null 2>&1 &      # tier, minutes, model budget in USD
#   tail -f snapshots/watch.log
#
# Only one crawl per tier may run: two would hit the same sites twice as often. Every minute it checks
# the crawl. It adopts a crawl of that tier that is already running, restarts
# one that died without printing its report or that has processed no page for 15 minutes (the crawl
# resumes from the database), and stops retrying after 6 restarts. When the crawl finishes it copies
# the index to the hosted database. One line is written per event, plus a progress line every 30 minutes,
# so a quiet log never has to be read as "still fine".
set -u
cd "$(dirname "$0")/.." || exit 1
TIER="${1:-A}"; MINUTES="${2:-300}"; BUDGET="${3:-8}"
WATCH=snapshots/watch.log
MAX_RESTARTS=6
STALL_SECONDS=900

say() { echo "$(date '+%F %T') [tier $TIER] $*" >> "$WATCH"; }
sql() { docker compose -f infra/docker-compose.yml exec -T db psql -U bkk -d bkk -At -c "$1" 2>/dev/null; }
# Anchored at the start of the command line: any other command that merely mentions the crawl (a shell
# checking on it, an editor) must not count as the crawl being alive.
crawl_pid() { pgrep -f "^uv run bkk-ingest crawl --tier $TIER " | head -1; }
push_index() {
  if out=$(sh scripts/push-index.sh 2>&1); then say "LIVE SITE UPDATED: $(echo "$out" | tail -1)"; else say "PUSH FAILED: $(echo "$out" | tail -1 | cut -c1-160)"; fi
}
# The time is used up and the crawl is not running: what was indexed still goes to the live site.
wrap_up() { say "OK: $(progress)"; push_index; exit 0; }
errors_in() { grep -cE "PoolTimeout|no database connection|Traceback|worker stopped early" "$1" 2>/dev/null || echo 0; }
progress() {
  sql "select (select count(*) from documents) || ' pages indexed, ' || (select count(*) from pages where last_checked_at > now() - interval '30 minutes') || ' pages processed in the last 30 min, ' || (select count(distinct district) from documents where district is not null) || ' districts with content, db ' || pg_size_pretty(pg_database_size('bkk'))"
}

START=$(date +%s)
DEADLINE=$((START + MINUTES * 60))
RESTARTS=0
LOG=""
PID="$(crawl_pid)"

launch() {
  left=$(( (DEADLINE - $(date +%s)) / 60 ))
  if [ "$left" -lt 5 ]; then say "TIME UP: the $MINUTES minutes are used; not restarting"; return 1; fi
  LOG="snapshots/crawl-tier$TIER-$(date +%m%d-%H%M%S).log"
  env MODEL_BUDGET_USD="$BUDGET" uv run bkk-ingest crawl --tier "$TIER" --budget-minutes "$left" > "$LOG" 2>&1 &
  sleep 8
  PID="$(crawl_pid)"
  say "STARTED for up to $left min, model budget \$$BUDGET (log $LOG)"
  SEEN_ERRORS=0
  return 0
}

if [ -n "$PID" ]; then
  LOG="$(ls -t snapshots/crawl-tier"$TIER"-*.log 2>/dev/null | head -1)"
  say "WATCHING the crawl that is already running (pid $PID, log $LOG)"
  SEEN_ERRORS=$(errors_in "$LOG")
else
  launch || exit 1
fi

LAST_BEAT=$(date +%s)
QUIET_SINCE=0
WARNED_BATTERY=0
WARNED_DISK=0
say "OK: $(progress)"

while true; do
  sleep 60
  NOW=$(date +%s)

  PID="$(crawl_pid)"
  if [ -z "$PID" ]; then
    if [ -n "$LOG" ] && grep -q "^stopped because: .*model errors in a row" "$LOG" 2>/dev/null; then
      say "STOPPED BY MODEL ERRORS: $(grep -E '^fetched ' "$LOG" | tail -1). Waiting 3 minutes, then restarting"
      RESTARTS=$((RESTARTS + 1))
      if [ "$RESTARTS" -gt "$MAX_RESTARTS" ]; then say "GAVE UP after $MAX_RESTARTS restarts. Needs a person."; exit 1; fi
      sleep 180
      launch || wrap_up
      QUIET_SINCE=0
      continue
    fi
    if [ -n "$LOG" ] && grep -q "^=== crawl report" "$LOG" 2>/dev/null; then
      say "FINISHED: $(grep -E '^stopped because' "$LOG" | tail -1); $(grep -E '^fetched ' "$LOG" | tail -1); $(grep -E '^time:' "$LOG" | tail -1)"
      say "OK: $(progress)"
      push_index
      exit 0
    fi
    say "CRASHED without a report. Last log line: $(grep -vE '^\s*$' "$LOG" 2>/dev/null | tail -1 | cut -c1-180)"
    RESTARTS=$((RESTARTS + 1))
    if [ "$RESTARTS" -gt "$MAX_RESTARTS" ]; then say "GAVE UP after $MAX_RESTARTS restarts. Needs a person."; exit 1; fi
    say "RESTARTING ($RESTARTS of $MAX_RESTARTS); the crawl resumes from the database"
    launch || wrap_up
    QUIET_SINCE=0
    continue
  fi

  # Still alive: is it doing anything?
  recent=$(sql "select count(*) from pages where last_checked_at > now() - interval '5 minutes'")
  if [ "${recent:-0}" = "0" ]; then
    [ "$QUIET_SINCE" -eq 0 ] && QUIET_SINCE=$NOW
    if [ $((NOW - QUIET_SINCE)) -ge "$STALL_SECONDS" ]; then
      say "STALLED: alive but no page processed for $(( (NOW - QUIET_SINCE) / 60 + 5 )) min; stopping it"
      pkill -f "bkk-ingest crawl --tier $TIER " 2>/dev/null; sleep 5; pkill -9 -f "bkk-ingest crawl --tier $TIER " 2>/dev/null
      continue   # the next pass sees it gone and restarts it
    fi
  else
    QUIET_SINCE=0
  fi

  errors=$(errors_in "$LOG")
  if [ "$errors" -gt "$SEEN_ERRORS" ]; then
    say "ERRORS: $((errors - SEEN_ERRORS)) new in the crawl log (database-connection or crash lines); the crawl is still running"
    SEEN_ERRORS=$errors
  fi

  battery=$(pmset -g batt 2>/dev/null | grep -Eo '[0-9]+%' | head -1 | tr -d '%')
  if pmset -g batt 2>/dev/null | grep -q "Battery Power" && [ "${battery:-100}" -lt 20 ] && [ "$WARNED_BATTERY" -eq 0 ]; then
    say "BATTERY LOW: ${battery}% and not charging; the crawl stops when the machine sleeps"; WARNED_BATTERY=1
  fi
  free_gb=$(df -g . | awk 'NR==2 {print $4}')
  if [ "${free_gb:-99}" -lt 3 ] && [ "$WARNED_DISK" -eq 0 ]; then say "DISK LOW: ${free_gb} GB free"; WARNED_DISK=1; fi

  if [ $((NOW - LAST_BEAT)) -ge 1800 ]; then say "OK: $(progress)"; LAST_BEAT=$NOW; fi
done
