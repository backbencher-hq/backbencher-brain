# objective-c — STORE RUNBOOK

**The lane is one command away from a store.** Criterion 1 is the only unmet criterion;
criteria 2 (corpus), 3 (census tool, proven by dry-run) and 4 (clang oracle) are met.

This document is the exact, pre-verified procedure. It was written by re-deriving every
number it quotes on 2026-12-14 — nothing here is copied from an earlier report.

---

## 0. PREFLIGHT — run this first, it gates everything else

Every check below was executed against this checkout on **2026-12-14 23:2x** unless marked
otherwise. If any line fails, **stop** — do not start the index.

```bash
cd <corpus-root>/mcp/backbencher-brain

# (1) the fleet mutex. "free" is the ONLY pass. Anything else: wait for the holder.
script/index-lock.sh status

# (2) the binary is COMPILED, not source. bin/bb imports dist/cli/index.js — a dist older
#     than src/ runs an analyzer that no longer matches the tree. Must print 0.2.4.
node bin/bb --version

# (3) the flag set this runbook uses actually exists (parse-time; no index is started).
node bin/bb index --help | grep -E -- '--no-setup|--verbose'

# (4) the corpus is the one the oracle ran against, and the project id is still this.
test -d <corpus-root>/bb_tests/repositories/afnetworking && echo corpus-ok
find <corpus-root>/bb_tests/repositories/afnetworking -type f \( -name '*.m' -o -name '*.h' \) | wc -l   # expect 80

# (5) the lane store does NOT exist yet (a re-run needs --resume, see §5).
test ! -e <corpus-root>/bb_tests/.bb-objc && echo fresh-data-dir-ok
```

**dist freshness — recorded, and it is a WARNING, not a pass.** `dist/cli/index.js` is
`2026-12-14 21:57:54`; the newest `src/**.ts` is `23:06:21`, so **12 `src/` files are newer
than the build**. That is the campaign's worst repeated failure mode (a stale `dist` killed a
JavaScript reindex mid-derivation on 2026-12-12 and left a store reading 2,994 against a
previous 23,742). None of the 12 is `src/ast/*objective-c*.ts` — the newest of those is
`real-objective-c-analyzer.ts` at `2026-12-13 04:23:25`, which **is** older than the build —
and the compiled analyzer is present in `dist/chunk-*.js`. So **the objective-c path is
current in this build**; the other 12 files are other lanes' work. If a rebuild has happened
between this writing and the run, `node bin/bb --version` is still the cheapest proof the
binary is coherant; a `dist` older than the analyzer does not fail loudly, it just emits
stale rows.

---

## 0b. THE ONE COMMAND (copy-paste block — nothing here is optional)

```bash
set -euo pipefail
cd <corpus-root>/mcp/backbencher-brain

# ── gate: fail loudly instead of corrupting another lane's derived phases ──────────────
if [ "$(script/index-lock.sh status)" != "free" ]; then
  echo "REFUSED: index lock not free -> $(script/index-lock.sh status)"; exit 1
fi

# ── the lock mints a TOKEN; capture it, or release will refuse you later ──────────────
ACQ="$(script/index-lock.sh acquire objc-lane)"
echo "$ACQ"
TOKEN="$(printf '%s\n' "$ACQ" | sed -n 's/^TOKEN=//p')"

# Arm the release BEFORE validating the token: a lock we acquired must not be leaked by a
# failure in the very next line. An empty token makes release refuse harmlessly.
cleanup() { script/index-lock.sh release objc-lane "$TOKEN" || true; }
trap cleanup EXIT

test -n "$TOKEN" || { echo "REFUSED: acquire gave no token — inspect: script/index-lock.sh status"; exit 1; }

# ── the index ─────────────────────────────────────────────────────────────────────────
export BB_DATA_DIR=<corpus-root>/bb_tests/.bb-objc
export BB_EMBEDDING_DISABLED=1          # the REAL kill switch; see below
export NODE_OPTIONS=--max-old-space-size=6144

# Flags BEFORE the positional dir — unambiguous under commander, and proven parseable:
#   node bin/bb index --no-setup --verbose <dir>
<corpus-root>/mcp/backbencher-brain/bin/bb index \
  --no-setup \
  <corpus-root>/bb_tests/repositories/afnetworking
```

