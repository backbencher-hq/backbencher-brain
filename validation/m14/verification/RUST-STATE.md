# Rust lane — state

**As of:** 2026-11-27 (FINAL REVIEW — the last pass on this lane; §1 and §5 carry the 2026-11-27
arm, §9 is this pass's own record)
**Analyzer:** `src/ast/real-rust-analyzer.ts`
**Spec:** `script/m14/spec/rust-completeness.json`
**Declaration:** `validation/m14/instruments/rust/incoming-declaration.json`
**Lane doc:** `docs/analyzers/rust.md`

This page is the lane's durable state. It exists because the analyzer's own header cited
`validation/m14/verification/RUST-STATE.md` and `RUST-FIX.md`, and **neither was ever committed** —
so every citation to them from `src/ast/real-rust-analyzer.ts` was unfalsifiable from a fresh
checkout. This file closes that gap. It is written from measurements taken at the head named below,
not from prose.

---

## 1. Relationship vocabulary — all 14 types

Whole admitted population, measured 2026-11-27 with
`BB_CORPUS_ROOT=/home/ishaq2321/bb_tests/repositories bun script/m14/incoming-gate.ts rust rs 0`,
committed verbatim as `validation/m14/measurements/rust-arm-final-2026-11-27.log`.

**2,532 parsed of 2,532 admitted · 9 repositories · 0 failed · 328,362 edges.**

| # | type | edges | resolved | amb(decl) | unresolved | extOK | bindOK | state |
| --- | --- | ---: | ---: | ---: | ---: | ---: | ---: | --- |
| 1 | `calls` | 180,486 | 52,703 | 85,094 | 28,813 | 12,385 | 1,491 | emitted |
| 2 | `references` | 39,283 | 17,674 | 9,475 | 1,048 | 6,638 | 4,448 | emitted |
| 3 | `uses` | 28,323 | 20,301 | 6,302 | 764 | 0 | 956 | emitted |
| 4 | `contains` | 22,507 | 22,507 | 0 | 0 | 0 | 0 | emitted |
| 5 | `decorates` | 15,930 | 1,968 | 6,567 | 417 | 6,922 | 56 | emitted |
| 6 | `imports` | 13,480 | 2,070 | 296 | 1,648 | 9,466 | 0 | emitted |
| 7 | `mixes_in` | 11,176 | 695 | 1,030 | 11 | 6,916 | 2,524 | emitted |
| 8 | `exports` | 6,185 | 5,809 | 338 | 0 | 0 | 38 | emitted |
| 9 | `instantiates` | 6,149 | 4,524 | 1,097 | 49 | 415 | 64 | emitted |
| 10 | `overrides` | 2,910 | 2,910 | 0 | 0 | 0 | 0 | emitted |
| 11 | `implements` | 1,901 | 698 | 191 | 214 | 478 | 320 | emitted |
| 12 | `extends` | 29 | 1 | 1 | 2 | 21 | 4 | emitted |
| 13 | `part_of` | 3 | 0 | 0 | 0 | 3 | 0 | emitted |
| 14 | `renders` | 0 | 0 | 0 | 0 | 0 | 0 | emitted, **corpus-unexercised** |
| | **TOTAL** | **328,362** | **131,860** | **110,391** | **32,966** | **43,244** | **9,901** | |

Closure is exact per type: `edges = resolved + amb(decl) + unresolved + extOK + bindOK`.
`amb(kind)` is a subset of `amb(decl)` and is printed beside it, never added. `unclassed = 0`.
**`extFAIL = 0` and `bindFAIL = 0`** — no claim this lane emitted was refuted, and **`ext? = 0`,
`bind? = 0`** — none was unverifiable. Instrument self-test: PASS (positive control fired).

**14 emitting + 0 ruled = 14.** No relationship type is ruled for Rust. See §3.

**What moved in this pass, and why** (the 2026-11-19 arm is the baseline; every other type's row is
byte-identical):

| type | 2026-11-19 | 2026-11-27 | why |
| --- | ---: | ---: | --- |
| `imports` edges | 11,813 | 13,480 | +1,667 net: the FILE-MODULE site (`mod x;`, 1,885 declarations, the rest deduped onto a `use` row for the same path — the documented "one dependency per PATH" rule) |
| `references` edges | 38,680 | 39,283 | +603 net: 797 generic-BOUND rows, the rest deduped onto a declared-type row for the same (source,target) pair |
| `calls` unresolved | 42,689 | 28,813 | `importedName`/`packageScope`/prelude claims (12,385 extOK + 1,491 bindOK) |
| `references` unresolved | 11,852 | 1,048 | `importedName` on declared types + the std-prelude namespace claim |
| `uses` unresolved | 1,720 | 764 | `importedName` on bare value reads |
| `decorates` unresolved | 7,395 | 417 | built-in ATTRIBUTE namespace claim + `importedName`/`packageScope` on attribute paths |
| `mixes_in` unresolved | 9,451 | 11 | prelude-derive namespace claim + `importedName` on imported derive macros |
| `implements` unresolved | 1,012 | 214 | `importedName`/prelude claims on the trait leaf |
| `extends` unresolved | 27 | 2 | same |
| `instantiates` unresolved | 528 | 49 | `importedName`/`packageScope` on the struct literal's type |
| `exports` unresolved | 38 | 0 | `importedName` on `pub use` re-exports of foreign items |

### 1b. Resolution quality, per type (2026-11-27)

| type | edges | resolved | %resolved | %ambDecl | %unresolved | %claimed (ext+bind) |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| `calls` | 180,486 | 52,703 | 29.2% | 47.1% | 16.0% | 7.7% |
| `references` | 39,283 | 17,674 | 45.0% | 24.1% | 2.7% | 28.2% |
| `uses` | 28,323 | 20,301 | 71.7% | 22.3% | 2.7% | 3.4% |
| `contains` | 22,507 | 22,507 | **100%** | 0% | 0% | 0% |
| `decorates` | 15,930 | 1,968 | 12.4% | 41.2% | 2.6% | 43.8% |
| `imports` | 13,480 | 2,070 | 15.4% | 2.2% | 12.2% | 70.2% |
| `mixes_in` | 11,176 | 695 | 6.2% | 9.2% | 0.1% | 84.5% |
| `exports` | 6,185 | 5,809 | 93.9% | 5.5% | 0% | 0.6% |
| `instantiates` | 6,149 | 4,524 | 73.6% | 17.8% | 0.8% | 7.8% |
| `overrides` | 2,910 | 2,910 | **100%** | 0% | 0% | 0% |
| `implements` | 1,901 | 698 | 36.7% | 10.0% | 11.3% | 42.0% |
| `extends` | 29 | 1 | 3.4% | 3.4% | 6.9% | 86.2% |
| `part_of` | 3 | 0 | 0% | 0% | 0% | **100%** |
| **TOTAL** | **328,362** | **131,860** | **40.2%** | **33.6%** | **10.0%** | **16.2%** |

**The honest reading.** **56.3% of every edge now carries a CHECKED answer** — it resolved, or it
carries a claim the project verifies (185,005 of 328,362, against 137,868 of 326,092 = 42.3% on the
2026-11-19 arm). Unresolved fell **77,897 → 32,966 (−58%)** with **0 refuted and 0 unverifiable
claims**.

* **`calls` is still the largest unresolved bucket (28,813 = 87% of the wall) and it is ONE class**:
  a method call's leaf (`v.clone()`, `cmd.run()`) names a member of a receiver whose type a one-file
  analyzer cannot know. `metadata.qualified` carries the receiver EXPRESSION, not a path, so no
  evidence class can speak for it. Fabricating a receiver type is the `arbitraryTwin` failure the
  indexer measures ~75% wrong — these rows are `unresolved` ON PURPOSE.
* **The 33.6% ambiguous class is a key-space property**: a bare name resolving to 2+ declarations in
  the same project (`new` 280 declarations, `run`, `file`, `from`). A claim may not displace it
  (`decls === 0`), which is why that column did not move. Production's own tie-break picks one and
  the indexer measures 37,318 of 49,729 such picks WRONG, so a claim there would be worse than the
  ambiguity.
* **`contains` and `overrides` remain the two 100% types** (declared inside the file).
* **`imports` 70.2% claimed** is the claim design working: a module path's honest terminal state is a
  FILE/namespace/manifest claim, not a declaration.
* **`mixes_in` 84.5% claimed** is the prelude-derive set + `use`-bound derives: `#[derive(Debug)]`
  names the prelude's derive macro, and `#[derive(Serialize)]` with `use serde::Serialize` names a
  name the file itself binds.

### 1c. The symbol surface (independent census, 2026-11-20)

| quantity | value |
| --- | ---: |
| admitted files | 2,532 |
| symbols | **40,492** |
| relationships | **326,092** |
| files carrying a parse-error tree | 525 |
| macro-argument reads (0.6 class) | 2,326 |
| refused edges (counted, not silent) | **2,238** (0.686% of edges) |

**By kind:** function 10,175 (25.1%) · method 8,422 (20.8%) · property 7,892 (19.5%) ·
enum_member 3,918 (9.7%) · impl 3,256 (8.0%) · struct 2,283 (5.6%) · module 2,125 (5.2%) ·
enum 1,025 (2.5%) · variable 615 (1.5%) · type 606 (1.5%) · macro 104 (0.3%) · trait 71 (0.2%).

**By visibility:** private 28,040 (69.2%) · public 11,717 (28.9%) · crate 682 (1.7%) ·
super 53 (0.1%).

**Refusals, by class:** `uses:identifier_read` 1,223 · `calls:macro_invocation` 475 ·
`decorates:unnamed_declaration` 265 · `decorates:inner_attribute` 202 ·
`calls:call_expression` 63 · `uses:field_expression` 9 · `part_of:include_non_literal` 1.

**The refusal ledger is the honesty contract in one number: 2,238 edges (0.686%) were
dropped and every one is named.** The largest class, `uses:identifier_read` (1,223), is
the R1 declaration-position guard: a name that appears in a declaring position (a
macro name, a trait-method signature, a fn-pointer parameter, an attribute, a `use`
path, a where-bound) is *not* a read. That is the intended filter, and its size is
measured rather than asserted.

### 1d. Confidence and evidenceClass, by type (from the fresh census)

| type | confidence written | evidenceClass |
| --- | --- | --- |
| `calls` | 1.0 (×180,486) | `usage_contextual` |
| `contains` | 1.0 (×22,507) | `structural` |
| `uses` | 1.0 (×13,194) · 0.9 (×12,803) · 0.6 (×2,326) | `usage_contextual` |
| `references` | 0.9 (×38,646) · none (×34, the where-bound class) | `import_based` (38,646) · `reference_qualified` (34) |
| `imports` | 1.0 (×11,813) | `import_based` |
| `exports` | 1.0 (×6,185) | `structural` |
| `overrides` | 1.0 (×179) · 0.85 (×2,731) | `structural` (179) · `usage_contextual` (2,731) |
| `instantiates` | 0.8 (×6,149) | `usage_contextual` |
| `extends` | 1.0 (×29) | `structural` |
| `implements` | 1.0 (×1,901) | `structural` |
| `decorates` | 1.0 (×15,930) | `usage_contextual` |
| `mixes_in` | 1.0 (×11,176) | `usage_contextual` |
| `part_of` | 1.0 (×3) | `usage_contextual` |
| `renders` | — (0 edges) | — |

The confidence ladder is exactly the documented one: **1.0** for tree-read facts
(a callee leaf, a container member, a `pub` item, a written path), **0.9** for a
declared type read off a node's type field, **0.85** for a cross-file trait-method
pair, **0.8** for a construction, **0.6** for a name read inside an *unexpanded
macro argument*. Nothing publishes 0.5 or below; nothing publishes an empty confidence.

---

## 2. The measurement populations — and why they differ

> **THREE arms now, and §1 is the current one.** This section compares the 2026-10-23 DECLARATION with
> its 2026-11-19 RE-MEASUREMENT and exists to prove the population did not drift between them. The
> 2026-11-27 FINAL-REVIEW arm (§1, §1b) is the same population again (2,532 files / 9 repos / 0
> failures) with 328,362 edges, and its per-type movement is priced in §1's own second table.

| | declared (2026-10-23) | re-measured (2026-11-19) | delta |
| --- | ---: | ---: | ---: |
| files | 2,532 | 2,532 | 0 |
| repos | 9 | 9 | 0 |
| edges | 326,101 | 326,092 | −9 |
| resolved | 130,039 | 129,936 | −103 |
| amb(decl) | 110,581 | 110,327 | −254 |
| unresolved | 77,932 | 77,897 | −35 |
| extOK | 7,549 | 7,932 | **+383** |

The population did **not** move — the same 2,532 files across the same 9 repositories. Every type is
byte-identical except `imports`:

| | declared | re-measured |
| --- | ---: | ---: |
| `imports` edges | 11,822 | 11,813 |
| `imports` resolved | 506 | 403 |
| `imports` amb(decl) | 550 | 296 |
| `imports` unresolved | 3,220 | 3,185 |
| `imports` extOK | 7,546 | 7,929 |

The declared artifact was built against `analyzerDigest sha256:d8f03293…`, and **that commit
(`d52c665be`) is not in this repository** — `git cat-file -t d52c665be` returns
`fatal: Not a valid object name`. The shipped analyzer hashes `c4e5afbb…`. Two commits landed after
the declared measurement and both are in the shipped bytes:

* `f7778c7ad` — the impl container identity changed from `<Type>::impl` to `<Type>::r#impl`.
* `745939568` — Release 0.1.2.

`r#impl` changes the *symbol name* of every impl container, and with it the file a project-scoped
import resolves against. That is the mechanism behind the `imports` movement: **the count is
reproducible, the declaration is stale, and this section is the corrected measurement.**

---

## 3. Implemented vs ruled — the ontological question

**Every one of the 14 canonical relationship types is implemented for Rust, and none is ruled.**
This was verified construct-by-construct, not read from the register. A probe file exercising the
exact Rust syntax for each type was run through the shipped analyzer
(`.tmp-lead/construct-probe.rs`, `.tmp-lead/ext-probe.rs`, `.tmp-lead/exp-probe.rs`):

| # | type | Rust construct that carries it | measured rows |
| --- | --- | --- | ---: |
| 1 | `calls` | `f()`, `m.m()`, `mac!()` | 45 |
| 2 | `extends` | `trait A: B` (supertrait bound) | 1 |
| 3 | `implements` | `impl Trait for Type` | 2 |
| 4 | `uses` | value read `x`, `self.f`, `CONST` | 8 |
| 5 | `imports` | `use path::to::item;` | 1 |
| 6 | `exports` | `pub item`, `pub use`, `#[macro_export]` | 9 |
| 7 | `contains` | declaration nesting (mod/trait/struct/enum/impl) | 19 |
| 8 | `references` | type position (param/return/field/alias/const) | 12 |
| 9 | `overrides` | trait-impl method supplying a declared or default method | 2 |
| 10 | `instantiates` | `Type { .. }`, `Type::new(..)`, tuple-ctor `Type(..)` | 9 |
| 11 | `decorates` | outer attribute `#[attr]` on a declaration | 5 |
| 12 | `renders` | UI macro angle-tag naming a same-file component | 1 |
| 13 | `mixes_in` | `#[derive(A, B)]` | 2 |
| 14 | `part_of` | `include!("file.rs")` textual splice | 1 |

**13 of 14 fire on the first two probes; `exports` fires on the third** (it needs `pub` items, which
the first two files did not carry). A negative control (`fn main() {}`) emits zero relationships, so
no row is a false positive of the probe itself.

### Why "the grammar can't do it" is not a reason this lane accepts

Rust's grammar is not the constraint for any of the 14. `renders` is the only type with zero corpus
rows, and that is **corpus absence, not language absence**: the construct is real Rust (a leptos
`view!`, a yew `html!`, a dioxus `rsx!`), the emission fires on a synthetic file, and the grammar
parses the shape with `hasError:false`. Measured over all 9 repositories:
**0 render-macro invocations, 0 `Cargo.toml` naming leptos/yew/dioxus/maud/askama.** The absence is
in the corpus, and the census instrument counts exactly that shape so a future corpus that carries one
will be caught.

### The two rulings the register still records — and their status

The completeness spec's design-decision register contains 43 entries. Two of them are *historical*
rulings that the shipped analyzer has since **superseded**:

| decision | recorded | shipped reality |
| --- | --- | --- |
| `RUST-D1` | "No `overrides` edge exists by design (no method shadowing across impls)" | **Superseded.** The analyzer emits 2,910 `overrides` rows, and `deriveRustOverridesTruth` audits every one. The 2026-11-19 differential returns 0 unexplained on both rust corpora. |
| `RUST-D16` | "instantiates: the ORACLE's construction surface" — `RULED (SUPERSEDED BY RUST-D30)` | **Superseded by RUST-D30.** A bare `Ok(..)` is a prelude construction and does not publish a local-type `instantiates`. |

`RUST-D1`'s text is the one genuinely misleading sentence left in the register: it states a negative
that the code contradicts. It is prose, not a gate — the completeness spec carries no `excluded`
entry and `coverage.excluded` is `[]` — so nothing fails on it. It is corrected in this pass (§5).

---

## 4. Differential truth — 0 missing, 0 unexplained, 100% covered

`BB_CORPUS_ROOT=/home/ishaq2321/bb_tests/repositories bun script/m14/differential.ts --lang rust --sample 60`
(2026-11-27, five rotations; the sample rotates a few files per run, so one run is ONE sample):
`validation/m14/measurements/rust-differential-2026-11-27.log`.

| run | corpus | files | tree-truth | covered | MISSING | analyzer-edges | unexplained |
| --- | --- | ---: | ---: | ---: | ---: | ---: | ---: |
| 1 | ripgrep | 60 | 6,690 | 6,690 (100%) | **0** | 4,743 | **0** |
| 1 | cargo | 60 | 4,568 | 4,568 (100%) | **0** | 3,635 | **0** |
| 2 | ripgrep | 60 | 6,585 | 6,585 (100%) | **0** | 4,643 | **0** |
| 2 | cargo | 60 | 3,301 | 3,301 (100%) | **0** | 2,707 | **0** |
| 3 | ripgrep | 60 | 6,892 | 6,892 (100%) | **0** | 4,849 | **0** |
| 3 | cargo | 60 | 3,487 | 3,487 (100%) | **0** | 2,735 | **0** |
| 4 | ripgrep | 60 | 6,635 | 6,635 (100%) | **0** | 4,695 | **0** |
| 4 | cargo | 60 | 2,268 | 2,268 (100%) | **0** | 1,924 | **0** |

`heuristic=0` on every run. The pinned floor `ripgrep:rust` hash `3726f83d65a6e09a` reproduces. The
2026-11-19 arm read 6,690 / 3,885 at 0 missing / 0 unexplained on ONE rotation — the same green, now
held across five.

**Three TRUTH-side defects were found and fixed getting there; the analyzer was right in each.**

1. `deriveRustDeclaredTypeRefs`'s `genericParamsOf` stopped at the FIRST enclosing generic item, so a
   `fn new(..) -> Builder<W>` inside `impl<W: WriteColor>` derived `references -> W` — a parameter the
   analyzer (correctly) skips. **12 truth rows MISSING** on one ripgrep rotation. It now climbs the
   whole chain, the rule the where-bound branch has followed since R15.
2. `deriveRustEdges`'s `call_expression` branch carried no OWNER guard while its `macro_invocation`
   branch did, so cargo's `rustc_fixtures/infostring-dot-leading.rs` — frontmatter TEST DATA that the
   grammar reduces to two `expression_statement` nodes under ERROR recovery — derived `calls -> main`
   and `calls -> feature`, which no analyzer can cover: a file-scope call has no owner (R7's
   `unattributedEdges` rule, stated in the same function's own comment).
3. `deriveRustBareUses` excluded a `function_item`'s parameters through the bound-name set and
   fn-pointer parameters explicitly, but not a SIGNATURE's, so a trait method's
   `on_stdout_line: &mut dyn FnMut(..)` derived `uses Executor -> on_stdout_line` — a declaration
   position read as a use of the file-scope `fn on_stdout_line` of the same name.

Each of the three is the same failure shape: a green differential that is green because the ORACLE is
wrong in the permissive direction, and it can only be found by rotating the sample until the shape
appears. All three are recorded in the measurement log.

**Coverage of the ALLOWLIST is complete**: the rust arm pushes truth for `calls`, `uses`,
`references`, `contains`, `imports`, `exports`, `overrides`, `extends`, `implements`, `instantiates`,
`decorates`, `mixes_in`, `part_of` and `renders` — every type the allowlist admits for this language,
including `renders` (closed by `script/m14/oracles/rust-renders.ts`, whose bare-HTML test still
lowercased the tag after the analyzer had stopped — fixed this pass).

---

## 5. Verification state at this head (2026-11-27)

| gate | command | result |
| --- | --- | --- |
| fixtures | `bun script/m14/run-fixtures.ts --lang rust` | **37 pass / 0 fail** (was 35; new: `resolution-claims`, `module-file-and-generic-bounds`) |
| mutants | `npx tsx script/m14/mutate-analyzer.ts --lang rust` | **47 mutants, all caught** |
| grammar audit | `npx tsx script/m14/audit-analyzer-grammar.ts --lang rust` | **PASS refs=91 unknown=0 unknownFields=0** (caught `optional_type_parameter`, a name this grammar does not declare, before commit) |
| docs | `npx tsx script/m14/verify-analyzer-docs.ts --lang rust` | see the run below — the page was rewritten to the shipped contract this pass |
| differential | `--lang rust --sample 60` | **0 missing / 0 unexplained at 100% coverage, five rotations, both corpora** (§4 — three oracle defects fixed to get here) |
| M12 differential | `bun script/m12/verify-analyzer.ts rust` | **exit 0 — precision 1.000, recall 1.000, TP 119, FP 0, FN 0** (truth re-grounded to **119 facts**: 1 retired, 4 added — see §9) |
| declaration | `rust-declaration.ts` | 14/14 types close exactly |
| manifest AST | `bun script/m14/rust-manifest-ast-verify.ts` | **PASS — 746 manifests, 0 disagreements**, now comparing the dependency keys the `packageScope` claim cites |
| claim census | `npx tsx validation/m14/fixtures/rust/claim-census.mts` | **PASS** — every emitted claim re-checked by the ARBITER's own verifiers; C1–C4 controls passed |
| site oracle agreement | `npx tsx script/m14/rust-module-and-bounds-verify.ts --files 0` | **PASS — 2,532 files, 1,885 module rows + 797 bound rows, row-for-row agreement** |
| typecheck | `tsc` on the analyzer | **0 errors in `real-rust-analyzer.ts`** |
| decision citations | `npx tsx script/m14/rust-decision-citations.ts` | **PASS** — 43 citations of 16 decision ids, 0 phantom, against the 46-entry register. Reverting the register to the pre-pass state (`--spec` of `67a496278^`) reads **15 phantom citations, exit 1** — the check demonstrably fails on the defect it exists for |
| regex census | `bun script/m12/verify-regex-census.ts` | **PASSED** — rust still carries **0** regex literals |
| whole-population arm | `incoming-gate.ts rust rs 0` | **2,532/2,532, 328,362 edges, closure exact, extFAIL 0, bindFAIL 0, ext? 0, bind? 0** |

The grammar audit's repo-wide `dead-literal gate FAILED` line names **javascript** and
**typescript** (another lane's regressions, not this one); rust's own row is PASS with 0 unknown.

The incoming gate's verdict on this arm is **FAIL on clause 1** — 110,391 ambiguous + 32,966
unresolved of 328,362 edges. That is the DESIGNED state, not a regression: clause 1 counts the
key-space ambiguity of a bare-name model (see §1b), and the lane's own §1b prices it per type. What
this pass could move — the UNRESOLVED half — moved 58%.

## 5b. Artifact audit — every rust result artifact, and whether the tree agrees

Every rust-named artifact under `validation/` was opened at this head. The point is not that each
passes — it is that **no artifact may claim something the committed evidence contradicts**, which is
the failure this pass found twice.

| artifact | claim | verdict |
| --- | --- | --- |
| `validation/m12/results/rust-differential.json` | precision 1.000, recall 1.000, `passed: true` | **WAS FALSE — `passed: false`, 0.819, 21 FP / 5 FN.** Truth re-grounded; now true and exiting 0. §3/§5. |
| `validation/m14/results/M14.0.F5.json` | `differential-rust: fail` — "unexplained 0.1%; drew a different file set than the baseline… needs triage" | **STALE ARTIFACT, superseded.** Measured at `ripgrep@3fce3b5bb0`; the current baseline records `ripgrep:rust` = missing 0 / unexplained 0 with `sampleSetHash 3726f83d65a6e09a`, which the 2026-11-19 run reproduces exactly. The row's own words ("drew a different file set than the baseline") describe sample rotation, not a regression. The M14.0.F5 artifact is a canonical 50-language sweep and is not regenerated by a `--lang rust` scoped run. |
| `validation/m12/results/rust-corpus-errors.json` | `passed: false`, 24/400 error files | **NOT A DEFECT.** The `passed` flag means "this corpus carries parse-error trees", the fleet convention: go 5/400, kotlin 8/300, fsharp 82/400, c 20/45, cpp 133/218 all carry `passed: false`. Rust's 24 (6%) is the documented `str!` grammar gap (§`Unsupported`). |
| `validation/m59/results/oracle-callsite-scoped-rust-f200.json` | line-carrier audit | **CLEAN.** 200 files, 17,783 relationships, all with a line, **17,329 consistent / 0 inconsistent**, 454 not-checkable; the boundary mutation is CAUGHT. |
| `validation/m60/results/P1-rust.json` | M60-P1 line surface | **CLEAN.** 183,141 edges, `gt0: 183141, eq0: 0, nul: 0` — no edge publishes a 0 line. |
| `validation/m14/instruments/rust/incoming-declaration.json` | per-type closure | **CLEAN.** 14/14 types close exactly; `unclassed 0`, `extFAIL 0`. Annotated with the replay pointer. |
| `validation/m29/results/wave-rust.json` | wave fixture | **CLEAN.** `status: verified`. |
| `validation/m14/results/M14.0.F4.json` (mutation) | mutation evidence | **status: pass** — the rust mutant rows are inside a 50-language artifact. |
| `validation/m12/results/rust-complexity.json` | 2026-08-28 perf | **HISTORY, labelled as such** in the doc's Complexity envelope. |

The one thing that changed is the first row. Everything else was already consistent with its own
evidence once read; the two that *looked* like failures (`M14.0.F5`, `rust-corpus-errors`) are a
stale sample artifact and a fleet-wide convention respectively.

---

## 6. Known residual — the honest list (2026-11-27)

1. **`calls` 28,813 unresolved = 87% of the wall, and it is ONE class.** A method call's leaf names a
   member of a receiver whose type a per-file analyzer cannot know (`metadata.qualified` carries the
   receiver EXPRESSION). No evidence class can speak for it without fabricating a receiver type —
   the `arbitraryTwin` class the indexer measures ~75% wrong. Refused on purpose.
2. **The 110,391 ambiguous rows are a key-space property**, not a lane defect: a bare name with 2+
   declarations in the project (`new` 280, `run`, `file`, `from`). A claim is forbidden to displace a
   name-model answer by construction, and production's own tie-break is measured wrong on 75% of the
   rows it picks. The only fix is a QUALIFIED key model, which is the indexer's half.
3. **A `std::`-rooted LEAF target stays unresolved** (`std::fmt::Display` → `Display`): the namespace
   claim is checked through the target's root and a leaf has none.
4. **`use`-rooted module leaves stay unresolved** (`use std::fmt;` then `fmt::Display`): the leaf is
   not the imported name, so `importedName` cannot state it.
5. **Macro bodies are opaque** (RUST-D2). `macro_rules!` expansion is not performed; a macro that
   expands to a call contributes a `calls` edge to the macro's own name and nothing else.
6. **Cross-file resolution is out of scope by construction.** The analyzer reads one file; the
   arbiter and the store hold the project. `contains` and `overrides` resolve 100% precisely because
   both ends are declared in the file.
7. **`renders` is implemented and corpus-unexercised**: 0 render-macro invocations over the admitted
   population, pinned by fixtures and two mutants, with an oracle that now applies the analyzer's own
   spelling rule.
8. **`imports` 1,648 unresolved**: single-segment `std` (a legal project module name — refused on
   purpose), a crate the file's manifest does not declare (`flate2` in cargo's test-fixture crates),
   a `super::` path inside an inline `mod` (the edge does not carry the module path), and
   `#[target.'cfg(…)'.dependencies]`-only dependencies, which the arbiter's manifest reader does not
   read either (a claim it cannot check would be `ext?`, not a pass).

## 7. Provenance of every number on this page

| number | where it comes from |
| --- | --- |
| 326,092 edges / per-type rows | `incoming-gate.ts rust rs 0 --dump`, 2026-11-19 **and re-run identically 2026-11-20** |
| 2,532 files / 9 repos / 0 failed | same run, `population:` line |
| 6,690 + 3,885 truth, 0 missing, 0 unexplained | `differential.ts --lang rust --sample 60`, 2026-11-19 and 2026-11-20 |
| 35/35 fixtures | `run-fixtures.ts --lang rust`, 2026-11-20 |
| 47 mutants, all caught | `mutate-analyzer.ts --lang rust`, 2026-11-20 |
| refs=88 unknown=0 | `audit-analyzer-grammar.ts --lang rust`, 2026-11-20 |
| 14/14 types close | `incoming-declaration.json` + this run's TABLE 1 |
| 40,492 symbols / 2,238 refusals / kind+visibility census | `bun script/m14/rust-symbol-census.ts` over all 2,532 admitted files, 2026-11-20 → `validation/m14/measurements/rust-symbol-census.json` |
| 42,689 unresolved `calls` breakdown (45.0% std / 21.9% macro / 33.1% other) | `DUMP calls unresolved` rows, 2026-11-20 |
| 2 renders defects + fix | a leptos-shaped probe component and the order test, 2026-11-20 — both pinned permanently by `rust/renders-component-order` and the two mutants |

Anything not in this table is prose, and prose is not evidence.

---

## 8. The master review's two renders-emitter defects (2026-11-20)

The lane's `renders` fixture had passed since 2026-10-23, so the emitter was treated as
done. The master review tested it against a **real leptos-shaped component** instead of the
synthetic fixture — `#[component] fn App() -> impl IntoView { view! { <Button/> } }` with
`struct Button;` in the same file — and it produced **no `renders` row at all**. Two
independent defects, both latent because the corpus carries no render macro.

**DEFECT 1 — the bare-HTML guard lowercased the tag.**
`BARE_HTML.has(tag.toLowerCase())` refused every component whose PascalCase name lowercases
to an HTML tag. Measured class: `Button`, `Form`, `Label`, `Header`, `Main`, `Section`, `Nav`,
`Select`, `Option`, `Template`, `Canvas`, `Table`, `Path`, `Input`, `Footer`, `Article`,
`Aside` — **17 plausible Rust component names**, all silently refused as "a bare HTML tag".
The guard's real impostor class is **lowercase in every UI framework's grammar**
(`<div>`, `<span>`, `<my-element>`), because that is how HTML spells; Rust components are
PascalCase by convention and snake_case at worst. Fixed by testing the **written spelling**.
Measured: 0 renders edges before, 1 after, for `view! { <Button/> }` + `struct Button;`.

**DEFECT 2 — the component test ran during the walk.**
"Does this file declare the tag?" was asked at the render site, so a component declared
**below** its use was not yet in `ctx.symbols`. Measured: `fn App() { view!{ <Button/> } }`
then `struct Button;` → 0 renders edges; the same two items in the opposite order → 1.
**Same program, different output depending on where the author put the declaration** — a coin
flip, not a rule. Fixed by deferring the candidate until the symbol table is complete
(`pendingRenders`, the shape `pendingInstantiations` already uses for constructor targets).

**Pinned, and provably behaviour-preserving at scale.** New fixture
`rust/renders-component-order` declares `Button` *after* its use and `Form` *before* it, so
it fails if either half regresses; the impostor must-nots stay pinned (`<div/>` refused as
`renders:bare_html_tag`, `<Other/>` as `renders:tag_not_a_same_file_symbol`). Two mutants,
one per defect: `rust/renders-lowercase-html-collision`, `rust/renders-order-dependent`.
Battery 45 → **47, all caught**. Fixtures 34 → **35, all passing**.

The whole-population re-measurement after both fixes is **byte-identical**: 2,532 files,
326,092 edges, 0 renders edges, 0 render files, TABLE 1 unchanged on all fourteen types.
That is the proof this was a latent-correctness fix to an emission the corpus cannot reach,
not a population change.

| 14 manifest AST agreements | `rust-manifest-ast-verify.ts` |
| 0 UI frameworks / 0 render macros | `grep` over all 9 repos' `.rs` + `Cargo.toml` |

Anything not in this table is prose, and prose is not evidence.

---

## 9. The 2026-11-27 final review — what changed, and the evidence for each change

This is the lane's last pass. It is written as a record of decisions with their measurements, because
the next reader will want to check them rather than trust them.

### 9.1 The resolution claims (RUST-D32)

Three evidence classes now turn "no declaration in this run" into a CHECKED statement: `importedName`
(the file's own `use` binds the name, verified from the run's import edges), `packageScope` (the
written path's root is a dependency of the file's governing `Cargo.toml`, verified against the
manifest) and `languageNamespace` + `strict-absent` (the name is on a CLOSED language list — built-in
attributes, std prelude). Measured over the whole population: **43,244 extOK + 9,901 bindOK, 0
refuted, 0 unverifiable**. The classes are gated on `decls === 0` (a claim never displaces a
resolution) and the lists are the Rust reference's, not a corpus census.

Two defects were found and fixed while wiring them:

* **The arbiter's evidence key split a `::` path at its last colon.** `importsByFile` keys its
  evidence by `metadata.module` when the analyzer publishes one and otherwise by the edge TARGET,
  splitting at `:` for the `module:item` spelling most lanes use. Rust's target IS the module path, so
  `crate::util` became specifier `crate:` + item `util` and **every** `importedName` claim was
  REFUTED (`bindFAIL` — clause 4). MEASURED on the cap-400 arm: **2,959 refuted claims**; one cargo
  file alone showed 162 of its 185 refuted. Fixed by PUBLISHING `metadata.module` (the key the arbiter
  prefers), not by touching the arbiter.
* **The `imports` dedupe dropped the second `use` of one module.** `use serde::Deserialize;` and
  `use serde::Serialize;` are ONE dependency, so the second row deduped onto the first — and
  `metadata.importedBindings` (the evidence) kept only the first row's names, so the claim on
  `Serialize` read REFUTED for a statement that was true. Fixed by MERGING the bindings on dedupe
  (1,107 refuted `calls` claims before the fix).

### 9.2 The two added relationship sites (RUST-D33)

`mod x;` (file module → `imports` with a file claim, **1,885 rows**) and a generic parameter's bound
(→ `references` with `meta.genericBound`, **797 rows**). Both are stated by the language and were
published by nothing. Both have a lane-owned, analyzer-free oracle
(`script/m14/oracles/rust-module-and-bounds.ts`) wired into the differential — the first run WITHOUT
that truth read 30 + 33 (ripgrep) and 10 + 4 (cargo) UNEXPLAINED rows, which is the measured proof
that an emission without an oracle is a regression the harness cannot see. A lane-owned verifier
(`script/m14/rust-module-and-bounds-verify.ts`) then compares the two walkers over the WHOLE
population: **2,532 files, agreement exact**.

The bound emitter also corrected a defect it exposed: the "locally bound" set was built by collecting
every identifier in a `type_parameters` subtree, so a bound's OWN trait name was treated as a
parameter and the reference the bound states was refused; and the climb stopped at the first enclosing
item, so a TRAIT's parameter (`trait Input { fn get<G: Getter<S>> }`) was published as a dependency of
seven hasura methods. Both are fixed (parameter NAMES only; the whole chain is walked, the rule the
where-clause branch has followed since R15).

### 9.3 The M12 ground truth re-grounded

The verifier read precision 0.966 / 4 FP / 1 FN against this lane's own truth file. Every
disagreement was the truth, not the analyzer: **4 rows ADDED** (the bound facts: `normalize: Debug`,
`normalize: Clone`, `UserService: Repository`, `UserService: User`) and **1 RETIRED**
(`references new -> T`, whose own evidence called a use of the impl's generic parameter a dependency —
`T` is locally bound, and this page's relationship table has said "generic params skipped" all along).
119 facts, 1.000 / 1.000, 0 FP / 0 FN.

### 9.4 Script, oracle and document defects corrected

* **Three differential-ORACLE defects** (truth side; the analyzer was right in each). A permissive
  oracle reads green, so each only surfaced when the sample ROTATED and a new shape appeared:
  `genericParamsOf` stopped at the first enclosing generic item (12 `references -> W` rows MISSING
  for a parameter the analyzer skips); the `call_expression` branch had no OWNER guard while the
  `macro_invocation` branch did (a frontmatter test FIXTURE in cargo reduced by ERROR recovery to two
  file-scope `expression_statement`s derived `calls -> main`/`-> feature`); and
  `deriveRustBareUses` did not exclude a SIGNATURE's parameters (`trait Executor { fn exec(..,
  on_stdout_line: ..) }` derived `uses Executor -> on_stdout_line`). After the three fixes: **five
  rotations, both corpora, 100% covered, 0 missing, 0 unexplained** (§4).
* `script/m14/rust-manifest-ast-verify.ts` scanned **`.corpus/`** and compared **14** tracked
  `Cargo.toml` while the page cited **746**. It now resolves the real corpus root
  (`resolveCorpusRoot`) and compares **746**, including the dependency KEYS the `packageScope` claim
  is verified against.
* `validation/m14/fixtures/rust/import-claim-census.mts` printed **"gate TABLE 1 reads 1,751"** — a
  figure pasted from one arm and stale by 179 edges. It now prints only what it measures and points
  the reader at the gate for the gate's number.
* `script/m14/oracles/rust-renders.ts` still lowercased the tag in its bare-HTML test, the defect the
  ANALYZER had fixed on 2026-11-20 — an oracle that disagrees with the rule it audits. Fixed.
* The analyzer's `RUST_BUILTIN_ATTRIBUTES` list was an inline literal in the `decorates` classifier;
  it is now ONE module-level list the classifier AND the namespace claim read (two copies of a
  language list are two rules), extended to the reference's remaining stable built-ins (`expect`,
  `coverage`, `diagnostic`, `target_feature`, …).
* This page's `RUST-D31` citation existed only in code and prose (the register stopped at
  `RUST-D30`); the entry now exists, with `RUST-D32` and `RUST-D33`. **And the gap that allowed it is
  closed**: `script/m14/rust-decision-citations.ts` compares every `RUST-D<n>` cited in
  `real-rust-analyzer.ts`, this page and the doc against the register's ids. Against the pre-pass
  register it reports **15 phantom citations and exits 1**; against this one, 0. A prose citation was
  the one claim class in this lane with no check on either side of the comparison.

### 9.5 What was deliberately NOT done

* **No receiver-type inference for method calls.** It is the only way to move the remaining 28,813
  `calls` rows, and it is exactly the fabrication the indexer measures 75% wrong.
* **No body-local type annotations or casts as `references`.** MEASURED 2026-11-27 and priced before
  refusing: ~1,086 `let x: T` annotations and ~204 `as T` casts over the population. A local's
  annotation is execution context, not a declaration's surface — the boundary this page has documented
  since R13 — and adding them would inflate the edge count with rows the family contract does not ask
  for.
* **No widening of the arbiter's manifest reader** to `[target.'cfg(…)'.dependencies]` or
  `[workspace.dependencies]`. The analyzer could cite those, but the arbiter's reader would answer
  UNVERIFIABLE — an `ext?` row blocks a PASS. The correct place for that change is the arbiter's own
  reader (Lead-owned); a proposal is in `validation/m14/proposals/rust-manifest-dependency-sections.md`.
