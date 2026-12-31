# Rust lane — Wave 4 Pass C: symbol/construct gaps + performance + docs/declaration truth

Worktree: `/home/ishaq2321/mcp/backbencher-brain/.agents/worktrees/rust-wave4-2026-12-29`
(branch `rust-wave4-2026-12-29`, base main `259404050`; reviewed at HEAD `ef2ddd18f` with
`git status` clean on src). Date: 2026-12-29. Read-only: no source edits; probes under
`.tmp-probes/probe-w4c-*.mts`. Fixtures baseline — `npx tsx script/m14/run-fixtures.ts --lang rust`
→ **45/45 pass, all fixtures pass** (confirmed at HEAD).

IDs: `RUST-W4-S-NN` (symbols), `RUST-W4-P-NN` (performance), `RUST-W4-D-NN` (docs/declaration).

---

## Summary

| ID | Sev | Area | Finding |
|---|---|---|---|
| RUST-W4-S-01 | **P1** | symbols/imports | A Rust **raw identifier keeps its `r#` prefix in symbols and exports** (`fn r#foo() -> r#foo`), but a call/read spelled the *other* way is published with the plain spelling: `fn r#foo() {}` + `fn caller() { foo(); }` emits `calls caller -> foo` (a name no symbol carries); `fn foo() {}` + `r#foo()` emits `calls caller -> r#foo` (same). 176 `r#` occurrences in 55 of 2,530 corpus `.rs` files. One spelling must be canonical (the spec rules the prefix is kept — so the call side must normalise `foo`→`r#foo` when a `r#`-named same-file declaration exists). |
| RUST-W4-S-02 | **P1** | symbols/visibility | **Enum variants report `visibility: "private"`** while Rust makes every variant as public as the enum (`pub enum Status { Active }` → `Status` public, `Active` private). `EnumMember` has no `visibilityOf`/`applyItemSurface` call at `real-rust-analyzer.ts:1584`; a consumer reading `visibility` to decide exported surface sees an unexported variant. |
| RUST-W4-S-03 | **P1** | symbols/declaration | **`extern "C" { pub static errno: i32; }` publishes a symbol with NO `isDeclaration` flag**, while the sibling `pub fn strlen` does carry it (`:4614`). Doc line 507 and the spec (RUST-D43) say "the symbol (marked `isDeclaration`) stays so calls still resolve" for *both*. Probe: `strlen` `{isDeclaration:true}`, `errno` `{isDeclaration:false}`. `handleVariable` (`:6051`) never sets `isDeclaration`; `insideExternBlock` is only consulted for the export gate. |
| RUST-W4-S-04 | **P2** | symbols/cfg | `#[cfg(test)]` items are published like normal items: `#[cfg(test)] pub fn gated() {}` emits a public function, an `exports (file) -> gated` row and `metadata.patterns: ["Testing"]`; 383 `#[cfg(test)]` attrs in 208 corpus files, 1 corpus file has `#[cfg(test)] pub fn`. The analyzer has no notion of cfg-gating, so test-only code inflates the exported surface and the symbol graph. (Doc does not currently claim gating; this is a completeness/claim question, not a doc contradiction.) |
| RUST-W4-S-05 | **P2** | symbols/attributes | The four attribute-marker patterns scan **substring of the attribute text**, not the attribute marker: `#[allow(deprecated)]` → `"Deprecated API"`; `#[doc = "derives"]` → `"Derive Macros"`; `#[doc = "must_use"]` → `"Must Use"`; `#[serde(rename = "derive")]` → `"Derive Macros"`. Code `:3584-3599`: `text.includes("derive"|"must_use"|"deprecated"|"#[test]")`. Doc line 45 claims these "scan the attribute TEXT already extracted from the AST — never source text", true of the value, but the marker is matched anywhere in the attribute's arguments. |
| RUST-W4-P-01 | **P2** | performance | Stable, output-identical A/B (fresh trees per round, 60 cargo files, caches cleared per `analyze`): **caching `node.parent` per tree is the single biggest win** — 48.4 → 30.6 ms/file (≈37%); adding a `node.type` cache gives 23.7 ms (≈51%); adding `namedChild` from a cached array gives **15.8 ms/file (≈67%)**, with identical edge/symbol counts (`hash 1193277011` all arms). The wave-3 memo ranked `.type` first and `parent` fourth; on the merged tree `.parent` is the larger lever. Wrapper-call counter on `features.rs`: 781,599 `.type`, 205,581 `childCount`, 102,837 `child`, 84,798 `namedChild`, 68,215 `parent`, 1,314,252 total cheap wrapper calls. |
| RUST-W4-P-02 | **P3** | performance | Analyzer is ~10–20× parse on this box: fresh parse 60 cargo files ≈ 18.7 ms/file; analyze 60-file median ≈ 51–127 ms/file (load-dependent). The eight whole-tree passes measured via prototype wrapping sum to **22.4%** of analyze time (`collectFunctionBindings 135`, `extractRustDeclaredTypeRefs 118`, `emitRustModuleSurface 106`, `collectLocalReceiverTypes 90`, `emitRustTraitOverrides 82`, `collectUseBindings 78`, `collectValueOwners 70`, `collectFunctionItems 69` ms over 60 files = 748 ms of 3,339 ms), so the main DFS + `handleIdentifierRead` own the rest. Two unlisted whole-tree walks exist beyond the doc's list (`walkAmb` at `:1316` for `typeNameAmbiguous`, `walkShapes` at `:1375` for tuple-shape scopes) — doc 298-305 names seven passes. |
| RUST-W4-P-03 | **P3** | performance | `hasAncestor` is called 70,110 times on the 60-file sample (1,169/file) with 733,185 parent steps and **0 cache hits** (every (node, types) pair is asked once), so memoizing `hasAncestor` alone buys nothing; only caching the `.parent` getter itself does. `handleIdentifierRead` inclusive 2,482 ms / `hasAncestor` 1,961 ms (prototype-wrapped, 60 files, load-contended). |
| RUST-W4-D-01 | **P1** | docs/regex | The analyzer **has a regex literal at HEAD** since wave-4 commit `ef2ddd18f`: `real-rust-analyzer.ts:6363` `/\bfn\s*\(|\bFn(Mut|Once)?\b/.test(tyText)` (added for RUST-W4-R-01 callable-param check). `docs/analyzers/rust.md:233` says "**0 regex literals at HEAD** … has no `real-rust-analyzer.ts` row"; the analyzer header at `:97` says "the lane keeps zero regex literals"; `npx tsx script/m12/verify-regex-census.ts` **FAILS** (exit 1): `MISSING real-rust-analyzer.ts:6363:/\bfn\s*\(|\bFn(Mut|Once)?\b/`. The regex census artifact still shows only ruby (`totalRegexUsages: 4`). `script/tools/verify-regex-policy.ts` still passes because it scans only tool sources. |
| RUST-W4-D-02 | **P2** | docs/declaration | `validation/m14/instruments/rust/incoming-declaration.json` is still the **wave-3 arm** (327,159 edges; calls 180,486; uses 23,040; contains 26,258; references 40,384), and its 14 `causeRulings.__byKind[*].source` names `.tmp-probes-w3-gate5.log`, a **tracked-status-0 scratch file that exists only in the wave-3 worktree**. Its `causeRulings` prose is stale against its own closure: `uses.what` says "27,717 edges" vs closure edges 23,040; `calls.what` says 52,694 resolved / 26,796 unresolved vs closure 52,782 / 26,899; `contains.what` says 22,503 vs 26,258; `references.what` says 39,278 vs 40,384; `exports` 6,183 vs 6,210; `instantiates` 6,149 etc. Docs (`rust.md:358-380, 567-579`) still headline the 2026-11-27 arm (327,761) as CURRENT while the declaration is the wave-3 arm (327,159). |
| RUST-W4-D-03 | **P3** | docs | `docs/analyzers/rust.md:1270` says **43 fixtures**; there are **45** `.rs` fixtures on disk and 45/45 pass, while `rust.md:286` and the wave-4 ledger say 45, and `:1070-1078` still say "34 fixtures / 35 fixtures, 45/47 mutants" as the "current at HEAD" block. Three different counts in one page. Rust mutant registry count is 47 (`grep 'language: "rust"' script/m14/mutate-analyzer.ts` = 47; id `rust/` = 47). |
| RUST-W4-D-04 | **P3** | docs | `docs/analyzers/rust.md:46` claims syntax errors are "**counted in `parseErrors`**"; no such field exists anywhere (`grep -rn parseErrors src/ast src/brain` = 0 hits). The analyzer writes `metadata.errors` (`:1411`) and `engine.parseFile` returns `errors:[...]`; a probe of a broken file has `parseErrors: undefined` and `metadata.errors.length=1`. `:321` "parseErrors: 0" is a metric of some M12 artifact, not this analyzer's field. |
| RUST-W4-D-05 | **P3** | docs/declaration | Declaration prose says "**15 rulings** cover 140,489 of 140,489" (`rust.md:1532`) and 140,489 is also written at `:1464,1519,1531`; the declaration's `causeRulings` has **14 cause keys** (sum 138,462 = the current wave-3 arm residual 109,160 + 29,302) and `__byKind` has 14 kinds. `:1465` says `__byKind` sums to 327,761 — the 2026-11-27 arm — while the file's `__byKind.calls.count` is 180,486 with the wave-3 closure total 327,159. The round-8 clause-3 numbers are a different arm from the file they describe. |

