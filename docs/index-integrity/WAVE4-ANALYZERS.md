# Wave-4 NEW defects — ANALYZERS / extraction (standing review)

Adversarial defect hunt in the **ANALYZERS** department. This is a review lane: every row is a
measured finding, not a fix.

Read first, so nothing below re-files a settled item: `DEFECT-LEDGER.md` (131 rows, A–L + R),
`WAVE1-NEW-DEFECTS.md` (W1–W21), `WAVE3-NEW-DEFECTS.md` (W22–W26), `WAVE4-DOCS-DEADCODE.md`,
`WAVE4-TEST-GATES.md`, `WAVE4-SCRIPTS.md`, `WAVE4-QUERY-TOOLS.md`, `REQUESTS.md`,
`CAMPAIGN-STATE.md`, `T5-CROSS-LANGUAGE-VERDICT.md`, `WAVE-2-SYMBOL-COLUMNS.md`.

**Already settled — not re-filed here:** non-code-file extraction (G1 pinned contract) ·
coverage/vectors 215,282 of 215,525 (W7 by design) · `confidence` 459,735 of 463,461 at exactly
0.9 (documented literal) · cross-language 18 of 18 fixtures (T5) · context non-null now
535,621 = 68.34% (`8bda1014d`) · `is_declaration` near-absent (**E2**, already an open ledger row —
A2 below touches the same column but reports a *different* fact and does not re-file E2).

Measurement target: project `1d3d57103be91b8f9716d70199fe28a3f39245d9`, DB **read-only** via
`sqlite3.connect('file:/home/ishaq2321/.bb/projects/1d3d57103be91b8f9716d70199fe28a3f39245d9/brain.db?mode=ro', uri=True)`.

**Quiet window honoured on every run.** `unset TMPDIR SQLITE_TMPDIR` before every command;
`ps -eo args | grep -E 'bin/bb (index|tool)' | grep -v grep | wc -l` = **0** confirmed before each
of the two measurement passes. No `bb index` was run. No DB copy was made. No file outside this
one was modified.

Store at measurement: **216,173 `brain_symbol` rows**, **7,405 `brain_file` rows**,
**785,133 relationships**, **33,183 imports**, HEAD `55cb21a4f` (findings first reproduced at
`d1b58926f`, re-verified unchanged at `55cb21a4f`).

**Request provenance.** No row below cites an `RQ-n` from `REQUESTS.md`. All rows were found by
this reviewer, not asked for by the owner, so `request` = `—` on every row.

---

## Summary census

| bucket | count | ids |
|---|---|---|
| analyzers — a field published but never bound by the store | **1** | A1 |
| analyzers — one column answering two different questions | **1** | A2 |
| analyzers — fields checked and holding (bounds A1) | **1** | A3 |
| **total rows** | **3** | |

| verdict | count | ids |
|---|---|---|
| **REAL** | **2** | A1, A2 |
| **MEASURED-SOUND** | **1** | A3 |
| REFUTED | 0 | |
| stillOpen (subset of REAL) | **2** | A1, A2 |

| severity | count | ids |
|---|---|---|
| **HIGH** | 1 | A1 |
| **MEDIUM** | 1 | A2 |

---

## The defect class these rows share

> **A field publishes a value it never measured** — or, its mirror, **one column is read as the
> answer to two different questions**, so a consumer that asks one of them gets the other.

In A1 the store holds *nothing*: three columns are `NULL` on every one of 216,173 rows, while the
documented remedy names them as bound. In A2 the store holds a *real* value, but the column means
"exported" for declaration kinds and "access modifier" for member kinds, and the one consumer that
reads it asks "is this exported?".

Both are the same failure as the campaign's named class (L1/L2 health score, D10 `confidence`
literal, K2 `frequency` as in-degree): **the field's label and the field's content are two
different populations.**

---

## The rows

### A1 — REAL, HIGH

**The three boolean columns `is_override`, `is_getter`, `is_setter` are `NULL` on 216,173 of
216,173 symbols (0.0000%), because the store's only `INSERT INTO brain_symbol` does not name them.**

The mapper at `src/ast/pool-worker.ts:2110-2112` sets them:

```
2110  if (m.isOverride === true) out.isOverride = true
2111  if (m.isGetter === true) out.isGetter = true
2112  if (m.isSetter === true) out.isSetter = true
```

but those three assignments sit at indent 12, **inside the `metadata: (() => { … })()` closure that
opens at `src/ast/pool-worker.ts:1995` (indent 10) and returns its own object at `:2155`**. So they
land in `metadata` — which the INSERT serialises into `annotations` — and **never in the top-level
record**.

