# objective-c — STORE RUNBOOK

**The lane is one command away from a store.** Criterion 1 is the only unmet criterion;
criteria 2 (corpus), 3 (census tool, proven by dry-run) and 4 (clang oracle) are met.

This document is the exact, pre-verified procedure. It was written by re-deriving every
number it quotes on 2026-12-14 — nothing here is copied from an earlier report.

---

## 0. What the lead runs (the one command)

```bash
cd <corpus-root>/mcp/backbencher-brain
script/index-lock.sh acquire objc-lane          # the fleet mutex, not optional
cd <corpus-root>/bb_tests/repositories/afnetworking
BB_DATA_DIR=<corpus-root>/bb_tests/.bb-objc \
NODE_OPTIONS=--max-old-space-size=12288 \
  <corpus-root>/mcp/backbencher-brain/bin/bb index \
    <corpus-root>/bb_tests/repositories/afnetworking
cd <corpus-root>/mcp/backbencher-brain
script/index-lock.sh release objc-lane
```

Notes that are decisions, not preferences:

- **`BB_DATA_DIR` is fresh** (`<corpus-root>/bb_tests/.bb-objc`). It must not exist
  before the run — `bb` creates `<BB_DATA_DIR>/projects/<sha1>/brain.db`. This keeps the
  lane's store out of `~/.bb` and away from every other lane's store. The store path is
  therefore **predictable in advance**:
  `<corpus-root>/bb_tests/.bb-objc/projects/51ea7a33867badeee4cc700e5215fec9c08a4bfa/brain.db`
  (`sha1(realpath of the project dir)` truncated to 40 hex — re-derived from
  `src/util/project-id.ts:37`, not guessed. The mechanism was then **validated against a
  store that already exists**: recomputing `sha1` of this repo's realpath yields
  `1d3d57103be91b8f9716d70199fe28a3f39245d9`, and `~/.bb/projects/<that id>/brain.db` is
  present on disk. So the predicted path is derived from a verified formula.)
- **`--no-embeddings` DOES NOT EXIST.** Verified against `bb index --help`: the flag set is
  `--force --no-setup --skip-post-processing --post --file --changed --resume --import
  --exclude --concurrency --verbose`. There is no embedding on/off switch on `index`.
  Embeddings are a separate, config-gated phase: with no embedding provider configured
  (the default in a fresh `BB_DATA_DIR`), no embedding work happens. Do **not** invent the
  flag; `--no-embeddings` would be rejected as an unknown option. If the first-run setup
  prompt is a concern (it is not, for a non-TTY pipe — `maybeRunEmbeddingSetup` never hangs
  off a TTY, `src/cli/index.ts:84-86`), append **`--no-setup`**.
- **`NODE_OPTIONS=--max-old-space-size=12288`** is included as instructed. The corpus is
  small (120 indexable files, 3.5 MB); the heap ceiling is headroom against the derived
  phases, not a measured requirement.
- **`--skip-post-processing` is deliberately NOT used.** It would leave relationships
  unresolved, which is precisely the population the census measures. The run must be a
  full index.
- `bb index` on this corpus is expected to take well under the lane's budget; no objective-c
  store has been built before, so this is the first run of the objective-c path against a
  real store.

---

## 1. Corpus: `afnetworking` (RECOMMENDED)

Re-derived file counts (`find -type f`, symlinks not followed):

| Corpus | commit | `.m` | `.h` | objc total | all files | size | oracle (60 files) |
|---|---|---|---|---|---|---|---|
| **`afnetworking`** | `d9f589c` | 49 | 31 | **80** | 240 | 3.5 MB | **154 claims / 83 resolved / 71 external / 0 unresolved** |
| `sdwebimage` | `c3ad5e1` | 104 | 96 | 200 | 400 | 45 MB | 668 / 517 / 136 / 0 unresolved (+15 unverifiable) |

**Recommendation: `afnetworking`.** Reasons, in order of weight:

1. **The oracle already covers it with a fully decided denominator.** Its afnetworking
   window is `154 = 83 + 71 + 0 + 0` — nothing unverifiable, nothing unresolved, so the
   wrong-rate denominator is the entire claim set. sdwebimage needs 15 claims parked as
   UNVERIFIABLE (no SDK on this box), which shrinks its decided denominator to 653/668 and
   means a sixth of a percent of its oracle surface cannot arbitrate anything.