---

## 1. Symbols — evidence

### RUST-W4-S-01 — raw identifiers split between declaration and reference

Probe `.tmp-probes/probe-w4c-raw.mts`, `probe-w4c-raw3.mts`:

```
fn r#foo() {}            -> symbols ['r#foo','caller'];  calls caller -> foo
fn foo() {} + r#foo()    -> calls caller -> r#foo
struct r#Bar; f(b: r#Bar) -> references f -> r#Bar   (type side keeps r#)
struct r#Bar; let b = r#Bar -> uses f -> r#Bar
```

The call/read path uses the identifier's node text verbatim (`handleCallExpression` target/qualified,
`handleIdentifierRead` `const name = node.text` at `:5756`), and `r#foo` vs `foo` are two different
strings. The spec (`rust-completeness.json` raw-identifier ruling) decides the prefix is KEPT on the
symbol and every target — so `foo()` referring to a file-declared `r#foo` currently publishes an edge
to a non-existent spelling that never resolves. Corpus measurement: 176 raw-ident occurrences in 55 of
2,530 files. Fix: one normaliser (`canonicalRustIdent(name, declarations)` — when the file declares
`r#x`, map bare `x` to `r#x` at edge emission; when a bare declaration exists, strip `r#`). Apply in
`handleCallExpression` and `handleIdentifierRead` (and to `uses`/`references` targets).

