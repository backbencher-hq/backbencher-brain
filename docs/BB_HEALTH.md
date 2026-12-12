<!--
Author: Muhammad Ishaq Khan

WHAT THIS DOCUMENT IS — the reference guide to `bb_health`: what the report measures, the two behaviours (status and the explicit refresh), every option and its cost, what the answer honestly cannot claim, and the measured latency.
WHO IT IS FOR — an agent or developer deciding whether the index may be trusted, and the operator who has to repair it.
EDIT TOGETHER WHEN THIS CHANGES — src/mcp/tools/bb_health/{descriptor,handler}.ts, src/intelligence/health/health-provider.ts, script/tool-docs/curation/bb_health.ts, docs/tools/bb_health.md (generated), and the gates listed under Verification.
-->

# `bb_health` — index health and freshness

`bb_health` answers "is this index complete, fresh, and healthy?". The CLI
(`bb health`) and the MCP tool call the same provider, so their numbers and
wording agree. A broken index is a successful REPORT, not a tool failure: the
report names the problem and sets `healthy: false`; only bad input is refused
with `isError`.

There is **no `mode` parameter**. A call reports status; `refresh` and `force`
are the two flags that select the one behaviour that changes the index.

## What a status call measures

- file, symbol, relationship, import and syntax-error counts;
- schema version/migration and table count, runtime, and the cost of the call
  itself (`this call: total=…` with the phases that ran);
- embedding rows, distinct embedded entities, symbol coverage, and the models
  and dimensions present;
- freshness, either a deterministic SAMPLE (default) or a COMPLETE census;
- why each checked file was classified as it was: fresh by content hash, fresh
  by mtime+size only (the file was not read), stale (content changed), missing
  (deleted), missing (unreadable), or missing (no index row);
- the index status record, labelled when its counters describe the last index
  RUN rather than the index itself;
- typed warnings, each with a severity. Error-severity warnings (for example an
  empty index, an incomplete index, a failed refresh, or a corpus that is mostly
  gone from disk) make `healthy: false` and make the CLI exit non-zero.

### A corpus that is mostly gone is an ERROR, not a warning (HLTH-002)

`STALE_FILES` reports `stale` and `missing` together. A handful of deleted files
is routine churn between index runs and stays a **warning** — if it were an error,
`bb health` would exit non-zero on ordinary work and the exit code would stop
meaning anything.

But deleted files were only ever a warning, at any rate. Measured on a
36,985-file store with **22,565 files gone (61%)**, the report still read healthy
and the CLI still exited 0 — the rule had been justified for "a stale file", and
61% of a corpus is not a file. Every count in the report describes rows whose
source no longer exists, so the index cannot be trusted to answer questions about
the project.

The finding is now rate-based: **more than 50% of the checked files missing from
disk is `severity: "error"`**, which makes `healthy: false`, `healthStatus:
"unhealthy"` and the CLI exit 1 — on the cheap path, without running the integrity
battery. The rate is computed over the population actually CHECKED (`fileRows`),
never the project total, so a sampled call cannot understate it by the sampling
fraction. The integrity battery's own `Files Missing from Disk` check uses the
same rule (`> 50%` → error, or the absolute `> 10` → error), so the two cannot
disagree.

Optional answers, each opt-in because it costs real work:

| Option | Answer | Cost |
|---|---|---|
| `verbose: true` | per-language file/symbol counts, per-language searchability, embedded/unembedded symbol kinds, embedding config and provider chain, bounded stale/missing file names | runs the per-symbol embedding aggregates — the only value that does |
| `freshness: "complete"` | exact stale/missing counts instead of a sample | one stat per indexed file, content hash when metadata differs |
| `integrity: true` | the integrity check list with status and remediation | with the default sampled freshness, a complete disk pass over the indexed files |
| `checkUnindexed: true` | files on disk the indexer would index but the index does not contain | one stat per eligible file (a project walk) |
| `includeAnalysisRuns: true` | persisted analysis run/finding totals | two full-table counts |
| `history: true` | JSON `{ health, history, healthy, healthStatus }`; uses `limit` (default 20, minimum 1) | reads the analysis-history tables |
| `paths: [...]` | a separate five-state block for the named files (fresh / stale / gone / not-indexed / absent) | O(files named) — checks only those files |
| `refresh: true` | report computed after an incremental reindex (bounded derived pass) | a reindex |
| `force: true` | report computed after a full wipe-and-rebuild; destructive | a full reindex |
| `wait: false` | with refresh/force: return the current snapshot and detach the rebuild; the NEXT call reports the outcome once | none |

