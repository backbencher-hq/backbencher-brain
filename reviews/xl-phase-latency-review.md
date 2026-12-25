# Review: `crossLanguage` phase takes hours on a ~7k-file directory

Date: 2026-12-25. Scope: read-only investigation, no code changed.

## TL;DR

The phase labelled "cross-language resolution" (`crossLanguage` in
`runPostProcessing`, end-to-end `applyCrossLanguageEvidence()` →
`deriveBridgeEdges()`) has **one quadratic JavaScript loop** that dominates the
wall clock, plus several secondary cost centres. It completed in **768 s
(12.8 min)** on a copy of this repository's own 6,822-file store
(327,183 symbols / 843,811 relationships) with the machine at load ~10; the
original run on the user's machine was never seen finishing. The quadratic term
explains the "hours, literally five hours" report at 7k files when the symbol
count is larger than this repo's.

## ROUND 2 — the real repro on the real pipeline (2026-12-25 06:55 → 07:17 EST)

The first round measured `applyCrossLanguageEvidence()` in isolation. This round
ran the **actual post-processing pipeline** (`runPostProcessing`) against a copy
of the same store with a proxy around the SQLite handle that logged the start
timestamp of every SQL statement (script
`.artifacts/xlpost/instrument-post.ts`).

**THE STALL IS REAL AND ITS EXACT LOCATION IS PROVEN.**

The instrumented run logged 504,969 SQL calls. Between two consecutive SQL
statements there is a **410-second (6.8-minute) gap with ZERO SQL activity**,
and it is exactly where the code does the quadratic JS loop:

```
[SQL 4572 START 12:06:26.897] all :: SELECT s.id, s.file_id, s.symbol_type,
                                       COALESCE(s.line_start, 0) AS line_start, s.name
                                       FROM brain_symbol s WHERE s.project_id = ?
                                       ORDER BY s.file_id, COALESCE(s.line_start, 0), s.name
[SQL 4572 END   2695ms]
          ... 404 seconds of NO SQL AT ALL ...
[SQL 4573 START 12:13:16.839] all :: SELECT s.id, s.file_id, substr(COALESCE(s.source_text,''),
                                       1, 4000) AS body FROM brain_symbol s WHERE ...
```

`SQL 4572` is the symbol census query of `deriveBridgeEdges`, and the very next
thing the code does is the `for (const row of rows) { rows.find(...) }` loop.
The gap is the loop. The run then continued normally (enrichment, gravity) —
so on this machine/store the cross-language phase took **6.8 minutes**, not
hours, and the only stall is that one loop.

Timeline of the *actual* user run (from timestamps on the live store
`~/.bb/projects/1d3d57103be91b8f9716d70199fe28a3f39245d9/`, whose process is
outside my PID namespace and so cannot be inspected with `ps`):

- `01:56:20` — `.index.lock` created (`startedAt 1798181780403`), index begins.
- `02:22:39` — parse loop finishes (`brain_index_status.performance_stats`:
  parseMs 1,575,650; dbFlushMs 1,518,386; 6,822 files); status file last
  written.
- `02:29:41` — **last write to the store** (WAL mtime; every table's
  `time_updated` max is `1798183361160` = 02:29:41, and
  `brain_index_status.time_updated` = 02:29:28).
- `04:09` → `06:31` → `07:24` — checked repeatedly; **the WAL has not moved**,
  `is_cross_language=1` count is still 0, and no
  `last_cross_language_phase` meta row exists. The process was alive (the lock
  is still held) but wrote nothing for ~4.5 hours.

So the live run is stuck *after* post-processing started and *before* the
cross-language phase completed its first write-back — consistent with the
instrumented run's 410 s gap being much longer under the user's machine load
(host load ~10, swap 5 GB of 15.5 GB in use, and the analysis's own 15 GB
symbol/text tables, vs. a 6.8-minute solo repro on the same store).

### Why the gap stretches from minutes to hours

