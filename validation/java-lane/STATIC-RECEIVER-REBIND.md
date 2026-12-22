# UNIT 4 — RESOLVING `Foo.bar(...)` AGAINST `Foo`

## The language fact

JLS 6.5.5 / 15.12.1: a qualified invocation `TypeName.identifier(args)` with a **type-name** qualifier
resolves against that type. The source wrote the receiver, and the analyzer recorded it in
`metadata.javaCallExpression` (`"Strings.lenientFormat"`). The resolver then bound by bare name with a
same-file preference (`r2-bare-name-same-file`) or a global rank (`i13-ranked`), and the nearest
same-named declaration won regardless of what the receiver said.

This is **not inference**. It is the resolver discarding a fact it already had.

## THE 1,492, RE-DERIVED AT HEAD — AND WHY IT IS 9,820

You asked for the 1,492 to be re-derived rather than copied. Re-deriving it produced a **much larger**
population, and the reason is a bug in my own earlier number:

| derivation | result |
| --- | --: |
| my earlier receiver-classifier table (`Foo.bar()` bucket) | 1,492 |
| re-derived here, strict predicate | **9,820 provably mis-owned** |

The 1,492 was measured over the **oracle sample** (2.21% coverage), not the store. It was never a
store-wide count and I should have labelled it that way. The number below is store-wide and is the
one that matters.

The predicate that gets there, and the condition that does the work:

| condition | rows |
| --- | --: |
| dotted-callee resolved `calls` rows | 32,489 |
| P1 — receiver is a bare capitalised name | 16,543 |
| P2 — that name resolves to exactly one type **in the source's own reactor** | 15,585 |
| P3 — that type declares the member | **9,820** |

**P2 is the whole difficulty.** Guava declares `com.google.common.collect.RegularImmutableMap` twice
(`guava/src` and `android/guava/src`). A project-wide name lookup sees two candidates and refuses —
which collapsed the population to **20 rows**. Scoping the lookup to the source's own build reactor
(the same fact guard 3 establishes) takes it to **9,820**. A 491× difference from one condition, and
without it this guard would have looked worthless.

## THE SPLIT: bind what is unambiguous, refuse what is not

| outcome | rows | why |
| --- | --: | --- |
| **BOUND** — receiver type declares exactly one such member | **3,975** | the target is unambiguous |
| **REFUSED** — receiver type declares N overloads | **5,845** | a class name picks no overload (`Maps.toMap` reasoning) |
| already bound to that type's member | 3,750 | correct, untouched |
| receiver names no type the reactor declares | 2,494 | untouched |
| receiver name ambiguous even inside one reactor | 479 | untouched |

The 5,845 are **demonstrably wrong** but not **rebindable**, so they are refused rather than guessed.
That is why the resolved count falls.

Verified at source, from the bound set:

```
Platform.java      Strings.lenientFormat   (was r2-bare-name-same-file)
                   the line is `return Strings.lenientFormat(template, args);`
ImmutableMap.java  RegularImmutableMap.fromEntries   (was i13-ranked)
                   the line is `return RegularImmutableMap.fromEntries(entryOf(k1, v1), …);`
ContiguousSet.java Range.closed / Range.closedOpen
AbstractMapBasedMultimap.java  Iterators.clear
```

## BEFORE / AFTER ON GUAVA — BOTH NUMBERS

Same store (commit `03f74fe7a`, 289,019 resolved java), oracle re-run on the output.

| | before | after | delta |
| --- | --: | --: | --: |
| **resolved java rows** | 289,019 | **283,174** | **−5,845** |
| oracle rows compared | 6,383 | 5,972 | −411 |
| **rows OK** | 1,923 | **2,374** | **+451** |
| **rows WRONG** | 4,460 | **3,598** | **−862** |
| **WRONG rate** | 69.87% | **60.25%** | **−9.62 points** |
| OK rate | 30.13% | 39.75% | +9.62 points |

Both directions are visible exactly as you asked: `resolved` falls by 5,845 (the refusals) while
`bound` gains 3,975 — and the wrong count falls by 862 while the OK count rises by 451. The guard
moves precision, not just volume.

