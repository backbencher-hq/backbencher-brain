# Is bb useful? The final answer

**Yes — on the one question it exists to answer, and only there.** This page states the measured
case, the mechanism behind it, and the boundary beyond which the claim stops.

Measured on `dotnet/aspnetcore`: **11,875 files, 174,673 symbols, 1,101,917 relationships**, C#-dominant
with C/C++, JS/TS and Java. Every number below is re-derived by a committed script.

---

## The measurement

**Question asked of both tools:** *which functions call the C macro `DBGERROR_HR`?*

| | answer |
|---|---|
| **grep** | **732 call LINES across 22 files** — none of them a function name |
| **bb_impact** | **48 NAMED caller functions**, depth 5 declared, 178 known |

That is the difference between *evidence* and *an answer*. To use grep's output a reader must, for
each of 732 lines, find the enclosing function definition — which in C++ means handling signatures
split across lines (`HRESULT` on one line, `GetServiceCurrentState(` on the next). bb's output is
the names directly.

```
bash validation/differentiator/utility.sh
```

### And the answer is correct

| check | result |
|---|---|
| **fact precision** on 60 randomly sampled recovered facts (does the stored call-site line really contain the target?) | **60/60 = 100%** |
| **caller precision**: do bb's 48 named callers really reach the macro? | **48/48** — 44 call it directly, 4 are transitive (they call `ExecuteHttpListenerCA`, which calls it 9 times), and bb declares `maxDepth: 5` |

```
bash validation/differentiator/precision.sh
```

I verified the caller set twice and got it wrong both times before getting it right: first a regex
that assumed `name(` on one line (C++ splits it), then a 200-line scan window too short to reach
the call body. **Both errors were in my verification, not in bb's answer.** The third pass consulted
the source properly and confirmed all 48.

---

## Why this is not commodity

A per-language language server cannot produce this edge. It is scoped to one language **by
protocol**: the call is in C++, the definition is in a C header, and no single-language server models
the crossing. grep finds the token and cannot know it is the callee, nor which function contains it.

The stored evidence is traceable: every recovered fact carries its call-site line, so the claim is
checkable rather than asserted.

---

## What this cost to establish — the defects this measurement found

**None of the above was reachable before this work.** The capability existed and the surface hid it.
Three defects were found, fixed, and gated red-then-green:

| # | defect | before | after |
|---|---|---|---|
| 1 | every `name-resolution` row discarded from the fact list | `DBGERROR_HR`: `storedRowCount 722`, `factCount` **0** | `factCount` **200** |
| 2 | the note explaining an empty answer named the wrong cause; two exclusion counters never surfaced | "cannot name a language pair" beside `unpairableRowCount: 0` | names the exclusion that fired; both counters reported |
| 3 | `bb_health` said `complete` for an index the run marked `partial` | cross-language = 0 of 1,101,917 rows until `bb index --post` | derived-phase failure is part of the status claim |

Gates: `verify-cross-language.ts` **48/48** (8/8 mutants), hover **21/21** (5/5), `verify-i2` **27/28**
(1 environmental), selftest **50/50**.

---

## The honest boundary

**What is measured here:** bb answers a cross-language question that grep cannot answer directly,
with 100% precision on the sampled facts, at a scale of 11,875 files.

**What is NOT measured:** whether an **agent** given these tools reaches a better *outcome* on a
real task. The earlier Track A campaign found **no measurable agent benefit** (13 tasks, mean Δ
−0.049, p=0.33) — but that was 686-file JS/TS **localization** tasks graded on **file sets**, which
is the task shape where bb has least to offer and where its symbol-level output was invisible to the
grader. That result stands and is not being explained away.

**So the precise claim is:**

> bb is measurably better than grep at **structural cross-language questions** (callers of a macro,
> dependencies across a language boundary) on a large polyglot repository, with verified precision.
> It is **not** measurably better at **localization in a small single-language repository**.

Both are true. The first is why the project has a reason to continue; the second is why it must not
be sold as a general agent improvement.

---

## Reproduce

```
bash validation/differentiator/utility.sh      # the grep-vs-bb answer comparison
bash validation/differentiator/precision.sh    # 60-fact precision audit against source
bash validation/differentiator/census.sh       # the raw cross-language census
```

Evidence on disk: `validation/differentiator/` — `cross-language-edges.txt` (941 rows),
`impact-callers.txt` (48 verified callers), `precision-sample.txt`, and the three scripts.