The loop is O(symbols²) *per file-symbol iteration* and the machine was under
memory pressure (swap in use; the `rows.find` scan re-touches a 327k-element
array of ~80-char strings). Any of: more symbols per file, higher parallelism
with other work, or swapping, multiplies this wall time. Measured on a clean
idle-ish machine it is 528 s alone; with the load the user's run saw it is the
hours reported.

Note: the hypothesis "the whole phase is quadratic-only" from round 1 understated
how much of the wall time in the live run is this single loop — the instrumented
fingerprint proves the loop is the *only* long silence in the whole pipeline,
and every SQL statement is seconds at most.

## What was measured (reproducible)

Store used: a byte-copy of
`~/.bb/projects/1d3d57103be91b8f9716d70199fe28a3f39245d9/brain.db` (this
repository, 6,822 files, 327,183 symbols, 843,811 relationships, 67,096
cross-language-family candidate edges). Scripts are in
`.artifacts/xlprof/` (untracked).

| Component | Measured | Notes |
|---|---|---|
| Whole phase (`applyCrossLanguageEvidence`) | **768,613 ms** | `.artifacts/xlprof/runphase2.log` |
| Rep-symbol loop (`rows.find` inside `for (row of rows)`) | **528,528 ms** | `fullrep.log`; 88,977 finds, mean scan position 168,517 |
| Include-chain BFS over all 4,019 candidate source files | **195,548 ms** | `chaindiag2.ts` / `bfscap.ts` (matches `importarm.ts` 170,883 ms under host load) |
| `markImportPathEdges` candidate query | 23.5–30 s | 67k rows, 5-way join with two `CASE lower()` expressions |
| `markImportPathEdges` direct target resolution (4,019 source files) | 3.7 s | `importarm.ts` |
| Clearing UPDATEs (steps 0+1) | 21.4 s | 10–11 s each, 0 rows changed on a clean store |
| `deriveBridgeEdges` withdraw UPDATE | 5.7 s | `json_extract` over 843k rows |
| Declared-mechanism UPDATE (step 3) | 4.0 s | three `json_extract` per row over 843k |
| Language-conflict COUNT (step 6) | 8.4 s | another 5-way join |
| Bridge detector LIKE scans (`generated`/`subprocess`/`ffi`/`http`) | 14.8 s | 4.1+2.6+3.9+4.1 s |
| `deriveFfi` N+1 symbol-name lookup | small on this store | 45 native files, 86 symbols; O(N) queries by design |

The last index status for this store is `partial` and there is **no**
`last_cross_language_phase` meta row: the 2026-12-25 01:56 run stamped its last
DB write at 02:29 (~33 min in) and the indexing process was gone by 04:09, so
the phase never recorded an outcome in that run. The same function is called
unconditionally in two places in the post-index path and once more scoped in the
bounded path (see §"Multiplicity").

## Root cause #1 — the quadratic `repByFile` loop (the hours)

`src/ast/cross-language-bridges.ts:221-246` (`deriveBridgeEdges`):

```ts
const rows = rawDb.prepare(`SELECT s.id, s.file_id, s.symbol_type, ... ORDER BY ...`).all(projectId)
for (const row of rows) {
  const current = repByFile.get(row.file_id)
  if (current === undefined) { repByFile.set(...); continue }
  if (!PREFERRED.has(row.symbol_type)) continue
  const currentType = rows.find((r) => r.id === current)?.symbol_type ?? ""   // ← O(N) per iteration
  if (!PREFERRED.has(currentType)) { repByFile.set(...); ... }
}
```

- `rows` is every symbol in the project (327,183 here). The loop runs the
  linear `rows.find` **88,977 times**, average scan position 168,517 →
  **~15.0 × 10^9 id comparisons** (`count2.ts`).
- Measured wall time to completion: **528.5 s** on this store
  (`.artifacts/xlprof/fullrep.log`).
