# scala.md

## Language

- Analyzer file: `src/ast/real-scala-analyzer.ts`
- Parser: `tree-sitter-scala` **v0.26.2** (WASM in `wasm/tree-sitter-scala.wasm`, rebuilt with `tree-sitter-cli 0.22.6` for the web-tree-sitter `env`-import ABI; also mirrored to `~/.bb/wasm`)
- Language detection: extension `.scala` / `.sbt` → `language-detection.ts`
- Wired in: `engine.ts getAnalyzer` → `RealScalaAnalyzer`

### Grammar upgrade (M12.05)

The previously wired tree-sitter-scala grammar failed on **90.7%** of the
scala3 compiler corpus (272/300 files): it cannot parse core Scala 2
constructs — `match` expressions, `for` comprehensions, `sealed trait`,
`private val` constructor params — nor any Scala 3 construct (`enum`,
`extension`, `given`, `opaque type`, `import x as y`, `import a.b.*`,
`derives`). tree-sitter-scala **v0.26.2** (released 2026-08-11) parses the
full construct matrix with zero errors and is a strict superset of the old
grammar's surface: the analyzer's output on the M11 `ScalaService.scala`
fixture is byte-identical on both. Corpus impact: 0/400 sample files with
grammar errors (was 90.7%). Built with `tree-sitter-cli 0.22.6` because
newer CLI versions emit WASI imports that web-tree-sitter cannot satisfy;
the 0.22.6 build imports only `env` functions (like every other wired
grammar) and loads through the engine's real `getParser` path.

## Symbol contract

| Field | Supported? | How extracted (AST node/field) |
| --- | --- | --- |
| name | ✅ | `class_definition`/`trait_definition`/`object_definition`/`enum_definition`/`function_definition`/`function_declaration`/`val_definition`/`var_definition`/`type_definition` → `name` field (identifier / type_identifier); enum cases → `simple_enum_case`/`full_enum_case` identifier; given → explicit name or `given_<line>` (anonymous) |
| kind | ✅ | class → Class, trait → Interface, object → Module, enum → Enum, enum case → EnumMember, def in type → Method, top-level/extension def → Function, `val` → Constant, `var` → Variable, val/var constructor param → Property, primary constructor → Constructor, `type` → Type, given → Constant (`isGiven`) |
| qualified/container name | ✅ | `id` = parent chain + name; `parent` = enclosing symbol name |
| ownerName / ownerKind | ✅ | enclosing type symbol (class/trait/object/enum/given); top-level declarations have no owner (never self-contained) |
| range (start/end line + column) | ✅ | `startPosition`/`endPosition` (1-based lines, 0-based columns — same as Java/Kotlin) |
| parameters | ✅ | `parameters` → `parameter` → `name` field + `type` field; class params → `class_parameters` → `class_parameter` (name + type); implicit flag from `implicit` child |
| returnType / type | ✅ | `return_type`/`type` field on function/val/var; class param `type` field |
| documentation/comments | ❌ (not extracted) | non-goal for M12.05 (matching Java/Kotlin fixture contract) |
| complexity metrics | ✅ | cyclomatic on `if`/`while`/`do_while`/`match`/`for`/`try`; `complexity` = symbols × 1.5 |
| syntax errors | ✅ | ERROR/MISSING nodes pushed as warning `ParseError` (never silently dropped) |
| decorators/attributes | ✅ | `annotation` nodes → pattern flags + detected frameworks (Play/Akka/Spark from imports) |

## Relationship ontology

