# Wave 1 — Adversarial Verification

Verifier: `verifier-w1` (task-14). **Read-only** against
`~/.bb/projects/1d3d57103be91b8f9716d70199fe28a3f39245d9/brain.db` (`mode=ro`) plus read-only
gate runs. This file is the only file I write. I do not edit `src/`, `DEFECT-LEDGER.md`, or any
other reviewer's file.

Method: for every row a fixer moves to `FIXED`, re-run *their own* measurement, ask whether the
DATA moved or only the label, run the three gates to catch reverse damage, and check the fixed
population against the population the row claimed.

---

## 0. BASELINE — captured 2026-12-02 14:49–14:55 EST, BEFORE any wave-1 fix landed

Every issue in my assignment was still `OPEN` in `DEFECT-LEDGER.md` at capture time
(verified by parsing every ledger row: `A2 A3 A4 A5 B4 C4 C5 D9 F1 F2 F3 F4 F5 F7 G1 G8 G9 G12
H1 H2 H3 H4 K2 K3 K5 K6 L6 L7 L8 R6 R7 R9` → all `OPEN`). So this table is a true pre-fix
baseline, not a post-hoc reconstruction.

### 0.0 WARNING — THE BASELINE IS A MOVING TARGET. Read this before trusting any before/after pair.

**The index is being rebuilt concurrently with this campaign.** Evidence:

| observation | value |
|---|---|
| `.index.lock` present, `kind: reindex`, `startedAt` | `2026-12-02T19:51:10.688Z`, pid 3462277 |
| that pid is **alive** | `node dist/lsp/server.js --dir /home/ishaq2321/mcp/backbencher-brain` — a live LSP auto-refresh, not an abandoned lock |
| DB sampled 3x, 8 s apart, at 19:53:42 / :50 / :59 | `files 7516->7536->7556`, `symbols 226501->226685->226897`, `rels 787342->787872->788477` |
| the ledger's own baseline was a **different, larger** index | files `8213`, symbols `566491`, rels `1577443` |

**Consequence for this wave.** The DB the fixers are claiming against is (a) not the DB the
ledger's `before` numbers were taken on, and (b) still growing. A fixer who reports
`before 566491 -> after 225237` has measured **a reindex, not a fix**. Every row below that
claims a change on an absolute population count is suspect unless the same measurement
reproduces on a *quiet* DB. I re-measure every claimed after-number and mark whether it
reproduces.

Observed drift between the ledger baseline and my capture, on metrics that are *supposed* to be
"before" (i.e. unchanged until a fixer touches them):

| metric | ledger before | my capture | drift cause |
|---|---|---|---|
| files | 8,213 | 7,218 -> 7,556 (live) | reindex + `.bbignore` scope change |
| symbols | 566,491 | 221,610 -> 226,897 (live) | reindex |
| relationships | 1,577,443 | 773,449 -> 788,477 (live) | reindex |
| A2 symbols from `docs/*/evidence/` | 196,443 | 9,762 | `.bbignore` `docs/**/evidence/` took effect |
| A2 json+markdown symbols | 426,120 (75.2%) | 81,771 (36.3%) | same |
| A3 json `source_text` bytes | ~44.9 MB | 6,881,559 | same |
| H2 files with syntax errors | 133 | 114-159 (live) | composition changed |
| G1 markdown fake classes | 3,184 | 3,244 | composition changed |
| G8 symbols spanning >5,000 lines | 55 | 13 | composition changed |
| G9 files with 0 symbols | 23 | 19-20 (live) | composition changed |
| F1 distinct `inferredAt` values | 1 | 7 | enrichment has since re-run |

So **A2/A3 are already substantially resolved by the `.bbignore` change alone** (sym 196,443 ->
9,762; json+md 75.2% -> 36.3%). That is real, but it must be attributed to the scope fix, not to
an analyzer fix. p5-analyzers explicitly owns deciding exactly this — the numbers above are the
independent answer.

### 0.1 NEW DEFECT found during baseline capture: `.bbignore` does not exclude `.cpp-corpus/`

`.bbignore:43` says `.cpp-corpus/`, and the "Test corpora" block says these are not this
repository's source. Yet the live reindex is indexing them:

```
.cpp-corpus/.corpus/Catch2/src/catch2/reporters/catch_reporter_teamcity.hpp   language=cpp
.cpp-corpus/.corpus/Catch2/tests/ExtraTests/X33-DuplicatedTestCaseMethods.cpp language=cpp
```

| measure | value |
|---|---|
| files under `.cpp-corpus/` in `brain_file` | **338** (4.5% of all 7,556 indexed files at 14:55) |
| symbols from those files | **5,287** |
| `.corpus` (leading dot, no `cpp-`) | 0 files — the `.corpus*/` rule works |

The asymmetry is diagnostic: `.corpus*/` matches its directory but `.cpp-corpus/` does not,
although both are listed adjacently at `.bbignore:42-43`. This is a *scope* defect in the same
class as A1/A2 and it inflates every A2/A3 "after" number a fixer reports. **Recorded here so no
fixer gets credit for a corpus that is still leaking in.** Not in the defender's ledger.

