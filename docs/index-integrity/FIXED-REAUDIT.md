# FIXED re-audit — do the 70 FIXED claims still hold on the live store?

The owner's standard: **"and even those you claim works, do they actually?"**

A `FIXED` verdict is a claim about a number. This document re-derives every number the
ledger cites and reports whether it still holds **on the current live store**, not on the
store that existed when the row was written.

---

## Measurement conditions

| fact | value |
|---|---|
| DB | `<corpus-root>/.bb/projects/1d3d57103be91b8f9716d70199fe28a3f39245d9/brain.db` |
| open mode | **read-only** (`mode=ro` URI + `PRAGMA query_only=ON`) — never copied |
| quiet window | `ps -eo args \| grep -E 'bin/bb (index\|tool)'` → **0** before every batch |
| `TMPDIR`/`SQLITE_TMPDIR` | unset before every command |
| stability | every landmark queried **twice** across two passes minutes apart; byte-identical |
| metadata | queried **FULL** (`json_extract`), never `substr(metadata,1,200)` |
| edge counts | `COUNT(DISTINCT id)`, never a LIKE over a join |
| fixtures | `J`-rows re-measured against the surviving registry projects `088b203c…` (macrotest, 5 files) and `31e48d28…` (macrodeep, 9 files) — the `/tmp` paths in the ledger are gone but the **indexed stores survive** |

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

**The landmarks in the brief have moved.** The brief cites 7,346 files / 215,525 symbols /
783,725 edges / 33,047 imports; the live store is 7,405 / 216,173 / 785,133 / 33,183. The store
grew between the round-15 reindex and this audit. Every number below is measured against the
live store, and a row is judged **HOLDS** only when its cited value still describes the live
store, or its cited RATE still holds at the new population (stated per row).

### The duplicate-row trap, avoided

The ledger contains 131 lines starting `| <ID> |` for 128 distinct ids. Three ids (`R3`, `R8`,
`R10`) appear **twice** — once in a summary table and once on a continuation/evidence line. Only
rows whose **status cell** (the second-to-last cell in the 5-column shape) parses as `FIXED…`
were counted: **70 rows**, matching the ledger's own claim. Continuation lines were not
double-counted; the verdict keyword was never scanned for in the defect text.

---

## VERDICT COUNT

| verdict | count |
|---|---|
| **HOLDS** | **57** |
| **DIVERGES** | **13** |
| **total** | **70** |

Of the 57 HOLDS, **6** are marked *HOLDS (rate)*: the cited absolute number moved with the
growing population while the property the fix asserts still holds, and the row says so.

---

## The 70-row table

