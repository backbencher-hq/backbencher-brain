# C# CERTIFICATION RECONCILIATION — the skipped file, the ten criteria, and the partial label

**Verdict: C# CANNOT be called CERTIFIED on this recorded store.** The recorded store reads
`status='partial'`, and `decisionState` is already `NOT-DONE` in the registry (audit commit
`016e86a48`). Everything below is read-only measurement against

```
.tmp-csharp-lane/bb-head/projects/7353af29b968e61ac89a659cc9bfdac11a6b75c5/brain.db
```

Quiescent: no `.index.lock` in the store tree, fleet lock `free`. `PRAGMA quick_check` = **ok**.
Store 520,826,880 bytes, mtime 2026-12-15 08:57:45 -0500. Corpus `.corpus2/newtonsoft`, commit
`52fa3aef`, measured 2026-12-15.

No existing C# criteria page was found: `validation/csharp-lane/` holds the coverage/design pages
(`CSHARP-COVERAGE.md`, `CSHARP-R15-MEASURED.md`, `CSHARP-BCL-STATIC.md`, `CSHARP-RECEIVER-TYPE-DESIGN.md`,
`CSHARP-R13-FINDINGS.md`, `CSHARP-R14-RECEIVER-EMISSION.md`, `CSHARP-PREFIX-DEFECT.md`,
`CSHARP-STORE-AND-GAP.md`, `CSHARP-WHOLE-POPULATION.md`) and the two instruments
(`verify_csharp_whole_population.py`, `falsify_csharp_checker.py`), but **no ten-criteria page and no
`criterionStatus` in the registry entry**. This page is the missing evidence.

---

## 1. THE ONE SKIPPED FILE — identified

Configuration said `totalFiles 991`, `processedFiles 991`, `successFiles 990`, `skippedFiles 1`,
`errorFiles 0`, `timeoutFiles 0`; the store holds **990** rows in `brain_file`.

**991 does not mean "all files in the corpus".** It is the number of files that pass the indexer's
discovery gates and are then handed to the size check. Reconstructed from the corpus by extension:

| extension | corpus | stored | note |
|---|---:|---:|---|
| `.cs` | 951 | 951 | all stored |
| `.json` | 25 | **24** | **one missing** |
| `.md` | 5 | 5 | |
| `.ps1` | 4 | 4 | |
| `.psm1` | 1 | 1 | |
| `.xml`/`.xsd` | 3 | 3 | 2 xml + 1 xsd |
| `.yml` | 2 | 2 | |
| **TOTAL eligible** | **991** | **990** | difference = 1 |

### The skipped file

```
Src/Newtonsoft.Json.Tests/large.json     6,902,462 bytes = 6.58 MB
```

**Why it is skipped: the SIZE TIER 3 gate.** `src/ast/parallel-indexer.ts:1246` and `:1244`:

```
1MB = full AST indexing, 1-5MB = structural only, >5MB = skip entirely
const STRUCTURAL_LIMIT = 5 * 1024 * 1024 // 5 MB
...
if (fileStat.size > STRUCTURAL_LIMIT) { stats.skippedFiles++; return }
```

6,902,462 > 5,242,880, so `processFile` returns before parsing, increments `skippedFiles`, and writes
no error. **That is why it is not in `indexing_errors`** — the skip is a deliberate gate, not a
failure. It is the **only** eligible file over 5 MB in the corpus (measured: one file matches
`-size +5M`), so it accounts for the single skipped file exactly.

Not a missing `.cs`: **0 `.cs` files are missing** (951 corpus vs 951 stored).

The remaining corpus files (186) are extensions the discovery gate ignores: 153 `.aml` (Azure
Resource Manager schema data), 4 `.png`, 4 `.csproj`, 3 `.txt`, 2 `.jpg`, 2 `.config`, 1 each of
`.xss .xsc .snk .slnx .shfbproj .ruleset .props .layout .ico .gitignore .gitattributes .edmx .dbml
.content .cmd .bson`. None is C# source.

---

## 2. THE TEN CRITERIA — re-measured on the live store, scoped to `csharp`

Population: **108,258** edges = 101,831 symbol-sourced + 6,427 file-level. Contract closes both ways:

| scope | edges | resolved | external | by_design | GAP |
|---|---:|---:|---:|---:|---:|
| symbol | 101,831 | 40,010 | 10,839 | 49,052 | 1,930 |
| file-level | 6,427 | 4,156 | 2,085 | 157 | 29 |
| **TOTAL** | **108,258** | **44,166** | **12,924** | **49,209** | **1,959** |

`44,166 + 12,924 + 49,209 + 1,959 = 108,258` — **residual 0**.

### The ladder by kind

| kind | edges | resolved | external | by_design | GAP |
|---|---:|---:|---:|---:|---:|
| calls | 35,792 | 9,514 | 369 | 24,007 | 1,902 |
| references | 19,185 | 6,701 | 5,283 | 7,201 | 0 |
| uses | 16,208 | 4,654 | 1,365 | 10,160 | 29 |
| contains | 13,791 | 13,791 | 0 | 0 | 0 |
| instantiates | 10,017 | 2,898 | 2,221 | 4,897 | 1 |
| decorates | 5,163 | 2,044 | 1,472 | 1,620 | 27 |
| imports | 5,038 | 2,883 | 2,079 | 76 | 0 |
| overrides | 1,099 | 332 | 0 | 767 | 0 |
| exports | 1,077 | 1,068 | 0 | 9 | 0 |
| extends | 727 | 210 | 52 | 465 | 0 |
| implements | 161 | 71 | 83 | 7 | 0 |

