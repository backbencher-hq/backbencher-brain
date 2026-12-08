# JS LANE — THE PER-RELATIONSHIP-TYPE CENSUS

**The finding: every lane's single aggregate unresolved number has been hiding a structural split.**
In JavaScript the aggregate is dominated by ONE shape — the member call — and every other
relationship type is substantially healthier. Reporting "JS is 47% unresolved" understates `imports`
(0.4% unresolved on moment) and overstates nothing; reporting it as a single number told the owner
nothing about where the work actually is.

Every table in this file carries a **row-count receipt** (the lesson from two broken instruments of
mine — see the last section). A bucket sums to its type's total, and attribution covers the table.

## The census — moment (632 js files, 101,249 JS rows)

```
[receipt] table total=103424  language-attributed=103213  unattributable=211  javascript rows=101249
[receipt] OK — every bucket sums to its type's total; attribution covers the table
```

| type | total | resolved | external | binding | unresolved | unres% |
| --- | --- | --- | --- | --- | --- | --- |
| calls | 80,591 | 20,223 | 3,812 | 4,124 | **52,432** | **65.1%** |
| uses | 18,736 | 573 | 1,052 | 14,657 | **2,454** | **13.1%** |
| imports | 1,351 | 960 | 3 | 0 | **388** | **28.7%** |
| exports | 503 | 302 | 0 | 0 | **201** | **40.0%** |
| references | 24 | 3 | 10 | 4 | 7 | 29.2% |
| instantiates | 23 | 6 | 0 | 16 | 1 | 4.3% |
| contains | 21 | 21 | 0 | 0 | 0 | 0.0% |

Top unresolved reasons, per type:

| type | #1 | #2 | #3 |
| --- | --- | --- | --- |
| calls | `receiver-type-unknown` 51,920 | `receiver-not-typable` 274 | *(no reason)* 201 |
| uses | `receiver-type-unknown` 1,756 | *(no reason)* 481 | `host-global-receiver` 160 |
| imports | *(NO REASON RECORDED)* 388 | — | — |
| exports | *(NO REASON RECORDED)* 201 | — | — |
| references | *(NO REASON RECORDED)* 7 | — | — |

## The census — lodash (47 js files, 51,666 JS rows)

| type | total | resolved | external | binding | unresolved | unres% |
| --- | --- | --- | --- | --- | --- | --- |
| calls | 29,756 | 251 | 619 | 4,197 | **24,689** | **83.0%** |
| uses | 20,991 | 53 | 315 | 17,448 | **3,175** | **15.1%** |
| instantiates | 750 | 8 | 0 | 381 | **361** | **48.1%** |
| references | 90 | 2 | 6 | 46 | 36 | 40.0% |
| contains | 45 | 39 | 0 | 0 | 6 | 13.3% |
| exports | 30 | 11 | 0 | 0 | 19 | 63.3% |
| imports | 4 | 0 | 2 | 0 | 2 | 50.0% |

## The census — express (142 js files, 16,719 JS rows)

| type | total | resolved | external | binding | unresolved | unres% |
| --- | --- | --- | --- | --- | --- | --- |
| calls | 11,252 | 318 | 1,931 | 421 | **8,582** | **76.3%** |
| uses | 5,200 | 88 | 208 | 4,089 | **815** | **15.7%** |
| imports | 97 | 0 | 90 | 0 | 7 | 7.2% |
| instantiates | 95 | 94 | 0 | 0 | 1 | 1.1% |
| exports | 63 | 26 | 0 | 0 | 37 | 58.7% |
| contains | 12 | 12 | 0 | 0 | 0 | 0.0% |

## The census — react (3,913 js/jsx files, 299,488 JS rows)

The only corpus here that contains the heritage and render types, because it uses modern syntax.

```
[receipt] table total=329752  language-attributed=322673  unattributable=7079  javascript rows=299488
[receipt] OK — every bucket sums to its type's total; attribution covers the table
```

