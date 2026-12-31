# Rust analyzer — wave 5 ledger (2026-12-31)

Branch: `rust-wave5-2026-12-31` (worktree `.agents/worktrees/rust-wave5-2026-12-31`).
Base: `main` at `3eedca9df`.
Previous: `validation/rust-lane/review-2026-12-29/RUST-WAVE4-LEDGER.md` (wave 4) and the
wave-1..3 ledgers in `review-2026-12-26/` and `review-2026-12-28/`.

## Mission

Fifth-wave exhaustive pass: close every remaining open/partial item from waves 1-4 and the
cross-language audit (RUST-W4-X-09/10/11, RUST-W3-X-05 remainder, perf P-01/E-06/E-13 where
safely possible), go deeper on relationship resolution, symbol extraction, and Rust
cross-language bridge correctness under the bridge contract — including the C / C++ / C# /
Objective-C counterparts the Rust bridge depends on. Fix defects, keep docs/ledger/declaration
truthful, verify with fixtures/differential/gate/XL gates, merge to main only when green.

## Carried open items (from waves 1-4)

| ID | Sev | Area | Status | Note |
|---|---|---|---|---|
| RUST-W4-X-09 | Low | cross-language | OPEN | cardinality `pairCount` is per-bucket (mechanism+key)… verify current main state |
| RUST-W4-X-10 | Low | docs | OPEN | rust.md `build.rs` note stale (compile_protos covered); tonic attribute/client requirements not documented |
| RUST-W4-X-11 | Info | gates | OPEN | XL gates have no tonic cases (X-01/02/03 ungated) |
| RUST-W3-X-05 | Medium | cross-language | PARTIAL | bare `x.rs` generated names and `include!(env!("OUT_DIR"))` remain |
| RUST-W4-P-01 | P2 | performance | OPEN (lane-external) | caching node.parent per tree (~2.4–4× measured) |
| RUST-E-06/E-13 | P2/P3 | performance | PARTIAL | TreeCursor rewrite + pass fusion not done |

## Wave 5 issue table

| ID | Sev | Area | Issue description | Issue (evidence) | Status | Fix / verification |
|---|---|---|---|---|---|---|
| RUST-W5-X-09 | Low | cross-language | bridge cardinality was per-group, so two independent route keys gave the second `M:N` | RUST-W4-X-09; probe w5-card: GET /a 1:1, GET /b M:N | FIXED (9fa219d8d) | pairs collected first, labelled per (mechanism|contractKey) bucket; probe now both 1:1; pattern route with two concrete requests still M:N |
| RUST-W5-X-10 | Low | docs | rust.md said build.rs not covered, omitted tonic attribute/client requirements | PASS-W4-B-XL.md X-10 | FIXED (bdf90a26f) | build.rs compile_protos documented as covered; tonic attribute + Channel/::connect requirement stated |
| RUST-W5-X-11 | Info | gates | XL gates had no tonic cases | PASS-W4-B-XL.md X-11 | FIXED (f1a2bca30) | langs gate gains tonic server/client + negatives (impl Display with tonic comment, DbClient); schema gate gains proto-package route, grpcKeyMatches different-package negative, two-package ambiguity negative |
| RUST-W5-X-03b | High | cross-language | a bare gRPC request paired BOTH of two same-leaf qualified proto definitions | schema-gate negative; probe w5-amb | FIXED (f1a2bca30) | the leaf fallback is withheld when >1 qualified definition shares the leaf (ambiguity refused) |

## Review passes

- Pass W5-A — card/dup/label correctness of cross-language bridge facts from Rust (incl. C/C++/C#/ObjC counterparts)
- Pass W5-B — deep Rust resolution/symbol audit beyond wave 4
- Pass W5-C — perf + docs/declaration truth + gates

## Fix log

_Appended as fixes land._
