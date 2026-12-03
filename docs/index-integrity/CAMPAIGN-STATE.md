# Index integrity campaign — state

## Committed fixes
R3/R8/R10 · R11 · R12 · R13 · R14 · P1/P2 (include-chain backbone) · 3 gate fixes

## Index state (code-only denominator)
files 7,346 | symbols 215,525 | edges 783,725 | FTS 215,525
vectors 215,282 (99.8873%) | orphans 0 | uncovered 243

*Re-measured 2026-12-03 against the live DB. The block above used to read
`files 7,218 | symbols 221,610 | edges 773,449 | FTS 221,610 / vectors 220,882 (99.67%)`,
which was the state of a DIFFERENT population — a set 842 files and 6,085 symbols larger than
the one the index actually holds. It was never re-measured after the L1-L11 and backbone
changes and read as current because a state page is assumed current. That is the same
stale-number defect this campaign exists to remove, in the page that reports the campaign.*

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

## A/B benchmarking campaign — resumed and verified (2026-12-02)

The published agent-utility result (delta -0.049, p=0.33) was measured 2026-11-30, two days
BEFORE the index repair landed (7b5b82e7d, 2026-12-02). During that window FTS was empty and
unfillable, the configured embedding space was at 0% coverage, cross-language had 0 edges, and
resolution died with SQLITE_FULL. So the published number measures bb's degraded FALLBACK path,
not bb. Recorded in docs/benchmarks/CAMPAIGN-VALIDITY.md.

The quarantine gate that exists to prevent exactly this was `partial` (PROTOCOL-VS-EXECUTION
row 10): it demoted only on a literal MODEL_MISMATCH string, so a 0%-coverage index scored
GREEN. Fixed: run-arm.ts now REFUSES such a cell (status=invalid, reason index-unhealthy), and
the predicate lives in one module (script/bench/lib/health-verdict.ts) that the selftest imports
rather than re-types - the duplication was why the test agreed with the bug.

Verified live: provider READY; one real cell ran (status=valid, 48 tool calls, 2.8M tokens,
index_health=green, bb_mcp_mounted, skills_installed=0, probe_matches=55). Benchmark-era 0%
reading -> REFUSED; current local-embedder 52.9% reading -> GREEN.

Selftest 50/50 (mutation-verified: planting the old gate back gives 49/50). Backbone 31/31.

## Next
Run the full wave (13 tasks x 2 arms x reps) against the repaired index and publish WITH its
health readings. Until then delta -0.049 remains history, not a result.