**Why each line, and what breaks without it:**

- **`BB_EMBEDDING_DISABLED=1` is required, and a fresh `BB_DATA_DIR` does NOT give it.**
  This was the runbook's silent defect. `src/config/config.ts:78-81` merges
  `{...homeConfig, ...dataDirConfig}` — so `~/.bb/config.json` (which **exists on this box**,
  mode `0600`, carrying `embedding_base_url: https://integrate.api.nvidia.com/v1`,
  `embedding_model: nvidia/nemotron-3.5-embed-8b` and a live API key) is merged **in even
  when `BB_DATA_DIR` points at a brand-new directory**. A "fresh data dir" therefore has a
  fully configured REMOTE provider, and `bb index` runs the embedding reconcile pass against
  `integrate.api.nvidia.com`. `BB_EMBEDDING_DISABLED=1` (read by `isEmbeddingDisabled`,
  `src/brain/semantic/embedding-config.ts:116`) short-circuits `embedOpenAICompatible` before
  any HTTP call. Accepted on-values are `1/true/yes/on`; anything else is treated as OFF.
- **`--no-embeddings` DOES NOT EXIST — proven, not asserted.** `node bin/bb index
  --no-embeddings <dir>` prints `error: unknown option '--no-embeddings'` and exits **1**
  before touching a store. The real flag set from `node bin/bb index --help` is:
  `--force --no-setup --skip-post-processing --post --file <path> --changed --resume
  --import <db> --exclude <globs> --concurrency <n> --verbose`. There is no embedding
  on/off switch on `index`; the switch is the env var above.
- **`--no-setup`** is belt-and-braces. It is not strictly needed off a TTY —
  `maybeRunEmbeddingSetup` returns `reason:"non-tty"` without prompting
  (`src/setup/embedding-setup.ts:590`) — but it makes the run deterministic when someone
  invokes it from an interactive shell. It is in the legal flag matrix as a modifier, so it
  does not change the run's semantics.
- **`--skip-post-processing` must NOT be added.** It defers exactly the relationship
  resolution the census measures; the run has to be a full index.
- **The token round-trip is mandatory, not style.** `release` requires the token minted by
  `acquire` (`script/index-lock.sh:66-77`); `release objc-lane` **without** the token is
  REFUSED while another holder's label sits in the lock. The old runbook's bare
  `release objc-lane` fails silently-ish and leaves the fleet mutex stuck.
- **`NODE_OPTIONS` is 6144, not 12288.** The box has 15 GB with 7 GB already in use and 8
  cores. A 12 GB heap ceiling on a 3.5 MB / 120-file corpus is unmotivated headroom that
  turns an OOM into a swap death instead of a clean failure. 6 GB is still ~1000x the parse
  set; raise it only if `bb index` actually reports a heap fault.

**The store path is predictable in advance** (nothing is created until the run):

```
<corpus-root>/bb_tests/.bb-objc/projects/51ea7a33867badeee4cc700e5215fec9c08a4bfa/brain.db
```

`sha1(realpath(project dir))` truncated to 40 hex — `src/util/project-id.ts:37`. Re-derived
today by computing `sha1("<corpus-root>/bb_tests/repositories/afnetworking")`
= `51ea7a33867badeee4cc700e5215fec9c08a4bfa`, and the path has **no spaces**: `bin/bb` is
invoked by absolute path, so the run needs no `PATH` export (`bb` is not on `PATH` on this
box — `which bb` is not found). `<BB_DATA_DIR>/projects/<id>/` is created recursively by
`src/brain/database.ts:380`, so the data dir must not be pre-created by hand.

Expected wall time: well under the lane's budget. No objective-c store has been built
before, so this is the path's first run against a real store.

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

All of §3 is one block — copy-paste it whole. Every check is a hard gate: the block exits
non-zero on the first failure, so a partial store cannot be reported as accepted.

