# Wave state — what is actually fixed, and what is left

Durable record. Written because teammates die mid-task and the only surviving truth is
the repository, not a transcript. Update this file, never a chat summary.

**Last updated:** 2026-12-02, after the D2/D3 single-denylist fix.

## Gates (the only evidence that counts)

| gate | state |
|---|---|
| `validation/index-integrity/verify-backbone.ts` | **38/38 passed**, stable across repeated runs |
| `npx tsc --noEmit` | clean |
| `script/bench/selftest.sh` | 50/50 |

The backbone gate grew 31 → 38 this wave because three of its checks could not fail:
its cross-language invariants were vacuously true on an empty store (D10), and two
wiring checks regex'd `parallel-indexer.ts` as TEXT so a comment satisfied them (D15).
Both now carry planted-defect proofs. **Anything measured before 9a63d3bff / 479918cae
was measured by a gate that could stay green on an empty store.**

## Fixed this wave, with the measurement

| id | what | evidence |
|---|---|---|
| **W1** | `brain_file.line_count` is the file's own line count, not `MAX(symbol.endLine)` | 6,198 of 7,556 files were wrong, corpus short 77,667 lines; verified against `wc -l` on 5 files across 3 size classes |
| **W2/W3/W4** | the undocumented >1 MiB → 256 KiB regex tier is gone; large files get real AST, and any remaining fallback declares itself | `differential.ts` 4,578 → 31,703 lines; re-measured the tier's own justification: full AST parses both files in 37.0 s and 15.6 s with 0 errors |
| **W19** | files that became IGNORED are purged, not only files deleted from disk | 362 rows / 15,049 symbols = 5,287 (`.cpp-corpus`) + 9,762 (evidence JSON) + **0 `src/`** |
| **D2/D3** | both admission points read the ONE denylist | fixture stored 1 of 6 declarations → **6 of 6**; php `self` and sql `program` still correctly refused |
| **D10** | backbone cross-language invariants can no longer pass on an empty store | delete every cross-language row: old gate 31/31 green, new gate 33/36 RED |
| **D15** | backbone wiring checks are behavioural, not text-scrapes | deleting the real call and leaving a comment: old 31/31 green, new 37/38 RED |
| **D1** | the actionability gate's premise was stale; percentage now equals the report's own arithmetic | 18 scored + 1 informational, not 14 |
| **D6/D5** | deleted two dead modules (331 + 1,627 lines) with recorded reasons | zero importers proven by grep |
| **K8** | `_i13` cannot overwrite a binding it did not make | guard can only keep, never remove |
| **R4** | gate refusals are logged instead of discarded | both call sites |
| **R9** | gravity check added + false-positive guard | a complexity-1 symbol outranked a 1,060-complexity one by 12× |
| **R7** | both import-resolution numbers named, gap stated | 26.8% vs 72.8% in one report |
| **W9–W12** | `bb_impact` absence filter, `bb_patterns` footer, health `errorsIgnoreCompleteness`, cross-language never-computed | committed earlier this session |

## Refuted / not defects (spending no budget on these)

A3 (TS is now the majority, not JSON) · A5, G8, G12, H4, K14/K15 (measured sound) ·
**H1** (2,314 lines → 133 symbols looked catastrophic; the file is 47.7% comments and
all 17 declarations are indexed) · **K13** (index-lock already checks pid liveness via
`/proc/<pid>/stat`, including zombies) · **R1** (89% no-op was the old index; 29% now) ·
**W2's "280 files"** (an independent oracle corrected it to 2 — the 280 came from
regex matches inside template-literal fixtures) · W5, W15 (retracted by the hunter).

## Still open, by owner

**Lead (resolver core, `parallel-indexer.ts`):** C7, D4, D5(dup ids), D7, D8, D10, D11,
D12, K1, K2, K3, K5, K6, K7, K9, K10, K11, K12, K16, K17, R2, R5, R6, R9(verify)

**Agent A (analyzers):** W6 (bash phantom variables), W7 (source_text inverted by kind),
A2, A4 (parse errors duplicated 64→32), G1 (markdown prose as `class`), G2/G3/G4,
G9, H2, I9, J6 — *agent A died after completing W2/W3/W4*

**Agent B (tools/gates/docs):** D2/D3 gate, D1 wiring, D11, D12, D14, D7, L6, L7, L8,
W13, W14, W20, B4/C4/C5, F7, D4 — *agent B died after D10/D15/D1*

**Agent C (embeddings/enrichment/classification, never launched):** E1–E9, F1–F5,
G5/G6/G7/G10/G11

## The operational lesson

Ten teammates died mid-task to provider refusals, not to the work. What survived was
work committed incrementally, and what was lost was work held in an agent's head. Every
fix must be followed by a commit; a summary is not a deliverable.