### RUST-W4-S-02 — enum variant visibility

Probe `.tmp-probes/probe-w4c-sym3.mts` / `probe-w4c-enumvis.mts`:

```
pub enum Status { Active, Inactive }
  Status enum  visibility public
  Active enum_member visibility private
  Inactive enum_member visibility private
```

Rust: every variant of a `pub` enum is reachable as `Status::Active` (fields of a variant obey their
own visibility; the **variant** is as public as the enum). The emitter at `:1584` creates the
EnumMember with `createSymbol` (default `"private"`) and never calls `applyItemSurface`/`visibilityOf`;
the payload fields DO get `visibilityOf(fd)` at `:1599`. Fix: inherit the enum's visibility
(`sym.visibility = parent.visibility`) for variants. Cross-check: spec's symbol contract says
"enums → enum (variants → enum_member)" without a visibility claim, so this is a missing rule rather
than a contradiction; other lanes don't rely on Rust variant visibility, so a fixture is needed.

### RUST-W4-S-03 — extern-block `static` lacks `isDeclaration`

Probe `.tmp-probes/probe-w4c-sym9.mts` / `probe-w4c-sym4.mts`:

```
extern "C" { pub fn strlen(...); pub static errno: i32; static mut ERR: i32; }
  strlen: {isDeclaration: true}
  errno:  {isDeclaration: false}     <- doc 507 says the symbol is marked isDeclaration
  ERR:    {isDeclaration: false}
```

