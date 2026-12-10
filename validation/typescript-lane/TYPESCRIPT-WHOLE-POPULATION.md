# TYPESCRIPT — POPULATION AXIS B VERIFICATION

Checker: `validation/typescript-lane/verify_ts_whole_population.py`
Falsifier: `validation/typescript-lane/falsify_ts_checker.py`
Store: `.tmp-ts-lane/bb-data/projects/14458e3b109b975bf3601a82a4f378cedebb6aef/brain.db`
Corpus: `.corpus2/vscode-complete` (VS Code)

## Result — 1 WRONG of 665,491 decided

| | value |
|---|---:|
| `brain_relationship` total | 1,717,413 |
| resolved | 1,040,860 |
| **examined, TypeScript-source rows** | **665,633** |
| **decided** | **665,491** |
| **WRONG** | **1 (one)** |
| **wrong rate** | **0.0002%** |
| UNVERIFIABLE | 142 (0.02%) |

TypeScript was **the last top-15 language with no wrong rate at all**. It now has one.

| type | resolved | OK | WRONG | UNVER | decided | rate |
|---|---:|---:|---:|---:|---:|---:|
| contains | 198,762 | 198,662 | 0 | 100 | 198,662 | 0.000% |
| references | 190,732 | 190,732 | 0 | 0 | 190,732 | 0.000% |
| calls | 190,718 | 190,718 | 0 | 0 | 190,718 | 0.000% |
| uses | 37,596 | 37,596 | 0 | 0 | 37,596 | 0.000% |
| instantiates | 24,313 | 24,313 | 0 | 0 | 24,313 | 0.000% |
| overrides | 9,510 | 9,509 | **1** | 0 | 9,510 | 0.011% |
| extends | 8,833 | 8,833 | 0 | 0 | 8,833 | 0.000% |
| implements | 4,565 | 4,523 | 0 | 42 | 4,523 | 0.000% |
| decorates | 436 | 436 | 0 | 0 | 436 | 0.000% |
| mixes_in | 168 | 168 | 0 | 0 | 168 | 0.000% |

## The coverage limit is stated, not hidden

The store holds **7,866 of the corpus's 8,577 `*.ts`/`*.tsx` files — 91.7%**. The indexer reached phase 1
(`resolving cross-file relationships`) and exited without completing; `brain_index_status.status` remains
`partial`. **This is not a sample**: it is every row of every file that was indexed, 665,491 decisions.
But it is not the whole repository either, and the 8.4% of files never indexed are unmeasured.

I am labelling the result **POPULATION (91.7% of corpus)** rather than QUOTABLE, because the owner's rule
is that a rate must be whole-population or an explicitly justified exclusion, and "the indexer stopped"
is a fact about the instrument rather than a justification for the exclusion.

## The checker was wrong before the store was — 494 times

The first run reported **495 WRONG**. **494 of them were one artifact**: TypeScript writes a call as
`f?.()` (optional call) or `f!()` (definite non-null call), so the character after the name is `?` or `!`
rather than `(`. The checker accepted only `(`, `<` and a template literal.

```
this._pointerMoveCallback!(e)            base/browser/globalPointerMoveMonitor.ts:102
href = transformUri?.(href) ?? href      base/browser/markdownRenderer.ts:96
options.asyncRenderCallback?.()          base/browser/markdownRenderer.ts:278
options.asyncRenderCallback!()           base/browser/markdownRenderer.ts:298
```

The fix looks THROUGH a `?` or `!` to the next character. 495 → **1**.

This is the third language in a row where the same mistake appeared in a different syntax: Kotlin's
trailing lambdas (`f { }`), Go's bare-name acceptance, and now TypeScript's optional/non-null calls. The
rule this campaign keeps re-learning is that *"is it called here"* must enumerate the language's call
**syntax**, not one convenient shape of it.

## The one remaining WRONG is a real defect

```
platform/mcp/common/modelContextProtocol.ts:1930
    [key: string]: unknown;
  bound to `[key]` as an `overrides` row
```

A computed index signature is not an override of a callable. One row; recorded rather than smoothed.

## Control — PASS

```
baseline: 1 wrong of 665,491 decided
PLANT-TARGET: planted 300 · caught-as-WRONG 194 · refused-as-UNVERIFIABLE 106 · STILL-OK 0
              (0 explained, 0 unexplained)  PASS
PLANT-TEXT:   planted 300 · rows that stopped reading OK 300 · FALSE-PASS 0  PASS
PASS — every planted row was caught at the checker's OWN judged positions.
```

Two details that matter:

- **Classification is by the checker's own returned verdict, not by arithmetic.** 106 plants came back
  UNVERIFIABLE — a refusal to vouch. That is neither a catch nor a false pass, and counting it as either
  would misreport the control. (The Java control earlier reported 151 false passes from exactly this
  scoring error.)
- **Both plant kinds are required.** PLANT-TARGET repoints the symbol; PLANT-TEXT repoints at a name that
  does not occur on the row's line. A target-only control under-catches, because a common name is often
  legitimately declared in the newly chosen file.

## Method

The oracle is the **corpus**. `brain_symbol` supplies identity (name, file, line, kind, owner) and never a
verdict — three lanes this campaign built an oracle from `brain_symbol` itself and could not fail (elixir
2,907/2,907, swift 13,133/13,133, clojure 12,874/16,586). UNVERIFIABLE is never counted as OK.

## Limits

1. **91.7% of corpus files indexed**; the store is `partial` and the remaining 8.4% are unmeasured.
2. Name-presence plus invocation-shape is necessary, not sufficient: the checker does not verify which
   overload a call site selects, nor the receiver's static type.
3. `contains` is decided by owner link (198,662 of 198,762); 100 rows have no owner link.
4. One corpus (VS Code).
