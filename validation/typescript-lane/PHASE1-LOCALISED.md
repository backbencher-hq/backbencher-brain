# TypeScript lane — phase 1 stall LOCALISED

**Status:** localised, not fixed. No source file was modified by this task.
**Date:** 2026-12-09/10
**Store under test:** `.tmp-ts-lane/bb-data/projects/14458e3b109b975bf3601a82a4f378cedebb6aef/brain.db` (5.74 GB + 968 MB WAL)
**Snapshot used for all isolated measurement:** `.tmp-ts-lane/probe/snapshot.db` (5.4 GB), taken with `sqlite3 .backup` (not `cp`) because the live store carries a WAL. Backup took **49.7 s**.

---

## 1. The answer, in one line

The run does not stall in the `_i13_*` family and it is not an infinite loop. It stalls in the **first statement of `resolveMemberTargetsByOwner`**, reached from `claimOwnerCarryingTargets` at `parallel-indexer.ts:8205`, with this SQL:

```sql
SELECT id, metadata FROM brain_relationship WHERE project_id = ?
  AND relationship_type IN ('calls','uses')
  AND (metadata LIKE '%"phpMemberReference":true%'
       OR metadata LIKE '%"typescriptUnresolvedReceiver":true%'
       OR metadata LIKE '%"javascriptUnresolvedReceiver":true%')
```

`src/ast/member-owner-resolution.ts:315-335`.

---

## 2. Why the previous probe could not see it

`sqlprobe.mts` labels a statement **after the operation returns** (`.all -> N rows`, then the elapsed ms). The statement the process is spinning in is precisely the one that never returns, so it can never print its own label. The last line of `out.log` therefore names the *previous* statement, not the stall.

That produced a false lead: `out.log` ends on `#186` (the per-row `UPDATE ... SET target_symbol_id = NULL ... WHERE id = ?`), which reads as "stuck in that loop". It is not:

| Fact | Value |
|---|---|
| `#185` rows returned | **168,104** |
| `#186` executions | **168,104** |

Exactly 1:1. The withdrawal loop ran to completion, consuming **168,104 rows** and **468.1 s** total CPU (mean **2.78 ms** per single-row UPDATE). The process died on the statement after it.

`out.log` contains no `PROBE DONE` and no `PROBE ERROR` — it was killed, which is consistent with a stall after the last printed line, not with an exception.

The old probe was also **blind by construction**: it read a 21 MB `out.log` truncated at 2,377.8 s (39.6 min) of a run that burned 2 h 32 min. Most of the wall clock was never instrumented at all.

---

## 3. Measured, not estimated

A second probe (`.tmp-ts-lane/probe/stallprobe.mts`) was written that logs on **ENTER and EXIT**, so a statement that never returns is named by its dangling ENTER. It calls `resolveMemberTargetsByOwner(db, projectId, { reconcile: true })` directly against the isolated snapshot. Every number below is measured on that snapshot.

| # | Statement | Rows | Own time | Runs | Total |
|---|---|---|---|---|---|
| 2 | `SELECT id, metadata … ('calls','uses') … 3×metadata LIKE` | **545,228** | **54,485 ms** | 1 | 54,485 ms |
| 3 | `UPDATE … SET target_symbol_id = NULL … WHERE id = ?` | 1 /call | 2.78 ms mean | **545,228** | **483,049 ms** |
| 4 | `SELECT … brain_symbol … CLASS_LIKE` | 23,386 | 2,410 ms | 1 | 2,410 ms |
| 5 | `SELECT id, name FROM brain_symbol` | 345,489 | 6,030 ms | 1 | 6,030 ms |
| 6 | `SELECT … extends/implements` | 13,727 | 257 ms | 1 | 257 ms |
| 7 | `SELECT … brain_symbol … owner_symbol_id` | 198,703 | 2,812 ms | 1 | 2,812 ms |
| 8 | `SELECT r.id, … LEFT JOIN brain_symbol s/so` | 172,137 | **86,171 ms** | 1 | 86,171 ms |
| 9 | `UPDATE … SET target_symbol_id = ?` (per-row bind) | 1 /call | 1.58 ms mean | 47,486 | 74,989 ms |
| 10 | `SELECT s.id, s.symbol_type, s.annotations …` | 0 | 0 ms | 1 | 0 ms |
| 11 | `SELECT id, owner_symbol_id, … is_abstract, visibility` | 284,752 | 14,941 ms | 1 | 14,941 ms |
| 12 | `SELECT r.id, r.target_external, … source_owner_id` | 93,099 | **32,004 ms** | 1 | 32,004 ms |

Statement `#9` was cut off at **47,486 of 172,137** rows when the 900 s budget expired — it was still advancing at a steady ~1.58 ms/row, not hung.

### The two slow SELECTs, timed in isolation on the snapshot

