# vue's confidence column — the verdict, and the tail is NOT published as certainty

The pass-3 question was narrow and specific: **vue's `calls` tail is 2,136 rows where 71.3% name nothing the repo
declares. At what confidence are those emitted?** If a row that names nothing is published at `1.0`, that is a
guess sold as a certainty — the exact defect the store-level `rel.confidence || 1.0` promotion makes invisible.

## Answer: nothing is at 1.0, and `calls` is 100% at ≥0.9 with the tail inside it

Whole-population run — **1,155 files, 24,922 rows, `absent=0`**:

```
type          rows    1.0    >=0.9    <0.9    <0.7   %@1.0  %>=0.9  %<0.7
calls         7,956      0    7,956      0       0     0.0   100.0    0.0
uses          5,601      0    3,573  2,028   1,658     0.0    63.8   29.6
references    3,569      0    1,498  2,071       0     0.0    42.0    0.0
renders       2,257      0    2,257      0       0     0.0   100.0    0.0
imports       3,898  3,886    3,886     12      12    99.7    99.7    0.3
contains      1,469  1,469    1,469      0       0   100.0   100.0    0.0
exports         146    146      146      0       0   100.0   100.0    0.0
instantiates     16      9       16      0       0    56.3   100.0    0.0
extends          10      1       10      0       0    10.0   100.0    0.0
--------------------------------------------------------------------------------
overall   %@1.0 = 22.1   %>=0.9 = 83.5   %<0.9 = 16.5   %<0.7 = 6.70
confidence tokens: {"1": 5,511, "0.95": 6,946, "0.9": 8,354, "0.6": 1,670, "0.85": 370, "0.8": 2,071}
```

**The verdict: the column is HONEST for vue, and the `calls` tail is not the risk.** Every one of vue's 7,956
`calls` rows sits at **≥0.9 and none at 1.0** — the analyzer states a band rather than a certainty for exactly
the relation where it knows least. **`1.0-but-heuristic-evidence` is 0 for every type**, i.e. there is no row
claiming certainty while carrying heuristic evidence metadata.

**`imports` is the one type with a high `@1.0` share (99.7%)** and that is correct by construction — an import
statement is a syntactic fact, and pass 2 already established that its 0-resolved column is not a defect but a
target-shape fact (a module specifier names a file, not a declaration).

**`uses` is where the honest uncertainty lives:** 1,658 rows at **0.6**, 29.6% below the 0.7 line. That is the
template-read family — the same class the svelte lane found and judged honest on the same reasoning: *the read is
in the source; what 0.6 says is that the analyzer cannot prove which declaration the name means.*

## Why this matters beyond vue

**`absent=0` over 24,922 rows on the whole population** — vue now has no row whose confidence is missing, which
is the state the pass-2 fix achieved and this census independently confirms at full population rather than a
120-file draw.

**And the sequence is the cautionary tale:** the same question asked of the *store* would have returned `1.0` for
every absent field, because `parallel-indexer.ts:6486` stores `rel.confidence || 1.0`. **The audit had to be run
at the emission site to be real.** A confidence verdict taken from stored rows is a verdict about the fill rule,
not about the analyzer.

## Still open on this lane
- **`docs/analyzers/vue.md` has no `## Confidence` section** — this census is the content it needs, not yet written.
- **The `vue3-band-informativeness.ts` script throws** (`ReferenceError: scriptFiles is not defined` at `:101`), so the "which band is informative" half is unmeasured. The band **counts** above are from the census and are sound.
- **`otherUnresolved` per-type reconciliation** and **cross-language** not done for vue.
