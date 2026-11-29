# Track A — the discriminating corpus, and the first paired result

**Status: in progress.** This page records what is measured so far so nothing is lost, and states
plainly what is not yet measured. It will be updated as cells complete.

---

## The problem this phase fixed

The previous corpus could not detect an effect. 79% of graded cells were perfect, so a task was
solved four times in five whatever the agent did — a saturated instrument. `discriminating.ts`
classified only **3 of 12** tasks as able to move.

The corpus was rebuilt from commits touching **5–10 source files** instead of 1–2. Those are the
tasks where a naive reader has to make decisions: which files matter, and which of the touched
files are tests, docs or incidental. Measured on the same arm A (no bb), the new tasks spread
across the whole range instead of clustering at 1.0:

| task | source files | arm A f1 | wave | verdict |
|---|---|---|---|---|
| `t3-filemap-08eb743` | 7 | **0.000** | TA1W | discriminating |
| `t3-filemap-d3ec10d` | 10 | **0.444** | TA1W | discriminating |
| `t3-filemap-5f80cde` | 7 | **0.667** | TA2W | discriminating |
| `t3-filemap-0a13f2b` | 7 | **0.824** | TA2W | near ceiling |
| `t3-filemap-2ef9186` | 9 | **0.947** | TA2W | near ceiling |

The `wave` column is not decoration: `d3ec10d`'s arm-A result comes from the **TA1W** baseline wave,
not the paired wave. Its TA2W cells both ended `infra_error`, so it contributes a corpus-difficulty
data point and **no pair**. Mixing waves without saying so would be the same class of error as
reading a stale grade as a current one.

**Task size predicts difficulty; commit subject does not.** That is the measurable finding, and it
is why the rebuild worked: 1–2 file commits are mechanical, 5–10 file commits require judgement.

---

## The first paired arm comparison

Same model, same prompt, same task, arm A (no bb) against arm C (bb available). Paired so each
task is its own control.

| task | arm A f1 | arm C f1 | Δ (C−A) | bb calls in C |
|---|---|---|---|---|
| `t3-filemap-08eb743` | 0.0000 | 0.0000 | **+0.0000** | 3 |
| `t3-filemap-2ef9186` | 0.9474 | 0.9474 | **+0.0000** | 1 |
| `t3-filemap-5f80cde` | 0.6667 | 0.5600 | **−0.1067** | 4 |
| `t3-filemap-d3ec10d` | 0.3750 | 0.7407 | **+0.3657** | 2 |
| **mean (n=4)** | **0.497** | **0.562** | **+0.065** | — |

Two exact ties, one where bb did worse, one where bb did substantially better. In all four, arm C
used bb (1–4 calls), so this is not the old "treatment never delivered" failure — the tool was used
in every pair.

### The finding is the INSTABILITY, not the sign

**This mean changed sign when one pair was added.** At n=3 it was **−0.036** (bb slightly worse);
at n=4 it is **+0.065** (bb slightly better). A single pair (`d3ec10d`, Δ = +0.366) is larger than
the entire mean and flips it.

So the result is a statement about the instrument, not about bb:

- **It does not show bb helps.** One favourable pair is one favourable pair.
- **It does not show bb harms.** The earlier −0.036 was equally fragile and is now superseded.
- **It does show** that at this n, the sign of the answer is decided by which cells have finished
  running. Any conclusion drawn from it would be an artefact of scheduling.

The previous version of this page said "the first paired result shows no benefit". **That claim is
withdrawn** — it had exactly the defect of the +0.065 reading that replaces it. Reporting the
instability is the only defensible statement available at n=4.

### What would settle it

n≥10 pairs per arm, on tasks that complete reliably. Two of the four tasks are cheap and stable
(`2ef9186` ≤277s, `0a13f2b` ≤825s); the expensive ones (`5f80cde` 1,740s, `d3ec10d` 2,404s) are
where both the variance and the budget failures come from. Repeated runs on the cheap tasks are the
shortest route to a number that does not move when the next cell lands.

