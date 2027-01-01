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
| JA-032 | P3 | receiver typing / mixin heritage | `class C extends mixin(Thing) { run2(){ this.extra() } }` left `this.extra` unowned/unresolved. RESOLVED as a side effect of JA-030/JA-009: the analyzer's call-shaped heritage publishes BOTH `Thing` and `mixin` in `metadata.superTypes`, and the store's owner channel now admits member-owning non-class-like owners (the `mixin` function owns `extra`), so the ancestor walk reaches `extra` and `Thing.go`. Probe `.tmp-probe/index-proj14.mts`: `this.extra -> extra`, `this.go -> go` (owner-member); super_types = ["Thing","mixin"] | probe `.tmp-probe/index-proj14.mts`, `.tmp-probe/dbg-mixin.mts` | FIXED (as side effect) | ad8551449 |
| JA-031 | P3 | receiver typing / default parameters | A default-parameter `new` value was not used to type the parameter as a receiver: `function make(svc = new Service()) { svc.run() }` emitted `calls run` with `javascriptUnresolvedReceiver:true`/`receiver-type-unknown`, although the default states the type exactly as `const svc = new Service()` does | fixed: the receiver walk now handles `assignment_pattern` (and `object_assignment_pattern` for destructured defaults `{ svc = new Service() }`) — a direct `new` default records the local with ownerEvidence `new`; a call-valued default stays withdrawn. Fixture `javascript/default-param-receiver`; probes `.tmp-probe/proj10/a.js`; JS 112/0, tsc 0 | FIXED | (this commit) |
| JA-030 | P2 | receiver typing / object literals | Object-literal method receivers were untyped: `const api = { fetchUser(){}, save(){ return this.fetchUser() } }; api.save()` emitted `this.fetchUser` and `api.save` both withdrawn, although the members carry ownerName=api and the store holds owner_symbol_id=api. FIXED on both sides: the analyzer records an identifier bound to an object literal with ownerEvidence `object-literal` and types `this.m()` inside an object-literal method to the literal's binding; the store's owner channel `byName` now admits any member-owning owner (unique-name guard intact). Probes `.tmp-probe/objlit.js` / `objlit2.mts` / `objambig.mts` (duplicate name stays NULL); fixture `javascript/object-literal-receiver`; JS 113/0, vue 66/0, svelte 58/0, tsc 0 | FIXED | (this commit) |
| JA-029 | P2 | core analyzer / receiver inference | Call-RESULT receivers were never typed (`const a = makeThing(); a.go()` unowned). Fixed: a same-file, program-scope factory whose body has EXACTLY ONE `return new X()` / `new ns.X()` (function declaration, const-bound arrow/function expression, object-literal method called as `maker.create()` — concise arrow body accepted) now types the declarator with new ownerEvidence `factory-return`. Refused: indirect factory, two returns, async/generator, local/imported shadow of the factory name, `new this.X`, non-program-scope factory, member call on an unrelated object. Probes `.tmp-probe/jspa/ja029.mts` (5 positives, 6 negatives), `.tmp-probe/index-proj7.mts` end-to-end (`a.go/b.go/c.go -> bound go, owner Thing, ev factory-return`; indirect `d.go -> NULL`). New fixture `javascript/factory-return-receiver`; the two old control fixtures updated to indirect factories (documented). JS 111/0, vue 66/0, svelte 58/0, tsc 0 | FIXED | d176a2636 |
| JA-028 | P1 | store / namespace chain | A multi-segment namespace chain `ns.obj.run()` was unresolved: `binding-resolution`'s namespace route looked for a module-level symbol named `run` and missed, though `obj` is an exported binding of the module and `run` is a unique member of that owner. Added an `import-namespace-chain` route (unique middle segment in the module's surface, unique member of that owner named leaf). Probe `.tmp-probe/index-proj4.mts`: before `ns.obj.run -> NULL`, after -> `run` (`import-namespace-chain`) | `binding-resolution.ts` namespace branch; `via` union gained `import-namespace-chain` | FIXED | (this commit) |
| JA-027 | P0 | store / file-level binding resolution | `binding-resolution.ts` skipped EVERY file-level JS call row: `sourceFileId` came only from `source_symbol_id` or `source_external`-as-path, and a module-level call row has `source_symbol_id=NULL` and `source_external` = the module NAME (`main`, not `main.js`), so the row was dropped before any import route ran. Top-level `Def()` (default import) and `u()` (aliased named import) therefore never resolved while the same call inside a function did. Also `build-binding-index` filled `defaultExportSymbols` only when the export row had a `target_symbol_id`; a named default declaration (`export default function make(){}`) leaves it NULL with `metadata.localName`, so the default import had nothing to bind to | Probe `.tmp-probe/index-proj3.mts` (before: `calls Def -> bound NULL`) and `.tmp-probe/index-proj2.mts` (`u` — alias — bound NULL); fixed (a) anchor recovery in the `allRows` SELECT: `sfx2` joins the `:rel:file:<path>:` anchor inside `r.id`; (b) `build-binding-index` recovers the ONE same-file symbol named by `localName` when the default export row has no tsid. After: `Def -> make (import-binding)` and `u -> util (import-alias)`. tsc 0; JS fixtures 110/0 | FIXED | affe3300f |
| JA-026 | P1 | analyzer imports payload | Aliased named imports lost the DECLARED name in the aggregate `imports[]` payload: `import { util as u }` emitted `items: ["u"]` so the store stored imported_name='u', imported_as=NULL and the alias never reached brain_import; the relationship row was correct | fixed: aggregate item carries `declared as local` (`"util as u"`), which pool-worker parses into imported_name/imported_as; fixture `import-alias-binding` updated to expect `"alpha as beta"`; end-to-end probe `.tmp-probe/index-proj2.mts` `u -> util (import-alias)` | FIXED | e5b2f52fd |
| JA-001 / JA-B01 | P0 | store wiring | `applyJsFileLevelSameFileRebind` was built, measured (12,704 wrong→OK on React; WRONG 34.9%→12.8%) and NEVER CALLED — the whole file-level (`source_symbol_id IS NULL`) wrong-binding population invisible to wired `applyJsSameFilePreference` (its SELECT joins `brain_symbol ss ON ss.id = r.source_symbol_id`) | `src/ast/js-file-level-same-file-rebind.ts:106` exported; 0 import sites before fix; contrast `js-import-provable-rebind` at `parallel-indexer.ts:14576` and `js-same-file-preference` at `:14584`; reconciliation §3.5/§6 | FIXED | e307ad443 |
| JA-002 | P2 | core analyzer | Named class expression heritage source used the expression's own name (`Inner`) while the symbol table only holds the binding (`Named`): dangling source edge `extends Inner -> Base`; contradicts X11 (binding is identity), `containerOwnerName`, and the sibling `contains` rows | probe: `const Named = class Inner extends Base{}` → `SYMBOLS: Named:constant, go:method@Named` + `REL extends Inner -> Base`; code `real-javascript-analyzer.ts:1553`; fixture `class-expression-heritage.expectation.json` pinned the inconsistent form and was corrected | FIXED | 52b144cfc |
| JA-B02 | P1 | store / binding-resolution | A MEMBER call whose leaf matches an imported bare name was bound to the imported symbol: `import {get} from './lib'; o.get('x')` → `target_symbol_id = lib:get` (wrong edge). The dotted-target guard in `js-import-provable-rebind` never fires because JS writes only the LEAF into `target_external`; the receiver lives in `metadata.calleeExpression` and `binding-resolution`'s direct route had no receiver guard | probe `.tmp-probe/mem2.mts`: `calls | te: get | bound: YES | callee: o.get | basis: import-binding`; `js-import-provable-rebind.ts:262` dotted test, `binding-resolution.ts` direct route at ~:656. Fixed by `if (receiver) continue` in the direct route + `calleeCarriesReceiver(r.md)` in the JS pass. Verified: member call now NULL (`withdrawn-unproven-receiver`), bare imported call still binds; gate B18 added | FIXED | 8cf2599e5 |
| JA-B03 | P1 | run order | Owner channel vs `resolveImportBoundTargets` ordering | **Measured, order is LOAD-BEARING the way it ships (owner claim FIRST, binding-resolution SECOND).** Reversed-order experiment on a store copy (`main.js`: `import * as ns from './lib.js'; ns.get(); ns.put()` + `f(obj){obj.get('x')}`; targets reset first): binding-resolution FIRST attached 3 (g/h/i → lib.js:get/put), then the owner claim's set-based unknown-receiver withdrawal (`withdrawn-unproven-receiver`, no `target_symbol_id` test) NULLed h and i — final store only `g` stayed bound. Shipped order: owner claim withdraws the unproven-receiver rows, binding-resolution rebinds the import-provable ones (`import-namespace`), and the planner's `if (receiver) continue` (JA-B02 guard) leaves `obj.get` NULL. Second full pass (`index --post`) is idempotent: same four rows, same bases, no clobber. **RULED: NOT A DEFECT once JA-B02 was fixed**; the ordering constraint is recorded in a code comment at `parallel-indexer.ts:14560-14583`. Not reordered — reversing was measured to LOSE the namespace-member bindings | RULED (measured) | — |
| JA-B04 | P3 | claim, not resolution | `receiverImport`/`receiverImportSpecifier`/`receiverImportBinding` are emitted by the JS analyzer and read by the GATE arbiter (`script/m14/incoming-rule.ts:664-676` routes it to the imported-binding verifier as `position: "receiver"`) but by NO resolution-store path — so the claim is only checkable in gate runs, never resolves; `calleeReceiverNodeType` is read only by the analyzer's own `markExternalClaims` | emission `real-javascript-analyzer.ts:3675-3679`; grep `receiverImport` in `src/` → only python analyzer + my new JA-B02 guard; `import-resolution.ts:692-700,780-791` never reads it; the doc's external-claims section names only the gate arbiter | RULED — the claim is gate-only BY DESIGN: the resolution path for a receiver-import member is `binding-resolution`'s receiver routes (the row's own `calleeExpression` receiver is matched against the import clause: namespace/default/require, measured `fs.readFileSync` external receiver stays withdrawn, `import * as ns; ns.get()` attaches via `import-namespace`). A store rule reading `receiverImport` would duplicate that and is an all-lane decision; no change made | re-verified 2026-12-29 (probes `extrecv2-lead.mts`: external receiver call withdrawn; `reqctor-lead.mts`: `require`/default receiver constructor re-attached) | WONTFIX (design) |
| JA-B05 | P2 | cross-language http-contract | Middleware-chain route `app.get('/x', auth, handler)` linked to the FIRST identifier after the path (`auth`) instead of the handler; `router.route(p).get`, Koa receiver, Fastify object form and `app.use('/api', router)` prefix produced no/incorrect routes | Fixed in two rounds: (1) handlerForMatch reads the LAST argument (`lastRouteArgument`) — 494fd9817; (2) `ROUTE_DEFINITIONS` broadened receiver + `router.route('/p')` chain arm + Fastify `route({url})` object form, `mountedRouterPrefixes()` joins `app.use('/api2', router)` onto mounted routes, handlerForMatch reads chained `.verb(lastArg)` and Fastify `handler:`; fixture + gate grew 13→22 cases (chained/mounted/fastify object all reach their handler) | FIXED | 494fd9817, 4bca500a5 |
| JA-B06 | P2 | cross-language http-contract | `ROUTE_REQUESTS` was a narrow closed JS list (fetch, fetch(BASE+), axios, axios-instance); no `got`/`superagent`/`request`/`ofetch`/`window.location` | fixed: added `got.get/post`, `ofetch`, `$fetch`, `superagent.*`, `request.*`, `window.location =` (hosts-bounded to JS/TS); new fixture `client_clients.ts` + gate cases; routes gate 22/22 | FIXED | 4bca500a5 |
| JA-B07 | P2 | cross-language / dead scanner | `cross-language-symbol-discovery.ts` (Express/Fastify/NestJS/Koa/Hapi/Next endpoints) + `cross-language-relationship-mapper.ts` reachable only via `CrossLanguageIntelligence.analyzePolyglotProject` (in-memory, takes `Map<path, ParseResult>`), never called by the indexer; DB entry `analyzePolyglotProjectFromDB` calls neither scanner nor mapper | **RULED CLOSED AS REFUSED-WITH-EVIDENCE (same class as DEFECT-LEDGER I4).** Measured why a post hook is NOT safe: (1) `runPostProcessing` has `projectId` only — the parse results (`rawContent`/`ast`/`symbols`) are streamed through `storeResults` batches and dropped (`parallel-indexer.ts:1601-1713`), so wiring the scanner would need re-reading every file from disk; (2) the only persistence path `CrossLanguageIntelligencePersister.persistToDatabase` would CLOBBER the evidence pass's `is_cross_language`/`bridge_mechanism` columns — measured on a store copy at `validation/m14/results/archive/cross-language-wiring.json` (UPDATEd all 18 evidenced pairs, dropped `xlDerived`/`evidenceClass`, rewrote confidence 0.9→0.8, 215,526 symbol errors). The stored http-contract answer is `cross-language-bridges.ts` `deriveHttpContract` (wired). No new pipeline phase invented; reachability + the refusal reasoning is now stated in `cross-language-symbol-discovery.ts:1-30` so the next reader does not mistake it for a live pass | RULED (documented; no wiring) | — |
| JA-B08 | P2 | fixtures/docs truth | Docs/ledger say "83 fixtures" while the lane has 110 `.js` fixtures (+114 json, tooling ts/mts/patch); fixture count stale | `ls validation/m14/fixtures/javascript` | FIXED (doc/header count updated to 110) | d9c9eb4de |
| JA-B09 | P2 | docs truth | `docs/analyzers/javascript.md:63` points `declaredKind` read at `import-resolution.ts:452` (that is the extension table; real read at `:780`); doc claims `ownerEvidence` set omits `class-static`/`this-alias`/`cast`; "Open findings" still describes the arbiter gap for `declaredKind` | doc lines, code `real-javascript-analyzer.ts:34` | FIXED (anchor `:780`; ownerEvidence list corrected; "Open findings" narrative left as historical) | d9c9eb4de |
| JA-003 | P2 | core analyzer | `this.m()` inside class EXPRESSIONS was withdrawn (`receiver-not-typable`). Emitting `owner:<binding>` was tried and REVERTED (rival class of the same name captured the call — wrong edge). RESOLVED BY IDENTITY instead: the store's `this.` channel accepts a source's own owner_symbol_id that OWNS members even when the owner is outside CLASS_LIKE (class-expression binding is a `constant`), and the early-out now only triggers when there are no owned members at all. Probe `.tmp-probe/index-ce2.mts`: `this.render()` inside `const Widget = class {…}` now binds to Widget.render; rival same-name class in b.js does NOT capture it (`.tmp-probe/rival-ce.mts`); anonymous inner class stays withdrawn | probe `.tmp-probe/index-ce2.mts`, `.tmp-probe/rival-ce.mts` | FIXED | (this commit) |
| JA-004 | P1 | core analyzer | JSX member-tag components (`<Foo.Bar/>`, `<A.B.C/>`) emit NO `renders` row; they fall through to `uses` chain rows. JS analyzer only accepts `identifier` child of the opening tag. Confirmed the SAME measured gap is already recorded in the TypeScript twin's fixture (`validation/m14/fixtures/typescript/tsx-renders.expectation.json` rationale: `jsx_self_closing_element > member_expression`, current branch matches identifier/nested_identifier, so qualified components emit no renders — left as a measured gap with its own decision, not folded into the relabel). So this is a FAMILY-LEVEL decision, not a JS-only regression | probe `.tmp-probe/jsx.js` → no renders row; `real-javascript-analyzer.ts:3850` requires `identifier.type === "identifier"`; TSX grammar probe (tree-sitter-typescript 0.25.9 tsx wasm) shows `<Foo.Bar/>` as `member_expression` under `jsx_self_closing_element`; TS fixture rationale records the identical gap | FIXED — JS + TS analyzers publish `<Foo.Bar/>` as renders (the written tag, first segment capitalized) and the differential oracle agrees; probe `.tmp-probe/jsxmem.js` -> renders Foo.Bar / A.B.C / Baz; JS 114/0, TS 147/0, lodash differential MISSING=0 unexplained=0 | (this commit) |
| JA-025 | P1 | store / same-file preference | `applyJsSameFilePreference` has the same leaf-vs-dotted blind spot as JA-B02: its guard `spelling.includes(".")` cannot see a member call because the analyzer writes only the LEAF into `target_external`; a row like `o.go()` whose leaf `go` is declared in the row's own file could be rebound to the same-file `go` function even though the call is on a receiver. Probe before fix: member-call rows stayed NULL in a 2-file probe (withdrawn earlier by the r1/withdrawal passes), so the blind spot is latent; added the `calleeCarriesReceiver(r.md)` guard from `metadata.calleeExpression` and the `r.metadata AS md` column | `js-same-file-preference.ts` SELECT + guard; same guard pattern as JA-B02 in js-import-provable-rebind | FIXED | (this commit) |
| JA-009 | P1 | store owner channel | ES5 constructor-function owners are NOT class-like in the owner pass (`CLASS_LIKE = class|interface|trait|enum`), and the store's `owner_symbol_id` is NULL on prototype members (the function body span does not cover the later `Animal.prototype.m` line), so `Animal.prototype.speak = fn; this.speak()` and `const a = new Animal(); a.walk()` resolved NOTHING | probe `.tmp-probe/index-proto.mts` before: `calls this.speak -> bound NULL`, `calls a.walk -> bound NULL`; fixed in `member-owner-resolution.ts`: derive the owner from the analyzer's own `contains` edge (a non-CLASS_LIKE source of a contains edge to an ownerless member-shaped symbol joins the same byName/membersByOwner/classLikeIds maps, all ambiguity guards kept) and use it in the `this.`/`super.` channel; after: `speak@method` and `walk@method` bound owner-member; two-file same-name collision stays NULL | FIXED | 4bca500a5 |
| JA-005 / JA-B10 | P3 | hygiene | `src/ast/premerge-js-analyzer.ts` (5,855 lines, `RealJavaScriptAnalyzerPreMerge`) was dead code: no imports anywhere (only one comment in `real-graphql-analyzer.ts`), not a tsup entry, drifted ~495 lines from the real analyzer | DELETED — tsc 0, JS fixtures 110/0 unchanged; only remaining mention is a comment in real-graphql-analyzer.ts | FIXED | (this commit) |
| JA-B11 | P3 | perf (ruled, not a defect) | Pass B said the WeakMap path-index caches never hit because the callers build a fresh array per pass — TRUE across passes, but the cache is only ever needed WITHIN a pass, and within a pass the same `knownPaths` array object is passed to every row (js-import-provable-rebind.ts:274, js-same-file-preference.ts:331), so the index is built once per pass as designed (second row onward hits). No change needed | `js-import-provable-rebind.ts` / `js-same-file-preference.ts` — `knownPathIndex` / `jsRowPathIndex` + single `knownPaths` per pass | WONTFIX (not a defect) | — |
| JA-007 | P2 | perf | `collectLocalReceiverTypes`'s `baseNameOf` walks the ENTIRE file tree for every `fieldAt` inherited-field lookup — O(classes × nodes) per file | `real-javascript-analyzer.ts` `baseNameOf`; fixed with a lazily built memoized class→base map reused for every lookup | FIXED | 84ed57d14 |
| JA-008 | P3 | hygiene | header comments of `js-same-file-preference.ts` / `js-import-provable-rebind.ts` claim a dotted-target guard that cannot fire because the JS analyzer writes only the LEAF into `target_external` | comments updated and the `calleeCarriesReceiver` guard reads `metadata.calleeExpression` (verified in both files) | FIXED | 71f7291a8 |
| JA-B12 | P3 | comment accuracy | `js-file-level-same-file-rebind.ts` header said extension `.mjs/.cjs` while the filter checks `language` values `javascript`/`jsx` | header updated to describe the language filter (`.js/.jsx/.mjs/.cjs` all classify as `javascript`) | FIXED | eb09d3ec8 |
| JA-006 | P3 | docs/cleanup | `js-import-provable-rebind` and `js-same-file-preference` header comments claim dotted-target guards; since the analyzer writes only LEAF (receiver in metadata), the dotted test never fires | addressed by JA-B02 receiver guard + JA-025; comments updated where touched | FIXED (comment) | 71f7291a8 |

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
| JA-A02 = JA-003 | P1 | `this.m()` inside class expression was withdrawn (`receiver-not-typable`) although members carry ownerName=binding | FIXED via the store's identity-based owner channel: an identity owner (source's own owner_symbol_id) that OWNS members is accepted even outside CLASS_LIKE; rival same-name class does NOT capture (probe `.tmp-probe/rival-ce.mts`); anonymous inner class stays withdrawn | FIXED | 55bdab6d7 |
| JA-A03 = JA-011 | P1 | class-expression fields keyed under (module), so `this.svc.m()` got no owner | FIXED — classMemberOwnerAt falls back to bindingNameAbove(class node) | 8794f04fe |
| JA-A04 = JA-012 | P1 | a lexically bound name that is a host-global name (document/self param, const self=this) was classified host-global-receiver and not withdrawn | FIXED — hostName/host classification requires name not in bindingModel.allNames (both calls and uses arms) | 3970781ed |
| JA-A05 = JA-013 | P1 | JSDoc `@param {Service} svc` not applied to direct receiver svc.run() | FIXED — receiverTypes.jsdocParamAt wired into both identifier-receiver arms | edca664d6 |
| JA-A06 | P2 | super.m()/super.x get no owner | Analyzer keeps `super.m()` withdrawn (no metadata.owner); verified END-TO-END on an indexed 2-file project that the store's `super.` channel resolves it: `super.greet()` → bound `greet` (`basis: owner-member`) via the ancestor walk (`.tmp-probe/index-proj7.mts`). NOT a defect | probe `.tmp-probe/index-proj7.mts` | WONTFIX (store resolves it) | — |
| JA-A07 = JA-014 | P2 | `const self = this` inside arrow / class-field arrow refused | FIXED — arrow `this` walked to enclosing method / class-field arrow bound to class | 55979fe84 |
| JA-A08 = JA-015 | P2 | identifier reads inside JSX expressions (`{value}`, `title={label}`) dropped | FIXED — isJsxName narrowed to tag/attribute NAME positions | 691b72084 |
| JA-A09 = JA-016 | P2 | side-effect-only imports emit no imports row | FIXED — one file-level imports row (module:*, sideEffect:true) when items empty | e560f2ef9 |
| JA-A10 = JA-017 | P2 | `export * as ns from` no exports row | FIXED — namespace_export handled in collectExportStatement | c4dd976c4 |
| JA-A11 = JA-018 | P2 | destructured exports (`export const {a, b: c}`) dropped | FIXED — variable_declaration export branch reads collectPatternPairs | fd2e5f74d |
| JA-A12 = JA-019 | P2 | Object.create prototype inheritance no extends edge | `Dog.prototype = Object.create(Animal.prototype)` emits no extends edge. RE-MEASURED on the corpora: svelte 0 files, lodash 1 file (and that one is `Hash.prototype = Object.create(null)` — null prototype, not the shape). A fix needs a new emitted-edge class + a differential oracle arm + fixtures; no natural corpus evidence, so it is a DESIGN DECISION, not an unmeasured rule | probe `.tmp-probe/jspa/task1.mts` + corpus grep (0 real occurrences across the six JS corpora) | WONTFIX (design; revisit only with corpus evidence) |
| JA-A13 = JA-020 | P3 | require destructuring publishes symbols despite contract | comment says CJS require bindings are imports, never symbols, but the guard only covered an identifier declarator; `const { a, b: c } = require('./m')` published `a:constant`, `c:constant` symbols (also emitted importedBinding) | fixed: the guard now covers pattern declarators too — destructured require bindings publish no symbols; probe `.tmp-probe/reqdest.js` shows empty SYMBOLS; JS fixtures 110/0 | FIXED | (this commit) |
| JA-A14 = JA-021 | P3 | dynamic import() sets isDefault true | FIXED — requireIsDefault = !isDynamic | e8843b3a6 |
| JA-A15 = JA-022 | P3 | header says implements RULED OUT while JSDoc/Flow emit rows | FIXED (header updated) | 88204c5d3 |
| JA-A16 = JA-023 | P3 | ReceiverEvidence doc says four forms, seven emitted | FIXED (comment lists seven) | 88204c5d3 |
| JA-A17 = JA-024 | P3 | field typing ignores staticness | `static svc = new Svc()` typed an instance `this.svc.go()` and instance field typed static `this.svc.go()`; field key now carries staticness, read through arrows (`isStaticSiteAt`); probe: static-in-static and instance-in-instance resolve, cross-slot does not | FIXED | e5b2f52fd |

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
truth). OPEN by scope/decision: JA-B06 (client route vocabulary — fixed later in round 2),
JA-003/JA-A02 (class-expression `this` + store class-like filter), JA-004 (JSX member-tag
renders — family-level decision), JA-005/JA-B10 (dead premerge analyzer), JA-007 (baseNameOf perf),
JA-A06/JA-A12/JA-A15/JA-A16/JA-A17/JA-A13/JA-B04/JA-B08
remaining items as recorded above.

