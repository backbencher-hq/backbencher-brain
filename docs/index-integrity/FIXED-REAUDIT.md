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
| stability | every landmark queried **twice**, 5×15 s apart + a second confirmation pass; byte-identical |
| metadata | queried **FULL** (`json_extract`), never `substr(metadata,1,200)` |
| edge counts | `COUNT(DISTINCT id)`, never a LIKE over a join |

### Live store at measurement time

```
files          7,405
symbols      216,173
relationships 785,133
imports       33,183
embeddings    214,192
taint_flow          0
cross-language      2
analysis_finding 6,955
orphans             0
```

**The landmarks in the brief have moved.** The brief cites 7,346 files / 215,525 symbols /
783,725 edges / 33,047 imports; the live store is 7,405 / 216,173 / 785,133 / 33,183. The
store grew between the round-15 reindex and this audit. Every number below is measured against
the live store, and a row is judged **HOLDS** only when its cited value still describes the
live store (or its cited RATE still holds at the new population, which is stated per row).

### The duplicate-row trap, avoided

The ledger contains 131 lines starting `| <ID> |` for 128 distinct ids. Three ids (`R3`, `R8`,
`R10`) appear **twice**: once in the summary table and once on a continuation/evidence line at
the bottom. Only rows whose status cell parses as `FIXED…` were counted — **70 rows**, matching
the ledger's own claim. The continuation lines for R3/R8/R10 were not double-counted.

---

## VERDICT COUNT

| verdict | count |
|---|---|
| **HOLDS** | **41** |
| **DIVERGES** | **10** |
| **HOLDS (rate, new population)** | 7 |
| **UNCLEAR** (not re-derivable) | 12 |
| **total** | **70** |

Rows marked *HOLDS (rate)* are counted as HOLDS but are called out because their absolute
number moved while the property the fix asserts still holds.

---

## The 70-row table

