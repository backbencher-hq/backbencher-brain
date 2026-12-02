# BOOM — solidity and julia, both declared from fresh runs verified by the Lead

Two of wave 4's four lanes are closed. Every figure below was **re-run by the Lead from HEAD**, not collected
from a lane report — because six lane sessions have died in this wave and a report is not a measurement.

## The gate table

| lane | fixtures | mutants | arbiter | digest vs disk | BOOM commit |
| --- | --- | --- | --- | --- | --- |
| **solidity** | **37/37** | **50/50 caught** | 11/11 · 0 dead · 0 dup | `6b8f2bde9b09cf53` ✓ | `1621b77db` |
| **julia** | **12/12** | **33/33 caught** | 11/11 · 0 dead · 0 dup | `3c84b19990f3201e` ✓ | `12419dba3`, `09ed8d966` |

**83 mutants, 83 caught, 0 survived.** All eight lanes of the fleet now read `digest ok`.

---

## JULIA — the largest single recovery of the campaign, and it is triple-verified

### The defect
`Base.length` was published as the symbol's **name**, while the call site is bare `length(df)`. The project key
space therefore held `Base.length` and **no bare `length`**, so the gate reported `unresolved` for a name the
corpus declares seven times. **The fixture's own comment stated it as a rule** — *"the qualified path is the
identity of the binding, so the symbol is `Base.show`, not `show`"* — which is true about the **binding** and
false about the **key**. That sentence is the defect written down as correct.

### The fix
`name` = **leaf**, `qualifiedName` = path, applied at **both** push sites (short-form assignment and the
`function…end` block), because the corpus prefers the short form. Additive: the qualified spelling is still
published and still keyed by the gate's alias.

### The Lead's independent verification — three arms, `--repo=DataFrames.jl`

```
                        baseline    after leaf fix    + --binding-collapse
calls edges                 6,007            6,007                6,007   INVARIANT
calls resolved              1,061            1,820                2,782
calls ambiguous               550            1,445                  483
calls unresolved            4,359            2,709                2,709
share resolved              17.7%            30.3%                46.3%
```

**`calls` resolution 17.7% → 46.3%, +1,721 rows, with edges byte-invariant at 6,007 in all three arms.**
The Lead re-ran all three and reproduced every cell.

### The `--binding-collapse` honesty
**The third column is not a fix the lane made.** `--binding-collapse` is a **pre-existing gate rule**: it reads
a key as ONE declaration when every declaration answering to it carries the same non-empty `qualifiedName`.
It fires **now** because the leaf fix put N-method declarations under one bare key — exactly the shape the rule
was built for. 151 keys collapsed. **The lane explicitly declined credit for it**, which is the correct
disposition and the reason the number is trustworthy.

### Prediction vs result, and why the gap is explained rather than waved
The lane's pre-fix ceiling predicted **503 resolves + 1,172 → ambiguous**; the measured result was **2,782
resolved**. The ceiling instrument tested each leaf's declaration count **without** the collapse rule, so it
**structurally could not see it**. The prediction was the honest floor of the fix's effect; the gap is
attributed, not smoothed.

### The fixable class is gone
```
LEAF-ONLY   1,675  ->     6      (99.6% eliminated)
NOWHERE     2,684  ->  2,703     (the floor - Base/stdlib, not vendored)
```
The 6 residuals are the operator spelling `==` (`Base.:(==)` unwraps to `Base.==`, a different spelling from
the `==(a, b)` call form). **Named and left** — 6 rows against a 2,703-row floor is not worth chasing into the
operator namespace, which is exactly where fabrications live.

### Proof the fix can fail
- **Fixture fails without it:** `base-extension-leaf.jl` declares **two different leaves** (`Base.length`,
  `Base.isempty`) so a shared-spelling fix cannot pass, calls both bare, and carries a **negative control**
  (`throw`, no extension anywhere) that must stay unresolved so the fix cannot be credited with inventing a
  target.
- **Mutant `julia/base-extension-qualified-name-kept` CAUGHT** (2 failures). **33/33 mutants caught.**

### The transferable finding
> **A language that writes an extension under a QUALIFIED path while calling it BARE has this defect wherever
> the qualified path becomes the symbol's key.**

Three co-occurring conditions: (1) namespace-qualified extension points — C# static extension methods, Kotlin
extension functions, Swift extensions on imported types, Rust `impl Trait for ForeignType`; (2) the declaration
spells the qualifier while the call does not, because `using`/`import`/`open` puts the leaf in scope; (3) the
analyzer keys on the declaration spelling. **The grep-able anti-pattern is a comment or fixture asserting "the
qualified path is the identity of the binding" — it reads like rigour and is the bug.**

---

## SOLIDITY — the only lane whose baseline improved, and the source of the campaign's biggest instrument finding

### The declaration surface closes exactly, both sides
Both sides counted on the same 420 files — every grammar node off the tree, every published symbol by kind and
by `declarationKeyword`. **Twelve forms match the grammar count EXACTLY**: contract 369 · library 65 ·
interface 75 · constructor 131 · event 167 · error 222 · struct 70 (+172 members) · enum 19 (+106 values) ·
custom value type 14 · **receive 7 · fallback 4** · state vars 405 (+58 synthesised getters).