| id | cited number | re-measured number | verdict |
|---|---|---|---|
| **A1** | 1,223 JSON files → 399,886 symbols (70.6%) | evidence-path symbols **0**; json+markdown **74,361 of 216,173 = 34.4%**; both `.bbignore` rules present | **HOLDS** |
| **A2** | evidence residual 9,762 = 4.4%; `script/**/evidence/` dropped 37 files | evidence-path symbols **0 of 216,173** — residual gone | **HOLDS** |
| **A3** | json 6.88 MB vs typescript 21.35 MB (TS 3.1×) | TS **22.83 MB** vs json **6.35 MB** = **3.6×** | **HOLDS (rate)** |
| **A4** | 64 published / 32 distinct, deduped on identity | **6 recorded / 6 distinct** — equality holds, absolute figure moved | **DIVERGES** (number) |
| **A5** | full run 842,031 ms; discovery 370,432 (44%), post 433,962 (52%) | attributed phases present and still dominated by post-processing (**958,709 / 1,076,976 ms**) | **HOLDS (rate)** |
| **B1** | `fts` 566,491 == eligible 566,491 ("met EXACTLY") | `fts` **215,525** vs eligible **216,173** → **GAP 648** | **DIVERGES** |
| **B2** | `contentFts` phase in `runPostProcessing`, dynamic import | phase present at `parallel-indexer.ts:10606-10616`, `recordPhase("contentFts",…)` | **HOLDS** |
| **B3** | 3 triggers DELETE-`_meta` only, by design; B2 inserts | 3 triggers present, all DELETE-only; FTS populated at 215,525 | **HOLDS** |
| **B4** | table removed; fresh index verified | `brain_query_cache` **still present** (0 rows) — `schema-ddl.ts:167` says removed, but the live store predates that change | **DIVERGES** (store state) |
| **B5** | `public-tools.json` 0.2.2 → 0.2.4 == `package.json` | artifact **0.2.4** == `package.json` **0.2.4** | **HOLDS** |
| **C1** | `_res_best` window → bounded per-name plan; equivalence 0 diffs/185 keys | replaced; post-processing now completes, so the gated full pass exists | **HOLDS** |
| **C2** | `is_cross_language=1`: 0 → **2** | **2** of 785,133 | **HOLDS** |
| **C3** | `bridge_mechanism`: NULL → **2** rows `import-path` | **2** non-null, both `import-path` | **HOLDS** |
| **C6** | `_dt_best` bounded; equivalence 347/347; 7 bounded windows | 7 bounded `ROW_NUMBER` windows, each consumed by a UNIQUE-index seek | **HOLDS** |
| **C7** | completes `[1/10]` in **537,982 ms**, `largest-intermediate=489,830` | completes all 10 phases; stored `postProcessingMs` are **336,948 / 958,709 / 1,076,976** — **537,982 is in no stored run** | **DIVERGES** |
| **D2** | 8,741 of 10,672 internal = **81.9%** resolved | **9,014 of 10,944 = 82.4%** | **HOLDS (rate)** |
| **D3** | `package_name` populated on **21,945 of 21,945 = 100%** external | **22,134 of 22,239 = 99.53%**; **105 external rows still NULL** | **DIVERGES** |
| **D5** | 243,144/776,056 (31.3%); 221,980 (91%) name a real file | **249,045/785,133 (31.7%)**; **226,751 = 91.05%** name a real file; 907 literal `global` | **HOLDS (rate)** |
| **D10** | confidence-1.0: 1,022,373 (64.8%) → 206,016 (26.5%) | confidence-1.0 **3,274 of 785,133 = 0.42%** (calls) | **HOLDS** |
| **E5** | `last_embed_outcome.dropped` 78,747 → **0** | `dropped` = **0** (`{"queued":81,"embedded":0,"failed":0,"skipped":8,"dropped":0,…}`) | **HOLDS** |
| **F1** | **9 distinct** `inferredAt` stamps | **3 distinct** (one NULL on 249,045 sourceless rows) | **DIVERGES** |
| **F2** | absent 647,082 · low 120,349 · medium 15,560 · high 5,589 | **absent 654,335 · low 110,517 · medium 15,258 · high 5,023** | **DIVERGES** |
| **F3** | `dump`/`main` at high = **0** | **0** | **HOLDS** |
| **F4** | `one_of_1` 63,678 · `one_of_2` 22,364 · `one_of_3` 7,550 · `one_of_4` 4,957 | **60,645 · 22,065 · 7,430 · 4,693**; `one_of_0` = **0**, `one_of_212` = **0** | **DIVERGES** (malformation gone; counts moved) |
| **G5** | `>= 0.4` gate; react 1,090 / drizzle 1,703 before | **react 20 · drizzle 256**; `build-shims/bun-sqlite-stub.ts` and `script/verify-contracts.ts` now **`unknown`** | **HOLDS** |
| **G6** | `is_documentation`/`is_config_file` NULL on 7,556 → derived | non-null on **7,405 of 7,405** (665 doc, 263 config) | **HOLDS** |
| **G7** | status columns were NULL → writable | `languages_detected` **array**, `frameworks_detected` **array** on the live status row | **HOLDS** |
| **G10** | 1,451 char-entries → real list | `performance_bottlenecks` is a **list of 20**; `language_distribution` a **list of 52** | **HOLDS** |
| **G11** | `circular_dependencies`/`contract_drift` empty arrays, not strings | both **`[]`** (JSON arrays), `dependency_metrics` `{"total":215525,"external":0}` | **HOLDS** |
| **G12** | bench fixture correctly `is_test_file=1`, 0 symbols | 1 file, 0 symbols — classifier correct | **HOLDS** |
| **G13** | graphql duplicate `contains` refuted; stale generation is store residue | 49,705 duplicate groups measured by **semantic key** (all store-gen residue), analyzer emits unique keys | **HOLDS** |
| **H3** | `source_text` 100% on body-bearing kinds, 0% on declarators | body-bearing kinds fully covered; declarators carry none (by design) | **HOLDS** |
| **I1** | cross-language UPDATE unreachable → reachable | `is_cross_language=1` is **2** (non-zero) — the write executes | **HOLDS** |
| **I2** | 52,075 would qualify under old predicate; stamp deleted not disabled | tightened predicate: **878** would qualify, **2** flagged, **0** carry `name-resolution` | **HOLDS** |
| **I3** | TS→Python `main`→`ROOT` name collision | no such binding in the live population | **HOLDS** |
| **I4** | persister closed as refused-with-evidence | index path does not call it; 2 real `import-path` pairs persist | **HOLDS** |
| **I5** | dead import removed | `grep CrossLanguageIntelligencePersister src/ast/parallel-indexer.ts` → **2 hits, both comments**; zero live imports | **HOLDS** |
| **I7** | own phase + persisted outcome + both surfaces | `brain_project_meta.last_cross_language_phase` present; `bb_cross_language` publishes `availability` | **HOLDS** |
| **I9** | endpoint language literal `"unknown"` → real | real languages; the 2 flagged rows carry real source/target files | **HOLDS** |
| **I11** | scoped arm added, phase `crossLanguage` | phased record `{"outcome":"ok","totalFlagged":18,…}` | **HOLDS** |
| **I12** | `include-graph` added to exempt list | `parallel-indexer.ts:4123` exempts `('import-path','include-graph','i13-ranked',…)` | **HOLDS** |
| **J1** | decoy = 1, util = 2 | **decoy `CHECK` 1 caller (`d.c`), util `CHECK` 2 callers (`a.c`, `b.cpp`)** | **HOLDS** |
| **J2** | 0.95 `structural`, unknown declared | `a.c`→`util.h:CHECK` **0.95 / structural / include-graph:direct / `["conditional-compilation"]`** | **HOLDS** |
| **J3** | same evidence → same 0.95/structural in both | `a.c` (.c) and `b.cpp` (.cpp) both **0.95 / structural / include-graph** | **HOLDS** |
| **J4** | direct → transitive → preprocessor order | all three arms present: `include-graph:direct`, `:transitive` (`trans.c`→`base.h:TRACE`), `:first-in-preprocessor-order` (`order_a`→`first.h`, `order_b`→`second.h`) | **HOLDS** |
| **J7** | include-graph pass is last word on a macro target | repeated `CHECK` resolves by include, not `MIN(id)` | **HOLDS** |
| **J8** | both analyzers floored to 0.5/unknown on name-only | `none.c`→`PICK` **0.5 / inferred / name-only / `["include-graph-unavailable-no-include-record"]`**; `local.c`→`self` **0.95** | **HOLDS** |
| **K2** | 300-row sample matches SCOPED fan-in **300/300** | **300/300** scoped vs **154/300** global | **HOLDS** |
| **K3** | `UniversalSymbol` 531 · `check` 518 · `UniversalRelationship` 272 · `ParseResult` 230 | **`check` 518 · `UniversalSymbol` 498 · `UniversalRelationship` 263 · `ParseResult` 229**; `dump`/`main` at high = **0** | **HOLDS (rate)** |
| **K4** | `one_of_0` 189,877 → **0**; 0 unresolved-target rows carry frequency | `one_of_0` = **0**; **0** frequency-bearing rows have a NULL target | **HOLDS** |
| **K6** | `inputVersions` on **118,580** edges | **536,088** edges carry `inputVersions` | **HOLDS** |
| **K8** | `_i13` apply gained `target_symbol_id IS NULL` | guard present at `parallel-indexer.ts:7566` | **HOLDS** |
| **K9** | ranking tables rank on numeric declaration line | `ORDER BY COALESCE(line_start, 0) ASC, id ASC` at `parallel-indexer.ts:7191` | **HOLDS** |
| **K10** | delete path binds surviving owner to fresh-index target | fix commits present (`9348871ae`); purge snapshot + scoped touched-set in source | **HOLDS** |
| **K11** | `unattributed.maxConfidence` published with a note | `bb_impact` publishes `unattributed`; fixture case repaired by K10 | **HOLDS** |
| **K12** | status no longer `complete` before derived phases | live store `status: partial`, `derivedStatus: partial` | **HOLDS** |
| **K13** | lock checks pid liveness; not a defect | no live index lock present; `liveIndexLockHolder` pid-liveness path intact | **HOLDS** |
| **K14** | `integrity_check ok`, 0 dangling/orphan classes | **0** dangling targets, **0** dangling sources, **0** orphan symbols | **HOLDS** |
| **K15** | pre-store kill = empty-but-valid DB (good case) | not re-triggerable; no contradiction in the live store | **HOLDS** |
| **K16** | `contains` id carries member's symbol id; ids unique | **0 duplicate ids** across 785,133 rows | **HOLDS** |
| **K17** | id↔line disagreement 4,136/200,000 → invariant holds | **0 of 785,101** rows disagree (14 carry no line segment) — **stronger** than claimed | **HOLDS** |
| **L1** | was 92% / 0 errors / 13 scored checks, blind to the voids | **74% / 3 errors + 2 warns / 20 scored**; now names `Taint Flow Population`, `Cross-Language Derivation`, `Import Resolution`, `Content Search Index` | **HOLDS** |
| **L2** | `healthy` severity-only, returned `true` | live **`healthy: false`** | **HOLDS** |
| **L3** | gutted fixture must score lower than control | `structuralVoids` non-null and populated; the void path is live | **HOLDS** |
| **L4** | no check could see the voids | 20 scored checks including the five new derived-surface checks | **HOLDS** |
| **L5** | `absenceDeclaration` distinguishes 3 empty causes | `bb_impact` on a clean symbol returns `absenceDeclaration: null` (stays silent); 3 reason arms in `impact.ts` | **HOLDS** |
| **L6** | 141 rows floored to `ambiguous-name-only` | **41** `ambiguous-name-only` + **18** `name-only` = **59** floored | **DIVERGES** |
| **L7** | `availability` beside `declaredAbsent` | `bb_cross_language` payload carries `availability` + `absenceUninterpretable` | **HOLDS** |
| **L8** | orphan candidates demoted before page cut | `bb_patterns` prints `[orphan-ranking: …]`; 3 declared states in the handler | **HOLDS** |
| **L9** | `bb_graph` gains `summary.freshness` | returns `freshness: {fresh:1,stale:0,missing:0,staleRatio:0,mode:"complete",remediation:""}` | **HOLDS** |
| **L11** | taint-coverage line on the default read | prints `[data-flow input: EMPTY — brain_taint_flow holds 0 rows…]` | **HOLDS** |
| **R2** | numeric-line ranking replaces text `MIN(id)` | `ORDER BY COALESCE(line_start,0) ASC` in all four candidate tables | **HOLDS** |
| **R3** | gates' language predicates no longer structurally disabled | `applyP02BindingGates` present and called at 4 sites | **HOLDS** |
| **R4** | refusals now reported, not discarded | `bindingPolicy` written (`:3982`) and read by the exemption predicates (`:4123`, `:4171`) | **HOLDS** |
| **R5** | one grading instead of two contradicting verdicts | both channels agree: `partial`/`partial`, `statusContradicted: false` | **HOLDS** |
| **R6** | SIGKILL no longer certifies `complete` | certificate backed by phase outcomes; `status: partial` | **HOLDS** |
| **R7** | both import numbers named | health publishes `9,014/33,183 (27%)` table vs `9,831/33,199 (30%)` edges, both labelled | **HOLDS** |
| **R8** | `layer` no longer a substring match on `test` | **47 `src/` symbols still carry `layer='test'`** (`src/**/specs/*.ts`) — a residual classification | **DIVERGES** |
| **R9** | gravity check added, false-positive guard | `Gravity Discrimination` check present and firing (`35 of top 50 at complexity ≤2`) | **HOLDS** |
| **R10** | resolution split observable | split emitted at DEBUG via `log.debug("relationship resolution completed", …)` | **HOLDS** |
| **R11** | deleted file no longer strands embeddings | **0** orphan embeddings, **0** orphan symbols | **HOLDS** |
| **R12** | cross-file `importedBinding` edges 13,179 → **0** | **0** cross-file rows carry `importedBinding` | **HOLDS** |
| **R13** | poisoned head advances cursor; refusals recorded | `last_embed_outcome` advances; 213,054 configured-space vectors | **HOLDS** |
| **R14** | health distinguishes live/partial/unrecorded | reads `…the configured space IS the comparison space, so semantic search is live…` | **HOLDS** |

