# GUARD 3 SCOPED TO REACTOR METADATA — Android effect and general effect, reported separately

## WHAT CHANGED

`javaReactorOf(path)` used to answer from a **path prefix** — `android/…` was the android reactor,
everything else was root. That is Guava's shape written as a string. It is now derived from the
**build files in the index**:

```ts
export function javaReactorRoots(buildFilePaths: Iterable<string>): string[]
export function javaReactorOf(relativePath: string, reactorRoots: readonly string[]): string | null
```

A **reactor root** is a directory that holds a build file *and has another build directory strictly
beneath it* — the structural signature of an aggregator (`<modules>`), computed from
`brain_file.relative_path` alone. No filesystem access, no XML parsing, no `<modules>` text match.

The guard is **armed only when the project has two or more reactor roots.** With one reactor, no row
can cross one, so it returns immediately and reports the whole population as `sameReactor` rather than
scanned=0 (which would read like a failure).

**The local-twin condition is untouched.** A row still needs the source reactor to declare the
target's FQN before anything is withdrawn. That is what keeps it safe.

## THE MISTAKE I MADE AND THE MEASUREMENT THAT CAUGHT IT

My first scoping treated **every** `pom.xml` directory as a reactor root. On Guava that is 14 roots,
so it split `guava/` from `guava-tests/` from `guava-gwt/` — modules of ONE build — and **withdrew
1,050 rows** that are legitimate cross-module references (289,019 → 287,969 resolved). I took the
number to the store before believing the code, which is the only reason it did not ship.

The child-build test fixes it. On Guava's 14 build files the aggregators are exactly:

```
''        -> aggregates android/, futures/*, guava/, guava-gwt/, guava-testlib/, guava-tests/
'android' -> aggregates android/guava/, android/guava-bom/, android/guava-testlib/, android/guava-tests/
```

Every leaf module (`guava`, `guava-gwt`, `guava-tests`, `android/guava`, `futures/failureaccess`, …)
is correctly *not* a reactor root, because nothing is built beneath it.

## EFFECT 1 — THE ANDROID POPULATION: **0 rows change**

Reactor roots on the real store compute to `["", "android"]` — identical to the prefix rule. Checked
two independent ways:

**(a) Every already-refused row, re-decided under the scoped rule.** All 79,157 refused rows carry
`refusedTargetFile`, so each decision is reproducible:

| | count |
| --- | --: |
| guard-3 refused rows recovered | 79,157 |
| legacy says cross-reactor **and** scoped says cross-reactor | **79,157** |
| in either disagreement cell | **0** |

**(b) The full resolved population.** Cross-tabulated both rules over all 289,019 resolved rows:

| | count |
| --- | --: |
| both say same reactor | 287,856 |
| both say cross-reactor | 1,163 |
| **legacy cross, scoped same** (would be a lost withdrawal) | **0** |
| **legacy same, scoped cross** (would be a new withdrawal) | **0** |

**Delta to the 79,157: ZERO.** Nothing was removed and nothing was added.

## EFFECT 2 — THE GENERAL CASE: **now safe by construction, and falsified**

Before scoping, the rule was *safe but inert* on ordinary layouts: `src/main/java` + `src/test/java`,
`core/` + `app/` multi-module, and eclipse `src/` + `test/` all mapped to one reactor, so nothing was
withdrawn — safe, but it could not generalise, and a single Android project with **both** an `app/`
and an `android/` module would have been split, wrongly withdrawing a real cross-module reference that
happened to share a class name.

The scoped rule is inert there **because the project has one reactor root**, which is a fact about the
build rather than a coincidence of folder names.

**FALSIFIED, both directions, on the shipped function** (in-memory store, hand-known truth):

| arm | fixture | expected | result |
| --- | --- | --- | --- |
| 6 | root→android, source reactor declares the FQN | withdraw | fires |
| 7 | cross-reactor, source reactor has **no** twin | keep | keeps |
| 8 | same reactor | keep | keeps |
| 8b | `guava-gwt/src-super` bridge | keep | keeps |
| **8c** | **ONE `pom.xml`, but `app/` and `android/` modules with a shared class name** | **inert (0 withdrawn)** | **inert** |

Mutant D replaces `javaReactorOf` with the old unconditional path-prefix rule and disables the arming
check → gate goes **RED**:

```
RED:
  ARM 8c: a single-reactor project withdrew 1 rows (must be inert)
```

Restored → **GREEN**, sha256 identical to the backup. `npx tsc --noEmit` clean.

## WHAT THIS DOES NOT FIX

A repo that **vendors** a second copy of a library (`lib/v1`, `lib/v2`) still produces no reactor roots
under the child-build test unless each copy declares its own build — so those rows are **not** caught
by guard 3. That remains a different defect with a different predicate, and it is not claimed here.

## WIRING

Signature is unchanged from the refusal's point of view — `applyJavaCrossReactorRefusal(rawDb, projectId)`
still returns `{ withdrawn, scanned, sameReactor, heldNoLocalTwin }`. Only `javaReactorOf` gained a
second argument, and it has no callers outside this module.
