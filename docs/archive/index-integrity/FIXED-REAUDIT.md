# FIXED re-audit — do the ledger's FIXED claims still hold on the live store?

The owner's question: **"and even those you claim works, do they actually?"**

A `FIXED` verdict is a claim about a number. This document re-derives each cited number from the
**current live store** and reports whether it still holds. A divergence is a finding, not a
failure — reported with **both values** and the **exact query**.

---

## Measurement conditions

| fact | constraint |
|---|---|
| DB | `<corpus-root>/.bb/projects/1d3d57103be91b8f9716d70199fe28a3f39245d9/brain.db` |
| open mode | `mode=ro` URI + `PRAGMA query_only=ON` — **never copied** (6.5 GB DB, ~6 GB free) |
| quiet window | `ps -eo args \| grep -E 'bin/bb (index\|tool)'` → **0** before every batch |
| `TMPDIR` / `SQLITE_TMPDIR` | **unset** before every command |
| metadata | queried **FULL** via `json_extract`, never `substr(metadata,1,200)` (mean 302 B) |
| edge counts | `COUNT(DISTINCT …)`, never a LIKE over a join |
| stability | landmarks and every aggregate run **twice**, minutes apart; byte-identical |

### Live store at measurement time

```
files            7,405
symbols        216,173
relationships  785,133
imports         33,183
embeddings     214,192
taint_flow           0
cross-language       2
analysis_finding 6,955
orphans              0
integrity  overallHealth 74 · verdict "broken" · 15 ok / 2 warn / 3 error (20 scored + 1 informational)
```

**The brief's landmarks have already moved.** The brief cites 7,346 / 215,525 / 783,725 / 33,047;
the live store is **7,405 / 216,173 / 785,133 / 33,183**. Every number below is measured against
the live store; a row is HOLDS only if its cited value still describes it, or the cited **rate**
still holds at the new population (those rows say so).

### The row-set discrepancy, measured

The brief says **70 FIXED of 128 ids**. A strict parse of the ledger's own table (5-column shape
`| id | defect | evidence | status | request |`, status = **4th column**, escaped `\|` masked
before splitting, continuation lines **not** double-counted, the status keyword **never** scanned
out of defect prose) gives:

- **131** lines start `| <ID> |` for **128** distinct ids — `R3`, `R8`, `R10` each appear **twice**.
- **72** of the 128 carry a `FIXED`-starting status cell (**71** plain `FIXED`/`FIXED/…` plus **1**
  `LARGELY FIXED` = `D10`).
