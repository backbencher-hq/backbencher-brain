# Wave 2 — Embedding Restore (normal `bb index`, no `--force`)

Lane: EMBEDDING RESTORE. Project `backbencher-brain`, projectId
`1d3d57103be91b8f9716d70199fe28a3f39245d9`, bb `0.2.4`, node v22.22.1.
Measured 2026-12-03 05:31–08:22 (America/New_York). All reads opened `mode=ro`;
the only writer was `bb index` itself.

## Headline

Coverage of the configured model was restored from **5.26% to 99.64%** of all
symbols (**11,194 → 214,567** nemotron vectors) by running normal `bb index`
three times. **No symbol was deleted** — symbol count only grew
(212,958 → 215,340) and orphan vectors are **0**.

The residual 773 are **not** a latency/ceiling failure. They are a
**deterministic provider content-safety false positive** on the substring
`data:` (case-insensitive), measured directly. The brief's root cause
(latency vs. the 2,000 ms ceiling) is **not** what caps convergence, and its
denominator (43,623) is **not** the population the reconcile actually walks
(215,313).

## Before

| metric | value |
|---|---|
| total symbols | 212,958 |
| symbols with `source_text` non-empty | 43,623 |
| **reconcile's own population** (snippet expression non-empty) | **212,958** |
| nemotron rows | 11,194 |
| tfidf-v1 rows | 22,461 |
| local-word-vectors-v3 rows | **0** |
| foreign-model rows | 22,461 |
| orphan rows (all) | 3 |
| orphan rows (nemotron) | 2 |
| pending by code query | 201,766 |
| coverage of all symbols | 5.26% |

`bb health` before: `[EMBEDDINGS_BACKFILL_PENDING] ... covers 11194/212958
symbols (5%)`; `[EMBEDDING_RUN_INCOMPLETE] ... 3973 dropped by the queue cap
(39740 queued, 4088 embedded)`.

Pre-run consistent backup: `~/.bb/tmp/brain.db.pre-embed-restore` (2.6 GB,
`.backup` snapshot). All "lost id" claims below are tested against it.

## Trajectory

| when | run | nemotron | tfidf | pending | coverage |
|---|---|---|---|---|---|
| 05:32 | baseline | 11,194 | 22,461 | 201,766 | 5.26% |
| 07:44 | run 1 `bb index` (1277s) | **214,397** | 792 | 916 | 99.57% |
| 07:51 | run 2 `bb index` (FAILED, exit 1) | **209,698** | 3,621 | 5,642 | 97.38% |
| 08:19 | run 3 `bb index` (906s) | **214,567** | 706 | 773 | 99.64% |

Both successful runs printed the same remediation the brief quotes:

- run 1: `✓ embeddings: re-embedded 203,205/204,121 pending symbols ... BACKFILL
  PENDING — 916 symbol(s) still missing the configured model (761 REFUSED by
  provider content-safety screening ...)`
- run 3: `✓ embeddings: re-embedded 4,728/5,501 pending symbols ... BACKFILL
  PENDING — 773 symbol(s) still missing the configured model (773 REFUSED by
  provider content-safety screening ...)`

### Run 2 regressed 214,397 → 209,698 — concurrency, not the provider

Run 2 exited 1 with `ERR_MODULE_NOT_FOUND` on hashed build chunks, and **lost
4,699 vectors**. The cause is visible in its own log: another agent rebuilt
`dist/` at **07:45**, mid-run.

```
[WARN] relationship resolution failed {"error":"Cannot find module
  '/home/ishaq2321/mcp/backbencher-brain/dist/database-PPQ7J7IP.js'
   imported from .../dist/chunk-E73GN76L.js"}
[WARN] gravity scores failed / post-index health failed /
      content-search index build failed — same ERR_MODULE_NOT_FOUND
  ⚠ index marked partial: a post-processing phase failed
```

The old hashed chunks were deleted by that rebuild while run 2 was still
importing them. Two other `bb index --file ...` processes from other lanes were
also writing the same DB during this window. Run 3 was started only after
verifying `dist/` was internally consistent (97 entry files, 0 missing import
targets), and it recovered past run 1's number.

**This is the reason to serialize index runs per project DB** — not a provider
fault, and not evidence that the reconcile is unsafe.

### The 6 "partial" errors are pre-existing and unrelated to embeddings

`brain_index_status.indexing_errors` holds 6 `Timeout` entries
(`docs/index-integrity/measurements/before.json`, `script/m14/spec/*.json`,
`script/m14/tmp*/**.ts`). **The pre-run backup contains exactly the same 6**, so
`status=partial` predates this lane and is not a regression. They are
JSON-parser timeouts on large spec files, not embedding failures.