The only `INSERT OR REPLACE INTO brain_symbol` in `src/` is `src/ast/parallel-indexer.ts:4533`,
and its column list (`:4542`) names **31 columns including `api_contract_path`, `is_async`,
`is_static`, `is_abstract`, `generic_parameters`, `docstring`, `source_text`, `scope_kind`,
`is_declaration`, `super_types`** — and **none of `is_override`, `is_getter`, `is_setter`**
(`grep -c 'is_override' src/ast/parallel-indexer.ts` = **0**). The INSERT binds 31 values at
`:5537-5600`, so the arity is consistent; the three columns are simply not in it.

**Controlled proof that the loss is at the INSERT, not earlier.** The value demonstrably crosses
the worker: `SELECT COUNT(*) FROM brain_symbol WHERE annotations IS NOT NULL AND
json_extract(annotations,'$.isOverride')=1` = **7**. For those same 7 rows,
`SELECT COUNT(*) … AND is_override IS NULL` = **7 of 7**. The value reached the store layer and the
column still did not receive it — the one-hop-short seam, measured.

Denominator: **216,173 `brain_symbol` rows** for the project above. Witness rows
(`annotations.isOverride=1`, `is_override` NULL): `describe` / `method` @
`fixtures/wave2-symbol-cols/inherit.ts`; `M` / `method` @ `script/m14/tmp/csdeep19-N1..N6.cs`
(6 rows). `isGetter` present in `annotations` on **2** rows, `isSetter` on **0**.

**The comment above the allowlist states the opposite of the code.** `src/ast/pool-worker.ts:2119-2123`
claims: *"these four keys are PUBLISHED … and BOUND (`parallel-indexer.ts`'s INSERT names
`is_override`, `is_getter`, `is_setter`, `api_contract_path`)"* — it names **one of the four**.
The same false claim is recorded durably at `docs/index-integrity/WAVE-2-SYMBOL-COLUMNS.md:180-183`
(§5), which says the allowlist was the break point and the INSERT binds all four. The allowlist half
was fixed; the INSERT half was not, and §5 therefore records a repair the store does not show.

**The existing gate cannot see this — by construction.** `script/m14/verify-worker-metadata-seam.ts`
is the gate §5 cites. `grep -cE 'sqlite3|brain\.db|SELECT' script/m14/verify-worker-metadata-seam.ts`
= **0**: it never opens a database, so it asserts only on the worker's return value. It is GREEN on
both runs (`✓ worker metadata seam: isOverride / isGetter / isSetter / apiContractPath survive the
worker boundary`, exit 0) while the columns are 0. It proves the mapper carries the keys; its name
claims the columns survive. Those are different questions.

Measured, twice, in one quiet window, byte-identical:

```
is_override         non-null 0
is_getter           non-null 0
is_setter           non-null 0
api_contract_path   non-null 38     <- the fourth sibling, which IS in the INSERT
annotations.isOverride=1   7  (all 7 with is_override NULL)
```

Status: **REAL**. Request: `—` (found by this reviewer).

---

### A2 — REAL, MEDIUM

**The `visibility` column answers two different questions depending on symbol kind, and its single
consumer reads it as the one that is only half-populated.**

* For **declaration kinds** (`class`, `interface`, `type`, `function`, `enum`, `namespace`) the
  TypeScript analyzer writes **export status**: `visibility: exportStatus.isExported ? "public" :
  "private"` — **10 sites** in `src/ast/real-typescript-analyzer.ts` (4130, 4221, 4381, 4577, 4622,
  4642, 4675, 4838, 5003, 6652). `private` here means **not exported**, not an access keyword.
* For **member kinds** (`method`, `property`, `constructor`) it writes the **access modifier** at
  `:5064-5072` and `:5304-5312`:
  `if (modifiers.isPrivate || name.startsWith("#")) visibility = "private"; else if
  (modifiers.isProtected) visibility = "protected"`.

Both families land in one column whose DDL comment (`src/brain/brain.sql.ts:77`) documents only
`"public", "private", "protected", "internal"` and says nothing about export.

The consumer, `src/intelligence/documentation/doc-engine.ts:1313`, asks the export question:

```
const exported = symbol.visibility === "export" || symbol.visibility === "public" || symbol.is_declaration === 0
```

**Two of its three disjuncts are provably dead on this store:** `visibility="export"` occurs on
**0** rows (the vocabulary has no `export` value at all — the 6 observed values are `private`
110,834 / `public` 105,310 / `protected` 19 / `internal` 5 / `global` 4 / `external` 1), and
`is_declaration = 0` occurs on **0** rows (it is `1` on 3 and `NULL` on 216,170 — the E2 gap).
The predicate therefore collapses to `visibility === "public"`, which for a member means *access*,
not *export*.