`handleVariable` (`:6051`) has an `insideExternBlock` check ONLY in the export gate at the bottom
(`this.insideExternBlock(node)` at `:6109`), and never adds `isDeclaration`; `handleFunction` sets
`isDeclaration` only for `function_signature_item` (`:4614`), which happens to cover extern fns. The
declaration table's RUST-D43 row and doc line 507 both say the *symbol* is marked, so this is a
false docs/implementation claim for `static` (0 such `pub` sites on the admitted corpus, so a
fixture-only pin). Fix: in `handleVariable`, add `...(node.type === "static_item" && this.insideExternBlock(node) ? { isDeclaration: true } : {})` to the extraMetadata (and consider `export_name`/`link_name` preservation).

### RUST-W4-S-04 — cfg(test) gating is not modelled

Probes `.tmp-probes/probe-w4c-cfg.mts`, `probe-w4c-cfg2.mts`:

```
#[cfg(test)] mod tests { pub fn helper() {} }  -> symbols tests(module), helper(function, owner tests, public)
#[cfg(test)] pub fn gated() {}                  -> symbols gated(public); exports (file)->gated; patterns ["Testing"]
```

383 `#[cfg(test)]` attributes across 208 of 2,530 corpus files; 1 file has `#[cfg(test)] pub fn`.
The analyzer publishes the items, so `exports` and the graph include test-only functions. The docs do
not claim gating today; this is a completeness/scope gap worth an explicit ruling rather than
silence. Fix (if adopted): when an item's preceding attribute block carries `#[cfg(test)]`, tag
`metadata.cfgTest: true` (and exempt from `exports` / keep the symbol). If ruled out, record that in
`rust-completeness.json` and `rust.md`'s Unsupported section.

### RUST-W4-S-05 — attribute-marker patterns match substring of arguments

Probe `.tmp-probes/probe-w4c-patterns.mts`:

```
#[allow(deprecated)] fn f() {}        -> patterns ["Deprecated API"]
#[doc = "derives"] pub struct S;      -> patterns ["Derive Macros"]
#[serde(rename = "derive")] struct S; -> patterns ["Derive Macros"]
#[doc = "must_use"] fn f() {}         -> patterns ["Must Use"]
```

`real-rust-analyzer.ts:3584-3599` uses `text.includes("deprecated")`, `text.includes("derive")`,
`text.includes("must_use")` on the whole attribute-item text, so a *string argument* or an unrelated
attribute's text produces a complexity-pattern false positive. Doc line 45 says they "scan the
attribute TEXT … never source text" — which is true of the source, but the claim implies the marker
is read as the attribute name. Fix: read the attribute's path/name node (the `attribute`'s
`path`/first identifier) and compare the name (as `ROUTE_VERBS`/`routeVerbOf` already do), not
`text.includes`.

### Constructs confirmed CORRECT (probe-verified)

| Construct | Result |
|---|---|
| closures (params no symbols, field access resolves) | ✔ `probe-w4c-sym1` |
| `impl`/`trait`/`mod`/`const` inside fn bodies | ✔ symbols emitted with owner = fn |
| associated consts / associated types in trait and impl | ✔ variable/type, owner T / u32 |
| `extern crate` / `use` in fns | ✔ imports rows; `extern crate` alias-aware |
| `macro_rules` in module, `#[macro_export]` in module | ✔ macro symbols, export |
| tuple-struct fields / enum variant fields | ✔ properties with tupleIndex / vis |
| doc comments on struct/field/variant/impl/mod/const/type/macro | ✔ docstring |
| `#[doc(hidden)]` attribute | ✔ emitted as decorates (builtin) and public symbol (hidden marker not filtered — see note) |
| ranges: multiline struct/impl/fn | ✔ endLine = closing line (never +1) |
| raw idents as DECLARATIONS | ✔ `r#foo`, `r#struct::r#impl`, `fqn r#struct::m` |
| `dyn Trait` / `impl Trait` args+returns / `for<'a>` HRTB | ✔ references to T/Fn/Clone etc. |
| lifetimes as symbols | ✔ not symbols (correct); no `uses` for lifetime ids |
| const generics | ✔ `genericParameters` `<const N: usize>`, no fake `references N` |
| generics on impls / default type params | ✔ stored raw text in `genericParameters`; impl bound `references Tr` |
| `#[cfg_attr]` / `#[cfg(test)]` attributes | ✔ decorates emitted (but see S-04) |
| error recovery: broken fn still yields fn symbols; `metadata.errors` populated | ✔ (doc field name wrong — D-04) |

