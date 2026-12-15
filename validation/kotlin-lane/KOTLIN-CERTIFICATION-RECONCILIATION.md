# KOTLIN — CERTIFICATION RECONCILIATION (measured 2026-12-15, read-only)

Store under audit: `.tmp-un3/kotlin/projects/a2e32d4ed2e5c742f38952967c3feb7ca4803a3b/brain.db`
(5,132,087,296 bytes; no `.index.lock`; WAL 0 bytes, stable across a stat pair; `PRAGMA quick_check` = ok;
no `bb index`/`--post` run and no DB write performed for this page).

**Headline.** R4's *numbers* match today's live store, and its criterion-5 verdict (PASS) is the
correct one for this store. R4's **header line "status complete" is wrong** — it is not a property of
the recorded store and never was. The recorded store's own `brain_index_status.status` reads
**`partial`** and cannot be promoted by `--post`. Kotlin therefore **cannot be called 10/10 on its
recorded store today**: all ten criteria PASS on measurement (10 measured PASS), but the store's own
status certificate is `partial`, which is why the registry's `decisionState` is `NOT-DONE` and its
`state` is `RECORDED-NOT-QUOTABLE`.

---

## 1. What the live store itself says

```
brain_index_status (project a2e32d4e…):
  status         = partial
  time_updated   = 2026-12-13 17:28:24Z  (12:28:24 EST)
  last_full_index= 2026-12-13 17:28:24Z
  total_files    = 5807
  indexed_files  = 5805          (2 files never written)
  total_symbols  = 159656
  total_rel      = 485360
  indexing_errors= 14 entries:
      2  parse Timeouts, both NON-KOTLIN:
           docs/api/scripts/main.js        (javascript)
           docs/api/scripts/pages.json     (json)
     12  post-processing phase failures, 2 each:
           relationships, enrichment, gravity, health, integrity, contentFts
```

Derived data IS present despite the status word:

| derived artefact | measured |
|---|---|
| FTS content rows (`brain_symbol_content_fts_meta`) | 159,656 |
| health row (`brain_project_health`) | 1 row |

The 12 "phase failed" entries are from the **dist-rebuild incident** of 2026-12-13 (the 12:10:46 /
12:23:01 rebuilds while resolution and the derived phases were importing hashed chunks). A subsequent
clean `--post` (`.k-post3.log`, 2026-12-14 13:34, all 10 phases ✓, 1405 s, exit 0, FTS 159,656)
**cannot** clear them: `runPostProcessing` contains **0** `updateIndexStatus` calls
(`src/ast/parallel-indexer.ts` lines 12425–15125) — verified by grep over that range. Status is only
written by the parse path (`updateIndexStatus` at 10824, 11747, 11879, 11930, 12035) and the bounded
arm (15891). Hence `--post` never promotes `partial` → `complete`.

---

## 2. Which criteria page is current for THIS store

| page | written | store state it measured | its ladder | status claim | current for today? |
|---|---|---|---|---|---|
| `KOTLIN-TEN-CRITERIA-FINAL.md` | 2026-12-12 19:08 | 144,291 edges; pre-annotation-kind, pre-decorates-guard | 144,291 = 98,773 + 25,085 + 15,298 + 5,135 (82.9%) | "status complete" — true of the Dec-12 build | **NO — historical** (superseded by the Dec-13 rebuild) |
| `KOTLIN-TEN-CRITERIA-R3.md` | 2026-12-13 01:38 | pre-rebuild Dec-12 store (152,869 rels) | 147,951 = 101,260 + 25,085 + 15,907 + 5,699 (82.4%) | "status complete" — true of that build | NO — historical |
| `KOTLIN-TEN-CRITERIA-R4.md` | 2026-12-14 13:43 | the current store (after Dec-13 rebuild + rebind) | **147,947 = 92,665 + 25,070 + 24,603 + 5,609 (75.4%)** | **"status complete" — WRONG** | **YES for content; header false** |
| `KOTLIN-R5-RE-AUDIT.md` | 2026-12-14 | same store | same ladder; RAW 62.63% / NET 75.41% | no status word | consistent addendum |
| `KOTLIN-TEN-CRITERIA-FINAL.md` (criterion 5) | 2026-12-12 | 5 decorates rows RESOLVED production→test | — | FAIL 5 rows | superseded (see §4) |

