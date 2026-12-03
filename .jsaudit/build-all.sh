#!/usr/bin/env bash
# Rebuild every fixture corpus repo from .jsaudit/src (the corpora are generated, not committed).
set -euo pipefail
cd "$(dirname "$0")/.."
for d in .jsaudit/src/*/; do
  n=$(basename "$d")
  ./.jsaudit/mkcorpus.sh .jsaudit/corpus "$n" "$d" >/dev/null
done
echo "rebuilt $(ls .jsaudit/src | wc -l) fixtures"
