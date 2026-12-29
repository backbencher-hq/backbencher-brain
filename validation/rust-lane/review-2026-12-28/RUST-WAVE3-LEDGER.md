# Rust analyzer — wave 3 ledger (2026-12-28)

Branch: `rust-wave3-2026-12-28` (worktree `.agents/worktrees/rust-wave3-2026-12-28`).
Base: `main` at `2bd3b8eeb` (XL bridge feature completion).
Previous ledger (waves 1–2, all rows fixed or explicitly partial): `validation/rust-lane/review-2026-12-26/RUST-LEDGER.md`.

## Objective

Close the remaining unresolved/ambiguous relationships, verify and extend Rust cross-language
bridge coverage and correctness under the bridge contract, do the perf pass, keep docs/ledger/
declaration truthful, and merge to main only when green.

## Open carried items from waves 1–2

| ID | Sev | Area | Status | Note |
|---|---|---|---|---|
| RUST-E-06 | P2 | performance | PARTIAL — RULED (wave 3 measurement, PASS-W3-D-RESIDUAL2 §perf) | the cost is web-tree-sitter node-wrapper marshalling (781k `.type`, 205k `childCount`, 102k `child()` on one 136 KB file), not JS loops: caching ancestor chains / enclosingMods gave no win (reverted). The real levers are a TreeCursor rewrite of the whole-tree passes and fusing ~9 passes into 3 — a large refactor with regression risk, not done in this wave. Two concrete wins landed: function-item list shared between the two per-function passes (RUST-E-13) and the isFile stat cache (febb981d7). |
| RUST-E-13 | P3 | performance | PARTIAL | the function-item list is collected once and shared between the two per-function passes (9a63e8de9); the remaining body walks are part of the E-06 pass-fusion question |
| RUST-E-09 | P3 | claims | WONTFIX (checked) | manifest facts are cached per directory including the empty no-manifest result, and workspace discovery is cached per project+dir (RUST_WORKSPACE_DIRS, manifestFactsOf); the per-claim cost is path joins, not per-claim stat. Wave-3 probe on a manifest-less project showed no measurable climb cost. |

## Wave 3 issue table

