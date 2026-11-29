# ruby.md

## Language

- Analyzer: `src/ast/real-ruby-analyzer.ts`
- Parser: pinned `tree-sitter-ruby` WASM at `wasm/tree-sitter-ruby.wasm`
  <!-- provenance: find-grammar-provenance -->
  Provenance of the shipped bytes: a **REDISTRIBUTOR BUILD**, not a build of this lane's own
  npm package. `wasm/tree-sitter-ruby.wasm` is
  byte-identical to `tree-sitter-wasms@0.1.11`'s `out/` wasm (sha256 `93a5022855314cdb…`).

  **That collection publishes no source** — 0 `grammar.js`, 0 `parser.c`, only prebuilt wasms —
  so these bytes cannot be regenerated from it, and the underlying GRAMMAR version is recorded
  nowhere in this repository and must not be inferred from the collection's version.

  Established by `script/m60/find-grammar-provenance.ts` (exact sha256 match, no inference from
  size or date); evidence in `validation/m60/results/G-PROVENANCE.json`. This matters for the
  web-tree-sitter 0.27.0 migration: this is one of the lanes whose wasm cannot simply be
  rebuilt from what we have, only re-sourced and re-admitted.
- Detection: `.rb` → `ruby` in `src/ast/language-detection.ts`
- Wiring: `ASTEngine.getAnalyzer("ruby")` → `RealRubyAnalyzer`

## Grammar surface, measured rather than assumed

The pinned grammar enumerates **353 node-type ids, 284 distinct node-type names**
(`nodeTypeCount` / `nodeTypeForId`) and **32 fields**. A corpus sweep of
**8,514 `.rb` files / 4,024,840 named nodes** (`script/m14/tmp/rb-node-coverage.ts`; corpora
`rails` 3,468, `rubocop` 1,780, `mastodon` 3,266 under `<corpus-root>`) establishes:

- **62** node types are referenced by the analyzer's dispatch;
- **57** node types the analyzer never names **do occur** in real Ruby, and each is ruled with a reason in
  `reviews/ruby/m60-deep-round.md` §2 — the large majority are pure literals (`string_content` 257,398,
  `comment` 119,691, `integer` 51,314) and flow keywords whose children the walks already recurse into
  (`then` 12,808, `else` 4,548, `when` 2,360, `ensure` 1,792);
- **162** unreferenced types **never occur**, and are non-findings by construction.

Two consequences worth keeping in this file rather than only in the review:

1. **The grammar has exactly one call node type.** Every call shape — `foo(1)`, `foo 1`, `foo 1 do … end`
   — is a `call`. `command` and `command_call` are **not** node types the pinned grammar can produce;
   branches on them were dead and have been removed.
2. **M14.0.F1 now audits ALL 60 of this file's node-type comparisons, and it used to audit 40.** The audit
   recognised only `x.type === "lit"`, and this file dispatches on a destructured local `type` for its main
   walk, so 20 comparisons went unread — which is how two dead branches here could cite the audit as proof.
   Fixed at the oracle: ruby **42 → 60, unknown=0**, with cpp +14 and csharp +14 and **zero new findings
   across all 32 lanes**. The rule that survives the fix: **proof for a node-type literal in this file comes
   from the grammar enumeration and the corpus sweep, not from the audit's summary line** — see
   `script/m14/tmp/rb-f1-vacuity-probe.ts`, which reports both sets.

**No regular expressions.** The analyzer contains **0** regex literals and **0** `new RegExp`; the one
expression it once had (the superclass-marker strip) is a character scan, and the superclass-name predicate
`isRubyStaticSuperclassName` is a character scan **exported** so the differential oracle can share it
rather than keep a second copy that can drift.

## Symbol contract

| Construct | Symbol | AST source |
| --- | --- | --- |
| `class Name < Base` | `class` | `class` name field, reopen-normalised to **leaf** with the prefix resolved **relative to the enclosing owner** (`fqn` in metadata) |
| `module Name` | `module` | `module` name field, same reopen normalisation |
| `K = Class.new` / `Struct.new` / `Data.define` | `class` (`definedBy: classFactory`) | factory RHS |
| `K = Module.new` | `module` (`definedBy: Module.new`) | factory RHS |
| `def method(...)` | `method` (top-level: `function`) | `method` name field |
| `def self.method(...)` | `method`, `isStatic` | `singleton_method` name field |
| `class << self` methods | `method`, `isStatic` | `singleton_class` > `method` |
| `attr_reader` / `attr_writer` / `attr_accessor` | `property` | `simple_symbol` **or `string`** arguments |
| class-body `CONSTANT = value` **or file-scope `CONSTANT = value`** | `constant` (`fileLevelConstant` at file scope) | `assignment` > `constant` |
| `define_method(:name)` | `method` (`isDynamicMethod`) | `simple_symbol` or `string` argument; a name containing `#{}` is a **template, not a name**, and is skipped |
| `has_many` / `belongs_to` / `has_one` / `has_and_belongs_to_many` | `property` (`associationType`) | `simple_symbol`, `string` or `identifier` argument |
| `scope` / `default_scope` | `method` (`scopeType`) | first `simple_symbol` argument |

Ranges come from the Tree-sitter node and include the complete construct. Parameters come from
`method_parameters`; parameters and locals are **never** symbols. `ownerName` is the enclosing class or
module. Visibility is lexical (`public` / `protected` / `private`) and captured on traversal frames, so a
nested class cannot leak its visibility state into a sibling declaration. Per-symbol cyclomatic complexity
mirrors the file-level node set, including the postfix `*_modifier` forms.

**Two payload fields the RESOLVER reads** (added 2026-11-28, RUBY-D2/RUBY-D6 — see §*The deep round*):

| field | on | value | why it is there |
| --- | --- | --- | --- |
| `qualifiedName` | every member of a class/module declared in the same file | `` `${ownerName}.${name}` `` | `pool-worker` copies it into `brain_symbol.qualified_name`, and the store's strategy-1 **exact match** is what a dotted `overrides` target needs. Without it the column degenerated to the bare member name, so `Owner.member` matched nothing and a bare member read could bind to whichever same-named declaration the tie-break picked (php measured the same defect in its M60 round). A member of a METHOD (`def outer; def inner; end; end`) and a top-level `def` carry none: their owner is not a name. |
| `metadata.superTypes` | every class with a statically nameable superclass | `[written path, leaf]` | the field the store copies into `brain_symbol.super_types`, i.e. the ancestry `member-owner-resolution.ts` and the gate's owner channel walk. The heritage lived only in `metadata.superClass`, which nothing on the resolution side reads. |

## Relationship ontology

**This table is the claim.** The engine's canonical surface is 14 relationship types, and every
one of them has a row whether or not this analyzer publishes it — a type it does not publish is
**ruled**, not omitted. `script/m14/verify-doc-truth-emissions.ts` reads THIS table's `Emitted?`
column against `src/ast/real-ruby-analyzer.ts` (comments and string literals stripped first) and
`script/m14/verify-analyzer-docs.ts` reads it for unexplained cells, so the cells are checked by
two instruments and are written to be read, not admired.

