# Rust lane — Wave 6 Pass A: receiver-evidence expansion + module-const reads + wave-5 regression audit

Worktree: `/home/ishaq2321/mcp/backbencher-brain/.agents/worktrees/rust-wave6-2027-01-01`
(2027-01-01, branch `rust-wave6-2027-01-01`, base main `0ed36be56`). Read-only; probes
`.tmp-probes/w6a*.mts`. No source edits.

Baseline: fixtures pass (`bun run script/m14/run-fixtures.ts --lang rust`).
Differential (`--lang rust --sample 25 --no-batch`): ripgrep 25 files tree-truth 2,195 covered
100% MISSING=0, analyzer edges 1,681 unexplained=0; cargo started fresh (`w6a-diff1.log`); no
rows to report on the ripgrep half, the cargo half was still running when this pass closed (first
run's ripgrep half is clean; prior waves were clean on both).

IDs: `RUST-W6-R-NN`.

---

## Summary

| ID | Sev | Area | Finding |
|---|---|---|---|
| RUST-W6-R-01 | P2 | uses | **Module-qualified const reads are a real, safe gap.** `m::MK` (file `pub const MK` inside `mod m`), `crate::K` works only for the crate root; `m::MK` emits NO `uses` while `uses m->MK` is a member the valueOwners map ALREADY knows (`add(nm, mods)` in `collectValueOwners` records module-scoped consts). `crate::K` DOES emit `uses f->K` (probe w6a2). So the module-scoped constant read is inconsistent: a module path prefix (`m::`) suppresses the leaf, although the file declares `m` and `MK` in file. `S::K` associated-const (WONTFIX per wave-5) is different — module consts are values in `valueOwners`, associated consts are not (`inImpl`). Count in ripgrep+cargo: 472 module-qualified UPPER const spellings (`MOD::CONST`), e.g. `MAX`, `EXE_SUFFIX`, `LINT`. |
| RUST-W6-R-02 | P3 | receiver | Written-type receiver evidence already works for `&Foo`, `&mut Foo` (receiver re-spelled `Foo::m`) and plain `Foo`; but wrappers `Box<Foo>`, `Arc<Foo>`, `Pin<&mut Foo>`, `Rc<Foo>`, `RefCell<Foo>` are NOT consumed: `Box<Foo>` probe → `f->m` no receiverType, although `writtenTypeLeafOf` unwraps `generic_type` → head `Box`, and `Foo::m` is in file. The header of `localReceiverTypeOf`/`writtenTypeLeafOf` says a written type with no nominal leaf is null; a `Box<Foo>` has a nominal arg `Foo`, so widening to "generic wrapper with one nominal arg" is honest written-type evidence. Corpus estimate small (~0 wrapper receivers with in-file member measured on 300 files: 0 after the wrapper-aware pass). |
| RUST-W6-R-03 | P3 | receiver | `impl Trait` / `dyn Trait` / generic-bound receivers: probe shows `calls f->parse` (leaf only, no receiverType) for all three — the trait `Parser` IS declared in file with `parse`, and `metadata.receiverType` could be set to the trait name (trait member key is not in `declaredMembers` because trait methods have no `fqn`, so the existing re-spell guard would refuse; that guard is what makes it safe). This is the documented trait-receiver wall; a safe widening would require trait members to publish a key (`Trait::m`) and then re-spell only if the file declares the trait's method — possible but a larger change. Small corpus counts (impl/dyn/generic 1/12/14 on 300 files). |
| RUST-W6-R-04 | P3 | receiver | `type P = Parser; fn f(p: P) { p.parse() }` resolves? Probe: `f->parse` leaf only — the alias target is written in file and `Parser::parse` is in file. A safe widening: resolve an identifier's written type through same-file `type_item` aliases before lookup. Count ~0 on 300 files (`alias:0`), so low value. |
| RUST-W6-R-05 | P3 | receiver | `let x = Foo::new(); x.m()` with `new` declared returning `Foo` in file: probe `f->Foo::new@Foo, f->m` — the receiver type is NOT read from the return type (the D45 rule: no return-type inference code exists). This is the explicit "no initializer / return type" boundary in D45's header; a widening would read the declared `new` method's `return_type` node from the same file (parse-time evidence, member key declared in file). Instance count: `let x = Foo::new()` shapes 872/260 files in wave-5 probe (`newAssign` 872, `newAssignSameFile` 297 where `Foo` in file). This is the single largest safe-looking class but it contradicts the D45 documented contract — needs a policy decision, not a silent fix. |
| RUST-W6-R-06 | P3 | receiver | `for x in Vec<Foo>`, `if let Some(x) = Option<Foo>`: probe emits `f->m` leaf only; the container annotation writes `Foo`. Same written-type class; 0 safe measure in sample (element types are in function body annotations D45 only reads `let`/params). Policy question. |
| RUST-W6-R-07 | P3 | symbols | wave-5 additions re-verified: raw keyword `fn r#type` stays `r#type` (symbol+target), non-keyword `r#foo` canonicalises to `foo` (call `foo()`/`r#foo()` both → `foo`); tuple fields no longer published (no `property "0"`/`contains->"0"`); `std::fmt::Error` still emits `references f->Error`; `crate::K` emits `uses f->K`. No regression found. |
| RUST-W6-R-08 | P3 | differential | No rows from the ripgrep half of the 25-sample run (MISSING=0, unexplained=0); cargo half completed after this snapshot. |

---

## 1. Receiver evidence audit (task 1)

Probe `.tmp-probes/w6a1.mts` (real analyzer, single helper file, per candidate):

| Candidate | Resolves today? | Written evidence in file | Safety (member key declared in file?) |
|---|---|---|---|
| a. `type P = Parser; p: P; p.parse()` | **no** (`f->parse` leaf) | alias target `Parser` + `Parser::parse` | safe — alias resolution through same-file `type_item` |
| b. `p: impl Parser` (trait in file) | **no** (`f->parse`) | trait `Parser` with `parse` | needs trait member key (`Parser::parse`) — trait members have no `fqn` today |
| c. `p: &dyn Parser` | **no** (`f->parse`) | trait in file | same as b |
| d. `f<T: Parser>(t: T)` | **no** (`f->parse`) | trait in file | same as b |
| e. `Box<Foo>`, `Arc<Foo>`, `Pin<&mut Foo>`, `Rc<Foo>`, `RefCell<Foo>` | **no** (leaf only); `&Foo`/`&mut Foo` **yes** (`Foo::m`) | wrapper arg `Foo` + `Foo::m` | safe — unwrap well-known pointer/smart-pointer heads to nominal arg |
| f. struct field type another module of same file (`m::Foo`) | **no** (`n->m` leaf); field type plain `Foo` same file **yes** (`Foo::m`) | `m::Foo` module path; module-scoped struct | safe with module-aware field map; current field map is leaf-only and ambiguous-safe |
| g. `struct W(Foo); w.0.m()` | **no** (`f->m`) | tuple field type `Foo` | safe if tuple-field type map added (tuple fields no longer symbols) |
| h. `let x = Foo::new(); x.m()` | **no** (`f->m`); `Foo::new` calls edge exists | `new` return type `Foo` (declared in file) | parse-time evidence but contradicts D45 "no return type" contract; decision needed |
| i. `for x in Vec<Foo>` / `if let Some(x)=Option<Foo>` | **no** (`f->m`) | `Vec<Foo>`/`Option<Foo>` annotation | same class as h; needs iterator/element extraction |

Corpus estimates (300 files, ripgrep+cargo; probe w6a5 — coarse): implTrait 1, dynTrait 12,
genericBound 14, alias 0, boxArc 0, newtypeField 0. So the biggest **safe** wins are (e) wrapper
unwrapping (small), (a) alias resolution (very small), and (f) module-qualified field types;
the trait receivers (b/c/d) need trait member key support first; (h/i) are policy changes.

## 2. Module-qualified const reads (task 2) — **real gap, safe fix**

Probe w6a2/w6a6:

```
pub mod m { pub const MK: u32 = 1; }
fn f() -> u32 { m::MK }            -> SYMS module:m, variable:MK@m, function:f | RELS contains:m->MK, exports:(file)->m   (NO uses f->MK)
fn f() { g(m::MK) }               -> calls:f->g only (NO uses)
pub const K: u32 = 1; fn f() { K } -> uses:f->K
fn f() -> u32 { crate::K }        -> uses:f->K          (crate root DOES resolve!)
use m::MK; fn f(){ MK }           -> uses:f->MK
enum E { A } fn f()->E { E::A }   -> uses:f->A          (variant leaf works)
```

Contrast: `crate::K` (crate-root const) resolves because `collectValueOwners` adds it with `""`
(file scope), and `handleIdentifierRead`'s scoped_identifier leaf path lets the leaf through.
A module-scoped `const` is added with `mods` = ["m"], not `""`, and the resolution test does
`if (owners.has("")) ok = true; else useBound... else for (const m of mods) if (owners.has(m))`
— which checks the READER's enclosing mods (empty at file scope), not the target's module `m`.
So the module-scoped const never resolves from file scope. The valueOwners map already holds the
fact; the check is the gap.

The leaf of a scoped path is currently allowed to read (unit variants, `crate::K`), and for a
module-qualified const (`m::MK`) the read is real and safe: the prefix `m` is resolved as a
module name, and the file declares `MK` inside that module. Count: 472 `MOD::UPPER_CONST`
spellings in ripgrep+cargo (probe grep; e.g. `MAX` 40, `EXE_SUFFIX` 33, `LINT` 32); the class is
"module-qualified constant/static reads" (any case, not just upper).
Fix: in `handleIdentifierRead`, after resolving the scoped path's leaf, test the leaf against the
file's value owners *module-aware*: for path `m::MK`, look up `valueOwners.get("MK")` and require
`owners.has("m")` (the path's prefix module) or `""`; emit `uses source -> MK` (with claim if the
module path is use-bound). Alternatively in `collectValueOwners`, add a module-scoped const's
name to the reader reachability for its module (already done) and make the read resolution consult
the scoped path's prefix. Expected rows: up to a few hundred on this population (the 472 includes
enum-variant/qualifier paths that may already resolve; `MOD::CONST` with a const target is the
subset).