2. **No symlinks.** `afnetworking` has 0 symlinks; `sdwebimage` has 65, including a
   `SDWebImage/include/SDWebImage/` directory of `.h` symlinks. Discovery does not follow
   symlinks, so sdwebimage's `.h` population is **96 on disk but 159 if followed** — a
   corpus whose size depends on how you count it is a poor first store. (Measured: the
   65-symlink inflation is exactly the difference.)
3. **10x smaller** (3.5 MB vs 45 MB), so the first run is fast and cheap to redo.

Expected routing for afnetworking, computed by running `detectLanguageFromPath` over the
discovery population with the real skip-list — **120 indexable files**:

```
objective-c 75 · json 25 · markdown 6 · c 5 · swift 4 · yaml 4 · ruby 1   (total 120)
```

Note `objective-c 75 ≠ 80`: the 5 `.h` that route to `c` are the umbrella/macro headers
below. This is expected and is the language-detection risk section's subject.

---

## 2. Language-detection risk: the `.h` header question

**Short answer: headers are routed by CONTENT, and the routing is right.
`detectLanguageFromPath("Foo.h")` with no content returns `c`; with content it sniffs.**
The census tool already handles this correctly.

### What the code actually does

`src/ast/language-detection.ts:410-439`: for `ext === "h"`, when content is supplied, it
strips comments and strings and then tests markers:

- `/@(?:interface|protocol|implementation)\s+[A-Za-z_]/` → `objective-c`
- C++ markers (namespace/template/class/`std::`/…) → `cpp`
- **else → `c`**

So an Objective-C header that *declares* a class routes to `objective-c`. A header that only
`#import`s other headers, or is pure macros, falls through to `c`.

### Does the store see content? YES — verified two ways

1. `pool-worker.ts:1896` builds `language: parsed.language || language`, where `parsed` is
   the analyzer's own result (`real-objective-c-analyzer.ts:1732` returns
   `language: "objective-c"`). So the analyzer's answer wins for any file it parsed.
2. **A real store confirms it.** Queried the flutter store's `brain_file` rows:
   `.h → objective-c 189, cpp 1268, c 182` and `.m → objective-c 133`. Headers are being
   content-routed in production, not blanket-filed under `c`.

A header routes to `c` when it carries no `@interface`/`@protocol`/`@implementation` and no
C++ marker. For headers that **declare ObjC classes** this never happens, and those keep
their imports — measured through the engine on the real corpus:

```
AFURLRequestSerialization.h   lang=objective-c  declared=4  emitted_imports=4
AFSecurityPolicy.h            lang=objective-c  declared=2  emitted_imports=2
AFURLSessionManager.h         lang=objective-c  declared=6  emitted_imports=6
```

### The exact headers that route to `c` in the recommended corpus (5 of 31)

```
AFNetworking/AFCompatibilityMacros.h          declared #import/#include =  0
AFNetworking/AFNetworking.h        (umbrella) declared =  9
Framework/AFNetworking.h           (umbrella) declared = 19
UIKit+AFNetworking/UIKit+AFNetworking.h (umbrella) declared = 10
Example/tvOS Example/AFNetworking tvOS Example-Bridging-Header.h declared = 1
```

**All five are `#import`-only files with zero declarations**, and this is where the routing
does cost something — found by measurement, not assumed:

- Under the `c` path, **`#import` directives emit nothing.** Isolated reproduction:
  a header containing `#include <stdio.h>` + `#include "local.h"` routes to `c` and emits
  `imports:1, part_of:1` (the quoted include resolves, the angle-bracket one does not);
  a header containing `#import <Foundation/Foundation.h>` + `#import "Foo.h"` routes to `c`
  and emits **`imports:0, rels:{}`**.
- So the umbrella headers' **39 declared `#import`s across the 5 files emit 0 rows**
  (`AFNetworking/AFNetworking.h` alone: 9 declared → 0 emitted, `syms=1`).
- Forcing the same umbrella bytes through the objective-c grammar recovers them:
  `lang=objective-c … imports=9, rels={imports:9, part_of:9, references:9}`. The analyzer
  can claim all 9; the router's `c` verdict is what drops them.

**Is this in the oracle's claim class?** No, and that is why it is a recorded limitation
rather than a blocker. The oracle adjudicates *published* `#import` targets; a target that
was never published is not an unresolved claim, it is an absent one. So the oracle's
`154 = 83 + 71 + 0 + 0` is unaffected — but the store will hold **silently fewer
`imports` rows than the corpus declares**, by roughly **39 edges** on `afnetworking`
(the 5 above). Anyone differencing declared-vs-stored headers should expect exactly this.
It is not a regression introduced by this lane's store; it is pre-existing router behaviour
on declaration-free headers, and this runbook records it so the first store's numbers are
not read as complete.

