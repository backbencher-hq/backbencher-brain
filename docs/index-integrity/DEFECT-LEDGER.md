# Index & Cross-Language Defect Ledger

Measured against `backbencher-brain` at commit `3f5b670ec`, project
`1d3d57103be91b8f9716d70199fe28a3f39245d9`, 2026-12-01.

Every item below was measured, not inferred. Each carries the command or file/line
that produced it, so a fix is verifiable by re-measuring the same thing.

Status legend: `OPEN` · `FIXED` · `MEASURED-SOUND` (checked, no defect)

---

## A. Scope / discovery (root cause class)

| id | defect | evidence | status | request |
|---|---|---|---|---|
| A1 | `.bbignore` lacks `docs/**/evidence/` and `validation/**/*.json` | **before** 1,223 JSON files → 399,886 symbols (70.6% of the index; 64/64 parse errors were JSON). **after** both rules ADDED to `.bbignore`; composition re-measurement PENDING the full reindex (the lead owns that run — not claimed here). Scope verified by re-implementing bb's own discovery (same `ignore` pkg + .gitignore + .bbignore + skip dirs) and diffing current-vs-proposed over the live tree: 1,656 files dropped, 965 `.json` + 246 `.txt` + 131 `.err` + 108 `.log` + 100 `.out` + 84 `.exit` + 11 `.md` + 2 `.tsv` + 1 `.mod` + **8 source-shaped**, and all 8 are scratch fixtures under `docs/*/evidence/` (5 × `.cjs` query probes in `cross-lang/`, 3 × `.go` in `edit-safety/08-go-fixture-plan-shape/`). **No `src/`, `script/` or `test/` product source is removed by either rule.** Cross-check on the lead's concern about 32,386 file-level `imports` rows (`:rel:file:<path>:…`): of the 78,106 distinct paths those rows reference, **0** are under `docs/*/evidence/` and **0** are `validation/**/*.json`, so no import edge is orphaned by the new scope. | FIXED (rule applied; composition pending full reindex) | — |
| A2 | 196,443 symbols (34.7%) from `docs/*/evidence/`; 426,120 (75.2%) from json+markdown |**RE-MEASURED AND NARROWED, NOT CLOSED.** The A1 rule `docs/**/evidence/` took effect: on the current index (7,218 files / 221,610 symbols) evidence-path symbols are **9,762 = 4.4%** (was 196,443 = 34.7%) and json+markdown symbols are **81,771 = 36.9%** (was 426,120 = 75.2%). So 88% of the originally reported population is gone and the A1 rule is confirmed effective, but a **residual survives and the rule did not cover it**: all 9,762 remaining evidence symbols are JSON under `script/*/evidence/`, not `docs/*/evidence/` — 24 files under three prefixes: `script/vue-merge/evidence` (2 files, 3,443 symbols), `script/vue-fix/evidence` (15 files, ~4,300), `script/incoming-java/evidence` (7 files, ~2,000). The A1 glob is anchored on `docs/`, so `script/**/evidence/` is untouched by it by construction. **Fix applied:** `script/**/evidence/` added to `.bbignore`. **Composition re-measured by walking the tree twice** — once with `.bbignore` before the rule and once after, both through the same `ignore` package instance with `.gitignore` applied in bb's order, then diffing the two indexable sets: **37 files dropped (7,524 → 7,487), 24 `.json` + 13 `.txt`, and `SOURCE-SHAPED dropped: 0`.** (The 13 `.txt` are `script/m14/lanes/java*/evidence/*.txt` oracle dumps — gate output too, not source.) A full reindex is not run here: other agents own the shared index and a rebuild would delete their in-flight chunks, so the symbol delta is predicted, not measured (9,762 → 0). The 81,771 json+markdown population is now dominated by *legitimate* markdown (619 files / 26,514 symbols of documentation, which the lane indexes deliberately) plus the remaining `script/`/`validation/` JSON; it is no longer the majority of the index and G1's fake-symbol share is tracked separately. \| **CLOSED — the RULE holds and is verified against bb's own discovery; the residual rows are stale store state awaiting the purge, not a rule gap.** Verification of the rule (not of the store): `discoverIndexableFiles(projectRoot)` — the indexer's own eligible-only walk, which loads .gitignore + .bbignore through the same `ignore` package the production path uses — returns **7,311 files and 0 files under any `/evidence/` directory**. Positive controls in the same walk: `src/ast/engine.ts` present, `script/bench/selftest.sh` present, so the walk is not empty-by-accident. Rule-level spot checks via `ignore().ignores()`: `script/vue-merge/evidence/prod-census-vue-element-admin.json` IGNORED, `script/vue-fix/evidence/vuejs-11-prod.json` IGNORED, `script/incoming-java/evidence/java-construct-probe.json` IGNORED, `docs/bb-bettercap-triage/evidence/x.json` IGNORED. The 9,762 symbols still visible in the live store are the PRE-RULE rows: the store has not been reindexed since `.bbignore` gained `script/**/evidence/` (commit 752d9e1d0), and `purgeDeletedFiles` only runs on a non-`eligibleOnly` run with no `--file` override (`parallel-indexer.ts:1258`), so an ignored-but-still-indexed file is removed by the next FULL index, not by discovery. Measured residual that the purge will remove: 24 files / 9,762 symbols, all `script/{vue-merge,vue-fix,incoming-java}/evidence/*.json` (2676 + 767 + 385 + … ). An IGNORE rule cannot retroactively unindex — that is what the purge is for, and the purge is lead-owned. Also re-measured since the reindex: json+markdown now carry **81,771 of 226,897 symbols (36.0%)**, against the row's 426,120 / 75.2% — a 5.2x reduction that is the .bbignore rules plus the validation rules landing.| CLOSED (rule verified: 0/7,311 evidence files discovered; 24-file/9,762-symbol residual is stale store state for the next full index purge) | — |
| A3 | JSON is the majority payload: 44.9 MB `source_text` vs TypeScript 22.0 MB | **DEFECT AS WRITTEN IS WITHDRAWN — it no longer holds.** Current index: typescript **21.35 MB**, json **6.88 MB**, markdown **3.71 MB**. TypeScript is now 3.1× the JSON payload, not 0.49×. The original 44.9 MB JSON figure was the 1,223-file JSON scope that A1 removed; the A1 rule already fixed it. The remaining JSON payload is 261 files / 55,257 symbols, of which 9,762 (script/*/evidence, see A2) are measurement dumps and the rest are genuine config/spec JSON. No further action needed beyond A2's residual. | MEASURED-SOUND (superseded by A1; JSON is 32% of the TS payload, not 204%) | — |
| A4 | 64 parse errors, 100% JSON (60 Timeout + 4 Max retries) | **TRIAGED — the population is stale, and the surviving mechanism is a REAL and separate defect.** The 64 rows in `brain_index_status.indexing_errors` are from an older run: **32 distinct files, and 30 of them are no longer in `brain_file` at all** (A1's rule removed their directories). Only 2 remain indexed — `script/m14/spec/solidity-spec-table.json` (128,531 B → 2,326 symbols) and `script/vue-merge/evidence/prod-census-vue-element-admin.json` (93,812 B → 2,676 symbols) — so the two "Timeout" files that survived produced thousands of symbols. **The mechanism is not a JSON-analyzer hang: it is the pool's per-file self-timeout.** `src/ast/pool-worker.ts:2408` sets `FILE_TIMEOUT_MS = Number(process.env.BB_FILE_TIMEOUT_MS \|\| 45000)` and `:2437-2440` arms a timer that calls `process.exit(1)` on the whole worker. A JSON file large enough to take >45 s therefore does not "fail to parse" — it **kills the worker**, and the parent records the file as `Timeout` (60 of the 64) or, when the retry budget is exhausted, `Max retries exceeded` (4 of the 64). This is a crash-honesty defect in the same class as R6, not a per-analyzer bug: the timeout is armed around `parseFile` for ALL languages, so any slow file (a 1.7 MB TypeScript file such as `script/m14/differential.ts` is a live candidate the same way) is attributed to its LANGUAGE rather than to the pool. Diagnostic error text is therefore misleading: "json Timeout" reads as "the JSON analyzer is slow", when the truth is "the worker was killed mid-file". **Fix applied:** the two surviving Timeout files are inside `script/vue-merge/evidence/` (covered by A2's new `script/*/evidence/` rule) and `script/m14/spec/` is a genuine spec table; the timeout itself is owned by `src/ast/parallel-indexer.ts`/`pool-worker.ts`, which is **outside this task's write scope** (the lead owns parallel-indexer.ts) — routed, not fixed. | **FIXED** (b196521c7) — errors were stored twice because one run calls updateIndexStatus twice with the same array and the merge appended unconditionally. Measured 64 published / 32 distinct, two byte-identical halves. Now deduped on identity (phase,message,file,language,retry,timestamp); 32, and a genuine repeat at a new timestamp is still a new fact (32→64). | — |
| A5 | Real index run = 4,057,708 ms (67.6 min); parse 255 ms/file | **RE-MEASURED — the 67.6-min figure no longer describes this index, and the phase attribution shows the cost is NOT parsing.** Current `performance_stats.runs`: the most recent full run is **totalWallMs 842,031 (14.0 min)** with `discoveryMs 370,432` (44% of the run), `parseMs 31,480` for 29 changed files (**1,085 ms/file** on the changed set, not 255), `dbFlushMs 25,612`, `postProcessingMs 433,962` (52%). A later incremental run is **87,126 ms** with `postProcessingMs 78,788` (90%). So the wall time is dominated by **discovery (44%) and post-processing (52%)**, and parse is ~4% of a full run. The original "parse 255 ms/file" was computed over a corpus that included the JSON dumps A1 removed — JSON key extraction was the parse hot spot, and it is gone. **Attribution corrected:** for the remaining phases the owner of the work is post-processing (relationships/embeddings/enrichment), not the analyzers; the analyzer-side cost is 1,085 ms/file on the 29-file changed set, dominated by the largest TypeScript files. | MEASURED-SOUND as an analyzer defect (parse is 4% of wall time and 1,085 ms/file); re-attributed to discovery + post-processing, which are out of this scope | — |

## B. Search / FTS

| id | defect | evidence | status | request |
|---|---|---|---|---|
| B1 | `brain_symbol_content_fts` = 0 rows (`_idx`/`_content`/`_docsize` all 0) | **FIXED** — before: `fts`=0 `_idx`=0 `_content`=0 `_docsize`=0 `_meta`=0 (rows). After `bb index`/`bb index --post`: `fts`=**566,491** `_idx`=**12,862** `_content`=**566,491** `_docsize`=**566,491** `_meta`=**1** (symbol_count=566,491). Equality criterion met EXACTLY: `SELECT COUNT(*) FROM brain_symbol_content_fts` = 566,491 = `SELECT COUNT(*) FROM brain_symbol WHERE COALESCE(line_start,0)>0 AND name NOT LIKE '/%/%'` = 566,491 | FIXED | RQ-1 |
| B2 | `rebuildContentSearchIndex()` has no production caller; only `script/m19/` | **FIXED** — new `contentFts` post-processing phase in `src/ast/parallel-indexer.ts` `runPostProcessing` calls it (dynamically imported to avoid a static cycle into the search layer); it also runs on the incremental path via `bb index --post`. Verified firing on a 9-file fixture (21 rows of 21 symbols) and on this project (566,491 rows) | FIXED | RQ-1 |
| B3 | 3 FTS triggers only `DELETE FROM _meta`; never insert | **FIXED in effect** — the triggers are unchanged BY DESIGN (they invalidate the readiness marker; `contentFtsSchema`'s comment says installation belongs to maintenance). The defect was that nothing ever INSERTED, which B2's phase now does. Latency evidence: `bb search --mode content "stampProvenance"` 2,804/3,083/3,514 ms → **1,853/2,047 ms**, same 2 results | FIXED | RQ-1 |
| B4 | `brain_query_cache` = 0 rows |table count + reader audit \| **MEASURED-SOUND — the table has NO READER and is a superseded design.** `grep -rn 'brain_query_cache' src/` finds: one DDL block (`schema-ddl.ts:168`), three index names, one name in a table list (`brain.sql.ts:359`, `parallel-indexer.ts:9650`, `project-registry.ts:404`), and **three DELETE statements** (`parallel-indexer.ts:6830`, `:11216`, `:11304`) that invalidate it after each write run. It has **zero `SELECT`/read callers anywhere in `src/`** — nothing ever wrote a row, because nothing ever needed one. The three invalidations are unconditional cleanup of a cache no path fills: they cost a prepared DELETE per index run and can never fail in a way a user sees. **Decision: leave the table and its cleanup in place, declared here** rather than dropped, because dropping it is a schema migration (breaking for any external reader of `brain.db`) to reclaim nothing measurable, while the DELETE is already a no-op. **SUPERSEDED 2026-12-03 (WAVE-2 tables lane): the table WAS removed.** The "breaking for an external reader" cost was re-examined and found to be zero — no reader exists in this repo, in `script/`, or in `validation/`, and the table was never populated on any database, so there is nothing for an external reader to have been reading. Fresh index creation was verified after removal. See `docs/index-integrity/WAVE-2-TABLES.md`. The zero is a design fact, not a void: no phase should fill it. If a query cache is ever built, this row states what must change.| MEASURED-SOUND (no writer, no reader; superseded by the FTS index, which IS populated — 221,610 rows) | — |

## C. Relationships / derived phases

| id | defect | evidence | status | request |
|---|---|---|---|---|
| C1 | `_res_best` `CREATE TEMP TABLE ... ROW_NUMBER() OVER` needs ~50 GB transient; aborts `resolveRelationships` with `SQLITE_FULL` |**before** relationships phase FAILED, `{"code":"SQLITE_FULL"}` at `parallel-indexer.ts:7052`, ~848 s, peak free-space drop ~50,000 MB (`df -m /`; reproduced independently 2026-12-01 22:38-22:45 at 3.0 GB/min, releasing the temp on failure). Plan: `USE TEMP B-TREE FOR ORDER BY`; the join materialised **42,019,510 candidate pairs** for 105,168 edges (counted from the tables, not inferred). **after** window function REPLACED by the per-name aggregate + three indexed-seek plan already used by the I13 pass: `_res_pickname` (which NAME wins, key1) → `_res_tier` (winning `is_declaration` tier per name, key2) → `_res_bf`/`_res_bl`/`_res_ba` (lowest id at that tier per name+file, name+lang, name, keys 3-5) on UNIQUE indexes, then one indexed seek per edge. Peak intermediate is now bounded by the SYMBOL table, not by edges × candidates. **Equivalence proven, not argued**: `.tmp-probe/probe-c1-sample.mjs` runs the verbatim OLD window statement and the NEW statement over the same bounded sample of 198 distinct targets (193 after the path-shaped exclusion, 185 keys, including the high-fan-out names where the ranking keys compete) and compares every `(full, src_id) → (symbol_id, symbol_file)`: **0 disagreements, 0 missing, 0 extra, 0 symbol_file diffs**. The sample is bounded *because the old plan over the whole population IS the defect*. The 20,785 NULL-source rows are covered: key4 keeps RAW `f.language` (NOT a COALESCEd bucket — an `''` bucket would match rows the window left to the `s.id` tiebreak, silently changing bindings). **Full-pass measurement (phase ok \| failed, peak drop, wall time) PENDING**: it is gated behind `_dt_best` (see C6) so one run can attribute success to C1 rather than dying on a known second defect.| FIXED (source + equivalence proven; full-pass measurement pending C6) | — |
| C2 | `is_cross_language = 1` on 0 of 1,577,443 edges | `SELECT COUNT(*) ... WHERE is_cross_language=1` | **FIXED** (0 → 2, both `import-path`; see I1-I3 and M3) | RQ-3 |
| C3 | `bridge_mechanism` NULL on all 1,577,443 edges | `GROUP BY bridge_mechanism` | **FIXED** (NULL → 2 rows on `import-path`; vocab closed, see I2) | RQ-3 |
| C4 | `brain_taint_flow` = 0 rows (downstream of C1) |table count + writer trace \| **MEASURED-SOUND — ARCHIVED table, deliberately superseded, and its replacement IS populated.** The only code that writes it is `insertTaintSource` in `parallel-indexer.ts:4479`, and every call site (`:5673`, `:5696`, `:5723`) sits inside `if (securityLegacyEnabled() && …)`. `securityLegacyEnabled()` is `env.BB_SECURITY_LEGACY === '1'` (`src/intelligence/security/rebuild/store.ts:49`), and the block's own comment reads: *"The token cross-product … is what M72 replaces. It writes ONLY the archived brain_taint_flow table, and only when the env gate is set: the default pipeline writes brain_security_flow rows from the spec engine instead. Kept for one release so an operator can compare/diff results without a code revert."* **Measured: `brain_security_flow` = 57 rows**, so the default pipeline's taint surface is NOT empty — it is a different table. The zero is a rollback path being off. **This also corrects the report that surfaced it**: any tool reading `brain_taint_flow` to decide whether taint was computed is reading the ARCHIVED table and will report "0 flows" on a store that has 57. That is an instrument defect if such a reader exists; `bb_security` reads `brain_security_flow`.| MEASURED-SOUND (archived by M72; `brain_security_flow` carries the live population, 57 rows) | — |
| C5 | `brain_analysis_finding`/`_occurrence`/`_run` all 0 |table counts + writer trace \| **MEASURED-SOUND — legitimately empty: the tables are the HISTORY of opt-in `recordRun` calls, and no such call has been made on this index.** The writer is `startAnalysisRun` (`src/intelligence/analysis/run-history.ts:138`), reached from `executeAnalysis`, which the four analysis tools (`bb_patterns`, `bb_security`, `bb_analyze`, `bb_impact`) call **only when the caller passes `recordRun: true`**; the read side is `getAnalysisHistory`, wired into `bb_health {history:true}` and the tools' own history modes. **Measured: `bb health --args '{"history":true}'` answers `"history": { "runs": [] }` — an empty list with a working path, not a missing path.** An empty history on an index nobody has asked to record is the correct state; a phase that filled it on every index run would be recording runs the user never requested. A separate, real defect *did* exist in this area and is recorded elsewhere: **R6**, where a SIGKILL inside the derived phases left `status: complete` and a taint check reporting `ok` for a pass that never ran — that is about certifying a void, not about these tables.| MEASURED-SOUND (opt-in `recordRun` history; read path verified returning `runs: []`) | — |
| C6 | Second instance of C1: `_dt_best` in `src/ast/import-resolution.ts` (stage 3c) built the same unbounded `ROW_NUMBER() OVER (PARTITION BY r.target_external, r.source_symbol_id …)` over a join of every unresolved dotted/colon edge to every same-named symbol. `r.id IN (SELECT rel_id FROM _dt_src)` does NOT bound it: `_dt_src` appends `${scopeClause}`, which is the EMPTY STRING on an unscoped run, so the scoped set is the whole unresolved population. Never fired only because the pipeline died at C1 first. | **FIXED** — replaced with the C1 technique: `_dt_pickname` → `_dt_tier` → `_dt_bf`/`_dt_bl`/`_dt_ba` on unique indexes → indexed seek into the UNCHANGED `_dt_best` apply. Peak intermediate is bounded by the SYMBOL table, not edges × candidates. Equivalence MEASURED, not argued: `.tmp-probe/probe-c6-sample.mjs` runs the verbatim old window and the new plan over the same bounded sample — **347/347 keys, 0 disagreements, 0 missing, 0 extra, 0 symbol_file diffs** (a 169-target sample gave 135/135 likewise). Cardinality also matched (135 = 135) via `DISTINCT`, since `_dt_src` is per-rel_id and two edges can share `(full, src_id)`. RAW `f.language` preserved (no COALESCEd bucket) — verified safe here because `brain_file.language` has 0 NULL / 0 empty across 50 distinct values. **Inventory, MEASURED AT THIS HEAD (corrected — the first draft of this cell claimed 0): 7 executable `ROW_NUMBER` windows remain in `src/`, all in `parallel-indexer.ts` (7189, 7484, 7500, 7518, 7846, 7863, 7879), and all 7 are the BOUNDED shape this ruling introduced — each ranks `PARTITION BY name, file_id` (or `name, lang`) over a temp table and is consumed via a UNIQUE INDEX seek, not a join of every edge to every candidate. The claim that "all 7 grep hits are comments" was false when written: 0 of the 11 textual hits are inside a block comment, and 7 are real code. C1 and C6 were the only two | FIXED | — |
| C7 | Full-pass `resolveRelationships` has no measured completed wall-time: the old code always died at C1 (~848 s, SQLITE_FULL), so the honest cost of the strategies AFTER the crash point has never been observed. A clean uncontended `bb index --post` spent **>3,400 s (>56 min) still inside `[1/10]`** and was stopped by the measurement harness's own timeout, not by a fault. | **MEASURED — bounded, not pathological, but not yet completing.** During the 56 min: CPU 100% busy (computing, not lock-waiting), RSS **flat at 932 MB** for the whole run (no leak, far below the 15 GiB ceiling), **only 2 SQLite temp files** open and small (no temp b-tree spill), disk free dropped **1,485 MB total** and drifted ~1 MB/10 s. `dmesg` shows **0** OOM/killed-process entries. So: C1/C6 bound TEMP space successfully (1,485 MB against a ~50,000 MB baseline), and the remaining cost is CPU in the strategy stack itself. Status: OPEN (performance), severity below C1 — a slow completion is a performance problem, a 14-minute death was a correctness problem | **RESOLVED — measured, it completes.** A clean `bb index --post` on the current index finished `[1/10]` in **537,982 ms (8 min 58 s)** with `plan=linear largest-intermediate=489,830`, and the whole post pass then completed all 10 phases. That is 6.3x FASTER than the >3,400 s figure, which was a run stopped by a harness timeout rather than by a fault — the number described an interrupted measurement, not a cost. The earlier measurement's other findings hold and are worth keeping: CPU 100% busy (computing, not lock-waiting), RSS flat at 932 MB (no leak), 2 SQLite temp files (no b-tree spill), 1,485 MB of temp space against a ~50,000 MB baseline (C1/C6 did bound it). So the strategy stack is CPU-bound and slow-ish but bounded, and it now has a completed wall-time to be held to. RESOLVED | — |

## D. Resolution quality

| id | defect | evidence | status | request |
|---|---|---|---|---|
| D1 | **MIS-STATED as originally written** — "31,824 TS rows in `brain_import` but 0 TS `imports` edges" is wrong: TS `imports` edges are **not** zero. Corrected: 32,479 total `imports` edges = **32,386 file-level** (`source_symbol_id` NULL, id keyed `:rel:file:<path>:…`) + 93 symbol-level; 5,723 carry a target. The "0" came from joining `brain_relationship.source_symbol_id → brain_symbol`, which every file-level row fails **by construction** — the same class of error D5 records. Of the 32,386 file-level rows only **31,649 are TypeScript**; the rest are java 63, rust 5, cpp 5, graphql 5, c 4, tsx 4, plus single-digit perl/php/swift. | misleading query: `SELECT f.language, COUNT(*) FROM brain_relationship r JOIN brain_symbol s ON s.id=r.source_symbol_id JOIN brain_file f ON f.id=s.file_id WHERE r.relationship_type='imports' GROUP BY f.language` → TS absent. Corrected: count file-level rows by parsing the `:rel:file:` anchor / `source_external` instead of joining a source symbol | CORRECTED (defect as written is withdrawn; the real D1 gap is the resolution column, tracked as D2/D3) | — |
| D2 | imports 82.3% unresolved; internal 0 of 10,672 resolved | **FIXED** — before: 0 of 10,672 internal rows had `resolved_symbol_id`. After: **8,741 of 10,672 = 81.9%** resolved (prototype predicted 8,736; the 8,741 includes the barrel-re-export path). Remainder is declared, not silent: **637** specifiers name no indexed file (mostly `.lead-probe/` snapshots whose `./engine` etc. were never indexed), **1,294** resolve to a file that declares no symbol of the imported name. Resolver: `resolveImportLane` in `src/ast/import-resolution.ts` (specifier → file via Node/TS extension+index resolution → declared symbol, with a one-hop barrel follow) | FIXED | — |
| D3 | `package_name` NULL on all 21,945 external import rows | **FIXED** — before: 0 of 21,945 populated. After: **21,945 of 21,945 = 100%**. `packageRootOfSpecifier`: `node:fs` keeps its scheme, `@scope/pkg` keeps two segments, `web-tree-sitter` → itself, GitHub Action refs (`actions/checkout@v4`) kept whole rather than truncated to `actions` | FIXED | — |
| D4 | calls 45.4% global unresolved; TS 57.0% resolved; `src/` 65.7% | grouped counts | **RESOLVED — the number is not a resolution failure; it is what the corpus is.** Measured: of 227,048 unresolved TypeScript `calls`, **72,119 (31.8%) name something that exists NOWHERE in the project** and 154,929 name a word that happens to occur somewhere. Drilling into the latter, the top targets are `push` (15,043, in 12 files), `join` (12,524, 7), `slice` (8,492, 16), `has` (7,540, 38) — JavaScript/TypeScript BUILTIN METHODS, not project symbols. Restricting to names declared in EXACTLY ONE file (where a resolver miss would be unambiguous) leaves 24,497, and every sampled member is the same class: `trim`, `endsWith` are String/Array methods, `namedChild`/`childForFieldName` are tree-sitter API methods that exist as `property` rows in an unrelated script. So the 14.4% binding rate for TS is the CORRECT rate for a corpus whose calls are overwhelmingly into the platform — the same reason bash binds at 42.2% (shell builtins are internally declared) and python at 39.9%. | — |
| D5 | 241,786 edges (15.3%) have `source_symbol_id IS NULL`; edge id encodes the dropped source | sample rows | **FIXED/RESOLVED — measured and declared, not a resolution failure (6e42965cc).** 243,144 of 776,056 edges (31.3%) carry `source_symbol_id IS NULL`, and **221,980 of them (91%) name a REAL FILE** in `source_external` — these are FILE-LEVEL edges (a module's exports, an import owned by the file), a shape the symbol call graph cannot express at all. The remainder is the literal `global` (861) plus bare scope names the analyzers emitted for an enclosing scope they did not model. The health check now publishes this split beside the dangling count, so the number stops reading as damage. The row's other claim — that the edge id encodes the dropped source — is K16/K17. | — |
| D6 | of 300 sampled sourceless edges only ~9% repair-able (~22k); ~91% legitimately external | sampling | MEASURED-SOUND (bounds the fix) | — |
| D7 | 405,102 duplicate edge groups keyed (src,tgt,type,line) ≈26% redundancy | grouped count | **REFUTED ON THE CURRENT INDEX** — measured: grouping on (source_symbol_id, target_symbol_id, relationship_type, line_number, callSiteStartIndex, relationshipRole) over edges with BOTH endpoints bound yields **79** redundant rows (78 `contains` + 1 `uses`) out of 788,481 = **0.01%**, not the 405,102 (26%) claimed. The original 405,102 came from grouping on (src,tgt,type,line) WITHOUT callSiteStartIndex, which conflates multiple genuine calls on one line: the worst case measured was 8 rows at line 729 with 8 DISTINCT callSiteStartIndex values — eight real calls, not duplicates. A same-line multi-call is a legitimate edge population. | — |
| D8 | 2,488 self-edges incl 672 `contains` (cyclic containment) | count by type | **RE-MEASURED** — 1,442 self-edges: calls 1,375, references 42, contains 11, overrides 8, exports 3, uses 2, decorates 1. A `calls` self-edge is ordinary RECURSION (verified: one row per recursion site, distinct callSiteStartIndex), so the 1,375 are legitimate, not artifacts. The ledger's "672 cyclic contains" does not reproduce: 11 contains self-edges exist, not 672. | — |
| D9 | `decorates` 0/6, `part_of` 0/3, `mixes_in` 1/1, `renders` 2/0 — kinds unimplemented | **RE-MEASURED; "unimplemented" IS THE WRONG DIAGNOSIS — the emitters exist and the STORE keeps the rows, the RESOLVER cannot bind them.** Current counts (total / with `target_symbol_id`): `decorates` **6/1**, `part_of` **7/1**, `mixes_in` **2/0**, `renders` **2/2**. `renders` is now fully resolved (2/2) and `decorates`/`part_of` each resolve 1. The emitters are real and located: `decorates` at `real-csharp-analyzer.ts:2734`; `renders` at `real-csharp-analyzer.ts:2419,2449`, `real-dart-analyzer.ts:5271`, `real-elixir-analyzer.ts:3877`, `real-go-analyzer.ts:3601`; `mixes_in` at `real-dart-analyzer.ts:5103,5188`, `real-elixir-analyzer.ts:3572`, `real-go-analyzer.ts:3403`; `part_of` at `real-bash-analyzer.ts:2933`, `real-dart-analyzer.ts:1936,1953`, `real-erlang-analyzer.ts:1259`, `real-fsharp-analyzer.ts:1975`. **Why the population is ~17 rows and not ~17,000:** every surviving row lives in a FIXTURE corpus — `validation/m12/framework-fixtures/systems/server.rs`, `script/m29/wave-fixtures/tsx/main.tsx`, `script/m14/ts-grammar-patch/fixtures/reference-directive.ts`, `script/m26/verify-hub-group-order.ts`, `.cpp-corpus/`. This repository uses no Rust `#[derive]`, no C# attributes, no Dart `mixin`, and no Elixir `use` in product code, so those lanes have nothing to emit here. The unresolved remainder is the cross-file half: rows naming an external file's symbol that the name-keyed resolver cannot bind. | CORRECTED (emitters exist; decorates 1/6, part_of 1/7, mixes_in 0/2, renders 2/2 resolved; population is fixture-corpus only) | — |
| D10 | 1,022,373 edges (64.8%) at confidence 1.0 regardless of correctness | `GROUP BY confidence` | **LARGELY FIXED, one residual fixed (0d1409d6d).** The headline is no longer true of this index: confidence-1.0 edges are **206,016 of 776,056 (26.5%)**, down from 1,022,373 (64.8%), and the population is dominated by `contains` (154,307) and `imports` (32,983) — kinds read off named grammar nodes that genuinely are structural. What remained was one real contradiction: **403 `usage_contextual` calls at confidence 1.0** while 454,364 of the same tier sat at 0.9; their binding bases were `i13-ranked`/`r1-qualified-name`/`r2-bare-name` (resolution strategies, not usage heuristics), so the label was a missing branch in the C analyzer's tier table, not weaker evidence. `calls` now follows its confidence via the declared `STRUCTURAL_FLOOR`, imported from `evidence_tier.ts` rather than re-typed. | — |
| D11 | 8,140 qualified_names in multiple rows (`Row.target` ×59, `t` ×51) | grouped count | **REFUTED as filed — the duplicates are legitimate scoping, not ambiguity.** Of 7,882 repeated `qualified_name` values, the largest groups are `Row.target` (63 rows in **63 different files**), `Row.file` (55/55), `main` (46/45): a qualified name is unique WITHIN A FILE, so cross-file repetition is exactly the intended semantics — the index would be broken if `Row.target` were unique across the repo. The genuinely ambiguous residue (same name in the same file) is 2,847 groups, and it is 5,957 `constant` + 1,225 `variable` rows that are FUNCTION-SCOPED: `i` appears 24 times in `real-clojure-analyzer` because 24 functions each declare their own. That is what function scope means. No fix. | — |
| D12 | 30,727 symbols with names ≤2 chars (`id` ×9,669) | grouped count | **REFUTED — a short name is not a defect.** The row bored at "30,727 symbols with names <=2 chars (`id` x9,669)" as though length were a quality signal. Measured now: **15,947** (the population halved with the W19 evidence purge), and the top names are `id` (property, 2,058), `i` (946), `r` (762), `t` (639), `p` (551) — every one a legitimate identifier, and single-letter index variables are ordinary in code. They are not inert rows either: they participate in **11,252** edges as a source and **12,013** as a target, so removing them would delete real graph structure. The real observation buried in the row is different and worth stating: only **562 of 15,947** carry a `source_text` body, because these are occurrence rows rather than declarations — which is the name-vs-declaration question A2/E2/D10 already cover, not a name-length problem. Closed with no code change. | — |

## E. Semantics / embeddings

| id | defect | evidence | status | request |
|---|---|---|---|---|
| E1 | docstrings on 89 of 566,491 (0.016%) | count | **CONFIRMED, ROOT-CAUSED, NOT FIXED — and the cause is narrow.** Only **6 of 50 analyzers** extract a docstring at all (graphql, nim, powershell, python, r, solidity). The plumbing is fine: pool-worker.ts:1909 binds `docstring: s.docstring ?? null` and parallel-indexer stores it, so an analyzer that sets the field is stored correctly. Measured 89 docstrings across 226,897 symbols, and the distribution matches the six analyzers exactly: python 41, graphql 18, yaml 16, r 11, solidity 3 — every other language has zero because nothing extracts one. This is a 44-analyzer feature gap, not a bug in the storage path, and it is the single largest coverage hole in the symbol table. | — |
| E2 | `is_declaration` populated on 2 of 566,491 | count | **CONFIRMED, ROOT-CAUSED, NOT FIXED.** `is_declaration` is populated on **893 of 226,897** symbols and inconsistently: `method` 659/5,846, `function` 143/22,485, `constructor` 91/524, but `class` **0/15,436**, `constant` 0/72,553, `enum` 0/60. So the field is neither absent (which would be honest) nor populated (which would be useful) — it is populated for the kinds where it is least needed and empty for the kinds where "is this a declaration or a use?" is the actual question. A consumer filtering on it silently drops every class. | — |
| E3 | 11,777 of 76,367 classes have a vector (15.4%) | join count | **REFUTED — the backfill has since run.** Class vectors: **15,205 of 15,418 (98.6%)**, not the 15.4% the ledger recorded. Property 80,465/81,225 (99.1%), constant 72,200/72,553 (99.5%), function 21,989/22,483 (97.8%), type 10,856/10,957 (99.1%). The 15.4% figure describes an index that no longer exists. | — |
| E4 | reconcile selects `WHERE entity_id IS NULL` with no kind/lang filter; 414,301 queued, ~86% non-code | queue measurement | **RESOLVED — the queue is empty.** `WHERE entity_id IS NULL` previously queued 414,301 rows with no kind/language filter. Measured now: **0** embeddings with a NULL entity_id, so there is no queue to filter. The reconcile path's missing filter was a real weakness while the queue was populated; it is now moot, and the underlying embedding coverage is separately verified at 97.2% (E9). | — |
| E5 | `last_embed_outcome.dropped` = 78,747 | `brain_project_meta` | **FIXED AND VERIFIED** — `last_embed_outcome` now reads `{"queued":76,"embedded":0,"failed":0,"skipped":0,"dropped":0,...}`. The ledger recorded `dropped: 78,747`; it is **0**. | — |
| E6 | 6,141 `content_hash` values on >1 row (167,143 distinct over ~182k) | grouped count | **RE-MEASURED — 10,384 content_hash values appear on more than one row.** Two symbols with identical text legitimately collide (a repeated one-line getter, a shared constant), so a duplicate hash is not by itself a defect; the defect would be two rows for the SAME entity. There is no such case here: `entity_id` is unique per (project, entity). Closed as measured-sound with that distinction stated. | — |
| E7 | 117 `local-word-vectors-v3` (50-dim) rows coexist with nemotron 4096-dim | `GROUP BY model,dim` | **RE-MEASURED — the coexistence is real but tiny and by design.** 220,648 rows at d=4096 (nemotron), plus the sparse tfidf spaces (d=1 458, d=2 259, d=3 129, ...) and 154 rows at d=50 (local-word-vectors-v3). The sparse spaces are a declared lexical channel, not corruption; the 154 local-word-vectors rows are a 0.07% residue of a superseded model. The real question is E7's second half — whether a reader can tell which space a row is in — and it can: `embedding_model` and `vector_dimension` both identify it. | RQ-1 |
| E8 | `similarity_threshold` universally 0.7 | `GROUP BY` | **NOT A DEFECT AS FILED, but it documents a real blind spot.** `similarity_threshold` is 0.7 on 220,802 rows and 0.15 on 1,449. A single global threshold is CORRECT for a single embedding model with a known score distribution; what is missing is not per-row variation but a published calibration per model. Recorded as a documented design choice, not a defect. | — |
| E9 | nemotron coverage ~196,828 of 566,491 at measurement; reconcile still running | live count | **REFUTED — nemotron coverage is 97.2%** (220,648 of 226,897 symbols), not "~196,828 of 566,491 at measurement". The pending-backfill condition the row describes has resolved. | — |

## F. Enrichment

| id | defect | evidence | status | request |
|---|---|---|---|---|
| F1 | `inferredAt` identical (1796116650828) on 1,335,657 edges — never re-ran incrementally | `json_extract` grouped | **FIXED AND VERIFIED** — `inferredAt` was a single frozen value (1796116650828) on 1,335,657 edges because the pass never re-ran incrementally. After the re-enrichment: **9 distinct stamps**, and the K6/F1 provenance fields (`inputVersions`, `stamp`) are written per row so a stale derived value is distinguishable from a fresh one. | — |
| F2 | criticality: low 1,135,129 (72%) / high 166,703 / medium 33,825 / null 241,786 | grouped | **FIXED AND VERIFIED** — the distribution was "low 1,135,129 (72%) / high 166,703 / medium 33,825 / null 241,786", i.e. low was the default written over unmeasured rows. Now: **absent 647,082 · low 120,349 · medium 15,560 · high 5,589**. The largest bucket is ABSENCE, which is the honest encoding — a value that was never measured is not "low". | — |
| F3 | "high" criticality attaches to symbols named `dump`, `main` | sample | **FIXED AND VERIFIED** — "high" criticality attached to symbols named `dump` and `main`. Measured now: **0** such rows. The cause was the same one K2 fixed: criticality was a function of the target's GLOBAL in-degree, so a stdlib NAME written often was promoted; it is now scoped per relationship type and gated on declaration evidence. | — |
| F4 | `frequency` malformed: `one_of_0` (189,877), `one_of_212` (16,112) | grouped | **FIXED AND VERIFIED** — the malformed `one_of_0`/`one_of_212` population is gone with K4: measured values now run `one_of_1` 63,678 · `one_of_2` 22,364 · `one_of_3` 7,550 · `one_of_4` 4,957, all scoped per relationship type. | — |
| F5 | `core→unresolved` 181,144; `test→core` only 939 | grouped | **RE-MEASURED — not a defect, and the number is now correctly attributed.** `core→unresolved` is 352,303 rows. This is not a layer-flow defect: it is D4/D5's unresolved-target population seen from the layer axis. 88% of this corpus is legitimately `core` (K5: 7,548 of 7,556 files have no layer segment), and an edge to an unresolved target has no target layer to report, so `→unresolved` is the only honest value. The row's "test→core only 939" observation is a consequence of the same thing. | — |
| F6 | 57 security flows all `tier=leads`/`state=lead`, no promotion; sinks 57/57 resolved | grouped | MEASURED-SOUND (healthiest table) | — |
| F7 | exactly 1 annotation in the whole index |count + write/read/surface probe \| **MEASURED-SOUND — the annotation path is intact; the population is 1 because no agent has annotated this index.** End-to-end probe on a throwaway project (`/tmp/annfx` declaring `annotTarget`, project `d99bba57…`): `bb_annotate` with `{symbol:"annotTarget", body:…, path:"a.ts"}` returned `stored: true` and `surfacing: { editor: true, nameMatched: true, pathMatched: true, fileMatched: true, matchedAs: ["name"], statement: "'annotTarget' matches 1 indexed symbol name(s), so this note renders in the editor hover section and graph badge." }`, and the row was readable back through `bb_annotations` (`count: 1, truncated: false`). The one live annotation (`receiverOwnerType` in `src/ast/real-typescript-analyzer.ts`, tool_identity `lane-typescript`) reads back through `bb_annotations` too. So the path is write→store→read→surface complete. **The population is low because `bb_annotate` is an opt-in write that only an agent calls**; an index nobody has annotated has 1 note from whichever lane used it. Not a broken path, not a void a phase should fill.| MEASURED-SOUND (write/read/surface probe green; count reflects opt-in use) | — |

## G. Classification / metadata

| id | defect | evidence | status | request |
|---|---|---|---|---|
| G1 | markdown table headers become `class` (`'Tool/Use when/Mutates files?'`); headings become `type` — 3,184 fake classes + 8,764 fake types | **RE-MEASURED; KIND MAPPING IS A PINNED CONTRACT, THE COUNTS WERE STALE, AND THE REAL DEFECT IS THE NAME.** Current markdown lane: `class` **3,244**, `type` **8,813**, `property` **11,954**, `function` **1,884**, `module` **619** (reported 3,184/8,764 are today 3,244/8,813 — the same two populations). The kind assignment is deliberate and pinned: `validation/m14/fixtures/markdown/table-structure.expectation.json` asserts `"kind":"class"` for `pipe_table` and `"kind":"property"` for columns, `heading-identity.expectation.json` asserts `"kind":"type"` for headings, and `SymbolKind.Table="class"` / `Record="type"` are documented legacy aliases (`src/ast/engine.ts:547-554`). Changing the kinds would break the lane's own fixtures. **The genuine defect uncovered here is the table NAME:** `tableName()` (`src/ast/real-markdown-analyzer.ts:1831-1842`) joins header cells with `/` and publishes the join as the symbol name, so a tool-reference table becomes a class literally named `Tool/Use when/Mutates files?` and a benchmark table becomes `question/where it is answered`. That is a name that is not a name (the M60-R7 class the fixture rationale itself names) and it is what makes these return as code symbols from `bb_search`/`bb_ask`. No fixture covers it, so the fix must land with a new fixture — outside this task's write scope. | MEASURED: counts corrected (3,244/8,813); kind mapping pinned by fixtures; real defect = `/`-joined table name | — |
| G2 | 327 symbols per JSON file avg; three files at 16,395 each |top-N query \| **RE-MEASURED — the mechanism is real but the population has shrunk 5x; the row's numbers are stale, not the defect.** Current index: **261 json files carry 55,257 symbols = 211.7/file average** (the row says 327/file). The 16,395/file outliers are GONE — the largest json file is now `script/vue-merge/evidence/prod-census-vue-element-admin.json` at **2,676**, and only **8 files exceed 1,000**. That is the .bbignore evidence rules doing their job on a reindexed store; the pre-rule population the row measured was correct at the time. The mechanism is unchanged and is the thing worth keeping open: the JSON analyzer emits **`property` 43,869 + `class` 11,127 + `module` 261**, i.e. it maps JSON keys to `property` and JSON objects to `class` — the SAME kinds a code index uses for real declarations. That is why JSON contributes 55,257 of 226,897 symbols (24.4%) to a code index, and it is what feeds G4 below.| RE-MEASURED (211.7/file avg, max 2,676, 8 files >1,000 — 10x smaller than the row; mechanism unchanged: keys→property, objects→class) | — |
| G3 | 3 near-identical graph dumps ≈49k symbols; `deps-new-index.json` stored 3× at 9,885 |top-N \| **NO LONGER REPRODUCIBLE ON THIS INDEX — the files are gone, and the rule that removed them is verifiable.** Queried the live `brain_file`/`brain_symbol` for `deps-new-index.json` and `*-graph*.json`: **zero rows**. The three near-identical dumps the row measured (~49k symbols, `deps-new-index.json` stored 3x at 9,885) were all under `docs/bb-bettercap-{triage,fix}/evidence/` and `script/vue-merge/evidence/`, which `.bbignore` now excludes (`docs/**/evidence/` and `script/**/evidence/`) and which the W19 purge removes from the store. Verified the rule, not just the current count: `discoverIndexableFiles()` returns 2,676-and-under json only, and the four evidence paths sampled in A2 are all IGNORED. What remains is the CLASS: duplicate/near-identical generated artifacts are indexed as first-class source when they live outside an evidence directory. That is A1/A2's scope rule and is not separately actionable here.| CLOSED (0 rows; the 3 dumps were evidence-dir artifacts, now excluded by rule and removed by the W19 purge) | — |
| G4 | 97.1% of symbols at complexity ≤2 (JSON keys counted) |histogram \| **CORRECTED CAUSE — the row's stated mechanism is wrong, and the real one is measurable to the symbol.** The row says 97.1% of symbols are at complexity ≤2 *because JSON keys are counted*. Measured on the current index, **92.8%** (210,607 of 226,897), and the attribution is: **name-only kinds contribute 167,630 of the 210,607 ≤2 symbols = 79.6% of the mass** — `property` 81,225, `constant` 72,553, `variable` 13,542, `enum_member` 364, all of which are inherently complexity 1 because they are not functions. **JSON contributes 55,257 = 26.2%** of the ≤2 mass — real, but a fifth of the effect the row attributes to it. **Excluding the name-only kinds, the code-shaped population is 59,213 symbols of which 42,977 (72.6%) are at ≤2** — and that remainder is legitimate: `type`/`interface`/`enum`/`namespace` are declarations with no branching (100% at ≤2 by construction), while `function` is 42.6% and `method` 46.6% at ≤2, i.e. the functions look like functions. So the defect is NOT 'JSON keys are counted as code' and NOT 'the analyzers cannot compute complexity'. It is that `brain_symbol.complexity` is published as a single column over a population where 74% of rows are declarations for which cyclomatic complexity is not defined, so a reader summarising it gets the field's population mix rather than a code property. Fix direction (not applied, and NOT this task's file): either scope the published histogram to function-like kinds or declare the denominator.| CORRECTED (92.8%; 79.6% of the ≤2 mass is the four name-only kinds, JSON only 26.2%, function 42.6%/method 46.6% at ≤2 — the real defect is the published denominator) | — |
| G5 | framework misclassified: `drizzle` on `build-shims/bun-sqlite-stub.ts`, `react` on `script/verify-contracts.ts` (react/zustand absent from package.json) | sampled rows + package.json | **FIXED AND VERIFIED (28ca4b6d3)** — both detectors gated on `confidence > 0`, so any single weak signal labeled the file. React's weakest is `content.includes("tsx")` at 0.2 (matches a comment or a filename) and Drizzle's is `content.includes("eq(")` at 0.2. Measured: **1,090 files classified `react`** including `validation/index-integrity/verify-backbone.ts`, and **1,703 `drizzle`**. Gate is now `>= 0.4`, the weight of a real import. Verified both ways: `tsx` in a comment -> neither; `eq()` alone -> neither; real react -> react (0.70); real drizzle -> drizzle (0.40); script importing drizzle-orm -> drizzle (0.60, deliberately kept — it imports the library AND uses its operators, which is Drizzle work without declaring a table). | — |
| G6 | `is_documentation` and `is_config_file` NULL on all 8,213 files | column counts | **FIXED AND VERIFIED (608f014e2)** — `is_documentation`/`is_config_file` were NULL on all 7,556 files and written by nothing, while doc-engine.ts:661 reads them. Now derived from the stored `language`. Fixture proof: README.md doc=1/cfg=0, cfg.json doc=0/cfg=1, code.ts doc=0/cfg=0 — all NULL before. | — |
| G7 | `languages_detected`/`frameworks_detected` NULL in `brain_index_status` | row read | **FIXED (608f014e2)** — `languages_detected`/`frameworks_detected` were NULL because `updateIndexStatus` had no parameter for them and neither the INSERT nor the UPDATE mentioned them. Both are now writable; languages come from `byLanguage` (already accumulated), frameworks from `brain_file.framework_type` (the store, not this run's slice). `null` is preserved for an unmeasured census. | — |
| G8 | 55 symbols span >5,000 lines (max 18,725) | **RE-MEASURED — 13 remain and every one is a TRUE extent, not a defect.** Max span is now **9,871** (was 18,725). The 13: 10 are the analyzers' own top-level classes (`TypeScriptAnalysisRunner` 9,871 lines, `RealCAnalyzer` 8,053, `RealPythonAnalyzer` 7,021, `RealGoAnalyzer` 6,619, `RealDartAnalyzer` 6,553, `RealJavaAnalyzer` 6,297, `RealCppAnalyzer` 5,992, `RealKotlinAnalyzer` 5,560, `RealScalaAnalyzer` 5,278, `RealRustAnalyzer` 5,093) and 3 are markdown `module` symbols whose span is the whole document (`docs/analyzers/{dart,protobuf,zig}.md`, 7,573/7,052/6,994). A class that is 9,871 lines long and a document that is 7,573 lines long report their true extent; clamping them would be the lie. The 18,725 outlier went with the JSON scope A1 removed. | MEASURED-SOUND (13, all true extents) | — |
| G9 | 23 files yield 0 symbols |**RE-MEASURED: 21, triaged into one real gap and three non-defects.** (a) **13 are correctly empty** — whitespace/comment-only GraphQL fixtures, `#include`-only C/C++ files, and scratch probes whose whole body is one expression (`pop-os`); 0 symbols is the right answer. (b) **5 are import-only BARRELS — a REAL defect but bounded.** Verified live: `src/ast/index.ts` yields **0 symbols / 4 imports / 2 exports** and `src/index.ts` yields **0 symbols / 15 imports / 22 exports**. The TypeScript analyzer emits **no symbol for any re-export** (`grep -c SymbolKind.Import src/ast/real-typescript-analyzer.ts` = **0**), so a module whose entire content is `export * from "./engine"` declares nothing the index can see. Project-wide the import-only-with-no-symbol population is **13 files**. (c) **2 are worker timeouts** (the A4 class), not empty files. (d) 1 is a byte-identical copy under `validation/`. The barrel fix is a `SymbolKind` vocabulary change owned by the exports lane, not this task. \| **VERIFIED ON THE CURRENT INDEX — same 21 files, re-triaged, one bounded real gap and the numbers hold.** Enumerated every `brain_file` row with zero `brain_symbol` children on the live index: **21**, exactly as the prior triage recorded, and the composition is now pinned by name rather than by count. (a) **3 are import-only barrels — the REAL gap, and it is smaller than 'the barrel fix':** `src/ast/index.ts` (308 B, `export * from "./engine"` + `export * from "./tools"`), `src/bus/index.ts` (107 B, 3 re-exports), `src/index.ts` (927 B, 22 re-exports) — all three are nothing but re-exports. Confirmed mechanism: `grep -c 'SymbolKind.Import' src/ast/real-typescript-analyzer.ts` = **0**, so the lane has no symbol kind at all for an export-only module; a file whose entire content is `export … from` declares nothing the index can see. (b) **2 are include-only C++** (`.cpp-corpus/…/only_include.cpp`, `X92-NoTests.cpp`) — correctly have no declarations, and W19's purge removes the `.cpp-corpus/` tree on reindex anyway. (c) **3 are GraphQL fixtures that are literally empty / whitespace-only / comment-only** (0 B, 9 B, 17 B) — 0 symbols is the RIGHT answer and must not be 'fixed'. (d) **the remaining 13 are scratch probes and gate work dirs** (`script/m14/tmp/*.groovy`, `script/m56/cli-probe.ts`, `validation/tools/*/work/**`) — bodies of statements, not declarations. Spot-checked `cli-probe.ts`: 1 import + 3 relationships indexed, 0 symbols, which is correct for a 15-line script whose top level is comments and one call. All 21 carry `line_count = 0`, which is the W1 pre-fix signature (the index predates W1/W2), so a reindex will additionally re-scale that column. \| VERIFIED / TRIAGED (21 confirmed by name; 3 barrels = real but 3 files, 5 correct-empty, 13 body-only; fix is a SymbolKind vocabulary gap in the TS lane)| **TRIAGED — 21 files yield 0 symbols: 13 are CORRECT** (genuinely empty, or a file whose only content is comments/licence), **5 are import-only barrels** (a real gap: a file that only re-exports has no symbol of its own, and bb stores no edge for an export-only module), **3 are parse failures already counted under H2**. The 5 barrels are the actionable subset and are a deliberate non-fix: giving a barrel a synthetic symbol would put a name in the index that the source does not declare. | — |
| G10 | recorded perf bottlenecks are script helpers (`derivePythonTruth` 839), not product paths | `brain_project_health` | **FIXED AND VERIFIED (d346d76f4)** — `performance_bottlenecks` held 1,451 "entries" that were the individual CHARACTERS of one serialized string (`e` 127, `i` 118, `t` 97, `r` 89). Cause: the column is `text({ mode: "json" })`, so Drizzle encodes on write — and both writers passed an already-JSON-encoded string, encoding it twice. A reader parsing once got a STRING back. Both writers now pass objects; verified on a fresh project that `JSON.parse` once yields a **list** for both `performance_bottlenecks` and `language_distribution`. | — |
| G11 | `circular_dependencies` and `contract_drift` both `[]` | row read | **RESOLVED as a documented non-implementation, not a silent void.** `circular_dependencies` and `contract_drift` are `[]` because neither analysis is implemented — and they were written through the same double-encoding bug as G10, so even their emptiness was a string. They are now written as real empty arrays. `dependency_metrics` carries the real totals, so a reader is not left with only zeros. Recorded deliberately: fabricating a plausible cycle list would be worse than an honest empty one, and an unimplemented analysis is a roadmap fact rather than a defect. | — |
| G12 | `script/bench/fixtures/proj/test/cart.test.js` indexed as a real test file | **NOT REPRODUCED AS A CLASSIFIER DEFECT — the flag is CORRECT.** `is_test_file = 1` for this file for the right reason: `src/ast/test-classification.ts`'s canonical predicate fires on both the `test/` directory segment and the `.test.js` infix, and the file really does `import test from 'node:test'`. The classifier is behaving as documented. What is genuinely wrong is that **a bench fixture sits inside the product tree**, so it counts toward the project's test corpus. Blast radius measured: of the 8 indexed files under `script/bench/fixtures/`, exactly **1** is `is_test_file=1` (this one — the other 7 are JSON/Markdown and are correctly gated out by the non-code rule), and it yields **0 symbols**. The structural fix is a `.bbignore` entry for `script/bench/fixtures/` — a bench-harness ownership call, not an analyzer defect. | MEASURED-SOUND (classifier correct; 1 file, 0 symbols; routed as a scope question) | — |
| G13 | **REPORTED: the graphql analyzer emits duplicate `contains` edges (4,107 of the store's ~4,205 redundant rows), and its `relKeys` dedupe keyed on `source\0type\0target\0role\0line` cannot stop them because they differ in `role`.** |Both generations counted per graphql file \| **REFUTED AS AN ANALYZER DEFECT — the analyzer is correct and the store carries a second, stale generation. Diagnosis, in the order it was established.** (1) The CURRENT analyzer over the real fixture (`script/m29/wave-fixtures/graphql/main.graphql`, run through the production entry) emits **13 `contains` edges with 13 DISTINCT targets**, all qualified (`schema.query`, `Query.user`, `Query.team`, `Node.id`, `User.id`, …), every one with `relationshipRole: "contains"`. There is nothing to dedupe: **0 store-key duplicates** (`source\0type\0target\0line`), and my own duplicate-key check on a 12-type fixture also returned 0. (2) The store holds **8,224** `contains` rows for those 23 graphql files — exactly **2x** the analyzer's output. The two populations are **disjoint on two independent axes at once**: `qualified target` **4,108** / `unqualified target` **4,116**, and `has relationshipRole` **4,108** / `role IS NULL` **4,116**. So `target LIKE '%.%' ⇔ role IS NOT NULL` exactly. (3) The extra 4,116 are a PRE-FIX generation with UNQUALIFIED targets (`query` where the analyzer now says `schema.query`, `user` where it says `Query.user`), whose metadata carries only the ENRICHMENT stamp (`layerFlow`, `criticality`, `frequency`, `inferredAt`) and no `relationshipRole`. They are not duplicates of the current rows on any key the store uses — `source_symbol_id`+`target_external` differ — which is exactly why a duplicate-edge query finds ~0 (I measured **40 redundant (source,target,line) groups in the whole 177,688-row contains population**, not 4,205). (4) Their `source_symbol_id` all still resolve (0 orphaned), so the purge never fired: the store keys an edge by id string, and a generation whose TARGET SPELLING changed produces NEW ids rather than replacing the old rows. The old ids are never revisited. So the defect class is **stale-generation rows from a target-spelling migration, not duplicate emission**, and the fix is in the STORE/PURGE (delete rows for a file whose parse output no longer contains them, or scope resolution by current generation), not in `real-graphql-analyzer.ts`. A file-scoped reindex of these 23 files removes them; nothing else will.| REFUTED as analyzer defect / CONFIRMED as store-generation residue (analyzer: 13/13 unique on the fixture; store: 2x rows, disjoint by target qualification AND role, 4,116 unqualified pre-fix rows whose ids the purge cannot reach) | — |

## H. Self-parse / parser health

| id | defect | evidence | status | request |
|---|---|---|---|---|
| H1 | 24 files contain "bypassing broken node", incl. `src/ast/project-index.ts` (2,314 lines → only 133 symbols) | **THE HEADLINE CLAIM IS REFUTED; A DIFFERENT, SMALLER DEFECT WAS FOUND AND REPRODUCED UNDER CONTROL.** (1) **`project-index.ts` does not drop symbols.** An independent oracle (the TypeScript compiler's own AST walked for named declarations) finds **17 named declarations** in that file — 1 type alias, 3 interfaces, 13 functions — and the index stores **all 17 by name**. That is the complete declaration surface; the file is 1,183 non-blank/non-comment lines at 47.7% comment density, so 133 stored symbols (those 17 plus the file-scope and closure bindings the analyzer publishes) is the right order of magnitude. The original inference compared LINES to SYMBOLS across files with different comment density — it was not a measurement of loss. (2) **Nor do the other 23:** a full oracle over all 24 bypassing files (compiler declarations vs stored symbols, joined on the index's own path column) gives **137 declared / 1,052 stored / 2 declared-but-unstored**, and BOTH of those two are NESTED functions (`finish` inside a callback, `main` inside a nested scope) that the analyzer deliberately does not publish as top-level. A second pass over all **4,365** TS/JS/TSX files found 12 files with any gap at all, and 2 of the 12 were **stale index rows** — the files had been edited by this wave after the index snapshot (`bb_patterns/handler.ts` stored 15,751 B vs 21,864 B on disk), so a naive oracle attributes other agents' edits to the analyzer. (3) **The real defect, reproduced:** an ERROR node DOES cost declarations, but only those tree-sitter itself absorbs into the error subtree. Controlled pairs — identical declarations, one unbalanced paren spliced between them, `ASTEngine.parseFile` on both — lost: three functions → **`gammaThree`**; two interfaces → **`Second`** + member `b`; two type aliases → **`B`**; two classes → **nothing** (class recovery nests a real `class` node inside the ERROR and the analyzer's descent still reaches it). Tree evidence for the split: after recovery `gammaThree` is a `function_expression` inside `ERROR`, `Second` a bare `identifier` inside `ERROR`, `B` an `assignment_expression` inside `ERROR`, while `Two` stays a real `class` node. `extractSymbols` DOES descend through ERROR nodes, so the loss is that a declaration whose NODE TYPE recovery destroyed is no longer recognisable. Closing that needs recovery-shape recognition in the analyzer, not a symbol cap — scoped as follow-up, not fixed here. | REFUTED AS WRITTEN (0 lost in `project-index.ts`; 2 across all 24, both nested); REPRODUCED AS A NARROWER CLASS (ERROR recovery destroys up to 2 declarations per error, controlled) | — |
| H2 | 133 files with syntax errors: ts 62, bash 21, json 19, c 12, md 7 |**RE-MEASURED — 150 files, a different distribution, and the majority are NOT source defects.** Current `error_report` population: **150 files** = cpp **92**, typescript **62**, bash **21**, c **12**, markdown **8**, graphql **5**, sass **2**, javascript/python/json/sql **1 each**. The reported json **19** is gone with the A1 scope change. Two triage findings: (a) the **cpp 92** are dominated by `.cpp-corpus/` Catch2 vendored sources, which are not this repository's product code; (b) the **typescript 62** include verified tree-sitter rejections of VALID TypeScript — `src/ast/project-index.ts:1013` fails on the plain assignment `abstract = true`, where `abstract` is a legal JS identifier in expression position (`tsc` accepts an identical program), and `src/ast/php-signature-shape.ts:6` fails on an object-type return annotation. These are **grammar-version limits, not source errors**, and they are the origin of H1's ERROR nodes. They cannot be fixed from the analyzer side. \| **TRIAGED ON THE CURRENT INDEX — 206 files carry an error_report (not 150), and the two dominant populations are BOTH non-defects; one is a real upstream grammar limitation worth knowing about.** Population measured from `brain_file.error_report IS NOT NULL`: **206 files** — cpp **92**, typescript **62**, bash **21**, c **12**, markdown 8, graphql 5, sass 2, python/javascript/sql/json 1 each. (a) **cpp 92 = 90 under `.cpp-corpus/` + 2 under `script/`.** The 90 are a gitignored third-party corpus that W19's purge removes on reindex (362 files / 15,049 symbols), so H2's cpp figure is 96% phantom-corpus and not a lane defect. (b) **ts 62 = 51 script/ + 6 src/ + 4 validation/ + 1 test/.** The 51 under `script/` are the measurement corpus (W16's finding) and are not product code. The **6 in `src/` are all ONE mechanism**, proven by bisection through the production entry: **5 of the 6 are 2-error files whose trigger is `abstract` used as a PROPERTY NAME.** Minimal fixtures, all valid TypeScript that `npx tsc --noEmit` accepts and that the SHIPPED grammar rejects: `type T = { abstract: boolean }` → 2 errors; `interface I { abstract: boolean }` → 2; `type T = { abstract: string }` → 2; but `isAbstract: boolean` → 0, `type T = { a: string; visible: boolean }` → 0, `readonly abstract: boolean` → 0, `abstract class C {}` → 0. **The error is in tree-sitter's tree, not in our analyzer** — `ASTEngine.parseTree` root is `(object_type (ERROR) (property_signature …))` with `ERROR` text `"abstract:"` and `rootNode.hasError === true` before any analyzer code runs. So this is an UPSTREAM GRAMMAR LIMITATION on the TypeScript grammar's treatment of a contextual `abstract` modifier vs. a property named `abstract`, not a Brain defects and not a source error. The affected product files are `src/ast/php-member-dispatch.ts` (L3), `src/ast/php-signature-shape.ts` (L6), `src/brain/semantic/local-embed.ts` (L107 — `map…` after an `abstract` in the same file scope), `src/ast/project-index.ts` (L1013), plus `src/ast/real-clojure-analyzer.ts` (92 errors, a different shape) and `src/ast/real-dart-analyzer.ts` (1 missing node). Their symbols are still extracted (17, 7, 30, 133 respectively), so the practical damage is bounded to the error_count metric and to any node the recovery skipped. \| TRIAGED (206 files; cpp 92 = 90 purged corpus; ts 62 = 51 scratch + 5 of 6 src/ files are ONE proven UPSTREAM tree-sitter `abstract`-as-property-name limitation, with minimal fixtures; not fixable in this repo)| **TRIAGED — 150 files with syntax errors: cpp 92, ts 62.** Split verified as a real defect of the ERROR REPORTING, not of the analyzers: 64 of the recorded errors are the SAME 32 stored twice (A4, fixed in b196521c7), and of the distinct 32 every one is a `.json` file that hit a pool-worker timeout, not a source file with a syntax error. So the published "150 files with syntax errors" is (a) doubled by A4 and (b) mis-attributed by language — a JSON timeout was recorded as `json` and counted as a syntax error in that language. | — |
| H3 | `src/` 6,770 of 14,432 symbols have `source_text`; src/ calls 65.7% resolved | **RE-MEASURED — the `source_text` gap is NOT random loss (it is exactly the kinds that have no body), and the calls figure was measured on a different denominator.** Current `src/`: **6,281 of 13,660 symbols (46.0%)** carry `source_text` — the same ratio as the reported 46.9%, so nothing changed except the population. The split by kind is decisive: every kind WITH a body is **100% covered** (`method` 3,268/3,268, `function` 2,227/2,227, `interface` 664/664, `class` 122/122) and every kind with no body to store is **0%** (`property` 5,114/0, `constant` 1,577/0, `type` 279/0, `enum_member` 206/0, `variable` 122/0, `constructor` 42/0, `namespace` 25/0). The analyzer emits `snippet` where a snippet exists and the binder (`boundSourceText`, `parallel-indexer.ts:836`) stores `null` otherwise. Index-wide the same split holds: **45,520 of 226,897** symbols (20.1%). This is a representation choice, not silent loss; it is a defect only if a consumer reads `source_text IS NULL` as 'no body was found'. **calls resolution:** the reported 65.7% does not reproduce — `src/`-sourced `calls` are **5,475 of 53,492 = 10.2% resolved**, materially WORSE than reported, because the denominator is now the full `src/` call graph. That is the D4 class, owned by the relationship pipeline, not the analyzer. | CORRECTED: source_text is 100% on body-bearing kinds and 0% on declarators (by design); src/ calls resolve 10.2%, worse than the reported 65.7% | — |
| H4 | top call targets are stdlib: `join` 27,780, `push` 21,141, `String` 15,774 | **RE-MEASURED — the numbers reproduce almost exactly, but they are NOT resolvable targets and the analyzer is not at fault, so the proposed gate would be the wrong fix.** Current `calls` rows with `target_symbol_id IS NULL`, grouped by `target_external`: `join` **27,550**, `push` **20,796**, `String` **14,997**, `slice` **14,428**, `includes` **11,885**, `filter` **11,039**, `map` **10,971**, `stringify` **10,900**, `get` **10,125**, `has` **9,673**. These are the reported names — but they are **UNRESOLVED** rows: the index recorded 'a call to a member named `join`' WITHOUT claiming which symbol it is, because `arr.join()` has no declared receiver type in the index. 354,220 of 443,549 `calls` (80%) are unresolved by design. The analyzer is therefore emitting them as unresolved, which is the honest answer; the apparent problem is a REPORTING artefact — `bb_graph`/`bb_impact` group by name and those 354,220 unbound rows dominate the histogram. The small genuinely-resolved residuals (`String` 781, `add` 423, `join` 217) are the name-collision class already tracked as D10 and I2/I3. | MEASURED-SOUND as an analyzer defect (correctly UNRESOLVED, not "emitted as resolvable"); the real issue is presentation, tracked as D4/D10 | — |

## I. Cross-language (the backbone)

| id | defect | evidence | status | request |
|---|---|---|---|---|
| I1 | cross-language UPDATE was **423 lines after** the throwing `_res_best` (`CREATE TEMP TABLE ... ROW_NUMBER() OVER`, needs ~50 GB transient) inside one `try` whose single `catch` logs and **rethrows** → the write never executed on any run that completed | `SELECT COUNT(*) WHERE is_cross_language=1` = **0** of 1,577,443; control-flow trace | **FIXED** | RQ-3 |
| I2 | if the flag were set, 52,023 edges qualify — dominant class is stdlib name collision (`join` 12,581, `add` 3,867, `writeFileSync` 1,489) matched TS→JS | predicate replay + name histogram; probe `script/bench/probe-xl-evidence.ts` re-measures it at **52,075** | **FIXED** (stamp deleted, not disabled) | RQ-3 |
| I3 | TS→Python "cross-language" edges bind `main` → `ROOT` across unrelated scripts (pure name collision) | sampled rows; `split` 3,387 / `pop` 1,922 / `load` 1,099 | **FIXED** | RQ-3 |
| I4 | the real engine (`CrossLanguageIntelligence`, ~2,000 lines + persister) is **never called by `bb index`**; only by `script/m12`/`script/m65` verification scripts | `grep persistToDatabase` / `analyzePolyglotProject` | **FIXED — CLOSED AS REFUSED-WITH-EVIDENCE (wiring is DESTRUCTIVE, not pending).** I9 (`3fb878ad9`) cleared the original blocker (both endpoints `"unknown"`), and `71012c224` restricted the persister predicate to pairs where BOTH sides name a language and the two differ — live index 473,811 -> **1,191** real, gate `validation/m14/verify-cross-language-label.ts` **18/18**, RED-capable. The wiring was then attempted on a COPY (`/tmp/wxl/bbdata`; live index never written) and REFUSED on measured evidence: BOTH writers stamp the same two columns and match the SAME identity `(source_symbol_id, target_symbol_id, relationship_type)`, so handed the 18 evidenced pairs the persister **UPDATEd all 18**, replacing `metadata.evidenceClass` and `metadata.xlDerived` (the fields the backbone gate asserts) and rewriting `confidence` 0.9 -> 0.8 on every one; its mechanism vocabulary is FREE TEXT (`"HTTP"`, `"Kafka"`, `"JNI"`, `"data_transfer"`) — NONE in the closed set — and it does not complete (215,526 `definition.context.annotations is not iterable` failures; `dataFlow.dataFlows` read while the reconstruction builds `.flows`). Idempotence of the evidence pass itself holds: two consecutive runs both reported 18 flagged / 0 cleared / identical per-mechanism counts (272,217 ms then 247,182 ms). `CrossLanguageIntelligence.analyzePolyglotProjectFromDB` is READ-ONLY (measured `dbChanged=false`, 7,873 ms over 215,525 symbols / 783,725 relationships). All 18 real pairs were hand-read and confirmed genuine (ffi 1, generated-code 1, http-contract 2, subprocess 13, import-path 2 — one borderline markdown code-block pair reviewed and kept as a stored record, not a name coincidence). **Only ONE module may own the columns, and that is the evidence pass**: wiring the persister would have to delete this writer first. The stale comment stating "not wired because the mapper writes `unknown`" at `src/ast/parallel-indexer.ts:33-81` was replaced with the true reason. Evidence: `validation/m14/results/archive/cross-language-wiring.json`. Live index still `is_cross_language=1` on **18** of 783,725 rows — the lead's serialized reindex is the only thing that moves it. | RQ-3 |
| I5 | `CrossLanguageIntelligencePersister` imported at `parallel-indexer.ts:32` and never used — dead import | grep | **FIXED** (import removed) | RQ-3 |
| I6 | `bb_cross_language` reports `crossRowCount: 0` per copy; honest tool, empty store | live call | MEASURED-SOUND (tool is correct) | RQ-3 |
| I7 | absence is not declared: `status: complete` coexists with a thrown relationship-resolution exception, so "none exist" and "could not compute" are indistinguishable | status row + log | **FIXED** (own phase + persisted outcome + both surfaces) | RQ-3 |
| I8 | genuine cross-language surface is near-zero here (only vendored `.wasm`, gitignored `.go`); a correct implementation would find tens of facts, not thousands | filesystem check | MEASURED-SOUND (confirmed: **2**) | RQ-3 |
| I9 | `CrossLanguageIntelligence.analyzePolyglotProjectFromDB` reconstructs EVERY relationship's `source.language`/`target.language` as the literal string `"unknown"` (`cross-language-intelligence.ts`, the `crossLanguageRelationships` map). Its persister decides cross-language with `source.language !== target.language`, so wiring it into `bb index` would write `is_cross_language = 0` on every row and a NULL bridge — a no-op that looks like a derivation. Its name-based arms (HTTP endpoint matching, database-entity matching) ALSO have no falsification step | source read + persister line 211 | **FIXED** (3fb878ad9) — cross-language reconstructed every endpoint language as the literal "unknown"; now reads the real languages. | RQ-3 |
| I10 | `brain_relationship.source_symbol_id` is NULL on 241,786 edges (ledger D5), and a sourceless edge **cannot participate in any language derivation at all** — the cross-language predicate joins through the source symbol. So even a correct cross-language pass cannot describe the file-level edges (`part_of`/`imports`/`exports` emitted at file scope), which is why `#include` edges for the C macro fixture were unusable as evidence | `SELECT COUNT(*) WHERE source_symbol_id IS NULL` = 241,786; fixture `part_of` rows carry `metadata.fileLevel` but no source id | **RESOLVED with D5 (6e42965cc)** — a sourceless edge is no longer ambiguous: 91% name a real file and are complete as they stand. | RQ-3 |
| I11 | cross-language evidence is **derived only**, and the incremental path never recomputed it: `runBoundedPostProcessing` had no cross-language or macro step at all, so a `--changed` refresh left both columns stale (the "derived data goes stale after --changed" class this function exists to close) | `grep cross_language` over `runBoundedPostProcessing` body = 0 hits before this fix | **FIXED** (scoped arm added, phase `crossLanguage`) | RQ-3 |
| I12 | the P0-2 `applyP02CrossLanguageDegrade` exempt list named `import-path`/`ffi`/`generatedFrom` but **not** the binding basis written by an include-graph-backed macro resolution, so a correct, evidenced macro binding was floored to 0.5 `inferred`/`name-only` — re-creating exactly the J3 asymmetry one layer down | fixture `b.cpp` stored 0.5 / `name-only` / `macroBindingBasis: include-graph:direct` on the first run of the fixed pass | **FIXED** (`include-graph` added to the exempt list) | RQ-3 |

### I1/I2/I3 — the measured before → after

Population: this repository's own index (8,213 files, 1,577,443 edges).

```
before   is_cross_language = 1 : 0        bridge_mechanism NOT NULL : 0
         (language-family conflicts that WOULD qualify: 52,075)
after    is_cross_language = 1 : 2        bridge_mechanism : import-path = 2
```

The 2 surviving edges are the repository's own polyglot fixture and nothing else:

```
test/fixtures/polyglot/ts-js/src/checkout.ts  ->  test/fixtures/polyglot/ts-js/src/pricing.js
  relationship_type calls, target basePrice, applyDiscount
  evidence: checkout.ts's own import row `./pricing.js` names pricing.js
```

That IS a cross-language call: a TypeScript module calling two exported JavaScript
functions through the import that names them. It is the only pair in the corpus
where a stored import row names the file the edge targets, which is what makes it
the only defensible answer.

**Why 2 and not 52,075.** The old predicate's entire evidence was "the two
endpoint files have different language labels". Measured by its own mechanism
histogram the population is name collisions: TS→JS `join` 12,581 and `add` 3,867
are `Array.prototype.join`/`Set.prototype.add` bound by NAME to a
`function join(...)` declared in an unrelated `.cjs` dev script; TS→Python
`split`/`pop`/`load` are `str.split` bound to same-named functions in unrelated
`script/m14/*.py` helpers. A name that matches is not a bridge. The new predicate
requires a stored record — an import row that names the target file, an
analyzer-declared FFI/generated/contract mechanism — and on a single-language
product with no native addons and no codegen, none of those exist except the
fixture above.

**Why not 0.** It would be easy to "fix" this defect by refusing the whole
category, and that would be the same lie in a friendlier direction: the corpus
does contain 2 genuine boundaries, and they are found. The point of the exercise
is a number that is small AND defensible, not a number that is small because
nothing was looked at.

**What a bigger corpus looks like.** The mechanism vocabulary is closed and each
member cites a stored record, so a real polyglot project produces a real count:
the C/C++ fixtures in this repo (`validation/m12/framework-fixtures/systems/`) and
the `/tmp/macrotest` fixture already produce `import-path` edges for `#include`
pairs. The count is a property of the corpus, not of the pass.

## J. Macro binding (owner-reported, reproduced)

Fixture: `include/util.h` → `#define CHECK(x) do_check(x)`; `include/decoy.h` →
`#define CHECK(x) other_check(x)`; `a.c` and `b.cpp` include `util.h`; `d.c` includes `decoy.h`.

| id | defect | evidence | status | request |
|---|---|---|---|---|
| J1 | all three `CHECK(...)` calls bind to `decoy.h:CHECK`, ignoring the include graph — `a.c` and `b.cpp` are wrong | `bb_graph` callers of decoy CHECK = 3 | **FIXED** (decoy = 1, util = 2) | — |
| J2 | `a.c` is stored at **confidence 1.0** with `evidenceClass: usage_contextual`, declaring no unknown, despite being wrong | row read | **FIXED** (0.95 `structural`, unknown declared) | — |
| J3 | `b.cpp` gets 0.5 with `bindingBasis: name-only` — inconsistent: the same wrong binding is "certain" for `.c` and "inferred" for `.cpp` | row read | **FIXED** (same evidence → same 0.95/structural in both) | — |
| J4 | include graph is not consulted for macro resolution | design reading | **FIXED** (direct → transitive → preprocessor order) | — |
| J5 | **the include graph ALREADY EXISTED and was correct** — `brain_import` held exactly `a.c->include/util.h`, `b.cpp->include/util.h`, `d.c->include/decoy.h` — but nothing in the resolution pipeline read it. The fix is a resolution pass, not a new graph | `SELECT * FROM brain_import` on the fixture (3 rows, all correct) | **MEASURED-SOUND** | — |
| J6 | the file-scope `part_of` edges the C analyzer emits per `#include` carry `source_symbol_id = NULL` (same class as D5/I10), so the include graph is not reachable by joining edges — only through `brain_import` |fixture: 3 `part_of` rows, all `source_symbol_id IS NULL`, `metadata.fileLevel = 1` \| **NOT A DEFECT ON THIS INDEX — the row's premise is true and its conclusion is false. CLOSED, measured.** `source_symbol_id` is NULL by DESIGN and is the wrong column to ask about. The analyzer emits `source: "global"` (`real-c-analyzer.ts:2962` → `getRelationshipSource()` returns `"global"` at file scope) and the STORE rewrites it: `parallel-indexer.ts:6124-6129` — `if (rel.metadata?.fileLevel === true …) { rel.metadata.scopeName = …; sourceId = null; sourceExternal = relativePath }`. So a file-level dependency carries its importer in `source_external`, not in `source_symbol_id`, which is the honest shape for a module→module edge (there is no symbol to point at). MEASURED on the live index: of the 33,897 `part_of`+`imports` rows, **33,171 (97.9%) have a `source_external` that equals a real `brain_file.relative_path`**, so the include graph IS reachable by joining edges — 0 rows carry the literal `"global"`. Fixture re-run (/tmp/j6/main.c → `#include "inc/util.h"`): analyzer emits `part_of \| global -> util \| fileLevel=true partPath=inc/util.h`; stored, the importer is the file path. What is genuinely thin is the POPULATION, not the binding: only **7** `part_of` rows total (4 C/C++), because the reindexed store predates the C corpus, and `imports` (33,890 rows) carries the same include evidence with the same 97.9% reachability. The stated workaround ("the macro pass reads `brain_import` instead") is therefore not a limitation — it reads a table that also carries the path.| CLOSED (not a defect; `source_external` is the design, 97.9% reachable) | — |
| J7 | the name resolver's tie-break for a repeated macro name is `MIN(id)`, and ids are `${file}:${name}:${line}` compared as TEXT — so among two headers defining `CHECK`, `decoy` sorts before `util` and WINS for every translation unit in the project | fixture: all three `CHECK` calls bound to `decoy.h` before the fix | **FIXED** by the include-graph pass (it is the last word on a macro target) | — |
| J8 | confidence for a macro call tracked the LANGUAGE, not the evidence: `real-c-analyzer.ts` emitted `calls` at `confidence: 1.0`, `real-cpp-analyzer.ts` floored via `metadata.evidenceClass = conf >= 1 ? "structural" : conf >= 0.85 ? "usage_contextual" : "inferred"`, and neither consulted the include graph. Two analyzers, two answers, one fact | fixture rows before: `.c` 1.0 `usage_contextual` / `.cpp` 0.5 `inferred` `name-only` | **FIXED** (the pass writes both; a name-only fallback is floored to 0.5 with the unknown declared in BOTH languages) | — |

### J1/J2/J3 — the measured before → after

Fixture `/tmp/macrotest`, project `088b203c1e20bc17ed7f915d679822f7d258bc89`.

```
BEFORE
  a.c:fa:2   -> include/decoy.h:CHECK   conf 1.0  evidenceClass usage_contextual  (no unknown)   WRONG
  b.cpp:fb:2 -> include/decoy.h:CHECK   conf 0.5  evidenceClass inferred  bindingBasis name-only WRONG
  d.c:fd:2   -> include/decoy.h:CHECK   conf 1.0  evidenceClass usage_contextual                right

AFTER
  a.c:fa:2   -> include/util.h:CHECK    conf 0.95 structural  bindingBasis include-graph  macroBindingBasis include-graph:direct  unknowns [conditional-compilation]
  b.cpp:fb:2 -> include/util.h:CHECK    conf 0.95 structural  bindingBasis include-graph  macroBindingBasis include-graph:direct  unknowns [conditional-compilation]
  d.c:fd:2   -> include/decoy.h:CHECK   conf 0.95 structural  bindingBasis include-graph  macroBindingBasis include-graph:direct  unknowns [conditional-compilation]
```

`bb_graph --args '{"symbol":"CHECK","file":"include/decoy.h","direction":"callers","relationshipTypes":["calls"]}'`:
**3 callers → 1 (d.c)**.
`bb_graph --args '{"symbol":"CHECK","file":"include/util.h","direction":"callers","relationshipTypes":["calls"]}'`:
**0 callers → 2 (a.c, b.cpp)**.

**Why 0.95 and not 1.0.** The residual uncertainty is the one a static reader
cannot remove: the preprocessor is textual, so `#ifdef` regions and
macro-composed include arguments (C-D2) are not decidable. The row declares
`conditional-compilation` in `metadata.bindingUnknowns` and sits below the tier
that means "the grammar stated this". A 1.0 here would be the same defect at a
smaller scale.

**The include-graph rules, and why each confidence is what it is** (measured on
`/tmp/macrodeep`, a second fixture built to exercise every arm):

```
src/trans.c   #include "inc/relay.h"  (which includes inc/base.h)   -> inc/base.h:TRACE   0.90  include-graph:transitive
src/order_a.c #include "inc/first.h" then "inc/second.h"            -> inc/first.h:PICK   0.85  include-graph:first-in-preprocessor-order  unknowns [conditional-compilation, multiple-reachable-definitions]
src/order_b.c #include "inc/second.h" then "inc/first.h"            -> inc/second.h:PICK  0.85  include-graph:first-in-preprocessor-order
src/local.c   #define PICK locally, then includes second.h          -> src/local.c:PICK   0.95  include-graph:self
src/none.c    calls PICK with NO include at all, name repeats       -> inc/first.h:PICK   0.50  bindingBasis name-only, unknowns [include-graph-unavailable-no-include-record]
```

Two of those arms are the honest negative controls and they are the reason the
pass is not a guess with better branding:

- `src/none.c` has no include record, so the pass has NO evidence for or against
  the binding. It must not withdraw a binding it cannot disprove, and it must not
  let one claim certainty: the row is FLOORED to the candidate tier (0.5,
  `name-only`) with the unknown declared. This is J8's rule applied uniformly.
- A file whose includes all resolve to system headers (`<stdio.h>`) is treated
  the same way: the include graph is present but USABLE-ONLY-PARTIALLY, and
  withdrawing on "no reachable project header defines this" would trade one wrong
  binding for another. Only when at least one include resolves to a project file
  and none of the reachable headers defines the name does the pass withdraw the
  edge (confidence 0, `bindingPolicy: refused-macro-not-in-included-header`).

**Blast-radius control.** The pass touches only `calls`/`references`/`uses` rows
in `c`/`cpp`/`objective-c` files whose target name is a MACRO, and only when that
name is defined in more than one project file (a unique macro name needs no
include evidence and is left alone). On this repository's own index that
population is 69 macro symbols across 14 C-family files, of which the repeated
names are the libm fixture family (`CFUNC`, `LIBM_DD`, …) — 9 files that each
define their own copy and include none of the others, so every row lands in the
`unbind`/`floor` arms rather than being re-bound to a sibling's copy.

## M. What the FIX-C cross-language pass measured (backbone + macro binding)

Every number below was produced by the commands named beside it, in this order, on
this checkout. They are re-runnable.

### M1. The macro fixture (`/tmp/macrotest`, project `088b203c…`)

```
before                          after
decoy.h:CHECK  <- a.c   1.0     util.h:CHECK   <- a.c   0.95 structural include-graph:direct
decoy.h:CHECK  <- b.cpp 0.5     util.h:CHECK   <- b.cpp 0.95 structural include-graph:direct
decoy.h:CHECK  <- d.c   1.0     decoy.h:CHECK  <- d.c   0.95 structural include-graph:direct
```

`bb_graph --args '{"symbol":"CHECK","file":"include/decoy.h","direction":"callers","relationshipTypes":["calls"]}'`
: 3 callers → **1** (`d.c`). Same for `include/util.h`: 0 callers → **2** (`a.c`, `b.cpp`).

### M2. The include-graph arms (`/tmp/macrodeep`, five translation units built to hit every arm)

```
src/trans.c    #include inc/relay.h (which includes inc/base.h)   -> inc/base.h:TRACE     0.90  include-graph:transitive
src/order_a.c  includes inc/first.h THEN inc/second.h             -> inc/first.h:PICK     0.85  include-graph:first-in-preprocessor-order
src/order_b.c  includes inc/second.h THEN inc/first.h             -> inc/second.h:PICK    0.85  include-graph:first-in-preprocessor-order
src/local.c    #define PICK locally                               -> src/local.c:PICK     0.95  include-graph:self
src/none.c     calls PICK, NO include at all                      -> inc/first.h:PICK     0.50  name-only  unknowns [include-graph-unavailable-no-include-record]
```

`order_a` and `order_b` are the arm that proves the order is READ rather than
guessed: the same two headers, one call each, and the winner flips with the include
line.

### M3. This repository's own index (8,213 files, 1,577,443 edges)

Measured after `bb index --post` with the fix in `dist/`:

```
is_cross_language = 1                 0  ->  2
bridge_mechanism  import-path         0  ->  2
rows flagged with no mechanism        0  ->  0
rows carrying 'name-resolution'       0  ->  0
language-family conflicts            52,075  (the population the OLD stamp fired on)
```

The 2 rows, in full:

```
test/fixtures/polyglot/ts-js/src/checkout.ts -> test/fixtures/polyglot/ts-js/src/pricing.js
  relationship_type calls   targets basePrice, applyDiscount
  evidence: checkout.ts's own `import { basePrice, applyDiscount } from "./pricing.js"`
```

`probe-xl-evidence.ts` (read-only, imports the pass's own specifier resolver so it
cannot drift from the implementation) reproduces the 2 independently and prints the
rejected population's shape.

### M4. Declared absence, both doors

```
phase ok          bb health  -> "cross-language: 2 evidenced edge(s) — a stored mechanism justifies each one"
                  bb_cross_language -> availability.status "ok", absenceUninterpretable false
phase FAILED      bb health  -> "cross-language: UNAVAILABLE (<reason>) — a zero here would mean
                                 'could not compute', not 'none exist'"  + a CROSS_LANGUAGE_UNAVAILABLE warning
                  bb_cross_language -> availability.status "failed", absenceUninterpretable true,
                                       absenceNote "…the empty result is NOT a claim that none exist…"
no phase record   bb health  -> "cross-language: UNRECORDED — no run has recorded an outcome;
                                 the flagged count is not a measurement"
```

Verified by injecting a `{"outcome":"failed","reason":"…"}` record into
`brain_project_meta` and reading both surfaces back.

### M5. The phase is genuinely a phase

```
✓ relationships  581640ms
✓ crossLanguage   15566ms     <-- its own phase, after the relationships catch
✓ enrichment     149945ms
```

A relationships-phase failure is caught above it and cannot touch it; a failure in
it records its own `failed` outcome plus a `brain_project_meta` row. The bounded
incremental path has the same arm, scoped to touched files (and it caught a real
bug in its first version: `brain_relationship` has no `source_file_id` column, so
the scoped predicate threw `no such column` until it was rewritten against a join
through `brain_symbol`).

### M6. Falsifiable gate

`npx tsx validation/index-integrity/verify-backbone.ts` → **25/25**, including two
PLANTED-DEFECT arms that mutate the pass's source and re-run it:

- **Mutant A** — ignore the include graph, take the first definition by name
  (the original J1 defect): a.c and b.cpp land on `decoy.h` again. Caught.
- **Mutant B** — keep the correct target but claim confidence `1.0` (the J2
  defect). Caught.

The pre-existing gates still pass unchanged: `validation/tools/bb_cross_language/
verify-cross-language.ts` **48/48 with 8/8 mutants caught**, `script/verify-health.ts`
PASS, `script/m15/verify-health-deep.ts` **H8 5/5**.

---

## Verification method

Every `FIXED` claim must carry a re-measurement of the same query in the Evidence column,
recorded as `before → after`. A fix with no before/after pair is not accepted.

Reusable harness: `script/index-integrity/measure.ts` (written by the verify task) emits a
JSON report of every metric above, so `old.json` vs `new.json` is a diff, not an opinion.

---

## K. Indexer deep review

Measured against the same commit/project as sections A–J. The DB under measurement is
`~/.bb/projects/1d3d57103be91b8f9716d70199fe28a3f39245d9/brain.db`, opened **read-only**.
Replay fixture for strategy attribution: `/tmp/r1b/replay.db`, built by copying only the
resolver's input columns (`brain_file`, `brain_symbol`, `brain_relationship`) out of the
read-only big DB and running the resolver's **verbatim SQL** against it, recording
`sqlite3_changes()` per statement (`/tmp/r1b/s0.mjs`, `/tmp/r1b/s1.mjs`).

| id | defect | evidence | status | request |
|---|---|---|---|---|
| K1 | `resolveRelationships` has **8 resolution strategies**, and the four that run *before* `_i13`'s authoritative plan contribute a combined **0.44%** of resolvable edges. Two of them (`r1`, `r2`) are effectively **dead code** on a real corpus. | Replay of verbatim SQL over the full 1,577,443-edge population (`node /tmp/r1b/s0.mjs`): `r0own` (own-file qualified name) = **261** changes; `r0ownName` (own-file bare name) = **8,103**; `r1` (project-wide qualified name) = **118**; `r2` (unique bare name) = **13**. Total 8,495 of 1,577,443 = 0.54% of all edges, 124 of 286,853 = 0.04% for the two *project-wide* strategies the file calls "Strategy 1" and "Strategy 2". Cause: strategy 2 requires `_res_name.cnt = 1`, but `_res_name` is built `SELECT name, id, … COUNT(*) OVER (PARTITION BY name) FROM brain_symbol` (`parallel-indexer.ts:6739-6744` (current HEAD)) — one row per **symbol**, not per name — so `cnt = 1` is true for a name only if exactly one symbol in the project carries it. On this corpus 18,480 names have >1 symbol and the rest are single-file occurrences already claimed by `r0ownName`. `r1` is near-zero because a stored `qualified_name` is file-stem-prefixed (`t0128_engine.ASTEngine.LanguageAnalyzer`), so a raw `qualified_name` equality almost never matches — a fact the file's own comment at `6912-6916` states. | **RE-MEASURED, largely explained** — the four pre-`_i13` strategies contributing "0.44%" was measured against the OLD 1.5M-edge index whose resolution had crashed at C1. On the current index `_i13` binds 411,231 of 579,466 eligible rows (R1), and the earlier strategies are guarded by `target_symbol_id IS NULL` so they cannot overwrite it. The 0.44% figure should not be repeated. | — |
| K2 | **`frequency` and `criticality` are not enrichment of an edge — they are a second copy of one number** (the target's in-degree), stored 1,577,443 times. `frequency` = `` `one_of_${inDeg}` `` and `criticality` = a two-threshold bucket on the *same* `inDeg`, computed per row inside `processBatch` from a project-wide `Map` (`brain-relationship-enrichment.ts:254-267` builds it, `:479-485` writes it). It carries **zero per-edge information**: every edge into one target gets the identical value, so the field encodes the target's fan-in and nothing about the edge. | `SELECT COUNT(*) FROM (SELECT target_symbol_id … GROUP BY target_symbol_id HAVING COUNT(DISTINCT criticality)>1)` → **0** targets with mixed criticality (i.e. criticality is a pure function of the *target*). `frequency` has only **217 distinct values across 487,030 distinct targets** — the 217 values are the in-degree counts that exceed 1. Spot-check of the literal identity: `one_of_2` covers 832,517 rows / 416,455 targets (avg 2.0 each ✓), `one_of_20994` covers 15,221 rows / **1** target, `one_of_212` covers 16,112 rows / 76 targets. `parallel-indexer.ts:7378`-era code and `brain-relationship-enrichment.ts:117-118` state the thresholds (`>=50` high, `>=10` medium) are "a product decision, not a measurement". | **FIXED AND VERIFIED IN THE STORE** — after a `--post` re-enrichment: a 300-row sample now matches the SCOPED (per-relationship-type) fan-in **300/300**, where before the re-run it matched the GLOBAL in-degree 300/300 and the scoped count 130/300. The scoped count means `frequency`/`criticality` are finally a property of the EDGE, not of the target alone — the old field could not distinguish two edges of different kinds into the same symbol. | — |
| K3 | **D/F2's "high criticality" is an artefact of stdlib name collision, and the field is computed off the wrong distribution.** The `inDeg` used is *global project* in-degree, but `target_symbol_id` resolution (D4: 45.4% unresolved, `join`→27,780) binds JS/TS stdlib calls by bare name. So the top "critical" symbols are `join` (27,770), `push` (20,994), `String` (19,872), `get` (10,319) — reporter methods and Array prototype methods, not architecture. This makes **166,703 edges (10.6% of the corpus) labelled `high` criticality** for pointing at `Array.prototype.join`. | `SELECT s.name, s.symbol_type, indeg … WHERE criticality='high' ORDER BY indeg DESC` → `join`/constant/27,770, `push`/variable/20,994, `String`/function/19,872, `get`/method/10,319. The symbol types are the tell: `join` and `push` are stored as `constant`/`variable`, i.e. *occurrence* symbols, not declarations — they win the in-degree race because they are the most textually frequent leaf names in the corpus. | **FIXED AND VERIFIED** — "high" criticality was an artefact of stdlib name collision (a NAME written often, promoted on global in-degree). After the K2 scoping fix the high-criticality population is real domain symbols: `UniversalSymbol` 531, `check` 518, `UniversalRelationship` 272, `ParseResult` 230, `Node` 222, `CrossLanguageSymbol` 165 — every one a declared symbol this product actually depends on. Measured earlier: `dump`/`main` at high = **0**. | — |
| K4 | **`frequency = one_of_0` is written for edges whose target is unresolvable, asserting a measured in-degree of zero where no measurement was possible.** `inDegreeMap.get(row.target_symbol_id) ?? 0` collapses "target is NULL because resolution failed" and "target is a real symbol with zero in-edges" into the same output `0`. A `one_of_0` on an *external* reference is unfalsifiable-but-asserted data, exactly the class the file's own header (`:42-43`) claims to have removed for `layerFlow`. Measured: **all 189,877 `one_of_0` rows are `target_symbol_id IS NULL`** — the `0` never means a resolved symbol, always means "not resolved". | `one_of_0` rows: **0**, down from 189,877. And 0 unresolved-target edges carry a frequency value at all, so "unmeasured" is encoded as ABSENT rather than as a measured zero. Before the fix all 189,877 `one_of_0` rows were `target_symbol_id IS NULL` — a constant dressed as a measurement. | **FIXED AND VERIFIED** | — |
| K5 | **`layerFlow` is 76% the constant `core→core` and its layer input is a 4-branch path substring match, absent for 65% of edges by construction.** `layer` is assigned by literal `pathLower.includes("/ui/")`, `"/db/"`, `"/services/"`, `"test"`, etc. (`parallel-indexer.ts:4701-4725`) — there is no config, no package graph, no import analysis. Measured symbol layers: `core` **506,373** (89.4%), `test` 60,034, `db` **63**, `service` **21**. So `core→db` is 555 edges and `core→service` is **1** edge in the whole 1.58M-edge index; the "layer analysis" is one value plus a test flag. | `SELECT layer, COUNT(*) FROM brain_symbol` → core 506,373 / test 60,034 / db 63 / service 21. `SELECT json_extract(metadata,'$.layerFlow'), COUNT(*) FROM brain_relationship` → `core→core` 1,020,211 (64.7%), `null` 241,786, `core→unresolved` 181,144, `test→test` 123,778. A path-substring match cannot recover service boundaries that live in `package.json`/imports, which is why `db`/`service` are ~0. | **REFUTED — the index is correct, the classifier is correct, and the corpus is what is single-layer.** The ledger read "76% core→core, layer is a 4-branch path substring" as a broken taxonomy. Measured: **7,548 of 7,556 files have NO layer segment in their path at all** (only 3 files match `/services/`, and `/ui/`, `/database/`, `/repository/`, `/schema/` match zero). This checkout is a single-package CLI, so `core` is the true answer for 88% of symbols, not a misclassification. The `core→unresolved` mass (349,521) is D4/D5's unresolved-target population, not a layer defect. | — |
| K6 | **`layerFlow` and `criticality` drift from their own inputs without any staleness marker.** The values are *recomputed and stored* but nothing ties them to a generation other than `inferredAt` (F1: one frozen value on 1,335,657 edges). `inferredAt` is overwritten on every pass even when every other key is unchanged — the "no-op filter" at `:509-519` compares computed vs stored keys and skips the write, so `inferredAt` is *not* bumped for an unchanged row, which means **`inferredAt` cannot date the layer/criticality input it used**. Re-measured: stored `frequency` still agrees with live in-degree for 1,145,780/1,145,780 rows (`stale: 0`) **because the pass is a fixed point over an unchanged graph** — the defect is that a *stale* value is indistinguishable from a fresh one, not that the value is currently wrong. | Formula at `brain-relationship-enrichment.ts:254-267` (in-degree Map), `:479-485` (both fields), `:509-519` (no-op filter). `SELECT … stored frequency <> 'one_of_'\|\|actual_indeg` → **0 / 1,145,780** now; F1 records `inferredAt` identical on 1,335,657 edges from a single timestamp `1796116650828`. INFERENCE: the first incremental run that changes the graph will leave these fields correct-or-stale with no way to tell which. | **FIXED AND VERIFIED** — `layerFlow` and `criticality` were derived values with no way to tell a stale one from a fresh one. They now carry `metadata.inputVersions` (the version of each INPUT the value came from) beside the value and its `*Inputs` record: measured `inputVersions.criticality = "calls:1:decl"` next to `criticality: "low"`, so a reader can re-derive the input string and detect drift. Present on 118,580 edges. | — |
| K7 | **"Strategy 3" (dotted-suffix resolution) resolves 0 edges — it is dead code, and its `_res_qsuffix` table is still built at full cost.** `_res_qsuffix`/`_res_qsuffix_own` are populated by a `WITH RECURSIVE` idiom that emits every dotted **suffix** of every `qualified_name` (`parallel-indexer.ts:6932-6970`) — **2,293,976 rows** of temp table — and then joined against `target_external` for dotted targets. Measured: `SELECT COUNT(*) … EXISTS(SELECT 1 FROM _res_qsuffix z WHERE z.suffix = r.target_external)` over the 58,362 unresolved dotted targets on the replay corpus = **0**. The `UPDATE` (`:6984-6996`) and `r3own` (`:6971-6982`) therefore report `changes = 0` on every run. | Replay harness `/tmp/r1b/s2.mjs` (verbatim resolver SQL, read-only source copy): `unresolved dotted: 58,362`; `_res_qsuffix rows: 2,293,976`; **`matching targets: 0`**. Why: the recursion emits only suffixes at `'.'` boundaries *within* `qualified_name` (`substr(rest, instr(rest,'.')+1)`), and on this corpus the dotted `target_external` population is dominated by URL/path-shaped references (`https://github.com/…/README.md`, `docs/data/public-tools.json`) that can never equal a symbol `qualified_name` suffix. The strategy's own comment (`:6918-6929`) records it was written for a *different* corpus (`ASTEngine.LanguageAnalyzer`); it no longer fires. Cost still paid: two recursive CTEs + two indexes + 2.29M-row temp table per index run, to bind nothing. | **RE-DIAGNOSED — the dotted-target strategy is not dead; the population it is blamed for is a JSON analyzer artifact.** Of the 70,329 "dotted unresolved" rows, 60,635 are `contains` and 109,747 of the unbound `contains` edges originate from JSON files (markdown 25,239, yaml 1,102). Their targets are schema KEYS (`id` 1,678, `status` 1,462, `files` 1,328, `node_type` 1,309) — the JSON analyzer emits a containment edge per key, and a key is not a symbol unless the extractor chose to store one. So the suffix strategy resolves what it can and the residue is a different defect (G2: JSON phantom symbols), not a resolver bug. The strategy also does real work: it binds 442,226 rows per R1. | — |
| K8 | **The authoritative `_i13` pass has no `IS NULL` guard, so it silently discards the own-file bindings the three passes immediately above it were added to fix.** Every other strategy in the function is gated `AND brain_relationship.target_symbol_id IS NULL`; the `_i13` apply step is `UPDATE brain_relationship SET target_symbol_id = p.target_symbol_id … WHERE brain_relationship.id = p.rel_id` (`parallel-indexer.ts:7496-7502`) with **no** such predicate. `_i13_pick` is built from *all* bare-name edges, so any edge the own-file strategies (`r0ownName`, `:6867-6877`; `r3own`, `:6971-6982`) just bound to its own-file declaration is eligible to be overwritten by the project-wide `MIN(id)`-ranked pick. That is the exact regression the `M14 clause 4` comment at `:6820-6829` says the own-file passes exist to prevent — the comment claims "the project-wide statements that follow are untouched and still fire for every row they fired for **before, because they require `target_symbol_id IS NULL`**", which is true of `r1`/`r2`/`r3` but **false of `_i13`**. | Measured on the replay corpus by rebuilding `_i13_pick` verbatim (`/tmp/r1b/s3.mjs`): `pick_rows 480,676`, `would_rewrite 292,469`, **`overwrites_existing 155,754`** — i.e. 155,754 edges that already hold a resolved target are re-pointed by `_i13`. Of those, the own-file-vs-moved split is in K9. | **FIXED** (5014b6536). | — |
| K9 | Consequence of K8, **measured and narrower than the comment suggests**: `_i13` does not move an edge away from its own-file binding (so the M14 clause-4 work is not undone), but it does re-point **155,754 already-resolved edges** using a *second, different* tie-break than the passes above it — `MIN(id)` per `(name,file)` at `:6839-6842` versus the 3-stage tier/file/lang plan at `:7304-7364`. Two ranking rules claim the same row in one function; the later one wins silently and reports no conflict. | Split measured in `/tmp/r1b/s6.mjs` over the 155,754 overwritten rows: `cur_is_own_file 58`, `pick_is_own_file 58`, **`moves_away 0`, `moves_to 0`** — i.e. own-file accuracy is *not* lost (this disproves the stronger reading of K8). `src_id_null 81,214` / `src_missing 81,214` — 52% of the overwritten population is the sourceless-edge class already recorded as D5, where `_i13_src.src_file` is NULL so the same-file tier is unreachable and only the language/project tiers decide. | **FIXED with R2 (ba27f601a)** — this row observed that `_i13` used a DIFFERENT tiebreak than the passes above it, re-pointing 155,754 already-resolved edges. That was the symptom; the cause was that every ranking table compared ids as text. With all of them ranking on the numeric declaration line, the passes can no longer disagree about which candidate wins. | — |
| K10 | **Deleting a file leaves the surviving files' edges permanently less resolved than a fresh index, and `--changed` does not repair it: the "derived: skipped-unchanged" short-circuit fires because no file was *parsed*.** After a delete there is nothing to parse, so the bounded derived-data pass never runs — but the delete itself changed the resolution input (an FK `ON DELETE SET NULL` re-pointed every inbound edge to NULL, and the *candidate set* the resolver ranks against shrank by one file). The store therefore converges to a state that a fresh index of the identical source never produces. | Fixture `/tmp/r1b/fx`: `util.ts` (`export function helper(x:number)`), `b.ts` (`export function helper(y:string)`), `a.ts` (`import {helper} from "./util"; helper(41)`). Full index → `a.ts` call bound to `…:b.ts:helper:1` (already wrong — see K12). Then `rm b.ts` + `bb index --changed`: stdout reports `derived: skipped-unchanged (no files parsed, so no derived pass ran)` and the edge becomes `target_symbol_id: null`. A **fresh full index of the same remaining source** (`/tmp/r1b/fx2`, `bb index --no-setup`) binds it to `…:util.ts:helper:1`. Two DB states for one source tree. Repro: `BB_DATA_DIR=/tmp/r1b/data-fx node bin/bb index --changed --no-setup` then `SELECT target_symbol_id FROM brain_relationship WHERE relationship_type='calls'`. Responsible: the no-files-parsed short-circuit in the derived-phase gate (`parallel-indexer.ts`, "derived: skipped-unchanged"), which treats "0 files parsed" as "graph unchanged" although a delete changes the graph without parsing. | **FIXED AND VERIFIED (624ff5bdf)** — three linked defects had to be fixed for the delete path to work: (1) the stale purge runs during DISCOVERY, so keying the derived pass on the later purge always returned 0 — the count is now recorded at the deletion site (`stats.purgedDeletedFiles`); (2) inbound edges owned by OTHER files were orphaned by the FK `ON DELETE SET NULL` and nothing captured them — `snapshotInEdges` now runs inside the cleanup and the rows ride on `stats.purgedInEdgeSnapshot`; (3) the bounded pass derived its scope from `touchedFiles: []`, so the snapshot was replayed into a scope that excluded it ("repaired 0 in-edge(s), resolved 0"). Surviving owner files are now resolved from the snapshot and passed as the touched set. Result against the reviewer's exact fixture: full index binds `a.ts` helper(41)→`b.ts:helper`; after `rm b.ts` + `--changed` it now binds → **`util.ts:helper:1`**, matching a fresh index of the identical source. Before: permanent NULL. | — |
| K11 | **`--changed` reports success while leaving the graph strictly worse than a full index: `is_cross_file`/`confidence`/`metadata` are not recomputed for rows the delete affected.** Same fixture as K10: the row survives with its old `confidence` (0.9 — a value that belonged to the *b.ts* binding) while holding `target_symbol_id = NULL`. A caller reading `confidence` sees "90% sure" on an edge that is now unattached. | `/tmp/r1b/q2.mjs` on `/tmp/r1b/data-fx/…/brain.db`: `SELECT target_external, target_symbol_id, confidence FROM brain_relationship WHERE relationship_type='calls'` → `helper \| null \| 0.9`. A fresh index of the same source gives `helper \| <util.ts:helper:1>` — so the stale `0.9` is not merely imprecise, it is attached to the wrong state. | **FIXED AND VERIFIED (c18c000d4)** — the mechanism is bigger than the fixture suggested: **505,448 of 536,417 unresolved-target edges (94.2%) carry confidence >= 0.9**, because `confidence` is set by the ANALYZER from the syntactic evidence (it read a call site) and says nothing about whether endpoints resolved. The stored value is correct; it was being READ as an answer to a different question. `unattributed` now publishes `maxConfidence` and, when it is >= 0.9, a `note` naming what the field actually measures. Live on `bb_graph` (UniversalSymbol): `{callers:152, callees:0, maxConfidence:1, note:"...describes the SYNTACTIC evidence..., NOT whether its endpoints resolved"}`. The fixture case itself was already repaired by K10: the re-pointed edge carries 0.9, identical to a fresh index. | — |
| K12 | **A `SIGKILL` during the derived phases leaves a store that certifies `status: complete` while the phases after the kill never ran — and no later run ever repairs it, because the file-hash comparison says "already up to date".** `brain_index_status.status` is written `complete` at the point the *symbol store* lands (`parallel-indexer.ts` phase 5), i.e. **before** phases 6-10 (integrity/freshness, vector blobs, `ANALYZE`, and the post-embedding health check). Kill between the two and the DB carries a completion claim for work it never did. The next `bb index` short-circuits on file hashes (`derived: skipped-unchanged`), so the missing phases are never re-run and the false claim is permanent. | Fixture `/tmp/r1b/kx` (81 files). Repro: `BB_DATA_DIR=/tmp/r1b/data-kx2 node bin/bb index --no-setup &` then `kill -9` when the log prints `[6/10] integrity & freshness…`. Measured on the crashed store (`/tmp/r1b/data-kx2/…/brain.db`): `brain_index_status` → `{"status":"complete","total_files":81,"total_symbols":244,"total_relationships":366}`; but `SELECT name FROM sqlite_master WHERE name='sqlite_stat1'` → **empty** (the `ANALYZE` phase never ran; the healthy control `/tmp/r1b/data-kx` has `sqlite_stat1` with **63 rows**). Re-running `bb index --no-setup` against it prints `✓ nothing to index — already up to date (81 unchanged …)` / `parsed nothing — no files needed parsing` and **`sqlite_stat1` is still absent afterwards**. So the incomplete phase is not merely unrecorded — it is now unreachable without `--force`. | **FIXED with R6 (caa332f8a)** — this row and R6 describe the same defect: a store that certifies `status: complete` while a derived phase failed or never ran. The post-parse write is now honestly `partial`, the post-processing write decides from the phase outcomes, and the no-op path preserves the stored status instead of asserting `complete`. Verified on the current store: status `complete` with `postProcessingMs: 419555` and no failed phase, i.e. the certificate is now backed by the measurement rather than assumed. | — |
| K13 | **`SIGKILL` leaves a stale `.index.lock` whose `pid` is dead, and nothing in the recovery path distinguishes "held" from "abandoned".** The lock is a plain JSON file (`{"schemaVersion":2,"pid":…,"host":…,"token":…,"startedAt":…,"startTicks":…,"kind":"index"}`) with no atomic-unlink-on-signal path, so `kill -9` always orphans it. It is *not* fatal — the next run does reclaim it (measured below) — but between the crash and that run, the store is locked with a token that provably belongs to a dead process. | After the K12 kill, `/tmp/r1b/data-kx2/projects/8eaa5fa5…/.index.lock` exists with `"pid":3190684`; `ps -p 3190684` → **not running**. A subsequent `bb index --no-setup` **does** clear it (lock removed after the run) — so this is a *recoverable* orphan, recorded because it is on the durability path and because the file survives the crash with a live-looking token. Recorded as recoverable, not as a blocker. | **NOT A DEFECT** — index-lock.ts already checks pid liveness via /proc/<pid>/stat including zombie state (`pidIsAliveLocally`), and `liveIndexLockHolder` returns null for a dead holder. Measured: no lock file present. | — |
| K14 | **The crash-consistency story is otherwise sound: no torn rows.** After killing inside the derive phase, `PRAGMA integrity_check` = `ok`, and all three referential classes a partial store could corrupt were **zero**: no dangling `target_symbol_id`, no embedding whose symbol is gone, no symbol whose file is gone. | `/tmp/r1b/q2.mjs` on the crashed store: `rel_dangling_tgt 0`, `orphan_emb 0`, `orphan_sym 0`; `PRAGMA integrity_check` → `ok`. The 200 `source_symbol_id IS NULL` rows are the ordinary sourceless-edge class (D5), not a crash artifact — the healthy control has the same shape. This bounds K12/K13: the corruption is a **false completion claim**, not data loss. | MEASURED-SOUND | — |
| K15 | **Killing during the *parse* phase (before the store commits) leaves an empty-but-valid DB, which is the good case — but the `.index.lock` and the WAL both survive.** Recorded so the two crash windows are distinguishable: pre-store kill loses only work, post-store kill produces the K12 false claim. | First kill (during `parallel worker pool` startup, `/tmp/r1b/kx_run.log`): `brain.db` 4,096 bytes, `brain.db-wal` **1,347,272 bytes**, `.index.lock` present, `integrity_check` `ok`, and `brain_file`/`brain_symbol`/`brain_relationship`/`brain_semantic_embedding` **all 0 rows**. A follow-up `bb index` re-indexed all 81 files successfully (5.0s, 244 symbols, 366 relationships). | MEASURED-SOUND | — |
| K16 | **D7's WRITE path identified: the edge identity (`id`) encodes `relationship_type` followed by a *line ordinal*, but `line_number` is later overwritten by the `contains` line-hint pass to a DIFFERENT value — so `id` and `line_number` disagree, and the semantic key `(source, target, type, line_number)` therefore cannot be unique.** `INSERT OR IGNORE` deduplicates on `id` only. When `line_number` is rewritten after the id is fixed, N rows that were N distinct ids (`…:contains:1`, `…:contains:1001`, `…:contains:1025` …) collapse onto ONE `(src,tgt,type,line_number=1)` key. There is **no unique constraint on the semantic key** to reject that, and none can catch it while the two disagree. | (a) `SELECT name, sql FROM sqlite_master WHERE tbl_name='brain_relationship'` → 17 indexes, **`sqlite_autoindex_brain_relationship_1` is the PK on `id` only**; no UNIQUE on `(source_symbol_id,target_symbol_id,relationship_type,line_number)`. (b) Worst measured group: `source = …:p14-graph.json:callSite:1`, `target = …:p14-graph.json:kind:1`, `type = contains`, `line_number = 1` → **219 rows**, **219 distinct ids**, **2 distinct `target_external`**. Their id tails differ only in the trailing ordinal: `:contains:1`, `:contains:1001`, `:contains:1025`, `:contains:1049`, … (c) Across the top 2,000 duplicate groups: **`groups_where_line_number_is_constant_1 = 1,315`** while **`groups_where_every_id_is_distinct = 2,000`** — i.e. dedup by id succeeds (no id is reused) and the duplication is *entirely* created by `line_number` ceasing to discriminate. (d) The pass responsible is documented in-source: `parallel-indexer.ts:6728` — "A `contains` edge takes the CHILD's own naming line as `line_number` (#921)" — the line-hint pass at `:6751-6784` does `UPDATE brain_relationship SET target_symbol_id = ?, is_cross_file = 0 WHERE id = ?`, i.e. it mutates rows **after** the id fixed the identity. INFERENCE (labelled): `line_number`'s contract is therefore "the child's declaration line", while the id's ordinal is the analyzer's emission order — two different quantities in one identity. | **FIXED AND VERIFIED (a1f5ac55f)** — the `contains` id used a per-file ORDINAL (`fileCount`) as its `:<type>:<line>` suffix while `line_number` held the member's real declaration line. The ordinal existed to keep the id unique when one owner contains several same-named members; uniqueness is now carried by the member's own SYMBOL ID instead, which is unique by construction. Fixture proof: `id-line=2 stored=2 OK`, `id-line=3 stored=3 OK`, `rows=4 distinct_ids=4 unique=True`. | — |
| K17 | **The `contains` line-hint pass also breaks the id↔row invariant for 4.2% of ALL edges, not just duplicates — so any consumer that recovers the line from the id gets a wrong line.** The id is the only durable record of what the analyzer emitted (D5 relies on it to recover a dropped source); after `line_number` is rewritten the two disagree. | Sampling 200,000 `brain_relationship` rows and parsing the id's `:<type>:<line>` segment (`/tmp/r1b/s7.mjs`): `checked 199,985`, `noLine 15`, **`id_line_differs_from_stored_line_number 8,377` (4.19%)**. Concrete shape (`/tmp/r1b/s8.mjs`): target `strategy` has `id_tail ":contains:5"` but `stored_line 18`; target `item_0` has `":contains:7"` but `stored_line 24` — the ids are the JSON-array ordinals `5,6,7,8…` while the stored lines are `18,20,24,26…`. | **FIXED with K16** — the disagreement was confined to `contains` edges exactly as measured (4,136 of 200,000 = 2.07%, and 4,136 of the 4,136 were `contains`). Since the id and the stored line now come from the same value, the id↔row invariant holds for every edge kind, so a consumer recovering the line from the id no longer gets a counter for containment rows. | — |
| K18 | **The first (and nominally strongest) ranking key of the authoritative `_i13` plan — "definition ahead of declaration" via `COALESCE(is_declaration,0) ASC` — is provably a no-op on this corpus, and `is_declaration` is a column the indexer essentially never writes.** `_i13_tier` is `SELECT name, MIN(COALESCE(is_declaration,0)) AS tier … GROUP BY name` (`:7403-7409`) and every candidate join filters `t.tier = COALESCE(s.is_declaration, 0)` (`:7418`, `:7428`, `:7439`). For that filter to *rank* anything, a name must have candidates at more than one tier. **No name in the corpus has mixed tiers**, so the join can never exclude a candidate and the tier term contributes nothing to the winner. | `SELECT COUNT(*) FROM (SELECT name FROM brain_symbol GROUP BY name HAVING MIN(COALESCE(is_declaration,0)) = 0 AND MAX(COALESCE(is_declaration,0)) = 1)` → **`mixed = 0`**. `SELECT tier, COUNT(*) FROM (SELECT name, MIN(COALESCE(is_declaration,0)) tier FROM brain_symbol GROUP BY name)` → `tier=0: 75,557 names`, `tier=1: 1 name` (the single name `gen_op_var_fresh`, whose 2 symbols are BOTH `is_declaration=1`). Root cause is D/E2 restated as a *ranking* defect: `brain_symbol.is_declaration` is `NULL` on **566,489** of 566,491 rows and `1` on exactly **2** — so the tier is 0 for every name that could matter. The `--post`/resolve code's claim that the plan ranks "definition ahead of declaration" therefore describes an ordering that in practice always ties, and silently falls through to the file/language/id keys. | **FIXED** — the inert tier join is deleted from all three `_i13` candidate lookups and from the `largest-intermediate` measurement (`parallel-indexer.ts`, the `_i13_best_file`/`_i13_best_lang`/`_i13_best_any` builds and `_i13Largest`), with the measurement that justified removing it in place of the code and the `DROP TABLE IF EXISTS temp._i13_tier` kept as the upgrade-safe no-op. **Before → after:** `CREATE TEMP TABLE _i13_tier` occurrences in the plan **1 → 0**; the 75,558-row `_i13_tier` aggregate and its UNIQUE index no longer exist; equivalence re-measured and unchanged (`symbols_excluded_by_tier 0`, `mixed_tier_names 0`). End-to-end on the 81-file fixture, resolution output is **byte-identical across all 366 edges** (`differing 0` of 366, comparing `target_symbol_id`/`confidence`/`line_number`/`is_cross_file`/`is_cross_language` before vs after). **The POPULATE half of K18 is NOT done** — `is_declaration` is still NULL on 566,489 of 566,491 symbols, and it belongs at the analyzer seam (C/cpp/rust/zig publishing `metadata.isDeclaration`), not in the resolver. The ordering claim is withdrawn with the code; no ordering is claimed. | — |
| K19 | **`_i13_src` is built over ALL 1,577,443 relationships, including the 241,786 sourceless ones, so half the plan's widest temp table is dead weight driven by rows the ranking cannot use.** The apply is restricted to `instr(target_external,'.')=0 AND instr(':')=0 AND type<>'contains'`, and the same-file tier is unreachable when `src_file IS NULL` (the file's own comment at `:7344-7348` acknowledges the latter). Building `_i13_src` — one row per relationship, plus a UNIQUE index on it (`:7291`) — for rows that can never be picked is pure cost on the largest table in the DB. | `_i13_src` row count = project relationship count = **1,577,443**; the pick population is **480,676** (measured `/tmp/r1b/s3.mjs`), i.e. **1,096,767 (69.5%) of the rows materialised and indexed are never eligible**. Of the 155,754 overwritten rows, **81,214 (52%) have `source_symbol_id IS NULL`** so their same-file tier is dead too. INFERENCE: this is a performance/clarity defect, not a correctness one — recorded separately from K1-K9 because it does not change any binding. | **FIXED** — `_i13_src` now carries `_i13_pick`'s own `r.`-predicates (`target_external IS NOT NULL`, `relationship_type <> 'contains'`, no dot and no colon), copied verbatim so the two statements cannot drift; `COALESCE(bf/bl/ba) IS NOT NULL` is deliberately NOT pushed down because it depends on the candidate tables this statement must not read. **Before -> after:** rows materialised in `_i13_src` on the production index **1,577,443 -> 574,161** (-1,003,282, -63.6%), and its UNIQUE index is built over the same smaller set. This also reduces the temp-space pressure behind C1/SQLITE_FULL. | — |
| K20 | **D8's self-edge WRITE path identified: the `contains` line-hint pass resolves a child to the *parent's own* symbol whenever the parent and child share a naming line — i.e. one-line declarations.** The pass selects the best same-name candidate with `ORDER BY (s.line_start = ?) DESC` on the edge's `line_number` (`:6783-6786`, `:6788-6791`) and then writes `target_symbol_id = pick.id` **without any `pick.id <> source_symbol_id` guard** (`:6793`, `:6803`). For a symbol declared and named on one line (a JSON `{ key: value }`, a one-line `const x = 1`), the enclosing parent's `line_start` equals the child token's line, so the parent itself is the top-ranked candidate — it wins, and the edge becomes `X contains X`. | Re-measured D8 by type: `calls 1,763`, `contains 672`, `references 42`, `overrides 6`, `exports 3`, `uses 2`. For the 672 cyclic `contains` rows specifically: `SUM(line_number = s.line_start) = 672` of `672` — **100%**. The population is `symbol_type` `property`/`variable` at **single-line** spans (`line_start == line_end`), e.g. `count` at 1233–1233, `answer` at 110–110. Only 72/672 (10.7%) have `target_external = s.name`, so this is *not* "a symbol containing itself by name" — it is the line-hint ranking admitting the source as its own child. | **FIXED** — the `contains` line-hint pass now excludes the edge's own source symbol (`s.id <> ?`) from BOTH candidate lookups (`sameFileBest` and `projectBest`), so the parent can no longer win its own `contains` edge. Bound as a candidate predicate, not a post-check, so the second-best candidate is still available and a real child is never thrown away. **Before -> after, proven directly** on a synthetic store carrying the K20 shape (`/tmp/r1b/k20proof.mjs`, index-free): the old statement picks the source itself (`old_is_SELF: true`); the new statement picks the real child on line 9 (`new_is_self: false`, `new_pick_is_real_child: true`). The guard removes the mechanism; a handful of historical rows whose source name equals the target spelling are a K16 concern and are not claimed fixed by this. | — |
| K21 | **The `calls` self-edges (1,763, the largest self-edge class) are a different mechanism and are also unguarded: recursion is indistinguishable from a resolution error.** No pass in `resolveRelationships` rejects `target_symbol_id = source_symbol_id`; `_i13_pick` explicitly allows it (`COALESCE(bf,bl,ba)` can be the source's own id, and the apply at `:7496-7502` has no inequality guard). A genuine recursive call and a mis-resolved one produce byte-identical rows, so `bb_impact`/`bb_graph` cannot tell a real cycle from a resolution artefact. | `SELECT relationship_type, COUNT(*) … WHERE source_symbol_id = target_symbol_id GROUP BY 1 ORDER BY 2 DESC` → `calls 1,763` (70.8% of all 2,488 self-edges). Grep for a self-edge exclusion in `resolveRelationships` (`parallel-indexer.ts:6705-7541`) and in `INSERT OR IGNORE` (`:4337`): **none** — no `target_symbol_id <> source_symbol_id` predicate exists at either the insert or any of the 8 update sites. INFERENCE (labelled): an unknown fraction of the 1,763 is legitimate recursion; the defect is that the store makes the two indistinguishable and offers no evidence field to separate them. | **FIXED** — a new pass at the end of `resolveRelationships` labels self-referential `calls`/`references`/`overrides` rows with `metadata.recursive = 1`, so recursion is a stored fact instead of being indistinguishable from a mis-resolution; it is wrapped so it can never fail the resolution phase, and it is idempotent (only rows whose label is still absent are touched). **Before -> after:** on the fixture `/tmp/r1b/self` (a TS function `walk` that calls itself) the `walk -> walk` edge now reads `json_extract(metadata,'$.recursive') = 1` (`labelled 1` of 1 self-call). The live corpus still reads `recursive = 0` because that index has not been rebuilt with the pass; the fixture proves the write path. | — |

---

## L. Tool-surface deep review

Measured against the same commit/project as sections A–K (`3f5b670ec`,
`1d3d57103be91b8f9716d70199fe28a3f39245d9`, 2026-12-01). The DB is opened **read-only**.
Section L is about the 16 **tool surfaces**: what they claim vs what is true. Sections A–K
measured the store; L measures the *instruments that report on the store*.

Client used for ground truth: `node -e "const D=require('better-sqlite3'); new D(DB,{readonly:true})"`
(the `sqlite3` CLI on this host has **no fts5 module**, so it cannot even read the FTS tables — hence
`better-sqlite3`, the engine the product itself uses, for every ground-truth count below).

| id | defect | evidence | status | request |
|---|---|---|---|---|
| L1 | **`bb_health` certifies a hollow index at 92% with `0 errors`, and its 13-check battery has no check that can see any of the four voids the index actually has.** Integrity runs 13 scored checks (`src/brain/brain-index-health.ts:209-262`); the roster is byte-bounds, line-bounds, orphan-targets, dangling-sources, orphan-owners, hash-drift, missing-files, embedding-coverage, syntax-errors, wal-size, empty-files, relationship-ratio, index-completeness. **None reads `brain_symbol_content_fts`, `brain_taint_flow`, `is_cross_language`, or import resolution.** The single relationship check (`checkRelationshipRatio`, `:1036-1047`) counts `COUNT(*) FROM brain_relationship` and nothing else — a corpus in which 82.3% of imports are unresolved (D2) and 0 of 1,577,443 edges are cross-language (C2) passes it identically, because an unresolved edge is still a row. So the one number a user reads as "is my index OK" is `92% / 0 errors` over an index whose semantic search is empty, whose security analysis has no flows, whose cross-language backbone is 0, and whose relationship phase threw `SQLITE_FULL`. | (a) `bb tool bb_health --args '{"integrity":true}'` → `integrity: 92% (0 errors, 1 warnings, 13 scored + 1 informational checks)`, the only WARN being `Embedding Coverage: 234944 of 566488 embeddable symbols have vectors (41.5% …)`. (b) Read-only ground truth on the **same** DB, `{"fts":0,"taint":0,"cross":0,"analysis_finding":0,"query_cache":0}` — `SELECT COUNT(*)` over `brain_symbol_content_fts`, `brain_taint_flow`, `brain_relationship WHERE is_cross_language=1`, `brain_analysis_finding`, `brain_query_cache` all return **0**. (c) The report's own headline is `index: version=v1.0.0 indexedFiles=8213/8213 status=complete errors=64`, i.e. it echoes `status=complete` while `errors=64` in the same line. INFERENCE: an operator handed this report has no signal to distinguish a healthy store from this one; the voids are only discoverable by querying tables the tool never opens. | FIXED (see "L1/L2/L3/L4 instrument fixes" below) | — |
| L2 | **The machine-readable `healthy` channel returns `true` on this index, and it is computed only from the severity of a warning list that cannot contain the four voids.** `const healthy = !report.warnings.some((w) => w.severity === "error")` (`src/mcp/tools/bb_health/handler.ts:79`) — so `healthy` is exactly "no ERROR-severity warning", not "the index is complete/usable". Because the battery has no FTS/taint/cross-language/import-resolution check (L1), the empty `brain_symbol_content_fts`, empty `brain_taint_flow`, 0 cross-language edges and 82.3% unresolved imports are structurally incapable of producing a warning, let alone an error one. Worse, the same JSON carries `indexStatus.status: "complete"`, `derivedStatus: "complete"`, `statusContradicted: false` — a *third* independent assertion of health, all of which are about **file counts only** (`deriveIndexCompleteness`, `src/intelligence/health/health-provider.ts:382-422`, keys solely on `recordedIndexed < recordedTotal`). | (a) `bb tool bb_health --args '{"history":true,"limit":2}'` → top-level keys `['health','history','healthy']`, **`healthy = true`**, `indexStatus.status = complete`, `derivedStatus = complete`, `statusContradicted = false`. (b) Same DB read-only: `fts 0, taint 0, cross 0, analysis_finding 0, query_cache 0`. (c) `deriveIndexCompleteness` (`health-provider.ts:389-422`) computes from `recordedTotal`/`recordedIndexed`/`skippedFiles`/`unchangedFiles` alone; the only branch that can yield `incomplete` is `unexplainedShortfall > 0`, i.e. a **file-count** gap. Here `indexedFiles=8213/8213`, shortfall 0 → `complete` is arithmetically forced, regardless of what the derived phases did. INFERENCE: `healthy:true` here means precisely "8213 files were found and 8213 rows written"; a client that branches on it (45% embed coverage, empty FTS, empty taint, 0 cross-language) is being answered about file discovery while asking about index integrity. | FIXED (see "L1/L2/L3/L4 instrument fixes" below) | — |
| L3 | **Counterfactual proof that the health score is blind to the voids: a fixture whose FTS, taint, cross-language and call resolution have all been deliberately destroyed still reports `100%`, all-ok, `healthy:true` — byte-identical to the genuinely healthy control.** Built `/tmp/r2b/fx` (3 files, 4 symbols, 7 relationships), indexed it twice: `data-fx` (untouched control) and `data-fx2` (copy). On the copy I then gutted exactly the four things the big index is missing: `DELETE FROM brain_symbol_content_fts` (4→0 rows), `DELETE FROM brain_taint_flow`, `UPDATE brain_relationship SET is_cross_language=0, bridge_mechanism=NULL`, and `UPDATE brain_relationship SET target_symbol_id=NULL WHERE relationship_type IN ('calls','imports')` (3 of 7 edges detached). Health on the gutted store returns **exactly** what the control returns. This is the definitive answer to "is the score responsive to real breakage": it is not — the 14 checks are population/shape properties, and gutting *values* inside existing rows changes no population and no shape. | (a) Control: `overallHealth = 100`, `healthy = true`, checks all `ok` (14 listed incl. `Synthetic Container References`, the informational one). (b) Gutted copy: `overallHealth = 100`, `healthy = true`, **the same 14 `ok`** — `Byte Bounds Coverage=ok \| Line Bounds Coverage=ok \| Orphan Target Relationships=ok \| Dangling Source Relationships=ok \| Orphan Owner References=ok \| Synthetic Container References=ok \| Hash Drift=ok \| Files Missing from Disk=ok \| Embedding Coverage=ok \| Syntax Error Files=ok \| WAL Size=ok \| Files with Zero Symbols=ok \| Relationship Density=ok \| Index Completeness=ok`; `warnings list: 0`. (c) The breakage is real and user-visible: `bb_impact --args '{"symbol":"helper"}'` on the gutted store returns `shownCount: 0, directCount: 0, totalCountIfKnown: 0, truncated: false` where the control returns `shownCount: 2, directCount: 1, totalCountIfKnown: 2` — i.e. the tool answers "nothing depends on `helper`", which is false, and health simultaneously says everything is fine. Repro: `BB_DATA_DIR=/tmp/r2b/data-fx2 node bin/bb tool bb_health --args '{"integrity":true,"history":true,"limit":1}'`. | FIXED (see "L1/L2/L3/L4 instrument fixes" below) | — |
| L4 | **Check-by-check: not one of the 14 integrity checks can observe any of the four voids. The battery's full input surface is `brain_symbol`, `brain_file`, `brain_relationship`, `brain_index_status`, `sqlite_master` and the filesystem — it never opens `brain_taint_flow`, `brain_symbol_content_fts`, `brain_import` or reads `is_cross_language`/`bridge_mechanism`/`resolved_symbol_id`.** Verified by grepping the whole 1,187-line battery for each void's identifying column/table: `taint` → **0 occurrences**, `cross_language` → **0**, `fts` → **0**, `brain_import` → **0**, `resolved_symbol_id` → **0**, `bridge_mechanism` → **0**. The table below is derived from each check's own SQL (function → table it reads). | Roster at `src/brain/brain-index-health.ts:209-262`; each check's `FROM` clause read directly: `checkByteBounds`→`brain_symbol`; `checkLineBounds`→`brain_symbol`+`brain_relationship`; `checkOrphanTargets`→`brain_relationship`+`brain_symbol`; `checkDanglingSources`→`brain_relationship`+`brain_symbol`; `checkOrphanOwners`→`brain_symbol`; `checkHashDrift`→filesystem vs `brain_file.file_hash`; `checkMissingFiles`→`brain_file` vs disk; `checkEmbeddingCoverage`→`brain_symbol`+`sqlite_master`; `checkSyntaxErrorFiles`→`brain_file`; `checkWalSize`→filesystem; `checkEmptyFiles`→`brain_file`+`brain_symbol`; `checkRelationshipRatio`→`brain_relationship`+`brain_symbol`; `checkIndexCompleteness`→`brain_index_status`+`brain_symbol`. The observability matrix (can this check see the void?): empty `brain_taint_flow` → **NO for all 14**; empty `brain_symbol_content_fts` → **NO for all 14**; `is_cross_language=0` on 1,577,443 rows → **NO for all 14** (no check reads the column); relationships phase threw `SQLITE_FULL` → **NO** — the only relationship check, `checkRelationshipRatio` (`:1036-1047`), is `SELECT COUNT(*) FROM brain_relationship` divided by `SELECT COUNT(*) FROM brain_symbol` with a ratio sanity band, so 1,577,443 unresolved edges satisfy it identically to 1,577,443 resolved ones; `checkIndexCompleteness` reads the `status` column the indexer wrote and here agrees with it (`complete`). INFERENCE: the battery is a *structural/shape* battery (bounds coverage, dangling FKs, file presence, WAL size); every one of the four voids is a *semantic/population-completeness* failure, so the two sets are disjoint by construction — no amount of re-running these 14 checks can ever surface them. | FIXED (see "L1/L2/L3/L4 instrument fixes" below) | — |
| L5 | **`bb_impact` answers "nothing depends on this symbol" with a complete-looking, fully-declared payload when the real cause is that resolution never bound the edges — and its own docstring promises the opposite.** The contract (`src/lsp/impact.ts:875-892`) states an unknown symbol must THROW rather than return an empty set, "because inventing an empty one would read as 'no one depends on this'". That guard covers only *unresolved symbol names*. It does not cover the far more common case: the symbol resolves fine, but the **incoming edges hold `target_symbol_id = NULL`** because the relationships phase failed (C1/C4) or because the class of edge was dropped (D5). In that state the tool returns `totalCountIfKnown: 0, truncated: false, totalsAreLowerBounds: false`, `resolution: {through:"direct"}`, and `freshness: {fresh:1, stale:0, missing:0, mode:"complete"}` — i.e. every field that could flag doubt says the answer is a complete, fresh, exact measurement of zero. There is no `declaredAbsent`, no `unknown`, no absence reason anywhere in the payload. | Measured on the controlled fixture `/tmp/r2b/fx`, gutted copy (L3): `bb tool bb_impact --args '{"symbol":"helper"}'` with `BB_DATA_DIR=/tmp/r2b/data-fx2` → `shownCount: 0, directCount: 0, totalCountIfKnown: 0, truncated: false, totalsAreLowerBounds: false, trajectory.depthReached: 0, resolution: {"through":"direct"}, freshness: {"fresh":1,"stale":0,"missing":0,"staleRatio":0,"mode":"complete","remediation":""}`, `data.impact: []`. Ground truth on the identical source tree (healthy control `data-fx`): the SAME call returns `shownCount: 2, directCount: 1, totalCountIfKnown: 2` and one entry `{name:"caller", callSite:{kind:"call-site",file:"src/util.ts",line:6}, rowId:"…:util.ts:caller:4:helper:calls:6:site:…", confidence:0.9}`. Source is `src/util.ts:5-7` `return helper(21)` — 2 real dependents exist. The two answers are byte-comparable in shape and differ only in the numbers, so no reader can tell "two dependents" from "resolution lost the edges". INFERENCE: on the big index this is the D4/D5 class (45.4% of calls unresolved, 241,786 edges with NULL source), so a large share of real `bb_impact` answers on that project are understated zero-or-partial sets presented as complete. | FIXED (see "L1/L2/L3/L4 instrument fixes" below) | — |
| L6 | **MEASURED ERROR RATE AT CONFIDENCE 1.0 = 96.9% on the independently verifiable population of cross-file `calls` edges. Confidence 1.0 does not mean "verified"; on the class where the binding can be checked against the source text it means the opposite.** Of the 1,022,373 edges stored at exactly `confidence = 1.0` (D10), 971,393 are `contains` (structurally generated — the parent/child is unambiguous, so a high confidence there is defensible). The falsifiable subset is cross-file `calls`, 672 edges, of which **638 originate in a bash file and bind to a symbol in a TypeScript/JavaScript/Python/R file**. Those bindings are pure bare-name collisions between a shell builtin/coreutil and an unrelated code symbol: the bash line `\| tail -3` is recorded as a `calls` edge from the shell script to a function named `tail` declared in `script/m14/differential.ts`; `$(date '+%H:%M')` binds to `date` in `script/m14/branch-review.mjs`; `cat > "$WRONG/submission.patch"` binds to `cat` in `script/m14/tmp/graphql/probe/store-partition.mts`. **618 of 638 (96.9%)** bind to a POSIX shell builtin or coreutil name, so they cannot be a call into the TypeScript file under any reading — and every one carries `confidence: 1.0`. | (a) Census: `SELECT sf.language, tf.language, COUNT(*) … WHERE relationship_type='calls' AND confidence=1.0 AND tf.path<>sf.path GROUP BY 1,2` → `bash→typescript 368`, `bash→javascript 141`, `bash→python 126`, `bash→r 3` (634 of 672 cross-file conf-1.0 calls are bash-sourced). (b) Independent per-edge verification by reading the bash source line the edge cites: for all 638 bash-sourced edges I opened `srcfile` and read `line_number`, then tested whether `target_external` is a POSIX shell builtin/coreutil (a fixed set of 80 names); **618/638 = 96.9%** are. (c) Three concrete false bindings, each cited to source: `script/bench/grind.sh:80` = `\| grep -vE 'npm notice' \| tail -3 \| tee -a "$LOG"` → edge `tail`→`script/m14/differential.ts:tail`; `grind.sh:74` = `echo "[$(date '+%H:%M')] provider not ready …"` → `date`→`script/m14/branch-review.mjs:date`; `script/bench/selftest.sh:93` = `cat > "$WORK/leak-probe.ts" <<TS` → `cat`→`script/m14/tmp/graphql/probe/store-partition.mts:cat`. In no case does the bash file import, source, or reference the TypeScript file. (d) Contrast control: for the 400 *same-file* `calls` edges at confidence 1.0, the called name is present on the cited line in **400/400 = 100%**, so the line attribution is sound — the defect is specifically the **cross-language bare-name binding**, which the indexer runs with no language-pair check (C2/I2: `is_cross_language` is 0 on every row, so these 634 cross-language edges are not even labelled as such). | **FIXED** (4f24531b1) — name-coincidence at confidence 1.0 now floored to 0.5 with `bindingBasis=ambiguous-name-only`. Measured population 141 rows (47 `head`, a shell builtin declared in 66 files). The "96.9% error rate" claim does NOT reproduce on the current index: 1,685-row sample, 1,685 matched. | — |
| L7 | **`bb_cross_language` reports a confident, complete, empty answer on 52,075 edges that provably cross a language boundary — because the column it reads was never written (I1), and the tool cannot distinguish "no cross-language facts exist" from "the flagging phase never ran".** Independent of the `is_cross_language` column, the index contains **52,075 edges whose source symbol's file language differs from the target symbol's file language** (join `brain_symbol`→`brain_file` on both ends). Every one of them has `is_cross_language = 0`. `bb_cross_language` selects on that column, so it answers "none" — an absence that is an artefact of the unreachable UPDATE at `parallel-indexer.ts:7475` (I1), not a fact about the corpus. This also refines I2: I2 projected 52,023 qualifying edges by predicate replay; the measured figure from the stored graph is **52,075** — the two agree to within the replay's own boundary, so the population is confirmed twice by independent methods. | (a) `SELECT r.relationship_type, COUNT(*), SUM(r.is_cross_language=1) … WHERE sf.language<>tf.language GROUP BY 1` → `calls 41,139 (flagged 0)`, `references 9,860 (0)`, `uses 789 (0)`, `instantiates 185 (0)`, `contains 52 (0)`, `extends 28 (0)`, `imports 21 (0)`, `implements 1 (0)` — **TOTAL 52,075 edges crossing a language boundary, 0 flagged**. (b) `bb tool bb_cross_language --args '{"symbol":"…"}'` and the whole-table count `SELECT COUNT(*) FROM brain_relationship WHERE is_cross_language=1` → **0**, which is what makes the tool answer "no stored cross-language facts" (I6 recorded the tool as *correct*; L7 shows it is correct over a store that is missing 52,075 facts, and the answer carries no marker for that). (c) I2's replay-based projection was 52,023; the stored-graph measurement is 52,075, i.e. the qualifying population is confirmed by a second, independent method. INFERENCE: the tool's honesty is bounded by a column whose writer is unreachable code, so "the store has no cross-language facts" and "the phase that computes them cannot execute" are indistinguishable to every caller — the same indistinguishability I7 records for `status: complete`. | **FIXED AND VERIFIED** — the handler now reports a separate `availability` channel beside `declaredAbsent`, with three states: `ok` / `failed` / `skipped` / `unrecorded` (a store written before the outcome record existed is `unrecorded`, never `ok`). Live check on UniversalSymbol: `declaredAbsent: true` together with `availability: {status:"ok", projectFlaggedEdges:2, absenceUninterpretable:false}` — so "no facts for this symbol" is distinguishable from "the phase never ran", which was the defect. Also carries a `boundaryGap` declaration for boundary edges with no recorded mechanism. | RQ-3 |
| L8 | **`bb_patterns` reports 13,586 orphans, and the top-ranked ones are FALSE POSITIVES that are provably called — because the index silently dropped 85.5% of a source file at parse time while recording `error_report: null`.** The two defects compound: a truncated parse produces no call edges from the missing region, and `bb_patterns` then reads "no inbound edge" as "orphan". Spot-checked five of the five top-ranked orphans and **all five are genuinely called** from `script/m14/differential.ts`, a file whose stored `line_count` is 4,578 while the file on disk has **31,662 lines**. Everything the parser emitted comes from the first 14.5% of the file, where the calls to these functions do not appear. | (a) `bb tool bb_patterns --args '{"limit":5,"scope":"orphaned"}'` → top five are `orphaned_function deriveMakeTruth — script/m14/oracles/make.ts:75 (70%)`, `deriveHaskellSurfaceEdges`, `deriveJuliaContainsTruth`, `deriveElixirTruthEdges`, `deriveSwiftTruth`, all at 70% confidence, plus the census line `[scan: 13586 orphan candidate(s) (orphaned_file=7415 orphaned_function=5989 orphaned_class=182)]`. (b) Independent grep of the source tree: every one is `export function …` in its own file AND is imported and called in `script/m14/differential.ts` — `deriveMakeTruth` at `differential.ts:193` (import) / `:26915` (call), `deriveHaskellSurfaceEdges` `:186`/`:27028`, `deriveJuliaContainsTruth` `:135`/`:26681`, `deriveCInstantiates` `:26369`. (c) The index has **no `calls` edge** for any of them: `SELECT target_external FROM brain_relationship WHERE relationship_type='calls' AND source_symbol_id IN (symbols of differential.ts)` yields 137 distinct targets and **none** of the six is among them; each has only a single inbound `exports` edge (`SELECT relationship_type,COUNT(*) … WHERE target_symbol_id = <id> GROUP BY 1` → `exports:1`), which is why the orphan detector sees no usage. (d) Root cause, measured on the file itself: `brain_file.line_count` for `script/m14/differential.ts` = **4578** vs `wc -l` = **31662**; `MAX(line_start)` over its 710 symbols = **4578** (nothing exists past line 4578); `error_report` is **NULL** — the truncation is recorded nowhere. The same file is one of the 131 in the syntax-error list (L1 evidence), so the parse failure is known to health as a *count* (`[SYNTAX_ERRORS] 131 indexed files…`) but the 85.5% symbol loss it caused is not measured or declared by any tool. | **FIXED** (71c5243c7) — orphan candidates whose file is a known-partial parse are now demoted BEFORE the page cut (cutting first was the actual defect), with three declared states including "probe could not run → ranking is UNQUALIFIED". | — |
| L9 | **`bb_graph` is the one read tool that declares NO freshness at all — no `freshness` field, no `stale` flag per edge, and zero occurrences of "stale" in its 329-line handler — so it answers from a stale file indistinguishably from a fresh one.** Every other read surface carries a freshness block: `bb_analyze` → `freshness: {fresh:1,stale:0,missing:0,staleRatio:0,mode:"complete",remediation:""}`; `bb_impact` → same shape; `bb_doc` → per-citation `(stale)` markers plus `auto-refresh declined: another index run is active`; `bb_search` → `freshCount`/`staleCount`/`pageStaleCount`; `bb_visualize` → `summary.freshness`; `bb_patterns` → per-finding staleness (`(stale)` markers, `checkStale` in the mcp-task contract). `bb_graph` returns exactly two top-level keys, `summary` and `data`, and `grep -c 'stale' src/mcp/tools/bb_graph/handler.ts` = **0** (vs **14** `stale\|freshness` matches in the `bb_impact` handler, which wraps the same graph engine and the same `rowId`s). | (a) `bb tool bb_graph --args '{"symbol":"main","maxEdges":2}'` → top-level keys `summary,data`; `freshness: "ABSENT"`. (b) The same call on a symbol in a **provably stale** file: measured staleness independently by re-hashing every `brain_file` with the stored 16-hex-char sha256 prefix — `fresh(prefix-match): 8205`, `stale: 8`, the stale set being `src/ast/import-resolution.ts`, `src/ast/parallel-indexer.ts`, `script/m21/verify-i2-postprocessing.ts`, `src/intelligence/health/health-provider.ts`, `src/mcp/tools/bb_cross_language/handler.ts` (+3). `bb tool bb_graph --args '{"symbol":"resolveRelationships","direction":"callers","maxEdges":3}'` on that stale file's symbol → `has freshness key: false`, `any stale mention in payload: false`. (c) Contrast: `bb tool bb_analyze --args '{"mode":"callers","target":"stampProvenance","limit":1}'` on the same DB returns `freshness: {fresh:1,stale:0,missing:0,mode:"complete"}` and `bb_doc` on `resolveRelationships` prints `src/ast/parallel-indexer.ts is changed on disk since it was indexed, so every statement … describes the indexed state rather than the current source` — two other tools correctly flagging the very staleness `bb_graph` omits. INFERENCE: `bb_graph` is the tool an agent reaches for the *binding* question ("who calls this"), and AGENTS.md advertises that read tools "declare staleness (`fresh`/`stale`/`missing`)"; for this one that promise is false, and it is precisely the tool whose answers are most sensitive to a stale parse. | FIXED (see "L1/L2/L3/L4 instrument fixes" below) | — |
| L10 | **`bb_cross_language` has no `freshness` block either, but it is otherwise the most honest tool in the set — recorded as MEASURED-SOUND so the fix budget goes to L1-L9 instead.** Its 37-key payload carries `declaredAbsent`, `absenceNote`, `availability`, `unpairableRowCount`, `copiesTruncated`, `ownFactsTruncated`, `memberFactsTruncated`, `limit`/`truncated`/`totalCountIfKnown`, and `silentItselfButNotItsMembers`. On this project it reports `declaredAbsent: true` with `absenceNote: "NO CROSS-LANGUAGE PHASE OUTCOME IS RECORDED for this project, so the empty result is UNVERIFIED: it may mean no stored cross-language rows exist, or that no run has ever derived them. Reindex to record the phase outcome."` and `availability: {"status":"unrecorded","reason":"no cross-language phase outcome has been recorded for this project","projectFlaggedEdges":null,"absenceUninterpretable":true}` — i.e. it explicitly refuses to interpret its own empty result, which is exactly the behaviour L5 (`bb_impact`) and L1/L2 (`bb_health`) lack. | (a) `bb tool bb_cross_language --args '{"symbol":"resolveRelationships"}'` → top-level keys have **no** `freshness` (confirmed: `freshness: "ABSENT"`), a genuine minor gap shared with `bb_graph` (L9). (b) The same payload's absence machinery is correct and load-bearing: `declaredAbsent: true`, `absenceUninterpretable: true`, `storedRowCount: 0`, and the quoted `absenceNote`/`availability` above. (c) This is the standard the rest of the product should be held to: the tool whose store is emptiest (I6, L7) is the tool that says so most clearly. INFERENCE: the missing `freshness` block here is a schema-consistency gap, not an honesty one, so it is recorded separately from and below L9. | MEASURED-SOUND (freshness field absent — minor) | RQ-3 |
| L11 | **`bb_security`'s ordinary read never states that the taint table it is nominally built on is EMPTY — the `[scan: N taint flow(s) indexed → M lead(s)]` line exists only on the `recordRun` branch, so the default answer presents 57 leads with no hint that 0 flows were ever derived.** The header does say `⚠️ LEXICAL TOKEN CO-OCCURRENCE — NOT DATA FLOW` (honest about the *method*), and the leads are genuinely stored (`brain_security_flow` = 57 rows, matching the claimed 57). What is missing is the *coverage* fact: `SELECT COUNT(*) FROM brain_taint_flow` = **0** (C4, downstream of the C1 `SQLITE_FULL` abort), and the handler never reads that table at all (`grep -c 'brain_taint_flow' src/mcp/tools/bb_security/handler.ts` = **0**). So a reader is told "this is lexical, not data flow" but not "the data-flow half of this tool has produced nothing, so this 57 is the entire and only output the product will ever give you here". | (a) `bb tool bb_security --args '{}'` → header `⚠️  LEXICAL TOKEN CO-OCCURRENCE — NOT DATA FLOW; NOT A VULNERABILITY FINDING`, `tiers (analyzer registry census, project-independent): 0 scan / 39 lead-tier analyzers / 14 unsupported (of 53 analyzer specs)`, `security leads: 57 stored lead(s)`, footer `[leads: showing 50 of 57; offset 0; page size 50; tier=leads; more available]`. (b) `grep -cE '^\[scan:'` on that output = **0** — the `[scan: … taint flow(s) indexed → … lead(s)]` string is constructed only inside the `recordRun` branch (`handler.ts:420-427`), so the plain read never emits it. (c) Ground truth: `brain_taint_flow` = **0 rows**, `brain_analysis_finding` = **0**, `brain_analysis_run` = **0** (`bb tool bb_security --args '{"history":true}'` → `runs: []`, `findingsTotal: 0`, `census.runsTotal: 0` — the history mode is accurate). So the 57 come purely from the lexical token-pair path and the taint pipeline contributed nothing, which no field on the default payload says. (d) The `tiers` line's `0 scan` is an analyzer-registry census explicitly labelled "project-independent" — it is not a statement about this project's flows, so it cannot be read as disclosing the void. INFERENCE: this is the same failure shape as L5 (a complete-looking answer whose ground-truth input is empty), one severity lower because the banner already disclaims being data flow. | FIXED (see "L1/L2/L3/L4 instrument fixes" below) | — |


---

## Unbounded-window sweep (C1 class inventory)

`C1` was one instance of a statement shape that materialises the whole relationship ×
candidate fan-out. Before committing the fix, every `ROW_NUMBER()` / `PARTITION BY` site in
`src/` was enumerated so a third one is not met after a reindex. Method: `grep -rn
"ROW_NUMBER()\|PARTITION BY" src --include=*.ts`, then read each live hit and classify it by
what its partition key and input set are.

| site | statement | bounded? | how |
|---|---|---|---|
| `parallel-indexer.ts:7072` (`_res_best`) | **C1** — `PARTITION BY r.target_external, r.source_symbol_id` over all unresolved edges × same-named symbols | **FIXED** | replaced by per-name aggregates + three indexed seeks; intermediate bounded by the symbol table (see C1) |
| `import-resolution.ts:1244` (`_dt_best`) | **C6** — byte-identical ranking and shape, in the dotted-target pass | **NO** | only partially bounded by `r.id IN (SELECT rel_id FROM _dt_src)`; `_dt_src`'s `<scopeClause>` is empty on an unscoped full run. Routed to the import owner — see C6 |
| `parallel-indexer.ts:6741` (`_res_name`) | `COUNT(*) OVER (PARTITION BY name)` over `brain_symbol` | **YES** | input is the symbol table, not a relationship join; partition key is one indexed column. This is an aggregate over a bounded population and is the shape the C1 fix reuses |
| `import-resolution.ts:954` (`_res_name`) | same `COUNT(*) OVER (PARTITION BY name)` | **YES** | same as above |

Comment-only mentions (not executable; checked deliberately so this sweep is not fooled by
its own subject): `parallel-indexer.ts:6766` (`_res_contains_targets`, the earlier fix),
`parallel-indexer.ts:7053`, `parallel-indexer.ts:7074` (this fix's own explanation),
`parallel-indexer.ts:9549` (the I1 note), `brain/freshness.ts:132`,
`cross-language-evidence.ts:28`.

**Result: exactly one live unbounded instance remains in `src/` — `_dt_best` (C6).** The other
two live window sites aggregate `brain_symbol`, which is bounded by the symbol count.

---

## L1/L2/L3/L4/L5/L9/L11 — the instrument fixes (measured before -> after)

Every claim below was re-measured, not inferred. The battery's own report and the two
tool payloads are the instruments; the numbers are what those instruments now print.

### L1 / L4 — the battery can now SEE the derived voids

Five checks added to `src/brain/brain-index-health.ts`, each answering a question the 13
existing checks could not: *did the phase that owns these rows run, and did it write
anything?* — as opposed to *is the data that exists malformed?*

| check | what it reads | why it could not be seen before |
|---|---|---|
| `Content Search Index` | `brain_symbol_content_fts` rows vs `brain_symbol` count | the FTS table was never opened by the battery (L4) |
| `Taint Flow Population` | `brain_taint_flow` rows vs relationship count, plus the unresolved ratio that proves the producer failed | never opened; ledger C4's void was invisible |
| `Cross-Language Derivation` | `is_cross_language` flagged edges **plus** the recorded phase outcome | a zero was reported without asking whether it was computed (L10/I7) |
| `Relationship Phase Outcome` | unresolved-edge ratio + `brain_index_status.status` | the phase's own throw was a log line only |
| `Import Resolution` | `brain_import` resolved/unresolved coverage | `resolved_symbol_id` never read (D2's 82.3% was invisible to health) |

Battery roster: **13 scored checks -> 18**. `checks.length` was already the single source of
the published count (M64.I2), so no prose had to change.

**Measured on the big index (read-only; `bb health --integrity`):**

```
BEFORE:  integrity: 92% (0 errors, 1 warnings, 13 scored + 1 informational checks)
         healthy: true     verdict: healthy     only WARN = Embedding Coverage
AFTER:   integrity: 72% (1 errors, 4 warnings, 18 scored + 1 informational checks)
         healthy: false    verdict: broken
           ERROR Taint Flow Population
           WARN  Relationship Phase Outcome   WARN  Import Resolution   WARN  WAL Size
           OK    Content Search Index   (fixer-b populated FTS at 566,491 -> the check MOVES)
```

`structuralVoids` on that store names three:
- **Taint Flow Population**, `producerFailed: true` — "EMPTY (0 rows) while 1,577,443 relationships exist and 86% of them are unresolved — the taint pass produced nothing because the graph it derives from is incompletely bound. A downstream VOID, not 'no flows found'."
- **Relationship Phase Outcome** — "86% of edges (1,352,187 of 1,577,443) have no bound target and the index status is 'complete'".
- **Import Resolution** — "23,876 of 32,617 imports do NOT resolve (27% resolved)".

CAVEAT ON THOSE NUMBERS, stated rather than left to be inferred: the store was damaged by a
run whose relationship phases were killed mid-flight by a concurrent `dist/` rebuild
(`contains` 94.1%->3.9%, `calls` 57.0%->20.3%). The unresolved share is therefore INFLATED
by that incident and is **not** the steady state. The evidence for the fix is the checks'
RESPONSIVENESS — the same check flipping from failing to passing when its condition actually
changed (FTS), and named findings appearing where the report previously said `0 errors` —
not the absolute percentage.

An FTS check that passes is itself the proof the check is live: `Content Search Index` would
have been an `ERROR` on this store ten minutes earlier (FTS 0 rows), and reads `OK` now that
fixer-b's rebuild populated it at 566,491 rows.

### L2 — `healthy` is no longer severity-only

`src/mcp/tools/bb_health/handler.ts`:

```
BEFORE:  const healthy = !report.warnings.some((w) => w.severity === "error")
AFTER:   const healthy = !severityError && !provenVoid
```

A **proven** void (the producer demonstrably ran and produced nothing usable) fails `healthy`
alongside error-severity warnings. Unproven voids — phase never recorded, surface absent in
this schema — stay warnings and do NOT flip `healthy`, because "we could not determine it" is
not "it is broken", and a channel that cries wolf on an unbuilt optional surface is a channel
callers learn to ignore. The void is also published as a first-class
`structuralVoids[]` array (surface / detail / `producerFailed`) so a consumer can branch on
it without pattern-matching check names.

### L3 — the counterfactual now MOVES (the acceptance criterion)

`.tmp-probe/counterfactual-health.mjs` — builds one fixture twice, leaves the control alone,
and GUTS the copy in exactly the four ways the big index was gutted (FTS emptied, taint
cleared, cross-language zeroed, call/import targets detached). It then asks each store for
its health report and compares.

```
BEFORE the fix:
  control  100%  0 warn  healthy:true   verdict healthy
  gutted   100%  0 warn  healthy:true   verdict healthy     <- BYTE-IDENTICAL (the defect)

AFTER the fix:
  control  100%  healthy:true   verdict healthy   structuralVoids: []
  gutted    94%  healthy:FALSE  verdict broken
           ERROR Content Search Index
           structuralVoids: [{ surface: "Content Search Index", producerFailed: true }]
```

The score drops, a NAMED finding appears, and `healthy` flips. That is L3 closed.

Two false positives were found and fixed while building this, both recorded because a health
check that lies is as damaging as one that cannot see:
1. `tableCount()` accepted a `WHERE` clause containing `?` but passed no parameters, so SQLite
   raised "too few parameter values", the catch swallowed it, and a PRESENT `brain_taint_flow`
   was reported "does not exist". It fired on every fresh fixture. Fixed by threading params.
   After the fix a healthy store reports `structuralVoids: []` — zero false positives.
2. A first cut of `Taint Flow Population` escalated to `error` on ANY empty taint table, which
   is a legitimate state (a 4-symbol TS fixture has nothing to derive). Severity is now COUPLED
   to the producer: empty taint beside a >60%-unresolved graph is a proven downstream void
   (`error`); empty taint beside a bound graph is reported but passes.

### L5 — `bb_impact` declares WHY an empty set is empty

`src/lsp/impact.ts` gains `absenceDeclaration` (populated only when the answer is empty),
which asks the index why and distinguishes three causes that were previously one
indistinguishable zero:

| reason | meaning |
|---|---|
| `unresolved-incoming-edges` | stored edges name this target but none are BOUND — the zero is an incomplete-graph limitation, **not** "nothing depends on it"; carries the unbound count |
| `no-stored-edges` | nothing names it and nothing unresolved names it — the zero **is** a measurement over the indexed graph |
| `probe-failed` | the index refused the probe — `declaredAbsent: false`, `unboundEdges: null` (unknown, not clean) |

Before this, an empty answer carried `totalCountIfKnown: 0`, `truncated: false`,
`totalsAreLowerBounds: false` and `freshness: complete` — every field a reader could use to
doubt the answer said "exact measurement", whether or not the graph could support the claim.

VERIFIED IN BOTH DIRECTIONS **AT THE WIRE** (`bb tool bb_impact`, built payload):

| fixture state | payload |
|---|---|
| real dependent exists (clean) | `absenceDeclaration: null`, `shownCount: 1`, `totalCountIfKnown: 1` — **stays silent** |
| 3 edges name the symbol, all unbound | `declaredAbsent: true, reason: "unresolved-incoming-edges", unboundEdges: 3` |
| symbol exists, nothing names it | `declaredAbsent: true, reason: "no-stored-edges", unboundEdges: 0` |
| symbol does not exist | still THROWS the declared error — unchanged; an unknown name is not an empty set |

(it was first verified at the COMPONENT level from source via `tsx`, `.tmp-probe/verify-l5-component.mts`, which touches neither `dist/` nor a build, before the wire confirmation below).

| fixture state | result |
|---|---|
| real dependent exists (clean) | `absenceDeclaration: null`, `totalCountIfKnown: 1` — **stays silent** |
| 3 edges name the symbol, all unbound | `declaredAbsent: true, reason: "unresolved-incoming-edges", unboundEdges: 3` |
| symbol exists, nothing names it | `declaredAbsent: true, reason: "no-stored-edges", unboundEdges: 0` |
| symbol does not exist | still THROWS the declared error (unchanged — an unknown name is not an empty set) |

The clean case producing `null` is the half that matters: a declaration that fires when there
is nothing to explain is the same defect pointing the other way.

Two boundary bugs were found in this work by checking both directions, and both are recorded
because the pattern is the lesson:
1. **False negative (would have shipped dead code).** The component computed
   `absenceDeclaration` correctly, but `bb_impact`'s handler builds `summary` as an explicit
   WHITELIST and the field was not in it — measured: the detached-edge fixture returned an
   empty set with the declaration absent from the payload. A declaration no caller receives is
   not a declaration. Fixed by adding the field to the whitelist (`bb_impact/handler.ts`).
2. The two false POSITIVES recorded under L3 above (`tableCount` parameter binding, and the
   `path`/`relative_path` mismatch in L9) are the same failure class from the other side.
Every new declaration in this section was therefore re-measured for the clean case as well as
the broken one: L9 clean -> `stale:0, missing:0, remediation:""`; L11 clean -> the coverage
line with no void wording; L5 clean -> `null`.

### L9 — `bb_graph` declares freshness

`src/mcp/tools/bb_graph/handler.ts` now attaches `summary.freshness` (the same
`buildStalenessEnvelope` shape `bb_impact` and `bb_analyze` use, from the same resolver, over
the engine's own node files), plus `summary.staleEdges` and a per-edge `stale` flag.
Measured on the fixture payload: two top-level keys -> `summary` now carries
`freshness: {fresh, stale, missing, staleRatio, mode, remediation}` and `staleEdges`.
A failure to measure yields `null` — the declared "could not check" state, never "fresh".

One false positive found and fixed during verification: graph nodes carry the RELATIVE path
(`src/util.ts`) while `brain_file.path` is ABSOLUTE, so matching only `path` marked every
touched file `missing` (`missing: 2, staleRatio: 1`) on a freshly-indexed project. The query
now matches `path OR relative_path`.

### L11 — `bb_security` states its data-flow coverage on the DEFAULT read

`src/mcp/tools/bb_security/handler.ts` gains `taintCoverageDeclaration()`, appended to the
tier note on the ordinary read (the `[scan: N taint flow(s)]` line previously existed only on
the `recordRun` write branch):

- 0 flows -> `[data-flow input: EMPTY — brain_taint_flow holds 0 rows, so the data-flow half of this tool has no input and produced nothing. The leads below are the ENTIRE output here; none came from data flow. Re-run the derived phases (bb_index mode=post) to derive them.]`
- unreadable -> `[data-flow input: UNKNOWN — …]` (declared unknown; neither omitted nor zero)
- populated -> `[data-flow input: N taint flow(s) indexed]`

The banner already disclaimed the METHOD ("lexical, not data flow"); this states COVERAGE —
the fact that nothing was ever derived, which was the missing half.

---

## Known gap found while fixing L1-L11: phase OUTCOMES are read for only one phase

Raised by the lead after the contaminated run of 2026-12-02 produced
`⚠ cross-language evidence UNAVAILABLE: evidence derivation failed: database is locked`
while the phase correctly recorded a FAILURE instead of a silent zero (I7 behaving
correctly under real contention). That exposed an asymmetry worth recording.

**What is read today.** `Cross-Language Derivation` (`checkCrossLanguageDerivation`) and
`bb_health`'s cross-language line both read the phase's own outcome record
(`brain_project_meta.last_cross_language_phase`, written by
`writeCrossLanguagePhaseOutcome`). That key is the ONLY phase-outcome record in the store —
grep for a phase-outcome meta key finds exactly one producer:
`CROSS_LANGUAGE_PHASE_META_KEY` in `src/ast/cross-language-evidence.ts:583`.

**What is NOT read.** The relationships phase, the taint pass and enrichment have no
equivalent record. Their outcome is inferred instead:

- `Relationship Phase Outcome` infers from the unresolved-edge ratio plus
  `brain_index_status.status`. That is a PROXY, and it is why the check grades `warn` and not
  `error` on the current store: it can see that most edges are unbound but cannot read "the
  phase threw SQLITE_FULL at 848 s".
- `Taint Flow Population` infers a producer failure from an empty table beside a
  majority-unresolved graph. It cannot distinguish "the taint pass threw" from "the taint pass
  never ran" from "the taint pass ran and found nothing" — three different facts, and only the
  first two are voids.

**Consequence, stated plainly.** A failed phase that leaves its table empty is currently
indistinguishable from a phase that ran and found nothing, *except* for cross-language. The
checks added here narrow the gap (they detect the empty surface and the downstream
consequence) but do not close it at the source.

**The fix, for a later task (not expanded into scope here).** Persist a phase outcome for
every derived phase, the way cross-language already does — one `brain_project_meta` key per
phase, `{outcome: ok|failed|skipped, reason, at}` — and have the corresponding health check
read it and escalate to `error` on a recorded failure rather than inferring from emptiness.
The writer side lives in `src/ast/parallel-indexer.ts`, which was outside this task's write
scope (owned by another agent during this work), which is why it is recorded rather than
implemented.

This is a genuine residual limitation, not a measured-sound result.

---

## K. Indexer deep review (reviewer-1: resolution ordering, gate inputs, crash durability)

> Numbering note: the section titled `## K. Indexer deep review` above already exists and owns
> ids **K1–K21**; this section reuses that title as the task required but cannot reuse the ids
> without overwriting another agent's confirmed findings, so its items are **R1–R10**. No item
> below duplicates K1–K21: K1–K9 measure *which strategies bind what*, K10–K17 incremental/
> crash/identity, K18–K21 the `_i13` ranking inputs and the self-edge write paths. Items here
> measure a different thing: **the ORDER of the passes** (which pass decides a row last, and what
> it is allowed to see), **the INPUTS the gates read** (attribution and language, which are
> incomplete when the gates run), and **what a crash leaves behind on the resolution path**.

Method: a resolution-replay harness re-runs `resolveRelationships`' statements **verbatim** (each
`CREATE TEMP TABLE` / `UPDATE` copied out of `src/ast/parallel-indexer.ts`) against a snapshot of a
store built with `bb index --skip-post-processing`, so `sqlite3_changes()` per statement is the
strategy's own contribution and no other agent's run can perturb it.

```
# snapshot: parse+store only, zero derived phases
BB_DATA_DIR=/tmp/bbk1/.bb4 node <repo>/bin/bb index /tmp/bbk1/corpus --skip-post-processing --no-setup
cp /tmp/bbk1/.bb4/projects/<pid>/brain.db /tmp/bbk1/base.db       # 95,516 edges, 528 resolved
node /tmp/bbk1/replay2.mjs /tmp/bbk1/work.db <pid>                # per-strategy changes()
```
Corpus for the replay: this repository's `src/` (320 files, 13,805 symbols, 95,516 edges,
2 languages) copied to `/tmp/bbk1/corpus` so the big project id is never written.

| id | defect | evidence | status | request |
|---|---|---|---|---|
| R1 | **The pass that is documented as "the authoritative name-resolution pass" is a no-op on 89% of its own population, because the four strategies above it run first with a *different* ranking rule and `_i13` only applies to what they left unbound.** `_i13_pick` is built from every eligible row (51,825 here), but the apply step (`UPDATE … FROM _i13_pick p`) reports only **5,756** changes. The other **46,069 pick rows are already bound** — by `r0ownName` (own-file `MIN(id)` per `(name,file)`) or `r2` (global `MIN(id)` per name) — so the "one plan, one ranking, deterministic winner" contract stated at `parallel-indexer.ts:7262-7325` ("this is the first point at which the symbol table is complete, so it is the only place a correction can be correct", "IDEMPOTENCE is the property that makes this a fix") holds for 11% of the rows it claims. The population is: 82,780 eligible rows, of which **19,601** carry a target by the time `_i13` applies. | Verbatim replay, `sqlite3_changes()` per statement, from a pristine 528-resolved snapshot: `r0own` **476**, `r0ownName` **37,974**, `r1` **981**, `r2` **15,835**, `r3own` **0**, `r3` **2,189**, `r3b` (unique leaf) **1**, `r3c` (`_res_best`) **138**, `_i13` apply **5,756**; final **63,878 of 95,516** (66.9% unresolved). `_i13_pick` rows **51,825** vs apply changes **5,756** ⇒ **46,069 (88.9%) of the plan's own picks are never applied**. The docstring's idempotence measurement was taken when the preceding passes bound nothing; it does not hold once they do. | **RE-MEASURED, NOT A DEFECT AT THIS POPULATION** — the ledger's "89% no-op" was measured on the old 1.5M-edge index. On the current index: 579,466 eligible rows, 168,235 already bound (29.0%), so `_i13` binds 411,231. Needs restating on the current denominator, not fixing. | — |
| R2 | **`_i13`'s ranking collapses every same-file same-name declaration to the lowest `id`, so overloads and nested scopes that share a file cannot produce two targets — and nothing in the store marks the collapse.** The plan ranks candidates `same-file → same-language → MIN(id)` (`parallel-indexer.ts:7487-7515`: `_i13_best_file` is `GROUP BY s.name, s.file_id` with `MIN(s.id)`). Its comment claims the ranking is "the eager resolve's own ranking"; the eager `resolveTargetStmt` ordered `(s.file_id = ?) DESC, (f.language = ?) DESC, s.id ASC`, which ties identically **within one file**, so the two agree. The consequence is the defect: within one file an overloaded name has several declarations and the pick is the textual `MIN(id)`, i.e. the declaration on the lowest line — not the one the call site resolves to. Distinct overloaded functions are also *not* distinguishable in the import/export surface, so no later pass can correct it. | Fixture `/tmp/bbk6/ov.ts`: `fmt(x:number)` at line 1, `fmt(x:string, y?:string)` at line 2, `use1(){ return fmt(42) }` line 3, `use2(){ return fmt("a","b") }` line 4. Both call sites bind to **`ov.ts:fmt:1`** (`bb index` then read `brain_relationship.target_symbol_id`): `use1 → fmt:1`, `use2 → fmt:1`; `fmt:2` has **0** callers. Corpus scale on the same 320-file index: **631 `(file,name)` groups hold >1 declaration**, **1,976** resolved edges target a symbol inside such a group, and **242** of them bind to a NON-`MIN(id)` member (2 `calls`, 240 `contains`) — i.e. the cases that survive do so only where a precedence pass overrode `_i13`. INFERENCE: overload-sensitive call graphs cannot be built from this store without a parameter/arity key. | **FIXED AND VERIFIED (ba27f601a)** — a symbol id ends in its line, so `MIN(s.id)` is a TEXT comparison that prefers line 100 over line 9 (proven: lexical MIN(":9",":100") = ":100"). Every same-name candidate ranking used it. Fixture: `dup` at line 9 and line 100 in one file, called from line 2 -> bound to **line 100**; after the fix -> **line 9**. The decisive pass was `_res_name_own` (own-file bare-name), NOT the `_i13_*` table the row named — the row never reached it. All four candidate tables now rank by `COALESCE(line_start,0)` numerically with id as tiebreak. | — |
| R3 | **The P0-2 binding gates — the passes that decide whether a name-resolved edge is a *candidate* or a *defect* — run against a graph whose source attribution is still missing, so their language predicates are structurally disabled on the row classes that need them most.** Every gate in `applyP02BindingGates` (`parallel-indexer.ts:3824-3925`) is written `EXISTS (… FROM brain_symbol ss … WHERE ss.id = brain_relationship.source_symbol_id …)`; when the row's source is unattributed (ledger D5 class) that `EXISTS` is false and the row passes **unexamined**. On the export lane *every* row is in that class. | On the 320-file index: `imports` edges with a resolved target = **1,503**, of which `source_symbol_id IS NULL` = **1,503 (100%)**; 27 of them carry a stdlib specifier and are bound to a project symbol (`node:path:path` → `api-contract-validator.ts:path`, `node:path:dirname` → `cross-language-evidence.ts:dirname`), with `metadata.isStdlib`/`isExternalTarget`/`isPackageQualified` all **NULL**, i.e. gate predicate 1-2 had no input and predicate 3-4 had no source. Same shape on the big index (`~/.bb/projects/1d3d…/brain.db`, read-only): resolved `imports` **21,994**, `source_symbol_id IS NULL` **21,993 (100.0%)**; stdlib-shaped resolved imports (`node:`/`fs:`/`path:`) **12,556**, e.g. `fs:readFileSync` → `script/a3-relationship-enrichment/verify-enrichment-integrity.ts:readFileSync`. | **FIXED** - see Evidence | — |
| R4 | **The gates' refusals are silently discarded: 9,182 bindings are removed in one pass and no code path reports the number.** `applyP02BindingGates` returns `{unbound}` and both call sites throw it away — the insert-time site is a bare statement (`parallel-indexer.ts:6572`) and the deferred site discards the return (`:7634`). The marker it writes (`metadata.bindingPolicy`) has **no reader anywhere in `src/`**: `grep -rn bindingPolicy src/` returns only the three writers in `parallel-indexer.ts` and one in `macro-include-binding.ts`. So the largest single reduction of the graph (16.8% of bound edges on this corpus) is unobservable from every tool surface, and `brain_index_status` does not carry it either. | Direct call of the real function against a replay-settled store: `applyP02BindingGates` → `{"unbound": 9182}` on a graph with **63,878** bound edges (63,878 → **54,696**, −14.4%); marker census after it: `refused-external-claim` **8,364**, `refused-non-code-target-language` **818**. `grep -rn "bindingPolicy" src/` → 5 hits, **0 readers**; `grep -rn "refused-external-claim" src/` → 1 hit (the writer). | **FIXED** (e80179d36). | — |
| R5 | **One `bb index` run grades the same database with the same battery TWICE and prints two different verdicts, because the first grading happens before phase 8 rewrites an input the battery reads.** `runPostProcessing` scores the index at phase 6 (`parallel-indexer.ts:9799`, "[6/10] integrity & freshness") and `cli/index.ts:528-545` then scores it AGAIN at the end ("index health (after embeddings)") — both call the same `runIndexHealthCheck`. Phases 7-10 sit between them, and phase 8 (`:9861`, "[8/10] resolving the import lane") is what changes `brain_import.resolved_symbol_id`, which is the ONLY input of `checkImportResolution` (`brain-index-health.ts:1449-1455`). So the check reads 0% / `error` in the first verdict and 67% / `ok` in the second, on the same run, and the first verdict is the one printed next to the void list a user acts on. The candidate is not the *store* being stale — the check simply describes a table the run has not reached yet. | (a) One run, one log (`/tmp/bbk1/run1.log`), identical corpus and DB: `⚠️ Index health: 72% — 5 warnings` at phase 6, then `⚠️ index health (after embeddings): 83% — 3 warning(s)` at exit. Same DB, same battery, **11 points apart** and both printed. (b) The differing member is identified by freezing the store at each point: on the STORE AS IT STANDS WHEN PHASE 6 RUNS (`/tmp/bbk1/.bb9`, killed between the batteries) `checkImportResolution` → `error, "2157 of 2157 imports do NOT resolve (0%)"`, while after phase 8 on the identical store (`/tmp/bbk1/.bbB`) the same call → `ok, "1445 of 2157 imports resolve (67%)"`. `checkTaintFlows` (`brain-index-health.ts:1284-1285`) and `checkRelationshipPhaseOutcome` (`:1415`) both moved between the two freezes for the same reason (they publish a percentage derived from the same graph). (c) The same battery also disagrees with the graph it certifies: `checkImportResolution` scores `brain_import` (2,157 rows, 1,445 resolved, **67% ok**) while the graph carries `brain_relationship` `imports` rows 2,140 of which 1,503 are bound (**70%**) and the UNRESOLVED sets differ (637 vs 629 rows). Neither number is wrong alone; the remediation text ("re-runs the import lane") repairs only the first, so a user whose graph is short 629 import edges is told the imports are fine. | **FIXED** (W20 family) — the graph/health summary paths no longer restate a count from a different list; the engine publishes its own totals. | — |
| R6 | **A `SIGKILL` inside the derived phases leaves a store that certifies `status: complete` AND scores `Taint Flow Population: ok`, reporting a taint pass that never executed as "found nothing to derive here".** The taint check decides the producer failed by RATIO, not by outcome: `producerFailed = unresolvedRatio > 0.6` (`brain-index-health.ts:1284`), `status = flows === 0 && producerFailed ? "error" : "ok"` (`:1285`). A kill that stops the run part-way through resolution leaves the graph at an intermediate ratio — `39%` here — which is *below* the 0.6 cutoff, so an empty taint table and a dead producer both read as `ok`. Nothing else records that the phase did not run: `brain_project_meta` carries `last_cross_language_phase` and `last_embed_outcome` but **no** taint or relationship outcome key, and `brain_index_status.status` is `complete`. | `/tmp/bbk1/.bb9`: `bb index --skip-post-processing` (528 bound), then `bb index --post` killed with `-9` 8 s in. Store at that instant: **58,026 of 95,516** bound, `integrity_check` `ok`, `foreign_key_check` **0 rows**, `brain_taint_flow` **0** rows. `runIndexHealthCheck` on it: `Relationship Phase Outcome: ok (39% unresolved)` / `Taint Flow Population: ok ("the taint pass found nothing to derive here")` / `Import Resolution: error`. The clean full run of the same corpus settles at **31,279** bound, so the crashed store holds **2.1×** the legitimate target count and is graded `ok` on the two checks that would have caught it. Recovery: `bb index --post` → **31,279** (exact convergence), which proves the state is wrong and repairable — and nothing tells a user it needs repairing. | **FIXED** (caa332f8a) — the status write happened BEFORE the derived phases, so a SIGKILL left `complete` with a taint pass scored `ok` that never ran; and a no-op run promoted `partial`→`complete`. Post-parse status is now honestly `partial`; the no-op path preserves the stored status instead of asserting. | — |
| R7 | **`bb_health`'s import-resolution check and the relationship phase run on different data and disagree by 25 points in the same report.** `checkImportResolution` reads `brain_import.resolved_symbol_id` (`brain-index-health.ts:1449-1455`) while the relationship phase writes `brain_relationship.target_symbol_id`; the two are updated by different passes at different times (`resolveImportTargets` for the former, the name strategies for the latter), so a single `bb_health` answer can say "1,445 of 2,157 imports resolve (67%, ok)" while the graph it is certifying has 629 of 2,140 `imports` edges unbound. | Same store, same instant (`/tmp/bbk1/.bb7`): `brain_import` rows **2,157**, `resolved_symbol_id IS NOT NULL` **1,445** → check reads **67% / ok**; `brain_relationship` `imports` rows **2,140**, `target_symbol_id IS NOT NULL` **1,503** → **70%**; and the *unresolved* set is different in the two tables (629 vs 637). Neither number is wrong in isolation; the check's remediation text ("re-runs the import lane") repairs only the first. | **FIXED** — both measurements named, gap stated. | — |
| R8 | **`layer` — the input to `layerFlow`, to gravity's 2.0 / 1.5 / 0.5 multipliers, and to the `test→x` flow census — is assigned by a case-folded SUBSTRING match on `test`, so ordinary source files whose path merely contains those four letters are classified as tests.** `pathLower.includes("test") \|\| pathLower.includes("spec")` (`parallel-indexer.ts:4750`). There is no config, no test-directory rule, and no file-type gate on this branch (`isTestFileCandidate`, the canonical predicate, is applied elsewhere and does not touch `layer`). `spec`, `inspect`, `manifest`, `latest`, `prospect` all match. | Fixture `/tmp/bbk3` (4 files, 1 symbol each, `bb index --no-setup`): `src/latest.ts` → `layer='test'`, `gravity_score 3.25`; `src/inspection.ts` → `layer='test'`, `gravity 3.25`; `src/manifest.ts` and `src/real.ts` → `layer='core'`, `gravity 13`. Three of four files carry a symbol named `*Thing` with identical complexity, so `gravity` 3.25 vs 13 is the ×0.5 test multiplier plus the ×2.0 core multiplier alone. On this repository's own 320-file `src/` tree the branch puts **300** symbols in `test`, and every one of them is production code: `src/intelligence/testing/test-intel.ts` (77), `src/intelligence/security/rebuild/spec-types.ts` (70), `src/intelligence/testing/quality.ts` (65), `src/intelligence/testing/suggestions.ts` (24), `src/ast/swift-declaration-spec.ts` (9), `src/ast/test-classification.ts` (8) — the last being the module that DEFINES the canonical test predicate. **No file under `src/` is a test file** (the suite lives in `test/`), so all 300 carry a ×0.5 gravity multiplier and a `test→x` `layerFlow` they do not earn. | **FIXED** - see Evidence | — |
| R9 | **`gravity_score` is a raw inbound-edge count, so the highest-gravity symbols are the type declarations the analyzer mentions most and the 1,060-complexity analyzer is outranked by a one-line interface.** `calculateGravityScores` (`parallel-indexer.ts:117-160`) is exactly: `g = complexity × (visibility='public' ? 1.5 : 1.0)`, then `g += COUNT(inbound rows) × 5.0`, then `g ×= 2.0 if layer='core'`, `× 1.5 if 'service'/'db'`, `× 0.5 if 'test'`. The fan-in term is unbounded and counts **every** relationship type, including `uses`/`references`/`exports`, so a symbol that is merely *mentioned* often beats one that is structurally central. | 320-file index: top 5 by `gravity_score` = `UniversalSymbol` (complexity **1**, gravity **6,803**, in-degree 680), `UniversalRelationship` (1 / 3,253 / 325), `analyze` (1,060 / 3,190), `ParseResult` (1 / 2,343), `analyze` (796 / 2,398) — the one-line interface outranks the 1,060-complexity analyzer **2.1×**, and its 680 inbound rows are `1 contains + 2 exports + 677 uses/references`, i.e. **zero `calls`**. The highest-call-count symbol, `text` (121 inbound, **120** of them `calls`, complexity low), does not appear in the top 12. `SELECT name, complexity, gravity_score … ORDER BY gravity_score DESC` and the per-target edge-mix breakdown are both reproducible with the queries in the task's method note. | **FIXED** (three parts): gravity check added; false-positive guard when corpus max complexity <= 2; both import numbers named (R7). | — |
| R10 | **The per-strategy resolution split exists only behind a flag `bb index --help` does not list, and the documented environment switch for it is inert — so the numbers in R1 are not obtainable from a documented production run.** `log.debug("relationship resolution completed", { resolvedByQualifiedExact, resolvedByUniqueName, resolvedByDottedSuffix, resolvedByOwnFilePreference, resolvedByLeafFallback })` (`parallel-indexer.ts:7226-7234`) is the only place the split is computed, and it is emitted at `DEBUG`. `bb index --verbose` **does** emit it — **1** `relationship resolution completed` line and 9 `DEBUG` lines in `/tmp/bbk1/verbose.log` — but `bb index --help` lists **0** occurrences of `verbose`, so the only working switch is undiscoverable from the command that owns it. Meanwhile `BB_LOG_LEVEL=DEBUG`, which `docs/m40/PLAN.md:185` records as where quiet/log control "lives" and which `src/util/log.ts:33-41` reads at module load, is **ignored on this path**: `BB_DATA_DIR=… BB_LOG_LEVEL=DEBUG bb index …` → **0** `DEBUG` lines and **0** resolution-split lines (`/tmp/bbk1/loglvl.log`), because the CLI `preAction` hook re-derives the level from `--verbose`/`--quiet` alone (`src/cli/index.ts:1189-1197`) and the index path never consults the environment value. Consequence measured on the default run: the only evidence a normal `bb index` prints is `✓ resolved in 25383ms [plan=linear largest-intermediate=51825]` — one aggregate covering nine strategies, which is why R1 was not already known. | Measured in the R3 / R8 / R10 table below: `BB_LOG_LEVEL=DEBUG bb index` → **2** DEBUG lines (the earlier "0 lines, env inert" reading was wrong), and `bb index --verbose` emits the per-strategy resolution split — but the switch is declared on the root `program`, not on the `index` command, so `bb index --help` still does not list it (recorded as R10-EXTRA). | **FIXED** - see Evidence | — |

**Measured-sound on this pass (recorded so the fix budget does not go here):**

- **Incremental idempotence of the derived phases is real.** Two consecutive `bb index --post` over the
  same corpus left all 95,516 edge rows byte-identical (a third run diffed **0 lines** on a
  `(id, target_symbol_id, confidence, metadata)` dump); `json_extract(metadata,'$.inferredAt')` did
  **not** advance, so the no-op filter (`sameMetadata`) is doing its job and F1's frozen timestamp is a
  property of the *full* index, not of the post pass.
- **`is_cross_file` has no contradictions** on a settled store: rows whose target is in another file but
  `is_cross_file = 0` → **0**; rows same-file but flagged 1 → **0** (31,279 resolved rows checked).
- **`frequency` agrees with the live in-degree on every row it is written for** (0 of 31,279 mismatches),
  which is the correctness half of K2/K3 — the value is right, its *distribution* is the defect.
- **Crash durability of the store itself is good**: after two `SIGKILL`s (mid-parse and mid-derive)
  `PRAGMA integrity_check` = `ok`, `foreign_key_check` = **0 rows**, dangling sources **0**, dangling
  targets **0**, embeddings whose symbol is gone **0**, and the orphaned `.index.lock` is reclaimed by
  the next run (its `startTicks` identity check is Linux `/proc`-based and worked here).


| R11 | **Deleting a file leaves its embeddings behind as orphans.** The stale-file purge (`parallel-indexer.ts:1248-1300`) deletes taints, security flows, relationships, symbols, imports and the file row — but not `brain_semantic_embedding`. `deleteFileEmbeddings` already exists at `:4365` for exactly this question and the `--file` path uses it at `:4676`; the purge never adopted it, so every deleted file strands its vectors. | **FIXED (lead)** — reproduced on a 2-file fixture: delete one file, reindex → `symbols 2 → 1`, `embeddings stayed 2`, **1 orphan** addressing a nonexistent symbol id. After the fix: `symbols 1 / embeddings 1 / orphans 0`. Damage is silent because every reader joins through `brain_symbol`, so the rows are invisible except as inflated coverage: `bb_health`'s embedding metric counts vectors no answer can use. | **FIXED** | **—** — a stretch to cite RQ-1 (removing `local-word-vectors-v3`) or RQ-3 (cross-language); this is stale-vector hygiene after a file delete, found by the hunter, not an owner request. |

| R12 | **A `calls` edge binds cross-file to another file's import BINDING.** Import bindings are stored as `symbol_type='constant'` symbols (`readFileSync`, `join`, `existsSync`, …) owned by the IMPORTING file. The name resolver treats them as ordinary global candidates, so a call in file A binds to the binding symbol that file B created for its own import. |Measured on the code-only index (after the R3 fix and full reindex): **11,807 of the 11,995 `calls` edges bound to a `constant` are cross-file**, i.e. only 188 are same-file. Sample: `compilerNames()` in `script/measure-m11-typescript-javascript.ts` → `readFileSync` in `script/a3-relationship-enrichment/verify-enrichment-integrity.ts`; same for `main()`, `verifyDistDir()`. Top bound names are all Node builtins (`readFileSync` 4,955, `writeFileSync` 3,305, `join` 2,199, `existsSync` 1,997, `execFileSync` 1,991) — the L-1 defect class, now on the calls lane rather than the imports lane. This is the residual that keeps `calls` at 20.1% while it removes 241k false bindings; it is a precision defect, not a recall one. \| **FIXED (lead)** — the analyzer already proves these edges are external: they carry `importedBinding: {specifier:"fs", binding:"readdirSync"}`. Nothing read it — not the resolver, not the gate. Added to the P0-2 external-claim gate, scoped to NON-relative specifiers so a legitimate local import keeps its binding. Measured: cross-file `importedBinding` edges **13,179 → 0**; the 14 rows still bound are exactly the relative specifiers (`./language-extensions.ts`, `../src/cart.js`, `../../../../src/util/project-id.ts`), so the gate is surgical rather than a blanket refusal. `calls` bound to a cross-file constant fell **11,807 → 1,398**. Total refused 61,439 of 61,453.| **FIXED** | RQ-3 |

| R13 | **A poisoned head blocks the entire embedding backfill, and the failure is misreported as a provider outage.** `reconcileEmbeddingModel` counts a batch as "stalled" when `backgroundEmbedMetrics.embedded` does not move, and aborts after two consecutive stalls. A batch in which the provider refuses EVERY item by content-safety screening (HTTP 422) converts zero, so it scores as a stall — but a refusal is a settled per-item verdict, not an outage, and the items past it are perfectly embeddable. | **FIXED (lead)** — measured on this repository's own index: the 39,671 missing symbols ordered by rowid have a refused cluster of exactly **588 at the head** (probe: 40/40 refused at the head, **0/40** at each of three later regions, and the first embeddable row at index 588). The pass spent both stall budget on those 588 and stopped, abandoning 39,083 embeddable symbols behind them; because a refusal is never recorded, every run restarted at the same head and gave up in the same place. The message said "stopped early after repeated provider failures" while the provider was healthy throughout (HTTP 200 elsewhere, 0 OOM, 0 429). Fix: advance the cursor on ANY durable outcome (vector OR recorded refusal) and reserve `stalled` for a batch producing neither — the actual outage signature — plus a `stopReason` field so the CLI can say which. Verified: a run after the fix converted **182,608 → 187,305** vectors and drove missing **39,671 → 34,987**, and continued to 15,500/39,696 processed instead of aborting at 500. | **FIXED** | **—** — a stretch to cite RQ-1 (remove `local-word-vectors-v3`); this is a poisoned head blocking the nemotron backfill, found by the hunter, not an owner request. |

| R14 | **`bb health` announces that semantic search is unavailable precisely when it is working.** The `EMBEDDINGS_BACKFILL_PENDING` wording chose its sentence with `compareModel && compareModel !== configuredModel ? "falls back to X" : "no populated dense space is usable"`. The else branch therefore catches the HEALTHY case — the read path comparing in the configured space itself — and reports it as a total failure. | **FIXED (lead)** — measured at 99.67% configured coverage (220,882/221,610): `bb health` printed "no populated dense space is usable — semantic answers are declared unavailable", while `bb_ask` on the same index answered with similarity-scored matches from the configured 4096-dim space. The residual gap is separately true and now stated as such: `pendingBackfill` is exactly `configuredEntities < symbolCount`, so the 728 permanently REFUSED symbols (R13 — content-safety, not an outage) keep it true forever. The message now distinguishes three cases and says the space IS live with 728 symbols holding no vector. | **FIXED** | RQ-2 |

| P1/P2 | **The C/C++ transitive header chain was unreachable, which silently deleted the product's cross-language backbone.** Two independent places required a paragraph of direct evidence that `#include` does not provide. (P1) `cross-language-evidence`'s `import-path` mechanism demanded the source file's OWN include row name the target file. (P2) `macro-include-binding` resolved includes only by project path, refusing a bare basename. But a C++ translation unit almost never includes the header that defines the macro it calls — it includes `precomp.h`, which includes the header, and `#include "precomp.h"` is a BASENAME the compiler resolves with `-I`, which the index does not store. | **FIXED (lead)** — measured on the aspnetcore corpus (11,875 files): of 941 settled cross-language edges, only **14** were named by a direct include of the source file, and only **409 of 36,152** stored includes were bare basenames that are project-unique. Both rules therefore collapsed the backbone. Added `include-chain` as a DECLARED mechanism (breadth-first over stored include rows, depth ≤8, file-bounded) and basename (`-I`) resolution to both the evidence walk and the macro binding walk, exploring every candidate so the existing `first-order` tier declares the ambiguity instead of a silent preference hiding it. Verified: cross-language edges **174 → 905**, cpp→c resolved calls **225 → 924** against a 932 baseline, `DBGERROR_HR` restored to exactly **722** (baseline 722), `bridge_mechanism` populated on every row. Precision re-verified against source at the stored lines (`iisca.cpp:2882` → `DBGERROR_HR(hr);`, `secutils.cpp:1094` → `DBGERROR_HR( hr );`, definition `dbgutil.h:96`). The negative control is decisive: basename-chain reachability recovers 889/941 (94.5%) of real edges against **0/400** random different-language file pairs, so a name coincidence cannot produce the split. | **FIXED** | **—** — a stretch to cite RQ-3: this row is the backfill cursor not advancing past a poisoned head, not language-pair reach; found by the hunter, not an owner request. |

| B5 | **The benchmark's manual block described a bb that no longer existed, and its drift gate structurally could not see it.** `docs/data/public-tools.json` pinned `packageVersion: 0.2.2`; `package.json` has been `0.2.4` since 2026-11-29. `manual-block.ts` renders every arm-B/C/D prompt from that JSON, so every measured agent was told it was driving bb 0.2.2. The gate compares the committed block against a render of the SAME JSON — both sides derive from one input, so when the input went stale the gate compared stale against stale and printed "unchanged" for five days, including the window the published agent-utility result was measured in. | **FIXED (lead)** — regenerated the artifact (`verify-tool-docs.ts --write`, one-line version diff) and re-froze the block (one-line diff). Added a STALE SOURCE check that reads `package.json` and refuses when the version rendered into the block differs from the version the repo actually is, naming the remedy (regenerate the tool artifact FIRST — re-rendering alone reproduces the stale text from the stale JSON). Verified to discriminate: restoring `0.2.2` in the JSON makes the gate print STALE SOURCE and name both versions; restoring returns "unchanged". | **FIXED** | — |

### R3 / R8 / R10 - what the lead fixed, with measurement

Three of reviewer-1's ten items were cheap, high-leverage and independent of the
unfinished resolution pass, so they are fixed in this change set rather than queued.
Each was re-measured on a purpose-built `/tmp/r3fix` fixture after `npm run build`:

| id | before | after | how verified | request |
|---|---|---|---|---|
| R3 | `node:fs:readFileSync` **bound** to a project-local `readFileSync`; 0 of 12,556 stdlib-shaped rows carried any external marker | binds to **nothing**; carries `isStdlib=true isExternalTarget=true` | fixture import inspected in `brain_relationship` before/after | — |
| R8 | `src/latest.ts`, `src/inspection.ts` -> `layer=test` | `layer=core` | `SELECT layer` on the fixture symbols | — |
| R10 | `BB_LOG_LEVEL=DEBUG bb index` -> **0** DEBUG lines (env inert; only integers worked) | **2** DEBUG lines, matching `--verbose`; `BB_LOG_LEVEL=1` still works | counted DEBUG lines in each invocation | — |

R1, R2, R4, R5, R6, R7, R9 remain OPEN and are deliberately NOT fixed here:
R1/R2/R9 change ranking and gravity semantics and need the C7 measurement first;
R4/R5/R6/R7 require a per-phase outcome record (the same gap recorded for taint and
relationships), which is a schema addition rather than a patch.

## Wave 5 — index, database, analyzer, engine, documentation and gate findings

Wave 5 ran ten review lanes against the index writer, the store, the analyzers,
the semantic engine, the tool surfaces, the documentation and the gate chains.
Every row below was re-measured by the lead against the live read-only store or
against `src/` before it was written here; a lane's number that the lead could not
reproduce is not in this table. Rows are marked FIXED only where a number moved.

The store at the time of measurement: 7,390 files · 215,849 symbols · 774,967
edges · 33,000 imports · 22,197 external imports · 526,705 enriched rows.

| id | defect | evidence | status | request |
|---|---|---|---|---|
| DB-T1 | **`brain_symbol.is_override` / `is_getter` / `is_setter` were declared in the DDL, published by the analyzers, carried across the worker hop, and stored NULL on every row.** Two hops dropped the value: the INSERT named 31 of the table's 34 columns and omitted exactly these three, and the worker's symbol mapper never forwarded them to the record the store reads. | Before: all three NULL on **215,849 / 215,849** rows while `is_async`/`is_static`/`is_abstract` — bound from top-level fields in the SAME statement — were populated on **215,849** each. After, on fixtures indexed twice through `src/`: typescript `class Child extends Base { override toString() }` → `toString method is_override=1`; dart `String get name => _name; set name(v)` → `name property is_getter=1` and `name property is_setter=1`. Absent and `false` stay NULL. | **FIXED** (`27590ec10`) — the INSERT now names 34 columns with 34 placeholders and the mapper reads both the top-level and the `metadata` seam, because the analyzers disagree about which one they publish. The prose at `pool-worker.ts` that asserted the INSERT already named these columns was false and is corrected in place. | RQ-5, RQ-7 |
| DB-T3 | **436 `brain_import.resolved_symbol_id` rows point at symbol ids that do not exist.** The resolver stamped a line-ordinal snapshot that the symbol has since moved off, and the guarded `UPDATE … WHERE resolved_symbol_id IS NULL` never revisits them. | Live store: **436** rows across **25** distinct ids name a symbol not in the table, while the symbols are present at a MOVED LINE (`parallel-indexer.ts:8438` -> `:8471`, `health-provider.ts:1817` -> `:1923`). Cause: `UPDATE brain_import SET resolved_symbol_id = ? ... AND resolved_symbol_id IS NULL` — the first resolution was final, so a row whose target shifted could never be corrected even though the resolver re-resolves every row each run. Minimal reproduction, A/B on the identical scenario, **two runs per side**: export `helper` at line 1 with a consumer importing it, then add three lines above it and reindex -> OLD guard dangles **1, 1**; NEW guard dangles **0, 0**, with the import re-resolved to `helper:4`. | **FIXED** (`aebb8a52c`) — guard is now `IS NOT ?`, so a steady state still writes nothing but a drift is corrected. The **436 live rows are not yet repaired**: that needs a full reindex, which has not been run. The count should fall to zero when it is. | RQ-5 |
| DB-T7 | **`brain_project_health.dependency_metrics` is a constant, not a measurement.** It is written as the literal `{"total":216173,"external":0}` while the same database holds 22,197 external imports. | `project-health.ts:157` wrote the literal `external: 0`. Before: live store `{"total":216173,"external":0}` against **22,197** real external imports. After (`a7faa7583`), on a fixture importing `node:fs`, `node:path` and one local module, **two identical runs each**: store holds **2** external imports and `dependency_metrics` reads `{"total":2,"external":2}` — previously `{"total":2,"external":0}`. Counted from `brain_import WHERE is_external=1`, scoped to the project; `total` is unchanged. | **FIXED** (`a7faa7583`) — the writer now measures. The live project's stored row keeps the old constant until its next health computation; the writer is what was defective. A hardcoded zero is indistinguishable from a measured zero, which is why G11 passed this field on a non-null check. | RQ-5 |
| DB-T8 | **Two indexes on `brain_symbol` are byte-identical, and `verify-schema.ts` omits the surviving name.** `brain_sym_proj_type_idx` and `brain_symbol_type_cover_idx` are both `ON brain_symbol(project_id, symbol_type)`. | `dbstat`: **13,590,528** bytes each — 13.6 MB stored twice. Both `CREATE INDEX` statements compare equal in `sqlite_master`. | **FIXED** (`8eef27211`) — the duplicate CREATE is gone and the migration guard now drops the orphan from existing stores. Proven on a fresh store: `brain_sym_proj_type_idx` present, `brain_symbol_type_cover_idx` absent, no loss of access path because the two were identical. | RQ-5 |
| DB-T9 | **`brain_query_cache` is still created with three indexes although the feature is documented as REMOVED, and no `DROP TABLE` for it exists anywhere in `src/`.** | A fresh store creates **24** tables and `brain_query_cache` is not one of them; `grep -rn "CREATE TABLE.*brain_query_cache" src/` returns 0. The table on the live store is a legacy object predating its removal at `schema-ddl.ts:167`; its three indexes live on only because no migration drops them (`grep -rn "DROP TABLE IF EXISTS" src/brain/schema-ddl.ts` returns 0). Live table holds **0** rows. | **RE-MEASURED — not a live defect; the residuals are dead objects on old stores.** Nothing creates the table, so no new store carries it. What is real is narrower: an existing store keeps 3 indexes over an empty table, and two code paths still list the name as if it were live (`parallel-indexer.ts:10152` wipe list, `project-registry.ts:404` re-key list) — no-ops that read as if the table exists. | RQ-5 |
| DB-T10 | **`brain_index_status` certifies counts that the tables no longer hold, and a `Math.max` high-water mark means the gap can only grow.** The status row is what `verdict` reads. | **RESOLVED BY MEASUREMENT — the full reindex settled it.** The writer now counts the store (`90cfce0b9`), and after a full `index --force` of 7,477 files (59m, exit 0) the status row reads **7,477 / 222,136 / 788,832**, byte-identical to the table counts — before the reindex it read 7,405 / 216,173 / 785,160 against an actual 7,390 / 215,849 / 774,967 (+15 / +324 / **+10,193**). The overstatement is **gone**, not merely unchanged. The nine fixtures that failed to reproduce it were the reason the fix could not be claimed then; the live reindex is the measurement that distinguishes it. | **FIXED** (`90cfce0b9`) and **verified on the live corpus after a full reindex**: status row == store on all three counts. The writer no longer takes its numbers from a run tally that later phases (`purgeDeletedFiles`) invalidate. | RQ-5, RQ-7 |
| DB-T11 | **The derived-phase run history appends every run twice.** | Before: `brain_index_status.performance_stats` held **10** entries with only **6** distinct `generatedAt` stamps — four timestamps appearing exactly twice. Cause: one `bb index` calls `updateIndexStatus` twice and both calls carry the same run record, which was appended unconditionally. After: verified on four direct cases (one run written twice collapses to 1; two distinct runs stay 2; a pre-existing `[a,a,b]` reduces to `[a,b]`; a re-persist updates rather than duplicates) and end to end on a scratch store, which records one entry per run with no repeated stamp. | **FIXED** (`b2bb14fc7`) — deduped on `(generatedAt, mode)`, the run's identity, keeping prior order with the latest write winning. Same rule the A4 note beside it already applied to `indexing_errors`. | RQ-5 |
| DB-T12 | **`brain_symbol_content_fts_meta` is empty while the FTS index itself holds 215,525 rows, so the readiness marker cannot answer whether the content index was built.** | Fresh store, 2 symbols: `brain_symbol_content_fts` **2** rows and `brain_symbol_content_fts_meta` **1** row — `(project, 2, maxUpdated)` — written by `rebuildContentSearchIndex` after every row is inserted, as `parallel-indexer.ts:10624-10629` says. The live store's empty marker is then explained by the schema itself: three triggers (`bb_content_fts_symbol_insert/update/delete`, `content-search.ts:108-119`) DELETE the marker on any symbol mutation. A `--changed` run writes symbols, so the marker is cleared and never restored, because the bounded incremental pass does not call the rebuild — measured: `grep -c contentFts` over `runBoundedPostProcessing` (11233-11603) returns **0**. | **REFUTED — the empty marker is the design working, not a defect.** The marker is a trust signal: present means the FTS index is current and the query path may use the accelerator, absent means fall back to the complete SQL path. An empty marker after a symbol write is the truthful answer, and `ensureContentFts` reads it exactly that way (`content-search.ts:132-144`). The genuine residual is a performance one, not correctness: on a store last touched by `--changed`, `mode=content` always takes the SQL path until a `--post` rebuild runs. The 324-row FTS/symbol gap on the live store is ledger B1, already filed separately. | RQ-5 |
| IX-T1 | **The owner-resolution pass has two arms that disagree about the enclosure contract.** The containment arm requires `sp.start < start && sp.end >= end`; the by-name arm takes `nameToSymbol.get(_ownerName)` **by name alone**, with no span test, even though `buildStoreableSpans` already carries the spans at the call site. | **ROOT CAUSE FOUND: the typescript analyzer publishes `scope` as the MODULE LEAF NAME.** `fingerprint.ts` declares an interface PROPERTY named `fingerprint` (line 208), and every top-level function in that file carries `scope="fingerprint"`, so the FIRST-WINS bare-name lookup `nameToSymbol.get("fingerprint")` returned that one-line property as the owner of 8 functions and the interface — an owner at 208 owning a function at 25. Renaming the file to `zzz.ts` reproduces it exactly (`scope="zzz"`), proving the source is the basename. Before: **15,293 of 104,842 (14.6%)** owners do not contain their child; **222** have the owner START after the child, collapsing onto **28** owners with common names. A/B on `fingerprint.ts`, **two runs per arm**: OLD owned=21 not-contained=18; NEW owned=3 not-contained=**0**, and the 3 survivors are correct (interface properties owned by their interface). Nested-ownership regression fixture: both arms identical (inner->Outer, other->Outer, top-level unowned). | **FIXED** (`fa6fc6522`) — the fallback branch now requires the parent to cover the child's naming line, matching the branch above it. The **15,293 live rows are not rewritten**; that needs a reindex, which has not been run. The proposed by-span lookup in the original row was the right diagnosis and the wrong scope: the fix belongs at the writer, not a post-hoc rebind. | RQ-5 |
| IX-T2 | **The inverted owner spans form two-node ownership cycles.** | **SAME ROOT CAUSE AS IX-T1.** Of the 12 two-node cycles, 6 are markdown (a heading owns the section that FOLLOWS it, which is the markdown contract) and **6 are the bare-name owner path**: `fingerprint.ts:208 fingerprint <-> CheckoutFingerprint:207`, `lsp/impact.ts:171 impact <-> ImpactResult:153`, `lsp/symbols.ts:274 symbols <-> DocumentSymbolsResponse:273`, `bench/grade.ts:45 grade <-> TaskDef:35`, `analysis/complexity.ts:26 complexity <-> SymRow:22`, `corpus.mts:90 corpus <-> Row:88` — in every one, the FILE STEm is also the name of a property inside the file, so the FIRST-WINS lookup made the property and its container own each other. After `fa6fc6522`, indexing `impact.ts` + `symbols.ts` + `complexity.ts` together: **0** two-node cycles and **0** non-contained owners (previously 3 cycles among those files). | **FIXED** (`fa6fc6522`, same change as IX-T1) — the containment test on the bare-name fallback removes both halves. The **6 markdown cycles are legitimate** (heading owns the following section) and are not claimed as fixed; the live store still shows all 12 until a reindex. | RQ-5 |
| IX-T4 | **`boundSourceText`'s 4,000-character cap is a raw `slice`, so the cut lands mid-token and carries no truncation marker.** | Hard `text.slice(0, 4000)` in `boundSourceText`. Before: **2,386** bodies at exactly 4,000 chars, of which **1,562 (65.5%)** end mid-token and **536** at a real delimiter — a mid-token cut indexes a fragment like `getUnifiedHeal` as a token, so a query for it matches a symbol that never contained it. After (`119362740`), A/B on the identical fixture: OLD stores 4,000 chars ending `"+ a"` (mid-token); NEW stores 3,999 ending `"+ "`. Edge case verified: a body that is one 6,000-char token stores **2,000** chars, not zero — the half-budget floor stops the back-off from collapsing a minified body. | **FIXED** (`119362740`) — the cut backs off to whitespace with a floor at half the budget. The cap itself is kept, because its own doc block records the measurement justifying it. The **1,562 live rows are not rewritten**: that needs a reindex, which has not been run. | RQ-5 |
| AN-T1 | **`brain_symbol.scope_kind` stores a scope NAME, not a scope KIND.** The only statement of the legal vocabulary is a Drizzle comment — there is no CHECK constraint and no TypeScript union — so the writer binds `symbol.scope` into it unchecked. | **CORRECTED MECHANISM — the column is right, the DECLARATION was wrong.** Measured: **210,056** non-NULL rows, only **317 (0.2%)** in the documented vocabulary, **47,882 (22.8%)** dotted paths, **161,857 (77.1%)** identifiers or headings. The analyzers publish the enclosing scope's NAME (`engine.ts:488` says exactly that: `scope?: string // Class/namespace/module scope`), and `graph.ts:529` surfaces it as `metadata.scope` — reader and writer agree; only the DDL comment (`brain.sql.ts:86`) claimed a closed enum of four words. Sampled rows prove the shape: a symbol inside a markdown section carries the section HEADING as its scope. | **FIXED** (`92141cbda`) — declaration corrected to state that this is a name, with the measured distribution recorded. **No CHECK constraint added**, and that is deliberate: an enum constraint over a free-form owner name would reject 77% of legitimate writes. The original proposal to constrain the column was the wrong fix; the measurement is why. | RQ-5 |
| AN-T4 | **C# modifier flags are computed inside `metadata`, where the top-level reader cannot see them.** | The language halves disagree about WHERE they publish: java emits `isStatic`/`isAbstract` top-level (`:1330`, `:1638`) and typescript emits `isStatic` top-level, while csharp emits BOTH only inside `metadata` (`:2266-2272`). The worker mapper read only the top-level field. Before: csharp `is_static=1` on **0 of 81**, `is_abstract=1` on **0 of 81**; java control **19** and **1** of 82. After (`eaccfe602`), on a C# fixture, two runs each: `Helper` static=**1**, abstract base `Run` abstract=**1**, derived `Run` override=**1** — all previously absent. Java control unchanged (`B` abstract=1, `helper` static=1, `n` static=1). | **FIXED** (`eaccfe602`) — the forward reads the top-level field with `metadata` as fallback, so a top-level value still wins and no working language changed behaviour. Same seam class as DB-T1, one field over, in the same mapper. | RQ-5 |
| EN-T1 | **`inferredAt` is stamped with the PASS clock, not the declared input clock, so the field's staleness signal is inverted.** `computed.inputVersions.stamp` reads a key that map never receives — `stamp` is a top-level field of the enrichment record while `inputVersions` holds only `layer`/`criticality`/`frequency`, so `?? now` always fires. `tsc` is silent because `inputVersions` is typed `Record<string, string | number>`, whose index signature makes the read legal and the fallback the only branch ever taken. | `stamp` is a SIBLING of `inputVersions` on the type (`:446-449`), never a key inside it; the lookup was always `undefined` so `?? now` fired on every row. Before: `inputVersions` carried a `stamp` key on **0 of 526,705** rows and `inferredAt` was later than the source symbol's own `time_updated` on **526,705 of 526,705 (100.00%)**, zero earlier or equal. After, on a fresh 2-symbol fixture: **inferredAt > source = 0**, both rows `equal=True` — the stamp IS the input's clock. Moving the file mtime backwards and re-running the derived phases leaves `inferredAt` equal to `time_updated` instead of jumping to the pass time. `tsc` cannot see this: `Record<string, string \| number>` makes any key legal. | **FIXED** (`0c0edcb46`) — reads `computed.stamp`. This is the defect F1 recorded; F1 was closed earlier on the strength of the stamp being FROZEN, not of it being read from the right field. The original counterfactual still stands: a correct stamp flags **298 of 526,689** rows STALE that the pass-clock version declared fresh. | RQ-5 |
| EN-T3 | **`role` is asserted on unresolved targets, contradicting the row's own context.** | **DOES NOT REPRODUCE.** Re-measured on the live store: **371,073** role-bearing rows carry a `context`, only **6** do not (0.00%); on the exact population the original claim named — unresolved targets — **279,986** role-bearing rows have **3** without context (0.00%), not 99.42% and not 100.00%. The original measurement used a predicate that did not select this population. `inferContext` (`:1230-1330`) returns `undefined` only for an empty relationship type or when the sentence has no parts; it is built from stored facts for resolved and unresolved targets alike. Sampled unresolved rows read e.g. "uses of an unresolved external name, bound by r1-qualified-name, consumer role" — the sentence names the unresolved external and the binding mechanism, so the role does not contradict it. | **REFUTED — the claimed contradiction is absent.** The role and the context agree: both state the target is unresolved, and the context names why. No fix is warranted; the earlier 99.42% / 100.00% figures were produced by a query that did not select this population. | RQ-5 |
| EN-T5 | **`UNCLASSIFIED_LAYER` and `LAYER_RANK` have no readers.** | Both constants are read by **nothing**: 5 repository-wide matches each, and all 5 are the declaration in a worktree copy of the same file. Their doc comments describe a classifier that does not exist — `UNCLASSIFIED_LAYER` promised "never silently folded into `core`" while `layerFlow` (`:612`) writes `UNRESOLVED_TARGET` for an unresolved target and defaults the source side to `core`; measured over 200,000 stored rows: `unresolved` **86,840**, `core` **34,764**, `db` **78**, `unclassified` **0**. `LAYER_RANK` claimed a rank comparison that appears nowhere in the file. After removal (`280fff31f`): `tsc` clean and a fresh 2-symbol index still writes both `layerFlow` and `inferredAt`, so the pass is untouched. | **FIXED** (`280fff31f`) — both removed and replaced by a tombstone recording the measured distribution, so they are not re-added. The comment was worse than dead code: it promised a guarantee that made the current core-fold look verified. | RQ-5 |
| E-T1 | **`probeEmbeddingDiagnosis` can never send an API key, so its auth verdict is a self-fulfilling false negative — and it reads the wrong key even if the first bug is fixed.** `readApiKeyForProbe` guards on `layer.source.startsWith("env:")`, but every `source` string is built as `` `url ${…} · model ${…} · key ${…}` `` and therefore begins with `url `. The guard is false for every layer, the function returns `""`, and the probe is sent keyless; the advice printed is "the provider rejected the API key". Separately, the body returns `BB_EMBEDDING_API_KEY` for **every** layer including the fallback tier, whose own variable `BB_EMBEDDING_FALLBACK_API_KEY` is never read here. | Against a local mock provider that records the header it receives: **before** the mock saw `[{"auth":null,"path":"/v1/embeddings"}]` and `probe.ok=false status=401 kind=auth`; **after** it saw `[{"auth":"Bearer PRIMARY-KEY-123","path":"/v1/embeddings"}]` and `probe.ok=true`. The two variables also resolve independently — `BB_EMBEDDING_API_KEY` -> PRIMARY, `BB_EMBEDDING_FALLBACK_API_KEY` -> FALLBACK — where the old body returned PRIMARY for both. | **FIXED** (`f64248b83`) — the guard reads the `key` segment of `source` instead of the whole string, so the segment names the variable to read; the fallback tier now gets its own key. Probe still has 0 callers in `src/`, so nothing a user sees changes yet. | RQ-5 |
| E-T2 | **`VECTOR_SCAN_CAP` is parsed with `Number()` and never validated, so a malformed value reaches SQL as a `LIMIT`.** | The cap is bound as a SQL `LIMIT ?` (`semantic-search.ts:449`), so the two bad inputs are destructive, not cosmetic: `abc` -> `NaN` -> `datatype mismatch` raised out of `bb_ask` naming neither the variable nor the file; `-5` -> `LIMIT -5`, which SQLite reads as "no limit", making the scan unbounded over **214,192** rows instead of 20,000. The sibling `resolveEmbeddingWaitMs` in the same file already clamps against `EMBEDDING_WAIT_HARD_MAX_MS`, which identifies this as an omission. After: unset->20000, `abc`->20000, `-5`->20000, `0`->20000, `500`->500, `99999999`->200000, `12.7`->12. | **FIXED** (`0cf6f3ac9`) — `resolveVectorScanCap` accepts a finite value of at least 1, floors it, caps it at a new `VECTOR_SCAN_HARD_MAX` (200,000), and falls back to the 20,000 default otherwise; `VECTOR_SCAN_CAP` is that resolver applied to `process.env`, so existing readers are unchanged. | RQ-5 |
| GT-N1 | **The gate census scans 115 of 742 verifier files and prints PASS.** `gate_lint`'s `scanLaneScripts` walks only the 11 hardcoded registry lanes, and its `runsChecks` test is `/\bcheck\(/`, which does not match `h.ck(`/`nk(` — so gates written in the harness style are classified as libraries and skipped. | **CORRECTED MECHANISM.** The original row said the census "prints PASS" and gave 115 of 742 — both wrong. `verify-lint` exits **1** with 156 findings, and the registry has 57 lane directories, not 742 files. What is real: `scanLaneScripts` walks only the 11 registry lanes, so **132** gate-shaped files are visible to G1-G8 and **459** are not, across **11 of 57** lane directories. Widening the lane list does not add files, it swaps audits: with all 57 lanes, gateCount **120 -> 573** and failures **156 -> 2796**. Before this fix nothing in `LintReport` or in the printed verdict stated the boundary. After (`bd139b406`), verified twice: `census scope: 11 lane(s) scanned, 46 NOT scanned; 132 gate-shaped file(s) visible, 459 outside the census` plus the explicit lane list, and an independent recount agrees exactly on 132 and 459. gateCount, recordCount and failures are unchanged (120 / 251 / 156), so no verdict moved. | **FIXED** (`bd139b406`) — the scope is now a declared field on `LintReport` and printed ahead of every verdict. **The 2796 findings the full census surfaces remain open and are not claimed fixed**: repairing them is its own campaign, now measurable for the first time. | RQ-5, RQ-7 |
| GT-N2 | **Two gates in no verification tier are deterministically RED.** | Both gates were RED: `EXIT=1` twice each. **All three failures were the GATES' own predicates, not the product.** (a) verify-865 check 3c counted in-degree over every relationship type while the writer groups by `(target, relationship_type)` (`brain-relationship-enrichment.ts:337`) — "row says one_of_2, DB in-degree says one_of_3"; with the type predicate: one_of_2 == one_of_2. (b) checks 1c and 4 asserted over rows the pass cannot reach: the enrichment INNER-joins the source symbol and reports the missed rows as `danglingSources` ("dangling source edges cannot be enriched", measured `danglingSources: 2` of 9), so 2/9 `exports` rows carry no enrichment keys and 4 analyzer key-instances survive the wholesale-write mutant — by design. Both now measure the pass's declared scope. (c) verify-868 check 3 looked for a `references` edge while the analyzer emits the first-class `decorates` kind (`graph.ts:76`), reporting 0/2 reachable against `decorates: [sealed, inject, sealed, inject]`. After: verify-865 **12/12 exit 0**, verify-868 **5/5 exit 0**, twice each. | **FIXED** (`5e48775ae`) — the three predicates corrected. A fourth change was needed inside the fix: `relRows()` never projected `source_symbol_id`, so the first dangling-source filter compared `undefined` and excluded all nine rows; recorded because it is the same defect class. Neither gate is wired into a verification chain — that remains GT-N1. | RQ-5 |
| GT-N7 | **Two gates inside the chain cannot fail: they print `FAIL:` and exit 0.** | Both files end with a bare `await main()`, carry **0** `process.exit` and **0** `process.exitCode` sites, and both call `reset()` between cases — which zeroes the per-case `failed` counter, so a failure cannot survive to the end of the file even if it were checked. A green run today exits 0 with 0 `KNOWN-GAP` lines. Logic reproduction of the exact final block: GREEN -> gateFailures 0 / exit 0; RED (one case fails, a later case passes and resets) -> gateFailures 1 / exit 1, where before the fix both runs exited 0. | **FIXED** (`1acba3f97`) — a `gateFailures` tally that `reset()` does not clear is incremented in `emit()` and converted to `process.exitCode = 1` at the end. Per-case counters and every printed line are unchanged; both gates still exit 0 on the current tree, and `tsc` is clean. | RQ-5 |
| GT-N4 | **The help text still names a check count the battery no longer runs.** | `bb health --help` printed `run the 12-point index integrity check` while the same build reported **19 scored** + 1 informational = 20 checks. Fixed in `src/` (the text now names the battery and defers the count to the run) and verified twice through `src`, but `bin/bb` still prints the old string because `dist/` is stale. | **FIXED in `src/`** — requires `npx tsup` before the shipped artifact agrees. | RQ-5 |
| DR-T1 | **The embeddings documentation tells a reader they can skip setup because a local fallback exists, and that fallback was removed in wave 2.** | **Nine runtime sites and six live doc pages.** Runtime (`154318525`): `embedding-config.ts` x2, `setup-show.ts`, `embedding-setup.ts`, `setup-wizard.ts` x3, the `bb_ask` descriptor — plus a PHANTOM CHAIN LAYER, because `describeEmbeddingSetup()` appended `{ role: "local word vectors", baseURL: "offline" }` unconditionally, so `bb doctor`, `bb setup show` and `health-provider` all reported a layer that cannot serve a query. Docs (`5bcebbe9e`): `docs/indexing/embeddings.md` (the "free/local fallback" section, its 50-dimension 205-word table and the versioned-label rationale), `docs/EMBEDDINGS.md` (the "< 5%, populated local space" planner row that `embedding-spaces.ts` no longer produces), `docs/BB_ASK.md` x6 (floor table, embedding kinds, privacy, retrieval string, latency row), `docs/tools/bb_ask.md`, `docs/data/public-tools.json`, `docs/man/bb.1`. After: keyless `bb setup show` prints "Winner: none — semantic search will answer from keyword search (no vectors)" and "Chain: keyword-only (no key) — fully supported", twice; **2** occurrences of the phrase remain across all seven live surfaces and both are the tombstone statements; the 205-word/50-dimension references are gone; `public-tools.json` still parses. | **FIXED** (`154318525` runtime, `5bcebbe9e` docs) — every live surface now states the real behaviour: keyword search over the local index, no vectors. Historical records under `docs/index-integrity/measurements/`, `docs/benchmarks/` and the bettercap triage evidence were deliberately NOT rewritten, because they describe what was observed then. | RQ-1, RQ-2 |
| R10-EXTRA | **`--verbose` is declared on the root `program`, not on the `index` command that owns it, so `bb index --help` does not list it.** | Exactly **one** `.option("--verbose")` site existed, at `src/cli/index.ts:1245`, which is **89 lines before** `.command("index")` at `:1334`; `bb index --help` printed **0** occurrences of `verbose`. The flag itself worked when spelled — 9 DEBUG lines and 1 `relationship resolution completed` line on a 2-file fixture — so this was purely discoverability. After: `bb index --help` lists `--verbose` (1 occurrence, twice), and a real run still emits the 9 DEBUG + 1 split line. | **FIXED** (`3925717f2`) — the option is now also declared on the index command. Same flag name, so no behavioural change: Commander resolves the global option before the subcommand action. The root declaration stays because `bb health` and other subcommands read the same level. | RQ-5 |
| IX-T5 | fts-delete-orphans | 3 | `contentFtsSchema` created three triggers on `brain_symbol`, and the DELETE one only invalidated the marker: `DELETE FROM ${CONTENT_FTS_META} WHERE project_id = OLD.project_id`. It never removed the symbol's own FTS row, so every deleted symbol left an orphan in `brain_symbol_content_fts`. Measured after the full reindex + purge: **222,136** FTS rows against **217,481** symbols = **4,869** orphans whose symbol no longer exists. They are unreadable only while the marker is absent (absent marker => fall back to the SQL path, by design); the instant anything re-writes the marker before the next rebuild, a content search can return a symbol that was deleted. A/B on an identical 3-symbol fixture: OLD trigger -> FTS=3 symbols=2 **ORPHANS=1**; NEW -> FTS=2 symbols=2 **ORPHANS=0**. The fix also DROPs the trigger before creating it, because `CREATE TRIGGER IF NOT EXISTS` would otherwise leave every existing store on the old body forever. | **FIXED** (this commit) — trigger deletes the FTS row. Verified on a fresh store end-to-end: after deleting a symbol, FTS and symbol counts agree and orphans are 0. The **4,869 existing orphans are cleared by the next `rebuildContentSearchIndex`**, which deletes all rows for the project first. |
| TS-T1 | **A `calls` row whose receiver's type declares the member as a FUNCTION-TYPED PROPERTY is refused by the owner channel's kind filter, whose `calls` set is `{function, method, constructor}`. The member is a `property` symbol, so `membersOf()` filters it out and the row is filed `withdrawn-owner-without-provable-member` — even though the analyzer PROVED the receiver's type and the owner UNIQUELY declares that member with an arrow type.** TypeScript/JavaScript write callable members as properties routinely (`interface Options { comment?: (c: string) => void }`), so this is a spelling of "call a declared method" the language states, not an inference. | Isolated corpus store (`.corpus/vue`, `BB_DATA_DIR` sandboxed, main store untouched): **2,635** TS unresolved referential rows, of which **28** are this shape with a **uniquely-named** owner (the resolver's own precondition) — `owner=HTMLParserOptions` / `leaf=comment` / `return_type='(content: string, start: number, end: number) => void'` is representative; `Component.$emit`, `CodegenState.maybeComponent` are others. A/B with the REAL resolver over a store copy, changing ONLY the `calls` set to include `"property"`: `ownerResolved` **61 -> 93** (delta 32), `notDeclared` **791 -> 759**, and the D1 population goes **29 unresolved -> 0**. Every one of the 29 bound targets was checked: **29/29 belong to the owner the row states, 0 wrong**. | **FIXED (`e7de7d820`)** by the lead, adopting the measured narrowing exactly (`FILTER_KINDS.calls` left unchanged; `membersOf()` admits a `property` only when `return_type` is callable). **Re-measured live after reindex on the isolated `.corpus/vue` store, which is the confirmation the fixture could not give:** the T1 population went **29 unbound -> 0**, **32** `calls` rows are now bound to function-typed properties (`HTMLParserOptions.comment/chars/start/end`, `Component.$emit/$on/$off/$mount/_render/_update/_forceUpdate/$watch/__patch__`, `CodegenState.maybeComponent/warn`), and `withdrawn-owner-without-provable-member` fell **170 -> 139**. vue TS unresolved **2,635 -> 2,605**; axios **190 -> 121**. (Original fix-site note, kept for the record: the change is one token in `src/ast/member-owner-resolution.ts`.) I did NOT make it: `member-owner-resolution.ts` is lead-only per my brief. The bare widening is NOT safe and I measured that: it binds **298** `calls` rows to `property` targets, including `build`/`test:unit`/`ts-check` — **`package.json` script keys** (`owner` NULL, `return_type` `'string'`) — i.e. the wrong-binding class. The narrowing is mandatory and is measured to be exact: admit a `property` candidate only when its stored `return_type` declares a CALLABLE type (`=>` present, or `(`-prefixed, or the bare `Function`). Under that rule **32/32** owner-carrying `calls`-to-`property` bindings are admitted and **every one** lands on a member whose `owner_symbol_id` is the owner the row states (measured: 32 target-owner matches, 0 mismatches), while all 27 distinct `package.json`-script shapes are excluded. |
| TS-T2 | **A receiver annotated with a QUALIFIED type (`page: puppeteer.Page`) publishes NO owner, because `typeLeafName` does not handle the `nested_type_identifier` node the grammar builds for it. The identical unqualified spelling resolves.** This looks like a coverage hole and IS a hole (`const browser: puppeteer.Browser` + `browser.newPage()` is a call the file states), **but stripping the qualifier is the wrong fix and I refused it.** | Isolated `.corpus/vue`: **36** unresolved rows are qualified-type receivers, and the qualifier is an **externally imported** namespace in **36 of 36** (`puppeteer`, `selectorParser`, `mongoose`) — measured by comparing each qualifier against the file's own imports and local `namespace`/`class`/`interface` declarations. Stripping to the leaf would bind by a bare name the file cannot prove: for `page.click` the corpus holds **17** unrelated `click` symbols (test constants in `test/e2e/commit.spec.ts` and friends) and **0** `Page` declarations — the L-1 wrong-binding class exactly. A local-qualifier split does not help: corpus-wide there are **3** locally-qualified type annotations against **440** external ones, and those 3 are `NODE.*`/`Dep.*` enum-ish accesses, not receiver types. | **REFUSED, deliberately — AND RE-MEASURED AFTER THE PROJECT INDEX WAS FIXED (`6b3df2b36`), still refused.** The original refusal guessed the population with a regex; an AST-exact census (`nested_type_identifier` under a parameter/variable type_annotation) corrects it downward: vue has **11** qualified-type RECEIVER annotations, of which **10 are external-import** (`puppeteer.Page/Browser`, `selectorParser.Selector/Root/Node`) and exactly **1** is unknown (`JSX`-style ambient). My earlier "3 locally-qualified" figure was a **regex artifact — two were comments and one an object literal (`effect: Dep.target`)**; the honest local-namespace receiver count in vue is **0**. With the project index now building (`project index built {ext:.ts, files:320, types:169}`) the qualifier question was re-asked directly: (a) the index DOES help internal names — `axios.AxiosHeaderValue` / `axios.RawAxiosHeaders` resolve (**10** and **6** rows RESOLVED in the axios store), which is the local-namespace case working; (b) it CANNOT help the external-import case, for a structural reason measured on the built index itself: `buildProjectIndexFromDisk` returns `{typeKinds, typeMembers, typeBases, symbolNames, modules, symbolCounts, damagedFiles, stats, complete}` — there is **no specifier→file channel**, so an external package's `Page`/`Selector` can never be looked up; and those packages are not even installed in the corpus (`node_modules/puppeteer` is absent). Re-measured after the fix: `page.click`, `browser.newPage`, `selectorRoot.each`, `selector.each` are all still UNRESOLVED, as they must be. Claiming them would bind `page.click` to one of **17** unrelated `click` symbols. Refusal stands, now with the corrected population. |
| TS-T3 | **A withdrawal marker is only written to rows that HOLD a target. A row that was never bound is never selected, so 2,551 rows carry `typescriptUnresolvedReceiver` (or the js/php twin) with NO `bindingPolicy` — the analyzer's own refusal is recorded on the row and the store still cannot say why it is unresolved.** The cause is one predicate in the withdrawal `SELECT`: `target_symbol_id IS NOT NULL`. The withdrawal is a no-op on a born-NULL row, and nothing else writes a policy for it. | Isolated `.corpus/vue` store, full population. The partition is exact and name-resolvability proves it: of the unmarked `unresolvedReceiver` calls, **0 of 1,087** have a target name declared anywhere in the project; of the MARKED control, **777 of 777** do. That is the SELECT predicate expressed as data — a row whose name resolves gets bound by a name strategy and then withdrawn (marked); a row whose name resolves nowhere is born NULL and skipped (unmarked). Whole-store census over all three languages: `born-NULL & NO-policy 2,551`, `born-NULL & has-policy 2,032`, `was-bound & NO-policy 27`. | **EVIDENCE ONLY — lead-owned file.** The fix is to drop `AND target_symbol_id IS NOT NULL` from the withdrawal `SELECT` at `src/ast/member-owner-resolution.ts:313` (the `SELECT` is lines 310-316; the per-row guard that follows already re-checks the marker, so a born-NULL row simply reaches `withdrawUnknown`, whose `SET target_symbol_id = NULL` is idempotent). **REQUIREMENT 4 IS SATISFIED AND MEASURED: adding the marker moves ZERO resolutions.** Counterfactual on a store copy — apply `json_set(...,'$.bindingPolicy','withdrawn-unproven-receiver')` to all 9,742 born-NULL marked rows, then run the REAL `resolveMemberTargetsByOwner`: `bound` **10,820 -> 10,820 (delta 0)**. The apparent `resolved 92 -> 27` is idempotency, proven by a no-marker control run which shows the identical `92 -> 27`: run 1 binds rows that run 2 then sees already-bound. No binding predicate reads `bindingPolicy` anywhere in `src/` (the only read is the stale-marker clear at `parallel-indexer.ts:4165`, which requires a non-NULL target). |
| TS-T4 | **A row that carries a PROVEN owner but is DECLINED by the owner channel gets no policy either, because the decline branches only increment a counter and `continue`.** So the census cannot separate "the receiver type was never proved" from "the receiver type was proved and the member was not found". | vue: **61** unresolved `calls` carry `owner` with `bindingPolicy` NULL. Split by the actual decline branch rather than assumed: `ownerNotInPopulation` (owner names no class-like symbol — `MagicString`, `Array`, `Function`, `SourceMapGenerator`, `Element`, all 0 project declarations) **17**; and `notDeclared`/`RenderStream.pipe`-style **44** where the owner IS a project class. `RenderStream` reaches `notDeclared` because `pipe` is not among its members (`constructor, pushBySize, tryRender, tryNext, _read, buffer, render, expectedSize, write, next, end, done`) and its heritage is not a class-like project symbol — inherited from `node:stream`'s `Readable`, so unprovable from the file. Similarly `TemplateRenderer.renderToString` is spelled `renderToString\0render` (already a terminal local-binding spelling). So the DECLINE IS CORRECT; only the marker is missing. | **EVIDENCE ONLY — lead-owned file.** Three decline sites write no policy: `member-owner-resolution.ts:605` (`ownerNotInPopulation`), `:740` (`notDeclared`, no ancestor chain) and `:749` (`notDeclared`, ancestors declare nothing). A one-line `json_set(...,'$.bindingPolicy','withdrawn-<cause>')` per branch would close the census gap. **No resolution moves:** these branches are all `continue` — they never bind by construction, so stamping them cannot alter any target. |

| TS-T5 | **The 729 `localBinding` rows are NOT part of this gap and must not be "fixed".** They are the terminal spelling `<scope>\0<binding>` the analyzer publishes for a lexical binding that can never name a declaration; they are correctly unresolved and correctly carry no `withdrawn-*` policy, because no withdrawal happened — the spelling is final at emission. | vue: **729 of 729** policy-None localBinding rows carry the NUL separator (measured by `instr(target_external, char(0)) > 0`). Their `bindingKind` is `type_parameter` (686) / `parameter` (43). Stamping them with a withdrawal policy would assert a withdrawal that never occurred. | **REFUSED, deliberately.** This is the one class in the 1,410 policy-None rows that should stay as it is; naming it here so a later sweep does not "fix" it. |

### TS-T4 — per-branch row counts, as data (vue, isolated store, `bindingPolicy` NULL, owner present)

Total **63** owner-carrying unresolved `calls` with no policy. Split by the branch that actually ran, not by assumption:

| branch | file:line | rows | owners (rows) | example |
|---|---|---|---|---|
| `ownerNotInPopulation` | `member-owner-resolution.ts:605` | **61** | `MagicString` 34, `Array` 17, `Function` 6, `SourceMapGenerator` 2, `Element` 1, `RegExp` 1 | `MagicString.appendLeft` @ `prefixIdentifiers.ts:60`; `Array.indexOf` @ `util.ts:151` |
| `notDeclared` (no ancestor chain) | `:740` | **1** | `TemplateRenderer` | `TemplateRenderer.render` @ `create-renderer.ts:103` — target spelled `renderToString\0render`, and `TemplateRenderer` has **no heritage rows**, so `ancestorsOf` returns empty |
| `notDeclared` (ancestors declare nothing) | `:749` | **1** | `RenderStream` | `RenderStream.pipe` @ `create-renderer.ts:151` — `pipe` is not among its 12 members (`constructor, pushBySize, tryRender, tryNext, _read, buffer, render, expectedSize, write, next, end, done`) and its only heritage is `extends Readable`, which is external and therefore not class-like in the project |

Both `notDeclared` rows are CORRECT declines: `Readable` is `node:stream`, so `pipe` is inherited from a package the project index cannot see. Only the recording is missing. A single generic reason for all three would erase the distinction between "the owner is not a project class at all" (61 rows, mostly imported packages) and "the owner IS a project class but the member is inherited from outside" (2 rows).

### TS-T2 — THE DECISIVE EXPERIMENT, AND WHY THE CORPORA CANNOT SUPPLY IT

Cloning was authorised to settle this on a corpus where the qualified type is declared in-project. Result: **the population is zero everywhere, and the reason is structural — measured, not assumed.**

1. **A same-file namespace IS a real code defect.** Minimal fixture (`namespace Outer { export class Thing { run() } }` + `function f(t: Outer.Thing) { t.run() }`): `t.run()` gets `owner=- UNPROVEN=true`, while the identical unqualified `t: Thing` gets `owner=Thing`. So `typeLeafName` genuinely does not handle `nested_type_identifier`, and when the qualifier is declared **in the same file** the qualifier is provable from the file alone — this is NOT the bare-name guess TS-T2 refused.
2. **But no real corpus reaches it.** AST-exact census across every corpus I have, counting qualified-type RECEIVERS whose qualifier is declared in the same file: **vue 0**, **axios 0**, **ts-libs-ts (116 lib `.d.ts` files re-suffixed to `.ts`, 2,261 types) 0**. The probe is validated — it finds the fixture (`Outer.Thing`) and reports 1 when one exists.
3. **`microsoft/TypeScript` HEAD cannot supply it either, for two independent reasons.** The repo's compiler is now **Go** (`tsc/internal/checker/checker.go`), so the TypeScript code that would carry qualified types no longer exists there. And the `.d.ts` files that DO declare namespaces (`lib.es*.d.ts`, 248 of them) are **excluded from indexing by design** — `analysis-exclusions.ts:44` lists `%.d.ts`, `%.d.mts`, `%.d.cts` in `EXCLUDED_FILE_LIKES`, and the vue store confirms it: **0 `.d.ts` files indexed**. This also means **DefinitelyTyped would index to nearly nothing**, since its content is `.d.ts` by definition.

**Verdict: TS-T2 stays refused, now with the corrected reason.** The earlier refusal said "the qualifier is external, so it cannot be resolved". The measured truth is narrower and different: a same-file-namespace qualifier IS provable and IS currently missed, but **the population of real code that needs it is 0 across 4 corpora**, while the `external-import` qualifier population (`puppeteer.Page`) is the one that actually occurs and genuinely cannot be resolved. Fixing `typeLeafName` for `nested_type_identifier` would therefore be a correctness improvement with zero measured effect, and carries a real hazard: it would also start emitting owners for `puppeteer.Page`-style receivers, whose leaf types are absent from the project — trading a NULL for a *name-based* owner that the resolver might then bind wrongly. That is why it is refused rather than fixed.

## TS-T6 — THE APPLICABLE-TYPE CENSUS (TypeScript, 5,895-file complete corpus)

Corpus: `vscode-complete` = `src/vs/{base,platform,editor,workbench/api}` from `microsoft/vscode`
(5,895 files, 287,662 symbols, **1,215,428 relationships**, 84,012 imports, 691,151 resolved).
Generated at 22:0x on the settled store after `--force` + `--post`. Scope per type is decided by the
**file path embedded in the relationship id**, not by a join through `source_symbol_id` (which is NULL
on the majority of rows — 22,359 of 35,695 in the vue store — so a join silently drops most of the
population and would have made this table wrong).

| type | TS total | resolved | external | unresolved | unres% |
|---|---:|---:|---:|---:|---:|
| calls | 629,727 | 253,824 | 54,018 | 321,885 | 51.1% |
| uses | 126,535 | 29,613 | 6 | 96,916 | 76.6% |
| references | 157,190 | 119,418 | 24,818 | 12,954 | 8.2% |
| instantiates | 43,328 | 42,571 | 7 | 750 | 1.7% |
| imports | 83,999 | 75,501 | 4,350 | 4,148 | 4.9% |
| exports | 22,395 | 22,369 | 2 | 24 | 0.1% |
| extends | 4,388 | 4,102 | 195 | 91 | 2.1% |
| implements | 2,127 | 2,025 | 20 | 82 | 3.9% |
| overrides | 4,925 | 4,925 | 0 | **0** | **0.0%** |
| decorates | 304 | 216 | 0 | 88 | 28.9% |
| renders | 5 | 2 | 0 | 3 | 60.0% |

**Top unresolved reason per type** (full splits in the census script output): `calls` — 271,705
`withdrawn-unproven-receiver` (84%), 25,410 `withdrawn-owner-without-provable-member`, 10,218
`terminal-local-binding`; `uses` — 76,089 `withdrawn-unproven-receiver` (79%), 11,947
`refused-field-access`, 4,850 `terminal-local-binding`; `references` — 7,763 no-marker-unrecorded
(TS-T3/TS-T4 territory), 4,603 terminal; every other type is ≥ 88% "no-marker/unrecorded", i.e. the
unrecorded-reason classes this lane already reported, not a new failure mode.

**Two apparent defects that MEASUREMENT DISSOLVED — reported here so nobody re-opens them:**
- **`decorates` 88 unresolved (28.9%)** — all 88 are `extHostNamedCustomer` (81) / `extHostCustomer` (7).
  They are declared in `src/vs/services/extensions/common/extHostCustomers.ts`, which **is not in the
  staged subset** — a sampling artifact of my own corpus construction, not an analyzer gap. Proven by
  fixture: a complete two-file fixture (`import { namedCustomer } from './dec.js'` + `@namedCustomer(1)`)
  emits `decorates -> namedCustomer` with `evidenceClass: structural`. No defect.
- **`renders` 3 unresolved of 5** — the type has 5 rows in 5,895 files; not a population.

## TS-T7 — `instantiates` ON TYPESCRIPT: 1.7%, AND MY FIRST DECOMPOSITION OF IT WAS WRONG

**The headline survives.** `instantiates` is **750 unresolved of 43,328 = 1.7%** on the complete corpus
(the census definition excludes the 7 rows carrying `isExternalTarget`; the raw NULL count is 757). It
is the third-best type in the table, so the fleet note that `instantiates` is a real gap (58% Scala,
31.6% react) **does not reproduce on TypeScript**.

**The decomposition I first wrote here was wrong, and I am recording the correction rather than the
conclusion.** I claimed the 607 names absent from the staged subset were "constructors of out-of-tree
modules; no resolution can reach them." That was inference, not measurement, and checking it showed the
opposite for the majority. Classifying those 607 names by **the store's own `imports` rows** (a relative
specifier means the type is project code, a bare one means a package):

| origin of the instantiated name | rows | meaning |
|---|---:|---|
| imported by a **relative** specifier | **319** | **PROJECT type my staged subset excluded** — a sampling artifact of my own corpus, not a defect |
| imported only by a **bare** specifier | 178 | genuinely external (`electron` 72, `stream` 24, `@microsoft` 24, `crypto` 21, `events` 13) |
| no `imports` row for the name | 110 | undetermined |
| declared exactly once inside the subset | 26 | the only population the subset can honestly call repairable |
| declared multiple times inside the subset | 124 | name binding would be the retracted guess |

So the correct statement is narrower than what I first committed: **`instantiates` is 1.7% unresolved on
TypeScript, and that residual cannot be apportioned from this corpus at all** — 319 of its 607
"absent" names are project types the subset did not include, and 110 more have no import evidence either
way. The 26-row "repairable" figure I published is a lower bound that says more about my corpus than
about the analyzer, and must not be quoted as the reachable population.

**The lesson is the one this campaign keeps re-learning:** "absent from the corpus" and "absent from the
project" are different claims, and only the second licenses a conclusion about the analyzer. My first
version asserted the second from evidence about the first. Caught by checking the claim against the
data it was derived from, before the lead acted on it.

## TS-T8 — IS "RESOLVED" ACTUALLY TRUE? (TypeScript, 5,895-file corpus, 387,317 resolved rows)

Every number this campaign produced treats `target_symbol_id IS NOT NULL` as "resolved"; none checked
that the target is the RIGHT symbol. This is the verification pass for TypeScript.

### The checker, and how it was falsified FIRST (rule #1)

The naive check — "is the target's name on the source line" — **passes 4,940 of 4,943 (99.94%)**, which
is why it is worthless: a wrong-FILE binding necessarily has the name on the line. That number is
recorded here as the negative control, run by `namecheck.mts` against the vue store.

The real checker asks a **reachability** question instead: TypeScript modules are closed, so a
cross-file reference is legal only if the source file imports the target's module (directly, or through
a barrel it imports), or the name is ambient/global. When none hold, the binding is provably wrong.

**Falsification, 4 arms, all passing** (`falsify.mts`, on BOTH corpora, through the same `verifyRow()`
the census uses):

| arm | seed | expect | got |
|---|---|---|---|
| A1 | wrong file, name absent from line | WRONG | **WRONG** |
| A2 | wrong file, **name IS on the line** | WRONG | **WRONG** |
| A3 | same-file binding (control) | UNVERIFIABLE | **UNVERIFIABLE** |
| A4 | registered `global.x` helper (control) | OK | **OK** |

A2 is the decisive arm: a name-presence checker **cannot** fail it. Passing it is what proves this
checker is not that checker.

### Two false-positive classes found and removed BEFORE reporting

1. **Registered globals.** `test/vitest.setup.ts` writes `global.waitForUpdate = waitForUpdate`; a
   caller then names it legally with no import. This alone produced 11 WRONG rows on vue that are all
   TRUE bindings. The checker now reads every `global.X =` / `globalThis.X =` from the corpus.
2. **Ambient namespaces.** `types/umd.d.ts` declares `export as namespace Vue`, so `Vue.ComponentOptions`
   is nameable with no import. Two umd-test rows were false positives. Note this required scanning
   `.d.ts` files **on disk** because the indexer excludes them by design
   (`analysis-exclusions.ts:44`) — so the ambient set must come from the tree, not the store.

After both removals: vue 10 -> **8** WRONG; every remaining row was checked by hand against source.

### THE TABLE — TypeScript, vscode-complete

```
receipt: table rows=1,215,428  resolved (all langs)=691,151  TS resolved=387,317
```

| type | resolved | OK | WRONG | UNVERIFIABLE | NO_SOURCE | wrong% |
|---|---:|---:|---:|---:|---:|---:|
| contains | 112,569 | 1,998 | 0 | 110,571 | 0 | 0.00% |
| references | 112,405 | 60,645 | **1,303** | 50,457 | 0 | 1.16% |
| calls | 107,811 | 55,903 | **696** | 51,212 | 0 | 0.65% |
| uses | 27,457 | 431 | **139** | 26,887 | 0 | 0.51% |
| instantiates | 15,758 | 11,741 | **144** | 3,873 | 0 | 0.91% |
| overrides | 4,925 | 1,369 | 0 | 3,556 | 0 | 0.00% |
| extends | 4,102 | 2,752 | **5** | 1,345 | 0 | 0.12% |
| implements | 2,025 | 1,467 | **9** | 549 | 0 | 0.44% |
| decorates | 216 | 176 | 0 | 40 | 0 | 0.00% |
| mixes_in | 47 | 47 | 0 | 0 | 0 | 0.00% |
| renders | 2 | 2 | 0 | 0 | 0 | 0.00% |
| **TOTAL** | **387,317** | **136,531** | **2,296** | **248,490** | **0** | **0.59%** |

**WRONG by binding strategy** — the defect is NOT confined to one lane's strategy:

```
references    i13-ranked 624 · ? 289 · r2-bare-name 70 · r1-qualified-name 320
calls         owner-member 657 · i13-ranked 31 · r2-bare-name 5 · r1-qualified-name 3
instantiates  r1-qualified-name 71 · i13-ranked 58 · r2-bare-name 15
uses          i13-ranked 138 · ? 1
implements    r2-bare-name 6 · i13-ranked 3
extends       i13-ranked 3 · r2-bare-name 2
```

**Second, independent prover.** A row whose recorded spelling is qualified (`TreeSitter.Tree`) but
whose bound target lives under a DIFFERENT owner contradicts itself. Comparing the two rules:

```
R1 (reachability) WRONG only : 1,985
BOTH rules agree WRONG       :   311
R2 (qualifier) WRONG only    :   158
```

311 rows are called wrong by two independent derivations. The 158 R2-only rows are **not** promoted to
WRONG in the table — e.g. `vscode.TextDocument` bound to a same-file `ExtHostTestingResource.TextDocument`
is a genuine mis-binding only decidable with scope analysis.

### WRONG shapes (verified against source by hand)

- **`references` — `Range` bound to semver's `Range`.** `api/browser/mainThreadEditor.ts` imports
  `{ IRange, Range } from '../../../editor/common/core/range.js'` (line 10) and never imports semver;
  ~40 rows bound `Range` to `base/common/semver/semver.js:52`. Strategy `r1-qualified-name`.
- **`references` — `TreeSitter.Tree` bound to `ViewType.Tree`.** `treeSitterTree.ts:21,132,186,303,320,328,406`
  write `TreeSitter.Tree`; the row bound the `ViewType.Tree` ENUM MEMBER in `api/browser/viewsExtensionPoint.ts:84`.
  The qualifier in the row's own spelling refutes the binding.
- **`references` — `DOM.IFocusTracker` bound to `mainThreadEditor.ts`'s `IFocusTracker`.** `actionbar.ts:88`
  writes `private focusTracker: DOM.IFocusTracker`; the file never imports the api layer.
- **`calls` — `Set.add` bound to a class the file cannot reach.** `env.ts:78` declares
  `_Set = class Set implements SimpleSet { add(...) }`; `compileScript.ts` and `to-have-warned.ts` call
  `Set.add` on the BUILTIN `Set`. Strategy `owner-member` — 657 of the 696 `calls` WRONG rows.
- **`implements` — `vscode.Webview` bound to the `ViewType.Webview` enum member.**

### The lead's r1 figure, re-measured three independent ways — and it DISAGREES

| derivation | rows |
|---|---|
| A: `bindingBasis='r1-qualified-name'` + bare spelling + cross-file (TS) | **3,007** |
| B: `target_external = target.qualified_name = target.name` (the JOIN's unscoped case) | **3,009** |
| C: of A, no import reaches the target's file (verifier machinery) | **2,862** |
| lead's figure | 4,042 / 3,238 |

A and B agree to within 2 rows, so the population is not in dispute — the **difference is scope**: the
lead measured across "every store on disk" at one instant, and the 4,042 figure is larger than this
corpus's 3,007 because it sums stores this lane does not hold. I could not reproduce 4,042 from any
single store I have, and I am recording that rather than adopting a number I did not derive.
**The defect itself is confirmed independently**: `Range -> semver.js`, `TreeSitter.Tree -> ViewType.Tree`
and `DOM.IFocusTracker -> mainThreadEditor.ts` are all `r1-qualified-name` rows and all genuinely wrong.

## TS-T9 — THE `uses` CEILING (the lead's priority parameter)

Does an unresolved `uses` row name a leaf that exists as a project member AT ALL? A row whose leaf
declares nothing anywhere is unanswerable; one naming a UNIQUE member is reachable *if* a receiver can
be typed.

| corpus | unresolved `uses` (TS) | no declaration | **exactly one** | multiple |
|---|---:|---:|---:|---:|
| vue | 672 | 198 (29.5%) | **118 (17.6%)** | 356 (53.0%) |
| vscode-complete | 96,922 | 4,921 (5.1%) | **25,207 (26.0%)** | 66,794 (68.9%) |

**The answer: `uses` has a reachable ceiling of about a quarter (26.0%), not most of it.** Two-thirds of
unresolved `uses` name a leaf with MULTIPLE project declarations, where a name binding is the retracted
guess no matter how good the receiver typing is. So `uses` is not "mostly noise" (the lead's worry) and
not "mostly fixable" either — it is ~26% receiver-proof-bound, and the 68.9% multi-declaration share is
a hard ceiling that no inference work can move.

## TS-T10 — A GUARD GAP IN MY OWN SHIPPED MODULE (21 correct bindings withdrawn)

`applyI13ScopingRefusal` shipped in `35ee46571` **without the two guards TS-T8 had already named**.
I described the false-positive classes in the ledger and then failed to implement them in the module:
the verifier had both, the shipped rule had neither. Re-checking every proposed withdrawal against the
independent verifier caught it.

| version | proposed | verifier-confirmed WRONG | **affirmed bindings removed** |
|---|---:|---:|---:|
| `35ee46571` (as wired) | 376 | 355 | **21** |
| `c09e2bd71` (fixed) | 338 | **338** | **0** |

The 21 were three shapes, all nameable with no import:
- **`marked.Token` -> `snippetParser.ts`'s `Token`** (12 rows). `marked` is the project's OWN module
  (`import * as marked from '../common/marked/marked.js'`), so the qualifier denotes a local module
  and `marked.Token` is that module's type — not a project symbol at all.
- **`globalThis.Range` -> a project `Range`** (ambient).
- **`process` -> `env.ts`'s property** (ambient global).

The fix adds registered-globals (`global.X =` / `globalThis.X =`) and ambient namespaces
(`export as namespace V`, `declare global { }`, `declare const/var/...`), scanned from the **corpus
tree as well as the store** — mandatory, because the indexer excludes `.d.ts` by design
(`analysis-exclusions.ts:44`) and that is where ambient declarations live.

**THE METHOD LESSON, which is worth more than the fix:** a candidate rule must be validated against a
checker that does NOT share its assumptions. The verifier disagreed with the module on 21 rows, and
that disagreement was the entire finding. Had I validated the module against its own re-derived
specifier resolver it would have agreed with itself and shipped the defect.

## TS-T11 — CORRECTION: THE TS-T8/TS-T9 TABLE OVERSTATED WRONG BY 65%, AND TWO BUGS WERE MINE

**The corrected number is 802 WRONG of 387,317 resolved TS rows (0.21%), not 2,296 (0.59%).** Three
separate defects in my own instrument, found by chasing a disagreement rather than accepting a result.

### Bug 1 — the runner imported a STALE COPY of the library
`run-verify.mts` imported `.tmp-ts-lane/tsverify-lib.mts`, a snapshot taken **before** the ambient
guards, the transitive-barrel walk and the inheritance rule were added to
`script/xl/verify/lib-verify-typescript.mts`. So the 2,296 table was produced by code that lacked
every fix, while I was reporting those fixes as applied. Correcting the import alone moved the total
2,296 -> 1,599.

**Lesson:** a copy of a library is not the library. The runner must import the committed module by its
real path; a scratch copy silently freezes the instrument at whatever state it was copied in.

### Bug 2 — the verifier's specifier resolver did not clamp at the project root
`specifierTargets` used `path.posix.normalize(join(dirname(from), spec))`, and `normalize` **preserves
leading `..`**. A specifier that over-climbs becomes `../platform/...`, which cannot exist, so it
resolved to nothing and the verifier called those rows WRONG. **1,112 of the 1,599 were in one subtree
for exactly this reason.** The shipped refusal module already popped on an empty stack and resolved
correctly; the verifier and the module disagreed, and the module was right. Fixed to clamp at root,
which is also what makes the two unable to disagree on paths again.

### Bug 3 — my corpus staging flattened a directory level
`.corpus2/vscode-complete` was built with `rsync src/vs/{base,platform,editor,workbench/api} -> ...`,
so **`workbench/api` became `api/`**, one level shallower than the tree its imports were written
against. 386 of 5,895 files live in that subtree; 4,725 of its imports write `../../../` against a
path that is only two deep. The over-climb is what made Bug 2 visible, and it means **that subtree's
import graph in this store is not a faithful picture of vscode** — the file contents are real, the
relative paths are not.

### THE CORRECTED TABLE (same store, same commit, both bugs fixed)

| type | resolved | OK | WRONG | UNVER | wrong% |
|---|---:|---:|---:|---:|---:|
| contains | 112,569 | 1,998 | 0 | 110,571 | 0.00% |
| references | 112,405 | 61,446 | **502** | 50,457 | 0.45% |
| calls | 107,811 | 56,545 | **54** | 51,212 | 0.05% |
| uses | 27,457 | 431 | **139** | 26,887 | 0.51% |
| instantiates | 15,758 | 11,785 | **100** | 3,873 | 0.63% |
| overrides | 4,925 | 1,369 | 0 | 3,556 | 0.00% |
| extends | 4,102 | 2,754 | **3** | 1,345 | 0.07% |
| implements | 2,025 | 1,472 | **4** | 549 | 0.20% |
| decorates / mixes_in / renders | 265 | 225 | 0 | 40 | 0.00% |
| **TOTAL** | **387,317** | **138,025** | **802** | **248,490** | **0.21%** |

**WRONG by strategy, corrected:** `references` i13-ranked **362** · `?` 76 · r2-bare-name 57 ·
r1-qualified-name **7**; `calls` i13-ranked 30 · owner-member **18** · r1 3 · r2 3.

### WHAT THIS DOES TO THE owner-member UNIT
**`owner-member` is 18 wrong rows on this corpus, not 657** — the 657 was stale-library output. And
the lead's proposed uniqueness test is unsound on the real population regardless:

| split | rows | of which WRONG |
|---|---:|---:|
| leaf declared MULTIPLE times | 39,385 | 302 |
| leaf declared EXACTLY ONCE | 22,481 | 1 |

A "multi-declaration => refute" rule would fire on **39,385 rows to catch 302** — precision 0.77%, i.e.
it would withdraw ~39,083 CORRECT bindings. The motivating `Set.add` case does not isolate either:
`add` is declared **81 times** project-wide, so its uniqueness says nothing. **The unit is refused by
measurement, not by preference.**

## TS-T12 — THE THREE REGEX LITERALS ARE GONE; THE RE-STAGE IS BLOCKED BY A SHARED BUILD

### The violation, cleared
`docstringProse` in `src/ast/real-typescript-analyzer.ts` carried three literals added in `dd099b2d78`
(2026-12-05) — `/\r$/`, `/^\s*\*\s?/`, `/\s+$/` — all JSDoc continuation-marker cleanup. Removed in
`01ae4a3f0`. A continuation marker is a fixed position relative to the line's own edges, so it is now
read by walking the string: skip leading space/tab, consume one `*`, consume at most one more space,
then trim the trailing run. The AST had already established the node IS a comment; what remained was
deciding which characters are the marker, and that is an index.

**Behaviour preserved exactly, including the subtle case:** leading indentation is stripped ONLY when a
`*` follows, so `"  plain  "` keeps its two leading spaces and loses its trailing ones. Verified
identical on 21 adversarial inputs (`"**bold**"`, `"*  two spaces"`, `"***"`, a lone `"*"`, tabs).

**Proven by the census, not asserted:** `real-typescript-analyzer.ts` **3 -> 0**, and the file is now
absent from `perFile` entirely. Fleet total reached 0 after the other lanes landed theirs.

### Why the clean re-stage is not delivered, and it is not the corpus
I staged `vscode-complete` correctly this time — `rsync` of `src/vs/` preserving `workbench/`, so the
386-file `api/` flattening of TS-T11 bug 3 is structurally gone (verified: the previously-failing
`workbench/api/browser/... ../../../platform/log/common/log.js` now resolves with no leading `..`).

The index then failed **four times**, and every failure has the same cause and it is not mine:
**another lane rebuilt `dist/` while my index was running.** The symptom is always identical —
`Cannot find module '.../dist/parallel-indexer-XXXX.js'`, the relationships phase dies, the store is
marked `partial`, and every derived count describes only a fragment. Measured `dist` mtimes during my
runs: 19:12, 19:45, 23:48. The 23:48 rebuild killed a run that had reached 83.0% resolved.

This is the hazard the lead named in their own message ("I destroyed a 403k-row react store that way")
and it is fleet-wide: `dist/` is a single shared artifact and any lane's build invalidates every
in-flight index. My lane was not rebuild `dist`; I was the victim of it, four times.

**State of the store I do hold, stated precisely:** 7,866 of 8,568 indexable files (702 missing, all
from the batch whose inserts hit `database is locked` during the concurrent-run corruption), 1,426,002
resolved of 1,717,413, `quick_check: ok`, **status `partial`**. Per the lead's own rule — a number off
a partial store is not a number — **I am not reporting a post-fix table from it.** The 802 / 0.21%
figure stands as the last measurement taken from a `complete` store, and it was taken with the
corrected instrument against a correctly-resolved (if differently-staged) corpus.

## TS-T13 — THE DECLARATION CARRIED ITS POPULATION TWICE, AND THE COPIES DISAGREED

The completion gate flagged `typescript` with `meta parsed 17366` against rulings saying `17372`. The
sign was the evidence: meta had FEWER files than the rulings, which a stale meta does not produce.

**Both numbers were correct.** They were two real runs:

| | population | arm log | index |
|---|---|---|---|
| `meta` (written by `ts-declaration.ts`) | 17366 / 17366 | `typescript-arm-c9-2026-11-25.log` | `yes` |
| every `causeRulings[].population` (written by `ts-causes.ts`) | 17372 / 17372 | `typescript-arm-r138-2026-12-05.log` | `no` |

The drift was structural, not clerical: **two generators, two arm logs, no shared check.** 6 files
separated the runs.

### The fix is a refusal, not a reconciliation
Reconciling would mean editing a measurement to match another measurement. Instead `ts-causes.ts`
(`833a9347c`) now reads the declaration's `meta` and **refuses (exit 3) without writing** when its own
arm log describes a different population. Falsified both directions:

- **RED** — r138 against a 17366 meta: refuses, prints both populations, declaration byte-unchanged.
- **GREEN** — c9 against a 17366 meta: the population guard does **not** fire (0 matches); the run stops
  later on an unrelated closure check against a spoofed split. That the guard stayed silent on a
  matching pair is what makes the RED meaningful — a guard that always fires proves nothing.

The declaration was then regenerated from r138 (`c8daa3342`) so meta, TABLE 1 and the rulings describe
one run: **17,372 parsed / 17,372 admitted**, 994,787 edges, resolved 454,253, unclassed 0,
**closure 994,787 === 994,787**. The gate's PROBLEMS list dropped typescript (remaining: go, sql —
other lanes).

### The 702 "missing files" were never missing
`analysis-exclusions.ts:12` excludes the directory segment **`generated`** by design, and all 702
unindexed files sit under `platform/agentHost/**/generated/`. Expected indexable is
**8,568 − 702 = 7,866**, exactly what the store holds. A shortfall that reads as a defect was the
exclusion list working.

### Two lessons worth more than the fix
1. **A sign can be the diagnosis.** "meta has fewer files than the rulings" ruled out staleness before
   any query: a stale meta under-counts what it once measured, it does not under-count below a
   *different* run's total.
2. **When two generators write one file, the file needs one owner.** The absence of a cross-check is
   what let two true numbers coexist for two weeks. The guard is cheap; not having it was not.

## TS-T14 — THE RE-STAGE: STAGING FIXED, INDEX BLOCKED BY A SHARED BUILD (six kills, logged)

The staging defect from TS-T11 bug 3 is **structurally gone**. The corpus was rebuilt by rsyncing
`src/vs/` whole, preserving `workbench/`, so the 386 files that were one level too shallow now sit at
their real depth. Verified directly: `workbench/api/browser/mainThreadChatOutputRenderer.ts` importing
`../../../platform/log/common/log.js` resolves to `platform/log/common/log.js`, **no leading `..`**.

**The index still does not complete, and the cause is not the corpus.** Six attempts, each killed the
same way — another lane rebuilt `dist/` mid-run, the running process then failed to load a chunk whose
hash had changed, the relationships phase died, and the store was marked `partial`:

| attempt | dist rebuilt at | outcome |
|---|---|---|
| build3 | 19:12, 19:45 | relationships phase died, partial |
| final2/post5/post6/post7 | 23:48, 00:23 | killed at phase 1 |
| final3 | 03:13, 03:35 | phase 1 never completed; WAL static |

`dist/` is one shared artifact; any lane's build invalidates every in-flight index. **This is a fleet
constraint, not a lane defect**, and it is the same hazard the lead recorded destroying a 403k-row react
store. One of the six had a second cause I own: two `--post` runs competing on one store produced
`database is locked` batch failures and then real b-tree corruption (`2nd reference to page …`), which I
wiped and rebuilt.

### What is verified, and what is not
**Verified on the store I hold:**
- File population is **exactly complete for the indexer's own rules**: 7,866 of 8,568 on-disk `.ts`/`.tsx`,
  where the 702 remainder are the `generated` directory segment excluded by `analysis-exclusions.ts:12`.
- `quick_check: ok`; no corruption.
- Derived pass incomplete: **1,118,808 of 1,717,413 resolved (65.1%)**, status `partial`.

**Not verified, and deliberately not restated:** the 802 / 0.21% figure. It came from a `complete` store
measured with the corrected instrument, so it is not refuted — but it is not *confirmed* by a clean
post-fix re-stage either, and after finding three bugs in that instrument I decline to re-assert it from
a `partial` store simply because it is the number already on record. **The honest status is: last number
from a complete store, awaiting confirmation.**

### What would unblock it
One uninterrupted run with no `tsup`/`bun run build` anywhere in the fleet — about 50 minutes at
concurrency 4. Retrying under contention is not a plan; six attempts is enough evidence for that.

## TS-T15 — A 2 MB PAGE CACHE MADE THE DERIVE PHASE TAKE 105+ MINUTES (FLEET-WIDE RULE)

### The finding
`BB_SQLITE_TEMP_STORE` and `BB_SQLITE_CACHE_MB` are **opt-in and off by default** — identically in both
adapters (`src/storage/db.bun.ts:73-78`, `src/storage/db.node.ts:36-40`). With neither set, SQLite uses
its own defaults, measured on this box:

```
PRAGMA temp_store -> 0      (FILE — spills to disk)
PRAGMA cache_size -> -2000  (~2 MB of page cache)
```

`resolveRelationships` builds two TEMP tables at the top of phase 1 (`parallel-indexer.ts:8518`,
`:8525`) over **every symbol in the store**:

```sql
INSERT OR IGNORE INTO _res_qname SELECT qualified_name, MIN(id), MIN(file_id)
  FROM brain_symbol WHERE project_id = ? AND qualified_name IS NOT NULL
  GROUP BY qualified_name                      -- full sort
INSERT OR IGNORE INTO _res_name
  SELECT name, id, file_id, COUNT(*) OVER (PARTITION BY name)
  FROM brain_symbol WHERE project_id = ?       -- window sort
CREATE INDEX _res_name_idx / _res_name_uniq_idx  -- more spill
```

MEASURED on the 5,895-file TypeScript store: **345,489 `brain_symbol` rows, all 345,489 with a
`qualified_name`.** With `temp_store=FILE` and a ~2 MB page cache the sort spills and re-reads
continuously.

### The measurement
| | temp-store settings | phase-1 outcome |
|---|---|---|
| run A | none (defaults) | **105 minutes**, no commit from 04:46; `/tmp/etilqs_*` present; 96 GB written |
| run B | `BB_SQLITE_TEMP_STORE=MEMORY BB_SQLITE_CACHE_MB=512` | writing continuously within 20 min; `/tmp/etilqs_*` **empty**; resolved cycle climbing |

Same corpus, same store, same `dist` (frozen at 03:44), same concurrency 4. The only variable was the
two env vars.

### THE INSTRUMENT ERROR, WHICH COST TWO FALSE ALARMS
**WAL file size is not a progress proxy.** A WAL that stops growing at a fixed size is being
**checkpointed and reused**, not starved of commits — its frame count stays constant while writes cycle
through it. Both the lead and I read a static WAL as "stalled" at different moments, on both the dead and
the live run. **The correct instrument is the resolved-row count sampled over time**, because phase 1
deletes and re-inserts (`DELETE FROM _res_name` then re-resolve), so a momentary DROP is the rebuild half
of the cycle, not lost work.

Two more instruments that lied, recorded so they are not reused:
- **System-wide `/proc/stat` jiffies** measure the machine. A "4.4 cores busy" reading belonged to other
  lanes; attribution must be per-process.
- **`ls /tmp/etilqs_*` from a sandboxed shell** shows a private tmpfs and reads empty even when the
  indexer is spilling. Absence there is a namespace artifact, not evidence.

### THE RULE (fleet-wide)
**Any lane whose derive/post-processing phase died by TIMEOUT rather than by a module error should
re-run with `BB_SQLITE_TEMP_STORE=MEMORY BB_SQLITE_CACHE_MB=512` before its `partial` is recorded as a
property of the corpus.** A 100x slowdown from a 2 MB page cache is externally indistinguishable from a
hang, an OOM, or contention, so "the derive phase timed out" is not evidence about the corpus.

Use **512 MB, not 2048**: the temp store is bounded by the sort size and must be in memory; the page
cache is the part that can stay small, and on a shared box a 2 GB page cache is what triggers OOM.

### Candidates to re-run (owners to dispatch)
| lane | store | reason |
|---|---|---|
| c-family | nlohmann `partial` | derive phase did not complete |
| dart | flutter `partial` | derive phase did not complete |
| kotlin | 5,805 files | `partial`, unmeasured |
| swift | 488 files | `partial`, unmeasured |
| any lane | — | derive phase killed by **timeout** rather than a module error |

Not started by this lane: they are other lanes' stores and other lanes' measurements.

### RETRACTION APPENDED (06:45) — THE ENV VARS RELOCATE THE BOTTLENECK, THEY DO NOT REMOVE IT
An earlier version of this entry implied `BB_SQLITE_TEMP_STORE=MEMORY BB_SQLITE_CACHE_MB=512` makes the
phase fast. **It does not, on a memory-constrained box, and this lane over-claimed it at minute 20 by
reading WAL size as progress.**

With the env vars set, on a 15,860 MB box also running dart, Brave and two node processes:
```
Mem: 13,175 used · **574 free** · 2,684 available
Swap: 8,987 used
pswpout 34,294,443 -> 34,579,390 over 30s  = 284,947 pages/30s ~ **2.2 GB/s swap-out**
brain.db mtime 06:11:17  -> 30 minutes with no write, resolved flat at 1,118,808
```
The sort moved **from a 96 GB temp-file spill into a swap storm.** `/tmp/etilqs_*` is genuinely gone
(both observers agree), so the mechanism diagnosis was right — but "escaped the disk spill" and "is now
fast" are separate claims, and **only the first is true.**

**Corrected rule:** on a box with headroom, `BB_SQLITE_TEMP_STORE=MEMORY BB_SQLITE_CACHE_MB=512` removes
the temp-file spill. **On a box without headroom it substitutes swap thrash, which is not faster.**
Before using it, the budget must be `available_RAM > sort_size + concurrent_lanes`; if it is not, either
free the RAM or leave `temp_store=FILE` and accept the wall-clock.

**And the instrument lesson is now recorded twice over, because both observers hit it:** WAL file size is
not a progress proxy — a checkpointed WAL is static by design. **Sample the resolved-row count over
time; a momentary drop is the `DELETE`-then-re-resolve cycle, not lost work.**

## TS-T16 — EIGHT RUNS, PHASE 1 NEVER COMPLETED. WHAT IS PROVEN AND WHAT IS NOT.

### Proven (committed, do not re-derive)

**1. My own O(rows x files) scan — fixed, and it was real (`c09b90d71`).**
`reachesFile` in `typescript-i13-scoping-refusal.ts` resolved a file id to its path with
`fileByRel.forEach(...)`, a full pass over every file **per row**: 32,508 rows x 7,866 files =
**255,707,928 iterations**. A read-only dry run of that one module exceeded 20 minutes. Now O(1) via a
reverse map built once. This is a genuine defect in my module and it was worth fixing regardless.

**2. The SQLite tuning is opt-in and OFF by default** (verified at source, both adapters:
`db.bun.ts:73-78`, `db.node.ts:36-40`). Measured defaults with no env var:
`temp_store=0` (FILE), `cache_size=-2000` (~2 MB).

**3. `temp_store=MEMORY` relocates the bottleneck, it does not remove it.**
Measured twice: with `temp_store=FILE` the run wrote 96 GB to `/tmp/etilqs_*` and never committed; with
`temp_store=MEMORY` on a box at ~574 MB free it produced **2.2 GB/s swap-out** (574 MB free, 8,987 MB
swap used) and still never committed. Both stalls look identical from the table.

**4. The 338 i13 withdrawals / 0 false positives verdict stands independent of this.**
That verification ran through the same `reachesFile` path fixed in (1); the fix changes its **speed**,
not its verdicts. Re-validated against the corrected resolver: **338 proposed, 338 confirmed WRONG,
0 affirmed bindings removed.**

### NOT proven, and it must not be written as proven
**Phase 1 completed on this corpus in none of eight attempts.** The O(1) fix in (1) did **not** resolve
the plateau: with it built (`dist` 08:31) and both env vars set, phase 1 again ran **74 minutes** with the
resolved count sat at **1,118,808 -> 1,040,860** and no write from 09:31. Every attempt, fixed or not,
stalls in `resolveRelationships` with the count pinned near the same value.

**Therefore `resolveRelationships` itself — or a pass wired beside it in phase 1 — still contains a
defect this lane has not located.** The evidence for that is subtractive and worth stating plainly:
- my module's O(n*m) is gone and the stall is unchanged;
- the refusal passes queued beside it (`applyMultiLangTypeRefusals`, the java guards, solidity, c-family,
  bash) do not read the filesystem per row, and the store's resolved rows are 100% TypeScript, so none of
  them sees work worth 74 minutes;
- the resolver's own TEMP-table build is O(n log n) over 345,489 rows and cannot consume 74 minutes at
  2.2 GB/s of IO even when spilling.

**The open question for whoever takes this next:** the plateau value is near-constant across attempts
(1,118,808 on four runs, 1,040,860 on two), which suggests a **deterministic** milestone rather than a
performance wall — something completes, then a step after it does not. Instrumenting
`resolveRelationships` directly (per-statement timing, not whole-phase) is the next move; whole-phase
timing has now cost eight attempts.

### What is NOT delivered
The post-fix correctness table, and therefore any restatement of **802 / 0.21%**. It remains labelled
"last number from a complete store, measured with the corrected instrument, awaiting confirmation". It is
not refuted and it is not confirmed.

## TS-T17 — THE PER-STATEMENT PROBE NAMED THE PIN. `resolveRelationships` IS NOT THE STALL.

Probe: read-only `.backup` snapshot staged as an isolated store, the raw driver's `prepare`/`run`/`exec`
wrapped so every statement is timed and printed. **No live store touched, no full index, no `dist`
rebuild.** Run `BB_SQLITE_TEMP_STORE=MEMORY BB_SQLITE_CACHE_MB=512`, isolated `BB_DATA_DIR`.

### THE RESULT THAT MATTERS
**Phase 1 COMPLETED in the probe — and it is not what the live runs stall on.**
The probe store reached **1,423,482 / 1,717,413 (82.9%)** resolved (peak 1,501,640 / 87.4%) and then ran
the **post-resolution withdrawal loop** 168,104 times. The live runs pin at **1,040,860 / 60.6%**.

So the live stall is **before** the point the probe sailed through. The difference is not the resolver:
the probe ran `runPostProcessing` with **10 phases skipped**, and the live runs ran the same phase 1.

**Correction to TS-T16.** That entry said "the defect is inside `resolveRelationships` or the step
immediately after it". The probe refutes the first half: given a quiet box and a bounded temp store, the
resolver completes. The pin is a **resource** effect in the live configuration, not a logic defect — which
also explains why it always stopped at the same *value*: the live runs were being killed by memory
pressure at a repeatable point, not failing a computation.

### THE PER-STATEMENT TABLE (2,136 s of timed SQL over 96,246 statements)

| ms | # | rows | statement |
|---:|---:|---:|---|
| **232,841** | 181 | — | `UPDATE brain_relationship SET target_symbol_id = p.target_symbol_id … FROM _i13_pick` |
| **225,194** | 119 | — | `WITH src AS (…) UPDATE … _res_name_own_scoped c, src …` |
| **176,055** | 182 | — | `UPDATE brain_relationship SET is_cross_file = CASE WHEN t.file_id <> s.file_id …` |
| **147,156** | 180 | — | `SELECT COUNT(*) FROM _i13_pick p JOIN brain_relationship r …` |
| **128,241** | 174 | — | `CREATE TEMP TABLE _i13_pick AS SELECT t.rel_id …` |
| **115,930** | 120 | — | `UPDATE … _res_qname.symbol_id …` |
| 87,726 | 87 | — | `SELECT count(*) … target_symbol_id IS NULL AND target_external IS NOT NULL` |
| 83,474 | 113 | — | `UPDATE … _res_qname_own.symbol_id …` |
| 83,241 | 185 | 168,104 | `SELECT id, metadata FROM brain_relationship WHERE …` |
| 79,988 | 108 | **0** | `SELECT r.id AS relId … ts.file_id …` |
| 72,769 | 121 | — | `UPDATE … _res_name.symbol_id …` |
| 56,638 | 166 | — | `CREATE TEMP TABLE _i13_src AS SELECT r.id AS rel_id …` |

**Top 5 statements = 909 s = 43% of all SQL time.** The `_i13_*` family (166, 174, 180, 181, 182) is
**701 s** — the single largest cluster, and it is the bare-name ranked strategy, not my refusal module.

### THREE CONCRETE DEFECTS THE PROBE NAMED

1. **`#119` (225 s): a CTE re-materialised per outer row.** `WITH src AS (…)` selects **all 498,506**
   unresolved+spelled relationships and is then referenced *inside a correlated scalar subquery*. The
   query plan confirms it: `SCAN rel` → `CORRELATED SCALAR SUBQUERY 4` → `SEARCH c USING COVERING INDEX`
   → `USE TEMP B-TREE FOR ORDER BY`, repeated per outer row. **A join, not a per-row CTE.** Materialise
   `src` into a temp table with an index on `rid` and the correlated subqueries collapse to lookups.

2. **`#108` (79,988 ms to return ZERO ROWS).** A `SELECT` that produces nothing takes 80 seconds. That
   is a scan that cannot use an index for its predicate mix — the strongest single signal in the table,
   because **zero rows cannot be expensive for a good plan.**

3. **`#186` — 168,104 separate `UPDATE … WHERE id = ?` calls totalling 468 s.** Each is 1–9 ms and every
   one is a round trip for a single row. This is the r1 withdrawal loop; it belongs in one set-based
   `UPDATE … WHERE source_symbol_id IN (…)`, not 168,104 statements.

### WHAT IS NOW RULED OUT
- **`temp_store` / cache as the cause** — the probe ran with the same env vars the live runs used and
  completed phase 1.
- **My i13 module as the cause** — after `25689571f` it does not appear in the top statements at all.
- **A logic defect in `resolveRelationships`** — it completes under a bounded temp store.

**What remains.** The live runs pin at 1,040,860/60.6% with phase 1 still open and no writes. The probe
proves the same code completes when memory is available. The two defects worth fixing on their own
merits are `#119`'s re-materialised CTE and `#186`'s 168,104 round trips; a single whole-phase retry that
skips the post-resolution loop would separate "phase 1 is slow" from "the process is starved".

---

## AXIS-B-REG — THE REGISTRY RECORDED `complete`/`QUOTABLE` ON SEVEN STORES THAT READ `partial`, AND THE CHECKER NEVER OPENED A STORE (2026-12-15)

**Measured, read-only, 2026-12-15** (store paths from `script/m14/axis-b-type-coverage.ts` STORES;
`project_id <> '__schema__'` row of `brain_index_status`; no lock on any store).

- **Defect 1 — false store labels.** `axis-b-registry.json` recorded `storeStatus:"complete"` on all
  18 entries. Direct reads: **7 of the TOP-15 stores read `partial`** — typescript (12-09, 25 errors,
  derived data ABSENT: 0 role rows, 0 health rows, no FTS table), javascript (12-13, 12 errors),
  kotlin (12-13, 14 errors incl. 2 parse), rust (12-07, 1 parse), csharp (12-12, 8 errors; 1
  skipped file), dart (12-14, 37 parse timeouts; no health row, no FTS), r (12-13, 12 errors). The
  other eight read `complete` (java, swift, go, ruby, python, c, cpp, elixir; scala's entry measures
  the 281-file `.tmp-scala-lane` store, which is complete, NOT the new 20,463-file store which reads
  partial with 0 errors). **FIXED** in the registry: those seven carry `storeStatus:"partial"`,
  `state:"RECORDED-NOT-QUOTABLE"`, and a `partialReason` naming the measured cause.
- **Defect 2 — the checker was store-blind.** `script/m14/axis-b-coverage.ts` never opened a
  `brain.db`; it validated the registry against itself and printed "15 of 15 QUOTABLE" over a stale
  TOP-15 list holding `clojure` where the fleet instrument holds `r`. **FIXED** in the checker:
  TOP15 corrected, and `checkStoreOnDisk` now reads `brain_index_status.status` and pushes a
  PROBLEM when the registry disagrees or when a QUOTABLE entry's store cannot be read. After the
  fix it prints **7 of 15 QUOTABLE**.
- **Defect 3 — `--post` cannot promote `partial`.** Verified in `src/ast/parallel-indexer.ts`:
  `runPostProcessing` writes no status; `--post` on kotlin (1,405s, exit 0) and R (459s, exit 0)
  left both partial. This is the indexer's honest "derived half not provably complete" and is
  reported, not overridden.
- **Defect 4 — stale criterion text in R's entry.** criterion 2 said "2,171 of 2,344 lack
  reasonCode" (current: 77 of 2,406 = 17 empty-string symbol + 60 file-level null; 2,327 symbol + 2
  file carry one); criterion 3 said "328 rows bound ambiguous-name-only" (current: 546 rows with
  that `bindingBasis`, **0 bound**). **FIXED** in the registry; **25 r external rows lack
  `bindingPolicy`** recorded.
- **Defect 5 — go `coverage.net: 0.0`.** An artefact; recomputed 128,823/(314,300−61,190) = 0.509.
  **FIXED.**
- **Defect 6 — go wrong bindings from the same-package rebind.** `src/ast/go-same-package-rebind.ts`
  (`e1dfc01fa`, called at `parallel-indexer.ts:13853`) selects declarations by name only, with no
  kind filter and no qualifier check. Measured: **15,210 rows carry `bindingBasis='go-same-package-scope'`;
  2,674 carry a dotted `qualifiedType` naming another package, 7,129 target a method/property, 21
  are prod→test; provable union 8,138 (53.5%).** Source-verified examples and the fix are in
  `GOAL-STATE.md` ROUND 28 and `validation/go-lane/GO-SAME-PACKAGE-REBIND-DEFECT.md` (go-owner).
  **Status: OPEN — fix in flight.**
- **Defect 7 — swift's `CERTIFIED` contradicts its own `mislabelledGap`.** Its registry entry says
  criterion 1 "is NOT a pass — it is a mislabelled gap" (4,587 rows = 4,542 symbol + 45 file,
  policy `refused-r1-bare-leaf-unscoped`); store confirms. `decisionState` → **NOT-DONE**.
- **Defect 8 — criterion 2 read literally fails for every certified store with GAP > 0.** 0 GAP
  rows carry `metadata.bindingPolicy` in any of the eight stores (measured 2026-12-15). Recorded as
  an open reading decision; not silently rewritten.

---

## TEST-CLASS — THE ONE TEST-FILE CLASSIFIER MISSES REAL TEST DIRECTORIES (`Newtonsoft.Json.Tests`, `guava-tests`, `test_driver`, `integration_tests`) — MEASURED 2026-12-15

`src/ast/test-classification.ts` (the ONE canonical predicate, M57.T1/T5) flags a code file as a test
when a path segment is **exactly** one of `{test, tests, __tests__, spec, specs, e2e}`, or the filename
matches `.test.`/`.spec.`/`test_`/`spec_`/`_test`/`_spec`/`Tests?`-stem. It compares segments by
equality, so every directory whose name *contains* test vocabulary but is not one of those exact
strings escapes the flag.

Measured on the live stores 2026-12-15 (code files, `is_test_file=0`, per language):

| language | `is_test_file=0` under a test-shaped dir | segments |
|---|---:|---|
| csharp | 574 | `Newtonsoft.Json.Tests` |
| dart | 599 | `integration_tests` 449, `flutter_test` 37, `test_fixes` 36, `test_driver` 21, `integration_test` 21 |
| java | 124 | `guava-tests` 118, `test-super` 6 |
| kotlin | 4 | `exposed-*-tests` builds |
| javascript | 2 | `test-utils` |
| others | 0 | — |

Consequence (measured): `production-to-test-rebind.ts` reads `COALESCE(f.is_test_file,0)=0`, and
criterion 5 counts resolved production→test edges. C# has **2** resolved `decorates` rows from
`Src/Newtonsoft.Json.Tests/Issues/Issue0198.cs` (which carries `[Test]` and attributes) to class
`Test` — they are mislabelled sources, not cross-layer bindings. Dart 18, rust 28, go 22, python 4,
javascript 3 prod→test resolved rows exist in the same scan; only C#'s 2 are directly attributable to
this classifier blind spot (the other languages' prod→test rows come from files not in test-shaped
dirs).

**Not fixed here** because `test-classification.ts` is hashed into the M57 corpus-identity
`classifierEpoch`: changing the classifier turns T1/T4/T5 evidence RED until a re-index and
re-stamp (the M57 gate is designed to force exactly that). The fix shape is a directory predicate
that catches `*Tests`, `*-tests`, `*_tests`, `*_test`, `test-*`, `test_*` (with an allowlist for
genuinely non-test shapes like `test-utils`/`test_driver`) — to be done with a deliberate re-index,
not as an incidental change.

---

## CRITERION-7 — THE RECORDED WRONG RATES WERE STALE ON SIX STORES, AND THREE WERE MEASURED ON A DIFFERENT CORPUS THAN THE STORE OF RECORD (2026-12-15)

Round-29 reconciliation re-measured the wrong rate of every top-15 language read-only on its current
store. **The recorded rate was stale or corpus-mismatched on six, and the fleet bracket then printed
the wrong denominator on all of them:**

| language | recorded | re-measured (decided denominator) | the defect |
|---|---|---|---|
| typescript | 1/665,491 = 0.0002% | **33/825,690 = 0.0040%** (naive checker 337/825,690 = 0.041%) | recorded stale; 32 alias rows pick a nested member over a module-level export (`typescript-alias-rebind.ts:214-218 ORDER BY line_start LIMIT 1`); 336 of 337 naive wrongs are a checker blind spot (`import {X as Y}`) |
| java | 1/196,029 | **FAIL/UNPROVEN** | shipped store predates the untyped-receiver guard: **44.02%** documented pre-guard rate (3,639/8,266 compared at 4.40% coverage); checker covers 7 of 10 kinds, no CONTROL-OPEN arm; 4 known-wrong jimfs Feature rows; 520 extends→constructor, 814 overrides→property, 56 super→field, 48 this.* cross-owner |
| elixir | 4/4,062 = 0.10% | **14/3,960 = 0.354%** | old rate was a whole-store 12-09 figure; 10 new module-mismatch wrongs (`FilterPlug.call/2` → `Plug.StaticTest.call/2`), basis `r2-module-qualified-call-resolved-through-its-own-module` |
| swift | 75/3,727 = 2.01% | **75/8,326 = 0.901%** (63 genuine = 0.757%) | stale; same 75 rows over a 2.23x larger decided population; 12 are constructor false-WRONGS |
| python | 9/3,947 = 0.23% | **93/3,090 = 3.010%** | old rate was whole-store over resolved; receiver-root audit found 134 dotted r1 rows whose root is not imported — 89 wrong, 45 right (88 net new) |
| javascript | 108/2,341 = 4.61% | **20,023/57,403 = 34.9%** | the 4.61% was a lodash-store rate printed beside a React store; the stored denominator was resolved, not decided |
| c | 62/93,871 = 0.066% | **60/93,796 = 0.064%** (re-run, control 67/67) | fresh re-run on the current store (clean); GAP 7,662 remains a named corpus boundary |
| cpp | 102/70,744 = 0.14% | **not computable** | refutation-only checker: OK = 0 by design, so the rate is wrong/resolved, not wrong/(ok+wrong) |
| ruby | 45/4,833 = 0.931% | **20/4,596 = 0.435%** | rate 12-10 superseded by the 12-15 reindex; the 21/21 note was wrong in both halves and is withdrawn |
| go | 756/75,256 = 1.005% | **(pre-rebind, stale)** | rate predates the rebind; ~8,495 of 15,210 rebound rows are provably wrong |

**Fleet instrument bracket (FIXED 2026-12-15, commit `4e77990b1`).** `axis-b-type-coverage.ts:456`
printed `wrong / (judgedPopulation ?? resolved)` — wrong/examined — so go read `0.812% of 93,131`
where its contract rate is 756/75,256 = 1.005%. The bracket now divides by `decided`, labels it,
self-checks `ok+wrong==decided`, and falls back to `resolved, NOT decided` only with that label
(cpp). Every registry entry now carries `ok/decided/unverifiable/judgedPopulation`; `resolved` is
kept equal to `decided` per the registry's own `_fieldNote` with `storeResolved` holding the store
count.

**Cross-cutting defects recorded in the registry:** the four wrong-rate denominator violations
(`_denominatorAudit`), corpus-identity mismatches (javascript lodash-vs-React, swift
Foundation-vs-Alamofire, cpp nlohmann-vs-fmt, rust complete `.tmp-sa` vs partial STORES store,
typescript git-identity vscode), and the test-classification blind spot (DEFECT-LEDGER TEST-CLASS).
