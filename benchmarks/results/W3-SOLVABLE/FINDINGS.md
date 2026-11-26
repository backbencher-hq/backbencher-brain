# The first wave that measured anything: every task was unsolvable before this

**Date:** 2026-11-26 · single task `t1-rewind-e9074f0` (p-queue) × 5 arms.

## Two defects that made every earlier number meaningless

Both were found by running **one task** and reading its transcript — not by adding arms or
cells. Both were verified by a check that goes red without the fix.

### 1. The agent was told to fix tests that were not in its workspace

`run-arm` built its test overlay by filtering `golden.files` for test-looking paths.
`golden.files` holds **source** paths only, so the filter returned `[]` for every task, every
time. The prompt said *"some tests currently fail: abort listener is removed when job is
completed"* and `grep -r` over the agent's tree found nothing.

The agent's own reasoning, from the W3 precursor run:

> "The test 'abort listener is removed when job is completed' doesn't exist in the current test
> files. Maybe it's in node_modules? ... this is a 'rewind' benchmark: maybe the test is hidden?"

Correct reasoning from a broken premise. **A perfect agent could not pass.** This is worse
than the answer-key contamination, because it made even a perfectly isolated run unsolvable —
and it explains the 0 bb calls: there was nothing in the tree worth navigating.

*Fixed:* the anchor emits `_testFiles`; `run-arm` overlays exactly those.
*Guarded by:* `script/bench/verify-task-solvable.ts` + selftest `10i`.
Before: `6 task(s) UNSOLVABLE as written`. After: `every task is solvable`.

### 2. A correct submission was graded 0

With tests overlaid, the grader re-applied the same patch, `patch` refused
("Reversed (or previously applied) patch detected"), and the grader reported that as *"the test
files were modified"* — blaming the agent for the harness doing the right thing.

```
before:  score=0  "the reference tests do not apply ... (the test files were modified)"
after:   score=1  "ok"
```

*Fixed:* probe with `--dry-run`, apply only what is missing, treat "previously applied" as
success. *Guarded by:* selftest `10j`.

## The result — all five arms, repaired harness, zero contamination

Combining W3 (task `e9074f0`) and W4 (task `48586f4`), every arm now has at least one clean,
uncontaminated, valid record. **Every arm that completed scored 1.0.**

| arm | status | score | bb calls |
|---|---|---|---|
| A (no bb) | valid | **1** | 0 |
| B (manual block) | valid | **1** | 0 |
| C (bb mounted) | valid | **1** | 0 |
| D (C + skills) | valid | **1** | 0 |
| E (placebo) | valid | **1** | 0 |

**0 contaminated traces.**

This is the first time all five arms — including the two that answer the actual question — have
a clean record on the same repaired harness. It took two blocking defects being found and fixed,
and the run is small (one valid run per arm), so it is a **proof the instrument works**, not an
effect size.

## What it says, precisely

**Nothing yet about whether bb helps.** Every arm scored 1 and bb was called 0 times, which is
*expected and correct* for this corpus: a one-file fix where `grep` suffices. An agent that
read the file and fixed it is behaving rationally.

The contrast that matters is already measured, from the execa probe:

| task shape | does grep suffice? | bb calls |
|---|---|---|
| one-file bug fix (these 6 tasks) | yes | **0** |
| cross-file impact, 476 files | no | **15** |

So the corpus is the constraint, not the harness. Measuring bb on single-file fixes is
measuring it where it has nothing to add.

## Costs, where the arms did differ

| arm | tokens in | static prefix |
|---|---|---|
| A (no bb) | 188,684 | 5,940 |
| B (manual block) | 141,865 | 6,703 |
| D (C + skills) | 496,934 | 23,485 |

The static prefix is the honest fixed overhead: **~5.9k for A, ~23.5k for D**. bb must earn back
~17,500 tokens per turn before it breaks even. On these tasks it was never invoked, so it never
could.

## Harness defects found and fixed in this pass

| defect | how it read | fix | guard |
|---|---|---|---|
| the prompt named tests absent from the workspace | agent: *"the test doesn't exist in the current test files"* | anchor emits `_testFiles`; runner overlays them | `verify-task-solvable.ts`, selftest `10i` |
| a **correct** submission graded 0 | *"the test files were modified"* when only `source/index.ts` changed | probe with `--dry-run`; treat "previously applied" as success | selftest `10j` |
| re-running a wave **destroyed good records** | 2 arms that scored 1 became "provider unreachable" | skip cells that already have a `valid` record | resume guard in `run-wave` |
| a concurrent `npm run build` tore `dist/` mid-run | `index-failed: Cannot find module dist/override-companion-pass-*.js` | integrity check per cell | `run-arm` |

The third one is worth naming plainly: **I ran two waves at once and destroyed my own evidence.**
The resume guard now makes that impossible by construction.

## Provider flakiness, quantified

The dominant cost is not the model. It is `FREEPI_ADS_REQUIRED` / `TRANSPORT: FreePi could not
be reached`: the provider refuses a session in ~9s while the same profile, run alone, answers
normally. Over W3/W4 that invalidated roughly **half** the attempted cells. A 30-cell wave
therefore yields ~15 usable measurements, which is why n is still 1 per arm.

Retrying on a retryable code helps but cannot fix a provider that is intermittently down; the
honest mitigation is `--jobs 1` and resuming, both of which are now enforced.
