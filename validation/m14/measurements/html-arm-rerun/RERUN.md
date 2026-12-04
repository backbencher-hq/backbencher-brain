# html arm — the whole-population re-run, and what it falsified

**Author: Muhammad Ishaq Khan.**

Fresh measurement over the whole admitted population, **not** the five straddled slices the
committed closure was built from. Every number below came from a command recorded beside it.

## The run

```
BB_CORPUS_ROOT=<corpus-root>/bb_tests/repositories \
  bun run script/m14/incoming-gate.ts html \
  'html,htm,xhtml,hbs,twig,pug,erb,mustache,ejs,liquid,njk,jinja,j2' 0
```

`maxFiles 0` = the whole population, one process, no chunking. Instruments are BUN scripts.

| | fresh run 1 | committed closure (2026-12-02) |
|---|---:|---:|
| admitted / parsed | **8,879 / 8,879** | 8,879 / 8,879 |
| repos | 93 | 93 |
| parse failures | **0** | 0 |
| degraded (regex fallback) | **0** | 0 |
| edges | **761,649** | 761,649 |
| resolved | **193,616** | 195,834 |
| amb(decl) | **15,072** | 12,854 |
| unresolved | **92,164** | 92,164 |
| bindOK | **17,397** | 17,397 |
| residual = amb(decl) + unresolved | **107,236** | 105,018 |

`EXIT=1` — clause 3 and clause 6 FAIL. That is the measurement, not a harness error.

## Finding 1 — the doc's 122,407 is not derivable from ANY measurement

`docs/analyzers/FINAL-ROUND-FOUR-LANES.md:3685` and `HTML-STATE.md:17` both assert
`html | 12,844 | 109,563 | 122,407`.

```
$ grep -rn "12,844\|12844\|109,563\|109563" validation/m14/measurements/*.json \
    script/m14/spec/html-completeness.json docs/analyzers/FINAL-ROUND-FOUR-LANES.md
validation/m14/measurements/nim-extended-census.json:77005:  "t12844",        <- a nim test name
validation/m14/measurements/nim-population.json:7630:  ".../tests/errmsgs/t12844.nim"
docs/analyzers/FINAL-ROUND-FOUR-LANES.md:3686:           <- the claim itself, and nothing else
```

**Neither 12,844 nor 109,563 appears in a measurement artifact.** 109,563 is `unresolved + bindOK`
(92,164 + 17,397 = 109,561, off by 2), so it folded a *verified* binding bucket into "unresolved";
12,844 is 10 below the closure's own amb(decl) 12,854. **The 122,407 is a hand-quoted figure whose
two addends disagree with the tree by 2 and by 10.** This is the same class as html's recorded
`9 → 1`: a number quoted forward and wrong.

The live residual is **107,236**, and it is the gate's own TOTAL line, not a subtraction.

## Finding 2 — the six rulings answer for NONE of the residual

Clause 3 needs every residual edge ruled. The declaration's six rulings are
`decorates · implements · renders · mixes_in · extends · part_of`.

| kind | edges | amb(decl) | unresolved | residual |
|---|---:|---:|---:|---:|
| decorates | 0 | 0 | 0 | **0** |
| implements | 0 | 0 | 0 | **0** |
| renders | 0 | 0 | 0 | **0** |
| mixes_in | 0 | 0 | 0 | **0** |
| extends | 0 | 0 | 0 | **0** |
| part_of | 0 | 0 | 0 | **0** |
| **six ruled** | **0** | 0 | 0 | **0** |

The residual is held by **different** kinds:

| kind | edges | amb(decl) | unresolved | residual |
|---|---:|---:|---:|---:|
| calls | 43,128 | 4,219 | 4,866 | **9,085** |
| uses | 541,816 | 6,541 | 87,241 | **93,782** |
| imports | 13 | 0 | 13 | **13** |
| references | 5,143 | 4,312 | 1 | **4,313** |
| exports | 3 | 0 | 1 | **1** |
| instantiates | 284 | 0 | 42 | **42** |
| **six holders** | | 15,072 | 92,164 | **107,236** |

