# R — CERTIFICATION RECONCILIATION

**2026-12-15.** Read-only re-measurement of all ten criteria on the live store. Write scope: this
page only. Nothing in the store, the source tree, or `docs/index-integrity/` was modified by this
reconciliation.

**Store measured:** `.tmp-r-lane/projects/c2f62d5408a8cc747accd26132610e6a10ab6a64/brain.db`
(2,578,530,304 B; WAL 0; `-shm` present; mtime 2026-12-15 04:52:52; opened
`file:...?mode=ro`). **Corpus:** `.corpus3/r-ggplot2` (360 `.R` of 1,198 files).
**Every number below was measured against that store in this session, read-only.**

---

## 0. The answer first

**R is NOT certified 10/10 as the store now stands.**

| # | criterion | verdict under the literal text | the number that decides it |
|---|---|---|---|
| 1 | NO UNKNOWN | **PASS** (with the same 77-row caveat as c2) | GAP 2,406; **0 of 2,406** name a project declaration (positive control: 2,185 of 7,379 unresolved do) |
| 2 | NO UNEXPLAINED | **FAIL strict per-row / PASS class-level** | **77 of 2,406** GAP rows carry no reasonCode: 17 symbol (empty string `""`) + 60 file-level (NULL); 2,327 symbol + 2 file carry one |
| 3 | NO AMBIGUOUS | **PASS** | `ambiguous-name-only` **546 total, 0 bound** (349 refused + 197 withdrawn); 20 `sole-R-candidate` + 111 `namespace-reach` are resolved, not ambiguous |
| 4 | NO ABSENT | **PASS** | dangling `target_symbol_id` **0** |
| 5 | BOTH DIRECTIONS | **PASS** | symbol prod→test **0**; all four cells measured for both scopes |
| 6 | ALL KINDS | **PASS** | 8 kinds emitted and stored; `overrides`/`instantiates`/`mixes_in` — see §7 |
| 7 | RESOLVED CORRECTLY | **PASS measured** | **8 WRONG of 1,286 decided = 0.622 %**; falsifier PASS both ways |
| 8 | NO REGEX | **FAIL strict** | **1 live regex** at `src/ast/real-r-analyzer.ts:1107`; the recorded "0 live regex" is stale |
| 9 | BEST PERF | **PASS on perf, FAIL on store state** | 809 files, 0 errors, 0 timeouts, 163,758 ms; but `status='partial'` with **12 phase errors** |
| 10 | COVERAGE | **PASS with mandatory caveat** | 45.7 % NET / 34.6 % RAW (fleet scope), **1,286 of 3,960 decidable** |

**So: 6 clean PASSes (1, 3, 4, 5, 6, 7), 1 PASS-with-caveat (10), 2 strict FAILs (2, 8), and 9 is
PASS on the numbers but the store's own status is `partial`.** Three things stand between R and an
honest 10/10:

1. the 77-row criterion-2 residual — a pure backfill with two predicate defects (§4);
2. the `partial` status and 12 recorded phase errors — a full re-run (or a status settlement) that
   only a full run can perform; `--post` does not promote status (§9);
3. the live regex at `real-r-analyzer.ts:1107` — introduced by `58765aed5` (the ggproto handler)
   after the "0 live regex" lines were written (§8).

Everything else is measured and holds.

---

## 1. Scope: three nested populations, one contract

`edges = resolved + external + by_design + GAP`; `resolved = ok + wrong + unverifiable`;
`wrong_rate = wrong / (ok + wrong)` over DECIDED only; `coverage = resolved / (edges − external)`
internal only. **GAP is the only column meaning "nobody has looked".**

The store holds **25,090** `brain_relationship` rows. R rows live in three nested scopes:

| scope | definition | edges | resolved | external | by_design | GAP |
|---|---|---:|---:|---:|---:|---:|
| **symbolic R-source** | `source_symbol_id` joins `brain_symbol → brain_file` with `lower(language)='r'` | 7,294 | 637 | 2,124 | 2,189 | 2,344 |
| **fleet scope** | symbolic **+** file-level rows (`source_symbol_id IS NULL`, `id LIKE '%:rel:file:%'`) whose path is `R/` or `tests/` | **11,289** | **3,910** | **2,739** | **2,234** | **2,406** |
| **full R scope** | fleet scope **+** 102 file-level rows on other paths (`data-raw/` 71, `icons/` 31) | 11,391 | 3,960 | 2,789 | 2,236 | 2,406 |

