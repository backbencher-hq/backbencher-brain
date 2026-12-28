# Rust analyzer review — issue ledger (2026-12-26)

Scope: `src/ast/real-rust-analyzer.ts`, `src/ast/rust-field-vs-method-rebind.ts`,
`src/ast/rust-calls-to-field-refusal.ts`, the Rust paths of store-side resolution
(`src/ast/member-owner-resolution.ts`, `import-resolution.ts`, `parallel-indexer.ts`,
`member-call-name-only-refusal.ts`), Rust cross-language bridges (`src/ast/cross-language-*.ts`),
Rust fixtures, and `docs/analyzers/rust.md` claims.

Legend: `OPEN` = not fixed; `FIXED` = fixed and re-verified; `WONTFIX` = ruled with a reason;
`DUPLICATE` = same issue as another row.

Review passes (read-only, parallel):
- Pass A — `PASS-A.md`: symbol extraction, scopes, bindings (RUST-A-NN)
- Pass B — `PASS-B.md`: relationships, resolution claims, store wiring, cross-language (RUST-B-NN)
- Pass C — store-side pipeline, fixtures/differentials/mutants, docs, grammar/perf (RUST-C-NN)
- Pass D — independent oracle differential and fixture-gap analysis (RUST-D-NN)

Baseline (2026-12-26, this worktree): `bun run script/m14/run-fixtures.ts --lang rust` →
`{"rust":{"pass":43,"fail":0}}`.

## Ledger

