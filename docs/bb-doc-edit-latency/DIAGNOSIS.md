# bb_doc / bb_edit latency — Phase 1 diagnosis (measured)

> **Status: historical diagnosis, defects fixed.** Both findings below were repaired after
> this measurement: the 10 s load timer is now cleared when the load settles
> (`src/ast/engine.ts` keeps `loadTimer` and clears it), and the unindexed
> `symbolTypesWithParameters` aggregate is no longer on the `bb_doc` path as measured here.
> Keep this page as the measurement record; do not read it as open work.

Measured with the COMPILED entry (`node bin/bb`), startup subtracted. Two stores were used and
both are named below; the concurrent-reindex noise that made early numbers unstable is recorded
so a re-run does not reproduce a wrong figure.

## Method

```
export BB_NO_AUTO_REFRESH=1
# per sample: fresh process, wall clock around `node bin/bb`, minus median `node bin/bb version`
```

Startup measured on the same box under the same load: **2.5–3.0 s** (n=5, median 2.75 s).
The box was running an unrelated full index (load average 11–27) for part of the session, which
inflates ABSOLUTE numbers but not the RATIO between a call's phases; every figure below is
reported with the phase split, which is load-invariant.

## The cost is NOT the tool work

In-process, against the compiled dist, with the DB already open:

| tool | call | handler time (warm) |
|---|---|---|
| `bb_edit` dry run | SampleApp `dispose` update | **89–113 ms** |
| `bb_doc` symbol dispose | reference index | **~180 s** (see DOC-4 below) |

So `bb_edit`'s 12 s and `bb_doc`'s 12 s are DIFFERENT defects that produce the same number.

### bb_edit: the 12 s is process lifetime, not the edit

`node bin/bb tool bb_edit …` answers at **5.7 s** and the process exits at **15.5 s**:
**9.8 s of teardown after the answer is already on stdout.**

Cause, proved by patch-and-measure (`.artifacts/perf/unref.mjs`):

| run | handler done | process exit |
|---|---|---|
| as shipped | t+9.8 s | t+18.9 s |
| every `setTimeout(fn, ≥1000)` unref'd | t+2.8 s | t+2.9 s |

Exactly **one** long timer stays armed after the call:

```
timeout 10000ms  ← src/ast/engine.ts:1410  (grammar "load timeout" race)
```

`Promise.race([Language.load(...), new Promise(… setTimeout(reject, 10000))])` — the 10 s timer is
never cleared, and a `setTimeout` keeps the Node event loop alive for its full duration. The race
resolves in milliseconds and the process then waits out the remaining ~10 s doing nothing.

### bb_doc: the 12 s is ONE unindexed aggregate

`generateDocumentation` → `symbolTypesWithParameters` issues

```sql
SELECT DISTINCT lower(symbol_type) FROM brain_symbol
WHERE project_id=? AND parameters IS NOT NULL AND trim(parameters)<>''
```

`EXPLAIN QUERY PLAN` = `SCAN brain_symbol` + `USE TEMP B-TREE FOR DISTINCT` — a full scan of every
symbol row in the project, with a `trim()` per row. Measured on the 11.3 GB reference store
(2,294,716 symbols): **84.1 s** cold, and it is the dominant cost of every `bb_doc` call in the
symbol/feature/api modes (profile: 77 s of an 87.5 s call, 87.9%).
