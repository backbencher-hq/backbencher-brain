# JAVASCRIPT — CERTIFICATION RECONCILIATION (measured 2026-12-15, read-only)

Store under audit: `.tmp-js-lane/bb-js-clean/projects/fff65bc4a20e28eb3eaaf49c7c21f5617556bf36/brain.db`
(1,277,784,064 bytes; no `.index.lock`; WAL 0 bytes; `codebase_git` =
`https://github.com/facebook/react.git|6ff257439b3919fc8dcc643b635e09d62fa74d0e`, fingerprint
`196ab64796dd2dda0f82bbe91badad28a36fc3e3`; 7,008 files, **3,903 javascript**). No `bb index`/`--post`
was run and no DB write was performed for this page.

---

## 0. Headline

1. **The store of record is a React store, not a lodash store.** The registry's `corpus: "lodash"`
   and its `wrongRate: 0.0461` belong to a *different store*; the fleet instrument's `javascript`
   line prints them beside this one. **No React wrong-rate existed before this page** — the lane's own
   `UNREBOUND-AND-REACT.md` records React as unavailable (three attempts, no store with derived
   phases complete). This page measures one **for the first time**, over the whole resolved
   population of this store, and it is **20,023 wrong of 57,403 resolved (34.9%) over the decided
   population** — not 4.61%.
2. **The store's own status is `partial`** and **`--post` cannot promote it** (verified: 0
   `updateIndexStatus` calls in `runPostProcessing`, lines 12425–15150; the writer calls are at
   10824/11747/11879/11930/12035 in the parse path and 15891 in the bounded arm). All ten criteria
   are measured below; the store cannot be certified as recorded.
3. **A third, new defect on the same entry: the recorded `wrongRate` violates the campaign's own
   `wrong / (ok + wrong)` contract** (§5). And the fleet line's `[4.613% of 2,341 judged]` is a
   rate over a *lodash* population attached to a *React* store.

---

## 1. Store identity, corpus, and what each rate belongs to

### 1.1 The store of record for the 15-language fleet

The fleet instrument (`script/m14/axis-b-type-coverage.ts`) maps `STORES.javascript` to
`.tmp-js-lane/bb-js-clean/…`. That store's `brain_index_status` reads:

```
codebase_git     = https://github.com/facebook/react.git|6ff257439b3919fc8dcc643b635e09d62fa74d0e
fingerprint      = 196ab64796dd2dda0f82bbe91badad28a36fc3e3
total_files      = 7008        (3,903 javascript, 2,038 markdown, 412 typescript, …)
status           = partial
time_updated     = 2026-12-13T17:15:54Z
```

**So the store of record IS React.** It was repointed from `bb-react-clean` → `bb-js-clean` at the
lane's request in round 5 (same corpus; parse-defect fix: file-set diff 7,004 common / 4 rebuild-only
/ 0 fleet-only; fingerprint `196ab647…`). The round-5 census read
310,353 edges / 54,981 resolved / 47,005 external / 184,669 by_design / 23,698 GAP — **those numbers
have since moved.**

### 1.2 The registry's `corpus: "lodash"` and its 108 / 2,341

`docs/index-integrity/axis-b-registry.json` → `languages.javascript`:

```json
{ "wrongRate": 0.0461, "wrong": 108, "resolved": 2341, "corpus": "lodash",
  "instrument": "validation/js-lane/verify_resolved.py", "storeStatus": "partial",
  "state": "RECORDED-NOT-QUOTABLE" }
```

That 2,341 is the **whole resolved population of a different (lodash) store**, per
`.tmp-js-lane/verify-lodash.json`: `receipt: {table: 54,587, resolved: 2,341, examined: 2,341}`;
`2,341 = 706 OK + 108 WRONG + 1,527 UNVERIFIABLE`. **It is not a slice of the React store**, and the
React store's resolved population (57,403) is ~24.5× larger. The two must never be replaced by one
another:

| rate | store | corpus | resolved | OK | WRONG | decided | contract rate |
|---|---|---|---:|---:|---:|---:|---:|
| registry `wrongRate` | lodash store | lodash | 2,341 | 706 | 108 | 814 | **13.3%** (not 4.61%) |
| **this page** | **bb-js-clean** | **React** | **57,403** | **37,380** | **20,023** | **57,403** | **34.9%** |