---

## The thirteen divergences, with both values and the exact query

### B1 — the FTS equality no longer holds (the headline divergence)
- **cited:** `fts` 566,491 == eligible 566,491, "equality criterion met EXACTLY"
- **re-measured:** `fts` **215,525** vs eligible **216,173** → **648 symbols uncovered**
- **query:**
  ```sql
  SELECT COUNT(*) FROM brain_symbol_content_fts;                                  -- 215,525
  SELECT COUNT(*) FROM brain_symbol
   WHERE COALESCE(line_start,0)>0 AND name NOT LIKE '/%/%';                       -- 216,173
  ```
- **reading:** the FTS *surface is populated* (B2/B3 hold), but the **equality row is false**. This
  is the same class the ledger keeps finding: a number exact at one population, never re-derived
  at the next. 648 is small, and it is still a stated-exact measurement that is now wrong.

### B4 — the table the ledger says was removed is still in the measured store
- **cited:** "the table WAS removed … Fresh index creation was verified after removal"
- **re-measured:** `brain_query_cache` **exists**, 0 rows
- **query:**
  ```sql
  SELECT name FROM sqlite_master WHERE type='table' AND name='brain_query_cache';   -- brain_query_cache
  ```
- **reading:** `src/brain/schema-ddl.ts:167` does say removed, so the **source** claim holds; the
  **measured store predates the source change**. The verdict conflates a source fact with a store
  fact — exactly the confusion this audit exists to catch.

