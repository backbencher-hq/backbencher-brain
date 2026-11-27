# Adoption — do agents use bb when the task needs retrieval?

**Status: one mechanism is demonstrated; its effect on outcomes is not yet measured.**

This is part of the agent-utility benchmark: the same task, the same model, the same harness, with
one piece of the prompt changed at a time, counting what the agent actually calls.

## Why adoption comes before accuracy

On the replay corpus (small, single-file bug fixes) every bb-mounted arm made **0 bb calls**, while
the probe proved the tools were mounted and answering. A tool nobody invokes cannot be scored, so a
score in that state says nothing about bb — it measures the absence of a tool call.

Two explanations were ruled out:

| candidate | what rules it out |
|---|---|
| the tools were not really mounted | the probe makes a real `bb_search` call and gets answers from the index |
| the agent tried bb and rejected it | the transcripts contain no mention of a bb tool, an index or a graph — the agent never considered it |

## The experiment

`script/bench/diagnose-adoption.ts` runs **the same T3 localization task** (`t3-filemap-355d917`,
execa, cross-file), arm C, and varies **only the prompt text**:

| variant | what the agent is given |
|---|---|
| `baseline` | the manual block, exactly as the benchmark ships it ("prefer these tools") |
| `imperative` | a mandate placed first, naming the order of operations: call `bb_search` before reading a file |
| `named` | the manual, plus the task restated in the vocabulary the tool is built for (`bb_impact`) |
| `no-manual` | bb mounted, no manual block — is the manual load-bearing at all? |

The measurement is adoption: did the agent call a bb tool, how many times, which tool first. Only
runs the instrument marks `valid` count; a run killed before its task turn is reported as such and
is never read as "0 calls".

## Result so far

**No adoption figure is published yet.** The matrix has one measured cell — `baseline`, which made
**0 bb calls** — and thirteen cells whose turns the provider refused before the task began, so they
carry no number. A run that never reached the task turn is reported as unmeasured, not as a zero.

An earlier pass produced one valid `imperative` run that adopted (3 calls, `bb_search` first), and
its evidence was overwritten by a later pass before the wave naming was fixed. That observation is
therefore not published: it will be re-measured under names no repeat can collide with, and the
figure goes in this page only when its run is on disk.

## What this implies about the corpus

This is consistent with the earlier probe measurement on the same repository: a 476-file impact
question drew **15 bb calls** (including `bb_impact` returning 61 affected functions), while
single-file bug fixes drew 0. The corpus — not the product — decided whether the tools were used.

## Next

Three repetitions of all four variants on this task, each cell retried until the instrument can
measure it, so an adoption difference carries a reliability figure instead of a single run.
