# VUE REVIEW — 2026-12-02

The permanent Vue lane's review page for wave 4. Written as work lands, not at the end.

Lane: `src/ast/real-vue-analyzer.ts` (3,815 lines) · corpus 1,155 `.vue` files over 6 repos
(element-plus 1,008 · vue-element-admin 131 · vue-core 11 · nvim-treesitter 3 ·
gql-graphql-eslint 1 · snacks.nvim 1).

**Instrument digest:** `sha256:92f9f25f6308472e` — arbiter reads **digest ok**.

---

## Gate status

`npx tsx script/m14/verify-final-round-signoff.ts --lang vue`:

```
lane     sections   dead cites  dup headings  digest
vue      11/11      0           0             ok
VERDICT: PASS on the four conditions this gate owns.
```

### The four dead citations — closed by making the artifacts real (commit `64be44f9a`)

All four were paths **no commit ever contained** (`git log --all -- <path>` is empty for each),
so the page presented measurements as checkable when no reader could re-derive a row of them.

| dead citation | resolution |
| --- | --- |
| `script/class-with-implements` | **Never a path.** It is the construct-census **key** `script:class-with-implements` (`script/vue-fix/vue-construct-probe.ts:209`, printed by `script/m14/vue-construct-probe.ts:209`). Repointed and the spelling corrected so it cannot be read as a file again. |
| `validation/m12/results/vue-corpus-sample.txt` | **Generated.** The page states its own selection rule (all 164 `packages/components` + all 62 `ssr-testing` + first-174 `docs` sorted); regenerated exactly that from `git ls-files` at element-plus@1b45ace. Verified 164+62+174 = 400. |
| `validation/m14/measurements/vue-head-incoming-table1-20261025.txt` | **Re-measured at the current digest** and committed at `…-2026-12-02.txt`. A Dec-2 run was NOT written into an Oct-25 filename — that would misdate it. |
| `validation/m14/measurements/vue-head-residual-gate-20261025.txt` | Same: re-measured, committed at `…-2026-12-02.txt`. |

The old paths are **superseded in the page text, not erased**, so a reader who remembers them
can see what happened.

---

## TABLE 1 — the whole admitted population, re-measured at the current digest

Artifact: `validation/m14/measurements/vue-head-incoming-table1-2026-12-02.txt`
(1,155 parsed of 1,155 · 6 repos · 0 parse failures · 0 degraded · closure EXACT).
Residual gate: `validation/m14/measurements/vue-head-residual-gate-2026-12-02.txt`
(`residual 5570 of 24926`, **CLOSED — every edge in one printed bucket**).

| type | edges | resolved | amb(decl) | amb(kind) | unresolved | extOK | ext? | bindOK | verdict |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| calls | 7,956 | 1,364 | 303 | 154 | 2,244 | 427 | 0 | 3,618 | emitted, large declared tail |
| uses | 5,601 | 4,123 | 41 | 5 | 396 | 194 | 0 | 847 | emitted |
| contains | 1,469 | 1,469 | 0 | 0 | 0 | 0 | 0 | 0 | emitted, 100% |
| imports | 3,898 | 0 | 0 | 0 | 1,086 | 1,205 | 1,605 | 2 | module-path contract, see below |
| references | 3,569 | 2,070 | 21 | 0 | 707 | 374 | 0 | 397 | emitted |
| exports | 146 | 2 | 0 | 0 | 23 | 0 | 0 | 121 | emitted |
| extends | 10 | 7 | 0 | 0 | 2 | 1 | 0 | 0 | emitted |
| instantiates | 16 | 0 | 1 | 0 | 9 | 0 | 0 | 6 | emitted (delegate-only post-relabel) |
| renders | 2,261 → **2,257** | 1,501 | 28 | 16 | 709 → 705 | 0 | 0 | 23 | emitted — vue's native strength. **THE FABRICATION FIX MOVED THIS ROW** (2,261 pre-fix / 2,257 post-fix): 4 PascalCase Vue builtins no longer published, see §3.5 |
| implements | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 0 | **emitted, corpus 0** (constructible) |
| overrides | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 0 | **emitted, corpus 0** (constructible) |
| decorates | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 0 | **emitted, corpus 0** (constructible) |
| mixes_in | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 0 | **adjudication, Lead-ruled** — see §4 |
| part_of | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 0 | **Dart-only concept** (`src/ast/types.ts:162-190`) |
| depends | — | — | — | — | — | — | — | — | **0 emitters in ANY analyzer** — not a vue gap |
| TOTAL | 24,926 | 10,536 | 394 | 175 | 5,176 | 2,201 | 1,605 | 5,014 | `extFAIL 0 · bindFAIL 0 · causeFAIL 0` |