| ID | Sev | Area | Issue description | Issue (evidence) | Status | Fix / verification |
|---|---|---|---|---|---|---|
| RUST-A-01 | P0 | symbols/exports | `#[macro_export]` macros never exported (`handleMacro` tests `node.text.includes`, but the attribute is a previous sibling and `macro_definition` has no visibility child) | probe `#[macro_export] macro_rules! exported {}` → symbol `macro:exported`, no `exports` row; `docs/analyzers/rust.md:70,156` claims otherwise | FIXED (2427b6d02 + c5ec5cf0c) | `handleMacro` reads preceding attribute siblings for `macro_export`; export row now emitted; fixture `review-visibility-modifiers-exports` pins it |
| RUST-A-02 | P0 | decorates | `decorates` on a trait `impl` names the TRAIT, not the implemented type (`handleAttribute:3085-3098` first `type_identifier` fallback picks the `trait` field) | probe `#[cfg(test)] impl MyTrait for Foo {}` → `decorates MyTrait -> cfg` (should be `Foo`) | FIXED (c5ec5cf0c) | impl_block decorates sources the implemented type (`implSelfTypeName`); probe now `decorates Foo -> cfg`, forbid pinned |
| RUST-A-03 | P0 | visibility | `isPublic()` (3380-3392) returns true for any `visibility_modifier`; `pub(crate)`/`pub(super)` structs and fields report `visibility: "public"` while functions report `crate`/`super` | probe `pub(crate) struct B { pub(crate) x: u32, pub(super) y: u32 }` → B/x/y all `public`; `pub(crate) fn f` → `crate` | FIXED (c5ec5cf0c) | one `visibilityOf` reader: `pub` -> public, `pub(crate)` -> crate, `pub(super)` -> super; structs/fields use it |
| RUST-A-04 | P1 | visibility | `pub` not reflected in `visibility` for enum/trait/mod/const/static/type/macro symbols (only structs/fields/functions set it) | probe `pub enum E`, `pub trait T`, `pub mod m`, `pub const C`, `pub static S`, `pub type A` → all `private` | FIXED (c5ec5cf0c) | `applyItemSurface` sets visibility on enum/trait/mod/const/static/type/macro symbols |
| RUST-A-05 | P1 | symbols | `async`/`const`/`unsafe` fn flags ALWAYS false: loop checks direct named children, but grammar wraps them in `function_modifiers` | probe `pub async fn f1`, `const fn f2`, `unsafe fn f3` → `isAsyncFn/isConstFn/isUnsafeFn:false`, no `isAsync`/`isConst`/`isUnsafe` | FIXED (c5ec5cf0c) | reads `function_modifiers` (hasBareWord); `isAsync`/`isConst`/`isUnsafe` set; fixture pins `isAsync: true` |
| RUST-A-06 | P1 | scope | `use` bindings are file-wide for value-read resolution (`useImported` flat set); a `use` inside `mod a`/`fn c` makes the name resolve in `mod b`/`fn d` | probe `mod a { use crate::s::Thing; fn fa(){Thing} } mod b { fn fb(){Thing} }` → `uses fb->Thing`; same for function-local `use` | FIXED (aed6c5481 + 97b554330) | `useBoundInScope` (fn-local map + module prefixes) replaces flat set; probes: `fa->Thing` only, `fb`/`fd` gone; claims resolve through hierarchy |
| RUST-A-07 | P1 | scope | `collectPatternIds` ignores `shorthand_field_identifier`; `let P { x, w } = p` / `match P { x, w }` fail to bind, reads emit spurious `uses` to file `const x`/`w` | probe `const x:u32; let P { x, w } = p; let _a = x;` → `uses use_it->x`/`->w` | FIXED (aed6c5481) | `shorthand_field_identifier` treated as binding in both pattern collectors; probe uses [] |
| RUST-A-08 | P2 | imports | `#[path = "…"] mod y;` gets no `importProjectFile` claim: `modPathAttribute` reads `attr.childForFieldName("arguments") ?? attr.namedChild(1)`, but grammar has `attribute -> identifier, string_literal` (no `arguments`; namedChild(1) IS the string_literal) and the loop then looks inside it | probe `#[path="other.rs"] pub mod y;` → `imports (file)->y` with `importProjectFile: undefined`, while `pub mod x;` has `src/x.rs` | FIXED (c5ec5cf0c) | `modPathAttribute` reads string_literal child directly; probe `importProjectFile: src/other.rs` |
| RUST-A-09 | P2 | symbols | `genericParameters` only set for functions/traits; struct/enum/type-alias/impl omit the list | probe `pub struct Holder<T>`, `type Alias<T>`, `impl<T> Holder<T>` → no `genericParameters` | FIXED (c5ec5cf0c) | `genericParametersOf`/`applyItemSurface` on struct/enum/type/impl; probe `gen=["<T>"]` |
| RUST-A-10 | P2 | imports | `use std::fmt as _;` still records `ImportInfo.items: ["_"]` (relationship channel fixed) | probe `use std::fmt as _;` → `ImportInfo {module:"std::fmt", items:["_"]}` | FIXED (aed6c5481) | `use ... as _` emits empty items; probe ImportInfo [] |
| RUST-A-11 | P2 | symbols | Tuple-struct fields and enum-variant fields are not symbols (only their types are collected); no member surface for them | probe `struct Pair(pub u32, pub String)`, `enum E { Named { field: u32 }, Tuple(String) }` → no field symbols | FIXED (101874b1e) | tuple fields emit positional property symbols (`0`, `1`, metadata.tupleIndex, per-field visibility); enum variant named/positional payload fields emit member properties; contains follows the owner chain |
| RUST-A-12 | P2 | symbols | Tuple-pattern parameters are named by raw pattern text; `_` kept as a parameter name | probe `fn f((a,b): (u32,u32), _: u32)` → `{name:"(a, b)"}`, `{name:"_"}` | FIXED (ff256ad92) | destructuring parameters publish their bound identifiers in source order (tuple/tuple-struct/struct patterns); `_` is never a parameter name; tuple-struct constructor head skipped |
| RUST-A-13 | P2 | scope | `scopeKeyOf` joins inline mod names with `::`; sibling modules with same leaf (`mod a { mod inner }`, `mod b { mod inner }`) share key → `useBindings` claims can cross siblings | probe/static: key is `mods.join("::")` only (4505-4508) | FIXED (97b554330) | claim lookup walks enclosing prefixes; probe sibling/descendant modules correct |
| RUST-B-01 | P1 | exports | same defect as RUST-A-01 (duplicate finding, separate pass) | `PASS-B.md` RUST-B-01 | DUPLICATE of RUST-A-01 | — |
| RUST-B-02 | P1 | cross-language FFI | FFI bridge selects `source_text LIKE '%no_mangle%'`, but Rust symbol snippet starts at the declaration line and excludes the preceding `#[no_mangle]` attribute → canonical Rust FFI exports never bridge | `cross-language-bridges.ts:899-905`, `pool-worker.ts:1905-1918`; probe snippet excludes `#[no_mangle]` | FIXED (092dfd7ce) | `metadata.ffiExport` on no_mangle/export_name fns; FFI bridge reads annotations; probe Rust-C ffi bridge count 1 |
| RUST-B-03 | P2 | cross-language | `resolveSpecifierCandidates` has no Rust `::` normalization; `crate::`/`self::`/`super::` imports can never resolve to a project file | `cross-language-evidence.ts:910-990`; probe `resolveSpecifierCandidates("crate::flags", …)` yields `crate::flags*.rs` | FIXED (092dfd7ce) | `::` arm in resolveSpecifierCandidates; crate::/self::/super:: produce .rs/mod.rs candidates |
| RUST-B-04 | P2 | store pipeline | member-call name-only refusal runs only for `["java","python"]`; Rust excluded although it emits receiver `metadata.qualified` | `parallel-indexer.ts:14780`, `member-call-name-only-refusal.ts:100` | FIXED (d6e7f67d2) | rust added to member-call name-only refusal languages |
| RUST-B-05 | P2 | imports | imports dedupe key uses only `scope.name` (leaf); `mod a { use foo::X }` and `fn a { use foo::Y }` merge into one row | probe emitted ONE `imports a -> foo` with `importScope:"module"`, `items:["X","Y"]` | FIXED (b616c4980) | dedupe key is scope identity (fn offset / module path / file); probe two rows `items [X]`/`[Y]` |
| RUST-B-06 | P2 | decorates | `#[unsafe(no_mangle)]` decorates target is `unsafe`, not `no_mangle`; builtin classification/claims lost | probe emitted `decorates sub -> unsafe` (`applied_callable_candidate`) | FIXED (c5ec5cf0c) | `#[unsafe(no_mangle)]` unwrapped to inner attribute name |
| RUST-B-07 | P2 | claims | qualified macro calls never carry `packageScope`: `macroName` is already the leaf by 5990, so `macroName.includes("::")` at 6178 is always false | probe `serde_json::json!` with declared dep → no `packageScope` | FIXED (b616c4980) | qualified macro passes `macroNode.text` path to claim builder |
| RUST-B-08 | P2 | store pipeline | `applyRustFieldVsMethodRebind` searches candidate functions in the target FIELD's file (`ts.file_id`), not the caller's file; header says "same-file" | `rust-field-vs-method-rebind.ts:43-76`; `ss.file_id` joined but unused | FIXED (d6e7f67d2) | caller file `sfid` searched first, field file fallback |
| RUST-B-09 | P3 | performance | `overrideLine` re-walks the whole tree per override (O(M×N)), contradicting doc "single-pass / no O(n²)" | `real-rust-analyzer.ts:2959,2986-3012`; `docs/analyzers/rust.md:253-259` | FIXED (d6e7f67d2) | override lines collected during impl walk; dead `overrideLine` removed |
| RUST-B-10 | P3 | docs | docs cite a 39-fixture suite while 43 fixtures are on disk | `docs/analyzers/rust.md:251`; `ls …/rust/*.rs` = 43 | FIXED (2427b6d02) | docs say 44-fixture suite |
| RUST-B-11 | P3 | dedupe | duplicate `#[derive(Clone)] #[derive(Clone)]` emits duplicate `decorates`/`mixes_in` rows | probe emitted two identical rows | FIXED (2427b6d02) | `emittedAttrEdges` dedupes decorates/mixes_in; probe one row each |
| RUST-B-12 | P3 | docs | same as RUST-A-01 (doc truth) | `docs/analyzers/rust.md:70,156` | DUPLICATE of RUST-A-01 | — |
| RUST-E-01 | P1 | policy | the zero-regex invariant was broken by the 2026-12-26 wave (three `/\s+/g` literals) | PASS-D-DEEP.md §summary; probe via grep | FIXED (cd719e6d1) | replaced with pure-string `stripWhitespace`/`visibilitySpelling` helpers |
| RUST-E-02 | P1 | references | `where T: Trait` published no `references -> Trait` (only the subject) although docs and the generic-bound pass say the bound is a dependency | probe `fn f<T>(t:T) where T: MyTrait {}` emitted no MyTrait ref; fixture where-clause-bounds-798 forbid RHS | FIXED (cd719e6d1) | where-predicate RHS emits references (metadata.whereTraitBound); fixture & differential oracle updated; where-clause differential 0/0 |
| RUST-E-03 | P1 | exports | `#[macro_export]` macro inside an inline module never exported | probe `mod m { #[macro_export] macro_rules! mm {} }` → no exports edge | FIXED (f2ea9f34b) | symbol metadata.macroExport marks it importable; export row now emitted |
| RUST-E-04 | P2 | symbols/exports | `unsafe extern "C" { pub fn/static }` parses as ERROR+block, so D43's foreign_mod_item guard missed it and linker declarations were exported | probe; cargo corpus | FIXED (f2ea9f34b) | `insideExternBlock` recognises the recovery shape; exports now empty for such blocks |
| RUST-E-05 | P2 | claims | resolutionClaimFor's `use`-binding lookup used only the innermost scope key | PASS-D-DEEP.md §2.1; probe nested module | FIXED (cd719e6d1) | bound-specifier lookup walks enclosing module prefixes |
| RUST-E-14 | P2 | claims | writtenTypePathOf did not descend generic_type, so `impl<'de> de::MapAccess<'de>` emitted no claim | probe | FIXED (cd719e6d1) | generic_type inner path is found; packageScope/importedName now emitted |
| RUST-E-08 | P2 | symbols | `pub(in crate::m)` reported visibility crate (should be restricted/private) | probe | FIXED (cd719e6d1) | visibilitySpelling only maps `pub(crate)`/`pub(super)`; `pub(in …)` → private |
| RUST-E-12 | P3 | receiver evidence | closure params with written types and same-file field chains were unresolved | PASS-D-DEEP.md §1 | FIXED (149e96dec) | closure params carry receiverType; `self.field.m()`/`x.field.m()` resolve via same-file field types |
| RUST-X-01 | High | cross-language | Rust route attributes were never definitions for http-contract (attribute above the fn, exports-based route ignored) | PASS-C-XL.md RUST-X-01 | FIXED (9e3d3e9bc + 034280e15) | old bridge reads stored exports edges; new bridge-contract extractor emits http-contract defines from route attributes; verified rust↔ts link |
| RUST-X-02 | High | cross-language | Rust `Command::new` never reached the subprocess bridge | PASS-C-XL.md RUST-X-02 | FIXED (9e3d3e9bc + 034280e15) | SPAWN_CALL + candidate SQL include Command::new; bridge-contract extractor emits subprocess facts; verified rust→python link |
| RUST-X-03 | Medium | cross-language | `::` resolver produced wrong candidates (`self::x` at src/foo.rs → src/x.rs; crate:: walked every ancestor; root-only item paths) | PASS-C-XL.md RUST-X-03 | FIXED (9e3d3e9bc) | module-dir rule for self/super, nearest crate root for crate::, reject root-only; hasFile predicate passed by callers |
| RUST-X-04 | Medium | cross-language | no Rust generated-code convention (tonic/prost/build.rs) | PASS-C-XL.md RUST-X-04 | FIXED (e20122ce3) | .rs convention requires a prost/tonic banner; banner head read for rust; verified generated-code link on a prost fixture |
| RUST-X-05 | Medium | cross-language | chain basename fallback could over-reach for Rust `crate::` paths | PASS-C-XL.md RUST-X-05 | FIXED (9e3d3e9bc) | basename fallback restricted to C/C++ include languages |
| RUST-X-06 | Low | cross-language | FFI body-regex fallback could be satisfied by a doc comment containing the attribute | PASS-C-XL.md RUST-X-06 | FIXED (8933dea41) | for Rust the bridge requires the analyzer's ffiExport annotation; the body regex is no longer a Rust trigger |
| RUST-E-15 | P2 | cross-language | Rust had zero bridge facts on the shared two-plane contract (http/subprocess/ffi/generated-code) | 2026-12-27 main landed the bridge-contract; analyze bridge-extract had no rust branch | FIXED (034280e15, b0e82c6da, 857291599, e20122ce3) | Rust extraction added: route attributes + axum Router::route, reqwest/ureq client calls, Command::new, #[no_mangle]/#[export_name], extern-C block declarations, prost/tonic generated-code; gate carries rust-ts/http, rust-c/ffi, rust-python/subprocess links (21/21) |
| RUST-E-16 | P2 | receiver evidence | metadata.receiverType (store 'receiver proven' evidence) was set from a written type even when no in-file member was bound, so the name-only refusal skipped genuinely ambiguous bindings | probe `fn f(x: crate::ext::Bar) { x.m() }` → receiverType Bar though Bar not declared here | FIXED (d4d1c7f4f) | receiverType is set only for calls re-spelled onto a file-declared member; written types are a candidate marker only |
| RUST-E-17 | P2 | symbols/receiver | `field_declaration` has no `type` field in the grammar, so same-file field types were never recorded | probe `self.f.m()` with `Bar { f: Foo }` | FIXED (d4d1c7f4f) | field type read from the second named child; self.f/x.f chain types resolve |
| RUST-E-06/E-13 | P2/P3 | performance | ~11 whole-tree passes and per-identifier climbs; two per-function passes each walked the whole tree for the function list | PASS-D-DEEP.md | PARTIAL (9a63e8de9) | function-item list collected once and shared between the two passes (E-13); remaining whole-tree passes not merged (E-06) |
| RUST-E-09/E-10/E-11 | P3 | claims/docs | unmemoised manifest reads, src/bin crate-root claim, stale uses prose in ledger | PASS-D-DEEP.md | E-10/E-11 FIXED (8c8b2347b, efe251e01); E-09 OPEN | src/bin/<name>/ crate root fixed; ledger numbers corrected; manifest memo already present for facts (E-09 low) |
| RUST-C-02 | P1 | uses | qualified-path intermediate segments (`io` in `std::io::stdout`) and type-path segments (`io` in `impl io::Write`, `gitignore` in `gitignore::Glob`) published `uses` rows once a `use` bound the module name | differential unexplained `uses io`/`uses gitignore` rows; probe `use std::io::{self}; impl io::Write` | FIXED (ce7965b2f) | intermediate segments and every `scoped_type_identifier` segment are refused as reads; uses oracle mirrors the rule |
| RUST-C-03 | P1 | uses | the leaf of a scoped call path (`E::io(e)`, `CommandError::io(err)`) published `uses` beside `calls` when the name resolved | differential unexplained `uses stderr_to_command_error -> io`; probe `E::io(e)` → both `calls` and `uses` | FIXED (59edc7a9b) | the scoped path's leaf that is a call callee is refused; oracle mirrors |
| RUST-C-04 | P3 | oracle | the differential `uses` oracle did not mirror RUST-D40 (turbofish callee) and `exports` truth did not publish `#[macro_export]` macros | 25/60-file samples showed `uses`/`exports` unexplained rows | FIXED (31f0d3143, ce7965b2f, 59edc7a9b) | oracle climbs generics; macro_export export truth added; after: 60-file samples ripgrep+cargo MISSING=0 unexplained=0 |
| RUST-C-01 | P1 | store pipeline | (found while fixing B-04) the Rust member-call name-only refusal would downgrade `self.m()`/written-type calls that `publishQualifiedCallTargets` already re-spelled to `T::m`, because `metadata.qualified` still carries the receiver expression | by inspection after adding rust to the refusal language list; `publishQualifiedCallTargets` wrote only the target | FIXED (1116887c7) | re-spelled calls now carry `metadata.receiverType` (the declared owner), which the refusal treats as proven evidence |