Edge counts in the last column are the **whole-population arm** — `BB_CORPUS_ROOT=/home/ishaq2321/bb_tests/repositories
bun run script/m14/incoming-gate.ts ruby rb 0` over **958 admitted `.rb` across 14 repositories, 0 parse
failures, `index=no` (arm A)**, measured 2026-11-29 and preserved at
`validation/m14/measurements/ruby-arm-2026-11-29-wave6.log`. They are edges **emitted**, which is a
different quantity from the same table's resolution classes: `resolved 35,110 + amb(decl) 17,281 +
unresolved 20,413 + extOK 12,920 + causeOK 1,409 + ext-unverifiable 112 = 87,245` closes exactly over
the arm, with `amb(kind) 9,292` and `collRes 6,671` reported beside it and never added. The 112 are
claims the run could not answer (`ext?` in the gate's own column) — a `packageScope` package that no
manifest in that repository names — and they are counted as what they are rather than folded into the
verified column. (The previous arm in this table was the
989-file run at `validation/m14/measurements/ruby-gate-postownerless-2026-10-22.txt`; 191 tracked-but-absent
files made that population unreproducible, so every row here carries the current one.)

| Relationship type | Emitted? | How resolved | Confidence model |
| --- | --- | --- | --- |
| `calls` | **yes** — relationship | A `call` node's own method name, published unless the name is in `RUBY_BUILTINS` (the analyzer's suppression list — see the note below the table) or the call is a load directive, which publishes `imports`/`references` instead. Bare identifiers in expression position that are not locally bound are also `calls`, marked `bareCall`. `alias new old` publishes a `calls` edge named by the NEW name whatever the old name's shape — setter and operator aliases included — with `aliasedTo` carrying the old one. Source is the enclosing method, including a nested definition with its own local bindings, else the owner, else the file unit. **A receiver the source SPELLS attaches `metadata.owner`** (RUBY-D7): a constant path (`Rack::Utils.escape`) or `self` (`self.helper`), published in the spelling the key space holds — the LEAF — with the written path beside it in `ownerWritten`, because a ruby class SYMBOL is keyed by its leaf. An identifier, instance-variable or call-chain receiver writes no type and attaches nothing. **A receiverless call whose name the SAME FILE declares under the enclosing class attaches `metadata.owner` with `ownerEvidence: "lexical-self"`** (RUBY-D18): `def render; helper; end` is `self.helper`, and the proof is the local declaration, so a name declared in a SIBLING class or nowhere keeps no owner. **A call on a class the interpreter ships carries the `languageNamespace` citation** (RUBY-D16) — `File.expand_path`, `Time.now` — because the owner is a language class and the closed lists can check that statement; a project class and a gem path carry none. **A call on an INSTANCE VARIABLE whose type its own CLASS assigns exactly once carries `owner` with `ownerEvidence: "member-assignment"`** (RUBY-D22) — `@http = Net::HTTP.new(...)` then `@http.get` — refused on a second assignment (even `= nil`) and on a read-only ivar; the scope is the CLASS, so the same name in two classes is two members, each proved separately. **A call on a VARIABLE whose type the same file assigns exactly once carries `owner` with `ownerEvidence: "local-assignment"`** (RUBY-D21) — `r = Report.new; r.render` — refused when the name is reassigned, shadowed by a block parameter, or never assigned; the row otherwise keeps `metadata.receiverVar`, the variable's own name. **A receiverless call in TEST code whose name comes from a test gem's own vocabulary carries `packageScope = {package, name}`** (RUBY-D20) — `assert_equal`, `it`, `must_equal`, `describe`, `let` — gated three times: the closed vocabulary list, the file's test path, and the PROJECT's manifest (Gemfile or `*.gemspec` development dependency). A gem's own module as receiver (`RSpec.describe`) is the same claim with `position: "receiver"`, decided by the manifest rather than by casing. | `confidence: 0.9` at every `calls` site — the bare-identifier and alias forms are parse-scope inferences, not token facts. Measured **58,091** edges (resolved **13,726** · amb(decl) 16,297 · unresolved **19,067** · **900 verified by the citation** and **8,889 by the test-DSL package claim**, 112 unverifiable). The local-assignment proof attaches an owner to 2,196 rows and resolves 700 of them through the store's owner channel; the arm's `resolved` moved 13,846 → 13,750 and that is DISCLOSED rather than hidden — the same owner-channel withdrawal RUBY-D7 priced, and the rows it now states truly instead of leaving to a name coincidence. `resolved` fell by 1,077 when `metadata.owner` was attached, and that is the store's own rule rather than a regression: the owner channel WITHDRAWS every owner-carrying row from the name rank and re-resolves it through the receiver (748 resolved, 1,172 name-coincidence binds withdrawn). The bare-call proof moves 1,189 rows onto that same channel — 941 resolve, and 248 DECLINE because the enclosing class's name is declared twice in the repository, which is the honest NULL this lane prefers to a bind it cannot check (probe: 543 unique owners, 646 duplicated). |
| `contains` | **yes** — relationship | One edge per owned symbol, `source = ownerName`, after the single post-pass that drops an `exports` pair which would duplicate a `contains` pair. | `confidence: 1.0` — both sides are declarations this file just produced. Measured **12,055** edges (the 1,766 extra are instance-variable members, RUBY-D11), all 12,055 resolved, of which **6,671** are tie-break picks (`collRes`): the target had more than one declaration and production's tie-break chose one. Since RUBY-D2 the member's `qualifiedName` is `Owner.member`, which is the spelling a containment lookup can key on. |
| `exports` | **yes** — relationship + `ExportInfo[]` | Ruby has no export keyword, so a FILE UNIT is the exporting surface: top-level constants and defs publish `exports` with `source` = the path-derived file unit and `resolvedTarget: file-unit`, beside the `ExportInfo[]` payload. Refusals: singleton-class members, `private_constant` deletions, reopens/duplicates collapse to ONE unit, and unnameable symbols. **A file-scope `CONSTANT = value` is part of the surface** (RUBY-D5): the export pass always admitted an ownerless `constant` symbol — the missing half was the SYMBOL, whose branch required an owner, so 62 file-scope constants published nothing at all. | `confidence: 1.0` — the surface is the file's own declarations. Measured **1,425** edges, 1,423 resolved (2 ambiguous). The payload channel is live too, so a consumer reading `ExportInfo[]` sees the same fact the edge carries. |
| `imports` | **yes** — relationship + `ImportInfo[]` | `require` / `require_relative` / `load` / `autoload` publish ONE `imports` edge per required path (source `Global` with `fileLevel: true` — the store rewrites that to the project-relative path, see the note below — plus `requireMethod` and `resolution: file-relative` for `require_relative` and `load-path` for a bare `require`), beside the `references` row AND the `imports[]` payload record — **the same fact in three channels**, which is this family's convention for load directives (`pushLoadFacts`). **When the path names a file in the project the edge carries `importProjectFile`** (RUBY-D4), verified by the arbiter against the run's own admitted file list through the shared guard in `src/ast/file-claim.ts`; candidates are the file-relative and project-relative spellings, each with and without `.rb`, PLUS the LOAD-PATH ROOTS a ruby project puts on `$LOAD_PATH` (`lib`, `spec`, `test`, `app`, `ext` — RUBY-D13), PLUS every ANCESTOR directory of the requiring file relative to the project root (the `$LOAD_PATH.unshift(File.expand_path("..", __dir__))` idiom — RUBY-D23), with the written spelling tried before the `.rb`-appended one so `load "rake/clean.rb"` cannot become `clean.rb.rb`; the guard confirms existence, extension and the admission cap, so an unconfirmed path carries no claim rather than a wrong one. **A path the INTERPRETER provides carries a `languageNamespace` citation instead** (RUBY-D14) — `RUBY_STDLIB_REQUIRES` is a closed list and a GEM (`rspec/core`, `grpc`) is never cited. | `confidence: 1.0` — a literal path in a `call` node. Measured **1,303** edges: 30 resolved, 12 ambiguous, **1,139 verified**, **122 unresolved** — a gem path (`grpc`, `google/protobuf`, `rails/generators`, `rubocop`, `redis`, `async`, `webrick` — a BUNDLED gem, deliberately uncited), a generated `_pb` file that is not admitted, or one of the 191 tracked-but-absent files. |
| `references` | **yes** — relationship | The same load directives as `imports`, in the reference channel: `require` / `require_relative` / `load` / `autoload` string paths with source `Global` (the file unit; the store rewrites `fileLevel` rows to the project-relative path and keeps the spelling in `metadata.scopeName`). The same `importProjectFile` claim rides here, so the pair agrees one-for-one. | `confidence: 0.9` — the path is structural but the reference channel does not promise a symbol behind it. Measured **1,303** edges: 30 resolved, **1,114 verified**, **147 unresolved** — one-for-one with `imports`, which is the pairing the next section argues for. |
| `uses` | **yes** — relationship | Instance-variable **reads**, marked `memberRead`, including a read OUTSIDE any method body (attributed to the file-level owner — a class-body or DSL-scope `@x` is a real read). Writes stay silent, including compound-assignment LHS and multiple-assignment targets. ActiveRecord association macros publish `uses` marked `activerecordMacro`. | `confidence: 0.9` on a member read, **0.8** on an ActiveRecord macro — the macro names a class the string does not prove. **An instance variable is a MEMBER, not a dangling name** (RUBY-D11): the first ASSIGNMENT of `@x` under a named class publishes a `property` symbol carrying `qualifiedName = Owner.@x`, its `contains` edge follows from the symbol list, and a read is spelled `Owner.@x` — the exact key the store's strategy-1 match answers. A READ-ONLY ivar gets no symbol and its row stays an honest gap (the declaration site is the assignment). Measured **4,757** edges: **3,887 resolved**, 84 ambiguous, 786 unresolved (read-only variables, and the variables of a FOREIGN singleton receiver — `def @app.x` — which this lane refuses on both sides since `@x` there is `@app`'s, not the class's, RUBY-D19). |
| `overrides` | **yes** — relationship | A subclass method whose name is also declared by a locally identified base or by a project companion entry. **The target keeps the base the edge names, `Owner.member`** (RUBY-D3) — the verified branch uses the declaring class IN THIS FILE, the first-parent guess uses the written base's leaf — and that spelling is answerable only because the member publishes `qualifiedName` (RUBY-D2). The base also rides `metadata.overridesOwner`, so the identity survives a re-spelling. **A base this FILE does not declare but the LANGUAGE does cites the standard library** (RUBY-D16) instead of excusing itself, and the two claims are mutually exclusive on one row by the arbiter's own rule. **A base written WITH a scope states its cause too** (RUBY-D17) — the guard used to require an unqualified base, so `class X < Vendor::Client` was unresolved AND silent. | `confidence: 0.95` for an in-file declaration, **0.65** for a name-only companion match, and **0.5** with `reasonCode: "first-parent-guess"` when the base is external and unverifiable — a declared guess rather than a dropped edge. Measured **2,595** edges: **483 resolved**, 218 ambiguous, **60 unresolved**, **425 verified by the citation** and **1,409 carrying a DECLARED cause** (`baseBeyondRunScope`). Before RUBY-D2/D3 the same rows read `0 resolved` — not one of the 2,595 was answerable; before RUBY-D17 1,271 of the unresolved rows carried no stated cause at all. |
| `extends` | **yes** — relationship | The Ruby superclass (`class Child < Parent`) when the base is a statically nameable constant path, plus the factory spelling `K = Class.new(Base)`. `extend` is NOT here (RUBY-D1): it composes a module into the singleton class and publishes `mixes_in`. | **The base is spelled as the source writes it** (RUBY-D12): a scoped base keeps its path, a bare one keeps its leaf, and the LEXICAL RETARGET re-spells a bare base to the path ruby's own constant lookup resolves when the FILE declares that name in the declaring class's scope (`metadata.retargetedBy: "lexical-scope"`). A base the file does not declare keeps its written spelling — the resolver's job, not a guess. A Core/stdlib base (`StandardError`, `Struct`) carries the `languageNamespace` citation. | `confidence: 1.0` — the superclass field is a grammar field, and `isRubyStaticSuperclassName` is a character scan exported so the oracle shares it instead of keeping a drifting copy. Measured **1,895** edges = 1,886 nameable superclass clauses + 9 factory superclasses, exactly (see the probe reconciliation in the cell, `validation/m14/verification/RUBY-CELL-2026-10-21.md` §4C). Resolved **1,324**, ambiguous 386 (a leaf shared by several namespaces the file does not declare), unresolved 156 (a base outside the corpus), 29 verified by the citation. |
| `implements` | **no** — ruled undecidable | **RULED UNDECIDABLE, rung R1+R2 named and measured.** R1 (bump the grammar package to a build whose inventory has the construct) is **measured unavailable**: npm's newest `tree-sitter-ruby` is 0.23.1 and a build of that source against the wired build has a named-type delta of added 0 / removed 0, so there is no newer inventory to bump to. R2 (clone, patch, `tree-sitter generate`, `tree-sitter build --wasm`) is mechanically available but its fire measurement is **0**: an AST-verified patched conformance rule fires on **0 of the 989 admitted files**, and narrowing to the 11 conformance-shaped node types turns the 69 files that merely contain the TOKEN `implements` into 0 files carrying a conformance NODE. The pinned build declares 0 of 9 candidate conformance node types, with the positive control firing 4/4 in other grammars. | No confidence is claimed, because no edge is emitted. What IS claimed is a **zero over the whole admitted population** (0 rows of 989 files) plus the ruling: Ruby's grammar has no interface/conformance production, duck typing is not declared conformance, and the value this lane used to publish here was a mixin wearing the wrong name — it now publishes `mixes_in`. The rung ladder and its citations are in `validation/m14/verification/RUBY-CELL-2026-10-21.md` §5. |
| `instantiates` | **yes** — relationship | `X.new` on a constant receiver. A receiverless `new` names the enclosing class and is marked `resolvedTarget: "enclosing-class"` — and that includes the BARE `new` (RUBY-D25), which parses as an identifier rather than a call: `def self.make_params; new; end` constructs `ParamList`, and the row it used to publish (`calls:new` on a symbol no project declares) is gone. In an INSTANCE method a bare `new` would be a call on the object, so nothing is claimed there. Expression and variable receivers emit nothing (`X.new(...).new` constructs an anonymous class, and the guard says so). **A CORE or STANDARD-LIBRARY class carries a `languageNamespace` citation** (RUBY-D8) with `languageNamespacePolicy: "strict-absent"`, read from two CLOSED sets (`RUBY_CORE_CLASSES` — defined with no `require`; `RUBY_STDLIB_CLASSES` — shipped with the interpreter). A project class and a scoped path carry no citation: the closed list is the guard against a "capitalised identifier" heuristic. | `confidence: 0.9` — the receiver is a constant path, but whether the class is the caller's enclosing class is an inference. Measured **3,425** edges: 1,830 resolved, 236 ambiguous, **1,278 verified by the citation** (Class 578, OpenStruct 187, Hash 109, StringIO 83, Object 64, Set 46 and the rest of the interpreter's own classes), 81 unresolved, `extFAIL 0`. The target is retargeted to its scope path on the same in-file proof as `extends` (RUBY-D12). |
| `mixes_in` | **yes** — relationship | **Canonical mixin composition (RUBY-D1, 2026-10-19).** `include M` / `prepend M` compose M into the class's ancestor chain, `extend M` into its singleton class; source = the composing class/module, target = the mixin, `metadata.mixinType` keeps the keyword spelling. DECIDED BY THE STATIC SELF-TYPE, NOT BY THE NAME: `def self.x` is a `singleton_method` NODE and `def x` a `method` NODE, so whether `self` is the class or an instance is a node-type question. Refused, with the count: a receivered call (`cls.extend(X)`, `self.extend`), an instance `self`, a top-level `self`, a non-constant target (a lower-case identifier is a local, and in RSpec a `let`), a class-answering a name it defines itself, and a call whose enclosing scope names NO class (`Class.new { }` on a local's RHS — 20 rows). | `confidence: 1.0` — a constant-argument composition inside a class body is a token fact once the self-type is read off the node type. Measured **396** published rows: 322 resolved, 34 ambiguous, **19 unresolved**, **21 verified by the Core/stdlib citation** (`Enumerable`, `Comparable`, `Forwardable`, `Monitor`, `Observable` — RUBY-D14). The count moved 543 (first emission surface) → 416 (after the four impostor classes) → **396** (after the named-owner refusal), each step a measured refusal. Located 396 of 396 in the trees by `script/m14/ruby-mixin-impostor-census.ts`, impostors A/B/C all **0**. |
| `part_of` (canonical) | **no** — ruled undecidable | **RULED UNDECIDABLE, rung R1+R2 named and measured.** Same grammar finding as `implements`, measured separately: R1 unavailable (no newer inventory), and an AST-verified `part_of` rule fires on **0 of 989 files** — the single file that contains a plausible textual marker carries no containment node, so the token census (1 file) and the AST census (0 files) disagree and the AST is the one that counts. The relations Ruby DOES have here are `contains` (a member is part of its owner) and `mixes_in` (a module joins an ancestor chain), and both are already published under their own labels — 0 new-information rows. | No confidence is claimed, because no edge is emitted. Claimed: **0 rows over the whole admitted population**, plus the near-miss census showing the relation is already published under `contains` and `mixes_in` rather than lost. Rung ladder: cell §5. |
| `renders` | **no** — ruled undecidable | **RULED UNDECIDABLE, rung R1+R2 named and measured.** Ruby has no template/render production in the grammar and no static binding from a render call to a template: `render :show` / `render json: x` name a SYMBOL or a computed value, so any rule would be a name/call filter, which is the impostor test this fleet has already refuted (a filter on the NAME cannot separate a construct from its impostor). Measured: R1 unavailable, and an AST-verified renders rule fires on **0 of 989 files** (36 files contain the token; 0 carry a render node). | No confidence is claimed, because no edge is emitted. Claimed: **0 rows over the whole admitted population**. A `render` call is still published as a `calls` edge to the method name, which is the fact the analyzer can stand behind — the template relation is the part that is not statically decidable. |
| `decorates` | **no** — ruled undecidable | **RULED UNDECIDABLE, rung R1+R2 named and measured.** Ruby has no decorator production: the popular decorator gems are `Class.new` wrappers, `SimpleDelegator` subclasses and `def_delegators` macros, which the grammar cannot distinguish from an ordinary class or an ordinary method call without executing the DSL. Measured: R1 unavailable, and an AST-verified decorates rule fires on **0 of 989 files** (0 files even contain the token). | No confidence is claimed, because no edge is emitted. Claimed: **0 rows over the whole admitted population**, and the wrapper classes and `def_delegators` macros are still published as `class` symbols and `calls` edges — the decoration RELATION is what is not statically decidable. |

**Two notes on how to read that table.**

- **`RUBY_BUILTINS` is a suppression list, not a judgement about the language** — adding a name
  that is not already in it is always wrong, and widening it is the one move this campaign
  forbids: **a row one does not want is a census entry, not a builtin.** A working-tree experiment
  that added `"new"` to it suppressed the whole instantiation convention and broke seven fixtures;
  the episode and its measurement are recorded in the cell §10.
- **`part_of` carries a `(canonical)` marker**: `verify-doc-truth-emissions`'s alias map keeps a
  ten-kind surface and maps the underscore-stripped `partof` onto `contains` (an adaptation other
  lanes legitimately use). Without the marker, this row's *no* would be graded against `contains`
  — which IS live — and the gate would report a FALSE_NEGATIVE on a true claim. The marker keeps
  the row's own name from being read as another kind's name; `renders`, `decorates` and `mixes_in`
  need none, because their stripped spellings name no engine kind. **The gate's ten-kind surface
  against the fleet's fourteen-kind ontology is a gap in the gate, not in this page** — reported,
  not worked around anywhere else.
- `Dependency` / `Related` are enum ALIASES of `uses` / `references`, not separate types, so they
  are not rows here.

### CORRECTION 2026-10-19 (ALL-OUT-OF-ALL phase 2) — which rows of the handover state below are STALE

The handover section that follows was written when this analyzer emitted 8 of the 10 labels; it says
`imports` and `exports` are never emitted. **That is no longer true and this wave re-measured it**: the
cap-50 arm (`incoming-gate ruby rb 50`, 50/50 parsed of 989 admitted `.rb` / 15 repos) reads
`imports` **64** and `exports` **59** edges, and the whole ten-label surface fires. The handover
paragraphs are kept below for provenance (their import-payload pairing argument is still the reason
BOTH the edge and the payload exist), but a reader must not take the "silent types" claim from them.
Also corrected above: `mixes_in` is the canonical mixin value (RUBY-D1 relabel), `implements` is ruled
not applicable, and `extends` no longer carries `extend`.

## The deep round, 2026-11-28 — what the review found, and what each finding cost

This round began as a review and ended as eight changes. The review's own shape is worth recording,
because the defects it found were not of one kind.

**What was already good, and is not changed here:** the refusal discipline (a wrong edge is worse than
a missing one) is real in this file and repeatedly measured — the mixin discriminator's 147 impostors,
the `Global` attribution refusal, the `define_method` template-name refusal, the `anonymousScopeBinding`
declaration. The walk's local-binding pre-scan is the reason Ruby's bare-identifier ambiguity does not
produce fabricated `calls` rows, and it covers `left_assignment_list`, block/lambda parameters,
`exception_variable`, Ruby-3 pattern bindings and parameter defaults. Zero parse failures over the
population, 9 empty-result files, all 9 verified as comment-only or a single literal assignment.

**What was wrong was structural, and invisible to every count the lane already had:**

1. **The lane published no member identity.** `qualifiedName` was set only for a reopened class, so
every member's column degenerated to its bare name. Consequence: `overrides` targets were spelled
`Base.handle` and **0 of 2,595 resolved** — a naming problem wearing the costume of a resolution
problem. Fixing it by publishing the LEAF instead (java's, python's and rust's shape) was measured
first and bought **16 of 2,595**, because a ruby method name collides project-wide. The php lane's
`publishMemberIdentity` answer — publish `Owner.member`, keep the dotted target — is the one that
works, and it also stops a bare member read from binding to whichever same-named declaration sorts
first.
2. **Heritage was published where no resolver reads it.** `metadata.superClass` is prose; the store
reads `metadata.superTypes` into `brain_symbol.super_types`, and the gate's owner channel reads the
same payload. The class on the far end of every `class Child < Parent` therefore had NO ancestry.
3. **The lane never used the citation machinery at all** — `extOK` was 0 across 85,424 edges while
1,278 `instantiates` rows named classes the interpreter itself defines and 2,522 `imports`/`references`
rows named files inside the project.
4. **A file-scope constant was not a declaration**: 62 sites published neither symbol nor export,
while this document claimed the export surface is "top-level constants and defs".
5. **Two spellings for the file scope** — `Global` on calls/uses/references/imports and `rb_<stem>` on
exports. Both are rewritten by the store for `fileLevel` rows (`source_external = relativePath`, with
the analyzer's spelling kept in `metadata.scopeName`), so this is a documentation defect rather than a
graph defect, and the `imports`/`references` cells above now say what the code does.
6. **105 cause rulings carried a population this lane can no longer reproduce** (`989/989` against a
958-file admitted set), so clause 3 failed every run for a bookkeeping reason that hid the real
question. Re-fingerprinted from THIS run.
7. **The lane has only ever been measured in arm A.** The `--index` arm is byte-identical to the
`--index`-less one, and the reason is stated in the analyzer: `BB_RUBY_INDEX_CONSUME` is
**metadata-only** (`verifiedOverrides: 0`) and production never sets it. Production's
`PROJECT_INDEX_EXTENSIONS` names only `.sol`, so a ruby file is parsed with no context in production
too — the two arms agreeing is the correct behaviour, and the lane's cross-file mechanism is a
declared annotation, not a resolution path.

### The four ruled types, re-verified against the grammar

`implements`, `decorates`, `renders` and `part_of` are ruled undecidable at rung R2. The grammar
inventory was re-scanned for this round, independently of the ruling text: of the **253 node types** in
`grammars/tree-sitter-ruby/src/node-types.json` (tree-sitter-ruby 0.23.1, the source the wired wasm is
a build of), **0** match `/interface|implement/`, **0** match `/annotat|decorat|attribute/`, **0** match
`/render|template|view/` and **0** match `/compos|part_of|aggregat/`. That is grammar-absence, not
inconvenience — and the DSL-shaped alternative (`belongs_to` as `part_of`, `render :show` as `renders`)
is refused for the reason RUBY-D1 refused `implements`: a gem's convention is not the language's
construct, and a filter on the NAME cannot separate a construct from its impostor (147 measured
impostors on the one type where that was tried).

### The evidence for each change

| id | statement | falsifier that can fail | measured |
| --- | --- | --- | --- |
| RUBY-D2 | member identity `Owner.member` | `claim-census.mts` re-derives the owner from its OWN frame walk and refuses a member whose published identity differs, or a member of a METHOD given one | 16 → **7,704** qualified-name aliases |
| RUBY-D3 | `overrides` target = `Owner.member` | `ruby/member-identity` + `ruby/external-override` forbid the LEAF-only target; mutant `ruby/overrides-target-leaf-collapse` | **0 → 483** resolved |
| RUBY-D4 | require file claims | `claim-census.mts` stats every claimed path on disk and requires repo-relative POSIX spelling + `.rb`; three decoys (a gem name, a missing file, a `../` escape) must stay silent; the corpus arm re-checks **778** claims | 1,261 → **516** unresolved `imports`, 745 extOK |
| RUBY-D5 | file-scope constant is a declaration | `ruby/member-identity` pins the symbol AND the export (both halves disappear together); mutant `ruby/toplevel-constant-dropped` | 62 sites; `exports` 1,367 → **1,425** |
| RUBY-D6 | heritage where the resolver reads it | `claim-census.mts` refuses a class whose `superTypes` lacks the written base's leaf, and refuses a payload on a DYNAMIC base (`Struct.new`) | 1,895 class symbols carry ancestry |
| RUBY-D7 | a spelled receiver attaches `metadata.owner` | the gate's own owner-channel disclosure (`resolved 748 · declined 4,433`, plus the 1,172 withdrawn bindings it names) | see the trade below |
| RUBY-D8 | Core/stdlib citation | `ruby/core-class-claim` pins 3 positives and forbids the citation on a project class and on a scoped path; mutant `ruby/core-class-claim-dropped` | 1,359 → **81** unresolved `instantiates`, 1,278 extOK, `extFAIL 0` |
| RUBY-D9 | cause rulings name the measured population | the gate's clause 3 compares the fingerprint | clause 3 **ok** |

### The trade, stated rather than hidden

`calls` resolved **15,171 → 14,094** and unresolved **24,544 → 27,521**, because RUBY-D7 attaches an
owner and the store WITHDRAWS every owner-carrying row from the name rank
(`claimOwnerCarryingTargets`) before re-resolving it through the receiver: 5,181 rows became
`resolved 748 · declined 4,433`, and **1,172 name-coincidence bindings were withdrawn**. Those 1,172
were bare-name binds of a method leaf for a call on a type the PROJECT does not declare
(`Minitest::Spec#setup`, `File.expand_path`) — the `arbitraryTwin` class this programme prices at ~75%
wrong. Rows the graph can DETERMINE moved the other way: `resolved + extOK` is **30,319 → 32,552
(+2,233)**, `unresolved` 35,705 → 35,245, and `amb(decl)` 19,229 → 17,547.

