# erlang STORE EXECUTION — the exact commands that produce a valid store

Prepared by `erlang-exec`, 2026-12-14. **No `bb index` was run by this analysis** — the lead owns the
fleet lock (`.fleet-index.lock` holder at authoring time: `dart-post6`, since 20:42:22). Everything
below that is a *measurement* was taken; everything that is an *execution* is for the lead to run.

Repo: `<corpus-root>/mcp/backbencher-brain` · bb `0.2.4` · 15 GB RAM, 8 CPUs, **42 GB free** on
`/home`.

Why this document exists: erlang is the oldest unmet criterion-1 lane. The diagnosis is COMMITTED in
[`INDEXER-LARGE-CORPUS.md`](./INDEXER-LARGE-CORPUS.md) — `built 0 files` was rows **written then
erased** by a `--force` wipe racing a live run on a shared `BB_DATA_DIR`. This file is the runbook that
removes that failure class rather than working around it. It follows `scala/RECOVERY.md`: a **fresh
`BB_DATA_DIR`** so there is no huge store to wipe and no `--force` at all.

---

## 0. TWO CORRECTIONS TO THE COMMITTED DIAGNOSIS (both measured, both load-bearing)

### 0.1 `--no-embeddings` DOES NOT EXIST — the committed §5 command cannot run as written

`INDEXER-LARGE-CORPUS.md` §5 step 5 and its §6 evidence table prescribe
`./bin/bb index <corpus> --no-embeddings`. Measured:

```
$ node bin/bb index --no-embeddings /tmp
error: unknown option '--no-embeddings'
```

`src/cli/index.ts:1484-1512` declares no such option. The full option set is `--force`, `--no-setup`,
`--skip-post-processing`, `--post`, `--file`, `--changed`, `--resume`, `--import`, `--exclude`,
`--concurrency`, `--verbose`. **The kill switch is an environment variable:** `BB_EMBEDDING_DISABLED=1`
(`src/brain/semantic/embedding-config.ts:116-120`, read by `isEmbeddingDisabled` and layered into
`isEmbeddingConfigured` at `openai-embed.ts:39-44`).

Verified both directions in this checkout:

| env | `isEmbeddingConfigured(cfg)` |
|---|---|
| (unset) | **true** — `nvidia/nemotron-3.5-embed-8b` @ `https://integrate.api.nvidia.com/v1` |
| `BB_EMBEDDING_DISABLED=1` | **false** |

### 0.2 A FRESH `BB_DATA_DIR` DOES NOT DISABLE EMBEDDINGS — and that is exactly the failure that hides the loss

`~/.bb/config.json` holds remote NVIDIA embedding credentials
(`embedding_base_url` / `embedding_api_key` / `embedding_model`). `Config.get()`
(`src/config/config.ts:70-88`) merges **home config + data-dir config + cwd `bb.json` + `BB_CONFIG_FILE`**,
and the header comment at `:73-77` states the design intent explicitly: a `BB_DATA_DIR` override must
NOT hide credentials configured in `~/.bb`.

Consequence, proven above: with a brand-new empty `BB_DATA_DIR` and no kill switch, embeddings are
**still configured and will drain**. That is a second indexer's worth of write pressure inside the same
run — and §1(ii) of the diagnosis shows the 76.6 MB embedding drain **reusing the freed pages of the
wipe** is precisely what made the erasure invisible in the file size. A fresh data dir removes the
*wipe*; it does not remove the *drain*. **Both must be controlled: fresh dir AND
`BB_EMBEDDING_DISABLED=1`.**

Also confirmed on the host: `~/.bb/config.json` is real and non-empty, so this is not hypothetical.

---

## 1. RECOMMENDED FIRST CORPUS — `rebar3`, 303 eligible files, NOT `otp/lib`

**Do not index `otp/lib` first.** Index `rebar3` first. The reason is not caution, it is that a small
store that completes is the only thing that can *prove the pipeline still works* before the lane spends
25+ minutes on a corpus that has already died twice.

