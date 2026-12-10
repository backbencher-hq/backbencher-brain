# SCALA — WHOLE-POPULATION WRONG RATE

**Request id `B-12`.** One of three languages (`scala`, `solidity`, `r`) the owner named that §21
declared complete while holding **no wrong-rate at all**. A 5,712-line analyzer existed
(`src/ast/real-scala-analyzer.ts`); no row had ever been judged.

**Date:** 2026-12-10 · **Corpus:** scalatra (`.corpus3/scala-scalatra`, 235 `.scala`) ·
**Store:** `.tmp-scala-lane/…/brain.db` — `status=complete`, 281 files, 4,695 symbols, 19,874 edges.

**Result: 1 WRONG of 6,725 decided = 0.015%.** UNVERIFIABLE 203 (2.93%), never counted as OK.

| type | resolved | OK | WRONG | UNVER | decided | rate |
|---|---:|---:|---:|---:|---:|---:|
| contains | 3,846 | 3,678 | 0 | 168 | 3,678 | 0.000% |
| calls | 1,422 | 1,422 | 0 | 0 | 1,422 | 0.000% |
| references | 830 | 830 | 0 | 0 | 830 | 0.000% |
| instantiates | 316 | 316 | 0 | 0 | 316 | 0.000% |
| uses | 286 | 284 | **1** | 1 | 285 | 0.351% |
| extends | 99 | 99 | 0 | 0 | 99 | 0.000% |
| overrides | 98 | 65 | 0 | 33 | 65 | 0.000% |
| mixes_in | 23 | 23 | 0 | 0 | 23 | 0.000% |
| exports | 6 | 6 | 0 | 0 | 6 | 0.000% |
| implements | 2 | 1 | 0 | 1 | 1 | 0.000% |
| **TOTAL** | **6,928** | **6,724** | **1** | **203** | **6,725** | **0.015%** |

---

## 1. Scala contradicts Solidity on every semantic axis, and the rules were measured

This is the **fourth** time in this campaign that a rule had to be measured per language rather than
reused. `overrides` is the sharpest case:

| type | what the target IS in Scala (measured) | the rule that follows |
|---|---|---|
| `overrides` | **a METHOD** — 94 method, 3 property, 1 constant of 98 | the line must carry `override` AND name the target |
| `extends` | a **TYPE** — 73 interface, 21 class, 5 module of 99 | the target must be named in the `extends`/`with` clause |
| `calls` | mostly `def`, but **88 resolve to a `val`** | a Scala `val` of function type, and any `apply`-bearing value, is invoked as `v(...)` |
| `imports` | never resolved — **0 of 374** | nothing to judge; reported as 0, not as clean |

**In Solidity an `overrides` row names its SUPERTYPE's contract. In Scala it names the overridden
METHOD.** The directions are opposite. Copying the Solidity rule here would have refused all 94
correct `overrides` rows as wrong.

---

## 2. The checker was wrong twice, and both were found by reading its own output

| # | defect | rows mis-scored | fix |
|---|---|---:|---|
| 1 | accepted only `(` as a call shape | **24** | Scala's most common call form is the **brace lambda** `f { ... }`: `onCompleted { _ => }`, `wrapped.foreach { case ... => }`, `postExample {`. This is the Kotlin lane's `f { }` defect recurring in a different syntax |
| 2 | read the supertype span from the **target's** line, not the source's | **49** | the row's `line_number` is the SOURCE's declaring line (measured: 201 of 222 cite the source, 3 the target). Using the target's line pointed at the wrong declaration — every `case object Get extends HttpMethod` was being read at `HttpMethod`'s own trait line |

Before the fixes the checker reported **0.375%**; after, **0.015%**. A 25× overstatement.

---

## 3. Falsification — PASS on all three arms, first attempt

| arm | what it proves | result |
|---|---|---|
| **PLANT-TARGET** | 200 OK rows repointed at a different-named declaration | **98 caught as WRONG, 102 refused as UNVERIFIABLE, 0 false passes** |
| **PLANT-TEXT** | 200 OK rows whose cited evidence line was blanked in a corpus copy | **200/200 stopped reading OK, 0 false passes** |
| **CONTROL-OPEN** | unplanted re-read must reproduce the baseline | **6,928/6,928 verdicts identical** |

```
FALSIFICATION: PASS  (target=PASS, text=PASS, control=PASS)
```

The high refusal count (102 of 200) is a property of this corpus, not a weakness: a repointed row
whose source line does not contain the new name is refused rather than caught, because the check
cannot vouch for a name it cannot see. The **0 false passes** is the load-bearing number.

---

## 4. The one real defect

```
specs2/src/test/scala/org/scalatra/test/specs2/ScalatraSpecSpec.scala:11
    return 'Hello, world.' $e1
    bound to `e1` (method), declared on line 25 as `def e1 = get("/") { ... }`
```

This is a **specs2 string-interpolation example** — `$e1` inside an s-string is an interpolated
expression referring to a `def` in the same class. The row resolves to a member declared **14 lines
later**, and the identifier does not appear as a bare name on the row's line (it appears inside the
string literal as `$e1`). Whether the correct verdict is `OK` (the reference is genuine) or `WRONG`
(the citation line is wrong) depends on whether `line_number` is meant to be the *reference site* or
the *declaring member*. Recorded rather than asserted either way — one row is below the resolution of
this instrument's contract.

### Still open

- **Fixing this row is not done here.** One row; the correct treatment is a decision about the
  citation contract, not a bug fix.
- **`contains` is 100% by construction.** 3,678 of 3,678 read OK because the test is the owner link
  in the store, which is what `contains` *means*. Not a correctness claim about the corpus.
- **`overrides` UNVERIFIABLE is 33 of 98 (34%).** These are declarations whose line carries no
  `override` modifier — Scala allows overriding without the keyword in some positions, so the row may
  be correct and undecidable from this line alone. Stated, not smoothed.

---

## 5. Reproduce

```bash
python3 validation/scala-lane/verify_scala_whole_population.py \
  --db .tmp-scala-lane/projects/2db92933446c333326f1705578bf334f4982f562/brain.db \
  --corpus .corpus3/scala-scalatra --json validation/scala-lane/results.json

python3 validation/scala-lane/falsify_scala_checker.py \
  --db .tmp-scala-lane/projects/2db92933446c333326f1705578bf334f4982f562/brain.db \
  --corpus .corpus3/scala-scalatra --n 200 \
  --json validation/scala-lane/FALSIFICATION.json    # exit 0 = PASS
```
