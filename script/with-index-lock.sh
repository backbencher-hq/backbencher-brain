#!/usr/bin/env bash
# RUN A COMMAND UNDER THE FLEET INDEX MUTEX, OR NOT AT ALL.
#
# ## Why this wrapper exists
#
# On 2026-12-13 06:00 I wrote this:
#
#     OUT=$(script/index-lock.sh acquire r-post-lead)
#     TOK=$(echo "$OUT" | grep -oE 'TOKEN=[a-f0-9]+' | cut -d= -f2)
#     ... bb index ... --post
#     script/index-lock.sh release r-post-lead "$TOK"
#
# `acquire` was REFUSED — another lane held the lock — so `$TOK` was empty and the script
# ran the index ANYWAY, then had its release refused too. That is a complete bypass of a
# mutex written two hours earlier, and it happened because capturing acquire's output in a
# command substitution discards its exit status. It was harmless that time; "harmless that
# time" is the entire history of this hazard (two dist/ incidents, four concurrent indexers,
# one orphaned writer).
#
# The token change made a STOLEN lock detectable. It does nothing about a caller that never
# acquired. This wrapper closes that half: it exits non-zero if the lock cannot be taken,
# and the command therefore cannot run.
#
# ## Usage
#
#     script/with-index-lock.sh <label> <command...>
#
#     script/with-index-lock.sh r-post ./bin/bb index .corpus3/r-ggplot2 --post
#
# The environment is inherited, so set BB_DATA_DIR / NODE_OPTIONS before calling. The lock is
# released on every exit path including failure and interruption.
set -uo pipefail
HERE="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
LABEL="${1:?usage: with-index-lock.sh <label> <command...>}"
shift
[ "$#" -gt 0 ] || { echo "usage: with-index-lock.sh <label> <command...>" >&2; exit 2; }

OUT="$("$HERE/script/index-lock.sh" acquire "$LABEL")" || {
  # Do NOT proceed. This is the whole point of the wrapper.
  echo "REFUSED: could not acquire the fleet index lock — the command was NOT run." >&2
  exit 1
}
TOKEN="$(echo "$OUT" | sed -n 's/.*TOKEN=\([a-f0-9]*\).*/\1/p')"
echo "$OUT"
if [ -z "$TOKEN" ]; then
  echo "REFUSED: acquire returned no token — refusing to run unguarded." >&2
  exit 1
fi

cleanup() {
  "$HERE/script/index-lock.sh" release "$LABEL" "$TOKEN" >/dev/null 2>&1 \
    || echo "WARNING: could not release the lock (token ${TOKEN:0:8}…); check script/index-lock.sh status" >&2
}
trap cleanup EXIT INT TERM

# Declare this process as the index-lock holder so a build started INSIDE a guarded run cannot
# deadlock waiting for the lock it already owns (script/build-lock.sh reads this).
export BB_INDEX_LOCK_HOLDER="$LABEL"

"$@"
code=$?
echo "COMMAND_EXIT=$code"
exit $code