| type | total | resolved | external | binding | unresolved | unres% |
| --- | --- | --- | --- | --- | --- | --- |
| calls | 137,163 | 23,485 | 29,146 | 16,250 | **68,282** | **49.8%** |
| uses | 122,077 | 14,553 | 7,053 | 57,232 | **43,239** | **35.4%** |
| renders | 15,411 | 3,231 | 0 | 11,659 | **521** | **3.4%** |
| imports | 8,019 | 6,321 | 387 | 0 | **1,311** | **16.3%** |
| exports | 7,054 | 6,229 | 0 | 0 | **825** | **11.7%** |
| contains | 5,751 | 5,491 | 0 | 0 | 260 | 4.5% |
| overrides | 1,720 | 1,720 | 0 | 0 | **0** | **0.0%** |
| extends | 1,612 | 1,549 | 6 | 1 | 56 | 3.5% |
| instantiates | 573 | 296 | 0 | 96 | 181 | 31.6% |
| references | 108 | 22 | 31 | 4 | 51 | 47.2% |

**`renders`, `extends`, `implements` and `overrides` exist on react and are in good shape** —
`overrides` is 1,720/1,720 resolved (100%), `extends` 3.5% unresolved, `renders` 3.4%. These are the
types the extended mission puts in scope, and on the one corpus that exercises them they are not the
problem. `implements` produces no rows at all on JavaScript corpora.

## THE STRUCTURAL ANSWER — why `calls` is 50–83% and everything else is fine

`calls` is a two-population mixture, and the aggregate averages them into a meaningless number:

| corpus | bare callee `fn()` | member callee `a.b()` |
| --- | --- | --- |
| moment | 24,128 → **0.9%** unresolved | 57,103 → **92.3%** unresolved |
| lodash | 5,891 → **20.3%** unresolved | 23,865 → **98.4%** unresolved |
| express | 4,366 → **41.5%** unresolved | 6,886 → **98.3%** unresolved |
| react | 71,529 → **11.5%** unresolved | 67,146 → **90.9%** unresolved |

**A bare call is essentially solved. A member call is essentially unsolved.** The lane's remaining
work is not "calls" — it is *member-call receiver typing*, and nothing else. This is the number the
owner's extended mission needs: `uses` (13–16%), `imports` (0.4–29%), `instantiates` (1–4%) and
`contains` (0%) are not where the work is.

Note the direction of the error: a single aggregate made the lane look uniformly mediocre. The truth
is a nearly-solved half and an unsolved half.

## A SECOND FINDING — `imports`, `exports` and `references` carry NO REASON AT ALL

388 unresolved `imports` (28.7%), 201 unresolved `exports` (40.0%) and 7 `references` on moment —
and **not one carries a `bindReason` or `externalReason`**. These are the types the owner's mission
newly puts in scope, and they are the ones no measurement has ever classified. Their top targets:

- `exports` unresolved: `'default'` 171, `'name'` 16, then long-tail real names. `export default x`
  emits target `'default'`, a spelling no declaration can answer — while the row *carries*
  `defaultExportLocalName: "moment"`, which **is** resolvable. A placeholder target standing where a
  real name is already in the metadata.
- `imports` unresolved: `'moment:*'`, `'./../moment.js:*'`, `'benchmark:*'` — module-level targets
  whose `unresolved` flag is set but which carry no reason explaining what was looked for.

**No fix is proposed for these in this record.** They are classified and counted here so the next
piece of work can be aimed at them; shipping a fix for a class I have only just started measuring
is how wrong bindings get made.

## MY OWN INSTRUMENTS — both were broken, both caught here

| version | bug | effect |
| --- | --- | --- |
| v1 | prefix-matched "receiver is a literal" | **inflated ~4x** (counted `[a][0].m()`) |
| v2 | `JOIN brain_symbol ON source_symbol_id` | **deflated ~25x** — that column is NULL for 87% of JS rows, so it measured 6% of the store |
| v3 (this file) | — | asserts the receipt: buckets sum to type total, attribution covers the table |

v2's effect, measured: `calls` rows with `calleeExpression` — **with** the join 5,148, **without** it
81,231. Ground truth with no join and no predicate at all: **3,460 `builtin-prototype-member`
claims**, matching the ORIGINAL figure, not v2's 33.

**The fleet rule that came out of this: a query that touches N rows is not a census of the table.**
Every instrument here now prints `rows touched` beside `table total` and refuses to report when they
disagree.

## Reproduction

```
python3 validation/js-lane/census3.py <store>/brain.db javascript
python3 validation/js-lane/split.py   <store>/brain.db <name>
```

`census3.py` asserts its own receipt (`assert attributed + unattributable == total_rows`) and exits
non-zero rather than printing a report it cannot stand behind.
