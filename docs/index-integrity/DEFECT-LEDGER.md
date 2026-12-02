# Index & Cross-Language Defect Ledger

Measured against `backbencher-brain` at commit `20f13e058`, project
`1d3d57103be91b8f9716d70199fe28a3f39245d9`, 2026-12-01.

Every item below was measured, not inferred. Each carries the command or file/line
that produced it, so a fix is verifiable by re-measuring the same thing.

Status legend: `OPEN` · `FIXED` · `MEASURED-SOUND` (checked, no defect)

---

## A. Scope / discovery (root cause class)

| id | defect | evidence | status |
|---|---|---|---|
| A1 | `.bbignore` lacks `docs/**/evidence/` and `validation/**/*.json` | **before** 1,223 JSON files → 399,886 symbols (70.6% of the index; 64/64 parse errors were JSON). **after** both rules ADDED to `.bbignore`; composition re-measurement PENDING the full reindex (the lead owns that run — not claimed here). Scope verified by re-implementing bb's own discovery (same `ignore` pkg + .gitignore + .bbignore + skip dirs) and diffing current-vs-proposed over the live tree: 1,656 files dropped, 965 `.json` + 246 `.txt` + 131 `.err` + 108 `.log` + 100 `.out` + 84 `.exit` + 11 `.md` + 2 `.tsv` + 1 `.mod` + **8 source-shaped**, and all 8 are scratch fixtures under `docs/*/evidence/` (5 × `.cjs` query probes in `cross-lang/`, 3 × `.go` in `edit-safety/08-go-fixture-plan-shape/`). **No `src/`, `script/` or `test/` product source is removed by either rule.** Cross-check on the lead's concern about 32,386 file-level `imports` rows (`:rel:file:<path>:…`): of the 78,106 distinct paths those rows reference, **0** are under `docs/*/evidence/` and **0** are `validation/**/*.json`, so no import edge is orphaned by the new scope. | FIXED (rule applied; composition pending full reindex) |
| A2 | 196,443 symbols (34.7%) from `docs/*/evidence/`; 426,120 (75.2%) from json+markdown | `SELECT COUNT(*) ... f.path LIKE '%/evidence/%'` | OPEN |
| A3 | JSON is the majority payload: 44.9 MB `source_text` vs TypeScript 22.0 MB | `SUM(LENGTH(source_text)) GROUP BY language` | OPEN |
| A4 | 64 parse errors, 100% JSON (60 Timeout + 4 Max retries) | `brain_index_status.indexing_errors` | OPEN |
| A5 | Real index run = 4,057,708 ms (67.6 min); parse 255 ms/file | `brain_index_status.performance_stats.runs` | OPEN |

## B. Search / FTS

| id | defect | evidence | status |
|---|---|---|---|
| B1 | `brain_symbol_content_fts` = 0 rows (`_idx`/`_content`/`_docsize` all 0) | **FIXED** — before: `fts`=0 `_idx`=0 `_content`=0 `_docsize`=0 `_meta`=0 (rows). After `bb index`/`bb index --post`: `fts`=**566,491** `_idx`=**12,862** `_content`=**566,491** `_docsize`=**566,491** `_meta`=**1** (symbol_count=566,491). Equality criterion met EXACTLY: `SELECT COUNT(*) FROM brain_symbol_content_fts` = 566,491 = `SELECT COUNT(*) FROM brain_symbol WHERE COALESCE(line_start,0)>0 AND name NOT LIKE '/%/%'` = 566,491 | FIXED |
| B2 | `rebuildContentSearchIndex()` has no production caller; only `script/m19/` | **FIXED** — new `contentFts` post-processing phase in `src/ast/parallel-indexer.ts` `runPostProcessing` calls it (dynamically imported to avoid a static cycle into the search layer); it also runs on the incremental path via `bb index --post`. Verified firing on a 9-file fixture (21 rows of 21 symbols) and on this project (566,491 rows) | FIXED |
| B3 | 3 FTS triggers only `DELETE FROM _meta`; never insert | **FIXED in effect** — the triggers are unchanged BY DESIGN (they invalidate the readiness marker; `contentFtsSchema`'s comment says installation belongs to maintenance). The defect was that nothing ever INSERTED, which B2's phase now does. Latency evidence: `bb search --mode content "stampProvenance"` 2,804/3,083/3,514 ms → **1,853/2,047 ms**, same 2 results | FIXED |
| B4 | `brain_query_cache` = 0 rows | table count | OPEN |

## C. Relationships / derived phases

| id | defect | evidence | status |
|---|---|---|---|
| C1 | `_res_best` `CREATE TEMP TABLE ... ROW_NUMBER() OVER` needs ~50 GB transient; aborts `resolveRelationships` with `SQLITE_FULL` | **before** relationships phase FAILED, `{"code":"SQLITE_FULL"}` at `parallel-indexer.ts:7052`, ~848 s, peak free-space drop ~50,000 MB (`df -m /`; reproduced independently 2026-12-01 22:38-22:45 at 3.0 GB/min, releasing the temp on failure). Plan: `USE TEMP B-TREE FOR ORDER BY`; the join materialised **42,019,510 candidate pairs** for 105,168 edges (counted from the tables, not inferred). **after** window function REPLACED by the per-name aggregate + three indexed-seek plan already used by the I13 pass: `_res_pickname` (which NAME wins, key1) → `_res_tier` (winning `is_declaration` tier per name, key2) → `_res_bf`/`_res_bl`/`_res_ba` (lowest id at that tier per name+file, name+lang, name, keys 3-5) on UNIQUE indexes, then one indexed seek per edge. Peak intermediate is now bounded by the SYMBOL table, not by edges × candidates. **Equivalence proven, not argued**: `.tmp-probe/probe-c1-sample.mjs` runs the verbatim OLD window statement and the NEW statement over the same bounded sample of 198 distinct targets (193 after the path-shaped exclusion, 185 keys, including the high-fan-out names where the ranking keys compete) and compares every `(full, src_id) → (symbol_id, symbol_file)`: **0 disagreements, 0 missing, 0 extra, 0 symbol_file diffs**. The sample is bounded *because the old plan over the whole population IS the defect*. The 20,785 NULL-source rows are covered: key4 keeps RAW `f.language` (NOT a COALESCEd bucket — an `''` bucket would match rows the window left to the `s.id` tiebreak, silently changing bindings). **Full-pass measurement (phase ok|failed, peak drop, wall time) PENDING**: it is gated behind `_dt_best` (see C6) so one run can attribute success to C1 rather than dying on a known second defect. | FIXED (source + equivalence proven; full-pass measurement pending C6) |
| C2 | `is_cross_language = 1` on 0 of 1,577,443 edges | `SELECT COUNT(*) ... WHERE is_cross_language=1` | **FIXED** (0 → 2, both `import-path`; see I1-I3 and M3) |
| C3 | `bridge_mechanism` NULL on all 1,577,443 edges | `GROUP BY bridge_mechanism` | **FIXED** (NULL → 2 rows on `import-path`; vocab closed, see I2) |
| C4 | `brain_taint_flow` = 0 rows (downstream of C1) | table count | OPEN |
| C5 | `brain_analysis_finding`/`_occurrence`/`_run` all 0 | table counts | OPEN |
| C6 | Second instance of C1: `_dt_best` in `src/ast/import-resolution.ts` (stage 3c) built the same unbounded `ROW_NUMBER() OVER (PARTITION BY r.target_external, r.source_symbol_id …)` over a join of every unresolved dotted/colon edge to every same-named symbol. `r.id IN (SELECT rel_id FROM _dt_src)` does NOT bound it: `_dt_src` appends `${scopeClause}`, which is the EMPTY STRING on an unscoped run, so the scoped set is the whole unresolved population. Never fired only because the pipeline died at C1 first. | **FIXED** — replaced with the C1 technique: `_dt_pickname` → `_dt_tier` → `_dt_bf`/`_dt_bl`/`_dt_ba` on unique indexes → indexed seek into the UNCHANGED `_dt_best` apply. Peak intermediate is bounded by the SYMBOL table, not edges × candidates. Equivalence MEASURED, not argued: `.tmp-probe/probe-c6-sample.mjs` runs the verbatim old window and the new plan over the same bounded sample — **347/347 keys, 0 disagreements, 0 missing, 0 extra, 0 symbol_file diffs** (a 169-target sample gave 135/135 likewise). Cardinality also matched (135 = 135) via `DISTINCT`, since `_dt_src` is per-rel_id and two edges can share `(full, src_id)`. RAW `f.language` preserved (no COALESCEd bucket) — verified safe here because `brain_file.language` has 0 NULL / 0 empty across 50 distinct values. **Inventory: 0 executable `ROW_NUMBER` remain anywhere in `src/`** (all 7 grep hits are comments); C1 and C6 were the only two | FIXED |
| C7 | Full-pass `resolveRelationships` has no measured completed wall-time: the old code always died at C1 (~848 s, SQLITE_FULL), so the honest cost of the strategies AFTER the crash point has never been observed. A clean uncontended `bb index --post` spent **>3,400 s (>56 min) still inside `[1/10]`** and was stopped by the measurement harness's own timeout, not by a fault. | **MEASURED — bounded, not pathological, but not yet completing.** During the 56 min: CPU 100% busy (computing, not lock-waiting), RSS **flat at 932 MB** for the whole run (no leak, far below the 15 GiB ceiling), **only 2 SQLite temp files** open and small (no temp b-tree spill), disk free dropped **1,485 MB total** and drifted ~1 MB/10 s. `dmesg` shows **0** OOM/killed-process entries. So: C1/C6 bound TEMP space successfully (1,485 MB against a ~50,000 MB baseline), and the remaining cost is CPU in the strategy stack itself. Status: OPEN (performance), severity below C1 — a slow completion is a performance problem, a 14-minute death was a correctness problem | OPEN |
| C6 | **Second instance of the same defect, found by sweep while fixing C1**: `_dt_best` in the dotted-target pass repeats the identical unbounded window — `ROW_NUMBER() OVER (PARTITION BY r.target_external, r.source_symbol_id ORDER BY (s.name=m.full) DESC, COALESCE(is_declaration,0) ASC, same-file DESC, same-language DESC, s.id ASC)` | `src/ast/import-resolution.ts:1244` (statement starts 1237). Same ranking, same shape, same missing bound as C1; only partially bounded by `r.id IN (SELECT rel_id FROM _dt_src)` and by `_dt_src`'s `<scopeClause>` — which is EMPTY on an unscoped full run, making it the same O(all edges × candidates) problem. Never observed because the pipeline dies at C1 first; expected to be the next `SQLITE_FULL` once C1 lands. Routed to the import-resolution owner (FIX-B), not fixed here (out of this task's write scope). | OPEN (routed) |

## D. Resolution quality

| id | defect | evidence | status |
|---|---|---|---|
| D1 | **MIS-STATED as originally written** — "31,824 TS rows in `brain_import` but 0 TS `imports` edges" is wrong: TS `imports` edges are **not** zero. Corrected: 32,479 total `imports` edges = **32,386 file-level** (`source_symbol_id` NULL, id keyed `:rel:file:<path>:…`) + 93 symbol-level; 5,723 carry a target. The "0" came from joining `brain_relationship.source_symbol_id → brain_symbol`, which every file-level row fails **by construction** — the same class of error D5 records. Of the 32,386 file-level rows only **31,649 are TypeScript**; the rest are java 63, rust 5, cpp 5, graphql 5, c 4, tsx 4, plus single-digit perl/php/swift. | misleading query: `SELECT f.language, COUNT(*) FROM brain_relationship r JOIN brain_symbol s ON s.id=r.source_symbol_id JOIN brain_file f ON f.id=s.file_id WHERE r.relationship_type='imports' GROUP BY f.language` → TS absent. Corrected: count file-level rows by parsing the `:rel:file:` anchor / `source_external` instead of joining a source symbol | CORRECTED (defect as written is withdrawn; the real D1 gap is the resolution column, tracked as D2/D3) |
| D2 | imports 82.3% unresolved; internal 0 of 10,672 resolved | **FIXED** — before: 0 of 10,672 internal rows had `resolved_symbol_id`. After: **8,741 of 10,672 = 81.9%** resolved (prototype predicted 8,736; the 8,741 includes the barrel-re-export path). Remainder is declared, not silent: **637** specifiers name no indexed file (mostly `.lead-probe/` snapshots whose `./engine` etc. were never indexed), **1,294** resolve to a file that declares no symbol of the imported name. Resolver: `resolveImportLane` in `src/ast/import-resolution.ts` (specifier → file via Node/TS extension+index resolution → declared symbol, with a one-hop barrel follow) | FIXED |
| D3 | `package_name` NULL on all 21,945 external import rows | **FIXED** — before: 0 of 21,945 populated. After: **21,945 of 21,945 = 100%**. `packageRootOfSpecifier`: `node:fs` keeps its scheme, `@scope/pkg` keeps two segments, `web-tree-sitter` → itself, GitHub Action refs (`actions/checkout@v4`) kept whole rather than truncated to `actions` | FIXED |
| D4 | calls 45.4% global unresolved; TS 57.0% resolved; `src/` 65.7% | grouped counts | OPEN |
| D5 | 241,786 edges (15.3%) have `source_symbol_id IS NULL`; edge id encodes the dropped source | sample rows | OPEN |
| D6 | of 300 sampled sourceless edges only ~9% repair-able (~22k); ~91% legitimately external | sampling | MEASURED-SOUND (bounds the fix) |
| D7 | 405,102 duplicate edge groups keyed (src,tgt,type,line) ≈26% redundancy | grouped count | OPEN |
| D8 | 2,488 self-edges incl 672 `contains` (cyclic containment) | count by type | OPEN |
| D9 | `decorates` 0/6, `part_of` 0/3, `mixes_in` 1/1, `renders` 2/0 — kinds unimplemented | resolution matrix | OPEN |
| D10 | 1,022,373 edges (64.8%) at confidence 1.0 regardless of correctness | `GROUP BY confidence` | OPEN |
| D11 | 8,140 qualified_names in multiple rows (`Row.target` ×59, `t` ×51) | grouped count | OPEN |
| D12 | 30,727 symbols with names ≤2 chars (`id` ×9,669) | grouped count | OPEN |

