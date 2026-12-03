# WAVE 2 — the five empty tables

Lane: database tables. Measured 2026-12-03 against the live project index
`~/.bb/projects/1d3d57103be91b8f9716d70199fe28a3f39245d9/brain.db` (bb 0.2.4, read-only mode).

## The question that started this

Five tables were found with zero rows:

```
brain_analysis_finding      0
brain_analysis_occurrence   0
brain_analysis_run          0
brain_query_cache           0
brain_taint_flow            0
```

The task framing assumed "a producer SHOULD write these but does not". That
assumption turned out to be **wrong for three of the five** — and proving it wrong
is the main result of this lane. Only one table is genuinely dead.

## Verdict summary

| table | verdict | rows measured |
|---|---|---|
| `brain_analysis_run` | **WRITTEN — producer works** | 2 |
| `brain_analysis_finding` | **WRITTEN — producer works** | 6,955 |
| `brain_analysis_occurrence` | **WRITTEN — producer works** | 6,955 |
| `brain_query_cache` | **REMOVED — dead weight** | 0 (unchanged, none wanted) |
| `brain_taint_flow` | **DOCUMENTED-RETAINED — live rollback path** | 2 (proven on fixture) |

---

## 1–3. The three analysis tables: NOT a broken write path

### The measurement that settles it

`bb_patterns` was called with `recordRun: true` and the handler was measured
directly on the live index (the MCP transport times out at ~120 s for a 6,911-candidate
scan, so the handler was invoked in-process to observe the write):

```
orphaned code (6911 found, 6895 recorded) recorded run 576726bc-...: new=6895 repeated=0 resolved=0
ELAPSED_MS 120943
```

Row counts before → after:

```
brain_analysis_finding       0 → 6895
brain_analysis_occurrence    0 → 6895
brain_analysis_run           0 → 1
```

`bb_security` with `recordRun: true` then added a second, independent run:

```
brain_analysis_run           1 → 2   (patterns/finding_count=6895, security/finding_count=60)
brain_analysis_finding    6895 → 6955
brain_analysis_occurrence 6895 → 6955
```

And the read-back path returns them, so the rows are not write-only litter:

```
RUNS: 1 {"id":"576726bc-...","kind":"patterns","status":"completed","findingCount":6895,"completedAt":1796279385597}
FINDINGS: 6895
SUMMARY: {"open":6895,"resolved":0,...}
```

### Why they were empty

Not a defect in the writer. **Nothing in the default pipeline records a run.**
Grepping `src/ast/` and `src/cli/` for `executeAnalysis` / `startAnalysisRun`
returns nothing: `bb index` never records an analysis run. The only writer is an
explicit `recordRun: true` on `bb_patterns` / `bb_security`, which no automated
path sets. An index that has never had one of those two tools called with
`recordRun` legitimately holds zero analysis rows — the tables are **cold by
design, not broken**.

This also explains the observed 0 in the original measurement: the tables are
request-scoped history, populated only when a human or agent asks for history.

### The real defect this exposes (reported, not fixed here)

The transport path is fragile, not the store. `bb_patterns` with `recordRun: true`
needs ~121 s on this project against the MCP call timeout, so the *documented,
supported* record-run invocation **times out at the transport layer** even though
the write path is sound. That is a usability defect in the tool surface, distinct
from the table defect this lane was scoped to fix. Recorded for the lead; the fix
belongs to the `bb_patterns` handler/descriptor lane (an async record path or a
declared long-run budget), not to the schema.

### Schema hygiene found while verifying

The DDL is duplicated: `src/brain/schema-ddl.ts` creates these three tables, and
`src/intelligence/analysis/run-history.ts:ensureHistorySchema` creates them again
with a **narrower** column set (`finding` lacks `location/limitations/evidence_class/
engine/engine_version`; `occurrence` lacks four columns). `run-history.ts` then
patches its own copies up with `ensureColumn`, so the two converge — but a fresh
database gets the full set from schema-ddl and a legacy one gets the narrow set plus
patches. This is redundant, not wrong, and it is the reason `verify-columns-written`
cannot see one authoritative definition. Left as-is in this lane (both definitions
are functionally correct); flagged for a consolidation pass.

---

## 4. `brain_query_cache` — REMOVED