### 0.2 Gate baselines (reverse-damage control)

All three gates green BEFORE wave-1 fixes, so any later failure is attributable:

| gate | baseline | command |
|---|---|---|
| `tsc --noEmit` | **exit 0, 0 errors** | `npx tsc --noEmit` |
| backbone gate | **31/31 passed** | `npx tsx validation/index-integrity/verify-backbone.ts` |
| `script/bench/selftest.sh` | captured below (S2.1) | `bash script/bench/selftest.sh` |

Note the ledger's M6 section claims this gate is **25/25**; the live gate reports **31/31**. The
gate has grown since that write-up — not a defect, but a reminder that ledger counts are snapshots.

### 0.3 The baseline table

Captured by `/tmp/vw1/baseline.mjs` -> `/tmp/vw1/baseline-144957.json`. Every number below is a
direct read from the read-only DB at capture time, not copied from the ledger.

| issue | metric (exact SQL meaning) | baseline value @14:49 |
|---|---|---|
| **F1** | distinct `json_extract(metadata,'$.inferredAt')` over enriched edges | **7** distinct: `1796195105469`x388,826 / `1796116650828`x97,893 / `1796184426145`x28,063 / `1796195993295`x13,914 / `1796214921400`x3,119 / `1796218445231`x243 / `1796196561394`x135. Total enriched 532,193. **No longer one frozen value, but 388,826 edges (73%) share the newest** — F1 is partly self-healed by the reindex; the *incremental vs full* question is what still needs proving. |
| **F2** | `criticality` distribution | null **641,431** / low **97,029** / medium **22,221** / high **12,768**. Null is now 64% of all edges (the sourceless class), not the ledger's 241,786 (its 15%). |
| **F3** | top `high`-criticality target names | **`String`x4,036** (symbol_type `function`), `check`x613, `UniversalSymbol`x539, `UniversalRelationship`x276, `ProjectID`x248, `ParseResult`x233. `dump`/`main` now return **0** rows (the ledger's example aged out) — the CLASS is intact and the headline case is now `String`, a stdlib name. |
| **F4** | `frequency` distribution / distinct values | **139 distinct**. Top: `one_of_1`x36,987, `one_of_2`x26,084, `one_of_3`x10,126 ... `one_of_4036`x4,036. **`one_of_0` = 0 rows**, and **NULL-target rows carrying any `frequency` = 0**. So K4's specific false claim is **already gone** in this DB — a fixer must not claim credit without a before/after pair from a DB that still had it. |
| **F5** | `layerFlow` distribution | **`core->unresolved` 349,685 (45%)**, null 241,256, `core->core` 129,724, `test->unresolved` 50,391, `test->test` 1,894, `core->test` 131, **`test->core` 83**, `db->db` 70, `core->db` 55, `service->unresolved` 31. The ledger's headline (`core->core` 76%) is **no longer true**: `core->core` is 17% and `*->unresolved` is 52%. |
| **F7** | `brain_annotation` row count | **1** (unchanged) |
| **K2** | targets with >1 distinct `criticality` among inbound edges | **0 of 64,866** resolved targets -> criticality is still a pure function of the *target*, exactly as K2 claims. |
| **K3** | top in-degree symbols | `String` (function, 4,036), `readFileSync` (**constant**, 2,246), `writeFileSync` (**constant**, 1,710), `parseFile` (**constant**, 1,126), `w` (1,124), `execFileSync` (**constant**, 1,037). Symbol types confirm K3: the winners are *occurrence* symbols for stdlib names. `high` criticality currently covers **12,768** edges (not 166,703). |
| **K5** | `core->core` count / `layerFlow` NULL | `core->core` **129,724**; NULL **241,256**. Symbol layers: core 194,726 / test 26,800 / **db 63** / **service 21** — the 4-branch path-substring classifier is unchanged and `db`/`service` remain ~0. **K5 stands.** |
| **K6** | enriched rows whose stored `frequency` != live in-degree | **0 of 132,018** -> today's values agree with today's inputs (fixed point). K6 claims *undetectable* staleness, which this cannot refute. |
| **L6** | `confidence` histogram | `0.9`x**447,549**, `1.0`x**223,240**, `0.8`x33,874, `0.85`x31,919, `0.95`x28,876, `0.6`x6,110, `0.5`x1,458, `0.7`x338, `0.4`x79, `0.75`x6. Confidence **1.0 now covers 223,240 (28.9%)**, not the ledger's 1,022,373/64.8%. The mass moved to **0.9 (57.9%)** — so if a fixer "reduces the 1.0 population", it was already 28.9% before they started. |
| **L7** | `is_cross_language=1` and bridge set | **2** rows, **both** with non-NULL `bridge_mechanism`. `brain_project_meta.last_cross_language_phase` = `{"outcome":"ok","reason":null,"at":1796221663435,"totalFlagged":2}`. C2/C3 already FIXED in this DB; L7's honesty half (can the tool say "never computed"?) needs its own test. |
| **L8** | files whose `error_report` contains "bypassing" | **24** (matches ledger). All files carry non-NULL `error_report`. |
| **R6** | `brain_taint_flow` rows | **0** |
| **C4** | `brain_taint_flow` rows | **0** |
| **R7** | `brain_import` resolved / unresolved | **8,735 resolved / 23,852 unresolved / 32,587 total** = **26.8%** resolved. `brain_relationship` `imports` rows resolved: 22,148 of 32,449 = **68.2%**. The disagreement R7 describes is present and *larger* (41 pct-pts). |
| **R9** | top `gravity_score` vs top `complexity` | Highest gravity = `String` (complexity **1**, gravity **40,363** = exactly 10x in-degree), `readFileSync` (1 / 22,462), `writeFileSync` (1 / 17,102), `parseFile` (1 / ...). Highest complexity = `analyze` (**1,060**, gravity 3,290), `derivePythonTruth` (839 / 2,517). **R9 reproduced exactly.** |
| **B4** | `brain_query_cache` rows | **0** |
| **C5** | `brain_analysis_finding` / `_occurrence` / `_run` | **0 / 0 / 0** |
| **A2** | symbols from `docs/*/evidence/` | **9,762** (was 196,443) — `.bbignore` already fixed this; residual now the `.cpp-corpus` leak (S0.1) |
| **A2** | json+markdown symbols / pct | **81,771 / 36.3%** (was 426,120 / 75.2%) |
| **A3** | `source_text` bytes by language | typescript **21,353,377** (129,438 syms), json **6,881,559** (55,257), markdown **3,708,130** (26,514), python 145,716, javascript 104,169, bash 44,959, java 38,942. **Total is now TS-majority**; A3 as written (JSON majority) no longer holds. |
| **A3** | files by language | typescript 5,880 / markdown 619 / json 261 / bash 116 / javascript 96 / python 55 |
| **A4** | parse errors | **64 total, 100% json** — 60 `Timeout`, 4 `Max retries exceeded`. List is **duplicated**: the first 32 entries repeat verbatim as the second 32 (same file, same timestamp) -> true count **32 distinct errors**, reported as 64. |
| **A5** | last run phases | `totalWallMs` **87,126** (was 4,057,708): discovery 1,197 / workerStartup 261 / parse 4,940 / dbFlush 1,272 / finalAccounting 165 / postProcessing **78,788**. 10 runs recorded. The 67.6-min figure belongs to the older, bigger corpus. |
| **D9** | relationships by type (n / resolved) | calls 443,545/63,770; contains 177,590/37,055; references 66,875/43,622; uses 55,684/18,529; imports 33,890/22,148; exports 6,074/5,846; instantiates 4,393/2,629; extends 244/33; implements 89/71; overrides 76/37; **part_of 7/1**; **decorates 6/1**; **mixes_in 2/0**; **renders 2/2**. D9's four kinds are emitted in single digits — effectively unimplemented. |
| **H1** | files with "bypassing broken node" | **24** — includes `script/m14/javascript-grammar-binding-probe.ts` (error_report 2,101 chars), `script/m14/python-heritage-probe.ts` (1,405), `script/m14/swift-uncovered-oracle.ts` (351), `script/m14/tmp/bash-shortfall-attribution.ts` (1,393). The ledger's named case `src/ast/project-index.ts` is **no longer in the list** — check whether it was fixed or re-parsed before crediting anything. |
| **H2** | files with syntax errors | **114** by `has_syntax_errors=1` (ledger: 133): typescript 62 / bash 21 / c 12 / markdown 8 / graphql 5 / cpp 2 / sql 1 / python 1 / json 1 / javascript 1 |
| **H3** | `src/` symbols with `source_text` | **6,281 of 13,660 = 46.0%** (ledger: 6,770 of 14,432) |
| **H3** | `src/` call edges resolved | **5,142 of 53,488 = 9.6%** — the ledger says 65.7%. **56 points worse, not better.** Denominator must be reconciled before any H3 claim. |
| **H4** | top **resolved** call targets | `check` 3,668 / `ck` 1,383 / `w` 1,344 / `negative` 1,224 / `bump` 887 / `walk` 809 / `say` 804 / `argOf` 803 / `analyze` 704 / `parseFile` 633 |
| **H4** | top **unresolved** call targets | **`join` 27,735, `push` 20,795, `String` 15,777, `slice` 14,428, `includes` 11,885, `filter` 11,039, `map` 10,970, `stringify` 10,860, `get` 10,071** — the stdlib flood is in the *unresolved* population, and resolving it is precisely what would create K3's false "high criticality". |
| **G1** | markdown symbol types | property 11,954 / **type 8,813** / **class 3,244** / function 1,884 / module 619. Confirmed fakes: `'Tool/Use when/Mutates files?'` as `class`, `'Backbencher Brain (bb)'` as `type`. |
| **G8** | symbols spanning >5,000 lines | **13**; worst `TypeScriptAnalysisRunner` class 3161->13032 (**9,871**), `RealCAnalyzer` 1686->9739 (8,053), `docs/analyzers/dart.md` module (7,573). |
| **G9** | files with 0 symbols | **19** (live) |
| **G12** | fixture files' `is_test_file` | **86 files flagged `is_test_file=1`** of 7,218. Confirmed: `script/bench/fixtures/proj/test/cart.test.js` -> `is_test_file=1` (fixture indexed as a real test file). |
| **E2** | `is_declaration` | NULL **221,608** / `1` **2** — K18's claim still true at 2 of 221,610. |

### 0.4 The 5 most severe OPEN issues, independently confirmed defective

Per the brief: if nothing is `FIXED` yet, spend the time confirming the severe OPEN issues are
*really* defective so we know the fixers are aiming at real problems. Ranked by blast radius:

**1. R9 — gravity is a raw in-degree count (CONFIRMED, reproduced exactly).**
`gravity_score` for `String` is **40,363** against an in-degree of **4,036** — exactly
`in_degree x 10`. `analyze` with **complexity 1,060** has gravity **3,290**. A symbol of
complexity 1 outranks a symbol of complexity 1,060 by **12x**. The ordering is monotone in
in-degree alone. Real defect.

**2. K3 / L6 — "high criticality" and "confidence 1.0" are both name-collision artefacts (CONFIRMED).**
The single highest-criticality target is `String` (4,036 edges), and the top in-degree symbols are
`readFileSync`/`writeFileSync`/`execFileSync` stored as `symbol_type='constant'` — import
*binding* symbols, not declarations. `confidence=1.0` still covers 223,240 edges, and the same
stdlib names dominate them. Real defect.

**3. H3 — `src/` call resolution is 9.6%, not the ledger's 65.7% (CONFIRMED, worse than reported).**
`5,142 / 53,488` resolved. A 56-point gap cannot be a rounding effect. This is the most damaging
number in the set: the repository's own source is the population every tool answer is judged on.

**4. R7 — two surfaces in one report disagree by 41 points (CONFIRMED, reproduced).**
`brain_import.resolved_symbol_id` = **26.8%** resolved; `brain_relationship` `imports` rows =
**68.2%** resolved. Same index, same moment. Real defect.

**5. A4 (new, smaller) — the parse-error list is duplicated, so "64 errors" is really 32.**
The 32-entry JSON repeats verbatim (same `file`, same `timestamp`). Any fixer reporting
"64 -> N" is counting each error twice.

---

## 1. Per-issue verdicts

Guard condition for every row: a fix is only `CONFIRMED` if (a) the after-number reproduces on my
read, (b) the *data* changed rather than the label, and (c) the three gates stay green. Given
S0.0, a claim that moves an absolute population count without a quiet-DB re-measurement is marked
`NOT REPRODUCED` regardless of how plausible the fix looks.

| issue id | fixer claim | my re-measurement | verdict | evidence |
|---|---|---|---|---|
| — (baseline) | n/a — no fixer had claimed any of my 31 issues at capture | all 31 rows read `OPEN` in the ledger at 14:49 | n/a | ledger parse at 14:49; `/tmp/vw1/baseline-144957.json` |
| A2 | (p5-analyzers will claim) `.bbignore` resolves outer scope | **already resolved before any analyzer fix**: evidence symbols 196,443 -> **9,762**; json+md 75.2% -> **36.3%**. Residual is NOT analyzers: `.cpp-corpus/` leaking **338 files / 5,287 symbols** despite `.bbignore:43` | **PRE-BASELINE (do not credit a fixer)** | S0.1; `SELECT COUNT(*) FROM brain_file WHERE relative_path LIKE '.cpp-corpus/%'` -> 338 |
| A3 | JSON is majority payload | already flipped: typescript 21.35 MB vs json 6.88 MB -> **TS is the majority now** | **PRE-BASELINE** | S0.3 A3 |
| A4 | 64 JSON parse errors | 64 reported, but the array is **32 distinct errors duplicated once** (same file + same timestamp twice) | **PARTIAL (count inflated 2x)** | S0.4 item 5 |
| R9 | gravity = complexity | reproduced: `String` complexity 1 -> gravity 40,363; `analyze` complexity 1,060 -> gravity 3,290 | **CONFIRMED DEFECT (OPEN)** | S0.4 item 1 |
| H3 | `src/` calls 65.7% resolved | **9.6%** (5,142/53,488) — 56 pts worse than the ledger | **CONFIRMED DEFECT (OPEN, worse than stated)** | S0.4 item 3 |
| R7 | two surfaces disagree 25 pts | **41 pts** apart (26.8% vs 68.2%) | **CONFIRMED DEFECT (OPEN, worse than stated)** | S0.4 item 4 |
| K3 / L6 | high criticality + conf 1.0 are stdlib artefacts | `String` is the top high-criticality target; `confidence=1.0` still covers 223,240 edges | **CONFIRMED DEFECT (OPEN)** | S0.4 item 2 |
| K2 | criticality is a pure function of target | **0 of 64,866** targets have mixed criticality | **CONFIRMED DEFECT (OPEN)** | S0.3 K2 |
| K5 | layerFlow/layer classifier is a path-substring match | `db`=63, `service`=21 symbols; `*->unresolved` 52% of flows | **CONFIRMED DEFECT (OPEN)** | S0.3 K5 |
| K6 | layerFlow/criticality drift with no staleness marker | stored frequency agrees with live in-degree on **0 mismatches of 132,018** — agrees today; K6 is about *undetectable* staleness, which this can neither confirm nor refute | **INCONCLUSIVE (claim stands)** | S0.3 K6 |
| F1 | `inferredAt` frozen on 1,335,657 edges | now **7 distinct** stamps, but **388,826 (73%)** share one -> partly self-healed by reindex | **PARTIAL (drifted; was OPEN)** | S0.3 F1 |
| F4 | `one_of_0` on unresolvable targets | **0 rows** with `one_of_0`; **0** NULL-target rows carry any frequency | **ALREADY GONE (do not credit a fix)** | S0.3 F4 |
| F7 | exactly 1 annotation | still **1** | **CONFIRMED DEFECT (OPEN)** | S0.3 F7 |
| B4 / C4 / C5 | empty tables | query_cache **0**, taint **0**, analysis_* **0/0/0** | **CONFIRMED DEFECT (OPEN)** | S0.3 |
| L7 / C2 / C3 | cross-language 0 | **2** rows, both with a `bridge_mechanism`, phase outcome `ok` | **ALREADY FIXED in this DB** | S0.3 L7 |
| G1 | markdown headings -> fake classes/types | 3,244 fake `class` + 8,813 fake `type` from markdown; sample confirmed `'Tool/Use when/Mutates files?'` as `class` | **CONFIRMED DEFECT (OPEN)** | S0.3 G1 |
| G8 | 55 symbols span >5,000 lines | **13** now (max 9,871 — `TypeScriptAnalysisRunner`) | **CONFIRMED, smaller population** | S0.3 G8 |
| G9 | 23 files yield 0 symbols | **19-20** (live) | **CONFIRMED (OPEN)** | S0.3 G9 |
| G12 | fixture `cart.test.js` indexed as a real test | confirmed: `script/bench/fixtures/proj/test/cart.test.js` -> `is_test_file=1`; 86 files flagged test overall | **CONFIRMED DEFECT (OPEN)** | S0.3 G12 |
| H1 | 24 files "bypassing broken node" | **24** confirmed; but the ledger's named `src/ast/project-index.ts` is **no longer in the 24** | **CONFIRMED count, example aged out** | S0.3 H1 |
| H2 | 133 files with syntax errors | **114** by `has_syntax_errors=1` | **CONFIRMED (OPEN, smaller)** | S0.3 H2 |
| H4 | top call targets are stdlib | split confirmed: the stdlib names (`join` 27,735 / `push` 20,795 / `String` 15,777) are all **UNRESOLVED**; the resolved top targets are project names (`check`, `ck`, `w`) | **CONFIRMED (and the split matters)** | S0.3 H4 |
| D9 | 4 relationship kinds unimplemented | `part_of` 7, `decorates` 6, `mixes_in` 2, `renders` 2 emitted in the whole corpus | **CONFIRMED DEFECT (OPEN)** | S0.3 D9 |
| F2 / F3 / F5 / L8 | (as measured) | see S0.3 — baseline captured, none yet claimed fixed | **OPEN — awaiting fixer claims** | `/tmp/vw1/baseline-144957.json` |

---

## 2. Gate status (reverse-damage control)

| gate | baseline (pre-fix) | latest | verdict |
|---|---|---|---|
| `npx tsc --noEmit` | exit 0, 0 errors | exit 0, 0 errors | green |
| `npx tsx validation/index-integrity/verify-backbone.ts` | **31/31 passed** | 31/31 | green |
| `bash script/bench/selftest.sh` | see S2.1 | — | pending |

### 2.1 selftest
Recorded once complete. Any fixer-introduced failure is reported in S1 against the responsible
issue with the failing assertion quoted, not just "selftest failed".

---

## 3. Open questions I could not settle read-only

- Whether `src/` call resolution really fell from 65.7% -> 9.6%, or the ledger's 65.7% used a
  different denominator (its query joined `source_symbol_id -> brain_symbol`; mine joins through
  `brain_file` for `src/`). Both queries are in `/tmp/vw1/baseline.mjs`; a fixer claiming H3 must
  state which population they are moving.
- Whether the `.cpp-corpus/` leak is `.bbignore` semantics or a discovery bug. It reproduces and
  is in no section of the ledger either way.
- Whether the A4 duplicate entries come from the retry loop appending to the same list (a real
  bug worth fixing) or from a status write that concatenated two runs.

---

## 4. VERIFIER-w2 — second pass, taken over after verifier-w1 died (2026-12-02 15:12 EST)

Continuation of the same campaign. Baseline S0.3 above is **preserved unchanged**. Everything
below is new measurement on the now-**quiet** DB the baseline warned about (S0.0).

### 4.0 The moving target has STOPPED — re-confirmed before trusting anything

S0.0's warning is now discharged. The rebuild it recorded has finished; the DB is stable:

| sample | `brain_file` | `brain_symbol` | `brain_relationship` | `brain_import` | `brain_taint_flow` |
|---|---|---|---|---|---|
| t=0 | 7556 | 226897 | 788481 | 34046 | 0 |
| t=+10s | 7556 | 226897 | 788481 | 34046 | 0 |

**No drift in 10 s on any of the five populated tables.** So from here a `before -> after` pair on
the *same* DB is a real pair, and an absolute population count is admissible evidence — unlike
under S0.0. One residual drift I did observe and must declare: the stored `SUM(line_count)` is
**1,664,420** today against W1's 1,664,389, a **31-line** difference caused by the four source
files that are *currently edited in the working tree* (`src/lsp/impact.ts`,
`src/mcp/tools/bb_cross_language/handler.ts`, `src/mcp/tools/bb_patterns/handler.ts`,
`script/bench/t3-anchor.ts`) having been re-indexed mid-edit. That is agent edit traffic, not an
index rebuild — the file/symbol/edge populations are identical across my samples.

Also note: the two lead fixes I was told to verify (K8 `9049a2158`, strategy attribution
`bc0b68a5e`) are **already ancestors of the baseline commit `bae6c7b41`** — i.e. they landed
*before* verifier-w1 captured S0.3, not after. That changes what "verify" means for them: they are
part of the pre-fix state of everything else in this file, and no wave-1 fixer can claim their
effect. §5 verifies them on their own terms.

### 4.1 W1 — `brain_file.line_count` is `MAX(symbol.line_end)`, not the file's line count: **CONFIRMED**

Full filesystem walk, every one of the 7,556 stored paths opened and counted (script
`/tmp/vw2/w1b.py`). Two counting conventions are reported because the difference is small but real:

| measure | convention `n` (bytes' newlines + 1 if no trailing newline) | convention `wc -l` (newlines only) |
|---|---|---|
| files whose stored `line_count` != disk count | **6,211 / 7,556 = 82.2%** | 6,414 / 7,556 = 84.9% |
| `SUM(line_count)` | 1,664,420 | 1,664,420 |
| `SUM(actual)` | 1,742,450 | 1,749,278 |
| shortfall | **78,030** | **84,858** |

W1 stated 6,198 files / 77,667 lines with convention `wc -l` and `actual = 1,742,056`. My `wc -l`
total is 1,749,278, not 1,742,056, so W1's own "actual" figure is **6,832 lines below** a plain
`wc -l -total` of the same tree. The **defect is confirmed and its magnitude is confirmed**; the
third digit of W1's discriminator is not reproducible as written. I flag it because W1's headline
number enters the ledger.

**The causal attribution is confirmed, and stronger than W1 states:**

| test | result |
|---|---|
| files having any symbol, where `line_count == MAX(symbol.line_end)` exactly | **7,520 of 7,535 = 99.8%** |
| files where `line_count == MAX(line_end) - 1` (the "off by one" alternative) | **0** |
| of the 6,211 files whose `line_count` is wrong, how many hold `line_count == MAX(line_end)` | **6,176** |
| the 27 exceptions | 20 are files with **zero** symbols (`line_count = 0`; e.g. `src/index.ts` stored 0 vs 20 on disk) and 7 are `script/m12/*-corpus-*.ts` where `line_count` is neither the disk count nor `MAX(line_end)` (e.g. `lua-corpus-errors.ts` stored 70 / disk 75 / `MAX(line_end)` 24) |

Producer, read verbatim — `src/ast/parallel-indexer.ts:4881-4890`:

```
 // Count lines — use max symbol endLine as estimate, fallback to 0
 let lineCount = 0
 if (result.symbols && result.symbols.length > 0) {
   for (const s of result.symbols) {
     const end = s.endLine ?? s.range?.endLine ?? 0
     if (end > lineCount) lineCount = end
   }
 }
```

So the field is **an extraction statistic**, exactly as W1 says: it is the end of the last symbol
the analyzer extracted, floored at 0 when extraction produced nothing. Consequences confirmed
independently: (a) a file the analyzer barely parsed reports a tiny "line count" — which is why
`differential.ts` reads as 4,578 when it is 31,662; (b) the metric is **one-directional** — it can
only ever undercount, so `bb_analyze mode=stats`'s `linesOfCode` is a strict lower bound, not a
measurement; (c) **W1's "+1 shape on 976 files" is the *correct* case, not an error** — a file with
`n` lines and no trailing newline is stored as `n` and counted by `wc -l` as `n-1`, so those 976 are
`line_count` agreeing with the file and `wc -l` disagreeing. W1 listed them as evidence of the
metric being wrong; they are evidence for the opposite. The defect stands without them.

### 4.2 W2 — symbols stop declaring while the file continues: **PARTIAL** (substance confirmed, population wrong by 140x)

Two separate things are bundled in W2 and they get different verdicts.

**(a) The named instance is EXACTLY right — CONFIRMED.** `script/m14/differential.ts`:

| measure | value |
|---|---|
| bytes on disk | 1,746,330 |
| lines on disk | **31,663** (convention `n`) |
| stored `brain_file.line_count` | **4,578** |
| `MAX(brain_symbol.line_end)` | **4,578** (hard equality — nothing exists past the cut) |
| `MAX(line_start)` | 4,578 |
| symbols stored | 710 (`variable` 592, `function` 90, `type` 26, `interface` 2) |
| column-0 top-level declarations after line 4578 | **125** |
| of those, absent from `brain_symbol` | **125 / 125 = 100%** |
| disk `^export function ` count | 92 |
| indexed `function` symbols | 90 |

Sampled absent names, with their disk lines: `deriveScalaReferencesTruth` (4971), `deriveScalaEdges`
(5325), `deriveTypeScriptEdges` (5446), `jsContainerIsNameable` (5588),
`deriveJavaScriptImportEdges` (5687), `readDeclaredNoTruth` (5934). **125 is exactly reproducible.**

**(b) The population claim "280 TypeScript files" is NOT reproducible — I get 2.** The method that
produces 280 is a *threshold on the line-count gap* (`actual - line_count > 20` -> 283; `> 21` ->
252), and that threshold does not test the thing W2 claims it tests ("stop declaring symbols while
the file continues"). Applying the actual predicate — *a column-0 top-level declaration occurring
after the stored `line_count`* — gives:

| test | count |
|---|---|
| TS files whose file continues past stored `line_count` **with column-0 declarations after it** | **6** |
| of those, files where >=1 such declaration is absent from the index | **2** |
| total absent tail declarations across the repo | **128** (125 in `differential.ts`, 3 in `mutate-analyzer.ts`) |
| the other 4 of the 6 | `verify-final-round-signoff.ts`, `cross-language-evidence.ts`, `macro-include-binding.ts`, `lsp/impact.ts` — all **0 absent**: their tail declarations *are* indexed, they simply end before EOF (trailing helper code) |

**Why W2's 280 is wrong, and how it goes wrong — this matters for the fix budget.** A naive
`^...`-per-line regex (the shape W2's method implies) over-counts by **571 files / 1,848
"absent" declarations**, because it matches declarations *inside template-literal fixture source*.
The clearest demonstration is `validation/m14/verify-typescript-container-writes.mts`: the naive
test says 55 of its 74 declarations are missing, but lines 65-74 are

```
 const source = `class Alpha { run() {} }
 class Beta { run() {} }
 class Original { item=new Alpha(); ... }        <- matched by a multiline ^ regex
 class Replacement { item=new Beta(); ... }
 function replace(a:Original,b:Replacement,input:any) { ... }
```

i.e. **the declarations of an embedded TypeScript fixture, not declarations of this file.** That
file's own top-level declarations end at line 531 = its stored `line_count` = its
`MAX(line_end)`, so **it is not truncated at all**. W2's "1,727 non-prose files have that shape" is
inflated the same way. This is a *methodological* correction to W2, not a refutation: any fixer
working the 280 will spend budget on non-bugs.

### 4.3 W3 / W4 — truncation disclosure dropped: **CONFIRMED symptom, WRONG mechanism**

The symptom is real and measured exactly as W3 states:

| measure | value |
|---|---|
| files > 1 MiB | **2** (`script/m14/differential.ts` 1,746,330 B; `script/m14/mutate-analyzer.ts` 1,357,762 B) |
| `error_report` on those two | **NULL / NULL** |
| `has_syntax_errors` on those two | **0 / 0** |
| files whose `error_report` matches `%1 MiB%` | **0** |
| files whose `brain_file.metadata` contains `truncated` | **0** |
| symbols carrying `source_text` in those 2 files | **0 of 710** and **0 of 525** |
| relationship `metadata.method` in those 2 files | **`regex` on 808/808 and 715/715** |
| confidence values | 0.5 x785, 0.4 x23 (and 0.5 x663, 0.4 x52) |

But **the mechanism W3/W4 name is not the mechanism that fires.**

1. **The "1 MiB parse limit" in `engine.ts` is now 16 MiB.** `src/ast/engine.ts:129`:
   `const MAX_PARSE_BYTES = 16 * 1024 * 1024`. The engine truncation branch at `:1729`
   (`if (content.length > MAX_PARSE_BYTES)`) therefore fires on **0 files in this corpus** — the
   largest indexed file is 1,746,330 B, ~1% of the limit. The `1 MiB` figure survives only in the
   *message string* at `:2267` and the surrounding comments (`:93`, `:1723`), so a grep for
   "1 MiB parse limit" is grepping a stale literal. **The two files are never truncated by
   `engine.ts`, so its disclosure has nothing to disclose about them.** (`recordTruncation`,
   `engine.ts:150-161`, records to an in-process aggregate, not to `brain_file` at all.)

2. **The real cut is in the pool worker.** `src/ast/pool-worker.ts:1458-1467`:

   ```
   // For files between 1MB and 5MB, use structural/fallback extraction
   const FULL_AST_LIMIT = 1 * 1024 * 1024 // 1 MB
   if (sizeBytes > FULL_AST_LIMIT) {
     const bytes = await fsModule.readFile(filePath)
     const content = decodeSourceText(bytes.subarray(0, 256 * 1024)).text
     ...
     return extractFallback(content, language, hash, sizeBytes, lastModified)
   }
   ```

   The limit that applies is the pool worker's **1 MB `FULL_AST_LIMIT`**, and it does not truncate
   to 1 MiB — it throws away everything past **256 KiB (a 4x cut, not a 4x file)** and calls
   `extractFallback`, which is a regex extractor. `extractFallback` returns **`errors: []`**
   unconditionally (`pool-worker.ts:527`). That is the drop: **a file gets 85% of its text discarded
   and the result carries no error at all**, so `error_report` is NULL and `has_syntax_errors` is 0
   *by construction*, not by a lossy write.

3. The 256 KiB cut is confirmed to the byte. Byte 262,144 in `differential.ts` falls mid-line at
   line 4588, and the last complete line before it is **4587**; the stored `line_count` is **4578**
   (9 lines earlier — the regex extractor's own last hit). In `mutate-analyzer.ts` byte 262,144
   falls on line 4908 and the stored count is 4880. Both are ~4x below their 1 MiB files, which is
   the signature of a **256 KiB** cut and cannot be produced by a 1 MiB cut.

**Consequence for the fix budget:** fixing `engine.ts`'s 1 MiB disclosure message (`W3`/`W4` as
written) changes **nothing observable** — it is unreachable on this corpus. The defect lives at
`pool-worker.ts:1458-1467` + `extractFallback:527`, and the honest statement of it is: *files
between 1 MB and 5 MB are silently downgraded to a 256 KiB regex extraction with no error, no
disclosure, and no `source_text`.* Note this is also a **third** population W3/W4 do not name: the
5 MB `STRUCTURAL_LIMIT` at `:1441` returns `symbols: []` with `errors: []` — zero files here, but
it is the same silent-empty shape one tier up.

### 4.4 W9 — `bb_impact` declares a confident absence that its own filter created: **CONFIRMED**

Reproduced exactly, on the shipped binary (`node bin/bb tool bb_impact --args '{"symbol":"UniversalSymbol"}'`),
and the mechanism is in the **committed** source at `HEAD`, not just a description:

```
"shownCount": 0, "directCount": 0, "totalCountIfKnown": 0, "truncated": false,
"absenceDeclaration": { "declaredAbsent": true, "reason": "no-stored-edges",
  "detail": "no stored relationship names \"UniversalSymbol\" as a target, and no unresolved
             edge names it either — so this zero is a measurement over the indexed graph ..." }
```

Ground truth for the same symbol, same instant, read directly from the store:

| relationship_type | count |
|---|---|
| `references` | **704** |
| `uses` | 7 |
| `exports` | 2 |
| `contains` | 1 |
| `imports` | 1 |
| **total bound inbound** | **715** |
| edges within the tool's DEFAULT kinds (`calls`,`instantiates`,`extends`,`implements`) | **0** |

**Replayed both probes against the DB** (`/tmp/vw2/w9.py`):

| probe | query | result |
|---|---|---|
| the one in `HEAD` (lines 1494-1541 of `src/lsp/impact.ts`) | `target_symbol_id IS NULL AND target_external = 'UniversalSymbol'` | **0** -> takes the `else` branch -> declares `no-stored-edges` |
| the fixed probe (uncommitted working-tree change) | `target_symbol_id = root.id AND relationship_type NOT IN (<the call's kinds>)` | **715** -> declares `excluded-by-relationship-filter` |

So the absence probe asks only about **unbound** edges (`target_symbol_id IS NULL`) and never
consults `relationshipTypes`. A symbol that is richly bound, but bound *outside* the four default
kinds, is reported as "no stored relationship of any kind names it" — the strongest possible false
claim, from the very code path added to stop the tool inventing empty sets. **The one thing W9 says
that is wrong**: it quotes 715 as `704 references + 7 uses + ...` and separately says "704
references" — those are consistent, but the fixed probe's own comment cites "723 bound inbound
edges (708 references, 11 uses, ...)" from an earlier DB snapshot, and 723 is **not** today's number.
The defect is confirmed at 715; a fixer should quote the live figure, not the comment's.

**Status of the fix:** the working tree already contains the correct repair — a third cause
`excluded-by-relationship-filter` that says the FILTER caused the zero and names the skipped kinds,
with the kind list derived from the call's own `relationshipTypes`. It is **not committed**
(`git show HEAD:src/lsp/impact.ts | grep -c excluded-by-relationship-filter` -> **0**) and **not
built** (`dist/` carries none of the five absence strings' new variant), which is why the shipped
tool still answers wrong. **W9 remains OPEN in the shipped artifact until that fix is committed and
`dist/` rebuilt** — a src-only fix is invisible to every caller of `bb`.

One further observation the fix should account for: with `relationshipTypes: ["references"]` the tool
answers `shownCount: 200, directCount: 531, totalCountIfKnown: 976, truncated: true` — note
`totalCountIfKnown` **976 exceeds the 715 bound inbound rows**. That is not a contradiction (the
count walk and the graph walk resolve different edge sets), but two numbers in one payload that
differ by 36% for the same symbol need their populations named, or the next reader will file this
as a second defect.
