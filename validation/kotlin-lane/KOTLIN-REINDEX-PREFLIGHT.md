# Kotlin: everything the re-index must produce is already measured — the run is blocked on the lock

Status: **NOT STARTED.** `script/index-lock.sh status` → `HELD by 's2-sol-s46b' since 2026-12-13
11:58:26` (checked 12:02 and 12:08). Per instruction the run was not attempted.

## The analyzer is NOT the bug — verified before the run

This mattered because the lead pre-committed to "if the kind is STILL absent after a full re-index,
that is an analyzer bug". It is not, and I established that without an index:

```
parseFile(exposed-core/.../core/Annotations.kt)          symbols=3  kind=annotation: 3
   ExperimentalDatabaseMigrationApi -> "annotation"
   ExperimentalKeywordApi           -> "annotation"
   InternalApi                      -> "annotation"
parseFile(exposed-dao-r2dbc/.../ExperimentalR2dbcDaoApi.kt) symbols=1  kind=annotation: 1
   ExperimentalR2dbcDaoApi          -> "annotation"
```

The mapping is in `src/` (2 references in `real-kotlin-analyzer.ts`), in `dist/` (2), and the shipped
`parseFile` path emits it. A re-index WILL produce `symbol_type='annotation'`.

Also ruled out, so the post-run check cannot be ambiguous:
- no symbol-kind allowlist anywhere in `src/` (`VALID_SYMBOL_KINDS`/`ALLOWED_KINDS`/whitelist: none)
- `brain_symbol.symbol_type` is bare `TEXT NOT NULL` — no `CHECK` constraint

## What the re-index must produce, measured on a copy first

Preflight on a `.backup`-free copy of the live store: apply the kind mapping (5 symbols), then run the
shipped guard.

```
PREFLIGHT before kind: {"scanned":0,"refused":0,"keptAnnotation":0,"skippedNoAnnotationKind":true}
kind-mapped symbols  : 5
PREFLIGHT after kind : {"scanned":164,"refused":57,"keptAnnotation":107}
production->test rows after guard: 0
```

So the acceptance tests are fixed in advance:

| after `bb index --force` | required |
|---|---|
| `SELECT COUNT(*) FROM brain_symbol WHERE symbol_type='annotation'` | **5** (> 0) |
| decorates guard log | `refused 57 of 164 resolved decorates rows (kept 107 ...)` — **not** `skippedNoAnnotationKind` |
| production→test rows (kotlin source) | **0** |
| contract | edges = resolved + external + by_design + GAP |
| `PRAGMA quick_check` / `.index.lock` | ok / absent |

## Predicted ladder after the run

Last measured (with the lead's `apply-guards` reflexive-405 already in the store):

```
TOTAL 147,951 = 101,256 resolved + 25,085 external + 15,911 by_design + 5,699 GAP · 82.4% · PASS
```

The decorates guard moves 57 rows from resolved to by_design, so:

```
TOTAL 147,951 = 101,199 resolved + 25,085 external + 15,968 by_design + 5,699 GAP · 82.4%
```

Coverage stays 82.4% at one decimal (101,199 / 122,866 = 82.36% vs 101,256 / 122,866 = 82.40%) — the
57 refused rows are all in the `decorates` column whose denominator includes 4,010 external, so the
movement is small. Stated with the denominator rather than rounded up.

Ten criteria then: **C5 PASS** (0 production→test) and **C7 PASS** (reflexive 405 already in the
store, cross-file `contains` 0, bound `overrides` 0) ⇒ **10 of 10**.

## The exact command, for whoever holds the lock next

```
script/with-index-lock.sh kotlin-reindex env \
  NODE_OPTIONS="--max-old-space-size=12288" \
  BB_DATA_DIR=$PWD/.tmp-un3/kotlin \
  ./bin/bb index .corpus3/kotlin-exposed --force
```

`dist/` is already current (built 01:33:41, newer than every commit that affects it), so no rebuild is
needed and the `fc9a33945` build guard does not come into play.
