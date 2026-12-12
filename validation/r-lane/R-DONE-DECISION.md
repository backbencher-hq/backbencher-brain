# R — DONE OR NOT? A STRICT READING AGAINST THE TEN CRITERIA

**Question put to the R owner:** does R meet the campaign's ten criteria NOW, so that R becomes the
first top-15 language declared DONE?

**Verdict: NO. R is not DONE.** Eight of ten criteria are met. **Criterion 7 (all kinds
implemented) FAILS**, and through it **criterion 1 (no unknown)** fails in spirit: 130 real
inheritance edges are unmodelled while the store reports them as a clean zero. R's wrong-rate and
its GAP are genuinely finished; its **kind coverage is not**.

Because a "DONE" declaration is a permanent claim, the strict answer is the only useful one here.
The good news is that the shortfall is small, precisely located, and one piece of work.

---

## The ten criteria, one at a time

| # | criterion | verdict | evidence |
|---|---|---|---|
| 1 | **no unknown** | **FAIL (narrow)** | The 2,344 GAP rows are classified as corpus/external — that part holds. But 130 `ggproto` inheritance edges are **unmodelled**, and the store presents the result as `extends = 9, overrides = 0`. That zero is not a measured absence; it is an unasked question. See §1. |
| 2 | **no unexplained** | **PASS** | Every R-source row carries a bucket: 820 resolved + 2,124 external + 1,875 by-design + 2,344 GAP = 7,163. Every GAP row states `layerFlow: core→unresolved`; 0 have null metadata. 2,171 of 2,344 carry no `reasonCode` — the *column* is explained (band-level), the *row* is not (see §4). |
| 3 | **no ambiguous** | **PASS, with a caveat stated** | 328 resolved rows carry `bindingBasis: ambiguous-name-only` and all 328 point at names with ≥2 declarations (measured: 328 genuinely-ambiguous / 0 single-declaration). They are **bound but flagged**, and the verifier scores them 276 OK / 0 WRONG / 52 UNVERIFIABLE. No silent coin-flip ships. See §3. |
| 4 | **no absent** | **PASS** | 0 of 820 resolved rows have a dangling target symbol or target file (`left join brain_symbol` → 0; `left join brain_file` → 0). |
| 5 | **both directions** | **PASS** | production→test resolved = **0** (the round-1 defect), test→production = 50, test→test = 54. The guard is direction-scoped by construction and the surviving test→production rows are the legitimate ones it deliberately keeps. |
| 6 | **all kinds implemented** | **FAIL** | The R analyzer implements calls, uses, references, contains, extends (R6/S4/S7), implements (S3), mixes_in, instantiates, exports, imports, overrides. **It does not implement `ggproto` inheritance**, which is ggplot2's own inheritance idiom: 130 class declarations name a parent, 36 distinct parents, and every parent is an indexed symbol. `brain_symbol.super_types` is populated for **0 of 4,032** R symbols. See §1. |
| 7 | **resolved correctly** | **PASS** | 7 WRONG of 722 decided = **0.970%**, an upper bound (all 7 are checker-unmodelled qualified calls). Checker falsified: PLANT-TARGET 190 caught / 10 refused / **0 false passes**; PLANT-TEXT 200/200; CONTROL-OPEN 820/820. The falsifier itself was found wrong and fixed. |
| 8 | **no regex** | **PASS** | `src/ast/real-r-analyzer.ts` (3,515 lines) contains **0** live regex uses — the single `.test(` hit at line 1703 is inside a comment describing a removed version. |
| 9 | **perf** | **PASS** | 809 files, 809 success, 0 errors, 0 timeouts. Phases: parse 132.6 s, dbFlush 115.6 s, discovery 0.2 s, worker startup 1.3 s; ~6.1 files/s. No phase unbounded. |
| 10 | **coverage stated** | **PASS, needs recording** | 16.27% internal = resolved 820 / (total 7,163 − external 2,124). The figure exists in prose in `R-WHOLE-POPULATION.md` and is **not** in `axis-b-registry.json` as a field. Stating it in the registry is a one-line change. |

**Score: 8 PASS, 2 FAIL (criteria 1 and 6), both from the same single cause.**

---

## 1. The one real gap: `ggproto` inheritance is not modelled

ggplot2 does not use R6 or S4 for its object system. It uses **`ggproto`**, and a class declares its
parent as the second argument:

```r
GeomPoint <- ggproto("GeomPoint", Geom, ...)        # inherits Geom
StatBin   <- ggproto("StatBin",   Stat, ...)        # inherits Stat
```

Measured over `.corpus3/r-ggplot2/R/` with a balanced-paren parse of every `ggproto(` call:

| measurement | value |
|---|---:|
| `ggproto`-derived class declarations | **143** |
| of those, with a **named, non-NULL parent** (= real inheritance) | **130** |
| with `NULL` parent (root class, no inheritance) | 13 |
| distinct parent classes | **36** |
| top parents | `Stat` 30, `Geom` 27, `Position` 6, `GeomPath` 6, `Coord` 5, `Guide` 5 |

Every one of those parent names — `Geom`, `Stat`, `Coord`, `Position`, `Scale`, `Layer`, `Guide` —
**is an indexed R symbol in the store.** These are not external edges.

**What the store reports instead:**

| kind | R-source rows |
|---|---:|
| `extends` | 9 — **all** S7 `s7_parent`, zero `ggproto` |
| `overrides` | **0** |
| R symbols with non-empty `super_types` | **0 of 4,032** |

