#!/usr/bin/env bash
# ONE INDEX AT A TIME — a fleet-wide mutex, because a convention has now failed four times.
#
# ## Why this is a lock and not a note
#
# Every lane in this campaign was told "never run an index while another is running" and four of
# them did it anyway in a single round, because the rule lived in prose in each lane's brief and
# nothing enforced it:
#
#   - 2026-12-12: a concurrent `dist/` rebuild killed the JavaScript reindex mid-derivation, leaving
#     a store reading 2,994 resolved against a previous 23,742 — a number that then entered the
#     fleet table as if it described the language.
#   - 2026-12-13 01:29-01:39: FOUR indexers ran at once (R, dart, JS, C#) on a 15 GB box at load 23.
#     They survived, but only because the box had enough memory that round; `quick_check` passing is
#     luck, not design.
#
# A rule nobody can violate mechanically is a rule that will be violated. This is the mechanism.
#
# ## Usage
#
#     script/index-lock.sh acquire <label>   # exit 1 if another index holds it
#     script/index-lock.sh release <label>
#     script/index-lock.sh status
#
# The lock is a directory, so acquisition is atomic across processes (`mkdir` fails if it exists).
# A holder that dies without releasing leaves a stale lock; `status` reports the holder's pid and
# age so a human can decide, which is deliberately not automatic — deleting a live lock is worse
# than waiting for a dead one.
set -uo pipefail
HERE="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
LOCK="$HERE/.fleet-index.lock"

case "${1:-}" in
  acquire)
    label="${2:?usage: index-lock.sh acquire <label>}"
    if ! mkdir "$LOCK" 2>/dev/null; then
      holder=$(cat "$LOCK/holder" 2>/dev/null || echo unknown)
      since=$(cat "$LOCK/since" 2>/dev/null || echo unknown)
      echo "REFUSED: '${holder}' has held the index lock since ${since}." >&2
      echo "  A concurrent index corrupts derived phases and has destroyed two reindexes." >&2
      echo "  If that process is gone, run: script/index-lock.sh status  then remove $LOCK by hand." >&2
      exit 1
    fi
    # ── OWNERSHIP TOKEN ────────────────────────────────────────────────────────────────────────
    #
    # The lock is a directory, so ACQUISITION is race-free. That alone does not make OWNERSHIP safe:
    # on 2026-12-13 a second lane took the mutex at 04:33:44 while R's rebuild was still running and
    # still growing its WAL, because `release <label>` compared a textual label and the departing
    # lane's label no longer matched. A mutex that can be taken from a live holder is worse than no
    # mutex, because the collision then LOOKS coordinated.
    #
    # So acquisition mints a random token, prints it, and release REQUIRES it. A lane that cannot
    # present the token is refused — which is the only way to distinguish "I am the owner leaving"
    # from "someone else's lock happens to have my label".
    token=$(od -An -N8 -tx1 /dev/urandom | tr -d ' \n')
    echo "$label" > "$LOCK/holder"
    echo "$token" > "$LOCK/token"
    date '+%Y-%m-%d %H:%M:%S' > "$LOCK/since"
    echo "lock acquired by '${label}'"
    echo "TOKEN=$token"
    echo "  release with: script/index-lock.sh release ${label} ${token}"
    ;;
  release)
    label="${2:-}"
    token="${3:-}"
    holder=$(cat "$LOCK/holder" 2>/dev/null || echo "")
    held_token=$(cat "$LOCK/token" 2>/dev/null || echo "")
    if [ -z "$holder" ]; then echo "no lock held"; exit 0; fi
    # A token, when the lock has one, is authoritative: it cannot be guessed and cannot survive a
    # hand-over. A lock from before this change has no token file and falls back to the label.
    if [ -n "$held_token" ]; then
      if [ "$token" != "$held_token" ]; then
        echo "REFUSED: the lock is held by '${holder}' and you did not present its token." >&2
        echo "  A live holder still owns this lock. Do not force it: a stolen mutex makes a" >&2
        echo "  collision look coordinated. Wait, or check 'script/index-lock.sh status'." >&2
        exit 1
      fi
    elif [ -n "$label" ] && [ "$label" != "$holder" ]; then
      echo "REFUSED: lock is held by '${holder}', not '${label}'" >&2; exit 1
    fi
    rm -rf "$LOCK"; echo "lock released (was '${holder}')"
    ;;
  status)
    if [ -d "$LOCK" ]; then
      echo "HELD by '$(cat "$LOCK/holder" 2>/dev/null || echo unknown)' since $(cat "$LOCK/since" 2>/dev/null || echo unknown)"
      exit 0
    fi
    echo "free"
    ;;
  *) echo "usage: index-lock.sh {acquire <label>|release <label>|status}" >&2; exit 2 ;;
esac
