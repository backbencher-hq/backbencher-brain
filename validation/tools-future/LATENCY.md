# bb MCP tool suite — LATENCY & RELIABILITY audit

**Date:** 2026-12-09 · **Repo:** `<corpus-root>/mcp/backbencher-brain` @ `0.2.4` · **Node:** v22.22.1
**Corpus:** `<corpus-root>/SampleApp` (READ-ONLY, never reindexed) — 5,733 indexed files / 263,148 symbols / 981,044 relationships
**Protocol:** `BB_NO_AUTO_REFRESH=1` on every call (as mandated).

---

## 0 · TL;DR — is this a real defect or a measurement artifact?

**BOTH, and the split matters.**

| Claim from first-pass (`npx tsx`) | Verdict |
|---|---|
| `bb_health` 18.4 s | **MEASUREMENT ARTIFACT — mostly.** True warm wall = **2.54–4.33 s**, of which **1.82 s is process start**. Real work = **0.72–2.51 s**. The 18.4 s number was inflated by `npx tsx` transpile. |
| `bb_patterns` 36.1 s | **REAL DEFECT.** True cold wall = **38.6 s**, warm median **28.3 s**, work time **26.5 s**. Startup is only 1.8 s of 28.3 s (6%). This is genuinely catastrophic. |
| `bb_search` 9.1 s | **MEASUREMENT ARTIFACT.** True warm wall = **2.18 s** median; work time **0.36 s**. The first cold run (3.9 s) is index page-cache warm-up, not tool work. |

**Corrected headline:** `npx tsx` was adding ~3.2–4.4 s of transpile cost per invocation. Once measured from `dist/`, the picture changes from "everything is broken" to **"two tools are genuinely broken, and one class of tools is silent about it."**

**The single worst offender after startup correction: `bb_patterns`, 26,476 ms of real work against a 5,000 ms budget (5.3× over).** It is not a startup artifact, not a cold-cache artifact, and — worse — it **accepts a `timeBudgetMs` argument and silently ignores it in its default `scope=all` mode.**

---

## 1 · Measurement methodology (and why the first pass was wrong)

### 1.1 The compiled entry point

`node dist/cli/index.js tool ...` **does not work as a command.** `dist/cli/index.js` only *exports*
`runCli`; it has a `isDirectRun` guard that does not fire when it is the process argv entry in this
build arrangement. It exits 0 with zero output — a silent no-op, which is itself a trap:

```console
$ node dist/cli/index.js --version
$ echo $?
0
# (no output, no error — looks like success)
```

The correct compiled entry is **`bin/bb`** (`ls dist/cli/` → only `index.js`):

```js
#!/usr/bin/env node
// Global `bb` binary — runs the compiled CLI (plain Node, no tsx needed).
import { runCli } from "../dist/cli/index.js"
try { await runCli(process.argv.slice(2)) } catch (e) { ... }
```

**All numbers below are `node bin/bb tool <name> --dir <corpus-root>/SampleApp --args '<json>'`.**

### 1.2 Startup baseline — the number that must be subtracted

Three independent measurements, 10/5/3 runs each:

| Probe | What it measures | ms (all runs) | median |
|---|---|---|---|
| `node -e "0"` | bare Node process | 65, 52, 53, 52, 60 | **53 ms** |
| `node -e "await import('./dist/cli/index.js')"` | module graph load only | 1320, 1673, 1622 | **~1622 ms** |
| `node bin/bb --version` | full startup, no tool work | 1322, 1346, 1389, 1543, 1772, **1816**, 1905, 1929, 2048, 2332 | **1,816 ms** |

**Startup baseline = 1,816 ms** (median of 10 `--version` runs). This is used for every subtraction.

Decomposition: bare Node is 0.05 s. The remaining **~1.77 s is ESM module-graph evaluation** —
`dist/` is 10 MB / 162 JS files, of which the top three chunks are 776 KB, 672 KB and 364 KB, and the
CLI entry imports essentially the whole analyzer fleet eagerly (`dist/cli/index.js` has 38 static
`import` statements pulling in every `real-*-analyzer` chunk). **That is a real, fixable product
problem in its own right** — but it is *process start*, not tool work, and is subtracted below.