This is the one table that genuinely had no purpose. Evidence:

- **No writer, ever.** `script/verify-columns-written.ts` reports *all* of its
  columns as never appearing in a write statement, and says so explicitly:
  "The cache is allocated and cleared but never populated. Either a writer is
  missing, or the table is dead weight to drop."
- **No reader, ever.** A whole-tree grep for `brain_query_cache` finds only:
  DDL + indexes (`schema-ddl.ts`), the drizzle mirror (`brain.sql.ts`), and
  housekeeping — `DELETE` on reindex, `DELETE` in `wipeProjectData`, and a
  `project_id` re-key in `project-registry.ts`. Every one of those touches a table
  nothing fills.
- The previous lane already removed the **retry loop** that wrapped its cache-clear
  (`src/ast/parallel-indexer.ts`, B4 comment): it was five attempts and a backoff
  around an operation that could never clear anything.

A cache that is never written and never read is not "legitimately cold" — there is
no path that could populate it to exercise. It is allocated, cleared, and re-keyed
for nothing. Per the lane rules ("a table with no purpose should be REMOVED, not
stuffed"), it was removed.

### What was removed

- `schema-ddl.ts`: `CREATE TABLE brain_query_cache` + its 3 indexes
  (`brain_cache_project_idx`, `brain_cache_query_type_idx`, `brain_cache_hash_idx`).
- `brain.sql.ts`: the `BrainQueryCacheTable` drizzle mirror.
- `script/verify-schema.ts`: expectation removed from `EXPECTED_TABLES` /
  `EXPECTED_INDEXES`.
- `script/index-integrity/diff-measure.ts` + `measure.ts`: the
  `brain_query_cache` measurement row.
- `script/verify-columns-written.ts`: the query_cache triage note, which is now
  moot (the table is gone, so there are no unwritten columns to explain).
- `docs/TOOLS_OVERVIEW.md`: the "Query cache" DB-artifact row. **This one was
  caught by a gate, not by grep** — `script/m31/verify-tools-overview.ts` check #4
  asserts every DB artifact named in the doc exists in the schema, and it failed
  `143/144` with `brain_query_cache` until the row was removed. Two adjacent rows
  were also corrected while there: `brain_taint_flow` is now labelled the archived
  rollback store, `brain_security_flow` (the default store) was added, and the
  `bb_security` description was corrected — it claimed to be "driven by
  `brain_taint_flow`", which has been false since M72.
- `docs/indexing/DEAD-ASSETS.md` + `docs/index-integrity/DEFECT-LEDGER.md`:
  both prior lanes had explicitly *deferred* this removal (DEAD-ASSETS: "cannot
  distinguish vestigial from a missing writer"; the ledger's B4 row: "leave the
  table... dropping it is a schema migration to reclaim nothing measurable").
  Both are now marked resolved/superseded with the reason the deferral no longer
  holds — see "Why the two earlier deferrals were wrong" below.

Fresh-DB creation was re-verified after removal — see "Verification".

### Why the two earlier deferrals were wrong

Two prior passes looked at this table and chose to leave it. Both deferrals were
reasonable at the time and both are now closed:

- **DEAD-ASSETS** said the truth "cannot be distinguished from source alone"
  between a missing writer and a vestigial table. It *can* be distinguished by
  looking for the code that would CONSULT a cache — and there is none:
  `bb_search` and `bb_ask` contain no cache lookup at all, and the live read path
  is the FTS index (99.9% populated). Query caching was abandoned; FTS replaced
  it. That is vestigial, not "missing a writer".
- **The B4 ledger row** kept the table to avoid "a schema migration that is
  breaking for any external reader of `brain.db`". That cost is zero in practice:
  the table was never populated on any database, so no external reader could be
  reading anything from it. A table that has never held a row has no consumers to
  break.

### Two references deliberately LEFT (owner call, not oversight)

Two remaining mentions of `brain_query_cache` sit in files this lane does not
own, and both are safe — removing the table cannot break them:

- `src/ast/parallel-indexer.ts` — `wipeProjectData` still lists the table, and the
  B4 retry block still names it. The wipe loop deletes each table inside its own
  `try {} catch {}`, so a missing table is a silent no-op; the B4 block already
  does nothing (it was reduced to a single `break`). **Lead-owned file — flagged
  for that lane**, not edited here.
- `src/ast/project-registry.ts` — the `project_id` re-key loop also wraps each
  table in its own `try/catch`, so the missing table is a no-op there too.
  **Outside this lane's write scope — flagged, not edited.**

Neither is a defect today; both are dead entries that should be pruned by their
owning lanes. Running `DELETE FROM` / `UPDATE` against a non-existent table is an
error the code already swallows, so there is no runtime consequence.

---

## 5. `brain_taint_flow` — DOCUMENTED-RETAINED (live rollback path)

The task asked: deliberately retained for one-release comparison, or dead weight?
**It is retained, and the retention is functional — proven, not assumed.**

The table is the write target of the `BB_SECURITY_LEGACY=1` rollback path
(`securityLegacyEnabled()` in `src/intelligence/security/rebuild/store.ts`). The
default pipeline writes `brain_security_flow` (the M72 spec-frequency engine); the
legacy gate re-enables the old token cross-product into `brain_taint_flow` so an
operator can diff/roll back one release without reverting code.

### Proven on a throwaway fixture

```
BB_DATA_DIR=/tmp/tblfx-data BB_SECURITY_LEGACY=1 bb index --no-setup
graph: 2 taint flows · 2 relationships explained
```

```
brain_taint_flow            2      ← populated by the legacy path
brain_security_flow         0      ← default store correctly empty under the gate
  ('xss', 'high', 'user_input', 'http_response')
  ('code_injection', 'high', 'user_input', 'code_execution')
```

So the table is not dead: with the gate set it fills, and `bb_security` reads it
under the same gate. Removing it would break the documented rollback.

### Retention condition (now stated in the DDL)

The DDL comment previously said "one release" without naming a release. It now
carries a dated, checkable removal condition. Removal is due when **either**:

1. bb ships **0.3.0** (next minor after 0.2.4), or
2. no code path sets `BB_SECURITY_LEGACY=1` for a full release cycle.

At that point delete `brain_taint_flow`, its 5 indexes, `BrainTaintFlowTable`, the
legacy writer block in `parallel-indexer.ts`, `src/intelligence/security/taint.ts`
(the reader), and the C4 archive note in `brain-index-health.ts`.

**Consumers verified before retaining** (a removal would have to chase all of these):
`src/intelligence/security/taint.ts` (the only reader — `FROM brain_taint_flow`),
`src/security/cross-language-security.ts` (delegates to it),
`bb_security` handler under the legacy gate, `brain-index-health.ts` (C4
archive-vs-live check, which already names the archive separately),
`project-registry.ts` re-key list, `wipeProjectData`, `verify-schema.ts`.

---

## Verification

- `npx tsc --noEmit` — clean after the removal.
- **Fresh index creation still works** with the reduced schema, proved from
  SOURCE — this matters because `bin/bb` runs the stale `dist/`, which this lane
  must not rebuild. A throwaway project was indexed through the real path
  (`indexProjectParallel` + `getRawInstance`) under a temp `BB_DATA_DIR`:

  ```
  FRESH INDEX OK — files: 1
  brain_query_cache present: false
  analysis tables: brain_analysis_run, brain_analysis_finding, brain_analysis_occurrence
  taint_flow present: true
  ```
- `script/verify-schema.ts` now carries a **negative guard** for the removal,
  matching the existing `brain_pattern` / `brain_git_cooccurrence` guards, so a
  re-added DDL cannot slip back in unnoticed. Gate reports `ALL PASS`.
- No reader of `brain_query_cache` survives anywhere in `src/`, `script/` or
  `validation/` (whole-tree grep clean after the edits).
- The three analysis tables were measured populated on the live index
  (6,955 findings / 6,955 occurrences / 2 runs) and read back through
  `getAnalysisHistory`.

## What this lane did NOT do

- Did not fabricate rows to fill any table. The analysis rows exist because the
  real producer ran; the query-cache table was deleted rather than stuffed.
- Did not fix the `recordRun` transport timeout (belongs to the bb_patterns
  surface, not the schema) — reported above.
- Did not consolidate the duplicated analysis-table DDL between `schema-ddl.ts`
  and `run-history.ts` — flagged above, functionally correct as it stands.
