# GUARD 3 (cross-build-tree) AND GUARD 4 (override rebind) — JAVA LANE

## READ THIS FIRST: the rebind is 45 rows, not 9,258

You asked for the three-way split before I wrote anything. Here it is, and it is much smaller than
the 9,258 figure suggests:

| condition | rows |
| --- | --: |
| the ancestor NAMED by `declaringType` declares a same-named member | **9,258** |
| **…and that ancestor's name is an identity (one declaring file) and it is a PROVEN ancestor** | **45** |

The gap is the whole point. **9,258 rows have an ancestor that declares the member; only 45 have an
ancestor that can be identified.** Full split over the 19,354 self-edges:

| refusal reason | rows |
| --- | --: |
| **BOUND (all five conditions proven)** | **45** |
| P2 — `declaringType` name is declared in **more than one file**, so it is not an identity | 14,270 |
| P2 — `declaringType` names no type at all (usually a JDK type such as `Object`) | 4,977 |
| P3 — ancestor declares no member of that name, or several overloads | 41 |
| P4 — type exists and declares the member, but is **not an ancestor** | 21 |

**Why 14,270 die at P2:** Guava nests classes called `KeySet`, `Entries`, `EntrySet`,
`Construction`, `Builder` inside dozens of unrelated outer classes. My own first draft found 141
"provable" rows, and **75 of them named an ancestor that exists in several files** — binding on that
would have manufactured exactly the wrong bindings this campaign removes. `AsMapEntries.spliterator`
would have bound to `ImmutableSortedMap`'s `EntrySet`, a completely unrelated class.

**Recommendation: wire it, but expect 45.** It is a correct 45, verified against source (below), not
a plausible 9,258. If you would rather not carry a guard for 45 rows, say so and I will pull it — the
refusal alone is already correct and the rows stay unbound.

## GUARD 4 — what it binds, and the five conditions

An unbound self-edge is rebound only when **all five** hold:

1. **P1** the row still carries `declaringType` (the evidence the refusal preserved).
2. **P2** that name resolves to type declarations in exactly ONE file — a bare type name is not an
   identity otherwise. *(kills 14,270 + 4,977)*
3. **P3** that type declares **exactly one** member of the member's name. Two overloads means a class
   name does not pick an overload — the same `Maps.toMap` reasoning, applied to ancestors. *(kills 41)*
4. **P4** the type is a real ancestor, proven by walking `super_types` transitively. A same-named type
   in another file is not an ancestor because it shares a name. *(kills 21)*
5. **P5** the candidate is not the symbol the row already held (a no-op is not a fix).

Verified samples, both re-read from source:

- `NonTerminalImmutableMapEntry.getNextInKeyBucket` → `ImmutableMapEntry.getNextInKeyBucket`:
  `ImmutableMapEntry.java:93` declares `NonTerminalImmutableMapEntry extends ImmutableMapEntry`,
  the parent declares it at line 77 and the child overrides it at line 109.
- `EmptySetBuilderImpl.copy` → `SetBuilderImpl.copy`: `ImmutableSet.java:599` declares
  `EmptySetBuilderImpl extends SetBuilderImpl`, and `SetBuilderImpl:527` declares abstract `copy` at
  line 586.

## GUARD 3 — cross-build-reactor, 91,640 rows

**This is larger than the 36,404 I first reported, and the reason matters.** The 36,404 counted only
the `guava/src` ↔ `android/guava/src` pair. The correct unit is the **Maven reactor**, read from the
build files rather than assumed: the root `pom.xml` builds `guava`, `guava-gwt`, `guava-testlib`,
`guava-tests`; `android/pom.xml` builds its own `guava`, `guava-testlib`, `guava-tests` as
`33.8.0-android`. They are never built together.

| | rows |
| --- | --: |
| scanned (resolved java→java) | 413,304 |
| **WITHDRAWN** | **91,640** |
| same reactor — kept, legitimate | 320,340 |
| cross-reactor but NO local twin — held back, not provable | 1,324 |

By direction: **root → android 87,203** · **android → root 4,437**.

### The predicate, and why it is narrower than "different folder"

Refusing on "crosses a reactor" alone would refuse on folder names, not proof. A row is refused only
when the **source's own reactor also declares the target's fully-qualified name** — then the source had
a local declaration to resolve against and cannot have meant the remote copy. The 1,324 rows where the
local twin is absent are still impossible but the intended target is not demonstrable, so they are
**held back and reported**, not swept in.

### Requirement (b): proof that legitimate cross-tree references survive

Enumerated and measured — **all of these are same-reactor and kept**:

- **5,303 cross-MODULE rows within one reactor** (tests → lib, testlib → lib). Within a reactor
  cross-module references are exactly how the build works, so they are untouched.
- **4,258 rows whose source is a `guava-gwt/src-super` file** and **12,482 whose target is one**:
  gwt super-source lives in the **root** reactor, so they are same-reactor by construction.
- All 320,340 same-reactor rows, including the 948 `contains` and 945 `extends` among them.

I also checked whether any source actually *bridges* the reactors, which would be the one thing that
could invalidate the rule: **no root-reactor source imports the android namespace, and no android
source references the root tree** (grep over both trees). The rule is sound for this repository. For a
repository that vendors a second copy on purpose and links across it, this guard would be wrong — so
`javaReactorOf()` is a single exported function, the one place that policy lives, and narrowing it
does not touch the refusal.

## FALSIFICATION — both directions, on the shipped functions

The gate imports **the real module** and runs it against an in-memory store with a hand-known truth.

| arm | fixture | expected | mutant A (guards off) | mutant B (P2+P4 removed) |
| --- | --- | --- | --- | --- |
| 6 | root→android, root DOES declare the name | withdraw | **RED** | ok |
| 7 | root→android, root does NOT declare it | keep | ok | ok |
| 8 | same reactor | keep | ok | ok |
| 8b | `guava-gwt/src-super` bridge | keep | ok | ok |
| 9 | unique ancestor declares it once | bind | **RED** | ok |
| 10 | ancestor name in 2 files | stay unbound | **RED** | **RED** |
| 11 | unique ancestor, declares it, NOT an ancestor | stay unbound | **RED** | **RED — created a WRONG BINDING** |

- **Mutant A** (`if (rawDb) return out` in both guards) → **RED, exit 1**.
- **Mutant B** (over-broad: P2 and P4 deleted) → **RED, exit 1**, catching ARM 11 rebinding to a
  non-ancestor. That is the dangerous direction and the gate blocks it.
- Restored → **GREEN**, sha256 identical to backup.

ARM 10 originally passed vacuously under mutant A (the row was unbound simply because nothing ran).
It now also asserts the guard *refused it for the ambiguity reason*, so a disabled guard fails it.

## COST

| | rows |
| --- | --: |
| guard 3 withdrawals | 91,640 |
| guard 4 binds | 45 |
| **net change to `resolved`** | **−91,595** |
| wrong bindings created | **0** (mutant B proves the gate catches them) |

Guard 3 runs on resolved rows; guard 4 runs only on rows guard 2 already unbound, so their
populations are disjoint and nothing is double-counted.

## WIRING

```ts
// after applyJavaOverrideSelfEdgeRefusal — the rebind depends on that refusal's population
const crossReactor = applyJavaCrossReactorRefusal(rawDb as any, projectId)
const overrideRebind = applyJavaOverrideDeclaringTypeRebind(rawDb as any, projectId)
```

`java-import-guard.ts` has **no** top-level side effects: no `process.argv`, no `process.exit`, no
`require.main` block, no I/O at import time (verified by grep and by your real-run import). No `--`
comments inside SQL template literals.
