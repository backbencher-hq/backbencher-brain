# vue.md

## Language

- Analyzer file: `src/ast/real-vue-analyzer.ts`
- Parser: `tree-sitter-vue` (SFC pass over the `.vue` file) + a per-block
  dispatch for `<script>` content. **Three-way** (M60/#903): `lang="ts"` →
  `RealTypeScriptAnalyzer`, `lang="tsx"` → the TypeScript analyzer over the JSX
  grammar, otherwise → `RealJavaScriptAnalyzer`. The dispatch is
  `real-vue-analyzer.ts`'s `isTs`, reading the block's own `lang` off the
  engine's `sfcScriptLangs`. **This row said "always JS" until 2026-09-30 and
  was false from #903 onward** — a `lang="ts"` block is analyzed as TypeScript,
  which is why a TS SFC yields `returnType`/`genericParameters`/decorator
  metadata and reports `hasTypeInference: true`. The reason the JS analyzer is
  still used for the *default* block is narrower and still true: it resolves
  `method_definition` scopes inside the Options-API default-export object, where
  the TS analyzer emitted call sources as `module` (M12.12).
  <!-- provenance: find-grammar-provenance -->
  Provenance of the shipped bytes: a **REDISTRIBUTOR BUILD**, not a build of this lane's own
  npm package. `wasm/tree-sitter-vue.wasm` is
  byte-identical to `tree-sitter-wasms@0.1.12`'s `out/` wasm (sha256 `6244521bb3fb60f3…`).

  **That collection publishes no source** — 0 `grammar.js`, 0 `parser.c`, only prebuilt wasms —
  so these bytes cannot be regenerated from it, and the underlying GRAMMAR version is recorded
  nowhere in this repository and must not be inferred from the collection's version.

  Established by `script/m60/find-grammar-provenance.ts` (exact sha256 match, no inference from
  size or date); evidence in `validation/m60/results/G-PROVENANCE.json`. This matters for the
  web-tree-sitter 0.27.0 migration: this is one of the lanes whose wasm cannot simply be
  rebuilt from what we have, only re-sourced and re-admitted.
- Script pre-parse wiring: `engine.ts` parses the `<script>` block content
  (exact `raw_text` byte offsets from the SFC tree, pure AST — no regex
  extraction) and passes the tree via `AnalyzeContext.vueScriptTree`; the
  analyzer never touches `embeddedScriptContent` (avoids the engine's
  polyglot-injection path double-counting symbols)
- Language detection: `.vue` → `language-detection.ts`
- Wired in: `engine.ts getAnalyzer` → `RealVueAnalyzer`

## Symbol contract

| Field | Supported? | How extracted (AST node/field) |
| --- | --- | --- |
| name | ✅ | SFC component → file stem (PascalCase → class); `<script setup>` top-level `variable_declarator` → name identifier (const → Constant, let/var → Variable), `function_declaration` → name; Options API `export default` object: `props` keys → Property, `emits` array items → Event, `computed` keys → Property, `methods` keys → Method, lifecycle hooks (`mounted`/`created`/…) → Method, `data` → Method | 
| kind | ✅ | component → Class; const → Constant; let/var → Variable; function → Function; props/computed → Property; emits → Event; methods/hooks/data → Method |
| qualified/container name | ✅ | `ownerName`/`ownerKind` set for Options-API members (owner = component name); setup-scope symbols are module-scope (owner empty) |
| range (start/end line + column) | ✅ | script-content nodes offset to SFC line numbers via the script block's start position |
| parameters | ✅ | from the JS/TS delegate that analyzed the block (recorded, never symbols) |
| returnType / type | ✅ on `lang="ts"`/`"tsx"` blocks | the TypeScript delegate's `returnType` / `genericParameters` / `hasTypeInference`; — on a plain `<script>` block, which the JS delegate analyzes |
| documentation/comments | ✅ | via the JS/TS delegate (JSDoc / `//` comments on script symbols) |
| complexity metrics | ✅ | via the JS/TS delegate |
| syntax errors | ✅ | ERROR/missing nodes surfaced; `parseErrors` counted in the differential |
| decorators/attributes | ✅ on `lang="ts"`/`"tsx"` blocks | the TypeScript delegate's decorator metadata on script symbols, emitted as `decorates` rows through the seam; 0 corpus instances (see the construct census in the ontology section) |

## Relationship ontology

**How to read this section.** The claim table states what the analyzer emits, in the
analyzer's own terms; the counts behind it are the 2026-10-25 whole-population arm.
The historical census further down (2026-10-04) carries the three-corpora
MEASUREMENTs, taken through the production entry (`src/ast/pool-worker.ts parseFile`,
i.e. `getParser → parse → analyze` with the SFC seam live) on one of three real
corpora: `vuejs` (11 `.vue`,
the corpus the handoff assigned this lane), `vue-element-admin` (131, the Options-API
corpus) and `element-plus` (1,009 — the FULL draw, because this lane's own history
records that a 200-file draw reported clean while the full draw reported 5 MISSING
and 1 unexplained, so the full draw is the stronger evidence here too). Counts are
written `vue-element-admin / element-plus / vuejs` unless a row needs its own order,
and the full element-plus numbers are 4.6× its 400-file draw: `calls` 7,130 vs 852,
`references` 3,621 vs 244, `uses` 3,216 vs 597, `contains` 631 vs 86. A reader
comparing this document with an older 400-file figure is comparing different
populations, not a regression.
Script symbols/relationships exist only because `ASTEngine.parseFile` pre-parses
each `<script>` body with the JS/TS grammar and hands the trees over on the analyze
context (`engine.ts:1562-1593`). **A measurement that constructs the analyzer
directly — `new RealVueAnalyzer().analyze(root, content, file)`, which is what
`script/m14/firing-check-v2.mjs:167` does — reads 1/10 on the same 11 files,
because the script loop then runs zero times.** Both numbers are in the census
table below and the difference is a measurement, not a defect: on `vuejs`'s 11 files the same
analyzer emits 169 relationships + 25 `imports[]` through the seam and 10
relationships + 0 `imports[]` without it.

**The claim table below is the page's one claim table.** Every one of the fourteen
register kinds is `✅` for this lane, and that is a measured consequence of the SFC
seam rather than a convenience: the seam hands each `<script>` body to
`RealJavaScriptAnalyzer` or `RealTypeScriptAnalyzer` (`lang="ts"`/`"tsx"` → TS,
#903/M60) and forwards every row they produce, so the delegates' kinds are this
lane's kinds. **A kind with 0 corpus rows is still emitted** — the construct census
further down says the corpus writes none — because emitted and corpus-unexercised
are different facts. `❌` is reserved for a kind nothing in this analyzer
publishes, and there is none.

| Relationship type | Emitted? | How resolved | Confidence model |
| --- | --- | --- | --- |
| calls | ✅ emitted | script calls through the JS/TS delegate's leaf identities; source = the enclosing function/method leaf, re-pointed at the component identity by the F8 seam; `$emit` kept as a `$`-prefixed target; console/Object builtins filtered. **Template decision points do NOT emit calls** — a measured GAP (497 call expressions inside 8,526 template expressions), not a scope boundary | 0.9 (`usage_contextual`) |
| extends | ✅ emitted | Options-API heritage: `mixins: [M]` → `extends` with `metadata.isMixin: true`, `extends: Base` → `isMixin: false`, so the two stay distinguishable (F1); plus the delegated class heritage `class X extends Base` (`meta.sourceKind: "class"`). The Options-API base is a runtime lookup — nothing in the file states its members — so that row is a declaration, not a structural fact | 0.9 Options-API · 1.0 delegated class heritage |
| implements | ✅ emitted | the TS delegate's class heritage `class X implements I` inside a `<script lang="ts">`/`"tsx"` block, forwarded by the seam. **Corpus 0**: 0 classes of any kind across 897 script blocks in 1,151 `.vue` files (construct census below). Live branch pinned by fixture `vue/ts-class-heritage-seam` through production `parseFile` | 1.0 |
| uses | ✅ emitted | script-side identifier reads from the delegate PLUS template-expression reads (`{{ count }}`, `:label`, `@click`, `v-model`, `v-if`) emitted from the component to its member; template tokens are a hand-written stack machine, chain roots only, v-for/slot locals shadow same-named members (V4), an object-literal key is not a read (F10) | 0.95 template · 0.6–0.95 delegate; **sub-floor rows store `inferred`** (the 0.7 evidence floor, 2026-10-25 — `classifyEvidenceTier` applies it before the stored-class skip, because `src/lsp/evidence_tier.ts` rule 1 makes a stored class final downstream) |
| imports | ✅ emitted | the JS/TS delegates' import rows, carried by the seam; target is the `${modulePath}:${item}` pair (an external specifier keeps its colon, a path-shaped target is never re-glued); `ParseResult.imports[]` (`ImportInfo[]`) is the SECOND channel and carries the same rows | 1.0 |
| exports | ✅ emitted | a NAMED export → `module -> name`, target a real symbol (the two corpus rows are `export interface StepItemState` / `export interface IStepsInject` in `packages/components/steps/src/item.vue`, both resolving 100%); a DEFAULT export → `module -> default` where the declaration is real: the JS delegate's marked row (`meta.isDefault`) and the seam's own `meta.sfcDefaultExport` row for the TS dispatch's anonymous expression — the **2026-10-25 F19 repair**, 144 rows = 121 JS + 23 TS, exactly the census F19's rationale recorded. `ParseResult.exports[]` (`ExportInfo[]`) is the SECOND channel | 1.0 (`structural`) |
| contains | ✅ emitted | Options-API/script members owned by the component (`ownerName`), plus every shape a `provide(key, …)` publishes and the delegate's own class/member contains; setup-scope top-levels stay module-scope. Template elements are NEVER symbols, so template structure is not contained | 1.0 (`structural`) |
| references | ✅ emitted | the component-contract family: `defineProps`/`defineEmits` naming a declaration, `provide`/`inject` naming a key, plus the delegate's type-level rows (`declared_type`, `type_argument`, `cast_target`, `instanceof_check`, …) | 0.9–1.0 (contract family 1.0/0.8 by resolution; type-level rows per the delegate) |
| overrides | ✅ emitted | two producers: (a) Options-API merge — a same-file `const` mixin literal + the component's same-named member → `overrides` with `meta.reasonCode: verified-in-file` (fixture `vue/options-mixin-overrides`); (b) the TS delegate's class-heritage member overrides, forwarded by the seam. **Corpus 0**: 9 mixin bases, all imported bindings, 0 classes-with-superclass, 0 `override` modifiers | 0.95 |
| instantiates | ✅ emitted | **DELEGATE-ONLY after the 2026-10-24 relabel**: the JS/TS sub-analyzer's script `new Widget()` rows — the only `instantiates` this language's source contains (16 rows over the whole population). The 2,235 template component-tag rows moved to `renders` with the two-label total unchanged at 2,277 | 0.95–1.0 |
| decorates | ✅ emitted | the TS delegate's decorator rows inside `<script lang="ts">`/`"tsx"` blocks, forwarded by the seam. **Corpus 0**: 0 decorator nodes in 897 script blocks (parse-tree census, not a text scan); the live branch is pinned by the census's `script-decorator-emits-decorates` control (PASS) | 1.0 |
| renders | ✅ emitted | template pass: every non-builtin element tag → leaf tag name; builtin HTML/SVG tags and Vue builtins filtered **in BOTH spellings** (`component`/`Component`, `transition`/`Transition`, `transition-group`/`TransitionGroup`, `keep-alive`/`KeepAlive`, `teleport`/`Teleport`, `suspense`/`Suspense`, `fragment`/`Fragment`) — Vue's compiler treats the kebab and PascalCase spellings as the SAME builtin, and a kebab-only list let 4 `<Transition>` rows through as fabricated renders until 2026-12-02 (see the fabrication note below); a known namespace (`svg:circle`) is markup, an unknown one is a component; plus the delegate's `<script lang="tsx">` JSX rows. **RENDERED, NOT INSTANTIATED (2026-10-24 relabel, the svelte precedent, Lead-ruled)**: the host mounts the component, nothing is `new`ed — the types.ts Renders contract. Cross-check EXACT: pre `instantiates 2,251 + renders 26` = post `instantiates 16 + renders 2,261` = 2,277 for the two labels, no edge gained or lost | 0.95 template · 0.9 delegate JSX |
| mixes_in | ✅ emitted | the TS/JS delegates' call-shaped heritage (`class X extends mix(Base)`, `mixin({...})`), forwarded by the seam. **Vue's own `mixins:` option is NOT this relation**: it merges each mixin's options into a FLAT options object by per-option strategy (vue-core `mergeOptions`, no supertype chain), which is why the completeness config rules it `adjudication` and publishes the 9 corpus sites as `extends{isMixin:true}` under VSD28 | 0.9–1.0 |
| part_of | ✅ emitted | the TS delegate's triple-slash reference directive `/// <reference path=…>`, forwarded by the seam with the mandatory `metadata.partRole: "path"` (fleet §8: a fragment has no symbol, so the target is the PATH); the served patched TS build produces a real `reference_directive` node. **Corpus 0** directives in 1,151 SFCs; live branch pinned by the census's `reference-directive-emits-partof` control (PASS) | 0.95 |

**The counts behind these claims are the 2026-12-02 whole-population arm, re-measured
at the analyzer digest this page describes**
(`validation/m14/measurements/vue-head-incoming-table1-2026-12-02.txt`: 1,155 admitted
`.vue` files, TOTAL **24,926** edges, eleven-term closure EXACT, 0 extFAIL / 0 bindFAIL /
0 causeFAIL) — **the PRE-FIX arm**; calls 7,956 · uses **5,601** · contains 1,469 · imports 3,898 ·
references 3,569 · exports 146 · renders 2,261 · instantiates 16 · extends 10 ·
implements 0 · overrides 0 · decorates 0 · mixes_in 0 · part_of 0. The residual gate
over the SAME population re-measures the same TOTAL 24,926 and closes it
(`validation/m14/measurements/vue-head-residual-gate-2026-12-02.txt`: `residual 5570 of
24926`, `CLOSED — every edge in one printed bucket`).

**⚠ TWO ARMS — every figure on this page names its side.** The values above are the **PRE-FIX**
arm (digest `sha256:92f9f25f6308472e`). A fabrication fix on 2026-12-02 made the **POST-FIX** arm
(digest `sha256:a0dbae823d564e4a`): **renders 2,261 → 2,257, TOTAL 24,926 → 24,922**, exactly
those 4 rows and nothing else. Both arms are recorded in
`validation/m14/instruments/vue/incoming-declaration.json` under `meta.postFixPopulations`.

**THE FABRICATION (fixed 2026-12-02).** Vue's compiler treats the **PascalCase** spelling of its
own builtins as the same builtin — `<keep-alive>` and `<KeepAlive>` are one component. The
builtin filter held only the kebab spellings, so `<Transition>`, `<TransitionGroup>`,
`<KeepAlive>`, `<Teleport>`, `<Suspense>` and `<Component>` slipped past it and were published
as `renders` targets. **Measured over the whole 1,155-file population: 4 fabricated rows, all
`Transition`, all element-plus docs pages** (`vp-demo`, `vp-nav-full`, `vp-overlay`,
`vp-subnav`); `vp-overlay.vue:8` writes `<Transition name="el-fade-in">` with **no import and no
registration**. Fixed by carrying both spellings: A/B proven (fixture
`vue/builtin-pascal-spelling` fails without it: `renders = [Transition, TransitionGroup,
KeepAlive, RealChild, Teleport, Suspense, Component]` vs `[RealChild]` with it), safety measured
(zero corpus files import or register those names; `Component` only as `import type`), and
mutant `vue/builtin-pascal-fabrication` caught. **Any lane filtering framework builtins by
kebab-case alone has this hole.**

**Delta from the 2026-10-25 record this page previously cited: +17 rows, all in `uses`
(5,584 → 5,601), TOTAL 24,909 → 24,926** in the pre-fix arm. Every other type is unchanged, so the change
is one emitter's rows on the delegate/`uses` path and nothing structural. **A dated
citation was the defect here, not a number**: the previously cited
`…-20261025.txt` and `…-20261025.txt` (residual) were NEVER COMMITTED — `git log --all
-- <path>` is empty for both — so this page presented a measurement as checkable when
no reader could re-derive a single row of it. The artifacts are now committed under the
dates they were actually run, and the old paths are superseded rather than erased so a
reader who remembers them can see what happened.

The three-corpora verdict table that stood here through 2026-10-04 is kept verbatim
below as the historical census.

### The 2026-10-04 per-type census, three corpora (historical)

Verdicts: **EMITTED** = produced by production `parseFile` on a real corpus, with
the count and the files. **RULED (corpus)** = the construct does not occur on the
corpus, with the measurement that shows it. **CONSTRUCTIBLE, 0 corpus** = the
language has it, production `parseFile` emits it when it is present (pinned by a
fixture), and the corpus has no instance — the only honest label for a
construct the corpus cannot produce.

Verdicts: **EMITTED** = produced by production `parseFile` on a real corpus, with
the count and the files. **RULED (corpus)** = the construct does not occur on the
corpus, with the measurement that shows it. **CONSTRUCTIBLE, 0 corpus** = the
language has it, production `parseFile` emits it when it is present (pinned by a
fixture), and the corpus has no instance — the only honest label for a
construct the corpus cannot produce.

| Relationship type | Verdict | How resolved | Confidence |
| --- | --- | --- | --- |
| calls | EMITTED · 781 / 7,130 / 69 (files: 92 / 674 / 4) | script calls via the JS/TS delegate's leaf identities; source = the enclosing function/method leaf, re-pointed at the component identity by the F8 seam; `$emit` kept as a legit `$`-prefixed target; console/Object builtins filtered | 0.9 |
| uses | EMITTED · 2,080 / 3,216 / 32 (files: 112 / 716 / 4) | script-side identifier reads from the delegate PLUS template-expression reads (`{{ count }}`, `:label`, `@click`, `v-model`, `v-if`) emitted from the component to its member; template tokens are a hand-written stack machine, chain roots only, v-for/slot locals shadow same-named members (V4), an object-literal key is not a read (F10) | 0.95 template · **0.6 for 1,616 of the vue-element-admin rows** — see the honesty note below |
| contains | EMITTED · 826 / 631 / 12 (files: 112 / 163 / 2) | Options-API members owned by the component (`ownerName`), plus every shape a `provide(key, …)` publishes; setup-scope top-levels stay module-scope | 1.0 |
| references | EMITTED · 0 / 3,621 / 21 (files: 0 / 376 / 3) | component-contract family only: `defineProps`/`defineEmits` naming a declaration, `provide`/`inject` naming a key, plus the delegate's own type-level rows (`declared_type`, `type_argument`, `cast_target`, `instanceof_check`, …) | 0.8–1.0 |
| renders | EMITTED · the template pass's own component-tag rows (2,235 over the whole 1,155-file population, 2026-10-24 census) + 26 delegate JSX rows from `<script lang="tsx">` docs files | template pass: every non-builtin element tag → leaf tag name; builtin HTML/SVG tags and Vue builtins filtered **in BOTH spellings** (`component`/`Component`, `transition`/`Transition`, `transition-group`/`TransitionGroup`, `keep-alive`/`KeepAlive`, `teleport`/`Teleport`, `suspense`/`Suspense`, `fragment`/`Fragment`) — Vue's compiler treats the kebab and PascalCase spellings as the SAME builtin, and a kebab-only list let 4 `<Transition>` rows through as fabricated renders until 2026-12-02 (see the fabrication note below); a known namespace (`svg:circle`) is markup, an unknown one is a component. **RENDERED, NOT INSTANTIATED (2026-10-24 relabel, the svelte precedent, Lead-ruled)**: the host renderer mounts the component, nothing is `new`ed — the types.ts Renders contract. Cross-check EXACT: pre `instantiates 2,251 + renders 26` = post `instantiates 16 + renders 2,261` = 2,277 for the two labels, no edge gained or lost (validation/m14/measurements/vue-extended-census.json) | 0.95 template · 0.9 delegate JSX |
| instantiates | EMITTED · 16 rows over the whole population (2026-10-24 census) — **DELEGATE-ONLY after the renders relabel**: the JS/TS sub-analyzer's script-`new` rows, the only `instantiates` the language's source contains; the 2,235 template rows moved to `renders` | script `new Widget()` constructions, carried by the seam | 0.95–1.0 |
| exports | EMITTED · 0 / 2 / 0 after F19 | a **named** export → `module -> name`, target a real symbol: the two surviving corpus rows are `export interface StepItemState` / `export interface IStepsInject` in `packages/components/steps/src/item.vue`, both resolving 100%. The anonymous Options-API form `export default { … }` publishes NO edge (F19): `default` is a keyword, and that row resolved 0 of 121 both per-file and corpus-wide | 1.0 |
| extends | EMITTED · 9 / 1 / 0 (files: 9 / 1 / 0) | Options-API heritage: `mixins: [M]` → `extends` with `metadata.isMixin: true`, `extends: Base` with `isMixin: false`, so the two stay distinguishable (F1). 9 corpus rows, all mixins, 0 `extends:` options; the single element-plus row is the TS delegate's interface extension (`interface ActivityType extends Partial<TimelineItemProps>`) | 0.9 |
| imports | EMITTED · 197 / 3,685 / 25 relationship rows | the JS/TS delegates' import rows, carried by the seam. **The off-enum wording this row used to carry was stale and is corrected 2026-10-05**: `RelationshipType.Imports` read `"brain_import"` (the name of a TABLE) until `src/ast/types.ts:84` was repaired to `"imports"`, so the delegates were never off-enum in any sense a consumer could observe — they were emitting the value the enum has held since. `ParseResult.imports[]` is the SECOND channel and carries the same rows: 209 / 3,685 / 25 | 1.0 |
| implements | **CONSTRUCTIBLE, 0 corpus** | `class X implements I` inside a `<script lang="ts">` block → the TypeScript delegate's row, carried by the seam. **0 classes-with-implements across 897 script blocks in 1,151 corpus `.vue` files** — and 0 classes with a superclass either, so element-plus and vue-element-admin contain no class declaration of any kind inside any SFC. Re-verified 2026-10-05 by reachability probe through production `parseFile`: `class Widget implements Renderable` → `implements: Widget -> Renderable` conf 1.0, `structural`, `sfcDelegated`, plus `overrides: Widget.draw -> Renderable.draw` conf 0.95. Pinned by fixture `vue/ts-class-heritage-seam` | 1.0 |
| overrides | EMITTED on the in-file shape, **CONSTRUCTIBLE/0 corpus** for class heritage | two producers. (a) Options-API merge: a same-file `const` mixin literal + the component's same-named member → `overrides`, `meta.reasonCode: verified-in-file` (fixture `vue/options-mixin-overrides`). (b) delegated TypeScript class heritage → the delegate's row (same fixture). Corpus: 9 mixin bases, **all imported bindings**, 0 classes-with-superclass, 0 `override` modifiers → 0 corpus rows | 0.95 |
| depends | not emitted (covered by `imports`) | — | — |

**Three rows of this historical table are superseded by later measurements, and
the current statement of each is in the claim table above:** `exports` (the F19
repair of 2026-10-25 publishes the default-export rows again with markers — 146
rows over the whole population, no longer "0 / 2 / 0"); `renders` and
`instantiates` (the 2026-10-24 relabel moved 2,235 template rows from
`instantiates` to `renders`); and `uses`' confidence model (the 2026-10-25
evidence floor stores `inferred` on every sub-floor row instead of a confident
class). The census numbers themselves are the 2026-10-04 measurement and are kept
as measured.

### The two channel names, and why a ten-row enum table hides imports

**Corrected 2026-10-05.** This section previously explained `imports` by saying
`RelationshipType.Imports` was the string `"brain_import"` and that no emitter
produced it, so every instrument tallied against a type nothing writes. That was
true until `src/ast/types.ts:84` was repaired to `Imports = "imports"` — the value
`engine.ts:454` and `graph.ts` read, and the value the delegates always wrote.
**There is no off-enum import literal in this lane and there has not been since
that repair.** The reasoning below is kept because the trap it describes is real
and still open in older instruments; the claim about the enum is not.

`ParseResult` (`src/ast/types.ts:206-216`) carries imports on a **separate
channel** from relationships, and `parallel-indexer.ts:2169` writes them to the
`brain_import` TABLE. An instrument that tallies only `res.relationships` cannot
see that channel — which is why `firing-check-v2.mjs` reports the two separately
and why this lane's `imports` count has two numbers per corpus (relationship
rows, and `imports[]`). `firing-check-v2.mjs` also grades against
`engine.ts`'s enum rather than `types.ts`'s, which is the production vocabulary.

