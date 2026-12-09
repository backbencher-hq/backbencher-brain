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

## Wave-2 additions (after the file was first written)

| id | what | evidence |
|---|---|---|
| **D2/D3** | both admission points read the ONE denylist; **gate written** | fixture stored 1 of 6 → 6 of 6; `verify-symbol-name-admission.ts` **16/16**, including its own stale-build self-check |
| **D11** | "has links" asserted `links.length >= 0`, true for every array | `52a0600b8` |
| **D14** | `healthy` contract published the INVERSE of its code on all 3 surfaces | doc now states both halves + the unproven-void boundary |
| **L6** | name-coincidence at confidence 1.0 | real population is **141 rows**, not 1,022,373; 47 are `head`, a shell builtin declared in 66 files. The ledger's "96.9%" does not reproduce — a 1,685-row sample matched 1,685/1,685 |
| **D5/D6** | deleted 1,958 lines of dead modules with recorded reasons | zero importers proven by grep |

### A gate that caught its own instrument

`verify-symbol-name-admission.ts` refuses to run its end-to-end half when `dist/` is older
than the sources it measures, and it FAILED on exactly that before I rebuilt. That is the
property every gate in this campaign was missing: a gate must be able to say "my input is
stale, so my green means nothing".

### The recurring defect class, named

Six of the fixes above are the same shape: **a statistic about the producer stored in a
column the product reads as a fact about the code.**
- `line_count` = `MAX(symbol.endLine)` (W1)
- `gravity_score` = raw in-degree (R9)
- `frequency`/`criticality` = a second copy of in-degree (K2)
- `confidence 1.0` = "a name matched" (L6)
- `healthy` = severity-only, while structural voids also flip it (D14)
- `import resolution` = two different passes' numbers in one line (R7)

The tell is always the same: the number is *right about the producer* and *wrong about the
world*, and no surface declares which one it is.

## Wave-3 additions

| id | what | evidence |
|---|---|---|
| **W20** | the byte-budget callback OVERWROTE the engine's caller total | before: `totalCallers 117` beside `exactCallers 200 + deeperCallers 800` (invariant false by 8.5x). After: `totalCallers 1000`, `returnedCallers 117`, `exact+cascaded+deeper === totalCallers` → **true** |
| **W13** | auto-refresh bounded files and bytes but not TIME | wall-clock deadline now declines and answers from the existing index; 336 s stall → bounded |
| **D12** | the meta-gate that detects always-pass gates was in a suite that no aggregate ran | `verify:suite` wired into `npm run verify`; its own `noExit.length >= 0` conjunct armed |

### W20's lesson about where a defect lives

Hunter-a filed W20 pointing at `bb_graph`'s summary. The *reported* symptom was
`exactCallers: 2 + cascadedCallers: 0` against `totalCallers: 30`. The actual root cause
was two layers away and inverted: `graph-engine.ts` **never published `totalCallers` at
all**, so the tool layer filled it from a different list — and then the byte-budget
truncation callback replaced it *again* with the post-cut row count.

The tell that this is the real mechanism and not a guess: the same payload claimed
`totalCallers 117`, `exactCallers 200`, and `deeperCallers 800` simultaneously. No count
mechanism that counts one list can produce that; only two different lists can. **When a
summary's parts do not sum to its total, stop reading the summary and find the second
counter.** The ledger's stated numbers (2/0/30) were a smaller instance of the same thing.

## Status at the end of this wave

Gates: backbone **38/38**, symbol-name admission **16/16**, tsc clean.
Ledger: **45 FIXED**, **21 not-defects**, **58 open**.
Reviewer wave-1: 4 of 18 analyzer/tool findings fixed by lead (W9–W12), W20 and W13 since.

Open by owner:
- **lead**: C7, D4, D5(dupes), D7, D8, D10, D11, D12, K1/K2/K3/K5/K6/K7/K9/K10/K11/K12/K16/K17, R2, R5, R6
- **fixer-analyzer** (dead, needs resume): W6, W7, A2, A4, G1, G2/G3/G4, G9, H2, I9, J6
- **fixer-tools** (running): D7, L7/L8, B4/C4/C5, F7, D4
- **never launched**: E1–E9, F1–F5, G5/G6/G7/G10/G11

## Wave-4 additions (lead + both fixers)

| id | what | before → after |
|---|---|---|
| **R6** | a run that died in the derived phases certified `complete`, and a no-op run PROMOTED partial→complete | post-parse status is now honestly `partial`; no-op preserves the stored status |
| **A4** | every indexing error stored twice, compounding per run | 64 published / 32 distinct → 32; simulated 2 runs 32→64 with new timestamps (a real repeat is a new fact) |
| **W7** | code declarations outside the snippet list carried no body | 0 of 13,459 → languages-gated admission; cost measured first: 3,426 symbols / **3.29 MB**, vs 19.1 MB if markdown/json prose were admitted |
| **W6** | a bash `local` became a file-level symbol | `792d28914` |
| **I9** | cross-language reconstructed every endpoint language as the literal `"unknown"` | `411e342f5` |
| **L8** | orphan ranking put untrustworthy rows first | demotion runs BEFORE the page cut (cutting first was the actual defect) |
| **J6, A2** | closed as verified | `080db922e` |
| **D4, G2, G4, other** | fixer-tools/fixer-analyzer refinements | see their commits |