## 3. Wave-5 additions regression check (task 3)

- raw-ident keyword rule: `pub fn r#type()` → symbol `r#type`, call `r#type()` → `calls f->r#type`;
  `pub fn r#foo()` → symbol `foo`, calls `r#foo()`/`foo()` → `calls f->foo`; matches R2.
- tuple-field removal: `pub struct Foo(u32)` → only `struct:Foo`, no property/contains; enum
  `A(u32)` publishes `enum_member A` only, named field `x@B` kept; `references Wrapped->Inner`
  still emitted; oracle updated by the wave-5 commit.
- `std::fmt::Error` still gets `references f->Error` (nested type-path fix preserved).
- callable-binding cache parity: probe shadow matrix (w5b5/earlier) still gives closure/file-fn
  callable keep, Vec/field/int suppress, let-init keep; nothing regressed.
- `m::MK` is unchanged (still no read) — this is the wave-6 gap above, not a regression.

## Probe index

| File | Covers |
|---|---|
| `w6a1.mts` | receiver candidates a–i (probe matrix) |
| `w6a2.mts` | raw keyword / tuple fields / `std::fmt::Error` / `m::MK` / `crate::K` / variant leaf |
| `w6a3.mts`, `w6a5.mts` | receiver candidate corpus counts (300 files) |
| `w6a4.mts` | wrappers, trait receivers, Option/Vec method chains, `m::MK` argument |
| `w6a6.mts` | final re-verification (raw keyword, tuple fields, error ref, MK) |
| `w6a-diff1.log` | differential 25-sample ripgrep+cargo |
