# Rust lane — Wave 4 Pass A: resolution gaps across all 14 types + symbol/extraction audit

Worktree: `/home/ishaq2321/mcp/backbencher-brain/.agents/worktrees/rust-wave4-2026-12-29`
(branch `rust-wave4-2026-12-29`, base main `259404050`). Read-only review: no source edits;
probes under `.tmp-probes/w4a*.mts`.

Evidence baseline: wave-3 arm `.tmp-probes-w3-gate5.log` (in the rust-wave3 worktree; NOT rerun):
327,159 edges — calls 180,486 (52,782 / 85,185 amb / 26,899 unres), uses 23,040 (17,114 / 5,142 /
413), imports 13,747 (2,301 / 300 / 1,138), references 40,384 (17,888 / 9,721 / 482), exports
6,210 (5,836 / 338 / 0), extends 30, implements 1,901, overrides 2,910 (all resolved),
instantiates 6,149, decorates 14,912, mixes_in 11,129, part_of 3, contains 26,258 (all resolved).
Fixtures: 45/45 pass.
Differential (`--lang rust --sample 25 --no-batch`): ripgrep 25 files MISSING=0 unexplained=0
(1,693 analyzer edges); cargo 25 files MISSING=0 unexplained=0 (1,237 edges). Log
`.tmp-probes/w4a-diff.log`.

IDs: `RUST-W4-R-NN`.

---

## Summary

| ID | Sev | Area | Finding |
|---|---|---|---|
| RUST-W4-R-01 | **P1** | calls | A bare `call_expression` callee (`foo()`) is published even when a LOCAL binding of that name (let/param/for/match/closure param) shadows a same-file `fn foo` — the read path checks `fnBindings`, the call path does NOT. 199 false rows / 310 files (4 over a same-file fn, 195 over prelude/extern/other names). Probe + corpus count. |
| RUST-W4-R-02 | P1 | calls / calls-claims | The same shadowing also bypasses the `importedName` claim and re-spells: `let var = 1; var()` after `use std::env::var;` still emits `calls f->var` with `importedName std::env` — a claim on a local variable. |
| RUST-W4-R-03 | P2 | symbols | `const _: fn() = || { foo(); }` / `const _: () = { foo(); }` publishes NO symbol (correct, RUST-R12) but the initializer's call is counted unattributed (`calls:call_expression`), not rejected as a local-item body. 0 corpus sites measured on 260 files — low but real. |
| RUST-W4-R-04 | P2 | calls | `macro_rules!` bodies are opaque (documented) but a local macro with the same name as a file fn: `macro_rules! mm` (correct) is fine; `calls f->println`/`calls f->format_args` are prelude claims. No defect — verified. |
| RUST-W4-R-05 | P2 | calls / symbols | A `const _:` anonymous const's *closure body* is execution code that is attributed to nothing (correct attribution — no owner), but an attributed owner (a named const/static) IS used for closures, verified: `const C: fn() = || { g(); }` → `calls C->g`; `static S = { g(); 1 }` → `calls S->g`; closure inside impl method `calls m->foo`; closure inside trait default `calls d->foo`; async block `calls f->foo`; `async move` `calls f->foo`; unsafe block `calls f->foo`; nested fn `calls inner->g` (own owner), outer->inner. All correct. |
| RUST-W4-R-06 | P2 | calls (receiver) | More written-type evidence NOT consumed by RUST-D45: typed `static`/`const` item receivers (`static X: Foo`; `X.m()` → leaf `m`, no receiverType) and same-file enum-payload pattern bindings (`if let E::A(x) = e { x.m() }`, `match`/`while let`/`for` patterns where E and Foo are in-file). Probes; typed-item count ~50/260 files (27 member-resolved), enum-payload 0 measurable via pattern-only. |
| RUST-W4-R-07 | P2 | exports | `pub use m::*;` (glob re-export) publishes NO export rows and NO `reExports` metadata — only the `imports` row. Docs claim "every pub use re-export → exports"; the glob binds names at compile time, so the honest fix is to expand globs against same-file modules (local names) or refuse explicitly. Probe: glob from inline mod with `pub struct X` → `imports (file)->m`, no exports; from `std` → no exports (correct). |
| RUST-W4-R-08 | P2 | calls | `impl<T: Tr> Tr for T { fn a(&self) {} }` (blanket impl with method) emits NO `overrides` row and method owned by `anonymous_impl` — matches RUST-D41 (no type name) but the trait's default method `a` in `impl T` vs `trait Tr` is a real override; overrides count 2,910 all resolved, this is a small omitted class (blanket impls measured 3 in D41). |
| RUST-W4-R-09 | P3 | decorates | `#[rustfmt::skip]` unclaimed (no manifest dep, no `use`); `#[derive(Serialize)]` with serde dep unclaimed on bare name (RUST-W3-R-08 WONTFIX stands); `#[serde(default)]` with dep claimed. No new defect. |
| RUST-W4-R-10 | P3 | imports | `use self::X;` / `use super::X;` one-segment: no file claim (documented RUST-D39 refusal). `use crate::X;` root item: no claim when both lib.rs+main.rs (refusal) or file claim to lib.rs when only lib.rs. All consistent with wave-3 classification. |
| RUST-W4-R-11 | P3 | symbols | GATs (`type Item<'a>;`), associated type bounds (`type Item: Clone`), trait supertraits, where clauses, associated consts, blanket impls, negative impls, `impl` for type alias, `impl dyn` all emit correct symbols/edges (probes w4a1..w4a5, w4a27). |
| RUST-W4-R-12 | P3 | differential | Oracle parity: the differential's rust `uses` oracle mirrors the R1 shadowing rule (`deriveRustBareUses`, differential.ts:21177+); the `calls` oracle has no shadowing filter, so RUST-W4-R-01 is silent on the differential (MISSING=0 both directions) — the oracle mirrors the analyzer's defect because it was written from the analyzer's rule. No unexplained rows on 25-sample. |
| RUST-W4-R-13 | **P2** | contains | Duplicate `contains` rows for any same-named member under one owner (inherent `impl S { fn r }` + trait `impl T for S { fn r }` → two `S->r`; also two trait impls same method name). 260-file scan: 60 files, **298 duplicate rows**. Probe w4a33. |

