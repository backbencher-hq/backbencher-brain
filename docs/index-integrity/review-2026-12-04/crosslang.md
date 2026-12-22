# Cross-language layer — measured review, 2026-12-04

**STATUS: COMPLETE.**

Lane: REVIEW-ONLY. No `src/` writes, no `bb index`, no commits, no destructive git.
Primary index (read-only):
`sqlite3 "file:<corpus-root>/.bb/projects/1d3d57103be91b8f9716d70199fe28a3f39245d9/brain.db?mode=ro&immutable=1" "..."`

---

## 1. Verdict

1. **The cross-language pitch is NOT real today, and the number that proves it is `930`.** On
   `<corpus-root>/aspnetcore` — a real upstream repository with **7 code languages ≥500 symbols**
   (csharp 127,562 · typescript 4,525 · cpp 3,019 · powershell 1,343, plus c, javascript, fsharp) and
   **1,101,917 stored relationships** — the entire population of edges whose two endpoint files carry
   different language labels is **930, i.e. 0.084 % of edges**.
2. **929 of those 930 are the C/C++ header graph** (`cpp→c` 924, `c→cpp` 5). That is one compiler
   toolchain with two language labels, not a language hand-off.
3. **Exactly 1 edge in 1.1 M crosses a genuine language boundary** (`javascript→typescript`, a Blazor
   `.razor.js` calling into `EventDelegator.ts`). C#→TypeScript: **0**. C#→F#: **0**. protobuf→C#: **0**.
   TS→JS: **0**. C#↔C++ (P/Invoke): **0**.
4. **On this repository the number is 20 flagged rows split `script/` 10 · `validation/` 6 ·
   `test/` 2 · `docs/` 2 by source file; 2 of the 20 have a `src/` end and 0 have BOTH ends in
   `src/`.** Every one of the 20 is a fixture, script, or documentation artifact — real product
   hand-offs marked: **0**.
5. The layer is **technically honest and functionally absent**: the fake-binding guard is real and
   works (§4), all six bridge mechanisms are implemented with real detectors and real call sites
   (§3), and yet the product cannot demonstrate a language hand-off on any corpus on this machine.
   The capability that ships is "C/C++ header graph + a working subprocess/FFI/HTTP tie-breaker for
   a handful of `script/` files", not "as many language pairs as possible, proven on real repos".

---

## 2. REAL POLYGLOT REPO RESULT

### 2.1 The proving-ground search (~/.bb/projects, 1,070 project dirs)

Registry `~/.bb/db/index.json` holds only 5 stale legacy entries (all `files: 0`), so project
identity had to be read from each `brain.db` directly. I ranked all project DBs by size and ran
a code-language census (json/markdown/yaml/xml/html/css/sql/graphql/protobuf/svelte/vue excluded
as non-code) over the top 45, counting languages with >=500 symbols:

| project db id | root | code languages >=500 symbols | mix |
|---|---|---|---|
| `c5afae0c…` | `<corpus-root>/aspnetcore` | **7** | csharp 127,562 · typescript 4,525 · cpp 3,019 · powershell 1,343 (+ yaml 13,414, json 15,939) |
| `7baab08f…` | `<corpus-root>/SampleApp` | 6 | dart 50,691 · javascript 12,747 · sql 9,939 · typescript 4,871 · tsx 3,743 |
| `1d3d5710…` | `<corpus-root>/mcp/backbencher-brain` (this repo) | 4 | typescript 131,134 · graphql 4,203 · javascript 2,441 · bash 1,278 |
| `4c7590f1…` | `<corpus-root>/bettercap` | 2 | go 4,643 · javascript 2,854 |
| `e2c4e663…`, `58f1f1d4…` | JS/TS sites | 2 | javascript ~2,279 · typescript 731 |

