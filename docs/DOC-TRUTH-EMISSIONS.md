# Doc-truth emissions register

GENERATED FILE — do not hand-edit. Regenerate with `bun run script/m14/verify-doc-truth-emissions.ts`. The gate that writes it is `script/m14/verify-doc-truth-emissions.ts`; its header is the argument for every rule below.

## What is measured

For each `src/ast/real-<lang>-analyzer.ts` and `docs/analyzers/<lang>.md`: the analyzer's emitted surface over BOTH channels — the `ASTEngine.RelationshipType.*` references in code, and the import-site channel (`ImportInfo[]` returned as `imports`) — against the "Emitted?" cells of the doc's relationship-ontology table. Comments and string literals are stripped first, so only code is accused.

| Measure | Count | Fails the gate |
| --- | --- | --- |
| analyzers examined | 50 | — |
| analyzers with a canonical doc | 50 | — |
| FALSE_NEGATIVE — doc says "not emitted", analyzer emits it | 5 | **yes** |
| FALSE_POSITIVE — doc says "emitted", nothing emits it | 0 | **yes** |
| UNDOCUMENTED — live channel, no checkable claim | 20 | no (measured here) |
| MISSING_DOC — no canonical doc | 0 | no (owned by verify-analyzer-docs.ts) |
| NO_CLAIM_TABLE — no ontology table to compare | 0 | no |
| NON_ENGINE_KIND — row is not a RelationshipType alias | 22 | no |
| MIXED_ROW — engine and non-kind names share one cell | 0 | no |
| COMPOUND_ROW — verdict from a multi-name row | 0 | no |

The import-site: ImportInfo[] channel is live in **46 of 50** analyzers.
The export-site: ExportInfo[] channel is live in **38 of 50** analyzers.

## FALSE_NEGATIVE — the lies that block

