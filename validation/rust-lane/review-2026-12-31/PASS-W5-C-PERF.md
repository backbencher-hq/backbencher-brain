# Rust lane — Wave 5 Pass C: performance, symbols, docs/declaration truth, gates

Worktree: `/home/ishaq2321/mcp/backbencher-brain/.agents/worktrees/rust-wave5-2026-12-31`
(branch `rust-wave5-2026-12-31`, base main `3eedca9df`; reviewed at HEAD `d060c113b` /
`9c7621933`, plus the uncommitted working-tree edits listed per finding). Date: 2026-12-31.
Read-only: no source edits by this pass; probes under `.tmp-probes/probe-w5c-*.mts`.

IDs: `RUST-W5-P-NN` (performance), `RUST-W5-S-NN` (symbols), `RUST-W5-D-NN` (docs/declaration),
`RUST-W5-G-NN` (gates).

---

## Summary

| ID | Sev | Area | Finding |
|---|---|---|---|
| RUST-W5-P-01 | **P2** | perf | **Per-analyzer caching WITHOUT patching Node.prototype is achievable and cheap.** Wrapper identity is NOT stable (`namedChild(0)` twice returns two objects; a `WeakMap` keyed on the wrapper misses), but `node.id` is stable and unique per tree (6,886 nodes → 6,886 distinct ids on features.rs; no cross-tree reuse while trees are live). A per-analyze prepass building `Map<id,type>` + `Map<id,parent>` via one `namedChildren` DFS costs **15.3 ms/file** on the 60-file sample, and an A/B with caches cleared per analyze is **15–17% faster** for `.type` alone (48.2 vs 60.4), **~43%** for `.parent` alone (34.3), **~60%** for type+parent (24.4), **~73%** with `namedChild` from the cached array (16.6) — identical output hash `-886952840` on all arms. The prepass must be wired into the analyzer's read sites (or a per-analyze accessor), not into `Node.prototype`. |
| RUST-W5-P-02 | **P2** | perf | The remaining per-call cost is concentrated: `handleCallExpression` inclusive is **11.5%** of analyze time (2,208 ms / 19,121 ms over 30 cargo files; 1,781 calls). Its child walks run **100,231 `namedChild` + 100,621 `namedChildCount` calls** on one file (`features.rs`) — 55% of all `namedChild` calls in the analyze — because the RUST-W4-R-01 shadow block walks the enclosing function subtree (two full DFS walks: `cstack` at `:6551`, `st` at `:6594`) for every shadowed-looking bare call. Fix: compute the callable-binding set once per function (it is flow-insensitive already) instead of re-walking the function body per call site. Expected ~8–10% of analyze. |
| RUST-W5-P-03 | **P3** | perf | `hasAncestor` is 29–40% of analyze inclusive (2,315 ms of 7,948 ms over 20 files in the spilled rarified run) with 1,169 calls/file and 69,361 `.parent` reads on `features.rs` (47,864 from `hasAncestor` alone), **0% cache hit rate** (70,110 calls / 70,110 distinct keys). Memoizing hasAncestor results is useless; the parent getter is the cost, so P-01's id-keyed parent map addresses it directly. Also: the analyzer has 2 unlisted whole-tree walks (`walkAmb` closure for `typeNameAmbiguous` ~:1316 and `walkShapes` for tuple scopes ~:1375) beyond the 7 the docs list. |
| RUST-W5-P-04 | **P3** | perf | TreeCursor is NOT a viable replacement for the DFS on web-tree-sitter: a `TreeCursor` walk measured **7.7 ms** vs **6.7 ms** for the `namedChild` loop on features.rs (0.87×, slower). `namedChildren` once is 7.2 ms (≈ the loop). So the E-06 "TreeCursor rewrite" idea should be dropped in favour of (a) parent/type id caches and (b) `namedChild`-array access; pass fusion is the only other real lever (the 8 passes = 22.4% of analyze on the 60-file sample: 748/3339 ms). |
| RUST-W5-S-01 | **P2** | symbols | **Raw-identifier canonicalisation now strips the prefix at every symbol/edge, breaking the spec's ruling that `r#` is KEPT on symbols and targets.** Probe: `fn r#type() {}` → symbol named `type` (a bare Rust KEYWORD); `struct r#struct` → `struct`; `impl r#struct { fn r#match }` → owner `struct`, fqn `struct::match`; `mod r#mod` → `mod`; `const r#const` → `const`; `pub fn r#async` exports as `async`. The M60-C/F14 name-surface gate explicitly refuses bare keyword segments (`rustNameDefect`: "bare keyword segment `async` (only `r#async` can be written in source)") and the completeness spec rules "a raw identifier keeps its `r#` prefix on BOTH the symbol and everything that targets it". Probe of the gate's rule shows new R2 violations: `method "async"` and `calls/contains target "async"` on `ripgrep/crates/cli/src/process.rs`. (The working tree moved from canonicalising only reference sites to canonicalising all sites in `d060c113b`; the two requirements pull opposite ways: reference sites must match declaration spelling.) |
| RUST-W5-S-02 | **P2** | symbols | The wave-4 enum-variant visibility fix is correct in HEAD (`pub enum Status { Active }` → `Active` visibility `public`), and extern-block statics now carry `isDeclaration: true` (`ERRNO`, `ERR`). Re-verified: raw-ident calls (`r#type()` + `type()` both → `type` symbol after the canonicalisation), attribute-marker negatives (`#[allow(deprecated)]` → no "Deprecated API"; `#[doc="derives"]` → no "Derive Macros") all hold. No new symbol gap found in the grammar node survey (closures, nested impl/trait/mod/const, assoc consts/types, extern crate, fn-local use, macro_rules in impl/fn, variadic extern fn, const generics, default type params, HRTB, lifetimes, dyn/impl Trait all probe-correct). |
| RUST-W5-D-01 | **P2** | docs/declaration | `docs/analyzers/rust.md` **still labels the 2026-11-27 table as "CURRENT"** at `:360` while the arm at `:581` is the wave-4 arm and the declaration is a third set of numbers: declaration closures sum to **325,596 edges** (`calls 180,337`, `exports 6,242`, `contains 24,812`, `uses 23,040`), docs table says **325,533** (`calls 180,307`, `exports 6,209`, `uses 23,040`), and RUST-STATE still headlines **327,761**. Three "current" totals in three tracked files. The declaration's own 14 causeRulings counts sum to **138,371** (`ambDecl 109,062 + unresolved 29,309`) while the docs' clause-3 block says **138,343** (`109,054 + 29,289`) and "14 rulings cover 138,343". |
| RUST-W5-D-02 | **P2** | docs/declaration | The declaration is refreshed from a **scratch** log: all 14 `causeRulings.__byKind[*].source` = `.tmp-probes-w4-gate2.log`, which is untracked (`git ls-files` 0) and absent from the worktree. Meanwhile the wave-5 gate log `.tmp-probes-w5-gate0.log` exists (325,596 edges, residual 138,371) but the declaration was not refreshed from it. The `what` prose inside the declaration was NOT refreshed by the wave-4 arms: `calls.what` still says "180,486 edges, 52,694 resolved, 26,796 unresolved" (closure 180,337 / 52,727 / 26,893); `uses.what` says "27,717 edges" (closure 23,040); `contains.what` says "22,503/22,503, 15,663 by tie-break" (closure 24,812, 17,872); `exports.what` says 6,183/5,809 (closure 6,242/5,868); `decorates` 15,930 (14,912); `mixes_in` 11,176 (11,129); `imports` 13,495/2,071/9,986 (13,747/2,300/10,008); `references` 39,278 (40,384). |
| RUST-W5-D-03 | **P3** | docs | Stale prose/number residues not covered by the wave-4 doc fix: `:583-584` "unresolved 29,289 and extOK 45,091 → 45,605" is the wave-4 arm's extOK (45,859 in the same table); `:1525` "**Rust's `bindOK` is 9,899**" (table says 9,554); `:1469` "over-price clause 3 by 187,272" (that was checked = resolved+extOK+bindOK for the 327,761 arm — now 187,190); `:162` says the M60-C gate rejects `<Type>::impl` and `:643` describes the `r#impl` rename, but wave-5 now canonicalises `r#` everywhere EXCEPT the `impl` container (probe: `Bar::r#impl` kept) — the doc should say the container keeps `r#impl` while all other raw identifiers are canonicalised (or vice-versa once S-01 is decided). |
| RUST-W5-D-04 | **P3** | docs | `docs/analyzers/rust.md:233` "0 regex literals at HEAD" and the verified gate status are TRUE at HEAD again (`verify-regex-census` PASSED, 0 missing/stale; working-tree drift disclosed for 1 analyzer). The `:286` "45-fixture" and `:1272` "**45 fixtures**" are now consistent, and `:46` says `metadata.errors` (not the nonexistent `parseErrors`); only the historical `:323` `parseErrors: 0` metric remains (a differential-artifact metric name, not an analyzer field — harmless but confusing; propose "parse errors 0"). |
| RUST-W5-G-01 | **P1** | gates | **`npx tsx script/m14/verify-name-surface-924.ts` FAILS: rust 842 violations.** Two classes: (a) 56 `property "0"` symbols and 54 `contains -> "0"` targets — tuple-struct/enum-tuple-variant positional field symbols (RUST-A-11, wave-1 batch 9 `101874b1e`) use bare integers as names; the gate's R2 requires a Rust name path. (b) bare keyword segments after the wave-4/5 raw-ident canonicalisation (`method "async"`, `calls/contains target "async"` etc.) — e.g. `ripgrep/crates/cli/src/process.rs` `fn r#async` became `async`. This is the gate the docs (`:162`) cite as the reason `r#impl` exists, and it is currently red. |
| RUST-W5-G-02 | **INFO** | gates | Fixtures: **45/45 pass** (`run-fixtures.ts --lang rust`, twice). Regex census: **PASSED**. Differential `--lang rust --sample 25 --no-batch`: ripgrep 25/25 files, tree-truth 2,225 covered 100% MISSING=0, analyzer-edges 1,691 unexplained=0, hash `11af193f005d4803`; cargo 25/25, truth 1,353, MISSING=0, analyzer-edges 1,234 unexplained=0, hash `57ea303361039f1e`. `--lang rust` scoped run does not write M14.0.F5 (by design). |

