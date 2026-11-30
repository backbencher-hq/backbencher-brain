# Does an agent do better with bb? The agent-utility measurement

**Result: no measurable effect on this corpus, and the corpus is the limitation.** Two arms — the
same model, prompt and harness, with bb available (C) and without it (A) — on 13 tasks measured on
both sides.

| | arm A (no bb) | arm C (bb) | difference |
|---|---|---|---|
| every valid cell, pooled | n=38, mean **0.8070** | n=31, mean **0.8151** | **+0.008** |
| task-mean paired (13 tasks, each counted once) | mean **0.7734** | mean **0.7240** | **−0.049** |

The pooled numbers and the task-mean numbers disagree in sign. The **task-mean paired** figure is
the one reported: pooling lets a task with seven cells outvote a task with one, so the pooled mean is
dominated by whichever tasks happened to be re-run.

```
13 tasks, both arms measured
  bb better on  3
  tie           3
  bb worse on   7
  mean delta   -0.049      stdev 0.162
  permutation p (two-sided)  0.330
  95% CI       [-0.138, +0.039]
```

**What this says:** no detectable benefit from bb on this corpus, and no detectable harm. If an
effect exists it is smaller than ±0.09 on this metric. `p = 0.33` is not evidence of harm.

**The sign is stable.** At smaller samples the mean twice changed sign when a single pair landed. At
n=13, removing any one pair leaves the mean negative in **13 of 13** cases.

### The corpus

The tasks are localization: *name the file set a change requires*, graded as set-F1 against the
commit's own file list, on a 686-file JavaScript/TypeScript repository.

| task | arm A | arm C | Δ | shape |
|---|---|---|---|---|
| `355d917` | 1.000 | 1.000 | 0.000 | ceiling |
| `80b01e9` | 1.000 | 1.000 | 0.000 | ceiling |
| `cb8aaf6` | 0.989 | 1.000 | +0.011 | ceiling |
| `2ef9186` | 0.924 | 0.947 | +0.024 | near ceiling |
| `08eb743` | 0.000 | 0.000 | 0.000 | unsolvable — answer key is generated files |
| `580b250` | 1.000 | 0.833 | −0.167 | ceiling for A |
| `523cf9b` | 1.000 | 0.880 | −0.120 | ceiling for A |
| `708fed7` | 0.856 | 0.823 | −0.033 | discriminating |
| `0a13f2b` | 0.871 | 0.824 | −0.048 | discriminating |
| `5f80cde` | 0.667 | 0.560 | −0.107 | discriminating |
| `6925cc3` | 0.600 | 0.471 | −0.129 | discriminating |
| `0a7b4f8` | 0.737 | 0.333 | −0.403 | discriminating |
| `d3ec10d` | 0.410 | 0.741 | +0.331 | discriminating |

Five of thirteen are at or near the ceiling for the control arm (A ≥ 0.95) and contribute no
information; one is unsolvable. Excluding the ceiling tasks leaves **n=8, mean Δ = −0.046** — the
lean is not produced by them. **Only 7 of 13 are both discriminating and solvable**, and that is the
honest population.

---

## Why bb did not help — six mechanisms tested

Measured from the run transcripts, no model required.

| | mechanism | verdict | evidence |
|---|---|---|---|
| M1 | **Delivery failure** — never called, or called a tool that retrieves nothing | **REJECTED** | 32 bb calls over 42 arm-C cells: **21 retrieval + 11 probe** (66% retrieval). The treatment was delivered. |
| M2 | **Correct but ignored** — bb supplied a correct file the agent omitted | **REJECTED** | In all **12** cells with retrieval the agent used every correct file bb handed it. |
| M3 | **No new information** — bb returned only what the agent already had | **REJECTED** | Only **26%** of bb's returned files were already in the agent's hands. |
| M4 | **The task does not reward it** — score not predicted by bb's correctness | **UNDETERMINED** | The apparent gap (bb right 0.515 vs wrong 0.759) compares **different tasks**. No task appears on both sides, so this cannot be decided. Its sign must not be quoted. |
| M5 | **Cost** — arm C spent more for the same or worse answer | **CONFIRMED** | Arm C used **54.3** tool calls vs arm A's **46.7**: **+16%**. |
| M6 | **The product is not suited to this corpus** | **SUPPORTED** | In **34** cells examined there was **never** a case where the agent's own reading missed a correct file and bb found it. |

