# Rust analyzer — wave 4 ledger (2026-12-29)

Branch: `rust-wave4-2026-12-29` (worktree `.agents/worktrees/rust-wave4-2026-12-29`).
Base: `main` at `259404050`.
Previous: `validation/rust-lane/review-2026-12-28/RUST-WAVE3-LEDGER.md` (wave 3) and
`validation/rust-lane/review-2026-12-26/RUST-LEDGER.md` (waves 1–2).

## Mission

Keep perfecting the Rust lane: resolve as many unresolved / absent / unexplained / ambiguous
relationships as possible across all relationship types, verify and extend Rust cross-language
relationships under the bridge contract, fix defects, keep docs/ledger/declaration truthful,
merge to main only when green.

Baseline: `bun run script/m14/run-fixtures.ts --lang rust` → 45/45 pass.

## Carried open items from waves 1–3

| ID | Sev | Area | Status | Note |
|---|---|---|---|---|
| RUST-E-06 | P2 | performance | PARTIAL — RULED | cost is web-tree-sitter node-wrapper marshalling; TreeCursor rewrite + pass fusion not done (large refactor) |
| RUST-E-13 | P3 | performance | PARTIAL | shared function-item traversal landed; remaining body walks belong to the E-06 pass-fusion question |
| RUST-W3-X-05 | Medium | cross-language | PARTIAL | `.pb.rs` convention + `build.rs compile_protos` landed; bare `x.rs` generated names and `include!(env!("OUT_DIR"))` remain |
| RUST-W3-X-06 | Low | cross-language | WONTFIX (by design) | `#[link]` has no counterpart artifact in the index |

## Wave 4 issue table