Measured with `discoverIndexableFiles` — the indexer's OWN eligible-set function
(`src/ast/parallel-indexer.ts:1104`), i.e. the same oracle the acceptance gate uses:

| corpus | `.erl` on disk | `.hrl` | **eligible (oracle)** | project id (`sha1(realpath)`) |
|---|---|---|---|---|
| `rebar3` | **261** | 8 | **303** | `f542cf36820e749046766ff9bede22e70d5990e7` |
| `otp/lib` | 3,639 | 260 | **5,102** | `9c50e6a99801be6ced751e7bec253d57fcb9a38b` |

Note `303 ≠ 261`: the other 42 files are non-`.erl` assets (`.json`, `.md`, `.app.src`, shell) the
indexer also walks. A gate that compared the store against `find -name '*.erl'` **would REFUSE a
perfectly good store** — which is why the harness takes its corpus from `discoverIndexableFiles` and
only *prints* the `.erl`/`.hrl` split beside it.

**Why `rebar3` first:**

1. **It is a real store, not a fixture.** 261 `.erl` modules exercising records, `-define`s, behaviours,
   `.app.src`, and `?MODULE`-class macro uses — the exact analyzer surface the preprocessor claim
   concerns. It is the head of the same failure funnel, at 6 % of the file count.
2. **It finishes in minutes, so a failure is diagnosable.** If `rebar3` also reports `built 0`, the
   cause is NOT scale and NOT the wipe — that would falsify the "large corpora only" framing before the
   lane spends another 25 minutes. A green `rebar3` store conversely proves dist, discovery, parse,
   store and the derived phases all work *today*, which is the only trustworthy baseline after a
   `dist`-rebuild incident.
3. **It costs one project id, not the quota.** `rebar3` and `otp/lib` are separate projects
   (`f542cf36…` vs `9c50e6a9…`), so a completed `rebar3` store is not discarded when `otp/lib` runs.
4. **`otp/lib` at 5,102 files is the goal, but it is the SECOND step.** The acceptance target for it is
   in §4; nothing about running it second weakens that.

---

## 2. PREFLIGHT — all five must pass, or step 3 is wasted

```bash
cd <corpus-root>/mcp/backbencher-brain

# (a) dist is coherent. A rebuild under a live process is what zeroed six derived phases.
test -f dist/cli/index.js && node bin/bb --version          # expect: 0.2.4
node -e "require('./dist/ast/project-registry.js'); console.log('dist loads')"

# (b) NOBODY ELSE IS INDEXING. This is the whole disease. The lock is repo-wide, not per-project.
script/index-lock.sh status                                  # expect: not held (or held by YOU)
cat .fleet-index.lock/holder .fleet-index.lock/since 2>/dev/null

# (c) the corpus exists and the oracle agrees with your expectation
test -d <corpus-root>/bb_tests/repositories/rebar3 && echo "corpus present"

# (d) headroom — an indexer writing a 5k-file store needs GBs, not MBs
df -h . | tail -1                                            # authoring time: 42 GB free

# (e) confirm the embedding kill switch is honoured BEFORE the long run
grep -n "BB_EMBEDDING_DISABLED" src/brain/semantic/embedding-config.ts | head -2
```

**Do not rebuild `dist/` at any point between (a) and the end of step 3.** Every
`ERR_MODULE_NOT_FOUND` in `.tmp-erlang.log` was a live process reading hashed chunk names that a
rebuild had already replaced.

---

## 3. RUN — fresh data dir, kill switch on, raised heap, detached

Run the small corpus first. Both commands are the *same shape*; only the corpus and data dir differ.

### 3.1 Step 3a — `rebar3` (the proof; expect minutes)