Options the selected call cannot honour are refused rather than ignored: a
`limit` without `history: true`, a `wait` without `refresh`/`force`, and a
`sampleSize` with `freshness: "complete"` each come back as an `isError` naming
the accepted form.

## Index status is DERIVED, never just copied (P2-4)

The stored `brain_index_status.status` field is decided only from parse errors
and unrecovered files, so a run that deliberately skipped a file (>5 MB size
tier, or an unchanged file on an incremental run) can store `complete` while its
counters say `indexedFiles < totalFiles`. The report therefore prints a
**derived** status computed from every completion cause:

- `complete` — no discovered file is unexplained;
- `incomplete` — an **unexplained** shortfall remains; the line additionally states
  whether it is a write/parse loss ("a rebuild can fix it") or **mixed** (some of
  the gap is deliberate skips a rebuild will skip again), and shows
  `recordedStatus=...` when the stored field contradicts the counters. A bare
  `status=complete` can never print beside an INCOMPLETE count.
- `partial` — the run recorded `status=partial` itself.

`indexStatus.isIncomplete` is **the same predicate** — it is `derivedStatus ===
"incomplete"`, not a second opinion computed from the raw gap (HLTH-003). A
fully-explained skip (one oversize file, or files that were already indexed and
unchanged) reports `isIncomplete: false` with `derivedStatus: "complete"`, while
the raw gap stays visible as `indexShortfall`/`runSkippedFiles`/`shortfallCause`.
Only the VERDICT ignores an explained gap; the numbers never hide it.
- `unrecorded` — no `brain_index_status` row (absence is not a zero).

Warnings follow the cause: `SKIPPED_FILES` (warning) for a deliberate skip — with
the real remedy (raise the size tier / split the file; `force=true` re-skips it),
`INCOMPLETE_INDEX` (error) only for the unexplained remainder a rebuild can fix,
and `INDEXING_ERRORS`/`INDEX_STATUS_COUNTERS` as before.

## Embeddings: two spaces, one of them pending

`embeddings:` reports `library-wide` coverage AND the configured model's space:
`… 42.9% of symbols (library-wide, 23,925/55,785 across 2 space(s)) · configured
nvidia/…: 0.0% (1/55,785) — BACKFILL PENDING`. `EMBEDDINGS_BACKFILL_PENDING`
explains the state and the declared `bb_ask` fallback. See `docs/EMBEDDINGS.md`
§2b/§3.

## Syntax-error attribution

`[SYNTAX_ERRORS]` groups by language lane instead of one blob: e.g. `24 indexed
files have syntax errors (less (CSS grammar): 16, scss (SCSS grammar): 8)`.
`.less` is routed to the CSS grammar (a known gap for `@variables` / `.@{}`
interpolation); `.scss` has its own grammar and a separate gap — one count could
not tell a reader which fix applies.

## Reading the answer

```
files=6452 symbols=310423 relationships=820040 imports=25122 syntaxErrors=100
freshness: 194 fresh / 6 of 200 sampled stale (3%; 95% CI 1.4–6.4% ≈ 90–413 of 6452) / 0 missing (200/6452 checked, sampled — SAMPLE, not a census)
freshness why: 194 fresh by mtime+size only (file not read …); 6 stale: content changed (reindex these) — over the 200-file SAMPLE, not the project
index: version=v1.0.0 indexedFiles=1/1 (last-run counters, not an index total) status=complete errors=0
this call: total=211ms (freshness=18ms aggregates=58ms)
measured: 2026-12-12 01:30:39Z — the index it describes was last written 0s earlier. Quote this moment with any figure taken from this report.
```