| Analyzer | Doc row | Source | Doc line | Claim cell |
| --- | --- | --- | --- | --- |
| clojure | `contains (relationship)` | `src/ast/real-clojure-analyzer.ts` | 140 | owner → owned symbol by `ownerName`, post-loop, deduped; a forward decla |
| clojure | `imports (relationship + import-site: ImportInfo[])` | `src/ast/real-clojure-analyzer.ts` | 141 | `ns` `:require`/`:use`/`:import`/`:require-macros` clauses **and** the t |
| clojure | `references (relationship)` | `src/ast/real-clojure-analyzer.ts` | 142 | libspec targets and the namespace of a qualified call (`isLibraryDep`);  |
| clojure | `exports (relationship + export-site: ExportInfo[])` | `src/ast/real-clojure-analyzer.ts` | 143 | ns-level public Function/Variable/Class/Interface/Module symbols, dedupe |
| clojure | `implements (relationship)` | `src/ast/real-clojure-analyzer.ts` | 145 | `defrecord`/`deftype` protocol symbols after the fields vector (interlea |

## FALSE_POSITIVE — claims of a channel that is empty

None.

## UNDOCUMENTED — a live channel the table never claims anything about

This is the population the gate MEASURES rather than blocks. Each row is one analyzer's silence, listed so the next doc lane can pick it up without re-running anything.

| Analyzer | Live channel | Ontology table at |
| --- | --- | --- |
| clojure | `calls (relationship)` | line 136 |
| clojure | `extends (relationship)` | line 136 |
| clojure | `uses (relationship)` | line 136 |
| clojure | `overrides (relationship)` | line 136 |
| clojure | `instantiates (relationship)` | line 136 |
| clojure | `renders (relationship)` | line 136 |
| elixir | `renders (relationship)` | line 44 |
| elixir | `part_of (relationship)` | line 44 |
| kotlin | `decorates (relationship)` | line 52 |
| scala | `decorates (relationship)` | line 44 |
| solidity | `imports (relationship)` | line 82 |
| solidity | `exports (relationship)` | line 82 |
| solidity | `contains (relationship)` | line 82 |
| solidity | `references (relationship)` | line 82 |
| solidity | `overrides (relationship)` | line 82 |
| solidity | `instantiates (relationship)` | line 82 |
| solidity | `decorates (relationship)` | line 82 |
| solidity | `imports (import-site: ImportInfo[])` | line 82 |
| solidity | `exports (export-site: ExportInfo[])` | line 82 |
| swift | `decorates (relationship)` | line 50 |

## MISSING_DOC

None.

## Docs with no ontology claim table (nothing was comparable)

None.

## Docs with more than one ontology-shaped table (only the first is compared)

`c`, `clean`, `dart`, `fsharp`, `julia`, `lua`, `powershell`, `protobuf`, `swift`, `xml`, `zig`

## Informational rows excluded from comparison

| Analyzer | Row name | Why excluded | Doc line |
| --- | --- | --- | --- |
| java | depends | NON_ENGINE_KIND — row name is not a RelationshipType alias in src/ast/types.ts, so its cell states no emission claim | 125 |
| java | fieldaccess | NON_ENGINE_KIND — row name is not a RelationshipType alias in src/ast/types.ts, so its cell states no emission claim | 126 |
| lua | luarequire | NON_ENGINE_KIND — row name is not a RelationshipType alias in src/ast/types.ts, so its cell states no emission claim | 153 |
| lua | luanameread | NON_ENGINE_KIND — row name is not a RelationshipType alias in src/ast/types.ts, so its cell states no emission claim | 154 |
| lua | luamemberread | NON_ENGINE_KIND — row name is not a RelationshipType alias in src/ast/types.ts, so its cell states no emission claim | 155 |
| lua | luamodulereturn | NON_ENGINE_KIND — row name is not a RelationshipType alias in src/ast/types.ts, so its cell states no emission claim | 156 |
| lua | luametatable | NON_ENGINE_KIND — row name is not a RelationshipType alias in src/ast/types.ts, so its cell states no emission claim | 157 |
| lua | luafactorysupertype | NON_ENGINE_KIND — row name is not a RelationshipType alias in src/ast/types.ts, so its cell states no emission claim | 158 |
| lua | luaredefinition | NON_ENGINE_KIND — row name is not a RelationshipType alias in src/ast/types.ts, so its cell states no emission claim | 159 |
| lua | luainheritedmember | NON_ENGINE_KIND — row name is not a RelationshipType alias in src/ast/types.ts, so its cell states no emission claim | 160 |
| lua | luadecoratorapplication | NON_ENGINE_KIND — row name is not a RelationshipType alias in src/ast/types.ts, so its cell states no emission claim | 161 |
| lua | externalclaim | NON_ENGINE_KIND — row name is not a RelationshipType alias in src/ast/types.ts, so its cell states no emission claim | 162 |
| matlab | depends | NON_ENGINE_KIND — row name is not a RelationshipType alias in src/ast/types.ts, so its cell states no emission claim | 112 |
| matlab | fieldaccess | NON_ENGINE_KIND — row name is not a RelationshipType alias in src/ast/types.ts, so its cell states no emission claim | 113 |
| protobuf | extension-membership (proto2 extend) | NON_ENGINE_KIND — row name is not a RelationshipType alias in src/ast/types.ts, so its cell states no emission claim | 233 |
| protobuf | proto2 group | NON_ENGINE_KIND — row name is not a RelationshipType alias in src/ast/types.ts, so its cell states no emission claim | 234 |
| ruby | partof (canonical) | NON_ENGINE_KIND — row name is not a RelationshipType alias in src/ast/types.ts, so its cell states no emission claim | 120 |
| scala | depends | NON_ENGINE_KIND — row name is not a RelationshipType alias in src/ast/types.ts, so its cell states no emission claim | 57 |
| scala | fieldaccess | NON_ENGINE_KIND — row name is not a RelationshipType alias in src/ast/types.ts, so its cell states no emission claim | 58 |
| scala | platform-name claim (sdj-19) | NON_ENGINE_KIND — row name is not a RelationshipType alias in src/ast/types.ts, so its cell states no emission claim | 59 |
| scala | stdlib external disposition (sdj-21) | NON_ENGINE_KIND — row name is not a RelationshipType alias in src/ast/types.ts, so its cell states no emission claim | 60 |
| scala | jvm-namespace promotion (sdj-22) | NON_ENGINE_KIND — row name is not a RelationshipType alias in src/ast/types.ts, so its cell states no emission claim | 61 |

## Census — what each analyzer actually emits

| Analyzer | Relationship kinds in code | Payload channels live | Claim table |
| --- | --- | --- | --- |
| bash | `calls uses imports exports contains references overrides part_of` | import-site: ImportInfo[] | line 75, 14 rows |
| c | `calls uses imports exports contains references overrides instantiates part_of` | import-site: ImportInfo[] | line 822, 14 rows |
| clean | `calls implements uses imports exports contains references overrides instantiates` | import-site: ImportInfo[], export-site: ExportInfo[] | line 616, 14 rows |
| clojure | `calls extends implements uses imports exports contains references overrides instantiates renders` | import-site: ImportInfo[], export-site: ExportInfo[] | line 136, 10 rows |
| cpp | `calls extends implements uses imports exports contains references overrides instantiates part_of` | import-site: ImportInfo[], export-site: ExportInfo[] | line 265, 14 rows |
| csharp | `calls extends implements uses imports exports contains references overrides instantiates decorates renders` | import-site: ImportInfo[], export-site: ExportInfo[] | line 55, 14 rows |
| css | `calls uses imports exports contains references overrides part_of` | import-site: ImportInfo[], export-site: ExportInfo[] | line 915, 11 rows |
| dart | `calls extends implements uses imports exports contains references overrides instantiates renders mixes_in part_of` | import-site: ImportInfo[] | line 108, 14 rows |
| elixir | `calls implements uses imports exports contains references overrides instantiates renders mixes_in part_of` | import-site: ImportInfo[], export-site: ExportInfo[] | line 44, 10 rows |
| erlang | `calls implements uses imports exports contains references instantiates part_of` | import-site: ImportInfo[], export-site: ExportInfo[] | line 72, 14 rows |
| fsharp | `calls extends implements uses imports exports contains references overrides instantiates part_of` | import-site: ImportInfo[], export-site: ExportInfo[] | line 81, 11 rows |
| go | `calls extends implements uses imports exports contains references overrides instantiates renders mixes_in` | import-site: ImportInfo[], export-site: ExportInfo[] | line 1047, 12 rows |
| graphql | `extends implements uses imports exports contains references overrides` | export-site: ExportInfo[] | line 114, 14 rows |
| groovy | `calls extends implements uses imports exports contains references overrides instantiates decorates` | import-site: ImportInfo[], export-site: ExportInfo[] | line 155, 11 rows |
| haskell | `calls extends implements uses imports exports contains references overrides instantiates decorates part_of` | import-site: ImportInfo[], export-site: ExportInfo[] | line 73, 14 rows |
| hcl | `calls extends uses imports exports contains references overrides instantiates part_of` | import-site: ImportInfo[], export-site: ExportInfo[] | line 52, 14 rows |
| html | `extends uses imports contains references overrides` | import-site: ImportInfo[], export-site: ExportInfo[] | line 184, 14 rows |
| java | `calls extends implements uses imports exports contains references overrides instantiates` | import-site: ImportInfo[], export-site: ExportInfo[] | line 113, 12 rows |
| javascript | `calls extends implements uses imports exports contains references overrides instantiates decorates renders mixes_in` | import-site: ImportInfo[], export-site: ExportInfo[] | line 57, 14 rows |
| json | `calls extends implements uses imports exports contains references overrides` | import-site: ImportInfo[], export-site: ExportInfo[] | line 70, 10 rows |
| julia | `calls extends uses imports exports contains references overrides instantiates decorates part_of` | import-site: ImportInfo[], export-site: ExportInfo[] | line 172, 14 rows |
| kotlin | `calls extends implements uses imports exports contains references overrides instantiates decorates renders` | import-site: ImportInfo[], export-site: ExportInfo[] | line 52, 11 rows |
| lua | `calls extends uses imports exports contains references overrides instantiates decorates` | import-site: ImportInfo[], export-site: ExportInfo[] | line 137, 24 rows |
| makefile | `calls uses imports exports contains references overrides part_of` | import-site: ImportInfo[], export-site: ExportInfo[] | line 61, 14 rows |
| markdown | `uses imports contains references part_of` | import-site: ImportInfo[] | line 154, 14 rows |
| matlab | `calls extends implements uses imports exports contains references overrides instantiates part_of` | — | line 96, 16 rows |
| nim | `calls extends implements uses imports exports contains references overrides instantiates decorates part_of` | import-site: ImportInfo[], export-site: ExportInfo[] | line 694, 12 rows |
| objective-c | `calls extends implements uses imports exports contains references overrides instantiates part_of` | import-site: ImportInfo[], export-site: ExportInfo[] | line 422, 11 rows |
| perl | `calls extends implements uses imports exports contains references overrides instantiates mixes_in` | import-site: ImportInfo[], export-site: ExportInfo[] | line 61, 14 rows |
| php | `calls extends implements uses imports exports contains references overrides instantiates decorates mixes_in part_of` | import-site: ImportInfo[], export-site: ExportInfo[] | line 227, 14 rows |
| powershell | `calls extends implements uses imports exports contains references overrides instantiates part_of` | import-site: ImportInfo[], export-site: ExportInfo[] | line 294, 14 rows |
| protobuf | `imports exports contains references overrides` | import-site: ImportInfo[] | line 217, 16 rows |
| python | `calls extends implements uses imports exports contains references overrides instantiates decorates` | import-site: ImportInfo[], export-site: ExportInfo[] | line 103, 14 rows |
| r | `calls extends implements uses imports exports contains references overrides instantiates mixes_in` | import-site: ImportInfo[], export-site: ExportInfo[] | line 171, 14 rows |
| ruby | `calls extends uses imports exports contains references overrides instantiates mixes_in` | import-site: ImportInfo[], export-site: ExportInfo[] | line 107, 14 rows |
| rust | `calls extends implements uses imports exports contains references overrides instantiates decorates renders mixes_in part_of` | import-site: ImportInfo[], export-site: ExportInfo[] | line 63, 14 rows |
| scala | `calls extends implements uses imports exports contains references overrides instantiates decorates mixes_in` | import-site: ImportInfo[], export-site: ExportInfo[] | line 44, 18 rows |
| scss | `calls extends uses imports exports contains references overrides mixes_in part_of` | import-site: ImportInfo[], export-site: ExportInfo[] | line 310, 14 rows |
| solidity | `calls extends implements uses imports exports contains references overrides instantiates decorates` | import-site: ImportInfo[], export-site: ExportInfo[] | line 82, 4 rows |
| sql | `calls extends uses imports contains references overrides instantiates` | import-site: ImportInfo[] | line 101, 14 rows |
| svelte | `calls extends implements uses imports exports contains references overrides instantiates decorates renders mixes_in part_of` | import-site: ImportInfo[], export-site: ExportInfo[] | line 54, 14 rows |
| swift | `calls extends implements uses imports exports contains references overrides instantiates decorates renders` | import-site: ImportInfo[], export-site: ExportInfo[] | line 50, 11 rows |
| toml | `imports exports contains references` | — | line 142, 14 rows |
| typescript | `calls extends implements uses imports exports contains references overrides instantiates decorates renders mixes_in part_of` | import-site: ImportInfo[], export-site: ExportInfo[] | line 288, 14 rows |
| vb | `calls extends implements uses imports exports contains references overrides instantiates decorates` | import-site: ImportInfo[] | line 158, 14 rows |
| vba | `calls implements uses imports exports contains references instantiates decorates` | — | line 100, 14 rows |
| vue | `calls extends implements uses imports exports contains references overrides instantiates decorates renders mixes_in part_of` | import-site: ImportInfo[], export-site: ExportInfo[] | line 91, 14 rows |
| xml | `calls extends uses imports contains references overrides mixes_in part_of` | import-site: ImportInfo[] | line 109, 14 rows |
| yaml | `calls extends uses imports exports contains references overrides` | import-site: ImportInfo[] | line 42, 14 rows |
| zig | `calls uses imports exports contains references instantiates mixes_in` | import-site: ImportInfo[], export-site: ExportInfo[] | line 54, 14 rows |