| Relationship type | Emitted? | How resolved | Confidence model |
| --- | --- | --- | --- |
| calls | ✅ | `call_expression` → `function` field; `field_expression` → leaf identifier (`obj.method` → method); source = enclosing function/method; **exactly one pass** (the old analyzer invoked `handleCall` twice, emitting every call edge duplicated) | 0.9 |
| extends | ✅ | `extends_clause` → first type child (type_identifier / generic_type) — v0.26.2 has direct children (no `compound_type` wrapper). ★ 2026-10-21 — **the analyzer now reads THROUGH an `annotated_type`**: `extends AnyRef @MyAnnotation(...)` names the supertype `AnyRef`, and the annotation is a MODIFIER on the type, not the type. MEASURED over the admitted population with the lane's heritage blind-spot probe: 35 `extends_clause` clauses name a REAL supertype only through an `annotated_type` (22 whose only direct named child is one, 13 with two) and EVERY ONE OF THEM PUBLISHED NO EDGE before the fix. Rung R3 — `annotated_type` is already a named node type of the pinned build, so no grammar change is taken. Fixture `validation/m14/fixtures/scala/annotated-supertype.*`; RED PROOF `script/m14/scala-implements-red-proof.ts` (1/5 asserted rows without the change, 5/5 with it) | 1.0 |
| implements | ✅ | **`self_type` → the type named after the `:`** — Scala's conformance-without-composition (`this: Logging =>` says the declaring trait can only exist as part of something that IS a Logging). Rung R3 (2026-10-21): the construct is already expressible in the wired grammar (`self_type` is a named node type of the pinned build), so NO grammar change is taken. The `extends_clause`'s later positions are **`mixes_in`**, not `implements` (Fleet MIXIN RULING 2026-10-19, option (b)). A self type with no `:` binds a NAME and publishes nothing; a type ARGUMENT is not descended into; a structural type names no target; an X → X row publishes nothing (the information test — the corpus decides it: `transparent trait Pure extends Any: this: Pure =>` names itself). Measured over the admitted population: 1,017 self-type sites in 636 files, 669 of them carrying a required type. Fixture `validation/m14/fixtures/scala/self-type-implements.*`; RED PROOF `script/m14/scala-implements-red-proof.ts` (0 rows without the emission block, 6 with it) | 1.0 |
| instantiates | ✅ | `instance_expression` (`new Type(...)` — v0.26.2 models constructors as `type_identifier` + `arguments`, NOT a wrapped `call_expression`) and capitalized companion-apply calls (`Point(...)`, `Map(...)`) → Instantiates instead of Calls (Kotlin contract) | 0.7–0.9 |
| mixes_in | ✅ | **Fleet MIXIN RULING (2026-10-19, Lead) — IMPLEMENTED.** In a supertype list, position 0 is the single supertype and publishes `extends`; **every position ≥ 1 is MIXIN COMPOSITION and publishes `mixes_in`**, the canonical value for `class A with M` (Ruby `include`/`extend`/`prepend`, Dart `with`, Scala `with`). One row per mixin: source = the declaring type, target = the mixin's name, `line_number` = the parent's OWN line (M59 #825), `metadata.isTrait: i > 0` — so the mixin rows are self-describing and a reader never has to re-derive which row was position 0. **It is NOT `implements` conformance**: the `implements` value is ruled NOT-APPLICABLE for scala, and the false-negative-if-conformance-without-composition falsifier is MEASURED and recorded in §2.2 and the `implements` row below (the `self_type` census: 1,017 sites in 636 files, 669 carrying a required type — `validation/m14/measurements/scala-construct-census.json`); the `SCALA-CENSUS.md` this sentence used to cite was never committed. FOUR emission sites, one per handler — `handleClass` (`real-scala-analyzer.ts:3601`), `handleObject` (`:3681`), `handleTrait` (`:3742`), `handleEnum` (`:3790`) — and **the object handler is the one place the line is the CLAUSE's opening line rather than the parent's own** (`extendsClause.startPosition.row + 1`), measured on a probe: `object O extends Base\n  with Mixin` publishes `mixes_in O -> Mixin` on the clause's line, not Mixin's. Fixtures `validation/m14/fixtures/scala/mixin-class-with.*`, `mixin-object-enum.*`, `mixin-trait-extends-trait.*`. Measured over the whole admitted population — the numbers ARE the committed instrument's own `types.mixes_in` row (`validation/m14/instruments/scala/incoming-declaration.json`: `{edges 5742, resolved 4556, ambiguous 781, otherUnresolved 399, external 6}`), which is the authoritative transcription; the `scala-arm-whole-2026-10-23.txt` this sentence used to cite was NEVER committed (`git log --all` for it is empty) and a citation to an artifact that does not exist presents a measurement as checkable when it is not | 1.0 — explicit structural confidence: the `with` list is a grammar field, so a position ≥ 1 naming a type is a token fact. Written literally (`confidence: 1.0`) rather than left `undefined` for the classifier to default, because downstream filters at ≥ 0.7 read the field directly |
| uses | ✅ | two producers, both 0.9: an identifier/field READ in expression position (`relationshipType: "expression_use"`) and an `extension (x: T)` receiver TYPE (`scala_extension_method`, `isExtension: true` — measured over 400 files: scala3's 131 extension blocks hold 648 defs, and this gate published 237 of them before the receiver edge landed). This row read "❌ (not emitted)" until 2026-10-16, and its reason was true of the defect it described, not of the kind: what was removed is the old analyzer leaking PARAMETER NAMES as `uses` targets. Writes are still refused — an assignment LHS (`=` and the compound-assign ops) is a write, not a read, while the RHS of `h.value = h.value + 1` still emits; `_` is refused as a target (`*`/`?` are legal method names and still emit) | 0.9 |
| imports | ✅ | `import_declaration` → identifier chain + `namespace_selectors` / `namespace_wildcard` / `as_renamed_identifier` → module path + specifiers | — |
| exports | ✅ | **TWO producers, SIX emission sites.** (a) the FILE SURFACE: non-private top-level classes/traits/objects/enums/functions, from `(file)` with `metadata.isScalaExport`; (b) the Scala 3 `export` CLAUSE: `export a.b.{C, D => Renamed}` / `export a.b.*`, from the declaring type with `metadata.isExportClause` + `exportKind` (`named`/`renamed`/`all_members`). MEASURED on the committed instrument: **57,557 edges, 57,136 resolved (99.3%)**, 246 ambiguous, 174 unresolved, 1 external. Fixtures `validation/m14/fixtures/scala/incoming-scala-export-surface.*`, `exports-surface.*`, `export-clause.*` | 1.0 explicit / 0.65 wildcard |
| overrides | ✅ | `override` modifier + enclosing class supertypes. **THE TARGET IS THE MEMBER NAME, NOT `Owner.member`** (SDJ-14, 2026-11-29). Source stays `Owner.member`; target is the bare leaf via `localEdgeName` (`override-context.ts:175`) and the declaring ancestor travels in `metadata.declaringType`. Three emission sites (1045, 1084, 1108), all `target: localEdgeName(s.name)`. The declaring parent is found by `findDeclaringAncestor` — a signature-exact in-file walk (tier `exact-in-file`, confidence 1.0) — with a companion-index tier where context exists, else the deterministic first-supertype GUESS (confidence 0.5). **THE SPELLING WAS THE WHOLE OF THE LANE'S ZERO COLUMN**: it published 15,601 edges and resolved 0, because a declaration is keyed by its own name and its container-chain `qualifiedName`, never `DeclaringType.member`. Fixed -> 1,415/1,415 on a 729-file arm. **`resolved` IS NOT ancestor-correctness**: the measured split is **1,110 ancestor-verified (78.4%) / 305 self-bound (21.6%)**, all 888 `exact-in-file` rows being ancestor-verified by construction and the self-bound residue being entirely the guess tiers (external JDK ancestors like `ThreadLocal`/`Thread`/`ClassValue`, inherited `equals`/`hashCode` from `Any`). Per-file only — no project index, so an ancestor in another file reads self-bound; 305 is a CEILING | 1.0 exact / 0.9 companion / 0.5 guess |
| references | ✅ | **THE LANE'S LARGEST TYPE**: 322,518 edges, 70,275 resolved. Producers: the declared-TYPE walk (`type_identifier`/`stable_type_identifier` in parameter, return, extends, self-type and `@throws` positions, `metadata.relationshipType`), plus expression-position type uses. **SDJ-15 (2026-11-29) closed the type-parameter class**: a type parameter was recorded only as a STRING in `symbol.metadata.typeParameters` while these edges were emitted TO those strings, so every `references -> A` named a declaration nothing could answer — now published as `SymbolKind.Type` with the name kept BARE (java's `emitJavaTypeParameterSymbols` precedent), moving cats-effect **3,402 -> 7,365 resolved with the edge count unchanged**. **SDJ-17 removed 230 fabricated rows** whose target was the kind-projector placeholder `*` (see the per-type notes below). The four-class census and the 56-row remainder are in `validation/m14/verification/SCALA-REVIEW-2026-11-29.md` §2.2 | 0.9 |
| contains | ✅ | owner → owned members via `ownerName` only (top-level declarations never self-contain) | 1.0 |
| depends | ❌ **NEVER EMITTED — and this row claimed ✅ until 2026-11-29** | The old text read "imports → References", naming an alias `types.ts` REMOVED (`DependsOn = "references"` was deleted 2026-10-17 as the one member name that meant `references` in one enum and `depends_on` in another). SCALA EMITS NO `depends` EDGE — `grep -c "RelationshipType.Depends"` returns **0 across the whole fleet**, so this is a FLEET-LEVEL absence rather than a scala gap: the value is declared in the vocabulary and implemented by no analyzer. The row is corrected rather than deleted because a reader who greps for `depends` should find the verdict with the reason, not an absence they have to re-derive | — |
| field_access | ❌ (not emitted) | property accesses covered at call level; not materialized as separate edges in M12.05 | — || decorates | ✅ **WAS A MISSING EMITTER — FIXED 2026-11-29 (SDJ-20)** | The instrument read `0 edges` for a construct the analyzer had been READING for years: `collectAnnotations` puts `@tailrec`/`@deprecated`/`@Benchmark` on `symbol.decorators` and `metadata.annotations`, so **the payload carried the data while no edge did**. Three measurements prove it was the missing-emitter case rather than an absence: the grammar HAS the `annotation` node type (`validation/m14/measurements/scala-grammar-inventory.json`, 189 named of 455); the payload already carried them; and the construct is common — **359 declarations carry at least one annotation on cats-effect alone** (`@Benchmark` 83, `@tailrec` 56, `@deprecated` 51, `@static` 42, `@inline` 39, `@Param` 26 — `validation/m14/measurements/scala-decorates-census-2026-11-29.txt`). Emitted as the FLEET's direction (`types.ts`: source = the DECORATED declaration, target = the DECORATOR), matching python `:6991` and javascript `:2953`. The target is the SHORT name so the edge and the `decorators` payload cannot disagree about one annotation. Arm: **0 → 416 edges**. Fixture `validation/m14/fixtures/scala/decorates.*`; mutant `scala/decorates-emitter-drop` CAUGHT. **The 343 unresolved targets are external annotation vocabulary (`Benchmark`, `tailrec`, `deprecated`, `static`, `inline`, `Param`, `State`) and are NOT claimed — that needs its own census and falsifier** | 1.0 — an annotation is a grammar field, so "this declaration carries this annotation" is a token fact |
| platform-name claim (SDJ-19) | ✅ **EMITTED, `strict-absent` — 3,023 rows certified, both invariants held** | The 16 BARE primitive spellings (`Unit`, `Int`, `Long`, `Throwable`, `Boolean`, `String`, `Any`, `Nothing`, `Byte`, `AnyRef`, `Double`, `Short`, `Float`, `Char`, `AnyVal`, `Null`) are certified external through a CLOSED list, not a pattern. **Census: 2,865 non-resolved `references` rows name one of them on cats-effect and the project declares NONE of them.** This is a DIFFERENT mechanism from the `scala` ROOT (refused, see below): a bare `Int` cannot be a project declaration, whereas scala3 declares `package scala.*` in 1,001 files. The `strict-absent` marker is the safety — `incoming-rule.ts:2145` honours the claim ONLY where the run declares nothing, so **it can only replace an unresolved row with a verified external one and has no direction in which it can displace a resolution**. MEASURED after the change (cats-effect): edges 17,772 **invariant**, resolved 7,365 **invariant**, extOK 0 → **3,023**, extFAIL **0**, unresolved 7,979 → 4,956. Fixture each way; mutant proves the list cannot swallow a declared name |
| stdlib external disposition (SDJ-21) | ✅ **EMITTED 2026-12-13 — `isExternalTarget` on the RELATIONSHIP, 204 rows change class on the scala store** | The scala store (`.tmp-small-langs/bb-data-scala`, 281 files, `complete`) holds **4,962 GAP rows** — NULL target, no `bindingPolicy`, no `isExternalTarget`, no `externalReason` — and the lane's own P1 census attributes 96% of them to the standard library. **The decision was measured and the DISPOSITION was never published**: `target_basis` is a generated column testing exactly `$.isExternalTarget` (`schema-ddl.ts:139`), so a known external and a broken edge were the same row. The two existing claim passes (`certifyJvmPlatformTargets`, `certifyScalaPlatformBareTypes`) publish `metadata.languageNamespace`, which that column never reads — measured, **0 of the 4,962 GAP rows carry it**: the mechanism existed and reached none of the rows it was built for. `certifyScalaStdlibExternals` now stamps `isExternalTarget: true` + `externalReason: "scala-stdlib"` + `externalProof` at the emission site. **The rule is an FQN PREFIX TEST, not “looks standard”, and the difference is measured**: the brief allowed a bare name on the Predef/AnyVal surface, but of this store's 4,384 bare GAP targets the uppercase-initial population is dominated by THIRD-PARTY names — `Matchers`/`Specification`/`AnyWordSpec` (ScalaTest), `JValue`/`JField`/`JObject` (json4s), `ServerConnector`/`CloseableHttpClient` (Jetty/Apache HC), `CacheBuilder` (Guava) — so that arm would relabel real unresolved dependencies as proven externals. The bare arm stays with the closed audited SDJ-19 list. Arm taken: dotted + root in `scala`/`java`/`javax`/`sun`. **Measured reach: 204 of 4,962 rows (4.1%)** — 97 `references`, 106 `imports`, 1 `instantiates`; guards 3 (own module under the root) and 4 (file declares the target) refuse **0** rows, i.e. the arm is clean on this store. **Residual risk stated, not hidden**: SDJ-16 refused `scala` as a *namespace* claim because scala3 declares `package scala.*`; this writes a different channel that excludes a row from later resolution arms. Bounded by: this store declares 0 symbols under `scala.*`/`java.*`/`javax.*`; guards 3+4 refuse the self-declaring file; `externalReason` makes the class countable. Verification: `validation/second-lanes/scala/verify-stdlib-external.ts`, 3 checks each with a positive control — exit 1 on revert, exit 0 restored ⚠ **PROVENANCE OF THIS ROW'S NUMBERS (corrected 2026-12-15): every count here is a **281-file** store reading, NOT a rate on the population denominator.** The store of record now holds **912,818 edges over 18,503 scala-family files**, and on THAT population the same pass's own disposition is measured in the ARM 3/ARM 4 section below: **5,806 rows carried a bound target while stamped `isExternalTarget` pre-p5** (now **3,947 store-wide, 0 in scala source files** after the lane-owned p5 pass closed the class; the remainder belong to java/css/javascript sources) — the exact contradiction this pass was built to prevent, which was live until p5 because the binding arms do not test the claim. The 204-row / 4.1% reach is a 281-file figure and must never be quoted as the pass's population reach. | 1.0 — the target's own spelling carries the namespace root, and no project declaration bears the qualified spelling (measured 0) |
| JVM-namespace promotion (SDJ-22) | ✅ **FIXED 2026-12-14 — guard 5 was suppressing the lane's OWN predecessor claim; 4,200 GAP rows become visible** | **A wrong-key defect produced by ORDERING, not by a misnamed key — and it is the seventh instance of this campaign's recurring class.** `certifyJvmPlatformTargets` certifies a dotted target rooted at `java`/`javax`/`sun` and publishes the decision as `metadata.languageNamespace`. `certifyScalaStdlibExternals` is the pass that publishes the spelling the store actually scores (`target_basis` tests exactly `$.isExternalTarget`, `schema-ddl.ts:136-144`) — and it runs AFTER the JVM pass, while its guard 5 skips any edge carrying a key in `SCALA_CLAIM_KEYS_ON_EDGE`. `languageNamespace` is one of those keys, so **the JVM pass's own claim suppressed the pass that would have made it readable**: the lane certified `java.util.Date` external and then left it in the GAP. Measured on the large scala store (18,503 scala files, 912,818 edges): **2,190 GAP `references` rows carry `languageNamespace` with a `java`/`javax`/`sun` root** (2,166 `java`, 19 `javax`, 5 `sun`). **Fix**: guard 5 no longer counts the JVM pass's own FQN-platform claim as foreign (`isJvmPlatformNamespaceClaim`) — narrow by construction: the `languageNamespacePolicy` marker is absent (the bare pass always writes it), the value is an array, the target's own root is a platform root, and the claim names a platform root. A claim from ANY other spelling stays foreign (`localBinding`, `importProjectFile`, `importOutsideProject`, bare-type `languageNamespace`), and a `scala.*` claim is NOT adopted because the JVM pass never writes one. **Measured reach, simulated on the store: 4,200 rows** — 2,190 `references`, 1,620 `imports`, 273 `instantiates`, 110 `extends`, 6 `mixes_in`, 1 `exports`. **Laundering risk measured at ZERO**: of the 440 distinct promotable targets, **0** name a qualified spelling the corpus declares, and the corpus declares `java`/`javax`/`sun` symbols only in `tests/pos/t8367.scala` (`package java.lang` + `class Throwable`), which guards 3/4 refuse. Verification: `validation/second-lanes/scala/verify-jvm-namespace-promotion.ts`, 4 checks each with a positive control, **including the required CONTROL that a project-declared name (`class Date`) is NOT swept in** — exit 1 on revert (4 failures, each naming a row that carries `languageNamespace:["java","javax","sun"]` while the store reads `unresolved`), exit 0 restored. SDJ-21's lane re-run GREEN. `npx tsc --noEmit` exit 0 | 1.0 — the JVM pass already proved the FQN root; this pass only re-publishes that same decision in the spelling the store reads, and every guard of the original pass still runs |
| renders | ❌ **NO EMITTER EXISTS — and `REAL ABSENCE` was the wrong name for it (corrected 2026-12-04)** | The fleet has 8 `renders` emitters (kotlin, swift, javascript, rust, dart, elixir, csharp, go) and scala has none, so this was the missing-emitter question — and the answer is that the corpus barely exercises the construct. MEASURED over the whole 19,182-file corpus: `Laminar` 0, `scala.js.react` 0, `play.twirl` 0, `twirl` 0, `scalatags` **1** (a dependency-resolver case in `scala3/repl/src/dotty/tools/repl/DependencyResolver.scala`, not rendering code), `scalajs.dom` **13 files** and `org.scalajs` **35**. The `scaladoc-js` module is where it is real: **22 `.scala` files** holding **4 `def toHTML`/`toHTMLError` declarations, ALL FOUR IN ONE FILE** (`searchbar/SearchbarComponent.scala:25,59,85,203`), and each one builds DOM elements (`createElement`/`appendChild`/`innerHTML`) rather than naming another component — so the `renders` shape the vocabulary defines (*source = the rendering symbol, target = the RENDERED COMPONENT*) has **no referent here**: there is no component-to-component edge to publish, in a population of 19,182 files. **An emitter that cannot fire on the corpus is an emitter nobody can verify, so none is built.** A future corpus with Laminar or scalatags code would need one; this one does not. ⚠ **BUT NONE OF THAT MAKES IT INEXPRESSIBLE, and the ruling was corrected on 2026-12-04**: scala's own grammar carries `xml_element`, `template_body` and 8 more candidate nodes, so clause 6's refuter REFUTES a `notExpressible` claim here, and `grep -c 'RelationshipType.Renders' src/ast/real-scala-analyzer.ts` returns 0 — **the emitter is missing, not the construct.** The ruled verdict is `produced`, measured zero (see § Where the lane actually stands) | — |
| part_of | ❌ **NO EMITTER EXISTS — a MAPPING decision, NOT inexpressibility (corrected 2026-12-04)** | **⚠ THE `part_of` ZERO IS A MAPPING DECISION, NOT AN ABSENCE IN THE LANGUAGE, AND THE DIFFERENCE WAS CONFLATED UNTIL 2026-12-04.** Scala is a language with packages, so a zero here is the one on this lane most worth doubting, and the doubt is right: the grammar carries 12 candidate nodes (`package_clause`, `package_identifier`, `package_object`, `namespace_selectors`, …), so `notExpressible` is REFUTED, and no `RelationshipType.PartOf` site exists in the analyzer. The **reason the mapping is still correct** is the fleet's own precedent, not the grammar: `PartOf` names ANOTHER UNIT AS A PART with a mandatory `metadata.partRole` (`types.ts:162-190`, measured on Dart's `part`/`part of`), and the rust ruling `L-2026-10-21-06` put module composition in **ownership**. A `package` clause is ownership. NOT generic containment, and mapping scala's companion objects / inner classes / package objects onto it would put a Dart label on a scala concept. `types.ts:162-190` defines it precisely: *"A library unit INCLUDES a part file. Measured on **Dart** (`part 'x.dart'` / `part of`), published as `imports{isPart:true}` … SO EVERY ROW CARRIES `metadata.partRole`: `"part"` for a `part_of_directive` … `"library"` for a `part_directive`"*. Scala has no `part`/`part of` grammar construct, so there is nothing to emit and **nothing to remap**. Scala's containment story is `contains` (194,234 edges, the lane's largest type) and it is the right label for it. The fleet emitters (rust 1, dart 2, c 1, cpp 1, elixir 1, php 2) are languages that have the concept; elixir's `part_of` is elixir's own, not precedent for scala | — |

## Grammar audit and fallback rate — both measured, both clean

```
npx tsx script/m14/audit-analyzer-grammar.ts --lang=scala
  scala        PASS  refs= 95  unknown=0  unknownFields=0
```

**95 node-type references, every one of which EXISTS in the pinned grammar** — no dead literal (the
defect this audit caught in groovy, which had added a `property_declaration` node its grammar does not
have). `unknown=0` and `unknownFields=0` mean no field or node name is unaccounted for.

**THE AUDIT'S LIMIT, stated because it is the difference between a proof and a partial one.** It proves
every node literal the analyzer READS exists in the grammar. It does **not** prove the analyzer reads
every node the grammar HAS — a gap by OMISSION is invisible to it. Swift is PASS while never reading
`operator_declaration`, which is exactly that shape. So scala's completeness claim rests on the
symbol/relationship review above, not on this line.

```
npx tsx script/m14/tmp/scala-fallback-rate.ts   (cats-effect, 462 files)
  AST path                     462  100.00%
  >5MB (zero symbols)            0    0.00%
  >1MB structural (prefix only)  0    0.00%
  engine THREW -> regex fallback 0    0.00%
  DEGRADED TOTAL                 0    0.00%
  ERROR nodes                    0     (0 files)
```

**0.000% fallback.** No file took a degraded path, so **no `extractFallback` edge (confidence 0.4/0.5,
`filesFailed` still reporting 0 — contamination no gate can see) reaches this analyzer's numbers.** The
three files that parse cleanly and publish zero symbols are `.sbt` build scripts with no declarations,
which is the correct answer for them rather than silence.

## Two grep lessons, both learned the hard way in this lane

These are recorded because each one produced a WRONG published conclusion before it was caught, and a
future reader running the same command should find the correction instead of the error.

**1. "A grep on a name is not evidence of a DECLARATION."** The fleet learned this on groovy, whose
`SchemaTraverserTest.groovy` hits were FILE NAMES rather than declarations.

**2. "A grep on a name is not evidence of an ABSENCE."** Learned HERE, on `renders`. The question was
whether scala's corpus contains rendering code, and the first measurement grepped `scalajs-dom` — the
ARTIFACT name — and got **1** hit, which was read as a real absence. The PACKAGE name is
`scalajs.dom`, and that spelling returns **13** files. `scalajs-dom` and `scalajs.dom` are one
technology spelled two ways; **a count taken on one spelling is not evidence about the other**, and an
absence claim is the most expensive kind to get wrong because it closes a question.

The corrected verdict stands on a third measurement rather than on either count: the 13 files resolve
to **22 `scaladoc-js` files holding 4 `toHTML` declarations, all in ONE file**, each building DOM
elements rather than naming another component. That is why `renders` is recorded as a real absence in
SUBSTANCE with those counts, not as "zero files".

## Invariants (measured, not asserted)

These are corpus-level properties this analyzer is held to. Each has a script under
`script/m14/tmp/` that measures it; the numbers are from the corpora, not from fixtures.

| invariant | measurement | result |
|---|---|---|
| **no relationship has an empty target** | `scala-empty-target.ts` over both corpora | scala3 **0**, cats-effect **0**. An unnameable edge cannot be resolved, hovered or followed, so an import whose module path is empty publishes no edge (SDJ-11). |
| **anonymous class names are unique per file** | `scala-anon-collision.ts` | 3,330 anonymous symbols over 1,503 files; files with a duplicate name **402 → 0**. Collisions take `#2`, `#3`, … and the first occurrence keeps the bare name (SDJ-8). |
| **an anonymous class's members are attributed to it, not merged** | `scala-anon-consequence.ts` | `CheckCaptures.scala` declares 4 `TypeTraverser` classes; 7 of 8 member edges were previously misattributed to a single node. Now 8/8. |
| **every damaged file is reported** | `scala-damage-census.ts` | 513 of 18,446 scala3 files are damaged (2.8%); **513/513 reported**, 483 naming a node and 30 using the file-level fallback. Zero silent. |
| **analysis is linear in definitions, not quadratic** | `scala-perf-shape.ts`, `scala-perf-corpus.ts` | shape exponent **1.53 → 0.98**; full-corpus **425.6s → 147.4s**; worst single file **135,382ms → 2,971ms**. The cause was `extractScalaDoc` re-scanning all preceding siblings per doc comment. |
| **output is unchanged by the perf fix** | `scala-output-equivalence.ts` | 226,635 nodes, 38,601 relationships, 6,730 symbols — **zero differences** against the committed pre-fix output. |

### Known identity limits

**Extension methods are pinned (SDJ-9, shipped).** A Scala 3 extension method is in scope
only for its receiver type, so the receiver is part of its identity. A colliding name is
published as `name@ReceiverLeaf`; the receiver is also recorded on the symbol
(`metadata.extensionReceiver`), which it previously was not — that omission is why two
`isPackage` methods for `AbstractFile` and `JFile` were byte-identical. Three rules, each
forced by a measurement:

- **Collision-only.** A call's target is the callee as written, so renaming all 3,203
  extension methods would stop the ~3,026 unambiguous ones resolving.
- **Every colliding member is decorated**, not first-bare/second-`#2` — otherwise a
  method's identity would depend on source order.
- **The criterion is 2+ distinct receivers, not 2+ declarations.** PPrint.scala declares two
  `substring` overloads in one block; a count-based rule renamed both to the same
  `substring@SourceFile` and produced a false MISSING against the oracle.

Measured: indistinguishable duplicates **1,148 → 1,123** (25 true merges closed). Pinned by
`scala/m60-extension-identity`, which fails if the rule is reverted.

**Same-named members are still first-wins (SDJ-12, open).** Symbols are not lost — the id is
`${fileId}:${name}:${startLine}` — but the name index is first-wins, so the *second* declaration
of a same-named member in a file is unreachable by name. 1,123 duplicates remain. The dominant
cause is the class + companion object family: both owners share a NAME, their members share a
KIND, and `(using Context)` is not in `parameters`, so `TypeComparer.isSameType` at :2478 and
:3503 are identical on every field the graph reads. The analyzer already stamps `ownerKind`;
the identity does not use it.

## Supported constructs

- Case classes (`case class Point(x: Int, y: Int)`) — class + constructor + implicit-val properties — `Models.scala`
- Sealed traits (`sealed trait Shape`) + case class inheritance (`case class Circle extends Shape`) — `Models.scala`
- Scala 3 enums (`enum Color(val hex: Int) { case Red extends Color(0xff0000) }`) — enum + EnumMember cases — `Models.scala`
- Classes with `val`/`var` constructor params → Property symbols; class-level `var`/`val` → Variable/Constant — `Models.scala`, `UserService.scala`
- Abstract trait methods (`def save(item: T): T` in a trait — `function_declaration`) — `BaseService.scala`, `Repository.scala` (the old analyzer dropped these entirely)
- Cross-file inheritance + override resolution: `class UserService(...) extends BaseService[User] with Repository[User]` → clean extends/implements; `override def save` → `BaseService.save` via companion index — `UserService.scala`
- Companion objects (`object UserService { val instance; def apply }`) with constructor instantiates — `UserService.scala`
- Scala 3 extensions (`extension (s: String) { def shout... }`) — inner defs as top-level functions (no bogus extension symbol) — `Extensions.scala`
- Anonymous givens (`given Ordering[Int] with { def compare... }`) — `constant:given_<line>` + contained methods — `Extensions.scala`
- Type aliases (`type Id = String`), top-level functions, top-level imports — `Extensions.scala`
- Negative fixture (`Negative.scala`): `+`/`*`/`+=`/`-` are infix_expression — never Calls; string interpolation identifiers (`$name`) are not symbols; lambda params and type params are not symbols; plain (non-val/var) constructor params produce no Property symbols; locals inside function bodies are suppressed (Kotlin contract — `val store` inside a method is not a symbol); `new PlainParams(...)` IS Instantiates (positive control).

## Unsupported / explicit-unknown constructs

- **Anonymous given names**: `given Ordering[Int] with { ... }` gets the deterministic name `given_<line>` (anonymous instances have no source name; the synthesized identity keeps the symbol contract total). Named givens (`given intOrd: Ordering[Int] = ...`) use their explicit name.
- **Cross-file override targets**: resolved with the optional `AnalyzeContext.overrideCompanion` (shared `override-context.ts`); without context the analyzer deterministically emits the first hierarchy parent — the honest per-file default (production wiring tracked by M12.44, same as Java/Kotlin).
- **`instance ... of ...` (Scala 3.6 alt-given syntax)**: the v0.26.2 grammar does not parse this experimental form (ERROR node reported as warning); not in the fixture corpus.
- **Compiler-generated members** (case class `copy`/`productElement`, enum ordinal, `equals`/`hashCode`/`toString`): not materialized as symbols; the declared class + constructor + properties are extracted. Documented non-goal for M12.05.
- **field_access edges**: property-access relationships are not emitted as separate edges (covered at call level); documented non-goal.
- **`derives` clause**: parsed cleanly (pattern flag) but the derived instances are not materialized as symbols.

## Regex inventory

From `validation/m12/results/regex-census.json` (entries for this analyzer).

**0 usages** — the Scala analyzer is fully regex-free. The census gate
confirms zero regex literal or `RegExp` nodes in the source (`scala
entries: NONE`). The rewritten analyzer uses pure char-code checks for
PascalCase detection (`first >= 65 && first <= 90`) and AST node/field
access throughout.

**Re-measured 2026-12-15, and the sentence now means something narrower and true.** The clean point is
the campaign commit `b1c631f94` ("no-regex: remove the five regex literals from …"). **Zero regex
constructs have been ADDED since it** — 171 added lines across `b1c631f94..HEAD`, of which **0** contain
`new RegExp`, a regex literal, or a `.test(`/`.exec(` call — and of the **5** `/…/` literal FORMS that
still match a naive grep in this file, **all 5 were already present at `b1c631f94`** and every one is
**inside a comment** (the zero-regex string helpers' own equivalence proofs, e.g.
`≡ /identifier|type_identifier|_parameter$/.test(t)` documenting the `includes`
that replaced it). So the honest statement is: **0 executable regex sites; 5 commented ones, all
baseline, all carrying their char-scan equivalence proof.** `new RegExp` count: **0**.

Rule: **zero unclassified regex** — trivially satisfied (no regex remains).

## Complexity envelope

From `validation/m12/results/scala-complexity.json`:

| Run | files | symbols | relationships | wall ms | symbols/s | relationships/s | peak RSS |
| --- | --- | --- | --- | --- | --- | --- | --- |
| fixtures | 6 | 54 | 57 | 236.0 | 229 | 242 | 206.8 MB |
| corpus_subset | 400 | 25,008 | 79,260 | 14,951.7 | 1,673 | 5,301 | 427.9 MB |

Declared budget: fixtures < 2 s; 400-file corpus < 60 s.

Hot-path audit: single-pass traversal (no per-symbol full-array scans);
`typeIndex` (Map) gives O(1) owner lookups during the relationship
post-pass; override resolution uses the shared `findDeclaringParent` BFS
over the (tiny) hierarchy. No O(n²) or per-symbol O(n) scans.

## Differential ground truth

- Ground truth: `validation/m12/ground-truth/scala.json`
  (authority: `manual_audit`)
- Result: `validation/m12/results/scala-differential.json`
- Precision / recall / FP / FN / unknown rates:
  **1.000 / 1.000 / 0 / 0 / 0** — 124/124 facts across 7 fixtures (6
  positive + 1 negative), zero parse errors. Edge-case verification added
  `EdgeCases.scala` covering curried calls (`self.add(1)(2)` → one `add`
  edge, no `self.add(1)` noise), function-type parameters
  (`def process(f: Int => Int)` — previously dropped by a cross-language
  denylist bug in the pool-worker), and renamed imports
  (`import x.y.Z as W` keeps the full `x.y.Z` module path; `D => Renamed`
  selectors captured).

## Corpus validation

- Corpus target: `validation/m12/corpus-manifest.json` → `scala3@18df09c0`
- 400 tracked `compiler/**/*.scala` files (deterministic first-400 sorted,
  pinned revision, clean repo)
- Files / symbols / relationships / errors: **400 / 25,008 / 79,260 / 0
  grammar errors** (0.0% — tree-sitter-scala v0.26.2; the wired grammar
  errored on 90.7% of the same sample)

## Evidence pointers

- Fixtures: `validation/m12/fixtures/scala/`
- Ground truth: `validation/m12/ground-truth/scala.json`
- Differential: `validation/m12/results/scala-differential.json`
- Complexity: `validation/m12/results/scala-complexity.json`
- Corpus sample: `validation/m12/results/scala-corpus-errors.json` (the committed per-file parse/error
  record for the 400-file sample; the `scala-corpus-sample.txt` this line used to cite was NEVER
  committed — `git log --all -- validation/m12/results/scala-corpus-sample.txt` is empty — so the
  citation is redirected to the artifact that exists rather than left pointing at nothing)
- Docs: this file

## Issue

Closes M12.05 (GitHub issue #144).

---

# Ontology workstream — DERIV_EXPORTS_SCALA (addendum, 2026-10-05)

Verdicts here are per ONTOLOGY-WORKSTREAM.md: EMITTED needs a production-path
count and the files; RULED needs a reason **and** a corpus measurement; GAP needs
the language's construct and then an implementation.

## Baseline — firing-check-v2, production path, NFILES=200

    cd $HOME/backbencher-brain && NFILES=200 bun script/m14/firing-check-v2.mjs DERIV_EXPORTS_SCALA

    SCALA  8/10  200/200 parsed   silent: imports exports
    imports[] 649 in 148 files
    counts: calls:7222 references:4181 contains:2544 uses:1696
            instantiates:1178 extends:234 overrides:131 implements:20

Sample: code-bearing `.scala` from `<corpus-root>/scala` (dotty, 18,965
`.scala` files on disk). First two sampled: `project/VersionUtil.scala`,
`project/Versions.scala`.

`imports` absent from the relationship tally while `imports[]` is 649 is **not** a
defect — `ParseResult` carries imports on a separate channel (`types.ts:206-216`)
and `parallel-indexer` writes them to the `brain_import` TABLE, never to
`brain_relationship` rows (REVIEW-2026-10-04.md §1). `imports` is judged on that
channel.

**`exports` in that `silent:` list is a LIMIT OF THIS 200-FILE BASELINE, NOT OF THE LANE**
(corrected 2026-11-29). `firing-check-v2` samples 200 files drawn from `project/` — dotty build
definitions — and an export row needs a top-level declaration against which a public surface exists;
the instrument's whole-population reading is **57,557 `exports` edges, 57,136 resolved (99.3%)**, so
"silent" here means "silent on this draw". A 200-file stride is not a population, and this page now
says which of the two a number came from.

## scala IS among the DERIVATION findings — three of the 104

`validation/m60/rel-type-coverage-baseline.json` (at 2026-10-01) holds 104
DERIVATION findings across 38 lanes. `scala` holds **3** of them:

    DERIVATION|scala|emits `contains`   but the differential audits ["calls","extends","implements","instantiates","overrides"]
    DERIVATION|scala|emits `references` but the differential audits ["calls","extends","implements","instantiates","overrides"]
    DERIVATION|scala|emits `uses`       but the differential audits ["calls","extends","implements","instantiates","overrides"]

So 3 of the 8 relationship-channel types this analyzer emits are stored and
compared against nothing. At the NFILES=200 baseline those three classes are
**references 4181 + uses 1696 + contains 2544 = 8,421 of 17,406 edges = 48.4%**
of everything the analyzer publishes. This is a first-class part of the job,
because an unverified edge ships a bug invisibly.

Confirmed the wiring problem before touching anything: `readOwnOracleLabels()`
in `script/m60/rel-type-coverage-gate.ts:186` prefers `script/m14/<lang>-truth.ts`
over the shared filter, but `script/m14/differential.ts` consumes lane oracles by
PER-LANE hardcoded import (`:23040` fsharp, `:738` zig, `:48` clojure). Creating
`script/m14/scala-truth.ts` without a `differential.ts` adapter would make the gate
delete all three findings while nothing audits them — a repayment in name only.
Not done; reported to master instead.

## Whole-population census — 18,965/18,965 files, production path

    bun script/m14/tmp/scala3-ontology-census-v2.mts plan
    # 64 shards, 8 at a time:
    bun script/m14/tmp/scala3-ontology-census-v2.mts shard <i> 64      # x64
    bun script/m14/tmp/scala3-ontology-census-v2.mts merge 64

Corpus: `<corpus-root>/scala` (dotty), 18,965 `.scala`/`.sbt` files
discovered by directory walk. **Covered 18,965 — missed 0, read/parse fail 0,
analyze threw 0, size-capped 0.** 513 files carry a tree-sitter ERROR/MISSING node
(2,380 nodes) and **513 of the 513 published a diagnostic**.

Population note, because it decides what a 200-file draw can see: **15,701 of the
18,965 files (82.8%) are under `tests/`** — dotty's own negative/positive test
sources. `compiler/` is 722 and `library/` is 894. A draw that starts in
`project/` (which is what NFILES=200 does) is 35 files of build definition.

### The per-type table, WHOLE POPULATION — the committed instrument, not a sample

This table used to carry an M12-era reading (852,481 edges over a 200-file-derived sample) whose
`imports` row said "GAP (carrier note) | 0 on relationships" — which was FALSE, and whose `mixes_in`,
`decorates`, `renders`, `part_of` and `depends` rows did not exist at all. It is now transcribed
directly from `validation/m14/instruments/scala/incoming-declaration.json`, whose closure is exact.

| type | edges | resolved | ambiguous | otherUnresolved | external | unclassed |
|---|---|---|---|---|---|---|
| calls | 247,731 | 124,505 | 109,650 | 13,576 | 0 | 0 |
| uses | 64,399 | 18,387 | 36,262 | 9,750 | 0 | 0 |
| contains | 194,234 | 194,234 | 0 | 0 | 0 | 0 |
| imports | 31,635 | 2,057 | 2,753 | 14,325 | 12,500 | 0 |
| references | 322,518 | 70,275 | 196,483 | 53,073 | 2,687 | 0 |
| exports | 57,557 | 57,136 | 246 | 174 | 1 | 0 |
| extends | 22,281 | 14,653 | 5,065 | 2,440 | 123 | 0 |
| implements | 571 | 412 | 129 | 30 | 0 | 0 |
| overrides | 15,601 | 0 | 0 | 15,570 | 31 | 0 |
| instantiates | 77,588 | 26,923 | 39,196 | 11,150 | 319 | 0 |
| decorates | 0 | 0 | 0 | 0 | 0 | 0 |
| renders | 0 | 0 | 0 | 0 | 0 | 0 |
| mixes_in | 5,742 | 4,556 | 781 | 399 | 6 | 0 |
| part_of | 0 | 0 | 0 | 0 | 0 | 0 |

**TOTAL: 1,039,857 edges, 513,138 resolved (49.35%), 390,565 ambiguous, 120,487 otherUnresolved, 15,667 external, 0 unclassed — closure EXACT (`sum` = 1,039,857).**

`collRes` (144,218, a `contains` sub-count) and `ambKind` (356,072) are reported BESIDE these columns rather than inside them, because they are overlapping counts and
adding them to the closure would double-count.

#### WHICH NUMBERS IN THIS TABLE ARE PRE-FIX, and what replaced them

The instrument is a whole-population reading from **2026-10-23**. Three of its rows describe code that
no longer exists, and the instrument's `meta.instrumentReconciliation20261129` carries the post-fix
readings so a reader cannot attribute a pre-fix number to today's analyzer:

| row | instrument (pre-fix) | post-fix, measured | what changed |
| --- | --- | --- | --- |
| `overrides` | 15,601 / **0 resolved** | **1,415 / 1,415** on a 729-file arm | SDJ-14: the target spelling was `Owner.member`, which no declaration key can answer |
| `decorates` | **0 edges** | **416 edges** on cats-effect | SDJ-20: was a MISSING EMITTER — annotations were read onto the payload while no edge was published |
| `references` | 322,518 / 70,275 | 17,772 / **7,365** on cats-effect | SDJ-15 published type parameters (+3,963 resolved, edge count unchanged); SDJ-17 removed 230 `*` placeholder rows; SDJ-19 added the bare-platform claim |

**`overrides` is also the row where a `resolved` total must never be quoted alone:** the measured split
is **1,110 ancestor-verified (78.4%) / 305 self-bound (21.6%)**, because a resolved bare-leaf row binds
the overriding member too. See the `overrides` row in the ontology table above.

### `overrides` resolved at 0.0% — and THIS SECTION'S OLD READING WAS WRONG (corrected 2026-11-29)

**WHAT THIS SAID, AND WHY IT WAS WRONG.** It read: "`overrides` targets are owner-qualified …
the honest reading is that the number in this column measures 'does the target equal a published
bare name', which is the wrong question for `overrides`". That is a true sentence about the
MEASUREMENT and a false conclusion about the ANALYZER: it treated a broken target spelling as a
measurement artefact. It was neither. The target spelling was the defect, and it was the only
IMMEDIATE fix available to this lane: a declaration is keyed by its own `name` and by its
container-chain `qualifiedName` (`Outer.Inner.member`), and **never** by `DeclaringType.member`,
so no gate — and no production store — could ever answer the old spelling. 15,601 edges, 0
resolved.

**THE FIX (SDJ-14).** `target: localEdgeName(s.name)` at all three emission sites
(`real-scala-analyzer.ts:1045`, `:1084`, `:1108`; the SEARCH-side row was already the leaf), with
the declaring ancestor moved to `metadata.declaringType`. This is the remedy already shipped for
cpp/perl/groovy (`32777d6a1`) and standard on java (33,720/33,720 resolved), python (33,541/33,541)
and csharp. `grep -n "RelationshipType.Overrides"` returns exactly 3 sites — a fourth appearing
without that count moving is the regression.

**MEASURED.** cats-effect + gql-sangria, 729 files, same invocation, both sides:

| | overrides edges | resolved |
| --- | --- | --- |
| before | 15,601 (whole population) / 1,415 (this arm) | **0** |
| after (this arm) | 1,415 | **1,415** |

**AND `resolved` IS NOT ANCESTOR-CORRECTNESS — the split is the number that matters.** With the
target now the bare leaf, the gate binds it against declarations keyed by name, and the overriding
member is always one of them. A post-pass over the published rows, using the `metadata.declaringType`
the payload carries, splits them:

| repo | rows | ancestor-verified | self-bound |
| --- | --- | --- | --- |
| cats-effect | 1,012 | 762 (75.3%) | 250 (24.7%) |
| gql-sangria | 403 | 348 (86.4%) | 55 (13.6%) |
| **combined = the arm** | **1,415** | **1,110 (78.4%)** | **305 (21.6%)** |

By `reasonCode`: **all 888 `exact-in-file` rows are ancestor-verified by construction** (the tier
matches on the signature), and the self-bound residue is entirely the 527 guess-tier rows (222
verified, 305 self-bound) — external JDK ancestors and inherited `equals`/`hashCode` a per-file walk
cannot see a declaration for. **LIMIT, stated not hidden:** per-file only, no project index, so an
ancestor declared in ANOTHER file reads self-bound — 305 is a CEILING on the true self-bound count.
Measured by `script/m14/tmp/scala-overrides-split.ts`; artefacts
`validation/m14/measurements/scala-overrides-split-cats-effect-2026-11-29.txt` and
`…-gql-sangria-2026-11-29.txt`.

(For contrast: kotlin's split under the SAME remedy is 15.3% ancestor / 84.7% self-bound. Scala is
the inverse because it has the signature-exact in-file resolver; the remedy's shape is shared, and
what differs is how much each lane can verify without an index.)

### R7: 1,221 edges carry a placeholder-LITERAL-shaped endpoint, and the set needs adjudicating

Blanket-`Set` count (spelling list `_ * ? unknown n/a null nil TODO - -- ???`):
`references '?'` 876, `contains '*'` 121, `contains '-'` 113, `contains '--'` 16,
`contains '?'` 12, `instantiates '_'` 10, `calls '--'` 10, `references '*'` 8,
`uses '_'` 8, `calls 'unknown'` 7, and 60 more across 22 spellings.

**This number is an upper bound and is not reported as 1,221 defects.** `*`,
`-` and `--` are LEGAL Scala method names (`def *(x: T)`, `def unary_-`), so a
`contains` edge `Foo -> *` can name a real symbol, and `?` is legal in Scala 3. Rule
R7 forbids a placeholder that NAMES NOTHING; it does not forbid a legal operator
identifier. Each spelling is adjudicated by locating the declaration it claims to
name — see the adjudication section below.

### `imports` — 23,776 on its own channel, 0 on the relationship channel, and this is NOT a gap

`imports[]` = **23,776 `ImportInfo` in 8,252 files**, against **23,776
`import_declaration` nodes in 8,252 files** measured by the grammar probe: exactly
1.000 per declaration, no sample. 23,769 carry a non-empty module path and **7 carry
an empty one**. 27,457 items across them; `alias` is populated on 0 and
`isNamespace` on 0.

`imports` is absent from the relationship channel because
`parallel-indexer.ts:2169` writes it to the `brain_import` TABLE. Two independent
consumers confirm the channel is the real one: `import-resolution.ts:381` selects
`import_path` from `brain_import`, and `graph-engine.ts:45` lists `imports` in
`DEFAULT_REL_TYPES` where a traversal reads the union of both. **Verdict on the
imports carrier: EMITTED, 1.000 per declaration.**

### `exports` — WAS a gap, and the SUPERSESSION is measured (2026-11-29)

**THE ROW ABOVE WAS STALE, AND THE DIRECTION OF THE ERROR MATTERED: it UNDERSTATED the lane.**
This section used to say `exports` published **0 rows on the relationship channel** and that the
export surface was "dropped at the persistence boundary". The analyzer publishes it at **six** sites
and the committed instrument counts **57,557 edges / 57,136 resolved**. Corrected 2026-11-29 against a
fresh instrument run; the three measurements the old text rested on, re-read:

1. **The construct exists** — unchanged and still true: `export_declaration` = **277 nodes in 158
   files**; `namespace_selectors` 2,610/1,563, `as_renamed_identifier` 289/184,
   `arrow_renamed_identifier` 697/446, `namespace_wildcard` 10,974/5,021.
2. **The export surface IS published as RELATIONSHIPS, from six emission sites**
   (`real-scala-analyzer.ts:1328`, `:1599`, `:1619`, `:2780`, `:4114`, `:4139`). The old text's
   claim that "no code path inserts `ExportInfo` anywhere" was true of the **`exports[]` CHANNEL**
   (`ExportInfo`) and false of the **RELATIONSHIP channel** — the two were conflated, and the
   relationship channel is the one `graph-engine.ts:45` and `import-resolution.ts:404` read. That is
   the exact class of error this page exists to avoid: a carrier absent and a label absent are
   different facts, and only one of them was measured.
3. **The fixture proves both producers.** `incoming-scala-export-surface.expectation.json` pins the
   clause half (`meta.isExportClause`, `exportKind` named/renamed/all_members) and the file half
   (`metadata.isScalaExport`, `exportKind` type/interface/…), and it is green.

**What remains true and is NOT a gap:** the `exports[]` / `ExportInfo` channel is still not persisted
by any writer — but nothing reads it either (both consumers read the relationship channel), so that
is a dead arm of the payload, not a missing capability. Recorded here rather than deleted, because a
future reader who greps for `ExportInfo` will find the same absence and should find this note with it.

## Two MEASURED dead branches in the main walk

The single-pass walk pushes only `namedChild(i)`
(`real-scala-analyzer.ts:572-577`), so a branch keyed on an **anonymous token** can
never match. Probing over ALL children rather than named children is what separates
these two from the live ones:

| branch | line | token in corpus | pattern flag it sets | files with the flag |
|---|---|---|---|---|
| `node.type === "override"` | :496 | `override` token: **10,897 nodes / 2,245 files** | `Override/Polymorphism` | **0 — never published** |
| `node.type === "using"` | :473 | `using` token: **15,236 nodes / 3,789 files** | `Using Clauses (Scala 3)` | **0 — never published** |

Neither flag appears in the 29 `metadata.patterns` the analyzer actually published
over the whole corpus. The constructs are NOT missing — `overrides` publishes 14,231
relationships through `collectModifiers` (:1099-1112), which reads `childCount`, not
`namedChildCount`, so it sees the token. Only the two **pattern flags** are dead.
This is exactly the shape source-derivation cannot see: both branches are
constructible, both are reachable in the source, and neither can ever fire.

Sibling live flags for contrast, same census: `opaque_modifier` 458/323 ->
`Opaque Types (Scala 3)` 323 files; `derives_clause` 298/88 -> `Derives` 88;
`inline_modifier` 6,456/2,145 -> `Inline Methods (Scala 3)` 2,190 (also set by
`transparent_modifier` 663/361); `export_declaration` 277/158 -> `Exports (Scala 3)`
158. Flag count and construct file count agree, which is what a live branch looks like.

## Where the lane actually stands — measured 2026-12-04, numbers refreshed 2026-12-15

**The word "closed" was used about this lane on 2026-11-29 and it was never true.** The commit that
carried it (`417c629`, "scala: BOOM — the lane is closed") changed only documentation. This section
is the state a fresh reader can re-derive from tracked files, and it is different from that commit's
claim in a way that matters.

### THE CURRENT DENOMINATOR — the number a reader should quote (measured 2026-12-15)

```
edges 912,818 = resolved 842,216 + external 17,024 + by_design 0 + residual-policy 0 + GAP 53,578
coverage 92.3% RAW (denominator 912,818) · 94.0% net of external (17,024 set aside)
contract: closes    cross-check: agrees
```

**Every older total on this page is a reading of a DIFFERENT population, not a competing claim, and
the three that a reader is most likely to quote are named here so they cannot be confused:**

| reading | when | edges | resolved | role |
| --- | --- | --- | --- | --- |
| **this section** | **2026-12-15** | **912,818** | **842,216 (92.3% raw / 94.0% net)** | **THE store of record (20,463 files indexed, 18,503 scala-family)** |
| per-type instrument table (below) | 2026-10-23 | 1,039,857 | 513,138 (49.35%) | whole-population instrument, **pre-fix** — see its reconciliation table |
| six-conditions table (below) | 2026-12-04 | 1,096,088 | 618,520 (56.4%) | 19,345-file ruling population |

The population GREW between readings (18,503 scala-family files are indexed now), so the resolved
COUNT rising from 513,138 to 842,216 is not by itself a quality claim — but the resolved RATE rising
from 49.35% to 92.3% is, and it is the number this page stands on.

### The population moved

| | files | repos | fingerprint |
|---|---|---|---|
| as declared 2026-10-23 | 19,347 | 4 | `parsed=19347/19347 admitted=19347 exts=scala,sc,sbt index=no` |
| **reproducible today** | **19,345** | **3** | `parsed=19345/19345 admitted=19345 exts=scala,sc,sbt index=no` |

The `pixie` repository (2 files) is **gone from `BB_CORPUS_ROOT`**. The declared 19,347 figure cannot
be reproduced on this box, and clause 3 compares a ruling's `population` to the run's fingerprint, so
a ruling quoting 19347 would be refused by name. Every number below is the 19,345 population.

### The six conditions

**Conditions 3 and 4 below are still read over the 2026-12-04 ruling population (1,096,088 edges) — they are
RULING-COVERAGE statements and are only meaningful on the population the rulings were made over. Conditions 1
and the coverage figures are refreshed to the 2026-12-15 store of record (912,818) in the row itself.**

| # | condition | state |
|---|---|---|
| 1 | every edge resolves, or carries a claim the project verifies | **FAIL — but the gap has CLOSED to a measured residue.** This row used to read "456,914 ambiguous/unresolved of 1,096,088 edges (618,520 resolved, 56.4%)" over the 19,345-file ruling population. Current reading (2026-12-15, store of record): **53,578 GAP of 912,818 edges, 842,216 resolved — 92.3% raw / 94.0% net of the 17,024 certified external rows.** The residue is named row-by-row (criterion 3), so the FAIL is now a priced 53,578 rather than an unpriced 456,914 |
| 2 | no covered claim is REFUTED | **ok** — `extFAIL` 0 · `bindFAIL` 0 · `causeFAIL` 0 |
| 3 | every ambiguous/unresolved edge ruled over the same population | **ok** — 13 rulings cover **456,914 of 456,914** |
| 4 | `extFAIL`/`bindFAIL`/`causeFAIL` = 0 | **ok** |
| 5 | a fresh reader re-derives state from tracked files | this section + the instrument + the two logs |
| 6 | all 14 syntactic kinds answered for | **ok** — 14 produced (12 non-zero, 2 measured zero), 0 silent |

### Clause 6 — all 14 kinds, from the run's own TABLE 1

| kind | edges | | kind | edges |
|---|---|---|---|---|
| calls | 247,710 | | exports | 57,636 |
| references | 322,249 | | instantiates | 77,580 |
| contains | 236,819 | | overrides | 15,601 |
| uses | 64,394 | | decorates | 13,891 |
| imports | 31,614 | | mixes_in | 5,742 |
| extends | 22,281 | | **renders** | **0** |
| implements | 571 | | **part_of** | **0** |

**The two zeros are MISSING EMITTERS, not inexpressibility, and the refuter says so.** Scala's
433-node vocabulary carries 10 candidate nodes for `renders` (`xml_element`, `template_body`, …) and
12 for `part_of` (`package_clause`, `namespace_selectors`, …), and
`grep -c 'RelationshipType.Renders\|RelationshipType.PartOf' src/ast/real-scala-analyzer.ts` returns
**0** — there is no emission site to fire. Both are ruled `produced` + measured zero in
`causeRulings.__byKind`.

⚠ **`part_of` is a language with packages measuring zero, so it was investigated rather than
assumed.** The fleet's `PartOf` is a construct naming ANOTHER UNIT AS A PART with a MANDATORY
`metadata.partRole` (`types.ts:162-190`), measured on Dart's `part`/`part of`; the rust precedent
`L-2026-10-21-06` ruled module composition **ownership**, not part-of. A Scala `package` clause is
ownership, so mapping packages onto `part_of` would be exactly the conflation that ruling forbids.
`part_directive`/`part_of_directive` are absent from scala's grammar. **That is a MAPPING decision
and it is sound — but it is not inexpressibility**, and the two claims had been merged.

⚠ **`mixes_in` and `implements` both exist and both carry real counts** (5,742 and 571). Scala's
trait linearization and self-types are expressible; a zero on either would have been a real defect.
Only `renders` and `part_of` are zero, and both for the emitter reason above.

### Clause 3 — the 456,914-edge residual, priced into ten causes

Partition over `validation/m14/measurements/scala-r4/dump1.txt` (477,568 rows, **0 BOUND markers**),
computed by the TRACKED instrument `script/m14/scala-residual-partition.ts`:

| cause | edges | % |
|---|---|---|
| `companionObjectPair` | 189,326 | 41.44 |
| `nameCollisionAcrossFiles` | 130,902 | 28.65 |
| `dottedNotDeclared` | 50,994 | 11.16 |
| `typeParameterShadow` | 25,840 | 5.66 |
| `memberLeafOrLocal` | 22,737 | 4.98 |
| `bareTypeNotDeclared` | 21,474 | 4.70 |
| `annotationNameCollisionWithProjectDeclaration` | 10,154 | 2.22 |
| `overloadInOneFile` | 4,335 | 0.95 |
| `annotationExternalToProject` | 1,132 | 0.25 |
| `kindProjectorPlaceholder` | 20 | 0.004 |
| **SUM** | **456,914** | **100** |

**It closes EXACTLY, and closure is not completeness:** a *truncated* dump also closes perfectly over
the rows it contains. That is why the instrument reports `dumpTruncated` separately; this run reads
`false`.

★ **Round 3 labelled the `decorates` rows wrongly and the error survived because the census was
untracked scratch.** It called all 11,286 `externalAnnotation` — including the 10,154 the SAME dump
records as `ambBoth`/`ambDeclOnly`. **An ambiguous row is one the project demonstrably declares**, so
"external" contradicted the column it was derived from. The Scala compiler sources declare `Test`,
`inline`, `deprecated`, `tailrec` themselves.

### How to reproduce, and the one way NOT to

```bash
export BB_CORPUS_ROOT=<corpus-root>/bb_tests/repositories
npx tsx script/m14/incoming-gate.ts scala 'scala,sc,sbt' 0            # the whole population
npx tsx script/m14/incoming-gate.ts scala 'scala,sc,sbt' 0 --dump     # + the residual rows
npx tsx script/m14/scala-residual-partition.ts <dump> <out.json>      # the partition
```

⚠ **`script/m14/chunked-incoming.cjs` CANNOT MEASURE THIS LANE at its default `--width 4000`.** It
slices scala3 into five 4,000-file chunks, and `--offset` shrinks the project-scoped key space each
slice is classified against. Measured on cats-effect, whole vs three slices:

| | edges | resolved | collRes |
|---|---|---|---|
| whole | 54,933 | **27,208** | 7,929 |
| 3 slices summed | 54,933 | **27,682** | 7,643 |

The edge count is invariant and the **resolution is not**. Clause 6 is unaffected (kinds sum the same);
clause 3 and every rate are not. A single-process run or nothing.

Logs: `validation/m14/measurements/scala-r4/gate1.txt` and `gate2.txt` are **byte-identical**
(md5 `b87983a749dcf3b4568cfc9ed4828234`), both `degraded 0`, `parse failures 0`.

### The negative controls, including two of mine that were wrong

`validation/m14/measurements/scala-r4/controls.txt`. Five controls were run by execution. Two of my
own attempts at the class-disjointness control were themselves the defect they were meant to catch:

1. it pooled names **across repos**, so a name declared once in cats-effect and twice in scala3
   legitimately landed in scala3's collision class — 18 "failures" that were my scoping;
2. it counted `files.size===1 && kinds.size===1` as singly-declared while **the gate counts
   DECLARATIONS** — two `def options` in one file is `n=2`;
3. the corrected version then reported **"0 checked, 0 failures"**: it filtered on a field that did
   not exist, so it silently verified nothing.
   **A check that cannot fail is not evidence, and a population of 0 is how it hides.**
   It now reads **61,315 checked, 0 bad**, and the population size is printed for that reason.

## ARM 3 control-open: 182 wrong bindings are RESOLVER-side (measured 2026-12-14, re-derived 2026-12-15)

### ✅ CRITERION 4 IS **MET** — measurement 9.690% wrong after p5 (was 14.338%) + D12 falsification triad PASS

> **Criterion 4 (LEDGER D11/D12/D21, 2026-12-15).** Criterion 4 has two conjuncts: a *measurement* (≥500
> decided rows from the store, no zero-wrong bar) and the registry's *falsification* triad (plant-target
> repoint / plant-text blank evidence / control-open clean re-read). The measurement is **met** (16,367
> decided / 1,586 wrong / 9.690%): a wrong-rate above zero is not a failed measurement (D11), so the 182
> wrongly bound rows are an open defect, not an absent measurement. The arm clause is **met** by
> `falsify-scala-oracle.ts` (re-runs `oracle-scala.ts --verdicts` on copies of store + corpus; exit 0;
> artifact `validation/second-lanes/scala/FALSIFICATION.json`):
> plant-target **12,811/12,811 caught as WRONG** (638 ARM 1 + 12,173 ARM 2; 0 refused, 0 false passes; the
> 1,970 unbound OK ARM 3 control rows are not repointable) · plant-text **14,781/14,781 stopped reading
> OK** (13,582 unverifiable + 1,199 no longer decided; 0 false passes) · control-open
> **16,367/16,367 verdicts identical**; originals sha256 unchanged; baseline aggregates unchanged. Under
> the uniform rule (D21) criterion 4 is **MET** (the lane is 7 of 7; the 182 wrongly bound rows stay
> recorded as open defect 4). The oracle's printed arms (ARM 1 plant-target / ARM 2 plant-plant /
> ARM 3 control-open / ARM 4 self-contradiction) are **measurement strata**, not the PLAN's triad; the
> `--verdicts <file.json>` mode adds a per-row `ok | wrong | unverifiable` verdict that reads the bound
> symbol's identity and the row's cited source line (multi-line brace imports and `extends` continuations
> joined, bounded) and touches no scoring counter.

