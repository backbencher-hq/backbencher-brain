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
| RUST-E-06 | P2 | performance | PARTIAL | remaining whole-tree passes not merged; ~65–130 ms/file analyze vs ~4–10 ms parse |
| RUST-E-13 | P3 | performance | PARTIAL | function-item list shared between two passes; two more per-function body walks remain |
| RUST-E-09 | P3 | claims | OPEN (low) | no-manifest ancestor stat per claim |

## Wave 3 issue table

| ID | Sev | Area | Issue description | Issue (evidence) | Status | Fix / verification |
|---|---|---|---|---|---|---|
| RUST-W3-X-01 | High | cross-language | short client receiver (`let c = reqwest::Client::new(); c.get("…")`) and `.request(Method::GET, uri)` emitted no http-contract fact | PASS-W3-B-XL.md; probe 5/13 client forms | FIXED (03cf8179b) | client var/param tracking + request(method, path); probe 9/11 forms emit |
| RUST-W3-X-02 | High | cross-language | `#[route("/a", post)]` emitted key `GET /a`; `#[route("/b", method = "DELETE")]` emitted `GET /b` (method check read the token_tree whole) | PASS-W3-B-XL.md | FIXED (03cf8179b) | verb from token_tree text; no verb -> no fact |
| RUST-W3-X-03 | Medium | cross-language | actix `web::resource`, warp `path(...).and_then(...)` routes not extracted | PASS-W3-B-XL.md | FIXED (166b8eada) | actix/warp arms added; probe emits GET /b, GET /d, GET /c, GET /users/id with handlers |
| RUST-W3-X-04 | Medium | cross-language | tonic/gRPC facts absent; proto schema-contract self-pairs so it never links to Rust | PASS-W3-B-XL.md | OPEN (design) | needs a schema-contract defines×requests join (pairing rule change) + tonic impl/client arms |
| RUST-W3-X-05 | Medium | cross-language | generated .rs convention / build.rs / OUT_DIR not covered (banners with source are) | PASS-W3-B-XL.md | OPEN | — |
| RUST-W3-X-06 | Low | cross-language | `#[link(name=…)]` library fact not extracted | PASS-W3-B-XL.md | OPEN (low) | — |
| RUST-W3-X-07 | Medium | gates | langs/schema/graph/flow gates had 0 Rust references; route-method + client defects ungated | PASS-W3-B-XL.md | FIXED (504bb3953) | Rust case in verify-bridge-langs (route POST/DELETE, client var, request, ffi, subprocess, comment negative) + prost banner in verify-bridge-schema; 62/62 and 83 checks pass |
| RUST-W3-X-09 | Low | docs | rust.md cross-language section stale (extern "C" covered, banners covered, broker omitted) | PASS-W3-B-XL.md | FIXED (this wave) | docs section updated |
| RUST-W3-R-01 | P1 | receiver | generic-parameter field type re-spelled onto same-named local struct (`T::m`) | PASS-W3-A-RESIDUAL.md | FIXED (ef34d7a0e) | field-type map skips generic-parameter field types; receiverExprType rejects generic params |
| RUST-W3-R-02 | P1 | receiver | module-qualified field type (`b: a::Bar`) re-spelled onto another module's `Bar::m` | PASS-W3-A-RESIDUAL.md | FIXED (ef34d7a0e) | field map records only bare nominal types |
| RUST-W3-R-03 | P1 | receiver | duplicate struct names across modules collide in receiverFieldTypes | PASS-W3-A-RESIDUAL.md | FIXED (ef34d7a0e) | ambiguous struct names skipped |
| RUST-W3-R-04 | P1 | metadata | `_receiverTypeCandidate` leaked on files with no declared members (early return) | PASS-W3-A-RESIDUAL.md | FIXED (ef34d7a0e) | cleanup runs unconditionally |
| RUST-W3-R-05 | P2 | reads | lifetime identifier (`'de`, `'l`) published spurious `uses` | PASS-W3-A-RESIDUAL.md | FIXED (ef34d7a0e) | lifetime parent guard in handleIdentifierRead |
| RUST-W3-R-07 | P2 | declaration | 6 unruled edges (138,501 vs 138,495 rulings) | PASS-W3-A-RESIDUAL.md | FIXED (c028479e7) | declaration refreshed from the wave-3 arm |
| RUST-W3-R-08 | P3 | claims | bare derive arg has no packageScope | PASS-W3-A-RESIDUAL.md | OPEN (low; few dozen rows) | — |
| RUST-W3-R-09/10/11 | P3 | claims | implements/decorates/imports residuals are legitimately unclaimed | PASS-W3-A-RESIDUAL.md | WONTFIX (classified, ruled) | — |
| RUST-W3-R-12 | P3 | symbols | wave-2 fixes verified in-tree | PASS-W3-A-RESIDUAL.md | VERIFIED | — |

## Review passes (read-only, parallel)

- Pass W3-A — unresolved/ambiguous residual classification + receiver evidence audit
- Pass W3-B — cross-language bridge audit under the XL contract (Rust facts, gates, fixtures)
- Pass W3-C — perf + docs + declaration truth

## Fix log

_Appended as fixes land._
