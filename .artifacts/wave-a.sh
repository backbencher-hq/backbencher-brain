#!/usr/bin/env bash
# Wave A — corpus differential. v0.2.4 (released) vs HEAD (unreleased fixes), same corpus.
# Serial: 8 cores at load ~5, ~4 GB free RAM, 9 GB free disk. Parallel would corrupt timings.
# duckdb (16k files / 392 MB) is EXCLUDED: its store would be multi-GB on a 99%-full disk.
set -uo pipefail
ROOT=<corpus-root>/mcp/backbencher-brain
V024=$ROOT/.cmp/v024
AB=$ROOT/.cmp/ab

run_pair() {
  local name="$1" src="$2" dd
  echo "=== [$name] before=v0.2.4 ===" ; date +%T
  dd=$AB/$name-before; rm -rf "$dd"; mkdir -p "$dd"; cp "$HOME/.bb/config.json" "$dd/config.json"
  ( cd $V024 && BB_DATA_DIR=$dd ./bin/bb024 index "$src" 2>&1 | grep -E "indexed " ) || echo "BEFORE FAILED"
  echo "=== [$name] after=HEAD ===" ; date +%T
  dd=$AB/$name-after; rm -rf "$dd"; mkdir -p "$dd"; cp "$HOME/.bb/config.json" "$dd/config.json"
  ( BB_DATA_DIR=$dd $ROOT/bin/bb index "$src" 2>&1 | grep -E "indexed " ) || echo "AFTER FAILED"
  echo "=== [$name] store sizes ==="; du -sh $AB/$name-before $AB/$name-after 2>/dev/null
}

run_pair lodash  "$ROOT/.corpus/lodash"
run_pair argu    "$HOME/bb_tests/repositories/Argu"
run_pair caddy   "$HOME/bb_tests/repositories/caddy"
run_pair vue     "$ROOT/.corpus/vue"
run_pair cats    "$HOME/bb_tests/repositories/cats-effect"
echo "=== WAVE A DONE ===" ; date +%T