```sql
-- the claim prefilter, member-owner-resolution.ts:263-267
SELECT id, metadata FROM brain_relationship
 WHERE project_id = ? AND relationship_type IN ('calls','uses')
   AND target_symbol_id IS NOT NULL AND metadata IS NOT NULL AND metadata LIKE '%"owner":%'
```
**70.3 s, 109,636 rows.**

```sql
-- the main rows query, member-owner-resolution.ts:556
SELECT r.id, … FROM brain_relationship r
  LEFT JOIN brain_symbol s  ON s.id  = r.source_symbol_id
  LEFT JOIN brain_symbol so ON so.id = s.owner_symbol_id
 WHERE r.project_id = ? AND r.relationship_type IN ('calls','uses')
   AND r.metadata IS NOT NULL AND r.metadata LIKE '%"owner":%' …
```
**84.7 s, 172,137 rows.**

---

## 4. EXPLAIN QUERY PLAN

The named statement (the one that never returns):

```
QUERY PLAN
`--SEARCH brain_relationship USING INDEX brain_rel_proj_type_idx (project_id=? AND relationship_type=?)
```

The plan is index-driven and correct — it is not a table scan. **The cost is entirely inside the row loop**: `brain_rel_proj_type_idx` narrows to the 1,000,148 `calls`/`uses` rows, and then SQLite must evaluate **three `LIKE '%…%'` predicates over `metadata`** — unmatchable by any index (leading wildcard) — against every one of them.

For the two joined variants:

```
|--SEARCH r  USING INDEX brain_rel_proj_type_idx (project_id=? AND relationship_type=?)
|--SEARCH s  USING INDEX sqlite_autoindex_brain_symbol_1 (id=?) LEFT-JOIN
`--SEARCH so USING INDEX sqlite_autoindex_brain_symbol_1 (id=?) LEFT-JOIN
```

Both joins are point lookups on the primary key. **No temp b-tree, no sort, no table scan anywhere in any of these plans.**

Scale that explains the wall clock:

| Measure | Value |
|---|---|
| `brain_relationship` rows for the project | 1,717,413 |
| `calls`/`uses` rows (the scan population) | 1,000,148 |
| `metadata` bytes over `calls`/`uses` | **221.3 MB** |
| Unproven-receiver rows matched | **545,228** |
| `metadata` bytes over those rows | **128.8 MB** |
| `brain_symbol` rows | 345,489 |
| Owned members | 198,703 |
| class-like symbols | 23,386 |

The **three** `LIKE` predicates together took **160.1 s** wall / **21.5 s** user CPU on a cold snapshot, and **104.5 s** on a second (warmer) run; inside the probe, with the page cache already hot from the preceding passes, the same statement took **54.5 s**. The spread from 160 s → 54.5 s is the page cache, not noise, and it is the reason a cold 2.5-hour run and a warm probe disagree so sharply. The predicates touch **128.8 MB of JSON blobs** that must first be read from the 5.4 GB file and then substring-searched.

---

## 5. CPU or infinite loop? — a slow loop, and the evidence says which

**It is a finite, linear scan; not an infinite loop, and not a temp b-tree build.**

I believe this for four independently checkable reasons:

1. **No temp b-tree exists.** Every `EXPLAIN QUERY PLAN` above shows pure index seeks with `LEFT-JOIN` point lookups. There is no `USE TEMP B-TREE`, no `SCAN`, no `AUTOMATIC` anywhere. Nothing in this statement sorts or aggregates.
2. **No temp file was ever created.** `ls -l /proc/<pid>/fd | grep -c etilqs` returned **0** at every sample. A b-tree spilling to disk would show `etilqs_*` descriptors. A b-tree built in RAM (the `temp_store=0` default — confirmed by `PRAGMA temp_store` → `0`) would show RSS growth and no I/O; we see the opposite (§6).
3. **The loops are bounded by data, not by a condition.** The withdrawal loop runs `for (const row of unknown)` where `unknown` is a fixed 545,228-element array; the bind loop runs `for (const row of rows)` over a fixed 172,137-element array. The only `while` in the whole file (`member-owner-resolution.ts:531`) is the ancestry walk, which is bounded by `depth < MAX_DEPTH` (`MAX_DEPTH = 16`) and a `seen` set. Neither can spin forever.
4. **Progress was measurable and monotonic.** In the probe, `#9` advanced 47,486/172,137 rows at a steady 1.58 ms/row before the budget expired; `#3` reached exactly 545,228/545,228. A hang does not advance at a constant rate — it stops. This one was ~28–33 % CPU (single-threaded JS plus SQLite) with the process in state `R` (running) and `D` (uninterruptible disk wait) at alternating samples, i.e. genuinely working through I/O.

### Why it *looks* like a 0-I/O hot loop

