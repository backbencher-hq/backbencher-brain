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
| RUST-W6-X-01 | Medium | cross-language | Rust emitted no import-path bridge facts (`use`/`mod` graph only on legacy evidence) | PASS-W6-B-XL.md | FIXED (2e0f71873) | extractImportFacts gains a rust branch (crate/self/super/relative, inline mounts, mod declarations; std/core/alloc refused); probes: src/flags.rs, src/foo/a/b.rs, src/a.rs; rust<->typescript pair verified; langs gate gains the import-path expectation |
| RUST-W6-X-02 | Medium | cross-language | C++ `__declspec(dllexport)` symbol emitted ffi AND abi-link, giving two C++<->Rust links for one hand-off | PASS-W6-B-XL.md | FIXED (2a0475100) | ABI bind-pair groups dedupe per (key, define lang, request lang), preferring ffi; probe: one ffi link |
| RUST-W6-X-03 | Low | cross-language | cbindgen `.h` banner and uniffi bindings had no generated-code convention | PASS-W6-B-XL.md | FIXED (a83df6e8f) | cbindgen marker emits src/lib.rs candidates; `_uniffi.rs`/`.uniffi.rs` link the sibling `.udl`; schema gate asserts both (114 checks) |
| RUST-W6-X-04 | Low | cross-language | lapin/amqprs basic_publish/basic_consume produced no message-contract facts | PASS-W6-B-XL.md | FIXED (815c3b46f) | lapin `basic_publish(exchange, routing_key)` -> requests, `basic_consume(queue)` -> defines; amqprs BasicPublishArguments routing key; broker gate asserts them (49/49) |
| RUST-W6-X-05 | Low | cross-language | build.rs `tonic_build::configure().compile(...)` produced no fact | PASS-W6-B-XL.md | FIXED (f170504db) | `.compile(..)` on a tonic receiver emits generated-code per proto |
| RUST-W6-X-06 | Info | docs | rust.md "Not covered today" stale; new mechanisms undocumented | PASS-W6-B-XL.md | FIXED (f1579b031) | cross-language section documents import-path, lapin/amqprs, cbindgen/uniffi, tonic builder |
| RUST-W6-R-01 | P2 | uses | module-qualified const reads (`m::MK`) published no uses | PASS-W6-A-REL.md | FIXED (91f8910f6) | scoped path prefix consulted against valueOwners; S::K stays refused; oracle mirrors it; differential 0/0 |

## Review passes

- Pass W6-A — receiver-evidence expansion + residual classification deep dive
- Pass W6-B — cross-language bridge correctness/coverage (Rust + counterparts)
- Pass W6-C — perf wiring (node.id cache) + docs/declaration truth

## Fix log

_Appended as fixes land._