### Two populations that must never be silently reconciled (IDX-013)

The `files=` count line is a census of the rows the index **`HOLDS`**. The `index:`
line is a statement about the last run's **record**. Those are different
populations, and when they disagree the report names the disagreement on both
lines instead of leaving the reader to reconcile two true statements into one
false belief:

```
files=76 symbols=988 … — a census of the 76 file(s) the index HOLDS — the stored record claims 120 written, 44 more than exist (see INDEX_POPULATION_MISMATCH)
index: … indexedFiles=120/120 status=complete errors=0 — THE TWO POPULATIONS DIFFER: the counters above are the RECORD's (120 written); the counts on the files= line are what the store HOLDS (76).
```

Three states, three findings, and none of them is a false alarm:

- `INDEX_POPULATION_MISMATCH` (warning) — the record claims **more** files than
  the store holds. Only that direction: an incremental run legitimately writes
  fewer files than the index holds, so the reverse is not a defect and is not
  accused.
- `INDEX_STATUS_PARTIAL` (error) — the indexer recorded its own `status="partial"`.
  A **known**-incomplete index must not be quieter than an unknown one, so this
  resolves `healthStatus` to `unhealthy` on the cheap path exactly as the
  integrity battery already graded it.
- A clean, agreeing store prints the count line **unchanged**, with no qualifier —
  asserted as a negative, because a warning that also fires on the healthy case
  is noise.

### When the measurement was taken (SYS-014)

The reference corpus is a **live** project, so a count with no clock is not
reproducible and a before/after pair spanning a reindex is invalid. Every report
therefore carries `measurement: { takenAt, indexWrittenAt, indexAgeMs,
driftCaveat }` and prints a `measured:` line naming the moment **and** how old the
index it describes already was:

- `takenAt` **is** `report.timestamp` — one clock, so the two cannot drift.
- `indexAgeMs` is `null` when the store records no index write time, and the text
  says `UNKNOWN (not zero)`. Reporting `0` there would claim the index was written
  at the instant of the call — a fabricated measurement.
- An age of a minute or more is flagged `STALE-AGE`: a source change since then is
  invisible to every count in the report (freshness is the separate, sampled
  check).

- In sampled mode the stale count is a **rate over the sample**, not a project
  total, and it is printed as one: `3 of 200 sampled stale (1.5%; 95% CI
  0.5–4.4% ≈ 39–336 of 7773)`. The interval is a **Wilson score interval**, and
  it is the reason no single extrapolated number is printed — 200 files of 7,773
  cannot pin the project down, and `~117 of 7773 estimated` read as a
  measurement while the same figure is described here as a bound. Both interval
  ends are rounded outward, so the printed range is never narrower than the
  computed one. The textbook normal approximation is NOT used: at 3/200 it gives
  a negative lower bound, and at 0/200 it collapses to a zero-width interval,
  claiming census-level certainty from a 2.5%-of-corpus sample.
- The interval is also on the wire as `freshness.sampleInterval` (`staleRate`,
  `staleLow`, `staleHigh`, `z`, `method: "wilson-95"`), and is `null` for a
  complete check — a census has no sampling error, and `[p, p]` would be a fake
  interval.
