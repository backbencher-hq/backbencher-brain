# PATT-020 — Step 3: latency, measured honestly

Date: 2026-12-10. Index: SampleApp `7baab08f` — **8,159,703,040 B (8.16 GB) database
plus a 2.56 GB WAL**, 15 GB RAM on the host, 981,393 relationships, 5,744 files.

## The numbers today (in-process, warm, `BB_NO_AUTO_REFRESH=1`)

| call | min | p50 | max |
|---|---|---|---|
| `scope=all limit:20 timeBudgetMs:0` (default) | **8,975 ms** | 9,627 ms | 9,981 ms |
| `scope=orphaned limit:20` (no budget) | **7,964 ms** | 8,461 ms | 8,686 ms |
| `includeOrphaned:false` (rules branch only) | **613 ms** | 620 ms | 655 ms |

Measured at load average 4.0 (the host was at 16.9–20.9 during the earlier runs in
this lane, which is why those numbers were 2–5× higher; the spread across this
session for the SAME call was **8.9 s to 56.4 s**, entirely host load).

**Against the 5,000 ms target: 8,975 ms minimum — about 1.8× over. Not met.**

## Where the time actually goes

The engine's own `summary.budget.phaseMs` (not re-instrumented — this is what ships):

| phase | ms |
|---|---|
| usageChannels | 3,425 |
| ownerCascade | 1,637 |
| importResolution | 979 |
| referencedFiles | 814 |
| callResolution | 811 |
| fileCoverage | 490 |
| symbolUniverse | 487 |
| nameChannel | 328 |
| **phase total** | **8,971** |

The rules branch, which was **16.9 s cold / 5.05 s warm** before PATT-018, is now
**613 ms**. The Step 3 problem is the orphan engine, and within it `usageChannels`.

## What I tested, and what the measurements REFUTED

**Lead 1 — "the `GROUP BY` shape is the cost."** First measurement appeared to
confirm it: `GROUP BY 1,2` (ordinal) **3,847 ms** vs `GROUP BY r.relationship_type,
r.target_symbol_id` (named) **654 ms**. **That was a cold-page-cache artifact and is
REFUTED.** With 5 interleaved rounds and round 0 discarded as warmup:

| shape | median (warm) |
|---|---|
| `GROUP BY 1,2` (shipped) | **664 ms** |
| `GROUP BY <named columns>` | 784 ms |
| **no `INDEXED BY` hint** | **2,456 ms** |

So the shipped ordinal grouping is the FASTEST of the three, and the
`INDEXED BY brain_rel_pattern_cover_idx` hint is worth **3.7×** (664 vs 2,456 ms).
Anyone who "optimises" the `GROUP BY` here on a cold run will make it worse. This is
recorded so nobody repeats it — the same class of correction PATT-001-FLOOR.md makes
about `is_cross_file`.

**Lead 2 — "the gate's `confidence` column forces a heap lookup."** REFUTED: the
covering index is
`(project_id, relationship_type, target_symbol_id, source_symbol_id, confidence,
evidence_class, target_external)` — `confidence` IS in it. Each gate column adds
roughly nothing measured in isolation.

## What is actually left

The queries are already near-optimal (664 + 194 + 267 ms for the three readers). The
residual is **I/O on an 8.16 GB database that cannot be cached in 15 GB RAM while a
2.56 GB WAL is open**. A `COUNT(*)` over `brain_relationship` alone measured
**1,803 ms** on this store — the scan cannot do five aggregates over ~981k
relationships plus consolidate 58,850 symbols much faster than the storage serves
them.

**So the 5 s target is NOT reachable by rewriting these queries**, and I will not
claim otherwise. Closing the gap needs one of:

1. a larger page cache / more RAM on the host, or
2. a checkpointed WAL (the 2.56 GB WAL is read on every open), or
3. the single-pass-per-row shape PATT-001-FLOOR.md records as blocked on
   `brain_symbol.file_id` not being a relationship column (a schema change), or
