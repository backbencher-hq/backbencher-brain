# Vue — the 15-value verdict, three-way zero test (2026-12-02)

Lane: **Vue**. Population: whole admitted corpus, **1,155 `.vue` files across 6 repos**
(element-plus 1,008 · vue-element-admin 131 · vue-core 11 · nvim-treesitter 3 ·
gql-graphql-eslint 1 · snacks.nvim 1).

**A number that cannot name its arm is not checkable.** This lane has **TWO arms** and every
figure below names its side:

- **PRE-FIX arm** — digest `sha256:92f9f25f6308472e`, TOTAL **24,926**, renders 2,261.
  Artifact: `validation/m14/measurements/vue-head-incoming-table1-2026-12-02.txt`.
- **POST-FIX arm** — digest `sha256:a0dbae823d564e4a`, TOTAL **24,922**, renders **2,257**,
  after the PascalCase-builtin fabrication fix (commit `d81d042ae`) removed 4 rows.

**The table below is the PRE-FIX arm** (the committed whole-population artifact). The only cell
the fix moved is `renders`, and it is annotated in place. Both arms are recorded in
`validation/m14/instruments/vue/incoming-declaration.json` under `meta.postFixPopulations`.

**READ THE SPLIT, NOT THE LABEL.** The instrument's `otherUnresolved` column charges **verified**
binding rows into a column whose name says "unresolved"
(`script/m14/arm-declaration.ts:119-127`; vue's share of the fleet's 55,813 mislabelled rows is
**5,014**). The identity `otherUnresolved = unresolved + bindOK` holds **exactly** for every type
in this lane. Only the **unresolved (true)** column is genuinely unaccounted for.

## The table — every value, with its closure

| # | value | edges | resolved | extOK | amb(decl) | otherUnresolved | unresolved (true) | **bindOK (verified)** | verdict |
| --- | --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | --- |
| 1 | `calls` | 7,956 | 1,364 | 427 | 303 | 5,877 | 2,243 | **3,634** | **EMITTED** — tail is a documented FLOOR |
| 2 | `uses` | 5,601 | 4,123 | 194 | 41 | 1,185 | 350 | **835** | **EMITTED** |
| 3 | `contains` | 1,469 | 1,469 | 0 | 0 | 0 | 0 | 0 | **EMITTED**, 100% resolved |
| 4 | `imports` | 3,898 | 0 | 1,205 | 0 | 3,898 | 3,896 | **2** | **EMITTED — 0-resolved BY CONSTRUCTION** |
| 5 | `references` | 3,569 | 2,070 | 374 | 21 | 1,104 | 707 | **397** | **EMITTED** |
| 6 | `exports` | 146 | 2 | 0 | 0 | 144 | 23 | **121** | **EMITTED** (144 default-export repair) |
| 7 | `extends` | 10 | 7 | 1 | 0 | 2 | 2 | 0 | **EMITTED** |
| 8 | `implements` | 0 | 0 | 0 | 0 | 0 | 0 | 0 | **EMITTED, CORPUS 0 — CONSTRUCTIBLE** |
| 9 | `overrides` | 0 | 0 | 0 | 0 | 0 | 0 | 0 | **EMITTED, CORPUS 0 — CONSTRUCTIBLE** |
| 10 | `instantiates` | 16 | 0 | 0 | 1 | 15 | 9 | **6** | **EMITTED** (delegate-only post-relabel) |
| 11 | `decorates` | 0 | 0 | 0 | 0 | 0 | 0 | 0 | **EMITTED, CORPUS 0 — CONSTRUCTIBLE** |
| 12 | `renders` | 2,261 → **2,257** | 1,501 | 0 | 28 | 732 | 709 | **23** | **EMITTED** — vue's native strength; the 4-row drop is the fabrication fix |
| 13 | `mixes_in` | 0 | 0 | 0 | 0 | 0 | 0 | 0 | **ADJUDICATION — Lead-ruled, NOT a gap** |
| 14 | `part_of` | 0 | 0 | 0 | 0 | 0 | 0 | 0 | **DART-ONLY** (`src/ast/types.ts:162-190`) |
| 15 | `depends` | 0 | 0 | 0 | 0 | 0 | 0 | 0 | **NO EMITTER IN ANY ANALYZER** — recorded, not invented |

Closure: every row's buckets sum to its own edge count — the residual gate prints
**`CLOSED — every edge in one printed bucket`** for all fourteen emitted types. `extFAIL 0 ·
bindFAIL 0 · causeFAIL 0`. TOTAL **24,926** (pre-fix) / **24,922** (post-fix).

---

## The four non-emitted values — which of the three things each zero is

### ♣ `part_of` — a REAL ABSENCE (the concept does not exist)

`src/ast/types.ts:162-190` defines `part_of` from **Dart's** `part` / `part of` directives: a
library file is *part of* another library. Vue has no such construct — an SFC's blocks are
sections of one file, not fragments of a library, and there is no directive that makes one file a
part of another. **Verdict: REAL ABSENCE. Not a gap, and not constructible in this language.**
Recorded, not invented.

### ♣ `depends` — NO EMITTER ANYWHERE IN THE FLEET

Measured across every analyzer: `depends` has **0 emitters**. It is not a vue shortfall — no lane
produces it at all. **Verdict: FLEET-ABSENT.** Recorded here so the zero is attributed to the
right owner and not to this lane.

### ♣ `mixes_in` — an ADJUDICATION, with the runtime's own source as the citation

