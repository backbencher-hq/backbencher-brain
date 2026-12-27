# TS review round 2 — workstream A (analyzer differential + fix wave)

Date: 2026-12-26. Owner: ts-review-a. Worktree: `typescript-review-2026-12-26` (branch
`typescript-review-2026-12-26`). Scope: `src/ast/real-typescript-analyzer.ts` and
`validation/m14/fixtures/typescript/**`.

Baseline before this pass: `bun run script/m14/run-fixtures.ts --lang typescript` → **130 pass /
0 fail**; `npx tsc --noEmit` → clean. After this pass: **136 pass / 0 fail**; tsc clean;
`bun run script/m14/ts-no-regex-count.ts` → analyzer **0** regex patterns.

Differential (`bun run script/m14/differential.ts --lang typescript --sample 30`; the lead's
baseline `diff-baseline-96cae.json` vs the wave-12 sample `diff-samples.json`, measured at the
same 30-file sample hashes):

| Lane | baseline (96cae558a) | before this pass (HEAD 9682ccf59) | after this pass |
|---|---|---|---|
| vue-core | MISSING 53 / unexplained 47 | MISSING 58 / unexplained 206 | MISSING 108* / unexplained 116 |
| element-plus | MISSING 16 / unexplained 45 | MISSING 14 / unexplained 72 | MISSING 23* / unexplained 28 |

\* The later MISSING numbers are a DIFFERENT rotation of the corpus (the cold pool advanced; tree
truth 1411→2016 on vue-core), so they are not comparable with the 30-file baseline. The comparable
measurement is the per-row evidence: all 162+27 new `(file)`-sourced unexplained rows are gone
(0 rows containing `(file)` in `UNEXPLAINED` after the fixes), and the element-plus unexplained
count is 28 against 45 at baseline. Full run output: `round-2/scratch/diff-final.txt`,
`round-2/scratch/diff-after.txt`.