Harm, measured on the subset doc-engine's own query admits (`line_start > 0`, `src/`, TypeScript):
**1,036 of 4,881 member rows (21.2%)** are stored `public`/`export` while their **owner** is stored
`private` (not exported), so they cannot be reached from outside their file yet are rendered in the
"Public symbols" / "Public surface" sections. Witnesses, each checked against source:

* `EventBus.emit` (`public`, `src/bus/global.ts:16`) inside owner `EventBus` (`private`); source
  `src/bus/global.ts:3` is `class EventBus {` with **no `export`** — the owner's `private` is
  correct, the member's `public` is the access modifier, and the two are indistinguishable in the
  column.
* `ScopeManager.getOwnerInfoForDeclaration` / `.popScope` / `.pushScope` (`public`,
  `src/ast/real-typescript-analyzer.ts`) inside owner `ScopeManager` (`private`, declared at
  `:1123` as `class ScopeManager {`, again no `export`).

Corroborating split: **1,348** TypeScript `src/` top-level declarations are stored `private`, but
only **13** of them contain the literal word `private` in their own `source_text` — the other
1,335 mean "not exported". Same column, two meanings, one of them undocumented.

Denominator for the 21.2%: 4,881 member rows (`method`/`property`/`constructor`) in `src/`
TypeScript files with `line_start > 0`. Measured twice, both runs identical (`ts_ambig 1036`).

Status: **REAL**. Request: `—` (found by this reviewer).

---

### A3 — MEASURED-SOUND

**The fields beside A1/A2 were checked and hold — recorded so A1's blast radius is bounded and this
lane does not over-report.** The seam is not broken for everything; it is broken for exactly the
three columns A1 names.

Same 216,173-row population, same quiet window, both runs identical:

```
is_abstract        216,173  (100.0000%)
is_static          216,173  (100.0000%)
is_async           216,173  (100.0000%)
complexity         216,173  (0 values <= 0, 239 distinct)
scope_kind         210,380  ( 97.32%)
return_type        144,834  ( 67.00%)
parameters          28,685  ( 13.27%)
qualified_calls     21,907  ( 10.13%)
annotations         82,424
docstring               89
super_types            137  (44 distinct, every value a valid JSON array)
```

the mapper's sibling keys (`isStatic`/`isAsync`/`isAbstract`, `qualifiedCalls`, `complexity`) all
reach their columns, which is what makes A1 a *specific* omission rather than a general hop failure.

Structural invariants, each **0 violations** over 216,173 rows: duplicate
`(file_id,name,symbol_type,line_start,line_end)` groups **0**; `line_end < line_start` **0**;
`line_end > brain_file.line_count` **0**; `byte_end > brain_file.size_bytes` **0**;
`byte_end < byte_start` **0**; malformed `super_types` (`'[]'` or invalid JSON) **0**;
`source_text` line-span exceeding the published `line_start..line_end` **0 of 44,151** body-bearing
rows. `super_types` witnesses are real heritage (`SqlRepository` → `["BaseService","Repository"]`,
`Rect` → `["IShape"]`).

Status: **MEASURED-SOUND**. Request: `—`.

---

## Notes on method (why these are not wrong reports)

* **No `substr(metadata,1,…)` anywhere.** Every `annotations` read is full-column `json_extract`.
  The earlier false "1,568 missing" came from truncating a 302-byte average; A1's 7-row witness set
  was produced with `json_extract(annotations,'$.isOverride')`, which reads the whole document.
* **No `LIKE` over a join counting join rows.** A2's 1,036 and 4,881 are `COUNT(*)` over distinct
  `brain_symbol` rows; the owner join is on the unique `owner_symbol_id`, not a fan-out.
* **Both passes in a quiet window**, `procs=0` asserted first; all figures byte-identical across
  the two runs.
* **A fixture going GREEN proves nothing about the product.** A1 is that lesson: the one gate that
  names this seam never opens the store, so it reports "survive the worker boundary" — true, and not
  the claim its name makes. A2's witnesses are product files under `src/`, not fixtures.
* **Not a re-file.** `grep -rn 'visibility' docs/index-integrity/` returns one hit (R9, about
  `gravity_score`); no ledger row covers the `visibility` question. The three A1 columns appear in
  `WAVE-2-SYMBOL-COLUMNS.md:29-31` as `0 → 0` with the verdict "blocked, not analyzer — see §5", and
  §5 (`:180-183`) blames the allowlist while asserting the INSERT binds all four. That assertion is
  the defect. E2 (`is_declaration`) is a separate open row and is not refiled — A2 cites its numbers
  only to explain why one disjunct of the consumer predicate is dead.