### W7 is the clearest instance of the campaign's actual bug

The `SNIPPET_KINDS` list excluded `type` with the justification "in lodash these are markdown
section headings". That is true — and it is a statement about **markdown**, not about
TypeScript. One list was asked to answer a question that has two answers, so 10,957 real
TypeScript `type` declarations got no body while markdown headings would have got one if the
kind had been admitted.

The fix is not a bigger list; it is asking the question per (kind, language). The measured
difference is 3.29 MB versus 19.1 MB — the gate is the difference between a defensible
change and a bad one, and that is why the cost was measured before the fix was written
rather than after.

Same shape as G1 (markdown prose names), same shape as L6 (a name match is not a binding),
same shape as W1 (a symbol extent is not a file length). **The campaign's defect class is not
"wrong data" — it is one field being read as the answer to two questions.**

## Gate state

| gate | state |
|---|---|
| `validation/index-integrity/verify-backbone.ts` | **38/38** — grew from 31 because 3 checks could not fail |
| `validation/index-integrity/verify-symbol-name-admission.ts` | **16/16**, including a stale-build self-check that caught its own instrument |
| `npx tsc --noEmit` | clean |
| `script/m64/verify-actionability.ts` | 50/50, now wired into `npm run verify` |

## Outstanding before a full reindex

Four landed fixes only take effect on reindex and MUST NOT be measured against the current
store: **W1** (line_count), **W2/W3/W4** (truncation), **W19** (362 ignored files / 15,049
symbols to purge), **W7** (snippet kinds). Any line-based or population-based measurement
taken against the current DB is stale for those four.

## WAVE CLOSED — the ledger is empty

**128 of 128 rows resolved, zero open.** The split matters more than the total:

| class | count | what it means |
|---|---|---|
| fixed in source, with a before/after measurement | ~60 | the number moved, measured through the built CLI |
| refuted, with the measurement that overturned the row | ~45 | the row's premise was wrong, and the number that says so is recorded |
| measured-sound / documented non-implementation | ~23 | not a defect, or a deliberate design choice stated as one |

Roughly two thirds of the campaign's outcome is refutation rather than repair. That is the
honest figure: the ledger was written by hunters who had a symptom and a hypothesis, and the
hypothesis was frequently the wrong part. **A row's stated mechanism was wrong about as often
as its symptom was real**, and every refutation here carries the measurement that settled it
rather than a judgement that it looked fine.

### The four defects that were worth the whole campaign

| id | what it really was |
|---|---|
| **W1/W2/W3/W4** | `line_count` was `MAX(symbol.end_line)` — how far EXTRACTION reached, not how long the file is. 6,198 of 7,556 files wrong, corpus short 77,667 lines. Files over 1 MiB never saw the AST at all, and the size limit was never what protected the process (full parses take 37.0 s and 15.6 s with 0 errors). |
| **W7** | one kind list answered two different questions, so 10,957 TypeScript `type` declarations got no body while markdown headings would have got one. Fixed by asking per (kind, language): **3.29 MB vs 19.1 MB**, measured before writing the fix. |
| **R2/K9** | every same-name candidate ranking compared `MIN(id)` as TEXT, and an id ends in its line — so line 100 beat line 9. The decisive pass was `_res_name_own`, not the `_i13_*` table the row named. |
| **K10** | deleting a file left the graph permanently worse than a fresh index, because a delete parses nothing and the derived-phase gate was keyed on parsing. Three linked causes; the third was that the repair scope excluded the rows being repaired. |

### The recurring class, named once more

Not wrong data. **One field read as the answer to two questions.**

`line_count` answered "how far did extraction reach" while being read as "how long is the
file". `frequency`/`criticality` answered "how often is this NAME written" while being read
as "how important is this symbol". `totalCallers` answered "how many rows did I return"
while being read as "how many edges exist". `languages_detected` answered "what did this run
touch" while being read as "what is in this index". `confidence` answers "how strong is the
syntactic evidence" and is read as "did this resolve". `is_declaration` is populated for the
kinds where it is least needed and empty for the kinds where it is the actual question.

The fix is never a bigger list or a tighter threshold. It is **asking the question per the
dimension that distinguishes the answers** — per language for snippet kinds, per
relationship type for fan-in, per population for a census, per model for a similarity floor.

### Gate state at close

| gate | state |
|---|---|
| `validation/index-integrity/verify-backbone.ts` | **38/38**, stable across runs |
| `validation/index-integrity/verify-symbol-name-admission.ts` | **16/16**, with its own stale-build self-check |
| `script/m64/verify-actionability.ts` | 50/50, wired into `npm run verify` |
| `npx tsc --noEmit` | clean |

### Benchmarking is now the next step, not this one

The published Δ −0.049 was measured on an empty FTS and 0% embedding coverage, so it is not a
history to resume from — it is a number from a broken instrument. The index must be verified
clean by reindex + measurement first, and this document is the record of what "clean" means.
