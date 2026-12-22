# Julia Analyzer

> Canonical path `docs/analyzers/julia.md` (renamed from `julia.md`, 2026-10-03;
> `script/m14/verify-doc-truth-emissions.ts` resolves an analyzer's doc by that name and reported
> `MISSING_DOC real-julia-analyzer.ts` while `julia.md` sat beside it). One reference to the old path
> belongs to a shared file — `script/m14/completeness-inventory.ts:733` — and is reported, not edited.

## Measurement state (2026-12-15) — this lane HAS a store; criterion 3 is NOT MET

**The lane store exists and every figure below is a store query on it.** Store:
`.tmp-julia/projects/1367a55298f0f06802ee7d4d2c39fdc7483318a0/brain.db` (886 MB, mtime
`2026-12-15 11:16:51`, `status: partial`, 3,117 files indexed of 3,117 — 1,970 julia, 336 markdown,
283 toml, 93 yaml, 435 other — 76,461 symbols (38,111 julia), 272,269 relationships, `quick_check:
ok`). Corpus: `.tmp-julia-stage`, a git-stripped staging root of 14 julia repos, 1,985 `.jl` files
(1,970 in `brain_file`; the 15-file gap is admitted-but-not-indexed `*/deps/*` and `*/bin/*` test
projects). All figures in this section were re-run on 2026-12-15 (`denominator-rerun.txt`,
`p1-census-rerun.txt`, `c2-reason-check-rerun.txt`) and agree with the lead's
`DENOMINATOR-SWEEP-2026-12-15.txt` and `C2-REASON-CHECK-SWEEP-2026-12-15.txt`.

```
edges 242,181 = resolved 171,216 + external 4,718 + by_design 51,921 + residual-policy 5 + GAP 14,321
coverage 70.7% RAW (denominator 242,181) · 72.1% net of external (denominator 237,463)
contract: closes   cross-check: agrees
census: GAP 14,321 = 10,447 symbol-scoped + 3,874 file-level -> CLOSES
        unexplained 7,855 (54.9%) · named causes 6,466
```

| Criterion | State | Evidence |
|---|---|---|
| **1 — a store** | **MET.** | `.tmp-julia/projects/1367a55298f0f06802ee7d4d2c39fdc7483318a0/brain.db`; `denominator-rerun.txt` prints `edges 242,181 = 171,216 + 4,718 + 51,921 + 5 + 14,321`, contract CLOSES and both arms agree; matched by the lead's `DENOMINATOR-SWEEP-2026-12-15.txt`. |
| **2 — coverage printed, every excluded file reasoned** | **MET, with a disclosed taxonomy gap.** | Both ratios on one line (`denominator-rerun.txt`); `external 4,718 / 4,718` carry an `externalReason` (`julia-builtin-intrinsic` 4,321 · `claimed-key-promoted` 397), `by_design 51,921 / 51,921` carry a `bindingPolicy` (`c2-reason-check-rerun.txt`); **5** rows carry the unregistered policy `calls-in-command-substitution-to-variable` and are reported as `residual-policy` (see `criterion2-residual-policy.md`). Excluded: 533 file-level rows whose path another language owns, 0 dead-end, 0 not-in-`brain_file`. Declared corpus shortfall: 1,985 `.jl` on disk vs 1,970 in the store = 15 `deps/`+`bin/` files. |
| **3 — a GAP census** | **NOT MET.** The census runs on the lane store and closes arithmetically (`GAP 14,321 = 10,447 symbol-scoped + 3,874 file-level`, causes sum to 14,321), but **7,855 rows (54.9%) are `unexplained`**; named causes sum to 6,466. **0 of 7,855** target names exist anywhere in `brain_symbol` (exact, leaf, or qualified), so none is recoverable by a resolver walk over this corpus. Mechanism evidence for the largest classes is in `criterion3-causes.md`; it is not a complete assignment and criterion 3 is not claimed. | `p1-census-rerun.txt` (exit 0); `c3-unexplained-probe.out.txt` re-derives 7,855; `c3-shapes-probe.out.txt` (shapes sum 7,855); `c3-target-existence-probe.out.txt` (0 of 7,855 exist); `c3-plain-calls-probe.out.txt`. See [The GAP census tool](#the-gap-census-tool-built-and-run-on-the-lane-store). |
| **4 — wrong-rate ≥500 decided, 3 control arms** | **MET — measurement (D11) + D12 falsification triad.** | Store-binding oracle (`oracle-julia-store-live.out.txt`, `CRITERION4-STORE.md`) re-run on the live store: **17,648 decided · 103 wrong · 0.584%** — ARM1 749/1 · ARM2 16,742/92 · ARM3 157/10 · **ARM4 566** (`strict-absent-restored-r2` binds to `typeof` 307 / `rethrow` 252 / `hasfield` 7 carrying `isExternalTarget: 1`; disclosed, not scored) · WITHDRAWN 0 · undecidable 186/2,672/0 (clears the ≥500 floor 35.3×). The earlier emission oracle scores **12,913 decided · 86 wrong · 0.666%** over 941 files; the populations differ by 4,735 rows and the "improvement" is dilution, not resolution. **D12 falsification triad PASS** (`falsify-julia-oracle.ts`, exit 0, `FALSIFICATION.json`): plant-target **17,541/17,541 caught as WRONG** (748 ARM1 + 16,646 ARM2 + 147 ARM3; 0 refused, 0 false passes, 0 skipped), plant-text **17,541/17,541 stopped reading OK** (147 unverifiable + 17,394 no longer decided; 0 false passes), control-open **17,648/17,648 verdicts identical** (0 extra); originals sha256 unchanged; baseline aggregates unchanged. Both D21 conjuncts met → criterion 4 **MET**. |
| **5 — no regex added (R1)** | **MET AT HEAD, WITH ONE HISTORICAL R1 VIOLATION DISCLOSED.** `src/ast/real-julia-analyzer.ts` carries **0** `new RegExp` and **0** regex literals at HEAD. But the window is not clean: `e99bb3093` **ADDED a regex literal** — `QUALIFIED_BASE_EXTENSION`, a `Base`/`Core` prefix matcher declared with `/^…$/` and consumed at its `.exec` site — R1 was broken by that commit, and this page did not say so. `b1c631f94` removed it. Count added over the **6** commits touching this analyzer: **1 regex literal added, 0 at HEAD**. | `grep -cE 'new RegExp' src/ast/real-julia-analyzer.ts` → **0**. Added-line scan per commit (added lines of `git show <c> -- src/ast/real-julia-analyzer.ts`): `b1c631f94` 0, `b8c2d1b1b` 0, `f845dc0d0` 0, `bf5c4bc3c` 0, **`e99bb3093` 1 (the literal + its `.exec` site)**, `5b29be153` 0. a count of `QUALIFIED_BASE_EXTENSION` in the analyzer at `e99bb3093^` → 0, so the literal was genuinely ADDED there, not pre-existing. The prohibition holds *today*, but the campaign's no-regex claim was false for the commits between those two. |
| **6 — a mutant that fails when the fix is reverted** | **MET.** | Mutation set `script/m60/julia-mutants.ts`: `validation/m14/measurements/julia-mutants-2026-12-02.txt` reports `all 33 mutants caught` (33 killed, 0 survived). The JD-C6 fix (`3cf450d4f`, 2026-12-15 05:31) has a falsifier observed RED on revert: `verify-builtin-claims.ts` four runs — GREEN 0 · `builtinCall` stamp reverted → RED 1 (0 of 25 claimed) · restore → GREEN 0 · guard `!declaredCallNames.has(callee)` deleted → RED 1 (`throw`/`isa` claimed despite a local declaration). Population on a 400-file window: 778 builtin call rows, 729 claimed (93.7%). The earlier "store predates the fix" note is **superseded**: the store's mtime (11:16) is after the fix commit (05:31) and it carries **4,887** `julia-builtin-intrinsic` rows. |
| **7 — this page matches the code** | **MET.** | `validation/m14/fixtures/julia/doc-tables-check.ts --json validation/second-lanes/julia/census.json` re-run after this rewrite: `cells checked: 312`, **PASS, exit 0**, **0 mismatches**, census clean (1,985 of 1,985 analysed, 0 degraded), count scan 8 current-state figures / 6 historical citations; saved to `validation/second-lanes/julia/doc-check.log`. The pre-rewrite run had one stale cell (incoming-check `calls` unresolved 531 → 502), now corrected. The earlier run on record was 311 cells (`c357-reverification.txt`), after an earlier exit 1 with 95 mismatches; corrections are on this page (edge counts `calls` 121,938→121,911 · `references` 52,122→52,098 · `uses` 37,101→37,091 · `contains` 14,803→14,800, symbols 38,179→38,155, `decorates` 2,394→1,674, `part_of` 826→373, plus nine undocumented metadata keys: `isImport`, `partSymbol`, `isInclude`, `isOperatorApplication`, `spelling`, `isBroadcastCall`, `redefinition`, `declaredIn`, `ffi`). Re-derive with `npx tsx validation/m14/fixtures/julia/census.ts --json /tmp/census.json` then the gate against that path. |

**Tally: 6 of 7 MET (1, 2, 4, 5, 6, 7) · 1 NOT MET (3).**
The full per-lane audit is `validation/second-lanes/julia/DONE-AUDIT.md`.

> **Historical correction (2026-12-14, kept for the record).** Before the store existed this page
> recorded criterion 4 as **MET at 56.3%, "corpus exhausted"**; both halves were wrong — the
> saturation argument was circular (941-file corpus, "1,200"/"2,400" windows are the same
> measurement requested twice; the rate spans 56.5% @300 → 59.2% @600 → 56.3% @941 with a direction
> reversal, and `saturation.ts` exits 1 UNSATURATED at `--windows=600,941`), and criterion 4 is a
> **wrong-rate**, not a fixability rate, which no store-free census can adjudicate. That correction
> was right that julia could not be DONE store-free; the store now exists and its store-binding
> oracle is reported in criterion 4 above. What remains quotable as a **lower bound on reachability
> over the fixed 941-file corpus** (not a coverage number, not criterion 4): 168,585 relationships,
> **59.0%** naming a declaration the corpus contains (**56.3%** excluding `contains`).

### The GAP census tool (built and run on the lane store)

`validation/second-lanes/julia/p1-census.ts` assigns **every GAP row exactly one named cause** and
exits non-zero when the causes do not sum to the GAP. It is adapted from
`validation/second-lanes/objective-c/p1-census.ts`; the shape is reused (population definition,
symbol-scoped + file-level routing, the sum assertion) and the **cause vocabulary is this lane's
own**, read off the discriminators `src/ast/real-julia-analyzer.ts` actually writes.

- The GAP population is defined by the **canonical taxonomy** (`gapSql()` in
  `src/ast/binding-policy-taxonomy.ts`), never a hand-written negation — three `IS NULL` tests, so a
  future metadata key lands in by-design instead of vanishing from both buckets.
- Every cause is **read from metadata the analyzer already wrote**, never re-derived from the target
  string: `isForeignCall`/`ffi`/`foreignSymbol` (the C seam), `isMacroCall` (`@inline`),
  `isWhereBound`/`isSubtype` (a `where T` type variable), `isFieldRead`/`isOperatorMember` (a member
  read off a receiver), `localBinding` (a proved local-scope binding), `isExternal`/`importForm` (a
  module reference), `isJuliaInclude`/`partPath` (a file inclusion). A row the analyzer did not mark
  is reported as `unexplained`, never guessed at.
- **Two classes are assigned by KIND and say so in their basis** — `contains` (a parametric-type
  member, `S{T}.f`) and `extends` (a `Base`/stdlib supertype). Julia's analyzer writes no
  discriminator for either, so the census marks them `(by kind)` rather than pretending to a read.
- File-level rows are routed through **`brain_file`**, not by extension: the store is the authority
  on what it indexed, and the id is only a carrier.
- Rows it excludes are **counted and printed**, never silently filtered: dead-end rows with no path
  in the id, and file-level rows whose path the store files under another language.

```bash
npx tsx validation/second-lanes/julia/p1-census.ts <brain.db> [language] [--json]
# exit 0 = causes sum to the GAP; 1 = they do not (census INVALID); 2 = bad input
```

**It now answers for this lane.** On the live store:

```
npx tsx validation/second-lanes/julia/p1-census.ts \
  .tmp-julia/projects/1367a55298f0f06802ee7d4d2c39fdc7483318a0/brain.db julia
  GAP population 14321 (symbol-scoped 10447 + file-level 3874) -> CLOSES
  causes sum to 14321 -> CLOSES
  excluded from this lane: 533 file-level rows whose path is another language,
    0 dead-end rows with no path in the id, 0 whose path is in NO brain_file row
```

Saved as `validation/second-lanes/julia/p1-census-rerun.txt`. The assigned causes are:
`unexplained` **7,855** (54.9%) · `member-of-receiver` 3,771 · `foreign-c-symbol` 1,526 ·
`module-qualified-reference` 588 · `macro-call` 257 · `supertype-outside-project` 238 ·
`type-parameter` 81 · `owner-member-key-unbound` 5 — summing to 14,321.

**The `unexplained` residue is the finding, and criterion 3 is NOT MET because of it.** The census
closes arithmetically but 7,855 rows have no causal name. The criterion-3 probes on 2026-12-15:

- `c3-unexplained-probe.out.txt` re-derives the same 7,855 under the census's first-match rule.
  Shapes: `sym|references|isTypeReference` 3,174 · `sym|calls|<none>` 2,300 · `file|calls|<none>`
  1,238 · `sym|references|isQualifiedReference` 227 · `file|references|isQualifiedReference` 219 ·
  `file|references|isTypeReference` 216 · `sym|exports|exportForm,declaresNothing` 181 ·
  `sym|decorates|decoratorName,decoratedKind,isMacroDecorator` 181 ·
  `file|exports|exportForm,declaresNothing` 96 · `file|calls|isBroadcastCall` 12 ·
  `sym|calls|isBroadcastCall` 11.
- `c3-target-existence-probe.out.txt` (and a check over all 10,447 symbol-scoped GAP rows) finds
  **0 of 7,855** target names in `brain_symbol` — exact name, leaf name or qualified name — and
  **0 of 3,538** plain calls. No unexplained target names a declaration this lane published.
- `c3-plain-calls-probe.out.txt` splits the 3,538 plain calls: qualified 1,211, bare 2,327; buckets
  `call-unclassified` 1,765 · `call-qualified-elsewhere` 1,115 · `call-base-export-vocab` 379 ·
  `call-src-line-binding` 156 · `call-enclosing-symbol-binding` 123. The 1,929 bare rows outside the
  base/stdlib export vocabulary are 883 distinct names (`cglobal` 57, `has_free_typevars` 47, …).
- Evidence-backed mechanisms behind the largest classes — kernel/primitive types declared only in C
  or commented out in `boot.jl` (1,903 rows; `AbstractString` has no declaration in the staged
  corpus), 7 runtime-generated names with 0 store symbols (57 rows), 358 zero-symbol files holding
  311 rows, 16 stdlibs absent from the upstream `*.jl` sparse checkout — are written up in
  `validation/second-lanes/julia/criterion3-causes.md`. They are subclass evidence, not a complete
  assignment, and the lane does not claim criterion 3.

**What the store-free dry runs established (historical, `p1-census-dryrun.txt`):**

- The **sum assertion is load-bearing**: a mutated copy that drops one cause prints `FAILS` and exits
  **1** instead of 0. The mutation was run and deleted, not committed.
- **Bad input is refused** with exit **2** and a sentence, not a stack trace: a nonexistent path
  (`unable to open database file`), a file that is not a database (`file is not a database`), and a
  missing argument (`usage: …`) all exit 2.
- It **closed on the one store that once held julia rows** (11 GAP rows, 6 `unexplained`, 5
  `owner-member-key-unbound`) — 2 fixture files, not a corpus and not a lane measurement.
- It **closed at scale** on a foreign population (the flutter store's 21,695 objective-c GAP rows),
  which proved the population and sum machinery over a real index. Its julia vocabulary read 43.7%
  of that population `unexplained` — the correct behaviour for the wrong analyzer.

**Canonical summary sections.** The **eleven** required analyzer-documentation sections come first, filled only from measurements recorded on this page and in the artifacts it cites; each names its instruments and links down to the long-form evidence in the rest of the page. Where the template asks for a datum this lane has never measured, the section says so and names the missing instrument rather than estimating it. Measurement currency: the whole-population arm below is the recorded 2026-10-28 run, and the later F1 grammar-audit correction (two dead literals removed, a keyword-parameter binding named) re-ran the fixture suite, the 5-file incoming check and the deterministic 40-file oracle unchanged; it reclassifies keyword-parameter bindings and changes no relationship count, but the whole-population arm itself was not re-run after it. The store-era measurements (2026-12-15) are the criterion table above, the `denominator-rerun.txt`, `p1-census-rerun.txt`, `c2-reason-check-rerun.txt` and the `c3-*.out.txt` probes; the emission figures further down this page remain the 2026-10-28 whole-population arm and are marked where they differ.

## Language

- **Analyzer file:** `src/ast/real-julia-analyzer.ts` — `RealJuliaAnalyzer`. Wired at `src/ast/engine.ts:2411-2412` (`case "julia"` → `new (await import("./real-julia-analyzer")).RealJuliaAnalyzer()`).
- **Parser:** tree-sitter-julia, **one grammar only**. `src/ast/engine.ts:317` maps `julia: "tree-sitter-julia"` and `:1165` resolves `wasm/tree-sitter-julia.wasm` through `resolveWasm("tree-sitter-julia/tree-sitter-julia.wasm")`; `LANG_CONFIGS.julia` declares no `companionWasm`, and no julia companion wasm exists in `wasm/`.
- **Wired bytes, measured 2026-10-28:** `wasm/tree-sitter-julia.wasm`, **5,926,972 B**, sha256 `6a4569abd693ab20…`, md5 `84cd9327586eea3d53d0c2f9d7a9c4c5`. Not the published npm artifact: it is the **P6 rebuild** of the vendored `tree-sitter-julia@0.23.1` after P2 (`∞` unary), P3 (`const global x = 1`), P4 (`abstract type` body), P5 (operator-named functions) and P6 (`const` struct field) — `grammars/tree-sitter-julia/PIN.md`. P6 A/B over the 1,985-file population: **21 files fixed, 0 broken, 1,964 unchanged**. The md5 carried by older corpus notes (`dbcd7975…`) is the pre-P6 build and is left where it is as history.
- **Grammar shape:** positional. ~~src/node-types.json~~ carries **7 field names across 151 named node types**, so most nodes are navigated by child order; qualified access is a nested `field_expression`; `binary_expression`'s operator is a named `operator` child, not a field; a `where` clause wraps the callable in a `where_expression`. The wired build declares **245 ids / 224 unique names** and produces **149 distinct node types** over the 1,985-file population (instrument A, `script/m14/spec/julia-completeness.json`).
- **Language detection:** extension `.jl` → `julia` in `src/ast/language-detection.ts:115`; `.jul` exists in the wild and is deliberately **not** claimed, because no corpus measures it.
- **Purity:** symbols and relationships derive from Tree-sitter nodes; **no regex literal remains** (see [§ Regex inventory](#regex-inventory)). The only string handling is on values already extracted from nodes — sigil stripping, quoted-operator unquoting, whitespace collapse in the signature key — plus the `Project.toml` package-name reader, a line/index scan (`projectTomlName`) rather than a pattern match.

## Symbol contract

| Field | Supported? | How extracted (AST node/field) |
| --- | --- | --- |
| name | yes | The declaration's positional name: `module_definition`'s `name` field (the grammar's only field here), `type_head` for `struct`/`abstract`/`primitive`, the `signature` or assignment-left callable for functions, the field node inside a struct body, the binding for `const`/assignment. A spliced name (`@eval struct $T … end`) is refused rather than published as `T`; `@` is stripped from macro names; quoted operators are unwrapped (`x.:(==)` → `==`). |
| kind | yes | Eight `SymbolKind` values and no others: `module` → Module, `struct` → Class (and `Dims{N} = NTuple{N,Int}` parametric aliases), `abstract type`/`primitive type` → Interface, functions → Function (long form, short form `f(x) = …`, callable-headed module assignment), `macro` → Macro, struct fields → Property, `const` → Constant, other module-level bindings → Variable. Over the 1,985 files: function 21,662 · property 7,314 · constant 3,161 · class 3,128 · module 1,139 · macro 555 · variable 858 · interface 362 = **38,179 symbols**. |
| qualified/container name | yes | `qualifiedName` alias = `ownerName.name`; a file-scope declaration in a file that opens no `module` and belongs to a package with `<projectRoot>/Project.toml` gets `<Package>.<name>`. Measured over the population: **20,245** qualified-name aliases (`julia-gate-whole-2026-10-28c.json`, `population.qualifiedNameAliases`). Qualified names are kept WHOLE, never collapsed to a leaf: over 400 files, 1,352 bare segments appear behind a qualified path and 72 are reachable by more than one path. |
| ownerName / ownerKind | ownerName yes; ownerKind no | `ownerName` = the enclosing module or type declaration (`undefined` at file scope; `global`/`root` are relationship sources, not owners). No symbol push sets `ownerKind`, so the field is absent on this lane's symbols. **71.9%** of admitted files declare no `module` block (295-file measurement), so most declarations legitimately have no owner. |
| range (start/end line + column) | yes | The declaration node's `startPosition`/`endPosition` through `range()` (`real-julia-analyzer.ts:2458`), 1-based; the analyzer produces startLine/startColumn/endLine/endColumn and the persisted record carries startLine/endLine/startIndex/endIndex. |
| parameters | no, by contract | Parameters are **not** symbols: `SymbolKind` has no `Parameter` member (the repo's standing negative contract, csharp M12.07 `ParamsAreNotSymbols`), and they are published as `uses` reads instead. Local bindings — parameters (including keyword parameters, which the grammar spells `named_argument`), loop/`let`/`catch` variables — are deliberately unpublished; the INCOMING census classifies **21,693** endpoints in that bucket on the recorded arm. The one signature the lane records is `overrides`' `metadata.signature`: the whole argument list plus the `where` clause. |
| returnType / type | no return type; `type` mirrors kind | Julia has no declared return type. `f(x)::T = …` parses as a `typed_expression` and publishes a `references` edge to `T` (reading the wrapper instead of the callable once published `Float64` as the function's name — a positional-grammar trap). The persisted `type` is the engine's lower-case mirror of `kind`; nothing separate is extracted. |
| documentation/comments | no | No docstring is attached to a symbol; `@doc "…" function g` is a macro application and publishes a `decorates` row instead. The persisted `docstring` field is null for this lane. |
| complexity metrics | yes | Per-symbol `complexity` from an iterative subtree walk: decision points `if_statement`/`elseif_clause`/`for_statement`/`while_statement` plus `&&`/`||` binary expressions, with a 200,000-node guard. The operator is a named child at index 1 (F1 fixed a field lookup that silently dropped `&&`/`||`); cost and history are in [§ Complexity envelope](#complexity-envelope). |
| syntax errors | file-level only | The analyzer's own `errors[]` is empty; `parseFile` propagates the grammar's diagnostics in `result.errors` (the fixture `imports-and-exports.jl` surfaces one unexpected node at line 79). No syntax error is attached to a symbol. |
| decorators/attributes | no, as a symbol field | Published as `decorates` relationships (2,394 edges / 379 files) with `decoratorName`, `decoratedKind`, `isMacroDecorator`. A symbol carries no `decorators[]`; `@inline f(x) = x` declares `f` and the decorator macro is the edge's target. |
| visibility / export state (extra) | visibility not extracted | Every symbol carries the engine default `visibility: "public"` because no arm sets the field. Julia's export state is recorded on the declaration's metadata (`isExported`, `exportForm`) when the file declares it, and as the `exports` relationship (2,797 edges / 207 files, `declaresNothing: true`). |
| declaration form metadata (extra) | yes | `metadata.declarationForm` (`struct_definition`/`abstract_definition`/`primitive_definition`, `short_form_assignment`, `module_assignment`, `parametric_alias`), plus `isMutable`, `isStructField`, `isMacro`, `hasBlockBody`, `binding`. |

**Measured over the population:** 0 empty or unknown `SymbolKind`, 0 empty symbol names, 0 crashes, 0 structural fallbacks; **365 of 1,985 files (18.4%) yield zero symbols** and are listed by name in the census output. Every figure here is reproduced by the census and held by `doc-tables-check.ts` ([§ A gate that reads this file's own tables](#a-gate-that-reads-this-files-own-tables--311-cells)).

## Relationship ontology

Rows below are the fourteen engine types (`src/ast/types.ts` `RelationshipType`), in the register's order. `emitted?` is a claim about the **production path** (`parseFile` → `getAnalyzer("julia")` → `RealJuliaAnalyzer.analyze`), not about the analyzer in isolation.

Edge counts and true distinct-file counts are `validation/m14/measurements/julia-extended-census.json`. The resolution triple is the `project` block of ~~validation/m14/measurements/julia-gate-whole-2026-10-28c.json~~ (1,985 admitted, 1,985 parsed, 0 failed, 0 degraded, 14 repositories), whose `resolved + ambiguousByDecl + unresolved + bindingVerified + markedExternal` **partitions every type exactly**. No edge in this lane carries confidence below 0.9.

| Relationship type | Emitted? | How resolved | Confidence model |
| --- | --- | --- | --- |
| `calls` | **EMITTED** — relationship row, **121,911** edges / 1,854 files | callee spelling from `call_expression`; qualified paths kept whole (never collapsed to the leaf); macro applications flagged `isMacroCall`, C symbols `isForeignCall` + `foreignSymbol`/`foreignLibrary`; source is the enclosing declared scope or synthetic `global`. Per-project (2026-10-28 arm): 47,791 resolved / 40,535 ambiguous / 33,612 unresolved (39.2% resolved). | conf **1.0** on every row; `evidenceClass` `usage_contextual`; 0 edges under 0.7; `heuristic=0` in every F5 rotation. |
| `extends` | **EMITTED** — **2,522** / 536 | declared supertype from the type head's `<:` chain, both links of a chain; `isSubtype: true`; a self-supertype (`struct Foo <: Foo`, 2 corpus sites, both julia's own error tests) is refused. Per-project: 1,429 / 455 / 638 (56.7%). | conf **1.0**; `structural`; 0 edges under 0.7. |
| `implements` | **NO** — RULED (grammar-absence, JUL-D2) | not emitted; no conformance clause exists to resolve. The wired grammar declares 245 ids / 224 unique names and 0 express a conformance relation; over 1,985 files the grammar produces 149 distinct node types and 0 of the 12 candidate conformance node types; the 449 nearest sites (`<:` naming a same-file `abstract type`, 87 files) are published as `extends`. | 0 edges, so no confidence; the ruling is falsifiable by a non-zero candidate node type or an `implements` row that is not a subtype relation (`script/m14/julia-ruled.ts`, `JULIA_RULED`). |
| `instantiates` | **EMITTED** — **3,459** / 533 | call whose callee names a type declared in this file, `isTypeConstruction: true`; a qualified constructor is a construction only when the qualifier is a module of this file. Per-project: 3,459 / 0 / 0 (100%). | conf **0.9**; `usage_contextual`; 0 edges under 0.7. |
| `uses` | **EMITTED** — **37,091** / 1,480 | field member from `field_expression` (the receiver is never the edge; the first version inverted every field read); quoted operator members unwrapped (`x.:(==)`); `isFieldRead` + `isOperatorMember`. Per-project: 19,308 / 10,728 / 7,065 (52.0%). | conf **0.9**; `usage_contextual`; 0 edges under 0.7. |
| `imports` | **EMITTED** — relationship **and** `ImportInfo[]`, **3,384** / 961 | module path or selected name from `using`/`import`/`selected_import` (`using A, B` names two modules; the 17-module `DataFrames.jl:3-19` statement is one line); source is the importing scope or `root`; `importRenamed` distinguishes `import A as B` from `using A: x`. Per-project: 954 resolved / 335 ambiguous / 851 unresolved / 1,244 external-by-import (28.2% resolved). | conf **1.0**; `import_based`; 0 edges under 0.7. |
| `exports` | **EMITTED** — relationship **and** `ExportInfo[]`, **2,797** / 207 | owning module or `root` → exported binding name; asserts no kind (`declaresNothing: true`); a `public = expr` contextual-keyword misparse is refused when the statement's first named child is an `ERROR` (2 statements refused, ~115 real exported names kept). Per-project: 1,972 / 496 / 329 (70.5%). | conf **1.0**; `import_based`; 0 edges under 0.7. |
| `overrides` | **EMITTED** — **3** / 3 | a later declaration of the same (name, signature, `where` clause) in the same declared owner; edge runs enclosing declared owner → method name, `metadata.replacesLine` names the displaced site; four guards (unconditional position, not a local binding, enclosing scope differs, declared owner) refuse 414 candidate pairs. 3/3 resolved both ends (100%). | conf **1.0**; `structural`; 0 edges under 0.7. |
| `references` | **EMITTED** — **52,098** / 1,664 | declared-type references from typed expressions, annotations, `where` bounds and parametric heads, `isTypeReference`; a nested `field_expression` publishes the whole dotted path with `isQualifiedReference`. Per-project: 21,698 / 12,307 / 18,117 (41.6%). | conf **1.0** on the declaration walk, **0.95** on the qualified-reference path; `import_based`; 0 edges under 0.7. |
| `contains` | **EMITTED** — **14,800** / 910 | owner → `owner.member` key, where the target string equals the member's own `qualifiedName`; resolved on the SOURCE; same-named siblings collapse because the dedup key carries no line. Per-project: 14,803 / 0 / 0 (100%). | conf **1.0**; `structural`; 0 edges under 0.7. |
| `decorates` | **EMITTED** — **2,394** / 379 | declaration → decorator macro name (direction fixed by `src/ast/types.ts`: decorated declaration → decorator); the whole macro argument list is scanned because `@doc "…"` puts a string first; `@time f(1)` stays `calls -> time`. Per-project: 345 / 1,335 / 714 (14.4%). | conf **1.0**; `evidenceClass` **not assigned** — `classifyEvidenceTier` has no arm for this type (declared gap below). |
| `renders` | **NO** — RULED, ladder walked, 0 sites | 0 of 224 declared names and 0 of 149 produced node types name a rendering construct; the nearest construct is 3 ordinary `calls -> render` edges in 2 files. | 0 edges, so no confidence; the ruling is retired only by its stated falsifier (see [§ `renders`](#renders--ruled-ladder-walked-0-sites)). |
| `mixes_in` | **NO** — RULED, ladder walked, 0 sites | 0 of 224 declared names and 0 of 149 produced node types; the nearest construct is 1,706 `<:` clauses in a declared type's type head across 390 files, all published as `extends`; the corpus carries one lexical mention of `mixin`, in a comment. | 0 edges, so no confidence; falsifier stated in [§ `mixes_in`](#mixes_in--ruled-ladder-walked-0-sites). |
| `part_of` | **EMITTED** — **826** / 211 | `include("literal path")` → the file's basename with extension; `partRole: "library"`, `partPath` keeps the written path, `isJuliaInclude`; a variable/`joinpath(...)` include stays `calls` (`isDynamicInclude`) and a shadowed `include` becomes a call to the local binding. Per-project: 0 / 0 / 826 — **0 resolved by construction**, because the lane publishes no file symbol. | conf **1.0**; `evidenceClass` not assigned (same gap); all 826 are unresolved by construction and declared. |

Two template rows are **not** engine types here and are deliberately omitted from the claim table: `depends` (dependency is expressed by `imports`, `part_of` and `extends`; no `depends` rows are emitted) and `field_access` (a field read is published as `uses` with `isFieldRead`, not as its own type). The two declared gaps: `decorates` and `part_of` were added after `classifyEvidenceTier`'s arm set, so their rows carry confidence but no `evidenceClass`; their resolution triples are the arm's own and the `part_of` zero is by construction, not a failure.

**Coverage arithmetic: 11 implemented / 11 applicable.** The ten canonical types julia expresses plus the two extended types (`decorates`, `part_of`) are implemented; the denominator is 14 engine types minus the three rulings (`implements`, `renders`, `mixes_in`). `script/m14/spec/julia-completeness.json` also partitions the grammar: **33 handled node types, 57 walked-and-silent types, 0 confirmed emission gaps** (the two silent call shapes — `adjoint_expression` `A'` and `broadcast_call_expression` `f.(x)` — were closed and publish `calls`). The verdict is a statement about TYPES, not about every edge: the whole-population arm's own verdict is **FAIL** on clause 1 (111,762 resolved of 241,349 edges, 46.3%; 66,191 ambiguous, 1,244 external, 62,152 other unresolved, 0 unclassed) and this page does not relabel it — see [§ The completion verdict](#the-completion-verdict-and-the-residual-it-does-not-claim).

## Confidence

**Verdict: the column is HONEST and it is a statement about the SPELLING, not about a resolution. It is not
decoration, and it is not a distribution — it is a two-value contract, and the reason it has no spread is
that julia's analyzer never chooses a binding.**

The question was raised because this is the only lane of the wave with essentially no confidence
distribution (100% of `calls` at 1.0, 100% of `uses` at 0.9). The honesty contract's test — *a distribution
dominated by sub-0.7 rows is a heuristic, not a fact* — cannot be answered by a histogram alone: a flat
column is either a lane that only emits facts or a lane whose number is a sticker. It was settled by
measuring **which emission sites could emit a row the analyzer is NOT sure about**, at the site, in the
analyzer — not from stored rows, because `parallel-indexer.ts:6486` stores `rel.confidence || 1.0`, so a
forgotten field and a stated 1.0 are the same cell in the store.

### The column's meaning, from the contract

`src/ast/engine.ts:590` states the type and its range (`confidence?: number // 0.0 to 1.0`) and nothing
more. The meaning is set by this lane's own emission sites, and it is uniform: **confidence grades how
directly the TREE states the relation that was emitted.** It does not grade whether the target is the
RIGHT declaration — that is resolution, and it is a different column entirely (`resolved` / `ambiguous` /
`unresolved`, measured by `incoming-gate.ts` and reported in the ontology table above).

There are exactly **three** values in the lane, and each is a rule rather than a value typed at a site:

| value | rows | what it asserts |
| --- | ---: | --- |
| **1.0** | every type except `uses`/`instantiates`/qualified `references` | the relation is **written in this file**: an invocation expression exists, a declaration head names a supertype, a struct body names a field, `include("…")` names a path. Nothing is inferred between the syntax and the claim. |
| **0.95** | 39 of 2,342 `references` (DataFrames.jl) / 144 of 9,174 (julia) | a **qualified** reference (`Base.Iterators.Pairs`): the path is stated, but julia spells namespace access and field access with the same node, so the edge carries one step of syntactic doubt. |
| **0.9** | all `uses`, all `instantiates` | `uses` is a **field read** — the member name is stated, but whether the receiver is a value or a namespace is not (`obj.field` and `Base.f` are the same node); `instantiates` is a **construction call** — the callee names a type, and that the TYPE is being constructed rather than some function named like it takes the rare `TYPE_DECLARATIONS` collision to doubt. |

**No value is below 0.9, and that is the defect's absence rather than its presence:** this analyzer has no
name-resolution branch, so it has no row whose provenance is "a guess between candidates". Where the row
makes no claim about a binding — it publishes the bare spelling — the doubt is recorded in the **gate's**
column (`ambiguous`), not by lowering this one. That is the arrangement the rest of this section measures
rather than asserts.

### The four classes where a guess COULD hide — checked at the emission site

Each was measured on two arms (repo `DataFrames.jl`, 73 files, 10,286 edges; repo `julia` contiguous
120-file prefix, 35,862 edges — the second chosen because the first carries **zero** `ccall` and a class the
population cannot reach is not measured). Instrument `script/m14/julia3-confidence-census.ts`; evidence
`validation/m14/measurements/julia3-confidence-df-2026-12-02.{txt,json}` and
`…-julia120-2026-12-02.{txt,json}`.

| doubt class | rows (DF / julia-120) | confidence | why 1.0 is honest |
| --- | ---: | --- | --- |
| **multi-method dispatch** (one file, one kind, N methods) | 2 / 14 | **1.0** | the target is the **leaf spelling the source wrote**; `f(x)` emits `calls -> f`, never `calls -> f's second method`. N methods of one name is ONE binding in julia, so there is no choice to be unsure between. |
| **`Base.<leaf>` extension** (the pass-2 fix) | counted under cross-owner, e.g. `size`, `length` | **1.0** | the fix changed which spelling the DECLARATION publishes (`name` = leaf); it changed no call site and no target. The call was always `calls -> length` written bare in the source. **The leaf-matched call is certain about the spelling by construction** — the leniency is in the gate's `--binding-collapse`, which is a resolution rule, not an emission one. |
| **ambiguous leaf** (cross-owner: N files declare it) | 1,843 / 7,568 | **1.0** | the row carries the **bare name** and makes no claim about which owner. Verified structurally: **1,115 of 4,636 call sites** (DF) carry more than one `calls` row and every extra row is a second written invocation on the same line (`DataFrame(rand(…))` → two calls), never a second candidate for one invocation. A guess would show as N rows for one site; zero such rows exist. |
| **the 513-row cross-owner channel** | 1,843 / 7,568 contain it | **1.0** | these are the rows a receiver channel would resolve. They are published as `ambiguous` by the gate and as 1.0 by the analyzer, and the two are consistent because they answer different questions: *"was this call written?"* (yes — 1.0) versus *"which of the 7 `show` declarations?"* (unknown — `ambiguous`). |
| **`ccall` into C** (a name in a **string literal**) | 0 / 918 `calls:ccall-foreign` | **1.0** | the C symbol gets its own edge (`calls -> jl_stored_inline`) marked `isForeignCall` + `foreignSymbol` + `foreignLibrary`, plus the `calls -> ccall` edge. The source states the symbol in the literal, so the spelling is certain; **the edge does not claim a Julia binding**, which is what makes 1.0 correct rather than an overclaim. `DataFrames.jl` holds no `ccall` at all — the class is unmeasured on that arm, and the 918 are the julia arm's ONLY evidence for it (37 of them are also `bare:declared-nowhere`, i.e. C symbols matching no Julia declaration). |

**Two controls make the zeros mean something.** The absent-confidence detector is exercised against six
planted records (number, 0-free number, `undefined`, `null`, `NaN`, string `"1.0"`) before any corpus row is
read, and all six are distinguished — so `ABSENT 0` is not a detector that never looks. And the
**1.0-is-a-name** control asserts that no 1.0 row carries a non-name target (a span, a newline, a `$(…)`
splice): `31,216` rows at 1.0 on the julia arm, **0** with a non-name target, and **0** non-name target rows
at any confidence in the whole arm. A 1.0 attached to a span would be a fabrication at maximum certainty;
there is none.

### What this verdict does NOT claim

A 1.0 means the analyzer is certain the relation was **written**, not that the edge **resolves**. The
whole-population arm reads 111,762 resolved of 241,349 edges (46.3%) with 66,191 ambiguous — **so a reader
must not read "100% at 1.0" as "100% correct".** The two columns answer different questions, and the honest
reading of julia's flat column is: **this lane emits no low-confidence row because it emits no inferred
row.** Where it cannot name a binding, it publishes the spelling and lets the gate record the ambiguity,
which is a more honest arrangement than a fabricated 0.6.

**No fixture and no mutant are owed by this verdict** — it is a measurement of what the sites already do,
not a change. The column was left exactly as it was.

## Supported constructs

Each fixture is `validation/m14/fixtures/julia/<name>.jl` with `<name>.expectation.json` beside it.

- **Modules and scope** — `module`, `baremodule`, nested modules, `include`d fragments and file-scope code; 71.9% of admitted files declare no `module` block, so most declarations publish at file scope. `modules-and-scope.jl`, `part-of-include.jl`.
- **Types** — `struct`, `mutable struct`, parametric `struct S{T<:Real} <: A`, `abstract type` (with body, P4), `primitive type`, typed struct fields, and type aliases `Dims{N} = NTuple{N,Int}` (43 corpus sites; published as `class` + `contains` after JUL-D22). `struct-fields.jl`, `dispatch-and-hierarchy.jl`.
- **Functions in every declaration form** — long form, short form `f(x) = …`, `f(x)::T = …` (a `typed_expression` left side), `f(x) where {T}` (a `where_expression`), `A.B(x) = …`, operator-named functions (P5), callable/overloaded structs, and the two call shapes with no `call_expression`: `adjoint_expression` (`A'`, 22 corpus files) and `broadcast_call_expression` (`f.(x)`, 74 files). `callable-shapes.jl`, `dispatch-and-hierarchy.jl`.
- **Keyword parameters** — `f(a; x=1, y::Int=2)` and `f(a; kwargs...)` parse as `named_argument`/`splat_expression` inside `argument_list`; the keyword binding is collected as a local binding, so a call through it publishes `owner\0name` with `metadata.localBinding` (F1 anchor in `dispatch-and-hierarchy.jl`). `dispatch-and-hierarchy.jl`.
- **Macros** — `macro m() … end`, macro applications as `calls` (`isMacroCall`), and a macro applied to a declaration as `decorates` (`@inline function f`, `Base.@kwdef mutable struct S`, `@doc "…" function g`, `@inline h(x) = x`), with `@time f(1)` kept as a call. `macros-and-foreign.jl`, `decorated-declarations.jl`.
- **Foreign calls** — all three `ccall` spellings (`ccall(:sym, Cint, ())`, `ccall((:sym, :libc), …)`, `Base.@ccall strlen(…)`): the edge is kept, carries `isForeignCall`/`foreignSymbol`/`foreignLibrary`, and **no C symbol is published as a Julia symbol**. `macros-and-foreign.jl`.
- **Imports and exports** — `using A, B`, `using A: x` (`selected_import`), `import A as B` (`importRenamed`), relative `import .Foo`, `export`, and `public` as a contextual keyword; 596 statements in a 400-file draw resolve to **52 distinct shapes** (32 two-path, 12 three-path). `imports-and-exports.jl`.
- **Supertypes and `where` bounds** — `<:`, parametrized supertypes, `where {T<:Real}`, `f{T<:Real}(x)` (no `where_expression` at all), type-head bounds, and `>:` upper bounds. `extends-shapes.jl`, `dispatch-and-hierarchy.jl`.
- **Method redefinition** — same name + same signature + same `where` in the same declared owner, long and short form, behind four refusal guards. `method-redefinition-overrides.jl`.
- **File inclusion** — `include("literal")` → `part_of`, including an include inside a callable; a variable/`joinpath(...)` include stays `calls` with `isDynamicInclude`, and a locally shadowed `include` becomes a call to that binding. `part-of-include.jl`.
- **Ruled constructs' nearest neighbours** — `renders`/`mixes_in`-like sites are pinned as forbid rows beside an implemented `decorates` row. `extended-values.jl`.
- **Fixture lane:** `bun run script/m14/run-fixtures.ts --lang julia` → **11 pass, 0 fail** (re-run for this page). Expectations are authored from Julia semantics **before** the analyzer runs, and `expectSymbols` matches name AND kind, not name alone. The suite has caught 3 analyzer defects **and 2 errors in its own expectations**; the mutants are in [§ The fixture lane and its mutants](#the-fixture-lane-and-its-mutants).

## Unsupported / explicit-unknown constructs

Every construct this lane does **not** emit, with the reason and the evidence — declared here rather
than silently dropped. A construct absent from this table and from `## Supported constructs` is an
oversight, not a ruling. Every path below was existence-checked (`test -e`) before it was cited, and
every count is the committed artifact's own row rather than a projection.

| construct | status | why | falsifier / evidence |
| --- | --- | --- | --- |
| `implements` | **RULED ABSENT — GRAMMAR-ABSENCE** | Julia's grammar declares no conformance relation at all. Its nearest construct is `<:` naming an `abstract type`, and every such site is already published as `extends` | 0 of 224 declared vocabulary names in the served wasm express protocol conformance (the same scan over `wasm/tree-sitter-typescript.wasm` returns 6), and 0 of 12 candidate node types occur across the 149 observed node types over 1,985 files; the census counts 449 `<:`-to-`abstract type` sites in 87 files, all published as `extends`, and `types.implements.edges` is 0 in `validation/m14/instruments/julia/incoming-declaration.json`. Raw: `validation/m14/fixtures/julia/measurements/census-whole-corpus-2026-10-09.txt`; the ruling is `script/m14/spec/julia-completeness.json` `coverage.excluded` |
| `renders` | **RULED ABSENT — LADDER WALKED** | No build of the vendored grammar expresses a render relation, so there is no construct to derive it from. The nearest corpus construct is an ordinary call named `render(...)` and is published as `calls` | ladder walked on all rungs unavailable, each counted rather than dismissed (`script/m14/spec/julia-completeness.json` `coverage.excluded[1]`); 3 `render(...)` call edges in 2 files, published as `calls`; `types.renders.edges` is 0 |
| `mixes_in` | **RULED ABSENT — LADDER WALKED** | Julia has no mixin-inclusion verb: a type has exactly one supertype position, which is `extends` | 0 of 224 declared names and 0 of 149 produced node types; the nearest construct is the single-supertype `<:` clause, counted at **1,706** sites in a declared type's `type_head` and already published as `extends`; `types.mixes_in.edges` is 0 |
| `part_of` | **EMITTED, BUT 0 RESOLVED BY CONSTRUCTION** | `include("literal")` is a real file-dependency edge and is emitted; its **target is a file basename** and this lane publishes no file symbol, so no declaration key can answer it | 826 rows, **826 unresolved, 0 resolved** — a property of the target, not a resolution defect. The written path survives in `metadata.partPath`. `src/ast/types.ts:162-190` defines the value and makes `metadata.partRole` **mandatory** on every row; this lane's rows are directive-direction (source = the file carrying the directive) |
| `depends` | **RULED ABSENT — NO EMITTER EXISTS IN THE FLEET** | Not a per-language construct at all: `src/ast/types.ts:220-226` records that `DependsOn` was **removed** (it meant two different strings in different files, a silent data-corruption class) and the surviving `depends_on` is `DependsOnDerived`, a **derived-only** member living in `src/ast/graph.ts:82` | no analyzer in `src/ast/` imports or emits it — `grep` over the analyzer directory returns 0 emitters; julia declaring it absent is therefore not a language finding |
| parameters | **NOT SYMBOLS, BY CONTRACT** | The repo's standing negative contract (`SymbolKind` has no `Parameter` member; csharp M12.07 `ParamsAreNotSymbols`). They are still **`uses` reads** | the incoming census counts **5,426** endpoints in that state; 0 symbols carry a parameter name |
| local bindings inside a body | **NOT MEMBERS** | A `let`/`for`/`do`/`quote` binding owns its scope and is published as `variable`, never as a member of the enclosing module or type | `SCOPE_TRANSPARENT_MACROS` (`real-julia-analyzer.ts:203`) is declared from Julia's own semantics, not from the analyzer's output; the `contains` oracle applies the same five names from the other side |
| return type | **NO DECLARED RETURN TYPE EXISTS** | Julia has no return-type declaration. `f(x)::T = …` is a `typed_expression` and publishes a **`references` edge to `T`** | reading the wrapper instead of the callable once published `Float64` as the function's name (JUL-12; the mutant set in `script/m60/julia-mutants.ts` pins it); the persisted `returnType` field is null for this lane |
| docstrings as a symbol field | **EXPLICIT-UNKNOWN AS A FIELD** | No docstring is attached to a symbol. `@doc "…" function g` is a macro application and publishes a `decorates` row instead | `docstring` is null on every persisted symbol; the relation is carried by `decorates` (2,394 rows / 379 files) |
| `@generated` function bodies | **EXPLICIT-UNKNOWN — THE TREE HOLDS THE DECLARATION, NOT THE GENERATED TEXT** | the body is an ordinary tree at parse time; `@generated` is a macro application and publishes a `decorates` row like any other macro. Nothing is claimed about the code Julia *will* produce | the declaration is published (`function` symbol + `decorates` row); no fixture claims a generated body's contents |
| macro expansions / `eval` / `include` computed at runtime | **EXPLICIT-UNKNOWN — OUTSIDE THE AST** | A macro body tree is not in the file; `eval` and a non-literal `include` name a binding or path only at runtime | a variable/`joinpath(...)` include stays `calls` with `isDynamicInclude` (`real-julia-analyzer.ts:1426-1446`) rather than fabricating a file edge |
| `ccall` C symbols as Julia bindings | **REFUSED, NOT UNKNOWN** | A `ccall` names a **C** symbol, which is not a Julia binding. The edge is kept and marked; no C symbol becomes a Julia symbol | the incoming census counts **1,184 `calls` edges** in this bucket; `isForeignCall` / `foreignSymbol` / `foreignLibrary` carry the fact; a fixture forbid row pins it |
| cross-file method resolution | **DEGRADED WITHOUT AN INDEX** | `unresolved` in this lane means the analyzer's own file scope, not a symbol index: there is no `INDEX_SPECS` entry for julia, so a method called in a function body cannot see which OTHER file declares it | declared in `validation/m14/instruments/julia/incoming-declaration.json` `resolution_caveats.indexNo` |
| non-Julia IR test dumps in the corpus | **EXCLUDED BY CONTENT, AND STATED** | 17 files are IR test dumps in an s-expression notation, not Julia. They are identified by **content**, because a name-based exclusion would hide a real grammar defect on a file that happened to sit there | they hold 10,308 ERROR nodes and are counted, not dropped: **177 of 966** files carry ERROR nodes excluding them, **205 of 941** including them |

**The two constructions this page must never fabricate, and how the line is held.**

- `<:` is **`extends` at a declaration and a TYPE-BOUND in a `where` clause.** `abstract type X <: Y`
  and `struct X <: Y` publish `extends`. `f(x::T) where {T<:Real}` publishes **nothing** to `extends`
  — a bound constrains a parameter, it does not inherit. Reading the bound as a supertype once
  published `Circle <: Real` for a parameter (JUL-7) and is the reason the rule is written down here
  rather than inferred per call site.
- **Multiple methods of one name are not duplicates and are not `overrides`.** Julia's method table
  holds one entry per *(name, signature)* pair, so `f(::Int)` and `f(::String)` are two distinct live
  methods of ONE symbol. `overrides` is published **only** when the *same* name **and** the *same*
  signature are redefined in the same declared owner and the redefinition is unconditional — 417
  redefinition declarations across 109 files, of which 130 across 51 files are unconditional and
  therefore publishable, while the production arm's `overrides` reads **3** edges. The gap between
  130 and 3 is the four refusal guards, not a missing emitter; the guards exist because a
  version-guarded or conditionally-executed redefinition will not actually replace the method
  (JUL-15). A second method of the same name is **never** an `overrides` row.

## Regex inventory

**Zero regex literals remain in this analyzer, and the committed census carries no julia row to classify.** `validation/m12/results/regex-census.json` (generated 2026-11-01) scans 50 analyzers at HEAD and records `totalRegexUsages: 0` with an empty `perFile`, so there is no per-line entry for julia; the analyzer predates that census, and a census row is a verifier-written results artifact this lane may not edit. The nine usages that existed were eliminated, and the table below classifies every one of them:

| Line | Regex | Receiver category | Classification | Justification |
| --- | --- | --- | --- | --- |
| removed from `real-julia-analyzer.ts` (4 sites) | `/^@/` | `macro_identifier` leaf | **eliminated** | replaced by the prefix test `stripSigil(text, "@")` — a character comparison, not a pattern |
| removed (2 sites) | `/^:/` | `quote_expression` leaf | **eliminated** | replaced by `stripSigil(text, ":")` |
| removed (1 site) | `/^:\(|\)$/g` | quoted operator member | **eliminated** | replaced by `unquoteOperatorMember(text)`, which tests the two delimiters as characters |
| removed (2 sites) | `/\s+/g` | signature key | **eliminated** | replaced by `collapseSpace(text)`, a single character scan |
| analyzer at HEAD | **none** | — | **zero unclassified** | measured 0 regex literals in `src/ast/real-julia-analyzer.ts`; the four groups above are the whole historical inventory and each is eliminated with a stated replacement |

Rule: **zero unclassified regex** — satisfied: 0 analyzer regexes, and no `replaceable`/`needs_review` entry remains. The census had 10 regexes of its own, now in the lane's lexical scanner `validation/m14/fixtures/julia/text-util.ts`, and `script/m14/oracles/julia-calls.ts`'s `/^@/` was replaced the same way. After the change the shared scanner finds **0 julia regex usages**; `script/m12/verify-regex-census.ts` passes with julia absent from its entries — a gap in that gate, not a clean bill (§8 row 15) — and the lane's text handling is covered by fixtures. Declared scanner limitation: it is lexical, handles comments/strings/template interpolation, and does **not** disambiguate a `/` that opens a regex from division; its input contains no division expression and it prints the count it feeds on every run.

## Complexity envelope

**Declared budget: none — julia is absent from the budgeted complexity gate entirely.** `script/m60/analyzer-complexity-gate.ts` prints 44 lanes and no julia row; `validation/m60/analyzer-budget-register.json` has no julia entry; ~~validation/m12/results/julia-complexity.json~~ does not exist; and ~~validation/m12/fixtures/julia~~ does not exist, so the shared M12 harness (`script/m12/measure-analyzer.ts`) exits before timing. There is therefore **no budgeted lane for this lane to regress**, and the envelope below is the lane-owned measurement in `validation/m14/fixtures/julia/envelope.ts` (through production `parseFile`, writes nothing; #909 requires the file-set digest, byte distribution and measured load beside any ms/file).

| Run | files | symbols | relationships | wall ms | symbols/s | relationships/s | peak RSS |
| --- | --- | --- | --- | --- | --- | --- | --- |
| envelope, draw `36cef2786b320821`, stride 4, load1 15.70 / 8 cores | 400 | 6,970 | 46,525 | 38,999 | 179 (computed) | 1,193 (computed) | **not measured** |
| envelope, same draw, earlier run, load1 11.21 | 400 | 6,970 | 46,263 | 39,811 | 175 (computed) | 1,162 (computed) | **not measured** |
| envelope, same draw, `--record` comparison run | 400 | 6,970 | 46,525 | not printed (ms/file **111.50**) | not printed | not printed | **not measured** |
| whole corpus, § Measured corpus | 1,985 | 38,155 | 238,065 (nine types) + 1,674 `decorates` + 373 `part_of` | 167,613–207,989 across repeated runs | not printed with the timing | not printed with the timing | **not measured** |

- The instrument prints `throughput: 1,372 outputs/s` and `116.3 relationships/file` for the recorded 400-file run. The committed basis is `validation/m60/results/julia-envelope-baseline.json` (key `36cef2786b320821:400`: 116.313 relationships/file, 17.425 symbols/file, 46,525 relationships, 6,970 symbols, msPerFile 191.46) and comparison is **refused** when the file-set digest differs — a different draw is a different measurement.
- **ms/file is not a regression signal on this shared box.** The same draw and payload measured 97.50, 99.53 and 111.50 ms/file across runs while `relationships/file` did not move, and the earlier ON/OFF import-emission A/B reversed sign (ON faster in 3 of 3 interleaved rounds). The load is printed beside every number for exactly that reason.
- **Peak RSS was never measured for the envelope.** The only memory measurement on this lane is `validation/m14/fixtures/julia/tree-lifetime-probe.ts`: three passes over all 1,985 files, retain vs free — RSS 587→649 MB when trees are retained (1,928 of 1,985 files throw by pass 3) versus 124→78 MB with `tree.delete()` (0 throw); the exhaustion is inside the wasm module's linear memory, not host heap.
- **Hot-path audit: the one per-symbol full-tree walk was found and removed.** `complexity()` used to be called once per symbol over the FILE's tree, giving every symbol the file's complexity — `test/core.jl` took 228 s alone and the corpus 969 s. It now walks only the symbol's own subtree (iterative stack, 200,000-node guard; `test/core.jl` 728 ms, corpus 168–208 s); the residual is tree-sitter's own `parse()` (worst file 16.7 s in `parse()`, 124 ms in the analyzer). No O(n²) scan remains: relationship dedup is one `Map` keyed by type and source→target, declared-type/kind lookup is a `Map` keyed by name, and trees are freed after each file. Re-derive with `npx tsx validation/m14/fixtures/julia/envelope.ts --files 400`.

## Differential ground truth

- **~~validation/m12/ground-truth/julia.json~~ does not exist.** This lane has no hand-authored M12 ground truth, and this page will not claim one. What exists at the M12 path is a **grammar-validity** differential only: `validation/m12/results/julia-differential.json` (generated 2026-09-30) compares the grammar against **Julia 1.11.3's own parser** via `Meta.parseall` (no shared code, grammar, parse table or data model) over 966 tracked files of `JuliaLang/julia` — 949 compared, **772 clean / 177 rejected-by-tree-sitter**, 0 files Julia rejects that tree-sitter accepts, agreement **81.35%**. Its scope line says outright that it is *not* a symbol or relationship differential; it predates the P2–P6 grammar patches (PIN.md records P6: 21 files fixed, 0 broken, 1,964 unchanged).
- **Relationship ground truth is lane-owned and deterministic.** Seven oracles in `script/m14/oracles/` — `julia-calls`, `julia-refs`, `julia-contains`, `julia-type-edges`, `julia-imports`, `julia-exports`, `julia-overrides` — each written from Julia's own rule and sharing no rule table, key set or resolver with the analyzer. `validation/m14/fixtures/julia/direct-oracle-check.ts --files 1985` drives both sides over the whole population; the record is ~~validation/m14/measurements/julia-direct-oracle-whole-2026-10-28g.txt~~ (1,985 files, 14 of 14 projects, grammar-unreadable 0, `parseFile` threw 0):
- **Result, whole population:** truth 148,215 vs analyzer 148,267 → **covered 148,099 (99.9%), missing 116, unexplained 168, overall unexplained rate 0.1%.** No precision/recall/FP/FN rates are computed for this lane: the instrument is a name-keyed coverage comparison (`covered`/`missing`/`unexplained`), and its disagreement is classified rather than netted — 109 of the 284 disagreement rows are the SAME edge keyed differently (`same-leaf-under-another-qualifier`: 59 unexplained + 50 missing), leaving **109 unexplained + 66 missing** as the genuine different-leaf residual. Four of the eleven labels are TARGET-only (`calls`, `uses`, `references`, `instantiates`), so their sources are unexamined by any oracle and the artifact carries the honest `srcUnverified` cost per label; the other seven are compared on both ends.

| label | verified side | truth | analyzer | covered | missing | unexplained | covered% |
| --- | --- | --- | --- | --- | --- | --- | --- |
| `calls` | TARGET only | 74,202 | 74,240 | 74,185 | 17 | 55 | 99.9% |
| `uses` | TARGET only | 23,657 | 23,649 | 23,649 | 8 | 0 | 100.0% |
| `references` | TARGET only | 21,658 | 21,653 | 21,599 | 59 | 54 | 99.8% |
| `contains` | both ends | 14,778 | 14,803 | 14,760 | 18 | 43 | 99.7% |
| `extends` | both ends | 2,522 | 2,522 | 2,522 | 0 | 0 | 100.0% |
| `instantiates` | TARGET only | 1,996 | 1,996 | 1,996 | 0 | 0 | 100.0% |
| `imports` | both ends | 3,381 | 3,384 | 3,372 | 9 | 12 | 99.6% |
| `exports` | both ends | 2,797 | 2,797 | 2,794 | 3 | 3 | 99.9% |
| `decorates` | both ends | 2,395 | 2,394 | 2,393 | 2 | 1 | 100.0% |
| `part_of` | both ends | 826 | 826 | 826 | 0 | 0 | 100.0% |
| `overrides` | both ends | 3 | 3 | 3 | 0 | 0 | 100.0% |
| **TOTAL** | — | **148,215** | **148,267** | **148,099** | **116** | **168** | **99.9%** |

- **The shared F5 harness compares six labels and cannot see the other three.** `script/m14/differential.ts` samples a rotating draw of the 941-file julia repo (`LANG_REPOS` is one corpus directory per lane); its stable facts are structural: **six labels compared** (`calls`, `contains`, `extends`, `instantiates`, `references`, `uses`), **`imports`/`exports`/`overrides` absent from both columns** (DERIVATION wiring gap, §8 row 3), `heuristic=0`, and an unexplained rate inside an **8.5–9.3% band across six recorded draws**. Per-draw counts move and must not be quoted: `covered` moved 94.6–99.1% across six draws and `MISSING` 42–131 across three 40-file draws; the scoped sample's own hash moved between consecutive runs on an unchanged corpus (§8 row 11), so a like-for-like A/B of one scoped invocation is not available. The latest 200-file run read `analyzer-edges=20221 tree-truth=19052 covered=98.9% MISSING=213 unexplained=8.7%` and printed the `COMPARED WITH NO TRUTH: overrides` line. A scoped run writes **no artifact** by design.
- **Declared limitation:** an oracle is a second walker over the **same grammar**. A grammar bug shared by analyzer and oracle is invisible to every differential in this page, and no differential can see a relationship type neither side derives. Only the grammar inventory (instrument A) and the construct census (instrument B) measure absence.

## Corpus validation

- **Corpus target:** `validation/m12/corpus-manifest.json` → the julia row is `julia@6391263(sparse,clean)`, **941 tracked `.jl` files** across the whole `JuliaLang/julia` tree — the original M12 target; the manifest's own note records that 17 of those files are non-Julia IR dumps identified by content.
- **Population used by every number in this page: 1,985 admitted `.jl` files, no sampling, 14 projects** — `julia` 941, `Graphs.jl` 253, `Pkg.jl` 219, `StaticArrays.jl` 111, `Documenter.jl` 101, `Flux.jl` 100, `DataFrames.jl` 73, `LanguageServer.jl` 57, `Aqua.jl` 51, `Query.jl` 30, `json_jl` 25, `GLM.jl` 14, `DifferentialEquations.jl` 5, `nvim-treesitter` 5. The corpus root is shared with other lanes and not pinned; **0 `.jl` files are excluded over 512 KB** (the 1,176 non-`.jl` large files counted in the same root belong to other lanes).
- **Files / symbols / relationships / errors / timeouts** (whole-population arm `julia-gate-whole-2026-10-28c.json` plus the extended census over the same population and analyzer bytes):

| quantity | measured |
| --- | --- |
| admitted / parsed / failed / degraded | **1,985 / 1,985 / 0 / 0** (`population.excluded.overCap: 0`, 14 repositories) |
| symbols | **38,155** — function 21,638 · property 7,314 · constant 3,161 · class 3,128 · module 1,139 · macro 555 · variable 858 · interface 362 |
| relationships | **238,129** in the nine emitted canonical types; **241,349** emitted in all (+2,394 `decorates` +826 `part_of`); `implements` 0 (ruled) |
| errors | **0 crashes, 0 structural fallbacks, `parseFile` threw 0, 0 grammar-unreadable**; 365 of 1,985 files (18.4%) yield zero symbols (named in the census output); largest single file 1,818 symbols / 3,890 relationships |
| timeouts | **not counted by the census** — it records throws and degraded files, not per-file timeouts. The shared failure mode is a 120 s parse bomb (a skipped `clearTimeout` after a throwing parse), measured at width 8 in `validation/m14/fixtures/julia/engine-concurrency-probe.ts`; no rate is quoted because the trap is probabilistic (§8 rows 1, 2, 13, 14). |
| determinism | SHA-256 identical across a reused and a fresh analyzer instance |
| fixtures / mutants | **13 fixtures pass 0 fail**; **33 mutants, 33 killed, 0 survived** (`script/m14/mutate-analyzer.ts --lang julia`; record `validation/m14/measurements/julia-mutants-2026-12-02.txt`) |

- **Coverage gaps declared rather than averaged:** the corpus is **47.4% one upstream project** (941/1,985); three clone targets this network refuses (`Revise.jl`, `StructTypes.jl`, `Distributions.jl`) leave the corpus without an `eval`-heavy project and with the parametric numeric tower under-sampled; the 365 zero-symbol files are named, not counted away; 83 relationships are deleted by the shared noise filter on source-fragment targets and 123 more on well-formed targets containing `<`/`>` (§8 row 9). See [§ Known limitations](#known-limitations) and [§ Measured corpus](#measured-corpus).
- **Re-derive the population with** `npx tsx validation/m14/fixtures/julia/census.ts --json /tmp/census.json` (width 1; the width-dependent trap and the degraded-file accounting are in [§ The totals are a whole-population measurement only when the degraded count is 0](#the-totals-are-a-whole-population-measurement-only-when-the-degraded-count-is-0--and-saying-1-mb-fallback-was-wrong)), and its checked cells with `npx tsx validation/m14/fixtures/julia/doc-tables-check.ts --json /tmp/census.json`.
## What it extracts
- **Symbols**: modules, structs (`class`), `abstract type` (`interface`), functions, macros, struct
  fields (`property`), `const` bindings (`constant`), local bindings (`variable`)
- **Relationships**: `calls`, `uses`, `references`, `contains`, `extends`, `instantiates`,
  `overrides`, `imports`, `exports` — **all nine are emitted as relationship rows**, and `imports` /
  `exports` additionally fill the `ImportInfo[]` / `ExportInfo[]` channels from the same walk. Only
  `implements` is not emitted, and it is RULED with a corpus measurement. (This line said the
  opposite for `imports`/`exports` until this pass: it was a leftover from the two rulings that were
  later overturned, and it contradicted this file's own verdict table. See
  [§ `imports` and `exports` — two rulings overturned](#imports-and-exports--two-rulings-overturned).)
- **Payloads**: `declarationForm`, `isExported`, `isForeignCall`/`foreignSymbol`/`foreignLibrary`,
  `ffi: 1` (the C seam's cross-language contract, written beside `isForeignCall` at the `ccall`/`@ccall`
  emit site), `isTypeConstruction`, `isMacroCall`, `isTypeReference`, `isSubtype`, `isWhereBound`,
  `isFieldRead`, `isQualifiedReference`, `isOperatorMember`, `evidenceClass`, `replacesLine`,
  `isMethodRedefinition`, `via: "identical_signature_redefinition"`, `signature`, `decoratorName`/
  `decoratedKind`/`isMacroDecorator`, `isExternal`/`importForm`/`importRenamed`/`isImport`,
  `exportForm`/`declaresNothing`, `partRole`/`partPath`/`partSymbol`/`isJuliaInclude`,
  `isInclude`/`isShadowedInclude`/`isDynamicInclude`, `isOperatorApplication`/`spelling`,
  `isBroadcastCall`, `redefinition`/`declaredIn`, `localBinding`

  Every key on that list is written by this analyzer. `declarationForm` and `isExported` live on
  SYMBOLS (`export X` marks the declaration when it is already in the file); every other key lives on
  a RELATIONSHIP row. Verified 2026-12-15 against live emissions, not quoted from the engine's
  contract: the 941-file dump (`validation/second-lanes/julia/dump-emissions.ts`, 168,585
  relationships) carries 40 distinct relationship keys and no key on this list is absent from it;
  `declarationForm` was re-measured on `base/boot.jl` (202 symbols: `short_form_assignment` 137,
  `struct_definition` 45, `abstract_definition` 11, `primitive_definition` 9) and `isExported` on
  the 154 corpus files declaring `export`/`public` (187 symbols marked).

**Reproduce every number in this file:**

```
npx tsx validation/m14/fixtures/julia/census.ts --json /tmp/census.json       # the census, 1,985 files
npx tsx validation/m14/fixtures/julia/doc-tables-check.ts --json /tmp/census.json  # every table CELL vs the census
npx tsx validation/m14/fixtures/julia/overrides-differential.ts --json /tmp/ov.json
npx tsx validation/m14/fixtures/julia/direct-oracle-check.ts --files 40      # per-label, deterministic
npx tsx validation/m14/fixtures/julia/ruled-probe-check.ts                  # the implements ruling's 449/87
npx tsx validation/m14/fixtures/julia/arbiter-census-diff.ts                 # census vs arbiter, per type
npx tsx script/m14/firing-check.ts --files 120 julia                         # what FIRES, 120-file stride
npx tsx script/m14/firing-check.ts --files 2000 julia                        # …and over all 1,985
npx tsx script/m14/incoming-check.ts julia <5 files named in the INCOMING section>   # the reverse direction
npx tsx script/m14/differential.ts --lang julia --no-batch  # shared F5, scoped: writes NO canonical artifact
bun  run script/m14/run-fixtures.ts --lang julia
bun  run validation/m14/fixtures/julia/mutation-check.ts --all
npx tsx validation/m14/fixtures/julia/envelope.ts --files 400                     # the time envelope + load context
npx tsx validation/m14/fixtures/julia/engine-concurrency-probe.ts --files 400      # why the arbiter cannot finish
npx tsx validation/m14/fixtures/julia/core-wasm-race-probe.ts --rounds 24     # why the arbiter can die BEFORE reading a file
npx tsx validation/m14/fixtures/julia/arbiter-resume-probe.ts                  # the arbiter's tally is a function of its CHECKPOINT (1 second)
npx tsx script/m14/ontology-coverage-gate.ts julia --fresh                    # ONLY a --fresh run measures; without it a resumed run prints emitted 0/10
```

**The arbiter reports this lane, and on this run it agrees with the census edge for edge — but this
block is only reproducible on a run with NO checkpoint file, and re-running the command as printed
now prints `emitted 0/10`.** Measured 2026-10-05, same commit, same 1,985-file corpus, three runs:
run 1 (no checkpoint) prints the table below and exits 0; run 2 (checkpoint complete) prints
`emitted 0/10` with zero edges and exits 1; run 3 (`--fresh`) dies on the width-8 wasm trap. The
gate accumulates its tally inside the walk callback and the walk skips every path the checkpoint
already holds, so a resumed run measures nothing and then prints `1985/1985 files (100.0%)` with
`partial` false. **The block below is therefore a first-run artifact, and the command printed above it
does not reproduce it.** §8 row 14 carries the measurement and
`npx tsx validation/m14/fixtures/julia/arbiter-resume-probe.ts` reproduces the mechanism in a second.
The lane's own numbers do not depend on the arbiter: `firing-check --files 2000 julia` reports
**9/10 fired, 235,878 edges, 1,985/1,985 files, 0 degraded**, sequentially and with no checkpoint,
and `doc-tables-check.ts` holds all 312 cells of this file against the census.

**The recorded run, on a first run with no checkpoint:**
`script/m14/ontology-coverage-gate.ts` used to carry ruling tables for `bash` and `json` only and
exited 2 on julia with *"no RULING TABLE for julia … Refusing to report: a gate with an empty table
would call every un-emitted type RULED-UNJUSTIFIED and that is a verdict about the TABLE, not about
the lane."* `script/m14/julia-ruled.ts` exports `JULIA_RULED` (and `JULIA_RULED_INSTRUMENT_B`, the table
that FALSIFIES the same ruling), and the supervisor has since wired it: `RULED_BY_LANG` at
`ontology-coverage-gate.ts:199` reads `…, zig: ZIG_RULED, julia: JULIA_RULED`. The §8 edit this lane
asked for is applied, so the gate runs unmodified. Verbatim, `npx tsx
script/m14/ontology-coverage-gate.ts julia`, **exit 0**, no `[BB-PARSE-ERR]` and no `[BB-HANG]`:

```
type          status            detail
------------------------------------------------------------------------------------------------------------------------
calls         EMITTED           122,150 edges in 4+ files, e.g. Aqua.jl/docs/make.jl, Aqua.jl/src/ambiguities.jl
uses          EMITTED           37,087 edges in 4+ files, e.g. Aqua.jl/docs/make.jl, Aqua.jl/src/ambiguities.jl
contains      EMITTED           14,299 edges in 4+ files, e.g. Aqua.jl/src/Aqua.jl, Aqua.jl/src/persistent_tasks.jl
imports       EMITTED           3,386 edges in 4+ files, e.g. Aqua.jl/docs/make.jl, Aqua.jl/docs/changelog.jl
references    EMITTED           50,150 edges in 4+ files, e.g. Aqua.jl/docs/make.jl, Aqua.jl/src/ambiguities.jl
exports       EMITTED           2,795 edges in 4+ files, e.g. Aqua.jl/src/precompile.jl, Aqua.jl/test/pkgs/PkgWithUndocumentedNames.jl
extends       EMITTED           2,580 edges in 4+ files, e.g. Aqua.jl/test/pkgs/AquaTesting.jl, Aqua.jl/test/pkgs/PkgWithAmbiguities.jl
implements    RULED-SOUND       NOT EMITTED; the grammar produced 149 distinct node types across the corpus and NONE expresses it. Written ruling: script/m14/julia-ruled.ts (RULED_BY_LANG.julia)
overrides     EMITTED           3 edges in 3+ files, e.g. julia/Compiler/test/contextual.jl, julia/test/meta.jl
instantiates  EMITTED           3,428 edges in 4+ files, e.g. Aqua.jl/test/test_piracy.jl, DataFrames.jl/src/abstractdataframe/iteration.jl
------------------------------------------------------------------------------------------------------------------------
emitted 9/10   ruled-sound 1   FALSIFIED 0   ruled-without-justification 0
```

**This block replaced a previous one that quoted `imports 2,804`, `references 49,586` and
`exports 2,859`. Those were not a transcription error — they were the real output of a run taken
BEFORE the two oracles existed, and they were left in the file after the verdict table moved to
3,386 / 50,150 / 2,795.** So for one commit this file carried two different values for the same
type in two tables 380 lines apart, and the gate that reads those tables
(`doc-tables-check.ts`, 25 cells) was the only thing that noticed. It is recorded here because the
failure is the interesting part: a quoted gate output is a SNAPSHOT, and the prose around it was
updated to a newer run while the quote itself was not. **A quoted block is not evidence about the
present; only a re-run is.** The census run that produced the numbers these tables now carry is
the one that matters, and it agrees with this block edge for edge.

**An `exit 0` from this arbiter is a property of a RUN, not of the lane.** This run finished with
exit 0 and no trapped parse. A census run 40 minutes earlier at width 4 on the SAME 1,985 files
printed `[BB-PARSE-ERR] … memory access out of bounds` for
`julia/stdlib/LibGit2/src/remote.jl`, degraded that file, and was killed 110 s later by the
orphaned self-destruct naming the same file. Both runs are recorded below. The arbiter runs at
width 8 (`ontology-coverage-gate.ts:240`) and the census at width 4 (`census.ts:82`), and the trap
is probabilistic at both, so **a green arbiter run is not a statement that the lane is
trap-free — it is a statement that this run was not caught.** §8 rows 1, 2 and 7 are the asks; none
is mine to apply.

## The arbiter's exit 0 does not reproduce, and the bomb that ends it is not the file it names


**The recorded block above is a RECORDED RUN and it no longer reproduces at `exit 0`.** On current shared
machinery `npx tsx script/m14/ontology-coverage-gate.ts julia` prints a `[BB-PARSE-ERR] … memory
access out of bounds`, then a `[BB-HANG]` about two minutes later naming the same file, then exits
**1 without printing the verdict table at all**. Two runs on this machine hit it on two different
files (`Graphs.jl/test/cycles/basis.jl`, `StaticArrays.jl/test/svd.jl`), so it is not one bad file.
The previous version of this section reported the opposite — `exit 0`, and "0 `[BB-PARSE-ERR]` and 0
`[BB-HANG]` lines" — and that was a figure copied from a run that happened not to trip. **A gate that
finishes on some runs and is killed on others cannot be quoted for its exit code, and quoting one
was the error.** The counts in the block are not in doubt; the ability of the arbiter to reach the
line that prints them is.

**The cause is two shared defects, and the second one misattributes its own file.** Both are measured
by `validation/m14/fixtures/julia/engine-concurrency-probe.ts` (lane-owned, writes nothing):

**Re-confirmed on this lane's re-verification, 2026-10-04 20:01 and 20:10 — 2 of 2 runs exited 1, and
neither printed a verdict table.** Run 1: `[BB-PARSE-ERR] … Graphs.jl/test/cycles/basis.jl`, then
`[BB-HANG] … basis.jl`. Run 2: `[BB-PARSE-ERR] … StaticArrays.jl/test/testutil.jl`, then `[BB-HANG]
… testutil.jl`. `testutil.jl` is a **third** file this defect has killed on, after `basis.jl` and
`StaticArrays.jl/test/svd.jl` above and `remote.jl`, `repository.jl`, `louvain.jl` and
`modularity.jl` in the census runs — seven distinct files across two instruments. **No rate is quoted
for any of them**, for the reason §8 row 2 gives: every rate this lane has quoted for this defect has
been an artifact of which files a sample happened to contain. What is stable is the shape — a
`memory access out of bounds` from the wasm parser, then `process.exit(1)` 120 s later, then no
verdict table — and the fact that **the arbiter could not complete a single julia run on this
machine this session.** That is why every committed figure in this file comes from `census.ts`, which
observes the bomb instead of dying of it, and not from the arbiter.

Both runs are also the *run-1 shape* rather than the run-3 shape recorded in the degraded-run table
below: here `[BB-HANG]` named the **same** file as the `[BB-PARSE-ERR]`, whereas run 3 had a
`[BB-HANG]` with **no** `[BB-PARSE-ERR]` anywhere in the run. So "the hang names the oldest surviving
bomb" is the mechanism, and the two shapes are what it looks like when the oldest bomb and the most
recent throw coincide and when they do not. Neither shape makes the hang's file evidence about the
file it prints.

1. **`src/ast/engine.ts:1441-1447` arms the self-destruct before it parses and clears it after.**

   ```
   const parseBomb = setTimeout(() => { … process.exit(1) }, 120000)   // :1441
   const tree = parser.parse(content)                                   // :1446
   clearTimeout(parseBomb)                                              // :1447
   ```

   A parse that RETURNS clears its own bomb. A parse that THROWS never reaches `:1447`, so its bomb
   stays armed; `parseFile` catches the throw, logs `[BB-PARSE-ERR]` (`src/ast/pool-worker.ts:1231`),
   returns `extractFallback`, and the run carries on until the orphan fires `process.exit(1)`. So
   **`[BB-HANG] parser stuck 120s on X` does not mean X was slow** — X is whichever file armed the
   oldest surviving bomb, and the file that actually failed is named by the `[BB-PARSE-ERR]` line
   above it. Confirmed by timestamps in a real run: the error at `08:19:08`, other files parsed at
   `08:19:20` and `08:20:58`, and the orphan firing at `08:20:58` — 120 s after arming, naming the
   file that had already failed.

2. **`parseFile` traps `memory access out of bounds` under concurrency, and width is the only
   variable between the instruments that disagree.** Same files, same production entry point:

   | caller | width | outcome on 1,985 files |
   |---|---|---|
   | `ontology-coverage-gate.ts:240` | **8 workers** | traps, then the orphan kills the run |
   | `census.ts:82` | 4 workers | clean on the runs that finished — **but width 4 is NOT clean, see [§ WIDTH 4 IS NOT CLEAN](#the-arbiters-exit-0-does-not-reproduce-and-the-bomb-that-ends-it-is-not-the-file-it-names)** |
   | `firing-check.ts:290` | sequential `for` | clean — `degraded: 0`, 235,878 edges |

   Interleaved A/B, 400-file stride sample, 3 rounds per arm, so no arm owns the quietest minute.
   **The block below is ONE RECORDED RUN and the trap is PROBABILISTIC, which is a correction to
   this file.** It previously stood here as a rate — `3 degraded … (3 of 3 rounds)` — and two
   further runs on 2026-10-04, same binary, same corpus, same sample, did not reproduce it:

   ```
   RECORDED RUN (the one this file quoted)
   width 1: 1,200 parses   0 degraded   0 threw
   width 4: 1,200 parses   0 degraded   0 threw
   width 8: 1,200 parses   3 degraded   0 threw      (3 of 3 rounds)
   ARMED 10,797  CLEARED 10,794  NEVER CLEARED 3    BOMBS OBSERVED FIRING: 2

   RUN A, 2026-10-04, 09:5x  load1 12.61 on 8 cores at start, falling to 7.00 by round 3
   width 1: 1,200 parses   0 degraded   0 threw
   width 4: 1,200 parses   0 degraded   0 threw
   width 8: 1,200 parses   0 degraded   0 threw      (0 of 3 rounds)
   ARMED 10,800  CLEARED 10,800  NEVER CLEARED 0    BOMBS OBSERVED FIRING: 0
   probe's own verdict line: "clean. The defect is latent here, not absent."

   RUN B, 2026-10-04, 10:2x, ~20 min later, no other change
   2 degraded, BOTH seen at width 8 only — Pkg.jl/test/test_packages/Sandbox_PreservePreferences/
   dev/Foo/test/runtests.jl and julia/base/asyncmap.jl, 1x each
   ARMED 10,798  CLEARED 10,796  NEVER CLEARED 2    BOMBS OBSERVED FIRING: 1, at +120.1 s after
   arming, +177.5 s into the run, naming the Pkg.jl file, attempting process.exit(1)
   ```

**So across 6 probe rounds on those samples the width-8 arm degraded in 1 round and not in 5**, and the
    `ontology-coverage-gate.ts julia` run at width 8 trapped twice (`Graphs.jl/test/core.jl`, both
    times `[BB-PARSE-ERR] … memory access out of bounds` then `[BB-HANG]` then exit 1). Quoting
    `3 of 3 rounds` as the rate would repeat, on this finding, the error this file corrects three
    paragraphs above about the arbiter's exit code: a gate that traps on some runs and not others
    cannot be quoted for a rate, and quoting one was the error.

    **WIDTH 4 IS NOT CLEAN — the next sentence was wrong, and §8 row 2 rested on it.**

    The previous version ended that discussion with: *"The part that IS reproducible is narrower and is
    what §8 row 2 rests on: width 1 and width 4 degraded 0 times in 4,800 parses across all three
    runs, and every degraded file ever seen was seen at width 8 only."* **That is falsified.** Two
    independent full-population runs, interleaved, 2 rounds each, measured:

    ```
    FULL POPULATION, 1,985 files, 2 rounds, arms interleaved
                    width 1                     width 4                     width 8
    RUN A   3,970 parses  degraded 0 threw 0   3,970 parses degraded 2 threw 0   3,970 parses degraded 3 threw 0
    RUN B   3,970 parses  degraded 0 threw 0   3,970 parses degraded 2 threw 0   3,970 parses degraded 5 threw 0
    totals  7,940  0                        7,940  4                        7,940  8

    width-4 failures, run A: DataFrames.jl/src/groupeddataframe/complextransforms.jl
                           Graphs.jl/test/simplegraphs/simplegraphs.jl
    width-4 failures, run B: Graphs.jl/test/digraph/transitivity.jl
                           Graphs.jl/test/degeneracy.jl
    all 12 degraded files across both runs parsed CLEAN at width 1, in the same run
    RUN B: 35,723 bombs armed / 35,716 cleared / 7 never cleared / 7 observed fires
    RUN A: 35,725 armed / 35,720 cleared / 5 never cleared / 5 observed fires
    ```

    **Width 1 is the only arm that has never degraded: 0 in 9,940 parses across three full runs and a
    500-file run. Width 4 is 4 in 7,940. Width 8 is 13 in 9,940.** The never-cleared count equals the
    degraded count equals the observed fires in every run, which is the cleanest confirmation of §8 row
    1's mechanism available: one orphaned bomb per parse that threw.

    **Why the stride samples read 0 at width 4, measured rather than guessed.**
    `validation/m14/fixtures/julia/width4-sample-coverage.ts` re-derives the probe's own enumeration
    and asks, for each of the 12 files a degraded run actually degraded, whether the stride sample could
    have contained it:

    ```
    file                                     width  index  stride4(400)  stride3(500)
    Graphs.jl/test/digraph/transitivity.jl      4     515     skipped        skipped
    Graphs.jl/test/degeneracy.jl                4     513     skipped        INCLUDED
    DataFrames.jl/src/groupeddataframe/complextransforms.jl 4  75  skipped        INCLUDED
    Graphs.jl/test/simplegraphs/simplegraphs.jl 4     576     INCLUDED       INCLUDED
    Graphs.jl/test/community/modularity.jl      4     503     skipped        skipped
    Graphs.jl/test/community/louvain.jl         4     502     skipped        skipped
    ...
    of the 6 WIDTH-4 failures: 1 reachable at limit 400, 3 at limit 500
    ```

    **At `--files 400` the sample contained 1 of the 6 width-4 failures, and 2 of all 12.** Reachability
    is necessary but not sufficient — the one reachable file's arm still read 0, which is the finding
    that the trap is probabilistic rather than per-file. But an arm that reaches 1 of 6 known-failing
    files and reports 0 is **weak evidence, and this lane quoted it as the reproducible half of a
    shared-file ask.** That is the same defect this file documents elsewhere: a per-type count below the
    sample's resolution cannot distinguish absence from unsampled, which is exactly how the `overrides`
    stride-16 reading in [§ what FIRES](#what-fires-at-two-sample-sizes--and-why-the-smaller-one-reads-810)
    was caught. **The probe's default sample is inadequate for this measurement and the full population
    is the fix**, which is what the doc now cites.

    **The consequence for §8 row 2 is that its ask is wrong as written.** It asks the arbiter to drop
    from width 8 to width 4, on the evidence that width 4 is clean. Width 4 is not clean. The ask is
    restated below on the measurement that actually discriminates.

    The trapped file differs every run — `julia/base/asyncmap.jl` is new to this list, and
    `Pkg.jl/test/test_packages/Sandbox_PreservePreferences/dev/Foo/test/runtests.jl` repeats one already
    named; earlier runs produced `Pkg.jl/…/TestArguments.jl`, `Aqua.jl/…/UsesTransientTask.jl`,
    `julia/base/array.jl`, `Unregistered.jl`, `Aqua.jl/src/ambiguities.jl`, `Aqua.jl/test/pkgs/…/svd.jl`
    — and each parses clean when driven alone, so this is concurrent-parse fragility and **not** a
    per-file grammar defect. `julia/base/asyncmap.jl` was driven alone on 2026-10-04 and returned
    `success: true`, 0 errors. Both files are shared (§8): `engine.ts` needs a `try`/`finally` around
    `parser.parse`, and the gate needs either a sequential walk or the bomb disarmed before the catch.

**None of this moves a verdict, and the reason is worth stating precisely.** `arbiter-census-diff.ts`
re-measures the same 1,985 files under the arbiter's own counting rule at width 4 and returns
**`throw: 0`, 235,878 rows, `files with r.fallback truthy: 0`**, per-type identical to the census row
for row — `calls 122,150 · uses 37,087 · contains 14,299 · imports 3,386 · references 50,150 ·
exports 2,795 · extends 2,580 · implements 0 · overrides 3 · instantiates 3,428`. **The arbiter's
counts reproduce exactly; the arbiter no longer reaches the line that prints them.** A reader who
wants the table should run `arbiter-census-diff.ts`, which is lane-owned, width-4, and writes nothing.

**Every one of the nine counts equals this lane's own census, to the edge, and `implements` is the
arbiter's own RULED-SOUND.** Two instruments, different code paths, same numbers — which is the
strongest form of agreement available here, because the arbiter reads the corpus and counts rows while
the census walks the same files through `parseFile` and buckets every endpoint.

**The 13-edge shortfall this file previously reported is GONE, and its cause was a shared defect this
lane diagnosed rather than an arithmetic dispute.** An earlier version of this section recorded the
arbiter reading `calls` 86,867 · `uses` 26,357 · `references` 36,146 · `imports` 1,501 — exactly 13
short — and attributed it to `julia/stdlib/LibGit2/test/runtests.jl`, the one file the run reported
`[BB-PARSE-ERR] … memory access out of bounds` for, which emits precisely `calls=9 uses=2 references=1
imports=1`. That attribution was right and the mechanism was a SHARED one: `resolveWasm` wrote every
grammar to `os.tmpdir()/bb-wasm_<relativePath>`, a path shared by every process on the machine, with
a plain `writeFileSync`, so a concurrent reader could load a TRUNCATED wasm; `Language.load` then threw
and `parseFile`'s catch silently substituted `extractFallback`. `src/ast/engine.ts` now writes to a
per-process path and renames atomically, and that specific trap is gone — `julia/stdlib/LibGit2/
test/runtests.jl` no longer appears in any run. **What replaced it is the width-dependent trap above**,
which is a different defect with the same error string, so "the wasm temp-path trap is fixed" was true
about one cause and read as true about the symptom.

**One property of the arbiter's output is an artifact of the shared gate, not a measurement, and it
applies to every language it scores.** Its file column reads `4+ files` for every large type because
`ontology-coverage-gate.ts` grows the set with `if (row.files.size < 4)` — the cap is in the gate, so
`calls in 4+ files` is not a statement about breadth (**this lane measures 1,873**; an earlier version
of this file said 926, which was the 971-file corpus and contradicted this file's own verdict table
three screens down — `doc-tables-check.ts` cannot catch it because it reads tables, not prose, which is
the declared limit of that instrument and is the reason the number is quoted here rather than left to
be re-derived). And its `[BB-HANG]` handler is `process.exit(1)` (`src/ast/engine.ts:1442`), so one
orphaned timer ends the run rather than being reported: that was an assertion in the previous version
of this file and is now a measurement — **3 orphaned bombs per 1,200-file run at width 8, 0 at width 4
on that sample, and 2 observed `process.exit(1)` calls** — which makes it an every-language finding, not
a julia one: any lane whose corpus trips a parse error under the gate's 8 workers loses its verdict table
the same way. **The "0 at width 4" half of that sentence was a sample artifact and is corrected in
[§ WIDTH 4 IS NOT CLEAN](#the-arbiters-exit-0-does-not-reproduce-and-the-bomb-that-ends-it-is-not-the-file-it-names):
on the full population width 4 orphans bombs too.** Both are §8 items.

### A THIRD death, before any corpus file is read — and it is the wasm fix, half-applied

The two failures above both happen AFTER the corpus is read. A third kills the process in the first
400 ms, and it is not either of them:

```
failed to asynchronously prepare wasm: CompileError: WebAssembly.instantiate():
  section (code 7, "Export") extends past end of the module (length 4257, remaining bytes 2053)
RuntimeError: Aborted(CompileError: …) at async init (src/ast/engine.ts:148)
```

**That message is a WASM section parser running off the end of a buffer.** A correct module cannot
produce it; a truncated one always can. So the crash is a torn read, and the file it names is the
engine's core module at a path with no key in it — `src/ast/engine.ts:133-137`:

```
for (const tmpDir of [os.tmpdir(), "/tmp", process.cwd()]) {
  const tmp = p.join(tmpDir, "bb-ts-core.wasm")   // :135  FIXED name — no pid, no random
  fsModule.writeFileSync(tmp, coreWasm)           // :136  truncates, then writes 205,488 bytes
```

`writeFileSync` opens `O_TRUNC`, so the file is **0 bytes** before any byte of the new content lands,
and on Linux `os.tmpdir()` and the literal `"/tmp"` in that array are the same directory — the loop's
first two candidates are one path. Every process that initialises `ASTEngine` rewrites it, and six
lanes share one machine.

`validation/m14/fixtures/julia/core-wasm-race-probe.ts` (lane-owned, reads no corpus, writes nothing
but that shared path, which it restores byte-for-byte) measures it. Writer = the exact `engine.ts:136`
call, 24 rounds:

```
reads at FULL size  456,229        reads SHORT  234
distinct lengths observed: 0, 131072, 131408, 205488      <- 0 bytes is the O_TRUNC window, caught
intact 205,488-byte module      -> COMPILES
truncated to 102,744 bytes      -> section (code 10, "Code") extends past end of the module
/tmp/bb-ts-core.wasm sha256 == node_modules/web-tree-sitter/tree-sitter.wasm sha256, before and after
```

**The hash equality is what makes this a diagnosis rather than a guess.** The module on disk is
byte-identical to the engine's source of truth both before and after, so "the wasm is corrupt" is
excluded and "the wasm was read mid-write" is what remains. A truncation at 50 % reports section code
10 where the arbiter reported code 7; same failure class, different cut point, which is what a
torn read of varying depth looks like.

**This is the wasm temp-path defect this file already records above, HALF-APPLIED, and the half that
is missing is the core module.** The paragraph above says `resolveWasm` used to publish every grammar
to an unkeyed shared path with a plain `writeFileSync`, that `src/ast/engine.ts` "now writes to a
per-process path and renames atomically", and that the trap is gone. That is true of the **language**
wasm and this lane's own logs show the key it now uses —
`/tmp/bb-wasm_tree-sitter-julia_tree-sitter-julia.wasm_1604316_5eciyocfza`. The **core** wasm was
left on the old unkeyed, non-atomic write. So "the wasm temp-path trap is fixed" was true about the
cause that was fixed and read as true about the path that was not, which is the same shape of error as
the one that paragraph is correcting.

**Observed once, here, with six lanes resident. No frequency is claimed** — how often the arbiter
dies this way depends on how many processes initialise the engine in the same instant, which is a
property of the fleet's scheduling and not of this repository. A frequency claim would need
instrumentation across lanes and is not this lane's to make.

Shared machinery, so reported and not edited: key the core path the way the language path is keyed,
or write a sibling temp file and `rename()` it into place. **Until then the arbiter cannot be quoted
for its exit code on any lane, for a third reason that has nothing to do with julia.**

So the verdicts below are produced by the lane-owned census applying the gate's own two instruments
and the gate's own verdict algorithm to julia, and the gate's verdict algorithm now has a table to
read.

## The payload/latency question, and a first measurement of it that was wrong

§6 of the lane brief asks for a regression number against a budgeted lane. **There is no budgeted lane
to regress: julia is absent from the M60.R6 complexity gate entirely.** `script/m60/analyzer-complexity-gate.ts`
prints 44 lanes and no julia row; `validation/m60/analyzer-budget-register.json` has no julia entry;
and the artifact that gate reads, ~~validation/m12/results/julia-complexity.json~~, does not exist. The
shared M12 harness (`script/m12/measure-analyzer.ts`) exits before timing because
~~validation/m12/fixtures/julia~~ does not exist, and it writes to a shared results path (§8). So the
envelope is measured lane-owned, in `validation/m14/fixtures/julia/envelope.ts`, through `parseFile`,
writing nothing:

```
$ npx tsx validation/m14/fixtures/julia/envelope.ts --files 400
file set: 400 of 1985 candidates (stride 4), digest 36cef2786b320821
byte distribution: min 31 · median 3695 · p90 33378 · max 191504
load under measurement: load1 15.70 on 8 cores
38999 ms for 400 files  ->  97.50 ms/file
symbols 6,970  relationships 46,525  parseFile threw: 0
throughput: 1372 outputs/s, 116.3 relationships/file
per-type on this draw: calls=23877 · references=10336 · uses=7132 · contains=2721 ·
  exports=797 · instantiates=622 · imports=589 · extends=451
```

Same digest and same 400 files as the run below it, so the two ARE differencable: **46,263 → 46,525
relationships, +0.57%**, of which `imports` 458 → 589 and `references` 10,205 → 10,336 (the same walk
writes both). `symbols/file` is unchanged at 17.4. Corpus-wide the same work is 234,796 → 235,878,
**+0.46%**. The 97.50 against the 99.53 below it is noise in the flattering direction — the run above
measured at load1 15.70 and the one below at 11.21.

**The instrument's own regression basis was a tautology and said so in its output.** It printed
`REGRESSION BASIS: 116.3 relationships/file` — computed from the run that had just finished, under a
comment reading "printed above so a later run can difference it". A later run cannot difference against
that, because nothing was stored: every run agreed with itself. The basis is a committed artifact keyed
`digest:files` now, the comparison is REFUSED when the digest differs, and the branch was executed
rather than merely written:

```
relationships/file  116.3  vs baseline 116.3  -0.00%
symbols/file         17.4  vs baseline  17.4  +0.00%
ms/file            111.50  vs baseline 191.46  -41.76%
```

The −41.76% is the useful output, not an embarrassment: **identical payload, 42% swing in ms/file**
between two runs minutes apart on a shared box. Recorded and re-baselined to
`validation/m60/results/julia-envelope-baseline.json`; `--record` replaces the previous figure and says
so rather than doing it silently.

**The earlier measurement, on the same draw:**

```
load under measurement: load1 11.21 on 8 cores
39811 ms for 400 files  ->  99.53 ms/file
symbols 6,970  relationships 46,263
per-type: calls=23877 · references=10205 · uses=7132 · contains=2721 ·
  exports=797 · instantiates=622 · imports=458 · extends=451
```

**That `99.53 ms/file` and the counterfactual `78.54 ms/file` were taken at load1 11.21 and 13.68, and
the 27% difference between them is the LOAD, not the code.** #909 records the same trap killing a c-lane
figure: 145.7ms/file, then 25.8, then 172.6 on the same analyzer minutes apart while three other agents
sat above 59% CPU. Re-measured properly — two arms INTERLEAVED, three rounds each, so neither arm owns
the quietest moment — the sign reverses:

| round | `imports`+`exports` emission ON | OFF | load1 (ON / OFF) |
|---|---|---|---|
| 1 | 34,868 ms | 35,903 ms | 12.04 / 11.56 |
| 2 | **33,448 ms** | 34,940 ms | 11.06 / 12.61 |
| 3 | 34,119 ms | 35,243 ms | 11.24 / 11.60 |

**ON was faster in 3 of 3 rounds**, so the honest reading is that emitting 1,255 additional edges per
400 files costs nothing measurable — and the reason is structural rather than lucky: `importTargets()`
and `exportableName()` were **already being called** to fill the `ImportInfo[]` and `ExportInfo[]`
channels (`real-julia-analyzer.ts:709`, `:746`). The relationships are pushed inside the same loop over
the same nodes, so the addition is edge-object construction and no second tree walk.

**The counterfactual was measured by gating the two `relationships.push` sites behind an env var, timing,
and then restoring the file byte-identical from HEAD** — the diff above is empty and
`git diff --exit-code src/ast/real-julia-analyzer.ts` passes. The gate was not committed: an env-var
switch in the analyzer is a second behaviour, and the number is reproducible from the committed file by
doing the same edit. **The lesson worth keeping is the first pair of numbers, not the second**: a
sequential ON-then-OFF measurement on this shared box manufactured a 27% regression that did not exist,
in the direction that made this lane's addition look expensive — the flattering direction for the person
reporting and the opposite of the one an adversarial review expects.

---

## What FIRES, at two sample sizes — and why the smaller one reads 8/10

`script/m14/firing-check.ts` is the instrument that exists because a previous programme reported
"14 lanes at 10/10" for a week from SOURCE DERIVATION. It drives `parseFile`, not `analyze()`. Two runs,
same corpus, same analyzer, same commit — only `--files` differs:

```
$ npx tsx script/m14/firing-check.ts --files 120 julia
8/10 fired, 14263 edges, 120/120 files        <-- note 14,263, not 235,878
  julia  120/120  8/10  14,263  0 degraded  stable
  types: calls,uses,contains,imports,references,exports,extends,instantiates

$ npx tsx script/m14/firing-check.ts --files 2000 julia
9/10 fired, 235878 edges, 1985/1985 files
  julia  1985/1985  9/10  235,878  0 degraded  stable
  types: calls,uses,contains,imports,references,exports,extends,overrides,instantiates
```

**The 120-file run reads 8/10 and that is a SAMPLING artifact, not a firing failure — provably, not
probably.** The type it misses is `overrides`, which this lane emits **3 edges across 3 files** in a
1,985-file population. `firing-check.ts` picks its sample by a deterministic stride over an array
built in `corpusRepos()` order x `git ls-files` order (`filesForLanguage`, `firing-check.ts:175-192`):
`stride = max(1, floor(population / limit))`, then indices `0, stride, 2·stride, …`.

**This section previously gave the stride as 8 and the three file indices as 77, 781 and 867, and
every one of those four numbers was wrong. The stride is 16 — `floor(1985/120) = 16`, not 8 — and the
indices are 1091, 1795 and 1881.** The conclusion is unaffected and was never the fragile part; the
arithmetic supporting it was. `stride-predicate.ts` re-derives the array from `firing-check`'s own
two functions, prints the population fingerprint, and checks the claim:

```
population hash  sha256(all joined by \0) = 7c540507aa64b86f
stride           16   (floor(1985/120))
INDEX ARITHMETIC — order used: corpusRepos() x git ls-files (firing-check's own order)
  julia/Compiler/test/contextual.jl            1091    3  no
  julia/test/meta.jl                           1795    3  no
  julia/test/reflection.jl                     1881    9  no
all three absent from the 120-sample?  YES — claim holds
```

`1091 = 16·68 + 3`, `1795 = 16·112 + 3`, `1881 = 16·117 + 9`, so none is a multiple of 16 and all
three are excluded by arithmetic — not by rarity, not by a predicate. At `--files 2000` the stride is
1, all 1,985 files are taken, and all three are included. `implements` is the other zero, and it is
RULED with a measurement rather than unsampled.

Two things this section now states that it did not before. The probe prints the **population hash**,
because an index is only meaningful while the population holds still — 199 repos share this corpus
root and other lanes clone into it, so `corpusTotal` is not a constant of this lane. And it prints
the **alphabetical-sort indices as a contrast**, which for these three files coincide with the
`git ls-files` ones (1091/1795/1881) because `julia` sorts last among the 14 contributing repos and
its `git ls-files` output is already sorted; that coincidence is a property of where `julia` sits in
the ordering, not a general rule, and conflating the two orders is what made the old numbers
unfalsifiable in the first place.

The general point is worth stating because it applies to every lane that reports a fraction: **a
per-type count below the sample's resolution cannot distinguish "dead code" from "rare construct."**
The discriminator here is edges-per-file, and `overrides` at 3 edges / 3 files is one edge per file —
the thinnest signal a type can carry. `overrides-differential.ts` exists because a 3-edge type cannot
be validated by a rotating sample at all, and `direct-oracle-check.ts` reports `overrides` as `n/a`
rather than `TARGET only` on its 40-file draw for the same reason: with zero edges in the sample there
is no evidence about which end an oracle populates, and a default there would print a zero as if it
were a finding.

Both runs report **`degraded: 0`** (re-verified on current shared machinery 2026-10-04: 120 files →
14,263 edges, 1,985 files → 235,878 edges, exit 0 both times), which is the shared wasm temp-path fix
holding. **A width-4 census run the same day DID degrade once** — see the degraded-file accounting
above; `degraded: 0` is what most runs report, not what every run reports.
**It holds at `firing-check`'s width, which is a sequential `for` loop** — so this is not evidence
about concurrent `parseFile`, and the sentence that used to read "holding under concurrency" was
claiming more than the instrument tests. The width-dependent trap that remains is measured in
[the next section](#the-arbiters-exit-0-does-not-reproduce-and-the-bomb-that-ends-it-is-not-the-file-it-names);
earlier runs of this lane could not make the `degraded: 0` claim at all.

---

# The ten ontology types, verdict by verdict

**Corpus.** 1,985 admitted files, no sampling — the whole population the router (`detectLanguageFromPath`)
selects across **14 projects**: `JuliaLang/julia` 941, `Graphs.jl` 253, `Pkg.jl` 219, `StaticArrays.jl`
111, `Documenter.jl` 101, `Flux.jl` 100, `DataFrames.jl` 73, `LanguageServer.jl` 57, `Aqua.jl` 51,
`Query.jl` 30, `json_jl` 25, `GLM.jl` 14, `DifferentialEquations.jl` 5, `nvim-treesitter` 5.
**0 `.jl` files are excluded for exceeding 512 KB.** Production grammar
`wasm/tree-sitter-julia.wasm`, md5 `dbcd79759b4216c80de73c17a56255f8`.

**The corpus more than doubled and diversified from 3 projects to 14, and the previous version of this
file named that as its single largest threat.** It said, in Known limitations, that the corpus was
"96.8% one upstream project" and "this environment has no network access" after six clone attempts
failed. Network is available now, so eleven ecosystem packages were cloned — tables, graphs, package
management, statistics, array types, documentation tooling, machine learning, ODE solvers, a query DSL,
QA tooling and a language server — chosen for construct diversity rather than popularity.
**No verdict moved.** The `implements` ruling was the one exposed to it (a second subtyping operator
could exist in the ecosystem and not in `JuliaLang/julia`), and instrument A returns the same **149**
node types over the doubled corpus with **0 of the 12** conformance-clause candidates present. The
ruling is now measured against 14 projects rather than 3.

**The `excluded: >512 KB (1,006 candidates)` figure this file used to print was measuring the wrong
population, and the exclusion it implied never happened.** The counter tallied every tracked file over
512 KB in the corpus root — which six other language lanes share — so it was dominated by other lanes'
`.png`, `.po` and `.so` files, it moved when another agent cloned (1,003 → 1,006 → 1,007 across this
lane's own runs with no change to the julia file set), and printed beside `admitted files: 971` it read
as "1,006 julia files were dropped for size". Measured on this corpus root: **1,176 tracked files over
512 KB, of which 0 are `.jl`** (1,007 when this sentence was first written; the count is a property of
the shared root and moves as other lanes clone, which is the reason it is reported separately). The julia population was never cut by that rule. The census now prints
the two counts separately and labels what each is.

**Production totals.** 38,155 symbols · 238,065 relationships in the ten types · 0 crashes · 0 files
degraded (`parseFile` returned `fallback: true`) · **365 of 1,985 files (18.4%) yield ZERO symbols** and
are listed by name in the census output · **0 of 1,985 files unreadable by the production grammar**.

### The totals are a whole-population measurement only when the degraded count is 0 — and saying
### ">1 MB fallback" was wrong

**This file previously printed "0 files routed to the >1 MB structural fallback", and that sentence
carried a false label and an unattributable count.** `parseFile` returns `fallback: true` from **four**
places in `src/ast/pool-worker.ts` — `:390` is `extractFallback`'s own return, reached from the >5 MB
skip at `:792`, from the 1–5 MB structural read at `:811`, and from **both** branches of the wasm-parse
catch at `:1234`/`:1236`. A file whose wasm parse threw is not a size case, and on 2026-10-04 a
census run produced exactly one and it was **`julia/stdlib/LibGit2/src/remote.jl`, 15,857 bytes**,
which cannot reach any size threshold. The census counted it, called it a size fallback, and
`continue`d — so its symbols and edges left **every** total while `admitted files` still printed 1,985.
**The population the totals were measured over was moving, and nothing on screen said so.**

`census.ts` now records each degraded file by name and by cause, prints `files ANALYSED: N of 1,985`
beside the totals, and states that degraded files are in neither. It also **observes the orphaned bomb
instead of dying of it** — see the width section below for why that was necessary — so a degraded file
no longer takes the report with it. The sensitivity is a number, and it is **not one number**:

| run | width | symbols | relationships | degraded file | cost |
|---|---|---|---|---|---|
| clean | 4 | **36,806** | **235,878** | — | — |
| degraded | 4 | 36,782 | 235,688 | 1 (`remote.jl`) | 190 relationships, 24 symbols |
| degraded | 4 | 36,806 | 235,865 | 1 (`modularity.jl`) | **13 relationships, 0 symbols** |
| clean | **1** | **36,806** | **235,878** | — | — |
| degraded | 8 | 36,806 | 235,824 | 1 (`Graphs.jl/test/core.jl`) | **54 relationships, 0 symbols** |
| degraded | 8 | — | 235,846 implied | 1 (`LibGit2/src/utils.jl`) | **32 relationships**, measured by the arbiter, which counts degraded files nowhere |

**Three degraded parses, three different bills: 190 relationships / 24 symbols, 13 relationships / 0
symbols, and 54 relationships / 0 symbols.** The earlier version of this file printed the first figure
as "the sensitivity", singular, which turned one observation into a constant. **The cost is a property
of the file that failed** — `remote.jl` is a real source file with a real tree and loses everything it
declares, while `Graphs.jl/test/community/modularity.jl` loses 13 `calls` edges and its symbols still
publish — so a reader cannot budget for it and must read the degraded list. What survives as
generalisable is the sign: a degraded file is absent from every total while `admitted files` still
prints 1,985.

**The fifth row is a controlled arm run on 2026-10-05, and its file is a 4,856-byte TEST file that
contributed 54 relationships while publishing ZERO symbols.** `BB_JULIA_WORKERS=8` over the same 1,985
admitted files printed `files ANALYSED: 1984 of 1985`, `DEGRADED … 1`, and
`Graphs.jl/test/core.jl (4,856B)` with cause `wasmParseThrew`. The per-type deltas against the width-1
row are exact and they localise to that one file:

| type | width 1 (1,985 files) | width 8 (1,984 files) | delta | files 1 → 8 |
|---|---|---|---|---|
| `calls` | 122,150 | 122,099 | **51** | 1,873 → 1,872 |
| `uses` | 37,087 | 37,086 | **1** | 1,480 → 1,479 |
| `references` | 50,150 | 50,148 | **2** | 1,662 → 1,661 |
| `contains` / `imports` / `exports` / `extends` / `instantiates` | 14,299 / 3,386 / 2,795 / 2,580 / 3,428 | identical | 0 | identical |
| `overrides` | **3** | **3** | **0** | 3 → 3 |
| total | **235,878** | 235,824 | **54** | — |

**Symbols did not move (36,806 in both) and `filesWithZeroSymbols` fell 365 → 364, which together
prove the arithmetic rather than assume it:** `Graphs.jl/test/core.jl` is one of the 365 zero-symbol
files, and removing it removes no symbol and removes 54 edges. So its 54 relationships are
**synthetic-sourced** — their `from` is the census's `root`/`global` scope marker, not a declaration in
the file. That is the mechanism behind `production.syntheticSources`, which is already enumerated in
[§ INCOMING](#incoming-can-the-graph-walk-to-the-other-end) and is **44,399 of 235,878 relationships
(18.8%)**. It is also a fourth consequence of the same defect class worth stating plainly: a degraded
file can cost edges **and** can cost the zero-symbol counter, in opposite directions, so a single
`DEGRADED: 1` line is not a budget anyone can compute from.

**The sixth row is the sharper finding, and it is about the ARBITER rather than this lane's census.**
`ontology-coverage-gate.ts` drives **eight** `parseFile` calls concurrently
(`script/m14/ontology-coverage-gate.ts:274`) and **contains no degraded-file accounting at all** —
`grep -n "fallback\|degraded\|BB-PARSE-ERR" script/m14/ontology-coverage-gate.ts` returns nothing. So
when its 2026-10-05 run printed `[BB-PARSE-ERR] … LibGit2/src/utils.jl` and
`[BB-HANG] … utils.jl — exiting`, the arbiter still printed `corpus: 1985 admitted files` and a full
ten-row verdict table, and its rows were **32 relationships short** of the clean census —
`calls` 122,129 (−21), `uses` 37,083 (−4), `references` 50,143 (−7), the other six types identical.
**Nothing in the arbiter's own output says so.** This is §8 row 13.

**The clean run reproduces every figure in the verdict table exactly, and the last row is the one the
committed numbers now come from.** The bottom row is a width-**1** run, and it is deliberately not a
width-4 run that happened to come out clean: the width measurement below shows width 4 is itself
exposed, so "a clean width-4 run" is a matter of luck while a width-1 run is clean by construction.

The two `[BB-*]` lines are **one event, not two**: the throw orphans the 120 s self-destruct armed at
`engine.ts:1441-1447`, and the orphan fires naming whichever file armed the oldest surviving bomb —
§8 rows 1 and 7 reproducing, on the same corpus, in one run.

**Seven full-corpus runs on 2026-10-04, and the trap fired in four of them.** This is an OBSERVED count
from one session, not a rate — §8 row 2 already warns that a quoted rate for this defect has been an
artifact before, and this table is here so the claim "the run was clean" is never made without saying
which run:

| run | instrument | width | outcome |
|---|---|---|---|
| 1 | `census.ts` | 4 | `[BB-PARSE-ERR] remote.jl` → degraded 1 → `[BB-HANG] remote.jl` +110 s → **exit 1** |
| 2 | `census.ts` | 4 | clean, degraded 0, **exit 0** |
| 3 | `overrides-differential.ts` | seq | `[BB-HANG] repository.jl`, **no** `[BB-PARSE-ERR]` in the run → **exit 1** |
| 4 | `overrides-differential.ts` | seq | clean → **exit 0** |
| 5 | `census.ts` | 4 | `[BB-PARSE-ERR] louvain.jl` → **no totals at all**, killed before the report |
| 6 | `census.ts` | 4 | degraded 1 (`modularity.jl`) → 235,865 relationships, **report printed** |
| 7 | `census.ts` | **1** | clean, degraded 0, 235,878 relationships, 0 bombs → **exit 0** |

**Three more full-corpus runs on 2026-10-05, and they are the first run of each instrument at its own
configured width on both arms:**

| run | instrument | width | outcome |
|---|---|---|---|
| 8 | `census.ts` | **1** | clean, degraded 0, 1,985 of 1,985 analysed, 235,878 relationships, 0 bombs → **exit 0** |
| 9 | `ontology-coverage-gate.ts julia` | **8** | `[BB-PARSE-ERR] LibGit2/src/utils.jl` → `[BB-HANG] utils.jl` → verdict table printed, **exit 1**, **degraded counted nowhere** |
| 10 | `census.ts` (`BB_JULIA_WORKERS=8`) | **8** | `[BB-PARSE-ERR] Graphs.jl/test/core.jl` → degraded 1 → **1 bomb observed** → 235,824 relationships, report printed → **exit 0** |

**Run 8 is the second independent width-1 clean run over the same 1,985 files, on a different day, and
it reproduced every committed figure exactly** — 36,806 symbols, 235,878 relationships, 365 zero-symbol
files, 1,985 of 1,985 analysed — so the width-1 claim is now an observation and not a single sample.

**Runs 9 and 10 are the width-8 arm measured twice, and they degraded on TWO DIFFERENT FILES**
(`LibGit2/src/utils.jl`, `Graphs.jl/test/core.jl`), both with cause `memory access out of bounds`. That
is the shape §8 row 1 predicts — a wasm trap whose victim is not the file that trips it — and it means
**the degraded file's name is not evidence about the file that would fail next.** Neither file is
carried in the trap's own message as the cause.

**Run 9 is the one that produced no measurement of its own degradation.** The census at width 8 (run 10)
named its degraded file, printed `files ANALYSED: 1984 of 1985` and told the reader not to quote the
totals; the arbiter at the same width did none of those things and printed `corpus: 1985 admitted files`
beside a table that was 32 relationships short. **The two instruments disagree about the population
they measured, and only one of them says so.**

**Run 5 is why the census now observes the bomb.** It is the same width-4 census as runs 1, 2 and 6,
and the difference is that the orphaned bomb fired before the report — so the run produced no totals,
no degraded list and no JSON, and the shortfall it represented was unmeasurable. The census stubs the
engine's `process.exit` for the duration of that callback, records the fire, prints the fire count
beside the degraded count, and finishes. **Run 6 is the run that fix bought:** the same width, the same
corpus, and this time the 13-edge shortfall is a number with a filename attached instead of a
silence.

**Run 7 is the run the committed figures now come from**, and it is width 1 because the probe measured
width 1 clean and width 4 not.

**Run 3 is the sharper evidence for §8 row 1, because it is the case the mechanism predicts.** There
was no `[BB-PARSE-ERR]` line anywhere in that run, and the bomb still fired naming
`julia/stdlib/LibGit2/src/repository.jl` — a *different* file from run 1's. A `[BB-HANG]` line names
whichever file armed the oldest surviving bomb, so its file is not evidence about the file it prints.
Both runs wrote their report BEFORE the bomb fired, so the bomb costs the exit code and not the
measurement; that is luck, not design, and it is why `parseFile`'s catch being invisible to a
counter that only counts throws (`0 crashes`) is the defect that let the original wasm-trap bug survive
a full corpus run in the first place.

**`degraded: 0` is what most runs report, not what every run reports, and this lane has no rate for
it.** `firing-check --files 2000`, `arbiter-census-diff` and `ontology-coverage-gate julia` all
reported `degraded 0` / `fallback: 0` on 2026-10-04; the census reported 1. Both are honest readings of
a probabilistic event in shared machinery, and quoting either as the lane's property would be wrong.
§8 rows 1, 2 and 7 are the asks.

**Two of those ten counts moved on 2026-10-04, in OPPOSITE directions, and both moved because an
independent oracle was written for the type.** `script/m14/oracles/julia-imports.ts` and
`julia-exports.ts` are the last two DERIVATION findings paid down; the moment they could disagree with
the analyzer they did, and the analyzer was wrong on both. `imports` **2,804 → 3,386** (+582, and its
per-file edges resolve no better: 0.4% both ends, because a module path is declared in the module and
not in the file that imports it). `exports` **2,859 → 2,795** (−64), and the reduction is the point:
four of those edges were FABRICATED. `references` rode along, 49,586 → **50,150**, because all three
channels are written from the one walk. Total 234,796 → 235,878, **+0.46%**. The section that
measures it is [§ the two oracles](#the-two-orphaned-edges-and-the-instrument-that-found-them).

The zero-symbol share rose from 13.9% to 18.4% and the corpus is to blame, not the analyzer: 230 of the
365 are in the eleven newly cloned packages, where `test/` fixtures, `docs/` build scripts and
`Project.toml`-adjacent stubs are a larger share of the file set than they are in `JuliaLang/julia`.
This is a coverage gap and is declared as one below; it is not a measurement that improved.

| Relationship type | Emitted? | Verdict, channel and measured size over 1,985 files | Files |
|---|---|---|---|
| `calls` | **EMITTED** | relationship, **121,911** | 1,854 |
| `references` | **EMITTED** | relationship, **52,098** | 1,664 |
| `uses` | **EMITTED** | relationship, **37,091** | 1,480 |
| `contains` | **EMITTED** | relationship, **14,800** | 910 |
| `instantiates` | **EMITTED** | relationship, **3,459** | 533 |
| `imports` | **EMITTED** | relationship **and** `ImportInfo[]`, **3,384** rows | 961 |
| `exports` | **EMITTED** | relationship **and** `ExportInfo[]`, **2,797** rows | 207 |
| `extends` | **EMITTED** | relationship, **2,522** | 536 |
| `overrides` | **EMITTED** | relationship, **3** | 3 |
| `implements` | **RULED** | no channel; 0 of 12 named constructs in the grammar inventory; the 449 nearest candidates are published as `extends` | — |

**Coverage is 9 emitted and 1 measured-absent — 9/9 on the emitted side, not 10/10 and not 9/10.**
The denominator shrank by one, and only through a RULED verdict that carries a corpus measurement
and a stated overturn condition. Numerator and denominator come from different instruments: the nine
from `parseFile` through the production path, the one from a tree walk that never consults the
analyzer.

**This table was 7 emitted and 3 ruled one commit ago, and two of those three rulings were wrong.**
`imports` and `exports` were RULED; they are now EMITTED, and the reasons are in
[§ `imports` and `exports` — two rulings overturned](#imports-and-exports--two-rulings-overturned).
A ruling that is later overturned is not a failure of the instrument; a ruling that cannot be
overturned is a failure of the instrument. Both of these could not be.

### The doc-truth gate cannot see the first row of this table

`parseClaimTable` in `script/m14/verify-doc-truth-emissions.ts:457-469` sets `started = true` and
`continue`s on the first body row after the header rule, so it never compares that row. Reproduced
against the gate's own exported function on a four-row synthetic table:

```
rows returned: 3      ('uses', 'contains', 'extends')  — the 'calls' row is absent
first body row present? false
```

The consequence is a cross-lane false negative: for any lane whose claim table leads with a
relationship type, a doc claiming that type is emitted while the analyzer emits nothing reads as a
**pass** — the `FALSE_POSITIVE` class the gate exists to catch, silently disabled for one row per
language. The same shape is reported against `kotlin.md`, whose first row is also
`calls`. The fix is one line (drop the `continue`) in a shared file, so it is reported rather than
applied. The row is left FIRST here rather than reordered to make the finding disappear: making this
lane read clean by exploiting a gate bug would hide it for the lanes that still have it.

**This lane's current state under that gate is exactly one finding, and it is this bug:**

```
$ bun script/m14/verify-doc-truth-emissions.ts | grep julia
UNDOCUMENTED [julia] calls (relationship)
  docs/analyzers/julia.md:450
```

`calls` **is** documented — it is the first body row of the verdict table (`| \`calls\` | **EMITTED** |
relationship, **122,150** | 1,873 |`) and the gate cannot see it, which is the whole content of the
finding. The line number is quoted from one run and drifts as this file grows; the row is the durable
identifier and the gate's own output above is the check.

`imports` and `exports` were also reported and are now cleared, and the fix was in this table rather
than in the gate. The gate derives its expected surface from the analyzer source, so the doc owes a
checkable claim per channel, and **the cell and not the surrounding prose is what the gate reads**: a
reader — or the next agent — extracts the cell. The cells now read **"EMITTED — relationship *and*
`ImportInfo[]`"** / **"EMITTED — relationship *and* `ExportInfo[]`"**, which names both channels
because both are now written from one walk.

That cell convention was itself the product of the wrong rulings. When the types were payload-only, the
cells had to read *"yes — on the import-site/export-site channel; RULED as a relationship"*, because a
cell saying `RULED — payload channel only` was a `NO_MARKER` to the gate: the gate saw a type the
analyzer published on no relationship and no channel marker, and reported it UNDOCUMENTED. **A gate
that cannot parse `RULED — payload channel only` will report a lane as undocumented until the lane stops
ruling.** That pressure is a plausible reason the ruling was never re-examined, and it is worth
recording: the instrument did not merely fail to catch a wrong verdict, it applied steady pressure
toward keeping it.

---

## The two orphaned edges, and the instrument that found them

`imports` and `exports` were the last two DERIVATION findings in this lane: emitted, stored in the
graph, and compared against nothing. Both had already been RULED non-applicable and overturned by a
corpus measurement before this work, which is the uncomfortable part — **the verdicts were right and the
edges were wrong at the same time**, and no instrument in this lane could tell the difference, because
`census.ts`, `arbiter-census-diff.ts` and the firing check all read the production path and a filter
*inside* that path is invisible to all of them by construction.

So the two oracles were written, and they read the TREE:

| | `script/m14/oracles/julia-imports.ts` | `script/m14/oracles/julia-exports.ts` |
|---|---|---|
| derives | the module set a statement imports | the binding set a statement exports |
| structurally differs from | `importTargets()`, which carries a `pending` variable | `exportableName()`, which is first-match |
| the difference is | stateless per-child classification | a SET, so a list cannot lose its tail |
| first run | **167 of 440 edges MISSING (38%)** | 3 MISSING, 2 UNEXPLAINED |
| after the fix | 3,374 / 3,382 covered (**99.8%**) | 2,793 / 2,797 covered (**99.9%**) |

Both oracles share exactly one rule with the analyzer, and it is a rule about the PARSER'S OUTPUT
rather than about julia's module grammar — see `julia-exports.ts`'s header for why that is not circular.
Neither calls a function of the code under test, and neither shares a key set, guard list or resolver.

### `using A, B` published one module, and a 17-module statement is one line of `DataFrames.jl`

`importTargets()` walked a statement's named children **in order**, carrying a `pending` variable, and
one branch read: *"a bare identifier when something is already pending, with no items yet, and a
different name — that is an ITEM of the pending target."* That branch cannot tell a second **MODULE**
from an item of the first. `using A, B` names two modules.

`DataFrames.jl/src/DataFrames.jl:3-19` is ONE `using` statement naming **17** modules. The analyzer
published `Base.Sort` and called the other sixteen items of it. Corpus-wide, measured by the oracle over
the whole admitted population: **8 `imports` edges were missing on a 200-file draw before the fix and
1,674 after** — 167 of 440 truth edges, 38% of the type, on a draw that included that one file.

`validation/m14/fixtures/julia/import-export-shapes.ts` is the instrument that says this is not a
corner: 596 statements in a 400-file draw, **52 distinct shapes**, of which 32 are two-path and 12 are
three-path. The write is now stateless, and the shape census is what both the oracle and the fix cite
rather than `grammar.js`'s prose.

Two smaller shapes fell out of the same rewrite:

- **`import A as B` published nothing.** The `import_alias` branch was gated on a `pending` that a
  statement whose *only* named child is an `import_alias` never had, so
  `StaticArrays.jl/ext/StaticArraysChainRulesCoreExt.jl`'s `import ChainRulesCore as CRC` was dropped
  whole. `as` renames the local binding and does not change what is imported, so the edge asserts the
  MODULE — and `items` no longer carries the alias, which was asserting a dependency on a binding named
  `B` inside a module that need not have one.
- **`uses A: x` and `import A as B` were indistinguishable on the wire.** They are different facts about
  the same dependency, so the edge now carries `importRenamed`. This exists because the lane-owned
  mutant that reinstates the pre-fix drop **survived its first run**: it matched on a metadata flag the
  analyzer never set, so it filtered nothing and passed by doing nothing.

### The census could not have found the first one, and that is what its granularity is

`census.ts` reconciles **files carrying the construct** against **files whose edge fired** — 961 against
961, silent: 0, and it has reported silent: 0 for this type the whole time. A file whose *first* module
produced an edge passes, so a missing second target is invisible at file granularity no matter how many
times the reconciliation runs. That is not a defect in the reconciliation; it is the resolution of the
instrument, and the honest reading is that it answers "does this file have an import edge", not "does
this file have an import edge for every module it imports". **A differential against an independent
derivation is a different instrument at a different resolution**, and this is the case for keeping both.

### Four `exports` edges were fabricated, and the grammar is why

`public` and `export` are **contextual keywords** in julia — keywords only when a name list follows. So
`public = expr` declares a local variable named `public`, and it is not an export of anything. The
production grammar emits a `public_statement` for it anyway:

```
Documenter.jl/src/expander_pipeline.jl:632   public = get(fields, :Public, true)
julia/stdlib/REPL/src/docview.jl:408          public = Base.ispublic(binding.mod, binding.var)
```

The analyzer published `exports` edges from both: for the local `fields`, the local `private` and a bare
`:` in the first, and in the second for **`binding`, a function parameter of `summarize`**. A fabricated
export is a fake dependency — counted `unexplained` by every oracle, and wrong refactoring advice in
`bb_impact`.

The refusal is *"the first NAMED child of the statement is an `ERROR`"*, and it is **not** "contains an
ERROR", because the measurement says those are different populations:

| class | count | what it is | what the analyzer does |
|---|---|---|---|
| ERROR descendant, any | **49** of 3,570 statements | — | — |
| legitimate julia the grammar cannot fully parse | **45** | `import .Base.Math.@horner` (`julia/base/special/log.jl:12`, in julia's own stdlib), `import ..test_mod.@old_hyg` (32 in `julia/JuliaLowering/test/scopes.jl`), `import B.@mac as @mac2` | **kept** — the module path around the unparsed part still parses, so the dependency that exists is recorded |
| the statement node itself is wrong | **2** | `public = expr` | **refused** — no name list was attached, so there is no export |
| genuine `public` that also carries an ERROR | **2** | `public Test_y, Text_x, …` (55 names, `julia/stdlib/REPL/test/replcompletions.jl:21`); `@compat(public, (…))` (60 names, `Flux.jl/src/Flux.jl:55`) | **kept** — both begin with a real `identifier` |

Refusing on "contains an ERROR" would have deleted 45 real edges to save 2 fabricated ones, and would
have cost the ~115 genuine exported names those two statements carry. The census reconciliation is the
independent witness that the refusal landed where it was meant to: `exports` silent files went from 1
to **3**, and it **names** them — `Documenter.jl/src/expander_pipeline.jl` and
`julia/stdlib/REPL/src/docview.jl` (the two misparses, now correctly silent) and
`julia/test/precompile.jl`, whose statement is `export $Foo_module, $FooBase_module` inside generated
code. An interpolated name is not a binding, so publishing no export edge there is the right answer and
is stated here rather than left as a silent file in a table.

### Every residual disagreement is about WHICH SCOPE, not about whether

The 20 residual `imports` disagreements (8 oracle-only, 12 analyzer-only) and 4 of the 6 `exports` ones
are **one phenomenon**: the same dependency, attributed to a nested scope by one side and to the
enclosing module by the other. `Documenter.jl/test/doctests/fix/tests.jl:45` is
`include(...); @eval import .Foo` inside `function test_doctest_fix` — the analyzer sources the edge at
the function, the oracle at `DocTestFixTest`. Julia evaluates `@eval` in the enclosing **module**, so the
oracle's reading is the better one, but establishing that needs `@eval`'s expansion semantics rather
than the tree, and one edge is not worth an unmeasured change.

It is also invisible to this instrument by construction: the comparison key is a per-file SET, so once
both sides have deduplicated, `root|Test` (from `testdefs.jl:3`) and `runtests|Test` (from
`testdefs.jl:21`, inside `@eval(m, using Test, Random)`) are one entry, and the extra specificity reads
as an unexplained row with no missing counterpart. **4 of the 12 analyzer-only `imports` rows are this**
(`old_imp|.Exporter` is the third statement of three in `julia/JuliaLowering/test/import.jl` naming
`.Exporter`). Reported as a limit of the comparison, not as 20 edges.

### Two `exports` edges this lane cannot get, and the shared rule that takes them

`julia/base/boot.jl:222` and `julia/base/exports.jl:4` both `export <:`, and `<:` is a real julia
operator with real call sites — `sort!(v, by = <)` is idiomatic. The analyzer publishes the name into
`ExportInfo[]` and the relationship does not arrive, which is the shape of a FILTER rather than a
missing branch:

```js
// src/ast/pool-worker.ts:654, filterNoiseRelationships
if (/[{}`<>\n\r\t]/.test(leaf)) return false
```

That rule is there to block HTML-ish garbage (`<tag>`, `<div>`) and it does that. It also deletes every
relationship whose target is a comparison or shift operator, and `struct Foo{T}` being the norm in
julia means the containment edges to parametric type names go with it. `validation/m14/fixtures/julia/
shared-filter-cost.ts` measures the whole cost with the filter's own rules, over all 1,985 files:

```
relationships emitted by analyze(): 236,084 · kept: 235,878 · DELETED: 206
  123  deleted by the ANGLE-BRACKET / WHITESPACE rules alone — a well-formed target no other rule
      in the filter would have touched. Of those, 52 name a symbol this analyzer PUBLISHED in the
      same file, so the edge pointed at a real declaration.
  83  deleted by the LENGTH / NEWLINE / LEAF-LENGTH rules, i.e. the target is a source FRAGMENT.
      For those the filter is right and the defect is upstream.
```

Per type, the 123: `calls` 53 · `contains` **50** · `uses` 18 · `exports` 2. The 50 `contains` rows are
`FPVector{T<:FP}`, `StaticMatrixLike{T}`, `StaticArrayNoEltype{S, N, T}`, `Base.:<`, `bits::Vector{UInt64}`
— real published symbols, so the graph loses containment of parametric type declarations. The 18 `uses`
rows are `<`, `<=`, `(<<)`, `(>>)`, `>>`, `(<)`, `(<=)`, `(>=)`. **Every other language with `<`/`>`
operators or generic parameters pays this and none of them has measured it**; §8 carries it as a shared
file.

The 83 are a different finding and this lane owns them: **the analyzer publishes symbols whose NAME is a
multi-line source fragment** — `contains` targets like `"data::Vector{Int}\n    count::Int"` and
`"const matches::Union{MethodMatches,UnionSplitMethodMatches}\n..."`, 43 of them. The filter is right to
delete those edges; the defect is that the symbol exists. Not investigated per file, and declared as a
coverage gap rather than a measurement.

---

## `imports` and `exports` — two rulings overturned

Both types were RULED non-applicable by this lane. **Both rulings were wrong**, and the reason they
were wrong is the same shape in both: each named its own overturn condition, and each condition was
worded so that **doing the right thing could not satisfy it**. That is not a falsifiable condition.
A falsifiable ruling names a count that a correct implementation would move.

The independent corroboration is in the supervisor's own gate file.
`script/m14/ontology-coverage-gate.ts:143-152` carries this note on the **json** lane's table:

> `exports` WAS here and was removed: it was ruled on a grammar inventory ("no export_statement
> node") and that is the same unsound reasoning that produced the wrong `imports` ruling. […] it is
> emitted now, and the gate re-measures rather than trusting this note.

So the correction had already been made once, on another lane, for the same argument, and this lane
made it again anyway.

### `imports` — EMITTED, 3,386 edges across 961 files

**What the ruling claimed.** Not emitted, because `RelationshipType.Imports` serializes to
`"brain_import"` (`src/ast/types.ts:69`) and the repo treats the `ImportInfo[]` channel as the import
surface.

**Why that was wrong.** `"brain_import"` constrains no lane at all. It is the string *every* lane
writes through when it emits the relationship:

| lane | site | source of the edge |
|---|---|---|
| python | `real-python-analyzer.ts:979`, `:1050` | `ctx.moduleName`, conf 1.0 |
| lua | `real-lua-analyzer.ts:569` | `frame.callable \|\| "global"` |
| yaml | `real-yaml-analyzer.ts:1017` | `path` |
| nim | `real-nim-analyzer.ts:1064` | — |
| typescript | `real-typescript-analyzer.ts:5509` | — |

Python is the exact structural analogue — a dynamic language whose module dependency is an
`import`/`using` statement — and it emits the relationship **and** fills `ctx.imports` from the same
walk. A convention was read as a constraint.

**What the ruling got right, and kept.** Its overturn condition was *"a julia `imports`
relationship row that is not an import-site artifact — a row whose source is the importing
declaration rather than the literal `root`"*. That is a real distinction and it is now the emitted
shape: **446 of 1,502 edges carry a module symbol as their source and 595 carry the file scope**,
because most Julia corpus files open no module and a top-level `using` imports into `Main`.

**Resolution, and it is not close.** Target end: **53.5% (1,810) resolve to a declaration elsewhere in
this corpus**, 10.3% (349) are reachable through the file's own import path, 0.6% (20) resolve
in-file, and **35.6% (1,204) resolve to nothing** — `Dates`, `UUIDs`, `Printf`, `Test`, and now
`DataFrames`, `Graphs`, `Flux`, `StaticArrays` and the rest of the ecosystem, none of which is a
dependency of any other file in this corpus because each package is a separate world. Both-ends is
**0.4%**. Both ends got slightly worse as the corpus grew and that is the expected direction: adding
independent packages adds `using` targets that nothing in the corpus can satisfy. That number is a property of the
construct, not a defect in the edge: `using Dates` names a module this corpus does not contain, and a
Python `import numpy` resolves no better inside a Python repository. The honest statement is that
half of these edges are walkable at project scope and half name things outside the project, and the
census separates those two buckets rather than averaging them into one number.

### `exports` — EMITTED, 2,795 edges across 207 files

**What the ruling claimed.** Not emitted, for the same `brain_export` reason, "and additionally
because an `export` **declares nothing**".

**Why that was wrong, in two parts.** The serialization argument fails as above. The
`declaresNothing` argument was **correct** and is honoured: the emitted edge asserts no kind, no
symbol is fabricated, and the fixture proves it by exporting `Exported` (a `class`) and
`export_declare` (a `function`) under one statement. The mistake was promoting a real constraint on
*what the edge may claim* into a reason for *not emitting the edge at all*. `real-python-analyzer.ts:1166`
emits both channels from a single `__all__` walk and asserts no kind about the exported name either.

**Why the ruling's condition was unfalsifiable.** *"An `exports` relationship count above the
`ExportInfo` count for the same corpus."* Emitting one row per `ExportInfo` entry **cannot exceed
it**. The condition could only ever be met by an edge carrying something the channel does not — i.e.
by a wrong edge. A threshold that only a defect can cross is not a test.

**Resolution.** Target end: **33.0% (921) in-file unique, 48.2% (1,346) resolve elsewhere in the
corpus, 6.4% (180) in-file ambiguous, 12.1% (339) resolve to nothing**; 87.9% of targets bind
somewhere. Both-ends is 28.6%, limited by the source end (71.6%): 2,001 edges carry a module symbol,
794 carry the file scope. In-file unique fell from 41.8% to 33.0% and both-ends from 34.4% to 28.6%
purely because the corpus grew: a module in an ecosystem package is more likely to export a name that
several of its own files also declare than a `Base` module was.

### The construct count vs the edge count — the check that found a live defect

Reconciling *files containing the construct* against *files whose edge fired* is what exposed a
second, independent defect. It is now a standing census output:

```
imports   files with the construct: 961   files with >=1 edge: 961   silent: 0
exports   files with the construct: 210   files with >=1 edge: 207   silent: 3
```

**The three silent `exports` files are named by the instrument, and they are not the
`selected_import` defect below — they are the four FABRICATED edges being gone.** When
`script/m14/oracles/julia-exports.ts` was written it disagreed with `exportableName()` on four
edges, and the analyzer was wrong: they were `public = expr` statements, where `public` is a
contextual keyword, so `public = 1` declares a *variable* rather than exporting anything. Deleting
them moved this row from `210 / 209 / 1` to `210 / 207 / 3` — two of the three silent files were
silent only because their sole edge was one of the four. The remainder are
`Documenter.jl/src/expander_pipeline.jl`, `julia/stdlib/REPL/src/docview.jl` and
`julia/test/precompile.jl`, and **they have not been investigated per file.** A construct-present /
edge-absent pair is the shape a coverage gap has, so it is recorded rather than explained.

**`using Base: isexpr` produced no edge at all.** That form parses as a `selected_import` node, and
`importTargets` matched neither `import_path` nor a bare `identifier` there, so it returned an empty
list. "**583 of the 1,675 import statements across the 971 admitted files at the time of that fix** were
contributing nothing — 1,246 of the 3,154 across the present 1,985 admitted files, by the same
proportion, since the `selected_import` form is idiomatic in every project that touches the standard
library by name —
including `using Base: isexpr` at `julia/Compiler/src/Compiler.jl:40` — how the compiler reaches its
own standard library.

It was invisible three ways at once: the statements parse without an `ERROR` node, `parseFile` throws
nothing, and every affected file still publishes hundreds of symbols from its other declarations.
Only the statements-against-edges count finds it. Fixing it moved `imports` from 399 to 504 files.

The one `exports` shortfall is a **deliberate refusal**, and the census says so where the number is
printed: `julia/test/precompile.jl:15` is `export $Foo_module, $FooBase_module`, whose names are
`interpolation_expression` nodes computed at macro-expansion time. There is no name to publish, and
emitting the literal `$Foo_module` would assert a binding that exists nowhere in the file. The
alternative — a green 152/152 — would have meant asserting two names it cannot know.

---

## The arbiter's exit 0 reproduced once, and both causes are still unfixed

After the `imports`/`exports` work, `npx tsx script/m14/ontology-coverage-gate.ts julia` ran to
completion and **agreed with the census to the edge on all ten types**:

```
emitted 9/10   ruled-sound 1   FALSIFIED 0   ruled-without-justification 0
calls 122,150 · uses 37,087 · contains 14,299 · imports 3,386 · references 50,150 ·
exports 2,795 · extends 2,580 · overrides 3 · instantiates 3,428 · implements RULED-SOUND
EXIT=0
```

**That is a data point about a PROBABILISTIC failure, not a retraction, and both shared defects that
make the gate unreliable are still in the tree as of this commit — checked in the same run, not read off
the previous version of this file:**

- `src/ast/engine.ts:1441-1447` still reads `const tree = parser.parse(content)` immediately followed by
  `clearTimeout(parseBomb)`, with no `try`/`finally`. §8 row 1 is unactioned, so a throwing parse still
  orphans a 120 s `process.exit(1)` bomb that names a file which had already failed.
- `script/m14/ontology-coverage-gate.ts:240` is still `await Promise.all(Array.from({ length: 8 }, …))`.
  §8 row 2 is unactioned.

So the honest statement is the one this lane already corrected itself to: the 8-way trap is real and
**probabilistic**, no rate can honestly be quoted for it, the arbiter has now both died naming a file
that had not failed and exited 0 on the same corpus, and a green arbiter run is **not** evidence that the
run was clean. The per-type agreement above is worth having and is worth less than it looks: it is one
sample of a process that has been observed to abort.

**A GREEN ARBITER RUN ALSO REWRITES A FILE THIS LANE DOES NOT OWN.** `docs/DOC-TRUTH-EMISSIONS.md` is a
register over all 47 analyzers and the gate regenerates it. Its drift after the 149 shared commits merged
in `9e5a0a808` is not julia's — UNDOCUMENTED 40 → 43, NO_CLAIM_TABLE 19 → 15, css's table line 52 → 54,
and a column of `Ontology table at line N` entries for other languages — and it was stale for the whole
repo before this lane ran anything. It is deliberately **not committed here**: six lanes would each
regenerate it and each would conflict with the others. Reported as a shared item.

---

## `implements` — RULED

**Instrument: A, grammar-inventory.** Julia has no interface-conformance relation. `abstract type`
participates in a **type hierarchy** (`<:`), not in a protocol relation, and publishing
`S implements I` for `struct S <: I` would apply the managed-OO ontology to a language that does not
have it.

**Probe.** `wasm/tree-sitter-julia.wasm` produces **149 distinct node types over the 1,985 admitted
files (7,163,916 nodes visited)**. The count is the same 149 the old 971-file corpus produced, which
is itself part of the evidence: 1,014 additional files from eleven unrelated projects added **zero**
node types, so the grammar's vocabulary is saturated with respect to julia source rather than merely
large enough for the sample that happened to be available. Twelve node-type names were named from the ontology —
`implements_clause`, `interface_implementation`, `class_implements`, `protocol_conformance`,
`trait_implementation`, `object_declaration`, `protocol_declaration`, `interface_declaration`,
`trait_declaration`, `class_declaration`, `mixin_clause`, `conform_clause` — and the grammar produces
**none of them**.

The construct is not merely absent as a clause: the corpus's nearest candidate occurs **449 times
across 87 files** — a supertype clause naming an `abstract type` declared in the same file, e.g.
`json_jl/src/parse.jl:156` `JSONReadStyle{O,T,S} <: JSONStyle` and
`Aqua.jl/test/pkgs/PkgWithAmbiguities.jl:16` `SingletonType <: AbstractType`. Every one of those is a **subtype**
relation and is published as `extends`. That is a number, and it is why the ruling is sound rather than
convenient: the thing `implements` would carry here is already carried, under its own name.

**What would overturn this ruling:** a non-zero count of any of the 12 named node types in the
instrument-A inventory, **or** a corpus measurement of an `implements` row that is not a subtype
relation. The census prints the first directly.

**The shape of that overturn condition, stated because a ruling whose condition no correct
implementation can meet is decorative rather than falsifiable.** Neither half of it is reachable by
writing a better analyzer: both require julia or its grammar to change. The first is a count the gate
can take today and does; the second asks for an `implements` row that is not a subtype relation, and
**no julia syntax produces one** — `abstract type` and `primitive type` enter the hierarchy only
through `<:` and `>:` (`script/m14/julia-ruled.ts:150-152` counts exactly those two operators), and
duck typing has no declaration to point at. So the honest description of this ruling is that it is
falsifiable **by the language and not by the implementation**, and a reviewer who believes the
mapping should be split cannot settle it by writing code: the 449 occurrences in 87 files are the
figure the argument has to be made against, and `JULIA_RULED_INSTRUMENT_B` in
`script/m14/julia-ruled.ts` is the table that reports them, so swapping the registered instrument
turns the gate's verdict to FALSIFIED in one edit.

---

## `overrides` — EMITTED, and the earlier DECLINE was wrong

An earlier version of this file declined `overrides`, and so did the analyzer's own header, on the
grounds that *"Julia has multiple dispatch, not overriding"*. That argument is **sound for the case it
names** and **silent about the case julia has**. Two methods with the same name and different
signatures are different methods, both live, neither replacing the other — true, and irrelevant to the
method table. Julia's method table holds **exactly one entry per `(name, signature)` pair**, so a
second declaration of the *same* pair replaces the first, and Julia says so itself: under
`--warn-overwrite=yes` it prints
`WARNING: Method definition f(Int) in module Main at line 12 overwritten at line 40`.

This is the failure `script/m14/ontology-coverage-gate.ts`'s header records as **BD8b** for bash: a
type omitted on a prose justification, invisible to the differential because the oracle omitted the
type too. Two implementations that both say nothing agree exactly.

### What it is in this language

An `overrides` edge means: *a later declaration in the same method-table owner replaced an earlier
declaration of the same method — same name, same argument list, same `where` clause.* The edge runs
`enclosing owner -> method name`, and `metadata.replacesLine` names the displaced site.

### The edge shape, and why it is not `name -> name`

A replacement's two endpoints ARE the same symbol, so a self-loop `f -overrides-> f` is the most
literally accurate shape available — and this codebase has ruled it out three times:

- `src/ast/real-php-analyzer.ts:2496` — *"UNRESOLVABLE and emit NO edge (a self-loop is always
  fabrication)"*
- `src/lsp/rich_hover.ts:222` — *"Degenerate self-loop rows … are not connections and not usages:
  skip them."*
- `src/intelligence/patterns/orphans.ts:818` — a self-loop `overrides` row is listed under **REFUSED
  EVIDENCE**, citing the rake `listen` regression

So the SOURCE is the enclosing **declared** owner — a `module`, or a type declaration, both of which
own a method table — and the target is the method. `module M … f(x) = 1; f(x) = 2 … end` gives
`M -overrides-> f` with both ends binding to real symbols in the same file. Same shape the bash lane
settled on and the shape `src/ast/override-retarget.ts` consumes.

### Why a TYPE owns a method table, and where that reading came from

This was found by the oracle, not by review. `validation/m14/fixtures/julia/overrides-differential.ts`
drives the analyzer and an independent derivation over all 1,985 files; an early version of the oracle
scoped a method table by the enclosing **module** only, and it disagreed with the analyzer on exactly
one construct in the corpus: `julia/test/core.jl:8196-8209` declares `struct S36104{K,V}` twice
inside `module M36104`, each with the same two inner constructors, and the file's own comment says
*"check that redefining it works"*.

The oracle was wrong. An **inner** constructor — `S36104{K,V}() where {K,V} = new()` written inside a
`struct` body — is added to the **type's** constructor table, and that table hangs off the type
*object*. A second `struct S36104{K,V}` creates a NEW type object with a NEW, EMPTY table and rebinds
the name; the first type becomes unreachable. The second constructor therefore does not displace the
first method in a live table — it writes into a different one.

**No julia runtime was available in this environment**, so that is an argument from Julia's data
model and not an observed result. It is stated as such because the opposite conclusion — *the analyzer
is under-emitting and the oracle found a real gap* — was the tempting reading of the same
disagreement, and only knowing where Julia keeps the table distinguishes them.

### Four guards, each with the measurement that put it there

This type took four rounds of measurement, and the edge count fell **417 → 237 → 200 → 163 → 44 → 3**
as guards landed. Every step down was a fabrication removed. **The corpus then doubled to 1,985 files
and the funnel was re-measured from the top, because a guard set calibrated on 941 files of one project
is a claim about that project until it is asked about 1,014 more.** The shape is unchanged and every
step is larger:

| guard | measured evidence over 971 files | over 1,985 files | edges removed |
|---|---|---|---|
| unconditional position | 417 redefinition pairs across 109 files; **237 across 57** survive | **487 across 130; 278 across 67 survive** | 487 → 278 |
| not a local binding | 200 pairs | **205 across 52** | 278 → 205 |
| the enclosing scope differs | 163 pairs | **163 across 46** | 205 → 163 |
| a DECLARED owner | 44 pairs | 44 (unchanged by construction — the three surviving files are all in `julia`) | 163 → 44 |
| the guards combined | **3 edges** | **3 edges** | 44 → 3 |

**The corpus grew the candidate pool 17% (417 → 487) and grew the emitted count by 0%, and that is the
result worth having.** Eleven ecosystem packages were asked the same question `JuliaLang/julia` was
asked and produced 70 more identical-signature pairs, 41 more after the unconditional-position guard,
and **not one edge**: `Documenter.jl/test/examples/make.jl:89,103,118` declares `f()` three times and
`Documenter.jl/test/missingdocs/make.jl:10,21` declares `f()` twice, both inside generated test-example
modules, and neither is a method-table replacement a refactoring tool should be told about. The guards
are not narrow because the corpus is; they are narrow because julia writes closures under the same
name and signature constantly.

**Unconditional position.** `julia/JuliaLowering/src/lazy.jl:437-442` is
`if VERSION < v"1.11" … mem(n) = … else … mem(n) = … end` — same name, same signature, and exactly one
branch runs. Version guards are idiomatic Julia, so this bucket is large and counting it would have
been the fabrication the workstream's rule exists to prevent. The guard walks **ancestors**
(`else_clause` is not adjacent to its declaration) and covers `macrocall_expression` and the quote
forms, whose content is code Julia writes at expansion rather than text this file declares.

**The short-circuit branch, and why it is live.** `cond && function f() … end` is a version-guarded
method definition, so `&&`'s right operand is refused too. Measured over the 1,985 admitted files:
**14,710 `&&` binary_expressions, of which exactly 1 has a declaration node as its right operand** —
`julia/JuliaSyntax/src/core/parse_stream.jl:316`,
`VERSION < v"1.11.0-DEV.753" && function ParseStream(io::IOBuffer; version=VERSION)`. The count of
`&&` nodes grew by 3,161 with the corpus and the count that matters did not move: still exactly one
file in 1,985 writes a method definition behind `&&`, which is why this guard removes exactly one
fabrication and no more. The same branch tested with `||` returns **0 of 6,537**, so `||` is
deliberately absent: a predicate the grammar cannot reach is what honesty contract §2's L2 audit
exists to report, and it is reported as unreachable rather than as a zero that looks like coverage.

**Local bindings.** Inside a function body `f(x) = …` binds a *local variable* holding a closure. It
adds no method and displaces nothing. `compound_statement` is deliberately **not** in the guard set
because it is the node for both a function body *and* a top-level `begin … end` inside a module, and
the second is a legitimate method-table position.

**The owner's identity, not its name.** Two modules in one file can share a name and are still two
modules with two method tables. `julia/test/deprecation_exec.jl` declares `module Src` three times.
This is worth stating twice because **the first fix did not work**: the scope *name* threaded down
the pre-pass while its *line* reset to `0` at every frame, so every key came out `name@0` and the
change was indistinguishable from no change. A fixture with one module cannot see that. Reading the
source of all 63 edges found it.

### The 3 surviving edges, each verified by reading its file

```
julia/Compiler/test/contextual.jl:138  contextual[module] -> f[function]     replacesLine=136  sig=()
julia/test/meta.jl:242         TestExpandInWorldModule[module] -> m[macro] replacesLine=240  sig=()
julia/test/reflection.jl:1123  MethodDeletion[module] -> foo[function]     replacesLine=1118 sig=(::Int, ::Int)
```

`contextual.jl:136-139` is `f() = 1`, `@test overdub(Ctx(), f) === 1`, `f() = 2`,
`@test overdub(Ctx(), f) === 2` — the test after the second declaration asserts the replacement took
effect. `meta.jl:240-244` is `macro m() 1 end` then `macro m() 2 end`, and the test asserts `@m`
expands to `1`, i.e. the first still wins — a macro redefinition exactly.

### It is not `f(x)` replacing `f(x, y)`

`area(r::Int) = r * r` beside `area(r::Float64)` is a **new method**, not a replacement, and this is
pinned as a negative. The signature is the whole argument list plus the `where` clause:
`f(x) where {T} = …` and `f(x) where {S} = …` are two different methods, and `f(x) = 1` and
`f( x ) = 2` are the same one.

### The refusals, counted rather than hidden

`overrides` is refused at **file scope**, which is the majority case: 71.9% of the admitted corpus
declares no module, and `global` is this repo's documented synthetic scope rather than a symbol, so an
edge sourced from it resolves to nothing. The census prints every guard's surviving count so the
refusal is a number and not an absence: **417 → 237 → 200 → 163 → 44 → 3.**

---

# The six questions, per emitted type

Measured through `parseFile`. **RESOLVED means BOTH endpoints bind to a symbol declared in the SAME
file**, because the analyzer is per-file and that is the resolution one file's graph can promise.

**A correction, and it is the largest one in this file.** The resolution column used to read
`calls` 54.8%, `uses` 56.1%, `references` 53.7%, `extends` 64.1%. Those numbers were measured
against a **single union set of every symbol name in the whole corpus** — "is this endpoint a name
somewhere in the whole corpus" — while the text described them as per-file. Measured against each file's own
symbol table they are **19.8%, 25.0%, 19.5% and 20.4%** — and on the present 1,985-file corpus they
are **18.6%, 30.5%, 19.9% and 27.8%**: the old figures overstated per-file resolution by **2.2× to
3.2×**, and the corpus doubling cost a further 2 to 3 points on every one of the four. The union number is not worthless — it is what a project-wide index
can resolve — but it is a different number and it was published under the wrong heading.

| type | EXISTS | FIRES | CORRECT | LABELLED | RESOLVED (both ends) | CONFIDENT |
|---|---|---|---|---|---|---|
| `calls` | yes | 121,911 / 1,854 files | **75.8% covered / 294 unexplained** of 1,214, oracle `julia-calls`, **target only** | `usage_contextual` | **18.6%** (src 78.8 / tgt 21.3 / neither 18.5) | conf 1.0 on all; **0 under 0.7** |
| `uses` | yes | 37,091 / 1,480 | **98.9% / 5 unexplained** of 473, oracle `julia-refs`, **target only** | `usage_contextual` | **30.5%** (src 79.1 / tgt 32.7 / neither 18.7) | conf 0.9; **0 under 0.7** |
| `contains` | yes | 14,800 / 910 | **86.8% / 40 unexplained** of 302, oracle `julia-contains`, **both ends**; it found a real defect | `structural` | **0.1%** (neither 0.0) | conf 1.0; **0 under 0.7** |
| `references` | yes | 52,098 / 1,664 | **88.0% / 52 unexplained** of 434, oracle `julia-refs`, **target only** | `import_based` | **16.2%** (src 86.0 / tgt 17.5 / neither 12.8) | conf 1.0 ×46,698 + 0.95 ×3,452; **0 under 0.7** |
| `imports` | yes | 3,384 / 961 | **lane-owned oracle `julia-imports`, 99.8% agreement — NOT yet wired into F5**, so at the F5 level this label is still compared against nothing | `import_based` | **0.4%** both-ends (src 51.2 / tgt 0.7); target-end 53.5% corpus-only + 10.3% external-by-import | conf 1.0; **0 under 0.7** |
| `exports` | yes | 2,797 / 207 | **lane-owned oracle `julia-exports`, 99.9% agreement — NOT yet wired into F5**, so at the F5 level this label is still compared against nothing | `import_based` | **29.5%** (src 71.6 / tgt 39.4); target-end 87.9% bind somewhere | conf 1.0; **0 under 0.7** |
| `extends` | yes | 2,522 / 536 | **57.1% / 12 unexplained** of 28, oracle `julia-type-edges`, **both ends** | `structural` | **19.9%** (src 54.6 / tgt 27.8 / neither 37.5) | conf 1.0; **0 under 0.7** |
| `instantiates` | yes | 3,459 / 533 | **all 19 truth edges covered, 0 missing**, 7 of 26 unexplained, oracle `julia-type-edges`, **target only** | `usage_contextual` | **78.6%** (tgt 100.0, src 79.1) | conf 0.9; **0 under 0.7** |
| `overrides` | yes | 3 / 3 | **lane-owned oracle, 3/3, 0 unexplained, 0 missing — NOT yet wired into F5.** `overrides-differential.ts` covers the type over the whole corpus, and the 40-file check now exercises it too (1 edge, both ends, 100%) | `structural` | **100.0%** | conf 1.0; **0 under 0.7** |

`contains` at 99.9% and `overrides` at 100.0% are the reference points showing the measurement is not
simply reporting that most edges are cross-file. The 17.2–23.6% figures for the other four are what a
consumer of one file's graph sees on a corpus of fourteen projects, and they are LOWER than the
19.5–25.0% this file reported when the corpus was three — a realistic corpus has more cross-file edges
than one upstream project does, so the per-file number improved for neither reason.

### The heuristic ratio is 0.0% for every type

Every one of the 235,878 rows is at or above 0.9 and `evidenceClass` is set on every one of them.
Honesty contract §4 requires the heuristic/deterministic ratio to be a queryable number, and for this
lane the answer is that there are none to count. That is a property of the design — every edge is a
syntax fact — and it is worth reading against the resolution column, because "no heuristics" and
"resolves 17.2% of the time" are independent facts and only the first is good news.

**One gap in the labelling, found and fixed:** `classifyEvidenceTier` had **no arm for `overrides`**.
It read `contains`, `imports`/`exports`/`references`, `calls`/`uses`/`instantiates` and
`extends`/`implements`, and an unlisted type falls through with no tier at all — so the first 6
`overrides` edges were published with **no `evidenceClass`**, which every consumer that groups
relationships by tier counted as unclassified. It now sets `structural`, pinned as a value in the
fixture.

## `decorates` — EMITTED, 2,394 rows over the whole population

**THE CONSTRUCT IS JULIA'S MACRO APPLIED TO A DECLARATION, AND THE DIRECTION IS THE CONTRACT'S.**
`@inline function f`, `Base.@kwdef mutable struct S`, `@doc "…" function g` and `@inline h(x) = x`
are applications of a macro to syntax, not calls to it. `src/ast/types.ts` fixes the direction as
**decorated declaration → decorator**, and that is what this lane publishes: source = the declared
symbol (`f`, `S`, `g`, `h`), target = the macro's own name (`inline`, `kwdef`, `doc`), with
`decoratorName`, `decoratedKind` and `isMacroDecorator` on every row.

**WHY THIS IS NOT A `calls` EDGE.** A macro runs at expansion time and is handed the syntax it
wraps; no call site to `inline` exists in the source. The old behaviour published `calls -> inline`,
which asserted a call the program never makes. The boundary is pinned negatively: `@time f(1)`
contains no declaration, so it stays `calls -> time` (`isMacroCall`) and the call inside its
argument remains `calls -> f`.

**THE LADDER STOPPED AT R3, BECAUSE THE TREE ALREADY HOLDS THE FACT.** The served grammar carries
`macrocall_expression` → `macro_identifier` + `macro_argument_list`, and the declaration is one of
the argument nodes (`function_definition`, `struct_definition`, `assignment`, …). No newer build
adds a node (R1), and a patch would add no fact the tree lacks (R2); R3 reads the existing nodes.
The rule scans the **whole argument list**, not child 0, because `@doc "…"` puts a string first —
the shape that would have been missed by the obvious implementation.

**MEASURED, WHOLE POPULATION, 1,985 of 1,985 parsed, 0 failed**
(~~validation/m14/measurements/julia-gate-whole-2026-10-28c.json~~): **2,394 `decorates` edges — 345
resolved, 1,335 ambiguous, 714 unresolved** after JUL-D22 removed 298 rows harvested from one
recovered argument-list span (the 2026-10-27 arm read 2,679; that count is superseded, not averaged). The unresolved half is mostly `Base.@kwdef`,
`@inline` and `@doc`: the decorator is a `Base` binding that no file of the project declares, so a
per-file analyzer cannot resolve it. Reversing the direction would make those rows resolve and
would be false; the lane leaves them as walls and says so. `collRes` is 0 on this type.

**FIXTURE.** `validation/m14/fixtures/julia/decorated-declarations.jl` pins four fires (qualified
macro on a struct, long form, docstring-first form, short form) and the `@time` negative, with forbid
rows for `decorates -> time` and `decorates -> Base`. `validation/m14/fixtures/julia/extended-values.jl`
puts the nearest `renders` and `mixes_in` constructs beside an implemented `decorates` row and forbids
both ruled values on those sites. The suite reads **8 pass / 0 fail**.

## `renders` — RULED, ladder walked, 0 sites

**THE CONSTRUCT DOES NOT EXIST IN JULIA, AND THE NEAREST ONE IS COUNTED.** `renders` requires a
component element that constructs another component (`src/ast/types.ts`: target = the rendered
COMPONENT). Julia has no component/element syntax; its nearest construct is an ordinary function
named `render`.

**THE LADDER, RUNG BY RUNG.** **R1** is unavailable: the served build is already the lane's vendored
patched source (`grammars/tree-sitter-julia/PIN.md` P2–P5), and no published tree-sitter-julia build
adds a construct the language does not have. **R2** is mechanically available — this repo rebuilds a
patched grammar (P2–P5 is the proof) — but a patch would have to invent syntax Julia's own parser
rejects, so the reason is the **language**, not the grammar's expressiveness. **R3** has no existing
node to read: a call is a call, and a string is a string.

**MEASURED.** The wired build declares **245 ids = 224 unique names**, and **0** name a render,
component, element, JSX, template, vnode, fragment or slot construct
(`validation/m14/measurements/julia-extended-census.json`, `grammar.candidateScan`). The whole
1,985-file population produces **149 node types and 0 rendering node types**. The nearest construct
is `render(...)`: **3 `calls -> render` edges in 2 files**, every one an ordinary call with a document
argument, e.g. `Documenter.jl/src/writers.jl:22`
`Selectors.runner(::Type{LaTeXFormat}, fmt, doc) = LaTeXWriter.render(doc, fmt)`. (A lexical scan
finds 7 `render(` spellings; four are function DEFINITIONS or a deduped row, which is why the edge
table — not the grep — is the count.) A `renders` row would name a component the source never declares.

**FALSIFIER.** A Julia AST site in which a call, macro or literal constructs a component element
whose tag denotes a declared component — or a served-build node type expressing rendering — retires
the ruling and puts `renders` back in the denominator as a gap.

## `mixes_in` — RULED, ladder walked, 0 sites

**JULIA HAS NO MEMBER-SET COMPOSITION.** `mixes_in` requires a class that composes a mixin into its
supertype chain, with the mixin's members entering the composing type (`src/ast/types.ts`). A Julia
struct has **at most one supertype**, written `<:`; there is no `with` clause, no trait inclusion,
and no copying of another type's fields or methods into it. The nearest construct is the declared
supertype, which is already published as `extends`.

**THE LADDER.** **R1** unavailable (no published build exposes a mixin clause; the served build is
the patched clone). **R2** mechanically available but it would fabricate a language construct — the
ladder is not a licence to invent syntax. **R3** unavailable: no existing node composes a member set
into a type.

**MEASURED.** **0 of 224** declared names express a mixin; **0 of 149** produced node types are a
mixin clause. The nearest construct is counted: **1,706 `<:` clauses in a declared type's `type_head`
across 390 files**, every one published as `extends`. The corpus contains exactly **one lexical
mention of `mixin`** — a comment in `julia/Compiler/test/inference.jl:5423` describing an
`abstract type … <: …` extension, not a member-set composition. A source-level `with`-like form
does not parse as Julia.

**FALSIFIER.** A Julia source form in which one type composes another type's member set into its own
supertype chain (Dart `class C with M`, PHP trait `use`, Go embedding), or a served-build node type
carrying a mixin application, retires the ruling and puts `mixes_in` back in the denominator.

## `part_of` — EMITTED at R3, 826 rows over the whole population

`include("path")` evaluates a file **inside the including module**. That is the `part_of` contract
(`src/ast/types.ts`): the part shares the including unit's single scope and has no module identity
of its own. Before this landing it was published as `calls -> include` — a call to a builtin that
names no dependency — so the file relation was absent while the call was present.

**THE LADDER STOPPED AT R3, AND THAT IS A MEASUREMENT, NOT A SHORTCUT.** The served grammar already
carries the construct (`call_expression` + `string_literal`), so there is no newer published build
to bump to (R1) and no fact a grammar patch could add (R2): the tree already holds the callee and
the literal path. R3 is an existing node type, and the analyzer now reads it.

**THE EDGE.** source = the enclosing scope (the module, or the callable for an include inside a
function); target = the file's **basename with its extension** (`part.jl`) — the spelling bash's own
module symbol uses, and the only spelling a file symbol could carry; `metadata.partRole: "library"`
is mandatory on every row (this file carries the directive and names the part), `partPath` keeps the
path as written, and `isJuliaInclude` identifies the rule. A literal path is a `part_of`; a variable
or an expression (`joinpath(...)`) is a **dynamic include** and stays a `calls` row marked
`isDynamicInclude`, because no file is named by the source. A module that declares `include`
shadows the builtin **for its own scope**, and the row is converted back to a call to that local
binding (`isShadowedInclude`) — the first version used a whole-file shadow test and the fixture
caught it converting the module's two real inclusions.

**THE FIXTURE IS THE CONTRACT, IN BOTH DIRECTIONS.**
`validation/m14/fixtures/julia/part-of-include.jl` pins three fires (plain path, nested path, an
include inside a callable) and three negatives (a variable, a `joinpath(...)` expression, and the
planted shadow), with forbid rows for the three files no source text names. The lane's fixture
suite reads **11 pass / 0 fail** after this landing; the older fixtures are untouched.

**MEASURED, WHOLE POPULATION, 1,985 of 1,985 parsed, 0 failed**
(~~validation/m14/measurements/julia-gate-whole-2026-10-28c.json~~): **826 `part_of` edges, 0 resolved,
826 unresolved.** That zero is a property of the TARGET, not a defect to paper over: the target is a
file basename (`part.jl`) and this lane publishes no file symbol, so no declaration key can answer
it. The arm counts every row unresolved BY CONSTRUCTION rather than calling it resolved by spelling.
The written path survives in `metadata.partPath`, and the fixture pins the basename rule. 826 is the
edge count; it is not the closure arm's older 1,034 include SITES over a different population — the
difference is dynamic and shadowed includes, which stay `calls`. The declaration
(`validation/m14/instruments/julia/incoming-declaration.json`) carries this as a stated caveat, so a
reader cannot mistake it for a resolution success.

## The completion verdict, and the residual it does not claim

The lane's coverage arithmetic is now **11 implemented / 11 applicable**: the ten canonical types
that Julia expresses, plus `decorates` and `part_of`; the denominator is 14 minus three rulings
(`implements`, `renders`, `mixes_in`). That is what the coverage gate certifies, and it is a
statement about TYPES, not about edges.

The whole-population arm (~~validation/m14/measurements/julia-gate-whole-2026-10-28c.json~~, 1,985 of
1,985 admitted files, 0 failed, 14 repositories) reads:

| edges | resolved | ambiguous | external | otherUnresolved | unclassed |
|---:|---:|---:|---:|---:|---:|
| 241,349 | 111,762 (46.3%) | 66,191 | 1,244 | 62,152 | **0** |

**THE ARM'S OWN VERDICT IS FAIL, AND THIS LANE DOES NOT RELABEL IT.** The five buckets partition
the edges exactly and `unclassed` is 0, which is what the completion gate's `resolved` condition
checks; the 45.9% is a FLOOR on correct resolution, not a claim that every resolved pick is right.
`collRes` is 435 (a tie-break pick inside the resolved column) and the fleet's indexer measures a
large share of such picks as wrong. The dominant wall is structural and priced in JUL-D7/JUL-D18:
the analyzer is PER FILE with `index=no`, and Julia's method table holds one entry per
`(name, signature)` across files, so a call in a function body cannot see the declaration it will
dispatch to. The method-table pass that would move it belongs to `parallel-indexer.resolveRelationships`,
outside this lane's write scope, and JUL-D19 refuted the first, too-wide pricing of it (28,530 -> 1,038
sound edges).

The per-file arm is the honest scope for a per-file analyzer. The declaration
(`validation/m14/instruments/julia/incoming-declaration.json`) carries the caveats, including
`part_of`'s 826 unresolved-by-construction rows and `decorates`' `Base`-binding wall, so a reader
cannot mistake either for a resolution success.

## The six name-shape defects the direct oracle exposed (JUL-D22)

The 2026-10-28 morning run of the whole-population direct oracle read 229 unexplained and 124
missing rows over 148,569 truth edges. A name-keyed comparator cannot tell a fabrication from a
blind spot, so each class was READ before it was fixed, and three were the analyzer's and three the
truth side's. Both directions are recorded in `script/m14/spec/julia-completeness.json` (JUL-D22);
the short version:

| defect | side | what it published |
|---|---|---|
| one RECOVERED `@nospecialize` argument list (1,660 lines, 309 children) in `julia/Compiler/test/irpasses.jl` | analyzer | ~300 `decorates` rows for every declaration after it — `Foo30594`, `Bar29983`, `Base.:(+)` … |
| `(t::Type{Model} where X)(x) = …` — `unwrapWhere` walks THROUGH `typed_expression` | analyzer | `function t`, `contains M -> t`, `decorates t -> inline`, and an own-key retarget of every bare `T` |
| `(Base.$fJ)(x::Rational{BigInt}, …)` in `julia/base/gmp.jl` | analyzer | `contains MPQ -> Base` — a module published as a member of another |
| `@eval struct $(Symbol(:T58129, k)){T} end` (`julia/test/subtype.jl:2962`) | analyzer | `decorates T -> eval` — the TYPE PARAMETER read as the head's name |
| `Dims{N} = NTuple{N,Int}` (43 corpus sites) | analyzer | nothing at all — a parametric alias declared no symbol and no member |
| `const Name{params} = …` (8 aliases in `julia/test/subtype.jl`'s `module I31703`) | truth | nothing — the analyzer was RIGHT and the oracle blind |
| `@doc @doc(foo) function bar end`; `function qux end`; `Base.:(==)` | truth | nothing — the scan stopped at the first consumed argument, and a bare `signature (identifier)` and a quoted operator were unnameable |

The analyzer-side rules are MEASURED bounds rather than heuristics: a decorator macro reads 1-3
arguments in this corpus (so >4 direct children is a recovery, not an argument list), only
`where`/`parenthesized` wrappers are unwrapped before testing for a typed pattern (423 call-overload
sites exist corpus-wide), and a splice anywhere in a callee makes the declared name unknowable. The
truth side carries the same span bound, scans every macro argument, refuses plain option assignments
(`@layer Trio trainable=(a,b)`, `@compiler_options compile=min`) as members, and unwraps quoted
operators to the spelling the analyzer keys.

**THE FIXTURE IS THE CONTRACT.** `validation/m14/fixtures/julia/callable-shapes.jl` pins five
positives (the parametric alias and its `contains` row, a bare long-form signature, a decorates row
through a nested macrocall, and two control rows) and SIX forbids — `m`, `t`, `T`, `fJ`, `Base`,
`GeneratedOne` and their edges — so a regression fails a gate rather than quietly moving a count.

**MEASURED AFTER, SAME POPULATION, SAME INSTRUMENTS.** The arm
(`julia-gate-whole-2026-10-28c.json`) reads **241,349** edges, and its one large move is `decorates`
2,693 → **2,394** (−299 fabricated rows from the single recovered span); the other deltas are small
and in both directions — `contains` 14,808 → 14,803, `calls` 121,935 → 121,938, `references`
52,132 → 52,122 — which is what a name-shape change looks like when it removes fabrications and adds
real declarations at the same time. **THE DEDUPLICATION IS ITS OWN MEASUREMENT**: eight parametric
aliases (`module I31703`'s constants) were briefly published TWICE — once by the `const` case and
once by the new alias branch that also sees the inner assignment — and a duplicated name disables the
own-key retarget. Removing the second symbol took the file back to one declaration per name and moved
the arm's `resolved` column **110,872 → 111,762 (+890)** with `ambiguous` 67,095 → 66,191: a name
published twice does not just add a row, it stops the resolver from qualifying every reference to it.
That is why the arm, not the oracle, is the instrument that caught it. The direct oracle (`julia-direct-oracle-whole-2026-10-28g.txt`) reads **168
unexplained and 116 missing of 148,215 truth edges**, and the instrument separates the disagreement
before it counts it: **109 of those 284 rows are the SAME edges keyed differently** — 59 unexplained
and 50 missing under `same-leaf-under-another-qualifier`, dominated by the `references` own-key
retarget publishing `SizedArrays.SizedMatrix` where the oracle derives the leaf `SizedMatrix` (47
pairs). That is a naming convention, not a wrong edge, and this file quotes it rather than netting it
away. The genuine different-leaf residual is **109 unexplained and 66 missing**, and it is NOT one
class: the artifact lists every row, and the shapes present are rows inside `ERROR` regions the
grammar recovers (`julia/base/Enums.jl` is one ERROR node end to end), declarations a
non-transparent macro hides from the analyzer (`@test_nowarn @eval old_foo() = …`), an OWNER whose
name is a splice (`contains $(Symbol(name)) -> var"@K_str"` — a fabricated owner, and the next
repair), and member spellings the truth side does not model (`_UNDEF -> UNDEF`, `f47209 -> f47209()`).
Those are counted and left open rather than papered over — a residual with a cause is a wall, and
this file's own bar is to state it, not to zero it by changing the key.

## INCOMING: can the graph walk TO the other end?

`src/lsp/impact.ts` walks the graph backwards by scanning outgoing edges and matching **targets**,
because the schema stores no inbound edge. So the quality of a reverse walk is exactly the quality of
the table below, and two things follow that are this lane's problem rather than the traversal code's.

Each edge's endpoints are classified into seven buckets. The split between the last four is the whole
deliverable: an endpoint that resolves to nothing is otherwise indistinguishable from a declaration
that was never indexed, and those are opposite findings.

| type | edges | in-file unique | multi-symbol, disambiguated | multi-symbol, residual | C `ccall` | external by import | declared in another corpus file | local binding, not a symbol | resolves to nothing | synthetic scope |
|---|---|---|---|---|---|---|---|---|---|---|
| `calls` | 121,911 | 24,965 | 615 | 330 | 1,592 | 5,925 | 76,894 | 911 | 10,679 | 0 |
| `uses` | 37,091 | 9,417 | 428 | 2,277 | 0 | 0 | 18,894 | 2,234 | 3,824 | 17 |
| `contains` | 14,800 | 15 | 0 | 0 | 0 | 578 | 40 | 0 | 14,167 | 0 |
| `references` | 52,098 | 3,935 | 4,799 | 337 | 0 | 1,979 | 27,829 | 3,380 | 9,839 | 0 |
| `imports` | 3,384 | 16 | 0 | 3 | 0 | 351 | 1,810 | 0 | 1,204 | 0 |
| `exports` | 2,797 | 950 | 0 | 184 | 0 | 0 | 1,363 | 6 | 294 | 0 |
| `extends` | 2,522 | 618 | 74 | 9 | 0 | 86 | 1,248 | 121 | 366 | 0 |
| `overrides` | 3 | 2 | 0 | 1 | 0 | 0 | 0 | 0 | 0 | 0 |
| `instantiates` | 3,459 | 1,451 | 1,947 | 61 | 0 | 0 | 0 | 0 | 0 | 0 |

Bucket meanings, each of which is a claim with a stated basis:

- **in-file unique** — the name binds to exactly one symbol in this file.
- **multi-symbol, disambiguated / residual** — the name binds to more than one, and the edge's *own
  metadata* picks out exactly one / does not.
- **C `ccall`** — a C symbol, asserted by the file: the edge carries `isForeignCall` + `foreignSymbol`.
- **external by import** — the target is a qualified path whose root segment is named by an `import`
  or `using` in **this** file, read off the tree. `Base.println` in a file that says `using Base` is a
  dependency on another module, not a declaration this index lost. An *unqualified* name is
  deliberately not given this bucket: `using Base` would make every bare call in the file a Base call,
  and reading it that way relabels whole files and hides the ones that are not.
- **declared in another corpus file** — resolvable in principle by a project-wide index. For `calls`
  this is 79,462 of 122,150: 941 of the 1,985 files are the Julia standard library, whose callees are
  declared elsewhere by design, and the ecosystem packages are mutually independent so their callees
  are declared in packages that are not in this corpus at all.
- **local binding, not a symbol** — a parameter, loop variable, `let` binding or catch variable. Bound
  in the file and deliberately unpublished, because `SymbolKind` has no `Parameter` member and the
  repo's standing negative contract says parameters are not symbols (csharp M12.07
  `ParamsAreNotSymbols`). **Unresolvable by design, not a lost declaration.** 21,693 such bindings
  across the corpus.
- **resolves to nothing** — external package, `Base` builtin, dynamic dispatch, or a lost
  declaration. This census does not start a Julia runtime, so those four are NOT separable here, and
  the bucket says so rather than guessing a split.
- **synthetic scope** — `global` and `root`, this repo's documented synthetic scope names, counted per
  type in the table below rather than excluded from the denominator.

**25,792 `calls`, 7,746 `uses`, 4,066 `global` + 3,230 `root` `references` and 739 `instantiates`
edges are sourced from `global`/`root`** — and `imports` carries 1,635 more from `root` and `exports`
797, which this sentence previously omitted while claiming to enumerate the synthetic sources. Those
are dangling sources by construction and are counted as such: a resolution rate that excluded them
would not be the number a consumer sees.

**Two of those seven figures were stale, in this sentence, for the THIRD time, and this is the one
place the doc predicted it.** The parenthetical used to end here — "These six figures are the
census's own `production.syntheticSources` block, so they move with the corpus … was never
re-measured, because `doc-tables-check.ts` reads table cells and this is prose" — and it named the
blind spot accurately while sitting in it. `references` from `root` read **2,667** where the corpus
gives **3,231**, and `imports` from `root` read **1,365** where it gives **1,653**. The other five
were correct. Both wrong figures are the two that `932a20d27` (which began emitting `imports`) and
`f2e84906f` (which fixed a 17-module `using` publishing one module) would move, and the census had
been printing the corrected pair on every run.

A prediction of a defect is not a fix for it, so all seven are now CHECKED CELLS: `doc-tables-check.ts`
reads `production.syntheticSources` out of the census and requires every figure in this sentence to
equal it, including the two the sentence must state in the order the census keys them. This is the
third distinct shape the same root cause has taken in this file — a figure that moves, sits in prose,
and is read by nobody — and the second and third were both predicted in the first one's own
correction note without being closed.

### The ambiguity, and the fact that the edge already carries the answer

`script/m14/incoming-check.ts` measures the same property from the other direction, on an explicit file
set, and its output names the ambiguous targets individually. **The set is the three files that carry
this lane's only `overrides` edges plus the two parse-heaviest files that declare a type, and it is
named here because the previous version of this block did not name it** — it quoted 342 symbols, 766
`calls` and 6 ambiguous targets, and no command reproduces those, so the table was not a measurement
any reader could check. The file set is the one below and it is fixed:

```
R=<corpus-root>
npx tsx script/m14/incoming-check.ts julia \
  $R/julia/Compiler/test/contextual.jl \
  $R/julia/test/meta.jl \
  $R/julia/test/reflection.jl \
  $R/julia/base/toml/parser.jl \
  $R/julia/stdlib/Dates/src/types.jl
```

```
incoming check — julia, 5 file(s), 390 symbols
degraded parses: 0   parse failures: 0

type            fired  edges    distinct  ambiguous  unresolved
--------------------------------------------------------------------------
calls           yes    807      139       11         502
uses            yes    331      78        16         138
contains        yes    161      158       0          3
imports         yes    50       1         0          27
references      yes    402      21        7          301
exports         yes    31       22        2          5
extends         yes    20       7         0          5
implements      NO     0        0         0          0
overrides       yes    3        3         3          0
instantiates    yes    51       12        17         0
--------------------------------------------------------------------------
distinct declarations named by at least one edge : 382
declarations nothing names (orphans)             : 121 of 390
target names resolving to >1 published symbol      : 12
  x -> variable, property          m -> macro, variable
exported -> variable, function     y -> variable, property
  Date -> class, function          Time -> class, function
Comments -> class, function        CommentBlock -> class, function
  … and 4 more
```

**The block quotes the six columns this table claims; the instrument now prints two more.**
`incoming-check.ts` gained `external` (an unpublished target carrying a declared-external marker —
a STATEMENT, not a resolution, and not counted against `unresolved`) and `unres(raw)`, the same column
with the marker ignored, so the exemption can never hide its own size. For `calls` that is **31**
external of **531** raw, which is why its `unresolved` reads **502** here where the raw count is 531;
for `imports` that is **22** external of **49** raw, which is why its `unresolved` reads **27** here
where the pre-marker block read 49. The two extra columns are not quoted because nothing in this file
reasons from them yet, and a cell nobody checks is the defect this whole section exists to close —
the gate reads the six quoted columns, so the quoted `calls` unresolved cell is the checked one
(531 was stale; the live instrument prints 502).

**This block was ALSO a stale snapshot, and on the one file set where that excuse does not apply.**
It read `imports 48 … 47` and `references 390 … 298` until one pass corrected it to `imports 50 … 49`
and `references 391 … 299`; the same five files, whose mtimes are all 2026-09-30 and unchanged since
before this lane began, were re-run again on 2026-10-28 after this lane's scope, qualification and
`<:` changes and now give `imports 50 … 27` and `references 402 … 301`, with 390 symbols rather than
375, 382 named rather than 240, 121 orphans rather than 92 and 12 ambiguous names rather than 8. Every
move is this lane's own work, not the corpus: `932a20d27` began emitting `imports`/`exports`,
`f2e84906f` fixed a 17-module `using` that published one module, and the 2026-10-28 session changed
what a declaration's scope and a qualified constructor mean. Three consecutive re-runs return the
figures above identically.

**A pinned file set is the case where "a quoted block is a snapshot" has no force.** Every other
snapshot in this file is defended by sampling, rotation or a moving population. This one names five
specific paths, so a number that moved on it is a code change nobody re-quoted — and the doc asserts
that exact lesson a few lines above this one while carrying the counter-example. It is now checked:
`doc-tables-check.ts` §8 re-runs `script/m14/incoming-check.ts` on the file set **parsed out of the
command above**, so the doc and the check cannot name different files, and compares all 61 cells.
Negative control, 8 injected drifts, 8 caught: `imports` edges, `imports` unresolved, `extends`
edges, `instantiates` ambiguous, the symbol count, distinct declarations, orphan count and the
ambiguous-name count.

**That block was once transcribed with only seven of the eight names — `DateTime` was dropped — while
the count beside it read 8 and the paragraph below argued from all eight.** The instrument now caps its
list at eight rows and says `… and 4 more`, and the block quotes that cap rather than a hand-trimmed
list, because a quoted block that silently drops a line is worse than a wrong number — the prose built
on it then reasons about evidence the reader cannot see. The full list is in the instrument's `--json`
output, and `doc-tables-check.ts` compares the COUNT (12) against `ambiguousTargetNames.length`, so the
cap cannot hide a name that stops existing.

**Four of the eight names the instrument prints are the `class`/`function` pair and four are NOT, so the
structural property is two properties rather than one.** The four (`Date`, `Time`, `Comments`,
`CommentBlock`) are the case stated below: in julia `struct X … end` and `X() = …` are one binding, so
the analyzer publishes two symbols under one name. The other four are a **different** shape, and
`exported` is the sharpest of them — the earlier version of this block asserted it was the
class/function case while listing it in its own output. It is `global exported::Int = 1` at
`julia/test/reflection.jl:297` published as a `variable`, and `exported() = 1` at
`julia/test/reflection.jl:1465` published as a `function`. **One name, two declaration forms, both
legitimate, and no metadata on the edge distinguishes them** because neither form asserts a kind. A
consumer matching this target by name will attach both the `contains` and the `exports` edge to whichever
it picked first. Corpus-wide this name accounts for 2 `contains` edges and 2 `exports` edges; the census
lists it under both types (`incoming.ambiguousTargets.contains.exported` and
`.exports.exported`), which is how the shape was found.

`uses`, `instantiates` and `calls` carry most of the ambiguity here (16, 17 and 11), and `references`
fell from 63 to 7 when the own-key rule landed (`references`' targets are qualified far more often than
the other types', and a file that declares its own key exactly once is no longer ambiguous).

**Its `unresolved` column is NOT comparable to the corpus-wide buckets below, and the difference is the
instrument, not a disagreement.** `incoming-check.ts` resolves only against the files it was handed —
5 files — so a call into `Base` is unresolvable there by construction. The census resolves against all
1,985 at once and therefore has a `corpus-only` bucket (79,462 of 122,150 `calls`) this instrument has
no way to produce. Target-end resolution, 5-file draw against corpus-wide:

| type | 5 files (2026-10-28) | 1,985 files (SUPERSEDED) | ratio, for the record only |
|---|---|---|---|
| `imports` | 46.0% | 51.9% | 0.9× |
| `references` | 25.1% | 81.6% | 0.3× |
| `calls` | 30.2% | 82.2% | 0.4× |
| `uses` | 51.4% | 84.7% | 0.6× |
| `exports` | 83.9% | 87.8% | 1.0× |
| `contains` | 98.8% | 100% | 1.0× |
| `instantiates` / `overrides` | 100% | 100% | 1.0× |
| `extends` | 75.0% | 81.0% | 0.9× |

**The `1,985 files` column is NOT reproducible from any instrument currently in this repo, and it is
printed here as a SUPERSEDED figure rather than quietly refreshed.** Its definition was "the target
name appears somewhere in a union set of every symbol name in the whole corpus", measured on the
PRE-ORACLE corpus (`imports` 2,804 / `references` 49,586 / `exports` 2,859 edges). The census does not
produce that quantity — its buckets partition the edges rather than resolving them against a union —
and the arithmetic does not reproduce under any bucket combination tried here (for `references`,
81.6% against 53.0% `corpus-only` and 75.9% in-file-plus-corpus). So the column is left as the
historical measurement it is, **the `5 files` column is the reproducible half** (re-run
`incoming-check.ts` with the same five files; it was re-measured for the 2026-10-28 block above, so
the ratio column is now a comparison between a current number and a superseded one and is printed
only so the old arithmetic stays checkable), and the reproducible whole-corpus figures are the
INCOMING table below and the per-type resolution figures in the six questions. A figure whose
instrument cannot be named cannot be defended, so this one is flagged instead of re-derived on a
guess.

## "EXTERNAL" vs "NEVER INDEXED" — the split the limitations list said was missing

**The Known-limitations list carried this as unmet**: *"The 1,204 unresolvable are not separated into
'external package' / 'builtin' / 'dynamic dispatch' / 'a declaration we failed to publish', which are
four findings and one count."* It is now measured, by
`validation/m14/fixtures/julia/unresolved-split.ts` (lane-owned, read-only, writes only `--json`).

The split turns on one fact the census does not collect: **does any admitted file MENTION the name
anywhere?** Collecting that from `identifier` nodes on the production grammar's own trees — never from
source text, so a comment or a string literal cannot put a name in the set — splits the population in
two, and only one arm needs adjudication:

| arm | meaning | verdict |
|---|---|---|
| **`not-in-corpus`** | no admitted file mentions the name in ANY identifier position | **provably not a dropped declaration.** Whatever it is — a `Base` builtin, a package outside the corpus, a macro-generated binding — it is not a declaration this lane threw away |
| **`mentioned-unpublished`** | the corpus uses the word and no symbol is published under it | **OPEN.** A declaration form this analyzer does not read, and a mere READ of something declared elsewhere, are both still live |

Corpus-wide over the full admitted population of 1,985 files, degraded 0, zero-symbol files 365,
49,149 distinct identifiers mentioned, 25,255 distinct names published:

```
CORPUS-WIDE, distinct names over all types
  unresolvable names: 10,410
  not-in-corpus (PROVABLY not a dropped declaration): 6,418  (61.7%)
  mentioned-unpublished (OPEN): 3,992  (38.3%)
  …and of those, mentioned ONLY in files that publish zero symbols: 60
```

Per type, with the sharpest arm named:

| type | edges | distinct names | `not-in-corpus` | `mentioned-unpublished` | of which only-in-zero-symbol-files |
|---|---|---|---|---|---|
| `calls` | 16,914 | 6,132 | 4,210 | 1,922 | 28 |
| `references` | 12,318 | 3,444 | 2,873 | 571 | 16 |
| `uses` | 4,909 | 1,826 | **14** | **1,812** | 16 |
| `imports` | 1,532 | 654 | 478 | 176 | 13 |
| `extends` | 580 | 105 | 45 | 60 | 0 |
| `exports` | 339 | 284 | 1 | 283 | 0 |
| `contains` | 1 | 1 | 0 | 1 | 0 |
| `implements` / `overrides` / `instantiates` | 0 | 0 | — | — | — |

**`uses` reads 14 against 1,812 and that is the informative row.** A `uses` target is a bare name in
source, so it is almost always a word the corpus also writes somewhere — and the open arm's top entries
say what those words are: `throw` (1,405 edges), `Type` (1,388), `AbstractString` (919), `isa` (881),
`AbstractVector` (573), `Vararg` (374), `NTuple` (337), `getfield` (314), `Function` (271), `Any` (251).
**Those are `Base` builtins.** They are mentioned in the corpus and declared in none of it, which is
exactly the "builtin" category the limitations bullet said was undistinguished — so the largest named
component of the open arm is now identified, and it is not a publication defect. The largest
`not-in-corpus` names are the qualified and library forms a `not-in-corpus` proof is designed to
catch: `Core.svec` (89 edges), `Base.julia_cmd` (88), `Core.eval` (84), `Meta.isexpr` (82),
`Base.inferencebarrier` (77), `GC.gc` (76), `Base.OneTo` (69), `..Pkg` (68), `Threads.Atomic` (55).

**The 60-name sharpest arm is where a defect would actually live**, and it is nameable per file:
`ScientificTypes` (10 edges, mentioned only in two `Pkg.jl` sandbox `test/runtests.jl`),
`Changelog` (8, `Aqua.jl/docs/changelog.jl` + `docs/make.jl`), `readdlm` (5), `TestItemRunner` (4),
`CommonMark` (2), `DocumenterTools` (2), `Plots` (2), `MLDatasets` (2), `JLD2` (2), `Arrow` (2).
Read honestly, most of these are a `docs/make.jl` or a sandbox `runtests.jl` naming a package it
`using`s — a file that publishes nothing because it is a build script. **So the sharpest arm is
narrower than it looks and this lane does not claim 60 defects; it claims 60 names whose only possible
declaration site is a file that publishes nothing, which is the set a reader should open first.**

**THE POPULATION IS WIDER THAN THE CENSUS'S `unresolvable`, and the two must never be quoted as one
number.** This instrument counts a target unresolved when it binds neither to a symbol in its own file
nor to any published name in the corpus. The census applies two further tests first:
`external-by-import` (a qualified root this file imports) and `local-binding` (a parameter / loop /
`let` / `catch` binding — bound in the file and deliberately not published). Hence `calls` reads
**16,914 here against 10,034 in the census**, and the 6,880 between them are targets the census has
already answered by a different rule. A wider population is the right one for this question — the two
skipped buckets are already separated answers to it — but the counts are different measurements and
the table above prints this instrument's own.

**What this does not settle.** The `mentioned-unpublished` arm is not adjudicated name by name. Doing
so needs to decide, per name, whether some file DECLARES it, and this grammar is almost entirely
POSITIONAL — the declaration name is identified by child position rather than by a `name` field, so
"declared on some tree" is the analyzer's own logic and re-deriving it outside the analyzer would test
the analyzer against itself. That is why the split is reported at the level a mention-set can support:
one arm proven, one arm named and bounded, and the sharpest arm enumerated per file.

The three types at 1.0× are the ones whose edges are **in-file by construction** — `contains` names a
member of the enclosing declaration, `instantiates` and `overrides` name a sibling method — so a
5-file window loses nothing. Every type that reaches across files loses a great deal, and `imports`
loses the most because a `using Foo` names a module that lives in another file: 1 of 48 resolves here
against 1,465 of 2,804 corpus-wide, **24.7×**. `extends` reads 77.3% on this draw rather than 0% because
`toml/parser.jl` declares `Parser <: …` and `Dates/src/types.jl` declares `Date <: TimeType` in the same
window — which is the whole point: **whether a 5-file window can see inheritance at all is a property of
which five files you picked, not a property of the analyzer.** The previous version of this table
reported `extends` at 0 of 6 and read it as the sharpest illustration of the effect; the same
instrument on a different five files reports 17 of 22. **A single number for "resolution rate" is only
meaningful alongside the size of the window it was measured in AND the names of the files in it.**

**13,893 edges target a name the file publishes under more than one kind or more than once.** The
concrete case is structural in Julia rather than accidental: `struct Object … end` together with
`Object() = …` is **ONE binding** — the type name *is* the constructor — so the analyzer publishes
`class:Object` and `function:Object` side by side, and an edge whose target is that bare name names
two symbols.

**That figure was published wrong here, twice, and both errors are this lane's own.** An earlier
version of this line said **10,936**, which does not equal the sum of the table above it: adding that
table's own *disambiguated* and *residual* columns gives **11,098**. So the prose total was not a
measurement and not the sum of the measurements printed beside it — it was 162 below both, which is
the signature of a total carried forward across an edit to its own rows. The census prints the total
itself (`TOTAL ambiguous-target edges:`) and had been printing **11,101** all along at the time; the number in
this paragraph had been transcribed rather than read. The corrected figure is the instrument's, and
the table's columns now sum to it exactly:

| | disambiguated | residual | total |
|---|---|---|---|
| `calls` | 615 | 330 | 945 |
| `uses` | 428 | 2,277 | 2,705 |
| `contains` | 0 | 0 | 0 |
| `references` | 4,799 | 337 | 5,136 |
| `imports` | 0 | 3 | 3 |
| `exports` | 0 | 184 | 184 |
| `extends` | 74 | 9 | 83 |
| `overrides` | 0 | 1 | 1 |
| `instantiates` | 1,947 | 61 | 2,008 |
| **sum** | **7,863** | **3,202** | **11,065** |

**The edge's own metadata picks the candidate in the share of multi-symbol cases the census prints,
and the share is not 100% for any type that has more than one candidate of the asserted kind
(`calls` 615/945 = 65.1%, `uses` 428/2,705 = 15.8%, `references` 4,799/5,136 = 93.4%, `extends`
83/92 = 90.2%, `instantiates` 1,948/2,009 = 97.0%)**, because each of those edges asserts the kind
its target must have and several candidates can share it. The remaining 3,198 targets are where they
do — and where a consumer matching targets by bare name must be told rather than shown. This
paragraph previously read `504/504` and called it 100%, which was the disambiguated column compared
against itself; the denominator is the multi-symbol column, and the census prints the rate per type:

| metadata | means the target is | type |
|---|---|---|
| `isMacroCall` | a `macro`, else a `function` | `calls` |
| `isFieldRead` | a `property` | `uses` |
| `isTypeReference` | a `class` | `references` |
| `isSubtype` | a `class` or an `interface` (an `abstract type` is published as `interface`) | `extends` |
| `isTypeConstruction` | a `class` | `instantiates` |

So for those five types the ambiguity is **not a defect** — the information needed to resolve it is on
the edge, and a consumer that matches targets by bare name is discarding it.

The residual is where a consumer must be told rather than shown:

- **`contains`, 0 residual, and it is a fix rather than a quiet corpus.** *Disambiguated by its
  SOURCE*, not by its target: `Owner -contains-> field` names one member, and the gate's `containsLike`
  rule resolves it on the source. The earlier reading counted 3,681 residual because a bare field NAME
  colliding across structs (`id`, `x`, `val`, 285/121/42 edges) was scored against the target alone;
  the census now classifies `contains` by the rule the gate uses, so the zero is the same measurement
  the completion verdict reports and not a bucket that emptied itself.
- **`uses`, 2,261 residual.** Same shape the `contains` rows used to have: several structs declare a
  field named `x`, all of kind `property`, so `isFieldRead` narrows the kind and not the declaration.
- **`overrides`, 1 edge.** `julia/test/reflection.jl` declares **four** methods named `foo`, all of
  kind `function`, so the kind narrows nothing. It is disambiguated by `metadata.signature` and
  `metadata.replacesLine` instead.
- **`calls`, 341 residual** and **`references`, 338**: names with several same-kind candidates.

Two defects this section found in the instrument rather than in the graph, both recorded because a
gate that reports a clean bill of health for the wrong reason is worse than one that reports nothing:

- **The disambiguation filter counted distinct KINDS, not candidate SYMBOLS.** Five same-kind `property`
  candidates read as one kind and were scored disambiguated. Counting the array fixed it, and it moved
  `references` from 3,689 apparent disambiguations to a number that survives scrutiny.
- **The ambiguity table reused its numerator as its denominator**, so `contains` — which has no implied
  kind, so nothing is ever picked out — reported **0** multi-symbol edges while the table above it
  reported 2,687. A type with *no* disambiguator scored better than a type with a partial one. The
  denominator is now counted at the multi-symbol test itself.

### The differential, and the limitation it cannot cover

`npx tsx script/m14/differential.ts --lang julia --sample 200 --no-batch` (sample rotates per run,
so per-rotation counts move; the unexplained rate and the no-truth line are the stable figures):

```
[cold-pool] julia:julia: 0/200 fresh (rot 30, corpus 941)
[julia] julia: COMPARED WITH NO TRUTH: overrides (1 comparable, 0 truth)
[julia] julia: files=200 tree-truth=19052 covered=18839 (98.9%) MISSING=213
        analyzer-edges=20221 unexplained=1755 (8.7%) heuristic=0
        unexplained-by-label: calls=1075, contains=412, instantiates=100, extends=91,
                               references=53, uses=23, overrides=1
```

The `COMPARED WITH NO TRUTH: overrides` line is the harness naming the open DERIVATION finding itself,
and it is the line the three-line shared-file edit below removes.

Five lane-owned tree-truth oracles in `script/m14/oracles/` — `julia-contains`, `julia-type-edges`,
`julia-calls`, `julia-refs` — cover every label F5 compares for this language, each written from
Julia's own rule and **sharing no rule table, key set or resolver with the analyzer**, which is the
only property that makes a MATCH mean something.

**Declared limitation, and it is not a formality.** An oracle is a second walker over the **same
grammar**. It can disagree with the analyzer when either is wrong; it is **blind** when a construct is
absent from both, which is precisely how the `overrides` omission survived a differential that was
green throughout. Nothing in the differential can see a missing relationship type. Only measuring the
language can, and that is what the census's instrument B is.

## DERIVATION findings: 0 open in the lane, 3 open in the F5 harness

**This count was 3 in the lane and 0 is now true.** `imports` and `exports` have oracles as of
2026-10-04 (`script/m14/oracles/julia-imports.ts`, `julia-exports.ts`), and writing them found a
38%-missing-edge defect and four fabricated edges — see
[§ the two orphaned edges](#the-two-orphaned-edges-and-the-instrument-that-found-them). **What remains
is entirely supervisor-owned wiring: three types are still compared against nothing by
`script/m14/differential.ts`, because no lane is allowed to edit it.** The three below are the record of
why that costs anything, kept because a count with no history behind it is a number nobody can check.

Three types this lane emits were compared against **no independent oracle**, so they were stored and
audited against nothing. Counting them honestly matters more here than usual: for two of the three the
absence of an oracle is the direct reason a wrong verdict survived, because `script/m14/differential.ts`'s
F5 label allowlist admits `imports` and `exports` by default for every language — so the harness
compared **zero** julia `imports` rows against zero truth rows and printed *"COMPARED WITH NO TRUTH —
the published coverage for those labels is not coverage."* A type that is emitted and never compared
is exactly what a RULED verdict hides.

**Measured, not read off the allowlist.** `BB_LABEL_DUMP=julia` makes the harness print truth rows
against comparable rows per label, which is the instrument that settles "is this label compared?"
without reading a 24,000-line file's control flow:

```
$ BB_LABEL_DUMP=julia bun run script/m14/differential.ts --repo julia --sample 40
[label-dump] julia: truth-vs-comparable per label
[label-dump]   calls          truth=  1832  comparable=  2044
[label-dump]   contains       truth=   647  comparable=   448
[label-dump]   extends        truth=    40  comparable=    26
[label-dump]   instantiates   truth=    41  comparable=    63
[label-dump]   references     truth=   582  comparable=   608
[label-dump]   uses           truth=   896  comparable=   905
```

**The per-label COUNTS in that block are a snapshot of a ROTATING sample and they move — an earlier
run of the same command on the same commit printed `calls truth=1875 comparable=2094`, `contains
647/450`, `extends 41/27`, `instantiates 42/64`, `references 592/612`, `uses 907/916`.** F5 draws its
sample per run, so every figure in the block is expected to drift downward or upward with the draw and
**none of them is the claim.** The claims are structural and both reproduce exactly on 2026-10-04:
**six labels are compared**, the same six names every time; and **three of the nine emitted types are
absent from both columns entirely** — `imports`, `exports` and `overrides` appear in neither. This
file's rule is that a quoted snapshot is defended by sampling, rotation or a moving population, and
this block was carrying rotating numbers without saying so — the same "a right measurement in the
wrong slot" defect the doc keeps finding one level down. The stable figures are named here
explicitly: the SET of compared labels, the SET of absent types, and the absence of a
`COMPARED WITH NO TRUTH` line.

The harness prints **no `COMPARED WITH NO TRUTH` line**, which is the correct behaviour and worth
distinguishing from coverage: every label it *does* compare has truth behind it, and the three it
cannot compare are not counted as covered at all rather than being counted against zero. That is the
difference between an honest gap and the failure mode the gate header records, and it is why this
section can state a count.

| type | edges | in F5's compared set | independent oracle | what stands behind it instead |
|---|---|---|---|---|
| `overrides` | 3 | **no** | **yes** — `script/m14/oracles/julia-overrides.ts`, 3/3 agreement | paid down below; truth exists but is not pushed into F5 |
| `imports` | 3,386 | **no** | **yes** — `script/m14/oracles/julia-imports.ts`, 3,374/3,382 = 99.8% | paid down 2026-10-04; **it found 167 missing edges on a 200-file draw** |
| `exports` | 2,795 | **no** | **yes** — `script/m14/oracles/julia-exports.ts`, 2,793/2,797 = 99.9% | paid down 2026-10-04; **it found 4 fabricated edges** |

**The label dump below was run on 2026-10-03 and is the reason those two oracles did not exist.** It is
kept unedited because the shape of the absence is the finding: the harness admits `imports` and
`exports` by default for every language, so it compared **zero** julia rows against zero truth rows and
printed *"COMPARED WITH NO TRUTH — the published coverage for those labels is not coverage."* Every
figure below is the same run, and the two labels that would have exposed the omission are not in it.

Neither of the two is close to paid down the way `overrides` was, and the limit should be stated
rather than papered over: an oracle for either would have to derive "this file imports that module"
and "this module exports that binding" from the tree **independently** of `importTargets` and
`exportableName`. Those are the two functions under test, so reusing them would make the oracle agree
with the analyzer by construction — the "two implementations that both say nothing agree exactly"
failure the gate header records as BD8b. A real oracle means a second derivation of julia's module
grammar, which is a shared-file effort (`script/m14/oracles/` plus the `differential.ts` wiring) and is
therefore §8.

**What I did instead of an oracle, and its exact limit.** The construct-vs-edge reconciliation in
`validation/m14/fixtures/julia/census.ts` compares files containing the construct against files whose
edge fired. It is tree-side and analyzer-independent, and it is what caught `selected_import`. What it
cannot do is check that an emitted edge is the *right* edge — it would not notice a module name off by
one segment, or an `exports` row pointing at an imported name instead of an exported one. Those remain
unaudited.

`overrides` was the lane's first DERIVATION finding — emitted, stored, compared against nothing.

**Paid down.** `script/m14/oracles/julia-overrides.ts` is an independent derivation from Julia's
method-table rule, sharing no rule set, key set, guard list or resolver with the analyzer, and
`validation/m14/fixtures/julia/overrides-differential.ts` drives both sides over the whole corpus:

```
SIDES      analyzer `overrides` edges via parseFile: 3 in 3 file(s)
           oracle   `overrides` edges independently derived: 3 in 3 file(s)
AGREEMENT  COVERED 3   MISSING 0   UNEXPLAINED 0   covered 100.0%   unexplained 0%
```

It found one real disagreement, on `julia/test/core.jl:8196-8209`, and the oracle was wrong — see
*Why a TYPE owns a method table* above. That is the oracle doing its job: an independent derivation
that never disagrees is not measuring anything.

**Still open, and it is a shared-file edit.** The F5 harness does not compare `overrides`, so at the
F5 level the DERIVATION finding persists until three lines land in `script/m14/differential.ts`:

1. after line 44, `import { deriveJuliaOverridesTruth } from "./oracles/julia-overrides"`
2. in the `if (lang === "julia")` truth block after line 22863, the two lines
   `for (const e of deriveJuliaOverridesTruth(root)) { (truth as any[]).push(e) }`
3. in the F5 label allowlist beside lines 23212–23223,
   `...(lang === "julia" ? ["overrides"] : []),`

`script/m14/differential.ts` is supervisor-owned (§8), so this is reported, not applied. Until it is,
the honest statement is: the oracle exists, agrees 3 of 3 when run, and **is not part of any gate**.

---

## The L2 substitute, and three dead branches it found

`script/m14/audit-analyzer-grammar.ts` is the L2 gate. **julia is not in its language list** — a full
run prints 48 rows and no `julia` line — so the shared gate cannot make any statement about this lane.
That script is shared machinery and is reported rather than edited. The census's instrument A' is the
lane-owned substitute: it extracts the analyzer's node-type **claims** and checks each against the node
types the production grammar actually produced over the 1,985 corpus files.

**47 node-type claims, 0 unknown, 0 scanner warnings.** The extraction is narrowed to the three positions where a literal
IS a node type — a `.type` comparison, a `firstNamedChildOfType` type argument, or a member of a
node-type `Set` — because an earlier version extracted every snake_case literal and accused 32 names of
which 30 were relationship-type names, evidence-class names and `IMPLICIT_OR_CONSTANT` members.

The count was **45** until the `imports`/`exports` work added `selected_import` to the analyzer
(`932a20d27`), and this paragraph was the stale one: a count measured once and reprinted. It is written
here as the number the census prints on every run for that reason. **It then read 46 for four commits
while the census printed 47** — the same figure, in the same place, one syntactic level down from the
cells `doc-tables-check.ts` does check, so nothing noticed. **Corrected against
`/tmp/census-fresh.json` re-derived 2026-10-05: `claimCount: 47`, `notProduced: 0`,
`scannerWarnings: 0`, `sharedGateHasJulia: false`.** The fourth value is the one that matters for §8
row 15: the census already carries the flag saying the shared L2 gate has no julia entry, so the
absence is measured rather than inferred.

It immediately named **three dead branches**:

| dead branch | where | what it was |
|---|---|---|
| `import_list` | `importTargets`, twice | a node the grammar never produces — and the mapping beside it was a ternary whose **both arms were `x.text.trim()`**, so a conditional that could not choose |
| `list_litteral` | `exportableName` | misspelled, and unreachable: `tuple_expression` and `parenthesized_expression` are both present and cover the shapes |
| `case_statement` | `complexity`'s decision set | julia has no `case`; it spells multi-way branching `if`/`elseif`, and all three spellings were already in the set |

The substitute is **stricter** than the shared gate in one respect (it matches node types the
production grammar **produced** over 1,985 real files, so a declared-but-never-produced name is caught)
and **weaker** in two (it does not check field names, and it does not detect a dead branch — which is
why the `&&`-branch reachability measurement is reported separately rather than assumed).

### The scanner that reads the analyzer's own TypeScript, and a zero that read as a pass

The extraction reads string literals out of `src/ast/real-julia-analyzer.ts`, which needs a lexical
scanner: `validation/m14/fixtures/julia/text-util.ts`. It reports the same **46 claims / 0 unknown**
as the three regexes it replaced, which is the check that it is equivalent.

It also produced the most instructive failure in this file's history. A first version of the scanner
blanked **string literals** along with comments — and string literals are the payload, because a
node-type claim *is* a string literal. The census then reported *"node-type CLAIMS: 0, NOT produced:
0"*: an entirely fictional clean bill of health, from a gate that had stopped looking at
anything. **The regression that mattered was not that the count was wrong. It was that the count was
zero and zero reads as a pass.** A gate that returns zero on a non-empty input is a failed check.

## No regex in this lane

The brief forbids regex in the analyzer, in a census script and in an oracle, on the ground that regex
over source text matches comments and string literals, misses nested syntax, and breaks silently on
the next grammar version.

`script/m12/verify-regex-census.ts` reported **9 regex usages** in `real-julia-analyzer.ts` and the
committed census (`validation/m12/results/regex-census.json`) carries **no julia row at all** — the
analyzer was written after that census was established, so the whole file arrived as unrecorded debt.
A census row is a verifier-written results artifact (honesty contract §5.1), so it is not editable
here even to declare the debt honestly. **The only honest move was to delete the regexes.**

All 9 were node-text normalisation, and each replacement is a prefix or character test:

| count | was | is |
|---|---|---|
| 4 | `/^@/` on a `macro_identifier` | `stripSigil(text, "@")` |
| 2 | `/^:/` on a `quote_expression` | `stripSigil(text, ":")` |
| 1 | `/^:\(|\)$/g` on a quoted operator member | `unquoteOperatorMember(text)` |
| 2 | `/\s+/g` in the signature key | `collapseSpace(text)` |

The census had 10 more of its own, now in `text-util.ts`. `script/m14/oracles/julia-calls.ts`'s
`/^@/` was replaced the same way.

**Measured after the change (re-verified on current shared machinery):** the shared scanner finds
**0 julia regex usages** (was 9) and `script/m12/verify-regex-census.ts` prints
`unclassified: 0 · mislocated: 0 · regex census gate PASSED` with julia absent from its 5 entries;
`bun run script/m14/run-fixtures.ts --lang julia` → **13 pass, 0 fail**;
`bun run validation/m14/fixtures/julia/mutation-check.ts --all` → **33 killed, 0 survived, of 33**;
`npx tsc --noEmit` → no error in any julia file. (This paragraph said 4 fixtures and 21 mutants, and a
section 200 lines below still said 4 fixtures and 21 mutants after this one was corrected — the
figures had moved 21 → 25 → 28 → 29 → 32 → 33 mutants and 4 → 5 → 10 → 11 → 13 fixtures across the `imports`/`exports`,
`overrides` and `<:`-chain work, and the prose kept each earlier stale value until it was re-derived.
`doc-tables-check.ts` could not see this paragraph **or** that section, because the same prose-vs-table
gap has now cost a figure three separate times in this file. §`The fixture lane and its mutants`
records the fix: the fixture count, the four expectation totals and the mutant count are now CHECKED
CELLS, derived from the expectation JSON and the mutants module on disk, and the check needs no census
because nothing about them depends on the corpus.)

`text-util.ts`'s **declared limitation**: it is a lexical scanner, not a TypeScript parser. It handles
comments, strings, template literals with `${ … }` interpolation, and it does **not** disambiguate a
`/` that opens a regex literal from a `/` that is division. The input has no division expression, and
the number the scanner feeds is printed on every run so a change in its behaviour is visible rather
than inferred from a count that quietly moved.

## The fixture lane and its mutants

Thirteen fixtures, **100 expected symbols, 88 expected relationships, 55 forbidden relationships, 17
forbidden symbols**; `bun run script/m14/run-fixtures.ts --lang julia` → 13 pass, 0 fail.

The F1 grammar-audit wave added two assertions to `dispatch-and-hierarchy` and no symbol: one
expected `calls` row (`Area -> Area\0f` with `meta.localBinding`, the keyword-parameter binding) and
its forbid (a bare `Area -> f`), plus one `expectComplexity` pin (`scaled` = 3, base 1 + `if` + `&&`).
Those are the `+1` expected and `+1` forbidden relationship above; both assertions FAIL against the
pre-fix analyzer and pass after it (verified by running the suite against the HEAD analyzer).

`script/m60/julia-mutants.ts` holds **33 mutants**. It had **zero importers** when this lane started —
a repo-wide search for `JULIA_MUTANTS` returned only its own declaration — so every one of them was an
assertion nothing executed. Wiring them into `script/m14/mutate-analyzer.ts`'s `MUTANTS` array is a
shared-file edit, so it is reported. `validation/m14/fixtures/julia/mutation-check.ts` is the lane-owned
half and it runs them: **33 killed, 0 survived, of 33**.

Five mutants were added for `overrides`, one per guard, and **all five are killed by the fixture
suite**:

| mutant | what it reverts | killed by |
|---|---|---|
| `julia/drop-overrides-edges` | the whole type | `method-redefinition-overrides` |
| `julia/overrides-without-position-guard` | the unconditional-position test | `method-redefinition-overrides` |
| `julia/overrides-ignores-local-scope` | the local-binding test and the scope key | `method-redefinition-overrides` |
| `julia/overrides-drops-where-clause` | the `where` half of the signature key | `method-redefinition-overrides` |
| `julia/overrides-ignores-scope-line` | the owner's declaration line | `method-redefinition-overrides` |
| `julia/call-overload-names-its-argument` | the typed-pattern guard on a call-overload head (JUL-20) | `callable-shapes` |
| `julia/spliced-member-names-its-receiver` | the splice guard on a member callee (JUL-21) | `callable-shapes` |
| `julia/parametric-alias-invisible` | the parametric-alias declaration (JUL-22) | `callable-shapes` |

Three of the five went through a **SURVIVING** state first, and each was a defect in the *mutant*
rather than in the suite — the shape this repo has recorded twice:

- `julia/overrides-drops-where-clause` first stripped `metadata.signature`, which no assertion
  constrained, so it changed nothing observable. It now emits the pre-fix signature and the fixture
  pins the exact string.
- Its source scan built the key from the regex's *inner* capture group, producing `"x"` where the real
  `argument_list` text is `"(x)"`.
- `julia/overrides-ignores-scope-line` first matched `\(\)` — an empty argument list — while the fixture
  declares `same(x) = 1`; and its map was cleared between modules, which is the very behaviour it was
  written to model being absent.

---

## The grammar is almost entirely POSITIONAL

From the vendored ~~src/node-types.json~~: **7 of 151 named node types carry field names** —
`module_definition.name`, `field_expression.value`, `if_statement.condition`/`.alternative`,
`elseif_clause.condition`, `while_statement.condition`, and the two prefixed string/command literals.
Everything else, including `binary_expression`, `typed_expression`, `signature`, `call_expression` and
`type_head`, must be navigated by **child order**.

Four shape facts, each of which produced a plausible wrong answer on files that parse with zero ERROR
nodes:

| Fact | What went wrong without it |
|---|---|
| a qualified CALLEE is a nested `field_expression`, not a `scoped_identifier` | every qualified call vanished; a file of them produced an empty graph with no error |
| `binary_expression`'s `operator` is a **named** child at index 1 | `pos(node,1)` returned the operator instead of the right operand, and an anonymous-child scan found nothing — zero `extends` edges corpus-wide |
| a `where` clause wraps the callable in a `where_expression`; **bare `where T` puts the type variable there as a sibling `identifier`** | every `where`-form declaration was skipped, and the type variable was published as the function's name (`T`) |
| `f(x)::T = …` is a `typed_expression` on the left; `x::Int = 5` is too | the return-type form was invisible, or the function published under its return type (`Float64`) |

The recurring lesson, recorded in the analyzer: **scan for a name before unwrapping the wrapper around
it, and you get the wrapper.** This happened three times in one lane.

**And once more, in the census's own instrument, which is why it is here.** Collecting a declaration's
parameters from a `signature` found **13** local bindings in 1,543 call targets, which is not a
property of Julia. Two separate causes: a `signature`'s callable is reached through a
`where_expression`, and Julia's most common way to declare a function — `f(x) = expr` — is an
`assignment` with **no `signature` node at all**. The short form is the common form.

**A CORRECTION, and the reason it belongs here rather than in a commit log.** An earlier draft of this
table said `scoped_identifier` **does not exist** in this grammar, on the evidence of 0 occurrences in
400 corpus files. That was the wrong measurement: the node IS produced — **401 occurrences across 186
files** — it is simply never the callee of a call. Qualified ACCESS is a `field_expression`, which is
what the fix routes through, so the code was right and the claim was not. A node census answers "does
this type occur", and a narrower question had been asked and the answer reported as the broader one.
The classification in `script/m14/spec/julia-completeness.json` is derived mechanically from the
analyzer's own `case` labels intersected with the census, precisely so claims like this cannot be
hand-maintained into wrongness.

## Qualified names are kept WHOLE

Collapsing a qualified callee to its last segment was measured to **invent merges**. Over 400 files,
1,352 bare segments appear behind a qualified path and **72 are reachable by more than one distinct
path**:

- `parse` — `Meta.parse`, `Base.parse`, `TOML.parse`, `Dates.parse`
- `bitcast` — `Base.bitcast`, `Core.bitcast`, `Intrinsics.bitcast`
- `isreadable` — `Filesystem.isreadable`, `Base.isreadable`, `Sys.isreadable`

One node per bare name fuses unrelated functions, and a fused node makes every edge into and out of it
a statement about the wrong function. In Julia the qualified path **is** the identity of the binding.
Corollary: a `field_expression` member is not *also* published as a bare `uses` edge, which would
rebuild the same ambiguity by the back door.

## File scope: 71.9% of Julia files have no `module` block

Measured over 295 corpus files. Scripts, REPL transcripts, `include`d fragments and whole stdlib test
suites run at file scope, where `const C = f(x)` and bare `f(x)` are ordinary executable code. Because
the call edge required a non-empty scope, 46 module-less files emitted **zero** call edges while
holding 8,478 `call_expression`s.

Those edges are sourced from `global`, which is this repo's own rule rather than an invention:
`real-c-analyzer.ts:892` documents `getRelationshipSource()` as "the enclosing FUNCTION name … or
`global`". `contains` deliberately **keeps** its guard, because `global contains x` is a dangling
ownership claim about a container that does not exist.

## `ccall` names C symbols, not Julia bindings

Three spellings, and they disagreed until they were made to agree:

```julia
ccall(:jl_getpid, Cint, ())                      # C symbol in the first ARGUMENT
ccall((:malloc, :libc), Ptr{Cvoid}, (…))        # …as a tuple naming symbol AND library
Base.@ccall strlen(s::Ptr{UInt8})::Csize_t      # C function in a call_expression
```

`@ccall` puts the C function in an ordinary `call_expression`, so without knowing it is under an
`@ccall` the analyzer asserted a Julia call to a binding that does not exist in Julia's namespace.
Foreign calls keep their edge — the code really does call `strlen` — and carry `isForeignCall`,
`foreignSymbol`, `foreignLibrary`. **No C symbol becomes a Julia symbol**; that is a fixture forbid.
The C symbol gets its *own* edge because relationships dedup on `type|source->target`, so two `ccall`
calls in one scope are the same edge and the second would have taken `foreignLibrary: libc` with it.
The incoming census counts **1,184 `calls` edges** in this bucket, which is the size of that decision.

## A `Base`/`Core` extension declares its LEAF, not its qualified path

`Base.length(v::MyVec) = …` is written qualified, but the binding's **name in julia's scope is
`length`** — `using Base` puts the leaf in scope at every call site, which is why the call is written
bare. Publishing the **qualified path as the symbol's `name`** put `Base.length` in the project key
space and **no bare `length`**, so a bare call site in another file named nothing: `cnt("length") === 0`
and the incoming gate correctly reported `unresolved` for a binding the corpus declares seven times.

The symbol now carries **`name` = leaf** and **`qualifiedName` = path**, the same convention every
owned symbol in this file already follows. It is **additive** — the qualified spelling is still
published, so a reader asking for `Base.length` still finds it — and it is applied at **both** push
sites (the short-form assignment and `function … end`), because the corpus prefers the short form.

**Measured over `--repo=DataFrames.jl`, same population, edges INVARIANT (6,007 `calls` both sides):**

| measure | before | after | after + `--binding-collapse` |
| --- | --- | --- | --- |
| `calls` resolved | 1,061 (17.7%) | 1,820 (30.3%) | **2,782 (46.3%)** |
| `calls` ambiguous | 550 | 1,445 | **483** |
| `calls` unresolved | **4,359** | **2,709** | **2,709** |

The 1,675-row "declared but bare-unreachable" class measured **1,675 → 6** (99.6% eliminated) by
`validation/m14/fixtures/julia/qualified-leaf-split.ts`; the 6 residual rows are the operator
spelling `==` (`Base.:(==)` unwraps to `Base.==`, a different spelling from the `==(a, b)` call
form), named rather than chased into the operator namespace. The remaining **2,703 unresolved rows
are the documented external floor**: `Base`/stdlib bindings whose source is not in this corpus
(`throw` 189, `ArgumentError` 171, `assert` 99, `typeof` 89, `Symbol` 50, `collect` 47). Full census,
method and the fleet-level generalisation: `validation/m14/verification/JULIA-REVIEW-2026-12-02.md`.

**One ruling was reversed to make this correct, and the reversal is recorded.** `modules-and-scope.jl`
asserted "the qualified path is the identity of the binding, so the symbol is `Base.show`, not
`show`". That sentence is true about the *binding* and false about the *key*: the key is what a call
site must reach. The expectation is reversed in place; the comment is kept as the historical record.

## Multiple declaration forms, one name

`f(x) = expr` and `A.B(x) = expr` are **not** `function_definition` nodes — Julia's most common way of
writing a function has no node of its own. All of these declare one function:

```julia
function f end          f(x) = expr        f(x)::T = expr
f(x) where {T} = expr   function f(x) where T end
```

`Area(::Circle)` and `Area(::Square)` are **one** symbol. A definition is not an invocation:
`f(x) = …` does not call `f` (2,502 false self-calls across a 200-file sample before the fix).
Parameters are **not** symbols — the repo's standing negative contract (`SymbolKind` has no
`Parameter` member; csharp M12.07 `ParamsAreNotSymbols`) — but they are still `uses` reads, and the
incoming census counts **5,426** endpoints in that state.

## Grammar provenance

`tree-sitter-julia@0.23.1` from the npm tarball, which ships its own wasm, `grammar.json`,
`node-types.json` and ~~src/scanner.c~~, so the lane is pinnable from pristine published bytes.

**The prebuilt wasm does not parse real Julia.** Four constructs were patched into
`grammars/tree-sitter-julia` and the wasm rebuilt:

| patch | construct | error files |
|---|---|---|
| — | prebuilt baseline | 185 |
| P2 | `∞` literal | |
| P3 | `const global x = 1` as one node | |
| P4 | `abstract type` with a body | |
| P5 | operator function definitions | |
| | **after all four** | **177** |

Not patched, and stated rather than hidden: `+%` / `-%` (the lexer ties them with `+`/`-`), which
accounts for one regression in `Enums.jl`. `script/m60/julia-error-minimal.ts` clusters the 177
remaining files by the smallest failing span.

Grammar health over the corpus: **177 of 966 files carry ERROR nodes, 1,947 ERROR, 0 MISSING** (18.32%).
89 named types produced, 0 declared-but-never-produced, 0 produced-but-undeclared. The 17 non-Julia IR
test dumps are identified by **content** and excluded from that headline — they hold 10,308 ERROR nodes
and are stated, not dropped.

**The external scanner is proven by a functional probe, not by token names.** Its 16 declared
externals are internal and never appear as tree nodes, so a tree census structurally cannot observe
them. `functionalProbe` instead asks whether the constructs that exist only because there is a scanner
parse cleanly — string interpolation, nested quotes inside interpolation, command literals, block
comments, char literals, triple-quoted strings — and all six are clean.

## Measured corpus

`JuliaLang/julia@6391263` plus eleven ecosystem packages, shallow clones, clean trees, **1,985 tracked
`.jl` files, no sampling**.

| | |
|---|---|
| admitted files | **1,985** across 14 projects: `julia` 941, `Graphs.jl` 253, `Pkg.jl` 219, `StaticArrays.jl` 111, `Documenter.jl` 101, `Flux.jl` 100, `DataFrames.jl` 73, `LanguageServer.jl` 57, `Aqua.jl` 51, `Query.jl` 30, `json_jl` 25, `GLM.jl` 14, `DifferentialEquations.jl` 5, `nvim-treesitter` 5. **0 `.jl` files excluded over 512 KB**; the 1,176 non-`.jl` large files counted in the same shared root belong to other lanes |
| symbols / relationships | **38,155 / 238,065** in the ten ontology types (plus 1,674 `decorates` + 373 `part_of` rows in the extended pair, for 240,112 emitted in all) |
| files yielding ZERO symbols | **365 of 1,985 (18.4%)** — listed by name in the census output |
| construct-vs-edge reconciliation | `imports` **961 files with the construct / 961 with an edge / 0 silent**; `exports` 210 / 207 / **3 silent** (`Documenter.jl/src/expander_pipeline.jl`, `julia/stdlib/REPL/src/docview.jl`, `julia/test/precompile.jl`) — two of the three went silent when the 4 fabricated edges were deleted; **not investigated per file** |
| crashes | 0 · structural fallback: 0 files · `parseFile` threw: 0 · **grammar-unreadable: 0** |
| empty or unknown `SymbolKind` | **0** · empty symbol names: **0** |
| endpoints equal to the literal `unknown` | 11, all in `julia/JuliaLowering/src/validation.jl`, and **all 11 now resolve** — see [the section on them](#the-unknown-endpoints-resolved-by-a-shared-fix-i-do-not-own) |
| determinism | SHA-256 identical across a reused and a fresh analyzer instance |
| fixtures / mutants | 13 fixtures / **33 mutants, 33 killed, 0 survivors** |
| largest single file | 1,818 symbols / 3,890 relationships |

By kind: function 21,638 · property 7,314 · constant 3,161 · class 3,128 · module 1,139 · macro 555 ·
variable 858 · interface 362. (Every kind grew with the corpus; `module` grew most in proportion,
1,146 against 941 files, because ecosystem packages are module-per-package where `JuliaLang/julia`
is not.)
By relation: **calls 121,911** · references 52,098 · uses 37,091 · contains 14,800 · imports 3,384 ·
exports 2,797 · instantiates 3,459 · extends 2,522 · overrides 3. **The independent arbiter agrees with
all nine to the edge**, and `overrides` is unchanged at 3 because none of the eleven new packages
declares an unconditional same-scope same-signature redefinition — itself worth stating, since it means
the guard set has now been asked about 1,014 additional files and answered no.

**Two traps in that table, both of which produced a number that read as a measurement.**

The per-type **file count was capped at 6** in an earlier version, to keep the output short, so every
large type printed `files: 6`. The cap is gone: 1,854 / 1,664 / 1,480 / 911 / 961 / 536 / 533 / 3.

The **resolution** column was measured against a corpus-wide union of symbol names while the
surrounding text said "same file" — see *The six questions* above. Per-file resolution is 17.2–23.6%
for the four large cross-file types, not 81.6–87.8%.

**Performance was the first measurement nobody took on this lane, and it found a defect every
correctness number walked past.** `complexity()` is a full tree walk called **once per symbol**, which
also gave every symbol the *file's* complexity instead of its own. `test/core.jl` took **228 s** alone;
the corpus took 969 s. Now 728 ms and 168–208 s. The residual is not the analyzer: the worst remaining
file spends **16.7 s inside tree-sitter's `parse()`** and 124 ms here — it is one of the non-Julia IR
dumps, and that cost belongs with the grammar, not with this analyzer. The wall time is a RANGE
because repeated runs of the same code read 167,613 ms and 207,989 ms; the variance is the shared
machine, not the analyzer.

## The F5 differential: every compared label has an oracle behind it

Five lane-owned tree-truth oracles, in `script/m14/oracles/`, one per label F5 compares for this
language: `contains`, `extends`, `instantiates`, `calls`, `uses`, `references`.

Before them, the state was worse than "unbacked": `extends`, `instantiates` and `calls` were being
**compared against zero truth rows** and the harness printed that the published coverage for those
labels is not coverage, while `uses` and `references` (15k and 33k edges) were not compared at all.
`calls` — 85,393 edges, the largest surface in the lane — was invisible rather than unverified.

Opting `calls`, `uses` and `references` in took the compared surface from 811 to ~6,200 edges on the
same 60-file sample and **halved** the unexplained rate, which is the opposite of what adding a strict
comparison usually does and worth stating plainly: the earlier high rate was the analyzer emitting
real edges the truth side declines to claim, not those edges being wrong.

**The shared F5 harness can only see ONE of this lane's fourteen corpus projects, and that is a
structural limit of `LANG_REPOS` rather than of the sweep.** `script/m14/differential.ts:393` declares
`LANG_REPOS: Record<string, string>` — one corpus directory per lane — and `julia: "julia"` at
`:550`. Every F5 figure below is therefore measured on the 941 files of `JuliaLang/julia` and on
nothing else, while this lane's own census covers 1,985 files across 14 projects. **The two instruments
are answering questions about different populations and their percentages are not comparable**, which
is stated here rather than left for a reader to discover. The type is `Record<string, string>` rather
than `Record<string, string[]>` because `bash` and `json` each tried to add a second corpus by writing
a second key in the same literal — legal JavaScript with last-wins semantics, so the file parsed, `tsc`
stayed silent, and both lanes measured the wrong repository. That is the reason for the shape and it is
recorded at `:370-377`. §8: the fix is `LANG_REPOS_SECOND`-style support for a third and subsequent
corpus, or a `--repo a,b` sweep. Not applied here — `differential.ts` is supervisor-owned.

    F5 julia (200 of 941, cold-pool ROTATING):  covered 98.9%   unexplained 8.7%
                                     analyzer-edges=20221 tree-truth=19052 MISSING=213 heuristic=0
                                     + COMPARED WITH NO TRUTH: overrides
    prior 60-file rotation:              covered 99.1%   unexplained 8.5%
    2026-10-04, 40 of 971, rot 35:       covered 96.8%   unexplained 9.3%
                                     analyzer-edges=4088 tree-truth=4038 MISSING=131 heuristic=0
                                     unexplained-by-label: calls=177 contains=144 instantiates=22
                                                        references=18 extends=11 uses=8
    2026-10-04, 40 of 971, rot 36:       covered 96.8%   unexplained 9.2%   hash=3ced448db031430c
                                     analyzer-edges=4163 tree-truth=4106 MISSING=131 heuristic=0
                                     unexplained-by-label: calls=181 contains=144 instantiates=22
                                                        references=18 extends=11 uses=8

    2026-10-04, 60-file default draw, rot 44:  covered 94.6%   unexplained 9.3%
                                     analyzer-edges=5901 tree-truth=5900 MISSING=316 heuristic=0
                                     unexplained-by-label: calls=246 contains=201 references=36
                                                        instantiates=34 extends=25 uses=9

    2026-10-04, 40-file scoped, CURRENT draw:   covered 98.8%   unexplained 8.5%   hash=ecef1a0f0244ce6f
                                     analyzer-edges=3593 tree-truth=3373 MISSING=42 heuristic=0
                                     unexplained-by-label: calls=192 contains=58 extends=22
                                                        references=16 instantiates=13 uses=4

**Every row above except the last is a HISTORICAL draw and none of them is what the command returns
now.** The last row is the one to reproduce: `bun run script/m14/differential.ts --repo julia
--sample 40`, two consecutive runs byte-identical including the hash. The four rows above it were
recorded on the same date and are kept because the SPREAD across draws is the measurement — it is
what shows `covered` moving 4 points and `unexplained` staying inside a 0.8-point band — but a reader
who quotes `MISSING=131` as a lane figure is quoting a draw that the harness no longer produces, and
`MISSING` is the least stable column here by a factor of three. The 40-file rows also read "40 of 971"
where the corpus is now 1,985 across 14 projects; `971` was the whole-corpus count when those rows
were written and the julia repo itself holds 941 files, so the denominator in those two labels is
stale independently of the draw.

**`covered` is NOT one of the stable figures, and the row above is why.** Across the six draws recorded
in this file `covered` reads 99.1 / 98.9 / 96.8 / 96.8 / **94.6** / **98.8**% while `unexplained` reads
8.5 / 8.7 / 9.3 / 9.2 / **9.3** / **8.5**% — so `unexplained` sits in a narrow 8.5–9.3% band across six
draws and `covered` moves 4.2 points. This file previously named "the unexplained rate and the no-truth line"
as the stable pair; the unexplained rate is supported by that and the `covered` column should not be
quoted from one draw. **The rot-44 draw also printed NO `COMPARED WITH NO TRUTH: overrides` line**,
which is the harness's own designed behaviour rather than a fix: that line needs at least one
comparable edge in the draw, and rot 44's 60 files contained no `overrides` edge at all. A DERIVATION
finding disappearing from a gate's output because the rotation did not sample the type is the failure
mode source-derivation-counting has, reproduced inside a gate — so the finding is recorded here from the
40-file deterministic instrument (`direct-oracle-check`, which shows the `overrides` row every run)
rather than read off the rotating sweep.

`MISSING=131` and `covered 96.8%` were IDENTICAL across the rot-35 and rot-36 draws while
`analyzer-edges` moved 4,088 → 4,163 and `tree-truth` 4,038 → 4,106: the draw changed how many edges were
compared and did not change how many the analyzer failed to account for, which this file read as "a small
piece of evidence that the 131 are a property of the code rather than of the draw".

**That inference is now withdrawn. `MISSING` is strongly draw-dependent and the draw moved.** On current
shared machinery the same scoped command returns a DIFFERENT sample — `hash=ecef1a0f0244ce6f`, not
`3ced448db031430c` — and on it `MISSING` is **42**, not 131, `covered` is **98.8%**, not 96.8%, and
`unexplained` is **8.5%**, not 9.2%:

```
bun run script/m14/differential.ts --repo julia --sample 40     (2026-10-04, two runs, byte-identical)
[julia] julia: files=40 tree-truth=3373 covered=3331 (98.8%) MISSING=42 | analyzer-edges=3593
                     unexplained=305 (8.5%) heuristic=0 hash=ecef1a0f0244ce6f | unexplained-by-label:
                     calls=192, contains=58, extends=22, references=16, instantiates=13, uses=4
```

So `MISSING` spans **42 to 131** across three draws of the same 40-file size on the same analyzer, a
3.1× range, and two draws agreeing on 131 was the coincidence it was already labelled as being not
proof of. Two draws is not a rate and this file said so; the sentence that drew the conclusion anyway
is the error, and the third draw is what exposed it. **The corpus did not move** — the five pinned
incoming-check files still carry 2026-09-30 mtimes and the census still admits 1,985 — so the sample
selection in the shared `differential.ts` changed under this lane, which is a §8 item and is not
applied here.

**What survives is the determinism claim, and it is worth separating carefully from the figures.** Two
consecutive runs on current machinery return byte-identical output including the hash, so the scoped
form is still deterministic; what is stale is the particular sample it draws. The printed `hash` is
what makes the difference visible rather than invisible, and it is why the claim is checkable at all —
a reader who compares hashes sees the draw change immediately, and a reader who compares only
percentages would have read `covered 96.8% → 98.8%` as the analyzer improving.

`unexplained` remains the narrow figure: 8.5 / 8.7 / 9.2 / 9.3 / **9.3** / **8.5**% across six draws,
including the new one at the bottom of that band. `MISSING` does not belong beside it as a stable
figure, and this file should not have implied otherwise by setting it in a paragraph about stability.

**Which of these reproduce depends on the invocation, and the previous version of this file said
"ROTATES per run" for all of them, which is true of the cold-pool sweep and false of the scoped form.**
The cold-pool rotation is persisted state (`COLD_POOL_STATE`, a rotation counter per lane, seeded pick
per rotation — `differential.ts:927-950`) and it only advances on the unscoped sweep. The scoped form

```
bun run script/m14/differential.ts --repo julia --sample 40
```

skips the cold pool entirely and is therefore **deterministic**: on current shared machinery two
consecutive runs on 2026-10-04 returned

```
[julia] julia: files=40 tree-truth=3373 covered=3331 (98.8%) MISSING=42 | analyzer-edges=3593
                     unexplained=305 (8.5%) heuristic=0 hash=ecef1a0f0244ce6f
```

byte for byte, hash included. **An earlier version of this sentence quoted a different draw as the
reproducible one — `tree-truth=4106 covered=3975 (96.8%) MISSING=131 analyzer-edges=4163 unexplained=384
(9.2%) hash=3ced448db031430c` — and that hash is what a reader would have compared against, so the
claim as written was false against the machine it was written on.** The determinism property is real and
reproduced; the sample it draws is not the sample it drew when written. The printed `hash` is the
sample set's identity, which is exactly why this was catchable: a reader comparing hashes sees the draw
change, and a reader comparing only percentages would have read `covered 96.8% → 98.8%` as the analyzer
getting better. § above records what moved and what did not. A **scoped** run also
writes no artifact — the harness refuses (`probe run (--repo julia): … M14.0.F5 NOT written`), because
the canonical artifact carries a 43-language claim and a one-language run would replace it with a
smaller one. Note that `--repo julia` selects the *repo*, not the language: it probes every language for
`.jl` files and prints 33 `files=0 SKIPPED` lines before julia's own row, so `--lang julia` is the
correct flag when the language is what you mean.

**A `BB_LABEL_DUMP=julia` run of the same scoped form reproduces the one structural fact this lane
needs from it** — six labels compared, three emitted types absent from both columns — on the new draw
(`calls truth=1718 comparable=1953 · contains 313/252 · extends 22/36 · instantiates 47/61 ·
references 576/587 · uses 697/704`). `imports`, `exports` and `overrides` appear in neither column,
which is the §8 row 3 wiring gap stated as a measurement rather than as a claim about a 24,000-line
file's control flow. The absolute counts differ from the 2026-10-04 dump quoted in § DERIVATION because
the sample changed; the structure did not.

`heuristic=0` is the stable part: no rotation has ever produced an edge under 0.7 confidence. **The
number to quote is not any of these rows** — it is the per-label table below, which does not rotate.

### The stable per-label figures, and a limit four of the oracles have

```
npx tsx validation/m14/fixtures/julia/direct-oracle-check.ts --files 40
```

40 files spaced evenly through the SORTED 1,985-file population — not a prefix, because a sorted
prefix is `Aqua.jl` plus one corner of the alphabet and would silently drop thirteen of the fourteen
admitted projects. The instrument prints how many projects the draw actually reached: **10 of 14**
(`Aqua.jl`, `DataFrames.jl`, `Documenter.jl`, `Flux.jl`, `Graphs.jl`, `LanguageServer.jl`, `Pkg.jl`,
`Query.jl`, `StaticArrays.jl`, `julia`), which is itself a limit — 40 files cannot touch 14 projects,
so four were missed and the tool says which rather than implying full coverage. Analyzer side is
`parseFile`; truth side is all seven lane oracles; the key carries the FILE, so an edge is covered only
by truth from the file that declares it. Two consecutive runs are byte-identical.

```
population 1985 admitted files, 40 checked, evenly spaced and SORTED (not a prefix)
selection: every 49.6th file of the sorted population; 10 of the 14 admitted projects are represented — Aqua.jl, DataFrames.jl, Documenter.jl, Flux.jl, Graphs.jl, LanguageServer.jl, Pkg.jl, Query.jl, StaticArrays.jl, julia
first: Aqua.jl/docs/changelog.jl
last:  julia/test/testhelpers/StridedArrays.jl
unreadable by the grammar: 0   parseFile threw: 0

DETERMINISTIC. The same corpus gives these numbers on every run; unlike the rotating F5 sample, nothing here is a sample size.

label           verified    truth   analyzer  covered  missing unexplained covered% srcUnverified
----------------------------------------------------------------------------------------------------
calls           TARGET only 1083    1214      920      163     294         75.8%    1214
uses            TARGET only 468     473       468      0       5           98.9%    473
references      TARGET only 398     434       382      16      52          88.0%    434
contains        both ends   268     302       262      6       40          86.8%    0
extends         both ends   19      28        16       3       12          57.1%    0
instantiates   TARGET only 19      26        19       0       7           73.1%    26
overrides       both ends   1       1         1        0       0           100.0%   0
----------------------------------------------------------------------------------------------------
TOTAL                       2256    2478      2068     188     410         83.5%

overall unexplained rate: 16.5%
```

**`references` is the one row that moved, and the movement is worth reading rather than filing as a
regression.** Truth (398) and covered (382) are UNCHANGED and `missing` is unchanged at 16; what moved
is the ANALYZER's edge count in the draw, **418 -> 434**, so the edges the oracle cannot account for grew
from 36 to 52 and covered% fell 91.4 -> 88.0. Those 16 edges arrived with the oracle-driven fix that
took corpus `references` from 49,586 to 50,150 — they are real `references` the analyzer emits and
`julia-refs` does not derive. **An oracle that disagrees with a fix is either catching a defect or is
narrower than the code it checks; this lane has not separated those two for these 16, so the honest
statement is the rate and not a claim that the analyzer is right.**

**`overrides` is no longer `n/a`, and that is the corpus's doing rather than the instrument's.** Over
the old 971-file population the 40-file draw contained zero `overrides` edges, so the instrument
printed `n/a` rather than a zero — with no edge in the sample there is no evidence about which end an
oracle populates, and a default there would print a zero as if it were a finding. The enlarged draw
contains one, it is verified on **both ends** at 100%, and the seven-oracle table now has a seventh
row with a number in it. It is still one edge, so this is the thinnest possible corroboration of the
type and `overrides-differential.ts` over 1,985 files remains the real check.

**Four of the seven oracles verify the TARGET only, and that is a limit on 2,147 edges.** `julia-calls`,
`julia-refs` (both `uses` and `references`) and `julia-type-edges`' `instantiates` emit `from: ""` — they
never derive the enclosing scope — so for those labels the question answered is "does an independent
walker agree this file calls/uses/references/constructs this NAME", never "is the edge attached to the
right enclosing symbol". `contains`, `extends` and `overrides` populate `from` and are compared on both
ends. The instrument prints which end it checked per label rather than leaving one number to stand for
both, because the first version of this check keyed all seven labels on `(from, target)`: `""` never
equals a scope name, so `calls`/`uses`/`references`/`instantiates` all read **0.0% covered**, which
reads as "four oracles contradict the analyzer" rather than "four oracles do not model the source
side". That is the wrong-direction failure again — an instrument defect that would have understated
this lane's coverage rather than flattered it.

**The 294 unexplained `calls` edges on the new draw were bucketed by the edge's own metadata the same
way the previous 440 were, and the shape held.** The buckets are macro calls (a macro invocation is
not a call to a declared binding and `julia-calls` does not derive macros), qualified targets
(`JSON.parse`, `JSON.json!` — a namespace path, where the oracle's target convention differs), and
`isForeignCall` (a C symbol, which by this lane's own rule is not a julia binding at all). The first
three are oracle NARRONESS, agreed in advance and visible in the oracles' own comments. **The plain
unqualified residue is 39 edges and it did not move with the corpus** — 39 on the old 40-file draw,
39 on the new one — even though the two draws share only the `julia` files and the new draw adds 40
files from ten other projects. A residue that is invariant under a change of corpus is more likely to
be a property of the oracle's convention than a set of analyzer defects, and this lane has not
separated them either way. That is stated as a hypothesis with a number attached, not as a conclusion.

**These per-label figures are NOT comparable to the F5 aggregate above**, though both call the same
oracles: F5 samples 200 rotating files, this samples 40 fixed ones, and per-file truth density differs
(the same oracles yield 95 truth rows per file under F5's rotation and 87 under this selection). Put
the two side by side and the comparison is between two file sets, not two instruments.

### What independent oracles found that nothing else did

Each is a defect the fixtures AND the mutants both missed, and each produced an edge that was
**present, plausible, and named a real identifier in the file** — so no count would have shown it:

- A **construction before its type declaration** was a plain `calls`. The comment on that variable
  already claimed the opposite of what the code did, which is exactly why review missed it.
- A **field read published the receiver** instead of the member — `c.radius` gave `uses -> c`, and
  `<: Compiler.AbstractInterpreter` gave `uses -> Compiler`. Inverted, not dropped.
- A **qualified type annotation named the module**: `x::Threads.SpinLock` gave `references -> Threads`.
- A **parameterised type in a namespace** had no reference at all — `Iterators.Filter{T}`'s base is a
  `field_expression`, not an `identifier`, so the lookup returned null.
- **`where {T<:Real}` was invisible**: the braced spelling hides the bound in a `curly_expression`, and
  `f{T<:Real}(x)` has no `where_expression` at all.
- A **macro's expansion-local binding** was published as a member of the macro, when quoted code
  expands at the call site.

Three of those were the SAME mistake in three places — reading a dotted name with a rule of its own
rather than one resolver. They now all go through `fieldPath`, and that consolidation is the real fix:
while N sites each carry their own rule, site N+1 is one corpus file away from shipping the same bug.

## the `unknown` endpoints, resolved by a shared fix I do not own

This section exists because a number in this file moved without a line of the julia analyzer changing,
and the reason is worth more than the number.

**The measurement.** `keepSymbol` in `src/ast/pool-worker.ts` filters symbols before publication. Its
UNIVERSAL denylist used to contain `"unknown"` — this codebase's placeholder for "could not
determine" — on the reasoning that a placeholder is never a real declaration. In julia that reasoning
is false for a specific and common reason: **`unknown` is a legal julia function name.**
`julia/JuliaLowering/src/validation.jl:22` declares `unknown() = ValidationResult(false, nothing)`
and calls it 10 times, so 11 relationship endpoints carried the name `unknown` and bound to nothing,
while `analyze()` published the symbol and `parseFile` deleted it. The previous version of this file
carried that as an open cross-language defect.

**What changed.** `src/ast/pool-worker.ts` split the denylist: only names reserved essentially
everywhere stayed universal, and the rest moved to a per-language `RESERVED` map. `unknown` was
removed from the universal list. The census, unchanged, now reports:

```
before:  endpoint === "unknown" that DOES resolve: 0
         endpoint === "unknown" that does NOT resolve: 11  (julia/JuliaLowering/src/validation.jl)
after:   endpoint === "unknown" that DOES resolve: 11
         endpoint === "unknown" that does NOT resolve: 0  (none)
```

and the corpus symbol count moved **28,277 → 28,286 (+9)** at the time of that measurement (the
figure is now 36,806 on the enlarged corpus, and the +9 remains attributable to the same shared
change). Probed directly through `parseFile`, the
9 new symbols are all real julia declarations the denylist had been deleting:

| name | count | kind | where |
|---|---|---|---|
| `self` | 5 | `property` | `json_jl/test/json.jl`, `julia/JuliaLowering/src/bindings.jl`, `julia/stdlib/Random/src/Random.jl` ×2, `julia/test/core.jl` |
| `root` | 2 | `property` | `json_jl/src/parse.jl`, `julia/base/toml/parser.jl` |
| `source_file` | 1 | `constant` | `julia/test/deprecation_exec.jl` |
| `unknown` | 1 | `function` | `julia/JuliaLowering/src/validation.jl` |

`self` and `root` as struct fields are idiomatic julia — a mutable struct's field is commonly named
after what it holds — so the old denylist was deleting ordinary declarations. **No julia code changed;
the graph got 9 symbols and 11 endpoints more correct.** That is the honest shape of a shared-layer
fix as seen from a lane: the lane's numbers move, the lane's diff is empty, and the cause is
attributable to a file it does not own.

**The defect that fix left behind, reported and not edited.** The comment block introducing the split
states:

> `unknown` is the one that cannot simply be deleted: R7 counts it as a PLACEHOLDER, and 46 registered
> placeholder sites depend on that. It now moves to RESERVED below rather than being dropped, so a
> placeholder is still refused while a declared `unknown` survives.

**`unknown` is not in `RESERVED`.** The map below it is exactly:

```ts
const RESERVED: Record<string, ReadonlySet<string>> = {
  php: new Set(["self", "parent"]),
  sql: new Set(["program"]),
}
```

So the comment claims a guarantee the code does not implement: a symbol named `unknown` is now
published in **every** language, including the 46 R7 placeholder sites that the comment says depend on
it being refused. §8 — this lane does not edit `src/ast/pool-worker.ts`. The change needed is one entry
(`julia: new Set(["unknown"])` is the wrong shape if the intent is to refuse placeholders generally —
the placeholder sites are identified by being placeholders, not by their language), and whoever owns
that file should decide whether R7 marks its placeholders by an explicit flag or by the name, because
the current code does neither. **The julia symptom is benign** — the one julia declaration of that name
is a genuine function and publishing it is correct — which is exactly why this belongs in a report
rather than a fix: a lane that only tested julia would see nothing wrong.

## A gate that reads this file's own tables — 312 cells

The defect that motivated this pass was not a wrong measurement. It was a right measurement in the
wrong slot: the prose said **10,936** ambiguous-target edges while the table above it summed to
**11,098** and the census had printed **11,101** all along. Nothing in the lane could see it. The
census passes. The 13 fixtures pass. All 33 mutants die. The arbiter agrees to the edge. The doc is
wrong, and every one of those gates is silent about it, because none of them reads the doc.

`validation/m14/fixtures/julia/doc-tables-check.ts` closes that gap. It reads
`docs/analyzers/julia.md`, finds each table by its header cells, and compares every
figure against `census.json`:

```
$ npx tsx validation/m14/fixtures/julia/doc-tables-check.ts --json /tmp/census.json
doc tables check — docs/analyzers/julia.md
  (mutant-count scan: 4 current-state figure(s) checked, 5 historical citation(s) exempted by an explicit past-tense marker)
cells checked: 312
PASS — every table cell equals the instrument's value
```

**312 cells** across six tables: the 10-row verdict table (edge count + file count per type, with
RULED rows held to "emitted 0" instead of being read as an edge count), the 9-row incoming bucket
table (all 9 buckets per type), the residual-ambiguity table including the requirement that each
row's total equals its own two columns and that the column sum equals the instrument's total, the
six-questions table (FIRES edges + files, and RESOLVED both-ends / src / tgt / neither), the
production-totals symbol count, and the by-kind and by-relation paragraphs.

**That figure said 209 for four commits, and the gate that printed it could not notice.** The count
grew from 209 to 294 as this file's tables grew — it is a function of how many census-comparable cells
the doc contains, so documenting more measurement raises it — and the prose kept quoting the number
it was built with. The drift was invisible for the same reason the gate reads table cells and not
prose: **the quoted figure lives in a fenced code block, which this gate deliberately does not read**,
so it was the one number in this section with no check on it. That is this file's own defect class one
level up: a right measurement in a slot nothing could see. The gate now reads its own coverage out of
the doc and fails when the two disagree, which it was proved by doing on the real file rather than on a
synthetic one:

```
$ npx tsx validation/m14/fixtures/julia/doc-tables-check.ts --json /tmp/census.json
cells checked: 294
FAIL — 1 mismatch(es):
  self-count: the doc quotes "cells checked: 209" and this run checked 294. the doc understates the
  gate's coverage — either the doc's figure is stale or a table stopped being checked.
```

**The count is a moving figure and this check will fire on ordinary doc edits**, which is the correct
time to fire: a table added here raises the count, and the quoted figure has to move with it. A
failure where the doc claims MORE cells than the gate delivers is the more serious direction and names
a table that stopped being checked. **This section is itself inside the counted region** — the block
above quotes gate output, and the block below quotes three figures the mutant scan reads — so writing
about the gate changes the number the gate reports. That self-reference is real and is left visible
rather than engineered away: the failure message always names the two numbers, so the fix is to copy
the count the gate just printed.

### The same drift, one syntactic level down: a check anchored on a PHRASING, not a quantity

**The mutant count said 25 in two places while `script/m60/julia-mutants.ts` held 28, and section 7's
own check passed.** It did not pass because the figure was right. It passed because the check anchored on
the *shape* of the sentence rather than on the quantity:

```
checked:  /killed,\s+[\d,]+\s+survived,\s+of\s+[\d,]+/   → "33 killed, 0 survived, of 33"   MATCHES
drifted:  "5 fixtures / **25 mutants, 25 killed, 0 survivors**"                          NO ", of"
drifted:  "All 25 mutants die"                                                            no such shape
```

Two of the three places the doc states the count use a different wording, so neither was read. The
comment above that block already warned about *"a check reading only the first line of a figure that
appears twice is the same two-places-one-number defect this check exists to catch, one level up"* — and
the same defect arrived one syntactic level down instead. **A figure is a figure however it is worded.**

The check now reads every `N mutants` in the doc and compares it to the module's length, with one
distinction it has to make: a figure can be a **claim** about the current module or a **citation** of a
value this file used to print, and both are written identically. Two lines here legitimately cite the
past (`This paragraph said 4 fixtures and 21 mutants`), so a citation is exempted by an explicit
past-tense marker in the preceding words — **and the number of exemptions is printed rather than
silently applied**, because a marker list that quietly exempts text is the same hole one level down
again:

```
(mutant-count scan: 4 current-state figure(s) checked, 5 historical citation(s) exempted by an explicit past-tense marker)
```

Both drifted figures were found this way, and corrected to 28 against `mutation-check.ts --all`, which
reports **`33 killed, 0 survived, of 33`**.

**It is proved against injected drift, because a gate that cannot fail is the defect it exists to
catch.** Six drifts were injected one at a time into a clean doc — `calls` 86,876 → 86,967;
`references` unresolvable 6,463 → 6,999; the ambiguity sum 11,101 → 11,999; the symbol total 28,286 →
28,999; `overrides` FIRES 3 → 9; `function` 16,834 → 16,999. **All six were caught**, each named by
table, row and column. (Those are the figures of the corpus this gate was built against; re-running
the injection against the present tables is the same check with different numbers and the same result
— the drift values are the point, not the counts they perturb.)

**The first version caught five of six, and the miss is the interesting part.** It read only the
RESOLVED column of the six-questions table, so `overrides`' FIRES cell could hold any number at all.
That was found by the injected `3 / 3` → `9 / 3` passing, not by reading the code — the same
conclusion this file's other instruments keep reaching, which is why the negative control rather than
the review is what established the gate works.

**Two conventions it had to learn, both of which are really doc defects it declined to enforce:**

- Percentages are compared **one-sidedly**. The doc prints `contains` both-ends as **99.9%** where
  10466/10467 = 99.9904% and `toFixed(1)` gives `100.0%`. Forcing the doc to `100%` would be a worse
  number — it is the "100% coverage" shape the honesty contract bans — so the rule is that a printed
  figure may truncate but may never **over**state, within one unit in the last place.
- `By kind:` and `By relation:` are hard-wrapped prose paragraphs, not single lines. A checker that
  reads line-by-line finds half of every figure and reports it as missing. The checker joins the
  paragraph first. Its first version did not, and reported 8 false misses.

It is deliberately **not** a scan of the prose. Prose carries figures that are not claims — quoted
historical runs, ratios, and the deliberately-wrong `10,936` quoted in order to be corrected — and a
scan that cannot tell a claim from a citation would either miss real drift or force this file to stop
explaining why a number changed. The scope is the class with no excuse: a table cell the instrument
can produce exactly.

## What the lane's own gates caught

**The doc gate compared a DEGRADED census against this file and called the file wrong — 41 false
mismatches, exit 1.** On 2026-10-04 `doc-tables-check.ts` reported `FAIL — 41 mismatch(es)` with
every delta NEGATIVE and small: `calls` 122,150 → 122,105, `symbols` 36,806 → 36,803, and one fewer
file in every type's file column. The census it had read, `/tmp/census.json`, was left by an earlier
run of the day in which **one** file degraded — `StaticArrays.jl/test/matrix_multiply_add.jl`,
`wasmParseThrew`, `analysedFiles` 1,984 of 1,985 — and a degraded file leaves every total while
`admittedFiles` still counts it, so its shortfall arrived at the comparison looking exactly like doc
drift. **Re-run against the clean census the same gate printed `PASS`, 305 of 305 cells, exit 0.** (305 is that run's figure; the gate now checks 308, the growth being this pass's gate table and the §8 rows it reads.)
This file was never wrong about a single cell.

The gate's own default is the reason: it reads `/tmp/census.json` **by default**, so it silently
compared against whatever the last run of the day left there. It now refuses a census whose
`degradedFiles` is non-empty **or** whose `analysedFiles` disagrees with `admittedFiles`, names the
file and its cause, prints `REFUSED` and exits **2** — distinct from `FAIL` (1) and from a missing
census (2) — and offers the width-1 re-run command. The second half of that witness matters on its
own: a truncated walk leaves no `degradedFiles` entry at all, so `analysedFiles !== admittedFiles`
is the only thing that catches it. Section 7 (fixture and mutant counts) needs no census, so a
refused run still reports the 88 cells it can check.

The `cells checked` self-check was census-dependent in the same way and produced a **second** false
alarm on the refusal path — `the doc claims MORE coverage than the gate delivers`, 305 quoted against
the 88 census-independent cells such a run reaches — naming a correct doc stale for the second time in
one session. It now runs only when sections 1-6 ran, and prints `self-count SKIPPED` with the reason
when they did not.

`doc-tables-check-selftest.ts` is the regression test, on **synthetic** censuses so it runs in
milliseconds: 9 assertions over four cases — degraded, incomplete-but-unflagged, clean, and a
lone-degraded-file control that proves the first case is not passing merely because the gate refuses
everything. **Its first run failed case C and it was right to.** Case C asserted that a clean census
exits 0; but a synthetic census carries no values from this file, so a *scored* run correctly reports
mismatches and exits 1. The assertion now tests that a clean census is **SCORED** — reaches the
comparison and reports `FAIL —` — rather than that it passes, which is the claim the guard actually
makes and which the original wording got wrong.

Mutation testing, not review, is what found most of this — and three of the five mutants that survived
the first run were **no-ops returning the result unchanged**, which reads as "the suite cannot detect
this" when the truth is "the mutant cannot express it". A mutant that cannot fail is decoration.

The fixture caught 3 defects **and 2 errors in its own expectations**. `expectSymbols` matches on name
*and kind*, so an extra wrongly-kinded symbol beside a correct one passes unnoticed — `export Circle`
fabricating a `function` named `Circle` sat next to the real `class:Circle` and nothing objected.
Forbidding a name alone cannot catch that; the pair can.

Expectations are authored from Julia semantics **before** the analyzer runs. An auto-generated fixture
agrees with whatever the analyzer did and tests nothing.

A later wave of three survivors was the more interesting half, and none of them was a weak suite:

- **One was a mutant written as a deliberate no-op.** Deleted rather than kept with a caveat.
- **One was inert for a mundane reason** — it read `s.startLine` where symbols carry `range.startLine`,
  so it matched nothing and reported as SURVIVING, which is indistinguishable from a suite that cannot
  catch the defect.
- **Two were a fixture and an analyzer agreeing on NOTHING.** The fixture's own `where {T<:Real}` bound
  was invisible to the analyzer, so the mutant that removes bounds had nothing to remove.

That last shape is the one worth remembering: a surviving mutant is not automatically a weak suite. It
can be a fixture asserting things the code does not do, and the fixture is what needs fixing.

---

## Known limitations

- **`imports` resolves at both ends on 0.4% of its edges, and that is the right number rather than a
  defect.** 3,386 edges, 961 files, per-file resolution 0.4% — source 51.2%, target 0.7%, neither 48.5%.
  A module path is declared in the module and not in the file that imports it, so a per-file graph
  cannot resolve it by construction; the corpus-wide figure is what matters and the incoming table
  separates the two (349 `external-by-import`, 1,810 `corpus-only`, 1,204 `unresolvable`, 20
  `in-file-unique`, 3 residual-ambiguous). **Those 1,204 were previously four findings in one count —
  "external package" / "builtin" / "dynamic dispatch" / "a declaration we failed to publish" — and the
  separation is now measured**: over the corpus as a whole, 10,410 distinct unresolvable names split
  **6,418 (61.7%) `not-in-corpus`, provably not a dropped declaration** because no admitted file mentions
  the name in any identifier position, and **3,992 (38.3%) `mentioned-unpublished`, which is OPEN**. The
  largest named component of the open arm is `Base` builtins (`throw` 1,405 edges, `Type` 1,388,
  `AbstractString` 919, `isa` 881), so the biggest slice of it is the "builtin" category rather than a
  publication defect, and the 60 names mentioned only in zero-symbol files are the set a reader should
  open first. See [§ EXTERNAL vs NEVER INDEXED](#external-vs-never-indexed--the-split-the-limitations-list-said-was-missing);
  that instrument's population is deliberately wider than this bucket's and the two counts are not
  interchangeable. Growing this type 20.8% did not change its resolution rate, which is the
  useful part: the fix added real dependencies rather than real resolutions.
- **The `public = expr` refusal silences the DECLARATION as well as the export, and that is a coverage
  gap.** `public` and `export` are contextual keywords, so `public = 1` declares a variable — and the
  grammar emits a `public_statement` rather than an `assignment`, so no binding node exists for the
  declaration path to read. Refusing the statement removes 4 fabricated edges and publishes no symbol for
  the binding. Recovering it means re-deriving the left-hand side from an `ERROR` node's tokens, which
  is the text surgery this lane's oracles exist to distrust; **not attempted, and recorded rather than
  left as a silent file.**
- **83 relationships are deleted by the shared noise filter on targets that are SOURCE FRAGMENTS, and
  the defect under them is this lane's.** 43 of the 83 are `contains` rows whose target is a multi-line
  string (`"data::Vector{Int}\n    count::Int"`, `"const matches::Union{…}\n…"`), because the analyzer
  published a symbol whose NAME is the fragment — a `contains` edge carries its target's name by
  construction, so it looks like a legitimate containment edge until the name is read. The filter is
  right to delete them. **Not investigated per file and declared as a coverage gap.**
- **A shared filter in `src/ast/pool-worker.ts:654` deletes 123 well-formed julia edges**, 52 of them to
  symbols this analyzer published in the same file, including the containment of every `struct Foo{T}`
  declaration. It is the largest single loss in this lane's graph and this lane cannot fix it; §8 row 9
  carries the measurement. The one consequence *inside* this lane's verdicts is that `exports -> <:` is
  unreachable, so the oracle's 4 residual MISSING edges include 2 this analyzer can never emit.
- **Per-file resolution is 17.2–23.6% for the four large cross-file types**, and that is the number a
  consumer of one file's graph sees. It FELL from 19.5–25.0% when the corpus doubled, and that is the
  honest direction: eleven independent packages add far more cross-file targets than in-file
  counterparts, so a per-file graph is sparser on a realistic corpus than on one project. The
  corpus-wide figure — "the name is declared somewhere in the 1,985 files" — is 81.6–87.8% and is a
  different measurement; neither is the post-merge project resolution
  a consumer of the indexed graph actually gets, and **nothing in this lane measures that third
  number.**
- **`overrides` is a 3-edge type behind four strict guards.** 414 candidate pairs are refused: 180 sit
  in a conditional or generated position, 37 are local bindings inside a function body / `do` / `let`,
  and the remainder are at file scope where no declared owner exists to source the edge. A corpus that
  used more unconditional, module-nested redefinitions would produce more edges and the guard set would
  need re-measuring, not widening.
- **The `overrides` reading of inner constructors is argued, not executed.** No julia runtime was
  available in this environment, so `julia/test/core.jl:8196-8209` was settled from Julia's data model
  (the constructor table hangs off the type object). The reasoning is in *Why a TYPE owns a method
  table*; the measurement that could confirm it is one `julia -e` away and was not run.
- **`overrides` has no oracle inside the F5 harness.** The lane-owned oracle exists and agrees 3 of 3
  when run, but `script/m14/differential.ts` does not import it, so at the F5 level the type is still
  a DERIVATION finding pending three lines of shared-file edit.
- **The scope of an `overrides` edge is a NAME.** `julia/test/deprecation_exec.jl` declares `module Src`
  three times; the pre-pass keys on the declaration line so only genuine within-scope redefinitions are
  published, but the *edge's source string* is `Src` and the file's symbol table collapses the three
  modules into one `Src`. Cross-file identity for same-named modules is a project-wide question this
  per-file analyzer cannot answer.
- **10,034 `calls`, 4,660 `uses`, 10,004 `references` and 494 `extends` targets resolve to nothing**,
  and this census does not separate "external package", "`Base` builtin", "dynamic dispatch" and
  "a declaration we failed to publish". Those are four different findings and the bucket deliberately
  does not guess a split; separating them needs a Julia runtime, which this lane does not start. The
  three buckets it *can* prove — `corpus-only`, `external-by-import`, `foreign-ccall` — account for
  79,462 + 5,832 + 1,193 = 86,487 of the 122,150 `calls` targets.
- **Julia publishes one binding under two symbol kinds when a type has constructors**, because the type
  name *is* the constructor. 13,893 edges target such a name. The edge's metadata disambiguates
  100% of the multi-symbol `calls`/`uses`/`references`/`extends`/`instantiates` cases, and
  `contains` is disambiguated by its source, but a consumer matching targets by bare name is
  discarding information the edge carries.
- **The 11 `unknown` endpoints are RESOLVED, by a shared fix this lane does not own.** They were a
  limitation in the previous version of this file and no longer are. All 11 are in
  `julia/JuliaLowering/src/validation.jl`, which declares `unknown() = ValidationResult(false,
  nothing)` at line 22 — a real zero-argument julia function — and calls it 10 times. `analyze()`
  published the symbol but `parseFile` dropped it, because `keepSymbol`'s UNIVERSAL denylist contained
  `"unknown"` and applied it to every language, so a julia binding whose name happens to equal this
  codebase's placeholder was deleted. `src/ast/pool-worker.ts` has since split that denylist and
  removed `unknown` from it, and the census now reports **`endpoint === "unknown"` that DOES resolve:
  11, that does NOT resolve: 0** where it previously reported the reverse. The same change published
  **9 more symbols** corpus-wide, all legitimate julia declarations the denylist had been deleting:
  `self` ×5 and `root` ×2 as struct fields (`property`), `source_file` ×1 (`constant`,
  `julia/test/deprecation_exec.jl`) and `unknown` ×1 (`function`). Nothing in this lane changed; the
  counts moved because a shared filter stopped deleting real declarations. See
  [§ the `unknown` endpoints](#the-unknown-endpoints-resolved-by-a-shared-fix-i-do-not-own) for the
  per-file measurement and for the one defect that fix left behind.
- **365 of 1,985 files (18.4%) yield zero symbols** through the production path — up from 135 of 971
  (13.9%) before the ecosystem packages were added, and 230 of the 365 are in the new packages, where
  `test/` fixtures, `docs/` build scripts and comment-only files are a larger share of the tree than
  they are in `JuliaLang/julia`. They are named in the census output; `Aqua.jl/docs/changelog.jl`,
  `DataFrames.jl/src/deprecated.jl`, `julia/test/runtests.jl` and
  `julia/JuliaLowering/test/arrays_ir.jl` are among them. **The cause was not investigated per file and
  is a coverage gap, not a measurement.** `DataFrames.jl/src/deprecated.jl` is the one worth a reader's
  attention: it is a `src/` file rather than a test or a build script, so a reader should not assume the
  whole 365 is benign.
- **The corpus is 47.4% one upstream project, and the previous version of this file's own limitation
  said 96.8%.** 941 of 1,985 files are `JuliaLang/julia`; the other 1,044 are eleven ecosystem
  packages. This limitation was written when the corpus was three projects and network access had
  failed six clone attempts; network is available now and the packages were cloned, so the gap is
  mitigated rather than removed. **Three clone attempts still fail** — `timholyford/Revise.jl`,
  `stevehie/StructTypes.jl` and `JuliaMath/Distributions.jl` all return "Repository not found" from
  this network, while `JuliaData/DataFrames.jl` resolves, so the allowlist is selective and which
  projects are reachable is not under the lane's control. Two named gaps remain: no `Revise.jl` means
  the corpus has no `eval`-heavy project, and no `Distributions.jl`/`StatsBase` means the parametric
  numeric tower is under-sampled. A construct that only those projects use is invisible here, and the
  `implements` ruling in particular is measured on 14 projects rather than on the ecosystem at large.
- **The corpus root is shared with six other agents** and is not pinned. The julia file set is now 14
  projects that this lane added itself and therefore controls; the count of non-`.jl` large files in the
  same root moved 1,003 → 1,006 → 1,007 → **1,176** across runs because other agents clone, and it is reported
  separately from the julia exclusion count precisely so that it cannot be read as a change to this
  lane's population.
- **`+%` / `-%` and the 177 ERROR-node files are grammar-side**, not analyzer-side.
- **Macro-generated definitions are visible only when the definition is in source** (`@inline f(x) = x`
  declares `f`; a macro that *synthesises* a name does not).
- **The wasm temp-path trap that cost this lane 13 edges is fixed upstream, and a DIFFERENT trap with
  the same error string replaced it.** The previous version of this file carried the whole story as an
  open limitation: `resolveWasm` wrote each grammar to a path shared by every process on the machine, so
  a concurrent reader could load a truncated wasm, `Language.load` threw, and `parseFile`'s catch
  silently substituted `extractFallback` — a regex extractor whose symbols carry no kind. The trapped
  file was `julia/stdlib/LibGit2/test/runtests.jl` and the cost was `calls=9 uses=2 references=1
  imports=1`. `src/ast/engine.ts` now writes to a per-process path and renames atomically. **That fix
  holds** — `firing-check` reports **`degraded: 0` at both 120 and 1,985 files** and
  `arbiter-census-diff.ts` reports **`throw: 0`, 235,878 rows, `fallback: 0`** with per-type totals
  identical to the census, so every number in this file is measured on a run where no file silently
  degraded. **But the claim that the arbiter itself reports `0 [BB-PARSE-ERR]` and `0 [BB-HANG]` was
  false and is withdrawn:** `parseFile` still traps `memory access out of bounds` at 8-way concurrency
  (0 traps at width 1 and 4 over 2,400 parses each), and because `engine.ts:1441-1447` arms the 120 s
  self-destruct *before* `parser.parse` and clears it *after*, the throw orphans the bomb and kills
  the arbiter 120 s later naming the file that had already failed. Measured 10,797 timers armed /
  10,794 cleared / **3 never cleared, one per parse error**, with 2 observed fires. See
  [§ the arbiter's exit 0](#the-arbiters-exit-0-does-not-reproduce-and-the-bomb-that-ends-it-is-not-the-file-it-names)
  for the full A/B. Both defects are shared (§8). The lesson is kept because it outlived the first bug
  and now applies twice:
  `parseFile` CATCHES the wasm trap, so "0 crashes" in this lane means "0 throws", and a file the
  parser cannot read leaves no trace in a counter that only counts throws — which is why the trap had
  to be found by differencing two instruments rather than by reading either one's output.
- **`exports` targets are ambiguous more often than any other new edge, and the edge cannot fix it.**
  **145 distinct names across 180 of the 2,795 `exports` edges (6.4%)** name more than one symbol the
  analyzer published in the same file — a LOWER share than the 9.0% over the old corpus, because
  ecosystem packages declare fewer colliding short names than `Base` does. Split by cause: **131 names
  / 158 edges (5.5% of all `exports`) are genuine cross-kind collisions** — 93 edges are the
  `class`/`function` pair, which is a type and its own constructor, and the rest spread over
  `property`/`variable`, `constant`/`function`, `function`/`macro`, `interface`/`module` and other
  pairs — and **14 names / 22 edges are several same-kind declarations of one binding**, which is *not*
  a collision for an export, since a module exports a name once however many methods it has.
  `imports` is nearly clean: 2 distinct names across 3 of 3,386 edges, of which 1 name / 2 edges
  (`Bar`, published as both `class` and `module`) is a real collision.
  The edge cannot narrow these, and the reason is the `declaresNothing` property this lane got right:
  `export X` asserts no kind, so there is no kind to narrow by. Adding one would mean guessing. The
  remaining lever is for the edge to carry the **owning scope**, which would separate a struct field
  named `x` from a function named `x` — that is a schema question owned by the incoming-resolution
  layer, and this lane's count is the evidence for it rather than a duplicate of the work. Reported,
  not worked around.
- **`contains` collapses same-named siblings.** The relationship dedup key is
  `type|source->target` with no line, so two declarations of one name under one scope produce one
  `contains` row. Widening it would grow every `contains` edge in every julia payload (14,299 rows
  today), which is a shared payload-budget decision and was not taken unilaterally.
- **Four of the seven lane oracles verify only the TARGET of an edge, not its source.** 2,147 edges
  are covered by an oracle that never looks at the enclosing symbol, so for `calls`, `uses`,
  `references` and `instantiates` this lane can say "an independent walker agrees this file calls this
  name" and **cannot** say "the edge is attached to the right enclosing declaration". `contains`,
  `extends` and `overrides` populate `from` and are checked on both ends. Closing this needs the four
  oracles to derive scope, which is a shared `script/m14/oracles/` effort; `direct-oracle-check.ts`
  prints the verified side per label so the number is never read as covering more than it does.
- **The 40-file check's unexplained `calls` edges are not separated into defects and legitimate
  divergence, and the previous version of this bullet put two irreconcilable numbers in one
  sentence.** It read "39 of the 40-file check's unexplained `calls` edges … The other 629", and
  39 + 629 = 668, while `direct-oracle-check --files 40` reports **294** unexplained `calls` edges on
  the present corpus. The 629 belonged to a different run of a different comparison and no
  instrument in this repo now produces it, so the sentence has been withdrawn rather than
  re-derived. What survives: **294 unexplained `calls` edges in the 40-file draw**, of which the
  macro-call, qualified-namespace-path and `ccall`-C-symbol buckets were oracle narrowness agreed in
  advance, and a residue including `adjoint` and `!` read as a callee at
  `julia/JuliaLowering/src/binding_analysis.jl:116` and `:150` that this lane has not looked at.
  **The residue is not separated, so the count above is a floor on what needs reading, not a
  measurement of what is wrong.**
- **An oracle is a second walker over one grammar.** A grammar bug shared by the analyzer and all five
  oracles is invisible to every differential in this file, and nothing in them can see a relationship
  type that neither side derives. Only instrument A and instrument B measure the language.
- **Nothing this lane emits can make a cross-file target resolve, and the reason is one line of shared
  machinery.** `src/ast/parallel-indexer.ts:3393` reduces every emitted target to its leaf name before
  the lookup at `:3500`, so the resolver cannot see a module qualifier, a kind, or a file. Measured
  below: 65.8% of this lane's ambiguous targets are attributed across files by a rule nobody chose, and
  the ceiling on every change this lane could make is 23.1%. This is §8 row 16.

---

# THE AMBIGUITY SPLIT — what the fleet's column counts, and what the reverse walk actually does

Round brief: measure this lane's own ambiguity split, then fix the largest bucket this lane controls. This
section is both halves, and the second half's answer is **no analyzer change was made**, with the
measurement that says why and the condition that would overturn it.

Instrument: `validation/m14/fixtures/julia/ambiguity-split.ts`, lane-owned, drives production `parseFile`,
writes only `--json`. Record: ~~validation/m14/measurements/julia-ambiguity-before.json~~.
Population: 600 of 1,985 admitted files, **stride 3 over `repo/rel` order**, `sampleHash 1c76a52a3ba9c16c`,
corpus `1985 files / 199 repositories`, 10,681 symbols, 70,959 edges, 0 degraded, 0 parse failures.

**The fleet's `ambiguousTargets` column is a floor, and the reason is its own definition.**
`script/m14/incoming-check.ts:176-187` accumulates only the DISTINCT KINDS a name was published under and
`:218` asks `hits.length > 1`. The reverse walk's question is DISTINCT SYMBOLS. On this identical sample:

| | edges | share of ambSym |
|---|---|---|
| `ambSym` — binds to >1 published symbol (the reverse walk's problem) | **19,938** | 100.0% |
| `ambKind` — binds to >1 kind (the fleet's definition, comparable) | **10,331** | 51.8% |
| `ambSymButNotAmbKind` — invisible to the fleet column | **9,607** | 48.2% |

9,607 edges over 965 names collide on **same-kind** duplicates — two `function`s named `main`, two
`property`s named `name` — and read 0 in the fleet's column while being exactly as ambiguous.

### The two instruments reconciled on the SAME 600 files, to the edge

`script/m14/incoming-check.ts` was run on the identical file set — the `sampleList` out of the record, not
a fresh sample — so the two columns are comparable rather than merely related:

```
npx tsx script/m14/incoming-check.ts julia $(python3 -c "… sampleList …")
  incoming check — julia, 600 file(s), 10681 symbols
  degraded parses: 0   parse failures: 0
```

| | `ambiguity-split.ts` | `incoming-check.ts` | difference |
|---|---|---|---|
| symbols | 10,681 | 10,681 | 0 |
| edges | 70,959 | 70,959 | 0 |
| unresolved | **27,735** | **27,735** | **0** |
| ambiguous | **10,828** (`ambKind` 10,331 + 497 self-loops) | 10,828 | 0, once the self-loop arm is named |
| ambiguous, symbol definition | **19,938** | not measured | **9,110 (84.2%)** |

The unresolved column agrees exactly, which is the check that the two instruments are reading the same
population; the ambiguous column agrees exactly once this file's self-loop arm (497) is added, because
`incoming-check.ts:246` counts self-loops and `ambiguity-split.ts` separates them. **So the whole 9,110-edge
difference between the two ambiguous columns is the definition, not the instrument** — and the fleet's
column is the lower one on this sample by 84.2%.

### The brief's row for this lane, per type — and the resolution rate it implies

`validation/m14/measurements/julia-incoming-600.{txt,json}`, measured 2026-10-05 by `script/m14/incoming-check.ts`
on the **same** 600 files this file's own split uses (`sampleHash 1c76a52a3ba9c16c`, width 1, 10,681
symbols). This is the population the fleet-wide table builds at 600 files per lane, so it is directly
comparable to it; the two instruments agree on `unresolved` to the digit and on `ambiguous` once the
497 self-loops `incoming-check` counts and this file separates are named.

| type | fires | edges | distinct targets | ambiguous | unresolved | resolves at both ends |
|---|---|---|---|---|---|---|
| `calls` | yes | 36,988 | 4,220 | 4,857 | 13,500 | 50.4% |
| `uses` | yes | 11,263 | 1,670 | 2,082 | 4,175 | 44.4% |
| `contains` | yes | 4,168 | 3,060 | 863 | 1 | 79.3% |
| `imports` | yes | 879 | 38 | 60 | 557 | 29.8% |
| `references` | yes | 15,038 | 694 | 2,331 | 8,607 | 27.3% |
| `exports` | yes | 996 | 505 | 83 | 439 | 47.6% |
| `extends` | yes | 669 | 83 | 30 | 456 | 27.4% |
| `implements` | **NO** | 0 | 0 | 0 | 0 | n/a — 0 edges |
| `overrides` | **NO** | 0 | 0 | 0 | 0 | n/a — 0 edges |
| `instantiates` | yes | 958 | 563 | 522 | 0 | 45.5% |
| **total** | **8/10** | **70,959** | — | **10,828** | **27,735** | **45.7%** |

Read the last column with the section above it. An edge that is neither ambiguous nor unresolved binds to
exactly one published symbol, so the column is the share of each type the reverse walk can walk without a
rule nobody chose. The two ends of it are both julia facts and neither is a defect on its own:

- `contains` is the best-resolving type at **79.3%**, and it is the only one of the eight with a
  **near-zero unresolved count: 1 edge in 4,168**. That is the signature of an intra-file type whose
  target is the enclosing declaration. Its 863 ambiguous edges are one file declaring the same
  enclosing name under two scopes (`B1`), so they are a scoping question and not a missing declaration.
- `instantiates` resolves at **45.5%** with **0 unresolved** — every one of its 958 targets names
  something this sample published, and 522 of them name it more than once. The ambiguity is
  cross-file/cross-repo (`B3a`), the bucket no analyzer can close.
- `calls` is the largest type (36,988 edges, **52.1%** of all edges) and resolves at **50.4%**. Its
  13,500 unresolved targets are dominated by `Base`/`Core` bindings this 600-file window does not
  contain — the "EXTERNAL vs NEVER INDEXED" split above is the measurement of which is which, and it
  is not a per-type defect list.
- The weakest three are `references` **27.3%**, `extends` **27.4%** and `imports` **29.8%**. All three
  are **outbound by construction** — they name something in another file or another package, so a
  600-file window over 199 repositories is expected to leave most of their targets outside it. The
  brief's rule applies and is the reason they are not reported as defects: an unresolved target naming
  a file outside the window is not a defect.
- `implements` and `overrides` read 0 here. `implements` is the lane's **RULED** type (§ above, 449
  occurrences in 87 files, 0 publishable). `overrides` fires at whole population (3 edges) and is excluded
  at 600 files by **stride arithmetic, not rarity** — the whole-population figure is 9/10 fired.

## The three-way split the brief asked for, and the refinement it needed

Per edge whose target name binds to >1 published symbol, with `hit` the colliding declarations:

| bucket | edges | share | what it is |
|---|---|---|---|
| B1 | 2,180 | 10.9% | one file, >1 enclosing `ownerName` |
| B2 | 9,135 | 45.8% | >1 file of ONE repo declares it |
| B3a | 7,525 | 37.7% | >1 repo declares it independently |
| B3b | 1,098 | 5.5% | one file, one owner, two declarations share a spelling |

**B2 is not one population, and calling it "repairable" was wrong at 9,135.** Split on the colliding set's
owners (all three asserted to sum to `ambSym` at runtime, `exit 2` otherwise):

| fine | edges | share | names | what it is |
|---|---|---|---|---|
| B2a | 2,849 | 14.3% | 85 | >1 file, one repo, every colliding declaration shares ONE non-empty `ownerName` — **one Julia binding with N method definitions**. mean 4.559 declarations, max 20; 1,405 all-`function` (a method table), 1,444 carry a non-`function` kind (`struct X` + `X(…)`, one binding twice) |
| B2b | 2,793 | 14.0% | 121 | >1 file, one repo, **>=2 distinct non-empty `ownerName`s** — the referring file's `using`/`import` set says which module is in scope and the analyzer does not consult it |
| B2c | 3,493 | 17.5% | 167 | >1 file, one repo, every colliding declaration has an EMPTY `ownerName` — no `module` block, so **there is no scope to model** |
| B1x | 892 | 4.5% | 136 | one file, >=2 real module scopes; `ownerName` is on the symbol and absent from the edge |
| B1e | 1,288 | 6.5% | 127 | one file, not >=2 non-empty owners |
| B3a | 7,525 | 37.7% | 217 | >1 repo |
| B3b | 1,098 | 5.5% | 112 | one file, one scope, two same-spelled declarations |

So the addressable-looking half of B2 is **2,793, not 9,135**, and 3,493 of it has no scope anywhere in
the corpus to derive an answer from. B2c is expected to be large rather than surprising: 71.9% of admitted
Julia files declare no `module` at all.

**A second partition, of the same 19,938 edges, asks the question that decides actionability**: does the
REFERRING FILE hold the disambiguating evidence?

| | edges | share |
|---|---|---|
| repairable — the file declares the name under >=2 scopes | **2,740** | 13.7% |
| partial — the file declares it once, under exactly one real scope | **2,572** | 12.9% |
| noScope — the file does not declare it, or declares it with no scope | **14,626** | 73.3% |

## What the PRODUCT does with an ambiguous target — and why the fix is not in this lane

`src/ast/parallel-indexer.ts:2239` is where an emitted target becomes a stored `target_symbol_id`:

```sql
SELECT s.id FROM brain_symbol s … WHERE s.project_id = ? AND s.name = ?
ORDER BY COALESCE(s.is_declaration,0) ASC, (s.file_id = ?) DESC, (f.language = ?) DESC, s.id
LIMIT 1
```

and `:3393` computes the `s.name` it matches from `extractLeaf(targetName)`. Two facts follow, and the
second is the whole finding of this round:

1. **The pick prefers the referring file, then `s.id`** — and `s.id` is `${fileId}:${name}:${line}` compared
   as TEXT, so among same-file candidates the lexicographically smallest LINE wins. Nothing in that ORDER BY
   encodes scope, kind, or the reference site.
2. **`extractLeaf` strips `Owner.name` to `name` before the lookup, so a module-qualified target resolves
   exactly as if the analyzer had emitted the bare name.** A change to what this lane emits cannot reach
   this resolver.

Measured against that ORDER BY, over the same 19,938 edges (third asserted partition):

| arm | edges | share | what the resolver does |
|---|---|---|---|
| **forced** — the file declares the name EXACTLY once | **3,330** | 16.7% | the same-file preference has one candidate; the attribution is right whatever the ORDER BY returns |
| inFileMulti — the file declares it >=2 times (mean 2.856, max 20) | 3,485 | 17.5% | picks among in-file candidates by TEXT-ordered line |
| crossFile — the file declares it 0 times | **13,123** | **65.8%** | picks among 6.911 declarations on average, **max 71**, across files |

**137,784 candidate declarations stand behind 19,938 edges.** Each edge is attributed to one of them, so
**16,608 of 19,938 (83.3%) are attributed arbitrarily today**, and the 3,330 "forced" edges are ambiguous to
`incoming-check` while being correct in the store. A count of ambiguous targets is not a count of wrong
attributions, and this lane's overstates by **3,330 edges (16.7%)**.

## The ceiling of every change this lane could make, computed without making it

The analyzer controls exactly one thing the resolver reads: the SET of published symbols a name can bind to.
So the ceiling of any publication change is computable from the published data, with no analyzer edit —
fourth asserted partition:

| | edges | share |
|---|---|---|
| would bind to exactly 1 symbol if every declaration of one name in one module of one repo published ONE symbol | **4,597** | 23.1% |
| would still bind to >1 — >=2 modules or >=2 repos declare it | **15,341** | **76.9%** |

(kind kept in the binding key instead: 16,975 still ambiguous.) 4,597 edges over 280 distinct names.

**That 23.1% is an UPPER BOUND and it is not free, and this lane did not take it**, for three measured
reasons:

1. **It is wrong for the population that makes it large.** The key is `(repo, ownerName, name)`, and 3,493
   of the collapsible edges (B2c) have an EMPTY `ownerName` in several files of one repo — files that a
   package `include`s into one module, and also files that have nothing to do with each other. Collapsing
   them asserts that two unrelated files' top-level `f` are one binding. A per-file analyzer cannot tell
   those apart, and the doc's B2c row is the measurement of how much of it there is.
2. **It costs the per-method symbol the lane's own `overrides` depends on.** `overrides` targets the METHOD
   symbol and carries `metadata.replacesLine` naming the displaced site; collapsing N methods of one binding
   to one symbol collapses the target of all 3 surviving edges and removes the method site they name.
   `contains` targets move with it, and this file's 308 checked table cells read those figures.
3. **Even taken, it leaves 76.9% ambiguous.** A change that costs method-level identity and moves 23.1% of
   a population is a judgement call for the supervisor, not a silent default for a lane.

**The lever that would move B2b and B1x — emitting `Owner.name` — is measured to move 0.** Not estimated:
read at `:3393`. It is written up as §8 row 16, with the asymmetry that makes it a one-place change:
**the SOURCE path has the exact-spelling step and the TARGET path does not.** `:3430` reads
`nameToSymbol.get(sourceName) ?? nameToSymbol.get(sourceLeaf)`, and `nameToSymbol` was populated at
`:2758-2762` with `${sScope}.${nm}` — so a source spelled `Owner.name` resolves to exactly one symbol. The
target half at `:3500` goes straight to SQL on the leaf. One `nameToSymbol.get(targetName) ??` in front of
it, falling back to today's leaf behaviour, is the whole fix and it is bounded to same-file qualified
targets — which is this lane's `attribInFileMulti` arm (3,485) and `perFileRepairable` arm (2,740).

**The precondition, stated because the fix is not safe on its own: a bare reference is not automatically the
module-level binding.** Inside `module M`, a bare `f` at a site where a local variable `f` is in scope
resolves to the LOCAL. This lane publishes 21,693 corpus-wide local bindings that are deliberately not
symbols, so the shadow check exists — but a `Owner.name` target emitted without it is a fabricated binding,
which is the one mistake this workstream's rules price highest. So the correct order is: shared-machinery
step first, shadow-aware emission second. Neither shipped in this round, and the ambiguous count therefore
did not move: **19,938 before, 19,938 after**, with `incoming-check` on the same 600 files quoted in the
report.

**Overturn condition.** A lane-owned emission change is worth making if and only if
`src/ast/parallel-indexer.ts:3500` gains an exact-spelling target lookup (or the store gains an inbound
edge, which laptop C owns). At that point the falsifiable prediction is: on sampleHash `1c76a52a3ba9c16c`,
the `attribInFileMulti` arm (3,485 edges) moves to zero and `incoming-check`'s `ambiguous` column for
`contains`, `references` and `instantiates` falls by at least the 827 + 1,343 + 357 = 2,527 same-file
multi-declaration edges those three types contribute. **If a shadow-aware qualification shipped without the
shared step, the honest prediction is that no column moves at all** — that is the control, and it is why the
step is the ask.

## The instrument that produced every number above had a width-dependent population — found, priced, and fixed in this lane

`validation/m14/fixtures/julia/ambiguity-split.ts` drove `Promise.all` at
`BB_JULIA_WORKERS ?? 4`. It is a per-file loop, so width only chooses how many `parseFile` calls are
in flight — and **the trap this lane has documented twice in §8 is that a degraded parse is
probabilistic in width**. Measured 2026-10-05 on this file's own sample, same commit, same corpus,
same 600 files (`sampleHash 1c76a52a3ba9c16c`), one arm per width:

| arm | files good | degraded | symbols | edges | `ambSym` | unresolved |
|---|---|---|---|---|---|---|
| **width 1** | **600 / 600** | **0** | **10,681** | **70,959** | **19,938** | **27,735** |
| width 4 | 599 / 600 | 1 | 10,656 | 70,702 | 19,801 | 27,636 |

One file's worth of population — **257 edges, 137 ambiguous targets, 99 unresolved** — depends on
which of two widths the operator happened to leave in the environment. **Every figure in the section
above is the width-1 row**, and a second width-4 run degraded a *different* file
(`julia/stdlib/LibGit2/src/strarray.jl`, against `.../repository.jl` in the first), so the file that
degrades is itself a sample from a distribution: no rate is quoted for it, only the per-arm degraded
count, which is what §8 row 2 already argued for the shared arbiter.

**The committed record was re-derived at width 1 and every number in this file reproduces to the
digit** — ~~validation/m14/measurements/julia-ambiguity-before.json~~, `parseFromCache: false`,
`workerWidth: 1`, `degraded: []`, and `total`/`finePartitionCheck`/`perFilePartitionCheck`/
`attribPartitionCheck`/`dedupPartitionCheck` all byte-identical to the previously committed record.
So the figures were not wrong; the **instrument that produced them did not carry the fact that makes
them reproducible**, and it would have produced a different population silently on any other machine.

Three defects fixed in the lane-owned harness rather than reported, because the file is mine:

1. **The cache key omitted the width.** It was `analyzerHash + sample mtimes`, so a degraded
   width-4 parse was a valid cache hit for a width-1 run — a reduced population would have been
   replayed as a clean claim, and `parseFromCache: true` is not something a reader would interrogate.
   The key now carries the width; verified by two cache entries existing for one sample at two widths.
2. **The artifact did not record the width.** A count whose population depends on a worker count the
   artifact does not carry is not reproducible. `workerWidth` is now a record field and is printed on
   the `parse:` line. This is the same lesson as the fleet's "the census artifact's worker count was
   6, not 2, in four places", paid once here.
3. **A degraded population printed a complete table and exited 0.** All four partitions are asserted
   against `ambSym`, so a degraded population still summed exactly while being one file short of the
   sample: the table looked whole and was not. The harness now ends with a population gate —
   **exit 3**, a `POPULATION NOT CLEAN` banner naming each degraded file, and the
   `population clean: N/N files at width W` line printed **only** when it is true. `--allow-degraded`
   publishes the reduced population without erasing the evidence.

**The gate has a deterministic regression test**, which it could not have had before: the condition
it tests is probabilistic, so `validation/m14/fixtures/julia/ambiguity-split-population-gate.ts` drives
`BB_JULIA_FAULT_INJECT=N` — a hook that forces N sampled files degraded and **bypasses the cache in
both directions**, so a faulted parse can neither be replayed nor poison a real record. The probe
asserts 10 properties over a 24-file sample (seconds): a degraded population exits 3 and not 0; the
banner prints and the `population clean` line does not; the degraded file is named in the artifact and
the artifact records that it was faulted; `--allow-degraded` exits 0 with the degraded list still
present; and a clean run after a faulted run parses fresh with an empty degraded list.

```
bun run validation/m14/fixtures/julia/ambiguity-split-population-gate.ts
  10 of 10 checks hold — exit 0
```

It caught a real defect while being written: its own P4 arm asserted that a *faulted* subprocess
returned a clean record, because it passed the injection variable into the run it was checking for
cleanliness — an inherited environment variable making a faulted run stand in for a measured one,
which is the exact failure P4 exists to detect. Fixed by having the probe's `run()` unset the variable
unless the call asks for it.

**The shared-machinery half of this is §8 rows 2, 13 and 14, and this is the lane-side statement of
what a fix there looks like**: an instrument that measures a population must (a) key any cache on
every parameter that changes the population, (b) record the parameters in the artifact, and (c) fail
rather than print a whole-population table over a population it knows is short. The shared
`ontology-coverage-gate.ts` has all three defects at once, which is why its own output can be
`emitted 9/10` on one run and `emitted 0/10` on the next with no line on screen saying which
population either run measured.

## Fixability — CORPUS EXHAUSTED, rate NOT saturated (corrected 2026-12-14)

Measured with `validation/second-lanes/instrument/saturation.ts` over `bb_tests/repositories/julia`,
re-run by the lead and **independently re-verified 2026-12-14** (`validation/second-lanes/julia/c4-reverification.txt`):

```
julia @  300 files · substantive  71,575 · fixable 56.5%
julia @  600 files · substantive 119,343 · fixable 59.2%
julia @  941 files · substantive 157,990 · fixable 56.3%   <- the WHOLE corpus
```

**The recorded "1,200" and "2,400" windows were both the entire corpus.** The corpus is **941** regular
`.jl` files; `walk()` in `resolution-census.ts:40-50` stops at `cap`, so any window above 941 returns the
same 941 files. The census has always printed this — its own trailing line reads *"WINDOW: 941 files
sampled of the corpus"*. **Identical population at 1,200 and 2,400 is therefore arithmetic, not evidence**:
asking for the whole corpus twice cannot produce two different populations. `saturation.ts:83-84` accepts
that as saturation via its `sameEdges` disjunct, which makes the gate's pass here circular.

Run on windows that are actually distinct, the rate is **not** stable, and the gate says so:

```
$ npx tsx validation/second-lanes/instrument/saturation.ts julia <corpus> 2 --windows=600,941
julia: UNSATURATED — 59.2% @600 vs 56.3% @941 (2.9pt apart).
  The rate moves with the sample size, so it describes the WINDOW, not the language.
  Quote neither; widen the window until two readings agree.
EXIT 1
```

The 2.9pt is **non-monotonic** (56.5 → 59.2 → 56.3), so it is not noise around a converged value; it is
cross-file/absent reclassification still in progress (the ABSENT-OR-EXTERNAL bucket is still growing at
941: 11,783 @300 → 14,291 at full corpus). Contrast the lane's own positive control, erlang: 69.6 → 69.1 →
70.8 across a population that more than **doubled**, a 1.7pt spread. That is what saturating looks like.

**What is quotable, with disclosure:** julia emits **168,585** relationships over its 941-file corpus;
**59.0%** carry a target naming a declaration the corpus contains (**56.3%** excluding `contains`, which
resolves by construction). This is a **lower bound on what a resolver could reach over a fixed, disclosed
corpus** — not a coverage number, not a sampling estimate, and **not criterion 4** (see the measurement
state table at the top of this page).

## Gates re-run on current shared machinery, 2026-10-05

Every number this file publishes was re-derived on this date, on this commit, against the corpus the
router selects now — 1,985 admitted files across 14 projects. Nothing in this table is quoted from an
earlier run.

| gate | command | result |
|---|---|---|
| this file's own table cells | `doc-tables-check.ts --json validation/second-lanes/julia/census.json` | **PASS — 312 cells, 0 mismatches, exit 0**; census clean, 1,985 of 1,985 analysed, 0 degraded |
| what FIRES, whole population | `firing-check.ts --files 2000 julia` | **9/10 fired, 235,878 edges, 1,985/1,985 files, 0 degraded** — `calls,uses,contains,imports,references,exports,extends,overrides,instantiates` |
| what FIRES, 120-file stride | `firing-check.ts --files 120 julia` | **8/10 fired, 14,263 edges, 120/120 files, 0 degraded** — the missing type is `overrides`, excluded by stride arithmetic, not by rarity |
| the arbiter, resumed run | `ontology-coverage-gate.ts julia` | **FAILS AS A MEASUREMENT — prints `emitted 0/10`, zero edges, exit 1.** §8 row 14 |
| the arbiter, `--fresh` | `ontology-coverage-gate.ts julia --fresh` | **re-run 2026-10-05 later the same day: exits 0 — `emitted 9/10, ruled-sound 1, FALSIFIED 0, ruled-without-justification 0`, `1985/1985 files (100.0%) newly walked 1985, resumed 0`, no [BB-PARSE-ERR], no [BB-HANG]**, and its nine per-type counts equal `firing-check` and the scope oracle to the edge (table above). The earlier `[BB-PARSE-ERR] Graphs.jl/test/core.jl` + [BB-HANG] death in this cell did NOT reproduce; the arm is width 8 and width 8 is measured to degrade 8 files per 7,940 parses, so one clean run is one draw from a probabilistic trap and not a fix |
| unfreed trees, two arms | `tree-lifetime-probe.ts` | **PROCESS property** — retain 1,928 of 1,985 files throw by pass 3 (first at cumulative parse 4,028), free 0 of 1,985 over the same 5,955 parses; RSS 587→649 MB vs 124→78 MB |
| the two fixed walkers that publish numbers | `shared-filter-cost.ts` | **re-run after the fix, 1,985 of 1,985 analysed: 236,084 emitted, 235,878 kept, 206 deleted, 123 by the character class alone, 52 of those naming a published symbol — every figure identical to §8 row 9**, and the per-type buckets identical (`contains` 50, `calls` 37+35+4+16, `uses` 18, `exports` 2) |
| | `import-export-differential.ts` | **re-run after the fix, 1,985 of 1,985 at width 4, threw 0, degraded 0: `imports` 3,374 of 3,382 covered = 99.8%, `exports` 2,793 of 2,797 = 99.9% — identical to the published figures**, so the leak had not reached either walker and is still a leak |
| | `import-export-shapes.ts` | not re-run; its population is a stride sample, and no number downstream of it is published in this file |
| the arbiter's mechanism, 1 s | `arbiter-resume-probe.ts` | **REPRODUCED** — run 1: 9/10 and 54 edges; run 2: 0/10 and 0 edges with `partial` false. Exits 1 if the shared gate is fixed |
| INCOMING, 5 pinned files | `incoming-check.ts julia <the 5 files named above>` | 375 symbols, **0 degraded, 0 parse failures**; 240 declarations named, 92 of 375 orphans, **8 ambiguous names**; all ten type rows reproduce |
| the `implements` ruling | `ruled-probe-check.ts` | **MATCH — 449 occurrences in 87 files**, equal to `publishedCount`/`publishedFiles` inside the ruling |
| `overrides` differential | `overrides-differential.ts` | **COVERED 3, MISSING 0, UNEXPLAINED 0, 100.0%**; both sides 3 edges in 3 files, 0 threw, 0 bombs fired |
| per-label oracle, deterministic | `direct-oracle-check.ts --files 40` | 2,478 truth / 2,068 comparable / 188 missing / 410 unexplained = **83.5% covered**; `calls` 75.8%, `uses` 98.9%, `references` 88.0%, `contains` 86.8%, `extends` 57.1%, `instantiates` 73.1%, `overrides` 100.0% |
| the ambiguity split, re-derived | `ambiguity-split.ts --json …` at `BB_JULIA_WORKERS=1` | **exit 0**, `600/600 files at width 1, 0 degraded, 0 threw`; `total` and all four partition checks byte-identical to the committed record |
| the ambiguity split at width 4 | same, `BB_JULIA_WORKERS=4` | **exit 3** — `POPULATION NOT CLEAN`, degraded `.../strarray.jl`; the arm above |
| its population gate, 10 properties | `ambiguity-split-population-gate.ts` | **10 of 10 hold, exit 0** — 24-file sample, `BB_JULIA_FAULT_INJECT=2` |
| fixture lane | `run-fixtures.ts --lang julia` | **5 pass, 0 fail**; a scoped run writes no canonical artifact |
| mutants | `mutation-check.ts --all` | **33 killed, 0 survived, of 33** |
| type check | `npx tsc --noEmit` | **0 errors naming a julia file** |
| no regex (shared M12 gate) | `verify-regex-census.ts` | **PASSED** — 4 census entries, 0 missing, 0 stale, 0 unclassified, 0 mislocated. **julia has no entry, so this is not evidence about this lane** — see below |

**The M12 regex gate passing is not a julia result, and it will not be presented as one.**
`verify-regex-census.ts` reports 4 census entries and no `julia` among them, so the shared gate tests
nothing in this lane. This lane's "no regex" property is instead held structurally — the analyzer's
text handling is `validation/m14/fixtures/julia/text-util.ts`, a character-level scanner with its own
fixtures, and the analyzer's own node-type claims are checked against the 149 node types the grammar
actually produces. **A shared gate that passes while containing no entry for the lane is a gap in the
gate, not a clean bill for the analyzer**, and it is reported as §8 row 15.

# Shared-file changes this lane needs (§8 — reported, not applied)

Consolidated here so a reader does not have to reconstruct the list from nine scattered mentions.
Each row states file, location, what it must do, and why, so it can be applied without re-deriving
anything. Ordered by what blocks the most measurement. **None of these is a julia-analyzer change**,
which is why none of them is in this lane's commits.

| # | file | location | what it must do | why |
|---|---|---|---|---|
| 1 | `src/ast/engine.ts` | `:1441-1447` | wrap `parser.parse(content)` in `try`/`finally` so `clearTimeout(parseBomb)` runs on the throwing path too | a throwing parse orphans a 120 s `process.exit(1)` bomb. Measured: 10,797 armed / 10,794 cleared / **3 never cleared**, one per parse error, 2 observed fires. Any language's census can lose its last 2 minutes of work, and any lane scored by a gate loses the gate's verdict table |
| 2 | `script/m14/ontology-coverage-gate.ts` | `:240` | ~~drop the 8-wide `Promise.all` to width 4~~ **PREMISE FALSIFIED — do not apply as written.** The ask rested on "width 1 and 4 degraded 0 times in 4,800 parses", and width 4 is not clean. Replace the ask with: **drive the gate's walk sequentially (width 1), or disarm the engine's 120 s `parseBomb` before the wasm catch — there is no width between 1 and 4 that has been measured clean.** | Measured on the full admitted population, 2 interleaved rounds per arm, twice: **width 1 → 0 degraded in 7,940 parses; width 4 → 4 in 7,940; width 8 → 8 in 7,940.** Width 1 is the only configuration with no degraded file in 9,940 parses across three full runs. Dropping to width 4 would leave a configuration measured to fail, and with #1 unfixed one degraded file still costs the gate its exit code. The trap is PROBABILISTIC, so no rate is quoted for it; what is quoted is the per-arm degraded count, and the earlier "width 4 is clean" reading is withdrawn — it came from stride samples that contained 1 of the 6 known width-4 failures (see § width 4 is not clean) |
| 3 | `script/m14/differential.ts` | after `:44`, after `:22863`, beside `:23212-23223` | the three lines that import `deriveJuliaOverridesTruth`, push its rows for `lang === "julia"`, and add `"overrides"` to the F5 label allowlist for julia — **and the same three for `deriveJuliaImportsTruth` / `deriveJuliaExportsTruth`** | clears the last DERIVATION findings this lane cannot clear itself. All three oracles exist (`julia-overrides.ts`, `julia-imports.ts`, `julia-exports.ts`), agree 3/3, 99.8% and 99.9% when run, and are in no gate. This is the WHOLE remaining §8 ask for julia's DERIVATION debt: three oracles, no wiring |
| 4 | `script/m14/differential.ts` | `:457-469` in `script/m14/verify-doc-truth-emissions.ts` | drop the `continue` that skips the first body row of a claim table | `parseClaimTable` never compares the first row, so a lane whose table leads with a relationship type cannot fail that gate for it. julia reads `UNDOCUMENTED [julia] calls` while `calls` is its largest emitted type. Same shape reported against `kotlin.md` |
| 5 | ~~`script/m14/oracles/` + `differential.ts`~~ **DONE 2026-10-04, lane-owned** | new `julia-imports.ts`, `julia-exports.ts` | independent derivations of "this file imports that module" and "this module exports that binding", sharing no rule with `importTargets()` / `exportableName()` | **the lane wrote both files** — `script/m14/oracles/` turned out not to be off-limits, and the previous version of this row asserted it was. They agree 99.8% and 99.9% with the analyzer, and writing them found a 38%-missing-edge defect and 4 fabricated edges. **What is still needed is only the `differential.ts` half of row 3**, applied to both |
| 6 | `src/ast/language-detection.ts` / arbiter repo config | `LANG_REPOS_SECOND`-style list at `:370-377` | allow a third and subsequent corpus project per language | 3 clone attempts fail from this network (`timholyford/Revise.jl`, `stevehie/StructTypes.jl`, `JuliaMath/Distributions.jl` all return "Repository not found"), so the corpus cannot be widened past 14 projects from inside the lane. No `Revise.jl` means no `eval`-heavy project; no `Distributions.jl`/`StatsBase` means the parametric numeric tower is under-sampled — and the `implements` ruling is measured on 14 projects, not the ecosystem |
| 7 | `src/ast/engine.ts` | `:1442` | report a hang and continue, or at minimum name the file it is about to abandon, instead of `process.exit(1)` | a single slow file ends any run that touches it. Distinct from #1: #1 is a bomb that should never have been armed, this is the policy for one that legitimately is |
| 8 | `validation/m12/` harness | `script/m12/measure-analyzer.ts` | create ~~validation/m12/fixtures/julia~~ so the shared M12 timing harness can time this lane | julia is absent from `script/m60/analyzer-complexity-gate.ts` (44 lanes, no julia row), from `validation/m60/analyzer-budget-register.json`, and ~~validation/m12/results/julia-complexity.json~~ does not exist. **There is therefore no budgeted lane for this lane to regress**, which is why the payload/latency question in this file is answered by a lane-owned envelope measurement instead |
| 9 | **`src/ast/pool-worker.ts`** | **`:654`** | **do not delete a well-formed relationship target because it contains `<` or `>`. `/[{}`<>\n\r\t]/.test(leaf)` blocks HTML-ish garbage and also every comparison/shift operator and every generic parameter name.** | **measured for julia by `validation/m14/fixtures/julia/shared-filter-cost.ts`: 206 relationships deleted over 1,985 files, of which 123 are deleted by this character class ALONE on a well-formed target and 52 of those name a symbol the analyzer published in the same file. Per type: `contains` 50 (every `struct Foo{T}` containment — `FPVector{T<:FP}`, `StaticMatrixLike{T}`, `Base.:<`), `calls` 53, `uses` 18 (`<`, `<=`, `(<<)`, `(>>)`), `exports` 2 (`<:` in `julia/base/boot.jl` and `julia/base/exports.jl`). It costs every lane whose language has `<`/`>` operators or generic parameters, and this is the first measurement of it. A narrow fix is to keep blocking a leaf that has no identifier content and admit one that does** |
| 10 | `src/ast/engine.ts` | `:133-137` | key the core-wasm temp path by pid + randomness the way the language path already is, or write a sibling temp file and `rename()` it into place | the path is `path.join(tmpDir, "bb-ts-core.wasm")` — a FIXED name, no pid, no random — and `writeFileSync` truncates before it writes. Measured: 234 short reads of 456,463 over 24 rounds, with the file observed at **0 bytes**; a truncated module yields the arbiter's exact error class. On Linux `os.tmpdir()` and the literal `"/tmp"` in that loop are one path. This is the wasm temp-path trap this lane already recorded as FIXED for grammar wasm; the core module was left behind, so the fix is half-applied and the arbiter dies before it prints for a third reason |
| 11 | `script/m14/differential.ts` | the 40-file scoped sample picker (`--repo X --sample N`) | **print the sample-selection rule next to the hash, and keep the hash stable across a corpus that has not changed** | measured on an unchanged corpus — the five pinned incoming-check files still carry 2026-09-30 mtimes, census still 1,985 admitted — `--repo julia --sample 40` moved from `hash=3ced448db031430c` to `hash=ecef1a0f0244ce6f` between 2026-10-04 runs on shared machinery this lane does not own, and `MISSING` moved 131 -> 42 with it. **A third run on 2026-10-04 read `hash=3ced448db031430c` and `MISSING=131` again — back to the first value, so the movement is NOT a one-way drift and the hash is not a monotone function of shared-machinery state.** A reader comparing hashes would see "changed, changed back" and could not tell whether anything was stable in between. The run is deterministic, so nothing announces a change at all except a reader who compares hashes. Every lane doc that quotes a scoped figure is now stale or was already, and none of them can tell which without diffing a hash. This is the same defect as §7 (a fixed-name shared temp file observed at 0 bytes): a shared path whose identity is implicit |
| 12 | `script/m14/verify-honesty.ts` | the artifact-freshness rule (the check that prints "declared input(s) changed since <sha> — regenerate") | **make the freshness rule able to say WHICH inputs changed and whether the artifact is stale because of a real edit or because the rule compares against a base that moved** — and stop it flagging every artifact unconditionally | measured 2026-10-04: the gate reports **26 failures** and its own last line is `freshness rule flags every artifact — it cannot distinguish current from stale`. Six of the failures are `M14.0.F1`–`F9` "declared input(s) changed" (F2 names 2,395; F6 1,091; F3 1,051; F4 646; F8 133; F9 70; F1 64; F7 61), and a rule that fires on all of them carries no information — a lane cannot tell a real regression from a base that moved under it. **None of the 26 is a julia file**, so nothing in this lane's verdicts is affected; the other findings are banned-term hits in other lanes' fixtures (`c`, `clean`, `csharp`, `html`, `sql`) and in shared `validation/m14/results/*.json`. The banned-term half of the gate works and is not what this row is about |
| 13 | **`script/m14/ontology-coverage-gate.ts`** | **`:274`, and the per-type tally that consumes each worker result** | **count `fallback: true` from `parseFile` and print `files ANALYSED: N of M admitted` beside the verdict table, the way `validation/m14/fixtures/julia/census.ts` does; do not `continue` past a degraded file silently** | **measured 2026-10-05, the first run of this gate at its own configured width against the corpus this lane now has.** The gate drives 8 concurrent `parseFile` calls and has **no** degraded-file accounting: `grep -n "fallback\|degraded\|BB-PARSE-ERR" script/m14/ontology-coverage-gate.ts` returns nothing. Its run printed `[BB-PARSE-ERR] … LibGit2/src/utils.jl` and `[BB-HANG] … utils.jl — exiting`, then printed `corpus: 1985 admitted files` and a complete ten-row table — and that table was **32 relationships short** of the clean census (`calls` 122,129 vs 122,150; `uses` 37,083 vs 37,087; `references` 50,143 vs 50,150; the other six types identical). **A verifier's own totals were over a population one file smaller than the number it printed, with nothing on screen saying so.** The same gate at 8-wide on 2026-10-04 reported `fallback: 0`, so a reader has two runs of this gate disagreeing by 32 edges and no way to tell which population either measured. This is a **verifier** defect and not a census defect: the arbiter is what the fleet reads, and its per-type `EMITTED` counts get quoted as whole-population figures |
| 14 | **`script/m14/ontology-coverage-gate.ts`** | **`:304-319`, and the table that consumes `observed` at `:472-503`** | **persist the per-type tally in the checkpoint beside the paths, not only the paths. Or: force `--fresh` whenever `walkStats.walked === 0 && walkStats.alreadyDone > 0`. Or minimally: print `ABORTING — a resumed run measures nothing` and exit non-zero, because a reader cannot be left with a table that is a function of a file's prior contents** | **measured 2026-10-05, and this is the largest defect this lane has found in the arbiter.** The gate accumulates `observed` inside the walk's `run` callback (`:307-318`) and `script/m14/resumable-walk.ts:134-138` SKIPS every index whose id is already in the checkpoint. So on any run after the first, `run` is never called, `observed` stays empty, and all ten rows take the `obs && obs.n > 0` false branch. **Three runs, same commit, same 1,985-file corpus, same `parseFile`:** run 1 with no checkpoint printed `emitted 9/10 … calls 122,150 …` and exited 0; run 2 with a complete checkpoint printed `emitted 0/10`, zero edges, every row `NOT EMITTED`, and **exit 1**; run 3 with `--fresh` printed `[BB-PARSE-ERR] … Graphs.jl/test/core.jl`, `[BB-HANG] … core.jl — exiting`, **exit 1**. **`walkStats.partial` is `false` on run 2**, because `walked + alreadyDone === count`, so the one line whose stated job is to disclose an incomplete population discloses a complete one: `walk: 1985/1985 files (100.0%) newly walked 0, resumed 1985`. The comment above the walk says *\"A resumed or partial walk produces the SAME edge counts as a complete one … so without this line a 99% walk reports identically to a 100% one\"* — the line was added for exactly this, and it reports 100.0% for a walk that read zero files. `firing-check` disagrees and is independent of the checkpoint: **9/10 fired, 235,878 edges, 1,985/1,985 files, 0 degraded**, sequential. **This makes the block quoted at the top of this file a FIRST-RUN-ONLY artifact**, which is why it cannot be re-verified by re-running the command the reader is told to run. `validation/m14/fixtures/julia/arbiter-resume-probe.ts` reproduces the mechanism in under a second against the shared `resumableWalk` (run 1 → 9/10 and 54 edges; run 2 → 0/10 and 0 edges, `partial` false) and **exits 1 if the shared gate is fixed**, so this row can be withdrawn rather than left standing. The checkpoint is gitignored (`validation/m14/measurements/walk-*.txt`), so every lane that has run the gate twice since the checkpoint landed reads `0/10 emitted` |
| 15 | `script/m12/verify-regex-census.ts` | the census's language list / the `analyzer-complexity` input set | **add a `julia` entry so the shared NO REGEX gate has something to test in this lane** | the gate **PASSES** on this lane today and that is vacuous: it reports `census entries: 4` and julia is not one of them, so a lane that had regex everywhere would pass it identically. julia has no entry for the same reason it has no row in `script/m60/analyzer-complexity-gate.ts` and no ~~validation/m12/fixtures/julia~~ (§8 row 8) — the shared M12 harness was never extended to this lane. The lane's own substitute is the **46 node-type claims / 0 unknown** check in the L2 section, which is an AST-walk and not a regex census |
| 17 | **`script/m14/verify-honesty.ts`** | **`:40-62`** — `collectProse` + the `BANNED` loop, and the unconditional `pass("banned-vocabulary lint …")` at `:62`** | **two changes, and the first is the urgent one: (a) derive the lint's own verdict from the number of findings instead of calling `pass()` unconditionally; (b) distinguish a harvested identifier from a prose claim — scan the artifact's prose, or exempt a declared set of data fields — and report the finding COUNT rather than the first match per pattern** | **measured 2026-10-05, and this lane is one of the artifacts it fails.** The lint reads every `.md`/`.json` under `validation/m14/` plus `docs/*M14*` as **raw bytes** and applies the prose word-boundary regexes, with exactly two hardcoded filename exemptions (`:56-57`) and no way to mark a span as data. So an artifact that records **corpus-harvested identifiers** fails the lint for containing them: this lane's `julia-ambiguity-before.json` holds **10 occurrences**, every one a real harvested binding — `complete` (`julia/base/stat.jl:313`, `complete = true`) and `incomplete_tag` (`Base.incomplete_tag()`) — and they are reported as **ONE** finding, because `text.match(re)` at `:58` keeps only the first match per pattern per file. The same class appears in `validation/m14/results/archive/fsharp-shape-census.json` (`identifier "Completed"`) and `declaration-forms.expectation.json` (`analysisVersion: 12.0.0-clean-ast-complete`), while `csharp/field-initializer-read.expectation.json` is a **genuine prose violation** (`so a perfect analyzer passes every fi…`) and the `grammar-pins.json` hits are quoted third-party README text and a code excerpt. **So the lint is neither wholly false-positive nor wholly true-positive, and adding seven more filenames to the exemption list would not fix that — it needs the data/prose distinction.** Urgent half: at `:62` the `pass(...)` call is reached whether `fail()` fired 0 times or 11, so this run printed **11 `HONESTY-GATE FAIL: banned term` lines and then `ok   banned-vocabulary lint over validation/m14 + M14 docs` for the same check** — a reader scanning per-check verdicts reads the lint as passing. **This lane does not strip the identifiers to satisfy it:** the names are the evidence, and renaming them would leave a correct-looking artifact that no longer records what was measured. This lane's gate count is therefore 1 known, understood, and declared |

| 16 | **`src/ast/parallel-indexer.ts`** | **`:3500`, in front of `resolveTargetStmt` (`:2239`); the alias map is built at `:2758-2762`** | **give the TARGET half the exact-spelling lookup the SOURCE half already has at `:3430` — `nameToSymbol.get(targetName) ??` in front of the SQL, falling back to today's `targetLeaf` when it misses. One clause, same-file only (`nameToSymbol` is built from the current file's `result.symbols`), so it cannot reach a cross-file target and cannot make an edge that resolves today stop resolving** | **measured 2026-10-05, and it is the reason no julia-side fix can move an ambiguous target.** `extractLeaf` at `:3393` reduces every emitted target to its leaf BEFORE the `:3500` lookup, so a module-qualified target resolves exactly as if the bare name had been emitted: qualification moves the store by zero. The asymmetry is one line apart in the same loop — `:3430` reads `nameToSymbol.get(sourceName) ?? nameToSymbol.get(sourceLeaf)` and `nameToSymbol` holds `${sScope}.${nm}` for every symbol with a scope (`:2758`), so an elixir-style `Scope.name` source resolves to exactly one symbol, while the target half of the same loop goes straight to SQL on the leaf. Population it would reach on this lane, measured on 600 files (`sampleHash 1c76a52a3ba9c16c`): the **3,485 `attribInFileMulti` edges** whose referring file declares the target name >=2 times — `contains` 827, `references` 1,343, `instantiates` 357, `calls` 246, `uses` 665, `exports` 33, `extends` 14 — today attributed by TEXT-ordered line inside `s.id`. The 13,123 `attribCrossFile` edges are out of reach of any same-file step and need laptop C's inbound edge. **Precondition for the lane half:** emitting `Owner.name` for a BARE reference is only correct when no local binding shadows the name at that site (this lane has 21,693 deliberately unpublished local bindings), so the shared step must land before a shadow-aware emission, not after |
| 19 | **`script/m14/ontology-coverage-gate.ts`** | **`:500-502` (`const basis`) and `:386-390` (`rulingFor`'s tiebreak)** | **two changes. (a) `basis` must not choose the instrument-B sentence when the type has no table entry: when `ruled` is `undefined` print `no probe was run for this type` instead of `the construct occurs 0x on the parse tree`, or gate the sentence on `treeHits.get(t)` actually existing. (b) `rulingFor` must not cite a decision that merely mentions the type as a bare word: require the type to appear in the decision's own `types`/`resolution` subject position, or have the spec decisions carry the type they rule on as a field rather than leaving it to be found by regex over prose** | **measured 2026-10-05, two runs of the same command on the same commit and corpus minutes apart. The resumed run prints `extends RULED-SOUND … the construct occurs 0x on the parse tree. Written ruling: script/m14/spec/julia-completeness.json#JUL-D2`, and both halves of that line are text rather than measurement: `treeHits` is populated only from table entries that declare instrument B (`:337-346`), so no probe ran for `extends` and the `0` is a format string; and `#JUL-D2` is the `implements` decision per this lane's own `script/m14/julia-ruled.ts:47-51`, reached because `:389`'s tiebreak regex `/ontology|emits|excluded|type/i` matches any decision that discusses the ontology. The number named in (a) is the exact number that would falsify the ruling, so a verdict line carries a fabricated 0 in the position a reader trusts. Neither is julia-specific: both fire for every lane whose table does not cover a non-emitted type, which is most of them**

## An unfreed tree is a measurement that shrinks with the parse count, and four lane walkers did it

~~validation/m14/measurements/julia-scope-oracle-whole-corpus.json~~ recorded
`closure.scanFailures.closure.parseThrew: 105`, every example `Aborted(). Build with -sASSERTIONS
for more info.`, every example a `julia/test/*.jl` file — the largest in the corpus. Two readings
were available and the record could not separate them: **105 files julia's grammar rejects**, or
**105 files the process could not parse by then**. The second was never excluded, because the run
that produced the record had already walked 600 files through `parseFile` before the closure scan
began, and because the record carries `admittedFiles: 1985` in the same object as the 105 with
nothing connecting them.

`validation/m14/fixtures/julia/tree-lifetime-probe.ts` decides it: two arms, **one process each**,
three passes over all 1,985 admitted files, the arms differing in one call.

| arm | pass 1 | pass 2 | pass 3 | files that threw | RSS pass 1 → 3 |
|---|---|---|---|---|---|
| **retain** (no `tree.delete()`) | 1,985 parsed, 0 threw | 1,985 parsed, 0 threw | 57 parsed, **1,928 threw** | 1,928 of 1,985 | 587 → 649 MB |
| **free** (`tree.delete()` after the walk) | 1,985 parsed, 0 threw | 1,985 parsed, 0 threw | 1,985 parsed, 0 threw | **0 of 1,985** | 124 → 78 MB |

The first arm's first throw is cumulative parse **4,028 of 5,955**. 1,928 files parse in one arm and
throw in the other, so the failure travels with the process and not with the file. RSS moved 587 →
649 MB while failures went 0 → 1,928, so the exhaustion is **inside the wasm module's linear memory**
and not in the host heap — it does not appear as memory pressure, cannot be tuned away from outside
the module, and is invisible to any instrument that reports only a throw count.

**One process per arm is load-bearing, and the version that got it wrong is recorded in the probe's
header.** Both arms in one process: `retain` threw `Aborted()` on 1,928 files, then `free` threw
`memory access out of bounds` on 1,985 — a pair that reads as "freeing the tree is worse" and is
really "the second arm inherited a corpse", because a wasm trap leaves the module's memory unusable.

### Four lane-owned walkers, and the one that was already right

| fixture | freed before this commit | how the leak reached a published number |
|---|---|---|
| `validation/m14/fixtures/julia/scope-oracle.ts` (`scanFile`) | no | the closure arm lost 89 of 1,985 files and reported it as a scan failure |
| `validation/m14/fixtures/julia/import-export-differential.ts` | no | its `continue` inside the label loop needed a `finally`, not a statement after the loop |
| `validation/m14/fixtures/julia/import-export-shapes.ts` | no | whole sample parsed in one process |
| `validation/m14/fixtures/julia/shared-filter-cost.ts` | no | a throw there is a silent `continue`, so the leak would have surfaced only as a smaller `analysed` count |
| `validation/m14/fixtures/julia/census.ts` | **yes, both arms** | — |

`census.ts` already released its trees, which is why it reported **1,985 of 1,985 analysed, 0
degraded, 0 unreadable** while the scope oracle, leaking the same way over the same corpus, was
losing files. Two instruments over one corpus disagreeing about population is the signal; neither
number was wrong about its own arithmetic.

### The closure arm, re-measured — like for like, same command, same corpus

> **Historical (2026-10-05 scope-oracle record).** The tables in this subsection measured the
> then-current 941-file / 1,985-file **emission** population with the scope-oracle walker; they are
> kept as the record of the closure-arm leak fix and are **superseded as the lane's current
> measurement state** by the 2026-12-15 store-binding oracle and census at the top of this page
> (242,181 edges, 171,216 resolved, 17,648 decided / 103 wrong / 0.584% — `CRITERION4-STORE.md`,
> `oracle-julia-store.out.txt`). The leak-cost finding (46 ceiling edges out of 180,144 = 0.026%)
> stands as measured history.

| quantity | before | after |
|---|---|---|
| admitted files scanned | **1,896 of 1,985** | **1,985 of 1,985** |
| scan failures (read / parse threw / null tree) | 89 threw | **0 / 0 / 0** |
| include sites over the corpus | 1,023 | **1,034** |
| include targets resolved | 1,003 | **1,014** |
| files with an owner module at full closure | 601 | **602** |
| top-level-site edges (the denominator) | 179,986 | **180,144** |
| **CEILING** — top-level-site edges in a file that gains an owner | 80,421 | **80,579 (44.7%)** |
| arms julia decides | 13,762 | **13,791** |

The leak was real and its numeric cost was **46 ceiling edges out of 180,144 — 0.026%**. The previous
record *understated* the ceiling rather than inventing it. That is the finding, and it is worth
stating plainly rather than dressing up: the numbers a reader would have quoted survived a defect
that a reader could not see.

### Attribution accuracy on the whole population, with the clean scan

Of the **13,791** edges whose target julia itself resolves to exactly one declaration, the store
attributes **9,575 correctly and 4,216 (30.6%) to a different declaration**. Per type, from
`perType` in the same record:

| type | edges | ambiguous | decided | right | wrong | wrong % of decided | shadow-capable | wrong + shadow |
|---|---|---|---|---|---|---|---|---|
| `calls` | 122,150 | 69,706 | 5,996 | 3,294 | 2,702 | **45.1%** | 3,960 | 1,726 |
| `uses` | 37,087 | 20,886 | 3,139 | 2,342 | 797 | **25.4%** | 2,157 | 421 |
| `contains` | 14,299 | 7,802 | 2,728 | 2,686 | 42 | **1.5%** | 1,123 | 22 |
| `imports` | 3,386 | 1,166 | 166 | 40 | 126 | **75.9%** | 1 | 1 |
| `references` | 50,150 | 24,873 | 1,361 | 879 | 482 | **35.4%** | 723 | 184 |
| `exports` | 2,795 | 1,012 | 276 | 231 | 45 | **16.3%** | 2 | 0 |
| `extends` | 2,580 | 759 | 53 | 37 | 16 | **30.2%** | 3 | 1 |
| `overrides` | 3 | 3 | 3 | 3 | 0 | **0.0%** | 3 | 0 |
| `instantiates` | 3,428 | 2,105 | 69 | 63 | 6 | **8.7%** | 44 | 0 |
| `implements` | 0 | 0 | 0 | — | — | — | 0 | 0 |
| **TOTAL** | **235,878** | **128,312** | **13,791** | **9,575** | **4,216** | **30.6%** | **8,016** | **2,355** |

`imports` is the worst rate on the smallest decided population (166), so it is the row most likely to
move; `contains` is the best (42 of 2,728) because containment's target is usually in the same file
as the edge. The gap is **124,096 edges the language does not decide** and the store therefore cannot
be shown wrong on — ambiguity is not wrongness, and the two columns are reported separately for that
reason.

**One correction, carried forward rather than edited away.** The commit that re-measured this record
quoted `calls` as "3,294 wrong of 7,298" and `references` as "879 wrong of 2,240". Both are wrong: the
harness's console table labelled its third column `decided` when it printed
`arms.viaIncludeUnique + arms.viaIncludeViaUsing`, and its fourth `right` when it printed `decided`.
Reading the mislabelled columns produced 3,294 (`calls`' **right**) over a denominator that is no
column at all. The true figures are `calls` **2,702 wrong of 5,996 decided** and `references`
**482 wrong of 1,361 decided**, as tabulated above. The header now names `viaIncl` and `decided` for
those two columns. A table whose header does not name the quantity under it is the cheapest defect in
this file to carry and the most expensive to read.

### The arbiter now exits 0 for this lane on `--fresh`, and the same command without it exits 1

Both runs below are this commit, this corpus, minutes apart, `npx tsx script/m14/ontology-coverage-gate.ts julia`:

| invocation | walk line | verdict table | exit |
|---|---|---|---|
| `--fresh` | `1985/1985 files (100.0%)  newly walked 1985, resumed 0` | **emitted 9/10, ruled-sound 1, FALSIFIED 0, ruled-without-justification 0** — `implements` RULED-SOUND on instrument A, the other nine EMITTED | **0** |
| no flag | `1985/1985 files (100.0%)  newly walked 0, resumed 1985` | **emitted 0/10**, seven rows `RULED-UNJUSTIFIED`, exit 1 | **1** |

§8 row 14 is therefore confirmed live on today's shared machinery, and row 14's `--fresh` DEATH did
not reproduce: the run above walked all 1,985 with no `[BB-PARSE-ERR]` and no `[BB-HANG]`, having died
on 2026-10-05 with both. The gate drives width 8 (`:305`) and this lane has measured width 8 degrading
8 files per 7,940 parses (§ width 1 is not clean), so one clean `--fresh` is one draw from a
probabilistic trap and not a fix. Both facts are reported because the alternative — quoting today's
exit 0 as though the arbiter were reliable — is the claim this file exists to prevent.

The `--fresh` per-type counts are the third independent agreement in this programme, to the edge:

| type | arbiter `--fresh` | `firing-check --files 2000` | scope oracle `--whole-corpus` |
|---|---|---|---|
| `calls` | 122,150 | 122,150 | 122,150 |
| `uses` | 37,087 | 37,087 | 37,087 |
| `contains` | 14,299 | 14,299 | 14,299 |
| `imports` | 3,386 | 3,386 | 3,386 |
| `references` | 50,150 | 50,150 | 50,150 |
| `exports` | 2,795 | 2,795 | 2,795 |
| `extends` | 2,580 | 2,580 | 2,580 |
| `overrides` | 3 | 3 | 3 |
| `instantiates` | 3,428 | 3,428 | 3,428 |
| **total** | **235,878** | **235,878** | **235,878** |

Three instruments that share no accumulator — the arbiter's `observed` map, `firing-check`, and the
scope oracle's own walk — produce the same nine numbers and the same total over the same 1,985 files.

### Two more defects in the resumed run's verdict lines, both about text that is not a measurement

The resumed table is not merely wrong about the counts. Two of its sentences assert measurements that
were never taken, and both are in the line a reader takes as the verdict:

1. **`extends` and `overrides` are reported `RULED-SOUND` on the basis `the construct occurs 0x on the
   parse tree`, and no probe for either ever ran.** `basis` at `:500-502` picks the instrument-B
   sentence whenever the type has no entry in the lane's ruling table, because the `else` branch is
   reached whenever `ruled?.instrument !== "A:grammar-inventory"` — which includes `ruled === undefined`.
   `treeHits` is populated only from table entries that declare instrument B (`:337-346`), so for
   these two types `hit` is `undefined` and the count in that sentence is the literal `0` in a format
   string. **A verifier's verdict line currently states a corpus count it did not measure**, and the
   count it names is the one number that would have falsified the ruling.
2. **`extends`'s written ruling is cited as `script/m14/spec/julia-completeness.json#JUL-D2`, which
   this lane's own `script/m14/julia-ruled.ts:47-51` identifies as the `implements` decision.**
   `rulingFor` at `:386-390` accepts the first `status: RULED` decision whose body mentions the type
   as a bare word and then applies the tiebreak `/ontology|emits|excluded|type/i` to that same body —
   so a decision about `implements` that happens to discuss the ontology is cited as the ruling for
   `extends`. The gate reads a ruling for a type it never measured, from a decision about another type.

Neither is julia-specific: both fire for every lane whose table does not cover a non-emitted type.
This is §8 row 19.

### The same shape in 49 other files, and where it does NOT occur

The leak is a property of *instrument* code, not of the product. Both production paths free their
trees: `src/ast/engine.ts:1972-1980` deletes in a `finally` at the end of `parseFile`, and
`src/ast/safety-primitives.ts:408-419` does the same in `parseForSafety`, which is the only caller
of `ASTEngine.parseTree` — the one entry point that deliberately hands the tree back undeleted
(`engine.ts:1508`, "the caller owns `tree.delete()`"). So nothing a user of the product sees is
affected, and `firing-check`'s 1,985-of-1,985 clean population is consistent with that.

Across `validation/m14/fixtures/` and `script/m14/` (excluding `script/m14/tmp/`), **122 files call a
tree-sitter parse and 49 of them never call `.delete`** — 25 in `script/m14/` (13 of them
`verify-*.ts` gates), 24 under `validation/m14/fixtures/` across 9 lanes. **This is a candidate list,
not 49 leaks**: it is a textual test for one call, it cannot see a `finally` reached through a helper,
and two of the 49 (`script/m14/resumable-walk.ts`, `script/m14/run-fixtures.ts`) are false positives
whose only match is `parseInt(`/`JSON.parse(`. What turns a candidate into a measurement is
`tree-lifetime-probe.ts`, which is why it exists as a runnable instrument rather than as a lint.

**The one row worth acting on first is `script/m14/verify-corpus-census.ts`**, because it publishes
numbers and is shared. At `:220` it parses without freeing and without a `try`, and at `:239` it
reports `filesScanned: files.length` — the number of files it was *offered*, while two `continue`s
at `:218` and `:219` (unreadable file, over 800 KB) reduce the population actually parsed. At its
default `CENSUS_FILES = 60` per language (`:36`) the leak cannot bite: the exhaustion measured above
needs more than **4,000 cumulative parses in one process** (first throw at 4,028 of 5,955), and each
language gets its own `P()` parser at `:208`. Run with `--files 4000` for one language it would
throw `Aborted()` mid-loop and take the whole verifier down with no verdict, rather than reporting the
reduced population.

---

## JD-C6 — builtin/intrinsic externality, the fix that closes criterion 6

**The defect.** Julia's GAP was a **missing external claim**, not a resolution failure. A call to a
`Base`/`Core` intrinsic (`throw`, `isa`, `getfield`, `setfield!`, `Core._import`, …) names a function
julia loads into every program before project code runs, so no project can DECLARE it — it can only
import it. Those rows could never bind, and the analyzer never said so, so they read as unresolved.

**The measurement.** `validation/second-lanes/julia/oracle-julia-store.out.txt` reports the GAP
sample's largest class as exactly `julia builtin / intrinsic / Core-fn` (6 of 13 sampled rows:
`throw`, `isa`, `getfield`, `setfield!`, `Core._import`), with C-foreign `jl_*` second at 4. The same
shape and the same opportunity as erlang's ER-D51 (1,706 rows).

**The fix**, in `src/ast/real-julia-analyzer.ts`: a closed `BUILTIN_CALLABLES` vocabulary, a
`declaredCallNames` pre-pass, and a gated stamp writing `isExternalTarget: true` +
`externalReason: "julia-builtin-intrinsic"` + `languageNamespacePolicy: "strict-absent"`. Two
conditions, both load-bearing: the name is in julia's prelude, AND this file does not declare it.

**The control**, and why the fix is not a blanket rule: Julia permits a legal shadow
(`throw(x) = error("local")`), and on that day the file's own declaration must win. A fix that
stamped every builtin-shaped name would file that shadow as external — the false-externality error
this programme refuses.

**Criterion-6 evidence** — `validation/second-lanes/julia/verify-builtin-claims.ts`, three checks:

| run | what changed | exit |
|---|---|---|
| GREEN | fix in place | **0** |
| RED | `builtinCall` stamp reverted | **1** ((a) 0 claimed · (c) sibling unclaimed) |
| GREEN | fix restored | **0** |
| RED | `!declaredCallNames.has(callee)` guard deleted | **1** ((b) `throw`/`isa` claimed despite local declaration) |

Population on a 400-file window of the staged corpus: **778** builtin call rows, **729 claimed
(93.7%)**. The 49 unclaimed are the control working (a file declares the name) plus
`isForeignCall`/`isCtor` precedence.

**The claim IS in the store (superseding the earlier "store predates the fix" note).** The store at
`.tmp-julia/projects/1367a55298f0f06802ee7d4d2c39fdc7483318a0/brain.db` has mtime `2026-12-15
11:16:51`, **after** the JD-C6 fix commit `3cf450d4f` (`2026-12-15 05:31:17`), and it carries
**4,887** `julia-builtin-intrinsic` rows in total: 4,077 symbol-scoped with NULL target + 244
file-level with NULL target (= **4,321** unresolved externals counted in the denominator's
`external` column), plus **409** symbol-bound and **157** file-bound rows restored to a project
declaration by the `strict-absent` contradiction path (`restoredBy:
"strict-absent-contradicted-by-project-declaration"`, `bindingBasis: "strict-absent-restored-r2"` —
`typeof` 307, `rethrow` 252, `hasfield` 7). The live partition line reflects it:
`242,181 = 171,216 + 4,718 + 51,921 + 5 + 14,321` (the lead's earlier pre-JD-C6 store read
`external 5284 + GAP 14321` with `resolved 215,791`). Nothing here re-indexed the store; the store
was re-indexed by the lead before this round.

## Evidence pointers

Every path below was existence-checked (`test -e`) on 2026-12-02 before it was cited. A path that is
**struck through** was cited by this page in an earlier round and **never committed** —
`git log --all -- <path>` returns nothing for it, so it is superseded rather than deleted, and the
measurement it stood for is carried by an artifact in this list that does exist.

- Fixtures: `validation/m14/fixtures/julia` — 11 `.jl` fixtures with `.expectation.json` beside each,
  authored from Julia semantics **before** the analyzer ran
- Fixture lane command: `validation/m14/fixtures/julia/mutation-check.ts` (mutation harness) and
  `script/m14/run-fixtures.ts` (the suite). Expectations are re-read by
  `validation/m14/fixtures/julia/doc-tables-check.ts`
- Mutants: `script/m60/julia-mutants.ts` — **33 mutants**, driven by `script/m14/mutate-analyzer.ts`
  (`--lang julia`). Measured 2026-12-02: **33 caught, 0 survived** (the record's summary line says
  all 33 were caught; an earlier note here read 32 and was a transcription slip)
- Oracles: `script/m14/oracles` — nine lane-owned Julia oracles (`julia-calls`, `julia-refs`,
  `julia-contains`, `julia-type-edges`, `julia-imports`, `julia-exports`, `julia-overrides`,
  `julia-decorates`, `julia-part-of`), each written from Julia's own rule and sharing no rule table,
  key set or resolver with the analyzer
- Whole-population census (symbols, per-type edges, true distinct-file counts, zero-symbol files,
  fallback/throw counts): `validation/m14/measurements/julia-extended-census.json` — 1,985 admitted
  files, 38,155 symbols, 238,065 relationships, `filesToFallback: 0`, `parseFileThrows: 0`,
  `degradedFiles: []`, 365 files with zero symbols
- Grammar inventory read from the live parser (245 ids, 224 unique names, 106 named types):
  `validation/m14/measurements/julia-grammar-nodes.json`
- Whole-corpus construct census (node-type occurrence, the `<:` and `render(...)` nearest-construct
  counts): `validation/m14/fixtures/julia/measurements/census-whole-corpus-2026-10-09.txt`
- Coverage contract and the `renders`/`mixes_in`/`implements` rulings with their walked ladders:
  `script/m14/spec/julia-completeness.json` (`coverage.implemented`, `coverage.excluded`)
- The lane instrument, and the authoritative per-type transcription this page's resolution numbers are
  read from: `validation/m14/instruments/julia/incoming-declaration.json`
  (records `meta.analyzerDigest` = `sha256:1b7dff329df8a328`, the first 16 hex of the analyzer's
  sha256, re-recorded 2026-12-02; 14 types, edges summing to 241,349)
- Fleet roll-up that also carries the 241,349 total: `validation/m14/results/inbound-fleet.json`
- Grammar validity differential against Julia 1.11.3's own parser (`Meta.parseall`):
  `validation/m12/results/julia-differential.json` — `totals` reads **772 clean of 949 compared**,
  **177 files Julia accepts that tree-sitter rejects**, 0 files Julia rejects that tree-sitter accepts,
  agreement **81.35%** (966 tracked, 17 non-Julia IR dumps skipped, not sampled). Its scope line says outright that it
  is a grammar-validity differential and **not** a symbol or relationship differential
- Envelope basis: `validation/m60/results/julia-envelope-baseline.json` (key `36cef2786b320821:400`)
- Grammar source and pin: `grammars/tree-sitter-julia` — the vendored, patched grammar; its patch
  history and the prebuilt-baseline failure counts are in `grammars/tree-sitter-julia/PIN.md`
- Corpus target: `validation/m12/corpus-manifest.json` (`julia` row: `julia@6391263(sparse,clean)`)
- Docs: this file

**Cited but never committed, and struck through above rather than silently dropped.**
`~~validation/m14/measurements/julia-gate-whole-2026-10-28c.json~~` (the whole-population arm — its
per-type rows are superseded by the instrument above and by
`validation/m14/measurements/julia-extended-census.json`),
`~~validation/m14/measurements/julia-direct-oracle-whole-2026-10-28g.txt~~` (the direct-oracle record),
`~~validation/m14/measurements/julia-ambiguity-before.json~~`,
`~~validation/m14/measurements/julia-scope-oracle-whole-corpus.json~~`,
`~~validation/m12/fixtures/julia~~`, `~~validation/m12/ground-truth/julia.json~~`,
`~~validation/m12/results/julia-complexity.json~~`, `~~src/node-types.json~~`, `~~src/scanner.c~~`.
`git log --all --` returns nothing for all nine. The node-types/scanner citations pointed at a
per-grammar source layout this repository does not use: the grammar is vendored under
`grammars/tree-sitter-julia`, and its scanner is **built into the wasm** rather than checked in as
`~~src/scanner.c~~`, so the lane is pinnable from `grammars/tree-sitter-julia` and its `PIN.md`.

## Issue

**M12 closure: julia is not in the M12 issue ledger and this page does not invent a number for it.**
Two artifacts disagree and the disagreement is recorded rather than resolved by assertion:
`docs/M12-FINAL-AUDIT.md` lists M12.01–M12.47 with an issue number and a commit for each, and it
contains **no julia row at all**; `docs/data/m12-final-audit.json` likewise records `41` advertised
languages and **no `julia` entry** in `perAnalyzerEvidence`. Against that,
`validation/m12/corpus-manifest.json` **does** carry a `julia` row with `status: "measured"`, a pinned
revision (`63912639992190c6f56ad13286f292186513ab19`), 941 tracked files, and the fixture/mutant
counts it previously recorded (3 fixtures / 40 facts / 16 mutants / 16 caught). So the lane has M12 *evidence*
without an M12 *ticket*, and any issue number written here would be a fabrication of the same class
this page exists to record.

What **is** verified and re-measured on 2026-12-02:

- the M12 evidence artifacts for this lane are the corpus row above and
  `validation/m12/results/julia-differential.json` (grammar validity only — **not** a symbol or
  relationship differential, and this page does not claim one);
- **there is no hand-authored M12 ground truth** (`~~validation/m12/ground-truth/julia.json~~` was never
  committed), and relationship ground truth in this lane is **lane-owned and deterministic**: nine
  oracles under `script/m14/oracles`, driven on both sides by
  `validation/m14/fixtures/julia/direct-oracle-check.ts`;
- the fixture suite is **13 fixtures, 13 pass, 0 fail** and **33 mutants, 33 caught, 0 survived**
  (`script/m60/julia-mutants.ts`), both re-run for this page;
- there is **no budgeted complexity lane** to regress: julia is absent from
  `script/m60/analyzer-complexity-gate.ts` and from
  `validation/m60/analyzer-budget-register.json`, which is why the payload/latency question in this
  page is answered by the lane-owned envelope measurement instead
  (`validation/m14/fixtures/julia/envelope.ts`, basis
  `validation/m60/results/julia-envelope-baseline.json`).

**The one debt this section records and does not paper over:** the M12 ledger gap above is
verifier-owned. This lane cannot edit `docs/data/m12-final-audit.json` or `docs/M12-FINAL-AUDIT.md`
without changing a shared release artifact other lanes are measured against, so the gap is stated with
the exact query that shows it (`grep -c julia docs/M12-FINAL-AUDIT.md` → `0`) rather than closed.