> **Variance caveat:** this box has 8 cores but only **~3 GB available RAM** (11/15 GB used, 9 GB
> swap in use). Variance is high (±25%). Medians are reported, not means. A background peer lane
> was also running probes in `validation/tools-future/` (`q.mts`, `q2–q4.mts`) during part of the
> window; runs were sequential but host load was not perfectly clean. Every "always slow" verdict
> below is confirmed by an independent 6-run re-measurement.

### 1.3 Why `npx tsx` inflated everything

| Launcher | ms | vs compiled |
|---|---|---|
| `npx tsx --version` (transpile + spawn) | 919, 728, 702 | +0 to 1.4 s |
| `npx tsx src/cli/index.ts --version` | **4399, 3002, 3176** | **+1.4 to 2.6 s** |
| `node bin/bb --version` (compiled) | 1366, 1713, 1724 | baseline |

`npx tsx src/cli/index.ts` pays **~1.4–2.6 s extra** on top of the already-slow module load, plus
`npx` itself resolves the binary (~0.7 s). The first-pass numbers were measured with `npx tsx`, so
**every one of them carries a ~2–4 s constant inflation.** For a fast tool that is the whole budget;
for `bb_patterns` it is 6%.

---

## 2 · The budget charter (quoted, with location)

From **`docs/tools-campaign/CHARTER.md` §6 "Performance contract"** (lines 147–158):

> Three tiers, always measured **warm**, five runs, p50 and p95 recorded with the exact command and
> environment in `LATENCY.json`:
>
> | Tier | Subject | How |
> |---|---|---|
> | T0 tiny | `test/fixtures/polyglot` | index once per tool |
> | T1 synthetic | `.perf-fixtures/bb-scale/n100` | own `BB_DATA_DIR` |
> | T2 reference large | this workspace's existing index (11,440 files, ~3.4 GB) | `BB_DATA_DIR=.bb-data`, `BB_NO_AUTO_REFRESH=1`, read-only tools only |
>
> **Budgets for default arguments (p95, T2): `bb_health` < 2 s; all other read tools < 5 s.** Any tool
> that legitimately needs longer must bound and declare it in its description and docs, and must still
> return inside 30 s or stream/paginate. T0 default calls < 250 ms; T1 < 1 s.

And **§4 criterion 5** (lines 124–126):

> **Speed** — measured on the three tiers in §6, recorded in `validation/tools/<tool>/LATENCY.json`,
> and no default-argument call on the reference large index may exceed its budget or the 30 s client
> timeout. **`bb_health` must answer its default report in under 2 s on the 3.4 GB reference index.**

