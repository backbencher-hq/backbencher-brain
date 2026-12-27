# Rust lane — Pass D (deep): unresolved/ambiguous, symbol gaps, performance

Worktree: `/home/ishaq2321/mcp/backbencher-brain/.agents/worktrees/rust` (branch `rust`, HEAD `b03107d01`).
Read-only review: no source changes; probe scripts are under `.tmp-probes/rx*.mts`.
Key ids: `RUST-E-NN` (E = this pass; `RUST-D-NN` in `PASS-D.md` is the earlier oracle/fixture pass).

Evidence baseline: `.tmp-probes/gate-whole4.log` (2,532 files, 326,101 edges — the arm the current
`incoming-declaration.json` was derived from). Corpus root used by the probes:
`/home/ishaq2321/bb_tests/repositories`.

---

## Summary

| ID | Sev | Area | One-line |
|---|---|---|---|
| RUST-E-01 | P1 | performance / policy | Three `/\s+/g` regex literals were re-introduced by the 2026-12-26 wave; the "0 regex" invariant and `docs/analyzers/rust.md:231-246` are false at HEAD |
| RUST-E-02 | P1 | references / symbols | `where T: Trait` publishes NO `references -> Trait`; the pass emits only the predicate SUBJECT. Trait dependencies declared in where clauses are absent from the graph |
| RUST-E-03 | P1 | exports | `#[macro_export]` inside an inline module publishes no export (RUST-A-01 fixed only file-scope macros) |
| RUST-E-04 | P2 | exports / symbols | `unsafe extern "C" { pub fn/static }` is a top-level `block` (parser has no `unsafe` keyword) so D43's `foreign_mod_item` refusal misses it and the linker-provided items are published as this file's exports |
| RUST-E-05 | P2 | claims | `resolutionClaimFor` reads the `use` binding at the innermost `scopeKeyOf(node)` only; a `use` in an outer inline module is invisible to a nested module/block, losing `importedName`/`packageScope` claims (and producing no system-namespace claim) |
| RUST-E-06 | P2 | performance | All 11 tree passes re-walk the whole tree (no single-pass); plus repeated parent climbs (`enclosingImplType`, `enclosingMods`, `useBoundInScope`) per identifier. Measured 129 ms/file analyzer vs 6.9 ms parse (~55×; 5.5 min over 2,532 files) |
| RUST-E-07 | P2 | symbols | `#[macro_export] macro_rules!` in an inline module is not exported anywhere, including its own module scope (same root as E-03; the module symbol also gets no ref from the macro) |
| RUST-E-08 | P2 | symbols / perf | `pub(in crate::m)` / `pub(in super::m)` report visibility `crate`/`super` (should be private: the `in` path is not externally importable); three copies of the visibility mapping, and the two tuple-field copies use `/\s+/` regex |
| RUST-E-09 | P2 | claims | `readManifest` empty-string result and `findManifest` loops are not memoized for the no-manifest case — a file under a project with no `Cargo.toml` pays isFile/stat per ancestor per claim (not measured as dominant; low priority) |
| RUST-E-10 | P3 | claims | `crate::` paths from `src/bin/*` are claimed against the nearest ancestor `lib.rs` (`rustCrateSourceRoot`), i.e. against the library crate, when the binary target's `crate::` is the binary's own crate |
| RUST-E-11 | P3 | docs / declaration | `validation/m14/instruments/rust/incoming-declaration.json` `uses` count says 23,088 and the log measures 23,088, but the prose in `RUST-LEDGER.md` §whole-population (line 66) says 28,043 — the clause-6 message in the gate log cites 28,043; the ledger's "uses 28,043 (+326)" is stale against its own arm |
| RUST-E-12 | P3 | receiver evidence | RUST-D45 covers written-type parameters/`let` bindings only; `let x = Foo::new()`/`Foo::default()`/`Foo { }`/for-loops/closure params are all unresolved leaves (`x.m()` → `m` with no `receiverType`). No honest no-guess widening exists for initializer types beyond D45's written-type rule (see §1) |
| RUST-E-13 | P3 | performance | `collectLocalReceiverTypes` and `collectFunctionBindings` each build a full `function_item` list by a whole-tree walk, then walk each function body again (2× body traversal per pass, 4× total) |
| RUST-E-14 | P2 | claims | `writtenTypePathOf` does not descend through a `generic_type` wrapper, so `impl<'de> de::MapAccess<'de> for A` (`generic_type` → inner `scoped_type_identifier` `de::MapAccess`) publishes `implements -> MapAccess` with NO claim, although `use serde::de;` holds the evidence |

