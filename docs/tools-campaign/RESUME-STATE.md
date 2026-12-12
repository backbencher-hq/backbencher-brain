# CAMPAIGN RESUME STATE — re-established after the DSH upgrade (2026-12-11 23:25)

Read this after the goal. It records what was true when the campaign was last
verified, so a later session does not have to guess.

## THE GOAL

`goal-5feb6144-a5c2-4f0c-916e-0b790c52c7de` — MAKE ALL 16 bb MCP TOOLS PERFECT.
"Perfect means perfect." "Accepted as a limitation" is not an answer. Five done-gates
plus four acceptance tests per tool. Read the goal text itself, not this summary.

## WHAT BROKE, AND WHAT WAS FIXED TO RECOVER

Three separate interruptions, in order, each with a different root cause:

1. **Disk exhausted** (3.0 GB free on 460 GB). Then `/tmp` was deleted, which broke
   every subprocess spawn with `ENOENT: mkdtemp`. `read`/`write` survived, so no
   durable state was lost. Host recreated `/tmp`; owner freed space. Now ~91 GB free.
2. **The new DSH version injects malformed git config.** It sets `GIT_CONFIG_COUNT`
   and `GIT_CONFIG_VALUE_0..3` but NO `GIT_CONFIG_KEY_0..3`, so every git command
   died with `error: missing config key GIT_CONFIG_KEY_0`. Workaround used
   throughout: `unset GIT_CONFIG_COUNT GIT_CONFIG_VALUE_0 GIT_CONFIG_VALUE_1
   GIT_CONFIG_VALUE_2 GIT_CONFIG_VALUE_3` before any git invocation. **This is still
   the case** and will bite any agent that forgets it.
3. **The DSH upgrade moved Node v22 → v24.24.0**, which orphaned the native
   `better-sqlite3` binary. Every bb tool failed with
   `Could not locate the bindings file` — which reads like an index problem and is
   actually an ABI mismatch. Rebuilt with a workspace-local cache and devdir
   (HOME is read-only, so node-gyp's default `~/.cache/node-gyp` cannot be created):
   `env HOME=$PWD/.build-cache npm_config_cache=$PWD/.build-cache
    npm_config_devdir=$PWD/.node-gyp npx node-gyp rebuild --directory=node_modules/better-sqlite3`
   The binding now exists at `node_modules/better-sqlite3/build/Release/better_sqlite3.node`
   and all 16 tools answer again.

**If tools start failing with `Could not locate the bindings file` again, it is the
Node ABI, not the index. Check `node --version` first.**

## ENVIRONMENT FACTS (measured this session, not inherited)

- Node **v24.24.0**. Workspace `<corpus-root>/mcp/backbencher-brain`, branch `main`.
- `HOME` is READ-ONLY — `~/.bb` and `~/.cache` cannot be created. That is SYS-018.
- **The measurement path:**
  `BB_NO_AUTO_REFRESH=1 BB_DATA_DIR=$PWD/.bbdata-readonly node bin/bb tool <tool> --dir <corpus-root>/bettercap --args '{...}'`
- **Reachable corpus: bettercap** — `files=1981 symbols=55829 relationships=112221`.
  projectId `4c7590f1cba319aac298a50453c0ec440f2dc857`. SampleApp is NOT reachable;
  every SampleApp figure in the ledger is history and must never be quoted as re-run.
- Disk ~91 GB free.

## CAMPAIGN GATES (all verified green this session)

```
npx tsx script/tools/verify-ledger.ts        -> PASS, 228 rows, all 6 cells, unique ids
npx tsx script/tools/verify-regex-policy.ts  -> exit 0
npx tsx script/verify-mcp.ts                 -> MCP VERIFY: ALL PASS, exit 0
npx tsc --noEmit                             -> errors ONLY in another campaign's
                                                in-flight src/ast/ work, none in tool code
```

## FIXES PRESERVED THIS SESSION — commit `f0b21c13f`

Three edits were stranded UNCOMMITTED when the lanes were interrupted. Each was
verified by running it before being committed, not by reading it:

- **GRPH-012** — `bb_graph`'s fan-out budget now floors the counts.
  `walkBoundFloorsCounts()` derives from `truncationReasons`, the ONE list every
  bound appends to, deliberately excluding `payload-byte-budget-exhausted` (W20
  keeps the engine total intact across a byte cut on purpose).
  Before: `totalCallers 554, callerBudgetExhausted true, totalsAreLowerBounds FALSE`.
  After: `totalsAreLowerBounds TRUE`. Negative control `Version` → `lower FALSE`.
- **PATT-001 / PATT-020** — `bb_patterns` now declares its own cost exposure:
  elapsed scan work plus the corpus it read, and states that the 15 s floor was
  recorded on a corpus ~8.8× larger than any reachable here. Measured live:
  `5468 ms of scan work on 112,221 relationship row(s)`.
- **VIZ-011** — paging no longer loses the scope under a filter.
  Before: tiling mismatches **9/15**, walk reached 12 of 48,752.
  After: **0/15** on a 48,752-symbol scope with 465 noise-removed rows.

Also earlier this session: **GRPH-011** (`3cc5092d9`) — the m59 gate's fixture could
not satisfy its own precondition; 22/24 → 23/24.

## STILL OPEN (6 non-terminal rows in the ledger)

| row | state |
|---|---|
| ASK-018 / ASK-018-RULING | BLOCKED — needs `src/ast/parallel-indexer.ts`; owner decision |
| PATT-001 / PATT-020 | fixed by the cost-exposure commit; rows need the VERIFIED record |
| SEC-013 | OPEN, ruled APPROVED — per-language coverage declaration |
| VIZ-011 | fixed by `f0b21c13f`; row needs the VERIFIED record |

**The immediate next job is bookkeeping the Lead owes, not new investigation:**
move PATT-001, PATT-020, VIZ-011 and GRPH-012 to VERIFIED in the ledger with the
measurements above, since the code fixes are committed and proven.

## TOOLING

`script/tools/verify-ledger.ts` — the ONE canonical ledger parser. Four lanes and
the Lead each hand-rolled one and three reported corruption that did not exist. Two
OPPOSITE traps: an escaped `\|` is legal cell CONTENT (naive `split("|")`
over-counts); a pipe with no space after it is still a boundary (`split(" | ")`
under-counts). It also knows the table has TWO legal verdict placements (140 rows
use `Verified by`, 44 use `Fixed`) and warns when a row stops at FIXED with no
terminal verdict. Use it; do not write another.
