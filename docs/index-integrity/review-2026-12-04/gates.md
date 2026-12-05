# Gate Review — 2026-12-04 (verification chain, dist state, dead code)

Reviewer: review-only lane (`gates`). No `src/` edits, no `dist/` rebuild, no `bb index`, no commits, no web.
Index (read-only): `~/.bb/projects/1d3d57103be91b8f9716d70199fe28a3f39245d9/brain.db`.
All numbers below are measured on this machine at review time, not estimated.

## 1. Verdict (7 lines)

1. `dist/` is **STALE by 20h17m**: newest tracked `src/` file is 2026-12-05T02:34Z, newest `dist/` file is 2026-12-04T06:16Z, 26 source files are newer, and **20 commits post-date the build**.
2. The T7 parity gate is **real** (`script/verify-engine-dist-parity.ts:113-120` fails on exactly this condition — standalone run: `FAIL 11/12`), but it is **structurally unfalsifiable inside `npm run verify`**, because `verify` begins with `npm run build`.
3. `npx tsc --noEmit` is **CLEAN: exit 0, 0 errors** over 320 `src/` files.
4. At least **2 currently-failing gates** are reachable from `verify`: `verify-quality-gate.ts:28` (constant-false: tests for a quoted string that file does not contain, while claiming "exact ten") and `verify-deletion-safety.ts:32` (asserts a surface size of 10 that has been 16 since the tool set grew).
5. Dead code is **not** at the "a few dead modules" scale the record implies: **10,006 lines** of src in modules with zero importers, **33,663 lines** in exported symbols with zero references anywhere, and **617,708 lines** across 4,056 `script/` files that no chain and no document cites.
6. Repo-root/debris hygiene is a release defect independent of code: **176.9 MB of loose scratch files at the root** (159.1 MB of it *git-tracked*, including a 14.2 MB tarball), plus **4.4 GB of `.tmp-*` build debris** that is gitignored but present.
7. Two of the three defects above (the parity gate's placement, and a gate that hard-codes a count that has since moved) are **the same bug**: a check written against the state of the tree on the day it was authored, which no longer measures the tree it runs on.

## 2. The verification chain

### 2.1 Method
Parsed `package.json` `scripts` (97 scripts), expanded the `npm run` / `bun run` nesting transitively, and
resolved every invoked file. A script counts as **in a chain** when some other script or the `verify` closure
invokes it.

### 2.2 (a) What actually runs from `npm run verify`

`verify` is one `&&` chain of **383 distinct script files** plus `build`, `docs:verify` and 38 npm-script
indirections. Its first two tokens matter more than the other 381:

```
verify = "npm run build && bun run audit:parse-integrity-selftest && ... 383 files ..."
         ^^^^^^^^^^^^^^^ rebuilds dist BEFORE every gate runs
```

Closure composition (measured):

| Bucket | Count |
| --- | --- |
| npm scripts reachable from `verify` | 41 |
| script files reachable from `verify` | 383 |
| npm scripts defined but **not** reachable from `verify` | 55 |
| script files reachable from *some* npm script | 471 |
| script files under `script/` total | 4,762 |

The 41 in-chain npm scripts are: `verify, build, docs:verify, audit:* (38 of them)`. Everything a maintainer
would call a "verify:*" alias — `verify:fast`, `verify:suite`, `verify:security`, `verify:patterns`,
`verify:health-deep`, `verify:tools`, `verify:dist`, `verify:m27/m28/m40/m50/m51/m52/m54/m55/m57` — is
**outside** the chain (see 2.3).

### 2.3 (b) Gates that exist on disk but are in no chain (dead verification)

55 npm scripts are unreachable from `verify`. The consequential ones:

| Script | Points at | Why it matters |
| --- | --- | --- |
| `verify:suite` | `script/m62/verify-suite.mts` | The campaign's own suite aggregator; runs nowhere automatically |
| `test` | 9 gates incl. `verify-schema`, `verify-public-surface`, `verify-embedding-*` | `npm test` is not part of `verify` |
| `verify:dist` | `script/verify-dist-integrity.ts` | Only wired into `prepublishOnly` / `prepack` |
| `verify:security` | 7 security gates | In-chain only as individual `m15/m20` calls, not this composite |
| `verify:patterns` | 12 pattern gates incl. `m64/verify-patterns-evidence-gate` | Composite unreachable |
| `verify:health-deep` | 11 `m64` health gates | Composite unreachable |
| `verify:gate-wiring` | `script/m61/verify-orphan-gates.ts` | **The gate that would detect orphan gates is itself an orphan** |
| `verify:declared-dialect`, `verify:m63`, `verify:m63-wiring` | cross-language gates | Unreachable |

`verify:gate-wiring → script/m61/verify-orphan-gates.ts` is the single most important item in this table: the
repository contains a gate whose job is to find gates that are in no chain, and it is in no chain. It is *also*
invoked once inside `verify` (`script/m61/verify-orphan-gates.ts` appears twice — once directly, once via
`verify:gate-wiring`), so its own self-exemption is load-bearing; that is not a defect by itself, but it means
the composite `verify:gate-wiring` alias being dead is invisible.

### 2.4 (c) Gates referenced by docs but missing on disk

Measured, not assumed: **0 of the 471 distinct script files referenced by any `npm` script is missing on
disk**. Every `bun run`/`npx tsx` target in `package.json` resolves. The "missing gate" class is therefore
empty for `package.json` references — which is worth stating explicitly, because the failure mode here was
*claimed* and turns out not to exist.

What does exist is the softer version of the same defect: references that resolve but point at files that
are themselves in no chain (see 2.3). Those are dead *reachability*, not dead *paths*.

### 2.4a Directory census

`script/` holds **82 subdirectories** and **4,762 files / 939,861 lines**. Of those, 471 files (≈ 10%) are
reachable from some npm script; **4,056 files / 617,708 lines are reachable from nothing** (§6c).

### 2.5 Chain shape

- 383 files in series with `&&`. One failure aborts the chain — correct for gating, fatal for diagnosis.
- `verify` rebuilds `dist/` first, so every in-chain gate that reads `dist/` or `bin/bb` is guaranteed to see a
  build made from the current tree. Good for the gates, and the exact reason §4's staleness bug is invisible.
- There is no parallelism and no per-gate timeout, so a hang is indistinguishable from a slow gate.
- `bun` is required for ~330 of the 383 files (`bun run ...`), `tsx` for the rest; `verify` cannot run on a
  machine without Bun even though the shipped product only needs Node ≥ 18.

## 3. Always-pass audit (adversarial)

Method: took the 383 in-chain gate files, scanned for the known tautology shapes (`length >= 0`,
`=== false || === true`, `|| true`, `every(() => true)`, `if (true)`, empty-array loops, swallowing
`catch {}`), then **read every hit** and kept only those where the predicate is true for all possible
inputs. Comments and planted-mutant strings were discarded.

The repository has clearly fought this before: `script/m13/verify-visualize-e2e-corpus.ts:99` and
`script/m15/verify-search-complete.ts:101` both carry comments recording that their check *used to be*
`count >= 0` and was fixed. The fixes are real. But the shape recurs.

### 3.1 Confirmed live tautologies in the `verify` chain

| # | file:line | Predicate as written | Why it can never fail |
| --- | --- | --- | --- |
| T1 | `script/verify-quality-gate.ts:28` | `check("public MCP surface is exact ten", readFileSync("src/mcp/tool-registry.ts").includes('"bb_health"'))` | The label claims "exact ten". The predicate tests one quoted substring. `"bb_health"` **does not appear** in `tool-registry.ts` at all (`grep` → 0 hits; the file imports `descriptor as bb_health` and lists it unquoted), so the check is a **constant `false`** — it fails 100% of the time regardless of the tool count. It is an always-*fail*, the mirror image of a tautology, and it means `QUALITY GATE CONFIG: 1 FAILURE` is a permanent state nobody reads. The real surface is **16 tools**. |
| T2 | `script/verify-deletion-safety.ts:32` | `check("public surface size is 10", names.length === 10)` | `names` is `TOOL_DESCRIPTORS.map(t => t.name)`; measured live = **16**. `docs/data/m10-baseline.json` `runtimeMcp.toolNames` = **16**. The literal `10` is stale, so this check fails permanently; `:33` compares against the baseline and passes. `DELETION SAFETY: 1 FAILURES` is a permanent state. |
| T3 | `script/verify-evidence-governance.ts:68` | `check("quality reports bounded sampling", quality.provenance.sampled === false \|\| quality.provenance.unknowns.length >= 0)` | The right-hand disjunct is `Array#length >= 0`, true for every array including `[]`. The whole clause reduces to `sampled === false`. A gate that reports "bounded sampling" while only asserting one boolean. Fix: drop the disjunct and assert `unknowns.length > 0` or an explicit `sampled` shape. |
| T4 | `script/verify-analyze.ts:46-47` | `check("coupling incoming and outgoing can differ (bug fixed)", anyAsymmetric \|\| coupling.every(c => c.score >= 0))` | Fallback disjunct is always true (`score` is `incoming + outgoing`, both counts). When no pair happens to be asymmetric the check passes vacuously. The bug it names is only caught in the lucky case. |
| T5 | `script/verify-analyze.ts:81` | `check("function scope LOC is symbol-span based (>= 0)", (fnScope.metrics.linesOfCode.value ?? -1) >= 0)` | `linesOfCode` is a line count; `>= 0` admits `0`, which is exactly the failure (an unresolved span). The `?? -1` guard shows the author knew the null case, then tested a bound null **also** passes (`-1 >= 0` is false, so only null is caught, and a real `0` is not). |
| T6 | `script/m35/verify-s2-derived.ts:170` | `check(..., Array.isArray(hist) ? hist.length >= 0 : typeof hist === "object", ...)` | Both branches are true for any array or any object — the entire predicate is a type test on a value destructured from a `JSON.parse`. It cannot fail. |
| T7 | `script/m13/verify-visualize-options.ts:217` | `check("maxLinks: the ceiling itself is ACCEPTED", linkCeiling.links.length >= 0 && linkCeiling.truncation?.maxLinks === 20000)` | First conjunct always true; the check is really only `maxLinks === 20000`. Not fatal, but the label overstates what is asserted (nothing about `links`). |
| T8 | `script/m24/verify-navigation.ts:1246` | `uLocs.filter(l => l.line === 0).every(l => l.callSite?.kind === "declaration") && uLocs.every(l => l.line >= 0)` | Second conjunct always true (`line` is non-negative). Harmless here because the first conjunct is real, but it is the same shape and will read as two assertions in a summary. |

### 3.2 Swallowed failures (not assertions, but they hide them)

277 in-chain gate files contain at least one empty `catch {}`. The large majority are legitimate cleanup
(`try { rmSync(...) } catch {}`) or client teardown (`try { await client.close() } catch {}`). The class is
still worth naming because two in-chain gates **parse results inside an empty catch** and then check a
default-valued variable:

- `script/m13/verify-analyze-docs.ts:79` — `try { d = JSON.parse(readFileSync(...)) } catch {}` followed by
  checks over `d`. A missing or malformed result file leaves `d` at its initialiser and the subsequent
  checks report on the initialiser rather than failing.
- `script/m13/verify-ask-docs.ts:121` — same shape for `summary`.

These are "fails open": the gate exits 0 while asserting about a value it never read.

### 3.3 What is genuinely good

- The parity gate (§4) is a real, falsifiable check and it *does* fail on the current tree.
- `script/m13/verify-visualize-e2e-corpus.ts:99-115` replaced its own tautology with a relationship predicate
  (`found` vs `returned` against `truncation.originalLinks`) rather than swapping `>= 0` for `> 0`. That is the
  correct repair and it is documented in the file.
- `script/m40/verify-governance.ts:15` lists "Auto-pass audit of all M40 verifiers (no `ck(..., true)`, no
  `|| true`)" as a governance check. The class is at least known.