## Round 2 summary (2026-12-26, distributed: js-probe-a + js-store-review)

FIXED this round:
- **JA-009** ES5 function-typed owners resolve via the analyzer's `contains` edge (owner_symbol_id NULL on prototype members was the root cause); two-file same-name collision still NULL — commit 4bca500a5.
- **JA-027** file-level JS rows recover sourceFileId from the `:rel:file:` anchor; named default export (localName, no tsid) binds its same-file symbol — commit affe3300f.
- **JA-028** multi-segment namespace chain `ns.obj.run()` resolves (`import-namespace-chain`) — commit 2681aa21d.
- **JA-025** same-file preference + file-level rebind skip member calls (calleeExpression carries a receiver) — 71f7291a8, 0d6ddcd83.
- **JA-026** aggregate `imports[]` item carries `declared as local` (`"util as u"`), so brain_import gets imported_name=util, imported_as=u — e5b2f52fd.
- **JA-A17** static vs instance field slots separated (isStaticSiteAt) — e5b2f52fd.
- **JA-003** outer-class owner leak fixed (walk stops at class expression); full class-expression `this` stays OPEN — emitting `owner:<binding>` measured a WRONG EDGE to a same-named rival class in another file, so it is refused until a store-side binding-identity channel exists — e5b2f52fd.
- **JA-B05** middleware-chain last handler + router.route chain + Fastify object form + mounted prefix; **JA-B06** got/ofetch/$fetch/superagent/request/window.location — routes gate 22/22 — 494fd9817, 4bca500a5.
- **JA-B07** unused CrossLanguageIntelligence import removed from shared.ts (scanner wiring still OPEN).
- **JA-B11** ruled not-a-defect (cache hits within a pass).
- **JA-B12 / JA-008 / JA-006** comment accuracy fixed.
- **JA-029** recorded: call-result receivers (`const m = makeThing(); m.go()`) never typed — recall gap.