---

## 1. Performance (RUST-W5-P)

### 1.1 Object identity: what a per-analyzer cache can key on

Probe `.tmp-probes/probe-w5c-identity.mts`, `probe-w5c-id.mts`, `probe-w5c-parent-dedup.mts`:

```
same wrapper child(0) twice: false
namedChild(0) vs child(0): false
ids equal: true
WeakMap hit on fresh wrapper: undefined          <- identity caching fails
id type: number; ids across trees: different; after delete()+re-parse: different
features.rs prepass: 6,886 nodes -> 6,886 distinct ids, 0 duplicate ids
```

So `unmarshalNode` allocates a NEW `Node` on every access (`node_modules/web-tree-sitter/tree-sitter.js:1093-1107`), and a `WeakMap<Node,...>` can never hit across accesses. The stable key is `node.id` (unique within a tree while the tree is alive; not reused across trees, so a cache cleared per `analyze` is safe — verify `Map` cleared at the top of `analyze`).

### 1.2 A/B (fresh trees, caches cleared per analyze, output hash identical)

Method: `.tmp-probes/probe-w5c-ab.mts` — 60 cargo files (`files.slice(120,180)`), fresh `p.parse` per arm per round, prototype getters for `type`/`parent` backed by `Map<node.id,...>` cleared in a wrapper around `analyze`, 3 interleaved rounds, hashes of `symbols/relationships/imports` counts:

| arm | median ms/file | gain | hash |
|---|---:|---:|---|
| baseline | 60.4 | — | `-886952840` |
| `.type` cached by id | 48.2 | 20% | `-886952840` |
| `.parent` cached by id | **34.3** | **43%** | `-886952840` |
| `.type`+`.parent` | 24.4 | 60% | `-886952840` |
| + `namedChild` served from cached `namedChildren` | **16.6** | **73%** | `-886952840` |

(Wave-4 measured 48.4 → 30.6 / 23.7 / 15.8 with the same ordering; the wave-5 run is load-contended but shows the same structure. `probe-w5c-ab-clean` earlier confirmed hash identity; `probe-w5c-ab` no-reset run gave the same direction.)

Cost of the prepass (`.tmp-probes/probe-w5c-prepass.mts`): building `Map<id,type>` + `Map<id,parent>` with one `namedChildren` DFS = **15.3 ms/file** median (14.5 min) on the 60-file sample. Since baseline analyze is 48–60 ms/file, the prepass costs ~25–30% of baseline but saves ~240 ms of getter marshalling per 60 files — net positive with the `parent` arm even alone (43% − ~25% ≈ 18% net, and the prepass's `type` and `parent` both serve P-03's `hasAncestor`), and clearly positive for `type`+`parent`+`namedChild` (73% − 25% ≈ 48% net). **Better:** don't build a full prepass; replace the getter reads lazily: `parentOf(node)` = `parentById.get(node.id)` populated on first read, and inject an *accessor* layer in the analyzer (e.g. `this.typeOf(node)`, `this.parentOf(node)`) only where the hot sites are — that avoids the prepass entirely and is strictly cheaper. The measured win via a prepass is the upper bound.