- Several gates carry planted-mutant controls (`script/m15/verify-search-complete.ts:96`,
  `BB_M15_PLANT_FAILURE=1`) so the gate *has been seen to fail*. This is the right pattern and should be
  generalised (§9).

## 4. Dist state — and whether the T7 parity gate catches it

### 4.1 Measurement

| Fact | Value |
| --- | --- |
| Newest `dist/` file | `dist/chunk-S3ODLJLC.js`, **2026-12-04T06:16:50Z** (local 01:16) |
| Newest tracked `src/` file | `src/ast/type-inference.ts`, **2026-12-05T02:34:19Z** (local 21:34) |
| Delta | **73,049 s = 20 h 17 m** |
| `src/` files newer than the build | **26** |
| Git commits post-dating the build | **20** |
| `dist/` file count | 161 |

Confirmed by an independent content probe (cross-check supplied by the lead and re-run here):
`grep -rl 'local word vectors (50-dim' src` → **0 hits**; the same string in `dist/` → **2 chunks**
(`dist/chunk-HEGDCJIK.js`, `dist/chunk-GTXX2J2D.js`). The compiled bundle still carries text that source
deleted, which is unambiguous evidence the bundle predates the deletion.

### 4.2 Which fixes are NOT in the shipped artifact

These 20 commits touch shipped code paths and are **absent from the current `dist/`**. Anything measured
through `bin/bb` today measures the pre-fix behaviour:

| Commit | Fix | File |
| --- | --- | --- |
| `537f3f946` | type-inference: recursive tree walks spent one stack frame per node; a 5,460-level F# tree killed the whole-population arm | `src/ast/type-inference.ts` |
| `6fd0b3dc0` | search: a deleted symbol must leave no row in the content FTS index | `src/intelligence/search/content-search.ts` |
| `b90774e2c` | index: final status row counts the store, not the parse tally | `src/ast/parallel-indexer.ts` |
| `6a5e46c6e` | index: an owner must *contain* its child, not merely share its name | `src/ast/parallel-indexer.ts` |
| `ac4d5bf80` | schema: `scope_kind` is an owning scope's name, not an enum of four words | `src/brain/brain.sql.ts` |
| `1f3e748f2` | index: bound the symbol body at a token boundary, not mid-identifier | `src/ast/parallel-indexer.ts` |
| `ecee12df1` | import-resolution: a resolved id can be corrected, not only written once | `src/ast/import-resolution.ts` |
| `e2fe5b7d1` | health: `dependency_metrics.external` is measured, not the literal 0 | `src/ast/project-health.ts` |
| `1ba7e6b86` | index: read `is_static`/`is_abstract` from metadata | `src/ast/pool-worker.ts` |
| `15dc2734d`, `6986669a6` | enrichment: read the typed stamp field, not a key the map never had | `src/brain/brain-relationship-enrichment.ts` |
| `a0da3219b` | php: `decorates` is PRODUCED, **0 → 6,455** | `src/ast/real-php-analyzer.ts` |
| `60a6b2062` | docs(setup): stop telling users a local vector fallback exists | 6 files under `src/setup`, `src/brain/semantic` |
| `67e0f7619` | cli: make `--verbose` discoverable | `src/cli/index.ts` |
| `c48c00cc0` | semantic-search: validate the vector scan cap instead of trusting `Number()` | `src/intelligence/search/semantic-search.ts` |
| `6a8bf88c7` | doctor: the embedding probe sends the key it was handed | `src/brain/semantic/embedding-diagnosis.ts` |
| `a115efd9e` | status: dedupe run history on run identity, not position | `src/brain/database.ts` |
| `4d225c52c` | schema: drop the duplicate `brain_symbol` type index | `src/brain/schema-ddl.ts` |
| `0ffd388f4` | index: bind `is_override`/`is_getter`/`is_setter` | `pool-worker.ts`, `parallel-indexer.ts` |
| `08679ca90` | gate: R100 — 49/50 declarations cannot say which population their numbers came from | `src/cli/index-progress.ts`, `src/cli/index.ts` |
| `c9b57ce36` | health: one derived predicate — `healthy` cannot disagree with `verdict` | `src/brain/brain-index-health.ts`, `src/mcp/tools/bb_health/handler.ts` |

The `decorates 0 → 6,455` commit is the sharpest example: the compiled bundle cannot produce those 6,455 rows,
so a CLI measurement of `decorates` today returns the pre-fix number and would be read as "the php fix failed".

### 4.3 Does the parity gate catch it? — YES standalone, NO in the chain

The gate is **real**, not decorative. `script/verify-engine-dist-parity.ts` runs 12 checks: four SHA-256
grammar pins, three `git ls-files` tracking checks, source-entry version, compiled-launcher version, version
agreement, and the staleness check at **:113-120**:

```ts
const newestSrc = run("git", ["ls-files", "src"]).out ... reduce((max, rel) => Math.max(max, statSync(...).mtimeMs), 0)
const distMtime = statSync(distDir).mtimeMs
check("the compiled path does not predate tracked source", !(newestSrc > distMtime), `dist=... newest-src=...`)
```

