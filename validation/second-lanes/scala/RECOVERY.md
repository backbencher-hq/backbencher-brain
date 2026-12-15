# Scala recovery: finish `.tmp-sc-fresh` without re-parsing 18k files

Prepared by `scala-chunk`. **No `bb index` was run by this analysis** — every number below was read
from the existing store with `better-sqlite3` in `readonly: true` mode.

Repo: `<corpus-root>/mcp/backbencher-brain` · corpus: `<corpus-root>/bb_tests/repositories/scala3`

---

## 0. Verified state of the store (read this first)

DB: `.tmp-sc-fresh/projects/c70a6c4b91636ace564d9a990764f85bf4aa5bc7/brain.db` (2.97 GB)

| table | rows |
|---|---|
| `brain_file` | **19,119** |
| `brain_symbol` | **267,411** |
| `brain_relationship` | **905,270** |
| `brain_import` | **26,657** |
| `brain_semantic_embedding` | 35,394 |

`PRAGMA quick_check` → **ok**. `brain_index_status` for `c70a6c4b…`: `status = "complete"`,
`total_files = 20463`, `indexed_files = 19119`.

**Store identity is correct.** `sha1(realpath("<corpus-root>/bb_tests/repositories/scala3"))` =
`c70a6c4b91636ace564d9a990764f85bf4aa5bc7` — the project id matches the directory, so the store is not
an orphan and `--post` will find it. (project id = `sha1(realpath)`; `src/ast/project-registry.ts:227`.)

> **These counts are 1.4× the brief.** The brief described 13,220 files / 155,498 symbols / 412,555
> relationships; the store now holds 19,119 / 267,411 / 905,270. The `.tmp-scF.log` run persisted
> ~6,000 more files after that snapshot was taken. Nothing is lost and more than expected is present.

### The only real deficit: the derived surface is unbound

| measure | value |
|---|---|
| relationships | 905,270 |
| `target_symbol_id IS NOT NULL` (bound) | **4,461 (0.49 %)** |
| `target_symbol_id IS NULL AND target_external IS NOT NULL` | 900,809 |

So the deficit is **100 % in the resolution pass**, exactly as diagnosed. Parsed data is intact.

---

## 1. Correction to the brief: `--post` is the right tool, and it already ran

The brief said `--post` aborted with `ERR_MODULE_NOT_FOUND`. That was `.tmp-scP.log` — a build race at
16:57. **A later attempt, `.tmp-scP2.log` (17:01:40 → 17:19:48), proves `--post` runs:**

```
[1/10] resolving cross-file relationships…
[WARN] relationship resolution failed {"error":{"code":"SQLITE_BUSY"}}
[2/10] enriching relationships … ✅ Enriched 753,725 relationships (13,672 patterns) in 273250ms
[3/10] gravity ✓ · [4/10] taint ✓ · [5/10] health ✓ · [9/10] FTS ✓ · [10/10] ANALYZE ✓
✓ post-processing complete in 1128.3s
  ✗ relationships  30820ms      ← the ONLY failed phase
```

It failed **solely because `SQLITE_BUSY`** — the 17:01 `--post` was racing `.tmp-scF.log`, which was
still writing 20,463 parsed files until 17:20:45. `resolveRelationships` could not get the write lock
in 30 s and abandoned the phase, and `--post` correctly exited non-zero on it.

**Conclusion: `--post` is not broken. It was run concurrently with another indexer. Run it alone.**

`--post` (`src/cli/index.ts:151-167`) is also the *narrowest* door that exists:

- it re-runs all 10 derived phases and skips parsing/store entirely (`runPostProcessing`,
  `src/ast/parallel-indexer.ts:12373`);
- it refuses cleanly if `brain_file` is empty (`…:12393`) — not our case;
- it takes the single-flight project lock itself (`…:12402`), so a stale/concurrent run is *reported*
  as `IndexLockHeldError`, not silently interleaved.

**There is no narrower flag.** `resolveRelationships` (`src/ast/parallel-indexer.ts:8833`) is declared
`async function`, **not exported**, and no CLI option selects individual phases (`skipPhases` at
`…:12379` is a programmatic hook with no user-facing flag). `--post` is therefore the minimum
granularity available to the lead. Do not look for `--only-relationships`; it does not exist.