Vue's `mixins:` option **composes no supertype chain**. `vue-core`'s own runtime merges each
mixin's options into a **FLAT** options object by per-option merge strategy
(`componentOptions.ts` → `mergeOptions(resolved, base, strats)` with
`mixins.forEach((m) => mergeOptions(to, m, strats, true))`, checkout `f8975657`). The `types.ts`
contract defines `mixes_in` as "a class COMPOSES a mixin into its supertype chain" — the word
"mixins" is in Vue's API but the measured semantics are an **options merge**. The **9** corpus
sites are published as `extends{isMixin:true}`, the relation the semantics actually support.
**Verdict: ADJUDICATED — the zero is correct and the rows exist under a truer label.**

### ♣ `implements` / `overrides` / `decorates` — EMITTED, CORPUS 0, CONSTRUCTIBLE

These are **not absences and not missing emitters**. Each has a **live branch** whose positive
control PASSES (census artifact `validation/m14/measurements/vue-extended-census.json`, five
control arms): a TS class heritage in a script block emits `implements` through the full
production path; a decorated class emits `decorates`; a `/// <reference path=…>` emits `part_of`.

The construct census over the whole population is **0 sites for each**, and it is a *parse-tree*
census, not a text scan: **0 classes of any kind** across 897 script blocks, **0 decorator nodes**,
**0 reference directives**. A `.vue` SFC is a component, and the corpus writes no class-based
components and no decorators.

Measured through production `parseFile` on a written case: `implements: Widget -> Renderable`
conf 1.0 `structural` **and** `overrides: Widget.draw -> Renderable.draw` conf 0.95.

**Verdict: SEEDED, CORPUS-UNEXERCISED (csharp's class).** Counted once inside *implemented*,
never as an exclusion. The distinction that matters: a `0/0/0` census row **cannot** by itself
tell a live branch from a dead one — the **live positive control** is what tells them apart, and
it exists and passes for all three.

---

## The emitted values — where the resolve ratios come from

### `imports` — 0 resolved of 3,898 is BY CONSTRUCTION, and the split proves it

A Vue `import` names a **module path**, not a declaration. The delegate publishes the JS-family
contract `${modulePath}:${item}` (e.g. `vue:ref`, `./Inner.vue:Inner`), so the gate's declaration
key space **cannot** answer it — and it is not supposed to. The 3,896 "unresolved" rows are
module paths by design; the 1,205 `extOK` rows are external claims the project **verifies**; the
2 `bindOK` rows are targets spelled as bindings. **`extFAIL 0`** means the project never refuted
one of them. The `imports[]` channel on `ParseResult` carries the same rows a second way.

### `calls` — the tail is a FLOOR, proven row by row

2,136 unresolved+ambiguous rows over 389 distinct names, classified by declaration site:
**71.3% name nothing the repo declares** (JS builtins/DOM/runtime locals), **13.7% are declared
only in `.ts`/`.tsx`** — outside the `.vue`-only admitted population, so invisible *by
construction* — and of the **15.1%** that look declared, **303 are honest collisions** (≥2 `.vue`
declarations) and **19 were checked individually; all 19 are prototype methods on runtime
receivers** (`iconMap.values()`, `set.add()`, `store?.getFlattedNodes()`, `node.doCheck()`).
**Zero real defects.** The census is over the whole 5,932-row class, not a sample — the dump's
buckets sum exactly to TABLE 1's calls row with no bound marker.

The one mechanism worth naming: a composable imported by a **relative** specifier gets no binding
claim, because `real-typescript-analyzer.ts:5940` gates on
`!isProjectLocalSpecifier(modulePath, …)` — **deliberately**, since a claim over a project-local
import would launder a resolvable edge as external. The analyzer *has* the fact (its `imports`
edge carries `metadata.importedBindings: ["useLocale"]`); only the calls row stays bare. Of the
280 such rows, 244 resolve to a module that genuinely exports the name and 36 are `export *`
barrels. **Closing it needs a project index, not an analyzer fix.**

### `renders` — the lane's strength, and the one place a fabrication hid

Pre-fix 2,261 / post-fix 2,257 over the whole population. The markup test: **0 HTML/SVG/builtin
tag names** published as renders, and the 28 lowercase rows are real component usages (all
`isComponentUsage:true`; six are icon components from `@element-plus/icons-vue`). The **4-row**
fabrication was Vue's own **PascalCase** builtins — `<Transition>` et al. — which no lowercase tag
list can see. See `VUE-REVIEW-2026-12-02.md` §3.5 for the A/B, the safety census and the mutant.

### `references` / `uses` / `exports` / `extends` / `instantiates` / `contains`

`contains` is 100% resolved (1,469/1,469) — containment is structural and needs no name model.
`uses` resolves 73.6%. `references` carries the component-contract family (`defineProps`
**143**, `defineEmits` **79**, `provide` **39**, `inject` **56**) plus the delegate's type-level
rows. `exports` is 2 named + 144 default-export rows (the F19 repair), where the 121 `bindOK` rows
are the `default` keyword — a spelling no declaration can answer, which is why they are **marked**
rather than dropped. `extends` is 7/10 with the 9 corpus mixin sites published as
`extends{isMixin:true}`.

---

## Summary — the three-way test, answered

| the zero can be… | values |
| --- | --- |
| **REAL ABSENCE** (the language has no such construct) | `part_of` |
| **MISSING EMITTER** (nothing in the fleet produces it) | `depends` |
| **UNSATISFIABLE GATE** (emitter live, corpus cannot exercise it) | `implements`, `overrides`, `decorates` |
| **ADJUDICATED** (emitted, but the relation is the wrong one) | `mixes_in` |
| **EMITTED with a documented floor** | `calls`, `imports`, `renders` |
| **EMITTED and healthy** | `uses`, `contains`, `references`, `exports`, `extends`, `instantiates` |
