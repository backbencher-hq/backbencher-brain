# JAVA — CERTIFICATION RECONCILIATION: WHAT THE LIVE STORE SAYS ABOUT THE 17, CRITERION 2, AND THE TEN CRITERIA

Reconciliation only — **no store was written** (read-only throughout: every SQL below runs
`file:$DB?mode=ro`; no `bb_index`, no `bb_edit`, no WAL writer, no lock). The one copy that was
written was `.tmp-java-lane/recon/copy.db` (a byte copy of the shipped store), used for the backfill
validation in §3 and **deleted after** that validation.

Store: `.tmp-java-lane/bb-ship/projects/4b7814a78b4e58e9ba73b03da7f0eec7f460d866/brain.db`
(guava corpus, project id `4b7814a78b4e58e9ba73b03da7f0eec7f460d866`).
Store facts as measured: 3,309 files · 96,687 symbols · 807,197 relationships · status `complete` ·
`indexing_errors` `[]` · DB mtime 2026-12-14 21:40:21 EST, 2,971,828,224 bytes · WAL 0 · no
`.index.lock`.

The page answers the four questions in the brief: §1 the 17 GAP rows against the DB; §2 criterion 2
and the safe-backfill question; §3 the backfill assessment (copy-only); §4 the ten criteria; §5 the
discrepancy list; §6 method and receipts.

---

## 1. THE 17 GAP ROWS, VERIFIED ON THE LIVE STORE

GAP means exactly `gapSql()` from `src/ast/binding-policy-taxonomy.ts`:
`target_symbol_id IS NULL AND metadata.bindingPolicy IS NULL AND metadata.isExternalTarget IS NULL AND
metadata.externalReason IS NULL`.

**Counted live: Java-scoped GAP = 17** — 7 symbol-scoped + 10 file-level. The full Java ladder closes
independently:

```
804,824 edges = 302,072 resolved + 280,926 external + 221,809 by_design + 17 GAP
  761,976 symbol = 281,752 + 258,514 + 221,703 + 7
   42,848 file   =  20,320 +  22,412 +     106 + 10
```

Store-wide GAP is **121**, not 17: bash 87 · file-level 16 (10 Java + 6 `build.gradle.kts`) · kotlin 9
· Java symbol 7 · xml 2 (`pom.xml:configuration:605:arguments:contains:607`,
`android/pom.xml:configuration:632:arguments:contains:634`). The Java census 7 + 10 = 17 is exact.

### 1.1 The 17 rows, by exact node id and metadata

| # | node (project prefix stripped) | kind | scope | target | `bindingPolicy` | `reasonCode` |
|---|---|---|---|---|---:|---:|
| 1 | `guava-tests/.../TestThread.java:Request:281:arguments:contains:283` | contains | symbol | `arguments` | NULL | NULL |
| 2 | `android/guava-tests/.../TestThread.java:Request:281:arguments:contains:283` | contains | symbol | `arguments` | NULL | NULL |
| 3 | `guava-testlib/test/.../NullPointerTesterTest.java:DefaultValueChecker:984:arguments:contains:986` | contains | symbol | `arguments` | NULL | NULL |
| 4 | `guava-tests/.../TestThread.java:getMethod:230:arguments:uses:236` | uses | symbol | `arguments` | NULL | NULL |
| 5 | `android/guava-tests/.../TestThread.java:getMethod:230:arguments:uses:236` | uses | symbol | `arguments` | NULL | NULL |
| 6 | `guava-tests/.../TestThread.java:run:247:arguments:uses:254` | uses | symbol | `arguments` | NULL | NULL |
| 7 | `android/guava-tests/.../TestThread.java:run:247:arguments:uses:254` | uses | symbol | `arguments` | NULL | NULL |
| 8 | `guava-testlib/src/com/google/common/collect/testing/package-info.java:com.google.errorprone.annotations.CheckReturnValue:references:1` | references | file | `…CheckReturnValue` | NULL | NULL |
| 9 | `…/collect/testing/features/package-info.java:…CheckReturnValue:references:1` | references | file | `…CheckReturnValue` | NULL | NULL |
| 10 | `…/collect/testing/google/package-info.java:…CheckReturnValue:references:1` | references | file | `…CheckReturnValue` | NULL | NULL |
| 11 | `…/collect/testing/suites/package-info.java:…CheckReturnValue:references:1` | references | file | `…CheckReturnValue` | NULL | NULL |
| 12 | `…/collect/testing/testers/package-info.java:…CheckReturnValue:references:1` | references | file | `…CheckReturnValue` | NULL | NULL |
| 13–16 | the same four non-`suites` files under `android/` | references | file | `…CheckReturnValue` | NULL | NULL |
| 17 | `guava-testlib/src/module-info.java:junit:imports:19:channel:file-level` | imports | file | `junit` | NULL | `module_directive` |

