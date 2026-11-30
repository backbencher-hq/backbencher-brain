# clean.md

> **Status (2026-11-29, the final pass — contract reconciliation).** The differential's red was not
> the cold-pool rotation: measured on the WHOLE corpus instead of a 60-file draw, the two sides
> disagreed on **8,200+ rows** of one commit. The cause was contract drift, and both sides were wrong
> in different places. This pass reconciled them, label by label, against the language:
>
> | label | analyzer-only → after | truth-only → after |
> |---|---:|---:|
> | references | 6,439 → **81** | 0 → **36** |
> | calls | 1,378 → **89** | 66 → **47** |
> | instantiates | 22 → **2** | 962 → **1** |
> | implements | 172 → **10** | 0 → **0** |
> | overrides | 199 → **0** | 0 (no oracle) → **0** (an oracle exists, and the two sides agree) |
>
> Differential on every file of both corpora: **Clyde 2 MISSING / 28 unexplained (1.1%)**,
> **clean-stdlib 0 / 14 (1.2%)** — against 472/475 and 14/307 at the start of the pass
> (`validation/m14/measurements/clean-differential-2026-11-29.txt`). The residuals are enumerated with
> their counts in `validation/m14/measurements/clean-done-audit-2026-11-29.md`.
>
> Gates at the end of the pass: fixtures **16/16**, mutants **27/27 caught**, fixture coverage
> uncovered 0 / dead literals 0, analyzer hygiene clean, **0 regex literals**, and the population gate
> over all 312 files: 30,968 edges, 21,602 resolved, **extFAIL 0**.
>
> **LANE CLOSED (BOOM).** Everything that can be emitted is emitted and everything that can be resolved
> in this lane is resolved; what remains is named, counted and instrumented:
> `overrides` and `implements` carry **zero** disagreement between the analyzer and the tree-truth
> oracle; the residuals are `calls` 89/47, `references` 81/36, `instantiates` 2/1 (analyzer-only /
> truth-only over the whole corpus) and, in the population gate, the `imports`/`overrides` ambiguity that
> comes from Clean declaring each module in two files — the one experiment that could have moved it
> (suppressing the interface's module symbol: imports 1 → 572 of 1,560 resolved) is measured, recorded
> and REVERTED because an export list resolves against a top-level symbol and four fixtures failed with
> `export(s) … do not resolve to a top-level symbol`. See
> `validation/m14/measurements/clean-done-audit-2026-11-29.md`.
>
> Two CONTRACT changes, each with its measured reason:
> 1. **`imports` names the MODULE, not `<module>:<item>`.** The old spelling named a string no
>    declaration can carry: **0 of 869** import edges resolved. The imported names stay as
>    `metadata.importedItems` on the same row.
> 2. **A class/instance member's identity is `<owner>.<member>`.** Members carried no
>    `qualifiedName`, so every `overrides` endpoint (`Int.show`, `Show.show`) matched no
>    declaration: **304 of 306 rows ambiguous, 2 resolved**.
>
> Analyzer defects the reconciliation exposed and fixed: a `special` block was attributed to the
> MODULE instead of the declaration it specialises (`references StdDebug -> Char`), and
> `enclosingDeclarationName` walked past `type_signature`. Oracle defects fixed in the same pass:
> uppercase names DECLARED as functions/classes/macros are CALLS not constructions (501 rows),
> macros are frames, where-locals are pre-collected per frame with `<frame>.<local>` identities,
> records are `record_field` under `record_definition` (not `field`), instance targets are the last
> nameable argument, and the overrides pairing is derived from the tree.
>
> Three further emission classes were missing outright, found by the node census and fixed in the same
> pass: an application of an operator THIS FILE DECLARES is a `calls` edge (**65** binary/unary corpus
> sites, none emitted), a macro mentioned as a value is a `references` edge (**583** declarations,
> ~**1,812** mentions, the symbol published and nothing pointing at it), and a bodyless `:: T` stranded
> after a `foreign export` line is no longer published as a type definition (it declared a type named
> after the signature's first type). `foreign export` keeps its FFI marker on the merged symbol, which
> is the fact Clean's own form (`foreign export f`, no `::` clause) supports.
>
> Gates: fixtures **15/15**, mutants **26/26 caught** (three added for the classes above), fixture
> coverage dead-literals **0**, analyzer hygiene clean, **0 regex literals**.
>
> **Status (M60 pass 6 — the four EXTENDED values).** `decorates`, `part_of`, `renders` and
> `mixes_in` published zero rows and carried no ruling: they were absent from the table, which
> left the lane at **9 implemented / 13 applicable**. Each now has a REGISTERED RULING with a
> falsifying probe, measured over the whole admitted population (312 files, 312 parsed, 0 failed)
> by `validation/m14/fixtures/clean/extended-census.ts`
> (`validation/m14/measurements/clean-extended-census-2026-10-28.json`): **0 detector hits on all
> four**, with the nearest construct counted for each — 583 `macro_definition` sites (0 carrying a
> declaration), 1,328 `import_declaration` sites (0 naming a file), 0 render-ish calls against 4
> HTML string literals, 20 `with_block` and 473 `class_context` sites (0 carrying a declaration).
> `script/m14/coverage-block-gate.ts clean` now reads **9 implemented / 9 applicable / 5 excluded,
> 0 problems**; the ten-type arbiter (`ontology-coverage-gate.ts clean`) still reads ITS vocabulary —
> **emitted 9/10, ruled-sound 1**, because the four extended values are outside its ten-type table —
> with `FALSIFIED 0` and `ruled-without-justification 0`; and `completion-gate.ts clean` reads clean
> **done**. The four rulings are in
> [the four extended values](#the-four-extended-values--ruled-with-the-ladder-walked); the census's
> controls (6/6) are quoted beside every zero, because a zero from a scanner that cannot see
> `class_declaration` is a zero about the scanner.
>

> **Status (M60 pass 3 — the ruling table).** Pass 2 adjudicated nine types and left
> `extends` as prose. It is now a registered ruling with a falsifying probe:
> `script/m14/clean-ruled.ts` exports `CLEAN_RULED`, the arbiter runs it, and
> `npx tsx script/m14/ontology-coverage-gate.ts clean` exits **0** with
> **`FALSIFIED 0`** and **`ruled-without-justification 0`** — **emitted 9/10,
> ruled-sound 1**, over 312 admitted files. The new evidence is a PARSE-TREE POSITION
> CENSUS rather than a node-name list: **5,567 declarations, 55 distinct
> (declaration, child) pairs, 0 UNCLASSIFIED**, against a corpus of 2,181 files and a
> second run over the 312 the arbiter walks. See
> [`extends` — RULED, registered and falsifiable](#extends--ruled-registered-and-falsifiable).
> Pass 3 also found and fixed a **defect in the analyzer itself**, unrelated to the
> ruling: an operator-named class declared in the same file read as imported
> (`isExternalClass` false on **24** `implements` edges) and its member set read as
> unreachable, so its `overrides` edges were dropped. Two mutants and one fixture pin
> both halves; see [A spelling mismatch that made both lookups miss](#a-spelling-mismatch-that-made-both-lookups-miss--pass-3).
>
> **Status (M60 pass 2, ontology adversarial review).** The pass-1 body below is the
> 2026-09-28 M14.0 completeness round and is retained as its record. That round
> re-measured it, found **`overrides` was a GAP rather than an absence** and
> implemented it (582 edges, 2,181 files), and **restated 9 of the pass-1 figures**
> because the grammar pin moved to v1.2.8 and the corpus instrument changed — not
> because the corpus grew. Every number carries its instrument and its corpus, and
> the numbers that moved are listed in [Figures that moved](#figures-that-moved-and-why)
> rather than quietly edited. The instruments are named in
> [Instruments](#instruments-every-number-in-this-document-has-one).
>
> **Round-1 findings** are in `reviews/clean/m14-0-clean-completeness.md`.

## Instruments — every number in this document has one

| instrument | what it measures | corpus |
| --- | --- | --- |
| `script/m14/clean-ontology-census.ts` | relationship types, resolution rates, confidence, site lines, endpoint hygiene — **through production `parseFile`**, never `analyze()` | 2,181 files (default: the 312 tracked) |
| `script/m14/clean-extends-overrides-probe.ts` | `overrides` and the pass-2 `extends` reading: grammar inventory (A) and parse-tree semantic counts (B) | 2,181 files |
| `validation/m14/fixtures/clean/extends-construct-probe.mts` | pass 3 — the `extends` POSITION census and the grammar inventory, importing the ruling table's own walk so the evidence and the arbiter cannot drift | 312 tracked + 2,181 wide, both reported |
| `validation/m14/fixtures/clean/extended-census.ts` | pass 6 — the four extended values: served-build vocabulary (A), synthetic shape probes through the arbiter's own detectors (B), and the whole-corpus nearest-construct census (C) | 312 admitted files, `parseFile`-free parse walk |
| `validation/m14/fixtures/clean/index-receiver-census.ts` | pass 6 — CL-G1's price: each `index_access` receiver resolved against the file's PUBLISHED symbols, through production `parseFile` | 312 admitted files |
| `script/m14/clean-ruled.ts` | the ruling table the arbiter consumes; `countOnTree` IS the position census | whatever the arbiter walks |
| `script/m14/ontology-coverage-gate.ts clean` | EMITTED vs RULED-SOUND vs FALSIFIED, per type | 312 admitted files |
| `script/m14/firing-check.ts --files 120 clean` | does each type FIRE through production `parseFile` | 120-file stride sample |
| `script/m14/clean-label-probe.mts` | Q4 — whether each edge's TYPE label is provable against an independent walk of the same tree | 312 files |
| `script/m14/clean-honesty-gate.ts` | resolution, empty names, unknown kinds, ownerless members, crash files — through **`analyze()`** | 312 files |
| `script/m14/clean-completeness-gate.ts` | the grammar's named node types against the spec's buckets | fixtures |
| `script/m14/run-fixtures.ts --lang clean` | 14 fixtures | fixtures |
| `script/m14/clean-mutant-run.ts` | 12 mutants, judged by the shared harness's own rule | fixtures |
| `validation/m14/fixtures/clean/extends-probe-roles-check.mts` | the ruling census's slot ROLES, per declaration, importing the census from the ruling table | the one fixture |
| `validation/m14/fixtures/clean/operator-class-spelling-probe.mts` | the spelling defect's own count: operator-shaped `implements` edges where the flag disagrees with the file | 312 tracked files, `analyze()` |
| `validation/m14/fixtures/clean/extends-probe-roles-regen.mts` | regenerates the probe expectation, preserving every hand-written note | the one fixture |
| `script/m60/rel-type-coverage-gate.ts --langs=clean` | DERIVATION — which emitted types an oracle actually audits | 1 lane |
| `script/m14/differential.ts --lang clean --sample 60` | Q3 — the second-opinion oracle | Clyde + clean-stdlib, 60 files each |
| `validation/m14/fixtures/clean/ampersand-context-probe.mts` | the `&` separator's cost, split into conjuncts that would ADD a row against conjuncts that would name an already-published class | 312 tracked + 2,181 wide files, parse tree |
| `validation/m14/fixtures/clean/references-duplicate-probe.mts` | whether any of those rows duplicates: `references` edges grouped by (source, target, line) through production `parseFile` | 312 tracked files, `parseFile` |

**The two census instruments disagree and both are reported.** `clean-ontology-census.ts`
(2,181 files, `parseFile`) and `clean-honesty-gate.ts` (312 files, `analyze()`) are
different code paths over different corpora, so their totals are not comparable and
are never mixed in one table. The size of the gap is measured rather than waved at:
on the **same 312 files**, `parseFile` yields **30,739** relationships and `analyze()`
**31,241** — a difference of **502 edges (1.7%)**, and it is not spread evenly. The delta
is UNCHANGED by either of this lane's two `references` fixes: pass 4's per-node signature
index and pass 5's `&` separator each made BOTH paths gain the same number of edges — 498
and 59 respectively — which is itself evidence that the edges are read by the analyzer and
not by a pipeline stage:

| type | `parseFile` (production) | `analyze()` (per-file unit) | delta |
| --- | --- | --- | --- |
| `uses` | 1,457 | 1,457 | 0 |
| `overrides` | 306 | 306 | 0 |
| `instantiates` | 122 | 122 | 0 |
| `references` | 10,108 | 10,116 | +8 |
| `imports` | 1,891 | 1,920 | +29 |
| `calls` | 3,798 | 3,886 | +88 |
| `implements` | 712 | 772 | +60 |
| `exports` | 4,837 | 4,935 | +96 |
| `contains` | 7,508 | 7,727 | +219 |

Both are reproducible: the arbiter, the firing check and the census independently
report `calls 3,798 / contains 7,508 / imports 1,891 / exports 4,837 / implements 712`
for the same 312 files, and `parseFile` was run twice with identical totals. The delta
is therefore **the pipeline stages `analyze()` skips**, not run-to-run noise — which is
the reason every production figure in this document is the `parseFile` one.


## Language

- Analyzer file: `src/ast/real-clean-analyzer.ts`
- Parser: `tree-sitter-clean` **v1.2.8** (authored by the project owner; pinned
  `wasm/tree-sitter-clean.wasm` rebuilt from `tree-sitter-clean@7dfe6d12` release
  v1.2.8, published 2026-09-30 to npm, crates.io and PyPI — the prior v1.2.7
  adoption is recorded in `reviews/m60-clean-grammar-127-adjudication.md`).
  The pin is recorded in `validation/m14/grammar-pins.json` (sha256 `001361f63d…`,
  6,791,209 B; verifier `script/m14/verify-grammar-pins.ts`; the round record
  `reviews/functional-family/m60-grammar-pins.md` is cited by several lanes and is NOT in this tree).
  Two facts govern how that hash may be used. **npm's `tree-sitter-clean@1.2.8`
  publishes `grammar.js` / `scanner.c` / `grammar.json` / `node-types.json` but no
  wasm**, so the wired bytes are not claimed to be hash-matched to a published
  artifact. And **a `tree-sitter build --wasm` is not byte-deterministic** — two
  consecutive builds of one `parser.c` at v1.2.8 produced different sha256s — so
  the hash pins the bytes in this tree, not a function of the source. What a
  consumer can require is the reproducible part: the id-order, type-set and
  field-set digests in the same block, measured through web-tree-sitter 0.25.9.
- Language detection: `.icl` / `.dcl` → `clean` in `language-detection.ts`
- Wired in: `engine.ts getAnalyzer` → `RealCleanAnalyzer`
- **Pure AST. ZERO regular expressions** — measured with TypeScript's own
  scanner (`RegularExpressionLiteral` count = 0), and enforced by
  `script/m14/clean-completeness-gate.ts`, which fails on a planted regex
  literal. Note this was already true of the previous version (an earlier
  M49.R2 wave replaced its two literals with `startsWith`/`slice`/`includes`), so
  it is not a round-over-round gain; the gain is that the analyzer no longer
  needs text inspection to find a name at all. The remaining text operations are
  inventoried and classified in [Hygiene](#hygiene-zero-regex-and-what-it-is-checked-against).
- Spec: `script/m14/spec/clean-completeness.json` — all **137** distinct named node
  types the grammar declares are classified, with the gate at
  `script/m14/clean-completeness-gate.ts`.

## The measured surface this analyzer is built against

| | count | instrument |
| --- | --- | --- |
| Clean files measured (312-file corpus + 8 fixtures) | 320 | round 1 |
| **Clean files in the WIDE corpus** (`clean-wide-manifest.txt`) | **2,181** | `clean-ontology-census.ts --wide` |
| AST nodes over the 312-file corpus | 331,079 | round 1 |
| **AST nodes over the 2,181-file corpus** | **3,107,897** | `clean-extends-overrides-probe.ts` |
| **files the pinned grammar parses with no ERROR** | **1,524 of 2,179 (69.9%)** | round 1, at the v1.2.8 pin; **NOT re-measured this round** |
| distinct node types the pinned grammar DECLARES (named) | **141** | `clean-completeness-gate.ts` (round 1 recorded 137) |
| **distinct node types the grammar PRODUCES across the corpus (named + anonymous)** | **199** | `clean-extends-overrides-probe.ts` |
| named types the analyzer HANDLES, each fixture-backed | **102**, all occurring in corpus code | `clean-completeness-gate.ts` (round 1 recorded 99) |
| named types classified `internal_silent` | 30 | `clean-completeness-gate.ts` |
| named types in a `gap` | 1 | `clean-completeness-gate.ts` |
| named types in a `design_decision` | 8 | `clean-completeness-gate.ts` |
| **SymbolKind values observed on 63,012 symbols** | **9, none empty, none `unknown`** | `clean-ontology-census.ts --wide` |
| **symbols with an empty name** | **0** | both census instruments |
| **relationship endpoints equal to the literal `unknown`** | **0** | `clean-ontology-census.ts --wide` |

Two denominators, deliberately not merged: **141** is what the grammar *declares* and
**199** is what it *produces* over the corpus, the difference being anonymous tokens
(`!`, `::`, `(`, `{`, …). A claim of the form "the grammar has N node types" is
ambiguous until the denominator is named, so both are published.

The previous version of this analyzer named **35** of the 137 then-declared named types.
The 100 it did not name covered **81,531 corpus sites**. That is the gap round 1 closed.

## Grammar tree shape (as pinned, v1.2.8)

Everything the analyzer reads is a node **field**, not a child scan. The shapes
that matter:

```
module_declaration        → name: module_name → module_identifier        ("Data" "." "Map")
import_declaration        → module: module_name (REPEATED), alias: module_name
                          → items: identifier | constructor | operator leaf
                                    | class_method_name | constructor_subset
                                    | record_subset | range_operator
type_definition           → name: constructor | body: type_definition_body
                          | parameter: type_variable | rhs: data_constructors
type_definition_body      → rhs: data_constructors | record_definition | constructor | …
data_constructor          → name: constructor | argument: <type> (REPEATED)
record_definition         → record_field → name: identifier | type: <type>
class_declaration         → name: class_name | parameter: type_variable | dotted_type
                          | context: class_context | type: type_function
class_context             → ","-separated constraint list: 474 nodes holding 1,378
                                    constraints, 496 of which name a class
instance_declaration      → name: instance_class | argument: <type> (REPEATED)
                          | context: class_context | type: … | body: code_expression
generic_declaration       → name: identifier | parameter: type_variable (REPEATED)
                          | context: identifier | context_arg: type_variable (REPEATED)
generic_case_definition   → name: identifier | kind | pattern | body
derive_declaration        → name: identifier | <the derived type>
function_declaration      → name: constructor|identifier | pattern (REPEATED) | body (REPEATED)
operator_definition       → name: parenthesized_operator|parenthesized_name|operator
macro_definition          → name: constructor|identifier|parenthesized_* | body (REPEATED)
type_signature            → name: signature_name | type: <type> | context: class_context
                          | fixity: fixity_annotation | body: code_expression
signature_name            → identifier | constructor | parenthesized_operator | parenthesized_name
special_block             → special_member → variable: type_variable | type: <type>
fixity_declaration        → operator | associativity | precedence
foreign_export            → name: identifier
where_block / with_block  → local_binding → (the definition it wraps)
local_binding             → the definition it wraps (a name-bearing child, NOT a field)
application               → function: <callee> (the LEFT-NESTED head) | argument (REPEATED)
single_quoted_name        → the corpus's qualified form: 'Data.Error'.Ok
qualified_identifier      → the alias form: M.lookup
record_expression         → name (REPEATED) | value (REPEATED)
record_update             → record | field: update_field (REPEATED) | value (REPEATED)
field_access              → record | field
type_function             → [domain, arrow, result]   ← the result is child(2)
type_application          → [type, arg, arg, …]     ← the DOMAIN of a function type
strict_type               → "!" + <type>      uniqueness_type  → "*" + <type>
unique_var_type           → "u:" + <type>    dotted_type      → "." + <type>
code_expression           → code { abc_instruction (REPEATED) }
```

Two shapes that are easy to get wrong and are called out because the analyzer
depends on them:

- **An application is LEFT-NESTED.** `f a b c` is
  `application(application(application(f, a), b), c)`, so only the innermost
  application carries the callee. Measured over 23,908 applications, the
  `function` field is 13,102 `application` (the nest), 8,340 `identifier`, 2,045
  `constructor`, 162 `field_access`, 78 `single_quoted_name`, 61
  `unboxed_expression`, 25 `parenthesized_operator`, and 95 across ten more
  shapes (`string`, `paren_expression`, `index_access`, `record_update`,
  `tuple_expression`, `list_expression`, `lambda_expression`, and two
  comprehensions). Reading `namedChild(0)` as "the head" is right for the head and wrong
  for the nest, which is why the head is read from the `function` FIELD and the
  nest is simply ignored.
- **A function type's domain is a `type_application` whose children ARE the
  parameters, in order.** `f :: !A !B -> C` has a two-child domain; so does
  `f :: (OrderBook Int) -> C`, which is why Clean source parenthesises a
  multi-argument type there. Pairing the domain's children with the definition's
  `pattern` fields positionally is therefore sound, and no arrow scan over a
  string is needed (the haskell lane has to do that scan; this one does not).

## Symbol contract

| Field | Supported? | How extracted |
| --- | --- | --- |
| `name` | ✅ | Every declaration reads its grammar field: `module_declaration.name`, `type_definition.name`, `class_declaration.name`, `instance_declaration.name` (the `instance_class`), `generic_declaration.name`, `function_declaration.name`, `operator_definition.name`, `macro_definition.name`, `foreign_export.name`, `generic_case_definition.name`, `data_constructor.name`, `record_field.name`, `type_signature.name` (normalized across all four `signature_name` shapes). **The instance CONTAINER is the one name the source does not spell**: it is `<target>::instance`, so `instance == Collision where …` publishes `Collision::instance`, never `Collision` — see [The phantom declaration](#the-phantom-declaration-the-container-is-targetinstance). |
| `kind` | ✅ | `module`; `type_definition` → `type`; record fields → `property`; ADT constructors → `constructor`; class → `interface`; generic → `interface`; **instance container → `impl`** (it was `class` while the container was named after its target); class/instance members → `method`; `macro_definition` → `macro`; everything else callable → `function`. |
| `ownerName` / `ownerKind` | ✅ | The enclosing module for module-level symbols; a type for its constructors and fields; a class or instance for its members; **and, new this round, the enclosing FRAME for a where/with/let binder** — see [Local identity](#local-identity-where-with-and-let). |
| `qualifiedName` | ✅ | The symbol's QUALIFIED identity. A module-level symbol carries `<module>.<name>` (`StdPathname.Pathname`, `CleanDeclForms.Sized`) — the spelling a consumer writes when two modules declare the same name, and the one the incoming gate's `--binding-collapse` needs to read a `.dcl`/`.icl` pair as ONE declaration; see [The `.dcl`/`.icl` twin](#the-dclicl-twin-a-module-level-symbol-is-qualified-by-its-module). A class/instance member carries its OWNER's (`Sized.sizeOf`), which the store derives from `scope` and which `overrides`/`implements` endpoints are written in. A local carries its frame (`describe.nonNegative`). The MODULE symbol carries none (its name is already the module's qualified name). |
| `visibility` | ✅ | `public` for module-level; **`local` for a where/with/let binder**, which is also what keeps it out of the export surface. |
| `range` (lines + columns + byte indices) | ✅ | the declaration node. A multi-clause function's range extends to the last clause's end. |
| `parameters` | ✅ **REAL** | The definition's `pattern` fields (one field = one parameter, in order) paired positionally with the `type` field's domain argument types. A pattern that binds no single target is named by its own text. |
| `returnType` | ✅ **REAL** | `type_function`'s THIRD child — the one after the `arrow` node. 3,314 symbols carry one. |
| `genericParameters` | ✅ **REAL** | `type_variable`s the signature or declaration binds (1,358 symbols) — and a `type_variable` is a **binding, never a reference**, which is what keeps `a` out of the reference graph. |
| `comments` / `docstring` | ✅ **REAL** | The contiguous comment run immediately above the declaration, plus a trailing comment on its own end row, plus comments inside it. 998 symbols carry comments, 350 carry a docstring. |
| `qualified_calls` | ✅ **REAL** | The qualified call targets the frame's bodies spell, quote-stripped (44 symbols). |
| `complexity` | ✅ **REAL** | Decision points counted while the frame is open, so it is O(1) per decision node and O(n) for the file. |
| `isAbstract` | ✅ | A class/instance member whose only occurrence is a signature. |
| `isStatic` | ❌ | Clean has no static member. N/A. |
| `docstring` on a `macro` | ✅ | same comment rules. |

### The 253-defect: the instance target

`instance Array {} a` carries `array_type` and `type_variable` in the `argument`
FIELD and has **no direct `constructor` child at all**. Measured over the corpus
the field is 782 occurrences on 741 instances, of which only 489 are a bare
`constructor`; the other 293 are `array_type` 127, `list_type` 97, `type_variable`
32, `type_paren` 16, `question_type` 9, `tuple_type` 8, `unit_type` 4. On those 253
declarations — across 203 files — the previous analyzer's
`findChild(node, n => n.type === "constructor")` returned null and the instance was
skipped whole: no Class symbol, no `implements` edge, no member scope, and every
`instance_member` inside it (1,009 corpus-wide) left ownerless or attributed to
the module. The target is now read from the field, and the remaining shapes are
resolved structurally (an `array_type`'s inner type, a `type_paren`'s inner type)
rather than by text. **488 Class symbols → 741.**

### The phantom declaration: the container is `<target>::instance`

An instance needs a symbol to own its members, and the symbol the source declares none of is
the CONTAINER. It used to be named after the instance's target TYPE — `instance == Collision
where …` published a symbol called `Collision`, kind `class` — so a file that declared
`:: Collision` and an instance for it declared the name **twice**, and a file that declared no
`Collision` at all declared it once.

That second case is the expensive one, because the incoming gate resolves on `declCount === 1`
ALONE (`classifyEdge`, `script/m14/incoming-rule.ts` — there is no kind-compatibility test), so
a container is not merely a stray row: it **manufactures resolutions** for a name the project
does not declare. `instance zero ABCInstructionEntry where …` (cloogle.org/backend/Builtin/ABC.icl:19)
made all 17 references to `ABCInstructionEntry` in that project read `resolved`, and the type is
in the Clean STDLIB, not in the repository.

The container is now `<target>::instance` with kind `impl` — the Rust lane's `<target>::impl`
discipline, adopted for the same reason: an implementation is addressable without asserting that
its target is a declaration of this file. Members keep the NOMINAL owner (`instance == Collision`
puts its members on `Collision`), so `implements`, `contains`, `overrides` and every member
endpoint are unchanged; `impl` is not an exportable kind, so a container stops appearing in the
module's export surface.

**Measured, three instruments, all on the 312-file population**
(`validation/m14/fixtures/clean/phantom-census.mts`, `gate-residue-delta.ts`,
`phantom-attribution.mts`):

| | before | after |
| --- | --- | --- |
| container symbols | 699 in 94 files | 699 in 94 files |
| …named after their target (a DECLARATION of it) | 699 | **0** |
| distinct names they published | 112 | 112 (`<target>::instance`) |
| not an identifier at all (`.a`, `[]`, `?`, `?^`) | 150 | n/a |
| named after a name the SAME file declares for real | 93 | 0 |

The gate's own row dump is the receipt (it is `NOT resolved`, so it contains `externalVerified`
too — 10,163 = 2,906 amb + 2,972 unresolved + 4,285 extOK):

- **435 rows left the dump.** 366 name a target that still has a real declaration in the project
  — the ambiguity the phantom was inflating is gone (321 plainly, 45 with an unrelated row now
  sharing their line). The other **69 are `exports` rows** of non-identifier names (`.a`, `[]`,
  `?`), i.e. fabricated export surfaces whose only declaration was the container: the edge itself
  is no longer emitted. That is also why `exports` lost **238** edges — 69 residual ones plus 169
  that had read `resolved` against a coincidental same-named declaration — below the **300**
  distinct `(file, container name)` pairs that are the ceiling on what a rename can remove.
- **1,537 rows appeared, and 100.0% of them are attributed to one of the 11 names only a
  container ever published**: `Int` 654 · `Bool` 426 · `Char` 320 · `Files` 50 · `File` 37 ·
  `World` 24 · `ABCInstructionEntry` 17 · `ParseError` 3 · `ParseWarning` 3 · `Tm` 2 · `Range` 1.
  Their OUTCOME is the point: **1,511 are `externalVerified`** (the stdlib claim the analyzer marks
  with `metadata.isStdlib`, which could not speak while a phantom "declared" the name), **25 are
  honestly `unresolved`** (no claim carries them — `ABCInstructionEntry` is one) and **1 is
  `ambBoth`**.

TABLE 1, the scope production resolves in:

| type | edges | resolved | amb(decl) | amb(kind) | unresolved | extOK |
| --- | --- | --- | --- | --- | --- | --- |
| `references` | 10,113 → 10,113 | 4,245 → 3,074 | 2,747 → 1,808 | 797 → 363 | 1,358 → 1,388 | 1,763 → 3,843 |
| `exports` | 4,834 → 4,596 | 4,603 → 4,434 | 231 → 162 | 8 → 8 | 0 → 0 | 0 → 0 |
| `contains` | 7,559 → 7,579 | 7,559 → 7,579 | 0 | 0 | 0 | 0 |
| **TOTAL** | 30,911 → 30,693 | 21,850 → 20,530 | 3,914 → 2,906 | 1,002 → 568 | 2,942 → 2,972 | 2,205 → 4,285 |

**The honest reading of that table, because the direction is not the obvious one.** The
`references` edge population is IDENTICAL (10,113 both sides) — the fix moved no edge — and the
residual did not fall: `unresolved` rose by 30 and the dump by 1,102 rows. What happened is that
**1,511 rows stopped being a fabrication and became evidence**: `resolved` fell by 1,171 and
`extOK` rose by 2,080, because a claim the project can confirm (`isStdlib`) is allowed to speak
the moment no phantom declares the name, and a row that was `resolved` against a declaration no
source spells is now either verified against the STDLIB or openly unresolved. `amb(decl)` fell
1,008 and `amb(kind)` fell 434 for the same reason — the phantom was a SECOND declaration of
`Int`/`Bool`/`Char` in files that merely implement a class for them.

So: **26 rows became honestly open, 1,511 became honestly closed, and 69 fabricated export edges
disappeared.** The residual's own count is not the metric, and this round is the clearest case
the lane has produced of why.

### The `.dcl`/`.icl` twin: a module-level symbol is qualified by its module

A Clean module is DECLARED in `.dcl` (`definition module X`) and IMPLEMENTED in `.icl`
(`implementation module X`), so a module-scope type, function, class or macro is ONE declaration
written in TWO files. The incoming gate models exactly that with `--binding-collapse`, and its rule
is narrow on purpose: a key becomes ONE declaration only if EVERY declaration answering to it
carries the same NON-EMPTY `qualifiedName` that DIFFERS from the bare name. The difference matters
because `pool-worker.ts` falls back to `qualifiedName = name` for a file-scope symbol, and a
FALLBACK IS NOT A QUALIFICATION.

This analyzer published NO `qualifiedName` at module scope — the rule was "its name is already
unique in the file" — so every module-level `.dcl`/`.icl` pair reached the gate as TWO declarations
and was counted as a name collision. The class/instance half of the same pair already worked,
because a member's `Owner.member` spelling qualifies it (that is what took `overrides` from 2/306
to 306/306 on 2026-10-28).

**The fix is one PASS 3 step:** `qualifiedName = '<module>.<name>'` for module-level symbols.
Members, constructors, fields and locals are untouched (each already has an owner's identity), and
the module symbol is untouched (a module's qualified name IS its name).

| whole population, same arm | before | after |
| --- | --- | --- |
| `references` ambiguous (decl) | 1,808 | **1,011** |
| `exports` ambiguous (decl) | 40 | **12** |
| `calls` unresolved | 75 | **74** |
| `resolved` | 20,958 | **21,791** |
| collapsed keys | 719 | **3,148** |
| qualifiedName aliases indexed | 2,649 | **7,836** |

**The number was priced before it was written.** `validation/m14/fixtures/clean/residual-cause-census.mts`'
sibling instrument (`validation/m14/fixtures/clean/collapse-price.mts`, over the gate's own dump)
predicted 797 collapse-fixable
`references` rows and 28 `exports`; the arm moved exactly 797 and 28. The only same-module cross-kind
pairs the collapse merges are FOUR GENERICS and their case functions (`bimap`, `binumap`, `gEqTest`,
`exampleGeneric`) — a generic and its cases are one entity, which is why that is not an over-collapse.

What this does NOT fix, and the reason is structural rather than a missing spelling: a MODULE's own
name cannot carry a qualification, so a module reference still answers both halves (590 rows), and a
project that names its central type after its module (`Diagnostic.icl` declaring `Diagnostic`) answers
a type position twice (95 rows). Both are ruled in the declaration's `causeRulings`.

Pinned by `clean/declaration-forms` — `qualifiedName: CleanDeclForms.Sized` and
`CleanDeclForms.MaxBound` for module scope, `qualifiedName: null` for the class member beside them —
and by the mutant `clean/module-level-qualified-name-dropped`.

### The import file claim: an unconfirmed claim is a REFUTATION, not a conservative one

A Clean import is `Module:item`, a spelling no symbol can carry, so the lane answers it with a
claim. Two claim kinds exist, and the 2026-10-28 pass emitted the wrong one for every non-stdlib
module: a flat `[Module/Sub.icl, Module/Sub.dcl]` was attached at both import emission sites,
WITHOUT the shared `fileClaimForTarget` guard. A file claim is a statement the project can REFUTE,
and on the arm it refuted **1,177 of the 1,615** claims it made — `extFAIL 1177`, a clause-4 red.
The cause is the language: a Clean module's file is found on a SEARCH PATH, not at the project root
(`UtilStrictLists` lives at `cleantools/Util/UtilStrictLists.icl`; eastwood's `Diagnostic` lives at
`src/sharedUtil/Diagnostic.icl`).

**The fix moves the claim to where the evidence is.** The emission sites state the stdlib
`moduleNamespace` claim only; PASS 3 has `context.projectRoot` and states `importProjectFile` ONLY
where the shared guard confirms a candidate on disk, trying the importing file's own directory first
and the project root second. Measured before and after, whole population:

| `imports` | 2026-10-28 arm | 2026-10-29 arm |
| --- | --- | --- |
| edges | 1,932 | 1,932 |
| `externalVerified` | 755 | **891** (574 file claims + 317 moduleNamespace) |
| `externalRefuted` | **1,177** | **0** |
| unresolved | 0 | **1,041** |

The pricing instrument
(`validation/m14/fixtures/clean/import-claim-pricing.mts`, whole 312-file population) measures the
three candidate sets: **A** project root 438, **B** + the importing file's own directory **+136**,
**C** + anywhere in the project 243 — every hit in all three a file that DECLARES the module. A and B
are implemented; C needs a project-wide file search, which a per-file analyzer does not have and which
is PROPOSED rather than taken
(`validation/m14/proposals/clean-import-file-claim-project-search.md`, with the leaf-ambiguity count
measured: 239 of C's 243 are unambiguous, 4 are eastwood's two `Linter.icl` files).

The 1,041 unclaimed imports are TRUE holes and are ruled in three classes (module on a search path
222 · module in another project 59 · module declared nowhere 760); none is closable by a claim that
is true of this corpus.

### The `implements` residual: the row's LABEL is the evidence

The arm's `implements` column is **701 resolved · 49 ambiguous · 15 unresolved** (it read 417 / 333 /
15 before the class-like rule landed on 2026-10-29), and the 333 were not a name-model wall — they are
the one collision Clean guarantees. An `implements` target is a CLASS,
and a class shares its spelling with the members its instances publish (`instance == Bool` publishes a
member `Bool.==`), so the key `==` answers 37 MEMBER declarations beside the class. Where the class is
an OPERATOR, the declaration parenthesises it (`class (==) infix 4`) while the instance writes it bare;
the analyzer publishes both spellings as the source writes them, and both are right for their position.

**Measured, not asserted** (`validation/m14/fixtures/clean/implements-class-spelling.mts`: the arm's own
`--dump` + the project's symbols over `git ls-files`, 333 ambiguous rows, 333 classified):

| bucket | rows |
| --- | --- |
| decided by the PARENTHESISED spelling — `(T)` is declared class-like and collapses to one | **153** |
| decided by the BARE spelling — `T` is itself the class and collapses to one | **131** |
| no class-like under either spelling — 47 in another project, 2 declared nowhere (`JSONEncode`/`JSONDecode`) | **49** |
| class-like under either spelling that does NOT collapse to one | **0** |

**The analyzer does not act on this, and the reason is a fact rather than a preference.** Rewriting the
edge's TARGET to `(<class>)` would assert a spelling the source does not write in that position, and
`~` (declared BARE, `class ~ a ::`) proves the spelling is a PROJECT fact that a per-file analyzer cannot
know: parenthesising every operator target would turn 7 currently-decidable rows into unresolved ones.
The 284 decidable rows are a GATE-side, label-aware resolution — leave the target as written, take the
class-like declarations of the key under the bare, then the parenthesised spelling, and require ONE
qualified identity. **LANDED 2026-10-29** (`implementsClassLike` in `script/m14/incoming-gate.ts`, the
`classLike` branch in `incoming-rule.ts`), and the arm moved exactly the price: 284 rows, `implements`
417 → 701 resolved, ambiguous 333 → 49, overall resolved 21,791 → 22,075, every other column unchanged,
`extFAIL` still 0. Nothing in THIS file changes for it — and the rule prints its own count on every arm
(`implements class-like resolution: N`), so a language where it moved nothing says so.

### Local identity: `where`, `with` and `let`

A `where` / `with` / `let` binder is a real callable. Measured over the corpus:
**1,911 `local_binding` occurrences** in the corpus, of which **1,821 wrap one of
the three callable definition shapes** (1,361 `function_declaration`, 449
`type_signature`, 11 `operator_definition`) and 90 wrap a bare pattern or an
expression. They publish **1,090 local symbols**, all of kind `function` (a local
signature merges with its definition, and a multi-clause local merges with itself),
and there are **5,085 applications inside where blocks** under them. The
previous analyzer set `currentFunction = undefined` for the whole block — the M11.11
"closure boundary" — so every one of those applications attributed to nothing and
none of the 1,821 binders published a symbol.

The haskell lane solved this exact construct with scoped local identity
(`real-haskell-analyzer.ts:15-30`) and the rule is adopted here unchanged:

- a binder's identity is `${owner}.${name}`, so it can never collide with a
  module-level callable of the same name;
- the identity rides the symbol's `qualifiedName` (so an edge endpoint resolves to
  the right row) while `name` stays the bare declared name — and the F14 name-surface
  gate's C2 admits a local-block callable BY NAME since the M60-C round completed its
  declaration inventory (see [The name surface](#the-name-surface-f14s-c1c2-and-the-m60-c-round));
  C1's population is module-level definitions by its own rule, so a local is not a
  name C1 demands;
- call resolution walks the scope stack, so a local is only ever a target from
  inside its own scope;
- it is `visibility: "local"` and NOT exported — M11.11 §2 is unchanged, and it is
  now stated in `emitExports` rather than being a side effect of the symbol not
  existing.

**42 of the 1,090 locals shadow a name their own frame declares** (`printPools`
inside `printPools`, and `printPools` has an inner `printPools` in the corpus) and
**0 shadow a module-level symbol** — so the shadowing risk that motivated the
scoped identity is real but smaller than it looked, and the measurement is the
reason to say so.

Across the whole corpus, **250 symbols have `ownerName === name`**, and all 250
are Clean's own name-sharing rather than a defect:

| shape | count | example |
| --- | --- | --- |
| a newtype: a data constructor named as its type | 185 | `:: ErrPrefs = ErrPrefs` |
| a local binder sharing its frame's name | 42 | `printPools` inside `printPools` |
| the MODULE named as the symbol | 12 | a `.dcl` for module `Target` declaring type `Target` and three instances of it |
| a one-method class whose method shares the class name | 11 | `class addTabViewItem a where addTabViewItem :: …` (Cocoa's ObjC delegates) |

All four are safe by the same construction: the store keys a symbol row
`${fileId}:${name}:${lineStart}` (`parallel-indexer.ts:2259`), so the rows are
distinct, and resolution also matches `qualifiedName` (`:2734-2736`). The
`Target` case has one visible cost: the module's `contains` edge to its own type
`Target` collides by name and is deduplicated away, so `Target.dcl` publishes the
type and the three instances with correct owners but no module→`Target` edge.
That is the name-keyed `contains`/export dedupe, which is deliberate and pinned by
`instance-target-name-collision.icl`.

### The name surface: F14's C1/C2 and the M60-C round

`script/m14/verify-name-surface-924.ts` (`audit:name-surface`, gate 46) reads this lane's
283 gate-visible files and asks two questions of the published names, computed from the
grammar's own `name:` FIELDS and never imported from this analyzer:

- **C1** — every module-level definition's DECLARED name is published somewhere in its file;
- **C2** — no published function/method name is one the file never declares (the check a
  parameter published as the function's name fails).

Measured at HEAD before the round: **C1 4 / C2 639**. Both classes were adjudicated, and
none of the 643 names is a fabricated name.

**C1's four are parse damage, and the fix is two publication rules in this analyzer.**

| site | what the tree is | rule it broke |
| --- | --- | --- |
| `Pm/PmParse.icl:1201`, `Pm/PmProject.icl:532`, `Util/UtilOptions.icl:385` | the `where` keyword re-lexed as a top-level `function_declaration` (the node absorbs the next local's body as its child) | the reserved-name decline dropped the declaration's NAME along with its frame. `publishParseDamageSymbol` now publishes that name as a flagged row (`metadata.parseDamage`, `visibility: "local"`), and the node STILL opens no attribution frame: the name surface is complete, and the `instantiates -> where -> …` fabrication stays refused |
| `Pm/PmParse.icl:1333` | a case alternative lifted to a top-level `function_declaration` named `Special`, colliding by key with the file's macro `Special c :== …` (line 1222) | the keyed merge let a `function_declaration` merge into a MACRO row. `callableMergeIndex` refuses that merge — a macro is a different entity, not a second clause — so the declaration publishes its own row |

**C2's 639 are all genuine declarations, and the gate's inventory — not the analyzer — was
the incomplete half.** 483 are `where`/`with`/`let`-LOCAL callables (this lane publishes
them by design since the completeness rewrite, and each one is a declaration in the file at
a local scope), 109 are `operator_definition` declarations (Clean's third callable
declaration form, distinct from `function_declaration`), and 47 are operator signatures
whose DECLARED spelling is parenthesised — `(==)`, `(%.)` — while the published spelling is
the M49.R2-normalized `==`/`%.`. The gate's C2 admission set was written against the
595-line pre-rewrite analyzer (which published neither locals nor operators, and passed this
section at the v1.2.7 pin), so admitting only `function_declaration` + `type_signature`
names was complete for the surface it modelled. The inventory now admits every callable
declaration form at any depth — `function_declaration`, `type_signature`,
`operator_definition`, `generic_case_definition` — and unwraps the parenthesised operator
spelling on the DECLARED side only (the parens are the declaration's spelling wrapper, which
is why the symbol and every call site use the bare name). Measured after the completion:
**C2 639 → 0, C1 4 → 0, and the C-PRE control arm still publishes 211 names no declaration
in the file answers**, so the parameter-as-name defect the check exists for is still caught.
The gate now reads `PASS — c/cpp 3/3 + rust 2/2 + go 2/2 + clean 2/2 + 4 self-tests`, and
its emitted evidence records the C2 inventory it modelled (`declarationInventory.byForm`).

## Relationship ontology

The claim table `script/m14/verify-doc-truth-emissions.ts` grades. `Emitted?` is the production analyzer's own set; a `no` names the ruling rather than leaving a blank. The per-sub-kind detail is in [Relationship contract](#relationship-contract).

| Relationship type | Emitted? | How resolved | Confidence model |
| --- | --- | --- | --- |
| calls | yes | application head resolved through the scope stack (a local wins over the module binding); qualified `single_quoted_name`/`qualified_identifier` forms resolve as `reference_qualified` | 0.90 (usage_contextual); 0 of 3,798 edges below 0.7 |
| contains | yes | owner -> member structural edge: module -> members, type -> constructors and fields, class/instance -> methods, local frame -> binders | 1.00 (structural); 0 below 0.7 |
| exports | yes | one per exported name from the `.dcl` definition list, on the symbol's own line | 1.00 (structural); 0 below 0.7 |
| extends | no | RULED: Clean has no inheritance clause; instrument B classified 5,567 declarations with 0 UNCLASSIFIED, registered in `script/m14/clean-ruled.ts` | - (ruled absent) |
| implements | yes | `instance C T` class-name node and `derive g T`; structural, same node's line | 1.00 (structural); 0 below 0.7 |
| imports | yes | one per imported name, joined against the exporting module's export surface | 1.00 (import_based); 84.2% corpus resolution at PROD |
| instantiates | yes | only where the application head is declared as a `data_constructor` in this file; the declined population is measured and published | 1.00 (structural); 0 below 0.7 |
| references | yes | declared type references from signatures, record fields, ADT constructor arguments, type synonyms, class contexts, special blocks | 1.00 / 0.95 (reference_qualified); pass 5 `&`-conjoined references use the same model |
| uses | yes | `field_access` read, `record_expression` construction, `record_update` write, `constructor_pattern` match against a declaration | 0.90 (structural); 0 below 0.7 |
| overrides | yes | instance member supplying a class member (`T.m -> C.m`), in-file class graph | 1.00 (reference_qualified); 0 below 0.7 |
| decorates | no | RULED: Clean macros are values (`name :== expr`); 0 of 583 `macro_definition` carry a declaration | - (ruled absent) |
| renders | no | RULED: no component element; HTML is built by ordinary functions over values (0 render-ish calls, 4 HTML string literals) | - (ruled absent) |
| mixes_in | no | RULED: no member-set composition; `with` is a defining scope and `class_context` composes dictionaries (20 `with_block`, 473 `class_context`) | - (ruled absent) |
| part_of | no | RULED: no textual inclusion; `import` names a module and 0 of 1,328 name a file | - (ruled absent) |

The confidence distribution is measured over the PROD edge population in [Q6](#q6--confident-evidenceclass-and-confidence-are-right); every edge line is part of the dedupe key.

## Relationship contract

| Type | From → To | When | Corpus |
| --- | --- | --- | --- |
| `calls` | callable → callable | an application whose head is a declared callable, resolved through the scope stack so a local wins over the module binding | 2,143 |
| `calls` | callable → qualified name | the head is a `single_quoted_name` (the corpus form, 233 sites) or a `qualified_identifier` (the alias form, 2 sites, both in this repo's fixtures). Target is the source-spelling with its quote characters dropped. | |
| `calls` | callable → class | the head is a declared CLASS name: Clean's implicit dictionary passing makes `C x` a call of `C`'s class method. **84** uppercase applied sites resolve to a class the file declares | |
| `calls` | callable → declared function | the head is a `constructor`-typed node that this file declares as a CALLABLE. Clean lets a constructor be a function and the grammar types both `constructor`, so 939 corpus sites were `instantiates` edges on names that are Clean uppercase FUNCTIONS (`FModified`, `NSMakeSize`, `ApplicationOptionsToFlags`) | |
| `instantiates` | callable → data constructor | the head is a `constructor` this file declares via a `data_constructor` node. **Only these** — see [The 24,986-site row](#the-24986-site-row). | 122 |
| `uses` | callable → record field | a `field_access` read, a `record_expression` construction, or a `record_update` write, where the field is declared in this file. 1,406 edges. The FP family emits no bare VALUE read: a receiver, a parameter or a pattern variable never produces an edge | |
| `uses` | callable → data constructor | a `constructor_pattern` — a MATCH, which is a dependency and not a construction | |
| `implements` | instance target → class | `instance C T` where the class name is the `name` field's own node, on that node's line | 739 |
| `implements` | derived type → generic | `derive g T` — the same shape as an instance: an implementation of a class AT a type | 43 |
| `references` | symbol → type | Clean's `extractDeclaredTypeRefs`: every type a signature, a record field, an ADT constructor argument, a type synonym's RHS, a class context or a `special` block names. **A `type_variable` is a binding and is excluded.** Each edge carries the NAME's own line, not the type expression's start | 9,568 |
| `references` | module → imported module | the module-level dependency, on the module NAME's line | 1,533 |
| `imports` | module → `<module>:<item>` | one per imported NAME, the form `src/ast/import-resolution.ts` joins against the exporting file's export surface. 943 corpus items over 367 selective imports reached nothing before, because every import edge was the wildcard | 1,921 |
| `contains` | owner → member | module → members, type → constructors and fields, class/instance → methods, **and a local frame → its own binders**. The CHILD's own naming line is the anchor that resolves the intended target among same-named siblings (#921) | 7,777 |
| `exports` | module → exported name | one per exported name, on the symbol's own line. Clean has no `export` keyword — a `.dcl`'s definition list IS the interface — so the surface is a first-class edge and not only a property of the exports array | 5,093 |
| `overrides` | instance member → class member | **new this round.** `instance C T where m` supplies the member `m` that `class C` declares abstract. Qualified `T.m -> C.m`, in-file class only, and never a self-edge. | **582** |

**Every relationship carries a 1-based `line_number` on the name-bearing node,
per-site and not per-set** (232,773 of 232,773 at the 2,181-file corpus, 0 absent).
The line is part of the DEDUPE KEY, so a function called from three lines is three
edges at three lines, and a line that is not a positive integer is recorded as ABSENT,
never as 0 (M59.O2).

### The 24,986-site row

One edge class could not be made honest, and the analyzer now emits nothing for it.
The question is what an uppercase applied name that is **not** a data constructor
declared in this file actually is. The population is measured on the AST — every
application whose innermost `function` field is a `constructor`-typed node,
excluding names the file declares via `data_constructor` — because the DECLINED
sites emit no edge and so cannot be counted from the output. Over the **2,179-file**
corpus that population is **24,986 sites**, each classified against what its own
file declares:

| the target is declared in this file as a… | sites | share |
| --- | --- | --- |
| function | 4,472 | 17.90% |
| **not declared anywhere in this file** | 19,566 | 78.31% |
| macro | 465 | 1.86% |
| class | 194 | 0.78% |
| type | 289 | 1.16% |

**19,566 sites (78.31%) name something no file in the corpus declares at all**, so
the analyzer cannot prove a construction. Of the 5,420 the file CAN name, **zero are
data constructors** — that is the population's definition — and 82.5% are functions.
The node type alone proves a
construction in zero cases, so the branch emits nothing, the count is published as
`metadata.declinedInstantiations` (19,430 over the corpus) so the cost is visible in
the analyzer's own output, and the consequence is recorded: **the M14.0.F5 oracle
is red on this lane**, and the disagreement is the point. The oracle derives an
`instantiates` from every `constructor`-headed application, so satisfying it means
asserting a data construction for at least 97% of these sites.

Three edge kinds DO survive an external target because their MEANING does not
depend on what the target is — a `references` edge in a typed position is a type
reference whatever the type is, an `implements` edge is an instance whatever the
class is, and a `calls` edge to a source-spelled qualified name is that call.
This one does not. See `reviews/clean/m14-0-clean-completeness.md` §6.

### Retracted numbers, kept visible

Three figures in this document's history were wrong, and each is named where it was
wrong rather than quietly edited:

- **"1,026 sites, 19.30% real constructors"** — a different population on an earlier
  analyzer state (it counted uppercase applied sites *including* declared
  constructors, before the decline existed), reproducible by no instrument.
- **"4,107 applications inside where blocks"** — actually 5,085, and 42,289 at the
  2,179-file scale.
- **"`qualified_identifier` never occurs in the corpus"** — it does. The 312-file
  census was too small to see it, and the branch was rare rather than dead.

The table above is what `clean-census.ts` recomputes; the corrections tables in the
review §6.1 and §12.1 record each one.

## Supported constructs

Every construct below is read through a grammar FIELD, not a child scan; the shapes are enumerated in [Grammar tree shape](#grammar-tree-shape-as-pinned-v128).

- **Modules and imports** - declaration (`.dcl`) and implementation (`.icl`) modules, `import_declaration` with repeated module names, aliases, and imported items (identifiers, constructors, operators, class methods, constructor/record subsets, ranges).
- **Declarations** - type definitions (ADTs, records, synonyms), class declarations with contexts, instance declarations, generic declarations and cases, `derive` declarations, function and operator definitions, macro definitions, type signatures with fixity annotations, foreign exports, special blocks, `where`/`with` local bindings.
- **Expressions and types** - applications (left-nested; callee read from the `function` field), qualified names (single-quoted and alias forms), record expressions/updates/field access, type applications, strict/unique/unique-var/dotted types, `code` blocks, comprehensions.
- **Coverage** - 102 handled named types, all fixture-backed and all occurring in corpus code; 30 classified `internal_silent`, 1 `gap`, 8 `design_decision`, measured by `script/m14/clean-completeness-gate.ts`.
- **Fixtures** - `validation/m14/fixtures/clean/` (8 fixtures, all passing under `bun run script/m14/run-fixtures.ts`); the M12 fixtures are `Service.icl` and `Negative.icl`.

## Complexity envelope

- `metadata.complexity` counts: `case_expression` 131, `case_alternative` 373,
  `guard_equation` 1,594, `guard` 23, `if_expression` 165,
  `comprehension_qualifier` 172, `binary_expression` 4,981. The previous list
  counted only the first two and neither `if_expression` nor
  `comprehension_qualifier` — 337 sites of real branching, silently uncounted.
- `metadata.patterns` — 20 marks, 8 of them new this round (`Macros` 92 files,
  `Generics` 23, `Specialised Members` 9, `Foreign Function Interface` 7,
  `Operator Fixity Declarations` 12, `Class Contexts` 69, `Qualified Instances`
  11, `Inline Machine Code` 61). Each mark previously existed for hundreds of
  corpus sites that carried no mark at all.
- `metadata.hasTypeInference: true` — a Clean signature IS its type.
- `metadata.analysisVersion: "12.0.0-clean-ast-complete"`.

Measured envelopes - `validation/m12/results/clean-complexity.json`, both runs recorded with load context (`loadQuiet: true`, loadavg 2.9 / 3.22 against a quiet target of 4):

| Run | files | symbols | relationships | wall ms | symbols/s | relationships/s | peak RSS |
| --- | --- | --- | --- | --- | --- | --- | --- |
| fixtures:clean | 2 | 29 | 40 | 357.5 | 81.1 | 111.9 | 259.5 MiB |
| corpus_subset:clean | 309 | 6,338 | 10,878 | 4,483.3 | 1,413.7 | 2,426.3 | 566.8 MiB |

Declared budget: the lane formula's dimension 9 is ms/Knode, not an absolute wall budget; measured **5.60-6.42 ms/Knode**, flat from Q2 to Q4 (22.9x size range against 24.8x time, within 8% of linear) in [Performance](#performance-lane-formula-dimension-9). No O(n^2) hot path: the two tree walks are single passes and the complexity accumulation is O(1) per frame.

## Differential ground truth

- Ground truth: `validation/m12/ground-truth/clean.json` - `truthSource: manual_audit`, source `validation/m12/fixtures/clean/{Service,Negative}.icl`, 134 expected relations.
- Result: `validation/m12/results/clean-differential.json` - `passed: true`, truePositive 134, falsePositive 0, falseNegative 0, unknown 0, precision 1, recall 1.
- The M14.0.F5 oracle is **red for `instantiates` by design**: it derives an instantiation from every `constructor`-headed application, while this analyzer emits only applications whose target the file declares as a `data_constructor`. The declined population is measured and published - 24,986 sites, of which 19,566 name nothing the corpus declares - in [The 24,986-site row](#the-24986-site-row), and the corpus count travels in `metadata.declinedInstantiations`.

## Corpus validation

Corpus-validation evidence: target `clean-stdlib@6971a8af309b2d7efd601cd3fa75dc8fcc4856ff` (74 tracked `.icl`/`.dcl`, 74 measured) - 73 clean files, 1 error file (1.4% any-error), 0 crashes, 0 pipeline mismatches, wall 1,699 ms (`validation/m12/results/clean-corpus-errors.json`). The lane's larger evidence sets are the 312-file tracked set (8,285 symbols / 30,689 relationships after the v1.2.8 grammar wave) and the 2,181-file WIDE corpus (3,107,897 AST nodes), stated with their instruments in [Figures that moved](#figures-that-moved-and-why) and [The measured surface](#the-measured-surface-this-analyzer-is-built-against).


Round 1's before/after table, retained as its record. The "after" column is what round
1 measured; the figures that moved since are restated in
[Figures that moved](#figures-that-moved-and-why) rather than edited here.

| | before | after (round 1) |
| --- | --- | --- |
| symbols | 6,340 | **8,336** |
| relationships | 11,108 | **30,558** |
| exports | 4,443 | **5,093** |
| import edges | 0 (the arrays were the only record) | **1,921** |
| symbols with a `returnType` | 0 | **3,314** |
| symbols with `parameters` | 0 | **1,712** |
| symbols with `genericParameters` | 0 | **1,358** |
| symbols with `comments` | 0 | **998** |
| symbols with a `docstring` | 0 | **350** |
| symbols with `qualified_calls` | 0 | **44** |
| `class` symbols (instances) | 488 | **741** |
| `macro` symbols | 0 | **556** |
| unknown symbol kinds | 0 | 0 |
| empty symbol names | 0 | 0 |
| members without an `ownerName` | 0 | 0 |
| crash files | 0 | 0 |
| symbol-free files | 3 (all legitimately symbol-free include stubs) | 3 |

## The 14 vocabulary values: one verdict each

`EMITTED` means production `parseFile` produced the type on real corpus files.
`RULED` means a written reason **and** a corpus measurement, and the ruling names the
probe and what count would overturn it.

**Two populations, never mixed.** `PROD` is the **312 files `git ls-files` admits** —
the set `script/m14/ontology-coverage-gate.ts` and `script/m14/firing-check.ts` walk,
measured through production `parseFile` at this commit. `WIDE` is the 2,181-file
content-deduplicated corpus (`script/m14/clean-wide-manifest.txt`).

| type | emitted | verdict | PROD edges (312 files) | PROD files | PROD corpus resolution | WIDE edges (2,181 files) | WIDE corpus resolution | self-edges (PROD) |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| `extends` | ❌ not emitted | **RULED** — registered in `script/m14/clean-ruled.ts`; instrument B position census, 0 UNCLASSIFIED of 5,567 declarations; corroborated by instrument A | 0 | — | — | 0 | — | — |
| `calls` | ✅ EMITTED | — | 3,798 | 108 | 98.9% | 27,485 | 99.9% | 809 |
| `uses` | ✅ EMITTED | — | 1,457 | 27 | 100.0% | 11,864 | 99.8% | 1 |
| `contains` | ✅ EMITTED | — | 7,508 | 275 | 100.0% | 57,855 | 100.0% | 0 |
| `imports` | ✅ EMITTED | — | 1,891 | 236 | 84.2% | 11,878 | 97.6% | 0 |
| `references` | ✅ EMITTED | **GAP → implemented in pass 4**, and a **second GAP in pass 5**; an instance member's own `\| C a` published nothing, and a context joined by `&` published only its first conjunct | 10,108 | 275 | 89.0% | 81,534 †† | 99.0% | 55 |
| `exports` | ✅ EMITTED | — | 4,837 | 304 | 100.0% | 37,126 | 100.0% | 293 |
| `implements` | ✅ EMITTED | — | 712 | 103 | 97.2% | 2,990 | 97.3% | 0 |
| `overrides` | ✅ EMITTED | **GAP → implemented in pass 2**; believed missing at handover | 306 | 11 | 100.0% | 582 | 100.0% | 0 |
| `instantiates` | ✅ EMITTED | — | 122 | 9 | 100.0% | 1,459 | 99.9% | 0 |

**† the WIDE column predates this round and was NOT re-measured — see
[WIDE is not re-measurable on this machine](#wide-is-not-re-measurable-on-this-machine).**

**The four EXTENDED values, same populations, same rule.** `RULED` here means the ladder was
walked (R1 no published build adds the construct; R2 a patch would invent syntax the language does
not have; R3 no existing node expresses the relation), the nearest construct was counted, and a
probe exists that would fire on the construct. None of the four is emitted, and each is now in the
denominator's excluded set with a count and a falsifier (`script/m14/spec/clean-completeness.json`).

| extended type | emitted | verdict | PROD edges | nearest construct, counted | detector hits |
| --- | --- | --- | --- | --- | --- |
| `decorates` | ❌ not emitted | **RULED** — a macro applied to a declaration; Clean macros are VALUES (`name :== expr`), 0 of 583 carry a declaration | 0 | 583 `macro_definition`, 3 synthetic shapes 0-ERROR | 0 |
| `part_of` | ❌ not emitted | **RULED** — no textual inclusion; `import` names a MODULE, and 0 of 1,328 name a file | 0 | 1,328 `import_declaration` | 0 |
| `renders` | ❌ not emitted | **RULED** — no component element; HTML is built by ordinary functions over values | 0 | 0 render-ish calls, 4 HTML string literals, 0 constructor+elements | 0 |
| `mixes_in` | ❌ not emitted | **RULED** — no member-set composition; `with` is a defining scope, `class_context` composes dictionaries | 0 | 20 `with_block`, 473 `class_context` | 0 |
Every WIDE cell except `references` is unaffected by passes 4 and 5 by construction: both
changes add edges only under a `class_context`, and no other type's count moved by one.

** †† the `references` WIDE cell is now stale by TWO rounds and must not be quoted.** Pass 4
adds edges under an `instance_member` signature and a `where`-block `local_binding`; pass 5
adds one per conjunct joined by `&` that names a class not already published on its line.
The parse tree says that is **249 conjuncts across the 2,181-file WIDE population**
(`ampersand-context-probe.mts`), so 81,534 is an UNDERCOUNT by an unmeasured amount — the
edge delta was never measured at WIDE, and no number here should be presented as the
current WIDE `references` total. The TRACKED `+59` is the only measured delta.

The `emitted` column is machine-graded by `script/m14/verify-doc-truth-emissions.ts`,
which reads this table and compares each row against the `RelationshipType.*` aliases
`src/ast/real-clean-analyzer.ts` actually constructs. `overrides` moved from a negative
to a positive in pass 2, and the gate is what convicts a doc that claims otherwise.
`extends` leads the table because it is the only type whose absence is a measurement,
and a ruling is the row a reader needs first. It also happens to be the row the gate
needs not to lose — see the finding below.

**A defect in that gate, found by using it.** `verify-doc-truth-emissions.ts`'s
`readClaimTable` row loop is:

```ts
let started = false
…
  if (isRuleRow(cs)) continue
  if (!started) { started = true; continue }   // <-- consumes the FIRST body row
```

The `---` rule row is already skipped by `isRuleRow`, so `started` is still false when
the first data row arrives — and that row is consumed to set the flag and never graded.
**The first row of every claim table in the repository goes uncompared.** Measured on
this lane: with `calls` first, the gate reported `UNDOCUMENTED [clean] calls`; with
`extends` first it reports nothing for clean. That is a gate defect, not a doc defect,
and it is reported to the supervisor rather than worked around silently — the ordering
above is disclosed here for exactly that reason. `script/m14/verify-doc-truth-emissions.ts`
is shared machinery and was not modified. **Re-verified at this commit**: `clean` is
absent from `FALSE_NEGATIVE`, `FALSE_POSITIVE` and `UNDOCUMENTED`, and
`docs/DOC-TRUTH-EMISSIONS.md` records its row as
``calls contains exports implements instantiates overrides references uses imports``
— 9 types, matching the analyzer.

The `files` column is deliberately absent: the census caps its per-type file set at
400, so any type at the cap reads `400` and the number is not a count. Types below the
cap: `uses` 366 files, `overrides` 40, `instantiates` 167.

PROD totals: **30,739 relationships, 8,285 symbols, 312/312 files parsed, 0 parse
failures, 0 degraded fallbacks, 0 empty names, 0 empty/unknown kinds, 0 `unknown`
endpoints, 0 edges without a site line.** WIDE totals: **232,773 edges**. Both read
through `parseFile`; `script/m14/clean-ontology-census.ts` prints the production entry
point in its own header so a reader cannot mistake one for the other.

**These totals moved DOWN by 5 since the previous revision of this document, and the
cause is this lane's own commit `4c850ca97`.** That commit withdrew the phantom `type`
symbol a signature's argument type produces — `widByPtr :: !WID -> Bool` comes back from
the grammar as a `type_definition` with no body and a name field holding the first
argument type. The previous revision of this table was published BEFORE that commit and
was never re-measured after it, so it carried 3 fabricated symbols and the 5 edges that
bound to them:

| | before `4c850ca97` | measured at this commit | instrument |
|---|---:|---:|---|
| `contains` | 7,511 | **7,508** (−3) | `clean-ontology-census.ts` + the arbiter |
| `exports` | 4,839 | **4,837** (−2) | same, both agreeing |
| symbols | 8,288 | **8,285** (−3) | `clean-honesty-gate.ts` |
| total edges | 30,744 | **30,739** (−5) | same, both agreeing |
| `analyze()` path total | 31,246 | **31,241** (−5) | `clean-honesty-gate.ts` |

**The arithmetic is the whole argument that this is the fix landing and not a
regression.** 3 symbols withdrawn, and exactly 3 `contains` (one per withdrawn child) plus
2 `exports` edges unbound: −5 on both paths, and the `parseFile`/`analyze()` gap stays at
**502** because both paths lost the same edges. Every other type's count is unchanged to
the edge, and **every resolution rate is unchanged** (`references` 21.6% intra / 89.0%
corpus, `imports` 2.2% / 84.2%, `calls` 98.1% / 98.9%, `implements` 53.4% / 97.2%, the
other four 100.0% / 100.0%) — re-measured, not assumed. A genuine coverage loss would
have moved resolution, because the withdrawn edges resolved. These did not exist.

`extends` leads the table because it is the only type whose absence is a measurement,
and a ruling is the row a reader needs first.

### `extends` — RULED, registered and falsifiable

**Structural reason.** Clean has no type inheritance. A class constrains its type
parameter (`class Ord a | Eq a`) rather than inheriting from another type, and the
constraint is a DICTIONARY REQUIREMENT, not a supertype relation: `Ord` is not a kind
of `Eq`, `a` is merely required to have both. Publishing it as `extends` would assert a
subtype relationship the language never writes.

**Why the table rules on instrument B and not instrument A.** Instrument A asks whether
the grammar has a RULE for the construct, and for Clean the answer is a clean negative:
the pinned wasm declares **290 node types and 29 field names**, **0** of the 22 probed
supertype node types and **0** of the 17 probed supertype words appear in either, and
**0** of the 29 field names is a supertype slot. But a bare A-ruling for Clean would be
hiding the strongest counter-argument instead of answering it. Clean HAS a `class`
declaration carrying a `class_context`, and `class_context` is the node a reader will
point at: `class Ord a | Eq a` names another class inside a class declaration, and
`instance Ord Int with Eq Int` does the same on an instance. **8 node types the grammar
declares have "class" or "inst" in their name** (`class`, `class_method_name`,
`class_context`, `class_declaration`, `class_name`, `class_member`, `instance_class`,
`instance_declaration`, `instance_member`), and seven of them are produced by this
corpus. A table that listed them would be falsified by the arbiter; a table that
omitted them without saying why would be decoration. So the ruling rests on the
**position** measurement instrument A cannot make: *every slot a Clean declaration
exposes is a name, a member, a context, a parameter annotation, a body or a comment.*

**Instrument B — parse-tree position census, and it is the arbiter's own probe.**
`script/m14/clean-ruled.ts` exports `countCleanExtendsConstruct`, and the evidence file
`validation/m14/fixtures/clean/extends-construct-probe.json` is produced by importing
that same function, so the number and the probe cannot drift apart. The probe walks
every `class_declaration`, `instance_declaration`, `derive_declaration` and
`class_context`, and reports any direct named child no measured slot accounts for.

| population | files | nodes walked | declarations | distinct (declaration, child) pairs | **UNCLASSIFIED** |
| --- | --- | --- | --- | --- | --- |
| TRACKED — what the arbiter walks | 312 | 331,048 | 1,430 (173 class, 741 instance, 43 derive, 473 context) | 55 | **0** |
| WIDE | 2,181 | 3,107,897 | 5,567 (423 class, 2,539 instance, 610 derive, 1,995 context) | 55 | **0** |

Every one of the 55 pairs is in a named role, and the roles are counted, not asserted:

| role | slots | occurrences | what it is |
| --- | --- | --- | --- |
| name | `class_name`, `instance_class`, `constructor`, `identifier`, `class_method_name`, 14 operator-token types | 9,607 | the declared name, or the constraint's name — `class Foo a`, `\| Eq a`, `\| == a` |
| member | `class_member`, `instance_member` | 3,756 | a member the declaration owns |
| parameter | `type_variable`, `type_function`, `type_paren`, `type_application`, `list_type`, `tuple_type`, `array_type`, `dotted_type`, `fixity_annotation`, `generic_kind_type`, `uniqueness_star`, `question_type`, `unit_type` | 5,341 | a type parameter and its annotation |
| context | `class_context` | 393 | a dictionary requirement or composition |
| body | `code_expression` | 135 | the member bodies of an instance or generic class |
| comment | `line_comment`, `block_comment` | 350 | not code |
| parse-error | `ERROR` | 82 | the parser failing; counted apart, never as a construct |

**UNCLASSIFIED is the only bucket a supertype clause could occupy, and it is empty on
both populations.** The whitelist was not written down and then defended — it was
iterated against the corpus, and the three iterations are recorded because each one is
a reading a reader would otherwise have to reconstruct:

1. **230 hits, all `operator_*`** — `class_context > operator_compare` (160),
   `operator_mul` (6), `operator_add` (29), `operator` (4). Read, not assumed:
   `instance == (StrictList a) | == a` (`clean-ide/Util/StrictList.icl:9`) makes `==` a
   class, so an operator token is a constraint's NAME here, the same role `constructor`
   plays 1,496 times for `| Eq a`. All 14 operator node types the grammar DECLARES are
   in the name role, not just the 4 this corpus uses — listing only the observed four
   would have reported a corpus that constrained on `&&` as carrying a supertype clause,
   which is a false conviction of a correct ruling. `operator_definition` is excluded on
   purpose: `name :: type` is a member definition.
2. **15 hits, all type expressions** — `question_type` (`? a`, `?^ a`, `?# a`) 9 and
   `unit_type` (`()`) 6, children of `instance_declaration` and `derive_declaration`.
   An instance target carrying one is annotating a parameter.
3. **0 hits.** The two roles that remained unexercised at each step are the ones a
   supertype would have to occupy, and neither exists.

**Instrument A, corroborating.** `extends-construct-probe.json` → `instrumentA`:

| measurement | value |
| --- | --- |
| node types the grammar PRODUCES over the corpus | 199 (188 over the 312 tracked) |
| probed supertype node types present | **0** of 22 |
| probed supertype words present | **0** of 17 |
| grammar's own declared node types / field names | 290 / 29 |
| supertype words in the declared type table | **0** |
| supertype slot field names in the declared field table | **0** |
| Clean keywords present as declared types (calibration) | **22** of 23 — `class`, `instance`, `where`, `with`, `derive`, `import`, `definition`, `implementation`, `infix`, `special`, `generic`, `if`, `case`, `let`, `export`, `qualified`, `as`, `from`, `module`, `of`, `::`, `\|`. The one absent is `deriving`, which the tree-sitter-clean grammar spells `derive`. |

The calibration row is what makes the negative meaningful: the table is demonstrably
capable of holding Clean keywords, so "absent" means absent rather than "the probe holds
nothing". The 11 `dotted_type` children of `class_declaration` were read one by one —
they are kind annotations on a type parameter (`class List .l e` → `.(a .e)`), not
supertypes.

**What would overturn this ruling.** The probe pushing a single hit, which is what a
grammar that added a supertype clause would produce on the first file that used it: any
`class_declaration` / `instance_declaration` / `derive_declaration` / `class_context`
carrying a named child outside the 55 measured pairs. Or a tree-sitter-clean release
declaring a node type or field name among the 22 and 30 probed. Or a corpus file in
which a class names another class in a position that is not `class_context`. **All three
are satisfiable by a correct implementation**, which is what makes this a falsifiability
claim rather than a decoration — and the arbiter flips the row to FALSIFIED by itself,
with no supervisor action, if the first happens.

**The limitation this ruling cannot retire, stated rather than implied.** The pinned
grammar does not record the difference between a dictionary requirement `| Eq a` and a
composition `with Eq Int` — same `class_context` node, same fields, no field marking a
constraint as a base type. So the ruling rests on the **absence of a supertype SLOT**,
not on the presence of a constraint, and no probe over this wasm could decide it by
reading a `with` clause. If a future tree-sitter-clean distinguishes them, the
composition form becomes a separate question this ruling has not answered.

### The four EXTENDED values — RULED, with the ladder walked

`decorates`, `part_of`, `renders` and `mixes_in` are the vocabulary's extended values. They
published **zero rows** in this lane and had no ruling, which is the state the coverage gate reads
as a GAP: absent from `implemented` and absent from `excluded`. They are now ruled, and the ruling
is three measurements rather than a sentence, because a zero has three possible causes and only one
of them is a ruling:

| part | question | instrument |
| --- | --- | --- |
| A | does the SERVED BUILD declare the construct? | `validation/m14/measurements/clean-grammar-nodes.json` (143 declared named types of 290 ids, digest `001361f63df7`) |
| B | if the language had the syntax, would the GRAMMAR read it? | synthetic shapes parsed through the served wasm, run through the arbiter's own detectors |
| C | does the CORPUS contain the construct, and what is the nearest thing it does contain? | the whole admitted population, 312 files, 312 parsed, 0 failed |

```
npx tsx validation/m14/fixtures/clean/extended-census.ts \
  --json validation/m14/measurements/clean-extended-census-2026-10-28.json
```

**Controls are part of the instrument.** The vocabulary scan reports 6/6 control families
(`class_declaration`, `instance_declaration`, `import_declaration`, `macro_definition`,
`with_block`, `index_access`), and part C counts each of them in the corpus (173 class declarations,
741 instances, 1,328 imports, 583 macro definitions, 20 `with` blocks). A zero from a scanner that
cannot see `class_declaration` would be a zero about the scanner; these can see all six.

| type | ladder | measured, whole population | falsifier that would retire it |
| --- | --- | --- | --- |
| `decorates` | R1 no published build adds a macro-application node; R2 a patch would invent application syntax; R3 no node composes a macro with a declaration | **583 `macro_definition` sites, 0 carrying a DECLARATION**; vocabulary 0 of 6 stems except the accounted `fixity_annotation` | a `macro_definition` whose named child is a declaration |
| `part_of` | R1 no inclusion construct; R2 no preprocessor to patch in; R3 no node includes a file | **1,328 `import_declaration`, 0 module paths naming a FILE**; vocabulary 0 of 6 stems | an import whose target is a file path |
| `renders` | R1 no component node; R2 components are not syntax Clean has; R3 no node carries a rendered component | **0 detector hits**, 0 render-ish calls, 4 HTML **string literals**, 0 constructor+elements | a call constructing a component element whose tag denotes a declared component |
| `mixes_in` | R1 no mixin clause; R2 composition would be invented; R3 no node composes a member set | **0 detector hits**, 20 `with_block` (0 with a declaration child), 473 `class_context` (0 with a declaration child) | a `with_block`/`class_context` carrying a declaration |

**FOUR TRAPS, EACH MEASURED AND NAMED, because each is the argument a reader will make.**

1. **The grammar's `macro_definition` is not a macro applied to anything.** Clean's
   `name :== expr` is a compile-time VALUE bound to a name (`NSViewCloseButton :== 0`,
   `apply :== \f x -> f x`), and the grammar names the node `macro_definition`. The analyzer
   publishes it as a `macro` symbol (556 of them) and the lane's symbol contract records that
   mapping; what the tree never contains is an ARGUMENT LIST, so there is nowhere for a decorator
   to be applied. `decorates` is not this construct and this construct is not `decorates`.
2. **The one vocabulary hit is accounted for, not hidden.** The `annotat` stem matches
   `fixity_annotation` — the `infixl 2` part of a fixity DECLARATION. It annotates an operator's
   fixity, not a declaration, and the lane already publishes fixity declarations; listing it as a
   decorator would be the same defect as calling `class_declaration` a supertype (which this file
   already records for `extends`).
3. **`with` is a SCOPE, not a mixin.** `f x = y with y = x + 1` parses with 0 ERROR nodes as a
   `with_block` inside the function body — a let-like binding block. The synthetic probe for it was
   written correctly only after the first draft used ML's spelling (`with … in …`) and produced an
   ERROR node; that error would have been read as "the grammar cannot read `with`", which is the
   `(b)` cause in the census's own header and not a ruling.
4. **`Tag "<div>"` is a string, not an element.** The `renders` probe's positive control fires on a
   constructor applied to an element-looking STRING. That is deliberate: it proves the detector can
   see the nearest miss, and reading it as a component element would attribute a `renders` edge to
   a value that has no declared component as its tag. The corpus contains **0** such sites.

**COUNTER-ARGUMENTS THAT ARE ALREADY PUBLISHED AS SOMETHING TRUE.** Clean DOES relate declarations:
1,328 `imports`, 473 `class_context` `references` (436 edges at this population), 772 `implements`
and 306 `overrides`. The rulings claim only that none of those is the extended relation — an import
is a module dependency, a context is a dictionary requirement, an instance implements a class. The
labels the constructs earn are already emitted; re-labelling any of them would assert a relation
the language never writes, which is the one edge this table must not fabricate.

**THE DENOMINATOR MOVED, AND THAT IS THE POINT.** `extends` was already excluded (1), and the four
add four more, so applicable drops **13 → 9** and the nine emitted types are the whole denominator.
`npx tsx script/m14/coverage-block-gate.ts clean` reads **9 implemented / 9 applicable / 5 excluded,
0 problems**; `npx tsx script/m14/ontology-coverage-gate.ts clean --fresh` still reads ITS ten-type
vocabulary — **emitted 9/10, ruled-sound 1** (`extends`), `FALSIFIED 0`,
`ruled-without-justification 0` — because the four extended values are outside that table; and
`bun run script/m14/completion-gate.ts clean` reads clean **done**. The rulings are registered in `script/m14/clean-ruled.ts`
(`countCleanDecoratesConstruct`, `countCleanPartOfConstruct`, `countCleanRendersConstruct`,
`countCleanMixesInConstruct`), so the arbiter walks the same functions the census ran — a control
that exercised a re-implementation would test the re-implementation.

### CL-G1 — the index gap, PRICED rather than waved away

`xs.[i]` (`index_access`, 307 sites) emits nothing, and the reason recorded at M14.0 was
"it needs a type the analyzer does not have". That sentence is true and it is not a price. The
price was measured on 2026-10-28 over the same 312 files, through production `parseFile` plus a
parse-tree walk, and it splits the 307 sites by where the receiver can resolve:

| receiver | sites | could a per-file analyzer name it? |
| --- | --- | --- |
| identifier receiver | 263 | only if the NAME is the target — a bare value read |
| of those, a symbol the FILE PUBLISHES | **33** | yes, and it would still be a value read (`treeItems.[i]`, `lines.[i]`, `subdirs.[i]`) |
| of those, names nothing published (locals, parameters, pattern variables) | 230 | no published symbol to name |
| qualified / field receivers | 3 | no — the leaf is a field of a value, not a symbol |
| expression receivers (application, binary, case, record access) | 41 | no — needs a type |

**The 33 are not a free win, and that is the finding.** This lane's `uses` contract is written as
`callable → record field` / `callable → data constructor`, with the explicit sentence *"The FP family
emits no bare VALUE read: a receiver, a parameter or a pattern variable never produces an edge"*
(Relationship contract, above). An indexed CAF is a VALUE read. Publishing the 33 would either
contradict that rule for one node type or require redefining `uses` lane-wide, re-measuring the
1,457 existing edges and their FP audit. That is a design change with its own fixture, mutant and
before/after — not a case to bolt on while closing a ruling — so **CL-G1 stays a recorded gap with
its price attached** (`script/m14/spec/clean-completeness.json`), and the number a successor needs
to decide is on the page instead of in a memory.

**FALSIFIER:** a decision that `uses` admits bare value reads (with the 1,457-edge re-measurement
and the FP census that decision owes), or a type-carrying pass in the resolver that names the
indexed value's type — either turns CL-G1 from a gap into an implementation.

### `overrides` — a GAP the handover belief got wrong

At handover `overrides` was believed missing alongside `extends`, and no ruling existed
for it — a type with no ruling is not RULED, it is unmeasured. Measuring it produced a
non-zero count, so the belief was wrong in the direction that matters.

**Why Clean HAS the construct.** Clean has no `override` keyword, so every keyword-based
probe is unavailable — which is exactly why the absence survived. It has **typeclasses**:
`class Show a where show :: !a -> String` declares `show` **abstract**, and
`instance Show Thing where show t = …` supplies it. At type `Thing` the compiler selects
the instance's `show` in place of the class's. The project already records this
equivalence for the language Clean descends from:
`docs/analyzers/haskell.md:57` states
`` `instance C T where m ...` → `overrides T.m -> C.m` ``, and the F# lane reads the
keyword (`real-fsharp-analyzer.ts:656-669`, `Dog.Speak -> Animal.Speak`).

**Instrument B measurement, before the branch existed.** `clean-extends-overrides-probe.ts`
instrument B1: an `instance_declaration` member whose name is in the `class_declaration`'s
member set, resolved against a **corpus-wide** class index:
**1,036 occurrences across 110 files, 78 distinct classes**, of 1,480 instance members
examined (1,480 of 1,480 had their class declared somewhere in the corpus).

**What ships is narrower, deliberately.** The in-file guard leaves **582 edges across 40
files**. The difference is the point: an `implements` edge survives an external target
because its meaning does not depend on what the class is (this document's own 24,986-site
row). An `overrides` edge **does** — it asserts this member is the implementation of
*that specific class member*, so a class declared in another file is a claim about a
declaration the run never read. The honest count is the in-file one: **582**.

**The one place it would have been wrong, and was.** The first implementation emitted
**642** edges, of which **60 were self-edges** (`List._cons -> List._cons`), all from
polymorphic instances of a locally-declared class (`instance List [] a where _cons …`
in clean-stdlib/`_SystemStrictLists.icl`). A polymorphic instance publishes no symbol of
its own, so its members are attributed to the class and the two composed endpoints are
identical. `frameOwner !== className` now refuses them; the mutant
`clean/overrides-self-edge-guard-dropped` proves the refusal is load-bearing.

### A spelling mismatch that made both lookups miss — pass 3

**An operator is a class name in Clean, and the two sites spell it differently.**

| site | spelling | corpus |
| --- | --- | --- |
| a DECLARATION | `class (==) infix 4 a :: !a !a -> Bool` — the symbol name keeps the parentheses | `clean-stdlib/StdOverloaded.icl:23`, `StdFile.icl:373` |
| an INSTANCE | `instance == Bool :: !Bool !Bool -> Bool` — bare | `clean-stdlib/StdBool.dcl:10`, `eastwood/src/sharedUtil/Range.icl:31` |

The analyzer read the declaration's `name` field verbatim as `(==)` and the instance's
as `==`. Every lookup keyed on the bare spelling therefore missed, and it missed in two
places at once:

**1 — `implements.isExternalClass` was false 24 times.** The flag exists to say which of
the two cases an `implements` edge is: the class is declared in this file, or it is
imported. Almost every Clean class IS imported, so `true` is the normal case and the flag
is the only thing stopping a reader assuming otherwise. Measured over the 312-file corpus
with `analyze()`: **24 `implements` edges carried `isExternalClass: true` for a class
declared in the same file** (`clean-stdlib/StdFile.dcl` and `StdFile.icl`, class
`(<<<)`). The external count fell **555 → 531** and the false-external count is now **0**.
No edge was added, removed or relabelled; one metadata field was wrong on 24 of 772.

**2 — the `overrides` in-file guard could not see those classes' member sets.** Same
miss, and here it silently DROPPED edges rather than mislabelling them: `classMembers`
was keyed `(==)` and read as `==`, so the guard refused the edge for a class the file
declares. **0 new edges on the 312-file corpus**, and the reason is worth stating because
it is why the defect survived two rounds: the corpus spells its operator-named classes on
ONE line (`class (==) … ::`), and the one-line form gives the member set nothing to read.
So the aggregate count could not see it and neither could the differential. It is pinned
by `clean/extends-probe-roles`, which declares `class (>>=) a where` in the `where` form
and requires `overrides Thing.>>= -> >>=.>>=`.

**The same miss was in this lane's honesty gate.** `implements.classNotDeclaredHere` reads
`classNames`, built from interface-kind symbol names, so it inherited the paren
mismatch: **318 → 306** after the same correction. The two figures are *not* the same 24
edges and are not comparable — that bucket's predicate is
`!resolvable(target) && !classNames.has(target) && !typeNames.has(target)`, which is
narrower than the flag's, so 12 of the 24 were already resolving by `qualifiedName` and
never entered it. Both numbers are recorded rather than reconciled, because reconciling
them would mean changing a predicate whose exact shape is the gate's business.

**Why no count-based check on this lane could have found it.** Both halves leave the
edge totals intact or lower, the labels correct, the endpoints qualified and the site
lines right. `verify-doc-truth-emissions` compares emitted type NAMES; the census
compares totals; the differential has no oracle for either field. The only instrument
that sees it is a fixture written to name the spelling, and the spelling is only visible
in a file that declares an operator-named class in the `where` form — a shape this corpus
does not contain.

**And the lane's own hygiene gate caught the fix's regression.** The first version of
`isLocallyDeclaredOperatorClass` guarded with `/^[A-Za-z_][A-Za-z0-9_']*$/`, and
`clean-completeness-gate.ts` failed it:

```
FAIL analyzer contains 1 regex literal(s): /^[A-Za-z_][A-Za-z0-9_']*$/
```

This file's rule is stronger than the M49.R2 policy — **zero** `RegularExpressionLiteral`
nodes — and the gate convicted the commit that added the fixture meant to prove the
correction. Replaced with `isPlainIdentifierName`, a character test in the same shape as
the file's other two character predicates. The gate is load-bearing and this is the
second time on this lane it has caught something (the first is in
[Hygiene](#hygiene-zero-regex-and-what-it-is-checked-against)).

### A dictionary requirement on a member's own signature — pass 4, a GAP found by asking the coverage question

**The question no instrument in this lane was asking.** Every existing census answers "how many
edges of each type does the analyzer emit". None answers "of the constructs the grammar produces,
how many does the analyzer READ". Those come apart, and the gap between them is invisible to a
count, because a construct that is read and thrown away and a construct that is never read both
contribute nothing to a tally.

Asked directly, at PROD (312 files): **473 `class_context` nodes, 113 of them publishing no edge
carrying a `*_context` discriminator, and 20 of those publishing NO edge at all.** The 20 are a
dictionary requirement written on a member's own signature — `instance C [!a] | Ord a` says it on
the instance, `cmp :: ![!a] ![!a] -> Bool | Ord a` says it again on the member, and the second
statement is the one that travels with the member's type:

| grandparent of the `class_context` | unread at PROD | shape |
| --- | --- | --- |
| `instance_member` | 13 (8 after the fix) | `instance C T where m :: … \| C a` |
| `local_binding` | 6 (6 after the fix; the `where`-block form reads through a different route) | `stolacc :: … \| fromChar a` inside a member's body |
| `ERROR` | 1 | a parse-error region; damage, and declared as such |

**The defect was a KEY, not a missing branch.** Both passes file a signature under
`declarationKey(frame, owner, name)` — a string each derives independently — and for an instance
member they disagree. Traced by instrumenting both sides, diagnostics removed before the commit:

```
DIAG decl L11 name=== key=|::==      owner=-       the declaration pass does not know the instance's target
DIAG sig  L11 name=== key=|[a]::==   existing=…    the emitting pass is inside the instance's scope
```

The lookup missed, `applySignature` never ran, and the signature's types **and** its class context
were read and then discarded. This is why the population of unread constructs was invisible: the
reading code was already written and already correct — it was being handed nothing.

**The fix indexes signatures by the node's own id** (`signaturesByNode`), an identity the two
passes cannot disagree about. `processTypeSignature` reads the node index first and falls back to
the key; `joinParameters` keeps the key lookup, because it is handed a definition node and not the
signature. `ctx.signatures` keeps its first-per-key contract, so nothing reading by key moved.

**A first attempt at this was wrong, and the fixture caught it.** Filling the node index from
`ctx.signatures.get(key)` gave the second and third `cmp` members the FIRST one's info — one member
emitted three signatures' edges and two members emitted none (52 relationships instead of 56).
Reading once per NODE fixes it. `readSignature` is never called twice for one node, and it IS called
once per node where two nodes share a key, because a colliding key is the failure the index exists
to survive.

**Measured, PROD, 312 files, production `parseFile`:**

| | before | after |
| --- | --- | --- |
| `references` | 9,551 | **10,049** (+498) |
| `references` corpus resolution | 88.3% | **88.9%** |
| total edges | 30,187 | **30,685** (+498) |
| **pass 5, same instrument, same 312 files** | **before** | **after** |
| `references` | 10,049 | **10,108** (+59) |
| `references` corpus resolution | 88.9% | **89.0%** |
| total edges | 30,685 | **30,744** (+59) |
| distinct (source,target,line) `references` groups | 9,570 | **9,629** (+59) |
| `references` groups holding more than one edge | 387 | **387** (unchanged) |
| `references` `analyze()` | 10,057 | **10,116** (+59) |

Those are pass 4's numbers and pass 5 then moved all three again — `references`
**10,049 → 10,108**, resolution **88.9% → 89.0%**, total **30,685 → 30,744**. The table
above is left at its pass-4 state because it is the record of what pass 4 did; the current
figures are the verdict table's and Q5's. Pass 5's own movement is in
[`&` is a second spelling of `,`](#the-two-spellings-are-one-construct-pass-5).
**And 30,744 is itself no longer current**: commit `4c850ca97`, which landed after both
passes, withdrew 3 phantom symbols and the 5 edges bound to them, so the total is now
**30,739** — [measured, with the arithmetic, at PROD totals](#prod-totals-30739-relationships-8285-symbols-312312-files-parsed-0-parse). The
rows below that read 8,288 are pass-4/pass-5 snapshots of the same population and are left
as the record; no `references` count in them moved, and `references` is what these two
passes were about.
| every other type | — | **unchanged to the edge** |
| symbols, empty names, unknown kinds, unknown endpoints, edges without a line, degraded | 8,288 / 0 / 0 / 0 / 0 / 0 | 8,288 / 0 / 0 / 0 / 0 / 0 |
| `references` self-edges | 54 | **55** |

**The one new self-edge is stated rather than smoothed.** `clean-stdlib/StdList.icl:16` reads
`== -> ==`: the member is named `==`, it implements the operator class `==`, and its context is
`| == a`, so the edge is TRUE and the label is right. It is still a self-loop, and `references`
already carries 54 of them from another branch. A guard that removed this one alone would leave the
other 54, so the guard belongs with them and is **not** part of this change — reported, not fixed.

**What is still unread, with the count.** 8 sites remain under `instance_member` and 6 under
`local_binding`, and they are a SECOND defect with a different mechanism, not a remainder of this
one: their `class_context` is not being read because `readClassContext` splits a constraint list
at `,` CHILD nodes only, and the corpus also writes `&`. Measured on the node shapes:
`|\tEq a & Eq b` is `[\"|\"*, constructor, type_variable, "&\"*, constructor, type_variable]` — a
six-child list whose separator is `&`, which `readClassContext` does not treat as a boundary, so
`Eq` after the first `&` is dropped. That is why 5 of the 8 `instance_member` sites that pass 4
recovered are the single-constraint ones and the multi-constraint ones did not. The `&` fix is
one token in one predicate and is NOT made here, because reading `| Eq a & Eq b` as two
constraints emits **two identical `references` edges on one line** — `== -> Eq` twice — and
whether that should be deduped or is a true multiplicity is a naming decision this lane has not
made. Recorded as a limitation with its measurement, not left as an unstated gap.

### The two spellings are one construct — pass 5

**The question.** Limitation 8 said a `|` context joined by `&` was read only up to the
first `&`, and declined to fix it. Pass 5 asked whether the objection still held, by
measuring the thing the objection was about.

**`&` is a second spelling of `,`.** Not a judgement — the child shape, with the token
swapped and nothing else changed:

```
| == a            ->  !| operator_compare type_variable
| == a & UList a  ->  !| operator_compare type_variable !& constructor type_variable
```

(`clean-stdlib/StdOverloadedList.dcl:5,8`.) That is the same two-spellings-one-handler
shape the analyzer already handles for a fixity written on the signature line rather than
as its own declaration. Over the corpus, `class_context` carries exactly three unnamed
child types — `|`, `,` and `&` — at 1,995 WIDE nodes: `{"&":504, ",":214, "|":1995}`.

**The population census, which is what turned it from a limitation into a GAP.**

| population | files | `class_context` | with `&` | conjuncts a fix ADDS | conjuncts a fix DUPLICATES |
| --- | --- | --- | --- | --- | --- |
| TRACKED (`git ls-files`) | 312 | 473 | 85 | **62** | **47** |
| WIDE (deduplicated manifest) | 2,181 | 1,995 | 365 | **249** | **264** |

Both columns are conjuncts, not contexts, and they are counted by reading each
`class_context` twice — once as the analyzer read it and once as a `,`/`&`-separated read
— so the comparison is between two walks of the same tree rather than between an
assertion and a number. A context can drop more than one conjunct
(`| toReal a & toReal b & toReal c` drops two), which is why 89 contexts yield 109
conjuncts at PROD.

**Why the fix was safe, measured rather than argued.** The previous round's blocker was
that `| Eq a & Eq b` would publish two identical edges on one line, and that whether to
collapse or keep them was unanswered. `pushRel` answers it: it collapses on
`source|type|target|line` (`src/ast/real-clean-analyzer.ts:3279`). The A/B, through
production `parseFile`, changing only the `&` in that one line:

| | `references` edges | distinct (source,target,line) | groups with >1 edge |
| --- | --- | --- | --- |
| `,` only | 10,049 | 9,570 | 387 |
| `,` and `&` | **10,108** | **9,629** | **387** |

The third column is identical per discriminator, so the fix adds 59 edges and 59 **new**
groups and changes the duplicate count by zero. That 387 pre-exists this fix and is
recorded in `references-duplicate-probe.json`; it is not clean's to attribute here.

**The movement.** `references` 10,049 → **10,108** (+59), corpus resolution 88.9% →
**89.0%**, total 30,685 → **30,744**, and the same +59 on the `analyze()` path
(10,057 → 10,116), which is the evidence that the edges are read by the analyzer and not
by a pipeline stage. No other type moved by one; symbols stayed at 8,288; 0 empty names,
0 unknown kinds, 0 unknown endpoints, 0 edges without a line, 0 below 0.7.

**`&&` is deliberately not handled.** It is 0 of the 1,995 contexts, and handling an
unobserved token would be a claim no measurement supports.

**What pass 5 cost in honesty.** It began by asserting a corpus count that was a dead
branch, and shipped two commits before that was found — the first commit's message
claimed "0 of the 226 repeat the class already published", which was unreachable rather
than measured, and the real figure is 264. The withdrawal is
`2f37a66d6`; the probe that now measures both categories is
`validation/m14/fixtures/clean/ampersand-context-probe.mts`, and the A/B that settles the
doubling question is `references-duplicate-probe.mts`.

### WIDE is not re-measurable on this machine

The 2,181-file census was attempted twice at this commit and **both attempts aborted**. Load
average 28.07 on 8 cores, with ten lanes running:

```
attempt 1  [BB-PARSE-ERR] …/ObjectIO Examples/life/LifeGameExample.icl  memory access out of bounds
           [BB-PARSE-ERR] …/Libraries/ObjectIO/ObjectIO/world.icl         memory access out of bounds
attempt 2  (nice -n 19)  [BB-PARSE-ERR] …/ObjectIO Examples/life/Life.icl  memory access out of bounds
           [BB-HANG] parser stuck 120s on …/ObjectIO Examples/life/Life.icl — exiting
```

**This is NOT the parser-robustness finding the previous round recorded, and the correction
matters.** That round recorded the file as varying "each run"; today both runs died in the same
directory, `clean-libraries/Examples/ObjectIO/ObjectIO Examples/life/`. And the file is not
pathological: `Life.icl` parses through production `parseFile` **in isolation in 1,519 ms** with 46
symbols and 199 relationships. 1.5 seconds of work cannot take 120 seconds. A wasm
`memory access out of bounds` on work that completes standalone is a resource-contention artifact
of the shared machine, and the previous round's attribution to "a different file each run" was
reading noise as signal.

Consequence, stated: **the WIDE column of the verdict table is not re-verified at this commit** and
one of its cells (`references`, 81,534) is known to be stale. The arbiter's own population — the
312 admitted files — was measured end to end at this commit with no degradation, and the PROD column
is what every verdict rests on.

## The six questions, per emitted type

The questions fail independently, so each is answered with its own instrument and its
own denominator. Q1 (Exists) is a source derivation and is not re-measured here; it is
answered "the analyzer constructs it" for the 9 EMITTED types because each has a
`pushRel` call site, and "no call site exists" for `extends`.

### Q2 — Fires

The counts above. Every one of the 9 EMITTED types produced a non-zero count on 2,181
real files through production `parseFile`, so none is dead code. `extends` is the only
type that produces nothing, and it is RULED rather than dead.

### Q3 — Correct (an independent oracle agrees)

`script/m14/differential.ts --lang clean --sample 60`, the lane's existing read oracle
(`deriveCleanEdges`), 60 files each from Clyde and clean-stdlib.

**Every figure below is a statement about ONE ROTATION's 60 files, not about the
corpus, and consecutive runs on an unchanged commit do not agree.** The gate's
`coldPoolPick` (differential.ts:927) increments `state.rotations[laneKey]` on every run
and seeds its draw with `${laneKey}:rot${rotation}:fresh`, preferring never-sampled
files; the counter lives in a state file outside the repo, so it advances across
invocations. Two runs at this commit, both exit 6, both `files=60`:

| | Clyde run A | Clyde run B | clean-stdlib run A | clean-stdlib run B |
| --- | --- | --- | --- | --- |
| rotation | `rot 20` | `rot 21` | `rot 20` | `rot 21` |
| tree truth edges | 1,314 | 1,177 | 667 | 655 |
| covered by the analyzer | 787 (59.9%) | 700 (59.5%) | 618 (92.7%) | 606 (92.5%) |
| MISSING (truth derives, analyzer does not) | 527 | 477 | 49 | 49 |
| analyzer edges | 1,322 | 1,214 | 972 | 941 |
| UNEXPLAINED (analyzer emits, truth does not) | 671 (50.8%) | 610 (50.2%) | 482 (49.6%) | 462 (49.1%) |
| heuristic (confidence < 1.0) | 0 | 0 | 0 | 0 |
| unexplained by label | `references=383, calls=278, overrides=6, implements=2, instantiates=2` | `references=368, calls=234, overrides=6, instantiates=2` | `calls=208, references=191, implements=44, overrides=39` | `references=196, calls=191, overrides=39, implements=36` |

The two `clean-stdlib` unexplained-by-label rows are also not the same set of labels in
the same order, which is the point: one repo, one commit, two runs, two different
answers. **The stable readings are the ones that did not move** — `MISSING` 49 on both
clean-stdlib rotations, `heuristic` 0 on all four, `COMPARED WITH NO TRUTH: overrides`
on all four, and `overrides` 6 comparable on Clyde / 39 on clean-stdlib in both. Clyde's
MISSING moves 477↔527 with the rotation, so **the 24,986-site `instantiates` argument
below holds at any rotation and its exact count does not.**

**After pass 5, at rotations 24 and 25 — and these are NOT comparable to the table above,
which is the whole point of the rotation.** The fix landed between the two runs, and the
rotation advanced too, so no difference below is attributable to the fix:

| | Clyde | clean-stdlib |
| --- | --- | --- |
| rotation | `rot 24` | `rot 25` |
| tree truth edges | 1,275 | 654 |
| covered by the analyzer | 783 (61.4%) | 631 (96.5%) |
| MISSING | 492 | 23 |
| analyzer edges | 1,284 | 893 |
| UNEXPLAINED | 629 (49%) | 399 (44.7%) |
| heuristic | 0 | 0 |
| unexplained by label | `references=380, calls=241, overrides=6, instantiates=2` | `references=195, calls=127, overrides=39, implements=38` |

`clean-stdlib` MISSING reads **23** here against 49 at rotations 20 and 21 — the same
repository, on the same commit, moving by more than half between runs, with the analyzer
unchanged in between. That is the rotation, not a measurement, and it is why the pass-4
claim that these figures "reproduce to the digit" was withdrawn. What survives at every
rotation measured here: the lane is RED, `heuristic` is 0, and `overrides` is compared with
no truth on both lanes. Pass 5 adds 59 `references` edges at PROD whose target the oracle
derives no row for, so on a like-for-like rotation pass 5 would be expected to RAISE
`unexplained` by up to 59 — and this run cannot show that, because the rotation moved too.
**That expectation is not measured and is not claimed as a result.**

**Two more rotations measured at this commit, and the point is now a range rather than an
anecdote.** Same command, same analyzer, minutes apart, and the rotation counter now reads
`rot 2` (the counter lives in a state file outside the repo and was evidently reset between
rounds, which is itself a reason not to quote any of these as a fixed figure):

| | Clyde | clean-stdlib |
| --- | --- | --- |
| rotation | `rot 2` | `rot 2` |
| tree truth edges | 1,316 | 658 |
| covered by the analyzer | 875 (66.5%) | 618 (93.9%) |
| MISSING | **441** | **40** |
| analyzer edges | 1,384 | 924 |
| UNEXPLAINED | 661 (47.8%) | 419 (45.3%) |
| heuristic | **0** | **0** |
| unexplained by label | `references=478, calls=175, overrides=5, instantiates=3` | `references=200, calls=143, implements=41, overrides=35` |

An earlier invocation in the same session, on the same commit, gave Clyde `MISSING 527` and
`clean-stdlib MISSING 49`. So Clyde's MISSING has now been observed at **441 / 477 / 492 /
527** and clean-stdlib's at **23 / 40 / 49** across six runs of one commit — a spread wider
than any analyzer change this lane has made. Consolidated, the quantities that are **stable
across every rotation measured here** are the ones worth reading: the lane is RED on both
repos; `heuristic` is **0** on both; `overrides` is `COMPARED WITH NO TRUTH` on both, with
0 truth rows; and `overrides`+`instantiates` account for every `MISSING` row printed in the
per-lane samples on both repos — i.e. the whole `MISSING` population is the
`declinedInstantiations` family below, not a construct the analyzer fails to read. The
*rates* move with the sample; the *shape* does not.

**The oracle's declared limitation, stated rather than glossed.** `deriveCleanEdges` is a
separate walker over the SAME grammar, so a grammar bug present in both paths is
invisible to it. This lane's 30.1% parse-failure rate (limitation 0 below) is exactly
such a class: a shape neither walker can read is a shape neither can disagree about.

**This differential is RED on the lane, and the disagreements are named rather than
smoothed.** The `instantiates` half is the 24,986-site row below: the oracle derives an
`instantiates` from every `constructor`-headed application, so Clyde's 477–527 MISSING
is the oracle asserting constructions the analyzer declines to invent. The
`references`/`calls` unexplained halves are the oracle's stricter name-matching, not
fabrications — see Q4, where an independent tree walk finds **0** label violations.

**`overrides` has NO oracle, and that is now a live cost.** The harness prints
`COMPARED WITH NO TRUTH: overrides` and classifies all 45 sampled `overrides` edges as
unexplained, which its own message calls "a confident fabrication". They are not — the
Q4 probe below proves each target is a real `class_member` — but the differential cannot
know that, because `deriveCleanEdges` derives no `overrides` rows. Implementing the type
made this lane's differential **redder**, and the oracle that would clear it is in
shared `script/m14/differential.ts`. Reported, not edited.

### Q4 — Labelled (the edge carries the right type)

`script/m14/clean-label-probe.mts` walks each file's tree a second time, reading only
grammar `name` fields, and asks whether each edge's claim is provable. 312 files,
production `parseFile`:

| claim | checked against | violations |
| --- | --- | --- |
| `instantiates` target IS a `data_constructor` in the same file | `data_constructor.name` | **0** |
| `uses` with `isRecordField` target IS a `record_field` in the same file | `record_field.name` | **0** |
| `calls` with `isClassMethodCall` target IS a `class_declaration` in the same file | `class_declaration.name` | **0** |
| `implements` target IS a class declared in the same file | `class_declaration.name` | 5 of 2,990 — all external by nature (`==`, `FileEnv`, `toString`, `NSLayoutAnchor`, `NSLayoutXAxisAnchor`), each flagged `isExternalClass` by the analyzer |

**The strongest argument that `overrides` is the WRONG label, and the corpus's answer.**
The counter-argument is that an instance member *implements* an abstract member and
overrides nothing — there is no prior definition being replaced, so `implements` (already
emitted at the instance level) is the honest word. The corpus settles it three ways: (a)
the project's own Haskell lane, whose typeclasses are the same construct, publishes
exactly this pairing as `overrides`; (b) the class member is ABSTRACT, so it is not a
definition and there is no definition being replaced, which is why the edge is directed
instance→class and never the reverse; (c) relabelling it `implements` would put an edge
whose SOURCE is a method into a label whose sources every other lane's oracle derives as
a type or a class, and would double-count one relationship under two labels since the
instance-level `implements` edge already exists. The mutant
`clean/overrides-relabelled-as-implements` pins (c).

### Q5 — Resolved (both endpoints bind to a real symbol)

Two rates per type, because resolving only inside the emitting file would convict every
edge to an imported symbol. `intra` = both ends bind in the emitting file; `corpus` =
both ends bind anywhere in the sample, under the store's own three strategies
(bare name, `Owner.member`, leaf after the first `.`).

**The rates below are PROD — all 312 admitted files, re-measured at this commit through production
`parseFile`.** The previous revision quoted the 2,181-file WIDE population, which
[could not be re-measured](#wide-is-not-re-measurable-on-this-machine) at this commit, so quoting
it would have meant publishing a number this commit cannot reproduce. Where a WIDE figure is the
one the workstream compares against, it is named as WIDE.

- **100.0% intra and corpus:** `contains`, `exports`, `overrides`, `instantiates`
- **98.9% `calls` corpus, 99.9% WIDE; `uses` 100.0% corpus, 99.8% WIDE**
- **`implements` 53.4% intra / 97.2% corpus** (WIDE: 97.3%). The intra gap is by design: 306
  `implements` edges name a class this file does not declare, because almost every Clean
  class is imported. `clean-honesty-gate.ts` counts them as
  `implements.classNotDeclaredHere` and accepts them explicitly rather than leaving a
  reader to infer the reason from a missing symbol.
- **`references` 21.6% intra / 89.0% corpus** at PROD (WIDE, pre-pass-4: 19.3% / 99.0%). The
  corpus rate at PROD is 88.9% and the WIDE rate is 99.0%, and the gap between them is a
  statement about the populations, not a contradiction: PROD is 312 files and an
  edge whose target type is declared in a file outside that 312 cannot resolve. The
  intra figure is the honest one for a
  reader: 7,866 edges name a type or context this file does not declare
  (`references.externalTypeOrContext`, counted by the honesty gate). This is the
  reference point the workstream names — CSS `references` resolves at both ends on 66.8%
  of its edges; clean's `references` resolves at 99.0% corpus-wide and **19.3%
  intra-file**, and both numbers are published because a reader asking "does this edge
  bind?" and a reader asking "does this edge bind *in this file*?" get different answers.
- **`imports` 2.2% intra / 84.2% corpus** (WIDE: 97.6%). The intra figure is near zero **by
  construction and correctly so**: an `imports` edge's target is `<module>:<item>`, a
  name bound in ANOTHER file. An intra-file rate near 100% here would mean the analyzer
  was resolving imports to the importing file, which would be wrong. The PROD corpus rate
  (84.2%) is below the WIDE rate (97.6%) for the same reason `references` is: the
  exporting module is frequently outside a 312-file sample and inside a 2,181-file one.

### Q6 — Confident (`evidenceClass` and confidence are right)

Measured over **30,739 edges at PROD (312 files, production `parseFile`)**, re-run at this commit.
The previous revision quoted the 2,181-file WIDE population, which could not be re-measured here;
WIDE's total was 232,773 and its per-type distribution is unchanged for every type except
`references`, because pass 4 adds edges at 0.95 and touches no other type.

| type | confidence distribution (PROD) | edges < 0.7 | `evidenceClass` the pipeline assigned |
| --- | --- | --- | --- |
| `calls` | 0.90 × 3,798 | 0 | `usage_contextual` |
| `uses` | 0.90 × 1,457 | 0 | `structural` |
| `contains` | 1.00 × 7,508 | 0 | `structural` |
| `imports` | 1.00 × 1,891 | 0 | `import_based` |
| `references` | 1.00 × 1,528 · 0.95 × 8,521 | 0 | `reference_qualified` |
| `exports` | 1.00 × 4,837 | 0 | `structural` |
| `implements` | 1.00 × 712 | 0 | `structural` |
| `overrides` | 1.00 × 306 | 0 | `reference_qualified` |
| `instantiates` | 1.00 × 122 | 0 | `structural` |

**Heuristic ratio: 0 of 30,739 edges (0.000%) are below 0.7.** The same ratio holds at WIDE:
0 of 232,773. The honesty contract §4
requires that ratio to be countable, and it is — as exactly zero. Two honest notes
attached to that number:

1. **0.9 is not 1.0.** `calls` and `uses` sit at 0.90 because the callee/field is
   resolved against a name set, not a type — a name match can be shadowed by a binding
   this file's own parse did not surface. The contract's threshold is 0.7, so these are
   above it, but they are inferences and are priced as inferences.
2. **Symbols carry no `evidenceClass` at all** — 0 of 63,012 symbols have one
   (`evidenceTally` in the census reads `ABSENT` for the whole population). Only
   relationships carry a tier. That is a store-schema observation, not a lane defect,
   and it is recorded here because a reader looking for a symbol-level evidence tier will
   not find one.

### DERIVATION findings: **4 types + 1 sub-family**

`script/m60/rel-type-coverage-gate.ts --langs=clean`, **re-run and reproduced at this
commit** (pass 3):

```
CHECK 1 — DERIVATION: every emitted type has an oracle derivation
  clean        4 un-audited: ["contains","exports","imports","uses"]
  4 findings in 1 lanes
baseline: 104 recorded, 3 NEW, 103 repaid
REGRESSIONS (not in the recorded debt):
  DERIVATION|clean|emits `exports` but the differential audits ["calls","extends","implements","instantiates","overrides","references"]
  DERIVATION|clean|emits `imports` but the differential audits ["calls","extends","implements","instantiates","overrides","references"]
  DERIVATION|clean|emits `uses`    but the differential audits ["calls","extends","implements","instantiates","overrides","references"]
```

**A fifth, narrower finding that the gate cannot see because it counts TYPES, not
sub-families.** The differential DOES audit `references`, and pass 4's 498 new edges are
counted `unexplained` because `deriveCleanEdges` has no rule for a member signature's
dictionary context. Measured on clean-stdlib at this commit: edges 941 → 985 and
unexplained 462 → 488 across three rotations, with `MISSING` unmoved at 49. So the
sub-family `references.class_context`-on-an-`instance_member`-signature is emitted,
stored and compared against nothing — the same condition as the four types above, one
level down. The rule that would close it belongs in `deriveCleanEdges` in the shared
`script/m14/differential.ts`; **not edited** (§8).

**Three of the four are NEW, not recorded.** The gate's own baseline line says so:
`3 NEW`. Only `contains` appears in `validation/m60/ledger.json`'s recorded debt, so
`exports`, `imports` and `uses` are un-audited types the ledger does not yet know about.
That is a ledger-completeness finding about shared state, not about this lane — the
lane-side number is 4 either way, and the derivations needed are unchanged.

Those four are emitted, stored, and compared against nothing: **57,855 + 37,126 + 11,878
+ 11,864 = 118,723 edges (50.8% of the lane's payload)** ride in no oracle. The gate's
audited set for clean is `["calls","extends","implements","instantiates","overrides","references"]`.

Two of the six audited labels are audited **in name only**: `deriveCleanEdges` derives no
`extends` and no `overrides` rows, so both compare 0/0 and agree with
themselves without a single disagreement to disagree about — the structural defect class `ontology-coverage-gate.ts` exists for. The
`overrides` half is visible above in the differential's `COMPARED WITH NO TRUTH` line;
the `extends` half is invisible precisely because the count is 0 on both sides.

**Emitting `overrides` did NOT raise this count from 4, and that is worth being precise
about.** The gate derives the audited set from the harness's own allowlist, and
`overrides` was already IN clean's audited set — so publishing the type left the count
at 4. But an audited label with no oracle behind it is a worse state than an unaudited
one, not a better one: an unaudited type is visibly unchecked, while an audited one
looks checked and compares 0 against 0. The count did not move; the risk behind it did.
That is the same shape as the `extends` row below.

**Paying this down needs shared machinery, so it is reported and not done.**
`script/m14/differential.ts`'s `deriveCleanEdges` (exported at line 16735) is the only
place clean's read oracle lives, and it is supervisor-owned. The four oracles needed,
each derivable from grammar fields with no analyzer import:

| type | the derivation, from `deriveCleanEdges` |
| --- | --- |
| `contains` | for every `module_declaration`/`type_definition`/`class_declaration`/`instance_declaration` whose `name` field is set, push `contains owner -> child` for each child whose own `name` field is set, anchored on the child's line |
| `exports` | for a `.dcl`, every module-level symbol whose `name` field is set is exported (Clean has no `export` keyword — the definition list IS the interface) |
| `imports` | for each `import_declaration`, one edge per `items` child and one `<module>:*` when the item list is empty, target `<module>:<item>` |
| `uses` | for each `record_field.name`, `field_access.field`, `record_expression.name` and `record_update`'s `update_field`, push `uses owner -> field` when the field is declared in the file |

`extends` needs no oracle while it stays ruled at 0. `overrides` needs
`{label:"overrides", from:`${instanceTarget}.${member}`, to:`${className}.${member}`}`
for an `instance_declaration` whose class appears in a `class_declaration` member set —
the same pairing `clean-extends-overrides-probe.ts` instrument B1 already computes, so
the rule exists and is measured.

## Gates re-run at this commit

Every command below was run in this worktree on `analyzer/CLEAN` at this commit, and
the result is the one printed — not a remembered one. `npx tsc --noEmit -p tsconfig.json`
was clean before the doc edits and after them.

| command | result | exit |
| --- | --- | --- |
| `npx tsc --noEmit -p tsconfig.json` | no output | 0 |
| `bun run script/m14/verify-name-surface-924.ts` (2026-11-04, M60-C) | **`PASS — c/cpp 3/3 + rust 2/2 + go 2/2 + clean 2/2 + 4 self-tests`**; the clean section reads 283 files / 3,156 module-level `function_declaration` definitions with **C1 0 / C2 0**, C2's inventory 4,328 `function_declaration` + 3,323 `type_signature` + 244 `operator_definition` + 18 `generic_case_definition` declarations incl. 1,537 local-block callables, and the C-PRE control arm still flags **529 declared names unpublished / 211 undeclared names published** — see [The name surface](#the-name-surface-f14s-c1c2-and-the-m60-c-round) | 0 |
| `npx tsx script/m14/ontology-coverage-gate.ts clean --fresh` | `walk: 312/312 files (100.0%)  newly walked 312, resumed 0` then `emitted 9/10   ruled-sound 1   FALSIFIED 0   ruled-without-justification 0` — **re-run at this commit, `--fresh` is mandatory, see [the arbiter's false 0/10](#what-the-arbiter-reported-and-why-it-was-wrong)** | **0** |
| `npx tsx script/m14/ontology-coverage-gate.ts --coverage` | 14 lanes can be ruled for, `clean` among them | 0 |
| `npx tsx script/m14/coverage-block-gate.ts clean` | **9 implemented / 9 applicable / 5 excluded, 0 problems** — the four extended values are now RULED in the 14-value table (pass 6) | 0 |
| `npx tsx validation/m14/fixtures/clean/extended-census.ts --json validation/m14/measurements/clean-extended-census-2026-10-28.json` | 312/312 parsed, 0 failed; vocabulary controls **6/6**; declared FIELDS 29 with **0** construct-stem hits; **0 detector hits on all four types**; nearest constructs counted (583 macro_definition / 1,328 import_declaration / 0 render-ish calls, 4 HTML strings / 20 with_block, 473 class_context); KEY SPACE 2,831 keys, **0 construct-name keys**, 14 substring matches inspected as data (`include_builtins`, `slot`, `…AnnotationS`) | 0 |
| `npx tsx validation/m14/fixtures/clean/index-receiver-census.ts --json validation/m14/measurements/clean-index-receiver-census-2026-10-28.json` | **307 `index_access` sites** — 263 identifier receivers of which **33 name a published symbol** and 230 nothing published, 3 qualified/field, 41 expression. **CL-G1 stays a gap**: every nameable receiver is a VALUE read, which the lane's `uses` contract excludes by rule | 0 |
| `bun run script/m14/completion-gate.ts clean` | **clean is DONE** — all six conditions pass; the declaration is `validation/m14/instruments/clean/incoming-declaration.json` (312/312, 30,868 edges, closure exact) | 0 |
| `npx tsx script/m14/verify-ruling-tables-registered.ts` | **18 tables on disk, 18 registered, `unadjudicated lanes : 0  ()`, `PASS`** — and `clean` is in the on-disk set and in the registry, so this lane is no longer named by any list (§8 item 1, since resolved) | 0 |
| `npx tsx script/m14/firing-check.ts --files 120 clean` | `9/10 fired, 16416 edges, 120/120 files`, `degraded 0`, 0 parse failures, 0 empty names, 0 unknown kinds, 0 unknown endpoints — **and the digest reads `MISSING:` on every lane, so its `analyzerStableDuringRun: true` is vacuous; see [report item 6](#reported-to-the-supervisor-not-fixed)** | 0 |
| `npx tsx script/m14/clean-ontology-census.ts` | 312/312 parsed, **30,739** edges, 8,285 symbols, 0 empty names, 0 unknown kinds, 0 unknown endpoints, 0 edges without a line, 0 degraded. `--wide` **ABORTED twice** — see [WIDE is not re-measurable](#wide-is-not-re-measurable-on-this-machine) | 0 |
| `npx tsx script/m14/clean-ontology-census.ts --limit 120` | 120/120 parsed, 16,039 edges — a DIFFERENT 120 files from `firing-check`'s stride sample (first-120-of-sorted vs round-robin-per-repo), which is why the two disagree on totals, and why both populations are named wherever either is quoted | 0 |
| `npx tsx validation/m14/fixtures/clean/extends-construct-probe.mts` | TRACKED 0 UNCLASSIFIED / WIDE 0 UNCLASSIFIED; instrument A 0 of 39 probed | 0 |
| `npx tsx validation/m14/fixtures/clean/ampersand-context-probe.mts` | TRACKED 473 contexts, 85 with `&`, conjuncts **62 ADD / 47 DUPLICATE**; WIDE 1,995 contexts, 365 with `&`, **249 ADD / 264 DUPLICATE**; unnamed child types `{&:504, ",":214, \|:1995}` | 0 |
| `npx tsx validation/m14/fixtures/clean/references-duplicate-probe.mts` | TRACKED 312 files, **10,108** `references` edges, 9,629 distinct (source,target,line) groups, **387** groups with more than one — byte-identical to the `,`-only A/B on both the total and the per-discriminator breakdown | 0 |
| `bun run script/m14/clean-honesty-gate.ts` | 312 files, 8,285 symbols, **31,241** relationships, **no violations**; `implements.classNotDeclaredHere` **306**, `references.externalTypeOrContext` **7,866** (`analyze()`, see Instruments) | 0 |
| `bun run script/m14/clean-completeness-gate.ts` | 141 declared named node types, 141 classified, **all checks pass** | 0 |
| `npx tsx script/m14/clean-mutant-run.ts` | **12 mutants, caught 12/12**, every one made the suite red. The two `&` mutants are caught by `clean/ampersand-class-context` alone and in OPPOSITE directions — `…separator-dropped` fail 0 → 1 with 10 problems, `…repeat-published-per-conjunct` fail 0 → 1 with 4 | 0 |
| `npx tsx script/m14/run-fixtures.ts --lang clean` | clean: **pass 14, fail 0**, `fixture baseline gate: no regressions` (12 after pass 4 added `instance-member-signature-context`, 13 after pass 5 added `ampersand-class-context`, 14 at the pass-6 census round) | 0 |
| `npx tsx validation/m14/fixtures/clean/extends-probe-roles-check.mts` | **PASS** — 18 declarations, 23 (declaration, child) pairs, 0 unclassified, 0 ERROR, 0 MISSING | 0 |
| `npx tsx validation/m14/fixtures/clean/operator-class-spelling-probe.mts` | 772 `implements`, 198 operator-shaped, 174 external (correct), **0 external-but-local** (read 24 before the fix), 0 instances reading a parenthesised class name | 0 |
| `npx tsx validation/m14/fixtures/clean/extends-probe-roles-regen.mts` | idempotent: regeneration leaves the expectation byte-identical, 0 notes dropped | 0 |
| `npx tsx script/m60/rel-type-coverage-gate.ts --langs=clean` | 4 DERIVATION findings (`contains`, `exports`, `imports`, `uses`), 3 NEW; checks 2/3/4 pass — **and it OVERWRITES the repository-wide results file, see report item 8**; restored with `git checkout --` in the same minute, nothing committed from it | 1 |
| `bash script/m14/no-regex-gate.sh` | `real-clean-analyzer.ts` contributes **0** of the tree's 4 regex literals (all 4 are `real-svelte-analyzer.ts`), and the census half prints `regex census gate PASSED` | **1** — the script's last line is `sys.exit(1 if rows else 0)` over `src/ast` as a whole, so the exit is **1 because of another lane's file**, not clean's. The previous revision of this row recorded 0, which this script cannot return while any analyzer in scope carries a literal; the per-file attribution above is the part that is clean's to answer |
| `npx tsx script/m14/differential.ts --lang clean --sample 60` | **RED, exit 6, seven runs at this commit** — and the figures MOVE between runs because the gate rotates its 60-file sample (`coldPoolPick`, differential.ts:927). Run A (pre-pass-4): Clyde `truth=1314 covered=787 (59.9%) MISSING=527 \| edges=1322 unexplained=671 (50.8%)`, clean-stdlib `truth=667 covered=618 MISSING=49 \| edges=972 unexplained=482 (49.6%)`. Run B (pre-pass-4): Clyde `truth=1177 covered=700 MISSING=477 \| edges=1214 unexplained=610 (50.2%)`, clean-stdlib `truth=655 covered=606 MISSING=49 \| edges=941 unexplained=462 (49.1%)`. Run C (post-pass-4, rot 22/23): Clyde `truth=1314 covered=787 MISSING=527 \| edges=1322 unexplained=671 (50.8%)`, clean-stdlib `truth=664 covered=615 (92.6%) MISSING=49 \| edges=985 unexplained=488 (49.5%)`. Runs D/E (this round, rot 2): Clyde `truth=1316 covered=875 (66.5%) MISSING=441 \| edges=1384 unexplained=661 (47.8%)`, clean-stdlib `truth=658 covered=618 (93.9%) MISSING=40 \| edges=924 unexplained=419 (45.3%)`. `heuristic=0` and `COMPARED WITH NO TRUTH: overrides` on all seven. **Clyde MISSING has now been observed at 441/477/492/527 and clean-stdlib's at 23/40/49 across six runs of ONE commit — the spread is wider than any change this lane has made, which is what makes the rotating sample unusable for a per-label claim (§8 item 4 in the Q3 discussion).** **Pass 4 RAISED clean-stdlib's `unexplained` 462 → 488 and its edges 941 → 985: the oracle `deriveCleanEdges` has no rule for a member signature's class context, so the 498 new edges are counted as unexplained. That is the correct label given the oracle's coverage and it is a DERIVATION gap, named below.** See [Q3](#q3--correct-an-independent-oracle-agrees). Writes no artifact on a scoped run, by design | **6** |
| `bun run script/m14/verify-doc-truth-emissions.ts` | repository `FAIL` (7 FALSE_NEGATIVE / 42 UNDOCUMENTED / 15 NO_CLAIM_TABLE) — **`clean` in none of them**; its row reads 9 types at line 424 and is byte-unchanged by pass 4 | 0 |

**Q3 is red, and the red is not new — but "reproduces to the digit" was wrong and is
withdrawn.** Earlier revisions of this document claimed the 527/49 MISSING counts and the
50.8%/49.1% unexplained rates "reproduce the figures already recorded … to the digit".
Two runs at this commit do not: Clyde moved 527→477 MISSING and clean-stdlib moved
462→482 unexplained, because the gate rotates its sample (`coldPoolPick`,
differential.ts:927). The claim being withdrawn is not a rounding matter — it asserted a
determinism the instrument does not have, and a reader checking it would have found two
different answers and no explanation. What survives is the qualitative reading, and it is
the same at both rotations: the lane is RED, and the red is composed of the same labels.
`unexplained-by-label` at rotation 21 is `references=368, calls=234, overrides=6,
instantiates=2` on Clyde and `references=196, calls=191, overrides=39, implements=36` on
clean-stdlib; at rotation 20 it was `references=383, calls=278, overrides=6, implements=2,
instantiates=2` and `calls=208, references=191, implements=44, overrides=39`. Two of those
labels are not analyzer defects at all — `overrides` has no oracle by construction
(limitation 8), and the `instantiates` MISSING rows are the 24,986-site row's
`declinedInstantiations` family, where the analyzer deliberately declines to name a
receiver it cannot type. The oracle is shared (`script/m14/differential.ts`) and was not
modified.

**A rotating sample is the wrong instrument for a per-label claim, and that is a
reportable defect in shared machinery.** A figure that answers a different question on
each run cannot settle whether a label is fabricated, and `MISSING` on Clyde moving 10%
between adjacent rotations is larger than most of the effects a reader would use this
gate to judge. The fix is in `coldPoolPick` or in its caller: pin the rotation for a
scoped `--lang` run (or seed from the lane key alone, dropping `rot${rotation}`), so a
scoped probe is deterministic while the full-sweep rotation keeps its never-repeat
property. **Not edited** — `script/m14/differential.ts` is supervisor-owned.


**The one gate that must be run with `bun`, not `npx tsx`.**
`script/m14/verify-doc-truth-emissions.ts` reads `__dirname` at line 131, which is not
defined in ES-module scope, so `npx tsx` dies with
`ReferenceError: __dirname is not defined in ES module scope` **before reading a single
doc** — and it exits 0 while doing it, so a caller that only checks the exit code reads
it as a pass. Two lanes' worth of honesty gate is in that trap. The file is shared
machinery and was not modified; the fix is `import { fileURLToPath } from "node:url"`
plus `const __dirname = path.dirname(fileURLToPath(import.meta.url))`, or a `.cts`
rename.

**The fixture gate takes `--lang`, and a bare language argument is silently ignored.**
`script/m14/run-fixtures.ts` reads its lane list from `process.argv.includes("--lang")`
at line 1532 and from nothing else, so `run-fixtures.ts clean` does **not** scope to
clean: it runs every lane and exits **6**, on a finding about two *other* lanes —
`fixture-lane gate: 2 fixture director(ies) no runner lane claims: lua, r`, 12 and 18
expectation files respectively that nothing executes. Measured at this commit. The
correct invocation is `npx tsx script/m14/run-fixtures.ts --lang clean`, which prints
`summary: {"clean":{"pass":11,"fail":0}}`, `fixture baseline gate: no regressions`, and
exits 0. The bare form is the more dangerous of the two errors this document records,
because the output it produces is a real gate result about someone else's lane rather
than an error — and the `lua`/`r` orphan finding it surfaces is **not** clean's to fix.

## Reported to the supervisor, not fixed

9 findings outside this lane's ownership. Each is stated so it can be applied
without re-deriving it. None was worked around silently. One of them (1) has since been
fixed by the supervisor and is kept for the failure mode; the other eight are open.

1. **RESOLVED, by the supervisor, in `11825cff1` — kept here because the failure mode was
   real and the fix is worth reading.** `script/m14/verify-ruling-tables-registered.ts`
   used to keep a hand-written `UNADJUDICATED` list and test each entry with
   `specSuppliesRuling` only, never against the `onDisk` set it had already built. So a
   lane that HAD shipped `script/m14/clean-ruled.ts` stayed on that list forever, and the
   gate printed `PASS` on the same run that named it: `unadjudicated lanes … : 4  (clean
   graphql r scss)` beside `ruling tables on disk : 14` and `registered in arbiter : 14`.
   `clean`'s spec carries **no** `RULED` decision (6 decisions, 0 with that status), so it
   slipped through on a second accident — the check read `decisions` under
   `design_decision`, a path that could have started matching and convicted a finished lane
   of being stale. The fix replaces the list with the structural check the file's own header
   argues for: the set of `*-ruled.ts` on disk must EQUAL the set of `RULED_BY_LANG` keys,
   failing in **either** direction. Re-run at this commit: `18 tables on disk`, `18
   registered` (bash clean css fsharp graphql json julia lua markdown nim php protobuf r
   scss sql toml xml zig), `unadjudicated lanes : 0  ()`, `cross-check: 0 lane(s) with no
   source, all listed — none`, `PASS`, exit 0. **Not edited by this lane** — shared
   machinery.
2. **`script/m14/verify-doc-truth-emissions.ts` needs `bun`.** See the gate table above:
   `__dirname` under `npx tsx`, and a 0 exit on the crash. **Not edited.**
3. **The shared differential still audits no clean oracle for four emitted types.**
   `contains`, `exports`, `imports`, `uses` — and the gate now reports **3 of them as
   NEW regressions** against `validation/m60/ledger.json`. The four derivations are
   written out in [DERIVATION findings](#derivation-findings-4-types--1-sub-family) and need
   `script/m14/differential.ts`'s `deriveCleanEdges` (exported at line 16735) plus one
   `…CLEAN_TRUTH` import. **Not edited.**
4. **`script/m14/verify-doc-truth-emissions.ts`'s `parseClaimTable` drops the first body
   row of every claim table.** Reproduced in [the verdict table's
   note](#the-10-relationship-types-one-verdict-each) and unchanged by this round;
   it is why `extends` is ordered first in this lane's table, which is disclosed rather
   than relied on. **Not edited.**
5. **`script/m14/firing-check.ts` reports a per-type FILE COUNT that is the count for ONE
   file, not for the sample.** `measure()` declares `const filesByType = new Map()` INSIDE
   `for (const file of files)` (line ~344) and closes the loop with
   `for (const [type, set] of filesByType) res.types[type].files = set.size` — an
   ASSIGNMENT, not an accumulation. So `types.calls.files` is how many files in the LAST
   file of the sample produced a `calls` edge. Measured for `clean` at `--files 120`:
   **every one of the 10 types reports `files: 1`**, which for a type that fired in 275 of
   312 files is a number a reader would quote. The correct values are in the verdict
   table's `PROD files` column, measured by `clean-ontology-census.ts` over all 312
   admitted files (`calls` 108, `uses` 27, `contains` 275, `imports` 236, `references`
   275, `exports` 304, `implements` 103, `overrides` 11, `instantiates` 9). Fix: hoist
   `filesByType` above the loop. **Not edited** — shared machinery.

6. **`script/m14/firing-check.ts`'s analyzer-digest stability check is a tautology on
   every lane, so "analyzer digest verified stable" verifies nothing.**
   `analyzerDigest()` (line 204) builds `path.join(here, "..", "ast", \`${rel}.ts\`)` where
   `here` is `script/m14`, giving `script/ast/real-<lang>-analyzer.ts`. Analyzers live in
   `src/ast/`. There is no `script/ast/` directory, so the function returns
   `MISSING:<path>` for all 43 entries in `LANGS`, and `analyzerStableDuringRun` compares
   `MISSING:x` with `MISSING:x` — always true. Measured at this commit: `clean`'s run
   printed `analyzerDigest: "MISSING:/…/script/ast/real-clean-analyzer.ts"` while
   `analyzerStableDuringRun: true`; I then checked all 43 lanes and **0 of 43 resolve**.
   This matters because the digest is the only guard the sweep has against the exact
   failure `firing-check.ts`'s own header documents (the nim lane measuring `calls` 80,057
   and then 79,041 because the analyzer was edited between runs), and the 26-lane sweep
   reports the digest as verified. Fix: `path.join(here, "..", "..", "src", "ast", …)` —
   one path segment. **Not edited** — shared machinery.

7. **`src/ast/engine.ts` kills the whole process on one unparseable file, so a
   multi-thousand-file census cannot complete on a loaded machine.** `engine.ts:1442`
   arms a 120 s `setTimeout` and calls `process.exit(1)` — the whole census, not one file.
   Measured twice at this commit under load average 28.07 on 8 cores: both attempts died
   with `[BB-PARSE-ERR] … memory access out of bounds` followed by `[BB-HANG] parser stuck
   120s` on a file in `clean-libraries/Examples/ObjectIO/ObjectIO Examples/life/`, and the
   same file **parses through production `parseFile` in isolation in 1,519 ms**. So the
   wasm heap is failing under memory contention, not the parser failing on the input. The
   previous round of this lane recorded the victim as "a different file each run" and read
   that as parser robustness; it is contention, and the correction is recorded in
   [WIDE is not re-measurable](#wide-is-not-re-measurable-on-this-machine). A per-file
   child process, or a census that catches the exit and skips the file, would make the
   WIDE population measurable again. **Not edited** — `src/ast/engine.ts` is §8.

8. **`script/m60/rel-type-coverage-gate.ts --langs=<one>` DESTROYS the repository-wide
   evidence file it reports from.** Run scoped, it overwrites
   `validation/m60/results/rel-type-coverage.json` with the single lane's result.
   Measured here: the file went from its committed content to **1,445 changed lines,
   almost all deletions**, i.e. every other lane's recorded findings removed, and
   `git diff --stat` was the only thing that showed it — the command printed a correct
   clean-lane report and exited 0. It was restored with `git checkout --` in the same
   minute and **nothing was committed from it**. A scoped `--langs` run should either
   write to a per-lane path or refuse to write when the lane set is not the full set.
   **Not edited** — `validation/m60/` is supervisor-owned.

9. **MEASURED THIS ROUND, AND IT IS FLEET-WIDE: every process writes the tree-sitter
   core to ONE fixed filename in the SHARED `/tmp`, non-atomically, so a concurrent
   process reads a half-written wasm and the whole run dies.** `src/ast/engine.ts:135-140`
   does `writeFileSync(path.join(tmpDir, "bb-ts-core.wasm"), coreWasm)` for the first
   writable dir in `[os.tmpdir(), "/tmp", process.cwd()]`, then hands that path to
   `initFn({ locateFile })` — which reads it **asynchronously**. The write truncates the
   file before it fills it, and the path carries no PID and no atomic rename, so any
   second process doing the same thing in that window reads a prefix. Observed verbatim:

   ```
   failed to asynchronously prepare wasm: CompileError: WebAssembly.instantiate():
     section (code 10, "Code") extends past end of the module (length 181644, remaining
     bytes 63861) @+5351
   Aborted(CompileError: …)  →  src/ast/engine.ts:148  →  node exits 1
   ```

   This is not a hypothesis: it killed the first `--fresh` arbiter invocation of this
   round, and the identical command run 11 minutes later succeeded unchanged, with no
   edit in between. The arithmetic in the message is the diagnosis — the code section
   claims 181,644 bytes with 63,861 remaining in a 205,488-byte file. **The file on disk
   is not corrupt**: after the failure, `/tmp/bb-ts-core.wasm` and
   `node_modules/web-tree-sitter/tree-sitter.wasm` were both 205,488 bytes with md5
   `77057bf71325bc9e0e36102da9585c90`, byte-identical, so what the reader saw was a
   transient prefix of a file that was being rewritten under it. With 12+ lanes running
   concurrently and every corpus walk initialising the core, this window is hit
   routinely and it presents as **"the gate failed"**, which is the most expensive way to
   lose a measurement. Note the per-language grammars already do this correctly —
   `engine.ts:702-710` writes `<base>_<procTag>.partial` then renames, with a per-process
   tag — so the fix for the core is the two lines the language path already has: include
   `process.pid` in the filename and write-then-rename. **Not edited** —
   `src/ast/engine.ts` is §8. Recorded here because the cost is shared: a lane that hits
   it has no way to tell a transient infrastructure fault from a real analyzer defect,
   and the honest response to a red gate is to report it, which this round did.

## Figures that moved, and why

Nine pass-1 figures no longer reproduce. The corpus did **not** grow — the 312-file set
is the same 312 files — so the movement is the grammar pin moving to **v1.2.8** and the
2026-09-29 grammar wave (`f32dbacfb`, parse health 69.9% → 76.0%), plus this round's
`overrides` branch. Both instruments are named so the pair is comparable.

| figure | pass 1 recorded | measured now | instrument |
| --- | --- | --- | --- |
| symbols (312 files) | 8,336 | **8,285** | `clean-honesty-gate.ts` |
| relationships (312 files) | 30,558 | **30,689** | `clean-honesty-gate.ts` |
| `references` (312 files) | 9,568 | **9,559** | `clean-honesty-gate.ts` |
| `contains` (312 files) | 7,777 | **7,730** | `clean-honesty-gate.ts` |
| `exports` (312 files) | 5,093 | **4,937** | `clean-honesty-gate.ts` |
| `imports` (312 files) | 1,921 | **1,920** | `clean-honesty-gate.ts` |
| `calls` (312 files) | 2,143 (one sub-kind) | **3,886** (all four sub-kinds) | `clean-honesty-gate.ts` |
| `uses` (312 files) | 1,406 | **1,457** | `clean-honesty-gate.ts` |
| `implements` (312 files) | 739 | **772** | `clean-honesty-gate.ts` |
| `instantiates` (312 files) | 122 | **122** (unchanged) | `clean-honesty-gate.ts` |
| declared named node types | 137 | **141** | `clean-completeness-gate.ts` |
| handled + fixture-backed types | 99 | **102** | `clean-completeness-gate.ts` |
| `internal_silent` types | 29 | **30** | `clean-completeness-gate.ts` |
| wide-corpus files | 2,179 | **2,181** | `clean-ontology-census.ts --wide` |
| AST nodes (wide) | 3,107,410 | **3,107,897** | `clean-extends-overrides-probe.ts` |

**Run-to-run instability, declared rather than smoothed.** Two runs of the unchanged
2,181-file census differ by up to 0.03% per type (`calls` 27,492 vs 27,485,
`contains` 57,860 vs 57,855, total 232,851 vs 232,773). The cause is measured, not
guessed: `[BB-HANG] parser stuck 120s` fires on a **different file each run** under the
shared machine's load (average 25–30 during this round), and the killed file's edges are
absent from that run. Run 1 lost `clean-libraries/Examples/ObjectIO/…/Life.dcl`; run 2
lost `Prelude/Data/List.dcl`. Every rate in this document is therefore stable to three
decimal places and no figure is quoted to more precision than that.

**2026-10-29 — the module-qualified identity and the import claim move the INCOMING arm, not the
edge population.** Both changes emit no edge and remove none (30,400 published-type edges on both
sides), so the honesty gate's table above does not move; the resolution buckets do:

| incoming arm, TABLE 1, per project | 2026-10-28 | 2026-10-29 |
| --- | --- | --- |
| edges | 30,400 | 30,400 |
| `resolved` | 20,958 | **21,791** |
| `ambiguous` (decl) | 2,185 | **1,360** |
| `unresolved` | 1,478 | **2,511** |
| `externalVerified` | 4,602 | **4,738** |
| `externalRefuted` | **1,177** | **0** |
| `unclassed` | 0 | 0 |

The two moves are opposite in direction on purpose: 833 more rows resolve, and 1,033 more rows are
OPEN, because a file claim that the project refuted was replaced by an honest gap. The declaration's
`causeRulings` partitioned the then-3,871 open rows into 11 named classes
(`validation/m14/instruments/clean/incoming-declaration.json`), computed by
`validation/m14/fixtures/clean/residual-cause-census.mts` from the arm's own dump with its control
on.

**Later the same day, the class-like `implements` rule resolved 284 of those rows**: `implements`
417 → **701** resolved and 333 → **49** ambiguous, so the whole arm reads `resolved` **22,075**,
`ambiguous` **1,076**, open **3,587**, and the 11 rulings were re-summed to 3,587. The rule is in the
classifier, not this analyzer (see "The `implements` residual" above); a 60-file A/B across ten other
languages moved only Kotlin's `implements -> Runnable` row, and that project's `expect`/`actual`
declarations all carry the same qualified identity, so the binding is the same type — verified, not
assumed.

### Retracted numbers, kept visible

Round 1's retractions stand and are not repeated here. This round adds none: the
`overrides` absence was never a published number, it was a handover belief with no
ruling behind it, which is why measuring it was possible.

**Every edge type resolves at both ends** against the store's own three resolution
strategies (bare name, `Owner.member` qualified, or the leaf after the first `.`
for a dotted target — `parallel-indexer.ts:2734-2736`). `clean-honesty-gate.ts` over
the 312-file corpus, 30,689 relationships: `references` 9,559 · `contains` 7,730 ·
`exports` 4,937 · `calls` 3,886 · `imports` 1,920 · `uses` 1,457 · `implements` 772 ·
`overrides` 306 · `instantiates` 122 — **0 unresolvable endpoints**, 0 unknown kinds,
0 empty names, 0 members without an owner, 0 crash files. The one type whose targets
are external BY NATURE is `implements`, whose 318 `classNotDeclaredHere` cases are
external because almost every Clean class is imported (`instance Eq Int` names StdEnv's
`Eq`); the analyzer flags each one rather than leaving a reader to infer it.

## Performance (lane formula dimension 9)

Analyzer only (parse excluded), warm, best of 5, measured back to back on the
same machine, **load average disclosed on every row** because the lane formula
(§9, #871/#909) says a row measured under load is unscored rather than evidence:

| | ms/Knode | all five reps (ms) | loadavg |
| --- | --- | --- | --- |
| previous analyzer | 2.64 | 995, 874, 889, 933, 929 | 9.93 |
| **this analyzer** | 5.60 | 2364, 2119, 1942, 1855, 1889 | 8.29 |
| previous analyzer (repeat) | 2.78 | 1113, 1004, 920, 1013, 988 | 8.04 |
| this analyzer (repeat) | 6.42 | 2516, 2136, 2127, 2308, 2207 | 6.85 |

So: **2.2× more time per node, for 2.75× the relationships and 1.31× the symbols.**
Per unit of OUTPUT the two are within ±20% of each other across the size
quartiles, which is the honest way to state it — the new analyzer does not get
faster, it gets more, and the extra output pays for the extra work:

| quartile | nodes | prev ms/Knode | this ms/Knode | prev facts/ms-per-Knode | this facts/ms-per-Knode |
| --- | --- | --- | --- | --- | --- |
| Q1 | 1,954 | 4.79 | 11.40 | 30,452 | 27,151 |
| Q2 | 11,863 | 4.44 | 6.19 | 25,271 | **36,133** |
| Q3 | 45,456 | 2.51 | 5.84 | 33,566 | 30,639 |
| Q4 | 271,806 | 2.51 | 6.71 | **17,620** | 15,074 |

(Q1 is JIT warm-up on 40-node files and is excluded from any claim.)

**Scaling: flat ms/Knode means linear.** Q2 → Q4 is a 22.9× size range and a
24.8× time range — within 8% of linear, with ms/Knode moving 6.19 → 6.71. The
dominant costs are the two tree walks (one name-collection pass and one emitting
pass, down from six) and the per-frame O(1) complexity accumulation that replaced a
per-callable subtree re-walk.

## Regex inventory

**Zero regex literals in this analyzer**, verified by TypeScript's scanner (`RegularExpressionLiteral` count 0), not by a grep. The M49.R2 policy asks that no regex does syntax work; this lane's stronger claim is enforced by `script/m14/clean-completeness-gate.ts`, which fails on a planted regex literal. Every remaining text operation - 22 call sites of `slice`/`split`/`indexOf`/`includes`/`startsWith`/`endsWith` - is classified in [Hygiene](#hygiene-zero-regex-and-what-it-is-checked-against): positional slicing on node text, `Array.includes` dedupe, character predicates on a NAME, and `split("\n").length` for line counting. Nothing inspects source text to decide what a construct IS; where a name is needed it comes from a grammar field.

## Hygiene: zero regex, and what it is checked against

`RegularExpressionLiteral` count in the analyzer: **0**, by TypeScript's scanner
(not by a grep — a grep false-positives on every `/**` and `*/`). This is a
stronger and simpler claim than the M49.R2 policy's "no regex doing syntax work",
and it is one a gate can actually verify.
`script/m14/clean-completeness-gate.ts` also fails on: a declared node type in no
bucket, a type in two buckets, a `handled_verified` type the analyzer does not
reach, a `handled_verified` type no fixture exercises, a write-only private field,
an uncalled private method, a no-op ternary, and an empty population (a gate that
read nothing fails).

**Every remaining text operation, classified.** There are 22 call sites of
`slice`/`split`/`indexOf`/`includes`/`startsWith`/`endsWith` in the file, and
they fall into exactly three groups:

| group | sites | what it is |
| --- | --- | --- |
| **positional, on node text** | `unparenthesize` (299-300), quote strip (2534), qualifier split at the first `.` (2547-2548), dot strip (3179), comment-marker strip (3167-3173) | removes or splits at a FIXED offset. No pattern, no alternation, no repetition. These read a node's own spelling where the grammar does not expose a field for it. |
| **array `includes` for dedup** | 1860, 2024, 2314, 2341, 2854, 2861, 2943 | `Array.prototype.includes` on a `string[]`, not string matching. |
| **character predicates on a NAME** | `indexOf("StdEnv")` on an import's module name (738) → sets the `Standard Environment` pattern mark; `startsWith("_")` on an exported name (2607) → Clean's convention that an underscore-prefixed name is not exported | two real semantic rules stated as character tests on a name. This is the M49.R2 "char-scan second" category, and it is declared here rather than left for a reader to find. Both are pinned by fixtures. |
| **line count** | `split("\n").length` (623) | `linesOfCode`. Not syntax. |

Nothing in the file inspects source text to decide what a construct IS. Where a
name is needed, it comes from a grammar field.

The gate is **proven able to fail** on all four defect classes — a spec row dropped,
a spec row claiming an unreachable type, a regex literal planted in code, and a
write-only flag planted — which is the C-PRE pattern from the M12 corpus-claims
gate: a check whose population is empty is itself a failure.

## Fixtures

`validation/m14/fixtures/clean/` — 8 fixtures, all passing under
`bun run script/m14/run-fixtures.ts`:

| fixture | what it pins |
| --- | --- |
| `definition-module-interface.dcl` | the declaration contract, all four `signature_name` shapes |
| `signature-definition-merge.icl` | a signature and its definition are ONE symbol |
| `instance-target-name-collision.icl` | **the container naming**: a type and an instance for it, where the file must declare `Collision` exactly ONCE (`expectSymbolCount` 1) and `Collision::instance` exactly once — plus the FORBID that puts the phantom back (`contains -> Collision` at the instance's line). Also pins that the instance's member keeps the NOMINAL owner (`method ==` on `Collision`), i.e. that the rename moved no member endpoint |
| `import-modules-alias-884.icl` | a multi-module import's items and alias |
| `expression-shapes.icl` | case / lambda / guard / where / comprehension / record / class shapes, and the qualified-call and pattern-position rules |
| `declaration-forms.icl` | **new.** macro, generic, generic case, derive, special, fixity (both spellings), foreign export, class context, with- and where-locals |
| `qualified-names.icl` | **new.** BOTH qualified-name spellings, and the selective import item list |
| `type-and-expression-shapes.icl` | **new.** the type spine, every pattern shape, every operator spelling, comments, open-subset import markers |
| `typeclass-overrides.icl` | **new in pass 2.** the `overrides` rule: qualified `Thing.show -> Show.show`, two instances of one class at two site lines, and three FORBIDS — an instance member absent from the class's member set (`Bool.size`), the reversed direction (`Show.show`), unqualified endpoints, and the polymorphic-instance self-edge (`Sized.size`) |
| `extends-probe-roles.icl` | **new in pass 3, and it is TWO fixtures in one file.** (a) `extends-probe-roles.expectation.json` grades the ANALYZER: the operator-named-class spelling correction in both directions — `implements Thing -> ==` with `meta.isExternalClass: false`, `overrides Thing.>>= -> >>=.>>=`, and a FORBID on `meta.isExternalClass: false` for `implements Thing -> Eq` so the flag cannot be made constant — plus a FORBID on **any `extends` edge**, which is what convicts a future edit that relabels a dictionary requirement as a supertype. (b) `extends-probe-roles.probe.json`, checked by `extends-probe-roles-check.mts`, grades the RULING CENSUS: all six roles, 18 declarations, 23 (declaration, child) pairs, 0 unclassified, 0 ERROR, 0 MISSING |

Both halves exist because neither alone is load-bearing. The analyzer rows cannot see the
census's slot table, and the census rows cannot see a metadata flag; a fixture that carried
only one of them would let the other rot. `extends-probe-roles-check.mts` imports
`censusCleanDeclarations` from `script/m14/clean-ruled.ts` rather than reimplementing it, so
it cannot pass against a probe the arbiter does not run — and it reads a `.probe.json` beside
the fixture rather than a `.expectation.json`, because `runLang` grades expectations against
the analyzer's output and this asserts something the analyzer does not produce.

`script/m14/run-fixtures.ts --lang clean`: **11 pass, 0 fail** (10 in pass 2); **14 pass, 0 fail**
at the container-naming commit, with `fixture baseline gate: no regressions`.
`npx tsx validation/m14/fixtures/clean/extends-probe-roles-check.mts`: **PASS**, 18
declarations, 23 pairs, 0 unclassified.

The three new fixtures exist because the F6 obligation ("every `handled_verified`
type is exercised by a fixture") was not met: 11 of the analyzer's handled types
had no fixture at all, so a claim in the spec had nothing behind it. All 99
handled types are now fixture-backed, and the gate says so on every run. The count is
**102** at the current pin, not the 99 recorded above; see
[Figures that moved](#figures-that-moved-and-why).

### Mutation (L4), and the wiring it needs

`script/m14/clean-mutants.ts` defines **13 mutants**: seven for the `overrides` type, one
per way it can be wrong — dropped entirely; emitted without the in-file guard
(fabrication); emitted with the direction reversed; emitted with unqualified endpoints
(which every resolution rate still reports as clean); emitted as a self-edge; relabelled
`implements`; emitted without its site line — and **two added in pass 3** for the
operator-named-class spelling correction, which are a different defect class from all
seven:

| mutant | what it reverts | how it fails |
| --- | --- | --- |
| `clean/operator-class-declaration-spelling-only` | `classMembers` keyed on the declaration's `name` field verbatim | the `overrides` edge for a same-file operator-named class is **dropped** — a count that goes DOWN, not wrong |
| `clean/implements-external-class-always-external` | `isExternalClass` to the bare lookup alone | **no count moves at all**; one metadata field is false on 24 corpus edges |

They are executed by `script/m14/clean-mutant-run.ts` through the shared suite's own
`runLang` and judged by the shared harness's own rule (`mutate-analyzer.ts:18870`):

```
clean mutant runner — 9 mutants
baseline for clean: pass 11  fail 0  problems 0

CAUGHT   clean/overrides-dropped                      fail 0 -> 2  problems 0 -> 6
           newly failing: clean/extends-probe-roles, clean/typeclass-overrides
CAUGHT   clean/overrides-in-file-guard-dropped        fail 0 -> 1  problems 0 -> 1
CAUGHT   clean/overrides-direction-reversed           fail 0 -> 2  problems 0 -> 8
CAUGHT   clean/overrides-endpoints-unqualified        fail 0 -> 2  problems 0 -> 7
CAUGHT   clean/overrides-self-edge-guard-dropped      fail 0 -> 1  problems 0 -> 2
CAUGHT   clean/overrides-relabelled-as-implements     fail 0 -> 2  problems 0 -> 6
CAUGHT   clean/overrides-site-line-lost               fail 0 -> 2  problems 0 -> 5
CAUGHT   clean/operator-class-declaration-spelling-only   fail 0 -> 1  problems 0 -> 1
           newly failing: clean/extends-probe-roles
CAUGHT   clean/implements-external-class-always-external  fail 0 -> 1  problems 0 -> 3
           newly failing: clean/extends-probe-roles

caught 9/9
every mutant made the suite red
```

At the container-naming commit the battery is **13 mutants, 13/13 caught** (baseline 14 pass / 0
fail). Two arrived with that round:

```
CAUGHT   clean/instance-container-named-after-target  fail 0 -> 6  problems 0 -> 23
           newly failing: clean/ampersand-class-context, clean/declaration-forms,
                          clean/expression-shapes, clean/instance-member-signature-context,
                          clean/instance-target-name-collision, clean/typeclass-overrides
```

- `clean/instance-container-named-after-target` reverts the NAMING **and** the KIND (`impl` →
  `class`) and moves every edge endpoint that named a container, so the phantom's own rows come
  back. It is caught by `instance-target-name-collision` on three pins at once: the symbol count
  (`Collision` becomes 2), the namespaced symbol's absence, and the forbidden `contains ->
  Collision` at the instance's line.
- `clean/overrides-in-file-guard-dropped` **was surviving until this round, and the reason is
  instructive**: its shape was derived from `s.kind === "class"` and `m.ownerName === s.name`, so
  when the container became `impl` with members owned by the NOMINAL type, the generator matched
  NOTHING and the mutant survived by fabricating nothing. A generator-built revert that stops
  matching does not fail — it goes quiet. It is now derived from the post-fix container (`impl`
  + `::instance` for the type, `ownerName` for the endpoint) and is caught again (`forbidRelationships
  from: Bool.size`).

The new fixture also catches **5 of the 7 pre-existing `overrides` mutants**, which
previously failed `typeclass-overrides` alone. That is a coverage gain nobody planned and
it is worth recording: a fixture written for one defect turned out to be a second
independent witness for four others, because both are about the same three properties —
qualified endpoints, instance-member → class-member direction, and a member set that
exists.

**These mutants are NOT yet run by the shared F4 gate.** `script/m14/mutate-analyzer.ts`
does not import `./clean-mutants`, and the file's own header records why a lane keeps its
mutants out of the shared registry: a 259-line block written into
`script/m14/fsharp-mutants.ts`'s registry was overwritten within the hour, silently, and
the file stayed syntactically valid so the gate kept reporting numbers with that lane's
mutants simply absent. This file must not be read as a claim that the F4 gate covers
them. The wiring is two lines in `script/m14/mutate-analyzer.ts`:

```ts
import { CLEAN_MUTANTS } from "./clean-mutants"
// …and inside `export const MUTANTS: Mutant[] = [ … ]`:
  ...CLEAN_MUTANTS,
```

## Known limits, stated

0. **30.1% of real Clean files do not parse under the pinned grammar.** 655 of the
   2,179 wide-corpus files contain at least one ERROR node (25,683 in total), from
   the compiler's `<<@` directive, the `import code from` FFI form, `*`-parameter
   synonyms, mixed-arity class contexts, several names before one `::`, and nine
   other sampled shapes (`clean-census.ts` reports the line; the shapes are in the
   review). This is a grammar limitation and it caps the whole lane: for nearly a
   third of real Clean the analyzer reasons about a damaged tree. Every percentage
   in this document is a percentage OF WHAT PARSED.
1. **`index_access` emits nothing** (2,823 corpus sites) — spec gap `CL-G1`. An array
   index is a real operation on the indexed value's type and the analyzer does not
   know that type. Naming the receiver's NAME would be a `uses` edge to a value,
   which is the FP family the lane forbids. Recorded, not ruled.
2. **An uppercase applied name that is not an in-file data constructor emits no
   edge** — the 24,986-site row above. Those sites are counted apart by how much the
   analyzer knows: **19,365 it cannot classify** (`declinedInstantiations`) and
   **65 it can** (`typeCoercions` — an application whose head is a declared type,
   i.e. Clean's coercion). An earlier version of this document quoted 1,049 as one
   number at the 312-file scale, which conflated the two and understated the
   population thirteenfold.
3. **`?Just 0` in a body is an ERROR in the pinned grammar**, so the unboxed BUILD
   direction has no readable spelling and is unreachable (ruling `CL-D8`); the
   unboxed PATTERN direction is handled.
4. **An uppercase record field name breaks the grammar** — `:: Config = { Diagnostic
   :: !Bool }` parses with the `{` as an ERROR, the field as a `data_constructor`
   and the field's own `:: Bool` as a second `type_definition`. The corpus avoids
   it by convention (record fields are lowercase), and the fixture that would have
   pinned it was rewritten rather than enshrined.
5. **`from M import :: (Ok)` — a subset with no name in front of it — is
   unreadable**: the grammar ends the declaration at the `::`, emits an `identifier`
   with EMPTY text, and re-reads `(Ok)` as a `type_signature` taking the next line
   with it (`CL-G5`).
6. **A `where_block`'s extent runs to the next DECLARATION**, and a comment written
   at column 0 after an indented `where` body is absorbed INTO that block. A blank
   line does not close it. A declaration between the two is required, which is what
   the corpus does and what `afterWhere` in the fixture does.
7. **The M14.0.F5 differential is red on this lane** (Clyde MISSING 477 or 527 depending
   on the rotation, 49 on clean-stdlib at both) for the reason in the 24,986-site row.
   **The count is a property of the rotation, not of the lane** — the gate rotates its
   60-file draw on every run (`coldPoolPick`, differential.ts:927), so two runs at one
   commit disagree; the RED verdict and the label composition do not. The oracle is
   shared (`script/m14/differential.ts`) and was not modified.
8. **A `|` constraint list joined with `&` WAS read up to the first `&`. FIXED in pass 5;
   this entry is kept because the previous round's reasoning was wrong and the correction
   is the useful part.**
   `readClassContext` split a `class_context` at `,` CHILD nodes only, and the corpus
   writes `&` too: `|\tEq a & Eq b` is a six-child node
   `[|, constructor, type_variable, &, constructor, type_variable]`, so every conjunct
   after the first `&` was dropped.

   **Three claims this document made about it were wrong, and each correction moved a
   number.**

   *It said "8 sites at PROD".* The probe measures **62 conjuncts that would add a row at
   PROD** and 47 that would duplicate one, across 85 contexts carrying an `&` — and the
   dropped conjuncts are **not** confined to `instance_member` signatures as the entry
   claimed. Scope breakdown of the 89 contexts that lose a conjunct at PROD: 51 under a
   module-scope `type_signature`, 30 under `instance_declaration`, 4 under a `where`-block
   `local_binding`, 4 under `instance_member`. The previous round had found 14 of 89 and
   generalised from them.

   *It said the repeating case "occurs 0 times" and refused to ship over it.* That number
   was never measured: the probe computed `unread = all.filter(not in published)` and then
   tested `distinct = unread.filter(not in published)` — the same predicate twice, so the
   "repeats" branch was **unreachable and could only print 0**. A dead branch reads exactly
   like a clean measurement. The real figure is **47 conjuncts at PROD and 264 at WIDE that
   name a class already published on their line**, so the objection was substantial rather
   than vacuous, and shipping over it needed an answer rather than a correction of arithmetic.

   *It framed the two outcomes as a duplicate-vs-multiplicity naming question.* That
   question is answered by a key that was already in the file: `pushRel` collapses on
   `source|type|target|line` (`src/ast/real-clean-analyzer.ts:3279`), so a repeated conjunct
   cannot publish a second identical edge on one line. Measured as an A/B on PROD —
   reverting only the `&`, changing nothing else — 10,049 edges / 9,570 groups / 387
   groups-with->1 before, and 10,108 / 9,629 / 387 after, the third column identical per
   discriminator. The payload has no multiplicity field, so N identical rows on one line
   carry nothing one does not.

   **What remains true is narrower:** a conjunct that repeats its class is still *read* and
   then collapsed, so the graph cannot distinguish `| Ord a` from `| Ord a & Ord b`. Both
   are one `references` edge to `Ord`. That is a limit on multiplicity, not on
   completeness — no constraint is dropped — and `repeated :: … | Ord Int & Ord Int &
   Size Int` in `clean/ampersand-class-context` plus its two mutants pin the choice from
   both directions so it cannot drift silently.
9. **One `references` self-edge is new and a family of 54 pre-existed.**
   `clean-stdlib/StdList.icl:16` reads `== -> ==` — an operator class's member requiring
   its own class. The edge is true and correctly labelled; it is a self-loop. A guard
   that removed it alone would leave the other 54, so the guard belongs with them and is
   not part of pass 4.
10. **`references.class_context` on an instance member's own signature has no oracle.**
   The differential DOES audit `references`, so the type is not in the four-type DERIVATION
   list, but `deriveCleanEdges` derives no row for it: measured on clean-stdlib across
   three rotations, edges 941 → 985 and unexplained 462 → 488 with `MISSING` unmoved at
   49. One level below the type the gate counts. The oracle is shared and not modified.
11. **`overrides` is emitted but has no oracle, so the differential calls all 45 sampled
   edges fabrications.** The harness prints `COMPARED WITH NO TRUTH: overrides` and its
   own message names that state "a confident fabrication". They are not — the Q4 probe
   verifies every `overrides` target is a real `class_member` in the same file — but the
   differential cannot know it, because `deriveCleanEdges` derives no `overrides` rows.
   Implementing the type made this lane's differential **redder**. The oracle is shared
   (`script/m14/differential.ts`) and was not modified; the derivation needed is written
   out in [DERIVATION findings](#derivation-findings-4-types--1-sub-family).
12. **Four of the lane's types are compared against nothing**: `contains`, `exports`,
   `imports`, `uses` — **118,723 edges, 50.8% of the payload**. The DERIVATION count is
   4 and the four types are named; what is missing is four oracles in shared
   `script/m14/differential.ts`, each specified in
   [DERIVATION findings](#derivation-findings-4-types--1-sub-family).
13. **`extends` is audited by name only.** The differential's clean audited set lists
    `extends`, and `deriveCleanEdges` derives none, so the type compares 0/0 and agrees
    with itself. That is the structural defect class `ontology-coverage-gate.ts` exists
    for, and it is invisible precisely because both sides are empty.
14. **The `overrides` in-file guard leaves 454 measured instances unexpressed.** The
    corpus-wide pairing is 1,036 occurrences across 78 classes; the analyzer emits 582.
    The 454 difference is instances whose class is declared in another file. That gap is
    deliberate (see the guard's rationale) and is a LIMITATION of the graph, not a
    rounding error a reader should assume away. **Pass 3 qualification**: part of that 454
    was a spelling mismatch rather than a cross-file class, and pass 3 recovered **0** of
    it on the corpus — because the corpus spells its operator-named classes on one line,
    which gives the member set nothing to read. The recovered count would be **0** here
    and non-zero only in a file using the `where` form, which is why
    `clean/extends-probe-roles` exists. The 454 is therefore still 454, and the reason is
    now a measured fact rather than an assumption.
15. **11 instance `Class` symbols across 3 files are named after a TYPE EXPRESSION rather
    than an identifier.** `instance Array {#} {#.a}` (`clean-core/Sources/_SystemArray.icl`
    L189), `instance Array {#} {!.a}` (L233), `instance Show {!a}` /
    `instance Eq {!a}` / `instance Ord {!a}` / `instance Appendable {!a}`
    (`Data/Array/Strict.dcl` L18-23) and the four `{!e}` instances in `Strict.icl`
    L7-13 all publish a symbol named `!a`, `!e`, `.a` or `!.a`. `instanceTargetName`
    strips the braces and returns the annotated type's text. Rows stay distinct because
    the store keys on `fileId:name:lineStart`, so nothing collides in the store — but
    **`_SystemArray.icl` declares TWO different instances that both name `.a`** (L189
    `{#.a}` and L277 `{.a}`), so their `contains`, `implements`, `exports` and
    `overrides` edges are ambiguous to any resolution that matches on `qualifiedName`.
    Pre-existing (the "253-defect" family), **not fixed here**, and reported: the fix
    requires deciding what such an instance should be called, which is a naming decision
    this lane has not made.
16. **A polymorphic instance's members share the class member's `qualifiedName`.** With
    `instance List [] a where _cons …` and `class List a where _cons :: …` in one file,
    both members carry `qualifiedName: List._cons` while the store keeps them as
    distinct rows (distinct `lineStart`). This is why 60 self-edges had to be refused
    rather than emitted. The same family as the 42 where-locals that shadow their own
    frame. **Not fixed here**, and reported.
17. **The pinned wasm parser crashes on real Clean files.** `[BB-PARSE-ERR] memory
    access out of bounds` was observed on at least four distinct corpus files across
    this round's runs — `clean-libraries/Libraries/Gtk/gtk_tree_model.icl`,
    `clean-libraries/Examples/ObjectIO/…/Life.dcl`, `Prelude/Data/List.dcl` and
    `Prelude/Data/List.icl`, the last two in the MAIN corpus. A separate
    `[BB-HANG] parser stuck 120s` watchdog calls `process.exit(1)` and kills the whole
    census, which is the measured cause of this document's 0.03% run-to-run drift.
    **CORRECTED this round: the "different file per run" reading was wrong.** Two attempts
    at the 2,181-file census, one of them at `nice -n 19`, both died in the SAME directory
    (`clean-libraries/Examples/ObjectIO/ObjectIO Examples/life/`), and the victim file
    **parses through production `parseFile` in isolation in 1,519 ms** with 46 symbols and
    199 relationships. A wasm `memory access out of bounds` on work that completes
    standalone in 1.5 s is memory/CPU contention across ten concurrent lanes (load average
    28.07 on 8 cores measured during both attempts), not the parser failing on the input.
    The previous attribution named a parser-robustness defect that the isolation test does
    not support. Not a lane defect; a scheduler and `engine.ts` finding — see
    [report item 7](#reported-to-the-supervisor-not-fixed).
18. **An operator-named class still resolves under only one of its two spellings outside
    this file.** `isLocallyDeclaredOperatorClass` and the honesty gate's `classNames` both
    correct the BARE→parenthesised direction, because that is the direction the corpus
    produces (a declaration parenthesised, an instance bare). The reverse — a file that
    declares `class ==` bare and is instanced as `class (==)` — is not attempted, because
    no corpus file produces it and a fix for an unobserved direction would be a claim
    without a measurement. Both call sites are guarded so the untried direction cannot
    produce a false positive, and `class (===)` coexisting with `class ===` in one file
    resolves to the declaration that actually spells each name.
19. **The differential's oracle is a second walker over the SAME grammar**, so a grammar
    bug in both paths is invisible to it. With 30.1% of real Clean files not parsing
    (limitation 0), that is not a theoretical caveat: it is the largest single blind spot
    on this lane, and no amount of differential testing closes it.

## Two claims this document does NOT make

- It does not call the analyzer L5-verified. The honesty contract's L5 requires L2 ∧ L3
  ∧ L4 with fresh evidence; **L4 is not met at the shared gate** (limitation under
  [Mutation](#mutation-l4-and-the-wiring-it-needs): 7 of 7 mutants are caught by the
  lane's own runner and 0 by the shared F4 gate, which does not import them), and L3 is
  red on this lane for the `instantiates` row and the `overrides` no-oracle row. The
  strongest defensible statement is **L1 (fixture-passed) with L3/L4 evidence produced
  and named but not admitted by the shared harnesses**.
- It does not claim the graph is exhaustive. 4 types carry 0 oracle coverage, `extends`
  is compared against nothing, and the `overrides` in-file guard withholds 454 measured
  instances. Those are stated above with their counts.

## Ambiguity: why an incoming target resolves to more than one declaration

Round brief step 1. Population: the 2,181-file WIDE walk (`wide-walk-2181.log`, 16
shards, 2181/2181 files measured, 0 excluded), 63,052 declarations, 234,000 edges,
production `parseFile`, 16 identity shards. Instrument: `script/m14/clean-ambiguity-split.mts`.
Result: `validation/m14/measurements/clean/ambiguity-split-2181.json`, log beside it,
and `phantoms-2181.ndjson` — one row per flagged declaration with its source line, so
every count below is re-derivable without re-running the walk.

**This is not the 600-file `incoming-check` number and the two are not a before/after.**
`incoming-check` indexes `name -> kinds`; this instrument resolves the store's own three
strategies and counts CANDIDATE DECLARATIONS. An ambiguous edge is one edge that the
reverse walk attributes to one of N declarations.

### Target side — one edge, N candidate declarations, of 234,000 edges

| bucket | edges | share | distinct names | what it is |
|---|---:|---:|---:|---|
| `B_MODULE` | 109,962 | 47.0% | 15,316 | one declaration per file, N files |
| `C_NAME_CONTRACT` | 73,242 | 31.3% | 2,821 | one name, 2+ KINDS |
| `NOT_BOUND` | 5,800 | 2.5% | 182 | the name is on the line, not bound as a definition there |
| `A_SCOPE` | 2,086 | 0.9% | 837 | N declarations of one name inside ONE file |
| `UNRESOLVED` | 1,238 | 0.5% | 478 | no declaration under any of the three rules |
| `ABSENT` | 7 | 0.0% | 4 | the name does not occur on the line that declares it |
| (`UNIQUE`) | 34,691 | 14.8% | 13,205 | one declaration, one kind |

Source side, of 227,026 edges: `B_MODULE` 164,459 (72.4%), `C_NAME_CONTRACT` 26,110
(11.5%), `A_SCOPE` 3,373 (1.5%), `NOT_BOUND` 911, `ABSENT` 58, `UNRESOLVED` 73.

**`A_SCOPE` — the only bucket the round brief calls a scoping failure — is 0.9% of target
edges and 1.5% of source edges.** 78.3% of target-side ambiguity is `B_MODULE` plus
`C_NAME_CONTRACT`, and neither is a scoping failure in this analyzer.

### The largest bucket is not repairable from inside this analyzer, and the proof is structural

`parseFile(filePath, projectPath, context)` (`src/ast/pool-worker.ts:772`) takes ONE file.
`real-clean-analyzer` is a per-file walk with no cross-file table, so it cannot know that
a bare target `map` is declared in 50 modules and cannot say which one it meant. The
analyzer does read the module — `ctx.currentModule` is set per symbol and every `imports`
edge already names the modules in scope — but knowing WHICH MODULE IS IN SCOPE is not the
same as knowing what that module declares, and only the second disambiguates.

### The tempting fix is a regression, and the fixture says so

`processInstance` publishes the instance's TARGET TYPE as a `Class` symbol
(`src/ast/real-clean-analyzer.ts:1909`), which is how `instance Show Bool` came to publish
a row named `Bool` in each of the files that instantiate it. Withholding the row when the
target type is not declared in this file removes 1,690 duplicate declarations — the largest
single driver of `C_NAME_CONTRACT`, where `Int` alone has 160 declarations across 62 files
for 9,848 edges.

**It was implemented, measured against the fixture suite, and reverted.** The instance
body's scope is named by that same target (`src/ast/real-clean-analyzer.ts:2083`), so every
instance MEMBER takes `ownerName` from it. Withholding the row leaves `cmp` in
`instance Cmp [!a]` owned by a name with no declaration.
`instance-member-signature-context` failed on exactly that (`[!a]`, `[!a!]`), 12 pass → 1
fail. Trading N ownerless members for 1,690 fewer duplicate rows is not a fix, and the
number that would have moved is not worth the one that would have broken. The change is
reverted; `git status` is clean on the analyzer and `run-fixtures --lang clean` is 13/13.

### Symbol rows whose name is not bound as a definition on its own line

2,417 of 63,052 declarations (3.8%), of 63,052 lines read, 0 unreadable, SELF-CHECK 0.
By kind: `class` 1,690, `type` 356, `function` 270, `constructor` 48, `macro` 48,
`method` 5. Split `ABSENT` 10 / `NOT_BOUND` 2,407 — the two have different fixes and the
earlier single bucket claimed "absent from their own declaration line" for both, which is
false for the second. Every row, with its source line, is in `phantoms-2181.ndjson`.

All 10 `ABSENT` rows are name-extraction defects, and none is a test artefact:

| published | source line |
|---|---|
| `function ++` | `= (symTypes,hyp1++hyp2) @ i1` — an operator read out of an expression |
| `function -` | `XOffs-14` — the same |
| `function *` | `StartProcess :: !(*World -> *World)` — out of a type |
| `function \` | `(\\t a = ...)` |
| `class []` | `instance resolveFilename World` |
| `function dertriplets` | `ordertriplets [] accu = accu` — a SUFFIX of the real name |
| `function derLex` | `orderLex f Nil Nil = False ;` — the same defect |
| `function Tasks_mu` | `newTask "andTasks_mu" (...)` — out of a string literal |

The remaining 2,407 are `NOT_BOUND` and are dominated by `instance Show Bool where`
publishing `Bool` as a `class` (1,690) and `printPagePerPage :: !Bool !Bool` publishing
`Bool` as a `type` (356) — the same withdrawal question as above, and the `type` family is
still open.

---

## Where an emitted edge actually LANDS, and what that changes about the ambiguity column

The ambiguity section above counts CANDIDATE DECLARATIONS per target. That is not the
number a consumer of the graph experiences: a consumer reads
`brain_relationship.target_symbol_id`, which is one symbol or NULL. This section measures
the second quantity, because a lane optimising candidates when bindings are already right
is optimising the wrong thing.

Population: **120 Clean files** — the deterministic FIRST 120 of the sorted git-tracked
`.icl`/`.dcl` admitted list — through production `parseFile` and `indexProjectParallel`,
32.8 s, **3,831 symbols, 16,246 stored edges, 0 parse errors, 0 timeouts**.
Instruments: `script/m14/clean-store-resolution.mts`,
`script/m14/clean-unattached.mts`, `script/m14/clean-unattached-reconcile.mts`.
Results: `validation/m14/measurements/clean/store-resolution-120.{json,log}`,
`unattached-shapes-120.{json,log}`, `unattached-reconcile-120.{json,log}`.

### Q5 restated: 10,516 of 10,516 decidable edges land in the source file

| type | edges | unattached | landed in source file | unverifiable |
|---|---:|---:|---:|---:|
| `calls` | 2,114 | 0 | 2,108 | 6 |
| `uses` | 1,330 | 5 | 1,325 | 0 |
| `contains` | 3,767 | 3 | 3,762 | 2 |
| `imports` | 691 | 306 | 8 | 377 |
| `references` | 5,528 | 1,350 | 1,151 | 3,027 |
| `exports` | 2,599 | 1 | 1,986 | 612 |
| `implements` | 81 | 16 | 40 | 25 |
| `overrides` | 14 | 0 | 14 | 0 |
| `instantiates` | 122 | 0 | 122 | 0 |
| **ALL** | **16,246** | **1,681** | **10,516** | **4,049** |

**DECIDABLE** = the target is declared in the source's own file, so "landed in the source
file" is the right answer and the row is decidable. Of those: **landed in the source file
10,516 (100.0%), landed elsewhere 0 (0.0%)**. There is no wrong-file binding in this lane
on this population.

That is the answer to the question the 2,181-file candidate split left open. The store's
own resolution pass ranks a bare target declared in the source file **first**, by
`(s.file_id = src_file) DESC` (`src/ast/parallel-indexer.ts:4126-4153`). So the
`B_MODULE` + `C_NAME_CONTRACT` ambiguity — 78.2% of target-side candidates — is candidate
MULTIPLICITY, and the consumer disambiguates it correctly. **This lane should not spend
effort on cause A.** The section above reaches the same conclusion by a different route
(a structural argument that a per-file analyzer cannot know which module is in scope); this
is the measurement, and it is stronger.

The 4,049 **UNVERIFIABLE** rows are edges whose target the source file does not declare.
This instrument does not claim to know which module's declaration was meant and does not
score them. They are printed beside the scored rows so the two are never added.

### The lane's real remaining cost is 1,681 unattached edges, and 328 of those are ineligible

| bucket | edges | share | distinct | meaning |
|---|---:|---:|---:|---|
| `BARE_PUBLISHED_HERE` | **0** | 0.0% | 0 | bare target, published by the source file, still unattached — the only bucket this analyzer could have got right and did not |
| `BARE_PUBLISHED_ELSE` | 9 | 0.6% | 3 | bare target another sample file publishes (`root`, `window`) |
| `QUALIFIED` | 328 | 20.2% | 182 | target carries `.` or `:` — excluded from the store's pass by its own `WHERE` clause |
| `UNPUBLISHED` | 1,288 | 79.3% | 41 | nothing in the sample publishes the target or its final segment |

**`BARE_PUBLISHED_HERE` is 0.** Per the round brief's cause-B hypothesis — the edge target
and the published symbol name are the same symbol spelled two ways, so retargeting the
edge to the published name recovers it — this bucket is where such edges would appear. It
is empty, so **cause B is 0 for this lane** and the graphql recipe does not apply. The 174
`DOTTED_LAST_BARE` `imports` carry `Cocoa.Foundation:NSApplication` and
`Cocoa.UserDefaults:registerApplicationDefaults`, which is Clean's qualified spelling for
an item imported from a module; the bare final segment is not declared in the importing
file, so retargeting would bind the edge to an unrelated same-named symbol elsewhere.
That is a fabricated edge, which the workstream's one-thing-to-get-right forbids.

`QUALIFIED` is ineligible by construction and no change to this analyzer moves it: the
pass carries `AND instr(r.target_external,'.')=0 AND instr(r.target_external,':')=0`, and
Clean spells qualified names `Module:Item` and `Module.Item`.

### Cause C over the FULL corpus: 99.5% of 233,885 edges name a symbol the corpus publishes

The 120-file slice puts 91.2% of unattached targets in `UNPROVEN_EXTERNAL` — the honest
but weak bucket meaning "nothing in this slice declares it". **That bucket was an artefact
of the slice.** Re-adjudicated over the full identity dump
(`/tmp/opencode/clean-abc/identity`, 16 shards, 2,181 files, 62,980 declarations, 29,196
distinct published names, 233,885 edges — the shards named by the committed
`ambiguity-split-2181-abc.json`), instrument `script/m14/clean-cause-c-full.mts`:

| bucket | edges | share | distinct | meaning |
|---|---:|---:|---:|---|
| `RESOLVABLE` | 232,753 | **99.5%** | 32,661 | the target, or its final segment after `.`/`:`, is a name the corpus publishes |
| `MODULE_ONLY` | 316 | 0.1% | 119 | the module is a corpus name and the item is not (`Data.Func` 32, `System._Pointer` 22, `Text.GenJSON` 14) |
| `NOTHING` | 816 | **0.3%** | 323 | neither the target, its final segment, nor its module qualifier is published anywhere in 2,181 files |

The 816 `NOTHING` edges on 323 distinct strings are dependency targets with **0
declarations under this exact name anywhere in the corpus**: `MaybeError` 37, `TC` 33,
`StringAppender` 31, `ResponseMessage` 22, `UChar` 19, `LSP.ResponseMessage` 14. This
instrument does **not** claim they are stdlib — it reports that 2,181 files declare none
of them, which is the strongest externality claim this corpus supports. Marking them
external needs a store-level marker and is a §8 item, not an analyzer change.

`MODULE_ONLY` is counted separately from `RESOLVABLE` because retargeting it to the module
would fabricate an edge: `Data.Func` names a module, not a declaration.

### The unattached COUNT is not reproducible, and the whole spread is `imports`

Four independent indexes of the same 120-file slice
(`script/m14/clean-unattached-variance.mts`):

| run | edges | unattached | symbols | `brain_import` | imports unattached | references unattached |
|---|---:|---:|---:|---:|---:|---:|
| 1 | 16,246 | 1,631 | 3,831 | 597 | 255 | 1,351 |
| 2 | 16,246 | 1,660 | 3,831 | 597 | 284 | 1,351 |
| 3 | 16,246 | 1,681 | 3,831 | 597 | 305 | 1,351 |
| 4 | 16,246 | 1,648 | 3,831 | 597 | 272 | 1,351 |

`edges`, `symbols` and `brain_import` are **bit-stable**. Unattached spread is 50 (3.0% of
mean 1,655), and per type: `contains` 3/3/3/3, `exports` 1/1/1/1, `implements` 16/16/16/16,
`references` 1,351 four times, `uses` 5/5/5/5, **`imports` 255/284/305/272**.

**It is not a visibility race.** Index once, then run `runPostProcessing` twice more on the
same, now-complete database (`script/m14/clean-import-determinism.mts`): imports unattached
after pass 0/1/2 = `326 → 326 → 326`, `266 → 266 → 266`, `286 → 286 → 286`. **A second and
third pass resolve nothing.** The pass has converged by pass 0; three indexes of identical
input converge to three different answers.

**The cause, located by diffing the `exports` `target_symbol_id` column between two runs:
53 of 2,599 `exports` rows differ, and every differing row is the same name attached to a
different one of its declarations, the same two files in opposite order.**

```
run1 NSView       …Clyde/Cocoa/tabview.icl:NSView:14
run2 NSView       …Clyde/Cocoa/layout.dcl:NSView:82
run1 TreeElement  …Clyde/outlineviewcontroller.dcl:TreeElement:22
run2 TreeElement  …Clyde/projdocument.icl:TreeElement:306
run1 close        …Clyde/Clyde/Console.icl:close:255
run2 close        …Clyde/Clyde/Process.icl:close:230
```

Symbol ids are content-addressed (`project:file:name:line`) and stable across runs; what
varies is the order rows land in the table, because the worker pool flushes in completion
order, and the resolver's tie-break reads that order.

**Consequence for every number in this lane.** For a bare target with more than one
declaration, WHICH declaration an edge attaches to is not reproducible. For `imports`, the
COUNT attached is not reproducible either, because a change in which name wins changes how
many later rows find a free symbol. Per-type figures for the five stable types are exact;
any `imports` figure carries roughly ±10%. Both files involved
(`src/ast/import-resolution.ts`, the resolution passes in `src/ast/parallel-indexer.ts`)
are shared machinery and are §8 report items. **No file this lane owns is involved** — the
analyzer's own output is bit-stable across every run measured.

### What the arbiter reported, and why it was wrong

`npx tsx script/m14/ontology-coverage-gate.ts clean` returned **`emitted 0/10`,
`ruled-without-justification 9`, EXIT=1**, with every emitted type marked
`RULED-UNJUSTIFIED`, and the header line `walk: 312/312 files (100.0%) newly walked 0,
resumed 312`.

That is a defect in the gate, not a verdict on the analyzer. `observed` is populated
**only** inside the resumable walk's per-file `run` callback
(`script/m14/ontology-coverage-gate.ts:305-320`), and a resumed file never invokes it. A
fully-resumed walk therefore observes nothing and every type reads `NOT EMITTED`. The walk
checkpoint is gitignored and already held all 312 ids, so **every invocation of this gate
for this lane after its first has been reporting `0/10` regardless of the analyzer.**

Removed the checkpoint and re-ran — same 312 admitted files, same corpus, **EXIT=0**:

```
walk: 312/312 files (100.0%)  newly walked 312, resumed 0

calls         EMITTED   3,798 edges
uses          EMITTED   1,457
contains      EMITTED   7,508
imports       EMITTED   1,891
references    EMITTED  10,108
exports       EMITTED   4,837
extends       RULED-SOUND  construct occurs 0x on the parse tree
implements    EMITTED     712
overrides     EMITTED     306
instantiates  EMITTED     122

emitted 9/10   ruled-sound 1   FALSIFIED 0   ruled-without-justification 0
```

This agrees with the committed full-corpus walk (9 fired of 233,885 edges) and with the
store walk above (9 labels of 16,246 edges). The gate's own header documents `--fresh`
for exactly this reason and does not warn that its DEFAULT invocation produces a false
`0/10`. §8 item: `observed` should be checkpointed alongside the file ids, or the gate
should refuse to print verdicts when `newly walked` is 0.
