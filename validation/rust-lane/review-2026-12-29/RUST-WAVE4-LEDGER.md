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

## Review passes (read-only, parallel)

- Pass W4-A — unresolved / unexplained / ambiguous relationships across all 14 types
- Pass W4-B — cross-language coverage & correctness under the bridge contract
- Pass W4-C — symbol/construct gaps + performance + docs/declaration truth

## Fix log

_Appended as fixes land._
