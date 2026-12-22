# JAVASCRIPT — REPOINT REQUEST, AND A MEASURED REVERSAL OF THE DECLARED-EXTERNALITY PREMISE

Round 5. The lock was HELD by `s2-php-index` for this entire round. **No index ran, no `dist/` build
ran, and the store was not written.** `with-index-lock.sh` REFUSED the `--post` and did not run it —
that is the guard working, and it is recorded in §D.

---

## A. THE EXACT ONE-LINE CHANGE FOR THE INSTRUMENT (you make it, not me)

`script/m14/axis-b-type-coverage.ts`, line **109**:

```diff
-  javascript: ".tmp-js-lane/bb-react-clean/projects/fff65bc4a20e28eb3eaaf49c7c21f5617556bf36/brain.db",
+  javascript: ".tmp-js-lane/bb-js-clean/projects/fff65bc4a20e28eb3eaaf49c7c21f5617556bf36/brain.db",
```

Nothing else changes: the language-extension map (`javascript: [".js", ".jsx", ".mjs", ".cjs"]`) and
the file-level row-id attribution are language-driven and already correct for this store.

### The measured five-part census from `bb-js-clean` (re-confirmed this round)

Scoped to `lower(f.language) IN ('javascript','jsx')`, symbol-scoped rows joined via the source
symbol plus file-level rows attributed by the path in their row id — the instrument's own method.

| kind | edges | resolved | external | by_design | GAP |
|---|---:|---:|---:|---:|---:|
| calls | 138,819 | 22,707 | 33,786 | 77,921 | 4,405 |
| uses | 124,495 | 13,790 | 11,012 | 88,172 | 11,521 |
| renders | 15,411 | 3,151 | 402 | 11,741 | 117 |
| imports | 14,933 | 6,193 | 1,582 | 186 | 6,972 |
| exports | 6,894 | 2,056 | 0 | 4,557 | 281 |
| contains | 5,762 | 5,501 | 0 | 2 | 259 |
| overrides | 1,720 | 61 | 0 | 1,659 | 0 |
| extends | 1,612 | 1,243 | 29 | 301 | 39 |
| instantiates | 573 | 269 | 95 | 121 | 88 |
| references | 134 | 10 | 99 | 9 | 16 |
| **TOTAL** | **310,353** | **54,981** | **47,005** | **184,669** | **23,698** |

**CONTRACT CHECK: 54,981 + 47,005 + 184,669 + 23,698 = 310,353 = edges. PASS.**
Internal coverage = 54,981 / (310,353 − 47,005) = **20.9%**.

**MEASURED.** Unchanged from my round-3/4 reading — the store has not been written since.

### Effect of the repoint, stated as a difference of two measurements

| | fleet store (now) | `bb-js-clean` (measured) | change |
|---|---:|---:|---:|
| edges | 302,765 | 310,353 | +7,588 |
| resolved | 48,812 | 54,981 | **+6,169** |
| external | 44,981 | 47,005 | +2,024 |
| by_design | 181,101 | 184,669 | +3,568 |
| **GAP** | **27,871** | **23,698** | **−4,173** |

The edge growth is the 4 formerly-timed-out files plus the extra symbol/relationship yield of a clean
parse; **both censuses close their own contract**, and §A.1–A.2 of the previous round established
they are the same corpus (7,004 common files, 4 rebuild-only, 0 fleet-only, matching fingerprint).

---

## B. THE 1,744 IMPORTS FIX (`90f199b7a`) — STILL NOT APPLIED TO THE STORE

The fix is committed and **verified present in the compiled `dist`**
(`dist/chunk-SHDG4G4D.js` contains the `if (!fileId && !isDefault && er.src)` branch), so a `--post`
would apply it. My `--post` was refused by the lock (§D). So:

| | value | label |
|---|---:|---|
| imports resolved in the store right now | 6,257 | MEASURED |
| imports resolved after the fix, measured on a store COPY | 6,595 | MEASURED (dry run) |
| census GAP after the fix (on the copy) | 23,379 | MEASURED (dry run) |

The +338 is a real measurement of the real resolver against a real copy of this store — but it is
**not yet in the store**, and I am not reporting it as a store number. One `--post` under the mutex
converts it.

---

## C. THE DECLARED-EXTERNALITY PREMISE IS WRONG FOR THIS CORPUS — AND THAT IS THE FINDING

The instruction was: the 4,738 colon-form imports naming nothing should get a **declaration pass**
(the go/java/csharp path). I measured the population before writing any declaration, and the
population is not what the framing assumes.

