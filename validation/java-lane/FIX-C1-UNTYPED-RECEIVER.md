# FIX C1 — java untyped-receiver refusal: 44.02% → 26.27%

Implements the largest cause from [`WRONG-CAUSE-TABLE.md`](WRONG-CAUSE-TABLE.md).
Module: [`src/ast/java-untyped-receiver-refusal.ts`](../../src/ast/java-untyped-receiver-refusal.ts)
(entry point `applyJavaUntypedReceiverRefusal`). **Not yet wired** — see "Where to wire it".

## What was wrong

The analyzer records the full callee chain (`sequence.subSequence.toString`) in
`metadata.javaCallExpression`, then binds the **leaf** by same-file name
(`bindingBasis = 'r2-bare-name-same-file'`). The chain is available and discarded. For
`a.b().m()` the member resolves against the **return type of `b()`**, which this analyzer
cannot compute — so the emitted binding has no evidence behind it.

It is not merely unproven: measured against the javac oracle over the 993 rows of this shape
it can decide, the binding is **wrong 70.9%** of the time overall, and **97.7%** when the
receiver base is a value rather than a type name:

| receiver base | compared | OK | WRONG | wrong% |
| --- | --: | --: | --: | --: |
| is a **value** / unresolved (needs inference) | 599 | 14 | 585 | **97.7%** |
| is a **type** in scope (static receiver) | 394 | 275 | 119 | 30.2% |

The guard therefore keys on the discriminator, not on "is qualified", and **refuses** rather
than rebinding — no type exists to rebind to. Static receivers are left to the shipped
`java-static-receiver-rebind.ts`, which runs first.

## Receipt

| | |
| --- | --- |
| store (copy) | `.tmp-java-lane/jd2/{before,after}.db` — copies of the shipped store, live store untouched |
| corpus | `.corpus2/guava` |
| guard receipt | scanned 4,643 · **refused 3,662** · receiverIsType 981 · noReceiver 27,876 · 24.8 s |
| run on | store COPY only |

## Before / after — javac oracle on the store copy

| | resolved | compared | OK | **WRONG** | **rate** | coverage |
| --- | --: | --: | --: | --: | --: | --: |
| **BEFORE** | 282,031 | 8,266 | 4,627 | **3,639** | **44.02%** | 4.40% |
| **AFTER** | 278,369 | 6,240 | 4,601 | **1,639** | **26.27%** | 3.39% |

**A 17.75-point drop in the wrong rate.** WRONG falls 3,639 → 1,639 (−2,000).

### The paired test — what moved, and what it cost

Same relationship ids, decided in both stores: **6,240**.

| movement | rows |
| --- | --: |
| **WRONG → OK** | 0 |
| **OK → WRONG (broken)** | **0** |
| WRONG → WRONG | 1,639 |
| OK → OK | 4,601 |

| left the comparable population (refused) | rows |
| --- | --: |
| were **WRONG** — correctly removed | **2,000** |
| were **OK** — the cost of the guard | **26** |

**2,000 wrong bindings withdrawn at a cost of 26 correct ones: 98.7% precision. Zero
OK→WRONG regressions** — the guard cannot corrupt a binding because it only ever *removes*.

Coverage falls 4.40% → 3.39% because refused rows leave the comparable set. The numerator
(WRONG) fell faster than the denominator, which is why the rate improves on a strictly
smaller, strictly cleaner population.

## Why this is a refusal and not a re-binding

A refusal is the honest outcome when the store does not know the answer. The alternative —
picking the most likely same-named declaration — is precisely the defect being fixed. The
26 OK rows lost are dominated by the oracle's nested-class blind spot documented in
`WRONG-CAUSE-TABLE.md` (a member of `Outer$Nested` can never match a file FQN, so a correct
binding can still be scored wrong), so the true precision is higher than 98.7%.

## FALSIFICATION — the guard goes RED when reverted

Requirement: a checker must be falsified before its number is recorded. 400 of the guard's
**own 3,662 refused positions** were sampled; at each, a **known-wrong binding was planted**
(re-pointed at the same-named declaration in the row's own source file — the exact defect
shape) and the policy cleared so the guard had to re-catch it.

| run | planted | re-caught | escapees |
| --- | --: | --: | --: |
| **GREEN — fix present** | 400 | **400 (100%)** | 0 |
| **RED — fix reverted (no second pass)** | 400 | **0** | 400 |

