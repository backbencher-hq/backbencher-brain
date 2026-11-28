#!/usr/bin/env bash
# script/bench/tb-setup.sh — materialise and index the Track B measurement tree, reproducibly.
#
# WHY THIS EXISTS. bench/results/TOOL-QUALITY.md tells a reader to run:
#
#     npx tsx script/bench/measure-tools.ts --project <dir>
#
# and the tree that produced the published numbers was extracted to /tmp, which is wiped between
# sessions. So the instruction was not reproducible even by me -- a published number whose
# evidence cannot be rebuilt is exactly what this campaign exists to prevent.
#
# The corpus clone under benchmarks/.work/repos/ex has EMPTY WORKING TREES (staged deletions since
# Nov 25) but its git objects are intact, so the tree is fully recoverable from HEAD. This script
# does that, into a durable location, and indexes it with bb.
#
# USAGE
#   script/bench/tb-setup.sh [--dest <dir>] [--force]
#   default dest: benchmarks/.work/tb-execa
#
# Deterministic: same commit, same file set, same index inputs. The index build is local (no
# model, no provider).

set -uo pipefail
cd "$(dirname "$0")/../.." || exit 1

DEST="benchmarks/.work/tb-execa"
FORCE=0
while [ $# -gt 0 ]; do
  case "$1" in
    --dest) DEST="$2"; shift 2 ;;
    --force) FORCE=1; shift ;;
    *) echo "tb-setup: unknown arg $1"; exit 2 ;;
  esac
done

REPO="benchmarks/.work/repos/ex"
if [ ! -d "$REPO/.git" ]; then
  echo "tb-setup: $REPO is not a git repository — cannot recover the tree" >&2
  exit 1
fi
SHA=$(git -C "$REPO" rev-parse --short HEAD)
echo "tb-setup: corpus $REPO @ $SHA"

if [ -d "$DEST" ] && [ "$FORCE" -eq 0 ]; then
  n=$(find "$DEST" -type f \( -name '*.ts' -o -name '*.js' \) 2>/dev/null | wc -l)
  if [ "$n" -gt 0 ]; then
    echo "tb-setup: $DEST already holds $n source file(s) — use --force to rebuild"
    exit 0
  fi
fi

# Recover the working tree from git objects. NEVER destructive: no checkout, no restore — this
# repo shares a working tree with other agents' staged state.
rm -rf "$DEST"
mkdir -p "$DEST"
git -C "$REPO" archive HEAD | tar -x -C "$DEST" || { echo "tb-setup: git archive failed" >&2; exit 1; }
FILES=$(find "$DEST" -type f | wc -l)
echo "tb-setup: extracted $FILES file(s) to $DEST"

# Index it. bb keys an index by the project path in ~/.bb/projects, so a fresh path needs a build.
# The bb binary path must be ABSOLUTE: DEST is three levels below the repo root, so a relative
# "../../bin/bb" points outside the checkout and fails with a MODULE_NOT_FOUND that the grep below
# would have swallowed silently -- a setup step that reports success and indexes nothing.
ROOT_ABS=$(pwd)
( cd "$DEST" && node "$ROOT_ABS/bin/bb" index ) 2>&1 | grep -E 'stats:|run:' | tail -2
echo "tb-setup: ready — now run:"
echo "  npx tsx script/bench/measure-tools.ts --project $DEST --axis all"
