# JavaScript analyzer review — issue ledger (2026-12-26)

**Lane:** JavaScript (`src/ast/real-javascript-analyzer.ts`, `src/ast/js-*.ts`, JS store-side
resolution in `member-owner-resolution.ts` / `import-resolution.ts` / `binding-resolution.ts` /
`parallel-indexer.ts`, JS cross-language bridges in `cross-language-*.ts`, JS fixtures/gates/docs).
**Branch:** `javascript-review-2026-12-26` (own worktree; commit only JS-lane work).
**Phase 1:** REVIEW — id, description, evidence, fixed?, fix commit.

Legend: `OPEN` · `FIXED` (fixed + re-verified) · `BLOCKED` · `WONTFIX` (ruled) · `DUPLICATE`.
Severity: `P0` wrong edge/contract break · `P1` real recall or honesty defect · `P2` coverage
gap/missing feature · `P3` hygiene/doc truth.

Baseline (2026-12-26): `bun run script/m14/run-fixtures.ts --lang javascript` → 110 pass / 0 fail;
`npx tsx validation/cross-language-fixtures/routes/verify.mts` → 12/12.

## Review passes
- Pass A — core analyzer (`src/ast/real-javascript-analyzer.ts`) — lead probing + subagent probe.
- Pass B — store-side resolution + cross-language + wiring/docs/verification → `PASS-B-store-xl.md`.
- Pass C — adversarial probes (lead): direct `analyze()` probes on synthetic JS shapes; mini
  end-to-end index (`indexProjectParallel`) on 2-4-file projects.

## Ledger

