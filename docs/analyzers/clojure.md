# clojure.md — the Clojure lane (.clj / .cljc / .cljs / .edn)

- **Analyzer:** `src/ast/real-clojure-analyzer.ts`
- **Grammar:** `wasm/tree-sitter-clojure.wasm` (`sha256 90f8866b74d04e1643ed73cce25720c732df2aaa38b45da9dcc773bae8181c27`, the
  `@yogthos/tree-sitter-clojure` 0.0.14 lineage; 35 named node types. The registry serves the same bytes —
  `validation/m14/measurements/clojure-grammar-binding.json`, `…/clojure-grammar-nodes.json`)
- **Routing:** `.clj` / `.cljc` / `.cljs` / `.edn` → `language-detection.ts` → `engine.ts getAnalyzer` → `RealClojureAnalyzer`
- **Declaration spec:** `CLOJURE_DECLARATION_SPEC` in `src/ast/project-index.ts` (the CLOJURE region). The analyzer and the spec read
  a form's head and a symbol's name by the **same two shared functions** (`clojureExecutionHead`, `clojureSymName`), imported — never
  copied. A second copy would be a second instrument, and this lane has paid for that defect class twice.
- **Spec / rulings:** `script/m14/spec/clojure-completeness.json` carries CLJ-D1 … CLJ-D29, CLJ-M60/EX2/EX3 and the
  two measured 2026-11-29 decisions CLJ-D80/D81; **CLJ-D30 … CLJ-D79 are stated at their sites in the analyzer**
  (each ruling comment carries its construct, its measurement and the arm it was measured on). The table below is
  the readable index of all of them.
- **Fixtures:** `validation/m14/fixtures/clojure/` — **90** expectation files, all passing · **mutants 114/114 caught**
  (`BB_CORPUS_ROOT=… bun run script/m14/mutate-analyzer.ts --lang clojure`)
- **Lane instruments:** `script/m14/clojure-*.ts` (20), `script/m14/clojure/` (resolution census, bare-class census)
- **State page:** `validation/m14/verification/CLOJURE-STATE.md`
- **Arm (the numbers below):** `validation/m14/measurements/clojure-gate-correctness-2026-11-29.txt`
- **Correctness (the second measurement, and the one that answers "is it RIGHT"):**
  `script/m14/clojure/false-resolution-census.ts` + `script/m14/clojure/edge-truth-audit.ts`, gated by
  `script/m14/clojure/correctness-ratchet.ts` — **485 wrong-bound rows · 1 audited violation**

## Language

- Analyzer file: `src/ast/real-clojure-analyzer.ts` (**5,131** lines at this HEAD, measured `wc -l` 2026-12-15)
- Parser: `@yogthos/tree-sitter-clojure` 0.0.14 (WASM, via project pipeline `engine.ts resolveWasm`; `wasm/tree-sitter-clojure.wasm` + `~/.bb/wasm` cache)
- Language detection: extensions `.clj` / `.cljc` / `.cljs` → `language-detection.ts`
- Wired in: `engine.ts getAnalyzer` → `RealClojureAnalyzer`
- Review record: `reviews/clojure/deep-review-2026-09-28.md` · rulings: `script/m14/spec/clojure-completeness.json` (CLJ-D1…D29)

**Grammar provenance (M12.04):** the previously wired `tree-sitter-clojure` 0.4.0 failed on
128/141 corpus files because it could not parse `^Type` type hints and `^{:meta}` metadata maps.
Upgraded to `@yogthos/tree-sitter-clojure` 0.0.14, which parses the whole corpus with zero
errors. Its vocabulary is field-rich: every parenthesized form is `list_lit` with `value:`
children; a symbol is `sym_lit` carrying structured `name:` (`sym_name`) and optional
`namespace:` (`sym_ns`) fields; metadata is `meta_lit`; vectors/maps/keywords are
`vec_lit`/`map_lit`/`kwd_lit`; `#(...)` is `anon_fn_lit`. There are **no interop or
qualified_symbol nodes** — dotted names (`com.example.foo`) and constructor idioms (`Date.`,
`->ClojureService`) are single `sym_lit` nodes. **The analyzer is zero-regex** (see below).

## The population every number on this page is measured over

**646 admitted files in 3 repositories** (`clj-kondo` 503 · `clojure` 142 · `nvim-treesitter` 1) over the corpus root the checkout
carries (`bb_tests/repositories`), extensions `.clj,.cljs,.cljc,.edn` — *the router's own set* — 0 files over the 1 MiB cap, 0 parse
failures. The **`.edn` files emit nothing by contract** (CLJ-EX3: data is data), so the arm's per-type counts equal a `.clj`-only run's.

```
BB_CORPUS_ROOT=<corpus-root>/bb_tests/repositories \
  npx tsx script/m14/incoming-gate.ts clojure clj,cljs,cljc,edn 646
```

A rate is a statement about a population and an analyzer digest; both are printed by that command and recorded in the arm file. The
previous block on this page cited the *symlink farm* (`$PWD/.corpus`), which does not exist in this worktree — a population nobody
reading this repository can re-walk. It was replaced rather than amended.

## The two derived facts

### `CLOJURE_CORE_BUILTINS` — the clojure.core surface (CLJ-D17, re-derived 2026-11-29)

A bare head that names a **clojure.core var** is a call to the *language*, not to a symbol of the indexed program, so no `calls` edge
is emitted. The set is **725 names = 655 derived + 70 declared extras**, and it is *derived*, not remembered:
`script/m49/verify-clj-core-list.ts` parses `clojure/clojure`'s own `src/clj/clojure/*.clj` with the pinned wasm, keeps the files
whose `ns`/`in-ns` is `clojure.core` / `clojure.core.protocols` / `clojure.core.reducers`, keeps **top-level** def-family forms, and
drops whatever the analyzer's own privacy rule calls private. It fails in both directions (`MISSING`, `UNDECLARED`, `STALE-EXTRA`).

**CLJ-D79 (2026-11-29): `defmulti` IS A DEFINING HEAD.** A multimethod is a var, and nine core multimethods were invisible to the
derivation for as long as `defmulti` was not in its head set — so `print-method` (40 rows, the largest residual `calls` target in the
lane), `print-dup`, `list-provider`, `table-model`, `get-child`, `get-child-count`, `is-leaf`, `assert-expr`, `use-fixtures` were
published as calls to project symbols. The derivation now reads `defmulti`; the shipped constant gained the two that are clojure.core
(`print-dup`, `print-method`), and the gate passes with **0 MISSING / 0 UNDECLARED / 0 STALE-EXTRA**.

### `isAnonArgShorthand` — the anonymous-argument shorthands (CLJ-D20)

