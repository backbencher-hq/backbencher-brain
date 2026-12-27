# TS review round 3 — workstream A (deep analyzer defect review + fixes)

Date: 2026-12-26. Owner: ts-review-a. Worktree: `typescript-review-2026-12-26` (branch
`typescript-review-2026-12-26`, merged into main at `34fa337bb`). Scope:
`src/ast/real-typescript-analyzer.ts` and `validation/m14/fixtures/typescript/**`.

Baseline before this pass: `bun run script/m14/run-fixtures.ts --lang typescript` → **136 pass /
0 fail**. After this pass: **147 pass / 0 fail**; `npx tsc --noEmit` clean after every commit;
`bun run script/m14/ts-no-regex-count.ts` → analyzer **0** regex patterns.

Differential (`bun run script/m14/differential.ts --lang typescript --sample 30 --no-batch`,
same sample hashes as round 2: vue-core `8c62a1e668bed11f`, element-plus `7b877922881cce01`):

| Lane | round-2 end | round-3 end | MISSING |
|---|---|---|---|
| vue-core | unexplained **116** (7.1%) | unexplained **59** (3.8%) | 136 |
| element-plus | unexplained **28** (3.5%) | unexplained **28** (3.5%) | 23 |

The vue-core unexplained drop (116 → 59) is the callback-local symbol leak fix below (the
`references setup -> toggle` / `Comp -> msg` class of rows disappears with it); the remaining
`MISSING` truth rows are oracle artefacts (the TS `uses` oracle is at 22.2% agreement per its own
header, and the reference oracle derives local object-literal / callback-local edges under the
family's non-symbol scope rule). Output: `round-3/scratch/diff-r3.txt`, `diff-after.txt`,
`diff-final3.txt`.

| ID | Sev | Area | Issue | Evidence (file:line, probe) | Fix commit |
|---|---|---|---|---|---|
| TS-A3-001 | P2 | uses/calls receiver | **Enum receiver member access was marked unresolved.** `function f(){ return E.A }` with `enum E { A, B }` emitted `uses f->A` with `typescriptUnresolvedReceiver` and NO owner, so the store withdrew a row whose member is owned by `E` in the same file. The class-static and namespace receiver proofs already existed for their receiver kinds; the enum receiver had none. | Probe `scratch/r3-enum.ts` / `scratch/r3-matrix2.ts` pre-fix `uses f->A [UR]`; post-fix `uses f->A {o=E/enum-static}`; `receiverOwnerType` enum branch (receiver root names an in-file enum AND the enum body declares the member). New fixture `enum-receiver-owner` (positive + unknown-member forbid). | `4b0b940ac` |
| TS-A3-002 | P2 | calls receiver | **Array-method callback parameters did not inherit the receiver's element type.** `items.forEach(it => it.go())` with `items: W[]` emitted the callback body's call with `typescriptUnresolvedReceiver` and no owner, while the `for (const it of items)` binding of the same array carried the `element` owner. | Probe `scratch/r3-matrix4.ts` forEachCallback/mapCallback/filterCallback/findCallback + `scratch/r3-cb.ts`; post-fix `calls f->go {o=W/element}`. Callback binding pass ("(f) C3b", `collectLocalReceiverTypes`); only a first BARE-identifier parameter of forEach/map/filter/find/findLast/some/every/flatMap/sort is typed; an annotated param keeps its `param` evidence; `unknown[]` stays unresolved. New fixture `element-callback-param`. | `da88cac2e` |
| TS-A3-003 | P1 | symbols | **Anonymous callback locals leaked as module-level symbols.** The symbol walker reached `run(() => { const hidden = 1 })`, an IIFE, or a function-expression argument without raising `insideFunctionDepth` (none goes through `extractFunction`/`extractVariables`), so the callback's local declarators were extracted as module symbols (`constant:hidden`). A module-level symbol then became a reference target for every function in the file: `function usesShared(){ return shared }` published `references usesShared -> shared` against a callback's private `const shared`. The JS twin publishes no symbol for any of these. | Probe `scratch/r3-sym-leak4.ts` / `r3-sym-leak6.ts` pre-fix SYMS `constant:hidden` / `constant:local`; cross-function false reference `scratch/r3-sym-leak3.ts` pre-fix `references usesShared->shared`; `scratch/r3-js-twin.ts` shows the JS twin emits none. Depth bumped for arrow_function/function_expression/function/generator_function bodies in the generic descent with a deferred decrement. New fixture `callback-local-is-not-symbol` (forbidSymbols + module-scope control). | `233c4cc7d` |
| TS-A3-004 | P2 | calls receiver | **One-hop method chain not typed by the inner method's return annotation.** `class A { b(): A {…} c(){} m(){ this.b().c() } }` emitted the outer call `c` with `typescriptUnresolvedReceiver` and no owner although `b(): A` and `c` are both declared here (same proof as the free-factory `makeWidget().run()` C5/C11 already had). Same for `a.b().c()` on a typed parameter and for a chain returning another declared class. | Probe `scratch/r3-chain.ts` pre-fix `calls m->c [UR]`; post-fix `{o=A/factory}`. `methodReturns` map in `collectLocalReceiverTypes` + C11b branch in `receiverOwnerType` (this-receiver and typed-identifier receiver). New fixture `chain-method-return-type` (3 positives + unannotated-method forbid). | `52cdde8e7` |
| TS-A3-005 | P2 | uses/calls receiver | **Static `#private` member access on the class receiver was unresolved.** `class A { static #x = 1; static m(){ return A.#x } }` emitted `uses m->#x` with `typescriptUnresolvedReceiver` and no owner, although the class declares `#x` and the instance `this.#x` already resolved: the class-static receiver branch admitted only `property_identifier`/`identifier` property nodes, while a static private member's property node is `private_property_identifier`. | Probe `scratch/r3-sym-leak7.ts` pre-fix `[UR]`, post-fix `{o=A/class-static}`; new fixture `static-private-receiver` (field + method + undeclared-member forbid). | `179349ac8` |
| TS-A3-006 | P2 | overrides | **Subclass get/set accessor overrides paired only with the `override` keyword.** `class B { get x(){} } class C extends B { get x(){} }` emitted NO `overrides` edge: the class-side member set admitted only Method-kind symbols while an accessor is a Property symbol (`isAccessor`). The override oracle derives accessor shadowing (J10); the keyword is optional in TS. | Probe `scratch/r3-ov2.ts` / `r3-ov3.ts` pre-fix `(none)`, post-fix `C.x->B.x` (`extendedClass`) and `C.x->I.x` (`implementedInterface`). Class-side member collection now includes accessor Property symbols; plain class fields stay out (oracle + lockstep). New fixture `accessor-override-pairing` (getter + setter + field/non-base forbids). | `e2d8b907e` |
| TS-A3-007 | P2 | calls receiver | **`satisfies`-wrapped receiver was withheld.** `(o satisfies Runnable).run()` with `o: Runnable` carried `typescriptUnresolvedReceiver` and no owner. Unlike `as`, `satisfies` does NOT change the expression's type (`x satisfies T` has the type of `x`), so the wrapper must be stripped and the operand's type derived (`o: Runnable` -> owner Runnable, evidence `param`). | Probe `scratch/r3-sat3.ts` / `r3-sat.ts` pre-fix `[UR]`, post-fix `{o=Runnable/param}`; `as` keeps `cast`; untyped operand stays unresolved. `unwrapReceiverWrapper` now strips `satisfies_expression`. New fixture `satisfies-receiver-unwrap`. | `745e441a6` |
| TS-A3-008 | P2 | uses receiver | **Namespace class/interface member was not a proven receiver.** `namespace Ns { export class Widget {} }` + `new Ns.Widget()` / `extends Ns.Widget` carried `typescriptUnresolvedReceiver` and no owner although the namespace body declares `Widget`; the namespace member set admitted only `identifier`/`property_identifier` name nodes and a class/interface/enum member's name node is a `type_identifier`. | Probe `scratch/r3-ns.ts` pre-fix `[UR]`, post-fix `{o=Ns/namespace}`; `namespaceMemberNames` collection now admits `type_identifier`. New fixture `namespace-member-class-receiver` (new + extends + undeclared-member forbid). | `e15f1f211` |
| TS-A3-009 | P1 | receiver typing (unsound owner) | **Type-parameter receiver produced `owner: "T"` — an unresolvable owner.** `function put<T extends HasId>(t: T){ return t.id }` recorded the parameter NAME as the receiver type, so the row carried `metadata.owner: "T"`. No class-like declaration can be `T`: the store's owner channel declines the row (`ownerNotInPopulation`) after the name binding was withdrawn for being owner-carrying, losing the edge although `T extends HasId` states the concrete supertype. | Probe `scratch/r3-tp.ts` / `r3-matrix8.ts` pre-fix `{o=T/param}`, post-fix `{o=HasId/param}`; unconstrained `<T>` stays withdrawn. `typeParameterConstraintType` resolves a type-parameter annotation to its constraint leaf for parameter, local-declarator and field receiver facts (`class C<T extends W> { w!: T }` -> W); the raw member type stays in `typeMembers` so C4 generic propagation still substitutes (`Box<Widget>`). New fixture `type-param-constraint-receiver` (free fn + class method + unconstrained forbid + owner:T forbid). | `c08b1c2fa` |
| TS-A3-010 | P2 | receiver typing | **Qualified type/constructor name stated no receiver type.** `const w = new Ns.W()` / `x: Ns.I` / `new Ns.W().run()` left the local with no receiver type (`w.run()`, `x.a` carried `typescriptUnresolvedReceiver`) while the unqualified spelling resolved: a qualified constructor is a `member_expression` and a qualified annotation is a `nested_type_identifier`, and `typeLeafName` accepted only `identifier`/`type_identifier` at its leaf. | Probe `scratch/r3-matrix9.ts` / `r3-newdbg.ts` pre-fix `[UR]`, post-fix `{o=W/assignment}`, `{o=W/new-expression}`, `{o=I/param}`, `{o=I/annotation}`. `typeLeafName` handles `nested_type_identifier` and `property_identifier` leaves; new-expression receiver branch accepts a member-expression constructor by leaf. New fixture `qualified-type-receiver` (4 positives + 2 forbids). | `58645e5f8` |
| TS-A3-011 | P2 | calls source | **Constructor body calls were sourced from the CLASS.** `class A { constructor(){ this.init() } init(){} }` published `calls A -> init` while `extractConstructor` publishes a `constructor` symbol and the JS twin attributes the same body to `constructor` (`calls:constructor->init`). The resolver's method branch looked for a METHOD-kind symbol named `constructor` (none exists; kind is Constructor) and fell back to the class. | Probe `scratch/r3-ctor.ts` / `r3-js-ctor.ts`; post-fix `calls constructor->init` / `references constructor->helper`. Resolver constructor arm (`method_definition` named `constructor` -> Constructor symbol by owner). New fixture `constructor-body-actor`. | `033e60027` |

## What was checked and found already correct (no change needed)

- **Optional chaining calls/receivers**: `a?.m()`, `a.m?.()`, `a?.m?.()`, `a?.["m"]()` (subscript
  call is deliberately no edge), `a! .m()`, parenthesized receivers all typed via the wrapper
  unwrap; `console?.log` filtered.
- **`as const` / `satisfies` object members**: members extracted, `contains` emitted, type
  references emitted.
- **Mapped/conditional/template-literal types, indexed access, keyof, typeof, branded
  intersections**: type references emitted (type-parameter mentions spelled `Owner\0T` per the D7
  binding spelling).
- **Namespaces/declaration merging**: merged `interface A` / `namespace N` blocks emit members
  once each; nested namespaces; namespace-qualified const/function/class receivers.
- **`export =`, `export as namespace`, `import x = require()`, `import type`, `export type {…}
  from`, `export * from`, `export * as ns from`**: consistent with the oracle (the oracle derives
  nothing for `export =`); import/require dependency rows correct.
- **Decorators** (class/method/field/getter/parameter): decorator-position calls/references
  suppressed, `decorates` emitted with the decorator's own line, argument calls not rows.
- **Overloads** (class methods, constructors, statement-level functions, ambient `.d.ts`):
  one declaration per group (round 2), implementation kept.
- **Abstract members, index signatures, JSX/TSX** (fragments, spread, map callback, nested,
  namespace-qualified tags), **static blocks**, **private fields/methods/static private**,
  **getters/setters** (`accessor-pair` + `accessor-body-actor`), **destructuring** (params,
  locals, rename, rest, nested), **enum members**, **generics** (constraint/default, C4
  propagation, generic heritage leaves), **line numbers** (M59 convention): verified by probe,
  no further change needed this pass.
- **No-regex gate**: `bun run script/m14/ts-no-regex-count.ts` → analyzer 0 patterns after every
  commit (string helpers only).

## Open findings / notes (not fixed here)

- **O1 — `new Ns.W().run()` direct call chain** (`scratch/r3-matrix9.ts` newMemberCtor): the
  receiver type IS now derived (`uses f->W {o=Ns/namespace}`), but the `calls f->run` row still
  carries `typescriptUnresolvedReceiver` for this exact chained shape (`callee` is
  `member_expression`, `object` is `new_expression` whose constructor is qualified). The
  `new Ns.W()` local and `extends Ns.W` forms are fixed (TS-A3-010 / TS-A3-008); the direct
  `new Ns.W().run()` path is a `new_expression` object whose `constructor` field is a
  `member_expression` — traced through the C11b branch and not resolved here. **P3**, left open.
- **O2 — `function parse(a: string): number` overload group + later use**: the statement-level
  build happens before `extractFunction` (round-2 TS-A2-003); a call to the overloaded name is
  emitted with the surviving implementation symbol. No issue found in round 3.
- **O3 — `references <callback-local> -> Type` rows**: `extractDeclaredTypeRefs` still attributes
  a cast inside a callback to the callback's local name (`text -> TextNode` in
  `parse.spec.ts`), which is a declaration pass that walks the tree — the source symbol there is
  not a published symbol (callback locals are not symbols). This is the oracle-incompatible
  class noted in TS-A3-003; leaving as open P3 because the declared-type pass attributes to the
  declaration name the source wrote (its documented contract), and the differential's reference
  oracle cannot model it.
