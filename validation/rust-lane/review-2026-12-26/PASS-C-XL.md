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

## Round-2 continuation — re-review at main `2bd3b8eeb` / wave3 worktree (2026-12-28)

The original `rust` worktree is gone; this file lives on in the wave-3 worktree
(`.agents/worktrees/rust-wave3-2026-12-28`). Findings below were re-verified against the
current main state after the XL two-plane contract (`brain_bridge_fact` → `brain_bridge_link`)
and the round-2 XL fixes (9e3d3e9bc, e26b...). Probes: `.tmp-probes/probe-xl-rust-*.mts`.

### Re-check of RUST-X-01..06 (round 1) — all FIXED, one new defect in the fix

| ID | Sev | File:line | Evidence | Fix |
|---|---|---|---|---|
| RUST-X-09 | **P0** | `src/ast/bridge-extract.ts:1859-1899` (`extractRustRoutes`, `#[route]` method) | Probe `probe-xl-rust-route.mts`: Rust `#[route("/a", post)]` → contract key **`GET /a`**; `#[route("/b", method = "DELETE")]` → **`GET /b`**. Root cause: at :1882-1885 the code iterates `childNodes(inner)` of the `attribute` node, whose children are the route name and one `token_tree` whose text is the entire `("/a", post)` string, so `kt in VERB_ATTRS` is never true; `:1887` then `method = "GET"`. The witness recorded is `rust #[route("/a")] on a`, which drops the verb too. This is a **stored false claim**: a POST route is published as a GET contract and can pair with a GET client. | Parse the verb from the token-tree text: find bare identifiers `get|post|put|delete|patch|head|options` outside the first string literal, or `method\s*=\s*"?(\w+)`. If no verb is found, do **not** fabricate GET — emit no route fact (or `*`, if the contract supports it). Add a positive probe for both `#[route("/x", post)]` and `#[route("/x", method="DELETE")]`. |
| RUST-X-10 | **P1** | `src/ast/cross-language-bridges.ts:1757-1794` (`ROUTE_REQUESTS`) | No `rust` host anywhere in the table (`grep -n 'rust'` finds zero entries; line 1786's instance hosts are `dart, java, kotlin, scala` only) and no `reqwest/ureq/surf/hyper` request regex. Probe `probe-xl-rust-old2.mts` T1: a Rust `reqwest::get("http://x/api/users")` client + a Rust route definition yields **0** http-contract rows in the legacy plane (`no route path literal is defined or requested`). The new plane (`extractRustRequests`) does emit the fact, so this is a legacy-plane coverage hole only; it matters where the new-plane extractor does not fire (e.g. `RUST-X-14`). | Add Rust hosts + client regexes to `ROUTE_REQUESTS` (`reqwest\s*::\s*(get|post|...)`, `<var>\.get("…")` guarded by a client-var index, `ureq::…`, `surf::…`, `hyper::…`), or retire the legacy HTTP request arm for Rust once the new plane covers all shapes. |
| RUST-X-11 | **P1** | `src/ast/bridge-extract.ts:1978-1982` (`extractRustRequests` receiver) | Probe `probe-xl-rust-short.mts`: `let c = reqwest::Client::new(); c.get("http://example.com/api/users")` → **0 facts**. The receiver test `/(?:reqwest\|ureq\|surf\|hyper\|Client::new\|client)/i.test(v)` accepts only a receiver whose **text** carries one of those words, so the ordinary call forms — short local `c.get`, `http.get`, `api.get`, `client` aliases, and `.request(Method::GET, …)` (not in `CLIENT_FNS`, `:1965`) — are invisible. This is the same defect class the wave-3 review already recorded (RUST-W3-X-01) and is still present in `main`. | Track `let`-bound client variables (`let c = reqwest::Client::new()` / `Client::builder()…build()` / `reqwest::Client::default()`) and accept `field_expression` calls whose value text is one of them; add `request` to `CLIENT_FNS` with its two-argument shape (`request(Method::GET, "…")`). |
| RUST-X-12 | **P1** | `src/ast/cross-language-evidence.ts:1154-1162` (`super` arm) + `src/ast/real-rust-analyzer.ts` (analysis emits `super::…` with `moduleMount` but the evidence pass only receives the **file path**, no inline-module depth) | Probe `probe-xl-rust-more.mts`/`probe-xl-rust-inl.mts`: source `mod a { mod b { use super::util::Thing; } }` in `src/m.rs` stores `imports: ["super::util::Thing"]`; `resolveSpecifierCandidates("super::util::Thing", "src/m.rs", [], () => true)` → `["src/util.rs","src/util/mod.rs"]`. Inside inline module `a::b`, `super::` is the **inline** module `a` (no file at `src/util.rs`); the candidate is a wrong file. If a real `src/util.rs` exists, an edge to it can be marked `import-path` (false cross-language claim). | The resolver needs the specifier's module-mount depth: the analyzer already knows `enclosingMods` (the `importScope`/`moduleMount` metadata). Carry the mount depth on the Rust `ImportInfo` (e.g. `metadata.moduleMount: ["a","b"]`), and make the evidence pass consume it: each inline mount level shifts the effective module directory before resolving `super::`/`self::`, or refuse to resolve `super::` when a mount exists (honest no-claim). |
| RUST-X-13 | **P1** | `src/ast/pool-worker.ts:2073,2095-2190` (symbol metadata allowlist) vs `src/ast/cross-language-bridges.ts:1332-1333,1376` | The old-plane FFI comment says `metadata.ffiExport` is "stored in `brain_symbol.annotations`". It is **not**: `RealRustAnalyzer` sets `metadata.ffiExport` (`real-rust-analyzer.ts:4454-4483`), but the worker's narrow allowlist forwards only `isDeclaration` (2073) and CSS/markdown/bash keys — `ffiExport` is dropped. Probe `probe-xl-rust-resume.mts` B: `ASTEngine.parseFile` → `metadata.ffiExport = true`; `pool-worker.parseFile` → `metadata: null` for the same symbol. Consequence: through the production index path, `deriveFfi`'s `annotations LIKE '%ffiExport%'` arm (`cross-language-bridges.ts:1358,1376`) **never fires** for Rust; the new-plane extractor does fire (probe `probe-xl-rust-ffi-new.mts`), so the stored bridge still works for `#[no_mangle]`/`export_name` via `brain_bridge_fact`, but any pair relying on the legacy arm (and the comment's claim) is dead. | Forward `ffiExport` in the allowlist (`if (m.ffiExport === true) out.ffiExport = true`) and correct the comment; or, if the legacy Rust FFI arm is retired in favour of the new plane, delete the arm and the comment rather than leaving a claim that the store carries the key. |
| RUST-X-14 | **P1** | `src/ast/cross-language-bridges.ts:1329-1383` (`deriveFfi`, Rust pairing by `decl.name`) | Probe `probe-xl-rust-old2.mts` T2: Rust `#[export_name = "renamed_c"] pub extern "C" fn actual_name()` + C `renamed_c` (no C `actual_name`) → old plane finds **no** FFI pair. The Rust declaration list keys on `row.name` (`actual_name`), not the `export_name` ABI literal. The new plane keys `contractKey` on the ABI name (`renamed_c`, probe `probe-xl-rust-more.mts`), so this is a legacy-plane wrong-name risk, and with the old arm dead (X-13) it is latent. | Store the ABI name on the Rust symbol metadata (`abiName` / `exportName`) and have `deriveFfi` use it as the far-side key for `#[export_name]`; or retire the legacy Rust FFI arm entirely in favour of the new plane. |
| RUST-X-15 | **P2** | `src/ast/bridge-extract-schema.ts:502-513` + `src/ast/bridge-extract.ts:1038-1052` (generated-code) | Neither table carries a `.rs` convention, and the new-plane `extractGeneratedCodeFacts` has no prost/tonic build.rs or `OUT_DIR` arm. `rust.md:262-264` and the wave-3 review's probe agree: prost `.rs` files without a `source:` banner yield **0** facts (`probe-xl-rust-more.mts` 3). The new plane only links a banner that names `source:`. The legacy plane has a `.rs` convention behind a prost/tonic banner (`cross-language-bridges.ts:656`), so the two planes disagree on Rust generated-code coverage. | Either add `.rs` + banner-source conventions and a `build.rs`/`include!(concat!(env!("OUT_DIR"), …))` arm to the new plane, or state in the contract that generated Rust files are banner-only (and keep the legacy banner arm as the fallback). |
| RUST-X-16 | **P2** | `src/ast/bridge-extract.ts:149-155` (Rust dispatch) | No tonic/gRPC arm: `extractRustRoutes/Requests/Subprocess/Ffi` only. `impl Hello for HelloService { async fn say_hello(…) }` and `HelloClient::say_hello(…)` emit **0** bridge facts; `.proto` `service/rpc` facts only self-pair (`bridge-contract.ts:476,527` `schema-contract` selfPair), so proto↔Rust gRPC has no link path. | Add a Rust proto/tonic arm in `extractRustFfi`/new `extractRustGrpc`: detect `#[tonic::async_trait] impl <Service> for <Type>` methods and `*Client` calls, emit `schema-contract` `defines`/`requests` keyed `<pkg>.<Service>.<rpc>` (matching the schema lane's `.proto` key) so the pairing join produces Rust↔proto links. |
| RUST-X-17 | **P3** | `docs/analyzers/rust.md:247-264` | The "Cross-language bridge facts" section is stale against current code: (a) it says `extern "C" { … }` *declarations* are **not covered**, but `extractRustFfi` emits `ffi` `binds` facts for them (probe `probe-xl-rust-more.mts` 2: `puts`, `deflate`); (b) it says http-contract requests are `client.get("…")` — the short-receiver form does not fire (RUST-X-11); (c) it omits that `#[route("/x", post)]` currently loses the verb (RUST-X-09); (d) generated-code "not covered" is true for the new plane but the legacy plane covers prost/tonic banners (`cross-language-bridges.ts:656`). | Update the section: move `extern "C"` declarations to covered; say `#[route("/x", get)]` only (until X-09), that client calls need a `reqwest/ureq/surf/hyper/client`-named receiver (until X-11), and qualify generated-code as banner-only in the new plane. |

## Consolidated round-2 probe evidence (verbatim excerpts)

```
# probe-xl-rust-route.mts  (new plane, main 2bd3b8eeb)
[{"key":"GET /a","witness":"rust #[route(\"/a\")] on a"},
 {"key":"GET /b","witness":"rust #[route(\"/b\")] on b"}]
# both `#[route("/a", post)]` and `#[route("/b", method="DELETE")]` → GET  (RUST-X-09)

# probe-xl-rust-resume.mts
B analyzer ffiExport: [{"type":"function",...,"ffiExport":true}]
B worker metadata:   [null]                                        (RUST-X-13)
D imports: ["super::util::Thing"]  resolve @ src/m.rs: ["src/util.rs","src/util/mod.rs"]  (RUST-X-12)

# probe-xl-rust-short.mts  (new plane)
[]   # `let c = reqwest::Client::new(); c.get("http://example.com/api/users")` → 0 facts  (RUST-X-11)

# probe-xl-rust-old2.mts T1
Rust client -> TS route: http-contract 0 (ROUTE_REQUESTS has no rust host)               (RUST-X-10)
# T2 export_name old plane: ffi 1, foreignSymbol ["actual_name"] (not renamed_c)          (RUST-X-14)

# probe-xl-rust-more.mts
2 ffi facts: add / renamed_c / u / puts / deflate                                         (RUST-X-17 doc false)
3 with-source → gen:users.proto; no-source → []                                           (RUST-X-15)
4 pair rust↔c ffi add → 1:1                                                               (new plane OK)

# probe-xl-rust-http2.mts / pair2.mts
rust #[get("/api/users")] + ts fetch('/api/users') → pair 1:1  (new plane OK)
```

## Re-check of round-1 rows against main 2bd3b8eeb

- **RUST-X-01** (HTTP definitions) — FIXED: old plane reads `exports` edges
  (`cross-language-bridges.ts:3110-3143`) and new plane emits route `defines` facts
  (probe `probe-xl-rust-more`/`http2`); Rust↔TS GET route pairs.
- **RUST-X-02** (subprocess) — FIXED: `SPAWN_CALL` includes `Command::new`
  (`:981`), candidate SQL includes `%Command::new%` (`:1012`); probe re-run yields
  `subprocess: 1` for `std::process::Command::new("python3").arg("scripts/gen.py")`.
- **RUST-X-03** (`::` resolver) — FIXED for `self::`/`crate::`/root-only
  (`cross-language-evidence.ts:1090-1139`); the inline-`mod` `super::` case remains wrong
  (RUST-X-12 above).
- **RUST-X-04** (generated-code) — partial: legacy `.rs` convention + banner added
  (`cross-language-bridges.ts:656`), new plane only banner-with-source (RUST-X-15).
- **RUST-X-05** (chain basename over-reach) — fixed (C/C++ only in `resolveChainSpecifier`).
- **RUST-X-06** (Rust FFI body regex) — fixed in code (`:1376` requires the `ffiExport`
  annotation for Rust), but the annotation never crosses the worker boundary (RUST-X-13),
  so the legacy Rust FFI arm is inert end-to-end.