**⚠ EVERY NUMBER ON THIS PAGE MUST NAME ITS ARM.** Two arms exist for this lane:
- **pre-fix** — digest `sha256:92f9f25f6308472e`, TOTAL **24,926**, renders 2,261 (artifact
  `validation/m14/measurements/vue-head-incoming-table1-2026-12-02.txt`).
- **post-fix** — digest `sha256:a0dbae823d564e4a`, TOTAL **24,922**, renders **2,257**, after the
  PascalCase-builtin fix (§3.5) removed 4 fabricated rows.

## ★ The `otherUnresolved` column NAMES THE WRONG THING — read the split, not the label

Solidity's finding (`script/m14/arm-declaration.ts:119-127`) holds in this lane and I am correcting
my own reading of it: the instrument's `otherUnresolved` column **charges verified binding rows
into a column whose name says "unresolved"**. The numbers are right; the label is wrong. Measured
over this lane's instrument — the identity `otherUnresolved = unresolved + bindOK` holds **exactly**
for every type, so nothing is double-counted:

| type | edges | resolved | **otherUnresolved** | unresolved (true) | **bindOK (verified binding)** |
| --- | --- | --- | --- | --- | --- |
| calls | 7,956 | 1,350 | 5,877 | 2,243 | **3,634** |
| uses | 5,584 | 4,165 | 1,185 | 350 | **835** |
| references | 3,569 | 2,070 | 1,104 | 707 | **397** |
| exports | 146 | 2 | 144 | 23 | **121** |
| renders | 2,261 | 1,501 | 732 | 709 | **23** |
| instantiates | 16 | 0 | 15 | 9 | **6** |
| imports | 3,898 | 0 | 3,898 | 3,896 | **2** |

**Vue's share of the fleet's 55,813 mislabelled rows is 5,014 bindOK** — of which `calls` 3,634
and `uses` 835. **No residual figure on this page may be re-quoted without this split.** The
practical consequence: when a road report says "calls has 5,877 unresolved", 3,634 of those are
rows the arbiter **VERIFIED** as binding claims — a target spelled `<callable>NUL<binding>`, which
no declaration can answer by construction. Only 2,243 are genuinely unaccounted for.

---

Delta vs the committed **2026-10-25** record (pre-fix arm): **+17 rows, ALL in `uses`
(5,584 → 5,601)**; every other type byte-identical — one emitter's rows on the delegate/`uses`
path, not a structural change. The 4-row drop from 24,926 → 24,922 is the fabrication fix and
nothing else. Both arms are recorded in the instrument (`meta.postFixPopulations`).

---

## ★ The `calls` census — the measurement that decides the lane

`calls` is the dominant class: 7,105 edges on `--repo=element-plus` alone, 1,173 resolved,
**1,839 unresolved + 451 ambiguous = 2,290 tail rows**. The question was whether those name
something the corpus DECLARES (a fixable name-model defect) or do not (a documented floor).

**Method (measured, not projected).** Full per-edge dump with both caps raised and filtered
before the bound, so no row is silently absent:
`BB_DUMP_LIMIT=100000 BB_DUMP_LABEL=calls … --dump`.
The dump closed exactly: 1,839 unresolved + 154 ambBoth + 143 ambDeclOnly + 314 externalVerified
+ 3,482 bindingVerified = **5,932 = TABLE 1's calls row**, with no `BOUND REACHED` marker.
So this census is over the whole calls class, not a sample.
Antecedent counts reproduced exactly: 7,105 / 1,173 / 297 amb(decl) / 1,839 unresolved /
314 extOK — identical to the Lead's baseline.

**Census by DECLARATION SITE of the 2,136 unresolved+ambiguous rows** (389 distinct names):

| class | rows | share | verdict |
| --- | --- | --- | --- |
| A. declared as a symbol in some `.vue` file | 322 | 15.1% | **303 are collisions** (declared in ≥2 files → genuinely ambiguous, correctly reported); **19 declared in exactly 1 file** — all 19 checked and every one is a **member call on a runtime receiver** (`iconMap.values()`, `set.add()`, `store?.getFlattedNodes()`, `node.doCheck()`), i.e. a prototype method coinciding with an unrelated same-named symbol. **0 real defects.** |
| B. declared only in `.ts`/`.tsx` — outside the `.vue` population | 292 | 13.7% | **Population floor, by construction.** The gate's admitted population is `.vue` only, so a composable declared in a sibling `.ts` file is invisible to it. Not an analyzer defect. |
| C. declared nowhere in the repo | 1,522 | 71.3% | JS builtins, DOM, runtime locals — `map` 128, `is` 96, `push` 87, `preventDefault` 64. The cited-host-global class. |