The function surface did not close, so the lane measured it node-by-node — **and its first draft's explanation
was wrong.** It had written *"Yul functions"* as the cause; measured, **0 of the 3,343 are inside assembly/yul
and all 3,343 have a name field.** The real cause is **overloading**: `declareSymbol` dedupes on
`(owner, name, kind)` (`:1205`), which is **correct behaviour** — a per-declaration symbol would make every
call to an overloaded name ambiguous against itself. Both sides then reconcile exactly:
```
2,776 + 23 modifiers + 11 receive/fallback + 58 getters = 2,868 == Method 2,863 + Function 5
```

**Three forms publish nothing and each says why:** `mapping` (a type — and **0 mapping key types published as
symbols**, the fabrication vector the Lead named, clean), `unchecked`/`assembly` (transparent wrappers),
user-defined operators (an operator is not an entity). **No analyzer change ⇒ no fixture or mutant owed.**

### The four contributions, in order of campaign value

**1. `otherUnresolved` charges VERIFIED rows to a column named the opposite — 55,813 rows across eight lanes.**
`arm-declaration.ts:119-127` sums `bindingVerified` into `otherUnresolved`. Verified by the Lead at the source
line and measured fleet-wide: `scala 9,750 · kotlin 3,871 · swift 4,315 · groovy 19,363 · vue 1,185 ·
svelte 1,254 · solidity 9,010 · julia 7,065`. **Every "share resolved" figure this campaign has published is
consequently a FLOOR, not a rate**, because bound rows sit in the residual column. Deliberately NOT renamed in
this wave: changing that generator re-bases eight lanes' artifacts mid-wave and makes historical ledgers
incomparable. **The numbers are not wrong; the LABEL is.**

**2. The index arm IS production, and it moves the number UP.** solidity is one of eleven languages where the
gate builds a real project index — the gate says so itself (*"for those, this population IS production's"*).
**`calls` resolves 5,077, not 4,561: +11.3%.** This is the **first correction in the campaign that improved a
lane rather than reducing it**, and it means every solidity figure quoted before today describes a code path
the product does not take.

**3. The 113-row swap was a RECLASSIFICATION, proved row-by-row with zero loss.**
```
calls rows that left arm A                  1,322
  -> reappear as decorates, same source+line    113   (113/113 matched, 0 unmatched)
  -> reappear as calls, target REWRITTEN      1,209
net:                            1,322 - 1,209 = 113   <- matches the -113 exactly
```
And `extends` 588→488 with `implements` 7→107 — an exact ±100 mirror, because `contract X is IY` where `IY` is
an **interface** is implementation, not extension, and only the index supplies the declared kind.
**The generalisable lesson: a `--dump` prints only NON-RESOLVED rows, so a dump diff can show a row LEAVING
but never where it WENT — a filtered artifact cannot answer an unfiltered question.**

**4. `EVM_BUILTIN_NAMES` is a latent fabrication class, 0 active rows — recorded, NOT patched.**
87 hand-maintained opcodes; **7 absent** (`codecopy · codesize · jump · jumpi · jumpdest · pc · sha3`), verified
by the Lead from `solidity-reserved-tokens.ts`. A Yul `sha3(x)` would publish a call to a name no Solidity
identifier can hold — **exactly the svelte shape**. Measured: all 7 have **0 call-shaped occurrences**.
**The lane refused to patch it, correctly: a fix that moves no measured row is a fix no gate can check.**

### The instrument was also lying about its own arm
It declared `index=yes` while carrying **2026-11-14 numbers from an older analyzer**. Fixed and regenerated;
`meta.arm` now names the artifact file, so **every number can name its arm**, and the doc carries an **ARM
DISCLOSURE** section giving both columns side by side.

### Fallback: measured zero
All **420** files through the gate's own `parseFile`: **0 fallback · 0 hasError · 0 threw · 420 clean.**

---

## The wave's three instrument defects, and the one lesson they share

| finding | lane | shape |
| --- | --- | --- |
| **64-hex digest** | solidity, julia | a field that looks compared and structurally cannot be |
| **`index=yes` with 2026-11-14 numbers** | solidity | a flag declaring a population it does not hold |
| **`otherUnresolved` includes `bindingVerified`** | fleet | a column whose name contradicts its contents |

**All three found by the solidity lane. None visible to any gate, because each gate checks a property that is
TRUE** — the closure balances, the digest exists, the flag is set. **The defect is always in the gap between
what a field is CALLED and what it CONTAINS, and the only detector is a lane reading its own artifact against
its own measurements.**

## And the Lead's own errors, which both lanes corrected

1. **I double-counted julia's ambiguous class.** My brief said "666 ambiguous"; `_ambKind` is a **subset of**
   `ambiguous` (the underscore marks it internal), so the right figure was 550. Julia caught it.
2. **I reported julia as having ZERO mutants.** Wrong — I grepped inline ids when seven lanes spread their
   tables in from `script/m60/`. **32 mutants, all caught.** Solidity caught it.
3. **I implied julia's ambiguity was dispatch.** Measured `MULTI-METHOD = 0` — Julia's famous multiple-dispatch
   ambiguity does not appear in that class at all.
4. **I "verified" vue's fabrication count with a probe that shared vue's own blind spot** — an all-lowercase tag
   list. Two implementations agreed on a wrong zero. See `BOOM-VUE-SVELTE` when written.

**Four corrections, three of them from lanes. That is the method working, and it is why the numbers in this
document are the ones I trust.**