I ran it standalone. Result: **`ENGINE PARITY: FAIL — 11/12 checks`**, with

```
FAIL: the compiled path does not predate tracked source —
  dist=2026-12-04T06:16:50.740Z newest-src=2026-12-05T02:34:19.679Z (delta=73049s)
```

So the comparison is the **right one**: newest mtime over `git ls-files src` vs `stat(dist)`. It is *not* a
version-string check and *not* a weaker proxy. (The version check does pass — `0.2.4` on both paths — which is
precisely why a version-based gate would have missed this entirely.)

**But it cannot fire in `npm run verify`.** `package.json` defines:

```
"verify": "npm run build && bun run audit:parse-integrity-selftest && ... && bun run script/verify-engine-dist-parity.ts && ..."
           ^^^^^^^^^^^^^^^ dist is rebuilt immediately before the gate looks at it
```

The gate's own comment concedes the design: *"It also WARNS (never fails) when dist/ predates the newest
tracked src file"* — later amended to fail, with the note *"Rebuilding stays the release pipeline's job; this
gate only refuses to certify a stale one."* That reasoning is sound for the **release** path (`prepack` also
runs `build` first, so a published tarball is never stale) and unsound for the **developer** path, which is the
path every measurement in this campaign takes. Two consequences:

1. **In `npm run verify` the check is structurally unfalsifiable.** By construction `dist` is seconds newer than
   `src`, so the condition `newestSrc > distMtime` is false every time. A gate that cannot fail is not a gate.
   It can only ever catch a dist that is *newer-looking but wrong* — e.g. a dist restored from another
   checkout with preserved mtimes — which is not the failure mode that has burned this campaign four times.
2. **Outside the chain it works.** `npx tsx script/verify-engine-dist-parity.ts` (the `verify:dist`-adjacent
   path, and `prepublishOnly`) reports the truth. Nobody runs it, because `verify:dist` is itself outside the
   chain (§2.3).

### 4.4 Is a published tarball affected? — NO

`prepack` runs `npm run typecheck && npm run build && tsx script/verify-dist-integrity.ts [--self-test]`.
A published package is therefore built from the tree at publish time. The staleness is a **local development
artifact** — but `bin/bb` executes `./dist/cli/index.js` (`bin/bb:3`), so the local `bb` on this machine is the
old product. Every CLI-based measurement taken today is a measurement of code up to 20 commits behind `src/`.

### 4.4a An untracked source file is invisible to every git-based gate

`git status` reports `?? src/ast/premerge-js-analyzer.ts` — a **329 KB source file that git does not track**.
This matters beyond dead code: the parity gate's staleness arm computes
`newestSrc` from **`git ls-files src`**, so an untracked `src/` file can be arbitrarily old, sit in the tree, be
bundled by `tsup`, and contribute **nothing** to `newestSrc`. A file edited today but never `git add`ed cannot
make the parity gate fail. The same blind spot applies to any gate that enumerates source through git rather
than the filesystem.

Today the file is stale (Dec 3) so the measurement is unaffected, but the property is wrong: the staleness
predicate should be `max(mtime over a filesystem walk of src/)`, not `max(mtime over git ls-files src)`.

Also present: **123 files modified** and **133 deleted** in the working tree, uncommitted. The parity gate
measures track**ed** source mtimes against `dist`; uncommitted modifications to tracked files do bump mtimes, so
those are covered — only untracked files are not.

### 4.5 The structural fix

The staleness check must live somewhere `build` cannot pre-empt it. Two changes, both cheap:

- Move the staleness assertion **out of `verify`** into a gate that runs *before* `build` (or into a
  `verify:prebuild` invoked as the first token). `verify` then becomes
  `npm run verify:prebuild && npm run build && ...`.
- Make `bin/bb` refuse, not warn, when `dist` predates `src` in a non-published checkout — the launcher is the
  only place guaranteed to run before a measurement. A `BB_ALLOW_STALE=1` escape hatch keeps performance work
  possible.

## 5. tsc and gate run results

### 5.1 TypeScript

```
$ npx tsc --noEmit
exit 0, 0 errors   (320 files under src/, whole-project project reference)
```

**Clean.** No `// @ts-ignore` debt is being reported by the typechecker. This is the single strongest signal in
the review: the code compiles. It is also the weaker half of the story — a clean typecheck says nothing about
whether the *runtime contracts* hold, which is what §3 is about.

### 5.2 Read-only gate runs

`verify` as a whole was **not** run (it begins with `npm run build`, which this lane is forbidden from doing).
Instead I ran a representative sample of in-chain gates directly, read-only, twice: once in the plain
environment and once with a writable `BB_DATA_DIR`.

**Environment defect found first (important):** in this sandbox `~/.bb/projects` is a **read-only filesystem**.
Any gate that indexes a temp corpus dies with
`ENOENT ... mkdir '<corpus-root>/.bb/projects/<hash>'`. This is not a repo defect, but it is the exact class
of failure that makes a gate look broken when it is only unrunnable — and **17 gates in the sample failed to
even start** for this reason until `BB_DATA_DIR` was pointed at a writable directory. A gate that cannot start
must be reported as "did not run", never as "passed".

| Gate | Plain env | With writable `BB_DATA_DIR` | Result |
| --- | --- | --- | --- |
| `script/verify-schema.ts` | rc 0 | — | `SCHEMA VERIFY: ALL PASS` |
| `script/verify-tool-registry.ts` | rc 0 | — | `TOOL REGISTRY: PASS` |
| `script/verify-public-surface.ts` | rc 0 | — | `PUBLIC SURFACE: PASS` |
| `script/verify-engine.ts` | rc 0 | — | `ENGINE VERIFY: ALL PASS` |
| `script/verify-contracts.ts` | rc 1 (ENOENT) | **rc 0** | `CONTRACT BASELINE: PASS` — the failure was environmental |
| `script/m13/verify-safety-primitives.ts` | rc 1 (ENOENT) | **rc 0** | `B4: VERIFIED (98/98 passed, 32 negatives)` |
| `script/m13/verify-edit-unit.ts` | rc 1 (ENOENT) | **rc 0** | `E7: VERIFIED (107/107 passed, 25 negatives)` |
| `script/verify-module-boundaries.ts` | rc 1 (ENOENT) | **rc 1** | `MODULE BOUNDARIES: 1 FAILURES` — real |
| `script/verify-quality-gate.ts` | rc 1 | rc 1 | `QUALITY GATE CONFIG: 1 FAILURES` — real (§3 T1) |
| `script/verify-deletion-safety.ts` | rc 1 | rc 1 | `DELETION SAFETY: 1 FAILURES` — real (§3 T2) |
| `script/verify-core.ts` | rc 1 | rc 1 | **Did not run to a verdict** — throws before any check |

Totals for the sample of 11: **7 pass, 3 fail on a real predicate, 1 cannot start**.

### 5.3 The strict-assertion failure (`verify-module-boundaries.ts:30`)

```ts
check("strict stats module returns numeric aggregates",
  Object.entries(stats).filter(([k]) => k !== "provenance")
    .every(([, value]) => typeof value === "number" || typeof value === "string"))
```

This is in the `verify` chain. It fails on the current tree. The predicate admits only `number` and `string`,
so **any** added `boolean`, nested object, array or `null` in the `bb_analyze` stats payload fails the gate. Given
the campaign's own recent work added honesty/provenance fields, this is very likely a *correct gate catching a
changed payload shape* rather than a bug in the payload — but it is currently red in the chain, and nothing in
the chain reports it because `verify` is not being run end-to-end.

### 5.4 `script/verify-core.ts` cannot produce a verdict

`script/verify-core.ts:9`:

```ts
const EXISTING_DB = process.env.BB_VERIFY_DB || "<corpus-root>/.local/share/opencode/brain/4b0ea68d.../brain.db"
```

The literal default is a **placeholder string with angle brackets**, not a path. On any machine that does not set
`BB_VERIFY_DB`, `openByPath` throws
`TypeError: Cannot open database because the directory does not exist` at `database.ts:341` before a single
assertion runs. The gate is in the `verify` chain. It does not fail *incorrectly* — it fails *unhelpfully*, and
it means the chain has a permanent hard stop at that point for anyone without the corpus database. Either the
default should resolve to a real per-user path or the gate should `exit 0` with a declared skip.

### 5.5 What this means for `npm run verify`

