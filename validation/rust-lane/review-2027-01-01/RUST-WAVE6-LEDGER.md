# Rust analyzer — wave 6 ledger (2027-01-01)

Branch: `rust-wave6-2027-01-01` (worktree `.agents/worktrees/rust-wave6-2027-01-01`).
Base: `main` at `0ed36be56` (wave 5 merged).
Previous: `validation/rust-lane/review-2026-12-31/RUST-WAVE5-LEDGER.md`.

## Mission

Sixth-wave pass: verify the wave-5 merge is in main, then hunt down the remaining
unresolved/ambiguous/absent/badly-resolved relationships and the Rust cross-language surface.
Go deeper on receiver-evidence expansion, qualified leaf reads, and bridge correctness
(including C/C++/C#/ObjC counterparts). Keep docs/ledger/declaration truthful, verify, merge.

Baseline: `bun run script/m14/run-fixtures.ts --lang rust` → 45/45 pass; `tsc --noEmit` clean.

## Carried open items

| ID | Sev | Area | Status | Note |
|---|---|---|---|---|
| RUST-W5-P-01 | P2 | performance | OPEN | node.id-keyed parent/type cache (~2.4x) needs read-site wiring |
| RUST-W4-P-01 | P2 | performance | RULED (lane-external) | engine-level Node.prototype patch, superseded by W5-P-01's per-analyzer route |
| RUST-W5-R-05 | P2 | uses | WONTFIX | S::K associated const leaves stay out (docs align) |

## Wave 6 issue table

| ID | Sev | Area | Issue description | Issue (evidence) | Status | Fix / verification |
|---|---|---|---|---|---|---|

## Review passes

- Pass W6-A — receiver-evidence expansion + residual classification deep dive
- Pass W6-B — cross-language bridge correctness/coverage (Rust + counterparts)
- Pass W6-C — perf wiring (node.id cache) + docs/declaration truth

## Fix log

_Appended as fixes land._