The five files are still indexed as files (with 1–9 symbols from the C path's macro/enum
handling), so `brain_file` counts them; only their `#import` edges are missing.

### Why the census tool is nonetheless immune

The census does **not** call `detectLanguageFromPath` on a reconstructed path. Its header
(`p1-census.ts:31-35`) records this explicitly: the clojure census recovered the path from
the relationship id and re-ran `detectLanguageFromPath`, which files headers under C — that
defect is *not* reproduced here. This tool looks the path up in `brain_file`, which holds
the router's own answer for that file. The store is the authority on what it indexed, and
the id is only a carrier. So the census and the store cannot disagree about a header.

The consequence for acceptance: the census measures the GAP population *of whatever the
store holds*. The 39 missing umbrella `#import` edges are not GAP rows (there is no row to
carry a `bindingPolicy`), so they neither inflate nor deflate the census. They are invisible
to it — which is precisely why they are written down here instead of being left to be
discovered later as a discrepancy.


One declared nuance, at `p1-census.ts:267`: the file-level filter is
`langPaths.has(p) || detectLanguageFromPath(p) === L` — store membership first, and the
content-less router only as a **fallback for a path the store does not hold at all**. Since
every file-level GAP row in a lane store comes from that store, the fallback is inert for
this corpus; it exists so a row is dropped for a measured reason rather than silently. If
the census ever reports a file-level population larger than the store's own objective-c
file count, that fallback is what to inspect.

---

## 3. Acceptance numbers to verify AFTER the run

Run these from the repo root with the same `BB_DATA_DIR` exported.

```bash
export BB_DATA_DIR=<corpus-root>/bb_tests/.bb-objc
DB=$BB_DATA_DIR/projects/51ea7a33867badeee4cc700e5215fec9c08a4bfa/brain.db
```

### 3a. The store exists at the predicted path

```bash
ls -la "$DB"        # expect a multi-MB brain.db, no leftover -wal growth once idle
```

### 3b. File and symbol counts (the criterion-1 evidence)

```bash
sqlite3 "$DB" "SELECT COUNT(*) FROM brain_file;"
sqlite3 "$DB" "SELECT COUNT(*) FROM brain_symbol;"
sqlite3 "$DB" "SELECT language, COUNT(*) FROM brain_file GROUP BY language ORDER BY 2 DESC;"
```

Expected `brain_file`: **~120** (the computed discovery population above). Small
disagreement is expected and acceptable only if it is explained by files that fail to
parse; a number wildly off 120 (e.g. 240) means symlinks/excludes behaved differently and
the run should be inspected before its numbers are quoted.

Expected `brain_file` by language, approximately:

```
objective-c 75 · json 25 · markdown 6 · c 5 · swift 4 · yaml 4 · ruby 1
```

`brain_symbol` must be **> 0** — and for this corpus, substantially > 0. An objective-c
store with 0 symbols means the analyzer did not run; that fails acceptance.

### 3b-bis. One cross-check that must be expected, not "discovered"

Count the store's `imports` relationships against the corpus's declared directives. They
will **not** be equal, and the shortfall is the umbrella-header effect documented in §2:

```bash
sqlite3 "$DB" "SELECT COUNT(*) FROM brain_relationship WHERE relationship_type='imports';"
grep -rEc '^\s*#(import|include)' <corpus-root>/bb_tests/repositories/afnetworking --include='*.h' --include='*.m' | awk -F: '{s+=$2} END{print "declared:", s}'
```

Expect **248 declared** across `afnetworking`'s `.h`+`.m` files, so roughly
**~209 stored `imports` rows** (248 − 39). The shortfall is attributable to the five
`c`-routed declaration-free headers, whose declared counts are 0 + 9 + 19 + 10 + 1 = **39**
(§2 lists them). This is a **known, pre-existing router limitation on declaration-free
`#import`-only headers**, not a failure of this run: under the `c` path `#include` emits but
`#import` does not (isolated reproduction in §2). If the shortfall is materially larger
than 39, that is a new finding and should be reported rather than absorbed.

### 3c. Integrity

```bash
sqlite3 "$DB" "PRAGMA quick_check;"      # must print exactly: ok
```

Optionally, for the full battery and freshness:

```bash
bb health <corpus-root>/bb_tests/repositories/afnetworking
```