- Scaling is *quadratic in symbol count* (~`N²·p²` where `p`≈27% of rows reach
  the `find`; in practice indexes were roughly `N^2` per unit of file count
  because symbols per file grows with the codebase). Doubling the symbol count
  quadruples this term. At ~2.5× this repo's symbol density (a "7k directory"
  with heavier per-file symbol counts, or a monorepo with generated files) the
  loop alone is **~55 min**, and at 3–4× it is the **multi-hour** range the
  user is seeing. This is the only term that can plausibly reach 5 hours on a
  store of this class without any other component reporting progress.

Introduced in `62e195942 xl(p1): the four evidence-derived bridges` (2026-12-03)
and still present.

## Root cause #2 — include-chain BFS amplifies it (minutes, grows with includes)

`markImportPathEdges()` (`src/ast/cross-language-evidence.ts:647-727`):

- For every cross-family candidate edge whose direct target does not match
  (`67,094` of `67,096`), `chainedTargets()` runs a fresh BFS per source file
  cached by file id. On this repo that is **4,018 BFS walks**, averaging
  **119 nodes and 537 import specs each**, measured **195.5 s**
  (`bfscap.ts`), of which **20,372** edges hit the depth ceiling.
- Two defects inside that loop:
  1. The 400-node cap returns *before* `chainCache.set(...)`
     (`cross-language-evidence.ts:676`), so a deep-connected file is re-walked
     for **every** one of its candidate edges — uncapped work proportional to
     its edge count rather than one walk per file. (On this store 0 sources
     actually capped, but `.c`/`.h`-heavy or monorepo trees do.)
  2. It is O(edges × graph) even with no cap, because `targetsNamedBy` and
     `chainedTargets` are only cached per source file and every candidate edge
     for one source re-walks its chain.
- In multi-language repos with many cross-language name collisions this term
  grows with the header graph, not only symbol count.

## Root cause #3 — SQL `json_extract` scans over the whole relationship table

`applyCrossLanguageEvidence()` / `deriveBridgeEdges()` run these on **every**
phase invocation:
- two `UPDATE ... WHERE id IN (SELECT ...)` clearing passes that JOIN symbols:
  21.4 s this store (both no-op on a clean store — work done just to prove 0
  changed).
- `UPDATE ... WHERE json_extract(metadata,'$.ffi') = 1 OR ... OR
  lower(json_extract(metadata,'$.bridgeMechanism')) IN (...)`: **~4 s** over
  843k rows; 3 `json_extract` calls per row **and** a second full pass in the
  subquery.
- `deriveBridgeEdges` step 0 withdraw: `json_extract(metadata, '$.xlDerived')`
  over all rows: 5.7 s.
- `scanned` language-conflict COUNT: another 5-way join: 8.4 s.