`%`, `%1`…`%N`, `%&` are parameter references, never callees. This was the lane's last regex (`/^%(\d+|&)?$/`); it is a character scan
now and `script/m14/tmp/clj-regex-equiv.ts` proves the equivalence over 187,678 symbol nodes plus a 42-case adversarial battery
(**0 mismatches**).

## The vocabulary: 11 applicable, 3 ruled — and why

| value | verdict | measurement |
|---|---|---|
| `calls` `uses` `contains` `imports` `references` `exports` `extends` `implements` `overrides` `instantiates` | **EMITTED** and measured | per-type rows in the arm, below |
| `renders` | **EMITTED** (CLJ-R1), 0 corpus rows **by measurement** | 900 keyword-led vectors, 159 carrying a bare symbol child, **0** naming a same-file callable (`clojure-extended-types-census.json`); the emission site is proven by `fixtures/clojure/renders-component.clj` and is RED-able (`script/m14/clojure-renders-mutation.ts`, 2/2 mutants caught) |
| `decorates` | **RULED OUT** — passive metadata is not an applied callable | 3,013 metadata carriers, 83 map-metadata sites name a symbol, **0** name an applied callable |
| `mixes_in` | **RULED OUT** — the language has no mixin composition | 84 protocol-extension sites *declare conformance* (already `implements`), 0 composition sites |
| `part_of` | **RULED OUT** — no part construct | 0 part declarations against 588 `ns` forms / 89 require-use-import / 34 `load` forms |

`validation/m14/measurements/clojure-census-whole.json` is the absolute census behind those cells (all 14 values, whole population).
The coverage gate reads this lane as **`clojure yes 11 11 3`** with **0 block problems**, and `renders`' zero is *counted* (a stated
zero with a population and a doability study), not silently absent.

## Supported constructs

- Namespace declaration with `require`/`use`/`import`/`require-macros` clauses, reader-conditional
  clauses, and prefix lists — `Service.clj`, `prefix-require`, `cljc-aliases`, `lib-rules`
- `defprotocol` / `definterface` with method signatures, **including members named like core
  functions** (`alength`, `identity`, `key`, `count`) — `proto-members`
- `defrecord` / `deftype` with fields, protocol implementation, docstring before the fields
  vector, and method bodies; `^:private` honoured — `proto-members`, `record-doc`
- Constructor idioms `(->ClojureService prefix)`, `(Date. …)`, `(new java.util.Date …)`,
  and Clojure 1.12 record/class literals `#Foo[…]`, `#pkg.Rec{…}` — `ctors`, `tagged-ctors`
- `defmulti` + `defmethod`, including the 1.12 docstring form — `defmethod-forms`
- `(declare a b)` — a Variable per name, with `isForwardDeclaration`, no export — `lib-rules`
- `letfn` local functions, with the shadow ranges that make their names shadow correctly
- Threading macros `-> ->> some-> some->> cond-> cond->> doto as->` with thread-adjusted arity
  and bare-symbol steps — `threading`
- A file with **two `(ns …)` forms**: alias table and refer table are both per-namespace, and the
  refer table is **positional**, so a call before the second `ns` resolves against the first
  clause and a call after it does not — `two-namespaces`
- `s/def` / `s/fdef`, with an auto-resolved `::kw` name qualified against the current namespace
  (`:my.ns/kw`) — `two-namespaces`
- Qualified library calls through an alias, including a name that itself contains a slash
  (`h2x//`) — `qualified-names`
- Interop member/field access → Uses, never calls — `Negative.clj`, `dotdot`
- Anonymous function shorthand `#(f a b)`, whose head is the anon node's first named child —
  `anon-fn-calls`, `anon-shorthand`
- Framework/pattern detection is AST-driven from require forms plus structural patterns
  (Protocol Polymorphism, Multimethods, Threading, HOF, STM, Lazy Evaluation, Java Interop,
  Metaprogramming)

## Unsupported / explicit-unknown constructs

- **`defmethod` override family** (documented non-goal): source and target share one var identity.
- **`^Type` / `^{:meta}` metadata** parses cleanly, is never walked as code, and never leaks into
  a name; it is read only for `:private`.
- **Multi-arity parameter structure**: arity clauses are merged by name (W23-c, registered).
- **`:refer :all`**: names a whole library, so there is no name list to read and no individual
  name to register; the import row carries `["*"]`, which is the honest whole-lib reading.
- **`:rename` inside a quoted top-level directive** is read by the same code path as the ns-clause
  form, but is not separately pinned.
- **`promote`/`demote` and other reader-level directives** are data.

## Relationship ontology — how each type is produced and resolved

| type | emitted from | target spelling (2026-11-29) | confidence |
|---|---|---|---|
| `calls` | a bare non-core head under an active function, a thread step, or a `#(…)` head. `isCoreCallSuppressed(name,pos)` is the ONE gate: the file's own var at that point (order-aware shadow ranges), or an `:refer`/`:only`/`:rename`d name, defeats the core list. **A call to a LOCAL binding is spelled `<caller>\u0000<name>` with `metadata.localBinding`** (CLJ-D73) | `ns/fn` when qualified by an alias, `lib/fn` when `:refer`red, bare otherwise; a binding per the family separator | 0.9 |
| `uses` | instance interop `(.method obj)` / `(.-field obj)`, the **dot form** `(. target (method args))` (CLJ-D74), and static interop `Class/.member`, `Class./member`, `Class/member` (CLJ-D71) | the MEMBER name (a Java method is not a var), plus a second edge naming the CLASS (`java.lang.String`, `java.io.File`) via the file's import table and the `java.lang` closed list (CLJ-D70) | 0.7 / 0.8 |
| `contains` | owner → owned symbol by `ownerName`, post-loop, deduped; a forward declaration is not a containment; **and the owner must be a name this file declares** — CLJ-D93 withdrew `nil`, CLJ-D98 withdraws every foreign-type container from `extend-type`/`extend-protocol` (`contains-undeclared-container`) | member name | 1.0 |
| `imports` | `ns` `:require`/`:use`/`:import`/`:require-macros` clauses **and** the top-level directive forms — `[lib :as a]`, `[lib :refer [a b]]`, `[lib :only (a b)]`, `[lib :rename {old new}]`, bare libs, prefix lists (vec and paren), `(:import (pkg Cls…))`, `:as-alias` (alias only, no dependency edge) | the libspec | 1.0 |
| `references` | libspec targets and the namespace of a qualified call (`isLibraryDep`); a self-require is a lexical no-op | the namespace | 0.9 / 0.8 |
| `exports` | ns-level public Function/Variable/Class/Interface/Module symbols, deduped by **(namespace, name, kind)** — a file with two `ns` forms exports each namespace's names (CLJ-D64/D69); no `(declare …)`, no spec a definition displaces | **the exported name's own identity, `ns/name`** (CLJ-IN1b) | 1.0 |
| `extends` | `(proxy [Super Ifaces] …)` and `gen-class`/`gen-interface` `:extends` (top-level and the `ns` clause) | the class identity | 0.8 |
| `implements` | `defrecord`/`deftype` protocol symbols after the fields vector (interleaved protocols included), `reify`, `extend-type`, `extend-protocol` (types incl. `nil`), `proxy`, `gen-class`. **A DOTTED class from this file's `:import` table is claimed external** (`externalReason: clojure-imported-class` — CLJ-D99); a BARE one is not | the protocol/class identity | 0.85 |
| `overrides` | (1) a **redefinition** of one ns-level name, grouped per reader-conditional; (2) a **protocol-method implementation** whose protocol the same file declares | **`<qualifier>/<method>`** on BOTH ends — `clj.core.PushbackReader/unread -> clj.core.IPushbackReader/unread` (CLJ-D61); a FOREIGN type keeps its written qualifier (CLJ-D62) | 1.0 |
| `instantiates` | `(->Class …)`, `(Class. …)`, `(new Class …)`, `#Class[…]` / `#pkg.Rec{…}`, and **`(map->Rec …)`** (CLJ-D72); the dotted-import external claim is CLJ-D99's, the same as `implements` | the class identity (`java.util.Date`, `java.lang.String`, `ns/Rec`) | 0.8 |