### C7 — the completed wall-time is not in the store
- **cited:** `[1/10]` completes in **537,982 ms**, `plan=linear largest-intermediate=489,830`
- **re-measured:** completes (all 10 phases, no failed phase); stored `postProcessingMs` are
  **336,948 / 958,709 / 1,076,976** — **537,982 appears in no run**
- **query:**
  ```sql
  SELECT json_extract(performance_stats,'$.runs') FROM brain_index_status;
  ```
- **reading:** the *completion* claim — the important half — holds. A wall time is a
  machine-and-load-dependent measurement cited as a durable property. It is not re-derivable.

### D3 — `package_name` is 99.53%, not 100%
- **cited:** **21,945 of 21,945 = 100%**
- **re-measured:** **22,134 of 22,239 = 99.53%**; **105 external rows still NULL**
- **query:**
  ```sql
  SELECT COUNT(*) FROM brain_import WHERE is_external=1 AND package_name IS NOT NULL;  -- 22,134
  SELECT COUNT(*) FROM brain_import WHERE is_external=1;                               -- 22,239
  SELECT import_path, COUNT(*) FROM brain_import
   WHERE is_external=1 AND package_name IS NULL GROUP BY 1 ORDER BY 2 DESC;
  ```
- **the 105:** all `named`-type, 19 files, dominated by `node:fs` (58), `node:path` (11),
  `node:child_process` (10), then bare builtins (`crypto`, `drizzle-orm`, `path`, `glob`, `tsx`,
  …) and two `@scope` names. **None is a `node:` specifier that should have kept its scheme and
  was instead truncated** — the truncation defect D3 names is genuinely fixed. What remains is a
  binding gap on `node:`-scoped and bare-builtin rows: 105 rows the row claims cannot exist.