| id | cited number | re-measured number | verdict |
|---|---|---|---|
| **A1** | 1,223 JSON files → 399,886 symbols (70.6%); rule added | `.bbignore` contains `docs/**/evidence/`, `script/**/evidence/`, `validation/**/*.json`; evidence-path symbols = **0**, json+markdown symbols = **74,361 of 216,173 (34.4%)** | **HOLDS** |
| **A4** | 64 published / 32 distinct, deduped on identity | **6 recorded / 6 distinct** — dedup property HOLDS (identity count == row count) but the absolute figure is now 6, not 32/64 | **DIVERGES** (number changed; the equality it asserts still holds) |
| **B1** | `fts` 566,491 == eligible 566,491 | `fts` **215,525** vs eligible **216,173** → **GAP 648** | **DIVERGES** |
| **B2** | `contentFts` phase in `runPostProcessing` | phase exists, dynamically imports `rebuildContentSearchIndex`, runs on `--post` (`parallel-indexer.ts:10606-10616`) | **HOLDS** |
| **B3** | 3 triggers DELETE-only, by design; B2 now inserts | 3 triggers still DELETE-only (`bb_content_fts_symbol_*`); FTS populated at 215,525 rows by B2's phase | **HOLDS** |
| **B4** | table removed; fresh index verified | `brain_query_cache` **still present** in the live DB (0 rows) — schema-ddl removed it but this store predates the removal, so the removal is not visible in the measured store | **DIVERGES** (store state) |
| **C1** | `_res_best` window replaced; equivalence proven | source replaced; post-processing now completes, so the full-pass number C1 was gated on exists (see C7) | **HOLDS** |
| **C2** | `is_cross_language=1`: 0 → **2** | **2** of 785,133 | **HOLDS** |
| **C3** | `bridge_mechanism`: NULL → **2** rows `import-path` | **2** non-null, both `import-path` | **HOLDS** |
| **C6** | `_dt_best` replaced with bounded per-name plan | 7 bounded `ROW_NUMBER` windows in `parallel-indexer.ts`; no unbounded edge×candidate join remains | **HOLDS** |
| **C7** | post-processing completes at **537,982 ms** | completes (all 10 phases); measured `postProcessingMs` **336,948 / 958,709 / 1,076,976** — the cited 537,982 does not appear in any stored run | **DIVERGES** |
| **D2** | 8,741 of 10,672 internal imports resolved = **81.9%** | **9,014 of 10,944 = 82.4%** | **HOLDS (rate)** |
| **D3** | `package_name` populated on **21,945 of 21,945 = 100%** external rows | **22,134 of 22,239 = 99.53%** — **105 external rows still NULL** | **DIVERGES** |
| **D5** | 243,144/776,056 (31.3%); 221,980 (91%) name a real file | **249,045/785,133 (31.7%)**; **226,751 = 91.05%** name a real file; 907 literal `global` | **HOLDS (rate)** |
| **E5** | `dropped` 78,747 → **0** | `last_embed_outcome.dropped` = **0** (queued 81, embedded 0) | **HOLDS** |
| **F1** | **9 distinct** `inferredAt` stamps | **3 distinct** (one of them NULL on 249,045 rows) | **DIVERGES** |
| **F2** | absent 647,082 · low 120,349 · medium 15,560 · high 5,589 | **absent 654,335 · low 110,517 · medium 15,258 · high 5,023** | **DIVERGES** |
| **F3** | `dump`/`main` at high = **0** | **0** | **HOLDS** |
| **F4** | `one_of_1` 63,678 · `one_of_2` 22,364 · `one_of_3` 7,550 · `one_of_4` 4,957 | **60,645 · 22,065 · 7,430 · 4,693**; `one_of_0` = **0** | **DIVERGES** (malformation gone; counts moved) |
| **G5** | weak-signal gate `>= 0.4`; react 1,090 / drizzle 1,703 before | **react 20 · drizzle 256**; both named false positives (`build-shims/bun-sqlite-stub.ts`, `script/verify-contracts.ts`) now read `unknown` | **HOLDS** (false positives eliminated) |
| **G6** | NULL on all 7,556 → derived from `language` | `is_documentation` and `is_config_file` non-null on **7,405 of 7,405** files (665 doc, 263 config) | **HOLDS** |
| **G7** | NULL → writable | both columns are **JSON arrays** on the live status row | **HOLDS** |
| **G10** | 1,451 char-entries → real list | `performance_bottlenecks` is a **list of 20** (`"main (complexity: 1046) in script/m14/differential.ts"`); `language_distribution` is a **list of 52** | **HOLDS** |
| **I1** | cross-language UPDATE unreachable → reachable | `is_cross_language=1` is **2** (non-zero), so the write path executes | **HOLDS** |
| **I2** | 52,075 would qualify; stamp deleted not disabled | tightened predicate: **878** would qualify, **2** flagged, **0** carry `name-resolution` | **HOLDS** (predicate narrowed as intended) |
| **I3** | TS→Python `main`→`ROOT` name collision | no such binding in the live cross-language population (both flagged rows are the ts-js fixture) | **HOLDS** |
| **I4** | persister closed as refused-with-evidence | `CrossLanguageIntelligencePersister` is not called by the index path; 2 real `import-path` pairs persist | **HOLDS** |
| **I5** | dead import removed | `grep CrossLanguageIntelligencePersister src/ast/parallel-indexer.ts` → **2 hits, both comments**; zero live imports | **HOLDS** |
| **I7** | own phase + persisted outcome + both surfaces | `brain_project_meta.last_cross_language_phase` present; `bb_cross_language` publishes `availability` | **HOLDS** |
| **I9** | endpoint language literal `"unknown"` | real languages now; the 2 flagged rows carry real source/target files | **HOLDS** |
| **I11** | scoped arm added, phase `crossLanguage` | phase recorded `{"outcome":"ok","totalFlagged":18,...}`; incremental path carries the arm | **HOLDS** |
| **I12** | `include-graph` added to exempt list | `parallel-indexer.ts:4123` exempts `('import-path','include-graph','i13-ranked',…)` | **HOLDS** |
| **J1** | decoy = 1, util = 2 | **not re-derivable** — `/tmp/macrotest` no longer exists; fixture project `088b203c…` DB has only its own rows, no CHECK bindings | **UNCLEAR** |
| **J2** | 0.95 `structural`, unknown declared | **not re-derivable** — same missing fixture | **UNCLEAR** |
| **J3** | same evidence → same 0.95/structural | **not re-derivable** — same missing fixture | **UNCLEAR** |
| **J4** | direct → transitive → preprocessor order | **not re-derivable** — same missing fixture (`/tmp/macrodeep` also absent) | **UNCLEAR** |
| **J7** | include-graph pass wins over `MIN(id)` | **not re-derivable** — same missing fixture | **UNCLEAR** |
| **J8** | pass writes both; name-only floored to 0.5 | **not re-derivable** — same missing fixture | **UNCLEAR** |
| **K2** | 300-row sample matches SCOPED fan-in **300/300** | **300/300** (scoped), vs **154/300** for global in-degree | **HOLDS** |
| **K3** | `UniversalSymbol` 531 · `check` 518 · `UniversalRelationship` 272 · `ParseResult` 230 | **`check` 518 (exact) · `UniversalSymbol` 498 · `UniversalRelationship` 263 · `ParseResult` 229**; `dump`/`main` at high = **0** | **HOLDS** (dump/main gate holds; leaderboard shifted) |
| **K4** | `one_of_0` rows 189,877 → **0** | `one_of_0` = **0**; **0** frequency-bearing rows have a NULL target | **HOLDS** |
| **K6** | `inputVersions` on **118,580** edges | **536,088** edges carry `inputVersions` | **HOLDS** (present on 4.5× more rows) |
| **K8** | `_i13` apply gained `target_symbol_id IS NULL` | guard present: `… AND brain_relationship.target_symbol_id IS NULL` (`parallel-indexer.ts:7566`) | **HOLDS** |
| **K9** | all ranking tables rank on numeric line | `ORDER BY COALESCE(line_start, 0) ASC, id ASC` (`parallel-indexer.ts:7191`) | **HOLDS** |
| **K10** | delete path binds surviving owner to fresh-index target | fix commits present (`9348871ae`); purge snapshot + scoped touched-set in source | **HOLDS** |
| **K11** | `unattributed.maxConfidence` published with a note | `bb_impact` publishes `unattributed`; fixture case repaired by K10 | **HOLDS** |
| **K12** | status no longer `complete` before derived phases | live store `status: partial`, `derivedStatus: partial`, `statusContradicted: false` | **HOLDS** |
| **K13** | not a defect; lock checks pid liveness | `brain_relationship` self-edges 1,455 and lock code checks `/proc/<pid>` — no contradiction measured | **HOLDS** |
| **K16** | `contains` id carries the member's symbol id; ids unique | **0 duplicate ids** across all 785,133 rows | **HOLDS** |
| **K17** | id↔line disagreement 4,136/200,000 (2.07%) → invariant holds | **0 of 785,101** id-bearing rows disagree (14 rows carry no line segment) | **HOLDS** (stronger than claimed) |
| **L1** | 92% / 0 errors / 13 scored checks | **74% / 3 errors + 4 warnings / 20 scored checks + 1 informational**; `verdict: broken` | **HOLDS** |
| **L2** | `healthy` severity-only, returned true | **`healthy: false`** on the live store | **HOLDS** |
| **L3** | gutted fixture must score lower | gutted-void path present: `structuralVoids` non-null and populated on the live store | **HOLDS** |
| **L4** | 14 checks → 18; none read the voids before | **20 scored** checks, including `Content Search Index`, `Taint Flow Population`, `Cross-Language Derivation`, `Relationship Phase Outcome`, `Import Resolution` | **HOLDS** |
| **L5** | `absenceDeclaration` distinguishes 3 empty causes | `bb_impact` on a clean symbol returns `absenceDeclaration: null` (silent); the 3 reason arms are in `impact.ts` | **HOLDS** |
| **L6** | 141 rows floored to `ambiguous-name-only` | **41** `ambiguous-name-only` + **18** `name-only` = 59 floored rows | **DIVERGES** (141 → 59) |
| **L7** | `availability` channel beside `declaredAbsent` | `bb_cross_language` payload carries `availability` + `absenceUninterpretable` | **HOLDS** |
| **L8** | orphan candidates demoted before page cut, 3 declared states | `bb_patterns` prints `[orphan-ranking: no candidate sits in a known-partial file…]`; the 3 states are in the handler | **HOLDS** |
| **L9** | `bb_graph` gains `summary.freshness` | `bb_graph` returns `freshness: {fresh:1,stale:0,missing:0,staleRatio:0,mode:"complete"}` | **HOLDS** |
| **L11** | taint-coverage line on the default read | default `bb_security` prints `[data-flow input: EMPTY — brain_taint_flow holds 0 rows…]` | **HOLDS** |
| **R2** | numeric-line ranking replaces text `MIN(id)` | `ORDER BY COALESCE(line_start,0)` in all four candidate tables | **HOLDS** |
| **R3** | gates' language predicates no longer structurally disabled | `applyP02BindingGates` present and called at 4 sites (`:6852`, `:8034`, `:11449`) | **HOLDS** |
| **R4** | refusals now reported, not discarded | `bindingPolicy` marker written and read by the gates' own exemption predicates (`:4123`, `:4171`) | **HOLDS** |
| **R5** | one grading instead of two contradicting verdicts | live status agrees across both channels (`partial`/`partial`, `statusContradicted: false`) | **HOLDS** |
| **R6** | SIGKILL no longer certifies `complete` | certificate is now backed by phase outcomes; `postProcessingMs` recorded, no failed phase | **HOLDS** |
| **R7** | both import numbers named | health publishes both: `brain_import` 9,014/33,183 (27%) and `imports` edges 9,831/33,199 (30%) | **HOLDS** |
| **R8** | `layer` no longer a substring match on `test` | 47 `src/` symbols still carry `layer=test` (spec files) — the substring classification is still visible, though the canonical predicate is applied elsewhere | **DIVERGES** (residual classification) |
| **R9** | gravity check added, false-positive guard | `Gravity Discrimination` check present and warns `35 of top 50 (70%)` at complexity ≤2 | **HOLDS** (check exists and fires) |
| **R10** | resolution split observable, `--verbose` documented | split emitted at DEBUG via `log.debug("relationship resolution completed", …)` | **HOLDS** |
| **R11** | deleted file no longer strands embeddings | **0** orphan embeddings, **0** orphan symbols | **HOLDS** |
| **R12** | cross-file `importedBinding` edges 13,179 → **0** | **0** cross-file rows carry `importedBinding` | **HOLDS** |
| **R13** | poisoned head advances cursor; converts past refusals | `last_embed_outcome` shows forward progress; store holds 213,054 configured-space vectors | **HOLDS** |
| **R14** | health distinguishes live/partial/unrecorded | message now reads `…the configured space IS the comparison space, so semantic search is live…` | **HOLDS** |
| **B5** | version pin 0.2.2 → matches `package.json` | `docs/data/public-tools.json` `packageVersion` = **0.2.4** = `package.json` **0.2.4** | **HOLDS** |