---

## 1. Detail — RUST-W4-R-01/02: bare-call shadowing is not enforced

### Evidence

Probe `.tmp-probes/w4a14.mts` (real analyzer, per case):

```
fn foo() {}  fn f() { let foo = || 1; foo(); }   ->  calls f->foo  {"qualified":"foo"}
fn foo() {}  fn f(foo: fn()) { foo(); }          ->  calls f->foo
fn foo() {}  fn f(v: Vec<fn()>) { for foo in v { foo(); } } -> calls f->foo
fn foo() {}  fn f(v: Option<fn()>) { match v { Some(foo) => foo(), None => {} } } -> calls f->foo
fn foo() {}  fn f() { let foo = 1; foo(); }      ->  calls f->foo          (not even callable)
fn foo() {}  fn f() { foo(); }                   ->  calls f->foo          (control)
```

The read path (`handleIdentifierRead`, real-rust-analyzer.ts:5918-5919) consults
`fnBindings.get(fnNode.startIndex)` and returns for shadowed reads — probe w4a9 shows
`let foo = 1; let y = foo;` emits NO `uses f->foo`. The call path
(`handleCallExpression`, entry :6321) never reads `fnBindings`/`boundNames`/`fnNode`'s bound set,
so every local swadowsing a bare callee name publishes a `calls` edge to the same-file (or
imported/prelude) declaration.

The handler signature is:
```ts
private handleCallExpression(node: Node, ctx: RustContext, parent: ASTEngine.UniversalSymbol | null): void
```
No `fnBindings` parameter; the call site at :1481 passes only (node, ctx, parent).

### Corpus count (probe w4a23.mts, 310 files ripgrep+cargo, AST binder set with scope ranges)

- 6,320 bare calls; **199 emitted `calls` edges whose callee name is in scope as a LOCAL binder**
  where the emitted target equals that name; of those **4 hit a same-file `fn` symbol** (true
  wrong-target edges: `walk.rs skip_entry->filter`, `cfg.rs next->is_ident_start` ×2,
  `cargo-test-macro has_rustup_stable->is_ci`) and 195 hit prelude/extern names emitted as
  prelude claims (`Ok`, `Some`, `Err`) — also local (enum payload/cmd bindings) but the prelude
  claim lands on the same string.

Whole-population extrapolation: ~199/310 ≈ 0.64 per file ⇒ ~1,600 rows over the 2,532-file
population; same-file false-target class ≈ 4/310 ⇒ ~33 rows. (Not all `Ok`/`Some` are wrong-target
claims; the claim itself is wrong when the local shadows, because the `importedName`/prelude
claim asserts a scope binding the local overrides.)

### Concrete fix sketch