**Exactly one of the 17 carries a disposition field of any kind**: the `junit` row (#17), `reasonCode =
module_directive`. The other 16 carry none of `bindingPolicy`, `isExternalTarget`, `externalReason`,
`bindingBasis`, `localBinding`, `externalProof`, `externalProvenance`, `reasonCode`.

The per-row metadata keysets (none of the disposition fields in any of them):
- the 3 `contains` rows: `isContained, evidenceClass, layerFlow, isTestCode, inputVersions, inferredAt`
- the 4 `uses` rows: for the 2 `getMethod` rows `isArrayAccess, evidenceClass, layerFlow, isTestCode,
  role, inputVersions, inferredAt`; for the 2 `run` rows `isFieldAccess, owner, ownerEvidence, role,
  evidenceClass, layerFlow, isTestCode, inputVersions, inferredAt` (i.e. `isFieldAccess=1`, the owner
  is `Request`)
- the 9 errorprone rows: `relationshipType, isAnnotation, annotatedKind, evidenceClass`
- the `junit` row: `relationshipType, isModuleDirective, isJavaModuleDirective, moduleName,
  isModuleRequires, isStatic, isTransitive, fileLevel, reasonCode, evidenceClass, scopeName`

**Of the 17 GAP rows, only the `junit` row carries `reasonCode`.** Measured precisely: Java-scoped
rows with `reasonCode` = 143,263 (5,596 resolved + 137,667 unresolved), but **137,659 of the 137,667
unresolved rows have a `bindingPolicy` set** and never enter GAP; **exactly 1 of the 17 GAP rows**
carries `reasonCode` (the `junit` row, `module_directive`). Store-wide GAP-with-reasonCode = 4 (1
`module_directive` + 3 `declared-import-path`, all outside Java's 17).

### 1.2 The composition — and where the certification page's §3 itemisation is wrong

The certification page (`JAVA-FINAL-CERTIFICATION.md:44-53`) itemises the 17 as 9 + 4 + 3 + 1 and
gets the **counts and targets right** (9 + 4 + 3 + 1 = 17, distinct targets 3). **The description of
rows 2 and 3 is wrong.**

| cert §3 item | rows | cert description | what the DB and source say |
|---|---:|---|---|
| 1 | 9 | `CheckReturnValue` annotations, no import evidence | **correct** — files are 2 lines, fully-qualified annotation, 0 `brain_import` rows |
| 2 | 4 | "a **varargs parameter** (`getMethod(String methodName, Object... arguments)`)" | true only for the **2** `uses` rows on `TestThread.getMethod:230` (lines 236); the other 2 `uses` rows on `TestThread.run:247:254` are the **field `Request.arguments`** (`isFieldAccess=1`, owner `Request`) |
| 3 | 3 | "the same varargs parameter on the container edge" | true for **0 of 3**: `TestThread.Request` (×2 copies) is the **field** `final Object[] arguments;` at line 283; `NullPointerTesterTest.DefaultValueChecker` (×1) is the **field** `private final Map<Integer,Object> arguments = …` at line 986 |
| 4 | 1 | a JPMS module name | **correct** — `module-info.java:19`, reasonCode `module_directive` |

So: **5 of the 7 `arguments` rows are field declarations, 2 are a varargs parameter.** The cert's table
says all 7 are "a varargs parameter". The row-2/3 description was written from the `getMethod`
signature and never checked against the other rows. A prompt `0 symbols named arguments` store-wide (any
language) and the Java `symbol_type` vocabulary containing no `parameter` confirm there is no
parameter symbol for these rows to name — and the 5 field declarations are absent from the symbol table
because the store predates fix `03b089d37`, whose artifact regex dropped them at store time.

The **9 errorprone rows** are genuinely unclosable by the import path: all nine `package-info.java`
files are 2 lines carrying a fully-qualified `@com.google.errorprone.annotations.CheckReturnValue` with
no `import` clause (0 `brain_import` rows). Extraction demonstrably works on `package-info.java` — the
26-line contrast case `guava-testlib/src/com/google/common/testing/package-info.java` has annotation
rows already declared external (`isExternalTarget=1`, `externalReason` `project-scope-bare-name` /
`java-import-path-outside-project`) — so the reason the 9 sit in GAP is the **kind list**:
`java-external-declaration.ts` claims an external target only when `metadata.relationshipType` is in
`IMPORT_KINDS`, and `annotation` is not in that set. Widening that list is a shared-pass change over
57,301 annotation rows, a different piece of work; the 9 are a named analyzer-adjacent item
(`JAVA-ERRORPRONE-9-ROWS.md`), not a policy write.

The **`junit` row** is the one row with a defensible policy: its paired sibling row
(`module_requires_mention`, same file `module-info.java:19`, same target `junit`) is already
`isExternalTarget=1` / `externalReason=project-scope-bare-name`. It is left in GAP only because the
certification chose not to write it (§4 of the cert), not because it cannot be.

**Verdict Q1:** the DB agrees with the certification page on composition (9 + 4 + 3 + 1 = 17), on the 3
distinct targets, and on every node id; it **contradicts the itemisation's row-2/3 prose**: 5 of 7
`arguments` rows are fields, not the varargs parameter. No row carries `bindingPolicy`, and only the
`junit` row carries `reasonCode`.

---

## 2. CRITERION 2: WHICH READING SHOULD THE CAMPAIGN ADOPT

The criterion text (`docs/index-integrity/GOAL-STATE.md:12`):

> **2. NO UNEXPLAINED** — every unresolved row carries a `bindingPolicy` with a committed module

Read literally it is a **per-row predicate** over every unresolved row; a row either carries a
`bindingPolicy` or it fails. The campaign's alternative **class-level** reading is "the contract closes
and every GAP row is itemised/attributed".

### 2.1 What the live store says about the two readings

- **Literal per-row reading — C2 FAILS.** Java-scoped unresolved rows: 502,752. Of those, 258,677
  carry a `bindingPolicy` and 244,075 do not; the 17 GAP rows are a subset of the latter, and **0 of 17
  carry `bindingPolicy`** (1 of 17 carries `reasonCode`). Java therefore fails the literal C2 on 17
  rows.
- **Class-level reading — C2 PASSES.** The contract closes three ways (total, symbol, file) and the 17
  are fully itemised with their causes. This is the reading under which the certification page records
  Java PASS.

### 2.2 What the other lanes and GOAL-STATE say

`docs/index-integrity/GOAL-STATE.md:2359-2372` measured this on 2026-12-15 across the eight prior
certified stores: **0 GAP rows carry `metadata.bindingPolicy` in any store** (typescript 0/2,678;
java 0/7; kotlin 0/5,045; go 0/7,368; csharp 0/1,930; elixir 0/79; r 0/2,344; swift GAP 0). GAP rows do
carry `reasonCode` in some stores (go 7,362/7,368; elixir 79/79; r 2,327/2,344; kotlin 192/5,045). The
page's prose says "0 in typescript/java/csharp" — inaccurate for java (its own table says java is
1/10 file, and the live store confirms the `junit` row carries `module_directive`). The substantive
finding stands: **no store has a single GAP row with `bindingPolicy`.**

Two lane precedents have already faced the same choice:

- **C#** (`validation/csharp-lane/CSHARP-CERTIFICATION-RECONCILIATION.md:108,127`): "PASS on the
  class-level reading; FAIL on the literal per-row reading … *the same reading under which java is
  recorded PASS and r is recorded FAIL*". C# concludes "on the class-level reading, 7 of 10; on the
  literal one, C# is not 10/10."
- **R** (`validation/r-lane/R-CAVEATS-RESOLVED.md:148`, `R-DONE-DECISION.md:21`,
  `R-GAP-DISPOSITION.md:99`): strict FAIL recorded; its GAP rows carry `reasonCode`, and its backfill was
  a pure metadata pass (no bindingPolicy flatten, `target_symbol_id` NULL, `layerFlow` written,
  `reasonCode` set).

### 2.3 Recommendation: adopt the STRICT PER-ROW reading

**The campaign should adopt the strict per-row reading, and Java should not be recorded as 10/10 until
it is honoured.** Three reasons, in order of weight:

1. **It is what the criterion says.** "every unresolved row carries a `bindingPolicy` with a committed
   module" is a per-row quantifier. A class-level reading silently substitutes a different criterion.
2. **It is mechanically checkable and class-level is not.** `bindingPolicy IS NULL` on a GAP row is a
   boolean per row; "itemised" is a judgement about a prose table, and the Java table has already been
   shown wrong about 5 of 7 rows in one cell (§1.2). A criterion whose evidence can be prose is a
   criterion that hides its own defects.
3. **Class-level hides exactly the rows the campaign is about.** 16 of 17 GAP rows carry no disposition
   field at all. The campaign's own standard is that a "certified" language with a *measured,
   fully-attributed* remainder is finished. A remainder in which **16 of 17 rows have no attribution
   field whatsoever** is not that.

**The honest verdict for the record: Java is NOT 10/10 under the stated criterion.** It is 10/10 only
under an unstated class-level reading, which the C# and R lanes have already recorded as a separate
reading. Under the strict reading C1 fails on 16 of 17 rows (no named disposition) and C2 fails on
17 of 17 (no `bindingPolicy`).

### 2.4 The owner's options (this page makes no write; the decision is the owner's)

- **(a) Amend criterion 2** to name the actual field(s): a `bindingPolicy` **or** a named
  `reasonCode`/disposition, and commit a reason-code catalog. Then a reasonCode backfill (§3) closes
  C1 and C2 for Java without fabricating a policy. **Recommend this.**
- **(b) Supply the missing `bindingPolicy` proof** for the 17. Not available: the only candidate policy
  for the 7 `arguments` rows is `terminal-local-binding`, which requires `metadata.localBinding = 1`
  and all 17 are NULL — writing it would fabricate a proof the store does not hold. **Reject.**
- **(c) Record Java honestly at class-level PASS / strict FAIL** and carry it as a caveated 10/10, as
  C# has done. Acceptable only if the class-level reading is made explicit in the criterion.
- The `errorprone` 9 need neither: they are a kind-list/analyzer-adjacent item and closing them is a
  future pass over all annotation rows (57,301), not a metadata write.

---

## 3. THE SAFE PURE-METADATA BACKFILL — VALIDATED ON A COPY ONLY, NOT EXECUTED ON THE LIVE STORE

**Question: can a safe, pure metadata backfill put `reasonCode`/`bindingPolicy` on the 17 from the
certification's itemisation?**

**Answer: a `reasonCode`-only backfill is pure metadata, bucket-safe, and provable on the itemisation;
a `bindingPolicy` backfill is NOT safely derivable from the itemisation and must not be written.**

### 3.1 `reasonCode`-only — safe and bucket-safe

The bucket predicates read `bindingPolicy`, `isExternalTarget`, `externalReason` — never `reasonCode`
(`byDesignPolicySql()` in `src/ast/binding-policy-taxonomy.ts` reads `bindingPolicy`; the census in
`script/m14/axis-b-type-coverage.ts:397` ignores `reasonCode`). So a `reasonCode`-only write cannot
move any row between `resolved` / `external` / `by_design` / `GAP`; it only gives each of the 16
disposition-less rows a name. It is a pure metadata write with **zero resolution effect**.

The 16 codes are **proposed new strings**, not in the live vocabulary (the live store-wide vocabulary
contains e.g. `java-anonymous-class-container`, `module_directive`, `package_private_top_level_type`,
`first-parent-guess`, `exact-in-file`, `implicit-java-lang-object`, but none of the 16 below). They must
be **registered in a committed catalog** before being written — that is the "committed module" half of
criterion 2.

### 3.2 Validation on the copy (`.tmp-java-lane/recon/copy.db`; the only thing written)

A single transaction of 16 `json_set` UPDATEs, one per disposition-less row, leaving `junit` (already
`module_directive`) untouched:

| rows | code |
|---:|---|
| 9 | `package-info-fully-qualified-annotation-kind-outside-import-kinds` |
| 5 | `target-field-declaration-not-indexed-by-this-store` |
| 2 | `target-names-a-parameter-with-no-published-declaration` |

Measured after the 16 UPDATEs (on the copy, `read-only` afterwards):

- store-wide GAP-with-`reasonCode`: 4 → **20**; Java-scoped GAP-with-`reasonCode`: 1 → **17/17**.
- the Java ladder is **unchanged**: 804,824 = 302,072 resolved + 280,926 external + 221,809 by_design +
  17 GAP; refused-policy rows unchanged at 158,125; no resolution moved.
- `PRAGMA quick_check` → **ok**. The copy is deleted after recording these results; nothing was written
  to the live store.

### 3.3 `bindingPolicy` — NOT safely derivable; do not write

- **7 `arguments` rows**: the only taxonomy policy available is `terminal-local-binding`, whose writer
  requires `metadata.localBinding = 1`; all 7 are NULL. Writing it would be a fabricated claim, and it
  is not what the certification's itemisation actually asserts (the itemisation is a human reading of
  the source, not a store proof).
- **5 field rows** (`TestThread.Request`, `NullPointerTesterTest.DefaultValueChecker`): they are
  declarations whose symbols are missing from this store, so the predicate the taxonomy would test
  cannot be satisfied at all; a policy write would also move 5 rows from GAP into `by_design` on a
  basis the store cannot verify.
- **9 errorprone rows**: no policy in the taxonomy expresses "annotation kind excluded from
  `IMPORT_KINDS`"; `by_design-import-names-a-library-wildcard` does not fit a fully-qualified
  annotation.
- **`junit` row**: the one defensible policy (`declared-external`, sibling precedent) — but the
  certification's §4 recommendation is to write 0 and leave the 17 named; this reconciliation does
  not re-open that.

**Conclusion Q2–Q3:** criterion 2 is honest for Java **only under the class-level reading**, and it is
not honest against the criterion's literal words. A `reasonCode`-only backfill is safe, provable and
recommended **if and only if** the owner amends criterion 2 to name `reasonCode`/disposition (option
(a)) and commits the catalog; a `bindingPolicy` backfill is not derivable from the itemisation and
should not be written. Nothing was written to the live store; the copy has been deleted.

---

## 4. THE TEN CRITERIA AGAINST THE LIVE STORE

Measured by re-running `.tmp-java-lane/owner/ten-criteria.ts` on the shipped store on 2026-12-15
(exit 0; full JSON captured). Where a criterion is not emitted by that instrument, the row names the
instrument that did measure it and states its scope.

| # | criterion | class-level verdict | strict per-row verdict | evidence on the live store |
|---|---|---|---|---|
| 1 | NO UNKNOWN | PASS | **FAIL** | GAP = 17 with **3 distinct targets**; 0 match a project symbol by name, qualified name or leaf (`[ten-criteria-json] c1`). Literally, "GAP zero or every remaining row carries a named disposition": 16/17 have **no** disposition field of any kind (only `junit` has `reasonCode`), so strict C1 fails on 16 rows. |
| 2 | NO UNEXPLAINED | PASS (contract closes) | **FAIL** | Contract closes 804,824 = 302,072 + 280,926 + 221,809 + 17 (total, symbol, file all close). Literally, **0 of 17** carry `bindingPolicy`. |
| 3 | NO AMBIGUOUS | PASS | PASS (caveat) | `metadata.ambiguous` = 0 and `bindingBasis LIKE '%ambiguous%'` = 0. Basis histogram over the 302,072 resolved rows: contains-structural 88,789 · structural-declared-both-ends 59,967 · r2-bare-name-same-file 52,372 · i13-ranked 50,870 · r1-qualified-name 37,642 · contains-eager 5,055 · static-receiver-type 3,997 · r3-suffix-global 2,154 · owner-member 893 · r3-suffix-own 212 · r2-bare-name 65 · declaring-type-unique-ancestor 45 · js-same-file-declaration 11 (sums 302,072). Caveat: **17 rows carry a stale `js-same-file-declaration` basis** (11 resolved with policy `rebound-js-same-file-declaration` + 6 refused with `refused-super-self-binding`); the store predates fixes `3ea3101db` / `03b089d37`. Bindings are correct; labels are stale. |
| 4 | NO ABSENT | PASS | PASS | **0** dangling `target_symbol_id` (whole-store and Java-scoped, left join to `brain_symbol`). |
| 5 | BOTH DIRECTIONS | PASS | PASS | `core→test` rows = **50**, of which **RESOLVED = 0**. |
| 6 | ALL KINDS | PASS | PASS (with rungs) | **10/10 kinds implemented**: references 276,440 · calls 270,663 · contains 99,383 · imports 78,932 · uses 28,551 · instantiates 21,262 · overrides 20,180 · extends 4,280 · exports 3,194 · implements 1,939. 4 ruled (`JAVA-D1` ontological `decorates`; `D2–D4` grammar absence); `coverage-block-gate.ts`: 10/10 implemented, 4 exclusions, 0 problems. |
| 7 | RESOLVED CORRECTLY | **FAIL / UNPROVEN** | **FAIL** | See §4.1–4.4. The shipped store carries the **pre-guard** state: the documented wrong rate is **44.02% on 8,266 compared at 4.40% coverage** (3,639 wrong), not the 26.27% post-guard figure; 4 known-wrong `jimfs.Feature` rows are resolved; the source checker's falsifier has **no CONTROL-OPEN arm**; and three structural target-kind faults were found that the certificate's C7 cites as empty (0 `this`-cross-class, 0 `super`-self, 0 override-self) but which are **not reproduced**. |
| 8 | NO REGEX | PASS | PASS | 0 live pattern uses in the shipped Java modules; the only regex is path normalisation `.replace(/\\/g, "/")` at `src/ast/java-external-declaration.ts:181`. |
| 9 | BEST PERF | **PASS on completion; PARTIAL evidence** | **PARTIAL** | 3,309/3,309 files, 0 errors, 0 timeouts, 7 workers, noop false. `performance_stats.runs[0]`: totalWallMs **4,566,797** (1h16m6.8s); parseMs 1,370,973; dbFlushMs 853,865; postProcessingMs 3,176,006. The page quotes 1h16m18s (4,578,000 ms). No before/after regression comparison is recorded — only the one run. |
| 10 | COVERAGE STATED | PASS | PASS | RAW and NET, both scopes, with denominators: TOTAL NET 302,072/523,898 = **57.7%**, RAW 302,072/804,824 = **37.5%**; symbol NET 56.0% / RAW 37.0%; file NET 99.4% / RAW 47.4%. External share 34.9% (280,926/804,824). |

**Final answer:** **No — Java is not honestly 10/10 as recorded.** Under the criterion's literal
per-row wording it fails **C1** (16/17 rows have no named disposition) and **C2** (0/17 carry
`bindingPolicy`), and it fails **C7** on independent evidence (§4.4). It is 10/10 only under an
unstated class-level reading of criterion 2, which the C# and R lanes have already had to name as a
separate reading, and even that reading does not rescue C7.

### 4.1 Criterion 7 — oracle wrong rate and coverage on this store

The shipped `bb-ship` store was indexed **before** the untyped-receiver guard existed. Evidence:

- `src/ast/java-untyped-receiver-refusal.ts` was added at commit `77054db63` (2026-12-10 01:11:01
  EST) and wired at `9ad9ca2ca` (01:18:41 EST) — **after** the recorded run ended (2026-12-09 19:40:53
  EST).
- Live store: `refused-java-untyped-receiver-member` = **0**, and `metadata LIKE
  '%untyped-receiver%'` = **0**. The guard is absent from the designated store.
- The guard's 3,662 refusals live in other stores only: `.tmp-jverify` (status complete, java-symbol
  resolved 278,369, untyped 3,662) and `.tmp-java-lane/jd2/vg.db` (java-symbol 278,369, untyped
  3,662). `FIX-C1-UNTYPED-RECEIVER.md:34,80,127,154` and `JAVA-SOURCE-POPULATION.md:120-131` attribute
  the 3,662 to the shipped pipeline; the live store contradicts that attribution.

Consequently the documented wrong rate for **this store** is the pre-guard figure:

```
o_before (pre-guard):  resolved 282,031 · compared 8,266 · ok 4,627 · wrong 3,639
                       wrong_rate = 3,639 / (4,627 + 3,639) = 44.02%
                       coverage   = 8,266 / 187,912 comparable = 4.40%
o_after  (post-guard, copy only): resolved 278,369 · compared 6,240 · ok 4,601 · wrong 1,639
                       wrong_rate = 1,639 / (4,601 + 1,639) = 26.27%   (not this store)
paired.json: both 6,240 · wrong→ok 0 · ok→wrong 0 · wrong/wrong 1,639 · ok/ok 4,601 ·
             removed wrong 2,000 · removed ok 26
```

The recorded contract is `195,222 externalProof rows ... 30,868 externalProvenance claims` (live
store: `externalProvenance = java-external-declaration` 30,868, 0 refuted), but the certification and
`JAVA-PREFIX-COLLISION-CLASSIFIED.md:149` quote "0 refuted of 23,387 claimed rows" — that base does
not reproduce on the store (30,868), and `PREFIX-COLLISION:159` quotes "Ten criteria re-audited after
the change: 10 PASS, 0 FAIL."

### 4.2 Criterion 7 — the source checker and its falsifier

Fresh run of `validation/java-lane/verify_java_source_population.py --db <store> --corpus .corpus2/guava`
on 2026-12-15:

| kind | examined | OK | WRONG | UNVERIFIABLE |
|---|---:|---:|---:|---:|
| contains | 93,846 | 85,194 | 0 | 8,652 |
| references | 83,877 | 83,876 | 1 | 0 |
| uses | 15,993 | 15,993 | 0 | 0 |
| imports | 8,490 | 8,490 | 0 | 0 |
| extends | 1,903 | 1,899 | 0 | 4 |
| implements | 523 | 523 | 0 | 0 |
| exports | 53 | 53 | 0 | 0 |
| **TOTAL** | **204,685** | **196,028** | **1** | **8,656** |

decided 196,029 · wrong rate **0.001%** (5.1e-6) · **UNVERIFIABLE 4.23%**. The single WRONG is a
**checker false positive**: `android/guava-tests/.../reflect/TypeTokenTest.java:184`
(`TypeToken<Interface1>.TypeSet types = …`), where the store binds `TypeSet` to the project's
`com.google.common.reflect.TypeToken.TypeSet` at `TypeToken.java:681` — the *correct* target
(`Interface1` is a private interface of the test class at `TypeTokenTest.java:557`, and the member
type is `TypeToken.TypeSet`). The checker's dot-access rule took the qualifier `Interface1` as naming
`android/guava-tests/test/com/google/common/eventbus/outside` and flagged the package difference.
So the **decided-row store wrong count in this checker is 0**, not 1 — but that is only the 7 source-
decidable kinds; the `calls`/`instantiates` targets it cannot see are the ones in §4.4.

Two limits that matter for criterion 7:

1. **The checker covers 7 source-decidable kinds, not `calls`/`instantiates`.** It cannot see binding
   errors in the two dominant edge types (calls 270,663; instantiates 21,262) — including the ones
   in §4.4.
2. **The falsifier has no CONTROL-OPEN arm.** `validation/java-lane/falsify_java_source_checker.py`
   has plant-target (300 planted: 149 caught, 150 unverifiable, 1 still-OK) and plant-text (300/300,
   0 false-pass) arms, but `grep -c CONTROL` = 0. Criterion 7 requires plant-target / plant-text /
   **control-open**; the third arm is missing.
3. **The checker's import branch accepts a leaf on the same line** and so misses the 4 known-wrong
   `Feature` rows (below).

### 4.3 Criterion 7 — the 4 known-wrong rows, still resolved

`MoreFilesTest.java:61` imports `com.google.common.jimfs.Feature` (line 31
`import com.google.common.jimfs.Feature;`), but four rows bind `com.google.common.jimfs.Feature` to
the project's `com.google.common.collect.testing.features.Feature`:

- `MoreFilesTest.java:com.google.common.jimfs.Feature:imports:31:channel:file-level` (×2 — android +
  non-android)
- `MoreFilesTest.java:MoreFilesTest:61:com.google.common.jimfs.Feature:imports:31`
- `MoreFilesTest.java:MoreFilesTest:61:com.google.common.jimfs.Feature:references:31`

The certification's §6 names these as visible and uncorrected, yet row 7 is recorded PASS. That is a
contradiction internal to the certification.

### 4.4 Criterion 7 — the recorded structural arms are not reproduced

The certification's C7 evidence is "0 `super`-self, 0 `this`-cross-class, 0 `override`-self; 0
refuted of 23,387 claims" (`JAVA-FINAL-CERTIFICATION.md:101`). Measured on the live store, **the
literal predicate for `this.` cross-class does not return zero**: 48 resolved Java `calls` rows have
`metadata.javaCallExpression LIKE 'this.%'` with the source owner and target owner both non-null and
**different**.

Note the legacy key: the pre-store scripts and docs predicate on `calleeExpression`, which matches
**0** rows in this store (store-wide `calleeExpression` = 0; `javaCallExpression` = 270,397), so any
predicate keyed on the old name returns a spurious zero. Under the store's own key the 48 break down
by relation of the target owner to the source owner:

- **1** forward ancestor (inherited member, legitimate);
- **2** enclosing-class (inner class accessing outer);
- **5** reverse-inheritance (source owner descends from target owner — `this` should name the
  abstract class itself, e.g. `Multisets.AbstractEntry.equals` → `ImmutableEntry.getCount/getElement`,
  `AbstractRangeSet.equals` → `TreeRangeSet.asRanges`);
- **40** unrelated (no inheritance or enclosure path between the two owners).

Several of the 40 are source-confirmed wrong, e.g.:

- `CycleDetectingLockFactoryTest.LockingThread.releaseLockAndFinish:457` — `this.join(10000);` bound
  to `com.google.common.primitives.UnsignedLongs.join` (`LockingThread extends Thread`, so `this.join`
  is `Thread.join`);
- `ServiceManagerTest.SnappyShutdownService.serviceName:671` — `this.getClass().getSimpleName()`
  bound to `ClassPath.ClassInfo.getSimpleName`;
- `AbstractImmutableSetTest:353` — `this.<String>builder()...build()` chain bound to
  `Interners.InternerBuilder.build`;
- `ImmutableSortedMultiset.descendingMultiset:345` — `this.isEmpty()` bound to
  `AbstractRangeSet.isEmpty`;
- `MinimalSet.equals:75` — `this.containsAll(that)` bound to
  `ForwardingImmutableCollection.containsAll`;
- `ImmutableDoubleArray.equals:590` — `this.get(i)` bound to the nested `AsList.get` rather than
  the enclosing `ImmutableDoubleArray.get` (line 384).

This does **not** say all 48 are wrong — 8 are explained by inheritance or enclosure — but it says the
recorded "0 `this.`-cross-class" is not reproduced under the literal predicate, the original predicate
definition was not found in any committed script, and the legacy-key explanation makes a spurious zero
likely. The committed instrument `.tmp-java-lane/owner/ten-criteria.ts` emits **only**
`C7 override rows bound to their own source: 0`; it computes **neither** super-self **nor**
this-cross-class. The certificate's broader C7 evidence is therefore not emitted by the committed
instrument.

**Three further target-kind faults, same class of unproven C7 claim:**

- **`extends` → `constructor`: 520 resolved rows.** `resolveOverrides`/same-file name binding
  (`r2-bare-name-same-file`) binds `extends Converter` to the **constructor** symbol
  `com.google.common.base.Converter.Converter` (line 158) instead of the class
  `com.google.common.base.Converter` (line 146) that exists in the same file (520/520 have a
  same-file class symbol of that name). Distinct sources 265, distinct targets 145.
- **`overrides` → `property` (field): 814 resolved rows.** Every one is same-file, source is a
  `method`, and the target is a **property** symbol (`AbstractIterator.next:78` → field
  `next` at line 43, etc.). `reasonCode`: exact-in-file 227, first-parent-guess 577,
  implicit-java-lang-object 10; `declaringType` project-name 630 / other 184. Every one has a
  same-named `method` in the same file, so the right target exists.
- **`super.` calls → field/property: 56 of 66** (`super.delegate` 46, `super.executor` 4, `super.map`
  4, `super.fromMap` 2) bind to a field rather than the method of the same name (`super.delegate()`
  in `SynchronizedCollection.delegate()` resolves to `SynchronizedObject.delegate` the **field** at
  line 84, not the `delegate()` **method** at line 92 of the same class). The remaining 10 are
  method-targeted. The record's "66 genuine super dispatch" is true at the owner level (0 same-owner
  rows), but the target *kind* is wrong for 56 of the 66.

These are structural target-kind errors in the same family as the known-wrong `Feature` rows. They are
reported here as **new findings from this reconciliation** — not previously itemised in the
certification — and they bear directly on C7.

**Verdict C7:** **FAIL / UNPROVEN.** Even setting the target-kind faults aside, the documented
wrong-rate is 44.02% on the shipped store (not 26.27%), the falsifier lacks a CONTROL-OPEN arm, the
checker does not cover `calls`/`instantiates`, and 4 known-wrong rows remain resolved.

---

## 5. DISCREPANCY LIST (page / commit / line / number / source)

1. **Criterion 2 recorded PASS without the reading stated.** `JAVA-FINAL-CERTIFICATION.md:90` records
   C2 PASS; the criterion says every unresolved row carries `bindingPolicy`; 0/17 do. The reading
   must be stated or C2 is a FAIL. (`GOAL-STATE.md:2359-2372`; `CSHARP-CERTIFICATION-RECONCILIATION.md:108`.)
2. **§3 itemisation misdescribes 5 of 7 `arguments` rows.** `JAVA-FINAL-CERTIFICATION.md:49-50` says
   "a varargs parameter" for rows 2 and 3; the DB shows 5 of 7 are fields (`isFieldAccess=1` or
   `contains` on a field declaration).
3. **Recorded "0 `this.`-cross-class" not reproduced.** Literal predicate → 48 owner-differing rows
   (40 unrelated) under `javaCallExpression`; 0 rows under the legacy `calleeExpression` key. The
   committed instrument emits no this-cross check at all.
4. **520 `extends` rows bind to a constructor; 814 `overrides` rows bind to a field; 56 `super.`
   calls bind to a field.** New findings; not in the certification; C7 cited as PASS.
5. **4 known-wrong `jimfs.Feature` rows remain resolved** while C7 is recorded PASS
   (`JAVA-FINAL-CERTIFICATION.md:101,112-118`).
6. **Untyped-receiver guard absent from the designated store.** 3,662 refusals are in
   `.tmp-jverify`/`jd2`, not `bb-ship`; `FIX-C1-UNTYPED-RECEIVER.md:34,80,127,154` and
   `JAVA-SOURCE-POPULATION.md:120-131` attribute the shipped pipeline. The shipped oracle is 44.02% /
   8,266 compared, not 26.27% / 6,240.
7. **Claims base 23,387 vs live 30,868.** `PREFIX-COLLISION:149` "0 refuted of 23,387 claimed rows";
   live `externalProvenance = java-external-declaration` is 30,868 (0 refuted).
8. **GOAL-STATE prose "0 in typescript/java/csharp" is inaccurate for Java** — its own table says
   1/10 file, and the live store confirms `junit` carries `module_directive` (`GOAL-STATE.md:2364-2365`).
9. **Stale js-* labels: 17 rows** (11 resolved + 6 refused) predate fixes `3ea3101db` / `03b089d37`.
10. **Errorprone page histogram mismatch.** `JAVA-ERRORPRONE-9-ROWS.md:119-120` quotes
    `59,965 / 45,626 / 22,586`; live is `59,967 / 50,870 / 37,642` (same resolved 302,072). The
    "policy-keyed and basis-keyed agree" conclusion holds, but the quoted numbers are stale.
11. **SHIPPED page status `partial` vs live `complete`.** `SHIPPED-PIPELINE-VERIFIED.md:14` says
    partial (4 post-phases failed on missing dist chunks); the live row is `complete`, errors `[]`.
    (The page also omits the untyped guard and 3,662.)
12. **Measurement bases must not be mixed.** `RECEIVER-TYPING-JOIN`/`TEN-CRITERIA` = pre-narrowing
    (GAP 2,564, 16 targets, external 278,379, NET 57.4%); `FINAL-CERTIFICATION` = post-narrowing
    (17 GAP, 3 targets, NET 57.7%); `SOURCE-POPULATION`/`FIELD-VS-METHOD` are on `.tmp-jverify`
    (300,997 / 300,883).
13. **`SOURCE-POPULATION` header attributes 3,662 to bb-ship** though only jverify/jd2 hold it.
14. **Store-wide GAP is 121, not 19** — the 19 figure is stale; the 17 is Java only.
15. **Live DB has post-narrowing shape with an earlier index-status time.** `brain_index_status`
    `time_updated = 1796863253000` = 2026-12-09 19:40:53 EST while the narrowing commit `9477c3734`
    is 2026-12-14 21:44:42 EST and the DB mtime is 2026-12-14 21:40:21 EST. The status row was not
    updated after the narrowing; state this as an unresolved provenance question, not a resolved one.
16. **`JAVA-FINAL-CERTIFICATION.md` C9 quotes 1h16m18s (4,578,000 ms) while `performance_stats` gives
    totalWallMs 4,566,797 = 1h16m6.8s (an 11.2 s difference).** Minor, but both numbers should agree.

---

## 6. METHOD AND RECEIPTS

**Read-only guarantee.** All queries used `sqlite3 "file:$DB?mode=ro"`; no `bb_index`, no `bb_edit`,
no WAL. The store's WAL was 0 bytes and no `.index.lock` existed at start and end. The only file
written under `.tmp-java-lane/` was `.tmp-java-lane/recon/copy.db`, a copy, deleted after §3's
validation (absolute path verified before deletion:
`<corpus-root>/mcp/backbencher-brain/.tmp-java-lane/recon/copy.db`).

**Instrument run.** `env NODE_OPTIONS="--max-old-space-size=4096" npx tsx
.tmp-java-lane/owner/ten-criteria.ts <store>` — exit 0, 2026-12-15; `[ten-criteria-json]` captured
(totals/scopes/c1/c4/c5/c7/kinds/coverage). Source checker:
`python3 validation/java-lane/verify_java_source_population.py --db <store> --corpus .corpus2/guava
--json .tmp-java-lane/recon/axisb.json` — exit 0.

**Key SQL.**

```sql
-- GAP, exactly gapSql()
WHERE target_symbol_id IS NULL
  AND json_extract(metadata,'$.bindingPolicy') IS NULL
  AND json_extract(metadata,'$.isExternalTarget') IS NULL
  AND json_extract(metadata,'$.externalReason') IS NULL
-- Java-scoped: source in a java brain_file, OR a java file-level row id
```

- Store-wide GAP decomposition: `bash symbol 87 · file-level other 6 · kotlin symbol 9 · java
  symbol 7 · java file 10 · xml symbol 2` (total 121).
- Java ladder: from `ten-criteria.ts` (per-scope sums in §1).
- Basis histogram (302,072 resolved): `GROUP BY json_extract(metadata,'$.bindingBasis')` sums to
  302,072.
- `this.` signal: `json_extract(metadata,'$.javaCallExpression') LIKE 'this.%'` with
  `source.owner_symbol_id <> target.owner_symbol_id` (48). Legacy key: `calleeExpression` matches 0
  rows; `javaCallExpression` matches 270,397.
- `extends`→constructor / `overrides`→property / `super.`→property: joins on
  `brain_symbol.symbol_type` as recorded in §4.4.
- Copy backfill (§3): 16 `json_set` UPDATEs in one transaction on the copy; java GAP-with-reasonCode
  1 → 17; `PRAGMA quick_check` ok; copy then deleted.

**Commits referenced.** `JAVA-FINAL-CERTIFICATION` `2e0c82b1e`; `JAVA-ERRORPRONE-9-ROWS` `6a52c1e7e`;
`JAVA-PREFIX-COLLISION-CLASSIFIED`; `SHIPPED` page `5def6b070`; untyped-guard module `77054db63`,
wiring `9ad9ca2ca`; js-label fixes `3ea3101db`, `03b089d37`; narrowing `9477c3734`; `GOAL-STATE.md`
measured 2026-12-15.

**Status of this page: reconciliation only.** It proposes no store write, re-opens no guard, and
records the owner's criterion-2 decision as **open** (strict per-row recommended; option (a)
recommended if Java is to remain certified).