(React decided denominator is 57,403 because there are **0 UNVERIFIABLE** rows under this checker —
every row was decidable from source. See §3 for the residual checker caveats.)

### 1.3 Does a React wrong-rate exist at all?

**No honest React row existed before this page**, and the lane said so in `UNREBOUND-AND-REACT.md`
(three attempts; the last produced a store whose `refused-r1-bare-leaf-unscoped` and
`rebound-js-same-file-declaration` were both 0 — the passes never committed their work; the lane
deleted the store rather than report a clean-looking number over a store where the passes did not
run). It had never been measured on the store of record with a language-scoped, whole-population
checker until now.

---

## 2. The census on the current store (contract closes)

Re-measured 2026-12-15, source file language `javascript` (symbol-scoped rows via the source symbol
plus file-level rows attributed from their row id's `:rel:file:` path, `LANG_EXTENSIONS.javascript`
= `.js/.jsx/.mjs/.cjs`). This reproduces fleet16's line exactly.

| kind | edges | resolved | external | by_design | GAP |
|---|---:|---:|---:|---:|---:|
| calls | 138,819 | 22,161 | 33,784 | 78,469 | 4,405 |
| uses | 124,493 | 15,977 | 11,008 | 85,987 | 11,521 |
| renders | 15,411 | 3,151 | 402 | 11,741 | 117 |
| imports | 14,931 | 6,719 | 1,580 | 3,800 | 2,832 |
| exports | 6,894 | 2,054 | 0 | 4,559 | 281 |
| contains | 5,762 | 5,759 | 0 | 2 | 1 |
| extends | 1,612 | 1,243 | 29 | 301 | 39 |
| overrides | 1,720 | 61 | 0 | 1,659 | 0 |
| instantiates | 573 | 268 | 95 | 122 | 88 |
| references | 134 | 10 | 99 | 9 | 16 |
| **TOTAL** | **310,349** | **57,403** | **46,997** | **186,649** | **19,300** |

**CONTRACT: 57,403 + 46,997 + 186,649 + 19,300 = 310,349 = edges — PASS.**
RAW = 57,403/310,349 = **18.5%** · NET = 57,403/(310,349−46,997) = **21.8%**.

`57,403` breaks down as **25,208 symbol-scoped + 32,195 file-level** (file-level = 56.1% of the
resolved population — a structural fact that matters for §3).

Not in the language line: **2,246 rows with no resolvable source symbol** (the instrument's own
`unattributed` figure, printed and not folded in).

GAP-by-kind matches fleet16 exactly: `uses 11,521 · calls 4,405 · imports 2,832 · renders 117 ·
contains 1` (plus exports 281 · instantiates 88 · extends 39 · references 16).

---

## 3. The wrong rate over the whole resolved population (React, language-scoped)

Instrument: `validation/js-lane/verify_resolved_js.py` — the lane's existing checker
(`verify_resolved.py`, which documents nine bugs found in itself) with three changes made for this
page:

1. **Language scope** to the fleet's javascript population: rows whose source file is
   `.js/.jsx/.mjs/.cjs` (row-id path or source symbol). Result **57,403 = the fleet's resolved line**
   — exact match.
2. **The instrument's proven row-id splitter** (`:rel:file:` marker + anchored `:<kind>:<line>` tail
   → first colon-delimited segment). The checker's anchored regex **mis-parsed every row whose
   TARGET NAME CONTAINS A COLON** (`…:rel:file:<path>:shared/ReactFeatureFlags:enableHermes:imports:18`
   → group(1) = `<path>:shared/ReactFeatureFlags:enableHermes`, a non-existent file). That was
   **2,539 rows** between the verifier's first scope (54,864) and the fleet's 57,403.