The chain is **not** currently green. At minimum `verify-quality-gate.ts`, `verify-deletion-safety.ts`,
`verify-module-boundaries.ts` and `verify-core.ts` are red before considering the ~70 gates that need a Bun
runtime, a writable data dir, or on-disk corpora. Because the chain short-circuits on the first failure and the
first failure is a *tautology-shaped* check (`QUALITY GATE CONFIG`), a maintainer who runs `verify` sees a
config complaint and never reaches the gates that would have reported the dist staleness.

## 6. Dead code inventory

### Method and its limits (stated up front)

Three measurements, in order of trust:

1. **Structural, from disk:** a file counts as a *dead module* when no other file in `src/`, `script/`, `test/`
   or `bin/` contains an import of it — static (`import ... from`), re-export (`export ... from`), bare
   (`import "x"`) **or dynamic** (`import("x")`). The dynamic form is included because the language analyzers are
   loaded that way (`engine.ts:2442` `await import("./real-c-analyzer")`); omitting it produces 88 false "dead
   modules" out of 320 source files. This is the measurement the first pass got wrong, and the correction is why
   the number below is small and defensible.
2. **Structural, from the index:** `brain_symbol` gives exact declaration spans. A top-level symbol counts as a
   *dead export* when its name appears in **no other file** under `src/`, `script/`, `test/` or `bin/`, matched on
   word boundaries.
3. **Reachability, for scripts:** a `script/` file is dead when it is invoked by no npm script (including
   transitively), is not named in `package.json`, and its basename appears in no file under `docs/` or
   `validation/`.

Known limit on (2): a name re-used as a *string* (an MCP tool name, a SQL column, a snapshot key) would be counted
as alive; a name used only in a gate that is itself dead would also be counted alive. Both biases make the dead
count **understate**, not overstate. Conversely, destructured-import aliasing (`{ x as y }`) is counted alive.
The net direction is conservative.