| ID | Sev | Area | Issue description | Issue (evidence) | Status | Fix / verification |
|---|---|---|---|---|---|---|
| RUST-W3-X-01 | High | cross-language | short client receiver (`let c = reqwest::Client::new(); c.get("…")`) and `.request(Method::GET, uri)` emitted no http-contract fact | PASS-W3-B-XL.md; probe 5/13 client forms | FIXED (03cf8179b) | client var/param tracking + request(method, path); probe 9/11 forms emit |
| RUST-W3-X-02 | High | cross-language | `#[route("/a", post)]` emitted key `GET /a`; `#[route("/b", method = "DELETE")]` emitted `GET /b` (method check read the token_tree whole) | PASS-W3-B-XL.md | FIXED (03cf8179b) | verb from token_tree text; no verb -> no fact |
| RUST-W3-X-03 | Medium | cross-language | actix `web::resource`, warp `path(...).and_then(...)` routes not extracted | PASS-W3-B-XL.md | FIXED (166b8eada) | actix/warp arms added; probe emits GET /b, GET /d, GET /c, GET /users/id with handlers |
| RUST-W3-X-04 | Medium | cross-language | tonic/gRPC facts absent; proto schema-contract self-pairs so it never links to Rust | PASS-W3-B-XL.md, PASS-W3-C-GRPC.md | FIXED (f54def30a, 4619fb383) | proto rpc emits http-contract defines `POST /<pkg>.<Service>/<Rpc>`; Rust tonic impl/client emit defines/requests `POST /<Service>/<Rpc>`; bounded `grpcKeyMatches` pairs qualified↔bare gRPC keys; probes show protobuf↔go and protobuf↔rust links |
| RUST-W3-X-05 | Medium | cross-language | generated .rs convention / build.rs / OUT_DIR not covered (banners with source are) | PASS-W3-B-XL.md | PARTIAL (e285e867b) | `.pb.rs` convention links its sibling `.proto` and is gated (85/85); bare `x.rs`, build.rs and OUT_DIR include remain open |
| RUST-W3-X-06 | Low | cross-language | `#[link(name=…)]` library fact not extracted | PASS-W3-B-XL.md | WONTFIX (by design) | a library name has no counterpart artifact in the index (no shared-object symbol kind); emitting it would pair with nothing and is documented as not covered in rust.md. The ABI symbols inside the extern block ARE extracted as ffi binds. |
| RUST-W3-X-14 | P1 | cross-language | old-plane FFI keyed `#[export_name]` on the Rust identifier, never the ABI name | PASS-C-XL.md RUST-X-14 | FIXED (29ce0a0c6) | analyzer emits ffiExportName; bridge uses it; probe pairs renamed_c |
| RUST-W3-X-13 | P1 | cross-language | worker mapping dropped ffiExport so annotations never carried the marker | PASS-C-XL.md RUST-X-13 | FIXED (29ce0a0c6) | pool-worker forwards ffiExport/ffiExportName |
| RUST-W3-X-10 | P1 | cross-language | old-plane ROUTE_REQUESTS had no Rust client and old Rust HTTP had no defined; legacy arm only | PASS-C-XL.md RUST-X-10 | FIXED (7681d8c62) | Rust request patterns (reqwest/ureq/surf/hyper, Client::new().get, client c) + candidate prefilter; probe pairs a Rust #[get] route with a Rust reqwest::get call |
| RUST-W3-R-13 | P1 | claims | non-root inline-module mount arithmetic: `src/foo.rs` + `mod a { use self::b::T }` claimed `src/a/b.rs` (should be `src/foo/a/b.rs`); `mod tests { use super::util::T }` claimed `src/util.rs` (should be `src/foo/util.rs`) | PASS-W3-D-RESIDUAL2.md; probe w3d-nonroot | FIXED (1f909f51c) | mount is relative to the file's MODULE directory (foo.rs -> dir/foo); lib.rs/main.rs/mod.rs keep the directory; same rule in the xlang resolver; probe now returns the Rust target |
| RUST-W3-X-12 | P1 | cross-language | `super::` evidence resolver ignored inline-module mounts for `self`/`super` file candidates | PASS-C-XL.md RUST-X-12 | FIXED (d8bd2cdc8) | use-import rows carry moduleMount; evidence reads the stored mount per specifier and passes it to resolveSpecifierCandidates; mount-aware self/super arithmetic mirrors rustModuleFileCandidates |
| RUST-W3-X-07 | Medium | gates | langs/schema/graph/flow gates had 0 Rust references; route-method + client defects ungated | PASS-W3-B-XL.md | FIXED (504bb3953) | Rust case in verify-bridge-langs (route POST/DELETE, client var, request, ffi, subprocess, comment negative) + prost banner in verify-bridge-schema; 62/62 and 83 checks pass |
| RUST-W3-X-09 | Low | docs | rust.md cross-language section stale (extern "C" covered, banners covered, broker omitted) | PASS-W3-B-XL.md | FIXED (this wave) | docs section updated |
| RUST-W3-R-01 | P1 | receiver | generic-parameter field type re-spelled onto same-named local struct (`T::m`) | PASS-W3-A-RESIDUAL.md | FIXED (ef34d7a0e) | field-type map skips generic-parameter field types; receiverExprType rejects generic params |
| RUST-W3-R-02 | P1 | receiver | module-qualified field type (`b: a::Bar`) re-spelled onto another module's `Bar::m` | PASS-W3-A-RESIDUAL.md | FIXED (ef34d7a0e) | field map records only bare nominal types |
| RUST-W3-R-03 | P1 | receiver | duplicate struct names across modules collide in receiverFieldTypes | PASS-W3-A-RESIDUAL.md | FIXED (ef34d7a0e) | ambiguous struct names skipped |
| RUST-W3-R-04 | P1 | metadata | `_receiverTypeCandidate` leaked on files with no declared members (early return) | PASS-W3-A-RESIDUAL.md | FIXED (ef34d7a0e) | cleanup runs unconditionally |
| RUST-W3-R-05 | P2 | reads | lifetime identifier (`'de`, `'l`) published spurious `uses` | PASS-W3-A-RESIDUAL.md | FIXED (ef34d7a0e) | lifetime parent guard in handleIdentifierRead |
| RUST-W3-R-07 | P2 | declaration | 6 unruled edges (138,501 vs 138,495 rulings) | PASS-W3-A-RESIDUAL.md | FIXED (c028479e7) | declaration refreshed from the wave-3 arm |
| RUST-W3-R-08 | P3 | claims | bare derive arg has no packageScope | PASS-W3-A-RESIDUAL.md | WONTFIX | a bare derive arg could only be claimed when a Cargo dependency is literally named the trait (`Serialize`, `Clone`) — a manifest package name is case-sensitive and never matches the trait; claiming would assert a manifest relationship that does not exist. |
| RUST-W3-R-09/10/11 | P3 | claims | implements/decorates/imports residuals are legitimately unclaimed | PASS-W3-A-RESIDUAL.md | WONTFIX (classified, ruled) | — |
| RUST-W3-R-12 | P3 | symbols | wave-2 fixes verified in-tree | PASS-W3-A-RESIDUAL.md | VERIFIED | — |

## Review passes (read-only, parallel)

- Pass W3-A — unresolved/ambiguous residual classification + receiver evidence audit
- Pass W3-B — cross-language bridge audit under the XL contract (Rust facts, gates, fixtures)
- Pass W3-C — perf + docs + declaration truth

## Fix log

_Appended as fixes land._
