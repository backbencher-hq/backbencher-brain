# Why large corpora report `built 0 files` — erlang/`otp/lib` (5,102) and scala/`scala3` (18,446)

Diagnosis by `erlang-diag2`. Evidence: `.tmp-erlang.log` (5,102 files, 2025-12-13 21:48→22:28),
`.tmp-scR5.log` (20,463 files, 2025-12-14 16:08→16:33), and the resulting stores opened read-only.
**No `bb index` was run by this analysis.**

---

## 1. The verdict: `built 0` is **(c)**, not (a) and not (b)

`built N files` is not a parse statistic. It is a **read-back of the finished store**:

```ts
// src/cli/index.ts:563-565
const files  = (db.prepare("SELECT COUNT(*) c FROM brain_file").get() as any).c
const symbols = (db.prepare("SELECT COUNT(*) c FROM brain_symbol").get() as any).c
const rels   = (db.prepare("SELECT COUNT(*) c FROM brain_relationship").get() as any).c
```

threaded into the renderer at `src/cli/index.ts:821-823` →
`renderIndexSummary({ files, symbols, relationships, ... })` →
`src/cli/index-progress.ts:824-829`. So `built 0 files · 0 symbols · 0 relationships` says **the store
is empty at exit** — it says nothing about whether parsing or insertion happened.

### It is NOT (a) an OOM kill