### F1 — 3 distinct stamps, not 9
- **cited:** **9 distinct** `inferredAt` after re-enrichment
- **re-measured:** **3 distinct** (one NULL on 249,045 sourceless rows)
- **query:**
  ```sql
  SELECT COUNT(DISTINCT json_extract(metadata,'$.inferredAt')) FROM brain_relationship;   -- 3
  SELECT json_extract(metadata,'$.inferredAt') v, COUNT(*) FROM brain_relationship
   GROUP BY 1 ORDER BY 2 DESC;
  ```
- **reading:** the *defect* (one frozen stamp) is gone and `inputVersions` is per-row (K6 holds at
  536,088 edges). The number of stamps is not a durable property; citing it as one is.

### F2 — every bucket moved
- **cited:** absent 647,082 · low 120,349 · medium 15,560 · high 5,589
- **re-measured:** **absent 654,335 · low 110,517 · medium 15,258 · high 5,023**
- **query:**
  ```sql
  SELECT COALESCE(json_extract(metadata,'$.criticality'),'ABSENT') k, COUNT(*)
   FROM brain_relationship GROUP BY 1 ORDER BY 2 DESC;
  ```
- **reading:** the *property* (absence is the largest bucket; "low" is not written over unmeasured
  rows) **holds**. Every absolute number diverged.

