# The published agent-utility result was measured on a quarantined index

**Status:** finding, 2026-12-02. This page does not change the number in
[`results/AGENT-UTILITY.md`](../../benchmarks/results/AGENT-UTILITY.md); it records what that
number was measured against and what must be re-run.

## The claim under review

`results/AGENT-UTILITY.md` publishes: 13 tasks, task-mean paired Δ **−0.049**,
permutation **p = 0.33**, 95% CI **[−0.138, +0.039]**, and concludes "no detectable benefit
from bb on this corpus".

## The state it was measured in

| fact | evidence |
|---|---|
| The result was committed **2026-11-30 00:27** | `git log -1 -- benchmarks/results/AGENT-UTILITY.md` → `19eef5a66` |
| The index repair landed **2026-12-02 01:11** | `7b5b82e7d` — "repair index integrity — scope, bounded resolution, FTS, imports, cross-language, honest health" |
| `brain_symbol_content_fts` was **empty and unfillable** before that commit | `7b5b82e7d` message: "brain_symbol_content_fts was empty and unfillable — one caller, a maintenance script. Wired as the contentFts phase: **0 → 566,491 rows**" |
| The configured embedding space had **0% coverage** during the benchmark | `docs/benchmarks/OBSERVED-ENVIRONMENT.md` §3: `configured nvidia/nemotron-3.5-embed-8b:free: 0% (0/1967081) — BACKFILL PENDING`, and `bb doctor` → "the stored vectors are unusable" |
| Cross-language was **0 edges** (the UPDATE sat after a throw) | `7b5b82e7d`: "is_cross_language was written by an UPDATE that sat 423 lines after a throw and could never execute" |

So during the measured window, of the surfaces an agent would use:

- `bb_search` — its FTS index was empty.
- `bb_ask` — configured space at 0%, so it fell back to the local lexical path.
- `bb_cross_language` — 0 edges.
- relationship resolution — dying with `SQLITE_FULL` on every pass.

## Why this matters and what it does not mean

It **does not** mean the result is wrong in sign. It means the result is a measurement of
bb's **degraded fallback path**, not of bb. The repository's own protocol already says so:

- `DESIGN.md` §4.4: a run in that state "measures the lexical fallback, not the product";
  "every run in every arm needs `bb_health` green (or a *declared* degradation) or the run is
  **quarantined rather than scored**."
- `DESIGN.md` §5.4 table: `stale-index` → "quarantined, not scored".
- `PROTOCOL-VS-EXECUTION.md` row 10 already recorded the gate as **`partial`**: "health is
  captured and recorded verbatim ... but the run is not yet refused."

That admission is the honest part of the ledger and it is exactly the hole. Because the
probe demoted **only** on a literal `MODEL_MISMATCH` string, and the observed health line
carried `BACKFILL PENDING` without that string, a 0%-coverage index scored **green** and its
cells entered the mean.

**No quarantine was applied to any published cell.** The word "quarantin" appears zero times
in `benchmarks/results/`.

## What was fixed

`script/bench/run-arm.ts` now refuses rather than labels:

- parses `configured <model>: <pct>% (<n>/<d>)` and treats **0%** as degraded;
- keeps the `MODEL_MISMATCH` and `freshness:` tests;
- on any degraded reading for an arm that mounts bb, calls
  `finish("invalid", "index-unhealthy: …")` and returns — the cell never reaches a mean;
- records `index_health_coverage_percent` so the reading is auditable;
- exempts arm A from refusal (it mounts no bb server, so bb's index cannot degrade it)
  while still recording the reading.

Verified against real output: the repaired index reads `99.7% (220882/221610)` + `freshness:`
→ **GREEN**; the benchmark-era string `0% (0/1967081)` → **DEGRADED (refused)**.

## What must happen next

The 13-task wave must be **re-run against the repaired index** before any agent-utility
number is quoted. Until then the honest statement is:

> The one published agent-utility measurement was taken on an index whose search index was
> empty and whose semantic space had 0% coverage. It is a measurement of bb's degraded
> fallback, not of bb. It is retained as history and is not a result about the product.

The corpus limitation documented in `AGENT-UTILITY.md` (13 tasks, 686-file single-language
repository, localization-only) remains a separate and still-valid criticism.

---

## The harness is operational again (verified 2026-12-02)

The blocking questions were "can a wave even run, and does the repaired gate fire on the
real path?" Both are now answered by a live cell, not by reading code.

**Preflight.** `provider-gate.ts --dsh-home <built arm home>` → `READY (attempt 1)`. The
profile composes correctly from the operator's tree:

```
buildProfile({ provider: "freepi", model: "deepseek-v4.1-flash" })
  -> home=/…/dshhome/arm-C  bbMcp=true  skills=0
```

`skills=0` on arm C is the assertion that matters: the global skill catalog must not leak
into a control arm (PROTOCOL-VS-EXECUTION row 10e).

> Note for the next operator: `provider-gate.ts --dsh-home ~/.dsh` reports **BROKEN
> [MISSING_CREDENTIAL]** because the bare `~/.dsh/profiles/headless` tree has **no provider
> row** — the `freepi` provider is injected by `lib/profile.ts` when it composes an arm home.
> Probe a BUILT arm home, not the source home. This is a trap, not an outage.

**One real cell, end to end.**

```
run-arm.ts --task benchmarks/typescript/project4/tasks/t3-filemap-0a13f2b.json \
           --arm C --wave probe-r4 --provider freepi --model deepseek-v4.1-flash --rep 1
-> valid: probe-r4-t3-filemap-0a13f2b-armC-C0-r1  status=valid tokens_in=2807713 tools=48
```

The record it wrote carries the gate's reading, which is the whole point of the fix:

```
bb.version = 0.2.4
bb.index_health = "green"
bb.index_health_verbatim = "…freshness: 200 fresh / 0 stale… embeddings: 1295 rows / 1295
   entities / 52.9% of symbols … models: local-word-vectors-v3:1295[50] …"
arm_enforcement = { bb_mcp_mounted: true, skills_installed: 0, probe_matches: 55 }
```

**Both real readings were then checked against the shipped predicate:**

| reading | source | verdict |
|---|---|---|
| `configured nvidia/…:free: 0% (0/1967081)` + freshness | OBSERVED-ENVIRONMENT §3, benchmark era | **REFUSED** — "configured embedding space has 0% coverage" |
| `local-word-vectors-v3:1295[50]` at 52.9% + freshness | the live probe cell above | **GREEN** (coverage line is absent for a local embedder, so only freshness/mismatch apply) |

So the gate refuses the state that invalidated the published result and passes the state the
harness is actually in now — the two cases are distinguished, not merely both admitted.

## What is still true

This closes "can the campaign resume" and "would the old degenerate state be caught". It
does **not** produce a new agent-utility number. A wave is 13 tasks × 2 arms × reps, and each
cell above cost ~2.8M input tokens and 48 tool calls. The published Δ −0.049 remains history
until such a wave is run against the repaired index and published with its health readings.