```bash
set -euo pipefail
cd <corpus-root>/mcp/backbencher-brain
export BB_DATA_DIR=<corpus-root>/bb_tests/.bb-objc
DB=$BB_DATA_DIR/projects/51ea7a33867badeee4cc700e5215fec9c08a4bfa/brain.db

test -f "$DB" || { echo "FAIL 3a: store missing at $DB"; exit 1; }          # 3a
FILES=$(sqlite3 "$DB" "SELECT COUNT(*) FROM brain_file;")
SYMS=$(sqlite3 "$DB" "SELECT COUNT(*) FROM brain_symbol;")
echo "3b: files=$FILES symbols=$SYMS"
[ "$FILES" -ge 100 ] && [ "$FILES" -le 130 ] || { echo "FAIL 3b: file count off ~120"; exit 1; }
[ "$SYMS" -gt 0 ] || { echo "FAIL 3b: zero symbols — analyzer did not run"; exit 1; }
sqlite3 "$DB" "SELECT language, COUNT(*) FROM brain_file GROUP BY language ORDER BY 2 DESC;"
sqlite3 "$DB" "SELECT relationship_type, COUNT(*) FROM brain_relationship GROUP BY 1 ORDER BY 2 DESC;"  # 3b-bis
[ "$(sqlite3 "$DB" 'PRAGMA quick_check;')" = "ok" ] || { echo "FAIL 3c: quick_check"; exit 1; }         # 3c
echo "3a-3c PASS"
```

### 3a. The store exists at the predicted path

`test -f "$DB"` — covered by the block above. Additionally the file should be multi-MB with
no leftover `-wal` growth once the run is idle.

### 3b. File and symbol counts (the criterion-1 evidence)

Expected `brain_file`: **~120**. The block accepts 100–130. Small disagreement is expected
and acceptable only if it is explained by files that fail to parse; a number wildly off 120
(e.g. 240) means symlinks/excludes behaved differently and the run should be inspected
before its numbers are quoted.

Expected `brain_file` by language, approximately:

```
objective-c 75 · json 25 · markdown 6 · c 5 · swift 4 · yaml 4 · ruby 1
```

**Re-derived today, not carried over:** running `detectLanguageFromPath(rel, content)` over
the real corpus (symlinks not followed) gives exactly `routed total: 120 | .m+.h on disk: 80`
and the distribution above. The `.m`+`.h` 80 vs routed 75 gap is the 5 declaration-free
headers of §2, as predicted.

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

Optionally, for the full battery and freshness — **note the bare `bb`**: `bb` is NOT on
`PATH` on this box, so the absolute path is required:

```bash
<corpus-root>/mcp/backbencher-brain/bin/bb health \
  <corpus-root>/bb_tests/repositories/afnetworking --integrity
```

`bb health` reports a three-state verdict; read `healthy` / `healthStatus` in the answer
rather than inferring health from a lack of errors (`--integrity` is what makes the verdict
a real pass instead of `undetermined`).

**EXPECTED, and not a failure of this run: `Embedding Coverage` is an ERROR-severity
check on a store indexed with `BB_EMBEDDING_DISABLED=1`.** `checkEmbeddingCoverage`
(`src/brain/brain-index-health.ts:1160-1174`) returns `status:"error"` whenever the
embedding table holds zero readable vectors, and that is precisely the state the kill
switch produces — the table exists but nothing is written to it. Because the health
verdict derives from every scored check (`deriveVerdict` counts any `error` as `broken`),
this store will report **`healthStatus: "unhealthy"`, `verdict: "broken"`** while every
structural check passes. That is the *correct* reading of a deliberately keyword-only
store, not a corrupt index: `PRAGMA quick_check` and the census are the acceptance gates
for this lane, and the embedding check is measuring a capability the run switched off on
purpose. **Do not "fix" it by removing `BB_EMBEDDING_DISABLED=1` and re-running** — that
would spend the user's NVIDIA key and embed 20k+ symbols to satisfy a check this lane never
needed. If a future run wants vectors, drop the env var and accept the network cost; the
index itself is identical either way.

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
3. Exit code **0**. Exit **1** means either the causes do not sum to the GAP (the census is
   lying) **or** the DB could not be opened — measured today: pointing the tool at
   `/nonexistent/brain.db` throws an **uncaught** `TypeError: Cannot open database because
   the directory does not exist` and exits **1**, not 2. Exit **2** is only the missing-
   argument usage guard (`p1-census.ts:48`). So **distinguish the two exit-1 causes by
   looking at stderr**: a stack trace means "wrong path", a `causes sum` line means "the
   taxonomy does not close". A GAP of **0** is also a legitimate exit-0 result (verified
   today against `.tmp-dart/flutter`'s second project, which holds no objective-c rows) —
   `GAP population 0 — the store holds no unresolved objective-c rows.` would mean the
   store parsed nothing usable, and for this corpus that FAILS 3b, not 3d.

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

