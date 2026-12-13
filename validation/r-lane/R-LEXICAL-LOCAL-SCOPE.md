# `lexical-local` — SCOPED AS NAMED DEBT (cross-language question)

**Raised by the R lane in round 6.** My own phrasing: "arguably locals should never become project
symbols at all." This document scopes that rather than leaving it as a slogan, because it is a
**cross-language** decision, not an R fix.

**Headline: it is NOT an R defect. R is the only surveyed language that does *not* record local
nesting, and the R variables it emits come almost entirely from `tests/`.**

---

## 1. What the R store actually contains

Measured on the surviving `brain_symbol` (126,236 rows; 4,032 R):

| measurement | value |
|---|---:|
| R symbols with an `owner_symbol_id` (i.e. recorded as nested) | **39** |
| R symbols top-level (owner NULL) | 3,993 |
| R symbols of type `variable` | 2,896 |
| of those, top-level (owner NULL) | **2,888 (99.7%)** |
| `brain_symbol.scope_kind` populated for R | **0** |

**The obvious inference is wrong, and checking it is the point.** I expected R to be flooding the
symbol table with function parameters. It is not:

```
R/bin.R emits ONLY functions — bins, is_bins, print.ggplot2_bins, bin_breaks, …
none of `breaks`, `closed`, `fuzz` (its parameters) appears as a symbol.
```

The analyzer already declines to emit locals in production code. So where do 2,888 variables come
from?

| namespace | R variables |
|---|---:|
| `tests/` | **2,514 (87%)** |
| `R/` | 317 |

The variable-heavy files are all tests: `test-theme.R` 121, `test-facet-grid-.R` 112,
`test-scale-.R` 98. Those are top-level **test-fixture bindings** (`p <- ggplot(...)`,
`df <- data.frame(...)`), which are genuine file-scope declarations, not scope errors.

**So the 124 within-`tests/` collisions are test fixtures sharing short names (`p`, `df`, `x`) —
a real ambiguity, but one confined to a namespace R never ships.**

---

## 2. Is this R-specific? No — R is the odd one out, and here it is the *better* one

I sampled other lanes' stores read-only to see whether "locals become project symbols" is general:

| store / language | total vars | nested (owner set) | reading |
|---|---:|---:|---|
| `bbdata-readonly` (mixed, 524 MB) — `yaml` | 4,300 | **4,294 (99.9%)** | nesting recorded |
| same — `go` | 4,643 | 2,207 (47.5%) | nesting recorded |
| same — `javascript` | 2,854 | 797 (27.9%) | nesting recorded |
| `.tmp-py-lane` — `python` | 773 | **758 (98.1%)** | nesting recorded |
| `.tmp-java-lane` — `bash` | 47 | 47 | nesting recorded |
| `.tmp-ts-lane` — `typescript` | 6,590 | 18 (0.3%) | mostly top-level by design (module scope) |
| **`.tmp-r-lane` — `r`** | **2,896** | **8 (0.3%)** | **no nesting recorded** |

Most languages record nesting where a nesting exists. R does not: `owner_symbol_id` and
`scope_kind` are effectively unused for R (39 and 0). That is an **emission gap in
`real-r-analyzer.ts`**, not a resolver question — and it is *not* currently causing wrong edges,
because the analyzer also declines to emit production locals.

### So: would a local-suppression rule delete real edges?

**For R: no — it would delete almost nothing real, and it is the wrong instrument anyway.**

- The 2,514 variables in `tests/` are **top-level fixtures at file scope**. A suppression rule that
  deletes "locals" would miss them (they are not locals) or, if written as "delete test-file
  variables", would delete genuine declarations and the `contains` structure that depends on them.
- The 317 in `R/` are top-level constants and object fields.
- R's ambiguity is therefore **not** an over-emission of locals. It is a name-collision across
  files of short fixture names — which the round-6 `namespace-reach` and `same-file` bases already
  address for the cases that are decidable.

**Kind census of the 29 namespace-split names** (the ones my pass resolves): 26 have a `variable`
copy / 16 `function` / 11 `property` / 4 `class` / 3 `method`. **21 of the 29 have a callable
copy**; only **8 are variable-only**. So suppressing variables would touch at most 8 of 29, and
would not be the reason those 29 became decidable — the namespace rule already decides them.

---

## 3. Recommendation

1. **Do not build a local-suppression rule for R.** The instrument does not fit the defect. The
   defect is short-name collision across files, and the `same-file` / `namespace-reach` bases in
   `src/ast/r-binding-metadata-passes.ts` address exactly the decidable part of it.
2. **Record the R nesting gap as debt, separately, with its own id.** `owner_symbol_id` and
   `scope_kind` are unpopulated for R (39 / 0 of 4,032). That is a real coverage asymmetry versus
   python/go/yaml and it should be either implemented or declared deliberately out of scope. It
   does **not** block any acceptance criterion today, because R does not emit the locals it would
   describe.
3. **The cross-language question belongs to whoever owns the symbol model, not the R lane.** If a
   "locals are not project symbols" rule is ever wanted fleet-wide, the evidence above says the
   population to consider is `typescript` (6,590 top-level) and `r` (2,888), and that the rule's
   risk is deleting file-scope test fixtures that look local but are not.

---

## Appendix — reproduce

```bash
DB=.tmp-r-lane/projects/c2f62d5408a8cc747accd26132610e6a10ab6a64/brain.db

# R nesting is unused
sqlite3 "$DB" "select count(*) from brain_symbol bs join brain_file bf on bf.id=bs.file_id
  where bf.language='r' and bs.owner_symbol_id is not null;"                       # 39
sqlite3 "$DB" "select count(*) from brain_symbol bs join brain_file bf on bf.id=bs.file_id
  where bf.language='r' and bs.symbol_type='variable' and bf.relative_path like 'tests/%';"  # 2514

# the production analyzer emits no locals
sqlite3 "$DB" "select bs.name from brain_symbol bs join brain_file bf on bf.id=bs.file_id
  where bf.relative_path='R/bin.R' order by bs.line_start;"                        # functions only
```
