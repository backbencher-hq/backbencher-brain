# TypeScript GAP 6,947 → 3,382 — classification and one WIRED declaration arm

Date: 2026-12-14. Store: `.tmp-ts-lane/bb-data/projects/14458e3b109b975bf3601a82a4f378cedebb6aef/brain.db`
(vscode-complete corpus, 7,866 files, `status: partial`).

## 1. The denominator is the instrument's, not a hand-rolled SQL count

Typescript's row as reported by `script/m14/axis-b-type-coverage.ts` (the canonical instrument,
post-`51fb77a65` which merged file-level rows):

```
typescript  edges 1,717,408  resolved 1,427,621 (87.7%)  external 89,439  by-design 193,401  GAP 6,947
```

GAP is **6,947** across 12 kinds. Two arms make up that population and an arm written for only one
silently misses the other (this campaign's most repeated defect):

| arm | rows | how the language is known |
|---|---:|---|
| symbol-sourced | 5,300 | `sf.language IN ('typescript','tsx')` |
| file-level | 1,647 | extension in the row's own id (`.ts:` / `.tsx:`) |

**5,300 + 1,647 = 6,947.** Earlier hand-rolled SQL reported GAP 0 because the predicate used
`NOT (json_extract(...) ...)`, and `NOT NULL` is NULL — the exact bug the campaign warned about.
The final predicate COALESCEs every term.

## 2. The decisive join: 0 of 6,947 name a project symbol

Run before proposing anything, as instructed:

```
leaf names a project symbol (exact name)       :      0
leaf names a project symbol (qualified_name)   :      0
leaf names a project symbol (leaf segment)     :      0
leaf absent from the project by every spelling :  6,947
```

This is the **Go answer**, not the C# one: there is nothing here for a name-matching resolver to
find. The GAP is externality (and alias spellings) that TypeScript never declared.

Corroborating: `ISessionFileDiff` and `ProtocolURI` look like project names and ARE project code —
both are `X as Alias` re-export/import aliases — which is precisely why a name-absence test must
NOT be used as externality proof. It is used here only to prove no resolver could bind by name.

## 3. Classification of the whole population

Measured over all 6,947 rows, not a sample presented as a rate:

| class | rows | disposition |
|---|---:|---|
| B — leaf/owner declared by a TypeScript `lib.*.d.ts` | 3,150 | **DECLARED EXTERNAL** (this work) |
| — same class, refused because the calling file shadows the name | 1,018 | correctly left in GAP |
| A — leaf is an `as` alias in its own source file | 687 seen / 415 provable | **BOUND** (resolver arm) |
| E — leaf/owner in neither lib nor project (namespace-qualified `http.ServerResponse`, `vscode.*`, `Anthropic.*`) | ~2,364 | not provable by name; left |
| — alias present but module or symbol unreachable | 272 | correctly left in GAP |

The B class is a **citation**, not a name list: the vocabulary is DERIVED at call time from the
TypeScript package's own `lib.dom.d.ts`, `lib.es5.d.ts`, … (1,922 names) and every claim writes the
file it found the name in. It cannot drift from the compiler, and if the package is absent the pass
declines rather than guesses.

## 4. Measured result (on a store COPY, both arms run in order)

```
BEFORE  edges 1,717,413  resolved 1,427,625  external  89,440  by_design 193,401  GAP 6,947
AFTER   edges 1,717,413  resolved 1,428,040  external  92,590  by_design 193,401  GAP 3,382
                                                                           delta  -3,565
```

Per kind (GAP before → after):

| kind | edges | resolved | external | by_design | GAP |
|---|---:|---:|---:|---:|---:|
| references | 248,668 | 227,074 | 13,037 | 5,926 | 4,349 → **2,631** |
| calls | 800,940 | 552,236 | 77,599 | 170,750 | 2,037 → **355** |
| imports | 162,742 | 153,258 | 1,705 | 7,596 | 183 → 183 |
| instantiates | 51,893 | 51,584 | 144 | 87 | 158 → **78** |
| contains | 198,860 | 198,762 | 30 | 0 | 98 → **68** |
| uses | 199,208 | 192,983 | 9 | 6,188 | 36 → 28 |
| implements | 4,688 | 4,626 | 35 | 4 | 25 → 23 |
| extends | 9,039 | 6,539 | 29 | 2,463 | 52 → **8** |
| exports | 31,256 | 30,860 | 1 | 387 | 9 → 8 |

Invariants asserted, not assumed:

- `edges` unchanged: **PASS** (1,717,413 → 1,717,413)
- contract closes `edges = resolved + external + by_design + GAP`: **PASS**
- `resolved` moves only by the 415 real bindings (+415), never by a relabel: **PASS**
- second run declares **0** (idempotent): **PASS**

## 5. Falsification

The falsifier was SELF-TESTED against the unfixed store and correctly reported 0 claimed rows
before the pass ran, so it fails closed rather than passing everything.

| plant | expected | actual |
|---|---|---|
| `WheelEvent` row, file does not shadow it | CLAIMED | **CLAIMED**, proof cites `lib.dom.d.ts`, `target_symbol_id` still NULL |
| `ISessionFileDiff` (project alias) | REFUSED | **REFUSED** — not in the vocabulary |
| a row already carrying `withdrawn-unproven-receiver` | UNTOUCHED | **UNTOUCHED** (byte-identical metadata) |
| 3,150 claimed rows re-checked: does the calling file declare the claimed name? | 0 leaks | **0** |
| 3,150 claimed rows: does the calling file import the claimed name? | 0 leaks | **0** |
| 3,150 claimed names: is each really declared by a TS lib file? | 0 leaks | **0** |
| 415 rebound rows: target is the declared original in the resolved module? | 0 mismatches | **0** |

An earlier guard attempt was WRONG and is recorded because it is instructive: a PROJECT-WIDE
name test ("does any project symbol bear this name?") refuted `Date.getTime` because an unrelated
file declares a symbol called `Date`. A global is shadowed by a LOCAL declaration, not a distant
one. The guard is now file-scope, and it costs 1,018 rows — the price of the claim being true.

## 6. What changed in src/

- `src/ast/typescript-lib-external-declaration.ts` (new) — derives the vocabulary from the shipped
  TS lib files; writes `declared-external` + `externalReason: typescript-stdlib-declaration` +
  a citation proof. Three guards: unclassified rows only, file-scope shadow refusal, vocabulary
  membership.
- `src/ast/typescript-alias-rebind.ts` (new) — re-reads the calling file's import clause for an
  `as` alias, resolves the relative specifier to a project file, and binds to the declaration of
  the original name. Binds `calls` ONLY from a bare-alias callee, never from a member access.

Both modules typecheck clean (`tsc --noEmit --skipLibCheck`).

## 7. WIRING STATUS — READ THIS BEFORE QUOTING THE NUMBER

- **DECLARATION ARM: MEASURED ON A COPY, NOT WIRED INTO THE INDEXER.** It has no live call site.
  Wiring requires a call in `src/ast/parallel-indexer.ts`, which is the LEAD's file — the exact
  one-line call with its anchor is in §8. Until that lands, in a live store the fix is a
  PROJECTION, not a measured production result.
- **ALIAS ARM: MEASURED ON A COPY, NOT WIRED, and it needs a project root.** It reads source text,
  which `runPostProcessing` does not have in scope. It is not wired because the root is not
  available to it; an alternative store-only design was measured and is WORSE (see §9).

## 8. Exact wiring for the Lead (parallel-indexer.ts, full-index path)

Imports near the other `./production-to-test-rebind` import (line ~31):

```ts
import { applyTypeScriptLibExternalDeclaration } from "./typescript-lib-external-declaration"
```

Call immediately BEFORE the existing `declareAnalyzerAssertedExternals` try-block in
`runPostProcessing` (anchor: the comment line
`// sampled spelling platform surface (\`UISplitViewController.viewControllers\`, \`Data.utf8\`,`):

```ts
      try {
        const tsLib = applyTypeScriptLibExternalDeclaration(rawDb as any, projectId)
        if (tsLib.declared > 0) {
          _log.log(
            `        typescript lib externals: declared ${tsLib.declared} of ${tsLib.scanned} scanned ` +
              `(shadowed by source file ${tsLib.shadowedBySourceFile}, not in vocabulary ${tsLib.notInVocabulary}) `,
          )
        }
      } catch (tsLibErr: any) {
        log.warn("typescript lib external declaration failed", { error: tsLibErr?.message })
      }
```

It must run AFTER every resolution arm (it only re-labels rows nobody could bind) and BEFORE or
after `declareAnalyzerAssertedExternals` is immaterial — the two are disjoint by predicate.

## 9. The alias arm: store-only design measured and rejected

`brain_import.imported_as` DOES carry the alias (`URI` / `ProtocolURI` / `./state/sessionState.js`),
so a store-only version is possible. Measured: 275 rows match an alias in their own file, but
**0** resolve to a project declaration, because `brain_import`'s `import_path` is the raw specifier
and the store-only route cannot join it to a file without the directory arithmetic the
relationship rows already carry. The source-reading version proved **415**. So the source-reading
design is kept and the store-only one is rejected on measurement rather than preference.

## 10. Residual GAP 3,382 — what it is

- **~2,364** namespace-qualified externals (`http.ServerResponse`, `NodeJS.ErrnoException`,
  `vscode.*`, `Anthropic.*`, `Electron.WebContents`). The Go lane settled this shape with the
  calling file's own import table; for TypeScript the measured yield was only 275 of 1,846
  namespace-shaped rows, so it was NOT pursued — the discriminator that worked for Go does not
  carry here, which is the reason it has to be measured rather than copied.
- **~272** alias rows whose module file or symbol is unreachable (barrels, `.d.ts` re-exports).
- **1,018** rows whose calling file shadows the name — correctly not claimed.