Pass `fnBindings` to `handleCallExpression` (from `analyze` at :1361/:1481) and, for a bare
`functionNode.type === "identifier"` callee that is NOT `Self`, check the innermost enclosing
`function_item`'s bound set (and the `fnBindings` uppercase path rule for match-position names)
before emitting: if bound, either emit no call edge (the ordinary case — the callee is a value,
not a named function) or emit a low-confidence `calls` only if the local is provably a function
pointer (`let f = some_fn; f()` — the binding's initializer is an identifier naming a file fn; the
existing `uses` precedent for `let g = foo; g()` is probe w4a9: `uses f->foo` + `calls f->g`).
Minimal change: `if (functionNode.type === "identifier" && this.isFunctionLocalBinding(node, functionNode.text, fnBindings)) return` — reusing the same key lookup as handleIdentifierRead:5918.
Expected: removes ~1,600 wrong/claimed call rows (199 measured on 310 files);

## 2. Detail — RUST-W4-R-06: typed static/const item receivers

Probe w4a3/w4a6: `pub static X: Foo = Foo; fn f() { X.m(); }` → `calls f->m` with NO
`receiverType`, target not re-spelled, though `X`'s written type is in the source and `Foo::m`
is declared in the file. Same for `const X: Foo`. 50 such sites / 260 files evaluated, 27 where
`Type::member` is in-file (probe w4a30). Fix: in `collectLocalReceiverTypes` (or a sibling map),
record file-scope `static_item`/`const_item` name → `writtenTypeLeafOf(type field)`, and let
callers of `localReceiverTypeOf` consult it for names resolved in the file scope. The generic-param
guard applies only inside `impl<T>` blocks, not file-scope items.

Enum-payload bindings (`if let Some(x) = e` where `E`/`Foo` same file) — probe w4a6 shows
`if let E::A(x) = e { x.m() }` → `calls f->m` no receiver; the enum variant payload type is
written in-file (`E::A(Foo)`). Also `for x in v` (v: Vec<Foo>) and `let (a,b): (Foo,Foo)`.
These are the same "written type" evidence class RUST-D45 accepted for fn params/let
annotations; the guard is to record only when the pattern's enum/struct is declared in this file
and the payload type resolves. (Moderate refactor; the same `receiverFieldTypes`-style leaf map
can serve.)

## 3. Detail — RUST-W4-R-07: glob re-export

`pub use m::*;` in a file: `emitRustModuleSurface` filters `row.items.filter(x => x !== "*")`
(real-rust-analyzer.ts:2719), so a glob re-export publishes **no** `exports` row and no
`reExports` metadata; the `imports` row exists (`(file)->m`). A same-file `mod m { pub struct X }`
+ `pub use m::*;` therefore exports nothing, while the docs' exports row says "every `pub use`
re-export". The `rust-truth.ts` oracle derives exports from "a file-scope `pub use` publishes the
names it RE-BINDS (alias-aware)" — a glob has no list, so the oracle also emits none (consistent
with the analyzer, not with the docs). Corpus count over 260 files: 1 glob re-export
(`pub use m::*`).

## 4. Detail — RUST-W4-R-08: blanket impl overrides

`impl<T: Tr> Tr for T { fn a(&self) {} }`: probe w4a27 shows `implements anonymous_impl->Tr`,
`contains anonymous_impl->a`, no `overrides`. RUST-D41 deliberately refused a generic parameter as
the container identity, which is right, but the method `a` IS a replacement of `Tr::a`; the
override could be sourced at a synthetic or be refused by ruling. No action required unless the
lane wants the row; severity P2 because overrides is otherwise 100% resolved (2,910/2,910) and
this would add a small unresolved class.

## 5. Confirmed-correct constructs (probes)

- closures: bodies' calls/uses attributed to enclosing fn/method/trait default/const/static
  (`calls m->foo`, `calls d->foo`, `calls C->g`, `calls S->g`); closure params are not symbols; no
  spurious `uses` from closure binding names (R10/R12).
- `const _:`: blank identifier is not a symbol (R12); its initializer body emits unattributed
  counts (`calls:call_expression`) — RUST-W4-R-03 is the only gap (counted, not silent).
- `impl dyn Tr`: `anonymous_impl` container + method, contains edge — matches D41.
- `pub use` named/alias: export + `imports` (verified `X`, `Y` with importedName claim).
- macro invocations: `calls f->mm` / `println` / `format_args`; macro rule bodies opaque.
- `unsafe fn` / `unsafe extern "C" fn` symbols: emitted; no spurious exports from
  `extern "C"` block; `#`/`extern` fn-pointer types produce type symbol only.
- `for` loops: `references f->Vec`, `references f->Foo` (element type) emitted; receiver gap
  above (W4-R-06).
- `if let`/`while let` bindings: no spurious `uses` when name collides with file const `A`
  (probe: `pub const A` + `if let E::A(x)` → `uses f->A` is the variant leaf usage — wait,
  probe w4a1 row "if let binding" showed `uses f->A`; that is the enum-variant leaf (deliberate
  Rust difference, R1) and `x` binding not published; no false read of the const `A` beyond the
  variant leaf). Verified against R1 contract.
