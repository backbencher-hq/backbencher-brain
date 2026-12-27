# PASS A — core JavaScript analyzer review

- **Lane:** JavaScript, review pass A (read-only).
- **File reviewed:** `src/ast/real-javascript-analyzer.ts` (6,273 lines).
- **Scope:** receiver typing (`collectLocalReceiverTypes`, `ownerEvidence`, `this`/`super`,
  class expressions, closures, JSDoc, `this`-alias, prototype inheritance), relationship emission
  sites, CJS/ESM export surface + re-exports, JSDoc `@implements`/`@typedef`, comments vs code.
- **Method:** code reading plus direct `RealJavaScriptAnalyzer` probes (temporary scripts under
  `.tmp-probe/jspa/`, not committed). Fixture baseline in this worktree:
  `npx tsx script/m14/run-fixtures.ts --lang javascript` → `110 pass / 0 fail`.
- **Not modified:** no `src/` change, nothing committed.

Severity: P0 wrong edge/contract break, P1 real recall or wrong-owner defect, P2 coverage gap,
P3 hygiene/doc truth.

## Findings

| ID | Sev | Area | Issue | Evidence (file:line) | Suggested fix | Confidence |
|---|---|---|---|---|---|---|
| JA-A01 | **P1** | Receiver typing / `this` | `this` inside an **object-literal method nested in a class** gets the enclosing class as `owner:"this"`, although the object literal's `this` is the object, not the class. Probe: `class C { make(){ return { run(){ return this.value(); } }; } value(){ return 1 } }` → `calls run -> value owner:"C" ownerEvidence:"this"`. This is a wrong owner, i.e. the store withdraws the name binding and resolves inside `C` (the exact failure `object-literal-this-withdrawn` exists to prevent). | `src/ast/real-javascript-analyzer.ts:3495-3507` (`enclosingThisClass` walks past `method_definition`/object literals), `:3728-3735`, `:5163-5164` | `enclosingThisClass` must stop at a `method_definition` whose parent is not a `class_body` (and at object literals); only a method directly owned by a class body may inherit the class. | High |
| JA-A02 | **P1** | Receiver typing / class expressions | `this.m()` inside a **class expression** (`const K = class { go(){ this.run() } }`) is declared untypable and withdrawn (`javascriptUnresolvedReceiver:true`, `bindReason:"receiver-not-typable"`), even though its members are already published with `ownerName:"K"`. | `src/ast/real-javascript-analyzer.ts:3495-3501` (only `class_declaration`), `:3728-3735`, `:5163-5164` | Resolve the class-expression receiver to its binding name via `containerOwnerName` (the same identity `classMemberOwnerAt`/`contains` already use), or at minimum stop withdrawing it silently if the owner channel cannot verify it. | High |
| JA-A03 | **P1** | Receiver typing / fields in class expressions | **Every** typed field of a class expression is unreachable. `recordField` stores class-expression fields under owner `null` (`classMemberOwnerAt` → `containerOwnerName(class_node)` → `undefined`), and `fieldAt` immediately returns when the owner is `null`, so `this.svc.run()` never gets `owner:"Svc"`. Debug probe showed `fieldTypes` key `"(module) this.svc"` and lookup `owner:null` → `undefined`; the conflicting keys never match. Same shape for class-expression field initializers and constructor assignments. | `src/ast/real-javascript-analyzer.ts:765-784` (`classMemberOwnerAt` calls `containerOwnerName(p)` on the class node), `:786-850` (`containerOwnerName` starts at `n.parent`, so a class node never matches), `:3453` vs `:3466-3475` (`fieldAt` aborts on `null`) | In `classMemberOwnerAt`, for a `class` expression call `bindingNameAbove(p)` (or equivalent) on the class node; and let `fieldAt` look up `fieldKey(null, field)` before returning. | High |
| JA-A04 | **P1** | Receiver typing / host-global reason | A **local binding whose name happens to be a host global** (`self`, `document`, `window`, …) is classified `bindReason:"host-global-receiver"` and does **not** carry the withdrawal marker, so the store's name model may bind it. Probes: `function f(document){ document.querySelector() }`; `class C { handler = () => self.run(); }`; `function f(){ const self = this; self.go(); }` — all emit `host-global-receiver` with no `javascriptUnresolvedReceiver`. Host-global classification ignores `bindingModel`. | `src/ast/real-javascript-analyzer.ts:79-82` (`self` in the host list), `:3758`, `:5204`, `:5213` | Only classify `host-global-receiver` when the identifier is **not** lexically bound (consult `bindingModel` / `isLocalBindingName`). A bound `const self = this` must be typed as `this-alias` or withdrawn, never left to the name model. | High |
| JA-A05 | **P1** | JSDoc receiver typing | `@param {Service} svc` on a function is **not** used to type a direct receiver `svc.run()` — it is only consumed for constructor propagation `this.dep = dep`. Probe: `/** @param {Service} svc */ function useIt(svc){ svc.run() }` → `receiver-type-unknown` + withdrawn. This contradicts the documented `jsdoc` evidence class (`@param {Widget} c` in scope). Destructured/defaulted parameters are likewise never typed. | `src/ast/real-javascript-analyzer.ts:923-942` (docs say `@param` in scope), `:3319-3340` (`paramScopes`/`jsdocParamTypeAt` exists), `:3723-3727` (identifier receiver never consults it), `:3210-3215` | At identifier-receiver typing, consult `jsdocParamTypeAt(callLine, name)` when `localAt` is absent; skip only names shadowed by an inner binding. | High |
| JA-A06 | **P2** | Receiver typing / `super` | `super.m()` calls and `super.x` reads get no owner and are withdrawn as `receiver-not-typable` / `receiver-type-unknown`. Probe: `class Child extends Base { m(){ super.m() } }` → `calls m -> m … receiver-not-typable`. `super` is statically the base class (`Child`'s `extends` target), so this is a recoverable owner rather than a genuinely untyped receiver. | `src/ast/real-javascript-analyzer.ts:3728-3743` (call arm handles only identifier/`this`/member), `:5155-5168` (uses arm), `:3795-3808` | Add a `stripped.type === "super"` arm resolving the enclosing class's `extends` target (same `baseByClass` data `extractOverrideRelationships` already builds) with an explicit evidence value. | High |
| JA-A07 | **P2** | Receiver typing / `this` alias | `const self = this` inside an arrow function or class-field arrow is refused (helper only accepts `method_definition`/`class_static_block`), so `this.run()` in a field arrow works but `const self = this; self.run()` does not. Probes: `class C { handler = () => this.run(); run(){} }` works; `class C { handler = () => { const self = this; return self.run(); }; run(){} }` → `host-global-receiver` (and falls into JA-A04). | `src/ast/real-javascript-analyzer.ts:5730-5744`, `:5746-5753`, `:5755-5768` | Walk lexical `this` through arrows: find the nearest method/static-block above the arrow, ensure the alias declarator lives in an enclosing body between the method and the arrow, and use the class of that method. | High |
| JA-A08 | **P2** | `uses` & JSX | Identifier **reads inside JSX expressions** are dropped. `function App({ value }){ return <div>{value}<Foo bar={value}/></div> }` emits only `renders App -> Foo`; there is no `uses App -> value` (nor for `title={label}`). `isJsxName` excludes every identifier whose parent starts with `jsx_`, including `jsx_expression` (which is an ordinary expression read). | `src/ast/real-javascript-analyzer.ts:5262`, `:5282` | Narrow the exclusion to tag/attribute-name positions (`jsx_opening_element` id, `jsx_closing_element`, `jsx_self_closing_element` name, `jsx_attribute` property) and let identifiers under `jsx_expression` emit normal reads. | High |
| JA-A09 | **P2** | `imports` emission | Side-effect-only imports emit an `imports[]` record but **no `imports` relationship row**: `import "./polyfill.js";` / `import "react";` → `items` is empty, and the relationship loop iterates `items`. The module dependency is lost from the graph. | `src/ast/real-javascript-analyzer.ts:2285-2332` (`items` empty; `for (const item of items)`) | When `items.length === 0`, emit one file-level `imports` row (`source:(file)`, target `${srcPath}:*` or the specifier, confidence 0.6, unresolved) so side-effect dependencies are recorded. | High |
| JA-A10 | **P2** | `exports` emission | `export * as ns from "./b.js"` emits an `imports` row with `starForm:"namespace"`, but **no `exports` row for the bound namespace `ns`** (the `exports[]` array is empty). `export { alpha as beta } from …` does emit an `exports` row, so the surface is inconsistent. Probe verified. | `src/ast/real-javascript-analyzer.ts:2468-2482` (namespace alias read), `:4435-4540` (`collectExportStatement` has no `namespace_export` branch) | In `collectExportStatement`, handle the `namespace_export` child by pushing an `ExportInfo` named `namespaceAlias` (`isDefault:false`) from the statement. | High |
| JA-A11 | **P2** | `exports` emission | Destructured exports are silently dropped: `export const { a, b: c } = src;` emits no `exports` rows (and only `nm.type === "identifier"` is accepted). Probe: `exports: []`. Same for `export const [d, e] = …`. | `src/ast/real-javascript-analyzer.ts:4528-4539` | Use `collectPatternPairs(nm)` and push each bound name, as the module-level symbol walk already does at `:1999-2017`. | High |
| JA-A12 | **P2** | Prototype inheritance | `Object.create` prototype inheritance emits **no `extends` edge** and leaves `this` untyped: `Dog.prototype = Object.create(Animal.prototype); Dog.prototype.bark = function(){ return this.speak(); }` → `bark` published as `Dog.bark`, `this.speak` is `receiver-not-typable`, no `extends Dog -> Animal`. | `src/ast/real-javascript-analyzer.ts:2110-2128` (only `X.prototype.m = function` methods handled), no `Object.create` reading in heritage/class handling | Detect `X.prototype = Object.create(Y.prototype)` in the assignment/declaration walk and emit `extends X -> Y` (and use it for the `this` owner chain). | Medium |
| JA-A13 | **P3 (doc/contract)** | CJS require bindings | Comment says "CJS require bindings are imports, never symbols (family contract)", but the guard only applies when the declarator name is an identifier. `const { a, b: c } = require('./m')` publishes `a:constant, c:constant` as symbols while also emitting `importedBinding`. | `src/ast/real-javascript-analyzer.ts:1960-1966`, `:1999-2017` | Either extend `isRequireBinding` handling to pattern declarators (and suppress the symbols), or correct the contract statement and a fixture. | High |
| JA-A14 | **P3** | CJS/ESM payload | `const m = await import('./x.js')` produces `imports[] { isDefault: true }` for a dynamic import, even though a dynamic import binds a namespace module object, not a default export. | `src/ast/real-javascript-analyzer.ts:2174-2184`, `:2192` | Set `requireIsDefault = false` when `isDynamic` (or `isDefault: false` for dynamic-import metadata) rather than relying on the skipped branch. | High |
| JA-A15 | **P3** | Doc truth | The file header says "`implements` is RULED OUT — JavaScript has no implements clause", but the analyzer emits `implements` from JSDoc `@implements` and from the Flow `implements_clause`, and the fixture suite pins it. | `src/ast/real-javascript-analyzer.ts:24-25` vs `:1460-1530` (emission) and `validation/m14/fixtures/javascript/flow-implements-clause.*`, `jsdoc-implements.*` | Update the header comment to reflect the JSDoc/Flow channels and the ruling change; the doc is now the stale artifact. | High |
| JA-A16 | **P3** | Doc truth | `ReceiverEvidence` is documented as "the four forms the arbiter's model knows" but the type and emitters use seven values (`class-static`, `this-alias`, `cast` were added). `docs/analyzers/javascript.md:59` likewise lists only four. | `src/ast/real-javascript-analyzer.ts:930-936`, `:1190`, `:5711-5718`, `:5730-5768` | Update the comment and the analyzer doc to list all emitted evidence values. | High |
| JA-A17 | **P3** | Receiver typing / static vs instance fields | Field typing ignores staticness: `static svc = new Svc()` on `C` is used by an instance method `this.svc.run()` and receives `owner:"Svc"` (probe), though instance `this.svc` is undefined; the reverse (`svc = new Svc()` instance field used from `static go(){ this.svc.run() }`) also gets `owner:"Svc"`. | `src/ast/real-javascript-analyzer.ts:3368-3386`, `:3397-3405`, `:3453`, `:3466-3475` | Include the staticness of the declaring field/method in the field key (already tracked for symbols as `:static` in the method dedup key) and look up in the matching slot. | Medium |

## Verified clean (probed and/or fixture-pinned)

- Basic receiver typing: `const c = new C(); c.m()` (`ownerEvidence:"new"`), `this.x = new C()`
  (assignment), class fields with `new`, constructor `@param` propagation (`this.dep = dep`), and
  `new C().m()` all emit correct `owner` values.
- Class-declaration `this.m()` and `this.field` inside instance/static methods and static blocks
  resolve to the enclosing class; nested plain functions correctly clear `this`.
- `staticClassReceiver` (`Service.create()`, `Service.STATIC_MEMBER`), scoped by position, refuses
  a parameter that shadows the class.
- Field owner scoping across sibling classes (`field-owner-class-scope`) and inheritance walk
  through `extends` for fields named in a superclass.
- `extends` from `class_declaration`, class expressions with binding, and call-shaped heritage
  (`Base.extend(M)`, `MixinFn(Base)`) emits `extends` / `mixes_in` with `localBinding` /
  `importedBinding` metadata.
- `contains` for class methods, object-literal members, prototype methods; `overrides`
  verified-in-file (including accessor-pair dedup) and first-parent guess below threshold.
- Calls: member/bare calls, local-binding spelling, imported-binding metadata, receiver-import
  claims, literal receiver claims, `new` instantiates, computed-call refusal, decorator-position
  exclusion.
- `uses`: chain-root reads, call-receiver roots, plain bare reads, template substitutions,
  write-LHS suppression and nested reads, `private #member` identity.
- Decorators: `decorates` rows for class/method/field decorators, including decorators on
  `export class` and the decorator's own line.
- `instanceof` `references` rows with local/imported binding metadata.
- CJS export surface: `exports.x =`, `module.exports.x =`, deep chains, `module.exports = {…}`
  (including object method shorthand), last-wins dedup; `require` and dynamic `import` records.
- ESM export surface: default declarations/expressions, `export { x as default }`, default alias
  metadata, named re-exports (`export { a as b } from`), `export *` / `export * as ns` import rows
  with `starForm` discriminator.
- JSX: capitalized components emit one `renders` per element, lowercase intrinsics/fragments emit
  nothing; paired elements are not doubled.
- JSDoc `@typedef`/`@callback`/`@interface`/`@enum` declarations and `@implements` (braced, bare,
  generic, union, qualified, self-refused) including Flow `implements_clause`.
- Dead-span handling for class heritage, CJS export writes, calls, uses and decorators.

## Notes / non-defects

- `JA-A09` and `JA-A10` are emission omissions rather than wrong owners; both are directly
  observable through `analyze()`'s relationship output.
- `JA-A02`/`JA-A03` share the class-expression identity rule: the analyzer deliberately does not
  publish a Class symbol for a class expression, but it *does* publish its members under the
  binding name. The fix should use that same binding identity.