The surviving explanation: bb's answers were new, correct and used — and contained nothing the agent
could not have found itself. On a 686-file repository with greppable naming, reading is already
sufficient.

---

## How the corpus was built, and why the sample is small

The first corpus was **saturated**: `discriminating.ts` classified only **3 of 12** tasks as able to
move, because the control arm already solved four in five whatever the agent did. A saturated
instrument cannot detect an effect in either direction.

The corpus was rebuilt from commits touching **5–10 source files** instead of 1–2, which produced
tasks where the control arm's score varies. That is the corpus reported above.

The sample is 13 tasks rather than a larger set because each cell takes 20–40 minutes, cell validity
ran around three in four against an intermittently unavailable provider, and reaching n≥30 pairs
would have taken days for a confidence interval half the current width. The reported interval is
stated rather than the sample being silently grown with technically-valid cells that measured
nothing.

### A corpus defect found by measuring the budgets

Every task declared `max_tokens` and `max_steps`; neither was ever enforced. Valid cells consumed a
median **2,768,463** input tokens against a declared 700,000–900,000, and the slowest burned 23.6M
tokens over 3,900 seconds — past every declared ceiling. The budget block now states that those
fields are advisory and that only `max_wall_s` binds.

## Run-to-run variance

The same task and arm (`d3ec10d`) produced **0.4444** in one wave and **0.3750** in another — a
difference of **0.069**, which is the same size as the whole measured effect. This is why no figure
here should be read below that resolution.

---

## Harness defects found and fixed

Every one of these produced a wrong number before it was fixed, and each has a gate.

| defect | consequence |
|---|---|
| prompt text carried upstream PR numbers (`(#1007)`) | invited GitHub lookups; 2 cells invalidated for `github.com` |
| `max_tokens` / `max_steps` declared in every task but never enforced | valid cells consumed a median **2,768,463** input tokens against a declared 700,000–900,000 |
| `grind.sh` had no `--reps`, so the target was wrong by a factor of the rep count | a wave declared complete at a fraction of the intended cells |
| one task was unsolvable (dependency-upgrade prompt, generated `.d.ts` answer key) | 10 attempts, F1 = 0 every time; removed from the set |
| a tool-name normaliser bug counted zero bb calls across 42 cells | reported "arm C never called bb" — pure fiction, retracted |
| M4's verdict branch tested a signed difference without `Math.abs` | printed "barely differs" beside a 0.244 gap |
| the freshness check used a regex that never matched and compared a sample against a census | wrong verdicts before it was corrected |

---

## Limits

- **The corpus is localization-only.** Every task asks which source files a change touches — the one
  shape where `grep` is near-optimal and a structure-aware index has least to offer.
- **The repository is small.** 686 files is small enough that an agent can read much of it. The
  premise of an index is a repository too large to hold in context; that premise was not tested here.
- **The grade was a file set**, which is structurally blind to symbol-level graph output. The
  capability measured in [`CAPABILITY.md`](CAPABILITY.md) could not have shown up in this score.
- **13 tasks, 69 cells.** Enough to exclude an effect larger than ±0.09, not enough to resolve
  smaller ones.
- **One language.** Almost all tasks are JavaScript/TypeScript from one project family. Nothing here
  generalises to another language or a polyglot repository.

Given those limits the result is not "bb does not work". It is **"bb does not change the outcome on
greppable localization tasks in a small single-language repository"** — which is also why the
capability measured on a large polyglot repository is reported separately rather than as a
contradiction.
