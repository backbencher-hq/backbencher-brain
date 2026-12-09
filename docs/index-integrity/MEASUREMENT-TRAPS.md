# MEASUREMENT TRAPS — six instruments that lied to this fleet, and what to use instead

**Purpose.** Every trap below was used as evidence by at least one lane, and three were used by two
independent observers **in the same hour** before either noticed. They are not one lane's mistakes; they
are the fleet's. Hand this document to a new lane before it runs its first long job.

**Provenance.** Traps 1–3 were found during the TypeScript re-stage (2026-12-09, this lane and the Lead
independently). Trap 4 was found by the Lead while this lane was diagnosing trap 1. Trap 5 was found by
the c-family lane and confirmed by the Lead. Trap 6 was found by the Lead from the deleted `abseil` store. Each entry names the
measurement that exposes it.

**The rule that generalises all six:** *a number that goes up is not evidence that work is happening,
and a number that stays the same is not evidence that work has stopped.* An instrument is only valid for
the question it was designed to answer.

---

## TRAP 1 — WAL file size is not a progress proxy

**The mistake.** `brain.db-wal` stops growing ⇒ "the process is stalled, no commits."

**Why it lies.** SQLite checkpoints the WAL and **reuses the same frames**. A WAL at its checkpoint
ceiling is static **by design** — its `frame count` stays constant while writes cycle through it
continuously. Measured directly: frame count held at `0x1000` for over 30 minutes on a run that was
writing the whole time.

```bash
# the wrong instrument
ls -la brain.db-wal            # static -> "stalled"   WRONG
```

**The correct instrument — sample the resolved-row count over time:**

```bash
for i in 1 2 3; do
  sqlite3 "file:brain.db?mode=ro" \
    "SELECT count(*) FROM brain_relationship WHERE target_symbol_id IS NOT NULL"
  sleep 55
done
```

**Read it correctly.** Phase 1 deletes and re-inserts (`DELETE FROM _res_name` then re-resolve), so a
**momentary DROP is the rebuild half of the cycle, not lost work.** You are looking for a *trend across
several samples*, not a single comparison:

```
06:09:00  1,031,629
06:09:46  1,075,470     <- climbing monotonically
06:10:31  1,089,542
06:11:16  1,118,383
```

**How both observers were caught.** This lane declared "diagnosis confirmed" at minute 20 on a WAL that
grew; the Lead ten minutes later read a static WAL as a stall, on the same run, and corrected itself.
Same wrong instrument, opposite conclusions.

---

## TRAP 2 — System-wide CPU jiffies measure the machine, not your process

**The mistake.** `/proc/stat` delta shows 8,831 jiffies over 20 s ⇒ "~4.4 cores busy ⇒ my job is
working."

**Why it lies.** It sums **every** process on the box. Measured attribution:

```
99.9%  flutter engine                        <- dart lane
98.7%  python3 .tmp-dart/verify_dart.py      <- dart lane
71.7%  brave browser
62.8%  node ./bin/bb index --post ...        <- the actual job, 62.8% of ONE core
```

The job was using 62.8% of **one** core while the machine looked maxed. A conclusion of "real work" drawn
from that reading happened to be true for the wrong reason, and a conclusion of "the box is saturated, so
the slowness is contention" would have been false for *this* process.

```bash
# the wrong instrument
grep '^cpu ' /proc/stat       # machine-wide                     WRONG

# the correct instruments — per process
ps -p <pid> -o pid,pcpu,etime,rss
cat /proc/<pid>/io            # read_bytes / write_bytes for THIS pid
```

---

## TRAP 3 — A sandboxed `ls /tmp` cannot see the process's temp files

**The mistake.** `ls /tmp/etilqs_*` is empty ⇒ "SQLite is not spilling to disk."

**Why it lies.** A sandboxed shell gets a **private tmpfs**. Measured: this lane's shell saw
`tmpfs 7.8G 0% used` and zero `etilqs` files while its own indexer was spilling 96 GB — because the
indexer's temp files live in *its* mount namespace, not the shell's.

**The correct instrument — inspect the process's own file descriptors:**

```bash
# the wrong instrument
ls /tmp/etilqs_*              # private namespace, reads empty     WRONG

# the correct instrument
ls -l /proc/<pid>/fd | grep etilqs
grep -E 'read_bytes|write_bytes' /proc/<pid>/io
```

**Consequence, and it is the dangerous one:** an observer who sees 0 GB of temp files will conclude the
run is not spilling and go looking for a different cause. The absence was a namespace artifact, not
evidence.

---

## TRAP 4 — A duplicate `--force` indexer is invisible to every progress metric

**The mistake.** "No progress" reads as a stall in *my* job.

**Why it lies.** Two indexers on the same store consume the RAM your sort needs, and they show up in
**none** of the progress instruments. WAL, resolved count, page count and freelist all look normal while
the box is starved.