### What changed in the last wave, and the number each change moved

Every row below is an *analyzer* change with a *measured* effect on the arm (`clojure-gate-arm-A-baseline-2026-11-29.txt` →
`clojure-gate-d76fix-2026-11-29.txt`). The fleet's baseline for the same 3-repo population was **5,388 ambiguous/unresolved of 43,334
edges**; the same population now reads **470 ambiguous + 2,768 unresolved of 43,589**, of which **1,044 rows are local bindings** the
lane now *spells correctly* and **8,413 are external claims the project verifies**.

**AND THE NUMBER THE GATE CANNOT SEE.** Resolution is not correctness: a row can bind and still name a declaration the file's scope
cannot reach. Two instruments measure that over the same population, and a ratchet gates them
(`script/m14/clojure/correctness-ratchet.ts`: down is a pass, equal is a pass, **up fails** — verified by planting a baseline and watching
it exit 1). First measurement: **1,325 wrong-bound rows · 703 audited violations**. Now: **485** (calls 447 · implements 1 ·
references 37) and **1** (+383 rows the auditor cannot decide per file, reported and never charged).

| ruling | what it fixed | effect |
|---|---|---|
| CLJ-D61 | `overrides` published `Owner.member` with a **dot** — a name no symbol answers. Both ends are now the language's `<qualifier>/<method>` | 86 unresolved override rows → resolved; `overrides` 40/128 resolved → **140/144** |
| CLJ-IN1b | `exports` published the leaf, so two namespaces exporting one name read ambiguous; the target is the exported **identity** (`ns/name`) | `exports` ambiguous 69 → **96 of 4,585** (the rest are genuinely one namespace name declared by several corpus files) |
| CLJ-D70 | a bare class name was published as written (`instantiates Date`); the file's `:import` table and a closed `java.lang` list now give the class its package, which the `languageNamespace` claim verifies | `instantiates` 469 unresolved → **26**; `extends` 25 → **10**; `implements` 49 → **2** |
| CLJ-D71 | `Class/member` (no dot) fell through to `calls`, naming a var nobody declares; the **alias table** decides, and an upper-case non-alias prefix is a class → `uses` member + `uses` class | 350 dangling `calls` → 0; `calls` unresolved 1,836 → **180** |
| CLJ-D74 | `(. target (method args))` — the canonical instance interop — walked its `(method …)` child as a **call** (`calls -> visitCode`, `-> loadThis`, `-> getMethod`, …) | ~90 dangling `calls` → `uses` |
| CLJ-D73 | a call to a parameter/`let` binding was published as a call to a bare name no project declares; it is now the family's **binding spelling** (`<caller>\u0000<name>`, `localBinding: true`) | **980 rows** into the `bindOK` channel, `calls` ambiguous 690 → **242** |
| CLJ-D75 | a `(declare x)` the file later defines made **two** declarations of one var, so every bare call to it read ambiguous | `print-method`-style ambiguity gone; `calls` amb 242 (was 690) |
| CLJ-D76 | `thrown?` / `thrown-with-msg?` (and the two `assert-expr` operators a corpus with its own test helpers adds) are `is` **operators**, not vars | 315 fabricated `calls` rows → 0 |
| CLJ-D79 | `print-method`/`print-dup` were missing from the derived core surface | 40 dangling `calls` rows → 0 |
| CLJ-D64/D69 | a file with two `ns`/`in-ns` forms exported only the last namespace's names | 7+ exports rows restored |
| CLJ-D67 | `(s/fdef str/starts-with? …)` annotated **another** namespace's var, published as this file's spec/export | 2 foreign exports removed |
| CLJ-D68 | `(deftest)` with no name minted `test_<row>` and **exported** it | placeholder row removed |
| CLJ-D65 | `isPublishableName` rejected `#` anywhere, dropping a legal var — `(defn f2:+><->!#%&*|b [x] x)` in clojure's own test suite | 1 missing export restored |
| CLJ-D62 | an implementation of a FOREIGN type was scoped to this namespace (`ns.String/close`, a type the file does not declare) | `overrides`/`contains` identities truthful |
| CLJ-D66 | the override join took the FIRST named protocol rather than the one that **declares the method**, dropping real overrides | 2+ rows restored (cljs reader types) |
| CLJ-D77 | `gen-class :annotations` descriptors walked as code (`calls -> WebServiceRef`) | 12 rows → 0 |
| CLJ-D63 | a `reify`'s arity overloads read as **redefinitions** of a non-existent var | 8 fabricated `overrides` → 0 |

| CLJ-D76 (second half) | the operator head was skipped by `continue`, so the whole form left the walk — the exception body's own call (`boom`) was LOST. The head is now skipped and the arguments walked | **+109 real edges recovered** (calls +45 · uses +22 · contains +41): 66 resolve, 20 land on names the corpus declares twice or nowhere, 20 verify external, 3 are bindings. Pinned in both directions by `fixtures/clojure/assert-operators` |
| CLJ-D80 | cross-file protocol overrides, built and **withdrawn**: alias/refer/import resolution of the protocol's namespace produced `overrides 144 → 386` with **+10 resolved, +73 extOK and +159 unresolved** (third-party protocol namespaces no claim reaches) | 10 rows bought with 159. The ruling now stands on the arm, not on prose |
| CLJ-D81 | class-grain `:import` edges, **ruled out** with the population priced: 470 class rows = 406 language-root (claimed, free) · 6 project-declared (the cross-language capability, in full) · 58 third-party (added unresolved) | 6 links for 58 residual rows; the class identity is still published wherever the file USES the class (CLJ-D70) |