**bettercap exists and is indexed (Go+JS), aspnetcore exists and is indexed (C#+F#+TS+JS+CPP).
There is NO Android tree (Kotlin+Java+C++) indexed on this machine** — the indexed language census
of this repo shows kotlin 2 files / java 15 files, i.e. only toy fixtures.

Command (per project, bounded 25 s):
```sql
SELECT f.language, COUNT(*) FROM brain_symbol s JOIN brain_file f ON f.id=s.file_id
GROUP BY 1 ORDER BY 2 DESC LIMIT 12;
```
and the list of candidates:
`du -s ~/.bb/projects/*/brain.db | sort -rn | head -45`

### 2.2 The census on aspnetcore — the best real polyglot repo available

Repo: `<corpus-root>/aspnetcore` (real upstream Microsoft repo, C# + C++ + C + TypeScript + JS + F# + PowerShell).
DB: `sqlite3 "file:<corpus-root>/.bb/projects/c5afae0c03be51447161b2dd36e59d49e4484f5d/brain.db?mode=ro&immutable=1"`

| measurement | value |
|---|---|
| brain_relationship total | 1,101,917 |
| `is_cross_language = 1` | **905** |
| … `include-chain` | 904 |
| … `import-path` | 1 |
| recorded phase outcome | `{"outcome":"ok","at":1796221100304,"totalFlagged":905}` |

**Every one of the 905 is a C/C++ edge**: `cpp → c` 904 (include-chain) + `cpp → c` 1 (import-path).
Zero are C#→TS, C#→F#, TS→JS, or anything the product's marketing would call a hand-off.
Language pair census of all relationships with both endpoints resolved:

| src → tgt | edges |
|---|---|
| csharp → csharp | 754,795 |
| cpp → cpp | 6,014 |
| typescript → typescript | 5,673 |
| java → java | 4,895 |
| powershell → powershell | 3,824 |
| bash → bash | 3,075 |
| protobuf → protobuf | 985 |
| **cpp → c** | **924** |
| c → c | 71 |
| fsharp → fsharp | 55 |
| javascript → javascript | 18 |
| python → python | 14 |

**There is not a single C#→TypeScript edge, not a single protobuf→C# edge, not a single TS→JS edge
in 1.1 M relationships on a corpus that has 127,562 C# symbols and 4,525 TypeScript symbols.**
The only cross-family edges that exist at all are the C/C++ header graph, which is a *language-family
alias collapse* the product deliberately performs (c and cpp are separate `language` values but the
same compiler toolchain), not a language hand-off.

Spot-check that the 904 include-chain rows are real (not fake bindings) — 3 rows:
```
avoid_restart.cpp  GetServiceCurrentState -> IISLib/dbgutil.h  DBGERROR_HR   (bindingBasis=include-graph)
```
Source confirms: `avoid_restart.cpp` includes `<precomp.h>` and calls `DBGERROR_HR(hr)`; `DBGERROR_HR`
is `#define`d at `dbgutil.h:98`. The chain is genuine. So the C/C++ mechanism WORKS — it is the only
mechanism with a real population on a real repo, and it is one language family, not a bridge.

### 2.3 The mechanisms that did NOT fire on aspnetcore, though their evidence is present

This is the decisive negative measurement. aspnetcore's source contains the evidence each other
detector looks for, and the detectors produced ZERO rows:

| mechanism | evidence present in aspnetcore | detector output |
|---|---|---|
| http-contract | 541 `[HttpGet`/`[HttpPost` route definitions in csharp; 7 `fetch(`/`axios` request sites in ts/js | **0 rows** |
| generated-code | 9 `<auto-generated>`/`DO NOT EDIT` markers in csharp; 25 `.proto` files | **0 rows** |
| ffi | (not applicable: no DllImport-bearing symbols found in the sampled population) | 0 rows |
| subprocess | (powershell/bash 4,317 files) | 0 rows |

ae: the 541 routes and 7 request sites do not produce a single edge. Cause is visible in the
detector design (`cross-language-bridges.ts:801-824`): definitions and requests must share an EXACT
normalized path literal, and ASP.NET attribute routes are almost always relative to a controller
route template (`[Route("api/[controller]")]` + `[HttpGet("{id}")]`), so the two literals never
match as strings. A real endpoint-resolution step (composing controller template + action template)
does not exist.

### 2.4 THE NUMBER THAT DECIDES THE PITCH

The complete cross-family edge population of aspnetcore — every relationship whose two endpoint
files carry different `brain_file.language` labels, regardless of the `is_cross_language` flag:

```sql
SELECT sf.language||'->'||tf.language, COUNT(*)
FROM brain_relationship r
JOIN brain_symbol ss ON ss.id=r.source_symbol_id JOIN brain_file sf ON sf.id=ss.file_id
JOIN brain_symbol ts ON ts.id=r.target_symbol_id JOIN brain_file tf ON tf.id=ts.file_id
WHERE sf.language <> tf.language
GROUP BY 1 ORDER BY 2 DESC;
```
| pair | edges |
|---|---|
| cpp → c | 924 |
| c → cpp | 5 |
| javascript → typescript | **1** |
| **TOTAL** | **930** |

Of those 930, 905 are flagged (904 include-chain + 1 import-path). So:

- **On a 1.1 M-edge index of a real 7-code-language repository, the entire cross-language edge
  population is 930 — 0.084% of edges — and 929 of the 930 are the C/C++ header graph.**
- **Real language-to-language hand-offs found: 1** (a single javascript→typescript row).
- C#→TypeScript: **0**. C#→F#: **0**. protobuf→C#: **0**. TS→JS: **0**. C#→C++ (P/Invoke): **0**.

This is the number the pitch has to be measured against. It is not "cross-language is thin"; it is
"cross-language, as an inter-language feature, does not exist on a corpus that has every reason to
contain it".

### 2.5 What the other two real polyglot repos say

**bettercap** (`4c7590f1…`, Go 4,643 + JavaScript 2,854 + potential TS):
- `is_cross_language = 1` rows: **125**. All 125 carry `bridge_mechanism='name-resolution'`,
  `evidenceClass='inferred'`, `bindingBasis='name-only'` — i.e. the *withdrawn* mechanism.
- `brain_project_meta` has **no `last_cross_language_phase` row at all** → the evidence phase has
  never run on this DB. These 125 rows are a pre-fix artefact, not current output.
- The rows are exactly the fake-binding class: `modules/ui/ui/index.html:index -> js/crypto.go:js`
  (`uses`, 0.5), and `*.go` benchmark/test sources binding to minified vendor bundles
  `modules/ui/ui/assets/openlayers/ol.js` on the names `N`, `to`, `r`, `C`, `A` — one-letter
  minifier identifiers.

**SampleApp** (`7baab08f…`, Dart 50,691 + TS 4,871 + JS 12,747 + SQL 9,939):
- `is_cross_language = 1` rows: **1,769**, all `name-resolution` (withdrawn mechanism), no
  `last_cross_language_phase` row. 787 of them are `dart → javascript` binding to
  `_dev/*.mjs` files on names like `first`, `last`, `join`, `add`, `transparent`, `filter`,
  `slice`, `png` — the documented `Array.join`/`lodash`-style collision population.

So on both of the two genuinely polyglot repos that have a cross-language population at all, the
population is the **withdrawn** `name-resolution` stamp, and the evidence phase has never run.

---

## 3. Measured state: declared vs implemented vs live

The closed vocabulary is declared at `src/ast/cross-language-evidence.ts:101-131`
(`CROSS_LANGUAGE_BRIDGE_MECHANISMS`). Every mechanism below is IMPLEMENTED — there is no
declared-but-absent mechanism any more — but implementation is not the interesting axis. The
interesting axis is **which mechanism has a live population on real code**.

| mechanism | detector (file:line) | marking call site | fixture | live count this repo | live count aspnetcore | live count bettercap |
|---|---|---|---|---|---|---|
| `import-path` | `cross-language-evidence.ts:438` `markImportPathEdges` (direct arm `:665-672`) | `cross-language-evidence.ts:306` | `test/fixtures/polyglot/ts-js/` (2 rows) | 2 | 1 | 0 |
| `include-chain` | `cross-language-evidence.ts:627` `chainedTargets` (BFS, depth 8 / 400 files) | `cross-language-evidence.ts:675` → `markChain` `:560` | **NONE** — see below | 0 | **904** | 0 |
| `ffi` | `cross-language-bridges.ts:708` `deriveFfi` | `cross-language-bridges.ts:300` | `validation/cross-language-fixtures/bridges/native/` | 1 | 0 | 0 |
| `subprocess` | `cross-language-bridges.ts:567` `deriveSubprocess` | `cross-language-bridges.ts:293` | `validation/cross-language-fixtures/bridges/scripts/` | 14 | 0 | 0 |
| `http-contract` | `cross-language-bridges.ts:839` `deriveHttpContract` | `cross-language-bridges.ts:307` | `validation/cross-language-fixtures/bridges/api/` | 2 | **0** (541 route literals present) | 0 |
| `generated-code` | `cross-language-bridges.ts:414` `deriveGeneratedCode` | `cross-language-bridges.ts:286` | `validation/cross-language-fixtures/bridges/schema/` | 1 | **0** (9 generated markers + 25 `.proto` present) | 0 |

Two facts fall out of that table:

1. **Every mechanism is declared AND has a detector AND has a marking call site.** The
   "four mechanisms have no marking call site" defect documented in
   `cross-language-bridges.ts:1-11` is genuinely FIXED (all four are called at
   `cross-language-bridges.ts:286/293/300/307`).
2. **The fixture set and the productive mechanism are disjoint.** The fixture
   `validation/cross-language-fixtures/bridges/verify.mts:145` asserts
   `FIRED = ["generated-code","subprocess","ffi","http-contract"]` — the four derived bridges.
   **`include-chain` is not in the fixture at all.** Its only gate is
   `validation/index-integrity/verify-backbone.ts:334`, which asserts the population is merely
   NON-EMPTY — and that arm passes on the backbone fixture, not on real C/C++. So the ONE
   mechanism that produces 99.9% of real cross-language edges on the only real repo where it
   fires has no fixture that proves its correctness on a real corpus; the four with fixtures
   produce exactly 18 rows, all inside `validation/`.

---

## 4. Fake binding: guard location and residual population

### 4.1 The guard EXISTS and it RUNS

`applyP02BindingGates` — `src/ast/parallel-indexer.ts:4028`. It is the single refusal point, and it
is called on every arm, BEFORE the cross-language evidence pass:

| call site | arm |
|---|---|
| `parallel-indexer.ts:6948` | insert-time / storeResults arm |
| `parallel-indexer.ts:8130` | deferred full pass — immediately before `applyCrossLanguageEvidence` at `:8155` |
| `parallel-indexer.ts:11549` | bounded `--changed` arm — before the scoped evidence call at `:11575` |

Ordering is explicitly gated-before-evidence in the shipped source (`parallel-indexer.ts:8126-8131`),
and the comment at `:11524-11537` records that this ordering was itself a defect (the bounded arm
used to skip both gates).

The two rules that stop the named fake bindings:

- **Non-code target languages** — `parallel-indexer.ts:4056-4065`, reason tag
  `refused-non-code-target-language`. Backed by `NON_CODE_LANGUAGES` at
  `src/ast/analysis-exclusions.ts:112-117`: `markdown, yaml, toml, json, xml, css, scss, less,
  html, htm, vue, svelte, ini, cfg, conf, properties, env, csv, tsv, text, plaintext, rst, tex,
  bib, org, adoc, asciidoc`. A relationship whose TARGET symbol lives in one of those files is
  unbound (`target_symbol_id = NULL`) and flagged `is_cross_language = 0`.
- **Cross-language leaf refusal** — `parallel-indexer.ts:4118-4140`, reason tag
  `refused-cross-language-leaf`. Any `imports/exports/calls/instantiates/uses/references/renders/
  implements/extends/mixes_in/overrides/part_of/contains/decorates` row whose two endpoint files
  are in different language families is unbound UNLESS the raw pair is in `P02_BRIDGE_PAIRS`
  (`parallel-indexer.ts:3986-4004`: java↔scala↔kotlin↔groovy, ts↔js↔tsx, vue, svelte, graphql,
  c↔cpp, objc↔swift).

### 4.2 Live proof the guard works

Refusal markers present in the shipping store (a marker is written ONLY on an unbound row —
verified: rows with a `bindingPolicy` marker AND `target_symbol_id IS NOT NULL` = **0**):

| store | refused-non-code-target-language | refused-external-claim | refused-cross-language-leaf |
|---|---|---|---|
| this repo (`1d3d5710…`) | 130,255 | 58,793 | 2,089 |
| aspnetcore (`c5afae0c…`) | 89,877 | 1,768 | 9,828 |
| bettercap (`4c7590f1…`) | 32,629 | 5,901 | 82 |
| SampleApp (`7baab08f…`) | 307,290 | 60,959 | 8,061 |

The specific collisions the brief names are **GONE**:

```sql
-- bash builtins as TARGET of any cross-language edge
SELECT ts.name, COUNT(*) FROM brain_relationship r
JOIN brain_symbol ss ON ss.id=r.source_symbol_id JOIN brain_file sf ON sf.id=ss.file_id
JOIN brain_symbol ts ON ts.id=r.target_symbol_id  JOIN brain_file tf ON tf.id=ts.file_id
WHERE ts.name IN ('cat','head','tail','dirname','basename','echo','cp','ls','tr','cut',
                  'sort','sed','awk','grep','mkdir','rm','cd','pwd')
  AND sf.language <> tf.language GROUP BY 1;
--> 0 rows

-- markdown/json as TARGET of a non-markdown source
SELECT sf.language, tf.language, r.relationship_type, COUNT(*) ...
WHERE tf.language IN ('markdown','json') AND sf.language NOT IN ('markdown','json');
--> 0 rows
```
The 74 bash-builtin→TS rows and 266 TS→markdown `Number` rows that the record documents at
`parallel-indexer.ts:11526-11534` are no longer in the store.

### 4.3 Residual population the guard does NOT catch — 16 rows

Replaying gate #4's own predicate over the current store (the same SQL the gate runs, over every
label the gate covers) leaves **16** cross-family rows whose language pair is NOT a declared
bridge pair. That is not a regression of the gate; it is a **policy split between the two
writers**. All 16 carry `metadata.xlDerived = 1`, i.e. they were created by the derived-bridge
pass which runs AFTER the gate (`cross-language-evidence.ts:361` → `cross-language-bridges.ts:268`):

```sql
SELECT COALESCE(json_extract(r.metadata,'$.xlDerived'),0) derived, r.bridge_mechanism, COUNT(*)
FROM brain_relationship r
JOIN brain_symbol ss ON ss.id=r.source_symbol_id JOIN brain_file sf ON sf.id=ss.file_id
JOIN brain_symbol ts ON ts.id=r.target_symbol_id  JOIN brain_file tf ON tf.id=ts.file_id
WHERE sf.language<>tf.language AND r.relationship_type IN ('imports','exports','calls',...)
  AND (lower(sf.language)||'|'||lower(tf.language)) NOT IN (<P02_BRIDGE_PAIRS>)
GROUP BY 1,2;
--> 1|ffi|1   1|generated-code|1   1|http-contract|2   1|subprocess|12
```
By pair: `typescript→bash` 6, `markdown→typescript` 3, `python→csharp` 2, `python→typescript` 2,
`csharp→c` 1, `python→protobuf` 1, `typescript→python` 1.

**3 of them are DOCUMENTATION NAME COLLISIONS, i.e. exactly the fake-binding class the product
promised to remove:**
```
docs/index-integrity/WAVE3-NEW-DEFECTS.md : code_block.bash -> src/ast/engine.ts : wasmCleanupHooked
docs/index-integrity/WAVE3-NEW-DEFECTS.md : code_block.bash -> src/project/schema.ts : ProjectID
validation/m14/proposals/clean-residual-gate-collapse-flag.md : code_block.ts -> script/m14/incoming-gate.ts : bbDumpTruncated
```
Each is `mechanism: subprocess` with `bridgeEvidence.invokedLiteral = "src/ast/engine.ts"` — the
literal was read out of a fenced **code block inside a markdown file** (verified: the symbol body
at `WAVE3-NEW-DEFECTS.md:452` is a ```` ```bash ```` fence containing
`execFileSync("npx", ["tsx", "bin/bb", ...])`). `deriveSubprocess` scans `brain_symbol.source_text`
with no check that the symbol's FILE is code, so a documentation example of the tool being
demonstrated is stored as a hand-off in the product. These rows count toward the 20 the record
reports and are NOT product hand-offs.

The other 13 are legitimate file-level hand-offs (spawn literals in TS/Python scripts naming
`script/m14/arm-token.sh`, the FFI fixture, the HTTP fixture) but they sit on language pairs the
gate's own policy declares are name-coincidence pairs — so the two writers disagree, and a consumer
reading only `P02_BRIDGE_PAIRS` would be surprised by them.

---

## 5. The "1,191 real hand-offs" reconciliation

### 5.1 What the figure actually is

The 1,191 has a **single origin, and it is not a hand-off count**. It is stated verbatim in
`src/ast/cross-language-intelligence-persister.ts:212-221`:

> *"the persister's predicate selects **473,811** edges, of which only **1,191** have two genuinely
> different languages. The other **472,620** are false positives where exactly ONE endpoint carries
> `unknown` …"*

So the derivation was:

1. Take **all** relationships the `CrossLanguageIntelligence` persister would consider.
2. Apply the OLD predicate `source.language !== target.language` (373,811 → 473,811 of 783,725 at
   `7,346` files / `215,525` symbols — the index size recorded in the comment).
3. Of those, count the ones where **both** languages are known and differ → **1,191**.

**That is a count of edges sitting across a language label boundary — the exact quantity the
`name-resolution` stamp was withdrawn for processing.** It says nothing about whether a bridge
exists. The comment calls them "genuinely different languages", not "genuine hand-offs";
`REQUESTS.md:26` then re-labelled the same number as **"real hand-offs that exist = 1,191"**, and
`CAMPAIGN-STATE.md:92` promoted it to a denominator (`"18 of 1,191"`). **The promotion is the
defect, not the arithmetic.**

### 5.2 My re-derivation, and why 1,191 cannot be reproduced

The store has moved: the 1,191 was measured at `7,346 files / 215,525 symbols / 783,725 edges`; the
live store is `7,383 / 217,481 / 775,926` (verified). The same predicate over the live store:

```sql
SELECT COUNT(*) FROM brain_relationship r
JOIN brain_symbol ss ON ss.id=r.source_symbol_id JOIN brain_file sf ON sf.id=ss.file_id
JOIN brain_symbol ts ON ts.id=r.target_symbol_id  JOIN brain_file tf ON tf.id=ts.file_id
WHERE COALESCE(sf.language,'')<>'' AND COALESCE(tf.language,'')<>''
  AND sf.language <> tf.language;
--> 871
```

| definition | value | command |
|---|---|---|
| **A. edges across a language-label boundary, both labels known and different** (the persister's own derivation, re-run) | **871** | SQL above; identical under family collapse (tsx→ts, jsx→js, mjs/cjs→js) → still 871 |
| **B. edges where exactly one endpoint has a known language** (the 472,620 population) | **0** | `COALESCE(sf.language,'')='' XOR COALESCE(tf.language,'')=''` → the two-unknown and one-unknown populations are both empty in the live store; every edge has both files |
| **C. cross-family edges after the binding gate** (the number the shipping pipeline would accept) | **16** | §4.3 predicate (gate #4 replayed: 871 − 855 declared-pair survivors = 16) |
| **D. cross-family edges after the gate AND restricted to real code targets** | **16** (the 3 markdown rows are the only non-code survivors, and they come from the post-gate derived writer) | §4.3 |
| **E. edges that are a genuine file-level hand-off** (bridge-evidence-bearing, any path class) | **20** | `SELECT COUNT(*) … WHERE is_cross_language=1` |
| **F. …of which neither endpoint is a fixture/doc/test** | **0** | join `brain_file.relative_path`; 2 rows have a `src/` end, **0** have both ends in `src/` |
| **G. unresolved relative imports** (the other quantity the record conflates with this one) | **1,718** rows / **1,408** distinct `(file,import_path)` / **485** distinct specifiers — and **0** when restricted to specifiers that name a file extension | `brain_import WHERE (import_path LIKE './%' OR '../%') AND resolved_symbol_id IS NULL` |
| **H. unresolved relative imports restricted to `src/`** | **215** rows / **186** distinct `(file,path)` | same + `f.relative_path LIKE 'src/%'` |

**Conclusion: 1,182 / 1,186 / 1,187 / 1,191 do not reproduce under ANY definition I could construct,
and they were never a hand-off count.** They were the persister's both-languages-known population
on a store 10 k edges larger than the current one. The number is **withdrawn** — `T5-CROSS-LANGUAGE-
VERDICT.md:101` already says it must never be quoted again, and I confirm that verdict from the
data. The honest denominator replacement is **871** (out of scope for RQ-3 because it is a label
boundary, not a bridge) or **0** (real product hand-offs), and the only defensible target metric is
"real hand-offs marked", which is currently **0**.

**Why T4's four numbers are unreconcilable**: the record never stored the SQL, only the result. Two
of the variants (`1,182`, `1,186`) are consistent with `COUNT(DISTINCT …)` and `SUM()` over
*different* store snapshots taken mid-reindex — the campaign's own `WAVE1-NEW-DEFECTS.md` records
`e29859365` ("vector count read mid-reindex") as a precedent for exactly that failure mode. I cannot
prove which; I can prove none of them is a count of hand-offs, which makes the dispute moot.

---

## 6. Per-language-pair depth matrix

### 6.1 What the code can mark today — enumerated from the DETECTORS

| mechanism | source lang(s) the detector accepts | target lang(s) it can produce | how the pair is decided |
|---|---|---|---|
| `import-path` | any, if `brain_import.import_path` resolves to a project file (`cross-language-evidence.ts:438-553`) | any, as long as family differs | resolved **file path** from the source file's own import row. Module paths can be declared (`readDeclaredModulePaths:750`) for go/python/ts aliases; directory imports expand for `go, python, java, kotlin, scala, csharp, ruby, php, rust` (`:514`) |
| `include-chain` | any with includes (`:627-660`) | any reachable through ≤8 hops / ≤400 files | transitive include closure, bare-basename routing |
| `ffi` | **csharp** (DllImport/LibraryImport), **rust** (no_mangle/export_name), **c/cpp/objc** (`extern "C"`), **python** (ctypes/cffi/CDLL), **js/ts** (napi/.node), **swift** (@_silgen_name/@_cdecl), **julia** (ccall), **go** (import "C") — `cross-language-bridges.ts:685-702` | **c, cpp, rust, zig, objective-c, csharp, swift, go, julia** only (`NATIVE_LANGS`, `:706`) | exact name, far side must be declared in EXACTLY ONE file (`:775-777`) |
| `subprocess` | any whose symbol body contains spawn/exec/subprocess/os.system/child_process (`:555`) | any project file whose path/basename a **quoted literal with a script extension** names (`SCRIPT_EXTS`, `:560`) | path literal → project file (`:640-660`) |
| `http-contract` | **csharp** attributes, **js/ts** router calls, **python** flask/fastapi, **java/kotlin/scala** mapping, **dart** shelf, **go** mux — `:801-814` | the languages in `ROUTE_REQUESTS` (`:817-824`): js/ts/tsx/jsx/vue/svelte, python, csharp, dart, java, kotlin | **exact normalized path literal equality** |
| `generated-code` | any file matching the filename conventions (`:391-402`) or carrying a marker (`:406-412`) | the sibling whose stem matches | filename convention or generator hint, unique-in-project |

### 6.2 The matrix, measured

Language population of this repo: **52 languages present** (`SELECT COUNT(DISTINCT language) FROM
brain_file`), **217,481 symbols**, dominated by typescript 131,134 / json 46,339 / markdown 29,437 /
graphql 4,203 / javascript 2,441 / bash 1,278 / python 742 / yaml 741 — with 43 of the 52 languages
under 100 symbols. **34.8 % of "symbols" are JSON keys + markdown prose.**

Pairs that actually carried an edge anywhere in this store (families collapsed, n=871):

Composition of the 871 by **source-file class** (the party that owns the edge):

| source path class | n |
|---|---|
| `script/` | 712 |
| `test/` + `validation/` | 140 |
| `src/` | 17 |
| `docs/` | 2 |

and by **evidence** — only 20 of the 871 carry any `bridge_mechanism` at all:

| `bridge_mechanism` | n |
|---|---|
| `(none)` — no evidence, bare name-resolution rows | **851** |
| `subprocess` | 14 |
| `import-path` | 2 |
| `http-contract` | 2 |
| `generated-code` | 1 |
| `ffi` | 1 |

So **97.7 % of the cross-family population (851/871) is evidence-free.** The population is not a
hand-off graph; it is the residue the gate's declared-pair exemption keeps (§4.2, gate #4).

| pair | n | verdict |
|---|---|---|
| typescript → javascript | 732 | real? **no** — same module graph, α-collapsed family; also a declared bridge pair |
| javascript → typescript | 68 | real? no — same reason |
| typescript → graphql | 32 | declared bridge pair, name-resolution only |
| scala → java | 18 | declared bridge pair (JVM interop), name-resolution only |
| typescript → bash | 6 | **fake** — markdown/code-block subprocess literal (see §4.3) |
| graphql → javascript / typescript | 5 | declared pair, name-resolution only |
| markdown → typescript | 3 | **fake — documentation name collision** |
| python → csharp | 2 | **fake** — fixture (HTTP fixture, `bridges/api/`) |
| python → typescript | 2 | **fake** — fixture (subprocess fixture) |
| csharp → c | 1 | **fake** — fixture (FFI fixture) |
| python → protobuf | 1 | **fake** — fixture (generated-code fixture) |
| typescript → python | 1 | **fake** — fixture (subprocess fixture) |

**Languages with ZERO cross-language participation, out of the 52 indexed:** 41.
They include every language with a real plural-language story — `rust` (5 files), `go` (7), `kotlin`
(2), `swift` (1), `dart` (2), `ruby` (5), `php` (8), `elixir` (4), `erlang` (3), `haskell` (3),
`clojure` (3), `julia` (2), `fsharp` (1), `zig` (1), `nim` (1), `solidity` (2), `terraform`/`hcl`
(5), `lua` (5), `r` (4), `scala` is the only exception at 18 edges, `c` at 1. The 11 that do
participate are typescript, javascript, graphql, scala, java, python, bash, markdown, csharp,
protobuf, c.

**Depth ceiling implied by the detectors, not the docs:** the only pair with a *structural*
(not name-) mechanism that scales is **C/C++ via `include-chain`** — proven at 904 rows on
aspnetcore. Every other mechanism needed exactly the same 3 preconditions to fire at scale, and
none of them met them on any corpus here.

---

## 7. DEFECTS

| id | severity | file:line | measurement | what it is |
|---|---|---|---|---|
| **XL-1** | **CRITICAL (pitch)** | `src/ast/cross-language-bridges.ts:839` (`deriveHttpContract`), route composition absent | aspnetcore has **541** `[HttpGet/…]` route definitions and **7** `fetch(`/`axios` request sites; detector output **0 rows** | The detector compares *exact normalized path literals*. ASP.NET attribute routes are relative to a controller template (`[Route("api/[controller]")]` + `[HttpGet("{id}")]`), so definition and request never share a literal. **No endpoint-resolution step (controller template ∘ action template) exists anywhere in the file.** This is the single biggest missing bridge. |
| **XL-2** | **HIGH** | `src/ast/cross-language-bridges.ts:414-525` (`deriveGeneratedCode`), conventions at `:391-402` | aspnetcore has **16** `.g.cs`/`.Designer.cs`/`.pb.cs` files, **25** `.proto` files, **6** files with generator markers; detector output **0 rows** | `GENERATED_CONVENTIONS` covers `_pb2.py`, `.pb.go`, `.pb.js/ts`, `.g.dart`, `.Designer.cs`, `.g.cs`, `.g.ts/js` but the C# protobuf convention in this corpus is `FooGrpc.cs`/`*.pb.cs`, and the sibling lookup is same-directory-only (`:470-480`). A generated file whose schema lives two directories up is unreachable. |
| **XL-3** | **HIGH (correctness of the count)** | `src/ast/cross-language-bridges.ts:567-627` (`deriveSubprocess`), scan at `:575-585` | **3 rows** in this repo bind a **markdown** `code_block.bash` / `code_block.ts` symbol to a `src/`/`script/` symbol as `subprocess` hand-offs: `docs/index-integrity/WAVE3-NEW-DEFECTS.md:452` (source symbol `code_block.bash`, line 452) → `src/ast/engine.ts:wasmCleanupHooked` and → `src/project/schema.ts:ProjectID`; `validation/m14/proposals/clean-residual-gate-collapse-flag.md:60` → `script/m14/incoming-gate.ts:bbDumpTruncated` | The detector greps `brain_symbol.source_text` for `spawn/exec/…` and resolves quoted literals, with **no check that the symbol's FILE is code**. A fenced code block demonstrating `execFileSync("npx", ["tsx", "bin/bb", …])` inside a *documentation file* is stored as a product hand-off. This is the documentation-name-collision fake-binding class RQ-3 exists to remove, and it occurs inside `docs/index-integrity/` — the directory that declares the class fixed. |
| **XL-4** | **HIGH** | `src/ast/cross-language-evidence.ts:361` runs AFTER `applyP02BindingGates` (`parallel-indexer.ts:8130`), and `cross-language-bridges.ts:268` writes with no re-application of the gate | **16** cross-family rows survive that violate gate #4's own declared policy; all carry `xlDerived=1` | Two writers with **different admission policies** own the same two columns. Gate #4 declares non-`P02_BRIDGE_PAIRS` language pairs to be name coincidences; the derived-bridge writer marks 16 of them (`typescript→bash` 6, `markdown→typescript` 3, `python→csharp` 2, `python→typescript` 2, `csharp→c` 1, `python→protobuf` 1, `typescript→python` 1). A consumer honouring `P02_BRIDGE_PAIRS` and a consumer reading `is_cross_language` disagree about 16 edges. |
| **XL-5** | **MEDIUM** | `src/ast/cross-language-evidence.ts:109-121` (the `include-chain` doc-comment) vs `validation/cross-language-fixtures/bridges/verify.mts:145` | `FIRED = ["generated-code","subprocess","ffi","http-contract"]` — **`include-chain` has no fixture**; its only gate (`validation/index-integrity/verify-backbone.ts:334`) asserts merely that the population is non-empty | The mechanism producing **929 of the 930** cross-family edges on the only real repo where anything fires is the one the fixture suite does not exercise. The four covered mechanisms together produce **18** rows, all under `validation/`. Coverage is inverted with respect to production weight. |
| **XL-6** | **MEDIUM** | `src/ast/cross-language-evidence.ts:583-611` (`resolveChainSpecifier`) + `:623-624` bounds | 904 include-chain rows on aspnetcore; depth bound `INCLUDE_CHAIN_MAX_DEPTH = 8`, file bound `400`; `chainDepthExhausted` is counted at `:640` but **never returned** in `CrossLanguageEvidenceOutcome` | A declared bound whose exhaustion counter is discarded. A reader of the outcome cannot tell a complete closure from one truncated at depth 8. |
| **XL-7** | **MEDIUM** | `src/ast/cross-language-intelligence-persister.ts:231-233` + the 1,191 comment at `:212-221` | The 1,191 population is `source.language !== target.language` with both labels known — a **label-boundary** count, re-labelled throughout `docs/` as "real hand-offs that exist" (`REQUESTS.md:26`, `CAMPAIGN-STATE.md:92`) | A denominator crossed a definition boundary between code and docs. The comment itself says "genuinely different languages"; the request register says "real hand-offs". The live re-derivation is **871**, and **0** of them are product hand-offs. |
| **XL-8** | **LOW** | `src/ast/cross-language-intelligence.ts:44-76` (23-value `CrossLanguageRelationType` enum) vs `src/ast/cross-language-evidence.ts:101-131` (6-value closed vocabulary) | 23 declared relation types (`api_call`, `message_queue`, `data_transfer`, `ffi_binding`, `kmp_expect_actual`, `openapi_spec`, …); **0** are produced by the shipping pipeline | A second, free-text-typed cross-language vocabulary exists in the tree and is unreachable from `bb index`. It is the vocabulary `DEFECT-LEDGER.md` I4 records as the reason the persister wiring was refused. It is dead weight a reader will mistake for implemented depth. |
| **XL-9** | **LOW** | `src/ast/parallel-indexer.ts:4056-4065` (`NON_CODE_LANGUAGES` from `analysis-exclusions.ts:112-117`) | This repo: 130,255 rows refused; aspnetcore 89,877; bettercap 32,629; SampleApp 307,290 | **Not a defect — recorded as the positive control.** The non-code target guard works and the named collisions (bash `cat`/`head`/`tail`/`dirname`/`echo` → TS, markdown `Number` → TS) measure **0** in the live store. |

### Severity summary

- 1 CRITICAL: the product's advertised bridge (HTTP contract) cannot fire on the canonical corpus.
- 3 HIGH: generated-code misses the real C# convention (XL-2); a post-gate writer emits 3
  doc-collision fake bindings and 16 policy-violating pairs (XL-3, XL-4).
- 4 MEDIUM: XL-5, XL-6, XL-7, XL-10. 2 LOW: XL-8, XL-9.
- **XL-1 and XL-5 together are the pitch**: the mechanism the product would have to lean on
  (HTTP contract across services) cannot fire, and the mechanism that does fire
  (include-chain) is the single one no fixture covers.
- **1 confirmed-good**: XL-9, the fake-binding guard, is real and effective for its declared class.

---

## 8. What I could NOT verify

1. **Whether the 1,191/1,182/1,186/1,187 variants are reproducible at all.** They were measured on a
   store snapshot (7,346 files / 215,525 symbols / 783,725 edges) that no longer exists. The
   current store is 7,383 / 217,481 / 775,926. I could not locate the SQL that produced them; only
   the result is on disk. **I did not attempt to reconstruct the old store** — that would require a
   reindex, which this lane forbids.
2. **Whether the aspnetcore / SampleApp / bettercap DBs are current.** bettercap and SampleApp carry
   **no `last_cross_language_phase` row at all**, so their 125 and 1,769 `name-resolution` rows are
   pre-fix artefacts and I cannot date them. The `is_cross_language` counts I quote for those two
   are what is stored, not what the current pipeline would produce.
3. **Whether `CrossLanguageIntelligence` + its persister would produce more hand-offs if wired.**
   `DEFECT-LEDGER.md` I4 records that the wiring was attempted on a copy and REFUSED with measured
   evidence (both writers stamp the same identity tuple; the persister overwrote all 18 evidenced
   pairs and did not complete, 215,526 failures). I read that record but **did not re-run the
   attempt**; I confirm only that the persister is not imported by the indexer
   (`grep` for `cross-language-intelligence-persister` shows one importer,
   `cross-language-intelligence.ts` itself, and the indexer references it only in a comment at
   `parallel-indexer.ts:48`).
4. **Any language pair outside the 7 corpora I censused.** I inspected the top 45 project DBs by
   size out of 1,070 directories. A real polyglot corpus could exist in the tail; the census
   filter (≥2 code languages with ≥500 symbols) would have found it in the top 45 by size, which
   is where any indexed corpus of consequence lives, but I did not scan all 1,070.
5. **No Android tree exists on this machine.** The brief asked about Kotlin+Java+C++; the indexed
   population here is kotlin 2 files / java 15 files, i.e. fixtures. Not available.
6. **Depth of the `ffi` detector on a real FFI corpus.** Its only live population is the
   4-file fixture under `validation/cross-language-fixtures/bridges/native/`. No real repo on this
   machine exercises DllImport/P-Invoke or cgo with a matching far-side definition, so its
   precision on real code is **NOT MEASURED**.
7. **`subprocess` precision at scale.** 14 rows on this repo, 12 of them `script/m14/*` shell
   scripts. The corpus contains no application-scale process-spawn graph (e.g. a Node service
   driving Python workers), so its behaviour on a real hand-off is **NOT MEASURED** beyond the
   fixture.
8. **Whether the 3 markdown rows would survive a reindex.** They are `xlDerived = 1` rows written by
   the current derivation code against the current markdown symbols, so they *should* reproduce —
   but I cannot run `bb index` in this lane to confirm. If they do reproduce, XL-3 is a shipping
   defect; if they are stale artefacts, it is a historical one. **NOT VERIFIED either way.**

---

## Appendix — the commands

```bash
DB='file:<corpus-root>/.bb/projects/1d3d57103be91b8f9716d70199fe28a3f39245d9/brain.db?mode=ro&immutable=1'

# flagged population and mechanisms
sqlite3 "$DB" "SELECT is_cross_language, COUNT(*) FROM brain_relationship GROUP BY 1;"
sqlite3 "$DB" "SELECT COALESCE(bridge_mechanism,'(null)'), COUNT(*) FROM brain_relationship
               WHERE is_cross_language=1 GROUP BY 1 ORDER BY 2 DESC;"

# path class of the flagged population
sqlite3 "$DB" "SELECT CASE WHEN sf.relative_path LIKE 'src/%' THEN 'src' ELSE sf.relative_path END, COUNT(*)
               FROM brain_relationship r
               JOIN brain_symbol ss ON ss.id=r.source_symbol_id JOIN brain_file sf ON sf.id=ss.file_id
               WHERE r.is_cross_language=1 GROUP BY 1;"

# cross-family population (both labels known, families collapsed)
sqlite3 "$DB" "SELECT COUNT(*) FROM brain_relationship r
               JOIN brain_symbol ss ON ss.id=r.source_symbol_id JOIN brain_file sf ON sf.id=ss.file_id
               JOIN brain_symbol ts ON ts.id=r.target_symbol_id  JOIN brain_file tf ON tf.id=ts.file_id
               WHERE COALESCE(sf.language,'')<>'' AND COALESCE(tf.language,'')<>''
                 AND sf.language <> tf.language;"

# gate refusals (proves the guard ran)
sqlite3 "$DB" "SELECT json_extract(metadata,'\$.bindingPolicy'), COUNT(*) FROM brain_relationship
               WHERE json_extract(metadata,'\$.bindingPolicy') IS NOT NULL GROUP BY 1;"

# fake-binding probe: bash builtins as target
sqlite3 "$DB" "SELECT ts.name, COUNT(*) FROM brain_relationship r
               JOIN brain_symbol ss ON ss.id=r.source_symbol_id JOIN brain_file sf ON sf.id=ss.file_id
               JOIN brain_symbol ts ON ts.id=r.target_symbol_id  JOIN brain_file tf ON tf.id=ts.file_id
               WHERE ts.name IN ('cat','head','tail','dirname','basename','echo','cp','ls')
                 AND sf.language<>tf.language GROUP BY 1;"

# language census per project (the polyglot search)
du -s ~/.bb/projects/*/brain.db | sort -rn | head -45
sqlite3 "file:<proj>/brain.db?mode=ro&immutable=1" \
  "SELECT f.language, COUNT(*) FROM brain_symbol s JOIN brain_file f ON f.id=s.file_id
   GROUP BY 1 ORDER BY 2 DESC LIMIT 12;"

# aspnetcore cross-family census (THE number)
sqlite3 "file:<corpus-root>/.bb/projects/c5afae0c03be51447161b2dd36e59d49e4484f5d/brain.db?mode=ro&immutable=1" \
  "SELECT sf.language||'->'||tf.language, COUNT(*) FROM brain_relationship r
   JOIN brain_symbol ss ON ss.id=r.source_symbol_id JOIN brain_file sf ON sf.id=ss.file_id
   JOIN brain_symbol ts ON ts.id=r.target_symbol_id  JOIN brain_file tf ON tf.id=ts.file_id
   WHERE sf.language <> tf.language GROUP BY 1 ORDER BY 2 DESC;"
```

Scratch: `.xlwork/` (candidate list + census transcript) — not a deliverable.

---

## 9. Postscript — the residual, quantified (added after the first pass)

Section 4 closed at 16 gate-violating rows. That number is correct for the gate's own predicate, but
it understates the residue by two orders of magnitude once the gate's **exemption** is subtracted
rather than its refusals. Gate #4 does not refuse `typescript|javascript` — it is a declared bridge
pair (`P02_BRIDGE_PAIRS`, `parallel-indexer.ts:3986-4004`). So the 732 `ts→js` and 68 `js→ts` rows
are *retained by policy*, and inside them sits the same name-collision class under a different mask:

| measurement | value |
|---|---|
| `src/` symbol → `script/`+`validation/` symbol, any flag | **1,918 rows** |
| …of those, `src/` → non-test-script, confidence ≥ 0.85 | 571 |
| …example | `src/mcp/tools/bb_edit/handler.ts` `calls` → `validation/tools/bb_edit/external-repo/probe-e1-offset-units.mjs` at **confidence 0.9**, `bindingBasis = r1-qualified-name` |
| …example | `src/ast/project-index.ts` `instantiates` → `script/m14/tmp/groovy-build-compare.mjs` at **confidence 1.0** |

These are the documented `name-resolution` collision class (a `.mjs` probe script happened to declare
a symbol with the same name as a production function), and they survive the gate because the pair is
`ts→js`. They are **not** marked `is_cross_language` (the evidence pass never fired on them, and
`is_cross_language` is therefore *more* honest than the raw graph). But any read surface that swings
on `language` rather than on `is_cross_language` sees them, and `bb_graph` traverses them.

**The consequence for the pitch is the same and the direction is opposite:** the mechanism the
product uses to *remove* fake bindings (the gate) is also the mechanism that *creates* the only
large population that looks cross-language (the exemption). On this repo, 851 of 871 cross-family
edges are that residue. Removing the exemption would collapse the cross-language graph to the 20
evidenced rows; keeping it means 97.7 % of what a language-pair query returns is noise.

### Additional defect: XL-10

| id | severity | file:line | measurement | what it is |
|---|---|---|---|---|
| **XL-10** | **MEDIUM** | `src/ast/parallel-indexer.ts:3986-4004` (`P02_BRIDGE_PAIRS`), exemption applied at `:4118-4140` | **1,918** `src/`↔`script/`+`validation/` rows survive, 571 of them at confidence ≥ 0.85 `src/`→non-test-script; **851/871** cross-family rows carry no `bridge_mechanism` | The ts↔js exemption exists for the real TS/JS module graph. It also exempts the whole `src/` ↔ throwaway `.mjs` probe-script population, which is the same name-collision class the gate refuses elsewhere. A declared-pair allowlist cannot distinguish `import "./widget.js"` from a minified probe script's local `function handler()` — and it does not try. |

This does not change the verdict: the cross-language graph is **20 evidenced rows (0 real product
hand-offs)**, and the 871-row boundary population is 97.7 % evidence-free.