---

## 2. Preflight — all three must pass, or step 3 is wasted

```bash
cd <corpus-root>/mcp/backbencher-brain

# (a) dist is coherent — this was the 16:57 failure
test -f dist/cli/index.js && node bin/bb --version      # expect: 0.2.4
# (b) the store is not locked by a live indexer
test ! -e .tmp-sc-fresh/projects/c70a6c4b91636ace564d9a990764f85bf4aa5bc7/.index.lock \
  && echo "no project lock"                              # expect: no project lock
# (c) the WAL is drained — a 1.2 GB WAL turns every write into a slow read
ls -l .tmp-sc-fresh/projects/*/brain.db-wal             # expect: 0 bytes
```

**Verified right now (2026-12-14 19:14):**
- `dist/cli/index.js` exists (1,288 B, 19:11), `node bin/bb --version` → **`0.2.4`**.
- `dist/` holds 161 modules and **every relative import resolves** (resolved all
  `from "./x.js"` edges; 0 missing — the `parallel-indexer-*.js` chunk that broke `--post` at 17:19
  is gone because the rebuild finished).
- No `.index.lock` in the project dir (only `brain.db`, `-shm`, `-wal`).
- **WAL = 0 bytes** (was 1,238.7 MB during P2; it checkpointed at 19:15).

> **Blocker to check immediately before running:** `.fleet-index.lock` is held by **`ts-lib`**
> (since 19:11:59). The fleet lock is repo-wide, not per-project. If another agent's `bb index` is
> live, `--post` will hit `SQLITE_BUSY` again exactly as in P2. **Wait for the fleet to go idle.**

---

## 3. The recovery command

Run it **alone**, detached, with a generous timeout — a terminal hiccup must not `SIGTERM` it (that is
what left `.tmp-scF` partial at 17:19:48).

```bash
cd <corpus-root>/mcp/backbencher-brain
export BB_DATA_DIR=<corpus-root>/mcp/backbencher-brain/.tmp-sc-fresh

setsid nohup node --max-old-space-size=12288 bin/bb index --post \
  <corpus-root>/bb_tests/repositories/scala3 \
  > .tmp-sc-post3.log 2>&1 &
echo $! > .tmp-sc-post3.pid
```

`BB_DATA_DIR` is mandatory: without it the CLI resolves `~/.bb` and finds a different project
(`src/util/bb-data-dir.ts:11`).

`[dir]` is mandatory too, for the same reason. `cmdIndex` resolves the project from the **argument**,
not from cwd: `const abs = dir ? requireDir(dir) : process.cwd()` then `getProjectId(abs)`
(`src/cli/index.ts:79,89`). Omitting the dir while cwd is the bb repo would compute the id of
`backbencher-brain` and post-process *that* store — silently, with no error, since `--post` only
requires a non-empty `brain_file`.

**Do not pass `--concurrency`** — `--post` parses nothing and ignores it; passing it alongside `--post`
is a combination the semantics matrix does not define.

**Expected cost:** the resolve pass alone is the 17–18 min item; the full 10 phases took 1,128 s in P2
*with* relationships already dead, and enrichment (273 s) + cross-language (597 s) + ANALYZE (108 s)
will redo most of that work. Budget **30–50 min**. Monitor with:

```bash
tail -f .tmp-sc-post3.log        # phase lines [1/10] … [10/10] and a 5 s heartbeat/counters
```

---

## 4. Acceptance gates — check after each step

**Gate A — the relationship phase did not abort (check within the first 20 min):**
```bash
grep -c "relationship resolution failed" .tmp-sc-post3.log     # MUST be 0
grep    "\[1/10\]" .tmp-sc-post3.log                           # present, then a phase-2 line follows
```
If `SQLITE_BUSY` appears, stop — another indexer is running (§2 blocker).

