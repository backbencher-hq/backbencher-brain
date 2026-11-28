# Rust lane — state

**As of:** 2026-11-27, LATE PASS (the lane's second and last arm of the day — six sites, two
manifest readers and two stale mutants; §9.6 is that pass's own record and supersedes §1's TABLE 1,
which is kept as the arm it measured)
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

Whole admitted population, measured 2026-11-28 (deep pass) with
`BB_CORPUS_ROOT=/home/ishaq2321/bb_tests/repositories bun script/m14/incoming-gate.ts rust rs 0`,
committed verbatim as `validation/m14/measurements/rust-arm-2026-11-28-final.log`.

**2,532 parsed of 2,532 admitted · 9 repositories · 0 failed · 327,761 edges.**

**THE TABLE BELOW IS THE CURRENT STATE (§9.8).** The earlier arms are kept in §1d, §9.6 and §9.7;
none of them is current.

| # | type | edges | resolved | amb(decl) | unresolved | extOK | bindOK | state |
| --- | --- | ---: | ---: | ---: | ---: | ---: | ---: | --- |
| 1 | `calls` | 180,486 | 52,694 | 85,103 | 27,774 | 13,424 | 1,491 | emitted |
| 2 | `references` | 39,278 | 17,676 | 9,475 | 498 | 7,181 | 4,448 | emitted |
| 3 | `uses` | 27,717 | 20,219 | 6,053 | 489 | 0 | 956 | emitted |
| 4 | `contains` | 22,503 | 22,503 | 0 | 0 | 0 | 0 | emitted |
| 5 | `decorates` | 15,930 | 1,968 | 6,567 | 387 | 6,952 | 56 | emitted |
| 6 | `imports` | 13,495 | 2,071 | 297 | 1,141 | 9,986 | 0 | emitted |
| 7 | `mixes_in` | 11,176 | 695 | 1,030 | 2 | 6,925 | 2,524 | emitted |
| 8 | `exports` | 6,183 | 5,809 | 338 | 0 | 0 | 36 | emitted |
| 9 | `instantiates` | 6,149 | 4,524 | 1,097 | 6 | 458 | 64 | emitted |
| 10 | `overrides` | 2,910 | 2,910 | 0 | 0 | 0 | 0 | emitted |
| 11 | `implements` | 1,901 | 698 | 191 | 39 | 653 | 320 | emitted |
| 12 | `extends` | 30 | 1 | 1 | 1 | 23 | 4 | emitted |
| 13 | `part_of` | 3 | 0 | 0 | 0 | 3 | 0 | emitted |
| 14 | `renders` | 0 | 0 | 0 | 0 | 0 | 0 | emitted, **corpus-unexercised** |
| | **TOTAL** | **327,761** | **131,768** | **110,152** | **30,337** | **45,605** | **9,899** | |

Closure is exact per type: `edges = resolved + amb(decl) + unresolved + extOK + bindOK`.
`amb(kind)` is a subset of `amb(decl)` and is printed beside it, never added. `unclassed = 0`.
**`extFAIL = 0` and `bindFAIL = 0`** — no claim this lane emitted was refuted, and **`ext? = 0`,
`bind? = 0`** — none was unverifiable. Instrument self-test: PASS (positive control fired).

**14 emitting + 0 ruled = 14.** No relationship type is ruled for Rust. See §3.

**What moved in the 2026-11-27 passes, and why** (the 2026-11-19 arm is the baseline; the 2026-11-28
pass then moved only `uses` −606, `references` −5 and `extends` +1 — §9.7.1 — and every row below is
otherwise still current):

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

### 1b. Resolution quality, per type (2026-11-28 deep pass)

| type | edges | resolved | %resolved | %ambDecl | %unresolved | %claimed (ext+bind) |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| `calls` | 180,486 | 52,694 | 29.2% | 47.2% | 15.4% | 8.3% |
| `references` | 39,278 | 17,676 | 45.0% | 24.1% | 1.3% | 29.6% |
| `uses` | 27,717 | 20,219 | 72.9% | 21.8% | 1.8% | 3.4% |
| `contains` | 22,503 | 22,503 | 100.0% | 0.0% | 0.0% | 0.0% |
| `decorates` | 15,930 | 1,968 | 12.4% | 41.2% | 2.4% | 44.0% |
| `imports` | 13,495 | 2,071 | 15.3% | 2.2% | 8.5% | 74.0% |
| `mixes_in` | 11,176 | 695 | 6.2% | 9.2% | 0.0% | 84.5% |
| `exports` | 6,183 | 5,809 | 94.0% | 5.5% | 0.0% | 0.6% |
| `instantiates` | 6,149 | 4,524 | 73.6% | 17.8% | 0.1% | 8.5% |
| `overrides` | 2,910 | 2,910 | 100.0% | 0.0% | 0.0% | 0.0% |
| `implements` | 1,901 | 698 | 36.7% | 10.0% | 2.1% | 51.2% |
| `extends` | 30 | 1 | 3.3% | 3.3% | 3.3% | 90.0% |
| `part_of` | 3 | 0 | 0.0% | 0.0% | 0.0% | 100.0% |
| `renders` | 0 | 0 | — | — | — | — |
| **TOTAL** | **327,761** | **131,768** | **40.2%** | **33.6%** | **9.3%** | **16.9%** |

