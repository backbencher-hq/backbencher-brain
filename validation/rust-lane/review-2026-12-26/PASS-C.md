# Rust review — Pass C: store-side pipeline, fixtures/mutants, docs, grammar/perf

Status: in progress

Scope:
- Store-side: `src/ast/rust-field-vs-method-rebind.ts`, `src/ast/rust-calls-to-field-refusal.ts`,
  Rust branches of `member-owner-resolution.ts`, `import-resolution.ts`, `parallel-indexer.ts`,
  `member-call-name-only-refusal.ts`, engine analyzer wiring.
- Fixtures: `validation/m14/fixtures/rust/*` (43 pairs), `script/m14/run-fixtures.ts --lang rust`,
  `script/m14/rust-lane-mutants.ts`, differential/truth scripts.
- Docs: `docs/analyzers/rust.md`, `validation/m14/verification/RUST-STATE.md`,
  `script/m14/spec/rust-completeness.json`, `validation/m14/instruments/rust/incoming-declaration.json`.
- Sign-off gate: `bun run script/m14/verify-final-round-signoff.ts --lang rust`.
- Performance: analyzer walk cost, caches, global state.

Deliverable: findings into this file with ID `RUST-C-NN`, severity, exact file:line, evidence, and a concrete fix.