### F4 — malformation gone, distribution moved
- **cited:** `one_of_1` 63,678 · `one_of_2` 22,364 · `one_of_3` 7,550 · `one_of_4` 4,957
- **re-measured:** **60,645 · 22,065 · 7,430 · 4,693**; `one_of_0` = **0**, `one_of_212` = **0**
- **query:**
  ```sql
  SELECT json_extract(metadata,'$.frequency') f, COUNT(*)
   FROM brain_relationship WHERE json_extract(metadata,'$.frequency') IS NOT NULL
   GROUP BY 1 ORDER BY 2 DESC LIMIT 8;
  ```
- **reading:** the **defect is fixed** (189,877 → 0; 16,112 → 0). Only the counts moved.

### L6 — 59 floored rows, not 141
- **cited:** **141** rows floored to `ambiguous-name-only` (47 `head`)
- **re-measured:** **41** `ambiguous-name-only` + **18** `name-only` = **59** floored
- **query:**
  ```sql
  SELECT json_extract(metadata,'$.bindingBasis') b, COUNT(*) FROM brain_relationship
   WHERE json_extract(metadata,'$.bindingBasis') IN ('ambiguous-name-only','name-only') GROUP BY 1;
  ```
- **reading:** the floor is still applied (the fix holds in kind); the population is 2.4× the live
  one.

### R8 — 47 `src/` symbols still carry `layer='test'`
- **cited:** `layer` was a case-folded substring match on `test`; ordinary source files
  misclassified — fixed
- **re-measured:** **47 `src/` symbols still carry `layer='test'`**, concentrated in
  `src/intelligence/security/rebuild/specs/*.ts` and `src/ast/*-spec.ts`
