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

## The result

| arm | status | score | bb calls | tokens in | static prefix |
|---|---|---|---|---|---|
| A (no bb) | valid | **1** | 0 | 188,684 | 5,940 |
| B (manual block) | valid | **1** | 0 | 141,865 | 6,703 |
| C (bb mounted) | **invalid** | — | — | — | — |
| D (C + skills) | valid | **1** | 0 | 496,934 | 23,485 |
| E (placebo) | **invalid** | — | — | — | — |

**0 contaminated traces** (the first wave had 18 of 27).

Arms C and E were invalidated by `FREEPI_ADS_REQUIRED` — the provider refused the session in
~9 s, so no measurement was taken. Correctly excluded rather than scored as arm failures.

## What this does and does not say

**It does say:** the harness now produces a real, reproducible, solvable measurement. A task
that every previous wave scored 0 on now scores 1 for the arms that completed. That is the
first trustworthy signal in the campaign.

**It does not say** anything about whether bb helps:
- C (the arm that would answer that) did not complete;
- 0 bb calls again, which is *expected* — this is a one-file fix where `grep` suffices, and the
  execa probe showed the same model makes **15** bb calls when the question needs a call graph.

The binding constraint is now **task shape**, not harness correctness. Measuring bb on
single-file bug fixes is measuring it where it has nothing to add.
