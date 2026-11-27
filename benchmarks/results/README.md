# Benchmarks — what we measured, and what the numbers mean

Three pages carry the detail, in this order:

1. `ADOPTION-DIAGNOSIS.md` — do agents use bb when the task needs retrieval?
2. `T3-EXECA/FINDINGS.md` — the localization corpus (execa, 686 files), its rules and its state.
3. `EXECA-PROBE/FINDINGS.md` — the first measurement that made the campaign change course.

## The question

Does bb help an agent do code work? Same model, same prompt, same task, with and without bb.

## What we know

**Task shape decides whether the tools are used.** On a 476-file impact question in execa, the agent
made **15 bb calls**, including `bb_impact` returning 61 affected functions. On twelve single-file
replay tasks it made **0**, and it was right not to: `grep` answers those. An instrument that never
sees a tool invoked cannot measure it, so the corpus moved to the shape that invokes it.

**Adoption responds to a first-position mandate.** On the T3 localization task, the variant that
tells the agent to call `bb_search` before reading a file adopted it (3 calls, `bb_search` first).
The passive manual block did not.

**No effect size is published yet.** Every earlier wave was graded against an answer key that
contradicted its own prompt, or was contaminated by the task's own upstream commit, and is therefore
excluded. The first clean T3 wave is next.

## Waves

| wave | state |
|---|---|
| W0 | harness only |
| W1 | excluded — the workspace sat inside the checkout, so the answer key was reachable |
| W3 / W4 | replay corpus: solvable tasks, all arms 1.0, bb calls 0 (single-file fixes) |
| EXECA-PROBE | 476-file impact question: 15 bb calls, `bb_impact` → 61 functions |
| T3W1 | excluded — the task's own fix commit was reachable from the network |
| T3W2 / T3W3 | excluded — graded against an answer key that included test paths |
| DIAG | adoption experiment; valid runs only, retried until the cell is measured |

## Corpus

| project | repo | size | track | tasks |
|---|---|---|---|---|
| ts-project1 | p-queue @ `7f272ab5` | 27 files | T1 replay | 6 |
| ts-project2 | immer @ `784c86bb` | 169 files | T1 replay | 6 |
| ts-project3 | execa @ `6f856d55` | 686 files | T1 replay | 0 (parked) |
| ts-project4 | execa @ `6f856d55` | 686 files | T3 file-map | 8 |

## How a number becomes publishable

- every arm records its exact prompt, its model, its tool inventory and its embedder;
- every published figure is recomputed from the run records, never from a summary;
- a run is published with its trace, its submission patch and its grade;
- an invalid run is reported as invalid and is never read as a zero.

## Next

1. Finish the adoption matrix (four variants, three repetitions, invalid cells retried).
2. Run the first clean T3 wave: arms A and C, 8 tasks, paired.
3. Generate the three report levels from that wave: per project, per language, overall.

> Method and reproduction: `docs/benchmarks/DESIGN.md`, `HARNESS.md`, `METHODOLOGY.md`,
> `PROTOCOL-VS-EXECUTION.md`. Raw runs: `benchmarks/.work/<wave>/runs/<id>/`.