**Answer to 1:** the current content page is **R4 + R5-RE-AUDIT**; the FINAL page and R3 are historical
records of earlier store builds. The FINAL page's criterion-5 FAIL describes a store that no longer
exists.

---

## 3. The ten criteria re-measured today, read-only, on the live store

Scope: source file language = `kotlin` (1,052 `.kt` files); symbol rows joined via `brain_symbol.file_id`
plus file-level rows resolved from the row id path; contract closes at 147,947.

| # | criterion | verdict | measured (2026-12-15) |
|---|---|---|---|
| 1 | **no unknown** | **PASS** | GAP = 5,609 = 5,045 symbol + 564 file. Of the 5,045 symbol GAP rows, **0 name any project symbol** (by name, qualified name, or leaf). The 14,886 refused rows carry the tiered disposition (see §3.1). |
| 2 | **no unexplained** | **PASS** | contract closes: `147,947 = 92,665 resolved + 25,070 external + 24,603 by_design + 5,609 GAP` (symbol half: 144,288 = 89,988 + 25,070 + 24,185 + 5,045; file half: 3,659 = 2,677 + 0 + 418 + 564). |
| 3 | **no ambiguous** | **PASS** | basis histogram: `i13-ranked` 25,299 · `r2-bare-name-same-file` 18,422 · `contains-structural` 16,116 · `r2-bare-name` 13,654. |
| 4 | **no absent** | **PASS** | 0 dangling targets (left join `brain_relationship → brain_symbol` over every bound row). |
| 5 | **both directions** | **PASS** | production→test resolved = **0** symbol-scoped (source language kotlin, `sf.is_test_file=0`, target `tf.is_test_file=1`) and **0** file-scoped (both ends classified). See §4 for the 5 rows. |
| 6 | **all kinds implemented** | **PASS** | 11 kinds emitted; zero-kind `mixes_in` has a named rung that fires (`by`-delegation → `implements`, 15 of 280 `implements` rows from a `by` line). |
| 7 | **resolved correctly** | **PASS** | reflexive `contains` 0 · cross-file `contains` 0 · bound `overrides` 0 · `decorates`→non-annotation 0. |
| 8 | **no regex** | **PASS** | 0 live regex uses in `src/ast/real-kotlin-analyzer.ts` (`.test(`/`.match(`/`.exec(`/`new RegExp`, comments excluded). |
| 9 | **perf** | **PASS (kotlin scope)** | 1,052 `.kt` files; 0 Kotlin parse errors/timeouts (the 2 timeouts are javascript and json under `docs/api/scripts/`). 5,805 of 5,807 discovered files written. |
| 10 | **coverage stated** | **PASS** | **RAW 62.63%** (92,665 / 147,947) · **NET 75.41%** (92,665 / 122,877 internal). Both stated, RAW first. |

**Measured score: 10 PASS, 0 FAIL.** But see §6: the store-level status word is `partial`.

### 3.1 Refusal population today (denominator = 14,886 rows with `refused-non-code-target-language`)

Re-derived on today's store with `validation/kotlin-lane/classify_ambiguous.py` (the earlier
denominator was 16,966 before the rebind bound 2,080 rows):

| tier | rows | share |
|---|---:|---:|
| D2 overload — several overloads share one imported `qualified_name`, arity not recorded | 1,663 | 11.2% |
| D3 package-settles but candidate is a MEMBER (not top-level) — refused by the pass | 2 | 0.01% |
| E1 import path names no Kotlin symbol | 195 | 1.3% |
| E2 no Kotlin declaration at all (library/stdlib) | 91 | 0.6% |
| U1 ≥2 package-visible candidates | 1,526 | 10.3% |
| U2 no candidate visible without an import | 11,409 | 76.6% |
| **total** | **14,886** | **100%** |

D1 (named-import settles, 613) and D3 (package reachability settles, 1,467) are now **rebound**, not
refused — 2,080 rows — and the 1,663 overload set was measured at 2.0% arity-decidable (34 rows) and
correctly not built. The U1/U2 tiers are the "unresolvable without type inference" class: R1 is 96.4%
locals (the store holds no receiver type).

---

## 4. The criterion-5 contradiction, settled

**FINAL (2026-12-12)** measured, on the **pre-annotation-kind store**, 5 rows where a Kotlin
**production** source had a `decorates` edge **resolved to a TEST declaration**:

| source | target | target `symbol_type` |
|---|---|---|
| `ExposedAutoConfiguration` (boot3, boot4) | `Role` | constructor |
| `exposedSpringTransactionAttributeSource` (boot3, boot4) | `Role` | constructor |
| `UserServiceImpl` | `Service` | class |

At that time the store had 0 `annotation` symbols (`annotation class` was stored as `class`), so the
decorates guard could not fire; the rows were **bound** (`target_symbol_id` NOT NULL) and FINAL
correctly reported **FAIL — 5 rows**.

**Today (2026-12-15)**, the same five rows exist and are **refused, not bound**, policy
`refused-kotlin-decorates-non-annotation-target`, `target_symbol_id` IS NULL:

```
src                                     tgt       refusedTargetKind   bound
ExposedAutoConfiguration                Role      constructor         0
ExposedAutoConfiguration                Role      constructor         0
exposedSpringTransactionAttributeSource Role      constructor         0
exposedSpringTransactionAttributeSource Role      constructor         0
UserServiceImpl                         Service   class               0
```

The `annotation` kind mapping (5 symbols: ExperimentalR2dbcDaoApi, ExperimentalDatabaseMigrationApi,
ExperimentalKeywordApi, InternalApi, TestMavenProjectDsl) and the decorates guard reached the store in
the **2026-12-13 rebuild**, and the guard refused **57 of 164** resolved decorates rows, keeping
**107** annotation-targeted ones. So R4's measurement **0 production→test bound** is correct *today*;
FINAL's 5 were correct *then*.

### The two populations, with the queries

```sql
-- QUERY B (today's criterion-5 test; R4's definition): bound prod->test, any kind, kotlin source
SELECT COUNT(*) FROM brain_relationship r
  JOIN brain_symbol ss ON ss.id=r.source_symbol_id
  JOIN brain_file  sf ON sf.id=ss.file_id
  JOIN brain_symbol ts ON ts.id=r.target_symbol_id
  JOIN brain_file  tf ON tf.id=ts.file_id
 WHERE sf.language='kotlin' AND sf.is_test_file=0 AND tf.is_test_file=1;
-- => 0

-- QUERY A (the five FINAL rows today): same rows, now with NULL target + refused policy
SELECT ss.name, r.target_external, json_extract(r.metadata,'$.refusedTargetKind'), r.target_symbol_id IS NOT NULL
  FROM brain_relationship r
  JOIN brain_symbol ss ON ss.id=r.source_symbol_id
  JOIN brain_file  sf ON sf.id=ss.file_id
 WHERE sf.language='kotlin' AND r.relationship_type='decorates'
   AND sf.is_test_file=0
   AND json_extract(r.metadata,'$.bindingPolicy')='refused-kotlin-decorates-non-annotation-target';
-- => the 5 rows above, bound = 0
```

**Which is right today: R4 (0).** FINAL's 5 was the state before the guard; it is superseded.

The other half of the criterion-5 history — the 653 "file-scoped production→test" count — was a
**harness defect** (the file-scoped half classified only the target; all 653 were test→test). Fixed;
re-run 0. Nothing about the store.

---

## 5. "status complete" across every Kotlin store and copy on disk

The claim in R4's header was never true of the recorded store. It **was** true of the previous
(2026-12-12) build, whose copies survive:

| path | size | status | time_updated | rels | note |
|---|---:|---|---|---:|---|
| `.tmp-un3/kotlin/projects/a2e32d4e…/brain.db` | 5.13 GB | **partial** | 2026-12-13 17:28:24Z | 485,360 | **the recorded store; the fleet instrument's `STORES.kotlin`** (`script/m14/axis-b-type-coverage.ts:101`); 5 annotation symbols, 2,080 rebound; today's 10 criteria |
| `.tmp-un8/kotlin/projects/a2e32d4e…/brain.db` | 5.07 MB | *(no status row)* | — | 1,434 | early stub (898 symbols), 2026-12-10; not the store |
| `.tmp-kverify/data/projects/a2e32d4e…/brain.db` | 2.36 GB | partial | 2026-12-10 12:18:10Z | 485,361 | an older verification copy (2026-12-10); not current |
| `.tmp-kotlin-lane/all-guards.db` | 710 MB | **complete** | 2026-12-12 05:52:53Z | 152,869 | copy of the Dec-12 build at the time it WAS complete (R3's store) |
| `.tmp-kotlin-lane/projected.db` | 710 MB | **complete** | 2026-12-12 05:52:53Z | 152,869 | same Dec-12 build, kind-mapped simulation |
| `.tmp-kotlin-lane/pre-rebind-backup.db` | 5.13 GB | partial | 2026-12-13 17:28:24Z | 485,360 | backup taken before the rebind was applied (live store snapshot) |
| `.tmp-kotlin-lane/gap.db` | 29.5 MB | *(no status)* | — | — | scratch file, not a store (no `brain_relationship` table) |

So the sentence "status complete" is true of the **2026-12-12** build (now only copies) and false of
the **recorded** store since 2026-12-13 12:28 EST. R4 carried the header forward from R3.

**Which path should the registry name?** The registry's `_storePaths` note says it carries no per-entry
path; the map is `script/m14/axis-b-type-coverage.ts` `STORES`, and its `kotlin` entry at line 101 is
`.tmp-un3/kotlin/projects/a2e32d4e…/brain.db` — the current, `partial` store. **That is the right
path to name.** (The registry numerically still shows `resolved: 96,121` and `coverage: 0.829` from an
older measurement; today's live values are 92,665 / NET 75.41% / RAW 62.63% — the registry's numeric
fields need a refresh, which is the Lead's file to edit, not mine.)

---

## 6. Can kotlin be called 10/10 on its recorded store today? Honest answer

**No — not as the store stands.** Two distinct statements must be kept apart:

- **Measured criteria: 10 of 10 PASS** on the recorded store (the table in §3; contract closes; 0
  dangling; 0 production→test; all impossibility tests 0).
- **Recorded store status: `partial`** — with 14 errors: 2 non-Kotlin parse timeouts
  (`docs/api/scripts/main.js`, `pages.json`) and 12 post-processing phase failures from the dist-rebuild
  incident. A store whose own status says `partial` cannot honestly be labelled CERTIFIED/QUOTABLE: the
  status word is the index's own claim about completeness, and by the campaign's own rule
  (`INDEX_STATUS_PARTIAL`) every count describes only the part written. The Lead's registry already
  reflects this: `storeStatus: partial`, `state: RECORDED-NOT-QUOTABLE`, `decisionState: NOT-DONE`.

### What is required to make it 10/10 on the record

1. **A full `bb index` re-run** (not `--post`) under the mutex, with `BB_EMBEDDING_DISABLED=1`, so the
   parse path's final status writer executes. `--post` provably cannot promote the status (0
   `updateIndexStatus` calls inside `runPostProcessing`).
2. **The final status writer sets `complete` only if** `(stats.summary?.missingAfterRecovery ?? 0) > 0`
   is false **and** no post-processing phase has `outcome === "failed"`
   (`src/ast/parallel-indexer.ts` ~12082). The 2 files that timed out are still absent from
   `brain_file` (`main.js` 0 rows, `pages.json` 0 rows); if they time out again the status stays
   `partial`. Two ways out: (a) run with the original scope `--exclude 'docs/**'` (the 2026-12-12
   complete build used it; the round-5 command omitted it and pulled in 4,550 HTML + the docs/api
   scripts), or (b) have them parse successfully.
   **SCOPE CAVEAT:** (a) would return the store to the 2026-12-12 narrow baseline (1,215 files) and
   the 147,947-edge / 75.41% NET row measured here would no longer describe it — the ladder would
   have to be re-measured for the narrow store and the registry re-baselined. Option (b) keeps the
   current wide scope and its measured row.
3. Then re-measure the ten criteria and let the Lead update `axis-b-registry.json` (numeric fields
   `resolved`/`coverage` refreshed to 92,665 / 75.41% NET / 62.63% RAW, `storeStatus: complete`,
   `decisionState: CERTIFIED`).

Until (1)–(3), the correct verdict is: **ten criteria measured PASS, store status `partial`, not
certified on the record** — exactly what the registry says.

---

## 7. Scope of this reconciliation

Read-only only: no `bb index`, no `--post`, no DB write, no `docs/index-integrity/` edit. The only file
written is this page (`validation/kotlin-lane/KOTLIN-CERTIFICATION-RECONCILIATION.md`). All numbers above
were measured on the quiescent store (no `.index.lock`, WAL 0 bytes and stable across a stat pair) with
`sqlite3 "file:…?mode=ro"` and the existing lane instruments (`verify_kotlin_ladder.py`,
`acceptance.py`).