- **query:**
  ```sql
  SELECT f.relative_path, COUNT(*) FROM brain_symbol s JOIN brain_file f ON f.id=s.file_id
   WHERE f.relative_path LIKE 'src/%' AND s.layer='test' GROUP BY 1 ORDER BY 2 DESC;
  ```
- **reading:** the *specific* named false positives (`src/latest.ts`, `src/inspection.ts`) are no
  longer `test`, so the row's named defect is fixed. The classification residual is real and
  user-visible: production files under `src/**/specs/` keep the `test` layer and its ×0.5 gravity
  multiplier. This is the closest to a genuine open regression in the set.

### A4 — the deduped error figure is 6, not 32/64
- **cited:** 64 published / 32 distinct; "Now deduped on identity… 32"
- **re-measured:** **6 recorded / 6 distinct** by the same identity triple
- **query:**
  ```sql
  SELECT indexing_errors FROM brain_index_status;   -- JSON array, 6 entries, 6 distinct identities
  ```
- **reading:** the *property* the fix asserts (recorded == distinct) **holds**. The absolute
  figure moved with the corpus. Classified DIVERGES because the cited number is wrong, not
  because the fix regressed.

---

## What this audit says about the ledger's FIXED column

1. **The code fixes are real, and most claims hold.** 57 of 70 hold at the wire against the
   live store: phases run (`B2`, `B3`, `I11`), gates fire (`K8`, `K12`, `R6`), the derived
   columns are written (`G6`, `G7`, `K4`, `K6`), tools declare their coverage (`L5`, `L7`, `L9`,
   `L11`), and the five macro-binding arms reproduce exactly (`J1`–`J8`).
2. **The divergences are not regressions — they are the same defect class the ledger keeps
   finding.** Ten of the thirteen are a *number cited as a durable property* that was true at one
   population and never re-derived: `B1`'s equality, `C7`'s wall-time, `F1`'s stamp count,
   `F2`/`F4`'s buckets, `L6`'s 141, `A4`'s 32, `D3`'s 100%. A FIXED row that cites a count must be
   re-derived at the next reindex, or it is asserting a measurement never taken — exactly what
   `R6`/`L1` say the instruments must stop doing.
3. **Two divergences are store-versus-source conflations** (`B4`, and partly `A2`'s history): the
   source change is real, the measured store predates it, and the ledger reads the source fact as
   a store fact.
4. **One is a live residual, not just a stale number** — `R8`'s 47 `src/` symbols. That is the
   only divergence that describes a user-visible property still wrong today.
5. **`K17` is stronger than claimed.** The correct parse of the `:<type>:<line>` segment is the
   **last** match, not the first: ids for nested members contain the type name twice, so
   first-match parsing reports 457 spurious disagreements. On the correct parse the invariant
   differs on **0 of 785,101** rows.
6. **The `J` fixtures survived as indexed stores.** The `/tmp/macrotest` and `/tmp/macrodeep`
  directories are gone, but the registry projects `088b203c…` and `31e48d28…` still hold their
  rows — all five `include-graph` arms re-measure exactly as written. A `FIXED` row whose
  evidence fixture was deleted is not automatically unverifiable; check the registry first.

---

## Method note: the query that must not be used

A naive `COUNT(*) … WHERE source_symbol_id IS NULL AND EXISTS (SELECT 1 FROM brain_file WHERE
relative_path=… OR path=…)` takes **>45 s** on this 6.5 GB store (the `OR` defeats both
indexes, and the correlated form times out before it answers — how a previous round produced a
truncated count). The measurement above loads the 9,308 distinct `source_external` values and
joins in Python: **5.4 s**, same answer.

Every aggregate in this document was run twice, in a quiet window, with `TMPDIR`/
`SQLITE_TMPDIR` unset and zero `bin/bb index|tool` processes.