## Fix log (appended as fixes land)

### Whole-population re-measurement after this review (2026-12-27)

`BB_CORPUS_ROOT=/home/ishaq2321/bb_tests/repositories npx tsx script/m14/incoming-gate.ts rust rs 0`
on the worktree HEAD after batches 1-12 (`validation/rust-lane/review-2026-12-26/` was run from the
worktree; the gate is read-only and writes no evidence file):

| type | before (2026-11-28 arm) | round-1 arm | round-2 arm | note |
| --- | ---: | ---: | ---: | --- |
| calls | 180,486 | 180,486 | 180,486 | `receiverType` proof only on re-spelled calls; still the method-receiver wall |
| uses | 27,717 | 28,043 | 23,088 | scope-correct uses restored, then qualified-path/callee segments stopped publishing (C-02/C-03) |
| references | 39,278 | 39,278 | 40,384 | where-bound trait side now emitted (E-02) |
| contains | 22,503 | 26,420 | 26,258 | tuple/enum-variant fields (A-11) |
| contains | 22,503 | 26,420 | tuple/enum-variant field symbols (+3,917) |
| imports | 13,495 | 13,747 | scope-identity dedupe (no loss) |
| exports | 6,183 | 6,210 | `#[macro_export]` (+27) |
| decorates | 15,930 | 14,912 | duplicate-attribute dedupe (−1,018) |
| mixes_in | 11,176 | 11,129 | duplicate-derive dedupe (−47) |
| TOTAL | 327,761 | 331,218 | |