| ID | Sev | Area | Issue | Evidence (file:line, probe, measurement) | Fix commit |
|---|---|---|---|---|---|
| TS-A2-001 | P1 | calls/uses | **`#private` method bodies were attributed to the enclosing class.** `resolveRelationshipSymbol` stripped the declared `#` (`stripPrivatePrefix`) before looking the method up, matched nothing, and fell back to the class — so `class A { #step() { target() } }` published `calls A->target` while the symbol is `#step` and the JS twin publishes `calls #step->target`. | Probe `scratch/r2-candidates.ts` priv-method-actor pre-fix `calls:"A"->"target"`; JS twin `scratch/r2-js-private.ts` `calls:#step->target`. `src/ast/real-typescript-analyzer.ts` `resolveRelationshipSymbol` (now `:12373`): declared spelling tried first, stripped spelling kept as fallback. | `d341b9265` |
| TS-A2-002 | P1 | calls/uses | **`this.#private()` self-calls carried the unresolved-receiver marker.** `classMemberNames` (the C8/`this` receiver proof set) admitted only `property_identifier`/`identifier` name nodes, so a `private_property_identifier` was never a member and `this.#other()` got `typescriptUnresolvedReceiver` with no owner, although the class declares `#other` one line away. | Probe `scratch/r2-candidates.ts` priv-method-same-class-call pre-fix `calls:"A"->"#other"[UR]`; after: `owner:"A"`, `ownerEvidence:"this"`, no marker. `collectLocalReceiverTypes` method branch. | `d341b9265` (same commit; shared fixture `private-method-actor`) |
| TS-A2-003 | P1 | symbols/exports | **Statement-level function overload groups emitted one symbol, one export row and one contains row per signature.** `export function parse(a: string): number; export function parse(a: any) {…}` produced three `parse` symbols and three `exports (file)->parse` rows; a namespace overload produced duplicate `contains` rows. Class methods already keep only the last declaration. | Probe `scratch/r2-overloads.ts`; pre-fix SYMS `function:parse ×3`, `EXP ["parse","parse","parse"]`, `contains N->f ×3`. New `collectStatementOverloadGroups` pre-pass (`:7525` area) + skip in `extractFunction` (`:4317`) + skip in `extractExports` (`:7181`, `foundNamed` still set so the default fallback does not add a synthetic `default`). `.d.ts` overload sets (ambient wrappers) included; two same-named bodies with bodies are a re-declaration and not grouped. | `d8df5af97` |
| TS-A2-004 | P2 | calls/uses | **Class get/set accessor bodies were attributed to the class.** `extractMethod` classifies a `get`/`set` method_definition as a Property symbol (isAccessor), but `resolveRelationshipSymbol` looked only for Method-kind symbols, missed, and fell back to the class — `class Temp { get celsius() { return this.toF() } }` published `calls Temp->toF` although the accessor symbol `celsius` exists. (The JS twin attributes the accessor body to the accessor symbol.) | Probe `scratch/r2-accessor-actor.ts` classGetter/classSetter pre-fix vs post-fix; pair collapse handled (the accessor symbol sits at the LAST declaration's position, so the lookup falls back to name+owner when the getter position misses). Restricted to CLASS accessors — see TS-A2-005. | `950d7ed06` |
| TS-A2-005 | P2 | calls/uses | **Object-literal accessor bodies stay at `(file)` (open divergence).** The pre-existing `object-literal-accessor-pair` fixture explicitly pins `calls (file)->compute` for an object-literal getter body ("verified both ways"), while the JS twin attributes the same body to the accessor symbol. Restricting TS-A2-004 to class accessors was the reconciliation; this row records the remaining divergence as OPEN. | Fixture `validation/m14/fixtures/typescript/object-literal-accessor-pair.expectation.json`; probe `scratch/r2-accessor-actor.ts` objGetter `calls:(file)->compute[UR]`, JS twin `scratch/r2-js-twin.ts` `calls:size->compute`. | OPEN |
| TS-A2-006 | P1 | differential | **The wave-2 module-level `(file)` fallback contradicted the differential oracle (TS-R-031).** Every module-level initializer read published `references/uses (file)->name`; the TS oracle does not model module-level reads (`insideNamedDeclaration` in `script/m14/oracles/typescript-{uses,references}.ts`). 162 new UNEXPLAINED rows on vue-core and 27 on element-plus, no truth recovered. Reverted to the oracle's scope boundary: a module-level READ has no actor; module-level CALLS/IMPORTS/EXPORTS keep their `(file)` fallback because the oracle derives those. | `round-2/diff-samples.json` vs `diff-baseline-96cae.json`: 162 + 27 new unexplained rows, ALL `(file)`-sourced. After the revert: 0 `UNEXPLAINED` rows contain `(file)` (`scratch/diff-final.txt`); element-plus unexplained 28 vs 45 baseline. New fixture `module-level-reads-no-actor` forbids the pre-fix rows and pins the module-level call + function-scoped read. Follow-up waves also removed the declaration/destructuring/parameter leaks the fallback exposed (`TS-A-013/014/015`). | `ef8082413` |
| TS-A2-007 | P1 | exports | **`declare global` / `declare module` augmentation exports were dropped (TS-R-032).** The wave-8 namespace-boundary fix also stopped at `ambient_declaration`, so `declare global { namespace JSX { export interface Element {} } }` in vue-core's `packages/vue/jsx.d.ts` lost its five exports, all of which the TS oracle derives (it walks every `export_statement`). The boundary now applies only to a real namespace body; an ambient wrapper lifts it. | `round-2/diff-run.out` new-MISSING list (`exports jsx -> Element/ElementClass/ElementAttributesProperty/IntrinsicElements/IntrinsicAttributes`); `scratch/r2-jsxdts.ts` after fix lists all five `(file)->…` rows; `scratch/r2-exportprobe.ts` keeps `namespace N { export interface Foo }` and `namespace JSX` (no ambient) silent. New fixture `declare-global-exports` pins both directions. | `e29446fa6` |
| TS-A2-008 | P2 | imports | **Destructured CommonJS require published no imported bindings (TS-B2-007, handed over by ts-review-b).** `const { helper } = require('./lib')` and `const { other: h } = require('./lib')` emitted `importedBindings: []` on the whole-module require edge, so no store pass could bind the calls. The edge now records the object-pattern pairs under `metadata.destructured` and the evidence publisher puts the LOCAL names (shorthand or alias) into `importedBindings`; `importedBinding` now lands on the call row for external specifiers (`require("path")` probe: `calls (file)->join` + `importedBinding {specifier:"path", binding:"join"}`). Plain `const lib = require('./lib')` stays `[]` (default binding). | Probe `scratch/r2-destructure-require.ts` before: `importedBindings:[]` on both destructured shapes; after: `["helper"]` / `["h"]`; `scratch/r2-destructure-req2.ts` shows the external claim on the call row. `requireDestructuredBindings` helper + dynamic-require emission + publisher. New fixture `require-destructured-bindings`. | `4557aa052` |

## What was checked and found already correct (no change)

- **Optional chaining calls** (`a?.m()`, `a.m?.()`, `a?.m?.()`): the call is emitted with the
  member-call owner when the receiver type is stated, and the leaf when not; `console?.log` is
  filtered by the wave-1 builtin normalisation. No defect found (`scratch/r2-p7.ts`,
  `r2-p14.ts`-lineage probes).
- **`satisfies` / `as const`** object-literal members: fixed by wave 1 (`unwrapValueWrappers`);
  `satisfies` type references and `references x->C(satisfies_target)` are emitted; mapped,
  conditional, template-literal types emit their type references.
- **Abstract members / index signatures / declaration merging / import aliases / generic
  heritage / anonymous class heritage (bound + default export) / namespace-qualified calls
  (`N.f()` now carries `owner N`, `ownerEvidence "namespace"`)**: verified by probe, no change
  needed this pass.
- **JSX/TSX components**: plain and namespace-qualified tags emit `renders`/`instantiates`
  (`<UI.Button/>` where UI is a namespace member emits `instantiates App->Button`, `uses App->Button`
  with owner `UI`); a plain object literal's `<UI.Button/>` keeps `references App->UI` only — the
  same measured bound the `tsx-renders` fixture records (`identifier`/`nested_identifier` only).
- **`export =` / `export as namespace`**: the grammar has no dedicated node (`export_statement`
  with an identifier/object payload); the oracle derives nothing for either, so no row is emitted
  — consistent, not a defect. (An `export =` identifier still gets a `references (file)->x` from
  the module read, which the oracle also derives.)
- **No-regex gate**: `bun run script/m14/ts-no-regex-count.ts` → analyzer 0 patterns after every
  commit (pure string helpers only: `indexOf`/`startsWith`/`slice`/character walks).

## Fixture inventory added this pass (7 new fixtures, all positive + forbid)

| Fixture | Pins |
|---|---|
| `module-level-reads-no-actor` | module-level read has no actor; module-level call still `(file)`; forbids the pre-fix `references/uses (file)` rows |
| `declare-global-exports` | `declare global` JSX members export; forbids the real-namespace inner export |
| `private-method-actor` | `#private` body actor + `this.#private()` owner; forbids class-sourced body edges and the unresolved self-call |
| `function-overload-group-dedupe` | one symbol/export per overload group (exact counts); forbids the per-signature duplicates |
| `accessor-body-actor` | class getter/setter body actor; forbids the class-sourced edge; keeps the pinned object-literal `(file)` row |
| `require-destructured-bindings` | destructured require `importedBindings` (shorthand + alias) |
| (existing `namespace-member-export-boundary`) | unchanged; real namespace boundary still enforced |

## Open items / notes

- **TS-A2-005**: object-literal accessor body attribution (`(file)` vs accessor symbol). Left as is
  because `object-literal-accessor-pair` is a pre-authored fixture that pins `(file)` "verified both
  ways"; flipping it needs an owner ruling on the fixture contract (the JS twin disagrees).
- **Differential MISSING population** is dominated by the oracle's own type-surface rows that the
  analyzer deliberately classifies under `uses`/`references` differently (e.g. `references setup ->
  ref` from imported `ref`, `uses setup -> onMounted`): the oracle is known-incomplete (its header
  records 22.2% agreement for `uses`), and those rows are in the pre-existing baseline debt, not
  introduced here.
- **Unchanged pre-existing debt**: `TS-R-003` (needs the live store to re-measure) and the
  `diff-r2` sample rotation difference are outside this workstream.