3. **Workspace-package reach.** `_direct_targets` resolves only `./`/`../`, so a monorepo's
   package-name import (`import {x} from 'shared/ReactTypes'`, `react-reconciler/src/…`) was invisible
   to the reach test and a good cross-file bind was reported WRONG. The member map is read from the
   project's OWN declaration (`package.json#workspaces: ["packages/*"]` + each member's own
   `package.json#name`; **40 members**). Measured: **1,445 rows** bind to a file reachable through a
   workspace specifier; adding workspace reach moved **183** verdicts (20,206 → 20,023).

### 3.1 The result

| type | resolved | OK | WRONG | unverifiable |
|---|---:|---:|---:|---:|
| calls | 22,161 | 10,347 | 11,814 | 0 |
| uses | 15,977 | 9,570 | 6,407 | 0 |
| imports | 6,719 | 6,703 | 16 | 0 |
| contains | 5,759 | 5,495 | 264 | 0 |
| renders | 3,151 | 2,464 | 687 | 0 |
| exports | 2,054 | 2,054 | 0 | 0 |
| extends | 1,243 | 597 | 646 | 0 |
| instantiates | 268 | 82 | 186 | 0 |
| overrides | 61 | 61 | 0 | 0 |
| references | 10 | 7 | 3 | 0 |
| **TOTAL** | **57,403** | **37,380** | **20,023** | **0** |

**Receipt: 37,380 + 20,023 + 0 = 57,403 — every resolved row examined, verdicts sum.**
**Wrong rate = 20,023 / 57,403 = 34.9% over the decided population** (all 57,403 are decided).

### 3.2 The wrong rows by reason (whole population, not a sample)

| reason | rows |
|---|---:|
| unreachable target file, but the name IS declared somewhere reachable | 13,373 |
| unreachable target file, and no reachable declaration either | 6,370 |
| contains line is not the member's declaration line | 264 |
| import/export line names another name | 16 |
| **total** | **20,023** |

### 3.3 The wrong rows by binding basis and scope

| bindingBasis | wrong rows |
|---|---:|
| **`r1-qualified-name`** | **18,695** |
| `i13-ranked` | 806 |
| `r2-bare-name` | 469 |
| others (structural-declared-both-ends 16, r3-suffix-global 16, doc-name 8, import-rebound 8, contains-structural 4, owner-member 1) | 53 |

Scope: **19,336 of 20,023 wrong rows are FILE-LEVEL** (`source_symbol_id IS NULL`), 687 symbol-scoped.
`is_cross_file = 0` on 19,352 of the 20,023; `1` on 671.

**The wrong rate is wildly asymmetric by scope** (denominators are the resolved rows in each scope):

| scope | resolved | WRONG | wrong rate |
|---|---:|---:|---:|
| **file-level** (no source symbol) | 32,195 | **19,336** | **60.1%** |
| **symbol-scoped** | 25,208 | **687** | **2.7%** |

A 22× difference. The symbol-scoped resolver is largely sound; **the file-level half of the
population is where the wrong rate lives**, and it is the half the fleet's earlier language-scoped
instruments under-counted (the instrument's own header records that it dropped file-level rows until
they were merged in).

### 3.4 A defect in the resolver worth naming: the same-file preference cannot see them