```bash
cd <corpus-root>/mcp/backbencher-brain

# ONE lane at a time. Hold the fleet lock so nothing else in the fleet can start.
script/index-lock.sh acquire erlang-store-rebar3

BB_DATA_DIR="$PWD/.tmp-store-rebar3-$(date +%Y%m%d-%H%M%S)"
export BB_DATA_DIR
mkdir -p "$BB_DATA_DIR"

# BOTH are mandatory:
#   BB_DATA_DIR           — a FRESH store, so there is no --force, no in-place wipe, no VACUUM over GBs
#   BB_EMBEDDING_DISABLED — the real kill switch (there is no --no-embeddings flag). Without it the
#                           remote NVIDIA drain runs and reuses freed pages, masking any erasure.
export BB_EMBEDDING_DISABLED=1
export NODE_OPTIONS="--max-old-space-size=12288"

# The corpus ARGUMENT is mandatory too: cmdIndex derives the project from the argument
# (src/cli/index.ts:79, `getProjectId(abs)`), NOT from BB_DATA_DIR. BB_DATA_DIR only says WHERE the
# store lives. Passing neither would index the cwd — this repo — into the lane's data dir.
setsid nohup nice -n 10 ./bin/bb index <corpus-root>/bb_tests/repositories/rebar3 \
  > .tmp-store-rebar3.log 2>&1 &
echo $! > .tmp-store-rebar3.pid

# setsid + nohup: an interrupted session must not SIGTERM a half-finished index.
# That is what left the scala store partial at 17:19:48.
echo "pid $(cat .tmp-store-rebar3.pid) → $BB_DATA_DIR"
```

Watch it without holding the terminal:

```bash
tail -f .tmp-store-rebar3.log
ps -o pid,etime,rss,cmd -p "$(cat .tmp-store-rebar3.pid)"
```

### 3.2 Step 3b — `otp/lib` (the goal; expect tens of minutes)

**Only after 3a's gate PASSES.** Identical shape, different corpus and dir:

```bash
cd <corpus-root>/mcp/backbencher-brain

BB_DATA_DIR="$PWD/.tmp-store-otplib-$(date +%Y%m%d-%H%M%S)"
export BB_DATA_DIR
mkdir -p "$BB_DATA_DIR"
export BB_EMBEDDING_DISABLED=1
export NODE_OPTIONS="--max-old-space-size=12288"

setsid nohup nice -n 10 ./bin/bb index <corpus-root>/bb_tests/repositories/otp/lib \
  > .tmp-store-otplib.log 2>&1 &
echo $! > .tmp-store-otplib.pid
```

> The two runs are **serialized on purpose.** Do not start 3b while 3a's process is alive — even with
> separate `BB_DATA_DIR`s they share `dist/` and the host's 15 GB / 8 CPUs, and the diagnosis records
> `loadAverage1m` 12.08–13.6 with `parentStalledMs: 502036` in exactly that condition. Release the
> lock between them, or hold it across both — never overlap.

### 3.3 Derived half — only if the file/symbol counts are already non-zero

`--post` re-runs the 10 derived phases without re-parsing. It is the narrowest door that exists (no
per-phase CLI flag: `resolveRelationships` is not exported). Run it **alone**, after the store gate
passes, with the same three env vars:

```bash
cd <corpus-root>/mcp/backbencher-brain
BB_DATA_DIR="<the SAME dir from 3a/3b>" BB_EMBEDDING_DISABLED=1 \
  NODE_OPTIONS="--max-old-space-size=12288" \
  setsid nohup nice -n 10 ./bin/bb index --post \
  <the SAME corpus argument> > .tmp-store-post.log 2>&1 &
```