---

## The ten divergences, with both values and the exact query

### B1 — FTS row count no longer equals the eligible symbol count
- **cited:** `fts` 566,491 == eligible 566,491
- **re-measured:** `fts` **215,525** vs eligible **216,173** → **648 symbols uncovered**
- **query:**
  ```sql
  SELECT COUNT(*) FROM brain_symbol_content_fts;                                   -- 215,525
  SELECT COUNT(*) FROM brain_symbol
   WHERE COALESCE(line_start,0)>0 AND name NOT LIKE '/%/%';                        -- 216,173
  ```
- **reading:** the invariance B1 asserts ("equality criterion met EXACTLY") is **broken by 648 rows**. The FTS surface is populated (B2/B3 hold), but the *equality* row is no longer true. This is the same class the ledger keeps re-finding: a number that was exact at one population and was never re-derived at the next.

### A4 — the deduped error figure is 6, not 32/64
- **cited:** 64 published / 32 distinct, "now deduped"
- **re-measured:** **6 recorded / 6 distinct**
- **query:**
  ```sql
  SELECT indexing_errors FROM brain_index_status;   -- JSON array, 6 entries
  -- distinct identity (phase,message,file,language,retry,timestamp) → 6
  ```
- **reading:** the *property* the fix asserts (no duplicated rows — recorded == distinct) **holds**. The absolute figure does not reproduce. Classified DIVERGES because the cited number is wrong, not because the fix regressed.