4. an index that pre-aggregates the five channels (a write-path change).

All four are outside this lane. The honest statement is: **~9 s warm on this corpus
and this host, 1.8× over the 5,000 ms budget**, improved from 56.4/24.6/30.1 s at the
start of this lane (PATT-018 removed the un-gated symbol load and gave the rules
branch a real deadline: 613 ms vs 5.05 s).

## What I deliberately did NOT do

- Did not add a cache, memo table, or write path — this tool opens the index
  **byte-read-only** and that contract is not mine to break.
- Did not lower the default `timeBudgetMs` to make the number look better: a ceiling
  that fires on a normal call converts a complete census into a stated sample, which
  is the failure PATT-002 already records.
- Did not report a cold-run number as the latency. Every figure above is warm, with
  the load average stated, and the session spread (8.9–56.4 s for one call) is given
  rather than the best case alone.

## Reproduce

```bash
cd <corpus-root>/mcp/backbencher-brain
BB_NO_AUTO_REFRESH=1 npx tsx validation/tools/bb_patterns/work/patt020-latency.mts \
  7baab08fedaf7aa67a927f3908243a282e890c15 '{"limit":20}' 4
BB_NO_AUTO_REFRESH=1 npx tsx validation/tools/bb_patterns/work/patt020-phases.mts \
  7baab08fedaf7aa67a927f3908243a282e890c15 3
BB_NO_AUTO_REFRESH=1 npx tsx validation/tools/bb_patterns/work/patt020-interleave.mts
```

## Duplicate work — CHECKED, and RULED OUT (the bb_doc/bb_edit lesson)

The Lead's instruction was to check for repeated work before concluding the cost is
inherent, citing DOC-010 (a dead `generate()` beside the live one) and SYS-017 (a
leaked 10 s timer). Both were applied here:

**Test 1 — does the handler run the orphan engine twice?** Alternate one handler call
against one warm `detectOrphans` call in the SAME process, 8 rounds:

```
HANDLER       ms: 13233, 12466, 13973, 12857, 26196, 19387, 15401, 15836
ORPHANS ALONE ms: 12483, 11310, 11297, 17598, 18253, 12766, 13904, 13328
median  handler=15401  orphans=13328  ratio=1.16x
minimum handler=12466  orphans=11297  ratio=1.10x
```

**Ratio 1.10–1.16×, not ~2×.** A duplicated engine run would show ~2.0×
deterministically; a 1.1× ratio is one orphan pass plus the rules branch (620 ms) and
the handler's own probes. **There is no duplicate census computation.**

**Test 2 — are the handler's own post-engine probes significant?** Measured each one
in isolation:

| stage | ms |
|---|---|
| `partialParseFacts` (the correlated `EXISTS` over `brain_symbol`) | 218–303 |
| `totalFiles` COUNT | 1 |
| store-bound `imports` counter | 120 |
| `derivedStaleness` over 5 paths | 12 |
| `buildProductRanking` ×2 (my own addition, PATT-019) | 49 |
| **sum** | **~400** |

**400 ms of the 15.4 s (2.6%).** So the handler's own work — including the ranking I
added last step — is not the cost.

The earlier "8,742 ms duplicate work" figure in this lane was a **cross-process
measurement artifact**: two separate `tsx` processes on a host whose page cache holds
5 GB of an 8.16 GB database, so whichever process ran second paid a warm-cache
advantage the first did not. The single-process alternating test above is the valid
method and it refutes that reading. Recorded so the number is not reused.

## The corrected picture

The cost is the orphan engine's own five streaming aggregates over 981,393
relationship rows, dominated by `usageChannels` (3.4 s warm / 10.3 s under load) and
`ownerCascade` (1.6 s / 6.3 s). Those are already index-covered and already the
fastest shapes measured (see the REFUTED leads above). **The reads are the work.**