Note on `#[doc(hidden)]`: `pub fn hidden()` stays a public symbol and an export — arguably fine
(visibility is `pub`), but a doc-hidden item's "public API" claim is open. Not filed separately.

---

## 2. Performance — methodology and measurements

All probes under `.tmp-probes/probe-w4c-*.mts`; Node (tsx), 8-core box, load varied, so A/B was
**interleaved per round** and compared as medians of per-file times. Sample: `files.slice(120,180)`
of `cargo/**/*.rs` (60 files, 672,507 bytes total, median 3,870 bytes) — same slice shape the wave-3
memo used. No source changes; caches injected on `web-tree-sitter` `Node.prototype` and cleared at
every `analyze` entry (`.tmp-probes/probe-w4c-ab-fresh.mts`), output **hash identical**
(`2099277305` across all arms; `probe-w4c-ab-clean` hash `1193277011` identical).

### 2.1 Baseline (fresh trees, 60 cargo files)

```
parse (tree-sitter, 60 files)        18.66 ms/file   (probe-w4c-perf)
analyze (warm, same trees)           median 48–60 ms/file, min 19–22 ms/file depending on load
whole-tree pass sum                  748 ms / 3,339 ms = 22.4% of analyze (probe-w4c-final)
```

Wrapper-call counters on the 136 KB `features.rs` (probe-w4c-wrap): `.type` 781,599; `childCount`
205,581; `namedChildCount` 105,301; `child` 102,837; `namedChild` 84,798; `parent` 68,215;
`childForFieldName` 5,750; `childForFieldId` 5,699; `.text` 7,001. (Confirms wave-3's counters.)

### 2.2 A/B: the three low-risk wins (all output-identical)

| Arm | ms/file (median of 4 interleaved rounds) | gain | risk |
|---|---:|---:|---|
| baseline | 48.4 | — | — |
| `type` cached per tree id | 46.2 | 4.5% | low |
| `parent` cached per tree id | **30.6** | **36.8%** | low |
| `type` + `parent` | 23.7 | 51.0% | low |
| `type` + `parent` + `namedChild` from cached `namedChildren` | **15.8** | **67.4%** | low-medium |

Fresh-tree second run (`probe-w4c-ab-fresh`): baseline 59.8 → type 48.1 → parent 31.1 →
type+parent 22.4 → all 16.7 ms/file; same ordering. Counter-run `probe-w4c-ab` (no cache reset)
showed the same direction (50.5 → 42.4 / 43.5 / 35.1).

**Mapping to code** (no edits applied):
1. **`node.parent` cache** — every `parent` read goes through the getter; `hasAncestor` alone reads
   `parent` 733,185 times in 60 files (probe-w4c-ancestors), and `enclosingMods` / `useBoundInScope`
   / `resolutionClaimFor` climb too. A `Map<node.id, parent>` (id is unique per tree and stable;
   verify map cleared per tree) turns 62-plus climb sites into a JS map hit. **Expected ~35–40%**.
   This reverses wave-3's ranking ("`parent` is #4"): on the merged tree `parent` is the biggest
   single lever, because the whole-tree passes and read guard chains climb far more than the profile
   frames showed.
2. **`node.type` cache** — same id-keyed map; the analyzer calls `.type` 360 places and ~12× per node
   (`probe-w4c-micro`: direct `.type` 12.7 ms vs `Map<id>` 3.9 ms vs WeakMap 2.8 ms for 12 passes
   over 6,886 nodes). **Expected ~4–8% alone**, ~15% combined with `parent` (measured 51% total).
3. **`namedChild(i)` → cached `namedChildren`** — `namedChild` currently calls
   `_ts_node_named_child_wasm` per child (log(n)+marshal); `namedChildren` builds the whole array
   once and caches it on the wrapper (`node_modules/web-tree-sitter/tree-sitter.js:816-858,684-694`).
   Probe `probe-w4c-micro`: `namedChildCount+namedChild` loop 71.0 ms vs `namedChildren` once
   1.4 ms for 8,450 nodes × 12 passes; full-analyze gain **~16% alone, 67% when combined with
   type+parent**. Risk: medium — `namedChildren` includes only named nodes (same as `namedChild`),
   and caching on the wrapper is safe because web-tree-sitter already memoises `_namedChildren`;
   just make `namedChild(i)` read `this.namedChildren[i]` (or rewrite the 118 loop sites to use
   `node.namedChildren` once). Note: `child(i)`/`childCount` are only used 4 times, low value.

**Not a win** (measured): `childForFieldName` field-id memoisation (`probe-w4c-ab2`, noisy and
neutral); `hasAncestor` memo (0 cache hits — see P-03); ancestor-chain arrays (wave-3 already
reverted for the same reason).

### RUST-W4-P-02 — pass costs and unlisted walks

`probe-w4c-passes` / `probe-w4c-final` prototype-wrapping of the eight named passes over 60 files:
`collectFunctionBindings 135, extractRustDeclaredTypeRefs 118, emitRustModuleSurface 106,
collectLocalReceiverTypes 90, emitRustTraitOverrides 82, collectUseBindings 78, collectValueOwners 70,
collectFunctionItems 69 ms` = 748 / 3,339 = 22.4%. Two whole-tree walks are **not** in the doc's
list (`rust.md:298-305` names seven): `walkAmb` (inside `typeNameAmbiguous` closure, `:1316`) and
`walkShapes` (tuple-shape scopes, `:1375`), both on every analyze — plus the main DFS still calls
`handleIdentifierRead` per identifier (2,482 ms inclusive per prototype-wrapped run). So the
doc's "a bounded set of whole-tree passes (use bindings, value owners, …)" undercounts by two and
the "each O(nodes)" claim is true but the constant is ~10 traversals.

### RUST-W4-P-03 — hasAncestor cache is useless; cache `parent` instead

`probe-w4c-ancestors` and `probe-w4c-hasanc`: 70,110 `hasAncestor` calls / 60 files, 733,185 parent
steps, unique (node,types,stop) keys = 70,110 → **0% hit rate**. Memoizing results gains nothing;
the cost is the `.parent` getter. That is P-01 win #1.

---

## 3. Docs / declaration truth


> **Working-tree note (2026-12-29 07:14, after this report was first written).** While this
> review was in flight the lead's uncommitted edit to `src/ast/real-rust-analyzer.ts`
> expanded the same callable-parameter check and now carries **three more** regex
> constructs at `:6395` `/<fn…/`, `:6398` `/^[A-Za-z_][A-Za-z0-9_]*$/` and
> `:6400` `new RegExp(\`\\b${tyText.trim()}\\s*:\\s*[^,;{]*\\bFn(Mut|Once)?\\b\`)`
> (the last compiles SOURCE TEXT into a RegExp — a further defect: user-controlled
> backtracking surface and no zero-regex invariant). `verify-regex-census` now reports
> 4 PENDING + 1 MISSING. The recommendation below applies to all four: replace with the
> existing `hasBareWord` / code-point helpers; do not add `new RegExp` on source text.
### RUST-W4-D-01 — regex invariant broken by wave-4 commit

`src/ast/real-rust-analyzer.ts:6363`:
`if (/\bfn\s*\(|\bFn(Mut|Once)?\b/.test(tyText)) callableParam = true` — introduced in
`ef2ddd18f` ("bare-callee shadowing…") with no regex removal. Evidence:
`npx tsx script/m12/verify-regex-census.ts` → exit 1, `census entries: 4 | HEAD scan: 5`, `MISSING
real-rust-analyzer.ts:6363:/\bfn\s*\(|\bFn(Mut|Once)?\b/`. `docs/analyzers/rust.md:233-235`
("0 regex literals at HEAD … no real-rust-analyzer.ts row") and `:97` ("keeps zero regex literals")
are now false; `validation/m12/results/regex-census.json` still lists only ruby (4). The regex is
also unnecessary: the same code already does `String(ty.text)` and the helpers `hasBareWord` (already
in the file, :80) / a code-point scan can replace it (check `fn(` prefix or `Fn`/`FnMut`/`FnOnce`
word). Fix: replace with `hasBareWord(tyText, "fn") ...` style or `tyText.includes("fn(") ||
tyText.includes(" fn(")`-free char scan (lane has zero-regex helpers), then regenerate the census
artifact if it is meant to include rust.

### RUST-W4-D-02 — declaration and docs are the wave-3 arm, on a scratch log

`validation/m14/instruments/rust/incoming-declaration.json`:
- closure totals: calls 180,486, uses 23,040, contains 26,258, references 40,384, exports 6,210,
  extends 30, implements 1,901, overrides 2,910, instantiates 6,149, decorates 14,912, mixes_in
  11,129, part_of 3 → **327,159** (wave-3 arm at `.tmp-probes-w3-gate5.log`).
- `causeRulings.__byKind[*].source` = `.tmp-probes-w3-gate5.log`, **14 occurrences**. That file is
  `git ls-files`-absent (0) and lives only in the wave-3 worktree (`ls -l` 30,129 bytes, Dec 29
  02:21). The declaration's own `meta.instrument` promises "single whole-population measurement"; the
  numbers are not reproducible from a tracked artifact.
- `causeRulings[*].what` prose is stale against the SAME file's closures: `uses.what` "27,717 edges"
  vs closure edges 23,040; `calls.what` "52,694 resolved, 26,796 unresolved" vs closure 52,782 /
  26,899; `contains.what` "(22,503/22,503, 15,663 by tie-break)" vs closure 26,258; `references.what`
  "39,278 edges" vs 40,384; `exports` 6,183 vs 6,210; `instantiates` 6,149? (instantiates same 6,149,
  but resolved 4,524 vs closure 4,524 ok — the others differ); `decorates` 15,930 vs 14,912;
  `mixes_in` 11,176 vs 11,129. This is the exact class RUST-C-04/W3-R-07 refreshed once and the
  wave-4 commit re-created by changing the arm without regenerating the declaration. Fix:
  regenerate the declaration from a **tracked** arm log (like `validation/m14/measurements/rust-arm-2026-11-28-final.log`)
  with the wave-3/4 arm; or refresh the prose counts from the file's own closure (the generator is
  `script/m14/rust-declaration.ts`).