**The lane's own census got this wrong, and that is the worked example.**
`script/vue-fix/vue-ontology-census.ts` tallied the ten types against
`"brain_import"` and, on vuejs, printed in ONE run:

```
brain_import   ABSENT   0   0   -   -   0/0
RAW relationship labels: imports  25  4 files  OFF-ENUM  App -[imports]-> ./Header.vue:Header
```

A ten-row table saying ABSENT beside a raw histogram counting 25, in the same
printout. Repaired in this lane's census (the enum value, not the analyzer); the
raw-histogram block is deliberately retained because it is what made the
disagreement visible in one place.

### Corpus measurement of every RULED type (falsifiable)

`script/vue-fix/vue-construct-probe.ts`, Instrument B of the ontology gate
(a parse-tree semantic count, never a text pattern), over **1,151 real `.vue`
files** — `vuejs` 11 + `vue-element-admin` 131 + `element-plus` 1,009, 897 of them
with a script block, 941 blocks, lang distribution ts 769 / js 122 / tsx 10:

| construct that would produce the type | occurrences | what it rules |
| --- | --- | --- |
| `class … extends …` (script block) | **0** | no delegated class heritage ⇒ no corpus `extends` from a class, no `overrides` from a base class |
| `class … implements …` | **0** | `implements` — CONSTRUCTIBLE, absent from every corpus SFC |
| `override` modifier | **0** | `overrides` from TypeScript |
| `enum` / `decorator` | **0** / **0** | (no verdict depends on either) |
| Options API `extends:` option | **0** in 1,151 SFCs | the Vue-native heritage option never occurs; `mixins:` occurs **9** times (all imported bindings, so no in-file base exists ⇒ no in-file `overrides` either) |
| `export default` | **144**, all the object form | the Options-API shape; 0 `export default class` |
| `<script src=…>` on a script/style block | **0** | no SFC delegates its code to an external file |

