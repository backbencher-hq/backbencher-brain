# JS LANE — CLASS A, AND A ORDERING DEFECT THAT MAKES THE R1 REFUSAL A NO-OP

Two results. The second was found while doing the first and it is more important.

---

# PART 2 FIRST — `applyR1ScopingRefusal` never sees the rows it exists to refuse

## The defect, proven by running the pass directly

The lead's r1 scoping pass is **correct in isolation and unreachable in the pipeline.**

Invoking the SHIPPED build's own exported function against a populated moment store:

```
applyR1ScopingRefusal(db, "6d6846539e…")  ->  {"scanned":21039,"withdrawn":16475,
                                               "resolvedBefore":22345,"resolvedAfter":5870}
```

**21,039 scanned, 16,475 withdrawn, resolved 22,345 → 5,870.** The pass works perfectly.

But `bb index --force` on the same corpus, twice, leaves resolved at **22,345** — unchanged, no
`r1 scoping refusal` log line, `withdrawn: 0`.

## Why: it is called before the bindings it refuses exist

| what | where |
| --- | --- |
| `applyR1ScopingRefusal(...)` — the **only** call site | `parallel-indexer.ts:8006`, inside `storeResults` |
| strategy 1 WRITES `bindingBasis='r1-qualified-name'` | `parallel-indexer.ts:8484`, inside `resolveRelationships` |
| `resolveRelationships` is called from | `parallel-indexer.ts:11660`, inside `runPostProcessing` |

`storeResults` runs first and flushes rows; `resolveRelationships` runs afterwards in post-processing
and creates the r1 bindings. So on a fresh index the refusal scans a table where **no row yet carries
`bindingBasis='r1-qualified-name'`**, withdraws nothing, and the r1 bindings are written immediately
afterwards and never revisited.

The comment says otherwise — `parallel-indexer.ts:7988`: *"This is the insert-time resolve arm; the
deferred arm gets the same call in `resolveRelationships`."* **There is no deferred arm.**
`grep applyR1ScopingRefusal` returns exactly two lines: the definition and that one call.

## Why this matters beyond the count

The lead measured "39,416 scanned / 29,180 withdrawn" on react, and that measurement is **true of the
function and false of the product.** A store built by `bb index` does not have those withdrawals
applied. My re-index of moment with the fix built into `dist/` still reports 22,345 resolved.

**This is Hazard 5's sibling**: the previous bug made the pass scan 16% of its population; this one
makes it scan a population that does not exist yet. Both produce a confident, clean-looking zero.

## The recommendation

Hoist the call to where the bindings exist — i.e. invoke `applyR1ScopingRefusal` from
`resolveRelationships`, after strategy 1's UPDATE and after the other resolvers, or (equivalently)
call it again at the end of `runPostProcessing`. The pass is already idempotent and needs no change
to its own logic: it selects on `bindingBasis` + `is_cross_file`, and withdrawal is a NULL write.

**Do not change the pass. Change when it runs.** Its reachability logic reproduced exactly in my
Python simulation (withdraw 16,155 / keep 4,108 / no-source 776 on 21,039 rows, against the real
pass's 16,475 / 4,564 — the difference is the 776 rows with no source file, which the pass also
skips), so there is nothing to fix inside it.

---

# PART 1 — CLASS A, EXHAUSTIVELY ENUMERATED

A row whose SOURCE FILE declares the target's name, yet the row bound a declaration in a DIFFERENT
file. Every count is over every resolved row; the script asserts `examined == resolved`.

| corpus | resolved | rows whose source file declares the name | **CLASS A fix targets** (LOCAL+NESTED) | excluded |
| --- | --- | --- | --- | --- |
| moment | 22,345 | 201 | **181** (180 LOCAL, 1 NESTED) | 20 |
| express | 1,069 | 232 | **212** (212 LOCAL) | 20 |
| lodash | 2,351 | 29 | **28** (15 LOCAL, 13 NESTED) | 1 |
| react | 79,222 | 16,430 | **9,565** (9,280 LOCAL, 285 NESTED) | 6,865 |

By type on react: calls 10,896 · exports 2,910 · uses 1,632 · renders 626 · contains 263 ·
extends 52 · instantiates 32 · imports 19 (before the exclusions below).

