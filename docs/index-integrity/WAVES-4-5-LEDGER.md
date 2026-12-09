# WAVES 4–5 LEDGER — every defect filed and its measured verdict

**What this is.** Waves 4 and 5 ran **ten standing review lanes** against the index writer, the SQLite
store, the analyzers, the semantic engine, the health instruments, the four query tools, the
documentation, the gate chains and the test gates. This page carries, per id: its **state**, the
**measured numbers** that produced it, and the **commit** that fixed it. Numbers are reproduced as
measured — a refutation keeps the number that refuted it.

**Absorbed originals** (moved to `docs/archive/index-integrity/`, nothing destroyed):

- `WAVE4-ANALYZERS.md` — A1–A3 (extraction fields published but never bound), 13 KB
- `WAVE4-DOCS-DEADCODE.md` — docs that cause defects + dead code, A1–A4 / B1–B6 / C1–C3, 25 KB
- `WAVE4-HEALTH-INSTRUMENTS.md` — H-T1–H-T4 (`healthy` vs the battery, two doors, the percentage
  contract), 17 KB
- `WAVE4-QUERY-TOOLS.md` — Q-T1–Q-T6 (`bb_ask`, `bb_search`, `bb_patterns`, `bb_security`), 18 KB
- `WAVE4-SCRIPTS.md` — S1–S8 + NOTE-1 (checks that cannot fail, a gate blind to its own ban), 20 KB
- `WAVE4-TEST-GATES.md` — G-T1–G-T10 (gates that cannot fail or are not wired), 15 KB
- `WAVE5-ANALYZERS.md` — AN-T1–AN-T10, 21 KB
- `WAVE5-DATABASE.md` — DB-T1–DB-T12, 30 KB
- `WAVE5-DOCS.md` — DR-T1–DR-T9 + C1–C5, 28 KB
- `WAVE5-ENGINE.md` — E-T1–E-T8, 26 KB
- `WAVE5-ENRICHMENT.md` — EN-T1–EN-T10, 19 KB
- `WAVE5-GATES.md` — GT-N1–GT-N8 + GT-S1–GT-S4, 27 KB
- `WAVE5-INDEXER.md` — IX-T1–IX-T8, 23 KB

**The rows that matter beyond this page are also in `DEFECT-LEDGER.md`** — the wave-5 rows were
retained there under a Wave 5 heading (`15817f171`), and that ledger is `internal-live` and cited by
code, so it stays in place. Where this page and the ledger state a state, the ledger is the
authoritative register and this page's value is the *evidence* behind the row.

**Discipline stated once, honoured on every row:** every decisive measurement was run **twice** with
byte-identical output (`diff` on the two captures empty), against a store opened
`sqlite3.connect('file:…/brain.db?mode=ro', uri=True)` with `PRAGMA query_only=ON`. No lane ran
`bb index`, no lane copied the DB, no lane wrote `src/` from a review file.

---

## 1. Wave 4 — analyzers / extraction

Lane measured at `HEAD 940d49824`. The class hunted: **a field publishes a value it never measured**,
or its mirror — **one column read as the answer to two different questions.**