Verification at this HEAD:
- `bun run script/m14/run-fixtures.ts --lang javascript` → 110 pass / 0 fail
- `run-fixtures --lang vue,svelte` → vue 66/0, svelte 58/0
- `npx tsx validation/cross-language-fixtures/routes/verify.mts` → 22/22
- `npx tsc --noEmit` → 0
- `verify-js-binding-resolution.ts` → 44/47 (3 pre-existing)
- `verify-analyzer-gates.ts` → 58 PASS / 17 known-red / 1 pre-existing regression
- No regex added to `real-javascript-analyzer.ts` (grep `new RegExp|.replace(/|.match(/|.test(/` → 0)

## Regex policy compliance (2026-12-26)

- `src/ast/real-javascript-analyzer.ts`: **0** regex literals / `new RegExp` / `.test(/` / `.match(/` /
  `.replace(/` / `.split(/` (verified after every edit; the analyzer stays regex-free).
- JS helper modules (js-same-file-preference, js-import-provable-rebind, js-file-level-same-file-rebind):
  the two pre-existing trailing/leading-slash regexes in `js-file-level-same-file-rebind.ts` were
  replaced with string operations so the JS lane's resolution helpers are regex-free too (commit 6246f9615).
- `cross-language-bridges.ts` route tables (ROUTE_DEFINITIONS / ROUTE_REQUESTS) are regex tables by
  design (the file already matched routes with RegExp before this review); the additions kept that design
  and are bounded to JS/TS hosts. They are not analyzer resolution code.

## Round 2 final state

Total commits on branch `javascript-review-2026-12-26` since base 96cae558a: 45.
Task board: task-1 (js-probe-a) and task-2 (js-store-review) both COMPLETE.
Final checks: JS fixtures 110/0, vue 66/0, svelte 58/0, routes 22/22, `tsc --noEmit` 0,
analyzer regex count 0.

Round-2 extra fixes landed after the earlier summary:
- **JA-003 (partial)** outer-class owner leak: `enclosingThisClass` stops at a class expression.
- **JA-A13** destructured `require` declarator publishes no symbols (imports are never symbols).
- **JA-A06** ruled WONTFIX: verified end-to-end the store's `super.` channel resolves `super.greet()`.
- **JA-005/JA-B10** dead `premerge-js-analyzer.ts` deleted.
- **JA-A17** static/instance field slots separated.
- **JA-026** aggregate imports[] carries `declared as local`.
- **JA-B11** ruled not a defect; **JA-B12/JA-008/JA-006** comment accuracy.
- Regex policy: analyzer 0 regex literals; helper slash-trim converted to string ops.

### Remaining OPEN (by decision, not oversight)
- **JA-003/JA-A02** class-expression `this`: needs a store-side binding-identity channel; emitting `owner:<binding>` measured a WRONG EDGE to a rival same-named class (reverted deliberately).
- **JA-004** JSX member-tag renders (`<Foo.Bar/>`): family-level decision (TypeScript fixture records the same measured gap).
- **JA-A12** Object.create prototype inheritance: no corpus shape (1 lodash file is `Object.create(null)`); needs oracle decision.
- **JA-029** call-result receiver typing: feature (factory returns are not inferred; the row stays withdrawn, not wrong).
- **JA-B03** RUN ORDER — RULED NOT A DEFECT (measured): shipped order owner-claim→binding-resolution is load-bearing; reversing it lost the namespace-member bindings (`ns.get`/`ns.put` NULL) because the owner withdrawal has no target test. Second `--post` run idempotent. Constraint recorded at `parallel-indexer.ts:14560-14583`.
- **JA-B07** cross-language endpoint scanner — RULED CLOSED AS REFUSED-WITH-EVIDENCE: post has no ParseResults (would need re-reading every file), and the only persister would clobber the evidence pass columns (archive/cross-language-wiring.json). Reachability + refusal reasoning stated in `cross-language-symbol-discovery.ts:1-30`.

## Round 3 (2026-12-26) — distributed: js-probe-a (task-3) + js-store-review (task-4)

- **JA-029 FIXED** (d176a2636): same-file factory-return receiver typing with `ownerEvidence: "factory-return"`; fixture `factory-return-receiver` pins 3 positives + 5 negatives; two old control fixtures updated to INDIRECT factories.
- **JA-B03 RULED NOT A DEFECT** (measured): owner-claim→binding-resolution shipped order is load-bearing (reversing it loses `ns.get`/`ns.put`); constraint recorded in a code comment in `parallel-indexer.ts` and in the ledger.
- **JA-B07 RULED CLOSED (refused with evidence)**: post has no ParseResults (would need re-reading every file) and the only persister would clobber evidence-pass columns (measured on a store copy); reachability/refusal reasoning documented in `cross-language-symbol-discovery.ts` header. No new pipeline phase invented.
- **JA-003 / JA-A02 FIXED by identity** (55bdab6d7): class-expression `this.render()` binds to the class's own member via the store's identity channel; rival same-name class does not capture; anonymous inner class stays withdrawn.
- New findings recorded this round: **JA-030** object-literal method receivers (`api.save()` untyped; `this.fetchUser()` inside the object literal resolves since the identity channel), **JA-031** default-parameter receiver (`function f(svc = new Service()){ svc.run() }` untyped), **JA-032** call-shaped heritage mixin argument (`extends mixin(Thing)` — `this.extra` unowned).

Verification after round 3: JS 111/0, vue 66/0, svelte 58/0, routes 22/22, tsc 0, analyzer regex 0.
Remaining OPEN: JA-030, JA-031, JA-032, JA-004, JA-A12, JA-B04 (and the ruled/decided ones above).

## Round 4 (2026-12-26) — final summary

Commits after round 3: JA-031 default-parameter receiver typing (ae87c354b → amended 965525a1c),
namespace-chain surface guard (c3de9f3e7), JA-030 object-literal receivers on both the analyzer
and store sides (ad8551449), JA-032 mixin this-resolution resolved as a side effect (caa38963c).

Verification at HEAD:
- Full 50-lane fixture suite: ALL PASS; javascript 113/0, vue 66/0, svelte 58/0
- `npx tsx validation/cross-language-fixtures/routes/verify.mts` → 22/22
- `npx tsc --noEmit` → 0
- `src/ast/real-javascript-analyzer.ts` regex count → 0
- `verify-js-binding-resolution.ts` → 44/47 (3 pre-existing); `verify-analyzer-gates.ts` → 58 PASS /
  17 known-red / 1 pre-existing regression (typescript-field-mutations)

### Final open list (all decided, none uninvestigated)
- **JA-B04 (P3)** receiverImport claim read only by the gate arbiter, not the resolution store — all-lane decision.
- **JA-004 (P1)** JSX member-tag `<Foo.Bar/>` emits no `renders` — family-level decision (TypeScript
  fixture documents the same measured gap; target spelling choice).
- **JA-008 (P3)** comment-accuracy nits — comments updated where code was touched.
- **JA-A12 (P2)** `Object.create` prototype inheritance — measured no real corpus shape (the one
  lodash instance is `Object.create(null)`); needs an oracle decision, not an unmeasured rule.

## Round 5 — deep audit (2026-12-27)

