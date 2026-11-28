# TypeScript — the per-language result

**The question:** is bb worth using, for TypeScript?

**The answer, in one line:** on the only corpus that can measure it, **bb does not change
results** — A 0.938 versus C 0.869 across 25 matched cells each, a difference that is
statistically indistinguishable from noise (permutation p = 0.153). What the campaign *did*
establish is a product defect and its fix: the shipped guidance caused non-adoption, and making
it action-first caused adoption.

Neither of those is the result we hoped for. Both are true, and this page distinguishes carefully
between what is measured, what is not, and what cannot be claimed.

---

## 1. Per-project: `ts-project4` (execa) is the only corpus with data

12 tasks, 686-file repository, all anchored from commits after the model's training cutoff.
Ground truth is the real commit's own source-file set; scored as set-F1, with ✅ only on an
exact set.

**Per-task, per-arm:**

| task | files | arm A | arm C | C cells that used bb |
|---|---|---|---|---|
| `355d917` | 2 | 1.000 (n=4) | 1.000 (n=6) | 0/6 |
| `cb8aaf6` | 6 | 0.989 (n=7) | 1.000 (n=3) | 3/3 |
| `80b01e9` | 1 | 1.000 (n=2) | 1.000 (n=1) | 0/1 |
| `708fed7` | 5 | 0.856 (n=3) | 0.823 (n=5) | 4/5 |
| `523cf9b` | 1 | 1.000 (n=2) | 0.880 (n=5) | 4/5 |
| `580b250` | 1 | 1.000 (n=2) | 0.833 (n=2) | 1/2 |
| `0a7b4f8` | 5 | 0.737 (n=3) | 0.333 (n=1) | 1/1 |
| `74b854a` | 6 | — | 0.545 (n=1) | 1/1 |
| `236c831` | 2 | — | 0.667 (n=1) | 0/1 |
| `2633abb` | 5 | 0.750 (n=1) | — | — |
| `f5772f3` | 3 | 1.000 (n=1) | — | — |

### `ts-project1` (p-queue) — T1 replay, 30 valid runs

The other project with data. T1 is a different track: apply the fix, graded pass/fail by the
repository's own tests, not by a file set.

| arm | n | passed | rate | bb calls |
|---|---|---|---|---|
| A (no bb) | 5 | 5 | 1.00 | 0 |
| B (manual only) | 9 | 9 | 1.00 | 0 |
| C (bb mounted) | 8 | 6 | 0.75 | **0** |
| D (bb + skills) | 4 | 4 | 1.00 | 0 |
| E (placebo) | 4 | 4 | 1.00 | 0 |

**Every arm passes essentially everything, and no arm called bb even once.** These are
single-file replay tasks of a 27-file repository — `grep` is the rational tool and the agent
correctly never reached for anything else. The corpus is at ceiling and the treatment was never
delivered.

Arm C's 0.75 is **two failures on one task** (`e9074f0`), not a broad deficit. To be precise
about what that evidence supports: of the three arm-C runs on that task one passed and two
failed, while arm A passed 2/2, B 2/2 and D 2/2 on the *same* task. Those two failures
carry `success: false` with an empty grade block — no test counts and no reason — so **the cause
is not recorded and is not attributed here**. It may be a genuine bad submission or an
incomplete grade; the run record does not say, and this page will not guess. What it does not
support is any claim about bb, because no arm in this project called bb once.

This is the corpus that motivated moving to `ts-project4`'s cross-file shape in the first place.
It is recorded here so the record shows *both* projects rather than only the one with a result.

`ts-project2` (immer) has 6 tasks and **no runs**. `ts-project3` has no tasks. Neither
contributes to any figure on this page.

## 2. Per-language: the arm comparison

```
arm A (no bb)   n=25   mean f1 0.938   perfect 18/25   bb calls 0
arm C (bb)      n=25   mean f1 0.869   perfect 15/25   bb calls 19
                                delta -0.069
```

**A permutation test over 20,000 random reassignments gives two-sided p = 0.153.** The apparent
deficit is not distinguishable from chance at this sample size.

The honest reading is not "bb hurts" and not "bb helps". It is: **no effect is detectable**, and
the corpus is largely incapable of detecting one — see section 4.

## 3. What was actually established: adoption

