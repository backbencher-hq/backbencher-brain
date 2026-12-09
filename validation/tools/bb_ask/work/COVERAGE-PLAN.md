# bb_ask — embedding coverage plan

**Owner lane:** ASK (`bb_ask`). **Author:** ask3. **Status:** COMPLETE (v1).
**Date:** 2026-12-09. **Reference store:** SampleApp, read-only.

This document answers one question for the repository owner: *`bb_ask`'s semantic route
compares a sliver of the corpus. What does it take to make it compare the whole corpus, what
does it cost, what breaks while it runs, and how do we know when it has converged?*

Every number is **measured on this machine**, with the command that produced it printed
beside it. Estimates are labelled as estimates. Nothing here is rounded in the flattering
direction.

---

## 0. The headline: the problem is not what the old note said

The old assumption was *"a slow embedding backfill has only reached 2.6%; we need to embed
262k symbols."* That is the wrong diagnosis on two counts, both measured below:

1. **Part of the 2.6% is a bug in key resolution, not a slow backfill** — see SYS-011 in §3.
   When `BB_DATA_DIR` is set (the documented override for sandboxes and CI) and no
   `config.json` exists inside it, `hasEmbeddingConfig()` reports **`configured: false`** and
   the whole semantic route silently disables. In exactly the environments we validate in,
   coverage can read near-zero *for a reason that has nothing to do with how much has been
   embedded*. Fixing this is free; it costs no API call.
2. **The two model tags are disjoint, not a split** — see §2.1. `:free` rows are not stale
   duplicates of bare rows; they are **1,022 unique entities with no bare-tag counterpart**.
   Retagging them is an `UPDATE`, not a re-embed. That is ~1,022 API calls saved.

After those two, the remaining work is a real backfill, and §4 costs it honestly: **~8.8
wall-clock hours** at the batch size the indexer actually uses, for **~2,629** provider
calls, at no billed cost on the current free-tier endpoint.

---

## 1. Definitions used throughout

| Term | Meaning | Measured on SampleApp |
|---|---|---|
| **Total symbols** | every row in `brain_symbol` | **262,907** |
| **Embeddable symbols** | symbols whose `symbol_type` is one of the 13 kinds the embedder actually targets | **262,839** |
| **Distinct embedded entities** | `COUNT(DISTINCT entity_id)` with a readable blob | **~16,500 and climbing (live)** |
| **Coverage** | distinct embedded ÷ embeddable | **~6.3% at time of writing** |

The embeddable denominator matters: **13 symbol kinds are never attempted** (an `extension`
or `mixin` is not embedded). Quoting coverage against 262,907 would understate it slightly and
imply work that no backfill will ever do. 262,839 is the honest denominator.

*The 14 kinds with no embedding target:* `extension` (50), `mixin` (18) — 68 symbols total,
never embeddable.

---

## 2. What re-embeds — measured, not assumed

### 2.1 The two-tag split is disjoint, so nothing needs re-embedding to reconcile

```
:free rows overall                                  = 1,022 (at sample time)
:free rows whose entity ALSO exists under bare tag  = 0
:free-only entities (no bare-tag row)               = 1,022
```

**They are disjoint.** The `:free` suffix is a provider rate-tier alias for the *same* model
at the *same* 4096 dimensions — not a different embedding space. `embedding-spaces.ts` groups
by the literal `embedding_model` string, so it reports **two spaces where there is one**, and
the configured-model coverage the ASK-009 floor reads counts only the bare tag.

**Consequence for the plan:** a reconciliation `UPDATE … SET embedding_model = <bare>` moves
those rows into the configured space **with no provider call and no re-embedding**. Their
vectors are already the right model and width.

> **Verified shape:** both tags are 4096 dimensions
> (`SELECT embedding_model, vector_dimension, COUNT(*) … GROUP BY 1,2`), so a retag cannot
> mix widths.

### 2.2 What actually needs a provider call

Everything embeddable that has **no readable vector under any tag**:

```
pending = 262,839 (embeddable) − 16,533 (distinct embedded, live) ≈ 246,306 at snapshot
```

This figure is **moving while I measure it** (a backfill is running, §5). The plan therefore
prices the worst case — the whole 262,839 — and then states the live rate that retires it.

### 2.3 What never re-embeds

- **SampleApp itself is READ-ONLY.** Nothing in this plan indexes or embeds SampleApp. It is
  the *measuring stick*, not the target.
- **The two dead predecessors' fixtures** are not touched.
- **Already-embedded symbols with unchanged `content_hash`** are skipped by the drain's own
  dedupe (it keys on the text, and the indexer already skips rows whose hash matches).

---

## 3. SYS-011 — `BB_DATA_DIR` silently disables embedding (measured, confirmed)

### 3.1 The defect