Docs: `rust.md:358-380` headed "CURRENT — the 2026-11-27 final-review arm (2,532 .rs files)" with
TOTAL 327,761 and `:567-579` table; `RUST-STATE.md:21-27,46` says the 2026-11-28 table is "THE
CURRENT STATE" 327,761. The declaration is 327,159 (after wave-3 receiver/lifetime fixes and the
`uses` 23,040). A wave-4 reader gets two different "current" numbers from two tracked files and no
arm log on disk for either at HEAD (`rust-arm-2026-11-28-final.log` is tracked? — see D-05 note).

### RUST-W4-D-03 — fixture/mutant counts disagree within one page

`docs/analyzers/rust.md`: `:1270` "43 fixtures"; `:286` "45-fixture suite"; `:1070-1078` "34
fixtures", then "35 fixtures… 45/47 mutants" labelled "current at HEAD 2026-11-03" — kept as history,
but `:1270` is not labelled history. On disk 45 `.rs` fixtures in `validation/m14/fixtures/rust/`,
45/45 pass; 47 rust mutants registered. Fix: set `:1270` to 45 and fold the historical block under
a clearly dated "history" heading (or delete the duplicate counts).

### RUST-W4-D-04 — `parseErrors` field does not exist

`docs/analyzers/rust.md:46`: "ERROR/missing nodes surfaced as warnings; counted in `parseErrors`".
`grep -rn "parseErrors" src/ast src/brain` → no hits; probe `probe-w4c-err2`: broken file →
`r.parseErrors === undefined`, `r.metadata.errors[0]` present, `r.errors` two warnings. `:321`
"parseErrors: 0" is an M12 differential metric, not a field of this analyzer. Fix: say "counted in
`metadata.errors` (mirrored in `ParseResult.errors`)".

