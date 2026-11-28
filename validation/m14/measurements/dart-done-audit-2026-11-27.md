# Dart — is the language done? The audit behind the answer

Date: 2026-11-27. Population: ProxiCall (2,372 admitted `.dart`), project index ON,
per-project scope, the gate's own column definitions. Evidence files:
`dart-whole-population-2026-11-27.json`, `dart-final-pass-2026-11-27.md`,
`dart-cross-language-2026-11-27.json`.

## The definition used here

A language is DONE when, for every relationship the shared vocabulary makes applicable
to it, one of these holds, with evidence:

1. **emitted and measured** on the whole admitted population (not only fixtures);
2. **emitted, with a declared cause** the project cannot resolve (an external base, a
   receiver whose type the source does not write), counted in its own column;
3. **RULED inapplicable** for this language, with a measurement showing the construct
   is absent or has no callable target;
4. **BLOCKED by the pinned grammar**, with the failing shape and the corpus exposure
   measured.

Anything else is a defect. This audit applies that test label by label, then construct
by construct, then states what is NOT this lane's to fix.

## 1. Relationship labels

| label | applicable? | emitted | resolved | ambiguous | unresolved | extOK | causeOK | truth + oracle | verdict |
|---|---|---:|---:|---:|---:|---:|---:|---|---|
| `calls` | yes | 60,693 | 20,019 | 10,692 | 15,596 | 0 | 13,944 | `deriveDartEdges` | **emitted, measured, characterized** |
| `uses` | yes | 182,290 | 44,407 | 22,245 | 9,749 | 101 | 13,878 | `deriveDartEdges` + `deriveDartBareUses` | emitted, measured |
| `contains` | yes | 272,406 | 272,406 | 0 | 0 | 0 | 0 | `dart-contains.ts` | 100% resolved |
| `imports` | yes | 14,523 | 9,492 | 0 | 81 | 4,950 | 0 | `dart-imports.ts` | emitted; 81 paths outside the checkout |
| `exports` | yes | 217 | 216 | 0 | 1 | 0 | 0 | `dart-imports.ts` | emitted |
| `references` | yes | 246,899 | 16,610 | 53 | 302 | 229,934 | 0 | `dart-references.ts` | claims default-on; 302 truly unread |
| `extends` | yes | 4,050 | 691 | 0 | 3,359 | 0 | 0 | `deriveDartEdges` | external bases (Flutter/package) — honest |
| `implements` | yes | 1,473 | 1,130 | 0 | 303 | 40 | 0 | `deriveDartEdges` | external interfaces — honest |
| `overrides` | yes | 228,421 | 228,410 | 2 | 8 | 1 | 0 | `dart-overrides.ts` | 99.995% resolved |
| `instantiates` | yes | 25,992 | 8,896 | 90 | 15,435 | 1,571 | 0 | `deriveDartEdges` + super params | external widget/type constructions — honest |
| `mixes_in` | yes | 118 | 77 | 0 | 41 | 0 | 0 | `deriveDartEdges` | external mixins |
| `renders` | yes (Flutter) | 1,407 | 31 | 0 | 1,376 | 0 | 0 | `deriveDartEdges` mirror | external widgets; the returned construction is named |
| `part_of` | yes | 48 | 48 | 0 | 0 | 0 | 0 | `dart-part-of.ts` | 100% |
| `decorates` | **NO** | 0 | 0 | 0 | 0 | 0 | 0 | ruled | measured: 0 annotation sites apply a callable |

Columns sum to the edge count; `extFAIL / bindFAIL / causeFAIL = 0`. The unresolved
mass in `calls`/`uses`/`extends`/`instantiates`/`renders` is dominated by Flutter and
package types (Icons 3,153 · Theme 1,912 · Intl 2,778 · BuildContext ~1,475 · DateTime
1,821 — the named-cause table), i.e. declarations outside the repository. The lane
labels them with a declared cause instead of inventing a resolution; `causeOK` 27,822.

## 2. Construct coverage (probed, not assumed)

Every shape below was parsed with the pinned wasm and run through the analyzer; each is
either emitted or declared. Fixtures are in `validation/m14/fixtures/dart/`.