### Wave 2, 2026-11-29 — five more statements, and the oracle kept honest

Wave 1 took the lane from "no member identity" to "a member is a name the store can answer". Wave 2
asked the next question: **which of the remaining walls were actually naming problems?** Four of the
five were, and the fifth was the oracle lying about five rows.

| id | statement | how it is checked | measured |
| --- | --- | --- | --- |
| RUBY-D11 | an instance variable is a MEMBER, declared at its first assignment (`property`, `qualifiedName = Owner.@ivar`, `contains` from the symbol list, read spelled `Owner.@x`) | `claim-census.mts` re-derives the ASSIGNMENTS from the tree and refuses any ivar symbol without one — which is also the pin for the read-only half: `@label` must have NO symbol | `uses` **14 → 3,889** resolved, 4,746 → 786 unresolved, `contains` +1,766 |
| RUBY-D12 | a scoped type publishes the PATH (`qualifiedName = <scope chain>::<name>`), and a bare base resolves through the LEXICAL SCOPE when the file declares it there (`metadata.retargetedBy: "lexical-scope"`, applied to `extends`/`instantiates`/`mixes_in`) | `claim-census.mts` re-derives the nesting from the source and refuses a mismatched path; the fixture's control (`class Outside < Shop::Item`) must pass through untouched; mutants `ruby/scoped-qualified-name-dropped`, `ruby/lexical-retarget-dropped` | `extends` 1,268 → **1,324** resolved, amb 558 → 386 |
| RUBY-D13 | `require` consults the LOAD-PATH ROOTS a ruby project sets (`lib`, `spec`, `test`, `app`, `ext`) | the corpus arm of `claim-census.mts` re-checks every claimed path on disk (1,025 claims) and the guard confirms existence/extension/cap, so a root with no file contributes nothing | `imports`/`references` extOK 745 → **1,114**, unresolved 516 → **147** |
| RUBY-D14 | the STANDARD LIBRARY is cited, the GEMS never are — the same closed-list mechanism extended to `extends` and `mixes_in` and to the require paths themselves | two decoys in the fixture (`rspec/core`, `grpc`) must carry no citation; the census refuses a citation outside `RUBY_STDLIB_REQUIRES` | `extends` 29 + `mixes_in` 21 + the stdlib paths, `extFAIL` still **0** |
| RUBY-D15 | the ORACLE mirrors all of the above, one rule on both sides: `__…__` pseudo-variables are not calls, a file-scope constant IS an export, ivar membership comes from the assignment (a method body's declarations belong to its class), the base is spelled as written, the lexical retarget is applied | the M12 arm itself — MISSING is the truth's own claim about the analyzer | unreached at its worst intermediate state (84/104 unexplained), **MISSING 0** and **0.7% / 0.3%** unexplained finally |

**A measurement worth recording from RUBY-D13.** The single largest unresolved `imports` target over
the whole population was `spec_helper` — 240 rows — and `spec/spec_helper.rb` was sitting in the same
repository the whole time. The guard was right (existence, extension, cap, inside the project); the
CANDIDATE SET was too small, because it only looked beside the requiring file and at the project root.
That is the shape of a false wall: not a missing mechanism, a missing spelling of one.

### Wave 3, 2026-11-29 — the member-level citation, the cause that was not stated, and the proof that `self` is this class

The first two waves fixed what the analyzer FAILED TO DECLARE. Wave 3 asked a different question of the
rows that were left: **which of them name something the interpreter ships, and which of them can the
file itself prove?**

| id | statement | how it is checked | measured |
| --- | --- | --- | --- |
| RUBY-D16 | a member call on a class the interpreter ships cites the language (`File.expand_path`, `Time.now`), and so does an override whose BASE is one (`StandardError#to_s`) — the same closed lists, the member channel | `member-language-claim` pins a positive row for each channel AND three decoys (a project class, a gem path, a variable receiver) that must stay silent; `claim-census.mts` C9/C10 re-derive the owner against the two exported sets and refuse a citation that co-exists with a declared cause; mutant `ruby/member-language-claim-dropped` | `calls` extOK **0 → 900**, `overrides` extOK **0 → 425** |
| RUBY-D17 | an override whose base is written WITH a scope states its cause too | the fixture pins the cause on a qualified gem base; the census checks the cause names the target's OWNER (the arbiter's property 3); mutant `ruby/qualified-base-cause-dropped` | `overrides` causeOK **138 → 1,409**, unresolved **1,756 → 60** |
| RUBY-D18 | a receiverless call whose name THIS FILE declares under the enclosing class attaches `owner` with `ownerEvidence: "lexical-self"` | `bare-call-owner` pins the positive row and three refuses (nowhere, sibling class, top-level def); `claim-census.mts` C11 re-derives membership from the symbol list; mutant `ruby/bare-call-owner-dropped` | 3,196 bare calls → **1,189 proved**: 941 resolve through the owner channel, **248 decline** because the class name is duplicated repo-wide |
| RUBY-D19 | an instance variable inside `def <other-object>.name` belongs to THAT object, not to the enclosing class | the differential's own truth reported the lane's only MISSING row here (rake's `@app`/`@called`); both sides now refuse on one rule, and RB-K keeps the RECEIVER-position read (evaluated in the outer scope). Pinned by a FIXTURE in wave 6 (`foreign-singleton-ivar`) because a rule found only by the differential was one refactor away from returning silently; the mutant for it is an INJECTION (the fix is an absence, so the only way to prove the forbids can fail is to add the row they forbid) | `uses` 4,760 → **4,757**, `contains` unchanged: three edges were wrong, not missing |

**RUBY-D19 is the round's most useful defect**, because the analyzer was the one that was wrong and the
oracle was right about ruby: `def @app.method_missing; @called ||= []; end` declares an instance variable
of `@app`, an object whose type no line in the file writes. Publishing it as
`TestRakeTopLevelFunctions.@called` was a confident statement about the wrong object. The rule is now
stated once on each side (`rubySelfIsForeignObject` / `selfIsForeignObject`) with the same carve-out —
the def's OWN receiver is evaluated in the enclosing scope, which is why
`def @cfg.memo` still reads `Watcher.@cfg` — and the differential's MISSING count is 0 on both sampled
repositories.

### Wave 4, 2026-11-29 — the vocabulary wall, and the manifest that answers it

Waves 1–3 fixed what the file could prove about ITSELF. Wave 4 asks the one question a per-file analyzer
must answer from the PROJECT instead: **the receiverless calls that are not the project's vocabulary at
all — whose are they?**

| id | statement | how it is checked | measured |
| --- | --- | --- | --- |
| RUBY-D28 | THE TEST VOCABULARY IS SHARED BETWEEN FRAMEWORKS — `describe`/`it`/`let`/`before` are defined by `minitest/spec` as well as by RSpec, and `assert_*`/`refute_*` by `Test::Unit::Assertions` as well as by `Minitest::Assertions` | `claim-census.mts` C12 now REQUIRES the shared names to be claimed in a minitest-only project and keeps `expect`/`eq` (rspec-exclusive) as the decoy — a census that still called them decoys would have pinned the defect as the contract | `calls` unresolved **19,063 → 12,070**, verified **8,889 → 15,882** (+6,993 rows claimed by the manifest the repository actually has) |
| RUBY-D20 | a receiverless call in TEST code whose name is in a test gem's own vocabulary carries `packageScope = {package, name}`, gated on the name, the file's test path, and the PROJECT's manifest (Gemfile or `*.gemspec` **development** dependency); a gem's module as receiver (`RSpec.describe`) is the same claim with `position: "receiver"` | `dsl-package-claim_test` pins five exact payloads plus two refuses; `dsl-claim-needs-test-code` pins gate 2 (the same vocabulary in library code carries nothing); `claim-census.mts` C12 re-reads the Gemfile/gemspec it wrote and refuses a package it does not declare, with `describe`/`it`/`helper_thing` decoys; mutants `ruby/test-dsl-claim-dropped` and `ruby/test-dsl-claim-wrong-package` | `calls` unresolved **26,869 → 18,706**, verified by the claim **8,889**, unverifiable **112**, refuted **0** |

**TWO MEASUREMENTS MADE THE DIFFERENCE, and both came from running the gate rather than reasoning about
it.** First: with the claim wired to the *Gemfile only*, it fired on 6 rows over the whole population,
because a library corpus declares its test framework in the **gemspec** (`export_policy`, gql-ruby's
`add_development_dependency "minitest"`, while its Gemfile names only `minitest-mock`). Second: once the
*analysis* side read the gemspec, the claim fired on 8,095 rows and the arbiter could verify **none** of
them (`ext? 8,095`) — the gate's own manifest reader did not read the file the framework lives in. The
reader was widened in the same commit as the analyzer, which is the rust lane's RUST-D39 rule applied
one language over: **a claim the arbiter cannot answer and a claim the analyzer cannot state are the same
defect seen from two ends.** After the widening: 8,889 verified, 112 unverifiable (a package no manifest
in that repository names), 0 refuted.

### Wave 5, 2026-11-29 — the variable whose type the file writes one line above

| id | statement | how it is checked | measured |
| --- | --- | --- | --- |
| RUBY-D21 | a call on a VARIABLE whose type the same file assigns exactly once (`r = Report.new`) carries `owner` with `ownerEvidence: "local-assignment"`, refused when reassigned, shadowed by a block parameter, or never assigned; otherwise the row keeps `receiverVar` | `variable-receiver-owner` pins the positive row and the three refusals; `claim-census.mts` C13 re-derives the assignments and refuses a `receiverVar` decoy that was proved; mutant `ruby/variable-receiver-owner-dropped` | 2,196 rows proved; **700 resolve** through the owner channel, 1,891 decline on a duplicated class name; arm `resolved` 13,846 → **13,750** (−96), DISCLOSED |

**The count went DOWN and that is the finding, not a defect to hide.** Attaching an owner withdraws the
row from the store's name rank (RUBY-D7's rule), and the owner channel declines when the class NAME is
declared more than once in the repository — so 2,196 rows that used to be bound by name coincidence (or
left unsettled) now carry a TRUE identity and 700 of them resolve through it. The alternative — leaving
them as bare names the name model may bind to a different class's method — is the `arbitraryTwin` class
this programme prices at ~75% wrong, and it is exactly the trade RUBY-D18 made for bare calls.