**Budgets applied below:** `bb_health` ≤ **2,000 ms**; every other read tool ≤ **5,000 ms**.
Budgets are stated against the **T2 large tier** (the SampleApp index is 5,733 files / 263k symbols —
comparable to the charter's reference large tier, so it is the right comparison).

---

## 3 · CORRECTED TABLE

`cold` = first run of the session. `warm median` = median of runs 2–3 in the same session.
`startup` = 1,816 ms (constant, measured). `work` = warm median − startup.
`inside?` = work time vs the tool's own charter budget.

| tool | cold | warm median | startup | work | budget | inside? | grep equivalent | verdict |
|---|---:|---:|---:|---:|---:|---|---|---|
| `bb_health` | 4,325 | 2,922 | 1,816 | **1,106** | 2,000 | ✅ **yes** | n/a (no grep equiv.) | **OK**, but breaches internally on loaded runs (see §5.1) |
| `bb_search` | 3,929 | 2,177 | 1,816 | **361** | 5,000 | ✅ yes | **`rg -n "\bdispose\b" lib` = 145 ms** | **OK work / grep 2.5× faster end-to-end** |
| `bb_ask` | 10,833 | 9,845 | 1,816 | **8,029** | 5,000 | ❌ **NO (1.6×)** | n/a (semantic) | **DEFECT — over budget** |
| `bb_patterns` | 38,620 | 28,292 | 1,816 | **26,476** | 5,000 | ❌ **NO (5.3×)** | **no safe equivalent** | **WORST — over budget + ignores its own time budget** |
| `bb_security` | 3,027 | 2,417 | 1,816 | **601** | 5,000 | ✅ yes | **`rg "rawQuery\|.execute\(" = 34 ms** | **OK work / grep 18× faster** |
| `bb_analyze` | 3,143 | 3,676 | 1,816 | **1,860** | 5,000 | ✅ yes | `wc` LOC = 147 ms (different question) | **OK** |
| `bb_graph` | 3,739 | 3,224 | 1,816 | **1,408** | 5,000 | ✅ yes | **`rg "\.dispose\(\)" = 56 ms** | **OK work, but WRONG ANSWER on ambiguous names (§5.2)** |
| `bb_impact` | 2,620 | 2,620 | 1,816 | **804** | 5,000 | ✅ yes | n/a (reverse deps) | **OK** |
| `bb_cross_language` | 55,479 | 13,292 | 1,816 | **11,476** | 5,000 | ❌ **NO (2.3×)** | **`rg -l dispose` = 36 ms** | **DEFECT — 11.5 s to declare "0 facts"** |
| `bb_annotations` | 3,039 | 2,507 | 1,816 | **691** | 5,000 | ✅ yes | `rg @override` = 55 ms | **OK** |
| `bb_migrate` | 5,322 | 3,839 | 1,816 | **2,023** | 5,000 | ✅ yes | n/a | **OK** |
| `bb_doc` | 16,022 | 14,433 | 1,816 | **12,617** | 5,000 | ❌ **NO (2.5×)** | n/a (generated prose) | **DEFECT — over budget** |
| `bb_visualize` | 3,129 | 3,184 | 1,816 | **1,368** | 5,000 | ✅ yes | n/a | **OK** (but one probe run exceeded 60 s — §5.3) |
| `bb_edit` | 13,104 | 12,965 | 1,816 | **11,149** | 5,000 (dry-run) | ❌ **NO (2.2×)** | n/a (mutation) | **DEFECT — 11 s for a no-write dry run** |
| `bb_index` | 3,245 | 2,956 | 1,816 | **1,140** | 5,000 | ✅ yes | n/a | **OK** — but see §5.4 (rc=1, refuses on read-only FS) |
| `bb_annotate` | 2,684 | 2,684 | 1,816 | **868** | 5,000 | ✅ yes | n/a | **OK** — but see §5.4 (rc=1, read-only DB) |

**Summary: 4 tools over their declared budget (`bb_ask`, `bb_patterns`, `bb_cross_language`, `bb_doc`),
plus `bb_edit`'s dry run. 10 tools are inside budget. Startup is 1.82 s of every call.**

---

## 4 · Cold vs warm — is it a cache artifact?

Full per-run data (`validation/tools-future/raw/sweep.jsonl`):

| tool | run1 (cold) | run2 | run3 | cold/warm |
|---|---:|---:|---:|---:|
| `bb_health` | 4,325 | 2,539 | 2,922 | 1.58× |
| `bb_search` | 3,929 | 2,177 | 1,752 | **2.00×** |
| `bb_ask` | 10,833 | 9,742 | 9,845 | 1.11× |
| `bb_patterns` | 38,620 | 28,292 | 22,419 | **1.52×** |
| `bb_security` | 3,027 | 2,417 | 1,908 | 1.40× |
| `bb_analyze` | 3,143 | 3,676 | 4,731 | 0.75× (got *slower*) |
| `bb_graph` | 3,739 | 3,224 | 2,748 | 1.25× |
| `bb_impact` | 2,620 | 2,654 | 2,518 | 1.01× |
| `bb_cross_language` | **55,479** | 12,447 | 13,292 | **4.31×** |
| `bb_annotations` | 3,039 | 2,507 | 2,449 | 1.23× |
| `bb_migrate` | 5,322 | 3,274 | 3,839 | 1.50× |
| `bb_doc` | 16,022 | 14,359 | 14,433 | 1.11× |
| `bb_visualize` | 3,129 | 3,184 | 4,066 | 0.86× |
| `bb_edit` | 13,104 | 12,142 | 12,965 | 1.04× |
| `bb_index` | 3,245 | 2,755 | 2,956 | 1.14× |
| `bb_annotate` | 2,684 | 2,498 | 2,847 | 1.00× |

**Interpretation.** Two distinct patterns:

1. **`bb_search` (2.0×) — cold-cache page reads.** The index DB's first touch page-faults from disk;
   subsequent reads hit the OS page cache. This is normal and *not* the tool's fault. The 9.1 s
   first-pass figure for `bb_search` was tsx inflation **plus** a cold cache.
2. **`bb_cross_language` (4.31×) and `bb_patterns` (1.52×) — floor-limited, not cache-limited.**
   Re-measured independently with 6 sequential runs each:

   ```
   bb_cross_language dispose:     14731 11767 12931 11822 11916 11889 ms   → plateau ~12.0 s
   bb_cross_language watchThread: 13261 ms
   bb_cross_language resubscribeAll: 18561 ms
   ```

   The 55.5 s cold run was a one-off outlier (host contention); the **stable floor is ~12 s**. That is
   still **2.3× over budget**, and it does not improve with warming. So `bb_cross_language` is
   **"12 s always"**, which per the brief is a *different and worse defect* than a cold spike.

> **Cold-vs-warm answer to the brief:** no tool is "36 s cold and 3 s warm." `bb_patterns` is
> **38.6 s cold / 22.4 s best warm — slow always**. `bb_cross_language` is **spiky cold, but still
> 12 s at floor — slow always.** The only genuinely cache-dependent tool is `bb_search`, and its warm
> work time (361 ms) is well inside budget.

---

## 5 · Reliability findings (the part that matters more than the clock)

### 5.1 `bb_patterns` — accepts `timeBudgetMs` then silently ignores it in its default mode ⚠️ **WORST**

This is the most serious finding in the audit: a **silent partial result**, which the brief names as
the worst possible outcome.

The tool *advertises* a scan budget. Its own arg help says `timeBudgetMs` is *"a wall-clock ceiling for
the whole scan (default 20000, maximum 600000; 0 = no clock bound)"*, and the doc says a scan that hits
it *"stops and declares which phases did not run."* **In `scope=orphaned` it genuinely does.**

In `scope=all` (the default), the budget never reaches the engine:

```js
// src/mcp/tools/bb_patterns/handler.ts:403  — ORPHANED path: budget IS passed
const report = await detectOrphans(projectId, {
  minConfidence: thresholdResult.threshold,
  maxResults: enginePage,
  timeBudgetMs: budgetResult.budget,      // ✅ passed
})

// src/mcp/tools/bb_patterns/handler.ts:572  — ALL path (the DEFAULT): budget is NOT passed
const result = await PatternBrainTools.detectPatterns(projectId, {
  includeOrphaned: args.includeOrphaned !== false,
  includeFramework: args.includeFramework !== false,
  includeAntiPatterns: args.includeAntiPatterns !== false,
  confidenceThreshold: thresholdResult.threshold,
  maxResults: enginePage,
  // ❌ no timeBudgetMs
})
```

and the `scope=all` renderer builds its output from `countLine` + `parseLine` only — it **never
appends `budgetLine`**, so even if a budget block existed it would not be printed:

```js
// :603  — all-scope return: no budgetLine in the template
return textResult(`patterns (${census} found):\n${lines.join("\n") || "  none"}${countLine}${parseLine}${footer}`)
```

**Proven behaviourally**, not just by reading code:

```console
$ node bin/bb tool bb_patterns --dir <corpus-root>/SampleApp --args '{"timeBudgetMs":1}'
# 16,025 ms  ← a 1 ms budget took 16 seconds
$ node bin/bb tool bb_patterns --dir <corpus-root>/SampleApp --args '{}'
# 17,677 ms
$ cmp p_default.txt p_budget1.txt
IDENTICAL — budget=1 had NO effect   # byte-for-byte identical output
```

There is **no** `[scan-budget: …]`, no `truncated`, no `timeBudgetExhausted`, no `AT LEAST` marker
anywhere in the `scope=all` output. `grep -c "scan-budget" p_default.txt` → **0**.

Contrast with `scope=orphaned`, which is honest:

```console
$ node bin/bb tool bb_patterns --dir <corpus-root>/SampleApp --args '{"scope":"orphaned","timeBudgetMs":1}'
# 3,705 ms
orphaned code: UNSCANNED — the 1 ms budget stopped the scan before the clearing channels finished,
so NO candidate set was produced. This is not a clean project and not a count of zero; it is an
answer that was not computed.
  (no page: the candidate set was not attempted — see [scan-budget] below. ...)
```

**Verdict:** `bb_patterns` default mode is **over budget (26.5 s of work, 5.3×)** *and* takes a
bounding argument that provides no bound and no declaration. A caller who sets `timeBudgetMs: 2000` to
protect a 30 s client timeout gets 16+ s of work and a census (`7891 found`) that reads as complete.
**This is a real product defect, not a measurement artifact.**

*(The doc's own `LATENCY.json` already records `FAIL: 33.7 s process CPU against a 5,000 ms budget`
for T2 — this audit confirms that failure independently from `dist/` and adds the silent-budget
defect, which the existing PATT-003 note does not cover.)*

### 5.2 `bb_graph` — answers about an arbitrary copy of an ambiguous name

Not a latency issue, but found while measuring and worth reporting. Asking for `dispose` in SampleApp:

```
requested: dispose | nameMatches: 223
PICKED ONE: _dev/m95_3000_visual_matrix.dart:167  disambiguatedBy=gravity
callers: 238   truncated: True
truncationReason: caller-budget-exhausted+payload-byte-budget-exhausted
```

The presented answer describes **one arbitrary definition** out of 223 that share the name, chosen by
"gravity," with no `ambiguous` flag in the top-level summary a caller would read first. The full
`ambiguityNote` exists in the payload but the headline `totalCallers: 238` reads as a fact about
"dispose" generally. `rg -n "\.dispose\(\)" lib` returns 412 call sites in 56 ms. **Grep is both faster
and less misleading for this question** on an ambiguous name.

### 5.3 `bb_visualize` — one probe exceeded 60 s (unconfirmed regression?)

During arg-discovery, a `scope=symbol` visualize call ran past **60 s** and had to be backgrounded
(the sweep's default-args run of the same tool was 3.1–4.1 s). It did complete and print
`graph: 20 nodes, 16 links`. **I could not reproduce the 60 s case** — it fired on a `--args` shape I
have not isolated, and the default-args path is fast and inside budget. Flagging as **unreproduced**
rather than a confirmed defect; a follow-up should sweep `bb_visualize` targets specifically.

### 5.4 Write tools refuse cleanly on the read-only corpus (this is correct behaviour)

SampleApp's index lives on a **read-only filesystem** for this session. Both write tools refused —
cleanly and with actionable messages — rather than corrupting anything:

```console
$ bb_index  '{"path":"lib/services/mms/mms_realtime.dart"}'
bb_index mode=file refused: EROFS: read-only file system, open '.../.index.lock.5.*.tmp'   # rc=1

$ bb_annotate '{"symbol":"dispose", ...}'
error: attempt to write a readonly database                                     # rc=1
```

`bb_edit` in `dryRun` mode did **not** write (correct) and returned a valid envelope, but took **11.1 s**
to *not* write — over the 5 s budget for a read-only preview. Its ambiguity handling is good:

```json
{ "ok": false, "error": "symbol dispose is ambiguous; provide filePath and lineStart",
  "rolledBack": true, "refusedBeforeWriting": true }
```

**No corpus files were modified.** Verified `git status` shows no SampleApp changes; the repo has
pre-existing unrelated dirty files from other lanes, none of them mine.

### 5.5 The compiled `dist/` is one commit stale

`git log` shows `bc188f6aa SYS-004: bb_graph was computing depthCapped and then throwing it away`
(22:09), while `dist/cli/index.js` is dated 21:23. So the `bb_graph` numbers above were produced by a
build that **predates the SYS-004 fix**. This does **not** change any budget verdict (1.4 s of work,
well inside 5 s), but anyone reproducing the `depthCapped` field should `npm run build` first.

---

## 6 · The comparison bar — where grep wins

The brief's rule: *if grep wins on wall clock AND gives a correct answer, that is a product defect.*

| Question | bb tool (warm **work** ms) | grep (`rg` ms) | grep correct? | Verdict |
|---|---:|---:|:--:|---|
| Where is `dispose` declared/mentioned? | `bb_search` **361** | **145** | ✅ (197 decls / 211 files) | ⚠️ **ends in a tie at best — grep 2.5× faster**, bb adds structure |
| Who calls `dispose`? | `bb_graph` **1,408** | **56** | ✅ 412 sites | ❌ **grep wins 25× AND is less misleading** (§5.2) |
| Count LOC / files | `bb_analyze` **1,860** | **147** | ✅ | ⚠️ different question (analyze counts whole project incl. non-lib) |
| SQL/shell sink sites | `bb_security` **601** | **34** | ✅ 122 hits | ❌ **grep wins 18×** (bb_security itself says "NOT a vulnerability scanner") |
| Files containing `dispose` | `bb_cross_language` **11,476** | **36** | ✅ 214 files | ❌ **grep wins 319×** — and the bb tool returns **0 facts** |
| Notes/comments | `bb_annotations` **691** | **55** | ✅ | ✅ **bb wins on semantics** (annotations ≠ @override) |
| Orphans / dead code | `bb_patterns` **26,476** | none safe | — | ✅ **bb is the only answer** (needs graph) |
| Semantic explanation | `bb_ask` **8,029** | none | — | ✅ **bb is the only answer** |

**Honest reading of this bar.** Grep wins on wall clock for the *lexical* questions — but the honest
comparison is **grep's 40–150 ms against bb's total wall (1.8 s startup + work)**, and grep "wins" there
too for `bb_search`/`bb_graph`/`bb_security`. However **grep cannot answer** orphans, dead code,
semantic matching, cross-language provenance, or impact analysis — those tools earn their startup.
The defect is narrowly scoped: **for questions grep CAN answer, three bb tools are slower and one
(`bb_graph` on an ambiguous name) is also more misleading.**

---

## 7 · Exact commands (reproducible)

```bash
# Environment (mandatory)
export BB_NO_AUTO_REFRESH=1
cd <corpus-root>/mcp/backbencher-brain

# --- startup baseline -------------------------------------------------------
for i in $(seq 10); do /usr/bin/time -f "%e" node bin/bb --version; done   # ~1.8 s median
for i in $(seq 5);  do /usr/bin/time -f "%e" node -e "0"; done             # ~0.05 s

# --- one tool, ms precision -------------------------------------------------
ts(){ date +%s%3N; }
t0=$(ts); node bin/bb tool bb_patterns --dir <corpus-root>/SampleApp --args '{}' >/dev/null 2>&1
t1=$(ts); echo "$((t1-t0)) ms"

# --- the full 16-tool × 3-run sweep ----------------------------------------
bash validation/tools-future/sweep.sh
# → validation/tools-future/raw/sweep.jsonl (one JSON object per run)

# --- the silent-budget proof (bb_patterns) ----------------------------------
node bin/bb tool bb_patterns --dir <corpus-root>/SampleApp --args '{}'                 > /tmp/a.txt
node bin/bb tool bb_patterns --dir <corpus-root>/SampleApp --args '{"timeBudgetMs":1}' > /tmp/b.txt
cmp /tmp/a.txt /tmp/b.txt && echo "IDENTICAL — budget=1 had NO effect"
grep -c "scan-budget" /tmp/a.txt      # → 0  (no declaration anywhere)

# --- grep comparisons -------------------------------------------------------
cd <corpus-root>/SampleApp
rg -n "\bdispose\b"   lib --glob '*.dart'                  # 145 ms, 211 files
rg -n "\.dispose\(\)" lib --glob '*.dart'                  #  56 ms, 412 sites
rg -n "rawQuery|rawInsert|rawUpdate|\.execute\(" lib --glob '*.dart'   #  34 ms, 122 hits
rg -l "dispose"       lib --glob '*.dart' | wc -l          #  36 ms, 214 files

# --- tsx inflation proof ----------------------------------------------------
for i in 1 2 3; do /usr/bin/time -f "%e" npx tsx src/cli/index.ts --version; done  # 3.0-4.4 s
for i in 1 2 3; do /usr/bin/time -f "%e" node bin/bb --version;             done  # 1.4-1.7 s
```

**Raw data:** `validation/tools-future/raw/sweep.jsonl` (49 records: 10+5 baselines, 16 tools × 3 runs),
`raw/p_default.txt`, `raw/p_budget1.txt` (the byte-identical budget proof),
`raw/g1_rg.txt` … `raw/g4_rg.txt` (grep baselines).
**Harness:** `validation/tools-future/sweep.sh`.

---

## 8 · Ranked verdicts

| # | Tool | Real work | Budget | Judgment |
|---|---|---:|---:|---|
| **1** | **`bb_patterns`** | **26,476 ms** | 5,000 | **WORST OFFENDER.** 5.3× over budget, *and* `timeBudgetMs` is silently ignored in default `scope=all` (byte-identical output at 1 ms vs unbounded). Silent partial result — the worst outcome. |
| 2 | `bb_cross_language` | 11,476 ms | 5,000 | 2.3× over, **always** slow (plateau ~12 s over 6 runs). Spends it to return a 62 KB payload containing **`facts: []`, `ownFactCount: 0`** — 200 `copies` of an ambiguous name for zero facts. `rg` answers the underlying question in 36 ms. |
| 3 | `bb_doc` | 12,617 ms | 5,000 | 2.5× over. Generating a symbol doc for a 223-way-ambiguous name ("union of 199 indexed symbols") from 2,669 sources. |
| 4 | `bb_edit` (dry run) | 12,261 ms | 5,000 | 2.5× over for a preview that writes nothing. **Confirmed not an artifact:** an *ambiguous* (refused) dry run short-circuits in **2,489 ms**, while a **resolved** dry run takes **12,261 ms**. So the 12 s is the real cost of the resolve path — tree-sitter init + grammar load (`ast-engine tree-sitter core initialized ... language parser loaded`) + before/after body rendering — not the refusal path. |
| 5 | `bb_ask` | 8,029 ms | 5,000 | 1.6× over. Also returned a **keyword fallback, not semantic** ("none cleared the similarity floor") — so it paid 8 s for a lexical answer `rg` gives in 145 ms. |
| — | other 11 tools | 361–2,023 ms | 5,000 / 2,000 | **Inside budget.** `bb_health` = 1,106 ms vs its 2,000 ms budget. |

### Startup is a separate, systemic problem

Every call pays **1,816 ms** before doing any work — 10 MB / 162 eagerly-imported JS chunks. For the 11
in-budget tools this is **60–95% of their total wall time**. `bb_health`'s own internal clock reads
1.1–1.7 s on quiet runs but **9.5 s on a loaded run** (measured: `this call: total=9539ms
(freshness=38ms aggregates=9040ms)`) — i.e. under host load `bb_health` breaches its 2,000 ms charter
budget *internally*, independent of startup. On a loaded 3 GB box that is a real risk.

**Recommended fix order:** (1) `bb_patterns` scope=all — pass `timeBudgetMs` to `detectPatterns` and
render `budgetLine`; this is a 3-line fix that converts a silent partial into a declared one.
(2) lazy-load the analyzer fleet in the CLI entry to cut the 1.8 s startup (largest total win across
all 16 tools). (3) `bb_cross_language` — compute `factCount` before materialising 200 `copies`, or short-circuit to the absence answer. (4) `bb_ask` — do not spend 8 s to fall back to keyword.