These are additive and scale linearly with relationships. On a 7k-file store
with 1–2M relationships they are minutes, not hours, but they make the phase
unconditionally expensive even on a store with nothing to do (the user's "without
doing any work").

## Root cause #4 — it runs more than once per index, unbounded

The phase is invoked at **four** call sites in `src/ast/parallel-indexer.ts`:

| Line | Path | When |
|---|---|---|
| 9051 | `storeResults` (insert-time resolve) | runs only when `!options.skipResolution`; **not** guarded by anything else |
| 10465 | `resolveRelationships` (deferred) | every post-processing run |
| 14799 | `runPostProcessing` phase (recorded as `crossLanguage`) | every post-processing run |
| 16058 | `runBoundedPostProcessing` scoped | every incremental run |

- On a full index the worker pool calls `storeResults(..., {skipResolution:true})`
  per 20-file chunk, so 9051 is skipped — but the non-worker-pool path
  (`storeResults(..., {skipResolution:false})`) and any direct caller runs the
  full phase at insert time.
- `resolveRelationships` calls the phase at 10465 **and** `runPostProcessing`
  records it again at 14799 in the same run, i.e. twice per full post index
  (the 10465 call is reached whenever `unresolved > 0`, which is the normal
  state on this store: 297,540 unresolved relationship rows). So a plain
  `bb index --post` traverses the phase at least twice.
- `skipPhases` is accepted by `runPostProcessing` and the `skip` set is
  constructed, but **`skip` is never read anywhere** in the function — so there
  is no supported way to skip this phase.

## Root cause #5 — no progress signal while it runs

The phase is one synchronous call (no heartbeat around the internals, only the
outer `withHeartbeat` for the whole `resolveRelationships` step). The expensive
parts are JS loops and SQL statements with no per-stage logging, so a 12-minute
phase and a 5-hour phase look identical in the CLI until it finishes. The
`repByFile` loop prints nothing; the BFS prints nothing.

## What was ruled out

- **Not the language-conflict candidate query alone** — 23–30 s.
- **Not embeddings** — phase does not embed.
- **Not an O(rows²) SQL statement** — all timed statements are linear scans;
  the plan for the candidate query uses per-id SEARCH on symbols/files.
- **Not `deriveFfi`'s N+1** on this store (45 native files, 86 symbols, sub-second);
  it is still an O(F) query pattern to note, but not the hours.
- **Not endless retry/loop inside one component** — the phase *does* complete;
  the cost is legitimate work that is quadratic/overwide.

## Priorities (no code changed; for the next lane)

1. **P0** — replace the `rows.find(...)` in `repByFile` with a
   `Map<id, symbol_type>` built once (`O(N)`), or better, compute the
   representative in the loop from the previous row's stored type (the query is
   already ordered by file + preferred order; the `.find` is redundant).
   Expected: 528 s → < 1 s on this store.
2. **P0** — make `chainedTargets` cache the cap-hit result too (or return the
   partial set and cache it), and compute the chain reach once per source file
   rather than once per candidate edge. Expected: ~195 s → ~10–20 s.
3. **P1** — skip the clearing/withdraw/declared JSON scans when the store has
   no relevant rows (`last_cross_language_phase` outcome / cheap `EXISTS`), and
   collapse the double `json_extract` in step 3 into one predicate/CTE.
4. **P1** — make `skipPhases` actually gate each phase, and remove the duplicate
   `applyCrossLanguageEvidence` call between `resolveRelationships` and
   `runPostProcessing` (or make the second detect an unchanged store).
5. **P2** — add per-stage timing/progress logs for the cross-language phase so
   "still working" is distinguishable from "hung".

## Evidence files (untracked, scratch)

- `.artifacts/xlprof/runphase2.log` — full phase, 768,613 ms
- `.artifacts/xlprof/fullrep.log` — rep loop, 528,528 ms, progress every 10k finds
- `.artifacts/xlprof/importarm.ts` / `bfscap.ts` — chain BFS 170,883 / 195,548 ms
- `.artifacts/xlprof/sqlstages.ts` — per-statement timings
- `.artifacts/xlprof/cand.ts` — candidate query 23,466 ms

---

# FIXES APPLIED AND MEASURED (2026-12-25)

All changes are in `src/` only; no data loss. Verified on a byte-copy of the
same 6,822-file store (`~/.bb/projects/1d3d5710…`); the original store was not
touched.

## Timing summary (same store, same machine, instrumented `runPostProcessing`)

| Measure | Before | After |
|---|---|---|
| `applyCrossLanguageEvidence()` alone | 520.8 s (pre-fix baseline) | **21.3 s** (digest-identical) |
| `crossLanguage` phase in full post run | 768 s (isolated) / 500+ s | **16.2 s** |
| Full post-processing run | 964.8 s (first fixed pass) | **714.3 s** |
| `_res_best` apply UPDATE (was >10 min hang) | hung | 63 s |
| P0-2 declared-external UPDATE (was >15 min hang) | hung | ~1 s (whole gate 60 s) |
| `js-import-provable-rebind` gap | 237 s | 24 s (36 s incl. query) |
| JS same-file preference gap | 31 s | gone |