A probe finding a non-zero count in any of those rows overturns the ruling; the
probe is lane-owned and re-runnable.

### 0 rows is not the same as a dead branch — reachability, measured 2026-10-05

The census and the construct probe both say 0 for `implements` and `overrides`
across 1,151 files. Neither number distinguishes two very different situations:

- a **dead branch** — the analyzer contains code that can never match, which is a
  defect in the analyzer, and which source derivation cannot see because the
  symbol is right there in the file;
- a **live branch the corpus cannot exercise** — the analyzer is correct and this
  corpus simply contains no instance.

`script/vue-fix/vue-branch-reach.ts` writes six shapes the Vue grammar and the
ts/js delegate both accept and runs each through production `parseFile`:

| case | fires |
| --- | --- |
| `implements-ts-class` — `class Widget implements Renderable` | `implements: Widget -> Renderable` conf 1.0 `structural` + `overrides: Widget.draw -> Renderable.draw` conf 0.95 |
| `overrides-inline-mixin` — `const base = {methods:{go,spare}}`, `mixins:[base]`, `methods:{go}` | `extends: InlineBase -> base` + `overrides: InlineBase.go -> base.go` conf 0.95 `reasonCode: verified-in-file` |
| `overrides-lifecycle-mixin` — lifecycle hook is a **shorthand method**, not a `pair` key | `overrides: L.mounted -> m.mounted` conf 0.95 |
| `extends-ts-class-superclass` — `export default class Widget extends Panel` | `extends: Widget -> Panel` conf 1.0 `sourceKind: class` |
| `overrides-ts-class-member` — the same, with a redeclared member | `overrides: Widget.go -> Panel.go` conf 0.95 `extendedClass: Panel` |