**Risk:** low. Keying by `node.id` is safe while the tree lives; must clear caches at `analyze` entry (remember trees are reused across fixture calls and `p.id` is not reused across trees we verified). Needs a parity check: run 45 fixtures + the 25-file differential before/after (both have to stay green), and compare edge/symbol hashes on the 60-file sample.

### 1.3 Where the time actually is (30-file / 20-file timed runs)

`probe-w5c-passes3`, `probe-w5c-hce`, `probe-w5c-attr2`, `probe-w5c-more`:

| scope | result |
|---|---|
| analyze total (30 files, loaded) | 637 ms/file (19121/30); `handleCallExpression` inclusive **2,208 ms = 11.5%** (1,781 calls) |
| 20-file pass breakdown (load-contended run) | `handleIdentifierRead` 37.6%, `hasAncestor` 29.1%, `collectFunctionBindings` 6.3%, `collectLocalReceiverTypes` 3.9%, `emitRustModuleSurface` 3.8%, `extractRustDeclaredTypeRefs` 3.2%, `collectFunctionItems` 3.1%, `collectUseBindings` 2.6%, `functionComplexityRust` 2.5%, `emitRustTraitOverrides` 2.4%, `collectValueOwners` 2.3% |
| 8 whole-tree passes on 60 files (clean run) | 748 / 3,339 ms = **22.4%** |
| `features.rs` wrapper counts (wave-5) | `type` 884,460; `namedChildCount` 206,458; `childCount` 205,581; `namedChild` 185,565; `child` 102,837; `parent` 69,466; `endIndex` 9,249; `childForFieldName` 6,929 |
| `features.rs` `namedChild` by caller | `handleCallExpression` **100,231**, analyze-body 20,942, `extractRustDeclaredTypeRefs` 7,297, `emitRustTraitOverrides` 6,942, `collectValueOwners` 6,885, `collectFunctionItems` 6,885 |
| `features.rs` `parent` reads by caller | `hasAncestor` **47,864**, `handleIdentifierRead` 6,646, `enclosingMods` 6,237, `resolutionClaimFor` 2,848, `handleCallExpression` 1,978 |
| `features.rs` `type` reads by caller | analyze-body 284,478, `handleCallExpression` **107,043**, `hasAncestor` 103,569, `collectFunctionBindings` 55,262 |

### RUST-W5-P-02 — handleCallExpression's per-call subtree walks

`handleCallExpression` walks the enclosing function body **twice per shadowed bare call** (the `cstack` DFS at `real-rust-analyzer.ts:6551` and the `st` DFS at `:6594` for the closure/identifier initializer), plus a parent climb. On features.rs that is 100,231 `namedChild` + 100,621 `namedChildCount` (of 181,764 / 203,065 total). 11.5% inclusive + these wrapper counts.