| ID | Sev | Area | Issue description | Issue (evidence) | State | Fix commit |
|---|---|---|---|---|---|---|
| JA-026 | P1 | analyzer imports payload | Aliased named imports lose the DECLARED name in the aggregate `imports[]` payload: `import { util as u } from './lib/base.js'` emits `items: ["u"]` (local binding only), so pool-worker projects `{name:"u", alias:null}` → `brain_import.imported_name="u"`, `imported_as=NULL`; the worker's parser expects `"util as u"` strings (it regex-splits on ` as ` to set name=imported, alias=local), so the imported name and the alias are both lost and `u()` stays unresolved. Probe `.tmp-probe/impalias.mts` (items ["u","other"]) and end-to-end `.tmp-probe/index-proj2.mts` (`calls u -> bound NULL`). The per-item `imports` RELATIONSHIP row is correct (target `util`, declaredName util, importedBindings ["u"]) — only the aggregate `imports[]` item list is wrong | `real-javascript-analyzer.ts` import_statement `items.push({ text: item.text ... })` uses local binding for named imports; pool-worker.ts:2372 splits on ` as ` | OPEN (assigned to js-probe-a as part of task-1) | — |
| JA-001 / JA-B01 | P0 | store wiring | `applyJsFileLevelSameFileRebind` was built, measured (12,704 wrong→OK on React; WRONG 34.9%→12.8%) and NEVER CALLED — the whole file-level (`source_symbol_id IS NULL`) wrong-binding population invisible to wired `applyJsSameFilePreference` (its SELECT joins `brain_symbol ss ON ss.id = r.source_symbol_id`) | `src/ast/js-file-level-same-file-rebind.ts:106` exported; 0 import sites before fix; contrast `js-import-provable-rebind` at `parallel-indexer.ts:14576` and `js-same-file-preference` at `:14584`; reconciliation §3.5/§6 | FIXED | e307ad443 |
| JA-002 | P2 | core analyzer | Named class expression heritage source used the expression's own name (`Inner`) while the symbol table only holds the binding (`Named`): dangling source edge `extends Inner -> Base`; contradicts X11 (binding is identity), `containerOwnerName`, and the sibling `contains` rows | probe: `const Named = class Inner extends Base{}` → `SYMBOLS: Named:constant, go:method@Named` + `REL extends Inner -> Base`; code `real-javascript-analyzer.ts:1553`; fixture `class-expression-heritage.expectation.json` pinned the inconsistent form and was corrected | FIXED | 52b144cfc |
| JA-B02 | P1 | store / binding-resolution | A MEMBER call whose leaf matches an imported bare name was bound to the imported symbol: `import {get} from './lib'; o.get('x')` → `target_symbol_id = lib:get` (wrong edge). The dotted-target guard in `js-import-provable-rebind` never fires because JS writes only the LEAF into `target_external`; the receiver lives in `metadata.calleeExpression` and `binding-resolution`'s direct route had no receiver guard | probe `.tmp-probe/mem2.mts`: `calls | te: get | bound: YES | callee: o.get | basis: import-binding`; `js-import-provable-rebind.ts:262` dotted test, `binding-resolution.ts` direct route at ~:656. Fixed by `if (receiver) continue` in the direct route + `calleeCarriesReceiver(r.md)` in the JS pass. Verified: member call now NULL (`withdrawn-unproven-receiver`), bare imported call still binds; gate B18 added | FIXED | 8cf2599e5 |
| JA-B03 | P1 | run order | `resolveImportBoundTargets` runs after the owner channel, so it can rebind a row the owner pass had withdrawn as `withdrawn-unproven-receiver` | `parallel-indexer.ts`: owner claim at `:9069`/`:10495`, binding-resolution at `:14560-14574`; store probe `/tmp/jsmem2` from Pass B | OPEN (needs ordering decision across lanes) | — |
| JA-B04 | P3 | claim, not resolution | `receiverImport`/`receiverImportSpecifier`/`receiverImportBinding` are emitted by the JS analyzer and read by the GATE arbiter (`script/m14/incoming-rule.ts:664-676` routes it to the imported-binding verifier as `position: "receiver"`) but by NO resolution-store path — so the claim is only checkable in gate runs, never resolves; `calleeReceiverNodeType` is read only by the analyzer's own `markExternalClaims` | emission `real-javascript-analyzer.ts:3675-3679`; grep `receiverImport` in `src/` → only python analyzer + my new JA-B02 guard; `import-resolution.ts:692-700,780-791` never reads it; the doc's external-claims section names only the gate arbiter | OPEN (by design as a claim; a store rule would be an all-lane decision) | — |
| JA-B05 | P2 | cross-language http-contract | Middleware-chain route `app.get('/x', auth, handler)` linked to the FIRST identifier after the path (`auth`) instead of the handler; middleware chains also emitted no route for router.route(p).get, Koa, Fastify object form | Pass B probe `/tmp/jsrouteprobe`: `/mw/one`→`auth` (wrong target), `/mounted` prefix `/api` dropped, chained/koa/fastify 0 rows; `cross-language-bridges.ts:1682-1692` handlerForMatch read the first identifier. Fixed handlerForMatch to read the LAST argument of the route call (`lastRouteArgument`); fixture extended: `app.get('/api/mw', auth, middlewareHandler)` → `middlewareHandler`; routes gate 13/13 | FIXED (handler part); `router.route`/Koa/Fastify/`app.use` prefix remain OPEN | 494fd9817 |
| JA-B06 | P2 | cross-language http-contract | `ROUTE_REQUESTS` is a narrow closed JS list (fetch, fetch(BASE+), axios, axios-instance); no `got`/`superagent`/`request`/`ofetch`/`window.location`; not declared in docs | `cross-language-bridges.ts:1003-1016` | OPEN | — |
| JA-B07 | P2 | cross-language / dead scanner | `cross-language-symbol-discovery.ts` (Express/Fastify/NestJS/Koa/Hapi/Next endpoints) + `cross-language-relationship-mapper.ts` reachable only via `CrossLanguageIntelligence.analyzePolyglotProject`, never called by the indexer; `src/mcp/tools/shared.ts:24` imports `CrossLanguageIntelligence` with zero uses | Pass B grep `analyzePolyglotProjectFromDB(` → comment-only + one script | OPEN | — |
| JA-B08 | P2 | fixtures/docs truth | Docs/ledger say "83 fixtures" while the lane has 110 `.js` fixtures (+114 json, tooling ts/mts/patch); fixture count stale | `ls validation/m14/fixtures/javascript` | FIXED (doc/header count updated to 110) | d9c9eb4de |
| JA-B09 | P2 | docs truth | `docs/analyzers/javascript.md:63` points `declaredKind` read at `import-resolution.ts:452` (that is the extension table; real read at `:780`); doc claims `ownerEvidence` set omits `class-static`/`this-alias`/`cast`; "Open findings" still describes the arbiter gap for `declaredKind` | doc lines, code `real-javascript-analyzer.ts:34` | FIXED (anchor `:780`; ownerEvidence list corrected; "Open findings" narrative left as historical) | d9c9eb4de |
| JA-003 | P2 | core analyzer | `this` calls inside class EXPRESSIONS receive no `metadata.owner` and are withdrawn as `receiver-not-typable`; the class's own members DO carry `ownerName = binding` (X11) and the store's `this.` channel resolves via the source symbol's owner, so `this.m()` in `const K = class { m(){} run(){this.m()} }` is never resolved even though every fact is present | probe `.tmp-probe/ce-this.js` → `calls init -> render {"javascriptUnresolvedReceiver":true}`; `enclosingThisClass` (:3488) returns null for `class`; comment claims class expression "names no class-like symbol" but the methods are published with ownerName=K and the store's `this.` resolver uses `s.owner_symbol_id` (member-owner-resolution.ts:842-954) | OPEN | — |
| JA-004 | P1 | core analyzer | JSX member-tag components (`<Foo.Bar/>`, `<A.B.C/>`) emit NO `renders` row; they fall through to `uses` chain rows. JS analyzer only accepts `identifier` child of the opening tag. Confirmed the SAME measured gap is already recorded in the TypeScript twin's fixture (`validation/m14/fixtures/typescript/tsx-renders.expectation.json` rationale: `jsx_self_closing_element > member_expression`, current branch matches identifier/nested_identifier, so qualified components emit no renders — left as a measured gap with its own decision, not folded into the relabel). So this is a FAMILY-LEVEL decision, not a JS-only regression | probe `.tmp-probe/jsx.js` → no renders row; `real-javascript-analyzer.ts:3850` requires `identifier.type === "identifier"`; TSX grammar probe (tree-sitter-typescript 0.25.9 tsx wasm) shows `<Foo.Bar/>` as `member_expression` under `jsx_self_closing_element`; TS fixture rationale records the identical gap | OPEN — family-level decision needed (target spelling: `Foo.Bar` full member vs `Bar` leaf); NOT changed in this lane alone | — |
| JA-025 | P1 | store / same-file preference | `applyJsSameFilePreference` has the same leaf-vs-dotted blind spot as JA-B02: its guard `spelling.includes(".")` cannot see a member call because the analyzer writes only the LEAF into `target_external`; a row like `o.go()` whose leaf `go` is declared in the row's own file could be rebound to the same-file `go` function even though the call is on a receiver. Probe before fix: member-call rows stayed NULL in a 2-file probe (withdrawn earlier by the r1/withdrawal passes), so the blind spot is latent; added the `calleeCarriesReceiver(r.md)` guard from `metadata.calleeExpression` and the `r.metadata AS md` column | `js-same-file-preference.ts` SELECT + guard; same guard pattern as JA-B02 in js-import-provable-rebind | FIXED | (this commit) |
| JA-009 | P1 | store owner channel | ES5 constructor-function owners are NOT class-like in the owner pass (`CLASS_LIKE = class|interface|trait|enum`), and the JS analyzer kinds `function Animal(){}` as `function`; so every ES5 prototype member resolves NOTHING: `Animal.prototype.speak = fn; ... this.speak()` and `const a = new Animal(); a.walk()` both stay NULL although the members are published with `ownerName=Animal` (probe + end-to-end index) | probe `.tmp-probe/index-proto.mts`: `calls src: walk | te: speak | bound: NULL | callee: this.speak`; `calls src: - | te: walk | bound: NULL | callee: a.walk`; `member-owner-resolution.ts:71` CLASS_LIKE and `:692` `byName.get(owner)` only contains class-like symbols; the analyzer emits prototype methods ownerName=function name (`real-javascript-analyzer.ts:2121`) | OPEN — store-side, cross-lane (function-typed owners / ES5 prototypes); needs a class-like broadening that does not disturb other lanes | — |
| JA-005 / JA-B10 | P3 | hygiene | `src/ast/premerge-js-analyzer.ts` (5,855 lines, `RealJavaScriptAnalyzerPreMerge`) is dead code: no imports anywhere (only one comment in real-graphql-analyzer.ts), not a tsup entry; drifted ~495 lines from the real analyzer and could mislead readers | grep `premerge-js` → comment only; `diff real-javascript-analyzer.ts premerge-js-analyzer.ts` → 495 lines | OPEN | — |
| JA-B11 | P3 | perf (ruled, not a defect) | Pass B said the WeakMap path-index caches never hit because the callers build a fresh array per pass — TRUE across passes, but the cache is only ever needed WITHIN a pass, and within a pass the same `knownPaths` array object is passed to every row (js-import-provable-rebind.ts:274, js-same-file-preference.ts:331), so the index is built once per pass as designed (second row onward hits). No change needed | `js-import-provable-rebind.ts` / `js-same-file-preference.ts` — `knownPathIndex` / `jsRowPathIndex` + single `knownPaths` per pass | WONTFIX (not a defect) | — |
| JA-007 | P2 | perf | `collectLocalReceiverTypes`'s `baseNameOf` walks the ENTIRE file tree for every `fieldAt` inherited-field lookup — O(classes × nodes) per file | `real-javascript-analyzer.ts` `baseNameOf`; fixed with a lazily built memoized class→base map reused for every lookup | FIXED | 84ed57d14 |
| JA-008 | P3 | hygiene | `js-same-file-preference.ts` / `js-import-provable-rebind.ts` header comments still claim a dotted-target guard that cannot fire because the JS analyzer writes only the LEAF into `target_external` (the JA-B02 receiver guard is what actually closes it) | header comments vs `real-javascript-analyzer.ts:3597` (`targetName = prop.text`) | OPEN (comment update) | — |
| JA-B12 | P3 | comment accuracy | `js-file-level-same-file-rebind.ts` header says extension `.mjs/.cjs` while the filter checks `language` values `javascript`/`jsx` (extensions are classified `javascript`) | file `:45` vs `:125` | OPEN | — |
| JA-006 | P3 | docs/cleanup | `js-import-provable-rebind` and `js-same-file-preference` header comments claim dotted-target guards; since the analyzer writes only LEAF (receiver in metadata), the dotted test never fires (addressed by JA-B02's receiver guard; comment should be updated) | `js-import-provable-rebind.ts:259-262`; JA-B02 | OPEN (comment update) | — |

## Verified-clean (checked, no defect found)
- `super.m()` emission is correct: the analyzer leaves it withdrawn (receiver not typable locally) and the store's `super.` channel resolves against the enclosing class's parent via `superTypesById` / `source_owner_id` (`member-owner-resolution.ts:933`); probe confirms emission.
- `this.m()` in a class declaration gets `owner` + `ownerEvidence:this`; `this-alias`, `class-static`, `@type` jsdoc, constructor-param `this.dep = dep`, `assignment` (`w = new W()`), `new Foo().bar()` all probe-resolve; `#private` fields/methods resolve as owner members.
- ESM/CJS export surface: `module.exports = function`, `exports.x =`, `module.exports = { baz, qux(){} }`, deep `module.exports.bar`, named/default re-exports, `export * as ns` — all emit the documented rows; `export default class Inner` (class declaration) is correct (Inner is a real class symbol).
- `mixes_in` heritage call-shaped, decorates, overrides (method/accessor), contains, optional chaining, destructuring, template reads probe as documented.
- Wired: `applyJsImportProvableRebind` + `applyJsSameFilePreference` + (now) `applyJsFileLevelSameFileRebind`; `js-builtin-prototypes`/`js-runtime-globals` imported by analyzer; `member-owner-resolution` both paths; `build-binding-index`+`binding-resolution` wired (now with receiver guard).
- Routes gate 13/13 after fix; JS fixtures 110/110; `npx tsc --noEmit` 0.

## Fix log
1. **JA-001** — wired `applyJsFileLevelSameFileRebind` into `runPostProcessing` immediately after `applyJsSameFilePreference` (`parallel-indexer.ts` import + call with result logging + catch). Mini 2-file index runs the pass without error. (e307ad443)
2. **JA-002** — class-expression heritage source = binding (`bindingNameAbove`), fixture corrected to `from: Named` and note records the X11 rule. (52b144cfc)
3. **JA-B02** — `binding-resolution.ts` direct named route now refuses rows whose `calleeExpression` carries a receiver; `js-import-provable-rebind` skips rows with a receiver (`calleeCarriesReceiver`); gate B18 pins it. Verified member-call NULL, bare-import still binds. (8cf2599e5)
4. **JA-B05 (handler half)** — `handlerForMatch` takes the LAST argument of a JS/TS route registration (walks balanced parens, top-level comma split); added `lastRouteArgument`; routes fixture extended with middleware-chain case → 13/13. (494fd9817)

## Pre-existing gate failures (not caused by this review)
`script/m14/verify-js-binding-resolution.ts` base commit: 43/46 pass, 3 failing (B6 decoy export, B7 brain_import local names read NULL, B16 export * as ns binding) — identical on base 96cae558a; with my B18 added the gate is 44/47 (same 3 failures).
`script/m14/verify-js-import-seam.ts`: 1 of 8 pass, 7 failing (imports edge spelling and brain_import imported_name read NULL in this environment) — identical on base 96cae558a. `script/m14/verify-js-source-attribution.ts`: 12/12 PASS. `script/m14/verify-js-census.ts`: PASS.

## PASS-A findings (core analyzer) — final status

The `js-probe-a` report is in `PASS-A-core.md`. Mapping to the ledger and fix commits:

| PASS-A ID | Sev | Issue | State | Fix commit |
|---|---|---|---|---|
| JA-A01 = JA-010 | P1 | `this` in object-literal method nested in a class got the enclosing class as owner | FIXED — `enclosingThisClass` stops at a method_definition whose parent is not class_body | 38b5019b1 |
| JA-A02 = JA-003 | P1 | `this.m()` inside class expression withdrawn (`receiver-not-typable`) although members carry ownerName=binding | OPEN — store's class-like filter excludes the constant binding; resolved with the class-expression owner channel decision | — |
| JA-A03 = JA-011 | P1 | class-expression fields keyed under (module), so `this.svc.m()` got no owner | FIXED — classMemberOwnerAt falls back to bindingNameAbove(class node) | 8794f04fe |
| JA-A04 = JA-012 | P1 | a lexically bound name that is a host-global name (document/self param, const self=this) was classified host-global-receiver and not withdrawn | FIXED — hostName/host classification requires name not in bindingModel.allNames (both calls and uses arms) | 3970781ed |
| JA-A05 = JA-013 | P1 | JSDoc `@param {Service} svc` not applied to direct receiver svc.run() | FIXED — receiverTypes.jsdocParamAt wired into both identifier-receiver arms | edca664d6 |
| JA-A06 | P2 | super.m()/super.x get no owner | OPEN — store's `super.` channel resolves by source owner; analyzer remains withdrawn (correct per contract) | — |
| JA-A07 = JA-014 | P2 | `const self = this` inside arrow / class-field arrow refused | FIXED — arrow `this` walked to enclosing method / class-field arrow bound to class | 55979fe84 |
| JA-A08 = JA-015 | P2 | identifier reads inside JSX expressions (`{value}`, `title={label}`) dropped | FIXED — isJsxName narrowed to tag/attribute NAME positions | 691b72084 |
| JA-A09 = JA-016 | P2 | side-effect-only imports emit no imports row | FIXED — one file-level imports row (module:*, sideEffect:true) when items empty | e560f2ef9 |
| JA-A10 = JA-017 | P2 | `export * as ns from` no exports row | FIXED — namespace_export handled in collectExportStatement | c4dd976c4 |
| JA-A11 = JA-018 | P2 | destructured exports (`export const {a, b: c}`) dropped | FIXED — variable_declaration export branch reads collectPatternPairs | fd2e5f74d |
| JA-A12 = JA-019 | P2 | Object.create prototype inheritance no extends edge | OPEN — design (ES5 prototype inheritance is not `class` heritage; fixture has no such shape) | — |
| JA-A13 = JA-020 | P3 | require destructuring publishes symbols despite contract | OPEN | — |
| JA-A14 = JA-021 | P3 | dynamic import() sets isDefault true | FIXED — requireIsDefault = !isDynamic | e8843b3a6 |
| JA-A15 = JA-022 | P3 | header says implements RULED OUT while JSDoc/Flow emit rows | FIXED (header updated) | 88204c5d3 |
| JA-A16 = JA-023 | P3 | ReceiverEvidence doc says four forms, seven emitted | FIXED (comment lists seven) | 88204c5d3 |
| JA-A17 = JA-024 | P3 | field typing ignores staticness (static svc used by instance this.svc) | OPEN | — |

## Final verification (after all fixes)

- `bun run script/m14/run-fixtures.ts --lang javascript` → 110 pass / 0 fail
- `run-fixtures --lang vue,svelte` (both delegate to the JS analyzer) → vue 66/0, svelte 58/0
- `npx tsx validation/cross-language-fixtures/routes/verify.mts` → 13/13 (was 12/12; added the middleware-chain case)
- `script/m14/verify-js-binding-resolution.ts` → 44/47 (3 pre-existing failures: B6/B7/B16, same on base 96cae558a)
- `script/m14/verify-js-source-attribution.ts` → 12/12 PASS; `verify-js-census.ts` → PASS
- `script/m14/verify-analyzer-gates.ts` → 58 PASS / 17 KNOWN-RED / 1 REGRESSION (`verify-typescript-field-mutations`, verified failing on base commit 96cae558a — pre-existing, TypeScript lane, not caused by this review)
- `npx tsc --noEmit` → 0

## Fix summary (this branch)

FIXED: JA-001/JA-B01 (wired file-level same-file rebind), JA-002 (named class-expression heritage
binding), JA-B02 (member-call vs imported bare-name misbinding), JA-B05 handler half
(middleware chain last handler), JA-A01/JA-010 (object-literal `this` wrong owner), JA-A04/JA-012
(bound host-global name misclassified), JA-A05/JA-013 (JSDoc `@param` direct receiver), JA-A03/JA-011
(class-expression field owner), JA-A07/JA-014 (arrow `this`-alias), JA-A08/JA-015 (JSX expression
reads), JA-A09/JA-016 (side-effect import row), JA-A10/JA-017 (`export * as ns` exports row),
JA-A11/JA-018 (destructured exports), JA-A14/JA-021 (dynamic import isDefault), JA-B08/JA-B09 (docs
truth). OPEN by scope/decision: JA-B03 (owner/binding run order), JA-B06 (client route vocabulary),
JA-B07 (unreached cross-language scanners), JA-003/JA-A02 (class-expression `this` + store
class-like filter), JA-004 (JSX member-tag renders — family-level decision), JA-005/JA-B10 (dead
premerge analyzer), JA-007 (baseNameOf perf), JA-A06/JA-A12/JA-A15/JA-A16/JA-A17/JA-A13/JA-B04/JA-B08
remaining items as recorded above.
