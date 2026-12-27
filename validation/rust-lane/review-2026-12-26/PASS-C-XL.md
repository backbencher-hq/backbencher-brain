# PASS-C-XL — Rust lane cross-language review (second round)

Worktree: `/home/ishaq2321/mcp/backbencher-brain/.agents/worktrees/rust` (branch `rust`)
Date: 2026-12-27
Scope: read-only review of `src/ast/cross-language-bridges.ts`,
`src/ast/cross-language-evidence.ts`, `src/ast/cross-language-relationship-mapper.ts`,
`docs/analyzers/rust.md`.

**Verdict: the Rust lane's stored cross-language participation is currently
HTTP-route-invisible, subprocess-invisible, generated-code-invisible for the dominant
Rust generators, and has one wrong-candidate defect in the new `::` resolver.**
`ffi` is the only mechanism that can actually fire for Rust today (and it can, via
`metadata.ffiExport`). Details below.

Probes used (kept under `.tmp-probes/`):
`probe-rust-xlang.ts`, `probe2.ts` — run with `npx tsx`.

## Findings

| ID | Severity | File:line | Evidence | Fix |
|---|---|---|---|---|
| RUST-X-01 | **High** | `src/ast/cross-language-bridges.ts:994-1012` (`ROUTE_DEFINITIONS`), `:1615` (`defineHosts`), `:1551-1571` (candidate query) | No `rust` host in `ROUTE_DEFINITIONS`; `defineHosts` is `["javascript","typescript","tsx","jsx","python","java","kotlin","scala","dart","go"]` — no `"rust"`. The candidate symbol query (`:1551`) only LIKEs C#/JS/Python/etc. markers; a Rust handler symbol's `source_text` starts at the `fn` line, so even an added LIKE would not see `#[get("/x")]`. The analyzer DOES emit `exports(handler -> "/path")` for axum/actix attributes (`src/ast/real-rust-analyzer.ts:3401-3413`), carrying the route path in `target_external`, but `deriveHttpContract` never reads those rows. A Rust route therefore can **never** be recorded as a definition, so a TS `fetch` / Python `requests` to it can never pair. | Add a Rust definition source in `deriveHttpContract`: query `brain_relationship r JOIN brain_symbol ss ON ss.id = r.source_symbol_id JOIN brain_file sf ON sf.id = ss.file_id WHERE r.project_id = ? AND r.relationship_type = 'exports' AND r.target_external LIKE '/%' AND lower(sf.language) = 'rust'`, and push each into `defs` with `{fileId: ss.file_id, symbolId: ss.id, symbolName: ss.name, language: 'rust'}` (same shape as `composed` routes at `:1737-1738`). That is the exact edge the analyzer already stores; no new regex table entry is needed. Optionally also add a `rust` host + `#[get(…)` regex to `ROUTE_DEFINITIONS` and `"rust"` to `defineHosts` for file-level scanning, in which case `handlerForMatch` needs a Rust branch (next non-attribute `fn name`) — but reading the `exports` edge is the sound route. Also add `"rust"` to `ROUTE_PARAM_FAMILIES` (`:1037`) so axum `{id}` patterns match. |
| RUST-X-02 | **High** | `src/ast/cross-language-bridges.ts:699` (`SPAWN_CALL`), `:719-729` (candidate query) | `SPAWN_CALL` has no `Command::new` arm (probe: `spawn.test('Command::new("python3").arg("s.py")') === false`). The candidate SQL selects only `spawn`/`exec`/`subprocess`/`os.system`/`child_process`, so a Rust `std::process::Command` symbol is never fetched. Rust subprocess bridges are impossible. | Add `Command\s*::\s*new` (and `std\s*::\s*process\s*::\s*Command`) to `SPAWN_CALL`, and add `OR s.source_text LIKE '%Command::new%'` (or `%Command::%`) to the query at `:725-727`. `QUOTED_LITERAL`/`SCRIPT_EXTS` already handle `.rs`; the call site is in the body, so `argText` will carry the script literal. |
| RUST-X-03 | **Medium** | `src/ast/cross-language-evidence.ts:937-987` (`resolveSpecifierCandidates` `::` arm), probe `self::x @ src/foo.rs -> ["src/x.rs","src/x/mod.rs"]` | Two wrong/unnecessary candidate classes: (a) `self::x` from a non-`mod.rs` module file uses `importerDir` (`src`), but in Rust `foo.rs` is the module `foo`, whose child `self::x` is `src/foo/x.rs`, not `src/x.rs`. A real `src/x.rs` in the project would be returned as the target of a `self::x` import — a wrong candidate that can become a wrong `import-path` mark (any cross-family candidate edge whose target happens to be that file). (b) `crate::` walks **every** ancestor directory (`:948-964`), not just the crate root, producing cross-crate candidates (`crate::x @ crates/core/src/foo.rs` -> `crates/core/src/x.rs`, `crates/core/x.rs`, `crates/x.rs`); and `crate::Config` (single upper-case leaf) yields `["src/.rs","src/mod.rs"]` — `src/mod.rs` is a real path that could falsely match. | Compute the module directory of the importer the Rust way: `moduleDir = basename is 'mod.rs' | 'lib.rs' | 'main.rs' ? dirname : dirname + '/' + stem`. `self::` uses `moduleDir`; `super::` uses the parent of `moduleDir`. For `crate::`, resolve the root once per importer: the nearest ancestor containing `lib.rs`/`main.rs` (needs the project file set passed into the resolver, or filter candidates in `targetsNamedBy` by checking that the ancestor's `lib.rs`/`main.rs` is in `idByRelPath`); do not emit ancestors above the crate root. Reject `eff.length <= 1` for `crate::` (no `.rs`/`mod.rs` candidates). |
| RUST-X-04 | **Medium** | `src/ast/cross-language-bridges.ts:443-476` (`GENERATED_CONVENTIONS`), `:555-564` (marker query) | No Rust entry in `GENERATED_CONVENTIONS` (no `.rs` protobuf/tonic/prost naming convention). The marker query matches `source_text` of symbols, but a generated-file banner (e.g. `// @generated by prost-build`) is a **comment above the first declaration** and therefore outside the symbol's `source_text` slice — the same defect RUST-B-02 fixed for `#[no_mangle]`. No `build.rs`/`include!(concat!(env!("OUT_DIR"), ...))` handling either. Tonic/prost `.rs` files will rarely produce a `generated-code` row. | Add conventions: prost/tonic output (`x.v1.rs`, `*_pb2.rs` if present) with `sourceExts: ["proto"]`; and/or read file-level markers (scan `brain_file` content / store a file-level generated marker) rather than symbol `source_text`. For `build.rs` + `include!(concat!(env!("OUT_DIR"), "/x.rs"))`, resolve the OUT_DIR name against the `.proto` sibling. |
| RUST-X-05 | **Medium** | `src/ast/cross-language-evidence.ts:937-1028` (module/chain interaction) | With the `::` arm, Rust files **can** chain: `resolveChainSpecifier` uses the same resolver, and `packageImportLangs` includes `rust` (`:565`), so no Rust-specific block. But `::` candidates are only `.rs`/`mod.rs` files (never a directory), so the `filesByDir` package expansion is dead for `crate::`/`self::`/`super::` via this arm; and because the chain arm falls back to **basename** matching (`:643-661`), a Rust `crate::foo` that resolves to nothing path-wise can still reach `foo.rs` elsewhere by unique basename — a chain false reach, not a `crate::` path hit. | Document/limit: either exclude non-C/C++ languages from the basename fallback in `resolveChainSpecifier` (run it only when the importer is C/C++), or require the basename fallback to ignore `.rs` targets. The `crate::` path arm itself is chain-capable, so no blocker. |
| RUST-X-06 | **Low** | `src/ast/cross-language-bridges.ts:908-915` (FFI query), `:929` (`marked`) | Rust FFI path is sound in principle: analyzer publishes `metadata.ffiExport` (`real-rust-analyzer.ts:4285-4314`), persisted to `annotations` (`parallel-indexer.ts:7734-7736`), and the bridge accepts `annotations LIKE '%ffiExport%'` + `/"ffiExport"\s*:\s*true/`. Remaining false-positive vector: the query also selects any symbol whose `source_text` contains `no_mangle`/`export_name`, and `decl.test` (`/\[(?:no_mangle|...|export_name)/`) can be satisfied by a doc comment containing `#[no_mangle]` inside the body. `marker` stored in metadata is the regex source (`decl.test.source.slice(0,60)`), not the matched attribute, which is a weak citation. | Restrict the body-regex fallback to attributes at the start of the body / prefer the annotation check for Rust (`language === 'rust'` -> require `marked`), and store the actual matched text as `marker`. No change needed to the far-side pairing. |
| RUST-X-07 | **Low** | `src/ast/cross-language-relationship-mapper.ts:485-500` (Rust HTTP regexes), `:2290-2300` (Rust FFI regexes) | Mapper is an analysis API, not the stored index path (`cross-language-intelligence.ts:40-70` states the mapper's only consumer has no index-path caller; confirmed `mapCrossLanguageRelationships` is only called at `cross-language-intelligence.ts:720` inside the analysis function). Its Rust HTTP patterns are well-formed (URL is a capture group; `extractUrlFromMatch` skips the verb group), but the Rust FFI patterns (`extern "C"`, `unsafe {`, `libc::`, `bindgen`) are broad and would produce false FFI claims if the analysis API is ever wired in. Not a stored false-claim source today. | Leave as-is for the index; if the analysis API is ever persisted, gate on `metadata.ffiExport`/`#[no_mangle]` rather than `unsafe {`. |
| RUST-X-08 | **Info** | `docs/analyzers/rust.md:47, 70` | The doc claims `#[get("/path")]` -> `Exports` edge and that `pub` items export. Confirmed true at the analyzer level (`real-rust-analyzer.ts:3401-3413`). The doc makes **no** cross-language claim (no mention of HTTP-contract/subprocess/generated bridges), which is consistent with the gaps above; it should not be read as implying Rust participates in those bridges. | Optional: add one line to rust.md's limits noting route attributes are emitted as `exports` but the cross-language HTTP-contract bridge does not yet read Rust routes (until RUST-X-01); and that `std::process::Command` is not yet a subprocess bridge (until RUST-X-02). |

## Summary of required table/query changes (exact)

1. **HTTP contract (RUST-X-01)**: in `deriveHttpContract`, add the `exports`-edge
   definition query (Rust route path in `brain_relationship.target_external`, handler in
   `source_symbol_id`) and feed `defs`; add `"rust"` to `defineHosts` only if also
   adding a Rust `ROUTE_DEFINITIONS` row and `handlerForMatch` branch. Add `"rust"` to
   `ROUTE_PARAM_FAMILIES`.
2. **Subprocess (RUST-X-02)**: add `Command\s*::\s*new` to `SPAWN_CALL` and
   `%Command::new%` to the candidate SQL.
3. **`::` resolver (RUST-X-03)**: module-dir rule for `self::`/`super::`; crate-root-only
   ancestors for `crate::`; guard empty `eff` after upper-case leaf stripping.
4. **Generated code (RUST-X-04)**: add Rust conventions and file-level marker scan.

## Probe evidence (verbatim)

```
"crate::x" @ src/foo.rs -> ["src/x.rs","src/x/mod.rs"]
"crate::x" @ crates/core/src/foo.rs -> ["crates/core/src/x.rs","crates/core/src/x/mod.rs","crates/core/x.rs","crates/core/x/mod.rs","crates/x.rs","crates/x/mod.rs"]
"crate::x" @ src/ast/foo.rs -> ["src/ast/x.rs","src/ast/x/mod.rs","src/x.rs","src/x/mod.rs"]
"self::x" @ src/foo.rs -> ["src/x.rs","src/x/mod.rs"]          # WRONG (should be src/foo/x.rs)
"self::x" @ src/foo/mod.rs -> ["src/foo/x.rs","src/foo/x/mod.rs"]
"self::x" @ src/foo/bar.rs -> ["src/foo/x.rs","src/foo/x/mod.rs"]
"super::x" @ src/foo.rs -> ["x.rs","x/mod.rs"]                 # WRONG (module parent of foo.rs is crate root, so src/x.rs)
"crate::Config" @ src/foo.rs -> ["src/.rs","src/mod.rs"]       # WRONG candidate (src/mod.rs is real)
"crate::foo::x" @ src/foo/mod.rs -> ["src/foo/foo/x.rs", ... ,"src/foo/x.rs",...]
"foo::bar" @ src/foo.rs -> ["src/foo::bar", "src/foo::bar.ts", ...]  # garbage fallthrough candidates
```