**Gate B — edges actually bound:**
```bash
node -e 'const D=require("better-sqlite3");
const db=new D(".tmp-sc-fresh/projects/c70a6c4b91636ace564d9a990764f85bf4aa5bc7/brain.db",{readonly:true});
const P="c70a6c4b91636ace564d9a990764f85bf4aa5bc7";
const t=db.prepare("SELECT COUNT(*) c FROM brain_relationship WHERE project_id=?").get(P).c;
const b=db.prepare("SELECT COUNT(*) c FROM brain_relationship WHERE project_id=? AND target_symbol_id IS NOT NULL").get(P).c;
console.log(`bound ${b} / ${t} = ${(100*b/t).toFixed(1)}%`)'
```
- **Before:** 4,461 / 905,270 = **0.5 %**
- **Fail:** still ≈0.5 % → the phase died again; go to §5.
- **Pass:** a large majority bound. The authoritative signal is not a hand-picked percentage but
  `bb_health`: the check **"Relationship Phase Outcome: 99 % of edges (857,873 of 862,242) have no bound
  target"** must disappear. It failed loudly at 0.51 % and will not report success at 0.5 %.

**Gate C — post-processing exited clean (end of run):**
```bash
grep -E "^✓ post-processing complete|phase\(s\) failed" .tmp-sc-post3.log
grep "^  [✓✗-]" .tmp-sc-post3.log
```
- **Pass:** `✓ post-processing complete` and **no `✗` line**, and exit code 0
  (`src/cli/index.ts:159-164` sets `exitCode = 1` when any phase is `failed`).
  In P2 the run ended with `✗ relationships 30820ms` — that single `✗` is the whole acceptance test.

**Gate D — health moved off 47 %:**
```bash
node bin/bb health <corpus-root>/bb_tests/repositories/scala3
```
- **Before:** `Index health: 47 % — 10 warnings`, including `Taint Flow Population: brain_security_flow
  is EMPTY` and `brain_import` 0 % bound.
- **Pass:** health rises, **"Relationship Phase Outcome"** clears, and taint stops being a downstream
  void (it was empty *because* the graph was unbound — `brain_security_flow` 0 rows, 99 % unresolved).
- `brain_import` binding (0 of 25,562 edges) is filled by `[8/10] import lane`; it ran in P2 on
  24,913 rows. If it still reads 0 %, that is a **separate** defect from the stall — record it, do not
  re-run blindly.

**Gate E (optional) — top up the 1,344 unparsed files.** 19,119 of 20,463 were stored; the remainder
are the 16 rolled-back batches plus SVG poison-pills from 17:19. Cheap fix, *after* Gates B–D:
```bash
BB_DATA_DIR=…/.tmp-sc-fresh node bin/bb index --resume <corpus-root>/bb_tests/repositories/scala3
```
Accept when `brain_file` → 20,463 ± asset-only errors.

---

## 5. If `--post` dies again

Read the *last* phase line before triage; the failure mode names itself.

| log signature | meaning | action |
|---|---|---|
| `relationship resolution failed {"code":"SQLITE_BUSY"}` | another indexer holds the DB | wait for fleet idle, re-run §3 verbatim |
| `IndexLockHeldError` / names a holder pid | lock left by a live/dead run | `cat …/.index.lock`; a dead local pid is reclaimed automatically on next acquire |
| `ERR_MODULE_NOT_FOUND … dist/cli/index.js` | dist was mid-rebuild | `pnpm build`, re-check §2(a), re-run |
| `FATAL ERROR: Ineffective mark-compacts` / `Killed` | genuine OOM in the resolve pass | raise to `--max-old-space-size=16384`; if it still dies, no single-process path remains → §6 |
| process exits with **no** summary and no error line | external kill (terminal/session), as at `SIGTERM received` in `.tmp-scF.log:17:19:48` | re-run detached with `setsid nohup` (§3) |

`--post` is **idempotent and resumable**: it derives from `brain_file`, writes derived tables in place,
and a re-run re-derives. Re-running it after a failure costs time, never correctness — there is no
"half-post" state to clean up. It does *not* re-parse, so 18,446 files are never read again.

---

## 6. Fallback: chunked indexing (only if single-process resolution is impossible)

Requirement to even consider it: `--post` dies of **OOM twice**, not of `SQLITE_BUSY`.

### Distribution of the corpus — `.scala` files per top-level directory