### The correctness wave (CLJ-D82 … CLJ-D97), and why each one is a LANGUAGE fact

| ruling | the fact the analyzer had wrong | measured |
|---|---|---|
| CLJ-D82 | a qualified defining macro (`s/defrecord`, `potemkin/defprotocol`) defines what the core spelling defines | 6 sites; 18 `instantiates` rows named an unpublished cluster |
| CLJ-D83 | `(import-vars [ns a b])` declares those names **here** | the whole clj-kondo rewrite-clj tree; the largest source of foreign-bound calls |
| CLJ-D84 | destructuring is **nested** — `(for [[n f m] xs] (f m))`, `[[a b]]` params, `{:keys [x y]}` | **1,026 calls** published against strangers' vars |
| CLJ-D85 | a method implementation's param vector binds locals; clojure.test's `are` binds its template names | 12 rows |
| CLJ-D86 | a static member is a member **of its class** and is spelled so (`java.lang.String/toUpperCase`; `ns.Rec/field` when the receiver is `this`) | 415 `uses` rows had bound to a FUNCTION |
| CLJ-D87 | a member read on an **unwritten receiver** carries `ownerAbsent`, so the owner channel REFUSES it (`incoming-rule.ts:2048`) instead of binding one of 20 unrelated `toString`s | **2,577 refused**; `uses` wrong-bound 517 → 0 |
| CLJ-D87-B (2026-12-13) | **The marker was a decision with no name.** CLJ-D87 records `ownerAbsent` on the row but wrote no `bindingPolicy`, so the row stated its own evidence and still counted as GAP — 1,238 rows, 66.4% of the lane's whole GAP. The shared owner pass (`claimOwnerCarryingTargets`) could not close it: it withdraws rows where `target_symbol_id IS NOT NULL` and re-resolves them, and an interop row is **already NULL**. The decision lives in the emitter, so the policy is written there, reusing `withdrawn-owner-without-provable-member` (607 sibling rows already carried that spelling) | GAP **1,864 → 624** on the same 382-file corpus (`interop-receiver-undeclared` 1,238 → **0**); coverage unchanged at 84.0%, because a refusal moves GAP into `by_design` and resolves nothing |
| CLJ-D87-C (2026-12-13) | **A libspec is a vector; a library name is a name.** `(:require #?@(:clj [[cljs.util :as util] [clojure.java.io :as io]] …))` splices a VECTOR OF VECTORS; the read-cond branch hands each child to `handleLibNode` and a doubly-nested payload made `symName` return the OUTER vector's text, publishing `uses`/`imports` targets like `"[cljs.util :as util].clojure.java.io"` | 4 rows over the corpus, all `cljs/stacktrace.cljc:10`; guarded on name SHAPE (no `[`, `]`, whitespace or `:`), falsified — removing the guard reproduces 6 |
| CLJ-D87-D (2026-12-13) | **`new`'s argument must be a class, not a form.** `(new (.-foo x))` is real code (`cljs/core_test.cljs:1294`), and `symName` returned the whole form, publishing `instantiates -> "(.-foo x)"`. The test is STRUCTURAL (a class identity arrives as a `sym_lit` node) | 1 row; no edge emitted where the file cannot name the type |
| CLJ-D88 | a keyword spec key is an ENTITY but not an EXPORTED NAME (CLJ-D26 keeps the identity); a name that IS the separator (`(defn / …)`) is its own identity | 3 export rows |
| CLJ-D89 | `(:refer-clojure :exclude/:only/:rename)` EDIT the core surface and the edit is binding — an excluded name's call was **silenced** | 93 exclude · 1 only · 1 rename sites |
| CLJ-D90 | cljs.core is referred into every cljs namespace implicitly → `cljs.core/<Name>` | 45 `implements` rows |
| CLJ-D91 | Clojure's default imports are `java.lang.*` **plus** `java.math.BigInteger`/`BigDecimal` | 3 files construct them with no import |
| CLJ-D92 | a REFERRED protocol is that namespace's type; a **prefix list's** sub-spec refers names too | 45 rows in one file tree |
| CLJ-D93 | `contains nil -> m` names no symbol (`nil` IS a type, but containment is a namespace/member relation) | 10 rows |
| CLJ-D94 | one fact is one edge | 5 duplicate rows |
| CLJ-D95 / D97 | a FOREIGN type in an override endpoint, and the **source** of a heritage edge, are CLASS identities | 45 + 4 rows |
| CLJ-D96 | nine java.lang ERROR classes were missing from the closed list | 1 |
| CLJ-D98 (2026-12-14) | **A containment must name a declaration this file makes.** CLJ-D93 withdrew the `nil` container because it names nothing; the same argument reaches every **foreign-type container**. `(extend-protocol p/Datafiable js/Error (datafy [x] …))` gives the method `ownerName: "js/Error"`, `(extend-type string Slashy (/ [_] …))` gives `"string"` — the type is a fact about the LANGUAGE, not about the file, so `contains js/Error -> datafy` asserted a parent that exists nowhere. Measured on the 296-file corpus: **132 of 7,144 containment rows across 46 distinct spellings**. The rule is exact declared-name identity; the LAST-SEGMENT fallback was tried and withdrawn (it rescued 8 rows that were every one a row it should have refused). The MEMBER still publishes, and `implements <type> -> <protocol>` + `overrides <type>/m -> <protocol>/m` carry the foreign type with a real endpoint on each side. Class in the census: **`contains-undeclared-container`** | 117 store rows (`contains` GAP 120 → **3**) |
| CLJ-D99 (2026-12-14) | **CLJ-EX6 was true of `uses` and of nothing else.** A class half whose DOTTED identity came from this file's `(:import …)` is a JVM-classpath type, so no project declaration can be its target. That claim was written on `uses` rows only, because `uses` was the population it was measured on — the same fact proves it for `implements` (`(reify WriteHandler …)`) and `instantiates` (`(CompilerOptions.)`). **37 rows** of those kinds carried a dotted imported identity and no decision at all, with the proof on the row. The guard is inherited, not re-derived (`importedClassExternalMeta` refuses a class the file declares), and the BARE rows (`Proxy`, `Date`, `Promise/resolve`) are still NOT claimed — nothing in the file proves them external. Class in the census: **`imported-class-heritage`** | 37 store rows (`imported-class-heritage` 37 → 0 in a store built after the fix; `implements` GAP 25 → **0**, `instantiates` GAP 16 → **6** — the 6 are 4 BARE-class rows the ruling keeps in GAP on purpose plus 2 dotted rows this pre-fix store still carries; the committed `p1-census-after.txt` reads the same 6) |

