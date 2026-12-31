# Rust lane — Wave 5 Pass B: deep resolution / symbol audit

Worktree: `/home/ishaq2321/mcp/backbencher-brain/.agents/worktrees/rust-wave5-2026-12-31`
(2026-12-31, branch `rust-wave5-2026-12-31`, base main `3eedca9df`). Read-only; probes
`.tmp-probes/w5a*.mts`. No source edits.

Baseline: fixtures 45/45 (`bun run script/m14/run-fixtures.ts --lang rust`).
Wave-4 arm read (not rerun): rust-wave4 worktree `.tmp-probes-w4-gate3.log` — 325,596 edges,
calls 52,727 res / 85,099 amb / 26,893 unres; contains 24,812 (dedupe −1,446); exports 6,242
(glob +32); uses 23,040; references 40,384; clause 3/4/6 ok, extFAIL/bindFAIL/causeFAIL 0.
Differential (`--lang rust --sample 25 --no-batch`): ripgrep 25 files MISSING=0 unexplained=0
(1,691 edges); cargo 25 files MISSING=0 unexplained=0 (1,234 edges); log `.tmp-probes/w5a-diff.log`.

IDs: `RUST-W5-R-NN`.

---

## Summary

| ID | Sev | Area | Finding |
|---|---|---|---|
| RUST-W5-R-01 | **P1** | raw identifiers / calls | `r#` canonicalisation is incomplete at the CALL and USES boundaries: `calls` targets still carry `r#` for method/scoped callees (`r.r#try()`, `R::r#try()`, `r#m::r#f()`), and `uses` field reads carry `r#type` while the property symbol is canonical `type`. 12 raw-target mismatches over the 55 raw-ident files (calls 10, uses 1, imports 1). Probe w5a4/w5a10/w5a26. |
| RUST-W5-R-02 | P1 | symbols / raw identifiers | `ownerName` and `fqn` keep `r#`: `impl r#S { fn m }` publishes `method:m@r#S` with fqn `r#S::m` while the struct symbol is `S` — contains becomes `r#S->m` (dangling owner), `implements r#S->r#Tr`, `extends Sub->r#Tr`, `references g->r#Foo`, etc. Probe w5a4/w5a16. |
| RUST-W5-R-03 | P2 | calls / let-init | The let-initializer `let x = x()` idiom is kept for ANY `identifier`/`field_expression` initializer (handleCallExpression:6580-6589) — so `let foo = a; foo()` / `let foo = s.cb; foo()` / `let foo = 1; foo()` re-publishes `calls f->foo` through a non-callable local. Probe w5a6/w5a13: `let foo = a` (a: Vec) → `calls f->foo`; `let foo = s.x` (x: u32 field) → `calls f->foo`. The same block also treats `let foo = g` (g an identifier) as callable even when `a` is a plain value. Corpus frequency 0/260 measured on the narrow pattern (let ident-init of a fn-named local then call), so P2. |
| RUST-W5-R-04 | P2 | receiver evidence | `namedItemReceiverTypes` (static/const written types) is consulted WITHOUT checking whether a LOCAL unnamed binding of the same name shadows it: `static X: Foo; fn f(){ let X = Bar; X.m(); }` → `calls f->Foo::m` (recv Foo) even though `X` is a local `Bar`. Probe w5a19. The local-binding map has no entry for an untyped `let X`, so the lookup falls through to the static. |
| RUST-W5-R-05 | P2 | uses | Associated-item/qualified leaf reads are not emitted (`Self::K`, `S::K`, `m::K` produce no `uses`), while unit-variant leaves (`E::A`) and `crate::K` do. This is the documented "qualified leaf may read" contract in `handleIdentifierRead` (scoped_identifier leaf allowed) — the leaf of a scoped path IS a read for variants/consts, but `valueOwners` excludes impl members (`!inImpl`), so `S::K` resolves nothing. Probe w5a18: `S::K` → no uses; `E::A` → `uses f->A`. Not a regression — a consistent residual; flag as P2 semantics question (docs claim qualified variant leaves are deliberate, assoc consts are not emitted at all). |
| RUST-W5-R-06 | P2 | calls | `r#` raw-ident calls: bare `r#fn()` IS canonicalised (`calls f->fn`), but method call `r.r#try()` (field_expression) has `target = fieldNode.text` (6661) NOT canonicalised and `scoped_identifier` name (6620) NOT canonicalised; only the `generic_function` field arm (6639) and bare identifier (6694) canonicalise. Probe w5a10. |
| RUST-W5-R-07 | P3 | symbols | `r#` impl target: `impl r#S { }` uses `implTypeSymbolName`/`implSelfTypeName` (4110/4119) which return `n.text` raw (`r#S`), so the impl container symbol is `S::r#impl` (fine) but `ownerName`/fqn/`implements`/`extends`/`references` sources keep `r#`. Root cause of R-02: `canonicalIdent` is applied only in `createSymbol` (name) and 3 edge sites. |
| RUST-W5-R-08 | P3 | symbols | `r#` in `type_item` owner: `type r#Assoc` publishes `type:Assoc@Tr` but `contains r#S->Assoc` (owner raw). Same canonicalisation class. |
| RUST-W5-R-09 | P3 | exports | Glob re-export from an inline module now expands (`exports X/f` + `reExports`), verified; glob from foreign/std still emits no export (correct — no local names). `pub(crate) use` non-public → no export (correct). |
| RUST-W5-R-10 | P3 | decorates/mixes_in | Attribute-marker patterns now read the attribute's own name (`#[allow(deprecated)]` → patterns only `Deprecated API` not for allow) — verified w5a3: `allow(deprecated)` produced only decorates:allow and no marker; `#[deprecated]` produced `Deprecated API`. Correct. |
| RUST-W5-R-11 | P3 | differential | Oracle parity for R-01 (calls shadowing) is mirrored (differential.ts:20916+ `shadowedCall`); the `r#` canonicalisation is NOT mirrored in the calls oracle's shadowing/callable checks (raw names), nor in the uses oracle target spelling (probe shows 25-sample remains clean because raw idents are rare and the analyzer emits raw targets which the oracle also emits raw — the oracle derives from the same text, so the defect is invisible on the differential). Documentation-level note. |

