# PHP — the `bindingVerified` double-count question, settled by a planted control

Written 2026-12-02 on `analyzer/PHP-final`. The question was raised by the JavaScript lane: does a
ruling class sum `bindingVerified` dump rows into the residual, even though the gate's own doctrine
treats `bindingVerified` as a VERIFIED outcome (`marks.bind`, which never reaches `marks.unres`)?

## The answer, per surface

| surface | reads `bindingVerified` into a residual? | how it is decided |
| --- | --- | --- |
| `script/m14/incoming-gate.ts` `tally` (`:2254`) | **NO** | `case "bindingVerified": … marks.bind++; break` — its own bucket, with a comment saying why |
| `script/m14/incoming-gate.ts` `clauseResults` | **NO** | residual is `t.ambiguousByDecl + t.unresolved`; neither term is fed by a binding outcome |
| `script/m14/php-cause-census.ts` (`:128`, `:154`, `:161`) | **NO** | `if (r.outcome !== "unresolved") continue` — every non-`unresolved` row, bindings included, is skipped before any class count |
| `validation/m14/instruments/php/cause-rulings.json` | **NO** | every ruling declares `parsed=6424/6424 …` and an `edges` count; none is a binding count |

## The control (this is the part that can fail)

A claim with no falsifier is prose, so the census was run twice — once on the dumped rows as-is, once
on the same file with **5,000 synthetic `bindingVerified` rows appended**:

```
bun script/m14/php-cause-census.ts --from validation/m14/tmp/php-dc/base.txt
bun script/m14/php-cause-census.ts --from validation/m14/tmp/php-dc/planted.txt
```

| | `bindingVerified` seen | `unresolved` | bareName | qualifiedName | memberTarget | partOfPathTarget |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| base | 21,448 | 4,984 | 4,625 | 302 | 37 | 20 |
| **planted +5,000** | **26,448** | 4,984 | **4,625** | **302** | **37** | **20** |

The plant REGISTERED (21,448 → 26,448) and moved **not one class count**. The check can fail — it
was handed 5,000 rows of the exact shape it would have to be fooled by — and it did not move.
**PHP does not double-count bindings. The lead, for this lane, is negative.**

## Two things the control accidentally proved, which matter more

**1. The census is silently population-blind without `BB_CORPUS_ROOT`.** `CORPUS` defaults to
`$PWD/.corpus`, which does not exist in this worktree, so `repoOf` returns `"?"` for every row and the
repo spread collapses. The same base dump, same bytes:

| env | bareName repos | multi-repo rows | single-repo rows |
| --- | ---: | ---: | ---: |
| `BB_CORPUS_ROOT` unset | 1 | 0 | 4,625 |
| `BB_CORPUS_ROOT=<corpus-root>/bb_tests/repositories` | **6** | **63** | **4,562** |

An unset root makes every multi-repo class read as single-repo — i.e. it manufactures exactly the
`bareNameSingleRepo` "honest remainder" buckets. Any ruling measured without the variable must be
re-measured.

**2. This lane's cited evidence and its declared counts do not agree, and the counts are the wrong
set.** The declaration's five cause rulings cite `validation/m14/measurements/php-gate-whole-2026-10-23.txt`
as the falsifier's input, and **that file does not exist**. The run that was handed over as "a completed
whole-population run" (`php-gate-index-2026-12-02.txt`) is a **mid-run stdout capture**: 6,404 files
reported parsed, 31,845 `DUMP` rows, **no `TABLE 1` row, no `TOTAL` row, no BOUND footer**. Its own
outcome tally is `unresolved 4,984` plus `ambDeclOnly 2,379 + ambBoth 840`. Against that, the
declaration claims **29,227** `bareNameExternalEvidence` edges and a **48,378** dispositioned total.
The census over the handed-over dump finds **4,984** unresolved rows in total — a factor of ~9.7.

**No tracked artifact in this worktree contains the string `213697` or `213,697`**, the residual the
brief attributes to this lane. The number is un-sourced, and so is the 48,378 it is being compared to.
Both are being re-measured from a whole-population run rather than carried forward.
