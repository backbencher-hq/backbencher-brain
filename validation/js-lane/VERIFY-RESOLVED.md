# JS LANE — VERIFYING THAT "RESOLVED" IS TRUE

> ## ⚠️ SUPERSEDED NUMBERS — READ THIS FIRST
>
> **The per-type tables below were produced by an instrument that has since been corrected. Their
> WRONG counts are INFLATED and must not be cited.**
>
> The checker's reach test read the `imports` **relationship** table. That table is UNRESOLVED for a
> whole class of rows whose import fact actually lives in `brain_import.resolved_symbol_id` — so
> correct bindings looked unreachable and were counted WRONG. The fix reads both tables and treats
> the resolver's recorded symbol id as the strongest reach proof.
>
> **Measured effect on moment: WRONG 297 → 97.** The inflation ran in the direction that FLATTERED
> the passes under test, which is the direction that must never be trusted.
>
> **The authoritative post-fix figures are in `IMPORT-PROVABLE.md`**, re-taken with the corrected
> checker against a re-measured baseline:
>
> | corpus | resolved | OK | WRONG |
> | --- | --- | --- | --- |
> | moment | 22,345 → 5,943 | 6,041 → 5,728 | **97** |
> | express | 1,069 → 1,004 | 727 → 925 | **62** |
> | lodash | 2,351 → 2,341 | 695 → 702 | **152** |
> | react | 79,222 → unavailable | — | — |
>
> What still stands from this document: the **method** (necessary conditions C1/C2/C3, strictness
> over generosity, UNVERIFIABLE never counted as OK), the **falsification discipline** in both
> directions, the four checker bugs found here, and the **structural finding** that `r1-qualified-name`
> preferred a qualified-name match over lexical scope. The counts are superseded; the method is not.

Today `resolved` means one thing: `target_symbol_id IS NOT NULL`. Nothing has checked that the target
is the RIGHT symbol — so every number this campaign has produced counts "confidently bound to the
wrong thing" as a win. This pass opens the source and checks the binding.

**Headline: on every corpus, most of what the store calls resolved does not survive contact with the
source.** The failure is not spread evenly — it is one strategy, `r1-qualified-name`, picking a
same-named declaration from a file the caller never imports.

## THE TABLES — per corpus, per type

Every row here was examined: the receipt prints `rows examined` against the store's own resolved
total, and the verdicts are asserted to sum to it.

### moment (632 js files)

```
[receipt] table total=103424  resolved rows=22345  rows examined=22345
```

| type | resolved | verified OK | **WRONG** | unverifiable |
| --- | --- | --- | --- | --- |
| calls | 19,628 | 3,701 | **15,622** | 305 |
| imports | 960 | 860 | 0 | 100 |
| contains | 837 | 738 | **81** | 18 |
| uses | 602 | 425 | **177** | 0 |
| exports | 303 | 303 | 0 | 0 |
| references | 9 | 8 | 1 | 0 |
| instantiates | 6 | 6 | 0 | 0 |
| **TOTAL** | **22,345** | **6,041** | **15,881** | **423** |

### lodash (47 js files)

| type | resolved | verified OK | **WRONG** | unverifiable |
| --- | --- | --- | --- | --- |
| contains | 2,046 | 480 | **79** | 1,487 |
| calls | 195 | 134 | **61** | 0 |
| uses | 85 | 62 | **23** | 0 |
| exports | 12 | 12 | 0 | 0 |
| instantiates | 8 | 3 | **5** | 0 |
| references | 5 | 4 | 1 | 0 |
| **TOTAL** | **2,351** | **695** | **169** | **1,487** |

### express (142 js files)

| type | resolved | verified OK | **WRONG** | unverifiable |
| --- | --- | --- | --- | --- |
| contains | 481 | 414 | **50** | 17 |
| calls | 315 | 117 | **198** | 0 |
| uses | 136 | 91 | **45** | 0 |
| instantiates | 94 | 62 | **32** | 0 |
| exports | 26 | 26 | 0 | 0 |
| references | 17 | 17 | 0 | 0 |
| **TOTAL** | **1,069** | **727** | **325** | **17** |

### react (3,913 files) — the only corpus with the heritage and render types

```
[receipt] table total=329752  resolved rows=79222  rows examined=79222
```

| type | resolved | verified OK | **WRONG** | unverifiable |
| --- | --- | --- | --- | --- |
| calls | 23,780 | 10,051 | **13,569** | 160 |
| contains | 20,000 | 15,386 | **1,300** | 3,314 |
| uses | 15,436 | 6,805 | **8,631** | 0 |
| exports | 6,471 | 6,471 | 0 | 0 |
| imports | 6,347 | 4,226 | **5** | 2,116 |
| **renders** | 3,234 | 2,187 | **1,047** | 0 |
| **overrides** | 1,766 | 1,766 | **0** | 0 |
| **extends** | 1,581 | 631 | **950** | 0 |
| instantiates | 321 | 100 | **221** | 0 |
| references | 282 | 264 | **18** | 0 |
| **implements** | 4 | 4 | 0 | 0 |
| **TOTAL** | **79,222** | **47,891** | **25,741** | **5,590** |

`overrides` and `implements` are perfect. `exports` is perfect on moment and react. The damage is
concentrated in `calls`, `uses`, `extends`, `renders` and `instantiates`.

## THE WRONG POPULATION — what the lines actually referred to

### The single dominant shape: a same-named declaration in a file the caller never imports

**every** wrong `calls` row on moment carries `bindingBasis: r1-qualified-name` — 15,622 of 15,622.
One strategy, one failure mode. Three verified examples:

```
benchmarks/set.js:3    `var base = moment('2013-05-25');`
    bound to  moment [constant] @ scripts/check-package.js:8   (`const moment = load(packageDir);`)
    the file imports `./../moment.js` and never mentions check-package.js

benchmarks/set.js:28   `tests['set ' + unit] = createTest(unit);`
    bound to  createTest [function] @ benchmarks/compare.js:15
    `createTest` is declared IN benchmarks/set.js itself, at line 5

express test/req.fresh.js:52   `if (shouldSkipQuery(process.versions.node)) {`
    bound to  shouldSkipQuery [variable] @ test/app.router.js:9
    `shouldSkipQuery` is declared IN test/req.fresh.js itself

react .prettierrc.js:22   `files: esNextPaths,`
    bound to  esNextPaths [variable] @ .eslintrc.js:5
    declared IN .prettierrc.js itself
```

### Split by provability — where a correct answer existed and was not chosen

| corpus | A: same-file declaration existed, not chosen | B: reachable declaration existed, not chosen | C: no reachable declaration of the name |
| --- | --- | --- | --- |
| moment | **184** | 15 | 15,601 |
| lodash | 29 | — | 61 |
| express | **227** | — | 48 |

**A is the damning class**: a lexically-scoped call resolved to another file's declaration when the
caller's OWN file declares the name. That is not a coverage gap — the right answer was in the same
file and a different one was picked.

C (15,601 on moment) is the bulk and the mechanism is the UMD bundle: `benchmarks/*.js` call
`moment(...)` from `require('./../moment.js')`, and the root `moment.js` bundle declares no `moment`
symbol at all (it assigns `global.moment = factory()`), so the resolver fell through to the only
`moment` constant it could find — `scripts/check-package.js:8`. This is **unresolvable as a symbol**
but the binding is still wrong: the store should have left it NULL or claimed the import.

### The `extends` / `renders` shapes on react

```
fixtures/stacks/BabelClasses.js:4   `export class BabelClass extends React.Component {`
    bound to  Component @ compiler/packages/babel-plugin-react-compiler/src/__tests__/fixtures/compiler/alias-capture-in-method-receiver.js:1

fixtures/fizz/server/render-to-string.js:26   `renderToString(<App assets={assets} />) +`
    bound to  App @ compiler/packages/.../repro-mutate-new-set-of-frozen-items-in-callback.js:3
```

Both are `<Name`/`extends X.Y` references resolved to an unrelated fixture file that happens to
declare the same leaf name. The receiver (`React.`) is never consulted.

## THE INSTRUMENT — and how it was falsified

Checks are NECESSARY conditions, so a failure is unrefutable rather than a judgement call:

- **C1 name at line** — the target's name must appear at the row's line (±1). If the code at that
  line never mentions the name, the row cannot be about that symbol.
- **C2 reach** — a cross-file target must be reachable: same file, or an import path (up to 3 hops
  through re-export barrels) that path-arithmetic lands on the declaring file. An intra-project call
  cannot be made without importing the module that declares it.
- **C3 contains line** — for `contains`, the row's line must BE the member's declaration line.

### Falsification, both directions

**RED on seeded wrong rows** — into a COPY of the store: (1) repointed a row at a symbol whose name is
nowhere on its line, (2) changed a row's line to 1. Both flagged WRONG.

**GREEN on justified OK rows** — a checker that calls everything wrong also "passes" seeding. So
every OK verdict was re-derived from the actual source text: **moment 2,766/2,766 and react
3,377/3,377 OK rows have the target name on their own source line (100%).**

### Four checker bugs I found and fixed before reporting

| bug | effect | caught by |
| --- | --- | --- |
| identifier-token match instead of substring | multi-word names (`Project Context`, `authors[0]`) could NEVER match → 301 bogus `contains` failures | hand-reading a "wrong" row whose name was on the line verbatim |
| parsed only ONE of the two row-id formats | all 835 symbol-level `contains` rows silently lost their source file | receipt: `unverifiable` spiked to 835 |
| no re-export barrel following | every barrel-mediated (correct) binding called wrong | reasoning about `import {x} from './index.js'` |
| `contains` demanded the NAME on the line | synthesized names (`Features#2`, `item_2`, `code_block.bash`) are POSITION not text → 1,594 bogus failures | hand-reading `.eslintrc.yml:8` |

## WHAT THIS DOES NOT PROVE

- **UNVERIFIABLE is not "fine".** It means the check could not run: 5,590 on react, 1,487 on lodash.
  The dominant reason on react is a source file not present on disk under the path the row id spells
  (`packages/react-devtools-shared/src/utils.js` has the `.js` extension the corpus lacks), plus
  synthesized structural names. Those rows are **neither confirmed nor refuted**.
- **C2 proves reachability, not correctness.** A row that passes is *consistent* with the source; it
  is not proof the resolver chose the semantically right overload.
- **`exports` and `overrides` at 0 wrong are real** — their lines always name their targets and are
  same-file by construction.
- **Nothing is fixed here**, per instruction. This is measurement.

## Reproduction

```
python3 validation/js-lane/verify_resolved.py <store>/brain.db <corpus> .corpus/<corpus>
python3 .tmp-js-lane/falsify_checker.py     <store>/brain.db <corpus> .corpus/<corpus>
python3 .tmp-js-lane/falsify_specificity.py          # FDB/FROOT env vars
```

`verify_resolved.py` asserts `VERIFIED + WRONG + UNVERIFIABLE == resolved` and exits non-zero if not.