Coverage: **RAW 40.80%** (44,166/108,258) · **NET 52.74%** (57,090/108,258) · **internal 46.33%**
(44,166/95,334, the contract's `resolved/(edges−external)` denominator).

### Criterion table

| # | criterion | verdict | evidence |
|---|---|---|---|
| 1 | **NO UNKNOWN** | **PASS (with the zero-hit test)** | GAP is **1,959** and every class is named: **1,902** `calls` with a local/receiver qualifier or unreadable arity, **27** `decorates` targeting `JsonConstructor` (project declares `JsonConstructorAttribute`, attribute-suffix elision never applied — see §4), **1** `instantiates`, **29** file-level `uses`. Zero-hit test on all 1,959: **0** `target_external` is a project symbol name, **0** is a project qualified name, **0** carries a dot at all (the name is always the bare leaf; the qualifier sits in `metadata.csharpCallExpression`, which is dotted on 1,583 of the 1,930 symbol-sourced rows — so no leaf test can apply). No row qualifies as a missed internal binding under any of the three name tests. |
| 2 | **NO UNEXPLAINED** | **PASS on the class-level reading; FAIL on the literal per-row reading** | Every row carries a bucket: `bindingPolicy` on 62,133 of 64,092 unresolved; **1,959 run through the GAP predicate and are itemised here** (the same reading under which java is recorded PASS and r is recorded FAIL — see the reading note below). Literally: all **1,959** GAP rows carry **no** `bindingPolicy` and **no** `reasonCode`; all 1,959 carry `evidenceClass` only. |
| 3 | **NO AMBIGUOUS** | **PASS** | `bindingBasis` histogram: `structural-declared-both-ends` 14,986 · `contains-structural` 13,790 · `r1-qualified-name` 7,734 · `csharp-static-qualifier` 2,460 · `csharp-overload-arity` 677 · `i13-ranked` 326 · `r2-test-name-resolved-to-unique-production-declaration` 36 · `contains-eager` 1. **0** rows carry any ambiguous marker (`bindingBasis LIKE '%ambiguous%'` = 0; `metadata.ambiguous` = 0). The 677 arity rows were selected by exact argument count matching exactly one overload; the 2,460 by a unique class+member guard. |
| 4 | **NO ABSENT** | **PASS** | **0** dangling `target_symbol_id` — whole-store and C#-scoped both 0 (left join to `brain_symbol` over every bound row). |
| 5 | **BOTH DIRECTIONS** | **FAIL (2 rows), and the cause is a test-classification defect** | Outbound C# rows: 101,831 symbol + 6,427 file. Inbound (target is a C# symbol): 43,853. **Production→test resolved = 2**, both `decorates` from `Src/Newtonsoft.Json.Tests/Issues/Issue0198.cs` lines 51 and 100 to class `Test`. Those source files are `is_test_file=0` although they carry `[Test]` attributes — **597 of 730 files under `Src/Newtonsoft.Json.Tests/` are `is_test_file=0`**; the path classifier (`src/ast/test-classification.ts:34`) checks directory *segments* against `{test,tests,__tests__,spec,specs,e2e}`, and `Newtonsoft.Json.Tests` is not a member; it can only be caught by a filename ending `Tests`, which `Issue0198.cs` does not have. Measured: **187 of the 597** contain `[Test]/[Fact]/[Theory]`. The 2 rows are therefore *mislabelled*, not cross-layer bindings — see §4. |
| 6 | **ALL KINDS** | **PASS with named rungs** | 11 kinds emitted in C# (`calls, contains, decorates, exports, extends, implements, imports, instantiates, overrides, references, uses`). GAP touches only 3 kinds. Zero-GAP kinds, each with its own resolved/edges: `contains` 13,791/13,791; `references` 6,701/19,185 (5,283 external, 7,201 by_design); `imports` 2,883/5,038 (2,079 external, 76 by_design); `overrides` 332/1,099 (767 by_design); `exports` 1,068/1,077; `extends` 210/727; `implements` 71/161. The GAP classes name their blocker: receiver typing (needs `local_declaration` tracking, rung R1) for 1,902 calls; attribute-suffix elision for 27 decorates; 1 instantiates. |
| 7 | **RESOLVED CORRECTLY** | **PASS on its scope; file-level rows NOT judged by the instrument** | Checker (`verify_csharp_whole_population.py`): examined **40,010**, decided **39,429**, **WRONG 1**, rate **0.003%**, UNVERIFIABLE 581 (1.45%) — the single WRONG is `Src/Newtonsoft.Json.Tests/FuzzRegressionTests.cs:123` (bound `Roundtrip`, target name absent from the line; the known citation off-by-one, `calls` 1 of 9,514). Falsifier re-run 2026-12-15: PLANT-TARGET 300 planted / 205 caught-as-WRONG / 95 unverifiable / **0 STILL-OK** → PASS; PLANT-TEXT 300 planted / 300 stopped-reading-OK / **0 false pass** → PASS. **Caveat: the checker joins through `source_symbol_id` and so judges only the 40,010 symbol-sourced resolved rows. The 4,156 file-level resolved rows are NOT covered by either arm.** |
| 8 | **NO REGEX** | **PASS with one declared exception** | `real-csharp-analyzer.ts` has **0** `new RegExp`/`.match(` uses. Post-resolution passes: `csharp-external-declaration.ts`, `csharp-r1-namespace-reachability.ts`, `csharp-static-qualifier-rebind.ts`, `csharp-bcl-static-external.ts` decide from store declarations only. **Exception: `csharp-overload-arity-rebind.ts` reads the cited SOURCE LINE for argument count** (no regex — balanced-parenthesis scanning, but it is source-reading). That is the instrument-class exception the lead authorised, documented as such in its own module header and in `CSHARP-BCL-STATIC.md`. |
| 9 | **BEST PERF** | **PASS with stale provenance** | Stored run: worker-pool, `totalWallMs` 954,701 ms, `postProcessingMs` 794,253 ms, 991/991 processed, 0 errors, 0 timeouts, 7 workers. The last measured `--post` (2026-12-15 08:57) completed in **456.6 s** with all 11 phases ✓. |
| 10 | **COVERAGE** | **STATED** | RAW 40.80% · NET 52.74% · internal 46.33% — scopes and denominators given above. |

**Score, stated with its reading (it is not a clean 10/10 under either):**

| reading | result |
|---|---|
| **class-level** (contract closes, every GAP row itemised, classes have named blockers) | **9 PASS** (1,2,3,4,6,7,9,10 + 8-with-exception) · **1 FAIL** (5) |
| **literal per-row** (`every unresolved edge carries a bindingPolicy`) | **7 PASS** (1,3,4,6,7,9,10) · **2 FAIL** (2 and 5) · 8 pass-with-exception |

Criterion 8 passes only with the declared source-reading exception (arity pass reads the cited
line); criterion 10 is "stated" rather than a measured PASS. So the honest ceiling here is **9 of 10
on the class-level reading, 7 of 10 on the literal one. C# is not 10/10.**

### The criterion-2 reading, stated because the fleet has two

Under the literal per-row predicate ("every unresolved edge carries a `bindingPolicy`") C# **FAILS**:
1,959 GAP rows carry no `bindingPolicy`. Under the class-level reading — contract closes, every GAP
row itemised and every class has a named blocker — C# **PASSES**, and that is the reading under which
java is recorded PASS while r is recorded FAIL. This lane reports both readings rather than choosing
silently.

### The untested class under criterion 7 — stated, not smoothed

The unresolved qualifier in 737 rows is a lowercase local (`generator`, `reader`, `manager`) and 856
rows qualify by a project type with a shadow risk (`value` 60, `type` 47 — C#'s implicit setter
parameter is always a local). Those rows were never declared resolved; they stay withdrawn. That is
correct, but it means the 26,756 static rows and the 1,902 GAP calls both rest on one unproven
premise: that a name is a type. This is recorded as the fence rather than a pass.

---

## 3. THE PARTIAL LABEL — what failed, what is present, and whether `--post` can clear it

**`status` = `partial`, `time_updated` = 2026-12-11 21:43:36** (epoch 1797043416000), written by a
**full index run** whose post-processing died after a `dist/` reconstruction race (the 2026-12-12
gaps noted in `CSHARP-COVERAGE.md`).

**Eight `indexing_errors`, ×2 each — enrichment, health, integrity, contentFts** — timestamped
2026-12-11 21:43:36.590. **No relationships-phase error.** No parse error: `errorFiles 0`,
`timeoutFiles 0`.

**What is present NOW.** The errors are from that failed run, not from the current store content:

| derived surface | present? | measured |
|---|---|---|
| enrichment roles | yes | 83,834 relationship rows carry `metadata.role` (whole store; 82,877 of them C#-sourced) |
| health | yes | 1 row, `time_updated` **2026-12-15 08:57:36** (the R15 post) |
| content FTS | yes | 42,375 rows (checked via better-sqlite3; system sqlite3 lacks fts5) |
| symbols/relationships | yes | 42,375 symbols, 111,194 relationships |
| `quick_check` | yes | ok |
| contract | yes | closes, residual 0 |
| dangling targets | yes | 0 |

**Does a `--post` change `status`? NO — verified in source.** `src/ast/parallel-indexer.ts`:
`export async function runPostProcessing(` at **12425**; the range **12425–14639** contains
**zero** `updateIndexStatus` calls and **zero** `brain_index_status` references. `bb index --post`
dispatches straight to `runPostProcessing` (`src/cli/index.ts:151`) and writes no status. The
`status` column is set only inside the full `indexProjectParallel` path: `partial` at 11781 (before
derived work), `partial` on a failed derived phase at 11880/11931, and `complete` at 12035 only when
`missingAfterRecovery == 0` **and** no post-processing phase failed.

So the recorded store's `partial` is **accurate for the run that wrote it** and **cannot be cleared
by any `--post`**, however green. A green post every day since (the evidence: 2026-12-12, 12-14,
12-15 posts all exit 0) leaves the label untouched. **The only way to promote the label is a full
run** (which re-parses all 990 files and rewrites status), or a status question settled by evidence.

---

## 4. TWO REAL DEFECTS FOUND WHILE MEASURING THE CRITERIA — recorded, not fixed here

### (a) Test-file classification misses `Newtonsoft.Json.Tests`

`src/ast/test-classification.ts:34` — `TEST_DIR_SEGMENTS = {test,tests,__tests__,spec,specs,e2e}`.
Matched against *directory segments*, so the project directory `Newtonsoft.Json.Tests` is invisible;
only the filename grammar (`Tests?$`) catches files like `JsonConvertTest.cs`. Measured:
**597 of 730 files** under `Src/Newtonsoft.Json.Tests/` are `is_test_file=0`; **187 of those carry
`[Test]/[Fact]/[Theory]`**. This is what makes criterion 5 read 2 (not 0): the 2 `decorates` rows
from `Issue0198.cs` (a `TestFixtureBase` subclass with `[Test]` methods) are mislabelled as
production→test. **The 54 `refused-production-to-test-declaration` rows mostly share the cause** —
their sources are under `Newtonsoft.Json.Tests/` yet `is_test_file=0` (e.g. 8 rows in
`Documentation/Samples/Serializer/DeserializeWithDependencyInjection.cs`, 2 in `TestFixtureBase.cs`).

### (b) `decorates` GAP 27 — attribute-suffix elision is never applied on the decorates path

All 27 target `JsonConstructor`; the project declares **`JsonConstructorAttribute`** (2 symbols) and
**never** a symbol named `JsonConstructor`. Resolved `decorates` rows elsewhere (e.g. `JsonProperty`
→ class `JsonProperty`, 70 rows; `System.Serializable` → `Serializable`, 4) show the resolver can
handle attribute names when the declaration carries that exact name; it has no `X` → `XAttribute`
fallback, so `[JsonConstructor]` (27 rows) falls to `JsonConstructor` and misses. **Zero resolved `decorates` rows target `JsonConstructor`.** That is a named, localized blocker for 27 of the 1,959.

---

## 5. VERDICT — can C# be called CERTIFIED on this recorded store?

**NO.** Three things each independently block it:

1. **The recorded store's own `brain_index_status.status` is `partial`** (`time_updated`
   2026-12-11 21:43:36), and the registry's own rule makes `QUOTABLE` require `storeStatus='complete'`,
   and the audit (`016e86a48`) already moved C# to `storeStatus: partial`,
   `state: RECORDED-NOT-QUOTABLE`, `decisionState: NOT-DONE`.
2. **`--post` cannot repair it.** Verified: the post path writes no status (12425–14639 has zero
   `updateIndexStatus`). The only promotion is a full `bb index` run (or an evidence-based ruling).
3. **No `criterionStatus` exists.** This page supplies the missing evidence table; the registry entry
   still has none, and it is the lead's file to edit (`docs/index-integrity/` is explicitly out of
   this lane's write scope).

And the honest score on the criteria: **8 pass under a stated reading, criterion 5 fails on 2 rows
caused by a test-classification defect, criterion 8 passes only with the declared source-reading
exception (arity), and criteria 1/2 change verdict with the reading.** That is not a 10/10.

### What would be required

1. A **full run** (not `--post`) that ends `complete` — rewriting `brain_index_status.status` and
   clearing the 8 stale errors, after which a re-measure of this page's table is the evidence.
   Or an explicit ruling, with evidence, that derived data present + contract closing + 11/11 green
   post is sufficient to quote a partial-labelled store (the record shows 7 of 15 top stores are in
   this state, so it is a fleet-wide decision, not a C# one).
2. **Fix the two defects** (test-classification for dotted `Tests` directories; attribute-suffix
   elision on `decorates`) and re-measure criteria 5 and the GAP.
3. **Add `criterionStatus`** to the registry entry — the lead's file, not this lane's.

Until then, the figures are quotable as **PROJECTED-RECORDED — partial store**, exactly as the
registry's `partialReason` says today.

---

## 6. MEASURED vs PROJECTED

| number | status |
|---|---|
| skipped file `Src/Newtonsoft.Json.Tests/large.json` (6,902,462 B > 5 MB gate) | **MEASURED** |
| 991 eligible, 990 stored, 0 `.cs` missing | **MEASURED** |
| contract 108,258 = 44,166 + 12,924 + 49,209 + 1,959, residual 0 | **MEASURED** |
| 0 dangling targets, `quick_check` ok, no `.index.lock` | **MEASURED** |
| criteria table above (all numbers) | **MEASURED** |
| falsifier PLANT-TARGET / PLANT-TEXT (300 each) | **MEASURED** |
| 597 of 730 Tests files `is_test_file=0`; 187 carry test attributes | **MEASURED** |
| 27 `decorates` GAP rows all `JsonConstructor`, no `Attribute` fallback | **MEASURED** |
| §4 fixes and their effect | **PROJECTED — not implemented** |
| `status` promotion by full run | **PROJECTED — not run** |