## E. Semantics / embeddings

| id | defect | evidence | status |
|---|---|---|---|
| E1 | docstrings on 89 of 566,491 (0.016%) | count | OPEN |
| E2 | `is_declaration` populated on 2 of 566,491 | count | OPEN |
| E3 | 11,777 of 76,367 classes have a vector (15.4%) | join count | OPEN |
| E4 | reconcile selects `WHERE entity_id IS NULL` with no kind/lang filter; 414,301 queued, ~86% non-code | queue measurement | OPEN |
| E5 | `last_embed_outcome.dropped` = 78,747 | `brain_project_meta` | OPEN |
| E6 | 6,141 `content_hash` values on >1 row (167,143 distinct over ~182k) | grouped count | OPEN |
| E7 | 117 `local-word-vectors-v3` (50-dim) rows coexist with nemotron 4096-dim | `GROUP BY model,dim` | OPEN |
| E8 | `similarity_threshold` universally 0.7 | `GROUP BY` | OPEN |
| E9 | nemotron coverage ~196,828 of 566,491 at measurement; reconcile still running | live count | OPEN |

## F. Enrichment

| id | defect | evidence | status |
|---|---|---|---|
| F1 | `inferredAt` identical (1796116650828) on 1,335,657 edges — never re-ran incrementally | `json_extract` grouped | OPEN |
| F2 | criticality: low 1,135,129 (72%) / high 166,703 / medium 33,825 / null 241,786 | grouped | OPEN |
| F3 | "high" criticality attaches to symbols named `dump`, `main` | sample | OPEN |
| F4 | `frequency` malformed: `one_of_0` (189,877), `one_of_212` (16,112) | grouped | OPEN |
| F5 | `core→unresolved` 181,144; `test→core` only 939 | grouped | OPEN |
| F6 | 57 security flows all `tier=leads`/`state=lead`, no promotion; sinks 57/57 resolved | grouped | MEASURED-SOUND (healthiest table) |
| F7 | exactly 1 annotation in the whole index | count | OPEN |

## G. Classification / metadata

| id | defect | evidence | status |
|---|---|---|---|
| G1 | markdown table headers become `class` (`'Tool/Use when/Mutates files?'`); headings become `type` — 3,184 fake classes + 8,764 fake types | sampled rows | OPEN |
| G2 | 327 symbols per JSON file avg; three files at 16,395 each | top-N query | OPEN |
| G3 | 3 near-identical graph dumps ≈49k symbols; `deps-new-index.json` stored 3× at 9,885 | top-N | OPEN |
| G4 | 97.1% of symbols at complexity ≤2 (JSON keys counted) | histogram | OPEN |
| G5 | framework misclassified: `drizzle` on `build-shims/bun-sqlite-stub.ts`, `react` on `script/verify-contracts.ts` (react/zustand absent from package.json) | sampled rows + package.json | OPEN |
| G6 | `is_documentation` and `is_config_file` NULL on all 8,213 files | column counts | OPEN |
| G7 | `languages_detected`/`frameworks_detected` NULL in `brain_index_status` | row read | OPEN |
| G8 | 55 symbols span >5,000 lines (max 18,725) | range query | OPEN |
| G9 | 23 files yield 0 symbols | count | OPEN |
| G10 | recorded perf bottlenecks are script helpers (`derivePythonTruth` 839), not product paths | `brain_project_health` | OPEN |
| G11 | `circular_dependencies` and `contract_drift` both `[]` | row read | OPEN |
| G12 | `script/bench/fixtures/proj/test/cart.test.js` indexed as a real test file | path inspection | OPEN |

## H. Self-parse / parser health

| id | defect | evidence | status |
|---|---|---|---|
| H1 | 24 files contain "bypassing broken node", incl. `src/ast/project-index.ts` (2,314 lines → only 133 symbols) | `error_report LIKE '%bypassing%'` | OPEN |
| H2 | 133 files with syntax errors: ts 62, bash 21, json 19, c 12, md 7 | `GROUP BY language` | OPEN |
| H3 | `src/` 6,770 of 14,432 symbols have `source_text`; src/ calls 65.7% resolved | joins | OPEN |
| H4 | top call targets are stdlib: `join` 27,780, `push` 21,141, `String` 15,774 | grouped | OPEN |

## I. Cross-language (the backbone)

| id | defect | evidence | status |
|---|---|---|---|
| I1 | cross-language UPDATE was **423 lines after** the throwing `_res_best` (`CREATE TEMP TABLE ... ROW_NUMBER() OVER`, needs ~50 GB transient) inside one `try` whose single `catch` logs and **rethrows** → the write never executed on any run that completed | `SELECT COUNT(*) WHERE is_cross_language=1` = **0** of 1,577,443; control-flow trace | **FIXED** |
| I2 | if the flag were set, 52,023 edges qualify — dominant class is stdlib name collision (`join` 12,581, `add` 3,867, `writeFileSync` 1,489) matched TS→JS | predicate replay + name histogram; probe `script/bench/probe-xl-evidence.ts` re-measures it at **52,075** | **FIXED** (stamp deleted, not disabled) |
| I3 | TS→Python "cross-language" edges bind `main` → `ROOT` across unrelated scripts (pure name collision) | sampled rows; `split` 3,387 / `pop` 1,922 / `load` 1,099 | **FIXED** |
| I4 | the real engine (`CrossLanguageIntelligence`, ~2,000 lines + persister) is **never called by `bb index`**; only by `script/m12`/`script/m65` verification scripts | `grep persistToDatabase` / `analyzePolyglotProject` | **NOT WIRED — deliberately, see I9** |
| I5 | `CrossLanguageIntelligencePersister` imported at `parallel-indexer.ts:32` and never used — dead import | grep | **FIXED** (import removed) |
| I6 | `bb_cross_language` reports `crossRowCount: 0` per copy; honest tool, empty store | live call | MEASURED-SOUND (tool is correct) |
| I7 | absence is not declared: `status: complete` coexists with a thrown relationship-resolution exception, so "none exist" and "could not compute" are indistinguishable | status row + log | **FIXED** (own phase + persisted outcome + both surfaces) |
| I8 | genuine cross-language surface is near-zero here (only vendored `.wasm`, gitignored `.go`); a correct implementation would find tens of facts, not thousands | filesystem check | MEASURED-SOUND (confirmed: **2**) |
| I9 | `CrossLanguageIntelligence.analyzePolyglotProjectFromDB` reconstructs EVERY relationship's `source.language`/`target.language` as the literal string `"unknown"` (`cross-language-intelligence.ts`, the `crossLanguageRelationships` map). Its persister decides cross-language with `source.language !== target.language`, so wiring it into `bb index` would write `is_cross_language = 0` on every row and a NULL bridge — a no-op that looks like a derivation. Its name-based arms (HTTP endpoint matching, database-entity matching) ALSO have no falsification step | source read + persister line 211 | **OPEN** (blocker on I4) |
| I10 | `brain_relationship.source_symbol_id` is NULL on 241,786 edges (ledger D5), and a sourceless edge **cannot participate in any language derivation at all** — the cross-language predicate joins through the source symbol. So even a correct cross-language pass cannot describe the file-level edges (`part_of`/`imports`/`exports` emitted at file scope), which is why `#include` edges for the C macro fixture were unusable as evidence | `SELECT COUNT(*) WHERE source_symbol_id IS NULL` = 241,786; fixture `part_of` rows carry `metadata.fileLevel` but no source id | **OPEN** (upstream of I1/C-series) |
| I11 | cross-language evidence is **derived only**, and the incremental path never recomputed it: `runBoundedPostProcessing` had no cross-language or macro step at all, so a `--changed` refresh left both columns stale (the "derived data goes stale after --changed" class this function exists to close) | `grep cross_language` over `runBoundedPostProcessing` body = 0 hits before this fix | **FIXED** (scoped arm added, phase `crossLanguage`) |
| I12 | the P0-2 `applyP02CrossLanguageDegrade` exempt list named `import-path`/`ffi`/`generatedFrom` but **not** the binding basis written by an include-graph-backed macro resolution, so a correct, evidenced macro binding was floored to 0.5 `inferred`/`name-only` — re-creating exactly the J3 asymmetry one layer down | fixture `b.cpp` stored 0.5 / `name-only` / `macroBindingBasis: include-graph:direct` on the first run of the fixed pass | **FIXED** (`include-graph` added to the exempt list) |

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

| id | defect | evidence | status |
|---|---|---|---|
| J1 | all three `CHECK(...)` calls bind to `decoy.h:CHECK`, ignoring the include graph — `a.c` and `b.cpp` are wrong | `bb_graph` callers of decoy CHECK = 3 | **FIXED** (decoy = 1, util = 2) |
| J2 | `a.c` is stored at **confidence 1.0** with `evidenceClass: usage_contextual`, declaring no unknown, despite being wrong | row read | **FIXED** (0.95 `structural`, unknown declared) |
| J3 | `b.cpp` gets 0.5 with `bindingBasis: name-only` — inconsistent: the same wrong binding is "certain" for `.c` and "inferred" for `.cpp` | row read | **FIXED** (same evidence → same 0.95/structural in both) |
| J4 | include graph is not consulted for macro resolution | design reading | **FIXED** (direct → transitive → preprocessor order) |
| J5 | **the include graph ALREADY EXISTED and was correct** — `brain_import` held exactly `a.c->include/util.h`, `b.cpp->include/util.h`, `d.c->include/decoy.h` — but nothing in the resolution pipeline read it. The fix is a resolution pass, not a new graph | `SELECT * FROM brain_import` on the fixture (3 rows, all correct) | **MEASURED-SOUND** |
| J6 | the file-scope `part_of` edges the C analyzer emits per `#include` carry `source_symbol_id = NULL` (same class as D5/I10), so the include graph is not reachable by joining edges — only through `brain_import` | fixture: 3 `part_of` rows, all `source_symbol_id IS NULL`, `metadata.fileLevel = 1` | **OPEN** (upstream; the macro pass reads `brain_import` instead) |
| J7 | the name resolver's tie-break for a repeated macro name is `MIN(id)`, and ids are `${file}:${name}:${line}` compared as TEXT — so among two headers defining `CHECK`, `decoy` sorts before `util` and WINS for every translation unit in the project | fixture: all three `CHECK` calls bound to `decoy.h` before the fix | **FIXED** by the include-graph pass (it is the last word on a macro target) |
| J8 | confidence for a macro call tracked the LANGUAGE, not the evidence: `real-c-analyzer.ts` emitted `calls` at `confidence: 1.0`, `real-cpp-analyzer.ts` floored via `metadata.evidenceClass = conf >= 1 ? "structural" : conf >= 0.85 ? "usage_contextual" : "inferred"`, and neither consulted the include graph. Two analyzers, two answers, one fact | fixture rows before: `.c` 1.0 `usage_contextual` / `.cpp` 0.5 `inferred` `name-only` | **FIXED** (the pass writes both; a name-only fallback is floored to 0.5 with the unknown declared in BOTH languages) |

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

