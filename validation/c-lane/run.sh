#!/usr/bin/env bash
# Reproduce the C whole-population wrong-rate.
#
#   bash validation/c-lane/run.sh
#
# Builds (once) a pinned venv, then runs the instrument over the store the C lane was measured on.
set -euo pipefail
HERE="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
ROOT="$(cd "$HERE/../.." && pwd)"
VENV="$ROOT/.tmp-c-family/venv"
DB="$ROOT/.tmp-c-family/bb-c-redis/projects/470941055146f515793874e600742b444f8b956f/brain.db"
CORPUS="$ROOT/.corpus2/redis"

if [ ! -x "$VENV/bin/python" ]; then
  python3 -m venv "$VENV"
  "$VENV/bin/pip" install -q -r "$HERE/requirements.txt"
fi

echo "== whole-population measurement =="
"$VENV/bin/python" "$HERE/verify_c_whole_population.py" "$DB" "$CORPUS" --show 6

echo
echo "== falsification control (planted wrong bindings at the instrument's own population rows) =="
"$VENV/bin/python" "$HERE/verify_c_whole_population.py" "$DB" "$CORPUS" --control 100 --show 0