`applyJsSameFilePreference` (wired in `runPostProcessing`, line 13984) selects
`JOIN brain_symbol ss ON ss.id = r.source_symbol_id` **AND `r.is_cross_file = 1`**. File-level rows
carry no source symbol, so the pass is structurally blind to **19,336 wrong rows**; and the 671
`is_cross_file=0` symbol-scoped rows are also not selected. On a same-file proof (**the name is
declared exactly once in the row's own file**, and is not import-bound there) **12,704 of the 20,023
wrong rows would be rebindable**:

| class (of 20,023 wrong) | rows |
|---|---:|
| **FIXABLE by same-file proof** (exactly one same-file declaration, not import-bound) | **12,704** |
| not declared in the source file | 6,264 |
| ambiguous (several same-file declarations) | 396 |
| member-access spelling (`a.b`, not a lexical name) | 647 |
| import-bound in source | 6 |
| already same-file | 6 |

(The 569 + 78 member-access rows and all 12,704 fixable rows are accounted: symbol-scoped wrong
rows = `not declared 114 · already same-file 4 · member-access 569`; file-level wrong rows =
`FIXABLE 12,704 · not declared 6,150 · ambiguous 396 · member-access 78 · import-bound 6 ·
already same-file 2`. `687` was the symbol-scoped count, not an unclassified remainder.)

This is the single largest fixable population in the lane. **It has NOT been implemented or posted**
(see §6 — the store is shared and the Lead must sequence).

---

## 4. The ten criteria, measured on the live store

Scope: javascript source, symbol-scoped + file-level, contract closes at 310,349.

| # | criterion | verdict | measured (2026-12-15) |
|---|---|---|---|
| 1 | **no unknown** | **FAIL** | GAP 19,300; 94.3% of it names nothing any symbol declares (literal 18,207). Attributed in the lane's `STRANDED-SHARE-DISAGREEMENT.md` (parse boundary, 92.7% `@flow` files) and this page's §5. |
| 2 | **no unexplained** | **PASS (contract)** | `57,403 + 46,997 + 186,649 + 19,300 = 310,349` PASS. Every non-GAP row carries a disposition. |
| 3 | **no ambiguous** | **PARTIAL** | binding basis histogram: `structural-declared-both-ends` 13,673 · `contains-structural` 4,077 · `r1-qualified-name` 3,582 · `i13-ranked` 1,406 · `contains-eager` 1,116 · `owner-member` 709 · `js-resolved-import` 392 · `import-rebound` 108 · `r2-bare-name` 92 · `r2-bare-name-same-file` 43. **The basis is recorded; the 12,704 same-file-rebindable wrong rows (by that same-file proof) contradict the r1 basis** — the ambiguity is in the answer, not the label. |
| 4 | **no absent** | **PASS** | 0 dangling `target_symbol_id` (left join to `brain_symbol` over every bound row). |
| 5 | **both directions** | **FAIL** | **43 javascript resolved production→test rows: 30 `renders`, 13 `contains`** (symbol-scoped 3 + file-level 40; e.g. `fixtures/fizz/server/render-to-stream.js` renders `App` @ `compiler/packages/babel-plugin-react-compiler/src/__tests__/…`). The 3 symbol-scoped were reported in round 9; the 40 file-level were **not** known before this page. |
| 6 | **all kinds implemented** | **PASS** | 11 kinds emit (calls, uses, contains, imports, renders, exports, overrides, extends, references, instantiates, mixes_in/others); zero rows for a kind with no rung not observed for js. |
| 7 | **resolved correctly** | **FAIL** | 20,023 of 57,403 wrong (34.9%) by the checker in §3; reflexive `contains` 0 and cross-file `contains` **0** (the two contains sub-checks PASS); `overrides` 61 all OK, 0 cross-file. |
| 8 | **no regex** | **PASS** | 0 live regex uses in `src/ast/real-javascript-analyzer.ts` (3 `.test(`/`.match(`/`.exec(` matches, all in comments). |
| 9 | **perf** | **PASS (js scope)** | 7,008 files discovered/processed in the recorded run (`performance_stats` 1 run: processedFiles 7008, errorFiles 0, timeoutFiles 0, parseMs 2,119,620, totalWallMs 2,223,794 ≈ 37 min). |
| 10 | **coverage stated** | **PASS** | RAW **18.5%** (57,403/310,349) · NET **21.8%** (57,403/263,352 internal). Both stated, RAW first. |

**Measured score: 6 PASS · 3 FAIL · 1 PARTIAL.** Even on measurement the language is not 10/10; and
the store-level status word is `partial`, which cannot be promoted by `--post`.

### 4.1 What makes the store status `partial`, and what a rebuild would need

`brain_index_status` (project `fff65bc4…`): `status=partial`, `time_updated=2026-12-13T17:15:54Z`,
`indexing_errors` = **12 phase failures ×2** (relationships, enrichment, gravity, health, integrity,
contentFts) timestamped `1797145752995` = **2026-12-13T07:09:12Z**, `performance_stats` = **1 run**
(2026-12-13T07:07:38Z, 7,008 files, 0 error/timeout files). Derived rows ARE present (role rows
124,694 of 340,944; health row updated 2026-12-15T08:36:38Z; FTS 56,542) — a later clean post has
run since, but it cannot clear the word.

`--post` cannot promote `partial`: `runPostProcessing` spans ~line 12425–15150 and contains **0**
`updateIndexStatus` calls; `updateIndexStatus` is called only by the parse path (10824, 11747, 11879,
11930, 12035) and the bounded arm (15891). Only a parse (re-index) writes the status word; a
`--force` rebuild is the route.

### 4.2 The 275 `@flow` files / 1,547 projection against this store

Still true on this store: 275 javascript files carry `has_syntax_errors=1`; **255 of 275 (92.7%)
carry the `@flow` pragma**, and the other 20 are `flow-typed/` definitions (effectively 100% Flow).
`ReactHooks.js` still declares 22 exported hooks (per Lead) / stores 2 symbols (both `dispatcher`).
The **projected** recovery was contested and is recorded in `STRANDED-SHARE-DISAGREEMENT.md`: six
extractions gave 8,068 / 4,625 / 2,374 / 1,547 / 644 / 584; the 8,068 was my own and **refuted**
(3,118 were nested locals), and the exported-brace count was inflated by 204 re-exports. **The
honest position remains: the share is not yet known.** Same-file rate per base: base A (exported
decls) **17.7%**; base B (top-level any) **65.3%** — not a recovery projection.

---

## 5. Three registry / instrument defects (to fix in the registry, not here)

1. **Denominator contract violated.** The registry's `wrongRate: 0.0461` = 108/2,341 (wrong over
   RESOLVED) violates the campaign's own `wrong_rate = wrong / (ok + wrong)` rule. The checker's own
   receipt gives `2,341 = 706 OK + 108 WRONG + 1,527 UNVERIFIABLE` → decided = 814 → **108/814 =
   13.27%**, not 4.61%. (The instrument's own header states this: *"The honest rate was 108 of 814
   decided = 13.3%."*)
2. **Corpus mismatch.** `corpus: "lodash"` sits on a registry entry printed beside the `javascript`
   line of a **React** store (`STORES.javascript` = bb-js-clean, `codebase_git facebook/react.git`).
   The 108/2,341 rate was measured on a lodash store and **must not stand for the React store**; a
   React rate existed only after this page: **20,023/57,403 = 34.9%**.
3. **Status is not a certifiable word for this store**: `partial`, 12 phase errors from the 12-13
   dist-rebuild incident, un-promotable by `--post` (§4.1). The registry's `storeStatus: partial`
   and `state: RECORDED-NOT-QUOTABLE` are correct; the number beside them is not the React store's.

---

## 6. What remains, and what was NOT done

- **No store mutation.** Read-only throughout; no `bb index`, no `--post`, no DB write. The two
  pending JS units (799 field-access restore; 2,568 host-global reparse) remain **unposted** — the
  799 restore is built and wired (`7e1e3cc22`) but the store still carries **1,768
  `refused-field-access` rows** (434 symbol-scoped + 1,334 file-level), i.e. it has NOT landed.
- **The 12,704 same-file-rebindable wrong rows are NOT implemented.** They are the largest fixable
  population (34.9% wrong → the r1 basis is 18,695 of 20,023 wrong; 19,336 wrong rows are file-level
  and invisible to the wired `applyJsSameFilePreference`). A pass mirroring my
  `file-level-contains-binding.ts` technique (row-id file anchor; exact-one same-file declaration;
  never a backup) would be the right next unit — **subject to Lead's sequencing**.
- **Criterion 5 (43 prod→test resolved) is a real defect** and needs a decision: a refuser pass for
  the file-level shape (the symbol-scoped 3 were only a symptom).
- **The `@flow` parse boundary stands** (RULED grammar; 92.7% of 275 files `@flow`); the GAP cannot
  be resolved by a JS analyzer change.

**Conclusion.** The store of record is React; the fleet's `[4.613% of 2,341 judged]` is a lodash
rate attached to a React line; the honest React rate is **34.9% (20,023/57,403)**, measured
language-scoped with the instrument's proven row-id parser and workspace reach; the contract closes
at **310,349**; **6 PASS · 3 FAIL · 1 PARTIAL**; the store is `partial` and **not certifiable as
recorded**.
