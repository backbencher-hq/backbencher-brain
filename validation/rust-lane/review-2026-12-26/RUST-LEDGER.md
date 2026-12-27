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
| RUST-A-01 | P0 | symbols/exports | `#[macro_export]` macros never exported (`handleMacro` tests `node.text.includes`, but the attribute is a previous sibling and `macro_definition` has no visibility child) | probe `#[macro_export] macro_rules! exported {}` → symbol `macro:exported`, no `exports` row; `docs/analyzers/rust.md:70,156` claims otherwise | OPEN | — |
| RUST-A-02 | P0 | decorates | `decorates` on a trait `impl` names the TRAIT, not the implemented type (`handleAttribute:3085-3098` first `type_identifier` fallback picks the `trait` field) | probe `#[cfg(test)] impl MyTrait for Foo {}` → `decorates MyTrait -> cfg` (should be `Foo`) | OPEN | — |
| RUST-A-03 | P0 | visibility | `isPublic()` (3380-3392) returns true for any `visibility_modifier`; `pub(crate)`/`pub(super)` structs and fields report `visibility: "public"` while functions report `crate`/`super` | probe `pub(crate) struct B { pub(crate) x: u32, pub(super) y: u32 }` → B/x/y all `public`; `pub(crate) fn f` → `crate` | OPEN | — |
| RUST-A-04 | P1 | visibility | `pub` not reflected in `visibility` for enum/trait/mod/const/static/type/macro symbols (only structs/fields/functions set it) | probe `pub enum E`, `pub trait T`, `pub mod m`, `pub const C`, `pub static S`, `pub type A` → all `private` | OPEN | — |
| RUST-A-05 | P1 | symbols | `async`/`const`/`unsafe` fn flags ALWAYS false: loop checks direct named children, but grammar wraps them in `function_modifiers` | probe `pub async fn f1`, `const fn f2`, `unsafe fn f3` → `isAsyncFn/isConstFn/isUnsafeFn:false`, no `isAsync`/`isConst`/`isUnsafe` | OPEN | — |
| RUST-A-06 | P1 | scope | `use` bindings are file-wide for value-read resolution (`useImported` flat set); a `use` inside `mod a`/`fn c` makes the name resolve in `mod b`/`fn d` | probe `mod a { use crate::s::Thing; fn fa(){Thing} } mod b { fn fb(){Thing} }` → `uses fb->Thing`; same for function-local `use` | OPEN | — |
| RUST-A-07 | P1 | scope | `collectPatternIds` ignores `shorthand_field_identifier`; `let P { x, w } = p` / `match P { x, w }` fail to bind, reads emit spurious `uses` to file `const x`/`w` | probe `const x:u32; let P { x, w } = p; let _a = x;` → `uses use_it->x`/`->w` | OPEN | — |
| RUST-A-08 | P2 | imports | `#[path = "…"] mod y;` gets no `importProjectFile` claim: `modPathAttribute` reads `attr.childForFieldName("arguments") ?? attr.namedChild(1)`, but grammar has `attribute -> identifier, string_literal` (no `arguments`; namedChild(1) IS the string_literal) and the loop then looks inside it | probe `#[path="other.rs"] pub mod y;` → `imports (file)->y` with `importProjectFile: undefined`, while `pub mod x;` has `src/x.rs` | OPEN | — |
| RUST-A-09 | P2 | symbols | `genericParameters` only set for functions/traits; struct/enum/type-alias/impl omit the list | probe `pub struct Holder<T>`, `type Alias<T>`, `impl<T> Holder<T>` → no `genericParameters` | OPEN | — |
| RUST-A-10 | P2 | imports | `use std::fmt as _;` still records `ImportInfo.items: ["_"]` (relationship channel fixed) | probe `use std::fmt as _;` → `ImportInfo {module:"std::fmt", items:["_"]}` | OPEN | — |
| RUST-A-11 | P2 | symbols | Tuple-struct fields and enum-variant fields are not symbols (only their types are collected); no member surface for them | probe `struct Pair(pub u32, pub String)`, `enum E { Named { field: u32 }, Tuple(String) }` → no field symbols | OPEN | — |
| RUST-A-12 | P2 | symbols | Tuple-pattern parameters are named by raw pattern text; `_` kept as a parameter name | probe `fn f((a,b): (u32,u32), _: u32)` → `{name:"(a, b)"}`, `{name:"_"}` | OPEN | — |
| RUST-A-13 | P2 | scope | `scopeKeyOf` joins inline mod names with `::`; sibling modules with same leaf (`mod a { mod inner }`, `mod b { mod inner }`) share key → `useBindings` claims can cross siblings | probe/static: key is `mods.join("::")` only (4505-4508) | OPEN | — |
| RUST-B-01 | P1 | exports | same defect as RUST-A-01 (duplicate finding, separate pass) | `PASS-B.md` RUST-B-01 | DUPLICATE of RUST-A-01 | — |
| RUST-B-02 | P1 | cross-language FFI | FFI bridge selects `source_text LIKE '%no_mangle%'`, but Rust symbol snippet starts at the declaration line and excludes the preceding `#[no_mangle]` attribute → canonical Rust FFI exports never bridge | `cross-language-bridges.ts:899-905`, `pool-worker.ts:1905-1918`; probe snippet excludes `#[no_mangle]` | OPEN | — |
| RUST-B-03 | P2 | cross-language | `resolveSpecifierCandidates` has no Rust `::` normalization; `crate::`/`self::`/`super::` imports can never resolve to a project file | `cross-language-evidence.ts:910-990`; probe `resolveSpecifierCandidates("crate::flags", …)` yields `crate::flags*.rs` | OPEN | — |
| RUST-B-04 | P2 | store pipeline | member-call name-only refusal runs only for `["java","python"]`; Rust excluded although it emits receiver `metadata.qualified` | `parallel-indexer.ts:14780`, `member-call-name-only-refusal.ts:100` | OPEN | — |
| RUST-B-05 | P2 | imports | imports dedupe key uses only `scope.name` (leaf); `mod a { use foo::X }` and `fn a { use foo::Y }` merge into one row | probe emitted ONE `imports a -> foo` with `importScope:"module"`, `items:["X","Y"]` | OPEN | — |
| RUST-B-06 | P2 | decorates | `#[unsafe(no_mangle)]` decorates target is `unsafe`, not `no_mangle`; builtin classification/claims lost | probe emitted `decorates sub -> unsafe` (`applied_callable_candidate`) | OPEN | — |
| RUST-B-07 | P2 | claims | qualified macro calls never carry `packageScope`: `macroName` is already the leaf by 5990, so `macroName.includes("::")` at 6178 is always false | probe `serde_json::json!` with declared dep → no `packageScope` | OPEN | — |
| RUST-B-08 | P2 | store pipeline | `applyRustFieldVsMethodRebind` searches candidate functions in the target FIELD's file (`ts.file_id`), not the caller's file; header says "same-file" | `rust-field-vs-method-rebind.ts:43-76`; `ss.file_id` joined but unused | OPEN | — |
| RUST-B-09 | P3 | performance | `overrideLine` re-walks the whole tree per override (O(M×N)), contradicting doc "single-pass / no O(n²)" | `real-rust-analyzer.ts:2959,2986-3012`; `docs/analyzers/rust.md:253-259` | OPEN | — |
| RUST-B-10 | P3 | docs | docs cite a 39-fixture suite while 43 fixtures are on disk | `docs/analyzers/rust.md:251`; `ls …/rust/*.rs` = 43 | OPEN | — |
| RUST-B-11 | P3 | dedupe | duplicate `#[derive(Clone)] #[derive(Clone)]` emits duplicate `decorates`/`mixes_in` rows | probe emitted two identical rows | OPEN | — |
| RUST-B-12 | P3 | docs | same as RUST-A-01 (doc truth) | `docs/analyzers/rust.md:70,156` | DUPLICATE of RUST-A-01 | — |

## Fix log (appended as fixes land)

_Empty — review phase in progress._
