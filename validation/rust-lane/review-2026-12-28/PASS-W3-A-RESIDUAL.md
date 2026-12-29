# Rust lane — Wave 3 Pass A: residual classification + receiver-evidence audit

Worktree: `/home/ishaq2321/mcp/backbencher-brain/.agents/worktrees/rust-wave3-2026-12-28`
(branch `rust-wave3-2026-12-28`, base `2bd3b8eeb`).
Read-only review: no source edits by this pass; probes under `.tmp-probes/w3a*.mts`.
Fresh arm: lead's `.tmp-probes-w3-gate.log` (2,532 files, 327,207 edges, 1,117 s).
Differential: `.tmp-probes/w3a-diff.log` — ripgrep 25 files MISSING=0/unexplained=0,
cargo 25 files MISSING=0/unexplained=0.

IDs: `RUST-W3-R-NN`.

---

## Summary

| ID | Sev | Area | Finding |
|---|---|---|---|
| RUST-W3-R-01 | P1 | receiver | Generic parameter field type re-spelled onto a same-named local struct (`Foo<T>{f:T}`, `self.f.m()` → `T::m`). **FIXED in-tree** (lead, during this pass) |
| RUST-W3-R-02 | P1 | receiver | Module-qualified field type re-spelled onto another module's same-leaf struct (`b: a::Bar` → `Bar::m` of `b::Bar`). **FIXED in-tree** |
| RUST-W3-R-03 | P1 | receiver | Duplicate struct names across modules collide in `receiverFieldTypes` (`x: a::Foo` → `Baz::m` from `b::Foo`). **FIXED in-tree** |
| RUST-W3-R-04 | P1 | metadata | `_receiverTypeCandidate` leaked onto rows when the file declared no members (`declaredMembers.size===0` returned before cleanup). **FIXED in-tree** |
| RUST-W3-R-05 | P2 | reads | Lifetime identifier (`'de`, `'l`) read as a value → spurious `uses`. **FIXED in-tree** |
| RUST-W3-R-06 | P1 | residual | Classification of every residual class with counts and a disposition (this document, §3) |
| RUST-W3-R-07 | P2 | declaration | Fresh arm residual is 138,501 but declared rulings account for 138,495 — **6 unruled**, clause 3 FAIL |
| RUST-W3-R-08 | P3 | claims | `mixes_in` bare derive arg (`Deserialize`) has no `packageScope` (probe) — small gain |
| RUST-W3-R-09 | P3 | claims | `implements` residual (`Display`, `FusedIterator`, `Context`, `RootContext`) are prelude-external names legitimately unclaimed |
| RUST-W3-R-10 | P3 | claims | `decorates` qualified path (`rustfmt::skip`) unclaimed; bare `serde`/`stable`/`arg` unclaimed without manifest evidence |
| RUST-W3-R-11 | P3 | claims | `imports` residual: `super::X`/`self::X` one-segment refused by design; `crate::` from bin target against lib.rs; workspace paths |
| RUST-W3-R-12 | P3 | symbols | Wave-2 fixes verified (where-bound traits, generic-type claims, scope prefixes, macro_export-in-module, unsafe extern, visibility `pub(in)`) |

---

## 1. Receiver-evidence audit (round-2 additions)

The round-2 additions are: closure-parameter written types in `collectLocalReceiverTypes`, the
same-file field chain `receiverExprType` (3730-3760) + `receiverFieldTypes` (populated at
4103-4135), and the proof-gated `metadata.receiverType` (only set in
`publishQualifiedCallTargets` when the file declares the `<Type>::<member>` key).

### 1.1 What works correctly (verified by probe)

| Case | Result |
|---|---|
| `let c = \|x: Foo\| x.m()` | `f->Foo::m` `recv=Foo` ✔ |
| `let c = \|x: &Foo\| x.m()` | `f->Foo::m` `recv=Foo` ✔ |
| `self.b.m()` with `Foo { b: Bar }` | `Bar::m` `recv=Bar` ✔ |
| `x.b.m()` with `x: Foo` | `Bar::m` `recv=Bar` ✔ |
| `x.b.z.m()` deep chain | `Baz::m` ✔ |
| closure shadowing outer local with different type | no re-spell (conflict → null) ✔ |
| same-block shadowing | no re-spell ✔ |
| `(x).m()` parenthesized | `Foo::m` ✔ |
| `self.f.m()` with `f: Bar` in `impl<T> Foo<T>` | `Bar::m` ✔ (generic `T` field is rejected) |
| `let x: T = t; x.m()` where `T` generic | no re-spell ✔ |
| `impl<T> Foo<T> { fn n(&self,x:T){ x.m() } }` | no re-spell ✔ |
| `where T: Tr` method call on `t: T` | no re-spell ✔ |

