# Dart lane — before/after with the denominator contract

**Store:** `.tmp-dart/flutter/projects/701fe119f75be5a354d92d833b7c18df3eebbe5a/brain.db`
**Corpus:** `.corpus3/flutter` (flutter/flutter). **Scoping:** a row belongs to Dart when its
SOURCE symbol's file is `language='dart'` — the analyzer that decides the binding.

Every line closes:

    edges = resolved + external + by_design + GAP

## BEFORE (verified against the whole store)

| kind | edges | resolved | cov% | external | by_design | GAP |
|---|---:|---:|---:|---:|---:|---:|
| uses | 203,098 | 95,423 | 47.0 | 9 | 102,881 | 4,785 |
| calls | 67,501 | 34,672 | 51.4 | 0 | 14,593 | 18,236 |
| contains | 60,103 | 60,091 | 100.0 | 0 | 0 | 12 |
| references | 54,088 | 9,985 | 23.4 | 11,430 | 32,222 | 451 |
| instantiates | 35,753 | 3,658 | 10.5 | 821 | 27,983 | 3,291 |
| overrides | 12,683 | 11,341 | 89.4 | 0 | 1,342 | 0 |
| imports | 10,970 | 8,304 | 75.7 | 0 | 1 | 2,665 |
| extends | 5,728 | 757 | 13.2 | 7 | 4,799 | 165 |
| renders | 1,963 | 36 | 1.8 | 0 | 1,925 | 2 |
| mixes_in | 888 | 178 | 20.0 | 0 | 673 | 37 |
| exports | 881 | 807 | 91.6 | 0 | 2 | 72 |
| implements | 387 | 121 | 31.9 | 8 | 163 | 95 |
| part_of | 32 | 32 | 100.0 | 0 | 0 | 0 |
| **TOTAL** | **454,075** | **225,405** | **51.0** | **12,275** | **186,584** | **29,811** |

Contract check: 225,405 + 12,275 + 186,584 + 29,811 = 454,075 = edges. **PASS.**

## AFTER (restore pass applied)

| kind | edges | resolved | cov% | external | by_design | GAP | delta resolved |
|---|---:|---:|---:|---:|---:|---:|---:|
| uses | 203,098 | 95,791 | 47.2 | 9 | 102,513 | 4,785 | +368 |
| calls | 67,501 | 36,232 | 53.7 | 0 | 13,033 | 18,236 | +1,560 |
| contains | 60,103 | 60,091 | 100.0 | 0 | 0 | 12 | 0 |
| references | 54,088 | 39,738 | 92.9 | 11,430 | 2,469 | 451 | +29,753 |
| instantiates | 35,753 | 30,388 | 87.1 | 821 | 1,253 | 3,291 | +26,730 |
| overrides | 12,683 | 11,341 | 89.4 | 0 | 1,342 | 0 | 0 |
| imports | 10,970 | 8,304 | 75.7 | 0 | 1 | 2,665 | 0 |
| extends | 5,728 | 5,518 | 96.5 | 7 | 38 | 165 | +4,761 |
| renders | 1,963 | 1,949 | 99.3 | 0 | 12 | 2 | +1,913 |
| mixes_in | 888 | 850 | 95.7 | 0 | 1 | 37 | +672 |
| exports | 881 | 807 | 91.6 | 0 | 2 | 72 | 0 |
| implements | 387 | 267 | 70.4 | 8 | 17 | 95 | +146 |
| part_of | 32 | 32 | 100.0 | 0 | 0 | 0 | 0 |
| **TOTAL** | **454,075** | **291,308** | **65.9** | **12,275** | **120,681** | **29,811** | **+65,903** |

Contract check: 291,308 + 12,275 + 120,681 + 29,811 = 454,075 = edges. **PASS.**

Internal coverage **51.0% -> 65.9%** (+14.9 points). The GAP is **unchanged at 29,811** — the
restore moves by_design -> resolved, it does not touch the gap.

## Finding 1 — the GAP is a CORPUS BOUNDARY, not a resolver miss

All 29,811 GAP rows carry **no `bindingPolicy` at all**, and **every one** names a target with
**zero declarations in the store**.

The store indexed **1 package of the 26 present on disk** (2,904 of 5,736 `.dart` files):

    29,464 of 29,811 (98.8%)  source file imports a package that was NEVER INDEXED
       347 of 29,811 ( 1.2%)  no unindexed-package import

Top unindexed imports among gap sources: `flutter_test` (1,547 `imports` rows alone), plus
`leak_tracker_flutter_testing`, `vector_math`, `collection`, and the `dart:` SDK (`ui`, `math`,
`async`, `io`, `collection`, `convert`), which no checkout of this corpus carries.

