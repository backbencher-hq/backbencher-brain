# Rust review — Pass D: oracle differential and fixture gaps

Status: in progress

Scope:
- Independent oracle: compare the analyzer's output against a hand-derived expectation on
  targeted Rust snippets and against the fixture corpus; find false negatives and false positives.
- Corpus sample: run `script/m14/diagnose-incoming.mts rust rs 80 /home/ishaq2321/bb_tests/repositories`
  or the incoming gate over a sample; classify causes (format mismatch, ambiguity, external, missing emitter).
- Construct coverage: read the Rust grammar node-types and spec; identify constructs with no symbol
  or no relationship where the ontology expects one (e.g. closures, trait objects, async, macros,
  module paths, re-exports, associated types, generics, where-clauses, pattern bindings).
- Fixture gaps: missing fixtures for known constructs.

Deliverable: findings into this file with ID `RUST-D-NN`, severity, exact file:line, evidence, and a concrete fix.