- `?` operator: `calls f->g`, `calls f->Ok`; no duplicate await.
- `async` blocks / `async move`: calls attributed to enclosing fn.
- nested fn items: own owner (`inner@outer`), `calls inner->g`, `calls outer->inner`.
- tuple struct constructors: `calls f->Pair` + `instantiates f->Pair` + field symbols 0/1.
- `Self { .. }` / `Self(..)`: instantiates enclosing type; references Self→type.
- GATs: `type Item@T` symbol, contains; assoc bounds → references.
- trait assoc consts, default methods, where supertraits (`trait C where Self: A` → extends),
  negative impl (no implements), impl for alias (`implements Alias->Tr`), HRTB supertrait
  (`extends D->Deserialize`).
- `impl<T> Trait for T` blanket: implements to `anonymous_impl` (no generic-param identity);
  `references anonymous_impl->Tr`.
- `impl` inherent + trait on same type: duplicate `contains` for `r` (2 rows) — probe w4a16
  "impl inherent on type with trait impl": `contains:S->r` twice (one per impl) and two impl
  containers `S::r#impl`; that is two containers with same name, the family's contains is a
  name-keyed pair dedupe? Observed 2 contains rows to same target. Minor duplicate-row class
  (dedupe is per (source,target) in the simple loop? lookup `emittedUses` not used for contains).
  Severity P3.

## 5.1 Detail — RUST-W4-R-13: duplicate `contains` rows

Probe `w4a33.mts`: `impl S { fn r }` + `impl T for S { fn r }` emits `contains [T->r, S->r, S->r]`
(two `S::r#impl` containers, each with a method `r@S`, and the post-loop publishes one contains per
symbol). Probe `w4a34.mts` 260 files: 60 files with duplicates, **298 duplicate `contains` rows**.
The `contains` post-loop dedupes per symbol not per (source,target) pair. Fix: dedupe the emit
loop by `${source}::${target}` (the same Set pattern `emittedUses` uses) — expected −298 rows on
this sample (~−3,000 over the population), and it does NOT change any genuine containment fact.
This is the same family as the already-fixed duplicate `decorates`/`mixes_in` (RUST-B-11).

## 6. Oracle parity

- `deriveRustBareUses` (differential.ts:21177+) mirrors the analyzer's R1 shadowing for `uses`;
  the `calls` derivation (labels includes calls for rust at :28052) does NOT mirror
  RUST-W4-R-01/02. So the differential cannot catch the shadowed-call defect (MISSING=0 both
  directions on the 25-sample is therefore expected). Recommend adding the same
  `fnBindings` scope check to the calls oracle when the analyzer fix lands, or the fix will
  read as unexplained analyzer-edge loss.
- Differential 25-sample log: `.tmp-probes/w4a-diff.log` — no rows to report (ripgrep 1,693
  edges unexplained=0; cargo 1,237 unexplained=0).

## Probe index

| File | Covers |
|---|---|
| `w4a1.mts`, `w4a2.mts`, `w4a4.mts` | closure/const-/async/nested-fn/trait construct probes |
| `w4a3.mts`, `w4a6.mts` | receiver evidence: typed static/const, let new, patterns |
| `w4a5.mts`, `w4a16.mts`, `w4a27.mts` | where bounds, overrides/implements/GAT/default/blanket/negative |
| `w4a7.mts`, `w4a8.mts`, `w4a9.mts`, `w4a14.mts` | shadowing: calls vs uses, all binder kinds |
| `w4a11.mts`, `w4a12.mts`, `w4a18.mts`, `w4a19.mts`, `w4a20.mts`, `w4a21.mts`, `w4a23.mts` | shadowed-call corpus counts (199 / 310 files; 4 same-file) |
| `w4a19.mts`/`w4a21.mts` | true false-target samples (`walk.rs filter`, `cfg.rs is_ident_start`, `is_ci`) |
| `w4a10.mts` | broad suspicious-bare-call scan (1,366 of 5,029; prelude/locals) |
| `w4a15.mts`, `w4a17.mts` | std/prelude claims, derive/attr claims, pub use variants |
| `w4a24.mts` | nested fn attribution, glob re-export, if/while let |
| `w4a25.mts` | inline-module self/super claims (non-root file) — wave-3 R-13 verified fixed |
| `w4a28.mts` | typed item receivers count (50/260), glob re-export count |
| `w4a30.mts` | typed static/const member-resolved calls (27/260) |
| `w4a31.mts`/`w4a32.mts` | match-arm guard grammar (guard is part of `match_pattern`) |
| `w4a-diff.log` | differential 25-sample ripgrep+cargo |
