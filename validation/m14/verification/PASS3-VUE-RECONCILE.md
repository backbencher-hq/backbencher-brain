# vue's `otherUnresolved` decomposed — 1,160 published, **628 real**, 1.85x inflation

The last of vue's four open items that needed no analyzer change. Measured from a fresh whole-population gate arm
(`incoming-gate.ts --json vue vue`, 6 repos), not from a reconstruction.

```
analyzer at HEAD sha256:47584fdde073de

type          edges resolved ambig ext  otherUnres = unresolved +bindOK +bindFAIL +cause  REAL  inflated
calls           950      173     6  60         711  =       288     423        0      0   288      +423
uses            556      448     0  28          80  =        28      52        0      0    28       +52
references      430      255     0  66         109  =        65      44        0      0    65       +44
exports           7        0     0   0           7  =         1       6        0      0     1        +6
renders         204       40     0   0         164  =       157       7        0      0   157        +7
imports         426        0     0 338          88  =        88       0        0      0    88      exact
contains        139      139     0   0           0  =         0       0        0      0     0      exact
instantiates     12        6     0   6           0  =         0       0        0      0     0      exact
decorates         0        0     0   0           0  =         0       0        0      0     0      exact
-----------------------------------------------------------------------------------------------
TOTAL         2,713    1,055     6 492       1,160  =       628     532        0      0   628     +532
```

**The published column reads 1,160; the real residual is 628 — 1.85x inflation.** **532 of the reported rows are
`bindingVerified`, i.e. RESOLUTIONS charged to a column named for unfinished work.**

**`calls` is the whole story:** 711 reported, **288 real**, with **423 resolutions** folded in. A reader sizing
vue's `calls` gap from the published column overstates it by **59%**.

**`renders` is the opposite and worth noting:** 164 reported against **157 real (+7)** — the one vue type where the
column was almost honest, because 157 of its 164 rows genuinely are unresolved (`renders` targets a component name
a per-file analyzer cannot resolve — the documented registry seam).

**`contains` and `imports` are EXACT.** `imports` at 338 external is correct: a module specifier names a file, not
a declaration, so 79% of vue's imports have no in-project target to resolve to.

**Subsets behave:** `_ambKind ⊂ ambiguous` (calls 3 of 6) and `_collRes ⊂ resolved` (contains 51 of 139) are
strictly smaller than their supersets in every type that has them. Every type's five buckets partition its edges,
`unclassed` 0 by construction.

## The instrument was julia-hardcoded twice, and the second was a provenance trap

`julia3-otherunresolved-reconcile.ts` read `src/ast/real-julia-analyzer.ts` **unconditionally**. Pointed at a vue
arm it printed a **julia digest beside vue's numbers** — a stale-provenance defect of exactly the class the
journal-hashing bug recorded at `differential.ts:405` (*"editing an oracle left the journal key byte-identical and
the next run printed the previous truth function's numbers, undetectably"*).

**Fixed:** the analyzer path now derives from the arm's own `meta.lang`, so the digest always names the analyzer
that produced the arm it is printed beside.

**Lane state: vue now has three of its four open items closed** — reconciliation (this page), the `calls` constant
(named with its emission sites), and the doc's `## Confidence` section (written). **Cross-language and the
`uses`/`references` band informativeness remain.**