### RUST-W4-D-05 — clause-3 numbers vs declaration

`rust.md:1464` "`causeRulings` … (sums to 140,489)"; `:1519-1520` residual 140,489; `:1532` "**15
rulings** cover 140,489 of 140,489"; `:1523` "Rust's `bindOK` is 9,899"; `:1465` "`__byKind` …
(sums to 327,761)". The declaration file at HEAD has 14 cause keys summing to **138,462** (= wave-3
`ambDecl` 109,160 + `unresolved` 29,302), 14 `__byKind` keys summing to **327,159**, and `bindOK`
sum 9,556. The round-8 (2026-12-05) numbers describe a different arm (327,761 / 140,489) that no
longer matches the file the page says they are read from. Fix: either regenerate the round-8 block
from the current declaration or explicitly label it "round-8 arm (2026-12-05), superseded by the
wave-3 declaration — see `incoming-declaration.json`", and avoid "15 rulings" when the file has 14
cause keys.

---

## 4. Suggested fix order (least risk first)

1. **RUST-W4-D-01 (P1)** — one-line fix in `:6363` (remove the regex; use existing zero-regex
   helpers), plus `verify-regex-census` green. No output change.
2. **RUST-W4-S-03 (P1)** — add `isDeclaration` to extern-block statics in `handleVariable` (one
   `...(insideExternBlock ? { isDeclaration: true } : {})`), doc 507 then true. Output change only adds
   metadata on extern statics.
