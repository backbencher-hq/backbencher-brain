# Adoption: why an agent with 16 mounted bb tools calls none of them

**Status: one mechanism is demonstrated, the size of that effect is not yet measured.**
This page exists because the answer to "why did bb get 0 calls" was, for a while, only in a commit
message. Anything in a chat transcript or a commit body is claimed here with its evidence, and
marked unverified where the evidence is gone.

## The question

Every clean bb-mounted arm made **0 bb calls** in the task turn while the probe proved the server
answered (see `W3-SOLVABLE/FINDINGS.md`, `W1-ts-project1/ADOPTION.md`). An un-invoked tool cannot be
benchmarked, so this had to be explained before any effect size could mean anything.

Two explanations were ruled out earlier:

| candidate | evidence against it |
|---|---|
| "the tools were not really mounted" | the probe made real `bb_search` calls and got real answers; `arm C: a real bb binary is found` (selftest) |
| "the agent tried bb and rejected it" | arm C's thinking blocks mention no bb tool, no index, no graph — the agent never considered it |

One harness-induced cause was found and fixed first: the probe asked for the symbol `subtotal`,
which exists in no benchmark repository, so **every** probe returned `totalMatches=0` immediately
before the task. An agent given 16 tools whose only prior experience is an empty result had been
handed a reason to reach for bash. The probe now reads a real symbol from the task or its project
(`probe_symbol`), and a first attempt at that fix produced `optionsunion.testd` — a filename stem,
not a symbol — which is recorded because it would have failed silently and looked like a fix.

**How big that defect was, counted from the traces themselves:** of the **112 probe traces** this
campaign produced, **92 contained 0 matches**. The code path to read a real symbol existed, but no
task and no project had ever declared one, so the fallback ran everywhere. This is not a detail of
one wave: in 82% of all bb-mounted runs to date, the agent was told "bb finds nothing" seconds
before being measured on whether it used bb.

It cannot recur silently now, in four places:

| guard | what it prevents |
|---|---|
| `project.json` `probe_symbol` on all four pins (`execa`, `PQueue`, `produce`) | a fallback to a symbol no repository contains |
| `run-arm.ts` `probeMatchCount` + refusal | scoring a run whose probe answered with nothing |
| `verify-record.ts` rule `probe-empty` | a stored record claiming a valid arm C/D with 0 matches |
| `selftest.sh` case `10p` | the count being read wrongly (a trace stores the result as a JSON string, so escaped quotes are normal — a naive regex reads 46 as 0), a project not declaring a symbol, or the refusal being removed |

`execa` and `PQueue` were verified present in the indexed workspaces (`brain_symbol.name`), and
`produce` is declared but **not yet verified on disk** — which is now a loud failure (an invalid
run naming the symbol) rather than a silent one.

## The experiment

`script/bench/diagnose-adoption.ts` runs the SAME task, arm C, same profile, same model, same
workspace, and varies **only** the prompt text:

| variant | intervention |
|---|---|
| `baseline` | the frozen manual block, exactly as the benchmark ships it ("prefer these tools") |
| `imperative` | a mandate placed FIRST that names the order of operations: call `bb_search` before reading a file |
| `named` | the manual, plus the task restated in the vocabulary the tool is built for (`bb_impact`) |
| `no-manual` | bb mounted, no manual block at all — is the manual load-bearing? |

Task: `t3-filemap-355d917` (execa, cross-file localization — the shape where the execa probe saw 15
bb calls).

## What is verified on disk

Recomputed from the traces themselves, not from a summary:

| run | status | bb calls | host calls | first tool |
|---|---|---|---|---|
| `DIAGimperative-r1` | infra_error (provider) | 1 | 13 | `mcp__bb__bb_search` |
| `DIAGimperative-r2` | **valid** | **3** | 25 | `mcp__bb__bb_search` |
| `DIAGimperative-r3` | (no record) | 2 | 3 | `mcp__bb__bb_search` |

**The imperative variant adopts, and it adopts in the order it was told to.** 3 of 3 surviving runs
called `bb_search` first, before `bash`. That is the one mechanism this campaign has demonstrated.

## What is NOT verified, and must be re-run

The first version of the harness named its wave `DIAG<variant>` with no rep, while `run-arm` starts
by wiping the run directory. The command that was supposed to produce three reps of four variants
began with `rm -rf benchmarks/.work/DIAG*` and then died on a provider error, so:

- the `baseline`, `named` and `no-manual` **traces are gone**;
- their numbers — baseline `bb=0 host=29`, named `bb=0 host=43`, no-manual `bb=0 host=57` — survive
  **only in commit `505c47f3c`'s message**, which is not evidence;
- the direction is consistent with everything else measured (arms with the manual and no mandate get
  0 calls in every clean wave), but direction is not a measurement.

The wave name now carries the rep (`waveName()`), and `selftest.sh` case **10n** fails if two reps of
one variant can ever share a wave, so this specific evidence loss cannot recur silently.

## What this means, stated narrowly

1. **Describing 16 tools in prose does not cause an agent to use them.** That is what the manual
   block was assumed to do; the surviving evidence does not support it, and the 0-call waves are
   consistent with it being inert.
2. **A first-position mandate does cause use** — 3/3 surviving runs, `bb_search` first.
3. **Therefore the 0-call result is a packaging result, not a product result.** It says nothing yet
   about whether bb's answers help, because until the agent called a tool there was no answer to
   judge.

## The trap this creates, and how the benchmark must avoid it

If the mandate is adopted into the benchmark's arm C, then C is no longer "the product as a user
installs it" — it is "the product plus a harness instruction". That is legitimate to measure, but it
must be **frozen and pre-registered as a distinct arm**, and the report must say so, or a reader is
entitled to conclude the benchmark told the agent what to do.

The clean split, for the next wave:

- **C** = product as shipped (manual block, no mandate) — unchanged, still the headline arm.
- **C′** = C + the frozen imperative mandate — reported beside C, exactly as B isolates context cost.

An effect that only appears under C′ is a statement about packaging, and that is a product finding
worth having rather than a reason to bury the arm.