### 1.2 RUST-W3-R-01 — generic parameter field type

`pub struct Foo<T> { f: T }; impl<T> Foo<T> { fn n(&self) { self.f.m(); } }` plus a local
`pub struct T` with `m` resolved `n -> T::m recv=T` — a generic parameter is not a type
(RUST-D41's rule) and the field map was keyed by the leaf `T`.
Probe `.tmp-probes/w3a9.mts`. **Fixed in-tree** by the lead's `isGenericParamOfEnclosing` guard in
`receiverExprType` (3765-3770) and the field-map filter (4118-4140); re-probe now `n->m` (no
re-spell), while `Foo<T> { f: Bar }` still resolves `Bar::m`.

### 1.3 RUST-W3-R-02 — module-qualified field type leaf

`mod a { struct Bar }` + `mod b { struct Bar; impl Bar { fn m } }` + `struct Foo { b: a::Bar }`:
`self.b.m()` re-spelled to `Bar::m` (b::Bar's method). Cause: `writtenTypeLeafOf` reduces
`a::Bar` to leaf `Bar`, then the leaf-keyed `declaredMembers` test matches `Bar::m` somewhere in
the file. Probe `.tmp-probes/w3a6.mts`. **Fixed in-tree** by recording only a BARE nominal
`type_identifier` field type (the `bareNominal` / `!includes("::")` filter at 4127-4135); re-probe
`n->m` (no re-spell).

### 1.4 RUST-W3-R-03 — duplicate struct names across modules

`mod a { Foo { b: Bar } }` and `mod b { Foo { b: Baz } }` with `fn f(x: a::Foo) { x.b.m() }`
resolved `x.b` through the wrong module's `Foo` and produced `Baz::m` (b's struct). Cause:
`receiverFieldTypes` is a single leaf-keyed map. Probe `.tmp-probes/w3a6.mts`.
**Fixed in-tree** by `typeNameAmbiguous` (struct/enum/union names seen more than once in the file
are not recorded). After the fix `f->m` (no re-spell). Note: this is conservative (it also refuses
the legitimate `a::Foo` chain), which is the honest trade — a wrong re-spell is much worse than a
miss.

### 1.5 RUST-W3-R-04 — `_receiverTypeCandidate` metadata leak

`publishQualifiedCallTargets` returned at `declaredMembers.size === 0` before the candidate
cleanup pass, so files that declare no members left `metadata._receiverTypeCandidate` on every
receiver-bearing `calls` row. Probe `.tmp-probes/w3a7.mts`: `fn f(x: crate::ext::Bar) { x.m(); }`
→ `keys= qualified,_receiverTypeCandidate`; `.tmp-probes/w3a20.mts` counted 82 leaked edges over
110 ripgrep files (12 files) before the fix. The store's member-call refusal ignores this private
key (`member-call-name-only-refusal.ts:172` checks `receiverType` only), so the effect is a
leaked private marker, not a wrong classification — still a correctness defect in the published
metadata. **Fixed in-tree** (`dropCandidates` runs unconditionally, 3803-3846); re-probe shows
only `qualified,evidenceClass`.

### 1.6 RUST-W3-R-05 — lifetime identifiers read as values

`use serde::de; impl<'de> de::MapAccess<'de> for A {}` published `uses A::r#impl -> de`; a const
named `l` with `fn f<'l>() {}` published `uses f -> l`. The `scoped_identifier` and
`scoped_type_identifier` guards did not cover the `lifetime` node's inner identifier. Probe
`.tmp-probes/w3a17.mts`. **Fixed in-tree** by `if (p && p.type === "lifetime") return` in
`handleIdentifierRead`; re-probe emits nothing.

### 1.7 Remaining receiver-evidence gap (honest residual, not a defect)

The following stay unresolved by contract (no parse-time evidence of the receiver type):
`let x = Foo::new()`, `Foo::default()`, `Foo { .. }`, `for x in v`, `match`/`if let` pattern
bindings, field type via type alias, `Box<dyn Tr>` field (`self.t.m()`), tuple-index receiver
`self.0.m()`. These are the `arbitraryTwin` wall the lane deliberately leaves open
(`qualified`-only calls 25,762 unresolved — §3a). No honest widening beyond the current
written-type set exists without module-level type resolution.

---

## 2. Wave-2 carry-over verification (all pass)

| Wave-2 item | Probe result |
|---|---|
| RUST-E-02 where-bound trait references | `where T: MyTrait` → `references f -> MyTrait` with `whereBound+whereTraitBound`; `where I: Iterator<Item=u8>` → `Iterator`, `Item` |
| RUST-E-05 scope-prefix claims | `mod a { use std::fmt; mod b { fn f(x: fmt::Formatter) } }` → `references f -> Formatter` (claim present) |
| RUST-E-14 generic-type claims | `impl<'de> de::MapAccess<'de> for A` → `implements A -> MapAccess` with `packageScope serde` |
| RUST-E-03 macro_export in module | `mod m { #[macro_export] macro_rules! mm {} }` → `exports (file) -> mm` |
| RUST-E-04 unsafe extern | `unsafe extern "C" { pub fn foo(); pub static BAR }` → no exports |
| RUST-E-08 visibility `pub(in)` | `pub(in crate::m)` → `private` (helper `visibilitySpelling`) |
| fixtures | `bun run script/m14/run-fixtures.ts --lang rust` → `{"rust":{"pass":45,"fail":0}}` |

---

## 3. Residual classification (fresh arm, `.tmp-probes-w3-gate.log`)

Total residual: 109,197 ambiguous + 29,304 unresolved = **138,501** of 327,207 edges.

### (a) Method calls on unknown receiver types — **correctly unresolved (i)**

The largest class. Marker set `calls qualified` alone: **resolved 34,424 / amb 66,565 /
unresolved 25,762**. The 25,762 unresolved are bare leaf sums of member calls whose receiver type
the file does not write (D45 + round-2 cover the written-type set; everything else is the
`arbitraryTwin` wall). The 66,565 ambiguous are the same rows where the leaf collides with
project-wide declarations (e.g. `clone` in `calls` unres sample). No fix; no claim exists for a
member leaf.

Sub-counts: `calls` `packageScope+qualified` 0 unresolved (1,713 bindOK), `importedName+qualified`
0 unresolved (451 bindOK), `languageNamespace` (macro) 0 unresolved (6,332 bindOK), so every
claimable call class is claimed. 10,168 calls over a 60-file ripgrep sample: 5,037
receiver-bearing-no-claim (this class), 2,719 languageNamespace, 1,119 bare-no-claim, 598
importedName, 528 receiverType-set, 167 packageScope.

### (b) std / prelude leaf handles — mostly stable (i), a small fixable piece (ii)

`references` marker sets: `relationshipType` only 9,018 resolved/1,381 amb/474 unresolved;
`languageNamespace` 332/2,617/0 (5,043 extOK); `packageScope` 572/1,264/1 (1,564 extOK);
`importedName` 7,333/4,038/0 (4,336 bindOK). The unresolved `references` (482 in TABLE 1) are
foreign/qualified leaves (`Value`, `TokenStream`, `FeatureName`, `PackageName`) whose crate path
is not a dep or whose import isn't in scope. The `std::`-rooted leaf handle is already claimed
(RUST-D46/D47). Not a defect.

`implements` unresolved (11): `Display`, `FusedIterator`, `Context`, `RootContext` — `Display` is
NOT in `std::prelude` (it requires `use std::fmt::Display`), `FusedIterator` is
`std::iter::FusedIterator`; without the file's `use` there is no evidence. (i). `extends`
unresolved 0 after the wave-2 where-bound fix (was 4).

### (c) bare-name ambiguity (key space) — **correctly ambiguous (i)**

`amb(decl)` 109,197 comes from bare targets declared 2+ times project-wide. The store resolves
per project only when count == 1; that is a key-space property the analyzer cannot fix.

### (d) imports — **mostly (i), one small claimable class**

Marker sets: `imports fileLevel+...` 880 unresolved + 228 non-file; `rm` classes from
the 400-file scan:
- `super::X`/`self::X` one-segment (110 + 42) — refused by design (a path with one segment names
  an item of this/that file; a claim would confirm itself, RUST-D39).
- `crate::...` 87 — crate-root ambiguity (`lib.rs` + `main.rs` present ⇒ `crateRootFileCandidates`
  returns null) or bin-target vs lib-crate mismatch (RUST-E-10 fixed `src/bin/<name>/` to use the
  binary's own root; the remaining are the lib/binary dual-root refusal).
- other paths 53, bare modules (`Edition`, `error`, `value`, …) — these are `use Edition::*;`
  inside fn body: module is `Edition` (an enum), not a module; no file claim exists. (i)
- `self::ConfigValue` in `cargo/src/context/mod.rs` — `ConfigValue` is a type in the parent module
  held by `mod value`, not a file at `context/ConfigValue.rs`; (i).

### (e) decorates — **mostly (i), one claimable class (iii)**

Marker sets: `rustSpecific` only 458/5,042/315; `languageNamespace` 1,814/1,077/0 (2,599 extOK);
`isQualifiedPath` 0/0/43 unresolved (`rustfmt::skip`-class); `importedName` 4/43/0.
- `rustfmt::skip` = a qualified attribute path whose root `rustfmt` is not a manifest dependency
  and has no `use` binding — no honest claim. (i)
- `test`/`cfg`/`doc` ambiguous (bare names with 2+ declarations) — key space. (i)
- qualified attribute whose root IS a declared dep (`tracing::instrument`) → `packageScope`
  verified (probe).
No change recommended.

### (f) mixes_in — **one small fixable class (ii)**

Marker sets: `languageNamespace` 356/903/0 (6,780 extOK); `packageScope` 53/95/0 (120 extOK);
`importedName+isMixin` 96/25/0 (2,517 bindOK); bare no-claim `isMixin+rustSpecific` 183/0/1.
The 1 unresolved is a bare derive arg (`Deserialize`) whose crate isn't in the file's `use`.
A `packageScope` claim for a bare derive arg could be emitted with `allowBarePackageScope: true`
(the same flag the attribute emitter uses at 3380-3386), e.g. `#[derive(Deserialize)]` with
`serde` in the manifest. **Expected gain: ≤ a few dozen rows** (the sample has 1 unresolved; the
`languageNamespace` and most derive rows already carry claims), and it risks claiming a
same-named derive-macro crate that is not a dep. **Disposition: optional (ii), low value.**

### (g) implements / extends foreign trait leaves — **correctly unresolved (i)**

`implements (no marker)` 174/10/11; `extends importedName` 0/1/0. The unresolved leaves have no
declaration in the project and no dependency/import evidence. (i)

### (h) uses — **correctly unresolved (i)**

Marker sets `accessedFrom+relationshipType` 7,172/4,614/413 (field reads, `self.counter`);
`importedName` 3,756/222/0; macro-argument reads 0. 786 otherUnresolved per declaration. The 413
unresolved are field reads whose owning type the file may not declare. (i)

---

## 4. RUST-W3-R-07 — declaration vs fresh arm: 6 unruled edges

The fresh arm residual is **138,501** (109,197 amb + 29,304 unres). The declaration's
`causeRulings` sum is **138,495** by its own closure (per-type ruling counts match the fresh
`amb+unresolved` exactly: calls 112,084, references 10,203, decorates 6,520, mixes_in 1,024, …).
Clause 3 therefore reads `6 are UNRULED` and FAILs. This is a bookkeeping/refresh mismatch, not
an analyzer defect: the declaration needs a fresh ruling count taken from the same arm (rerun
`rust-declaration.ts` against this log, or add the 6-edge delta to one type's ruling).
The declaration's per-type `otherUnresolved` also folds `bindOK` into it
(`calls` 26,899+1,543 = 28,442 ✓), which is consistent with the gate's own closure.

## 5. Symbols re-check (wave-2 items)

- enum-variant fields / tuple fields: probe `rx18` — present (`property:0` etc., contains chain).
- doc comments: `/// A doc` and `/** block */` attach; `//! inner` does not attach to the next
  item. Correct.
- visibility: `pub(in crate::m)`/`pub(in super::m)` → `private`; `pub(crate)` → crate;
  `pub(super)` → super. Correct after the wave-2 helper.
- `where` bounds: now publish trait references (`whereBound+whereTraitBound`), and the subject is
  still published with `whereBound`. `where T: Clone` with `T` a generic param is refused. Correct.

## Probe index

| File | Covers |
|---|---|
| `.tmp-probes/w3a1.mts` | receiver shapes (closure, field chain, shadowing) |
| `.tmp-probes/w3a2.mts` | module-scoped same-name structs |
| `.tmp-probes/w3a6.mts` | module-qualified field type, duplicate struct names |
| `.tmp-probes/w3a7.mts` | `_receiverTypeCandidate` leak |
| `.tmp-probes/w3a9.mts` | generic-param field type FP |
| `.tmp-probes/w3a10.mts` | std/prelude claims for implements/mixes_in |
| `.tmp-probes/w3a12.mts` | wave-2 fixes (macro_export, unsafe extern, scope claim, generic claim) |
| `.tmp-probes/w3a17.mts` | lifetime identifier uses leak |
| `.tmp-probes/w3a20.mts` | marker leak count (82/110 ripgrep files) |
| `.tmp-probes/w3a24.mts` | generic-param receivers inside impl/where |
| `.tmp-probes/w3a-residual.mts` | 60-file ripgrep call-class census |
| `.tmp-probes/w3a-imports.mts` | 400-file import residual classes |
