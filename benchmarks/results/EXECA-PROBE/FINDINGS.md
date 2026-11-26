# The execa probe: an agent DOES reach for bb — when the question needs it

**One task, one agent, one repo. No grading, no arms, no wave. ~40 minutes.**
This is the experiment that should have been run first.

## The question

> "I need to change the internals of `execaSync` — specifically how it handles its options.
> List every function in this codebase that would be affected, directly or indirectly."

That is a **call-graph** question on a 476-file library. `grep execaSync` finds the name; it
cannot tell you the 61 functions that depend on it.

## Result — the agent used bb 15 times

| tool | calls | what it answered |
|---|---|---|
| `bb_impact` | 1 | **61 impacted functions** (48 direct) |
| `bb_analyze` | 8 | callers/callees per symbol |
| `bb_graph` | 2 | `execaSync` 69 callers; callees depth 2 |
| `bb_search` | 2 | symbol + source lookup |
| `bb_health` | 1 | confirmed the index |
| `bb_index` | 1 | built the index itself, unprompted |

Against **44 host tool calls** (`read`/`bash`). So: not "bb replaced everything", but **bb was
chosen deliberately for the part host tools cannot do** — and the final answer is built on
`bb_impact`'s 61-function result.

The agent's own summary shows it understood the graph's limits rather than trusting it blindly:

> "One trap the graph surfaces: `createExeca` has essentially no statically-resolved *callers*
> ... and `execaSync` itself is a `constant`, so its caller set is test code only. The real
> blast radius is the **callee chain plus `index.js`**."

## Why this contradicts the earlier result, and who was wrong

The W1/W2 waves found **zero bb calls in every task turn** (verified again: 10 arm-C/D traces,
0 calls). The obvious reading was "bb is undiscoverable". That reading was **too pessimistic**,
and the difference is the task:

| | W1/W2 tasks | this probe |
|---|---|---|
| shape | fix a bug in **one** file | impact of a change across **476** files |
| does `grep` suffice? | **yes** — read the file, fix it | **no** — needs the call graph |
| bb calls | **0** | **15** |

**So the finding is conditional, not absolute: agents don't use bb when grep is sufficient.**
On this corpus they were right not to. That is a *fit* problem, not a discoverability problem,
and my earlier conclusion stated it too strongly.

## A real defect this exposed — in my own harness

The first run of this probe made only **3** bb calls, and the agent's reasoning said:

> "The bb index can't be created (sandbox prevents writing outside workspace). So use file-based
> analysis."

That was **my setup error, not bb's**: `bb` writes its project store to `$BB_DATA_DIR` /
`~/.bb`, which is outside the workspace sandbox. The benchmark harness sets `BB_DATA_DIR`
(`run-arm.ts:394`), so its runs were fine — but a hand-run probe silently degrades into
"bb looks broken" when that variable is missing. Two lessons:
1. any probe must set `BB_DATA_DIR` explicitly (this one does now);
2. **`bb_health` reporting `files=0` should have been a loud failure, not a shrug** — the agent
   indexed the project itself as a workaround, which is a reasonable recovery but means a
   misconfigured install can waste a whole turn.

## What this changes about the plan

The benchmark did not need five arms and 30 cells to answer "is bb useful". It needed **one
task of the right shape**. That is the expensive lesson of the last 22 hours.

Next, in this order:
1. **Re-run the W1/W2 tasks' *class* is the wrong corpus.** Build the roster from *impact and
   comprehension* questions (T3), not single-file bug fixes (T1). One good T3 task outperforms
   six saturated T1s.
2. Now that a T3 task demonstrably elicits bb use, the five-arm comparison finally measures
   something real: does bb's answer make the agent **faster or more correct** at T3, versus
   grep? That is a benchmark worth running.
3. The `files=0` health case should be surfaced by the probe as a hard error in the harness.

> Evidence: `transcript.ndjson` (795 lines, complete NDJSON including every thinking block and
> tool result). Repro: index the execa clone with `BB_DATA_DIR` set, then ask the question in
> `probe-task.md`.