**This is the finding the page most needs and least wants, so it is stated before the mechanism that
explains it.** The criterion-4 oracle (`validation/second-lanes/scala/oracle-scala.ts`) reads, against
the **current store of record** (p5 applied — see §"Defect 5 recovered as a lane-owned post-index
pass" below):

```
DECIDED 16,367 · WRONG 1,586 · 9.690%      ARM 4 888 -> 0
```

> **Superseded figures, kept so the movement is auditable.** Before p5 the same oracle read
> **DECIDED 17,255 · WRONG 2,474 · 14.338%** — and before the C12 oracle fix, 17,240 · 2,473 ·
> 14.345%. p5 retracted the 1,855 stale external claims whose own bindings refuted them, which
> retired the 888 ARM 4 rows from the decided population; **it changed no binding** (bound-row count
> 870,533 -> 870,533 and a SHA-256 over all bound rows identical before and after). The paragraphs
> below describe the pre-p5 state and are kept for that reason.

> **Why the number moved, and why it moved the way it did.** The oracle's declaration regex rejected
> SCOPED access modifiers (`private[scala]`), hiding 283 corpus declarations from three arms. The fix
> (C12, `fcd876b72`) is a STRICT SUPERSET of the old pattern, so it can only move rows from "undeclared"
> to "declared": ARM 3 fell **185 → 182** (three rows were a CORRECT bind the oracle could not see) while
> ARM 4 stayed **888**. Decided rose 17,240 → 17,255 and wrong 2,473 → 2,474, so the rate moved
> 14.345% → **14.338%** — slightly *better*, for a reason that is an instrument correction rather than an
> indexer improvement. Criterion 4's measurement is met under D21 either way; the D12 arm clause is now
> met by the falsification triad above, so criterion 4 is **MET**.

That is far above the ≥500-decided bar, and — unlike php (77.021%) and clojure (72.782%), which were
certified because their entire wrong-rate was ONE named refusal class with a proven patch and **zero
genuine mis-binds** — scala's 2,474 are **two distinct defect classes, and neither is a refusal**:

| class | rows | what it is |
| --- | --- | --- |
| **ARM 3 — WRONGLY bound** | **182** | not refused, not unbound: bound to the **wrong declaration**. A wrong binding is worse than no binding, and no refusal-class accounting excuses it — an open defect on a measured lane whose D12 triad passes: criterion 4 is MET, the defect is not excused. |
| **ARM 4 — bound AND stamped external** | **888 → 0** | CLOSED by p5 on the store of record: each row's own binding refuted its own claim (`target_symbol_id IS NOT NULL` while stamped `isExternalTarget: 1`). The 888 is the pre-p5 figure. |

**The ARM 4 contradiction is not an oracle artefact — it is in the store.** An independent store query
(`json_extract(metadata,'$.isExternalTarget') = 1 AND target_symbol_id IS NOT NULL`) returned **5,806
rows in this project pre-p5**, of which the oracle's decided sample reached **888** (both pre-p5 figures).
After p5 was applied to the store of record: **3,947 bound-and-external rows store-wide, 0 in scala
source files** (the remainder belong to java/css/javascript sources, which is why p5 is scoped by row-id
path to scala files). Both numbers are the same defect at two depths: rows the analyzer itself certified
as an external platform spelling were then bound to a project symbol **by leaf name** —
`java.io.InputStream` → the `InputStream` declared in
`library/src/scala/sys/process/package.scala`, `java.lang.Runnable` → the `Runnable` in
`tests/run/enums.scala`.

**ARM 4 traced to defect 5 and is now CLOSED on the store of record** by the lane-owned post-index pass
`p5-refute-bound-externals.ts` (see the section below; ARM 4 888 -> 0, bound rows and binding hash
unmoved). **What remains is ARM 3's 182 wrongly bound rows, which trace to defect 4** of
`PROPOSAL-indexer-plumbing.md`, carried by `APPLY-ALL-indexer-plumbing.patch` in **shared files this
lane does not own** (`src/ast/import-resolution.ts`, `src/ast/parallel-indexer.ts`). **scala cannot be
called clean until that resolver patch lands** — the lane's criterion 4 is MET (measurement met, D12
falsification triad PASS), the 182 rows an open defect rather than an absent measurement.