`bb health` reports a three-state verdict; read `healthy` / `healthStatus` in the answer
rather than inferring health from a lack of errors (`--integrity` is what makes the verdict
a real pass instead of `undetermined`).

### 3d. The census must close

```bash
cd <corpus-root>/mcp/backbencher-brain
npx tsx validation/second-lanes/objective-c/p1-census.ts "$DB" objective-c
echo "exit=$?"        # must be 0
```

**Expected shape of the result** (this is the contract, not a predicted count — the count is
whatever the store says, and it must *close*):

```
== objective-c P1 fault census
  store: <corpus-root>/bb_tests/.bb-objc/projects/51ea.../brain.db
  GAP population <N> (symbol-scoped <a> + file-level <b>) -> CLOSES
  causes sum to <N> -> CLOSES

  -- by relationship_type --        (calls / imports / references / uses … with counts)
  -- by metadata discriminator --   (reasonCode, isMessageExpression, isCFunctionCall, …)
  -- by assigned cause --           (each cause, its count, and its evidence basis)

EXIT: 0
```

Pass criteria, all three required:

1. `GAP population … -> CLOSES` (the taxonomy's positive `gapSql()` definition).
2. `causes sum to N -> CLOSES` — every GAP row got exactly one named cause.
3. Exit code **0**. Exit 1 means the causes do not sum to the GAP, i.e. the census is
   lying; exit 2 means the store/schema could not be opened.

`unexplained` must be **absent or 0**. The cause vocabulary is this lane's own
(`local-binding-unlabeled`, `c-callee-not-in-unit`, `message-send-dynamic-dispatch`,
`include-target-not-in-project`, `value-read-scope-inference`, `quoted-include-unbound`,
`field-invocation-kind-unknown`, `system-include-not-flagged-external`,
`override-first-parent-guess`, `allocator-receiver-unchecked`,
`superclass-or-protocol-outside-project`, `clang-module-not-resolved`), each read from
`metadata` the analyzer wrote — never re-derived from the target string.

Then, for the durable record, capture it:

```bash
npx tsx validation/second-lanes/objective-c/p1-census.ts "$DB" objective-c \
  | tee validation/second-lanes/objective-c/p1-census-store.txt
```

---

## 4. Status of the two pre-conditions (re-derived 2026-12-14)

**Oracle — confirmed, unchanged.** `script/second-lanes/objc-oracle.sh
<corpus-root>/bb_tests/repositories/afnetworking 60`:

```
objc-oracle: clang 18.1.3 (1ubuntu1)
  objc SDK: ABSENT — an include the corpus lacks is UNVERIFIABLE, not wrong
files 60
  header claims        154   (of 154 extracted)
  resolved (quoted)     83
  external (system)     71
  UNRESOLVED (quoted)    0
  UNVERIFIABLE           0
  DECIDED              154
  contract: 154 = 83 + 71 + 0 + 0 -> CLOSES
```

**Census tool — runs and closes, but NOT at 25,035 any more.** The dry-run of record
(`p1-census-dryrun.txt/.json`) was taken against the flutter store at mtime 14:20 with
first-64MB-window `sha256 453f8dae…`. By 19:17 that same path had
`sha256 fdb11d9d…` (the file is 5.25 GB plus a 1.7 GB WAL — it is the flutter lane's
store and is being **actively rewritten right now**). So the store changed identity between
the dry-run and this re-derivation. Re-running the census command twice against the
current path returned a **stable 13,147** (the two runs agree, so this is the store's real
population now, not a flaky read):

```
GAP population 13147 (symbol-scoped 8794 + file-level 4353) -> CLOSES
causes sum to 13147 -> CLOSES
```

Both runs exited 0. **The tool is not broken; the foreign store moved under it.** This is a
property of borrowing another lane's store, not a defect in the census — which is exactly
why the lane needs its own. The closure property (causes sum to GAP) held at both 25,035
and 13,147, and that property is what the tool actually asserts.

---

## 5. What NOT to do

- Do **not** run `bb index` without first holding `script/index-lock.sh` — one index at a
  time is a fleet mutex, not a convention.
- Do **not** pass `--no-embeddings` (does not exist) or `--skip-post-processing` (leaves the
  relationships the census measures unresolved).
- Do **not** point the census at `sdwebimage`'s or the flutter store as this lane's store —
  those are foreign populations valid only as dry-runs.
- Do **not** quote 25,035 as the lane's number. It is a superseded snapshot of a store this
  lane does not own.