### Wave 6, 2026-11-29 — the last three walls that had evidence behind them

| id | statement | how it is checked | measured |
| --- | --- | --- | --- |
| RUBY-D22 | a call on an INSTANCE VARIABLE whose type its own CLASS assigns exactly once carries `owner` with `ownerEvidence: "member-assignment"`; refused on a second assignment (even `= nil`) and on a read-only ivar, and the SCOPE is the class, so one name in two classes is two members | `ivar-receiver-owner` pins three positives (including the same `@shared` proved separately under two classes) and two refusals; `claim-census.mts` C14 re-derives the assignment count; mutant `ruby/ivar-receiver-owner-dropped` | 601 rows proved; arm `calls` resolved 13,750 → **13,726** (disclosed) |
| RUBY-D23 | the require candidates include every ANCESTOR directory of the requiring file (the `$LOAD_PATH.unshift(File.expand_path("..", __dir__))` idiom), and the written spelling is tried before the `.rb`-appended one so `load "rake/clean.rb"` cannot become `clean.rb.rb` | `claim-census.mts` C15/C16 pin both against a real on-disk tree (`spec/dummy/test/test_helper.rb`, `lib/rake/clean.rb`); no mutant, because the fixture runner walks ONE directory level and cannot express a deeper ancestor — the census is the pin and says so | `imports`/`references` unresolved **147 → 122**, 25 more verified |
| RUBY-D24 | the stdlib require list learns the DEFAULT GEMS it was missing (`open3` 4 rows, `ipaddr` 2, plus `abbrev`, `fiddle`, `io/nonblock`, `pstore`, `drb`, `rinda`), and a BUNDLED gem (`webrick`) stays uncited | `stdlib-requires` gains both positives and the `webrick` decoy — which is what makes the boundary DEFAULT vs BUNDLED a pinned fact rather than a judgement; mutant `ruby/stdlib-require-list-narrowed` | 6 rows verified; the decoy silent |