`0a13f2b` has an arm-C result (0.824) and its arm-A pair is still running, so it is excluded from
the means above rather than compared against a missing row.

---

## Why the sample is small

Each cell is a real agent session with a **5,100–5,400 second** budget (a 10-file task legitimately
takes 20–40 minutes). The provider also drops: `grind.sh` counts **7 valid cells in roughly three
hours**, with outages it waits out rather than burning.

Reaching n≥10 pairs at this rate is a multi-day job, not an afternoon. Saying so here is more
useful than a number with an n that cannot support it.

---

## Cells excluded, and why that matters

Not every run counts. Of the cells attempted in this wave, **four were excluded** — and the
reasons are the guards doing their job rather than failures:

| reason | count | what it means |
|---|---|---|
| `turn ended with reason "error"` | 3 | provider dropped mid-session → `infra_error`, **not a measurement of the arm** |
| `network/install: "github.com"` | 1 | the agent tried to fetch upstream instead of reading the workspace → **benchmark-contaminated**, discarded |
| `budget: wall clock exceeded` | 1 | the run used its full 3,900s and had not answered → discarded, **not** scored as a wrong answer |

### The budget exclusion is a measurement caveat, not just a discard

The excluded run (`6925cc3` arm A) consumed **3,900.1s** and **10.5M input tokens** against a 700K
token budget — 15× over — before hitting the wall-clock limit. For scale, across the valid cells of
this wave:

```
n=8   median 342s   max 1,901s   budget 3,900s
```

So the budget is not obviously too tight (the median cell finishes in under six minutes), but the
**tail is long**: one control run genuinely ran 3,900s without answering. That run is excluded
rather than counted as f1=0, because "did not finish in an hour" and "answered wrongly" are
different facts and scoring the first as the second would bias the comparison against whichever arm
happens to run long. The cost is that the exclusion is not random — a slow, thrashing run is
plausibly a *worse* run — so this is stated rather than hidden.

The contamination catch is worth naming. The task prompt forbids network access because the answer
must come from reading the repository, not from looking up the upstream commit; a run that fetches
GitHub is not solving the task we set. That cell was invalidated automatically, not manually.

The `bb-leak` guard is the same idea in the other direction: an **arm A** run that invokes the bb
CLI is not a control, and `run-arm.ts` invalidates it rather than letting it quietly bias the
baseline. Neither guard fired falsely in this wave.

**A cell excluded is a cell not counted.** All means here are over valid cells only; the counts on
this page are what the guards allowed through.

## Run-to-run variance is the same size as the effect

The same task, run **twice with the same arm A**, produced:

| task | run 1 | run 2 | difference |
|---|---|---|---|
| `t3-filemap-d3ec10d` | **0.4444** (TA1W) | **0.3750** (TA2W) | **0.069** |

This is the single most important number on the page, because **0.069 is the size of the entire
A-vs-C mean difference reported above (−0.036)**. Two identical control runs differ by twice the
effect being measured.

The consequence is blunt: with one run per cell, a difference of this size cannot be distinguished
from noise, and neither can a difference of the opposite sign. That is not a reason to prefer one
arm — it is the reason **n≥10 was the target and n=3 is called preliminary**. Any reader tempted to
read the −0.036 as evidence against bb should read this table first; it says the instrument cannot
yet resolve differences of that magnitude.

## A corpus defect found by measuring the budgets

Every task file declares `max_steps`, `max_tokens` and `max_wall_s`. Checking how many are actually
applied:

| field | declared in every task | enforced |
|---|---|---|
| `max_wall_s` | ✅ | ✅ the turn timeout |
| `max_steps` | ✅ | ❌ **never used** |
| `max_tokens` | ✅ | ❌ **never used** |

`run-arm.ts` passes exactly one of the three to the model runtime. There is no CLI flag for the
other two, so they constrain nothing — and the data proves it:

```
valid cells      median 2,768,463 input tokens   max 12,146,444
declared budget  700,000 – 900,000
```