## The real root cause of the 773: a deterministic `data:` 422, not latency

The brief attributes the shortfall to provider latency (1.0–7.2 s) against the
2,000 ms index ceiling. Measured directly, that is not the mechanism.

### The 2,000 ms ceiling is read-path only

`EMBEDDING_WAIT_CEILING_MS = 2000` (`src/intelligence/search/semantic-search.ts:66`)
is consumed by exactly one caller — `resolveEmbeddingWaitMs` at
`semantic-search.ts:327`, inside `bb_ask`. The **index/reconcile path never
reads it**: `parallel-indexer.ts:3215` passes `timeoutMs: 120_000` per batch and
`:3438` bounds each provider call with `EMBED_CALL_TIMEOUT_MS`
(default `60_000`, `:2690`). Raising the 2,000 ms constant cannot affect
backfill convergence.

### Latency is not the binding constraint

- Read path, 6 single-query trials: p50 364 ms, **p95 1,624 ms**, max 1,624 ms —
  **6/6 under the 2,000 ms ceiling**. A 2,000 ms ceiling is adequate for measured
  query latency; no raise is indicated on this evidence.
- Index path, 40 real 100-input batches: successful calls p50 4,158 ms,
  p90 8,046 ms, **p95 8,815 ms**, max 8,830 ms — an order of magnitude under the
  60 s call bound. Of 40 batches, 22 succeeded and **18 returned HTTP 422**.

So: latency is comfortably inside both ceilings; the losing operation is the
422, which drops the whole batch because a single refused input fails the
request.

### The 422 trigger is `data:`

Isolated single-input probes, each run against the live provider:

```
422  "data:"       422  "Data:"      422  "DATA:"     422  "metadata:"
422  "my_data:"    422  "xdata:"     422  "data:"     422  "data: any"
ok   "data"        ok   "data :"    ok   "DATA"      ok   "url:"/"http:"/"src:"/"path:"/"file:"
ok   "anything"    ok   "manly"     ok   "company"
```

- Case-insensitive, substring, matches anywhere in the input — `metadata:` and
  `xdata:` trip it, `data` and `data ` do not.
- **Deterministic**: the same input returns 422 on 8/8 retries
  (332/230/146/150/148/151/150/151 ms), while a control snippet returns 200 on
  8/8. So this is a permanent per-item verdict, exactly as the CLI wording says.
- It is **not** generic: `(): void`, `Promise<void>`, `interface X`, generics,
  arrows, `: any`, `: any[]`, `as any`, `payload: any`, tables and fenced code
  blocks all return 200. The refused set is not "TypeScript being screened" — it
  is this substring.
- 772 of the **773** residual pending snippets contain `data:` (99.87%);
  the 1 remainder is a 4,000-char truncated snippet that had its occurrence cut
  off by the 4,000-char cap.

**This is a false positive on ordinary source code**, not a policy hit:
a method `publishSafe(event: string, data: any): void { EventBus.emit(event, data) }`
is refused while its own body line is accepted. Every SQL/JSON/TS snippet using
`data:` as a parameter or property name is unreachable by dense search — 773
symbols, permanently, on every `bb index` run.

### Ceiling arithmetic, stated as requested

- Batches: the reconcile queues **250** per job (`parallel-indexer.ts:3204`) and
  the provider client chunks each job to `maxBatch = 100`, so the remaining work
  is `ceil(204,121/250) = 817` jobs / **2,042 provider calls**.
- Measured 100-input call latency: p95 **8,815 ms**. Against the 60,000 ms call
  bound that is a **14.7%** utilisation — no call in 40 timed out.
- Timeouts observed in run 1/run 3: **0**. `timeout`-kind failures: **0**. The
  only failure kind recorded was `rejected` (422).
- Therefore **no ceiling value would change convergence**. A ceiling that
  "covers p95" is already satisfied (2,000 > 1,624 on read; 60,000 > 8,815 on
  index). Raising it is not the fix and I did not raise it.
- The one throughput lever that is real: with a 100-item batch, a single `data:`
  input costs the other 99. Bisecting to size 1 would convert them, at 100× the
  call count — which is why the residual is a *screening* defect to fix, not a
  batching knob to lower.

## After