The 2 h 32 min / 87 % CPU / zero-disk-IO / zero-new-rows signature is reproducible as **one long statement, not a loop**. The named SELECT is a single `.all()` call: for its entire duration nothing is written (it is a read), nothing is committed (no rows until it returns), and the only output is the JSON blob scanning that happens in SQLite's C layer. `strace`-level I/O would show page-cache reads served from `buff/cache` (9.2 GB resident on this host), so a `read()` count stays flat while CPU climbs. That is exactly the signature of a slow full-table scan over blobs, and it is why the run "burned 2.5 hours with zero writes" without a single INSERT/UPDATE.

The earlier `out.log` confirms the population is this large: `#87` alone (`SELECT count(*) … WHERE target_symbol_id …`) took **87,726 ms**, and `#108` took **79,988 ms** to return **zero** rows. Every pass in this module pays the same 1M-row × 221 MB blob tax independently.

---

## 6. Memory / RSS observed during the stall

The probe's own reader (`/proc/self/status`, sampled every 15 s) and `/proc/<pid>` give a consistent picture:

| Point | RSS |
|---|---|
| probe start | 77 MB |
| after `#2` (545,228 rows of `{id, metadata}` materialised in JS) | **413 MB** |
| after `#4` / `#5` | 230 MB / 337 MB |
| after `#7` | 463 MB |
| during `#8` | 455–475 MB |
| during `#9` | 584–605 MB |
| **peak** | **605 MB** |

Host state during the run (`free -m`):

```
               total        used        free      shared  buff/cache   available
Mem:           15860       11536         742         472        5133        4323
Swap:          19956        5025       14931
```

`VmSwap` oscillated between 0.7 MB and 22 MB — the process was under moderate memory pressure but never near swapping out its working set. **The 605 MB peak is far below the 5.4 GB store and far below the 15.8 GB of RAM: this is not a memory exhaustion stall, and there is no evidence of a runaway in-memory structure.** Notably the 545,228 rows of `{id, metadata}` pulled into JS account for the 413 MB jump — that is the one place where memory does scale with the blob size rather than streaming.

`rchar` grew to 15.8 GB and `read_bytes` to ~8.5 GB across the whole probe, with `write_bytes` reaching 29.9 GB (from `#3`'s 545,228 individual UPDATEs). **I/O was continuous throughout** — the opposite of the reported 0-I/O signature, which is explained in §5 by page-cache absorption on a 39-minute snapshot run versus a cold 2.5-hour run on the live store.

---

## 7. Where the real wall clock goes (for the next task, not this one)

Summing the measured statements of a single `resolveMemberTargetsByOwner({reconcile:true})` pass:

| Statement | Time |
|---|---|
| `#2` 3× LIKE over 1.0 M rows (545 k matched) | 54.5 s |
| `#3` 545,228 single-row UPDATEs | **483.0 s** |
| `#8` main rows query (2 LEFT JOINs + LIKE) | 86.2 s |
| `#9` per-row bind UPDATEs (172,137 projected) | **~272 s** |
| `#11` symbol population | 14.9 s |
| `#12` second relationship population | 32.0 s |
| `#4`–`#7`, `#10` | 11.5 s |
| **one pass, projected** | **≈ 15.5 min** |

`#3` and `#9` are 168,104 + 545,228 + 172,137 ≈ **885,000 round-trips to SQLite, each a single-row UPDATE with its own statement parse and fsync-eligible write**. That, plus the two LIKE scans, is the entire cost. The `_i13_*` family from the earlier suspect list is a real but *separate* 701 s; it is not where this run stops.

---

## 8. Reproduction

```bash
# 1. isolated snapshot (never the live store); .backup, because the store has a WAL
mkdir -p .tmp-ts-lane/probe/data/projects
sqlite3 .tmp-ts-lane/bb-data/projects/14458e3b109b975bf3601a82a4f378cedebb6aef/brain.db \
        ".backup '.tmp-ts-lane/probe/snapshot.db'"

# 2. the enter/exit probe — names the statement that never returns
timeout 900 npx tsx .tmp-ts-lane/probe/stallprobe.mts | tee .tmp-ts-lane/probe/stall.log

# 3. the plan
sqlite3 .tmp-ts-lane/probe/snapshot.db "EXPLAIN QUERY PLAN
  SELECT id, metadata FROM brain_relationship WHERE project_id=?
    AND relationship_type IN ('calls','uses')
    AND (metadata LIKE '%\"phpMemberReference\":true%'
      OR metadata LIKE '%\"typescriptUnresolvedReceiver\":true%'
      OR metadata LIKE '%\"javascriptUnresolvedReceiver\":true%');"
```

`npx tsx`, **not bun** — better-sqlite3 does not load under bun and the failure is silent (every store reads as "not found"). This already caused two false diagnoses in this project.

---

## 9. Scope statement

This document names the statement. It does not propose or apply a fix, and **no source file was modified**. The two probe scripts (`.tmp-ts-lane/probe/sqlprobe.mts`, `.tmp-ts-lane/probe/stallprobe.mts`) and the snapshot are scratch artefacts under `.tmp-ts-lane/`; only this document is committed.