All three close **exactly**:
- 7,294 = 637 + 2,124 + 2,189 + 2,344
- **11,289 = 3,910 + 2,739 + 2,234 + 2,406** (the published contract row)
- 11,391 = 3,960 + 2,789 + 2,236 + 2,406

The 102 out-of-scope-within-R rows (all `language='r'`, path `data-raw/` or `icons/`) break down
**resolved 50 · external 50 · by_design 2 · GAP 0** by kind 48 contains + 27 imports + 27
references. That is exactly the delta between the fleet and full rows: 3,910 + 50 = 3,960;
2,739 + 50 = 2,789; 2,234 + 2 = 2,236; GAP unchanged. **So the fleet contract row is a strict
subset that excludes the 102 generated/icons file-level rows, and the full R scope is exactly the
fleet row plus those 102.**

### Why the published figures you may have been handed are stale

The Lead's working line **"CURRENT: 11,391 edges · 4,157 resolved · external 2,789 · by_design
2,039 · GAP 2,406"** and the derived "RAW 48.3 %" **do not match the live store**. The live store
reads **3,960 resolved / 2,236 by_design**. The gap is exactly the **197 round-14 withdrawals**:
they moved 197 rows out of the resolved column and into by_design (they now carry
`bindingPolicy: withdrawn-ambiguous-no-discriminating-basis`), so resolved fell 4,157 → 3,960
(−197) and by_design rose 2,039 → 2,236 (+197), with external 2,789 and GAP 2,406 unchanged. The
stale numbers therefore also closed the contract (4,157 + 2,789 + 2,039 + 2,406 = 11,391) — they
are the pre-withdrawal snapshot, not a broken arithmetic. **Quote 3,960 / 2,789 / 2,236 / 2,406 for
the full scope, or 3,910 / 2,739 / 2,234 / 2,406 for the fleet scope — never the stale
4,157/2,039.** The published coverage figures are 45.7 % / 34.6 % (fleet scope) from this store;
**48.3 % is stale**.

### Per-kind ladder (all four buckets)

**Symbolic R-source (7,294)**

| kind | edges | resolved | external | by_design | GAP |
|---|---:|---:|---:|---:|---:|
| calls | 6,090 | 425 | 2,115 | 1,639 | 1,911 |
| uses | 892 | 98 | 9 | 398 | 387 |
| extends | 140 | 18 | 0 | 122 | 0 |
| implements | 115 | 39 | 0 | 30 | 46 |
| contains | 53 | 53 | 0 | 0 | 0 |
| references | 4 | 4 | 0 | 0 | 0 |

**File-level `R/`/`tests/` (3,995)**

| kind | edges | resolved | external | by_design | GAP |
|---|---:|---:|---:|---:|---:|
| contains | 2,565 | 2,564 | 0 | 0 | 1 |
| exports | 667 | 667 | 0 | 0 | 0 |
| imports | 294 | 10 | 270 | 14 | 0 |
| references | 294 | 10 | 270 | 14 | 0 |
| calls | 165 | 20 | 75 | 14 | 56 |
| uses | 10 | 2 | 0 | 3 | 5 |

**Full R scope kinds:** calls 6,255 · contains 2,666 · uses 902 · exports 667 · references 325 ·
imports 321 · extends 140 · implements 115. Every kind that appears in the store appears in the R
scope; `overrides`, `instantiates`, `mixes_in` are emitted by the analyzer but **do not occur on
this corpus** — see criterion 6 (§7).

---

## 2. Criterion 1 — NO UNKNOWN (PASS)

**"GAP zero, or every remaining row carries a named disposition."**

- GAP = **2,406** (fleet/full) / 2,344 (symbolic). GAP is not zero.
- **The decisive join: 0 of 2,406 GAP leaf names are present in `brain_symbol`.**
- Positive control (the join is not inert): over **all 7,379 unresolved rows** in the fleet scope
  (symbolic + file-level before the external/by_design split; **7,431** in the full R scope),
  **2,185 are present** in `brain_symbol` (2,187 in the full scope). So the test can say yes, and it
  says no for every GAP row. GAP is a **corpus boundary**: nobody has looked because there is
  nothing in this project to bind to. (The registry's `gap` note still quotes the stale
  7,182 / 1,988 pair; the live figures are 7,379 / 2,185.)
- GAP itemised by class (re-measured this session): **A namespaced `pkg::fn` 359 · B top-level
  corpus declaration 0 · C proven package fn by qualified usage 312 · D member access `$`/`@`/`[[`
  171 · E absent base-R/unimported 1,564** (sum 2,406). Zero fall in class B.
