# T3 — localization corpus (execa, 686 files)

**Track:** `T3-filemap` · **project:** `ts-project4` · **repo:** `sindresorhus/execa` @ `6f856d55`
**Tasks:** 8, all anchored from commits dated after the model's training cutoff (2025-06-01).

**Status: the corpus is ready; no T3 result is published yet.**

## What the task asks

The agent is given a change description and must name the set of **source** files that change
requires. The ground truth is the real commit's own file list, scored as set-F1 (precision weighted
equal to recall, so naming every file in the repository does not win). A run counts as ✅ only on an
exact match; the F1 is published beside it.

## Why this task shape

It is the shape where the tools are actually needed. Measured on this repository: a 476-file impact
question drew **15 bb calls**, including `bb_impact` returning 61 affected functions, while
single-file bug fixes drew **0**. An instrument that never sees a tool invoked cannot measure it, so
the corpus is pointed at the shape that invokes it.

## Corpus contents

| field | value |
|---|---|
| tasks | 8 (`t3-filemap-236c831`, `-355d917`, `-523cf9b`, `-580b250`, `-708fed7`, `-80b01e9`, `-cb8aaf6`, `-f5772f3`) |
| expected files per task | 1–6 source files, taken from the commit itself |
| excluded | test-only paths from the same commit (`test-d/…`), so the answer key matches the prompt's own instruction |
| budget | 40 steps · 200 k tokens · 600 s per run |
| model | `deepseek-v4.1-flash` via the harness recorded in each run record |

## Rules a T3 run must satisfy to count

- the answer is graded against the corrected answer key (source files only);
- the run reached the network gate clean — a task whose answer is fetchable from the upstream
  repository is not a measurement of reading code;
- the probe turn found a real symbol in the repository before the task began;
- the published figure carries its unit: set-F1, ✅ only on an exact set.

Runs from earlier waves were graded against a key that included test paths and are **not used**;
they are kept on disk for the record but contribute no number.

## Next

The first clean wave: arms A and C on all 8 tasks, paired per task, then the three report levels
(per project, per language, overall).