**A note on the missing mutant for RUBY-D23.** The fixture runner walks one directory level below
`validation/m14/fixtures/<lang>`, so a fixture cannot place the requiring file deep enough for an
ancestor root to be the only candidate. Rather than invent runner configuration for one test, the pin
is `claim-census.mts` C15/C16, which builds the tree exactly (two nested directories plus the files)
and fails if either candidate class stops firing. That is a real falsifier — it runs in the same
battery — and the gap is stated here rather than left for a reader to discover.

### The second oracle: the whole corpus, both directions

`script/m14/differential.ts` samples 60 files per repository with a rotating draw, which is the right
instrument for keeping a lane honest over time but is NOT the same as checking the whole population.
`script/m14/ruby-oracle-verify.ts` runs EVERY file of a repository and reports both directions
(`MISSING` = truth rows the analyzer lacks, `UNEXPLAINED` = analyzer rows the truth lacks). Running it
over rack's 95 files after wave 6 was the most productive half hour of the round: it turned up nine
disagreements across four labels, and they resolved into one spelling defect and five truth-side gaps
(RUBY-D26), plus one real analyzer inconsistency (RUBY-D25, the bare `new`).

| label | truth | covered | analyzer | unexplained |
| --- | --- | --- | --- | --- |
| calls | 2,005 | 2,005 | 2,005 | 0 |
| contains | 1,126 | 1,126 | 1,126 | 0 |
| exports | 155 | 155 | 155 | 0 |
| extends | 29 | 29 | 29 | 0 |
| imports | 341 | 341 | 341 | 0 |
| instantiates | 254 | 254 | 254 | 0 |
| mixes_in | 15 | 15 | 15 | 0 |
| overrides | 114 | 114 | 114 | 0 |
| references | 341 | 341 | 341 | 0 |
| uses | 177 | 177 | 177 | 0 |

