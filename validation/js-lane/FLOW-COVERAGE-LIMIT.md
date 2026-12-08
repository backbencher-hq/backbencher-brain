# FLOW-TYPED JAVASCRIPT — an existing fallback that cannot close the gap

Two questions from the lead, answered from the existing store. **No rebuild performed.**

---

# Q2 FIRST — there IS Flow handling, and it fails on these files for a reason no configuration fixes

`src/ast/engine.ts` already carries a Flow fallback, `maybeFlowFallback`, with four gates and
substantial measured justification (React @ 6ff2574: the JS grammar rejected 782 of 1,450 authored
`.js` files; 753 of those carry a Flow pragma; the TypeScript grammar parses 426 clean and TSX
cleans 141 more).

**All four unparseable files DO carry `@flow`**, so gate 3 passes and the fallback is genuinely
attempted. It fails **gate 4** — "the fallback tree must parse CLEAN":

| file | javascript | typescript | tsx |
| --- | --- | --- | --- |
| ReactFlightClient.js | ERROR | ERROR | ERROR at **line 181 `=> mixed`** |
| ReactFizzServer.js | ERROR | ERROR | ERROR |
| ReactFlightServer.js | ERROR | ERROR | ERROR |

TSX recovers furthest — it reaches line 181 of a 192 KB file — and then fails on **`mixed`**, which
is a Flow-only type with no TypeScript equivalent (`unknown`/`any` are different types and Flow
treats `mixed` as the top type requiring narrowing). The line:

```js
type PendingChunk<T> = {
  status: 'pending',
  value: null | Array<InitializationReference | (T => mixed)>,
```

**There is no Flow grammar in the dependency tree.** Registered grammars are tree-sitter-javascript,
-typescript, -tsx, -bash, -c, -clean, -clojure, -cpp, -c-sharp, -css, -dart, -elixir, -erlang,
-fsharp, -go … and no `tree-sitter-flow`. So there is no existing path that parses these files, and
none can be enabled.

**ANSWER: record Flow-typed JS as a COVERAGE LIMIT, not a defect.** The fallback is real, tested and
documented; it is bounded by gate 4 by design, and relaxing that gate would trade a JS error tree for
a TS error tree — the exact thing the gate exists to prevent. Closing it needs a Flow grammar, which
is a dependency decision, not an analyzer fix.

---

# Q1 — the bounded population, measured

The four files are imported **590 times from 89 distinct files**, and every one of those rows is
unresolved — **0 resolved**, which is the expected signature of "the target is not in the store":

| missing module | files importing it | import rows | unresolved | resolved |
| --- | --- | --- | --- | --- |
| ReactFlightClient | 16 | 150 | **150** | 0 |
| ReactFlightServer | 51 | 191 | **191** | 0 |
| ReactFizzServer | 22 | 103 | **103** | 0 |
| ReactFizzConfigDOM | 14 | 146 | **146** | 0 |
| **total** | **89 distinct** | **590** | **590** | **0** |

Sampled rows confirm the cause rather than assuming it — each names a real symbol declared in a file
that is not in the store:

```
packages/react-markup/src/ReactMarkupServer.js   imports 'createFlightRequest' via 'react-server/src/ReactFlightServer'
packages/react-markup/src/ReactMarkupServer.js   imports 'startFlightWork'     via 'react-server/src/ReactFlightServer'
packages/react-flight-server-fb/src/...          imports 'ReactClientValue'    via 'react-server/src/ReactFlightServer'
```

## How much of react's unresolved `imports` is this one cause

```
react imports (relationship rows):  total 18,767   unresolved 11,788  (62.8%)
attributable to the 4 unparseable files:            590
                                          => 5.0% of the unresolved total
```

**5.0%, not the majority.** So the Flow gap is real and bounded, and it does **not** explain react's
imports number. The other **95%** is a different cause and remains unmeasured — it should not be
attributed to Flow.

## Two corrections to numbers stated in this unit

- The lead's brief said **156 files** import the four. Measured from the store: **89 distinct
  importing files** (16 + 51 + 22 + 14, deduplicated). The 156 figure appears to be the sum of
  per-file importer counts counted per *module* without deduplication, or counted at source-specifier
  level rather than at file level. **The 590-row population and the 5.0% share are what I can defend.**
- My **first** pass at this reported "10 importing files / 72 rows" because my matcher only handled
  RELATIVE specifiers. React imports these through package aliases (`react-server/src/ReactFlightServer`),
  not `./ReactFlightServer`, so 79 of the 89 files were invisible. Fixed by matching the specifier's
  **last path segment** instead of resolving relative paths — the same class of bug as the other
  instrument errors this lane has logged (a projection that silently yields a smaller set).

---

## What this means for the react table

The 4 missing files are the owners of `renders`/`extends`/`overrides` in React's server/SSR path, and
they are also imported 590 times. **A react table computed on this store would understate those
types in exactly the files that exercise them**, which is why refusing it was right and why
`--post` could not have fixed it: the files are unparseable, not unindexed.

If react is to be measured, the honest options are:
1. **A Flow grammar** — then these 4 parse and the 590 rows resolve. A dependency decision.
2. **Exclude the 4 files' importers from the react table** and state the exclusion, so the remaining
   numbers are not silently deflated.
3. **Report react as a coverage limit** alongside the reason, which is what I recommend until (1) or
   (2) is chosen.

## Reproduction

The measurements above are reproducible against the store; the parse evidence used the shipped engine:

```
node .tmp-js-lane/flowwhy.mjs     # per-grammar parse result and first error location
python3 validation/js-lane/flow-population.py <brain.db>
```