## Two classes that LOOK like class A and are NOT — both were my error first

I initially reported 2,850 class A `exports` rows on react and 232 on express. **Both were wrong.**

**1. `exports` rows are not references to a local.** An `exports` row's target is the RECEIVING
module's binding, so "the source file also declares this name" says nothing about which name the row
meant. Verified counter-example:

```js
// react fixtures/flight-ssr-bench/print-helpers.js:54
module.exports = {printGrid};
// bound to bench-server.js:20 — which is:
const {printGrid} = require('./print-helpers');   // <-- the CORRECT receiver
```

Counting these would have handed the lead 2,850 fake fix targets on react alone. They are reported as
`EXPORT-ROW`, excluded.

**2. A CommonJS `require` alias is an IMPORT, whatever the symbol table calls it.**

```js
// express test/req.fresh.js:5
var shouldSkipQuery = require('./support/utils').shouldSkipQuery
```

The symbol table records a `variable` symbol in the file, so a declaration-existence test calls it
LOCAL — but the name arrives from another module and the cross-file binding may well be right.
Detected from the source line (the only place the `require` is visible) and reported as `IMPORTED`,
excluded. 15 on express, 3,955 on react.

## What each class A row SHOULD bind to

**The same-file declaration is right, and the store names it.** Every LOCAL case was verified by hand
against source; three independent examples:

```js
// express test/req.query.js:10   var app = createApp();
//   bound to  createApp @ test/app.render.js:574   (function createApp() { … app.engine('.tmpl') })
//   CORRECT: createApp is declared at test/req.query.js:94  (function createApp(setting) { … })
//   two DIFFERENT functions with different signatures — the same-file one takes `setting`

// react fixtures/flight-ssr-bench/bench-server.js:370   main().catch(…)
//   bound to  main @ compiler/packages/react-forgive/scripts/build.mjs:30
//   CORRECT: declared at bench-server.js:61  (async function main())

// moment benchmarks/set.js:28   tests['set ' + unit] = createTest(unit);
//   bound to  createTest @ benchmarks/compare.js:15
//   CORRECT: declared at benchmarks/set.js:5
```

In all three the same-file declaration exists, is unique in that file, and the bound target is a
different function in a different file. **Lexical scope is decisive here** — a bare identifier in a
CommonJS module cannot mean another module's non-exported declaration.

**This is NOT the UMD case.** The `moment(...)` bindings (the largest single block, 15,601 "class C")
are a different problem: `benchmarks/*.js` call `moment(...)` from `require('./../moment.js')`, but
the root bundle declares no `moment` symbol at all — it assigns `global.moment = factory()`. There
the source file does NOT declare the name, so those rows are not class A, and a same-file preference
would do nothing for them. **They need the import to be resolved (or the row left NULL), not a
scope preference.** The lead's r1 refusal is the right instrument for them.

## The recommendation for class A

A same-file declaration, when exactly one exists, is a stronger fact than a project-wide
qualified-name match, because lexical scope is not a heuristic. The rule is safe under three
conditions, all of them checkable:

1. the row's source file declares the name (already computed);
2. **exactly one** such declaration exists in that file — with two, the bare name is genuinely
   ambiguous and must stay unresolved (lodash's 13 NESTED cases are the shape to test this on);
3. the name is not import-bound in that file (the `IMPORTED` exclusion above).

Under those conditions the correct target is the same-file symbol, and **no cross-file binding can
be right**. That is an unrefutable statement, which is why it is safe to act on rather than merely
prefer.

---

## Receipts

`validation/js-lane/class_a.py` prints `rows examined` against the store's own resolved total and
asserts they are equal. This turn's numbers:

```
moment   resolved=22345  examined=22345
express  resolved=1069   examined=1069
lodash   resolved=2351   examined=2351
react    resolved=79222  examined=79222
```

Every row classified `LOCAL`/`NESTED`/`IMPORTED`/`EXPORT-ROW`; the four sum to the class-A total.

## Reproduction

```
python3 validation/js-lane/class_a.py <store>/brain.db <corpus> .corpus/<corpus>
node .tmp-js-lane/runpass.mjs <store-copy>.db <projectId>   # proves the r1 pass is a no-op in situ
```
