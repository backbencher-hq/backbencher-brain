# Adoption and provider findings

Records of what was measured about how agents reach for bb, and what limited the measurement itself.
These are findings, not current results — the headline answer is in
[`AGENT-UTILITY.md`](AGENT-UTILITY.md).

---

## 1. Adoption was a text problem, not a product problem

Across every arm-C cell using the original hand-written guidance block:

```
arm C / B / D, old manual   n=44   zero-bb 35 (80%)   mean 0.32 calls
```

Four out of five cells never touched bb. That number was read as "agents do not adopt bb" — a
statement about the tool.

The cause was two separate texts:

| location | what it said | used by |
|---|---|---|
| `src/cli/onboard.ts` (shipped) | "Use the bb MCP tools below for code questions" + a 16-row table | real users |
| `script/bench/manual-block.ts` (benchmark) | "prefer these tools over reading files one at a time" | every arm B/C/D cell |

Both described the tools accurately. Neither told the agent to call one. When the shipped text was
rewritten to lead with an action, arm C began making bb calls unprompted for the first time in the
campaign. **The measurement had been of the instructions, not the product.**

## 2. Forced adoption: the treatment can be delivered reliably

Requiring three specific calls per run produced exactly those three calls, in order, in every run.
This established that a null result elsewhere could not be attributed to the agent ignoring the
tools.

## 3. The single-task probe: retrieval happens when the question needs it

One task, one agent, one repository, no arms and no grading. Given a question that genuinely
requires cross-file structure, the agent reached for bb without being told to. This is the experiment
that should have run before the multi-arm waves: it showed the tool is used when the task makes it
necessary, which reframed the later null results as a **corpus** question.

## 4. Provider availability — the real constraint on measurement

A large share of the measurement window was not benchmarking. It was waiting for, retrying, or
mislabelling a provider that was not available. Two distinct failure modes:

- **transport failures** — the provider was unreachable mid-run, aborting a cell partway;
- **entitlement refusals** — the provider rejected the request outright.

Both are recorded because a run that dies mid-flight is not a "valid cell with a bad score", and
miscounting them inflates n with rows that measured nothing. Every published figure filters on
`status == "valid"`; the excluded counts are reported alongside.

The practical consequence: cell validity ran around three in four on a good day, which is why the
task set was narrowed to two cheap, stable tasks rather than the full corpus.

---

## Earlier corpora, superseded

Two earlier wave folders (`W1-ts-project1`, `W3-SOLVABLE`) recorded per-project results from the
first saturated corpus. Their numbers are superseded by the paired measurement in
[`AGENT-UTILITY.md`](AGENT-UTILITY.md) and are not republished here: the earlier corpus contained
tasks the control arm already solved perfectly, so it could not detect an effect either way. The
saturation problem and its fix are documented in that page's corpus section.

The T3-EXECA corpus notes recorded four claimed "advantages" for bb that were individually tested
and withdrawn once their controls were added. That history is why the surviving result reports
`p = 0.33` rather than a smaller number from a subsample.
