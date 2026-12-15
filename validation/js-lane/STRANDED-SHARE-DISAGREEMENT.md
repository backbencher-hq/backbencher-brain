# THE STRANDED-DECLARATION SHARE IS NOT YET KNOWN — six counts, one resolved contradiction, and the rates that ARE quotable

2026-12-15. JavaScript lane. **Nothing built.** This document exists because six extractions of the same
population produced six incompatible counts, and the honest output of that is the disagreement itself
rather than a midpoint.

---

## 1. THE POPULATION UNDER DISPUTE

The 275 JavaScript files in the React store carrying `has_syntax_errors = 1` declare module symbols the
index never extracted. The question is **how many GAP rows the loss of those symbols accounts for.**

The GAP (javascript-family, symbol-scoped + file-level, excluding external and by-design): **19,300
rows**, of which **18,207 name a leaf that no `brain_symbol` declares.**

---

## 2. THE SIX COUNTS, ALL ON THE SAME 275 FILES

| # | extraction rule | absent GAP rows matched |
|---|---|---:|
| 1 | ANYWHERE — any `function`/`const`/`let`/`var`/`class` token | **8,068** |
| 2 | TOP-LEVEL — same, but the declaration starts at column 0 | **4,625** |
| 3 | EXPORTED — `export function/const/class` plus `export { … }` names | **2,374** |
| 4 | Lead's any-declaration | **1,547** |
| 5 | Lead's broad export incl. `export {}` | **644** |
| 6 | Lead's strict `^export function` | **584** |

**These do not form a consistent ordering, and that is the finding.** An exported-only set is a SUBSET
of an any-declaration set by construction, yet count 3 (2,374) exceeds count 4 (1,547).

---

## 3. THE CONTRADICTION IS RESOLVED — and it was mine

I tested the subset property set-theoretically instead of comparing totals. Rule 3 minus rule 2:

```
names in EXPORTED but not in ANYWHERE:   204   <-- should be impossible
sample: __CLIENT_INTERNALS_…, __COMPILER_RUNTIME, Fragment, Profiler,
        PureComponent, StrictMode, Suspense, cloneElement
```

**Those 204 are RE-EXPORT brace forms.** `export {Fragment, Profiler, Suspense, …} from './src/ReactClient'`
names symbols the file does **not declare** — they are declared elsewhere and re-exported. Rule 3 counted
them because it matched the brace text; rule 1 correctly did not, because it only matches declarations.

So count 3 and count 4 are **not comparable**: mine includes 204 re-exported names that are not
declarations in these files at all. **My 2,374 is inflated by them; the lead's lower figures are not
wrong, they are measuring declarations only.** That resolves the ordering contradiction in the lead's
favour on this point.

Separately, counts 1 vs 2 are explained and my 8,068 is refuted: **3,118 names exist only in the wider
set and they are nested locals** — `const descriptor = …` inside a function body. A local is not a module
symbol and can never be an import target.

---

## 4. THE REACHABILITY RATES — quotable, and reported per base as instructed

"Reachable" here means **the declaring file is the row's OWN source file** (same-file). I deliberately do
not claim import-reachability across files, because these files failed to parse and therefore emit no
`brain_import` rows — the import evidence does not exist. Same-file is the only reachability that can be
**proven** from the store, and it is the campaign's standing rule for a member-access row.

| base | stranded absent rows matched | same-file reachable | cross-file (no import evidence) | **same-file rate** |
|---|---:|---:|---:|---:|
| **A: exported declarations only** | **2,149** | 381 | 1,768 | **17.7%** |
| **B: top-level any declaration** | **4,625** | 3,022 | 1,603 | **65.3%** |

**The rates differ for a structural reason, not a measurement one.** Base B includes top-level
declarations that are **not exported**, and a non-exported top-level name can *only* be same-file — it is
by definition not an import target. So B's 65.3% is dominated by exactly the names that cannot help a
cross-file import, while A is the importable population and only 17.7% of its stranded uses are
same-file.

**The defensible statement is therefore the RATE, not the count: of stranded uses of an EXPORTED
declaration, ~18% are same-file reachable and ~82% would require an import from a file that produced no
import evidence.** Neither percentage is a recovery projection.

---

## 5. WHY NO COUNT IN §2 SHOULD BE QUOTED AS RECOVERABLE

Every figure in §2 is a **name-match** count. A name match is not a binding, for four accumulating
reasons:

1. **Re-export contamination** — 204 of rule 3's names are not declared in these files (§3).
2. **Nested locals** — 3,118 of rule 1's names are function-body locals (§3).
3. **Duplicate declarations** — a name declared in several files cannot be attributed by name alone.
4. **No import evidence** — these files emit no `brain_import` rows, so cross-file reachability cannot
   be established from the store at all; §4's cross-file column is "unknown", not "unreachable".

A restore built on any §2 count would bind by name, which is the defect class this campaign exists to
remove. **That is why nothing was built.**

---

## 6. THE ROOT CAUSE IS SETTLED, AND IT IS THE RULED BOUNDARY

Independently of the count dispute, the cause of the 275 files' parse failure is measured and certain:

- **255 of 275 (92.7%) carry an `@flow` pragma**; the remaining 20 are `flow-typed/` definition files —
  Flow syntax with no pragma. Effectively **100% Flow**.
- Parser error positions read in source are unambiguously Flow-only constructs:
  `let captureOwnerStack: ?() => null | string;` ·
  `import typeof * as FlightClientAPI from './src/ReactFlightClient';` ·
  `export type ElementType = React$ElementType;` ·
  `export default undefined as any as (Error, Array<CallSite>) => string;`
- Flagship case: `packages/react/src/ReactHooks.js` declares **22 exported hooks** on disk and stores
  **2 symbols, both named `dispatcher`**. Every `useState`/`useEffect`/`useContext` reference in the
  corpus resolves against a file with no hook symbols.

`@flow` is **RULED**: no usable wasm; npm `tree-sitter-flow@0.1.0-rc.5` is the Flow *orchestration*
language; the correct grammar (`VladimirMakaev/tree-sitter-flow`) ships `parser.c`/`scanner.c` with no
`.wasm`. Recovering these declarations needs a type-stripping pre-pass or an emscripten build — a
**pipeline/grammar change outside a lane's scope**, and not proposed here.

---

## 7. WHAT A FUTURE LANE SHOULD DO WITH THIS PAGE

- **Do not quote any §2 count as recoverable.** Quote §4's rates and state the base.
- The one measurement that would settle the count is a **scope-aware extractor** (a real parser that
  classifies top-level vs nested and declaration vs re-export), not more regexes. Six regexes produced
  six answers; the disagreement is a property of the instrument, not of the corpus.
- If a type-stripping fallback is ever built, the acceptance test is **import-reachability after the
  reparse** — not a name match before it.