This is the campaign's real product finding, and it has its own page
([`ADOPTION-PRODUCT.md`](../ADOPTION-PRODUCT.md)).

The shipped guidance was a **catalog**: a 16-row table of tools, introduced by "Use the bb MCP
tools below for code questions". It described every tool accurately and never told the agent to
call one. Measured consequence:

```
old manual guidance   44 cells   35 zero-bb (80%)   mean 0.32 calls/cell
```

Worse, the benchmark was not even testing that text — it hand-wrote a *different* passive
paraphrase in `script/bench/manual-block.ts`. Any adoption conclusion was about a prompt no user
receives. Both were fixed: the product now leads with an action and maps task shapes to a first
call, and the benchmark renders its intro from `renderGuidanceBody()` so the treatment **is** the
product text.

After the fix: **4 of 4 arm-C cells adopted bb unprompted** (previously 35 of 44 did not).

**But adoption ≠ benefit.** Of those four calls, three were `bb_health` — a liveness probe that
retrieves nothing — and one was `bb_ask`. Across all 34 valid arm-C cells the tool mix is
`bb_ask` 5, `bb_health` 5, `bb_search` 4, `bb_impact` 2, `bb_analyze` 2: **28% of every bb call
ever recorded was `bb_health`**. An agent that opens with `bb_health` has demonstrated the wiring
works and used nothing. Adoption must be counted per tool, not as a call count.

## 4. Why the corpus cannot answer the question

**79% of graded cells recover the exact file set.** A task solved four times out of five cannot
register an improvement. `discriminating.ts` classifies the corpus mechanically:

```
DISCRIMINATING 3   CEILING 4   THIN 5
```

Only three tasks can still move, and their cell counts are thin (n=1–8). The four ceiling tasks
(`355d917` 10/10 perfect, `cb8aaf6` 9/11, `523cf9b` 6/7, `80b01e9` 3/3) should be retired from
the discriminating set; that check now exists and would have caught this immediately.

Task **size** predicts difficulty far better than commit subject:

| expected files | behaviour |
|---|---|
| 1–2 | at ceiling — inferable from the change description |
| 5–6 | 0.33–0.89 — genuinely uncertain |

## 5. What may and may not be claimed

**May be claimed, with numbers above:**
- bb does not change localization accuracy on this corpus; the 0.069 gap is not significant.
- The shipped guidance caused non-adoption, and an action-first guidance causes adoption.
- 28% of recorded bb calls were `bb_health`, a status check rather than retrieval.
- The corpus is at ceiling and mostly cannot measure a treatment.

**May NOT be claimed:**
- That bb is worthless. The corpus cannot detect an effect, so absence of evidence here is not
  evidence of absence — and 11 of 25 arm-C cells never called bb, so most of the "C" arm never
  received the treatment.
- That bb is better. Nothing supports that either.
- Any per-arm cost or latency number: two runs of an *identical* prompt differed by 2.3× in
  tokens, which swamps any effect.
- Four earlier "bb advantage" readings were eliminated by matched controls and are withdrawn.

## 6. What would produce a real answer

1. **Retire ceiling tasks** and build from commits touching 5+ source files until baseline
   accuracy sits near 50% — the only region where a treatment can show.
2. **Deliver the treatment.** 11 of 25 arm-C cells made zero bb calls; a comparison where half
   the treatment arm receives nothing is not a comparison.
3. **Measure per tool.** `bb_health` must be excluded from any "adoption" or "usage" metric.
4. **Then re-run A-vs-C** on the discriminating subset only, at n ≥ 10 per arm.

## 7. Evidence

Every cell lives under `benchmarks/.work/<wave>/runs/<runId>/` with `run-record.json`,
`trace.ndjson` (every tool call), `probe.ndjson`, `submission.patch`, `checksums.txt`, and
`prompt.txt` whose sha256 is recorded in the run record and verified to match the delivered text.

Grades carry `answer_key_sha256`, so a stale grade is detectable rather than silently
authoritative; `check-grades.ts` reports all 52 grades current.

The instrument asserts its own ability to fail: `script/bench/selftest.sh` runs **43 checks**,
each of which has been shown to go red for a real reason — contamination, stale answer keys,
dead probes, budget exhaustion, provider outages, unreceived treatment, and a saturated corpus.