Measured on 2026-12-09:
```
PID 299294  node ./bin/bb index .corpus3/cpp-nlohmann --force   15:32 elapsed
PID 305028  node ./bin/bb index .corpus3/cpp-nlohmann --force    5:02 elapsed
BB_DATA_DIR = .tmp-c-family/bb-cpp-nlohmann-full   <- BOTH THE SAME STORE
```
Killing the duplicate freed **3 GB** (avail 1,797 MB → 4,964 MB). That 3 GB is exactly the RAM the sort
needed, and no progress metric could have shown it.

**Check before trusting any "no progress" reading:**

```bash
ps -eo pid,etime,args | grep 'bb index' | grep -v grep
# more than one writer on one BB_DATA_DIR => memory pressure you are about to misread
```

**This is the same hazard as two `--post` runs on one store**, which this lane caused directly and which
produced `database is locked` batch failures followed by real b-tree corruption
(`quick_check`: `2nd reference to page number …`). A duplicate writer is not merely slow — it corrupts.

---

## TRAP 5 — `ps` is namespaced, so a clean reading does not mean an idle box

**The mistake.** `ps -eo args | grep 'bb index'` shows nothing extra ⇒ "the box is idle, this is a real
window."

**Why it lies.** Agent shells run under `bwrap --unshare-pid`. Inside that namespace `ps` shows **your
own descendants reliably and other lanes unreliably**. Measured by the c-family lane:

```
c-family lane : ps showed 5 processes   /proc/loadavg read 14.78 on 8 cores
the Lead shell: ps shows 351 processes  /proc/loadavg reads 8.59
```

Both observers were reading the same machine and seeing different populations.

**The correct instrument — `/proc/loadavg` is NOT namespaced:**

```bash
# the wrong instrument (reliable only for your own children)
ps -eo pid,args | grep 'bb index'      # empty != machine idle     WRONG

# the correct instrument
cat /proc/loadavg                      # machine-wide, not namespaced
free -m
```

**How to use the duplicate check anyway:** it is still worth running, with a bounded meaning —
**if it shows a duplicate on YOUR store, believe it; if it shows nothing, that is not evidence the box is
idle.** For idleness use `/proc/loadavg`.

**A caveat learned the same night:** during a long job, `load1` includes **your own** CPU, so a high
`load1` is not by itself proof of contention either. The usable question is whether `available` memory
holds steady while your run proceeds.

---

## TRAP 6 — A deleted `partial` store takes its evidence with it

**The mistake.** "Corpus X measured at N% wrong" cited after the store was removed.

**Why it matters.** A `partial` store that is then deleted leaves **no readable artifact**. Its rate
cannot be re-derived, re-checked, or falsified by anyone — and it is indistinguishable from a number that
was never measured. Measured case: the c-family lane indexed `abseil`, it never reached `complete`, the
store was deleted, and **abseil has no rate**. Citing one would be inventing it. The correct corpus for
that lane is `nlohmann-scoped`.

**The rule.** Before deleting a store, either **publish its numbers with the store's status** (`partial`
must be stated, never implied), or **delete the numbers with the store** — do not keep a rate whose
evidence is gone. A rate without a readable store is prose.

---

## THE MEMORY DECISION RULE (a design fact, not a trap)

`BB_SQLITE_TEMP_STORE` and `BB_SQLITE_CACHE_MB` are **opt-in and off by default** in both adapters
(`src/storage/db.bun.ts:73-78`, `src/storage/db.node.ts:36-40`). Measured defaults on an unset box:

```
PRAGMA temp_store -> 0      (FILE — spills to disk)
PRAGMA cache_size -> -2000  (~2 MB of page cache)
```

`resolveRelationships` sorts **every symbol in the store twice**:

```sql
INSERT OR IGNORE INTO _res_qname SELECT qualified_name, MIN(id), MIN(file_id)
  FROM brain_symbol WHERE project_id = ? AND qualified_name IS NOT NULL
  GROUP BY qualified_name                      -- full sort
INSERT OR IGNORE INTO _res_name
  SELECT name, id, file_id, COUNT(*) OVER (PARTITION BY name)
  FROM brain_symbol WHERE project_id = ?       -- window sort
CREATE INDEX _res_name_idx / _res_name_uniq_idx
```

On the 5,895-file TypeScript store: **345,489 symbols, all 345,489 with a `qualified_name`.** With
`temp_store=FILE` and a 2 MB page cache this spilled and re-read for 105 minutes without committing.

### The rule, in one line
**`temp_store=MEMORY` does not remove the bottleneck — it RELOCATES it from temp-file to swap.**

```
temp_store=FILE     + tiny cache  ->  a 96 GB disk spill, static WAL, no commits
temp_store=MEMORY   + tiny cache  ->  a swap storm: 574 MB free, 8,987 MB swap used,
                                      2.2 GB/s swap-out, STILL no commits
```

Use the env vars **only when** `Mem available` exceeds the sort size with margin. Otherwise you have
replaced one stall with an identical-looking one wearing a different name.