- **Rung (criterion 6's "ruled undecidable naming the rung") for the GAP population:** R3/R1 — the
  names resolve to no project declaration and no importable package symbol; the disposition is
  "out of project scope", not "unexamined". The registry records this as `gapDispositions` with the
  same five classes and verdict "CORPUS BOUNDARY — zero resolver work".

**Caveat that ties c1 to c2:** criterion 1's "named disposition" and criterion 2's "reasonCode" are
the same storage field. Under the strict per-row reading, the **same 77 rows** that fail c2 also
fail c1's "every remaining row carries a named disposition" — because 77 GAP rows carry neither
`reasonCode` nor any other named disposition. I record c1 as **PASS** because the measured c1 test
(the decisive join + GAP itemisation) passes and the 2,406 GAP rows as a class do carry named
dispositions; a reader who applies the literal per-row "every row carries a named disposition" to
c1 gets the same FAIL strict / PASS class-level split as c2. **I will not hide that the two
criteria share the residual.** The honest combined statement: *c1 PASS (measured); c2 FAIL strict
/ PASS class-level; the 77 are the only thing between them and the pass.*

---

## 3. Criterion 2 — NO UNEXPLAINED (settled under both readings)

**"Every unresolved row carries a `bindingPolicy` with a committed module."**

Measured in both readings:

### Strict per-row reading — **FAIL**

Of the 2,406 GAP rows, **77 carry no `reasonCode`** (and, as everywhere in this store, **0 GAP rows
carry `bindingPolicy`** — the fleet instrument defines a GAP row as exactly one with no
`bindingPolicy`):

| population | rows | carry a reasonCode | lack one |
|---|---:|---:|---:|
| symbol GAP | 2,344 | 2,327 | **17** |
| file-level GAP (`R/`+`tests/`) | 62 | 2 | **60** |
| **total** | **2,406** | **2,329** | **77** |

### Class-level reading — **PASS**

- 2,327 of 2,344 symbol GAP rows (**99.3 %**) carry a `reasonCode` from a named vocabulary:
  `target-names-no-project-declaration` 1,780 · `target-names-a-package-function` 334 ·
  `call appears inside an anonymous function expression; attributed to the nearest enclosing named
  symbol` 110 · `target-proven-package-by-qualified-usage` 57 · `s3_dotted_name_convention` 46.
- The two file-level GAP rows that carry a code are anonymous-function attribution rows
  (`R/compat-plyr.R`, `R/facet-labeller.R`).
- The 77 residual is **two named mechanisms**, both with exact causes (§4), not unexplained rows:
  the rows' class is understood; it is the per-row field that is blank.

### Exact residual — the 17 symbol rows

Metadata is present but **`reasonCode: ""` (empty string), not NULL**, and `reason: ""`. All 17 are
`uses` rows with `relationshipSubType: member_read` on a dollar/at/bracket receiver, attributed to
the `s7_method` attributionSubType (all 17) — the S7-member attribution path
(`real-r-analyzer.ts:2958`, `subType: "s7_method", reason: ""`, present since 2026-09-27; it is a
different code path from the line-1107 regex added by `58765aed5`, which does not write a
reasonCode for these rows):

| source file : symbol | receiver | operator | probed fields |
|---|---|---|---|
| `R/labels.R:get_alt_text` | — | `[[` | `alt` |
| `R/plot-build.R:ggplot_build` | `npscales` | `$` | `map_df`, `train_df` |
| `R/plot-build.R:ggplot_build` | `scales` | `$` | `transform_df` |
| `R/plot-render.R:ggplot_gtable` | `labels` | `$` | `alt`, `caption`, `tag` |
| `R/theme-elements.R:element_grob` | `element` | `@` | `angle`, `arrow`, `debug`, `face`, `hjust`, `lineend`, `lineheight`, `linejoin`, `stroke`, `vjust` |

**Why the backfill missed them — exact mechanism:** `src/ast/r-binding-metadata-passes.ts` line 375
selects rows with `AND json_extract(r.metadata, '$.reasonCode') IS NULL`. A row whose `reasonCode`
is the **empty string** is not NULL, so the pass never sees it. Line 376 also requires
`r.target_external IS NOT NULL` (all 17 satisfy it). **This is a predicate defect: `= ''` rows are
invisible.** A one-line fix (`OR json_extract(r.metadata,'$.reasonCode') = ''`) makes the pass see
them, or a pure SQL backfill can write a disposition for the 17 directly.

### Exact residual — the 60 file-level rows

All 60 are file-level (`source_symbol_id IS NULL`, `target_symbol_id IS NULL`,
`isExternalTarget` not 1, `bindingPolicy` NULL, `reasonCode` NULL). Kinds: **calls 54, uses 5,
contains 1**, spanning 24 files under `R/`; the densest are `R/stat-summary-bin.R` 5,
`R/labels.R` 5, `R/facet-labeller.R` 4, `R/compat-plyr.R` 4, `R/utilities.R` 3, `R/scale-manual.R`
3 (54 calls in total). Metadata keys: `rSpecific` 54; `memberAccessOperator+rSpecific+receiver+
relationshipSubType` 5; one empty `{}`. Sample ids (project prefix `c2f62d54…`):
`…:rel:file:R/coord-munch.R:sin:calls:120`, `…:rel:file:R/aes-variants.R:is_formula:calls:63`,
`…:rel:file:R/aes-variants.R:cli::cli_abort:calls:68`. Sample leaf names: `inject` 4,
`cli::cli_abort` 3, `fun` 3, `as_function` 2, `intersect` 2, `is.infinite` 2, `is.unit` 2,
`is_formula` 2, `scales$get_scales` 2.

**Why the backfill missed them — exact mechanism:** the same pass joins
`JOIN brain_symbol ss ON ss.id = r.source_symbol_id JOIN brain_file sf ON sf.id = ss.file_id`
(lines 368–369). A **file-level row has `source_symbol_id IS NULL`**, so the inner join drops it
**structurally** — no predicate change to the reasonCode test can ever reach these 60. This is the
second half of the defect: **the pass is symbol-scoped by construction and must learn a file-level
branch** (or a separate file-level backfill must run).

### Verdict for criterion 2 under both readings

- **Strict per-row: FAIL** — 17 + 60 = 77 of 2,406 lack a `reasonCode` (3.2 %), and 0 carry
  `bindingPolicy`.
- **Class-level: PASS** — 2,329 of 2,406 (96.8 %) carry a `reasonCode`; the 77 residuals have a
  named, narrow, mechanical cause (empty-string reasonCode + symbol-only join); the class of every
  GAP row is understood.

The registry already records the strict reading: **`2_noUnexplained: FAIL (strict per-row reading;
RE-MEASURED 2026-12-15) — 77 of 2,406 lack one; … 0 GAP rows carry bindingPolicy`.** That line is
**correct and current**. What is **not** yet recorded is the class-level PASS and the two exact
defects above; this page is that record.

**Required to pass c2 under the literal text:** (i) make the 17 visible (`reasonCode = ''` is not
NULL), (ii) give the file-level pass a `source_symbol_id IS NULL` branch, or run a file-level
backfill; then re-measure. Both are pure metadata writes that cannot move a bound target — the
Tiebreak/GAP invariant (`neither pass may bind`) is safe. Note the gap pass's own rule: **a GAP row
may never receive a `bindingPolicy`** (that would be laundering into by_design); it must receive a
`reasonCode` only.

---

## 4. Criterion 3 — NO AMBIGUOUS (PASS, re-measured)

**"Ambiguous-only resolutions zero, or a recorded tie-break basis per row."**

**`ambiguous-name-only` = 546 total, 0 bound, 546 unbound.** All 546 unbound rows carry a named
policy and reasonCode:

| population | rows | policy | reasonCode |
|---|---:|---|---|
| `refused-production-to-test-declaration` | 349 | production code refused a tests/ declaration | `production-code-cannot-depend-on-a-test-declaration-the-dependency-runs-the-other-way` |
| `withdrawn-ambiguous-no-discriminating-basis` | 197 | withdraw the guess | `no-tiebreak-basis-exists-for-this-name` |

**Zero** rows with `bindingBasis='ambiguous-name-only'` have a non-null `target_symbol_id`. The
criterion's own disjunct — "zero ambiguous-only resolutions" — is satisfied: **none is bound**.

The tie-break work (round 14, re-measured): scanned 217; settled **20** as `sole-R-candidate`
(the only declaration under `R/`, all rivals outside the package namespace); settled **111** as
`namespace-reach` (already resolved earlier); **withdrawn 197**. Bound `sole-R-candidate` **20** and
bound `namespace-reach` **111** are resolved rows — their `bindingBasis` is a **recorded tie-break
basis per row** (`tiebreakBasis` + `tiebreakReason` in metadata), exactly satisfying the criterion's
second disjunct.

The earlier registry line **"FAIL — 328 rows bound ambiguous-name-only"** is **stale**; the registry
now reads `3_noAmbiguous: PASS (RE-MEASURED 2026-12-15) — 546 total, 0 bound`. Measured here, that
is correct.

**One nuance to record so the 546 is not misread:** `refused-production-to-test-declaration` is a
broader policy — **414 rows store-wide = 391 symbol-scope + 23 file-level** — and only **349** of
them carry `ambiguous-name-only` as their basis (the other 65 were ambiguous through another
route, e.g. r1-unscoped). The 197 are the round-14 withdrawals, all `confidence 0.0`,
`target_basis 'unresolved'`, `bindingBasis 'ambiguous-name-only'`. The whole-store `bindingBasis`
histogram puts this in context: `contains-structural` 13,557 · (none) 5,457 · `r1-qualified-name`
4,866 · `ambiguous-name-only` 546 · `structural-declared-both-ends` 479 · `namespace-reach` 111 ·
`i13-ranked` 37 · `sole-R-candidate` 20 · `contains-eager` 12 · `r3-suffix-global` 3 ·
`markdown-file-identity` 2.

---

## 5. Criteria 4 and 5 — NO ABSENT (PASS) · BOTH DIRECTIONS (PASS)

**Criterion 4 — no dangling `target_symbol_id`: 0.** `SELECT count(*) FROM brain_relationship r
WHERE r.target_symbol_id IS NOT NULL AND NOT EXISTS (SELECT 1 FROM brain_symbol b WHERE
b.id = r.target_symbol_id)` = **0**. Must stay 0. (Dangling **sources** are 4,097 — that is the
file-level rows' `source_symbol_id IS NULL`, not a dangling target; the two are different defects,
and the dangling-source count is expected by design: file-level rows have no source symbol.)

**Criterion 5 — both directions, every cell, both scopes:**

| scope | prod→test | test→prod | test→test | prod→prod |
|---|---:|---:|---:|---:|
| symbol | **0** | 3 | 29 | 605 |
| file-level (`R/`/`tests/`) | **0** | 172 | 1,151 | 1,950 |

Production→test is **0** in both scopes — the round-1 defect stays fixed. The surviving
test→production rows are the legitimate direction the guard deliberately keeps: 3 symbol rows
(`test-fortify.R:as.data.frame.foo`, `test-stat-density.R:expect_bounds`,
`test-stat-manual.R:centroid` → `R/fortify.R:fortify.data.frame`) and 172 file-level rows. All four
cells are measured, not inferred.

---

## 6. Criterion 7 — RESOLVED CORRECTLY (PASS, measured)

**Wrong rate is over DECIDED only.** Re-ran `verify_r_whole_population.py` against the live store
(`--db` is `required=True`, no hardcoded default — checked line 178):

| kind | examined | OK | wrong | unverifiable |
|---|---:|---:|---:|---:|
| contains | 2,665 | 39 | 0 | 2,626 |
| exports | 667 | 666 | 1 | 0 |
| calls | 445 | 402 | 6 | 37 |
| uses | 100 | 99 | 1 | 0 |
| implements | 39 | 39 | 0 | 0 |
| extends | 18 | 18 | 0 | 0 |
| references | 15 | 15 | 0 | 0 |
| imports | 11 | 0 | 0 | 11 |
| **total** | **3,960** | **1,278** | **8** | **2,674** |

**Decided = 1,278 + 8 = 1,286. Wrong rate = 8 / 1,286 = 0.622 %.** Wrong reasons: 7
`target-name-absent-from-line`, 1 `export-line-does-not-declare-target`.

**Falsifier run on the live store (`falsify_r_checker.py`, n=200 both directions): PASS.**
- plant-target: 200 planted → **183 caught, 17 refused, 0 false passes**.
- plant-text: 200 blanked evidence lines → **200/200 stopped reading OK, 0 false passes**.
- control-open: **3,960 of 3,960** verdicts reproduce exactly on an unplanted re-read.

The recorded verdict `7_resolvedCorrectly: PROJECTED PASS, contingent on the rate not rising` can
now be **upgraded to measured PASS at 0.622 %** (the rate did not rise). The **caveat that must
travel**: only **1,286 of 3,960** examined rows are DECIDABLE; **2,674 (67.53 %) are UNVERIFIABLE**,
and **2,612 of those are file-level `contains` rows with no source symbol for the owner-link test**.
The 0.622 % is a rate over a small, decidable subset, not a whole-population error rate. (The
registry's `coverage.caveat` already says this; keep it.)

---

## 7. Criterion 6 — ALL KINDS (PASS, with the zero-kind ruling named)

**"Every kind resolved, or ruled undecidable naming the rung (R1/R2/R3)."**

Kinds emitted by `real-r-analyzer.ts` and present in the store: calls, uses, contains, imports,
references, exports, extends, implements. **`extends` is now modelled (ggproto, 18 resolved in
symbol scope, 140 edges).**

Three kinds are **emitted by the analyzer and absent from this corpus**:
`overrides`, `instantiates`, `mixes_in`. That is the "ruled undecidable" branch, and the rung must
be named: the construct does not occur in this corpus (`grep` over `.corpus3/r-ggplot2`: `setClass(`
0 files, `setRefClass(` 0 files, `R6Class(` 0 files; only `ggproto(` 131 files and `new(` 9 files,
which the analyzer handles as extends/instantiates). The ruling is **R2/R3 — no grammar/emission
defect; the construct does not occur** (the lane's `r-completeness.json` `coverage` marks all ten
implemented over the lane's 2,184-file corpus and records `overrides`/`instantiates` as silent only
because the instrument's 120-file draw missed them; a whole-population census found them in other
R repositories). For **this corpus** they are zero-by-absence, not zero-by-failure. Against the
store's own relationship types the eight present kinds are complete; the three absent ones have a
named rung and do not have unresolved rows to pass.

**Verdict: PASS** (projected → now measured for the 8 kinds; the 3 zero-kinds carry the R2/R3
ruling). The registry line `6_allKinds: PASS (projected) — ggproto modelled in 58765aed5` is
correct and can be un-projected.

---

## 8. Criterion 8 — NO REGEX (FAIL strict; the recorded PASS is stale)

**"No analyzer resolving by text-matching."**

**`src/ast/real-r-analyzer.ts` has 1 live regex**, line **1107**:

```ts
if (valNode.type !== "null" && text !== "NULL" && /^[A-Za-z.][A-Za-z0-9._]*$/.test(text)) {
```

It is a regex literal (`/^[A-Za-z.][A-Za-z0-9._]*$/`) tested with `.test()` inside the `ggproto`
handler — it validates a parent-class name (a bare identifier, not a call or string) extracted from
`ggproto("Name", Parent, ...)`. It does **not** resolve an edge by text-matching the source; it
guards the AST-extracted `valNode.text` before using it as a supertype name. But the criterion says
**no regex**, and a regex literal is a regex: **strict FAIL**. Context: the same file at line 1787
carries a comment stating the analyzer "carries no pattern matching at all … the grammar-conformance
audit counts regex literals and would (correctly) fail on one" — the line-1107 literal contradicts
that comment and was evidently added with `58765aed5` (2026-12-12, "model ggproto") after the
"0 live regex" statements in `R-DONE-DECISION.md`, `R-GAP-DISPOSITION.md`, `R-TEN-CRITERIA-FINAL.md`
and `R-CAVEATS-RESOLVED.md`. Verified by history: the parent of `58765aed5` has no `.test(` except
the 1787 comment (line 1703 there); `58765aed5` itself has the 1107 literal.

Cross-lane comparison (same scan): kotlin 0, java 0, swift 0, go 0 — the peers are at 0; ruby has
path-normalising regexes (4), R has 1.

**Verdict: FAIL strict.** The registry's `8_noRegex: PASS` is **wrong** and must be corrected.
Fix is trivial (charCode loop like line 1787's `isPart`, or a comment that declares the guard an
exempt literal if the campaign decides validation-only literals do not count); but as written and
measured today it is 1 live regex.

---

## 9. Criterion 9 — BEST PERF (PASS on perf numbers; store status `partial` is a separate blocker)

`brain_index_status.performance_stats.runs[0]`: **809 total files, 0 error files, 0 timeout files,
totalWallMs 163,758, postProcessingMs 94,428** (parse 67,987; dbFlush 68,482; discovery 573;
workerStartup 504; finalAccounting 145). No regression measured against the prior run.

**But:** the store's own `status` is **`partial`**, `time_updated` **2026-12-13 10:33:18 UTC**, and
`indexing_errors` holds **12 errors = 6 phases × 2**:
`relationships, enrichment, gravity, health, integrity, contentFts` — "post-processing phase …
failed — this part of the index is incomplete or stale". These are the recorded failures of the
12-13 full run, not the 12-14 `--post`.

Criterion 9 as perf counts passes; **certification as a whole is blocked by `status='partial'`**
and the 12 errors — see §11. `--post` cannot promote status (§10), and in source we verified:
`runPostProcessing` (parallel-indexer.ts lines 12425–14558) contains **0** `updateIndexStatus`
calls, and the CLI `--post` path (src/cli/index.ts:154) calls `runPostProcessing` only.

---

## 10. Criterion 10 — COVERAGE (PASS with the mandatory caveat)

**Coverage is INTERNAL only and must be stated with the caveat:** `coverage = resolved / (edges −
external)`.

| scope | coverage NET | coverage RAW | formula |
|---|---:|---:|---|
| fleet (11,289) | **45.7 %** | **34.6 %** | 3,910 / (11,289 − 2,739) = 3,910 / 8,550; 3,910 / 11,289 |
| full R (11,391) | **≈ 46.0 %** | **≈ 34.8 %** | 3,960 / (11,391 − 2,789) = 3,960 / 8,602; 3,960 / 11,391 |

**Mandatory caveat, every time coverage is quoted:** *Only 1,286 of 3,960 examined rows are
DECIDABLE; 2,674 (67.53 %) are UNVERIFIABLE, and 2,612 of them are file-level `contains` rows with
no source symbol for the owner-link test. No one may quote R's coverage without this caveat.*

Coverage fell 48.0 % → 45.7 % and that is the correct direction: the higher number counted rows the
instrument could not decide. **The stale 48.3 % ("Lead's RAW") is not this store's number** — the
live raw is 34.6 % (fleet) / 34.8 % (full).

---

## 11. The `--post` story and the store timeline (so no one re-derives it wrong)

**`.r-post-lead.log`** (mtime 2026-12-14 13:34:42, 3,594 B; internal log timestamps `[06:04:22]`,
`[06:05:55]`, `[06:06:01]`; the file mtime is later than its internal times — the log was written
earlier and its mtime moved later in a bulk touch of the `.r-*.log` files at 13:34:42, the exact
same mtime as `.r-force.log` and the rebuild logs). Content: **EXIT=0, 459.0 s, 10 phases**, the
"0 of 126,236 in the content-search index" warning at step 6 (health ran before contentFts step 9
built it), then status still partial in the mirror.

**It ran against `.tmp-r-lane`** — proof: log numbers match the live store exactly. FTS
**126,236** (log step 9: "126,236 row(s) of 126,236"); enriched **20,993** (log; corroborated: the
enriched rows' `inferredAt` span 2026-12-13 10:30:39 → 10:31:43 UTC and count 20,993); patterns
factory_consumer 23 + adapter 1; dangling sources **4,097**; contains `bindingBasis` 13,557
`contains-structural` + 2,612 `r1-qualified-name` + 12 `contains-eager`; the "withdrew 391" guard
and "r1 scoping withdrew 1511" both match the store's 391/1,511.

**It did NOT promote the status.** Store `status` remains `partial` with `time_updated`
2026-12-13 10:33:18 UTC (the 12-13 full run). `brain_project_health` row is 2026-12-13 11:06:01 UTC
(the post's health step). Max relationship `time_updated` is 2026-12-13 10:31:43. Store file mtime
2026-12-15 04:52:52 (round-14 metadata pass). **Why `--post` cannot promote:** `runPostProcessing`
never writes `brain_index_status`. The "read status=partial" is the honest consequence: the last
FULL run (12-13 06:xx force) left `partial` because its derive phases failed; the `--post` on 12-14
re-derived the data green but is not the writer of the status label.

**The post also ran without acquiring the mutex** — `docs/index-integrity/OPEN-WORK.md` (~line 3030)
records that the script's `script/index-lock.sh acquire r-post-lead` was **refused** (`s2-pb4` held
the lock), `$TOK` came back empty, and the script ran `bb index` anyway (bypassing the mutex). That
is a process fact, not a data defect; record it so the history is not misread as a clean run.

---

## 12. The `.tmp-un4` duplicate — an empty-relationship copy, not a fallback

`.tmp-un4/r/projects/c2f62d54…/brain.db`: mtime **Dec 10 00:19**, 346,648,576 B, `status='partial'`,
`time_updated` **2026-12-08 22:49:30**, 809 files, 126,236 symbols, **`brain_relationship` rows =
0** (measured: the `COUNT(*)` is 0; the 24,959 figure one sees is
`brain_index_status.total_relationships`, a stored self-report, not a row count), enriched 0.
`-wal` 0 B, `-shm` Dec 15 17:05. It is a **parse-only duplicate** — symbols and files, no
relationships — and **cannot be the certified store or a fallback**. The registry already records
it (`rebuildBlocked.secondCopy`: "…also reads 0 relationships - not a fallback").

---

## 13. What is required to certify R 10/10

Ordered by ownership and cost; 1–3 are code/data fixes, 4 is the status question.

1. **Close criterion 2's 77-row residual** (this lane's fix, pure metadata):
   - make the 17 empty-string rows visible — the pass must test
     `reasonCode IS NULL OR reasonCode = ''` (line 375), not `IS NULL` only;
   - give the file-level rows a branch the symbol join cannot drop — either a
     `source_symbol_id IS NULL` file-level path in the same pass, or a separate file-level backfill
     of the 60; and
   - **never write `bindingPolicy` to a GAP row** — a `reasonCode` only (writing a policy would
     launder GAP into by_design and improve coverage with no resolution).
   After that, re-run the strict query: expect 2,406/2,406 with a reasonCode.
2. **Address the live regex at `src/ast/real-r-analyzer.ts:1107`** — replace the literal test with a
   charCode loop (the file already has the `isPart` pattern at 1787) or, if the campaign explicitly
   exempts validation-only literals, amend criterion 8's wording and record the exemption. Leave it
   and the page says FAIL strict.
3. **Clear `status='partial'` and the 12 phase errors** — only a full run can set the status label
   (the existing store's label is written by a full run; `--post` never writes it). If the 12 errors
   are the 12-13 derive failures, a new full `--force` (or whatever the fleet decides promotes it)
   is required, **with the mutex actually acquired this time** (see §11). This is the Lead's/fleet's
   action, not just a metadata write.
4. **Fix the stale registry / handoff lines** (Lead's scope; I did not edit them):
   - `8_noRegex: PASS` → **FAIL strict** (1 live regex at 1107);
   - `7_resolvedCorrectly: PROJECTED PASS…` → **measured PASS 0.622 %** (8/1,286), with the 2,674
     unverifiable caveat;
   - `1_noUnknown` / `6_allKinds` "projected" → can be un-projected (measured);
   - the working line "4,157 resolved / 2,039 by_design / 48.3 %" is **stale** — live is
     **3,960 / 2,236** (full) and **3,910 / 2,234** (fleet); coverage **45.7 % NET / 34.6 % RAW**;
   - `storeStatus: partial` / `decisionState: NOT-DONE` is **correct** and should stay until the
     status question is settled; note `.tmp-un4` is a 0-relationship stale duplicate.

**What can be said right now without overclaiming:** R's *data* is clean (contract closes exactly,
0 dangling targets, 0 bound ambiguous, 0 prod→test, 0.622 % wrong over decided, 0 falsifier false
passes, 2,406 GAP rows all a corpus boundary with 0 present in `brain_symbol`). What is **not**
clean is (a) 77 per-row dispositions, (b) one live regex, (c) the store's own `status='partial'`
with 12 phase errors. **So: not 10/10 today; 10/10 is reachable with items 1–3, and item 4 is
bookkeeping.** Anything that prints "CERTIFIED 10/10" over this store is printing a label the store
itself contradicts.

---

## 14. Query appendix (all read-only, re-runnable)

Run against `DB=.tmp-r-lane/projects/c2f62d5408a8cc747accd26132610e6a10ab6a64/brain.db` with
`sqlite3 "file:$DB?mode=ro" '…'`; the three-scope table and direction cells were computed in Python
from one pass over `brain_relationship` left-joined to `brain_symbol`/`brain_file` (see §1). The
core predicates:

- **scope bucket:** `target_symbol_id IS NOT NULL` → resolved; else
  `json_extract(metadata,'$.isExternalTarget')=1` → external; else
  `json_extract(metadata,'$.bindingPolicy') IS NOT NULL` → by_design; else GAP.
- **criterion 2 strict residual:** GAP rows with
  `coalesce(json_extract(metadata,'$.reasonCode'),'')=''` → 77 (17 symbol + 60 file-level).
- **criterion 3:** `json_extract(metadata,'$.bindingBasis')='ambiguous-name-only'` → 546 total,
  `sum(target_symbol_id IS NOT NULL)` = 0.
- **criterion 4:** `target_symbol_id IS NOT NULL` and no `brain_symbol.id` match → 0.
- **criterion 1 control:** `exists(select 1 from brain_symbol b where b.name = leaf)` over GAP leaves
  → 0 of 2,406; over all 7,379 unresolved (fleet scope) → 2,185 (full scope 7,431 → 2,187).
- **errors:** `json_each(indexing_errors)` → 12 rows, 6 phases, timestamp 1797157998777/1797157998817
  = 2026-12-13 10:33:18 UTC.
- **criterion 8:** non-comment regex-literal scan of `src/ast/real-r-analyzer.ts` → 1 (line 1107).
- **criterion 7 / falsifier:** `python3 validation/r-lane/verify_r_whole_population.py --db "$DB"
  --corpus .corpus3/r-ggplot2` and `python3 validation/r-lane/falsify_r_checker.py --db "$DB"
  --corpus .corpus3/r-ggplot2 --n 200`.
