# Kotlin re-audit on the current instrument — three questions, measured

Store: `.tmp-un3/kotlin/…` · store `.index.lock` absent (the authoritative signal) · WAL 0 bytes and
stable across an 8 s `stat` pair, so nothing was mid-write · `PRAGMA quick_check` = ok.

---

## AUDIT 1 — does kotlin share java's prefix-as-ownership defect? **NO.**

Java's defect: a guard refused a target as external when **any declared package was a PREFIX** of it,
so `com.google.common.truth.*` was refused because the project declares `com.google.common` — separate
artifacts sharing a group namespace.

### The claim population, classified by package relation

`declared-external` rows with a Kotlin source: **25,070**. Project package space derived exactly as
`projectPackageSpace()` does it (dotted suffixes of every directory holding a Kotlin file, ≥2 segments):
**1,748** entries.

| relation | rows | share |
|---|---:|---:|
| target's OWN package IS declared in the project (a false claim) | **0** | 0.00% |
| STRICT-PREFIX only (java's shape) | **0** | 0.00% |
| NEITHER → genuinely external | **25,070** | 100.00% |

**Zero claims rest on a prefix.** The class does not exist in the Kotlin store.

### The regression control, run the way java ran it

Applying java's tightened rule (project code iff the target's OWN package is declared, or some prefix
is a project **TYPE**):

```
existing declared-external claims                 25,070
claims that would FLIP under the tightened rule        0
```

**0 of 25,070** — the same result java got (0 of 609), and it holds for the same reason: no claim was
resting on a prefix in the first place.

### Why the direction matters here, and the one place the prefix test DOES act

My guard uses the prefix test in the **protective** direction (`isInProjectPackages` → "do not claim
external"), so its failure mode would be the opposite of java's: a genuinely external target that
merely shares a prefix would never get its external declaration and would sit in GAP. Measured over
every unresolved Kotlin row:

```
unresolved rows                                     54,300
  strict-prefix (a project package is a strict prefix)     8
```

All 8 are one target, `org.jetbrains.exposed.v1.core.functions.math`, and that package **is project
code** — `exposed-core/.../core/functions/math/MathFunctions.kt:1` declares
`package org.jetbrains.exposed.v1.core.functions.math`. So the 8 rows are correctly held in GAP, not
wrongly protected. **The prefix test is sound in both directions on this store.**

---

## AUDIT 2 — contract re-verified on the current instrument

Two things changed under the certification: the instrument gained a RAW/NET split and file-level rows,
and a new invariant was added. Both re-checked.

### The RAW/NET split, both numbers stated

```
edges 147,947 = resolved 92,665 + external 25,070 + by_design 24,603 + GAP 5,609
contract: 147,947 == 147,947   PASS
RAW 62.63%   (92,665 / 147,947 all edges)
NET 75.41%   (92,665 / 122,877 internal = edges - external)
```

The 75.4% I certified is the **NET** figure. Stating it alone would have been the flattering half; both
are now on the record, RAW first.

Symbol-scoped only, for comparison: 89,988 / 144,288 = RAW 62.36% · NET 75.48%.

### The new invariant

`target_symbol_id IS NOT NULL AND bindingPolicy LIKE 'withdrawn-%'` must be 0.

```
kotlin store, all sources                 0 violations
kotlin sources only                       0 violations
```

Kotlin has **none** — unlike TypeScript's 294,494. Nothing for `apply-guards.ts` to clear, and no
writer for that policy string was involved here.

---

## AUDIT 3 — would source-read arity resolve the 1,663 overload rows? **No: 2.0%.**

Measured on the **current** store (the population re-derived, not the earlier projection): 1,663
overload rows.

| outcome | rows | share |
|---|---:|---:|
| call not parenthesised (trailing-lambda form) or unparsed | 758 | 45.6% |
| several overloads share the same arity | 771 | 46.4% |
| no overload has the observed arity (extractor limit) | ~100 | 6.0% |
| **DECIDABLE by source arity** | **34** | **2.0%** |

### Why the trailing-lambda form is not recoverable

Kotlin's trailing-lambda syntax means the call's argument count is not visible on the line at all:

```
UsersTable.insert {           <- arity is (lambda) or (args, lambda) depending on the signature
tasks.register<Test>("test_all_${...}") {
```

758 rows (45.6%) are this shape. A braced block after the name is an argument, so the count is
recoverable only if the signature's lambda parameter position is already known — which is the thing
being decided. That is circular.

### Why the remaining 46.4% stay ambiguous

Where the call IS parenthesised, **771 rows (46.4%)** find SEVERAL overloads with the same arity:
`2 overloads share arity 1` (319), `6 overloads share arity 1` (137), `3 overloads share arity 0`
(119), `2 share arity 2` (108). Arity narrows the set; it does not settle it.

### Verdict

**2.0% (34 of 1,663)** — an order of magnitude below C#'s 677 of 2,358 (28.7%), and far too small to
justify an instrument-class exception. I am **not implementing** it: 34 rows is inside the noise of a
147,947-edge denominator and the extractor for the other 96% is heuristic (my own probe showed cases
where the observed arity matched no stored signature purely because of qualified/multi-line calls).

**What would actually be needed:** the signature's parameter list INCLUDING the lambda parameter, plus
a parser for the trailing-lambda form. That is analyzer work on both ends, not a store query.

---

## What the re-audit found

1. **No prefix-as-ownership defect.** 0 of 25,070 claims wrong; 0 of 25,070 would flip under java's
   tightened rule.
2. **Contract closes** on the current instrument: 147,947 = 92,665 + 25,070 + 24,603 + 5,609. RAW
   62.63% / NET 75.41%, both stated.
3. **New invariant clean:** 0 `withdrawn-%` rows with a target.
4. **Source-read arity is worth 2.0%**, well below the threshold where it is worth an exception. Not
   implemented; reasoned in writing.

**The certification stands on the current instrument.** Nothing in it required a correction.
