# JAVASCRIPT — CLEAN REBUILD AND MEASURED COVERAGE (round 3)

Corpus: `.corpus/react` @ `6ff257439b3919fc8dcc643b635e09d62fa74d0e`
Store: `.tmp-js-lane/bb-js-clean/projects/fff65bc4a20e28eb3eaaf49c7c21f5617556bf36/brain.db`
Instrument: `script/m14/axis-b-type-coverage.ts` (current, file-level rows included)

---

## A. CORPUS — VERIFIED COMPLETE BEFORE THE RUN

| measure | value |
|---|---:|
| git HEAD | `6ff2574` |
| git-tree js-family files (`js/jsx/mjs/cjs`) | **3,913** |
| working-tree js-family files | 3,913 |
| uncommitted files | **0** |
| **indexed by the clean rebuild** | **3,903** (99.74%) |

The corpus is `.corpus/react`. **`.corpus2/react` does not exist** — I checked; `.corpus2` contains
flask, guava, newtonsoft, redis, requests, vscode-complete. I used the verified React checkout, which
is the tree the 55-vs-1,000 question was already settled against (55 is lodash's complete tree; React
is 3,913 files).

The 10 unindexed files are the same class as before: prebuilt `*.min.js` artifacts plus the four
oversized authored files that hit the parse timeout.

---

## B. THE STORE WAS DAMAGED TWICE, AND BOTH TIMES BY A `dist/` REBUILD

This is the important operational finding, and it is not a JavaScript problem.

### B.1 First damage — the round-2 reindex

`bb index` into `.tmp-js-lane/bb-js-reindex` reached 7,008/7,008 files but its derived phases died
with:

```
⚠ index health could not be re-checked: Cannot find module
  '.../dist/brain-index-health-TF3NL32J.js' imported from '.../dist/chunk-AKFVB57E.js'
```

Both files named in that error are **gone from `dist/`** — another lane rebuilt `dist/` while my index
was running, so the hashed chunk filenames changed underneath a live process. The result was a store
with 340,944 relationships but only **30,530 bound**, and `status: partial`.

### B.2 Second damage — this round's clean rebuild

I rebuilt with a fresh `BB_DATA_DIR` (`.tmp-js-lane/bb-js-clean`) and a freshly built `dist`, having
checked first that nothing was indexing and nothing was building. The parse phase completed cleanly
(**7,008 files, 0 errors, 0 timeouts, 1167 zero-symbol files, 35m 19s**), but the derive phase still
reported failures and my `dist` was again replaced mid-run (mtime 02:10, during the run).

### B.3 The fix that worked: `--post` on the parsed data

Because the PARSE was complete and only derivation was lost, a single `bb index --post` against the
current `dist` completed **all 11 derived phases**:

```
✓ relationships  (2150653ms)   ✓ crossLanguage  ✓ enrichment   ✓ gravity
✓ taint    ✓ health    ✓ integrity    ✓ vectorBlobs    ✓ importLane
✓ contentFts    ✓ analyze
✓ post-processing complete in 2220.7s
```

**The durable lesson: parse and derive are separable, and a `--post` rerun recovers a store whose
parse survived. Do not re-parse a 42-minute corpus to fix a 37-minute derive.**

**CAVEAT, stated rather than hidden:** `brain_index_status.status` still reads **`partial`** even
though every phase printed ✓. The status row was written by the earlier failed run and `--post` does
not rewrite it. All 11 phases completed on this data, so the *numbers* below are measured over a
fully-derived store; the *status flag* is stale. That flag is what `bb_health` reports as
"Index Completeness" — it is a bookkeeping defect, not a data defect, and it is flagged here so
nobody reads `partial` as "the numbers are fragments".

---

## C. MEASURED — PER KIND, ALL FOUR COMPONENTS, CONTRACT CLOSES

Scoped to `lower(f.language) IN ('javascript','jsx')`, which is the population this lane owns.

### C.1 Symbol-scoped rows (source is a declaration)

| kind | edges | resolved | external | by_design | GAP |
|---|---:|---:|---:|---:|---:|
| uses | 69,020 | 4,604 | 5,858 | 57,030 | **1,528** |
| calls | 39,914 | 7,674 | 6,830 | 24,181 | 1,229 |
| renders | 6,828 | 2,332 | 349 | 4,086 | 61 |
| contains | 5,196 | 5,193 | 0 | 2 | 1 |
| imports | 1,906 | 1,129 | 120 | 136 | 521 |
| overrides | 1,720 | 61 | 0 | 1,659 | **0** |
| extends | 1,484 | 1,155 | 21 | 301 | 7 |
| instantiates | 196 | 88 | 41 | 46 | 21 |
| references | 56 | 5 | 35 | 5 | 11 |
| **TOTAL** | **126,320** | **22,241** | **13,254** | **87,446** | **3,379** |

**CONTRACT CHECK: 22,241 + 13,254 + 87,446 + 3,379 = 126,320 = edges. PASS.**

### C.2 File-level rows (no source declaration; attributed by the path in the row id)

These are the rows the instrument gained this round. 186,275 rows in this store carry no resolvable
source symbol; those whose row-id path ends in a JS-family extension are:

| kind | edges | resolved | external | by_design | GAP |
|---|---:|---:|---:|---:|---:|
| calls | 98,905 | 15,033 | 26,956 | 53,740 | 3,176 |
| uses | 55,475 | 9,186 | 5,154 | 31,142 | 9,993 |
| imports | 13,027 | 5,064 | 1,462 | 50 | 6,451 |
| renders | 8,583 | 819 | 53 | 7,655 | 56 |
| exports | 6,894 | 2,056 | 0 | 4,557 | 281 |
| contains | 566 | 308 | 0 | 0 | 258 |
| instantiates | 377 | 181 | 54 | 75 | 67 |
| extends | 128 | 88 | 8 | 0 | 32 |
| references | 78 | 5 | 64 | 4 | 5 |
| **TOTAL** | **184,033** | **32,740** | **33,751** | **97,223** | **20,319** |

### C.3 Combined — the instrument's number for this language

| | edges | resolved | external | by_design | GAP |
|---|---:|---:|---:|---:|---:|
| **javascript family** | **310,353** | **54,981** | **47,005** | **184,669** | **23,698** |

**CONTRACT CHECK: 54,981 + 47,005 + 184,669 + 23,698 = 310,353 = edges. PASS.**
Internal coverage = 54,981 / (310,353 − 47,005) = **20.9%**.

This is the same order as the fleet row the lead measured (302,761 / 48,812 / 44,977 / 181,101 /
27,871) — the differences are the extra ~7,600 edges this rebuild found and the ~4,000 fewer GAP rows.
**It is a genuine measurement of a fully-derived store, not the damaged-store artifact.**

---

## D. THE ROUND-1 PROJECTION — CONVERTED, AND IT HELD

Round 1 projected `uses` GAP 5,842 → **1,405** from the marker fix. Measured now:

| | uses GAP |
|---|---:|
| baseline store | 5,842 |
| **clean rebuild (measured)** | **1,528** |
| round-1 projection | 1,405 |

**The projection was accurate to within 123 rows (8.8%).** The residual difference is explained by the
rebuild indexing 4 more JS files and by the new override/refusal gates that also act on `uses`.

### The marker → withdrawal chain holds on the FULL store

| measure | value |
|---|---:|
| rows carrying `javascriptUnresolvedReceiver` | **35,253** |
| rows carrying `withdrawn-unproven-receiver` | **35,234** |
| rows with `bindReason = receiver-type-unknown` | 34,662 |

**35,253 markers → 35,234 withdrawals (99.95%)** on the full corpus. The 19-row difference is rows
the taxonomy classified external first (a host-global receiver that also carried a marker). Round 1
proved 229→229 on a 33-file corpus; this is the full-store confirmation.

---

## E. THE TWO OPEN ITEMS

### E.1 HOST_GLOBALS extension — MEASURED, and it binds

The vocabulary was extended 57 → 109 entries with citations (committed `a16917370`). On the rebuilt
store:

| measure | value |
|---|---:|
| rows claimed external by host/runtime/test-runner globals | **7,697** |
| distinct claimed names | **289** |

The 106 rows that originally motivated the extension are now claimed rather than counted as a gap.
Verified earlier by direct probe: every added name returns a citation, project names (`Fiber`,
`domEvents`, `readable`) still return `null`, 0 duplicate keys.

### E.2 The 256 `@flow` files — RULED, with registry evidence

| question | answer |
|---|---|
| Does `tree-sitter-flow` on npm help? | **NO** — `tree-sitter-flow@0.1.0-rc.5` is the **Flow orchestration language** (`buttercrab/flow`), not Facebook's Flow type system. Wrong language. |
| Does a Flow (flow.org) grammar exist at all? | **YES** — `VladimirMakaev/tree-sitter-flow`, actively pushed 2026-11-27. |
| Does it ship a WASM build? | **NO** — `src/` contains only `parser.c`, `scanner.c`, `grammar.json`, `node-types.json`, `tree_sitter/`. No `.wasm`. |
| Is it published to npm? | **NO** — `@vladimirmakaev/tree-sitter-flow`, `tree-sitter-flow-facebook`, `tree-sitter-flowlang` all return `{"error":"Not found"}`. |
| Would the JS grammar bump help? | **NO** — measured in round 2: 0.23.1 → 0.25.0 is **net −2 files** (fixes 3, breaks 5) and does not fix the entity defect either. |

**RULED ITEM, rung named: R1 (grammar bump) is UNAVAILABLE — no Flow grammar is published as a usable
WASM, and the available JS grammar bump is a measured regression.** The honest fix would be to build
`parser.c` from `VladimirMakaev/tree-sitter-flow` with emscripten, which is a build-pipeline change
(new grammar artifact in `wasm/`, `SUPPORTED_LANGUAGES` entry, and language-detection logic), not a
resolver change. That is out of this lane's scope and is recorded rather than re-investigated.

---

## F. WHAT CHANGED IN `src/` THIS ROUND

**Nothing.** This round was a measurement round. The code changes were made and committed earlier:

| commit | change |
|---|---|
| `7fb44a50e` | `uses` read arm publishes `javascriptUnresolvedReceiver` (round 1) |
| `a16917370` | HOST_GLOBALS 57 → 109 with citations; grammar diagnosis corrected (round 2) |
| `63bf0f12d` | marker→withdrawal proof on scoped corpus (round 2) |

`dist/` was rebuilt this round (`npm run build`, 4.1s) so the measurement includes both fixes.
