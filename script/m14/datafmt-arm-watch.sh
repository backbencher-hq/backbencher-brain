#!/usr/bin/env bash
# Take the heavy arm token when this lane reaches the head and run the whole-population gate for
# one lane, then release. Written as a script so the wait is durable: the arm must not be lost
# because a shell ended, and the lane must not busy-poll the queue.
#
# Usage: datafmt-arm-watch.sh <lane> <exts> <outfile> [maxwait_seconds]
set -u
LANE="$1"; EXTS="$2"; OUT="$3"; MAX="${4:-21600}"
cd "$(dirname "$0")/../.." || exit 2
export BB_CORPUS_ROOT=<corpus-root>/bb_tests/repositories
waited=0
while [ "$waited" -lt "$MAX" ]; do
  out="$(bash script/m14/arm-token.sh take "$LANE" 2>&1)"
  if printf '%s' "$out" | grep -q "TAKEN by $LANE"; then
    echo "[$(date +%H:%M:%S)] ARM TOKEN ACQUIRED by $LANE"
    bash script/m14/arm-token.sh loop "$LANE" >/dev/null 2>&1 &
    npx tsx script/m14/incoming-gate.ts "$LANE" "$EXTS" 0 > "$OUT" 2>&1
    rc=$?
    echo "[$(date +%H:%M:%S)] gate exit $rc -> $OUT"
    bash script/m14/arm-token.sh release "$LANE" >/dev/null 2>&1
    pkill -f "arm-token.sh __beat-daemon-loop $LANE" 2>/dev/null
    exit $rc
  fi
  # THE WAITING STATES ARE NOT FAILURES. `take` answers in several ordinary ways while another
  # lane holds the arm: the token is held, the queue is not at my head, or a dead head was pruned.
  # A watcher that stopped on any of those would refuse to wait for the very turn it exists for --
  # and my first version did exactly that, stopping on "HELD by csharp". Only a REFUSAL that
  # cannot become a turn is fatal.
  # THE MEMORY REFUSAL IS TRANSIENT AND SAYS SO ITSELF: "Wait, then take." Stopping the watcher on
  # it would throw away the queue place the wait exists to protect, and overriding it would run an arm
  # into an exhausted machine -- a killed arm's partial output looks exactly like a prefix of a result.
  # So memory pressure is WAITED ON; every other refusal is fatal.
  if printf '%s' "$out" | grep -q 'OUT OF MEMORY'; then
    echo "[$(date +%H:%M:%S)] memory below floor — waiting (the refusal says: wait, then take)"
    sleep 120; waited=$((waited+120)); continue
  fi
  if printf '%s' "$out" | grep -qE 'REFUSED|usage:'; then echo "STOP (refused): $out"; exit 3; fi
  # A LANE THAT IS WAITING MUST KEEP ITS OWN PLACE. The token treats a MISSING daemon beat file as a
  # dead queue head and prunes it (R105b), so a waiter that does not beat is deleted from the queue it
  # is waiting in -- measured here: both watchers were pruned out and the queue moved on without them.
  # Re-queue (idempotent) and write the beat every poll.
  bash script/m14/arm-token.sh queue "$LANE" >/dev/null 2>&1
  printf 'waiting\n' > ".tmp-lead/arm-token.daemon-$LANE" 2>/dev/null || true
  sleep 60; waited=$((waited+60))
done
echo "TIMEOUT after ${MAX}s waiting for the arm"
exit 4