So both are live. **The honest statement of a 0/0/0 census row for this lane is
"this corpus cannot exercise it", not "the analyzer does not emit it"** — and that
distinction is the reason the two types are labelled CONSTRUCTIBLE rather than
RULED. A ruling asserts the construct does not occur; the construct does occur,
the corpus just has none.

### `renders` resolution (the template component usage; `instantiates` before the 2026-10-24 relabel), measured against the corpus and not against the file

Per-file resolution is the wrong question for a template component usage — a
`<Card/>` names a component declared in ANOTHER file by definition. Against all
symbol names the draw publishes (599 on vue-element-admin, 739 on the
element-plus draw) the template targets resolve **4.4%** and **1.5%**
respectively, against 0.3% / 0% per-file. The endpoints are real
(`el-tag`, `ElIcon`, `ClientOnly`, `i-ri-external-link-line`); most are globally
registered in a `components: {}` map or a UI library, so they resolve in neither
denominator. That is a RESOLUTION limit of the graph, not a wrong target: the
source end resolves 100% in both.

## The six questions, per emitted type

`oracle` = does an independent walker agree? The oracle is a separate walker over
the SAME grammar, so a grammar bug shared by both paths is invisible to it; where
no oracle exists, that is stated rather than papered over. Counts are
`vue-element-admin / element-plus(full) / vuejs`.