| metric | before | after |
|---|---|---|
| total symbols | 212,958 | **215,340** |
| nemotron rows | 11,194 | **214,567** |
| tfidf-v1 rows | 22,461 | **706** |
| local-word-vectors-v3 rows | 0 | **0** |
| foreign-model rows | 22,461 | 706 |
| orphan rows (all) | 3 | **0** |
| orphan rows (nemotron) | 0 | **0** |
| pending | 201,766 | **773** |
| coverage of all symbols | 5.26% | **99.64%** |

Live DB after run 3, re-read 3× over 30 s with no concurrent indexer:
`214,567 | 215,340` each time — stable. `pragma quick_check` = `ok`.
Vector widths: nemotron all 4096-d with blobs present.

### Nothing was deleted

Symbol count **rose** 212,958 → 215,340 (7,324 → 7,327 files) because other
lanes were indexing the project concurrently. `brain_symbol` never shrank.

A raw id-set diff shows **1,098** ids present before and absent after. Those are
**not deletions**: a symbol id is
`<project>:<file>:<name>:<line>`, so any edit that moves a declaration changes
its id.

```
{ "lost_ids": 1098, "same_file_and_name_still_present_elsewhere": 1098,
  "truly_absent_file_and_name": 0, "sample_truly_gone": [] }
```

All 1,098 have the same `(file_id, name)` present in the after DB — 0 truly
gone. **A dropped embedding is not lost data**: the symbols all still exist;
only the vectors had to be re-derived.

### local-word-vectors-v3 stayed at 0

Never repopulated (0 rows before and after). The only two model labels present
are `nvidia/nemotron-3.5-embed-8b` and `tfidf-v1`. The removed local space did
not come back.

## State of the delivered index

`bb health` still reports two things, both accurate and both pre-existing:

1. `EMBEDDINGS_BACKFILL_PENDING` — 773 symbols, all provider-REFUSED (the
   `data:` false positive above). Best-effort reconcile cannot converge past a
   deterministic 422; reruns cost 10–20 min and convert a small fraction as
   other lanes add code.
2. `status=partial` — the same 6 pre-existing JSON timeouts.

`tfidf-v1` (706 rows) remains a foreign model and is never compared with
nemotron queries. It is the index-side fallback space and is excluded from dense
cosine by label (`NON_DENSE_MODELS`).

## What I did NOT do

- No `bb index --force` (that is what emptied the space).
- No `src/` edit, no `dist/` rebuild.
- No destructive git, no `git add --all`.
- Did not raise any ceiling.

## Recommended next step (lead decision, not mine)

The residual 773 is a **provider screening defect**, not a coverage budget. The
options, in order of cost:

1. **Report the false positive to the provider** — `data:` in source snippets is
   ordinary; an 83-character method signature should not be refused.
2. If a code fix is wanted, the mechanism to change is the refusal accounting, not
   the ceiling: on a 422 the batch is bisected by
   `bisectContentSafetyRejections` (`engine.ts:384`), which already isolates the
   offending input down to size 1 and records it as `rejected`. Extending that
   bisect to *sanitize and retry* a refused single input (e.g. neutralise the
   `data:` token) would convert them without touching any timeout. That is a
   `src/` change and I am not permitted to make it.
3. Accept 99.64% as the practical ceiling for this provider. Note the cost of
   chasing the tail: each rerun is ~15 min for a handful of symbols.

## Evidence

Everything below is **committed** under `validation/index-integrity/embedding-restore/`
(`.tmp-embed-restore/` is gitignored, so the working copies there are not the
record):

- `measure.sh` — the read-only measurement used for every number above
  (`mode=ro`). Run it as `./measure.sh <label>`; it prints one JSON object.
- `baseline.json`, `after-final.json` — the before and after measurements it
  emitted, verbatim.
- `run1.log`, `run3.log` — the two successful `bb index` logs.
- Probe scripts, each run against the live provider and each printing the raw
  status/latency it observed: `probe-batch.mjs`, `probe100.mjs`,
  `probe-query.mjs`, `probe-refused.mjs`, `probe-benign.mjs`,
  `inspect-refused.mjs`, `isolate{,2,3,4}.mjs`, `bisect{,2}.mjs`, `repeat.mjs`,
  `classify-773.mjs`, `final-audit.mjs`, `identity-churn.mjs`,
  `symbol-delta.mjs`.
- Run 2's own log is not reproduced here: its failure is quoted inline above
  from the live output, and the `ERR_MODULE_NOT_FOUND` lines are the evidence.
- Pre-run backup: `~/.bb/tmp/brain.db.pre-embed-restore` (untracked by design —
  it is a 2.6 GB database, not a validation artifact).