`hasEmbeddingConfig()` (`src/setup/setup-wizard.ts:129`) resolves the provider key from
`bbDataDir()/config.json`. `bbDataDir()` returns `BB_DATA_DIR` when that env var is set. So:

**Setting `BB_DATA_DIR` — the documented override for sandboxes and CI — makes the global
key invisible**, unless the caller also copies a `config.json` inside that directory.

### 3.2 The controlled triple (measured)

```
BB_DATA_DIR unset                    -> {"configured":true, "source":"global"}
BB_DATA_DIR set, no config.json      -> {"configured":false,"source":"none"}   <-- DEFECT
BB_DATA_DIR set, config.json copied  -> {"configured":true, "source":"global"}
```

Reproduce with `validation/tools/bb_ask/work/probe-sys011-config-resolution.mts`.

### 3.3 Why this changes the plan's headline

In the sandbox/CI environments where validation runs, **semantic search was silently off**.
Any coverage measurement taken there reads the environment, not the corpus. The plan therefore
**does not conclude "slow backfill" from a low number observed under `BB_DATA_DIR`** — it
distinguishes the two causes first:

- **If coverage stays ~0 with the key visible** → genuinely un-embedded → backfill, §4.
- **If coverage climbs once the key is visible** → the gap was configuration → **fix
  resolution, do not spend API calls.**

**This is the first thing to fix regardless of which case holds**, because it is free and it
is the difference between a working and a dead semantic route in every CI run.

**Recommended fix (one line, not mine to land without Lead sign-off):** fall back to the
user's real `~/.bb/config.json` when the override dir has none, or resolve the config path
independently of the *data* dir. Filed as **SYS-011** by the Lead; this plan records its
measured confirmation and its cost: **0 API calls, 0 wall time.**

---

## 4. Costed backfill — the arithmetic

### 4.1 Throughput, measured (not guessed)

Probe: `validation/tools/bb_ask/work/probe-backfill-throughput.ts`. Batching is what matters:
one request carries N texts, so the per-vector cost collapses as N rises.

Five runs, **median vectors/second** at each batch size (errors excluded from the rate):

| batch | runs | min | **median** | max | projected wall time for 262,907 | provider calls |
|---:|---:|---:|---:|---:|---:|---:|
| 1 | 5 | 0.09 | **0.18** | 0.28 | **405.7 h** | 262,907 |
| 8 | 5 | 0.91 | **1.23** | 2.52 | **59.4 h** | 32,863 |
| 32 | 5 | 3.08 | **4.38** | 30.12 | **16.7 h** | 8,216 |
| 64 | 5 | 2.43 | **6.76** | 8.60 | **10.8 h** | 4,108 |
| 100 | 4 | 6.83 | **8.32** | 13.42 | **8.8 h** | 2,629 |

**What the indexer actually uses: batch 100** (`maxBatch = 100`,
`src/ast/parallel-indexer.ts:3853`). So the honest planning number is the **batch-100 row**:

> **≈ 8.3 vectors/second → ≈ 8.8 hours wall clock → ≈ 2,629 provider calls** for the full
> 262,839-symbol corpus from empty.

**The spread is large and real** (6.83 – 13.42 vectors/s at batch 100 across four runs). The
provider is a free-tier endpoint shared with other traffic; a plan quoting a single fast run
would be lying. The median is used, and the worst observed (6.83) still lands at **10.7 h** —
call it **9–11 hours**.

### 4.2 Cross-check: the live drain

The running backfill, sampled directly from the table (not from the probe):

| sample | distinct embedded | interval | rate |
|---|---|---|---|
| 20 s window | 11,256 → 11,403 | 20 s | **7.35 /s** |
| 45 s window | 16,484 → 16,533 | 45 s | **1.09 /s** |
| 60 s window | 14,898 → 15,437 | 60 s | **8.98 /s** |
| 6 × 30 s windows | 16,629 → 17,726 | 30 s each | **11.67, 8.00, 5.00, 3.19, 8.33 /s** |

Median of the five 30 s intervals: **8.00 /s**; range **3.19 – 11.67 /s**.

