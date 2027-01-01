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
| RUST-W4-X-09 | Low | cross-language | FIXED in wave 5 (9fa219d8d) — cardinality per contract key | see RUST-W5-X-09 below |
| RUST-W4-X-10 | Low | docs | FIXED in wave 5 (bdf90a26f) | build.rs + tonic requirements documented |
| RUST-W4-X-11 | Info | gates | FIXED in wave 5 (f1a2bca30, cc464face) | tonic cases in verify-bridge-langs + schema; paired link in verify-bridge-contract |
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
| RUST-W5-X-01 | High | cross-language | C# DllImport keyed the ffi fact on the managed method name, so a Rust extern "C" symbol could never pair an EntryPoint export | PASS-W5-A-XL.md §4 | FIXED (5c403a532) | the ABI key is the EntryPoint literal; langs gate routes C# through the shared extractor and gates c_hash |
| RUST-W5-X-02 | Low | gates | no paired-link assertion for proto↔Rust gRPC in verify-bridge-contract | PASS-W5-A-XL.md §3, §6 | FIXED (cc464face) — see RUST-W5-X-02b | — |
| RUST-W5-X-03 | Low | gates | C# EntryPoint untested | PASS-W5-A-XL.md §6 | FIXED (5c403a532) | C# case in verify-bridge-langs |
| RUST-W5-X-04 | Info | fixtures | bridge-contract fixture stack has no proto/tonic Rust files | PASS-W5-A-XL.md §6 | FIXED (47a41f49d) — see RUST-W5-X-04b | — |
| RUST-W5-X-05 | Info | cross-language | broker import evidence matched any file text (comment rdkafka re-enabled mpsc tx.send) | PASS-W5-A-XL.md §6 | FIXED (741adc2e9) | broker evidence now comes from a use declaration only |
| RUST-W5-X-06 | Info | cross-language | Command::new("echo").arg("hello.py") emitted a subprocess fact | PASS-W5-A-XL.md §6 | FIXED (f0042222e) | only an interpreter/shell or direct script program emits |
| RUST-W5-X-07 | Info | cross-language | `c = other()` reassignment did not clear clientVars | PASS-W5-A-XL.md §6 | FIXED (70eb0eccd) — see RUST-W5-X-07b | — |
| RUST-W5-X-08 | Info | cross-language | C extractor has no global/static variable facts, so Rust #[no_mangle] pub static never pairs | PASS-W5-A-XL.md §6 | FIXED (4e52060be) — see RUST-W5-X-09b | — |
| RUST-W5-X-09 | Low | docs | contract doc Rust mechanism list, schema-contract JOIN, C# EntryPoint | PASS-W5-A-XL.md §5 | FIXED (cb63b7e78) | docs/CROSS-LANGUAGE-BRIDGE-CONTRACT.md updated |
| RUST-W5-R-01/02/06/07/08 | P1 | symbols | raw identifiers canonicalised only at 4 sites; 10 other emission sites kept r#foo | PASS-W5-B-REL.md | FIXED (d060c113b) | method/scoped/turbofish call targets, field-read uses, references, impl self/trait names, extractIdentifier all canonicalise |
| RUST-W5-R-03 | P2 | calls | callable-let heuristic treated any identifier initializer as callable (`let foo = vec![]; foo()`) | PASS-W5-B-REL.md | FIXED (9d630fe1f) | only a closure or a file-function identifier is callable |
| RUST-W5-R-04 | P2 | receiver | static/const receiver type ignored a local binding shadowing the name | PASS-W5-B-REL.md | FIXED (9d630fe1f) | a local binding (even untyped) shadows the static map |
| RUST-W5-S-01 | P2 | symbols | raw-ident canonicalisation stripped r# from keyword tails (`fn r#type` -> `type`), publishing names no Rust source can write and failing the F14 name-surface gate | PASS-W5-C-PERF.md | FIXED (14e07d196) | canonicalIdent keeps r# when the tail is a Rust keyword; non-keyword raw idents canonicalise; contains oracle mirrors it |
| RUST-W5-S-02 | P2 | symbols | positional tuple fields published as `property "0"` + `contains -> "0"`, failing the F14 R2 name-surface rule | PASS-W5-C-PERF.md, W5-deep resume | FIXED (a30137eb3, eff2988df) | positional tuple-struct/enum-variant fields are not symbols; their TYPES still emit references; oracle + docs updated; residual 0/0 |
| RUST-W5-P-02 | P2 | performance | handleCallExpression re-walked the enclosing function twice per shadowed bare call to compute callable bindings | PASS-W5-C-PERF.md | FIXED (e264cd589) | callable-binding set computed once per function (callableBindingsOf) and cached |
| RUST-W5-X-09b | Low | cross-language | C/C++ file-scope variable definitions were not ffi facts, so Rust #[no_mangle] pub static never paired a C global | PASS-W5-A-XL.md §8.1 | FIXED (4e52060be) | extractCVariables emits ffi binds for non-static non-extern file-scope variables; C<->Rust pair verified |
| RUST-W5-X-07b | Info | cross-language | client reassignment did not invalidate clientVars | PASS-W5-A-XL.md §8.2 | FIXED (70eb0eccd) | assignment_expression handler sets/clears the client var |
| RUST-W5-X-04b | Info | fixtures | bridge-contract fixture had no proto/tonic Rust stack | PASS-W5-A-XL.md §8.3 | FIXED (47a41f49d) | proto/hello.proto + rust server/client; stored protobuf->rust link asserted (61/61) |
| RUST-W5-X-02b | Low | gates | no paired-link assertion for proto<->Rust gRPC | PASS-W5-A-XL.md §3 | FIXED (cc464face) | verify-bridge-contract asserts the tonic client->proto pairing and that the server define does not pair a define |
| RUST-W5-P-01 | P2 | performance | node.parent/type caching via node.id is a measured ~2.4x win WITHOUT patching Node.prototype (prepass 15.3 ms/file, net 18-48%) | PASS-W5-C-PERF.md | OPEN (lane-wide refactor) | needs a per-analyzer accessor wired into the read sites (not done; large change) |
| RUST-W5-P-03/P-04 | P3 | performance | hasAncestor 0% cache-hit; TreeCursor is slower (0.87x) than namedChild loop | PASS-W5-C-PERF.md | RULED | drop TreeCursor from E-06; parent map is the lever |
| RUST-W5-D-01 | P2 | docs | three current totals in three files (declaration 325,596, rust.md 325,533, RUST-STATE 327,761) | PASS-W5-C-PERF.md | FIXED (043560db5, 6b2cbcf06) | declaration + rust.md now the wave-5 arm (324,246 / 138,366); RUST-STATE note still older (open low) |
| RUST-W5-R-05 | P2 | uses | associated const / qualified leaf reads (`S::K`) not emitted while unit-variant leaves (`E::A`) are | PASS-W5-B-REL.md | WONTFIX (ruled) | the code's rule is documented: unit-variant leaves read (valueOwners includes enum variants), associated items are not values in valueOwners (`inImpl`), so `S::K`/`m::MK` stay out; docs already describe variant leaf reads (rust.md:523). Narrowing costs a receiver-type proof the one-file analyzer does not have; the docs and code agree. |

## Review passes

- Pass W5-A — card/dup/label correctness of cross-language bridge facts from Rust (incl. C/C++/C#/ObjC counterparts)
- Pass W5-B — deep Rust resolution/symbol audit beyond wave 4
- Pass W5-C — perf + docs/declaration truth + gates

## Fix log

_Appended as fixes land._