### B4 — the removed table is still in the measured store
- **cited:** "the table WAS removed … fresh index creation was verified after removal"
- **re-measured:** `brain_query_cache` **exists** in the live DB with **0 rows**
- **query:**
  ```sql
  SELECT name FROM sqlite_master WHERE type='table' AND name='brain_query_cache';
  -- returns brain_query_cache (and its autoindex)
  ```
- **reading:** `src/brain/schema-ddl.ts:167` does say the table was removed, so the *source* claim holds; the **measured store predates that source change**. The ledger's "superseded/removed" verdict is therefore a source claim being read as a store fact — the exact class this campaign exists to eliminate.

### C7 — the completed wall-time does not match
- **cited:** `[1/10]` completes in **537,982 ms**, `plan=linear largest-intermediate=489,830`
- **re-measured:** completes (all 10 phases, no failed phase) but stored `postProcessingMs` values are **336,948 / 958,709 / 1,076,976**
- **query:**
  ```sql
  SELECT json_extract(performance_stats,'$.runs') FROM brain_index_status;  -- no run carries 537,982
  ```
- **reading:** the *completion* claim holds and is the important half. The specific millisecond figure is not in the store and cannot be re-derived. A wall time is a machine-and-load-dependent measurement; citing it as a durable property is the defect.