---

## 1. Method-call receiver evidence — what RUST-D45 covers and what it misses

Probe `.tmp-probes/rx1.mts` over one file, all shapes return what D45's rules say:

| Shape | Result (calls target / `metadata.receiverType`) |
|---|---|
| `fn f(x: Foo) { x.m() }` / `let y: &Foo = x; y.m()` | `Foo::m` / `Foo` ✔ |
| `let x: Foo = ...` | `Foo::m` / `Foo` ✔ (genuine written type) |
| `let x = Foo::new(); x.m()` | `m` / **no receiverType** (map value `null` for the untyped binding; the call survives with the RECEIVER leaf) |
| `let x = Foo::default(); x.m()` | `m` / none |
| `let x = Foo { a: 1 }; x.m()` | `m` / none |
| `for x in v { x.m() }` | `m` / none |
| `let c = |x: Foo| x.m();` | `m` / none |
| `self.bar.m()` (field type declared in file) | `m` / none |
| `x.bar.m()` (x: Foo typed, Foo.bar: Bar) | `m` / none |
| `fn f(x: Foo) { x.m::<u8>() }` (turbofish) | `m` / none |
| `let (a, b): (Foo, Foo) = v; a.m()` | `m` / none (tuple-pattern bindings are `annotate(id, null)`) |

So D45's coverage is exactly: **typed function parameters** (`identifier` pattern + `parameter.type`)
and **explicitly type-annotated `let` bindings** (`let_declaration` + `type` field). That is the
"source writes the type" evidence the header (`real-rust-analyzer.ts:5079-5103`) promises, and the
header's claims about refusing untyped bindings are consistent with the code.

### 1.1 What is missing that the one-file analyzer can honestly use

The source DOES write a type in three places D45 does not consult:

1. **Closure parameters with written type** — grammar: `closure_parameters` → `parameter { pattern,
   type }` (verified with `getParser("rust")`, `.tmp-probes/rx40.mts`). `collectLocalReceiverTypes`
   walks closures at `real-rust-analyzer.ts:5157-5165` but annotates **every closure param as
   `null`**: `annotate(id, null)`. The `type` field is right there (`p.childForFieldName("type")`),
   untouched by shadowing analysis beyond the existing conflict rule. Honest widening: pass the
   written type through `writtenTypeLeafOf` for a closure `parameter` with a `type` field. Note the
   pass's own comment says `closure_expression: cp = m.childForFieldName("parameters")`; the field is
   `parameters` in this grammar (verified), so the read works — only the type is discarded.
2. **`self.field.m()` / `x.field.m()`** — the field's declared type is written in the SAME file's
   `field_declaration` (`Bar` in `pub struct Foo { bar: Bar }`). A one-file analyzer can map
   `impl`/struct type → field → field type, then for a `field_expression` receiver `receiver.field`
   whose base is `self` (in an `impl` of a file-declared type) or a written-type local, resolve the
   member. This is a *deeper* lookup than D45 but still pure written-type evidence: every step is an
   annotation in the file's own source. It would cover the `self.repository.add` class that the
   lane currently leaves in the "method-receiver wall" (~27k unresolved calls).
3. **`let x = Foo { .. }`** — the initializer is a struct_literal whose type node is in the same
   file (`struct_expression` → `name` field `type_identifier Foo`). This is an initializer, not an
   annotation; the D45 header deliberately refuses initializer/return inference and the lane's
   `arbitraryTwin` ruling says method calls through unknown receivers stay unresolved. Widening to
   struct-literal initializers would be a policy change, not a gap. **Recommendation: not widened**
   (it would need its own falsifier; the D45 comment at 5085-5087 is explicit that initializers are
   refused).

The honest, no-guess widening available today is therefore (1) closure parameter written types and
(2) the same-file field type chain (both are written types; both are parse-time facts).

### 1.2 `publishQualifiedCallTargets` and the re-spelling

- `publishQualifiedCallTargets` (`real-rust-analyzer.ts:3654-3684`) only re-spells when
  `declaredMembers` (every `metadata.fqn` in the file) contains the exact `<Type>::<member>` key;
  otherwise the call keeps its bare leaf. So a wrong receiver guess can only fail to match, never
  mis-spell an edge. That is sound.