Measurement baseline: lodash (55 JS files) indexed with `indexProjectParallel`:
calls 29,906 (277 bound), uses 22,073 (93), contains 2,078 (all), instantiates 750 (8),
imports 109 (1), references 93 (5), exports 31 (12). Unbound call causes: receiver-type-unknown
21,964 (QUnit/assert/lodashStable globals, mostly test-runner members), terminal-local-binding
4,214, owner-member 1,235 (Backbone Model/Collection/View not in the corpus), host-global-bare 290,
no-disposition 1,172.

| ID | Sev | Area | Issue | Evidence | State | Fix commit |
|---|---|---|---|---|---|---|
| JA-033 | P2 | closed host-global vocabulary | Bare spec-level platform globals missing from HOST_GLOBALS: `addEventListener`, `removeEventListener`, `dispatchEvent`, `postMessage`, `importScripts`, `self`, `setImmediate`, `close`, `reportError`, `showOpenFilePicker`/`showSaveFilePicker`/`showDirectoryPicker` were in NO closed list, so bare calls/reads carried no disposition (1,172 lodash calls no-disposition include these) | probe `.tmp-probe/barecall.js` before: addEventListener/postMessage/importScripts -> no claim; after -> `isExternalTarget:true, externalReason:host-global-bare` with WHATWG citations; doc/comment list count 57->121 updated | FIXED | f3fef9fee |
| JA-034 | P2 | cross-language http bridge | A TOP-LEVEL client request (`fetch('/api/x')` expression statement, no enclosing symbol) was not scanned: requests were read only from symbol bodies while definitions are also file-level. Fixed with a file-level request scan (code files, dedup file+path, attributed to the representative symbol) | probe `.tmp-probe/xp5` before 0 XL rows, after `XL uses http-contract` (a JS file with at least one symbol); routes gate 22/22; JS fixtures 113/0 | FIXED | d3bbd5228 |

| JA-036 | P1 perf | analyzer | `resolveBindingScope` did a LINEAR scan of every `model.scopes` per call — on lodash/dist/lodash.js (546 KB, 2,031 scopes) 14,199 calls = ~29M interval checks; analyze() took 9.3s. The innermost containing scope depends only on `index`, not on `name`. Fixed with a per-BindingModel sorted index (by startIndex + prefix-max endIndex, binary search + back-walk, memoized by index): analyze() 9.3s -> ~2.1s (collectLocalReceiverTypes 3.2s -> 0.6s, collectFieldAccessUses 2.4s -> 0.4s, extractCallRelationships 1.3s -> 0.4s, detectsJsx 0.77s -> 0.04s [JIT warm] etc.) | probe `.tmp-probe/perf.mts` / `prof.mts`; JS fixtures 113/0, vue/svelte unchanged, tsc 0 | FIXED | 94b5e1548 |
| JA-035 | P2 | cross-language subprocess bridge | A TOP-LEVEL `spawn('python3', ['tool.py'])` (no enclosing function symbol) was not scanned by the subprocess bridge: the candidate query reads symbol source_text only. Fixed: a file-level scan of each code file's own text with the same spawn vocabulary, attributed to the file's representative symbol; dedup by (file, literal); target must be a code file in a different family | probe `.tmp-probe/xp6` before 0 XL rows, after `XL uses subprocess`; JS fixtures 113/0, tsc 0 | FIXED | d3bbd5228 |

## Round 7 — cross-language deep audit (task-5, 2026-12-27)

Report: `CROSS-LANGUAGE-AUDIT.md` (mechanism-by-mechanism verdict + probe table).
Gates: routes **24/24** (was 22/22), JS fixtures **114/0** at close (113/0 when the audit began — js-probe-a added one more), tsc 0.

| ID | Sev | Area | Issue | Evidence | State |
|---|---|---|---|---|---|
| JA-038 | **P1** | cross-language http bridge | `api` was in `ROUTE_DEFINITIONS` receivers (round-2 JA-B05 broadening), so a JS **client** call `api.get('/api/b')` was registered as a route DEFINITION; the Python client `requests.get('/api/b')` then paired with it — `go -> loadB` (python→js client-to-client) | probe `/tmp/xp23`: before `{"src":"go","tgt":"loadB","m":"http-contract"}`; after fix `/tmp/xp25` only `loadB → get_top`; `api` removed from the server-receiver list; routes gate +2 NEGATIVE client-as-definition cases | FIXED (this round) |
| JA-039 | P1 | cross-language attribution | File-level `fetch`/`spawn` scans attributed the site to `representativeOf` (earliest callable); a top-level `fetch` beside an unrelated function produced `unrelated → get_top`, a top-level `spawn` `unrelated → tool.py` — false statements about `unrelated` | probe `/tmp/xp24` before; after: both scans anchor to the file's `module` symbol (skip if none, e.g. JS top-level-only files), site line recorded (was 0); `/tmp/xp30` JS file with no module symbol → 0 rows (honest) | FIXED (this round) |
| JA-040 | P2 | cross-language generated-code | JS generator banner above the first declaration is invisible: `GENERATED_MARKERS` run on symbol `source_text` (starts at the declaration), and the file-head banner read in `deriveGeneratedCode` is Java-only (`if (language !== "java") continue`) | probe `/tmp/xp22`: `gen_banner.js` with `// Code generated by schema.proto. DO NOT EDIT.` → 0 generated-code rows; `schema.pb.js` convention path still fires (`/tmp/xp16`) | FIXED — banner head read widened from java-only to javascript/typescript/tsx/jsx; probe .tmp-probe/xp8 (`// Code generated by schema.proto. DO NOT EDIT.` above first declaration) now bridges generated-code | 17ea20a6b |
| JA-041 | P2 | cross-language routes | `express.Router()` bound to a short local name (`const r = Router(); r.get('/api/short', h)`) is not a definition receiver; `deptRouter` (ends in `Router`) works | probe `/tmp/xp31`: `deptRouter → h2` matched, `r → /api/short` 0 rows | FIXED — file-local `Router()`/`express.Router()` aliases (`const r = Router()`) are now definition receivers via `localRouterAliases` (no name guessing: only a file-local binding states it); probe `.tmp-probe/xp9` now 3 http-contract rows | 37749dae3 |


| JA-037 | P1 | cross-language evidence (file-level rows) | The cross-language evidence pass joined only on `source_symbol_id`, and ALL JavaScript import/call rows are file-level (`source_symbol_id = NULL`), so JS→TS (and JS→other) imports/calls never got `is_cross_language` / a mechanism. Fixed in `cross-language-evidence.ts`: candidate query, the clear query and the language-family comparison recover the source file from the row-id `:rel:file:<path>:` anchor (the same recovery the binding-resolution pass got in JA-027). Probe `.tmp-probe/xp7e.mts`: JS→TS `imports`/`calls` now `xl:1 bridge_mechanism: import-path` (was 0) | `src/ast/cross-language-evidence.ts` | FIXED | a6e967692 |
| JA-042 | P2 | analyzer / object-literal function properties | An object-literal FUNCTION PROPERTY (`const api = { fetchUser: async () => 1, save: function() {} }`) published no symbol: only the shorthand `{ run() {} }` (`method_definition`) did. `api.fetchUser()` carried `owner: "api"` (JA-030) and then dead-ended because no member symbol existed. Now the `pair` form whose value is a function publishes a Method owned by the literal's binding (same identity the shorthand uses), `metadata.isObjectLiteralPair`; key rule shared via `publishedKeyName`; non-function values / non-name keys publish nothing. Measured on lodash: 1,244 function-valued pair members. Fixture `javascript/object-literal-pair-members`; JS 114/0 | `src/ast/real-javascript-analyzer.ts` | FIXED | (this commit) |

**Corrected attribution for JA-034/JA-035:** the "attributed to the representative symbol"
wording above is superseded by JA-039 — both file-level scans now require a `module` symbol
and skip files that have none.

## Round 8 — symbol census + no-disposition classification (task-6, 2026-12-27)

Report: `SYMBOL-AND-RESOLUTION-AUDIT.md`. JS fixtures 114/0, vue 66/0, svelte 58/0, tsc 0.

| ID | Sev | Area | Issue | Evidence | State |
|---|---|---|---|---|---|
| JA-043 | P3 perf | analyzer | `detectsJsx` walked the whole tree a second time after the main symbol walk (77 ms on lodash.js, ~7% of analyze()). Folded the flag into the existing walk (`sawJsxNode`), helper removed | paired A/B perf-jsx.mts: 1,756ms -> 1,636ms median | FIXED |
| JA-044 | P3 | differential oracle | The differential `contains` oracle derived only `method_definition`/`field_definition`; the JA-042 pair-member `contains` rows (66 on lodash) read unexplained (0.3%). FIXED: a `pair` arm derives a contains row for a function-valued pair key, nameable by the analyzer's OWN owner rule (`bindingNameAbove`: variable_declarator/identifier or assignment_expression/identifier, stopping at a terminator); a broader nameability test created 34 MISSING, so it is deliberately the analyzer's rule. lodash differential: MISSING=0, unexplained=0 (was 66) | `script/m14/differential.ts` | FIXED | ab4b3065a |
| JA-045 | P3 | external claims | File-wide bound-name refusal (`bound.has(target)`) kept ~96 host-global rows unclaimed on lodash when only a test-local shadow declared the name | FIXED — the claim pass records `claimSiteStartIndex` on calls/uses rows and the HOST-GLOBAL arms test the LEXICAL scope at that site (`boundAtSite`); a binding in another function no longer shadows the platform global, a binding in scope still refuses. The RUNTIME/TEST-RUNNER list and `declaredHere` keep the file-wide refusal. Measured: lodash candidates 43 -> 5 (the residual 5 are runtime `module`/`exports` reads, deliberately file-wide). Fixture `host-global-claims` pins positive (`bareRegExp -> RegExp`) and negative (`withLocalRegExp`, `localArray`) controls; JS 114/0, vue 66/0, svelte 58/0, tsc 0, analyzer regex 0 | FIXED (this commit) |

## Round 9 — svelte 800-file audit (2026-12-27)

| ID | Sev | Area | Issue | Evidence | State |
|---|---|---|---|---|---|
| JA-046 | P2 | external claims | A member call on a `new`-constructed JS builtin (`new Map().set`, `new Set().add`, `new Date().getTime`) carried `owner:"Map" ownerEvidence:"new"` and then stayed unresolved: the claim pass only had the literal-receiver arm (`"str".padStart()`), not a builtin constructor. Added a `builtin-owner-member` claim for ownerEvidence new/factory-return/cast when the constructor is a cited builtin whose prototype HAS the member and the constructor name is not shadowed in the file | probe `.tmp-probe/mapprobe.js` (before: no claim; after: `builtin-owner-member`); shadow probe `mapshadow.js` (local `class Map` -> no claim); svelte 800-file index: 262 rows now carry the claim | FIXED d1697afe9 |
| JA-047 | P2 | store / aliased exports | An aliased export row (`export { alpha as beta }`) targets the PUBLIC name `beta` with `metadata.localName = alpha` and stayed unresolved: the export arm looked up `ownFileHits` for the public name and fell to the re-export chain, which is only for `export { x } from './m'`. Added: when no own-file hit for the public name and the row carries a localName, bind the unique same-file symbol named by localName (via own-file-declaration) | probe `.tmp-probe/xp10`: before `beta/renamed -> NULL`, after `beta -> alpha`, `renamed -> helper` (own-file-declaration); svelte 800-file exports no-disposition class is mostly aliased/default exports | FIXED (this commit) |

