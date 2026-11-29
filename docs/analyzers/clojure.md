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
- **Fixtures:** `validation/m14/fixtures/clojure/` — **84** expectation files, all passing · **mutants 108/108 caught**
  (`BB_CORPUS_ROOT=… bun run script/m14/mutate-analyzer.ts --lang clojure`)
- **Lane instruments:** `script/m14/clojure-*.ts` (20), `script/m14/clojure/` (resolution census, bare-class census)
- **State page:** `validation/m14/verification/CLOJURE-STATE.md`
- **Arm (the numbers below):** `validation/m14/measurements/clojure-gate-d76fix-2026-11-29.txt`

## The population every number on this page is measured over

**646 admitted files in 3 repositories** (`clj-kondo` 503 · `clojure` 142 · `nvim-treesitter` 1) over the corpus root the checkout
carries (`bb_tests/repositories`), extensions `.clj,.cljs,.cljc,.edn` — *the router's own set* — 0 files over the 1 MiB cap, 0 parse
failures. The **`.edn` files emit nothing by contract** (CLJ-EX3: data is data), so the arm's per-type counts equal a `.clj`-only run's.

```
BB_CORPUS_ROOT=/home/ishaq2321/bb_tests/repositories \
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

## Relationship ontology — how each type is produced and resolved

| type | emitted from | target spelling (2026-11-29) | confidence |
|---|---|---|---|
| `calls` | a bare non-core head under an active function, a thread step, or a `#(…)` head. `isCoreCallSuppressed(name,pos)` is the ONE gate: the file's own var at that point (order-aware shadow ranges), or an `:refer`/`:only`/`:rename`d name, defeats the core list. **A call to a LOCAL binding is spelled `<caller>\u0000<name>` with `metadata.localBinding`** (CLJ-D73) | `ns/fn` when qualified by an alias, `lib/fn` when `:refer`red, bare otherwise; a binding per the family separator | 0.9 |
| `uses` | instance interop `(.method obj)` / `(.-field obj)`, the **dot form** `(. target (method args))` (CLJ-D74), and static interop `Class/.member`, `Class./member`, `Class/member` (CLJ-D71) | the MEMBER name (a Java method is not a var), plus a second edge naming the CLASS (`java.lang.String`, `java.io.File`) via the file's import table and the `java.lang` closed list (CLJ-D70) | 0.7 / 0.8 |
| `contains` | owner → owned symbol by `ownerName`, post-loop, deduped; a forward declaration is not a containment | member name | 1.0 |
| `imports` | `ns` `:require`/`:use`/`:import`/`:require-macros` clauses **and** the top-level directive forms — `[lib :as a]`, `[lib :refer [a b]]`, `[lib :only (a b)]`, `[lib :rename {old new}]`, bare libs, prefix lists (vec and paren), `(:import (pkg Cls…))`, `:as-alias` (alias only, no dependency edge) | the libspec | 1.0 |
| `references` | libspec targets and the namespace of a qualified call (`isLibraryDep`); a self-require is a lexical no-op | the namespace | 0.9 / 0.8 |
| `exports` | ns-level public Function/Variable/Class/Interface/Module symbols, deduped by **(namespace, name, kind)** — a file with two `ns` forms exports each namespace's names (CLJ-D64/D69); no `(declare …)`, no spec a definition displaces | **the exported name's own identity, `ns/name`** (CLJ-IN1b) | 1.0 |
| `extends` | `(proxy [Super Ifaces] …)` and `gen-class`/`gen-interface` `:extends` (top-level and the `ns` clause) | the class identity | 0.8 |
| `implements` | `defrecord`/`deftype` protocol symbols after the fields vector (interleaved protocols included), `reify`, `extend-type`, `extend-protocol` (types incl. `nil`), `proxy`, `gen-class` | the protocol/class identity | 0.85 |
| `overrides` | (1) a **redefinition** of one ns-level name, grouped per reader-conditional; (2) a **protocol-method implementation** whose protocol the same file declares | **`<qualifier>/<method>`** on BOTH ends — `clj.core.PushbackReader/unread -> clj.core.IPushbackReader/unread` (CLJ-D61); a FOREIGN type keeps its written qualifier (CLJ-D62) | 1.0 |
| `instantiates` | `(->Class …)`, `(Class. …)`, `(new Class …)`, `#Class[…]` / `#pkg.Rec{…}`, and **`(map->Rec …)`** (CLJ-D72) | the class identity (`java.util.Date`, `java.lang.String`, `ns/Rec`) | 0.8 |

### What changed in the last wave, and the number each change moved

Every row below is an *analyzer* change with a *measured* effect on the arm (`clojure-gate-arm-A-baseline-2026-11-29.txt` →
`clojure-gate-d76fix-2026-11-29.txt`). The fleet's baseline for the same 3-repo population was **5,388 ambiguous/unresolved of 43,334
edges**; the same population now reads **3,300 of 43,413**, of which **983 rows are local bindings** the lane now *spells correctly*
(a class that was previously counted as unresolved edges) and **8,051 are external claims the project verifies**.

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

## Regex inventory

**None.** `validation/m12/results/regex-census.json` (regenerated from HEAD by `script/m12/regex-census.ts --head`) carries no entry
for `real-clojure-analyzer.ts`.

That zero was **broken and restored inside this wave**, and the record is kept because the instrument is the point: the CLJ-D70 class
table shipped three literals (`/^.*\./` twice, `/[A-Z]/` once) and the completion gate's condition F fails on a single one, so they
are now `lastSegmentOf` and `startsUppercase` character scans; the dot form's field-marker lookahead is `stripFieldMarker`. The
equivalence is stated by population rather than by inspection — `clojure/class-import-census.ts` still reports exactly 470 class rows
over 646 files before and after. The three historical regexes (`/\.$/`, the ctor test, `/^%(\d+|&)?$/`) are gone with inline equivalence
arguments, and the two string-surgery helpers (`carriesPrivateToken`, `splitOnNamespaceSeparators`) are character scans whose
equivalence proofs live beside them.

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
| fixtures / mutants | `validation/m14/fixtures/clojure/` (84) · `script/m14/mutate-analyzer.ts` (108/108) |
| lane state, decisions, remaining work | `validation/m14/verification/CLOJURE-STATE.md` |
