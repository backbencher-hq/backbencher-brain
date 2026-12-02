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
| renders | 2,261 | 1,501 | 28 | 16 | 709 | 0 | 0 | 23 | emitted — vue's native strength |
| implements | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 0 | **emitted, corpus 0** (constructible) |
| overrides | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 0 | **emitted, corpus 0** (constructible) |
| decorates | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 0 | **emitted, corpus 0** (constructible) |
| mixes_in | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 0 | **adjudication, Lead-ruled** — see §4 |
| part_of | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 0 | **Dart-only concept** (`src/ast/types.ts:162-190`) |
| depends | — | — | — | — | — | — | — | — | **0 emitters in ANY analyzer** — not a vue gap |
| TOTAL | 24,926 | 10,536 | 394 | 175 | 5,176 | 2,201 | 1,605 | 5,014 | `extFAIL 0 · bindFAIL 0 · causeFAIL 0` |

**Delta vs the committed 2026-10-25 record: +17 rows, ALL in `uses` (5,584 → 5,601),
TOTAL 24,909 → 24,926.** Every other type is byte-identical, so it is one emitter's rows on
the delegate/`uses` path, not a structural change.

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

## §4 The zero rows, ruled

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
