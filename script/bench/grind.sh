#!/usr/bin/env bash
# script/bench/grind.sh — keep resuming a wave until every cell is measured or the budget runs out.
#
# WHY THIS EXISTS. A wave stops the moment the provider drops, and the drop is intermittent
# (measured median 49s into a turn, 22 of 26 failures under 300s). Without a loop, an overnight
# session produces one cell per human wake-up. run-wave already:
#   - skips cells whose record says `valid` (resume), so a re-run never destroys good evidence;
#   - retries a TRANSPORT failure 3 times with backoff inside one cell.
# What it cannot do is resume ITSELF after it gives up. This script does only that, and nothing
# else -- it never edits, never grades, never invents a result.
#
# USAGE
#   grind.sh --tasks <dir> --arms A,C --wave NAME [--reps 1] [--passes 40] [--sleep 90]
#
# --reps N asks run-wave for N independent runs of every (task, arm) cell. It is here because a
# paired comparison needs n>=10 PER ARM, and one run per cell gives n = number of tasks, which is
# 2-6. Without this the grind's completion target (tasks x arms) is also wrong by a factor of N:
# it would declare the wave complete after 4 cells when 24 were wanted.

set -uo pipefail
cd "$(dirname "$0")/../.." || exit 1

TASKS=""; ARMS="A,C"; WAVE=""; PASSES=40; SLEEP=90; REPS=1
while [ $# -gt 0 ]; do
  case "$1" in
    --tasks) TASKS="$2"; shift 2 ;;
    --arms) ARMS="$2"; shift 2 ;;
    --wave) WAVE="$2"; shift 2 ;;
    --passes) PASSES="$2"; shift 2 ;;
    --sleep) SLEEP="$2"; shift 2 ;;
    --reps) REPS="$2"; shift 2 ;;
    *) echo "grind: unknown arg $1"; exit 2 ;;
  esac
done
[ -n "$TASKS" ] && [ -n "$WAVE" ] || { echo "grind: --tasks and --wave are required"; exit 2; }

LOG="benchmarks/.work/$WAVE/grind.log"
mkdir -p "benchmarks/.work/$WAVE"

# The number of cells this wave is supposed to end with, so completion is computable rather than
# eyeballed. One task file per cell per arm.
NTASKS=$(ls "$TASKS"/*.json 2>/dev/null | wc -l)
NARMS=$(echo "$ARMS" | tr ',' '\n' | wc -l)
TARGET=$((NTASKS * NARMS * REPS))
if [ "$REPS" -gt 1 ]; then
  echo "[$(date '+%H:%M')] grind: $NTASKS task(s) x $NARMS arm(s) x $REPS rep(s) = $TARGET target cell(s) for $WAVE" | tee -a "$LOG"
else
  echo "[$(date '+%H:%M')] grind: $NTASKS task(s) x $NARMS arm(s) = $TARGET target cell(s) for $WAVE" | tee -a "$LOG"
fi

for pass in $(seq 1 "$PASSES"); do
  # Count valid cells. This is the ONLY criterion for stopping: an infra_error is not progress.
  DONE=$(python3 - "$WAVE" <<'PY' 2>/dev/null
import json,glob,sys
w=sys.argv[1]
n=0
for f in glob.glob(f"benchmarks/.work/{w}/runs/*/run-record.json"):
    try:
        if json.load(open(f)).get("status")=="valid": n+=1
    except Exception: pass
print(n)
PY
)
  DONE=${DONE:-0}
  echo "[$(date '+%H:%M')] pass $pass/$PASSES — valid cells $DONE/$TARGET" | tee -a "$LOG"
  if [ "$DONE" -ge "$TARGET" ]; then
    echo "[$(date '+%H:%M')]grind: COMPLETE — all $TARGET cell(s) measured" | tee -a "$LOG"
    exit 0
  fi

  # Provider preflight: do not launch into an outage and burn 120s of backoff per cell.
  GATE=$(npx tsx script/bench/provider-gate.ts --dsh-home "$PWD/benchmarks/.work/T3W3/dshhome/arm-C" 2>&1 | tail -1)
  if ! echo "$GATE" | grep -q READY; then
    echo "[$(date '+%H:%M')] provider not ready ($GATE) — waiting ${SLEEP}s" | tee -a "$LOG"
    sleep "$SLEEP"
    continue
  fi

  npx tsx script/bench/run-wave.ts --tasks "$TASKS" --arms "$ARMS" --wave "$WAVE" --reps "$REPS" --jobs 1 2>&1 \
    | grep -vE 'npm notice' | tail -3 | tee -a "$LOG"
  sleep 10
done

echo "[$(date '+%H:%M')] grind: exhausted $PASSES pass(es) without completing" | tee -a "$LOG"
exit 1
