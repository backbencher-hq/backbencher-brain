# Rust review — Pass B: relationships, resolution claims, cross-language

Status: review performed (partial list; RUST-B-01 … RUST-B-12). Working tree reviewed read-only
at HEAD `96cae558a`.

Scope:
- All 14 relationship types emitted by `src/ast/real-rust-analyzer.ts` and their helpers:
  calls, references, uses, contains, decorates, imports, mixes_in, exports, instantiates,
  overrides, implements, extends, part_of, renders.
- Claims: `importedName`, `packageScope`, `languageNamespace`, `importProjectFile`, evidence tiers.
- Refusal guards, dedupe, source attribution, call-site lines, metadata contracts.
- Cross-language Rust paths: `src/ast/cross-language-*.ts`, security spec
  `src/intelligence/security/rebuild/specs/rust.ts`, framework detection and route extraction,
  TS/JS↔Rust FFI bridges, symbol discovery.

Deliverable: findings into this file with ID `RUST-B-NN`, severity, exact file:line, evidence, and a concrete fix.

Test commands run (all read-only against the analyzer):
- `bun run script/m14/run-fixtures.ts --lang rust` → `summary: {"rust":{"pass":43,"fail":0}}` (fixture suite is green).
- `bun run validation/m14/fixtures/rust/claim-census.mts` → PASS (5 claim classes verified).
- `bun run validation/m14/fixtures/rust/import-claim-census.mts` → could not run: no corpus at
  `BB_CORPUS_ROOT` (`ENOENT <corpus-root>/bb_tests/repositories`).
- Targeted probes with `getParser("rust")` / `RealRustAnalyzer.analyze()` and `parseFile` in `/tmp` (see evidence per finding).

---

## Confirmed findings

### RUST-B-01 — P1 — `#[macro_export]` macros never produce an `exports` edge

- File: `src/ast/real-rust-analyzer.ts:6237` (`handleMacro`).
- Evidence: the code is `if (this.isPublic(node) || node.text.includes("#[macro_export]")) { ctx.exports.push(...) }`.
  An outer attribute is a *previous sibling* of the `macro_rules!`, not inside `node.text`, and
  `isPublic` only looks for a `visibility_modifier` child. Probe `#[macro_export] macro_rules! my_macro { () => {} }`
  through `RealRustAnalyzer.analyze` produced the macro symbol and a `decorates` edge but **zero exports**
  (no `exports (file) -> my_macro` row).
- Docs claim the opposite: `docs/analyzers/rust.md:70` and `:156` say `#[macro_export]` macros enter
  `publishExport`.
- Fix: read the attribute siblings (same technique as `modPathAttribute`, which walks
  `previousSibling` attribute items) for `macro_export`, or expose the attribute as a flag when
  the walk visits it; add a fixture pinning `exports (file) -> macro_name`.

### RUST-B-02 — P1 — Cross-language FFI bridge cannot see Rust `#[no_mangle]` exports

- Files: `src/ast/cross-language-bridges.ts:899-905` (SQL selects `s.source_text LIKE '%no_mangle%'`),
  `:867` (rust FFI rule requires `no_mangle`/`unsafe(no_mangle)`/`export_name`),
  `src/ast/pool-worker.ts:1905-1918` (snippet sliced from `s.range.startLine`).
- Evidence: a Rust symbol's range starts at the declaration line, excluding preceding `attribute_item`s.
  `parseFile` on
  ```rust
  #[no_mangle]
  pub extern "C" fn add(a: i32, b: i32) -> i32 { a + b }
  ```
  yields `snippet = 'pub extern "C" fn add(...)'`, `no_mangle` present = false. `deriveFfi` therefore
  never matches the Rust rule for the canonical exported FFI shape, so no `ffi` bridge row is created.
  (`extern "C"` alone is not in the Rust `FFI_DECLARATIONS` host list — only `no_mangle`/`export_name`.)
