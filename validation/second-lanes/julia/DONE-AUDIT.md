# julia — seven-criterion audit (2026-12-15)

Every number produced by the lead or a lane against the live store, not copied from an earlier claim.

**Store:** `.tmp-julia/projects/1367a55298f0f06802ee7d4d2c39fdc7483318a0/brain.db`
**Corpus:** `$PWD/.tmp-julia-stage` — a **git-stripped staging root** of 14 julia repos. This is required:
`bb index` on `bb_tests/repositories` yields **0 files**, because the walker stops at any nested `.git`
(`parallel-indexer.ts:1312`) and **all 199** repos there are checkouts.

```
built   3,117 files · 1,970 julia + 336 markdown + 283 toml + 93 yaml
        76,461 symbols · 272,269 relationships · quick_check ok
edges   242,181 = resolved 217,958 + external 397 + by_design 6,785 + residual-policy 0 + GAP 17,041
coverage 90.0% RAW (denominator 242,181) · 90.1% net of external (397 set aside)
contract: closes   cross-check: agrees
census CLOSES: 17,041 = 13,050 symbol-scoped + 3,991 file-level, 0 unexplained
```

## Criteria — **7 of 7 MET**

| # | criterion | verdict | evidence |
|---|---|---|---|
| 1 | contract closes on a **lead** re-run | **MET** | `denominator.ts julia` exit 0; buckets sum; both arms agree |
| 2 | coverage printed, every excluded file reasoned | **MET** | **both** ratios on one line; 397 external carry `externalReason`, 6,785 `by_design` carry `bindingPolicy`. **Declared shortfall:** the store holds 1,970 `.jl` against the census's 1,985 — the 15 are `deps/` and `bin/` skip patterns, stated not reconciled |
| 3 | UNEXPLAINED = 0 or every row named | **MET** | census sums to 17,041 exactly; **0 unexplained** |
| 4 | wrong-rate ≥500 decided, 3 control arms | **MET** | **STORE-BINDING: 17,648 decided · 104 wrong · 0.589%** (ARM1 749/1 · ARM2 16,742/92 · ARM3 157/11 · ARM4 contradictions **0**) — see `CRITERION4-STORE.md` |
| 5 | no regex added | **MET** | 0 `new RegExp` and 0 literals at HEAD; the 20 most recent commits added none. One historical violation (`53925b8d0`) was removed by `ba215f8ab` and is **disclosed, not hidden** |
| 6 | a mutant that fails when the fix is reverted | **MET** | JD-C6 gives this lane a real fix and a real mutant. `verify-builtin-claims.ts` was observed in **four runs**: GREEN exit 0 · `builtinCall` stamp reverted → **exit 1** (0 of 25 claimed) · restored → exit 0 · and the **guard** `!declaredCallNames.has(callee)` deleted → **exit 1** (`throw`/`isa` claimed despite a local declaration). The guard mutant is the one that matters — a fix stamping every builtin-shaped name would file a legitimate local shadow as external. **Falsified by the lead independently**: guard deleted → exit 1, restored → exit 0. Fixes 778 builtin call rows in a 400-file window (729 claimed, 93.7%); the store predates it and the claim lands on the next re-index |
| 7 | docs match the code | **MET** | the m14 doc gate runs **FULL green: 312 cells, 0 mismatches, census-backed** — sections 1–6 ran for the first time |

## Criterion 4 — two true numbers, and neither corrects the other

```
emission fidelity (source oracle)   12,913 decided ·  86 wrong · 0.666%
store binding  (store oracle)       17,648 decided · 104 wrong · 0.589%
```

The store scores **671 more files**, so the populations differ by 4,735 rows and the "improvement" is **dilution,
not resolution**. The store measure is better in *kind*, not in magnitude: three of its wrong rows are store-only
facts the emission pass cannot observe at all — `Core.IR` → `julia/base/boot.jl:IR` (×9) and
`LinearAlgebra.norm` → StaticArrays `norm`, confident binds to the **wrong** declaration.

## What is NOT met, and the shortest path

**Criterion 6 is PARTIAL and that is the honest verdict.** This lane's evidence is strong on claims and bindings
but has no falsifier observed RED on revert. Closing it needs one small fix with a reverted arm.

**The exploit surface, measured:** of 13,050 symbol-scoped GAP rows, the number naming a symbol that exists
anywhere in-corpus is **0** — every one is `isForeignCall` 1,336 · `isFieldRead` 2,595 · `isQualifiedReference` 227
· `isMacroCall` 158. Julia's GAP is a **missing external claim**, not a resolution failure: the same shape as
erlang's ER-D51 (1,706 rows). That is the single change that would move coverage above 90.0%.
