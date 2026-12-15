# erlang lane — BLOCKED on the fleet lock (no index run, no store produced)

Agent `erlang-go`, 2026-12-14 22:59. Outcome: **blocked, zero stores written.**

- Lock holder throughout: `ts-guards`, held since `2026-12-14 22:27:26` (32+ min at report time).
- Waited and polled `script/index-lock.sh status` every 30 s from 22:46:56 to 22:58:51 — 25 polls,
  every one `HELD by 'ts-guards'`. Never observed `free`, so no `acquire` was attempted after the loop.
- No `acquire`, no `release`, no `rm` of `.fleet-index.lock/` was performed. Lock left untouched.
- `ps` shows no live `bb index`/reindex process, but a lock with no visible process is still the
  holder's to release; deleting it is the failure mode the script's own header forbids.

## Preflight completed (so the run is one command when the lock frees)

- dist (2026-12-14 21:57:54) is NEWER than `src/ast/real-erlang-analyzer.ts` (2026-12-13 22:01:44) → **no `npx tsup` needed**.
- `node bin/bb --version` → `0.2.4`. `dist/cli/index.js` present. dist is bundled hashed chunks, so the
  doc's `require('./dist/ast/project-registry.js')` probe is obsolete for this layout (that file is
  `dist/real-erlang-analyzer-QSUU7FBV.js` etc.) — not evidence of a broken build.
- Corpus present: `<corpus-root>/bb_tests/repositories/rebar3`, 261 `.erl` on disk (oracle 303).
- Free space: 40 GB. `validation/second-lanes/erlang/p1-census.ts` does NOT exist → fall back to
  `validation/second-lanes/clojure/p1-census.ts <brain.db> erlang`.

## Not done, because the lock was never held

`bb index` for rebar3, `verify-store-completeness.ts` (no store to point it at), and the P1 census.
No files under `src/` were touched and nothing was committed.