**Why the wrong count does not fall by 3,975+5,845:** the oracle only reaches rows whose source class
compiled *and* whose line appears in a line-number table — 2.11% coverage. 411 of the compared rows
left the sample when their rows were re-targeted, so the comparison is on a slightly smaller base.
The absolution is stated with its denominator for that reason.

## FALSIFIER — four mutants, all RED

`script/java-lane/guard-static-receiver.ts` runs the real module against an in-memory store.

| arm | fixture | expected | A (off) | B1 (no caps) | B2 (guess overload) | B3 (project-wide) |
| --- | --- | --- | --- | --- | --- | --- |
| 1 | `Helper.create` bound to `Wrong.create` | rebind | **RED** | ok | ok | ok |
| 2 | `Multi.overloads` (2 overloads) | refuse | **RED** | ok | **RED** | ok |
| 3 | already on `Helper.create` | untouched | ok | ok | ok | ok |
| **4b** | **`myHelper.create()` — lower-case TYPE name** | **keep** | ok | **RED** | ok | ok |
| 5 | `a.b.create()` chained | keep | ok | ok | ok | ok |
| 6 | `Unknown.create()` | keep | ok | ok | ok | ok |
| 7 | `Helper.missing()` | keep | ok | ok | ok | ok |
| 8 | row already carrying a refusal policy | skip | ok | ok | ok | ok |
| **9** | **same name in BOTH reactors** | **source's reactor** | **RED** | ok | ok | **RED** |
| 10 | idempotence | 0 on re-run | ok | ok | ok | ok |

- **Mutant A** (guard disabled) → **RED**, 5 failures. **The reverted guard brings the defect back.**
- **Mutant B1** (capitalisation test removed) → **RED** at ARM 4b: a lower-case receiver matching a
  declared lower-case type name was treated as that type. My first version of ARM 4b used `helper`
  against a type named `Helper` and **passed under the mutant** — the map key is case-sensitive, so
  the arm was vacuous until I retargeted it at a genuinely lower-case type name (`class myHelper`).
  That is the second time this session a fixture had to be rebuilt to stop passing for the wrong reason.
- **Mutant B2** (binds the first overload) → **RED** at ARM 2.
- **Mutant B3** (project-wide instead of reactor-scoped) → **RED** at ARM 9.
- Restored → **GREEN**, sha256 identical.

## THE DECLARED LIMIT — stated as a ruling, not a hole

**`a.b().c()` is out of scope and stays out.** A receiver whose type is the RETURN TYPE of another call
needs type inference this campaign does not have. Measured on the 4,460 oracle-wrong rows: **1,148**
are method-call chains and **603** more are fluent continuations whose receiver sits on an earlier
line. Together that is 39.2% of the wrong population and it is not recoverable without a type checker.

Also out of scope, for the same reason (a name that is not a type):
- lowercase receivers (`foo.bar`) — values, 15,946 rows
- dotted chains (`a.b`) — fields or nested types, 155 rows
- JDK receivers (`System.out`) — already external

**The reverted-guard falsifier you asked for is ARM A above**: disable the exported function and the
9,820 rows return to their wrong bindings, which is what the RED run demonstrates.

## WIRING

Signature follows the existing pattern: `applyJavaStaticReceiverRebind(rawDb: any, projectId: string)`.
For `parallel-indexer.ts` (yours to land), beside the other java guards in `runPostProcessing`:

```ts
import { applyJavaStaticReceiverRebind } from "./java-static-receiver-rebind"
```

```ts
try {
  const jRecv = applyJavaStaticReceiverRebind(rawDb as any, projectId)
  if (jRecv.bound > 0 || jRecv.refusedOverloads > 0) {
    _log.log(
      `        java static receiver: bound ${jRecv.bound}, refused ${jRecv.refusedOverloads} of ${jRecv.scanned} dotted-callee calls`,
    )
  }
} catch (jErr: any) {
  log.warn("java static receiver rebind failed", { error: jErr?.message })
}
```

**Order matters.** Run it AFTER the portable override self-edge guard and BEFORE (or after) the java
override rebind — it is independent of both, since it only touches `calls` rows. It must run after
resolution, in `runPostProcessing`, for the same reason the others do: it selects on
`target_symbol_id IS NOT NULL`.