| id | defect | state | measured evidence | commit |
|---|---|---|---|---|
| **A1** | The three boolean columns `is_override`, `is_getter`, `is_setter` are NULL on **216,173 of 216,173 symbols (0.0000%)**, because the store's only `INSERT INTO brain_symbol` does not name them | **FIXED** | The mapper at `pool-worker.ts:2110-2112` sets them, but those three assignments sit at indent 12 **inside the `metadata: (() => {…})()` closure** that opens at `:1995` and returns its own object at `:2155` — so they land in `metadata` (serialised into `annotations`) and never in the top-level record. The only `INSERT OR REPLACE INTO brain_symbol` in `src/` (`parallel-indexer.ts:4533`) names **31 columns for a 34-column table**; the set difference is exactly `{is_override, is_getter, is_setter}`; `grep -c 'is_override' src/ast/parallel-indexer.ts` = **0**. Control columns in the same INSERT (`is_async`, `is_static`, `is_abstract`, `is_declaration`, `super_types`, `source_text`, `scope_kind`) are all bound and all populated, so the drop is not a schema problem. Re-measured after fix: the three columns are bound | `0ffd388f4` |
| **A2** | `visibility` is a value that means "exported" for declaration kinds and "access modifier" for member kinds — the one consumer reads it as "is this exported?" | **REAL (latent)** | the field holds a real value; the defect is that the label and the content are two populations. The same shape as `confidence` = the literal 0.9 and K2 `frequency` as in-degree. Bounded by A3 | — |
| **A3** | fields checked and holding (the control that bounds A1/A2's blast radius) | **MEASURED-SOUND** | checked and holding; recorded so no fixer spends budget here | — |

**Why A1 survived three lanes:** the comment at `pool-worker.ts:2121-2126` asserts in prose that
`parallel-indexer.ts`'s INSERT *names* the three keys. It names none of them. **The comment is why the
code reads as if the fix had landed** — a prose claim in the writer outlived three independent audits.
Every consumer that reads `is_override=1` (the override label, the `overrides` relationship lane, the
member-owner cascade) saw an empty set and reported "no overrides found" as a measurement.

---

## 2. Wave 4 — documentation and dead code

Lane `hunt-docs`, task-30, at `HEAD 940d49824`. **The scope rule was narrow and enforced on every row:
a doc is a defect only if following it now produces a wrong action.** "The doc says X and the code does
Y" was not enough — the row had to name what BREAKS. Two rows were filed MEASURED-SOUND precisely so
the fix budget would not be spent on them.

### 2.1 Census

| verdict | count | ids |
|---|---|---|
| **REAL** | 9 | A1, A2, A3, A4, B1, B2, B3, B4, C1 |
| **NOTE** | 2 | B5, B6 |
| **MEASURED-SOUND** | 3 | C1, C2, C3 |
| **total rows** | 13 | |

(The `C1` id is reused by this lane for a MEASURED-SOUND row and must not be confused with the
DEFECT-LEDGER's `C1` temp-table row, which is a different defect in a different wave. This collision
is a real filing error and is recorded rather than silently renumbered.)

### 2.2 The rows that changed a number

| id | defect | state | measured evidence |
|---|---|---|---|
| **A3** | `docs/index-integrity/WAVE-2-SYMBOL-COLUMNS.md:8,17` cites the probe `script/wave2/probe-one.ts` as the instrument that produced the page's numbers — **that file has never existed in this repository at any commit**, and the doc's own reproduction command fails on it | **REAL** | the page's central claims (`super_types` fill rates, the three-analyzers-repaired verdict) were attributable ONLY through that citation, so a verifier re-running the doc's command could not reproduce the measurement or tell a correct number from a stale one. `npx tsx script/wave2/probe-one.ts …` → `ERR_MODULE_NOT_FOUND`. Not unindexed-but-present: `git ls-tree -r HEAD --name-only \| grep '^script/wave2/'` → `script/wave2/probe-columns.ts` only; `git log --oneline HEAD -- script/wave2/probe-one.ts` → empty (never committed). The sibling citation is the control that the path form is otherwise correct: `npx tsx script/wave2/probe-columns.ts fixtures/wave2-symbol-cols --values` → `=== COLUMN FILL RATE === files=7 symbols=78 / is_override 1 / 78  1.3%` |

**B1–B4** (dead code): `src/ast/patterns.ts` (1,627 lines) and `src/ast/swift-declaration-spec.ts`
(331 lines) were independently re-found as imported by nothing — the same finding wave 1 filed as D5/D6
from a different lane. Two lanes, one fact, is the record working.

---

## 3. Wave 4 — health and instruments

Lane task-31 at `HEAD 940d49824`. Scope: `bb_health` (both doors), `bb_analyze mode=stats`, `bb status`,
`bb doctor`, and the census lines those print. **Every finding is a "number that is a constant or a
re-derivation of another field, presented as its own measurement."**

### 3.1 H-T1 — `healthy` returns `true` on a store whose own battery returns `verdict: "broken"`

`severityError` reads `report.warnings` (`src/mcp/tools/bb_health/handler.ts:94`), which is built by the
provider from its *own* conditions (stale files, backfill pending, indexing errors, unindexed files,
path refusals). The only path from the battery into that list is `INTEGRITY_FAILED` — the case where the
battery **threw** (`health-provider.ts:1335`). A battery that ran fine and found errors contributes
**nothing**. The second term, `provenVoid`, reads
`report.integrity.structuralVoids[].producerFailed` (`handler.ts:95`), and `structuralVoids` is populated
by a **hardcoded 5-name roster** (`src/brain/brain-index-health.ts:320-326`): Content Search Index, Taint
Flow Population, Cross-Language Derivation, Relationship Phase Outcome, Import Resolution. **15 of the 20
checks are not in that list** — an `error` on any of them is structurally incapable of flipping `healthy`.

**Controlled fixture, deterministic, both runs identical.** `/tmp/hh/wfx` — a 1-file corpus
(`a.ts`, 2 symbols, 4 relationships) indexed with `BB_DATA_DIR=/tmp/hh/wfx/data bb index .`:

- Control: `integrity: 100% (0 errors, 0 warnings, 19 scored + 1 informational)` / `healthy: true` /
  `verdict: healthy`.
- Treatment: `UPDATE brain_symbol SET byte_start=NULL,byte_end=NULL` on **1 of 2 symbols (50%)** —
  nothing else touched. Result: `integrity: 95% (1 errors, 0 warnings, …)` /
  `ERROR Byte Bounds Coverage: 1 of 2 symbols have NULL byte bounds` / `verdict: broken` /
  **`healthy: TRUE`** / `structuralVoids[].producerFailed = []` / `report.warnings` severities `[]`.

**The battery publishes a named ERROR and the machine-readable channel denies it, in the same payload.**

Natural occurrence on the review store confirmed it and then masked it: at instant 1,
`overallHealth=79`, `verdict="broken"`, `summary={"ok":15,"warn":3,"error":1}`, the one ERROR being
`WAL Size: 528,015,112 / 6,536,962,048`, with **`healthy=true`**. At instant 2 the same call returned
`healthy=false` — **not because H-T1 was repaired, but because the store meanwhile acquired a different
error that IS a void surface** (Relationship Phase Outcome). **The co-existing void masks this defect;
the fixture isolates it.**

**Controlled A/B against the SOURCE path with `tsx`** (not `bin/bb`, which serves `dist/`): neutralising
ONLY the `provenVoid` term at `handler.ts:95` flips the pair from `healthy=false / verdict=broken` to
**`healthy=true / verdict=broken`** — same call, same store, same instant, the battery's own verdict
unchanged. The arithmetic: the term that CAN flip healthy covers 1 of the 3 currently-failing checks,
and the 2 it cannot cover (`WAL Size`, `Index Completeness`) are exactly the 2 absent from the 5-name
roster. **State: REAL.**

### 3.2 H-T2 — the CLI door exits 0 on a store the MCP door grades unhealthy

`src/cli/index.ts:1156` is `if (report.warnings.some((w) => w.severity === "error")) process.exitCode = 1`
— lacking BOTH the `provenVoid` term and any battery-error term. The MCP handler's equivalent is a
three-term computation (`handler.ts:94-96`). The CLI door is blind to (i) every error-severity finding
from the 15 non-void checks, and (ii) **every proven structural void as well** — the term the L2 fix
added to the MCP door was never added here.

- Fixture (same store as H-T1): `BB_DATA_DIR=/tmp/hh/wfx/data node bin/bb health --integrity` → stdout
  contains `ERROR Byte Bounds Coverage: 1 of 2 symbols have NULL byte bounds`,
  `integrity: 95% (1 errors, …)`, and the process **exits 0**.
- Review store, paired in the same minute: CLI door → `integrity: 74% (3 errors, 2 warnings, 19 scored +
  1 informational checks)`, three named ERRORs, **exit 0**; MCP door on the identical DB →
  **`healthy=false`**.
- Contrast control proving the CLI door is not simply "always 0": against a project with no index,
  `bin/bb health` prints `✗ no index for …` and exits **1**.

Existing ledger row **R5** records the same class and is marked FIXED, but that fix was to the two
*battery invocations*, not to the two *doors*; **L2** is marked FIXED too and its fix
(`const healthy = !severityError && !provenVoid`) landed only in `handler.ts`. **Neither fix reached
`cli/index.ts:1156`.** So `bb health; echo $?` is 0 on a broken store, and a gate that checks the exit
code cannot see the breakage the report just named. **State: REAL.**

### 3.3 H-T4 — `percentage` and `threshold` are published as a comparable pair but share no unit or direction

`HealthCheck` declares `percentage?: number` and `threshold: { warn, error }`
(`brain-index-health.ts:44-49`) with **no stated unit and no stated direction** on either. Three
incompatible encodings are in use:

| encoding | checks | example |
|---|---|---|
| share-that-is-OK, 0–100, threshold in null-percent (inverted pair) | 5 | `Byte Bounds Coverage percentage: 100 - nullPct` (`:526`) beside `threshold {warn:1, error:5}` |
| share-that-is-BAD, 0–100, threshold in megabytes | 1 | `WAL Size percentage: (1 - wal/(db+wal))*100` (`:1082`, 92.5) beside `threshold {warn:100, error:500}` |
| not a percentage at all | 1 | `Relationship Density percentage: ratio` (`:1162`, 3.63) beside `threshold {warn:0.5, error:0.1}` |

**Concrete inversion, worked:** `Content Search Index` at a true ratio of 0.4 has `status: "warn"` (rule
`ratio < 0.5`) and publishes `percentage = 40` beside `threshold.warn = 0.5`. A consumer testing
`percentage >= threshold.warn` → `40 >= 0.5` → **"OK"**, the opposite of the check's own verdict.

**Concrete unit clash:** `WAL Size` publishes `value=528015112` bytes, `total=6536962048` bytes,
`percentage=92.5`, `threshold={warn:100, error:500}` — the threshold is in **megabytes** and the value
in **bytes**, so three numbers in one object have three scales.

**Latent, and stated as such:** no renderer reads `.percentage` today (`grep -rn '\.percentage' src/`
outside the battery → 0 consumers), so this costs nothing *yet*. Filed REAL because the field is a
published claim about a population, and the first consumer to trust it will be wrong in **3 of 14**
cases and blind in **6 of 20**. **State: REAL (latent).**

---

## 4. Wave 4 — the four query tools

Lane task-33 at `HEAD 940d49824`. Scope: **the ANSWER** `bb_ask`, `bb_search`, `bb_patterns`,
`bb_security` return. The named class takes four shapes: a `total` that is really the **page length**;
a result list with no declared bound while a cap was silently applied; a `truncated:false` beside a
`total` that proves the set **was** cut; and one more.

| id | defect | state |
|---|---|---|
| **Q-T1** | a `total` published as the match-set size that is in fact the page length | **REAL** |
| **Q-T2** | a result list with no declared bound while a cap was silently applied | **REAL** |
| **Q-T3** | `truncated:false` beside a `total` that proves the set was cut | **REAL** |
| **Q-T4**, **Q-T5**, **Q-T6** | checked and holding | **MEASURED-SOUND** |

Related and fixed in wave 3: **W20/W22** (`bb_graph`'s caller breakdown and `exactCallers` both published
a page length as a total) and **W21** (`bb_migrate`'s `truncated:false` beside 159 of 161 dropped
dependencies). The same class, caught by three different lanes in three waves — which is why the
`totalMatches`/`truncated` contract was made a first-class declaration rather than a convention.

---

## 5. Wave 4 — scripts and test gates

### 5.1 S1–S8 — checks that cannot fail, and a gate blind to its own ban

Lane over **2,354 `git ls-files script` sources** (`*.ts|*.mts|*.mjs|*.cjs`, excluding `script/m59/` and
scratch dirs), of which 470 are wired into a `package.json` chain.

**Census: 9 rows — 8 REAL, 0 MEASURED-SOUND, 0 REFUTED, 1 NOTE.**

| bucket | count | ids |
|---|---|---|
| a check that cannot fail (`>= 0` on a non-negative quantity) | **5** | S2, S3, S4, S5, S6 |
| a gate whose own detector cannot see the defect it bans | **2** | S1, S7 |
| a wired gate that reports a measurement it never took | **1** | NOTE-1 |

| severity | count | ids |
|---|---|---|
| **HIGH** — inside `npm run verify`, reports a verdict that cannot be wrong | 4 | S1, S2, S3, S5 |
| **MEDIUM** — a gate tests less than its label claims | 3 | S4, S6, S7 |
| **LOW** — an unwired script, no chain reachability today | 1 | S8 |

**S1 — the campaign's own anti-tautology detector cannot see the `>= 0` shape.** There are two copies.
`script/m15/security-harness.ts:205-207` bans **three** shapes including `>= 0` (`ZERO_THRESHOLD`).
`script/m40/verify-governance.ts:207-209` bans three shapes but **`ZERO_THRESHOLD` / `>= 0` is absent** —
so the m40 copy is structurally blind to the campaign's dominant tautology shape. Both copies are
pointed at **hand-maintained** file lists (11 files at `security-verifiers`; 12 files from
`readdirSync(SCRIPT_DIR)`) while the in-scope population is **2,354 files**.

Measured on the same four offender files: m15's detector → `script/verify-full-gate.ts: 2 hit(s)`,
plus one each in `verify-evidence-governance.ts`, `m64/verify-embed-scan.ts`, `m26/verify-impact-mode.ts`;
m40's detector on the **same** files → **0 hit(s) on all four** — "TAUTOLOGIES PRESENT BUT INVISIBLE".
Population gap: `m40 detector population: 12 files -> 0 hits` against `in-scope population: 2,354 files
-> 74 hits`. **The verdict string states a property of the tree from a measurement of one directory.**

**S5 — the M19 mutation probe returns `true` against the UNMUTATED module.** The probe at
`script/m26/verify-impact-mode.ts:791` is `return r.impact.length >= 0`. `computeImpact` always returns
`impact` as an array (`src/lsp/impact.ts:1620`), so the condition is true for every call. The suite has
no probe self-test (no unmutated-must-be-false control), so an unfalsifiable probe counted as `caught`
and inflated `20/20 mutants caught` → `W5: VERIFIED`. Measured: over its own domain the probe reported
`detected=true` on **all four** shapes including the correct one, and `probe ever returned false on any
input: false`; the control probe next to it discriminated correctly on 2 of 4. **The sibling probes in
the same file are written correctly** — M17 comments explicitly on this trap — so the defect is local to
M19, not the convention.

### 5.2 G-T1–G-T10 — gates that cannot fail or are not wired

Lane task-32 at `HEAD 940d49824`. Method: parsed `package.json` scripts and walked the `&&` chains from
every entry point. **Reachable verifier scripts: 371. Verifier scripts on disk: 740. Declared in
`script/m61/orphan-baseline.json`: 248.**

**Per-id roster.** The lane summary above carries the conclusions; this table keeps every id
addressable, because an id that exists only inside an archived page cannot be cited by a later
review. States were re-checked at `HEAD 9e41dc69f` where the claim was mechanically testable;
"see original" means the row's detail lives in the archived page and was not re-measured.

| id | finding (abbreviated) | state at `9e41dc69f` |
| --- | --- | --- |
| G-T1 | the lint gate is RED and sits 348th in a 379-segment chain, so 30 later gates never run in `verify` | see original (chain position moved; re-measure) |
| G-T2 | `verify:fast` is not a subset of `verify` — 2 security gates run in CI's fast tier and in NO other chain | **REAL, RE-VERIFIED**: `script/m15/verify-security-precision.ts` and `verify-security-regressions.ts` appear in `verify:fast` and in neither `verify` nor any other chain |
| G-T3 | a `verify-embed-scan` check reads a payload field the producer never publishes, so it is skipped and the gate still reports its count | see original |
| G-T4 | `verify-freshness`'s "deleted file's rows flagged" passes on an EMPTY row set | **REAL, RE-VERIFIED**: `script/verify-freshness.ts:69` reads `gammaRows.length === 0 \|\| gammaRows.every(...)` — zero rows still passes |
| G-T5 | `m48/verify-p1-impact-unity` owner-cascade check passes when the fixture produced zero member rows | see original |
| G-T6 | `m13/verify-visualize-options` asserted `links.length >= 0`, true for every array | **FIXED**: the current source records the `>= 0` conjunct as removed (the G-3/T7 note at `:217`) |
| G-T7 | `m55/verify-relations` R2 account-closure check had a vacuous `servedIds.has(r.id)` leg | see original |
| G-T8 | the `check(..., true)` sites from a static sweep are NOT gate defects — deliberate recorded skips or pass-branches | **NOT A DEFECT** (the lane's own verdict) |
| G-T9 | the orphan-gate meta-gate is sound on all four classes it was asked to hunt | **NOT A DEFECT** (the lane's own verdict) |
| G-T10 | the `verify:m55` C6 fix did not make the lint green; 9 real failures remained | see original |
| H-T3 | one `bb_health` call prints two different values for the SAME quantity (the configured embedding space's coverage), because the summary line and the backfill warning disagree | see original |

Two of these were re-verified as still real at this HEAD (G-T2, G-T4) and one as fixed (G-T6). That
split matters: a ledger that only carries the fixed ones reads as if the whole lane closed, and G-T2
in particular is a live invariant violation — two security gates run in the fast CI tier and nowhere
else.

**G-T10 is the measurement caveat worth carrying forward:** the `verify:m55` C6 satisfiability fix did
NOT make the lint green — `verify:m55` now exists, but the lint had 5 other G5/G1 failures keeping the
whole chain RED. `npx tsx script/m61/verify-lint.ts` at the same HEAD → `M61.V4: KNOWN-GAP (23/32)`,
`EXIT=1`, 9 real failures remaining. **A fix that satisfies one named assertion does not necessarily turn
its gate green, and the gate's own exit code is the only thing the chain reads. Re-measure
`verify-lint`'s exit code after every gate fix, not the individual predicate.**

---

## 6. Wave 5 — analyzers (AN-T1–AN-T10)

Lane at `HEAD e514ff9fe`, store **216,173 symbols**. Scope: `real-typescript-analyzer.ts`, the 50
`real-*-analyzer.ts` registries, and the extraction seams carrying their output into `brain_symbol`.

**Census: REAL 9 (AN-T1, AN-T2, AN-T3, AN-T4, AN-T5, AN-T6, AN-T7 *latent*, AN-T9, AN-T10) ·
MEASURED-SOUND 1 (AN-T8) · REFUTED 0.**

| id | defect | state | measured evidence | commit |
|---|---|---|---|---|
| **AN-T1** | `scope_kind` receives a **scope name**, never a scope kind — the column cannot answer the question its own DDL documents | **FIXED** | the INSERT fills it with `symbol.scope \|\| null` (`parallel-indexer.ts:5587`). Result: **210,056 non-null values covering 24,706 distinct names**, of which only **317** are the documented vocabulary. Unlike a NULL, which announces its absence, the column reported 210,056 measurements that answer a different question than the one asked — and `src/ast/graph.ts:529` reads it straight back out under a kind-shaped key. The fix: the enum comment was the defect, and the column now holds a scope NAME as documented | `433ace022` |
| **AN-T2** | Function-modifier booleans are computed inside `metadata` by the C# analyzer, while the INSERT reads only the top-level fields — every static/abstract modifier is dropped for C# | **REAL** | same shape as A1/DB-T1: a value computed in one place, read from another | — |
| **AN-T3** | Rust's modifier loop scans `function_item`'s direct children for `const`/`async`/`unsafe`, but this grammar nests them under `function_modifiers` — the loop never matches, so `isAsync`/`isConst` are never set | **REAL** | the loop never matches; a grammar-shape error, not a logic error | — |
| **AN-T4** | C# modifier flags reach the store | **FIXED** | `1ba7e6b86` reads `is_static`/`is_abstract` from metadata when the analyzer puts them there | `4926268e4`, `1ba7e6b86` |
| **AN-T5** | `annotations` is two different types in one column: an object of boolean metadata for most languages, a JSON array of decorator strings for others | **REAL** | a consumer that parses one shape breaks on the other | — |
| **AN-T6** | `complexity` on module rows is not a complexity measurement — it is the file's symbol count, so a module reads 1 whenever the file declares one symbol and N for an N-symbol file | **REAL** | a statistic about extraction presented as a property of the code | — |
| **AN-T7** | The endLine clamp guard is absent in two analyzers that publish symbol ranges — the A3 mechanism has two live unguarded sites left, not zero | **REAL (latent)** | the same class as wave 2's 44-of-47 clamp sweep; two sites were missed by that sweep | — |
| **AN-T8** | cross-language inheritance flags are correct and self-consistent | **MEASURED-SOUND** | recorded so the A1/A2 blast radius is bounded | — |
| **AN-T9** | Rust `genericParameters` uses a different representation than every other analyzer: it keeps the angle brackets and the trait bound (`"<T: Clone>"`), while Java publishes bare names | **REAL** | one column, two encodings | — |
| **AN-T10** | Rust struct/enum generics are dropped entirely while trait/function generics survive — the analyzer records type parameters only on the kinds it happened to special-case | **REAL** | partial extraction presented as coverage | — |

---

## 7. Wave 5 — database lane (DB-T1–DB-T12)

Lane over `src/brain/schema-ddl.ts`, `src/brain/brain.sql.ts`, the live DB and the code that
writes/reads those tables. Safety stated: every read used `mode=ro` with `PRAGMA query_only=ON` on the
6.5 GB file; no copy, no write, no `bb index`, no `VACUUM`, no `wal_checkpoint`; **every query run TWICE
minutes apart with byte-identical output** (`diff` on the two captures empty).

**Census: REAL 12 · MEASURED-SOUND 0 · REFUTED 0.** Final states from the authoritative register:

| id | defect | state | measured evidence | commit |
|---|---|---|---|---|
| **DB-T1** | `is_override`/`is_getter`/`is_setter` declared in the DDL and the drizzle mirror, named by the writer's own comment as "BOUND", and never bound by the INSERT | **FIXED** | `SELECT COUNT(*), SUM(is_override IS NOT NULL), SUM(is_getter IS NOT NULL), SUM(is_setter IS NOT NULL) FROM brain_symbol` → `215849 \| 0 \| 0 \| 0` (both runs). Control, same shape: `SUM(is_async IS NOT NULL)` etc. → `215849 \| 215849 \| 215849`. Column-count proof: `pragma_table_info('brain_symbol')` = **34**, INSERT column list = **31**, set difference = exactly those three. `grep -c is_override src/ast/parallel-indexer.ts` = **0**. This is the same defect wave 4 filed as **A1** and wave 2 filed as the "four exact zeros" — three waves, one row, which is the record working | `0ffd388f4` |
| **DB-T2** | `brain_import.is_dynamic` is declared, typed in drizzle, and never written — NULL on 100% of import rows | **REAL** | the import INSERT binds **11 columns for a 14-column table**, missing `is_dynamic`; `UPDATE brain_import` touches only `resolved_symbol_id` and `package_name`. Unlike DB-T1 no comment claims it is written — it is simply dead | — |
| **DB-T3** | `resolved_symbol_id` carries no FK clause and **436 rows / 25 distinct** target ids do not exist — the resolver stamped a line-ordinal snapshot | **FIXED** | now correctable after a line shift | `3c7da0c61` |
| **DB-T4** | The schema creates the **SAME index twice under two names** on `(project_id, symbol_type)`, byte-for-byte identical — **13.6 MB** of duplicated B-tree kept in sync on every symbol write | **FIXED** | `schema-ddl.ts:382` vs its sibling | `f198c6f34` |
| **DB-T5** | `brain_query_cache` was reported REMOVED in the ledger and in the source comments, but was **STILL LIVE** in the database with its four indexes — the removal only edited the DDL, never the existing file | **REAL** | a removal that edited code and not the store. (The ledger's superseded B4 row is what recorded the removal as done) | — |
| **DB-T6** | The store's own counters are permanently AHEAD of reality and can never come back down: `brain_index_status` said 7,405 files / 216,173 symbols / 785,160 relationships while the tables held 7,390 / 215,849 / 774,967 — a `Math.max` high-water mark | **FIXED** | the gap can only grow; after the fix the status row matches the store exactly (`11b2b4559` on a full reindex). `47f56d676` had earlier kept it OPEN because the drift was not reproduced in nine fixtures; `7eff85e09` corrected that it IS real | `ccc81edf8`, `11b2b4559` |
| **DB-T7** | `dependency_metrics.external` is HARD-CODED to 0 by the writer while the store contradicts it by **22,197 rows** in the same database | **FIXED** | `project-health.ts:157` wrote `dependency_metrics: { total: totalSymbols, external: 0, … }` — a constant presented as a measurement. Now measured | `7ec49f715` |
| **DB-T8** | The schema creates the same index twice under two names (see DB-T4); the migration-versions table has ONE row and its version has not moved while at least eight additive migrations ran after it — the schema's own version channel is frozen at v1 / m13-universal-brain | **FIXED** | duplicate index removed and guarded | `f198c6f34` |
| **DB-T9** | `brain_query_cache` still created with three indexes although the feature is documented as REMOVED, and no `DROP TABLE` exists — **re-measured: the table is never created on a fresh store**; the residual is dead objects on old stores | **recorded** | re-measured after the wave; the residual is old-store state, not a creation path | `e63305268` |
| **DB-T10** | `last_incremental_index` is NULL on the only status row although the run history records ten runs, and `brain_index_status` certifies counts the tables no longer hold | **FIXED** | the full reindex shows the status row matches the store exactly | `11b2b4559` |
| **DB-T11** | Every `bb index` run appends its performance entry **TWICE** to the persisted run history, with the SAME `generatedAt` and DIFFERENT phases (one without `postProcessingMs`, one with), so the history has **10 entries for 6 runs** | **FIXED** | deduped on run identity | `ccc81edf8` |
| **DB-T12** | `brain_symbol_content_fts_meta` is empty while the FTS index itself holds 215,525 rows, so the readiness marker cannot answer — the "giant corpus" guard is permanently disabled and every content query pays the full un-indexed SQL scan | **REFUTED** | the empty marker **is the triggers working as designed**: the three triggers invalidate the readiness marker, and installation belongs to maintenance. The marker being empty is the correct state after a write, not a defect | `5ca8c78a4` |

**What was checked and found SOUND (stated so absence is not read as not looking):**
`PRAGMA foreign_key_check` → **0 rows**; **0** symbols with a missing `file_id`, **0** with a missing
owner, **0** relationships with a missing source or target, **0** imports with a missing `file_id`, **0**
files with a duplicate `relative_path`. The counters DO agree at the moment they are written — DB-T6's
defect is that they are a high-water mark that cannot shrink, not that they are wrong when written. No
table referenced in `src/` is missing from the live DB and no live table is absent from the DDL code,
except `brain_query_cache` (DB-T5/DB-T9, a removal that did not run rather than a table nobody declared).

---

## 8. Wave 5 — semantic engine (E-T1–E-T8)

Lane at `HEAD e514ff9fe`. Scope: `src/intelligence/search/{semantic-search,quick-answer,content-search}.ts`,
`src/brain/semantic/{engine,embedding-spaces,embedding-diagnosis,embedding-config,local-embed,vector-binary,vector-promote}.ts`,
and `src/intelligence/health/health-provider.ts`.

**Census: REAL 4 (E-T1, E-T2, E-T3, E-T4) · MEASURED-SOUND 3 (E-T5, E-T6, E-T8) · REFUTED 1 (E-T7).**

| id | defect | state | measured evidence | commit |
|---|---|---|---|---|
| **E-T1** | `probeEmbeddingDiagnosis` has never sent an API key and never can, so its "auth" verdict is a self-fulfilling false negative — the one check that could tell a valid key from an invalid one could not tell them apart | **FIXED** | the probe now sends the key it was handed — it **read** it and never **sent** it | `837609abf` |
| **E-T2** | `VECTOR_SCAN_CAP` is parsed with `Number()` and never validated, so the value the engine calls its "hard cap" can be `NaN` — and a `NaN` reaches SQLite as `LIMIT NaN`, which throws | **FIXED** | validated and clamped | `8ec48ddb7` |
| **E-T3** | `scanJsonVectorInto`'s stated contract is stricter than its implementation in TWO ways: it skips a bare `[` anywhere it appears (so text with junk BEFORE the array is accepted), and "anything else … yields a short count" | **REAL** | a stated contract the implementation does not hold | — |
| **E-T4** | The "key resolved from a config file; confirm that file is mode 0600" warning is **unreachable by construction of its own arguments** — `assessEndpoint` emits it under an `else if` no argument can satisfy | **REAL** | unreachable code advertising a check it cannot run | — |
| **E-T5** | the aggregate the health instrument publishes about the CONTENT INDEX is a true census of its own population, and the two numbers that look like a shortfall are different populations | **MEASURED-SOUND** | recorded so the fix budget does not go here | — |
| **E-T6** | the relationship and security-flow counts the health instrument derives are exact, and the "empty taint table" it reports is a true zero beside a live 60-row table | **MEASURED-SOUND** | recorded | — |
| **E-T7** | "`VECTOR_SCAN_CAP` is unvalidated" does not also make `resolveEmbeddingWaitMs` unvalidated — the wait-ceiling arithmetic is correct on every boundary tested | **REFUTED** | recorded so a real defect is not extended into a false one | — |
| **E-T8** | the local word-vector space is genuinely absent from the read path, and its surviving exports are inert rather than reachable | **MEASURED-SOUND (a boundary, not a finding)** | this is the measured basis for the campaign's repeated doc correction: there is no local fallback | — |

---

## 9. Wave 5 — enrichment (EN-T1–EN-T10)

Lane at `HEAD e514ff9fe`. One immutable snapshot in a single streaming pass (`/tmp/en_rows2.jsonl`,
**526,705 rows**, sha256 prefix `37b8043849578a9c`); every script run twice with byte-identical output.

**Census: REAL 4 (EN-T1, EN-T2, EN-T3, EN-T5) · MEASURED-SOUND 5 · 1 cross-check.** Final states from
the authoritative register:

| id | defect | state | measured evidence | commit |
|---|---|---|---|---|
| **EN-T1** | `inferredAt` is stamped with the **PASS clock**, not the declared INPUT clock — `computed.inputVersions.stamp` is always `undefined`, so `?? now` fires on every row, and the field the module documents as a staleness signal is inverted | **FIXED** | now reads the stamp it was always meant to. (The same class as wave 1's `context`: a field reporting a value it did not measure) | `3b3ce212e` |
| **EN-T2** | `inferPattern` never reads `target_external`, so unresolved `calls` edges whose stored target NAME carries a segment the matcher's own vocabulary declares are left `pattern: null` | **REAL** | the matcher could classify these and does not; a denominator defect in the pattern rate | — |
| **EN-T3** | `role` is a function of `relationship_type` alone and is asserted on edges whose target does not resolve — **99.42%** of those rows carry a `context` column one column over saying the opposite | **REFUTED** | `092af66db` — `context` is present on **99.998%** of role-bearing rows and names the role. The filed row misread a co-located column | `092af66db` |
| **EN-T5** | `UNCLASSIFIED_LAYER` and `LAYER_RANK` are declared constants with **zero runtime readers**, so the "unclassified" state the file documents is unreachable in both code and store | **FIXED** | two constants that documented behaviour the code never had, removed | `eb81e2173`, `15dc2734d` |
| **EN-T4** | the low pattern rate is a **denominator/reporting** defect, not an inference defect — every name arm in `inferPattern` is gated on `rt === "calls"` | **MEASURED-SOUND** | recorded so a fix is not aimed at inferPattern | — |
| **EN-T6** | no fabricated patterns — every name-based pattern row's deciding segment appears on a stored endpoint name | **MEASURED-SOUND** | recorded | — |
| **EN-T7** | `embedding-spaces.ts` reads no enrichment at all, contrary to the lane's brief — it is a pure embedding-space selector over `brain_semantic_embedding` counts | **MEASURED-SOUND** | the brief was wrong, not the code | — |
| **EN-T8** | the T1 follow-up skip-guard fix holds in both directions: a row whose metadata is unchanged but whose `context` COLUMN is NULL is re-enriched, and a second pass over a fully-covered store is a no-op | **MEASURED-SOUND** | both directions verified | — |
| **EN-T9** | the pattern vocabulary is complete and `di_injection`'s absence is a declared structural zero — all 8 declared values are representable, 7 observed | **MEASURED-SOUND** | recorded | — |
| **EN-T10** | **NOT a new defect:** 2,827 rows carry `criticality`/`frequency` while `target_symbol_id IS NULL` — the K4 law's exact shape — but this is the K11 delete-orphan case | **cross-check** | recorded so it is not re-filed | — |

---

## 10. Wave 5 — gate lane (GT-N1–GT-N8, GT-S1–GT-S4)

Lane at `HEAD e514ff9fe` (`bb 0.2.4`). Scope: defects in the verification gates themselves. Population:
742 verifier files.

### 10.1 GT-N1 — the ONE gate whose job is to census the gates cannot see 84.5% of them

`gate_lint`'s `scanLaneScripts` walks only the 11 directories named in `gate-registry.json#lanes`; every
verifier outside those 11 is never scanned for G1 (owns no record), G4 (carries no can-fail proof), G5
(wired into no tier), G6 (undeclared env var) or G7 (dynamic-import TDZ). So the meta-gate reports a
clean census over **115 of 742 files** and prints PASS.

`script/m61/gate_lint.ts:123-161` — `scanLaneScripts(lanes)` loops `for (const lane of lanes) { const dir =
path.join(ROOT, "script", lane) … }`. Lane list: `["m24","m25","m26","m27","m28","m29","m42","m44",
"m53","m55","m61"]` (11 entries). Measured against the same file list the gate uses: **742** verifiers on
disk, **115** inside a registry lane, **627 (84.50%)** outside every lane and therefore never scanned.
Unscanned by lane: `m14` 84, `m13` 83, `m60` 25, `m62` 22, `m21` 22, `m15` 19, `m20` 19, `m22` 14,
`m64` 13, `m40` 12, `m48` 12, `m49` 12, `m50` 11, `m59` 11, plus 25 loose `script/verify-*.ts`. Neither
G1's `candidateGates` (`:362`) nor G5's loop (`:471`) can ever see a file `scanLaneScripts` did not return.

**The prescribed fix is a filesystem census, not a longer lane array:** enumerate
`script/**/verify-*.{ts,mts}` from disk and treat the 11 lanes as *attribution hints*, not as the
population, with any un-attributed verifier landing in the report as a named, countable residue (the
`declaredNonGates` mechanism at `:347` already exists). **Adding the missing lanes to the array alone
would hide the next lane's omission exactly as the current array hid m59's.** After the fix the census
boundary is declared and the original 115/742 claim is corrected (`da89c3cd7`).

### 10.2 GT-N2 — ten m59 gates wired into no tier, two of them deterministically RED

Measured by name, twice each (`unset TMPDIR SQLITE_TMPDIR`, `timeout 400`):

```
npx tsx script/m59/verify-865-metadata-survival.ts   → 9/12 checks passed, 3 FAILED
                                                       run1 EXIT=1  run2 EXIT=1
npx tsx script/m59/verify-868-js-oracle-decorator.ts → #868 acceptance item 3: NOT met
                                                       run1 EXIT=1  run2 EXIT=1
```

Not flaky: identical failure lines and identical exit codes on both runs. Wiring against both chains plus
the suite runners: `verify-language-surface.ts` → in `verify`; the other **10** m59 verifiers → in
neither chain, in no suite runner, and `declaredOnDemand` contains **none** of them. So the residue is
**10 un-wired gates, 2 of them RED**, and the registry reported it as zero. **FIXED** — both m59 gates are
green on corrected predicates (`0cc114e3e`).

The failing checks, named so the fix is auditable: `1c` (merged rows are also enrichment records — 3 of 9
role-bearing rows lost `role`), `3c` (re-run frequency disagrees with the DB in-degree: row says
`one_of_2`, DB says `one_of_3`), and `4` (the survival predicate does not convict the wholesale write:
17 analyzer key-instances → 4 after the mutant, so the mutant SURVIVES).

### 10.3 GT-N3–GT-N8 — the tautology family, one more time

| id | defect | state | measured evidence | commit |
|---|---|---|---|---|
| **GT-N3** | `verify-868`'s "second direction" guard assigns its result to a variable nothing reads — the anti-blanket-suppression leg is dead code | **recorded** | `script/m59/verify-868-js-oracle-decorator.ts:132` — `const analyzerReadsDecoratorArg = Object.keys(res?.symbols ?? {}).length >= 0`. A tautology (`x.length >= 0` is true for every array) **and** the binding is never referenced again (`grep -n` → exactly one hit, the declaration). The header at `:21-25` states the ordinary-call leg is what makes the guard non-blanket; no `check(...)` consumes it | — |
| **GT-N4** | The `--integrity` help string still says "12-point" and THREE gates that read help surfaces all pass | **FIXED** | live built CLI: `node bin/bb health --help` → `--integrity  run the 12-point index integrity check`. True roster from the same build: `integrity: 74% (3 errors, 2 warnings, 19 scored + 1 informational checks)` — understated by **7** (12 declared vs 19 actual scored; 20 with the informational one). The three help-parity gates were GREEN: `verify-help-parity` audits flag tokens and wrapped-description shape, not semantic truth; the one assertion that does check the phrase is scoped to the tool descriptor, not the CLI option string. **The lesson: fix the carrier that actually rotted — option descriptions — and do not change 12→19, because a number in prose is the defect and it will drift again** | (this wave) |
| **GT-N5** | `verify-evidence-governance`'s "bounded sampling" check is a pure tautology: `sampled === false \|\| unknowns.length >= 0` is true for every possible input | **REAL** | `script/verify-evidence-governance.ts:68`. The second disjunct cannot be false, so the check reduces to the first — and the first is exactly the property the fixture does not hold: the gate calls `testQuality(projectId, { maxFiles: 1 })`, so `sampled` is `true` whenever the fixture has more than one file. Exhaustive evaluation over `{sampled: true\|false} × {unknowns: [], [1], [1000×1]}`: predicate **false for 0 of 6** inputs. The check therefore passes for the *opposite* of the label it prints | — |
| **GT-N6** | `verify-language-tool-matrix`'s "predicate can fail" negative control cannot fail — `missingFixtures.length === rows.length \|\| missingFixtures.length >= 0` | **REAL** | `script/verify-language-tool-matrix.ts:543`. The right operand is true for every array, so the disjunction is a constant `true`. The detail string concedes it ("the missing-fixture check above is the strict form") — i.e. this entry adds no evidence, it only increments `negativeCases`, which is the number `gate_lint`'s G4 reads as the can-fail proof | — |
| **GT-N7** | Two gates IN the chain cannot fail: they compute a `checks`/`passed`/`failed` verdict, print it, and have **no exit mechanism anywhere** | **FIXED** | `script/m16/verify-tool-runs.ts` and `verify-edit-real-repo.ts`: `grep -cE 'process\.exit\|exitCode'` → **0** in both; both end `await main()`. They pass G5's can-fail scan because the scan only proves *some* exit exists; these two have none at all, and the chain runs them at segments 164 and 166, well before the RED lint at 361 — so their failure mode is permanent silence. Measured twice: `V1: VERIFIED (5/5 passed, 0 negatives)` / `X1: VERIFIED (3/3)` / `P1: VERIFIED (5/4 passed, 0 negatives)` → `EXIT=0 both runs`. Nothing downstream reads the emitted JSON (`grep` outside `script/m16/` → **0 hits**). **The numerator inversion is the tell:** `total = passed + negativePassed` counts the negative leg in the numerator while `checks` does not count it in the denominator, so the gate prints **5/4 passed** and writes `{"checks":4,"passed":5}` — a `passed > checks` record is a self-declaring can-fail proof that cannot be true | `360bab662` |
| **GT-N8** | The meta-gate that exists to catch always-exit-0 gates (`m62/verify-gates-can-fail.ts`) is itself **UN-WIRED** — in no chain, no suite runner, not in `declaredOnDemand` | **REAL** | G-T1 records it as *unreachable behind* the RED lint, but unreachability is a shorter-lived defect: this gate is not behind anything, it is in neither chain, so even fixing G-T1 would not run it. Its own comment at `:52-59` claims "Measured at HEAD: it IS wired — `script/m62/verify-suite.mts:62` runs it", and that claim is stale for the npm chains. `script/m62/verify-gates-can-fail.ts` → `verify: false`, `verify:fast: false`, `declaredOnDemand: false`; `grep -c 'verify-gates-can-fail' package.json` → **0**. Run by name it PASSES (`GATES CAN FAIL: PASS`, `EXIT=0` twice) — a working gate nothing invokes | — |

### 10.4 GT-S1–GT-S4 — measured-sound, recorded so absence is distinguishable

| id | finding |
|---|---|
| **GT-S1** | **Every wired gate can actually fail.** Of the **369** verifiers named by the two chains, all 369 either set an exit code directly or call a harness whose `emit()` sets one. The specific worry — the 58 m13/m64 gates carrying `check(` but no `process.exit` of their own — is disproved: `script/m13/harness.ts:222-225` is `emit(): never { … process.exit(doc.summary.failed === 0 ? 0 : 1) }`, and all 58 end in `harness.emit()` |
| **GT-S2** | **The empty-`catch {}` sites are cleanup, not silent skips.** All **19** wrap `rmSync(...)` on a fixture directory in a `finally` block. None wraps an assertion |
| **GT-S3** | **The m59 envelope helper is correct** and the top-level-read defect it was written for is not still present. Only 2 gates read `parsed.callers`/`nodes` at the top level, both the visualize JSON CLI output; the five m59 gates that were patched all route through `script/m59/tool-envelope.ts` |
| **GT-S4** | **No gate indexes this repository's real project DB.** Every m59 gate sets an isolated `BB_DATA_DIR`, and the two gates that index a real corpus both spawn with `env: { …process.env, BB_DATA_DIR: DATA }` on a scratch dir. Stated with the caveat that this is a static read, because this lane deliberately ran no `bb index` |

---

## 11. Wave 5 — indexer lane (IX-T1–IX-T8)

Lane at `HEAD e514ff9fe`, read-only. Ground truth restated (measured by the lead on the same store, not
re-derived): files **7,405**, symbols **216,173**, relationships **785,133**, imports **33,183**,
embeddings **214,192**, taint **0**, cross-language **2**, syntax-error files **113**, health
`overallHealth 74` / `verdict broken` / `healthy false`, **20** checks (15 ok / 3 error / 2 warn),
`status partial`, **6** parse timeouts, `tsc` **0** errors, disk **22 G** free / **95%** used. **The store
was LIVE under this lane** — a sibling reindex ran while these probes were taken, which is why every
decisive measurement below is a pair taken in the same minute.

| id | defect | state | measured evidence | commit |
|---|---|---|---|---|
| **IX-T1** | The owner-resolution fallback writes an owner whose recorded span does not contain the child, and the store accepts it — **15,293 of 104,914 owner references (14.6%)** fail the very enclosure test the code's own comment says the pass exists to enforce | **FIXED** | `buildStoreableSpans` puts `start`/`end` on every candidate, and `enclosingNonContainerSpanId` enforces `sp.start < start && sp.end >= end`. But the sibling arm that resolves a NAMED parent takes the candidate **by name alone** (`nameToSymbol.get(_ownerName)`) with **no** containment predicate — so the two arms of the same block disagree about the contract, and the weaker arm wins whenever a name resolves. Census, two identical runs: `owned=104914 non_enclosing=15293 cycles_rows=24 cycles_pairs=12 self_reachable=24`. Split: owner ends **before** child starts **15,065**; owner span **inside** child (inverted — the child recorded as owning its own ancestor) **12**; owner strictly **after** child **216**. By language: `markdown 14,474`, `typescript 388`, `yaml 331`, `php 15`, `sql 12`, `protobuf 10`, `erlang 9`, `rust 9`. **An owner must contain its child** — fixed at the writer | `ab39aadea` |
| **IX-T2** | Consequence in the graph: **12 two-node owner cycles**, and the containment walk has no cycle guard, so `enclosingNonContainerId` can return a symbol from inside a cycle's own subtree and `bb_graph`/`bb_impact`'s member cascade can reach the root as its own descendant | **FIXED** | the 12 cycles are the inverted population of IX-T1 (each pair is `A owns B` **and** `B owns A`), all 12 reachable-self (`self_reachable=24` over 24 rows). Follow-the-chain from `CheckoutFingerprint` reached **21 symbols and included the root itself**. Named pairs include `src/ast/fingerprint.ts` `interface CheckoutFingerprint@207-211` ↔ `property fingerprint@208-208`, and `src/lsp/impact.ts` `interface ImpactResult@153-356` ↔ `property impact@171-171`. **Fixed by the same containment test**; the remaining 6 markdown cycles are legitimate | `fc071ad3d` |
| **IX-T3** | `brain_file.line_count` is published as **1** for a **zero-byte file** — a file that has no line 1 and no content | **REAL** | the size tier at `pool-worker.ts:1569-1592` derives the count by reading the bytes and returns `0` when `bytes === 0` — that branch is correct — but the file still passes through the symbol pipeline and the store writes its `line_count` from a different reading that yields `1`. Live: `validation/tools/bb_patterns/raw/t2b-latency.runs.jsonl` → `size_bytes 0, line_count 1` while `sha256 = e3b0c44298fc1c14` and `wc -c = 0`; the other zero-byte file in the corpus correctly reads `line_count 0`. Minimal fixture through the production entry: `src/empty.jsonl` (0 B) → `line_count 1` with one `module` symbol at `1-1`; `src/empty.ts` (0 B) → `line_count 0` with zero symbols | — |
| **IX-T4** | `source_text` is cut mid-token at 4,000 characters and nothing records the cut — **2,444 capped rows, 1,579 of which end in the middle of an identifier** | **FIXED** | `boundSourceText` slices at `MAX_BODY_SOURCE_CHARS`, so the stored body is a prefix of arbitrary alignment; `metadata.truncated` exists for the *size tier* path but is not written on the ordinary one. Two identical runs: `capped=4000: 2444  annotations-marker: 0  ends-mid-token: 1578`. Sample stored tails: `…'mports exports contains references overr'`, `…'/intelligence/patterns/orphans.ts` `dete'`. **Narrowed:** the 4,000-char/200-line cap was already a known MEDIUM in `docs/indexing/INDEXER-REVIEW.md:231`; what was new is that the cut is **unaligned and unmarked**. Symbol bodies no longer cut mid-identifier | `ed64a7239` |
| **IX-T5** | Owner resolution is **FIRST-WINS** inside a file, so an overloaded or repeated name resolves to the lowest-line declaration regardless of which one the child belongs to | **FIXED** | `nameToSymbol` is populated `if (nm && !nameToSymbol.has(nm)) nameToSymbol.set(nm, s)`, i.e. the first symbol in sorted order (containers first, then by start line), and the by-name arm binds every same-named child to that single row. Corpus: of the 15,293 non-enclosing references, **0** had a covering same-name candidate to prefer — the first-wins choice is unrecoverable from the store, because no enclosing candidate of that name was ever recorded as an alternative. **The fix differs from IX-T1 (a by-span lookup, not merely an enclosure test)** — that is why it was filed separately | — |
| **IX-T6** | the clamp worry was that symbols exceed their file | **MEASURED-SOUND** | every symbol checked against the real file on disk, two identical runs: `sym exceeding file line_count: 1` (and it is IX-T3's zero-byte `.jsonl`), `byte_end<byte_start: 0`, `byte_start>file size: 0`, `byte_end>file size: 0`. `source_text`-carrying rows whose body does **not** start at `line_start` → **0 of 43,808** | — |
| **IX-T7** | the store's id↔row invariant for the owner column | **MEASURED-SOUND** | two identical runs: `dangling owner: 0`, `self-owner: 0`, `cross-file owners: 0`; `PRAGMA foreign_key_check` clean. **IX-T1/IX-T2 are a *semantic* contract violation, not a dangling-reference one** — recorded so the two are not confused | — |
| **IX-T8** | discovery and the ignore/clamp paths | **MEASURED-SOUND** | `discoverIndexableFiles` returned the eligible set with no evidence-dir members; the size tiers (16 MiB full-AST, 1..16 MiB fallback, structural) are consistent with the W1/W2 wording on this corpus (largest indexed file 1.75 MB). 0 files exceed the 16 MiB ceiling, so the fallback tier is not reached here. Recorded so **the absence of a finding is distinguishable from not having looked** | — |

---

## 12. Wave 5 — documentation (DR-T1–DR-T9, C1–C5)

Lane `hunt-docs` (task-32) at `HEAD c9b57ce36`. Scope rule, enforced on every row:

> **A doc is a defect only if a reader following it now does the wrong thing, or believes a number that
> is false.** "The prose is stale" is not a row. Style, length and tone are not rows.

**Census: REAL 9 (DR-T1–DR-T6, DR-T8, DR-T9, and one more) · REFUTED 1 (DR-T7) · MEASURED-SOUND 5
(C1–C5).**

The wave turned on **one measurement**, run twice, byte-identical both times:

```
RUN 1                                          RUN 2
SELECT COUNT(*) FROM                           SELECT COUNT(*) FROM
  brain_semantic_embedding                       brain_semantic_embedding
  WHERE embedding_model =                        WHERE embedding_model =
  'local-word-vectors-v3'                        'local-word-vectors-v3'
  → 0                                            → 0

npx tsx -e "initLocalModel()"  → false         npx tsx -e "initLocalModel()"  → false
```

And the path a keyless user actually takes, twice on an isolated fixture:

```
[retrieval: method=keyword-fallback, queryModel=none, indexModel=none,
 embeddingCoverage=0% (0/56109 symbols embedded in this model space),
 libraryCoverage=16% (9205/56109 across all models),
 reason=no-query-vector, scanned=0/20000, candidates=0]
```

**The local space is provably empty and the code provably cannot fill it.** Every doc that told a reader
otherwise was a defect. DR-T1 was the largest: `docs/indexing/embeddings.md:42-52` told a user that with
no configuration at all, semantic search still works by falling back to built-in local word vectors — so
a reader skipped setup and got keyword search while believing they had semantic search. **DR-T1 closed:
runtime surface at nine sites plus a phantom chain layer, then the documentation** (`58e92207d`,
`7f851209d`).

| id | defect | state |
|---|---|---|
| **DR-T1** | docs tell a reader they can skip setup because a local fallback exists; that fallback was removed | **FIXED** (`58e92207d`, `7f851209d`) |
| **DR-T2** | `docs/EMBEDDINGS.md:61` publishes a read-path decision-table row for a fallback arm that no longer exists — a project below 5% configured-space coverage is compared … | **REAL** |
| **DR-T3** | `docs/EMBEDDINGS.md:29-32` states "the API layer may transparently fall back to local word vectors" — the sentence a reader uses to decide whether a provider outage is tolerable | **REAL** |
| **DR-T4** | `docs/BB_ASK.md:159-160` documents the exact `[retrieval:]` string a caller sees when the provider times out, and the string it documents cannot be emitted (it says "fell back …") | **REAL** |
| **DR-T5** | `docs/indexing/embeddings.md:69-75` quotes `bb doctor` output verbatim as the thing a user will see — and that exact string is never printed | **REAL** |
| **DR-T6** | `docs/indexing/embeddings.md:49-50` documents the removed model with two code citations that are both wrong (`engine.ts:49` for the model constant) | **REAL** |
| **DR-T7** | `CAMPAIGN-STATE.md:92` and `REQUESTS.md:26` carried "RQ-3 cross-language 18 of 1,191 real hand-offs" | **REFUTED as a docs defect, REAL as a stale-record defect** — the live flagged population is neither 18 nor real (see the T5 verdict). The stale row is fixed by the resolution-audits consolidation, which supersedes both files |
| **DR-T8** | THREE docs state a corpus identity no measurement instant ever had — `docs/tools/bb_graph.md:10` and `:152`, and `docs/GRAPH_ENGINE.md:151-152` pair the 11,440-file count with a symbol count from a different instant | **REAL** |
| **DR-T9** | `README.md:357-358` — the repository's front page — states the removed local fallback as a supported default | **REAL** (the README's own opening was rewritten in this session; the fallback claims are gone) |

**MEASURED-SOUND (C1–C5), recorded so the fix budget does not go here:** `tfidf-v1` is NOT described as
a reachable dense fallback by any current doc; the documented similarity floors exist with the values
claimed; no current doc certifies the store "healthy" or claims "all gates green"; `docs/BB_ASK.md`'s
fallback-reason vocabulary is correct and complete; the "205-word vocabulary" figure is accurate about
the artefact even though its space is gone.

---

## 13. What waves 4–5 added to the campaign's rule set

Five rules, each paid for by a wrong number that reached a page:

1. **A prose claim in the writer can outlive three audits.** A1/DB-T1 survived because a COMMENT at
   `pool-worker.ts:2121` asserted a binding that did not exist. The code read as if the fix had landed.
2. **A fix that satisfies one named assertion does not necessarily turn its gate green** (G-T10). The
   gate's own exit code is the only thing a chain reads — re-measure the exit code, not the predicate.
3. **A convergence of lanes is evidence, not noise.** A1 (wave 4), DB-T1 (wave 5) and the wave-2 "four
   exact zeros" are one row found three ways. When three independent lanes file the same shape, the
   shape is real and the fix budget belongs there.
4. **A tautology has many spellings.** `x.length >= 0`, `sampled === false || unknowns.length >= 0`,
   `missingFixtures.length === rows.length || missingFixtures.length >= 0`, `const v = expr.length >= 0`
   assigned to an unread binding. The detector that polices tautologies (S1) was itself blind to the
   dominant shape and pointed at 12 of 2,354 files.
5. **Distinguish "measured-sound" from "not looked".** Every wave-4/5 lane recorded what it checked and
   found *sound* with the same specificity as what it found broken (IX-T6/7/8, GT-S1–S4, EN-T6–T10,
   E-T5/6/8). That is what makes an absence of a finding mean something.
