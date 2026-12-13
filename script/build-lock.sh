#!/usr/bin/env bash
# BUILD GUARD — a `npm run build` must not run while any index holds the fleet lock.
#
# ## The finding this closes
#
# The dart lane held the fleet mutex as `dart-post-final` from 06:19:26 and ran 39 minutes. At
# 06:54:00 — 35 minutes in — ANOTHER LANE REBUILT dist/ (commit 979e59f1c). The running post process
# had imported its derive phases by hash, and the rebuild deleted those chunks:
#
#   ERR_MODULE_NOT_FOUND  dist/brain-relationship-enrichment-FKVNPTXF.js
#   Cannot find module   dist/project-health-YSJRFPJZ.js   imported from dist/chunk-U7PHJXHI.js
#   Cannot find module   dist/content-search-6J2IUZDZ.js   imported from dist/chunk-U7PHJXHI.js
#
# Three separate post attempts (02:58, ~05:5x, 06:54) died this way — three different chunk hashes,
# one cause. `script/index-lock.sh` serialises INDEXERS; it never covered `npm run build`, so the
# mutex did not protect the thing that was actually breaking the runs.
#
# ## What this does
#
# Wired as npm `prebuild` / `postbuild`. `prebuild` refuses to let a build start if an index holds
# the lock — the build is DELAYED, not silently raced — and `build-end` releases it. A build and an
# index can therefore never overlap, in either order.
#
# Deliberately NOT the same lock file as an index: if a build held the index lock, an index started
# from inside a build script would deadlock. Two locks with a stated priority (index > build) is the
# safe shape.
set -uo pipefail
HERE="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
INDEX_LOCK="$HERE/.fleet-index.lock"
BUILD_LOCK="$HERE/.fleet-build.lock"

case "${1:-}" in
  build-start)
    # Wait for any in-flight index to finish, up to a bounded time, then report rather than race.
    waited=0
    while [ -d "$INDEX_LOCK" ]; do
      if [ "$waited" -ge 1800 ]; then
        echo "REFUSED: an index has held the fleet lock for over 30 minutes; not building into it." >&2
        echo "  Holder: $(cat "$INDEX_LOCK/holder" 2>/dev/null || echo unknown)" >&2
        echo "  A build now would delete the chunks that index is still importing (ledger §45)." >&2
        exit 1
      fi
      [ "$waited" = 0 ] && echo "  waiting for the in-flight index to release the fleet lock…"
      sleep 10; waited=$((waited + 10))
    done
    if ! mkdir "$BUILD_LOCK" 2>/dev/null; then
      echo "REFUSED: another build already holds .fleet-build.lock ($(cat "$BUILD_LOCK/holder" 2>/dev/null))" >&2
      exit 1
    fi
    echo "build:$$" > "$BUILD_LOCK/holder"
    date '+%Y-%m-%d %H:%M:%S' > "$BUILD_LOCK/since"
    echo "  build guard acquired ($$)"
    ;;
  build-end)
    rm -rf "$BUILD_LOCK"
    echo "  build guard released"
    ;;
  *)
    echo "usage: build-lock.sh {build-start|build-end}" >&2; exit 2 ;;
esac