```bash
# only with real headroom, and only after checking for duplicate indexers
BB_SQLITE_TEMP_STORE=MEMORY BB_SQLITE_CACHE_MB=256 \
  ./bin/bb index --post <corpus>
```

Prefer **256 MB, not 2048**: the temp store is bounded by the sort and must be in memory; the page cache
is the part that can stay small. A 2 GB page cache on a shared box is what triggers the OOM you are
trying to avoid.

### The fleet-wide consequence
**A derive/post-processing phase that died by TIMEOUT rather than by a module error is not evidence about
the corpus.** A 100x slowdown from a 2 MB page cache is externally indistinguishable from a hang, an OOM,
or contention. Re-run with the env vars before recording `partial` as a property of the corpus.

Candidates to re-run (owners dispatch; not this lane's stores):
| lane | store | reason |
|---|---|---|
| c-family | nlohmann `partial` | derive phase did not complete |
| dart | flutter `partial` | derive phase did not complete |
| kotlin | 5,805 files | `partial`, unmeasured |
| swift | 488 files | `partial`, unmeasured |
| any lane | — | derive phase killed by **timeout**, not a module error |

---

## THE CHECKLIST, before believing any progress reading

1. **Is there a second writer, and is the box actually idle?** Two different questions needing two
   different instruments. `ps -eo pid,args | grep 'bb index'` is reliable only for **your own** children
   (namespaced — trap 5); `/proc/loadavg` is machine-wide. A duplicate on **your** store explains memory
   pressure and can corrupt, so check it **first**; but a clean `ps` does not mean an idle box.
2. **Progress or perception?** Sample the *resolved count* several times, ≥45 s apart. Not WAL size.
3. **Whose CPU is it?** `ps -p <pid> -o pcpu` and `/proc/<pid>/io`. Not `/proc/stat`.
4. **Is it spilling, and where?** `/proc/<pid>/fd`, not `ls /tmp`.
5. **Is `Mem available` larger than the sort?** If not, `temp_store=MEMORY` will relocate the problem.
6. **Did it die by module error or by timeout?** Only the first is evidence about the code.
7. **Is the number you are citing still backed by a store?** A deleted `partial` takes its evidence with
   it (trap 6). A rate without a readable store is prose.

---

## Trap 5 — `ps` LIES ABOUT OTHER LANES, BECAUSE AGENT SHELLS RUN IN A PID NAMESPACE

**Found by the c-family lane, and it invalidates any cross-lane contention check made with `ps`.**

Every agent shell is launched under `bwrap --ro-bind / / --dev /dev --unshare-pid ...`. That gives the
shell its **own PID namespace**, so `ps` inside it shows only its own descendants. But `/proc/loadavg`
is **not namespaced** — it reports the host's true load. So the two disagree by design, and the
disagreement is silent:

```
c-family lane : ps showed  5 processes          /proc/loadavg read 14.78 on 8 cores
host shell    : ps shows 351 processes          /proc/loadavg reads 8.59
```

A lane that concludes "the box is idle, I will start my index" from `ps` is reading its own namespace.
Four lanes did exactly that tonight while three others were indexing.

### The rule
> **Decide whether the box is busy from `/proc/loadavg`, never from `ps`.** For YOUR OWN process,
> `ps -p <pid> -o pcpu,rss` is correct. For "is anyone else using this machine", `ps` cannot answer.

### What it cost
The TypeScript lane's run was swap-thrashing at 446 MB free while its controller checked `ps` and saw a
quiet box. The c-family lane started a second `--force` against a store it was already indexing, which
is the b-tree corruption scenario. Both were `ps` readings that were accurate about their own namespace
and wrong about the machine.

### Corollary, and it is the one that matters for the ledger
A measurement of "system load" taken from inside a lane is **not evidence about the fleet**. When a lane
reports contention — or the absence of it — check whether the observation came from `ps`. If it did,
discard it and re-read `/proc/loadavg`.

---

## Trap 6 — A `partial` DELETED AS SCRATCH TAKES ITS EVIDENCE WITH IT (recorded, not a defect)

The c-family lane deleted `bb-cpp-abseil` after indexing it, and it never reached `complete`. Its
consequence: a claim about that corpus would cite a store with **no measurement behind it**. The lane
caught this itself and corrected the campaign record. Measured state, verified:

- `fmt` 113/113 `complete` · `nlohmann-scoped` 284/284 `complete` — both survive, both have rates
- `nlohmann-full` — `partial`, three times, cause **not established**
- `abseil` — indexed, **never complete, deleted, NO rate**

And the scoped store contains **0 files matching `%single_include%`**, which is why the lane's own
claim that "the 1.9 MB header defeats the derive" was **withdrawn**: the successful store never held
that header, so it was never a controlled comparison. Recorded as UNPROVEN alongside the alternative —
that the derive hit the temp-store defect — which the evidence cannot separate.
