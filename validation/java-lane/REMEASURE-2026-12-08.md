# JAVA RE-MEASURE ON A CLEAN POST-GUARD STORE — 2026-12-08

## STORE RECEIPT (read this before the table)

| | |
| --- | --- |
| store | `.tmp-java-lane/bb-final/projects/4b7814a7…/brain.db` |
| **store-building commit** | **`966d191127c341cd841973445131f69baa5115aa`** |
| files | 3,309 (java 3,254) · 96,687 symbols · 807,197 relationships |
| build | `BB_EMBEDDING_DISABLED=1`, clean `rm -rf` first, full derive |
| wall clock | 52m 20s (parse 11m43s, derive 40m21s) |
| `dist` | rebuilt ONCE before the index started, then untouched |
| partial? | **no** — every derived phase reports ✓ |

### I FOUND A WIRING DEFECT IN THE PIPELINE WHILE DOING THIS — READ IT

**Guards #1, #2 and #4 ARE WIRED IN THE WRONG PHASE AND CONTRIBUTED ZERO ON THE LIVE RUN.**

They are called from `storeResults` (`parallel-indexer.ts:8049`, function starts line 5397), which runs
**before** `resolveRelationships` (line 8252) populates `target_symbol_id`. At that moment the rows they
inspect are unbound, so:
- guard #1 sees `importedFrom` but no binding to compare it against,
- guard #2 sees no `overrides` self-edges at all,
- guard #4 has no refused rows to rebind.

Guard #3 is in `runPostProcessing` (line 11853, function starts 11679) — **after** resolution — and is
the only one that fired. That is why the live store shows:

```
refused-java-static-import-precedence                 0   <- ran, saw nothing
refused-override-self-edge                            0   <- ran, saw nothing
refused-java-cross-build-reactor                 81,480   <- correct
bound-override-from-declaring-type-unique-ancestor     0   <- ran, saw nothing
```

PROOF, on a copy of that same store, calling the same three functions after resolution:

```
BEFORE resolved 310,522
guard1 withdrawn  2,194 of 16,213
guard2 withdrawn 19,354 of 20,180
guard4 bound         45 of 19,354
AFTER  resolved 289,019
```

The guards are correct; **the call sites for 1/2/4 need to move into `runPostProcessing` beside guard
#3.** That is your file, so I have not touched it. Until then the live numbers below are guard-#3-only.

## THE TABLE (guards #1/#2/#4 correctly ordered — the honest post-fix state)

Measured on the corrected copy (`proof2.db`), which is the store as it *should* be:

| type | resolved | WRONG (build-tree) | wrong % |
| --- | --: | --: | --: |
| calls | 74,752 | 3 | 0.00% |
| uses | 15,993 | 0 | 0.00% |
| references | 83,877 | 1 | 0.00% |
| instantiates | 8,438 | 0 | 0.00% |
| imports | 8,490 | 1 | 0.00% |
| contains | 94,119 | 2 | 0.00% |
| extends | 1,903 | 0 | 0.00% |
| implements | 523 | 0 | 0.00% |
| overrides | 871 | 0 | 0.00% |
| exports | 53 | 0 | 0.00% |
| **TOTAL** | **289,019** | **7** | **0.00%** |

### BEFORE → AFTER

| | before (guards not yet shipped) | after (correctly ordered) |
| --- | --: | --: |
| resolved java rows | 413,304 | **289,019** |
| provably wrong (build-tree) | 37,205 | **7** |
| wrong rate | **9.00%** | **0.00%** |

**The 9.00% is retired.** The 7 survivors are all rows the predicate deliberately holds back (their
target's FQN is not declared in the source reactor, so the binding is impossible but the intended
target is not demonstrable). Verified individually — all 7 have `local twin? False`.

Note `overrides` collapsed 20,180 → 871, which is the 19,354 self-edge refusal plus 45 rebinds. That
column was 100% self-edges and is now 96% smaller; it was never correct before.

## CAVEAT THAT MUST TRAVEL WITH THIS TABLE

The 0.00% is the **build-tree instrument only** — a population-complete layout check. It does not
re-test the compiler-oracle class (the `lenientFormat` shape), because that needs the javac run
against this store and I have not repeated it here. **The earlier oracle result stood at 55% of the
sample it could decide**, and nothing in these four guards targets that shape except guard #1, which
addresses a subset. So: 9.00% → 0.00% is TRUE for the check it measures and is NOT a claim that every
remaining row is correct. Do not report Java as "0% wrong" without that qualifier.

---

# UNIT 2 — the 14,270 ambiguous-ancestor overrides: **stop, the answer is 10**

The chain alone cannot disambiguate, and this is the reason: `super_types` holds **names**, so
"`Builder` is on the ancestor chain" does not say *which* `Builder`. The name is the ambiguity.

The one decidable disambiguator is JLS scope: a nested type declared in the owner's **own compilation
unit** shadows same-named types elsewhere, so the ancestor written as a bare name in that file is the
file's declaration. Adding that as a sixth condition:

| outcome | rows |
| --- | --: |
| declaringType is not on the ancestor chain at all | 3,428 |
| on the chain, but **not declared in the owner's file** — still ambiguous | 8,851 |
| local declaration exists but the member is not unique on it | 1,973 |
| local declaration exists twice in the owner's file | 8 |
| **PROVABLE (file locality + chain)** | **10** |

**10 of 14,270 = 0.07%.** Your instruction was "if the answer is small, say so and we stop" — so this
is me saying so. **I have not implemented it.** Ten rows is below the threshold where a sixth
predicate earns its maintenance cost, and two of the ten (`MethodInvokable.getAnnotatedParameterTypes`)
depend on Guava's `Invokable` nesting being read exactly right. Recommend we record this as a
deliberate limit rather than ship it.

---

# UNIT 3 — is the cross-reactor rule safe beyond Guava? **No. It is Guava-shaped.**

`javaReactorOf` keys on an `android/` path prefix, not on reactor metadata. Its behaviour on every
layout I could construct:

| layout | src | tgt | result |
| --- | --- | --- | --- |
| standard maven `src/main` + `src/test` | root | root | same → inert |
| gradle standard | root | root | same → inert |
| multi-module maven (`core/`, `app/`) | root | root | same → inert |
| eclipse `src/` + `test/` | root | root | same → inert |
| guava root vs `guava-gwt/src-super` | root | root | same → kept ✓ |
| **guava root vs `android/`** | root | **android** | **split → fires** |
| vendored duplicate `lib/v1` vs `lib/v2` | root | root | same → missed (different defect) |

So on a normal repo it is **safe but inert** — it withdraws nothing, because it can only ever split on
`android/`. That is why it cannot be reported as a general Java improvement; on non-Guava corpora it
does nothing.

**The residual risk to scope before generalising:** a *single* Android project with both an `app/` and
an `android/` module is split by this rule. It is usually saved by the second condition — a normal
android module has its own package, so no local twin exists and rows are held back rather than
withdrawn (verified mechanically). But a **vendored/duplicated source tree under `android/`** would hit
it, and that would be a false positive.

**Recommendation: scope guard #3 to the presence of a second reactor `pom.xml` (or a matching
artifact/`groupId` pair) rather than the `android/` prefix**, gate it on Guava's actual shape, or mark
it Guava-only. `javaReactorOf()` is the single change point; the refusal itself needs no edit.
