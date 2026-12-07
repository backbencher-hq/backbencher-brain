# JS LANE — the two measured defects and the instruments that price them

Everything here is READ-ONLY against the live store
(`~/.bb/projects/1d3d57103be91b8f9716d70199fe28a3f39245d9/brain.db`) and against this
repository's own 117 `javascript` files — the same population the store's javascript rows come from.
No instrument writes the store, and no instrument reindexes.

## The lane, before

| column | edges |
| --- | --- |
| bound | 136 (3.6%) |
| declared external | 560 (14.9%) |
| binding claim | 1,287 (34.3%) |
| **unresolved** | **1,771 (47.2%)** |

## Defect 1 — the bare-identifier READ site stamps a FALSE `isFieldAccess`

`real-javascript-analyzer.ts`, the bare-read emission site. `isFieldAccess` is the family's
statement *"a MEMBER was written at this site"*, and two consumers act on that meaning:
`parallel-indexer.ts:4171` refuses the name binding for every row carrying it, and
`pool-worker.ts:1403` reads it as written-site evidence. The site's own gate (`isMemberPart`, the
`p7?.type === "member_expression"` test immediately above it) already refuses any identifier whose
parent is a `member_expression` — so the marker was false on the rows it stamped.

`positions.py` proves it from the tree rather than from the metadata: on the 117 files, **2,664 of
the 2,822** rows this site emits are written where no `member_expression` encloses the identifier
(parameters, loop heads, call arguments, `return x`, class heritage).

`combined.py` prices it on the store's own rows: **919 rows** were refused under a predicate that was
not true of them. Re-applying production's own two statements gives

* 735 become verified binding claims (`<source>\0<name>`, counted in `bindOK`, never resolved),
* 131 bind a declaration the row's **OWN FILE** publishes (the store's `resolveTargetStmt` prefers the
  own file — no inference),
* 51 join the declared-external class (the external refusal evaluated on the true metadata),
* 2 bind an other-file declaration.

## Defect 2 — a `for-in`/`of` header is a lexical binding the model did not record

ECMA-262 §14.7.5.6 `ForIn/OfHeadEvaluation` creates a lexical binding for the header's left side.
The pinned grammar writes `for (const e of xs)` as `for_in_statement` whose `left` is a **bare
identifier node**, never a declarator, so `collectBindingModel` recorded no scope declaring those
names. `loophole.py` counts **374 such headers across 74 of the 117 files**.

## The projection

| column | before | after |
| --- | --- | --- |
| bound | 136 (3.6%) | 269 (7.2%) |
| declared external | 560 (14.9%) | 611 (16.3%) |
| binding claim | 1,287 (34.3%) | 2,022 (53.9%) |
| **unresolved** | **1,771 (47.2%)** | **852 (22.7%)** |

`projection.py` produces this table; it is a re-application of production's own statements to the
store's own rows, not an estimate.

## Falsification

Both fixes were reverted and the class re-counted on the same 117 files.

| class | at HEAD with the fix | with that fix removed |
| --- | --- | --- |
| Defect 1: rows at the bare-read site carrying the false marker | **0** | **3,016** |
| Defect 2: reads inside their own loop that failed to get a claim | **5** of 588 | **375** of 376 |

The Defect-2 row is the one that needs care: removing the fix does not merely fail to claim those
reads, it stops the analyzer emitting them at that site at all (the same-name dedup absorbs them),
which is why the population itself shrinks from 588 to 376. The count that is comparable across the
two arms is the UNCLAIMED one — 5 against 375.

Both reverts also turn the new fixture red
(`validation/m14/fixtures/javascript/bare-reads-are-not-field-access`): the Fix-2 revert fires all
three `forbidRelationships`, and the Fix-1 revert fails the `loopHeader\0e` expectation.

## Instruments

| file | what it measures |
| --- | --- |
| `live_lane.py` | the lane's four columns on the live store |
| `positions.py` | is the written identifier inside a `member_expression`? (the AST-position proof) |
| `loophole.py` | for-in/of headers written as a bare identifier (the missing binding) |
| `count_loop.mjs` | scope-precise: reads of a loop-header binding that did not get a claim |
| `count_class.mjs` | rows at the bare-read site carrying the false marker |
| `combined.py` | before/after on the store's own 919 rows, by production's own statements |
| `projection.py` | the four-column projection |
| `noise_split.mjs` | the noise-filter cost of the marker removal (3 rows, all binding-key exempt) |
| `noise_two.mjs` | the two `type`/`text` rows that would have been at risk — both survive as claims |
| `final_before_after.py` | claim-shape movement over the store's whole 3,754 rows |

The `.tmp-js-lane/` working copies carry the same bodies plus the driver `.mjs` files they generate.