**Census tool — re-verified TODAY at 23:2x, runs and closes. The store has to be named
exactly, and there are TWO flutter projects.**

The one-liner in the brief (`find .tmp-dart/flutter -name brain.db`) returns **two** stores,
and picking the wrong one makes the tool look broken:

| path | size | objective-c rows | census result |
|---|---|---|---|
| `…/projects/701fe119f75be5a354d92d833b7c18df3eebbe5a/brain.db` | 1.5 GB | none | `GAP population 0 — the store holds no unresolved objective-c rows.` (exit 0) |
| `…/projects/dd46081901e0fd907e44a30c9e5a8321dd2e9ff5/brain.db` | 5.1 GB | 540 files | **`GAP population 13147 (symbol-scoped 8794 + file-level 4353) -> CLOSES`**, `causes sum to 13147 -> CLOSES`, exit 0 |

So the dry-run proving the tool works is the **`dd46…`** store. Re-run today, unchanged from
the 19:17 figure:

```
GAP population 13147 (symbol-scoped 8794 + file-level 4353) -> CLOSES
causes sum to 13147 -> CLOSES
```

with the cause breakdown intact and no `unexplained` bucket:

```
calls 6955 · imports 2022 · references 2022 · uses 1145 · part_of 410 · instantiates 230 ·
overrides 209 · extends 99 · implements 55
c-callee-not-in-unit 3735 · message-send-dynamic-dispatch 2802 · include-target-not-in-project 2016 ·
quoted-include-unbound 1619 · value-read-scope-inference 1145 · system-include-not-flagged-external 813 ·
field-invocation-kind-unknown 418 · allocator-receiver-unchecked 230 · override-first-parent-guess 208 ·
superclass-or-protocol-outside-project 154 · clang-module-not-resolved 6 · override-base-declared-in-file 1
```

**Tooling status: verified working.** The earlier note that this store was "being actively
rewritten" is stale — the run is now stable and repeatable (same GAP twice, both exit 0).
The closure property (causes sum to GAP) is what the tool asserts, and it holds. The lane
still needs its own store because a foreign population cannot be quoted as its coverage.

---

## 5. What NOT to do

- Do **not** run `bb index` without first holding `script/index-lock.sh` — one index at a
  time is a fleet mutex, not a convention. Acquire mints a **token**; release without it is
  refused (`script/index-lock.sh:66-77`), which is how a lock gets stuck for hours.
- Do **not** pass `--no-embeddings` — proven to fail at parse time: `error: unknown option
  '--no-embeddings'`, exit 1. The real switch is `BB_EMBEDDING_DISABLED=1`.
- Do **not** assume a fresh `BB_DATA_DIR` means "no embeddings". `~/.bb/config.json` is
  merged in regardless (`src/config/config.ts:78-81`) and it holds a live remote key on this
  box. Without `BB_EMBEDDING_DISABLED=1` the run will call `integrate.api.nvidia.com`.
- Do **not** pass `--skip-post-processing` (leaves the relationships the census measures
  unresolved).
- Do **not** treat `bb health` reading `unhealthy`/`broken` as a failed store. With
  embeddings deliberately disabled, the `Embedding Coverage` check is an error by
  construction (see §3c). `quick_check` + census closure are this lane's gates.
- Do **not** point the census at `sdwebimage`'s or the flutter store as this lane's store —
  those are foreign populations valid only as dry-runs.
- Do **not** use the 1.5 GB `701fe11…` flutter store to "prove" the census works: it holds
  no objective-c rows and returns GAP 0. Use `dd460819…`.
- Do **not** quote 25,035 as the lane's number. It is a superseded snapshot of a store this
  lane does not own.
- Do **not** re-run the index over a half-built store without `--resume`. A killed run
  leaves partial rows; `--resume` continues from the checkpoint, a plain re-run does not.