| type | edges | resolved | %resolved | %ambDecl | %unresolved | %claimed (ext+bind) |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| `calls` | 180,486 | 52,703 | 29.2% | 47.1% | 15.3% | 8.4% |
| `references` | 39,273 | 17,672 | 45.0% | 24.1% | 2.2% | 28.6% |
| `uses` | 27,717 | 20,219 | 72.9% | 21.8% | 1.8% | 3.4% |
| `contains` | 22,503 | 22,503 | 100.0% | 0.0% | 0.0% | 0.0% |
| `decorates` | 15,930 | 1,968 | 12.4% | 41.2% | 2.4% | 44.0% |
| `imports` | 13,495 | 2,071 | 15.3% | 2.2% | 9.1% | 73.3% |
| `mixes_in` | 11,176 | 695 | 6.2% | 9.2% | 0.0% | 84.5% |
| `exports` | 6,183 | 5,809 | 94.0% | 5.5% | 0.0% | 0.6% |
| `instantiates` | 6,149 | 4,524 | 73.6% | 17.8% | 0.8% | 7.8% |
| `overrides` | 2,910 | 2,910 | 100.0% | 0.0% | 0.0% | 0.0% |
| `implements` | 1,901 | 698 | 36.7% | 10.0% | 11.3% | 42.0% |
| `extends` | 30 | 1 | 3.3% | 3.3% | 6.7% | 86.7% |
| `part_of` | 3 | 0 | 0.0% | 0.0% | 0.0% | 100.0% |
| `renders` | 0 | 0 | — | — | — | — |
| **TOTAL** | **327,756** | **131,773** | **40.2%** | **33.6%** | **9.4%** | **16.8%** |

**The honest reading.** **57.0% of every edge now carries a CHECKED answer** — it resolved, or it
carries a claim the project verifies (186,763 of 327,756, against 137,868 of 326,092 = 42.3% on the
2026-11-19 arm). Unresolved fell **77,897 → 30,850 (−60%)** with **0 refuted and 0 unverifiable
claims**.

* **`calls` is still the largest unresolved bucket (27,774 = 92% of the wall) and it is ONE class**:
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
* **`imports` 73.3% claimed** is the claim design working: a module path's honest terminal state is a
  FILE/namespace/manifest claim, not a declaration.
* **`mixes_in` 84.5% claimed** is the prelude-derive set + `use`-bound derives: `#[derive(Debug)]`
  names the prelude's derive macro, and `#[derive(Serialize)]` with `use serde::Serialize` names a
  name the file itself binds.

### 1c. The symbol surface (independent census, 2026-11-28)

| quantity | value |
| --- | ---: |
| admitted files | 2,532 |
| symbols | **40,492** |
| relationships | **327,761** |
| files carrying a parse-error tree | 525 |
| macro-argument reads (0.6 class) | 2,326 |
| refused edges (counted, not silent) | **2,248** (0.686% of edges) |

**By kind:** function 10,175 (25.1%) · method 8,422 (20.8%) · property 7,892 (19.5%) ·
enum_member 3,918 (9.7%) · impl 3,256 (8.0%) · struct 2,283 (5.6%) · module 2,125 (5.2%) ·
enum 1,025 (2.5%) · variable 615 (1.5%) · type 606 (1.5%) · macro 104 (0.3%) · trait 71 (0.2%).

**By visibility:** private 28,040 (69.2%) · public 11,717 (28.9%) · crate 682 (1.7%) ·
super 53 (0.1%).

**Refusals, by class:** `uses:identifier_read` 1,223 · `calls:macro_invocation` 475 ·
`decorates:unnamed_declaration` 265 · `decorates:inner_attribute` 202 ·
`calls:call_expression` 63 · `uses:field_expression` 9 · `part_of:include_non_literal` 1 ·
`references:keyword_bound_subject` 6 (RUST-D37/D41) · `references:unnameable_impl_source` 0 (RUST-D41: the 12 rows with an impl above them are written from `anonymous_impl`) ·
`contains:self_named_member` 4 (§9.6.4).

**The refusal ledger is the honesty contract in one number: 2,260 edges (0.689%) were
dropped and every one is named.** The largest class, `uses:identifier_read` (1,223), is
the R1 declaration-position guard: a name that appears in a declaring position (a
macro name, a trait-method signature, a fn-pointer parameter, an attribute, a `use`
path, a where-bound) is *not* a read. That is the intended filter, and its size is
measured rather than asserted.

### 1d. Confidence and evidenceClass, by type (from the fresh census)

| type | confidence written | evidenceClass |
| --- | --- | --- |
| `calls` | 1.0 (×180,486) | `usage_contextual` |
| `contains` | 1.0 (×22,503) | `structural` |
| `uses` | 1.0 (×13,194) · 0.9 (×12,803) · 0.6 (×2,326) | `usage_contextual` |
| `references` | 0.9 (×39,249) · none (×29, the where-bound class) | `import_based` (39,249) · `reference_qualified` (29) |
| `imports` | 1.0 (×13,495) | `import_based` |
| `exports` | 1.0 (×6,183) | `structural` |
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

