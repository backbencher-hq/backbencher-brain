# TypeScript — project `ts-project4` (execa), the T3 localization corpus

**What this page is:** the current, trustworthy state of the only corpus that can measure
whether bb helps. Every figure is computed from graded run records on disk, re-graded against
the current answer keys, and excludes any run the instrument marked invalid.

**What this page is not:** a claim that bb helps or does not help. It cannot be, yet — see
"why there is no per-arm number".

---

## 1. The corpus

**Repository:** `sindresorhus/execa` @ `6f856d55` · 686 files · **12 tasks**, all anchored from
commits dated after the model's training cutoff (2025-06-01).

**Task shape:** given a change description, name the set of **source** files the change
requires. Ground truth is the real commit's own file list minus tests. Scored as set-F1;
a run counts as ✅ only on an exact set.

**Why this shape:** measured on this repository, a 476-file impact question drew **15 bb calls**
(including `bb_impact` returning 61 affected functions), while single-file bug fixes drew **0**.
The task shape, not the tool, decides whether the tool is used.

## 2. Per-task state

| task | expected files | valid cells | perfect | zero-bb | status |
|---|---|---|---|---|---|
| `355d917` | 2 | 10 | 10 | 10 | **at ceiling** |
| `cb8aaf6` | 6 | 10 | 9 | 7 | **at ceiling** |
| `523cf9b` | 1 | 7 | 6 | 3 | **at ceiling** |
| `80b01e9` | 1 | 3 | 3 | 3 | **at ceiling** |
| `f5772f3` | 3 | 1 | 1 | 1 | **at ceiling** |
| `580b250` | 1 | 4 | 3 | 3 | marginal |
| `708fed7` | 5 | 3 | 1 | 2 | discriminating |
| `0a7b4f8` | 5 | 2 | 0 | 2 | discriminating |
| `2633abb` | 5 | 1 | 0 | 1 | discriminating |
| `236c831` | 2 | 1 | 0 | 1 | discriminating |
| `74b854a` | 6 | 0 | — | — | unmeasured |
| `964f650` | 32 | 0 | — | — | unmeasured |
| **total** | | **42 graded** | **33 (79%)** | **33** | (45 valid cells incl. ungraded) |

## 3. The finding that blocks a per-arm number

**79% of all graded cells recover the exact file set.** A task already solved four times out of
five cannot register an improvement: both arms press against the top of a saturated measure and
any difference between them is noise.

This is not a property of bb. It is a property of the instrument. The arm comparison run against this corpus
produced A **0.952** (n=23) versus C **0.929** (n=19) — a gap of 0.023 that means nothing,
because both arms are pressed against the ceiling and **36 of 45 valid cells never called bb at all**. An arm that does not receive the treatment cannot
measure it.

Two independent facts therefore have to change before any per-arm figure is publishable:

1. **The corpus must move.** Task size predicts difficulty far better than commit subject:
   1–2 file tasks are at ceiling (10/10 and 7/7 perfect); 5–6 file tasks land at 0.57–0.89.
2. **The treatment must be delivered.** The shipped manual is inert — with it, arm C makes zero
   bb calls. Only an explicit instruction moves adoption.

## 4. What *is* established, with evidence

**bb is not adopted unless instructed.** Across every arm-C cell where the shipped manual was
the only prompt, bb was called **0** times. This is now observed twice by different methods
(direct arm comparison, and a four-variant prompt diagnosis). It is a packaging finding, not a
benchmark result, and it is the single most actionable thing on this page.

**bb is used correctly when instructed.** Forced runs made exactly the mandated calls in order
(`bb_search` → `bb_impact` → `bb_analyze`), with no refusals and no misuse.

**No accuracy advantage has survived control.** Four apparent advantages were eliminated by
matched controls that demanded the same *thinking* without the tool:

| apparent advantage | control | outcome |
|---|---|---|
| forced bb beats zero-bb | procedure checklist, no bb | both perfect |
| one `bb_ask` beats freeform | scope-thought only, no bb | both perfect |
| forced bb is cheap | nudge, 1 call | similar cost |
| nudge cheaper than no-bb | replicated scope control | control's 2nd run cheapest of all |

**Cost has not been shown to differ either**, once variance is accounted for: two runs of an
identical prompt differed by 2.3× in tokens.

## 5. What must happen before a number is published

1. **Retire the ceiling tasks.** Any task whose last N valid cells are all perfect is excluded
   from the discriminating set. That check is cheap and would have caught this immediately.
2. **Build tasks in the 5+ file range** until baseline sits near 50%. `74b854a` (6) and
   `964f650` (32) are anchored and unmeasured; the 32-file commit is a bulk mechanical change
   and is a saturation marker, not a discriminating task.
3. **Deliver the treatment.** A measured arm-C result requires bb to actually be called.
4. **Re-run A-vs-C on the discriminating subset only.**

## 6. Evidence and reproducibility

Every cell is a directory under `benchmarks/.work/<wave>/runs/<runId>/` containing
`run-record.json`, `trace.ndjson` (every tool call with timestamps), `probe.ndjson`,
`prompt.txt` with a `sha256` of the exact text delivered, and `grade.json` carrying
`answer_key_sha256` so a grade cannot be silently stale.

The instrument's own correctness is asserted by `script/bench/selftest.sh` — **41 checks**, each
able to go red for a specific reason. Gates added during this campaign, each after a real
defect: answer-key/prompt agreement, answer-key fingerprinting, workspace isolation, network
leakage, probe validity, budget sufficiency, repeated-flag refusal, provider availability, and
`TRANSPORT` retry.