| dir | `.scala` |
|---|---|
| **tests** | **15,187** |
| sbt-test | 927 |
| library | 892 |
| compiler | 719 |
| presentation-compiler | 165 |
| scaladoc-testcases | 133 |
| scaladoc | 132 |
| repl | 66 |
| language-server | 52 |
| project | 37 |
| library-js | 24 |
| scaladoc-js | 22 |
| sbt-bridge / bench-micro | 15 each |
| directives-parser / bench-run | 12 each |
| tasty | 10 |
| staging | 6 |
| library-aux / community-build | 4 each |
| tasty-inspector / sjs-compiler-tests / presentation-compiler-testcases | 3 each |
| sandbox | 2 |
| bin | 1 |

**Total 18,446.** `tests/` is 82 % of the corpus, so one directory cannot be a chunk. Its own split:

| tests subdir | `.scala` |
|---|---|
| tests/pos | **4,005** |
| tests/neg | **1,960** |
| tests/run | **1,948** |
| tests/disabled | **1,309** |
| tests/untried | 729 |
| tests/pos-macros | 693 |
| tests/run-macros | 667 |
| tests/neg-custom-args | 426 |
| tests/warn | 400 |
| tests/pending | 344 |
| tests/neg-macros | 343 |
| tests/pos-custom-args | 329 |
| tests/init | 251 |
| tests/patmat | 228 |

**Only 4 units exceed 1,000 files** (tests/pos, tests/neg, tests/run, tests/disabled). Everything else
fits well under it, so chunking is mechanically viable.

### Procedure

Project id = `sha1(realpath of the indexed dir)`, so each chunk directory is automatically its **own
project** — no id collisions, no flag needed. One `BB_DATA_DIR` per chunk keeps WALs separate:

```bash
cd <corpus-root>/mcp/backbencher-brain
SRC=<corpus-root>/bb_tests/repositories/scala3
BASE=<corpus-root>/mcp/backbencher-brain/.tmp-sc-chunks
mkdir -p "$BASE"

# 13 chunks, each <= 4,005 files. Largest found: tests/pos 4,005 (sha1 id 8320864ba136…)
for d in tests/pos tests/neg tests/run tests/disabled tests/untried tests/pos-macros \
         tests/run-macros tests/neg-custom-args sbt-test library compiler \
         presentation-compiler scaladoc repl; do
  chunk=$(echo "$d" | tr '/' '_')
  mkdir -p "$BASE/$chunk"
  BB_DATA_DIR="$BASE/$chunk" setsid nohup node --max-old-space-size=8192 \
    bin/bb index "$SRC/$d" --concurrency 4 \
    > "$BASE/$chunk.log" 2>&1 &
  wait   # serialize: NEVER overlap chunks — that is what produced SQLITE_BUSY in P2
done

# remaining small dirs, one shared chunk (sums to ~434 files)
```

Accept per chunk: `✓ post-processing complete` with no `✗`, and
`bound / total relationships` well above 0.5 % **within that chunk**.

### The cost — state it before choosing this path

1. **Cross-directory edges are lost.** Resolution is scoped to one project DB. A `library/` symbol
   called from `tests/pos/` cannot bind because the two live in different stores. The scala corpus is
   *one* module; chunking converts 18,446 files of one graph into 14 disjoint graphs. This is strictly
   less correct than a single store, and it is why this is §6 and not §3.
2. **Everything is re-parsed.** This path does not reuse `.tmp-sc-fresh`'s 19,119 stored files — it
   re-reads all 18,446 and re-pays the ~45 min parse plus derived phases per chunk.
3. **Queries get harder.** `bb_health`, `bb_search` and the MCP tools take one project; a consumer must
   select a chunk explicitly. Aggregate counts must be summed by hand.
4. Total wall clock is *higher* than a single `--post`, not lower. It buys isolation from the stall,
   not speed.

**Therefore: chunking is a last resort, not the recovery.** The recovery is §3.

---

## 7. Rollback

`--post` only rewrites derived tables (`brain_relationship.target_symbol_id`, enrichment columns,
gravity, health, FTS, stats). It never touches `brain_file` / `brain_symbol`, so a bad post cannot cost
the 19,119 parsed files. To return to the pre-run state, re-run `--post` (idempotent) or accept the
store as-is; there is nothing to restore from backup.