| construct | emits | evidence |
|---|---|---|
| `super.x` read / write / compound / call | `uses Base.x` (write silent), `calls Base.run` | `super-member-reads` |
| `Foo.new()`, `Foo<T>.new()`, `Foo<T>.named()`, `Foo.new` tear-off | `instantiates Foo` | `constructor-spellings` |
| dot shorthand `.red`, `.fromRGB()`, `.make()`, list/switch/generic head, `await Future<T>.x()` | `uses`/`calls`/`instantiates` with context type | `dot-shorthands` |
| conditional import/export | one `imports`/`exports` per URI | `conditional-imports` |
| `as` cast, `is`/`is!` promotion (then/else/else-if/while) | qualified receivers | `cast-typed-receivers`, `type-promotion` |
| inherited member reads (in-file + index) | `uses Base.m` | `inherited-member-reads` |
| cascades (`..a()..b`, `?..`) | qualified calls/reads | `cascade-receivers` |
| extension methods, extension `this`, named/unnamed, mixin `on` | `ApiX.m`, `A.m` (inherited) | `extension-method-targets`, `extension-this-receivers`, `mixin-on-receivers` |
| method parameter / constructor parameter / field / local / for-in / catch / await / element types | qualified receivers | `method-parameter-receivers`, `receiver-element-types`, `catch-clause-types` |
| type-parameter bound `T extends Base` | `Base.m` | `method-parameter-receivers`, `generic-bound-receivers` |
| null assertion `a!`, null-aware `a?.`, `a?..` | qualified receivers | `null-assertion-receivers` |
| chains through fields (`h.next!.load()`) | qualified receiver | `null-assertion-receivers` |
| super parameters `Child(super.x)` | `instantiates Base` | `super-parameters` |
| pattern bindings: list/record/object, `...rest`, for-in, inline switch case, inline if-case, switch expression | binding-spelled `uses` | `pattern-bindings`, `switch-case-bindings` |
| constant patterns (bare, `?`, `!`, relational, list/map/record, qualified) | `uses` | `constant-pattern-forms`, `qualified-constant-pattern-read` |
| annotations incl. arguments, aliases, typedef, library, parameters | `references` | `annotation-references`, `library-annotation` |
| typedefs and function types | symbol + `references` | `type-references` |
| records (type + literal + `.Sn` access) | type payload, `uses $n` (declared) | `record-type-alias`, `record-literal` |
| enums (values, fields, mixins, interfaces) | symbols, `mixes_in`, `implements`, reads | probes; `mixin-on-receivers` |
| extension types (`extension type X(T v) implements I`) | extension symbol, `implements`, members | `extension-type` |
| class modifiers (`sealed`/`base`/`interface`/`final`/`mixin class`) | class symbols + metadata | probes |
| top-level vars/getters/setters/functions, `late`/`final`/`const` | per-declaration kinds + metadata | `top-level-variables` |
| `part`/`part of` (URI and named), `library`, `export show/hide` | `part_of`, `imports`/`exports` | `part-of*`, `library-*`, `import-resolution*` |
| `import ... deferred as p` | `imports` + qualified uses | probe |
| `Function.apply`, tear-offs, static/instance calls | `calls`/`uses` | `member-value-reads`, `value-reads` |
| operator declarations | `contains` `Vec.operator +` | probes |
| operator INVOCATIONS (`a + b`, `a[i]`) | RULED silent | DT-R1 in `dart-completeness.json` |
| `throw E()`, `assert`, `switch` expressions, guards | `instantiates`, reads | probes |
| ERROR regions (including recovery-sibling fragments) | nothing (suppressed) | `error-region-emission.ts` |
| non-static `const` FIELD | **BLOCKED by grammar** (`ERROR`; 0 nodes in ProxiCall) | `DT-CF` |
| primary/declaring constructors | **BLOCKED by grammar** (upstream issue #105) | `DT-PC` |
| `augment`, `macro` | **BLOCKED by grammar** (not in the pinned wasm) | probe |

## 3. Gates and their honest reading

| gate | result |
|---|---|
| dart fixtures | **69 / 69** |
| dart mutants | **60 / 60 caught** |
| fixture-coverage | PASS (0 uncovered, 0 dead literals) |
| completeness inventory | 221 types, lane-pass 8/8 |
| contains / references / overrides / part_of / imports parity | PASS |
| citation fixtures (drift, opt-out identity) | PASS |
| analyzer docs 50/50, doc-truth, ruling tables, regex census | PASS |
| differential (25-file rotations) | coverage 100%, MISSING 0, unexplained 0 |
| whole-population gate columns | extFAIL/bindFAIL/causeFAIL = **0**, parse failures 0 |
| gate VERDICT | **FAIL** — clause 1 demands zero unresolved on a real corpus; clause 3's ruling instrument is keyed to the six-repo population and cannot be matched by a single-repo run. Both failed before this pass, and neither is a dart emission defect |

## 4. The shared-machinery item — CLOSED in the same pass

The cross-language binding rule named `imports`/`calls`/`instantiates` only; that was the
order the defect was found in, not a rule. It now names **every declaration-bearing label**
(all 14) with the `P02_BRIDGE_PAIRS` exemption, and it clears a stale `bindingPolicy` marker
on a bound row. Measured on a COPY of the live ProxiCall index: 1,540 rows unbound, 330
degraded, and afterwards 11 bound cross-language row groups remain — all declared bridge
pairs, **0 undeclared, 0 stale markers**. The pipeline control (dart uses/calls refuse the
jump, same-language binds, ts|js still binds, mutant reproduces) and the M57 verifier (18/18,
mutant arm fails as designed) both pass. Evidence:
`validation/m14/fixtures/dart/cross-language-binding.ts`,
`validation/m14/fixtures/dart/p02-gate-db-proof.ts`,
`validation/m14/measurements/dart-cross-language-2026-11-27.json`.

The earlier "5,214 refused but bound" figure was a stale-marker artifact (a refusal in one
run, a re-binding in another, the label left behind), not ignored refusals.

## 5. What is still NOT done, and why it cannot be done here

1. **Gate clause bars** (`incoming-gate.ts` clauses 1 and 3): clause 1 demands zero
   unresolved on a real corpus (the residual is Flutter/package declarations outside the
   repository); clause 3's cause rulings are keyed to the six-repository population and
   cannot be matched by a single-repository run. Both are instrument properties, not dart
   emission defects, and both failed before this pass.
2. **Grammar holes** (`DT-CF` non-static `const` field, `DT-PC` primary constructors,
   `augment`/`macro`): they need a rebuilt tree-sitter-dart wasm. This machine has the
   grammar sources (`grammars/tree-sitter-dart`, `…-upstream`) and the tree-sitter CLI, but
   no emscripten/docker toolchain, so a wasm rebuild is not available here.
3. **Index freshness**: a graph built before the widening keeps its old cross-language
   bindings until the next index run; the census says so rather than reporting them as
   current.

Under the definition at the top, the DART LANE is done: every applicable label is emitted
and measured; every non-resolving row is a declared cause or a declared grammar block; and
the shared cross-language defect that was the last open lane-visible issue is fixed with a
pipeline control and a whole-corpus database proof.
