# rust.md

## Language

- Analyzer file: `src/ast/real-rust-analyzer.ts`
- Parser: the wired `wasm/tree-sitter-rust.wasm`, sha256
  `f65f354215611fd94ad34134b3427eb3d58cbb745df7b6509ba722184db73d57` (1,102,547
  bytes; served digest = wired digest). **CITATION CORRECTED 2026-11-20**: this line used to
  cite a "binding table `validation/m14/verification/GRAMMAR-BINDINGS-2026-10-21.md`" as the
  digest authority. That file is **not in the tree** — it is absent at HEAD, and the same
  dangling citation stands in `docs/analyzers/vba.md` and `src/ast/real-dart-analyzer.ts`, so
  it is a fleet-wide loss rather than a rust one. The digest and size are still verifiable
  directly (`sha256sum wasm/tree-sitter-rust.wasm` → the value above; `stat -c%s` → 1,102,547),
  and the type counts are re-derived by
  `npx tsx script/m14/grammar-node-inventory.ts --lang rust` →
  `validation/m14/measurements/rust-grammar-nodes.json`. Measured 2026-11-03 through
  `getParser("rust")` and **re-verified 2026-11-20**: **355 type ids, 185 named ids, 163 unique
  named types**. The npm package
  version this wasm was built from is **not recorded in the tree — unknown**; the
  former "0.24.0 npm" claim is kept only as unverified history. Node shapes in
  use: `source_file` → `mod_item`/`struct_item`/`trait_item`/`enum_item`/
  `impl_item`/`function_item`/`use_declaration`/`call_expression`/
  `field_expression`/`struct_expression`/`macro_invocation`; `impl_item` →
  `trait` + `type` fields + `declaration_list`; `call_expression` → `function`
  (→ `field_expression`/`scoped_identifier`/`generic_function`) + `arguments`;
  `macro_invocation` → macro name + a `token_tree` **child** (there is no
  `token_tree` field — a dead field read was removed on 2026-11-03).
- Language detection: `.rs` → `language-detection.ts`
- Wired in: `engine.ts getAnalyzer` → `RealRustAnalyzer`
- Pure AST — symbols and relationships derive from Tree-sitter nodes/fields,
  never source-text scanning. The only string processing is on values already
  extracted from AST nodes (pure-String helpers, no regex).

## Symbol contract

| Field | Supported? | How extracted (AST node/field) |
| --- | --- | --- |
| name | ✅ | `mod_item` name; `struct_item`/`trait_item`/`enum_item` `type_identifier` (generics live in `type_parameters`, not the name); `function_item`/method identifier; impl CONTAINER symbol named `<ImplementedType>::r#impl` (generics stripped from the type; the raw-identifier segment is the only legal Rust spelling of the keyword and the container is never a duplicate declaration of the type — task-36 decision); field `field_identifier`; enum variant name; a type with no nominal name takes the declared synthetic `anonymous_impl` with its source spelling in `metadata.implementedType` |
| kind | ✅ | modules → `module`; traits → `trait` (methods → `method`); structs (incl. unit structs) → `struct` (fields → `property`); impl blocks → `impl`, the CONTAINER identity `<ImplementedType>::r#impl` (task-36: distinct container, not a duplicate declaration; M11's "named after the implemented type" survives on the type segment and on every edge source); methods → `method`; enums → `enum` (variants → `enum_member`); free functions → `function`; `pub use` re-exports stay in imports |
| qualified/container name | ✅ | `ownerName` = enclosing struct/trait/impl/impl-target; fields of impl blocks resolve to the implemented type (impl User → methods owned by User); Rust fields default to **private** — only `pub` fields are public (createSymbol no longer defaults missing visibility to public) |
| range (start/end line + column) | ✅ | the declaration node |
| parameters | ✅ | function `parameters` → name/type pairs (`self_parameter` → `self`) |
| returnType | ✅ | function `return_type` node text |
| documentation/comments | ✅ | outer doc comments above an item: `///` line docs and block doc comments accumulate onto the item's `docstring` (review 2026-12-26); inner `//!` module docs are not attached to the next item |
| complexity metrics | ✅ | cyclomatic complexity (match/if/while/loop/for branches); patterns are AST-node driven (`Unsafe Code` from `unsafe_block`, `Error Propagation (?)` from `try_expression`, `Explicit Lifetimes` from `lifetime`, `Auto Traits`/`Re-exports` from declared trait bounds and `use` clauses) EXCEPT the four attribute-marker patterns (`Testing`, `Derive Macros`, `Must Use`, `Deprecated API`), which scan the attribute TEXT already extracted from the AST — never source text |
| syntax errors | ✅ | ERROR/missing nodes surfaced as warnings; counted in the file's `metadata.errors` |
| decorators/attributes | ✅ | `pub`/`pub(crate)`/`pub(super)` visibility; `const fn`/`async fn`/`unsafe fn` modifiers; an outer attribute applied to a declaration → `decorates` edge (both classes via `metadata.attributeKind`); `#[derive(…)]` → `mixes_in` per derived trait; `#[get("/path")]` axum route → `Exports` edge (pure-String `extractRoutePath`); inner `#![…]` and nameless-target attributes are refused and counted (`metadata.unattributedEdges`) |

## Relationship ontology

The single canonical claim table for this analyzer: one row per value of the 14-value register,
in register order (`src/ast/types.ts`). Emission sites measured against
`src/ast/real-rust-analyzer.ts` at HEAD 2026-11-03; the current whole-population counts are the
2026-10-23 arm — **its log, `validation/m14/measurements/rust-gate-whole-2026-10-23.txt`, is absent
at HEAD 2026-11-19** (never committed; the commit it names is not an object in this repository).
The numbers below are that arm's, reproduced to the edge on every type but `imports` by the
2026-11-19 re-measurement (`validation/m14/measurements/rust-arm-final-2026-11-19.log`, 2,532
files, 326,092 edges, closure exact — see `## Corpus validation` and
`validation/m14/verification/RUST-STATE.md` §2 for the exact 9-edge movement).
`evidenceClass` is the value the shared tier
classifier (`classifyEvidenceTier`) writes onto the edge.

| Relationship type | Emitted? | How resolved | Confidence model |
| --- | --- | --- | --- |
| calls | ✅ | `call_expression` → callee LEAF read from the tree (bare identifier; `field_expression` field → `self.repository.add` gives `add`; `scoped_identifier` name → `cap.parse::<u32>()` gives `parse`; turbofish `::<T>` unwrapped). A macro invocation is a callee too (`macro_invocation` → macro name, one edge per site). Claim, on BARE callees only: `importedName` (the file's own `use` binds the callee), the std-prelude `languageNamespace` for a prelude function/macro (`drop`, `format`), and `packageScope` for a path-qualified callee whose root is a declared dependency (`serde_json::to_string`). A METHOD call carries no claim: its leaf is a member of a receiver type a one-file analyzer cannot know. Source = enclosing function/method; `Self(…)` resolves to the enclosing impl type; a file-scope invocation has no owner and is REFUSED, counted in `metadata.unattributedEdges`. Qualified targets are re-spelled `T::m` only when the file declares the member (`publishQualifiedCallTargets`). The prelude-macro claim reads the CORRECTED closed list (RUST-D38: `dbg`/`eprint`/`eprintln`/`format_args`/`option_env`/`compile_error` were missing). | 1.0 (`usage_contextual` fallthrough) |
| extends | ✅ | `trait Foo: Bar` supertrait bounds → `extends(trait Foo -> Bar)`; a `higher_ranked_trait_bound` is unwrapped to its inner type node; `metadata.traitBound`. Generic parameters are skipped. Claim: `importedName`/`packageScope`/prelude `languageNamespace`, so a `std` marker (`Send`, `Sync`, `Sized`) or a use-bound supertrait has a checkable terminal state. | 1.0 (`structural`) |
| implements | ✅ | `impl Trait for Type` → `implements(Type leaf -> trait leaf)`; source is the implemented TYPE (nominal leaf), target the trait's leaf name. Claim: `importedName` (the file's own `use` binds the trait), `packageScope` (a written path names a declared crate) or the prelude `languageNamespace` (`Drop`, `Default`, `From`). | 1.0 (`structural`) |
| uses | ✅ | Two sites. (a) non-call `field_expression` field reads (`self.counter`, `u.id`; tuple indices are not symbols) → `uses(owner -> field)`, one edge per pair (no claim: a field is a member of a type this file may not declare). (b) bare `identifier` reads that resolve to a file-visible VALUE owner (fn/const/static/local binding) → `uses(owner -> name)`, with the `importedName` claim when the name is one this file's own `use` binds; declaration positions are never reads (macro names, trait-method signatures, fn-pointer parameters, attributes, `use` paths, where-bounds), and a name bound inside an UNEXPANDED macro argument is published at 0.6 with `reasonCode: "unexpanded-macro-argument"`. | 0.9 field reads · 1.0 identifier reads · 0.6 macro-argument reads (`usage_contextual`) |
| imports | ✅ | Two sites. (a) `use_declaration` at file, module or function scope → `imports(scope symbol -> written module PATH)`: the path is the import's dependency (`use std::io::{Read, W}` → `std::io`), the bindings ride `metadata.items` AND `metadata.importedBindings` (the evidence map the arbiter checks an `importedName` claim against); file scope sources the edge as `(file)` (`fileLevel: true`), and `metadata.module` carries the specifier under the key the arbiter prefers (a `::` path otherwise got split at its last colon, which made every claim unciteable — measured 2,959 refuted claims before the fix). (b) `mod x;` — a FILE MODULE, `metadata.relationshipType: module_declaration`, `moduleKind: file_module` (RUST-D33). Claims: `importProjectFile` (a project-relative file statted before it is written), `languageNamespace` (`std`/`core`/`alloc`) and `packageScope` (the path's root is a dependency of the file's governing `Cargo.toml`, read in every shape Cargo defines — a key, a DOTTED key's first segment, a sub-table, a target section; RUST-D35). **(c) `extern crate foo;`** → `imports(scope -> crate)` with `relationshipType: extern_crate`, the bound name (alias-aware) on `items`/`importedBindings` and the same `packageScope` claim (RUST-D34; 22 measured sites, 0 published before 2026-11-27). A `use … as _` row binds NOTHING (RUST-D36), and a `self::`/`super::` path written inside an inline `mod` resolves through the module mount (RUST-D39). | 1.0 (`import_based`, declared in metadata) |
| exports | ✅ | Two sites. (a) `publishExport`: every file-scope `pub` item, `pub use` re-export and `#[macro_export]` macro → `exports(module -> name)`, one row per published unit, file-scope source = `(file)` (`fileLevel: true`); a RE-EXPORT of a foreign item carries the `importedName` claim (the file's own `use` binds it). (b) an actix/axum route attribute (`#[get("/path")]`) → `exports(handler fn -> route path)`. Payload channel: `export-site: ExportInfo[]` is populated too (`ctx.exports`). | (a) 1.0 (`structural`); (b) no confidence written (tier classifier reads 1.0; `structural`) |
| contains | ✅ | Post-loop over the symbol table: REAL container ownership only, from `ownerName`/`scope` — trait → method, struct/union → field (`property`), the IMPLEMENTED TYPE → its methods (methods are never owned by the impl container), enum → variant, enclosing module → its members including the impl container `<Type>::r#impl`. No `global`/`root` synthetic source: a file-scope declaration publishes no contains edge. A member whose NAME equals its owner's is not a containment edge — `enum Packages { Packages(Vec<Package>) }` published `Packages -> Packages`, a row indistinguishable from a cycle; refused and counted as `contains:self_named_member` (3 measured rows). Positional tuple fields are NOT symbols (wave 5): `struct Pair(u32)` publishes no `contains -> "0"` row; the TYPES still emit `references`. | 1.0 (`structural`) |
| references | ✅ | Three sites. (a) declared-type surface — fn params/returns, struct/union field types, enum-variant field types, type-alias right-hand sides, const/static types → `references(declaration -> type leaf)`, `metadata.relationshipType: "declared_type"`, generic params and primitives skipped, `Self` resolves to the enclosing impl type. (b) where-clause bounds (`where T: Trait`) → `references(declaration -> bound leaf)`, `metadata.whereBound`. (c) GENERIC PARAMETER BOUNDS (`<T: Repository<User>>`) → `references(declaration -> every named type in the bound)`, `metadata.genericBound` (RUST-D33); the locally-bound set is the PARAMETER NAMES only, so a bound's own trait and its arguments both publish. A predicate whose SUBJECT is `Self` publishes the enclosing impl type, or nothing in a trait body (a keyword is never a target; RUST-D37). Claims on (a) and (b): `importedName`, `packageScope`, `languageNamespace` (see "Resolution claims"). | (a) 0.9 (`import_based` per the classifier's references branch) · (b) no confidence written (`reference_qualified`) |
| overrides | ✅ | `impl Trait for Type` methods → `overrides("Type.m" -> "m")`, target the MEMBER LEAF. For a trait declared IN THIS FILE, only methods the trait declares emit (`reasonCode: "local-trait-signature"`, 1.0); when the trait is declared outside the file, the impl's methods emit for the named trait (`"cross-file-trait-signature"`, 0.85). No signature comparison: a same-named method is paired. | 1.0 local · 0.85 cross-file (`structural` at 1.0, `usage_contextual` at 0.85) |
| instantiates | ✅ | Three sites, all `metadata.isConstructor: true`. (a) `struct_expression` `User { … }` → `instantiates(owner -> type leaf)` (scoped enum-variant literal targets the VARIANT leaf; `Self` resolves to the enclosing impl type), with the `importedName`/`packageScope` claim when the type's name is use-bound or its written path names a declared crate. (b) constructor calls naming the RECEIVER TYPE (`MemoryStorage::new()`) → `instantiates(owner -> receiver type)`, deferred until the file declares that type (the `inFile` filter). (c) a BARE tuple-shape constructor `Unit()` only when the file declares a tuple-shape struct of that name visible at the call site. Nothing std/foreign is fabricated. | 0.8 (`usage_contextual`) |
| decorates | ✅ | An OUTER `attribute_item` applied to its following named declaration → `decorates(declaration name -> attribute name as written)`, e.g. `Config -> derive`, `run -> tokio::main`; `metadata.attributeKind` splits `builtin_directive` from `applied_callable_candidate` against ONE module-level list (`RUST_BUILTIN_ATTRIBUTES`, the Rust reference's built-in attributes), `isQualifiedPath` keeps the path fact. Claims: the built-in list's names carry the `languageNamespace` claim (strict-absent), a use-bound attribute (`use tracing::instrument;`) carries `importedName`, and a qualified path (`async_trait::async_trait`) or a bare derive-helper crate name (`serde`) carries `packageScope`. An inner `#![…]` attribute (no declaration sibling) and an attribute whose sibling is not a nameable declaration are REFUSED AND COUNTED (`decorates:inner_attribute`, `decorates:unnamed_declaration`, …). Whole population: 16,195 outer sites = 15,930 rows + 265 counted; 202 inner sites all counted (census artifact `validation/m14/measurements/rust-extended-census.json` — **absent at HEAD 2026-11-20**; the counts are the census's own and are restated in `validation/m14/verification/RUST-STATE.md` §3). | 1.0 (`usage_contextual` fallthrough) |
| renders | ✅ | UI-framework macros `view!`/`html!`/`rsx!`/`render!`/`maud!`/`markup!` whose `token_tree` carries an angle-tag shape (`<` identifier … `>`/`/>`) whose tag identifier names a SAME-FILE callable or type → `renders(enclosing fn -> component)`; `metadata.renderMacro`, `isComponentTag`. Bare HTML tags (`div`) and undeclared tags are refused and counted. IMPLEMENTED AND CORPUS-UNEXERCISED: 0 render-macro invocations over the whole admitted population. | 1.0 (`usage_contextual` fallthrough) |
| mixes_in | ✅ | `#[derive(A, B)]` → one `mixes_in(declaration name -> derived trait)` per derive ARGUMENT; the derived trait is the RIGHTMOST segment of a qualified path (`serde::Serialize` → `Serialize`), because `::` flattening puts the segments in the token_tree as sibling identifiers. `metadata.isMixin`, `deriveComposition`. Claims: `importedName` (a trait this file's own `use` binds), the std-prelude derive set (`Debug`, `Clone`, `Copy`, `PartialEq`, `Eq`, `PartialOrd`, `Ord`, `Hash`, `Default` — the prelude's derive macros) as a strict-absent namespace claim, and `packageScope` for a qualified derive path. Whole population: 11,176 rows = the census's `derive_args_total` 11,176 exactly. The measured alternative `use Trait as _` (431 `use_as_clause`, 132 `as _`) is a SCOPE import, not a type's chain, and is not this relation. | 1.0 (`usage_contextual` fallthrough) |
| part_of | ✅ | `include!("path.rs")` — TEXTUAL file inclusion: the fragment's tokens land in the INCLUDING file's scope and it has no module identity. `part_of(enclosing scope -> written PATH, quotes stripped)`; file scope sources as `(file)` (`fileLevel: true`); `metadata.partRole: "library"`, `isFileInclusion`. The target is a PATH because a fragment has no symbol, and the `importProjectFile` claim is statted before it is written, so a confirmed row lands `extOK`. `include_str!`/`include_bytes!` are data inclusion, not textual splicing, so they publish only their macro-call edge (census: 20 + 2 sites), never `part_of`; a non-literal `include!` argument is refused and counted (`part_of:include_non_literal`). NOT `mod x;` (fleet ruling L-2026-10-21-06: ownership/split — a resolvable module is the opposite of a fragment; the census counts 1,898 file-declarations + 227 inline as the rejected near miss). Whole population: 3 rows, all extOK = the census's 3 single-string-literal sites. | 1.0 (`usage_contextual` fallthrough) |

## Resolution claims — the three evidence classes (RUST-D32, 2026-11-27)

A per-file analyzer resolves WHAT THE FILE DECLARES. Everything else — a crate dependency, a `std`
prelude name, a name the file's own `use` binds — has no declaration inside the run, and leaving such
a row `unresolved` states nothing. The lane now attaches a claim the ARBITER can CHECK, from evidence
this file (or its manifest) actually holds, and never renames a target.

| claim (`metadata`) | what it states | verified against | emitted where |
| --- | --- | --- | --- |
| `importedName: {specifier, name}` | "this target is a NAME my own `use` binds, from `specifier`" | the run's own import evidence (`importsByFile`, built from this lane's `metadata.importedBindings`) | a BARE target the same module scope's `use` binds: a callee, a read, a declared type, a where-bound, a supertrait, an implemented trait, a struct literal, a derive argument, an attribute, a re-export |
| `packageScope: {package, name}` | "this name belongs to a dependency of the checkout" | the project's own `Cargo.toml`, read by the arbiter's manifest reader — `[dependencies]`/`[dev-dependencies]`/`[build-dependencies]`, a DOTTED key's first segment (`anyhow.workspace = true`), a SUB-TABLE (`[dependencies.serde]`) and a TARGET section (`[target.'cfg(windows)'.dependencies]`); RUST-D35 | a PATH-qualified spelling whose root is a declared dependency (`serde_json::to_string`, `anyhow::Error`, `async_trait::async_trait`, `serde`, a crate-rooted `use`) — refused for `crate`/`self`/`super`, `std`/`core`/`alloc`, a WORKSPACE-MEMBER crate and a top-level local module of the same name |
| `languageNamespace: [name]` + `languageNamespacePolicy: "strict-absent"` | "this name is the LANGUAGE's, not a declaration" | the analyzer's own CLOSED list, checked as membership (`namespaceMatchOf`); `strict-absent` makes a project declaration win | a built-in ATTRIBUTE (`RUST_BUILTIN_ATTRIBUTES`: `derive`, `test`, `cfg`, `expect`, …) or a standard-library PRELUDE name (`RUST_PRELUDE_NAMES`: `Vec`, `String`, `Box`, `Option`, `Result`, the operator/marker/iterator traits, `From`/`Into`/`TryFrom`/`TryInto`, the prelude functions and macros) |

**The three properties that keep this from being laundering**, each of them the arbiter's rule rather
than this page's promise:

1. **A claim never displaces a resolution.** Every class is read only where the project's own key space
declares NOTHING under the target (`decls === 0`), and the two closed-list claims are additionally
`strict-absent`. A name a project declares keeps its declaration's answer — the cpp lane's measured
12,883-decoy precedent.
2. **Every claim is refutable by evidence the analyzer does not own.** `importedName` against the run's
import edges, `packageScope` against the checkout's manifest, the namespace claim against a closed
list whose membership is the whole statement. Measured on the whole admitted population: **0 refuted,
0 unverifiable** (`extFAIL 0`, `bindFAIL 0`, `ext? 0`, `bind? 0`).
3. **The lists are documented language vocabulary, not a corpus census.** `RUST_BUILTIN_ATTRIBUTES` and
`RUST_PRELUDE_NAMES` are the Rust reference's built-in attribute chapter and `std::prelude` (`v1` plus
the 2021 additions). A name that is not on them cannot be claimed. **CORRECTED 2026-11-27 (RUST-D38):**
the prelude list was a SUBSET of the reference's — `dbg`, `eprint`, `eprintln`, `format_args`,
`option_env` and `compile_error` were missing, which cost 208 measured rows (`calls` 190, `uses` 18).
A closed list may be corrected against the language's documentation; it may not be grown to cover
whatever a corpus contains.