---

## 1. RUST-W5-R-01 / R-02 / R-06 / R-07 / R-08 — raw identifiers are only half canonicalised

### What wave-4 fixed (RUST-W4-S-01) and what it missed

`canonicalIdent` (real-rust-analyzer.ts:3708) strips `r#` only at:
- `createSymbol` (4131) — the SYMBOL name is canonical: `fn r#fn` → symbol `fn`, `struct r#struct`
  → `struct`, `fn r#try` method → `try`, `pub enum r#enum` → `enum`, `mod r#mod` → `mod`;
- `handleIdentifierRead` (5887) — the USES identifier name is canonical? (let's confirm:
  `handleIdentifierRead` does `const name = this.canonicalIdent(node.text)`);
- calls: bare identifier `target = canonicalIdent(functionNode.text)` (6694); generic_function
  field `canonicalIdent(fieldNode.text)` (6639).

NOT canonicalised:

| Site | Line | Symptom (probe) |
|---|---|---|
| field_expression call target | 6616 `target = fieldNode.text` | `r.r#try()` → `calls f->r#try` (symbol `try`); `s.r#type` read → `uses f->r#type` (property `type`) |
| scoped_identifier call target | 6624 `target = nameNode.text` | `R::r#try()` → `calls f->r#try`; `r#m::r#f()` → `calls g->r#f` |
| generic_function scoped name | 6646 `target = nameNode.text` | `R::r#try::<T>()` → `calls …->r#try` |
| `implSelfTypeName`/`implTypeSymbolName` | 4110/4119 | `impl r#S` → owner `r#S`, fqn `r#S::m`, `implements r#S->r#Tr`, `extends Sub->r#Tr`, `references g->r#Foo` |
| `extractTraitName` | 4586-4593 | `trait Sub: r#Trait` → `extends Sub->r#Trait` (symbol `Trait`) |
| `extractIdentifier` | 3718-3724 | returns raw `c.text` for symbol sources (owner/sources of `references` rows, e.g. `references r#try->FnOnce`, `references r#Alias->r#Foo`) |
| `references` push leaf | 2266 `let target = leafNode.text` | `fn g(x: r#Foo)` → `references g->r#Foo` (symbol `Foo`); `fn g<T: r#Tr>` → `references g->r#Tr` |
| field-read `uses` | 1580 `target: field.text` | `s.r#type` → `uses f->r#type` (property `type`) |
| `writtenTypeLeafOf` | 5672-5690 | only type_identifier/scoped_type_identifier; keeps raw leaf (not canonicalised) |
| import module target | `rustImportRows` path text | `use r#m::r#f;` → `imports (file)->r#m` (module symbol `m`) |