**The JVM fix is real, and it made this number WORSE.** It moved `external 12,824 → 17,024` (+4,200,
exactly the predicted reach) and `GAP 57,778 → 53,578`. Criterion 4 went **13.186% → 14.338%** in the
same run, because promoting rows to external does not resolve them: where those rows *also* bound, the
contradiction counter rises. The number that improved and the number that worsened are measuring the
**same 4,200 rows from two directions**, and this page says so rather than quoting the improvement
alone.

The criterion-4 oracle (`validation/second-lanes/scala/oracle-scala.ts`) reports
`ARM 3 control-open : 2152 decided · 182 WRONGLY bound to a project symbol` (was 2157 / 185 before the
C12 oracle fix at `fcd876b72`). **The analyzer is not
at fault**, and no change in this lane's analyzer files can fix the arm.

Measured on the 3 GB scala store **before p5** (pre-p5 figures, kept for the record): 811 platform-rooted
rows were bound while carrying the analyzer's own `isExternalTarget: 1` claim (**811 / 811**), **769 /
769 (100%)** of those bound symbols bear the imported FQN's leaf and no more — `java.io.InputStream` →
`InputStream` declared in `library/src/scala/sys/process/package.scala`, `java.lang.Runnable` →
`Runnable` in `tests/run/enums.scala` — and **0** of them carried any `bindingPolicy` refusal tag.
**After p5 was applied to the store of record the class is closed: 0 bound-and-external rows remain in
scala source files** (re-checked 2026-12-15). What stays open is ARM 3's 182 wrongly bound rows below.