**What is deliberately NOT claimed, and why** (each priced on the cap-400 arm):

* a `std::`/`core::`/`alloc::`-rooted LEAF target (`std::fmt::Display` → target `Display`): the
  namespace claim is checked against the LIST through the target's own root, and a leaf has none, so a
  claim there could only be refused;
* a METHOD call's leaf (`v.clone()`, `cmd.run()`): a member of a receiver type a one-file analyzer
  cannot know — 28,813 unresolved `calls` rows are exactly this class;
* a field READ (`self.client`): same wall, 764 rows;
* a `use`-rooted module leaf (`use std::fmt;` then `fmt::Display`): the leaf is not the imported name;
* a name bound by a WILDCARD import (`use foo::*`): the file states no name it can list;
* a `self::X` path with ONE segment, and (from inside an inline `mod`) a `super::X` path with one:
  both name an item of THIS file, so the file claim would confirm itself — refused, never guessed.
  (A `self::`/`super::` path with a MODULE segment below the anchor IS claimed since RUST-D39; the
  anchor is the file's own directory plus the inline modules that enclose the `use`.)

## Two relationship sites added (RUST-D33, 2026-11-27)

**`mod x;` — the module-file dependency.** A `mod_item` with NO `declaration_list` declares a module in
THIS file whose body is ANOTHER file, so the two files stand in a dependency relation. It publishes
`imports(scope -> written module name)` with `metadata.relationshipType: module_declaration`,
`moduleKind: file_module` and the `importProjectFile` claim statted against Rust's own candidate list
(`lib.rs`/`main.rs`/`mod.rs` look beside themselves; any other file looks in `<dir>/<stem>/` and in the
Rust-2015 spelling; an inline `mod a { … }` prefixes `<a>/`; a `#[path = "…"]` overrides every
convention). It is NOT `part_of` (fleet ruling L-2026-10-21-06: a module has its own scope and is
resolvable as `x::item`, a `part_of` fragment has none) and NOT `contains` (the body is elsewhere).
**Measured: 1,885 rows over the admitted population, 218/218 sampled declarations resolve to an
existing file under the candidate list; the 234 inline modules emit nothing.**

**`<T: Bound>` — the generic-parameter bound.** A bound names a trait (and its arguments) the
declaration depends on, and it publishes `references(declaration -> every named type in the bound)`
with `metadata.genericBound`. The declared-type pass must skip a `type_parameters` subtree (a parameter
LIST declares names), and that skip was taking the bounds with it: a bounded parameter contributed
nothing. The locally-bound set is now the PARAMETER NAMES only — which also corrected a defect, since
the old set collected every identifier in the subtree and therefore refused the very reference the
bound states. The climb covers EVERY enclosing generic item, so `trait Input { fn get<G: Getter<S>> }`
does not publish `S` (the trait's parameter) as a dependency. **Measured: 797 rows.**

Both sites are covered by lane-owned, analyzer-free walkers (`script/m14/oracles/rust-module-and-bounds.ts`)
which the differential pushes, and by `script/m14/rust-module-and-bounds-verify.ts`, which compares the
analyzer and the oracle row for row over the WHOLE admitted population: **2,532 files, 1,885 module
rows + 797 bound rows, agreement exact**
(`validation/m14/measurements/rust-module-bounds-verify-2026-11-27.txt`). The first run WITHOUT that
truth read 30 + 33 (ripgrep) and 10 + 4 (cargo) UNEXPLAINED rows — the measured proof that an emission
without an oracle is a regression the harness cannot see.

## Supported constructs

- Modules: `mod storage;` → module symbol + an `imports` FILE-MODULE dependency edge (the body lives in `storage.rs`/`storage/mod.rs`, claimed as `importProjectFile`; RUST-D33); `pub mod inline { … }` → module symbol only (an inline module owns no file); `use super::User` / `pub use storage::MemoryStorage` → imports (no dangling references edge)
- Traits: `pub trait Repository<T>` → trait with method symbols; trait methods without `pub` are private (Rust semantics); trait bounds `trait Foo: Bar` → extends
- Structs: `pub struct User { pub id: u32, ... }` → struct + property symbols; non-pub fields are private; unit structs (`struct ForwardOnly;`) are real declarations
- Impl blocks: inherent `impl User` and trait `impl super::Repository<User> for MemoryStorage` → an `impl` CONTAINER symbol named `<ImplementedType>::r#impl` (the type's nominal name; wrapper/reference/pointer syntax is unwrapped, and the segment is the raw-identifier spelling of the keyword — a bare `impl` segment is not a Rust name and the M60-C name-surface gate rejects it); methods are owned by the TYPE (not the impl block); trait impls emit `implements MemoryStorage -> Repository`
- Enums: `pub enum Status { Active, Inactive }` → enum + enum_member symbols
- Generics: `struct UserService<T: Repository<User>>` and `impl<T: Repository<User>> UserService<T>` — generics stripped from names (stored in `genericParameters`); a BOUND publishes `references` to every named type it mentions (`Repository`, `User`) with `meta.genericBound`, while the parameter itself never becomes a reference (RUST-D33)
- Free functions: `pub fn transform(values: &[i32]) -> Vec<i32>` → function symbols
- Method calls: `self.repository.add(user)` → `calls create -> add` + `uses create -> repository` (receiver field access)
- Call chains: `values.iter().map(...).filter(...).collect()` → one calls edge per method (iter/map/filter/collect)
- Struct literals: `User { id, name: name.to_string() }` → `instantiates` (construction)
- Constructors: `MemoryStorage::new()`, `User::new(...)` → a `calls` + `instantiates` pair, where the `calls` names the function (`new`) and the `instantiates` names the constructed TYPE (`MemoryStorage`, `User`) — the Rust constructor convention, and the split is what M12 now pins. `Vec::new()` is the control: its receiver is not declared in the file, so the `instantiates` half is silent by the deferred in-file rule
- Macros: `println!(...)`, `format!(...)` → calls edge to the macro name
  - **A macro invocation's NAME is a callee, not a read (RUST-D13).** The `calls`
    edge above is the whole story: a use-imported macro used to publish
    `uses -> bail` *beside* `calls -> bail` for one name at one line (269 sites
    over a 550-file slice). The invocation's **arguments** are reads and still
    publish. An imported *function* called by name never had the problem, which
    is what made this read as a macro quirk instead of a missing guard.
- **Declaration positions never read (RUST-D13).** Besides a macro name: a
  **trait method declaration** (a `function_signature_item`, which carries no
  body — its own name used to publish `uses -> current_dir -> current_dir`, a
  self-edge, when it also resolved) and a **fn-pointer type's parameter**
  (`type Store = extern "C" fn(schema: *const SecretSchema)` — a type alias, so
  no bound-name set excluded the name). A real function's parameters and a real
  method definition were already excluded; these two shapes had no such set.
- Constants: module-level and associated `const`/`static` publish a `variable`
  symbol; so do **function-local** ones (RUST-D17 — a local `const`/`static`
  names a value with a type, an initializer and a line, and is owned by the
  enclosing function), while a function-local `let` publishes nothing (M11.11's
  closure boundary: a local binding declares nothing outside its body).
- Closures: `values.iter().map(|v| v * 2)` — closure parameters are execution artifacts (no symbols); field access inside closures still resolves (`u.id == id` → `uses find -> id`)
- Type aliases and trait associated types (`type_item` / `associated_type`): publish `Type` symbols; the alias right-hand side and associated-type bounds are `references` — there is no `type_alias_declaration` node to defend
- Unions: `pub union Pixel { … }` (`union_item`) → a struct-kinded symbol with its fields
- Attributes (2026-10-23): an OUTER attribute applied to a declaration → `decorates` (declaration name → attribute name as written, e.g. `Config -> derive`, `run -> tokio::main`), both classes published via `metadata.attributeKind`; `#[derive(A, B)]` → one `mixes_in` per derived trait, the RIGHTMOST segment of a qualified path. An inner `#![…]` attribute and an attribute whose sibling is not a nameable declaration are refused AND COUNTED (`metadata.unattributedEdges`, keys `decorates:*`) — 16,195 outer sites = 15,930 edges + 265 counted, 202 inner sites all counted
- File inclusion (2026-10-23): `include!("path.rs")` → `part_of` — textual splice: the fragment shares the including file's scope and has no module identity. Source = enclosing scope (`(file)` at file scope), target = the written PATH with an `importProjectFile` claim statted before it is written; `include_str!`/`include_bytes!` are data inclusion (they publish only their macro-call edge — census 20 + 2 sites), and a non-literal `include!` argument is refused and counted (`part_of:include_non_literal`). `mod x;` is OWNERSHIP, not `part_of` (fleet ruling L-2026-10-21-06: a resolvable module is the opposite of a fragment)
- UI-framework render macros (2026-10-23): `view!`/`html!`/`rsx!`/`render!`/`maud!`/`markup!` whose `token_tree` carries an angle-tag shape naming a SAME-FILE callable or type → `renders` (enclosing fn → component); bare HTML tags and undeclared tags are refused and counted. IMPLEMENTED, CORPUS-UNEXERCISED: 0 render-macro sites over the whole 2,532-file admitted population
- Negative fixture: function-local `let` bindings → NO symbols; primitive types (`i32`, `String`, `&[T]`), generic params (`T`), lifetimes (`'a`) → NO type-reference edges; tuple indices (`tuple.0`) → NO uses edge; closure params → NO symbols

## Unsupported / explicit-unknown constructs

- The corpus `grammarErrorFiles` are cargo files using the `str!` macro —
  **CORRECTED 2026-09-30: this was recorded for years as a double-bracket
  delimiter gap (`str![[r#"..."]]`) and that diagnosis was WRONG.** Minimal cases
  settle it: `str![1]` and `str!["x"]` fail to parse with EITHER bracket count,
  while `Str![1]`, `xstr!["x"]`, `my_str![1]` and `vec![1, 2]` all parse clean.
  `str` lexes as the **primitive-type keyword** in tree-sitter-rust, so it can
  never be a macro name. The double-bracket form is a second, smaller gap on top.
  `str!` is the most common macro in modern cargo code, and this one token costs
  more than any other grammar limitation in the lane: **475 of the 476 affected
  files parse completely after a same-length substitution** — `str!` → `Str!` are
  both three characters, so every line and offset survives. Still valid Rust,
  still recorded honestly in the manifest (precedent: C 122, C++ 124, kotlin 51,
  fsharp 108). See `RUST-D23`.
- **Dead grammar spellings are GONE, not defended (measured 2026-11-03).**
  The former bullet here claimed `type Foo = Bar;` aliases, `if let`/`while let`
  and trait-bound names were "referenced defensively" under
  `type_alias_declaration` / `if_let_expression` / `while_let_expression` /
  `trait_bound`. All four are deleted from the analyzer and the grammar-audit
  register records rust at **0 dead literals**
  (`validation/m14/grammar-audit-baseline.json`); the real node names are
  `type_item`/`associated_type`, `if_let`/`while_let`, and `trait_bounds` (a
  direct `type_identifier` child — no `trait_bound` node exists). This wave
  removed the last two dead reads: `childForFieldName("token_tree")` on
  `macro_invocation` (the grammar declares no such field; the `token_tree` is a
  named CHILD) in the `part_of`/`renders` emitters. The audit at HEAD is
  **PASS refs=91 unknown=0 unknownFields=0**; before the fix it was
  `unknownFields=2` and FAIL.
- Cross-file resolution (`User` declared in service.rs, used in storage.rs) is
  per-file by design — the analyzer signature does not consume the engine's
  companion index (production wiring of the cross-file context tracked by
  M12.44, same as Java/C/C++)

## Regex inventory

The Rust analyzer has **0 regex literals at HEAD**: the AST census over the
committed blobs (`validation/m12/results/regex-census.json`, "HEAD blobs") has
no `real-rust-analyzer.ts` row, and the fleet total at that artifact is **0** —
not the 97 this section used to quote. The last ten literals this analyzer
carried (six `Cargo.toml` manifest reads, two `^[A-Z]` leaf tests, a `-`→`_`
replacement and one two-segment path-shape test) were removed on 2026-10-23:
the manifest reads became the section-aware TOML reader `rustManifestFacts`,
proved equal to the served `wasm/tree-sitter-toml.wasm` over **746 tracked
`Cargo.toml` files with 0 disagreements**
(`script/m14/rust-manifest-ast-verify.ts`); the rest became code-point helpers
(`startsUpperAscii`, `isTwoSegmentIdentPath`). Earlier removal history: the two
baseline regexes were replaced by the pure-String `extractRoutePath` and
`stripGenerics`.

## Cross-language bridge facts

Rust emits bridge facts on the shared contract (`src/ast/bridge-extract.ts` → `brain_bridge_fact`,
paired into `brain_bridge_link`):

- **http-contract (defines):** route attributes `#[get("/x")]`, `#[post]`, `#[put]`,
  `#[delete]`, `#[patch]`, `#[head]`, `#[options]` on the next item, `#[route("/x", get)]` and
  `#[route("/x", method = "DELETE")]` (path/verb read from the token tree — a route with no verb
  is not published), axum `Router::new().route("/x", get(handler))`, actix-web
  `web::resource("/x").to(handler)` / `.route(web::get().to(handler))`, and warp
  `path("a").path("b")...and_then(handler)`.
- **http-contract (requests):** `reqwest`/`ureq`/`surf`/`hyper` literal-URL calls, client
  variables and client-typed parameters (`let c = reqwest::Client::new(); c.get("…")`,
  `c: &reqwest::Client`), and `.request(Method::GET, "…")` (path from the second argument).
- **subprocess:** `Command::new(…).arg("script.ext")` naming a script/executable path.
- **ffi:** an outer `#[no_mangle]` / `#[export_name = "sym"]` item, and an `extern "C" { … }`
  declaration (`fn`/`static`) — the link-time symbol name is the pair key.
- **message-contract:** rdkafka `FutureRecord::to("<topic>")` producers and `subscribe([...])`
  consumers; NATS publish/subscribe literals; lapin `basic_publish(exchange, routing_key, …)` /
  `basic_consume(queue, …)` and amqprs `basic_publish(BasicPublishArguments::new(exchange,
  routing_key), …)` (the broker evidence must be a real `use` of the broker crate or a
  broker-shaped receiver).
- **generated-code:** a generated `.rs` whose leading banner names its source and a generator
  marker (`// This file is @generated by prost-build.` + `// source: users.proto`) — the schema
  lane emits it with `contractKey: gen:<source>`; a `.pb.rs` file links its sibling `.proto` and
  a `_uniffi.rs`/`.uniffi.rs` file its sibling `.udl` by filename convention; a `build.rs`
  `tonic_build`/`prost_build` `compile_protos("x.proto")` or `tonic_build::configure().compile(...)`
  call emits a generated-code fact naming each proto; a C header whose leading comment says
  cbindgen emits candidates for the Rust `src/lib.rs`.
- **import-path:** `mod a;` / `use crate::a::b;` / `self::` / `super::` map to the
  project-relative `.rs` / `mod.rs` candidates under the crate source root and module directory
  (inline module mounts included); `std`/`core`/`alloc` are refused.
- **gRPC (http-contract):** a `#[tonic::async_trait] impl Service for …` publishes
  `defines POST /<Service>/<Rpc>` per method (snake→Pascal) — the attribute sibling is the
  tonic marker, so a plain `impl Trait for T` without `#[tonic::…]` produces nothing; a call on a
  `*Client<Channel>` receiver (or a `*Client` built with `::connect` in a tonic context)
  publishes `requests POST /<Service>/<Rpc>`. The `.proto` service emits the wire route
  `POST /<pkg>.<Service>/<Rpc>`; the pairing accepts a qualified-vs-bare match only for
  two-segment gRPC-shaped keys (`grpcKeyMatches`), so a Rust client/server pairs with the proto
  definition even though hand-written Rust cannot spell the package.

Rust is in the `web-backend`, `native-bridge` and `idl-codegen` clusters. Not covered today:
`include!(env!("OUT_DIR"))` generated-code and bare `x.rs` generated names without a banner,
and `#[link(name = "…")]` library facts.

## Complexity envelope

From `validation/m12/results/rust-complexity.json` — the **2026-08-28 M12
measurement, kept as history**: the "fixtures" row is the three-file perf
fixture, not today's 45-fixture `validation/m14/fixtures/rust/` suite, so it is
not a current whole-suite timing and the current arm has not been re-benchmarked
on this box (unknown).

| Run | files | symbols | relationships | wall ms | symbols/s | relationships/s | peak RSS |
| --- | --- | --- | --- | --- | --- | --- | --- |
| fixtures | 3 | 32 | 54 | 287.0 | 112 | 188 | 196.8 MB |
| corpus_subset | 400 | 11634 | 80199 | 11139.7 | 1044 | 7199 | 341.8 MB |

Declared budgets: fixtures < 2 s (met: 0.29 s); 400-file corpus < 60 s
(met: 11.1 s).

Hot-path audit: the main walk is one DFS stack over AST children (O(nodes)); it is followed by
a bounded set of whole-tree passes (use bindings, value owners, per-function bindings, local
receiver types, declared-type references, module surface, trait overrides) — each O(nodes) —
so the file pass is O(nodes) with a fixed constant, not O(n²). Trait-override lines are
collected during the impl walk (the old per-override `overrideLine` re-walk was removed,
review 2026-12-26). Per-node
lookups use bounded child scans and the scope stack top; the contains
post-loop is one pass over the symbol list. No O(n²) or per-symbol O(n) scans.

## Differential ground truth

- Ground truth: `validation/m12/ground-truth/rust.json`
  (authority: `manual_audit` — every fact verified against fixture source and
  the M11 Rust contract (M11.10, symbols-only 1.000/1.000) extended with the
  Java-family relationship ontology; **119 facts at HEAD 2026-11-27** (re-grounded
  2026-11-19 and again 2026-11-27, see §4 of the state ledger — the older 116 count
  predates the bound facts): 32
  symbols (10 method, 4 impl, 4 struct, 4 function, 5 property, 2 enum_member,
  1 module, 1 trait, 1 enum) + **84 relationships** (21 calls + 1 qualified
  call, 17 contains, 7 instantiates, 6 uses, 1 implements, 2 overrides, 13
  imports/exports). **RE-GROUNDED 2026-11-19** — see the note below.)
- Result: `validation/m12/results/rust-differential.json`
- Precision 1.000 / recall 1.000 / FP 0 / FN 0 / unknown 0, `passed: true`,
  `earliestFailingLayer: none`, `parseErrors: 0` — verified both before and
  after the grammar upgrade (node shapes unchanged for the contract)
- **CORRECTED 2026-11-19 — this bullet used to be true of the analyzer and
  false of the artifact.** The verifier exited **1** at HEAD with precision
  **0.819**, 21 false positives and 5 false negatives, because the truth file
  had not followed two contract changes and three emitters. Every one of the 26
  disagreements was re-diagnosed individually: **0 were analyzer defects.**
  The 5 false negatives were 4 impl-symbol rows still naming the container
  `<Type>` (the shipped surface is `<Type>::r#impl`, M60-C / `596baac9c`,
  measured at 1,375 symbols + 35 `contains` targets) and 1 calls row still
  targeting the bare `new`. Of the 21 false positives, 13 were `imports` /
  `exports` relationships the R3 emitters (2026-10-23) publish while the 2026
  truth recorded only the payload channel, 2 were `overrides` (an emitter that
  postdates the truth), 2 were the qualified-callee spelling `UserService::new`
  / `User::new`, and 4 were `exports` rows for `pub use` / `pub` items. The
  truth was re-grounded — 5 rows retargeted, 16 rows added, **none deleted** —
  and the verifier now exits 0 at 1.000 / 1.000. This is the second time this
  page has quoted a number the committed artifact contradicted; the lesson
  recorded in `validation/m14/verification/RUST-STATE.md` §5 applies to both.
- **Current wire (2026-11-03).** The M14 differential's rust arm now pushes
  independently derived truth for `calls`, `uses`, `declared-type references`,
  `where-bound references`, `contains`, `imports`, `exports`, `overrides`, and
  the four extended labels (the attribute/derive/include!/render branches in
  `deriveRustEdges`), plus rust's 14-label allowlist — `script/m14/differential.ts`,
  the `if (lang === "rust")` arm. The two historical harness gaps this page used
  to report are CLOSED: `contains` truth is pushed (it was imported and never
  called) and `overrides` truth is pushed (it was unwired); both derivations are
  in the current file.

## Corpus validation

Three measurements live here and they are NOT comparable: the CURRENT one (2026-11-27, the final
review, 2,532 files, closure exact), the 2026-10-23 arm it supersedes, and the HISTORICAL
M12 / full-extent sweeps, which predate the admitted-population rule (the disk
sweeps counted every `.rs` present, the arm counts the git-tracked ≤ 1 MiB set).
Each block names its own scope and artifact.

### CURRENT — wave-5 arm (2,532 `.rs` files, closure exact; 2026-12-31)

`BB_CORPUS_ROOT=… bun script/m14/incoming-gate.ts rust rs 0`, committed verbatim as
`validation/m14/measurements/rust-arm-final-2026-11-27.log`. Same population as the arm it
supersedes (**2,532/2,532 parsed, 9 repositories, 0 failures, `unclassed 0`, `extFAIL 0`,
`bindFAIL 0`, `ext? 0`, `bind? 0`**); the edges moved because two relationship SITES were added
(RUST-D33: **+1,667 net `imports`** — 1,885 file-module declarations, the rest deduped onto a `use`
row for the same path, which is the lane's documented "one dependency per PATH" rule — and **+603 net
`references`**, 797 bound rows with the rest deduped onto a declared-type row for the same
(source,target) pair) and because the three resolution claims of RUST-D32 now turn a name's honest
terminal state from "nothing" into a CHECKED statement.

| type | edges | resolved | amb(decl) | unresolved | extOK | bindOK |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| `calls` | 180,337 | 52,731 | 85,107 | **26,881** | 14,077 | 1,541 |
| `references` | 40,384 | 17,888 | 9,721 | **482** | 7,648 | 4,645 |
| `uses` | 22,970 | 17,097 | 5,091 | **413** | 0 | 369 |
| `contains` | 23,461 | 23,461 | 0 | **0** | 0 | 0 |
| `decorates` | 14,912 | 2,282 | 6,162 | **358** | 6,054 | 56 |
| `imports` | 13,747 | 2,301 | 300 | **1,138** | 10,008 | 0 |
| `mixes_in` | 11,129 | 688 | 1,023 | **1** | 6,900 | 2,517 |
| `exports` | 6,243 | 5,869 | 338 | **0** | 0 | 36 |
| `instantiates` | 6,149 | 4,524 | 1,097 | **0** | 464 | 64 |
| `overrides` | 2,910 | 2,910 | 0 | **0** | 0 | 0 |
| `implements` | 1,901 | 698 | 191 | **11** | 681 | 320 |
| `extends` | 30 | 1 | 1 | **0** | 24 | 4 |
| `part_of` | 3 | 0 | 0 | **0** | 3 | 0 |
| `renders` | 0 | 0 | 0 | **0** | 0 | 0 |
| **TOTAL** | **324,176** | **130,450** | **109,031** | **29,284** | **45,859** | **9,552** |

**What the arm says, in the two numbers that matter.** Edges with a CHECKED answer — resolved, or a
claim the project verifies — went from **137,868 of 326,092 (42.3%)** to **185,861 of 324,176
(57.3%)**; unresolved fell from **77,897 (23.9%)** to **29,284 (9.0%)**, a 62% cut, with **0
refuted and 0 unverifiable claims** in either family.

**The 26,881 unresolved `calls` rows that remain are one class, and it is the language's.**
`v.clone()`, `cmd.run()`, `builder.header(..)` — a method's leaf names a member of a receiver whose
type no one-file analyzer can know, and `metadata.qualified` carries the receiver EXPRESSION, not a
path. Fabricating a receiver type is the `arbitraryTwin` failure the indexer measures ~75% wrong, so
these rows stay `unresolved` ON PURPOSE. The measured remainder: 45.0% stdlib/prelude method names,
21.9% macros (those ARE claimed now where they are prelude macros), 33.1% crate-local methods.

**The 110,391 ambiguous rows are a key-space property, not a lane defect.** They are bare names
resolving to 2+ declarations in the same project (`new` 280 declarations, `run`, `file`, `from`,
`text`); production's own tie-break picks one and the indexer measures 37,318 of 49,729 such picks
WRONG. A claim is forbidden from displacing them by construction (`decls === 0`), which is why that
column did not move.

### The late 2026-11-27 pass — six sites and two readers, measured

A second arm on the same day, after six changes that are each a correction rather than a design
change. Same population as the arm above (**2,532/2,532 parsed, 9 repositories, 0 failures**);
committed verbatim as `validation/m14/measurements/rust-arm-2026-11-27-late-pass.log`.

| type | edges | resolved | amb(decl) | unresolved | extOK | bindOK |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| `calls` | 180,486 | 52,703 | 85,094 | **27,597** | 13,601 | 1,491 |
| `references` | 39,278 | 17,676 | 9,475 | **880** | 6,799 | 4,448 |
| `uses` | 28,323 | 20,301 | 6,302 | 764 | 0 | 956 |
| `contains` | 22,503 | 22,503 | 0 | 0 | 0 | 0 |
| `decorates` | 15,930 | 1,968 | 6,567 | **387** | 6,952 | 56 |
| `imports` | 13,495 | 2,071 | 297 | **1,233** | 9,894 | 0 |
| `mixes_in` | 11,176 | 695 | 1,030 | **2** | 6,925 | 2,524 |
| `exports` | 6,183 | 5,809 | 338 | 0 | 0 | 36 |
| `instantiates` | 6,149 | 4,524 | 1,097 | **47** | 417 | 64 |
| `overrides` | 2,910 | 2,910 | 0 | 0 | 0 | 0 |
| `implements` | 1,901 | 698 | 191 | 214 | 478 | 320 |
| `extends` | 29 | 1 | 1 | 2 | 21 | 4 |
| `part_of` | 3 | 0 | 0 | 0 | 3 | 0 |
| `renders` | 0 | 0 | 0 | 0 | 0 | 0 |
| **TOTAL** | **328,366** | **131,859** | **110,392** | **31,126** | **45,090** | **9,899** |

**Unresolved 32,966 → 31,126 (−1,840, −5.6%), and 0 refuted / 0 unverifiable claims still**
(`extFAIL 0`, `bindFAIL 0`, `ext? 0`, `bind? 0`). Edges with a CHECKED answer: **186,848 of 328,366
= 56.9%** (against 185,005 = 56.3%). The movement, per change:

| change | measured effect |
| --- | --- |
| RUST-D35 — the manifest dependency reader (both sides) reads a DOTTED key's first segment, a SUB-TABLE and a TARGET section | the largest single class of `imports` unresolved was a workspace-inherited dependency (`anyhow.workspace = true`, 248 lines over 48 manifests) that NEITHER reader saw; `imports` unresolved 1,648 → 1,233 and `packageScope` fired on the crates it named (`extOK` 9,466 → 9,894). Proven to fail on the pre-fix reader: `validation/m14/measurements/rust-manifest-dotted-keys-2026-11-27.txt` |
| RUST-D38 — six prelude macros added to a CLOSED list | 208 rows claimed (`calls` 190, `uses` 18) |
| RUST-D34 — `extern crate foo;` publishes `imports` | +8 net rows (22 sites, 14 deduped onto a `use` row for the same crate — the lane's one-dependency-per-path rule), all claimed |
| RUST-D39 — the inline-module mount | 173 `super::`/`self::` sites inside `mod` blocks become claimable where a module file exists |
| RUST-D36 — `use … as _` binds nothing | 132 rows stop offering `_` as the name an import binds (evidence hygiene, not an edge count) |
| RUST-D37 — a `where` SUBJECT spelled `Self` | 10 keyword targets removed; `references` edges −5 (five resolved to the impl type, five refused in trait bodies) |

**Two analyses the lane's own oracle check found, and both were the ORACLE.** With the six changes in
place, `script/m14/verify-rust-ontology-residual.ts` (whole population, 25,413 `contains`+`overrides`
rows compared in both directions) exited 1 with 79 disagreements. Every one was a stale oracle rule,
not an analyzer defect: `rust-overrides.ts` still required the trait to be declared in this file (a
contract superseded on 2026-10-19, when a foreign trait impl became a real override at 0.85) and
refused a path-prefixed trait instead of reading its leaf; `rust-contains.ts` emitted a blank member
name. There WERE three genuine analyzer rows as well — `contains X -> X` for a member whose name
equals its owner's (`enum Packages { Packages(Vec<Package>) }`), which is indistinguishable from a
cycle and is now refused and counted. After the repairs the two sides agree on **every file, in both
directions**.

**The instrument was widened with the emitter, deliberately.** A claim is only worth its check, and
the arbiter's manifest reader (`script/m14/manifest-reader.ts`) could not see the same three Cargo
shapes, so the analyzer's `packageScope` evidence and the check's evidence disagreed on the same
lines. Both readers were widened in one commit, the lane's own verifier
(`script/m14/rust-manifest-ast-verify.ts`) was rewritten to derive dependency names from the TOML
AST's `dotted_key` STRUCTURE instead of mirroring the reader's string handling, and the arm above is
the measurement that the widening refuted nothing (`extFAIL 0`).

**What this pass did NOT move, and why** — the class list is unchanged from §"What is deliberately
NOT claimed": a `std`-rooted LEAF target (`std::fmt::Formatter` → `Formatter`, ~500 of the remaining
1,048 `references` rows before this pass), a method call's leaf (27,597 `calls` rows), a field read,
a wildcard-bound name, and the self-circular `self::`/`super::` one-segment case. Each needs either a
receiver type (measured ~75% wrong when fabricated) or a claim kind the arbiter does not have.

### The final 2026-11-28 pass — five statements that were published INVERTED

A third pass looked for a different defect class than the two above: not a missing relationship,
but a published row that says the OPPOSITE of what the source says. A language sweep over the
constructs a Rust program is actually made of (28 probe programs: blanket and negative impls,
GATs, const generics, `impl Trait` with associated bindings, boxed `dyn Fn`, `extern` blocks with
`#[link]`, `#[path]`, restricted `pub(in …)`, turbofish calls, `let … else`, async traits, tuple
structs, `#[repr]`, proc-macro crates) found five. Same population as every arm on this page
(**2,532/2,532 parsed, 9 repositories, 0 failures, `extFAIL 0`, `bindFAIL 0`, `ext? 0`, `bind? 0`**),
committed verbatim as `validation/m14/measurements/rust-arm-2026-11-28-postfix.log`.

| type | edges | resolved | amb(decl) | unresolved | extOK | bindOK |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| `calls` | 180,486 | 52,703 | 85,094 | **27,597** | 13,601 | 1,491 |
| `references` | 39,273 | 17,672 | 9,475 | **879** | 6,799 | 4,448 |
| `uses` | 27,717 | 20,219 | 6,053 | **489** | 0 | 956 |
| `contains` | 22,503 | 22,503 | 0 | 0 | 0 | 0 |
| `decorates` | 15,930 | 1,968 | 6,567 | **387** | 6,952 | 56 |
| `imports` | 13,495 | 2,071 | 297 | **1,233** | 9,894 | 0 |
| `mixes_in` | 11,176 | 695 | 1,030 | **2** | 6,925 | 2,524 |
| `exports` | 6,183 | 5,809 | 338 | 0 | 0 | 36 |
| `instantiates` | 6,149 | 4,524 | 1,097 | **47** | 417 | 64 |
| `overrides` | 2,910 | 2,910 | 0 | 0 | 0 | 0 |
| `implements` | 1,901 | 698 | 191 | **214** | 478 | 320 |
| `extends` | 30 | 1 | 1 | **2** | 22 | 4 |
| `part_of` | 3 | 0 | 0 | 0 | 3 | 0 |
| `renders` | 0 | 0 | 0 | 0 | 0 | 0 |
| **TOTAL** | **327,756** | **131,773** | **110,143** | **30,850** | **45,091** | **9,899** |

**Edges fell by 610 and every one of them was false.** Edges with a CHECKED answer: **186,763 of
327,756 = 57.0%** (was 56.9%); unresolved 31,126 → 30,850 and ambiguous 110,392 → 110,143 — the
direction of the drop is the point, not its size: this pass removed statements rather than adding
them, and nothing that resolves regressed (`extFAIL 0`, `bindFAIL 0`, `causeFAIL 0` throughout).

| change | measured effect |
| --- | --- |
| RUST-D40 — a turbofish callee is a CALL, not a field read | 606 fabricated `uses` rows withdrawn (82 resolved, 249 ambiguous, 275 unresolved); `uses` 28,323 → 27,717 over 830 turbofish sites, with the real same-named field reads kept |
| RUST-D41 — a type parameter is not a type | 3 blanket-impl `implements` sources + 8 impl containers renamed to the family's synthetic `anonymous_impl` (0 named after a parameter remain); `references` −5 (a `Self` in a parameter block is now ABSENCE, counted `references:unnameable_impl_source`) |
| RUST-D42 — a negative impl states the OPPOSITE | 0 sites on this population (unstable feature), fixture-pinned: `impl !Send for X` publishes no `implements` and is counted `implements:negative_impl` |
| RUST-D43 — an `extern` block declaration is not a publication | 0 sites on this population, fixture-pinned: `pub fn strlen` / `pub static errno` inside `extern "C" { … }` are no longer exported, while the symbol (marked `isDeclaration`) stays so calls still resolve |
| RUST-D44 — `trait T where Self: B` IS the supertrait list | `extends` 29 → 30, extOK 45,090 → 45,091; the trait's own predicate emits, a METHOD's does not (fixture-pinned both ways) |

**What the sweep confirmed as already correct** (each is a construct where an analyzer of this shape
typically fabricates): `unsafe impl Send/Sync` publishes `implements`; `impl dyn Trait` keeps the
synthetic container; GATs, const generics and `impl Trait<Assoc = …>` produce `references` on the
trait and its arguments and NOT on the parameter (`Arr<N>`, `N` is a const parameter); `Box<dyn
Fn(..)>` references the trait object and not the primitive; `#[path]`, `pub(in crate::api)` (not an
export) and `#[link]`-on-an-extern-block (a counted `decorates:unnamed_declaration` refusal) behave
as documented; `<X as T2>::m(..)` publishes `calls -> m` from the qualified path; a struct update
`Cfg { ..Default::default() }` publishes `instantiates` AND `calls -> default`; `let … else` and
`match` guards add nothing; and a SCOPED callee (`crate::util::helper(x)`, `S::make()`,
`Vec::<u8>::with_capacity(4)`) publishes `calls` ONLY — a line-based census that appeared to show 953
`uses` rows for scoped callees was an artifact of (line, name) coincidence, and the sharp probe is
what settled it (`E::A` as a VALUE still publishes `uses -> A`, the deliberate Rust difference from
cpp, fixture-pinned).

**What this pass did NOT move, and why** — the class list is unchanged from §"What is deliberately
NOT claimed": a `std`-rooted LEAF target (`std::fmt::Formatter` → `Formatter`, the largest remaining
`references` bucket), a method call's leaf (27,597 `calls` rows), a field read, a wildcard-bound name,
and the self-circular `self::`/`super::` one-segment case. Each needs either a receiver type (measured
~75% wrong when fabricated) or a claim kind the arbiter does not have.

### The 2026-11-28 deep pass — the wall the lane had declared unreachable

_Note (2026-12-31): the table below was updated to the wave-5 arm; the 2026-11-28 narrative around it is the historical pass that closed the wall._

The two passes above closed statements that said the OPPOSITE of the source. This one attacks the
classes both of them wrote off as needing "a claim kind the arbiter does not have": the `calls` leaf
(27,597 unresolved) and the `std`-rooted leaf (`std::fmt::Formatter` → `Formatter`). Both are closed
**with the arbiter as it stands** — no new claim kind, no shared file touched — because the evidence
was already in the tree and the lane had been refusing to read it.

| id | construct | what the lane published | what the source says |
| --- | --- | --- | --- |
| **RUST-D45** | `fn run(p: &Parser) { p.parse() }`, `let h: Handle = ..; h.close()` | the bare member leaf (`parse`) — ambiguous or unresolved, though the exact `<Type>::<member>` key is declared in the SAME file | the receiver's type is WRITTEN one token right of its name: a parse-time fact, not an inference — the same kind `self`/`Self` already are |
| **RUST-D46** | `use tokio::sync::oneshot;` then `oneshot::Sender` | nothing — the `packageScope` branch read only the DIRECT root (`oneshot`, a local name) | the import says where the name comes from; the manifest is the check |
| **RUST-D47** | `std::collections::HashMap`, `std::fmt::Formatter`, `std::sync::Arc`, and `use std::fmt;` + `fmt::Formatter` | no claim at all — "a leaf has no root, so the namespace check cannot reach it" | a crate may not be named `std`/`core`/`alloc` (reserved by the reference), so a path rooted at one names the LANGUAGE's own library — the compiler checks it, not this analyzer |
| **RUST-D48** | `std::env::var("X").unwrap()` | a claim built from the receiver EXPRESSION (the row's `qualified` holds `::`, so the whole expression was handed over as a "path") | `unwrap` is a trait method on a value whose type nobody here knows |

**Receiver evidence, later additions (review 2026-12-27).** A closure parameter with a written
type (`|x: &Foo| x.m()`) and a same-file field chain (`self.f.m()`, `x.f.m()`, with `Bar { f: Foo }`
in the same file) are the same parse-time facts D45 already accepts for `fn` parameters and
annotated `let` bindings. They resolve through the same file-declares-the-member-key test.
`metadata.receiverType` on a `calls` row is emitted only for a call the analyzer actually re-spelled
onto a member declared in this file (proof); a written type that names no in-file member does not
mark the binding proven. A `where` predicate's right-hand side (`where T: Trait`) publishes
`references -> Trait` with `metadata.whereTraitBound`, matching the generic-bound pass and the
earlier contract sentence "where-clause bounds → references(declaration -> bound leaf)".

**RUST-D48 was found by the falsifier, not by reading.** The new
`script/m14/rust-std-path-claim-verify.ts` refused **2,075 claimed rows** it could not re-derive from
the tree — every one a method call on an expression rooted at a system or dependency path. The
`packageScope` half of the same mistake had shipped for months and was invisible, because a dependency
root always verifies: a false claim that costs nothing is exactly the laundering hole the claim design
exists to close. The instrument now PASSES over 2,532/2,532 files with 4,598 claimed rows re-derived
and its decoys (a local `mymod::Thing`, a `crate::` path) silent.

| type | edges | resolved | amb(decl) | unresolved | extOK | bindOK |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| `calls` | 180,337 | 52,731 | 85,107 | **26,881** | 14,077 | 1,541 |
| `references` | 40,384 | 17,888 | 9,721 | **482** | 7,648 | 4,645 |
| `uses` | 22,970 | 17,097 | 5,091 | **413** | 0 | 369 |
| `contains` | 23,461 | 23,461 | 0 | **0** | 0 | 0 |
| `decorates` | 14,912 | 2,282 | 6,162 | **358** | 6,054 | 56 |
| `imports` | 13,747 | 2,301 | 300 | **1,138** | 10,008 | 0 |
| `mixes_in` | 11,129 | 688 | 1,023 | **1** | 6,900 | 2,517 |
| `exports` | 6,243 | 5,869 | 338 | **0** | 0 | 36 |
| `instantiates` | 6,149 | 4,524 | 1,097 | **0** | 464 | 64 |
| `overrides` | 2,910 | 2,910 | 0 | **0** | 0 | 0 |
| `implements` | 1,901 | 698 | 191 | **11** | 681 | 320 |
| `extends` | 30 | 1 | 1 | **0** | 24 | 4 |
| `part_of` | 3 | 0 | 0 | **0** | 3 | 0 |
| `renders` | 0 | 0 | 0 | **0** | 0 | 0 |
| **TOTAL** | **324,176** | **130,450** | **109,031** | **29,284** | **45,859** | **9,552** |

**Edges with a CHECKED answer: 185,861 of 324,176 = 57.3%** (resolved + extOK + bindOK; wave-6 arm, 2027-01-01); unresolved 29,284
and extOK 45,091 → 45,859 — the two move together because every row this pass moved went from
"nothing" to "a claim the arbiter VERIFIES", with `extFAIL 0` and `ext? 0` throughout. Per type:
`references` −381, `implements` −175, `imports` −92, `instantiates` −41, `extends` −1.

**One trade is stated rather than hidden: `calls` count movement.** RUST-D45 re-spells a call as
`<Type>::<member>` when the receiver's type is written. The gate's key space holds member names with
an OWNER (`parse`, owner `Parser`), not the `::`-joined key, so 186 rows that were AMBIGUOUS on a bare
member name (and 9 that a project-wide name count happened to resolve) now read UNRESOLVED. That is the
doctrine `publishQualifiedCallTargets` already states — "a miss here is an honest NULL rather than a
confident wrong answer", because the indexer measures the bare-name tie-break ~75% wrong. A count moved
177 rows the wrong way; the rows themselves stopped claiming a member they had no evidence for.

The other direction, for the same reason: `calls` extOK fell 13,601 → 13,424 because RUST-D48 withdrew
**2,610 false claims** and RUST-D47's true path claims added the rest back. What remains is
`calls` 27,774 (92% of the wall) · `imports` 1,141 · `references` 498 · `uses` 489 · `decorates` 387,
and each is a receiver, attribute name or module path whose ORIGIN the source does not spell. The next
honest move on any of them is not another emission rule but evidence this lane does not hold: a
project-wide member index for method leaves, and a macro-expansion pass for attribute names.

### Superseded — the 2026-10-23 arm, and its 2026-11-19 / 2026-11-20 re-measurements

These are kept because every earlier number on this page was measured in them: the section below is
the declaration's own record (`326,101` edges and the `imports` movement to `326,092`), and the
whole-population re-runs of 2026-11-19 and 2026-11-20 read 326,092 with the per-type table unchanged.

### Current admitted population (2026-10-23 arm) — 2,532 `.rs` files, closure exact

The current measurement is the lane's ONE whole-population arm over the ADMITTED
set (per-checkout `git ls-files`, `.rs`, present on disk, ≤ 1 MiB; **never the
disk alone**): **parsed=2,532/2,532 admitted=2,532, 9 repositories, 0 parse
failures, 0 degraded**, **326,101 edges** = 130,039 resolved + 110,581
ambiguous(decl) + 77,932 unresolved + 7,549 extOK (imports 7,546 + `part_of` 3),
unclassed 0. Closure is exact at every level. Artifacts: arm log
`validation/m14/measurements/rust-gate-whole-2026-10-23.txt` **(absent at HEAD — see the
correction immediately below)**; per-type closure
and cause rulings `validation/m14/instruments/rust/incoming-declaration.json`;
extended-types construct census
`validation/m14/measurements/rust-extended-census.json` **(also absent at HEAD)**. The analyzer bytes the
arm measured are `sha256:d8f03293…` (the declaration's `analyzerDigest`); the
only later analyzer changes were refusal counters and a derive line-index
correction, which the declaration records as moving no edge. The M12 400-file
record and the 13,101-file full-extent sweep below are HISTORY — they predate
the admitted-population rule and are not comparable with this number.

**CORRECTED 2026-11-19.** Three of the four claims in that block do not hold
at HEAD, and this is the correction rather than a silent edit:

1. **The arm log and the census are absent.** `rust-gate-whole-2026-10-23.txt`
   and `rust-extended-census.json` are not in the tree, so the numbers above
   were unfalsifiable from a fresh checkout. The arm has been re-run over the
   same admitted population (2,532 files, 9 repos, 0 failures) and is committed
   as `validation/m14/measurements/rust-arm-final-2026-11-19.log`; its prose
   form and the per-type reconciliation are in
   `validation/m14/verification/RUST-STATE.md`.
2. **The digest note is wrong.** `analyzerDigest` names commit `d52c665be`,
   which is **not an object in this repository** (`git cat-file -t d52c665be`
   → `fatal`). The shipped analyzer hashes `c4e5afbb…`. And the "only later
   changes were refusal counters and a derive line-index correction" note
   omits `596baac9c`, which renamed every impl container symbol
   `<Type>::impl` → `<Type>::r#impl` — a name-surface change the M60-C gate
   measured at 1,375 symbols + 35 `contains` targets, not a counter-only edit.
3. **The arm is reproducible but not identical.** Thirteen types are
   byte-identical; `imports` moved 11,822 → 11,813 edges (resolved 506 → 403,
   amb(decl) 550 → 296, unresolved 3,220 → 3,185, extOK 7,546 → 7,929), the
   total 326,101 → 326,092. The mechanism is the container rename re-keying
   project-scoped import claims, not a population change. `extFAIL` stays 0.

The 2026-10-23 numbers are kept in the table above as the declaration's own
record; the 2026-11-19 numbers are the ones a fresh checkout can verify.

### Master-review re-measurement (2026-11-20) — identical, and now with a symbol census

The 2026-11-20 master review re-ran the arm a third time, at HEAD `f9224678a`
with the analyzer at `sha256:a9b988bd…`, and took an **independent symbol census**
over the same 2,532 files through the production path. The census is now a
**committed, re-runnable instrument** — `script/m14/rust-symbol-census.ts`, with
its output at `validation/m14/measurements/rust-symbol-census.json` — not a
scratch script:

```
BB_CORPUS_ROOT=/path/to/corpora bun run script/m14/rust-symbol-census.ts --json out.json
```

It discovers the nine contributing repositories itself and reports
`repositories: 9`, `repositoriesWithTrackedRs: 11` and names the two that carry
tracked `.rs` but contribute no admitted file (`julia`, `pb-reference`), so the
number is never silently larger than the arm's.

| quantity | value |
| --- | ---: |
| admitted files | 2,532 |
| symbols | **40,492** |
| relationships | **326,092** |
| files carrying a parse-error tree | 525 |
| macro-argument reads (0.6 class) | 2,326 |
| refused edges (counted, not silent) | **2,238** (0.686% of edges) |

**Symbols by kind:** function 10,175 (25.1%) · method 8,422 (20.8%) · property
7,892 (19.5%) · enum_member 3,918 (9.7%) · impl 3,256 (8.0%) · struct 2,283 (5.6%) ·
module 2,125 (5.2%) · enum 1,025 (2.5%) · variable 615 (1.5%) · type 606 (1.5%) ·
macro 104 (0.3%) · trait 71 (0.2%).

**Visibility:** private 28,040 (69.2%) · public 11,717 (28.9%) · crate 682 (1.7%) ·
super 53 (0.1%). Rust's default-private rule is doing real work: **69.2%** of symbols
are private, which is the honest shape for a language with no `public` default.

**Refusals, by class** (the honesty contract's "an omission is a decision" column):
`uses:identifier_read` 1,223 · `calls:macro_invocation` 475 ·
`decorates:unnamed_declaration` 265 · `decorates:inner_attribute` 202 ·
`calls:call_expression` 63 · `uses:field_expression` 9 ·
`part_of:include_non_literal` 1.

**The whole-population TABLE 1 is byte-identical to the 2026-11-19 run on every
one of the fourteen types and on the total.** The two `renders` emitter defects
found and fixed in this same review (see "Two defects the master review found in
`renders`") did **not** move it: 0 renders edges before, 0 after, because the
corpus carries no render macro.

### Historical M12 pass (2026-08-28) — 400 tracked `.rs` files

- Corpus target: `validation/m12/corpus-manifest.json` → `cargo@94faf917`
  (clean; 1373 tracked `.rs` files — 261 src + 101 crates + 993 tests of the
  Rust package manager: real language-representative Rust)
- Sample: 400 tracked `.rs` files (deterministic first-400 sorted slice of 649
  files ≥ 1KB, reproducible from `git ls-files`)
- Symbols 11634 / relationships 80199 / wall 11.1 s / **0 crashes / 0 timeouts
  / 79 error files** (19.8%) — down from 84/400 (21%) with the previous
  grammar; all 79 are cargo's `str![[...]]` double-bracket macro delimiter
  syntax — a genuine modern-Rust gap of the newest available grammar (see
  Unsupported). Scan script `script/m12/rust-corpus-errors.ts`
- Grammar swap verified: 5 real files fixed (src/ops/cargo_clean.rs,
  cargo_metadata.rs, src/util/cache_lock.rs, credential lib.rs, rustfix test),
  0 regressions, node-types superset (+32 incl. `try_block`, `gen_block`,
  `never_type`, −8 token/internal types, all analyzer-referenced shapes
  present — 4 dead defensive references absent from both grammars);
  differential unchanged at 1.000/1.000

### Corpus validation at full extent (2026-09-30) — 13,101 real `.rs` files

The record above is the 2026-08-28 M12 pass and is kept as history. The lane is
now validated against **13,101 real `.rs` files across six pinned corpora**:

| corpus | pin | `.rs` files |
|---|---|---|
| rust-lang/rust `src/` | `master` (library + compiler + tools, incl. rust-analyzer and clippy) | 10,505 |
| cargo | `523e530` | 1,372 |
| tokio | `aa18e84` | 807 |
| serde | `6693a89` | 208 |
| ripgrep | `3fce3b5` | 110 |
| hyper | `e60932d` | 99 |

**`tests`, `test`, `benches` and `examples` are included.** They are where
`macro_rules` takes its strangest forms and where a declaration-position bug hides
most easily; an audit that skips them audits a corpus nobody ships, so the skip
list is down to non-source trees only (`.git`, `target`, `node_modules`, `vendor`).

Two findings came out of that scope change, both recorded in the spec:

- **RUST-D21 — a wasm tree must be released explicitly.** Sweeping this corpus
  aborted mid-run: 4,000 files clean, 5,000 aborts in `ts_parser__reduce` →
  `ts_malloc_default`, while **all 7,773 rustc files parse individually**. The
  grammar rejects nothing; web-tree-sitter simply never frees a `Tree` without
  `tree.delete()`, so one retained tree per file exhausts the wasm heap. Because
  these tools print their report at the END, exhaustion produced **no output at
  all** — indistinguishable from an empty corpus. The first fix (recycling the
  parser) was wrong and the growth curve is what proved it: monotonic
  375 → 491 → 936 MB before, flat 311 → 149 → 103 MB after. Production is immune
  by design — `parallel-indexer`'s worker `exit` handler respawns the worker and
  re-routes its batch, and a fresh worker's fresh heap succeeds.
- **RUST-D19 — a trait method signature's parameters declare.** Found only at
  full extent: cargo's `src/compiler/mod.rs:142-143` published `uses` edges for
  `on_stdout_line`/`on_stderr_line` parameters of a bodiless
  `function_signature_item`, because `collectFunctionBindings` collects
  `function_item` only. Two sites in 13,101 files — the whole argument for a
  full-extent gate as its own run rather than a larger sample.

## M14 verification (issue #261, 2026-08-28)

Deep line-by-line review of the analyzer and its differential residuals
against the pinned tree-sitter-rust grammar.

### Differential: ripgrep 1948/1948 (100%), 0 missing, 0 unexplained

Live run on the pinned `ripgrep` corpus (60 sampled files) is now
**0 missing / 0 unexplained** — previously 7 missing / 30 unexplained
(99.6%). The residual investigation found and fixed four analyzer defects
and two oracle defects:

1. **Scoped enum-variant struct literals dropped** (`MatchStrategy::Suffix
   { … }`): the `struct_expression` branch required a plain `type_identifier`
   and silently skipped `scoped_type_identifier` names. The instantiates
   target is now the VARIANT leaf (`Suffix`), matching the oracle's
   lastSegment and the family leaf-target contract.
2. **Turbofish whole-text call targets** (`cap.parse::<u32>()`): the
   `generic_function` branch took `baseNode.text` verbatim, so calls targeted
   `cap.parse` / the whole chain text instead of the callee leaf (`parse`).
3. **Parenthesized-closure callees fabricated** (`(self.0)(…)`): the else
   branch emitted `(self.0)` as a calls target; non-identifier callees are
   now skipped (no static name exists).
4. **`union_item` emitted NO symbol**: the grammar's union declaration node
   (`pub union Pixel { … }`) is `union_item`, not `struct_item`, and was
   unhandled. Unions now emit a struct symbol with fields.
5. **Trait associated types invisible**: trait-body `type Item;` parses as
   `associated_type` (only impl-level `type_item` was handled); both now emit
   Type symbols with correct ownership.
6. **Oracle dead branch**: the constructor-instantiation truth branch in
   `deriveRustEdges` was an `else if` after the first `call_expression`
   branch, so it NEVER ran — the oracle never derived `Foo::new()`
   instantiates. Enabled with an in-file declared-type filter mirroring the
   analyzer's deferred-resolution contract (impl types stored as full text,
   so `io::Error::new()` does not resolve to a local `Error`).
7. **Oracle leafOf didn't unwrap `generic_function`**: turbofish calls
   (`crossbeam_channel::bounded::<DirEntry>`) produced no call truth.

### Second deep pass (wave 3, same session)

Re-reading the sections the first pass didn't cover surfaced two more real
defects:

8. **Broken use-list import extraction**: `use std::io::{Read, Write as W}`
   produced `module="std::io::{Read, Write as W}"` with garbage items —
   violating the family contract (module = path prefix, items = individual
   names). `handleUseDeclaration` now separates the path prefix from the
   item names (alias-aware: `{a as b}` binds `b`), matching the JS family
   contract; `use std::io::*` wildcards emit `items:["*"]` (probe-confirmed
   `std::io` → `[Read, W]`, `crate::foo` → `[foo, Bar, B]`, `super::util`
   → `[*]`).
9. **Awaited-call DUPLICATE edge**: the `await_expression` branch pushed a
   raw calls edge with the FULL function text as target, and the DFS then
   visited the inner `call_expression` too — so `do_connect(host,port)
   .await` produced TWO calls edges (one full-text, one leaf-qualified).
   The oracle derives one edge per call site, so the duplicate was a
   fabrication that only appeared on awaited code (ripgrep corpus has
   none). The await branch now records the inner node and the canonical
   call/macro handler attaches `rustSpecific + isAwait` to its SINGLE edge.

Both fixes are pinned: `rust/await-single-edge` (exactly one calls edge
per awaited site, isAwait metadata, leaf target + qualified) and
`rust/use-list-imports` (module/items contract: `std::io` → `[Read, W]`,
alias-aware `Write as W` → W, wildcards → `[*]`, `extern crate` with
externalCrate metadata — the differential oracle derives no import
truth, so the fixture is the SOLE regression guard for the import fix).
Seven rust mutants guard the fixes (incl. `rust/duplicate-awaited-call-edge`
and `rust/raw-use-list-import`), all caught (suite 122/122; 8 rust
fixtures). The floor `ripgrep:rust {missing:0, unexplained:0}` is
enforced in `validation/m14/differential-baseline.json`.

### Completeness contract (#419) — 163 unique named types, A–H 8/8

`script/m14/spec/rust-completeness.json` classifies the served grammar's
**163 unique named types** plus the universal `ERROR`/`MISSING` pair = 165
accounted rows: **45 handled_verified, 120 internal_silent, 0 gaps**, and a
**61-entry design-decision register: 35 RULED, 25 FIXED, 1 CORRECTED** (0 pending, 0 mixed) —
e.g. RUST-D1 trait-hierarchy semantics, RUST-D2 opaque `macro_rules!` bodies,
RUST-D3 grammar-scoped scope.

**UPDATED 2026-11-27**: `type_parameter` and `trait_bounds` moved from internal_silent to
handled_verified (the bound site, RUST-D33), and three decisions were added — `RUST-D31` (the `use`
scope contract the code and this page had been citing since 2026-10-23 while the register stopped at
`RUST-D30`), `RUST-D32` (the three resolution-claim classes) and `RUST-D33` (the two added sites).
**UPDATED 2026-11-28**: `RUST-D34`…`RUST-D39` (the late-2026-11-27 pass) and `RUST-D40`…`RUST-D44`
(the final pass, five statements that were published INVERTED) bring the register to 57 entries. The
register's IDs are `RUST-D1`…`RUST-D48` plus 13 legacy short IDs (`R1`, `R8`, `D2`, `D3`, `D6`,
`R9`–`R16`). Every citation of a decision ID in this page, in `real-rust-analyzer.ts` and in
`RUST-STATE.md` is now checked against the register by `script/m14/rust-decision-citations.ts`, which
is what the phantom id below needed all along.

**CORRECTED 2026-11-19**: this paragraph used to
read "RUST-D1…RUST-D43: 33 RULED, 8 FIXED, 2 mixed/superseded". Three things
were wrong with that. (1) There is no `RUST-D31`…`RUST-D43` in the register as it
stood, so "RUST-D1…RUST-D43" named a range the file did not contain and
`RUST-D43` was a phantom citation. (2) The true split was **34/9**, not 33/8/2.
(3) "mixed/superseded" is not a status the
register uses: the two superseded entries carry their own status string
(`RULED (SUPERSEDED BY RUST-D30)`), so they are counted under RULED, not in a
third bucket. The spec's `coverage`
block lists the **14 implemented relationship types**, with `renders` declared
implemented-and-corpus-unexercised (never an exclusion) and a `resolutionClaims`
note for RUST-D32. Registered in
`completeness-inventory.ts` with requiredKinds (uses/references/exports/
contains/calls/extends/implements/instantiates), payload pins
(complexity + qualified_calls via `rust/payload-parity`), and the
`ripgrep:rust` floor. **Grammar audit at HEAD 2026-11-27: PASS refs=91,
unknown=0, unknownFields=0** (`npx tsx script/m14/audit-analyzer-grammar.ts
--lang rust`); the register records rust at 0 dead literals (the audit caught
one on this pass — `optional_type_parameter`, a name this grammar does not
declare, removed before commit). (The former
"185 types / 42 / 121 / 3 RULED / 329 node types / 63 referenced" numbers were
stale-era counts from before the vocabulary grew; corrected here.)

## Ontology measurements — INCOMING_RUST census (2026-10-04)

> **SUPERSEDED IN FOUR PLACES (corrected 2026-11-03).** The ONE canonical claim
> table for this analyzer is `## Relationship ontology` above; this section is the
> 2026-10-04 nine-type census (ripgrep@3fce3b5), kept as measured history. What
> changed after it: (1) `imports` and `exports` now emit RELATIONSHIP edges as
> well as their payload channels — the "0 relationship edges"/"dormant" cells
> below are annotated; (2) `contains` and `overrides` differential truth IS now
> pushed (the §2(3) "compared with no truth" harness gap is closed); (3) the
> census-era claim "no edge below 0.7, no reasonCode" is contradicted by the
> current analyzer (0.6 macro-argument reads, 0.85 cross-file overrides) and is
> corrected in §2(6); (4) the four extended labels
> (`decorates`/`renders`/`mixes_in`/`part_of`) were implemented on 2026-10-23
> and are not part of this nine-type census. Every other number here is the
> census's own measurement and is kept.

Lane: `analyzer/INCOMING_RUST2`. Corpus: `ripgrep@3fce3b5` — 110 tracked `.rs`,
110 parsed, 0 parse errors, 5,150 symbols, 27,963 relationships, via
`ASTEngine.parseFile` (the production entry: detectLanguage → getParser → parse →
getAnalyzer → analyze).

### 1. Every type, with a verdict and the number behind it

| type | verdict | count | files | where it comes from |
| --- | --- | --- | --- | --- |
| calls | EMITTED | 17,083 | 96 | `call_expression` + `macro_invocation`, callee leaf |
| uses | EMITTED | 3,207 | 86 | `field_identifier` reads (0.9) + bare value reads (1.0) |
| contains | EMITTED | 3,809 | 70 | post-loop over `ownerName`/`scope` |
| references | EMITTED | 2,928 | 84 | declared types (params, returns, fields, aliases, consts) + where-bounds |
| instantiates | EMITTED | 661 | 56 | struct literals 288, `path_new` 325, `bare_tuple_shape` 48 |
| implements | EMITTED | 252 | 44 | `impl Trait for Type`, trait leaf |
| overrides | EMITTED (new) | 16 | 3 | a trait method an impl block supplies |
| extends | EMITTED | 7 | 3 | trait bounds, incl. higher-ranked |
| imports | EMITTED **as a channel** at this census → **relationship edges also emitted since 2026-10-23** | 449 rows / 404 `use` declarations | — | `imports[]` → `brain_import` AND `RelationshipType.Imports` rows (`use_declaration` → written module path, 1.0, `evidenceClass: import_based`, with `importProjectFile`/`languageNamespace` claims); current whole-population count 11,822 edges — see the canonical table above |
| exports | EMITTED **as a channel** at this census → **edges also emitted since 2026-10-23** | 150 rows / 105 `pub` items | **0** | `exports[]`; relationship edges now published for every file-scope `pub` item / `pub use` re-export / `#[macro_export]` (`publishExport`, 1.0, `structural`) in addition to the web-route attribute edge; current whole-population count 6,185 edges |

Nothing is RULED for rust at this census, and STILL NOTHING IS EXCLUDED at HEAD:
the completeness spec's `excluded` list is empty and all fourteen types are
implemented (`renders` as implemented-and-corpus-unexercised, which is a count,
never an exclusion). The two types with no edge at this census were not ruled:
`imports` and `exports` are the two channels the store reads directly
(`brain_import`, `brain_file`/`brain_symbol` visibility), and their relationship
projection is a family choice, not a language fact. A ruling needs a measurement
of the CONSTRUCT, and the construct is plentiful in both cases (404 `use`
declarations, 105 `pub` items) — the 2026-10-23 lane paid that measurement and
now emits both edges.

### 2. The six questions, per already-emitted type

Every number below is from the lane's own census
(`script/lanes/incoming-rust/ontology-census.ts --json …`), which runs the
production path over the whole corpus and tallies per type: edges, files,
endpoint resolution, confidence distribution, `evidenceClass`, and the R7
placeholder scan.

**(1) Exists** — all nine constructible types are constructed in the source.

**(2) Fires** — see the table above; at this census every one of the nine
produced edges on ripgrep except `exports`, whose single relationship site then
needed a web framework (since 2026-10-23 the `pub`-item export edge fires
without one, and ripgrep's 105 `pub` items would produce it).

**(3) Oracle agrees** — measured on the F5 differential's own 60-file ripgrep draw
(`bun script/m14/differential.ts --repo ripgrep --lang rust`, rotated sample, so
the pinned baseline counts are not comparable to it):

| label | truth | comparable | MISSING | verdict |
| --- | --- | --- | --- | --- |
| calls | 1,606 | 1,605 | 1 | agrees |
| uses | 435 | 435 | 0 | agrees |
| references | 431 | 431 | 0 | agrees |
| extends | 7 | 7 | 0 | agrees |
| implements | 75 | 49 | — | 26 truth rows the analyzer does not emit |
| instantiates | 105 | 87 | 1 | agrees, after this lane's fix (was 13) |
| **contains** | **0** | **1,127** | — | **COMPARED WITH NO TRUTH** |
| **overrides** | **0** | **37** | — | **COMPARED WITH NO TRUTH** |

Two disclosures the harness itself demands:

- The oracle is a second walker over the SAME wasm grammar, so a shared grammar
  bug is invisible to it. Nothing here claims more than the harness supports:
  the rule behind an agreeing label is evidenced by the fixtures and the mutants,
  not by the oracle.
- **CLOSED 2026-11-03: both derivations are now pushed.** At this census
  `contains` was allowlisted while `deriveRustContainsTruth` was imported and
  never called (1,127 correct edges reported as fabrications, run exits 6), and
  `overrides` had no derivation wired. The current `differential.ts` rust arm
  (`if (lang === "rust")`) pushes `deriveRustContainsTruth` and
  `deriveRustOverridesTruth`, so those two rows no longer mean "compared with no
  truth"; the numbers remain this census's own harness state.

**(4) Labelled** — no mislabelling found. `instantiates` names the constructed
TYPE (never the constructor function), `calls` names the callee, `implements`
the type-level relation, `overrides` the method-level one, and the pair
`calls new` + `instantiates MemoryStorage` is preserved on both sides of the
comparison. `references` carries `evidenceClass: import_based`, which is the
family's own convention for that label (objc, julia, dart and zig all map
`references` to it), not a rust-local choice.

**(5) Resolved** — measured per endpoint, and the honest answer is three-way,
because an analyzer reads ONE file:

| type | target declared in this file | declared elsewhere in the corpus | declared nowhere |
| --- | --- | --- | --- |
| contains | 3,800 | 9 | 0 |
| instantiates | 646 | 15 | 0 |
| overrides | 0 (qualified label — see below) | 16 | 0 |
| uses | 3,034 | 113 | 60 |
| calls | 6,377 | 6,331 | 4,375 |
| references | 1,795 | 1,133 | 0 |
| implements | 154 | 98 | 0 |
| extends | 3 | 4 | 0 |

Two things that census column cannot say on its own, so they are said here:

- `overrides` endpoints are `Owner.member`, the qualified label csharp, java, go,
  scala and objc use, because a bare method name cannot be both endpoints of an
  override edge. The census resolves that form owner-aware: all 16 name a real
  `method` symbol owned by the named type.
- A target "declared nowhere in the corpus" is not a fabrication — it is a fact
  about a name declared in **another crate** (`to_string`, `unwrap`, `Vec`,
  `Display`, `Send`). Publishing the name is the honest record; inventing a
  symbol for it would not be.

**(6) Confident (CORRECTED 2026-11-03).** At this census no edge was below 0.7
and none carried a `reasonCode`; that is no longer true and the analyzer says so.
The current sub-0.7 class is the bare identifier read inside an UNEXPANDED macro
argument: **0.6** with `reasonCode: "unexpanded-macro-argument"` and
`metadata.macroArgument` (the analyzer's own comment records 36 of 29,660
ripgrep edges when introduced — a macro argument is not an expression the file
evaluates). `overrides` also pairs a cross-file trait method at **0.85** with
`reasonCode: "cross-file-trait-signature"`. The census-era distribution is kept
as the 2026-10-04 record: `calls` 1.0 (17,083), `contains` 1.0, `implements` 1.0,
`extends` 1.0, `overrides` 1.0, `uses` 1.0 (1,497 identifier reads) + 0.9 (1,710
field reads), `references` 0.9 (2,928), `instantiates` 0.8 (661).

**(7) R7 — placeholders and empties** — 0 empty targets and 0 empty sources in
all 27,963 edges. The R7 scan also flags literal placeholder strings
(`unknown`, `anonymous`, `n/a`, …) and reports 60 `calls`/`uses` targets and 9
`contains` sources among them — all of them **real Rust identifiers** the scan
happens to match (`Error`, `Self`-adjacent spellings, a field literally named
`var`), not placeholder literals. One declared synthetic name exists and is
declared rather than inferred: `RUST_UNNAMED_IMPL = "anonymous_impl"` for an impl
whose implemented type has no nominal name, with the source spelling kept in
`metadata.implementedType`.

### 3. INCOMING vs OUTGOING — the lane's charter, as a number

Every edge this analyzer emits is **outgoing from the file that was read**; that
is structural, not a choice. The question worth measuring is what the STORE can
do with that, and the answer is a property of the endpoints rather than of
direction:

`brain_relationship` stores one row per edge with `source_symbol_id` and
`target_symbol_id`, and `graph-engine.ts` traverses both directions off that one
row (the callers arm joins `brain_symbol` on `r.source_symbol_id` and cascades on
`r.target_symbol_id`; the callees arm swaps the two). So no separate incoming
subsystem is needed — **but an edge whose target resolved to no symbol has no far
end at all**, and such a row is an outgoing fact forever. Measured against the
project-wide name inventory (what the store's resolver can bind):

| type | edges | target name declared in the project |
| --- | --- | --- |
| contains / instantiates / overrides | 4,486 | 100.0% |
| uses | 3,207 | 98.1% |
| calls | 17,083 | 74.4% |
| implements | 252 | 71.8% |
| references | 2,928 | 71.1% |
| extends | 7 | 28.6% |
| **all** | **27,963** | **80.8%** (5,358 edges have no far end) |

The three 100% rows are the result of this lane's rules rather than luck, and
the low rows are the language talking: an auto trait (`trait Flag: Send`) and a
declared type (`-> Vec<i32>`) name things outside the project by definition.

The **store-level** count (`target_symbol_id IS NULL` per type) could not be
taken, and the instrument built to take it refuses to print a zero over a
non-empty corpus: `script/lanes/incoming-rust/direction.ts` indexes ripgrep
through `indexProjectParallel` and exits 6 because 110 files parse and 110
succeed while 0 symbols reach `brain_symbol`. The cause is in a file this lane
does not own — `insertSymbol` at `src/ast/parallel-indexer.ts:2154` carries TWO
`VALUES` clauses in one statement, which SQLite refuses to prepare
(`near "VALUES": syntax error`, proven by preparing the statement in isolation).
Every symbol and relationship insert fails for every language. Details and the
one-line fix are in the lane report.

### 4. What was added, and the before/after on the differential

| change | before | after |
| --- | --- | --- |
| bare tuple-shape construction (`instantiates`) | RUST-D30 banned every bare callee | 46 decidable sites publishable; `instantiates` 613 → 661 |
| `overrides` | not emitted (ruled without a measurement) | 48 construct sites measured; 16 published, 32 held silent as generic-parameter impls |
| fixture count (rust) | 23 | 25 |
| lane mutants | none | 10, all caught |
| F5 draw: MISSING | 13 | 1 |
| F5 draw: coverage | 99.5% | 100% (2,658 / 2,659) |
| F5 draw: unexplained | 112 (all `contains`) | 1,164 (`contains` 1,127 + `overrides` 37) — both harness gaps, §2 |

The two counts that GROW are current at HEAD 2026-11-03: the rust fixture suite is
**34 fixtures** in `validation/m14/fixtures/rust/` (34 pass / 0 fail,
`bun script/m14/run-fixtures.ts --lang rust`), not 25; and
`script/m14/mutate-analyzer.ts` registers **45** rust mutants, not 10.

**UPDATED 2026-11-20 (master review): 35 fixtures, 47 mutants.** The suite gained
`rust/renders-component-order` and the registry gained two mutants, one per defect
the review found in the `renders` emitter (§"Two defects the master review found").
`bun script/m14/run-fixtures.ts --lang rust` → 35 pass / 0 fail;
`npx tsx script/m14/mutate-analyzer.ts --lang rust` → all 47 caught.

The 1 remaining MISSING row is an **oracle** defect, not an analyzer one: an
impl-level `type Err = Error;` puts `Err` into the oracle's in-file declared-type
set, after which every bare `Err(...)` — the prelude's `Result::Err` — derives a
phantom `instantiates -> Err` (3 files on ripgrep:
`crates/globset/src/glob.rs`, `crates/printer/src/color.rs`,
`crates/printer/src/hyperlink/mod.rs`). The analyzer's answer, silence, is the
correct one, and `script/lanes/incoming-rust/construct-probe.ts` counts the class
so the ruling is falsifiable.

### 5. Declared limitations

- **Macro expansion.** `macro_rules!` bodies are templates, not code: no
  relationship is derived from one. A macro that expands to a call therefore
  contributes a `calls` edge to the macro's own name and nothing else. Measured
  population: `println!`-class invocations are the 4th-largest `calls` target
  group.
- **Trait impls of a trait declared in another module** (37 of ripgrep's 85) and
  **trait impls for a reference-to-generic-parameter** (32 of the 48 in-file
  ones) publish nothing. Both are absences on purpose, and both are counted.
- **Cross-file resolution.** Per-file by design; the store's project-wide name
  resolution is the other half, and 19.2% of the lane's edges have no far end in
  it (§3).
- **No signature matching** in `overrides`: a method is paired with a
  same-named method of the implemented trait without comparing parameter lists.
  A file that does not compile is already reported through `metadata.errors`, and
  the edge is the method-level relation either way.
- **The `inFile` kind filter's drop half is not falsifiable by a valid-Rust
  fixture** (`struct Unit;` followed by `Unit()` does not compile), so the mutant
  battery says so in its header rather than claiming a kill for it.
- **The performance delta cannot be scored on a loaded box.** Load average was
  15.8–28.7 on 8 cores during the measurement; the mean per-file cost moved
  between +25 ms and +54 ms depending only on which arm ran first, while the
  median moved +2 ms. Reported, not re-baselined.

### 6. Lane instruments (all under `script/lanes/incoming-rust/`, no regex in any of them)

| script | what it answers |
| --- | --- |
| `ontology-census.ts` | per-type counts, files, endpoint resolution, confidence, evidenceClass, R7 scan, project-wide reach |
| `construct-probe.ts` | construct measurements that rule or GAP a type: bare tuple constructors, trait method impls, `use` declarations, `pub` items |
| `oracle-probe.ts` | per-file, per-oracle truth vs analyzer output — which of the two walkers produced a row |
| `oracle/overrides.ts` | the `overrides` derivation for the F5 differential, plus a self-check that compares it with the analyzer over the corpus |
| `mutants.ts` | 10 source-level mutants, each run against the fixture suite with the analyzer restored byte-identical afterwards |
| `perf.ts` | payload/latency: two arms in separate processes, per-file minimum over N passes, arm order switchable |
| `derivation.ts` | this lane's DERIVATION debt, read with `rel-type-coverage-gate.ts`'s own `runGate()` without writing its artifact (the gate lives at `script/m60/rel-type-coverage-gate.ts` — **corrected 2026-11-20**, this line said `script/m14/`) |
| `direction.ts` | the store-level INCOMING/OUTGOING arm counts (currently blocked — §3) |

## Two defects the master review found in `renders` (2026-11-20)

The 2026-11-20 master review tested the `renders` emitter against a **real leptos-shaped component**
rather than only the lane's synthetic fixture. The fixture passed; the real shape produced **no
`renders` row at all**. Two independent defects, both in
`src/ast/real-rust-analyzer.ts`, both now fixed and pinned.

**DEFECT 1 — the bare-HTML test lowercased the tag.** The guard read
`BARE_HTML.has(tag.toLowerCase())`. That refused every component whose PascalCase name lowercases to
an HTML tag: `Button`, `Form`, `Label`, `Header`, `Main`, `Section`, `Nav`, `Select`, `Option`,
`Template`, `Canvas`, `Table`, `Path`, `Input`, `Footer`, `Article`, `Aside`. The guard's real
impostor class is **lowercase in every UI framework's grammar** (`<div>`, `<span>`, `<my-element>`),
because that is how HTML spells; Rust components are PascalCase by convention and snake_case at
worst. The test now reads the **written spelling**, so `div` is still refused and `Button` is not.
Measured before the fix: `view! { <Button/> }` with `struct Button;` in the same file → 0 renders
edges. After: 1.

**DEFECT 2 — the component test ran during the walk.** "Does this file declare the tag?" was asked at
the render site, so a component declared **below** its use was not yet in `ctx.symbols`. Measured
before the fix: `fn App() { view!{ <Button/> } }` followed by `struct Button;` → 0 renders edges,
while `struct Button;` followed by `fn App() { ... }` → 1. **Same program, different output
depending on where the author put the declaration.** The test is now **deferred** until the symbol
table is complete — the same shape `pendingInstantiations` already uses for constructor targets —
carrying the candidate's source, target, macro name and 1-based line.

**What the fix does NOT change.** The whole-population re-measurement after both fixes is
**byte-identical**: 2,532 files, **326,092 edges**, **0 renders edges**, 0 render files. The corpus
carries no render macro (see `renders` above), so this is a correctness fix to an emission the corpus
cannot reach, not a population change. Both are pinned: `rust/renders-component-order` declares
`Button` after its use and `Form` before it, so it fails if either half regresses; the impostor
must-nots stay pinned (`<div/>` refused, `<Other/>` refused).

**Two mutants, one per defect**, are registered in `script/m14/mutate-analyzer.ts`:
`rust/renders-lowercase-html-collision` and `rust/renders-order-dependent`. Both are caught by
`rust/renders-component-order`; the battery is **47 mutants, all caught**.

---

## The import file claim — the arbiter's `importProjectFile` (M14 residual, 2026-10-17)

An `imports` edge names a MODULE, and a Rust module is defined by exactly one file. For the
internal module paths the analyzer can locate from the importing file alone, the edge now carries
the arbiter's FILE claim (`metadata.importProjectFile`) — the shared claim kind
`script/m14/incoming-rule.ts` verifies against the project's own UNSAMPLED admitted file list
(`FILE_CLAIM_KEY`, `verifyFileClaim`). It is a statement about a FILE, never about a declaration:
it cannot refute a name the project declares, which is the trap a bare-name externality marker
falls into (`clone`, `new`, `default` are declared all over, and `extFAIL` must stay 0).

**The rule** (`rustModuleFileCandidates` / `confirmModuleFile` in `src/ast/real-rust-analyzer.ts`):

| written path | candidate file(s) |
| --- | --- |
| `crate::a::b` | `<crate source root>/a/b.rs` · `<crate source root>/a/b/mod.rs` |
| `self::a` (file scope) | `<dir of this file>/a.rs` · `<dir of this file>/a/mod.rs` |
| `super::a` (file scope) | `<parent module dir>/a.rs` · `<parent module dir>/a/mod.rs` |
| `member::a::b` (workspace member) | `<member lib dir>/a/b.rs` · `<member lib dir>/a/b/mod.rs`; `member` alone → the member's `lib.rs` |
| `crate` (root group) · `crate::Item` (root item) | `<crate source root>/lib.rs` or `main.rs` — refused when BOTH are there (`lib`+`bin` in one dir: the edge does not say which crate the file belongs to) |
| `super` (bare word, a group of the parent's items) | the PARENT MODULE's own file: `x.rs`/`x/mod.rs` at the parent's directory |
| `std::a::b` / `core::a::b` / `alloc::a::b` | **not a file claim** — the `languageNamespace` claim with the root (`std`/`core`/`alloc`) as its declared list; verified by the arbiter's list matcher, never by the project's declaration table |

The crate source root is the nearest ancestor directory holding `lib.rs`/`main.rs`; a Cargo target
directory (`src/bin`, `tests`, `examples`, `benches`) is a crate root of its own. The workspace
member rule reads the manifest of the WORKSPACE THE IMPORTING FILE BELONGS TO (nearest ancestor
`[workspace]` manifest, else the file's own crate): members from its `members` list (globs
expanded), package name `-`→`_`, library root from `[lib] path` or `src/lib.rs`. **Membership, not
"any manifest under the project", is load-bearing:** a plain walk of every `Cargo.toml` under cargo
found a TEST-FIXTURE crate named `serde`
(`tests/testsuite/cargo_remove/gc_keep_used_patch/out/serde/src/lib.rs`) and would have claimed it
for 11 real `use serde::…` edges — a false statement the admitted-file check cannot catch, because
the fixture file really is admitted. The membership rule refuses it, and the census artifact shows
zero `serde` claims.

**Refused, with the count each refusal costs on the cap-400 sample:** one-segment paths that are not
workspace members (`serde`, `axum`, `tokio` — 381 unresolved), `std::` paths (233), `self::`/`super::`
inside an inline `mod` (the edge does not carry the mod path — 7), two-segment `crate::Foo` (the
dependency is the crate root, not a file named `Foo.rs`), a workspace member with a same-named local
module in the importing crate, and any candidate whose file the filesystem does not confirm (155).
A claim is written ONLY where `statSync` confirms the file (admitted extension, a file, under the
population's 1 MB cap), which is why the arbiter has never refuted one: `extFAIL 0`.

**Measured, `bun run script/m14/incoming-gate.ts rust rs 400`** (same population, three readings):

| axis | baseline | after internal paths | after workspace members | after crate-root/super | after system-crate namespace |
| --- | --- | --- | --- | --- | --- |
| `imports` unresolved | 1,660 | 1,284 | 863 | 799 | **565** |
| `imports` extOK / extFAIL | 0 / 0 | 376 / 0 | 797 / 0 | 861 / 0 | **1,095 / 0** |
| TOTAL unresolved | 23,637 | 23,261 | 22,840 | 22,776 | **22,542** |
| TOTAL extOK / extFAIL | 0 / 0 | 376 / 0 | 797 / 0 | 861 / 0 | **1,095 / 0** |
| TOTAL resolved / ambiguous | 9,419 / 9,874 | 9,419 / 9,874 | 9,419 / 9,874 | 9,419 / 9,874 | **9,419 / 9,874** |
| `arbitraryTwin` (binding intent) | 13,191 | 13,191 | 13,191 | 13,191 | **13,191** |

**The system-crate namespace claim.** A path rooted at `std`, `core` or `alloc` names a module that
ships with every toolchain and in NO project's source tree, so its honest terminal state is the
arbiter's `languageNamespace` claim: the analyzer declares the root (`["std"]`) and the arbiter
checks the target against THAT LIST, never against the project's declaration table — so a project
that ships a same-named symbol cannot refute it, and a target outside the list is refused rather
than sheltered. The emission (`rustSystemNamespaceOf`) fires only when the file claim did NOT (a
system path names no project file) and refuses a single-segment `std` (a legal project module name).
The matcher (`namespaceMatchOf`, maintainer-owned) now splits `::` as well as `.`; before that change Rust
paths collapsed to one dotted segment and the claim was structurally unreachable. **Pre-registered
falsifier: any `extFAIL` on the rows this reaches refutes the emission rule.** Measured: 234 claims
(`std` 233 · `core` 1), **234 verified · 0 refuted**; imports unresolved 799 → **565**.

**The instrument and its control:** `validation/m14/fixtures/rust/import-claim-census.mts` reruns
the real analyzer over the gate's stride sample, verifies EVERY emitted claim against the gate's
admitted-file rule (git ls-files · `.rs` · ≤ 1 MB) for file claims and against the arbiter's own
segment matcher for namespace claims, and exits non-zero if zero claims verify or any claim is
refused; its row-by-row artifact is `import-claim-rows.json` (869 file-claim rows, 861 of them on
unresolved edges; 234 namespace rows). Result: all verified, **0 refused**, deterministic.

**What this claim is not.** It resolves the import's FILE, not a symbol declaration — the honest
terminal state for an import whose declaring file is outside the run's population. The 799 imports
still unresolved are: **342 one-segment** (311 external crate names — `serde`, `anyhow`, … — and 31
bare `crate`/`super`/`self` words), **233 `std::` paths**, **101 `crate::` paths whose module file
did not exist in the sample** (inline modules, `#[path]`, or a tracked-but-absent corpus file), **34
`super::x` whose leaf is an ITEM rather than a module**, and **89 external-crate-rooted paths**
(`axum::` 16, `cargo::` 10, `cargo_util_terminal::` 5, …) whose crate is not a workspace member. A `::`-aware namespace claim for `std`/`core`/`alloc` is a proposal
(`validation/m14/proposals/`), not an emission: Rust call edges carry the bare leaf as their TARGET,
so a namespace claim can only reach PATH-shaped targets, and the shared matcher is dot-segment-based.

## Evidence pointers

- **2026-11-27 final-review artifacts** (every one of them re-runnable, and each names its population):
  - whole-population arm — `validation/m14/measurements/rust-arm-final-2026-11-27.log`
    (2,532 files, 328,362 edges, closure exact, `extFAIL`/`bindFAIL`/`ext?`/`bind?` all 0)
  - claim census — `validation/m14/measurements/rust-claim-census-2026-11-27.txt`, from
    `validation/m14/fixtures/rust/claim-census.mts`: the real analyzer over a synthetic project, every
    emitted `importedName`/`packageScope`/prelude/builtin claim re-checked by the ARBITER'S OWN
    verifiers against a manifest read by the served TOML grammar; C1–C4 controls included
  - site oracle agreement — `validation/m14/measurements/rust-module-bounds-verify-2026-11-27.txt`,
    from `script/m14/rust-module-and-bounds-verify.ts`: 2,532 files, 1,885 module rows + 797 bound
    rows, analyzer and independent oracle agree row for row
  - manifest reader proof — `validation/m14/measurements/rust-manifest-ast-verify-2026-11-27.txt`:
    **746** tracked `Cargo.toml` read by the analyzer's TOML reader AND the served
    `wasm/tree-sitter-toml.wasm`, 0 disagreements, now comparing the DEPENDENCY KEYS the
    `packageScope` claim is verified against (this verifier used to scan `.corpus/` and compare **14**
    manifests while this page cited 746 — fixed)
  - M12 differential — `validation/m12/results/rust-differential.json` (119 facts, precision 1.000 /
    recall 1.000) and the re-grounded `validation/m12/ground-truth/rust.json`
  - decision citations — `npx tsx script/m14/rust-decision-citations.ts`: every `RUST-D<n>` cited in the
    analyzer, this page and `RUST-STATE.md` resolved against the spec's register (45 citations, 22 ids,
    **0 phantom**; 15 phantoms + exit 1 against the pre-pass register, so the check can fail)
- Fixtures: `validation/m14/fixtures/rust/` (M14, **45 fixtures** incl. `resolution-claims`,
  `std-path-claim`, `written-receiver-type`, `turbofish-callee-is-a-call` and the review-regression pair) and `validation/m12/fixtures/rust/` (M12)
- M14 import-claim evidence: `validation/m14/fixtures/rust/import-claim-rows.json` and the
  census instrument `validation/m14/fixtures/rust/import-claim-census.mts`. **CORRECTED
  2026-11-20**: this list also named `import-claim-census-after6.txt`, `gate-400-before.txt`,
  `gate-400-after.txt`, `gate-400-after2.txt`, `gate-400-after3.txt`, `gate-400-after4.txt` and
  `gate-whole-after.txt`. **None of those seven files is in the tree at HEAD** — the readings
  they held were the iteration-by-iteration cap-400 import measurements, and the numbers they
  recorded are preserved in the §"import file claim" tables above. Only `import-claim-rows.json`
  (869 file-claim rows) and the census instrument survive, so those are what this line cites.
- M14 differential evidence: `validation/m14/results/M14.0.F5.json`
- M14 completeness evidence: `validation/m14/results/M14.0.SPEC.json`
- M14 mutation evidence: `validation/m14/results/M14.0.F4.json`
- Fixtures baseline: `validation/m14/fixture-baseline.json`
- Ground truth: `validation/m12/ground-truth/rust.json`
- Differential: `validation/m12/results/rust-differential.json`
- Complexity: `validation/m12/results/rust-complexity.json`
- Corpus scan: `script/m12/rust-corpus-errors.ts`
- Grammar compare: `script/m12/rust-wasm-compare.ts` / `script/m12/rust-node-types-compare.ts`
- Regex census: `validation/m12/results/regex-census.json` (0 for this analyzer)
- Current whole-population arm (2026-10-23): `validation/m14/measurements/rust-gate-whole-2026-10-23.txt`
  — **ABSENT AT HEAD 2026-11-19**: the file the declaration's `armLog` names was never committed, and
  the commit it was measured at (`d52c665be`) is not an object in this repository
  (`git cat-file -t d52c665be` → `fatal: Not a valid object name`). The corrected, re-measured arm is
  `validation/m14/measurements/rust-arm-final-2026-11-19.log` (2,532/2,532 parsed, 9 repos, 326,092
  edges) and its prose form is `validation/m14/verification/RUST-STATE.md` §2. The per-type closure is
  unchanged on every type but `imports` (11,822 → 11,813 edges; the `r#impl` rename moved 9 import
  claims between buckets; `extOK` 7,546 → 7,929, `extFAIL` 0 on both arms).
- Extended-types construct census: `validation/m14/measurements/rust-extended-census.json`
  — **ABSENT AT HEAD 2026-11-19** (same loss). Its construct counts are re-stated from the census
  instrument's own counters in `RUST-STATE.md` §3 and the renders census is reproduced by
  `grep` over the 9 repositories: 0 render-macro invocations, 0 UI-framework manifests.
- Whole-population declaration, per-type closure + cause rulings: `validation/m14/instruments/rust/incoming-declaration.json`
- Completeness spec: `script/m14/spec/rust-completeness.json`
- Lane state ledger (owner-facing): `validation/m14/verification/RUST-STATE.md` — the page the
  analyzer's own header cited (`RUST-STATE.md` / `RUST-FIX.md`) without either file existing. That
  citation is now satisfiable; `RUST-FIX.md` is folded into `RUST-STATE.md` §6 (known residual).
- Differential replay 2026-11-27 (supersedes the 2026-11-19 log):
  `validation/m14/measurements/rust-differential-2026-11-27.log` — **five rotations**, every one of
  them ripgrep and cargo at **100% covered, 0 missing, 0 unexplained** (tree-truth 6,585–6,892 /
  2,268–4,568, analyzer-edges 4,643–4,849 / 1,924–3,635), `heuristic=0`, and the pinned
  `ripgrep:rust` floor hash `3726f83d65a6e09a` reproducing. The 2026-11-19 arm
  (`rust-differential-final-2026-11-19.log`, ripgrep 6,690 / cargo 3,885, 0 missing, 0 unexplained)
  was green on ONE rotation; the sweep is what found the three TRUTH-side defects listed in
  `RUST-STATE.md` §4 (a permissive oracle reads green, and only a rotated sample makes it visible).
- Served-grammar inventory: `validation/m14/measurements/rust-grammar-nodes.json`
  (355 ids / 185 named, re-derived 2026-11-20 with
  `npx tsx script/m14/grammar-node-inventory.ts --lang rust`; the tool records
  `servedDigest: null`, so the binding is the digest in §Language plus `sha256sum`).
  **The former citation `validation/m14/verification/GRAMMAR-BINDINGS-2026-10-21.md` is
  ABSENT at HEAD 2026-11-20 and is corrected here** — the same dangling reference stands in
  `docs/analyzers/vba.md` and `src/ast/real-dart-analyzer.ts`, a fleet-wide loss.
- Grammar audit register: `validation/m14/grammar-audit-baseline.json` (rust: 0 dead literals)
- Docs: this file

## Issue

Closes M12.18 (GitHub issue #157).


## Namespace claims (`std::` / `core::` / `alloc::` imports) — iteration 4

Import rows whose written path is rooted at a Rust SYSTEM crate carry `metadata.languageNamespace`
(`NAMESPACE_CLAIM_KEY`, `languageNamespace`). The authority is the analyzer's own three-literal root
list (`RUST_SYSTEM_NAMESPACES`), never the project's declaration table: a root the list does not name
reads `externalRefuted` (extFAIL), and the internal resolution still wins first. The claim is emitted
only where the file claim did not fire, and single-segment targets are refused. The arbiter half
(`namespaceMatchOf` splitting `.` and `::`) is maintainer-owned. Measured at cap 400: imports unresolved
799 → 565, extOK 861 → 1,095, extFAIL 0, arbitraryTwin byte-identical at 13,191, fixtures 26/4
unchanged.


## Item-leaf module paths — iteration 5

An upper-case leaf is an ITEM, not a module: `crate::diagnostics::Applicability` and `super::GraceClient`
depend on the PREFIX module's file, so `rustModuleFileCandidates` drops the item leaf before resolving
candidates (2-segment `crate::Item` keeps the crate-root rule from iteration 3). Lower-case leaves and
`self::Item` stay refused (ambiguity; a self-confirming claim is not evidence). The file claim is the
correct terminal state for an internal-dependency row; `arbitraryTwin` is untouched because the edge
identity is untouched. Measured cap 400: imports unresolved 565 → 548, extOK 1,095 → 1,112, extFAIL 0,
census 886 claims / 878 verified / 0 refuted, internal unresolved without a claim 166 → 149, fixtures
26/4.

## The owner channel: rust must not publish `metadata.owner`, and the fleet-wide fix is refuted (2026-12-05)

R137's second addendum dispatched this lane on a testable hypothesis: rust publishes `SymbolKind.Impl`
for every `impl` block, every rust method lives in an `impl`, and `CLASS_LIKE`
(`member-owner-resolution.ts:70`) excludes `impl` — so "the owner resolver cannot bind a Rust method
to its type at all", and `calls` at 29% is the predicted symptom.

**The hypothesis is FALSE, and it was refuted by measurement before anything was edited.** An `impl`
block ATTACHES to a type rather than declaring one, so the correct owner of `impl Foo`'s members is
`Foo` — and the analyzer already publishes exactly that. `createSymbol` (`real-rust-analyzer.ts:3644`)
overrides `ownerName` from `parent.metadata.target` for an `impl` parent, and `metadata.fqn` spells the
member `T::member`.

| measurement | result |
| --- | --- |
| methods with an `ownerName` (1,200 files, 2 identical runs) | **3,485 of 3,485** — none absent |
| owner's kind: `struct` / `enum` / `trait` / `type` | 2,714 / 478 / 161 / 10 |
| methods whose owner is an **`impl` CONTAINER** (`…::r#impl`), whole population | **0 of 8,422** |
| symbols of any kind owned by an `impl` container, whole population | **0** |

So `impl` is NOT the missing kind for rust: there is no `impl`-owned member to bind, and adding `impl`
to `CLASS_LIKE` would have changed nothing. The kinds that ARE excluded and DO own rust members are
`struct` (79% of them) and `type` — the omission R137 found for go, not the one it predicted for rust.

**But sealing the key is a net loss in every variant, so rust stays silent.** Six arms over the whole
population (2,532 files, 9 repos, 0 failures), the gate's own `classifyEdge`, two byte-identical runs:

| arm | resolved | ambiguous | GAINED | LOST | NET |
| --- | ---: | ---: | ---: | ---: | ---: |
| **A — today (no owner key)** | **52,694** | 85,103 | — | — | — |
| B — sealed, arbiter link, as shipped | 32,941 | 71,227 | 0 | 19,753 | **−19,753** |
| C — sealed, + `struct` admitted | 32,941 | 71,227 | 0 | 19,753 | **−19,753** |
| D — sealed, + `impl` admitted | 32,979 | 71,227 | 0 | 19,715 | **−19,715** |
| E — sealed, store link, as shipped | 33,226 | 71,227 | 0 | 19,468 | **−19,468** |
| F — sealed, store link, + `struct` | 35,397 | 71,227 | 134 | 17,431 | **−17,297** |

Arm A reproduces the shipped declaration's own `calls` row exactly (**52,694 / 85,103**), which is the
control that the probe and the declaration agree. **Every** sealing variant loses: the best still gives
up 17,297 resolutions to gain 134. This is go's caddy result (lose 1,936, gain 37) confirmed on a whole
population across six variants. **Rust publishes no `owner`, and that is now a measured decision rather
than an omission.** The reason is in the consumer, not the producer: `classifyEdge:2311` makes a
declined owner authoritative-negative and `claimOwnerCarryingTargets` withdraws the name binding, so an
owner the channel cannot bind is strictly worse than no owner at all.

### The same probe, run on the lanes that DO publish the key

`script/m14/owner-withdrawal-loss-probe.ts` generalises the arms to any lane. It reads the analyzer's
own `metadata.owner` and runs `classifyEdge` twice with exactly ONE argument changed (`ownerChannel`
declined vs absent). Whole population, two identical runs each:

| lane | `owner` site count | resolved as shipped | resolved fall-through | delta resolved | delta ambiguous | declined-and-name-resolvable |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| java | 8 (263,683 rows) | 148,652 | 125,321 | **−23,331** | **+117,571** | 18,972 |
| python | 25 (157,111 rows) | 76,449 | 104,222 | **+27,773** | **+25,503** | 27,773 |
| typescript | 9 (30,415 rows) | 16,622 | 14,889 | **−1,733** | **+9,425** | 3,946 |
| cpp | 12 (4,741 rows) | 4,402 | 4,741 | **+339** | 0 | 339 |
| rust | 1 (none published) | 52,694 | 35,397 | −17,297 | −13,876 | — |
| c | 1 | 0 | 0 | 0 | 0 | 0 — **C4 refused**: no `owner` row in 5,002 files, so UNMEASURED, not clean |

**The sign of that delta is not predicted by the owner count, and it is not predicted by anything the
ledger was reading.** cpp publishes 4,741 rows and every declined one resolves; typescript publishes
30,415 and loses. What decides it is how often a published owner fails to bind ON A ROW THE NAME MODEL
COULD HAVE ANSWERED — and because a decline carries no fallback, the consumer cannot tell that case
from the case where the decline was right.

### Why a plain fall-through fix must not ship: most of those rows are WRONG

The candidate fix — fall through to the name model on `declined` — was then measured for CORRECTNESS,
not size. For every declined-but-name-resolvable row the probe compares the declaration the name model
binds (through that declaration's own `ownerName`) against the owner the edge published:

| lane | rows a fall-through would add | bound to the SAME class | bound to a DIFFERENT class | undecidable | % wrong of judgeable |
| --- | ---: | ---: | ---: | ---: | ---: |
| java | 18,972 | 1,730 | **7,135** | 0 | **80.5%** |
| python | 27,773 | 669 | **15,118** | 85 | **95.8%** |
| typescript | 3,946 | 698 | **1,090** | 480 | **61.0%** |
| cpp | 339 | 140 | **0** | 0 | **0.0%** |

**A fall-through would trade a wall for a wrong edge in every lane except cpp.** A java fall-through
binds a call to the only project declaration sharing the member's spelling, which belongs to an
unrelated class — the `arbitraryTwin` failure the arbiter exists to refuse. The decline was CORRECT on
those rows: the channel could not prove the receiver's type, and the name model cannot either; it only
appears to, because exactly one declaration happens to share the name.

**And it inverts the wave's own headline.** python's `+27,773` is the largest positive delta measured
and 95.8% of it is wrong bindings. The two readings are one fact from two sides: **a suppressed wrong
edge and a suppressed right edge both read `unresolved`**, so a ledger built on the resolved column
alone cannot distinguish protecting the index from losing information. Any fix priced on that column
will mis-price itself by an order of magnitude in both directions. cpp is the discriminating control
that keeps this from being a blanket condemnation: 140 of 140 judgeable rows bind to the right class.

The rule the data supports is narrow and is **stated here, not implemented**: fall through only where
the receiver's type is known AND equals the bound declaration's owner (the `same class` column). That
needs the owner channel to return a third outcome rather than a boolean — a shared-machinery contract
change serving every lane, which this lane's evidence does not authorise.

Artifacts: `validation/m14/measurements/owner-withdrawal-2026-12-05.txt` (the full tables and every
control), `script/m14/rust-owner-shape-probe.ts`, `script/m14/rust-owner-channel-probe.ts`,
`script/m14/owner-withdrawal-loss-probe.ts`. All controls fire in every run, including a `class` owner
that binds (C1), an absent owner (C2), an ambiguous owner (C3), a synthetic `struct` whose admission
really changes the answer (C4), a synthetic `impl` that really does not (C5), the gate's own
classifier live in both directions (C6), a population arm that refuses to call 0 input rows clean
(C4 of the withdrawal probe), and correctness controls that distinguish a same-class binding from a
different-class one.

## Clause 6 answered for all 14 kinds, and clause 3 verified exact (round 8, 2026-12-05)

`causeRulings.__byKind` now answers clause 6 for every kind. The block was ABSENT (0 keys) and is now
complete, derived from the arm's TABLE 1 by `script/m14/rust-declaration.ts` rather than typed.

**The two blocks in this declaration carry DIFFERENT quantities and that is the point.** `causeRulings`
is keyed by CAUSE and its counts are the RESIDUAL (sums to 138,315). `__byKind` is keyed by KIND and
its counts are the EDGE TOTALS (sums to 324,176). `clause6Check` compares a kind's count against the
measured edges for that kind (`incoming-gate.ts:3846`), so a residual written into `__byKind` would be
refused — and a population written into the cause block would over-price clause 3 by 185,880.

| kind | count | verdict | grammar refuter | witness nodes |
| --- | ---: | --- | --- | --- |
| calls | 180,486 | produced | REFUTED | `call_expression`, `macro_invocation` |
| uses | 27,717 | produced | REFUTED | 18, incl. `reference_expression`, `reference_type` |
| contains | 22,503 | produced | REFUTED | 21, incl. `block`, `declaration_list` |
| imports | 13,495 | produced | UNREFUTED | — |
| references | 39,278 | produced | REFUTED | 10, incl. `identifier`, `type_identifier` |
| exports | 6,183 | produced | UNREFUTED | — |
| extends | 30 | produced | UNREFUTED | — |
| implements | 1,901 | produced | UNREFUTED | — |
| overrides | 2,910 | produced | REFUTED | `visibility_modifier`, `function_modifiers` |
| instantiates | 6,149 | produced | UNREFUTED | — |
| decorates | 15,930 | produced | REFUTED | `attribute`, `attribute_item`, `inner_attribute_item` |
| renders | **0** | produced | UNREFUTED | — |
| mixes_in | 11,176 | produced | REFUTED | `trait`, `trait_bounds`, `trait_bound` |
| part_of | 3 | produced | REFUTED | `source_file` |

### The four usual zero-edge suspects, decided on evidence

Three of the four are **not zero at all**, which is why this lane does not report a gap on any of them:

- `mixes_in` **11,176** — `#[derive(...)]`, one row per derive ARGUMENT. The census counts **11,176
  derive args over 32 distinct traits**: exact agreement between construct and emission.
- `decorates` **15,930** — the third-largest kind. This is the opposite of java's R154 gap. The
  census's 16,195 outer attribute sites feed it, split 5,950 `builtin_directive` / 10,245
  `applied_callable_candidate`.
- `part_of` **3** — the census's 3 string-literal `include!` sites, exactly. `mod x;` stays excluded
  (fleet ruling L-2026-10-21-06).
- `renders` **0** — **corpus absence, not language absence.** The emitter exists
  (`real-rust-analyzer.ts:6091-6160`) and two fixtures pin it at exact counts
  (`rust/renders-component-tag` = 1, `rust/renders-component-order` = 2). The census reports
  `render_macro_invocations: 0` over 2,532 files and 0 of 9 manifests naming leptos/yew/dioxus/maud/
  askama. `view! { <Button/> }` parses as a real `macro_invocation` whose token tree carries the tag
  identifiers — rust CAN say it. So the verdict is `produced`, measured zero, never `notExpressible`.

### A refuter blind spot, stated rather than relied on

`imports`, `exports`, `extends`, `implements` and `instantiates` are **UNREFUTED** — and all five are
produced with non-zero counts. But the refuter is blind to them: rust spells an import
`use_declaration` and an implementation `impl_item`, and neither contains the candidate spellings
`import`/`export`/`implements`/`new`. **A `notExpressible` claim on any of the five would have passed
the gate's refuter unchecked.** None is claimed; the honest reading is that UNREFUTED is not
permission, and the `KIND_CANDIDATES` table is shared machinery a lane may not widen.

### Clause 3, verified exact — rust does NOT have the c/cpp over-price

| quantity | value |
| --- | ---: |
| `Σ closure.ambDecl` | 109,031 |
| `Σ closure.unresolved` | 29,284 |
| **`ambDecl + unresolved`** (gate's target, `:4208`) | **138,315** |
| declared cause counts over the matching population | **138,315** |
| **over-price** | **0** |

R157 found c and cpp over-pricing by exactly their `bindOK`. **Rust's `bindOK` is 9,552** — had any of
it been folded into a cause the over-price would be 9,552, not 0. `bindOK` stays in the closure as a
verified OUTCOME; it is never a cause.

### Before and after

| clause | before | after (two identical runs) |
| --- | --- | --- |
| 1 | FAIL — 138,315 | FAIL — 138,315 (unchanged, correctly) |
| 3 | ok — **"no declared cause carries a count, so there is nothing to rule"** | ok — **14 rulings cover 138,315 of 138,315** |
| 6 | **ABSENT** | **ok — 14 of 14: 13 non-zero, 1 measured zero, 0 not-expressible** |

Clause 1 still FAILS and this lane does not claim otherwise. Clauses 3 and 6 are the honesty clauses:
they require the residual be *priced* and no kind be *silent*, not that it be zero.

### A guard I wrote and removed

The generator refuses on any of: a kind count ≠ the arm's edge count; the kind sum ≠ the fleet total;
the cause sum ≠ the fleet residual; **the cause sum = the kind sum**. I also wrote a refusal for
"kind counts do not exceed the residual" (clause 3's R116 invariant) and then **removed it**: a kind's
residual is a subset of its edges, so the sum of residuals never exceeds the sum of edges and the
closure assertions already force the edge sum to the fleet total — the guard could fire only if every
edge were unresolved. It was a guard that cannot fail, the html defect clause 6's own comments record.
The derivation is stated in its place.

Artefacts: `validation/m14/results/rust-round8-clause6.md` (the full page),
`validation/m14/measurements/rust-r8/run1.log` + `run2.log` (whole population, `degraded:0` and
`failed:0` on both, identical TABLE 1), `bykind-refuter.json`, `clause-verify.json`,
`extended-census.json`. Instruments: `rust-bykind-refuter.ts` (lifts the gate's own
`KIND_CANDIDATES` at run time), `rust-clause-verify.ts` (runs the gate's own `clause3Check` /
`clause6Check` off the gate's transpiled source), `rust-declaration.ts` (writes `__byKind` and refuses
on any non-closure).