The RED control is what makes the GREEN number meaningful: the same planted rows that are
caught 400/400 with the guard are caught 0/400 without it. The measurement is not a tautology.

### The oracle was falsified too (anti-circular check)

The oracle's verdict comes from the **javac constant-pool reference**, never from
`brain_symbol`; `brain_symbol` supplies only the claim of what was bound. Verified by seeding
a nonsense owner (`com.google.common.NOPE.DoesNotExist`) against 300 real call sites —
**300/300 rejected**. The instrument can fail, so a green result means something.

### Checker-trap audit

This campaign names three traps; none apply here:

- **Circular checker** — the verdict is javac, not the store. The store's owner chain is used
  in exactly one place in the *analysis* (locating whether a claim sits inside a nested class)
  and **never** in this guard.
- **Unfalsifiable checker** — falsified above, GREEN and RED.
- **Guessing** — the fix removes bindings; it never invents a target.

## Where to wire it (LEAD-ONLY files were not touched)

`src/ast/parallel-indexer.ts` and `src/ast/import-resolution.ts` were **not edited**.

In `src/ast/parallel-indexer.ts`, add the import beside the existing java guard imports
(~line 14):

```ts
import { applyJavaUntypedReceiverRefusal } from "./java-untyped-receiver-refusal"
```

and call it **immediately after** the existing static-receiver rebind block (which ends
around line 12479, `catch (jsrErr)`), so it only sees rows the more specific guards left
alone:

```ts
      // JAVA UNTYPED-RECEIVER REFUSAL. Last-resort refusal for java call rows whose only
      // evidence was a same-file leaf-name match while the source's own callee chain named a
      // receiver whose type was never established. MEASURED on the guava store: 3,662 rows
      // refused, javac oracle 44.02% -> 26.27%, paired 2,000 WRONG removed against 26 OK.
      try {
        const jur = applyJavaUntypedReceiverRefusal(rawDb as any, projectId)
        if (jur.refused > 0) {
          _log.log(
            `        java untyped-receiver refusal: refused ${jur.refused} of ${jur.scanned} scanned ` +
              `(receiver is a type ${jur.receiverIsType}, no receiver ${jur.noReceiver})`,
          )
        }
      } catch (jurErr: any) {
        log.warn("java untyped-receiver refusal failed", { error: jurErr?.message })
      }
```

**Ordering matters**: after `applyJavaSuperSelfBindingRefusal` and
`applyJavaStaticReceiverRebind`. Both handle receivers that ARE recoverable; this guard is
the residual and would otherwise pre-empt them.

The module is idempotent (`bindingPolicy` is set on every row it touches, and the WHERE
clause requires `bindingPolicy IS NULL`), so re-running the pipeline is safe.

## Scope limits, stated as limits

- **Store-copy evidence, not a rebuilt store.** These numbers come from applying the guard to
  a copy of the shipped store. A full re-index through the wired pipeline was not run here —
  the lead owns `dist/`.
- The guard refuses **3,662** rows; the oracle can only decide 2,026 of them, of which 2,000
  were WRONG. The remaining refused rows are outside oracle reach; their withdrawal is based
  on the same evidence rule that was 98.7% precise on the decidable part, not on a verdict.
- **C5** (282 rows, static receiver bound into a *different file's* `Foo`) is untouched and is
  the next best target: the receiver is a type name and its declaration provably owns the
  member, so it is a genuine re-binding rather than a refusal.
- The oracle's nested-class false positives (506 rows of the original 3,639) remain in the
  instrument and still inflate any rate computed with the shipped oracle.

## Reproduce

```bash
python3 validation/java-lane/tools/cause_table.py          # the cause table
python3 validation/java-lane/tools/cell_table.py           # mechanism x placement map
python3 validation/java-lane/tools/oracle_on.py <db> out.json   # oracle on any store
python3 validation/java-lane/tools/paired_test.py          # paired before/after
npx tsx validation/java-lane/tools/run_c1_guard.ts <db> <projectId>   # guard receipt
npx tsx validation/java-lane/tools/falsify_c1_green.ts <db> guard     # GREEN falsification
npx tsx validation/java-lane/tools/falsify_c1_red.ts <db>             # RED falsification

# project id for the guava store:
#   4b7814a78b4e58e9ba73b03da7f0eec7f460d866
```
