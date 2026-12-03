#!/usr/bin/env bash
# build a corpus repo from a directory of files
set -euo pipefail
ROOT="$1"; NAME="$2"; SRC="$3"
D="$ROOT/$NAME"
rm -rf "$D"; mkdir -p "$D"
cp -r "$SRC"/. "$D"/
cd "$D"
git init -q .
git config user.email a@b.c; git config user.name a
git add -A
git commit -qm fixture
echo "built $D with $(git ls-files | wc -l) files"