- **O4 — class-field initializer / arrow-field bodies attributed to the class** (`r3-matrix11.ts`:
  `class A { handler = () => helper() }` -> `calls A->helper`): matches the JS twin (`A->helper`)
  and the C#-family contract, so not changed.
- **O5 — static block locals / top-level block locals** (`if (cond){ const local = 1 }` at module
  scope -> `constant:local`): module-level blocks are not function boundaries in the family's
  scope rule; matches JS twin; left as is.

## Fixtures added this pass (11 new fixtures, all positive + forbid/negative)

`enum-receiver-owner`, `element-callback-param`, `callback-local-is-not-symbol`,
`chain-method-return-type`, `static-private-receiver`, `accessor-override-pairing`,
`satisfies-receiver-unwrap`, `namespace-member-class-receiver`,
`type-param-constraint-receiver`, `qualified-type-receiver`, `constructor-body-actor`.

## Verification

```
bun run script/m14/run-fixtures.ts --lang typescript   # 147 pass / 0 fail
npx tsc --noEmit                                       # clean after every commit
bun run script/m14/differential.ts --lang typescript --sample 30 --no-batch
  # vue-core unexplained 116 -> 59 (3.8%), element-plus 28 (3.5%); sample hashes unchanged
bun run script/m14/ts-no-regex-count.ts                # analyzer 0 regex patterns
```

All commits are one coherent fix each, author metadata from the repo, no agent footers.
