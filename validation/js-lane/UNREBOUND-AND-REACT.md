# JS LANE — REACT UNAVAILABLE, AND THE UN-REBOUND POPULATION MEASURED

Two units. The react row is unavailable and I am not guessing it. The un-rebound population is
measured, and one class in it turns out to be **provable and implementable**.

---

# UNIT 1 — REACT: UNAVAILABLE (third attempt, stopped as instructed)

I attempted react three times after the lead's disk reclamation. Every run reached a different
failure, and **none produced a store whose derived phases completed**, so there is no honest
post-fix react row.

| attempt | outcome |
| --- | --- |
| 1 (turn 7) | store destroyed — malformed DB, 2,425 of 7,006 files, disk at 4.1 GB |
| 2 | `--force` completed with `EXIT=1`: **2 of 7,008 files could not be stored** (`index is INCOMPLETE`), derived `partial`; `--post` then **died at phase 1/10** on disk exhaustion |
| 3 | `--post` completed with `EXIT=1`; **`database is locked` × 7**, including `r1 scoping refusal failed` and `multi-lang type refusals failed` |

The last run left a store with `quick_check = ok`, 406,574 relationships and 246,531 resolved — but
**`refused-r1-bare-leaf-unscoped` = 0 and `rebound-js-same-file-declaration` = 0**, i.e. both passes
this campaign cares about **never committed their work** because each was blocked by the lock. A
table built from it would have reported "react: 246,531 resolved, 0 withdrawn" — a clean-looking
number describing a store where the passes did not run. **That is the exact defect shape I found in
the r1 wiring, so I am refusing the number rather than reporting one with a caveat.**

I deleted the unusable store (freed 1.6 GB) rather than mine it. **React post-fix = unavailable, not
zero and not unchanged.**

The `database is locked` cause was partly mine: I launched a second `--post` while the first was
still live. One run at a time per store is a rule I stated and then broke; the third attempt was
serialised and still lost phases to another lane's concurrent index.

**What react is needed for:** it is the only corpus with `renders`/`extends`/`overrides`. My pre-fix
measurement of those (renders 1,047 wrong of 3,234; extends 950 of 1,581; overrides 0 of 1,766) stands
— it was taken on a valid DB — but it describes the **pre-fix** code and predicts nothing about
post-fix. A clean react row needs roughly 1.6 GB free plus a serialised `--force` **and** `--post`.

---

# UNIT 2 — THE UN-REBOUND POPULATION

The lead's question: are express's 14 `fromCrossFile` + 3 `importBound` rows rebindable, or must they
become a named class? I classified **the whole population those came from**, not just the 17, so the
answer is measured.

Receipts are printed against the store's own counts, and the classifier's buckets are asserted to sum
to the population.

| corpus | unbound-with-spelling | owned by the r1/same-file family | ELSEWHERE-UNREACH | DECLARED-IN-SOURCE | IMPORT-PROVABLE | NOT-A-REFERENCE |
| --- | --- | --- | --- | --- | --- | --- |
| moment | 97,554 | 16,475 | 15,732 | 450 | **18** | 275 |
| express | 17,084 | 403 | 18 | 341 | **18** | 26 |
| lodash | 52,282 | 46 | 1 | 36 | **0** | 9 |

`DECLARED-IN-SOURCE` is not a defect — those 450/341/36 rows **are** what `applyJsSameFilePreference`
rebinds (it produces exactly 450 / 335 / 36 on these stores). The classifier counts the population
before the pass runs.

## ANSWER: yes, there is a provable class, and it is small and real

**36 rows across all three corpora (18 moment + 18 express + 0 lodash)** have a genuine answer
reachable through the import chain. Verified by hand, not inferred:

```js
// moment src/lib/moment/add-subtract.js:1
import { get, set } from './get-set';
// …line 47
setMonth(mom, get(mom, 'Month') + months * isAdding);
// src/lib/moment/get-set.js:19
export function get(mom, unit) { … }
```

The file imports `get` from `./get-set`; `get-set.js` exports `get`. The target is provable. The
`imports` rows for the same name already resolve, so the store holds the fact and the `calls`/`uses`
rows beside it were left unbound — the campaign's recurring shape, a true fact nobody read.

```js
// express test/acceptance/auth.js:1
var app = require('../../examples/auth')
// examples/auth/index.js:12
var app = module.exports = express();
```

Same shape. The `examples/*/index.js` each export their own `app`.

**Classification: IMPORT-PROVABLE — implementable, and I recommend it as a separate small pass.**
It is NOT the same-file preference: the correct target is in the imported module, not the caller's
own file, so it cannot be folded into `applyJsSameFilePreference` without violating that pass's
premise. The rule would be: *a bare name, unbound or r1-refused, where the source file imports a
relative module whose own exports declare that name, and exactly one such import does.*

## THE UMD CLASS: confirmed unresolved-with-reason, and it is the dominant one

```
moment: rows naming `moment` that are RESOLVED         =      0
        rows naming `moment` that are r1-refused       = 15,693
```

Exactly the requested disposition: **nothing resolved, everything carrying a named cause**
`refused-r1-bare-leaf-unscoped`. No same-file declaration exists (the root bundle has only
`global.moment = factory()`), so there is nothing correct to point at, and no pass should try. This
is a settled class, not a gap.

## What must be recorded as a named class and left alone

**`ELSEWHERE-UNREACH`: 15,732 moment / 18 express / 1 lodash.** Declared somewhere in the project but
no import path from the source file reaches it. For moment this is almost entirely the same UMD
population seen through a different filter. These are **not** rebindable by evidence — the honest
state is unresolved, and they already carry a reason. **Recommendation: record as
`no-provable-target` and do not build a pass for them.** Any pass that bound them would be guessing.

---

## A CORRECTION TO MY OWN WORK, INSIDE THIS TURN

My first run of the part-2 classifier reported **720 moment rows as "the same-file pass should have
taken these"** — implying my module had a bug. It did not. My *classifier* had ignored the two
exclusions the module deliberately applies: 269 of the 720 were `exports` rows (whose target is the
receiving module's binding) and 1 was `contains` (a declaration fact). The module was right and the
audit of it was wrong.

**A classifier that disagrees with the thing it audits had better be the one that is wrong** — same
lesson as the four checker bugs last turn, caught the same way, by reading the rows rather than the
totals.

## Receipts

```
moment   unbound-with-spelling 97,554   family owned 16,475   classified 16,475
express  unbound-with-spelling 17,084   family owned    403   classified    403
lodash   unbound-with-spelling 52,282   family owned     46   classified     46
```

Buckets are asserted to sum to the family-owned population; the script exits non-zero otherwise.

## Reproduction

```
python3 .tmp-js-lane/part2.py <store>/brain.db <corpus> .corpus/<corpus>
```