**Do not inflate this.** The honest Dart number is bounded by the corpus. The fix is to index the
remaining packages — a real work item, not a footnote — not to make the resolver guess.

## Finding 2 — 65,903 rows recovered from a JS/Python premise that does not hold for Dart

`applyR1ScopingRefusal` withdraws a bare-leaf binding when no import of the source reaches the
target FILE. It decides reachability from `brain_import.import_path` by normalising the specifier
to a module path. That is correct for JS/Python and wrong for Dart twice over:

1. **A Dart specifier is not a path.** `package:flutter/widgets.dart` -> `packages/flutter/lib/widgets.dart`;
   `dart:async` -> an SDK library not in the checkout. Normalising `.`->`/` makes
   `package:flutter/widgets` a string no project path can equal. Upstream of that,
   `brain_import.is_external = 1` for **10,829 of 11,024** Dart imports (every `package:`/`dart:`
   specifier), so the `is_external = 0` filter leaves that map nearly empty for Dart.
2. **A Dart library's scope is the transitive export closure.** `package:flutter/widgets.dart` is a
   barrel: it declares nothing and re-exports 174 files, one of which declares `StatelessWidget`.

`src/ast/dart-library-reachability.ts` answers the question from the RESOLVED edges the analyzer
already published (8,315 `imports`, 807 `exports` name a module symbol): a file can see a
declaration iff the declaring file is in `imports(src) ∪ exportClosure(imports(src))`.

### The falsifiers — because a rule that accepts everything would also "recover" 65,903

| test | file | result |
|---|---|---|
| independent oracle (source-text directive walk, reads no relationship rows) | `falsify-independent.ts` | ACCEPTED 100.0% vs CONTROL 9.4% = **90.6-point separation**; the two implementations agree on **99.6%** of 67,281 rows |
| repointed-target attack R3 (positive control) | `falsify-repointed.ts` | own target accepted **3,000/3,000 = 100%** |
| repointed-target attack R1 (same name, other file) | `falsify-repointed.ts` | **33.2%** accepted — the attack the rule does NOT pass on its own |
| repointed-target attack R2 (random repoint) | `falsify-repointed.ts` | **42.2%** accepted — same |
| whole-population census vs corpus source | `verify-restored-population.ts` | target declares the name **98.32%**; source names it at the row's line **98.99%** |
| fabricated-edge count | `verify-restored-population.ts` | **0** rows point at a file that never mentions the name |
| ablation of the two requirements | `ablate-restore.ts` | uniqueness alone 91.8%, reachability alone 97.1%, both 89.9% |

### The honest correction to the design claim

An earlier version of the module's header credited **reachability** with making the restore
correct. The ablation and R1/R2 disprove that:

- uniqueness ALONE accepts 67,281 of 73,269 (91.8%)
- reachability ALONE accepts 71,168 of 73,269 (97.1%)
- both together accept 65,903 (89.9%)

Reachability rejects only 1,378 rows = **2.0% of what uniqueness accepts**. Because a Dart barrel's
closure is enormous (403 files from one `widgets.dart` import), reachability alone says TRUE for
~42% of random repoints. **Name uniqueness is the load-bearing requirement**: if a name is declared
exactly once in the project there is exactly one possible target, so nothing can be *mis*-bound;
reachability then only asks whether that one target is in scope.

That is also why `show`/`hide` combinators cannot corrupt the restore — they can only make a name
invisible, and with a unique declaration the alternative to binding it is binding nothing, never a
*different* declaration.

## Files

- `src/ast/dart-library-reachability.ts` — the oracle (`dartLibraryReachability`) and the pass
  (`applyDartLibraryReachabilityRestore`). **The pass is NOT yet wired** — it needs one call site in
  `parallel-indexer.ts`, which is owned by the lead.
- `src/ast/binding-policy-taxonomy.ts` — the ONE by-design/GAP decision. Fixed a real SQL-NULL bug
  found while writing this lane: `NULL LIKE 'refused-%'` is NULL, not FALSE, so `NOT pred` silently
  dropped every NULL-policy row — the census said GAP 29,811 and the classifier said GAP 0. Every
  disjunct is now wrapped in `COALESCE(..., 0)`.
- Verifiers under `validation/dart-lane/`: `measure.py`, `classify-gap.py`, `gap-cause.py`,
  `corpus-boundary.py`, `restore-ceiling.py`, `verify-sample.py`, `measure-barrel.py`,
  `probe-restore.ts`, `falsify-independent.ts`, `falsify-repointed.ts`, `ablate-restore.ts`,
  `verify-restored-population.ts`, `t1-misses.ts`.