**The arm after CLJ-D98/D99.** On the same 382-file corpus the two fixes are worth **GAP 458 → 306** in a store,
with the census still closing at zero unexplained (`resolver-miss-bare-call` 289 · `resolver-miss-bare-interop-member` 8 ·
`resolver-miss-bare-interop` 4 · `target-symbol-not-stored` 3 · `imported-class-heritage` 2 — the 2 are rows a store
indexed *before* the fix still carries) — `validation/second-lanes/clojure/p1-census-after.txt`, committed as `684772153`.
Coverage reads **54.2 % RAW (denominator 42,602) · 85.0 % net of external (15,408 set aside)**. The rows still in GAP are
named, not laundered: 289 bare calls are a resolution gap routed R-2, 12 interop rows have **no proof available** to a
one-file analyzer, and 3 are a storage gap routed R-1.

### The wall, stated rather than laundered

After all of the above, **77 % of the remaining residual is one class**: `uses` rows whose targets are **Java member names** —
`append`, `getName`, `getPath`, `charAt`, `startsWith`, `getenv`, … (2,295 unresolved + 278 ambiguous, +50 amb(kind)). A member read names a member of
a TYPE, and for the instance spellings the **receiver's class is not written anywhere in the source**; a per-file analyzer cannot name
it. The static spellings do write the class and their class edges verify through the `languageNamespace` claim (334 `extOK`).

**The fleet's bucket-3 channel (`metadata.baseBeyondRunScope`) was implemented, run, and WITHDRAWN on measurement.** Its property 3
requires `targetOwner(target) === base`, where `targetOwner` is "everything before the final dot"
(`script/m14/incoming-rule.ts:1234`); a Clojure interop target is a bare member or a bare class, so **all 2,314 declared causes were
refuted** (`causeFAIL 2,314`, clause 4 FAIL). A claim no check can reach is not a fix — the emission was removed and the ruling recorded
in the analyzer (CLJ-D78) so nobody re-attempts it without knowing the contract.

The rest of the residual, by type, with its cause: 243 ambiguous `calls` (a name genuinely declared in two namespaces, e.g. the same
namespace name declared by several corpus files), 181 unresolved `calls` (names the corpus never declares — clj-kondo's `fails-with-cause?`
helper, `corpus/` dialect fixtures), 96 ambiguous `exports` (implicit `user` declared by many files), 58 ambiguous `imports` + 89
ambiguous/16 unresolved `references` (corpus fixtures requiring namespaces nobody declares: `foo`, `bar`, `corpus.cljc.test-cljc`), and
38 `extends`/`implements`/`instantiates` rows naming out-of-project JVM classes (`org.objectweb.asm.*`, `jsr166y.*`, cljs protocols).

## Symbol contract

| field | supported | how |
|---|---|---|
| name | ✅ | `sym_lit` head via `clojureSymName` (structured `name:`/`namespace:` fields, never text splitting — CLJ-D28); `ns` name; protocol/interface signatures; record fields; anonymous fns `lambda_<row>_<col>` (local only) |
| kind | ✅ | `ns`→Module; `defprotocol`/`definterface`→Interface; `defrecord`/`deftype`→Class; `defn`/`defn-`/`defmacro`/`defmulti`/`defmethod`/`deftest`/`s/defn`/`mu/defn`/any def-like head → Function (or Variable when no arglist); record fields → Property; `def`/`defonce`/`declare` → Variable; `s/def`/`s/fdef` → Interface (`isSpec`) |
| qualified identity | ✅ | ONE rule (`qualifiedIdentityOf`): `<scope>/<name>`, and a name that already carries its namespace (`:ns/kw`, `a.b/m`) is its own identity — CLJ-IN1/CLJ-IN1b |
| ownerName / scope | ✅ | namespace for top-level forms; protocol/record type for members; a FOREIGN type's impl is qualified by the type's written name (CLJ-D62); `""` for anonymous locals |
| parameters | ✅ | first direct `vec_lit` (or arity-clause vectors); destructuring resolved the way the reader binds it (`&` never a name, nesting recurses, `:keys`/`:strs`/`:syms`/`:as`/`{local :key}`, `:or` defaults skipped). **Known model limit:** arities merge by name (W23-c) |
| returnType / type | ❌ N/A | dynamically typed; parameters carry `Any` |
| documentation | ✅ | the form's docstring and the contiguous `;;` block directly above it |
| complexity | ✅ | cyclomatic per function over the conditional/loop family (CLJ-D16), mirrored onto `symbol.complexity` |
| syntax errors | ✅ | `rootNode.hasError` → warning, never dropped |
| visibility | ✅ | `defn-`, `^:private`, `^{:private true}`, the attribute map, on vars, fns, macros, protocols, records and types |
| decorators | ❌ N/A | `meta_lit` is never walked as code (CLJ-D5); it is READ for privacy only |

## Emission measures — the lane's own two-direction F5

`script/m14/tmp/clj-full-f5.ts` compares the analyzer against the **lane's own oracles** (`script/m14/clojure-truth.ts`) for **ten of
the eleven labels** — `calls`, `uses`, `contains`, `imports`, `exports`, `extends`, `implements`, `instantiates`, `overrides`,
`renders` — over every file of a repository. (It previously compared six, and used the in-harness legacy oracle for five of them.)

| repo | files | truth rows | covered | MISSING | analyzer rows | unexplained |
|---|---|---|---|---|---|---|
| `clojure` | 142 | 15,098 | 15,034 (99.58 %) | 64 | 10,180 | 50 (0.49 %) |
| `clj-kondo` | 444 | 13,753 | 13,620 (99.03 %) | 133 | 9,735 | 124 (1.27 %) |

The residual classes are named in the instrument's own samples: lambda-name attribution differences for a call inside nested
anonymous fns, `are`-style macro operands, and the `references` oracle's documented drift (**declared, not scored**: the truth derives the
*class* a member head writes and the analyzer publishes the *package* an `(:import (java.io …))` names — two true statements the
per-file comparator can only read as a mismatch; the incoming gate measures those rows directly).

## Complexity envelope