The holders sum to **107,236 EXACTLY** — the partition is closed. **The declaration rules six kinds
that hold 0 edges and 0 residual, and is silent on the six that hold all of it.** A gate reading the
rulings map finds six entries and zero coverage.

## Finding 3 — clause 6 has NO state for "expressible, zero edges here"

Stated as a run falsifier, not prose (`ruling-state-probe.mts`, four arms):

| arm | declaration | clause 6 |
|---|---|---|
| S1 | the honest state — six kinds `expressibility.verdict: "produced"` + `count: 0` | **REFUSED** — "declared PRODUCED with NO edge count" |
| S2 | the shipped declaration — six kinds, no count, no expressibility | REFUSED — "6 of 14 NOT ANSWERED FOR" |
| S3 | all six `notExpressible` with reason + falsifier | REFUSED — 2 REFUTED by grammar |
| S4 | `edges: 0` instead of `count: 0` | REFUSED — same as S1 |

**S1 is the finding.** `rulingCount` (`incoming-gate.ts:3734`) returns `n > 0 ? n : 0`, so a ruling
that states `count: 0` — *the true count* — is indistinguishable from a ruling that states none, and
clause 6 refuses it with the sentence reserved for the html defect. **The check cannot express the
one honest state these six kinds are in.** A lane whose kind is genuinely produced by a delegate and
genuinely absent from the corpus has no way to say so.

## Finding 4 — the grammar refuter fires on a WORD, not a construct

`kindHasGrammarCandidate` substring-matches the language's vocabulary. html's 41 ids yield:

```
decorates  REFUTED  "attribute", "attribute_name", "attribute_value", "quoted_attribute_value"
renders    REFUTED  "element", "script_element", "style_element", "start_tag", "tag_name", ...
```

Every hit is a **markup** node — an attribute ON a tag, an element that IS a tag. None is a
declaration, a decorator, or a JSX element. `decorates` is not a `class="x"`. So the refuter's
`notExpressible` verdict for these two is **triggered by the substring `attribute`/`element`, not by
the construct**, and the six kinds' true state is neither "produced here" nor "not expressible":

```
vocabulary ids naming a DECLARATION or IDENTIFIER: 0
```

The markup grammar has no declaration node, so `decorates`/`implements`/`extends`/`mixes_in`/
`renders`/`part_of` *cannot be constructed by html's own grammar* — they arrive **only** through the
embedded-script seam, which the fixtures prove (`embedded-extended-types` publishes all four;
`embedded-heritage` publishes extends/overrides/instantiates). **That floor is what the declaration
must state, and clause 6 has no field for it.**

## Non-finding, re-measured not carried forward

The **straddle** the declaration's own `theBiasInThisMeasurement` disclosed, measured by subtraction
against the five-slice closure over the same 8,879 files and the same digest:

```
resolved   195,834 -> 193,616   (-2,218)
amb(decl)   12,854 ->  15,072   (+2,218)
unresolved  92,164 ->  92,164   (0)
```

**2,218 edges moved resolved → amb(decl)** when each repository was measured whole. The straddle was
real and the declaration named its direction correctly; its *size* was never measured until now.

## What this file is NOT

It is **not** a BOOM claim and **not** a pass. Clause 1 FAILS (107,236), clause 3 FAILS (0 of
107,236 ruled), clause 6 FAILS (0 of 14 answered). What it is: the fresh measurement, the
disagreement with the docs, and four named defects with their runs.

## Re-run every number here

```bash
export BB_CORPUS_ROOT=<corpus-root>/bb_tests/repositories
EXTS=html,htm,xhtml,hbs,twig,pug,erb,mustache,ejs,liquid,njk,jinja,j2

bun run script/m14/incoming-gate.ts html "$EXTS" 0                          # the arm
bun run validation/m14/measurements/html-arm-rerun/ruling-state-probe.mts   # clause-6 state arms
bun run script/m14/run-fixtures.ts --lang html                             # the six kinds, planted
```