- Fix: either include the attribute block in the Rust symbol range/source text for functions, or
  have `deriveFfi` inspect the declaration's preceding lines (or `brain_file`/a dedicated FFI metadata
  marker written by the analyzer), then re-run the FFI bridge test on a two-language `#[no_mangle]` fixture.

### RUST-B-03 — P2 — Rust internal imports (`crate::` / `::` paths) never resolve in the cross-language evidence pass

- Files: `src/ast/cross-language-evidence.ts:534-570` (reads `brain_import.import_path`),
  `:910-990` (`resolveSpecifierCandidates`). `:565` lists `"rust"` in `packageImportLangs`, but the
  resolver has no Rust `::` handling.
- Evidence: the Rust analyzer stores `modulePath` verbatim as `crate::util`, `crate::other`,
  `self::m`, `super::util`. Calling `resolveSpecifierCandidates("crate::flags", "crates/core/flags/lib.rs")`
  returns only `crates/core/flags/crate::flags*.rs`-style candidate strings (verified probe); the real
  file `crates/core/flags.rs` / `crates/core/flags/mod.rs` can never be reached. Same for `super::` and
  `self::`. Consequently Rust imports cannot be marked `import-path` and a Rust↔C bridge that relies
  on an import chain is never created.
- Fix: add a Rust-specific normalization in `resolveSpecifierCandidates` (or before the call):
  strip/split on `::`, map `crate::` to the crate `src` root, `self::` to current module,
  `super::` to parent module, and try `.rs`/`/mod.rs` candidates. Add a Rust cross-language fixture.

### RUST-B-04 — P2 — Rust is excluded from the member-call name-only refusal pass

- File: `src/ast/parallel-indexer.ts:14780` calls
  `applyMemberCallNameOnlyRefusal(rawDb, projectId, ["java", "python"])`;
  the implementation's default is also `["java", "python"]`
  (`src/ast/member-call-name-only-refusal.ts:100`).
- Evidence: the Rust analyzer publishes `metadata.qualified` for receiver calls (`v.push(1)` →
  `metadata: { qualified: "v.push" }`, probe), which is exactly the receiver shape this pass detects
  via `md.qualified`. Because Rust is not in the language list, a Rust `calls` row bound by a name arm
  (e.g. `v.push` → some project `push`) is never downgraded to `name-only`/`inferred`.
- Fix: include `"rust"` in the language list (verify the `metadata.qualified` receiver chain and
  add a unit case), or exclude Rust explicitly only if Rust's analyzer emits a proven `owner` key for
  all receiver calls (it does not).

### RUST-B-05 — P2 — `imports` row dedupe key collides across distinct scopes with the same short name

- File: `src/ast/real-rust-analyzer.ts:2495` (`key = `${source}::imports::${row.module}`` where
  `source = scope.name`, derived at `:2469-2484`), and the merge at `:2528-2557`.
- Evidence: probe `mod a { use foo::X; } fn a() { use foo::Y; }` emitted ONE `imports a -> foo`
  row with `importScope: "module"` and `items: ["X","Y"]`; the function-scoped import was merged into
  the module row. Two `mod b` blocks under different parents with the same import path likewise
  collide because the key contains only the unqualified local name (probe with distinct targets
  emitted both; same target would merge). This both loses scope attribution and makes
  `metadata.importedBindings` claim evidence appear in the wrong scope.
- Fix: make the key include the scope identity (`scope.kind` + `mods.join("/")` or unique scope
  lineage), not just the leaf name; add a collision fixture.

### RUST-B-06 — P2 — `#[unsafe(no_mangle)]` decorates target is `unsafe`, not `no_mangle`

