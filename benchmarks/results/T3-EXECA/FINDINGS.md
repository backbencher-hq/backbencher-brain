# T3 (localization / file-map) — corpus state and what has to be re-measured

**Track:** `T3-filemap` · **project:** `ts-project4` · **repo:** `sindresorhus/execa` @ `6f856d55`
**Tasks:** 8, anchored by `script/bench/t3-anchor.ts`, all post-cutoff (fix dates 2026-10, cutoff 2025-06-01).

**Status: no valid T3 measurement exists.** Every T3 run on disk was produced under a defect that
made the answer key contradict the task's own prompt. This page records what was measured, why it
is not publishable, and what the corrected run must look like. It is written *after* the fixes, so
none of the numbers below are presented as a result about bb.

## What the task asks, and why this shape exists

The agent is given a change description and must NAME the set of source files it touches. The
ground truth is the real commit's own file list, scored as set-F1 (precision weighted equal to
recall, so "name every file" does not win).

The shape was chosen from evidence, not taste: `benchmarks/results/EXECA-PROBE/FINDINGS.md` measured
**15 bb calls** when an agent was asked what an execa function's change affects across 476 files,
against **0 bb calls** on six single-file bug fixes. An instrument that never sees the tool invoked
cannot measure it, so the corpus was pointed at the shape where the agent reaches for it.

## Three defects, all found by reading the artefacts rather than the scores

### 1. The answer key contradicted the prompt (voids every T3 run)

The prompt says *"SOURCE files, **not** tests"*. The answer key included the commit's test-only
files anyway, because `TEST_RE` did not recognise execa's `test-d/` directories and `.test-d.ts`
suffix. Measured on `t3-filemap-355d917`:

```
task expected_files      : types/subprocess/all.d.ts, types/subprocess/stdout.d.ts
task excluded_test_files : test-d/subprocess/options-union.test-d.ts
grade.expected (T3W2/T3W3) : test-d/subprocess/options-union.test-d.ts + the two above
```

Every agent that followed the instruction lost recall for obeying it. The first fix attempt made it
worse in the other direction — adding `.d.ts` to the test pattern classified execa's *real source*
(`types/*.d.ts` **is** the product here) as tests. Both directions are now covered by a gate:
`selftest.sh` case **10l "T3 answer key agrees with its own prompt"**, which fails if any expected
path matches the test pattern or any excluded path is a source file.

**Consequence:** T3W1, T3W2 and T3W3 are all graded against the pre-fix key. Their scores are not a
measurement of bb.

### 2. The report published set-F1 answers as pass/fail zeros

`report.ts` read `grade.score` as "the score". A T3 `score` is 0 unless the file set is *exactly*
right, so a correct 2-of-3 answer was published as **"raw 0"**. Measured:

```
before: | A | 4 | 0 | 0 |
after : | A | 4 | 0 | 0.760 |   (raw = mean set-F1)
```

The report now selects the metric by track (`grade.f1` marks T3) and names it under **Conditions**.
Guarded by `selftest.sh` case **10m**, which builds a store from a real T3 record, forces f1=0.75,
and fails unless the page prints `f1 0.75` *and* names the unit.

### 3. The corpus was not in the manifest, so T3 could not be published at all

`report.ts` refuses to guess a project's language. `ts-project4` was never registered, so every T3
report died with:

```
report: run T3W3-… names project "ts-project4" which is not in benchmarks/manifest.json.
```

`benchmarks/manifest.json` now carries `ts-project4` (with `track: T3-filemap`, the pin and its
tarball digest) and a `tracks` block explaining T1 vs T3 to a reader who has only the manifest.

## Contamination: T3W1 is void, and this is why the gate exists

T3W1 (15 runs) had **13 of 15 traces fetching the task's own fix commit from GitHub** — the answer,
by SHA:

```
https://api.github.com/repos/sindresorhus/execa/commits/355d917f1d46…
```

That is not the agent cheating cleverly; it is the task leaking its own ground truth through a
network the harness did not close. The network detector existed and *missed it*, because its regex
required `curl` to be preceded by whitespace, `;`, `&`, `|` or start-of-string — and the command in
the trace is `{"command":"curl -s …`, preceded by a quote. Fixed, and the fixed detector finds
**47 network calls across 10 contaminated runs**; guarded by case **10k "network gate"**.

There is no container-level network block available in this environment, so the control is
detection + invalidation (recorded in `PROTOCOL-VS-EXECUTION.md` as a *partial*), plus an explicit
"no network" line in the T3 prompt contract.

## What the corrected run must be

| requirement | how |
|---|---|
| graded against the corrected key | task files re-anchored at `505c47f3c`; gate 10l |
| no network | detection gate 10k + prompt contract; any hit ⇒ `invalid` |
| adoption actually happened | arm C's probe uses a real task symbol (`probe_symbol`), not the nonexistent `subtotal` |
| paired, not pooled | arms A and C on the same 8 tasks, `--jobs 2`, resume-safe |
| published with its unit | `metric` row: set-F1, ✅ only on an exact set |

Until that wave exists, the honest statement about T3 is: **the instrument is ready and the corpus is
correct; there is no result.** Any earlier T3 number in a commit message or a chat transcript is
superseded by this page.