Concrete fix: compute, once per function (or once per `analyze`), the set of names that are locally bound to a callable value (`fn` pointer param, `Fn`-bounded generic, closure `let`, `let f = some_fn`) and the set of names locally bound to a *non*-callable value; then the call path is a map lookup, not a DFS. The `fnBindings` map already exists per function (startIndex → bound names); add `callableBindings: Map<fnStart, Set<string>>` built in the existing `collectFunctionBindings` pass (which already walks each function's params and `let`s). Removes the two per-call walks entirely. Risk: medium (semantics of the shadow rules would move from per-call re-derivation to a shared pass — keep the existing tests/fixtures, especially `bare-value-reads`, `r1_callable_types` etc.).

### RUST-W5-P-03 — hasAncestor cannot be memoized, only its getter made cheap

`.tmp-probes/probe-w5c-ancestors` / `probe-w5c-hasanc`: 70,110 `hasAncestor` calls on the 60-file sample, 733,185 parent steps, distinct (node, types, stop) keys = 70,110 → 0% hit. `.tmp-probes/probe-w5c-attr2`: 69,361 `.parent` reads on features.rs, 47,864 from `hasAncestor`. So a `Map<nodeId, type>` + `Map<nodeId, parent>` (P-01) is the only thing that speeds this up; adding a memo on hasAncestor results would be dead weight. Also two whole-tree walks exist that the docs' "bounded set" list omits: `typeNameAmbiguous` (`walkAmb` closure at ~:1316) and tuple-shape scopes (`walkShapes` at ~:1375).

### RUST-W5-P-04 — TreeCursor is slower here

`.tmp-probes/probe-w5c-cursor`: on features.rs, `namedChild` loop DFS 6.7 ms; `TreeCursor` `gotoFirstChild`/`gotoNextSibling`/`nodeType` walk **7.7 ms (0.87× slower)**; `children` loop 10.6 ms; `namedChildren` loop 7.2 ms. The wave-3/4 E-06 suggestion "replace child(i)/namedChild(i) with a TreeCursor" does not pay on this web-tree-sitter build (each cursor step still marshals the cursor struct; `nodeType` still goes through the wasm symbol table). Drop the TreeCursor item from E-06; the real levers are id-keyed `parent`/`type` caches (P-01), `namedChild` from the `namedChildren` array (`namedChildren` caches `_namedChildren` on the wrapper), pass fusion, and P-02's per-call walks.

---

## 2. Symbols (RUST-W5-S)

### 2.1 Re-verification of wave-4 fixes (probe `.tmp-probes/probe-w5c-sym.mts`)

| wave-4 fix | probe | status |
|---|---|---|
| W4-S-01 raw idents | `fn r#foo` + `foo()` → `calls → foo`; `fn foo2` + `r#foo2()` → `calls → foo2`; symbols `foo`, `foo2` | call/reference sides now agree — but at the cost of stripping `r#` from the *declaration* too (see W5-S-01) |
| W4-S-02 variant vis | `pub enum Status { Active, Inactive }` → `Active`/`Inactive` `visibility: public` | FIXED |
| W4-S-03 extern static | `extern "C" { pub fn strlen; pub static errno; static mut ERR }` → `errno` `{isDeclaration:true}`, `ERR` `{isDeclaration:true}` | FIXED |
| W4-S-05 attr markers | `#[allow(deprecated)]` no "Deprecated API"; `#[doc="derives"]` no "Derive Macros"; `#[doc="must_use"]` no "Must Use"; `#[deprecated]` + `#[derive(Debug)]` → `["Deprecated API","Derive Macros"]` | FIXED |
| W4-D-01 regex | `verify-regex-census.ts` PASSED (0 missing/stale; only a working-tree drift disclosure) | FIXED (gate green at HEAD) |

### RUST-W5-S-01 — `canonicalIdent` strips `r#` on symbols, which breaks the F14 name-surface rule

Probe `.tmp-probes/probe-w5c-rawsym.mts`, `probe-w5c-raw5.mts`, `probe-w5c-raw6.mts`, `probe-w5c-rawleak.mts` (current HEAD `d060c113b`):

```
fn r#type() {} struct r#struct; impl r#struct { fn r#match(&self) {} }
  symbols: [{n:"type",k:"function"},{n:"struct",k:"struct"},{n:"struct::r#impl",k:"impl"},
            {n:"match",k:"method",o:"struct",fqn:"struct::match"}, ...]
```

`canonicalIdent` (`:3714`) strips `r#` in `createSymbol` (`:4137`), `extractIdentifier`, impl/trait names, call targets/field reads/references (commit `d060c113b`). The consequence is symbol names that are bare Rust keywords: `type`, `match`, `struct`, `const`, `mod`, `async`. The completeness spec's raw-ident ruling (`script/m14/spec/rust-completeness.json`, raw-identifier class) says: "A raw identifier keeps its `r#` prefix on BOTH the symbol and everything that targets it (`r#try`, `r#async`), and the F14 gate DECLARES it as the identifier's own accepted spelling… the prefix is the only way that identifier can be written in source, so stripping it would publish `try`/`async` — bare KEYWORDS, which the gate now refuses BY NAME". `verify-name-surface-924.ts:196-213` `rustNameDefect` refuses a bare keyword segment. Gate run (`.tmp-probes/probe-w5c-f14.mts`, `probe-w5c-f14count.mts` over 40 ripgrep files): `method "async"`, `calls → async`, `contains → async` are new R2/R1 violations under the current canonicaliser.

Fix: canonicalise in the direction that keeps a *writable* name: symbol/target spelling = `r#kw` when the identifier is a Rust keyword (or always keep the source `r#` form as the canonical name), and map a plain `foo()` reference to `r#foo` only when the same-file declaration is `r#foo`. That is: one `canonicalRustName(text)` = `text.startsWith("r#") ? text : (isRustKeyword(text) ? "r#"+text : text)` applied at symbol creation, AND a reverse lookup for reference sites against the file's declared raw names (or just always keep `r#` on symbols and strip at comparison time). The doc (`:162`) already says `r#impl` is the only legal raw-identifier spelling of a keyword — the same rule must hold for user raw identifiers.

### 2.2 Other constructs — probe-correct, no new gap

`.tmp-probes/probe-w5c-gaps.mts` / `probe-w5c-sym*.mts` (all current HEAD): variadic extern fn (`printf` params `fmt:*const u8`, `isDeclaration:true`); `macro_rules` in impl and fn (`im` owner `S`, `fm` owner `f`, call `f→fm`); `type` alias in fn (`T` owner `f`); abstract/fn/qualified/bounded types (`references f→Tr`, `g→Tr`, `g→Assoc`, `h→Iterator`, `h→Item`); captured/ref patterns (`a`,`b` from `&(a,b)`); never/unit/array return types. Grammar inventory (`validation/m14/measurements/rust-grammar-nodes.json`, 355 ids / 185 named / 163 unique named): every declaration-bearing named type in the inventory is handled (struct/enum/trait/impl/mod/fn/const/static/type/union/extern-crate/macro_definition/enum_variant/field_declaration); no declaration node is unmapped. Retained non-symbol surfaces are already ruled: closures (execution artifacts), lifetimes (not symbols), `let` bindings (RUST boundary).

---

## 3. Docs / declaration truth (RUST-W5-D)

### 3.1 Docs (`docs/analyzers/rust.md`)

| line | current text | truth at HEAD | proposed correction |
|---|---|---|---|
| 360 | `### CURRENT — the 2026-11-27 final-review arm` | that section is 2026-11-27 (328,362); the table that follows at 581 is the **wave-4 arm (2026-12-29)**; the declaration is a later arm (325,596) | heading should say the arm and date of the table beneath it; the wave-4-arm table should be its own `###` with artifact name |
| 581 | TOTAL **325,533** | declaration closure sums to **325,596** (`calls 180,337`, `exports 6,242`, `resolved 131,812`, `ambDecl 109,062`, `unresolved 29,309`, `extOK 45,859`, `bindOK 9,554`); wave-5 gate log `.tmp-probes-w5-gate0.log` totals 325,596 | regenerate from the current declaration / wave-5 log |
| 583-584 | "187,190 of 325,533 = 57.5% … extOK 45,091 → 45,605" | 45,605 is the wave-4 arm's extOK; the table's extOK is 45,859; 187,190 = 131,777→? (table sum 131,777+45,859+9,554 = 187,190 — the 131,777 is the wave-4 resolved) | recompute the sentence (resolved 131,812+extOK 45,859+bindOK 9,554 = 187,225 on the declaration arm) and drop "→ 45,605" |
| 1466-1467 | causeRulings sum **138,343**; `__byKind` sum **325,533** | declaration: cause counts sum **138,371** (109,062+29,309), `__byKind` sum **325,596** | refresh both |
| 1469 | "over-price clause 3 by **187,272**" | 187,272 = the 327,761-arm checked total; on the current arm checked = 187,225 (decl) / 187,190 (docs table) | recompute or say "the checked total of the arm it came from" |
| 1519-1522 | ambDecl 109,054 / unresolved 29,289 / residual **138,343** | declaration: 109,062 / 29,309 / **138,371** | refresh |
| 1525 | "Rust's `bindOK` is **9,899**" | table :581 says 9,554; declaration 9,554 | fix to 9,554 |
| 1534 | "**14 rulings** cover 138,343 of 138,343" | 14 cause keys; wave-5 gate says "15 declared ruling(s)" (the gate's count includes `__falsifierGaps`/an extra key per `incoming-gate.ts:4113`); residual on the declaration arm 138,371 | say "14 cause rulings cover 138,371 of 138,371" and note the gate's 15 includes `__falsifierGaps` (or whatever it counts — read `incoming-gate.ts:4113`) |
| 162, 643 | M60-C gate "rejects a bare `impl` segment"; `r#impl` rename description | wave-5 canonicalises `r#` EVERYWHERE EXCEPT the `<Type>::r#impl` container (probe kept `Bar::r#impl`) — but the F14 gate now FAILS with 842 violations (see G-01) | reword after the S-01 decision; and the doc's claim that the gate rejects `<Type>::impl`/bare segments is contradicted by the gate currently being red for different reasons |
| 323 | `parseErrors: 0` | the field does not exist; it's a differential-artifact metric name | "parse errors 0" |
| 233 | "0 regex literals at HEAD" | true: `verify-regex-census` PASSED | no change (keep after any regex change) |
| 286, 1272 | 45-fixture suite made consistent, 45 on disk | 45 `.rs` fixtures, 45/45 pass | no change |

### 3.2 Declaration (`validation/m14/instruments/rust/incoming-declaration.json`)

- Closures: calls 180,337 / uses 23,040 / contains 24,812 / imports 13,747 / references 40,384 / exports 6,242 / extends 30 / implements 1,901 / overrides 2,910 / instantiates 6,149 / decorates 14,912 / renders 0 / mixes_in 11,129 / part_of 3 = **325,596**.
- Cause ruling counts sum 138,371 = ambDecl 109,062 + unresolved 29,309. ✔ closure-consistent.
- **All 14 `causeRulings.__byKind[*].source` = `.tmp-probes-w4-gate2.log`** — untracked (`git ls-files` 0) and absent from the worktree. This re-creates the RUST-W4-D-02 defect: the declaration names an ephemeral scratch log, not a tracked artifact. The 2026-12-31 gate log `.tmp-probes-w5-gate0.log` exists but is also scratch.
- **`what` prose stale** (not refreshed by the wave-4 arm commits `f655a1ec1` / `e49f0c52a`): `calls.what` still 180,486 / 52,694 / 26,796 (closure 180,337 / 52,727 / 26,893); `uses.what` 27,717 (23,040); `contains.what` 22,503/22,503/15,663 (24,812/24,812/17,872); `imports.what` 13,495/2,071/9,986 (13,747/2,300/10,008); `references.what` 39,278 (40,384); `exports.what` 6,183/5,809 (6,242/5,868); `instantiates.what` 6,149/4,524/458 (4,524/464); `decorates.what` 15,930 (14,912); `mixes_in.what` 11,176 (11,129); `extends.what` 30/23 (24 extOK); `implements.what` 653 extOK (681); `exports.what` 338 ambiguous (ok). Fix: regenerate via `script/m14/rust-declaration.ts` from a **tracked** wave-5 arm log (`validation/m14/measurements/rust-arm-2026-12-31.log`), or refresh prose counts from the file's own closure.

---

## 4. Gates (RUST-W5-G)

| gate | command | result |
|---|---|---|
| fixtures | `npx tsx script/m14/run-fixtures.ts --lang rust` | **45/45 pass** (twice: at `d060c113b` and after working-tree edits) |
| regex census | `npx tsx script/m12/verify-regex-census.ts` | **PASSED** — 0 missing, 0 stale, 0 unclassified, 0 mislocated; one disclosed working-tree drift (`real-rust-analyzer.ts`) |
| differential 25 | `npx tsx script/m14/differential.ts --lang rust --sample 25 --no-batch` | ripgrep: 25/25 fresh, tree-truth 2,225 / 100% covered / **MISSING=0**, analyzer-edges 1,691 / **unexplained=0** / hash `11af193f005d4803`; cargo: 25/25, truth 1,353 / 100% / **MISSING=0**, analyzer-edges 1,234 / **unexplained=0** / hash `57ea303361039f1e`; heuristic=0 both. (Scoped run does not write M14.0.F5.) |
| name-surface F14 | `npx tsx script/m14/verify-name-surface-924.ts` | **FAIL — rust 842 violations** (property `"0"` ×56 sym + ×54 contains in a 40-file ripgrep sample, plus bare-keyword symbols/targets after raw-ident canonicalisation: `method "async"`, `calls/contains → "async"`). Full run over ripgrep+cargo reported 842 violations. |
| population gate | `.tmp-probes-w5-gate0.log` (lead's) | 325,596 edges, 109,062 amb + 29,309 unres = 138,371; clause 2/4/6 ok, clause 3 ok (15 declared rulings), clause 1 FAIL (the known residual). |

**Name-surface detail** (`probe-w5c-f14count.mts`, 40 ripgrep files): 56 `sym shape (property)` + 54 `rel contains shape` = the positional tuple-field names `"0"` (RUST-A-11), which the gate's `RUST_NAME_PATH` rejects (a numeric name is not a Rust identifier) — this predates wave 5 and was introduced by `101874b1e`; and `1 sym keyword:async (method)` + `1 rel calls keyword:async` + 1 `contains` (the raw-ident canonicalisation, W5-S-01). Fix options for `"0"`: either name tuple fields in the gate's accepted spelling (e.g. `0` is a *positional field index*, not an identifier — a documented exception in `rustNameDefect`/F14, like C's), or publish them as e.g. `r#0`? (not writable in Rust) — more honest: exempt positional field symbols from R2 with a declared, count-pinned exception, and say so in the doc. For keyword names: W5-S-01's fix.

---

## 5. Suggested order

1. **RUST-W5-G-01 (P1)** — get F14 green: exempt positional tuple-field symbols `"0"…"N"` explicitly (count-pinned, documented), and fix W5-S-01's canonicalisation to keep `r#` on keyword names (which also removes the `async` violations).
2. **RUST-W5-P-01 (P2)** — per-analyzer `Map<node.id, parent|type>` accessors (no prototype patch); 15.3 ms/file prepass vs 43–73% analyze win, hash-identical; verify 45 fixtures + differential 25.
3. **RUST-W5-P-02 (P2)** — precompute callable-binding sets per function in `collectFunctionBindings`, remove the two per-call subtree walks in `handleCallExpression`.
4. **RUST-W5-D-01/D-02 (P2)** — regenerate declaration + docs table from a tracked wave-5 arm log; refresh the stale `what` prose; relabel the 2026-11-27 section as history.
5. **RUST-W5-S-01 (P2)** — canonical raw-ident direction per spec (keep `r#` when keyword); fixture pin.
6. P3s: P-03 (parent getter covered by P-01), P-04 (drop TreeCursor from E-06; state `namedChildren`), D-03/D-04 numbering.

---

## 6. Probe index (`.tmp-probes/`)

| file | shows |
|---|---|
| `probe-w5c-identity.mts`, `probe-w5c-id.mts`, `probe-w5c-parent-dedup.mts` | wrapper identity absent; `node.id` stable+unique per tree |
| `probe-w5c-ab.mts` | interleaved fresh-tree A/B of id-keyed type/parent/namedChild caches, hash-identical |
| `probe-w5c-wrap.mts` | wrapper-call counters on features.rs |
| `probe-w5c-passes3.mts`, `probe-w5c-hce.mts`, `probe-w5c-attr2.mts`, `probe-w5c-more.mts` | pass inclusive costs; handleCallExpression 11.5%; per-caller type/parent/namedChild counts |
| `probe-w5c-ancestors.mts`, `probe-w5c-hasanc.mts` | hasAncestor call/step/hit-rate (0% hits) |
| `probe-w5c-cursor.mts` | TreeCursor slower than namedChild loop |
| `probe-w5c-prepass.mts` | cost of id→type/parent prepass (15.3 ms/file) |
| `probe-w5c-sym.mts`, `probe-w5c-raw*.mts`, `probe-w5c-gaps.mts`, `probe-w5c-enumvis`-equivalents | wave-4 fixes re-verified; raw-ident canonicalisation leak; grammar construct coverage |
| `probe-w5c-f14.mts`, `probe-w5c-f14count.mts`, `.tmp-probes/w5c-*.log` | F14 violations by class; gate outputs |
| `w5c-diff25.log` | differential 25 result (hash lines above) |
