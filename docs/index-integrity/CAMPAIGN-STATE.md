# Index integrity campaign — state

## Committed fixes
R3/R8/R10 · R11 · R12 · R13 · R14 · P1/P2 (include-chain backbone) · 3 gate fixes

## Index state (code-only denominator)
files 7,218 | symbols 221,610 | edges 773,449 | FTS 221,610
vectors 220,882 (99.67%) | orphans 0

## The backbone fix (P1/P2), measured on the aspnetcore corpus
Cross-language edges are the product's core claim, and the new evidence pass had
collapsed them from 941 to 174. Root cause was two rules each demanding directness
that `#include` does not provide:

- P1 `import-path` needed the source file's OWN include row to name the target file.
- P2 `macro-include-binding` resolved includes by project path only, refusing the
  bare basename that `#include "precomp.h"` actually is.

Measured: of 941 settled edges, only 14 were named by a direct include; only 409 of
36,152 stored includes were project-unique bare basenames.

Fix: `include-chain` as a declared mechanism (BFS over stored include rows, depth <=8,
file-bounded) plus compiler `-I` basename resolution in both walks, exploring all
candidates so the `first-order` tier declares ambiguity instead of a silent preference.

| measure | before | after | baseline |
|---|---|---|---|
| cross-language edges | 174 | 905 | 941 |
| cpp->c resolved calls | 225 | 924 | 932 |
| DBGERROR_HR edges | 66 | 722 | 722 |

Precision re-checked against source at stored lines (iisca.cpp:2882 `DBGERROR_HR(hr);`,
secutils.cpp:1094, definition dbgutil.h:96). Negative control: basename-chain
reachability recovers 889/941 (94.5%) of real edges vs 0/400 random different-language
pairs; closure median 0, mean 0.9 files.

Gates: backbone 31/31 (was 25), and the new transitive checks were shown to FAIL
(28/31, binding the decoy) when the -I fallback is disabled in the built artifact.

## Open
C7 full-pass resolution wall-time · R1/R2/R9 (gated on C7) · R4/R5/R6/R7 (need
per-phase outcome records) · K16/K17 (duplicate-edge id/line) · taint 0 flows in 0ms
(declared VOID, root cause not isolated) · ledger E/G/H sections.

## Next
A/B benchmarking campaign (benchmarks/ manifest W1-pinned; T1 replay, T3 localization).