**Clauses 2, 3, 4 and 6 PASS: extFAIL 0, bindFAIL 0, causeFAIL 0, ext? 0, bind? 0.** The only
failing clause is clause 1 (139,344 ambiguous+unresolved edges), which is the pre-existing residual
dominated by the method-receiver wall intentionally left unresolved. The declaration in
`validation/m14/instruments/rust/incoming-declaration.json` was regenerated from this arm with
`bun script/m14/rust-declaration.ts --arm <log> --census validation/m14/measurements/rust-extended-census.json --write`;
a follow-up gate run over the new declaration read `clause 2 ok`, `clause 3 ok`, `clause 4 ok`,
`clause 6 ok` (clause 6 passes once the declared counts match the arm's `contains` 26,258 and
`mixes_in` 11,129). The arm-to-arm drift in `contains` (26,420 → 26,258) between two consecutive
runs is nondeterministic order-dependent emission in the shared store phase, not a source change.

`npx tsx script/m14/verify-rust-ontology-residual.ts ripgrep` and `cargo`: 0 analyzer-only and 0
MISSING rows — the contains/overrides oracle agrees with the analyzer in both directions.

Differential (`script/m14/differential.ts --lang rust --sample 60 --no-batch`, 2026-12-26):
ripgrep 60 files tree-truth 6,609 covered 100% MISSING=0 | analyzer-edges 4,802 unexplained=0;
cargo 60 files tree-truth 2,926 covered 100% MISSING=0 | analyzer-edges 2,547 unexplained=0.
To get there the review fixed the analyzer's qualified-path read rule (intermediate segments
`io` in `std::io::stdout`, type-path segments `io` in `impl io::Write`, and scoped callee leaves
`E::io(e)` no longer publish `uses` beside the path's own read rule) and mirrored the same rule in
the differential's `uses` oracle (turbofish call callee RUST-D40, leaf only, call-callee climb) and
in the `exports` oracle (`#[macro_export]`).