**`AGREED on this population (both directions)`** is the verdict line, and it is the strongest oracle
statement this lane can make: two independent derivations (a frame-based walk and an AST-driven rule
set), one population, nothing left on either side.

**One list, two derivations (RUBY-D27).** The analyzer and the oracle each carried their own list of
names that belong to the LANGUAGE rather than to a project symbol, and they had drifted: 173 names
against 152, with 32 present on only one side. Zero disagreements survived that only because the sampled
slices never contained the difference — luck, not parity. The truth now imports the analyzer's exported
list and adds only the names it suppresses that the analyzer handles through a separate predicate
(`__dir__` and the other pseudo-variables, the visibility directives, `new`/`allocate`), each with that
predicate named in the comment. **A language FACT may be shared; a DERIVATION may not** — how a row's
source, target and spelling are decided stays two independent implementations, which is what makes the
agreement mean anything. Precedent: `isRubyStaticSuperclassName` was exported for the same reason.

**What the two instruments are for, so neither is mistaken for the other.** The DIFFERENTIAL samples,
so it survives corpora too large to verify and keeps a permanent regression baseline; the VERIFY run
covers every file of ONE repository, so it can catch a rare shape (six of the nine disagreements were
one row each) at the price of being expensive. A lane that reported only the differential would have
missed all nine.

### What is left, and why it is not this file's to fix

`calls` **12,070** (the receiver names no type: a call chain, an ivar or variable whose single
assignment the file does not prove, or a bare name whose only declaration is in another FILE — the
test-DSL vocabulary these once dominated is claimed by RUBY-D20/D28, and the provable variable/ivar
receivers by RUBY-D21/D22),
`overrides` **60** (the leaf-collapse reopen, where "beyond this run's reach" would be the wrong
statement), `uses` **786** (read-only instance variables — the USE is a fact, the DECLARATION is not),
`extends` **156 + 386 ambiguous** (a base outside the corpus, and a leaf shared by several namespaces
the file does not declare), `imports`/`references` **119 each** (a gem path — `webrick` is a BUNDLED gem
and stays uncited — a generated `_pb` file the admission list does not hold, or one of the 191
tracked-but-absent files). Each needs evidence a per-file analyzer does not hold: a **gem/framework
member index** in the store and a **macro/DSL expansion pass**. That is a store decision, not a lane
emission — and the ask is written out, with its acceptance test and its refusals, in
`validation/m14/verification/RUBY-STORE-PROPOSAL.md`; the honest alternatives are priced in
`validation/m14/verification/RUBY-STATE.md` §4.

## Handover provenance, 2026-10-05 — re-measured, and still the record

### Handover baseline: production-path firing check

`NFILES=200 bun script/m14/firing-check-v2.mjs RUBY`, corpus
`<corpus-root>/ruby`, 200/200 parsed: **8/10 fired**, `imports[] 214 in 120 files`,
silent `imports exports`.

Two facts about that instrument that this lane's own numbers confirm, because they are
recorded here rather than taken on trust:

- **The silent `imports` is not a gap.** `ParseResult` (`src/ast/types.ts:206-216`) carries
  `imports: ImportInfo[]` on a channel separate from `relationships`, and
  `parallel-indexer.ts:2169` persists it to the `brain_import` TABLE. `firing-check.mjs`
  (v1) tallies only `res.relationships` and compares against the `types.ts` value
  `brain_import`, a string no emitter produces, so it is structurally unable to observe an
  import. This lane's 200-file corpus census re-measures the pairing directly: **118 import
  records and 118 `references` edges across the same 100 files**, one for one.
- **The score moves with `NFILES`, so it is re-run at more than one value.** The instrument's
  own header records Ruby scoring 1/10 at `NFILES=25` and 8/10 at `NFILES=200` on this
  corpus, because 25 drew only `enc/trans/*-tbl.rb` encoding data tables.

### `ruby` is NOT one of the 100 DERIVATION findings

`bun script/m60/rel-type-coverage-gate.ts --langs=ruby`: CHECK 1 DERIVATION **clean**, CHECK 2
REACHABILITY clean (traversal default is 10 of 10), CHECK 3 AGREEMENT clean, CHECK 4 ENUM clean,
`baseline: 104 recorded, 0 NEW, 104 repaid`. Every type this analyzer emits has an independent
oracle derivation, so nothing here is stored and compared against nothing.

### The ontology arbiter exits 2 for ruby, and the reason is narrower than it prints

`bun script/m14/ontology-coverage-gate.ts ruby` exits 2 with:

> `ontology coverage gate — no RULING SOURCE for ruby.` … `Neither RULED_BY_LANG.ruby nor
> script/m14/spec/ruby-completeness.json supplies one.`

`script/m14/spec/ruby-completeness.json` **does exist** and carries **25 `RULED` decisions**
(RUBD1-RUBD15, RB-A-RB-K, M3710-COMPANION) — so the message's second clause is misleading. The
gate's guard (`script/m14/ontology-coverage-gate.ts:409-417`) does not ask whether the spec file
exists; it asks whether `rulingFor()` finds a ruling for **any un-emitted type**, and
`rulingFor` (line 330-369) requires a `status: "RULED"` decision whose `resolution` both mentions
the type name and passes a `/ontology|emits|excluded|type/` keyword filter. Measured over the
spec:

| un-emitted type | decisions mentioning it | gate verdict |
|---|---|---|
| `exports` | **0** | `RULED-UNJUSTIFIED` |
| `imports` | **0** | `RULED-UNJUSTIFIED` |

The one decision whose text contains the string `export` is **RUBD13**, and it is about a
different thing entirely — `exported isRubyStaticSuperclassName`, a helper the analyzer and the
oracle share. So the arbiter is right for the wrong-stated reason: **the lane has never ruled
either of its two silent types.** That is the finding, and it is repairable in this lane's own
tree — `script/m14/spec/ruby-completeness.json` is per-language and the gate names it as the
lane-owned place for a ruling. The rulings are added below.

`RULED_BY_LANG` inside `ontology-coverage-gate.ts` is a shared file and was **not** edited; it
is master's to change.

### The two ruled types, and what the previous ruling for `exports` was missing

The `exports` row above carried a **prose** justification — "Ruby has no module-level export
construct" — and no measurement. That is the exact shape the ontology gate exists for: prose
alone is not a ruling. It is re-derived from the parse tree below rather than restated.

<!-- DERIV_EXPORTS_RUBY4 verdicts land here as each is measured -->

### What a consumer actually receives

Emitting a type is not the same as a graph query returning it. Over 1,200 real files and 101,017 emitted
relationships, two silent filters sat between them:

| | before | after |
|---|---|---|
| reachable with **no** `relationshipTypes` argument | **57.4%** | **73.7%** |
| reachable with an explicit filter | 73.7% | 73.7% |

(Corpus-wide denominator: 101,017 edges over 1,200 parsed files of 8,528, with declared
names indexed from **all** of them. An earlier version of this section reported 34.3% → 50.5% —
both figures came from a probe that indexed only the files it parsed, so any edge into an
unsampled file read as unresolved. Same defect and same fix; the magnitude was a sample
statistic. Review §30.)

`graph-engine.ts` defaulted the traversal to four of the eleven types, so **22.2% of every emitted
relationship was excluded before the query ran** — including `contains`, the parent-to-member edge, which
left a traversal unable to descend from a class to that class's own methods. It was also undeclared: the
function reports every cap and budget through `truncated` / `truncationReason` and said nothing about this.
The default is now every type, and a caller's filter is declared. That also removed a three-way
disagreement between the repo's graph paths, two of which already returned everything.

The remaining **26.3%** is not a type problem: it is edges whose target resolves to no symbol, which every
graph query excludes — and all 26,578 are accounted for. **76.3%** of the gap is `calls` to external
framework DSL that no repository in the corpus declares (RSpec's `it`/`let`/`assert_equal`, Minitest,
`I18n.t`); **18.1%** is `uses` where an ivar read targets a *value*, not a symbol; **4.2%** is
`references` where `require` names a gem outside the project. Every cause is a fact about Ruby or about
the dependency set — **not one is a fabricated edge**. Review §27–§30. The structure is a language fact — `contains` and `overrides` resolve at 100% because
both sides are declared symbols, `references` at 2.9% (a require target is a *path*) and `uses` at 5.0% (an
ivar read targets `@foo`). `references` is the sharpest case: **1,194 edges emitted, stored, and invisible to graph traversal.**
The reachability figures are a **lower bound** on production resolution, which
`parallel-indexer.ts resolveRelationships` does more thoroughly than this measurement — review §25.

