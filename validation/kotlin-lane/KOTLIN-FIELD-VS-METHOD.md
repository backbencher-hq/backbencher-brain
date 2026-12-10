# KOTLIN — rebind property-calls that have a real same-file function (303 recovered)

Guard: `src/ast/kotlin-field-vs-method-rebind.ts` (`applyKotlinFieldVsMethodRebind`)
Wired: `src/ast/parallel-indexer.ts`, **BEFORE** `applyKotlinPropertyCallRefusal`

## The defect, and the defect in my previous fix

Last round's `kotlin-calls-to-property-refusal` withdrew 8,629 calls whose target property is declared
with a non-function type. Correct for the majority — `var distinct: Boolean` called as `distinct()` has
no function to bind to — but **blunt**: of the 8,629, **303 have a `fun` of the target's name in the same
file**, so the binding can be MOVED rather than discarded.

```
resolvable by exactly ONE candidate function    109
resolvable by a SINGLE SIGNATURE among several  194
ambiguous                                         0
                                    TOTAL  =     303
```

## The discriminator differs from Java and Rust — measured, not copied

| language | what settles the choice | measured |
|---|---|---|
| java | the field's **owner** identifies the method | 984 of 1,098 |
| rust | candidates collapse to one **signature** | 917 of 1,138 |
| kotlin | **one candidate**, else one signature | 303 of 303; **owner resolves 0** |

Kotlin function symbols do not carry an owner in this store, so the Java rule would have resolved
nothing. Each language's discriminator was measured against its own store.

## Ordering is load-bearing

```
REBIND scanned=303 rebound=303 ambiguous=0
REFUSE scanned=8722 withdrawn=8326
RESOLVED 115,348 -> 115,348 -> 107,022
REMAINING calls->property 397
```

Withdrawals fall **8,629 → 8,326** (303 fewer rows discarded). Run in the other order, the refusal
withdraws the recoverable rows with the unrecoverable ones.

## Result

| | refuse-only (last round) | + rebind (this round) |
|---|---:|---:|
| kotlin `calls` decided | 38,707 | **39,010** |
| kotlin `calls` WRONG | 0 | **0** |
| kotlin TOTAL WRONG | 0 | **0** (of 96,424) |

## Verified at source

All **303** rebinds checked: **0** have a declaration line that is not `fun <name>(`.

## Falsified — and my first control was wrong

The first control declared GREEN = "rows the rebind left untouched", which is **0** here because Kotlin
has zero ambiguous candidates — every scanned row is reboundable. That reported `FAIL` on the guard
working correctly.

The real GREEN population is the rows the **refusal** keeps: function-typed properties (legitimately
invocable) and no-type rows. Rewritten:

```
CORRECT : rebound=303 ambiguous=0 fn-typed population=24 survivors=396
REVERTED: rebound=0                              survivors=396
RED   (must rebind)               : caught
GREEN (fn-typed rows must survive): kept
LOAD-BEARING                      : yes
PASS
```

A control whose GREEN arm is empty is not a control. This is the second time in this campaign that the
control itself was the broken instrument.

## Still open

- **397** rows remain targeting a property: 24 function-typed (correct, invocable) and 372 with **no
  recorded type** — left alone, because unproven is not wrong.
- **8,326** withdrawals stand: no function of that name exists anywhere in the corpus.