The analyzer publishes both halves of the truth: the FQN as `target` and the disposition as
`isExternalTarget` / `externalReason: "scala-stdlib"` (`certifyScalaStdlibExternals`,
`src/ast/real-scala-analyzer.ts:3266`). It emits **no** `targetSymbolId` — the identifier is decided
downstream. `applyP02BindingGates` would refuse these rows (its gate 1 matched 5,806 of them pre-p5), but **no
resolution arm tests the claim**: `r1-qualified-name`
(`src/ast/parallel-indexer.ts:9086`), `r3-suffix-global` (`:9193`) and the `_dt_*` stages
(`src/ast/import-resolution.ts:1379-1689`) all select on `target_symbol_id IS NULL` alone, so a
refused row is re-bound on the next pass by leaf name. `bindingBasis` on the bound population
confirms it: 159 `r3-suffix-global`, 181 `r1-qualified-name`, the rest insert-path leaf ranking.

This is the mirror of the clojure fix at `src/ast/import-resolution.ts:1810-1826`, which records the
same lesson from the other side: a claim has to be a **precondition of binding**, not a marker
applied afterwards. Patch: `validation/second-lanes/scala/PATCH-arm3-leaf-collision.md`; falsifier:
`validation/second-lanes/scala/verify-arm3-control.ts` (RED while the guard is absent).