**Measured, and it changes the fix.** Splitting those `references` edges by require method over three
corpora (rails, rubocop, mastodon) inverts the picture:

| require method | share of edges | names a file in the project |
|---|---|---|
| `require_relative` | 8.9% | **100.0%** |
| `require` (bare) | 89.4% | **0.0%** |
| `autoload` / `load` | 1.8% | 0.0% |

So most of the 2.9% is **correct**: `require "active_support"` names a gem that is not in the
repository, and no join can turn it into an in-project symbol without fabricating one. The genuinely
actionable slice is `require_relative`, and it is 100% actionable — every one of those targets is a real
file. The blocker is that both resolvers (`storeResults:2931`, `resolveRelationships:3078`) are
name-based only, and `brain_relationship` has no `target_file_id` for a file-level fact. Correcting the
earlier proposal: the facts are not unreachable —
`intelligence/analysis/dependencies.ts:85` already joins `brain_relationship + brain_import`; they are
invisible to *graph traversal* specifically. Review §27.

**All 8 of the emitted types now have an independent oracle derivation.** `contains` and `references`
were in no audited set and had no derivation at all — ~34% of the payload, correct as emitted and verified
by nothing. Both are now derived in the standalone oracle and audited, which is what made the two identity
defects below findable at all: both are *containment* facts.

**Full corpus, 8,528 `.rb` files, all 8 emitted labels** (`rb-corpus-census.ts` + the standalone
oracle `script/m14/ruby-truth.ts`, selected with `BB_RB_ORACLE`):

| reading | value |
|---|---|
| outside the audited set | **0%** — every emitted type has an independent derivation |
| MISSING | **281 (0.043%)** — `calls` 278, `instantiates` 1, `contains` 1, `uses` 1 |
| UNEXPLAINED | **317 (0.111%)** — `calls` 298, `instantiates` 19 |
| — of which cross-file (out of scope) | 3,740 |

**The oracle is single-file by construction, and that is accounted for separately.** It reads one file's
tree, so an analyzer edge whose target is *defined in another file* cannot be matched by it — not because
either side is wrong, but because the question is unanswerable from one tree. Those 3,740 edges
(`calls` 2,852, `uses` 568, `contains` 321) are reported as cross-file rather than folded into
"unexplained". Conflating them overstated the gap roughly sevenfold in an earlier measurement.

**The 317 that remain are the same-file, different-class case.** A helper defined in one class and called
from a sibling's method — `next_page` defined in an outbox controller and called from a contexts
presenter — is resolvable only by following an inheritance or `include` chain, which a single-file oracle
that reads one tree at a time does not build. Each has a named, reproducible example; none is an
unexplained disagreement about semantics.

### What the oracle is, and where it lives

`script/m14/ruby-truth.ts`, standalone by design. It used to be `deriveRubyEdges` inside the shared
`script/m14/differential.ts`, a file six language lanes rewrite; it was replaced wholesale six times
during this work, once by a PHP-derived generic keyed on node types (`method_declaration`,
`class_declaration`) that do not exist in the Ruby grammar, at which point the unexplained count measured
**80,761 (28.3%)**. The oracle contains **no regular expressions** — pure structural rules plus
character scans, so "no regex" is a property of the construction rather than a lint that can be
forgotten.

`script/m14/tmp/rb-oracle-agreement.ts` is a permanent **99-case** suite (74 positive, 25 negative) that
computes the analyzer's edges live, so it fails if either side moves. The negative half is the
load-bearing half: each case is a shape where the answer is *nothing*, because most of the large defects
here were rules that asserted more than the contract, and each was found by asking what the analyzer
does when it emits no edge at all.

### Four things that are easy to get wrong here, and cost real time to get wrong

- **`extends` carries its source under `source`, not `from`.** A probe reading `r.from` prints
  `undefined` and looks like proof the edge has no source — which is how one "correction" to this lane's
  oracle made things worse for two rounds.
- **`RUBY_BUILTINS` is the analyzer's *suppression list*, not a judgement about the language.** Adding
  an entry that is not in that list is always wrong, even for a name that looks obviously like a
  framework helper (`flash`, `redirect_to`, `params` are all emitted).
- **A mixin target must be a *constant*, and a member needs a *namable* owner.** `include local_account`
  publishes nothing (a lowercase identifier is a local, and in RSpec a `let`), and `attr_reader :site`
  inside `Class.new do … end` publishes no member because nothing names the class.
- **This grammar wraps the node you want.** `superclass`, `splat_parameter`, `destructured_parameter` and
  `exception_variable` all wrap the interesting child, and reading the field expecting a leaf returns
  nothing — silently, for the entire corpus.
**A SECOND READING OF THE SAME QUESTION, KEPT BECAUSE IT WAS TAKEN WITH A DIFFERENT ORACLE BUILD.**
This block is the staged-oracle-mirrors reading (`reviews/ruby/patches/differential-ruby-oracle-mirrors-2.patch`,
8 audited labels, full 8,528-file corpus). It is NOT in contradiction with the reading above — the two
were taken against different mirror sets, and the numbers differ for that reason rather than because
either is wrong. **The current same-file reading for this campaign is the gap census below the second
table: 813 files of `rack` + `gql-ruby`, `MISSING 99` / `UNEXPLAINED 176`, in
`validation/m14/measurements/ruby-differential-gap-2026-10-22.json`.**

**Full corpus, 8,528 `.rb` files, 8 audited labels** (`rb-corpus-census.ts` + the staged oracle mirrors):

| reading | value |
|---|---|
| outside the audited set | **0%** (was 34%) |
| MISSING | **3 (0.001%)** — `instantiates` 2, `calls` 1 |
| UNEXPLAINED | **507 (0.178%)** — `contains` 451, `calls` 31, `uses` 18, `overrides` 5, `instantiates` 2 |

The first number in this lane's history taken over the whole corpus rather than a stride. The 507 are
dominated by `contains` on symbols created inside a dynamic or `class_eval` block — the SIG-B class, where
the graph cannot say which class owns the member.

## Line numbers

Measured on **3,000 real files** with `script/m59/oracle-callsite.ts`, which re-derives every edge from the
tree and requires the target token to be present on the claimed line:

| | relationships | with a line | no line | **inconsistent** |
|---|---|---|---|---|
| before | 252,674 | 252,674 | 0 | **118** |
| after | 252,292 | 252,292 | 0 | **0** |

No edge lacks a line, and every remaining claim is either verified against the tree or explicitly declared
structurally uncheckable. The 118 were one bug: an expression receiver (`X.new(...).new`) constructs an
**anonymous** class, and the guard saying so sat *below* the emit, so the edge claimed the enclosing class
constructs itself on a line that does not name it.

## Unknown symbols

`script/m14/tmp/rb-payload-hygiene.ts` sweeps the whole published payload for names that name nothing —
empty strings, sentinels, interpolation templates, non-leaf paths, unstripped quotes or colons, whitespace,
and call syntax — each scoped to the labels where that shape is actually wrong. Over **8,528 files /
81,869 symbols / 702,948 relationships**: **13 occurrences in 2 classes**, and both are named in the
review. A name that reaches a consumer of the graph and resolves to nothing is the failure this exists to
catch, and before this sweep nothing had ever looked.

## Known cross-cutting issue, not fixed here

`SYMBOL_NAME_DENYLIST` contains `"unknown"` for every language, and `parallel-indexer.ts:2181` silently
drops a symbol with that name. `Logger#unknown` — one of Ruby's five standard log severities, mixed into
ActiveSupport's `ColorizeLogging` — therefore never reaches the graph. Shared-file finding; recorded rather
than patched from this lane.

## Scope rules that are easy to get wrong