- `resolutionClaimFor` (`real-rust-analyzer.ts:4884-5023`) sets `receiverType` via
  `metadata.receiverType` at 6115-6124 (`self`/`Self` types and written local types) and at 6191-6204
  (candidate keys). A call whose receiver type is local but NOT declared in the file (probe
  `.tmp-probes/rx12.mts`: `fn f(x: crate::ext::Bar) { x.m() }`) gets `receiverType: "Bar"` on a row
  whose target is still the bare leaf `m`, and the store's member-call refusal (`member-call-name-only-refusal.ts:172`)
  treats *any* non-empty `receiverType` as proven — so a written-type receiver that is not declared
  in-file bypasses the name-only downgrade even though no declaration was bound. That is intended
  by RUST-B-04's "proven receiver type" wording, but it is worth stating: `receiverType` is an
  analyzer assertion of the *written* type, not proof of a binding. Severity is low because the
  store still cannot bind a target with no declaration, but the refusal's `skippedProven` count is
  inflated by these rows.

## 2. Unresolved imports / claims

### 2.1 `resolutionClaimFor` branches (line refs: 4908-4923, 4958-5006, 5007-5021)

The three branches are `importedName` (the file's own `use`), `packageScope` (path root is a
declared dependency, system-crate arm first), and `languageNamespace` (closed sets / system roots).

**Defect: the `use`-binding lookup uses only the node's own module scope, not the enclosing
prefixes.** `resolutionClaimFor:4967-4968` reads
`ctx.useBindings.get(this.scopeKeyOf(node))` where `scopeKeyOf` returns only the enclosing inline
modules joined. RUST-A-06 fixed `useBoundInScope` (which walks longest→shortest prefixes) but did
not apply the same rule to `resolutionClaimFor`. Probe `.tmp-probes/rx21.mts`:

```
mod a { use std::fmt; mod b { pub fn f(x: fmt::Formatter) {} } }
→ references f -> Formatter | imp= undefined | ns= undefined | pkg= undefined
```

versus the same code one level up (`mod a { use std::fmt; pub fn f(x: fmt::Formatter) }`), which gets
`ns=["Formatter","std","core","alloc"]`. A `use serde_json as sj;` at file scope + `mod a { ... sj::Value ... }`
also loses the `packageScope`. Fix: replace the single `ctx.useBindings.get(scopeKeyOf(node))` with
the same longest→shortest enclosing-prefix loop `useBoundInScope`/`resolutionClaimFor`'s imported
branch already does (lines 4914-4919).

**`use crate::foo::Bar` / `use super::` claim gaps** — the file-claim arithmetic is in
`rustModuleFileCandidates` (254-345) and `rustImportRows` (2742+). The gate log's unresolved import
worklist (`.tmp-probes/gate-whole4.log:196-200`) lists `unres` `grace_generated_openapi_probe::models`,
`serde_json`, `super::GraceClient`, `self::cfg`. Probes:

- `crate::EventIter` in `cargo/crates/mdman/src/format/man.rs` — the crate root has **both**
  `lib.rs` and `main.rs`, so `crateRootFileCandidates` returns `null` (line 498) and the import
  gets no claim. This is the deliberate "both roots = refuse" rule (comment 288-291); it is
  correct for `crate::` (the edge doesn't state which crate), so not a defect.
- `cargo/src/bin/cargo/cli.rs` `use crate::command_prelude::*` — `src/bin/cargo/` has
  `main.rs` so `rustCrateSourceRoot` returns `src/bin/cargo`, and the candidate
  `src/bin/cargo/command_prelude.rs` does not exist; the real module path via
  `lib.rs`→`util::command_prelude` is not reachable from the path arithmetic. `use crate::util` in
  the binary also fails because the binary crate root (`src/bin/cargo`) has no `util`
  directory. These are genuinely unclaimable from the file; the gate's `crate::` import
  unresolved class remains the binary-target vs library-crate mismatch the ledger already records.
- `super::` inside inline `mod tests` — `rustModuleFileCandidates:318-322` computes the parent
  directory of an inline module; probes confirmed `use super::PackageIdSpec` inside `mod tests`
  returns null because `eff.length < 2` (a one-segment path naming an item of the parent file is
  refused by design). That is the documented RUST-D39 refusal (comment 305-309), consistent.
- `use crate::GlobalContext` (cargo) gets the file claim to `lib.rs` via the `startsUpperAscii`
  item-leaf branch (`eff.length===2 && startsUpperAscii(eff[1])`), `file= cargo/src/lib.rs` in the
  probe. Good.

### 2.2 `packageScope`/manifest

`manifestFactsOf` caches per directory; `rustCargoDependencyNames` walks ancestors and returns the
first `Cargo.toml`'s dependencies. The Grace probe (`Grace/sdk/proof/generated-client-wire/rust_wire_proof.rs`)
has no `Cargo.toml` above it (no manifest in the probe's ancestor chain), so `serde_json` gets no
`packageScope` — correct behaviour given no governing manifest (the file lives under Grace with no
manifest of its own). Not a defect.

## 3. Unresolved references / decorates / implements / extends

From the worklist in `.tmp-probes/gate-whole4.log`:

- `decorates` unres: `rustfmt::skip`, `stable`, `serde`, `arg`. `rustfmt::skip` is an attribute path
  whose `packageScope`/import evidence isn't held (no manifest dep, not a builtin) — genuinely
  unclaimable except through a closed attribute list; `stable`/`arg` are proc-macro attribute names.
  No claim class exists for these; leave as-is or add a documented closed list (not recommended
  without measurement).
- `implements` unres: `Deserialize`, `MapAccess`, `SeqAccess`, `FusedIterator`. A bare
  `Deserialize` with `use serde::Deserialize` gets `importedName`; a `<T>`-bearing path like
  `impl<'de> de::MapAccess<'de> for A` gets **no** claim (RUST-E-14). Root cause verified with
  probe `rx44`: the impl's `trait` field is a `generic_type` node (`de::MapAccess<'de>`) wrapping
  the `scoped_type_identifier`, and `writtenTypePathOf` (4820-4848) only tests the node itself for
  `scoped_type_identifier`/`scoped_identifier`/`qualified_type` and otherwise climbs `.parent` —
  it never descends into `generic_type`'s `type` field, so it returns null and the path evidence is
  lost. Concrete fix: in `writtenTypePathOf`, when the node (or a climbed parent) is a
  `generic_type`, descend to `childForFieldName("type")` before the `scoped_*` test. The `rx36`
  probe `MapAccess path` metadata was `{"evidenceClass":"structural"}`, i.e. no claim at all, and
  `rx44` confirms the `generic_type` child is the trait node.
- `extends` unres: `Future` — with `use std::future::Future`, probe shows `importedName` works
  (`extends A -> Future imp= {"specifier":"std::future","name":"Future"}`). So remaining `Future`
  unres rows are files without the `use` (prelude-relative paths) or through `cargo::util::...`.
- `expands`/`uses` unres shown are the method-receiver wall / macro-arg class already documented.

## 4. Symbols

- **`where T: Trait` has no `references -> Trait`** (E-02) — probe `.tmp-probes/rx27.mts`:
  `pub trait MyTrait {} pub fn f<T>(t: T) where T: MyTrait {}` → only exports, no reference to
  `MyTrait`. The where branch (`real-rust-analyzer.ts:1748-1785`) iterates `boundNames(left)` (the
  subject) only; the trait-bound side (`c.namedChild(1)` / `bounds`) is never read for `references`.
  The `whereBound` capability *exists* — it publishes the subject's name — but a where-clause
  bound's trait/type arguments are dependencies the file writes and the lane omits them (except
  RUST-D44's `where Self: Bound` → `extends`). This is a **reference gap** affecting every
  `where T: Trait`/`where I: Iterator<Item=U>` site; the grammar node is `where_predicate` with
  `trait_bounds` right-hand side (same shape as `trait Foo: Bar` bounds handling at 3980-4015, which
  could be mirrored).
- **`#[macro_export]` inside a module has no export** (E-03) — `handleMacro`
  (`real-rust-analyzer.ts:6599-6610`) pushes `ctx.exports` regardless of parent, but
  `emitRustModuleSurface:2721-2723` calls `publishExport(RUST_FILE_SOURCE, e.name, ...)` and
  `publishExport:2327-2333` rejects it: `!importableUnits.has(name)` because the macro's symbol
  has `ownerName = "m"` (`macro:x@m` in probe `rx23`), so it is not in `importableUnits` (built at
  2315 as `!s.ownerName`). `#[macro_export]` is by definition crate-root-visible; the module is
  the right owner for the symbol but the export must still be published (possibly with a module
  path or as `(file)`). Probe `rx23` `macro_export mod` → `SYMS module:m, macro:mm`, `RELS: (none)`.
- **`unsafe extern "C" { pub fn … }` publishes exports** — see E-04. The grammar (wasm) has no
  `unsafe` keyword for `foreign_mod_item`; `unsafe extern "C" {` parses as ERROR + a block
  (probe `rx16`): `ERROR "unsafe extern \"C\""` then `expression_statement → block →
  function_signature_item`. So `hasAncestor(node, "foreign_mod_item")` is false for the items
  inside, and `isUnrestrictedPublic` is true → `exports (file) -> foo`. Two real corpus files
  (`cargo/src/util/cpu.rs`, `cargo/crates/cargo-util/src/process_builder.rs`) carry
  `unsafe extern`. The D43 fix's "Measured 0 sites" is wrong at HEAD because these parse errors
  make the items top-level. (Also a **parse-error** class: the file gets `parseErrors: 2` and the
  function/static are exported.)
  Fix: after `hasAncestor(..., "foreign_mod_item")`, also refuse when the nearest enclosing
  `expression_statement`/`block` is preceded by an ERROR that contains `extern_modifier` (or, more
  robustly, treat a `block` whose first sibling is an ERROR with an `extern_modifier` child as an
  extern block for the export gate); the cleaner path is the pairing reader.
- **`pub(in crate::m)`** — `visibilityOf` (3460-3480, and copies at 1521, 3926) maps only `pub`,
  `pub(crate)`, `pub(super)`; `pub(in crate::m)` falls to `private`? Probe `rx20`: `c` → `crate`,
  `d` → `super` — because the code tests `t.includes("crate")` on the whole `pub(in crate::m)`
  text. `pub(in super::m)` similarly `super`. These are not externally importable (the path
  restriction), so `crate`/`super` may be acceptable if the vocabulary has no `in`; but the
  visibility is a *restricted* visibility, and the code's comment says "anything else (e.g.
  `pub(in path)`) → private" (3466-3468) while the runtime returns `crate`. That is a real
  inconsistency: `pub(in crate::m)` should not be `crate` (crate-wide) — it is module-scoped. Low
  severity because the vocabulary can't express it; document or return private.
- Constructs checked and correct: closures without symbols ✔ per contract; trait associated types/
  consts ✔; impl assoc types/consts ✔; nested fn ✔ (`function:inner@outer`); impl in fn body ✔;
  `const` generic `struct Buf<const N: usize>` ✔ (symbol/members OK); `macro_rules!` in mod ✔ (except
  export E-03); `use` inside fn publishes `imports:f->std::fmt` ✔; `static mut` ✔; type alias ✔;
  `impl Iterator<Item=u8>` param publishes `references f->Iterator, f->Item` ✔; crate-level inner
  attr refused ✔; `where` on fn with method signature ✔; tuple struct fields ✔ (0,1); enum variant
  fields ✔; attribute on field ✔ (`decorates a->serde`); const fn in impl ✔; union ✔; async fn ✔;
  closure call ✔; label loop no symbols ✔; `use std::io::{self, Read as R, Write}` ✔ single
  import; pub use re-export ✔ (`exports X`, `imports crate::m`); lifetime bounds ✔; dyn trait ✔;
  fn pointer type no reference (the type has no leaf) — matches boundary; raw ident `r#fn` ✔.

## 5. Performance

Measured on this box (probe `rx41`): 30 files under `cargo/src` average **6.3 ms parse** vs
**129 ms analyze** — analyzer ≈ 20× parser, ~55× the total; 2,532 files ≈ 5.5 min for the file
pass alone. The gate run (`.tmp-probes/gate-whole4.log`) took ~171+s/2000 for parse+analyze+
store, so the analyzer is the cost centre.

Structure (no O(n²) found in the main walk — the stack walk is O(nodes), however):

- **Whole-tree re-walks**: `collectUseBindings` (walk 1), `collectValueOwners` (2),
  `collectFunctionBindings` (3), `collectLocalReceiverTypes` (4), `extractRustDeclaredTypeRefs` (5),
  `emitRustModuleSurface` (6), `emitRustTraitOverrides` (7), `classifyEvidenceTier` (8),
  `tupleShapeScopes` closure (9), `handleMacro` export walks and `rustDocStringOf` (per-node
  sibling scans, bounded), `publishQualifiedCallTargets` (linear over rels+symbols).
  That is **~9 full-tree passes plus the main walk**, all O(nodes) with a constant ≈ 10; the docs'
  "fixed constant" claim (docs/analyzers/rust.md:257-264) is inflated by 4–5× in practice. At 129
  ms/136 KB file, each pass materializes node wrappers.
- **Repeated parent climbs**: for **every `identifier`** node, `handleIdentifierRead` calls
  `hasAncestor` 3–4 times, `enclosingMods` (parent climb), `useBoundInScope` (another climb), and
  `localReceiverTypeOf`/`selfReceiverImplType` (climb to `function_item`/`impl_item`) — `rx41`
  shows this is the dominant cost relative to a 6 ms parse. `enclosingImplType` (`3528-3537`) climbs
  to `impl_item` on every call; `collection` calls it inside `localReceiverTypeOf` too.
- **String splits per node**: `isTwoSegmentIdentPath` walks characters on every call target; fine.
  `writtenTypeLeafOf` splits `::` per binding — fine.
- **`collectLocalReceiverTypes` and `collectFunctionBindings`** each build the `function_item` list
  with one whole-tree walk, then walk **each function body** again (body stack) — 2 passes each.
  Could be one walk returning both lists.
- **`rustImportRows`** is called twice per `use_declaration` (once in `collectUseBindings`, once in
  `emitRustModuleSurface`) — recomputed rows, cheap but duplicated.
- **Regex policy** (E-01): three regex literals at 1521, 3475, 3926 (`/\s+/g`), introduced by
  commits `c5ec5cf0c` (visibility surface) and `101874b1e` (tuple fields). The doc's "0 regex
  literals at HEAD" and census `validation/m12/results/regex-census.json` (stale, 2026-12-16,
  generated before these commits, total 4 across 50 analyzers) are now false. The `/\s+/g` is a
  simple whitespace strip that can be written with a code-point loop (`isSpace` helper like
  `startsWithUpperAscii`) or `String(...).split(/\s/).join("")` is still regex; use a manual
  `charCodeAt` loop.