| type | fires? | oracle agrees? | labelled right? | both ends resolve? | evidenceClass / confidence | R7 |
| --- | --- | --- | --- | --- | --- | --- |
| calls | YES — 781 / 7,130 / 69 | YES for the script half: the vue `calls` oracle derives from the embedded script trees and `calls` is in the compared-label allowlist. **NOT audited for template calls**, because the analyzer emits none (see the template-call gap below) | YES — leaf targets; `sfcDelegated` on every delegated row | source 100% (the component identity); target 21.3% / 15.3% / 8.7% per-file, 26.1% / 25% corpus-wide — the JS family's convention is the callee LEAF, so `ref`, `slice`, `json` name no symbol in this or any file | `usage_contextual`, confidence 0.9 (≥0.7, deterministic per family contract) | 0 empty, 0 placeholder, 66 self-loops (recursion — `calls setData → setData`) |
| uses | YES — 2,080 / 3,216 / 32 | **NO.** `uses` is NOT in the vue compared-label allowlist, so the differential never sees a single row of it; the template half is asserted only by fixtures. 2,080 rows stored and compared against nothing | YES — template rows carry `isTemplateExpression`, delegated rows the JS family's own labels | 41.6% / 94.8% / 100% per-file | `usage_contextual` at 0.95 for the template reads; the delegate's sub-floor reads (0.6, the `isFieldAccess`/`bareRead` rows) now store **`inferred`** — the 0.7 floor applied in `classifyEvidenceTier` since 2026-10-25, because `src/lsp/evidence_tier.ts` rule 1 makes a stored class final downstream (F20: 1,628 corpus rows were stored confident at 0.6) | 0 empty, 0 placeholder (after correcting my own word list — below), 18 self-loops |
| contains | YES — 826 / 631 / 12 | **YES, measured, 88.5%**: the lane-owned oracle derives 470 component-owned rows over the 1,151-file draw and the analyzer agrees on 416. The 54 disagreements are the ORACLE's false positives (a nested `name:` key read as the component identity), not the analyzer's. element-plus 253/253 and vuejs 12/12 | YES — `structural`, owner-derived | **100% / 99.8% / 100%** per-file and corpus-wide | `structural`, 1.0 | 0 empty, 0 placeholder, 0 self-loops |
| references | YES — 0 / 3,621 / 21 | **PARTIAL.** Only the component-contract family (F12/F2) is mirrored; the delegate's other producers (`declared_type`, `type_argument`, `cast_target`, `instanceof_check`, …) are audited for typescript/javascript, not for this lane | YES — `reference_qualified` | 59.1% / 60% on the full element-plus draw; per-file source 99.5%, target 59.1% | `reference_qualified`, 0.8 / 0.9 / 0.95 (all ≥0.7) | 0 empty, 0 placeholder, 18 self-loops |
| renders | YES — 2,235 template rows over the whole 1,155-file population (2026-10-24 census; + 26 delegate JSX rows from `<script lang="tsx">` docs files) | YES — the F1/F5 oracle (deriveVueComponentUsages) moved to `renders` WITH the analyzer's 2026-10-24 relabel, and `renders` is in the compared-label allowlist. The oracle-vs-analyzer normalization seam (oracle target as-written `el-button`, analyzer target the registry name `ElButton`, F31) predates the relabel: same rows, same counts, before and after — the three-arm cross-check is in validation/m14/measurements/vue-extended-census.json relabel.differentialCrossCheck | YES — leaf tag name; `member`/`componentPath` in metadata for a dotted tag; a known namespace (`svg:circle`) is markup; target normalized by Vue's registry rule (F31) with `resolution: "registry-name"` + `tagAsWritten` kept | source 100%; target low in both denominators (most targets are globally registered in a `components: {}` map or a UI library, so they resolve in neither) | `usage_contextual` 0.95 template · 0.9 delegate JSX | 0 empty, 0 placeholder |
| instantiates | YES — 16 rows over the whole population (2026-10-24 census), **DELEGATE-ONLY after the renders relabel**: script `new` constructions, the only `instantiates` the language's source contains; the 2,235 template rows moved to `renders` with the two-label total UNCHANGED (pre 2,251+26 = post 16+2,261 = 2,277) | audited as before — the delegates' own rows through the seam | YES — the JS/TS family's construction rows | source 100% | `structural` 1.0 | 0 empty, 0 placeholder |
| exports | YES — **146 over the whole population** (2026-10-25 arm): 2 NAMED + 144 DEFAULT-EXPORT rows (121 JS-delegate `meta.isDefault` rows + 23 seam `meta.sfcDefaultExport` rows for the TS dispatch's anonymous expression) — the 2026-10-25 F19 repair restored the 144 rows the blanket drop had removed | NO oracle derives it for this lane; `exports` is not in the compared-label allowlist | YES: the 2 named rows (`StepItemState`, `IStepsInject`) name real symbols and resolve 100%; the default rows carry their producer marker so the two are distinguishable | named rows 2 of 2 = 100%; default rows: 23 unresolved + 121 bindOK (the keyword `default` has no declaration in any file, which is why F19 removed them and why the repair keeps them MARKED rather than unmarked) | `structural`, 1.0 | F19 removed 121 keyword endpoints on 2026-10-04; the repair (2026-10-25) republished them with markers after the fleet record called the blanket drop a real analyzer gap |
| extends | YES — 9 / 1 / 0 | **NO in practice, and the harness says so.** The differential prints `COMPARED WITH NO TRUTH: extends (N comparable, 0 truth)` and then `unexplained-by-label: extends=N` (2 on one run, 6 on another — the lane's file sample rotates, so the count moves). Reproduced through production `parseFile` (`script/vue-fix/vue-extends-unexplained.ts`): all 9 vue-element-admin rows are `BarChart -> resize`, `SidebarItem -> FixiOSBug`, `Layout -> ResizeMixin` …, every one a `mixins:`/`extends:` option naming an IMPORTED module. The vue oracle reads the embedded script trees only, and in those trees the fact is an identifier plus the word `mixins` — no `class_heritage`, no `extends X` clause, nothing that states what the base declares. **The rows are correct**; the oracle cannot see them, because the fact lives in another file | YES — `isMixin` distinguishes the two forms (mutant `vue/mixin-label-swap` proves the distinction is pinned, not just present) | 77.8% corpus-wide on vue-element-admin (the mixin modules live outside the 131-file draw, so per-file 0% is expected); the element-plus row resolves 0% because `Partial` is a TypeScript built-in utility type with no symbol in any file | `usage_contextual` 0.9 / `structural` 1.0 | 0 |
| imports | YES — 197 relationship rows + 209 `imports[]` (vue-element-admin); 3,685 + 3,685 (element-plus full) | NO for this lane. The typescript/javascript oracle derives imports/exports from the DECLARED name while the delegate publishes the LOCAL BINDING, so switching it on would report every aliased import as MISSING. Aliasing is rare (4 of 622 on the 400-file draw) but the convention mismatch is a harness artefact, not a defect | YES — target is `${modulePath}:${item}` | n/a — a module-path endpoint is external by design | `import_based`, 1.0 | 0 |
| implements | **YES when the construct is present, 0 on this corpus.** Re-measured 2026-10-05: the construct-census key `script:class-with-implements` (`script/vue-fix/vue-construct-probe.ts:209`, printed by `script/m14/vue-construct-probe.ts:209`) = 0 across 897 script blocks, and `script:class-with-superclass` = 0 too, so there is no class declaration of any kind inside any corpus SFC. Production `parseFile` on a written case emits `implements: Widget -> Renderable` conf 1.0 `structural` **and** `overrides: Widget.draw -> Renderable.draw` conf 0.95 — so the branch is LIVE, not dead, and a 0/0/0 census row cannot distinguish the two | the delegated shape is audited by the typescript lane's own oracle; nothing to audit here at 0 corpus rows | YES — `structural` | n/a at 0 corpus rows | 1.0 | 0 |
| overrides | **YES when the construct is present, 0 on this corpus, through TWO independent producers.** (a) Options-API merge — `overrides-lifecycle-mixin` → `overrides: L.mounted -> m.mounted` conf 0.95 `reasonCode: verified-in-file`; `overrides-inline-mixin` → `InlineBase.go -> base.go`. (b) delegated TypeScript class heritage — `overrides-ts-class-member` → `Widget.go -> Panel.go` conf 0.95 `extendedClass: Panel`. Corpus: 9 mixin bases, all imported bindings; `script:override-modifier` = 0 | the Options-API merge shape has a fixture, not an oracle — a DERIVATION-class gap | YES — `reasonCode: verified-in-file` on the in-file rows, `extendedClass` on the delegated ones | n/a at 0 corpus rows | 0.95 | 0 |

**DERIVATION findings: this lane is one of the 100, and the fraction is measured
here rather than asserted.** `script/m60/rel-type-coverage-gate.ts` CHECK 1 at
HEAD reports `vue 4 un-audited: ["contains","exports","references","uses"]`, plus
`imports`, which is invisible to that check because it rides `ParseResult.imports[]`
— a channel the gate does not read. The differential's compared-label allowlist
for `vue` is `["extends", "implements", "instantiates", "renders", "overrides", "calls"]`
(`differential.ts:25628`), so **five of the ten types sit outside it.**

As a fraction of this lane's real payload (production `parseFile`, every tracked
`.vue` file, population derived by `git ls-files`):

| corpus | total relationships | oracle-audited | un-audited |
| --- | --- | --- | --- |
| vuejs | 169 | 79 (46.7%) | **90 (53.3%)** |
| vue-element-admin | 4,235 | 1,132 (26.7%) | **3,103 (73.3%)** |
| element-plus | 20,632 | 9,477 (45.9%) | **11,155 (54.1%)** |

Un-audited by type across the three: `uses` 5,328 · `imports` 3,907 ·
`references` 3,642 · `contains` 1,469 · `exports` 2.

**Most of that payload is not this lane's own production — it is the JS/TS
delegate's, forwarded by the seam**, which changes where the cheapest repayment is:
`references` is 3,607 of 3,642 sfcDelegated (99.0%), so only 14 rows are
Vue-owned and `oracles/typescript-imports-exports.ts` — which already exists and
is wired for the typescript and javascript lanes — covers the same shapes.
`contains` is 292/631 delegated, `uses` 386/3,216. The genuinely Vue-specific
debt is the **3,169** rows that are this analyzer's own: the template `uses` reads
at 0.95 and the component-owned `contains`.

Not repaid here, and the reason is ownership rather than difficulty: the audited
set is `differential.ts` and its baseline is `validation/m14/differential-baseline.json`,
both master-owned, and CHECK 1 reads the differential's own filter by EVALUATING
it (the gate's header is explicit that restating the constant is what keeps an
instrument reporting a stale number). Editing the allowlist from this lane would
move 37 lanes of gate output including 56 repaid baseline entries. The allowlist
entry alone is also the `#910` trap the differential's own comments document — a
label the oracle derives but the allowlist omits reads as MISSING — so the oracle
and the entry have to land together. **Reported with the fraction, so master can
price it.** This is a statement that these rows are unCHECKED, which is different
from a claim that they are wrong.

**Two honesty notes that changed what the numbers mean.**

1. **`uses` at 0.6 is a heuristic, and it is 45% of that label's volume on the
   Options-API corpus** (1,616 of 2,080). Those rows are the JS delegate's
   field-access reads (`this.chart` → `chart`, `Math.sin` → `Math`) carrying
   machine-readable reasons (`isFieldAccess`, `bareRead`,
   `evidenceClass: usage_contextual`), which is what honesty-contract §4 asks for.
   They are still below the 0.7 line and must not be consumed as fact.
2. **The R7 word list produced 10 false positives in 10 raw hits** on the
   element-plus draw — `todo` (a real data property), `placeholder` (a real prop
   AND a real component: `docs/examples/image/placeholder.vue`), `symbol` (a real
   method in `views/icons/index.vue`). Re-measured 2026-10-05 over 1,140 `.vue`
   files and 24,867 relationships (`script/vue-fix/vue-r7-adjudication.ts`):
   **40 candidate-word endpoints, 40 of which resolve to a published symbol, 0
   real findings.** Empty endpoints are 0 in all 30 census cells across the three
   corpora and all ten types. The m60 ledger's 46 R7 sites deserve the same
   re-read: a word list is a candidate generator, not a verdict.

**The template-call gap, measured and deliberately not shipped.** The lane
documents "template event bindings do not emit calls" as a scope boundary. A
template expression is an expression: re-parsing all 8,526 template expressions on
the 1,151-file corpus with the javascript grammar finds **497 containing a
`call_expression`, in 143 files**, with 182 distinct callee leaves (`$emit` 28,
`t.toUpperCase()` 97, and the component's own handlers — `handleLink`,
`setVersion`, `downloadProject`, `submitForm`, `openMsg`…), and **0 shadowed by a
v-for/slot local**, so every one of them names a component member. That is a real,
common construct this lane does not publish. It is not shipped because the vue
`calls` ORACLE derives truth from the embedded script trees only
(`differential.ts:22288`) while `calls` IS in the compared-label allowlist, so 497
new analyzer rows would every one read as UNEXPLAINED against a master-owned
baseline. The svelte lane is the precedent and the size of the change: its oracle
carries an explicit template-call mirror (`differential.ts:22323`). Vue needs that
mirror first. Probe: `script/vue-fix/vue-template-call-probe.ts`.

## What is and is not verified

The per-type verdicts, the six questions per emitted type, every RULED
measurement and every gate result are in the next section, which supersedes the
2026-09-30 notes this file used to carry in this slot. Two of those notes were
wrong and are corrected there:

- `overrides` was recorded here as "genuinely not emitted". It IS emitted, on the
  one shape an SFC parse can read without leaving the tree (a same-file `const`
  mixin literal plus the component's same-named member), pinned by fixture
  `vue/options-mixin-overrides` since 2026-10-03.
- `exports` was recorded as "via JS analyzer (`export default`)" without saying
  what the row pointed at. It pointed at the keyword `default`, resolving 0 of 121
  on vue-element-admin. F19 removed that row on 2026-10-04; **F19 was REPAIRED
  2026-10-25** (Lead-ruled): the delegate's marked row (`meta.isDefault`) is kept and
  the seam publishes its own `meta.sfcDefaultExport` row for the TS dispatch's
  anonymous default expression — 144 rows over the whole population (121 JS + 23
  TS), exactly the census F19's rationale recorded, `exports` 146 in total.

## What is and is not verified — the 2026-10-04 re-measurement

Every number in this section was taken through production `parseFile` with the SFC
seam live, on 2026-10-04, by the two lane-owned instruments in `script/vue-fix/`.
Where an earlier figure in this document disagrees, THIS section is the current
one and the reason is given.

**What the differential says, and what it cannot say here.** The lane reads
`MISSING=0 / unexplained=0` on its compared labels (200-file draw, 2026-09-30),
and the compared-label set is only
`["extends", "implements", "instantiates", "renders", "overrides", "calls"]`
(`differential.ts:25628`). Everything else this lane emits is outside the
comparison, which is the DERIVATION debt quantified above.

**`bun script/m14/differential.ts --lang vue` did NOT run on this machine**, and
the reason is not this lane: `differential.ts:21418-21421` requires EVERY repo in
`LANG_REPOS ∪ SECOND_CORPUS` to exist before it starts a lane, and throws on the
first absent one. `grails-core` is absent here, so the sweep dies naming groovy's
corpus while being asked about vue; `vue-core` (typescript's second corpus) is
absent too, so it would die again. **No lane can be differentially checked on this
disk.** Corpus re-acquisition or a per-lane corpus precondition is a master
decision; the gate is untouched.

**What was run instead, with its result:**

| gate | result |
| --- | --- |
| `bun script/m14/run-fixtures.ts --lang vue` | at 2026-10-04: pass **53**, fail **1** — `vue/decorator-metadata-868`, caused by the shared matcher (below), not by the analyzer. **Current (2026-10-25): pass 64, fail 0** — the ontology wave closed every red fixture (relabel pins converted, F19 repaired, evidence floor applied); fresh run evidence is the gate run for task-61 |
| `bun script/vue-fix/vue-mutation-proof.ts` | **6 mutants, 6 CAUGHT, 0 survived** |
| `bun script/m60/verify-vue-no-regex.ts` | **PASS** — 0 regex literals, 788 generated v-for shapes equivalent, header consistent |
| `bun script/m14/audit-analyzer-grammar.ts` | **vue PASS**, refs 45, unknown 0, unknownFields 0 (cpp/rust FAIL on 4 unregistered literals — pre-existing, recorded in the workstream) |
| `bun script/m14/vue-contains-oracle-run.mts --repo vuejs,vue-element-admin,element-plus` | oracle 470 rows, analyzer agrees 416 (**88.5%**); element-plus 253/253, vuejs 12/12, vue-element-admin 151/205 |
| `bun script/m14/ontology-coverage-gate.ts vue` | **exits 2 — no ruling table for `vue`.** `RULED_BY_LANG` (`ontology-coverage-gate.ts:194`) holds `bash` and `json` only, so the arbiter refuses to report rather than calling every un-emitted type unjustified. The lane's own construct probe (`script/vue-fix/vue-construct-probe.ts`) is the substitute, and a VUE entry in that table would let the arbiter run |
| `bun script/vue-fix/vue-ontology-census.ts` (three corpora, production path) | the per-type table above |
| `bun script/vue-fix/vue-construct-probe.ts` (1,151 `.vue` files) | the RULED-type measurements above |

**The 54 `contains` disagreements are the oracle's, measured.** `vueComponentName`
(`script/m14/oracles/vue-contains.ts:331`) takes the first `pair` whose key is
`name` with a string value ANYWHERE in the script tree, so an ECharts series entry
`series: [{ name: 'front' }]` (Keyboard.vue:132) becomes the component's identity:
the oracle then attributes all six members of Keyboard.vue to a component called
`front`, and LineMarker.vue's to `CUCC`. The analyzer's rule is the correct one —
`name:` is read only as a DIRECT named child of the `export default` object
(`real-vue-analyzer.ts:468`). Wired as it stands the oracle would report 54
permanent false MISSINGs, 11.5% of that corpus's oracle truth. The oracle is
marked "READ, never modified" and lives under the shared `script/m14` tree, so
this is reported rather than fixed.

**The 2026-10-04 failing fixture was a shared-matcher defect, not an analyzer one** (the branch described here is retained as reported; no vue fixture is currently red):
`run-fixtures.ts:345` intercepts a `null` constraint before the `meta.` branch at
`:369`, and unlike the array branch at `:331` it does not exclude `meta.` keys — so
`{"meta.decoratorLine": null}` compares against the non-existent top-level key
`actual["meta.decoratorLine"]`, which is always `undefined`, and therefore matches
EVERY row. In `expectRelationships` that turns the M59 "this edge must NOT carry x"
assertion into a wildcard (a false green); in `forbidRelationships` it forbids the
very edge the fixture requires (a false red, which is what
`vue/decorator-metadata-868` and `svelte/decorator-metadata-868` are showing).
7 assertions in 5 lanes are written against that branch. Master-owned; reported.

**Outgoing only.** Every edge this lane emits starts at the component being
analyzed. Resolving who points AT a given symbol — the reverse direction — is a
separate subsystem that is not built: the store persists `source_external` /
`target_external` for rows it cannot resolve inside the file, and nothing walks
them backwards. So "who calls this component?" is not answerable from this lane's
output alone, and any consumer that wants it needs the reverse pass.

So "100%" means *100% of the relation types the oracle derives, on the corpus it
derives them from* — not the whole `ParseResult`. The highest-value outstanding
items in this lane, in order: (1) the template `calls` mirror in the vue oracle, so
497 measured call expressions can be published; (2) an oracle + allowlist pair for
`uses` and `references`; (3) a VUE ruling table in `ontology-coverage-gate.ts`;
(4) the `meta.x: null` matcher fix, which unblocks two lanes' fixtures.

## Supported constructs

- SFC decomposition: `<template>` + `<script>` + `<style>` blocks located via
  the tree-sitter-vue `element` tree; template pass and script pass are
  independent, no source-text scanning
- `<script setup>` (JS + TS): imports, top-level const/let/var, function
  declarations, `defineProps`/`defineEmits` macros (filtered as compiler
  macros) — `Button.vue`, `UserList.vue`, `App.vue`, `Negative.vue`
- Options API (`export default`): `name`, `props` → property, `emits` →
  event, `data` → method, `computed` → property, `methods` → method,
  lifecycle hooks → method — `Card.vue`
- Template components: PascalCase (`<Card />`) and kebab-case
  (`<router-link />`, `<router-view />`) → renders (leaf tag name;
  builtin HTML/Vue tags filtered; the host mounts the component, nothing is
  `new`ed — the 2026-10-24 relabel) — `UserList.vue`, `App.vue`
- Calls: leaf targets, member-expression chains, `this.$emit(...)`,
  `await fetch(...)` → `fetch`, `more.json()` → `json` — all fixtures
- Negative fixtures: template bindings (`v-if`/`v-for`/`v-model`/`@input`/
  `{{ }}`) never become symbols or calls; builtin HTML tags never instantiate;
  locals/params (`tmp`, `e`) never become symbols; `defineProps` never emits
  a symbol or call — `Negative.vue`

## Unsupported / explicit-unknown constructs

- `lang="ts"`/`"tsx"` blocks are dispatched to the **TypeScript** analyzer (#903/M60);
  the JS analyzer is the default only for a plain `<script>` block, where it resolves
  `method_definition` scopes inside the Options-API default-export object (the TS
  analyzer emitted those call sources as `module`, M12.12). Type annotations ride the
  TS delegate as metadata; they are not synthesized as symbols by the seam.
- Template event bindings (`@click="handler"`) do not emit calls — only
  component instantiation is extracted from the template pass. **This is a
  measured GAP, not a scope boundary, and it is not closed here:** 497 of 8,526
  corpus template expressions contain a call expression (143 files, 182 distinct
  callee leaves). It cannot be closed from this lane because the vue `calls`
  oracle derives truth from the embedded script trees only while `calls` is in the
  compared-label allowlist, so the new rows would all read as UNEXPLAINED. The
  measurement, the shadow analysis and the svelte mirror to copy are in
  "What is and is not verified" above.
- Slotted/`<component :is>` dynamic components are not resolved (dynamic
  target, family contract). **Measured:** 82 occurrences in 51 files
  (`vue-construct-probe.ts`), so the construct is present and the ruling stands
  only because the target is computed at runtime.
- `lang="ts"` scripts ARE dispatched to the TypeScript analyzer (M60/#903), so
  the first bullet above is narrower than it reads: a `lang="ts"` block's
  type-level rows come from the TS delegate.

## Regex inventory

**0 usages.** The census is the authority (`validation/m12/results/regex-census.json`)
and this file now agrees with it: the six literals the census used to register here
were **deleted**, not re-registered, on 2026-09-30.

| removed pattern | replaced by |
|---|---|
| a case-insensitive test for the substring `line`, classifying a metadata **key name** so `decoratorLine`/`decoratorLines`/`line` get the script-block offset | `key.toLowerCase().includes("line")` |
| a character class stripping every quote from a `name:` value | the file's existing `unquote` helper |
| an identifier character class, used in **two** places | one shared hand-written tokenizer (`collectIdentifierNames`) |
| the `v-for` collection pattern and its tail-less sibling | `parseVForDirective` |

Three of those were not unavoidable. The identifier class was the interesting one:
the lane already had a hand-written stack machine tokenizing the *same* input class
one method away, so it ran **two tokenizers for one job and they disagreed on
method** — a disagreement the census itself recorded as a reason to review the
patterns. Deleting the class deleted the duplication with it.

The `v-for` pair was the hard one, and `parseVForDirective` reproduces three
behaviours a naive parser gets wrong: the alias head is the **shortest** run
without a `)` (lazy, not greedy), the `)` belongs to the **keyword match** rather
than the head, and `.` does not match a newline, so a collection spanning lines
fails the pattern and the caller falls back to the whole directive — while its
tail-less sibling still matches, which is why shadowing survives that case.

**Zero is a claim, so it is gated.** `script/m60/verify-vue-no-regex.ts` counts the
literals *and* re-derives the equivalence between the removed `v-for` patterns and
the shipped parser over 788 generated shapes on every run. That gate exists because
the first hand-written parser was **wrong**: it consumed the separator greedily
instead of backtracking, so `v-for="item in  "` reported no collection where the
regex reported one — differing on 170 of 799 shapes while **all 47 fixtures still
passed**. Equivalence was then confirmed end-to-end: byte-for-byte identical output
over all 1,139 corpus files (25,028 relationships, 7,078 symbols).

The legacy analyzer (source-text `indexOf("export ")` scanning) was rewritten to
pure AST and the engine's SFC pre-parse uses byte-offset `raw_text` slicing — both
still true.

One thing is deliberately still regex-shaped in the *tests* rather than the
analyzer: `oracles/vue-contains.ts` and the zero-regex gate quote the removed
patterns on purpose, because a gate that re-derives an equivalence has to have
both sides.

## Complexity envelope

From `validation/m12/results/vue-complexity.json`:

| Run | files | symbols | relationships | wall ms | symbols/s | relationships/s | peak RSS |
| --- | --- | --- | --- | --- | --- | --- | --- |
| fixtures | 5 | 27 | 30 | 520.5 | 52 | 58 | 210.9 MB |
| corpus_subset | 400 | 2,033 | 8,532 | 7,907.8 | 257 | 1,079 | 352.9 MB |

Declared budgets: fixtures < 2 s (met: 0.52 s); 400-file corpus < 60 s
(met: 7.9 s).

**Payload and latency re-measured 2026-10-05 on the FULL element-plus draw**
(1,009 files, `script/vue-fix/vue-ontology-census.ts --repo element-plus
--mode prod`, production `parseFile`):

| channel | bytes |
| --- | --- |
| relationships (20,632 rows) | 4,310,880 |
| symbols (6,157) | 5,721,079 |
| `imports[]` (3,685) | 328,148 |
| **total ParseResult payload** | **10,360,107** |

Wall 35,981 ms for 1,009 files through production `parseFile`, with the census's
own per-file JSON serialisation in the loop — that serialisation is **not** in the
production path, so the figure is an upper bound on the payload measurement and
the documented 7.9 s for 400 files is the like-for-like latency number.

**Edge changes since the figures above, measured.** The 2026-10-24 relabel moved
2,235 template rows from `instantiates` to `renders` with the two-label total
UNCHANGED (2,277), so it added no edges; the 2026-10-25 F19 repair added 144
default-export rows (`exports` 2 → 146), taking the whole-population total from
24,765 to 24,909 edges over 1,155 files; the 2026-12-02 whole-population re-measure
adds +17 `uses` rows for the current **24,926** (pre-fix arm; **24,922** post-fix) over the same 1,155 files
(`validation/m14/measurements/vue-head-incoming-table1-2026-12-02.txt`; the residual
gate closes the same total — the dated 2026-10-25 paths this sentence used to cite
were never committed and are superseded, see the note above).
The declared budgets — fixtures < 2 s, 400-file corpus < 60 s — are unchanged and
still met; the whole-population arm (1,155 files, one process) is the current
latency/payload record.

Hot-path audit: SFC tree walked once (explicit stack); script subtree
delegated to the JS analyzer (single iterative traversal, scope per-frame
snapshots); Options-API extraction is a single pass over the `export default`
object's direct named children; template renders resolved with
O(1) name lookups (import map + builtin-tag set); containment from
`ownerName` in one pass. No O(n²) or per-symbol O(n) scans.

## Differential ground truth

- Ground truth: `validation/m12/ground-truth/vue.json`
  (authority: `manual_audit` — every fact verified against fixture source and
  the TS/JS family contract; 58 facts)
- Result: `validation/m12/results/vue-differential.json`
- Precision 1.000 / recall 1.000 / FP 0 / FN 0 / unknown 0, `passed: true`,
  `earliestFailingLayer: none`, `parseErrors: 0`
- **NOT re-run on 2026-10-04**: `bun script/m14/differential.ts --lang vue` aborts
  before any lane runs, because its corpus precondition demands every repo in
  `LANG_REPOS ∪ SECOND_CORPUS` and `grails-core` (and `vue-core`) are absent from
  this disk. The numbers above are therefore the 2026-09-30 M12 result and the
  2026-10-04 lane gates are the current evidence. The measured substitute is
  `bun script/m14/vue-contains-oracle-run.mts` (470 oracle rows, 88.5%
  agreement) plus the fixture and mutation runs recorded above.
- **2026-10-24 relabel cross-check, run three ways on the same 200-file draw**
  (`validation/m14/measurements/vue-extended-census.json`,
  `relabel.renders.differentialCrossCheck`): pre-relabel both sides `instantiates`
  (element-plus unexplained-by-label 448, imports 150 · vue-element-admin 297,
  extends 9, imports 8); post-relabel oracle-only-reverted prints `renders`
  COMPARED WITH NO TRUTH (492 comparable), proving the oracle move is load-bearing;
  post-relabel both-moved gives `renders` 458 / 297. **The same rows, the same
  counts, the label moved on both sides** (448→458 on element-plus are the
  delegate-JSX rows that were already `renders` and already uncompared; 297→297
  EXACT on vue-element-admin). The oracle-vs-analyzer normalization seam
  (`differential.ts`'s as-written `el-button` vs the analyzer's registry name
  `ElButton`, F31) predates the relabel and is unchanged by it — the lane's known
  open resolution seam, not a regression.
- **Re-run 2026-10-05 with `--repo vue-element-admin`, which scopes the corpus
  precondition to one repo and gets past the abort.** The vue lane reports:

  ```
  [vue-element-admin] vue: files=60 tree-truth=375 covered=375 (100%) MISSING=0
        | analyzer-edges=375 unexplained=2 (0.5%) heuristic=0
        | unexplained-by-label: extends=2
  [vue-element-admin] vue: COMPARED WITH NO TRUTH: extends (2 comparable, 0 truth)
  ```

  (a second run of the same command reported `unexplained=6`, because the lane's
  file sample rotates between runs — the honest form of this number is a range
  over runs, not a single figure.)

  **The `extends` rows are correct and the oracle is what cannot see them.** All 9
  corpus heritage rows name an imported module, so the embedded script tree holds
  an identifier and the word `mixins` and nothing that states what the base
  declares. See the `extends` row in the six-questions table for the per-file
  reproduction. This is why the differential's own `unexplained` is not 0 for
  this lane and is recorded here rather than explained away.

  The run then aborts later, on an unrelated lane: `vue-element-admin:xml parsed
  46 file(s) and derived ZERO truth edges — the parser or the oracle is dead, not
  clean`. That is the harness's own anti-fabrication guard firing correctly on the
  xml lane, and it is outside this lane's ownership.

## A defect found at the seam, attributed OUTSIDE this lane

Recorded because "found in a .vue file" is not the same as "belongs to the vue
analyzer", and a fix applied at the wrong layer is worse than no fix.

```js
export default {
  extends: { methods: { hi() { return 0 }, spare() { return 7 } } },
  methods:  { hi() { return 1 } },
}
```

Production `parseFile` on that `.vue` publishes `OrderA/class`, `hi/method`,
`spare/method`, **`hi/method`** — two runtime methods, three symbols, which
contradicts the M49/#745 last-wins ruling this lane implements.

Measured three ways:

| # | how | result |
| --- | --- | --- |
| 1 | the same object literal in a **plain `.js` file** through `RealJavaScriptAnalyzer`, no vue anywhere | `hi/method spare/method hi/method` — duplicates |
| 2 | the `.vue` through production `parseFile` | same duplication |
| 3 | inline-`extends` census over all 1,151 corpus `.vue` files | **0 occurrences** |

So the duplicate is produced by the **JavaScript delegate** and the vue seam
forwards it faithfully. A fix here would have suppressed a row the javascript
lane owns, masked the defect at its source for every other consumer of that
delegate, and regressed this lane's contract — which is not to filter rows another
analyzer is responsible for emitting. The fix that was written was reverted at the
time of the hunt (2026-10-04); the file has since changed for the 2026-10-24
relabel and the 2026-10-25 F19 repair / evidence-floor work, so the revert is a
record of that decision, not a claim about HEAD.

Corpus prevalence is 0, which is why 54 passing fixtures did not catch it — the
same trap this lane's own zero-regex gate records (47 fixtures passed while a
hand-written parser disagreed with its removed regex on 170 of 799 shapes).
**Filed for the javascript lane**, with the repro above. Probe:
`script/vue-fix/vue-dup-symbol-probe.ts`.

## Confidence

**What the column means.** `confidence` is EMISSION certainty — how sure the analyzer is that the relation is
written in the source — not a resolution score. A row at `0.9` says "this read is there, and I am fairly but not
completely sure which declaration the name means"; a row at `1.0` says the relation is a syntactic fact.

### ★ Read the store with this in mind

`src/ast/parallel-indexer.ts:6486` writes **`rel.confidence || 1.0`**. **A row stored at `1.0` may be a stated
1.0, or a field the analyzer never set** — the absence is promoted to maximum certainty and nothing downstream
can tell the two apart. So a confidence figure read from the store is a figure about the default, not about the
analyzer. **Every number below was measured at the emission site over the whole admitted population**, which is
the only place the distinction survives. See
`validation/m14/verification/CONFIDENCE-ABSENCE-PROMOTED-TO-CERTAINTY.md`.

### Whole-population census (2026-12-02)

1,155 files · **24,922 rows · `absent = 0`** — no vue row is missing a confidence.

```
type          rows    1.0    >=0.9    <0.9    <0.7   %@1.0  %>=0.9  %<0.7
calls         7,956      0    7,956      0       0     0.0   100.0    0.0
uses          5,601      0    3,573  2,028   1,658     0.0    63.8   29.6
references    3,569      0    1,498  2,071       0     0.0    42.0    0.0
renders       2,257      0    2,257      0       0     0.0   100.0    0.0
imports       3,898  3,886    3,886     12      12    99.7    99.7    0.3
contains      1,469  1,469    1,469      0       0   100.0   100.0    0.0
exports         146    146      146      0       0   100.0   100.0    0.0
instantiates     16      9       16      0       0    56.3   100.0    0.0
extends          10      1       10      0       0    10.0   100.0    0.0
--------------------------------------------------------------------------------
overall   %@1.0 = 22.1   %>=0.9 = 83.5   %<0.9 = 16.5   %<0.7 = 6.70
tokens    {"1": 5,511, "0.95": 6,946, "0.9": 8,354, "0.6": 1,670, "0.85": 370, "0.8": 2,071}
```

### The verdict: mixed — the column is honest for `uses`/`imports`, and `calls` carries NO information

**★ `calls` is emitted at a hardcoded `0.9` — one value for the whole relation, bound and unbound rows alike.**
A band is only a signal if it separates, and this one cannot: **there is nothing to separate.** Measured at the
emission site on `element-plus` (1,008 admitted `.vue` parsed, 1,215 script files scanned into the declared-name
set, 7,688 names), HEAD `12ba6d1e6`, analyzer `47584fdde073dee8`:

```
calls rows = 7,105   bound 4,275 (60.2%)   UNBOUND 2,830 (39.8%)
distinct targets 1,046 · boundNames 833 · unboundNames 213

band        bound   unbound   unbound%
0.9-<1.0    4,275     2,830        100
```

**Every `calls` row in the corpus is at 0.9** — not one at `1.0`, not one below 0.9. The emission site is a
literal, not a computation: `real-typescript-analyzer.ts:9506` and `real-javascript-analyzer.ts:3376` both write
`type: Calls, confidence: 0.9`, and vue's `<script>` blocks delegate to those two producers. The rows that name
nothing are overwhelmingly the language's own globals — `computed` 578 · `map` 128 · `watch` 122 · `is` 96 ·
`includes` 81 · `nextTick` 76 · `unref` 69 · `reactive` 58 · `inject` 57 · `onMounted` 54 · `forEach` 50 — and each
one is published at the same 0.9 as a call that binds to a declaration in the same file.

**Why this matters even though it is not `1.0`.** Two things compose into a real defect rather than a cosmetic one:

1. **0.9 clears the 0.7 honesty floor**, so `classifyEvidenceTier` (`real-vue-analyzer.ts:3666-3690`) falls through
   to `evidenceClass = "usage_contextual"` — a legend tier that `src/lsp/evidence_tier.ts` rule 1 makes **final**
   (never re-derived, never re-upgraded). Nothing downstream can ever demote these rows, because the analyzer is
   the last place the floor can be applied.
2. **A constant carries zero information.** A reader who sees 0.9 on a `calls` row learns the constant, not the
   row. The earlier draft of this section read *"no `calls` row is sold as a fact"* from the fact that no row is at
   `1.0`; **that inference was wrong** — with a single value present, "not 1.0" says nothing about confidence.

**This is the F31/PascalCase lesson in a new place:** the fabrication pass 1 caught was emitted at **0.5** and the
column did flag it. The `calls` constant is the opposite failure — a number high enough to look like a considered
judgement and uniform enough to be no judgement at all. **Honest state: not fixed, named.** A per-row confidence
would have to be derived from whether the callee leaf binds, which is resolution work this lane has not done.

**`1.0-but-heuristic-evidence` is 0 for every type** — there is no row claiming certainty while carrying
heuristic-evidence metadata. That is the check that matters, and it is the one a store-level audit cannot make.

**`imports` at 99.7% `@1.0` is correct by construction** — an import statement is a syntactic fact. Its
0-resolved column is a target-shape fact (a module specifier names a FILE, not a declaration), not a defect; see
the differential section above.

**`uses` carries the honest uncertainty: 1,658 rows at 0.6**, 29.6% below the 0.7 line. These are the
template-read family, where the read is in the source but the analyzer cannot prove which declaration the name
means. **A sub-0.7 band is a heuristic by this project's honesty contract, and this one is labelled as one.**

**`references` at 42% ≥0.9** is the second band worth knowing: half of vue's reference rows are emitted below
0.9, which is what a `<style>`-embedded and template-derived reference should read.

### ★ BANDS ARE INVERTED FOR `references` — do not threshold on confidence here

Measured on `element-plus`, 700 files, against the repo's own declared names:

```
references@0.8     248 rows   248 resolved   100.0%   ← the LOW band resolves PERFECTLY
references@0.95    297 rows    60 resolved    20.2%   ← the HIGH band resolves a fifth as often
uses@0.95        1,056 rows  1,056 resolved  100.0%
uses@0.85          165 rows    54 resolved    32.7%
calls@0.9        2,046 rows    119 resolved    5.8%   ← one band, nothing to compare
```

**A consumer who thresholds on confidence gets the truth backwards for `references`.** The cause is that the band
is a **relation KIND** in disguise, not a certainty:

```
kind @conf                     rows  resolved  resolve%
unlabelled @0.8                 248       248     100.0%   ← a MEMBER/field read
type_alias @0.95                 30        10      33.3%
type_argument @0.95             101        29      28.7%
declared_type @0.95             151        20      13.2%
cast_target @0.95                12         1       8.3%
return_type @0.95                 3         0       0.0%
```

**`0.8` is "a member read" and `0.95` is "a TYPE annotation".** A member read names something the project declares;
a type annotation names `Array`, `HeadConfig`, `Partial<…>` — types that live in **lib.d.ts and the dependencies'
`.d.ts`**, which an in-project name set does not publish. **The kind predicts resolution across a 0%–100% range
while the number carries only two values.**

**Correct consumer guidance: filter on `metadata.relationshipType`**, not on `confidence` — for `references` the
number is a misplaced encoding of a distinction that should have its own label.

**This is the same class as the `calls` constant, one layer down.** `calls` emits ONE value so the band carries no
information; `references` emits TWO that encode a kind distinction — **in both cases the number is not a
confidence.** The `calls` constant is a defect; the `references` two-value encoding is real information in the
wrong column.

### What this does NOT establish

The band **counts** above are measured, and the `calls` band is now **measured to be empty as a signal** (one value,
so nothing separates). For the remaining types the **informativeness** of each band is still unmeasured — the
cross-tabulation needs a declared-name set that includes the sibling `.ts/.js` files, because a contract target is
routinely declared beside the SFC (`affix.vue` references `AffixProps`, which is an interface in `affix.ts`). **A
`.vue`-only denominator reports those correct rows as unbound and manufactures the very defect it is looking for —
measured, on this lane, which is why the first draft of that probe was discarded rather than published.** A band
that separates nothing is a number, not a signal.

## Corpus validation

- Corpus target: `validation/m12/corpus-manifest.json` → `element-plus@1b45ace0`
  (clean; 1,008 tracked `.vue` files — real component library source in
  `packages/components/`, SSR cases in `ssr-testing/`, docs examples)
- Sample: 400 tracked `.vue` files (deterministic: all 164
  `packages/components` + 62 `ssr-testing` + first-174 `docs` sorted; sample
  file `validation/m12/results/vue-corpus-sample.txt`, reproducible from
  `git ls-files`)
- Symbols 2,033 / relationships 8,532 / wall 7.9 s / **0 crashes /
  0 timeouts / 0 error files** — clean corpus validation (fresh parser per
  file, mirrors production pipeline; scan script
  `script/m12/vue-corpus-errors.ts`)
- The previous corpus target `vue_core@f8975657` had only 11 `.vue` files —
  retained as a candidate, replaced by the real corpus measurement
- **2026-10-25, the whole admitted population, one process, index=no** (the arm the
  completion gates read): 1,155 `.vue` files across 6 repos (element-plus 1,008 ·
  vue-element-admin 131 · vue-core 11 · nvim-treesitter 3 · gql-graphql-eslint 1 ·
  snacks.nvim 1), **0 parse failures**, TOTAL **24,926 edges** pre-fix / **24,922** post-fix
  (re-measured
  2026-12-02 at the current analyzer digest; the 2026-10-25 record was 24,909 —
  +17 on `uses`), eleven-term closure EXACT, 0 extFAIL / 0 bindFAIL / 0 causeFAIL
  (`validation/m14/measurements/vue-head-incoming-table1-2026-12-02.txt`, residual
  gate beside it; the declaration derived from it is
  `validation/m14/instruments/vue/incoming-declaration.json`). The 2026-10-25
  paths this bullet used to cite were never committed and are superseded.
- **2026-10-04, all three corpora, production `parseFile`, 0 parse failures and 0
  crashes on every one**: element-plus FULL 1,009 files → 6,154 symbols /
  20,632 relationships / 3,685 `imports[]` / 25 `exports[]` / 734 files carrying a
  delegated row / 69.5 s wall with this instrument's per-file JSON serialisation
  (not in the production path). vue-element-admin 131 → 996 / 4,235 / 209 / 121 /
  115 files. vuejs 11 → 66 / 169 / 25 / 0 / 4 files. The 1,009-file draw is the
  evidence the ontology verdicts rest on; the 400-file draw in the rows above is a
  subset of it and is 4.6× smaller per label.

## Evidence pointers

- Fixtures: `validation/m12/fixtures/vue/` (M12 hand audit) and
  `validation/m14/fixtures/vue/` (**64 passing, 0 failing at HEAD 2026-10-25**)
- Ground truth: `validation/m12/ground-truth/vue.json`
- Differential: `validation/m12/results/vue-differential.json` — NOT re-run on
  2026-10-04; see the corpus-precondition note above
- Complexity: `validation/m12/results/vue-complexity.json`
- Corpus sample: `validation/m12/results/vue-corpus-sample.txt`
- Regex census: `validation/m12/results/regex-census.json` (0 for this analyzer)
- **Whole-population arm (2026-12-02):** `validation/m14/measurements/
  vue-head-incoming-table1-2026-12-02.txt` (TABLE 1, fourteen types, closure EXACT),
  `validation/m14/measurements/vue-head-residual-gate-2026-12-02.txt` (same total
  CLOSED), `validation/m14/measurements/vue-extended-census.json` (emission +
  construct legs, five control arms PASS, the relabel three-arm cross-check), and
  the declaration `validation/m14/instruments/vue/incoming-declaration.json`
  (DERIVED from the arm by `script/m14/vue-declaration.ts`, which refuses a
  non-closure). Construct census: 0 decorators / 0 reference directives / 0 classes
  in 897 script blocks; 9 `mixins:` sites in 9 files (all imported bindings).
  **The 2026-10-25 artifact paths this bullet previously carried
  (`vue-head-incoming-table1-20261025.txt`, `vue-head-residual-gate-20261025.txt`)
  were never committed — `git log --all` shows no such object — and are superseded
  by the dated pair above.**
- **Lane instruments (2026-10-04, lane-owned, re-runnable):**
  - `script/vue-fix/vue-ontology-census.ts` — per-type census through production
    `parseFile`, with `--mode prod|engine|direct` so the SFC-seam difference is a
    measurement rather than an argument, plus the RAW label histogram and a
    corpus-level resolution pass
  - `script/vue-fix/vue-construct-probe.ts` — Instrument B of the ontology gate,
    over 1,151 real `.vue` files; every RULED type's population
  - `script/vue-fix/vue-template-call-probe.ts` — the template-call population
  - `script/vue-fix/vue-mutation-proof.ts` — 6 mutants against the shared fixture
    runner
  - `script/vue-fix/evidence/*.json` — the census and probe output behind every
    number quoted here
- Docs: this file

## Issue

Closes M12.12 (GitHub issue #151).
VUE_FIX lane (2026-10-04): F19 `exports → default` at the SFC seam, F20's
class-heritage seam fixture, and the per-type re-measurement recorded above.
Ontology wave (2026-10-24/25): the `renders` relabel (2,235 rows, total unchanged),
the F19 repair (144 default-export rows, task-61), the 0.7 evidence floor, and the
fourteen-type whole-population arm (24,909 edges, closure EXACT) with the derived
declaration.