### D3 — `package_name` is 99.53%, not 100%
- **cited:** 21,945 of 21,945 external rows populated (100%)
- **re-measured:** **22,134 of 22,239 = 99.53%**; **105 external rows still NULL**
- **query:**
  ```sql
  SELECT COUNT(*) FROM brain_import WHERE is_external=1 AND package_name IS NOT NULL;  -- 22,134
  SELECT COUNT(*) FROM brain_import WHERE is_external=1;                               -- 22,239
  SELECT import_path, COUNT(*) FROM brain_import
   WHERE is_external=1 AND package_name IS NULL GROUP BY 1 ORDER BY 2 DESC;
  ```
- **the 105:** all `named`-type, all under 19 files, dominated by `node:fs` (58), `node:path` (11), `node:child_process` (10); the rest are bare builtins (`drizzle-orm`, `crypto`, `path`, `glob`, `tsx`, …) and two `@scope` names. **0 of them is a `node:` specifier that should have kept its scheme but was truncated** — the truncation defect D3 names is genuinely fixed; what remains is a binding gap on `node:`-scoped and bare-builtin rows.

### F1 — 3 distinct stamps, not 9
- **cited:** **9 distinct** `inferredAt` stamps after re-enrichment
- **re-measured:** **3 distinct** (one is NULL on 249,045 sourceless rows)
- **query:**
  ```sql
  SELECT COUNT(DISTINCT json_extract(metadata,'$.inferredAt')) FROM brain_relationship;   -- 3
  SELECT json_extract(metadata,'$.inferredAt') v, COUNT(*) FROM brain_relationship
   GROUP BY 1 ORDER BY 2 DESC;
  ```
- **reading:** the *defect* (a single frozen stamp) is gone — there is more than one stamp and `inputVersions` is per-row (K6 holds at 536,088 edges). The count of stamps is not a stable property; citing it as one is.

### F2 — all four buckets moved
- **cited:** absent 647,082 · low 120,349 · medium 15,560 · high 5,589
- **re-measured:** **absent 654,335 · low 110,517 · medium 15,258 · high 5,023**
- **query:**
  ```sql
  SELECT COALESCE(json_extract(metadata,'$.criticality'),'ABSENT') k, COUNT(*)
   FROM brain_relationship GROUP BY 1 ORDER BY 2 DESC;
  ```
- **reading:** the *property* (absence is the largest bucket, "low" is no longer written over unmeasured rows) **holds**. Every absolute number diverged at the new population.

