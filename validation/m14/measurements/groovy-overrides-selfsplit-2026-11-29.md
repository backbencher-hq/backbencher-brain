# THE SELF-RESOLUTION SPLIT FOR `overrides` — measured, and it is 100% self-bound

Lane: groovy · 2026-11-29 · This is the lane's answer to the round's sign-off condition (§10.2).

## The measurement

Tool: `script/m14/tmp/groovy-overrides-selfsplit.mts`. Two INDEPENDENT contiguous slices of the gate's
own sorted admitted list (not strides), classified by the gate's own resolution rule.

```
$ LIMIT=300 bun script/m14/tmp/groovy-overrides-selfsplit.mts              # slice [0, 300)
slice: files [0, 300) of 8078
overrides rows whose leaf is UNIQUELY declared in its project (= gate RESOLVED): 28
  SELF-BOUND   (binds the overriding method itself): 28  (100.0%)
  ANCESTOR     (binds a different declaring type)  :  0   (0.0%)

$ OFF=3000 LIMIT=300 bun script/m14/tmp/groovy-overrides-selfsplit.mts     # slice [3000, 3300)
slice: files [3000, 3300) of 8078
overrides rows whose leaf is UNIQUELY declared in its project (= gate RESOLVED): 95
  SELF-BOUND   (binds the overriding method itself): 95  (100.0%)
  ANCESTOR     (binds a different declaring type)  :  0   (0.0%)
```

**123 resolved rows across two disjoint slices, 123 self-bound, 0 ancestor-bound.**

Samples, verbatim from the run — every one binds the method that *declares the override*, not the
ancestor it claims to override:

```
SELF  SoftwareVersion.compareTo -> compareTo            binds SoftwareVersion.compareTo
SELF  CustomReporter.writeReport -> writeReport          binds CustomReporter.writeReport
SELF  GormValidatorAdapter.forExecutables -> forExecutables   binds GormValidatorAdapter.forExecutables
SELF  ListItem.text -> text                              binds ListItem.text
```

**This is a ratio measured on 600 files and applied to the 5,863 — said plainly, because it is not the
whole population.** The two slices are disjoint and drawn from different repositories (the first is
grails-core's alphabetical head, the second is deep in grails-core), and both return the same 100%.

## Why it is 100% and not merely "mostly": the mechanism

This is not a corpus bias that more sampling could move. It follows from the gate's own rule:

1. The gate resolves a bare target **only when the name occurs EXACTLY ONCE in the project**
   (`incoming-rule.ts` / `resolveRelationships`' `_res_name.cnt = 1`).
2. The `overrides` target is `localEdgeName(targetFqn)` — the **bare member leaf**, not
   `Owner.member` (`override-context.ts`, the four-lane fix).
3. The **overriding method is itself a declaration carrying that leaf**, and it is in the project.

⇒ If the declaring ancestor also carries the leaf, the name occurs **≥ 2 times**, the edge reads
**ambiguous** — not resolved. ⇒ A RESOLVED bare-leaf `overrides` row therefore requires the leaf to be
declared exactly once, **and that one declaration is the source method itself.** Self-binding is the
only route to `resolved` for this edge shape.

## What this means, and what it does not

- **`overrides 5,863 / 5,863 = 100%` is NOT correctness.** It is a self-pick rate. It must never be
  cited as progress, by this lane or any other. Applied to the population: **≈ 5,863 self-bound /
  ≈ 0 ancestor-verified**, with the caveat that the ratio is measured on a slice.
- It does NOT say the analyzer is wrong to emit the edge. `class Robot implements Walkable` genuinely
  supplies `walk()`. What is wrong is the **target spelling**: a bare leaf cannot express "the
  declaration in Walkable", because the overriding method shadows it in the key space.
- **The fix is an index-side change (dot the target, or carry the owner)** and it is **out of scope
  this round** by the Lead's explicit ruling — the index is demoted and closed. Recorded as a priced
  handoff, not attempted.

## Comparison across lanes

| lane | ancestor-verified | self-bound | source |
|---|---|---|---|
| kotlin | 368 (15.3%) | 2,037 (84.7%) | kotlin's own population measurement |
| **groovy** | **0 (0.0%)** | **123 (100%)** | this page, 2 × 300-file slices |

Groovy is the extreme case of kotlin's finding, and the mechanism above says why: kotlin's target
carries `Owner.member` for some rows, so an owner-qualified pick can still land on the ancestor;
groovy's target is the bare leaf for every row.