### Corpus measurement (probe w5a26.mts, all 55 files containing `\br#` in the corpus)

- 55 raw-ident files, 31 edges whose TARGET carries `r#`, **12 where the canonical target names a
  same-file symbol** (so the row is a guaranteed mis-target): 10 `calls` (`r#try`, `r#async`),
  1 `uses` (`r#type`), 1 `imports` (`r#where`).
- Full edge/symbol scan (w5a8): 39 symbols with `r#` in the name are the impl containers
  (`X::r#impl` — legitimate), plus `ownerName`s carrying raw spelling in w5a11's 18 edges.
- The whole population has 2,532 files but only 55 raw-ident files; the counts are small but the
  fix is mechanical and the class is a name-surface defect (a target no symbol carries).

### Fix sketch

Apply `canonicalIdent` at every name that crosses an edge/symbol boundary:
- 6616: `target = this.canonicalIdent(fieldNode.text)`;
- 6624: `target = this.canonicalIdent(nameNode.text)`;
- 6646: `target = this.canonicalIdent(nameNode.text)`;
- 1580: `target: this.canonicalIdent(field.text)` (and the `${field.text}` keys at 1576-1577);
- 2266: `let target = this.canonicalIdent(leafNode.text)`;
- 4110/4119: `this.canonicalIdent(this.stripGenerics(n.text))` / `.split("::").pop()` then canonical;
- 4586-4593 `extractTraitName`: canonical on each return;
- 3718-3724 `extractIdentifier`: canonical on returns;
- `rustImportRows`/`handleUseDeclaration` module path: canonical each `::` segment;
- `writtenTypeLeafOf` leaf: canonical.
Expected: −12 mismatched-target rows on this corpus (and ~all raw-ident class rows), no behaviour
change for non-raw idents. Note the `fqn` for impl containers must stay raw (`<Type>::r#impl`) —
canonicalising `name` must not touch the literal `r#impl` suffix (special-case: only strip a
leading `r#` on the NAME, not the container segment).

## 2. RUST-W5-R-03 — let-initializer heuristic treats any identifier/field init as callable

`handleCallExpression` (6580-6590): when a local binding shadows a bare callee name, the code
keeps the call if the binding's initializer is a `closure_expression`, `identifier` or
`field_expression`. The comment justifies "(1) `let x = x(...)`" and "(2) callable value" but the
implementation conflates them: `let foo = a` (a: Vec<u32>), `let foo = s.x` (u32 field) and
`let foo = bool` all become "callable" because the initializer is an identifier/field_expression.
Probe w5a13:

```
fn foo(){}  fn f(a: Vec<u32>) { let foo = a; foo(); }        -> calls f->foo   (a is data)
fn foo(){}  fn f(s: S) { let foo = s.x; foo(); }             -> calls f->foo   (x: u32)
fn foo(){}  fn f() { let foo: fn() = || {}; foo(); }        -> calls f->foo   (genuine)
fn foo(){}  fn f(g: fn()) { let foo = g; foo(); }           -> calls f->foo   (genuine)
```

Fix: keep the call for an identifier initializer ONLY when the initializer names a known callable
(file `fn`, a previous `let` whose initializer was callable, or a fn-pointer/Fn-typed binding) —
reuse `isCallableTypeSpelling`/written type of the source identifier, or require the initializer's
`identifier` to be in the file's function symbols. For `field_expression` initializer, require the
field's written type be callable (`ctx.receiverFieldTypes` / field declaration). Expected: the 195
non-same-file-class false calls from wave-4 are now suppressed (the wave-4 count already showed
the 4 same-file cases fixed; the residual `let foo = a; foo()` class is smaller). Low corpus
frequency measured (0/260 on the narrow pattern) — P2.

## 3. RUST-W5-R-04 — static/const receiver type ignores local shadowing

`receiverExprType` (3895-3911):

```ts
const local = this.localReceiverTypeOf(ctx, node, text)
if (local) return local
const named = ctx.namedItemReceiverTypes.get(text)
if (named && !this.isGenericParamOfEnclosing(node, named)) return named
```

`localReceiverTypeOf` returns null when `X` is bound by an UNTYPED local (`let X = Bar;` records
`null`), so the fallthrough to the module-scope static type fires. Probe w5a19:
`static X: Foo; fn f() { let X = Bar; X.m(); }` → `calls f->Foo::m` (recv Foo), not `Bar::m`.
The local binding map records the name with `null`; the lookup must treat "name present in the
function map with null" as shadowed (return null), i.e. check `map.has(text)` before falling
through. Fix at 3904: if the enclosing function's `localReceiverTypes` has the key at all (even
null), return null instead of consulting `namedItemReceiverTypes`. Same in the call-side lookup
(6832 `localReceiverTypeOf(...) ?? namedItemReceiverTypes.get(...)`). Expected: fixes the
shadowed-static class; harmless when no local.

## 4. RUST-W5-R-05 — associated const / qualified leaf reads (semantics note)

`handleIdentifierRead` refuses non-leaf scoped segments but allows the LEAF of a
`scoped_identifier` ("unit variants, assoc consts — the deliberate Rust difference from CPP").
`valueOwners` excludes impl members (`!inImpl` at 4899/4876 etc.), so `S::K` / `Self::K` / `m::K`
never resolve a value owner and emit no `uses`. Meanwhile `E::A` (unit variant) and `crate::K`
(file const) DO emit `uses` (probe w5a18). So the "assoc consts" half of the documented contract
is not produced at all. Whether to emit `uses f->K` for `S::K` requires `valueOwners` to include
impl-associated consts (owned by S, name K) — a deliberate scope decision; record as P2 semantics
(gap vs docs) rather than a fix.

## 5. Confirmed-correct constructs (probes w5a1..w5a21)

- shadowing: let/param/for/match/closure/nested-closure non-callable binders suppress the call
  (w5a15); callable binders (fn-ptr param, Fn generic bound, closure let, typed fn let,
  `let g = foo`) keep it; `let x = x()` init keeps the call; imported-name claim dropped for a
  shadowed value call (w5a15 "shadow imported fn" → no uses/calls claim); `let-init same name`
  kept (w5a1).
- const/static typed receivers resolve (`X.m()` → `Foo::m` recv Foo) (w5a1).
- glob re-export from inline module expands (exports X/f + reExports) (w5a7).
- contains dedupe verified (single `S->r`) (w5a1).
- raw idents at SYMBOL level canonical (`function:fn`, `struct:struct`, property `type`,
  method `try`), and bare call `r#fn()` → `calls f->fn`; but see R-01/06 for edge boundaries.
