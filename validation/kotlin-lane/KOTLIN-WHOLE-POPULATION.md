# KOTLIN — WHOLE-POPULATION AXIS B VERIFICATION

Checker: `validation/kotlin-lane/verify_kotlin_whole_population.py`
Store: `.tmp-un3/kotlin/projects/a2e32d4ed2e5c742f38952967c3feb7ca4803a3b/brain.db` (status `complete`)
Corpus: `.corpus3/kotlin-exposed`

## Result — 0.001%, and the checker was wrong twice before the store was

| | value |
|---|---:|
| `brain_relationship` total | 152,866 |
| resolved | 115,348 |
| examined, Kotlin-source rows | 108,597 |
| **decided** | **104,750** |
| **WRONG** | **1 (one)** |
| **wrong rate** | **0.001%** |
| UNVERIFIABLE | 3,847 (3.54%) |

The published figure was `0.00% of 1,169` — a **1.0% sample**. This is the whole population.

## Per type

| type | resolved | OK | WRONG | UNVER | decided | rate |
|---|---:|---:|---:|---:|---:|---:|
| calls | 47,336 | 47,335 | **1** | 0 | 47,336 | 0.002% |
| contains | 21,345 | 17,509 | 0 | 3,836 | 17,509 | 0.000% |
| references | 17,471 | 17,471 | 0 | 0 | 17,471 | 0.000% |
| uses | 7,997 | 7,986 | 0 | 11 | 7,986 | 0.000% |
| imports | 6,818 | 6,818 | 0 | 0 | 6,818 | 0.000% |
| instantiates | 3,575 | 3,575 | 0 | 0 | 3,575 | 0.000% |
| exports | 1,870 | 1,870 | 0 | 0 | 1,870 | 0.000% |
| extends | 1,800 | 1,800 | 0 | 0 | 1,800 | 0.000% |
| implements | 221 | 221 | 0 | 0 | 221 | 0.000% |
| decorates | 164 | 164 | 0 | 0 | 164 | 0.000% |

`overrides` does not appear: **2,702 rows, 0 resolved — and that is the CORRECT outcome, not a gap.**
Measured by policy on the stored rows:

| policy on the row | rows |
|---|---:|
| `refused-override-self-edge` | 2,685 |
| (none) | 17 |

2,685 of the 2,702 were bound to **themselves** — an override pointing at its own declaration is
structurally impossible, so refusing them is a correction, not a loss. The remaining 17 were never
resolved. The type therefore has essentially no verifiable population, and that is stated as a fact
rather than rounded to a clean zero in the rate table.

## TWO CHECKER DEFECTS FOUND BY READING THE SAMPLES — 7,611 false WRONGs, then 12

**Bug 1 — trailing lambdas are calls (7,611 false WRONGs).** The first version accepted only `(` and
`<` after the target name. In Kotlin `f { }` is a call: the lambda is a trailing argument.

```
transaction {                       buildSrc/.../TestDbDsl.kt
dependencies {                      buildSrc/.../TestDbDsl.kt
db.dialects.map { dialect ->        buildSrc/.../TestDbDsl.kt
nested(db.container).apply { ... }
UsersTable.insert { ... }
```

**Every one of the 7,611 was an artifact.** Adding `{` to the accepted followers moved the rate from
**7.266% → 0.012%**.

**Bug 2 — backtick-quoted identifiers (12 false WRONGs).** Kotlin allows test names with spaces:

```
`_transaction repetition works even if rollback throws exception`(::ExceptionOnRollbackConnection)
```

The target name contains spaces and is wrapped in backticks, so what follows the bare spelling is the
**closing backtick**, not `(`. My first fix tried the wrapped spelling as a *fallback* — and it never
ran, because `occurrences()` already found the bare name inside the backticks and returned non-empty.
**Precedence had to be reversed**: the wrapped spelling is tried first. 13 → **1**.

Both defects were found by reading wrong_samples, not by reasoning about the code. That is now the
eighth and ninth time in this campaign that the checker was wrong before the store was.

## The one remaining WRONG is REAL

```
exposed-core/.../BatchUpdateStatement.kt:31
    val set2 = lastBatch!!.second.keys
  bound to `keys`, symbol_type = PROPERTY
```

`keys` is a `Map` property, not a function. A `calls` row asserting a call to it is wrong. This is one
instance of a class the fleet should refuse: **9,026 `calls` rows in this store are bound to a target
whose `symbol_type` is `property`, `variable` or `constant`** — a non-callable kind. Widening the
checker to judge that class is the next step, and it is recorded rather than folded into a rate that
currently rests on one row.

## Method notes

- The oracle is the CORPUS. `brain_symbol` supplies identity only (name, file, line, kind, owner) and
  never a verdict — three lanes in this campaign built their oracle from `brain_symbol` itself and
  could not fail (elixir 2,907/2,907, swift 13,133/13,133, clojure 12,874/16,586).
- UNVERIFIABLE is never counted as OK. The 3,836 `contains` rows that could not be decided are the
  owner-link absence, and 3.54% overall is stated in every reading of the rate.
- The rate is over Kotlin-**source** rows only. 6,751 resolved rows whose source file is not Kotlin are
  excluded and counted.

## Limits

1. `overrides` (2,702 rows) has **zero** resolved targets and is entirely unverified.
2. Name-presence is necessary, not sufficient: the checker does not verify which overload a call site
   selects, nor whether the receiver's static type actually declares the member.
3. One corpus (`Exposed` ORM, 985 `.kt` files).
4. The 9,026 calls-to-non-callable rows are a measured defect class this instrument does not yet judge.