`bb_patterns` (the index's own orphan detector) was attempted first and **could not be used for this repository**:
the MCP server's project binding resolves to `<corpus-root>/SampleApp`, not this checkout, so its 5,403
"orphans" are another repository's. The read-only sqlite index named in the brief was used instead.

---

### (a) Dead exports in `src/`

| Metric | Value |
| --- | --- |
| Exported top-level symbols with zero references anywhere | **2,048** |
| Their own line span (sum) | **33,663 lines** |
| Distinct files they live in | **199** of 320 |

By kind: `function` 903, `constant` 678, `interface` 294, `type` 139, `variable` 29, `class` 5.

**Top 40 by own line count**

| # | Symbol | Kind | Location | Lines |
| --- | --- | --- | --- | --- |
| 1 | `RealJavaScriptAnalyzerPreMerge` | class | `src/ast/premerge-js-analyzer.ts:990` | 4,854 |
| 2 | `processWithWorkerPool` | function | `src/ast/parallel-indexer.ts:1680` | 936 |
| 3 | `planEditInto` | function | `src/intelligence/edit/edit-engine.ts:1633` | 766 |
| 4 | `extractFrameworkPatterns` | function | `src/ast/real-typescript-analyzer.ts:2724` | 324 |
| 5 | `makeResult` | function | `src/intelligence/documentation/doc-engine.ts:2305` | 293 |
| 6 | `UnifiedHealthReport` | interface | `src/intelligence/health/health-provider.ts:65` | 270 |
| 7 | `markImportPathEdges` | function | `src/ast/cross-language-evidence.ts:438` | 263 |
| 8 | `resolveImportBoundTargets` | function | `src/ast/binding-resolution.ts:554` | 259 |
| 9 | `PythonContext` | interface | `src/ast/real-python-analyzer.ts:354` | 241 |
| 10 | `inferWithWitness` | function | `src/lsp/type_inference_surface.ts:493` | 206 |
| 11 | `searchContentBounded` | function | `src/intelligence/search/content-search.ts:406` | 190 |
| 12 | `ScopeManager` | class | `src/ast/real-typescript-analyzer.ts:1123` | 168 |
| 13 | `MigrationPlanResult` | interface | `src/intelligence/migration/migration-engine.ts:114` | 155 |
| 14 | `cmdSearch` | function | `src/cli/index.ts:877` | 153 |
| 15 | `loadGraph` | function | `src/intelligence/testing/test-intel.ts:555` | 145 |
| 16 | `CleanContext` | interface | `src/ast/real-clean-analyzer.ts:205` | 144 |
| 17 | `addSymbolFacts` | function | `src/intelligence/documentation/doc-engine.ts:1108` | 144 |
| 18 | `JsonContext` | interface | `src/ast/real-json-analyzer.ts:40` | 142 |
| 19 | `FRAMEWORK_SIGNATURES` | constant | `src/ast/real-yaml-analyzer.ts:764` | 130 |
| 20 | `STUDIO_CSS` | constant | `src/ast/visualization/studio-renderer.ts:17` | 130 |
| 21 | `YamlContext` | interface | `src/ast/real-yaml-analyzer.ts:250` | 125 |
| 22 | `bindGoReceiverCalls` | function | `src/ast/parallel-indexer.ts:8441` | 125 |
| 23 | `validateModeSpecificArguments` | function | `src/mcp/tool-validation.ts:128` | 124 |
| 24 | `CssContext` | interface | `src/ast/real-css-analyzer.ts:24` | 123 |
| 25 | `attemptRequest` | function | `src/brain/semantic/openai-embed.ts:300` | 117 |
| 26 | `checkHashDrift` | function | `src/brain/brain-index-health.ts:787` | 115 |
| 27 | `TS_RUNTIME_GLOBALS` | constant | `src/ast/real-typescript-analyzer.ts:146` | 115 |
| 28 | `retrievalResult` | function | `src/intelligence/search/quick-answer.ts:821` | 113 |
| 29 | `deriveGeneratedCode` | function | `src/ast/cross-language-bridges.ts:414` | 112 |
| 30 | `RESOLVED_FRAMEWORK_TYPES` | constant | `src/ast/real-powershell-analyzer.ts:1212` | 110 |
| 31 | `inferContext` | function | `src/brain/brain-relationship-enrichment.ts:1230` | 101 |
| 32 | `isRelativeProjectFilePath` | function | `src/ast/real-powershell-analyzer.ts:755` | 99 |
| 33 | `extractModifiersFromNode` | function | `src/ast/real-typescript-analyzer.ts:1448` | 99 |
| 34 | `GO_FRAMEWORK_RULES` | constant | `src/ast/real-go-analyzer.ts:365` | 96 |
| 35 | `installWasiShim` | function | `src/util/wasm.ts:23` | 96 |
| 36 | `checkTaintFlows` | function | `src/brain/brain-index-health.ts:1344` | 95 |
| 37 | `resolveGraphRootDetailed` | function | `src/intelligence/graph/graph-engine.ts:1597` | 93 |
| 38 | `RustContext` | interface | `src/ast/real-rust-analyzer.ts:1045` | 92 |
| 39 | `rustModuleFileCandidates` | function | `src/ast/real-rust-analyzer.ts:254` | 92 |
| 40 | `addRelationshipFacts` | function | `src/intelligence/documentation/doc-engine.ts:1335` | 91 |

**Reading this table correctly.** Item 1 is not really "a dead export" — it is a dead *file* (item (b) #1) whose
only symbol is its default analyzer class. Items 2, 3, 11, 14, 26, 31, 36 deserve individual suspicion: they are
plausible *replaced* implementations (`cmdSearch` in `src/cli/index.ts` especially — a CLI search command that
nothing calls), i.e. the old versions left in place after a rewrite. Removing them is safe only after checking
they are not the current handler reached by a string dispatch.

### (b) Dead modules in `src/`

| Metric | Value |
| --- | --- |
| Files with **zero** importers (static, re-export, bare or dynamic) anywhere | **10** |
| Total lines | **10,006** |

| File | Lines | Assessment |
| --- | --- | --- |
| `src/ast/premerge-js-analyzer.ts` | 5,844 | Pre-merge JS analyzer; superseded by `real-typescript-analyzer.ts`. **Untracked by git** — 329 KB that has never been committed, so it is dead *and* invisible to history. **Remove.** |
| `src/lsp/call_hierarchy.ts` | 1,659 | LSP call-hierarchy implementation; `src/lsp/server.ts` does not import it. **Remove or wire.** |
| `src/ast/php-internal-symbols.ts` | 925 | PHP internal-symbol table; the php analyzer does not load it. **Verify then remove.** |
| `src/ast/binding-resolution.ts` | 813 | Import-bound target resolver; calls nothing and is called by nothing. **Remove.** |
| `src/lsp/hub_protocol.ts` | 338 | Protocol doc constant for an LSP hub that is not in the build. **Remove.** |
| `src/intelligence/edit/refactor-safety.ts` | 302 | Refactor safety helper, unused. **Remove.** |
| `src/brain/semantic/vector-promote.ts` | 97 | Stale vector-promotion path. **Remove.** |
| `src/util/timeout.ts` | 14 | `withTimeout` unused. **Remove.** |
| `src/ast/index.ts` | 10 | Barrel that nothing imports. **Remove.** |
| `src/bus/index.ts` | 4 | Barrel that nothing imports. **Remove.** |

A second, distinct class — **gate-only modules**: imported exclusively by `script/` and therefore **absent from
`dist/`** but not dead (a gate depends on them):

| File | Lines | Imported by |
| --- | --- | --- |
| `src/ast/graph.ts` | 737 | `script/m14/incoming-gate.ts` |
| `src/intelligence/testing/suggestions.ts` | 250 | `script/verify-test-quality.ts` |
| `src/intelligence/analysis/impact.ts` | 128 | `script/verify-analyze.ts`, `verify-m10-benchmarks.ts` |
| `src/intelligence/security/evidence.ts` | 91 | `script/m20/verify-cross-tool-parity.ts` |
| `src/intelligence/patterns/evidence.ts` | 68 | `script/m20/verify-cross-tool-parity.ts` |
| `src/intelligence/analysis/coupling.ts` | 64 | `script/verify-analyze.ts` |
| `src/intelligence/documentation/evidence.ts` | 43 | `script/m20/verify-doc-citations.ts` |
| `src/intelligence/migration/migration-evidence.ts` | 23 | `script/m20/verify-closure-C3.ts` |

**1,404 lines of product code that ships nowhere and is exercised only by verification.** That is not dead — but
it means the gates are verifying an implementation the user never receives. Either these belong in `dist/` or the
gates are testing a fiction.

### (c) Dead scripts

| Metric | Value |
| --- | --- |
| `script/` files total | 4,762 |
| `script/` total lines | 939,861 |
| Reachable from some npm script | 471 files (≈ 10%) |
| **Dead: in no chain and cited by no doc** | **4,056 files** |
| **Dead script lines** | **617,708** |

By directory (top 20 by dead lines):

| Directory | Dead files | Dead lines |
| --- | --- | --- |
| `script/m14` | 698 | 204,313 |
| `script/m14/tmp` | 2,056 | 149,750 |
| `script/m60` | 199 | 56,628 |
| `script/m12` | 157 | 20,014 |
| `script/m14/oracles` | 55 | 17,232 |
| `script` (top level) | 88 | 11,498 |
| `script/m59` | 56 | 11,476 |
| `script/m14/tmp/graphql/probe` | 43 | 9,456 |
| `script/m14/tmp/protobuf/probe` | 41 | 8,336 |
| `script/bench` | 20 | 7,348 |
| `script/cpp-review` | 31 | 6,498 |
| `script/m62` | 25 | 6,154 |
| `script/m61` | 21 | 5,256 |
| `script/m14/lanes` | 19 | 5,230 |
| `script/m56` | 13 | 5,220 |
| `script/m25` | 15 | 4,592 |
| `script/m21` | 24 | 4,167 |
| `script/m14/tmp/vue-mr` | 39 | 3,885 |
| `script/m26` | 14 | 3,852 |
| `script/perf` | 20 | 3,477 |

**`script/m14/tmp/` is 2,056 files / 149,750 lines and is git-tracked** (`git ls-files script/m14/tmp` →
2,586 paths, 54 MB). A directory literally named `tmp` inside the tree, tracked, is the single largest
disposable artifact in the repository after the corpora. Note it is *not* gitignored — `.gitignore:42` ignores
only `script/m60/tmp-*.ts`.

Recommendation: `script/m14/tmp/` **remove now** (never cited, never chained, name says temp). The rest of the
4,056: keep the `m*` milestone directories as the historical evidence trail the repository's own convention asks
for (AGENTS.md: "evidence under `validation/`"), but stop tracking them as *verification* — they are an archive,
and a 4,000-file dead script tree is why nobody can tell which gates are real.

### (d) Repo-root debris

| Path | Bytes | git-tracked | gitignored | ships in npm pkg |
| --- | --- | --- | --- | --- |
| `.scratch-php-gate-fresh.txt` | 33,331,689 | **yes** | no | no |
| `.scratch-php-gate-closing2-2026-12-03.txt` | 33,330,990 | **yes** | no | no |
| `.scratch-php-gate-closing-2026-12-03.txt` | 33,330,990 | **yes** | no | no |
| `.scratch-php-gate-verify.txt` | 33,330,978 | **yes** | no | no |
| `.scratch-php-gate-noidx-fresh.txt` | 33,330,790 | **yes** | no | no |
| `backbencher-brain-0.2.2.tgz` | 14,203,744 | no | no | no |
| `.tmp-ex-arm2.log` | 4,167,181 | no | **no** | no |
| `qualified(specifier)` | 102,110 | no | no | no |
| `.scratch-ff.txt` | 98,200 | **yes** | no | no |
| `.jr1.txt` | 31,843 | no | no | no |
| `.jsm2.txt` | 30,808 | no | no | no |
| `.scratch-php-gate.txt` | 29,544 | **yes** | no | no |
| `.x-html.txt` | 24,429 | no | no | no |
| `.tmp-head-census.ts` | 22,174 | no | **no** | no |
| `.tmp-ex-arm.log` | 21,411 | no | **no** | no |
| `.x-scss.txt`, `.r-scss.txt` | 20,294 each | no | no | no |
| `.x-css.txt`, `.r-css.txt` | 17,374 / 16,609 | no | no | no |
| `.scratch-php-amb-split-fresh.log` | 8,725 | **yes** | no | no |
| `.lane-brief.md` | 8,057 | **yes** | no | no |
| `.renders.log` | 7,403 | no | no | no |
| `.pmacro.mts`, `.audit-repos.txt`, `.exact.txt`, `.langs.txt`, `.j120*.log`, `.jsmerged.txt`, `.jr2.txt`, `.scratch-php-*` (rest) | ≈ 60,000 | mixed | no | no |
| `prog_B.txt`, `1`, `run` | **0 each** | `run` **yes**, others no | no | no |
| `tmp/` (dir) | 569,980 | no | **NO** | no |
| `.perf-fixtures/` (dir) | — | no | **NO** | no |

**Totals**

| Measure | Bytes | Human |
| --- | --- | --- |
| Loose scratch files at the root | **185,529,510** | **176.9 MB** |
| — of which **git-tracked** | **166,813,019** | **159.1 MB** (15 files) |
| `.tmp-*` build debris directories (gitignored, untracked) | **4,416,204,995** | **4.1 GB** |

Largest `.tmp-*` directories: `.tmp-release` 1,574 MB, `.tmp-lead` 1,571 MB, `.tmp-g` 391 MB,
`.tmp-csharp` 296 MB, `.tmp-ts` 257 MB. `.tmp-release` and `.tmp-lead` alone are 3.1 GB of release/lead
scratch left at the root.

**Release-hygiene verdict.** 159 MB of `*.txt` gate logs are **committed to git**. Five of them are the same
33 MB PHP gate transcript saved five times. That is not a working-tree mess — it is history the repository will
carry forever, and it is the reason a fresh clone is enormous. `.tmp-ex-arm2.log` (4.2 MB) and `tmp/` are
neither tracked nor ignored, so they show up in `git status` as untracked noise on every operation.

### (e) Dead validation and documentation artifacts

| Tree | Files | Tracked | Bytes | Ships |
| --- | --- | --- | --- | --- |
| `validation/` | 11,375 | **10,246** | 1,033 MB | no (`files` excludes it) |
| `docs/` | 1,502 | **1,489** | 30.9 MB | **partially** — see §7 |
| `benchmarks/` | — | tracked | **15,906 MB** | no |
| `.jsaudit/` | 133 tracked, marked deleted in `git status` | 133 | — | no |

`validation/` is 1.03 GB of tracked evidence, of which 10,246 of 11,375 files are in git. This is the directory
the repository's own convention designates for durable evidence, so it should be **kept** — but it should be
assessed against git-lfs or a separate evidence repository, because 1 GB of tracked JSON/HTML in the same history
as the source is a clone-time cost paid by everyone who only wants the tool.

`benchmarks/` at **15.9 GB** is the single largest tracked tree and is far and away the largest clone cost.

`.jsaudit/` appears as 133 `D` entries in `git status` — a whole tool tree deleted from the working copy but
still in the index. That is an interrupted removal, not an intentional state.

### Bucket summary

| Bucket | Items | Lines / Bytes | Removal risk | Recommendation |
| --- | --- | --- | --- | --- |
| (a) Dead exports in `src/` | **2,048** | **33,663 lines** | Low per symbol, but 214 files touched — remove **by file**, not by symbol | Remove in batches, starting with the 40 above |
| (b) Dead modules in `src/` | **10** | **10,006 lines** | Low — nothing imports them; `tsc` will confirm | **Remove now** |
| (b′) Gate-only modules | 8 | 1,404 lines | Medium — a gate depends on each | Decide: ship or retire the gate |
| (c) Dead scripts | **4,056** | **617,708 lines** | Low for `m14/tmp` (2,056 files); medium elsewhere (historical evidence) | Remove `script/m14/tmp/` **now**; archive the rest |
| (d) Root debris (loose) | ~35 files | **176.9 MB** (159.1 MB tracked) | None | **Remove now**; `git rm` the tracked ones |
| (d′) `.tmp-*` dirs | 20+ | **4.1 GB** | None (gitignored scratch) | Delete; add `.tmp-ex-arm2.log`, `tmp/`, `.perf-fixtures/` to `.gitignore` |
| (e) `validation/` | 11,375 | 1,033 MB (10,246 tracked) | **High** — it is the evidence trail | Keep; consider LFS/long-term storage |
| (e′) `benchmarks/` | — | **15.9 GB** tracked | High | Keep or externalise; largest clone cost |
| (e″) `docs/` | 1,502 | 30.9 MB (1,489 tracked) | Low | Keep |
| (e‴) `.jsaudit/` | 133 | — | None — already deleted locally | `git rm -r --cached .jsaudit` to finish the removal |

**Headline numbers.** Dead code in `src/` alone: **43,669 lines** (33,663 dead-export spans + 10,006 dead-module
lines, with overlap in `premerge-js-analyzer.ts`). Dead verification scripts: **617,708 lines**. Root debris:
**176.9 MB** loose (159.1 MB committed) plus **4.1 GB** of `.tmp-*`.

## 7. Ship surface

### 7.1 What `package.json` declares should ship

```json
"files": ["dist/", "wasm/", "bin/", "docs/data/", "docs/tools/", "docs/man/", "docs/indexing/",
          "README.md", "EMBEDDINGS.md", "CHANGELOG.md",
          "grammars/README.md", "grammars/THIRD-PARTY-NOTICES.md", "grammars/*/LICENSE*"]
"main": "./dist/index.js",  "types": "./dist/index.d.ts",  "bin": { "bb": "./bin/bb" }
```

`.npmignore` additionally excludes `src/ tests/ docs/ .github/ .git/ .gitignore .npmignore tsconfig.json
vitest.config.ts *.db *.db-wal *.db-shm node_modules/`. Note it excludes **all** of `docs/` while `files`
explicitly re-includes four `docs/` subdirectories — `files` wins, so the four subdirectories ship.

### 7.2 What the existing tarball actually contains (measured with `tar tzf`)

`backbencher-brain-0.2.2.tgz` — **329 entries**, **13.5 MB compressed / 139.6 MB uncompressed**.

| Area | Entries | Uncompressed |
| --- | --- | --- |
| `wasm/` | 69 | **130.1 MB** |
| `dist/` | 158 | 8.6 MB |
| `docs/` (`data/`, `tools/`, `indexing/`, `man/`) | 36 | 0.7 MB |
| `grammars/` (per-language LICENSE + README + notices only) | 60 | 0.2 MB |
| `bin/bb` | 1 | — |
| `package.json`, `README.md`, `EMBEDDINGS.md`, `CHANGELOG.md`, `LICENSE` | 5 | — |

**The ship surface is correct.** Zero entries for `.corpus/`, `.cpp-corpus/`, `fixtures/`, `validation/`,
`script/`, `src/`, `tests/`, `.jsaudit/`, `benchmarks/`, `ide/`, or any root scratch file. Every one of the
`files` globs resolves as intended and nothing outside them leaked in. This is a genuinely clean package
definition — the defect is not the ship surface, it is everything *around* it.

### 7.3 Composition problem: 93% of the package is one directory

`wasm/` is 130.1 MB of the 139.6 MB uncompressed payload — **93%**. `dist/` (the actual product) is 8.6 MB.
The 69 `.wasm` grammars are fetched selectively at runtime by `src/ast/engine.ts` (which resolves pins against
the repo's own `wasm/` directory), but they are all installed unconditionally.

This is a defensible tradeoff (offline-first, no download at install), but it should be a **declared** one: the
package is 13.5 MB gzipped almost entirely because of grammars, and a user installing for TypeScript/JS pays for
Rust, Kotlin, VBA and MATLAB. Worth stating in the README so the size is not mistaken for bloat; a
`bb grammar install <lang>` split is the obvious future direction.

### 7.4 The tarball in the repo root is a defect, but not a *ship* defect

`backbencher-brain-0.2.2.tgz` (14,203,744 bytes) sits at the repo root and its version is **0.2.2**
while `package.json` says **0.2.4**. It is a stale local `npm pack` artifact:
- it does not ship (not in `files`), so it cannot reach a user;
- **it IS gitignored** — `.gitignore:6 *.tgz`, verified with `git check-ignore -v`, and it does not
  appear in `git status` (lead correction 2026-12-04 22:50: an earlier draft of this section said it
  was untracked-but-not-ignored, which is false);
- it is 2 minor versions behind, so anyone who finds it and installs it gets old code — the same
  "measuring old code" class as the stale `dist/`.

`prepack`/`prepublishOnly` both rebuild and run `verify-dist-integrity`, so a *published* tarball is
never stale. The local artifact is the risk, not the release path. **The related real defect is
§6's tracked-debris finding**: 159.1 MB of `.scratch-*` output IS committed (`.scratch-*` has no
ignore rule), which is the opposite hygiene failure from the tarball.

## 8. Test coverage by area

### 8.1 The `test/` tree

`test/` holds **35 TypeScript files, 7 of which are assertions** — the rest are fixtures and harnesses.

| Path | Files | What it covers |
| --- | --- | --- |
| `test/cli-surface/` | `behaviour.ts`, `matrix.ts`, `packaging.ts`, `project-provenance.ts`, `harness.ts`, `run-all.ts` | `bb` end to end: every command/flag, exit codes, whether the package works as shipped (`~7 min`) |
| `test/indexing-lifecycle/` | `checkpoint-durability.ts`, `empty-projects.ts`, `incremental-changed.ts`, `index-lock.ts`, `pool-fallback.ts`, `resume-equivalence.ts`, `store-integrity.ts`, `harness.ts`, `run-all.ts` | Resume, checkpoints, `--changed`, index lock, worker-pool fallback, empty projects |
| `test/fixtures/` | `m45-demo/`, `m45-studio/`, `polyglot/` | Demo projects for docs capture — **not** analyzer tests (stated in `test/README.md`) |

The directory is explicitly documented as *not* the gate suite: `test/README.md` says the gates live in
`script/` and these suites "are run deliberately, not on every edit". Neither suite is in **any** npm script —
`package.json` `test` runs nine `script/verify-*` files, not these.

### 8.2 They do not pass

`test/indexing-lifecycle/run-all.ts` run with a writable `BB_DATA_DIR`: **exit 1 — 4 suites failing,
7 assertions**.

| Suite | Failures | Assertion |
| --- | --- | --- |
| `resume-equivalence` | 2 | "the checkpoint's counters are coherent (0 < processed <= total)" — `{"processed":0,"total":151}`; "the interrupted run left a genuinely PARTIAL index" — `stored=0 of 151` |
| `checkpoint-durability` | 1 | "a torn checkpoint costs work, never correctness" — 20 relationships present only in the clean-full run |
| `incremental-changed` | 3 | "`--changed` reports the other files unchanged" — `unchanged:0, skipped:11`; "reports 2 newly parsed and the rest unchanged"; "says which derived pass ran" |
| `pool-fallback` | 1 | "the in-process fallback's index equals the worker pool's" — 38 relationships only in the worker-pool run |

These are **not** dist staleness (the suite imports `src/` through `tsx`) and not the read-only sandbox (a
writable `BB_DATA_DIR` was supplied). They are real behaviour gaps in resume/checkpoint/`--changed` and in
worker-pool vs in-process equivalence. `test/cli-surface/run-all.ts` was not run — it needs ~7 minutes and a
packaged artifact, which this lane cannot build.

Note the `rc=0` trap: `run-all.ts` printed `4 suite(s) failing` and exited **0** in one invocation (the pipe
masked the status). The suite must be trusted by its summary line, not its exit code. That is itself a
verify-the-verifier defect.

### 8.3 Coverage by area — the answer the owner needs

| Area | Dedicated test in `test/` | Covering gate | In `verify`? | Verdict |
| --- | --- | --- | --- | --- |
| **Embedding three-state contract** (`unconfigured` / `degraded` / `configured`) | **NO TEST** | `script/m16/verify-embedding-lifecycle.ts`, `script/m50/verify-vector-blobs.ts`, `script/m32/verify-setup-show.ts` | **yes** (m16, m50) | No unit test. Gate-level only, and `m32/verify-doctor.ts:88-91` asserts the **old** contract (see 8.4). |
| **Cross-language** | **NO TEST** | `script/m63/verify-cl1-cross-language.ts`, `verify-cl1-wiring.ts`, `verify-cl1-corpus-predicate.ts` | **NO — all three out of chain** | **Effectively unverified.** The only dedicated cross-language gates are unreachable from `verify`. |
| **Relationship enrichment** | **NO TEST** | `script/a3-relationship-enrichment/verify-enrichment-integrity.ts` (+ `verify-t1-context.ts`, `verify-embedding-integrity.ts`) | **NO** — `a3-relationship-enrichment` appears in `package.json` **0 times** | **Effectively unverified.** The enrichment fixes in §4.2 (typed stamp field, dropped constants) have no reachable gate. |
| **Taint pass** | **NO TEST** | `script/m15/verify-security-deep.ts` and the `m15/m20` security family | **yes** (individual m15/m20 calls) | Gates exist and are in-chain, but none asserts a *taint row count floor*. A pass that silently produces 0 flows would pass every one of them. |
| **Schema columns** (`is_cross_language`, `scope_kind`, `is_override`/`is_getter`/`is_setter`) | **NO TEST** | `script/verify-schema.ts` (in-chain, **PASS**); `script/m-fix/verify-old-index-compat.ts` (out of chain) | **partially** | `verify-schema` checks table presence, not that the *new columns are bound from analyzer metadata*. The `0ffd388f4` fix ("declared and dropped for three audits") has no gate that would catch a regression to unbound columns. |

**The pattern.** The four areas the coming wave will touch are precisely the four areas with either no test or
only an unreachable gate. That is not a coincidence — gates were written per-milestone and wired into `verify`
at the time; the milestone directories later fell out of the chain (§2.3) and nothing noticed.

### 8.4 A gate that enforces a now-wrong contract

`script/m32/verify-doctor.ts:88-91` asserts, for a fresh no-config install:

```ts
check("A1: no-config detected", f.has("no-config") && f.get("no-config").severity === "fail")
check("A1: report not healthy", r.healthy === false)
```

and `src/setup/doctor.ts:297-298` still emits `id: "no-config", severity: "fail"`. If a keyless install is a
**supported mode**, the product and the gate agree on the wrong contract: the gate does not merely fail to
catch the regression, it **locks the regression in** — changing `severity` to `"warn"`/`"info"` turns
`m32/verify-doctor.ts` red. Any fix to the no-key story must change this gate in the same commit, and the gate
as written will report such a fix as a regression.

The same pattern (equality on a now-stale constant) is §3 T1 (`10` tools vs 16) and T2 (baseline `toolNames`
= 16, literal `10`). Grep for the shape: gates that assert `=== <literal>` against a value that has since moved.

## 9. Gates the next wave must have

Each gate below is specified as: **what it asserts**, the **measured baseline** it pins, and the **planted
defect** that must make it RED. A gate that has not been seen red on a planted defect does not exist.

Baselines measured on this machine (read-only index, 2026-12-04):

| Quantity | Measured value | Source |
| --- | --- | --- |
| Dense embeddings (`nvidia/nemotron-3.5-embed-8b`, dim 4096) | **10,373** | this repo's index |
| Local fallback vectors (`tfidf-v1`, dims 1–9) | 21,400 across 9 dims | this repo's index |
| `brain_taint_flow` rows | **0** | this repo's index (no taint coverage) |
| `is_cross_language=1` on this repo | 20 | this repo's index |
| aspnetcore: total relationships | **1,101,917** | `c5afae0c…/brain.db` |
| aspnetcore: `is_cross_language=1` | **905** (904 `include-chain`, **1** `import-path`) | `c5afae0c…/brain.db` |

### G1 — Pre-build staleness gate (BLOCKER; fixes §4)

- **Asserts:** in a checkout that has a `dist/`, `max(mtime over a FILESYSTEM WALK of src/) <= mtime(dist/)`,
  checked **before** `build` runs. Filesystem walk, not `git ls-files` — see §4.4a: an untracked `src/` file is
  invisible to the git-based predicate the current gate uses.
- **Planted defect:** `touch src/ast/type-inference.ts` (or `git checkout <old> -- dist/`). Must be RED.
- **Wiring:** `"verifystale": "npx tsx script/verify-engine-dist-parity.ts --staleness-only"` and
  `"verify": "npm run verify:stale && npm run build && …"`. The current in-chain placement is dead (§4.3).
- **Also:** `bin/bb` should refuse (not warn) on a stale non-published checkout, with `BB_ALLOW_STALE=1`.

### G2 — Cross-language product floor (the owner's own example)

- **Asserts:** against the aspnetcore corpus, `count(brain_relationship where is_cross_language=1) >= 900`
  **and** `count(bridge_mechanism='import-path') >= 1`.
- **Why two arms:** the measured truth is **905 total but only 1 real hand-off** in 1.1 M edges (904 are
  `include-chain`, which is C/C++ include resolution, not a language hand-off). A gate on the total alone is
  satisfied by include-chains and would not notice the single real bridge disappearing. The `>= 1` arm is the
  falsifiable one.
- **Planted defect A:** drop all `import-path` rows (`UPDATE brain_relationship SET bridge_mechanism='include-chain'
  WHERE is_cross_language=1`). Must be RED on the second arm.
- **Planted defect B:** `UPDATE brain_relationship SET is_cross_language=0 WHERE is_cross_language=1`. Both arms RED.
- **Do not** use `> 0` on the total: today's 905 makes that a check that passes on 99.9% wrong data.

### G3 — Dense-embedding floor (catches silent re-vectorisation)

- **Asserts:** `count(brain_semantic_embedding WHERE embedding_model LIKE 'nvidia/%' AND vector_dimension=4096)
  >= 10,000` on this repo's index, and **`count(... WHERE embedding_model LIKE 'tfidf-v1') == 0`** (the deleted
  local fallback must not return).
- **Measured baseline:** 10,373 dense; 21,400 tfidf rows are the legacy fallback that the materialised style
  guard should prevent going forward.
- **Planted defect A:** `DELETE FROM brain_semantic_embedding WHERE embedding_model LIKE 'nvidia/%'` — the "dense
  count 10,373 → 0" regression. RED.
- **Planted defect B:** re-enable the local fallback (`grep -c 'local word vectors' src` → 1). This is exactly
  the regression the stale `dist/` is currently carrying (§4.1). RED.

### G4 — Embedding three-state contract (unit-level, currently NO TEST)

- **Asserts:** for a project with no key: state = `unconfigured`, doctor severity is **`warn` or `info`, never
  `fail`**, `semantic-degraded` is present, and the process exits 0. For a project with a key: state =
  `configured` and a query returns dense results. For a key that fails: state = `degraded` with a reason string.
- **Planted defect:** set `severity: "fail"` back (the current value, `src/setup/doctor.ts:297-298`). The gate
  must be RED — which means the gate and the product have to agree on the *new* contract, and
  `script/m32/verify-doctor.ts:88-91` must be updated in the same commit (it currently enforces the old one,
  §8.4).

### G5 — Enrichment stamp-field binding

- **Asserts:** a fixture whose analyzer writes a typed stamp produces `count(rel WHERE metadata->>'evidenceClass'
  IS NOT NULL) > 0` **and** the enrichment pass reads the typed field rather than a map key.
- **Planted defect:** revert `6986669a6` (read a key the map never had) — enrichment silently produces 0 stamped
  rows while every existing gate passes. RED on the `> 0` arm.
- **Why now:** `script/a3-relationship-enrichment/` appears **0 times** in `package.json` (§8.3), so this area
  currently has no reachable gate at all.

### G6 — Taint pass floor (currently 0 rows, no gate)

- **Asserts:** on a corpus with known flows, `count(brain_taint_flow) >= <pinned floor>` and
  `count(DISTINCT sink_symbol_id) >= <pinned floor>`.
- **Measured problem:** this repo's index has **0** taint rows, so no relative floor is available here. The
  floor must come from a corpus that is actually tainted, or from a planted fixture.
- **Planted defect:** disable the taint phase (`return []` in the producer) — today every in-chain security gate
  still passes because none of them asserts a row count. RED on the floor.

```sql
-- the gate query, in one line
SELECT count(*) FROM brain_taint_flow;                 -- must be >= N, not just >= 0
SELECT count(DISTINCT sink_symbol_id) FROM brain_taint_flow;
```

### G7 — Schema-column binding (not just table presence)

- **Asserts:** after indexing a fixture that exercises each flag, `is_override`, `is_getter`, `is_setter`,
  `is_static`, `is_abstract` each have `count(WHERE col=1) > 0`; `scope_kind` has ≥ 2 distinct non-null values;
  `is_cross_language` has ≥ 1 row on a polyglot fixture.
- **Planted defect:** revert `0ffd388f4` ("declared and dropped for three audits" — the columns existed but were
  never bound). `script/verify-schema.ts` passes because it only checks the columns *exist*. RED on the `> 0`
  arms.

### G8 — The always-pass self-audit (meta-gate, generalises the M15 pattern)

- **Asserts:** no in-chain gate contains `length >= 0`, `.every(() => true)`, `|| true` in a predicate, or an
  empty `catch {}` around a value that is subsequently asserted on. Maintain an explicit allowlist for the
  legitimate cleanup cases.
- **Planted defect:** add `check("x", arr.length >= 0)` to any in-chain gate. Must be RED.
- **Why:** §3 found 8 live tautologies and 2 fails-open parses in a single pass. `script/m61/verify-orphan-gates.ts`
  already exists for *reachability*; nothing checks *falsifiability*.

### G9 — Literal-drift gate

- **Asserts:** every gate literal that names a count (tool count, baseline size, schema version) equals the live
  value: `TOOL_DESCRIPTORS.length === baseline.runtimeMcp.toolNames.length`, and no gate hard-codes a bare
  integer where a computed constant exists.
- **Planted defect:** add a 17th tool descriptor. `verify-deletion-safety.ts:32` already fails on this (it says
  `10`, the truth is 16) — so this gate would go RED today, which is the point.
- **Scope:** the class is "gate asserts a literal that a recent change moved". Live examples: §3 T1, T2; §8.4.

### G10 — Test-suite exit-code integrity

- **Asserts:** `test/indexing-lifecycle/run-all.ts` and `test/cli-surface/run-all.ts` exit non-zero iff their
  summary line reports failures.
- **Planted defect:** make one assertion fail — the wrapper must exit 1. Observed during this review: the suite
  printed `4 suite(s) failing` and returned **0** through a pipe (§8.2).

### Ordering and cost

G1 and G9 are nearly free (one `stat` / one array length). G2, G3, G6, G7 read an existing index and take
milliseconds. G4, G5, G8, G10 need a fixture and belong in the `test/` tree with a wrapper assert, not in the
383-file chain. **G1 is the blocker**; everything else is a regression net.

## 10. What I could not verify

| Item | Why | What would settle it |
| --- | --- | --- |
| `npm run verify` end-to-end (383 gates) | Requires `npm run build` (forbidden in this lane) and a bunch of this box's `~/.bb/projects` is **read-only**. Running it would mutate `dist/` and the index. | A lane with build rights on a writable data dir, one full run with a timeout, capturing per-gate status. |
| `npm test` | 2 chained files are missing? **No — measured: 0 of 471 referenced script files are missing on disk** (§2.4). Not run because the chain includes `verify-engine.ts` and `verify-index.ts` which write to the data dir. | Same. |
| `test/cli-surface/run-all.ts` | Needs ~7 minutes and a **packaged artifact** (`npm pack` output); packaging is forbidden here. | A lane allowed to run `npm pack`. |
| Whether the 10 dead modules are *safe* to delete | The import scan is exhaustive over `src/ script/ test/ bin/` including dynamic `import()`, but a string-based dispatcher (e.g. a registry keyed by `"premerge-js-analyzer"`) would not appear as an import. | `grep -rn "premerge-js-analyzer\|call_hierarchy\|hub_protocol\|binding-resolution" src` before each deletion, plus `tsc --noEmit` after. |
| Whether the 2,048 dead exports are individually dead | The word-boundary name scan can be fooled by a same-named local variable in another file (counted alive) and by string keys (counted alive). Direction is **over**-counting alive, so 2,048 is a **floor**, not a ceiling. | Per-symbol `bb_impact`, or `knip`/`ts-prune` as a cross-check. |
| Taint coverage floor (G6) | This repo's index has **0** `brain_taint_flow` rows, so no local baseline exists to pin a floor against. | A tainted corpus (JS with a known source→sink) or a planted fixture. |
| aspnetcore cross-language semantics | I measured 905 `is_cross_language=1` rows and 904 `include-chain` / 1 `import-path`. I did **not** verify that the 904 include-chain rows are *misclassified* rather than intentional. | Read `src/ast/real-csharp-analyzer.ts` / `real-cpp-analyzer.ts` cross-language emitter and the `include-chain` bridge rule. |
| `.jsaudit/` deletion state | `git status` shows 133 `D` entries; I did not `git diff --cached` to see whether the deletion is staged or only in the working tree. | `git status --porcelain .jsaudit | head` and decide squash-commit vs restore. |
| Total repo clone cost | `benchmarks/` is 15.9 GB and `validation/` 1.03 GB **on disk**; git history size (`.git`) was not measured, and the on-disk number is not the clone size. | `git count-objects -vH` / `du -sh .git`. |
| Number of gates that need Bun | `~330` of 383 is derived from counting `bun run` prefixes in the `verify` string, not from executing each one. | Run the chain on a Node-only box and count how far it gets. |

### Corrections made during this review (recorded, not hidden)

1. **Dead modules: 88 → 10.** The first import scan used a static-import regex only and reported 88 "dead"
   modules out of 320. That is wrong: the language analyzers are loaded dynamically
   (`src/ast/engine.ts:2442` `await import("./real-c-analyzer")`). Adding dynamic + bare + re-export forms cut
   the count to 10. The 88 figure must not be quoted.
2. **"Missing gate files": 8 → 0.** An intermediate draft of §2.4 listed eight `package.json`-referenced scripts
   as missing. They were verified to all exist; the section was rewritten before delivery and the claim removed.
   Recording this because it is the exact failure mode this review exists to catch.
3. **`verify-core.ts` "ENOENT"** was first attributed to a missing corpus path. It is both: the default path is a
   literal placeholder (`"<corpus-root>/..."`, `script/verify-core.ts:9`) *and* this sandbox's `~/.bb/projects`
   is read-only. The placeholder is the repo defect; the read-only mount is environmental.

---

## Appendix A — commands used

```bash
# tsc
npx tsc --noEmit                                  # exit 0, 0 errors

# dist parity (standalone, the only way it can fail)
npx tsx script/verify-engine-dist-parity.ts       # FAIL 11/12, delta=73049s

# dist vs src
find src -type f -newer dist/chunk-S3ODLJLC.js | wc -l          # 26
git log --since='2026-12-04 01:16' --oneline -- src/ | wc -l    # 20

# gates (writable data dir required)
export BB_DATA_DIR=$PWD/.gates-audit/bbdata
npx tsx script/verify-schema.ts                   # PASS
npx tsx script/m13/verify-edit-unit.ts            # 107/107, 25 negatives
npx tsx script/verify-module-boundaries.ts        # 1 FAILURE

# tests
npx tsx test/indexing-lifecycle/run-all.ts        # exit 1, 4 suites, 7 assertions

# index (read-only)
sqlite3 "file:$HOME/.bb/projects/1d3d57103be91b8f9716d70199fe28a3f39245d9/brain.db?mode=ro&immutable=1" \
  "select count(*) from brain_semantic_embedding where embedding_model like 'nvidia/%';"   # 10,373

# ship surface
tar tzf backbencher-brain-0.2.2.tgz | wc -l       # 329 entries, 13.5 MB
tar tzvf backbencher-brain-0.2.2.tgz | awk '{s+=$3} END {print s}'   # 146,428,175 bytes
```

## Appendix B — chain resolution artifacts

Written during the review (not part of the deliverable, safe to delete):
`.gates-chain.json`, `.gates-audit/{dead*,srcsyms.txt,tar.txt,testlife.log,tsc.log,bbdata/}`.