- enum variant visibility inherits enum (w5a3: PubE→public, PrivE→private).
- extern static `isDeclaration` set (w5a3: errno(decl); MINE no).
- attribute markers by attribute name (w5a3 patterns `Deprecated API` not for `#[allow(deprecated)]`).
- trait default method bodies emit calls/references under trait method (w5a2 `calls:d->helper`);
  blanket `impl<T: T> T for T` emits implements `anonymous_impl->T`; `Self::CONST` produces no
  uses (see R-05); const generics, unsafe/async blocks, `?`, if/while let, for over &Vec/iter,
  match `ref` ergonomics, closure capturing self, vec!/println!/format!/include_str!/env!/concat!
  args (call edges + uses reads), cfg(test) module, `use super::*`, pub(crate) use, macro_rules
  invocation, derive path args (serde::Serialize → Serialize + Debug/Clone ns) all correct.
- `#[cfg(test)]` items published (WONTFIX ruling stands).
- `include!` part_of emitted; include_str/env/concat emit calls + claim (no part_of, correct).

## 6. Claims / arbiter safety

No claim that could be refuted by the wave-4 additions found:
- shadowed value-call claims: `allowImportedName/allowPrelude` are false for shadowed value calls
  (`!shadowedValueCall` 6772-6773) — probe w5a15 "shadow imported fn" emits no claim; a shadowed
  name bound to a callable keeps the edge but drops the item claim (no importedName on it).
- const/static receiver rows: `receiverType` is only set after `publishQualifiedCallTargets`
  matched a declared `<Type>::<member>` key (R-04 false-positive case aside, which is a wrong
  *target* re-spell not a claim); no `importedName`/`packageScope` added.
- glob re-export claims: exports for inline-module public names carry no foreign claim; named
  re-export keeps `importedName` verified (`use m::X`).
- extFAIL/bindFAIL/causeFAIL stay 0 on the wave-4 arm; no new claim class added.

## 7. Differential parity

- `--lang rust --sample 25 --no-batch`: ripgrep 25 files 1,691 edges MISSING=0 unexplained=0;
  cargo 25 files 1,234 edges MISSING=0 unexplained=0 (`.tmp-probes/w5a-diff.log`).
- Oracle mirrors R-01 shadowing (differential.ts:20916+), including callable-type, generic bound
  and let-init; `r#` canonicalisation is not mirrored at the call/uses target spelling, but both
  sides derive from the same tree text so the residual is invisible to the differential (R-11).
  No rows to report beyond that.

## Probe index

| File | Covers |
|---|---|
| `w5a1.mts` | wave-4 fixes: shadowing, let-init, callable value, static/const receivers, glob, contains, raw ident, enum vis, extern static, attr |
| `w5a2.mts` | trait default bodies, blanket impl, dyn trait, Self::CONST, const generics, unsafe/async, ?, let, for, ref ergonomics, closure self, macros, cfg(test), use globs, pub(crate) use, macro_rules, derive paths |
| `w5a3.mts` | assoc const reads, raw idents everywhere, visibility, extern static, attribute markers, macro_export, include!, include_str |
| `w5a4.mts`/`w5a16.mts` | raw-ident edge boundaries (method/field/path/trait/impl target) |
| `w5a6.mts`/`w5a13.mts` | let-init / callable-initialiser heuristic false positives |
| `w5a7.mts` | glob re-export claims/metadata |
| `w5a8.mts`/`w5a11.mts`/`w5a20.mts`/`w5a26.mts` | raw-ident corpus census (55 files; 31 raw edges; 12 mismatched targets) |
| `w5a15.mts` | shadowing regression matrix after wave-4 |
| `w5a17.mts`/`w5a18.mts`/`w5a21.mts` | where/generic bounds, qualified leaves, dyn receiver |
| `w5a19.mts` | static/const receiver shadowing false positive |
| `w5a-diff.log` | differential 25-sample |
