# R1 receiver-type rows: the (a)/(b)/(c) split, whole population — 12 of 8,805 decidable

Question put to the lane: R1's 9,553 rows need the receiver's inferred type, and that was proved
unrecoverable from `brain_symbol.parameters` (those are the call's ARGUMENTS). But Go showed a
receiver's type can sometimes come from `return_type` on the callee. So: are these receivers
**(a) locals, (b) fields, or (c) call results** — and does either (b) or (c) actually settle a row?

## Count reconciliation first, because two numbers were in circulation

| predicate | rows |
|---|---:|
| dotted receiver expressions over ALL refused rows | 10,386 |
| dotted receiver expressions after removing the D1/D2 named-import lane | **8,805** |
| the 9,553 quoted in the R4 disposition | 9,553 |

The disposition counted 9,553 against the PRE-rebind store. The rebind has since bound 2,080 rows, of
which 748 were in the R1 predicate, so the current R1 population is **8,805**. The 10,386 figure is the
same measurement WITHOUT first removing the named-import lane; it is not a different defect.

## The (a)/(b)/(c) split — 8,805 rows, whole population

| class | rows | share |
|---|---:|---:|
| **(a) LOCAL / parameter** | **8,484** | **96.4%** |
| **(b) FIELD** (name is a property on the source's own owner chain) | **226** | **2.6%** |
| **(c) CALL-RESULT** | **95** | **1.1%** |

Of the 226 (b) rows, **all 226 have a usable `return_type`** on the field — the column is well
populated for Kotlin properties (6,638 of 7,547).

Of the 95 (c) rows, **all 95 have an UNKNOWN callee return type**: they are casts and indexed
expressions, not plain method calls —

```
(comments as MutableMap).remove
dialects[vendor.lowercase()].invoke
(result as? JdbcResult).result.use
```

There is no callee to read a type from: the receiver is a CAST or an INDEX expression, so the
"callee's return_type" route does not apply to a single one of them.

## The decisive test: knowing a type is not settling a row

For the 226 (b) rows with a type, the type settles the row only if it declares the called member
**exactly once**:

| outcome | rows |
|---|---:|
| type is NOT project-declared (stdlib/JDK) — uncheckable from this store | 120 |
| type does not declare the member (inherited via a supertype, or an extension) | 81 |
| type declares the member more than once (overload) | 13 |
| **DECIDABLE: type declares the member exactly once** | **12** |

Verified at source, e.g.

```
InnerTableLink.kt:84   target.dependsOnTables.join(table, JoinType.INNER, ...)
ColumnSet declares     join : method, return_type Join
```

## Verdict: 12 of 8,805 = 0.14%

Far below Go's 6 of 521 (1.15%) and below the 34-row arity tier I already refused. **Not building it.**
Twelve rows inside a 147,947-edge denominator is not a class, it is a rounding error with a README.

And the honest headline is the one the lead asked for: **R1 is 96.4% locals.** That converts the
disposition from "unresolvable without type inference" into a stronger and more specific claim —
**8,484 of them are parameters and locals, which are not in `brain_symbol` at all**, so no column this
store holds could name them. Only 226 (2.6%) are fields, and of those only 12 are unambiguous.

## Why the (b) 81 "type does not declare it" is not a bug to chase

Those members are reached through a **supertype** of the declared type or through an **extension on**
it. Kotlin resolves both, and this store carries `extends`/`implements` rows, so a hierarchy walk could
in principle reach them — but the receiver TYPE would still have to be right first, and the parent
chain here is the STATIC type, not the inferred one. That is the same circularity that keeps R1 open.

## Invariant and contract re-verified after the measurement

```
target_symbol_id IS NOT NULL AND bindingPolicy LIKE 'withdrawn-%'
  kotlin source   0
  store-wide      0

147,947 = 92,665 resolved + 25,070 external + 24,603 by_design + 5,609 GAP   PASS
```

No change. The certification stands.