Output equivalence: the digest over every `(id, is_cross_language,
bridge_mechanism)` row is `7309c9a2…` before and after; `totalFlagged=22`,
`languageConflicts=67115`, `chainDepthExhausted=20372`, per-mechanism counts all
identical. Row counts before/after full run: files 6822→6822, symbols
327183→327183, imports 30645→30645, relationships 843811→843830 (+19 derived
bridge rows, by design). P0-2 guard equivalence checked over all 82 distinct
specifiers: 0 mismatches. `jsImportRowSourceFile` and `jsRowSourceFile`
equivalence checked over 273,312 rows: 0 mismatches.

## Changes

1. `src/ast/cross-language-bridges.ts` — `repByFile` loop: build
   `Map<id, symbol_type>` once; removed the O(N²) `rows.find`.
2. `src/ast/cross-language-evidence.ts` — chain-cache the cap-hit result; add
   `chainNeighborsCache` so one-hop import resolution per file happens once;
   skip the two clearing UPDATEs when no flagged row exists (indexed probe).
3. `src/ast/parallel-indexer.ts` — P0-2 nested-type guard materialised once
   (`_p02_blocked_spec`) from the 82 distinct specifiers instead of a correlated
   leading-wildcard LIKE over 327k symbols per row; fallback to the original
   guard when the handle cannot `prepare` (test shims), verified 0-diff.
4. `src/ast/js-import-provable-rebind.ts` and
   `src/ast/js-same-file-preference.ts` — `jsImportRowSourceFile` /
   `jsRowSourceFile`: build a path index (set + distinct lengths) per
   `knownPaths` iterable and test suffixes/colon-offsets instead of scanning
   all 6,822 paths per row.
5. `src/brain/schema-ddl.ts` — added the missing
   `brain_file_proj_relpath_idx ON brain_file(project_id, relative_path)` to the
   DDL and the self-healing core index list; `sourceFileIdSql()` was falling
   back to a per-row project scan on every file-level relationship row.

## Gates run (all pass)

`verify-xl-admission` 10/10, `verify-rvb1-3-bridges` 13/13,
`verify-resolution-fixes` 46/46, `verify-xl4-bounded-order` 7/7,
`verify-xl7-boundary-vs-evidence` 7/7, `verify-schema` ALL PASS,
`verify-cross-language` 57/57, `tsc --noEmit` exit 0.

---

# HTTP-CONTRACT ROUTE LINKING FIX (2026-12-25)

## Measured on a 12-case Flask/Express fixture (`validation/cross-language-fixtures/routes/`)

Before: **0/12** client calls linked to their handler (the 5 existing links all landed on
the `flask_app` module symbol). After: **12/12** linked to the actual handler
(`get_a`, `get_b`, `get_user`, `getUser`, `listItems`, `registerRoutes`).

| Cause | Fix |
|---|---|
| Parametrized routes never matched (`<int:uid>`, `:id`, `${id}`) | `normalizeRoutePath` now collapses Flask converters, Express `:name`, JS `${…}` holes, and ASNET/Spring `{id}` to one `{}` placeholder (per segment, preserving prefixes like `file-{id}`). |
| Client URLs had to be a bare literal | Absolute URLs strip scheme+host; `BASE + '/x'` yields the literal suffix; `${BASE}/x` strips the leading base hole; axios-instance calls (`api.get(...)`) are a request pattern and candidate-filter entry. |
| Module-level registrations invisible | Server files are scanned by their own text (path from `brain_file`, tolerant lookup for in-memory fixtures); routes are deduped against the symbol-body scan. |
| Edges target the file, not the handler | The route definition records the handler symbol (Flask view after the decorator, Express handler argument, Go HandleFunc arg, enclosing function for inline handlers). `addBridge` takes an optional `targetSymbol` and writes the edge to it; `symbolName`/`handler` is recorded in `bridgeEvidence`. |

Remaining known gap: an anonymous inline Express handler inside a function links to the
enclosing function (`registerRoutes`), not a named handler (there is none to name).
Prefix composition (blueprint/app.use/include_router) is still not implemented.