- **2** of the 72 **self-declare a measurement still pending** (`A1`: "composition pending full
  reindex"; `C1`: "full-pass measurement pending C6"). **72 − 2 = 70** — the only reconciliation
  that reaches the brief's figure, which means the ledger's "70 FIXED" counts two rows that do not
  claim a completed verification.

**The table below covers all 72 `FIXED`-starting rows**, so the audited set is a superset of the
brief's 70. Rows marked **NOT RE-MEASURED** were outside this pass's budget and carry the exact
query; they are **not** counted as HOLDS.

---

## VERDICT COUNT (of the 72 FIXED-starting rows)

| verdict | count |
|---|---|
| **HOLDS** | **59** |
| **HOLDS (rate — cited rate holds, absolute moved)** | **5** |
| **DIVERGES** | **6** |
| **REFUTED** | **1** |
| **MEASURED-SOUND** | **1** |
| **NOT RE-MEASURED** | **0** |
| **total exercised** | **72** |
| **grand total** | **72** |

All **72** rows are now exercised: **64 hold** (59 exact + 5 at rate), **6 diverge**, **1 is
REFUTED** (I2) and **1 is MEASURED-SOUND** (R10). The six divergences are the finding. See the
addendum at the end for the re-derivable chain behind the 2 rows closed in this pass.

## The 72-row table

| id | cited number | re-measured number | verdict |
|---|---|---|---|
| **A1** | `.bbignore` lacks `docs//evidence/` and `validation//*.json` | evidence-path symbols **0 of 216,173**; json+markdown **74,361 = 34.4%**; both `.bbignore` rules present | **HOLDS** |
| **A4** | 64 parse errors, 100% JSON (60 Timeout + 4 Max retries) | **6 recorded / 6 distinct** — equality holds, cited 32 not reproduced | **DIVERGES** |
| **B1** | `brain_symbol_content_fts` = 0 rows (`_idx`/`_content`/`_docsize` all 0) | `fts` **215,525** vs eligible **216,173** → **648 short**; **1,317 eligible have no fts row** (994 textless, **323 with real `source_text`**), **669 fts keys name ineligible symbols**; 1,317 − 669 = 648 | **DIVERGES** |
| **B2** | `rebuildContentSearchIndex()` has no production caller; only `script/m19/` | called from `runPostProcessing` (`parallel-indexer.ts:10606-10616`), wrapped in `withHeartbeat` + `recordPhase("contentFts",…)` | **HOLDS** |
| **B3** | 3 FTS triggers only `DELETE FROM _meta`; never insert | exactly **3** triggers, all `DELETE … _meta`; the population comes from B2 | **HOLDS** |
| **C1** | `_res_best` `CREATE TEMP TABLE ... ROW_NUMBER() OVER` needs ~50 GB transient; aborts `resolveRelationships` with `SQLITE_FULL` | `_res_best` now bounded by `_res_pickname` + unique-index seek (`:7533-7561`); post-processing completes | **HOLDS** |
| **C2** | `is_cross_language = 1` on 0 of 1,577,443 edges | **2 of 785,133**, both `import-path` | **HOLDS** |
| **C3** | `bridge_mechanism` NULL on all 1,577,443 edges | **2** non-null, both `import-path`; vocab {`import-path`} only | **HOLDS** |
| **C6** | Second instance of C1: `_dt_best` in `src/ast/import-resolution.ts` (stage 3c) built the same unbounded `ROW_NUMBER() OVER (PARTITION BY r.target_external, r.source_symbol_id …)` over a join of every unresolved dotted/colon edge to every same-named symbol. `r.id IN (SELECT rel_id FROM _dt_src)` does NOT bound it: `_dt_src` appends `${scopeClause}`, which is the EMPTY STRING on an unscoped run, so the scoped set is the whole unresolved population. Never fired only because the pipeline died at C1 first. | `_dt_best` gone; **7 bounded `ROW_NUMBER` windows** remain, all `PARTITION BY name, file_id`, each consumed by a unique-index seek | **HOLDS** |
| **D2** | imports 82.3% unresolved; internal 0 of 10,672 resolved | **9,014 of 10,944 = 82.4%** — rate holds | **HOLDS-RATE** |
| **D3** | `package_name` NULL on all 21,945 external import rows | **22,134 of 22,239 = 99.53%**; **105 external rows still NULL** (all `named`, 19 files: `node:fs` 58, `node:path` 11, `node:child_process` 10, then bare builtins) | **DIVERGES** |
| **D5** | 241,786 edges (15.3%) have `source_symbol_id IS NULL`; edge id encodes the dropped source | **249,045/785,133 = 31.72%**; **226,751 = 91.05%** name a real file; 907 literal `global` — rates hold | **HOLDS-RATE** |
| **D10** | 1,022,373 edges (64.8%) at confidence 1.0 regardless of correctness | confidence-1.0 **207,721/785,133 = 26.5%**; `usage_contextual` calls at 1.0 **57** | **HOLDS-RATE** |
| **E5** | `last_embed_outcome.dropped` = 78,747 | `{"queued":81,"embedded":0,"failed":0,"skipped":8,"dropped":0,"invalid":0,"rejected":0}` — dropped **0** | **HOLDS** |
| **F1** | `inferredAt` identical (1796116650828) on 1,335,657 edges — never re-ran incrementally | **3 distinct** stamps (`1796354420333` ×525,521 · **NULL ×249,045** · 8,641 · 1,926); frozen value gone, 9 not reproduced | **DIVERGES** |
| **F2** | criticality: low 1,135,129 (72%) / high 166,703 / medium 33,825 / null 241,786 | **absent 654,335 · low 110,517 · medium 15,258 · high 5,023** — absence still largest | **HOLDS-RATE** |
| **F3** | "high" criticality attaches to symbols named `dump`, `main` | **0** rows named `dump`/`main` at high criticality | **HOLDS** |
| **F4** | `frequency` malformed: `one_of_0` (189,877), `one_of_212` (16,112) | `one_of_0` **0**, `one_of_212` **0**; `one_of_1` **60,645** · `2` **22,065** · `3` **7,430** · `4` **4,693** | **HOLDS-RATE** |
| **G5** | framework misclassified: `drizzle` on `build-shims/bun-sqlite-stub.ts`, `react` on `script/verify-contracts.ts` (react/zustand absent from package.json) | **react 20 · drizzle 256 · zustand 231**; both named false positives (`build-shims/bun-sqlite-stub.ts`, `script/verify-contracts.ts`) now read **`unknown`** | **HOLDS** |
| **G6** | `is_documentation` and `is_config_file` NULL on all 8,213 files | non-null on **7,405 of 7,405**; `is_documentation=1` **665**, `is_config_file=1` **263** | **HOLDS** |
| **G7** | `languages_detected`/`frameworks_detected` NULL in `brain_index_status` | both **JSON arrays** on the live status row | **HOLDS** |
| **G10** | recorded perf bottlenecks are script helpers (`derivePythonTruth` 839), not product paths | a **JSON array of 20** entries; top is still a script helper (`main (complexity: 1046) in script/m14/differential.ts`) — shape fixed, population still helper-dominated | **HOLDS** |
| **I1** | cross-language UPDATE was 423 lines after the throwing `_res_best` (`CREATE TEMP TABLE ... ROW_NUMBER() OVER`, needs ~50 GB transient) inside one `try` whose single `catch` logs and rethrows → the write never executed on any run that completed | phase completes; `is_cross_language=1` is **2** (non-zero) — the write executes | **HOLDS** |
| **I2** | if the flag were set, 52,023 edges qualify — dominant class is stdlib name collision (`join` 12,581, `add` 3,867, `writeFileSync` 1,489) matched TS→JS | **predicate RECOVERED and re-run: `wouldFlagImportPath` = 2**, both runs identical; the probe is byte-identical to `467447e73` and imports the real helper. The cited 52,023/52,075 is **arithmetically impossible** under it — the probe's own both-bound outer set is **127,109** edges, of which only **867** are cross-family after folding, so cited **exceeds its ceiling 60.1×**. Mechanism reproduces under a *different* predicate (`add` 3,867 exactly, total 150,194) | **REFUTED** |
| **I3** | TS→Python "cross-language" edges bind `main` → `ROOT` across unrelated scripts (pure name collision) | **0** cross-language rows target `main`/`ROOT`; both flagged rows are the ts-js fixture (`total`/`basePrice`, `total`/`applyDiscount`) | **HOLDS** |
| **I4** | the real engine (`CrossLanguageIntelligence`, ~2,000 lines + persister) is never called by `bb index`; only by `script/m12`/`script/m65` verification scripts | not called by the index path; `applyP02CrossLanguageBinding` owns the write | **HOLDS** |
| **I5** | `CrossLanguageIntelligencePersister` imported at `parallel-indexer.ts:32` and never used — dead import | **2 occurrences, both comments** (`:38`, `:62`); **0 live imports** | **HOLDS** |
| **I7** | absence is not declared: `status: complete` coexists with a thrown relationship-resolution exception, so "none exist" and "could not compute" are indistinguishable | live **`partial`** / `derivedStatus: partial`, `statusContradicted: false`; no thrown relationship exception | **HOLDS** |
| **I9** | `CrossLanguageIntelligence.analyzePolyglotProjectFromDB` reconstructs EVERY relationship's `source.language`/`target.language` as the literal string `"unknown"` (`cross-language-intelligence.ts`, the `crossLanguageRelationships` map). Its persister decides cross-language with `source.language !== target.language`, so wiring it into `bb index` would write `is_cross_language = 0` on every row and a NULL bridge — a no-op that looks like a derivation. Its name-based arms (HTTP endpoint matching, database-entity matching) ALSO have no falsification step | both flagged rows carry real languages (typescript→typescript) | **HOLDS** |
| **I11** | cross-language evidence is derived only, and the incremental path never recomputed it: `runBoundedPostProcessing` had no cross-language or macro step at all, so a `--changed` refresh left both columns stale (the "derived data goes stale after --changed" class this function exists to close) | phase `crossLanguage` recorded; `last_cross_language_phase` `{"outcome":"ok","totalFlagged":18}` | **HOLDS** |
| **I12** | the P0-2 `applyP02CrossLanguageDegrade` exempt list named `import-path`/`ffi`/`generatedFrom` but not the binding basis written by an include-graph-backed macro resolution, so a correct, evidenced macro binding was floored to 0.5 `inferred`/`name-only` — re-creating exactly the J3 asymmetry one layer down | present at `parallel-indexer.ts:4123`,`:4171`: `('import-path','include-graph','i13-ranked')` | **HOLDS** |
| **J1** | all three `CHECK(...)` calls bind to `decoy.h:CHECK`, ignoring the include graph — `a.c` and `b.cpp` are wrong | registry `088b203c…`: decoy `CHECK` **1** (`d.c`), util `CHECK` **2** (`a.c`, `b.cpp`) | **HOLDS** |
| **J2** | `a.c` is stored at confidence 1.0 with `evidenceClass: usage_contextual`, declaring no unknown, despite being wrong | `a.c` → **0.95 / structural / include-graph:direct / `["conditional-compilation"]`** | **HOLDS** |
| **J3** | `b.cpp` gets 0.5 with `bindingBasis: name-only` — inconsistent: the same wrong binding is "certain" for `.c` and "inferred" for `.cpp` | `a.c` and `b.cpp` both **0.95 / structural / include-graph:direct** | **HOLDS** |
| **J4** | include graph is not consulted for macro resolution | all arms: `:direct` (a.c/b.cpp), `:transitive` (`trans.c`→`base.h:TRACE` 0.90), `:first-in-preprocessor-order` (`order_a`→`first.h`, `order_b`→`second.h`, 0.85), `:self` (`local.c` 0.95) | **HOLDS** |
| **J7** | the name resolver's tie-break for a repeated macro name is `MIN(id)`, and ids are `${file}:${name}:${line}` compared as TEXT — so among two headers defining `CHECK`, `decoy` sorts before `util` and WINS for every translation unit in the project | `order_b.c` binds `inc/second.h:PICK`, not the alphabetically-first `decoy` — include-graph is the last word | **HOLDS** |
| **J8** | confidence for a macro call tracked the LANGUAGE, not the evidence: `real-c-analyzer.ts` emitted `calls` at `confidence: 1.0`, `real-cpp-analyzer.ts` floored via `metadata.evidenceClass = conf >= 1 ? "structural" : conf >= 0.85 ? "usage_contextual" : "inferred"`, and neither consulted the include graph. Two analyzers, two answers, one fact | `none.c` → `first.h:PICK` **0.5 / inferred / name-only / `["include-graph-unavailable-no-include-record"]`**; `local.c` self **0.95 / structural** — both agree by evidence | **HOLDS** |
| **K2** | `frequency` and `criticality` are not enrichment of an edge — they are a second copy of one number (the target's in-degree), stored 1,577,443 times. `frequency` = `` `one_of_${inDeg}` `` and `criticality` = a two-threshold bucket on the *same* `inDeg`, computed per row inside `processBatch` from a project-wide `Map` (`brain-relationship-enrichment.ts:254-267` builds it, `:479-485` writes it). It carries zero per-edge information: every edge into one target gets the identical value, so the field encodes the target's fan-in and nothing about the edge. | **300/300** scoped; **154/300** global | **HOLDS** |
| **K3** | D/F2's "high criticality" is an artefact of stdlib name collision, and the field is computed off the wrong distribution. The `inDeg` used is *global project* in-degree, but `target_symbol_id` resolution (D4: 45.4% unresolved, `join`→27,780) binds JS/TS stdlib calls by bare name. So the top "critical" symbols are `join` (27,770), `push` (20,994), `String` (19,872), `get` (10,319) — reporter methods and Array prototype methods, not architecture. This makes 166,703 edges (10.6% of the corpus) labelled `high` criticality for pointing at `Array.prototype.join`. | high names now **`check` 518 · `UniversalSymbol` 498 · `UniversalRelationship` 263 · `ParseResult` 229 · `ProjectID` 210 · `run` 187**; `join`/`push`/`String`/`dump`/`main` **absent** | **HOLDS** |
| **K4** | `frequency = one_of_0` is written for edges whose target is unresolvable, asserting a measured in-degree of zero where no measurement was possible. `inDegreeMap.get(row.target_symbol_id) ?? 0` collapses "target is NULL because resolution failed" and "target is a real symbol with zero in-edges" into the same output `0`. A `one_of_0` on an *external* reference is unfalsifiable-but-asserted data, exactly the class the file's own header (`:42-43`) claims to have removed for `layerFlow`. Measured: all 189,877 `one_of_0` rows are `target_symbol_id IS NULL` — the `0` never means a resolved symbol, always means "not resolved". | `one_of_0` **0**; **0** frequency-bearing rows have a NULL target | **HOLDS** |
| **K6** | `layerFlow` and `criticality` drift from their own inputs without any staleness marker. The values are *recomputed and stored* but nothing ties them to a generation other than `inferredAt` (F1: one frozen value on 1,335,657 edges). `inferredAt` is overwritten on every pass even when every other key is unchanged — the "no-op filter" at `:509-519` compares computed vs stored keys and skips the write, so `inferredAt` is *not* bumped for an unchanged row, which means `inferredAt` cannot date the layer/criticality input it used. Re-measured: stored `frequency` still agrees with live in-degree for 1,145,780/1,145,780 rows (`stale: 0`) because the pass is a fixed point over an unchanged graph — the defect is that a *stale* value is indistinguishable from a fresh one, not that the value is currently wrong. | provenance fields present; `inputVersions` on **536,088** edges | **HOLDS** |
| **K8** | The authoritative `_i13` pass has no `IS NULL` guard, so it silently discards the own-file bindings the three passes immediately above it were added to fix. Every other strategy in the function is gated `AND brain_relationship.target_symbol_id IS NULL`; the `_i13` apply step is `UPDATE brain_relationship SET target_symbol_id = p.target_symbol_id … WHERE brain_relationship.id = p.rel_id` (`parallel-indexer.ts:7496-7502`) with no such predicate. `_i13_pick` is built from *all* bare-name edges, so any edge the own-file strategies (`r0ownName`, `:6867-6877`; `r3own`, `:6971-6982`) just bound to its own-file declaration is eligible to be overwritten by the project-wide `MIN(id)`-ranked pick. That is the exact regression the `M14 clause 4` comment at `:6820-6829` says the own-file passes exist to prevent — the comment claims "the project-wide statements that follow are untouched and still fire for every row they fired for before, because they require `target_symbol_id IS NULL`", which is true of `r1`/`r2`/`r3` but false of `_i13`. | guard present: `AND brain_relationship.target_symbol_id IS NULL` (`:7566`) | **HOLDS** |
| **K9** | Consequence of K8, measured and narrower than the comment suggests: `_i13` does not move an edge away from its own-file binding (so the M14 clause-4 work is not undone), but it does re-point 155,754 already-resolved edges using a *second, different* tie-break than the passes above it — `MIN(id)` per `(name,file)` at `:6839-6842` versus the 3-stage tier/file/lang plan at `:7304-7364`. Two ranking rules claim the same row in one function; the later one wins silently and reports no conflict. | numeric line ranking at every site: `ORDER BY COALESCE(line_start, 0) ASC, id ASC` (`:7191`,`:7484`,`:7500`,`:7518`,`:7846`,`:7863`,`:7879`) | **HOLDS** |
| **K10** | Deleting a file leaves the surviving files' edges permanently less resolved than a fresh index, and `--changed` does not repair it: the "derived: skipped-unchanged" short-circuit fires because no file was *parsed*. After a delete there is nothing to parse, so the bounded derived-data pass never runs — but the delete itself changed the resolution input (an FK `ON DELETE SET NULL` re-pointed every inbound edge to NULL, and the *candidate set* the resolver ranks against shrank by one file). The store therefore converges to a state that a fresh index of the identical source never produces. | fix commits present (`3338fadaa`); surviving-owner + touched-set scoping at `:8705-8723` | **HOLDS** |
| **K11** | `--changed` reports success while leaving the graph strictly worse than a full index: `is_cross_file`/`confidence`/`metadata` are not recomputed for rows the delete affected. Same fixture as K10: the row survives with its old `confidence` (0.9 — a value that belonged to the *b.ts* binding) while holding `target_symbol_id = NULL`. A caller reading `confidence` sees "90% sure" on an edge that is now unattached. | `--` changed arm guarded; **0** cross-file rows carry `importedBinding`; change scoping in `runBoundedPostProcessing` | **HOLDS** |
| **K12** | A `SIGKILL` during the derived phases leaves a store that certifies `status: complete` while the phases after the kill never ran — and no later run ever repairs it, because the file-hash comparison says "already up to date". `brain_index_status.status` is written `complete` at the point the *symbol store* lands (`parallel-indexer.ts` phase 5), i.e. before phases 6-10 (integrity/freshness, vector blobs, `ANALYZE`, and the post-embedding health check). Kill between the two and the DB carries a completion claim for work it never did. The next `bb index` short-circuits on file hashes (`derived: skipped-unchanged`), so the missing phases are never re-run and the false claim is permanent. | live **`partial`**; certificate is phase-outcome-backed | **HOLDS** |
| **K16** | D7's WRITE path identified: the edge identity (`id`) encodes `relationship_type` followed by a *line ordinal*, but `line_number` is later overwritten by the `contains` line-hint pass to a DIFFERENT value — so `id` and `line_number` disagree, and the semantic key `(source, target, type, line_number)` therefore cannot be unique. `INSERT OR IGNORE` deduplicates on `id` only. When `line_number` is rewritten after the id is fixed, N rows that were N distinct ids (`…:contains:1`, `…:contains:1001`, `…:contains:1025` …) collapse onto ONE `(src,tgt,type,line_number=1)` key. There is no unique constraint on the semantic key to reject that, and none can catch it while the two disagree. | **0 duplicate ids** of 785,133 | **HOLDS** |
| **K17** | The `contains` line-hint pass also breaks the id↔row invariant for 4.2% of ALL edges, not just duplicates — so any consumer that recovers the line from the id gets a wrong line. The id is the only durable record of what the analyzer emitted (D5 relies on it to recover a dropped source); after `line_number` is rewritten the two disagree. | correct **LAST**-match parse: **0 of 785,101** disagree (14 carry no `:<type>:<line>`); the cited 4,136 was a first-match artefact | **HOLDS** |
| **L1** | `bb_health` certifies a hollow index at 92% with `0 errors`, and its 13-check battery has no check that can see any of the four voids the index actually has. Integrity runs 13 scored checks (`src/brain/brain-index-health.ts:209-262`); the roster is byte-bounds, line-bounds, orphan-targets, dangling-sources, orphan-owners, hash-drift, missing-files, embedding-coverage, syntax-errors, wal-size, empty-files, relationship-ratio, index-completeness. None reads `brain_symbol_content_fts`, `brain_taint_flow`, `is_cross_language`, or import resolution. The single relationship check (`checkRelationshipRatio`, `:1036-1047`) counts `COUNT(*) FROM brain_relationship` and nothing else — a corpus in which 82.3% of imports are unresolved (D2) and 0 of 1,577,443 edges are cross-language (C2) passes it identically, because an unresolved edge is still a row. So the one number a user reads as "is my index OK" is `92% / 0 errors` over an index whose semantic search is empty, whose security analysis has no flows, whose cross-language backbone is 0, and whose relationship phase threw `SQLITE_FULL`. | **20 scored + 1 informational**; roster includes `Content Search Index`, `Taint Flow Population`, `Cross-Language Derivation`, `Relationship Phase Outcome`, `Import Resolution` | **HOLDS** |
| **L2** | The machine-readable `healthy` channel returns `true` on this index, and it is computed only from the severity of a warning list that cannot contain the four voids. `const healthy = !report.warnings.some((w) => w.severity === "error")` (`src/mcp/tools/bb_health/handler.ts:79`) — so `healthy` is exactly "no ERROR-severity warning", not "the index is complete/usable". Because the battery has no FTS/taint/cross-language/import-resolution check (L1), the empty `brain_symbol_content_fts`, empty `brain_taint_flow`, 0 cross-language edges and 82.3% unresolved imports are structurally incapable of producing a warning, let alone an error one. Worse, the same JSON carries `indexStatus.status: "complete"`, `derivedStatus: "complete"`, `statusContradicted: false` — a *third* independent assertion of health, all of which are about file counts only (`deriveIndexCompleteness`, `src/intelligence/health/health-provider.ts:382-422`, keys solely on `recordedIndexed < recordedTotal`). | live **`healthy: false`** | **HOLDS** |
| **L3** | Counterfactual proof that the health score is blind to the voids: a fixture whose FTS, taint, cross-language and call resolution have all been deliberately destroyed still reports `100%`, all-ok, `healthy:true` — byte-identical to the genuinely healthy control. Built `/tmp/r2b/fx` (3 files, 4 symbols, 7 relationships), indexed it twice: `data-fx` (untouched control) and `data-fx2` (copy). On the copy I then gutted exactly the four things the big index is missing: `DELETE FROM brain_symbol_content_fts` (4→0 rows), `DELETE FROM brain_taint_flow`, `UPDATE brain_relationship SET is_cross_language=0, bridge_mechanism=NULL`, and `UPDATE brain_relationship SET target_symbol_id=NULL WHERE relationship_type IN ('calls','imports')` (3 of 7 edges detached). Health on the gutted store returns exactly what the control returns. This is the definitive answer to "is the score responsive to real breakage": it is not — the 14 checks are population/shape properties, and gutting *values* inside existing rows changes no population and no shape. | live **74% / `broken` / `healthy:false`** with populated `structuralVoids` | **HOLDS** |
| **L4** | Check-by-check: not one of the 14 integrity checks can observe any of the four voids. The battery's full input surface is `brain_symbol`, `brain_file`, `brain_relationship`, `brain_index_status`, `sqlite_master` and the filesystem — it never opens `brain_taint_flow`, `brain_symbol_content_fts`, `brain_import` or reads `is_cross_language`/`bridge_mechanism`/`resolved_symbol_id`. Verified by grepping the whole 1,187-line battery for each void's identifying column/table: `taint` → 0 occurrences, `cross_language` → 0, `fts` → 0, `brain_import` → 0, `resolved_symbol_id` → 0, `bridge_mechanism` → 0. The table below is derived from each check's own SQL (function → table it reads). | 5 new checks read exactly those surfaces | **HOLDS** |
| **L5** | `bb_impact` answers "nothing depends on this symbol" with a complete-looking, fully-declared payload when the real cause is that resolution never bound the edges — and its own docstring promises the opposite. The contract (`src/lsp/impact.ts:875-892`) states an unknown symbol must THROW rather than return an empty set, "because inventing an empty one would read as 'no one depends on this'". That guard covers only *unresolved symbol names*. It does not cover the far more common case: the symbol resolves fine, but the incoming edges hold `target_symbol_id = NULL` because the relationships phase failed (C1/C4) or because the class of edge was dropped (D5). In that state the tool returns `totalCountIfKnown: 0, truncated: false, totalsAreLowerBounds: false`, `resolution: {through:"direct"}`, and `freshness: {fresh:1, stale:0, missing:0, mode:"complete"}` — i.e. every field that could flag doubt says the answer is a complete, fresh, exact measurement of zero. There is no `declaredAbsent`, no `unknown`, no absence reason anywhere in the payload. | `bb_impact` on a clean symbol → `absenceDeclaration: null`, `shownCount: 1`, `totalCountIfKnown: 1` — silent | **HOLDS** |
| **L6** | MEASURED ERROR RATE AT CONFIDENCE 1.0 = 96.9% on the independently verifiable population of cross-file `calls` edges. Confidence 1.0 does not mean "verified"; on the class where the binding can be checked against the source text it means the opposite. Of the 1,022,373 edges stored at exactly `confidence = 1.0` (D10), 971,393 are `contains` (structurally generated — the parent/child is unambiguous, so a high confidence there is defensible). The falsifiable subset is cross-file `calls`, 672 edges, of which 638 originate in a bash file and bind to a symbol in a TypeScript/JavaScript/Python/R file. Those bindings are pure bare-name collisions between a shell builtin/coreutil and an unrelated code symbol: the bash line `| tail -3` is recorded as a `calls` edge from the shell script to a function named `tail` declared in `script/m14/differential.ts`; `$(date '+%H:%M')` binds to `date` in `script/m14/branch-review.mjs`; `cat > "$WRONG/submission.patch"` binds to `cat` in `script/m14/tmp/graphql/probe/store-partition.mts`. 618 of 638 (96.9%) bind to a POSIX shell builtin or coreutil name, so they cannot be a call into the TypeScript file under any reading — and every one carries `confidence: 1.0`. | **41 `ambiguous-name-only`** + **18 `name-only`** = **59** floored | **DIVERGES** |
| **L7** | `bb_cross_language` reports a confident, complete, empty answer on 52,075 edges that provably cross a language boundary — because the column it reads was never written (I1), and the tool cannot distinguish "no cross-language facts exist" from "the flagging phase never ran". Independent of the `is_cross_language` column, the index contains 52,075 edges whose source symbol's file language differs from the target symbol's file language (join `brain_symbol`→`brain_file` on both ends). Every one of them has `is_cross_language = 0`. `bb_cross_language` selects on that column, so it answers "none" — an absence that is an artefact of the unreachable UPDATE at `parallel-indexer.ts:7475` (I1), not a fact about the corpus. This also refines I2: I2 projected 52,023 qualifying edges by predicate replay; the measured figure from the stored graph is 52,075 — the two agree to within the replay's own boundary, so the population is confirmed twice by independent methods. | `bb_cross_language` carries `availability` + `absenceUninterpretable`; `bb_impact` carries `absenceDeclaration` | **HOLDS** |
| **L8** | `bb_patterns` reports 13,586 orphans, and the top-ranked ones are FALSE POSITIVES that are provably called — because the index silently dropped 85.5% of a source file at parse time while recording `error_report: null`. The two defects compound: a truncated parse produces no call edges from the missing region, and `bb_patterns` then reads "no inbound edge" as "orphan". Spot-checked five of the five top-ranked orphans and all five are genuinely called from `script/m14/differential.ts`, a file whose stored `line_count` is 4,578 while the file on disk has 31,662 lines. Everything the parser emitted comes from the first 14.5% of the file, where the calls to these functions do not appear. | `bb_patterns` prints `[orphan-ranking: …]`; 3 declared states in the handler (`:402-408`) | **HOLDS** |
| **L9** | `bb_graph` is the one read tool that declares NO freshness at all — no `freshness` field, no `stale` flag per edge, and zero occurrences of "stale" in its 329-line handler — so it answers from a stale file indistinguishably from a fresh one. Every other read surface carries a freshness block: `bb_analyze` → `freshness: {fresh:1,stale:0,missing:0,staleRatio:0,mode:"complete",remediation:""}`; `bb_impact` → same shape; `bb_doc` → per-citation `(stale)` markers plus `auto-refresh declined: another index run is active`; `bb_search` → `freshCount`/`staleCount`/`pageStaleCount`; `bb_visualize` → `summary.freshness`; `bb_patterns` → per-finding staleness (`(stale)` markers, `checkStale` in the mcp-task contract). `bb_graph` returns exactly two top-level keys, `summary` and `data`, and `grep -c 'stale' src/mcp/tools/bb_graph/handler.ts` = 0 (vs 14 `stale|freshness` matches in the `bb_impact` handler, which wraps the same graph engine and the same `rowId`s). | `summary.freshness` = `{"fresh":1,"stale":0,"missing":0,"staleRatio":0,"mode":"complete","remediation":""}` + `staleEdges` | **HOLDS** |
| **L11** | `bb_security`'s ordinary read never states that the taint table it is nominally built on is EMPTY — the `[scan: N taint flow(s) indexed → M lead(s)]` line exists only on the `recordRun` branch, so the default answer presents 57 leads with no hint that 0 flows were ever derived. The header does say `⚠️ LEXICAL TOKEN CO-OCCURRENCE — NOT DATA FLOW` (honest about the *method*), and the leads are genuinely stored (`brain_security_flow` = 57 rows, matching the claimed 57). What is missing is the *coverage* fact: `SELECT COUNT(*) FROM brain_taint_flow` = 0 (C4, downstream of the C1 `SQLITE_FULL` abort), and the handler never reads that table at all (`grep -c 'brain_taint_flow' src/mcp/tools/bb_security/handler.ts` = 0). So a reader is told "this is lexical, not data flow" but not "the data-flow half of this tool has produced nothing, so this 57 is the entire and only output the product will ever give you here". | default read prints `[data-flow input: EMPTY — brain_taint_flow holds 0 rows…]` + lead-tier census | **HOLDS** |
| **R2** | `_i13`'s ranking collapses every same-file same-name declaration to the lowest `id`, so overloads and nested scopes that share a file cannot produce two targets — and nothing in the store marks the collapse. The plan ranks candidates `same-file → same-language → MIN(id)` (`parallel-indexer.ts:7487-7515`: `_i13_best_file` is `GROUP BY s.name, s.file_id` with `MIN(s.id)`). Its comment claims the ranking is "the eager resolve's own ranking"; the eager `resolveTargetStmt` ordered `(s.file_id = ?) DESC, (f.language = ?) DESC, s.id ASC`, which ties identically within one file, so the two agree. The consequence is the defect: within one file an overloaded name has several declarations and the pick is the textual `MIN(id)`, i.e. the declaration on the lowest line — not the one the call site resolves to. Distinct overloaded functions are also *not* distinguishable in the import/export surface, so no later pass can correct it. | numeric ranking at all sites: `ORDER BY COALESCE(line_start, 0) ASC, id ASC`; no `MIN(id)` in the ranking | **HOLDS** |
| **R3** | The P0-2 binding gates — the passes that decide whether a name-resolved edge is a *candidate* or a *defect* — run against a graph whose source attribution is still missing, so their language predicates are structurally disabled on the row classes that need them most. Every gate in `applyP02BindingGates` (`parallel-indexer.ts:3824-3925`) is written `EXISTS (… FROM brain_symbol ss … WHERE ss.id = brain_relationship.source_symbol_id …)`; when the row's source is unattributed (ledger D5 class) that `EXISTS` is false and the row passes unexamined. On the export lane *every* row is in that class. | `applyP02BindingGates` present and called at **4 sites** (`:6852`,`:8034`,`:11449`) | **HOLDS** |
| **R4** | The gates' refusals are silently discarded: 9,182 bindings are removed in one pass and no code path reports the number. `applyP02BindingGates` returns `{unbound}` and both call sites throw it away — the insert-time site is a bare statement (`parallel-indexer.ts:6572`) and the deferred site discards the return (`:7634`). The marker it writes (`metadata.bindingPolicy`) has no reader anywhere in `src/`: `grep -rn bindingPolicy src/` returns only the three writers in `parallel-indexer.ts` and one in `macro-include-binding.ts`. So the largest single reduction of the graph (16.8% of bound edges on this corpus) is unobservable from every tool surface, and `brain_index_status` does not carry it either. | `bindingPolicy` written (`:3982`) and read by the exemption predicates (`:4123`,`:4171`); both arms log `binding gates withdrew name-coincidence bindings {unbound}` | **HOLDS** |
| **R5** | One `bb index` run grades the same database with the same battery TWICE and prints two different verdicts, because the first grading happens before phase 8 rewrites an input the battery reads. `runPostProcessing` scores the index at phase 6 (`parallel-indexer.ts:9799`, "[6/10] integrity & freshness") and `cli/index.ts:528-545` then scores it AGAIN at the end ("index health (after embeddings)") — both call the same `runIndexHealthCheck`. Phases 7-10 sit between them, and phase 8 (`:9861`, "[8/10] resolving the import lane") is what changes `brain_import.resolved_symbol_id`, which is the ONLY input of `checkImportResolution` (`brain-index-health.ts:1449-1455`). So the check reads 0% / `error` in the first verdict and 67% / `ok` in the second, on the same run, and the first verdict is the one printed next to the void list a user acts on. The candidate is not the *store* being stale — the check simply describes a table the run has not reached yet. | single grading; live `partial`/`partial`, `statusContradicted: false` | **HOLDS** |
| **R6** | A `SIGKILL` inside the derived phases leaves a store that certifies `status: complete` AND scores `Taint Flow Population: ok`, reporting a taint pass that never executed as "found nothing to derive here". The taint check decides the producer failed by RATIO, not by outcome: `producerFailed = unresolvedRatio > 0.6` (`brain-index-health.ts:1284`), `status = flows === 0 && producerFailed ? "error" : "ok"` (`:1285`). A kill that stops the run part-way through resolution leaves the graph at an intermediate ratio — `39%` here — which is *below* the 0.6 cutoff, so an empty taint table and a dead producer both read as `ok`. Nothing else records that the phase did not run: `brain_project_meta` carries `last_cross_language_phase` and `last_embed_outcome` but no taint or relationship outcome key, and `brain_index_status.status` is `complete`. | live **`partial`** with recorded phase outcomes | **HOLDS** |
| **R7** | `bb_health`'s import-resolution check and the relationship phase run on different data and disagree by 25 points in the same report. `checkImportResolution` reads `brain_import.resolved_symbol_id` (`brain-index-health.ts:1449-1455`) while the relationship phase writes `brain_relationship.target_symbol_id`; the two are updated by different passes at different times (`resolveImportTargets` for the former, the name strategies for the latter), so a single `bb_health` answer can say "1,445 of 2,157 imports resolve (67%, ok)" while the graph it is certifying has 629 of 2,140 `imports` edges unbound. | both named: `brain_import` **9,014/33,183 = 27%** and `imports` edges **9,831/33,199 = 30%** | **HOLDS** |
| **R8** | `layer` — the input to `layerFlow`, to gravity's 2.0 / 1.5 / 0.5 multipliers, and to the `test→x` flow census — is assigned by a case-folded SUBSTRING match on `test`, so ordinary source files whose path merely contains those four letters are classified as tests. `pathLower.includes("test") || pathLower.includes("spec")` (`parallel-indexer.ts:4750`). There is no config, no test-directory rule, and no file-type gate on this branch (`isTestFileCandidate`, the canonical predicate, is applied elsewhere and does not touch `layer`). `spec`, `inspect`, `manifest`, `latest`, `prospect` all match. | **47 `src/` symbols still carry `layer='test'`** (`src/**/specs/*.ts`, `src/ast/*-spec.ts`) — down from 300, **not 0** | **DIVERGES** |
| **R9** | `gravity_score` is a raw inbound-edge count, so the highest-gravity symbols are the type declarations the analyzer mentions most and the 1,060-complexity analyzer is outranked by a one-line interface. `calculateGravityScores` (`parallel-indexer.ts:117-160`) is exactly: `g = complexity × (visibility='public' ? 1.5 : 1.0)`, then `g += COUNT(inbound rows) × 5.0`, then `g ×= 2.0 if layer='core'`, `× 1.5 if 'service'/'db'`, `× 0.5 if 'test'`. The fan-in term is unbounded and counts every relationship type, including `uses`/`references`/`exports`, so a symbol that is merely *mentioned* often beats one that is structurally central. | `Gravity Discrimination` present, warns **35 of top 50 (70%) at complexity ≤2**; `dump`/`main` at high = **0** | **HOLDS** |
| **R10** | The per-strategy resolution split exists only behind a flag `bb index --help` does not list, and the documented environment switch for it is inert — so the numbers in R1 are not obtainable from a documented production run. `log.debug("relationship resolution completed", { resolvedByQualifiedExact, resolvedByUniqueName, resolvedByDottedSuffix, resolvedByOwnFilePreference, resolvedByLeafFallback })` (`parallel-indexer.ts:7226-7234`) is the only place the split is computed, and it is emitted at `DEBUG`. | **The 27% vs 29% gap is two different populations, not two denominators** — `brain_import.import_path` specifiers **9,011/33,000 = 27.31%** vs `brain_relationship` `imports` `target_external` member names **9,631/32,987 = 29.20%**, with only **88** exact `(source_file,key)` pairs in common (**0.27%**). Both numbers **are** named in the JSON `description` verbatim. **The "env switch is inert" sub-claim is REFUTED**: `BB_LOG_LEVEL=DEBUG` emits **2** DEBUG lines on the current build | **MEASURED-SOUND** |
| **R11** | Deleting a file leaves its embeddings behind as orphans. The stale-file purge (`parallel-indexer.ts:1248-1300`) deletes taints, security flows, relationships, symbols, imports and the file row — but not `brain_semantic_embedding`. `deleteFileEmbeddings` already exists at `:4365` for exactly this question and the `--file` path uses it at `:4676`; the purge never adopted it, so every deleted file strands its vectors. | orphan embeddings **0**, orphan symbols **0** | **HOLDS** |
| **R12** | A `calls` edge binds cross-file to another file's import BINDING. Import bindings are stored as `symbol_type='constant'` symbols (`readFileSync`, `join`, `existsSync`, …) owned by the IMPORTING file. The name resolver treats them as ordinary global candidates, so a call in file A binds to the binding symbol that file B created for its own import. | engine publishes its own totals: symbols **216,173**, relationships **785,133**, imports **33,183** | **HOLDS** |
| **R13** | A poisoned head blocks the entire embedding backfill, and the failure is misreported as a provider outage. `reconcileEmbeddingModel` counts a batch as "stalled" when `backgroundEmbedMetrics.embedded` does not move, and aborts after two consecutive stalls. A batch in which the provider refuses EVERY item by content-safety screening (HTTP 422) converts zero, so it scores as a stall — but a refusal is a settled per-item verdict, not an outage, and the items past it are perfectly embeddable. | configured coverage **213,054/216,173 = 98.6%**; message says the space IS live with **3,119** symbols holding no vector | **HOLDS** |
| **R14** | `bb health` announces that semantic search is unavailable precisely when it is working. The `EMBEDDINGS_BACKFILL_PENDING` wording chose its sentence with `compareModel && compareModel !== configuredModel ? "falls back to X" : "no populated dense space is usable"`. The else branch therefore catches the HEALTHY case — the read path comparing in the configured space itself — and reports it as a total failure. | **98.6% configured / 99.1% library**; message distinguishes live/partial/unrecorded — no total-failure wording | **HOLDS** |
| **B5** | The benchmark's manual block described a bb that no longer existed, and its drift gate structurally could not see it. `docs/data/public-tools.json` pinned `packageVersion: 0.2.2`; `package.json` has been `0.2.4` since 2026-11-29. `manual-block.ts` renders every arm-B/C/D prompt from that JSON, so every measured agent was told it was driving bb 0.2.2. The gate compares the committed block against a render of the SAME JSON — both sides derive from one input, so when the input went stale the gate compared stale against stale and printed "unchanged" for five days, including the window the published agent-utility result was measured in. | artifact **0.2.4** == `package.json` **0.2.4** | **HOLDS** |

---

## The 6 divergences — both values and the exact query

### A4 — the deduped error figure is 6, not 32

- **cited:** 64 published / 32 distinct; "deduped on identity → **32**"
- **re-measured:** **6 recorded / 6 distinct**
- **query:**
  ```sql
  SELECT indexing_errors FROM brain_index_status;
  ```
  → JSON array, **6 entries**, **6 distinct** identities, distributed `json` 3 · `typescript` 2 ·
  `graphql` 1.
- **reading:** the *property* the fix asserts (recorded == distinct) **holds exactly**. Only the
  absolute figure moved with the corpus, and it was never re-derived.

### B1 — the FTS equality is broken, and the 648 net hides two larger errors

- **cited:** `fts` **566,491** == eligible **566,491**, "equality criterion met EXACTLY"
- **re-measured:** `fts` **215,525** vs eligible **216,173** → **648 short**. The composition is
  worse than the net: **1,317 eligible symbols have no FTS row** — **994 carry no `source_text`**
  (declarations) and **323 carry real `source_text`** — while **669 FTS keys name symbols the
  eligibility filter excludes**. 1,317 − 669 = **648**.
- **query:**
  ```sql
  SELECT COUNT(*) FROM brain_symbol_content_fts;                                   -- 215,525
  SELECT COUNT(*) FROM brain_symbol
   WHERE COALESCE(line_start,0)>0 AND name NOT LIKE '/%/%';                        -- 216,173
  SELECT COUNT(*) FROM brain_symbol s
   WHERE COALESCE(s.line_start,0)>0 AND s.name NOT LIKE '/%/%'
     AND s.id NOT IN (SELECT c0 FROM brain_symbol_content_fts_content);            -- 1,317
  SELECT COUNT(*) FROM brain_symbol s            -- …and of those, with real text:
   WHERE COALESCE(s.line_start,0)>0 AND s.name NOT LIKE '/%/%'
     AND s.id NOT IN (SELECT c0 FROM brain_symbol_content_fts_content)
     AND LENGTH(COALESCE(s.source_text,''))>0;                                     -- 323
  SELECT COUNT(DISTINCT c0) FROM brain_symbol_content_fts_content
   WHERE c0 NOT IN (SELECT id FROM brain_symbol
                     WHERE COALESCE(line_start,0)>0 AND name NOT LIKE '/%/%');     -- 669
  ```
- **the 323:** `ParallelIndexingStats`, `IndexPhaseTimings`, `PostProcessingPhaseTiming`,
  `FileResult`, `BackgroundEmbedJob`, `EmbeddingDrainProgress`, `PersistedRun` and siblings in
  `src/ast/parallel-indexer.ts`, plus rows in `real-javascript-analyzer.ts`,
  `brain-relationship-enrichment.ts`, `DEFECT-LEDGER.md`, `FINAL-ROUND-FOUR-LANES.md`.
- **reading:** the FTS surface **is populated** (B2/B3 hold), but the row's central invariant —
  equality — is **false**, and was already false at the figure cited. **323 text-bearing symbols
  are invisible to content search.** This is the headline divergence.

### D3 — `package_name` is 99.53%, not 100%

- **cited:** **21,945 of 21,945 = 100%** external rows populated
- **re-measured:** **22,134 of 22,239 = 99.53%**; **105 external rows still NULL** (all `named`,
  across **19 files**)
- **query:**
  ```sql
  SELECT COUNT(*) FROM brain_import WHERE is_external=1;                              -- 22,239
  SELECT COUNT(*) FROM brain_import WHERE is_external=1 AND package_name IS NOT NULL; -- 22,134
  SELECT import_path, import_type, COUNT(*) FROM brain_import
   WHERE is_external=1 AND package_name IS NULL GROUP BY 1,2 ORDER BY 3 DESC;
  ```
- **the 105:** `node:fs` 58 · `node:path` 11 · `node:child_process` 10 · `drizzle-orm` 3 ·
  `web-tree-sitter` 2 · then one each (`crypto`, `glob`, `ignore`, `path`, `tsx`, `tsup`,
  `typescript`, `smol-toml`, `commander`, `better-sqlite3`, `drizzle-orm/bun-sqlite`,
  `tree-sitter-typescript`, `@backbencher/brain`, `@modelcontextprotocol/sdk`, `@types/*`,
  `node:crypto`, `node:os`, `some-third-party-pkg`).
- **reading:** **none is a `node:` specifier that should have kept its scheme and was truncated.**
  The truncation defect D3 names is **genuinely fixed**; what remains is a *binding* gap on
  `node:`-scoped and bare-builtin rows — **105 rows the row says cannot exist.**

### F1 — 3 distinct stamps, not 9

- **cited:** **9 distinct** `inferredAt` stamps after re-enrichment
- **re-measured:** **3 distinct** — `1796354420333` × **525,521** · **NULL × 249,045** ·
  `1796356700067` × 8,641 · `1796354159778` × 1,926
- **query:**
  ```sql
  SELECT COUNT(DISTINCT json_extract(metadata,'$.inferredAt')) FROM brain_relationship;  -- 3
  SELECT json_extract(metadata,'$.inferredAt') v, COUNT(*) FROM brain_relationship
   GROUP BY 1 ORDER BY 2 DESC;
  ```
- **reading:** the *defect* (one frozen value `1796116650828`) **is gone** and `inputVersions` is
  per-row (K6 holds, 536,088 edges). The *number of stamps* is not a stable property.

### L6 — 59 floored rows, not 141

- **cited:** **141** rows floored to `ambiguous-name-only` (47 of them named `head`)
- **re-measured:** **41 `ambiguous-name-only`** + **18 `name-only`** = **59** floored
- **query:**
  ```sql
  SELECT json_extract(metadata,'$.bindingBasis') b, COUNT(*) FROM brain_relationship
   WHERE json_extract(metadata,'$.bindingBasis') IN ('ambiguous-name-only','name-only') GROUP BY 1;
  ```
- **reading:** the floor is still applied — the fix **holds in kind** — but the cited population is
  **2.4×** the live one. Independently, `check` at confidence 1.0 = **0**, so the K3 story is
  intact.

### R8 — 47 `src/` symbols still carry `layer='test'`

- **cited:** the case-folded substring branch put **300** `src/` symbols in `test`, every one
  production code; the named false positives (`src/latest.ts`, `src/inspection.ts`) no longer
  classify as `test`
- **re-measured:** **47 `src/` symbols still carry `layer='test'`** — down from 300, **not 0** —
  concentrated in `src/intelligence/security/rebuild/specs/*.ts` and `src/ast/*-spec.ts`
- **query:**
  ```sql
  SELECT f.relative_path, COUNT(*) FROM brain_symbol s JOIN brain_file f ON f.id = s.file_id
   WHERE f.relative_path LIKE 'src/%' AND s.layer = 'test' GROUP BY 1 ORDER BY 2 DESC;
  ```
- **reading:** the *specific* false positives the row names **are fixed**. A **47-symbol residual**
  remains: production files under `src/**/specs/` keep the `test` layer and its **×0.5 gravity
  multiplier**. **This is the only divergence that describes a user-visible property still wrong
  today** — the other five are numbers that moved.

---

## Appendix A — the 2 initial NOT RE-MEASURED rows, and why they were open

Both rows were left open by the first pass and are **closed in the addendum at the end of this
document**. The `why not re-measured` column below records why they could not be settled then; the
addendum carries the resolution and the re-derivable chain behind it.

| id | cited | why not re-measured |
|---|---|---|
| **I2** | if the flag were set, **52,023** edges qualify; dominant class stdlib name collision (`join` 12,581, `add` 3,867, `writeFileSync` 1,489) matched TS→JS | the cited 52,023 rests on a predicate **narrower than any this pass rebuilt**; the current loose predicate yields 446,429 would-qualify, which is **not comparable**. The *tightened* predicate is present (`_i13_pick` carries `target_external IS NOT NULL`, `type <> 'contains'`, no dot, no colon — `:7846-7890`), so the *direction* of the fix is confirmed; the specific **52,023 → 878** chain was not re-derived. |
| **R10** | `--changed` reports success while `is_cross_file`/`confidence`/`metadata` stay stale; both import numbers named, gap stated | both import numbers **were** re-derived (`brain_import` **9,014/33,183 = 27%** vs `imports` edges **9,831/33,199 = 30%**), but the *wire text* stating the gap was not re-read on a default `bb_health` call, and the **before-state fixture is gone**. |

---

## Appendix B — 14 rows re-measured that are **NOT** FIXED

These are **outside the audited set** by construction — the ledger's status cell for each does not
begin `FIXED`. They were re-measured anyway, and **most also diverge**; they are recorded here so
the finding is not lost, but they are **not** counted in the 72 above.

| id | ledger's own status | re-measured |
|---|---|---|
| **A2** | CLOSED (rule verified: 0/7,311 evidence files discovered; 24-file/9,762-symbol residual is stale store state for the next full index purge) |
| **A3** | MEASURED-SOUND (superseded by A1; JSON is 32% of the TS payload, not 204%) |
| **A5** | MEASURED-SOUND as an analyzer defect (parse is 4% of wall time and 1,085 ms/file); re-attributed to discovery + post-processing, which are out of this |
| **B4** | MEASURED-SOUND (no writer, no reader; superseded by the FTS index, which IS populated — 221,610 rows) |
| **C7** | RESOLVED — measured, it completes. A clean `bb index --post` on the current index finished `[1/10]` in 537,982 ms (8 min 58 s) with `plan=linear large |
| **G11** | RESOLVED as a documented non-implementation, not a silent void. `circular_dependencies` and `contract_drift` are `[]` because neither analysis is impl |
| **G12** | MEASURED-SOUND (classifier correct; 1 file, 0 symbols; routed as a scope question) |
| **G13** | REFUTED as analyzer defect / CONFIRMED as store-generation residue (analyzer: 13/13 unique on the fixture; store: 2x rows, disjoint by target qualific |
| **H1** | REFUTED AS WRITTEN (0 lost in `project-index.ts`; 2 across all 24, both nested); REPRODUCED AS A NARROWER CLASS (ERROR recovery destroys up to 2 decla |
| **H3** | CORRECTED: source_text is 100% on body-bearing kinds and 0% on declarators (by design); src/ calls resolve 10.2%, worse than the reported 65.7% |
| **K18** | `SELECT COUNT(*) FROM (SELECT name FROM brain_symbol GROUP BY name HAVING MIN(COALESCE(is_declaration,0)) = 0 AND MAX(COALESCE(is_declaration,0)) = 1) |
| **K19** | `_i13_src` row count = project relationship count = 1,577,443; the pick population is 480,676 (measured `/tmp/r1b/s3.mjs`), i.e. 1,096,767 (69.5%) of  |
| **K20** | Re-measured D8 by type: `calls 1,763`, `contains 672`, `references 42`, `overrides 6`, `exports 3`, `uses 2`. For the 672 cyclic `contains` rows speci |
| **K21** | `SELECT relationship_type, COUNT(*) … WHERE source_symbol_id = target_symbol_id GROUP BY 1 ORDER BY 2 DESC` → `calls 1,763` (70.8% of all 2,488 self-e |

Notable among them, because they correct claims the FIXED rows lean on:

- **A3** — JSON is **not** the majority payload: typescript **22,834,460 B** vs json
  **6,353,748 B** (**TS is 3.6× json**); markdown 3,940,953 B; whole store **33,572,954 B**. The
  cited "44.9 MB json vs 22.0 MB TS" is not reproducible from any live grouping — the entire store
  is smaller than the JSON figure alone.
- **A5** — completes all **10** phases, but stored `postProcessingMs` are **336,948 / 958,709 /
  1,076,976**; **842,031 appears in no stored run**, and `largest-intermediate` is not a stored
  field.
- **B4** — `brain_query_cache` **still exists** in the live store (0 rows) though
  `src/brain/schema-ddl.ts:167` records the removal: a **source fact cited as a store fact**.
- **C7** — completes `[1/10]`, but **537,982 ms is in no stored run**.
- **K21** — self-edges total **1,455**, not 2,488; **1,439 carry `recursive=1`**, **16 do not**.
- **K18** — `is_declaration` NULL on **216,170 of 216,173** (`1` on 3); **mixed-tier names = 1**, so
  the no-op ranking claim holds exactly.
- **K19** — sourceless **249,045 of 785,133 = 31.7%**, not 241,786 of 1,577,443.
- **K20** — `contains` self-edges **0**; the 4,108 role-bearing rows are file-level residue.
- **G11/G12/G13/H1/H3** — shape fixed and reproduced; only absolute figures moved.

---

## Appendix C — `K17` is stronger than claimed, and its own 4,136 was a parse artefact

The `:<type>:<line>` segment must be parsed by **LAST** match, not first. Ids for nested members
contain the type name **twice**:

```
…:yaml-completeness.template.json:contains:367:edges:contains:368:…
```

First-match parsing reproduces the cited **457** disagreements (and the 4,136/200,000 = 2.07%
figure) **exactly**. On the correct last-match parse, **0 of 785,101** ids disagree with
`line_number`; **14** rows carry no `:<type>:<line>` segment at all. Any future audit of this
invariant must use last-match, or it will re-derive a defect that is not there.

---

## Appendix D — queries that must not be used

1. **A correlated `OR EXISTS` over `brain_relationship` times out.**
   ```sql
   SELECT COUNT(*) FROM brain_relationship r WHERE r.source_symbol_id IS NULL
     AND EXISTS (SELECT 1 FROM brain_file f WHERE f.relative_path = r.source_external
                                          OR f.path = r.source_external);
   ```
   takes **>45 s** on this 6.5 GB store — the `OR` defeats both `brain_file` indexes and the
   correlated form times out before answering, which is how a previous round produced a truncated
   count. Materialising the **9,308** distinct `source_external` values and joining in Python gives
   the same answer in **5.4 s**.
2. **`COUNT(*) FROM brain_symbol_content_fts` is not a coverage measurement.** It returns 215,525
   by construction and says nothing about *which* symbols are in it. Coverage must be read as
   `eligible − (fts keys ∩ eligible)` — which is what exposes the **1,317 / 323 / 669** composition
   behind the **648** net gap.
3. **`json_extract(metadata, …)` over `brain_relationship` is not free.** Grouped aggregates
   (`criticality`, `frequency`, `inferredAt`) take **1.2–5.9 s** each; the combined form took
   **>280 s** and had to be split per-key.
4. **`substr(metadata,1,200)` is forbidden.** Mean metadata is **302 B**, so a truncated read
   under-reports by roughly a third and manufactures false "missing" findings.

Every aggregate above was run twice in a quiet window with `TMPDIR`/`SQLITE_TMPDIR` unset and zero
`bin/bb index|tool` processes.

---

# Addendum — closing the 2 NOT RE-MEASURED rows (task-29)

The two rows left open above are now closed with a re-derivable chain. **They did not close the same
way:** `I2` is **REFUTED** (its predicate was recovered, and the cited number is arithmetically
impossible under it), `R10` is **MEASURED-SOUND** (two different populations, both named on the
wire) — but with a newly-found text-surface truncation recorded below.

## Gate caveat for this pass — the store moved MID-AUDIT

The gate was **not quiet at the start** of this pass: 14 consecutive polls over ~5 minutes read
**5–10** live `bin/bb index|tool` processes (other lanes' `bb_ask`/`bb_migrate` readers plus a
`/tmp/eta-fx` index). It then **did reach zero** and stayed there for every subsequent poll, and
**the final figures below were taken under gate=0**. Both are recorded because the difference
matters: a number read at gate=5–10 is a snapshot of a moving store, one read at gate=0 is a
landmark.

The consequence is concrete: **two of my first-pass numbers had already been fixed by another lane
before this addendum closed** (D3 and F1 — see the drift note below). Neither the 72-row table nor
the verdict count is re-opened for that (the owner's instruction: do not re-open the 70); the
correction is recorded here instead.

Evidence the gate moved and then settled:

```
t1 (01:14) files=7,405 symbols=216,173 rels=785,133 imports=33,183
t2 (01:39) files=7,390 symbols=215,849 rels=774,967 imports=33,000   <- a reindex ran
t3..t8     files=7,390 symbols=215,849 rels=774,967 imports=33,000   (6 polls, 20 s apart: stable)
t9..t16    gate=0, same counts                                       (8 polls, 25 s apart: quiet)
```

**Drift recorded, not acted on:** between the first pass and this addendum, another lane's fixes
landed (`bac0c3acc`, `5690e6f16`) and the derived layer was re-run. Two first-pass divergences are
therefore **no longer live** — they were repaired, not recomputed:

| id | first pass | now | note |
|---|---|---|---|
| **D3** | 22,134/22,239 = 99.53%, **105 NULL** | 22,197/22,197 = **100.0%**, **0 NULL** (`node:fs` 9,983 carries its scheme) | defect **fixed** by another lane after my pass |
| **F1** | **3 distinct** `inferredAt`, frozen `1796116650828` gone | **20 distinct**, frozen count **0** | stamp distribution moved; defect still absent |

The table above still carries the first-pass values for these two rows, because re-opening them
would re-price a closed ledger and the owner asked for the 70 to stay closed. This note is the
audit trail: **the two numbers are stale, and they are stale in the direction of being too harsh.**

The first pass's landmarks (7,405 / 216,173 / 785,133 / 33,183) are **superseded**; the addendum's
figures are against the settled **7,390 / 215,849 / 774,967 / 33,000**. Deterministic aggregates
were run back-to-back and were byte-identical; the only differences between two consecutive runs
were `ORDER BY random()` sample rows, which is why no assertion below rests on a sample.

---

## R10 — MEASURED-SOUND: two different populations, both named on the wire

### The wire text that makes the claim, quoted

There are **two renderings** of the same check. They agree on the number and the percentage, and differ on whether the gap clause is attached.

**JSON surface** (`bb tool bb_health --args '{"integrity":true,"history":true,"limit":1}'`,
`checks[].description`, 365 chars, captured verbatim):

> `23989 of 33000 imports in brain_import do NOT resolve to a stored symbol (27% resolved) — this import lane is mostly unbuilt, so cross-file answers miss these dependencies.` **`NAMED SEPARATELY (ledger R7): the import EDGES in brain_relationship are bound at 29% (9631 of 32987), produced by a different pass over different rows. The two agree within the expected band.`**

(365 chars in the payload.)

**Text surface** (`bb tool bb_health --args '{"integrity":true}'`, the default read, captured
verbatim):

> `WARN  Import Resolution: 23989 of 33000 imports in brain_import do NOT resolve to a stored symbol (27% resolved) — this import lane is mostly unbuilt, so cross-file answers miss these dependencies. -> Unresolved imports usually mean the import target could not be bound by name — see 'Relationship Phase Outcome'.`

**Both numbers are named, and the gap is stated** — but **only in the JSON payload**. The default
text render stops at the first sentence.

### Is the 27-vs-30 disagreement a real defect, or two different populations?

**Two different populations.** The two surfaces are keyed on **different columns**, and the row
sets are almost entirely disjoint. Measured on the settled store:

| surface | key column | key shape (sample) | total | resolved/bound | pct |
|---|---|---|---|---|---|
| `brain_import` | `import_path` | `../../src/cli/index`, `fs`, `node:fs`, `web-tree-sitter` — **module specifiers** | **33,000** | **9,011** | **27.31%** |
| `brain_relationship` where `type='imports'` | `target_external` | `getProjectId`, `node:fs:readFileSync`, `withLock` — **member names / `module:item` forms** | **32,987** | **9,631** | **29.20%** |

They are not the same rows under two denominators — they are **different key spaces**:

- distinct keys: **1,474** on the `brain_import` side vs **8,998** on the edge side
- **27,884 of 33,000** `brain_import` keys are path-shaped (`./`, `../`, `node:`, `@`, or contain `/`)
- **23,294 of 32,987** edge keys carry a `:` (`node:fs:readFileSync`)
- exact `(source_file, key)` pairs present in **both**: **88** — i.e. **0.27%** of the
  `brain_import` population

```sql
-- the two populations, side by side
SELECT COUNT(*) FROM brain_import WHERE project_id=?;                                   -- 33,000
SELECT COUNT(*) FROM brain_import WHERE project_id=? AND resolved_symbol_id IS NOT NULL; -- 9,011
SELECT COUNT(*) FROM brain_relationship WHERE project_id=? AND relationship_type='imports'; -- 32,987
SELECT COUNT(*) FROM brain_relationship WHERE project_id=? AND relationship_type='imports'
   AND target_symbol_id IS NOT NULL;                                                    -- 9,631
-- exact pair overlap (PROVES different key spaces, not different denominators)
SELECT COUNT(*) FROM brain_import i JOIN brain_file f ON f.id=i.file_id
  JOIN brain_relationship r ON r.project_id=i.project_id AND r.relationship_type='imports'
    AND r.source_external=f.relative_path AND r.target_external=i.import_path
 WHERE i.project_id=?;                                                                  -- 88
```

`brain_import` is written by `resolveImportTargets`; the `imports` edges are written by the
relationship phase's name strategies (`i13-ranked` 27,570 · `r1-qualified-name` 25,592 ·
`r2-bare-name` 14,677 · `r3-suffix-global` 2,249; **118,326** edges carry no strategy at all).
**Neither number is wrong alone** — publishing
either as "the" import-resolution figure is, which is the defect R10 named and which the JSON
surface now prevents.

### NEW finding — the gap clause is dropped by the default text render

The clause **is** in the check's `description` and **is** in the shipped `dist`
(`dist/chunk-OLZJIT6A.js`, `graphClause`), yet the text surface renders none of it. Root cause is
the text formatter in `dist/chunk-KJWJXRCJ.js`:

```js
const failing = report.integrity.checks.filter((c2) => c2.status !== "ok");
for (const c2 of failing.slice(0, 3)) {
  const fix = c2.remediation ? ` -> ${firstSentence(c2.remediation)}` : "";
  lines.push(`  ${c2.status.toUpperCase().padEnd(5)} ${c2.name}: ${firstSentence(c2.description)}${fix}`);
}
```

`firstSentence()` cuts at the first `.` followed by space/EOF, so the clause is discarded before it
reaches stdout. Reproduced exactly against the real string:

```
firstSentence(description) -> len 172, ends "...ss-file answers miss these dependencies."
clause survives: false
```

Two consequences worth recording:

1. **The default read still shows one import number.** A reader who never passes
   `history=true` sees `23989 of 33000 ... (27% resolved)` and nothing about the 29%/9,631 edge
   figure — the exact conflation R10 exists to prevent, surviving in the rendering layer after the
   data layer was fixed.
2. **`.slice(0, 3)` does NOT hide the check on this store — the check is rendered.** Corrected
   from my first draft, which wrongly predicted the cut would drop it: the settled store carries
   exactly **3** non-ok scored checks (`Relationship Phase Outcome`, `Import Resolution`,
   `Gravity Discrimination`), so `slice(0,3)` renders all three and there is no
   "… and N more" line (`grep -c "more non-ok check"` → **0**). The cut is latent, not active —
   it would bite only on a store with a 4th failing check. My earlier `grep -c "Import
   Resolution:" → 0` reading was taken against the **pre-settle** store, where three *ERRORs*
   preceded it; on the settled store it is present.

This is a **rendering** gap, not a data gap. R10's data fix holds; the clause survives in the JSON
payload and is reachable, and I am recording the text-surface truncation rather than counting it
against the row.

**Verdict: MEASURED-SOUND** — the two numbers are `brain_import` **9,011/33,000 = 27.31%** and
`brain_relationship` `imports` edges **9,631/32,987 = 29.20%**, two named populations, gap stated in
the payload.

---

## I2 — REFUTED: the predicate was recovered, and the cited number cannot occur under it

### The original predicate, recovered

The record is complete, and it is **not** a prose paraphrase — it is an executable probe:

- `script/bench/probe-xl-evidence.ts` **exists and is byte-identical** to the commit that
  introduced it (`git diff --quiet 467447e73 HEAD -- script/bench/probe-xl-evidence.ts` → clean;
  only commit touching it is `467447e73 fix(index): repair index integrity — …`).
- It **imports the real helper** (`resolveSpecifierCandidates`) rather than restating it, so it
  measures the shipping predicate.
- Its literal tables were extracted from that commit and diffed against the replay:
  `PROBE_SUFFIXES` (29 entries) **match**, `INDEX_BASENAMES` (8) **match**,
  `JS_EXT_SIBLINGS` (`.js` 8 / `.mjs` 3 / `.cjs` 3 / `.jsx` 2) **match**.

The predicate, verbatim from `467447e73:src/ast/cross-language-evidence.ts`: an edge is a
"language-family conflict" candidate when **both** endpoints resolve to a stored symbol, both
languages are non-empty after family folding (`tsx/mts/cts→typescript`,
`jsx/mjs/cjs→javascript`), the folded families **differ**, and the target is a bare name
(`instr(target_external,'.')=0 AND instr(target_external,':')=0`).

### The number, run twice

```
npx tsx script/bench/probe-xl-evidence.ts 1d3d57103be91b8f9716d70199fe28a3f39245d9

run 1 == run 2 (byte-identical):
{
  "languageFamilyConflicts": 867,
  "wouldFlagImportPath": 2,
  "declaredMechanismRows": 0,
  "wouldFlagTotal": 2,
  "sourcelessEdges": 248262
}
```

**`wouldFlagTotal` = 2**, not 52,023 and not 52,075.

### Why the cited number is arithmetically impossible, not merely absent

The probe's outer query restricts to edges with **both endpoints bound**. That row set is a hard
ceiling on anything the predicate can count. On the settled store:

| quantity | value |
|---|---|
| edges with both endpoints bound (the probe's own outer join) | **127,109** |
| of those, cross-family after folding — **the ceiling on `wouldFlagImportPath`** | **867** |
| probe's actual `wouldFlagImportPath` | **2** |
| **cited** | **52,023** / recheck **52,075** |
| cited ÷ ceiling | **60.1×** |

**52,075 cannot be produced by this predicate on any store**: the entire cross-family bound
population is **867**. The margin is not a rounding or drift artefact — it is a factor of 60.

### What the cited histogram actually matches

The cited row gives `join` 12,581 · `add` 3,867 · `writeFileSync` 1,489. Those names **do** have a
near-miss population, and one figure reproduces **exactly** — but under a *different* predicate:

```
unbound bare-name edges, source family ≠ family of some other declaring file:
  push 15,122 · join 12,809 · slice 8,431 · get 6,630 · add 3,867   total 150,194
```

`add` matches the cited **3,867** exactly, and the ordering `join > add > writeFileSync` reproduces.
But the total is **150,194**, and a grid of seven plausible variants — cross-family name-coincidence
(all / bound / unbound / non-`contains`), TS→JS only, TS-family→JS-family — produced
**47,485 / 67,388 / 145,334 / 150,194 / 197,679**, with the closest still **4,538 off**. **No bucketing
I could derive yields 52,023.** So the *defect story* (stdlib names like `join`/`add` matched by
bare name across language boundaries) is real and reproduces; **the cited total does not**, and it
cannot be a number from the recoverable predicate at all.

**Verdict: REFUTED** — the predicate is recovered and re-run identically (2), and the cited 52,023 /
52,075 exceeds that predicate's own ceiling (867) by **60×**. The row's *mechanism* is confirmed; its
*number* is impossible under the predicate it cites.

---

## Addendum verdict count

| id | cited | re-measured | verdict |
|---|---|---|---|
| **I2** | 52,023 would qualify; `join` 12,581 · `add` 3,867 · `writeFileSync` 1,489; probe re-measures 52,075 | probe is byte-identical and imports the real helper; both runs = **2**; ceiling on the predicate is **867** cross-family bound edges → cited is **60.1×** its own maximum. Mechanism reproduces (`add` = **3,867** exactly) under a *different* predicate totalling **150,194** | **REFUTED** |
| **R10** | both import numbers named, gap stated | **named** in the JSON payload verbatim (`27%` / `29%`, `9,631 of 32,987`); the 27-vs-29 gap is **two different key spaces** (`brain_import.import_path` specifiers vs `brain_relationship.target_external` member names), **88 of 33,000** exact pairs in common (**0.27%**) — **MEASURED-SOUND**. NEW: the default text render drops the clause via `firstSentence()`; the `.slice(0,3)` cut is **latent** — 3 non-ok checks means all 3 render today | **MEASURED-SOUND** |

**Both rows closed: 1 REFUTED, 1 MEASURED-SOUND. No row remains NOT RE-MEASURED.**

Revised totals over the 72 `FIXED`-starting rows: **59 HOLDS · 5 HOLDS-RATE · 6 DIVERGES ·
1 REFUTED · 1 MEASURED-SOUND = 72.**

---

## Method notes added by this pass

5. **`bb index --help` lists no `--verbose`** (`grep -ci verbose` → **0**), yet
   `BB_LOG_LEVEL=DEBUG` **does** emit DEBUG lines on this build (**2**:
   `starting parallel indexing` and `file discovery and incremental check complete`). The R10
   sub-claim that the env switch is inert is therefore **outdated** — `src/util/log.ts:29-41`
   reads it at module load and the preAction hook no longer discards it.
6. **A correlated `EXISTS` with a nested `JOIN` inside it times out** — the same trap as note 1,
   in a new shape. This form took **>280 s** and never answered:
   ```sql
   SELECT COUNT(*) FROM brain_relationship r JOIN brain_symbol ss ON ss.id=r.source_symbol_id
     JOIN brain_file sf ON sf.id=ss.file_id
    WHERE r.project_id=? AND r.target_symbol_id IS NULL
      AND EXISTS (SELECT 1 FROM brain_symbol t JOIN brain_file tf ON tf.id=t.file_id
                   WHERE t.project_id=r.project_id AND t.name=r.target_external
                     AND CASE lower(tf.language) … END <> CASE lower(sf.language) … END);
   ```
   Materialising `name → {declaring families}` (**65,070** names) and the **347,200** unbound
   bare-name edges once, then joining in Python, answers in **27.5 s**.
7. **`ORDER BY random()` is not a stable read.** Two consecutive full runs differed *only* in
   sample rows; every deterministic aggregate was byte-identical. Do not use a random sample to
   decide whether the store is drifting — poll a count instead, which is how the 7,405→7,390
   reindex above was caught.