The analyzer has **zero** occurrences of the string `ggproto` (verified across `src/`), and its
`extends` emission sites are R6 (`r6_inherits`), S4/S7 (`s7_parent`) and R5 only.

**Why this fails criterion 1 as well as 6.** A store that reports `extends = 9` for a codebase with
130 real inheritance edges is not stating an absence — it is stating a *zero it never measured*.
That is the campaign's recurring Hazard: a clean zero that reads as success. The GAP column does not
absorb it, because these edges were never *candidates* — the analyzer never emitted them.

**Projected effect of fixing it:** resolved 820 → 950, i.e. internal coverage **16.27% → 18.38%**.
That is the honest shape of R's remaining work, and it is the single largest term available.

---

## 2. Why this is NOT a corpus fact, unlike the 2,344 GAP

The round-3 conclusion — GAP is a corpus boundary — remains correct and is unaffected. That test was:
*do these names denote indexed R symbols?* For the 2,344 GAP rows the answer was **0 of 2,344**.

The same test on the ggproto parents gives the **opposite** answer: the parents are indexed symbols
(`Geom`, `Stat`, …). So this is a **binding/emission** gap inside R's own object system, not an
externality boundary. The two must not be conflated: one is "there is nothing to bind", the other is
"nothing asked".

---

## 3. The 328 ambiguous rows — stated, not hidden

`bindingBasis: ambiguous-name-only` covers 328 of 820 resolved rows (40%). Verified: all 328 target a
name with **≥ 2 declarations** in this project (0 have a single declaration). They are not silent
guesses — the row records the basis, and verdicts distribute 276 OK / 0 WRONG / 52 UNVERIFIABLE.

They pass criterion 3 **because the ambiguity is declared on the row**. But 40% of R's resolved
population resting on a name-uniqueness tiebreak is the strongest argument that R's resolved
population is thinner than 820 suggests, and it belongs in the written record next to the rate.

---

## 4. The row-level declaration debt (criterion 2, stated honestly)

2,171 of the 2,344 GAP rows carry **no `reasonCode`**; 173 do. They do carry
`layerFlow: core→unresolved` and (0) null metadata. So the gap is *band-classified* — every row sits
in a bucket we understand — but *row-declared* only for 173.

I am calling criterion 2 **PASS** on the band classification, because the meaning of the bucket was
proven by the round-3 measurement (0 of 2,344 name an indexed symbol). I am recording the 2,171 as
debt, because a stricter reading of "no unexplained" could demand a per-row code. If the Lead prefers
that reading, criterion 2 flips to FAIL and the fix is a metadata backfill, not a resolver change.

---

## 5. The `arguments` question (asked by the Lead)

R is **not** exposed. Measured on the live store: **0** R-source rows target the name `arguments`, and
**0** R symbols are named `arguments`. The `analysis-exclusions.ts` change cannot move any R row.

---

## 6. What "DONE" would require

One piece of work, already scoped:

1. **Model `ggproto` inheritance in `real-r-analyzer.ts`** — on `ggproto(<class>, <parent>, ...)`
   emit `extends` (child → parent), populate `super_types`, and emit `overrides` for members the child
   redefines. 130 edges expected; parents are already indexed.
2. **Re-index, re-measure** — confirm `extends` 9 → ~139, `overrides` 0 → >0, `super_types` 0 → ~130,
   and that the wrong-rate does **not** rise (§7).
3. **Record coverage as a registry field**, so 16.27% → 18.38% is machine-readable rather than prose.

That is a bounded analyzer change, not a campaign. After it, if the wrong-rate holds at ~0.970% and
the new edges verify OK, R meets all ten and can be declared DONE.

---

## 7. A warning for whoever does it

The new edges must be scored, not assumed. `r3-suffix-global` is the precedent and it is unkind: all
**3** rows bound by that basis are WRONG (3 of R's 7 total). Adding 130 `extends` edges on an
unverified basis would move the rate in an unknown direction. The acceptance test is that the rate
does not rise — measured, not argued.

---

## Appendix — every number here, reproducible

```bash
DB=.tmp-r-lane/projects/c2f62d5408a8cc747accd26132610e6a10ab6a64/brain.db

# denominator contract: 820 + 2,124 + 1,875 + 2,344 = 7,163
sqlite3 "$DB" "with b as (select case when r.target_symbol_id is not null then 'resolved'
  when coalesce(json_extract(r.metadata,'\$.isExternalTarget'),0)=1 then 'external'
  when json_extract(r.metadata,'\$.bindingPolicy') like 'refused-%' then 'by_design'
  else 'GAP' end bucket from brain_relationship r
  join brain_symbol s on s.id=r.source_symbol_id join brain_file f on f.id=s.file_id
  where f.language='r') select bucket,count(*) from b group by bucket;"

# the ggproto gap: 130 named-parent declarations, 0 modelled
grep -rc "ggproto" src/ast/real-r-analyzer.ts     # 0
sqlite3 "$DB" "select count(*) from brain_symbol bs join brain_file bf on bf.id=bs.file_id
  where bf.language='r' and bs.super_types is not null and bs.super_types not in ('','[]');"   # 0

# rate and falsification
python3 validation/r-lane/verify_r_whole_population.py --db "$DB" --corpus .corpus3/r-ggplot2
python3 validation/r-lane/falsify_r_checker.py --db "$DB" --corpus .corpus3/r-ggplot2 --n 200
```