If `--post` hits `SQLITE_BUSY`, another writer is live — that is a lock failure, not a resolution
failure (scala's P2 established this; see `scala/RECOVERY.md` §1).

---

## 4. ACCEPTANCE — the gate is the STORE, never the exit code

`built N files` is a read-back of the store (`src/cli/index.ts:563-565`), so the summary table is not
independent evidence. The gate is [`verify-store-completeness.ts`](./verify-store-completeness.ts):

```bash
cd <corpus-root>/mcp/backbencher-brain

DB=$(ls -d "$BB_DATA_DIR"/projects/*/brain.db | head -1)
echo "store: $DB"

# The oracle half: brain_file is compared against the indexer's OWN eligible set.
npx tsx validation/second-lanes/erlang/verify-store-completeness.ts "$DB" \
  --root <corpus-root>/bb_tests/repositories/rebar3
```

For `otp/lib`, the same command with `--root <corpus-root>/bb_tests/repositories/otp/lib`, or the
cheap form once the count is known: `--expect-files 5102`.

Exit **0** = all six checks pass. Exit **1** = one or more **named** reasons. Exit 2 = bad usage.

### 4.1 Expected numbers

| measure | `rebar3` (FIRST) | `otp/lib` (goal) |
|---|---|---|
| corpus (oracle) | **303** eligible · 261 `.erl` + 8 `.hrl` | **5,102** eligible · 3,639 `.erl` + 260 `.hrl` |
| `brain_file` | **303** (±25) | **5,102** (±25) |
| `brain_symbol` | > 0 (order: thousands) | > 0 |
| `brain_relationship` | > 0 | > 0 |
| `brain_import` | > 0 | **> 7,900** (7,963 were read by the import lane at 22:22:08 before the erase) |
| dangling embeddings | **0** — and 0 total, because embeddings are off | 0 |
| `PRAGMA quick_check` | `ok` | `ok` |

**The 12,397 builtin-macro claim** (from `docs/analyzers/erlang.md:335`) is an **analyzer** number, not
a store-completeness number, and it must not be confused with one:

> Full `otp/lib`, **3,899 files**: 125,716 macro-use rows · **12,397 builtin rows changed class** ·
> 42,431 locally-defined rows, **0** over-claimed.

So on the completed `otp/lib` store: `brain_relationship` should hold **≈125,716** macro-use rows, of
which **≈12,397** carry `isExternalTarget = 1` with `externalReason = 'erlang-preprocessor-builtin'`,
and **0** of the **≈42,431** locally-`-define`d rows may be claimed external.

**COLUMN NAMES, MEASURED NOT ASSUMED.** There is no `external_reason` column. Measured columns of
`brain_relationship` (`PRAGMA table_info` on an existing store): `id, project_id, source_symbol_id,
target_symbol_id, source_external, target_external, relationship_type, confidence, context,
line_number, is_cross_language, bridge_mechanism, is_cross_file, metadata, time_created, time_updated`.
Both claims ride **`metadata`** as JSON (`real-erlang-analyzer.ts:2145-2149` stamps `isExternalTarget`
and `externalReason` into the metadata object; the promoted column is `target_external`). Both queries
below were shape-tested against a populated store in this session:

```bash
# macro-use rows (the denominator the 12,397 is a fraction of)
sqlite3 "$DB" "SELECT COUNT(*) FROM brain_relationship WHERE context='macro use';"

# the claim itself — 12,397 expected on a complete otp/lib store, 0 before the fix
sqlite3 "$DB" "SELECT COUNT(*) FROM brain_relationship
               WHERE json_extract(metadata,'\$.externalReason')='erlang-preprocessor-builtin';"

# the falsifier's population: locally -define'd macro uses must NOT be claimed
sqlite3 "$DB" "SELECT COUNT(*) FROM brain_relationship
               WHERE context='macro use' AND json_extract(metadata,'\$.isExternalTarget')=1;"
```

> The third query counts **all** claimed macro uses and must reconcile with the second — if it is
> larger, something is claiming macros it did not define, which is the exact over-claim the control
> exists to catch.

The behavioural verifier — which is the one that can actually FAIL if the stamp is reverted — is:

```bash
npx tsx validation/second-lanes/erlang/verify-preprocessor.ts \
  <corpus-root>/bb_tests/repositories/otp/lib 100
# expect: 100 files · 356 macro-use rows · 54 builtin rows all isExternalTarget ·
#         279 locally-defined uses, 0 claimed external
```

### 4.2 The gate was PROVEN to refuse (not just to pass)

A gate that has only ever been seen to pass is not a gate. Four fixtures, run in this session:

| fixture | verdict | exit | named reason(s) |
|---|---|---|---|
| 0-byte sqlite file | **FAIL** | **1** | `STORE_DB_EMPTY_FILE` |
| schema present, every table empty | **FAIL** | **1** | `FILE_COUNT_ZERO`, `SYMBOL_COUNT_ZERO`, `RELATIONSHIP_COUNT_ZERO`, `IMPORT_COUNT_ZERO`, `FILE_COUNT_MISMATCH` |
| populated store + **1 dangling embedding** | **FAIL** | **1** | `DANGLING_EMBEDDINGS` |
| populated, consistent store (control) | PASS | 0 | — |

The empty-table run is the important one: it reproduces **exactly** the erlang incident (all four tables
zero, structure intact). The dangling-embedding run reproduces the *signature* that proved the rows had
once been written — it cannot fire on an empty store, so it was tested against a populated one.

---

## 5. IF THE GATE FAILS — what each reason means, and what NOT to do

| reason | meaning | action |
|---|---|---|
| `STORE_DB_EMPTY_FILE` / `STORE_DB_MISSING` | the run never created a store in that `BB_DATA_DIR` | check the **corpus argument** — `cmdIndex` derives the project from it, so a wrong argument writes a different project id |
| `FILE_COUNT_ZERO` | discovery found nothing, or the wipe won again | check `BB_DATA_DIR` was actually fresh; check nothing else held the lock |
| `FILE_COUNT_MISMATCH` | store is partial | compare against the oracle's 303 / 5,102; a large negative delta is an interrupted run, not a tolerance issue |
| `SYMBOL_COUNT_ZERO` (files non-zero) | **the failure has MOVED** — from the wipe into the analyzer/`keepSymbol` path | **KEEP THE STORE** for inspection; do not re-run over it |
| `RELATIONSHIP_COUNT_ZERO` | the derived phase did not run | run `--post` alone (step 3.3) |
| `IMPORT_COUNT_ZERO` | the import lane's rows were erased | this is the clearest "written then erased" tell — check for a concurrent indexer |
| `DANGLING_EMBEDDINGS` | vectors reference symbols that no longer exist | the erlang incident's exact signature — a wipe raced a live run |
| `QUICK_CHECK_FAILED` | **the sqlite file itself is damaged** | stop; do not build on it; re-run into another fresh dir |

**Never delete or overwrite a store that failed the gate.** The whole diagnosis of the original
incident was reconstructable *only* because the broken store was kept: the surviving 4,676 vectors and
`dbstat`'s page accounting are what proved the rows had existed. A wiped-on-retry store destroys the
evidence.

---

## 6. SUMMARY FOR THE LEAD

1. **First corpus: `rebar3` — 303 eligible / 261 `.erl`** (not `otp/lib`'s 5,102). It proves the
   pipeline in minutes and its store is a separate project id, so nothing is thrown away.
2. **`--no-embeddings` does not exist**; use **`BB_EMBEDDING_DISABLED=1`**.
3. **A fresh `BB_DATA_DIR` alone is NOT enough** — `~/.bb/config.json` keeps the remote NVIDIA provider
   active regardless. Use the fresh dir **and** the kill switch.
4. Both the **env var** and the **corpus argument** are mandatory (`cmdIndex` derives the project from
   the argument).
5. Detach with **`setsid nohup`** so a dropped session cannot kill the index.
6. Accept on **`verify-store-completeness.ts`** (proven to refuse 3 ways), not on `built N files`.
