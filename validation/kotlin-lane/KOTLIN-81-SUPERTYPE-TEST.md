# The 81 rows: does a `super_types` walk decide them? **No — 0 of 81.**

The lead asked me to test the claim rather than accept it. The claim was: *"a hierarchy walk could
reach them, but the receiver TYPE must be correct first and the chain here is the STATIC type, not the
inferred one — the same circularity that keeps R1 open."* Measured, the circularity is **not** the
binding constraint. The walk fails for a simpler and more decisive reason.

## What the store offers for a walk

```
kotlin symbols total                        20,745
kotlin symbols with non-empty super_types     1,224   (5.9%)
```

`super_types` is a JSON name list (`["Table"]`, `["IntIdTable"]`), so a walk can follow a type only
when the store also indexes a symbol under that name. Cycles guarded.

## The test, all 81

| outcome | rows |
|---|---:|
| hierarchy resolved to ≥2 types | 4 |
| hierarchy is the base type only (no supertypes indexed) | 77 |
| **DECIDABLE: supertype walk finds exactly one declaration** | **0** |
| supertype walk finds NONE | 81 |

Not one of the 81 is settled by a supertype walk. 77 of them have no indexed supertypes at all.

## Why the walk finds nothing — the real mechanism

Classified by **where the called member actually lives**:

| mechanism | rows |
|---|---:|
| member is declared **TOP-LEVEL** — it is an **extension function**, whose receiver is not stored | **43** |
| member is declared **NOWHERE** in Kotlin — stdlib / JDK / a non-indexed supertype | **38** |

### The 43 extensions

An extension's receiver lives in the function's Kotlin syntax (`fun Table.contains(...)`), and the R1
audit already proved `brain_symbol.parameters` holds the **ARGUMENTS**, not the receiver:

```
contains   method      [{"name":"element","type":"T",...}]        <- argument, no receiver
contains   function    [{"name":"candidate","type":"Expression<*>",...}]
```

So an extension member hangs off a type the store never records, and **no hierarchy walk can reach it
from either end**. Moving from the declared type to its supertypes helps only if the member is declared
ON one of those types.

### The 38 nowhere

`find` and `where` are `kotlin.collections.find` / `Iterable.find` and Exposed interface methods whose
owner is not stored under that name. There is nothing in this project for them to bind to, so they are
correctly refused as external — not a lookup failure.

## Verdict: 0 of 81 decidable. Not building.

The lead's instruction was explicit: *"If it is 12 decidable, say 12 and do not build. If it is 60,
that is worth a pass."* It is **0**.

And the claim I made in the R1 audit turns out to be right for the wrong reason, which is worth
recording: I said the circularity was that the chain is the static type rather than the inferred one.
The real reason is that **43 of the 81 members are extensions whose receiver is not stored at all**, and
the other 38 are not in the project. The circularity would only have mattered for the 4 rows with a
resolvable hierarchy — and even those found nothing.

## The bound-policy invariant, the broader form

The lead found dart rows RESOLVED while still carrying a `refused-%` policy (62,444 rows, a census
reading GAP = −39,012 while the contract still closed).

```
bound rows carrying a refused-% / withdrawn-% policy        0
bound rows carrying ANY policy                          3,646
    rebound-kotlin-import-or-package-scope               2,080
    bound-file-claim                                     1,508
    bound-structural-referent                               58
```

**Zero for the dart class.** The 3,646 are deliberate `rebound-` / `bound-` markers — my own rebind
wrote 2,080 of them, and they are classified as RESOLVED by the instrument (the `by_design` prefixes
are `refused-`/`withdrawn-`/`declined-`/`suppressed-`), so they are not double counted across
`resolved` and `by_design`.

Contract re-verified, and the GAP is POSITIVE — the exact symptom dart had is absent:

```
147,947 = 92,665 resolved + 25,070 external + 24,603 by_design + 5,609 GAP   PASS
```