- **A name a parameter default ASSIGNS is a local of the method.** Ruby evaluates a default in the
  method's own scope, so `def all(all_queries: (seen = true))` makes `seen` a local and `return nil if
  seen` is a local read. A default that *calls* something is a real call site. Both are handled
  (`extractParamDefaultBindings` + `walkParamDefaults`).
- **A bare identifier is a local read if it is a parameter, a block/lambda parameter (including splat and
  destructured forms), an assignment target anywhere in the enclosing body, a pattern-matching binding, or
  an `exception_variable`; otherwise it is a method call** — which is how Ruby resolves it, at
  parse-of-scope time.
- **`private` / `protected` / `public` are declarations in every form** — bare keyword, symbol-list, and
  the call node alike. None is a call edge.
- **An anonymous dynamic class's members are declared, not reparented.** `anon = Class.new(Base) do … end`
  binds a *local*, so its members belong to a class with no name. The owner is left alone (a local has no
  symbol, so reparenting would trade a false edge for a dangling one) and the binding is **declared** in
  `metadata.anonymousScopeBinding` on the member symbol and on the `uses` edge. The marker resolves to the
  **innermost** enclosing anonymous class and works for both the class-body form and the method-body form,
  which is the one real code writes.

## Supported AST shapes

- Root `program` and nested module/class `body_statement` containers; `singleton_class` (`class << self`)
- `method` and `singleton_method`, including keyword, splat, hash-splat, block, destructured and
  forwarding parameters, and **endless** bodies (`def f = expr`, which have no `body_statement`)
- `call`, `argument_list`, `scope_resolution`, `simple_symbol`, `string`, class-body `assignment`
- `if`, `unless`, `while`, `until`, `for`, `case`, `rescue`, `elsif` and their postfix `*_modifier` forms
- Ruby 3 pattern matching: `in_clause`, `array_pattern`, `find_pattern`, `as_pattern`, `keyword_pattern`

The extraction walk is iterative and linear in AST nodes; overrides use maps and sets; contains edges are a
single post-pass. No nested symbol/relationship scan is used for ordinary extraction.

## Supported constructs

| construct | node type | what it produces |
| --- | --- | --- |
| method definition | `def` | `function` symbol |
| method call | `call` | `calls` edge |
| constant assignment | `const_op_declare` / `const_decl` | `constant` symbol |
| class definition | `class` | `class` symbol |
| module definition | `module` | `module` symbol |
| `require` | `call` to `require` | `imports` edge |

## Regex inventory

**Zero.** The analyzer contains no source-text regex doing syntax work; names come from grammar fields and node positions.

## Differential ground truth

- Result `validation/m12/results/ruby-differential.json`: `passed: true`, expected **37**, truePositive 37, falsePositive 0, falseNegative 0, unknown 0, precision 1, recall 1 — over three fixtures (`Service.rb`, `BaseService.rb`, `Negative.rb`), `kind: per_analyzer_differential:ruby`, `truthSource: manual_audit`. **Corrected 2026-10-22:** this line used to cite `r-differential.json`, which is `kind: per_analyzer_differential:r` — the **R language's** file (expected 46), not Ruby's. The section below had always cited the right one, so the page carried the same fact under two filenames and one of them was another language's.
- **The oracle-vs-analyzer arm, re-derived 2026-11-28** (`bun run script/m14/differential.ts --lang ruby`, journal cleared): rake **100% truth coverage, MISSING 0, 2 unexplained (0.1%)** of 2,769 analyzer edges; rack **100% coverage, MISSING 0, 2 unexplained (0.1%)** of 2,960. Two defects were found by that arm in this round, both in the ORACLE rather than the analyzer, and both were violations of this lane's own rule that the two derivations must use one rule:
  1. the oracle listed only `__dir__`/`__FILE__` of ruby's pseudo-variable family, so `events << [self, __method__]` (rack `test/spec_events.rb`, **5 rows**) derived a truth edge the analyzer rightly never publishes — the analyzer suppresses EVERY `__…__` name. MISSING 5 → **0**.
  2. the oracle still said "a PLAIN constant assignment publishes NO export, so the factory form is the only assignment spelling in the surface", which was a description of the ANALYZER's missing symbol (RUBY-D5) rather than of the language; and its external override candidates were spelled with the whole written base while the analyzer now uses the base's LEAF (the spelling a member's `qualifiedName` uses). Both reconciled — a superset here manufactures MISSING rows and a narrower set manufactures unexplained ones, which is exactly what the two changes did in opposite directions before they were fixed.

## Corpus validation

- Corpus `validation/m12/results/ruby-corpus-errors.json`: corpus `rake`, extensions `*.rb`, 0 error files, 0 crash files.
- Differential: the same `ruby-differential.json` artifact, cited in full under **Differential ground truth** above rather than restated here — one artifact, one citation.

## Complexity envelope

No in-tree `ruby-complexity.json` artifact exists, so no wall-clock envelope is claimed; none is fabricated here.

## Known limitations, stated rather than implied

- **Cross-language relationships are not this lane's emission.** The analyzer publishes no
  cross-language fact; the fleet's `src/ast/cross-language-relationship-mapper.ts` recognises ruby HTTP
  client patterns at the FLEET level (`Net::HTTP`, `HTTParty`, `Faraday`, `RestClient`, `Typhoeus`) and
  bridges them to an endpoint declared in another language. A probe with one ruby client file and no
  server side produced **0** relationships, which is the mapper's correct behaviour (there is nothing to
  bridge to) and not a resolution claim — stated so a reader does not read "0 ruby cross-language edges"
  as a defect in the analyzer.
- **Class variables (`@@x`) and globals (`$x`) produce no `uses` edges** (RUBD3). They are file-global by
  nature; per-file emission would fabricate cross-file semantics. The count is reported in
  `metadata.classAndGlobalVarsSkipped`. MEASURED 2026-11-28 for the reader who wants the size: 229
  `$global` and 6 `@@class_variable` READS over the admitted population carry no edge — the `uses` label
  here means "member read on the current object", and neither is one.
- **`def` inside a method body declares no symbol.** `walkBody` walks nested defs' bodies for calls but
  does not declare them, because Ruby defines them when the outer method runs.
- **A bare write target in a multiple assignment was published as a read — FIXED.** `@a, @b = 1, 2` parses
  with the ivars under a `left_assignment_list`, so the old guard's `parent is assignment` test was false and
  each target emitted a `uses` read. **66 edges in 23 files across 1,200 sampled → 0.** Compound assignment
  (`@n ||= v`) was already handled under SCD1, so the gap was the multiple form only. The rule now lives in
  one exported predicate, `isRubyInstanceVariableWrite`, which the read oracle **imports** rather than
  re-deriving. The oracle mirror is staged as a patch (review §14), and until it lands the differential
  scores this strictly-more-correct analyzer as a regression — disclosed, with the affected files enumerated.
- **`element_reference` targets spell as `[]`.** `params[:tag]` emits `calls:[]`, a target that names no
  resolvable method. Flagged, not ruled.
- **`module_function` copies are not modelled.** Instance-to-module copies are beyond static scope.
- **`Class.new(Base)` superclass edges are not emitted.** The *symbol* is the core fix; the extends edge
  for a factory base is still owed.
- **A symbol is created inside a dynamic or `class_eval` block** — `Class.new do … def m; end end` and
  `class_eval { def m }` — and the graph has no way to say which class owns it. This is the bulk of the
  `contains` share of the full-corpus residual.
- **Cross-file override precision requires the optional project companion index.** Absent that context the
  analyzer stays deterministic and uses in-file declarations, downgrading to a declared 0.5
  first-parent guess rather than dropping the edge.

## Verification evidence

Re-derived at the commit of `reviews/ruby/m60-deep-round.md`:

- Fixtures: **13/13 pass, 0 fail** (`bun run script/m14/run-fixtures.ts --lang ruby`, re-run on committed HEAD 2026-10-22; the suite was 9 when this section was written — `mixin-discriminator` and three later pins are the additions). The suite is one of the completion gate's five DONE conditions, so this number is a gate input and not a courtesy.
- Mutation: **42 of 42 caught, 0 survivors** (`BB_MUTANT_ONLY="ruby/" bun run script/m14/mutate-analyzer.ts`,
  2026-10-22; the harness filtered 2,056 → 42). The four mutants this line used to call *staged, not
  committed* are committed now, in the lane's own `script/m14/ruby-mutants.ts` — including
  `ruby/mixes-in-accept-explicit-receiver` and `ruby/mixes-in-accept-ownerless-factory`, which pin the
  two `mixes_in` refusals. **A no-op mutant is not a pass**, so each one's defect signature is its own.
- M12 ground truth: **37 facts, precision 1.000, recall 1.000, 0 FP, 0 FN** (re-derived live; the
  committed sealed artifact is left untouched, because re-running the shared script drops its `bbSeal`
  and adds other lanes' rows — see the review §7.2)
- Differential on three corpora this lane had never been run against: rubocop **MISSING 0 / unexplained
  0**; mastodon **0 / 79**; rails **20 / 59**. Those figures predate the standalone oracle and are kept
  for continuity; the current whole-corpus reading is the table above.
- Repository-wide relationship-type gate: **ruby 8 emitted, 8 audited, 0 findings** — both of Ruby's
  recorded DERIVATION debts are repaid and removed from the shrink-only baseline. Gate self-test
  **17/17**. **Read the count against the current emission surface, which is 10:** the `mixes_in`
  relabel (RUBY-D1) added a type and moved `extend` out of `extends`, and the load-channel pair
  (`imports`, `exports`) is audited on its own payload channels rather than in that instrument's
  8. The 14-type truth this page now carries is the ontology table above; the 8 is the instrument's
  audited set at the time of that run.
- **Symbol coverage** (`rb-node-coverage.ts`, full corpus): the analyzer names 67 of the 284 grammar node
  types and the unreferenced ones are overwhelmingly literal or lexical nodes (`string_content`,
  `comment`, `pair`, `integer`, heredoc parts) that require no declaration rule. The remaining
  declaration-relevant unreferenced types are pinned in the tool's own ranked output. This is **not** a
  claim of 100% symbol coverage and the document does not make one.
- **Performance** (`rb-benchmark.ts`, full 8,528-file corpus, parse isolated, warm, best-of-3):
  **181 files/s and ~14,900 relationships/s single-threaded; p95 19.9 ms, p99 68.4 ms, max 613 ms** over
  702,932 relationships and 81,861 symbols. A CPU profile attributes the remaining time to WASM-to-JS
  node marshalling (`setValue`, `marshalNode`, `get type`, `namedChild`) rather than to analyzer logic,
  so the binding is the ceiling, not the traversal. Budgets are pinned at p95 <= 40 ms, max <= 4 s and
  >= 150 files/s — set from the measurement with ~15% headroom rather than from an aspiration, because a
  budget pinned at the measurement fails on any slower machine and trains its reader to ignore it.
- Stride census, 400 files per corpus: **zero analyzer-side fabrications after this round**; every
  remaining unexplained edge is an `uses` association the read oracle has no truth derivation for, and
  every remaining missing edge is an `overrides` edge the read oracle fabricated through a nested-class
  attribution leak.
- Grammar: F1 reports `ruby PASS unknown=0` — **read the vacuity note above before relying on it**.
- Regex census: **0** in this analyzer.
