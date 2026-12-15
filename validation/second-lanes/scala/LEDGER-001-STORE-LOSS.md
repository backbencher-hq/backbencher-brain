# LEDGER: I DESTROYED THE SCALA STORE WITH A TIMEOUT (2026-12-15, lead)

**This is an apparatus error of mine, not a scala or analyzer finding. Recording it because the store's numbers
are now invalid and every scala figure in this workstream must be read against this note until it is rebuilt.**

## What happened

```
06:26:36  acquired the fleet lock as `scala-d2`
06:26:36  ./bin/bb index .../scala3 --no-setup --force
06:29:33  build completed; [1/10] cross-file relationship resolution began
07:09:06  phase [1/10] still running — "elapsed 36m 43s"
07:0x      MY `timeout 3600` FIRED AND KILLED IT
```

The store now reads **4,702 bound of 950,850 relationships** (it was 870,544 bound). `--force` wipes before it
builds, so killing it mid-build left it partially rebuilt and it must not be used for any measurement.

## Why I did not notice sooner

I set a one-hour timeout on a job whose own log says it spent 36 minutes in **phase 1 of 10**. Earlier scala work
in this campaign recorded `--post` taking **1,128 s** (19 min) for the derived phases alone, and the full index is
much larger than a `--post`. **A budget that is smaller than one phase is not a timeout, it is a scheduled
destruction** — and I applied it to a `--force` run, which is the only kind that can leave a store half-built.

## The rule this earns

**Never put a wall-clock timeout on a `--force` index.** A non-forced index that times out leaves the previous
store intact; a forced one that times out leaves nothing usable. The two are not the same risk and should not
share a budget.

## Recovery

`.tmp-sc-fresh` still holds the earlier store (**4,461 bound**) — that is the pre-derived-phase store from an
earlier round, not the 870,544-bound one. The 870,544-bound store is **gone**; there is no copy.

So scala must be re-indexed from the corpus, and this time:
- no `timeout` wrapper (or one measured against a real phase, not a guess)
- `setsid nohup` so it survives the shell
- the phase line checked before declaring anything

**Until that completes, scala has no valid store and its 5-of-7 status is a claim about the OLD store, not the
current one.**

---

## Second attempt also failed — and this one was NOT a timeout (2026-12-15)

The rebuild was restarted with **no timeout wrapper at all** (a managed background job). It died anyway:

```
07:10:21  acquired the lock as `scala-rebuild`
07:11     started; no timeout, managed job
07:16     first attempt — wipe failed (stale -shm/-wal from the killed run); cleared them, restarted
07:22     files streaming
08:03     files COMPLETE at 20,463; phase [1/10] cross-file resolution, "elapsed 40m 50s"
08:13     process GONE, log frozen at 193,113 bytes, store mtime frozen
```

**The store is left at 4,702 bound of 950,850 — files complete, relationships NOT resolved.** Box state at failure:
15 GB total, **9 GB used, 2 GB free, 5 GB available**.

So there are two independent facts and they must not be conflated:

1. **My timeout killed the first run** — that is my error and it is recorded above.
2. **The second run died with no timeout**, in the same phase, with the same signature. That is a
   **capacity/lifetime limit on the resolution phase for this 3 GB store**, not a budget I chose. Earlier in this
   campaign the same store's `--post` phase failed once on `SQLITE_BUSY` and elsewhere took **1,128 s**; the full
   `--force` index's resolution phase is far more expensive than that.

**What this means for scala's status: it has NO valid store.** Its 5-of-7 verdict describes a store that no longer
exists, and every scala figure in this workstream must be read against this note. `.tmp-sc-fresh` holds an older
**4,461-bound** store; nothing holds the 870,544-bound one.

**What it does NOT mean:** the defect-2 fix is not implicated. It is a single call at the end of
`resolveImportLane`, the A/B on a copied store proved it binds 784 rows and takes the clojure counter 108 → 5,213,
and the phase that dies is the one that runs *before* it.

**Next step for whoever picks this up:** the resolution phase needs either a larger box or chunked invocation
(this campaign's §6 last-resort recipe), and no wall-clock timeout should be placed on it while diagnosing.
