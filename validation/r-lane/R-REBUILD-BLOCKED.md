# R — REBUILD BLOCKED: an orphaned writer holds the store

**Round 8. Status: NOT MEASURED.** This is a blocker report, not a result. Every number below is a
diagnostic about the STORE, not a claim about R's correctness.

---

## 1. What I was asked to do, and why I could not

The sequence was: rebuild → verify the rate did not rise → apply both metadata passes → re-run the
ten criteria. **Step 1 could not complete, so nothing downstream could run.** I did not start a
competing index (instructed), did not apply the passes to a store with no relationships (they would
scan 0 rows and report success — the exact "confident clean zero" this campaign keeps catching), and
did not measure a rate I cannot compute.

---

## 2. The evidence

### Both of the Lead's rebuild attempts failed on the write lock, not on slowness

`.r-rebuild2.log` and `.r-rebuild3.log` are identical:

```
✗ wipe failed: wipe failed for 8 table(s) — the index was NOT cleared and must not be built on:
  brain_semantic_embedding: database is locked; brain_taint_flow: database is locked;
  brain_relationship: database is locked; brain_import: database is locked;
  brain_symbol: database is locked; brain_project_health: database is locked;
  brain_index_status: database is locked; brain_file: database is locked
[WARN]  no files to index (all skipped or none found)
[ERROR] parallel indexing failed {"error":"database is locked"}
EXIT=1
```

`.r-rebuild.log` (01:29:18) contains only the header — that run never got past acquisition.

### The write lock is held NOW, by something outside my PID namespace

```
$ sqlite3 <store> "BEGIN IMMEDIATE; SELECT 'LOCK-OK'; ROLLBACK;"
Error: stepping, database is locked (5)        # repeated 5x over 100 s
```

`/proc/locks` is empty in my namespace and `lsof`/`fuser` are unavailable, so the holder is not
observable from here. It IS observable indirectly, and the test is decisive:

### The freeze test: a LIVE writer, not a stale lock

I touched nothing for 120 s and re-read the timestamps:

```
t0 02:30:48  wal=1797147048  db=1797145318
t1 02:32:48  wal=1797147168  db=1797145318
=> WAL MOVING -> LIVE WRITER HOLDS THE STORE
```

But over the same period the WAL **size** never changed (`97,882,992`) and the row counts never
moved (`relationships 0`, `symbols 126,236`). So a process holds the store open and is touching the
WAL while making no forward progress on R's data.

### The lock is on the live files, not a filesystem quirk

A copy of `brain.db` written to `validation/r-lane/.bak/lockprobe.db` accepted `BEGIN IMMEDIATE`
immediately (`COPY WRITABLE`). So the lock belongs to the original file pair, and the file itself is
sound: `PRAGMA quick_check` → **ok**.

### The fleet mutex is held by another lane

```
.fleet-index.lock/holder = dart-post
.fleet-index.lock/since  = 2026-12-13 02:18:08
```

`dart-post` is genuinely active — its store `.tmp-dart/flutter/…/brain.db` is 2.9 GB with an mtime
of 02:28:36, and `dist/` is being rewritten (newest chunk 02:26). So the fleet mutex is doing its
job and the dart lane is not the thief.

**Crucially: `.index.lock` in the R project dir is ABSENT.** The `bb`-level lock is gone; the SQLite
write lock is not. That combination — no `.index.lock`, unacquirable write lock, WAL touching
without progress — is an **orphaned writer**: a process that took the SQLite lock and died (or was
killed) before releasing it and before the `.index.lock` cleanup ran.

---

## 3. Store state at the time of this report (02:36)

| property | value |
|---|---|
| `.index.lock` (R project) | **absent** |
| SQLite write lock | **held** (unacquirable) |
| `brain_relationship` | **0** |
| `brain_symbol` | 126,236 |
| `brain_file` | 809 |
| `brain_index_status.status` | `partial` (time_updated 2026-12-10 20:27:20 — stale) |
| `PRAGMA quick_check` | **ok** |
| fleet index lock | `dart-post` since 02:18:08 |

A second copy of the same project id exists at `.tmp-un4/r/projects/c2f62d54…/brain.db` and also
reads **0 relationships** — so it is not a fallback; both copies are wiped.

---

## 4. What is needed, and what I need from the Lead

The store must be rebuilt, and **only the Lead can clear this** because the holder is outside my
namespace and theirs:

1. **Identify and clear the orphaned writer.** It is not a `bb` process (no `.index.lock`). The
   practical test: `script/index-lock.sh status`, then look for a stray `node`/`bb` holding the R
   db — `fuser -v <store>` or `lsof <store>` from a shell that can see the host PID namespace.
   If none is found, the lock is genuinely orphaned and clearing it means removing the stale
   `-shm`/`-wal` pair **only once no process holds the file**, which is the Lead's call, not mine.
2. **Then rebuild**, with the fleet lock free:
   `BB_DATA_DIR=$PWD/.tmp-r-lane ./bin/bb index .corpus3/r-ggplot2 --force`
3. **Then I run, in this order:** verify rate ≤ 0.970% of its decided population → `--apply` both
   metadata passes → re-run the ten criteria.

**Why I am not doing step 1 myself:** deleting `-shm`/`-wal` under a live holder is exactly how a
store gets corrupted, and the campaign has already lost two reindexes to concurrent writes. The
freeze test says a writer exists; it is not mine to kill.

---

## 5. Instrument work completed this round (it survives the blocker)

Two things landed that make the next measurement correct rather than merely possible:

### (a) The verifier now counts file-level rows

The Lead made file-level rows count (row id `<projectId>:rel:file:<path>:<target>:<kind>:<line>`).
My verifier's query **inner-joined `brain_symbol` on the source**, which silently restricted the
whole instrument to symbolic rows — every file-level row was invisible to it. Measured on R before
the wipe: **667 `exports` + 17 `imports`** are file-level, i.e. the old instrument was blind to them.

The fix reads both row shapes: symbolic rows attribute through `brain_symbol`, file-level rows
attribute through the path embedded in the id (every prefix tried longest-first, because a path may
contain `:`). It also resolves the source file for file-level rows so the line-evidence test still
runs. `python3 -m py_compile` clean.

**This is a re-baseline, not a comparison:** the per-kind table must be rebuilt from scratch, and I
will not compare it to the round-4 numbers.

### (b) `gapSql()` cross-check

`gapSql()` is defined positively (every key absent) — `bindingPolicy IS NULL AND isExternalTarget IS
NULL AND externalReason IS NULL`. My Python bucketing used `COALESCE(...) <> 1` on the same keys and
was safe by construction; I will additionally assert that my GAP count equals `gapSql()`'s count on
the rebuilt store, so the two definitions cannot drift.

---

## Appendix — reproduce

```bash
D=.tmp-r-lane/projects/c2f62d5408a8cc747accd26132610e6a10ab6a64

# the failure, from the Lead's own logs
cat .r-rebuild2.log .r-rebuild3.log

# the write lock is unacquirable
sqlite3 "$D/brain.db" "BEGIN IMMEDIATE; SELECT 1; ROLLBACK;"     # database is locked (5)

# the freeze test — touch nothing for 120 s, then:
stat -c %Y "$D/brain.db-wal"      # advances  -> live writer
stat -c %s "$D/brain.db-wal"      # unchanged -> no forward progress

# the file itself is sound
sqlite3 "file:$D/brain.db?mode=ro" "PRAGMA quick_check;"          # ok

# the fleet mutex
./script/index-lock.sh status                                      # HELD by 'dart-post'
```