- File: `src/ast/real-rust-analyzer.ts:3103-3122` (`attrName` from the attribute's path node).
- Evidence: probe `#[unsafe(no_mangle)] pub extern "C" fn sub(...)` emitted
  `decorates sub -> unsafe` with `attributeKind: "applied_callable_candidate"`; the built-in
  `no_mangle` treatment (`builtin_directive` / `languageNamespace`) is lost. The Rust 2024 spelling
  wraps the real attribute inside an `unsafe(...)` meta item.
- Fix: when the attribute name is `unsafe` and the argument list holds a single attribute meta item,
  use that inner meta item's path as the decorates target and re-run classification/claims on it.

### RUST-B-07 — P2 — Qualified macro calls never carry the `packageScope` claim

- File: `src/ast/real-rust-analyzer.ts:5987-5991` (macroName is reduced to the leaf), `:6178`
  (`macroName.includes("::") ? macroNode.text : null`).
- Evidence: `macroName` is set to `nameNode.text` (the leaf) for a scoped macro, so
  `macroName.includes("::")` is always false and `pathSpelling` is always null. Probe
  `serde_json::json!({...})` produced `calls f -> json` with no `packageScope` claim even when
  `serde_json` is a declared dependency. The comment says this branch is intended for exactly that case.
- Fix: test the full `macroNode.text` for `::` (or use a dedicated `macroPath` variable) while keeping
  the edge target as the leaf; add a claim fixture.

### RUST-B-08 — P2 — `applyRustFieldVsMethodRebind` looks for candidate functions in the target field's file, not the caller's file

- File: `src/ast/rust-field-vs-method-rebind.ts:43-76`; query selects
  `ts.file_id AS tfid` (the target structure field's file) and then
  `candidates.all(row.tfid, row.tname)` with `WHERE file_id = ? AND name = ?`.
- Evidence: for `col1.len()` in `crates/core/flags/doc/help.rs` where the bound target is the
  `len` field declared in `crates/globset/src/lib.rs`, candidates are searched in the globset file,
  not in the calling file. The file header says the rebind targets a "same-file function" (the
  caller's compilation unit where a local `len` / trait method might exist). The source symbol
  `ss.file_id` is joined but never selected.
- Fix: select `ss.file_id AS sfid` and search candidates in the caller's file (`row.sfid`); if the
  intent really is the field's file, state that explicitly in the comment and add a caller-file
  fixture. Either way the mismatch between comment and query needs resolving.

### RUST-B-09 — P3 — "Single-pass / no O(n²)" hot-path claim is false; `overrideLine` re-walks the whole tree per override

- Files: `docs/analyzers/rust.md:253-259` (hot-path audit claims "single-pass DFS ... No O(n²) or
  per-symbol O(n) scans"), `src/ast/real-rust-analyzer.ts:2865-3012`
  (`emitRustTraitOverrides` has its own full tree walk and `overrideLine` walks the whole root again
  for every override method; 2959 calls it per method).
- Evidence: static inspection — each override costs O(nodes); with M overrides in one file that is
  O(M × nodes). The analyzer also performs additional full-tree passes: `extractRustDeclaredTypeRefs`,
  `emitRustModuleSurface` (another walk), `collectUseBindings`, `collectValueOwners`,
  `collectFunctionBindings`, `collectLocalReceiverTypes`.
- Fix: record the impl/method line while collecting impls and drop `overrideLine`; update the doc
  paragraph to list the actual passes and complexity.

### RUST-B-10 — P3 — Docs cite a 39-fixture suite while 43 fixtures are on disk

- File: `docs/analyzers/rust.md:251` ("39-fixture `validation/m14/fixtures/rust/` suite").
- Evidence: `ls validation/m14/fixtures/rust/*.rs | wc -l` → 43; `run-fixtures.ts --lang rust`
  reports `pass:43`. This is documentation drift, not an analyzer defect.
- Fix: update the count to 43 (or remove a hand-maintained count).

### RUST-B-11 — P3 — Duplicate `#[derive]` attributes publish duplicate `decorates` and `mixes_in` edges

- File: `src/ast/real-rust-analyzer.ts:3184-3280` (`handleAttribute` has only per-attribute
  `seenMix`; no edge-level dedupe across a declaration's attributes).
- Evidence: probe `#[derive(Clone)] #[derive(Clone)] pub struct A;` emitted two identical
  `decorates A -> derive` rows and two identical `mixes_in A -> Clone` rows. The parser accepts the
  syntax; the same duplication class also exists for `#[cfg(...)]`/other repeated attributes.
- Fix: dedupe by `(source, type, target, attribute node)` across attributes of the same declaration,
  or dedupe by `(source, type, target)` at the end of the analyze pass.

### RUST-B-12 — P3 — `#[macro_export]`-style documentation/relationship gap: `macro_export` claim is applied to the attribute, but the macro's publication is absent

Visible in the RUST-B-01 probe as a second symptom: the `decorates my_macro -> macro_export`
row carries `languageNamespace` claim and `attributeKind: builtin_directive`, while the publication
expected from that attribute (an `exports` row) is missing. Treat with RUST-B-01; listed separately
only as a cross-check for docs truth (`docs/analyzers/rust.md:70,156`).
- Fix: same as RUST-B-01; optionally add an assertion in the fixture runner that a `#[macro_export]`
  macro appears in both the edge channel and `ctx.exports`.

---

## Cross-language findings (summary)

- RUST-B-02 (FFI `#[no_mangle]` invisible) is the main cross-language break: Rust declares the
  boundary in an attribute above the symbol, but the bridge reads only `brain_symbol.source_text`
  which begins at the declaration line. No FFI bridge can be derived for the canonical Rust↔C ABI export.
- RUST-B-03 (`::` import paths unresolved) means Rust imports never participate in `import-path`
  bridges; the module arm only works for path-like specifiers, not Rust module paths.
- `src/ast/cross-language-relationship-mapper.ts:478-500` detects Rust HTTP endpoints by regex over
  raw content; `detectFFIRelationships` (`:2239-2315`) has Rust FFI patterns but they exercise the
  legacy `CrossLanguageIntelligence` path and were not verified as persisted through the evidence pass.
  Suspected mismatch, not measured in scope.
- `deriveBridgeEdges` declares `NATIVE_LANGS` including `rust` and pairs by exact symbol name; once
  RUST-B-02 is fixed, the Rust side can pair with C/C++ — no additional pairing change identified.

---

## Suspected / unverified

1. **Where-clause subject emission direction.** `where anyhow::Error: From<String>` emits
   `references g -> Error` (`real-rust-analyzer.ts:1696-1731`), i.e. the enclosing function depends
   on the *subject* type of a where predicate. The fixture `where-clause-bounds-798` pins this
   behavior, so it is likely intended by the lane contract, but the docs table (`rust.md:72`) says
   "where-clause bounds → references(declaration -> bound leaf)" which reads as the bound side. Not
   counted as a defect; clarify wording if this is reviewed again.
2. **`member-owner-resolution` does not cover Rust.** Rust emits `metadata.qualified` (receiver
   expression) but no `metadata.owner`/`ownerIdentity`; passes in `src/ast/member-owner-resolution.ts`
   key on PHP/JS keys and PHP-specific metadata. This is likely by design (Rust itself re-spells
   same-file `T::m` targets in `publishQualifiedCallTargets`), but no Rust test asserts it.
3. **Docs `RUST_STATE` / `rust.md` arm numbers** were not re-measured here; no corpus is present.
   The numbers remain claims from the committed logs, not verified in this pass.
4. **`#[macro_export]` with `pub`** — `isPublic(node)` is also false for a no-visibility macro; only
   the sibling-attribute test would recover it, which is RUST-B-01.
5. **`implTrait` / `dyn Trait` in impls** — handled by `implSelfTypeName`; no edge issue found in
   probes (`impl fmt::Display for X` emitted `implements X -> Display` correctly, but without the
   `importedName` claim, since the trait path was not imported).
