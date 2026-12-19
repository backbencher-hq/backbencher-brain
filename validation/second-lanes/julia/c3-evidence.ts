// julia criterion 3 — EVIDENCE VERIFIER for the named-cause classes added to `p1-census.ts`.
//
// A named cause is a claim about a GAP row. The criterion (LEDGER D22) is that the claim is
// (a) true of that row's own metadata/source/store facts and (b) committed in the lane's repo with
// a re-runnable artifact. This file is that artifact. It reads the LIVE store and the staged source
// and re-derives, for every row assigned to one of the evidence classes, the per-row fact the
// class asserts. It REPORTS and never writes the store. Exit 0 iff every claimed row's fact holds;
// exit 1 otherwise, naming the counterexamples.
//
// The classes it verifies, and the exact fact each one asserts:
//
//   julia-core-runtime-name       a call/reference/export/decorates row whose target leaf is a
//                                 name the julia C runtime defines (src/builtins.c, builtin_proto.h,
//                                 src/intrinsics.h, src/jltypes.c at upstream commit 6391263), or
//                                 a builtin type name commented out in boot.jl. Fact per row: the
//                                 leaf IS in the committed runtime vocabulary. The runtime has no
//                                 julia declaration site, so no project file can declare it.
//   julia-macro-generated-name    the target is created at runtime by a `for ... in (:A,:B...)` loop
//                                 with `@eval` in this corpus (Dates period types, LibGit2 object
//                                 types), by `@deprecate`/`@deprecate_binding`, or by a
//                                 `@eval const ($f) = ...` loop. Fact per row: the leaf appears as a
//                                 literal in such a generated construct in the corpus and is not a
//                                 `brain_symbol`. Evidence reproduces the generator and the name.
//   julia-external-package-absent the target is imported (explicit `using/import Pkg: name` or
//                                 `Pkg` qualifier) from a package that is declared in the repo's
//                                 Project.toml [deps] yet has no source in the 1,985-file corpus
//                                 (only the sparse stdlib .version stub or nothing at all). Fact
//                                 per row: package declared in Project.toml, source absent from the
//                                 corpus, target name imported from that package.
//   julia-undefined-export        an `exports` row to a name that is exported in the file but has
//                                 no declaration anywhere in the corpus and is not a runtime name.
//                                 This class is NOT used as a cause; it is reported for the record.
//
// Usage: npx tsx validation/second-lanes/julia/c3-evidence.ts <brain.db> <corpusRoot> [--json]