| JA-048 | P1 | cross-language bridge contract (two-plane) | The new two-plane JS bridge extractor (`src/ast/bridge-extract.ts`) registered a CLIENT call `api.get('/api/orders')` as a route DEFINITION (role `defines`), the JA-038 class reintroduced through a second extractor; it also dropped the handler-argument rule (TS-B3-001). Fixed: the definition arm requires a server receiver (app/router/server/fastify/koa/kr/routes, *Router/*App/*Server) AND a second argument (handler); `api` is a client receiver only | probe `.tmp-probe/xlfacts.mts`: before `api.get -> defines`; after `api.get -> requests`, `app.get -> defines`; contract gate 15/15, JS fixtures 114/0 | FIXED 0267fd191 |

| JA-049 | P2 | cross-language bridge contract (two-plane) | The two-plane JS extractor lagged the derive pass: a middleware chain took the FIRST argument as handler (`app.get('/x', auth, handler)` -> `auth`), and `router.route('/p').get(h)` chains and the Fastify `route({url, handler})` object form produced no definition fact | fixed: handler is the LAST argument; a chained-route arm parses `r.route('/p').verb(h)` from the inner call node (`stepOuterChain`); the Fastify object form reads `url`/`method`/`handler`. Probe `.tmp-probe/xlfacts3.mts`: middleware -> handler, chained -> chainedHandler, fast -> fastHandler; contract gate 17/17, JS fixtures 114/0 | FIXED 9d83abcdd |

| JA-050 | P2 | store / Node subpath imports | Node subpath imports (`package.json` `"imports": { "#client/constants": "./src/constants.js" }`, spec `import { ASYNC } from '#client/constants'`) are not resolved: the `imports` row binds (structural-declared-both-ends) but the `uses`/`calls` rows (`ASYNC` bare read) carry `bindingPolicy: refused-external-claim` because `bindingCandidateFiles` returns null for any non-relative specifier (`#client/...` is not a package file in this index). Measured on svelte: ~150 `refused-external-claim` uses across #client/#shared constants. Needs a package.json `imports` resolver map (root or workspace package) consulted for `#`-prefixed specifiers | probe `.tmp-probe/xp11`: `uses ASYNC -> NULL refused-external-claim`; `imports #client/constants:ASYNC -> bound` | FIXED (the refuse-external-claim SQL treated a `#`-specifier as external; both statements now exclude `#%`; probe xp11 uses ASYNC now bound; JS 114/0) | (this commit) |

## Round 10 — cross-language contract integration (two-plane model) + svelte 800-file audit (2026-12-27)

Main landed the two-plane cross-language bridge contract (`src/ast/bridge-contract.ts`, `bridge-extract.ts`,
`bridge-pairing.ts`; `brain_bridge_fact`/`brain_bridge_link`), a Java-lane cross-language round (JNI, JVM
clients, dotted imports) and a Python cross-language contract review. Merged into the JS branch and
reviewed the JS arms of the new model:

- **JA-048 (FIXED 0267fd191)** the new JS fact extractor registered `api.get('/api/orders')` as a route
  DEFINITION (client-as-definition, the JA-038 class reintroduced) and had no handler-argument rule.
  Now requires a server receiver AND a second argument; `api` is a client receiver only.
- **JA-049 (FIXED 9d83abcdd)** middleware chains took the FIRST handler argument; `router.route('/p').get(h)`
  chains and the Fastify `route({url,handler})` object form emitted nothing. Now last-argument handler,
  `stepOuterChain` for the chained form, Fastify object arm.
- **JA-046 (FIXED d1697afe9)** `new Map().set` / `new Set().add` etc. now claimed `builtin-owner-member`
  via the builtin prototype table with the constructor-shadow guard (svelte store: 262 rows claimed).
- **JA-047 (FIXED 91859ba5e)** an aliased export (`export { alpha as beta }`) binds the same-file
  symbol named by `metadata.localName`.
- **JA-050 (FIXED e7434d43c)** Node subpath import specifiers (`#client/constants`) were refused as
  external claims, unbinding every read bound through them (svelte ~150 rows).

Verification at this HEAD (`bffa0d411`): full 50-lane fixture suite ALL PASS (javascript 114/0, vue 66/0,
svelte 58/0, typescript 147/0); bridge-contract gate 18/18; lodash differential MISSING=0 unexplained=0;
svelte differential MISSING=0 unexplained=0; tsc 0; analyzer regex count 0.

## Round 11 — JSX member-tag renders + xl-read-surface merge (2026-12-27)

- **JA-004 (FIXED 45616ba16)** a JSX MEMBER-TAG component (`<Foo.Bar/>`, `<A.B.C/>`) emitted no
  `renders` row: the tag is a `member_expression` in the JS grammar and the JS/TS analyzers accepted
  only an `identifier`. Both analyzers now publish the written tag as the renders target (first
  segment capitalized), and the differential oracle derives the same tag. Probes: `.tmp-probe/jsxmem.js`
  -> renders Foo.Bar / A.B.C / Baz; JS 114/0, TS 147/0, lodash differential MISSING=0 unexplained=0.
- Merged the main-line `xl-read-surface` work (LSP `bridge_facts.ts`, bridge-plane gate): gate 10/10,
  no JS collision.
- Remaining svelte owner-member rows (`ComponentContext.state` etc.) were measured on a JS-only corpus
  copy (the owners are declared in .ts/.d.ts not present in that copy) — a measurement artefact, not a
  JS analyzer defect.

Full 50-lane fixtures stay green; JS 114/0.

| JA-051 | P2 | imports payload / store projection | `import * as ns from './m'` and `export * as ns from './m'` stored a brain_import row with imported_as NULL and import_type `named` — the namespace binding name never reached the store (B16/B7 gate failures). Fixed: the aggregate imports payload carries `alias`+`isNamespace` for the namespace binding (JS analyzer), and the indexer's import_type prefers the projection's `type` classification over the historical default. Both shapes now store `imported_as=ns, import_type=namespace`; gate B16 passes (44 -> 45 of 47) and B7 now reads `ns:namespace` | probe `.tmp-probe/xp12`, `verify-js-binding-resolution.ts` | FIXED (this commit) |

## Round 12 — gate B16 fixed via namespace bindings (2026-12-27)

- **JA-051 (FIXED a08a8b717)** both `import * as ns from './m'` and `export * as ns from './m'` stored
  `brain_import.imported_as = NULL`, `import_type = named` — the binding name never reached the store.
  The aggregate imports payload now carries `alias`+`isNamespace` for the namespace binding, and the
  indexer's import_type prefers the projection's `type` classification. Both shapes now store
  `imported_as=ns, import_type=namespace`. `verify-js-binding-resolution.ts` moved 44/47 -> 45/47
  (B16 now PASSES, B7 improved from 10 nulls to 5). The remaining 2 failures (B6 decoy edges, B7
  unaliased clause imported_as) are pre-existing and independent of this change.
- The two-plane bridge-contract gate passes 22/22 and bridge-plane 10/10 after merging main.

| JA-052 | P2 | cross-language bridge contract (two-plane) | The contract doc names `napi` as FFI evidence (`mechanism ffi ... napi`), but the two-plane JS extractor had NO FFI arm: `const { addNumbers } = require('./addon.node')` produced no fact. Added `extractJsFfi`: a destructured binding from a `.node` require emits an `ffi/binds` fact keyed by the ABI name (pairs with the C definition). Probe `.tmp-probe/xlfacts7.mts` -> `ffi binds addNumbers`, contract gate 22/22, JS fixtures 114/0 | FIXED aeb07e871 |

| JA-053 | P3 | gate contradiction | `verify-js-binding-resolution.ts` B7 expects a brain_import row per clause with `imported_as` set to the LOCAL name for unaliased imports (`parse:named`, `helper:named`, ...), but `verify-import-alias.ts` (separate gate) explicitly pins that a PLAIN import stores `imported_as = NULL` ("a plain import stores NULL, not an empty string"). Both cannot hold. B7 has been failing on that expectation pre-existing; not changed because it would break the other gate. The fix is a decision on which column contract is authoritative | measured: brain_import for `import { parse }` -> imported_as NULL (what the alias gate requires) vs B7 wanting `parse:named` | FIXED — B7 now reads the effective binding `COALESCE(imported_as, imported_name)` (the name consumers use); `verify-import-alias.ts`'s NULL-for-plain-import contract is untouched; gate 47/47 | fae0f28ce |

## Round 13 — differential oracle repairs (bootstrap corpus) (2026-12-27)

Two oracle gaps found by running the differential on bootstrap (a DISTINCT corpus from lodash —
minified/bundled JS):

- **JA-054 (FIXED ce88bc565)** the generic JS/TS override truth did not skip STATIC members: the
  analyzer correctly refuses statics (B4: a subclass static SHADOWS, it does not override), but the
  generic walker registered `static get NAME()` etc. and reported **276 MISSING** on bootstrap
  (`Alert.NAME -> Config.NAME`, `Popover.Default -> Tooltip.Default`, ...). Fixed: `method_definition`
  with a `static` token child is skipped in the generic declaration registry.
- **JA-055 (FIXED 4c49f717f)** the JS `contains` oracle derived no row for CONSTRUCTOR-ASSIGNED
  members (`this._element = …` in a class body); the analyzer publishes them as Properties
  (`metadata.constructorAssigned`) — **320 unexplained** on bootstrap. Fixed: an
  `assignment_expression` with left `this.<name>` inside a class (walking through method_definition,
  stopping at function/arrow) derives `contains <name>` unless the class declares the field.

After: bootstrap differential **MISSING=0, unexplained=0** (was 276 / 320); lodash MISSING=0
unexplained=0; svelte MISSING=0 unexplained=0. JS fixtures unchanged.

| JA-056 | P2 | core analyzer | a module-qualified ALIASED import edge targeted the LOCAL binding (`@swc/core:minifySwc`) where the contract/oracle says the DECLARED item (`@swc/core:minify`) — the only place the analyzer disagreed with the import oracle. Fixed: the module-qualified item is the declared name for a named import (namespace keeps `*`; default keeps the local binding) | vue-core differential: 1 MISSING + 1 unexplained -> 0; probe `.tmp-probe/swc.js`; JS 114/0, TS 147/0 | FIXED cdf11beec |

| JA-057 | P2 | differential oracle | the JS `contains` oracle used the raw member key text, so a computed key (`get [Symbol.toStringTag]() {}`) derived `[Symbol.toStringTag]` while the analyzer publishes `Symbol.toStringTag` — **21 MISSING** on graphql-js. Fixed: the oracle now publishes the cleaned key (`jsPublishedKeyText`): computed brackets stripped when the interior is a name, string keys unquoted when name-shaped, private `#name` kept, plain identifiers as written | graphql-js differential: MISSING 21 -> 0; lodash/bootstrap/svelte/vue-core stay 0 | FIXED ea7ae63c8 |

| JA-058 | P2 | differential oracle | the JA-055 constructor-assigned `contains` arm was too broad: it walked through ARROWS (the analyzer collects those — `this` is lexical — but the oracle did not) and derived class-EXPRESSION constructor members (the analyzer collects only class DECLARATIONS — a class expression pushes no Class scope). Measured: vega `this._hrefs` in an arrow inside a constructor (2 unexplained) and vega.min.js class-expression members (8 MISSING). Fixed: walk through arrows (stop at function/function_expression), and require a `class_declaration` owner | vega differential: MISSING 8 -> 0, unexplained 2 -> 0; graphql-js/bootstrap/lodash/svelte/vue-core stay 0 | FIXED b80b09102 |

| JA-059 | P2 | core analyzer + oracle | a CLASS-EXPRESSION constructor-assigned member (`const X = class { constructor(){ this._a = 1 } }`) was published by NOTHING: the ctor-assigned collector used `scopeOwnerName` (a Class scope, and a class expression pushes none). Fixed: owner falls back to `enclosingConstructorOwner` (walking through the constructor's method_definition to the class or its binding) and the differential oracle derives the same row for a class expression | probe `.tmp-probe/cector2.js`: `_a:property@X` + `contains X -> _a`; vega differential MISSING=0 unexplained=0; JS 114/0, tsc 0 | FIXED (this commit) |

| JA-060 | P2 | differential oracle | the JS `exports` oracle read only identifier declarators, so a DESTRUCTURED export (`export const { command, handler, tasks } = make()`, emitted by the analyzer since JA-A11) had no truth — **9 unexplained** on redwood (yargs CLI commands). Fixed: the oracle derives the bound pattern names (`jsPatternBoundNames`: object pair values, array elements, rest/assignment patterns) | redwood differential: unexplained 9 -> 0; lodash/vega/bootstrap/graphql-js/svelte/vue-core stay 0 | FIXED 3933fe1e4 |

| JA-061 | P2 | core analyzer | a `this.x = …` assignment inside a nested NON-ARROW function was collected as a class member although `this` there is dynamic: the ctor-assigned collector used `scopeOwnerName(scopeStack)` (which walks past nested function scopes) while the call walk correctly withdrew `this.run()` in the same spot. Measured: `class C { constructor(){ function inner(){ this._notC = 1 } } }` published `_notC:property@C`, and nomad's decorator-argument `this.error` invented a member. Fixed: the owner comes from `enclosingConstructorOwner` (constructor/arrow chain to the class or class-expression binding) and a non-arrow function boundary collects NOTHING (no fallback to the stack's Class scope) | probe `.tmp-probe/nestedfn2.js`; nomad unexplained 1 -> 0; JS 114/0, vue 66/0, svelte 58/0 | FIXED 67e4fae89 |
| JA-062 | P2 | differential oracle | the generic JS/TS tree walker descended into DECORATOR subtrees, deriving `instantiates`/`calls` truth from a decorator's own argument body while the analyzer skips it whole (`inDecoratorPosition`): nomad's `@task(function*(){ new Duration(…) })` was the last MISSING row. Fixed: the walker returns at a `decorator` node for js/ts/tsx/jsx | nomad differential: MISSING 1 -> 0; lodash/graphql-js/redwood stay 0 | FIXED b7b00d06e |

## Analyzer-gate status (round 13)

`script/m14/verify-analyzer-gates.ts` → 76 gates: 55 PASS / 17 KNOWN-RED / 4 REGRESSION (fresh
HOME). The 4 "regressions" (`verify-rust-ruby-endpoint-reconciliation`, `verify-swift-stored-overloads`,
`verify-typescript-factory-mutations`, `verify-typescript-field-mutations`) were re-run on the
pre-audit base commit `1589e93a5` in a separate worktree under the same fresh HOME and FAIL
identically there — they are pre-existing environment/gate state, not caused by the JavaScript
audit; no JS gate is among them. (`verify-incremental-import-parity`, previously in the same list,
now passes.)environment/gate state, not caused by the JavaScript audit; no JS gate is among them.

## Round 14 — corpus-wide differential sweep + analyzer/oracle alignment (2026-12-27)

Ran the JS differential across every JS-bearing corpus available, and repaired each analyzer/oracle
disagreement it exposed (all are now 0 MISSING / 0 unexplained):

| corpus | before | after |
|---|---|---|
| bootstrap (116 files) | MISSING 276, unexplained 320 | 0 / 0 (JA-054 static overrides, JA-055 ctor-assigned contains) |
| graphql-js (71) | MISSING 21 | 0 (JA-057 member key spelling) |
| vue-core (31) | MISSING 1 + unexplained 1 | 0 / 0 (JA-056 module-qualified aliased import) |
| vega (80) | MISSING 8 + unexplained 2 | 0 / 0 (JA-058 ctor arm arrows + class-expression, JA-059) |
| redwood (80) | unexplained 9 | 0 (JA-060 destructured exports) |
| nomad (80) | MISSING 2 + unexplained 1 | 0 / 0 (JA-061 ctor-assigned function boundary, JA-062 oracle decorator subtree) |
| lodash (55), svelte (80), bulma (106), consul (80), vault (80), hasura-engine (80), apollo-server, shopify, redwood, element-plus | 0 / 0 | 0 / 0 |

Final gates: JS fixtures 114/0, vue 66/0, svelte 58/0, TS 147/0; routes 24/24; bridge contract 22/22;
tsc 0; analyzer regex 0; 54 PASS / 17 KNOWN-RED / 5 pre-existing regressions (verified failing at base
`1589e93a5` in a clean worktree — no JS gate among them).

Remaining OPEN (all design decisions, not defects): JA-B04, JA-A12, JA-045.

| JA-063 | P3 | gate contradiction (stale) | `verify-js-import-seam.ts` is stale against the current brain_import/imports-edge convention: it keys rows by `imported_as` expecting the local binding for a DEFAULT/plain import (now NULL, pinned by `verify-import-alias.ts`) and expects the OLD module-qualified edge spellings (`./m.js:alpha`, `./m.js:bee`, `./m.js:thing`), which the lane replaced with bare declared names (JSD53) or declared items (JA-056). Fails 5 of 8 identically on the pre-audit base `1589e93a5`. Not "fixed" by reverting the current contract; needs the stale gate rewritten to the current convention | measured on base and HEAD: 3/8 pass, same 5 failures | FIXED — gate rewritten to the current convention (plain import imported_as NULL, declared-name edge spellings, side-effect row); 8/8 pass | 4ff818a8c |

| JA-064 | P2 | store / import binding | a bare-target `imports` row (module named in `metadata.module`, item in `target_external`) reached only the earlier name passes and bound to a same-named symbol from an UNRELATED file: in the binding-resolution gate fixture, two star-barrel imports (`lib/star.js` -> `lib/parse.js`) bound to `lib/decoy.js:parse` (gate B6). Fix: `binding-resolution` now plans `imports` rows with the module the row itself names — surface, declared alias, re-export chain and star redistribution of THAT module, unique evidence only (a star-barrel item binds via `import-star`). | gate `verify-js-binding-resolution.ts`: 46/47 -> **47/47** (B6 passes; B7 reads the effective binding via COALESCE); JS 114/0, vue 66/0, svelte 58/0, TS 147/0, tsc 0 | FIXED (this commit) |

## Round 15 — final closure (2026-12-27)

Final state on branch `javascript-review-2026-12-26` = `main` (`0b3dc1e48`):

- All JS corpus differentials: 0 MISSING / 0 unexplained (lodash, svelte, bootstrap, graphql-js,
  vue-core, vega, redwood, nomad, bulma, consul, vault, hasura-engine, apollo-server, shopify).
- JS gate `verify-js-binding-resolution.ts` **47/47**; `verify-js-import-seam.ts` **8/8**;
  `verify-js-source-attribution.ts` 12/12; `verify-js-census.ts` PASS; routes **24/24**;
  bridge-contract **22/22**; bridge-plane 10/10; full 50-lane fixture suite ALL PASS
  (javascript 114/0, vue 66/0, svelte 58/0, typescript 147/0); tsc 0; analyzer regex count 0.
- Analyzer gates: 55 PASS / 17 KNOWN-RED / 4 pre-existing regressions (verified failing at the
  pre-audit base `1589e93a5` in a clean worktree — no JS gate among them).
- JS analyzer `analyze()` on lodash.js (546 KB): ~1.8s (was 9.3s before the scope index).

Remaining OPEN are DESIGN decisions, not defects: JA-B04 (gate-side claim), JA-A12 (`Object.create`
prototype — no real corpus shape), JA-045 (site-scoped bound-name refusal — measured opportunity).

| JA-065 | P1 | core analyzer / store resolver | a **member-expression constructor** (`new ns.Thing()`, `new this.Thing()`, `new Backbone.Model()`) emitted `instantiates` with the bare LEAF and NO receiver evidence, so the store's name pass bound it to any same-named project declaration: measured `new ns.Thing()` → `Thing@a_mine.js` (not the imported `lib/mod.js`), `new mapCaches.Hash(pairs)` → `Hash@lib/common/mapping.js`, `new Backbone.Model()` → local `Model`. Fixed: the JS analyzer stamps the same unresolved-receiver evidence a member CALL carries (`calleeExpression` + `javascriptUnresolvedReceiver: true` + `bindReason: receiver-type-unknown`), the owner withdrawal (`member-owner-resolution.ts`) now covers `instantiates` too, and `binding-resolution`'s receiver routes re-attach only IMPORT-proven constructors (`import-namespace` for `ns.Thing`). A bare `new Thing()` is unchanged. New fixture `javascript/member-constructor-receiver` pins both shapes; `verify-withdraw-equivalence` self-test updated for the new type | probes `.tmp-probe/newmem{,2,3}-lead.mts`, `falseinst-lead.mts`; JS 115/0, vue 66/0, svelte 58/0, TS 150/0; binding gate 47/47, census PASS, withdraw-equivalence 10/10; tsc 0 | FIXED (this commit) |

| JA-066 | P1 | core analyzer / store resolver | a **member-expression `instanceof` type** (`v instanceof ns.Thing`) emitted `references` with the bare LEAF and no receiver evidence, so the store's name pass bound it to an unrelated local `Thing` (probe `.tmp-probe/instof-lead.mts`: `Thing@a_mine.js` instead of the imported `lib/mod.js`). Fixed: the JS analyzer stamps the same unresolved-receiver evidence a member CALL carries (`calleeExpression` + `javascriptUnresolvedReceiver: true` + `bindReason: receiver-type-unknown`), the owner withdrawal covers `references` too, and `binding-resolution`'s namespace route re-attaches `ns.Thing` from the imported module. A bare `v instanceof Thing` is unchanged. New fixture `javascript/instanceof-member-receiver` pins both shapes | JS 116/0, vue 66/0, svelte 58/0, TS 150/0; binding gate 47/47; withdraw-equivalence self-test 10/10; tsc 0 | FIXED (this commit) |

## Round 16 — JS wave 3: cross-language + member-reference correctness (2026-12-29)

Work in worktree `js-wave3-2026-12-28` (merged to main; the state below is committed).

**Closed this wave**

- **JA-045 (FIXED b67e329f8)** host-global external claims are site-scoped: a lexical shadow in
  one function no longer suppresses a platform claim elsewhere; the runtime/test-runner list and
  `declaredHere` keep the file-wide refusal. Lodash candidates 43 -> 5 (the residual 5 are runtime
  `module`/`exports` reads, file-wide by design). Fixture `host-global-claims` pins positive
  (`bareRegExp -> RegExp`) and negative (`withLocalRegExp`, `localArray`) controls.
- **JA-065 (FIXED 245c07b65)** a member-expression constructor (`new ns.Thing()`) was a bare-leaf
  `instantiates` with no receiver evidence, so `r2-bare-name` bound it to any same-named project
  declaration (measured: `ns.Thing` → unrelated `Thing@a_mine.js`; `mapCaches.Hash` → another
  file's `Hash`; `Backbone.Model` → local `Model`). Now stamped unresolved-receiver, withdrawn by
  the owner pass (which now covers `instantiates`), and re-attached only when the receiver's import
  clause proves it (`import-namespace`). Fixture `member-constructor-receiver`.
- **JA-066 (FIXED 06bcfbb59)** a member-expression `instanceof` type (`v instanceof ns.Thing`)
  had the same bare-leaf defect in `references`; same treatment (owner withdrawal covers
  `references`). Fixture `instanceof-member-receiver`.
- **HTML/CSS/SCSS/Vue/Svelte association bridges (FIXED e36f98261, b8fee35e6, 4dc21ea34, 3c12ac5ea,
  f14c5bd6b)** HTML `<link>/<script>/<img srcset>/<source>/<video>/<audio>/<track>/<embed>/<iframe>/
  <object>` and CSS/SCSS `@import`/`@use`/`@forward` emit `import-path` facts; Vue/Svelte SFC
  resource carriers use the same extractor; `inferLanguageFromFile` maps html/css/scss/vue/svelte so
  html→css and html→js links form. `<a href>`/`<area href>` stay hyperlinks (gate control).
  Gate `script/xl/verify-web-assoc.mts` (28 checks at last count).
- **Cluster coverage (FIXED 8aa645b6f)** a language that participates in a link on either side
  counts as covered; `languagesWithoutFacts` stays "emitted no fact of its own". Gate
  `verify-bridge-plane` 11/11.
- **JAVA-R2-L-008 (FIXED 5cc4b2d68, teammate)** bounded xlang runs narrow their per-file text reads
  to touched + counterpart endpoints; parity probe asserts on `brain_bridge_link`/`brain_bridge_fact`.
- **JAVA-R-B-015 (verified already fixed in base, teammate)** `cross-language-symbol-discovery.ts`
  Java arms were fixed earlier (159750a31, edb0c4b4a); wiring to the indexer remains a design
  decision (the analyzer's own facts already reach the store).
- **Cross-language audit stale items re-verified** §2.3 (top-level JS fetch/spawn now anchors at
  `(module)` and bridges), §2.4 (JS banner head read widened), §2.6 (short `Router()` alias is a
  definition receiver, in both planes; two-plane extractor gained it in 8c2b3f897).
- **Docs** `docs/analyzers/javascript.md` cross-language section rewritten to the two-plane model;
  `WEB-ASSOCIATION-AUDIT.md` records before/after, wrong-claim controls and limits; contract doc
  documents the web association facts.

**Verification at this round (worktree = main `06bcfbb59`)**

- Full 50-lane fixture suite: all pass — JavaScript **116/0**, vue 66/0, svelte 58/0, TypeScript
  150/0, java 125/0.
- `verify-js-binding-resolution` 47/47; `verify-withdraw-equivalence --self-test` 10/10;
  `verify-js-census` PASS; `verify-js-import-seam` 8/8; `tsc` 0.
- All 29 `script/xl/verify-*.mts` PASS (incl. web-assoc, bridge-contract 34/34, bridge-langs 62/62,
  cli-bridges 19, bridge-flow 45/45); routes 24/24; bridges fixture 12/12; bridge-plane 11/11.

**Still open / designed decisions**

- **JA-065 sibling** — `extends ns.Base` still binds by dotted suffix (`i13-ranked`) to a local
  `Base`; the differential oracle compares the full dotted text, so a fix is an oracle + emission
  contract decision (measured 0 occurrences in the six JS corpora).
- **JA-B04** `receiverImport` claim read only by the gate; **JA-A12** `Object.create` prototype;
  runtime/test-runner list file-wide shadow (intentional, revisited per-lane only).
- Shared host-stripping normaliser: `fetch('https://external/api/x')` still normalises to
  `/api/x` (localhost pin in the routes fixture confirms the design; foreign-host narrowing is a
  shared contract decision — recorded in `WEB-ASSOCIATION-AUDIT.md`).

JA-065/066 measured effect (lodash 55-file corpus, same head; census):
`instantiates` bound 9 -> 3 — the 6 lost were the member-expression constructors
(`new mapCaches.{Hash,ListCache,MapCache,Stack}` and one `new ns.Thing`); the 3 remaining are BARE
names (`Hash` x2, `EventCopy`, calleeExpression null) and unchanged. `references` bound 7 -> 4 — the
3 lost were member-expression `instanceof` rows; the 4 remaining are markdown same-file titles and a
bare `Hash` (calleeExpression null), unchanged. `calls`/`uses`/`contains` unchanged (502 / 96 / 2193).
markdown; the 4 remaining are markdown same-file title rows, unchanged). `calls`/`uses`/`contains`
unchanged (502 / 96 / 2193 bound).

| JA-067 | P2 | store resolver (dotted targets) | a DOTTED target whose receiver is an import binding bound by the store's leaf strategy to an unrelated same-named declaration: `import * as ns from './lib/mod.js'; class X extends ns.Base {}` → `Base@decoy.js` (TS too), `<Ns.Chart/>` → `Chart@decoy.js`. Root cause: `planBindingResolutions` skipped dotted targets and the eventual `resolveDottedTargets` (import lane [8/10]) re-bound the detached row by leaf. FIXED: (a) the planner resolves a dotted target whose FIRST segment is a namespace/default/require import binding of the row's own file through THAT module — surface, re-export chain, star redistribution, unique evidence only — and DETACHES with `bindingPolicy: refused-dotted-receiver-not-exported` when the module does not publish the member; (b) the loader admits dotted rows for the member-reference types and keeps ONLY those whose receiver is an import binding (other lanes' qualified paths untouched); (c) `resolveDottedTargets` now skips `refused-dotted-receiver-not-exported` rows (by-design policy — same guard as refused-external-claim); (d) the policy is stamped even for a row the name passes never bound, so the later dotted pass cannot re-bind it. New fixture `javascript/dotted-import-receiver` pins the emission; binding gate B19–B21 pin namespace, star-barrel and the detach | probes `.tmp-wave4/j67probe{2,3,4}.mts`, `j67neg{,2}.mts`; JS 118/0, TS 150/0, vue 66/0, svelte 58/0; full 50-lane suite all pass; binding gate 50/50 → 56/56 (B22: a member decorator `@deco.decoName`; B23: a dotted `mixes_in ns.mixMe`; B24/B25: default-import dotted semantics; B26: a NAMED import receiver `n2.Inner`/`Utils.Bar`; B27: a MULTI-SEGMENT namespace path `top.ns.Inner` — all resolve through the module and detach with the by-design policy when the member cannot be proved); full 50-lane suite all pass; tsc 0 | FIXED (this commit) + 908f05976 + a32938935 + cc95c0765 |

| JA-068 | P2 | external claims | the `builtin-owner-member` claim existed only on the `calls` arm and only for `new`/`factory-return`/`cast` — a member READ on a builtin-typed receiver (`/** @param {Array} array */ array.length`, `const s = new Set(); s.size`, `/** @type {Object} */ o.assign`) stayed `owner-member` unclaimed (measured 150 on lodash: `uses|jsdoc` 91, `calls|new` 48, `calls|jsdoc` 9, `calls|assignment` 2). Fixed: the `uses` arm gains the same builtin-owner claim, and the evidence set includes `jsdoc` and `assignment` (cited builtin owner + member in its cited prototype, and the builtin name not declared/bound here). New fixture `builtin-owner-jsdoc-claim` pins the positive (`array.length` jsdoc, `s.size` new) and the guard (a same-file `class Map` refuses the Map claim) | JS 117/0, vue 66/0, svelte 58/0, TS 150/0; binding gate 47/47; tsc 0 | FIXED (this commit) |

## Round 17 — JS wave 4: dotted-target route + unresolved classification (2026-12-31)

Work in worktree `js-wave4-2026-12-30` (branch `js-wave4-2026-12-30`, merged to main).

**Closed this wave**

- **JA-067 (FIXED bc08d1dc1)** — a dotted target through an import-bound receiver now resolves
  through its module. Planner: first segment must be a namespace/default/require binding of the
  row's own file; member is looked up on the module surface, re-export chain, star redistribution
  (unique evidence only); when the module does not publish the member the row is DETACHED with
  `bindingPolicy: refused-dotted-receiver-not-exported`. Loader admits dotted rows only for the
  member-reference types and the JS-side filter keeps only import-bound receivers (other lanes'
  dotted paths untouched). `resolveDottedTargets` (import lane [8/10]) now skips rows carrying
  that by-design policy — the missing guard that re-bound the detached row by leaf — and the
  policy is stamped even when the name passes never bound the row.
  Verified: `extends ns.Base` → `Base@lib/mod.js` (was `Base@decoy.js`), TS same, `<Ns.Chart/>`
  → `Chart@ui/chart.js`, unexported member → NULL + policy. New fixture
  `javascript/dotted-import-receiver`; binding gate B19–B21; gate **50/50**.

**Verification at this round (worktree = main `210a37759`)**

- Full 50-lane suite all pass — JavaScript **118/0**, TypeScript 150/0, vue 66/0, svelte 58/0,
  java 128/0.
- `verify-js-binding-resolution` 50/50; `tsc` 0.

**Still open / designed decisions**

- `receiverImport` claim (JA-B04) and `Object.create` prototype (JA-A12) remain design rulings.
- The unresolved-class census (receiver-type-unknown, terminal-local-binding, vendor helpers) is
  a measured classification, not a defect — recorded in the round 16 section.

### Unresolved-class classification at wave 4 (measured, lodash 55-file census)

- **NO-REASON 1,415** — sampled by file and target: `vendor/firebug-lite/src/firebug-lite-debug.js`
  (`firebug-lite-debug` 972 + `vendor/firebug-lite/...` 40 = ~1,012) is vendor code whose helpers
  (`DIV`, `SPAN`, `domplate`, `hasClass`, `bindFixed`, `$STR`, `createElement`, `removeEvent`,
  `bind`, `cancelEvent`, …, 868 of the 947 calls) are **project-local vendor helpers**, not platform
  globals — claiming them would violate the closed-list rule. The remainder is AMD `define` /
  CommonJS `exports.x` rows (`imports` 44, `exports` 19), superproject-relative imports
  (`../common/*`, `lodash:*` naming nothing in the project), and `test/index.html` /
  `backbone.html` resource uses (html-specific, `isExternalResource: false`, pointing outside the
  indexed tree). **No decidable platform claim found** — no vocabulary entry was added
  (`ActiveXObject` is legacy-IE, not ECMA/WHATWG; `arguments` is a local binding).
- **receiver-type-unknown 24,667** (calls) — QUnit/assert/lodashStable test-harness receivers
  (`assert` 8,153, `_` 3,954, `QUnit` 2,932, `lodashStable` 1,481, `Firebug` 371, `Backbone` 292);
  no in-file declaration states a type, so the withdrawal is correct.
- **terminal-local-binding 22,177** — the store's proved-local bucket (not a gap).
- **owner-member 1,517** — 150 were claimable builtins and are now claimed by JA-068; the rest are
  project owners whose member is declared outside the index or vendor classes.
- **receiver-not-typable 681**, **host-global-receiver 33**, **refused-* 76** — all reasoned.

| JA-069 | P1 | core analyzer / external claims | a **host-global receiver whose member is NOT claimable** was left unclaimed AND un-withdrawn: `require.resolve('x')`, `process.argv.slice`, `Buffer.from` carry `bindReason: host-global-receiver`, but the claim pass (`memberChainClaim`) cites only HOST_GLOBALS roots (`document`/`window`/`console`), so the runtime-global receiver got no claim and no `javascriptUnresolvedReceiver` marker — the name pass bound the leaf. MEASURED: lodash `require.resolve(result)` (test/test.js:230) → project `resolve@test-fp.js:1007` via r2-bare-name (1 bound `host-global-receiver` row of 130). Fixed: the withdrawal marker is suppressed ONLY when `hostGlobalCitation(receiver)` is non-null (the member is claimable); a runtime-global receiver's row is WITHDRAWN with its named `host-global-receiver` reason, in both the calls and uses arms. New fixture `host-receiver-unclaimable-member` pins `document.addEventListener` (claimed) vs `process.argv.slice`/`Buffer.from` (withdrawn) | probes `.tmp-wave4/hgr2.mts`, `fix69.mts`; JS 119/0, vue 66/0, svelte 58/0, TS 150/0; binding gate 54/54; tsc 0 | FIXED (this commit) |
| JA-070 | P2 | external claims | a **bare host-global constructor** (`new ReferenceError()`, `new EventTarget()`) was unclaimed because the host-global claim arm skipped `instantiates` outright (`label !== "instantiates"`), while the runtime arm did claim `new Buffer()` — 3 lodash `instantiates` rows for `ReferenceError` had neither claim nor reason. Fixed: a BARE constructor (no `calleeExpression`, not `javascriptUnresolvedReceiver`) is claimed `host-global-type`; a member-expression constructor stays unclaimed. `host-global-claims` fixture gains positive (`throwReference`) and negative (`makeMember`) controls | paired before/after on lodash 55 files: claims 1,186 -> 1,189 (+3 added, 0 removed); JS 119/0; tsc 0 | FIXED (7170923d8) |

## Round 18 — JS wave 4: dotted targets, host receivers, host constructors (2026-12-31)

Work in worktree `js-wave4-2026-12-30`; merged to main (main at `b2a347c68` after this round).

**Closed this wave**

- **JA-067 (FIXED bc08d1dc1, 908f05976, a32938935)** — a dotted target through an import-bound
  receiver resolves through its module (surface, re-export chain, star redistribution), and
  detaches with `bindingPolicy: refused-dotted-receiver-not-exported` when the module does not
  publish the member; the later `resolveDottedTargets` pass skips that policy. Covers `extends ns.Base`,
  `<Ns.Chart/>`, `@deco.member`, `mixes_in ns.mixMe`; default imports bind the default VALUE, not a
  named export (B24) while static/object-literal default members resolve (B25). Binding gate
  50 → 54 checks (B19–B25); new fixture `dotted-import-receiver`.
- **JA-069 (FIXED f55fd18fc)** — a host-global receiver whose member is NOT claimable from the
  closed vocabulary (`require.resolve`, `process.argv.slice`, `Buffer.from`) is now WITHDRAWN with
  its named `host-global-receiver` reason instead of leaf-bound. Measured: lodash
  `require.resolve` bound to the project's `resolve@test-fp.js` (1 of 130 `host-global-receiver`
  rows bound). New fixture `host-receiver-unclaimable-member`.
- **JA-070 (FIXED 7170923d8)** — a BARE host-global constructor (`new ReferenceError()`) is claimed
  `host-global-type` (the host arm skipped `instantiates` whole); a member-expression constructor
  stays unclaimed. `host-global-claims` fixture pins both.
- **Round 17**: JA-067 landed; **JA-068** (builtin-owner-member uses arm) landed earlier in the wave.

**Verification at this round (main `b2a347c68`)**

- Full 50-lane suite all pass — JavaScript **119/0**, vue 66/0, svelte 58/0, TypeScript 150/0,
  java 128/0.
- `verify-js-binding-resolution` **54/54**; `tsc` 0; `verify-web-assoc` 28/28; bridge-contract
  58/58; routes 27/27; bridge-plane 11/11.

**Notes**

- The `main` ref was briefly set to a branch tip without the python-r6 commits; restored by
  merging `32ce5d386` back and re-pointing main at the merged tip (`7798c8126`), so no commit was
  lost — verified by ancestry checks.
- Remaining JS work: none OPEN in the ledger; the unresolved-class census (receiver-type-unknown,
  terminal-local-binding, vendor helpers) is a measured classification.

### Measured limitation — `uses` member reads through an import binding (wave-4)

A JS `uses` row for a member read (`mapping.aliasToReal`, `event.stopPropagation`, `ns.value`)
carries `metadata.receiverRoot` (the chain's root identifier) but NO `calleeExpression`, so the
planner's namespace/default/require routes never fire and the row stays
`withdrawn-unproven-receiver` (even when the root IS an import binding). Measured on the lodash
store: **2,137 withdrawn `uses` rows** with a `receiverRoot`, of which **30** have an import-bound
root (`mapping.*`, `util.*`); svelte: **4,080** withdrawn, **76** import-bound.

Not fixed here: a `uses` row records only the chain ROOT, not the segment's immediate receiver —
`ns.obj.alpha` emits `alpha` with `receiverRoot: ns` (same as `obj`), so resolving the leaf
against the module's top-level exports would bind a nested member to an unrelated same-named
export. A safe fix needs the immediate receiver (or hop depth) recorded at emission. Recorded as
a measured limitation, no speculative code.

| JA-071 | P2 | core analyzer / store resolver | a `uses` MEMBER READ through an import binding (`ns.value`, `ns.obj.run`, `mapping.aliasToReal`) was always `withdrawn-unproven-receiver`: the analyzer recorded only `receiverRoot` (the chain's first identifier) and no `calleeExpression`, so the planner's namespace/default/require routes never fired — even when the root WAS an import binding. MEASURED: 2,137 withdrawn `uses` rows on lodash (30 import-bound), 4,080 on svelte (76 import-bound). Fixed: each `uses` segment now records `metadata.receiverPath` — the chain PRE (excluding the leaf): `ns.value` → "ns", `ns.obj.run` → "ns.obj" — and the planner synthesises `<receiverPath>.<leaf>` as its `calleeExpression`, so the existing namespace / default / require routes resolve the read (or chain) through the module. A non-import receiver is still withdrawn (the planner's `if (receiver) continue` guard). New gate checks B28 (simple read) + B29 (nested chain) | probes `.tmp-wave5/rp.mts`, `uroot.mts`, `nested2/3.mts`, `neg2.mts`; binding gate 56/56 → 58/58; JS 119/0, vue 66/0, svelte 58/0, TS 153/0; full 50-lane suite all pass; analyzer regex 0. Census after (lodash 55-file re-index): `uses` bound 96 → 103 (+7, all `import-require-member` on `util.pitch` → `pitch@lib/common/util.js`), `calls` bound 502 → 501 (the intended JA-069 `require.resolve` withdrawal), instantiates 3, references 4 unchanged; `receiverPath` emitted on 2,518 rows | FIXED (this commit) |

| JA-072 | P2 | external claims | the **builtin-owner claim arm was file-wide**: `bound.has(ownerName)` refused every builtin-owner claim in a file that declares the builtin name anywhere — `lodash.js:1453` has `var Array = context.Array, Function = context.Function, Object = context.Object` inside ONE function (`runInContext`), which suppressed all **162** builtin-owner claims in the file (`Array.length` 86, `Function.apply/call` 18, `Object.*` 41). Fixed: both the calls and uses builtin-owner arms now use `boundAtSite` (the lexical scope at `claimSiteStartIndex`), like the host-global arms — a shadow inside the function still refuses at its own site, a site outside it claims. Also added the cited `Function` prototype entry (`Function.apply/call/bind`, ECMA-262 §20.2.3), which was missing from the builtin table. New fixture `builtin-owner-site-scoped` pins the positive (`array.length`, `Function.apply`) and the negative control (function-local `var Array` refuses `array.sort`). Lodash differential stays MISSING=0 unexplained=0 | probes `.tmp-wave6/scope.mts`, `scope3.mts`, `scope4.mts`, `shadowctl.mts`, `lodash-array.mts`; lodash.js claims 0 → 17 (`Array.length`, `Function.apply/call`, `Array.sort`); store re-index: `builtin-owner-member` claims 20 → 33 (+13), calls bound 501 and uses bound 103 unchanged; JS 120/0, TS 153/0, full suite all pass; tsc 0 | FIXED (this commit) |

## Round 19 — JS wave 6 + cross-language hardening (2027-01-01)

Work in worktree `js-wave6-2027-01-01`; merged to main (main at `089d1c153` after this round).

**Closed this wave**

- **JA-072 (FIXED 0f42cef23)** — the builtin-owner claim arm was FILE-WIDE (`bound.has(ownerName)`):
  `lodash.js:1453` declares `var Array = context.Array, Function = …, Object = …` inside ONE function
  (`runInContext`), which suppressed all 162 builtin-owner claims in the file. Both arms now use
  `boundAtSite` (lexical scope at `claimSiteStartIndex`); a function-local shadow still refuses at its
  own sites. Added the cited `Function` prototype table (ECMA-262 §20.2.3) — `Function.apply/call`
  were the last 13 unclaimed rows. Fixture `builtin-owner-site-scoped` (positive + shadow control).
  lodash.js claims 0 → 17; store `builtin-owner-member` claims 20 → 33. Docs external-claims table
  updated with the builtin claim classes and the site-scoped rule.
- **Cross-language D2 (FIXED 60390fbf4)** — `.pb.ts`/`.pb.js` generated-code conventions were skipped
  for TS lanes (`!TS_LANES.has(lang)`), though documented. The convention arm now runs for every
  lane; the schema module's BANNER arm stays non-TS (the TS lane's own banner extractor reads it);
  a convention fact for an artifact that already carries a banner is dropped (keyed on the artifact
  FILE — the banner stores `order.proto` while the convention resolves `/tmp/.../order.proto`), so
  one fact per artifact.
- **Cross-language D3 (FIXED a0ae8eef6)** — a generator banner naming its schema by bare basename
  (`// source: b.proto` beside `proto/b.proto`) stored `to.file = "b.proto"` unresolved and linked
  nothing. Bare-basename tokens are anchored to the artifact's directory in both banner extractors; a
  token that already names a directory keeps its spelling (an unconditional anchor double-prefixed
  `schema/schema/order.proto` and broke the project-relative link — caught by
  `verify-bridge-contract` 94/94).
- **New gate `script/xl/verify-bridge-corpus.mts` (39 checks)** — indexes a real polyglot corpus via
  the CLI and compares facts vs links vs source truth across 8 mechanisms, with a wrong-claim
  negative beside every positive. Wired into `test:xl`.
- **Audit docs** — `BRIDGE-CORPUS-AUDIT.md` (verified truths, corrected expectations, defects) and
  `WAVE6-UNRESOLVED-CENSUS.md` (fresh lodash store buckets, JA-071 effect, verdicts).

**Verification (main `089d1c153`)**

- Full 50-lane suite all pass — JavaScript **120/0**, TypeScript 153/0, vue 66/0, svelte 58/0.
- `verify-js-binding-resolution` 58/58; `verify-bridge-corpus` 39/39; contract 94/94; langs 94/94;
  schema 114/0; broker 49/49; graph 21/21; flow 47/47; web-assoc 28/28; `tsc` 0.

**Still open / declared**

- **D1** — `/openapi\.json$/` (and `swagger.json`, `schema.json`) is in the indexer skip list, so the
  most common OpenAPI filename is never parsed and its schema-contract facts never emit. A shared
  indexing-policy decision (the 5 MB size tier already bounds large files); recorded, not changed.
- **Analyzer symbol gap** — `var Model = Backbone.Model = function(){}` (and Collection/View/Router
  inside backbone's IIFE) publishes no function symbol; 1,466 of 1,526 unresolved owner-member rows name
  an owner symbol that does not exist. Local `var`s are never symbols by the JS contract, so a fix is a
  contract decision.
- **Bare-basename spawn** (`near.py`) is CWD-relative and stays a declared limitation.
- 19 bound rows still carry stale `javascriptUnresolvedReceiver` markers (import re-bind does not clear
  them); the shipped pass order produces the right state, a converged `--post` reconcile could null them
  — recorded for the binding-resolution owner.
