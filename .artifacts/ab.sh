#!/usr/bin/env bash
# ab.sh — the A/B harness. "before" = v0.2.4 (the released version), "after" = HEAD (unreleased fixes).
#
# WHY THIS EXISTS: the obvious comparison is impossible on this machine. The globally installed
# `bb` is a SYMLINK to this checkout and runs dist/ built from HEAD; it reports "0.2.4" only
# because package.json was never bumped across 781 commits. There is no installed unfixed binary.
#
# WHAT WAS PROVEN (2026-12-06):
#   · .cmp/v024 is a byte-exact export of tag v0.2.4: 17,570/17,570 files, 0 content mismatches
#     (verified with `git hash-object` against each blob sha, not assumed).
#   · package-lock.json is IDENTICAL between the two trees, so node_modules can be SYMLINKED, not
#     installed: 400 MB and ~10 min saved, 0 bytes added to a disk that is 98% full.
#   · `npx tsup` in .cmp/v024 builds an unfixed 0.2.4 binary in **3 seconds**.
#   · That binary really is pre-fix: it embeds with `local-word-vectors-v3 (50d)`, the fallback
#     deleted from HEAD.
#
# THREE TRAPS THIS HARNESS ENCODES (each cost a wrong measurement):
#   1. /tmp is a PER-CALL tmpfs in this sandbox. A store written to /tmp in one bash call is GONE
#      in the next. Every data dir MUST live under the workspace (.cmp/ab/).
#   2. Embedding config lives in $BB_DATA_DIR/config.json, NOT ~/.bb/config.json. A data dir
#      without a copied config makes HEAD report "no embedding key" and write 0 vectors — which
#      reads exactly like an embeddings regression and is not one.
#   3. The project id is derived from the project PATH. Comparing `bb stats` for two different
#      data dirs silently compares two different stores. Always pass the SAME project dir.
set -euo pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)"
V024="$ROOT/.cmp/v024"
AB="$ROOT/.cmp/ab"

case "${1:-}" in
  build)   # build the unfixed 0.2.4 binary (idempotent, ~3s)
    ln -sfn ../../node_modules "$V024/node_modules"
    ( cd "$V024" && npx tsup >/dev/null 2>&1 )
    echo "built: $V024/dist (unfixed 0.2.4)"
    ;;

  pair)    # pair <corpus-dir-name> — index the SAME corpus with BOTH versions
    corpus="${2:?corpus name, e.g. lodash}"
    src="$ROOT/.corpus/$corpus"
    [ -d "$src" ] || { echo "no such corpus: $src"; exit 1; }
    for side in before after; do
      dd="$AB/${corpus}-${side}"
      rm -rf "$dd"; mkdir -p "$dd"
      [ -f "$HOME/.bb/config.json" ] && cp "$HOME/.bb/config.json" "$dd/config.json"
      echo "--- $side ($corpus) ---"
      if [ "$side" = before ]; then
        ( cd "$V024" && BB_DATA_DIR="$dd" ./bin/bb024 index "$src" 2>&1 | grep -E "indexed |embeddings:" )
      else
        ( BB_DATA_DIR="$dd" "$ROOT/bin/bb" index "$src" 2>&1 | grep -E "indexed |embeddings:" )
      fi
    done
    ;;

  diff)    # diff <corpus-dir-name> — the four-domain table, side by side
    corpus="${2:?corpus name}"
    python3 "$ROOT/.artifacts/ab-diff.py" "$AB/${corpus}-before" "$AB/${corpus}-after"
    ;;

  *) sed -n '2,30p' "${BASH_SOURCE[0]}" | sed 's/^# \{0,1\}//' ;;
esac
