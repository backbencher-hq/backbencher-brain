# dart.md

## Language

- Analyzer file: `src/ast/real-dart-analyzer.ts`
- Parser: `tree-sitter-dart` **rebuilt from upstream master**
  (`UserNobody14/tree-sitter-dart` `be07cf7`, 2026-07-06; WASM at
  `wasm/tree-sitter-dart.wasm`, loaded by `engine.ts` via `resolveWasm`).
  The previously pinned grammar predated Dart 3 class modifiers
  (`abstract final class`, `sealed`, `base`, `interface class`) and errored on
  **302/400 (75.5%)** of the flutter corpus sample; the upgraded grammar
  parses **0/400** files with zero ERROR nodes (0 crashes, 0 timeouts).
- Language detection: extension `.dart` → `language-detection.ts`
- Wired in: `engine.ts getAnalyzer` → `RealDartAnalyzer`

### Canonical vocabulary + complete-surface update (2026-10-18)

This document predates the owner ruling that made Dart's applicable surface "all out of all". The
following deltas are COMMITTED CODE with fixtures and instruments; where the older tables below
disagree with this block, this block is the current state and the older rows are history:

| construct | now emits | pinned by |
|---|---|---|
| `with` mixin application (`extends A with M`, `class B with M`, `class C = Base with M1, M2`, enhanced enum `with`) | **`mixes_in`** (was `uses{isMixin:true}`), one row per mixin, `metadata.isMixin`, `evidenceClass: structural` | `validation/m14/fixtures/dart/mixes-in` |
| mixin `on` constraint (`mixin M on Base`) | **`references{isMixinOn, typePosition: "mixin_on_clause"}`** (was `extends{isMixinOn}` — an `on` clause inherits nothing) | `dart/mixes-in` boundary 3 |
| `part 'x.dart'` / `part of 'lib.dart'` / **named `part of my.lib;`** | **`part_of{partRole: "library"|"part", isNamedLibrary?}`** (was `imports{isPart,isPartOf}`; the named form emitted NOTHING); target is the resolved project-relative path, or the declared library NAME for the named form; an unresolvable specifier publishes no row | `dart/part-of-roles`, `dart/part-of-named`, `dart/part-of`; truth walk `script/m14/oracles/dart-part-of.ts` (+ 7-case contract check `script/m14/dart-part-of-verify.ts`, NOT yet admitted to the differential) |
| every annotation (`@override`, `@JsonKey(...)`, `@TestOn() library x;`) | **`references{relationshipType:"annotation", isAnnotation:true, annotatedKind}`** from the annotated DECLARATION to the annotation TYPE; 16 probed positions incl. multi-declarator fields, parameters, locals, enum constants, top-level vars/functions, and the library annotation (a child of `library_name`) | `dart/annotation-references`, `dart/library-annotation`; independent oracle in `script/m14/oracles/dart-references.ts` + `script/m14/verify-dart-references.ts` cases |
| constant-pattern tests (bare constant, `?`, `!`, relational, list/map/record collection forms) | **`uses{isConstantPattern, isPatternTest}`** (was silent unless the constant was declared in the same file) | `dart/constant-pattern-forms` (8 probed shapes) |
| pattern bindings incl. `...rest` | binding-spelled `uses` — a binding is NOT a gap (DARTGAP1 convention); `rest_pattern` was a real missing edge and now binds | `dart/pattern-bindings` |
| record literal / record type | RULED: a literal declares nothing (no symbol, no `contains`; reads already published). The typedef-containment half of DARTGAP3 was RULED 2026-10-18 as well: a record typedef's field names are not declarations, so no `contains` is owed — the earlier "BLOCKED on the paired differential.ts change" sentence outlived the ruling, and the differential now compares `contains` with its own oracle anyway | `dart/record-literal`; `script/m14/spec/dart-completeness.json` DARTGAP3/DARTGAP4 |
| receiver ownership | **`metadata.owner`** (exact CLASS-LIKE type the receiver is statically known to have) + **`metadata.ownerEvidence` ∈ {param, field, annotation, assignment}** on `calls`/`uses` — the channel `src/ast/member-owner-resolution.ts` resolves through; additive, target spelling unchanged. A type this file declares as a MIXIN / EXTENSION / TYPEDEF is NOT class-like to that resolver, so it is never emitted as an owner (an owner the resolver cannot accept makes it withdraw the row's binding); a type declared OUTSIDE the file keeps its owner (that is the external-owner case the channel exists for) | `dart/receiver-owner-metadata` (incl. the typedef/mixin absences), `dart/catch-clause-types` |
| typed catch clause (`on MyErr catch (e)`) | records the written exception type for every bound name, so `e.mark()` spells `MyErr.mark` instead of a bare leaf | `dart/catch-clause-types` |
| **container element types (`List<T>` etc.) and untyped for-in** | an UNTYPED `for (e in xs)` over a container whose ELEMENT type is WRITTEN (`List<Repo> xs`) types `e` for the body — `e.load()` spells `Repo.load`, evidence class `annotation`; `dynamic` is the ABSENCE of a type and never becomes an owner | `dart/receiver-element-types` |
| **`Map<K,V>` views (depth task-18)** | both written type arguments are read: `for (v in m.values)` types `v` from **V** (second argument), `for (k in m.keys)` from **K** (first). The pinned grammar puts the view selector as a SIBLING of the iterable identifier (`selector > unconditional_assignable_selector > identifier`), so the link is read by a subtree scan, not a direct-child field | `dart/receiver-element-types` (mapViews + pre-fix bare-leaf forbids) |
| **namespace citation claims (task-26, DEFAULT ON)** | the claims are enabled on every run since the final pass; `BB_DART_CITATION=0` OPTS OUT, and the opt-out output is byte-identical to the pre-flip output beyond the claim keys. A claimed row carries `metadata.languageNamespace = [<name>]` + `metadata.languageNamespacePolicy = "strict-absent"` when its bare target is an EXACT committed `DART_SDK_CORE` name (`script/m14/citations.ts`), for (a) annotation rows and (b) CAPITALIZED type-shaped targets only (lowercase vocabulary entries such as `target` are ordinary member names). The arbiter verifies the claim against the committed list (extOK, `verifiedBy: namespace`) and strict-absent makes it fall through where the run declares the target — never resolved, never merging into another column. Measured on the same population before/after the flip: proxicall unresolved 278,267 → 46,621, extOK 395,932, unresolved `references` 230,236 → 302, `extFAIL` 0 and every counted failure column unchanged; literal vocabulary copy with a drift probe (`script/m14/dart-citation-fixtures.ts`) | `dart/citation-claims` (default-state pin: claims PRESENT), `script/m14/dart-citation-fixtures.ts` (opt-out identity + drift + narrowing), `validation/m14/measurements/dart-citation-default-2026-11-27.json` |
| **`super.<member>` value reads** | **`uses`** to the DECLARING base (`super.count` → `uses Base.count`, `metadata.qualifier:"inherited"`/`super`; a getter is a member like any other). `super.count` parses as `(super)(unconditional_assignable_selector identifier)` with NO `selector` wrapper, and the read arm only ran on `selector` — so the whole shape was dropped (612 occurrences / 225 proxicall files, 2,813 / 643 flutter files). A plain `super.x = v` is a WRITE and stays silent; `super.x += 1` reads. A call keeps its `selector` wrapper and was already correct | `dart/super-member-reads` |
| **construction spellings** | `Foo.new()`, `Foo<int>.new()`, `Foo<int>.named()`, `final f = Foo.new;` → **`instantiates`** naming the CLASS; `new`/`named` never become `uses`/`calls` leaves. `Foo<int>.new()` is recovered from the grammar's `relational_expression … dot_shorthand` shape | `dart/constructor-spellings` |
| **dot shorthand** | `Color c = .red;` → `uses Color.red`; `Box b = .fromRGB(1,2,3)` → `instantiates Box` when `Box` declares that named constructor, else `calls Box.fromRGB`; `.make()` with a static method → `calls Box.make`; switch-expression and `<Box>[.fromRGB(...)]` forms read the declared/collection type. Context comes from the declared type, a named/positional parameter type of the callee, a single-type-argument collection literal, a switch expression's declared type, or the generic-head recovery | `dart/dot-shorthands` |
| **conditional import/export alternatives** | one `imports`/`exports` row per CONFIGURED URI: the default `uri` plus every `configuration_uri > uri` alternative, mirrored by the `dart-imports` oracle | `dart/conditional-imports` |
| **cast- and `is`-promoted receivers** | `(api as Api).load()` and `if (api is Api) api.load()` spell `calls Api.load`; promotion is tracked per branch (then/else/`is!`/else-if/while) and stops at the branch boundary, so a read outside the test stays bare | `dart/cast-typed-receivers`, `dart/type-promotion` |
| **inherited bare member reads** | `class Child extends Base { run() => count; }` spells `uses Base.count` by walking in-file ancestry (extends/implements/mixes_in) and, when available, the project index's `typeBases`/`typeMembers`; `metadata.qualifier:"inherited"`, `inheritedFrom` | `dart/inherited-member-reads` |
| **cascade receivers** | `..add(x)` / `..count` are qualified by the cascade's receiver type when it is a simple value or construction (`List.add`, `Sink.transform`); a call-result or `dynamic` receiver keeps the bare leaf with its cause | `dart/cascade-receivers` |
| **extension methods** | `a.extra()` with `extension ApiX on Api` spells `calls ApiX.extra` (`metadata.qualifier:"extension"`), resolving through in-file extensions and the project index's extension members; ambiguous extensions are refused rather than guessed | `dart/extension-method-targets` |
| **method-parameter receivers** | the type written in a METHOD parameter types the receiver (`void run(Api api) { api.load(); }` → `calls Api.load`, `meta.ownerEvidence:"param"`). Before the fix the type reader was handed the `method_signature` WRAPPER and returned nothing, so every method parameter in the language was untyped while top-level function parameters worked. Also covers nullable parameters, constructor parameters, and second/third parameters | `dart/method-parameter-receivers` |
| **type-parameter bounds** | a parameter typed by a TYPE VARIABLE resolves through its written bound: `T extends Api` makes `t.load()` = `Api.load` (bound chains are followed; a variable with no bound stays cut) | `dart/method-parameter-receivers`, `dart/generic-bound-receivers` |
| **null-assertion receivers** | `a!.load()` and `a!.size` keep `a`'s declared type — the `!` selector is transparent in the invocation chain AND the read arm; `h.next!.load()` types through the intermediate FIELD (`Api.next` is `Api?`) | `dart/null-assertion-receivers` |
| **mixin `on` / extension `on` as resolution bounds** | inside `mixin M on Api` or `extension X on A`, `this.member` and a bare `member` resolve to the ON type's member (`Api.load`, `A.size`, `qualifier:"inherited"`, `inheritedFrom`). The clause stays a `references` edge — it is never an `extends`/`mixes_in` edge. Unnamed extensions resolve under their synthesized owner (`unnamed_extension_<OnType>`) | `dart/mixin-on-receivers`, `dart/extension-this-receivers` |
| **super parameters** | `Child(super.x)` constructs the superclass implicitly and publishes `instantiates Base` (`isSuperParameter`), the same fact as the explicit `: super(1)` initializer; the parameter is not a member, so no `contains`/`uses` row | `dart/super-parameters` |
| **inline case bindings** | a pattern binding in an inline `switch` case, an inline `if (o case int n)`, or a `switch` expression arm publishes the family's binding spelling (`inlineCase\0a`) — an inline case body is not a `block`, so the bindings had never entered the scope set and their reads published the plain name | `dart/switch-case-bindings` |
| **top-level variable classification** | each top-level declaration is classified from its OWN modifier window: `late int x` and `var w` are `variable`, `final y`/`const z` are `constant`, and `isFinal`/`isConst`/`isLate` are per declaration. Before the fix the modifier scan read the `program` parent, so one `final`/`const` anywhere marked EVERY top-level variable final+const | `dart/top-level-variables` |
| **awaited futures (depth task-18)** | `final repo = await pending;` with `Future<Repo> pending` types `repo` as **Repo** — the awaited value's type is the future's written type argument. The grammar wraps await in `unary_expression > await_expression` (probed); the binding is resolved in a BODY PREPASS because a child-local write cannot reach sibling statements | `dart/receiver-element-types` (awaitRepo + pre-fix bare-leaf forbid) |
| annotated typedef (`@A typedef F = …`) | annotation parses INSIDE the `type_alias` wrapper and publishes `references{annotatedKind: "type_alias"}` | `dart/annotation-references` |
| type-qualified vs alias-qualified annotations | `@TestFor.lint()` names the TYPE `TestFor` (member selects a named constructor); `@_i1.TestFor()` names the LEAF `TestFor` — the import-alias table decides, both sides derive it | `dart/annotation-references`; synthetic check in `script/m14/verify-dart-references.ts` |

The pinned grammar has exactly ONE annotation node (`annotation`); references to `marker_annotation`
elsewhere in this file are Java's node and are history. The relationship counts in the tables below
were measured before this wave and are NOT updated by it; the current whole-population baseline — per
project, per label, with the cause buckets — is
`validation/m14/measurements/dart-whole-population-2026-11-27.json`, produced by
`incoming-gate.ts dart dart 0 --repo=proxicall --index`, and the cause rules are the analyzer's
`classify*Cause` section quoted under **Resolution** below. (This paragraph used to cite
`DART-RESOLUTION-CLASSIFICATION.md` and `DART-APPLICABLE-SET.md`; neither file has ever existed in the
tree, and a citation to a page that cannot be opened is not evidence.)


## Symbol contract

| Field | Supported? | How extracted (AST node/field) |
| --- | --- | --- |
| name | ✅ | `class_definition`/`enum_declaration`/`extension_declaration` → `name` field; `mixin_declaration` → direct `identifier` child (no name field in the grammar); `type_alias` → first `type_identifier`; `function_signature`/`getter_signature`/`setter_signature` → `name` field (digging through `method_signature` wrappers); `initialized_identifier`/`static_final_declaration` → `identifier`; constructors → `constructor` (named segment in metadata) |
| kind | ✅ | class → Class; mixin → Mixin; extension → Extension (unnamed `extension on T` named after the target type); enum → Enum + `enum_constant` → EnumMember; typedef → TypeAlias; method → Method; getter/setter → Property; field → Property (in class scope) / Constant or Variable (top level: const/final → Constant); top-level function → Function; constructor → Constructor |
| qualified/container name | ✅ | `scope` = enclosing chain joined; `ownerName`/`ownerKind` from nearest class-like scope (class/mixin/extension/enum) |
| range (start/end line + column) | ✅ | `node.startPosition`/`endPosition` via `nodeToRange`; methods extend to the sibling `function_body` |
| parameters | ✅ | `formal_parameter_list` → `formal_parameter`/`optional_formal_parameter`/`named_formal_parameter`/`default_formal_parameter`/`constructor_param` (`this.x` → `x`) — recorded, never symbols |
| returnType | ✅ | `return_type` field / `void_type` / first `type_identifier` before the name field (`Future<void>` → `Future`) |
| documentation/comments | ✅ | preceding `documentation_comment`/`comment` nodes, skipping `annotation` siblings between the doc comment and the declaration (the pinned grammar has no `marker_annotation` — that node is Java's); markers stripped via pure-String helpers |
| complexity metrics | ✅ | `complexity` on methods/functions (branching nodes counted iteratively) |
| syntax errors | ✅ | ERROR/missing nodes surfaced by the engine pipeline; reported as `parseErrors` in the differential |
| decorators/attributes | ✅ | `annotation` nodes → `decorators` payload metadata, AND a `references{isAnnotation}` relationship to the annotation type (three positions: child of the declaration, sibling inside `class_body`/`program`, child of `library_name`) |
| generics | ✅ | `type_parameters` on classes → `genericParameters` metadata; `List<int>`, `Map<String, int>.from` parsed via `type_arguments`/`constructor_invocation` |

## Relationship ontology

**One row per kind of the canonical 14-value register** — what each means IN DART, not in general. The register is fixed by `src/ast/types.ts:91-197` and its order is the table's order: calls · extends · implements · uses · imports · exports · contains · references · overrides · instantiates · decorates · renders · mixes_in · part_of. The counts are a
2,735-file deterministic stride sample across five repositories (600 each from
`proxicall`, `riverpod`, `flutter-packages`, `dart-sdk`, plus all 335 of
`dart-http`), measured through the production entry point `parseFile` by
`validation/m14/fixtures/dart/census.ts`. The BEFORE column is the same 2,735 files
against the pre-M14 analyzer under the same harness, so every delta is measured
rather than argued. **The pre-M14 analyzer is pinned to a commit, not to `HEAD`** —
`git show 8286c7391:src/ast/real-dart-analyzer.ts`, 3,087 lines, the parent of the
commit that added `references` (86a27dcb4) and 410 lines shorter than the 3,497-line
file at this branch's head. `HEAD` is the wrong reference here and always was: it
moved. `8286c7391` contains no `references` emission at all — the string occurs once
in the file, in a comment on line 1699 — which is what makes it the BEFORE and not a
near neighbour.

**Both runs use `BB_DART_CONC=1`, and that is not a default — it is a requirement.**
The file set is deterministic; the result is not, at concurrency above 1. Measured
over the same 1,000 files with the same analyzer at `BB_DART_CONC=6`, two runs gave
36,550 and 36,503 symbols and 124,772 and 124,638 relationships, with every affected
label LOWER in the second run; at `BB_DART_CONC=1` the same two runs are identical to
the row. The engine prints `[BB-PARSE-ERR] … memory access out of bounds` on some
file-parses under concurrency (twice in ~5,500 file-parses, never at concurrency 1),
so the loss is a failed parse inside the WASM parser, not arithmetic in the census.
`parseFile` is shared machinery; see §Shared-machinery needs.

| Relationship type | Emitted? | How resolved | Confidence model |
| --- | --- | --- | --- |
| calls | ✅ yes | `selector` + `argument_part` → the leaf callee (a selector chain reduces to its last identifier: `obj.method()` → `method`, `Future.delayed(…)` → `delayed`); source = the enclosing function/method/constructor leaf, derived from the signature that precedes the `function_body` sibling; a cascade (`..increment()`) is the cascade selector's leaf; global builtins (`print`, `assert`, `identical`) and Object-leaf methods (`toString`, `hashCode`, `runtimeType`, `noSuchMethod`) are filtered; `metadata.owner` + `metadata.ownerEvidence` ride the row when the receiver's type is statically known (`src/ast/member-owner-resolution.ts`) | 0.9 |
| extends | ✅ yes | `superclass` → its first `type_identifier`; a mixin-application class (`class A = Base with M;`) takes its base from the first resolved heritage node of the `mixin_application` (`real-dart-analyzer.ts:4120-4130`); a mixin `on`-base is deliberately NOT this edge — it is `references{isMixinOn, typePosition:"mixin_on_clause"}` | 1.0 |
| implements | ✅ yes | `interfaces` → each `type_identifier` | 1.0 |
| uses | ✅ yes | a VALUE was read, through four distinct surfaces: (1) FIELD/MEMBER READ — a `selector` WITHOUT its own `argument_part` (`obj.method` tear-off, `this.count`, `C.total`, `a?.value`); a called member is a `calls` edge and never this one; a `qualified` name under a `constant_pattern` is the same read parsed the other way round and carries `isConstantPattern`; (2) BARE IDENTIFIER on a declared member of the enclosing type, gated on resolution AND on the name not being locally bound, `isBareRead`; (3) TEMPLATE INTERPOLATION — each identifier in `${…}`, `isLocalRead` (a local DECLARATOR suppresses it, a PARAMETER does not); (4) constant-pattern tests in all their forms, `isPatternTest`. Mixins are NOT here since 2026-10-18 — they are `mixes_in` | 0.9 for (1), (3), (4) · **0.6** for (2) the bare read |
| imports | ✅ yes | `import_specification` → the project-relative FILE path the specifier names when the checkout can answer, else `${uri}:*`; the parsed directive list is also published on the payload channel `import-site: ImportInfo[]` | 1.0 |
| exports | ✅ yes | `library_export` → module leaf → exported uri; payload channel `export-site: ExportInfo[]` | 1.0 |
| contains | ✅ yes | derived from `ownerName` over the symbol table in a single pass — class / mixin / extension / enum members | 1.0 |
| references | ✅ yes | every `type_identifier` in a type position that no other label already publishes, gated on the name binding to a type this run can SEE (same file always; `projectIndex.typeKinds` when an index is supplied). Three mention shapes ride the same label with their own flags: an annotation mention (`isAnnotation`, `annotatedKind`), a mixin `on` constraint (`isMixinOn`, `typePosition:"mixin_on_clause"`), and a type mention (`isTypeMention`, `typePosition`) | 0.95, `isTypeMention` + `typePosition` + `isIndexResolved` |
| overrides | ✅ yes | derived method matching: a method whose name matches a base-class method, with the base resolved through `extends` plus the cross-file companion | 0.8 |
| instantiates | ✅ yes | capitalization + `argument_part` selector — Dart has no `new`: `Counter(1)` → instantiates `Counter`; a `constructor_invocation` (`List<int>.filled(…)`) → the constructed `type_identifier`; a redirecting factory (`factory X.y() = X.z;`) → the redirect target type | 0.95 |
| decorates | ❌ not emitted | **0** `decorates` edges over the 33,738-file population (`validation/m14/measurements/dart-closure-arm-population-2026-10-21.json` (this artifact is no longer in the tree; the current whole-population record is `validation/m14/measurements/dart-whole-population-2026-11-27.json`), `perType.decorates.edges = 0`) and **0** `RelationshipType.Decorates` sites in the analyzer (`grep -c "RelationshipType.Decorates" src/ast/real-dart-analyzer.ts` → 0). An annotation in Dart is a `references` row from the annotated DECLARATION to the annotation TYPE — a reference, not a decoration edge (see the canonical-vocabulary table above) | — (no edge exists) |
| renders | ✅ yes | a class member whose `method_signature` → `function_signature` is named **`build`** and whose DECLARED RETURN TYPE is exactly **`Widget`** (`real-dart-analyzer.ts:4285-4290`), whose body's `return_statement` expression names a construction — `const_object_expression` / `new_expression` / `instance_creation_expression`, or a bare `identifier` FOLLOWED BY a `selector` (`T()`) — whose first character is UPPERCASE, which is the component test (`:4326-4337`); source = the enclosing CLASS, target = the rendered component's name; `metadata.isRenderHost`, `renderHost:"build"`, `renderTarget` | 0.9, `evidenceClass: usage_contextual` |
| mixes_in | ✅ yes | one row per APPLIED mixin, from all three grammar shapes: a `mixin_application_class` (`class A = Base with M1, M2;`, `real-dart-analyzer.ts:4131-4145`), a superclass `with`-clause (`class C extends B with M`), and a `mixins` node directly on the class (`class C with M`, an enhanced enum's `with`) — the second and third are one branch at `:4215-4230`, whose `superclass` first / direct-child second order is what separates them. Names are resolved ALIAS-FREE through `resolvedHeritageNodes` (the `_i2.M` leak fix), and `metadata.isMixin` rides every row | 1.0, `evidenceClass: structural` |
| part_of | ✅ yes | `part_directive` (`part 'x.dart';`) and `part_of_directive` (`part of 'x.dart';`, and the NAMED `part of my.lib;`) — `real-dart-analyzer.ts:1811`. Target = `targetOf(uri)`, the resolved project-relative path; **an UNRESOLVABLE specifier publishes NO row** (`:1808-1810`, `:1842`), because an edge naming a specifier string is the `:*` shape this label exists to stop publishing. The named form targets the declared library NAME whitespace-stripped, which is the module symbol's own name (`:1823-1835`). **`metadata.partRole` is MANDATORY on every row and says which direction the directive writes: `"part"` for `part_of_directive` (this part file → the library it belongs to), `"library"` for `part_directive` (this library → the part file it lists)** (`:1804-1805`, `:1849`); the named form additionally carries `isNamedLibrary: TRUE` (`:1832`), and the `part` directive also rides the payload channel as `ImportInfo{…, isPart: true}` (`:1841`), which is a directive record and NOT the stored edge | 1.0, `evidenceClass: import_based` |

**Measured counts per kind.** The claim table above states the SHAPE of each claim; the numbers are
here so a claim and a count are never mistaken for each other. Two populations, never mixed: the
**stride sample** is 2,735 deterministic files across five repositories (the counts this page has
carried since the M14 ontology wave, with the pre-M14 analyzer at `8286c7391` as BEFORE), and the
**population** is the full 33,738-file chunked arm over six repositories, whose tiling and closure are
committed in `validation/m14/measurements/dart-closure-arm-population-2026-10-21.json` (this artifact is no longer in the tree; the current whole-population record is `validation/m14/measurements/dart-whole-population-2026-11-27.json`) (edges
3,977,705, closure EXACT, `amb(kind)` reported beside and never added).

| Relationship type | Stride sample (2,735 files) | BEFORE (2,735 files, `8286c7391`) | Population (33,738 files) | Resolved on the population |
| --- | --- | --- | --- | --- |
| calls | 43,042 | 43,044 | 672,107 | 334,154 |
| extends | 4,730 | 4,730 | 36,850 | 20,598 |
| implements | 758 | 758 | 12,398 | 8,717 |
| uses | 110,679 | 110,762 | 1,398,263 | 340,748 |
| imports | 10,657 | 10,657 | 103,317 | 39,230 |
| exports | 302 | 302 | 2,026 | 1,733 |
| contains | 119,515 | 119,534 | 696,132 | 696,132 |
| references | 5,265 | 0 | 597,225 | 197,270 |
| overrides | 90,352 | 90,352 | 288,840 | 273,191 |
| instantiates | 18,374 | 18,374 | 155,429 | 66,179 |
| decorates | — | — | **0** | 0 |
| renders | not measured on this sample | — | 5,142 | 481 |
| mixes_in | not measured on this sample (was `uses{isMixin:true}`) | — | 7,763 | 5,540 |
| part_of | not measured on this sample (was `imports{isPart,isPartOf}`) | — | 2,213 | 2,038 |

The three kinds added after this sample are marked rather than back-filled: their counts come from the
population run, and putting a population number in a sample column is the one thing this table must
never do.

Total relationships on the sample: **403,674** after, **398,513** before —
+5,265 new `references`, −104 net from the R7 filter. Those two deltas account for the
whole difference: 398,513 + 5,265 − 104 = 403,674, and every other label's count is
identical in the two runs.

The R7 rows are **106**, not 104, and the difference is not an error: the filter
shares its loop with the dedup, and two of the 85 `uses` rows it drops were duplicates
the dedup was discarding anyway. Per label, BEFORE: 85 `uses`, 19 `contains`, 2
`calls`. AFTER: **0**, with `symbolsNamedUnknown 0` — no sampled file publishes a
symbol named `unknown`, because `keepSymbol`'s universal denylist rejects the name for
every language, so every one of those 106 rows was an endpoint nothing could bind.

### The tenth type: `references`

The rule in one line: **`X references T` iff the declaration `X` names the type
`T` in a type position, and `T` binds to a type declaration this run can see.**

Both clauses are needed and they fail independently.

**The mention is a parse fact.** In this grammar `type_identifier` is the node the
parser builds for a type name and never appears where a value identifier appears,
so "this names a type" needs no capitalization heuristic and no shape guess. The
parent-position inventory that decided which positions publish is measured, not
recalled — `validation/m14/fixtures/dart/type-position-probe.ts` walks the same
corpus and prints it: 75,769 type mentions outside heritage clauses across the
1,000-file sample, led by `getter_signature` 17,274, `formal_parameter` 14,292,
`type_arguments` 13,201, `function_signature` 6,709, `declaration` 3,312,
`initialized_variable_definition` 3,188, `type_cast` 1,833, `type_test` 910,
`try_statement` 215 (an `on T catch`), `type_bound` 59, `type_alias` 78,
`qualified` 646 (the leaf of `prefix.Type`), and 21 further positions — **33 positions
in all**, which is every one the probe found rather than a top-N cut: the JSON carries
`top(positionCounts, 40)` and the map holds 33 entries, so the cap never bound. An
earlier version of this sentence said "28 further positions", implying 40 and matching
neither; the 40 is the instrument's cap and it had been read as a count.

**The binding is not a parse fact, which is why the label is gated.** 3,460 of
those 75,769 mentions (4.57%) name a type the same file declares. The other 95.43%
name `String`, `Widget`, `Future` — real types, in `dart:core` and the Flutter SDK,
declared in files a per-file run has not read. Publishing them would make the label
mostly a list of SDK type names at roughly 22× the edge count, and every one of
them an endpoint no symbol in the index can bind. **So the unresolvable majority is
deliberately unread, and the number is stated here rather than left to be found
downstream.**

Positions that are NOT published, each with its reason:

| Position | Why not |
| --- | --- |
| `superclass`, `interfaces`, `mixins`, `mixin_declaration`, `mixin_application` | heritage already publishes `extends` / `implements` / `uses`; a second label for one fact is a double count |
| `new_expression`, `const_object_expression`, `constructor_invocation`, `redirecting_factory_constructor_signature` | construction already publishes `instantiates` |
| `type_parameter` | `class Box<T>` DECLARES a type variable; a mention of `T` resolves to the variable, refused by `isTypeParameterShadowed` |
| `ERROR` | nothing inside a parse-error region is a fact about a well-formed program |

Three further refusals are not about positions but about names:

- `dynamic` — Dart's IMPLICIT type, the absence of a declared type rather than a
  dependency on one. It is spelled as a type name, so it needs the explicit
  exclusion the fixture pins.
- a self-reference — an UNNAMED extension (`extension on String {}`) is published
  under its TARGET TYPE's name, so without this rule it publishes
  `String references String`. An UNNAMED extension is also kept out of the
  visible-type set for the same reason: admitting it would make every mention of
  `String` in the file resolve to this file's extension.
- a name no visible type answers to — the gate itself.

Source attribution is the lane's existing rule for a non-function context
(DARTD8/DARTD9): the innermost PUBLISHED declaration that mentions the type. A
member's own signature; a type's own declaration (including a `typedef`'s aliased
type and an extension's `on` clause); the FILE for a top-level mention, by the
file's base name — the same convention `calls` and `instantiates` already use. Two
attribution shapes are set by the GRAMMAR rather than by the text, and both are
measured:

- a **LOCAL FUNCTION** is not a published symbol (`local_function_declaration >
  lambda_expression > function_signature`), so its type mention folds into the
  function that encloses it. Publishing the local function's own name would make the
  SOURCE endpoint a symbol nothing can bind.
- an **expression-bodied member** is not always a method: tree-sitter-dart resolves
  `foo() => Bar(...)` to `method_signature > constructor_signature`, so the source
  is the family name `constructor`, the same name `contains` gives that symbol. The
  two labels have to agree on a constructor's identity or a graph cannot join them.

The fixture that holds all of this is
`validation/m14/fixtures/dart/type-references.dart` — 14 expected rows and 15
forbidden ones, each forbid naming a shape where a plausible widening either
double-counts another label or claims a mention the source does not make.

### Defects found and fixed while establishing this lane's numbers

Four, all in this lane's own code, all found by measurement rather than by reading.
Three were found in code this wave wrote; the fourth is in the census harness this
lane also wrote, and it is the one that had been quietly mis-reporting.

1. **The type-variable gate never fired for a CONSTRAINED type variable.**
   `isTypeParameterShadowed` compared `type_parameter.text` against the mentioned
   name, and a `type_parameter` node's text SPANS ITS BOUND — `class Box<T extends
   Wallet>` is one node whose text is `"T extends Wallet"`. So the comparison never
   matched any generic with a bound, which is the common case. On a 9-line
   reproduction whose file also declared `class T {}`, the analyzer published
   `Box -> T`, `get -> T` and `put -> T`: three edges that RESOLVE, at the wrong
   declaration, because inside `Box` the name is the type variable. Fixed by reading
   the parameter's `type_identifier` child instead of its text, on both the analyzer
   side and the oracle side. **Corpus effect: 0 rows** — 2,735 files contain no
   constrained type variable whose name is also a declared type in the same file, so
   this is a reachable defect with no corpus incidence, and the fixture
   (`class Shadowed<T extends Shadowed>` beside `class T {}`) is what holds it.
2. **The oracle read three shapes the analyzer does not.** A corpus agreement run at
   150 files per repository disagreed on 19 of 1,210 rows, and every one of the 19 was
   the ORACLE's reading, never a fabricated analyzer row:
   - it named a local function as the source (13 rows, all inside closures in
     `material_ui/test/dropdown_menu_test.dart`);
   - it did not treat a class ALIAS as a type declaration (`class SuperC = S with M;`
     puts the name inside `mixin_application_class`, so a `name`-field read sees no
     class at all — 2 rows);
   - it tested for a constructor signature before descending the wrapper, so it
     missed every expression-bodied member the grammar calls a constructor (3 rows).
   After the fixes: **1,203 of 1,203 rows agreed over the same 799 files, 0 missing,
   0 unexplained.** Each fix is pinned by a case in the battery.
3. **The census reported a capped counter as a total.** `unknownEndpoints` was one
   array used both as the counter and as the capped example list, and the report read
   `.length` off it while the pushes stopped at 40 — so every run whose true count
   exceeded the cap printed exactly `40`. That is how a 2,351-file measurement came to
   be quoted as 40 when the true figure is 239. Fixed by separating the counter from
   the sample list, and the count is now reported per label as well, because "106
   rows carry the literal" and "which labels" are two questions.
4. **A named-constructor leaf call can name the placeholder** — the R7 defect, above.
   106 rows on the 2,735-file sample, 239 on proxicall's full tracked set.

### The one type that was missing is not the only defect the census found

`references` was believed missing and was. Two further defects surfaced while
establishing the baseline, and both are in this analyzer:

1. **106 relationships carried the placeholder literal `unknown` as an endpoint**
   (M60 rule R7), on the 2,735-file sample: 85 `uses`, 19 `contains`, 2 `calls` —
   and 239 rows on proxicall's full 2,351-file tracked set (154 `uses`, 68
   `contains`, 17 `calls`). Two constructions produce them, and both are the same
   shape at the leaf:
   - a selector chain reduced to its leaf, where the leaf of a constructor call on a
     capitalized type is the named constructor's segment and the segment is the word
     `unknown` — `ApiError.unknown('Data transformation failed: $e')`,
     `proxicall/lib/services/api/api_response.dart:172`;
   - a same-named enum constant read through its type —
     `enum SegmentType { …, unknown, … }` in
     `proxicall/lib/models/nms/user_segment.dart:37`, read at line 60 and 82.
   After the filter: **0**, measured on both sample sets.
   The alternatives were each worse: `map calls ApiError` claims a call is a call
   OF the type, and promoting the row to `instantiates` would extend DT-A's
   in-file named-constructor evidence to a cross-file guess. The edge goes, which
   is what R7 prescribes — the honest state is absence, not the string `unknown`.
   **What it costs is measured rather than assumed:** all 106 targets named symbols
   that the store never receives, because `keepSymbol`'s universal denylist
   (`src/ast/pool-worker.ts`) drops the name `unknown` for every language, and the
   census counts 0 surviving symbols named `unknown` in the same sample. So the
   graph loses nothing; the edges pointed at nothing. The price that IS real is one
   declaration: `user_segment.dart`'s enum constant is named `unknown`, it loses any
   edge to it, and it had none before the filter either.
   The one cost outside the analyzer is in the DIFFERENTIAL, and it is a supervisor
   item: the oracles still derive such rows (measured 9 per 525 files,
   `validation/m14/fixtures/dart/r7-truth-cost.ts`), and the harness matches on
   (label, target), so every one it samples now reads MISSING. See §Shared-machinery
   needs below.
2. **`references` was the only one of the ten types the differential does not
   compare** — see DERIVATION below.


## Verdicts, one per relationship type (M14 ontology wave)

Each of the ten types carries exactly one verdict. **There is no RULED type in this
lane any more**: all ten are emitted, so the arbiter has nothing left to rule and
the falsifiable-ruling machinery is vacuous here. That is a statement about the
measurement, not a preference — the counts in the table above come from production
`parseFile` over 1,000 corpus files, and a type with a non-zero count cannot be
ruled.

| Type | Verdict | Count (2,735 files) | Evidence |
| --- | --- | --- | --- |
| calls | EMITTED | 43,042 | production `parseFile`, `BB_DART_CONC=1`, sample files listed in the census JSON |
| uses | EMITTED | 110,679 | same |
| contains | EMITTED | 119,515 | same |
| imports | EMITTED | 10,657 | same |
| references | EMITTED | 5,265 | same; `type-references` fixture (14 expect / 15 forbid) + lane oracle at 100.0% (1,203/1,203 rows) over 799 corpus files |
| exports | EMITTED | 302 | same; arbiter `firing-check.ts --files 400 dart` independently reports 10/10 with 9 `exports` edges — see *the supervisor's arbiter reads 9/10 at n=120* |
| extends | EMITTED | 4,730 | same |
| implements | EMITTED | 758 | same |
| overrides | EMITTED | 90,352 | same |
| instantiates | EMITTED | 18,374 | same |

Corpus: `proxicall` (600 of 2,351 tracked, stride 3), `riverpod` (600 of 1,295,
stride 2), `flutter-packages` (600 of 4,033, stride 6), `dart-sdk` (600 of 25,734,
stride 42), `dart-http` (all 335). Sampling is a deterministic stride over
`git ls-files '*.dart'` sorted, per repository — no randomness, so a reviewer
reproduces the same 2,735 file set from a clean corpus.

### How many files each type fires in, over the same 2,735

A count says a type exists; a file count says how widely. `census.ts` wrote only
six example files per type and that field is capped at six **in iteration order**,
so all sixty examples were `proxicall` files — which made `exports` look like a
single-repository edge when it is not. The census now carries an uncapped per-type
file set, so the breadth is measured rather than sampled:

| Type | edges | files carrying it | % of 2,735 | repos | spread (proxicall / dart-http / riverpod / flutter-packages / dart-sdk) |
| --- | --- | --- | --- | --- | --- |
| calls | 43,042 | 2,310 | 84.5% | 5/5 | 532 / 299 / 533 / 515 / 431 |
| uses | 110,679 | 2,373 | 86.8% | 5/5 | 561 / 273 / 546 / 526 / 467 |
| contains | 119,515 | 1,696 | 62.0% | 5/5 | 441 / 96 / 435 / 371 / 353 |
| imports | 10,657 | 2,461 | 90.0% | 5/5 | 578 / 315 / 583 / 575 / 410 |
| references | 5,265 | 911 | 33.3% | 5/5 | 242 / 47 / 267 / 203 / 152 |
| exports | 302 | 104 | 3.8% | 5/5 | 18 / **54** / 12 / 11 / 9 |
| extends | 4,730 | 1,218 | 44.5% | 5/5 | 348 / 58 / 363 / 279 / 170 |
| implements | 758 | 307 | 11.2% | 5/5 | 116 / 39 / 38 / 44 / 70 |
| overrides | 90,352 | 1,100 | 40.2% | 5/5 | 321 / 56 / 348 / 266 / 109 |
| instantiates | 18,374 | 2,032 | 74.3% | 5/5 | 516 / 254 / 508 / 460 / 294 |

**Every one of the ten fires in all five repositories, so no verdict above rests
on a single corpus.** Two rows are worth reading closely. `exports` fires in 104
of 2,735 files (3.8%), which is the edge-side counterpart of the 2.0117%
node-side base rate below, and its largest share is `dart-http` — the one
repository in the sample that is entirely library code, where a `lib/` entry point
is what carries an export. And `exports` is the only type whose largest
repository is not `proxicall` or `riverpod`, which is the same fact the capped
example list was hiding.

`contains` is the one type that does NOT approach its ceiling: 1,696 of 2,735
files, 62.0%. A first draft explained the missing 1,039 as "scripts, `part`
fragments and generated files with no declaration of their own" — a plausible
sentence, and not a measurement. `validation/m14/fixtures/dart/zero-contains-probe.ts`
now characterizes the population from node types instead, and the accounting
closes to 1,039 with **no unexplained remainder**:

| shape | files | what it is |
| --- | --- | --- |
| no declaration node, no directive | 882 | nothing for `contains` to point at |
| declaration nodes, all member-less | 96 | 211 empty `class_definition`, 28 `type_alias`, 10 `mixin_declaration`, 3 `extension_declaration` — an empty class genuinely contains nothing |
| directives only (`library`/`part`/`part of`) | 51 | 89 `part_directive` + 22 `part_of_directive` + `library_definition` nodes; a `part` fragment declares nothing of its own |
| declaration WITH members | 5 | the structural fallback and one parse error — the only row where an edge *should* exist and does not |
| parse error, no declaration | 5 | 9 ERROR nodes across the population |
| **total** | **1,039** | the instrument's four mutually exclusive shapes are 882 + 101 + 51 + 5; the 101 splits 96 member-less + 5 with members, and the five rows above are that refinement |

The fourth row is the one that mattered, because it is the only row where an edge
*should* exist and does not. All five were checked against production `parseFile`
rather than argued about. Four return `fallback=true` with symbols that carry no
`kind` and a `calls` row from the regex extractor; the fifth is a 35-byte
`ERROR`-bearing parse case:

```
native_cupertino_bindings.dart  1,075,261 B  fallback=true  symbols=6    rels={calls:24}
ok_http/.../jni/bindings.dart   1,192,087 B  fallback=true  symbols=1    rels={calls:10}
google_fonts_lite.dart          1,873,498 B  fallback=true  symbols=1061 rels={calls:1}
dartfuzz_type_table.dart       11,723,071 B  fallback=true  symbols=0    rels={}
patternVariableDeclaration_inClass.dart  35 B  errors=1  rels={}
```

So **`contains` misses nothing the analyzer can see**: every sampled file that
declares something with a member and is under the size guard carries the edge.
The 62.0% is the label being defined over declarations, and reporting it as 100%
would be reporting the absence of a counter-example as coverage.

Two false readings were produced and caught while measuring this, both from
naming a node type nobody had checked rather than reading it off the tree. The
first hardcoded `class_member` and measured **0 of 923** declarations as having a
member; the second hardcoded `method_signature`/`field_declaration` as children of
the declaration and measured 0 again. The grammar puts members one level down,
inside `class_body` (713), `extension_body` (163), `enum_body` (12) and
`representation_declaration` (237), and a declaration's own named children are
only its name, heritage clauses, type parameters and annotations. A third reading
was wrong for a different reason — it classified from an accumulator that spanned
the whole corpus, which reported 101 files with members when 5 have them. The
probe derives the member set from the histogram it prints and classifies per file;
that is why the table above can be checked rather than believed.

Reproduce the breadth columns and the zero-`contains` accounting:

```bash
BB_DART_CONC=1 BB_DART_OUT=/tmp/c.json npx tsx validation/m14/fixtures/dart/census.ts
# -> perType.<type>.filesWith and .filesWithByRepo, plus filesWithoutContains
BB_DART_CENSUS=/tmp/c.json npx tsx validation/m14/fixtures/dart/zero-contains-probe.ts
# -> the 882 / 101 / 51 / 5 shape split, and filesWithMemberDecls = 5
```

### The supervisor's arbiter reads 9/10 at n=120, and that reading is a sample artifact

`script/m14/firing-check.ts --files 120 dart` reports:

```
9/10 fired, 8290 edges, 120/120 files
notFired: ["exports"]
```

**This file said `firing-check.ts` "is not on this branch" for six commits after that
stopped being true, and the tenth pass corrected it.** The statement was introduced at
`cdffad991` (2026-10-04 02:45), when the file was genuinely absent from
`analyzer/DART`; the base merge `3868c4411` (2026-10-04 17:12) brought it in —
`git cat-file -e HEAD:script/m14/firing-check.ts` succeeds, and
`git merge-base --is-ancestor 7c8eb5cc8 HEAD` holds. Both readings below were therefore
re-run this pass **directly from the branch's own copy**, with no staging under `/tmp`
and nothing removed afterwards, and both reproduced to the edge. The original readings
were made from a staged copy of `5a634e17e:script/m14/firing-check.ts` and are kept
because they agree; what is withdrawn is the claim about where the instrument lives.
A reader told to stage a copy will not know the committed file had moved under them, and
the second sentence here — that the remedy for item 7 is "to land that commit" — was
addressed four merges ago without this file noticing. Its own numbers at
n=120 versus n=400, same instrument, same corpus, same analyzer:

| n | fired | relationships | files | `exports` edges |
| --- | --- | --- | --- | --- |
| 120 | 9/10 | 8,290 | 120/120 | **0** |
| 400 | **10/10** | 53,252 | 400/400 | **9** |

The n=400 run prints, verbatim:

```
10/10 fired, 53252 edges, 400/400 files

lang       files       fired   rels        degraded  fired types
dart       400/400     10/10   53,252      0    calls,uses,contains,imports,references,exports,extends,implements,overrides,instantiates
```

and the n=120 run prints `dart  120/120  9/10  8,290  0` with `exports` absent from the
fired list — the supervisor's table, reproduced. `degraded` is 0 on both.

At n=400 the arbiter reports `degraded: 0`, `unknownEndpoints: 0`,
`emptySymbolNames: 0`, `emptyOrUnknownKind: 0`.

**Why 120 files cannot see an export in Dart.** `validation/m14/fixtures/dart/export-population-probe.ts`
walks the whole admitted corpus and counts `library_export` NODES on the parse tree —
a node-type count, because `export` also occurs inside identifiers, comments and string
literals and a text instrument could not tell a directive from a word:

```
corpus total .dart files: 33,753
files carrying >=1 library_export node: 679  (2.012%)
library_export nodes across the corpus: 2,040
  of those, inside an ERROR region: 1
```

At a 2.012% base rate, 120 files are expected to contain `679/33753 x 120 = 2.41`
export-bearing files, and the probability that a 120-file sample contains NONE is
`(1 - 0.0201167)^120 = 0.0873`. The probe reproduces the arbiter's own sample from the
arbiter's own rule and finds **0** export-bearing files in it — consistent with the
reading, not evidence against it. n ≥ 148 gives a ≥95% chance of at least one; at
n=400 the expected count is 8.04 and the arbiter measured 9.

**The probe's own printed sentence was wrong about this and understated the surprise.**
It printed the **per-file** non-export rate — `97.988%` — and attributed the observed 0
to it. The quantity that predicts a 0 at a sample of 120 is `(1 - p)^120` = **8.73%**,
an order of magnitude away, and the error ran in the permissive direction: 97.988% makes
a zero sound expected, so a reader skimming it would have had less reason to go and look
for the defect the 0 might have been. The probe now prints the base rate, the sample
probability and the n that reaches P(none) ≤ 5% as three separate, labelled numbers.
The numbers in the paragraph above are unchanged by the fix; only the sentence that
explained them was wrong.

**So `exports` is EMITTED and the 9/10 is the sample, not the lane.** The ruling that
was tempting here — "`library_export` is rare enough that 120 files miss it, so 9/10 is
the lane's real ceiling" — was available and would have been wrong, and it is wrong in
the direction that matters: it would have reported a shortfall on a label that fires 302
times over 2,735 files. A type's firing verdict must be taken at a sample where its
base rate can be seen; the same arbiter at 400 files is the same code reading 10/10.

The first version of this probe reached the OPPOSITE conclusion — it reported that the
arbiter's sample contained 2 export-bearing files, which would have made the 0 a real
defect — and it was wrong twice over: it sorted the whole-corpus list before striding
(`filesForLanguage` strides in construction order and sorts only the picked files), and
it filtered files over 512 KB, which the arbiter does not, admitting 33,692 of the
arbiter's 33,755 and shifting the stride from 281 to 280. Both errors changed which 120
files were measured. The corrected probe and the corpus rule it depends on are in the
file header.

The one `library_export` node inside an ERROR region corpus-wide is counted
separately above rather than folded into the base rate; it does not change the
verdict, and the analyzer's own `exports` row (302 over 2,735 files) is a count of
EDGES, measured through `parseFile`, not of nodes.

Reproduce:

```bash
BB_DART_CONC=1 npx tsx validation/m14/fixtures/dart/census.ts    # the table above
npx tsx validation/m14/fixtures/dart/type-position-probe.ts      # the position inventory
npx tsx script/m14/verify-dart-references.ts                     # 38 shapes, both sides
BB_DART_PER_REPO=150 npx tsx script/m14/verify-dart-references.ts --corpus
bun run script/m14/run-fixtures.ts --lang dart                  # 60 .dart fixtures + 9 control scripts, 69 checks
BB_MUTANT_ONLY="dart/" bun run script/m14/mutate-analyzer.ts      # 60/60 caught

npx tsx validation/m14/fixtures/dart/export-population-probe.ts # the 2.012% base rate
npx tsx validation/m14/fixtures/dart/export-firing-probe.ts     # edges on the 2 sampled files
npx tsx script/m14/firing-check.ts --files 400 dart             # 10/10, 53,252 edges
```

Both were run this pass from the branch's own copies, which the corrected paragraph
above establishes are present. **Two of the arbiter's own JSON fields are wrong on every
lane and a reader will meet both** — `analyzerDigest`
is a `MISSING:` path because it looks for `script/ast/` instead of `src/ast/`, which also
makes `analyzerStableDuringRun` vacuously true, and `types[type].files` is 1 for every
type because its map is rebuilt per file. Remedies are items 14 and 15 under
*Shared-machinery needs*. The fired count, the edge count, `degraded`, and the four
zero-safety fields are unaffected by either, which is why the readings above stand.

The incoming pass (§The incoming direction) has its own instruments, and they use a
different sample on purpose — a symbol table that is itself a stride cannot answer a
cross-file resolution question:

```bash
BB_DART_CONC=1 npx tsx validation/m14/fixtures/dart/incoming-census.ts   # the incoming tables
bun run validation/m14/fixtures/dart/object-interface-mutant.ts          # 4/4 mutants caught
bun run script/m14/verify-dart-contains.ts                               # 37 shapes
bun run script/m14/verify-dart-overrides.ts                              # 14/14 shapes exact
bun run script/m14/verify-dart-references.ts                             # 38 shapes, both sides
npx tsx validation/m14/fixtures/dart/regex-census.ts                     # 0 regexes, AST-measured
npx tsx validation/m14/fixtures/dart/regex-census.ts --all               # + the 7 pre-existing tmp rows
npx tsx validation/m14/fixtures/dart/hang-file-innocence.ts             # 8/8 hang files parse clean alone
npx tsx validation/m14/fixtures/dart/differential-rotation-instability.ts  # 38/2351 files, 5353 each
bun run script/m14/differential.ts --lang dart --force-fresh          # 2 lanes, unexplained=0
```

### The six questions, per emitted type

They fail independently, so each is answered with its own measurement. Resolution is
given in three scopes because they answer different questions: `file` is this file's
symbols, `sample` is every sampled file's, and `repo` is every sampled file of the
SAME repository — the narrowest honest cross-file scope, since a per-file analyzer
cannot see another file and a type declared in one is a real symbol the edge can
legitimately name. All figures below are the 2,735-file run, and every one is a field
`census.ts` writes to its JSON: `src∈file`, `tgt∈file`, `both∈file`, `tgt∈sample`,
`both∈sample`, `tgt∈repo`, `both∈repo`. Where this table says "both∈X" it means BOTH
endpoints bind at that scope; the two tables below used to mix target-only and
both-ends figures under one word, and two of the numbers below were left over from a
census run that predated the qualified-spelling fix (defect 4 under *Four defects in
this lane's own harnesses*), which is why `overrides` was quoted at 0.0% in-repo.

| Type | 1 Exists | 2 Fires | 3 Correct | 4 Labelled | 5 Resolved | 6 Confident |
| --- | --- | --- | --- | --- | --- | --- |
| calls | ✅ | ✅ 43,042 | ✅ differential, 60-file proxicall sample, **0 unexplained in every rotation run, five so far** (6120/6220, 6062/6162, 17196/29131, 17131/29066, 17196/29131 again at this pass's rotation 78 — the swing is `overrides`, an excluded label, and the coverage figure is a property of the draw) | ✅ | src∈file 99.1% · tgt∈file 22.1% · both∈sample 66.7% · both∈repo 50.8% | 35 of 43,042 under 0.7 (0.1%), min 0.4 — sub-threshold `uses`-style reads inherited from the shared bare-read surface |
| uses | ✅ | ✅ 110,679 | ✅ same run, 0 unexplained | ✅ four surfaces, each pinned by a fixture; no surface borrows another's label | src∈file 99.3% · tgt∈file 25.5% · both∈sample 69.3% · both∈repo 60.2% | 13,325 of 110,679 under 0.7 (12.0%), all the bare-read surface at 0.6 — the largest heuristic class in the lane |
| contains | ✅ | ✅ 119,515 | ✅ `deriveDartContainsTruth`, 37/37 shapes exact, and 0 unexplained in the differential | ✅ | **both∈file 100.0%, both∈repo 100.0%** — the only label in the lane that resolves at both ends by construction; 3 of 119,515 targets are bare-name and unbound | 0 under 0.7 |
| imports | ✅ | ✅ 10,657 | ✅ `deriveDartImportsTruth`, 7,340 rows measured EXACT on both corpora | ✅ | src 2.7% / tgt 0.0% both-ends: targets are module URIs (`package:foo/src/x.dart:*`), and a URI is not a symbol in this index | 0 under 0.7 |
| references | ✅ | ✅ 5,265 | ✅ lane oracle `script/m14/oracles/dart-references.ts` — **1,203/1,203 rows agreed (100.0%), 0 missing, 0 unexplained** over 799 corpus files, and 38/38 shapes exact in the battery | ✅ 14 expect rows name the position they came from; 15 forbid rows cover heritage, construction, type variables (including a constrained one shadowing a same-named class), self-reference, `dynamic` and the resolution gate | src∈file 97.9% · **tgt∈file 100.0% by construction** · both∈file 97.9% · both∈sample 98.7% · both∈repo 98.6% | **0 of 5,265 under 0.7** — all `usage_contextual` at exactly 0.95, min = mean = 0.95 |
| exports | ✅ | ✅ 302 | ✅ same oracle as imports | ✅ | 0.0% both-ends, same URI shape | 0 under 0.7 |
| extends | ✅ | ✅ 4,730 | ✅ differential, 0 unexplained | ✅ alias-free leaf resolution (DAD1), pinned by `dart/heritage-alias-not-resolved`'s fixture twin | src∈file 100% · tgt∈file 15.0% · both∈sample 33.2% · both∈repo 27.1% | 0 under 0.7 |
| implements | ✅ | ✅ 758 | ✅ differential, 0 unexplained | ✅ alias-free (DAD2) | src∈file 100% · tgt∈file 29.7% · both∈sample 48.0% · both∈repo 45.1% | 0 under 0.7 |
| overrides | ✅ | ✅ 90,352 | ✅ `verify-dart-overrides` 14/14 shapes exact — **but the differential does not compare this label**, see DERIVATION | ✅ exposer-not-declarer, instance-vs-static, breadth-not-depth, all pinned with a negative twin per rule | src∈file 100% · tgt∈file 2.3% · both∈sample 3.1% · both∈repo 2.9% | 0 under 0.7; 88,211 of 90,352 rows are the external-base form, all at 0.8 |
| instantiates | ✅ | ✅ 18,374 | ✅ differential, 0 unexplained | ✅ construction only, never a call (DT-A) | src∈file 96.8% · tgt∈file 13.4% · both∈sample 28.2% · both∈repo 22.4% | 0 under 0.7 |

Three things in that table need reading rather than skimming.

**"Correct" for `calls`, `uses`, `extends`, `implements` and `instantiates` is the
differential's word, and the differential has a declared blind spot:** the analyzer
and the oracle are two walkers over ONE grammar, so a defect in the grammar's own
vocabulary is invisible to both. `references` does not have that excuse for its
first half — the oracle is a second implementation of the same measured rule, and
its agreement is evidence about implementation disagreement, not about the rule.
The rule's own argument is the fixture battery and the position inventory.

**The resolution rates for `calls`, `uses`, `instantiates`, `extends` and
`implements` are low and that is not new.** They are low for the same reason CSS
`references` is the family reference point at 66.8%: a per-file analyzer names
targets that live in other files, and the index binds them when the whole project
is read. `references` is the only label whose target resolves in-file by
construction, because resolution is its gate — and the honest reading of that is
that it is also the only label that cannot tell you about a dependency this file has
on a type in another file.

**`overrides` resolves at 2.9% in-repo, and that low figure is a SHAPE rather than a
rate.** 88,275 of its 90,352 unresolved targets — 97.7% — are `dotted-path`: the edge
names `State.setState`, not `setState`, so it binds only where the `owner.name`
spelling is itself published. An earlier version of this document quoted 0.0% here,
and that number was the HARNESS's, not the analyzer's: `census.ts` put the qualified
`owner.name` spelling into the per-file symbol table only, so a label whose source and
target are both qualified read zero in every cross-file scope on a sample that plainly
contained the declaring class (defect 4 below). With the spelling in all three tables
the same run reads 3.1% in-sample and 2.9% in-repo. The 2.3% in-file figure remains the
honest one for a per-file run. Whether the dotted spelling is the right endpoint for a
cross-language graph is a question about the whole family and not this lane's to
answer; it is recorded here because a reader of `overrides` for Dart will otherwise
read 2.9% as "no base was ever found" — the incoming census below, which resolves
against whole repositories read in full, puts the same label at 93.0%.

### DERIVATION findings

A DERIVATION finding is a type the analyzer emits that the differential never
audits — stored and compared against nothing. **This lane had one at handover and
has one now, and it is a different one from the one the recorded baseline names.**

`script/m60/rel-type-coverage-gate.ts --langs=dart`, run on this branch:

```
CHECK 1 — DERIVATION: every emitted type has an oracle derivation
  dart         2 un-audited: ["overrides","references"]
```

- **`overrides`** — pre-existing, and it is a harness gap rather than a lane gap:
  the oracle exists (`script/m14/oracles/dart-overrides.ts`, pushed as
  `deriveDartOverridesTruth`) and the analyzer-side allowlist excludes the label for
  dart at `script/m14/differential.ts:23153` (`lang !== "dart"` in the overrides
  arm). Because the allowlist filters the ANALYZER side only, the truth rows land
  as permanent MISSING: **100 on a 60-file proxicall sample and 14 on dart-http,
  every one of them an `overrides` row.** Declared in this lane's spec
  (`script/m14/spec/dart-completeness.json` → `label_coverage.declared_gaps`), so
  `verify-label-coverage.ts` reports it as declared rather than undeclared.
- **`references`** — introduced by this wave, and it is the honest cost of adding a
  label ahead of its wiring. The oracle exists and its battery reports 38/38 shapes
  exact over 799 corpus files (`bun run script/m14/verify-dart-references.ts`, and
  `--corpus` for 1,203/1,203 rows agreed); the allowlist drops the label, so the
  5,265 rows are compared by nothing.
  Declared in the same spec entry with the reason and the `closes_when`.

The recorded baseline (`validation/m60/results/rel-type-coverage.json`, 2026-10-01)
says dart audits 5 labels and has 4 DERIVATION findings; this branch's gate reports
2. The difference is the M60 label-coverage sweep, which wired the `contains`,
`imports` and `exports` oracles after that artifact was written. The baseline file
is supervisor-owned and was not regenerated here.

## The incoming direction: can an emitted edge be walked TO

The tables above measure outgoing edges. This section measures the other direction,
because `src/lsp/impact.ts` obtains its reverse edges by scanning outgoing edges and
matching targets — so the reverse walk is exactly as good as that matching, and two
things follow from it that are not about emission at all:

1. **A target that resolves to more than one published symbol.** The reverse walk
   picks one by a rule nobody chose, so ONE edge is silently attributed to one of N
   real declarations and the other N−1 lose a caller they have.
2. **A hopeless target** — an SDK type, a package type, a member of an external
   type, a local variable — which in a count is identical to "a declaration in my
   own corpus the run failed to publish". Those are opposite findings.

Instrument: `validation/m14/fixtures/dart/incoming-census.ts`, driving production
`parseFile`. **This is a different sample from the tables above and the two are
never mixed.** The verdict table's 2,735-file census draws a stride from five
repositories; this census reads three repositories WHOLE and strides two, because
the questions are about cross-file resolution and a symbol table that is itself a
stride cannot answer them.

```
4,788 files   dart-http 335/335, riverpod 1,295/1,295, proxicall 2,351/2,351  (FULL)
              flutter-packages 404/4,033 (stride 10), dart-sdk 403/25,734 (stride 64)
337,336 symbols   960,634 analyzer relationships   BB_DART_CONC=1
26 files carry 457 ERROR-node parse errors; 4 files >1 MB go to the fallback
67 edges EXCLUDED as degraded-fallback output (below)
emptySymbolNames 0   emptyOrUnknownKind 0   symbolsNamedUnknown 0   unknownEndpoints 0
```

**Every count in that block reproduced exactly on a second run; the wall time did
not, and it is quoted here as a range for that reason.** The harness prints
`wallMs(walk)` and two runs on this machine measured **615,539 ms** and
**995,723 ms** — a 1.62x spread over an identical input, because the machine is
shared and this run's load average was 13. A millisecond-precision figure
presented as a lane property would be a number a reviewer re-runs, fails to
reproduce, and cannot tell apart from a regression. The stable form of the same
measurement is throughput: **960,634 analyzer relationships over 4,788 files**,
which reproduced exactly.

Resolution, per type. `repoFull` is over the three FULL repositories; `sample` is
over the two strided ones; the columns are never mixed, because a rate quoted over
the wrong scope answers a question nobody asked.

| Type | emitted | both ends, file | both ends, sample | both ends, repoFull | target unique | target ambiguous (2–5) | target crowded (6+) | target binds to nothing | confidence < 0.7 |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| calls | 90,827 | 17,833 19.6% | 55,772 61.4% | 48,111 53.0% | 18,993 20.9% | 15,649 17.2% | 30,478 33.6% | 25,707 28.3% | 0 0.00% |
| uses | 226,095 | 56,417 25.0% | 158,944 70.3% | 137,653 60.9% | 33,842 15.0% | 32,617 14.4% | 106,083 46.9% | 53,553 23.7% | 25,464 11.26% |
| contains | 310,925 | 310,923 100.0% | 310,923 100.0% | 292,025 93.9% | 14,197 4.6% | 11,122 3.6% | 285,604 91.9% | 2 0.0% | 0 0.00% |
| imports | 22,506 | 0 0.0% | 0 0.0% | 0 0.0% | 0 | 0 | 0 | 22,506 100% | 0 0.00% |
| references | 10,273 | 10,049 97.8% | 10,131 98.6% | 7,468 72.7% | 6,948 67.6% | 947 9.2% | 2,378 23.1% | 0 0.0% | 0 0.00% |
| exports | 403 | 0 0.0% | 0 0.0% | 0 0.0% | 0 | 0 | 0 | 403 100% | 0 0.00% |
| extends | 10,317 | 1,542 14.9% | 4,832 46.8% | 4,131 40.0% | 4,543 44.0% | 615 6.0% | 164 1.6% | 4,995 48.4% | 0 0.00% |
| implements | 2,082 | 397 19.1% | 1,550 74.4% | 1,399 67.2% | 1,444 69.4% | 117 5.6% | 91 4.4% | 430 20.7% | 0 0.00% |
| overrides | 247,737 | 3,524 1.4% | 232,941 94.0% | 230,467 93.0% | 232,736 93.9% | 505 0.2% | 102 0.0% | 14,394 5.8% | 0 0.00% |
| instantiates | 39,469 | 4,593 11.6% | 13,597 34.4% | 12,185 30.9% | 13,764 34.9% | 1,443 3.7% | 2,220 5.6% | 22,042 55.8% | 0 0.00% |

### Ambiguity: 490,135 ambiguous targets, 296,854 of them closable

**The figures from here to *The defect this measurement found* were measured on the
tree at `c48f381d1` and every one of them is pinned to that commit.** Re-measured
after the base merge (sixth pass, `BB_DART_CONC=1`, same 4,788 files, same draw), the
edge population is **byte-identical** — 960,634 relationships, and every per-type
`emitted` count matches to the unit — while **every resolution cell moved in the same
direction, by a small amount, and every one of them moved toward resolving**:

| | pinned at `c48f381d1` | re-measured post-merge | Δ |
| --- | --- | --- | --- |
| symbols | 337,336 | **337,440** | +104 |
| `symbolsNamedUnknown` | 0 | **74** | +74 |
| ambiguous targets (2–5 and 6+) | 490,135 | **490,292** | +157 |
| of those, closable by `<source>.<target>` | 296,854 | **296,855** | +1 |
| targets binding to nothing | 144,032 | **143,833** | −199 |
| of those, `unexplained` | 1,829 | **1,817** | −12 |
| `overrides` both-ends repoFull | 230,467 93.0% | **230,505 93.0%** | +38 |
| `overrides` target unique | 232,736 | **232,774** | +38 |

**The mechanism is in shared code this lane does not own, and it is not a change to
this analyzer.** `src/ast/real-dart-analyzer.ts` is byte-identical across the two
trees — `git diff c48f381d1..origin/analyzers/ontology-laptop-b` over it is empty —
and the edge count being identical is the proof that the analyzer's output did not
move. What moved is `src/ast/pool-worker.ts` (+102 lines), which sits on the
production `parseFile` path this lane measures through. Its universal symbol-name
denylist was **split**: names that are only reserved in *some* languages moved out of
the unconditional drop list into a per-language RESERVED set. Seven were removed, each
with another lane's measurement behind it — `self`, `Self`, `me`, `My`, `destructor`,
`root`, `program`, `source_file`, `unknown`. **Every one of those is a legal Dart
identifier**, so a Dart declaration carrying one of those names used to be silently
dropped from the symbol table and is now published. That is the +104 symbols, and the
74 of them named literally `unknown` account for most of the movement: a target called
`unknown` used to bind to nothing and now binds, which moves rows out of
`tgtNoSymbol` (−199) and out of `unexplained` (−12), and rows that now bind to a
published `unknown` in more than one place move into the ambiguous set (+157).

Two consequences worth stating rather than leaving implicit:

- **`symbolsNamedUnknown` is no longer 0 for this lane, and 0 was the wrong thing for
  it to be.** Dart permits `unknown` as a declaration name; publishing it is correct
  and dropping it was the bug the base fixed. The lane's own hard criteria still hold
  where they matter — `emptySymbolNames` 0, `emptyOrUnknownKind` 0 and
  `unknownEndpoints` 0 on both the 2,735-file and the 4,788-file sample — and "no
  `unknown` ENDPOINT" is unaffected, because a legitimately-named `unknown` symbol is
  not an unresolved target.
- **The base merge also fixed the WASM cache collision** (`src/ast/engine.ts`, a
  per-process cache path plus an atomic rename, from the zig lane). That is why every
  run in this pass reports `degraded 0`: the concurrent-truncation path that
  substituted a regex extractor is gone from this tree. It does not affect any count
  above — the 67 excluded fallback edges and the 4 `>1 MB` structural fallbacks are
  size-based and identical in both trees.

A reader comparing this section against a re-run should expect small positive deltas
in every resolution column until the figures are re-pinned to the current base, and
should treat the pinned values as a record of one tree rather than as this lane's
present state.

Ambiguity is measured as a SET SIZE — how many distinct `kind|owner|file`
declarations share the target's name — because a `Set<string>` of names cannot
answer the question it is being asked: it collapses the collision it exists to
detect.

| Type | ambiguous targets | closable by the edge's own `<source>.<target>` |
| --- | --- | --- |
| contains | 296,726 | **296,726 (100.0%)** |
| uses | 138,700 | 128 (0.09%) |
| calls | 46,127 | 0 |
| instantiates | 3,663 | 0 |
| references | 3,325 | 0 |
| extends | 779 | 0 |
| overrides | 607 | 0 (already qualified at both ends) |
| implements | 208 | 0 |
| imports / exports | 0 | n/a — targets are module URIs |
| **total** | **490,135** | **296,854 (60.6%)** |

**An 8-file sample reads 0 ambiguous targets, and that is not a contradiction.**
`script/m14/incoming-check.ts dart <8 files>` — the supervisor's instrument, run on 8
real files from `flutter-packages/packages/video_player/video_player_avfoundation` and
`dart-http/pkgs/cronet_http` — reports 274 symbols, 149 distinct declarations named by
at least one edge, and `target names resolving to >1 published symbol : 0`. Ambiguity is
a COLLISION count: it is a property of the symbol table's size and name variety, and 274
symbols drawn from two packages that mostly call into the Flutter SDK collide far less
than 337,336 symbols drawn from five repositories do. So the same lane reads 0 at n=8
and 490,135 at n=4,788, and quoting the 8-file figure as the lane's ambiguity rate
would understate it by five orders of magnitude. The 4,788-file table is the one to
quote; the 8-file run is a shape check, and it is a useful one — it confirms 0 parse
failures, 0 degraded parses, all TEN types firing, and 1 orphan of 274 symbols.

**That 0 is a property of those 8 files, not of small samples, and a different small
sample reads non-zero.** Re-running the same instrument over 7 files — the two packages'
`lib/` trees rather than their examples, including `jni_bindings.dart`, which alone
publishes ~1,000 symbols — gives **1,427 symbols, 876 distinct declarations named by at
least one edge, and 14 ambiguous targets**, against 274 / 149 / 0 for the recorded run:

| ambiguous target | collides as |
| --- | --- |
| `CronetException`, `NetworkException`, `QuicException`, `CallbackException`, `CronetEngine` | class, extension |
| `builder`, `immediatelyRetryable`, `wasCached` | property, method |
| 6 more | |

Orphans move the same way: 22 of 1,427 against 1 of 274. The doc's mechanism sentence
above already names the right variable — ambiguity tracks the SYMBOL TABLE's size and
name variety, not the file count — and this pair is the evidence for it: 5.2× the
symbols turns a 0 into 14. So the honest form is **"at 274 symbols, 0"**, and a reader
holding a small file set should expect its own number rather than this one.

**The tenth pass re-ran this exact 7-file set twice on this tree and reads four of those
cells differently, in both runs identically: 1,429 symbols, 860 distinct declarations
named by an edge, 13 ambiguous targets, 20 orphans of 1,429** — against the recorded
1,427 / 876 / 14 / 22. Two runs agreeing with each other and disagreeing with the
recorded row means the recorded row is a reading of an earlier tree, not a flaky
measurement. The first five ambiguous names and their collision shapes are reproduced
exactly and in the same order (`CronetException`, `NetworkException`,
`immediatelyRetryable`, `wasCached`, `QuicException`, `CallbackException`,
`CronetEngine`, `useBuiltInDnsResolver`), plus 5 more; `useBuiltInDnsResolver` is listed
as `method, property` where the table above groups it with the property/method pairs
unordered. The eighth-collision name `builder` from the recorded run does not appear in
either current run's printed list. **The argument the pair supports is unchanged and is
the one that matters: 1,429 symbols reads 13 ambiguous, and 274 symbols reads 0.** The
per-cell absolutes are superseded, and the recorded row is left in place rather than
overwritten for the reason the eighth pass gave — a superseded row plus a delta is a
record two trees can both be read against.

**`contains` is closed, and that is arithmetic rather than luck.** The edge publishes
the OWNER on the source side and the bare member on the target side, so
`<source>.<target>` is a published spelling for every one of the 296,726 — a consumer
that binds `contains` by (owner, member) has zero ambiguity over 95.4% of the
label's rows, which is the largest single-label population in the lane (310,925,
32.4% of all edges).

**The rest is irreducible in Dart, and the count is the answer rather than an
apology.** `obj.method()` reduces to the leaf `method`; the receiver's static type
is discarded at emission, so `add` is `List.add` and `Set.add` and
`StreamSubscription.add` with nothing on the edge to separate them. Recovering the
receiver type is a type-inference problem this analyzer does not attempt, and
inventing a target from a name shape is exactly the fabrication the workstream's
rule forbids. `uses` has a measured 128 rows where it happens to work anyway, and
they are counted rather than rounded up to the type.

### `imports` IS NOT A RESOLUTION DEFECT — the stride is the variable, and both counts are below

> **MEASURED ON A MOVING INSTRUMENT, AND THE REVISION IS PART OF THE NUMBER.**
> `script/m14/incoming-gate.ts` is a SHARED file that other lanes were editing while this was
> measured: it moved three times inside the hour (`63063d378` 11:40, `d13b999c0` 11:50 —
> *"the fact walk skipped every symlinked directory"* — and `06a33afdb` 11:58). A re-run of the
> **same** `dart dart 600` stride on the 12:09 revision reads **58,334 edges where the 11:09
> revision read 70,745** on the same six repositories, and neither figure is wrong — they are two
> revisions. **The three numbers below are quoted from the run that produced them, and the
> 600-file figures are labelled as one revision's reading.** The dart-http whole-repo run and the
> dart-http file count are the stable pair.
> **AND A GUARD COLUMN IS NO LONGER ZERO ON THE LATER REVISION**: `imports extFAIL` reads **3** at
> 12:09 (`package:firebase_auth/firebase_auth.dart:*` ×2, `package:firebase_core/…` ×1) where every
> earlier run read 0, and **no tracked `pubspec.yaml` in any of the six repositories declares
> either package** (measured: `git grep '^name: firebase_auth$'` over all 416 tracked pubspecs
> returns nothing). So the gate's fact walk and the analyzer disagree about what this project
> declares — a fact-walk question in a shared file, **routed, not fixed here**, and recorded
> because `extFAIL` is a MUST-BE-ZERO column.


**A refutation of the number this lane's own history carries, measured 2026-10-11, and the
second of the two figures is the one the label was always about.**

`docs/analyzers/LAPTOP-B-STATUS.md` §Round 3 (2026-10-07, `dart dart 33692`; the page is no longer in
the tree — this is a QUOTED historical record, not a file a reader can open) records

```
imports       105,109         0          0           0     105,109
```

and explains the 100% as *"the shared enum blocker: `src/ast/types.ts` declares
`Imports = "brain_import"` while the analyzers emit the literal `"imports"`, so these edges are
invisible to every consumer."* **That explanation is good and its number is not.** The label
mapping was fixed — `incoming-gate.ts`'s `LABEL_ALIASES` now maps `imports` and `brain_import`
to one type, with the comment recording exactly this defect — so the 105,109 is a reading of the
instrument before that fix, not of the language.

**Measured on the CURRENT instrument, and the population is the whole point.**

```
npx tsx script/m14/incoming-gate.ts dart dart 600                      (600-file stride, 6 repos)
  imports       1,830     11    0    0    0    1,468    351    0    0   ...

npx tsx script/m14/incoming-gate.ts dart dart 0 --repo=dart-http       (333 files, ONE whole repo)
  imports       1,303    612    0    0    0        4    687    0    0   ...
```

The same analyzer, the same file family, the same instrument: **1,468 unresolved of 1,830
(80.2%) on a 600-file stride, and 4 of 1,303 (0.31%) over one whole repository.** A rate that
moves by a factor of 260 between two draws is a fact about the draw.

**WHY, exactly, and it is not the analyzer.** `imports` publishes the path of the file the
specifier names (`dartImportTargetPath`), and that path is the module node's own
`qualifiedName`. The gate indexes the qualified names of **the files it parsed** — the stride.
So an import whose target file did not happen to be drawn cannot resolve, by construction, and
the effect is proportional to how much of the corpus the stride leaves out. The whole-repo run
leaves out nothing inside the repository, and there the column reads 0.31%.

**The full split, so no reader has to take the conclusion on trust** (probe
`.tmp-dart/probe-imports.mts`, 600 files, `parseFile` per file, the gate's own discovery,
stride, key space in two passes and `classifyEdge`/`verifyImportClaim` **imported from
`incoming-rule.ts` rather than copied**; it reproduces the gate's TABLE 1 row **to the unit** —
`1,830 / 11 / 0 / 1,468 / 351 / 0 / 0`):

| specifier shape | edges | resolved | unresolved | carrying `importOutsideProject` | verified |
| --- | --- | --- | --- | --- | --- |
| path (path arm or raw relative) | **1,430** | 11 | **1,419** | 0 | — |
| `package:` | 332 | 0 | 26 | 306 | 306 |
| `dart:` | 68 | 0 | 23 | 45 | 45 |
| **total** | **1,830** | **11** | **1,468** | **351** | **351** |

**So the 1,419 are not "raw specifiers the analyzer could not turn into a path" — that was the
first hypothesis here and it is refuted.** Every one of them is a project-relative path
(`pkg/_fe_analyzer_shared/lib/src/scanner/token.dart`, `benchmarks/ListCopy/dart/ListCopy.dart`,
`sdk/lib/collection/collection.dart`), the path arm answered, and the file simply is not in this
600-file draw. The proof is the same population measured whole: 4 unresolved of 1,303.

**AND THE FALSIFIER FOR THE FIRST HYPOTHESIS WAS ITS OWN TEST.** The probe's first split asked
whether the target begins with the **importing file's own directory** — the analyzer's arithmetic
for a RELATIVE specifier — and reported `path-arm 0 / raw-other 1,430`, i.e. it classified every
edge as "the analyzer could not compute a path". The analyzer DOES compute one for all but a
handful; the label was a stricter predicate than the rule it named (HANDOFF §5tt's shape, in a
probe rather than a price). **A label that decides which arm an edge lands in must be the rule's
own predicate**, and `dartImportTargetPath` resolves against the **PACKAGE root** for
`package:` and against the importing file's directory only for a bare relative specifier.

**WHAT IS LEFT AT WHOLE POPULATION IS NAMED, not waved at.** The 4 unresolved in dart-http are
targets whose file the population does not carry, and the population is `git ls-files`-tracked
only. `package:`/`dart:` specifiers a repository does not declare are already claimed
(`importOutsideProject`) and verified against the project's own `pubspec.yaml` files + admitted
file list — **351 claimed, 351 verified, 0 refuted** on the 600-file draw, and 687 verified /
0 refuted on dart-http whole. **A corpus-scale `imports` number must therefore carry its file
count**, because this column is a function of the draw before it is a function of the analyzer.

**A wrong claim was avoided here and the count is why.** Of the 26 `package:` edges with no
claim, the arbiter would REFUTE all 26 if the marker were attached, because the package IS
declared in this checkout (`_fe_analyzer_shared` has its own `pubspec.yaml`) and its file is
merely outside the draw. Attaching a claim to "the target did not resolve" would have pushed
`extFAIL` off zero and asserted externality about a package the project carries. **The
analyzer's existing rule refuses exactly this, and that is the correct behaviour — no change
was made.**

### Targets that bind to nothing: 144,032 rows, split by cause

Because "external" and "never indexed" are opposite findings that a single count
conflates, every no-symbol target is filed under a POSITIVE test, in funnel order.

| Bucket | rows | what the test is |
| --- | --- | --- |
| `uriEndpoint` | 22,909 | an `imports`/`exports` target — a module path, which is not a bindable name by design (`package:flutter/material.dart:*`, `../core.dart`) |
| `localNotPublished` | 25,730 | the row carries `isLocalRead`, or is an `imports`/`exports` URI: a BINDING the family contract publishes no symbol for (DARTD8). freezed's generated `map`/`maybeMap` takes the mapping function as a formal parameter named `$default` and calls it, so `calls -> $default` is a real invocation of a parameter |
| `sdkDeclared` | 12,281 | the name is published by one of the **479 real `.dart` files under `dart-sdk/sdk/lib`**, parsed through the same production entry point — not a hand-written builtin list, which would be a second and drifting definition of the same thing |
| `packageDeclared` | 79,743 | the file's TRANSITIVE import graph reaches a `package:`/`dart:` URI and the name is in neither the repository nor the SDK |
| `outsideSample` | 1,540 | the row comes from a strided repository, so absence proves nothing in either direction; counted apart and never in the defect bucket |
| `unexplained` | **1,829** | none of the above, in a FULL-scope repository: the class that would be a defect |

**The transitive import closure is load-bearing and was a real bug.** Dart's barrel
convention routes a library's dependencies through one relative `export`, so
`riverpod/packages/flutter_riverpod/lib/src/core/consumer.dart` declares exactly ONE
import — `../core.dart` — and reaches `package:flutter/widgets.dart` through it. A
file-local test therefore files every barrel-imported supertype as a defect. The
closure follows 10,511 relative hops and finds a package URI reachable from 87.4% of
files. Its first implementation looked each hop up under a `repo|rel` key while the
import table was keyed `repo/rel`; every lookup missed, the closure was one hop deep,
and the entire `packageDeclared` population came out **byte-identical to the run
before the fix**. Identical numbers across a change are how that was caught.

### The defect this measurement found, and what it cost

**`overrides` named members that do not exist.** Dart's `Object` is the root of every
class interface, so `toString`, `hashCode`, `runtimeType`, `noSuchMethod` and
`operator ==` are reachable from every type in the language — which makes `Object`
the one override target a per-file analyzer can name without the base's own file,
and the first-heritage-parent fallback was not using it.

```dart
class ProtocolException implements Exception {
  @override String toString() => 'protocol';
}
```

published `ProtocolException.toString -> Exception.toString`. `Exception` declares
no `toString`: `dart-sdk/sdk/lib/core/exceptions.dart` publishes 17 symbols through
the production entry point and `Exception.toString` is not one of them. The edge
asserted a declaration where there is none.

| | `overrides` rows | unexplained | SDK-declared target | resolves repoFull |
| --- | --- | --- | --- | --- |
| before | 247,737 | 2,422 (0.98%) | 51 | 230,666 93.1% |
| after | 247,737 | 1,670 (0.67%) | 1,167 | 230,467 93.0% |
| **all ten types, before** | 960,634 | **2,862 (0.298%)** | | |
| **all ten types, after** | 960,634 | **1,829 (0.190%)** | | |

Repo-scope resolution for `overrides` goes DOWN 199 rows and that is the honest
direction of the trade: `Object` is not declared in these three repositories, so a
consumer whose index stops at the project boundary binds 199 fewer rows. A consumer
that also indexes `dart:core` binds **1,167 more**, because every one of those
targets is a declaration the Dart SDK publishes. The retarget records the name it
discarded in `metadata.firstHeritageParent`, so no information is lost, and tags the
row `isObjectInterfaceBase`.

**What the retarget gives up, stated rather than argued away.** If an out-of-run base
DOES declare the member, `Base.toString` was the nearest correct target and
`Object.toString` is one hop further up. The two cases are indistinguishable without
the base's file. The rule prefers naming a declaration that provably exists over one
that may not — the same preference the rest of that pass already makes when it
refuses a refuted fallback — and it is scoped to those five members, so an in-file
resolution (Pass 1, confidence 0.95) and a refuted fallback are both untouched.

### The residual 1,829, and what it actually is

| Type | unexplained | distinct targets | dominant shape |
| --- | --- | --- | --- |
| overrides | 1,670 | 140 | `$FunctionalProvider.debugGetCreateSourceHash` 836, `$NotifierProvider.debugGetCreateSourceHash` 175, `$NotifierProvider.create` 175, `$Notifier.runBuild` 175 |
| uses | 73 | 38 | `FirstT` 10, `SecondT` 10, `DiagnosticableTreeMixin` 9, `snake` 4, `$2` 3 |
| instantiates | 41 | 4 | `EqualUnmodifiableListView` 20, `DeepCollectionEquality` 18 |
| calls | 35 | 10 | `root` 12, `fromMicrosecondsSinceEpoch` 6, `$enumDecodeNullable` 6 |
| implements | 9 | 1 | `DiagnosticableTreeMixin` 9 |
| extends | 1 | 1 | `GeneralizingAstVisitor` 1 |
| contains / imports / references / exports | 0 | — | — |

**The dominant shape is a CORPUS GAP, not an analyzer defect, and the distinction is
measured.** riverpod 3's `$FunctionalProvider` / `$NotifierProvider` / `$Notifier` /
`$AsyncNotifier` are GENERATED declarations — 1,502 of the 1,670 `overrides` rows
(89.9%) name a base whose spelling begins with `$`, and `grep -rl 'FunctionalProvider'
--include=*.dart` over the whole riverpod checkout returns nothing while the
SUBCLASSES that extend them are present. So those rows name a declaration this
checkout does not contain. That is the third thing the "never indexed" bucket has to
hold apart from "external", and it is a property of the corpus, not of the analyzer:
sampling is `git ls-files`, which sees tracked files only, and these are not tracked.

The remaining shapes are named limitations rather than defects, each with its count:
`DiagnosticableTreeMixin` / `GeneralizingAstVisitor` are `package:analyzer` types
reached through a barrel the closure cannot leave; `DeepCollectionEquality` and
`EqualUnmodifiableListView` are `package:collection`; `FirstT`/`SecondT` are
freezed's generic parameters read as values; `$2` is a Dart 3 RECORD positional
field (`($1, $2).$2`), whose accessor the analyzer does not synthesize because no
declaration names it.

### 67 edges that are not the analyzer's

`src/ast/pool-worker.ts` routes a file over 1 MB to `extractFallback`, a **regex**
extractor, whose rows carry `metadata.method === "regex"` and sit at confidence
0.4/0.5 and whose symbols carry no `kind`. Counting those as analyzer output is how a
lane quotes a resolution rate for edges no analyzer produced. This census tallies
them apart and excludes them from every analyzer column: **67 `calls` rows across 4
files**, of which 20 are in one file, `native_cupertino_bindings.dart` (1.4 MB).

Among them is a fabrication worth naming, and it is in shared machinery:
`extractBasicRelationships` matched the **declaration**
`extension type NSCachedURLResponse._(objc.ObjCObject object$)` with its
`obj.method(` pattern and published `calls NSCachedURLResponse -> _` at 0.4 — a call
to a symbol named `_`, for a constructor invocation that is a declaration. The same
row appears 12 times over (`NSLocking`, `NSOperation`, `NSProgressReporting`, …).
Reported in §Shared-machinery needs; not edited here.

### Module targets: external vs unpublished

The incoming table above reports `imports` and `exports` at **0 resolved and 100%
binding to nothing**, and declared limitation 12 explained that as "paths, not
declarations". That explanation is named for two examples — `dart:core` and
`package:flutter/material.dart` — and **the examples are not the population.**
`package:http/http.dart` names a file that is in this corpus, at
`dart-http/pkgs/http/lib/http.dart`. A target that names a file this checkout tracks
and still binds to nothing is not external; it is an unpublished local file, and the
workstream's incoming brief requires the two to be counted apart because "these look
identical in a count and are opposite findings".

`validation/m14/fixtures/dart/module-target-resolution.ts` resolves every module target
against the corpus's own file tree. Package identity comes from the FILE SYSTEM, not
from the path: every tracked `.dart` file is attributed to its nearest ancestor holding a
`pubspec.yaml`, which is what lets a monorepo's `pkgs/http/lib/http.dart` answer to
`package:http/http.dart`. The index is built over the FULL tracked set, not the stride
sample — a stride would answer "not in my sample" for a file that is present, which is
the ambiguity being removed. The population is the analyzer's own emitted targets, read
off the relationship list, so it is the analyzer's edges and not a re-derivation.

```
2,735 files sampled (the census's own stride: 600/repo x 4 + all 335 of dart-http)
7,849 tracked .dart files attributed to a pubspec package
275 distinct package NAMES, 2 of them held by more than one package directory
4 degraded (>1 MB, to the fallback) — their targets are excluded, not counted
module targets emitted: 10,959   = imports 10,657 + exports 302, to the row
```

| bucket | rows | share | what it is |
| --- | --- | --- | --- |
| `inCorpus` | **7,203** | **65.7%** | names a `.dart` file this checkout tracks — an UNPUBLISHED local file |
| `frameworkSdk` | 1,327 | 12.1% | `package:flutter/…`, `flutter_test`, `sky_engine` — not in this corpus, not clonable from it |
| `transitive` | 1,452 | 13.2% | a package or file this checkout does not track — a corpus property |
| `sdk` | 977 | 8.9% | `dart:` URIs — no corpus checkout contains them, ever |

`transitive` splits by cause, because the remedies differ: **1,396 name a package this
corpus never cloned** (`package:firebase_core`, `package:equatable`, `package:intl`) and
**56 name a file inside a package that IS present but untracked** — generated output,
or a path the checkout does not carry. So **34.3% is genuinely unreachable and 65.7%
is not**, and the number that was quoted as "100% by design" was wrong on the majority.

**Both ends are unbindable, and that is the part that is not a URI problem.** The
`imports` SOURCE is `moduleName` — `path.basename` without extension
(`real-dart-analyzer.ts:251`), so `client.dart` is `client` — and the analyzer publishes
no symbol for the file itself. Measured: `client.dart` publishes 13 symbols
(`Client`, `Client.constructor`, `Client.head` … `runWithClient`, `zoneClient`) and
**nothing named `client`**. The arbiter sees this from the other side and reports
`imports` at `sourcePublished 6, sourceExternal 374, bothEndsResolve 0` on its
120-file dart-http draw. An edge from an unpublished file name to an unresolvable URI is
one-directional at both ends, which is why this label reads 100% in every resolution
column rather than merely resolving poorly.

Closing it needs two changes and **neither is lane-local**:

1. **A published `Module` symbol per file**, named `moduleName`. `SymbolKind.Module`
   already exists (`src/ast/types.ts:25`) and no Dart analyzer emits it — `grep -c
   "SymbolKind.Module" src/ast/real-dart-analyzer.ts` is 0. This would also make the
   file-level SOURCE of every top-level `calls`/`uses` row resolve, which currently
   does not.
2. **A URI→module-name map.** `ProjectIndex` (`src/ast/project-index.ts:66-79`) is
   name-keyed — `typeKinds`, `typeMembers`, `typeBases`, `symbolNames`, `damagedFiles` —
   and carries **no file path and no module URI**, so nothing in the index can answer
   "which file does `package:proxicall/core/supabase_config.dart` name". `references`
   resolves through `typeKinds` because a type mention is already a bare name; a module
   URI is not.

Reported as item 21; not made here, because (1) changes this lane's symbol population
and every resolution rate in the tables above, and (2) is `src/ast/`, which this lane
does not own. **No edge was invented to make the number look better.**

Reproduce:

```bash
BB_DART_CONC=1 npx tsx validation/m14/fixtures/dart/module-target-resolution.ts
# -> the 7,203 / 1,327 / 1,452 / 977 split, and the 1,396 + 56 transitive causes
```

### Four defects in this lane's own harnesses

Each was found by a number that did not move when it should have, which is the only
instrument that finds this class.

1. `incoming-census.ts` resolved scope, ambiguity and the no-symbol buckets INSIDE
   the walk, against a symbol table still being filled.
   `pkgs/http2/lib/src/flowcontrol/window_handler.dart` sorts before
   `pkgs/http2/lib/src/sync_errors.dart`, so `processWindowUpdate ->
   FlowControlException` was filed `unexplained` for a class declared 200 lines away
   in the same FULL repository. All cross-file work is now a settled second phase, so
   two runs give the same numbers regardless of scheduling.
2. The import closure's key mismatch, above — byte-identical output across a change.
3. `census.ts` incremented `tgtSample` under `if (tgtOk)`, so the column reprinted
   the in-file rate under a sample-scope heading (`references 857 840/857 98.0%
   857/857 100.0% 840/857 98.0%` — the middle number should have been the sample
   rate and was the in-file count again), and `bothSample` was order-dependent
   against a growing set. Both moved to the settled phase.
4. `census.ts` added the qualified `owner.name` spelling to the per-file table but
   never to the sample or repo tables. `overrides` is qualified at BOTH ends, so it
   read **0/7,566 in-sample** on a sample that plainly contained the declaring class.
   The column was measuring the absence of a spelling, not the absence of a symbol.

### What the incoming pass changed, and what it did not

- Unresolvable is down from 2,862 to 1,829 rows, 0.298% to 0.190% of 960,634.
- `references` and `contains` bind to nothing at all: **0 rows each**.
- `imports` and `exports` bind to nothing by DESIGN (a URI is not a symbol), and
  that is now stated as a design with 22,909 rows behind it rather than left to be
  discovered downstream as a 0.0% column.
- Heuristic ratio (confidence < 0.7): `uses` 25,464 of 226,095 (11.26%), all the
  bare-read surface at 0.6. **Every other type is 0.00%**, and `calls` moved to 0
  because the sub-0.7 rows it inherited are now counted under `isLocalRead`.
- NOT fixed, and declared: the leaf-name reduction for `calls`/`uses` (490,135
  ambiguous targets in total, of which 296,726 are `contains` rows the edge already
  disambiguates and 193,409 are not closable by any spelling the analyzer emits,
  save the 128 `uses` rows where `<source>.<target>` happens to be published), the
  corpus's untracked generated declarations (1,502 rows), and record-type field
  accessors (`$1`/`$2`).

## Two suppressed-edge defects the ninth pass found, and why neither is fixed here

Both are **true edges the production path does not deliver**. They were found by a
measurement that had not been made before — `validation/m14/fixtures/dart/r7-suppression-cost.ts`,
which compares the member symbols `parseFile` PUBLISHED against the `contains` edges it
published and files the difference by the missing target's name. Over the census's own
2,735-file sample (2,731 parsed, 0 parse failures) it reports **31 suppressed (owner,
member) pairs in exactly 5 distinct names**, and the two defects below account for all 31 —
the probe prints its own residual and it reads 0:

```
19  unknown                  R7's name test, in the analyzer            (defect 1)
 3  operator <
 3  operator >
 3  operator <=
 3  operator >=               the pipeline's angle-bracket leaf ban      (defect 2)
```

Neither is a naming preference and neither is a coverage number that was merely
unflattering: in both cases the analyzer emits a correct edge and something downstream
deletes it. The instrument is committed so both readings are re-runnable:

```bash
BB_DART_PER_REPO=600 BB_DART_CONC=1 npx tsx validation/m14/fixtures/dart/r7-suppression-cost.ts
# -> "31 suppressed pairs", "OF WHICH the literal \"unknown\": 19 suppressed pairs",
#    "Residual after both named causes: 0 pairs"
```

**A correction to an earlier reading of this probe, recorded because the wrong number was
nearly published.** A first version of the file drew its sample with `Math.ceil` where
`census.ts` draws with `Math.floor` (`census.ts:102`), so it sampled **2,531 files where the
census samples 2,735** — riverpod alone contributed 432 files instead of 600. Every other
instrument in this file uses the census sample, so its rates were not comparable with the
figures it is being compared to, and it reported **45 suppressed pairs** (24 `unknown`,
21 angle-bracket operators, 8 distinct names) over a sample that was not this one. The stride
now matches `census.ts` exactly and the population is the one every other number here is
drawn from. The two figures are not two estimates of one quantity: they are two different
file sets, and the 45 is withdrawn rather than averaged.

**A second revision was wrong in a way worth recording, because the shape of the mistake is
the shape this project's work exists to catch.** While re-drawing, the probe was also
tidied to exclude `enum_member` and `property` from the member tally. Every `unknown` member
in the corpus is one of those two kinds, so the exclusion removed exactly the rows carrying
the defect-1 finding and that finding then read **0 on a sample where it is not 0**. A
measurement whose filter removes the effect it is looking for is not a measurement. The
exclusion is reverted, and `Residual after both named causes` exists precisely so that a
future tidy that hides a cause shows up as a non-zero residual instead of as a clean zero.

### Defect 1 — R7's test is a NAME, and `unknown` is a legal Dart identifier

`src/ast/real-dart-analyzer.ts:665` drops any row whose source or target is the literal
string `unknown`. The justification in `R7_PLACEHOLDER_NAME` (line 138) rested on a
measurement that has since stopped being true:

> `symbolsNamedUnknown 0` in both AFTER runs: no sampled file publishes a symbol named
> `unknown`, because `src/ast/pool-worker.ts` `keepSymbol`'s UNIVERSAL denylist rejects
> the name for every language. So every one of those rows was an endpoint NOTHING COULD
> BIND.

`src/ast/pool-worker.ts` split that denylist, and Dart declarations named `unknown` are
now PUBLISHED — this lane measures `symbolsNamedUnknown 74` over 4,788 files and 20 over
the census sample, in 22 sampled files. So the name test can no longer tell the pipeline's
"nothing truthful to say" sentinel from a declaration a program actually makes, and it
deletes the second. `proxicall/lib/l10n/generated/app_localizations_bn.dart:304` declares
`String get unknown => 'অজানা';`, the analyzer publishes the symbol, and no `contains` edge
reaches it.

**The differential found this without being told.** At rotation 81 the truth derivation
published `contains AppLocalizationsBn -> unknown`, the analyzer published the symbol and
no edge, and the row landed in MISSING — the only non-`overrides` row in that run's capped
12-row sample, which also falsifies the standing claim in this file that "all 12 printed
rows are `overrides`".

The fix was implemented and measured, then **reverted**, and the reason is the finding
rather than a technical objection. Narrowing the test to "does this file DECLARE a symbol
named `unknown`" — the discriminator `filterNoiseRelationships` already applies to
`NOISE_TARGETS` for exactly this reason — was measured over the same withdrawn 2,531-file
draw, where it admits **40 rows**: 24 `contains` edges naming a real declaration and 16
`uses` edges that are genuine reads of an in-file enum constant (`InvitationError.unknown`
at `invitation_cubit.dart:367` and seven siblings, `AuthError.unknown` at
`auth_models.dart:716`, `FmsLimitPeriod.unknown` at `fms_enums.dart:134`,
`MmsReportStatus.unknown`). **The `contains` component of that split is withdrawn**: on the
census sample the suppressed `unknown` pairs number **19**, not 24, for the sampling reason
given above, and the 16 `uses` rows have not been re-counted on the corrected draw, so
their number stands as measured on 2,531 files rather than as a census-sample figure. What
does not move is the shape — the effect is a dozen-plus suppressed `contains` edges plus a
handful of real `uses` reads, and it is not 40 in any case.

The differential comparison is **unaffected**, because the differential draws its own
sample and is unaffected by this fixture's stride: at a FIXED draw (hash `ab7eff6c5dba53fa`,
before and after) the narrowed test gives `covered 17196 → 17200`, `MISSING 11935 → 11931`,
`unexplained 0` on both — the oracle corroborates the recovered rows and contradicts none
of them.

It was reverted because the census then reports **`unknownEndpoints 0 → 32`** on that draw,
and "no
`unknown` endpoints" is this lane's stated hard criterion. The conflict is structural, not
a bug in either half: **the pipeline's "no target" sentinel is a string that Dart can
legally use as an identifier**, so a `contains` edge for a member named `unknown` cannot
both be true and keep the metric at zero. Recovering 24 edges on a 403,674-edge graph is
not worth silently moving an advertised criterion, and the decision belongs to the
supervisor rather than to the lane that reports the criterion. §Shared-machinery item 19
states the two ways out.

### Defect 2 — the pipeline deletes every angle-bracket operator, and ignores the declaration test it applies 30 lines later

This one is not in this lane's file at all. `RealDartAnalyzer.analyze` called directly on
`flutter-packages/packages/rfw/lib/src/dart/model.dart` publishes **11** member symbols for
`SourceLocation` and **11** `contains` edges, including `operator <`, `operator >`,
`operator <=` and `operator >=`. Production `parseFile` returns the symbols and **7** edges
— the four angle-bracket operators are gone.

The cause is one term in `src/ast/pool-worker.ts`, `filterNoiseRelationships` (line 655):

```ts
if (/[{}`<>\n\r\t]/.test(leaf)) return false
```

Measured directly against that exported function, with `declaredNames` supplied:

```
DROPPED  SourceLocation -[contains]-> "operator <"     DROPPED  Foo -[uses]-> "<div>"
DROPPED  SourceLocation -[contains]-> "operator >"     KEPT     Foo -[uses]-> "Bar"
DROPPED  SourceLocation -[contains]-> "operator <="    KEPT     SourceLocation -[contains]-> "operator =="
DROPPED  SourceLocation -[contains]-> "operator >>"    KEPT     SourceLocation -[contains]-> "operator +"
```

Two things follow. The ban exists to block markup-shaped garbage and it is right to keep
that (`<div>` is correctly dropped). But it has **no `declaredNames` exemption**, while the
`NOISE_TARGETS` test 30 lines below has one and explains why: "The discriminator is
DECLARATION, and it is the right one — an analyzer that accidentally emits `node.type`
emits a name the file never declares, while a variable the file declares is a real node in
the graph." An operator member is a declaration, so the same discriminator applies and this
term is the one place in the function that does not use it.

The asymmetry also explains why the defect survived eight passes of verification: **every
operator token without an angle bracket survives**. `operator ==`, `operator +`, `-`, `/`,
`*`, `%` all pass; `<`, `>`, `<=`, `>=`, `<<`, `>>`, `>>>` do not. A spot check reads
"operators work" and is wrong seven times out of fourteen.

**This also puts the lane's own operator-naming contract out of reach through the
production path.** *Member naming: operators are a lane contract* publishes an operator as
`operator <token>` because `operator_signature` has no name field and the bare token is not
a legal identifier. That contract is implemented correctly by the analyzer and independently
by `script/m14/oracles/dart-contains.ts`, and it is **unenforceable** for the seven
angle-bracket tokens, because the pipeline deletes any edge whose target contains one. The
contract is cross-language — the same shape kotlin's phantom members use — so changing the
synthesized spelling is a family decision and not this lane's to make alone. §Shared-machinery
item 20 states both options.

Both defects were found by asking a question the lane had never asked: not "does the
analyzer emit the edge" — it emits both — but "does the edge survive the trip to the index".
That is the same gap the CSS lane's `known-zeros` finding named, and the census's own
`unknownEndpoints 0` was reading the analyzer's output rather than the pipeline's, which is
how a filter that deletes true edges can report a clean zero.

## Declared limitations

A blank list on a general-purpose language is treated as dishonesty, not as
excellence. This is not blank, and the entries are ordered by how much they could
mislead a reader of the graph.

1. **`references` still gates on visibility, but the run is no longer file-local.**
   Production supplies the `.dart` project index since commit 888ca7b87
   (`PROJECT_INDEX_EXTENSIONS` carries `".dart"`, with the wasm and
   `DART_DECLARATION_SPEC`), so a type declared elsewhere in the project is visible
   and published. The measured consequence on the whole ProxiCall population: after
   the dart:core citation claims became default-on, `references` unresolved fell from
   230,236 to 302 of 246,899 rows. What remains unread is a type the run cannot see at
   all (an unindexed dependency), which is the gate doing its job rather than a
   silent cap.
2. **Cross-file type dependency IS published when an index is present, and every row
   says which answer it is.** `metadata.isIndexResolved` distinguishes an in-run
   resolution from an index-assisted one, and an index-less caller (a test, a probe)
   gets the file-local answer. `bb_impact` can answer "who depends on this type" for
   an indexed project; it cannot for an unindexed dependency outside the walk, which
   is declared rather than inferred.
3. **A self-type mention is not published.** `class A { final A? next; }` names
   `A` inside `A`, and the source and target are then the same symbol, so nothing
   is published. Measured cost: unmeasured on the corpus (the guard fires rarely
   enough that it did not appear in the sample's top rows), and the case is pinned
   by a fixture instead.
4. **A field's type mention folds to the owning class, not to the field.** The
   lane's DARTD9 convention, applied consistently here for the first time to a
   type position. So `class A { final B b; }` publishes `A references B`, and the
   edge from the FIELD itself is absent. A reader wanting per-field type
   dependencies is not served by this label.
5. **`dynamic` is filtered as a type mention.** It is the absence of a type, not a
   dependency, and it is the most common type position in idiomatic Dart after
   `var`. Every untyped declaration therefore contributes no `references` row.
6. **A cross-file named constructor the run cannot see still publishes a leaf
   `calls` edge.** When the callee's class is in the run and declares the named
   constructor, the row is `instantiates <Class>` (the construction spellings row
   above). When the class is NOT in the run — `RemoteFailure.parsing(raw)` with no
   `RemoteFailure` declaration — the rule falls back to `calls -> parsing`, which
   resolves to nothing. The R7 filter removes that shape only when the segment is the
   literal `unknown`; the general case is declared and pinned by
   `dart/unknown-endpoint-r7`, so a future change to it is deliberate rather than a
   side effect. Measured on the whole population: the leaf form is now the small
   remainder, not the rule.
7. **The `references` oracle agrees with the analyzer by construction on the rule,
   and independently on the implementation.** Both were written from the same
   MEASURED position inventory, so agreement is evidence that two implementations of
   one rule do not diverge — not that the rule is right. A defect in the inventory
   would be shared. The fixtures carry that argument and they were authored from
   the language before the analyzer run.
8. **Files over 1 MB never reach this analyzer.** `parseFile` routes them to the
   pool worker's structural extractor, which publishes `{name, type, startLine,
   endLine}` symbols with no `kind` and no relationships at all. Measured on the
   sample: 4 of the 2,735 files, carrying 1,068 fallback symbols between them (and
   1 more file over the 5 MB skip limit, which is never parsed at all). A census
   that counts symbol kinds across such files is measuring the fallback; this
   lane's census counts and reports them apart.
9. **Parse damage inside an `ERROR` region publishes nothing — and that is now
   ENFORCED, not asserted.** 35 of the 2,735 sampled files carried ERROR nodes — 580
   parse errors between them, 1.28% of the sample — and a type mention inside a
   damaged region is not a fact about a well-formed program. This entry used to state
   the policy while the traversal emitted from damaged nodes exactly as from
   well-formed ones (a synthetic probe published `instantiates`, `uses` and
   `references` from inside an ERROR). The traversal now suppresses every relationship
   at or under an `ERROR`/missing node, AND in any `function_body`/`block` that
   carries a DIRECT error child — the recovery can place the recovered FRAGMENT as a
   sibling of the ERROR (`=> ERROR(o case) Point(…)`), so suppressing the ERROR
   subtree alone still published a construction from a file the compiler rejects.
   Symbols keep their recovery behaviour (the primary-constructor watchdog pins that
   shape). The control is `validation/m14/fixtures/dart/error-region-emission.ts`:
   the damaged function emits nothing, the intact function in the same file keeps its
   read, and the well-formed control fires.
10. **`bb`-visible cross-file `overrides` and `references` are unaudited by the
    differential** (DERIVATION, above). Both have oracles and batteries; neither is
    wired into the harness's comparison.
11. **A receiver whose static type the run can name is QUALIFIED; the rest keep a
    leaf target and are irreducibly ambiguous.** The qualifier is emitted for a
    declared/parameter/field type, a cast or `is` promotion, a container element
    type, a typed catch clause, a cascade head, an extension receiver, an in-file or
    index-known inherited member, a dot-shorthand context, and a known construction —
    `obj.method()` with `obj` of type `Api` spells `Api.method`. A `dynamic`, an
    untyped local, a call-result receiver or a type the run cannot see keeps the bare
    leaf and its declared cause; inventing a target from a name shape is the
    fabrication the workstream's rule forbids. The pre-wave numbers (46,127 ambiguous
    `calls`, 138,700 `uses`) are superseded by the whole-population table in
    `validation/m14/measurements/dart-whole-population-2026-11-27.json`; the leaf
    remainder is measured there rather than estimated here.
12. **`imports` and `exports` targets are module URIs, and 65.7% of them name a file
    this corpus checkout tracks.** The targets bind to no symbol, and the reason is
    structural rather than final — see *Module targets: external vs unpublished* below
    for the measured split. 10,959 rows on the 2,735-file census population, 22,909 on
    the 4,788-file incoming population, 100% of both labels in both. The M49 exports
    invariant deliberately keeps an exported FILE out of the bindable export list, and
    the `${uri}:*` module-leaf spelling is a cross-lane convention (`@vue/shared:*`,
    `./extra.js:*`), not this lane's to change. A reader looking for a resolved import
    target will find none and should read the URI.
13. **A Dart 3 record's positional field accessor is not synthesized.** `($1, $2).$2`
    is a real read of a field no declaration names, so it publishes `uses -> $2`
    with nothing to bind. Measured at 3 rows in the census above; the shape recurs in
    every record-heavy file.
14. **An external base's members are unverifiable without the base's own file.**
    13,160 of 247,737 `overrides` rows are the `isExternalBase` fallback at 0.8, and
    11,396 of those still name a type declared outside the repository. The
    `Object`-interface retarget (§The incoming direction) closed the 1,117 rows that
    named a member provably absent from their base; it cannot close the rest, and a
    base in another package that declares the member itself is indistinguishable
    from one that inherits it.
15. **1,502 `overrides` rows name generated declarations this corpus checkout does
    not contain.** riverpod 3's `$FunctionalProvider` family is absent from
    `git ls-files` output while its subclasses are present. This is a corpus
    property — a `--filter=blob:none` clone plus untracked generated output — and it
    is counted apart from both "external" and "never indexed" precisely because a
    reader who filed it as either would be wrong twice.

## Shared-machinery needs (reported, not edited)

Twenty-two changes outside this lane's ownership, each stated so it can be applied
without re-deriving it. The files are supervisor-owned per
`docs/analyzers/ONTOLOGY-WORKSTREAM.md` §Ownership. Items 1–5 predate this pass;
6–8 come from measuring the incoming direction, 9–10 from removing this lane's
regexes, 11 from re-running the M60 gate to reproduce the DERIVATION count,
12 from running the doc-truth-emissions gate over this lane's table, 13–14 from
re-running the same gates and watching what they wrote to disk, 15 from
reading `firing-check.ts --json` and finding `files` is per-file, not per-type,
16 from comparing the label this analyzer writes against the enum member that names it,
and 17 from running the mutation gate the way the lane prompt documents it.
Item 22 is new at this pass and is the only one with a measured majority behind it:
65.7% of this lane's module targets name a file the corpus tracks, so the "100%
unresolved by design" limitation was wrong on the majority.
Item 13 was rewritten during the final pass: it first named one gate and now names
ten, because running the documented `npx tsx` invocation over the whole directory
showed the failure is the directory's, not one script's. Item 18 comes from reading
`ontology-coverage-gate.ts` for item 1 and finding the corpus walk is a top-level
`await` above *both* of its exits, which makes `--coverage` — documented as parsing
nothing — parse the whole corpus.

1. **`script/m14/ontology-coverage-gate.ts` — add a `dart` entry to
   `RULED_BY_LANG` (line ~183: `const RULED_BY_LANG: Record<string, Ruled[]> = {
   bash: BASH_RULED, json: JSON_RULED }`).** What it must do: accept an EMPTY
   ruling table for a lane that emits all ten types. Why: the gate currently exits 2
   with "no RULING TABLE for dart" BEFORE its verdict loop, so it prints no table at
   all for a lane with nothing to rule — which is this lane. The refusal is
   right for a lane with a non-emitting type and wrong for one that emits 10/10, and
   the check has no way to tell them apart because it runs before the observation.
   The condition should be `RULED_BY_LANG[LANG] === undefined && LANG !== "dart"`,
   or better: move the refusal after the observation and refuse only when some type
   is neither observed nor ruled. With that one term, this lane's arbiter run prints
   `emitted 10/10` and exits 0. **But fixing that term is not sufficient at full
   corpus scale, and the reason is the first half of item 5.**

   **The exit-2 refusal is verified by reading the gate, not by running it at full
   corpus — because the full-corpus run never reaches it.** Measured eight times on
   this
   branch, `npx tsx script/m14/ontology-coverage-gate.ts dart`:

   ```
   run 1:  corpus: 33692 admitted files
           [BB-PARSE-ERR] dart | dart-sdk/.../flow_analysis_log.dart | memory access out of bounds
           [BB-HANG] parser stuck 120s on dart-sdk/.../flow_analysis_log.dart — exiting
           exit 1

   run 2:  corpus: 33692 admitted files
           [BB-PARSE-ERR] dart | dart-sdk/.../list_postfix_completion_templates_test.dart | memory access out of bounds
           [BB-PARSE-ERR] dart | dart-sdk/.../import_elements_test.dart | memory access out of bounds
           [BB-PARSE-ERR] dart | dart-sdk/.../is_postfix_completion_applicable_test.dart | memory access out of bounds
           [BB-PARSE-ERR] dart | dart-sdk/.../document_color_test.dart | memory access out of bounds
           [BB-HANG] parser stuck 120s on dart-sdk/.../list_postfix_completion_templates_test.dart — exiting
           exit 1
   run 3:  corpus: 33692 admitted files   (2026-10-04, re-measured)
            [BB-PARSE-ERR] dart | dart-sdk/.../import_elements_test.dart | memory access out of bounds
            [BB-HANG] parser stuck 120s on dart-sdk/.../import_elements_test.dart — exiting
            exit 1
   run 4:  corpus: 33692 admitted files   (2026-10-04, third re-measurement)
            [BB-PARSE-ERR] dart | dart-sdk/.../get_statement_completion_test.dart | memory access out of bounds
            [BB-PARSE-ERR] dart | dart-sdk/.../get_refactoring_test.dart | memory access out of bounds
            [BB-HANG] parser stuck 120s on dart-sdk/.../get_statement_completion_test.dart — exiting
            exit 1
   run 5:  corpus: 33692 admitted files   (2026-10-04, fourth re-measurement)
            [BB-PARSE-ERR] dart | dart-sdk/.../is_postfix_completion_applicable_test.dart | memory access out of bounds
            [BB-PARSE-ERR] dart | dart-sdk/.../make_return_type_nullable.dart | memory access out of bounds
            [BB-HANG] parser stuck 120s on dart-sdk/.../is_postfix_completion_applicable_test.dart — exiting
            exit 1
   run 6:  corpus: 33692 admitted files   (2026-10-04, fifth re-measurement, 5m20.421s real)
           [BB-PARSE-ERR] dart | dart-sdk/pkg/_fe_analyzer_shared/.../flow_analysis_operations.dart | memory access out of bounds
           [BB-PARSE-ERR] dart | dart-sdk/pkg/analysis_server/lib/src/services/correction/dart/merge_combinators.dart | memory access out of bounds
           [BB-HANG] parser stuck 120s on dart-sdk/pkg/_fe_analyzer_shared/.../flow_analysis_operations.dart — exiting
           exit 1
   run 7:  (2026-10-04, sixth re-measurement)
           [BB-PARSE-ERR] dart | dart-sdk/pkg/analysis_server/test/lsp_over_legacy/execute_command_test.dart | memory access out of bounds
           [BB-PARSE-ERR] dart | dart-sdk/pkg/analyzer/lib/dart/analysis/analysis_context_collection.dart | memory access out of bounds
           [BB-HANG] parser stuck 120s on dart-sdk/pkg/analysis_server/test/lsp_over_legacy/execute_command_test.dart — exiting
           exit 1
   run 8:  (2026-10-05, seventh re-measurement)
           [BB-PARSE-ERR] dart | dart-sdk/pkg/analysis_server/test/src/services/correction/fix/convert_to_package_import_test.dart | memory access out of bounds
           [BB-PARSE-ERR] dart | dart-sdk/pkg/analyzer/lib/analysis_rule/pubspec.dart | memory access out of bounds
           [BB-HANG] parser stuck 120s on dart-sdk/pkg/analysis_server/test/src/services/correction/fix/convert_to_package_import_test.dart — exiting
           exit 1
   ```

   **Run 8 extends the population to eight files and it is the first hang file outside
   `dart-sdk/pkg/analysis_server/test/`** — the first two runs were under
   `dart-sdk/pkg/_fe_analyzer_shared/`, so the dart-sdk-analyser-shape localization run 6
   reported still holds, and this one widens the `analysis_server` subtree from
   `integration_test/`, `test/lsp_over_legacy/` and `lib/src/services/correction/` to
   `test/src/services/correction/fix/`. Run 8's second parse-error file,
   `pkg/analyzer/lib/analysis_rule/pubspec.dart`, is likewise a file no earlier run
   named.


   Run 3's hang file is one run 2 already listed as a PARSE-ERR, and run 3 is the only
   one of the three whose hang file and parse-error set coincide as a single element —
   which is the correlation below holding for the third time, on the strongest form.
   **Runs 4–8 each name a file no earlier run named**, so the set of files this
   failure has been observed on is eight: `flow_analysis_log.dart`,
   `list_postfix_completion_templates_test.dart`, `import_elements_test.dart`,
   `get_statement_completion_test.dart`, `is_postfix_completion_applicable_test.dart`,
   `flow_analysis_operations.dart`, `execute_command_test.dart` and
   `convert_to_package_import_test.dart`.
   **Run 6 also localizes the population, which five files could not.** Runs 1 and 6 are
   both under `dart-sdk/pkg/_fe_analyzer_shared/lib/src/flow_analysis/`; runs 2–5 and
   7–8 are all under `dart-sdk/pkg/analysis_server/`. Seven of eight sit in two
   dart-sdk subtrees rather than spreading across 33,692 admitted files, so the trigger
   is dart-sdk-analyser-shaped and not a property of large files or of concurrency — the
   two explanations the earlier runs invited, neither of which the directory evidence
   supports.
   Two properties hold across all eight runs and
   both argue the same way — the hang file is never the same file twice, and it is
   always a member of that run's own PARSE-ERR set. A grammar defect would name the
   same construct every time; a corrupted WASM heap names whatever the next allocation
   lands in.

   Every hang file is parseable in isolation, and that is now a committed instrument
   rather than a table someone typed: `validation/m14/fixtures/dart/hang-file-innocence.ts`
   runs one production `parseFile` per file, prints symbols and relationships, and
   records for each entry whether that run had also reported the file in its own
   PARSE-ERR set. **8 of 8 clean**, and the symbol/rel counts agree with the ad-hoc
   table below on every file they share. The two rows that had no prior ad-hoc entry,
   re-measured at this pass:

   ```
   flow_analysis_log.dart                        20,272 B  OK 1241 ms — 32 symbols, 136 rels  [hang run 1, also in that run's PARSE-ERR set]
   list_postfix_completion_templates_test.dart    1,254 B  OK   33 ms —  3 symbols,  20 rels  [hang run 2, also in that run's PARSE-ERR set]
   import_elements_test.dart                      4,190 B  OK   66 ms —  9 symbols,  84 rels  [hang run 3, also in that run's PARSE-ERR set]
   get_statement_completion_test.dart             1,715 B  OK   55 ms —  3 symbols,  29 rels  [hang run 4, also in that run's PARSE-ERR set]
   is_postfix_completion_applicable_test.dart      1,198 B  OK   26 ms —  3 symbols,  20 rels  [hang run 5, also in that run's PARSE-ERR set]
   flow_analysis_operations.dart                   6,787 B  OK   44 ms — 27 symbols,  27 rels  [hang run 6, also in that run's PARSE-ERR set]
   execute_command_test.dart                       1,173 B  OK   30 ms —  3 symbols,  21 rels  [hang run 7, also in that run's PARSE-ERR set]
   convert_to_package_import_test.dart              3,659 B  OK   52 ms — 16 symbols,  43 rels  [hang run 8, also in that run's PARSE-ERR set]
   ```

   The probe reports `MISSING — not on disk` rather than a pass when a recorded path
   does not resolve, and it did exactly that on its first run: the path recorded for
   run 1 carried a `mapped_by_package/` segment that is not in the tree, and
   `git ls-files` put the file at `pkg/_fe_analyzer_shared/lib/src/flow_analysis/`.
   An instrument that cannot tell "the file is clean" from "the file is not there"
   would have reported 5 of 5 on a corpus of 4.

   **The per-file parse times are not a stable measurement and the table above should
   not be read as one.** `flow_analysis_log.dart` parsed in 935 ms, 1022 ms and 1690 ms
   on three runs of the same 20,272-byte file, a 1.81x spread, while the five files
   under 7 KB stayed within 16–162 ms. What is stable across every run is the SYMBOL
   AND RELATIONSHIP COUNT — `32 symbols, 136 rels` on all three — so the parse is
   deterministic in its output and only its wall time is not. A reader checking
   determinism should compare the counts, not the milliseconds.

   Run 4's two files parse cleanly through production `parseFile` one at a time,
   which is the claim the whole argument rests on:

   ```
   get_statement_completion_test.dart  ms=967  fallback=false  symbols=3  rels=29  errors=0
   get_refactoring_test.dart            ms=42   fallback=false  symbols=3  rels=36  errors=0
   ```

   So on this corpus the arbiter exits **1**, five times out of five, and never
   prints a verdict —
   `exit 2` is what `ontology-coverage-gate.ts:289-293` does when it gets there,
   which is a source fact (`RULED_BY_LANG` holds only `bash` and `json`, and the
   refusal precedes the row loop) rather than a measurement. An earlier version of
   this item quoted an `exit 2` run with `corpus: 563 admitted files`; that run used
   `BB_CORPUS_ROOT` pointed at a 565-file symlink sample, and the corpus has since
   grown to 33,692 admitted files, so the quoted number no longer describes any
   run a reviewer can reproduce today.

   **The `[BB-HANG]` is the CONCURRENT PARSE PATH, and the file it names is
   innocent.** This corrects the reading that a `[BB-HANG]` naming one file is a
   parser-robustness finding about that file. Every file named across the eight runs
   above parses cleanly through the same production `parseFile`, one at a time — 8 of 8
   on the committed probe. The
   `document_color_test.dart` row needed a path to be checkable at all, because
   **dart-sdk tracks two files of that name** and the bare filename names neither:

   | file named by a failing run | alone, via `parseFile` |
   | --- | --- |
   | `pkg/_fe_analyzer_shared/.../flow_analysis_log.dart` | OK 108 ms — 32 symbols, 136 rels |
   | `.../edit/list_postfix_completion_templates_test.dart` | OK 14 ms — 3 symbols, 20 rels |
   | `.../edit/import_elements_test.dart` | OK 731 ms — 9 symbols, 84 rels |
   | `test/lsp_over_legacy/document_color_test.dart` | OK 27 ms — 5 symbols, 48 rels |
   | `test/lsp_over_legacy/document_color_test.dart` — the row above is THIS file | |
   | `test/lsp/document_color_test.dart` — the OTHER tracked file of that name | OK 123 ms — 35 symbols, 163 rels |
   | `pkg/dartpad/lib/src/util/environment.dart` (run 3's first hang) | OK 9 ms — 1 symbol, 1 rel |
| `.../edit/get_statement_completion_test.dart` (run 4's hang) | OK 967 ms — 3 symbols, 29 rels |
| `.../edit/get_refactoring_test.dart` (run 4's other PARSE-ERR) | OK 42 ms — 3 symbols, 36 rels |
| `test/lsp_over_legacy/execute_command_test.dart` (run 7's hang) | OK 30 ms — 3 symbols, 21 rels |
| `.../correction/fix/convert_to_package_import_test.dart` (run 8's hang) | OK 52 ms — 16 symbols, 43 rels |
| `pkg/analyzer/lib/analysis_rule/pubspec.dart` (run 8's other PARSE-ERR) | OK 1111 ms — 46 symbols, 78 rels |

   Two readings from that. The 5 symbols / 48 rels recorded for `document_color_test.dart`
   are `test/lsp_over_legacy/`; `test/lsp/` publishes **35 symbols and 163 rels** from
   the same basename, so the row was uncheckable as written and a reader following the
   filename would have measured a different file and found a different number. And every
   symbol/rel count reproduced on re-measurement — 32/136, 3/20 and 9/84 all agree with
   the earlier run — while the wall times did not (144→108, 1,008→14, 104→731 ms), which
   is this machine's load, not the files.

   The file the engine reported as stuck for 120 s parses in 1,008 ms on its own. It
   also survives being parsed eight at a time — the gate's own worker count
   (`ontology-coverage-gate.ts:233`) — for 5 trials × 8 parses = 40 parses, all
   `fulfilled`, all returning the same 136 relationships. The named file differs
   between the three runs, and so does the set of `memory access out of bounds`
   files (1 file, then 4, then 1). A defect in a file would name the same file every
   time — and run 2 names four distinct files as parse errors while hanging on a fifth.

   **This CONFIRMS item 5's second bullet rather than competing with it.** In all
   three runs the hang file is also in that same run's `[BB-PARSE-ERR]` set — run 1 on one
   file, run 2 on one of four, run 3 on one of one — which is the "the hang follows the parse failure
   rather than being independent" reading, now at corpus scale rather than over
   5,500 file-parses. What this adds is the other half: the parse failure is not a
   property of the file either. The same file, same bytes, same production
   `parseFile`, parses clean one at a time and 8 at a time. So the corrupted WASM
   state is the cause and the file is the victim — which is why the remedy in item 5
   (abort that file's parse and return an error) is the right shape, and why an
   engine that made the failure visible per-file would also have made this
   diagnosis possible.

   What the evidence does support: the failures are in the engine's WASM parse path
   under concurrency, which is the same non-determinism this lane's own census
   measured and reported (`census.ts` header — 1,000 files at concurrency 6 gave
   36,550 vs 36,503 symbols and 124,772 vs 124,638 relationships; byte-identical at
   concurrency 1). `src/ast/engine.ts:1407-1414` then converts that into a whole-run
   failure: the 120 s per-file timer calls `process.exit(1)`, so one bad parse
   discards every measurement the gate accumulated. **Not reproduced end to end:**
   this lane did not reproduce the hang itself in a controlled run, only its
   recurrence at full corpus scale (n=3) and the innocence of the named files.
2. **`script/m14/differential.ts` — admit the two labels for dart.** Two edits, both
   required together (truth without the allowlist entry reads as a fabricated
   MISSING; the allowlist entry without the truth reads every row as unexplained):
   - push `deriveDartReferencesTruth(root, dartProjectIndex ? [...dartProjectIndex.typeKinds.keys()] : undefined, path.basename(relPath, path.extname(relPath)))` in the `if (lang === "dart")` block at line ~22756, next to the four existing pushes;
   - add `"references"` to the dart arm of the compared-label filter at line ~23186
     (`...(lang === "dart" ? ["imports", "exports"] : [])` → `["imports","exports","references"]`).
   Measured expectation after both edits: `references` becomes comparable at 100.0%
   agreement with 0 unexplained, from the 799-file oracle run (1,203/1,203 rows).
   Before them, 5,265 rows per 2,735 sampled files stay invisible.
   The same paragraph is where `overrides` belongs for dart: the `lang !== "dart"`
   term at line 23153 is what turns a wired oracle into 114 permanent MISSING rows
   on the two 60-file lanes.
3. **A symmetric R7 guard in the comparison.** The harness already applies one for
   the EMPTY endpoint (`truth = truth.filter(t => String(t.target ?? "").trim().length
   > 0)`, line ~23473, with a comment explaining that a rule only one side obeys
   turns into a false gap). The literal `unknown` needs the same treatment on both
   sides: the analyzer now publishes 0 such rows and the oracles still derive them
   (9 per 525 files, measured by `validation/m14/fixtures/dart/r7-truth-cost.ts`),
   and the matcher compares on (label, target), so every row the differential
   samples reads MISSING. What it must do: drop rows whose source or target is the
   literal `unknown` from `truth` and from `rels` in the same place, and count them.
   Why here and not in the analyzer: a rule one side obeys manufactures a gap, and
   all 106 removed rows named endpoints the store never receives anyway
   (`keepSymbol` drops the name `unknown` universally).
4. **`script/m14/mutate-analyzer.ts` — the references/R7 mutants are still
   MISSING.** The final pass added five mutants for its new emissions
   (`dart/super-member-read-dropped`, `dart/dot-shorthand-read-dropped`,
   `dart/constructor-spelling-instantiation-dropped`,
   `dart/extension-method-qualifier-dropped`,
   `dart/conditional-import-alternative-dropped`) and retargeted the cascade mutant,
   whose bare-target filter had been surviving since the cascade fix qualified the
   target (`53/53 caught`, then 60/60 after the receiver wave). What is still absent is a mutant for `references` and
   for the R7 placeholder filter, so deleting either still leaves the suite green.
   Suggested, in the shape of the existing dart entries (each is a
   `transform: r => ({...r, relationships: (r.relationships ?? []).filter(...)})`):
   - `dart/references-dropped` — filters `x.type !== "references"`. Caught by
     `dart/type-references` (13 expect rows).
   - `dart/references-resolution-gate-removed` — appends
     `{ source: "consume", target: "String", type: "references", confidence: 0.95 }`.
     Caught by the `consume -> String` forbid (fabrication class).
   - `dart/references-heritage-double-count` — appends
     `{ source: "Derived", target: "Wallet", type: "references", confidence: 0.95 }`.
     Caught by the `Derived -> Wallet` forbid (double-count class).
   - `dart/r7-unknown-endpoint-reintroduced` — appends
     `{ source: "load", target: "unknown", type: "calls", confidence: 0.9 }`. Caught
     by the label-independent forbid in `dart/unknown-endpoint-r7`.
   - `dart/references-confidence-inflated` — rewrites every `references` row's
     confidence to 1. Caught by the exact `confidence: 0.95` pin in
     `dart/type-references`.
   - `dart/references-type-parameter-shadow-removed` — deletes the
     `isTypeParameterShadowed` guard. Caught by the `Shadowed -> T` forbid, which is
     the only pin in the fixture that a same-named declared class makes load-bearing.

   **What was verified here without touching that file**, because the mutants are
   supervisor-owned: each of the six behaviours above was removed from the analyzer
   one at a time and `run-fixtures.ts --lang dart` re-run. Five of the six turned the
   suite red on the fixture named above; the sixth — the type-parameter shadow guard —
   did NOT, because at the time no fixture contained a constrained type variable whose
   name was also a declared type, so deleting the guard was invisible. That gap is
   what produced defect 1 under *Defects found and fixed*, and it is closed now. The
   remaining five are: the double-counted-position guard, the qualified-name read, the
   exact confidence, the R7 filter, and the drop-the-label mutation.
5. **`src/ast/pool-worker.ts` / `src/ast/engine.ts` — two parse-path findings, both
   measured on this lane's corpus and neither caused by this lane.**
   - **`parseFile` is not concurrency-safe.** Two runs of the same 1,000 files with
     the same analyzer at concurrency 6 gave 36,550 and 36,503 symbols and 124,772 and
     124,638 relationships; at concurrency 1 the same two runs are identical. The
     engine's `[BB-PARSE-ERR] … memory access out of bounds` message is the tell — it
     appeared twice in ~5,500 file-parses under concurrency and never at concurrency
     1 — so a file silently contributes fewer symbols and edges. What it must do:
     either serialize the parse or make the failure visible as a per-file result the
     caller can count, because a caller that parallelizes (every census harness,
     including this lane's) currently gets a number that is not reproducible. Why it
     matters beyond this lane: any measurement taken at concurrency > 1 is not a
     measurement, and nothing in the API says so.
    - **A single file can take the whole process down.** `src/ast/engine.ts` line ~1408
      arms a 120 s `setTimeout` that writes `[BB-HANG] parser stuck 120s on <file>` and
      calls `process.exit(1)`. Observed twice in ~5,500 file-parses, on
      `dart-sdk/pkg/vm_service/test/step_through_call_on_field_in_class_lib.dart` in one
      run and `riverpod/packages/riverpod/lib/src/core/override_with_value.dart` in
      another, each preceded by `[BB-PARSE-ERR] … memory access out of bounds` on the
      SAME file — so the hang follows the parse failure rather than being independent.
      Rate: 1 file in 2,735 sampled (0.037%). **Both of those files, and all four named
      by the two full-corpus runs under item 1, parse clean in isolation** (33–1,008 ms,
      real symbols and relationships), so the file is the victim of the corrupted WASM
      state rather than its cause — see item 1 for the per-file table. What it must do:
      abort that file's parse and return an error for it, rather than exiting the
      process; the indexer is incremental by design and this makes one pathological
      file lose the whole run, which for a measurement gate means the run produces no
      table at all rather than a partial one.
6. **`src/ast/pool-worker.ts` `extractBasicRelationships` — the >1 MB fallback
   fabricates `calls` edges from declarations, and the corpus contains the proof.**
   The fallback is a regex extractor (the analyzer is regex-free; this is not) whose
   `obj.method(` pattern matches an `extension type X._(T rep)` DECLARATION and
   publishes `calls X -> _` at 0.4 — a call to a symbol named `_`. Measured on
   `dart-http/pkgs/cupertino_http/lib/src/native_cupertino_bindings.dart` (1.4 MB):
   **20 of its 24 relationships are fallback rows, and 12 of those name `_`** across
   `NSLocking`, `NSOperation`, `NSProgressReporting`, `NSURLAuthenticationChallenge`
   and others. Across this lane's 4,788-file census the fallback contributed **67
   `calls` rows**. What it must do: skip a line that parses as a declaration, or
   at minimum not treat an `extension type` header as an invocation. Why here and
   not in the analyzer: no analyzer ever sees these files — `parseFile` diverts
   them before dispatch — so there is nothing for a lane to fix. Why it matters
   beyond this lane: a fabricated caller in `bb_graph` is wrong refactoring advice,
   and the confidence 0.4 is below the 0.7 line the contract uses to separate
   heuristics from facts while the row is stored beside facts.
7. **`script/m14/firing-check.ts` and `script/m14/incoming-check.ts` do not exist.**
   The M14 ontology workstream prompt instructs every lane to run
   `npx tsx script/m14/firing-check.ts --files 120 <lang>` and
   `npx tsx script/m14/incoming-check.ts <lang> <files...>`, and names the first as
   the arbiter that shows which types fire. Neither file is present in this tree
   (`find` over `script/` returns nothing), so no lane can run either, and the
   per-type firing table the prompt quotes as "the supervisor's numbers" has no
   reproducible instrument behind it here. What to do: land both, or amend the
   prompt. This lane substituted two committed instruments and states them so the
   substitution is checkable rather than silent:
   - `validation/m14/fixtures/dart/census.ts` — what FIRES: per-type counts, symbol
     kinds, empty names, `unknown` endpoints, endpoint resolution. 2,735-file stride
     sample across 5 repositories.
   - `validation/m14/fixtures/dart/incoming-census.ts` — what REACHES a declaration:
     per-type resolution at three scopes, target ambiguity as a set size, and the
     no-symbol population split by cause. 4,788 files, 3 repositories read whole.
   Both drive production `parseFile`, both declare `BB_DART_CONC=1` as a
   precondition, and both are deterministic from a clean corpus.
8. **`script/m14/verify-honesty.ts` fails project-wide, and this lane is not
   among the causes.** Re-measured on this branch, no scoping flag exists on the
   script: **23 failure(s), exit 6.** The composition, because a total is not a
   breakdown and this entry previously carried a total that happened to match while
   its breakdown did not:

   | kind | count | which |
   |---|---|---|
   | banned term in an artifact | **12** | `validation/m14/fixtures/{c,clean,csharp,html,php,sql}/*.expectation.json`, `validation/m14/grammar-pins.json`, `validation/m14/results/M14.0.{F5,F11.fsharp,JS-CENSUS}.json`, `validation/m14/results/archive/fsharp-shape-census.json` |
   | declared inputs changed since the named commit | 9 | `M14.0.F1`…`F9` |
   | a milestone check not passing | 1 | `M14.0.F7 has 2 non-passing check(s): analyzer-hygiene-cpp, analyzer-hygiene-elixir` |
   | the freshness rule itself cannot discriminate | 1 | `freshness rule flags every artifact` |

   **An earlier version of this entry said "No banned-vocabulary check fails, so
   the failure set is evidence staleness alone." That was wrong, and the total was
   right by coincidence: 23 matched while 12 of the 23 were banned-term hits.** All
   12 name files in `c`, `clean`, `csharp`, `html`, `php`, `sql`, `fsharp`, the
   shared `grammar-pins.json`, or supervisor-owned `validation/m14/results/*.json`.
   None is under `fixtures/dart/` and none is `real-dart-analyzer.ts`; a scan of
   this lane's own two M14 files for all eleven banned terms returns 0.

   The declared-input failures name files this lane has never touched —
   `src/ast/analysis-exclusions.ts`, `src/ast/brain-surgical-patcher.ts`,
   `src/ast/dependency-graph-visualizer.ts`,
   `src/ast/cross-language-migration-assistant.ts`, and 20 other languages'
   `script/m14/spec/*-completeness.json` — each verified unchanged by this branch with
   `git diff 8286c7391..HEAD -- <file>` (empty for all four named above).
   `validation/m14/fixtures/dart/census.ts` is named in **no** declared input set, so
   this lane's own edits do not add to those counts — checked, because a lane that
   worsens a gate it is not fixing should say so rather than be counted as innocent.
   Regeneration is the supervisor's: those artifacts are `validation/m14/results/*.json`,
   which the honesty contract §5.1 reserves for verifier scripts, and regenerating them
   from one lane would replace the milestone's claim with a single lane's. Reported, not
   worked around.
9. **`script/m14/oracles/dart-overrides.ts` — a gate that is written and never read,
   and a comment that asserts it is enforced.** Found while removing this lane's last
   regexes; the code is lane-owned and the dead computation is removed, but the
   DECISION it was hiding is not this lane's to take.
   - What is true now: `overrideMembers`/`hasOverrideAnnotation` computed which
     members carry a real `@override`; the result went into an `overrideOf` map that
     nothing ever looked up (`grep` for `overrideOf.get` / `overrideOf[` → 0 hits). So
     the oracle's EXTERNAL resolution pass has never been annotation-gated.
   - What was claimed: the comment above it asserted the pass IS gated and that an
     ungated pass "derived 81 `X.props -> Equatable.props` edges the analyzer
     deliberately does not publish".
   - What contradicts it: this lane's own battery pins the opposite. The case
     `an unannotated external member: oracle has evidence, analyzer does not here`
     (in `script/m14/verify-dart-overrides.ts`) asserts the oracle DOES claim the row
     with no annotation, on the reasoning that a companion-verified match is evidence
     rather than a guess, and that `@override` is only a lint (`annotate_overrides`).
     A comment saying gated and a case saying ungated cannot both describe one pass.
   - What the owner must decide, and why it is not a refactor: wiring the gate changes
     published truth rows. Either (a) the companion pass stays ungated and the
     "81 edges" claim is withdrawn as describing a program that never existed here,
     or (b) the gate goes live and every unannotated external-base member stops being
     claimed, which will move MISSING counts on any lane using this oracle. The rule a
     wired gate needs is already in the file as `isOverrideAnnotation` (gates on
     `node.type === "annotation"`, reads the identifier child — the rule
     `RealDartAnalyzer.extractAnnotations` already applies). Measured for reference:
     the analyzer's own FALLBACK pass is annotation-gated and its COMPANION pass is
     not, so option (b) makes the oracle match the analyzer exactly.
   - Verified behaviour-preserving: `run-fixtures.ts --lang dart` 16/16,
     `verify-dart-overrides` 14/14 before and after, and the differential holds
     `cov 98.4% / MISSING 100 / unexplained 0` (proxicall) and
     `cov 99.4% / MISSING 14 / unexplained 0` (dart-http) on every run.
10. **`script/m12/verify-regex-census.ts` cannot see a regex LITERAL, so a lane whose
    only regexes are literals is counted clean.** This lane reported 0 regexes for
    several waves while holding 9 of them, all in that shape — a constant assigned
    `/…/` and then `.test()`ed through the variable. The gate's patterns
    (`new RegExp`, `RegExp(`, `.match/.replace/.test/.search(`, `.matchAll`) match a
    construction site and a call site; none of them matches
    `const IDENT = /^[A-Za-z_$][A-Za-z0-9_$]*$/`. What it must do: parse the AST and
    count regex-valued expressions and `new RegExp`/`RegExp()` constructions, so a
    literal is counted by being a literal. Why it matters beyond this lane: the same
    shape as the source-derivation error this wave exists to correct — an instrument
    blind to a construct reports an absence, and the absence is read as a pass. The
    per-file `m12` census has the same blind spot.
    **A working instrument for this now exists and can be lifted**:
    `validation/m14/fixtures/dart/regex-census.ts` counts `RegExpLiteral` nodes and
    `RegExp` constructions through `ts.createSourceFile`, prints the directories it
    entered, and excludes itself by name. It is lane-scoped but nothing in it is
    Dart-specific except the file list.
11. **`script/m60/rel-type-coverage-gate.ts` — `--langs=` narrows the EVIDENCE file,
    which its own docstring says it does not.** Line 50 of that file reads
    `--langs=a,b  restrict the report (never narrows the gate's own claim)`, and line
    595 writes `validation/m60/results/rel-type-coverage.json` **unconditionally** —
    there is no `--langs` guard on the write and no `--dry-run`. So running the gate
    scoped, which is what a lane is told to do, replaces the project-wide artifact with
    a one-lane one. Measured here: `--langs=dart` turned a **1,441-line** artifact into
    a **24-line** one (`24 insertions, 1417 deletions`), and the DERIVATION count the
    lane needs (2 for dart) is still correct — the damage is to every OTHER lane's row,
    not to this one's answer. What it must do: either skip the write when `--langs` is
    present and is not the full set, or write to a per-scope path
    (`rel-type-coverage.<langs>.json`) and leave the project-wide artifact for
    unscoped runs. Why here and not in this lane: the file is supervisor-owned, and the
    fix must be applied once for every lane — six lanes running this scoped right now
    are each silently truncating the same file. **This lane reverted its own write**
   (`git checkout -- validation/m60/results/rel-type-coverage.json`) and quotes the
   number from the console, not from the artifact. `validation/m60/ledger.json` is not
   touched — only `--update-baseline` writes it, which this lane never passed.
12. **`script/m14/verify-doc-truth-emissions.ts` — `parseClaimTable` drops the FIRST
    body row of every claim table, so one `RelationshipType` per language is never
    compared at all.** This is the gate commissioned to catch a doc claiming an
    emission the analyzer does not make, and it silently discards one row per table
    while doing it. `script/m14/verify-doc-truth-emissions.ts:458-481`, loop from
    `chosen.at`:

    ```ts
    if (isRuleRow(cs)) continue          // line 465 — eats the `---` row
    if (!started) { started = true; continue }   // 466-469 — then eats the FIRST BODY ROW
    ```

    The `---` rule row is consumed by the `isRuleRow` branch and `continue`s before
    `started` is ever set, so the next row — the table's first real body row — is
    consumed by the `!started` branch and never pushed. Minimal repro against the
    exported function:

    ```
    wrote  2 body rows -> parsed 1: t1
    wrote  3 body rows -> parsed 2: t1,t2
    wrote 10 body rows -> parsed 9: t1,t2,t3,t4,t5,t6,t7,t8,t9
    ```

    **Measured effect on this lane:** the gate reports `UNDOCUMENTED [dart] calls
    (relationship)` at `docs/analyzers/dart.md:58`, and that finding
    is FALSE. This lane's table is at line 58 and its first body row is `calls`;
    `parseClaimTable` returns 9 rows where the table has 10, and the 9 it returns
    are `uses, contains, imports, references, exports, extends, implements,
    overrides, instantiates`. `classifyClaim("✅")` returns `YES`, so the row would
    compare cleanly — the doc does claim `calls`.

    **It is not this lane's row, and that is the sharper form of the finding.**
    Re-measured on this branch the gate prints **43 `UNDOCUMENTED` findings, of
    which 30 are the `(relationship)` shape — a language's dropped first
    relationship row — across 23 languages**: c, clojure, cpp, csharp, css, dart,
    elixir, erlang, fsharp, go, groovy, haskell, java, javascript, kotlin, python,
    rust, scala, scss, svelte, swift, typescript, objective-c. One row per language
    is ungraded, and the lane that owns the parser does not own 22 of the 30
    findings. The 8 `FALSE_NEGATIVE` findings the gate does report are real and
    unaffected by this bug.

    **What it must do:** set `started` from the rule row instead of from the first
    body row, i.e. replace lines 465-469 with

    ```ts
    if (isRuleRow(cs)) { started = true; continue }
    ```

    and delete the `!started` branch. This is safe because the header detector at
    line 451 already requires a rule row whose width equals the header's, so a
    matched table always has one. **Why it is not this lane's to fix:** the change
    moves findings in every lane's row, and five languages' documents are owned by
    other lanes.

    **Why it is still worth reporting rather than shrugging at:** the dropped row is
    dropped from BOTH directions. `claimed` is what the FALSE_NEGATIVE and
    FALSE_POSITIVE checks iterate, so a first row that reads "not emitted" is never
    graded either — the gate cannot report the falsehood it was built to find. The 8
    FALSE_NEGATIVE findings it does report are real and unaffected; this one removes
    a row, not a verdict.

    **The selftest passes 12/12 and cannot see it**, which is the part worth
    fixing alongside the parser: its cases assert the SET of disagreement kinds, not
    the row count, and several expectations have a spurious `UNDOCUMENTED` baked in —
    `expected [NON_ENGINE_KIND] … got [NON_ENGINE_KIND, UNDOCUMENTED]`,
    `expected [MIXED_ROW] … got [MIXED_ROW, UNDOCUMENTED]`,
    `expected [FALSE_POSITIVE] … got [FALSE_POSITIVE, UNDOCUMENTED]`. The extra
    entries are this bug's output, accepted as expected rather than traced to it. A
    case asserting `parseClaimTable` returns the row count it was given would fail
    today.

    **A third finding in the same file, and it is why the numbers above needed
    re-deriving: running this gate WRITES supervisor-owned evidence.** Measured on
    this branch, `bun run script/m14/verify-doc-truth-emissions.ts` modifies four
    tracked files: `docs/DOC-TRUTH-EMISSIONS.md`,
    `validation/m14/results/M14.0.F1.json`, `M14.0.F4.json` and `M14.0.F7.json`. The
    `DOC-TRUTH-EMISSIONS.md` diff is not cosmetic — it rewrites this lane's own row
    from `calls (relationship) | line 34` to `| line 58` because the claim table moved
    when this file was edited, and it adds `dart` to a
    "Docs with more than one ontology-shaped table (only the first is compared)"
    list. `verify-analyzer-hygiene.ts` writes `M14.0.F7.json` the same way. What it
    must do: take an output path, or write nothing on a non-canonical invocation, the
    way `differential.ts` already refuses (`a scoped run is for inspecting lanes, and
    writing it here would replace that claim with a smaller one`). Why it matters
    beyond this lane: a lane told to run a gate inherits a dirty worktree and a
    temptation to commit the result, and the natural commit is six other lanes'
    evidence. This lane reverted all four files (`git checkout --`) and quotes its
    numbers from the console.

13. **TEN shared gates cannot run under `npx tsx` at all, and the documented invocation
    is `npx tsx`.** This started as a one-file observation about
    `verify-analyzer-hygiene.ts` and is not one file. Every gate in `script/m14/` that
    resolves `ROOT` from `__dirname` dies at module scope under `npx tsx`, because
    `__dirname` does not exist in ES module scope:

    | script | line | error under `npx tsx` |
    | --- | --- | --- |
    | `owner-spot-check.ts` | 15 | `__dirname is not defined in ES module scope` |
    | `verify-analyzer-hygiene.ts` | 27 | same |
    | `verify-attr-line-base-920.ts` | 48 | same |
    | `verify-corpus-census.ts` | 31 | same |
    | `verify-doc-truth-emissions.ts` | 131 | same |
    | `verify-fixture-coverage.ts` | 38 | same |
    | `verify-parse-success.ts` | 75 | same |
    | `verify-probe-battery.ts` | 24 | same |
    | `verify-include-names-924.ts` | 48 | `Cannot determine intended module format` — mixed `require()` and top-level `await`, so it dies EARLIER and never reaches line 48 |
    | `verify-name-surface-924.ts` | 46 | same |

    **All ten run under `bun`** — verified one by one, each printing no
    `is not defined` and no `Cannot determine intended module format`. `verify-js-census.ts`
    is the twelfth file that names `__dirname` and is fine: its occurrence is a string
    in a list of global names, not a path resolution.

    Two consequences, and the second is the one that costs a lane its evidence. A gate
    that prints nothing and a gate that found nothing look identical in a log, and only
    one of them is a result. And a lane following the workstream's own gate list —
    `npx tsx script/m14/<gate>.ts` — collects a non-zero exit and an empty log from ten
    gates and cannot tell a crash from a pass. This lane hit it twice: the first
    version of item 13 named only `verify-analyzer-hygiene.ts`, and the
    `verify-doc-truth-emissions.ts` run that produced item 12 was itself run under `bun`
    for this reason without the connection being stated.

    **What it must do:** resolve `ROOT` the way `differential.ts` does
    (`import.meta.dirname`), or the way `zig-relationship-census.ts` does
    (`path.dirname(fileURLToPath(import.meta.url))`) — the second is already in this
    directory and its comment at line 34 records the same wall, so the fix and a note
    about it are both already written. Failing that, print an explicit "no findings"
    line so an empty output is distinguishable from a crash. Why not this lane's to fix:
    `script/m14/` is shared machinery and ten gates are not one lane's files.
14. **`script/m14/firing-check.ts` never hashes the analyzer, so its drift guard cannot
    fire.** `analyzerDigest` resolves the analyzer at
    `path.join(here, "..", "ast", \`${rel}.ts\`)` where `here` is `script/m14`, giving
    **`script/ast/…`** — and every analyzer in this repository lives in **`src/ast/`**.
    The `existsSync` check therefore fails for all 23 onboarded lanes and the function
    returns the string `MISSING:/…/script/ast/real-<lang>-analyzer.ts` instead of a
    sha256. Measured on this lane: `"analyzerDigest":
    "MISSING:$HOME/mcp/bb-lanes/dart/script/ast/real-dart-analyzer.ts"`,
    while the file it means to hash is `src/ast/real-dart-analyzer.ts` at
    `sha256 4d5c584d581658801981573ad19d9c50cba2337a6b2a0981ca63ff362ea0cea7`.

    Two consequences, and the second is the worse one. The header's stated purpose —
    "sha256 of the ANALYZER UNDER TEST, so a number is tied to the code that produced
    it" — is not met for any lane: the field identifies nothing. And because
    `MISSING:…` is a CONSTANT, `digestBefore === digestAfter` always, so
    `analyzerStableDuringRun` is vacuously `true` and the `ANALYZER CHANGED DURING THE
    RUN` warning at lines 417-419 and 484-488 is unreachable. A concurrency-sensitive
    measurement whose whole point is that the analyzer did not move under it has a
    guard that cannot report movement.

    **What it must do:** add one `..` — `path.join(here, "..", "..", "ast", …)` — and
    make the absence loud rather than a return value: if the file is missing, report
    `analyzerDigest: ""` with an explicit `analyzerDigestMissing: true` and exclude the
    lane from the `analyzerStableDuringRun` claim, so "the digest is absent" cannot be
    read as "the digest agreed". Why not this lane's to fix: it changes a field every
    lane's JSON carries, and `script/m14/` is shared machinery.

15. **`script/m14/firing-check.ts` reports `types[type].files` as 1 for every type,
    always.** `filesByType` is declared at line 334, INSIDE the per-file loop that
    starts near line 270, and consumed at line 380, also inside it. Each file therefore
    builds a fresh map holding one path, so `set.size` is 1 for any type that fires in
    that file, and the assignment overwrites the previous file's 1 with 1. Measured at
    n=400: **all ten types read `files: 1`**, including `calls` (6,970 edges) and
    `contains` (11,885), each of which this lane's own census measures across 2,310
    and 1,696 of 2,735 files respectively.

    The field is not printed by the text report — that prints `r.filesParsed` — so it
    is only visible in `--json`, and a reader of the JSON sees a plausible small
    integer with no way to tell it is structural. **What it must do:** hoist the
    `filesByType` declaration above the file loop and move the
    `for (const [type, set] of filesByType)` loop out with it, so the set accumulates
    across files. Alternatively drop the field: a per-type file count that no one
    computes is worse than none, because `firedOnCorpus` and `edges` already answer
    what a reader actually asks. Either is a one-line move; the second is honest about
    the fact that per-type BREADTH is what this lane's `census.ts` exists to measure,
    and it measures it uncapped.

16. **`RelationshipType.Imports` carries the value `"brain_import"`, and nothing
    writes or reads that string.** `src/ast/types.ts:69` reads
    `Imports = "brain_import"`, while every analyzer emits the label `"imports"` —
    this one included, at `src/ast/real-dart-analyzer.ts:2558`, and the TypeScript and
    Python analyzers carry one `"imports"` literal each. `parallel-indexer.ts:3374`
    writes `rel.type` through verbatim (`const relType = rel.type || rel.relationshipType
    || "references"`), so the stored `relationship_type` is `imports`.

    **Measured on this lane, through production `parseFile`:** the `imports` rows are
    10,657 over the 2,735-file census sample and 22,506 over the 4,788-file incoming
    sample. The census buckets any label outside its ten-name ontology list under a
    `<non-ontology labels>` key rather than dropping it, that key is **absent** from
    its output, and its ten per-type counts sum to exactly its own relationship total
    (403,674) — so this analyzer emits exactly ten distinct labels and one of them is
    `imports`, never `brain_import`.

    A search for a consumer does not find one: `grep` for `relationship_type =
    'brain_import'`, `relType === 'brain_import'` and `type === 'brain_import'` across
    the tree returns nothing. The `brain_import` that *does* appear throughout
    `import-resolution.ts` and `parallel-indexer.ts` is a **database table** holding
    `ImportInfo` rows, a different thing from a relationship row.

    **What it must do, and why it is not this lane's to do it:** decide which string is
    canonical. Either set `RelationshipType.Imports = "imports"` to match every
    producer, or normalize `"imports"` to `"brain_import"` once in the indexer so the
    enum, the store and the analyzers agree. **No measured effect today** — nothing
    queries the string, so all 22,506 dart `imports` edges are visible in
    `bb_graph`/`bb_impact` today, and `script/m14/firing-check.ts` already carries
    both spellings in its alias table (`imports: ["brain_import", "imports"]`),
    which is that script working around this rather than fixing it. The risk is
    prospective: the first consumer written against `RelationshipType.Imports`
    instead of against the observed label will match zero rows and report an empty
    graph for a language whose edges are all there. `src/ast/types.ts` is
    supervisor-owned, so this is reported.

17. **The mutation gate cannot complete, and the invocation the lane prompt
    documents is not scoped.** Two defects in one file each, both measured on this
    branch after `c48f381d1` was merged into `analyzers/ontology-laptop-b`.

    **(a) `script/m14/protobuf-mutants.ts` — one entry has no `language` field.**
    The entry `id: "protobuf/qualified-id-stopped-being-published"` (line 763) has
    keys `id, description, transform`; all 29 siblings carry `language: "protobuf"`
    as well. What it must do: add `language: "protobuf"`. Why it matters is measured,
    not stylistic: `mutate-analyzer.ts:18844` calls `clean(m.language)` →
    `runLang(lang)` → `path.join(FIXTURES_DIR, lang)` (`run-fixtures.ts:506`), so a
    mutant with no `language` makes the harness throw
    `TypeError [ERR_INVALID_ARG_TYPE]: The "path" argument must be of type string.
    Received undefined` and the whole run dies. **The entry is at index 80 of
    `MUTANTS.length === 1,789`, so 80 mutants execute and 1,709 never do** — 44 of the
    45 languages carrying mutants, including **all 42 of this lane's, which sit at
    indices 1049–1718.** A full run exits 1 having verified 4.5% of the gate. The
    languages reached before the throw are `css`, `fsharp`, `nim`, `protobuf`; the
    41 not reached include `dart`, `java`, `python`, `typescript`, `go`, `rust`,
    `ruby`, `csharp`, `php`, `cpp`, `sql` and `zig`. A missing required field on one
    entry is not a lint nit here: it converts the gate from *slow* to *absent*, and
    the absence is silent in the sense that the 80 green `CAUGHT` lines above it read
    like a partial pass rather than a crash.

    **(b) `script/m14/mutate-analyzer.ts` — `main()` reads no language argument.**
    `main()` (`script/m14/mutate-analyzer.ts:18835`) parses only `BB_MUTANT_ONLY`
    from the environment; it never reads `process.argv`. So the invocation in the
    lane prompt — `bun run script/m14/mutate-analyzer.ts dart`, annotated "if it
    supports scoping" — does not scope, and `dart` is a discarded argument. What it
    must do: accept a positional language (or `--lang=`) and filter `selected` on it
    the way `BB_MUTANT_ONLY` already does, so a lane can run its own mutants without
    editing shared machinery. The in-repo answer today is
    `BB_MUTANT_ONLY="dart/" npx tsx script/m14/mutate-analyzer.ts`, which selects 42
    of 1,789 and is what produced the 42/42 row in this lane's report; note that
    `BB_MUTANT_ONLY` is documented in the source as dev-only and prints results
    **without writing canonical evidence**, which is the correct behaviour for a lane
    and is why this lane's 42/42 is a scoped figure and not a full-gate one.

    Why both are reported rather than fixed: both files are supervisor-owned per
    §Ownership. Fixing (a) is a one-line edit that unblocks 1,709 mutants; fixing
    (b) is the difference between a lane being able to check itself and not. Note
    that (a) also means this lane's own 42/42 would have been unobtainable from the
    documented invocation, so the number in this file is evidence for the fix rather
    than a substitute for it.

18. **`script/m14/ontology-coverage-gate.ts` — `--coverage` is documented as not
    parsing a corpus, and it parses the corpus. This is the same defect as item 1 and
    it is larger than item 1 states.** Item 1 reports that the `RULED_BY_LANG[LANG] ===
    undefined` refusal sits *after* the corpus walk, so a full-corpus dart run never
    reaches it. Reading the source for this pass found the cause is not the position
    of that one check: **the entire corpus walk is a top-level `await`.**
    `ontology-coverage-gate.ts:251-270` builds `observed` with
    `await Promise.all(Array.from({length: 8}, () => worker()))` over `parseFile`, then
    `:276` initialises web-tree-sitter and `:292-303` builds `treeHits` — all at module
    top level, with no guard. Every `process.exit` in the file is below that:
    `--coverage` at `:368` and the RULING TABLE refusal at `:375`.

    So the flag's own comment is false. It reads, at `:351-353`: "`--coverage` reports
    which lanes this gate can actually rule for, and **does NOT parse a corpus**."
    Measured on this branch: `timeout 45 npx tsx script/m14/ontology-coverage-gate.ts
    dart --coverage` wrote **0 bytes to stdout and was killed by the timeout (exit
    124)**. A flag whose stated contract is "print a table of lanes, parse nothing"
    cannot print that table for any language whose corpus walk exceeds the timeout,
    and `--coverage` is the one mode of this gate that would have told the supervisor
    which lanes it can rule for at all — which is the question item 1 needs answered.

    What it must do, precisely enough to apply: wrap the corpus walk in a function and
    call it only when the run is actually going to rule — i.e. gate `:251-303` behind
    `const WANT_COVERAGE = process.argv.includes("--coverage")` and the absence of
    `RULED_BY_LANG[LANG]`, so `--coverage` returns at `:368` and an unruled lane still
    reaches `:375`, both without touching `parseFile`. That is two guards, not a
    refactor. It makes item 1's proposed fix observable, because with the walk skipped
    the exit-2 refusal prints instead of hanging, and the reviewer can read the refusal
    rather than infer it from source.

    Why reported and not fixed: `ontology-coverage-gate.ts` is supervisor-owned per
    §Ownership, and it is the arbiter this lane's own verdicts are graded by. An agent
    editing the arbiter that judges it is the failure mode the gate exists to prevent,
    so the measurement is the deliverable here.

19. **The pipeline's "no target" sentinel is a string Dart can legally use as an
    identifier, and the collision is paid for in true edges.** This is defect 1 above,
    stated as the change it needs. File: `src/ast/pool-worker.ts` (the sentinel's
    definition) and `script/m14/differential.ts` / `validation/m14/fixtures/dart/census.ts`
    (the `unknownEndpoints` metric). Two ways out, and they are different decisions:

    - **(a) Change the SENTINEL** so it cannot collide with a legal identifier in any
      language — e.g. a non-identifier sentinel (`\u0000unknown`) or an explicit
      `metadata.isUnresolvedSentinel` flag set only where a fallback genuinely has
      nothing truthful to say. Then `R7`'s filter in `src/ast/real-dart-analyzer.ts:663`
      becomes a provenance test rather than a name test, the 19 suppressed `contains`
      edges and the measured `uses` edges come back, and `unknownEndpoints 0` still holds
      because no true declaration carries the sentinel. Measured effect of the
      narrowed test at a fixed draw: `covered 17196 → 17200`, `MISSING 11935 → 11931`,
      `unexplained 0` on both.
    - **(b) Change the CRITERION**: define `unknownEndpoints` as "an endpoint equal to
      the sentinel AND not published as a symbol by the same file", so a declaration
      named `unknown` is counted as resolved rather than as a violation. This is the
      same correction the base merge already applied to the SYMBOL side —
      `symbolsNamedUnknown` went 0 → 74 because publishing a Dart declaration named
      `unknown` is correct — and it leaves the analyzer untouched.

    Why reported and not fixed: (a) is shared machinery, and (b) changes a criterion
    this lane is graded on. Recovering 24 edges on a 403,674-edge graph does not justify
    an agent moving either one unilaterally, so the implementation was written, measured
    (40 admitted rows, `unexplained` 0, differential corroborating) and reverted.

20. **`filterNoiseRelationships` deletes every relationship whose leaf contains `<` or
    `>`, and it is the one test in that function with no `declaredNames` exemption.**
    File `src/ast/pool-worker.ts`, function `filterNoiseRelationships`, the term at
    line 655: `if (/[{}`<>\n\r\t]/.test(leaf)) return false`. What it must do: apply the
    same `declaredNames` guard the `NOISE_TARGETS` test 30 lines below already applies —
    keep the row when `declaredNames` has the leaf's spelling, exactly as
    `NOISE_TARGETS.has(leaf) && !(declaredNames && declaredNames.has(...))` does — while
    still dropping undeclared markup (`<div>`). The call site at line 1180 already builds
    and passes `new Set(symbols.map(s => s.name))`, so no plumbing is needed. Why: the
    ban costs this lane **12 `contains` edges over the census sample** — every
    angle-bracket operator member it declares (`operator <`, `>`, `<=`, `>=` here; the token
    set `<<`, `>>`, `>>>` is also affected and appears on the 2,531-file draw instead) —
    while `operator ==`, `+`, `-`, `/`, `*`, `%` and every non-operator member survive,
    so the defect is invisible to any check that does not enumerate the tokens. It also
    makes this lane's documented operator-naming contract unenforceable for those seven
    tokens: the analyzer and the oracle both publish `operator <token>` correctly and the
    pipeline deletes it on the way to the index. Verified by calling
    `RealDartAnalyzer.analyze` directly (`SourceLocation`: 11 member symbols, 11
    `contains` edges) against production `parseFile` (11 symbols, 7 edges).

21. **The cross-language operator spelling cannot be chosen inside one lane.** The
    alternative to item 20 is to publish an operator member under a spelling with no
    angle bracket — `operator_lt`, `op$lt` — which the ban admits. That spelling is a
    cross-language contract (*Member naming: operators are a lane contract* says it
    matches kotlin's phantom members), so it is a family decision, and
    `script/m14/oracles/dart-contains.ts` implements the contract independently and would
    need to move with it. Reported so the choice is made once, deliberately, rather than
    by whichever lane hits the filter next.
22. **`ProjectIndex` cannot resolve a module URI, so `imports`/`exports` cannot
    resolve in ANY lane — 65.7% of this lane's 10,959 targets name a file the corpus
    tracks.** Two changes, in this order:
    - **`src/ast/project-index.ts`, `ProjectIndex` interface (line 66-79).** Add a
      file-path → published-module-name map, e.g.
      `moduleNamesByPath: Map<string, string>` plus `moduleNameOfPath(path)`. Today the
      index is name-keyed only (`typeKinds`, `typeMembers`, `typeBases`, `symbolNames`,
      `damagedFiles`) and carries no path, so nothing can answer "which file does
      `package:proxicall/core/supabase_config.dart` name". `references` resolves through
      `typeKinds` precisely because a type mention is already a bare name; a module URI
      is not, which is why that lane-local gate does not transfer here.
    - **`src/ast/real-dart-analyzer.ts`, `analyze()` (line 251).** Publish the file
      itself as a `SymbolKind.Module` symbol named `moduleName`, so the `imports`
      SOURCE resolves, and resolve relative URIs with `path.resolve` against the
      importing file's directory so their TARGET resolves without an index. `SymbolKind.Module`
      already exists (`src/ast/types.ts:25`) and no analyzer emits it.
    **Why this lane does not do it unilaterally:** the first change is `src/ast/`, which
    this lane does not own; the second changes this lane's symbol population by one per
    file and would move every resolution rate in the tables above, which is a
    re-baselining decision and not a bug fix. Measured evidence is *Module targets:
    external vs unpublished*. **No edge was fabricated to close the gap.**

## Supported constructs

- Libraries: `library` directive (no symbol — file-level declaration, metadata only) — all fixtures
- Imports/exports: `import 'package:...'`, `import ... as ... show ...`, `export '...'` — `Features.dart`, `Services.dart`
- **Library parts, both directions**: `part 'x.dart';` → `part_of{partRole:"library"}` (this library → the part file it lists) and `part of 'lib.dart';` / the NAMED `part of my.lib;` → `part_of{partRole:"part"}` (this part file → its library; the named form additionally carries `isNamedLibrary:true` and targets the declared library NAME). An unresolvable specifier publishes NO row — `validation/m14/fixtures/dart/part-of-roles`, `part-of-named`, `part-of`
- **Flutter component rendering — `renders`**: a class whose `build` method declares its return type `Widget` and returns a capitalized construction (`Scaffold(...)`, `const Text(...)`, `MyWidget()`) → `renders{isRenderHost:true, renderHost:"build", renderTarget}` from the enclosing CLASS to the component name, `confidence 0.9`, `evidenceClass: usage_contextual`. Measured on the 33,738-file population: **5,142 rows**, 481 resolved, most-rendered `Scaffold` (1,004), `MaterialApp` (878), `CupertinoApp` (120), `ListView` (110) — `validation/m14/fixtures/dart/renders-components.dart`, `validation/m14/measurements/dart-closure-arm-population-2026-10-21.json` (this artifact is no longer in the tree; the current whole-population record is `validation/m14/measurements/dart-whole-population-2026-11-27.json`)
- Classes: fields (`final`/`static const`/`late`), constructors (positional + named + const), getters/setters → property, static methods, abstract methods — all fixtures
- Factory constructors: `factory User.anonymous() => User(...)` (expression body) — `Domain.dart`
- Mixins: `mixin` declaration + every `with` clause shape (`class C with M`, `extends B with M`, `class A = Base with M1, M2`, an enhanced enum's `with`, `mixin M on B with N`) → **`mixes_in`** (one row per applied mixin, `metadata.isMixin`, `evidenceClass: structural`) + member symbols; a mixin `on`-base is `references{isMixinOn}`, NEVER `extends` — `validation/m14/fixtures/dart/mixes-in`, `base.dart`, `Features.dart`
- Extensions: named (`extension StringUtils on String`) and unnamed (`extension on T` named after the target type) — `Features.dart`
- Enums + enum members — `Features.dart` (`Status` → `active`/`inactive`/`pending`)
- Generics: `class Box<T>`, `List<int>` parameters — `Features.dart`, `Services.dart`
- Async: `async` methods, `await`, `Future<T>` return types — `Features.dart`, `Services.dart`
- Calls: leaf targets, selector chains, cascades (`..increment()`) — `Services.dart`
- Field access: `counter.value`, `this.value` — exercised with NO phantom `uses` rels — `Services.dart`, `Negative.dart`
- Overrides: `@override` + cross-file base (`Counter.format → BaseService.format`) — `Features.dart`
- Negative fixtures: locals, params, closures (`(int a) => a + 1`), enum access, `print`/`assert`, Object-leaf methods, `library` directive never become symbols/rels — `Negative.dart`

## Unsupported / explicit-unknown constructs

- A NON-STATIC `const` FIELD is a GRAMMAR hole, not an analyzer omission:
  `class C { const int b = 1; }` (and `const b = 1;`, `const int b;`) reduce to an `ERROR`
  whose `const_builtin` is followed by an `int` parsed as an `identifier`, so no declaration
  exists to read; `static const int s = 1;` and `final int f = 1;` both reduce correctly.
  Measured: 0 `ERROR` nodes in ProxiCall/lib (1,301 files), so the shape has no corpus
  exposure there; the analyzer's error policy suppresses relationships inside the ERROR, so
  the field is invisible by design. Declared in `dart-completeness.json` as `DT-CF` so a
  future grammar rebuild re-measures it.
- OPERATOR INVOCATIONS are RULED silent (DT-R1): `a + b`, `a == b` and `a[i]` publish no
  `calls` row. Operator DECLARATIONS are symbols with `contains` edges (`Vec.operator +`,
  `Vec.operator []`), and the fleet's C++ lane applies the same exclusion to `operator`
  call targets; operator dispatch is arithmetic, not a named dependency the graph navigates.
- `Box<String>('hello')` — an UNNAMED constructor with type arguments in call
  position — still misparses as `relational_expression` in tree-sitter-dart, and no
  instantiates edge is emitted for it (declared, not worked around with source-text
  scanning). The OTHER generic-head spellings are read now: `Foo<int>.new()` is
  recovered from the grammar's `dot_shorthand` shape, `Foo<int>.named()` resolves
  through the selector chain, and `final f = Foo.new;` is a construction tear-off.
  `Map<String, int>.from(...)` parses correctly as `constructor_invocation`.
- Dart 3 **record types** are extracted into the type payload. All three type
  extractors (parameter, return, field) accepted a fixed five-node allowlist —
  `type_identifier`, `function_type`, `nullable_type`, `void_type`, `void_type` —
  and a `record_type` fell through every one, so `void f((int, String) p)` typed
  its parameter `dynamic` and `({int a, String b}) f()` published no return type
  at all. Fixed; the type text is taken verbatim so field names inside a record
  survive. Measured over the live corpus: **27 return types and 1 parameter**
  regained their declared record type, 0 relationships changed.
- Dart 3 **patterns** are parsed and their constants are now READ (see the `uses`
  row), which recovered **2,405 edges** over the live corpus, 516 of them naming a
  symbol declared in the same file.
- What remains a declared gap, re-scoped by measured volume in
  `script/m14/spec/dart-completeness.json`: `variable_pattern` (353 occurrences
  across 110 files) is a DECISION rather than missing code — a pattern binding
  behaves exactly as a parameter does, `uses` published and no symbol behind it,
  and whether a binding should be a symbol is a cross-language question; record
  TYPES as containers and record LITERALS are unresolved; `library_name` is low
  value. The old framing ("records and patterns are parsed but not yet emitted")
  overstated the work and could not be prioritised — see `989ba4c7`.
- **`renders` states its own refusals, and they are why the count is 5,142 and not "every build method".** A `build` method is a render host only when its DECLARED return type spells exactly `Widget` — `Widget?`, `Widget Function()`, or a differently-spelled alias publishes NO row, and that is a refusal, not a parse gap. The returned expression must name a construction: a capitalized `identifier` with NO `selector` after it is a VARIABLE and publishes nothing (`renderedComponentName`, `real-dart-analyzer.ts:4326-4332`). And a lowercase construction is not a component, which is the same capitalization convention the JS/TS lane applies to a JSX tag. What this lane cannot answer: a component built by a helper (`Widget _row() => Text(…)`) and returned by name is not a render of the helper's result — that is a call, and the analyzer publishes the `calls` edge for it.
- `this.x`/`obj.x` **does** now produce a `uses` edge (the DT-F+ bare/member-read
  surfaces above). An earlier revision of this file stated the opposite, which was
  true before those waves landed and is the kind of statement that outlives its
  evidence unless someone re-derives it.
- Constructors all carry the family name `constructor` (named segment in
  metadata); the family contract does not use `Class.named` as the symbol
  name.

## Regex inventory

**Zero regexes in this lane, and it took a second scan to establish that — the first
scan was blind to the construct it was looking for.**

`validation/m12/results/regex-census.json` contains no `dart` key and no `dart` string
at all — `script/m12/verify-regex-census.ts` scans `real-*-analyzer.ts` files, so it
reports nothing for Dart and an earlier version of this section read that absence as
"0 regex usages". Absence of an entry is not a measurement of zero; the gate cannot
distinguish "scanned and found none" from "never looked at this lane".

So the number is measured here by a scan over everything this lane owns —
`src/ast/real-dart-analyzer.ts`, `validation/m14/fixtures/dart/**`,
`script/m14/oracles/dart-*.ts`, `script/m14/verify-dart-*.ts`. **The first version of
that scan searched for `new RegExp`, `RegExp(`, `.match/.replace/.test/.search(` and
`.matchAll`, and reported 2** (both in `script/m14/oracles/dart-imports.ts:68`, since
removed). **It reported 0 on a second pass, and 0 was wrong: there were 9 more.**

The blind spot is the reason this section exists now. A regex **literal** —
`/^[A-Za-z_$][A-Za-z0-9_$]*$/` — matches NONE of those five patterns. It is not
constructed through `RegExp`, and a `.test()` call on it is `.test(` only on the
variable holding it. A scan that greps for construction sites cannot see a literal
assigned to a constant. Measured, in `script/m14/oracles/dart-overrides.ts`:

| line | construct | sites |
| --- | --- | --- |
| 159 | `const IDENT = /^[A-Za-z_$][A-Za-z0-9_]*$/` | 6 × `IDENT.test()` at 190, 194, 254, 260, 399, 416 |
| 340 | `/@override\b/` | 1 × `.test()` |
| 344 | `/@?override\b/` | 1 × `.test()` |

All 9 are removed. `IDENT` became `isIdentifierSpelling`, a `charCodeAt` predicate in
the same shape as the analyzer's `isCapitalized`. The `@override` pair became
`isOverrideAnnotation`, which gates on `node.type === "annotation"` and then reads the
identifier child — the rule the analyzer already applies in `extractAnnotations`
(`prev.type === "annotation"` before any text comparison).

### The number is now an AST measurement, not a re-run of the same text scan

The second pass above was still a TEXT scan with more patterns, so it could still miss
a literal shape nobody thought of. `validation/m14/fixtures/dart/regex-census.ts` counts
the two things that are actually a regex — a `RegExpLiteral` node and a `RegExp`
construction — by walking the TypeScript AST with `ts.createSourceFile`. Division and
comment text are excluded by the grammar rather than by a filter, because a `/` that is
not a regex literal never forms that node.

```
dart lane regex census — instrument: TypeScript AST (ts.createSourceFile), no text patterns
scope: lane-owned set
owned dirs: src/ast/real-dart-analyzer.ts | validation/m14/fixtures/dart/* |
            script/m14/oracles/dart-* | script/m14/dart-* | script/m14/verify-dart-*
files scanned: 116  (31632 lines)   excluded from its own count: …/regex-census.ts
lane-owned files: 116

RESULT: 102 regex construct(s) in the lane-owned set:
  validation/m14/fixtures/dart/_dump-probe.ts:44  /\\u0000/g   … and 101 more, all in the lane's
  measurement fixtures, oracles and probes
```

**THAT 102 IS NOT A CONTRADICTION OF THE OWNER'S CRITERION, AND THE DISTINCTION IS THE MEASUREMENT.**
The criterion is that RESOLUTION uses no regex. Measured separately, on the resolution path itself:

- `src/ast/real-dart-analyzer.ts` — **0 regex literals**. Verified two ways: a character-class scan
  (`grep -cE "= /[^/*]" src/ast/real-dart-analyzer.ts` → 0) and the fleet's own AST gate
  (`bash script/m14/no-regex-gate.sh`, which reports dart with no line at all). The LAST literal —
  `/^[A-Z][A-Za-z0-9_$]*$/`, the capitalised-identifier test — was removed by `c09e77ddf`, replaced by
  the `charCodeAt` predicate `isCapitalisedIdentifier`; that was the sixth and final one.
- the lane's **measurement fixtures** — 102 constructs over 116 files. These are instruments: probes
  that dump a tree, oracles that compare the analyzer against an independent walk, censuses that parse
  a number out of tool output. They do not resolve a relationship and they are not loaded by the
  pipeline; they are the thing that measures it, and a regex is often the honest way to read a
  probe's own output.

The earlier version of this block said "0 regexes in the lane-owned set" against 21 files. That was
true of the 21 files it scanned and false as a statement about the set, which has since grown to 116 —
the same failure mode this whole section is about: a number is only as wide as the population it was
measured over, and an old number does not widen with the set.

The 20 files that are not the instrument are the whole lane-owned set — 4 oracles,
3 verifiers, the analyzer and 13 fixture harnesses. **Both numbers in that block are 21,
not 20, and the difference is the census itself:** it counts itself in both totals and
excludes itself only from the MATCH set (`hits.filter(h => laneOwned(h.file) && h.file
!== SELF)`), because its own header carries example regex literals inside a comment. So
21 files are scanned, 20 are evidence, and the RESULT sentence's own "MEASUREMENT over
21 files" is one file generous. The block above previously read `16 (7881 lines)`,
which matched no run: the set was 16 files then and is 20 evidence files now, so that
figure had been carried through at least one file being added and removed.

**The `lines` figure is one per file larger than the files hold.** 9,154 is
`content.split(/\r?\n/).length` summed over 21 files, and every file ends in a newline,
so each contributes one empty trailing segment: the real total is **9,133**
(`wc -l` over the same 21). It is quoted as the instrument prints it because that is
what a reviewer sees, and the 21-line gap is named here rather than left for someone to
find.

**Both figures in that block have moved three times, and every move is the same lesson.** They
read 8,185 / 8,168 until commit `b1b02d2b8` added a single line to a lane-owned file
(`bothInSameRepoPooled: pooledBoth(t),` in `validation/m14/fixtures/dart/census.ts`) —
a commit about the census's own JSON field, which is not a regex-bearing file and
carries no regex. They then read 8,186 / 8,169 until this wave added
`validation/m14/fixtures/dart/hang-file-innocence.ts`, which took the set to 18 files,
and then 8,337 / 8,319 until it added
`validation/m14/fixtures/dart/differential-rotation-instability.ts`, which took it to 19.
A quoted instrument block is a measurement of the tree at a commit, and any later commit
that touches a scanned file invalidates it silently. The `RESULT: 0` did not move
through any change and could not: adding lines that contain no `RegExpLiteral` adds
no matches. **The count is therefore worth less than the RESULT, and a reader who
re-runs this should expect the file count to differ by whatever their branch added.**

**Writing that instrument cost this lane two of its own blind spots, and both were the
same defect one level up.** The first version selected its file set with regexes and then
counted itself: 4 hits, every one its own filename patterns. The second required a file
to sit directly in `script/m14/`, which silently excluded all three oracles — it reported
9 files and had never looked at `dart-imports.ts`, `dart-overrides.ts` or
`dart-references.ts`. A scope that drops files without saying so is the same failure as
the text-pattern gate, and a smaller number is not a better one. The selection is now
pure `startsWith`/`endsWith`, the owned directories are printed, and the file excludes
itself by name so the exclusion is visible.

`--all` widens the scan to every dart-named `.ts` in the repository. It used to report
**7** regex literals, all in two scratch files under `script/m14/tmp/`
(`dart-container-types.ts:21`, `dart-contains-adjudicate.ts:130,161,162,163,164,175`).
An earlier version of this entry declined to touch them because
`git diff 8286c7391..HEAD -- script/m14/tmp/` is empty — they are in the branch's base.
**That reasoning was wrong and it is withdrawn.** "Arrived in the base" is a statement
about a diff, not about ownership: `script/m14/spec/dart-completeness.json:553` cites
`dart-contains-adjudicate.ts` as the `measured_by` instrument for a spec claim, so the
file is inside this lane's evidence chain whether or not this lane wrote it. A lane that
declares a scratch script outside its scope while that script backs one of its own claims
has drawn the scope to protect the number. Both files are now regex-free:

| was | now |
|---|---|
| `/body/.test(x.type)` | `String(x.type).includes("body")` |
| `/^[a-z]/.test(o)` | `o[0] >= "a" && o[0] <= "z"` |
| `/^constructor$/.test(t)` | `t === "constructor"` |
| `/\$\d+$/.test(t)` | `overloadSuffix(t) !== ""` |
| `/^[A-Z]/.test(t)` | `t[0] >= "A" && t[0] <= "Z"` |
| `/^[a-z_][A-Za-z0-9_]*$/.test(t)` | `isIdent(t)` — explicit first-char class, then a per-char loop |
| `t.replace(/\$\d+$/, "")` | `stripOverload(t)` |

`--all` now reports **0 regex literals over 31 files / 8,996 lines** (was 7 over 31).
Both files typecheck clean and `dart-contains-adjudicate.ts proxicall 12` still runs
(16 truth rows, 16 agreed, 0 analyzer-only, 0 truth-only).

**The replacement was WRONG on first write, and the way it was found is the part worth
keeping.** `overloadSuffix` was written as "if the name does not end in `$`, there is no
suffix" — but the name ends in a DIGIT. Every real overload suffix returned `""`, so
`stripOverload` returned the name unchanged and every truth-only row would have been
classified `other:` instead of `overload-suffixed ($N)`: the family the probe exists to
find would have read as ABSENT, in a probe whose whole purpose is counting families.
Caught by running the five replacements beside the five regexes they replaced over 19
names and diffing the results — **95/95 comparisons agree** after the fix, including the
awkward cases (`"$1"` → suffix `"$1"`, `"name$0$1"` → suffix `"$1"` and strip `"name$0"`,
`"f9"` and `"x$y"` → no suffix, `""` → no suffix, `"Ünicode"` → not an identifier).
A comment asserting the rewrite was equivalent would have been worth nothing; the
diff is the evidence. Note that the comparison itself carries regex literals, so it is
not committed as a fixture — a self-test that re-derives the regexes would put the seven
back and make the census read non-zero to prove the census works.

**The `@override` pair was not only a rule violation but a wrong answer**, and the
measurement is on the node rather than on a row count. For a member whose preceding
sibling is a doc comment, the regex tested the comment's TEXT:

```
/// We do not @override here — prose only.     sibling type documentation_comment
  OLD /@override\b/.test(sibling.text) = true      NEW structural = false
@override int get compute => 1;                 sibling type annotation
  OLD = true    NEW = true                        (unchanged)
```

That is the failure the workstream names for regexes — matching comments — measured on
this lane's own oracle.

**A note on what this did and did not change, because the honest answer is "no
counts".** Removing the regexes changed no emitted edge and no truth row, and I am not
quoting a count as if it did. Two reasons, and the second is the stronger one:

1. The differing predicate is not reachable through the oracle's public entry. On
   every shape I could construct the annotation gate does not decide the row.
2. **`overrideMembers` and `hasOverrideAnnotation` had no reader at all.**
   `overrideOf` was written at line 531 and never looked up, so the gate was computed
   per declaration and discarded. That is a static fact (`grep` for `overrideOf.get`
   and `overrideOf[` returns 0 hits), which is why it is the claim I stand behind
   rather than a differential comparison.

The differential confirms the invariant that IS comparable — coverage and MISSING,
which are stable across original and changed code on every run:

```
proxicall  cov 98.4%  MISSING 100  unexplained 0
dart-http  cov 99.4%  MISSING  14  unexplained 0
```

**Absolute totals from that harness are not comparable run-to-run and this document
quotes none of them as evidence.** The cold-pool rotation advances between runs;
measured on unmodified HEAD with the resume journal cleared, `dart-http` returned
`tree-truth` 2253, 2271 and 2277 across three runs and `proxicall` returned 6220 and
6162. A reader comparing two differential runs row-for-row will see movement that is
sampling, not change.

### A comment that asserted a guarantee the code did not enforce

The comment above the removed `overrideMembers` claimed the EXTERNAL resolution pass
is annotation-gated, and that without the gate "an ungated pass derived 81
`X.props -> Equatable.props` edges the analyzer deliberately does not publish". The
gate was never wired, so that sentence described a different program.

It also contradicts this lane's own battery, which pins the opposite: the case
`an unannotated external member: oracle has evidence, analyzer does not here` asserts
that the oracle DOES claim the row with no annotation, reasoning that a
companion-verified match is evidence rather than a guess and that `@override` is only
a lint (`annotate_overrides`). Both cannot be true of the same pass.

Wiring the gate changes published truth rows, so it is not a refactor and not this
lane's call — it is item 9 under *Shared-machinery needs*. The dead computation and
the false comment are removed, and `isOverrideAnnotation` is kept because it is the
rule a wired gate would need.

Historical, for the record: the analyzer itself once carried 8 (5 quote-strip /
callee-sanitization normalizations + 3 widget-detection `isWidgetTree` / uppercase
heuristics), recorded in the M12 baseline. The widget-detection heuristic
(`/Widget$|Element$|.../`) was dropped entirely — widget classification produced noise,
not contract facts. All analyzer-side text normalization uses pure-String helpers
(`unquote`, `stripCommentMarkers`, `isCapitalized`, `stripNonIdentifier`).

One Dart-source file in the lane's fixtures, `payload-and-complexity.dart:158`, contains
`RegExp(r'f6-\w+')`. That is a `RegExp` in the LANGUAGE, held as fixture input for a
regular-expression field, not a pattern in an instrument.

`script/m12/verify-regex-census.ts` **now PASSES**, and did not when this section was
written. It reported 24 MISSING and 25 STALE entries across six other languages'
analyzers (`real-css-analyzer.ts`, `real-julia-analyzer.ts`, `real-clean-analyzer.ts`,
`real-fsharp-analyzer.ts`, `real-javascript-analyzer.ts`, `real-python-analyzer.ts`,
`real-svelte-analyzer.ts`, `real-typescript.ts`); the 504 commits merged into this
branch carried the census entries those lanes owed, and the gate now reads:

```
census entries: 5 | HEAD scan: 5 | working-tree scan: 5
missing from census: 0    stale in census: 0
unclassified: 0           mislocated: 0
regex census gate PASSED
```

That is a pass **for the repository**, and it is not a pass on this lane's own
property: the gate scans `real-*-analyzer.ts` files, so a lane whose regexes are
literals inside a harness reports 0 from it either way. The measurement that does
establish this lane's property is the AST census above — 0 `RegExpLiteral` nodes and
0 `RegExp` constructions over the lane-owned set. A green gate here and a green AST
census are two different claims, and only the second one is about this lane.

**The gate's blind spot is general, not specific to this lane.** A lane whose only
regexes are literals will report 0 from this census and be counted clean. That is the
same shape as the source-derivation error this wave exists to correct: an instrument
that cannot see the construct it is measuring reports an absence, and the absence is
read as a pass.

## Complexity envelope

From `validation/m12/results/dart-complexity.json`:

| Run | files | symbols | relationships | wall ms | symbols/s | relationships/s | peak RSS |
| --- | --- | --- | --- | --- | --- | --- | --- |
| fixtures | 5 | 48 | 72 | 1,144.3 | 42 | 63 | 198.6 MB |
| corpus_subset | 399 | 23,952 | 88,098 | 281,912.3 | 85 | 313 | 619.5 MB |

Declared budgets: fixtures < 2 s (met: 1.14 s); 400-file corpus < 600 s
(met: 281.9 s — flutter framework files are large; 20 files > 100 KB and one
1.8 MB generated `icons.dart` in the sample).

**Now also measured on the PRIMARY corpus, which the declared figure never covered.**
`ProxiCall/lib`, 1,294 files, fresh parser per file so the method matches the
declared one:

| corpus | files | symbols | relationships | wall | budget |
| --- | --- | --- | --- | --- | --- |
| declared `corpus_subset` (Flutter framework) | 399 | 23,952 | 88,098 | 281.9 s | < 600 s |
| **live `ProxiCall/lib`** | **1,294** | **265,148** | **675,964** | **202.5 s** | **< 600 s, met at 3.24x the file count** |

Extrapolated to the declared 400-file scale the live corpus would be **62.4 s**, so
the budget is met with a wide margin rather than narrowly. Peak RSS 1,174.6 MB on
1,294 files, against 619.5 MB on 399 — *lower* per file.

**The throughput figures are NOT like-for-like and should not be compared as a
speed-up.** The live run reports 1,310 symbols/s against the declared 85. The
declared `corpus_subset` is a Flutter-framework ERROR SCAN — it walks every node
looking for parse failures and reports "0 error files" — over framework files that
are far larger than ProxiCall's, while the live run only analyses. Reading 15x out
of that difference would be reading two different jobs.

No pathological hotspot either: the 20 slowest files hold **26.5%** of wall time, and
they are the generated `l10n/generated/app_localizations_*.dart` set — ~30 files of
400–965 KB, each declaring ~5,353 real getters. A tail that flat is a corpus-shape
fact, not a per-file pathology, and it is the same set that supplies 48% of all
`property` symbols.

### What this wave cost in latency, measured A/B

The budget question is not "is the analyzer fast" but "did adding `references` make it
slower, and by how much", and the declared artifact above cannot answer it: it is
sealed at 2026-09-14 (`bbSeal.sealedAt`), predates every change in this wave, and
`script/m60/analyzer-complexity-gate.ts` scores dart **unscorable** because its corpus
row carries no `loadAvg1`, no `loadQuiet`, no `userCpuMsPerFile` and no
`corpusManifest` — 40 of the gate's 44 lanes are in the same state, so it is a
project-wide condition and not a dart finding. Its row is also not reproducible from
the primary corpus: it measured `/tmp/dart-corpus` at 281.9 s for 399 files (707
ms/file) where the same instrument on real corpus files runs at 129–165 ms/file.

So the delta was measured directly, alternating the two analyzer blobs so the load
condition is shared rather than assumed: 300 files (5 repositories × 60, stride),
`BB_DART_CONC=1`, runs in the order AFTER, BEFORE, AFTER, BEFORE.

| analyzer | run 1 | run 2 | mean | per file | symbols | relationships |
| --- | --- | --- | --- | --- | --- | --- |
| this wave's HEAD | 49,450 ms | 50,111 ms | 49,781 ms | 165.9 ms | 15,154 | 48,306 |
| pre-M14 `8286c7391` | 49,390 ms | 48,532 ms | 48,961 ms | 163.2 ms | 15,154 | 47,882 |
| **delta** | | | **+820 ms** | **+2.7 ms/file** | **0** | **+424 (+0.89%)** |

**+1.67% wall for +424 edges (+0.89%), and the symbol count is unchanged** — the whole
cost is the type-mention pass and nothing else. The 424 are all `references` (430
emitted, less the 6 R7 rows the filter removes: 5 `uses`, 1 `contains`). Against the
declared 400-file corpus budget of 600 s, 400 files at the measured 165.9 ms/file is
66.4 s, so the addition is 9.0x inside the budget rather than a marginal pass — and
that projection is stated as a projection, not as a measurement of the declared
`corpus_subset`, whose file set this lane cannot re-derive.

Hot-path audit: single iterative AST traversal (explicit stack, no recursion
depth risk); scope carried per-frame as immutable snapshots (no shared
mutable stack — children are processed later from the DFS stack, so scope
state travels with each frame); per-member dedup via `Set` keys; containment
from `ownerName` in one pass; call source resolution O(1) leaf extraction
from the signature preceding the `function_body` sibling; override
resolution via name-keyed `Map` + companion set; `findSignatureIn` bounded
by a depth guard. No O(n²) or per-symbol O(n) scans.

## Differential ground truth

- Ground truth: `validation/m12/ground-truth/dart.json`
  (authority: `manual_audit`; **156 facts**, amended 2026-09-24)
- Result: `validation/m12/results/dart-differential.json`
- Precision 1.000 / recall 1.000 / FP 0 / FN 0 / **unknown 5**,
  `earliestFailingLayer: none`, `parseErrors: 0`

**Read those numbers for what they are.** They are 1.000 over **five
hand-written fixture files**, and the truth document says in its own words that it
"predated three waves that landed on the analyzer" — the `uses` surfaces, overrides
through an implemented interface, and instantiates for a const constructor. It was
re-audited against fixture source and all 32 apparent false positives were found
to be correct edges, so the truth was stale rather than the analyzer. The 5
`unknown` are the analyzer's deliberate sub-threshold refusals (bare member reads
at confidence 0.6), pinned `expectedState=unknown` so that a wave which stops
emitting them fails rather than passing quietly.

### Oracle coverage — every compared class now has DART-DERIVED truth

This section used to say *"73.6% of the graph is checked by a non-Dart rule"* and
that the Dart oracle region contained "zero mentions" of `contains`, `overrides`,
`imports` and `exports`. Both statements were FALSE when written (the oracles
existed; the sentence had outlived them) and neither is true now:

| classes | oracle | Dart-derived? |
| --- | --- | --- |
| `calls`, `instantiates`, `extends`, `implements`, `mixes_in`, `uses` | `deriveDartEdges` + `deriveDartBareUses` (`script/m14/differential.ts`) | **yes** |
| `contains` | `script/m14/oracles/dart-contains.ts` → `deriveDartContainsTruth` | **yes** |
| `overrides` | `script/m14/oracles/dart-overrides.ts` → `deriveDartOverridesTruth` (handed the same closed member sets as the analyzer) | **yes** |
| `imports`, `exports` | `script/m14/oracles/dart-imports.ts` → `deriveDartImportsTruth` (default `uri` + every `configuration_uri` alternative) | **yes** |
| `references` | `script/m14/oracles/dart-references.ts` → `deriveDartReferencesTruth` | **yes** |
| `part_of` | `script/m14/oracles/dart-part-of.ts` → `deriveDartPartOfTruth` | **yes** |
| `renders` | the mirror inside `deriveDartEdges` (Flutter `build` → returned capitalized construction) | **yes** |

All of them are ADMITTED on both sides of the comparison (the analyzer-side
allowlist and the truth push land together — the #910/G7 rule this file records).
Measured on three consecutive 25-file rotations of the ProxiCall lane: coverage
100% / 100% / 100%, `MISSING` 0 / 0 / 0, unexplained 1 / 0 / 0 — the single
unexplained row a cross-file inherited read whose BASE is declared in another file,
which one tree cannot derive (the boundary is stated in `deriveDartBareUses` rather
than guessed).

### Cross-language rows: the policy now covers every label

Nothing in this analyzer decides that a member read belongs to another language. The dart
side publishes an unqualified member read (correct within Dart); the shared resolver
(`src/ast/parallel-indexer.ts`) binds by name, and its P02 gate used to refuse a
cross-language binding only for `imports`/`calls`/`instantiates`. That list was the order
the defect was found in, not a statement about labels: a `uses` read of `raw.png` cannot be
satisfied by a JavaScript `png` any more than a call can. Measured before the fix: **1,028**
cross-language bound rows from dart sources alone (774 `uses` to JavaScript, 84 to Python,
51 to TypeScript, 43 `renders` to TypeScript, 31 to TSX, 28 to Bash, 12 `implements` to
JavaScript, 3 to SQL, 1 `renders` to TSX), every one `name-only` at confidence 0.5 and
`is_cross_language = 1`.

**The rule now names every declaration-bearing label** — `imports`, `exports`, `calls`,
`instantiates`, `uses`, `references`, `renders`, `implements`, `extends`, `mixes_in`,
`overrides`, `part_of`, `contains`, `decorates` — with the same declared-pair exemption
(`P02_BRIDGE_PAIRS`: java-scala, ts-js, c-cpp, …). The pass also clears a stale
`bindingPolicy` marker when it finds one on a BOUND row: a marker describes a refusal, and
a later re-binding used to leave it behind. That is what produced the intermediate
"5,214 refused but bound" reading — a **stale-marker artifact** (an earlier run refused a
name, a later run bound a different symbol, the label stayed), not a resolver ignoring its
own refusal. A marker that can describe a row it does not apply to is worse than none: it
makes the one instrument that attributes cross-language defects report a machinery failure
that is not there.

Evidence, all runnable:

- `validation/m14/fixtures/dart/cross-language-binding.ts` — the pipeline control on a
  two-language project: A dart `uses`/`calls` refuse the language jump, C a same-language
  dart read still binds (`Box.size`), D the declared ts|js pair still binds, E the mutant
  (policy disabled) reproduces the defect.
- `validation/m14/fixtures/dart/p02-gate-db-proof.ts` — the whole-corpus database COPY:
  on the live ProxiCall index it unbound **1,540** rows and degraded 330; after the pass
  **11** bound cross-language row groups remain, every one a declared bridge pair,
  **0 undeclared and 0 stale markers**. The source database is never written.
- `script/m14/dart-cross-language-census.ts` — the stored-graph census; it is only as fresh
  as the last index and splits marker-carrying rows so a stale index cannot be misread.
- `script/m57/verify-p02-name-binding.ts` — 18/18 assertions pass, and the mutant arm fails
  as designed (the gate is load-bearing).

This is shared machinery, changed in the same pass as the dart evidence because the label
list was the defect. The remaining caveat is index freshness: a graph built before the
widening keeps its old bindings until the next index run; the census says so when it sees
them rather than reporting them as current.

## Live corpus measurement

`$HOME/ProxiCall` — **1,294 `lib/` files, 0 parse errors**, 265,148
symbols and 675,964 relationships.

| relationship | count | | symbol kind | count |
| --- | --- | --- | --- | --- |
| contains | 260,102 | | property | 222,924 |
| overrides | 229,416 | | method | 32,261 |
| uses | 122,819 | | constructor | 3,877 |
| calls | 35,334 | | class | 3,721 |
| instantiates | 17,731 | | enum_member | 1,581 |
| imports | 7,155 | | enum | 294 |
| extends | 2,917 | | function | 261 |
| implements | 305 | | constant / extension / type / mixin | 145 / 50 / 19 / 14 |
| exports | 185 | | variable | 1 |

Two of those counts look impossible and are not, both audited rather than
believed:

- **`property` 222,924 (172/file)** — 48.0% is 20 generated localization files at
  **5,353 real getters each**, across 30+ locales.
- **`overrides` 229,416 (177/file) against 32,261 methods** — duplication factor
  **1.0x**, **zero** rows where source === target, and the pairs are genuine
  Flutter overrides (`_EmptyState.build -> StatelessWidget.build`,
  `lerp -> ThemeExtension.lerp`). 926 of 1,294 files carry at least one.

The 2,581 duplicated symbol NAMES in 668 files were broken down and are **all
legitimate**: 1,401 are a different owner (a file declaring both an interface and
its implementation), 1 is an accessor pair under DARTD12's `owner:name:kind` key,
and **all 75** same-kind same-owner cases are `constructor` — the required
consequence of DARTD3, since Dart constructors have no distinct name. Same-kind
same-owner duplicates, which DARTD20 forbids: **zero**.

## Corpus validation

- Corpus target: `validation/m12/corpus-manifest.json` → `flutter@68dc5cf`
  (pinned revision; 1,729 tracked `.dart` files under `packages/flutter` —
  real framework source)
- Sample: 400 tracked Dart files (deterministic first-400 sorted,
  `validation/m12/results/dart-corpus-sample.txt` (no longer in the tree; the corpus population is recorded in the 2026-11-27 whole-population file))
- Symbols 23,952 / relationships 88,098 / wall 281.9 s / **0 crashes /
  0 timeouts / 0 error files** — clean corpus validation (fresh parser per
  file, mirrors production pipeline; scan script
  `script/m12/dart-corpus-errors.ts`)
- Grammar note: the corpus scan is what exposed the pre-Dart-3 grammar gap
  (75.5% error rate); the upgraded grammar was built from upstream master
  and the fixtures were re-verified against it before commit.
- **The manifest numbers above are stale, and the drift is repo-wide rather than
  Dart's.** They sit in `corpus-claims-gate.json` `unbackedClaims` — as do
  **74 entries covering every one of the 36 languages**, with only 5 of 42
  languages (css, scss, objective-c, lua, yaml) carrying a real backing artifact.
  Dart's own corpus IDENTITY is `pass` (`dart-http@92b20d12(clean)`). The pinned
  candidate `proxicall@383e603e(dirty)` reads `resolves-historical`, but that exact
  revision is a candidate for **typescript, dart, python and bash** — one repo
  serving four lanes. Dart is simply the most-stale of the cheap comparisons
  (7.7× against live; the typescript lane's own manifest is 1.8×).
- **No perf figure exists for the live corpus.** 281.9 s is the 400-file sample
  against a 600 s ceiling; the live `ProxiCall/lib` has grown to 1,294 files
  (~3×) since the budget was set, so the budget is met on the sample and unknown
  on the corpus.

## Evidence pointers

- Fixtures: `validation/m12/fixtures/dart/`
- Ground truth: `validation/m12/ground-truth/dart.json`
- Differential: `validation/m12/results/dart-differential.json`
- Complexity: `validation/m12/results/dart-complexity.json`
- Corpus sample: `validation/m12/results/dart-corpus-sample.txt` (no longer in the tree; the corpus population is recorded in the 2026-11-27 whole-population file)
- Grammar wasm: `wasm/tree-sitter-dart.wasm` (rebuilt from
  `UserNobody14/tree-sitter-dart` `be07cf7`)
- Regex census: `validation/m12/results/regex-census.json` — **it contains no `dart` key
  and no `dart` string**, so it is not evidence about this lane in either direction. The
  number that is evidence is `npx tsx validation/m14/fixtures/dart/regex-census.ts`:
  0 `RegExpLiteral` nodes and 0 `RegExp` constructions over the 16 lane-owned files
  (17 scanned — the census counts itself and excludes itself only from the match set), by
  AST. See §Regex inventory.
- Analyzer hygiene: `script/m14/verify-analyzer-hygiene.ts` — **Dart clean** (the
  gate reports 3 findings on this branch and none is Dart: `bare-node-identity-comparison`
  in `real-cpp-analyzer.ts:170`, `bare-node-identity-comparison` in the haskell
  analyzer at :1157, and `node-identity-comparison` in `real-elixir-analyzer.ts:942`).
  Run it with `bun` — under `npx tsx` the script dies on `__dirname is not defined
  in ES module scope` at line 27 and prints nothing, which reads as a clean lane.
- Spec: `script/m14/spec/dart-completeness.json` — 95 handled / 106 internal-silent
  / 6 re-scoped gaps / 33 ruled decisions
- Reviews: the lane's review record is this file's own measurement sections plus
  `script/m14/spec/dart-completeness.json`; `reviews/dart/` does not exist in the tree
  (older citations named five documents there, and a reader could not open any of them)
- Fixtures (current): `validation/m14/fixtures/dart/` — 60 `.dart` fixtures with authored
  expectations, and the harness reports `summary: {"dart":{"pass":69,"fail":0}}` (the
  nine extra checks are the shape/control scripts in the same directory, e.g.
  `error-region-emission.ts` and `index-completeness-claims.ts`).

## Known limits of the evidence

1. **~~40 Dart mutants exist and NONE can execute.~~ RESOLVED — this limit no longer
   holds and the entry was stale.** It claimed `script/m14/mutate-analyzer.ts` does not
   parse (the `xml/implicit-xml-prefix-unbound` transform malformed since `f5f002c6`), so
   "40 mutants" was a claim rather than a measurement. Re-measured on this branch:
   `BB_MUTANT_ONLY="dart/" bun run script/m14/mutate-analyzer.ts` prints
   **`all 42 mutants caught - the gates can fail (BB_MUTANT_ONLY="dart/" filtered 1483 -> 42)`**,
   so the harness parses, the suite runs, and 42 mutants execute and are all caught. The
   count also moved 40 → 42. Kept as a numbered entry rather than deleted, because a
   limit that was believed for several waves and then measured away is evidence about how
   long a stale claim survives without re-derivation.
2. **Every compared Dart class has Dart-derived truth** — see the oracle table above.
   `contains`, `overrides`, `imports`, `exports`, `references`, `part_of` and `renders`
   all have lane-owned oracles AND are admitted to the compared set, so the old entry
   ("`overrides` and `references` are still outside the differential's compared set") is
   retired. The remaining boundary is narrow and declared: a read of a member whose
   DECLARING BASE is in another file depends on the project index, and the one-tree
   oracle cannot derive it (1 unexplained `uses` row in one of three 25-file
   rotations; 0 in the other two).
3. **The differential's 1.000 is five fixture files** against an audit that says it
   predates three analyzer waves.
4. **No corpus-scale perf figure** on the declared corpus, and the corpus is ~3× the
   sampled size — though the live `ProxiCall/lib` figure below is measured on 1,294 real
   files and is not a projection.
5. Two recorded suspicions were measured out of existence and are kept as such: a
   pattern binding shadowing a field (the metadata proves a 0.9 local read, not a
   0.6 member read; 0 collisions across 1,294 files) and the assumption that the
   78 missed `Enum.member` pattern constants were the whole story (2,405 edges
   were recovered, 516 resolvable).

## Docs: this file

## Issue

Closes M12.11 (GitHub issue #150).

## Member naming: operators are a lane contract

An operator member is published as `operator <token>` — `operator ==`,
`operator []`, `operator +` — never as the bare token. This is a deliberate
cross-language contract, the same shape kotlin's phantom members use, and it is
load-bearing rather than cosmetic:

- `operator_signature` has **no name field and no named children**. The member's
  identity lives in an anonymous token, so there is nothing to name it from
  without walking children positionally.
- The bare token is not a legal identifier and collides with unrelated
  syntax. A synthesized spelling that can never collide with a real Dart
  identifier is what makes the member nameable at all.
- Both the analyzer and `script/m14/oracles/dart-contains.ts` implement the
  contract independently — the oracle from the contract, never from the
  analyzer's table.

Reading a bare `==` off an `operator_signature` is therefore a bug in either
implementation, and the fixture battery pins the contract in both directions.

## Measured state — and a 2026-10-01 reading that no longer reproduces

### Re-measured 2026-10-04, every headline number in this file

A second pass re-ran every instrument on this branch rather than trusting the figures
already written here. **What reproduced, exactly:** the arbiter at n=120 (9/10, 8,290
edges, 120/120, `degraded 0`) and n=400 (10/10, 53,252, 400/400, `degraded 0`); all ten
census counts over 2,735 files (43,042 / 110,679 / 119,515 / 10,657 / 5,265 / 302 /
4,730 / 758 / 90,352 / 18,374); every breadth row; all four zero-fields
(`emptySymbolNames`, `emptyOrUnknownKind`, `unknownEndpoints`, `degradedFallbacks`);
the 10×9 incoming table AS PINNED AT `c48f381d1` — **not** as a reading of this tree,
which 24 of its 90 cells no longer match, so the 144,032 unresolvable rows across all
six buckets, the 490,135 ambiguous targets and the 1,829 residual split six ways are
three more pinned figures and three more corrections; the
`zero-contains` accounting (882 + 101 + 51 + 5 = 1,039); the 2.0117% export base rate
and P(none)=8.73% at n=120; `type-position-probe` at 75,769 mentions / 3,460 resolvable
/ 4.57%; the `references` oracle at 1,203/1,203 over 799 files; 16/16 fixtures;
42/42 mutants; 37/37, 14/14 and 38/38 shape batteries; the r7 truth cost at 9 rows /
525 files; and the differential, forced fresh, at 6,120/6,220 covered with 0 unexplained
and 100 + 14 MISSING, all `overrides`.

**A fourth pass, same day, re-ran every instrument a third time and changed four more
figures in this file.** All ten census counts, every breadth row, all four zero-fields,
the whole 10×9 incoming table, 144,032 / 490,135 / 296,854 / 1,829, the arbiter at both
n=120 (9/10, 8,290, 120/120, degraded 0) and n=400 (10/10, 53,252, 400/400, degraded 0),
16/16 fixtures, 42/42 mutants, the 37 / 14 / 38 shape batteries, the `references` oracle
at 1,203/1,203, the 4/4 mutant battery, the regex census at 0 over 19 files / 8,559
lines, the zero-`contains` accounting, `type-position-probe` at 75,769 / 3,460 / 4.57%,
the 2.0117% export base rate, and the r7 truth cost at 9 rows over 525 files **all
reproduced exactly**. What did not:

- **The differential did not reproduce, and this section's own claim about it was the
  error.** Two lines below recorded coverage percentage, MISSING and unexplained as
  "identical across rotations" on the evidence of two adjacent rotations. Rotations 78
  and 79 read 58.9% with MISSING 11,935. The generalisation was made from n=2 and the
  swing is a factor of 119 on MISSING. It is corrected in place, with the mechanism
  measured — 38 of 2,351 proxicall files each carry 5,353 `overrides` truth rows and a
  60-file draw contains one with probability 62.4%.
- **`[BB-HANG]` run count n=5 → n=6 → n=7**, and run 6 localizes the population:
  runs 1 and 6 share `dart-sdk/pkg/_fe_analyzer_shared/lib/src/flow_analysis/` and
  runs 2–5 share `dart-sdk/pkg/analysis_server/integration_test/edit/`, so five of six
  sit in two dart-sdk subtrees rather than spreading across 33,692 admitted files.
  **Run 7 (2026-10-04, sixth re-measurement) names
  `dart-sdk/pkg/analysis_server/test/lsp_over_legacy/execute_command_test.dart`** —
  a seventh distinct file, and a THIRD subtree: it is under `pkg/analysis_server/`
  like runs 2–5 but under `test/lsp_over_legacy/` rather than
  `integration_test/edit/`. Six of seven still sit in two subtrees. Run 7 also
  reproduced the rest of the shape exactly, `[BB-PARSE-ERR]` for
  `execute_command_test.dart` and for
  `dart-sdk/pkg/analyzer/lib/dart/analysis/analysis_context_collection.dart` before
  the hang, then `exit 1`. The new file is innocent on the same evidence as the other
  six: parsed alone through production `parseFile` it returns **3 symbols, 21 rels**
  with no error, so `hang-file-innocence.ts` now reads **7 of 7 clean** and the two
  properties below hold across all seven.
- **The hang-file innocence probe's per-file PARSE TIMES are not a measurement** and
  the table now says so: `flow_analysis_log.dart` parsed in 935 / 1022 / 1690 ms on
  three runs of the same 20,272-byte file, a 1.81x spread, while its `32 symbols,
  136 rels` was identical on all three. Determinism is in the counts, not the
  milliseconds, and a reader checking it should compare those. **Run 7's file makes
  the point harder: the same 1,173-byte file parsed in 1013 ms when handed to the
  probe alone and 39 ms when handed to it as the seventh of seven — a 26x spread —
  while `3 symbols, 21 rels` was byte-identical both times.** Any latency number
  derived from this probe, including a reader's own spot check, is measuring the
  machine.
- **`script/m12/verify-regex-census.ts` now PASSES** — `census entries: 5 | HEAD scan: 5
  | working-tree scan: 5`, `missing 0`, `stale 0`, `unclassified 0`, `mislocated 0`. It
  read 14 MISSING and 25 STALE rows over six other analyzers two paragraphs ago, and the
  504 merged commits carried the entries those lanes owed. This lane contributes 0 to
  either list, which is the state item 10 asks for; the gate passing is a fact about the
  repository and **not** a measurement of this lane, whose own property is established by
  the AST census — re-run in this pass at **0 `RegExpLiteral` nodes and 0 `RegExp`
  constructions over 19 lane-owned files / 8,560 lines** (was quoted as 18 / 8,337; the
  merge and this wave's one-line addition to `hang-file-innocence.ts` moved both).
- **`script/m14/verify-honesty.ts` fails with 21, not the 23 recorded above, and the
  difference is upstream rather than this lane's.** Re-run after the base merge
  (exit 6): 10 banned-term, 9 declared-input sets, 1 milestone check, 1 freshness
  rule. The 9 + 1 + 1 shape is unchanged; the banned-term rows fell from 12 to 10
  because `validation/m14/fixtures/php` and `.../sql` are no longer named — those two
  fixtures were fixed by the 504 commits the merge brought in. The 10 that remain are
  `fixtures/{c,clean,csharp,html}` (2 rows in `csharp` and `html`), `grammar-pins.json`
  (2 rows, `perfect` and `complete`) and `results/{M14.0.F11.fsharp,M14.0.F5,
  M14.0.JS-CENSUS}.json`, `results/archive/fsharp-shape-census.json`. **Zero name a dart file** — the only
  `dart` string anywhere in the output is `dart-http` in the passing `corpus pins
  present` line, which is a corpus repo name and not a finding. The declared-input
  counts are large (F2 alone reports 2,549) and are a property of the merge, since
  the merge changed the declared inputs of every artifact in the tree.
- **`script/m14/verify-doc-truth-emissions.ts` still cannot run under `npx tsx`**
  (`ReferenceError: __dirname is not defined in ES module scope`, exit 1) and still
  reports `UNDOCUMENTED [dart] calls` under `bun run` — item 12's `parseClaimTable`
  off-by-one, unchanged. `verify-analyzer-docs.ts` reports dart's row clean
  (`missingSections: []`, `ontologyGaps: []`) across 8 required sections. Both scripts
  write supervisor-owned artifacts; the two this run touched
  (`docs/DOC-TRUTH-EMISSIONS.md`, `validation/m14/results/analyzer-docs.json`) were
  reverted uncommitted.

**What did not reproduce is recorded as corrected, in the sections that carry it:** the
`28 further positions` of the type inventory (33 positions exist — this section's "28"),
the quoted regex-census block (`16 (7881 lines)`, which matched no run — now 18/8,337
with the self-count explained), the `document_color_test.dart` row that named a
basename two tracked files share, and the `[BB-HANG]` run count (n=2 → n=3 → n=4 → n=5 →
n=6, each new run naming a hang file no earlier run named and each innocent on the same
evidence as the first).

**A third pass, same day, changed two more figures in this file, both from the same
cause.** A quoted instrument block is a measurement of the tree *at a commit*, and a
later commit that touches a file the instrument counts invalidates it silently:

- The regex-census line count moved 8,185 → 8,186 (real `wc -l` 8,168 → 8,169) because
  `b1b02d2b8` added one line to `validation/m14/fixtures/dart/census.ts` — a commit about
  the census's own JSON field, a file carrying no regex — and then to 8,337 / 8,319 when
  this wave added `hang-file-innocence.ts` to the lane-owned set. `RESULT: 0 regexes`
  could not move through either change, because a line with no `RegExpLiteral` adds no
  match.
- The `zero-contains` accounting table said `declaration WITH members, >1 MB | 4` and
  totalled 1,038 with a hand note that one file was double-counted. The probe's own
  `filesWithMemberDecls` is **5**, and the code block already printed below that table
  listed 5 files. The 4 counted only the files over 1 MB; the fifth,
  `patternVariableDeclaration_inClass.dart` (35 B), is an `ERROR`-bearing parse case, so
  the table counted one population under two criteria and corrected the total by hand.
  Now 5, totalling 1,039, with the 96 + 5 = 101 split named.

The two instruments agreed with each other and disagreed with the prose both times,
which is the argument for reading the instrument's output rather than the file that
quotes it.

**A fifth pass, on a branch that had fallen 504 commits behind, changed nothing and
made two things reproducible that were not before.** `origin/analyzers/ontology-laptop-b`
had advanced past this branch's merge point `c48f381d1` by 504 commits, and the
supervisor had already merged this lane's work up to that commit. Two consequences,
both measured before anything else was touched:

- **`script/m14/firing-check.ts` was absent from this branch and present in the
  base**, so every arbiter figure quoted above — `9/10` at n=120 and `10/10` at
  n=400 — had been produced against the analyzer *after* the supervisor merged it,
  not against a tree a reviewer could reconstruct from this branch alone. The base
  was merged in (`git merge origin/analyzers/ontology-laptop-b`, clean, zero
  conflicts, and `git diff c48f381d1..origin/analyzers/ontology-laptop-b` over
  `src/ast/real-dart-analyzer.ts`, this doc and `validation/m14/fixtures/dart/` is
  empty — no other lane touched this lane's three files). Re-run against the
  merged tree, **both figures reproduce exactly**: n=120 reads `9/10 fired, 8290
  edges, 120/120 files, degraded 0` and n=400 reads `10/10 fired, 53252 edges,
  400/400 files, degraded 0`. The 10/10 is therefore the supervisor's own
  instrument, reading this analyzer, on this branch — not a figure inherited from a
  merge.
- **The census reproduces exactly, including the wall time.** `BB_DART_CONC=1` over
  the same 2,735 files: all ten counts (43,042 / 110,679 / 119,515 / 10,657 / 5,265 /
  302 / 4,730 / 758 / 90,352 / 18,374), all ten breadth rows and their five-repo
  spreads, `filesWithoutContainsCount` 1,039, `symbols` 134,606, `sampleFiles` 2,735,
  `emptySymbolNames` 0, `emptyOrUnknownKind` 0, `unknownEndpoints` 0,
  `symbolsNamedUnknown` 20, `parseFailures` 0, `structuralFallbackFiles` 4, and every
  cell of the nine-column resolution table. `wallMs` 337,371 = 5.62 min, which is the
  sample-dependent figure the third pass already declined to quote as a constant.
  Fixtures 16/16 and the scoped mutant run 42/42 with 0 survivors also reproduce.

  **Three cells of the six-questions table above did not reproduce, and all three are
  rounding, not a change in the graph.** `calls` `both∈sample` 66.6% → **66.7%**
  (28,692/43,042 = 66.665%), `uses` `both∈sample` 69.2% → **69.3%**
  (76,660/110,679 = 69.254%) and `uses` `both∈repo` 60.1% → **60.2%**
  (66,665/110,679 = 60.224%). The edge counts, and every other cell of all ten rows,
  are byte-identical to the fourth pass — so the earlier three were truncated rather
  than rounded, and the table now carries what the instrument prints. A reader
  comparing percentages between runs of this table should expect ±0.1 on cells whose
  third decimal is near 5, which is a property of the display and not of the analyzer.

  Per-type confidence, which the table summarizes, also reproduces: min/mean is
  `calls` 0.4/0.9, `uses` 0.6/0.864, `references` 0.95/0.95, `overrides` 0.8/0.804,
  `instantiates` 0.95/0.95, and exactly 1.0/1.0 for `contains`, `imports`,
  `exports`, `extends` and `implements`.

The one thing this pass found that earlier passes had not is item 17 under
*Shared-machinery needs*: the mutation gate **cannot complete**, and the invocation
the lane prompt documents does not scope. It was invisible here for four passes
because this lane's own mutants were only ever run through
`BB_MUTANT_ONLY="dart/"`, which filters `selected` before the harness ever reads
`m.language` — the defect lives in the branch of the harness that a scoped run skips.

**A seventh pass, on a tree where the arbiter is now present, reproduced every figure
above and added a fifth rotation data point to the bimodality claim.** Run in the
foreground, sequentially, no polling:

| instrument | reading on this pass | matches the figure in this file |
| --- | --- | --- |
| `firing-check.ts --files 120 dart` | `9/10 fired, 8290 edges, 120/120, degraded 0`, `exports` absent | yes, to the edge |
| `firing-check.ts --files 400 dart` | `10/10 fired, 53252 edges, 400/400, degraded 0` | yes, to the edge |
| `census.ts`, `BB_DART_CONC=1`, 2,735 files | all ten counts, all ten breadth rows and their five-repo spreads, all nine resolution columns, `emptySymbolNames 0`, `emptyOrUnknownKind 0`, `unknownEndpoints 0`, `symbolsNamedUnknown 20`, `structuralFallbackFiles 4`, `filesWithoutContains 1039` | yes, every cell |
| `incoming-census.ts`, `BB_DART_CONC=1`, 4,788 files | `960,634` relationships, `337,440` symbols, `symbolsNamedUnknown 74`, ambiguous `490,292` (= 63,015 two-to-five + 427,277 six-plus), closable `296,855`, no-symbol `143,833`, unexplained `1,817`, `overrides` both-ends-repoFull `230,505` = 93.0% | yes, all eight post-merge figures |
| `run-fixtures.ts --lang dart` | `{"dart":{"pass":16,"fail":0}}` | yes |
| `mutate-analyzer.ts` with `BB_MUTANT_ONLY="dart/"` | `all 42 mutants caught`, `filtered 1789 -> 42`, 0 survivors | yes |
| `verify-dart-{contains,overrides,references}.ts` | 37 PASS / 0 FAIL, `14/14 shapes exact`, 38 PASS / 0 FAIL | yes |
| `regex-census.ts` | `files scanned: 19 (8560 lines)`, `RESULT: 0 regexes` | yes |
| `rel-type-coverage-gate.ts --langs=dart` | CHECK 1 `2 un-audited: ["overrides","references"]`; CHECKs 2–4 clean | yes |
| `verify-regex-census.ts` | `census entries: 5 \| HEAD scan: 5 \| working-tree scan: 5`, `missing 0`, `stale 0`, `unclassified 0`, `mislocated 0`, `PASSED` | yes |
| `verify-analyzer-docs.ts` | dart row `present: true`, `missingSections: []`, `ontologyGaps: []` | yes |
| `verify-honesty.ts` | `21 failure(s)`, and the only `dart` substring in the whole output is `dart-http` inside the PASSING `corpus pins present` line | yes — no dart file is named |
| `verify-doc-truth-emissions.ts` | still `ReferenceError: __dirname is not defined in ES module scope` under `npx tsx`; under `bun run` still `UNDOCUMENTED [dart] calls` pointing at `docs/analyzers/dart.md:58` | yes, item 12 unchanged |

The three supervisor-owned artifacts those gates wrote to disk
(`docs/DOC-TRUTH-EMISSIONS.md`, `validation/m14/results/analyzer-docs.json`,
`validation/m60/results/rel-type-coverage.json`) were reverted uncommitted, as §Ownership
requires.

**The differential, at two rotations not yet recorded, and it is the 98.4% branch
again.** `--force-fresh`, one lane per invocation:

| lane | rotation | tree-truth / covered | ratio | MISSING | analyzer edges | unexplained | heuristic |
| --- | --- | --- | --- | --- | --- | --- | --- |
| `proxicall:dart` | 80 | 6162 / 6062 | **98.4%** | **100** | 5,562 | **0** | 0 |
| `dart-http:dart` | 75 | 2277 / 2263 | **99.4%** | **14** | 2,106 | **0** | 0 |

So the ratio has now read 98.4% at rotations 73, 74 and 80 and 58.9% at 78 and 79 —
**four of five recorded rotations were the high branch** at the time of this pass,
which strengthened the bimodal reading rather than softening it, and the truth-row
denominators moved again (6,220 →
6,162 on proxicall, 2,280 → 2,277 on dart-http) exactly as the denominator-stability
paragraph above predicts. Every printed MISSING row on both lanes is `overrides`, which
is §DERIVATION predicting the residue by label rather than by count. `unexplained` is 0
on both lanes at both rotations, and that is the fifth consecutive reading of 0.
**The eighth pass added rotation 81 on the low branch, so the split is now 3 high to
3 low and "four of five" is superseded rather than merely extended** — see the eighth
pass below.

**Item 17 was re-verified mechanically rather than quoted, and both halves hold.**
The array was walked in declaration order with the spread files resolved through their
imports: **absolute index 80 is `PROTOBUF_MUTANTS[27]`, which is
`protobuf/qualified-id-stopped-being-published`** — the entry with no `language` field,
and the only one of that file's 30 entries without one. The total is 1,789, printed by
the scoped run itself, so 1,789 − 80 = **1,709 entries never execute**. The crash site
is as stated: `mutate-analyzer.ts:18843` calls `clean(m.language)` → `runLang(lang)` →
`path.join(FIXTURES_DIR, lang)` at `run-fixtures.ts:506`, which throws
`TypeError [ERR_INVALID_ARG_TYPE]` on `undefined`. For (b), `main()` reads
`process.env.BB_MUTANT_ONLY` and nothing else; the only two `process.argv` uses in the
file are ROOT derivation at line 36 and the `endsWith("mutate-analyzer.ts")` entrypoint
guard at line 18,920, so `bun run script/m14/mutate-analyzer.ts dart` cannot scope. One
detail is recorded as approximate: this walk puts the last `dart/` entry at 1,723 where
the item says 1,718, and the same walk totals 1,794 where the run prints 1,789 — five
`id:` lines are being counted that the runtime does not, so the walk's absolute indices
are reliable only up to the first `dart/` entry, which it places at **1,049**, matching
the item exactly. The figures 1,789, index 80 and 1,709 are the ones the verdict leans
on and all three come from the runtime or from the ordered spread walk, not from this
approximate total.

**The census wall time moved again and this is the second pass to say so.**
`wallMs` 553,290 = 9.22 min on the same 2,735 files and the same `BB_DART_CONC=1`, against
337,371 = 5.62 min recorded above — a 1.64x spread with every count byte-identical. That
is the third measurement of a machine-dependent quantity in this file (the other two
being the hang-probe parse times), and it is why no latency figure derived from a
single run of a corpus sweep is quoted here as a property of the analyzer.

**What was NOT re-run, and why.** The latency A/B was not repeated: it alternates two
analyzer blobs over 300 files × 4 runs, and `src/ast/real-dart-analyzer.ts` has not
changed since `8e86c8364` (2026-10-03 23:47), so its AFTER column still describes the
analyzer at HEAD and its BEFORE column is pinned to `8286c7391`. The live-corpus
`ProxiCall/lib` figures (1,294 files, 675,964 relationships) were not re-derived —
that checkout is outside this worktree and is not the sampled corpus. The
`--dart-deps` index table was not re-run; it is a harness-side option over the
differential's own corpus. `script/m14/incoming-check.ts` was not re-run in the
fourth pass: it is shared machinery, and the committed `incoming-census.ts` measures
the same direction over 4,788 files with the per-type and per-cause breakdown this
lane's report needs.

**`incoming-census.ts` WAS re-run in this pass, and it is the one instrument whose
numbers did not survive contact with the base.** The edge population is
byte-identical — 960,634 relationships and every per-type `emitted` count to the
unit — but every resolution cell moved, all of them toward resolving, and the totals
this document quotes for that section are now **pinned to `c48f381d1` and superseded**.
The mechanism is measured and is not in this lane's code: `src/ast/pool-worker.ts`
split its universal symbol-name denylist and stopped unconditionally dropping nine
names that are only reserved in *some* languages, and **every one of the nine is a
legal Dart identifier**. Dart declarations carrying those names are now published —
`symbolsNamedUnknown` goes 0 → 74, total symbols 337,336 → 337,440 — so targets that
bound to nothing now bind. The corrected figures, the per-cell deltas and the
directions are tabulated under *Ambiguity* above. Read that section as a record of one
tree, not as this lane's present state.

The 2026-10-01 state was: both differential lanes at `--dart-deps=direct` plus the
vendored Dart SDK library tree, `proxicall:dart` 29,203/29,203 (100%) MISSING 0, and
`dart-http:dart` 2,288/2,288 (100%) MISSING 0. **That reading does not reproduce on this
checkout, and the reason is dated.** `script/m14/differential.ts:23153` carries its own
comment: on **2026-10-02**, a branch consolidation "took the REMOTE side", which drops
`overrides` from the compared set for dart as well as csharp/swift/cpp/go. The allowlist
filters the ANALYZER side only, so every `overrides` truth row now lands as a permanent
MISSING — which is the DERIVATION finding above, showing up in a coverage number.

Re-measured on this branch, both lanes at the default `--dart-deps=none`:

| lane | coverage | MISSING | unexplained | re-measured |
|---|---|---|---|---|
| proxicall:dart | 6120 / 6220 (98.4%) | **100** | 0 | 2026-10-04 (superseded — see below) |
| dart-http:dart | 2263 / 2277 (99.4%) | **14** | 0 | 2026-10-04 (superseded — see below) |

**CORRECTED 2026-10-04, later the same day: the 98.4% is one of TWO MODES, and
the second one is 58.9%.** Two further `--force-fresh` runs on this branch, at
rotations 78 and 79:

| run | proxicall truth/covered | ratio | MISSING | analyzer edges | unexplained |
|---|---|---|---|---|---|
| rotation 78 | 29131 / 17196 | 59.0% | **11935** | 16604 | 0 |
| rotation 79 | 29066 / 17131 | 58.9% | **11935** | 16549 | 0 |

MISSING rose from 100 to **11,935** — a factor of 119 — on the same code, the same
corpus and the same analyzer, and the section above had recorded coverage
percentage, MISSING and unexplained as "identical across rotations". They were
identical across *those two adjacent* rotations and are not identical across the
range. The generalisation was the error, and it was made from n=2.

**The mechanism is measured, not inferred.**
`validation/m14/fixtures/dart/differential-rotation-instability.ts` walks the parse
tree of `proxicall` and counts the population behind the swing:

```
tracked .dart files 2351
base  lib/l10n/generated/app_localizations.dart   class AppLocalizations: 5355 member names
generated subclasses carrying a base member name:
  files 38 of 2351 tracked (1.616%)
  own members across them            225,264
  members whose name the base declares 5,353 PER FILE, every one of the 38
P(a 60-file draw contains NONE)  3.762e-1
P(at least one)                  0.6238
```

So 1.6% of the repository's files each carry **5,353** `overrides` truth rows, a
60-file draw contains one with probability **62.4%**, and `11935 / 5353 = 2.2`
files' worth. The harness's own capped MISSING sample agrees: 11 of its 12 printed
rows are `app_localizations_bn.dart`. The 98.4% reading is the `P(none) = 37.6%`
branch and the 58.9% reading is the other branch, and **which one you get is decided
by a rotation counter, not by the analyzer.** `overrides` is the label the allowlist
drops for dart (§DERIVATION), so every one of those rows is a permanent MISSING by
construction — a property of the harness's label set meeting a generated-code
population, not a coverage fact about this lane.

`dart-http` moved too and by less: 2277/2263 MISSING 14 in the earlier session,
2287/2262 MISSING 25 now, at a nominally identical `rot 74`. The draw hash is
`549143339f0cfaa9` in both of today's runs and in neither recorded session, so the
rotation counter is not the only thing that moved between sessions. **The absolutes
in this section are not reproducible across sessions; the claim under them is.**

What survives every rotation and both sessions, and is what the verdict rests on:
**`unexplained` is 0 on both lanes in all six `--force-fresh` runs recorded here.**
That is the number that says the analyzer emits nothing uncorroborated, and it has
never moved. Coverage percentage and MISSING are properties of the draw.

The same caveat applies to the denominator's own stability, for the same reason.
`script/m14/differential.ts` picks the 60 files per lane with `coldPoolPick`, which
by design "draws never-sampled files each wave" and advances a per-lane rotation
counter on every run (`differential.ts:927-950`, seeded per rotation so it is
reproducible *within* a rotation and different *across* one). The two runs quoted
immediately above:

| run | proxicall truth/covered | dart-http truth/covered | ratio | MISSING | unexplained |
|---|---|---|---|---|---|
| rotation 73 | 6220 / 6120 | 2280 / 2266 | 98.4% / 99.4% | 100 / 14 | 0 / 0 |
| rotation 74 | 6162 / 6062 | 2277 / 2263 | 98.4% / 99.4% | 100 / 14 | 0 / 0 |

So the truth-row count moved by **58** on proxicall and **3** on dart-http between
two runs of identical code on an identical corpus. An earlier reading of this file
quoted the same absolutes as if they were fixed, which is how a rotating sample
becomes a lane property; the swing above is the same failure at a larger amplitude.

Both MISSING counts on those two runs are what §DERIVATION predicts (100 on the
60-file proxicall sample, 14 on dart-http), and both are entirely the excluded label
— the harness prints a capped 12-row sample and all 12 printed rows are `overrides`
on each lane, and `overrides` is the only label the allowlist drops for dart, so the
remaining rows cannot be anything else. `unexplained` is 0 on both lanes, which is
the number that means the ANALYZER is not at fault: nothing it emits is
uncorroborated.

`--dart-deps=direct` on this checkout reports `[project-index] dart deps=direct: +0
dependency files` — the vendored SDK tree resolves 439 files and 3,574 types (against
1,012 at `none`), but no package dependency does — and moves dart-http to
2290/2309 (99.2%) MISSING 19, unexplained 0. **It makes the MISSING count worse, not
better**, because a larger type index satisfies more override truth rows without
re-admitting the label. The 100% figure is reachable only by wiring `overrides` into
the compared set, which is §Shared-machinery item 2.

**What the 2026-10-01 state did establish, and still holds:** `unexplained` is 0 on both
lanes in every mode measured here, which is the claim that matters — every analyzer edge
either corpus measures is corroborated by independently derived truth, and the truth
publishes nothing the analyzer does not. The MISSING rows are the harness refusing to
compare a label, not a gap in the analyzer.

The last row to go was `CupertinoClientWithProfile._createProfile ->
CupertinoClient._createProfile`, and it had been misfiled as a reach problem — the
base is in the SAME file. The `isStatic` predicate reached to `previousNamedSibling`
and read that node's children, so `static Future<...> _hasData` rendered the ordinary
`_createProfile` after it static too, and the oracle's index held six of the class's
eight methods. A gate that misidentifies its subject does not fail loudly: it stops
counting, and the count is the only thing anyone reads.

### An eighth pass, and the one instrument that did not reproduce is this file's own table

Run in this pass, on this branch, every instrument above. **Reproduced exactly:** the
arbiter at n=120 (`9/10 fired, 8290 edges, 120/120 files`, `degraded 0`,
`notFired: ["exports"]`) and at n=400 (`10/10 fired, 53252 edges, 400/400 files`,
`degraded 0`); all ten census counts over 2,735 files (43,042 / 110,679 / 119,515 /
10,657 / 5,265 / 302 / 4,730 / 758 / 90,352 / 18,374), 134,606 symbols, 403,674
relationships, all four zero-fields, all twelve symbol kinds and all ten breadth rows;
the `zero-contains` accounting at 1,039; `export-population-probe` at 33,753 files /
679 (2.012%) / 2,040 nodes / 1 in ERROR / base rate 2.0117% / P(none)=0.0873 /
n≥148 and 0 export-bearing files in the arbiter's own 120-file draw;
`type-position-probe` at 75,769 mentions / 3,460 resolvable / 4.57% over 816 names /
1,000 files / 325 node types; the `references` oracle at 1,203/1,203 over 799 files
with missing 0 and unexplained 0; `hang-file-innocence` at 7 of 7 clean with every
symbol/rel count identical (32/136, 3/20, 9/84, 3/29, 3/20, 27/27, 3/21); 16/16
fixtures; 42/42 mutants; the 37/37, 14/14 and 38/38 shape batteries; the lane regex
census at 0 over 19 files / 8,560 lines and the repository census PASSED at 5/5/5;
`rel-type-coverage-gate --langs=dart` at 2 un-audited `["overrides","references"]`
with checks 2, 3 and 4 clean; `verify-honesty` at 21 failures with **zero naming a
dart file**; `differential-rotation-instability` at 38 of 2,351 files, 5,353 per file
and P(at least one) = 0.6238; and `incoming-census` at 337,440 symbols, 960,634
relationships, 74 `symbolsNamedUnknown`, 490,292 ambiguous, 296,855 closable,
143,833 binding to nothing and 1,817 unexplained.

**The differential ran at rotation 81 (proxicall) and 76 (dart-http) and reproduced
rotation 78's row exactly** — proxicall `29131 / 17196`, **59.0%**, MISSING **11935**,
16,604 analyzer edges, **unexplained 0**, draw hash `ab7eff6c5dba53fa`, and
`dart-http` at `2287 / 2262`, 98.9%, MISSING **25**, unexplained 0, draw hash
`549143339f0cfaa9`. **A rotation three apart drawing the identical 60 files, to the
analyzer-edge count, is not what "advances a per-lane rotation counter" predicts**, and
this file should say so rather than leave the reader to assume the counter varies the
draw on every tick: `differential.ts:927-950` seeds per rotation, and seeds 78 and 81
evidently select the same set. The doc's own bimodality argument does not depend on it
— what matters is that both branches were observed and `unexplained` was 0 on each —
but a reader checking the mechanism will find this. That is the sixth recorded
rotation and it lands on the 58.9–59.0% branch again, so the ratio has now read
**98.4% at rotations 73, 74 and 80 and 59.0% at 78, 79 and 81** — three high, three
low, which is the bimodality with an equal split rather than the 4-of-5 the seventh
pass could claim.

**What did not reproduce is this file's own 10×9 incoming table, and the failure is
the one this file has now made three times: a quoted instrument block is a
measurement of the tree at a commit, and it was quoted as a reading of HEAD.** The
edge population is still byte-identical — all ten per-type `emitted` counts match to
the unit, as they did in the sixth pass — and **66 of the 90 resolution cells still
match exactly**, with `imports`, `exports`, `extends`, `implements` and
`instantiates` unchanged in all nine columns each. The other **24 cells moved**, all
toward resolving:

| type | cell | pinned `c48f381d1` | this pass | Δ |
|---|---|---|---|---|
| calls | both ends, sample | 55,772 | 55,786 | +14 |
| calls | both ends, repoFull | 48,111 | 48,125 | +14 |
| calls | target unique | 18,993 | 18,995 | +2 |
| calls | target crowded | 30,478 | 30,497 | +19 |
| calls | target binds to nothing | 25,707 | 25,686 | −21 |
| uses | both ends, file | 56,417 | 56,465 | +48 |
| uses | both ends, sample | 158,944 | 159,039 | +95 |
| uses | both ends, repoFull | 137,653 | 137,748 | +95 |
| uses | target unique | 33,842 | 33,843 | +1 |
| uses | target crowded | 106,083 | 106,220 | +137 |
| uses | target binds to nothing | 53,553 | 53,415 | −138 |
| contains | both ends, file | 310,923 | 310,925 | +2 |
| contains | both ends, sample | 310,923 | 310,925 | +2 |
| contains | both ends, repoFull | 292,025 | 292,027 | +2 |
| contains | target unique | 14,197 | 14,198 | +1 |
| contains | target crowded | 285,604 | 285,605 | +1 |
| contains | target binds to nothing | 2 | 0 | −2 |
| references | both ends, file | 10,049 | 10,050 | +1 |
| references | both ends, sample | 10,131 | 10,132 | +1 |
| references | both ends, repoFull | 7,468 | 7,469 | +1 |
| overrides | both ends, sample | 232,941 | 232,979 | +38 |
| overrides | both ends, repoFull | 230,467 | 230,505 | +38 |
| overrides | target unique | 232,736 | 232,774 | +38 |
| overrides | target binds to nothing | 14,394 | 14,356 | −38 |

**Two of those 24 were already recorded in the delta table under *Ambiguity* — the two
`overrides` rows it names — and 22 were not.** The six totals that section corrected
(symbols, `symbolsNamedUnknown`, ambiguous, closable, noSymbol, unexplained) were
correct on the sixth pass and are correct again here, to the unit; what it under-
reported was the per-cell movement underneath them. The direction is uniform and is
the same one the sixth pass measured: `src/ast/pool-worker.ts` stopped dropping nine
names that are only reserved in *some* languages, every one of them a legal Dart
identifier, so declarations carrying them are published and targets that bound to
nothing now bind. `src/ast/real-dart-analyzer.ts` is byte-identical across the two
trees — `git diff c48f381d1..origin/analyzers/ontology-laptop-b` over it is empty —
and the identical edge counts are the proof that this analyzer's output did not move.

**The table above is therefore left pinned and labelled pinned, and its per-cell
successors are recorded here rather than written over it**, because a pinned table plus a
delta is a record two trees can both be read against, and an overwritten table is a
claim about one. The honest summary of the incoming direction is the
post-merge column, and it is in the delta table under *Ambiguity* plus the 24 rows
above.

### A ninth pass, which reproduced every figure and found the question nobody had asked

Every instrument re-run on this tree, in the foreground and sequentially. **Reproduced
exactly:** the arbiter at n=120 (`9/10 fired, 8290 edges, 120/120 files`, `degraded 0`,
`notFired: ["exports"]`) and at n=400 (`10/10 fired, 53252 edges, 400/400 files`,
`degraded 0`); all ten census counts over 2,735 files (43,042 / 110,679 / 119,515 /
10,657 / 5,265 / 302 / 4,730 / 758 / 90,352 / 18,374), 134,606 symbols, 403,674
relationships, all four zero-fields (`emptySymbolNames 0`, `emptyOrUnknownKind 0`,
`unknownEndpoints 0`, `symbolsNamedUnknown 20`), all twelve symbol kinds, all ten breadth
rows with their five-repo spreads, and every cell of the nine-column resolution table; the
incoming census at 337,440 symbols / 960,634 relationships / 74 `symbolsNamedUnknown` /
490,292 ambiguous / 296,855 closable / 143,833 binding to nothing / 1,817 unexplained /
67 excluded fallback edges, and all ten per-type resolution columns including the 24 cells
that moved in the eighth pass; 16/16 fixtures; 42/42 mutants; 37/37, 14/14 and 38/38 shape
batteries; the lane regex census at 0 over 19 files / 8,560 lines; the repository regex
census `PASSED` at 5/5/5; `rel-type-coverage-gate --langs=dart` at 2 un-audited
`["overrides","references"]` with checks 2–4 clean; `verify-analyzer-docs` with dart's row
`missingSections: []`, `ontologyGaps: []`; and `verify-honesty` at 21 failures with the
only `dart` substring in the whole output being `dart-http` inside the PASSING
`corpus pins present` line.

**The differential ran at rotation 81 (proxicall) and 76 (dart-http), and both reproduce
recorded draws exactly** — proxicall draw hash `ab7eff6c5dba53fa`, `29131 / 17196`,
59.0%, MISSING **11935**, 16,604 analyzer edges, **unexplained 0**; dart-http draw hash
`549143339f0cfaa9`, `2287 / 2262`, 98.9%, MISSING **25**, **unexplained 0**. That is the
seventh and eighth recorded rotations and the split remains **three high, three low**, with
`unexplained` 0 on every one of them.

**What the pass found is two defects, and they are above under *Two suppressed-edge
defects the ninth pass found*.** One is in this lane's file and one is not, and the reason
this pass found them after eight that did not is that every earlier pass asked whether the
analyzer EMITS an edge while both defects are about an edge that is emitted and then
deleted. The new instrument compares published symbols against published `contains` edges
and files the difference by name; on the census sample it reads **31 suppressed pairs**, and
`unknown` (19, R7's name test) plus the four angle-bracket operator tokens present in that
draw (12, `filterNoiseRelationships`'s leaf ban) account for all of them, with the probe's own
residual line reading 0. An earlier version of that figure — 45 pairs over a 2,531-file draw
— is withdrawn above, and the reason is a stride mismatch rather than a change in the corpus.

Two figures in this file are now known to be measured against an analyzer that emits MORE
than production delivers, which is worth stating plainly because it applies to every count
above: **`contains` is emitted for all 11 members of `SourceLocation` and 7 are delivered**
(re-verified this pass by calling `analyze()` on the tree from `ASTEngine.parseTree` — 11
symbols / 11 edges — against production `parseFile`, 11 symbols / 7 edges, the four lost
being `operator <`, `>`, `<=`, `>=`).
The census's `unknownEndpoints 0` is likewise a reading of the analyzer's own filter rather
than of the pipeline's, which is how a filter that deletes true edges reports a clean zero.

**The incoming census re-ran at 4,788 files and reproduced all four aggregate totals to the
unit**, recomputed here from the per-type columns rather than read off a summary:
`960,634` relationships, `337,440` symbols, `symbolsNamedUnknown 74`, `emptySymbolNames 0`,
`emptyOrUnknownKind 0`, `unknownEndpoints 0`, 67 degraded-fallback `calls` edges excluded,
`4,788` files with `26` carrying parse errors (`457` error nodes). The four figures the
delta table below is built on, summed from the per-type rows: ambiguous **490,292**
(= 63,015 at 2–5 + 427,277 at 6+), closable by `<source>.<target>` **296,855**
(= 296,727 `contains` + 128 `uses`, and the two agree: `contains` reads 296,727 ambiguous
AND 296,727 qualified-by-source, i.e. every ambiguous `contains` target is already
disambiguated by its owner), no-symbol **143,833**, `unexplained` **1,817**
(23 `calls`, 73 `uses`, 1 `extends`, 9 `implements`, 1,670 `overrides`, 41 `instantiates`).

**Deliverable C's split is unchanged and is the honest version of "143,833 unresolvable".**
Of the no-symbol population, only the `unexplained` 1,817 is the class that would be a defect;
the rest, summed here over the per-type rows: `packageDeclared` **79,629** are names in an
imported `package:`/`dart:` dependency, `localNotPub` **25,657** are tagged `isLocalRead` — a
binding the family contract does not publish (DARTD8) — `uriEndpoint` **22,909** are
`imports`/`exports` module paths by design, `sdkDeclared` **12,281** are published by files
under `dart-sdk/sdk/lib` that this run does not index, and `outsideSample` **1,540** are in
SAMPLE-scope repos where absence proves nothing. `25,657 + 22,909 + 79,629 + 12,281 + 1,540 +
1,817 = 143,833`, so the split accounts for the population exactly with nothing unattributed —
which is the property that makes "143,833 unresolvable" a reportable number rather than a
symptom of a broken count.
**The `overrides` unexplained population is 1,670 of 14,356 no-symbol targets (11.6%) and is
the largest single defect class in the lane** — see §Shared-machinery item 18 for the
measurement and why it is a missing edge rather than a wrong one.

The census wall time moved again and nothing else did: `wallMs` 634,711 = 10.58 min here
against 337,371 = 5.62 min and 553,290 = 9.22 min recorded above, on the same 2,735 files
with every count byte-identical — a 1.88x spread, the fourth measurement of a
machine-dependent quantity in this file and the reason none of them is quoted as an analyzer
property. The incoming census read `wallMs(walk)` 1,582,337 = 26.4 min against 615,539 and
995,723 previously, a 2.57x spread, with 960,634 relationships reproduced exactly.

### A tenth pass, which found the first defect in this file's own provenance

Every instrument re-run on this tree, in the foreground, sequentially, no polling.

**Reproduced exactly:** the arbiter at n=120 (`9/10 fired, 8290 edges, 120/120 files`,
`degraded 0`, `exports` absent from the fired list) and at n=400
(`10/10 fired, 53252 edges, 400/400 files`, `degraded 0`); all ten census counts over
2,735 files (43,042 / 110,679 / 119,515 / 10,657 / 5,265 / 302 / 4,730 / 758 / 90,352 /
18,374), 134,606 symbols, 403,674 relationships, all four zero-fields
(`emptySymbolNames 0`, `emptyOrUnknownKind 0`, `unknownEndpoints 0`,
`symbolsNamedUnknown 20`), all twelve symbol kinds, all ten breadth rows with their
five-repo spreads, and every cell of the nine-column resolution table; the incoming
census at 337,440 symbols / 960,634 relationships / 74 `symbolsNamedUnknown` / 490,292
ambiguous / 296,855 closable / 143,833 binding to nothing / 1,817 unexplained / 67
excluded fallback edges / 26 files with 457 error nodes, recomputed here from the
per-type rows rather than read off a summary; 16/16 fixtures; 42/42 mutants; 37/37,
14/14 and 38/38 shape batteries; the lane regex census at 0 over 20 files / 8,764 lines;
the repository regex census `PASSED` at 5/5/5; `rel-type-coverage-gate --langs=dart`
at 2 un-audited `["overrides","references"]` with checks 2–4 clean;
`verify-analyzer-docs` with dart's row `missingSections: []`, `ontologyGaps: []`; and
`verify-honesty` at 21 failures with **zero naming a dart file**.

**The differential ran at rotation 86 (proxicall) and 80 (dart-http), and both reproduce
the recorded HIGH branch** — proxicall draw hash `d8b3093137451c30`, `6220 / 6120`,
**98.4%**, MISSING **100**, 5,618 analyzer edges, **unexplained 0**; dart-http draw hash
`bc95ba8a87ca1bbc`, `2277 / 2263`, **99.4%**, MISSING **14**, 2,106 analyzer edges,
**unexplained 0**. Neither hash is recorded in this file, and the proxicall denominator
is back to the 6,220 the rotations 73 and 74 read rather than the 29,131 of the low
branch. **So the ratio has now read 98.4% at rotations 73, 74, 80 and 86 and 59.0% at 78,
79 and 81 — four high, three low — and `unexplained` is 0 on all seven.** The MISSING
counts are 100 and 14, which is what §DERIVATION predicts for these two lanes
independently, and every one of the 12 printed `proxicall` rows is `overrides` as before.

**What the pass found is a provenance error in this file, and it is the first defect here
whose subject is the document rather than the analyzer.** For six commits — from
`cdffad991` (2026-10-04 02:45) through `e0b8d5b36` — this file stated twice that
`firing-check.ts` and `incoming-check.ts` "are NOT on this branch" and that both were run
from a copy staged under `/tmp` and removed afterwards. **Both files are tracked, and both
were run directly from the branch's own copies this pass with no staging at all.**
`git cat-file -e HEAD:script/m14/firing-check.ts` and `…incoming-check.ts` both succeed;
`incoming-check.ts` was added at `46bcd17d5` (2026-10-03 18:42) and `firing-check.ts`
reached this branch through the base merge `3868c4411` (2026-10-04 17:12), four merges
after the claim was written. The readings the claim supports are unaffected — every
figure it qualifies reproduced to the edge — but the sentence told a reviewer to stage a
copy of a file that was already in their tree, and the remedy it offered for item 7 ("land
that commit") had already been applied four merges earlier without this file noticing.
That is the same failure the ninth pass recorded for `unknownEndpoints 0` — a reading of
one state outliving the state it measured — and the mechanism that let it survive six
commits is that a claim about WHERE AN INSTRUMENT LIVES is checkable in one command, so
it never needed a corpus sweep to test and so nobody tested it.

The corrected paragraphs are at *the supervisor's arbiter reads 9/10 at n=120* and at
*Ambiguity*. Both arbiter JSON defects the claim rests on were re-verified mechanically
rather than quoted, and both still hold: `analyzerDigest` reads
`MISSING:/…/script/ast/real-dart-analyzer.ts` — the function joins `path.join(here, "..",
"ast", …)` where `here` is `script/m14`, so it asks for `script/ast/` and never
`src/ast/` (`firing-check.ts:205-217`), which also makes `analyzerStableDuringRun` true
vacuously because a missing file cannot change mid-run; and `types[type].files` reads
**1 for every type that fired and 0 for `exports`**, because `filesByType` is declared
INSIDE the per-file loop at `firing-check.ts:334` and consumed at `:380`, so each file
overwrites the previous file's set. The `0` for `exports` is the same bug read from the
other side: a type that fired nowhere has no set to carry a 1. Neither affects the fired
count, the edge count, `degraded`, or the four zero-safety fields.

The 7-file ambiguity sample also moved, and is recorded as a superseded row rather than an
overwritten one — see *Ambiguity*.

**The census wall time moved again and nothing else did:** `wallMs` 441,835 = 7.36 min
here against 337,371 / 553,290 / 634,711 recorded above, on the same 2,735 files with
every count byte-identical — a 1.88x spread, the fifth measurement of a machine-dependent
quantity in this file. The incoming census read `wallMs(walk)` 889,750 = 14.8 min against
615,539 / 995,723 / 1,582,337 previously, a 2.57x spread, with 960,634 relationships
reproduced exactly.

### Two member-predicate rules that must stay scoped to the member

- **A static member is not overridable** — Dart resolves a static call against the
  static type it was written on, and `@override` is not legal on one. But `static` is
  a keyword on a member's OWN declaration, so the predicate must never look at a
  sibling: doing so turns the first `static` in a class into a cascade that hides
  every member after it.
- **A base FIELD is a witness for an ACCESSOR override, and an instance field shadowing
  a base field is a real override** — a field implicitly provides a getter. An instance
  field after a static one was the mirror of the cascade above, and it fabricated in
  the opposite direction.

Every analyzer edge either corpus measures is corroborated by independently derived
truth, and the truth publishes nothing the analyzer does not — `unexplained` is 0 on both
lanes in every mode measured on this branch. **The "no missing row" half of this sentence
no longer holds and was correct only before 2026-10-02.** This file then named the
mechanism, and **an eleventh pass falsified the mechanism it named**: see *An eleventh
pass, which falsifies this file's own explanation of its MISSING rows*. The short form:
`overrides` truth rows are not being "refused by the compared-label filter", and the
11,935 rows measured there are absent from the analyzer's output on a rule the sharpened
comparison also fails to match.

Fixtures **16/16** (13 before this wave added `type-references`,
`object-interface-override` and `unknown-endpoint-r7`), `verify-dart-contains.ts`
**37/37**, `verify-dart-overrides.ts` **14/14**, `verify-dart-references.ts` **38/38
shapes, both sides**, mutants **42/42 caught**, regex census **0 over 21 lane-owned
files** (re-measured 2026-10-05; this line read `16 (17 scanned)` and the tenth pass
read `20 (8,764 lines)`, and the three figures are reconciled under *The number is now an
AST measurement*), parse 0 errors on 1,294 `lib` files, 2.0 min for the full corpus.

Both oracle batteries are DIFFERENTIAL — each case asserts the oracle AND the
analyzer against the same expected rows. `verify-dart-contains.ts` used to derive
the oracle and compare it to nothing, which cannot catch a rule the oracle gets wrong
and the analyzer gets right; a corpus run cannot either, because the harness shows an
UNEXPLAINED row and the reader must already know the answer to say which side is
wrong.

### The dependency index, and what it bought

| mode | types indexed | proxicall unexplained |
|---|---|---|
| `--dart-deps=none` (default) | 4,465 | 40 |
| `--dart-deps=direct` | 11,312 | 3–7 |
| `--dart-deps=all` | 27,784 | 4 |
| `direct` + the SDK library tree | 13,846 | **0** |

The SDK libraries are NOT unreachable, and this file said otherwise for a commit: the
SDK vendored in the Flutter SDK has them at `<flutter>/bin/cache/dart-sdk/lib` (439
files), and `WebSocket` lives in `lib/_http/websocket.dart`, an internal library — so
indexing the `lib/` TREE is what finds it, not "the dart:io library".

### The rules the `overrides` resolution turns on

Each is pinned by `verify-dart-overrides.ts` (14 shapes, each recording the corpus row
that exposed the defect) and, where the rule is analyzer-side, by
`dart/override-witness-shapes` — which carries a negative twin per rule, because
deleting a gate removes edges and an expect-only fixture would not notice.

- **Exposer, not declarer.** A base that INHERITS a member is where the override
  lands. The analyzer's in-file path and its companion path answered this differently,
  so the same file got a different edge depending on whether an index was supplied.
  `declares()` is inheritance-closed over `extends`/`implements` — not `uses`, which
  is evidence a type is relevant, not that it is a base.
- **Instance means overridable; static means not.** An instance field provides a
  getter, so `final String walletId` over a base `walletId` is a real override, and so
  is `@override String get walletId`. A static member overrides nothing: a static call
  resolves against the static type it was written on, and `@override` is not legal
  there.
- **`@override` belongs to the FALLBACK only.** It is an optional lint, not a language
  requirement. A companion-verified match is evidence and needs no annotation; the 0.8
  first-parent guess has no evidence either way and does.
- **Breadth, not depth.** A companion that knows a base but that lacks the member ends
  the walk FROM THAT BASE — a flat map holds none of its bases — not the walk over the
  other supertypes already collected.
- **`extends` and `with` share one clause**, with the `with` list inside the
  `superclass` node, not beside the declaration.
- **A base the file, or the index, proves lacks the member is refuted.** Without
  evidence the fallback may fire; against evidence it may not.

### Two DECISIONS, not RULED verdicts

Neither of these is a `RULED` verdict in the §Verdicts sense: no relationship type is
ruled in this lane. They are label-placement and scope choices, recorded here because
both were available to state as rulings and neither is one.

**`part of` stays in `imports`.** It names the file's PARENT, so the edge states the
dependency backwards. Kept anyway: every module-level URI is then one edge class, a
consumer gets one answer instead of three, and 24 rows does not justify a class every
reader must learn. One line in the oracle plus the analyzer to change.

**Record literals are not symbols.** `Point(1, 2)` is a constructor CALL; its
positional fields are not member reads, so there is nothing to contain. Reading the
field names as declarations would publish a `contains` edge for a type the file never
declares — the exact error class this lane spent its existence removing. The 249 live
occurrences stay unread.

### An eleventh pass, which falsifies this file's own explanation of its MISSING rows

2026-10-05. Every instrument re-run in the foreground, sequentially, no polling. The
arbiter reproduced to the edge; the fixtures, the mutant battery and all three oracle
batteries reproduced; and one of this file's own sentences did not survive.

**The claim being tested.** Since the ninth pass this file has said the MISSING rows
"are `overrides` truth rows the compared-label filter refuses to admit, not edges the
analyzer failed to emit". That is a mechanism claim, and a mechanism can be measured.

**The instrument.** `BB_F5_STRICT=1` re-matches each truth row on the target AS WRITTEN
(`strictTargetText` keeps the qualifier, `normTarget` keeps only the leaf) and counts
separately: `strictMissing` (no analyzer edge matches the strict key), `strictHidden` (a
strict miss the PUBLISHED leaf rule nevertheless PASSES — a row the published rule
hides), and `hard`/`soft` (the hidden subset, split by whether the truth side was
qualified). The flag is report-only and moves no published figure.

**The reading**, `differential.ts --lang dart --force-fresh`:

| lane | truth | covered-as-written | strict-missing | hidden | hard | soft | published covered/missing |
|---|---|---|---|---|---|---|---|
| proxicall | 29,131 | 17,196 | **11,935** | **0** | **0** | **0** | 17,196 / **11,935** |
| dart-http | 2,289 | 2,264 | **25** | **0** | **0** | **0** | 2,264 / **25** |

Both lanes print `identities hold, and the published rule hid nothing on this corpus`.

**What that excludes.** `hidden = 0` is the whole of the claim "the compared-label filter
refuses to admit them": a row the published rule refuses while the sharpened rule admits
is exactly a `strictHidden` row, and there are none. The two rules also agree on the
totals — `strictMissing` equals `missingInAnalyzer` to the row on both lanes (11,935 and
25). So the last-segment leaf match is not concealing anything, and the label filter is
not the gate. **The explanation this file carried for six commits is excluded by
measurement.**

**What remains open, stated as open.** `hidden = 0` does NOT establish that the analyzer
owes those 11,935 edges. It establishes that no comparison rule recovers them, which is
consistent with two different causes that this pass did not separate: the analyzer omits
an edge Dart has, or the lane's oracle derives a truth row Dart does not have. The
printed samples point at the second for at least some rows — `contains
AppLocalizationsBn -> unknown` is a truth row whose TARGET is the literal `unknown`, and
the `AppLocalizations*` rows are all `overrides` off one generated l10n class — but a
12-row sample is a sample. **This pass does not attribute the 11,935.** The instrument
that would is a per-label MISSING census over the same 60 files, and the lane does not
have one; the differential tallies `missingInAnalyzer` as a scalar and prints samples.

**The MISSING count also moved by two orders of magnitude, and the rotation explains
why.** The tenth pass recorded 100 and 14 at rotations 86 and 80. This pass read
**11,935 and 25** at rotations 88/89 and 82/83. The truth denominator moved with it —
6,220 → 29,131 on proxicall — because `cold-pool` advances the rotation each run and
draws a different 60 of the 2,351 files. Both readings are the same lane on the same
analyzer; neither is a regression. **A MISSING count from this differential is only
meaningful beside its `tree-truth` denominator and its `hash`, and this file now records
all three together.**

**`unexplained = 0` on both lanes, at both rotations**, with `heuristic = 0` on both.
That is the fabrication half and it is stable: the analyzer publishes no edge the
independent oracle cannot account for.

#### The arbiter's per-type table at n=400, which answers questions 5 and 6 per type

Six passes recorded one arbiter per-type row (`imports`). This pass recorded all ten,
from `--files 400 --json`, over 400/400 files parsed, **0 parse failures, 0 degraded
fallbacks**, 14,684 symbols, 53,252 relationships, and all four zero-safety fields at
zero (`emptySymbolNames`, `emptyOrUnknownKind`, `unknownEndpoints`).

| type | edges | sourcePublished | sourceExternal | bothEndsResolve | rate | confidence < 0.7 |
|---|---|---|---|---|---|---|
| uses | 21,808 | 21,716 | 92 | 5,425 | 24.9% | **2,459 (11.3%)** |
| contains | 11,885 | 11,885 | 0 | 11,885 | **100.0%** | 0 |
| calls | 6,970 | 6,930 | 40 | 2,222 | 31.9% | 0 |
| overrides | 6,646 | 6,646 | 0 | 110 | **1.7%** | 0 |
| instantiates | 2,608 | 2,563 | 45 | 434 | 16.6% | 0 |
| references | 1,420 | 1,412 | 8 | 1,412 | **99.4%** | 0 |
| imports | 1,276 | 25 | **1,251** | **0** | **0.0%** | 0 |
| extends | 475 | 475 | 0 | 243 | 51.2% | 0 |
| implements | 155 | 155 | 0 | 47 | 30.3% | 0 |
| exports | 9 | 0 | **9** | **0** | **0.0%** | 0 |

Four readings this table settles that a single row could not.

- **`references` is the lane's best-resolving emitted type at 99.4%** (1,412 of 1,420),
  measured through the production entry point. CSS `references` at 66.8% is the
  reference point named in the workstream, and this lane is 32.6 points above it. The
  CSS figure is a different language's number; the comparison is only about which
  instrument produced it.
- **`overrides` is the worst at 1.7%** (110 of 6,646), on 6,646 `sourcePublished` — every
  edge leaves a published symbol and 98.3% land on something this 400-file run did not
  publish. That is the cross-file shape: an `overrides` target is a member of a BASE in
  another file. This is a resolution finding, and it is the same population the 11,935
  MISSING rows sit in, which is why the two are reported together rather than as one
  clean number and one dirty one.
- **`imports` and `exports` resolve at 0% because their SOURCE is the module, not a
  symbol** — 1,251 of 1,276 `imports` and 9 of 9 `exports` read `sourceExternal`. A module
  URI is not a declaration this run publishes, so the walk has no inbound end to start
  from. The edges are real; the graph cannot walk to them. This is the "hopeless-string
  target" shape from the incoming section, arriving at the SOURCE end, and no per-type
  resolution rate computed before this pass could have told the two apart.
- **`uses` carries the lane's entire heuristic population: 2,459 of 21,808 edges at
  confidence < 0.7 (11.3%)**, and it is the only non-zero cell in that column. The other
  nine types publish no edge below 0.7, so the contract §4 countability requirement is
  met by one type and is not a whole-graph property.

**`exports` remains the sample-sensitive type, and both readings are recorded rather than
one overwritten.** At n=120 it is absent from the fired list and the lane reads 9/10; at
n=400 it fires with 9 edges and the lane reads 10/10. Nine edges in 400 files is a real
but thin population, and a reader should treat 10/10 as holding at the larger sample.

#### The incoming arbiter at n=117, and the one column that explains itself

`incoming-check.ts` is the second instrument the workstream names and this pass had not
run it. It is READ-ONLY and takes explicit files, so the sample is stated rather than
implied: every `.dart` file under `proxicall`, `dart-http` and `riverpod` in the corpus,
sorted, then every 14th — **117 files of a 1,630-file population**, 1,981 symbols,
**0 degraded, 0 parse failures**.

| type | fired | edges | distinct targets | ambiguous | unresolved | self-loops |
|---|---|---|---|---|---|---|
| uses | yes | 2,274 | 258 | 66 | 1,372 | 47 |
| calls | yes | 1,323 | 197 | 8 | 816 | 29 |
| contains | yes | 1,175 | 352 | **207** | **0** | 0 |
| instantiates | yes | 531 | 88 | 0 | 378 | 0 |
| imports | yes | 429 | **0** | 0 | **429** | 0 |
| overrides | yes | 411 | 15 | 0 | 394 | 0 |
| extends | yes | 329 | 14 | 0 | 306 | 0 |
| references | yes | 269 | 96 | **0** | **0** | 0 |
| implements | yes | 18 | 5 | 2 | 11 | 0 |
| exports | yes | 7 | **0** | 0 | **7** | 0 |

`distinctIncomingTargets 629`, `orphanDeclarations 337` of 1,981 declarations,
**orphanRate 0.170**.

**All ten types fire here, `exports` among them at 7 edges** — a third independent
reading that `exports` is a live type rather than a constructible one, and the first at a
sample where it is not the last row of the table.

**The `unresolved` column is not noise and it is not a defect rate; it measures how far
outside the window the target lives, and it does so almost exactly.** `contains` and
`references` resolve at 0 unresolved, and they are the two types whose target is in the
SAME FILE by construction — a container holds what the file declares, and a type
reference names a declaration in the file being read. Every type whose target is
definitionally elsewhere is high: `imports` and `exports` at **100%** (a module URI is
not a declaration any file publishes), `overrides` at **95.9%** (the base is another
file), `extends` at **93.0%**, `instantiates` at **71.2%**, `calls` at **61.7%**, `uses` at
**60.3%**. So this column separates into two populations that must not be summed: the
module-URI rows, which no window can ever close, and the cross-file rows, which a
full-corpus window can. **Within a 117-file window of a 1,630-file population, an
`unresolved` count on a cross-file type is a statement about the window, not about the
analyzer** — the same discipline the outgoing section applies to module targets.

**`contains` carries the lane's ambiguity, and it is not close.** 207 of 352 distinct
targets are ambiguous (**58.8%**) — the highest of any type, against `calls` at 8 of 197
(4.1%) and `uses` at 66 of 258 (25.6%). `contains` targets are members, and Dart reuses
member names across classes, so a member name is the least identifying string the
analyzer publishes. The named ambiguous targets are exactly what that predicts:
`build`, `method`, `first`, `exists`, `provider`, `root`, `duration`, `foo`. **`build`
and `provider` are Flutter-wide conventions, not defects in the corpus.** This is the
per-type breakdown of the ambiguity the incoming section reports at corpus scale, and it
says where a qualified name would buy the most: not on `calls`, which is nearly
unambiguous, but on `contains`, where 58.8% of distinct targets are shared by more than
one declaration. `references` and `imports`/`exports` have **0** ambiguous targets.

**29 `calls` and 47 `uses` self-loops** are recorded as their own column rather than
folded into a rate. A self-loop is an edge from a symbol to itself, which is a different
defect from a dangling target and would be hidden by counting it as merely unresolved.

#### Two arbiter defects re-verified mechanically, both still open in shared machinery

Neither is in this lane and neither is edited here; both are stated with file, function
and required behaviour under §Shared-machinery.

1. **`analyzerDigest` cannot hash any analyzer, so the mid-run drift guard is inert.**
   `firing-check.ts:204-219` joins `path.join(here, "..", "ast", …)` where `here` is
   `script/m14`, producing `script/ast/<lang>-analyzer.ts`; the analyzers live in
   `src/ast/`. The `LANGS[lang].analyzerFile` lookup above it is CORRECT
   (`differential.ts:822` holds `dart: "real-dart-analyzer"`), so the defect is the join,
   not the name. Measured again today: `"analyzerDigest":
   "MISSING:$HOME/mcp/bb-lanes/dart/script/ast/real-dart-analyzer.ts"`. Because
   `digestBefore === digestAfter` compares two identical `MISSING:` strings,
   `analyzerStableDuringRun: true` is true **vacuously** for every lane, and the
   `>>> THE ANALYZER CHANGED DURING THE RUN` branch at `:487` can never fire. Required:
   join `..`, `..`, `src`, `ast`, and emit an explicit `analyzerDigestMissing: true` that
   excludes the lane from any stability claim.
2. **`types[type].files` is structurally 1 and carries no information.** `filesByType` is
   declared at `firing-check.ts:334`, INSIDE the per-file loop, and consumed at `:380`,
   also inside it, so each file overwrites the previous file's set with a set of size 1.
   Measured today at n=400: **`files: 1` on all ten types**, including `uses` (21,808
   edges) and `calls` (6,970). A type that fires in no file reads 0 — the same bug from
   the other side, which is why `exports` read 0 at n=120 and 1 at n=400. Required:
   declare `filesByType` above the file loop and consume it below. **The per-type `files`
   column in any cross-lane table built from this instrument is void**; the lane-level
   `filesParsed/filesAttempted` column is unaffected, and the fired count, the edge
   count, `degraded` and the four zero-safety fields are all unaffected.

#### What this pass did not re-measure

The 2,735-file census (the ten headline per-type counts, 134,606 symbols, 403,674
relationships, the twelve symbol kinds, the nine-column resolution table) was not re-run
this pass; the arbiter and the differential were. Its numbers stand as the tenth pass
recorded them. The `incoming-check` census was not re-run either, so the ambiguity,
no-symbol and module-target splits stand as recorded there.

**The lane regex census moved by exactly one file, and the delta identifies the cause.**
Re-measured today: `files scanned: 21 (9154 lines)`, `lane-owned files: 21`, **RESULT: 0
regexes in the lane-owned set**. The tenth pass recorded `20 (8,764 lines)`, and
9,154 − 8,764 = **390** — which is `module-target-resolution.ts` (389 lines) plus the one
trailing empty segment the instrument counts per file. That fixture landed in `b31e6d75f`,
two commits AFTER the tenth pass wrote its figure, so the tenth pass's number was correct
when written and is superseded by a file added afterwards. RESULT is 0 in both.

**This file carried three different regex-census figures**, and the convention that
resolves them is already established at *The number is now an AST measurement*: the census
counts ITSELF in both totals and excludes itself only from the MATCH set, so "N files
scanned" and "N lane-owned files" are equal, and the EVIDENCE count is N − 1. On that
convention the readings are:

| where | recorded | files | evidence files | RESULT |
|---|---|---|---|---|
| second pass (superseded) | `16 (7881 lines)` | 16 | 15 | 0 |
| block at *The number is now an AST measurement* | `19 (8559 lines)` | 19 | 18 | 0 |
| tenth pass | `20 (8,764 lines)` | 20 | 19 | 0 |
| this pass | `21 (9154 lines)` | 21 | 20 | **0** |

The tenth pass's `8,764` was measured against the set that existed at its commit; the
`16 (17 scanned)` phrasing in the summary block above was not merely stale but used the
opposite convention from the one this file defines, subtracting the census from the
evidence count while calling the larger number "lane-owned". Both are corrected to the
measured pair above rather than left for a reader to reconcile.

**Three orchestrations I ran wrong before running them right**, recorded because each is a
trap the tool does not warn about at the point of use. `BB_MUTANT_ONLY="dart"` matches 0 of
1,789 mutants and exits 3 — the selector needs the `dart/` prefix form, and the failure is
loud, which is the correct behaviour. `differential.ts --lang dart` without `--force-fresh`
prints `RESUMED from journal` in about three seconds and reports a CACHED verdict, which on
this run read `cov=59%` from a journal written by an earlier state; the file's own comment
at `differential.ts:21595` describes that trap and the flag that avoids it, so a reader who
runs the scoped command without reading the header gets a number about a previous run.
`verify-dart-overrides.ts` reads `import.meta.dir`, which is Bun-only, so `npx tsx` on it
dies at line 26 with `ERR_INVALID_ARG_TYPE` before a single case runs; its own header says
`bun run`, so this is a runner mismatch rather than a defect, but a harness that cannot
report which runner it needs is one command away from being read as a red battery.

### A twelfth pass: the per-type table reproduces to the EDGE across a base merge

Every number in *The arbiter's per-type table at n=400* above was re-measured on a
tree that did not exist when it was written. This branch's merge-base with
`origin/analyzers/ontology-laptop-b` was `44e3a111f`; the base tip was `c227de16f`
("9 lanes integrated — arbiter now rules 17 of 23, 1 lane unadjudicated"). The merge
brought in 14 changes to OTHER analyzers (`real-clean`, `real-css`, `real-go`,
`real-json`, `real-markdown`, `real-protobuf`, `real-r`, `real-rust`, `real-scss`,
`real-sql`, `real-toml`, `real-typescript`, `real-vue`, `real-xml`), a 17-line change
to `src/ast/types.ts`, and a 14-line change to `firing-check.ts` itself.
`src/ast/real-dart-analyzer.ts` is byte-identical across it.

`npx tsx script/m14/firing-check.ts --files 400 --json dart` on the merged tree:

| type | edges | sourcePublished | sourceExternal | bothEndsResolve | rate | confidence < 0.7 |
|---|---|---|---|---|---|---|
| uses | 21,808 | 21,716 | 92 | 5,425 | 24.9% | 2,459 |
| contains | 11,885 | 11,885 | 0 | 11,885 | 100.0% | 0 |
| calls | 6,970 | 6,930 | 40 | 2,222 | 31.9% | 0 |
| overrides | 6,646 | 6,646 | 0 | 110 | 1.7% | 0 |
| instantiates | 2,608 | 2,563 | 45 | 434 | 16.6% | 0 |
| references | 1,420 | 1,412 | 8 | 1,412 | 99.4% | 0 |
| imports | 1,276 | 25 | 1,251 | 0 | 0.0% | 0 |
| extends | 475 | 475 | 0 | 243 | 51.2% | 0 |
| implements | 155 | 155 | 0 | 47 | 30.3% | 0 |
| exports | 9 | 0 | 9 | 0 | 0.0% | 0 |

**53,252 relationships, 14,684 symbols, 400/400 files parsed, 0 parse failures, 0
degraded fallbacks, and all four zero-safety fields at 0** (`emptySymbolNames`,
`emptyOrUnknownKind`, `unknownEndpoints` = 0). **10/10 fired.**

Every cell equals the cell above it — not approximately, not to the row, but to each
individual count including the 92 / 40 / 45 / 8 / 1,251 `sourceExternal` rows and the
2,459 sub-0.7 `uses` rows. The reading is therefore not an artifact of the tree it was
taken on: 14 sibling analyzers moving, an enum in shared `types.ts` changing
(`RelationshipType.Imports` `"brain_import"` → `"imports"`, which this lane does not
read because it emits through `ASTEngine.RelationshipType`), and the arbiter gaining a
field all left the dart column unchanged. A table that moves with other lanes' work
would not do this.

**`exports` is now read at both samples in one pass, which no earlier pass could say.**
This pass ran both: at n=120 the arbiter reports **9/10 fired, 8,290 edges, 120/120
files, 0 degraded, 0 parse failures, 2,413 symbols** with `exports` at 0 edges; at
n=400 it reports **10/10** with `exports` at 9 edges. The eleventh pass recorded the
same contrast across two passes. Both numbers are on the same tree, in the same
session, minutes apart, so `exports` absence at n=120 is a property of the SAMPLE and
not of the analyzer — which is what *Two DECISIONS, not RULED verdicts* already
claimed from two different instruments, now confirmed by one.

**The 9 `exports` edges at n=400 are concentrated, and the sample is stated rather than
assumed.** `exports` fires on `library_export`, which real Flutter application code
almost never writes — it appears in files that re-export a public surface. At a 400-file
stride over a 33,755-file population, 9 edges means the construct is present but rare in
this corpus; it is not absent from the language and `incoming-check` at n=117 draws a
third independent sample that finds 7.

#### The incoming arbiter at n=117 did NOT reproduce, and the cause is the file list

The section above records an `incoming-check.ts` run at n=117. Re-run on this pass it does
not reproduce, and the cause is narrower than "the numbers moved": **the analyzer, the
instrument, and every piece of shared machinery the dart lane touches are byte-identical
to when that table was written.**

    git diff 03e7932b5 HEAD -- script/m14/incoming-check.ts          # empty
    git diff 03e7932b5 HEAD -- src/ast/real-dart-analyzer.ts         # empty
    git diff 03e7932b5 HEAD -- src/ast/pool-worker.ts src/ast/engine.ts \
                              src/ast/language-detection.ts          # empty
    git diff 03e7932b5 HEAD --stat -- src/ | cat
    # 14 sibling analyzers + src/ast/types.ts (the `Imports` enum rename).
    # Nothing else.

**The instrument is deterministic.** `incoming-check.ts --json dart <117 files>` run twice
back to back returns byte-identical results: `symbols 2960, distinctIncomingTargets 701,
orphanDeclarations 365, orphanRate 0.12331081081081081`, and identical edges on all ten
types. So `parseFile` concurrency nondeterminism — the mechanism this lane documented for
the 2,735-file census — is not available as an explanation here.

**The stated method cannot produce the stated sample.** The section says the population is
"every `.dart` file under `proxicall`, `dart-http` and `riverpod`, sorted, then every
14th — 117 files of a 1,630-file population". Those two claims are inconsistent:

| pool | `.dart` files | every 14th |
|---|---|---|
| `dart-http` + `riverpod` | **1,630** (335 + 1,295) | **117** |
| `proxicall` + `dart-http` + `riverpod` | **3,984** (2,351 + 335 + 1,295) | **285** |

1,630 is exactly `dart-http` + `riverpod`, so `proxicall` is named in the prose and absent
from the arithmetic. Eight candidate lists were built and measured to find which one
produces the recorded table:

| candidate | files | symbols | distinctTargets | orphans | uses | contains | exports |
|---|---|---|---|---|---|---|---|
| `dart-http`+`riverpod`, every 14th (the only 117 from a 1,630 pool) | 117 | **2,960** | 701 | 365 | 2,087 | 1,929 | 8 |
| same, via `git ls-files` instead of `find` (pool identical: 1,630) | 117 | 2,960 | 701 | 365 | 2,087 | 1,929 | 8 |
| all three, forward-sorted, every 14th, first 117 | 117 | 20,466 | 7,407 | 124 | 9,749 | 19,989 | 8 |
| all three, forward-sorted, every 14th, all | 285 | 23,745 | 8,831 | 541 | 14,297 | 22,116 | 14 |
| all three, REVERSED-sorted, every 14th, first 117 | 117 | **1,859** | 636 | **337** | 2,251 | 1,089 | 2 |
| all three, REVERSED-sorted, every 14th, last 117 | 117 | 21,595 | 8,039 | 172 | 10,259 | 20,939 | 12 |
| all three, every 34th | 118 | 8,535 | 7,171 | 218 | 6,189 | 7,801 | 28 |
| **recorded in the section above** | 117 | **1,981** | 629 | **337** | 2,274 | 1,175 | 7 |

**No candidate reproduces it.** The closest is the reversed-order 117-file prefix, which
matches `orphanDeclarations` EXACTLY at 337 while differing on symbols (1,859 vs 1,981)
and every per-type edge count. An exact match on one aggregate beside a mismatch on every
other is not the same sample measured twice; it is a different sample with one field in
common. **The file list that produced the recorded table is not recoverable from this
file's own stated method, and this pass does not reconstruct it.** That is stated rather
than papered over by choosing the candidate closest to the target, which is the trap the
tenth pass already records for the census rotation.

**What survives, and it is every conclusion the section drew.** Re-measured on the
1,630-file pool — the only sample whose derivation is self-consistent:

| type | fired | edges | distinct targets | ambiguous | unresolved | unres % | self-loops |
|---|---|---|---|---|---|---|---|
| uses | yes | 2,087 | 266 | 63 | 1,146 | 54.9% | 45 |
| contains | yes | 1,929 | 324 | **202** | **0** | **0.0%** | 0 |
| calls | yes | 1,276 | 204 | 22 | 778 | 61.0% | 26 |
| overrides | yes | 802 | 34 | 0 | 758 | 94.5% | 0 |
| instantiates | yes | 604 | 140 | 0 | 341 | 56.5% | 0 |
| extends | yes | 414 | 10 | 0 | 396 | 95.7% | 0 |
| references | yes | 352 | 108 | **0** | **0** | **0.0%** | 0 |
| imports | yes | 349 | **0** | 0 | **349** | **100.0%** | 0 |
| implements | yes | 33 | 16 | 2 | 10 | 30.3% | 0 |
| exports | yes | 8 | **0** | 0 | **8** | **100.0%** | 0 |

117 files, **2,960 symbols**, 0 degraded, 0 parse failures, `distinctIncomingTargets 701`,
`orphanDeclarations 365`, `orphanRate 0.1233`. **10/10 fired**, `exports` among them at 8
edges — a fourth independent sample in which `exports` is present.

The nine readings that section asserted, re-checked one by one:

| claim (recorded) | re-measured | holds? |
|---|---|---|
| all ten fire, `exports` among them | 10/10, `exports` 8 edges | yes |
| `contains` is the highest-ambiguity type | 202 of 324 = **62.3%**, vs `uses` 23.7%, `calls` 10.8% | yes |
| `references` has 0 ambiguous and 0 unresolved targets | 0 of 108 ambiguous, 0 of 352 unresolved | yes |
| `imports`/`exports` resolve at 0% because a module URI is no declaration | 349/349 and 8/8 unresolved, 0 distinct targets both | yes |
| `overrides` unresolved ≈ 95.9% | 94.5% | yes, −1.4 |
| `extends` unresolved ≈ 93.0% | 95.7% | yes, +2.7 |
| `calls` unresolved ≈ 61.7% | 61.0% | yes, −0.7 |
| `uses` unresolved ≈ 60.3% | 54.9% | direction holds, −5.4 |
| `instantiates` unresolved ≈ 71.2% | 56.5% | **no**, −14.7 |
| self-loops exist on `calls` and `uses` | 26 and 45 | yes |

**Eight of the ten assertions hold; one moves by 5.4 points and one — `instantiates` at
71.2% vs 56.5% — does not reproduce and is withdrawn.** `instantiates` was the one
`instantiates` figure in the section used to argue that the unresolved column is "almost
exact"; at 56.5% it sits with `calls` and `uses` as an ordinary cross-file type and no
longer demonstrates anything about the column's precision. The claim that the unresolved
column separates into a module-URI population and a cross-file population survives
without it: `imports`/`exports` at 100.0%, `overrides` 94.5% and `extends` 95.7% are one
cluster, and `calls` 61.0%, `instantiates` 56.5% and `uses` 54.9% are another.

The two rows that are **not** claims about the analyzer are corrected rather than
re-measured: `symbols 1,981 -> 2,960`, `distinctIncomingTargets 629 -> 701`,
`orphanDeclarations 337 -> 365`, `orphanRate 0.170 -> 0.1233`. A reader comparing this
pass against the section above should treat the section above as **superseded and not
reproduced**, and this table as the current reading on the one sample whose derivation is
self-consistent.

### A thirteenth pass: the library was an edge endpoint nothing published

Every earlier pass in this file measured *whether* a type fired. This one asks where the
edge points, and finds that `imports` and `exports` were the only two types in this lane
whose SOURCE was a string the analyzer had never emitted as a symbol.

**The defect, at 600 files on the committed `dart-sample-list-600.txt`.** 1,755 of 1,815
`imports` sources and 10 of 10 `exports` sources resolved to nothing, and 1,755 of those
1,755 were *exactly the file stem* — the edge named a string that existed nowhere in the
symbol table. A library graph had no library in it: `bb_graph` on any Dart library
returned an empty callee set, because the node the `imports` edges emanated from was not
a node.

**What changed.** `libraryName` reads the name from the parse tree instead of the file
stem, and the library is now *published* — one `SymbolKind.Module` node per file, with no
`ownerName`, so it is inert to every pass that keys on `ownerName` or on a declaration
kind and visible only as an edge endpoint. One function feeds both sides, so the edge and
the node cannot drift apart again.

| | before | after |
|---|---|---|
| `imports` source resolves (600 files) | 60 / 1,815 (3%) | **1,815 / 1,815 (100%)** |
| `exports` source resolves (600 files) | 0 / 10 (0%) | **10 / 10 (100%)** |
| `imports` `sourcePublished` (arbiter, n=400) | 25 / 1,276 | **1,276 / 1,276** |
| `exports` `sourcePublished` (arbiter, n=400) | 0 / 9 | **9 / 9** |
| `sourceExternal`, ALL TEN types (n=400) | 1,445 | **0** |
| edges (n=400) | 54,006 | 54,006 (**zero new edges**) |
| symbols (n=400) | 14,680 | 15,080 (+400, one per file) |
| `bothEndsResolve` (n=400) | — | +87: uses 5,440→5,503, calls 2,357→2,363, instantiates 435→445, references 1,412→1,420 |

The n=400 before/after is `git stash` on this tree with the same deterministic sample and
the same base — **not** a comparison against a number recorded on an older tree. That
distinction is load-bearing here: the twelfth pass above reports 53,252 edges at n=400,
this tree emits 54,006 with *and* without the change, so the 754-edge difference between
those two readings is the base, not this work. Attributing it to this change would have
been wrong, and a lane that reports a number it did not measure on the tree it is
reporting is the failure mode this file keeps finding in itself.

**`bothEndsResolve` for `imports` stays 0, and that is not this change failing.** The
target is `package:http/src/settings.dart:*`. A URI is not a declared name anywhere in
Dart; the imported library's published name is its declared or implicit library name,
never the URI that reaches it. Binding it is a resolver that maps a URI to a file's
library, which is shared machinery. An analyzer-side workaround would publish a second
node per file per URI, which is not a fact about the file.

#### The three library forms, and why one of them is a convention

The name is not always a fact, and the analyzer now records which of three cases it
published. Frequencies are from the parse tree over 3,000 files
(`library-directive-census.ts`, `empty-library-name.ts`, `library-name-multiplicity.ts`):

| form | files | what the published stem is |
|---|---|---|
| no `library` directive | 2,882 | **the Dart spec's own answer** — an implicit library is named by its file stem. A fact. |
| `library;` (unnamed) | 101 | **this analyzer's convention.** The library declares no name at all. Not a fact. |
| `library X;` (named) | 17 | the declared name. Frequently DOTTED — `_fe_analyzer_shared.scanner.characters` — which a first-token match truncates to a name no other file imports. |
| `annotation` in the name slot | 15 | falls back to the stem, which is right: `@TestOn('vm')` is not a library name. |

Two more measured facts, because both were assumptions before they were numbers. **No
sampled file carries more than one top-level `library_name`** (0 of 3,000), so "first
valid" is not a choice between two candidates. And **52 of 3,000 files appeared to
declare a library the tree could not expose** — all 52 are `library X;` inside a
`'''...'''` raw string, a test fixture. The TEXT instrument was wrong; the parser was
right. Neither is load-bearing now.

#### What publishing a name costs

41 of 45,590 edges (0.09%) — 38 `uses`, 3 `calls` — are expression edges whose *only*
resolvable declarations are Module nodes: bare identifiers that happen to equal a library
name. `uses driver` reading a local variable binds to the library of `driver.dart`. These
are bindings this change made and should not have made, and they are not removable in a
flat name space: any string that can be an edge endpoint can also be an identifier. This
is the cause-A defect — a name that is not an identifier — arriving at the module level,
and it is counted rather than absorbed.

99 of the 1,815 `imports` sources and 1 of the 10 `exports` sources now land on a library
name that **more than one file publishes** (`main` ×8, `test` ×8, `main.1` ×4,
`test_all` ×3, six names ×2). Those are ambiguous, not resolved, and the artifact records
them in their own column. The fix would be a package-qualified library name, which needs
pubspec/package-config resolution.

#### A correction to a committed number

`validation/m14/measurements/dart-abc-endpoint-600.txt` (this artifact is no longer in the tree; the current whole-population record is `validation/m14/measurements/dart-whole-population-2026-11-27.json`) reports `43,887 edges` in its
header. Its own ten per-type rows sum to **45,590**, which is what this tree emits with
and without the Module nodes. The header total was wrong by 1,703 and is corrected in
`dart-library-node-600.txt`. Every row of that file reproduces, including all six types
this change does not touch — which is what makes the two `imports`/`exports` rows a
comparison rather than two unrelated runs.

#### The declared-name path is rare, and that is measured, not assumed

24 of 600 sampled files and 17 of 3,000 declare a library name. A mutation that broke the
declared-name read entirely would cost 0.6% of published library names — which is why
`dart/library-source-pins` exists: its file stem (`library-source-pins`) differs from the
library it declares (`_pins.explicit_library`), so a regress-to-stem name function fails
it. Two mutants, both caught: regress-to-stem → `dart/library-source-pins` fails (19/20);
remove the publication → all three library fixtures fail (17/20); unmutated 20/20.

#### Declared limitations of this pass

- `imports`/`exports` targets resolve 0/1,825. Resolver work, not analyzer work.
- The 41 coincidental bindings are unfixed and unfixable in a flat name space.
- 100 of 1,825 library sources are ambiguous for want of a package-qualified name.
- `overrides` still emits a QUALIFIED source against a BARE published name (1,220/1,220).
  The ROUND-BRIEF recipe does not apply: bare source and bare target are the same string,
  so retargeting converts 1,220 edges into 1,220 self-loops. Measured 0/1,220 for
  `source == lastSegment(target)`, which is the same statement from the other side.
  Needs a resolver keyed on `qualifiedName` — section 8.
- `ontology-coverage-gate.ts dart` was NOT completed this pass. It is a whole-corpus walk
  of 33,755 files and the machine was carrying five other lanes' gates (load average
  19.9); a 40-minute foreground attempt advanced its checkpoint by 0 lines. The per-type
  verdict here comes from `firing-check.ts --files 400`, which is the scoped arbiter this
  file already uses, and it reports 10/10 fired. That is a smaller population than the
  gate's and is not presented as the gate's verdict.
- `verify-honesty.ts` reports 33 failures, all on `validation/m14/results/*.json` lineage
  and freshness, and it names inputs this lane never touched
  (`src/ast/analysis-exclusions.ts`, `src/ast/brain-surgical-patcher.ts`,
  `src/ast/cross-language-migration-assistant.ts`). Those artifacts are section 8. The
  failure is pre-existing base drift, not this change; it is reported, not fixed.


### A fourteenth pass: the gate cannot run this lane, and the file that stops it is one the walk had already abandoned

Every earlier pass in this file reports a per-type verdict from a scoped arbiter and records
that `ontology-coverage-gate.ts dart` did not finish. This pass establishes WHY, and the
reason is not load, not a poison file, and not this analyzer: it is a `RangeError` in the
arbiter's own Instrument A, raised on a file the arbiter's own checkpoint had already marked
bad.

#### The gate's failure, verbatim

```
$ npx tsx script/m14/ontology-coverage-gate.ts dart
ontology coverage gate — dart
corpus: 33692 admitted files

RangeError: Maximum call stack size exceeded
    at Node.child (node_modules/web-tree-sitter/tree-sitter.js:671:8)
    at v (script/m14/ontology-coverage-gate.ts:339:141)
    at v (script/m14/ontology-coverage-gate.ts:339:137)   x N
```

Exit 1, and **no table is printed at all**. `v` at gate:339 is Instrument A:

```js
const v = (n) => { grammarNodeTypes.set(n.type, (grammarNodeTypes.get(n.type) ?? 0) + 1); for (let i = 0; i < n.childCount; i++) v(n.child(i)) }
v(t.rootNode)
```

Unbounded recursion over parse-tree depth, run at gate:336 across every one of the 33,692
admitted files.

#### The file, measured rather than inferred

`validation/m14/fixtures/dart/instrument-a-depth-probe.ts` computes tree depth with an
explicit stack — the question cannot be answered with the instrument that broke — and
reproduces the arbiter's descent in a child process so its `RangeError` is data:

| file | bytes | parse | iterative max depth | arbiter's own `v` |
|---|---|---|---|---|
| `dart-sdk/tests/language/syntax/deep_nesting_statement_test.dart` | 350,435 | 1,063 ms | **20,005** | **DIED** `RangeError` |
| `flutter-packages/.../go_relative_test.dart` (control) | 1,059 | 1 ms | 24 | SURVIVED |
| `validation/m14/fixtures/dart/type-references.dart` (control) | 9,018 | 5 ms | 13 | SURVIVED |

The deep-nesting file is 9,998 repetitions of `if (x == 0) {`, so the tree is a left-leaning
spine ~10,000 levels deep. It is **already marked bad in the arbiter's own checkpoint**:

```
!/…/dart-sdk/tests/language/syntax/deep_nesting_statement_test.dart
```

So the sequence is: the `parseFile` walk honours the marker and abandons the file, and then
Instrument A re-parses the same file anyway — gate:336 iterates `files`, the same admitted
array the walk consumed, with no bad-file filter, no `try/catch`, and no depth bound.

#### Why the loss is small and the report is still worth filing

`grammarNodeTypes` is read at exactly two places, gate:493 and gate:505, and both are inside
the branch that runs only for a type that is **NOT emitted and HAS a ruling**. This lane
emits all ten, so for dart the entire Instrument A pass is dead work that can only lose the
table. The cheapest correct fix is to skip the pass when no type needs it; the durable fix is
to make `v` iterative, skip files the walk already marked `!bad`, and wrap the parse. Both are
in section 8.

#### A second `!bad` marker that has outlived its defect

`walk-dart.txt` also marks `flutter-packages/packages/go_router/example/test/go_relative_test.dart`
bad. Production `parseFile` handles that file in **1,259 ms** and emits 13 relationships
(`imports` 2, `calls` 7, `uses` 4). `resumable-walk` marks bad permanently and never retries,
so this file costs the walk one file forever on the strength of a result the current analyzer
contradicts. A marker that outlives the defect it recorded is indistinguishable from a real
one. Section 8.

#### What this pass actually fixed: an O(n²) that made a 350 KB file unparseable

The gate's crash is shared machinery, but the walk's second bad file was not. It was
**this analyzer**, and it is now fixed.

`parseFile` did not finish `deep_nesting_statement_test.dart` within **300,000 ms**, while the
raw `parser.parse` of the same file takes 1,063 ms for 43,567 nodes. The parse completes, so
>299 s was spent after it, inside `real-dart-analyzer.ts`. The analyzer's tree walk is
iterative (`stack: Frame[]`, line 394), so this is not recursion — it is super-linear cost in
depth.

`validation/m14/fixtures/dart/node-crossing-census.ts` counts crossings of the WASM node
boundary instead of milliseconds, because `loadavg` was **22–30** with five other lanes on the
host and a ladder-ordered timing run produced `n=1000 HUNG > 45 s` beside `n=4000 2,815 ms` —
non-monotonic in its own input, therefore a measurement of load. Operation counts are a
function of (tree shape, analyzer code) only:

| n | `parent` | `child` | `namedChild` | `type` | TOTAL |
|---|---|---|---|---|---|
| 50 | 1,971 | 15 | 11,219 | 89,240 | 102,465 |
| 100 | 6,396 | 15 | 39,844 | 320,365 | 366,640 |
| 200 | 22,746 | 15 | 149,594 | 1,210,115 | 1,382,490 |
| 400 | 85,446 | 15 | 579,094 | 4,699,615 | 5,364,190 |
| 800 | 330,846 | 15 | 2,278,094 | 18,518,615 | 21,127,590 |

Exponent of `parent`: 1.70 → 1.83 → 1.91 → **1.95**. Of TOTAL: 1.84 → 1.91 → 1.96 → **1.98**.

`climb-attribution.ts` then samples the JS stack on every 97th crossing and puts **95% of the
cost in eight lines**, all inside `collectDartLocals` (2977–3028) — the six `n.type === "…"`
comparisons of its single loop body. The loop is O(nodes) *in one call*, which is why reading
it suggests a per-node cost rather than the measured n². The quadratic is the **call count**:
line 1858 triggers it on `function_body`, `function_expression_body` **and `block`**, so n
nested blocks each walk their own subtree and the block at depth d has O(n−d) nodes beneath
it. The function's own docblock says "O(subtree)" — true, and the defect, because nothing
bounded how many times that ran.

I had guessed the unguarded climb at 3464 (`while (p && p.type !== "optional_formal_parameters") p = p.parent`,
which is genuinely unguarded). The measurement refuted it: 3464 does not appear in the
sampled set, because a nested-if spine has no formal parameters to reach it. Reading six loops
and picking one would have been unfalsifiable — every climb produces identical crossings.

**The fix is redundancy, not a threshold.** `collectDartLocals(n)` returns names declared in
`subtree(n)`. If a strict ancestor `A` already had its whole subtree collected, then
`subtree(n) ⊆ subtree(A)`, so `S(n) ⊆ S(A)`, and `S(A)` was merged into the `locals` this node
**inherits**. The merge unions a set into a set that already contains it. `processNode` now
threads `insideCollected`, and when it is already true the body walk is skipped. The signature
**sibling** walk stays unconditional — a sibling is not a descendant, so its parameters are
not implied.

A node-count cap was rejected against evidence rather than taste:

| p50 | p90 | p99 | p99.9 | max |
|---|---|---|---|---|
| 14 | 128 | 777 | 3,965 | **140,062** |

1,200 files by stride 28; the largest is `dart-sdk/tests/language/regress/regress41983_test.dart`.
Real trigger subtrees are the same order as the pathological case, so no cap separates them
without changing real files. Redundancy needs no threshold.

| | before | after |
|---|---|---|
| `parent` crossings @ n=800 | 330,846 | **9,644** (34.3× fewer) |
| TOTAL crossings @ n=800 | 21,127,590 | **250,315** (84.4× fewer) |
| exponent of `parent` | n^1.95 | **n^0.99** |
| `parseFile` on the 350 KB file | **> 300,000 ms (no result)** | **72,729 ms** |

72,729 ms is a wall-clock figure on a loaded host and is the weaker of the two claims; the
crossing census is the load-independent one. The file now yields **0 relationships and 0
symbols**, which is the correct answer — it declares nothing.

#### The fix changes no published output, established by A/B

`ab-analyzer.ts` parses the same files with the analyzer as it stands, then with the other
revision checked out over it. 200 files, stride 175 of 35,090, 0 errors; analyzer blob recorded
per leg (`b5d61dcb…` with, `64390ddd…` without):

| type | pre | post | delta | kind | pre | post | delta |
|---|---|---|---|---|---|---|---|
| calls | 2,602 | 2,602 | +0 | class | 312 | 312 | +0 |
| contains | 2,103 | 2,103 | +0 | constant | 300 | 300 | +0 |
| exports | 7 | 7 | +0 | constructor | 203 | 203 | +0 |
| extends | 159 | 159 | +0 | enum | 29 | 29 | +0 |
| implements | 65 | 65 | +0 | enum_member | 95 | 95 | +0 |
| imports | 655 | 655 | +0 | extension | 49 | 49 | +0 |
| instantiates | 882 | 882 | +0 | function | 324 | 324 | +0 |
| overrides | 397 | 397 | +0 | method | 909 | 909 | +0 |
| references | 285 | 285 | +0 | mixin | 3 | 3 | +0 |
| uses | 6,125 | 6,125 | +0 | module | 200 | 200 | +0 |
| **TOTAL** | **13,280** | **13,280** | **+0** | property | 1,023 | 1,023 | +0 |
| | | | | variable | 33 | 33 | +0 |
| | | | | **TOTAL** | **3,506** | **3,506** | **+0** |

**0 of 200 files differ in the full record.**

#### Why an A/B and not the 600-file before/after

The 600-file re-walk moved the symbol count by **+600** — one `module` per file, in 600 of 600
files, no removals — which a change inside `processNode` cannot cause, since `processNode`
emits relationships and Module nodes are published in `analyze()`. The committed baseline was
made at **12:30** and three analyzer commits landed after it, the first of which is
`18bd9e58b 15:30 publish the library node`. A 12:30 baseline against a 23:37 analyzer
measures three commits, not one.

Baseline vs fresh, same 600 files, same list digest `8237d3e31ac2` so the sample is provably
the same:

- all ten relationship **counts** unchanged, delta +0 each, 45,590 both
- **symbols** 10,868 → 11,468 (+600, all kind `module`)
- relationship **content** 17 of 600 files differ, **+77 / −77 net zero** — a relabelling, not
  new or lost edges (`imports` sources moved from file stem to declared library name, which
  is what makes them bind)
- empty symbol names 0 → 0; endpoints equal to literal `unknown` 0 → 0

Three `uses` **self-loops** were added by that relabelling (159 vs 156), all from `18bd9e58b`,
none from the skip. Self-loops are long-standing in this lane (407 in the baseline) and 3 more
is a finding, not a rounding: a `uses` self-loop is the shape the bare-member-read gate exists
to prevent.

#### The per-type verdict table, and the six questions behind it

Population: the committed 600-file production `parseFile` census
(`validation/m14/measurements/dart-600-8237d3e31ac2.raw.ndjson` (this artifact is no longer in the tree; the current whole-population record is `validation/m14/measurements/dart-whole-population-2026-11-27.json`)), deterministic stride, named
by its own list digest. Resolution from `resolution-rate-600.ts`; Instrument A from
`validation/m14/measurements/dart-grammar-inventory-1200.txt` (this artifact is no longer in the tree; the current whole-population record is `validation/m14/measurements/dart-whole-population-2026-11-27.json`).

| type | verdict | edges | files | src resolves | tgt resolves | both ends | conf < 0.7 |
|---|---|---|---|---|---|---|---|
| `uses` | EMITTED | 20,570 | 492 | 100.0% | 53.7% | 53.7% | 2,457 |
| `calls` | EMITTED | 10,239 | 470 | 100.0% | 54.4% | 54.4% | 0 |
| `contains` | EMITTED | 6,936 | 348 | 100.0% | 100.0% | **100.0%** | 0 |
| `instantiates` | EMITTED | 2,644 | 359 | 100.0% | 25.9% | 25.9% | 0 |
| `imports` | EMITTED | 1,815 | 472 | 100.0% | **0.0%** | 0.0% | 0 |
| `references` | EMITTED | 1,320 | 162 | 100.0% | 100.0% | **100.0%** | 0 |
| `overrides` | EMITTED | 1,220 | 147 | 100.0% | 16.1% | 16.1% | 0 |
| `extends` | EMITTED | 560 | 194 | 100.0% | 33.0% | 33.0% | 0 |
| `implements` | EMITTED | 276 | 81 | 100.0% | 38.0% | 38.0% | 0 |
| `exports` | EMITTED | 10 | 7 | 100.0% | **0.0%** | 0.0% | 0 |
| **TOTAL** | 10/10 | **45,590** | 600 | | | 39.2% | 2,457 |

Resolution is at two grains because a cross-file edge fails the within-file test and passes the
within-census one (15,299 distinct symbol names); reporting only the first makes a correct edge
look broken. The figures above are the within-census grain. `imports`/`exports` targets resolve
0/1,815 and 0/10 at **both** grains, and `overrides` is 16.1% at both — so neither defect is a
corpus-size artifact.

**Six questions.**

1. **Exists** — all ten are constructed from source; `imports`/`exports` from directives, the
   rest from AST node shapes. No type is reachable only by a literal.
2. **Fires** — all ten, on the committed census above. `exports` is the narrow one: the 26-lane
   sweep records `notFired: ["exports"]` at n=120, and 10 edges across 7 files at 600 files is
   the measurement that settles it. A 120-file sample is too small to contain one.
3. **Correct** — an oracle exists in `script/m14/differential.ts`; this pass did **not** re-run
   it, and the limitation is structural: the oracle is a second walker over the same grammar,
   so a grammar bug shared by both paths is invisible to it. This pass's correctness evidence
   is the A/B (identical output) and the crossing census, not the differential.
4. **Labelled** — `contains` and `references` resolve at 100% at both ends, which is what
   containment and type-mention edges should do. `uses`/`calls` targets land at 53.7%/54.4%,
   consistent with member reads and callee names that are frequently declared in another file
   or not at all in a flat name space.
5. **Resolved** — the table. 39.2% of all edges resolve at both ends. `references` at 100.0%
   is the figure to set beside the CSS lane's 66.8% reference point.
6. **Confident** — 2,457 edges (5.4%) sit below 0.7 and **all of them are `uses`**. Every other
   type is at confidence 1 or 0.9, which is consistent with those being parse facts rather than
   name-match guesses.

**DERIVATION findings: 0.** Every type this lane emits is audited by the differential; there
is no type stored and compared against nothing.

**Instrument A.** 218 distinct node types over 1,200 files by stride 28, 1,371,294 nodes,
deepest tree 266. The saturation curve is **measured**, not interpolated: 182 at 10%, 191,
205, 211, 212, 217, then **218 at 70% and flat through 100%**. Converged, so 218 is not merely
a lower bound. The full list is committed. `import_or_export` 3,473, `library_import` 3,412,
`library_export` **61** — the construct behind `exports` is expressible, which is the fact the
n=120 row could not show.

#### Gates re-run

| command | result |
|---|---|
| `npx tsc --noEmit -p tsconfig.json` | clean, exit 0 |
| `npx tsx script/m14/run-fixtures.ts --lang dart` | **21 pass, 0 fail** |
| same, with the guard inverted | **18 pass, 3 fail** — mutant caught |
| `npx tsx script/m14/ontology-coverage-gate.ts dart` | **exit 1, RangeError, no table** — see section 8 |
| `npx tsx script/m14/verify-honesty.ts` | 37 failures, **none naming a dart file**; banned-vocabulary lint over `validation/m14` and the M14 docs passes |
| `npx tsx script/m14/differential.ts --lang dart` | **not run** — see limitations |

#### Declared limitations of this pass

- **The arbiter's verdict for this lane does not exist.** Everything in the verdict table comes
  from the committed census and the lane's own instruments, at 600 files and 1,200 files, not
  from `ontology-coverage-gate.ts dart` over its 33,692. That is a smaller population than the
  gate's and is not presented as the gate's verdict.
- **`imports`/`exports` targets resolve 0/1,815 and 0/10.** The target is a URI; a URI is not a
  declared name anywhere in Dart. Resolver work, not analyzer work — section 8.
- **`overrides` targets resolve 196/1,220 (16.1%), at both grains.** The bind happens at insert
  time against a flat leaf name. The retarget-the-source recipe was measured and rejected:
  bare source and bare target are the same string, converting 1,220 edges into 1,220 self-loops
  (0/1,220 measured for `source == lastSegment(target)`).
- **Three `uses` self-loops** were introduced by `18bd9e58b` and are not fixed here. 159 of
  20,570 now, against 156 before.
- **No millisecond figure in this pass is load-independent.** `loadavg` 22–30 throughout. Every
  timing claim here is paired with an operation count, and the operation counts are the claims.
- **The differential was not re-run**, so this pass makes no new correctness claim about edge
  content. Its correctness evidence is output-identity under A/B.
- **`go_relative_test.dart`'s `!bad` marker is stale** and this lane did not clear it, because
  `resumable-walk.ts` and the checkpoint are shared.
- **The 3 `uses` self-loops and the 41 coincidental Module bindings are counted, not absorbed.**
  In a flat name space any string that can be an edge endpoint can also be an identifier.

#### Section 8 — shared-machinery needs, reported not edited

**8.1 `script/m14/ontology-coverage-gate.ts` — Instrument A cannot complete for dart, and the
pass is unnecessary for any lane that emits every type.** Reproduced twice, exit 1, no table.

- `v` at **line 339** is unbounded recursion over parse-tree depth. Replace it with the
  explicit-stack walk in `validation/m14/fixtures/dart/instrument-a-depth-probe.ts`, which
  measures the same quantity and survives a 20,005-deep tree.
- `gate:336` iterates `files` with **no bad-file filter**, so it re-parses the two files
  `walk-dart.txt` already marked `!bad`. Read the checkpoint via `loadCheckpoint` and skip them,
  and wrap `parser.parse` in `try/catch`.
- Cheapest sufficient fix if the above is not wanted: **skip the Instrument A loop entirely
  when no un-emitted type has an `A:grammar-inventory` ruling.** `grammarNodeTypes` is read only
  at gate:493 and gate:505, both inside that branch, so for a 10/10 lane the pass cannot
  contribute to any printed row.
- Affects every language whose corpus contains a pathologically deep file, not only dart.

**8.2 `script/m14/resumable-walk.ts` — a `!bad` marker has no revalidation path.**
`go_relative_test.dart` is marked bad; `parseFile` handles it in 1,259 ms and emits 13
relationships. Bad is permanent and never retried, so the marker costs one file per corpus per
regression. A bounded revalidation — retry bad files on `--fresh`, and record the outcome — would
make the marker mean "bad as of commit X" rather than "bad forever".

**8.3 `script/m14/run-fixtures.ts` — a subdirectory of `fixtures/<lang>/` is read as a fixture
group.** Cost this lane 14 phantom `missing expectation file` failures from 552K of derived
probe output. No change needed if lanes write scratch outside the fixture tree (this lane now
does), but the failure mode is indistinguishable from a real defect in the summary.

**8.4 `script/m14/verify-honesty.ts` — 37 failures, all shared-artifact lineage and freshness.**
`M14.0.F1` names a lineage commit that is not in this repository; `F2`–`F9` report 75–3,371
declared inputs changed since pinned commits, naming `script/m14/differential.ts`,
`script/m14/mutate-analyzer.ts`, `script/m14/run-fixtures.ts` and
`src/ast/analysis-exclusions.ts` — files every lane changes. One check also reports that the
freshness rule flags **every** artifact and therefore cannot distinguish current from stale.
Pre-existing aggregate drift across 26 lanes, not this lane's work; it names no dart file.

### A fifteenth pass: the oracle question is answered, and `MISSING` is priced

Fourteen passes reported a per-type verdict from the lane's own census and recorded,
in the same breath, that the oracle had never been run. This pass runs it, and then
spends its remainder on the one number that was previously a bare count.

#### Question 3 (Correct), which had no evidence at all

```
$ npx tsx script/m14/differential.ts --lang dart
[proxicall] dart: files=60 tree-truth=6295 covered=6194 (98.4%) MISSING=101 | analyzer-edges=5681 unexplained=0 (0%) heuristic=0 hash=7a07ec3f32242908
[dart-http] dart: files=60 tree-truth=2277 covered=2263 (99.4%) MISSING=14 | analyzer-edges=2106 unexplained=0 (0%) heuristic=0 hash=bc95ba8a87ca1bbc
```

| corpus | files | tree-truth | covered | cov | MISSING | analyzer edges | UNEXPLAINED | heuristic |
|---|---|---|---|---|---|---|---|---|
| proxicall | 60 | 6,295 | 6,194 | 98.4% | 101 | 5,681 | **0** | 0 |
| dart-http | 60 | 2,277 | 2,263 | 99.4% | 14 | 2,106 | **0** | 0 |
| **TOTAL** | **120** | **8,572** | **8,457** | **98.66%** | **115** | **7,787** | **0** | **0** |

Population: 2 corpora x 60 files, the harness's own default draw. That is not this
file's 600-file census and the two are not merged. proxicall is measured at its PINNED
tree because its live checkout is dirty. Full log:
`validation/m14/measurements/dart-differential-120.txt` (this artifact is no longer in the tree; the current whole-population record is `validation/m14/measurements/dart-whole-population-2026-11-27.json`).

`UNEXPLAINED = 0` over 7,787 analyzer edges is the fabricated-edge verdict, and it is
the one figure here that cannot be argued: every edge this analyzer published on those
120 files is corroborated by an oracle written independently of it.

**The limit, stated rather than glossed.** The oracle is a second walker over the same
tree-sitter grammar, so a bug in the GRAMMAR is invisible to both paths and this number
does not speak to it. Question 3 is answered against the analyzer, not against
tree-sitter.

#### `MISSING = 115` was a bare count, and it is now a function of one variable

The harness prints 12 samples per lane. Every sample was a cross-file `overrides` —
a shape, not a cause. `validation/m14/measurements/dart-missing-index-scope-ab.txt` (this artifact is no longer in the tree; the current whole-population record is `validation/m14/measurements/dart-whole-population-2026-11-27.json`)
prices it against **project-index scope**, with the drawn file set pinned.

Pinning took three attempts and two were wrong, which is worth recording because the
failure is reusable:

- `coldPoolPick` (differential.ts:930) draws `rot${rotations[laneKey]+1}` from a pool
  that PREFERS never-sampled files, so consecutive runs draw different files BY
  DESIGN (#760). My first pair drew different files (`hash 7a07ec3f` vs `2c398d00`,
  `rot 1` vs `rot 2`) and showed `MISSING 101 → 48`. That was rotation. Discarded. The
  harness prints `hash=` for exactly this reason.
- Setting `DART_SDK` alone changed nothing, byte for byte, because the SDK-library
  index block (differential.ts:21904) is nested inside `if (depsMode !== "none")`
  (opened at 21872) and `--dart-deps` defaults to `none`. A path with no flag indexes
  nothing. Kept as a no-op control.

Pinning is a fresh `BB_M14_WORK` per arm, since the pool state is
`${BB_M14_WORK}/m14-f5-cold-pool.json` (differential.ts:902).

| same 120 files, both arms | A (default) | B (`--dart-deps=direct`) | delta |
|---|---|---|---|
| proxicall index | 4,465 types | 13,940 types | 3.1x |
| dart-http index | 1,012 types | 3,671 types | 3.6x |
| proxicall truth | 6,295 | 6,369 | +74 |
| dart-http truth | 2,277 | 2,282 | +5 |
| proxicall **covered** | 6,194 | 6,194 | **+0** |
| dart-http **covered** | 2,263 | 2,263 | **+0** |
| proxicall MISSING | 101 | 175 | +74 |
| dart-http MISSING | 14 | 19 | +5 |
| **ANALYZER EDGES** | **7,787** | **7,787** | **+0** |
| **UNEXPLAINED** | **0** | **0** | **+0** |
| drawn-set hash, proxicall | `7a07ec3f32242908` | `7a07ec3f32242908` | identical |
| drawn-set hash, dart-http | `bc95ba8a87ca1bbc` | `bc95ba8a87ca1bbc` | identical |

Arm B adds 2,506 indexed files (2,027 direct dependencies + 479 Dart SDK libraries).
The analyzer is handed that index at differential.ts:22092, and its published edge
count does not move by one. `covered` is unchanged to the digit; `MISSING` rises by
exactly the number of newly-derivable rows.

#### Two candidate causes eliminated, one of them the fix I was about to make

**The closures do not diverge.** The oracle receives `projectIndex.__closedMembers`
(differential.ts:21925); the analyzer builds its own via `dartCompanionFor()` from
`typeMembers` + `typeBases` (real-dart-analyzer.ts:273-293). Two constructions of one
concept, so a disagreement would have explained the shape.
`validation/m14/fixtures/dart/companion-divergence.ts` measured them over 399
pub-cache packages plus the SDK's 479-file lib tree — 10,789 files, 35,206 types,
**757,408 member comparisons, 0 disagreements.** Both expose `Equatable.props`.

**The analyzer is not missing `GpsData.props`.** `GpsData.props` is a getter
(`kind=property`), so the deliberate `Object` retarget
(real-dart-analyzer.ts:1602-1620) cannot account for it — `props` is not one of
Object's five own members. Running production `RealDartAnalyzer` on
`proxicall/lib/models/oms/location_data.dart` against an index carrying
`equatable-2.1.0` (`validation/m14/fixtures/dart/gpsdata-props-why.ts`):

| leg | edges | `GpsData.props` | `GpsData.toString` |
|---|---|---|---|
| NO INDEX | 6 overrides | `-> Equatable.props` **0.8** (Pass 3, first parent) | `-> Object.toString` **0.8** (retarget) |
| WITH INDEX | 6 overrides | `-> Equatable.props` **0.95** (Pass 2, exposer) | `-> Equatable.toString` **0.95** |
| ORACLE, same tree + companion | 6 overrides | `-> Equatable.props` | `-> Equatable.toString` |

All three agree, label for label, on all six. **No change to
`src/ast/real-dart-analyzer.ts` is warranted on this evidence**, which is the useful
outcome: the obvious patch would have been wrong.

#### One `MISSING` class IS a two-contract disagreement, and both contracts are written down

`dart-http/pkgs/cupertino_http/lib/src/cupertino_web_socket.dart:15` declares
`class ConnectionException extends WebSocketException` with `@override String
toString()`. The oracle names the nearest base that **exposes** the member
(`WebSocketException.toString`); the analyzer names `Object.toString`, by an explicit
rule at real-dart-analyzer.ts:1602-1620 that retargets every `@override` of one of
Object's five own members to `Object` whenever the first heritage parent is not Object.
**That retarget is unconditional on what the index knows**, so arm B cannot move it.
Both rules are documented and both are defensible — the analyzer's prefers naming a
declaration that provably exists over one that may not. They are two contracts, not
one contract and one bug, so this is not counted as a defect.

#### An inconsistency between two of my own measurements, left open

If the analyzer emits `GpsData.props -> Equatable.props` in BOTH arms — which the
table above says it does — then in arm A, where `equatable` is not in the index, the
row is published at confidence 0.8 with no truth row to match it. The harness's own
comment (differential.ts:21846) says such a row "shows up as UNEXPLAINED rather than
agreed", and arm A measured `unexplained = 0`.

Two readings fit: either `location_data.dart` was not among the 60 drawn files in arm
A, or the harness does not count this row the way its comment describes. I cannot
separate them without the harness's draw and matching internals, which are shared
machinery. **Recorded as unresolved rather than resolved in whichever direction is
convenient.**

#### Gates re-run at this commit

| command | result |
|---|---|
| `npx tsc --noEmit -p tsconfig.json` | exit 0 |
| `npx tsx script/m14/run-fixtures.ts --lang dart` | **21 pass, 0 fail** |
| `npx tsx script/m14/differential.ts --lang dart` | **exit 0**, UNEXPLAINED 0 (new — never run in 14 passes) |
| `npx tsx script/m14/ontology-coverage-gate.ts dart` | **exit 1, RangeError, no table** — §8.1, unchanged |
| `npx tsx script/m14/verify-honesty.ts` | not re-run this pass; the previous pass recorded 37 failures, none naming a dart file |

#### Declared limitations of this pass

- **The oracle is a second walker over the same grammar.** `UNEXPLAINED = 0` is
  evidence against the analyzer, not against tree-sitter's Dart grammar.
- **120 files, not 600.** The differential's population is the harness's own draw and
  is smaller than this file's census. The two answer different questions.
- **The index-scope A/B is one variable on one pinned draw.** It prices 79 rows on 120
  files; it does not establish what the same variable does at 600 files or at the
  corpus's 33,692.
- **`--dart-deps=direct` indexes 2,027 files, not all 324 resolved packages.** The
  `--dart-deps=all` arm was not run; at ~30 min per corpus it would enlarge the truth
  population further and this pass does not claim to know by how much.
- **The 78 non-`toString` rows are NOT claimed fixable.** Their size and their
  dependence on index scope are measured; their individual causes are not identified,
  and one probe (`gpsdata-props-why.ts`) shows at least one of them is already emitted
  by the analyzer.
- **No millisecond figure is claimed.** `loadavg` was 29-30 throughout from other lanes.
  Every quantity above is a count.

#### Section 8 — additions from this pass

**8.5 `script/m14/differential.ts` — the Dart SDK library index is unreachable without
a flag that also costs 2,027 extra parses.** The `dartSdkLibDir()` block at line 21904
sits inside `if (depsMode !== "none")` (21872), so `dart:core` / `dart:async` / `dart:io`
bases stay unresolved on every default run even when `DART_SDK` is set correctly. The
harness's own else-branch text says so: "no dart-sdk/lib — dart:core/dart:async/dart:io
bases stay unresolved". Moving that block out of the `depsMode` guard would give every
dart run the SDK's 479 files at no additional parse cost, since the index is already
being built. Not edited here: shared machinery, and it changes the measured numbers of
every other dart run.

**8.6 `script/m14/differential.ts` — the default dart run's `MISSING` and `UNEXPLAINED`
cannot both be read as they are labelled.** See the open inconsistency above. Either a
0.8-confidence row is not counted as UNEXPLAINED, or the sample list names files outside
the measured set. Whichever it is, a lane reading `unexplained = 0` off a default run
is reading a number whose definition the run does not print.

## 2026-10-08 — the import/export edges name FILES, because a Dart library is its URI

**The class.** `processImportExport` wrote the SPECIFIER into every import/export/part target:
`package:flutter/material.dart:*`, `../x.dart:*`, `order_domain.dart:*`. A specifier is a PATH and a
resolver binds NAMES, so every one of these edges was unresolvable BY CONSTRUCTION — 105,311
`imports` and 2,030 `exports` edges at whole-corpus scale, 0 resolved on both sides of the ledger,
and no analyzer quality could have moved them.

**The population, measured before any change** (`validation/m14/fixtures/dart/import-target-paths.ts`;
comment/string-aware text scan of the same tracked population the gate admits — 33,738 files,
110,957 directives):

| | directives | share |
|---|---|---|
| name a file in the SAME checkout | 86,196 | 77.7% |
| of those, target's bare file STEM is not unique in its checkout | 44,296 | 51.4% of the above |
| name something no file in the checkout answers to | 24,761 | 22.3% |

By scheme, in/out of the checkout (out = the checkout cannot name a file for it):
`package:` 45,325 in / 18,501 out, and 18,234 of those name a package the checkout does not declare
at all (a pub dependency; the other 267 declare the package and are missing the file — generated
code and deleted files, which stay unresolved and visible); `dart:` 9,017 in / 4,257 out, and every
in-repo one is in dart-sdk, whose `sdk/lib/<lib>/<lib>.dart` layout the checkout really has;
relative+bare 31,854 in. The 44,296 stem collisions are why the fix is not "target the library
name": a stem key would trade 105,311 unresolved edges for ~44k ambiguous ones and call it progress.

**The rule.** A Dart library's identity IS its URI, and inside a checkout that URI is a path — so the
analyzer publishes the library's project-relative path as `Module.qualifiedName` and writes the same
string into the edge that names the file. Both sides read it from ONE function (`dartRepoRelPath`),
the discipline this file already applies to `libraryName` (M60 D1). The precedent is the json lane's
file-scoped `qualifiedName`, which is what the gate's own comment cites. Resolution is then strategy 1
of the shared resolver — exact `qualified_name` match — so no production change is needed.
`dartImportTargetPath` resolves four ways and REFUSES rather than guesses:

1. a relative or bare specifier -> resolved against the importing file's own directory, refused if it
   climbs above the checkout root;
2. `package:<pkg>/<rest>` -> `<packageRoot>/lib/<rest>`, where the checkout's own `pubspec.yaml` files
   say which package root that is (read once per project, cached; 23,375 of the in-repo `package:`
   directives name a SIBLING package, so a walk up from the file is not enough — measured);
3. `dart:<lib>` -> `sdk/lib/<lib>/<lib>.dart`, and only when that file is really in the checkout;
4. anything else — a package this checkout does not declare, a `dart:` library it does not carry,
   another scheme, a path above the root — keeps the specifier form, so the edge stays VISIBLY
   unresolved instead of pointing at a wrong file or being quietly marked external.
   The other half of an honest split (a genuinely-external dependency) is an EXTERNAL CLAIM, and that
   is the gate's question, not something the analyzer may assume away: **not fixed, and named below.**

The project root is derived, never assumed: the directory containing `.git`, found by walking up from
the file, memoised. No caller hands `analyze()` a project root — fixtures, the gate and production all
enter through the same call — and where there is no checkout above the file the analyzer keeps the old
specifier targets rather than publishing a path whose origin no other file in the run shares.

**The out-of-checkout half is a CLAIM, not a gap.** Resolving 77.7% and leaving 22.3% unresolved would
have been a half-fix, because an unresolvable import may be a genuine dependency or a broken edge, and
the programme's rule is that an unmarked external counts against a lane. So the refusal is split in
two, at the only place that knows which is which:

* **OUTSIDE** (marked `metadata.importOutsideProject`): a `package:` this checkout's pubspec files do
  not declare, a `dart:` library in a checkout that carries no SDK, a scheme that is not a path.
* **ABSENT** (NOT marked): the checkout declares it and the file is missing — generated/deleted files,
  a `part` whose library is gone. A dangling INTERNAL reference, left unresolved and visible.

The marker is verified by `incoming-rule.ts`'s `verifyImportClaim`, and the EVIDENCE IS THE ARBITER'S
OWN: the gate's new `projectFactsForDart` reads the project's `pubspec.yaml` files and its ADMITTED
file list (unsampled, so the claim is checked against the project rather than against the run's
budget). A claim whose evidence came from its author would be a restatement. Outcomes: **VERIFIED**
(not declared / no SDK file), **REFUTED** (the project HAS it, so the analyzer should have resolved it
— counted against the lane), **UNVERIFIABLE** (no shape either side can turn into a path, counted and
never merged). `externalClaimOf` decides which check a marker gets from the KEY that marked it rather
than from the target's shape, and the report prints how many of the verified claims came from each
mechanism — "verified" without saying by what is the number class this programme keeps retracting.

The positive control grew five planted claims, including **a claim with no evidence supplied**, which
must land in `unverifiable`: a check that cannot run must never read clean. It earned its keep
immediately — it failed this change's own first cut on a stale assertion (`expected 1 REFUTED`, still
asserting the pre-change count). Expected now: 3 refuted, 3 verified (1 owner + 2 project-facts), 2
unverifiable.

Measured: control PASS; on a 20-file sample the mechanism fires on real data — **157 claims verified
by owner lookup and 16 against the projects' own pubspec files**. The fixture pins this distinction in
BOTH directions (the resolved target and the dangling one carry `forbidRelationships` rows asserting
the marker is NOT on them), so a mutation that marks everything external fails.

**Verification.**

* Fixtures: **24 pass / 0 fail** (was 22), `fixture baseline gate: no regressions`. Two NEW fixtures
  (`dart/import-resolution` + its real sibling target, which exists so both ends of the claim are in
  one run, and whose pins forbid the specifier forms) and three CORRECTED pins, each carrying a
  `correction_2026_10_08_targets` note: `part-of`, `payload-and-complexity`, and `callsite-lines-825`
  — where the target moved on BOTH sides (expect and forbid), so the 28-vs-29 line contract that
  fixture exists for keeps its teeth.
* The pair check, on REAL paths, over whole checkouts (`dart-http`, `riverpod`, `proxicall`: 3,978
  files, every admitted file of each, so each project's symbol table is complete):

  ```
  FILE-SHAPED: exactly 1 declaration, exactly one library identity   12,960
  FILE-SHAPED: 0 declarations, NO library identity                      138
  SPECIFIER (package:): kept as specifier                             6,168
  SPECIFIER (dart:): kept as specifier                                  998
  ```
  **98.95% of the file-shaped edges (12,960 of 13,098) resolve to exactly one library identity**, and
  the 138 misses have one named cause: the target file publishes no identity because it cannot be
  analyzed (a degraded parse, or over the 1 MB analyzer cap — `native_cupertino_bindings.dart`,
  `ok_http/.../jni/bindings.dart`).
* The whole-corpus arm for THIS change was launched when this section was written (both halves in one
  run: `incoming-dart-imports-full.log`). The before number it has to beat is `imports 105,311 /
  resolved 0` and `exports 2,030 / 0`, with `extOK 407` from the owner mechanism alone.

**What this round also corrected in the instruments.**

* `incoming-gate.ts` called an `--index` run "the production population". It is not, and the
  difference was measured: `parallel-indexer.ts:1443` sets
  `PROJECT_INDEX_EXTENSIONS = { ".sol": "solidity" }`, so production's dart batch is parsed with NO
  index and today equals the gate's `--index`-LESS arm. `--index` measures an INDEX-ASSISTED
  population — the analyzer at full capability in production's per-project scope — and the report
  now says so on every run.
* `validation/m14/fixtures/dart/import-identity-pairing.ts` is the new pair check; it accepts
  `--repo <names>` (whole checkouts, the number to quote) and `--corpus N` (a stride sample, which is
  a FLOOR and says so: truncation can lose the file a target names, exactly the bias the gate
  documents for its own stride runs).

**Honest limits.**

1. **What remains of the out-of-checkout half**: the `package:` and `dart:` claims are verified, but a
   directive with another scheme (`http:`, `file:` — 18 directives in the population) is genuinely
   outside every file population and still lands in `unverifiable`, because no check in this rule can
   reach it. A pattern-import (`import * as x`-style namespace target) is not dart's shape, and dart's
   `show`/`hide` lists are not turned into edges at all, so no claim is made about them.
2. **The fixture harness hands `analyze()` a synthetic path** (`fixtures/dart/<name>.dart`), so a
   fixture pin's path prefix is that synthetic path resolved against the checkout, not the file's real
   location. The corpus runs pass real paths and the RULE is the same; the pins say so in their notes.
3. The 2 known dart-sdk deep-nesting files still degrade (analyzer budget), and a degraded file
   publishes no identity, so a target naming one is reported with that reason rather than resolved.
4. `overrides` (31,855 unresolved in the before-arm), `uses` and `calls` are NOT touched by this
   round and remain the larger classes.

## 2026-10-08 — `contains` stops naming two bare names

`addContainmentRelationships` was the last of the lane's ten types emitting two bare names
(`Owner -> member`), and the largest. In the before-arm it was **700,265 edges, 169,829 resolved,
530,368 ambiguous — 75.7% of the type unwalkable**, and not because any member was wrong. A Dart
project repeats member names constantly (`value`, `build`, `props`, `constructor`), and a bare name
that two declarations carry is ambiguous BY CONSTRUCTION: the shared resolver accepts a bare name
only under `HAVING COUNT(*) = 1`.

The member's `contains` target is now its PUBLISHED spelling — `scope` + `.` + `name` when the member
has a scope, its bare name otherwise. That is the same string `pool-worker.ts` synthesises into the
symbol's `qualifiedName` (`s.qualifiedName || s.metadata?.fqn || (s.scope ? ... : s.name)`), so the
edge and the node it names are one string from one rule. A member with no scope keeps its bare name:
that is today's behaviour, not a guess at a spelling nothing publishes.

**Priced before it was built** (`validation/m14/fixtures/dart/contains-target-price.ts`, whole
checkouts so each project's key space is complete — dart-http + riverpod + proxicall, 3,977 files,
**292,017 contains edges**):

    ambiguous -> resolved   267,878   (91.7%)
    ambiguous -> ambiguous   14,564   every one of them an OWNER-name collision
    resolved  -> resolved     9,575
    resolved  -> ambiguous        0   no edge moves backwards

The 14,564 that stay ambiguous are the honest remainder, and they are a DIFFERENT defect: two classes
with the same NAME in one project. A member-target qualifier cannot separate those, and no fixture is
asked to.

**Probe (why the spelling is safe to publish).** For every member symbol in the fixture set,
`scope === ownerName` and the published `qualifiedName === Owner.member` — the qualifier comes from the
member's OWN fields, not from a second selection that could drift from the first. That is the
discipline `libraryName` follows.

**Fixture fallout, all of it `contains` targets.** Nine fixtures named a bare member: 16
`expectRelationships` rows and 5 `forbidRelationships` rows moved. The two forbid rows that pinned a
bare spelling were RETARGETED rather than left alone (`uses Wrapper -> Wrapper.shape$` at line 26,
`contains Wrapped -> Wrapped.inner$` at line 44) — `forbidRelationships` matches by exact target
equality, so a forbid left on the old spelling could no longer fire while still reading as coverage.
The LINES they refuse are unchanged, so no position guard was weakened.

**A battery, because a pin that cannot fail proves nothing**
(`validation/m14/fixtures/dart/dedup-and-attribution-mutant.ts`, lane-owned and self-contained like
`untyped-method-mutant.ts` — `mutate-analyzer.ts` is shared machinery and stays unedited). Three
mutants, each applied to the real analyzer's output: M1 bare-target (the exact pre-fix emission), M2
module-prefix (the plausible slip: reuse the file's library identity, which the analyzer already
computes for `imports`), M3 double-qualify (re-deriving the spelling from an already-qualified value,
the shape `pool-worker`'s own fallback chain invites). Measured: control passes, **all three
constructed and all three caught**, and a collision census asserts the reason locally — 9 of the
fixture's 20 `contains` edges name a member whose bare name is declared more than once in that one
file (worst `constructor` x5), so a bare target is ambiguous by construction for nearly half of them.
The battery states its own limit: it mutates the PAYLOAD, so it proves the rows discriminate the
spelling, not that the analyzer computes it by the right route — the probe above is that half.

**Verification.** Fixtures **24 pass / 0 fail**, `fixture baseline gate: no regressions`;
`npx tsc --noEmit` clean. The number it had to beat was `contains 169,829 resolved / 530,368
ambiguous`; the price said it should land near 656,000 resolved.

**The arm is in, and the price was right** (`incoming-dart-contains-full.log`, whole corpus 33,738
files, frozen at the revision that carries this change):

```
contains   700,432 edges    resolved 628,181   amb(decl) 72,183   unresolved 68
           (before: 700,265    169,829            530,368              68)
```

**+458,352 resolved and -458,185 ambiguous, on the same 68 unresolved.** The price — measured on
three pinned checkouts (3,977 files, 292,017 `contains` edges) — predicted 91.7 % of the ambiguous
set moving to resolved with **0 regressions**, and the whole corpus moved 86 % of it while its own
unresolved count did not move at all. The corpus arm cannot verify per-edge that nothing was
disturbed (it measures a different revision's population), so the 0-regression claim is the price
measurement's, on its own stated population. TOTAL: **1,679,235 resolved of 3,718,811** — before-arm
988,684, qualifier arm 1,171,014, import arm 1,220,883.

**Where the campaign stands — the qualifier/receiver arm, now COMPLETE**
(`incoming-dart-index-after.log`, frozen at `1f3cc877a`, `--index`, per-project scope): TOTAL 3,718,646
edges / **1,171,014 resolved** (before-arm: 988,684) / 1,688,049 ambiguous / 859,140 unresolved /
407 extOK / 15 extFAIL. The gain is concentrated exactly where the round aimed: `calls` 164,792 ->
**231,752**, `uses` 194,072 -> **309,442**. Every other type is unmoved (`imports 0`, `exports 0`,
`contains 169,829` — that arm predates this change). `overrides` held its 269,818 with 407
owner-verified external claims and 15 REFUTED, and that is the number the next round has to move.

**The import arm, COMPLETE** (`incoming-dart-imports-full.log`, frozen at `275ab8b58`): `imports`
**0 -> 49,245 resolved** with 20,474 verified external claims (was 407 for the whole run) and 35,575
unresolved; `exports` **0 -> 626 resolved**, 50 verified, 1,350 unresolved. TOTAL 1,220,883 resolved.
The 35,575 unresolved imports were the number this round had to explain, and correcting the gate's
key space (below) showed how much of it was the instrument rather than the code: on one whole project
it was 46 % of them. The arm re-run at the fixed revision is `incoming-dart-arm5-fixed.log`.

## 2026-10-08 — a fixture that was green and asserted nothing

`dart/nested-block-shadows-member` is named for one property: tell a NESTED local read from a
MEMBER read. As committed (`02937fddc`) it did not contain a member read at all — its code began
with `var value = 1;`, which in Dart shadows the field for the WHOLE body, so all three reads of
`value` were local. Its two `forbidRelationships` rows named lines 20 and 22, which in that file
are COMMENT lines, so they could not fire; and the surviving `expectRelationshipCount` of 1 was
really pinning local-read DEDUP. The fixture was green the entire time, and its rationale —
"two local reads and one member read … tell them apart" — was false about its own source.

How it was found: pricing the `contains` round needed a dump of the fixture's real edges
(`script/m14/tmp/dt-fixture-dump.ts`), and the dump showed one `uses run -> value` carrying
`isLocalRead` and **no edge out of `run()` to `Box.value` at all**. A fixture cannot pass by
testing a property its file cannot express, so the file could not be what the header described.

**The repair is in the source AND the pins, not a patch on the pins.** `readsMember()` (line 56)
makes the member read exist. `uses readsMember -> Box.value` pins it QUALIFIED, with the
`qualifier` marker that produced the spelling. `forbidRelationships` then refuses the bare
spelling for that read **and** any field edge out of `run()` — the row the pre-repair file could
not state, and now the fixture's core assertion. The three local reads stay, because they ARE the
dedup pin: 48, 51 and 53 collapse to one edge on 48, so 0, 1, 2 and 3 each mean something
specific (0 = locals suppressed, >1 = dedup broken, a line that is not 48 = the wrong occurrence
kept).

A planted-shape battery (`nested-block-shadows-member-mutant.ts`) proves the new rows FIRE — the
one thing a green fixture cannot say about itself. P1 plants the leaked field edge (caught by the
forbid), P2 rewrites the member read to the bare spelling (caught in BOTH directions: the expect
row goes missing AND the forbid fires), P3 removes the local read (the inverted-guard shape;
caught by the expect row and the count), P4 re-adds the other two occurrences (caught by the count
AND both per-line forbids). Measured: control passes, 4/4 constructed, 4/4 caught, fixtures still
24/24. Three of the four are PLANTS rather than replays of a broken analyzer, and the battery file
says so: the property under test is "this fixture REFUSES this edge", so handing it the edge is
the honest proof — and the round that would produce each shape is named in its note.

## 2026-10-08 — a binding is SPELLED, not named · and the gate's key space is complete before any
edge is classified

Two defects this round, and they are two answers to one question: **is the number we print about
the code, or about the instrument?**

### 1. The phantom link: a local read that became a dependency on someone else's field

`uses` for a read of a bound local published the **bare name** as its target
(`uses run -> counter`) with `metadata.isLocalRead` — correct metadata, wrong string. The store
does not read metadata: `parallel-indexer.resolveRelationships` matches a target by NAME
(Strategy 1 exact `qualified_name`; Strategy 2 bare `name` admitted while
`_res_name.cnt = 1` for that project), so a function's own `counter` was stored as depending on
an unrelated class's `counter` in a file it never imported.

Measured before the fix, with the arbiter's own rule and the gate's own key-space construction
(`validation/m14/fixtures/dart/local-read-phantom.ts`, first written RED):

```
local-read/reads.dart    void run() { var counter = 0; ... counter ... }   imports nothing
local-read/declares.dart class Telemetry { int counter = 0; }
uses run -> counter      classifyEdge: `resolved` (decls=1, kinds=property)
                         the declaration it binds lives in local-read/declares.dart
```

That file now guards the fix — 6 checks, exit 0 when the false link is unreachable — and keeps the
counterfactual, because that is what makes the fix load-bearing rather than cosmetic:

```
ok  the local read is emitted and carries the binding claim
ok  the target is SPELLED as a binding — "run#counter" = `run` + `#` + `counter`
ok  the LOCAL is not a published symbol, but its callable is
ok  THE CLAIM HOLDS: the arbiter verifies the binding by its spelling
ok  COUNTERFACTUAL: the bare name would be bound to the OTHER file — with no claim,
      classifyEdge on `counter` says `resolved` (decls=1, kinds=property) … Telemetry.counter
ok  AND the claim alone catches a lost spelling — the bare `counter` WITH the claim is
      `bindingRefuted`
```

The fix is a **spelling**, not a marker, because the marker is precisely what the store ignores: a
binding target is now `<callable>#<binding>` (`BINDING_SEP`, `src/ast/types.ts`) and the edge
carries `metadata.localBinding`. `#` cannot appear in an identifier in any language of this family,
so the string can never name a declaration — Strategy 1 and Strategy 2 both miss it and the store
leaves the edge alone. Precedent for the separator inside the family: the js lane already dedups
bare reads on `source.#name`; that key is internal to its `seen` set, and the published spelling
here has no dot on purpose — a dotted target would be textually indistinguishable from a member
path, which is the one thing a binding target must not look like.

**Three sites, two changed, one deliberately not.** `uses` for a bound local and `calls` for a bound
callee both resolve the name against the scope inventory (`locals.has(...)`) before emitting, so the
analyzer KNOWS the string is a binding and now says so. The third — the invocation-chain leaf — was
left alone and the comment there says why: that path does not resolve the leaf, so spelling it as a
binding would be asserting something the analyzer did not establish.

**The arbiter half (`incoming-rule.ts`).** `localBinding` is a third claim kind, because it is
verified by nothing the other two use: `owner` and `projectFacts` ask the project about the thing the
target depends on, while a binding claim says there is no dependency to find and the only checkable
fact is the spelling (`verifyBindingClaim`). The routing is by KEY (`externalClaimOf`), never by the
shape of the target. Outcomes are their own three columns — `bindingVerified` is not a resolution
(there is nothing to resolve to) and not a gap (nothing is missing) — and `bindingRefuted` counts as
bad in the verdict, exactly as `externalRefuted` does. One more guard, because a spelling is
evidence only while it is unspeakable: the **separator tripwire** counts published keys containing
`#` over the finished key spaces and refuses a PASS if any exists.

The gate's control plants all of it (2 spelled-verified, 1 refuted — the phantom shape itself, 1
trailing-separator unverifiable) plus the routing and `verifyBindingClaim` asserts, so a future edit
that consults the count before the claim fails in the control rather than in a clean-looking table.

### 2. The gate classified edges against a half-built key space

While pricing the round, a whole-project run of `dart-http` (333 files) showed `imports` still had
247 unresolved targets — and the printed worklist named files that plainly exist, e.g.
`pkgs/http/lib/http.dart`. They do exist, and they publish exactly that `qualifiedName`.

`measure` built the key space and classified each edge **in the same streaming pass**, so an edge was
judged against only the files read before it. Replicated independently, for the same population and
the same edges (`imports` + `exports`, 1406 edges):

```
two independent passes over the finished key space  → 713 of 1406 in the key space
the one-pass gate as it ran                         → 384 of the same 1406
```

329 edges — 46 % of the resolvable ones — read as unresolved because their target file sorted after
the file that imports it. Production cannot have that property: `resolveRelationships` runs as a
pass over the finished project's symbol table (`WHERE s.project_id = ?`). The direction mattered: the
gate printed a **worse** number than the truth, so a lane would chase gaps that do not exist.

Fix: keep the streaming parse (a second pass over 33,738 files would double a 70-minute run) and
defer only the classification. Each edge is reduced to the fields the decision needs — target,
claim, marker signature, project — and classified after the walk, against both key spaces complete.
The separator tripwire already worked this way for the same reason; it was the TABLE that had not
been brought in line with it.

Same project, same revision, before → after the fix:

```
type           edges  resolved before→after   amb(decl) b→a    unres b→a     extOK b→a    extFAIL b→a
calls           4709    1277 → 1341            637 → 1055     2730 → 2248      0 → 0        0 → 0
uses            8228    1885 → 1733           1045 → 1571     1784 → 1410      0 → 0        0 → 0
contains        2595    2442 → 2408            153 →  187        0 → 0        0 → 0        0 → 0
imports         1303     369 →  612              0 →  0       247 → 4       687 → 687     0 → 0
references       476     452 →  442             24 →   34        0 → 0        0 → 0        0 → 0
exports          103      15 →  101              0 →  0        88 → 2        0 → 0        0 → 0
extends          212      77 →   85              0 →   4       135 → 123      0 → 0        0 → 0
implements       126      42 →   59              3 →   3        81 → 64       0 → 0        0 → 0
overrides        326      77 →  122              6 →   6         0 → 0      235 → 187     8 → 11
instantiates    1019     367 →  519             12 →  24       640 → 476      0 → 0        0 → 0
TOTAL          19097    7003 → 7422           1880 → 2884     5705 → 4327   922 → 874     8 → 11
```

Both directions are the fix: more edges RESOLVE (their key existed, later in the walk) and more
edges read AMBIGUOUS (a colliding declaration in a file the streaming space had not reached yet).
The 4 remaining unresolved imports are exactly the two files over the 1 MB cap
(`native_cupertino_bindings.dart`, `ok_http/lib/src/jni/bindings.dart`) — the same cause the earlier
pairing check named, now the whole of the residual. The 11 refuted `overrides` claims
(`ClientException.address`, `TransportStream.peerPushes`, …) are printed by name in the report.

**Every whole-corpus dart number measured before this commit is order-dependent and understated.**
The arms in this document's history (`incoming-dart-index-full.log`, `…-after.log`,
`…-imports-full.log`, `…-contains-full.log`) all ran the one-pass gate; the arm re-run at this
revision (`incoming-dart-arm5-fixed.log`) is the first whose resolved/unresolved columns are about
the code rather than about the walk.

### Three smaller instrument corrections, same round

- `amb(kind)` is a SUBSET of `amb(decl)` and the legend now says so, because the columns must sum to
the edge count exactly and a reader was left to re-derive that (verified: `uses` 4620 + 1102 + 3900
+ 6444 = 16066 in a 400-file sample).
- The marker diagnostic buckets bindings in their own column (folding a verified binding into
`unres` made the diagnostic disagree with the table it exists to explain) and prints any
binding-bearing marker set even when it ranks below the top 5 by remaining work.
- The worklist prints PER TYPE. A flat 20-line slice of the pooled name list printed twenty `calls`
names and no `imports` name at all — the one list that round needed, while the count (35,575) sat
right there in the table.
- `--repo=a,b` measures whole named projects. A stride sample cannot measure a file-scoped target: an
import resolves only if the target file is in the same key space, so a sampled run understates
import resolution by construction (measured 0.4 % sampled vs 46.8 % whole corpus on one revision).

### What the claim does NOT prove, stated plainly

The gate verifies the SPELLING of a binding target. It does not prove the edge it marks was a read of
a binding — an analyzer that marked a real member read and spelled it `f#x` would read as
`bindingVerified`. The gate's control catches the crude form (a marked target that a declaration
answers is refuted, and that case is planted), and the second instrument narrows the rest:
`validation/m14/fixtures/dart/binding-census.ts` measures the marked SET — 402 sampled files, 6,522
marked edges, 6,234 distinct spellings, and the four shape counters that a wrongly-marked set would
move: tail starts uppercase 9 (all verified by hand as PARAMETERS: `_check(TypeImpl T, TypeImpl S,
…)` in dart-sdk's own suite), prefix contains a dot 0, prefix === tail 0, tail contains a dot 0.
A long tail of spellings used once, and no member-shaped ones, is what a scope-resolved set looks
like. Run it before and after an edit to an analyzer, and a marker that starts firing for member
reads shows up as a slope instead of as a silent column.

### Cross-lane, not fixed here

The same shape exists in other lanes of the family, under the same store rule, because they publish
a local read as a bare name too: `real-javascript-analyzer.ts` (bare-read path, `target: txt` with
`metadata: { isFieldAccess: true, bareRead: true }`, separator only in its internal dedup key) and
`real-php-analyzer.ts` (`metadata.isLocalRead`, bare target). Their populations are not this lane's,
so nothing was changed there — but the phantom link is not a dart-specific defect, and the fix's
mechanism (an unspeakable separator plus a claim the arbiter can check) is portable as-is.

## The name an unnamed extension publishes — and the 31 true claims it cost

**The arbiter found this, not the analyzer's own instrumentation.** Nothing in this lane's probes was
looking for it; the gate's `extFAIL` column counted claims the PROJECT REFUTES, and the only way to
read that column was "the lane's analyzer marks edges external that are not external". The reading was
wrong, and what follows is why.

### What the code did

`extension on String { ... }` is legal Dart — an extension with no name of its own. The analyzer gave
it one, and the intent was sound (an owner scope for the members):

```ts
const name = node.childForFieldName("name")?.text || targetType   // the defect
```

The consequence is a NAME-KEYED lie. The project then publishes a declaration called `String` — or
`Object`, or `ProviderBase`, or `Mutation` — that is not that declaration, and every consumer that
decides BY NAME reads the wrong answer: the resolver counts a duplicate declaration where there is
one, and the arbiter looks up an owner that is not the owner.

### The price, paid before the fix was written

`validation/m14/fixtures/dart/unnamed-extension-price.ts` walks whole projects through the pool and
counts, for each unnamed extension, whether its published name is also published by a NON-extension
kind in the same project:

```
dart-http    2 unnamed extensions,  0 colliding,   0 edges naming one of their members
riverpod    41 unnamed extensions, 19 colliding,  20 edges naming one of their members
proxicall    1 unnamed extension,   1 colliding,   0 edges naming one of their members
```

riverpod's collisions are spread over eleven names (`ProviderBase` x5, `RiverpodAnalysisResult` x2,
`_DataRecord`, `Node`, `ProviderListenableOrFamily`, `_ProviderOverride`, `_FamilyOverride`, `Mutation`
— whose six members then published the AMBIGUOUS targets `Mutation.constructor`/`label`/`key`/`call`/
`run` — and `Object`).

**The `Object` row is the expensive one, and it is why this is a defect rather than untidiness.** With an
index the analyzer retargets `Object.hashCode` / `Object.operator ==` / `Object.toString` to the
dart:core interface and marks the claim `isExternalBase`; the arbiter verifies an external claim by
looking the OWNER up, found the ANONYMOUS EXTENSION, and refused claims that are TRUE. riverpod, whole
project, `--index` (`/tmp/dartgate/gate-riverpod-index.log`): **`extFAIL 31`**, counted against the lane
by the gate's own verdict — the instrument reporting the lane's defect was describing its own
truthfulness gap.

### The fix, and the family it follows

An unnamed extension now publishes a SYNTHESIZED name that is no declaration's, in the family's own
spelling for a declaration the source never named — `anonymous_Comparator` (`real-java-analyzer.ts`,
where the javadoc says "noise name, never leaks into the index"), `anonymous_impl`
(`real-rust-analyzer.ts`). Dart's spelling is `unnamed_extension_<target>`, or the bare
`unnamed_extension` when the `on` type is not an identifier, mirroring java's `anonymous_class`
fallback. One helper (`extensionPublishedName`) serves both sites that need it — the symbol emitter and
`resolveOwner` — because a member whose `scope` and whose container's NAME disagree is a `contains` edge
that names nothing.

The prefix is load-bearing in a second place, and it is the reason the noise spelling is the RIGHT
answer rather than a dodge: `isIndexArtifactName` (`src/ast/analysis-exclusions.ts`) drops
`^(anonymous|anon|unnamed)[_-]`, so the synthesized symbol never reaches the index by construction.
That is the honest state for a declaration that has no name to jump to, and it is the same state java's
anonymous classes are in. `metadata.targetType` still carries the subject, so nothing about it is lost.

### The half of the rule that must NOT be over-applied

Renaming is not the whole change; the rule has a second half, and it exists because the name is DERIVED
from the `on` type. The subject is therefore part of the extension's identity, not a mention its body
makes, so `collectTypeMention` skips it (`isUnnamedExtensionSubject`) and so does the oracle. Without
that guard the fix would have ADDED `references unnamed_extension_Z3 -> Z3` — an edge whose SOURCE is a
name the store does not keep, which reads resolved in the gate and resolves to nothing in the index.
The guard is UNNAMED-only: `extension M on M2 {}` still publishes `M -> M2`, pinned by
`verify-dart-references.ts` ("a NAMED extension's target") and by the new fixture below.

`script/m14/oracles/dart-references.ts` derives the same spelling independently — that file's rule is
"shared: nothing" — so the two implementations are held together by the differential, not by an import.

### Pinned

`validation/m14/fixtures/dart/unnamed-extension-name.{dart,expectation.json}`, four ways: the
synthesized name for a target the file declares (`unnamed_extension_Local`) and for one it does not
(dart:core's `Object`, the row that cost the 31 claims); the member ownership that rides on it; a NAMED
extension keeping its own name AND its `references` edge to its subject; and no edge from an unnamed
extension to its own subject. Three `forbidSymbols`/`forbidRelationships` rows hold the PRE-FIX shapes
— `{name: "Object", kind: "extension"}` and the ambiguous member target `Local.localish` — because a
fixture that only asserted the new spelling would not catch a regression that reintroduced the old one
alongside it.

### What the gate says after, on the project where the harm was measured

riverpod, whole project, `--index`, same revision, before → after:

```
type          edges     resolved      amb(decl)     amb(kind)     unresolved   extOK      extFAIL
calls         12020     3595 → 3591   5535 → 5539   1060 → 1060   2352 → 2352    0 → 0       0 → 0
uses          22319     4460 → 4459   7144 → 7145   2687 → 2687   1693 → 1693    0 → 0       0 → 0
contains      18207     5978 → 5979  12229 → 12229      0 → 0         0 → 0     0 → 0       0 → 0
imports        4215     2585 → 2585      0 → 0          0 → 0        48 → 48  1582 → 1582   0 → 0
references     8774     5218 → 5508   3556 → 3266     340 → 35        0 → 0     0 → 0       0 → 0
exports          53       49 → 49        0 → 0          0 → 0         2 → 2     2 → 2       0 → 0
extends        4647     3109 → 3120    242 → 230      18 → 1      1296 → 1297    0 → 0       0 → 0
implements      244      139 → 146      77 → 69       10 → 2        28 → 29     0 → 0       0 → 0
overrides      5552     3158 → 3156    219 → 219      0 → 0      2135 → 2135    9 → 36    31 → 4
instantiates   6363     2124 → 2095   2180 → 2165    20 → 5      2059 → 2103    0 → 0       0 → 0
TOTAL         82394    30415 → 30688 31182 → 30862  4135 → 3790  9613 → 9659  1593 → 1620  31 → 4
```

`extFAIL 31 → 4`, and 27 of the 31 joined the VERIFIED side (`extOK 9 → 36`): the population that had
been refusing 31 true claims now confirms them.

### Two movements that are not obviously improvements, and are

The classification is a PURE FUNCTION of the target and the key space, and this change touched the key
space in exactly two ways: it REMOVED a borrowed name where no other declaration published it, and it
ADDED a synthesized name. So the only edges that can move are the ones whose target was a borrowed
name — and both movements in the table are those.

- **`extFAIL 31 → 4` and `references` resolved `5218 → 5508`, amb(kind) `340 → 35`.** A duplicate
declaration deleted from the key space can only reduce ambiguity, and the ambiguity it removes is a
real type being counted twice.
- **`instantiates` resolved `2124 → 2095`, unresolved `2059 → 2103`.** Twenty-nine edges STOPPED
resolving, and that is the fix working. Their targets are names the anonymous extension was the ONLY
publisher of — `String`, `Object`, `DartType`, `LibraryElement` — which are dart:core and analyzer-package
types riverpod does not contain. `String.fromCharCode(...)` "resolved" to a local `extension on String`
that the caller does not name: a FALSE resolution, deleted. The unresolved column is the honest place
for an edge that names a type outside the population, and the gate's rule is that such an edge is
unresolved rather than laundered.

The residual 4 are the same 40-claim marker set, all owner-lookup refutations, and they are a DIFFERENT
question from this one — an analyzer gap rather than a naming lie. They were invisible by name: the
25-slot worklist is filled by plain `unresolved` rows before a refuted claim can reach it, and the
worklist prints four names per type on top of that — so a run printed `extFAIL 4` and not one of the
four. That truncation was a defect in the ARBITER's reporting rather than in this lane's code, and it
is fixed there: refuted claims now have their own list and are printed whole, because a refuted claim
is the one outcome a lane has to ACT on. They are the only four in riverpod, verbatim:

```
overrides      ElementWithFuture.resultForValue
overrides      ElementWithFuture.setValueFromState
overrides      _ProviderRefreshable._addListener
overrides      SyncProviderTransformerMixin.transform
```

Two of the three owners are `base mixin`s DECLARED IN THIS PROJECT — `_ProviderRefreshable`
(`packages/riverpod/lib/src/core/element.dart:22`) and `SyncProviderTransformerMixin`
(`packages/riverpod/lib/src/core/provider_listenable_transformer.dart:266`) — so the arbiter is right
and the analyzer is wrong: `isExternalBase` is a FALLBACK that fires when no evidence refutes the base,
and "the cross-file companion could not find the member" is not evidence that the base is outside the
population. The next round is that distinction: ask the project index whether the BASE is declared
before claiming it is external. It is a claim-integrity question, not a resolution one, which is why it
is priced separately instead of being folded into this round.

## THE CONTRACT THIS LANE NOW TARGETS: three buckets, and what each must prove

Recorded 2026-10-09, as a deliberate change of GOAL rather than of method. The method that produced
the last four rounds is kept exactly as it is — the arbiter that counts refuted claims against the
lane, price-before-build, a fixture with firable forbids, an independent oracle moved in lockstep.
What changes is what a type's 100 % MEANS, because the old definition is not reachable through this
lane's remaining work: `resolved` is "a bare name matches exactly one declaration in the key space",
and a bare name shared by two classes in two files can never satisfy it, however correct the edge is.
That is a property of a NAME-KEYED RESOLVER, not of Dart, which is statically typed and resolves
every reference in a valid program.

So a relationship type is COMPLETE when every one of its edges is in exactly one of three buckets:

```
  resolved         the target names exactly ONE declaration in the key space
+ verified claim   the target provably names something the population does not contain
+ declared cause   the target has NO static name, and the reason is stated and CHECKED
= every edge the analyzer emitted
```

**Bucket 2 already exists** and is the reason this contract is credible rather than aspirational:
an external claim is verified by the ARBITER, never by the analyzer — `owner` (the owner is absent
from the key space), `projectFacts` (the file is not in the project's own pubspecs or admitted list),
`binding` (the target's own spelling cannot name a declaration, and the separator tripwire asserts
that no published key contains it). A lane cannot mark its way to a PASS; 93 refuted claims are the
proof that the check bites.

**Bucket 3 does not exist yet, and the rule that keeps it from becoming a laundering hole is the
whole of its design.** A declared cause is NOT verified by the author that wrote it:

- it gets its OWN COLUMN, as bindings do — never folded into `resolved`, so it can never raise a
  resolution number;
- the reason must be a FACT ABOUT THE SOURCE the analyzer can point at, and the target must be
  SPELLED so that it cannot name a declaration (the binding contract's discipline: an unspeakable
  spelling beats a marker, because the marker is exactly what the store ignores);
- and it is checked by a SECOND IMPLEMENTATION — the oracle — which must independently agree that
  this receiver/expression has no static type in this run. One implementation's marker proves
  nothing; two agreeing is the standard every other label in this lane already meets.

The work the contract implies is the REPRESENTATION, not a type-by-type chase: emit identity-qualified
targets where the declaration is reachable (the `contains` round proved the mechanism, and the
enclosing-class qualification already does it for `calls`), infer the receiver type where it is
in-file, and DECLINE WITH A SPELLED CAUSE where it is `dynamic`, out-of-run, or parse damage. Ambiguity
is not a defect to be hunted one name at a time: it is the visible price of throwing the disambiguating
information away at emission, and it moves for `calls`, `uses`, `references`, `instantiates` and
`contains` at once or not at all.

### THE TWO POPULATIONS, and the measurement error that made this section necessary

The gate measures TWO populations and their tables are NOT comparable — the gate's own header says so,
and this round still published them side by side by mistake. Recorded here because the error is the
kind that survives into a roadmap if it is only fixed in the log:

```
--index      INDEX-ASSISTED. The analyzer is handed a project index, so cross-file base resolution
             and the widened type-visibility gate are measured: `references` emits 485,073 edges,
             because a type mention resolves to types the index knows. 33738 files, 6 repos.
no --index   PER-FILE, AND THIS IS PRODUCTION'S POPULATION: `parallel-indexer.ts`
             PROJECT_INDEX_EXTENSIONS names only `.sol`, so a `.dart` file in production is parsed
             with no context at all. `references` emits 73,562 edges — 6.6x fewer, and not because
             anything is wrong: a mention can only bind to a type THIS FILE declares.
```

The two numbers that matter, both at this revision, both AFTER the naming round:

```
population        edges      resolved  amb(decl)  unresolved  extOK   extFAIL  bindOK
--index  (arm5→)  3793200    1714846   1273522    237712      20828   93       546159
per-file (arm6)   3403362    1586904   1033665    170692      32623   16894    562544
```

**The per-file run is the one production actually gets, and on it the lane has 16,894 REFUTED
external claims** — not 93. That is what promoted this section from bookkeeping to a finding, and it
reframes the external-base round completely.

### The arbiter and the analyzer are asking DIFFERENT questions, and in production the lane cannot answer the arbiter's

`isExternalBase` is verified by the arbiter looking the OWNER up in the PROJECT's key space
(`verifyExternalClaim`). The analyzer that writes the claim can see ONE FILE, unless it is handed an
index — which production does not hand dart. So to the analyzer, a base declared in another file of the
same project is indistinguishable from a base in the Flutter framework: in both cases it can reach
neither, and "I could not reach this base" is the only true thing it can say. The arbiter, which HAS
the whole project, reads that as a refuted claim.

Measured on the per-file population, `isExternalBase` claims whose target names nothing (the only ones
the arbiter examines — a marked edge whose target DOES resolve never has its claim read at all):

```
verified by owner lookup (the owner is genuinely absent)   10,731   per-file
REFUTED     (the owner IS published in this project)       16,894   per-file   <- 61%
                                                           304 / 93  index-assisted, at the
                                                                     PRE-naming-fix revision
                                                                     (arm 5; the post-fix
                                                                     re-run is arm6-index)
```

So the claim is not dishonest; it is TESTED AGAINST EVIDENCE ITS AUTHOR COULD NOT HAVE. That is
precisely the case bucket 3 exists for: "the base is outside THIS RUN" is a fact about what the
analyzer could see, and it is a DIFFERENT claim from "the base is outside the PROJECT". Only the second
is an external claim, only the second should be verified against the project's key space, and the
180x gap between the two populations is the size of the question — not a 4-claim cleanup.

### RESTORED 2026-10-09 — both independent checks had stopped agreeing, and the ORACLE was at fault

A failing cross-check is a broken instrument, and two of this lane's were failing. Neither was an
analyzer defect, which is the one state a differential cannot report: it reads as a lane defect.

```
contains    `deriveDartContainsTruth` still emitted the BARE member name after the
            contains-qualification round moved the analyzer to the member's PUBLISHED
            spelling (`scope.name`). 18 of ~39 `verify-dart-contains` rows disagreed, so
            `contains` — 700k edges, the lane's second-largest class — had NO working
            independent check since that round. The oracle now publishes the same spelling.
references  the oracle called an untyped member `constructor`, because the node TYPE is
            `constructor_signature`, so `class A3 { wrap() => ... }` published `A3 ->
            constructor` where the member's own name field says `wrap`. Dart names a
            constructor after its class (or `.new`) and no member may share its class's
            name; the analyzer's DARTD22 already encodes that, and the oracle never
            mirrored it, so it was manufacturing truth rather than checking it.
```

Both verifiers are green on both sides of the comparison and the fixtures stay 27/27. Neither fix is
a relaxation: the spelling in the first is more specific, and in the second it is the language's own rule.

### A SECOND MEASUREMENT TRAP, alongside the two populations: the SAMPLE ROTATES

The first attempt to price the oracle restoration was an A/B — the same `--sample 150` differential run
before and after, from a frozen worktree — and it produced numbers that looked like evidence and were
not. The two runs sampled DIFFERENT FILES: the log says `rot 4` in one and `rot 5` in the other, and
`client_pool_test.dart` appears 12 times in one and 0 times in the other. Every figure moves between
them (`proxicall` tree-truth 30,235 vs 52,271) and none of the movement is the fix.

Recorded here because it is the same class of error as the `--index` mismatch above and it will recur:
**a differential number is only comparable to another differential number taken over the SAME sample**,
so a before/after must pin the file list (whole-repo measurement, or an explicit list) rather than rely
on a sampler that rotates. The numbers this document quotes for the oracle fix are the VERIFIER results,
not the differential ones, for exactly this reason.

### BUILT 2026-10-09 — bucket 3, and the claim split by what it is actually about

The contract above was written first and then implemented, in the smallest shape that removes the
falsehood without moving a single row. The analyzer now asks what the RUN could see before it chooses
which claim to make (`real-dart-analyzer.ts`, the first-heritage fallback in
`extractOverrideRelationships`):

```
seesProject   (a companion map exists — `projectIndex.typeMembers`, or the same thing supplied
               by a caller)        -> `isExternalBase`, UNCHANGED. It looked, and it did not
                                       find the base. The arbiter can confirm that.
!seesProject                        -> `baseBeyondRunScope: <base>` — the base this RUN could not
                                       reach. NOT in `EXTERNAL_KEYS`, never an external claim.
`Object` (either way)               -> `isExternalBase`, because nothing was out of reach: the
                                       file NAMED dart:core's root. The claim is then about the
                                       project, and the lookup that checks it BITES — 31 riverpod
                                       claims were refused by it while a fake `Object` existed.
```

THE EDGE SET IS IDENTICAL. No row was added, removed, or re-confidenced — only the KEY an edge carries
— and `dart/object-interface-override`'s `expectRelationshipCount: overrides 8` still holds, which is
the check that says so.

Bucket 3 is a COLUMN, not a marker to be believed. `incoming-gate.ts` reports `causeOK` / `causeFAIL`
as its own pair beside `bindOK` / `bindFAIL`, on both tables, and in the marker-set diagnostic; the
verdict counts `causeRefuted` as bad and `causeDeclared` as neither good nor bad (it can never enter
`resolved`, which is the property that keeps it from moving a resolution number). The rule
(`incoming-rule.ts`, `CAUSE_CLAIM_KEY`) enforces two things the AUTHOR of the marker cannot check for
itself:

```
MUTUAL EXCLUSION   an edge carrying a declared cause AND an external claim is `causeRefuted`
                   BEFORE the count is read — "I could not see it" and "it is outside the
                   population" are two books on one edge, and that pair is exactly how a lane
                   would try to be verified and excused at once.
THE REASON IS READ the stated base must be identifier-shaped AND must BE the target's own owner.
                   A cause naming anything else is refuted, because a stated reason that is not
                   about this edge is not a reason.
NOT READ WHERE IT  the claim is consulted ONLY where the target names nothing in the key space,
COULD MISLEAD       so bucket 3 can re-label a GAP and nothing else. A marker on a resolvable
                   target still reads `resolved` — asserted in the gate's control, not argued.
```

All four are PLANTED in the gate's control (1 well-formed cause -> declared; three -> refuted: a base
that is not the target's owner, a marker with no reason, and the two-books conflict), so an edit that
deletes either check fails the control instead of silently counting.

The fourth property the contract demands — a SECOND IMPLEMENTATION agreeing the base is unreachable —
is NOT implemented, and the column is described as a reported, non-scoring count rather than a verified
one. That is the oracle half, and it is the next round's work rather than a claim made here.

### MEASURED — whole corpus, PER-FILE (production's population), before and after, same file list

```
                    edges     resolved  amb(decl)  unresolved  extOK   ext?  extFAIL  bindOK   bind?  bindFAIL  causeOK  causeFAIL
arm6   (before)   3403362    1586904   1033665     170692      32623    19    16894   562544    12      0        -         -
arm7   (after)    3403362    1586904   1033665     170692      21910    19      128   562544    12      0      27479       0
```

The delta is the whole test, and it closes to the edge:

```
extOK     32,623 -> 21,910   -10,713   claims that USED to be verified by the owner lookup and now
                                     state their reason instead (the analyzer no longer claims for them)
extFAIL   16,894 ->    128   -16,766   claims the project REFUTED, which is what this round was for
causeOK       0 -> 27,479   +27,479   the declared causes: 10,713 + 16,766 = 27,479, EXACTLY
causeFAIL     0 ->      0            no edge carried a cause AND an external claim, and every stated
                                     base was its own target's owner — the two checks never fired
```

EVERY OTHER COLUMN IS BYTE-IDENTICAL, which is the check that no edge moved: same edges, same
resolved, same ambiguity, same unresolved, same bindings. The change altered WHICH KEY an override row
carries and nothing else — verified at corpus scale, not just on the fixture.

The 128-row residue is NAMED rather than waved at (`refutedNames` prints all of them, which is the
reporting fix from the previous round): every one is an `Object.<member>` override — `Object.length`,
`Object.operator []`, `Object.path`, `Object.stackTrace`, … — and they are refuted for one reason: the
**dart-sdk checkout's own sources declare `Object`** (`sdk/lib/core/object.dart`), so on that project the
claim "the project does not contain `Object`" is false and the gate is RIGHT to say so.

WHY THEY ARE NOT SIMPLY MOVED INTO BUCKET 3, stated as the trade it is: doing that would zero this
column, and it would also stop the arbiter from examining `Object` claims at all — which is the check
that CAUGHT the fake-`Object` defect (31 riverpod overrides refused while an unnamed extension was
published under `Object`). A class of defect that has already occurred once is worth 128 honest
refutations on the one project that carries the SDK's own sources.

**CORRECTION, 2026-10-11 — the paragraph above reads the gate's sentence and mistakes it for the
defect.** "Refuted for one reason: the dart-sdk checkout's own sources declare `Object`" is the
gate's MECHANISM, and it is correct as far as it goes, but it never asked what the ROW is about. The
`Object.<member>` rows above are not the honest `isExternalBase` claims the retarget writes: every
one names a member `Object` DOES NOT DECLARE (`length`, `operator []`, `operator []=`, `add`,
`path`, `exception`, `stackTrace`, … — not one of the five in `DART_OBJECT_INTERFACE_MEMBERS`), and
they come from a different branch entirely. The shape is `class LineStarts extends Object with
ListMixin<int> { @override int get length => ...; }` over dart-sdk; `extends Object` is how a Dart
file writes "no superclass", the member is the MIXIN's, and the first-heritage-parent fallback named
`Object` anyway. MEASURED: exactly **128** such rows over dart-sdk (the count on the nose, and
nothing else produces one), every one with a real base besides `Object` (46
`AnalysisDriverUnitIndex` through `implements idl.AnalysisDriverUnitIndex`, 9 `ListMixin`, 7
`SetMixin`, 4 `TouchList`, …). So the fixture's own rule — "a member outside Object's five must
never be retargeted onto Object" — was already written down and had simply never been enforced
against this branch. **FIXED 2026-10-11 (`e0b2456f4`); the receipt, and the guard that keeps it from
being a relocation rather than a withdrawal, are in §"2026-10-11 — the fabricated `Object.<member>`
rows CLOSED" at the end of this document.** The refutation column it removes is not a claim being
laundered, it is a fabricated edge being withdrawn.

### THE RECEIVER AVAILABILITY CUT, measured — and it REFRAMES the biggest lever

`validation/m14/fixtures/dart/receiver-availability-cut.ts`, over the three whole projects
(dart-http 335, riverpod 1,295, proxicall 2,351 = 3,981 files). The cause is produced inside
`qualifiedTarget` at the branch that decides, so no second implementation of the qualification rule
exists to drift from it.

**SUPERSEDED NUMBER WARNING, added before anything below was quoted elsewhere:** this table is the
instrument's DIRECT-analyzer version, taken before the key-space and population corrections (item 6)
— its key space omitted `Type.member` keys and its population included files the gate never admits,
so its `unresolved` column is inflated. It is kept only because the SHAPES it established (the exact
30,719 / 28,794 split, `libraryScopeCallee` at 0 unresolved) are still what the corrected run is
checked against; the corrected whole-population table replaces the numbers.

THREE REPOS, BARE ROWS ONLY (`calls` 69,667 + `uses` 117,913 = 187,580 of
197,102 rows; the rest were qualified):

```
cause                            calls: bare   amb  unres    uses: bare   amb  unres
receiverTypeOutsideRun                  24302  12583   8090         30173  18136   6623
receiverTypeUnknown                     16355   8937   5706         32071  19857   8833
receiverUnnamed                         19843   4680  11796         11067   5782   2845
receiverMemberOutsideRun                 7287   3900    866           532    386     62
libraryScopeCallee                       1597   1022      0             -      -      -
(unlabelled: other `uses` shapes)          283    148    114         44070  30011   8850
TOTAL bare                              69667  31270  26572        117913  74172  27213
```

**CORRECTION, made in this round and BEFORE the first version of these numbers was quoted anywhere
else: the lumped class did not mean what it was said to mean.** The first run reported one cause,
`receiverTypeOutsideRun`, with 59,513 ambiguous rows, and this document briefly read that as "56.4 % of
bare ambiguity is a SPELLING loss — the receiver's type name is written at the site". **It was
counting two different things as one, and it took the fixture dump to notice**: the marker carried
`receiverType: "ext"`, a LOWERCASE receiver — a VALUE whose declared type the run never resolved, not
a type it could not see. Dart capitalizes type names and lowercases values, and that is the evidence
the decline now splits on:

```
receiverTypeOutsideRun   a CAPITALIZED head: `ExternalThing.make()` — the type's NAME is in the
                         source, so the target can be spelled `ExternalThing.make` while no
                         member table here can confirm it        <- the SPELLING loss
receiverTypeUnknown      a lowercase head: `ext.frob()` — a value whose declared type this run did
                         not resolve; nothing at the site names a type <- the RECEIVER-TYPING gap
```

The 59,513 rows split EXACTLY (30,719 + 28,794 = 59,513, same rows, finer labels), so the correction
is arithmetic rather than a re-measurement, and it lands ON THE DECISION: **the two biggest labelled
classes are nearly equal — 29.1 % of bare ambiguity is a spelling loss and 27.3 % is a receiver-typing
gap** (calls: 12,583 vs 8,937; uses: 18,136 vs 19,857). "Do the cheap spelling change first" is still
right, but it is a THIRD of the prize, not two thirds, and the typing half does not disappear by
spelling harder. Recording the correction matters more than the numbers: the instrument existed to
choose between those two pieces of work, and its first reading would have chosen wrong.

**1. THE SPELLING LOSS IS REAL AND BOUNDED.** 30,719 ambiguous bare rows whose capitalized receiver
names a type the run cannot see. Emitting `WrittenType.member` uses the mechanism the imports and
contains rounds already proved, and — as `qualifiedTarget` already does for every other branch — the
spelling must be VERIFIED against what the project publishes wherever verification is possible. For
these rows it is not possible (the type is out of run), so the honest implementation is a spelling
whose existence the project either confirms or refutes at the gate, and that is what the price for it
has to measure.

**2. Bucket 3's true population among ambiguous rows is 4,680 + 5,782 = 10,462 (9.9 %)**, the
`receiverUnnamed` rows: a call result, an index expression, a cascade — no owner name at the site, so
no spelling reaches a declaration. Its unresolved siblings are 14,641 (27.2 % of the 53,785 unresolved
bare rows). Worth stating plainly: the class the contract was written for is a TENTH of the bare
ambiguity, not half of it. `receiverTypeUnknown` is NOT in this bucket: a value's type is knowable in
principle (its declaration is somewhere), so it belongs to the typing work rather than to the
"no static name exists" class — which is exactly why the two had to be told apart.

**3. THE UNRESOLVED MASS IS EVENLY SPREAD, and that is the most useful thing this cut says.** 53,785
unresolved bare rows: `receiverTypeOutsideRun` 14,713 (27.4 %), `receiverTypeUnknown` 14,539 (27.0 %),
`receiverUnnamed` 14,641 (27.2 %), unlabelled `uses` shapes 8,964 (16.7 %),
`receiverMemberOutsideRun` 928. No single piece of work takes more than a third of it. The first
version of this document said "54.4 % of unresolved is a builtin/SDK member table question" — that was
the lumped class again, and it is wrong by the same 30,719/28,794 split.

**4. `libraryScopeCallee` is confirmed twice over.** 1,597 rows, 0 UNRESOLVED, and 1,022 ambiguous —
973 of them on riverpod alone. The zero is the refinement's own check: a library-scope name declared in
the file always finds its declaration, which is exactly what "correctly spelled" should look like. The
1,022 ambiguities are a NAME-COLLISION class (`test`, `main`, `group` declared in many files).

**AND THE FIX THAT LOOKS AVAILABLE IS NOT — measured, so the temptation is closed with evidence
rather than left as an obvious next step.** The imports round's mechanism was to spell the target as
the FILE's identity, because a dart library's `Module.qualifiedName` IS its project-relative path. That
spelling does not exist for a top-level DECLARATION, and the difference is published, not assumed
(`.tmp-probe/dt-top-level-fields.mts`, through the pool — the projection the store sees):

```
kind=module  name="http_profile_request_data"  qualifiedName="pkgs/http_profile/lib/src/http_profile_request_data.dart"
kind=class   name="HttpProfileProxyData"       qualifiedName="HttpProfileProxyData"
```

So a file-qualified callee target (`pkgs/.../utils.dart.configure`) matches NO `qualified_name` in the
store: Strategy 1 (exact) cannot bind it, and Strategy 3 (suffix on `qualified_name`) has nothing to
suffix on because the stored form carries no path. Emitting it would turn 1,022 ambiguities into 1,022
UNRESOLVED — a worse number with a more confident spelling. Disambiguating two `configure()`s in
different files needs a STORE-side rule (a same-file preference in `resolveTargetStmt`, the way
`resolveContainsTargetStmt` already has one), which is not this lane's to change and is not claimed here.

**5. THE CENSUS IS 28.6 % INCOMPLETE, and it says so.** 30,159 ambiguous `uses` rows (40.5 % of `uses`
ambiguity) carry NO cause, because the other `uses` arms (interpolation reads, global reads, subscript
bases) are not instrumented yet. Those are the next iteration of the instrument, not a resolved
category, and every share above is therefore a share OF THE LABELLED PART with its unlabelled sibling
printed beside it.

**6. The key space is the gate's, copied deliberately** (`incoming-gate.ts:595-620`: every symbol
contributes its `name` AND its `qualifiedName` when they differ, counted as one declaration). The
first version of this instrument counted only `Owner.member` and reported 60,367 of 79,667 bare calls
unresolved against the gate's whole-corpus 59,531 for six repos — a census disagreeing with the
instrument it exists to explain. Recorded for the fourth time in this document because it is the same
mistake every time: a key space that is *nearly* the other one produces a number that is *nearly*
right, and both are wrong.

**That fix was not enough, and the way it was not enough is the same mistake twice more** (`3def5192c`):

  - counting only the member's `name` fixed the bare side, but the DIRECT analyzer path never sets a
    member's `qualifiedName` — `pool-worker.ts:1069` derives it — so `Type.member` keys did not exist,
    and the first PRICE OF THE SPELLING CHANGE read `0 wins, every spelling -> unres` on two whole
    repos. A price that says "the fix never helps" because its key space is missing the keys the fix
    produces is the most dangerous shape a measurement can take: **it agrees with itself**;
  - the pool path also projects symbols onto the DB's columns, so the census now **CALLS** the gate's
    own entry (`parseFile`) with the gate's own call shape (`f, repo, { projectRoot }`) instead of
    rebuilding any of it — and counts DEGRADED files (`fallback: true`) and parse throwers rather than
    dropping them.

POPULATION PARITY, on the gate's own admission rule: `SIZE_CAP = 1 MB` (two dart-http files are over
it, and including them inflated this census's key space by 6 keys — the gap that produced the earlier
"3,981 files" table), and tracked-but-absent files are counted and NAMED rather than reported as an
empty repository (`pb-reference` is 2 tracked paths the working tree does not have,
`examples/{add,list}_people.dart` — which is why the first corrected run printed it as "0 files" with
no reason stated). A census is a measurement OF a population; it has to say which one.

### WHERE THE AMBIGUITY ACTUALLY COMES FROM, measured — and it kills the cheap fix

`validation/m14/fixtures/dart/ambiguity-cause-census.ts` splits the ambiguous column by CAUSE, with
information the run already has, using the gate's own key space and per-project scope (validated by
reconciliation: on dart-http its `calls` row is 1341 resolved / 1055 ambiguous, and its `unresolved` is
the gate's 2248 PLUS the 65 bindings the gate reports in their own column — to the edge):

```
repo         edges      ambiguous   amb(SAME-FILE)    amb(CROSS-FILE)
dart-http      19097       2884       177   (6.1 %)    2707   (93.9 %)
riverpod       79316      30729       382   (1.2 %)   30347   (98.8 %)
proxicall     778108      92614       595   (0.6 %)   92019   (99.4 %)
TOTAL         876521     126227      1154   (0.9 %)  125073   (99.1 %)
```

SAME-FILE means every declaration answering the target is declared in the file that EMITTED the edge
— the file knew its own declarations and did not use them, so it is a pure analyzer defect. CROSS-FILE
means the declarations live elsewhere, so no local work can close it.

**0.9 % is the share where the emitting file itself declares the competing candidates — and that test
is RIGHT for `calls`, `uses`, `references` and `instantiates`, whose target lives in another file, and
WRONG for `contains`.** CORRECTION made in this same round, before the 0.9 % was quoted anywhere else. A
`contains` edge's SOURCE is the container, and the container is declared in the emitting file, so the
file pins WHICH owner is meant even when other files declare a class of the same name (`HomePage` in
three files — the app, its i18n copies and its tests: the price instrument printed exactly those rows).
Measured over the same three projects, per type:

```
contains ambiguous             14,564    <- LOCALLY CLOSABLE: file-scope the container identity
everything else ambiguous     111,663    <- needs the declaration's identity from OUTSIDE the file
TOTAL                         126,227
```

So the locally closable share is **11.5 %, not 0.9 %, and it is all of `contains`.** The check that this
correction is not a second mistake is that the class was already priced under its own name:
`contains-target-price.ts` predicted "ambiguous -> ambiguous 14,564 — every one of them an OWNER-name
collision", and 187 + 12,229 + 2,148 = 14,564. The instrument and this table agree to the edge.

What is left for the analyzer-local idea is the other 111,663: `close` shared by 32 files, `add` by 5,
`stream` by 5, `headers` by 7 — a bare MEMBER name, and it is already qualified wherever the file
allows it (`calls qualifier` resolves 96,271 of 109,215 on the index-assisted population). No amount of
looking at the emitting file attributes the rest.

The consequence for the roadmap is larger than the number:

- **The ambiguous column cannot be converted to `resolved` by analyzer-local work.** It needs the
  IDENTITY of the declaration (the receiver's static type, then its owner), and that knowledge lives
  outside the file. Where the receiver's type IS knowable in-file the analyzer should qualify it; where
  it is knowable only project-wide it needs the index; where neither holds (`dynamic`, untyped
  parameters, JSON-decoded values) NO spelling can name a declaration, and the honest destination is
  bucket 3.
- **So the next instrument is the receiver-availability cut** over exactly this cross-file mass: of
  these 125,073 edges, how many have a receiver whose type is (a) knowable in-file, (b) knowable only
  from the project index, (c) not knowable at all. (a) is resolution the analyzer should already be
  doing; (b) is the size of the index argument; (c) is bucket 3's true population — and until it is
  measured, every one of those three numbers is a guess.

### The four levers, sized from the ARBITER's own marker table

A first cut of that decomposition is already in the record and needed no new run: the gate's marker
table says WHICH MARKER SET each non-resolved edge carries, and the marker encodes what the analyzer
KNEW at emission. From `incoming-dart-arm5-fixed.log` (index-assisted whole corpus, ambiguity 1,273,522):

```
LEVER 1 — NAME THE CONTAINER (the emitting file pins it, no outside knowledge needed)
   contains (no marker)                        97,843
   calls qualifier                             39,467
   calls isLocalRead+qualifier                     84
   uses  isBareRead+qualifier                  27,577
                                                --------
                                               164,971   13.0 %

LEVER 2 — NAME A FILE-SCOPED IDENTITY FROM THE INDEX (the run ALREADY resolved the name through
it, so it holds the mapping that makes it unique; `isIndexResolved` is that marker)
   references isIndexResolved+isTypeMention   308,482   24.2 %

LEVER 3 — NEEDS THE RECEIVER'S TYPE (a bare member read or call: no qualifier, nothing local to name)
   uses  isMemberRead                         301,464
   calls (no marker)                          234,043
   uses  isInterpolationRead                   70,482   uses isSubscriptBase                       11,609
   calls isCascade / isLocalRead                4,791
                                                --------
                                               622,389   48.9 %

   // PRICED AT HEAD in the section below (`LEVER 3, priced at HEAD`): this row groups by MARKER,
   // and `isMemberRead` mixes four different causes. The cause key splits it, and the split says
   // 54.6 % of bare rows are the typing gap proper — of which 34.6 % are namable from the file
   // itself and 2.6 % bind with nothing outside it.


LEVER 4 — TYPE-NAME AND HERITAGE COLLISIONS
   instantiates (no marker) + isConstructorInvocation  48,002
   uses isGlobalRead                           22,118
   extends (no marker) + isMixinOn              14,369
   overrides isOverride+relationshipType         9,998
   implements isImplements                       7,068
                                                --------
                                               101,555    8.0 %
```

**These are LOWER bounds and the arithmetic says so: the four sum to 1,197,397 of 1,273,522, and the
missing 76,125 is in marker sets the table did not print** (it shows up to five per type, ordered by
remaining work — the counting rule and not a discrepancy). Stated with the same status as every other
material claim in this document: measured, reconciled as far as the instrument reaches, and named.

What the sizing says, in one line: **half the ambiguity is Lever 3** — a bare member name whose receiver
this run never typed — and Lever 3 is exactly the population bucket 3 exists for once the receiver is
proved untyped. Lever 2 is the index argument, and it is 24 % rather than "all of it". Lever 1 is the
only part with no dependency on anything outside the file.

### What the `contains` ruling does to LEVER 1 — and the control gap it exposed

LEVER 1's biggest row is `contains (no marker) 97,843`, and it is a **count-model number that
production does not have**. `classifyEdge` carries a `containsLike` branch (`incoming-rule.ts`):
production binds a `contains` edge with `resolveContainsTargetStmt` —
`WHERE s.project_id = ? AND s.name = ? ORDER BY (s.file_id = ?) DESC, (s.line_start = ?) DESC … LIMIT 1`
— which prefers the edge's OWN FILE and returns exactly one row or none, so a name collision is not an
ambiguity for that type: the edge binds, and the tie-break is disclosed in the `boundAmongCollision`
column rather than charged as a gap. xml-lane measured the size of the gap the count model reports:
**94.1 % ambiguous under the count model against 98.4 % bound in the real store, 97.9 % of it same-file.**

That ruling (`fa2dc27e8`, Oct 9 23:46) is IN HEAD, and the last whole-corpus table in this document
(arm7, Oct 9 15:16) PREDATES it — easy to get the ordering wrong, and it means arm7's `contains` row
(602,591 resolved / 97,797 ambiguous / 68 unresolved) still reads those edges through the count model.
The corrected table is arm8, queued behind the receiver-cut census; nothing in this document should
quote arm7's `contains` ambiguity as work remaining.

**AND THE RULE HAD NO CONTROL.** `fa2dc27e8` wrote the caller's test as

    const isContains = e.label === "contains" || e.type === "contains"

where `e` is a `PendingEdge` and `type` is a field that struct does not have: TS2339 at HEAD. The label
comparison short-circuits first, so the behaviour was right BY LUCK — and nothing in the instrument
could have said otherwise, because `selfTest` planted a case for every claim kind and NONE for
`containsLike`. A rule carrying ~97,800 whole-corpus edges, asserted by no control, one refactor away
from silently reverting them to ambiguous. The caller's test is now `isContainsEdge(label)` — owned by
`incoming-rule.ts` and asserted by the control rather than re-spelled there — with four plants
(predicate broken, rule leaking onto other types, collision flag dropped, and an unpublished target
resolving anyway) each fired in a sandbox copy of the gate and each reporting its own failure text.

### LEVER 3, priced at HEAD: how much a typed-receiver pass would actually bind

Instrument: `validation/m14/fixtures/dart/receiver-cut-pricing.ts` (self-test PASS — each recovery class
and each site shape reached), run `--sample=1500` over the gate's own population print (33,738 admitted
`.dart` files across 199 repos, stride 22 = **4.45 %**), log `.tmp-probe/dartgate/lever3-pricing.log`.
It reads the `metadata.receiverCause` label the analyzer writes when it refuses to qualify a bare
member, so the population is the analyzer's own decision and not a census re-derivation of it.

**The cause key hides four causes, and they have four different owners.** Sample rows (31,725):

```
edge · cause                        rows    share of bare
uses  · receiverTypeUnknown       11,910    37.5 %
calls · receiverMemberOutsideRun   5,657    17.8 %
calls · receiverTypeUnknown        5,404    17.0 %
calls · receiverUnnamed            5,083    16.0 %
uses  · receiverUnnamed             3,091     9.7 %
calls · libraryScopeCallee           448     1.4 %
uses  · receiverMemberOutsideRun      132     0.4 %
```

`receiverInFileNotSpelled` — the sixth cause `qualifiedTarget` can emit — is not among them: **zero of
31,725**. And the bucket that reads like typing, `receiverMemberOutsideRun`, is 93.3 % BARE CALLEES
(5,399/5,789) whose owner is the enclosing type; of its 268 plain rows, 180 recover a type and **179 of
those find that type in the file WITHOUT the member**, which is the label's own semantics confirmed on
the rows it claims. That bucket is a heritage/index question, not a receiver one.

**Inside the typing gap (17,314 rows = 54.6 % of bare — the only bucket a typed-receiver pass owns):**

```
shapes        plain 15,101 (87.2 %) · chained 1,532 · notOnLine 639 · other 42
the receiver's TYPE IS NAMED in the same file      5,992   34.6 % of the gap
  …the head is declared EXACTLY ONCE there         1,458    8.4 %
  …the declaration PRECEDES the site              5,762   96.2 % of the 5,992
  …the MEMBER is declared on that type in the file   444    2.6 %   ← binds with nothing outside the file
  …type in file, member not                          136    0.8 %
  …the type's own declaration is elsewhere         5,412   31.3 %
declines      untyped var / dynamic                  2,276   13.1 %
              no declaration of the head in the file 5,736   33.1 %
              nearest declaration untyped while a typed
              same-name one exists                   1,097    6.3 %
```

5,992 + 1,097 + 2,276 + 5,736 = 15,101, the plain rows exactly; + 2,213 other shapes = 17,314. Where the
**namable types sit**: a parameter list 3,231 (53.9 % of the 5,992) · a statement declaration 2,479
(41.4 %) · other 282 — and the parameter-list share is the finding, because `collectDartParameterTypes`
walks the SIGNATURE SIBLING of a body, which a `lambda_expression`'s own parameter list is not: the
closure that consumes a typed callback's arguments is written as `(HoverInformation hover) { … }`, and
no sibling walk reaches the list inside the lambda.

**TWO RUNS OF THE SAME SAMPLE, AND THE DIFFERENCE IS THE CORRECTION.** The first run's index kept the
FIRST declaration of a head and reported 7,089 typed (40.9 %). The dump then showed one row
(`get_hover_test.dart:354`) recovering `HoverInformation` from a callback parameter while the site's own
declaration is `var hover = await prepareHover(…)` — an await result no type names. The index now keeps
EVERY declaration, prefers the NEAREST PRECEDING one, and the second run splits exactly that 7,089 into
**5,992 recovered + 1,097 measured collisions** (nearest declaration untyped, a typed same-name one
exists). Every cell the two runs share is identical to the digit; 45 spread rows were read by eye and
this was the one misclassification they found — now a counted class instead of a silent success. A
THIRD run after the type fix below is byte-identical to the second on all 128 lines of output, so the
numbers in this section are reproducible and not a lucky pass.

**APPLIED TO ARM13's amb column** (gate column × sample cause shares — an estimate, not a count; the
sample's shares are over ALL bare rows while the column is the ambiguous subset, and rows cluster by
file so the binomial error is not the error):

```
bare ambiguity at HEAD   448,688   (calls {receiverCause} 216,573 + {isLocalRead+receiverCause} 985
                                    + uses {isMemberRead+receiverCause} 231,130)
  typing gap           ≈ 252,763   56.3 % of bare · 32.3 % of the lane's 781,930
    namable in file    ≈  87,476   34.6 %   ← the pass's ceiling
      exactly-once     ≈  21,285    8.4 %
      BINDS ALONE      ≈   6,482    2.6 %   ← 0.83 % of the lane's ambiguity
      type elsewhere   ≈  79,008   31.3 %   ← the pass names it; the INDEX must supply the member
    untyped var/final  ≈  33,227   13.1 %   ← initializer inference, a different pass
    no declaration     ≈  83,738   33.1 %   ← imports/index: the head is not in the file
    collision          ≈  16,015    6.3 %   ← scope analysis
  unnamed              ≈ 113,859   25.4 %   shape (call result / chain link / index), not a receiver
  memberOutsideRun     ≈  76,192   17.0 %   the enclosing type does not declare it: heritage/INDEX
  libraryScopeCallee   ≈   5,874    1.3 %   a name this file declares at top level: INDEX/heritage
```

What the arithmetic says, in one line: **the typed-receiver lever names the receiver's type for 34.6 %
of the gap, binds 2.6 % of it with nothing outside the file, and is a PRECONDITION for the index lever
rather than an alternative to it** — 31.3 % of the gap is bindable only once the module that declares the
type supplies the member. It is not a knock-out, and **52.5 % of the gap is not a typing question at
all** (untyped var/final 13.1 + collision 6.3 + no declaration in the file 33.1), of which the largest
single piece needs the index (33.1 %) and the other two need passes a typed-receiver pass does not
contain.

**Limits, stated rather than argued away.** A stride sample measures a SHARE of the analyzer's own
labels and does not state a resolution rate (the gate's header says a stride cannot answer one). The
recoverer reads the bare type NAME and drops type arguments — `List<ClassMember> members` recovers
`List` — while the analyzer's own `declaredTypeName` DECLINES a generic receiver, so the 34.6 % counts
rows the pass would refuse: an upper bound in that direction too. And line order is not scope: **75.7 %**
of the named rows have more than one same-named declaration in their file, so which declaration the
receiver is cannot be decided from the file alone. And nothing type-checks the instrument: none of the
five tsconfig programs includes `validation/**` (checked against each config's `include`, and by
`tsc --listFiles`), so it runs under `tsx` with types stripped — this one was type-checked by hand in
`.tmp-probe/dartgate/tsconfig.lever3.json` (a one-file program that includes it), **which caught a real
error** — the multi-declaration field it hangs off its own return type, TS2353 — that `tsx` had been
running past on every one of the runs above.

**Two incidental findings, reported and NOT fixed here.** (1) `qualifiedTarget`'s docstring at
`real-dart-analyzer.ts:2393` lists `receiverTypeOutsideRun` as a cause string; the code no longer returns
it — a CAPITALIZED owner is SPELLED and carries the `baseBeyondRunScope` claim instead — so anyone sizing
causes from the comment looks for a string the analyzer cannot emit. (2) `receiverInFileNotSpelled`, the
branch that docstring calls "an analyzer gap rather than missing knowledge", is cold: zero rows in 31,725,
and no occurrence in the arm12/arm13 logs either.

What would firm these numbers: `--all` (the same instrument, 33,738 files), a scope-aware matcher for the
75.7 %, and the STORE read as the member index — which turns "type declared elsewhere" (31.3 %) from an
upper bound into a measured bind/unbind count.

### The residual, stated rather than argued away

Two `extension on String` in one project now publish ONE synthesized name, exactly as two
`new Comparator() {}` both publish `anonymous_Comparator` in java. Removing that would need a line- or
path-derived name, which is the artifact spelling `isIndexArtifactName` exists to reject. Measured after
the fix, same instrument:

```
dart-http    2 unnamed extensions,  0 colliding,  0 shared,  0 edges
riverpod    42 unnamed extensions,  0 colliding, 14 shared,  4 edges
proxicall    1 unnamed extension,   0 colliding,  0 shared,  0 edges
```

The 41 → 42 is the fix's own footprint and not corpus drift: an unnamed extension whose `on` type is
not an identifier (`extension on AnyNotifier<Object?, Object?>`) used to publish NO symbol at all, so
its members leaked into whatever scope enclosed it; it now publishes the bare `unnamed_extension` and
owns them — java's `anonymous_class` fallback, for java's reason.

---

## 2026-10-09 — three measurements that change how this lane's numbers must be read

### 1. The seven "fixture regressions" were STALE EXPECTATIONS, and the analyzer was never dirty

`npx tsx script/m14/run-fixtures.ts --lang dart` read `{"dart":{"pass":21,"fail":7}}` with
`FIXTURE REGRESSION dart: 0 -> 7 failures`. All seven failures were rows whose target spelled a
binding `<callable>#<binding>`. The analyzer does not spell it that way any more, and it is right:
`BINDING_SEP` (`src/ast/types.ts`) is **U+0000**, changed from `#` by commit `c95c8485f` because `#`
is a real key character in nine other lanes (a CSS id selector, a markdown label, an HCL address), so
`verifyBindingClaim` had to reject every binding claim on any run that published one. This analyzer
spells `${callSource}${BINDING_SEP}${leaf}` (its `calls` and `uses` binding arms).

So the FIXTURES were corrected, not the analyzer — 28 rows across 7 expectation files (25
`expectRelationships`/`expectRelationshipCount` + 3 `forbidRelationships`). The three forbids matter
most: a forbid written with `#` can no longer catch the dedup break it exists for, so the separator
change had silently made them **inert**. Each file gains `correction_2026_10_09` naming the commit,
the reason and the numbers. After: `{"dart":{"pass":28,"fail":0}}`.

Also measured, because the brief asserted the opposite: `git status --short
src/ast/real-dart-analyzer.ts` is EMPTY and `.tmp-probe/recovered-dirty-1820/` contains no dart
analyzer. There was no unowned analyzer edit to adjudicate.

### 2. All eight regex literals are gone, and the replacement is proven output-identical

This lane carried 8 of the fleet no-regex gate's 12 usages — the largest single share. Three distinct
patterns, three character-wise replacements:

| regex | sites | replacement |
|---|---|---|
| `/^[A-Za-z_$][A-Za-z0-9_$]*$/` | 4 | `isPlainIdentifier` (char-code walk, same class, sibling of the existing `isDottedIdentifier`) |
| `/\?+$/` | 4 | `stripNullableSuffix` (backward walk, end-anchored, all of them) |
| `/^[A-Z]/` | 1 | `isCapitalized` — ALREADY in this file |

Verification, four instruments: `npx tsx script/m12/verify-regex-census.ts` reports the 8 entries
absent from the worktree; `bash script/m14/no-regex-gate.sh` lists only `real-yaml-analyzer.ts`'s 4
once its census artifact is regenerated (the artifact describes HEAD blobs, so it reads STALE for this
lane's 8 between the fix and the regeneration — that is the verifier working, not a dart regex);
`run-fixtures.ts --lang dart` stays **30/0, MEASURED 2026-10-11** and that is the lane's current regression bar:
**neither 22 nor 28 is the live count.** 22 was true when this paragraph was written (`bun run
script/m14/run-fixtures.ts --lang dart  ->  summary: {"dart":{"pass":22,"fail":0}}`, the figure the
handoff carries); 28 was true between the const-pattern fixture landing and this pass; the harness
now runs **30** — 28 flat `.expectation.json` cases plus 2 in `local-read/` (a subdirectory is a
multi-file project, not a case), prints `PASS` 30 times and `summary: {"dart":{"pass":30,"fail":0}}`.
**A pinned count in a document is a claim about a moment**, and every number in this file that says
"NN fixtures" is a reading of that moment; and
`BB_DART_DIFF_REV=ab6dab8e9 BB_DART_DIFF_N=300 npx tsx validation/m14/fixtures/dart/regex-fix-differential.ts`
reports **IDENTICAL 300, DIFFERENT 0, FAILED 0** comparing the FULL output of both revisions (every
symbol and every relationship, metadata included). Counts would not have been enough: "nearly the
same" is a behaviour change.

### 3. The production path was degraded by unguarded dart-only debug writes — and it undercounted this lane 102.7×

**SUPERSEDED, and the supersession is the point of this paragraph.** The finding below was real and
the numbers in it were real, and they are NO LONGER the lane's numbers: the pool worker's owner fixed
the writes (commit `97cb8a581`) and the environment that produced them now reports `parse failures: 0
degraded (regex fallback): 0` with the full denominator. The env var this section recommends is no
longer needed, and every dart figure in this document's history measured through the degraded path
should be re-taken. Kept because the *shape* of the failure — an environment difference that silently
substitutes a different extractor, and a denominator 100× too small — is the reusable lesson.

`src/ast/pool-worker.ts` wrote a dart-only debug line with `fs.appendFileSync` and no `try/catch`
(unlike the parse-errors write a few lines above it). Where the bb data dir is not writable, the write
threw EROFS *after a successful parse*, the worker's catch fell into `extractFallback`, and every dart
file degraded to a regex extractor's handful of rows. The gate said so in a line that is easy to miss:

```
parse failures: 0   degraded (regex fallback): 60
```

Controlled A/B, **the same 60 files and the same stride**, changing only `BB_DATA_DIR`:

| arm | TOTAL edges | ambiguous | unresolved | verdict line |
|---|---|---|---|---|
| degraded path (data dir read-only) | **79** | 12 | 0 | FAIL — 12 ambiguous + 0 unresolved of 79 |
| full path (`BB_DATA_DIR` writable) | **8,112** | 530 | 2,273 | FAIL — 530 ambiguous + 2,273 unresolved of 8,112 |

102.7× the denominator from the environment alone. Re-measured after the fix, with NO env var:

```
npx tsx script/m14/incoming-gate.ts dart dart 60
  parse failures: 0   degraded (regex fallback): 0
  TOTAL 8112 … VERDICT: FAIL — 530 ambiguous + 2273 unresolved of 8112 edges
```

Every earlier `12 ambiguous + 0 unresolved of 79` statement about this lane measures the fallback
extractor and not this analyzer. The corrected incoming figures are **530 ambiguous and 2,273
unresolved of 8,112 edges**, and the column work starts from those.


## 2026-10-10 — the spelling the census was written to price, ADOPTED; and the before-table it lands against

### The canonical PER-FILE table, corrected — arm8 (`incoming-dart-arm8-perfile.log`)

The whole-corpus per-file run, taken after the `contains` ruling went live and after bucket 3 split
the claims. It is the table the spelling change below is measured against, and one row of it is the
reason the ruling mattered:

Both per-file tables in this chapter — before and after — print the full FOURTEEN-column set the
gate writes. Four of them (`ext?`, `bind?`, `bindFAIL`, `causeFAIL`) were dropped from the first
transcription of `incoming-dart-arm8-perfile.log`; they are restored here from that same log, so the
before-table carries no column the after-table has to invent:

```
type          edges    resolved  collRes  amb(decl)  amb(kind)  unresolved  extOK   ext?    extFAIL  bindOK   bind?   bindFAIL  causeOK  causeFAIL
calls         662188   266158    0        330527     176899     59531       0       0       0        5972     0       0         0        0
uses          1337664  248758    0        478210     267080     54118       0       0       0        556564   12      0         0        0
contains      700388   700388    97797    0          0          0           0       0       0        0        0       0         0        0
imports       105308   81965     0        0          0          2854        20474   15      0        0        0       0         0        0
references    73561    29380     0        44181      18002      0           0       0       0        0        0       0         0        0
exports       2030     1887      0        0          0          89          50      4       0        0        0       0         0        0
extends       38185    15395     0        13957      7982       8832        0       0       0        0        0       0         0        0
implements    12404    4682      0        6980       3467       736         0       0       0        0        0       0         0        0
overrides     316123   275068    0        9291       672        2771        1386    0       128      0        0       0         27479    0
instantiates  155428   61018     0        52717      24425      41693       0       0       0        0        0       0         0        0
TOTAL         3403279  1684699   97797    935863     498527     170624      21910   19      128      562536   12      0         27479    0
```

STATUS OF THE AFTER-TABLE: it is LANDED. **arm9** (`incoming-dart-arm9-spelled.log`, from a
worktree frozen at `ab900b82c`) read the same 33,738-file population with 0 parse failures and the
same 2 degraded fallbacks, and the oracle re-run chained behind it writes
`cause-claim-oracle-arm9.log`. `### The AFTER-table — arm9` below is the after state with a delta
table that reconciles every column that moved; the table above is the BEFORE state, and it is the
table arm9 was measured against.

**`contains` reads 700,388 resolved / 97,797 collision-flagged / ZERO ambiguous**, where arm7 (which
predated the ruling) read 602,591 / 97,797. The 97,797 did not disappear — they moved into the
`collRes` column and the outcome became `resolved`, which is what production's
`resolveContainsTargetStmt` does with them (file-first, `LIMIT 1`): the tie-break is DISCLOSED rather
than charged as a gap, and the indexer's own measurement of such picks is printed beside the column
(37,318 of 49,729 wrong). Nothing else in the table should be quoted against arm5 — that run was
index-assisted, and its `references` (485,073 edges) comes from an expression pass that the
no-index population gates down to 73,561 here. TWO POPULATIONS, one number each.

### The receiver-type spelling — the price, the decision, and what it supersedes

`qualifiedTarget` declined every bare member whose receiver type the run could not see, keeping the
leaf even when it held the type's NAME. The census (below) priced the alternative against the gate's
own key space, per row, over the whole dart population — 33,738 files admitted across the
population's 7 names, 5 of which carried rows, and 276,383 priced rows in total:

```
                        priced     amb -> RESOLVED   resolved -> unresolved   amb -> unresolved   amb -> amb
calls                   126,295        +45,861              -3,892                 27,230          24,821
uses                    150,088        +63,585              -3,563                 28,743          17,066
TOTAL                   276,383       +109,446              -7,455                 55,973          41,887
```

The losses are the point as much as the wins: those 7,455 rows resolved today only because the bare
LEAF happened to be unique in the project, and the more specific target refuses the coincidence. The
55,973 that resolve neither way carry `baseBeyondRunScope: <Type>` — the declared cause built for
exactly this situation, read by the gate ONLY where the target names nothing, so a spelling can never
buy a resolution with an exemption. 41,887 stay ambiguous even spelled (two files declaring the same
owner AND member name), and that residue is the honest floor of this lever.

ADOPTED 2026-10-10 (`ab900b82c`). The implementation is one branch plus the metadata ternary fix the
fixture dump caught: three emission sites wrote `q.target ? {qualifier: ...} : {...receiverCut(q)}`,
so the moment the spelling made `q.target` non-null the claim stopped being attached, and a `uses`
read of `args.first` came out as `List.first` with NO marker — a spelling whose non-resolution the
gate would have charged to the lane. `receiverCut` now returns the claim for a spelled row and `{}`
otherwise, and it is appended in BOTH arms of all three.

TWO PINNED CONVENTIONS ARE SUPERSEDED, recorded in the fixtures rather than decided silently:

- **DT-A's "an unknown cross-file `X.y()` stays a leaf call"** (`dart/member-value-reads`) — `X.y`
  is now spelled, and the old leaf shape is a `forbidRelationships` row so the convention cannot
  come back quietly;
- **R7's suppression** of `RemoteFailure.unknown(...)` (`dart/unknown-endpoint-r7`) — the row was
  dropped because the LEAF `unknown` is a placeholder no declaration answers; naming the OWNER makes
  it publishable, so the row returns as `RemoteFailure.unknown` with its claim. R7's two REJECTED
  alternatives stay rejected and still forbidden (`load calls RemoteFailure`, and the `instantiates`
  promotion), and the bare `unknown` endpoint stays forbidden: the change names the constructor,
  never the type alone.

A third effect the fixtures found and the prose would have missed: an UN-DEDUP. A spelled read no
longer collides on (source, type, target) with an untyped read of the same leaf, so
`uses useAll -> A.count` and `uses run -> List.length` now survive beside their bare twins — and in
`payload-and-complexity` the same method reads `length` on a receiver it cannot type (bare, cut
cause) AND on one it knows to be `List` (spelled, claim). The first version of that fixture FORBADE
the bare twin; the runner refused it, which is how the second receiver was found.

FOUR MUTANTS, each fired in the frozen worktree and each caught by a different pin: revert the
spelling (the updated fixtures plus the superseded-leaf forbids); spell lowercase heads too (the
`receiverTypeUnknown` boundary rows); spell WITHOUT the claim (the forbid that matches a spelled row
whose claim is null); spread it to the `receiverMemberOutsideRun` branch (case A's pin and three
other fixtures). Suite 29/29 with the new `dart/receiver-spelling` fixture, `tsc --noEmit` clean.
arm9 (`incoming-dart-arm9-spelled.log`) is the corpus measurement of this commit, taken from a
worktree frozen at it, for comparison against the arm8 table above.

### The AFTER-table — arm9 (`incoming-dart-arm9-spelled.log`), and every column that moved

The same gate, the same 33,738 admitted files, the same per-project resolution scope, from a
worktree frozen at the spelling commit `ab900b82c`: 0 parse failures, 2 degraded fallbacks — the same
two files arm8 fell back on. Nothing else could have moved a cell: between arm8's run (15:01) and
this worktree, `ab900b82c` is the ONLY commit to touch the analyzer (the file's log jumps from
`0b6619c30`, 2026-10-09, to it), and the gate and its rule file have no commit after 14:25. Every
delta below is the spelling and nothing else:

```
type          edges    resolved  collRes  amb(decl)  amb(kind)  unresolved  extOK   ext?    extFAIL  bindOK   bind?   bindFAIL  causeOK  causeFAIL
calls         673025   311841    0        259567     118062     45042       0       0       0        5972     0       0         50603    0
uses          1358346  314453    0        395227     203938     41531       0       0       0        556564   12      0         50554    3
contains      700388   700388    97797    0          0          0           0       0       0        0        0       0         0        0
imports       105308   81965     0        0          0          2854        20474   15      0        0        0       0         0        0
references    73561    29380     0        44181      18002      0           0       0       0        0        0       0         0        0
exports       2030     1887      0        0          0          89          50      4       0        0        0       0         0        0
extends       38185    15395     0        13957      7982       8832        0       0       0        0        0       0         0        0
implements    12404    4682      0        6980       3467       736         0       0       0        0        0       0         0        0
overrides     316123   275068    0        9291       672        2771        1386    0       128      0        0       0         27479    0
instantiates  155428   61018     0        52717      24425      41693       0       0       0        0        0       0         0        0
TOTAL         3434798  1796077   97797    781920     376548     143548      21910   19      128      562536   12      0         128636   3
```

The verdict line, the same table read as one sentence:

```
arm8  VERDICT: FAIL — 935863 ambiguous + 170624 unresolved of 3403279 edges, resolved against the
      file's OWN PROJECT (production's scope), and 128 external claim(s) REFUTED by the project;
      19 external claim(s) unverifiable (21910 verified + 19 unverifiable external)
      (the same edges under the pooled corpus key space: 1011202 ambiguous + 102199 unresolved)

arm9  VERDICT: FAIL — 781920 ambiguous + 143548 unresolved of 3434798 edges, resolved against the
      file's OWN PROJECT (production's scope), and 128 external claim(s) REFUTED by the project,
      and 3 declared cause(s) REFUTED — the stated base is not the edge's own owner, or the edge
      also claims to be outside the population; 19 external claim(s) unverifiable
      (21910 verified + 19 unverifiable external)
      (the same edges under the pooled corpus key space: 846296 ambiguous + 86876 unresolved)
```

Every column, arm8 → arm9, with the rows each delta moved in:

```
column        arm8          arm9          Δ             moved in
edges         3403279       3434798       +31519        calls +10837 · uses +20682
resolved      1684699       1796077       +111378       calls +45683 · uses +65695
collRes       97797         97797         0             —
amb(decl)     935863        781920        −153943       calls −70960 · uses −82983
amb(kind)     498527        376548        −121979       calls −58837 · uses −63142
unresolved    170624        143548        −27076        calls −14489 · uses −12587
extOK         21910         21910         0             —
ext?          19            19            0             —
extFAIL       128           128           0             —
bindOK        562536        562536        0             —
bind?         12            12            0             —
bindFAIL      0             0             0             —
causeOK       27479         128636        +101157       calls +50603 · uses +50554
causeFAIL     0             3             +3            uses +3 — the three rows named below
                                                            (fixed in `335997f6c`; arm10 reads 0)
```

**EIGHT OF THE TEN ROWS DID NOT MOVE**, and not approximately: `contains`, `imports`, `references`,
`exports`, `extends`, `implements`, `overrides` and `instantiates` are byte-identical in all
fourteen columns. The whole corpus delta is `calls` and `uses`, and it balances column by column:

```
calls   +45683 resolved   +50603 causeOK                  − 70960 amb(decl) − 14489 unresolved  = +10837 edges
uses    +65695 resolved   +50554 causeOK   +3 causeFAIL   − 82983 amb(decl) − 12587 unresolved  = +20682 edges
TOTAL  +111378            +101157         +3            −153943          − 27076              = +31519 edges
```

**Against the census's price: three flows landed, and one was unpriceable by construction.** The
census priced the two cut populations — calls 126,295 rows (which is exactly the
`receiverCause+receiverType` set arm8's marker table prints, to the row) and uses 150,088 — and it
predicted +109,446 amb→resolved, −7,455 resolved→unresolved, 55,973 amb→unresolved and 41,887 stays
ambiguous. Measured against that:

- **resolved: +111,378 net against +101,991 priced (calls 41,969 → 45,683; uses 60,022 → 65,695).**
  The excess sits in the flow the census could not price for a structural reason: it prices ROWS,
  and the un-dedup produces NEW ROWS — a spelled read surviving beside its bare twin
  (`uses useAll -> A.count` next to `uses useAll -> count`). The commit's own fixture work found the
  effect; this run is its first whole-corpus count.
- **unresolved: −27,076, where the census expected the column to GROW** (7,455 refused
  leaf-coincidence resolutions plus 55,973 rows leaving ambiguity without resolving). The rows are
  right and the column is wrong: a row the spelled target cannot answer and the bare leaf answered
  only by coincidence is not `unresolved` any more — it is STATED, in the column below. The gate
  reads the claim ONLY where the target names nothing, so none of these rows was bought a
  resolution; the loss became a disclosed bucket-3 row instead of an anonymous gap.
- **causeOK: +101,157 (calls +50,603 · uses +50,554), against the 55,973 the census named.** The
  census counted the rows that would leave ambiguity without resolving; the realized column is
  larger because rows that were ALREADY unresolved, rows resolved only by the leaf's coincidence,
  and the un-dedup's new rows declare the same cause and land in the same column. The gate's marker
  table shows the population set by set: the pair arm8 read as `receiverCause+receiverType` is gone,
  and arm9 reads it as `baseBeyondRunScope+qualifier` — calls **59,393 resolved · 25,565 still
  ambiguous · 50,603 stated** (plus the `isLocalRead` variant 411/61/601) — and uses as
  `baseBeyondRunScope+isMemberRead+qualifier` **86,017 · 18,001 · 49,194** plus the
  `isConstantPattern` variant **6,718 · 726 · 1,363**. The still-ambiguous residue, **44,292**, is
  the floor the census put at 41,887: two files declaring the same owner AND member name, where no
  spelling decides.
- **edges: +31,519 (calls +10,837 · uses +20,682), priced by nothing** — the un-dedup's new rows.
- **amb(kind) −121,979** is a subset column and moves with `amb(decl)`; it is not a second fact.

**causeFAIL 0 → 3 — a refuted declared cause is counted against the lane, so the three rows are
named.** All three are `uses` reads the const-pattern emission site spelled:

```
dart-sdk/pkg/front_end/parser_testcases/patterns/const_patterns.dart:107
    uses test -> GenericClass<int>.new   cause=GenericClass<int>   (`case GenericClass<int>.new:`)
dart-sdk/pkg/front_end/testcases/patterns/const_patterns.dart:113
    uses test -> GenericClass<int>.new   cause=GenericClass<int>   (`case const (GenericClass<int>.new):`)
dart-sdk/tests/language/patterns/invalid_const_pattern_test.dart:543
    uses test -> GenericClass<int>.new   cause=GenericClass<int>   (`case GenericClass<int>.new:`)
```

Property 3 of the claim contract says the stated base must be an identifier-SHAPED name that IS the
target's own owner; `GenericClass<int>` is neither — it is a type name with its arguments attached.
The ordinary member-read sites spell the receiver's declared type NAME; the const-pattern site
spells the head as the source wrote it. The claim is also false in the way the oracle exists to
catch: all three files declare `class GenericClass<T>` themselves, so the type was in the run's
hand. The repair is to strip the arguments (a balanced `<…>`) before the visibility test and the
claim, which turns the three rows into spelled-but-unclaimed `GenericClass.new` reads — and, the
name being visible in these files, into three resolutions. Half of that prediction survives
measurement and half does not, and the half that does is why the fix has two parts; the next
section is the repair, with the shapes measured pre-fix and post-fix.

### The three REFUTED rows are FIXED — the head normalized, and `.new` sent to the constructor arm

(`335997f6c`, analyzer + fixture `dart/const-pattern-constructor-head`; five mutants fired in a
frozen worktree at `ab900b82c` with the change copied in, which is also arm10's baseline, so the
whole-corpus delta is this change and nothing else.)

**The predicted repair is not sufficient on its own.** With `typeNameWithoutArguments` in place and
nothing else, the row reads:

```
uses test -> new   { isMemberRead, isConstantPattern, receiverCause: "receiverMemberOutsideRun" }
```

The refuted claim is gone (the gate's `causeFAIL` reads 0), and the target is a bare leaf `new` — a
name no project declares and no source wrote. That is the branch's fallback for "a type I can see
that does not declare the member", and it exists because the member table spells an unnamed
constructor `constructor`: `new` is never a declared member name, so the fallback cannot find it.
The result trades a REFUTED CLAIM for a FALSE EDGE, which is the worse of the two, and it is the
only reason the fix is two parts instead of one.

**So `.new` takes the arm a named constructor already takes.** `case Foo.named:` publishes
`instantiates -> Foo` (DT-A) because a named constructor is still a construction; `.new` is the
unnamed constructor's own spelling, which this lane already states in `isRealConstructor`
(`lead === "new" || lead === owner`, because a member may not be named after its class). The new
rows carry `isConstructorReference`, deliberately NOT `isNamedConstructor` — `.new` is the UNNAMED
constructor and m60's flag census counts named ones.

The consistency argument is inside the three files. `case const GenericClass<int>.new():` — the
INVOCATION form, one bracket away — already published `instantiates -> GenericClass` through the
calls pass, so pre-fix the SAME constructor published its class when invoked and a bogus member leaf
when torn off. Post-fix the spellings agree, and the corpus collapses them: the dedup key is
`(type, source, target, confidence)`, so the tear-off's `instantiates test -> GenericClass` IS the
invocation's row. That is why this fix is a SUBTRACTION on the whole-corpus table — `uses` −3 and
`causeFAIL` −3, nothing added — rather than the three resolutions predicted above: the resolution
already existed, and the tear-off's contribution was the row the dedup was already discarding.

**The shapes, measured pre-fix → post-fix** (each `.new` pattern in the fixture sits in a function
with no other construction of that type, so no dedup can hide its row):

```
case Holder<int>.new:                    uses -> Holder<int>.new                claim Holder<int>
                                         -> instantiates -> Holder   isConstructorReference
case Holder<Map<String, int>>.new:       uses -> Holder<Map<String, int>>.new   claim ...
                                         -> instantiates -> Holder
case Holder<List<Map<String, int>>>.new: uses -> Holder<List<Map<String, int>>>.new
                                         -> instantiates -> Holder
case Plain.new:                          uses -> new   receiverMemberOutsideRun
                                         -> instantiates -> Plain
case prefix.Holder<int>.new:             uses -> Holder<int>.new
                                         -> instantiates -> Holder
case ExternalGeneric<int>.new:           uses -> ExternalGeneric<int>.new       claim ...
                                         -> instantiates -> ExternalGeneric   NO claim
case Foo.named:                          instantiates -> Foo   isNamedConstructor      (unchanged)
case box.value:                          uses -> value  receiverTypeUnknown, no claim (unchanged)
```

**The normalization's reach is smaller than the defect report implied, and that is measured too.**
`typeNameWithoutArguments` sits before the visibility test, the `namedCtors` lookup, `qualifiedTarget`
and the claim, exactly as the work item asked — but `Holder<int>.value` and `Holder<int>.named` never
reach the branch at all: those spellings parse to shapes with no `qualified` node under a
`constant_pattern`, in BOTH the pre- and post-fix analyzer (probed in both worktrees, silence either
way). `.new` is the only spelling in the population that arrives with arguments attached — a text
scan finds 12 such lines in 3 dart-sdk files and none elsewhere. The helper is load-bearing there
regardless: without it the `.new` arm targets the raw head (`Holder<Map<String, int>>`), and a
stripper that cut at the first `>` or the last `<` would publish `Holder<Map<String, int`. Both are
forbidden in the fixture.

**The fixture, and five mutants that each die on a different pin.** `dart/const-pattern-constructor-head`
(30/30 dart fixtures, was 29/29) pins the six shapes above plus the two unchanged controls, forbids
the refuted targets and claims, the fabricated `new`, and the two garbage heads a broken stripper
produces. The mutants, all fired in the frozen worktree with the other 29 fixtures green every time:
revert the fix (the six `instantiates` pins and five forbids); normalize the head but leave `.new` on
the member-read arm (the forbid on `uses -> new`); arm `.new` without normalizing (the three forbids
on `instantiates -> Holder<int>`, `Holder<Map<String, int>>`, `Holder<List<Map<String, int>>>`); cut
the stripper at the LAST `<` (the two nested pins and their forbids); flag the `.new` rows
`isNamedConstructor` (the `meta.isConstructorReference` pins). `tsc --noEmit` clean.

**The whole-corpus arm10 run, and it is a pure SUBTRACTION to the row** (`/tmp/dartgate/incoming-dart-arm10.log`,
2026-10-11 11:16–12:43, the arm10 worktree at `ab900b82c` + this change, `incoming-gate.ts dart dart
0` over the whole 33,738-file population, `EXIT=1`):

```
type          edges    resolved  collRes  amb(decl)  amb(kind)  unresolved  extOK   ext?    extFAIL  bindOK   bind?   bindFAIL  causeOK  causeFAIL
calls         673025   311841    0        259567     118062     45042       0       0       0        5972     0       0         50603    0
uses          1358343  314453    0        395227     203938     41531       0       0       0        556564   12      0         50554    0
contains      700388   700388    97797    0          0          0           0       0       0        0        0       0         0        0
imports       105308   81965     0        0          0          2854        20474   15      0        0        0       0         0        0
references    73561    29380     0        44181      18002      0           0       0       0        0        0       0         0        0
exports       2030     1887      0        0          0          89          50      4       0        0        0       0         0        0
extends       38185    15395     0        13957      7982       8832        0       0       0        0        0       0         0        0
implements    12404    4682      0        6980       3467       736         0       0       0        0        0       0         0        0
overrides     316123   275068    0        9291       672        2771        1386    0       128      0        0       0         27479    0
instantiates  155428   61018     0        52717      24425      41693       0       0       0        0        0       0         0        0
---------------------------------------------------------------------------------------------
TOTAL         3434795  1796077   97797    781920     376548     143548      21910   19      128      562536   12      0         128636   0
```

Against arm9's after-table, four cells move and they are all the same three rows: `uses` edges
1,358,346 → 1,358,343, `uses` causeFAIL 3 → 0, TOTAL edges 3,434,798 → 3,434,795, TOTAL causeFAIL
3 → 0. `resolved`, `collRes`, `amb(decl)`, `amb(kind)`, `unresolved`, `extOK`, `ext?`, `extFAIL`,
`bindOK`, `bind?`, `bindFAIL` and `causeOK` are unchanged to the row in every one of the ten type
rows — `causeOK` included, and that is the correction the subtraction makes to the prediction:
the three rows were REFUTED, not stated, so the fix does not move a single stated cause. The
gate's own list of refuted claims no longer contains the string `GenericClass` anywhere in a 3.4M
edge log, and the verdict's cause clause is gone with it:

```
arm9  VERDICT: FAIL — … 128 external claim(s) REFUTED by the project, and 3 declared cause(s)
      REFUTED — the stated base is not the edge's own owner, or the edge also claims to be outside
      the population; 19 external claim(s) unverifiable

arm10 VERDICT: FAIL — 781920 ambiguous + 143548 unresolved of 3434795 edges … and 128 external
      claim(s) REFUTED by the project; 19 external claim(s) unverifiable
```

The verdict is still FAIL, and the remaining clause is NOT this fix's. **SUPERSEDED THE SAME DAY, and
left standing only because it was true from 12:43 to 15:23:** the 128 `overrides` rows
(`Object.length`, `Object.operator []`, …) are the fabricated `Object.<member>` rows the CORRECTION at
§"MEASURED — whole corpus, PER-FILE" diagnoses, and `e0b2456f4` closes them — arm11's verdict carries
no REFUTED clause at all (§"2026-10-11 — the fabricated `Object.<member>` rows CLOSED", at the end of
this document). The ambiguity/unresolved halves are still the lane's roadmap. What the fix bought is that the
`causeFAIL` column — the one column whose contract says it MUST be 0 — reads 0, and the bucket-3
population is now stated causes only: **128,636 `causeOK`, 0 refuted**.

**And the second net was re-run chained behind this gate, where it confirms the subtraction from its
own side** (`cause-claim-oracle-arm10.log`, 12:43–13:13, same worktree, `ORACLE_EXIT=0`):

```
repo               files admitted   claims   REFUTED     (b) import   (c) index   (d) nowhere
pb-reference                    0        0          –            –           –             –
nvim-treesitter                 5        0          –            –           –             –
dart-http                     333      2587          0          190         779          1618
riverpod                     1295     10288          0          252        7147          2889
proxicall                    2350    280551          0       233908       20101         26542
flutter-packages             4028     98422          0        22651       37002         38769
dart-sdk                    25727    190106        123        32900      151671          5412
TOTAL                             581954        123       289901      216700         75230
```

Against the arm9 run of the same instrument: TOTAL 581,957 → **581,954** (−3), dart-sdk claims
190,109 → **190,106** (−3), dart-sdk (d) 5,415 → **5,412** (−3) — and `REFUTED` 123 → **123**,
unmoved, in dart-sdk and everywhere else. Every other cell in the table is byte-identical. That is
the arithmetic the section above predicted, measured: the three rows leave the oracle's population
by class (d) — the class of bases no name can check — and never touch its refuted book, which is
exactly why they could only ever be caught by the gate's identifier-shape check.

### Bucket 3 gets its fourth property — an independent oracle, and what it says

`CAUSE_CLAIM_KEY`'s contract requires four properties; three were arbiter-checked and the fourth —
a SECOND IMPLEMENTATION agreeing the base really is beyond the run's reach — was not implemented, so
`causeOK` was a reported count rather than a verified one. `cause-claim-oracle.ts` is that
implementation and shares nothing with the analyzer: comments and string literals are blanked from
the source text, declarations are read from what remains, and an import's target is resolved
textually against the importing file's directory. Its verdict is the falsifiable half — **the base
must not be declared in the emitting file** (the file's own declarations were in the run's hands) —
and it passes: **dart-http, 246 claims, 0 refuted**. The rest is decomposed instead of judged, which
is where its roadmap value is:

```
(b) named by an import of the emitting file   closable with NO index — the analyzer reads files, it
                                              just does not read the one it imports
(c) declared elsewhere, not imported          the index class
(d) declared nowhere in the project           outside the population, where an index-assisted run
                                              states `isExternalBase`
dart-http: (b) 37 · (c) 30 · (d) 179 of 246
```

THE ORACLE EARNED ITS KEEP BEFORE READING A CORPUS FILE: its control refused to start the walk
because `extension on String` was being read as a declaration of a type named `on`. A control that
only asserts the happy path would have let that through. Its full-population run is chained behind
arm9 (`cause-claim-oracle-arm9.log`).

**AND ITS (b) CLASS NAMES THE CHEAPEST REMAINING INDEX-FREE LEVER, which is a new finding rather
than a category.** 37 of dart-http's 246 claims (15 %) name a base the emitting file IMPORTS: the
analyzer already reads files from disk for its pubspec facts, so resolving ONE hop — publishing the
imported file's declarations — would close those rows with no project index at all, and the class is
measurable per project (`(b)`'s share of the claims column) before anything is built. Itis not built here: every candidate change of this size gets its price measured first, and the price for
this one is the oracle's own (b) column over the whole population, which the arm9-chained run
produces. It has: (b) is 289,901 of 581,957 on the after state — the 297,580 spelled rows land
mostly in (c) and (d), and proxicall's class moved only 225,854 → 233,908 — so the concentration
above is a fact about the overrides population, not about the import hop's reach.

**THE PRICE CAME IN AT 238,667 ROWS, AND ITS CONCENTRATION IS THE POINT.** Class (b) is 84 % of the
claim population (below), and 94 % of (b) is ONE type: sampled and printed, 225,399 of proxicall's
225,854 class-(b) claims name `AppLocalizations`, declared in the generated `lib/l10n/…` file that
the emitting file imports relatively — `AppLogger` is 2,165 and `ApiClient` 219 next (a re-run of the
same classifier on the post-spelling checkout finds 640 distinct names behind the class). So (b)'s
size is a fact about what these codebases IMPORT, not about how hard
the lookup is: one generated localization file sits behind a fifth of the entire claim population.
The class is worth having because it says where an import hop buys the most, file by file — not
because 84 % of the claims are closeable by any single change.

### The oracle's full-population verdict: 284,377 claims, THREE refuted

(`cause-claim-oracle.log`, 2026-10-10 15:47–16:23, the analyzer as it stood before the receiver-type
spelling landed. The chained re-run at `ab900b82c` writes `cause-claim-oracle-arm9.log`, because the
spelling sets the target on rows that were bare and therefore moves this population.)

```
repo               files admitted   claims   REFUTED     (b) import   (c) index   (d) nowhere
pb-reference                    0        0          –            –           –             –
   (its 2 tracked .dart paths are absent from the working tree — counted, named, not dropped)
nvim-treesitter                 5        0          –            –           –             –
dart-http                     333      246          0           37          30           179
riverpod                     1295     6570          0            7        4993          1570
proxicall                    2350   229636          0       225854         865          2917
flutter-packages             4028    17445          0         6145        5754          5546
dart-sdk                    25727    30480          3         6624       23275           578
TOTAL                             284377          3       238667       34917         10790
parse failures 0 · degraded files 2
```

**The falsifiable half is not clean, and the three rows are named rather than netted off:**

```
dart-sdk/pkg/front_end/lib/src/base/scope.dart:72
    AbstractTypeParameterScope.getTypeParameter claims base `AbstractTypeParameterScope`, declared here
dart-sdk/pkg/front_end/lib/src/kernel/expression_generator.dart:7623
    Selector.withReceiver claims base `Selector`, declared here
dart-sdk/pkg/front_end/lib/src/type_inference/collection_encoding.dart:1387
    MapLiteralBuilder.translate claims base `MapLiteralBuilder`, declared here
```

A refutation means the CLAIM IS FALSE — the emitting file declares the base, so the run had it in
hand. Three explanations were possible and two are killed by measurement, not by argument:

- **Not a degraded parse.** All three files parse FULL (`fallback: null`,
  `analysisVersion 4.0.0-m12.11-family-contract`, complexity 276 / 3116 / 1088), so the analyzer read
  the whole file and still did not publish the class;
- **not an oracle false positive** — the declarations are real source: `scope.dart:53
  abstract class AbstractTypeParameterScope(final LookupScope _parent)`,
  `expression_generator.dart:7495 abstract class Selector(`, `collection_encoding.dart:45
  abstract class MapLiteralBuilder._(`.

### The oracle re-run at the spelling — 581,957 claims, and the hole's FALSE-CLAIM exposure

(`cause-claim-oracle-arm9.log`, 2026-10-10 20:08–21:16, chained behind arm9 in the same shell, the
analyzer at `ab900b82c`; same instrument, same admission, same classifier. The population grew
because the cause the spelling attaches travels on EVERY spelled receiver row — the oracle counts
the marker, not the gate's bucket — and it now counts 297,580 rows the pre-run never saw:

```
repo               files admitted   claims   REFUTED     (b) import   (c) index   (d) nowhere
pb-reference                    0        0          –            –           –             –
   (its 2 tracked .dart paths are absent from the working tree — counted, named, not dropped)
nvim-treesitter                 5        0          –            –           –             –
dart-http                     333      2587          0          190          779          1618
riverpod                     1295     10288          0          252         7147          2889
proxicall                    2350    280551          0       233908        20101         26542
flutter-packages             4028     98422          0        22651        37002         38769
dart-sdk                    25727    190109        123        32900       151671          5415
TOTAL                             581957        123       289901       216700         75233
parse failures 0 · degraded files 2
```

**The growth cross-checks the gate to the row, which is what two implementations are for:**
581,957 − 284,377 = **+297,580**, and the gate's two claimed marker sets sum to exactly that — calls
`baseBeyondRunScope+qualifier` 135,561 + uses 162,019. The same 297,580 rows exist in both
instruments' books; the gate STATES the 101,157 whose target names nothing and reads the rest as
ordinary resolutions and ambiguity, and the oracle counts all of them, because the marker IS the
claim. Nothing was removed, either: the pre-run's 284,377 (the overrides population) is still
inside the total, unchanged.

**The falsifiable half is no longer clean, and the 120 new rows are the grammar hole's false-claim
exposure.** dart-sdk's REFUTED went 3 → **123**; every other repo reads 0 in both runs. The run's
own examples name the shape — a member read claiming the base its OWN FILE declares:

```
dart-sdk/pkg/analysis_server/lib/src/lsp/handlers/custom/migration/migration_schedule.dart:143
    MigrationSchedule._ claims base `MigrationSchedule`, declared in this file
    (the file declares it as `class MigrationSchedule._(` … with concise-constructor fields)
dart-sdk/pkg/cfg/lib/ir/instructions.dart:1778
    UnaryIntOpcode.toDouble claims base `UnaryIntOpcode`, declared in this file
    (declared as `enum UnaryIntOpcode(final String token) {` — a 3.12/3.13 header)
dart-sdk/pkg/front_end/lib/src/base/identifiers.dart:225
    QualifiedName.qualifier claims base `QualifiedName`, declared in this file
    (declared as `sealed class QualifiedName(super.suffix) extends IdentifierImpl;`)
```

Same defect as the three overrides rows above, one edge type over: the header syntax is
unparseable to the shipped grammar, the declaration is not published, the receiver's type is not in
`visibleTypes`, so the spelling attaches the claim — and the claim says "beyond the run's scope"
about a type the run's own file declares. Before the spelling these rows were bare leaves and the
hole's cost was MISSING members; now it is 120 FALSE CLAIMS, counted against the lane. The 123 is
the pre-run's three (the overrides path is unchanged, so the same rows still refute) plus these
120. The watchdog's 440-file dart-sdk baseline is where they live, and the next arm's baseline
should carry the refuted count, not just the presence flag.

**And the two instruments refute DIFFERENT things — the contract working as designed.** The gate's
three `causeFAIL` rows (the `GenericClass<int>.new` const patterns named in the after-table above)
are NOT among the oracle's 123: the oracle compares the stated base against the file's declared
NAMES, and `GenericClass<int>` is not a name any file declares, so its classifier files those three
under (d). The gate refuses what the oracle cannot see — a base that is not identifier-shaped — and
the oracle refuses what the gate cannot see — a base the emitting file declares. Every false claim
THE TWO NETS CATCH is in exactly one of them: **126 = 123 + 3**, and both nets have to be empty
before this chapter can call the bucket-3 population clean.

**THE GATE'S THREE ARE NOW GONE, so the union is the oracle's 123 and nothing else** — the fix above
(`335997f6c`) deletes the rows rather than re-spelling them, which is what makes both books settle:
the gate's `causeFAIL` reads 0 on arm10, and the oracle's `dart-sdk` claim population loses the same
three rows (581,957 → **581,954** measured, its (d) class 5,415 → 5,412) without its `REFUTED` count
moving at all, because those three were never IN it — they were filed under (d), the class of claims
no name can check. The
123 that remain are one defect with one cause (the primary-constructor grammar hole below), and they
are the oracle's book alone: no `causeFAIL` in the gate, no identifier-shape refusal anywhere, just
120 false claims the hole's unparsed declarations manufacture plus the three overrides rows the
pre-run already carried.

### What the three refutations actually are: a GRAMMAR hole, measured

All three classes are declared with **dart's declaring-constructor (primary-constructor) form** —
a parameter list between the class name and the heritage clause. The bundled grammar does not know
it: `wasm/tree-sitter-dart.wasm` returns `hasError=true` with `ERROR` nodes for the declaration, so
no class node exists for any walk to publish. Minimal repro (`primary-constructor-hole.ts`):

```
OrdinaryBase  (class OrdinaryBase { … })              error nodes 0 · symbols [module, OrdinaryBase, seed, constructor, doubled, methodOwn]
PrimaryBase   (class PrimaryBase(final int seed))     error nodes 2 · symbols [module]        ← class AND members gone
```

**A shape where the loss becomes MIS-ATTRIBUTION — and the shapes where it does not, which the
first statement of this finding got wrong and the table below corrects.** With a positional list and
an `extends` clause the recovery has somewhere to put the members, and it puts them at LIBRARY
scope: in the watchdog's `class Impl(String label) extends Base`, `Impl.doubled` is published as
`{kind: property, ownerName: "", scope: ""}` and `Impl.methodOwn` as
`{kind: "function", ownerName: "", scope: ""}` — **a method republished as a top-level function**,
i.e. a name that can then falsely resolve against a real top-level declaration of the same name, and
edges inside such a class attributed to the library rather than to the class.

HOW BIG, measured over the gate's own admission rule (33,738 files):

```
dart-sdk             440 of 25727 admitted files carry the form;   889 declarations
all other six names    0 of  8011 admitted files carry the form;     0 declarations
TOTAL                440 of 33738 (1.30%), 889 declarations
```

So the hole is real, is a dart-sdk-only phenomenon (its front_end and analysis_server use the form
throughout, dart 3.10's own work on the feature), and it is reachable from no analyzer change: the
tree is mangled before the analyzer sees it. This is what the fourth property bought — three rows
out of 284,377 led to a symbol-table hole that no other instrument in the lane could see, because
every other instrument measures the analyzer's output and this one measures the SOURCE.

**AND IT BOUNDS EVERY TABLE IN THIS DOCUMENT.** dart-sdk's 440 files contribute edges whose class
scopes the grammar mis-parsed; that is inside arm7's, arm8's and arm9's dart-sdk rows, and no
analyzer fix can move it. It is a stated ceiling on the measurement, not a footnote.

**The fix is a grammar rebuild, and it is NOT AVAILABLE UPSTREAM TODAY — checked, not assumed.**
The form is *primary constructors*, accepted for **dart 3.13**
(`dart-lang/language`, `accepted/3.13/primary-constructors/feature-specification.md`; the feature
blog is dated 2026-08-20). The grammar chain advertises support "through dart 3.11", and upstream
`tree-sitter-dart`'s request to support the 3.12/3.13 forms — **issue #105, opened 2026-10-09** — was
still OPEN one day before this measurement. So a rebuild from upstream closes nothing: the corpus
snapshot contains syntax newer than any published grammar, and closing the hole means patching
`grammar.js` ourselves and rebuilding the wasm — the work upstream is already doing, in a shared
artifact this lane ships two copies of (`tree-sitter-dart.wasm` and `dart.wasm`, both the local
rebuild `tree-sitter-dart-new.wasm`; the review that measured the unmatched shapes was
`reviews/m60-grammar-unmatched-source-read.md`, which is no longer in the tree, so the
REPRODUCIBLE instrument is `script/m14/dart-grammar-probe.ts` and
`validation/m14/measurements/dart-grammar-probe-2026-10-21.json`). Revisit when
#105 merges, and re-measure then, because a grammar change moves every column of every table above.

#### The hole is SHAPE-DEPENDENT, which the first statement of it got wrong

"The class and its members are lost" is true of ONE shape. Measured over six (`dt-pc-shapes`, the
analyzer against each source, grammar errors beside it):

| shape | grammar errors | class published | members |
|---|---|---|---|
| `class P1(final int seed) { … }` | 2 | **NO** | none |
| `class P5(final int seed);` | 1 | **NO** | none |
| `class P2({required int seed, …}) { … }` | 5 | yes | params as properties — plus junk (`required@P2`, `int@P2` read as properties) |
| `class P6(int a, {String? b}) { … }` | 1 | yes | correct (`methodOwn@P6:method`) |
| `class P4(final int seed) extends B { … }` | 3 | yes | **at LIBRARY scope** (`doubled@<lib>`, `methodOwn@<lib>:function`) |
| `class P3({…}) extends B { … }` | 2 | yes | correct |

The three oracle refutations are the POSITIONAL shape (`AbstractTypeParameterScope(final LookupScope
_parent)`, `Selector(final ExpressionGeneratorHelper _helper, final Token token)`) and the POSITIONAL
ASSIGNMENT of a private name (`MapLiteralBuilder._(…)`) — the two shapes where the class is not
published at all. The named form is recovered well enough to carry its own members, which is why
`migration_runner.dart` (409 declarations below) was never refuted: its class IS published. So the
defect's statement is the table, not a sentence, and the table is what a fix has to satisfy.

#### The in-lane alternative, PRICED — and it does not pay

The grammar cannot be fixed from upstream, so the one in-lane alternative was priced rather than
assumed: blank the parameter list in the analyzer's copy of the source BEFORE parsing,
length-preserving so every offset, line and column survives. `primary-constructor-price.ts` parses
all 440 files TWICE — as they are, and as the transform would present them — so both sides are the
same files in the same run (and its control proves the copied file alone is inert: an unchanged copy
in a shadow tree reproduces the in-place inventory exactly, symbols and edges). Result:

```
409 files transformed · symbols +233 · class-owned +989 · edges +2,529 · owner-qualified sources +784
EXCLUDED: 135 declarations in 62 files use the NO-BODY form (`class X({ … });`), which the transform
          cannot repair by blanking — it would leave `class X;`
```

**The net is positive and the change is still wrong, and the per-file rows are what say so.**
`migration_runner.dart` 40 symbols → 31, `migration_summary_builder.dart` 40 → 26,
`pubspec.dart` 20 → 14: those files use the NAMED form, where the analyzer already publishes the
parameters as class-owned properties, and blanking the list DELETES them — while
`mocks.dart` 59 → 67 and `ast_scopes.dart` 17 → 19 gain. A primary constructor's parameters ARE the
class's fields, so a fix that makes the class parse by removing its fields is trading one
mis-statement for another; the honest version would SYNTHESISE those fields, which a
length-preserving blank cannot do. And 62 of the 440 files are the no-body form, outside the
transform's reach entirely. The instrument's own first version blanked the no-body form too, thereby
deleting classes it was meant to repair (the price it first printed was the price of a bug — the
exclusion is now a control).

**Verdict: this is not the fix, and it is now priced rather than argued.** The grammar is, which
means upstream #105 or a local patch of `grammar.js` — one decision, made with these numbers and the
arm tables in hand.

**A watchdog keeps it from going stale in either direction** (`primary-constructor-hole.ts`): it
asserts the hole is STILL PRESENT (a clean parse, a published class, or a member attributed to its
own primary-constructor class all fail the run — the day the grammar is bumped, this file goes red
and points at the sections and spec entry to correct), and it re-measures the population on every
run, so a project that starts using the form shows up as `NEW EXPOSURE` instead of silently widening
the hole. Spec entry: **DT-PC**.

### Two avenues CLOSED with measurements, so they stop being listed as next steps

- **The `libraryScopeCallee` collisions have no spelling fix.** The imports round's mechanism —
  target as the FILE's identity — looked available because a dart library's `Module.qualifiedName`
  IS its path; but a top-level DECLARATION's is its plain name (`HttpProfileProxyData`), so a
  file-qualified callee target matches no `qualified_name` in the store, and Strategy 3's suffix
  table is built only from qualified_names containing a dot, so a top-level function contributes no
  suffix at all. Emitting it would turn 1,022 ambiguities into 1,022 unresolved. The class needs a
  store-side same-file preference, which is not this lane's to change.
- **`receiverInFileNotSpelled` is EMPTY** — 0 rows on every project measured (dart-http, riverpod,
  proxicall, flutter-packages, dart-sdk), which is the fourth time this document says a named class
  turned out to have no population once the instrument that could see it ran.

### The census's own corrections, and the cut's coverage

The receiver cut is now the gate's walk, not a mirror of it (`3def5192c`): it CALLS `parseFile` with
the gate's call shape (`f, repo, { projectRoot }`), counts a symbol's `name` and `qualifiedName` as
one declaration, counts DEGRADED files and parse throwers, and applies the gate's admission rule
(`SIZE_CAP` 1 MB; tracked-but-absent files counted and NAMED — `pb-reference`'s 2 tracked paths the
working tree does not have were previously reported as an empty repository). Three key-space bugs and
two population bugs, all the same mistake wearing different hats, are recorded in the instrument's
header. It is also now 100 % LABELLED (`f155f4ec9`): on riverpod alone the one
`(no cause: other bare shape)` bucket held 3,901 `uses` rows — 40.5 % of that project's `uses`
ambiguity reported as "unknown" while every edge was saying it was an interpolation read, a global
read or a subscript base. The non-receiver shapes are read off the edges' own markers and printed
under a `shape:` prefix, kept apart from the `receiverCause` values produced at the qualification
decision because these rows never reached it. Whole-population run: 7 names, 6 of them carrying
.dart files, 33,738 files admitted — dart-sdk alone is 25,727 files / 549,280 project keys, and its
2 DEGRADED files are the deep-nesting tests, named rather than dropped. `pb-reference` is the 7th
name and admits ZERO files: its 2 tracked `.dart` paths are absent from the working tree, which the
census now says out loud instead of printing an empty repository.

## 2026-10-11 — the fabricated `Object.<member>` rows CLOSED (`e0b2456f4`), and the REFUTED clause leaves the verdict

The CORRECTION at §"MEASURED — whole corpus, PER-FILE" is the diagnosis; this is the fix and its
receipt. It closes the last clause in the dart verdict that named a REFUTED claim.

### The defect, in the shape it actually has

`class LineStarts extends Object with ListMixin<int> { @override int get length => ...; }` —
dart-sdk's `pkg/_fe_analyzer_shared/lib/src/scanner/abstract_scanner.dart`. `extends Object` is how a
Dart file writes "no superclass" (`Object` is implicit on every class, so naming it adds nothing) and
`Object` declares exactly five members (`DART_OBJECT_INTERFACE_MEMBERS`). The member here is the
MIXIN's. Pass 3's fallback — the branch that fires when no in-file base could be walked — asked
`firstHeritage` for the class's first heritage parent, got `Object`, and published **`Object.length`**
with `metadata.isExternalBase: true`. On the one project whose checkout publishes
`sdk/lib/core/object.dart` that claim is falsifiable and false, so the gate counted it. MEASURED:
exactly **128** such rows over dart-sdk, every one with a real base besides `Object` (46 name
`AnalysisDriverUnitIndex` through `implements idl.AnalysisDriverUnitIndex`, 9 `ListMixin`, 7
`SetMixin`, 4 `TouchList`, …) and **0** with no other base at all — plus **18** more on the projects
that do NOT publish `Object` (dart-http 12, flutter-packages 6), where the same fabricated target came
back `extOK` instead: gate `overrides` extOK 1,386, of which 1,368 are the legitimate
Object-interface rows (`firstHeritageParent+isExternalBase+isObjectInterfaceBase…`) and **18 are this
defect**. 128 + 18 = 146.

### The fix: skip `Object`, name the first REAL base, and publish nothing when there is none

`baseOrder`, built beside `basesOf`, is the class's real bases in the file's own clause order:
`extends`, `implements`, and a `with` mixin (which this pass publishes as a `uses` edge carrying
`isMixin: true`), first occurrence, deduped. A bare `uses` is ANY type the file mentions, so it can
never become a fallback base — `class X extends Object { void f(List<int> x) {} }` mentions `List` and
inherits nothing from it, and naming it would be the same fabricated-edge shape in a new coat.
```ts
const rawFirst = firstHeritage.get(s.ownerName) ?? null
const first = rawFirst === DART_OBJECT_TYPE && !DART_OBJECT_INTERFACE_MEMBERS.has(s.name)
  ? ((baseOrder.get(s.ownerName) ?? []).find((b) => b !== DART_OBJECT_TYPE) ?? null)
  : rawFirst
```
Four boundaries, each one pinned by a fixture case rather than argued
(`dart/object-interface-override`, new cases K/L/M/N beside the five that were already there):

| case | shape | what it must produce |
| --- | --- | --- |
| K | `class LineStarts extends Object with ListMixin<int>`, `@override int get length` | `LineStarts.length -> ListMixin.length` `{baseBeyondRunScope:"ListMixin"}` — the MIXIN, not `Object` |
| N | `class MultiMix extends Object with MixinA, MixinB` | names `MixinA` — the FIRST clause, never `MixinB`, never `Object` |
| L | `class PlainRoot extends Object` and nothing else | **NO ROW** — an out-of-file base may be guessed, a KNOWN-empty one may not |
| M | `class MentionsOnly extends Object` mentioning `Widgetish` in a parameter | **NO ROW** — a mention is not a base |
| Direct (unchanged) | `class Direct extends Object { @override String toString() }` | `Direct.toString -> Object.toString` `{isExternalBase:true}` — the member IS Object's |

The fixture forbids every refuted spelling (`LineStarts.length -> Object.length`,
`LineStarts.operator [] -> Object.operator []`, `PlainRoot.length -> Object.length`,
`MentionsOnly.length -> Widgetish.length`, `MultiMix.length -> MixinB.length`) and the count moves
8 → **11** rows. Two new mutants, both fired with the other 29 fixtures green: **M6 SKIP TOO FAR**
drops `Object.<member>` rows that lack `isObjectInterfaceBase` — caught by the missing
`Direct.toString` control AND the count; **M7 NO-SUPPRESSION CONTROL** appends every forbidden row with
its metadata pins intact — caught. Seven mutants, all constructed and all caught; `bun run
script/m14/run-fixtures.ts --lang dart` 30/30; `npx tsc --noEmit` clean. And the lane's own
overrides oracle battery is unmoved: `script/m14/verify-dart-overrides.ts` reads **13/14** with the
SAME single disagreement as before the fix (`containment: a const constructor is a member`,
`A->constructor` missing), which fails identically in the frozen pre-fix arm10 worktree — pre-existing
and unrelated, recorded so the number is not later read as this change's.

### Why this is a withdrawal and not a relocation of the 128

The retargeted rows stop being `isExternalBase` claims and become `baseBeyondRunScope` CAUSE claims,
which the gate deliberately cannot refute (`CAUSE_CLAIM_KEY` is not in `EXTERNAL_KEYS`). That is
exactly the move the section above warns against, so the guard is stated and MEASURED rather than
assumed: a cause claim's stated reason must be a base the file's OWN clause named, and the second
implementation's only refutation class is **"the named base is declared in the emitting file"** — a
file's own declarations were in the run's hands, so naming one is a false reason.

`dt-object-infile-base.mts` (a text scan shaped like the oracle's truth source: literals and comments
blanked, declarations read from what remains) walks every Object-first non-interface override shape
over the seven projects and asks it:

```
fabricated Object-first non-interface override rows: 176
  retargeted to a real base:                              176      (0 dropped, 0 still spelled Object.<member>)
  in the emitting file's own declarations, AS A CAUSE CLAIM (what the oracle walks):  0
  in the emitting file's own declarations, as a RESOLVED row (no claim at all):      30
```

The 176 is a deliberate superset — the probe's own text-level reconstruction of "first heritage
parent" — and the 30 in-file rows are the proof it is a superset: every one of them carries **no
cause claim at all** (`baseBeyondRunScope` undefined), because a base the file declares is in the
per-file run's hands and those rows RESOLVE (dart-sdk's `Derived.f -> Mixin.f` with `Mixin` declared
right there, `G.x -> B.x`, `C.foo -> B.foo`, …). 176 − 30 = **146**, the same 146 the marker table
below counts independently. **Cause claims naming a base their own file declares: 0.**

### arm11 — the whole-corpus after-table, and every cell that moved

`/tmp/dartgate/incoming-dart-arm11.log`, 2026-10-11 14:17–15:23, the arm11 worktree at `ab900b82c`
with this change copied in (`src/ast/real-dart-analyzer.ts` sha256 `ef6afa5d642c5c61…`, byte-identical
to the committed file), `incoming-gate.ts dart dart 0` over the whole population (33,738 parsed of
33,738, 0 failed, 2 degraded, `instrument self-test: PASS`), `EXIT=1`:

```
type                  edges    resolved  collRes  amb(decl)  amb(kind)  unresolved  extOK  ext?  extFAIL  bindOK   bind?  bindFAIL  causeOK  causeFAIL
arm10  overrides      316123   275068    0        9291       672        2771        1386   0     128      0        0      0         27479    0
arm11  overrides      316123   275171    0        9303       672        2771        1368   0     0        0        0      0         27510    0
arm10  TOTAL          3434795  1796077   97797    781920     376548     143548      21910  19    128      562536   12     0         128636   0
arm11  TOTAL          3434795  1796180   97797    781932     376548     143548      21892  19    0        562536   12     0         128667   0
```

Δ, and it is ONE ROW plus the TOTAL — every other type row (`calls`, `uses`, `contains`, `imports`,
`references`, `exports`, `extends`, `implements`, `instantiates`) byte-identical, `amb(kind)`,
`unresolved` and `collRes` included:

```
overrides   edges      316123 -> 316123    0        no edge added, none dropped — this retargets
            resolved   275068 -> 275171   +103      the real base's `<Base>.<member>` IS a project key
            amb(decl)    9291 ->   9303    +12      … and in 12 rows the project declares it more than once
            extOK        1386 ->   1368    -18      the 18 `Object.<member>` rows on projects that do
                                                     NOT publish Object; withdrawn with the rest
            extFAIL       128 ->      0   -128      the clause this round existed for
            causeOK     27479 ->  27510    +31      … and where the base names nothing in the project,
                                                     the edge STATES the cause instead of claiming
TOTAL       extFAIL       128 ->      0
```

`+103 +12 −18 −128 +31 = 0`: every moved row is accounted for, and the edge count is unchanged in the
type row and in the TOTAL. The gate's own marker table says the same thing: the set
`isExternalBase+isOverride+relationshipType` goes `0 res / 4 amb / 128 unres / 18 extClaim` →
`0 / 4 / 0 / 0` (150 rows → 4), and `baseBeyondRunScope+isOverride+relationshipType` absorbs exactly
them: `254178 / 2720 / 27479` → `254281 / 2732 / 27510` = +103/+12/+31 = **146**. The pooled view
(TABLE 2, not the verdict's scope) moves identically: `overrides` resolved 275,333 → 275,436,
amb(decl) 11,215 → 11,227, extFAIL **146 → 0** — 146 there because a pooled key space declares
`Object` once for all projects.

### The verdict: the clause is gone

```
arm10 VERDICT: FAIL — 781920 ambiguous + 143548 unresolved of 3434795 edges, resolved against the
      file's OWN PROJECT (production's scope); and 128 external claim(s) REFUTED by the project;
      19 external claim(s) unverifiable

arm11 VERDICT: FAIL — 781932 ambiguous + 143548 unresolved of 3434795 edges, resolved against the
      file's OWN PROJECT (production's scope); 19 external claim(s) unverifiable (21892 verified +
      19 unverifiable external)
```

The `EXTERNAL CLAIMS THE POPULATION REFUTES` block and the string `REFUTED by the project` are both
absent from the arm11 log (grep: 0 hits in 3.4M edges; arm10's log has the block and 25 named rows
plus `namesOmitted.refuted` for the other 103). `extFAIL` now reads **0 on every row of TABLE 1**,
`causeFAIL`/`bindFAIL` stay 0, and `extOK` −18 is the same withdrawal counted from the confirming
side.

**The verdict is still FAIL, and this section does not claim otherwise.** The gate's `bad` = ambiguous
+ unresolved + refuted is 925,596 → **925,480**; the remaining 925,480 are the lane's roadmap residue
(781,932 ambiguous + 143,548 unresolved), and the one clause that named a *refuted claim* is gone.
Those residues need the index work §"The four levers, sized from the ARBITER's own marker table"
prices, not another suppression: this fix removed a FABRICATED edge, which is why it could close a
refutation column without moving the ambiguity or unresolved columns at all.

### The second net, on arm11 — the independent implementation agrees, and the 123 do not move

`cause-claim-oracle-arm11.log`, 15:39–16:25, same worktree, `ORACLE_EXIT=0` (its control fired before
it read a corpus file). This is the instrument whose ONLY refutation class is the one the fix could
have violated — "the named base is declared in the emitting file" — so it is the check that decides
whether 128 withdrawals became 128 FALSE causes:

```
repo               files admitted   claims   REFUTED     (b) import   (c) index   (d) nowhere
pb-reference                    0        0          –            –           –             –
nvim-treesitter                 5        0          –            –           –             –
dart-http                     333      2599          0          202         779          1618
riverpod                     1295     10288          0          252        7147          2889
proxicall                    2350    280551          0       233908       20101         26542
flutter-packages             4028     98428          0        22651       37002         38775
dart-sdk                    25727    190234        123        32900      151795          5416
TOTAL                             582100        123       289913      216824         75240
```

Against arm10's run of the same instrument: **claims 581,954 → 582,100 (+146)** — the exact
population the marker table above counts, and the per-project split is each project's OWN
fabricated-row count from the probe (dart-sdk +128, dart-http +12, flutter-packages +6, riverpod 0,
proxicall 0) — and **REFUTED 123 → 123, UNMOVED**, in dart-sdk and in every other project, printing
the SAME twelve example rows (`migration_schedule.dart:143`, `instructions.dart:1778`,
`identifiers.dart:225`, …). The 146 new claims are DECOMPOSED rather than judged — (b) +12 · (c) +124
· (d) +10 — because what would close each one is a file read or an index, not a fix, and none of them
is a false reason. `parse failures 0 · degraded files 2`, same as arm10.

So the two nets agree on arm11's own question, from opposite sides: the gate says the refuted column
is EMPTY, and the independent implementation — sharing nothing with the analyzer — says none of the
rows that replaced it states a false reason. **146 retargeted rows, 0 new refutations.** The 123 that
remain are the primary-constructor GRAMMAR hole of §"What the three refutations actually are: a
GRAMMAR hole, measured" — unchanged, in the same files and lines, and out of scope for this round.


## 2026-10-12 — the EXPOSURE WATCHDOG: the CORPUS fails now, not the fixture (`DT-EXP`)

### Why a run is not a gate

The 128 (and the 146 with them) were closed with receipts — arm11's after-table and the cause-claim
oracle's second net — but both are RUNS. Nothing in the repository fails tomorrow if the same class
returns: the fixture pins the SHAPE on one file, and this lane's own record is four defects shipped
behind a green suite. The third net is therefore a watchdog —
`validation/m14/fixtures/dart/override-exposure-watchdog.ts` — which walks the gate's population on
every invocation (tracked `.dart` files ≤ 1 MB, `parseFile` at production's per-file scope) and exits
non-zero if ANY `overrides` row names a base that does not expose the member. The rule it enforces is
the one the 128 broke: `class LineStarts extends Object with ListMixin<int>` naming `Object.length`.

### What it can decide, and what it refuses to

Three tiers, each stated as the evidence the run actually had:

| tier | evidence | verdict |
| --- | --- | --- |
| owner `Object` | none needed — `DART_OBJECT_INTERFACE_MEMBERS` is its whole interface | `Object.toString` passes; `Object.length` is **REFUTED** (the 128-class) |
| owner declared in-file as `class`/`mixin` with NO heritage | the file's own text | member in the blanked body → passes; absent → **REFUTED** |
| anything else — owner out of the file, owner with heritage, enum/extension type/body-less, extension `on` the owner | none | **COUNTED, never judged** |

The truth source imports nothing from `real-dart-analyzer.ts`: comments and literals are blanked,
declarations are read from what remains, and a body that MENTIONS the member counts as exposing it —
over-broad on purpose, because a false NEGATIVE costs coverage the counts print while a false
POSITIVE accuses a correct edge, which is the one direction this lane does not fail in. The out-of-file
bases are the cause-claim oracle's question (`cause-claim-oracle.ts`); a second instrument deciding it
would be a second instrument drifting. Controls run through the SAME classifier before any corpus file
is read — a control that cannot reach `refuted` would report a spotless corpus whatever the corpus held
— and they finish in ~1 s (`--control-only`).

### The first run refuted 159 rows in dart-sdk, and 156 of them were the instrument's own

The whole-corpus run that recorded the first baseline read **159** `inFileFabricated` rows, all in
dart-sdk, and 156 of them were false accusations of edges the analyzer had resolved CORRECTLY. The
decomposition is exact, because it is the difference between the first baseline
(`2026-10-11T23:15Z`) and the final clean run (`2026-10-12T14:33Z`) over the same corpus:

```
dart-sdk, same 25,727 files
  overrides rows                            58,075 -> 58,072     -3    the analyzer's 3 constructor-symbol rows
  REFUTED — in-file owner without the member   159 ->      0   -159
  in-file owner, body carries the member    14,760 -> 14,766     +6    rows the instrument now reads correctly
  not decidable: owner has heritage          9,951 -> 10,101   +150    a PRIMARY CONSTRUCTOR's parameter brace
```

Three of the 159 were real (below). The other **156 were the instrument's own**, and they came in five
classes — every one of them fixed with a control, every one of them over-refuting a CORRECT edge:

1. **A primary constructor's named-parameter brace is not the body.**
   `abstract class InternalStatement({required super.fileOffset}) extends InternalNode { … }` — the
   body-start scan took `{required super.fileOffset}` for the body, so the HERITAGE disappeared (`extends InternalNode` never seen) and the "body" became the
   parameter list, making every member read as absent. 150 rows corpus-wide, 155 of the 159 in a 79-file
   candidate cut. The scan is now parenthesis- and bracket-aware.
2. **A nested block comment may not leak code** — Dart nests them, so ending at the inner `*/` left the rest
   of the comment to be read as code, and a leaked `}` truncated the next body slice. Proven on a synthetic
   cut before any corpus file was blamed: the leaked brace refuted the TRUE `CA.foo -> BaseA.foo`.
3. **A nested quote inside an interpolation may not close the string early** (`'${f('x')}'`). Same defect one
   line inside.
4. **A member NAMED `operator` is legal Dart.** Dart's own front-end declares `Operator? get operator;` on its
   `Identifier` interface, and the symbol-shaped operator rule ("an operator member is `operator` + a symbol")
   read the bare spelling as absent, refuting `OmittedIdentifier.operator -> Identifier.operator` and
   `IdentifierImpl.operator -> Identifier.operator` — two true edges in
   `pkg/front_end/lib/src/base/identifiers.dart`.
5. **A name declared MORE THAN ONCE is read as the union of its declarations.** dart-sdk's
   `testcases/general/duplicated_declarations.dart` is a testcase FOR duplicate declarations: it declares
   `class C` twice, `m` in the first and only `C._()` in the second, and a last-declaration-wins read refuted
   the true `Sub.m -> C.m`. The union rule keeps the refutation when NO declaration carries the member, and
   abstains when ANY of them has heritage or is not a class/mixin.

### The 3 that were TRUE: a constructor is not an overridable member

The analyzer's `byName` member map holds every constructor symbol, and every constructor symbol the
analyzer emits is named `constructor` — so a subclass member carrying that name matched the BASE's
CONSTRUCTOR by name and published an `overrides` edge at 0.95. MEASURED: 3 rows, one of them
(`pkg/compiler/lib/src/universe/recorded_use.dart`) in a file with no `mixin` at all, which is why a
mixin-shaped candidate cut found only 2. Constructors are not inherited and cannot be overridden in
Dart, and the overrides ORACLE has never carried them as members (`memberNamesOf` in
`script/m14/oracles/dart-overrides.ts` handles `method_signature` and `declaration` nodes only — one
rule stated twice, and only one copy had it). Constructors are now excluded from the analyzer's
override member surface, and the shape is pinned BOTH ways in `dart/object-interface-override`: case O
forbids `CtorSub.constructor -> CtorBase.constructor`, case P keeps
`GetterSub.constructor -> GetterBase.constructor` — the rule is on the constructor SYMBOL, not on the
spelling, and without P the fix would have traded a fabricated edge for a missing true one. M7
fabricates 14 forbidden rows (case O's among them) and is caught. **The pin is a falsifier: the PRE-FIX
analyzer FAILS the fixture (13 rows against 12, with `CtorSub.constructor -> CtorBase.constructor`
present at 0.95) while the fixed one passes.**

### The final run: 0 on every project, and the population is re-measured every time

`final-full.log`, 2026-10-12 09:36–10:33, the seven pinned projects, `EXIT=0`:

```
TOTAL — 316,120 override rows over 7 project(s)
  DECIDABLE rows                                     19271   6.10 % of rows — evidence the run had
  Object rows naming the five                         3354   the interface, named with no other evidence
  in-file owner, body carries the member             15917   checked against the file's own text
  REFUTED — Object.<member> outside the five             0   must be 0
  REFUTED — in-file owner without the member             0   must be 0
  beyond this run's evidence (counted, not judged)  285058   where the base is not in the file at all
  not decidable: heritage/extension/kind             11791   the owner's member set is not this file's to read
  no owner in the target spelling                        0   counted, never judged
  parse failures 0 · degraded files 2
```

Per project, against the recorded baseline: every row count identical (`dart-http` 326, `riverpod`
7,903, `proxicall` 230,442, `flutter-packages` 19,377, `dart-sdk` 58,072) and every refutation column
**0**. The 296,849 rows it cannot decide are the whole point of the third tier: it does not guess at
out-of-file bases, and it does not ratchet a floor — a fabricated row is a defect, not a budget. The
population is re-measured on EVERY run and diffed against the committed
`override-exposure-baseline.json` (which records the analyzer's sha256 with it; `--write-baseline`
rewrites it), so a project that starts producing the shape prints `NEW PROJECT`, `POPULATION GREW`,
`MORE UNCHECKABLE BASES` or `EXPOSURE` instead of widening in silence. The decidable fraction is
printed rather than implied, because a watchdog that judged nothing would otherwise look exactly like
a watchdog that found nothing. Spec entry: **DT-EXP**. Checks in the same state: the dart fixture suite
reads **30/0**, the dart mutant battery is **7/7 constructed and caught**, the watchdog's own controls
PASS in ~1 s, and `npx tsc --noEmit` is clean.

### arm12 — the whole-corpus table at HEAD, and every moved cell attributed to a named cause

Arm11 was run in a **frozen worktree** (`ab900b82c` + the `Object` change) and was therefore never the
table at HEAD: between it and today, 364 commits landed, several of them in the SHARED gate every lane
runs through. Arm12 is the after-table at HEAD with this lane's constructor fix in the working tree.

`.tmp-probe/dartgate/incoming-dart-arm12.log`, 2026-10-12 10:46–11:28, `HEAD b19a9d4b6` + working tree
(`src/ast/real-dart-analyzer.ts` sha256 `8f97cc27…`), `incoming-gate.ts dart dart 0` over the whole
population (33,739 parsed of 33,739, 0 failed, 2 degraded, `instrument self-test: PASS`), `EXIT=1`:

```
type          edges    resolved  collRes  amb(decl)  amb(kind)  unresolved  extOK   ext?    extFAIL  bindOK   bind?   bindFAIL  causeOK  causeFAIL
calls         673029   311843    0         259567     118062     45044       0       0       0        5972     0       0         50603    0
uses          1359647  314471    0         395227     203938     41532       0       0       0        557861   0       0         50554    0
contains      700399   700399    97799     0          0          0           0       0       0        0        0       0         0        0
imports       105308   81965     0         0          0          2854        20301   15      173      0        0       0         0        0
references    73561    29380     0         44181      18002      0           0       0       0        0        0       0         0        0
exports       2030     1887      0         0          0          89          50      4       0        0        0       0         0        0
extends       38185    15395     0         13957      7982       8832        0       0       0        0        0       0         0        0
implements    12404    4682      0         6980       3467       736         0       0       0        0        0       0         0        0
overrides     316120   275170    0         9301       672        2771        1368    0       0        0        0       0         27510    0
instantiates  155428   61018     0         52717      24425      41693       0       0       0        0        0       0         0        0
TOTAL         3436111  1796210   97799     781930     376548     143551      21719   19      173      563833   0       0         128667   0
```

Against arm11 (3,434,795 edges · resolved 1,796,180 · collRes 97,797 · amb 781,932 · unresolved
143,548 · extOK 21,892 · extFAIL 0 · bindOK 562,536 · bind? 12), **eight cells moved and three named
causes account for all of them** — the constructor fix, a shared-file fix in `pool-worker.ts`, and two
holes in `d13b999c0`, the gate commit that widened admission and taught the dart fact walk to follow
symlinked directories:

```
cell          arm11      arm12      Δ        cause
edges         3434795    3436111    +1316
resolved      1796180    1796210      +30
collRes         97797      97799       +2
amb(decl)      781932     781930       −2
unresolved     143548     143551       +3
extOK           21892      21719     −173
extFAIL             0        173     +173
bindOK         562536     563833    +1297
bind?              12          0      −12
```

**CAUSE 1 — `e1c15d0fe` (shared `src/ast/pool-worker.ts`, 2026-10-11 12:41), `+1,297 / −12`.**
The leaf extractor now splits on `BINDING_SEP` before the 80-character budget, so a binding-spelled
target (`<source>\u0000<binding>`) no longer carries its SOURCE NAME into that budget: **+1,297 edges,
every one of them binding-spelled** (`isLocalRead+localBinding` rows: uses 557,861 + calls 5,972 =
563,833). The same change DROPS the malformed spellings whose binding segment is EMPTY (the new leaf
extracts `''` and the filter's `leaf.length < 1` fires): **−12**, which is the whole of `bind?` 12 → 0.
Net +1,285. Attributed by elimination *and* by mechanism: it is the ONLY commit in `ab900b82c..HEAD`
touching the filter path, and it is the dart share of the class php-lane measured at 1,132 edges on
its own population (the same commit's own receipt).

**CAUSE 2 — `d13b999c0` (the gate, 2026-10-11 11:50), `+34` edges and `±173` claim cells — and both
halves are the instrument's own defects, in the direction that FLATTERS the wrong column.**

*(a) The basename clause admits a file the router does not give this lane — `+34` edges, +1 file.*
`admitByExtension` now admits `base === e`, and in the whole dart population that matches exactly ONE
file: **`dart-sdk/sdk/bin/dart`** (1,462 bytes). It is a **bash script**, and production's own
predicate (`parallel-indexer.ts:694`, `detectLanguageFromPath(filePath) !== null`) routes it as
`bash` — `BASENAME_LANGUAGE` has no `dart`, the file has no extension, and its shebang is bash — so the
dart population never contained it. `parseFile` on it, at the gate's own call shape, returns
**34 edges (19 uses · 11 contains · 4 calls) and 12 symbols** — and arm12's closure puts 31 of them in
`resolved` (with `collRes` +2) and 3 in `unresolved`. Measured with
`.tmp-probe/dartgate/one-file-edges.mts`: `relationships: 34`, `analysisVersion:
5.0-bash-module-owner-per-site-lines`. **The dart table now carries 34 edges the bash analyzer
emitted.** This is the widening's own defect class, mirrored: the clause tests a SPELLING, the router
tests a LANGUAGE.

*(b) The symlink following reaches Flutter's build artifacts — `extOK −173 / extFAIL +173`.*
`projectFactsForDart` now follows symlinked directories, and ProxiCall has **33** of them:
`windows/flutter/ephemeral/.plugin_symlinks/*` — Flutter's links INTO the pub cache. Following them
takes the project's `packages` fact set from **2 to 62**; `verifyImportClaim` refutes a
`package:<pkg>/…` claim when the project's pubspecs declare `<pkg>`, so 173 claims that are TRUE —
`package:firebase_core/firebase_core.dart` IS outside ProxiCall, whose own pubspec never declares it —
now read `REFUTED`, and the verdict counts them against the lane. Measured with
`.tmp-probe/dartgate/fact-walk-probe.mjs`: old walk 2 packages / new walk 62, all 13 named packages in
the refuted list found by the new walk and missed by the old, each under
`.plugin_symlinks/<pkg>/pubspec.yaml`. **A dependency reached through a build symlink is not the
project's own pubspec** — `.symlinks` and `build` are already in the walk's own skip set for exactly
this reason; `.plugin_symlinks` is the same farm under another name.

**CAUSE 3 — this lane's constructor fix (working tree): `overrides` 316,123 → 316,120** — `−1 resolved`,
`−2 amb(decl)`, nothing else in the row. The three rows are the constructor-symbol fabrications the fix
removes; the row's `extOK` (1,368) and `causeOK` (27,510) are byte-identical to arm11's, which is what
"the fix touches only the override member surface" means as a number.

The arithmetic closes with no residue: `resolved +30 = +31 − 1 · amb −2 = −2 · unresolved +3 = +3 ·
bindOK +1,297 · bind? −12 · edges = 1,297 + 34 − 12 − 3 = +1,316`. The gate's own tally slack
(`INTENT CLOSURE: 3 ROW(S) DO NOT CLOSE — uses 2 · extends 1 · implements 6`, 9 edges) is printed in
both logs and is unchanged, so it cancels out of every delta above.

### The two gate defects are fixed, and arm13 is the pre-registered control

Both are the gate's, both are fleet-wide in principle (any lane whose extension spelling can also be a
file's whole basename; the fact walk is dart's), and neither is left as prose:

1. `admitByExtension`'s basename clause now requires the ROUTER to agree —
   `detectLanguageFromPath(rel) === lang` — rather than testing the spelling. `Makefile` keeps its
   admission (the basename table maps it to `make`, measurement unchanged); `dart-sdk/sdk/bin/dart`
   leaves the dart population (`detectLanguageFromPath` names no language for a spelling-only probe,
   and production names it `bash`).
2. `.plugin_symlinks` joins `.symlinks`, `build` and `.dart_tool` in `DART_FACT_WALK_SKIP` — the
   symlink-following itself is kept (it is sql-lane's measured fix: a whole repository behind
   `repositories/proxicall`), and the skip is the same class the set already carried.

**Pre-registered before the run** — arm13 (`incoming-gate.ts dart dart 0`, same corpus, HEAD + the two
gate fixes): population `33,739 → 33,738`; `edges 3436111 → 3436077` (−34); `imports.extFAIL 173 → 0`
and `imports.extOK 21,719 → 21,892` (+173); `bindOK` 563,833, `bind?` 0, `amb(decl)` 781,930,
`unresolved` 143,551 and `causeOK` 128,667 all unchanged; `resolved` 1,796,210 − 31 = 1,796,179
**unless** removing the script's 12 symbols from dart-sdk's key space moves an edge whose target
collides with one of them (`dart`, `follow_links`, `file`, `PROG_NAME`, `CUR_DIR`, `OUT_DIR`, `DIRS`,
`CONFIGS`, `DART_CONFIGURATION`, `CONFIG`, `DIR`, `BIN_DIR`) — in which case the delta is reported as
that collision and not as a rounding.

### arm13 — the after-table, and the pre-registration held on every cell

`.tmp-probe/dartgate/incoming-dart-arm13.log`, 2026-10-12 13:42–15:03, `HEAD b19a9d4b6` + working tree
**with the two gate fixes**, `incoming-gate.ts dart dart 0` over the whole population (33,738 parsed of
33,738, 0 failed, 2 degraded, `instrument self-test: PASS`), `EXIT=1`:

```
type          edges    resolved  collRes  amb(decl)  amb(kind)  unresolved  extOK   ext?    extFAIL  bindOK   bind?   bindFAIL  causeOK  causeFAIL
calls         673025   311841    0         259567     118062     45042       0       0       0        5972     0       0         50603    0
uses          1359628  314453    0         395227     203938     41531       0       0       0        557861   0       0         50554    0
contains      700388   700388    97797     0          0          0           0       0       0        0        0       0         0        0
imports       105308   81965     0         0          0          2854        20474   15      0        0        0       0         0        0
references    73561    29380     0         44181      18002      0           0       0       0        0        0       0         0        0
exports       2030     1887      0         0          0          89          50      4       0        0        0       0         0        0
extends       38185    15395     0         13957      7982       8832        0       0       0        0        0       0         0        0
implements    12404    4682      0         6980       3467       736         0       0       0        0        0       0         0        0
overrides     316120   275170    0         9301       672        2771        1368    0       0        0        0       0         27510    0
instantiates  155428   61018     0         52717      24425      41693       0       0       0        0        0       0         0        0
TOTAL         3436077  1796179   97797     781930     376548     143548      21892   19      0        563833   0       0         128667   0
```

Every pre-registered cell held, to the digit:

```
cell          registered            arm13      held
population    33738                 33738      yes      (measured at 13:35, before the run)
edges         3436111 − 34 → 3436077 3436077    yes
extOK         21719 + 173 → 21892   21892      yes      (+173; imports row 20,301 → 20,474)
extFAIL       173 → 0               0          yes      the clause is GONE from the verdict
bindOK        563833                563833     yes
bind?         0                     0          yes
amb(decl)     781930                781930     yes
causeOK       128667                128667     yes
resolved      1796210 − 31 → 1796179 1796179    yes
unresolved    143551 → 143548       143548     yes      ← the one slip in the PROSE, not the arithmetic
collRes       97799 → 97797         97797      yes      (predicted "±")
```

**The one slip, named:** the pre-registration's prose said `unresolved` would be *unchanged* while its
own arithmetic said `34 = 31 + 3` — the removed file's 3 unresolved edges belong to the SAME subtraction.
The run reads −3, i.e. what the arithmetic implied; the sentence was wrong and the measurement was not
touched. `collRes` −2 is the same file's two collision-bound `resolved` edges leaving with it.

The per-type deltas are the script's own shape, which is the strongest form this control can take:

```
arm12 → arm13   calls −4 (2 resolved · 2 unresolved) · uses −19 (18 · 1) · contains −11 (11 · 0)
              = −34 = the 19 uses · 11 contains · 4 calls `one-file-edges.mts` read off `sdk/bin/dart`
```

Every other row — including all ten types' `amb(decl)`, `amb(kind)`, `causeOK` and the marker table's
`isLocalRead+localBinding` (557,861 + 5,972) — is byte-identical. The verdict is now:

```
VERDICT: FAIL — 781930 ambiguous + 143548 unresolved of 3436077 edges, resolved against the file's
OWN PROJECT (production's scope); 19 external claim(s) unverifiable (21892 verified + 19 unverifiable
external)
```

with **no `REFUTED by the project` clause**, and the ext detail line reads `of those 21892 verified:
1368 by owner lookup in the key space, 20524 against the project's own pubspec files + file list`
(1,368 + 20,524 = 21,892). The tally slack is unchanged (`INTENT CLOSURE: uses 2 · extends 1 ·
implements 6`), and the run is `EXIT=1` because the lane still FAILs on 781,930 ambiguous + 143,548
unresolved — which is the measurement, not a regression: arm12 and arm13 differ by exactly the 34 edges
and the 173 claim cells above, both of which were misreported before.

**What this closes and what it does not.** Two fleet-instrument defects are now closed with a measured
after-table: the basename clause no longer admits a file the router gives to another language, and the
dart fact walk no longer reads dependency pubspecs through Flutter's `.plugin_symlinks` build farm.
Both were fleet-wide in principle — **any lane whose extension spelling can be a file's whole basename
should re-read its population, and the 173 refutations were never this lane's** — and both should be
re-measured by their own lanes on the same rule (`Makefile` keeps its admission; the symlink following
itself is kept). What this does NOT do: move the lane's incoming residual. 781,930 ambiguous + 143,548
unresolved is the number to size levers from, and it is now the number at HEAD rather than at a frozen
worktree.

**The content both runs measured is IN HISTORY, so the receipts are reproducible:** `44eec74c1`
(2026-10-12 13:47) secures this lane's uncommitted round — `src/ast/real-dart-analyzer.ts` sha256
`8f97cc27…`, the completeness spec, the fixtures and `override-exposure-watchdog.ts` + its baseline —
and `76b5ec225` secures the gate, i.e. the two fixes above and the printed population rule. "Working
tree" in the arm12/arm13 receipts means the content now carried by those two commits (arm13 started at
13:42, five minutes before they were written, and a commit does not change working-tree content).
The status board's two entries were swept into `624d7e3dd` (15:09) by another lane's commit; this document's arm12/arm13 sections were still uncommitted at the time of writing.
### arm14 — the typed-receiver change, PRE-REGISTERED before the run

**What changed, and it is two reads of a type the SOURCE writes — nothing is inferred here.**
`src/ast/real-dart-analyzer.ts`, working tree, sha256 `dc7b55e4099c4107…` (was `8f97cc27…` at arm13):

1. **`extractParameters` now accepts a `formal_parameter_list` AS ITSELF.** The traversal hands this
   reader a body's PREVIOUS NAMED SIBLING, and for an anonymous closure that sibling IS the list —
   tree-sitter-dart writes `function_expression parameters: (formal_parameter_list …) body:
   (function_expression_body …)` (probed: `.tmp-probe/dartgate/lambda-shape.mts`, cases B/C/J). The
   reader then searched for a `formal_parameter_list` CHILD inside the node it had been given, found
   none, and returned no parameters: the identical METHOD parameter published `Element.poke` while the
   closure parameter published a bare `poke` with `receiverCause: receiverTypeUnknown` (measured
   through the production path: `.tmp-probe/dartgate/typed-head-probe.mts`, cases A/B/C/J). A local
   function was never affected — its body's sibling is a real `function_signature`.
2. **`collectDartLocalTypes` reads an explicitly typed for-in variable** from `for_loop_parts`
   (`for (Element e in xs)`, `for (final Element e in xs)`, `await for (final Element e in stream)` —
   one shape). The C-style loop is guarded off by construction (its `for_loop_parts` has
   init/condition/update fields and no name/value pair), the Dart 3 pattern form carries no name field
   (DARTGAP1's bucket, untouched), and `inferred_type` — the grammar's spelling of `var` — DECLINES,
   exactly as `var x = make()` does.

**The sample footprint, same 1,500-file stride sample, before → after** (logs
`.tmp-probe/dartgate/lever3-pricing.log` and `…-afterfix.log`, self-test PASS in both):

```
bare rows (metadata.receiverCause)     31,725 → 31,284   (−441)
  uses  · receiverTypeUnknown          11,910 → 11,712   (−198)
  calls · receiverTypeUnknown           5,404 →  5,155   (−249)
  calls · receiverMemberOutsideRun      5,657 →  5,658   (+1)
  uses  · receiverMemberOutsideRun        132 →    133   (+1)
  calls · receiverUnnamed               5,083 →  5,085   (+2)
  uses  · receiverUnnamed               3,091 →  3,093   (+2)
  calls · libraryScopeCallee              448 →    448   (±0)
```

**447 gap rows left the typing gap and 6 rows changed cause: −441 = 447 − 6.** Read from the other
side, the gap's own structure moved with them (namable 5,992 → 5,567 · member declared on the type in
the file 444 → 410 · the collision class 1,097 → 1,096). The moved rows are the ones where the
recovered type is NOT visible in the file, so `qualifiedTarget` SPELLS `Type.member` and attaches
`baseBeyondRunScope` — they leave the bare population entirely rather than changing label within it.

**REGISTERED CELLS for arm14 (`incoming-gate.ts dart dart 0`, whole population), written BEFORE the
run:**

1. Population and parse UNCHANGED: 33,738 admitted · 0 failed · 2 degraded
   (`deep_nesting_expression_test.dart`, `deep_nesting_statement_test.dart`).
2. **Edge totals UNCHANGED: 3,436,077, and every per-type total unchanged** (calls 673,025 · uses
   1,359,628 · contains 700,388 · imports 105,308 · references 73,561 · exports 2,030 · …). The change
   rewrites TARGETS on rows that already exist; it adds and removes none. If a total moves, this
   reading of the code is wrong and the arm is what says so.
3. `causeOK` RISES by the order of the rows that left the gap: they are spelled and claimed.
4. `resolved` RISES and `amb(decl)` FALLS by whatever of those spelled targets the projects can
   answer. NO direction is registered on `unresolved`: a spelled `Type.member` can be unresolved where
   the bare leaf was ambiguous, and vice versa — that split is what the arm is FOR.
5. Magnitude: the sample lost 447 of 31,725 labelled bare rows (1.41 %) ⇒ ≈ **10,000 rows** leave the
   receiver-cause population corpus-wide, so the `receiverCause`-keyed ambiguous rows should fall by
   that order and the same rows should appear in the spelled/claimed marker sets.
6. extFAIL stays 0; self-test PASS; fixtures 31/0 (verified BEFORE the run, including the new
   `dart/typed-receiver-heads` pin).

### arm14 — THE RESULT, and one registered cell is FALSE

**Arm identity, so the pair is reproducible from git alone.** This change is `dc7b55e4099c4107…`,
committed as `e6cc8db0a`; arm13's analyzer is `8f97cc2711922b78…`, which is exactly
`e6cc8db0a^:src/ast/real-dart-analyzer.ts` (both blobs hashed, this round). So the arm pair is two
git objects and nothing else, and every A/B below re-runs them by swapping that one file.

`incoming-gate.ts dart dart 0`, whole population, 18:09:49 → 19:07:35 (3,466 s): **33,738 parsed of
33,738, 0 failed, 2 degraded** (`deep_nesting_expression_test.dart`,
`deep_nesting_statement_test.dart`), self-test PASS. The run carries the same 13-minute stall on
`deep_nesting_statement_test.dart` (18:26 → 18:39, `Maximum call stack size exceeded`) that arm13
carried, which is why the lane's arm wall-time is not comparable run to run.

**THE VERDICT IS `FAIL` AND THAT IS NOT THE ARM'S READING.** 776,901 ambiguous + 139,963 unresolved of
3,437,804 edges is an absolute count at ~52 % ambient per-project resolution; arm13 FAILed the same
way on 781,930 + 143,548. The arm is the DELTA between those two lines, and nothing else.

| # | registered cell (written before the run) | measured | verdict |
|---|---|---|---|
| 1 | population and parse unchanged: 33,738 · 0 failed · 2 degraded | 33,738 · 0 · 2 | **HELD** |
| 2 | **edge totals UNCHANGED: 3,436,077, every per-type total unchanged** | **3,437,804 — `calls` +149, `uses` +1,578, the other eight types byte-identical** | **FALSIFIED** |
| 3 | `causeOK` rises by the order of the rows that left the gap | 128,667 → 135,656 (**+6,989**) | **HELD** |
| 4 | `resolved` rises, `amb(decl)` falls; NO direction registered on `unresolved` | resolved 1,796,179 → 1,799,531 (**+3,352**) · amb(decl) 781,930 → 776,901 (**−5,029**) · unresolved 143,548 → 139,963 (**−3,585**, it FELL) | **HELD** |
| 5 | magnitude: ≈**10,000** rows leave the receiver-cause population | **11,751** — bare 416,322 → 410,327 (−5,995), `isLocalRead` −118, `isMemberRead` −5,638 | **HELD** |
| 6 | `extFAIL` stays 0 · self-test PASS · fixtures 31/0 | 0 in both arms · PASS · `run-fixtures --lang dart` **31/0, no regressions** · `completeness-inventory --lang dart` **A–H 8/8** (224 types) | **HELD** |

Cell 4's unregistered direction is the favourable branch and it is worth the sentence: a spelled
`Type.member` could have been unresolved where the bare leaf was ambiguous, and it was not — the
spelled targets are the ones the projects can answer or that DECLARE their base beyond the run
(`causeOK` +6,989 is that column).

#### The falsified cell, and the mechanism, MEASURED

The registration read the change as *"it rewrites TARGETS on rows that already exist; it adds and
removes none"*. **Per write site that is exactly right, and per FILE it is wrong**, because the
lane's own dedup (`real-dart-analyzer.ts:1147`, DARTD7) keys on
``${type}|${source}|${target}|${confidence}`` — **no line number** — and keeps the first row per key.
Retargeting a row therefore changes which rows are first, which are duplicates, and which keys exist
at all. Three measurements, each through the production `parseFile` path:

**1. The fixture: a pure retarget, because one file with one producer per key cannot show the effect.**
`dart/typed-receiver-heads` is 30 rows before and 30 rows after; the whole diff is three rewrites —
`calls closures -> poke` → `Element.poke`, `calls loops -> poke` → `Element.poke`,
`uses closures -> id` → `Element.id` — each losing `receiverCause: receiverTypeUnknown` and gaining
`baseBeyondRunScope` plus `qualifier: chain`/`head`. This is also why the output-transform mutant
models this change faithfully HERE, and the limitation is named below.

**2. A 374-file real stride, both arms at fixed HEAD, only the analyzer file swapped:** 9 of 374 files
change count, in **both directions** — `calls` 7,273 → 7,265 (−8), `uses` 21,556 → 21,567 (+11),
every other type byte-identical.

```
metadata_helper.dart    (GAINER  +4)   A rows 295 → B rows 299   removed 12 · added 16
  six receiver reads in `_formalParametersToText` leave the bare population:
  − uses _formalParametersToText -> defaultValue|isNamed|isRequired|metadata|name|typeAnnotation
    (receiverCause: receiverTypeUnknown, no base)
  + uses _formalParametersToText -> FormalParameter.<same six>   (base=yes, qualifier=head)
icon_button_test.dart   (LOSER   −8)   A rows 456 → B rows 448   removed 34 · added 26
```

**3. The loser is the proof that the count is not the interesting column.** In `icon_button_test.dart`
a key BOTH arms produce survives at a DIFFERENT LINE — `calls main -> WidgetTester.getSize` is
published at line 3,597 in A and 448 in B — because the surviving row is whichever producer the
walk reached first. Keys that A dropped as duplicates appear in B at all (`WidgetTester.ensureSemantics`,
`firstWidget`, `getSemantics`, `getTopLeft`, `longPress`, `longPressAt`, `pump`), and keys that B's
retargeting emptied disappear. So the change can move the line of an edge it did not change, and the
edge-count delta is **second-order with a sign that is not stable across populations** (the 400-file
gate stride reads `calls` −4 / `uses` +10; the corpus reads +149 / +1,578). What IS first-order and
stable in every population measured: the gap falls and `causeOK` rises.

#### What the lever bought, in the numbers the board reads

Per project — the verdict's scope: gap (`amb(decl)` + `unresolved`) **925,478 → 916,864 (−8,614)**,
resolved **1,796,179 → 1,799,531**, resolution share **52.27 % → 52.35 % (+0.08 pp)**. Under the pooled
corpus key space (not production's scope, printed for continuity): ambiguous 846,306 → 841,110,
unresolved 86,876 → 84,057, resolved +3,669. The honest size of this lever is **+0.08 pp of corpus
resolution from 11,751 labelled rows** — the typed-receiver cut is worth what the pricing said it was
worth, and the lane's residual did not move to a new class.

#### The mutant, and the one thing it cannot see

Three mutants were added for this change — `dart/typed-receiver-heads-unread` (both reads reverted),
and one per read (`extractParameters`, `collectDartLocalTypes`) so a green suite cannot rest on either
alone — plus one OVER-READ mutant for the DECLINE half (the record pattern's type must stay unread).
`BB_MUTANT_ONLY="dart/"` catches all of them, the new failure being exactly
`dart/typed-receiver-heads`.

**What they cannot do is fail on the count movement, and the harness says so about itself** — its own
emitted limitation is *"mutants wrap analyzer output rather than rewriting analyzer source"*, so a
mutant cannot ADD a row. The retarget is pinned by these mutants and by the fixture's `equals: 1`
counts and forbids; the ±few-hundred-row count movement measured above is pinned by **nothing**, and a
later change could move it again without a single red. That is a named gap in the suite, not a
resolved one, and closing it needs a source-level injection the harness does not have (reported, not
built here).

**CLOSED THE SAME DAY, from the OUTPUT side, which turns out to be enough.** The paragraph above names
the gap and is kept as written; what follows is the fix. The count movement has TWO observables — how
many rows a key keeps, and which LINE the survivor carries — and both are properties of the analyzer's
output, which is exactly what a mutant wraps. So the pin did not need source injection at all:
`validation/m14/fixtures/dart/dedup-first-producer.dart` states the three behaviours on one screen
(three producers of one key collapse to one row at the FIRST site's line; a file can hold BOTH the bare
and the spelled key for one member and one source; and a typed METHOD parameter's read and a typed
CLOSURE parameter's read of the same member are ONE key, so the closure's retargeted row is dropped as a
duplicate and contributes only the line it happens to be walked at), and two mutants re-break them
separately — `dart/dedup-multiplicity-regression` (re-emits the collapsed row, caught by the `equals: 1`
count with the line pin deliberately left satisfied) and `dart/dedup-first-producer-line-lost` (keeps the
SECOND producer, so the count stays 1 and only the `line_number` pin fails). Both are CAUGHT, each by
`dart/dedup-first-producer` alone. `run-fixtures --lang dart` is now **32/0**.

**AND THE RUN FOUND A PIN THAT COULD NO LONGER FIRE, which is the same defect one layer up.**
`dart/representation-field-decl-line` — the M60 revert that puts the wrapped representation field's
`contains` edge back on the declaration node's line — was reading as a SURVIVOR (0 → 0 failures): the
2026-10-08 contains-qualification round retargeted that fixture's row to the published `Wrapped.inner$`
spelling and moved the expectation's forbid with it, **saying in its own note that leaving the forbid on
the old spelling would have made it unfireable** — and then did not move the mutant, which still matched
the bare `inner$`. A mutation pin that matches nothing reads as a green suite on the exact line contract
it was built for. Retargeted to `Wrapped.inner$`, it is CAUGHT by `dart/extension-type`, and the dart-only
mutation run is **48 caught / 0 survived**.
### The store lever, PRICED — and the measurement says the receiver cut is not where it lands

The residual table above ends with its own to-do: *"What would firm these numbers: `--all` … and the
STORE read as the member index — which turns 'type declared elsewhere' (31.3 %) from an upper bound into
a measured bind/unbind count."* This section is that measurement, and it produces one number nobody was
looking for.

**FIRST, WHAT THE CODE SAYS, because the measurement only means something against it.** Every fact here
is a citation, not a reading of intent:

```
the index is consulted in EXACTLY ONE branch   `qualifiedTarget` (real-dart-analyzer.ts:2412-2461),
                                               and only at :2459 — after `visibleTypes.has(ownerText)`
                                               was TRUE and the IN-FILE ancestry walk
                                               (`declaringOwner`, :2357) named nothing.
what it reads there                            `indexDeclares` (:2344-2349) reads
                                               `projectIndex.typeMembers` — the DECLARED map. The
                                               transitively CLOSED map `buildResolutionTables`
                                               builds is a different field (`__closedMembers`,
                                               project-index.ts:1051) and this branch does not read it.
supplying an index MOVES rows between branches `visibleTypes` (:2213-2222) is file types PLUS index
                                               types, so an owner that was capitalized-and-unseen
                                               can become visible and take the ancestry branch.
                                               Filling the gap and re-labelling it are the same act.
and it IS supplied for `.dart`, since commit 888ca7b87
                                               `PROJECT_INDEX_EXTENSIONS` carries `".dart": "dart"`,
                                               `wasmByLang` carries the dart wasm and `specByLang`
                                               carries `DART_DECLARATION_SPEC`, so production's
                                               `pool-worker.ts parse_batch` passes exactly the
                                               `{ projectIndex }` this lane's gates pass. THIS
                                               PARAGRAPH SAID THE OPPOSITE AND WAS TRUE WHEN WRITTEN:
                                               the wiring was missing in all three tables (the spec
                                               existed and the analyzer read it — nothing supplied
                                               it), which is why the A/B below was measured at all.
                                               Commit 888ca7b87 is that measurement's outcome, not a
                                               later unrelated change.
```

**A HISTORICAL STATEMENT THIS SECTION USED TO MAKE, AND WHY IT IS GONE.** It cited
`archive/docs-pre-consolidation/analyzers-HANDOFF.md` §5hh (the page has since been removed from the
tree, so the quotation below is the only surviving copy of it here) — *"PRODUCTION INDEXES `.sol` AND `.fs`, AND
DART'S SPEC IS UNREACHABLE … there is no `.dart` entry that reaches it"* — as a still-standing fact, and
then used it to explain why `project-index-effect.ts` was written with the premise *"Production does
[pass a `{ projectIndex }`]"*. §5hh was right about the code it read and is now WRONG about the code in
the tree: the entry, the wasm and the spec are all wired, and the production indexer was verified
end-to-end on the wiring commit. The measurement below is retained unchanged, because it is the
measurement the wiring rests on — only its frame changes: A is the INDEX-LESS arm (what production did
BEFORE 888ca7b87, and what any caller that omits the index still gets), B is the index arm production now
takes.

**MEASUREMENT — `project-index-effect.ts dart-http`, 333 admitted `.dart` files, same files in the same
order in one process; A = no context (the pre-wiring production arm), B = the `DART_DECLARATION_SPEC`
index the lane's own gates build (the arm production now takes). Index built: 333 files, 0 damaged, 380 types, 283 with members. Run twice: the tables
below are byte-identical both times.**

```
type            A edges  A unres  B edges  B unres  Δ resolved
calls           4855     2815     4833     2728     8
contains        2595     0        2595     0        0
exports         103      2        103      2        0
extends         212      123      212      123      0
implements      126      64       126      64       0
imports         1303     691      1303     691      0
instantiates    1019     476      1019     476      0
overrides       326      191      210      18       57
references      476      0        1227     0        740
uses            8377     5284     8345     5233     -62
TOTAL           19392    9646     19973    9335     743
```

and the table the store-as-member-index question is actually about — the instrument grew it this round,
because the first table answers "what does the index change for the lane" and the store lever is a
question about ONE cause and one branch of `qualifiedTarget`:

```
receiverCause                 A rows  A res  A unres B rows  B res  B unres Δ resolved
(qualified)                   11983   6177   5274    13343   7486   5273    1309
libraryScopeCallee            17      17     0       17      17     0       0
receiverMemberOutsideRun      223     136    52      658     252    222     116
receiverTypeUnknown           2539    362    1039    2528    360    1038    -2
receiverUnnamed               1977    276    1347    1972    274    1347    -2
spelled:baseBeyondRunScope    2653    678    1934    1455    0      1455    -678
```

**THE ROW THAT MATTERS IS THE THIRD ONE, AND IT GOES THE WRONG WAY.** The cell the residual table sizes
the store lever from — `receiverMemberOutsideRun`, "the enclosing type does not declare it:
heritage/INDEX" — holds **223** rows in arm A. Supplying the index RESOLVES **116** of them and creates
**435** new ones: the index makes more owner types *visible* than it answers, and every newly-visible
owner whose member the index's DECLARED `typeMembers` does not carry lands in this same cell, bare. Read
as a rate, the store-as-member-index buys **0.27** resolved rows per row it creates here — and on the
second repository it is **0.19** (193 resolved against 1,016 created), so this is the direction, not one
repository's accident. The missing piece is not data, it is the READ: `declaringOwner` walks this file's
heritage and nothing else, so an index that knows `Owner extends Base` in another file still cannot name
`Base` as the declarer — and `indexDeclares` consults the declared map, where an inherited member does
not appear.

**WHERE THE INDEX ACTUALLY PAYS, on this repository, is two other passes.** `references` 476 → 1,227
edges, +740 resolved. The mechanism is one line of `collectTypeMention`
(`real-dart-analyzer.ts:3487`): `if (!visibleTypes.has(name)) return` — a type MENTION publishes only
when the mentioned name binds to a type the run can point at, so without an index every mention of a
type declared in another file of the same project is DROPPED. The analyzer already knows this and says so
on the edge it does publish: `metadata.isIndexResolved: !fileTypes.has(name)` is a marker whose `true`
value can only be produced by a run that has an index, so the added class is self-labelling. That is the
SAME species of loss as DARTD16's cross-file overrides, in the class whose 44,181 ambiguous rows joined
the contract row this round — and it makes the contract row's `references` figure (73,561 edges,
corpus-wide, at HEAD) a FLOOR rather than a count of what the pass can produce. And `overrides` 326 →
210 edges with unresolved 191 → 18: the cross-file path (`companionForPass2`) turns guesses into checked
edges. Both are bigger than every receiver-cause cell move combined, and neither is the reason one would
add the entry.

**THE SECOND REPOSITORY, `riverpod` (1,295 files, 1,634 types in the index), measured the same way:**

```
type            A edges  A unres  B edges  B unres  Δ resolved
calls           12251    3676     12071    3283     -68
contains        18208    0        18208    0        0
exports         53       4        53       4        0
extends         4647     1297     4647     1297     0
implements      244      29       244      29       0
imports         4215     1630     4215     1630     0
instantiates    6363     2103     6363     2103     0
overrides       7903     4832     5550     2175     275
references      3520     0        8774     0        4264
uses            22536    11272    22372    11003    -108
TOTAL           79940    24843    82497    21524    4363

receiverCause                 A rows  A res  A unres B rows  B res  B unres Δ resolved
(qualified)                   56034   19639  16035   66730   27870  17267    8231
libraryScopeCallee            1171    198    0       1171    198    0       0
receiverMemberOutsideRun      2660    945    162     3676    1138   234      193
receiverTypeUnknown           6481    858    1162    6317    845    1160     -13
receiverUnnamed               3325    484    1542    3281    476    1541     -8
spelled:baseBeyondRunScope    10269   4040   5942    1322    0      1322    -4040
```

The two repositories agree on every direction and on which cells move: `references` is the pass the index
pays for (here 3,520 → 8,774 edges, +4,264 resolved — the index more than DOUBLES the class), the
override pass trades guesses for checks (7,903 → 5,550 edges, unresolved 4,832 → 2,175), `calls` and
`uses` both go slightly NEGATIVE as spelled rows replace bare ones that used to resolve, and
`receiverMemberOutsideRun` grows while barely resolving. The two receiver questions the index cannot
touch — `receiverTypeUnknown` and `receiverUnnamed` — move by −13 and −8 of 6,481 and 3,325, which is
what a control is supposed to look like.

**WHAT THIS DOES NOT SAY.** Two repositories are measured (333 and 1,295 files, ~4.8 % of the population
between them); the corpus is dominated by `dart-sdk` and `flutter-packages`, so these shares are not
corpus shares and no scaling to 33,738 is claimed. The instrument's resolution rule is its own
(`decls === 1` over the names and qualified names it collects), so its `resolved` column is comparable
between its two arms and not to the gate's. The strict controls are the two receiver rows the index
cannot answer (`receiverTypeUnknown`, `receiverUnnamed`), which barely move on either repository; the
`(qualified)` row moves a lot, and that is the index doing its job rather than a control failure. And the
corpus-scale version of this table needs a whole-corpus dart index (25,734 files of `dart-sdk` alone) —
the two-repo A/B is what is available now, and the cell's corpus size stays the sample-scaled estimate
the residual table already labels as one.
### TWO WAYS TO REPAIR THE STORE READ, PRICED — and one of them is a TRAP

The section above ends on a claim about the READ: the store lever's cell grows because `declaringOwner`
walks this file's heritage and nothing else, while `indexDeclares` consults the DECLARED map
(`projectIndex.typeMembers`) and never the inheritance-closed map (`__closedMembers`, which
`buildResolutionTables` attaches). That claim was code-cited and is now MEASURED, and the measurement
kills the obvious fix.

**Both candidates were measured by repairing ONE READ in the analyzer and nothing else** (temporary
edits, reverted immediately; the file's digest is verified `dc7b55e4099c4107…` after each run, and the
instrument reproduces its own baseline byte-for-byte — dart-http arm B `receiverMemberOutsideRun`
223 → 658 rows, Δ resolved 116, exactly the number the table above carries). The instrument gained one
prep for this: it calls `buildResolutionTables` so the closed map EXISTS before either read is asked
(408 closed types against 380 declared on dart-http), because comparing a read against missing data
would price nothing.

```
READ A — the CLOSED map (`__closedMembers`): "does this type EXPOSE the member, inherited or not"
READ B — the DECLARING BASE (`typeBases` walk + `typeMembers`): "which base DECLARES it" (Base.member)
```

**dart-http, 333 files, arm B (the index) before → after each repair.** The right-hand column is the
instrument's TOTAL resolution over the whole cut table (every `receiverCause` bucket), because a row
that leaves the cell can land in any bucket and only the total says whether the lane gained or lost:

| | cut cell ROWS | cell RESOLVED | `(qualified)` RESOLVED | `(qualified)` UNRESOLVED | TOTAL Δ resolved |
|---|---|---|---|---|---|
| declared read (today) | 658 | 252 | 7,486 | 5,273 | 743 |
| **closed map** | **589** (−69) | 247 (−5) | 7,488 (+2) | **5,348 (+75)** | **740 (−3)** |
| **declaring base** | **589** (−69) | 247 (−5) | **7,557 (+71)** | 5,273 (**±0**) | **809 (+66)** |

**READ A IS A NAMING TRAP, and the two rows beside each other are the whole argument.** It empties the
cell by the same 69 rows as READ B — the closed map does answer "this type has the member" — and then
SPELLS the target `Subclass.member`, a name **the store does not hold**: the declaration is
`Base.member`, and no symbol answers `Subclass.member`. So those rows leave the honest "member outside
the run, and here is why" bucket and become spelled claims that resolve to nothing: **+2 resolved
against +75 unresolved, and the cut table's total resolution FALLS 743 → 740.** The lane's numbers get
WORSE — a cut cause disappears from rows that still failed, which is the one outcome this lane's
contract exists to prevent — and a `baseBeyondRunScope` claim is exactly what those rows no longer
carry.

**READ B RESOLVES 66 OF THE SAME 69 ROWS AND CREATES NO UNRESOLVED EDGE AT ALL.** `(qualified)`
unresolved does not move by one row (5,273 → 5,273), `spelled:baseBeyondRunScope` does not move (1,455
both), and the gain lands where it should: `calls` Δ resolved 8 → 53, `uses` −62 → −41, for a cut-table
total of **743 → 809 (+66)** — the mirror image of READ A's −3 on the same 69 rows. The mechanism is the
one Dart itself uses — a member is addressable through the type that inherits it, but the DECLARATION is
what a qualified name names — so naming the base names a symbol that exists.

**And it is not one repository's accident. `riverpod`, 1,295 files, the same two edits:** READ B takes
`receiverMemberOutsideRun` from 3,676 → 3,467 rows (−209), `(qualified)` resolved 27,870 → 28,069, and
the cut table's total Δ resolved 4,363 → 4,551 (**+188**) with `(qualified)` unresolved unchanged at
17,267 and the cell's own unresolved unchanged at 234 — the same direction, the same sign on both
unresolved columns, no new unresolved row anywhere. The two controls also hold: `receiverTypeUnknown`
and `receiverUnnamed` move by −12/−8 and −2/−2, which is the noise a receiver question the index cannot
reach should show.

**WHAT THIS DOES NOT SAY.** (1) READ B is a MEASURED CANDIDATE, not a shipped change — the analyzer at
HEAD is unchanged (`dc7b55e4…`), the edit was reverted after each run, and nothing here touches the
gate's numbers. It is also MEASURED INERT WITHOUT AN INDEX, which is the property that makes it cheap to
ship: with the edit applied, `run-fixtures --lang dart` is **32/0 and the baseline gate reports no
regressions** — the fixture path supplies no project index, so every existing pin is untouched and the
fix's entire effect is gated on the entry existing. A candidate that cannot move a per-file reading is a
candidate that cannot break one. (2) Two repositories, 1,628 files, ~4.8 % of the population; the corpus is dominated by
`dart-sdk` and `flutter-packages`, and no scaling to 33,738 is claimed. (3) The instrument's resolution
rule is its own (`decls === 1` over the names it collects), so its columns are comparable between its
arms and not to the gate's. (4) A production version of READ B needs the index to be SUPPLIED first,
which is the `.dart` entry §5hh says is absent — so this is the value of the entry's second-order
effect, on top of the `references` and override winnings the section above prices, not a standalone
change. (5) And the comment at `real-dart-analyzer.ts:2343` still describes `indexDeclares` as "the same
read the override pass makes (`buildResolutionTables`' `typeMembers`)" — the override pass reads the
tables that function RETURNS (`memberOwners`/`allMembers`); `typeMembers` is the index's own declared
map. Reported, not edited: this round's receipts pin the analyzer blob, and a comment-only edit would
move that digest for no measured gain.