The declared ceiling is **3–15× below** what the cells actually consume, so it reads as a bound
while being documentation. This was found by asking why a cell died with `max-tokens`: it died on
the *model's* context limit, not on the corpus's declared budget, which had been exceeded five
times over without effect.

**What this means for the numbers above:** no cell in this wave was cut off by a token budget,
because there was no token budget. Runs end on the wall clock (which is enforced) or on the
provider erroring. The budgets in the task files are kept and now labelled, rather than deleted,
because the gap between claimed and actual is itself a finding about the corpus.

## The tasks are expensive enough to break their own budget

Cost per cell across this wave, sorted by wall clock:

| wall | input tokens | outcome |
|---|---|---|
| **3,900s** | **23,568,620** | invalid — wall clock exceeded |
| 2,703s | 13,484,052 | infra_error — model context limit |
| 1,901s | 11,897,748 | valid |
| 1,740s | 12,146,444 | valid |
| 1,469s | 5,215,126 | valid |
| 1,182s | 2,768,463 | valid |

`6925cc3` (5 source files) blew the wall clock **twice**, at 3,900s and 23.6M tokens each time. That
is not bad luck: it is a task whose real cost exceeds the budget the corpus gives it. The 5–10 file
shape that made the corpus discriminate is also what makes it expensive — a task that requires
cross-file judgement requires the agent to read across files.

**This is a sizing defect with a concrete cause and a concrete fix**: per-file budgets were set by
extrapolating from `max_wall_s` at 600s/file, while the measured tail needs more. The next corpus
iteration should set `max_wall_s` from the observed p95 of *that task's own* pilot runs rather than
from file count, and should drop any task that cannot complete inside the cap, because a task that
cannot finish cannot measure anything.

The consequence for this page's n is direct: three of the six staged tasks produced only one arm,
and two of those were consumed by budget exhaustion rather than by an answer.

## A task in the set is unsolvable, not discriminating

`t3-filemap-08eb743` appeared **10 times** across all waves and arms and scored **0 every single
time**. A task that nothing ever solves is not measuring the agent — it is measuring the task.

The cause is in the prompt, not the answer key:

> *Upgrade `tsd` and `c8` (#982)*

The answer key is 7 generated type-definition files (`types/pipe.d.ts`, `types/stdio/type.d.ts`, …).
It matches the real commit exactly, so the key is right. But a **dependency upgrade** that
regenerates `.d.ts` files cannot be inferred by reading source code — the files that change are
build output, and the prompt forbids consulting the registry or upstream history, which is precisely
where the answer lives.

So the task is answerable only by guessing that a version bump touches type declarations. Its
f1=0 is a property of the task, and it must be **removed from the discriminating set**, not counted
as evidence that the corpus is hard.

**This is why the exclusion criteria matter more than the task count.** A task scoring 0 looks
identical to a hard task; the difference is whether *anything* can ever solve it. Ten consecutive
zeros across five distinct configurations is the signal, and it only becomes visible by aggregating
across waves rather than reading one report.

## Findings worth keeping

1. **Corpus shape is the lever.** 5–10 source files produces a 0.00–0.95 spread on the control arm;
   1–2 files produces all 1.000. Any future language starts at 5+ files.
2. **Adoption is solved; benefit is not.** Arm C uses bb in every cell here (1–4 calls) after the
   guidance fix. The earlier campaign could not even get the tool called.
3. **Agent variance exceeds the effect.** `5f80cde` differs by 0.107 between arms while `2ef9186`
   matches to four decimals — both with bb used. That pattern is what a small true effect plus
   large per-run variance looks like, and it is why n≥10 was the target rather than n=3.

---

## Reproduce

```
bash script/bench/grind.sh \
  --tasks benchmarks/.work/TA2/tasks --arms A,C --wave TA2W --passes 90 --sleep 60
npx tsx script/bench/discriminating.ts
```

Raw evidence: `benchmarks/.work/TA2W/runs/<cell>/` — each contains `run-record.json`,
`grade.json`, `trace.ndjson` (the full agent transcript) and `prompt.txt`.