**VERDICT: the `calls` tail is a FLOOR, not a defect.** 71.3% names nothing the repo declares,
13.7% sits outside the admitted extension set, and of the 15.1% that looks declared, 303/322 are
honest collisions and the remaining 19 are prototype methods. **There is no large fixable win in
`calls` by name resolution** — the rows are where the per-file model and the `.vue`-only
population put them.

**The one measured mechanism worth naming** (class B's shape, `reference`-grade): a call to a
composable imported by a **relative** specifier gets no binding claim, because
`real-typescript-analyzer.ts:5940` gates the claim on
`!this.isProjectLocalSpecifier(modulePath, …)`, and that returns `true` for any `.`/`/` specifier.
**This is deliberate and correct**: a claim over a project-local import would launder a resolvable
edge as external. The analyzer's own `imports` edges DO carry the binding evidence
(`metadata.importedBindings: ["useLocale"]`) — only the calls row stays bare. Measured on the
280 relative-import tail rows: **244 resolve to a module that genuinely exports the name, and the
remaining 36 are `export *` barrels** whose name is declared one hop deeper. All 280 are the same
class, and closing it needs a project index, not an analyzer fix.

---

## §3 `renders` — vue's native strength, and NOT a fabrication class

1,916 edges on `--repo=element-plus` · 1,434 resolved · 436 unresolved · 23 ambiguous.
Whole population: 2,261 edges · 1,501 resolved · 709 unresolved · 28 amb(decl).

**The fabrication test the wave asked for: a `renders` edge to `<div>` is not a component
render.** Measured over every `renders` row this lane emits on element-plus — derived by
parsing all 1,008 files through production `parseFile` and reading the relationships directly,
not from the gate's aggregate:

| class | rows | share |
| --- | --- | --- |
| capitalized component references | 1,888 | **98.5%** |
| lowercase (single all-lowercase word) | 28 | 1.5% |
| **HTML / SVG / Vue-builtin TAG-name targets (`div`, `span`, `svg`, `path`, `component`, `template`, `slot`, …)** | **0** | **0.0%** |

**VERDICT: NO FABRICATION CLASS.** Not one markup element is published as a `renders` target.
The builtin filter holds. This is the exact inverse of last wave's scala/kotlin/groovy/swift
findings, and it is worth stating plainly because `renders` is where such a class would hide.

**The 28 lowercase rows are NOT markup either — they are real (if ambiguous) component usages.**
Every one carries `isComponentUsage: true`; six of them (`<minus/>`, `<plus/>`, `<loading/>`,
`<close/>`, `<bar/>`, `<thumb/>`) name **icon components from `@element-plus/icons-vue`**
rendered through a locally-registered lowercase alias, and the rest are one-word global
component tags. None is an HTML element. This is the documented **F31 rule**'s deliberate
deviation (`src/ast/real-vue-analyzer.ts:223-235`): a single all-lowercase word is published
**as written**, because Vue tries the written spelling first — and the deviation was MEASURED on
the corpus, not assumed: capitalizing one word would **GAIN 8 and LOSE 20** edges, so the rule
stops one step short of Vue's capitalize on exactly this shape. A "fix" that capitalized them
would be a regression by 12 edges.

**The 1,888 capitalized rows point at real declarations:**
- **1,634 (86.5%)** name something the repo declares (`defineOptions({name:'ElButton'})`, an
  exported name, or a `.vue` symbol).
- **254 (13.5%)** name an **external package component** — 154 distinct names, overwhelmingly
  `@element-plus/icons-vue@^2.3.2` (`ArrowDown`, `CaretRight`, `CircleClose` …), which is a
  workspace dependency, not part of the admitted corpus. Correct to be external.

**One metadata asymmetry, measured and explained (not a defect).** 26 capitalized rows carry no
`isComponentUsage` and no `tagAsWritten`/`resolution`. All 26 are in `docs/examples/table-v2/*.vue`
— files whose block is `<script lang="tsx" setup>`, so they are the **delegate-JSX producer**, a
different path with a different metadata shape, exactly as the page documents (`+ 26 delegate JSX
rows from <script lang="tsx"> docs files`). No other file shape shows it.

**Residual gate over this class closes exactly:** dump = 436 unresolved + 16 ambBoth + 7 ambDeclOnly
+ 23 bindVerified = **482 = TABLE 1's non-resolved renders total**, no bound marker. Of the 436
unresolved, the dominant cause is the documented **registry-name seam**: the analyzer publishes
Vue's resolved registry name (`ElButton` for `<el-button>`) while most targets resolve in neither
denominator because they are globally registered in a `components: {}` map or live in a UI
library. That is a stated cause with a run falsifier, not an open defect.

---

## ★ §3.5 THE FABRICATION THIS LANE ACTUALLY HAD — Vue's own PascalCase builtins

The §3 markup sweep came back clean, and that clean result was **wrong in a way worth recording**,
because the same assumption sat in both the analyzer and the first version of my own probe.

**Vue's compiler accepts the PascalCase spelling of its own builtins as the SAME builtin**:
`<keep-alive>` and `<KeepAlive>` are one component. The analyzer's `VUE_BUILTIN_TAGS` held only
the **kebab** spelling, so `<Transition>`, `<TransitionGroup>`, `<KeepAlive>`, `<Teleport>`,
`<Suspense>` and `<Component>` — the spelling the ecosystem writes and Vue's own docs use —
slipped past the markup filter and were published as `renders` targets.

**MEASURED, whole admitted population: 4 fabricated rows, all `Transition`, all element-plus docs
pages** (`vp-demo`, `vp-nav-full`, `vp-overlay`, `vp-subnav`). `docs/.vitepress/vitepress/
components/vp-overlay.vue:8` writes `<Transition name="el-fade-in">` with **no import and no
`components:` registration** — it is Vue's builtin and the analyzer published it as a component
render. **Invisible in every aggregate**, which is exactly why the brief ranks fabrications above
misses.

**Why two independent runs both reported zero.** My probe tested target names against a list of
lowercase HTML/SVG tag names; the Lead's independent 400-file probe did the same. **The defect
was a PascalCase spelling that no lowercase tag list can ever contain**, so both instruments were
structurally blind to it — two implementations agreeing on a wrong zero, which converts a
hypothesis into a certified fact. The lesson, now in the wave record: **independent verification
must differ in its ASSUMPTIONS, not just its code.**

**The fix and its proofs:**
- `VUE_BUILTIN_TAGS` now carries **both spellings**.
- **A/B proven** — the fixture fails without the fix: with it `renders = [RealChild]`; without it
  `renders = [Transition, TransitionGroup, KeepAlive, RealChild, Teleport, Suspense, Component]`.
  The positive control `RealChild` survives both, so the filter is not silencing real components.
- **Safety measured, not assumed** — zero corpus files import or register a component named
  `Transition`/`TransitionGroup`/`KeepAlive`/`Teleport`/`Suspense`/`Fragment`, and `Component`
  appears only as `import type { Component } from 'vue'` (`container.vue:11`, never rendered).
  The added list cannot swallow a declared component.
- **Mutant `vue/builtin-pascal-fabrication`** restores the defect and is **CAUGHT**.
- **Population moved: 2,261 → 2,257 renders**, TOTAL **24,926 → 24,922** — exactly the 4 rows and
  nothing else. The instrument records both arms (`meta.postFixPopulations`) so every count can
  name the side of the fix it came from.

**Generalisation worth propagating:** *any lane that filters framework builtins by kebab-case
alone has this exact hole.*

---

## §4 The zero rows, ruled

- **`implements`, `overrides`, `decorates` — emitted, corpus 0, CONSTRUCTIBLE.** Each has a live
  branch pinned by a positive control, and a construct census of 0 sites over the whole
  population. The path is the TS delegate's class-heritage/decorator emission forwarded by the
  SFC seam; the corpus writes zero classes and zero decorators inside `.vue` script blocks.
- **`mixes_in` — adjudication, Lead-ruled 2026-10-24, not implemented.** Vue's `mixins:` option
  composes no supertype chain; `vue-core`'s runtime merges options into a FLAT object by
  per-option strategy (`mergeOptions`). The `types.ts` contract defines `mixes_in` as
  supertype-chain composition, so the 9 corpus sites publish as `extends{isMixin:true}` instead.
- **`part_of` — Dart-only.** `src/ast/types.ts:162-190` defines it from Dart's `part`/`part of`
  directives. The concept does not exist in Vue; the 0 is a REAL ABSENCE, not a missing emitter.
- **`depends` — 0 emitters in ANY analyzer.** Not a vue gap and not fixable from this lane.

---

## §5 The symbol surface — every Vue form, with a count

Measured by parsing **all 1,155 admitted files** through production `parseFile` and reading
symbols/relationships directly. **Every count below names which side of the `renders` fix it
came from** — the pre-fix arm is `24,926` total / `2,261` renders, the post-fix arm `24,922` /
`2,257`.

### SFC blocks — all present

| block | files | note |
| --- | --- | --- |
| `<template>` | 1,149 | present in 99.5% of files |
| `<script>` (no `setup`) | 783 | Options-API / plain script |
| `<script setup>` | 120 | Composition API |
| `<script lang="tsx">` | 11 | the delegate-JSX producer, different metadata shape |
| `<style>` | 352 | never a symbol (correct — CSS is not this lane's surface) |

### Compiler macros — present in source vs. published

| macro | sites in corpus | published as |
| --- | --- | --- |
| `defineProps` | 166 | **143** `isPropContract` references + prop symbols/contains |
| `withDefaults` | 98 | propagates defaults onto the prop contract (fixture `with-defaults-propagation`) |
| `defineOptions` | 131 | component `name` (F16) — `isScriptSetupComponent` identity |
| `defineEmits` | 92 | **79** `isEmitContract` references + event symbols |
| `defineExpose` | 67 | exposed members |
| `defineSlots` | 3 | **GAP — see below** |
| `defineModel` | **1** | **GAP — see below** |
| `defineAsyncComponent` | 0 in corpus | constructible (fixture `c.vue` probe emits the call) |

### The two gaps, each with its count and its price

**GAP 1 — `defineSlots` publishes no slot symbols.** Corpus: **3 sites**. `defineSlots<{…}>()`
declares named slots with their props; the analyzer treats it as a compiler macro (correctly
suppressing the CALL edge) but does not expand the type literal into slot symbols or contract
edges. Priced: 3 sites × ~2 slots = **~6 symbols**, requiring a new type-literal reader for the
slot shape. **Not fixed**: the construct is present in 3 of 1,155 files (0.26%), and inventing a
symbol shape for a construct that also has no consumer in the graph would be a fabrication risk
out of proportion to ~6 rows. **A named floor.**

**GAP 2 — `defineModel` publishes no implicit prop/emit.** Corpus: **exactly 1 site**
(`vue-core/packages-private/sfc-playground/src/VersionSelect.vue:8`,
`const version = defineModel()`). Vue semantics: this declares an implicit **`modelValue` prop**
and an **`update:modelValue` emit**. Measured on that file: the binding `version` IS published
as a `constant` and IS read by a `uses` edge, but **zero** `isPropContract` and **zero**
`isEmitContract` rows name `modelValue` / `update:modelValue`, and no prop/emit symbols exist.
Priced: **1 row pair (2 edges + up to 2 symbols) over the whole corpus.** **Not fixed** — the fix
is a real semantic expansion (name derivation, default-value handling, `v-model:name` argument
form), and its entire corpus yield is 2 edges. **A named floor with the arithmetic that refuses
the remedy.**

### Options API — fully published

Fixture `b.vue` probe (production `parseFile`): `defineComponent` → `class MyComp`;
`props` → 2 property symbols owned by the component; `emits` → 1 event symbol; `data()` →
property; `computed` → property; `methods` → method symbols; `extends: Base` → `extends` edge;
`components: { Inner }` → `renders` edge; `this.$emit` → call. `isOptionsApi` present on 23
corpus rows.

### Composables and framework primitives

`useXxx` composables are published as ordinary `function`/`constant` symbols (**1,031 functions**
in the population, of which the `use`-prefixed subset is the composable surface — they are not a
special kind and need not be, because a composable is just a JS function). `ref`/`reactive`/
`computed`/`watch` publish call edges; `provide`/`inject` publish **39** `isProvideContract` and
**56** `isInjectContract` references — the framework contract family, distinct from plain calls.

### Template surface

| construct | measured | verdict |
| --- | --- | --- |
| template expression `uses` | **3,303** `isTemplateExpression` | published |
| template interpolation `uses` | **207** `isTemplateInterpolation` | published |
| `renders` (component tags) | **2,257** post-fix, 2,231 with `isComponentUsage` | published |
| `renders` JSX (delegate) | 26 | separate producer, different metadata |
| `<slot>` / scoped slots | no symbols (correct — a slot is not a declaration) | reads flow through template `uses` |
| template refs (`ref="el"`) | `ref("el")` publishes the binding as a `constant`; the template side adds no edge | correct — a template ref names a script binding, already published |
| directives (`v-if`/`v-for`/`v-model`/custom) | v-for/v-slot locals shadow correctly (V4); `v-model` contributes `uses` reads | published |
| dynamic `<component :is>` | emits a `uses` of the `:is` expression, **no** `renders` | **correct** — the target is dynamic and unresolvable per-file; emitting a render would be a fabrication |
| `<KeepAlive>`/`<Transition>`/`<Teleport>`/`<Suspense>` | **0 renders** post-fix | **fixed this session** — was 4 fabricated |

---

## §6 Fallback rate — measured, and it is zero

The wave's warning was that a file that fails to parse returns a **successful** fallback at
confidence 0.4/0.5 (`pool-worker.ts:458/:484`) while `filesFailed` still reads 0, and **no gate
can see it**. Measured directly by parsing every admitted file through production `parseFile` and
counting three things separately:

| measurement | count | population |
| --- | --- | --- |
| `r.fallback === true` | **0** | 1,155 / 1,155 files |
| throws | **0** | same |
| files with an error-severity parse diagnostic | **0** | same |

**Zero across the board, over the whole population.** This is a fleet-level negative worth
stating beside julia's and solidity's zeros: three of wave 4's four lanes parse their entire
corpus with no silent fallback. The gate's own `parse failures: 0 · degraded (regex fallback): 0`
header agrees.

---

## §7 Mutants — 59, all caught

`npx tsx script/m14/mutate-analyzer.ts --lang vue` → **all 59 mutants caught — the gates can
fail.** 58 existed at lane start; the 59th is `vue/builtin-pascal-fabrication`, added this session
to pin the fabrication fix.

**The mutant that could not have caught anything on its own, and why it does.** The new mutant
re-fabricates the PascalCase builtin rows. On a fixture that never emitted them it would match
nothing and **SURVIVE, proving nothing** — the trap the brief names. It fires only because
`vue/builtin-pascal-spelling` exists, a fixture independently proven to fail against the real
pre-fix analyzer (a manual revert produced all six forbidden targets). Reported as:
`CAUGHT vue/builtin-pascal-fabrication (0 -> 1 failures; new failures: vue/builtin-pascal-spelling)`.

Fixtures after the fix: **65/65 pass, 0 regressions** (64 baseline + the new one).

---

## §8 What is still not explained, and why each row is still there

| residual class | count | why it is still there |
| --- | --- | --- |
| `calls` tail names nothing the repo declares | 1,522 | JS builtins / DOM / runtime locals — no declaration can ever answer them |
| `calls` tail declared only in `.ts`/`.tsx` | 292 | the admitted population is `.vue`-only; a sibling `.ts` composable is outside it *by construction* |
| `calls` tail = honest collision (≥2 `.vue` declarations) | 303 | genuinely ambiguous; reducible only by a receiver/owner channel, which the gate measures as resolving **0** of them |
| `calls` tail = prototype method on a runtime receiver | 19 | `iconMap.values()`, `set.add()` — not project declarations; all 19 checked individually |
| `imports` unresolved module paths | 1,086 | `${modulePath}:${item}` is the JS-family contract; a module path is not a declaration |
| `imports` unverifiable external claims | 1,605 | no identifier owner and no project fact — stated, not resolvable per-file |
| `renders` registry-name seam | 709 | the analyzer publishes Vue's resolved registry name; the component is globally registered or in a UI library |
| `references` unresolved | 707 | delegate type-level rows + contract targets outside the file |
| `defineSlots` / `defineModel` contract expansion | 3 / 1 sites | priced above; the instrument that would move them is a type-literal slot reader and a model-name derivation, neither justified by ≤6 rows |


- **`implements`, `overrides`, `decorates` — emitted, corpus 0, CONSTRUCTIBLE.** Each has a live
  branch pinned by a positive control, and each carries a construct census of 0 sites over the
  whole population. The analyzer is the TS delegate's class-heritage/decorator path forwarded by
  the SFC seam, and the corpus writes zero classes and zero decorators inside `.vue` script blocks.
- **`mixes_in` — adjudication, Lead-ruled 2026-10-24, not implemented.** Vue's `mixins:` option
  composes no supertype chain; `vue-core`'s own runtime merges options into a FLAT object by
  per-option strategy (`mergeOptions`). The types.ts contract defines `mixes_in` as supertype-chain
  composition, so the 9 corpus sites are published as `extends{isMixin:true}` instead. The citation
  is the runtime's own source, not an assertion.
- **`part_of` — Dart-only.** `src/ast/types.ts:162-190` defines it from `part`/`part of`
  directives in the Dart grammar. Vue records 0 because the concept does not exist here.
- **`depends` — 0 emitters in ANY analyzer.** Not a vue gap and not fixable in this lane.

---

## Population note (environment)

The declared corpus is **not** at `$PWD/.corpus` on this checkout (that tree holds 117 `.vue`
files). The real root is `/home/ishaq2321/bb_tests/repositories` (199 repos), reached via
`BB_CORPUS_ROOT`. All numbers on this page were measured there, and every run's artifact header
records the override, so no rate here is silently compared against the default root's.

---

## PASS 2 — the correctness check pass 1 could not make

Pass 1 measured **how much resolves**. Pass 2 ran the differential, which measures **whether it is right** — and
the difference is every row that was never emitted, because **a row that does not exist does not fail to resolve.**

```
differential   vue-core: files=11 tree-truth=96 covered=96 (100%) MISSING=0 unexplained=0
               element-plus: imports unexplained 47 -> 0, coverage 74.9% -> 81.9%
fixtures       66/66 (was 65)    mutants 60/60 caught (was 59)
```

### The defect: one `imports` edge, counted TWICE, from three causes

`Header.vue:4` is `import { downloadProject } from './download/download'` — a plain **static named** import. The
differential reported MISSING `downloadProject` **and** UNEXPLAINED `./download/download:downloadProject`, which
looks like two defects and is **one edge spelled two ways.**

- **Defect A (ANALYZER).** The vue seam re-spelled every colon-free import target as `<module>:<item>`. That is
  right for a **package** specifier and **wrong for relative/absolute**, where JSD53 (`real-typescript-analyzer.ts`,
  `bareLocalItem`) deliberately publishes the **bare declared name** — the only spelling a resolver can bind. **The
  seam undid the delegate's own contract.**
  **Class rate with production `parseFile`: 40 of 80 element-plus `.vue` files, 3 of 11 vue-core — 100 + 10 rows.**
  Not one file's quirk. Top specifiers are the Vue idiom: `../../composables/lang`, `../common/vp-link.vue`.
- **Defect B (ORACLE).** The JS import oracle's **default** branch skipped `isProjectSpecifier` while its named
  branch applied it — so on a relative default the oracle and the analyzer agreed on a row **neither had derived
  from the rule.** *(That "fix" was itself wrong; see the pass-2 ledger §6 — the two delegates genuinely differ
  and the oracle is now delegate-aware.)*
- **Defect C (ORACLE).** Package imports used the LOCAL ALIAS (`vMousewheel`) where the analyzer publishes the
  DECLARED name (`Mousewheel`, alias in metadata).

### The `contains` oracle was imported by NOTHING

`script/m14/oracles/vue-contains.ts` — 590 lines, rule documented — **existed and was wired to nothing.** The
"oracle with no entry compares nothing" shape in a sixth direction: never wired at all. Wired with truth +
allowlist in one change; it then **under-derived against its own documented rule** (`objectKeys` read `pair` only
so all ES2015 shorthand members were invisible; `data()` had no branch). After the fix:
**`contains` unexplained 8 → 0 (element-plus), 242 → 0 (vue-element-admin).**

**Note: my "zero contains disagreement" at the 11-file sample was real but partly vacuous** — at that sample the
oracle derived 1 row where the analyzer had 8 on Breadcrumb alone. **A small sample can hide an oracle that does
almost nothing.**

### A fixture had encoded the defect as correct

`validation/m14/fixtures/vue/script-relations.expectation.json` pinned `./helper:helper`. **The fixture asserted
defect A was correct.** Updated to `helper` after confirming the TS delegate publishes bare. **Same shape as
julia's "the qualified path is the identity of the binding": a fixture stating the bug as a rule.**

### Still open, named not closed
- **`renders` = 128 unexplained on element-plus** — the documented registry-name seam (pass 1 §3), not an imports
  question.
- **`extends` is COMPARED WITH NO TRUTH** (7 comparable, 0 truth) on both repos and **every run exits 6 on it** —
  an **undeclared truth gap**, pre-existing. **vue has 7 real `extends` edges and no oracle.**
- **The 8 rows with no confidence at all** need their emission sites traced.
- **Cross-language and the per-type `otherUnresolved − bindOK` reconciliation** are not done for this lane.

---

## PASS 3 — the confidence column, the residual column, and the constant my first verdict missed

```
fixtures   66/66        mutants 60/60 caught
differential  --lang vue --repo vue-core --sample 40
              covered 96 (100%) MISSING=0 unexplained=0
arbiter     11/11 · 0 dead cites · digest ok
```

### 1. ★ `calls` carries a HARDCODED constant, and my first verdict said the opposite

The question was whether the 2,136-row `calls` tail — 71.3% of which names nothing the repo declares — is
published as certainty. **The answer is neither 1.0 nor a low band: it is `0.9`, one value for the whole
relation.**

```
calls   7,956 rows   {"0.9": 7,956}   at1=0  ge90=7,956  lt90=0  lt70=0
```

Measured at the emission site on `element-plus` (1,008 `.vue`, 1,215 script files scanned, 7,688 declared names):

```
calls rows = 7,105   bound 4,275 (60.2%)   UNBOUND 2,830 (39.8%)
band 0.9-<1.0        bound 4,275            unbound 2,830        unbound% = 100
```

**The emission site is a literal, not a computation:** `real-typescript-analyzer.ts:9506` and
`real-javascript-analyzer.ts:3376` both write `confidence: 0.9` in the callee arm; **no vue arm computes a `calls`
confidence at all.** The unbound rows are the language's own globals — `computed` 578, `map` 128, `watch` 122.

**My committed verdict (`12ba6d1e6`) read "`calls` is 100% at ≥0.9 and NONE at 1.0 — the lane states a band rather
than a certainty." That inference was WRONG: with only ONE value present, "not 1.0" says nothing about
confidence.** The lane caught it with a measurement and the doc now says so (`1bb18eaa6`).

**Why it is a defect even though it is neither 1.0 nor the 0.5 fabrication band:** **0.9 clears the 0.7 honesty
floor**, so `classifyEvidenceTier` (`:3666-3690`) assigns `usage_contextual` — a tier `evidence_tier.ts` rule 1
makes **FINAL**. A row that names nothing is published as a confident usage and nothing downstream can demote it.
**Named, not fixed** — a per-row value needs the callee-leaf binding result.

### 2. The other two relations DO discriminate

`uses` emits `{0.95: 3,303 · 0.85: 370 · 0.9: 270 · 0.6: 1,658}` with evidence classes splitting correctly
(`inferred` = exactly the 1,658 at 0.6), and `references` emits `{0.8: 2,071 · 0.95: 1,405 · 0.9: 93}`.
**`1.0-but-heuristic-evidence` is 0 for every type** — no row claims certainty while carrying heuristic evidence.

**Whole population: 1,155 files · 24,922 rows · `absent = 0`.**

### 3. The lane caught its own instrument manufacturing an inversion

`vue3-band-informativeness.ts` built its declared-name set from `.vue` files only, so targets declared in a sibling
`.ts` (e.g. `AffixProps` in `affix.ts`) scored unbound and **manufactured an inversion on `references`**. Fixed
denominator. **That probe was not what produced the `calls` answer** — separately verified.

### 4. The `extends` panic was already retired

The pass-2 item *"`extends` is COMPARED WITH NO TRUTH and every run exits 6"* **does not reproduce** on either
repo. See `PASS2-VUE-EXTENDS-CLAIM-CHECKED.md`. It came off the open list before this pass began.

### Still open on this lane
- **`calls` confidence is a constant** — named, needs the callee-leaf binding result.
- **`uses`/`references` band informativeness** — the counts show spread but the resolve-rate-per-band is
  unmeasured, so their bands are not yet shown to predict anything.
- **`otherUnresolved` per-type reconciliation** for vue.
- **Cross-language** for vue — svelte and julia both now have positive results to model against.

---

## BOOM — vue

Verified by the Lead from HEAD, not from a lane report.

```
arbiter        11/11 sections · 0 dead cites · 0 dup headings · digest ok · PASS
digest         sha256:a0dbae823d564e4a == the analyzer bytes on disk (post-fix arm)
fixtures       65/65 pass, 0 fail
mutants        59/59 caught, 0 survived
fabrication    4 rows (PascalCase builtins as components) -> 0, fixed and mutant-pinned
fallback       0 / 1,155 files — r.fallback 0, throws 0, error-severity 0
15 values      every one with a verdict AND a count (VUE-15-VALUE-VERDICT-2026-12-02.md)
symbol forms   every SFC form counted; two named floors with their arithmetic (defineSlots ~6/3 sites, defineModel exactly 1 site)
residual       every class named: calls tail is a documented FLOOR (2,136 rows)
arms           pre-fix 92f9f25f/24,926/renders 2,261 · post-fix a0dbae82/24,922/renders 2,257 — both named
```

**Contributions to the campaign:**

1. **The sixth fabrication class** — Vue's compiler treats the PascalCase spelling of its own builtins as the
   same builtin, so `<Transition>`, `<KeepAlive>`, `<Teleport>`, `<Suspense>` escaped a kebab-only filter and
   were published as `renders` targets. **4 rows, all `Transition`, all element-plus docs pages** —
   `vp-overlay.vue:8` writes `<Transition name="el-fade-in">` with no import and no registration.
2. **A refused "fix" that would have regressed the lane**: capitalizing the 28 lowercase rows would GAIN 8
   and LOSE 20. **The F31 deviation is measured, not assumed.**
3. **The method lesson of the wave, which it taught by correcting the Lead:**
   *"my first probe reported 0 markup targets and so did yours — because both tested against all-lowercase
   tag lists, and the defect was a PascalCase spelling no lowercase list can contain. Two implementations
   agreeing on a wrong zero is worse than one. **Independent verification has to differ in its assumptions,
   not just its code.**"*
4. **Four dead citations closed by making the artifacts real** — one was never a path (a construct-census
   key), one regenerated from its own stated selection rule (164+62+174 = 400, verified), two re-measured and
   committed at the dates they were actually run. It **refused** to write a Dec-2 run into an Oct-25 filename.

**Vue is closed.**
