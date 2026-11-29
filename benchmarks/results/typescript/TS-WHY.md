# Why did bb not make the agent better?

**This page answers the question that follows the measurement: if bb did not improve the agent, is
the product useless, or was it not used, or was it used and did not matter?**

Every number here is parsed from transcripts and run records already on disk by
`script/bench/why.ts`. It needs no model and no provider, so it is reproducible on any machine with
the run records.

```
npx tsx script/bench/why.ts            # the six verdicts
npx tsx script/bench/why.ts --json     # the same, machine-readable
```

---

## The short answer

**bb was used, it returned genuinely new information, the agent used what it returned — and the
score did not improve.** The mechanism that survives is **M6: on this corpus, bb never did anything
the agent could not already do by reading the repository.**

That is a statement about the **task shape**, not yet about the product. See "What this means" at
the end, which is the part that decides what to build next.

---

## The six mechanisms

| # | mechanism | verdict | the measurement |
|---|---|---|---|
| M1 | **Delivery failure** — never called, or called a tool that retrieves nothing | **REJECTED** | 32 bb calls over 42 arm-C cells: **21 retrieval + 11 probe**. 66% retrieval. The treatment was delivered. |
| M2 | **Correct but ignored** — bb supplied a correct file the agent omitted | **REJECTED** | In all **12** cells with retrieval, the agent used every correct file bb handed it. |
| M3 | **No new information** — bb returned only what the agent already had | **REJECTED** | Only **26%** of bb's returned files were already in the agent's hands. bb delivered new candidates. |
| M4 | **The task does not reward it** — score not predicted by bb's correctness | **UNDETERMINED** | The apparent gap (bb right 0.515 vs wrong 0.759) compares **different tasks**. See below. |
| M5 | **Cost** — arm C spent more for the same or worse answer | **CONFIRMED** | Arm C used **54.3** tool calls vs arm A's **46.7** on the same tasks: **+16%**. |
| M6 | **The product is not suited to this corpus** | **SUPPORTED** | In **34** cells examined, there was **never** a case where the agent's own reading missed a correct file and bb found it. |

### Reading the table honestly

Four of the six mechanisms are **rejected**, and that matters. The tempting explanations for "bb did
not help" are all the wrong ones:

- It is **not** that agents ignore bb. They call it, and they use what it returns (M1, M2 rejected).
- It is **not** that bb returns garbage or restates the obvious. 74% of what it returned was new to
  the agent (M3 rejected).

What is left is the uncomfortable one: **bb's answers were new, correct, and used — and they did not
contain anything the agent could not have found itself.** M6 is that statement in one number.

---

## M6 in detail — the only mechanism that survives

The test: for each arm-C cell, check whether the agent's own `read`/`grep`/`glob`/`bash` calls ever
surfaced a file that belongs in the answer key. If they never did (direct reading failed), did a bb
retrieval surface one anyway? That is the only situation in which bb *uniquely* enabled the answer.

| | count |
|---|---|
| arm-C cells with an answer key | 34 |
| cells where direct reading never found a correct file | **1** |
| cells where bb found one anyway | **0** |

In 33 of 34 cells the agent found the right files by reading. In the single cell where reading
failed, bb did not rescue it. **So there is no cell in this corpus where bb was the difference
between finding the answer and not finding it.**

### The caveat that keeps this honest

M6 is stated as a **proxy**, and the proxy has a real limitation: it measures *whether* a correct
file was surfaced, not *how much work it took*. bb can be genuinely cheaper at reaching the same
files — Track B measured **1,211×–2,290×** fewer tokens — while still not changing *which* files are
found. Those are different claims and this page only makes the second one.

So the correct reading is: **on this corpus bb does not change the outcome, even though it changes
the cost.** Whether a cost reduction that does not change the outcome is worth anything is a
product decision, not a measurement.

---

## M5 in detail — the cost is real and it is the wrong direction

| | arm A (no bb) | arm C (bb) |
|---|---|---|
| mean tool calls per cell | **46.7** | **54.3** |
| pairs | 16 | 16 |

Arm C spends **16% more tool calls** than arm A on the same tasks. The bb call is itself a tool
call, and it does not remove the reading the agent would otherwise do — because (M6) the agent still
has to read the files, and bb's answer does not change which files those are.

**So the measured cost of bb here is +16% tool calls for no measurable change in outcome.** That is
the honest bottom line of the paired campaign, and it is the opposite of the token-efficiency story
Track B tells. Both are true: bb's payload is 1,000× smaller than reading the files *it replaces*,
and the agent still does not save steps, because it was not reading those files to begin with.

---

## M4 — the comparison that looks like a finding and is not

The aggregate numbers are:

```
f1 when bb's answer contained a correct file:   0.515
f1 when it did not:                             0.759
```

That reads as *"being right made the agent worse"*. It is not a finding. Stratifying by task shows
the two groups are almost entirely **different tasks**:

| task | bb right | bb wrong |
|---|---|---|
| `cb8aaf6` | — | n=3, f1=1.000 |
| `523cf9b` | — | n=3, f1=0.800 |
| `2ef9186` | — | n=1, f1=0.947 |
| `5f80cde` | n=1, f1=0.560 | — |
| `6925cc3` | n=1, f1=0.471 | — |

No task appears on both sides. The comparison is therefore "hard tasks where bb's answer is
relevant" against "easy tasks where it is not" — and f1 is a property of the **task**, not of bb's
correctness. M4 is reported **UNDETERMINED**, and its sign must not be quoted.

This is the third time in this campaign that an aggregate produced a confident, wrong sign. The
pattern is consistent enough to state as a rule: **any bb comparison must be within-task, because
task identity dominates every other variable by an order of magnitude.**

---

## What this means — and what to change

The finding is not "bb is bad". It is narrower and more useful:

**The corpus was chosen for a property bb does not improve.** These are 686-file JavaScript and
TypeScript localization tasks where the answer is a short list of files that `grep` finds readily.
bb is a structure-aware index; its advantage is over questions where **structure** is the obstacle —
who calls this, what breaks if I change it, where does this cross a language boundary — and those
questions were never what these cells asked.

Concretely, the next corpus should be built from tasks where the answer **cannot** be reached by
grepping the task description:

1. **Reverse dependencies.** "Change this function's signature and list every call site that needs
   updating" — grep cannot find call sites that go through an alias or a re-export, and Track B
   measured bb finding **6** callers where grep found **4**.
2. **Cross-language handoff.** A field set in one language and read in another, where the link is
   not a textual match.
3. **Large repos.** 686 files is small enough that an agent can nearly read it all. The premise of an
   index is a repository too large to hold in context; that premise is not tested at this size.

The honest summary line for the owner: **the product works, the agent uses it, and on greppable
localization tasks in a small repository it does not change the outcome while costing 16% more tool
calls. That is a statement about the benchmark, and it defines what the benchmark must become.**

---

## Limits of this analysis

- **n is small.** 42 arm-C cells, 16 pairs, 34 cells with an answer key. Every count above is a
  count, not an estimate, but the *cells* are few and the corpus is one JavaScript/TypeScript
  project family.
- **M6 is a proxy** for "grep could not have done this", measured by whether a correct file was ever
  surfaced by direct reading. It does not measure effort.
- **M4 is undetermined, not rejected.** Deciding it needs the same task run many times with bb right
  in some cells and wrong in others, which the current corpus rarely produces.
- **These are all statements about localization tasks on execa-shaped repositories.** None of them
  measured the graph questions bb is designed for, because the corpus does not contain them.

Raw evidence: `benchmarks/.work/*/runs/<cell>/` — `run-record.json`, `grade.json`, `trace.ndjson`.