3. **RUST-W4-S-02 (P2)** — enum variant visibility inherits the enum's; fixture pin.
4. **RUST-W4-S-01 (P1)** — raw-ident canonicalisation at call/read target emission; fixture pin
   (`fn r#foo`, `foo()`, and the reverse).
5. **RUST-W4-P-01 (P2)** — implement the id-keyed `parent` + `type` cache and `namedChild` from
   `namedChildren` in the analyzer (or the shared `Node` accessor helper), clear per `analyze`;
   expect 50–65% wall reduction on the measured slice with identical output; run the 45 fixtures and
   the 60-file differential (MISSING/unexplained 0) before/after.
6. **RUST-W4-D-02/D-05 (P2)** — regenerate `incoming-declaration.json` from a tracked wave-3/4 arm,
   refresh its `what` prose, and relabel the docs' CURRENT arm.
7. Remaining (P2/P3): S-04 cfg gating ruling, S-05 attribute-name match, D-03/D-04 wording.

---

## Probe index (kept under `.tmp-probes/`)

| file | what it shows |
|---|---|
| `probe-w4c-sym1…sym12.mts` | symbol probes: closures, nested impl/trait/mod/const, assoc items, raw idents, extern crate, macro_rules, generics/lifetimes/HRTB/const generics, ranges, cfg, doc hidden, multi-line, typed extern fns |
| `probe-w4c-raw.mts`, `probe-w4c-raw2.mts`, `probe-w4c-raw3.mts` | raw-identifier reference spelling split (S-01) |
| `probe-w4c-enumvis.mts` | enum variant visibility (S-02) |
| `probe-w4c-sym9.mts`, `probe-w4c-sym4.mts` | extern static `isDeclaration` (S-03) |
| `probe-w4c-cfg.mts`, `probe-w4c-cfg2.mts` | `#[cfg(test)]` symbols/exports/pattern (S-04) |
| `probe-w4c-patterns.mts` | attribute-marker false positives (S-05) |
| `probe-w4c-wrap.mts` | wrapper-call counters on features.rs (P-01) |
| `probe-w4c-perf.mts`, `probe-w4c-final.mts` | parse vs analyze baseline; pass times (P-01/P-02) |
| `probe-w4c-ab-fresh.mts`, `probe-w4c-ab-clean.mts`, `probe-w4c-ab.mts` | interleaved A/B of node caches, output-identical (P-01) |
| `probe-w4c-micro.mts`, `probe-w4c-typebench.mts` | per-access micro-bench (P-01) |
| `probe-w4c-ancestors.mts`, `probe-w4c-hasanc.mts` | hasAncestor calls/steps/hit-rate; parent reads (P-02/P-03) |
| `probe-w4c-err.mts`, `probe-w4c-err2.mts` | `parseErrors` absent; `metadata.errors`/`errors` present (D-04) |
| `probe-w4c-route.mts`, `probe-w4c-ffi.mts`, `probe-w4c-clientvars.mts` | wave-4 cross-language fixes already in-tree (route verbs, ffiExportName, client var scoping) — re-confirmed |