- Pass `freshness: "complete"` when you need the exact census.
- `metadata-fast-path` fresh verdicts never read the file; a same-size edit that
  preserves the mtime reads fresh (the same trade-off as git's stat-cache).
- `healthStatus` (`"healthy" | "unhealthy" | "undetermined"`) is on the MCP
  result object, on the report itself, and inside the history JSON; `healthy:
  boolean | null` is its projection, where `null` is the third state — the
  integrity battery did not run, so nothing validated the store. `null` is an
  ABSENCE of a verdict, never a pass, and it never means the tool failed.

## MCP usage

Each element below is one complete argument object accepted by `bb_health`
(they were validated against the live registry schema and the runtime
validator; they are examples of calls, not output):

```json
[
  { "verbose": true },
  { "freshness": "complete" },
  { "integrity": true },
  { "includeAnalysisRuns": true },
  { "history": true, "limit": 5 },
  { "paths": ["src/mcp/server.ts"] },
  { "checkUnindexed": true },
  { "refresh": true },
  { "force": true }
]
```

Measured default-argument output on the campaign workspace index (6,452 files /
310,423 symbols / 820,040 relationships / 3.6 GB), recorded in
`validation/tools/bb_health/LATENCY.json` — a real report, not an invented
example:

```text
files=6452 symbols=310423 relationships=820040 imports=25122 syntaxErrors=100
freshness: 194 fresh / 6 of 200 sampled stale (3%; 95% CI 1.4–6.4% ≈ 90–413 of 6452) / 0 missing (200/6452 checked, sampled — SAMPLE, not a census)
this call: total=381ms (freshness=48ms aggregates=121ms)
```

`refresh`/`force` are the only mutations. `force` wipes before rebuilding and
leaves nothing behind if the rebuild fails; the report says so. A detached
rebuild (`wait: false`) is reported by the next call exactly once, success and
failure alike.

## CLI

```bash
bb health [dir]
bb health [dir] --complete
bb health [dir] --sample-size 50
bb health [dir] --integrity
bb health [dir] --verbose-config
bb health [dir] --refresh            # incremental + bounded derived pass
bb health [dir] --refresh --force    # wipe and full rebuild (destructive)
bb health [dir] --refresh --no-wait  # detach the rebuild
```

The CLI exits non-zero when the report's `healthStatus` is `unhealthy`, and the
MCP result's `healthy` is `false` in the same state — one predicate, two
projections.

It is NOT "an error-severity warning is present" (HLTH-009). That condition is a
strict SUBSET: the integrity battery's findings are CHECKS, so a store can be
`unhealthy` with zero error-severity warnings. Measured: `bb health --integrity`
on a 7,773-file store printed `health: UNHEALTHY` (verdict `broken`, 5
error-severity checks) and **exited 0**, so a script gating on the exit code was
told yes by a call that had just printed UNHEALTHY.

- `unhealthy` → exit **1**;
- `undetermined` → exit **0** — nothing validated the store, but the counts are
  still measured, so this is not a failure (exiting 1 here would make plain
  `bb health` fail on every machine that never passes `--integrity`);
- `healthy` → exit **0**.

A warning-only store stays exit 0: a stale or unparseable file is a fact about a
FILE, not a fault in the index, and flipping the exit code for it would make the
signal noise rather than evidence.

## Measured latency

Default arguments, warm, through the MCP door, five runs
(`validation/tools/bb_health/LATENCY.json`):

| Tier | Subject | p50 | p95 |
|---|---|---|---|
| T0 | `test/fixtures/polyglot` (5 files) | 53 ms | 58 ms |
| T1 | `.perf-fixtures/bb-scale/n100` (97 files) | 35 ms | 65 ms |
| T2 | workspace index, 6,452 files / 310,423 symbols / 3.6 GB | 816 ms | 882 ms |
| T2-scale | 1,283,638-symbol copy of that index | 2.6 s | 3.3 s |

First call after a cold start measured 8.3 s (T2) and 25.3 s (the 1.28M-symbol
copy); the default call is bounded by file count and the freshness sample, not
by the symbol count, which is what keeps those numbers inside a typical MCP
client timeout.

## Verification

- `npx tsx script/verify-health.ts`
- `npx tsx script/m13/verify-health-mutability.ts`, `-verbose`, `-integrity`,
  `-refresh`, `-e2e-corpus`; `bun run script/m13/verify-health-docs.ts`
- `npx tsx script/m15/verify-health-deep.ts`
- `npx tsx script/m40/verify-a6-health-refresh.ts`
- `npx tsx script/m51/verify-a2-health-split.ts`
- `npx tsx script/m64/verify-{sample-coverage,refresh-integrity,coverage-and-partial,freshness-reasons,actionability,unindexed,paths,embed-scan,health-deep,evidence}.ts`;
  `bun run script/m64/verify-wire.ts`

Gates run against fixture projects under an isolated `BB_DATA_DIR`; set
`BB_NO_AUTO_REFRESH=1` for measurement reads so an index is never refreshed by
the act of measuring it.