The completeness spec's design-decision register contains 52 entries (RUST-D34…D39 were added by the
late pass, §9.6). Two of them are *historical*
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
| fixtures | `bun script/m14/run-fixtures.ts --lang rust` | **43 pass / 0 fail** (41 after the previous pass; new here: `std-path-claim` and `written-receiver-type`) |
| mutants | `npx tsx script/m14/rust-lane-mutants.ts` (lane-owned battery) | **19/19 caught, 0 survivors** — three added in the deep pass (one per RUST-D45…D47, the third being the decoy stated AS a mutant), five in the pass before (one per RUST-D40…D44), and five added or repaired before that, two of those because they had gone STALE (§9.6.3). The shared registry (`mutate-analyzer.ts`, MASTER-owned) keeps its own 47 rust mutants unchanged |
| grammar audit | `npx tsx script/m14/audit-analyzer-grammar.ts --lang rust` | **PASS refs=91 unknown=0 unknownFields=0** (caught `optional_type_parameter`, a name this grammar does not declare, before commit) |
| docs | `npx tsx script/m14/verify-analyzer-docs.ts --lang rust` | see the run below — the page was rewritten to the shipped contract this pass |
| differential | `--lang rust --sample 60` | **0 missing / 0 unexplained at 100% coverage, five rotations, both corpora** (§4 — three oracle defects fixed to get here) |
| M12 differential | `bun script/m12/verify-analyzer.ts rust` | **exit 0 — precision 1.000, recall 1.000, TP 119, FP 0, FN 0** (truth re-grounded to **119 facts**: 1 retired, 4 added — see §9) |
| declaration | `rust-declaration.ts` | 14/14 types close exactly |
| manifest AST | `bun script/m14/rust-manifest-ast-verify.ts` | **PASS — 746 manifests, 0 disagreements**, comparing the dependency names the `packageScope` claim cites, DERIVED FROM THE TOML AST's `dotted_key` structure — it FAILS against the pre-fix reader (§9.6.2) |
| claim census | `npx tsx validation/m14/fixtures/rust/claim-census.mts` | **PASS** — every emitted claim re-checked by the ARBITER's own verifiers; C1–C5 controls passed (C5 is new: the inline-module mount reads `""` on the pre-fix arithmetic and `src/util.rs` on the fixed one) |
| site oracle agreement | `npx tsx script/m14/rust-module-and-bounds-verify.ts --files 0` | **PASS — 2,532 files, 1,885 module rows + 798 bound rows, row-for-row agreement** |
| typecheck | `tsc` on the analyzer | **0 errors in `real-rust-analyzer.ts`** |
| decision citations | `npx tsx script/m14/rust-decision-citations.ts` | **PASS** — 0 phantom against the **61-entry** register (RUST-D34…D39 added by the late-2026-11-27 pass, RUST-D40…D44 by the next, RUST-D45…D48 by the deep pass). Reverting the register to the pre-pass state (`--spec` of `67a496278^`) reads **15 phantom citations, exit 1** — the check demonstrably fails on the defect it exists for |
| regex census | `bun script/m12/verify-regex-census.ts` | **PASSED** — rust still carries **0** regex literals |
| whole-population arm | `incoming-gate.ts rust rs 0` | **2,532/2,532, 327,761 edges, closure exact, extFAIL 0, bindFAIL 0, ext? 0, bind? 0** (§9.8) |

