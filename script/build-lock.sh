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
    # ── SELF-DEADLOCK: A BUILD RUN FROM INSIDE A HELD INDEX LOCK WAITED ON ITSELF ────────────────
    #
    # On 2026-12-13 I took the fleet index lock as `lead-dist-rebuild` and then ran `npm run build`.
    # `prebuild` waited for `.fleet-index.lock` — the lock the SAME SHELL was holding — so the build
    # blocked on itself for 27 minutes while every lane in the fleet queued behind it. The guard had
    # no way to tell "another index is running" from "the caller IS the index".
    #
    # `BB_INDEX_LOCK_HOLDER` lets a wrapper declare that it already owns the lock. When it matches the
    # lock's own holder file, the wait is skipped — the caller has already serialised itself, and
    # waiting is strictly wrong. Any other value still waits, so this cannot be used to jump a queue.
    if [ -d "$INDEX_LOCK" ] && [ -n "${BB_INDEX_LOCK_HOLDER:-}" ]; then
      holder=$(cat "$INDEX_LOCK/holder" 2>/dev/null || echo "")
      if [ "$holder" = "$BB_INDEX_LOCK_HOLDER" ]; then
        echo "  build guard: caller already holds the index lock as '${holder}' — no wait needed"
      else
        echo "REFUSED: this build declares holder '${BB_INDEX_LOCK_HOLDER}' but the lock is held by '${holder}'." >&2
        exit 1
      fi
    fi

    # ── WAIT FOR ANY IN-FLIGHT INDEX. INDEFINITELY, IF IT IS STILL ALIVE. ───────────────────────
    #
    # MEASURED HOLE, 2026-12-14 (ledger §58): this loop used to give up after 1800s and REFUSE — but
    # a refusal exits the shell, it does not stop the build, and the caller (`npm run prebuild`) then
    # proceeded. So for any index longer than 30 minutes the guard flipped from "do not build into a
    # live index" into "wait half an hour, then build into a live index anyway".
    #
    # Dart's --post ran 109 minutes. A rebuild at minute 94 deleted `dist/project-health-*.js`,
    # `dist/brain-index-health-*.js` and `dist/content-search-*.js` from underneath the running
    # process; four phases died with ERR_MODULE_NOT_FOUND and the store was left `partial`.
    #
    # The same accident is recorded in this file's own header at 06:54 on the same store, 35 minutes
    # into a 39-minute run. The ceiling was added as the fix and it never fixed it — it only delays
    # the same outcome until the run is longer than the ceiling.
    #
    # THE RULE NOW: never build while an index is live, HOWEVER long it has been live. A long run is
    # exactly when its chunks matter most. The only thing that ends the wait early is evidence the
    # holder is GONE — and "no visible process" is NOT that evidence, because a sandboxed `ps` cannot
    # see a holder in another namespace (the ruby lane established this and correctly refused to
    # guess). So the wait reports periodically and keeps waiting; a human can clear a dead lock.
    # ── THE FLEET LOCK IS NOT ENOUGH: A LIVE RUN CAN LOSE IT AND KEEP WRITING ────────────────────
    #
    # MEASURED 2026-12-15 (ledger §58 + §66 combined). A 280-minute dart `--post` started at 05:01
    # holding the fleet lock as `dart-clean`. At **05:33 the fleet lock was reassigned** to another
    # lane; the dart process kept running and kept writing its own store — which is CORRECT behaviour
    # (§66: the fleet lock is advisory between lanes, the per-store lock is bound to the data).
    #
    # At **08:14 `npm run build` ran**, found the fleet lock free (it WAS free), passed this guard
    # cleanly, and `tsup clean:true` deleted `dist/brain-relationship-enrichment-*.js`,
    # `dist/project-health-*.js`, `dist/brain-index-health-*.js` and `dist/content-search-*.js` from
    # under the running process. At 09:41 four phases died with ERR_MODULE_NOT_FOUND and the store
    # was marked `partial` — after 280 minutes of work.
    #
    # **So guarding only the fleet lock protects nothing once a run outlives its fleet lease.** The
    # authoritative signal is the PER-STORE lock, which the run holds for its whole life precisely
    # because it is bound to the data it is writing.
    #
    # This loop therefore waits on EITHER condition: the fleet lock held by someone else, OR any
    # store lock present anywhere. The second check is what would have saved this run.
    waited=0
    stores_locked() {
      for l in "$HERE"/.tmp-*/projects/*/.index.lock "$HERE"/.tmp-*/*/projects/*/.index.lock; do
        [ -f "$l" ] && return 0
      done
      return 1
    }
    while { [ -d "$INDEX_LOCK" ] && [ "${BB_INDEX_LOCK_HOLDER:-}" != "$(cat "$INDEX_LOCK/holder" 2>/dev/null || echo '')" ]; } || stores_locked; do
      holder_now="$(cat "$INDEX_LOCK/holder" 2>/dev/null || echo unknown)"
      # WHICH store, and how quiet — because "a store lock is held" is not actionable on its own.
      # A 280-minute in-memory resolve legitimately writes nothing for 60+ minutes, so QUIET IS NOT
      # DEATH; the point of naming the store and the duration is to let a human judge, not to guess.
      if stores_locked; then
        now_s0=$(date +%s)
        for l in "$HERE"/.tmp-*/projects/*/.index.lock "$HERE"/*/*/projects/*/.index.lock; do
          [ -f "$l" ] || continue
          _sd="$(dirname "$l")"
          _w="$_sd/brain.db-wal"
          _q=0
          [ -f "$_w" ] && _q=$(( (now_s0 - $(stat -c %Y "$_w" 2>/dev/null || echo "$now_s0")) / 60 ))
          holder_now="STORE lock held: $(echo "$_sd" | sed "s|$HERE/||") — WAL quiet ${_q}m"
          break
        done
        [ -d "$INDEX_LOCK" ] && holder_now="$(cat "$INDEX_LOCK/holder" 2>/dev/null || echo unknown) + a store lock"
      fi
      if [ "$waited" = 0 ]; then
        echo "  build guard: waiting for the in-flight index to release the fleet lock (holder: ${holder_now})…"
        echo "  This build will WAIT AS LONG AS THE INDEX IS LIVE — building now would delete chunks"
        echo "  the index is still importing (ledger §45, §58)."
      elif [ $((waited % 600)) = 0 ]; then
        echo "  build guard: still waiting at ${waited}s (holder: ${holder_now}). A long index is a"
        echo "  reason to keep waiting, not to proceed. If the holder is genuinely dead, clear"
        echo "  .fleet-index.lock by hand after confirming the store is not being written."
      fi
      sleep 10; waited=$((waited + 10))

      # ── THE ONE LIVENESS SIGNAL THAT IS ACTUALLY OBSERVABLE ──────────────────────────────────
      #
      # Waiting forever is right while the index is working and wrong when the holder died — a lock
      # nobody can clear would block every build indefinitely, which is the failure the build lock's
      # own reclaim path exists to prevent.
      #
      # `ps` cannot answer this: a sandboxed shell cannot see a holder in another PID namespace, so
      # "no visible process" is not evidence of death (the ruby lane established that and correctly
      # refused to guess). But the STORE can answer it: an index that is working is writing its WAL.
      # So after a generous quiet period with NO store WAL advancing anywhere, report the stale case
      # loudly and let a human decide — do not silently build into a lock that might still be live.
      if [ "$waited" -ge 1800 ] && [ $((waited % 1800)) = 0 ]; then
        live=0
        now_s=$(date +%s)
        for w in "$HERE"/.tmp-*/projects/*/brain.db-wal "$HERE"/.tmp-*/*/projects/*/brain.db-wal; do
          [ -f "$w" ] || continue
          m=$(stat -c %Y "$w" 2>/dev/null || echo 0)
          [ $((now_s - m)) -lt 900 ] && { live=1; break; }
        done
        if [ "$live" = 0 ]; then
          echo "REFUSED: '${holder_now}' has held the fleet lock for ${waited}s and NO store has been" >&2
          echo "  written in the last 15 minutes. The holder is very likely dead." >&2
          echo "  Confirm with: script/index-lock.sh status" >&2
          echo "  Then remove .fleet-index.lock by hand — after checking no store is mid-write." >&2
          exit 1
        fi
      fi
    done
    if ! mkdir "$BUILD_LOCK" 2>/dev/null; then
      # ── A HOLDER THAT DIED LEAVES A PERMANENT LOCK ────────────────────────
      #
      # Measured 2026-12-14: `.fleet-build.lock` was created by `build:26` at 13:27
      # and the same holder id was REUSED by a later rebuild at 13:34; the process
      # was gone and no build was running, but every subsequent `npm run build`
      # was refused indefinitely. The index lock's own header documents exactly
      # this failure mode ("a holder that dies without releasing leaves a stale
      # lock"), and the build lock — which is the one that BLOCKS all build work —
      # had no reclaim path at all. A lock nobody can clear is a lock that stops
      # the repository.
      #
      # Reclaim is deliberately conservative and only fires when ALL of this holds:
      #   * the holder file names a numeric pid,
      #   * that pid is not alive (`kill -0` fails),
      #   * the lock directory is older than BUILD_LOCK_STALE_SECS (default 600),
      # so a build that is merely slow, or one whose pid was recycled to another
      # live process, still keeps the lock. The reclaim is reported, never silent.
      stale_holder="$(cat "$BUILD_LOCK/holder" 2>/dev/null || echo "")"
      stale_pid="${stale_holder#build:}"
      lock_age=$(( $(date +%s) - $(stat -c %Y "$BUILD_LOCK" 2>/dev/null || date +%s) ))
      if [ -n "$stale_pid" ] && [ "$stale_pid" -eq "$stale_pid" ] 2>/dev/null && ! kill -0 "$stale_pid" 2>/dev/null \
         && [ "$lock_age" -ge "${BUILD_LOCK_STALE_SECS:-600}" ]; then
        echo "  build guard: reclaiming a STALE build lock from dead pid ${stale_pid} (age ${lock_age}s)"
        rm -rf "$BUILD_LOCK" 2>/dev/null || true
        if ! mkdir "$BUILD_LOCK" 2>/dev/null; then
          echo "REFUSED: another build took .fleet-build.lock while the stale one was being reclaimed" >&2
          exit 1
        fi
      else
        echo "REFUSED: another build already holds .fleet-build.lock ($(cat "$BUILD_LOCK/holder" 2>/dev/null); age ${lock_age}s)" >&2
        echo "  If that build is dead: rm -rf .fleet-build.lock  (or wait for the ${BUILD_LOCK_STALE_SECS:-600}s stale window)" >&2
        exit 1
      fi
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