### C.1 The 6,368 colon-form unresolved imports, classified

| class | rows | share |
|---|---:|---:|
| specifier is a **React workspace package** (`react-dom`, `scheduler`, `shared`, …) | **1,611** | 25.3% |
| relative specifier (`./`, `../`) | 1,851 | 29.1% |
| specifier CONTAINS a `/` and is **also a workspace path** (see below) | **2,809** | 44.1% |
| **genuinely bare external package** | **58** | **0.9%** |
| unresolved for any other reason | 24–39 | ~0.6% |

### C.2 The pathlike class is `packages/<name>/…`, not an npm dependency

Of the 2,848 slash-bearing non-relative specifiers: **2,809 (98.6%) begin with a workspace package
directory that exists in this repo** — `react-dom/server`, `react-server-dom-webpack/client`,
`react-client/src/ReactFlightClient`, and so on. Verified on disk:
`react-dom` → `packages/react-dom/` (228 files), `scheduler` → `packages/scheduler/` (28),
`internal-test-utils` → `packages/internal-test-utils/` (14), `shared/ReactFeatureFlags` →
`packages/shared/ReactFeatureFlags.js`.

React resolves these through **haste/workspace resolution**, which is not relative-path resolution and
has no `path_aliases` entry in this store (`brain_project_meta.path_aliases` is absent). The analyzer
records the specifier faithfully; the resolver has no rule that says `react-dom/server` means
`packages/react-dom/server.js`.

### C.3 The genuinely bare external packages are 58 rows, not 4,738

| package | rows |
|---|---:|
| webpack | 20 |
| eslint | 8 |
| prettier | 4 |
| react-native | 3 |
| rollup / typescript / systemjs-builder / fbt / eslint-v7 / eslint-v9 | 2 each |
| assert, ReactFeatureFlags, … | 1 each |

**58 rows is not a declaration pass worth a round.** The 4,738 figure I gave in round 4 counted every
colon-form import naming a symbol declared nowhere — including the ones whose *specifier* is a
workspace package. It measured "the item is not a project declaration", not "the dependency is
external". Those are different questions and I conflated them; this corrects it.

### C.4 What the real fix would be, and why I am not writing it unscheduled

The honest fix for the 1,611 + 2,809 = **4,420 workspace-resolved imports** is a **workspace/haste
resolver**: map `packages/<name>` as a package root (this is what `pnpm-workspace.yaml` /
`package.json#workspaces` declares), then resolve `react-dom/server` → `packages/react-dom/server.js`
through the existing `candidatePaths` probe. That is a genuine resolver capability, it is the same
class as the import-lane work I already did, and it is **not** a declaration pass.

It is also a bigger change than a declaration list and I did not start it unscheduled. Proposal:
allow me to add a workspace-root resolver in `src/ast/import-resolution.ts`, gated on the project's own
workspace declaration (never on a hardcoded package list), with the same falsification standard —
attribute every newly-bound row to this cause and show 0 bound any other way.

---

## D. THE LOCK GUARD WORKED — RECORD WHAT IT PREVENTED

```
$ NODE_OPTIONS=… BB_DATA_DIR=… BB_EMBEDDING_DISABLED=1 script/with-index-lock.sh js-post-s5 ./bin/bb index .corpus/react --post
REFUSED: 's2-php-index' has held the index lock since 2026-12-13 16:34:43.
REFUSED: could not acquire the fleet index lock — the command was NOT run.
```

Store verified untouched afterwards: `brain.db` mtime still 12:15, `imports` resolved still 6,257.
This is the third time in the campaign a mutex/wrapper has caught a would-be concurrent writer, and
the first time in this lane that the catch is visible in my own transcript rather than inferred.

Precaution taken before attempting it, per the standing rule: `sqlite3 .backup` of the store to
`.tmp-js-lane/probe/pre-post-20261213-163711.db` (1.14 GB), so any post-run damage is recoverable.

---

## E. STATUS / COMMITS

| item | state |
|---|---|
| instrument repoint | **NOT DONE — sent to lead as the exact diff in §A** |
| `--post` applying `90f199b7a` | **BLOCKED by the lock**; refused cleanly, store untouched |
| declared-externality pass | **NOT STARTED, and now shown to be the wrong fix** (§C) |
| workspace resolver | **PROPOSED, not started** (§C.4) |

No commits this round: every change was blocked or deferred, and the census above adds no source
change. The measurements live in this document.