| ID | Sev | Area | Issue description | Issue (evidence) | Status | Fix / verification |
|---|---|---|---|---|---|---|
| RUST-W4-X-01 | High | cross-language | tonic server impl was marked by `/tonic/` over the whole impl body, so `impl Display for Foo` with a tonic call/comment emitted a gRPC service | PASS-W4-B-XL.md | FIXED (1c71d294f) | requires the `#[tonic::async_trait]` attribute sibling and a non-std trait |
| RUST-W4-X-02 | High | cross-language | any `*Client<…>` type (DbClient/RedisClient/OtherClient) emitted gRPC requests | PASS-W4-B-XL.md | FIXED (1c71d294f) | requires tonic evidence (`Channel` generic or `tonic::` path) |
| RUST-W4-X-03 | High | cross-language | `grpcKeyMatches` compared only service leaf + RPC, so `a.Hello/SayHello` matched `b.Hello/SayHello` | PASS-W4-B-XL.md | FIXED (1c71d294f) | full package equality when both keys are qualified; bare↔qualified still matches the leaf |
| RUST-W4-X-04 | Medium | cross-language | actix/warp verb read from the whole call text, so `web::resource("/get").route(web::post())` emitted GET /get | PASS-W4-B-XL.md | FIXED (1c71d294f) | verb read from the verb-builder AST node; no verb → `*` (never fabricated GET) |
| RUST-W4-X-05 | Medium | cross-language | subprocess emitted for any `.py` literal, incl. `python scripts/tool.py` command strings and nonexistent files | PASS-W4-B-XL.md | FIXED (1c71d294f, ef2ddd18f) | whitespace literals refused; a self-pair whose target file is absent from brain_file materialises no link |
| RUST-W4-X-06 | Medium | cross-language | Rust broker facts fired for std mpsc `tx.send("hello")` / `bus.subscribe("x")` | PASS-W4-B-XL.md | FIXED (1c71d294f) | requires broker import or broker-shaped receiver; rdkafka/nats still emit |
| RUST-W4-X-07 | Medium | cross-language | build.rs `compile_protos("proto/ghost.proto")` linked a nonexistent proto | PASS-W4-B-XL.md | FIXED (ef2ddd18f) | self-pair link dropped when the target file is absent from brain_file (fact retained) |
| RUST-W4-X-08 | Medium | cross-language | client vars were file-level, so a reqwest Client in one fn made `c.get(...)` in a later fn a request | PASS-W4-B-XL.md | FIXED (1c71d294f) | client vars scoped per enclosing function; qualified constructors only |
| RUST-W4-R-01 | P1 | calls | a bare call of a name bound by a local binder (let/param/for/match/closure) still called the file's item | PASS-W4-A-REL.md | FIXED (ef2ddd18f, 8dfa0cba4) | handleCallExpression consults fnBindings; let-init-of-same-name (`let ov = ov()`) and callable value bindings (fn ptr/Fn bound/closure) keep the call; other binders suppress it |
| RUST-W4-R-02 | P1 | claims | a shadowed callee still got the importedName claim | PASS-W4-A-REL.md | FIXED (8dfa0cba4) | no name/prelude claim for a shadowed value call |
| RUST-W4-R-13 | P2 | contains | duplicate `contains` rows for same-named members under one owner (inherent + trait impl) | PASS-W4-A-REL.md | FIXED (ef2ddd18f) | deduped by source::target |
| RUST-W4-S-01 | P1 | symbols | raw identifiers split at reference sites (`fn r#foo` + `foo()` → target `foo` no symbol) | PASS-W4-C-SYMPERF.md | FIXED (87a949437) | canonicalIdent strips `r#` at symbol/edge boundaries |
| RUST-W4-S-02 | P1 | symbols | enum variants always private | PASS-W4-C-SYMPERF.md | FIXED (87a949437) | variant inherits its enum's visibility |
| RUST-W4-S-03 | P1 | symbols | `extern "C" { pub static }` lacked isDeclaration | PASS-W4-C-SYMPERF.md | FIXED (87a949437) | metadata.isDeclaration set for statics inside extern blocks |
| RUST-W4-S-05 | P2 | symbols | attribute markers matched argument substrings (`#[allow(deprecated)]` → Deprecated API) | PASS-W4-C-SYMPERF.md | FIXED (a340c61d0) | classify by the attribute's own name |
| RUST-W4-D-01 | P1 | policy | regex literal in the analyzer broke the zero-regex invariant | PASS-W4-C-SYMPERF.md | FIXED (8dfa0cba4) | pure code-point helpers; regex census gate PASSED |
| RUST-W4-D-02 | P2 | docs | declaration prose stale vs its own closure | PASS-W4-C-SYMPERF.md | FIXED (2d61127d6) | prose counts refreshed |
| RUST-W4-D-03/04 | P3 | docs | fixture count 43→45; parseErrors wording | PASS-W4-C-SYMPERF.md | FIXED (fd7d8b513) | docs corrected |
| RUST-W4-R-06 | P2 | receiver | typed static/const receivers not consumed (`static X: Foo` then `X.m()`) | PASS-W4-A-REL.md | FIXED (53b297d9b) | module-scope const/static written types recorded per name (conflicting -> null); `X.m()`/`C.m()` resolve the receiver member through the same file-declares-the-member-key guard. Enum-payload pattern bindings stay open (0 measurable sites in the corpus). |
| RUST-W4-R-07 | P2 | exports | `pub use m::*;` glob re-export published no exports | PASS-W4-A-REL.md | FIXED (80bac2ee4) | an inline module's public names expand into re-exports (exports edge + metadata.reExports); a file/foreign module glob binds nothing locally but keeps its imports row |
| RUST-W4-S-04 | P2 | symbols | `#[cfg(test)]` items publish normally (no cfg model) | PASS-W4-C-SYMPERF.md | WONTFIX (ruled) | a file-level analyzer cannot evaluate cfg conditions; publishing the item without a cfg annotation is the honest one-file state, and the existing `patterns: ["Testing"]` metadata already records the test attribute where present. A cfg model needs a crate-level config, which the lane does not have. |
| RUST-W4-P-01 | P2 | performance | caching node.parent per tree is the big lever | PASS-W4-C-SYMPERF.md | OPEN — MEASURED, NOT APPLIED (lane-external) | the A/B probe re-confirmed it (parent cache ~2.4×, type+parent ~4× on a load-contended run; output hash identical). Applying it means patching web-tree-sitter's Node.prototype (or a per-analyzer wrapper) engine-wide — every language, not a lane change; left for an engine-level decision. |
| RUST-W4-R-12 | P3 | differential | calls oracle has no shadowing mirror (silent on R-01) | PASS-W4-A-REL.md | FIXED (3e09d9c8b) | oracle mirrors the shadowing rule (callable value bindings keep the call; non-callable binders suppress it), scope-keyed fn-local use bindings, callable-type/Fn-bound checks (fn pointers, dyn/impl Fn, closure + nested fn params) and raw-ident canonicalisation |
| RUST-W4-R-08 | P2 | overrides | blanket impl with method emits no override (consistent with RUST-D41 ruling) | PASS-W4-A-REL.md | WONTFIX (ruling stands) | — |

## Review passes (read-only, parallel)

- Pass W4-A — unresolved / unexplained / ambiguous relationships across all 14 types
- Pass W4-B — cross-language coverage & correctness under the bridge contract
- Pass W4-C — symbol/construct gaps + performance + docs/declaration truth

## Fix log

_Appended as fixes land._