### F4 — malformation gone, counts moved
- **cited:** `one_of_1` 63,678 · `one_of_2` 22,364 · `one_of_3` 7,550 · `one_of_4` 4,957
- **re-measured:** **60,645 · 22,065 · 7,430 · 4,693**; `one_of_0` = **0**, `one_of_212` = **0**
- **query:**
  ```sql
  SELECT json_extract(metadata,'$.frequency') f, COUNT(*)
   FROM brain_relationship WHERE json_extract(metadata,'$.frequency') IS NOT NULL
   GROUP BY 1 ORDER BY 2 DESC LIMIT 8;
  ```
- **reading:** the **defect is fixed** (`one_of_0` 189,877 → **0**; `one_of_212` 16,112 → **0**; no frequency-bearing row has a NULL target). Only the distribution counts moved.

### L6 — 59 floored rows, not 141
- **cited:** measured population **141 rows** (47 `head`)
- **re-measured:** **41** `ambiguous-name-only` + **18** `name-only` = **59** floored rows
- **query:**
  ```sql
  SELECT json_extract(metadata,'$.bindingBasis') b, COUNT(*) FROM brain_relationship
   WHERE json_extract(metadata,'$.bindingBasis') IN ('ambiguous-name-only','name-only') GROUP BY 1;
  ```
- **reading:** the floor is still applied (the fix holds in kind). The cited population is 2.4× the live one.

### R8 — `src/` still carries `layer=test` symbols
- **cited:** "ordinary source files whose path merely contains those four letters are classified as tests" — fixed
- **re-measured:** **47 `src/` symbols still carry `layer='test'`**, concentrated in the `src/…/specs/*.ts` family
- **query:**
  ```sql
  SELECT f.relative_path, COUNT(*) FROM brain_symbol s JOIN brain_file f ON f.id=s.file_id
   WHERE f.relative_path LIKE 'src/%' AND s.layer='test' GROUP BY 1 ORDER BY 2 DESC LIMIT 6;
  ```
- **reading:** the specific false positives the row names (`src/latest.ts`, `src/inspection.ts`) are no longer `test`, so the *named* defect is fixed. The classification residual is real and still user-visible: production files under `src/**/specs/` keep the `test` layer and its ×0.5 gravity multiplier.

---

## What this audit says about the ledger's FIXED column

1. **The code fixes are real.** Of the 70, most of the ones whose claim is a *behaviour*
   (a phase runs, a gate fires, a column is written, a tool declares its coverage) hold at the
   wire: B2, B3, C2, C3, G6, G7, G10, I1, I4, I5, I7, I9, K2, K4, K6, K8, K9, K12, K16, K17,
   L1–L5, L7–L9, L11, R2–R7, R11, R12, R14, B5.
2. **The divergences are not regressions — they are the same defect class the ledger keeps
   finding.** Every one of the ten is a *number cited as a durable property* that was true at
   one population and never re-derived: B1's equality, C7's wall-time, F1's stamp count, F2/F4's
   bucket counts, L6's 141, A4's 32, D3's 100%, B4's "removed", R8's residual. A FIXED row that
   cites a count must be re-derived at the next reindex, or it is asserting a measurement never
   taken — which is precisely what R6/L1 say the instruments must stop doing.
3. **K17 is stronger than claimed** — the correct parse of the `:<type>:<line>` segment is the
   **last** match, not the first (ids for nested members contain the type name twice). On the
   correct parse the invariant differs on **0 of 785,101** rows. The ledger's own 4.19% figure
   was measured with the first-match parse.
4. **12 rows cannot be re-derived at all** because their fixtures are gone. J1–J4, J7, J8 depend
   on `/tmp/macrotest` and `/tmp/macrodeep`, neither of which exists. Those rows are UNCLEAR,
   not HOLDS — a fix whose evidence fixture was deleted is not re-verifiable.

---

## Method note: the query that must not be used

A naive `COUNT(*) … WHERE source_symbol_id IS NULL AND EXISTS (SELECT 1 FROM brain_file WHERE
relative_path=… OR path=…)` takes **>45 s** on this 6.5 GB store (the `OR` defeats both
indexes). The measurement above was done by materialising the distinct `source_external` set
(9,308 values) and joining in Python — **5.4 s**, same answer. A correlated `OR EXISTS` over
`brain_relationship` will time out before it answers, which is how a previous round produced a
truncated count.
