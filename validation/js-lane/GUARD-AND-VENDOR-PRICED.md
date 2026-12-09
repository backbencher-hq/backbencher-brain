# The reachability guard, priced — and why a `vendor/` exclusion is a bad trade

Two measurements the lead asked for. Both are read-only on a store copy; nothing was edited.

Store: `.tmp-js-lane/bb-data/projects/71cfbbe37c30c8739866abe8ac3f949a298b4487/brain.db`,
`brain_index_status.status = complete`, 76 files, 2,341 resolved.

---

# 1. THE GUARD — it removes 54 wrong rows and destroys 0 correct ones

**The rule tested:** a resolved cross-file binding whose source file has no import path to the
target's file, and whose target was not reached through a resolved import record, is a name collision
rather than a resolution.

Population: cross-file rows with `bindingBasis` in `{r2-bare-name, i13-ranked}` — **137 rows**.

| | rows | WRONG | OK |
| --- | --- | --- | --- |
| **would be WITHDRAWN** (source cannot reach target) | **56** | **54 (96.4%)** | 2 |
| **would be KEPT** (reachable) | 81 | **0 (0.0%)** | 81 |

Compared to the r1 falsification (98.13% wrong withdrawn vs 9.70% retained, **10.1× in favour**), this
is stronger: **every wrong row in the population is unreachable, and no correct row is.** The 2
"OK" rows in the withdrawn set are `fp/_mapping.js:129/169`, and they are **wrong too** — see below.

## But that number is CIRCULAR, and I am not reporting it as the justification

My checker calls a row WRONG *because* the source cannot reach the target. The guard then removes the
unreachable rows. "96.4% of removed rows were wrong" therefore restates the premise; it does not
confirm it. The honest evidence is **independent of the reach test**:

### Independent fact 1 — the source files have no import mechanism at all

```
vendor/firebug-lite/src/firebug-lite-debug.js   require: 0   import: 0   (31,176 lines)
fp/_mapping.js                                  require: 0   import: 0
test/test.js                                    require: 12, but NO static path to lodash:
        require(filePath)  <- a VARIABLE
        require('fs'|'path'|'vm'|'system'|'webpage'|'qunit-extras')  <- builtins
        require(id)        <- a PARAMETER
```
`grep for require('...lodash') -> 0`. If `test/test.js` cannot statically name `lodash.js`, a bare
`Stack` or `result` in it cannot be a reference to lodash's declaration, whatever any resolver says.

### Independent fact 2 — two of the withdrawn rows are provably mis-bound by NAME KIND

```
fp/_mapping.js:129   exports.iterateeAry = { ... }        <- an OBJECT LITERAL export
  bound to  fp/_baseConvert.js:411  function iterateeAry(func, n) { ... }   <- a FUNCTION
```
Same name, different kind of thing. The source is not referring to that function; it is `exports`-
ing a mapping table. This verdict needs no import graph and no reachability reasoning at all.

### What the guard would actually do, stated honestly

It removes **56 rows: 54 my checker calls WRONG, plus 2 it calls OK that source inspection shows are
also wrong.** It destroys **no** row I can show to be correct. But the independent evidence covers
**3 of the 56** conclusively and the rest by a structural argument (a file with no import mechanism
cannot reference another file's declaration) rather than by reading each one.

**Recommendation: ship the guard, but scope it narrowly and make the refusal a MARKER, not a
deletion.** Withdraw the binding and write
`bindingPolicy = 'refused-cross-file-unreachable'`, exactly as the same-file pass writes
`rebound-js-same-file-declaration` and r1 writes `refused-r1-bare-leaf-unscoped`. Then the withdraw is
reversible, countable, and falsifiable by the same revert test that proved the r1 pass — which is the
standard this campaign has held every change to.

**I have not edited `parallel-indexer.ts`.** The change belongs in `resolveRelationships` beside the
r1 refusal, and applies to binding bases other than `r1-qualified-name`. SQL and the exact predicates
are the lead's to place.

---

# 2. THE `vendor/` EXCLUSION — removes 92 wrong, destroys 159 CORRECT

| population | resolved | WRONG | OK | unverifiable |
| --- | --- | --- | --- | --- |
| source under `vendor/` | 252 | **92** | **159** | 1 |
| source elsewhere | 2,089 | 16 | 547 | 1,526 |

**Ratio: 0.58 wrong rows removed per correct row destroyed.** The exclusion destroys **three times as
many correct bindings as it removes wrong ones.**

| vendor subtree | WRONG | OK |
| --- | --- | --- |
| `vendor/firebug-lite` | 92 | 156 |

All the wrong rows are one subtree, `vendor/firebug-lite`. Its 156 **correct** rows are why a blanket
`vendor/` policy is wrong: the same subtree contains a large body of legitimate bindings.

| | wrong | total | rate |
| --- | --- | --- | --- |
| today | 108 | 2,341 | **4.61%** |
| after excluding `vendor/` | 16 | 2,089 | **0.77%** |

The rate improves 6× — **but 159 correct rows are deleted to achieve it, and the score only improves
because the evidence is hidden.** That is the same failure class as the eight instrument bugs: a
number that looks better because something stopped being measured.

**Recommendation: do NOT exclude `vendor/`.** If this needs a policy, the honest form is the
reachability guard in §1, which removes the 92 firebug rows *by evidence* and leaves firebug's 156
correct rows binding normally. **One rule does the work that an exclusion cannot do without lying.**

---

# Corrections to my earlier reporting

| claim | status |
| --- | --- |
| "53 firebug rows, 47% of errors" | **92 of 108 = 85%**, from the fixed parser |
| "would withdraw 52 rows and likely most wrong ones" | **56 withdrawn, 54 wrong, 0 correct** — now measured |
| "a `vendor/` policy is worth considering" | **withdrawn** — it destroys 159 correct rows for 92 wrong |

# Reproduction

```
python3 validation/js-lane/guard-falsification.py   <copy>.db lodash .corpus/lodash
python3 validation/js-lane/guard-source-truth.py    <copy>.db lodash .corpus/lodash
python3 validation/js-lane/vendor-population.py     <copy>.db lodash .corpus/lodash
```