## 6. Cross-cutting: gate clause 1/3 residual

From the arm: `calls` 180,486 edges / 26,928 unresolved / 87,178 ambiguous; `imports` 1,142
unresolved; `references` 481; `decorates` 358; `implements` 39; `extends` 1. The unresolved class
is dominated by the method-receiver wall (documented). The `calls` unresolved split is in the
marker set table: `qualified` 24,440 unresolved (methods + receiver), `qualified+receiverType`
2,225 unresolved (receiver typed but **not** declared/matched in file), `importedName+qualified`
0 unresolved. The `receiverType` 2,225 unresolved rows are the "typed receiver, member not declared
in file" class — honest.

## Probe index

| File | Covers |
|---|---|
| `.tmp-probes/rx1.mts` | D45 receiver shapes (table §1) |
| `.tmp-probes/rx2.mts` | real corpus imports/claims (cargo-util-schemas, Grace wire proof) |
| `.tmp-probes/rx3.mts` | scan 362 cargo files for unclaimed imports (95 classes) |
| `.tmp-probes/rx4.mts` | symbol coverage over 30 edge constructs |
| `.tmp-probes/rx5.mts` | where-bound / generic-bound references |
| `.tmp-probes/rx8.mts`, `rx11.mts`, `rx13.mts` | `crate::`/`super::` file-claim arithmetic |
| `.tmp-probes/rx16.mts` | `unsafe extern` parse shape (ERROR + block) |
| `.tmp-probes/rx19.mts`, `rx21.mts` | `use` scope-prefix claim gap (E-05) |
| `.tmp-probes/rx20.mts` | `pub(in …)` visibility mapping |
| `.tmp-probes/rx23.mts` | `#[macro_export]` in module (E-03) |
| `.tmp-probes/rx27.mts` | `where T: MyTrait` no reference (E-02) |
| `.tmp-probes/rx30.mts` | derive/attr claims (packageScope works via manifest) |
| `.tmp-probes/rx34.mts`, `rx35.mts`, `rx40.mts` | receiver gaps + closure grammar |
| `.tmp-probes/rx36.mts` | implements/extends claims incl. `de::MapAccess` |
| `.tmp-probes/rx41.mts` | timing (6.3 ms parse / 129 ms analyze) |