### Defect 5 recovered as a lane-owned post-index pass (2026-12-15)

The paragraph above establishes the defect: a resolution arm re-binds a row that already carries the
analyzer's `isExternalTarget` claim, and **the claim survives the binding that refutes it** — the row
is then simultaneously resolved and declared absent. The production fix (making the claim a
precondition of binding) lives in `src/ast/parallel-indexer.ts`, a shared file this lane may not edit.
The solidity lane's answer to the same wall is a lane-owned POST-INDEX pass that runs after `bb index`
and mutates the finished store; scala now has one:

`validation/second-lanes/scala/p5-refute-bound-externals.ts` — dry-run by default, `--apply` to write,
and it asserts the bound-row count **and** a SHA-256 over all 870,544 bound rows are unmoved or it
fails the run. **APPLIED TO THE STORE OF RECORD on 2026-12-15** (not only to a copy): `--apply`
retracted **1,855 claims**, bound row count **870,533 → 870,533**, binding hash
`2ae84de5c435c523…` identical, and the retraction log
`brain.db.p5-refuted.jsonl` holds the 1,855 rows. The oracle re-run against the store afterwards
reads **DECIDED 16,367 · WRONG 1,586 · 9.690 %**, **ARM 4 888 → 0**, ARMs 1–3 bit-identical
(2,018/1,379/1 · 12,197/24 · 2,152/182). Verified independently by the lead: `bound+external` rows in
**scala source files = 0** (the 3,947 still bound-and-external belong to java/css/javascript source
files, which is why the pass is scoped to scala sources and not to the whole store).

Two things a reader must not take from that. First, the pass is scoped by **file path derived from the
row id**, not by a language join: all 888 ARM 4 rows are file-level (`source_symbol_id IS NULL`), so a
join-based language filter selects none of them — 196 rows and 0 ARM 4 in the first draft. That is the
oracle's own C1 defect, and it is why the pass mirrors `oracle-scala.ts:rowFile`. Second, **9.690 % is
not 0 %**: the pass removes a self-contradiction class and does not resolve anything, leaving ARM 1's
1,379 not-bound + 1 wrong-file, ARM 2's 24 missed, and ARM 3's 182 wrong binds untouched. Criterion 4's
measurement is met and its D12 falsification triad passes (`FALSIFICATION.json`), so criterion 4 is
**MET**; the 182 rows remain open defect 4. Evidence: `validation/second-lanes/scala/P5-POSTINDEX.md`.