Single-pass iterative stack walk with explicit exit frames; `Map`/null-prototype lookups for the core set, aliases, refers, class
table and both dedupe sets. Two whole-tree pre-passes (the shadow/core/**local-binding** scan and the refer-segment bookkeeping),
both O(n). The shadow table is now indexed for EVERY binding (not only core-named ones), which is what makes the local-binding
spelling (CLJ-D73) a map seek rather than a scan. Measured over the census population with the current analyzer: **71.0 s for 646 files = 109.9 ms/file**
(parse + construct walk + analyze, one process; the figure moves with machine load — the census prints its own).

## Differential ground truth

- Truth side: **`script/m14/clojure-truth.ts`**, read by `script/m14/tmp/clj-full-f5.ts`,
  which OWNS the derivation rather than importing it. `differential.ts` used to supply
  `deriveClojureEdges`, and delegating to the derived oracle from there worked twice
  before a co-agent's commit reverted it — silently turning every measurement back into
  a measurement of the legacy oracle while the harness printed numbers that looked
  fine. A truth oracle belongs in a file its owner keeps; one a co-agent's commit can
  revert is not a gate, it is a report. It imports `CLOJURE_CORE_BUILTINS` and
  `isAnonArgShorthand` **by reference** so the core surface cannot drift.
- **The canonical differential artifact at this HEAD does NOT pass, and the number is
  reported as it stands**: `validation/m12/results/clojure-differential.json` reads
  `passed: false`, expected **49**, truePositive **49**, falsePositive **19**, falseNegative
  **0**, unknown **0**, precision **0.721**, recall **1.000**.

  The 19 false positives are the lane's own unresolved classes, named rather than
  suppressed: `typescript -> graphql`-style external targets and out-of-project JVM
  classes (`org.objectweb.asm.*`, `jsr166y.*`) that the truth side cannot derive from
  this population. **A `passed: false` left standing is the honest label** — it is what
  says the lane has 19 rows it has not yet adjudicated, and it is why this section is
  measured on every run rather than trusted.

  **This line used to claim `passed: true` with `falsePositive 0`.** It was written
  against the legacy hand-rolled oracle, before `calls` was derived at all, and nothing
  had re-measured it since — a stale number in a documentation table is
  indistinguishable from a true one, which is the whole reason it has to be measured
  rather than remembered.
- **F1 at scale**: 35 distinct node types over metabase's 4,253 files, every one classified
  against the spec's handled/silent sets, **0 unclassified**, 0 placeholder names, 0 empty names.
- **The core-suppression claim, measured rather than asserted**
  (`script/m14/tmp/clj-gate-census.ts`): every emitted `calls` edge naming a real clojure.core
  var is classified independently as FILE-DECLARED / REGION-BOUND / REFERRED / **RESIDUAL**.
  Result on three corpora: **0 RESIDUAL** (`clojure` 2,941 + 6, `clj-kondo` 64 + 11,
  `core.async` 27 + 2).
- Ground truth: `validation/m12/ground-truth/clojure.json`; differential result
  `validation/m12/results/clojure-differential.json`; corpus sample
  `validation/m12/results/clojure-corpus-sample.txt`; complexity
  `validation/m12/results/clojure-complexity.json`.
- Fixtures: `validation/m14/fixtures/clojure/` (**90** expectation files, all passing);
  mutants: `script/m14/mutate-analyzer.ts` (**114/114** clojure mutants CAUGHT, 0 survived —
  re-run at this HEAD: `all 114 mutants caught - the gates can fail`). The fixture count is
  measured by `ls` (90 files on disk); the previous value on this page was 89, before that 42.

## Corpus validation

- Corpus `validation/m12/results/clojure-corpus-errors.json`: `<corpus-root>`, extensions `*.clj` / `*.cljc` / `*.cljs` / `*.edn`, **0** error files, **0** crash files (re-measured at this HEAD).
- Differential `validation/m12/results/clojure-differential.json`: `passed: false`, expected 49, truePositive 49, falsePositive **19**, falseNegative 0, unknown 0, precision **0.721**, recall **1.000** (manual audit). Reported as it stands — see §The differential ground truth for the 19 named false-positive classes and why a `passed: false` is left standing rather than laundered into a pass.
- Complexity `validation/m12/results/clojure-complexity.json`: fixtures **2** files / **21** symbols / **29** relationships / **141.9 ms**; corpus subset **141** files / **4,450** symbols / **8,708** relationships / **2,047.7 ms** (peak RSS not recorded in this artifact).
- Fixtures on disk: `validation/m14/fixtures/clojure/` — **90** `.expectation.json` files (measured by `ls`), all passing; **114/114** clojure mutants caught, 0 survived.

## Regex inventory

**One regex literal remains in the file, it is pre-policy and ALLOWED, and ZERO were added after the clean
point.** The one addition criterion 5 ever had against this lane (`/[\[\]\s]/`) was **REMOVED in `4d15548fc`**
and replaced by the lane's own `isPublishableName` character scan — the guard and its replacement are recorded
below, because a page that still described the old guard would be the exact staleness this lane has been burned
by.

`validation/m12/results/regex-census.json` carries no entry for `real-clojure-analyzer.ts`, but that file is
**stale** (`generatedAt: 2026-12-10T02:38:17Z`, `describes: HEAD blobs`, `totalRegexUsages: 0`, 50 analyzers
scanned). Its zero is NOT reachable at this HEAD through its own methodology (tree-sitter AST walk for regex
literals): `real-clojure-analyzer.ts` currently carries **1** regex literal, and the file contains two NUL
bytes inside comment text — the fuzz case a parser can choke on. The instrument is not evidence here; the
scan is stated directly, per criterion 5 (re-measured 2026-12-15: the literal inventory is scanned line by line
with strings, comments and character-array text masked out).

| literal | site | added by | status |
|---|---|---|---|
| `/^[A-Z]/` | L3384, the CLJ-D71 alias-table class test | pre-dates the no-regex policy | **ALLOWED, not an addition** — present at the clean point `b1c631f94` (the commit that removed the lane's five literals), re-verified there with `git show b1c631f94:…` |
| ~~`/[\[\]\s]/`~~ | was L1383, the CLJ-D87-C libspec shape guard | `827894d1b` (2026-12-13) | **REMOVED — `4d15548fc`.** The guard is now `if (!isPublishableName(libName) \|\| libName.includes(":")) return`, i.e. the lane's ONE existing character-scan definition of "a name may not contain these characters" (it rejects whitespace and every reader-terminating character, which includes `[` and `]`), plus a separate `:` test because `:` is not a reader-terminating character. Criterion 5 is therefore **MET: 0 regex constructs added after the clean point**. |

Everything the earlier waves removed stays removed and the record is kept because the instrument is the point:
the CLJ-D70 class table shipped three literals (`/^.*\./` twice, `/[A-Z]/` once — the `/[A-Z]/` at L3384 is
the survivor, not a new one) and condition F of the completion gate fails on a single one. Their replacements
are `lastSegmentOf` / `startsUppercase` character scans, and the equivalence is stated by population rather
than by inspection — `clojure/class-import-census.ts` still reports exactly 470 class rows over 646 files
before and after. `/\\.clj[sc]$/i` became `isCljsDialectFile` in `b1c631f94`. The three historical regexes
(`/\.$/`, the ctor test, `/^%(\d+|&)?$/`) are gone with inline equivalence arguments, and the two
string-surgery helpers (`carriesPrivateToken`, `splitOnNamespaceSeparators`) are character scans whose
equivalence proofs live beside them.

## `uses` has zero resolved rows, and that is the correct answer (CLJ-EX6)

`uses` on this lane is the **interop/member channel**: on the current 382-file store **all 2,702 symbol-scoped
rows** (of 2,724 total; 22 are file-level) carry `isFieldAccess`, `isStaticInterop`, `isStaticInteropClass` or
`isDotForm` — `isFieldAccess` 2,580 · `isStaticInterop` 122 · `isStaticInteropClass` 122 · `isDotForm` 97, with
overlaps — because a member read is the only thing this lane emits a `uses` edge for (LEDGER §1.53, the measurement
that ruling was made on). A member read names a member of a **type**, and a per-file analyzer does not know the
receiver's type for `(.method obj)`, so there is nothing for the name model to bind. **Zero resolved is the true
state**, not a resolver defect, and no name-strategy change can move it. The store reads `uses` at **2,724 edges,
0 resolved, 8 GAP** — the count moved with the corpus (2,702 → 2,724 → 3,257 → 2,724 across four stores), the
ruling did not.

**CLJ-D99 (2026-12-14) did NOT touch this.** That fix extended the *same* per-file proof to the other two
kinds that name a class — `implements` and `instantiates` — precisely because CLJ-EX6 had been *measured on
`uses`* and written only there. `uses` keeps its ruling and its zero.

What was wrong is narrower: 50 rows carried **no decision at all** (no `bindingPolicy`, no `isExternalTarget`,
no `externalReason`), so they counted as GAP — an undone job — when the analyzer either knew the answer or
honestly could not reach it. The split, measured over the whole store:

| class | rows | decision |
|---|---:|---|
| dotted class half, from this file's own `:import` | 42 | `declared-external` · `externalReason: clojure-imported-class` |
| bare class half, no import (`Promise/resolve`) | 8 | **stays GAP** — nothing in the file proves it external |

The 42 are decidable **from the AST**: the source writes `SourceFile/fromCode` bare, the dotted identity arrives
from the file's own `(:import [com.google.javascript.jscomp … SourceFile])`, and a class a file imports comes from
the JVM classpath — no project declaration can be its target. The `languageNamespace` claim cannot express this
and is **not** widened: its root list is closed and `com` is deliberately outside it, because whether a project
vendors `com.google.*` is a project fact a single-file analyzer may not assert. The narrower claim is emitted
instead and the arbiter still verifies it against the key space — the owners (`com.google.javascript.jscomp`,
`com.cognitect.transit`) are absent from it, so the claim verifies rather than refutes.

The written head is **published** as `metadata.importedClassHead`, so a claim can be audited from the row alone
(`importedClassHead: SourceFile` + target `com.google.javascript.jscomp.SourceFile/builder`). A claim whose written
head was already package-qualified is refused by construction — there the source stated its own identity and the
import table proved nothing.

Falsifier: `validation/second-lanes/clojure/verify-uses-fix.ts` — 3 checks, all denominators asserted non-zero.
Run against the fixed analyzer it exits **0** (42 claimed); with the fix reverted it exits **1** (0 claimed).

## Criterion 4 — the source oracle, and the D12 falsification triad (PASS, 2026-12-15)

`validation/second-lanes/clojure/oracle-clojure.ts` is a clojure source reader that shares **no code with this
analyzer**. It scans `.clj`/`.cljc`/`.cljs` for `(ns ...)` namespaces, `(:require ...)` clauses and
`defn`/`def`/`defrecord` declarations, then adjudicates three measurement strata against the store over
`.corpus3/clojure-clojurescript` (296 clj/cljc/cljs files · 264 namespaces; 299/299 store clojure files resolve):

```
ARM 1 plant-target :  504 decided ·   26 wrong  (5.159%)
ARM 2 plant-plant  : 2,872 decided · 2,771 wrong (96.483%)
ARM 3 control-open :   467 decided ·    0 wrong  (0.000%)
DECIDED 3,843 · WRONG 2,797 · wrong-rate 72.782%
```

**The measurement stands (LEDGER D11), and the caveat stands with it: 72.782% is NOT "clojure binding is 73%
wrong."** ARM 2 is a *bare-name* arm whose decided population includes lexical/local references that no namespace
can be attributed to (**18,547** disclosed rows), namespaces absent from the corpus (2,692, which is ARM 3's
question), multi-declared namespaces (2,268), host-surface (203), cross-platform (192), var-not-declared (154) —
all counted as undecidable and excluded. What it does measure is one real channel flat spot: cross-namespace var
calls bind **104 of 8,392 (1.24%)** while `imports` bind **521 of 1,175 (44.34%)** on the same store. ARM 3's
zero is the control: not one namespace the corpus declares nowhere was bound to a project symbol.

**The D12 falsification triad (criterion 4's arm clause) — PASS, all three arms fired.** The three printed arms
above are measurement strata, not the triad. `validation/second-lanes/clojure/falsify-clojure-oracle.ts` re-runs
the real `oracle-clojure.ts` via `--verdicts` on copies of the store (better-sqlite3 `.backup`) and corpus, and
plants:

| arm | what is planted | result |
|---|---|---|
| plant-target | 579 OK bound rows repointed at a different-named declaration (whose name does not occur on the row's cited source line) in a store copy | **579/579 caught as WRONG** · 0 refused · **0 false passes** |
| plant-text | the cited source line blanked in a corpus copy for all 1,046 OK rows | **1,046/1,046 stopped reading OK** (all 1,046 read unverifiable) · **0 false passes** |
| control-open | unplanted re-read on the copies | **3,843/3,843 baseline verdicts identical** |

The 467 ARM 3 OK rows are correctly **unbound** (no `target_symbol_id`), so plant-target cannot repoint them;
they are plant-text-only and excluded from the repointable denominator — disclosed, not a fake pass. Verdict
mode checks the bound symbol's identity (module `qualified_name` + declaring file; qualified var `ns/var`) and
the cited line (`brain_relationship.line_number` in the corpus file), and leaves the printed aggregates and arm
counts byte-identical to `oracle-clojure.out.txt`. Originals untouched: store sha256
`5de1747643a8c97248a766b6f068cb92dbd46e614703ea4f14441c25965bf129` and corpus tree sha256
`b228dc8dc8d7e595f5fc744ab8f794db4e46c072d7079d59b3cff79442bb9a68` unchanged before/after. Artifact:
`validation/second-lanes/clojure/FALSIFICATION.json` (`pass: true`). **Criterion 4 is MET.**

## Evidence map

| what | where |
|---|---|
| **arm of record** (per-type closure, whole population) | `validation/m14/measurements/clojure-gate-d76fix-2026-11-29.txt` |
| the arm before the CLJ-D76 recovery | `validation/m14/measurements/clojure-gate-cap0-2026-11-29.txt` |
| the class-grain import census (CLJ-D81's population) | `validation/m14/measurements/clojure-class-import-census.json` |
| the same arm BEFORE this wave | `validation/m14/measurements/clojure-gate-arm-A-baseline-2026-11-29.txt` |
| the 14-value absolute census | `validation/m14/measurements/clojure-census-whole.json` |
| extended-value construct census | `validation/m14/measurements/clojure-extended-types-census.json` |
| grammar binding + node inventory | `validation/m14/measurements/clojure-grammar-binding.json`, `…/clojure-grammar-nodes.json` |
| the declaration the completion gate reads | `validation/m14/instruments/clojure/incoming-declaration.json` |
| fixtures / mutants | `validation/m14/fixtures/clojure/` (90) · `script/m14/mutate-analyzer.ts` (114/114) |
| wrong-bound rows / audited violations | `validation/m14/measurements/clojure-false-resolution-census.json`, `…/clojure-edge-truth-audit.json` (485 · 1) |
| the correctness gate | `script/m14/clojure/correctness-ratchet.ts` (+ `…/clojure-correctness-thresholds.json`) |
| parity, per label | `script/m14/clojure/parity.ts` (replaces the F5 harness that stopped finishing) |
| lane state, decisions, remaining work | `validation/m14/verification/CLOJURE-STATE.md` |
| criterion-4 source oracle, verdict mode | `validation/second-lanes/clojure/oracle-clojure.ts` (`--verdicts`), output `oracle-clojure.out.txt` |
| D12 falsification triad (plant-target / plant-text / control-open) | `validation/second-lanes/clojure/falsify-clojure-oracle.ts`, artifact `FALSIFICATION.json` |
| criterion-4 seven-criterion audit | `validation/second-lanes/clojure/DONE-AUDIT.md` |

## Qualified references: `ns/name` binds to the declaration whose `qualified_name` equals it

A `calls` edge spelled `ns/name` (Clojure's qualified var reference) bound **108 of 8,396 (1.29%)**
while `imports` bound 521 of 1,175 (44.34%). The worst case is not an absent declaration: 170 rows
name `cljs.env/with-compiler-env` and the store holds EXACTLY ONE symbol with that `qualified_name`
(`src/main/clojure/cljs/env.cljc:65`).

**The gap was (b) — the arm exists, is reached, and already binds. The binding is then destroyed.**

1. `RealClojureAnalyzer`'s CLJ-EX2 block stamps `isExternalTarget: 1` +
   `languageNamespacePolicy: 'strict-absent'` on every edge whose target root is in the closed
   language set (`clojure · cljs · js · goog · java · javax`). The policy's precondition is "the
   PROJECT declares nothing with this name" — a fact a single-file analyzer cannot check, which is
   why it is called *strict-absent*. For these rows the precondition is **false**.
2. `applyP02BindingGates` statement 2 then refuses every `isExternalTarget = 1` row (correct for a
   genuine external target — the L-1 class).
3. `applyStrictAbsentContradictionRestore` is the guard written for this contradiction and cannot
   fire: it tests `s.name = r.target_external`, i.e. a symbol *named* `cljs.env/with-compiler-env`.
   No symbol is named that; the declaration is named `with-compiler-env` with that `qualified_name`.
   **The guard compares the wrong column**, so it reports "the project is silent" about a name the
   project declares.

Measured with the real passes on a copy of the store:

| step | bound of 170 |
|---|---|
| baseline | 0 |
| after `resolveDottedTargets` | **170** ← the arm already binds it |
| after deferred `applyP02BindingGates` | 0 ← the false claim re-refuses it |
| after strict-absent restore | 0 ← the guard cannot see it |

**Fix site: the resolver, not the analyzer.** Whether a project vendors `cljs.env` is a PROJECT fact;
suppressing the claim in the single-file analyzer would trade this defect for the L-1 class (a
`clojure.string/replace` in a non-vendoring project free to bind by LEAF). The resolver is the only
layer holding both the row's speculative claim and the complete declaration table:
`src/ast/clojure-qualified-binding.ts` (`applyClojureQualifiedExactBindings`), called at the end of
`resolveDottedTargets` in `src/ast/import-resolution.ts`.

Rule: **exact `qualified_name` equality, declared exactly once, defeats a `strict-absent` claim** —
the same rule `script/m14/incoming-rule.ts` already states for the gate ("with decls > 0 the row
keeps its declaration answer and the claim falls through"). Three guards: exact equality (never a
suffix or a leaf — a suffix match would bind `analyzer_tests/analyze` to `analyze`); exactly one
declaration (never `MIN(id)` over several, which turns a coincidence into a deterministic-looking
answer); and an already-bound row is confirmed or left alone, never re-pointed. The false claim is
retired only on rows the pass decided, so a genuine external target keeps its marker and its refusal.

**Measured effect** (qualified `calls` bound): **108 → 4,829 of 8,396 (1.29% → 57.5%)**.
Re-read against the restored store on 2026-12-15, that arm is **not visible**: the store carries 8,367
slash-spelled `calls` rows and only **104** are bound, because the CLJ-EX2 block stamps `isExternalTarget: 1` on
the whole dotted family *before* `resolveDottedTargets` runs and the dot is already collapsed by then (0 of 8,367
slash-target rows survive to the pass; the 104 are non-dotted). **The 4,829 is an A/B result measured on store
copies with the pass applied and the gates deferred** — `validation/second-lanes/clojure/PATCH-dotted-full-index.md`
RUN B — and it is a claim about the *fix*, not a reading of the shipped store. A page that printed 57.5 % as the
store's own coverage would be the stale-claim defect this lane keeps paying for, so both numbers are stated with
the population each was measured on.

**Falsifier:** `validation/second-lanes/clojure/verify-qualified-binding.ts` runs the real
`resolveDottedTargets` **and** the real `applyP02BindingGates` over a copy of the store. ARM 1
plant-target (exact `qualified_name` binds, and to *that* symbol), ARM 2 plant-gate (the deferred gate
must not re-refuse — this is the arm that falsifies the actual defect), ARM 3 control-open (a
qualified target naming nothing stays unbound, plus an ambiguity control). Fixed: exit **0**, 170/170.
Fix reverted: exit **1**, ARM 2 FAIL, 0/170 after the gate.