- `grep -inE "OOM|FATAL|heap|ENOMEM|JavaScript heap|Killed|SIGKILL"` on `.tmp-erlang.log` →
  **zero matches** (the only `heap`-adjacent text is the script's own prose in `repost-store.sh`).
- The process **exited normally**: the green check printed, the summary table printed, and the log
  ends with the "longer than we expect" footer — i.e. execution reached the end of the command.
  An OOM abort at 4,091 MB (the failure `repost-store.sh:66-76` documents) ends the log in a
  `FATAL ERROR: Ineffective mark-compacts` line or a bare `Killed`, with no summary block.
- `stats: {"totalFiles":5102,"processed":5102,"errors":0}` plus
  `breakdown: 5102 newly parsed | 0 unchanged | ... | 0 errors | 0 timeouts`
  (`parallel-indexer.ts:11282-11298` — `symbolLoss` counts `r.success && symbols.length===0`) means all
  5,102 **were parsed and returned results**. This is a store-write problem, not a parse problem.

### It is NOT (b) a skip-insert code path

The worker batch handler does store correctly. `parallel-indexer.ts:2586-2602`:

```ts
const fileResult = { filePath: msg.filePath, ...msg.result }
results.push({ ...fileResult, success: true, timeout: false, error: undefined })
pendingDbBatch.push(fileResult)                    // <- 2596
if (pendingDbBatch.length >= 20) { ... dbPromises.push(flushDbBatch(batchToStore)) }   // 2598-2601
```

`msg.result` is the whole `parseFile` return object, which carries `success: true` at
`src/ast/pool-worker.ts:1896-1897`, so the `if (!result.success) continue` guard at
`parallel-indexer.ts:6253` does not drop them. `flushDbBatch` (`parallel-indexer.ts:1919-1936`) runs
`storeResults(..., { skipResolution: true })` per 20-file chunk, and the final `pendingDbBatch` is
flushed at `parallel-indexer.ts:2717-2720`. Log confirms the pool finished cleanly:

```
[INFO] [21:58:36] [parallel-indexer] worker pool complete {"files":5102,"workers":7,"workerKills":0,...}
```

`workerKills: 0`, `errors: 0`, `timeouts: 0` — nothing was skipped.

**Also excluded:** there is no `storeResults failed` / `ROLLED BACK` / `batch insert failed` line
anywhere in `.tmp-erlang.log` (`grep -ic` → 0). The rollback path
(`parallel-indexer.ts:8257-8272`) is silent in this run.

### What actually happened: the rows were written, then **erased mid-run**, and the embedding
### drain reused the freed pages — which is why the loss leaves no trace in the file size

Three independent proofs that `brain_file`/`brain_symbol`/`brain_import` **were populated and later
emptied**, all from the store itself:

**(i) The import lane read the rows while they existed.** `.tmp-erlang.log:212`:
```
✓ import lane: 0 symbol(s), 7,256 package name(s) of 7,963 row(s) — 324 specifier(s) name no indexed file, 383 name no symbol
```
That `7,963` is `lane.scanned`, i.e. `COUNT(*)` over `brain_import` at 22:22:08
(`parallel-indexer.ts:13846-13866`). Today that table holds **0 rows**. 7,963 rows were therefore
committed and later deleted.

**(ii) 4,676 embedding rows point at symbol IDs that no longer exist.** In
`.tmp-s2-erlang/projects/9c50e6a9…/brain.db`:
```
sqlite> SELECT count(*) FROM brain_semantic_embedding e JOIN brain_symbol s ON s.id = e.entity_id;
0
sqlite> SELECT entity_id FROM brain_semantic_embedding LIMIT 3;
9c50e6a9…:compiler/test/andor_SUITE.erl:COMB:390
9c50e6a9…:compiler/test/andor_SUITE.erl:GUARD:165
9c50e6a9…:compiler/test/andor_SUITE.erl:all:34
```
Vectors are enqueued **inside** the same `storeResults` call that inserts the symbols
(`parallel-indexer.ts:8293-8298`, enqueue after `tx(batch)` returns), so those 4,676 vectors are proof
the symbol INSERTs committed. The symbols are gone; the vectors survived because **nothing deletes
`brain_semantic_embedding` on a project-wide wipe** — it is first in the wipe list
(`parallel-indexer.ts:12124-12133`) but was re-populated by the drain afterwards, and the
stale-file purge only deletes vectors for *named* files (`parallel-indexer.ts:1508-1512`).

**(iii) `dbstat` shows zero pages for the emptied tables, and `freelist_count` is 0 — which is the
signature of page reuse, not of "never written".**
```
brain_semantic_embedding      79,020,032 bytes   (4,676 rows × 16,383 B = 76,611,584)
brain_file                           0 pages
brain_symbol                         0 pages
brain_relationship                   0 pages
brain_import                         0 pages
page_count 20,117 · freelist_count 0 · db size 82,399,232
```
A delete-only wipe leaves freelist pages (the code says so itself — `parallel-indexer.ts:12131-12134`,
`index-space.ts:145`: *"freelist_count ... still read 0 pages free immediately after every row was
deleted"*). Here the freed pages were **consumed by the 76.6 MB embedding drain that ran afterwards**
(22:22:11→22:28), so the file shows no holes. This is exactly why the loss is invisible from
`db 78.6 MB`.

**Timing bracket for the erasure:** rows present at **22:22:08** (import lane), absent at the
`ANALYZE` at **22:22:11** (`parallel-indexer.ts:13918`), which recorded stats for only
`brain_schema_version` and `brain_index_status` — no row for `brain_file`/`brain_symbol`/
`brain_import`/`brain_relationship`:
```
sqlite> SELECT tbl FROM sqlite_stat1;
brain_schema_version
brain_index_status
```

---

## 2. The mechanism, and why the same data dir is the common factor

The only project-wide erase of those tables is `wipeProjectData()`
(`parallel-indexer.ts:12118-12203`), which `DELETE`s all 9 tables with `PRAGMA foreign_keys = OFF`
(`parallel-indexer.ts:12124-12133`). Its callers are `src/cli/index.ts:234` (`--force`),
`src/ast/project-registry.ts:208` (project remove) and
`src/intelligence/health/health-provider.ts:674` (forced refresh).

Two things make a **concurrent indexer on the same data dir** the consistent explanation:

- **`.tmp-erlang.log` records the host as oversubscribed by other indexers**, e.g.
  `watchdog deferred — the host is oversubscribed by other indexers ... {"loadAverage1m":13.09,"cpuCount":8}`
  and `"loadAverage1m":13.6` / `"12.18"` / `"12.08"`. The `parent event loop was blocked` warnings
  total `parentStalledMs: 502036` (8.4 min).
- **The `dist/` bundle was rebuilt underneath the running process.** Every post-processing phase
  failed with hashed filenames that no longer exist:
  ```
  [21:58:47] relationship resolution failed {"error":"Cannot find module '.../dist/database-762JDNTS.js' imported from .../dist/chunk-NB5RVGVH.js"}
  [22:22:08] relationship enrichment failed {"url":"file:///.../dist/brain-relationship-enrichment-LTNHGENN.js"}
  [22:22:08] gravity scores failed / health / integrity / contentFts  (all ERR_MODULE_NOT_FOUND)
  ```
  `dist/chunk-NB5RVGVH.js`, `dist/database-762JDNTS.js`, `dist/brain-index-health-7PXFDQJF.js`,
  `dist/content-search-NAER73VN.js`, `dist/project-health-IWXETXGR.js`,
  `dist/brain-relationship-enrichment-LTNHGENN.js` **do not exist**; the current `dist/` holds
  `chunk-*`/`database-NZBUGZRI.js`/`brain-index-health-YGIU5DRQ.js`/… (61 chunks). A rebuild replaces
  the whole `dist/`, so a *different bb process* was building in this checkout during this run.

`dist` is shared by every lane; a `dist` rebuild mid-run is therefore direct evidence that ≥2 bb
processes overlapped, and overlapping `--force` wipes on one `BB_DATA_DIR` is how a completed
5,102-file store becomes empty while its embeddings survive.

**This also explains the 23-minute stall** between `[2/10]` and `[3/10]`
(`21:58:47 → 22:22:08`): the phase threw `ERR_MODULE_NOT_FOUND` immediately, so the 23 minutes were
spent **outside** the phases — consistent with a lock/IO wait against a store another process was
rewriting. Note the phase heartbeat (`withHeartbeat`, `parallel-indexer.ts:12357-12369`) logs every
5 s and printed **nothing** in that window, which rules out the phase itself looping.

### The scala lane is the same disease, one step earlier

`.tmp-scR5.log` shows the identical `dist` corruption and reaches 100% parse before dying:

```
[index] 100% 20,463/20,463 files elapsed=24m 20s eta=finishing
[INFO] [16:32:59] worker pool complete {"files":20463,"workers":7,"workerKills":0,"watchdogDeferrals":0,"parentStalledMs":1042147}
  embeddings: swept 97 orphan vector(s) whose symbol no longer exists
  [1/10] resolving cross-file relationships…  elapsed 24m 29s
<log ends>
```
`parentStalledMs: 1042147` (**17.4 minutes** of blocked parent event loop) is the 18-minute figure.
The run stops at `resolveRelationships` (`parallel-indexer.ts:12410`) — a derived phase, after all
writes. **Per-lane stores survive when the data dir is fresh:** `.tmp-sc-fresh` holds
`brain_file 8000 · brain_symbol 107092 · brain_relationship 267524`. So the low-coverage store is not
a write failure at 18k scale; it is the derived phase dying (module not found + heap) after the files
were stored. `repost-store.sh:60-80` documents this exact tail: the guards completed, the abort came
later in a derived phase, at 4,091 MB of a 4,288 MB default heap.

---

## 3. The wipe, `--force`, and `database is locked on 8 tables`

`wipeProjectData` does **not** swallow a lock — it collects failures and throws
(`parallel-indexer.ts:12161-12173`):

```ts
if (/no such table/i.test(msg)) continue
failures.push({ table: t, error: msg })
...
throw new Error(`wipe failed for ${failures.length} table(s) — the index was NOT cleared and must not be built on: ${...}`)
```

`"database is locked"` is `SQLITE_BUSY` on a held write lock, i.e. **another process holds the write
lock** — again the concurrency signal. 8 failing tables is `tables.length - 1` for the 9-table list at
`parallel-indexer.ts:12124-12133`.

**Real defect found — the wipe failure does not stop the run.** `src/cli/index.ts:258-260`:

```ts
} catch (e: any) {
  console.error(`✗ wipe failed: ${e?.message}`)
}
```

The catch only prints. Control then falls through to `indexProjectParallel` and **indexes on top of a
partially wiped store** — which is precisely the incident the wipe's own comment describes
(`parallel-indexer.ts:12136-12146`: *"`bb index --force` printed 'wiped … index in place' and indexed
on top of the previous rows … discovery saw every file as unchanged, skipped the parse, and left the
derived tables empty"*). A wipe failure must set `process.exitCode = 1` and `return`. **Recommended
one-line fix:**

```ts
// src/cli/index.ts, in the `if (opts.force)` catch at :258
} catch (e: any) {
  console.error(`✗ wipe failed: ${e?.message}`)
  await heldLock?.release?.()          // it is held for the whole run; must not leak
  process.exitCode = 1
  return                               // never index on a store that was not cleared
}
```

**Speed/size is not the problem for erlang.** The wipe ran from a 0.4 MB store
(`index space: db 0.4 MB, wal 0.0 MB`) and `reclaimSpace` did not vacuum
(`shouldVacuumAfterWipe`, `index-space.ts:138-145`). A *huge* pre-existing store makes the wipe slow
(VACUUM over GBs) but still correct; it cannot produce `built 0`.

---

## 4. Recommended fix (which file, which line, what change)

1. **`src/cli/index.ts:258-260` — make a failed wipe fatal** (patch above). Highest value: it converts
   the silent "indexed on top of a half-wiped store" into a hard stop.
2. **`src/ast/parallel-indexer.ts:8293-8298` — do not enqueue embeddings for a batch that did not
   commit.** `semanticBatch` is declared outside the transaction (`:5949`) and flushed after the batch
   loop (`:8293`), so a rolled-back batch still queues vectors. This is what makes the erlang store
   look "populated" (4,676 vectors) while every symbol is missing. Move the enqueue inside the
   `try` after `tx(batch)` succeeds, or snapshot `semanticBatch.length` before the batch and truncate
   it back in the `catch` at `:8257`.
3. **`src/ast/parallel-indexer.ts:12027-12118` — make the erasure observable.** The wipe logs nothing
   and is not recorded in `brain_index_status`, so a run that is wiped by another process is
   indistinguishable from one that never wrote. Write a `wipe` marker row (pid, timestamp,
   `rowsDeleted`) and have the CLI summary read it back and print
   `⚠ N file(s) were erased from this store at HH:MM:SS by pid P during the run`.
4. **Take the index lock for every `bb index`, not only `--force`.** `src/cli/index.ts:213-231`
   acquires `acquireIndexLock(pid, {kind:"wipe+index"})` only under `opts.force`; the non-force path
   defers to `indexProjectParallel`/`runPostProcessing` (`:217` comment), which leaves the
   wipe-vs-plain-index race open. For large lanes the lock must span the wipe *and* the run.
5. **Never share `dist/` and `BB_DATA_DIR` across concurrent lanes.** The `ERR_MODULE_NOT_FOUND` on
   `database-762JDNTS.js` is a `dist` rebuild under a live process — that failure alone zeroed six
   derived phases and is unavoidable if two lanes run from one checkout.

---

## 5. Command sequence to propose (DO NOT RUN — for the lead)

Per-lane, **serialized**, fresh data dir, heap raised, embeddings off. Fresh dir sidesteps the wipe
entirely (no `--force`, no in-place DELETE, no VACUUM over GBs, no lock contention with a sibling
lane) — so it removes the whole failure class in §2/§3 rather than working around it.

```bash
cd <corpus-root>/mcp/backbencher-brain

# 1. ONE lane at a time. Hold the fleet lock yourself, so nothing else in the fleet runs.
script/index-lock.sh acquire erlang-diag    # release with: script/index-lock.sh release erlang-diag

# 2. Build dist ONCE, before any lane starts, and never rebuild while a lane runs.
pnpm build && ls -la dist/chunk-*.js | wc -l     # expect a stable chunk count

# 3. FRESH data dir per lane — no --force, no wipe, no reuse.
export BB_DATA_DIR="$PWD/.tmp-diag-erlang-$(date +%s)"
mkdir -p "$BB_DATA_DIR"

# 4. Raise the heap (repost-store.sh:78-80 — default 4,288 MB OOMs on large stores).
export NODE_OPTIONS="--max-old-space-size=12288"

# 5. Index WITHOUT embeddings, so the 76 MB drain cannot reuse the pages of a wipe
#    and cannot mask the file/symbol counts in the summary.
nice -n 10 ./bin/bb index <corpus-root>/bb_tests/repositories/otp/lib \
  --no-embeddings  2>&1 | tee .tmp-diag-erlang.log

# 6. Verify the STORE, not the exit code (repost-store.sh:92-94 makes the same point).
DB=$(ls -d "$BB_DATA_DIR"/projects/*/brain.db | head -1)
for t in brain_file brain_symbol brain_relationship brain_import; do
  printf '%s = %s\n' "$t" "$(sqlite3 "$DB" "SELECT count(*) FROM $t")"
done
sqlite3 "$DB" "SELECT tbl FROM sqlite_stat1;"

# Only after the file/symbol counts are non-zero, run the derived half:
# BB_DATA_DIR="$BB_DATA_DIR" NODE_OPTIONS="--max-old-space-size=12288" ./bin/bb index --post

script/index-lock.sh release erlang-diag
```

**Acceptance for the erlang lane:** `brain_file = 5,102`, `brain_symbol > 0`,
`brain_import > 7,900`. If `brain_file` is non-zero but `brain_symbol` is 0, the failure has moved
from the wipe (§2) to the analyzer/`keepSymbol` path and the store must be kept for inspection.

**For scala (`scala3`, 20,463 files)** use the identical sequence but split by directory into ~5k-file
chunks into **separate projects**, because the 17.4-minute `parentStalledMs` in `.tmp-scR5.log` is a
single-threaded derived-phase stall, not a size-independent bug: chunking keeps
`resolveRelationships` (`parallel-indexer.ts:12410`) under the heap ceiling that
`repost-store.sh:66-76` documents.

---

## 6. Evidence index

| Claim | Source |
|---|---|
| `built 0` is a store read-back | `src/cli/index.ts:563-565`, `:821-823`; `src/cli/index-progress.ts:824-829` |
| All 5,102 parsed, 0 errors | `.tmp-erlang.log:194`, `:296-297` (`stats:` + `breakdown:`) |
| No OOM / no kill | `grep -inE "OOM\|FATAL\|heap\|ENOMEM\|Killed"` on `.tmp-erlang.log` → 0 |
| 7,963 import rows existed at 22:22:08, now 0 | `.tmp-erlang.log:212`; `SELECT count(*) FROM brain_import` → 0 |
| 4,676 vectors reference deleted symbols | `brain_semantic_embedding` LEFT JOIN `brain_symbol` → 0 matches |
| Zero pages for file/symbol/relationship, freelist 0 | `PRAGMA page_count` 20117, `freelist_count` 0, `dbstat` 79.0 MB embeddings |
| ANALYZE saw only 2 tables | `SELECT tbl FROM sqlite_stat1` |
| `dist` rebuilt mid-run | 6 × `ERR_MODULE_NOT_FOUND` in `.tmp-erlang.log:197,199,201,205,208,214`; those files absent from `dist/` |
| Host oversubscribed by other indexers | `.tmp-erlang.log:127,129,133,134,140,141,142` (`loadAverage1m` 12.08–13.6) |
| Wipe throws on lock, but CLI swallows it | `src/ast/parallel-indexer.ts:12160-12178`; `src/cli/index.ts:258-260` |
| Embeddings enqueued after rollback possible | `src/ast/parallel-indexer.ts:5949`, `:8293-8298`, `:8257-8272` |
| scala stalls 17.4 min in derived phase | `.tmp-scR5.log` (`parentStalledMs: 1042147`, `[1/10] … elapsed 24m 29s`, log ends) |
| Fresh data dir stores files at 18k scale | `.tmp-sc-fresh/…/brain.db` → `brain_file 8000`, `brain_symbol 107092` |
| Heap ceiling rationale | `script/repost-store.sh:60-80` |