| id | defect | evidence | status |
|---|---|---|---|
| K1 | `resolveRelationships` has **8 resolution strategies**, and the four that run *before* `_i13`'s authoritative plan contribute a combined **0.44%** of resolvable edges. Two of them (`r1`, `r2`) are effectively **dead code** on a real corpus. | Replay of verbatim SQL over the full 1,577,443-edge population (`node /tmp/r1b/s0.mjs`): `r0own` (own-file qualified name) = **261** changes; `r0ownName` (own-file bare name) = **8,103**; `r1` (project-wide qualified name) = **118**; `r2` (unique bare name) = **13**. Total 8,495 of 1,577,443 = 0.54% of all edges, 124 of 286,853 = 0.04% for the two *project-wide* strategies the file calls "Strategy 1" and "Strategy 2". Cause: strategy 2 requires `_res_name.cnt = 1`, but `_res_name` is built `SELECT name, id, … COUNT(*) OVER (PARTITION BY name) FROM brain_symbol` (`parallel-indexer.ts:6739-6744` (current HEAD)) — one row per **symbol**, not per name — so `cnt = 1` is true for a name only if exactly one symbol in the project carries it. On this corpus 18,480 names have >1 symbol and the rest are single-file occurrences already claimed by `r0ownName`. `r1` is near-zero because a stored `qualified_name` is file-stem-prefixed (`t0128_engine.ASTEngine.LanguageAnalyzer`), so a raw `qualified_name` equality almost never matches — a fact the file's own comment at `6912-6916` states. | OPEN |
| K2 | **`frequency` and `criticality` are not enrichment of an edge — they are a second copy of one number** (the target's in-degree), stored 1,577,443 times. `frequency` = `` `one_of_${inDeg}` `` and `criticality` = a two-threshold bucket on the *same* `inDeg`, computed per row inside `processBatch` from a project-wide `Map` (`brain-relationship-enrichment.ts:254-267` builds it, `:479-485` writes it). It carries **zero per-edge information**: every edge into one target gets the identical value, so the field encodes the target's fan-in and nothing about the edge. | `SELECT COUNT(*) FROM (SELECT target_symbol_id … GROUP BY target_symbol_id HAVING COUNT(DISTINCT criticality)>1)` → **0** targets with mixed criticality (i.e. criticality is a pure function of the *target*). `frequency` has only **217 distinct values across 487,030 distinct targets** — the 217 values are the in-degree counts that exceed 1. Spot-check of the literal identity: `one_of_2` covers 832,517 rows / 416,455 targets (avg 2.0 each ✓), `one_of_20994` covers 15,221 rows / **1** target, `one_of_212` covers 16,112 rows / 76 targets. `parallel-indexer.ts:7378`-era code and `brain-relationship-enrichment.ts:117-118` state the thresholds (`>=50` high, `>=10` medium) are "a product decision, not a measurement". | OPEN |
| K3 | **D/F2's "high criticality" is an artefact of stdlib name collision, and the field is computed off the wrong distribution.** The `inDeg` used is *global project* in-degree, but `target_symbol_id` resolution (D4: 45.4% unresolved, `join`→27,780) binds JS/TS stdlib calls by bare name. So the top "critical" symbols are `join` (27,770), `push` (20,994), `String` (19,872), `get` (10,319) — reporter methods and Array prototype methods, not architecture. This makes **166,703 edges (10.6% of the corpus) labelled `high` criticality** for pointing at `Array.prototype.join`. | `SELECT s.name, s.symbol_type, indeg … WHERE criticality='high' ORDER BY indeg DESC` → `join`/constant/27,770, `push`/variable/20,994, `String`/function/19,872, `get`/method/10,319. The symbol types are the tell: `join` and `push` are stored as `constant`/`variable`, i.e. *occurrence* symbols, not declarations — they win the in-degree race because they are the most textually frequent leaf names in the corpus. | OPEN |
| K4 | **`frequency = one_of_0` is written for edges whose target is unresolvable, asserting a measured in-degree of zero where no measurement was possible.** `inDegreeMap.get(row.target_symbol_id) ?? 0` collapses "target is NULL because resolution failed" and "target is a real symbol with zero in-edges" into the same output `0`. A `one_of_0` on an *external* reference is unfalsifiable-but-asserted data, exactly the class the file's own header (`:42-43`) claims to have removed for `layerFlow`. Measured: **all 189,877 `one_of_0` rows are `target_symbol_id IS NULL`** — the `0` never means a resolved symbol, always means "not resolved". | `SELECT … GROUP BY (target_symbol_id IS NULL), frequency WHERE frequency='one_of_0'` → `unresolved: 189,877` and **zero** resolved rows. The unresolved branch is `const inDeg = inDegreeMap.get(row.target_symbol_id) ?? 0` (`brain-relationship-enrichment.ts:479`). **FIXED** — `frequency` and `criticality` are now computed from `measuredInDeg = targetResolved ? (inDegreeMap.get(...) ?? 0) : null` (`brain-relationship-enrichment.ts:511-519`), and written ONLY when a measurement exists: an unresolved target carries no `frequency`/`criticality` key at all, which every reader already renders as absence (`parseEnrichment` skips absent keys; the marker renderer suppresses them; `describeFrequency('one_of_0')` now reads `in-degree unknown` instead of the old false `no referring rows`). The `one_of_0` special cases in both the writer and the reader are documented as legacy-row handling. **Before -> after, measured end-to-end** on `/tmp/r1b/k4fx` (`bb index --no-setup`, then read the raw `metadata` column): the RESOLVED `calls` edge keeps `"frequency":"one_of_3","criticality":"low"`; the UNRESOLVED `calls` edge (`target_symbol_id` NULL) now stores `layerFlow: core->unresolved` and **no** `frequency`/`criticality` key — previously it would have asserted `one_of_0` / `low`. Six unit checks on the render path pass (`/tmp/r1b/k4check.mjs`: `one_of_0 -> in-degree unknown`, absent frequency never invented, etc.). Note the population this stops asserting about is exactly the 189,877 unresolved edges measured in the defect. |
| K5 | **`layerFlow` is 76% the constant `core→core` and its layer input is a 4-branch path substring match, absent for 65% of edges by construction.** `layer` is assigned by literal `pathLower.includes("/ui/")`, `"/db/"`, `"/services/"`, `"test"`, etc. (`parallel-indexer.ts:4701-4725`) — there is no config, no package graph, no import analysis. Measured symbol layers: `core` **506,373** (89.4%), `test` 60,034, `db` **63**, `service` **21**. So `core→db` is 555 edges and `core→service` is **1** edge in the whole 1.58M-edge index; the "layer analysis" is one value plus a test flag. | `SELECT layer, COUNT(*) FROM brain_symbol` → core 506,373 / test 60,034 / db 63 / service 21. `SELECT json_extract(metadata,'$.layerFlow'), COUNT(*) FROM brain_relationship` → `core→core` 1,020,211 (64.7%), `null` 241,786, `core→unresolved` 181,144, `test→test` 123,778. A path-substring match cannot recover service boundaries that live in `package.json`/imports, which is why `db`/`service` are ~0. | OPEN |
| K6 | **`layerFlow` and `criticality` drift from their own inputs without any staleness marker.** The values are *recomputed and stored* but nothing ties them to a generation other than `inferredAt` (F1: one frozen value on 1,335,657 edges). `inferredAt` is overwritten on every pass even when every other key is unchanged — the "no-op filter" at `:509-519` compares computed vs stored keys and skips the write, so `inferredAt` is *not* bumped for an unchanged row, which means **`inferredAt` cannot date the layer/criticality input it used**. Re-measured: stored `frequency` still agrees with live in-degree for 1,145,780/1,145,780 rows (`stale: 0`) **because the pass is a fixed point over an unchanged graph** — the defect is that a *stale* value is indistinguishable from a fresh one, not that the value is currently wrong. | Formula at `brain-relationship-enrichment.ts:254-267` (in-degree Map), `:479-485` (both fields), `:509-519` (no-op filter). `SELECT … stored frequency <> 'one_of_'||actual_indeg` → **0 / 1,145,780** now; F1 records `inferredAt` identical on 1,335,657 edges from a single timestamp `1796116650828`. INFERENCE: the first incremental run that changes the graph will leave these fields correct-or-stale with no way to tell which. | OPEN |
| K7 | **"Strategy 3" (dotted-suffix resolution) resolves 0 edges — it is dead code, and its `_res_qsuffix` table is still built at full cost.** `_res_qsuffix`/`_res_qsuffix_own` are populated by a `WITH RECURSIVE` idiom that emits every dotted **suffix** of every `qualified_name` (`parallel-indexer.ts:6932-6970`) — **2,293,976 rows** of temp table — and then joined against `target_external` for dotted targets. Measured: `SELECT COUNT(*) … EXISTS(SELECT 1 FROM _res_qsuffix z WHERE z.suffix = r.target_external)` over the 58,362 unresolved dotted targets on the replay corpus = **0**. The `UPDATE` (`:6984-6996`) and `r3own` (`:6971-6982`) therefore report `changes = 0` on every run. | Replay harness `/tmp/r1b/s2.mjs` (verbatim resolver SQL, read-only source copy): `unresolved dotted: 58,362`; `_res_qsuffix rows: 2,293,976`; **`matching targets: 0`**. Why: the recursion emits only suffixes at `'.'` boundaries *within* `qualified_name` (`substr(rest, instr(rest,'.')+1)`), and on this corpus the dotted `target_external` population is dominated by URL/path-shaped references (`https://github.com/…/README.md`, `docs/data/public-tools.json`) that can never equal a symbol `qualified_name` suffix. The strategy's own comment (`:6918-6929`) records it was written for a *different* corpus (`ASTEngine.LanguageAnalyzer`); it no longer fires. Cost still paid: two recursive CTEs + two indexes + 2.29M-row temp table per index run, to bind nothing. | OPEN |
| K8 | **The authoritative `_i13` pass has no `IS NULL` guard, so it silently discards the own-file bindings the three passes immediately above it were added to fix.** Every other strategy in the function is gated `AND brain_relationship.target_symbol_id IS NULL`; the `_i13` apply step is `UPDATE brain_relationship SET target_symbol_id = p.target_symbol_id … WHERE brain_relationship.id = p.rel_id` (`parallel-indexer.ts:7496-7502`) with **no** such predicate. `_i13_pick` is built from *all* bare-name edges, so any edge the own-file strategies (`r0ownName`, `:6867-6877`; `r3own`, `:6971-6982`) just bound to its own-file declaration is eligible to be overwritten by the project-wide `MIN(id)`-ranked pick. That is the exact regression the `M14 clause 4` comment at `:6820-6829` says the own-file passes exist to prevent — the comment claims "the project-wide statements that follow are untouched and still fire for every row they fired for **before, because they require `target_symbol_id IS NULL`**", which is true of `r1`/`r2`/`r3` but **false of `_i13`**. | Measured on the replay corpus by rebuilding `_i13_pick` verbatim (`/tmp/r1b/s3.mjs`): `pick_rows 480,676`, `would_rewrite 292,469`, **`overwrites_existing 155,754`** — i.e. 155,754 edges that already hold a resolved target are re-pointed by `_i13`. Of those, the own-file-vs-moved split is in K9. | OPEN |
| K9 | Consequence of K8, **measured and narrower than the comment suggests**: `_i13` does not move an edge away from its own-file binding (so the M14 clause-4 work is not undone), but it does re-point **155,754 already-resolved edges** using a *second, different* tie-break than the passes above it — `MIN(id)` per `(name,file)` at `:6839-6842` versus the 3-stage tier/file/lang plan at `:7304-7364`. Two ranking rules claim the same row in one function; the later one wins silently and reports no conflict. | Split measured in `/tmp/r1b/s6.mjs` over the 155,754 overwritten rows: `cur_is_own_file 58`, `pick_is_own_file 58`, **`moves_away 0`, `moves_to 0`** — i.e. own-file accuracy is *not* lost (this disproves the stronger reading of K8). `src_id_null 81,214` / `src_missing 81,214` — 52% of the overwritten population is the sourceless-edge class already recorded as D5, where `_i13_src.src_file` is NULL so the same-file tier is unreachable and only the language/project tiers decide. | OPEN |
| K10 | **Deleting a file leaves the surviving files' edges permanently less resolved than a fresh index, and `--changed` does not repair it: the "derived: skipped-unchanged" short-circuit fires because no file was *parsed*.** After a delete there is nothing to parse, so the bounded derived-data pass never runs — but the delete itself changed the resolution input (an FK `ON DELETE SET NULL` re-pointed every inbound edge to NULL, and the *candidate set* the resolver ranks against shrank by one file). The store therefore converges to a state that a fresh index of the identical source never produces. | Fixture `/tmp/r1b/fx`: `util.ts` (`export function helper(x:number)`), `b.ts` (`export function helper(y:string)`), `a.ts` (`import {helper} from "./util"; helper(41)`). Full index → `a.ts` call bound to `…:b.ts:helper:1` (already wrong — see K12). Then `rm b.ts` + `bb index --changed`: stdout reports `derived: skipped-unchanged (no files parsed, so no derived pass ran)` and the edge becomes `target_symbol_id: null`. A **fresh full index of the same remaining source** (`/tmp/r1b/fx2`, `bb index --no-setup`) binds it to `…:util.ts:helper:1`. Two DB states for one source tree. Repro: `BB_DATA_DIR=/tmp/r1b/data-fx node bin/bb index --changed --no-setup` then `SELECT target_symbol_id FROM brain_relationship WHERE relationship_type='calls'`. Responsible: the no-files-parsed short-circuit in the derived-phase gate (`parallel-indexer.ts`, "derived: skipped-unchanged"), which treats "0 files parsed" as "graph unchanged" although a delete changes the graph without parsing. | OPEN |
| K11 | **`--changed` reports success while leaving the graph strictly worse than a full index: `is_cross_file`/`confidence`/`metadata` are not recomputed for rows the delete affected.** Same fixture as K10: the row survives with its old `confidence` (0.9 — a value that belonged to the *b.ts* binding) while holding `target_symbol_id = NULL`. A caller reading `confidence` sees "90% sure" on an edge that is now unattached. | `/tmp/r1b/q2.mjs` on `/tmp/r1b/data-fx/…/brain.db`: `SELECT target_external, target_symbol_id, confidence FROM brain_relationship WHERE relationship_type='calls'` → `helper | null | 0.9`. A fresh index of the same source gives `helper | <util.ts:helper:1>` — so the stale `0.9` is not merely imprecise, it is attached to the wrong state. | OPEN |
| K12 | **A `SIGKILL` during the derived phases leaves a store that certifies `status: complete` while the phases after the kill never ran — and no later run ever repairs it, because the file-hash comparison says "already up to date".** `brain_index_status.status` is written `complete` at the point the *symbol store* lands (`parallel-indexer.ts` phase 5), i.e. **before** phases 6-10 (integrity/freshness, vector blobs, `ANALYZE`, and the post-embedding health check). Kill between the two and the DB carries a completion claim for work it never did. The next `bb index` short-circuits on file hashes (`derived: skipped-unchanged`), so the missing phases are never re-run and the false claim is permanent. | Fixture `/tmp/r1b/kx` (81 files). Repro: `BB_DATA_DIR=/tmp/r1b/data-kx2 node bin/bb index --no-setup &` then `kill -9` when the log prints `[6/10] integrity & freshness…`. Measured on the crashed store (`/tmp/r1b/data-kx2/…/brain.db`): `brain_index_status` → `{"status":"complete","total_files":81,"total_symbols":244,"total_relationships":366}`; but `SELECT name FROM sqlite_master WHERE name='sqlite_stat1'` → **empty** (the `ANALYZE` phase never ran; the healthy control `/tmp/r1b/data-kx` has `sqlite_stat1` with **63 rows**). Re-running `bb index --no-setup` against it prints `✓ nothing to index — already up to date (81 unchanged …)` / `parsed nothing — no files needed parsing` and **`sqlite_stat1` is still absent afterwards**. So the incomplete phase is not merely unrecorded — it is now unreachable without `--force`. | OPEN |
| K13 | **`SIGKILL` leaves a stale `.index.lock` whose `pid` is dead, and nothing in the recovery path distinguishes "held" from "abandoned".** The lock is a plain JSON file (`{"schemaVersion":2,"pid":…,"host":…,"token":…,"startedAt":…,"startTicks":…,"kind":"index"}`) with no atomic-unlink-on-signal path, so `kill -9` always orphans it. It is *not* fatal — the next run does reclaim it (measured below) — but between the crash and that run, the store is locked with a token that provably belongs to a dead process. | After the K12 kill, `/tmp/r1b/data-kx2/projects/8eaa5fa5…/.index.lock` exists with `"pid":3190684`; `ps -p 3190684` → **not running**. A subsequent `bb index --no-setup` **does** clear it (lock removed after the run) — so this is a *recoverable* orphan, recorded because it is on the durability path and because the file survives the crash with a live-looking token. Recorded as recoverable, not as a blocker. | OPEN (recoverable) |
| K14 | **The crash-consistency story is otherwise sound: no torn rows.** After killing inside the derive phase, `PRAGMA integrity_check` = `ok`, and all three referential classes a partial store could corrupt were **zero**: no dangling `target_symbol_id`, no embedding whose symbol is gone, no symbol whose file is gone. | `/tmp/r1b/q2.mjs` on the crashed store: `rel_dangling_tgt 0`, `orphan_emb 0`, `orphan_sym 0`; `PRAGMA integrity_check` → `ok`. The 200 `source_symbol_id IS NULL` rows are the ordinary sourceless-edge class (D5), not a crash artifact — the healthy control has the same shape. This bounds K12/K13: the corruption is a **false completion claim**, not data loss. | MEASURED-SOUND |
| K15 | **Killing during the *parse* phase (before the store commits) leaves an empty-but-valid DB, which is the good case — but the `.index.lock` and the WAL both survive.** Recorded so the two crash windows are distinguishable: pre-store kill loses only work, post-store kill produces the K12 false claim. | First kill (during `parallel worker pool` startup, `/tmp/r1b/kx_run.log`): `brain.db` 4,096 bytes, `brain.db-wal` **1,347,272 bytes**, `.index.lock` present, `integrity_check` `ok`, and `brain_file`/`brain_symbol`/`brain_relationship`/`brain_semantic_embedding` **all 0 rows**. A follow-up `bb index` re-indexed all 81 files successfully (5.0s, 244 symbols, 366 relationships). | MEASURED-SOUND |
| K16 | **D7's WRITE path identified: the edge identity (`id`) encodes `relationship_type` followed by a *line ordinal*, but `line_number` is later overwritten by the `contains` line-hint pass to a DIFFERENT value — so `id` and `line_number` disagree, and the semantic key `(source, target, type, line_number)` therefore cannot be unique.** `INSERT OR IGNORE` deduplicates on `id` only. When `line_number` is rewritten after the id is fixed, N rows that were N distinct ids (`…:contains:1`, `…:contains:1001`, `…:contains:1025` …) collapse onto ONE `(src,tgt,type,line_number=1)` key. There is **no unique constraint on the semantic key** to reject that, and none can catch it while the two disagree. | (a) `SELECT name, sql FROM sqlite_master WHERE tbl_name='brain_relationship'` → 17 indexes, **`sqlite_autoindex_brain_relationship_1` is the PK on `id` only**; no UNIQUE on `(source_symbol_id,target_symbol_id,relationship_type,line_number)`. (b) Worst measured group: `source = …:p14-graph.json:callSite:1`, `target = …:p14-graph.json:kind:1`, `type = contains`, `line_number = 1` → **219 rows**, **219 distinct ids**, **2 distinct `target_external`**. Their id tails differ only in the trailing ordinal: `:contains:1`, `:contains:1001`, `:contains:1025`, `:contains:1049`, … (c) Across the top 2,000 duplicate groups: **`groups_where_line_number_is_constant_1 = 1,315`** while **`groups_where_every_id_is_distinct = 2,000`** — i.e. dedup by id succeeds (no id is reused) and the duplication is *entirely* created by `line_number` ceasing to discriminate. (d) The pass responsible is documented in-source: `parallel-indexer.ts:6728` — "A `contains` edge takes the CHILD's own naming line as `line_number` (#921)" — the line-hint pass at `:6751-6784` does `UPDATE brain_relationship SET target_symbol_id = ?, is_cross_file = 0 WHERE id = ?`, i.e. it mutates rows **after** the id fixed the identity. INFERENCE (labelled): `line_number`'s contract is therefore "the child's declaration line", while the id's ordinal is the analyzer's emission order — two different quantities in one identity. | OPEN |
| K17 | **The `contains` line-hint pass also breaks the id↔row invariant for 4.2% of ALL edges, not just duplicates — so any consumer that recovers the line from the id gets a wrong line.** The id is the only durable record of what the analyzer emitted (D5 relies on it to recover a dropped source); after `line_number` is rewritten the two disagree. | Sampling 200,000 `brain_relationship` rows and parsing the id's `:<type>:<line>` segment (`/tmp/r1b/s7.mjs`): `checked 199,985`, `noLine 15`, **`id_line_differs_from_stored_line_number 8,377` (4.19%)**. Concrete shape (`/tmp/r1b/s8.mjs`): target `strategy` has `id_tail ":contains:5"` but `stored_line 18`; target `item_0` has `":contains:7"` but `stored_line 24` — the ids are the JSON-array ordinals `5,6,7,8…` while the stored lines are `18,20,24,26…`. | OPEN |
| K18 | **The first (and nominally strongest) ranking key of the authoritative `_i13` plan — "definition ahead of declaration" via `COALESCE(is_declaration,0) ASC` — is provably a no-op on this corpus, and `is_declaration` is a column the indexer essentially never writes.** `_i13_tier` is `SELECT name, MIN(COALESCE(is_declaration,0)) AS tier … GROUP BY name` (`:7403-7409`) and every candidate join filters `t.tier = COALESCE(s.is_declaration, 0)` (`:7418`, `:7428`, `:7439`). For that filter to *rank* anything, a name must have candidates at more than one tier. **No name in the corpus has mixed tiers**, so the join can never exclude a candidate and the tier term contributes nothing to the winner. | `SELECT COUNT(*) FROM (SELECT name FROM brain_symbol GROUP BY name HAVING MIN(COALESCE(is_declaration,0)) = 0 AND MAX(COALESCE(is_declaration,0)) = 1)` → **`mixed = 0`**. `SELECT tier, COUNT(*) FROM (SELECT name, MIN(COALESCE(is_declaration,0)) tier FROM brain_symbol GROUP BY name)` → `tier=0: 75,557 names`, `tier=1: 1 name` (the single name `gen_op_var_fresh`, whose 2 symbols are BOTH `is_declaration=1`). Root cause is D/E2 restated as a *ranking* defect: `brain_symbol.is_declaration` is `NULL` on **566,489** of 566,491 rows and `1` on exactly **2** — so the tier is 0 for every name that could matter. The `--post`/resolve code's claim that the plan ranks "definition ahead of declaration" therefore describes an ordering that in practice always ties, and silently falls through to the file/language/id keys. **FIXED** — the inert tier join is deleted from all three `_i13` candidate lookups and from the `largest-intermediate` measurement (`parallel-indexer.ts`, the `_i13_best_file`/`_i13_best_lang`/`_i13_best_any` builds and `_i13Largest`), with the measurement that justified removing it in place of the code and the `DROP TABLE IF EXISTS temp._i13_tier` kept as the upgrade-safe no-op. **Before → after:** `CREATE TEMP TABLE _i13_tier` occurrences in the plan **1 → 0**; the 75,558-row `_i13_tier` aggregate and its UNIQUE index no longer exist; equivalence re-measured and unchanged (`symbols_excluded_by_tier 0`, `mixed_tier_names 0`). End-to-end on the 81-file fixture, resolution output is **byte-identical across all 366 edges** (`differing 0` of 366, comparing `target_symbol_id`/`confidence`/`line_number`/`is_cross_file`/`is_cross_language` before vs after). **The POPULATE half of K18 is NOT done** — `is_declaration` is still NULL on 566,489 of 566,491 symbols, and it belongs at the analyzer seam (C/cpp/rust/zig publishing `metadata.isDeclaration`), not in the resolver. The ordering claim is withdrawn with the code; no ordering is claimed. |
| K19 | **`_i13_src` is built over ALL 1,577,443 relationships, including the 241,786 sourceless ones, so half the plan's widest temp table is dead weight driven by rows the ranking cannot use.** The apply is restricted to `instr(target_external,'.')=0 AND instr(':')=0 AND type<>'contains'`, and the same-file tier is unreachable when `src_file IS NULL` (the file's own comment at `:7344-7348` acknowledges the latter). Building `_i13_src` — one row per relationship, plus a UNIQUE index on it (`:7291`) — for rows that can never be picked is pure cost on the largest table in the DB. | `_i13_src` row count = project relationship count = **1,577,443**; the pick population is **480,676** (measured `/tmp/r1b/s3.mjs`), i.e. **1,096,767 (69.5%) of the rows materialised and indexed are never eligible**. Of the 155,754 overwritten rows, **81,214 (52%) have `source_symbol_id IS NULL`** so their same-file tier is dead too. INFERENCE: this is a performance/clarity defect, not a correctness one — recorded separately from K1-K9 because it does not change any binding. **FIXED** — `_i13_src` now carries `_i13_pick`'s own `r.`-predicates (`target_external IS NOT NULL`, `relationship_type <> 'contains'`, no dot and no colon), copied verbatim so the two statements cannot drift; `COALESCE(bf/bl/ba) IS NOT NULL` is deliberately NOT pushed down because it depends on the candidate tables this statement must not read. **Before -> after:** rows materialised in `_i13_src` on the production index **1,577,443 -> 574,161** (-1,003,282, -63.6%), and its UNIQUE index is built over the same smaller set. This also reduces the temp-space pressure behind C1/SQLITE_FULL. |
| K20 | **D8's self-edge WRITE path identified: the `contains` line-hint pass resolves a child to the *parent's own* symbol whenever the parent and child share a naming line — i.e. one-line declarations.** The pass selects the best same-name candidate with `ORDER BY (s.line_start = ?) DESC` on the edge's `line_number` (`:6783-6786`, `:6788-6791`) and then writes `target_symbol_id = pick.id` **without any `pick.id <> source_symbol_id` guard** (`:6793`, `:6803`). For a symbol declared and named on one line (a JSON `{ key: value }`, a one-line `const x = 1`), the enclosing parent's `line_start` equals the child token's line, so the parent itself is the top-ranked candidate — it wins, and the edge becomes `X contains X`. | Re-measured D8 by type: `calls 1,763`, `contains 672`, `references 42`, `overrides 6`, `exports 3`, `uses 2`. For the 672 cyclic `contains` rows specifically: `SUM(line_number = s.line_start) = 672` of `672` — **100%**. The population is `symbol_type` `property`/`variable` at **single-line** spans (`line_start == line_end`), e.g. `count` at 1233–1233, `answer` at 110–110. Only 72/672 (10.7%) have `target_external = s.name`, so this is *not* "a symbol containing itself by name" — it is the line-hint ranking admitting the source as its own child. **FIXED** — the `contains` line-hint pass now excludes the edge's own source symbol (`s.id <> ?`) from BOTH candidate lookups (`sameFileBest` and `projectBest`), so the parent can no longer win its own `contains` edge. Bound as a candidate predicate, not a post-check, so the second-best candidate is still available and a real child is never thrown away. **Before -> after, proven directly** on a synthetic store carrying the K20 shape (`/tmp/r1b/k20proof.mjs`, index-free): the old statement picks the source itself (`old_is_SELF: true`); the new statement picks the real child on line 9 (`new_is_self: false`, `new_pick_is_real_child: true`). The guard removes the mechanism; a handful of historical rows whose source name equals the target spelling are a K16 concern and are not claimed fixed by this. |
| K21 | **The `calls` self-edges (1,763, the largest self-edge class) are a different mechanism and are also unguarded: recursion is indistinguishable from a resolution error.** No pass in `resolveRelationships` rejects `target_symbol_id = source_symbol_id`; `_i13_pick` explicitly allows it (`COALESCE(bf,bl,ba)` can be the source's own id, and the apply at `:7496-7502` has no inequality guard). A genuine recursive call and a mis-resolved one produce byte-identical rows, so `bb_impact`/`bb_graph` cannot tell a real cycle from a resolution artefact. | `SELECT relationship_type, COUNT(*) … WHERE source_symbol_id = target_symbol_id GROUP BY 1 ORDER BY 2 DESC` → `calls 1,763` (70.8% of all 2,488 self-edges). Grep for a self-edge exclusion in `resolveRelationships` (`parallel-indexer.ts:6705-7541`) and in `INSERT OR IGNORE` (`:4337`): **none** — no `target_symbol_id <> source_symbol_id` predicate exists at either the insert or any of the 8 update sites. INFERENCE (labelled): an unknown fraction of the 1,763 is legitimate recursion; the defect is that the store makes the two indistinguishable and offers no evidence field to separate them. **FIXED** — a new pass at the end of `resolveRelationships` labels self-referential `calls`/`references`/`overrides` rows with `metadata.recursive = 1`, so recursion is a stored fact instead of being indistinguishable from a mis-resolution; it is wrapped so it can never fail the resolution phase, and it is idempotent (only rows whose label is still absent are touched). **Before -> after:** on the fixture `/tmp/r1b/self` (a TS function `walk` that calls itself) the `walk -> walk` edge now reads `json_extract(metadata,'$.recursive') = 1` (`labelled 1` of 1 self-call). The live corpus still reads `recursive = 0` because that index has not been rebuilt with the pass; the fixture proves the write path. |

---

## L. Tool-surface deep review

Measured against the same commit/project as sections A–K (`20f13e058`,
`1d3d57103be91b8f9716d70199fe28a3f39245d9`, 2026-12-01). The DB is opened **read-only**.
Section L is about the 16 **tool surfaces**: what they claim vs what is true. Sections A–K
measured the store; L measures the *instruments that report on the store*.

Client used for ground truth: `node -e "const D=require('better-sqlite3'); new D(DB,{readonly:true})"`
(the `sqlite3` CLI on this host has **no fts5 module**, so it cannot even read the FTS tables — hence
`better-sqlite3`, the engine the product itself uses, for every ground-truth count below).

| id | defect | evidence | status |
|---|---|---|---|
| L1 | **`bb_health` certifies a hollow index at 92% with `0 errors`, and its 13-check battery has no check that can see any of the four voids the index actually has.** Integrity runs 13 scored checks (`src/brain/brain-index-health.ts:209-262`); the roster is byte-bounds, line-bounds, orphan-targets, dangling-sources, orphan-owners, hash-drift, missing-files, embedding-coverage, syntax-errors, wal-size, empty-files, relationship-ratio, index-completeness. **None reads `brain_symbol_content_fts`, `brain_taint_flow`, `is_cross_language`, or import resolution.** The single relationship check (`checkRelationshipRatio`, `:1036-1047`) counts `COUNT(*) FROM brain_relationship` and nothing else — a corpus in which 82.3% of imports are unresolved (D2) and 0 of 1,577,443 edges are cross-language (C2) passes it identically, because an unresolved edge is still a row. So the one number a user reads as "is my index OK" is `92% / 0 errors` over an index whose semantic search is empty, whose security analysis has no flows, whose cross-language backbone is 0, and whose relationship phase threw `SQLITE_FULL`. | (a) `bb tool bb_health --args '{"integrity":true}'` → `integrity: 92% (0 errors, 1 warnings, 13 scored + 1 informational checks)`, the only WARN being `Embedding Coverage: 234944 of 566488 embeddable symbols have vectors (41.5% …)`. (b) Read-only ground truth on the **same** DB, `{"fts":0,"taint":0,"cross":0,"analysis_finding":0,"query_cache":0}` — `SELECT COUNT(*)` over `brain_symbol_content_fts`, `brain_taint_flow`, `brain_relationship WHERE is_cross_language=1`, `brain_analysis_finding`, `brain_query_cache` all return **0**. (c) The report's own headline is `index: version=v1.0.0 indexedFiles=8213/8213 status=complete errors=64`, i.e. it echoes `status=complete` while `errors=64` in the same line. INFERENCE: an operator handed this report has no signal to distinguish a healthy store from this one; the voids are only discoverable by querying tables the tool never opens. | FIXED (see "L1/L2/L3/L4 instrument fixes" below) |
| L2 | **The machine-readable `healthy` channel returns `true` on this index, and it is computed only from the severity of a warning list that cannot contain the four voids.** `const healthy = !report.warnings.some((w) => w.severity === "error")` (`src/mcp/tools/bb_health/handler.ts:79`) — so `healthy` is exactly "no ERROR-severity warning", not "the index is complete/usable". Because the battery has no FTS/taint/cross-language/import-resolution check (L1), the empty `brain_symbol_content_fts`, empty `brain_taint_flow`, 0 cross-language edges and 82.3% unresolved imports are structurally incapable of producing a warning, let alone an error one. Worse, the same JSON carries `indexStatus.status: "complete"`, `derivedStatus: "complete"`, `statusContradicted: false` — a *third* independent assertion of health, all of which are about **file counts only** (`deriveIndexCompleteness`, `src/intelligence/health/health-provider.ts:382-422`, keys solely on `recordedIndexed < recordedTotal`). | (a) `bb tool bb_health --args '{"history":true,"limit":2}'` → top-level keys `['health','history','healthy']`, **`healthy = true`**, `indexStatus.status = complete`, `derivedStatus = complete`, `statusContradicted = false`. (b) Same DB read-only: `fts 0, taint 0, cross 0, analysis_finding 0, query_cache 0`. (c) `deriveIndexCompleteness` (`health-provider.ts:389-422`) computes from `recordedTotal`/`recordedIndexed`/`skippedFiles`/`unchangedFiles` alone; the only branch that can yield `incomplete` is `unexplainedShortfall > 0`, i.e. a **file-count** gap. Here `indexedFiles=8213/8213`, shortfall 0 → `complete` is arithmetically forced, regardless of what the derived phases did. INFERENCE: `healthy:true` here means precisely "8213 files were found and 8213 rows written"; a client that branches on it (45% embed coverage, empty FTS, empty taint, 0 cross-language) is being answered about file discovery while asking about index integrity. | FIXED (see "L1/L2/L3/L4 instrument fixes" below) |
| L3 | **Counterfactual proof that the health score is blind to the voids: a fixture whose FTS, taint, cross-language and call resolution have all been deliberately destroyed still reports `100%`, all-ok, `healthy:true` — byte-identical to the genuinely healthy control.** Built `/tmp/r2b/fx` (3 files, 4 symbols, 7 relationships), indexed it twice: `data-fx` (untouched control) and `data-fx2` (copy). On the copy I then gutted exactly the four things the big index is missing: `DELETE FROM brain_symbol_content_fts` (4→0 rows), `DELETE FROM brain_taint_flow`, `UPDATE brain_relationship SET is_cross_language=0, bridge_mechanism=NULL`, and `UPDATE brain_relationship SET target_symbol_id=NULL WHERE relationship_type IN ('calls','imports')` (3 of 7 edges detached). Health on the gutted store returns **exactly** what the control returns. This is the definitive answer to "is the score responsive to real breakage": it is not — the 14 checks are population/shape properties, and gutting *values* inside existing rows changes no population and no shape. | (a) Control: `overallHealth = 100`, `healthy = true`, checks all `ok` (14 listed incl. `Synthetic Container References`, the informational one). (b) Gutted copy: `overallHealth = 100`, `healthy = true`, **the same 14 `ok`** — `Byte Bounds Coverage=ok \| Line Bounds Coverage=ok \| Orphan Target Relationships=ok \| Dangling Source Relationships=ok \| Orphan Owner References=ok \| Synthetic Container References=ok \| Hash Drift=ok \| Files Missing from Disk=ok \| Embedding Coverage=ok \| Syntax Error Files=ok \| WAL Size=ok \| Files with Zero Symbols=ok \| Relationship Density=ok \| Index Completeness=ok`; `warnings list: 0`. (c) The breakage is real and user-visible: `bb_impact --args '{"symbol":"helper"}'` on the gutted store returns `shownCount: 0, directCount: 0, totalCountIfKnown: 0, truncated: false` where the control returns `shownCount: 2, directCount: 1, totalCountIfKnown: 2` — i.e. the tool answers "nothing depends on `helper`", which is false, and health simultaneously says everything is fine. Repro: `BB_DATA_DIR=/tmp/r2b/data-fx2 node bin/bb tool bb_health --args '{"integrity":true,"history":true,"limit":1}'`. | FIXED (see "L1/L2/L3/L4 instrument fixes" below) |
| L4 | **Check-by-check: not one of the 14 integrity checks can observe any of the four voids. The battery's full input surface is `brain_symbol`, `brain_file`, `brain_relationship`, `brain_index_status`, `sqlite_master` and the filesystem — it never opens `brain_taint_flow`, `brain_symbol_content_fts`, `brain_import` or reads `is_cross_language`/`bridge_mechanism`/`resolved_symbol_id`.** Verified by grepping the whole 1,187-line battery for each void's identifying column/table: `taint` → **0 occurrences**, `cross_language` → **0**, `fts` → **0**, `brain_import` → **0**, `resolved_symbol_id` → **0**, `bridge_mechanism` → **0**. The table below is derived from each check's own SQL (function → table it reads). | Roster at `src/brain/brain-index-health.ts:209-262`; each check's `FROM` clause read directly: `checkByteBounds`→`brain_symbol`; `checkLineBounds`→`brain_symbol`+`brain_relationship`; `checkOrphanTargets`→`brain_relationship`+`brain_symbol`; `checkDanglingSources`→`brain_relationship`+`brain_symbol`; `checkOrphanOwners`→`brain_symbol`; `checkHashDrift`→filesystem vs `brain_file.file_hash`; `checkMissingFiles`→`brain_file` vs disk; `checkEmbeddingCoverage`→`brain_symbol`+`sqlite_master`; `checkSyntaxErrorFiles`→`brain_file`; `checkWalSize`→filesystem; `checkEmptyFiles`→`brain_file`+`brain_symbol`; `checkRelationshipRatio`→`brain_relationship`+`brain_symbol`; `checkIndexCompleteness`→`brain_index_status`+`brain_symbol`. The observability matrix (can this check see the void?): empty `brain_taint_flow` → **NO for all 14**; empty `brain_symbol_content_fts` → **NO for all 14**; `is_cross_language=0` on 1,577,443 rows → **NO for all 14** (no check reads the column); relationships phase threw `SQLITE_FULL` → **NO** — the only relationship check, `checkRelationshipRatio` (`:1036-1047`), is `SELECT COUNT(*) FROM brain_relationship` divided by `SELECT COUNT(*) FROM brain_symbol` with a ratio sanity band, so 1,577,443 unresolved edges satisfy it identically to 1,577,443 resolved ones; `checkIndexCompleteness` reads the `status` column the indexer wrote and here agrees with it (`complete`). INFERENCE: the battery is a *structural/shape* battery (bounds coverage, dangling FKs, file presence, WAL size); every one of the four voids is a *semantic/population-completeness* failure, so the two sets are disjoint by construction — no amount of re-running these 14 checks can ever surface them. | FIXED (see "L1/L2/L3/L4 instrument fixes" below) |
| L5 | **`bb_impact` answers "nothing depends on this symbol" with a complete-looking, fully-declared payload when the real cause is that resolution never bound the edges — and its own docstring promises the opposite.** The contract (`src/lsp/impact.ts:875-892`) states an unknown symbol must THROW rather than return an empty set, "because inventing an empty one would read as 'no one depends on this'". That guard covers only *unresolved symbol names*. It does not cover the far more common case: the symbol resolves fine, but the **incoming edges hold `target_symbol_id = NULL`** because the relationships phase failed (C1/C4) or because the class of edge was dropped (D5). In that state the tool returns `totalCountIfKnown: 0, truncated: false, totalsAreLowerBounds: false`, `resolution: {through:"direct"}`, and `freshness: {fresh:1, stale:0, missing:0, mode:"complete"}` — i.e. every field that could flag doubt says the answer is a complete, fresh, exact measurement of zero. There is no `declaredAbsent`, no `unknown`, no absence reason anywhere in the payload. | Measured on the controlled fixture `/tmp/r2b/fx`, gutted copy (L3): `bb tool bb_impact --args '{"symbol":"helper"}'` with `BB_DATA_DIR=/tmp/r2b/data-fx2` → `shownCount: 0, directCount: 0, totalCountIfKnown: 0, truncated: false, totalsAreLowerBounds: false, trajectory.depthReached: 0, resolution: {"through":"direct"}, freshness: {"fresh":1,"stale":0,"missing":0,"staleRatio":0,"mode":"complete","remediation":""}`, `data.impact: []`. Ground truth on the identical source tree (healthy control `data-fx`): the SAME call returns `shownCount: 2, directCount: 1, totalCountIfKnown: 2` and one entry `{name:"caller", callSite:{kind:"call-site",file:"src/util.ts",line:6}, rowId:"…:util.ts:caller:4:helper:calls:6:site:…", confidence:0.9}`. Source is `src/util.ts:5-7` `return helper(21)` — 2 real dependents exist. The two answers are byte-comparable in shape and differ only in the numbers, so no reader can tell "two dependents" from "resolution lost the edges". INFERENCE: on the big index this is the D4/D5 class (45.4% of calls unresolved, 241,786 edges with NULL source), so a large share of real `bb_impact` answers on that project are understated zero-or-partial sets presented as complete. | FIXED (see "L1/L2/L3/L4 instrument fixes" below) |
| L6 | **MEASURED ERROR RATE AT CONFIDENCE 1.0 = 96.9% on the independently verifiable population of cross-file `calls` edges. Confidence 1.0 does not mean "verified"; on the class where the binding can be checked against the source text it means the opposite.** Of the 1,022,373 edges stored at exactly `confidence = 1.0` (D10), 971,393 are `contains` (structurally generated — the parent/child is unambiguous, so a high confidence there is defensible). The falsifiable subset is cross-file `calls`, 672 edges, of which **638 originate in a bash file and bind to a symbol in a TypeScript/JavaScript/Python/R file**. Those bindings are pure bare-name collisions between a shell builtin/coreutil and an unrelated code symbol: the bash line `| tail -3` is recorded as a `calls` edge from the shell script to a function named `tail` declared in `script/m14/differential.ts`; `$(date '+%H:%M')` binds to `date` in `script/m14/branch-review.mjs`; `cat > "$WRONG/submission.patch"` binds to `cat` in `script/m14/tmp/graphql/probe/store-partition.mts`. **618 of 638 (96.9%)** bind to a POSIX shell builtin or coreutil name, so they cannot be a call into the TypeScript file under any reading — and every one carries `confidence: 1.0`. | (a) Census: `SELECT sf.language, tf.language, COUNT(*) … WHERE relationship_type='calls' AND confidence=1.0 AND tf.path<>sf.path GROUP BY 1,2` → `bash→typescript 368`, `bash→javascript 141`, `bash→python 126`, `bash→r 3` (634 of 672 cross-file conf-1.0 calls are bash-sourced). (b) Independent per-edge verification by reading the bash source line the edge cites: for all 638 bash-sourced edges I opened `srcfile` and read `line_number`, then tested whether `target_external` is a POSIX shell builtin/coreutil (a fixed set of 80 names); **618/638 = 96.9%** are. (c) Three concrete false bindings, each cited to source: `script/bench/grind.sh:80` = `\| grep -vE 'npm notice' \| tail -3 \| tee -a "$LOG"` → edge `tail`→`script/m14/differential.ts:tail`; `grind.sh:74` = `echo "[$(date '+%H:%M')] provider not ready …"` → `date`→`script/m14/branch-review.mjs:date`; `script/bench/selftest.sh:93` = `cat > "$WORK/leak-probe.ts" <<TS` → `cat`→`script/m14/tmp/graphql/probe/store-partition.mts:cat`. In no case does the bash file import, source, or reference the TypeScript file. (d) Contrast control: for the 400 *same-file* `calls` edges at confidence 1.0, the called name is present on the cited line in **400/400 = 100%**, so the line attribution is sound — the defect is specifically the **cross-language bare-name binding**, which the indexer runs with no language-pair check (C2/I2: `is_cross_language` is 0 on every row, so these 634 cross-language edges are not even labelled as such). | OPEN |
| L7 | **`bb_cross_language` reports a confident, complete, empty answer on 52,075 edges that provably cross a language boundary — because the column it reads was never written (I1), and the tool cannot distinguish "no cross-language facts exist" from "the flagging phase never ran".** Independent of the `is_cross_language` column, the index contains **52,075 edges whose source symbol's file language differs from the target symbol's file language** (join `brain_symbol`→`brain_file` on both ends). Every one of them has `is_cross_language = 0`. `bb_cross_language` selects on that column, so it answers "none" — an absence that is an artefact of the unreachable UPDATE at `parallel-indexer.ts:7475` (I1), not a fact about the corpus. This also refines I2: I2 projected 52,023 qualifying edges by predicate replay; the measured figure from the stored graph is **52,075** — the two agree to within the replay's own boundary, so the population is confirmed twice by independent methods. | (a) `SELECT r.relationship_type, COUNT(*), SUM(r.is_cross_language=1) … WHERE sf.language<>tf.language GROUP BY 1` → `calls 41,139 (flagged 0)`, `references 9,860 (0)`, `uses 789 (0)`, `instantiates 185 (0)`, `contains 52 (0)`, `extends 28 (0)`, `imports 21 (0)`, `implements 1 (0)` — **TOTAL 52,075 edges crossing a language boundary, 0 flagged**. (b) `bb tool bb_cross_language --args '{"symbol":"…"}'` and the whole-table count `SELECT COUNT(*) FROM brain_relationship WHERE is_cross_language=1` → **0**, which is what makes the tool answer "no stored cross-language facts" (I6 recorded the tool as *correct*; L7 shows it is correct over a store that is missing 52,075 facts, and the answer carries no marker for that). (c) I2's replay-based projection was 52,023; the stored-graph measurement is 52,075, i.e. the qualifying population is confirmed by a second, independent method. INFERENCE: the tool's honesty is bounded by a column whose writer is unreachable code, so "the store has no cross-language facts" and "the phase that computes them cannot execute" are indistinguishable to every caller — the same indistinguishability I7 records for `status: complete`. | OPEN |
| L8 | **`bb_patterns` reports 13,586 orphans, and the top-ranked ones are FALSE POSITIVES that are provably called — because the index silently dropped 85.5% of a source file at parse time while recording `error_report: null`.** The two defects compound: a truncated parse produces no call edges from the missing region, and `bb_patterns` then reads "no inbound edge" as "orphan". Spot-checked five of the five top-ranked orphans and **all five are genuinely called** from `script/m14/differential.ts`, a file whose stored `line_count` is 4,578 while the file on disk has **31,662 lines**. Everything the parser emitted comes from the first 14.5% of the file, where the calls to these functions do not appear. | (a) `bb tool bb_patterns --args '{"limit":5,"scope":"orphaned"}'` → top five are `orphaned_function deriveMakeTruth — script/m14/oracles/make.ts:75 (70%)`, `deriveHaskellSurfaceEdges`, `deriveJuliaContainsTruth`, `deriveElixirTruthEdges`, `deriveSwiftTruth`, all at 70% confidence, plus the census line `[scan: 13586 orphan candidate(s) (orphaned_file=7415 orphaned_function=5989 orphaned_class=182)]`. (b) Independent grep of the source tree: every one is `export function …` in its own file AND is imported and called in `script/m14/differential.ts` — `deriveMakeTruth` at `differential.ts:193` (import) / `:26915` (call), `deriveHaskellSurfaceEdges` `:186`/`:27028`, `deriveJuliaContainsTruth` `:135`/`:26681`, `deriveCInstantiates` `:26369`. (c) The index has **no `calls` edge** for any of them: `SELECT target_external FROM brain_relationship WHERE relationship_type='calls' AND source_symbol_id IN (symbols of differential.ts)` yields 137 distinct targets and **none** of the six is among them; each has only a single inbound `exports` edge (`SELECT relationship_type,COUNT(*) … WHERE target_symbol_id = <id> GROUP BY 1` → `exports:1`), which is why the orphan detector sees no usage. (d) Root cause, measured on the file itself: `brain_file.line_count` for `script/m14/differential.ts` = **4578** vs `wc -l` = **31662**; `MAX(line_start)` over its 710 symbols = **4578** (nothing exists past line 4578); `error_report` is **NULL** — the truncation is recorded nowhere. The same file is one of the 131 in the syntax-error list (L1 evidence), so the parse failure is known to health as a *count* (`[SYNTAX_ERRORS] 131 indexed files…`) but the 85.5% symbol loss it caused is not measured or declared by any tool. | OPEN |
| L9 | **`bb_graph` is the one read tool that declares NO freshness at all — no `freshness` field, no `stale` flag per edge, and zero occurrences of "stale" in its 329-line handler — so it answers from a stale file indistinguishably from a fresh one.** Every other read surface carries a freshness block: `bb_analyze` → `freshness: {fresh:1,stale:0,missing:0,staleRatio:0,mode:"complete",remediation:""}`; `bb_impact` → same shape; `bb_doc` → per-citation `(stale)` markers plus `auto-refresh declined: another index run is active`; `bb_search` → `freshCount`/`staleCount`/`pageStaleCount`; `bb_visualize` → `summary.freshness`; `bb_patterns` → per-finding staleness (`(stale)` markers, `checkStale` in the mcp-task contract). `bb_graph` returns exactly two top-level keys, `summary` and `data`, and `grep -c 'stale' src/mcp/tools/bb_graph/handler.ts` = **0** (vs **14** `stale|freshness` matches in the `bb_impact` handler, which wraps the same graph engine and the same `rowId`s). | (a) `bb tool bb_graph --args '{"symbol":"main","maxEdges":2}'` → top-level keys `summary,data`; `freshness: "ABSENT"`. (b) The same call on a symbol in a **provably stale** file: measured staleness independently by re-hashing every `brain_file` with the stored 16-hex-char sha256 prefix — `fresh(prefix-match): 8205`, `stale: 8`, the stale set being `src/ast/import-resolution.ts`, `src/ast/parallel-indexer.ts`, `script/m21/verify-i2-postprocessing.ts`, `src/intelligence/health/health-provider.ts`, `src/mcp/tools/bb_cross_language/handler.ts` (+3). `bb tool bb_graph --args '{"symbol":"resolveRelationships","direction":"callers","maxEdges":3}'` on that stale file's symbol → `has freshness key: false`, `any stale mention in payload: false`. (c) Contrast: `bb tool bb_analyze --args '{"mode":"callers","target":"stampProvenance","limit":1}'` on the same DB returns `freshness: {fresh:1,stale:0,missing:0,mode:"complete"}` and `bb_doc` on `resolveRelationships` prints `src/ast/parallel-indexer.ts is changed on disk since it was indexed, so every statement … describes the indexed state rather than the current source` — two other tools correctly flagging the very staleness `bb_graph` omits. INFERENCE: `bb_graph` is the tool an agent reaches for the *binding* question ("who calls this"), and AGENTS.md advertises that read tools "declare staleness (`fresh`/`stale`/`missing`)"; for this one that promise is false, and it is precisely the tool whose answers are most sensitive to a stale parse. | FIXED (see "L1/L2/L3/L4 instrument fixes" below) |
| L10 | **`bb_cross_language` has no `freshness` block either, but it is otherwise the most honest tool in the set — recorded as MEASURED-SOUND so the fix budget goes to L1-L9 instead.** Its 37-key payload carries `declaredAbsent`, `absenceNote`, `availability`, `unpairableRowCount`, `copiesTruncated`, `ownFactsTruncated`, `memberFactsTruncated`, `limit`/`truncated`/`totalCountIfKnown`, and `silentItselfButNotItsMembers`. On this project it reports `declaredAbsent: true` with `absenceNote: "NO CROSS-LANGUAGE PHASE OUTCOME IS RECORDED for this project, so the empty result is UNVERIFIED: it may mean no stored cross-language rows exist, or that no run has ever derived them. Reindex to record the phase outcome."` and `availability: {"status":"unrecorded","reason":"no cross-language phase outcome has been recorded for this project","projectFlaggedEdges":null,"absenceUninterpretable":true}` — i.e. it explicitly refuses to interpret its own empty result, which is exactly the behaviour L5 (`bb_impact`) and L1/L2 (`bb_health`) lack. | (a) `bb tool bb_cross_language --args '{"symbol":"resolveRelationships"}'` → top-level keys have **no** `freshness` (confirmed: `freshness: "ABSENT"`), a genuine minor gap shared with `bb_graph` (L9). (b) The same payload's absence machinery is correct and load-bearing: `declaredAbsent: true`, `absenceUninterpretable: true`, `storedRowCount: 0`, and the quoted `absenceNote`/`availability` above. (c) This is the standard the rest of the product should be held to: the tool whose store is emptiest (I6, L7) is the tool that says so most clearly. INFERENCE: the missing `freshness` block here is a schema-consistency gap, not an honesty one, so it is recorded separately from and below L9. | MEASURED-SOUND (freshness field absent — minor) |
| L11 | **`bb_security`'s ordinary read never states that the taint table it is nominally built on is EMPTY — the `[scan: N taint flow(s) indexed → M lead(s)]` line exists only on the `recordRun` branch, so the default answer presents 57 leads with no hint that 0 flows were ever derived.** The header does say `⚠️ LEXICAL TOKEN CO-OCCURRENCE — NOT DATA FLOW` (honest about the *method*), and the leads are genuinely stored (`brain_security_flow` = 57 rows, matching the claimed 57). What is missing is the *coverage* fact: `SELECT COUNT(*) FROM brain_taint_flow` = **0** (C4, downstream of the C1 `SQLITE_FULL` abort), and the handler never reads that table at all (`grep -c 'brain_taint_flow' src/mcp/tools/bb_security/handler.ts` = **0**). So a reader is told "this is lexical, not data flow" but not "the data-flow half of this tool has produced nothing, so this 57 is the entire and only output the product will ever give you here". | (a) `bb tool bb_security --args '{}'` → header `⚠️  LEXICAL TOKEN CO-OCCURRENCE — NOT DATA FLOW; NOT A VULNERABILITY FINDING`, `tiers (analyzer registry census, project-independent): 0 scan / 39 lead-tier analyzers / 14 unsupported (of 53 analyzer specs)`, `security leads: 57 stored lead(s)`, footer `[leads: showing 50 of 57; offset 0; page size 50; tier=leads; more available]`. (b) `grep -cE '^\[scan:'` on that output = **0** — the `[scan: … taint flow(s) indexed → … lead(s)]` string is constructed only inside the `recordRun` branch (`handler.ts:420-427`), so the plain read never emits it. (c) Ground truth: `brain_taint_flow` = **0 rows**, `brain_analysis_finding` = **0**, `brain_analysis_run` = **0** (`bb tool bb_security --args '{"history":true}'` → `runs: []`, `findingsTotal: 0`, `census.runsTotal: 0` — the history mode is accurate). So the 57 come purely from the lexical token-pair path and the taint pipeline contributed nothing, which no field on the default payload says. (d) The `tiers` line's `0 scan` is an analyzer-registry census explicitly labelled "project-independent" — it is not a statement about this project's flows, so it cannot be read as disclosing the void. INFERENCE: this is the same failure shape as L5 (a complete-looking answer whose ground-truth input is empty), one severity lower because the banner already disclaims being data flow. | FIXED (see "L1/L2/L3/L4 instrument fixes" below) |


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

| id | defect | evidence | status |
|---|---|---|---|
| R1 | **The pass that is documented as "the authoritative name-resolution pass" is a no-op on 89% of its own population, because the four strategies above it run first with a *different* ranking rule and `_i13` only applies to what they left unbound.** `_i13_pick` is built from every eligible row (51,825 here), but the apply step (`UPDATE … FROM _i13_pick p`) reports only **5,756** changes. The other **46,069 pick rows are already bound** — by `r0ownName` (own-file `MIN(id)` per `(name,file)`) or `r2` (global `MIN(id)` per name) — so the "one plan, one ranking, deterministic winner" contract stated at `parallel-indexer.ts:7262-7325` ("this is the first point at which the symbol table is complete, so it is the only place a correction can be correct", "IDEMPOTENCE is the property that makes this a fix") holds for 11% of the rows it claims. The population is: 82,780 eligible rows, of which **19,601** carry a target by the time `_i13` applies. | Verbatim replay, `sqlite3_changes()` per statement, from a pristine 528-resolved snapshot: `r0own` **476**, `r0ownName` **37,974**, `r1` **981**, `r2` **15,835**, `r3own` **0**, `r3` **2,189**, `r3b` (unique leaf) **1**, `r3c` (`_res_best`) **138**, `_i13` apply **5,756**; final **63,878 of 95,516** (66.9% unresolved). `_i13_pick` rows **51,825** vs apply changes **5,756** ⇒ **46,069 (88.9%) of the plan's own picks are never applied**. The docstring's idempotence measurement was taken when the preceding passes bound nothing; it does not hold once they do. | OPEN |
| R2 | **`_i13`'s ranking collapses every same-file same-name declaration to the lowest `id`, so overloads and nested scopes that share a file cannot produce two targets — and nothing in the store marks the collapse.** The plan ranks candidates `same-file → same-language → MIN(id)` (`parallel-indexer.ts:7487-7515`: `_i13_best_file` is `GROUP BY s.name, s.file_id` with `MIN(s.id)`). Its comment claims the ranking is "the eager resolve's own ranking"; the eager `resolveTargetStmt` ordered `(s.file_id = ?) DESC, (f.language = ?) DESC, s.id ASC`, which ties identically **within one file**, so the two agree. The consequence is the defect: within one file an overloaded name has several declarations and the pick is the textual `MIN(id)`, i.e. the declaration on the lowest line — not the one the call site resolves to. Distinct overloaded functions are also *not* distinguishable in the import/export surface, so no later pass can correct it. | Fixture `/tmp/bbk6/ov.ts`: `fmt(x:number)` at line 1, `fmt(x:string, y?:string)` at line 2, `use1(){ return fmt(42) }` line 3, `use2(){ return fmt("a","b") }` line 4. Both call sites bind to **`ov.ts:fmt:1`** (`bb index` then read `brain_relationship.target_symbol_id`): `use1 → fmt:1`, `use2 → fmt:1`; `fmt:2` has **0** callers. Corpus scale on the same 320-file index: **631 `(file,name)` groups hold >1 declaration**, **1,976** resolved edges target a symbol inside such a group, and **242** of them bind to a NON-`MIN(id)` member (2 `calls`, 240 `contains`) — i.e. the cases that survive do so only where a precedence pass overrode `_i13`. INFERENCE: overload-sensitive call graphs cannot be built from this store without a parameter/arity key. | OPEN |
| R3 | **The P0-2 binding gates — the passes that decide whether a name-resolved edge is a *candidate* or a *defect* — run against a graph whose source attribution is still missing, so their language predicates are structurally disabled on the row classes that need them most.** Every gate in `applyP02BindingGates` (`parallel-indexer.ts:3824-3925`) is written `EXISTS (… FROM brain_symbol ss … WHERE ss.id = brain_relationship.source_symbol_id …)`; when the row's source is unattributed (ledger D5 class) that `EXISTS` is false and the row passes **unexamined**. On the export lane *every* row is in that class. | On the 320-file index: `imports` edges with a resolved target = **1,503**, of which `source_symbol_id IS NULL` = **1,503 (100%)**; 27 of them carry a stdlib specifier and are bound to a project symbol (`node:path:path` → `api-contract-validator.ts:path`, `node:path:dirname` → `cross-language-evidence.ts:dirname`), with `metadata.isStdlib`/`isExternalTarget`/`isPackageQualified` all **NULL**, i.e. gate predicate 1-2 had no input and predicate 3-4 had no source. Same shape on the big index (`~/.bb/projects/1d3d…/brain.db`, read-only): resolved `imports` **21,994**, `source_symbol_id IS NULL` **21,993 (100.0%)**; stdlib-shaped resolved imports (`node:`/`fs:`/`path:`) **12,556**, e.g. `fs:readFileSync` → `script/a3-relationship-enrichment/verify-enrichment-integrity.ts:readFileSync`. | **FIXED** - see Evidence |
| R4 | **The gates' refusals are silently discarded: 9,182 bindings are removed in one pass and no code path reports the number.** `applyP02BindingGates` returns `{unbound}` and both call sites throw it away — the insert-time site is a bare statement (`parallel-indexer.ts:6572`) and the deferred site discards the return (`:7634`). The marker it writes (`metadata.bindingPolicy`) has **no reader anywhere in `src/`**: `grep -rn bindingPolicy src/` returns only the three writers in `parallel-indexer.ts` and one in `macro-include-binding.ts`. So the largest single reduction of the graph (16.8% of bound edges on this corpus) is unobservable from every tool surface, and `brain_index_status` does not carry it either. | Direct call of the real function against a replay-settled store: `applyP02BindingGates` → `{"unbound": 9182}` on a graph with **63,878** bound edges (63,878 → **54,696**, −14.4%); marker census after it: `refused-external-claim` **8,364**, `refused-non-code-target-language` **818**. `grep -rn "bindingPolicy" src/` → 5 hits, **0 readers**; `grep -rn "refused-external-claim" src/` → 1 hit (the writer). | OPEN |
| R5 | **One `bb index` run grades the same database with the same battery TWICE and prints two different verdicts, because the first grading happens before phase 8 rewrites an input the battery reads.** `runPostProcessing` scores the index at phase 6 (`parallel-indexer.ts:9799`, "[6/10] integrity & freshness") and `cli/index.ts:528-545` then scores it AGAIN at the end ("index health (after embeddings)") — both call the same `runIndexHealthCheck`. Phases 7-10 sit between them, and phase 8 (`:9861`, "[8/10] resolving the import lane") is what changes `brain_import.resolved_symbol_id`, which is the ONLY input of `checkImportResolution` (`brain-index-health.ts:1449-1455`). So the check reads 0% / `error` in the first verdict and 67% / `ok` in the second, on the same run, and the first verdict is the one printed next to the void list a user acts on. The candidate is not the *store* being stale — the check simply describes a table the run has not reached yet. | (a) One run, one log (`/tmp/bbk1/run1.log`), identical corpus and DB: `⚠️ Index health: 72% — 5 warnings` at phase 6, then `⚠️ index health (after embeddings): 83% — 3 warning(s)` at exit. Same DB, same battery, **11 points apart** and both printed. (b) The differing member is identified by freezing the store at each point: on the STORE AS IT STANDS WHEN PHASE 6 RUNS (`/tmp/bbk1/.bb9`, killed between the batteries) `checkImportResolution` → `error, "2157 of 2157 imports do NOT resolve (0%)"`, while after phase 8 on the identical store (`/tmp/bbk1/.bbB`) the same call → `ok, "1445 of 2157 imports resolve (67%)"`. `checkTaintFlows` (`brain-index-health.ts:1284-1285`) and `checkRelationshipPhaseOutcome` (`:1415`) both moved between the two freezes for the same reason (they publish a percentage derived from the same graph). (c) The same battery also disagrees with the graph it certifies: `checkImportResolution` scores `brain_import` (2,157 rows, 1,445 resolved, **67% ok**) while the graph carries `brain_relationship` `imports` rows 2,140 of which 1,503 are bound (**70%**) and the UNRESOLVED sets differ (637 vs 629 rows). Neither number is wrong alone; the remediation text ("re-runs the import lane") repairs only the first, so a user whose graph is short 629 import edges is told the imports are fine. | OPEN |
| R6 | **A `SIGKILL` inside the derived phases leaves a store that certifies `status: complete` AND scores `Taint Flow Population: ok`, reporting a taint pass that never executed as "found nothing to derive here".** The taint check decides the producer failed by RATIO, not by outcome: `producerFailed = unresolvedRatio > 0.6` (`brain-index-health.ts:1284`), `status = flows === 0 && producerFailed ? "error" : "ok"` (`:1285`). A kill that stops the run part-way through resolution leaves the graph at an intermediate ratio — `39%` here — which is *below* the 0.6 cutoff, so an empty taint table and a dead producer both read as `ok`. Nothing else records that the phase did not run: `brain_project_meta` carries `last_cross_language_phase` and `last_embed_outcome` but **no** taint or relationship outcome key, and `brain_index_status.status` is `complete`. | `/tmp/bbk1/.bb9`: `bb index --skip-post-processing` (528 bound), then `bb index --post` killed with `-9` 8 s in. Store at that instant: **58,026 of 95,516** bound, `integrity_check` `ok`, `foreign_key_check` **0 rows**, `brain_taint_flow` **0** rows. `runIndexHealthCheck` on it: `Relationship Phase Outcome: ok (39% unresolved)` / `Taint Flow Population: ok ("the taint pass found nothing to derive here")` / `Import Resolution: error`. The clean full run of the same corpus settles at **31,279** bound, so the crashed store holds **2.1×** the legitimate target count and is graded `ok` on the two checks that would have caught it. Recovery: `bb index --post` → **31,279** (exact convergence), which proves the state is wrong and repairable — and nothing tells a user it needs repairing. | OPEN |
| R7 | **`bb_health`'s import-resolution check and the relationship phase run on different data and disagree by 25 points in the same report.** `checkImportResolution` reads `brain_import.resolved_symbol_id` (`brain-index-health.ts:1449-1455`) while the relationship phase writes `brain_relationship.target_symbol_id`; the two are updated by different passes at different times (`resolveImportTargets` for the former, the name strategies for the latter), so a single `bb_health` answer can say "1,445 of 2,157 imports resolve (67%, ok)" while the graph it is certifying has 629 of 2,140 `imports` edges unbound. | Same store, same instant (`/tmp/bbk1/.bb7`): `brain_import` rows **2,157**, `resolved_symbol_id IS NOT NULL` **1,445** → check reads **67% / ok**; `brain_relationship` `imports` rows **2,140**, `target_symbol_id IS NOT NULL` **1,503** → **70%**; and the *unresolved* set is different in the two tables (629 vs 637). Neither number is wrong in isolation; the check's remediation text ("re-runs the import lane") repairs only the first. | OPEN |
| R8 | **`layer` — the input to `layerFlow`, to gravity's 2.0 / 1.5 / 0.5 multipliers, and to the `test→x` flow census — is assigned by a case-folded SUBSTRING match on `test`, so ordinary source files whose path merely contains those four letters are classified as tests.** `pathLower.includes("test") || pathLower.includes("spec")` (`parallel-indexer.ts:4750`). There is no config, no test-directory rule, and no file-type gate on this branch (`isTestFileCandidate`, the canonical predicate, is applied elsewhere and does not touch `layer`). `spec`, `inspect`, `manifest`, `latest`, `prospect` all match. | Fixture `/tmp/bbk3` (4 files, 1 symbol each, `bb index --no-setup`): `src/latest.ts` → `layer='test'`, `gravity_score 3.25`; `src/inspection.ts` → `layer='test'`, `gravity 3.25`; `src/manifest.ts` and `src/real.ts` → `layer='core'`, `gravity 13`. Three of four files carry a symbol named `*Thing` with identical complexity, so `gravity` 3.25 vs 13 is the ×0.5 test multiplier plus the ×2.0 core multiplier alone. On this repository's own 320-file `src/` tree the branch puts **300** symbols in `test`, and every one of them is production code: `src/intelligence/testing/test-intel.ts` (77), `src/intelligence/security/rebuild/spec-types.ts` (70), `src/intelligence/testing/quality.ts` (65), `src/intelligence/testing/suggestions.ts` (24), `src/ast/swift-declaration-spec.ts` (9), `src/ast/test-classification.ts` (8) — the last being the module that DEFINES the canonical test predicate. **No file under `src/` is a test file** (the suite lives in `test/`), so all 300 carry a ×0.5 gravity multiplier and a `test→x` `layerFlow` they do not earn. | **FIXED** - see Evidence |
| R9 | **`gravity_score` is a raw inbound-edge count, so the highest-gravity symbols are the type declarations the analyzer mentions most and the 1,060-complexity analyzer is outranked by a one-line interface.** `calculateGravityScores` (`parallel-indexer.ts:117-160`) is exactly: `g = complexity × (visibility='public' ? 1.5 : 1.0)`, then `g += COUNT(inbound rows) × 5.0`, then `g ×= 2.0 if layer='core'`, `× 1.5 if 'service'/'db'`, `× 0.5 if 'test'`. The fan-in term is unbounded and counts **every** relationship type, including `uses`/`references`/`exports`, so a symbol that is merely *mentioned* often beats one that is structurally central. | 320-file index: top 5 by `gravity_score` = `UniversalSymbol` (complexity **1**, gravity **6,803**, in-degree 680), `UniversalRelationship` (1 / 3,253 / 325), `analyze` (1,060 / 3,190), `ParseResult` (1 / 2,343), `analyze` (796 / 2,398) — the one-line interface outranks the 1,060-complexity analyzer **2.1×**, and its 680 inbound rows are `1 contains + 2 exports + 677 uses/references`, i.e. **zero `calls`**. The highest-call-count symbol, `text` (121 inbound, **120** of them `calls`, complexity low), does not appear in the top 12. `SELECT name, complexity, gravity_score … ORDER BY gravity_score DESC` and the per-target edge-mix breakdown are both reproducible with the queries in the task's method note. | OPEN |
| R10 | **The per-strategy resolution split exists only behind a flag `bb index --help` does not list, and the documented environment switch for it is inert — so the numbers in R1 are not obtainable from a documented production run.** `log.debug("relationship resolution completed", { resolvedByQualifiedExact, resolvedByUniqueName, resolvedByDottedSuffix, resolvedByOwnFilePreference, resolvedByLeafFallback })` (`parallel-indexer.ts:7226-7234`) is the only place the split is computed, and it is emitted at `DEBUG`. `bb index --verbose` **does** emit it — **1** `relationship resolution completed` line and 9 `DEBUG` lines in `/tmp/bbk1/verbose.log` — but `bb index --help` lists **0** occurrences of `verbose`, so the only working switch is undiscoverable from the command that owns it. Meanwhile `BB_LOG_LEVEL=DEBUG`, which `docs/m40/PLAN.md:185` records as where quiet/log control "lives" and which `src/util/log.ts:33-41` reads at module load, is **ignored on this path**: `BB_DATA_DIR=… BB_LOG_LEVEL=DEBUG bb index …` → **0** `DEBUG` lines and **0** resolution-split lines (`/tmp/bbk1/loglvl.log`), because the CLI `preAction` hook re-derives the level from `--verbose`/`--quiet` alone (`src/cli/index.ts:1189-1197`) and the index path never consults the environment value. Consequence measured on the default run: the only evidence a normal `bb index` prints is `✓ resolved in 25383ms [plan=linear largest-intermediate=51825]` — one aggregate covering nine strategies, which is why R1 was not already known. | **FIXED** - see Evidence |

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


| R11 | **Deleting a file leaves its embeddings behind as orphans.** The stale-file purge (`parallel-indexer.ts:1248-1300`) deletes taints, security flows, relationships, symbols, imports and the file row — but not `brain_semantic_embedding`. `deleteFileEmbeddings` already exists at `:4365` for exactly this question and the `--file` path uses it at `:4676`; the purge never adopted it, so every deleted file strands its vectors. | **FIXED (lead)** — reproduced on a 2-file fixture: delete one file, reindex → `symbols 2 → 1`, `embeddings stayed 2`, **1 orphan** addressing a nonexistent symbol id. After the fix: `symbols 1 / embeddings 1 / orphans 0`. Damage is silent because every reader joins through `brain_symbol`, so the rows are invisible except as inflated coverage: `bb_health`'s embedding metric counts vectors no answer can use. | **FIXED** |

| R12 | **A `calls` edge binds cross-file to another file's import BINDING.** Import bindings are stored as `symbol_type='constant'` symbols (`readFileSync`, `join`, `existsSync`, …) owned by the IMPORTING file. The name resolver treats them as ordinary global candidates, so a call in file A binds to the binding symbol that file B created for its own import. | Measured on the code-only index (after the R3 fix and full reindex): **11,807 of the 11,995 `calls` edges bound to a `constant` are cross-file**, i.e. only 188 are same-file. Sample: `compilerNames()` in `script/measure-m11-typescript-javascript.ts` → `readFileSync` in `script/a3-relationship-enrichment/verify-enrichment-integrity.ts`; same for `main()`, `verifyDistDir()`. Top bound names are all Node builtins (`readFileSync` 4,955, `writeFileSync` 3,305, `join` 2,199, `existsSync` 1,997, `execFileSync` 1,991) — the L-1 defect class, now on the calls lane rather than the imports lane. This is the residual that keeps `calls` at 20.1% while it removes 241k false bindings; it is a precision defect, not a recall one. | **FIXED (lead)** — the analyzer already proves these edges are external: they carry `importedBinding: {specifier:"fs", binding:"readdirSync"}`. Nothing read it — not the resolver, not the gate. Added to the P0-2 external-claim gate, scoped to NON-relative specifiers so a legitimate local import keeps its binding. Measured: cross-file `importedBinding` edges **13,179 → 0**; the 14 rows still bound are exactly the relative specifiers (`./language-extensions.ts`, `../src/cart.js`, `../../../../src/util/project-id.ts`), so the gate is surgical rather than a blanket refusal. `calls` bound to a cross-file constant fell **11,807 → 1,398**. Total refused 61,439 of 61,453. | **FIXED** |

| R13 | **A poisoned head blocks the entire embedding backfill, and the failure is misreported as a provider outage.** `reconcileEmbeddingModel` counts a batch as "stalled" when `backgroundEmbedMetrics.embedded` does not move, and aborts after two consecutive stalls. A batch in which the provider refuses EVERY item by content-safety screening (HTTP 422) converts zero, so it scores as a stall — but a refusal is a settled per-item verdict, not an outage, and the items past it are perfectly embeddable. | **FIXED (lead)** — measured on this repository's own index: the 39,671 missing symbols ordered by rowid have a refused cluster of exactly **588 at the head** (probe: 40/40 refused at the head, **0/40** at each of three later regions, and the first embeddable row at index 588). The pass spent both stall budget on those 588 and stopped, abandoning 39,083 embeddable symbols behind them; because a refusal is never recorded, every run restarted at the same head and gave up in the same place. The message said "stopped early after repeated provider failures" while the provider was healthy throughout (HTTP 200 elsewhere, 0 OOM, 0 429). Fix: advance the cursor on ANY durable outcome (vector OR recorded refusal) and reserve `stalled` for a batch producing neither — the actual outage signature — plus a `stopReason` field so the CLI can say which. Verified: a run after the fix converted **182,608 → 187,305** vectors and drove missing **39,671 → 34,987**, and continued to 15,500/39,696 processed instead of aborting at 500. | **FIXED** |

| R14 | **`bb health` announces that semantic search is unavailable precisely when it is working.** The `EMBEDDINGS_BACKFILL_PENDING` wording chose its sentence with `compareModel && compareModel !== configuredModel ? "falls back to X" : "no populated dense space is usable"`. The else branch therefore catches the HEALTHY case — the read path comparing in the configured space itself — and reports it as a total failure. | **FIXED (lead)** — measured at 99.67% configured coverage (220,882/221,610): `bb health` printed "no populated dense space is usable — semantic answers are declared unavailable", while `bb_ask` on the same index answered with similarity-scored matches from the configured 4096-dim space. The residual gap is separately true and now stated as such: `pendingBackfill` is exactly `configuredEntities < symbolCount`, so the 728 permanently REFUSED symbols (R13 — content-safety, not an outage) keep it true forever. The message now distinguishes three cases and says the space IS live with 728 symbols holding no vector. | **FIXED** |

| P1/P2 | **The C/C++ transitive header chain was unreachable, which silently deleted the product's cross-language backbone.** Two independent places required a paragraph of direct evidence that `#include` does not provide. (P1) `cross-language-evidence`'s `import-path` mechanism demanded the source file's OWN include row name the target file. (P2) `macro-include-binding` resolved includes only by project path, refusing a bare basename. But a C++ translation unit almost never includes the header that defines the macro it calls — it includes `precomp.h`, which includes the header, and `#include "precomp.h"` is a BASENAME the compiler resolves with `-I`, which the index does not store. | **FIXED (lead)** — measured on the aspnetcore corpus (11,875 files): of 941 settled cross-language edges, only **14** were named by a direct include of the source file, and only **409 of 36,152** stored includes were bare basenames that are project-unique. Both rules therefore collapsed the backbone. Added `include-chain` as a DECLARED mechanism (breadth-first over stored include rows, depth ≤8, file-bounded) and basename (`-I`) resolution to both the evidence walk and the macro binding walk, exploring every candidate so the existing `first-order` tier declares the ambiguity instead of a silent preference hiding it. Verified: cross-language edges **174 → 905**, cpp→c resolved calls **225 → 924** against a 932 baseline, `DBGERROR_HR` restored to exactly **722** (baseline 722), `bridge_mechanism` populated on every row. Precision re-verified against source at the stored lines (`iisca.cpp:2882` → `DBGERROR_HR(hr);`, `secutils.cpp:1094` → `DBGERROR_HR( hr );`, definition `dbgutil.h:96`). The negative control is decisive: basename-chain reachability recovers 889/941 (94.5%) of real edges against **0/400** random different-language file pairs, so a name coincidence cannot produce the split. | **FIXED** |

| B4 | **The benchmark's manual block described a bb that no longer existed, and its drift gate structurally could not see it.** `docs/data/public-tools.json` pinned `packageVersion: 0.2.2`; `package.json` has been `0.2.4` since 2026-11-29. `manual-block.ts` renders every arm-B/C/D prompt from that JSON, so every measured agent was told it was driving bb 0.2.2. The gate compares the committed block against a render of the SAME JSON — both sides derive from one input, so when the input went stale the gate compared stale against stale and printed "unchanged" for five days, including the window the published agent-utility result was measured in. | **FIXED (lead)** — regenerated the artifact (`verify-tool-docs.ts --write`, one-line version diff) and re-froze the block (one-line diff). Added a STALE SOURCE check that reads `package.json` and refuses when the version rendered into the block differs from the version the repo actually is, naming the remedy (regenerate the tool artifact FIRST — re-rendering alone reproduces the stale text from the stale JSON). Verified to discriminate: restoring `0.2.2` in the JSON makes the gate print STALE SOURCE and name both versions; restoring returns "unchanged". | **FIXED** |

### R3 / R8 / R10 - what the lead fixed, with measurement

Three of reviewer-1's ten items were cheap, high-leverage and independent of the
unfinished resolution pass, so they are fixed in this change set rather than queued.
Each was re-measured on a purpose-built `/tmp/r3fix` fixture after `npm run build`:

| id | before | after | how verified |
|---|---|---|---|
| R3 | `node:fs:readFileSync` **bound** to a project-local `readFileSync`; 0 of 12,556 stdlib-shaped rows carried any external marker | binds to **nothing**; carries `isStdlib=true isExternalTarget=true` | fixture import inspected in `brain_relationship` before/after |
| R8 | `src/latest.ts`, `src/inspection.ts` -> `layer=test` | `layer=core` | `SELECT layer` on the fixture symbols |
| R10 | `BB_LOG_LEVEL=DEBUG bb index` -> **0** DEBUG lines (env inert; only integers worked) | **2** DEBUG lines, matching `--verbose`; `BB_LOG_LEVEL=1` still works | counted DEBUG lines in each invocation |

R1, R2, R4, R5, R6, R7, R9 remain OPEN and are deliberately NOT fixed here:
R1/R2/R9 change ranking and gravity semantics and need the C7 measurement first;
R4/R5/R6/R7 require a per-phase outcome record (the same gap recorded for taint and
relationships), which is a schema addition rather than a patch.
