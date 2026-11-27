# T3 corpus — what 32 valid cells actually say

**Scope:** every valid `T3-filemap` cell on disk, across all waves (T3W1, T3W2, T3W3,
DIAG, DISC3, smoke and gate runs). Cells invalidated by the harness (contamination,
probe failure, budget) are excluded, not counted as zeros.

**Status: the corpus discriminates. The arms do not — because bb is never invoked.**

## The measurement

| metric | value |
|---|---|
| valid graded cells | 29 |
| perfect (`f1 = 1.000`) | 4 (13.8%) |
| `f1` range | 0.333 – 1.000 |
| cells with **zero** bb calls | 26 of 29 (90%) |
| cells with ≥1 bb call | 3 |
| perfect cells that called bb | **0 of 4** |

`f1` by arm over all valid cells:

| arm | cells | mean f1 | bb calls |
|---|---|---|---|
| A (no bb) | 16 | 0.780 | 0 |
| C (bb mounted) | 13 | 0.723 | 3 total |

## Finding 1 — the corpus does discriminate

An earlier reading of this corpus was wrong, and the wider table corrects it. Two
tasks did score `f1 = 1.000` with zero bb calls, which suggested the tasks were
trivial. Across all 29 graded cells that is not true: **25 of 29 fell short of a perfect
set**, spread from 0.33 to 0.91. A task family that no agent fully solves 86.2% of the
time is not a ceiling effect.

The 2-file task (`t3-filemap-355d917`) is genuinely easy; the corpus is not.

## Finding 2 — the arms are indistinguishable, and not because bb is bad

`A` and `C` score `0.780` and `0.723`. That is not evidence bb does not help. It is
evidence bb was not used: **10 of 13 arm-C cells made zero bb calls**, so the two arms ran
essentially the same treatment and a tie is the only possible result.

An arm that never invokes the treatment cannot measure it. Publishing "A ties C,
therefore bb does not help" from these cells would be a false claim, and this page exists
to prevent exactly that.

## Finding 3 — where bb *was* called, it did not obviously help

Three cells made a bb call and scored 0.667, 0.333 and 0.500 — below the arm means.

This is n=3 and must not be read as a trend. It is recorded because it is the opposite of
the hoped-for direction and would be dishonest to omit. Before any conclusion it needs a
population of cells where bb is actually invoked, which does not exist yet.

## What this changes about the plan

The critical path is **not** more corpus and **not** more A-vs-C cells on a treatment
nobody receives. It is:

1. **Make arm C actually use bb**, then re-run A-vs-C. This measures what the product is
   worth *when used*.
2. **Report separately** that the shipped manual does not cause use — that is a packaging
   finding with its own evidence (see `ADOPTION-DIAGNOSIS.md`), not a benchmark defect.

Both are honest. Conflating them is what produces a number that looks like a verdict on
bb and is really a measurement of the prompt.

## Rules a cell must satisfy to appear here

- status `valid` (contamination, dead probe and exhausted budget are excluded);
- graded against the corrected answer key (source files only, test paths excluded);
- reached the network gate clean;
- the probe found a real symbol in the repository before the task began.

## Evidence

Each cell is `benchmarks/.work/<wave>/runs/<runId>/` containing `run-record.json`,
`trace.ndjson`, `probe.ndjson`, `prompt.txt` and, when graded, `grade.json`. The wave
directories are the record; this page is the reading of them.