The grammar audit's repo-wide `dead-literal gate FAILED` line names **javascript** and
**typescript** (another lane's regressions, not this one); rust's own row is PASS with 0 unknown.

The incoming gate's verdict on the current arm is **FAIL on clause 1** — 110,143 ambiguous + 30,850
unresolved of 327,756 edges. That is the DESIGNED state, not a regression: clause 1 counts the
key-space ambiguity of a bare-name model (see §1b), and the lane's own §1b prices it per type. What
the three 2026-11-27/28 passes could move — the UNRESOLVED half — moved from 77,897 to 30,850 (−60%).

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

## 9.6 The late 2026-11-27 pass — six sites, two readers, and two stale mutants

This is the lane's last arm of the day and it supersedes §1's TABLE 1. Same population
(**2,532/2,532 parsed, 9 repositories, 0 failures**), committed verbatim as
`validation/m14/measurements/rust-arm-2026-11-27-late-pass.log`.

| # | type | edges | resolved | amb(decl) | unresolved | extOK | bindOK |
| --- | --- | ---: | ---: | ---: | ---: | ---: | ---: |
| 1 | `calls` | 180,486 | 52,703 | 85,094 | **27,597** | 13,601 | 1,491 |
| 2 | `references` | 39,278 | 17,676 | 9,475 | **880** | 6,799 | 4,448 |
| 3 | `uses` | 28,323 | 20,301 | 6,302 | 764 | 0 | 956 |
| 4 | `contains` | 22,503 | 22,503 | 0 | 0 | 0 | 0 |
| 5 | `decorates` | 15,930 | 1,968 | 6,567 | **387** | 6,952 | 56 |
| 6 | `imports` | 13,495 | 2,071 | 297 | **1,233** | 9,894 | 0 |
| 7 | `mixes_in` | 11,176 | 695 | 1,030 | **2** | 6,925 | 2,524 |
| 8 | `exports` | 6,183 | 5,809 | 338 | 0 | 0 | 36 |
| 9 | `instantiates` | 6,149 | 4,524 | 1,097 | **47** | 417 | 64 |
| 10 | `overrides` | 2,910 | 2,910 | 0 | 0 | 0 | 0 |
| 11 | `implements` | 1,901 | 698 | 191 | 214 | 478 | 320 |
| 12 | `extends` | 29 | 1 | 1 | 2 | 21 | 4 |
| 13 | `part_of` | 3 | 0 | 0 | 0 | 3 | 0 |
| 14 | `renders` | 0 | 0 | 0 | 0 | 0 | 0 |
| | **TOTAL** | **328,366** | **131,859** | **110,392** | **31,126** | **45,090** | **9,899** |

Closure is exact per type again, and the two claims columns are unchanged in kind: **`extFAIL = 0`,
`bindFAIL = 0`, `ext? = 0`, `bind? = 0`** — the arm that emitted 1,846 MORE checked claims than the
earlier one refuted none of them. Edges with a CHECKED answer: **187,272 of 327,761 = 57.1%** (was
185,005 = 56.3%); unresolved **32,966 → 31,126 (−5.6%)**; ambiguous unchanged at 110,392 (a key-space
property, §1b).

### 9.6.1 The six analyzer changes, each with its own measurement

| id | change | measured before → after |
| --- | --- | --- |
| `RUST-D34` | `extern crate foo;` publishes `imports(scope -> crate)` (`relationshipType: extern_crate`, alias-aware binding, `packageScope` claim) | 22 sites published NOTHING → all published; `imports` edges 13,480 → 13,495 (22 sites, 14 deduped onto a `use` row for the same crate — the lane's one-dependency-per-path rule) |
| `RUST-D35` | the manifest dependency reader reads a DOTTED key's first segment, a dependency SUB-TABLE and a TARGET section — and the arbiter's reader was widened in the same commit | 248 dotted dependency lines over 48 manifests were recorded as 117 bogus crate names (`anyhow.workspace`) by the analyzer and as NOTHING by the check; `imports` unresolved 1,648 → 1,233, `extOK` 9,466 → 9,894, `calls` unresolved 28,813 → 27,597 |
| `RUST-D36` | `use path::X as _;` binds NO name (`items`/`importedBindings`/`use` map) | 132 sites carried `["_"]` — a binding no Rust source writes — now empty |
| `RUST-D37` | a `where` SUBJECT spelled `Self` resolves to the enclosing impl type, or is refused and counted in a trait | 10 rows published `references -> Self`; now 5 resolve to the impl type and 5 are refused (`references:keyword_bound_subject`) |
| `RUST-D38` | the CLOSED prelude list gains the six documented macros it lacked (`dbg`, `eprint`, `eprintln`, `format_args`, `option_env`, `compile_error`) | 208 rows claimed (`calls` 190, `uses` 18) |
| `RUST-D39` | a `self::`/`super::` path inside an inline `mod` resolves through the module mount | 173 measured sites were unclaimable; the arm's `imports` `extOK` includes them; control C5 in the claim census fails on the pre-fix arithmetic |

### 9.6.2 The instrument was widened WITH the emitter, and the verifier was rewritten to model Cargo

A `packageScope` claim is only worth what the project can CHECK, and the check's reader
(`script/m14/manifest-reader.ts`) matched `^([A-Za-z0-9_-]+)\s*=` per line — a pattern that cannot
match a dotted key at all. So the analyzer and the arbiter were blind in two different ways to the
same 248 lines, and the lane's own verifier could not see it because its grammar-side derivation also
read the dotted key as ONE name (`anyhow.workspace`).

Fixed in this order, each step measured:

1. the analyzer's `rustManifestFacts` takes a dotted key's FIRST segment inside a dependency section,
   and records a dependency SUB-TABLE's own name (748 manifests: 1,559 → 1,608 dependencies, 0 bogus);
2. the arbiter's Cargo branch reads the same three shapes, so the new claims can be confirmed;
3. `script/m14/rust-manifest-ast-verify.ts` derives the dependency name from the TOML AST's
   `dotted_key` STRUCTURE instead of the reader's string handling. **It FAILS against the pre-fix
   reader** (`cargo/benches/benchsuite/Cargo.toml`: reader `cargo.workspace,flate2.workspace,…` vs
   grammar `cargo,cargo-util,flate2,…`) and **PASSES over all 746 tracked manifests** against the
   fixed one — `validation/m14/measurements/rust-manifest-dotted-keys-2026-11-27.txt`;
4. `validation/m14/fixtures/rust/claim-census.mts` exercises all three shapes end to end (a dotted
   key, a sub-table, a target section) and re-checks every claim with the ARBITER's own verifiers:
   `importedName 5 · packageScope 9 · prelude-namespace 2 · builtin-namespace 1`, all verified.

`[workspace.dependencies]` stays REFUSED on both sides (it lists the WORKSPACE members' dependencies,
not the analysed crate's), and `[patch.crates-io]` is untouched: a patched source is not a declared
dependency of the crate whose file is being read.

### 9.6.3 Two stale mutants found and repaired

`script/m14/rust-lane-mutants.ts` reported **9/11 caught** at the start of this pass, and both
survivors were stale rather than uncaught:

* `rust/overrides-target-bare-method` transformed the override target by stripping everything before
  the last dot — a NO-OP once the emitter moved to member LEAF targets (its own fixture expects
  `En.greet -> greet`), so it could never fail. Replaced by `rust/overrides-target-dotted`, which
  injects the PRE-FIX spelling (`Trait.method`) that the emitter's header measures at 100%
  unresolved, and is caught by a new leaf-target forbid row in `rust/trait-impl-overrides`.
* `rust/overrides-any-local-trait-name` injected `Ghost.ping -> Foreign.ping`, a pairing no fixture
  row could match (the fixture's source contains no `Ghost`). Replaced by
  `rust/overrides-wrong-local-trait`, which relabels the fixture's own `En.greet` row to the other
  trait the file declares (`Salut`) — the same defect on a row that exists — and is caught by a new
  wrong-trait forbid row.

Four mutants were added for this pass's sites (`where-self-keyword-target`, `extern-crate-unpublished`,
`prelude-macro-claim-dropped`, `blank-alias-binding`). **11/11 caught, 0 survivors** —
`validation/m14/measurements/rust-lane-mutants-2026-11-27-late.txt`.

### 9.6.4 Two oracles and three scripts repaired — the 79 disagreements that were not analyzer defects

`verify-rust-ontology-residual.ts` compares the analyzer's `contains` and `overrides` rows against the
lane's own oracle modules over the WHOLE population (25,417 rows at the start of this pass) and exited
**1** with **79 disagreements**. Every one was the ORACLE, and both were stale against contracts the
analyzer already documents:

| site | stale rule | measured |
| --- | --- | --- |
| `script/m14/oracles/rust-overrides.ts` | "the trait must be declared IN THIS FILE" — superseded 2026-10-19 (Lead §21.11/task-9: a foreign trait impl IS an override at 0.85, `reasonCode: cross-file-trait-signature`); and a path-prefixed trait (`impl serde::Serialize for X`) was refused rather than read by its LEAF; and the impl's own GENERIC PARAMETER was accepted as an implementing type | 40 analyzer rows with no oracle row + 23 more after the first repair |
| `script/m14/oracles/rust-contains.ts` | a blank member name (`const _: u32 = 0`) was emitted as a contained name | 1 TRUTH-ONLY `contains _` row |
| **the analyzer** | `contains X -> X` for a member whose name equals its owner's (`enum Packages { Packages(Vec<Package>) }`) — indistinguishable from a cycle, and refused by the lane's own contains check | 3 rows, now refused and counted as `contains:self_named_member` |

After the repairs: **0 analyzer rows with no oracle row, 0 oracle rows with no analyzer edge, over all
2,532 files** — "the analyzer and the lane's contains/overrides oracles agree on every file, in both
directions". Three further script defects were found on the way:

* `script/m14/rust-extended-types-census.ts` hard-coded `path.resolve(process.cwd(), ".corpus")`, so a
  run with `BB_CORPUS_ROOT` set still counted the in-repo checkout: **MEASURED `122 files, 1 repos`
  against a population of 2,532 across 9**, while the declaration it backs refuses any population that
  does not match the arm's. It now resolves the corpus root the way every other instrument does, and
  the regenerated census agrees with the arm (2,532/2,532, 9 repos, `filesRead == admitted`).
* `script/m14/verify-rust-ontology-residual.ts` defaulted its corpus root to the LITERAL string
  `"<corpus-root>/bb_tests/repositories"` — a path no box has, so its documented default failed with
  `ENOENT` before it measured anything.
* `script/m14/verify-rust-contains.ts` asserted that a function does NOT own a nested `static`, which
  is the OPPOSITE of RUST-D17 (a function-local `const`/`static` is a declaration with a type, an
  initializer and a line, owned by the enclosing function; measured 43 + 22 sites). That single check
  had kept the instrument's exit code red for a correct emission, which trains a reader to ignore it.
  It now asserts RUST-D17 and adds the `let` negative control (M11.11: a local binding declares
  nothing).

### 9.6.5 What this pass deliberately did NOT do

* **The `std`-rooted LEAF target class stays unresolved** (`std::fmt::Formatter` → `Formatter`, the
  largest remaining `references` bucket). The honest statement — "the written path's root is a system
  crate" — would need a claim kind the arbiter does not have (`namespaceMatchOf` reads the TARGET's
  root, and a leaf has none). Widening the arbiter's claim vocabulary is a Lead decision, not a lane
  edit; the class is priced here instead (880 `references` unresolved, ~500 of them this shape).
* **No receiver-type inference** for the 27,597 unresolved `calls` rows: unchanged from §6.1, and the
  reason is still that a fabricated receiver type is the `arbitraryTwin` failure the indexer measures
  ~75% wrong.
* **No claim on the self-circular `self::`/`super::` one-segment case** (§9.6.1's RUST-D39 refuses it
  by construction: the file claim would name the importing file).

### 9.6.6 The evidence this pass leaves on disk

| artifact | what it proves |
| --- | --- |
| `validation/m14/measurements/rust-arm-2026-11-27-late-pass.log` | the whole arm, verbatim: 2,532/2,532, 9 repos, TABLE 1, closure, `extFAIL 0` |
| `validation/m14/measurements/rust-manifest-ast-verify-2026-11-27-late.txt` | the analyzer's TOML reader equals the served grammar over 746 manifests |
| `validation/m14/measurements/rust-manifest-dotted-keys-2026-11-27.txt` | that same control FAILING against the pre-fix reader, and the population effect |
| `validation/m14/measurements/rust-claim-census-2026-11-27-late.txt` | every claim re-checked by the arbiter's own verifiers, C1–C5 |
| `validation/m14/measurements/rust-lane-mutants-2026-11-27-late.txt` | 11/11 mutants caught, 0 survivors |
| `validation/m14/measurements/rust-extended-census.json` | regenerated construct census over 2,532/2,532 files (16,195 outer attribute sites, 11,176 derive args, 431 `use_as_clause` / 132 `as _`, 1,898 file modules, 3 `include!` literals) |
| `validation/m14/measurements/rust-symbol-census.json` | regenerated symbol/edge/refusal census: 40,492 symbols, 328,366 relationships, 2,247 named refusals — the SAME edge count the arm reports |
| `validation/m14/instruments/rust/incoming-declaration.json` | rebuilt from that arm and that census: 14/14 types close exactly, population and corpus root read from the arm's own log |
| `validation/m12/results/rust-differential.json` | regenerated: precision 1.000, recall 1.000, 119 facts, 0 FP / 0 FN |

## 9.7 The final 2026-11-28 pass — five statements that were published INVERTED

The two passes above hunted MISSING relationships. This one hunted the opposite defect: a published
row that says the **opposite** of what the source says — the class that no resolution count can see,
because an inverted statement resolves exactly as well as a true one (`impl !Send for X` publishing
`implements X -> Send` resolves perfectly and is still false).

**Method.** A 28-program Rust-feature sweep (blanket and negative impls, `impl dyn Trait`, GATs,
const generics, `impl Trait<Assoc = …>`, `Box<dyn Fn(..)>`, `extern "C"` blocks with `#[link]`,
`#[path]`, `pub(in crate::api)`, turbofish calls, `let … else`, async traits, tuple structs,
`#[repr(transparent)]`, proc-macro crates, nested `fn`/`struct` in a body, `match` guards, struct
update syntax) run through the production entry, each read against what the LANGUAGE says the
construct means. Five rows were inverted; the rest confirmed the existing rules (list in §9.7.3).

### 9.7.1 The five changes

| id | construct | what was published | what the language says | measured |
| --- | --- | --- | --- | --- |
| **RUST-D40** | `x.collect::<Vec<_>>()`, `it.map::<u8, _>(..)` — a TURBOFISH callee | `uses -> collect` (a method name in a field-read slot) | a method call is not a field read; the call branch already owns the edge | **606** fabricated rows over 830 turbofish sites (82 resolved, 249 ambiguous, 275 unresolved); `uses` 28,323 → 27,717 |
| **RUST-D41** | `impl<T: Copy> Describe for T` — a blanket impl | container `T::r#impl`, `contains T -> …`, `implements T -> Describe` | `T` is a generic PARAMETER: it may not occupy a type-name slot | **3** `implements` rows + **8** containers; now `anonymous_impl` with `metadata.implementedType`; 12 bound rows counted `references:unnameable_impl_source` and `references` −5 |
| **RUST-D42** | `impl !Send for X` — a negative impl | `implements X -> Send` | the impl asserts the OPPOSITE; the honest row is silence | **0** sites (unstable feature); fixture-pinned, counted `implements:negative_impl` |
| **RUST-D43** | `extern "C" { pub fn strlen(..); pub static errno: i32; }` | `exports (file) -> strlen` / `-> errno` | a declaration of a linker-provided symbol is not this file's publication | **0** sites; fixture-pinned — the symbol (marked `isDeclaration`) stays, so the call still resolves |
| **RUST-D44** | `trait Needs where Self: Marker` | nothing (no `extends`) | the where clause IS the supertrait list, exactly as `trait Needs: Marker` | **1** site; `extends` 29 → 30, extOK 45,090 → 45,091 |

Each has a register entry (57 total: 35 RULED, 21 FIXED, 1 CORRECTED), a fixture, and a lane mutant
that REVERTS it and is CAUGHT.

### 9.7.2 The arm — the numbers, and why they went DOWN

`BB_CORPUS_ROOT=… bun script/m14/incoming-gate.ts rust rs 0`, committed verbatim as
`validation/m14/measurements/rust-arm-2026-11-28-postfix.log`. Same population as every arm on this
page: **2,532/2,532 parsed, 9 repositories, 0 failures, `unclassed 0`**.

| type | edges | resolved | amb(decl) | unresolved | extOK | bindOK |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| `calls` | 180,486 | 52,703 | 85,094 | 27,597 | 13,601 | 1,491 |
| `references` | 39,273 | 17,672 | 9,475 | 879 | 6,799 | 4,448 |
| `uses` | 27,717 | 20,219 | 6,053 | 489 | 0 | 956 |
| `contains` | 22,503 | 22,503 | 0 | 0 | 0 | 0 |
| `decorates` | 15,930 | 1,968 | 6,567 | 387 | 6,952 | 56 |
| `imports` | 13,495 | 2,071 | 297 | 1,233 | 9,894 | 0 |
| `mixes_in` | 11,176 | 695 | 1,030 | 2 | 6,925 | 2,524 |
| `exports` | 6,183 | 5,809 | 338 | 0 | 0 | 36 |
| `instantiates` | 6,149 | 4,524 | 1,097 | 47 | 417 | 64 |
| `overrides` | 2,910 | 2,910 | 0 | 0 | 0 | 0 |
| `implements` | 1,901 | 698 | 191 | 214 | 478 | 320 |
| `extends` | 30 | 1 | 1 | 2 | 22 | 4 |
| `part_of` | 3 | 0 | 0 | 0 | 3 | 0 |
| `renders` | 0 | 0 | 0 | 0 | 0 | 0 |
| **TOTAL** | **327,756** | **131,773** | **110,143** | **30,850** | **45,091** | **9,899** |

* **327,756 edges** against 328,366: **−610, and all 610 were false** (−606 `uses` from RUST-D40,
  −5 `references` from RUST-D41, +1 `extends` from RUST-D44).
* **Edges with a CHECKED answer: 186,763 of 327,756 = 57.0%** (131,773 resolved + 45,091 extOK +
  9,899 bindOK), against 186,848 = 56.9%.
* `extFAIL 0`, `bindFAIL 0`, `causeFAIL 0`, `ext? 0`, `bind? 0` — unchanged, and no claim was
  refuted by the removals.
* The verdict still FAILS clause 1 (140,993 ambiguous/unresolved rows), for the reasons §6 prices:
  a method-call leaf names a member of a receiver no one-file analyzer can type, and the ambiguity
  class is a key-space property of the corpus, not a lane defect.

### 9.7.3 What the sweep CONFIRMED as already right

Each of these is a construct where an analyzer of this shape typically fabricates a row, and each
behaved as documented: `unsafe impl Send/Sync` publishes `implements`; `impl dyn Trait` keeps the
synthetic container; GATs (`type Item<'a>` + `impl … type Item<'a> = &'a u8`) publish `contains` on
both sides and no `references` on a lifetime; const generics keep `N` out of every name field
(`Arr<const N: usize>`, `impl<const N: usize> Arr<N>`); `impl Iterator<Item = u8> + Clone` publishes
`references` for the trait and its argument; `Box<dyn Fn(u8) -> u8>` references the trait object and
not the primitive; `#[path]` decorates AND mounts the module; `pub(in crate::api)` is not an export;
`#[link(name = "m")]` on an extern block is a counted `decorates:unnamed_declaration` refusal;
`<X as T2>::m(&x)` publishes `calls -> m`; `Cfg { ..Default::default() }` publishes `instantiates`
AND `calls -> default`; `let … else` and `match` guards add nothing.

Two more negatives that were TESTED rather than assumed, because a loose census said otherwise:

* **A SCOPED callee is already call-only.** A line-based join over the population found 953 `uses`
  rows that looked like the leaf of a scoped call callee; a sharp probe on the exact spellings
  (`crate::util::helper(x)`, `S::make()`, `Vec::<u8>::with_capacity(4)`) shows the emitter publishes
  **`calls` only** — the 953 were coincidences of (line, name) in files with several identifiers on a
  line, not rows. A unit-variant READ (`let e = E::A;`) does publish `uses -> A`, which is the
  deliberate Rust difference from cpp and is fixture-pinned; the two are distinguished by the call,
  not by the name.
* **Route attributes already carry the cross-language join key.** `#[get("/health")]` publishes
  `decorates -> get` AND `exports(health -> /health)`, which is what an inbound C#/JS consumer joins
  on; `#[no_mangle] pub extern "C" fn` publishes `exports (file) -> <name>` plus
  `decorates -> no_mangle`. Measured green by `validation/m14/verify-rust-csharp-edge-sources.mts`.

### 9.7.4 Evidence this pass leaves on disk

| artifact | what it proves |
| --- | --- |
| `validation/m14/measurements/rust-arm-2026-11-28-postfix.log` | the whole arm, verbatim: 2,532/2,532, 9 repos, TABLE 1, closure, `extFAIL 0`, `EXIT=1` (clause 1) |
| `validation/m14/measurements/rust-lane-mutants-2026-11-28-final.txt` | **16/16 mutants caught, 0 survivors** — five of them revert the five changes above |
| `validation/m14/fixtures/rust/turbofish-callee-is-a-call.{rs,expectation.json}` | RUST-D40 both ways: the turbofish site emits no `uses`, and the REAL `self.map` field read in the same file keeps its row |
| `validation/m14/fixtures/rust/statement-integrity-impl-extern.{rs,expectation.json}` | RUST-D41/D42/D43 with positive controls (a real impl still publishes `implements`, the call to the extern `strlen` still resolves) |
| `validation/m14/fixtures/rust/where-self-bound.{rs,expectation.json}` | RUST-D44 both ways: the trait's own predicate emits `extends`, a method's does not |
| `script/m14/spec/rust-completeness.json` | `RUST-D40`…`RUST-D44` — 57 entries |

## 9.8 The 2026-11-28 deep pass — the wall the lane had DECLARED unreachable

§9.7 closed statements that said the opposite of the source. This pass attacks the classes §9.6 and
§9.7 both wrote off as needing "a claim kind the arbiter does not have": the `calls` leaf (27,597
unresolved) and the `std`-rooted leaf (`std::fmt::Formatter` → `Formatter`). Both are closed here
**with the arbiter as it stands** — no new claim kind, no shared file touched — because the evidence
was already in the tree and the lane had been refusing to read it.

### 9.8.1 What was in the source all along

| id | construct | what the lane published | what the source says |
| --- | --- | --- | --- |
| **RUST-D45** | `fn run(p: &Parser) { p.parse() }`, `let h: Handle = ..; h.close()` | the bare member leaf (`parse`) — ambiguous or unresolved, though the exact `<Type>::<member>` key is declared in the SAME file | the receiver's type is WRITTEN one token right of its name: a parse-time fact, not an inference — the same kind `self`/`Self` already are |
| **RUST-D46** | `use tokio::sync::oneshot;` then `oneshot::Sender` | nothing — the `packageScope` branch read only the DIRECT root (`oneshot`, a local name) | the import says where the name comes from, and the manifest is the check (`tokio` is a declared dependency) |
| **RUST-D47** | `std::collections::HashMap`, `std::fmt::Formatter`, `std::sync::Arc`, and `use std::fmt;` + `fmt::Formatter` | no claim at all — "a leaf has no root, so the namespace check cannot reach it" | a crate may not be named `std`/`core`/`alloc` (reserved by the reference), so a path rooted at one names the LANGUAGE's own library — the compiler checks it, not this analyzer |
| **RUST-D48** | `std::env::var("X").unwrap()` | a claim built from the receiver EXPRESSION (the row's `qualified` contains `::`, so the whole expression was handed over as a "path") | `unwrap` is a trait method on a value whose type nobody here knows. A method call's receiver expression is not evidence about where the member's name comes from |

**RUST-D48 was found by the falsifier, not by reading.** `script/m14/rust-std-path-claim-verify.ts`
refused **2,075 claimed rows** it could not re-derive from the tree — every one a method call on an
expression rooted at a system or dependency path. The `packageScope` half of the same mistake had
been shipping for months and was invisible, because a dependency root always verifies: a false claim
that costs nothing is exactly the laundering hole the claim design exists to close.

### 9.8.2 The arm

`BB_CORPUS_ROOT=… bun script/m14/incoming-gate.ts rust rs 0`, committed verbatim as
`validation/m14/measurements/rust-arm-2026-11-28-final.log` (2,532/2,532 parsed, 9 repositories, 0
failures, `extFAIL 0`, `ext? 0`, `bind? 0`, `causeFAIL 0`).

| type | edges | resolved | amb(decl) | unresolved | extOK | bindOK |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| `calls` | 180,486 | 52,694 | 85,103 | **27,774** | 13,424 | 1,491 |
| `references` | 39,278 | 17,676 | 9,475 | **498** | 7,181 | 4,448 |
| `uses` | 27,717 | 20,219 | 6,053 | **489** | 0 | 956 |
| `contains` | 22,503 | 22,503 | 0 | **0** | 0 | 0 |
| `decorates` | 15,930 | 1,968 | 6,567 | **387** | 6,952 | 56 |
| `imports` | 13,495 | 2,071 | 297 | **1,141** | 9,986 | 0 |
| `mixes_in` | 11,176 | 695 | 1,030 | **2** | 6,925 | 2,524 |
| `exports` | 6,183 | 5,809 | 338 | **0** | 0 | 36 |
| `instantiates` | 6,149 | 4,524 | 1,097 | **6** | 458 | 64 |
| `overrides` | 2,910 | 2,910 | 0 | **0** | 0 | 0 |
| `implements` | 1,901 | 698 | 191 | **39** | 653 | 320 |
| `extends` | 30 | 1 | 1 | **1** | 23 | 4 |
| `part_of` | 3 | 0 | 0 | **0** | 3 | 0 |
| `renders` | 0 | 0 | 0 | **0** | 0 | 0 |
| **TOTAL** | **327,761** | **131,768** | **110,152** | **30,337** | **45,605** | **9,899** |

* **Unresolved 30,850 → 30,337**, and **45,091 → 45,604 extOK (+513)**: the two moved together
  because every row this pass moved went from "nothing" to "a claim the arbiter VERIFIES", with
  `extFAIL 0` and `ext? 0` throughout.
* **Edges with a CHECKED answer: 187,267 of 327,756 = 57.1%** (was 57.0%).
* Per type: `references` −381, `implements` −175, `imports` −92, `instantiates` −41, `extends` −1,
  and **`calls` +177 — a trade this lane makes on purpose and states plainly.** RUST-D45 re-spells a
  call as `<Type>::<member>` when the receiver's type is written; the gate's key space holds member
  names with an OWNER (`parse`, owner `Parser`), not the `::`-joined key, so 186 rows that were
  AMBIGUOUS on a bare member name (and 9 that a project-wide name count happened to resolve) now read
  UNRESOLVED. That is the doctrine `publishQualifiedCallTargets` already states — "a miss here is an
  honest NULL rather than a confident wrong answer", because the indexer measures the bare-name
  tie-break ~75% wrong. A count moved 177 rows the wrong way; the rows themselves stopped claiming a
  member they had no evidence for.
* The same sentence, in the other direction: `calls` extOK fell 13,601 → 13,424 because RUST-D48
  withdrew **2,610 false claims** (method calls on `std::…` / `crate::…` receiver EXPRESSIONS) and
  RUST-D47's path claims added the true ones back.
* `calls` is still the wall (27,774 = 92% of what remains), and the pricing is now exact: a method
  on a receiver whose type is WRITTEN resolves (D45); a method on an ARBITRARY EXPRESSION
  (`chain.map(..)`, `expr.unwrap()`) does not, and must not — fabricating that receiver type is the
  `arbitraryTwin` failure the indexer measures ~75% wrong.

### 9.8.3 The falsifier, and the controls that can fail

| instrument | what it refuses | result |
| --- | --- | --- |
| `script/m14/rust-std-path-claim-verify.ts` | a `rust-std-path` claim the TREE cannot re-derive, a claim that is not `strict-absent`, a claim beside a project claim, and (asserted before the walk) the decoys: a local module path (`mymod::Thing`) or a `crate::` path carrying the claim | **PASS over 2,532/2,532 files, 4,598 claimed rows re-derived, decoys silent** (`validation/m14/measurements/rust-std-path-claim-verify-2026-11-28.txt`); the same instrument FAILED on the pre-`D48` analyzer at 2,075 rows |
| `validation/m14/fixtures/rust/claim-census.mts` | C6 a `rust-std-path` claim whose stated root is not a system crate; C7 the local-module decoy carrying any claim; C1 a claim class that fires zero times | **PASS** — `importedName 8 · packageScope 11 · prelude-namespace 5 · std-path-namespace 4 · builtin-namespace 1` |
| `validation/m14/fixtures/rust/std-path-claim.expectation.json` | the claim on three system-rooted spellings AND its absence on the local-module decoy | **PASS** |
| `validation/m14/fixtures/rust/written-receiver-type.expectation.json` | the qualifier on a written receiver type, and its absence under shadowing and generics | **PASS** |
| `script/m14/rust-lane-mutants.ts` | three new reverts: qualifier dropped, std-path claim dropped, claim-by-spelling-shape (the decoy as a mutant) | **19/19 caught, 0 survivors** |

### 9.8.4 What is left

`calls` 27,774 · `imports` 1,141 · `references` 498 · `uses` 489 · `decorates` 387, and under 40
for every other type. Each is a receiver, an attribute name or a module path whose ORIGIN the source
does not spell, and the next honest move on any of them is not another emission rule but evidence the
lane does not hold: a project-wide member index for method leaves, and a macro-expansion pass for
attribute names.

## 6. Known residual — the honest list (2026-11-27)

**Numbers below are the FINAL-REVIEW arm's; §9.6 carries the late pass's and §9.7 the current one**
(`calls` 27,597, `references` 879, `uses` 489, `imports` 1,233, `decorates` 387, `mixes_in` 2). The
CLASSES are unchanged except where noted, and each is still a decision rather than an oversight.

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
8. **`imports` 1,233 unresolved in the late pass** (§9.6). Three of the classes this paragraph used
   to list are CLOSED: a `super::` path inside an inline `mod` is claimed through the module mount
   (RUST-D39), `#[target.'cfg(…)'.dependencies]`-only dependencies are read by BOTH readers
   (RUST-D35), and a workspace-inherited dependency (`anyhow.workspace = true`) is no longer
   invisible to either. What remains, measured over the last arm's dump: a `crate::` path from a
   BINARY target whose module lives in the library crate (`crate::command_prelude`, 39 rows — the
   edge does not say which crate root the file belongs to), a path into a workspace member whose
   module file does not exist (`cargo_util_terminal::report`, 37 rows — the crate declares
   `lib.rs`/`shell.rs`/`style.rs`), single-segment `std`, a crate the file's manifest does not
   declare, and the self-circular `super`/`self` one-segment case (RUST-D39's own refusal).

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
