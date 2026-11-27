# T3 corpus — what 32 valid cells actually say

**Scope:** every valid `T3-filemap` cell on disk, across all waves (T3W1, T3W2, T3W3,
DIAG, DISC3, smoke and gate runs). Cells invalidated by the harness (contamination,
probe failure, budget) are excluded, not counted as zeros.

**Status: the corpus discriminates. The arms do not — because bb is never invoked.**

## The measurement

| metric | value |
|---|---|
| valid graded cells | 39 |
| perfect (`f1 = 1.000`) | **33 (85%)** |
| `f1` range | 0.40 – 1.000 |
| cells with **zero** bb calls | 34 of 39 |

`f1` by task, after re-grading every cell against the current answer keys:

| task | cells | perfect | f1 distribution |
|---|---|---|---|
| `355d917` | 10 | **10** | 1.0 throughout |
| `cb8aaf6` | 10 | **9** | 0.92 then 1.0 |
| `523cf9b` | 7 | **6** | 0.40 then 1.0 |
| `580b250` | 4 | **3** | 0.67 then 1.0 |
| `80b01e9` | 3 | **3** | 1.0 throughout |
| `708fed7` | 3 | 1 | 0.77, 0.91, 1.0 |
| `f5772f3` | 1 | **1** | 1.0 |
| `236c831` | 1 | 0 | 0.67 |
| **total** | **39** | **33 (85%)** | |

## Finding 1 — the corpus is AT CEILING, and that is the blocker

**85% of all valid cells recover the exact file set.** That is a ceiling effect: a task
already solved five times out of six cannot register an improvement, because there is no room
to improve into. At ceiling, the arm comparison is uninformative *by construction* — both arms
sit at the top of a saturated measure and any difference is noise.

This page previously claimed the opposite, that the corpus discriminated, and the claim was
built on stale grades. It is withdrawn.

## Finding 2 — bb is not invoked, which is a second, independent problem

Separate from the ceiling: **34 of 39 valid cells made zero bb calls**, including arm-C cells
where the tools were mounted and answering. So even with a discriminating corpus, the default
treatment would still be "run the arms without the tool".

Both problems are real and they are ordered: the ceiling means a task cannot move; non-adoption
means the tool would not move it if it could. Fixing only one produces a number about the other.

## Finding 3 — where bb *was* called, nothing separates it from a checklist

Four controlled experiments (see `FORCED-ADOPTION.md`) forced bb to be used and compared
against prompts that demanded the same thinking without bb:

| condition | bb calls | f1 |
|---|---|---|
| scope-thought only, no bb | 0 | 1.000 |
| one `bb_ask`, freeform | 1 | 1.000, 1.000 |
| procedure checklist, no bb | 0 | 1.000 |
| forced bb, 3 mandated calls | 3 | 1.000 |

Every one of them reaches a perfect set. At a task that is already at ceiling, no treatment
can be distinguished from any other — which is Finding 1 again, confirmed from the other side.

## What this changes about the plan

The critical path is now **corpus difficulty**, and nothing else. A benchmark whose task is
solved 85% of the time cannot measure a tool's contribution regardless of how many arms are
run or how the prompt is worded.

Ranked by what actually unblocks a number:

1. **Raise task difficulty** until baseline accuracy sits near 50% — the only region where a
   treatment can show an effect. Candidate levers: larger expected file sets (the commits
   with 5–6 files were the only ones with any spread), cross-module changes, and tasks whose
   file set is not inferable from the change description alone.
2. **Verify the ceiling before every wave.** A task whose last N valid cells are all perfect
   is retired from the discriminating set; that check is cheap and would have caught this.
3. **Keep the adoption finding separate.** "The shipped manual does not cause use" is a
   packaging result with its own evidence, not a benchmark defect.

Both are honest. Conflating them produces a number that looks like a verdict on bb and is
really a measurement of the prompt.

## Rules a cell must satisfy to appear here

- status `valid` (contamination, dead probe and exhausted budget are excluded);
- graded against the corrected answer key (source files only, test paths excluded);
- reached the network gate clean;
- the probe found a real symbol in the repository before the task began.

## Evidence

Each cell is `benchmarks/.work/<wave>/runs/<runId>/` containing `run-record.json`,
`trace.ndjson`, `probe.ndjson`, `prompt.txt` and, when graded, `grade.json`. The wave
directories are the record; this page is the reading of them.

## Finding 4 — harder tasks were found, and they fail by MISSING files

Four commits from the same repository with larger, less inferable file sets were anchored
against the current pipeline. Baseline (arm A, no bb) on three of them:

| task | expected files | baseline f1 | how it fails |
|---|---|---|---|
| `0a7b4f8` | 5 | **0.889** | missing 1, invented 0 |
| `2633abb` | 5 | **0.750** | missing 2, invented 0 |
| `74b854a` | 6 | (running) | — |

These are the first tasks that are **not at ceiling for a reason other than the answer key**.
The failure mode is the useful one for a retrieval benchmark: the agent names a correct subset
and **misses** files it did not know were involved, rather than spraying plausible extras.
Spraying would be punished by precision; missing rewards a tool that reveals what depends on
what.

Compare with the saturated tasks: `355d917` (2 files) was 10/10 perfect and `80b01e9` (1 file)
3/3 perfect. **Task size predicts difficulty far better than commit subject does** — the corpus
should be built from commits touching 5+ source files.

### What is still missing before an effect can be claimed

A 0.75–0.89 baseline is closer to the 50% region but not in it. `74b854a` (6 files) and the
32-file `964f650` are anchored and unmeasured; the 32-file commit is a bulk mechanical change
and will probably fail for the wrong reason (naming all 32 is not a reasoning task), so it is
kept as a saturation marker rather than as a discriminating task.