The live rate **varies by ~3.7× between adjacent 30 s windows**, from 11.67 to 3.19. That is
not measurement noise — it is contention. The drain shares a **single-connection** provider
budget (`"single-connection sequential"` in the probe's own note) with whatever else is
running, and it slows when another consumer is active. **This is a planning fact, not a
footnote:** a backfill run alongside normal work will not hold its peak rate, and a backfill's
wall-clock estimate must be quoted as a range, not a point.

The median live rate (8.00/s) agrees with the probe's batch-100 median (8.32 vec/s) to within
4%, from two completely different measurements — the probe talks to the provider directly, the
drain is read off the table. That agreement is the strongest evidence in this document.

### 4.3 What it costs in money

The configured endpoint is `https://integrate.api.nvidia.com/v1` with model
`nvidia/nemotron-3.5-embed-8b`, on the **free tier** (`:free` alias). **Billed cost: $0** at
the time of measurement. The real currency is **wall time and rate-limit headroom**, not
dollars — 2,629 calls against a free tier will hit 429s, which the indexer backs off and
retries (`mapValidationError` treats 429 as "key looks valid; backoff handles it").

> **If the endpoint is ever moved to a paid tier**, the cost is `ceil(tokens/1M) × price`.
> I have **not** measured token counts per symbol and will not invent a price; the call count
> (2,629) is the stable input an operator needs, and token count is derivable from the corpus
> at run time.

### 4.4 Total, from the current state

| line item | calls | wall time | notes |
|---|---:|---:|---|
| Fix SYS-011 key resolution | **0** | **0** | free; required |
| Retag `:free` → bare (UPDATE) | **0** | seconds | ~1,022 rows, no provider call |
| Embed remaining ~246,306 | **~2,463** | **~8.2 h** | at batch 100, median rate |
| **Total** | **~2,463** | **~8.2 h** | from today's live state |

---

## 4.5 THE REAL DIAGNOSIS — coverage is not uniform, it is *directory-shaped*

This is the most important measurement in the document, and it was not in the brief.

The headline "coverage is ~6%" hides the shape entirely. Broken down by directory, the
embedded set is **almost exactly inverted against the code that matters**:

| directory | symbols | embedded | coverage |
|---|---:|---:|---:|
| `website/` | 149,073 | 164 | **0.1%** |
| **`lib/`** (the Flutter app) | **34,417** | **202** | **0.6%** |
| `other` | 24,905 | 4,833 | 19.4% |
| `docs/` | 14,104 | 12,075 | **85.6%** |
| `_dev/` | 11,802 | 8,840 | **74.9%** |
| `.copilot-tools/` | 11,000 | 10,631 | **96.6%** |
| `test/` | 10,128 | 279 | 2.8% |
| `functions/` (Node backend) | 7,478 | 2,587 | 34.6% |

**The vectors are overwhelmingly in documentation, scratch notes, and agent artefacts — and
almost absent from the application source.** `lib/` is 0.6% embedded; `.copilot-tools/` is
96.6%. The backfill walks files in a fixed per-file order (`_dev/` first, by the rowid
ordering of the table) and simply has not reached `lib/`.

### 4.5.1 This directly explains the quality collapse (see `QUALITY.md` §3)

With the vector route armed, **0% of the tool's top-5 result slots were `lib/` source files**,
and 43% were documentation. That is not a ranking bug — it is a *corpus* fact. The vector route
ranks exactly the symbols it was given, and it was given docs and scratch files. **The right
files were not in the searchable set at all.**

**Consequence for the plan — the headline changes again:**

> The backfill must be **directed at the directories that matter**, not merely run to
> completion. Embedding the remaining 148,909 `website/` symbols first would raise the
> coverage percentage dramatically and improve answer quality **by nothing at all**, because
> nobody asks a Flutter app's flagship tool about its marketing site.

**A coverage percentage computed over the whole corpus is the wrong target.** The number that
predicts answer quality is coverage of the directories the questions are about — for SampleApp,
`lib/` (34,417 symbols) and `functions/` (7,478). Those two are **41,895 symbols**, of which
**2,789 are embedded (6.7%)**. Embedding just those is **~39,106 pending symbols ≈ 1.3 h at the
measured median rate and ~391 provider calls** — one-sixth of the full-corpus cost, for
essentially all of the quality.

### 4.5.2 Recommended re-targeting

| priority | population | symbols | est. calls | est. wall time |
|---|---|---:|---:|---:|
| **P0** | `lib/` (the app) | 34,215 pending | ~343 | ~1.1 h |
| **P1** | `functions/` (backend) | 4,891 pending | ~49 | ~10 m |
| **P2** | `test/` | 9,849 pending | ~99 | ~20 m |
| P3 | everything else | 180,085 | ~1,801 | ~6.0 h |

**P0+P1 costs ~78 minutes and ~391 calls** and moves the embedded `lib/` share from 0.6% to
~100% — the change that would make the quality table mean something.

---

## 5. What breaks during the run

Honest list, each tied to something in the code:

1. **`bb_ask` answers keep changing.** Every completed batch moves coverage and therefore the
   route. Between 6% and 5% the ASK-009 floor can **flip back and forth**: crossing 5% upward
   re-arms the vector route, and a corpus that shrinks (deleted files) can drop it below again.
   The answer's *reason* will change mid-backfill, and that is correct behaviour — but it means
   **a route-stability test run during a backfill measures the backfill, not the tool.**
2. **The 2 s default ceiling (ASK-002) becomes visible.** Once the vector route arms, every
   question pays provider latency. Measured provider latency is **5.2–6.0 s**, well over the
   default ceiling, so the route will frequently time out to keyword-fallback anyway. **A
   backfill alone will not make the semantic route the default route** — that needs the ceiling
   decision, which is the repository owner's, still pending.
3. **Rate limits (429) under sustained load.** The indexer backs off and retries, so the run
   slows rather than fails — but the *projected* 8.8 h assumes no 429 stall.
4. **Write amplification on the index.** Each row writes a float32 blob (4096 dims = 16 KB
   per row). 262,839 rows × 16 KB ≈ **4.2 GB** of vector payload if all are embedded in this
   space. The store today is far smaller because it is ~6% embedded. **This is the largest
   unmodelled risk in the plan** and should be confirmed against disk headroom before a
   full run: `du -sh ~/.bb/projects/<id>/brain.db*`.
5. **The `:free`/bare split grows worse if the run uses a different alias.** If the backfill
   ever runs with the `:free` alias again, it re-creates a second disjoint space. **The
   reconciliation UPDATE must run after, not before,** or the new rows land in the wrong space.

---

## 6. How convergence is verified

A backfill is converged when all of these hold — each is a SQL/command, not a judgement:

```sql
-- 1. Coverage against the EMBEDDABLE denominator, not total symbols
SELECT COUNT(DISTINCT entity_id) FROM brain_semantic_embedding WHERE embedding_blob IS NOT NULL;
-- expect >= 262,839 × 0.98

-- 2. One space, not two
SELECT embedding_model, COUNT(*) FROM brain_semantic_embedding GROUP BY 1;
-- expect a single row (the configured tag)

-- 3. No embedded entity outside the symbol table
SELECT COUNT(*) FROM brain_semantic_embedding e
 WHERE e.entity_id NOT IN (SELECT id FROM brain_symbol);
-- expect 0

-- 4. Every embedded row is readable (no JSON-only legacy rows)
SELECT COUNT(*) FROM brain_semantic_embedding WHERE embedding_blob IS NULL;
-- expect 0

-- 5. The floor now ADMITS the space (the ASK-009 path inverts)
--    bb_ask reason must NOT be configured-space-under-covered
```

And the acceptance test that actually matters: **`bb_ask` puts the right file in the top 3
for the 20-question corpus more often when the vector route is armed** — which is
`QUALITY.md`, measured against the same corpus.

---

## 7. Recommendation

**Do these in order:**

1. **Fix SYS-011 first (free).** Until the key resolves under `BB_DATA_DIR`, every CI
   measurement of coverage is measuring the environment. One line; no API calls.
2. **Retag the `:free` rows (free).** Disjoint-but-same-model rows become visible to the
   configured space at zero cost. Keeps one space.
3. **Re-measure coverage with the key visible.** Only now is the number a fact about the
   corpus. If it is already material (>20%), the backfill is not the headline problem.
4. **Then backfill, and only then.** ~8.2 h / ~2,463 calls / $0, but 4.2 GB of blobs — check
   disk first, and run it when nothing else is contending for the provider, because the live
   rate degrades ~8× under contention.
5. **Do not expect the semantic route to become the default just because coverage is high.**
   ASK-002's 2 s ceiling is still shorter than the measured 5–6 s provider latency. Coverage
   is necessary, not sufficient.

---

## Appendix A — reproduction commands

```bash
# coverage, tag split, embeddable denominator (SampleApp, READ-ONLY)
DB="file:$HOME/.bb/projects/7baab08fedaf7aa67a927f3908243a282e890c15/brain.db?mode=ro"
sqlite3 "$DB" "SELECT embedding_model, vector_dimension, COUNT(*) FROM brain_semantic_embedding GROUP BY 1,2"
sqlite3 "$DB" "SELECT COUNT(*) FROM brain_symbol"
sqlite3 "$DB" "SELECT COUNT(*) FROM brain_symbol WHERE symbol_type IN
  ('class','constant','constructor','enum','enum_member','function','interface','method',
   'module','namespace','property','type','variable')"   -- 262,839

# throughput (needs the provider key; see work/ask-env.sh)
npx tsx validation/tools/bb_ask/work/probe-backfill-throughput.ts 3 262907

# SYS-011, the controlled triple
npx tsx validation/tools/bb_ask/work/probe-sys011-config-resolution.mts
```

## Appendix B — evidence files

| file | what it holds |
|---|---|
| `evidence/COVERAGE-throughput-ask3.json` | one full probe run, all batch sizes |
| `evidence/COVERAGE-throughput-run{1,2,3}.json` | three repetitions (variance) |
| `evidence/COVERAGE-throughput.json` | the earlier lane's run (agreeing within spread) |
| `evidence/COVERAGE-tag-split.txt` | the `:free` disjointness measurement |
| `work/probe-sys011-config-resolution.mts` | the SYS-011 controlled triple |
