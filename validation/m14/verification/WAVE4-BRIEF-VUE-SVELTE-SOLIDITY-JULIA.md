# WAVE 4 — vue · svelte · solidity · julia

**The owner's instruction, verbatim in effect:** *"in the same way as I told you earlier that we are doing
these languages one last time and we won't come back — the new languages given to you are Vue, Svelte,
Solidity, julia. Huge reviews must be made. Let them work, but you need to verify their work as well. You can
have verify/fix loops, reviewers as well, so that these analyzers and their docs, scripts, cross-language, all
the relationships are resolving and to the best number. And you and your agents can commit their own work
only."*

**There is no next wave for these four.** Everything doable is done now or it is undone until a community
issue reopens it.

## The state you inherit — measured by the Lead, not estimated

All four analyzers **already exist** and their fixture suites already pass:

| lang | analyzer | fixtures | mutants | corpus | grammar | differential |
| --- | --- | --- | --- | --- | --- | --- |
| **vue** | 3,815 lines | **64/64** | **58** | 1,155 `.vue` | PASS | yes |
| **svelte** | 3,262 lines | **54/54** | **41** | 6,147 `.svelte` | PASS | yes |
| **solidity** | 3,518 lines | **37/37** | **0** ⚠ | 421 `.sol` | PASS | yes |
| **julia** | 3,505 lines | **11/11** | **0** ⚠ | 2,008 `.jl` | PASS | yes |

**This wave is REVIEW AND REPAIR, not creation.** Do not rewrite an analyzer that passes 64 fixtures. The
work is: find what it does not publish, prove it, fix it, and close every relationship value with a verdict.

## ★ FIRST ORDER OF BUSINESS: the instruments are all stale, and one is malformed

```
vue        digest ABSENT                        analyzer is 92f9f25f6308472e
svelte     recorded 659c7d46…                   analyzer is c5c1d3f172901aeb   MISMATCH
solidity   recorded f4c684d3…ff7 (64 hex!)      analyzer is 6b8f2bde9b09cf53   MISMATCH + wrong length
julia      recorded 7f8562e9…e77 (64 hex!)      analyzer is 1b7dff329df8a328   MISMATCH + wrong length
```

- **solidity and julia record a full 64-character SHA-256** where the fleet convention is the first **16**
  hex characters. **A digest nothing can compare is worse than no digest** — it looks checked.
- **svelte's instrument has NO `edges` key at all.** Every per-type row carries `resolved`/`external`/
  `ambiguous`/`otherUnresolved` but no total, so anything summing `edges` gets nothing. **Fix this artifact
  first** — it is the shape every other lane's declaration uses.

The arbiter (`audit:final-round-signoff`) now covers all eight lanes and reports the real starting state:

```
vue       11/11 sections ·  4 dead cites · digest ABSENT
svelte    11/11 sections ·  4 dead cites · digest STALE
solidity   8/11 sections ·  6 dead cites · digest STALE
julia      8/11 sections · 10 dead cites · digest STALE
```

**Twenty-four dead citations and not one current digest across four lanes.** Fixing the artifacts and the
dead citations is lane work, and it is cheap — do it in your first unit.

## ★ SECOND: solidity and julia have ZERO mutants — the gates there cannot fail

`mutate-analyzer.ts` has 58 mutants for vue and 41 for svelte, and **none for solidity or julia**. On those two
lanes **a green fixture suite proves nothing**, because a gate that cannot fail is decoration. **Building
mutants is a precondition for every claim you will make in this wave**, not a follow-up task:

1. Write a fixture that pins each behavior.
2. Write a mutant that restores the defect the fix removed.
3. **Prove the fixture FAILS under the mutant** (`mutate-analyzer.ts --lang <lane>`).
4. Only then claim the fix.

If a mutant's filter matches nothing, it **SURVIVES** and proves nothing — that trap cost three lanes a
full day last wave. Rekey it or delete it and say so.

## The standing review contract — this is what "huge review" means

For every lane, in this order:

### 1. The whole analyzer, not the residual

Walk the analyzer's own surface and check each thing it *should* publish actually is published, with a number
for each:

- **symbols** — every declaration form your grammar has: top-level, nested, local, anonymous, lambdas,
  destructuring, type aliases, enums and their members, interfaces/protocols/traits, properties with custom
  accessors, extension declarations, operator forms, companion/static shapes, constructors, parameters, type
  parameters, imports/exports/reexports, and the framework-specific shapes each language has
  (**vue**: SFC blocks `<script setup>` / `<template>` / `<style>`, `defineProps`, `defineEmits`, `defineExpose`,
  composables; **svelte**: `$props`, `$state`, `$derived`, `$effect`, snippets, `<svelte:component>`, stores
  `$foo`, reactive `$:`; **solidity**: contracts vs libraries vs interfaces, modifiers, events, errors,
  structs, enums, mappings, function visibility/mutability, constructors, receive/fallback; **julia**:
  modules, macros, `struct`/`mutable struct`, abstract/primitive types, functions with multiple dispatch,
  `where` clauses, keyword args, `do` blocks, string macros, `@enum`).
- **all 15 vocabulary values** — for each: `calls · uses · contains · imports · exports · references ·
  extends · implements · overrides · instantiates · decorates · renders · mixes_in · part_of · depends`.
  **Does your analyzer emit it? How many edges, how many resolved — and is `0` a REAL ABSENCE, a MISSING
  EMITTER, or an UNSATISFIABLE GATE?**
  That three-way test is the single highest-yield question of the last wave: it found `decorates` missing in
  4 of 4 lanes (worth 416 + 1,913 + 3,701 rows), a kotlin gate that could never fire, and swift's `renders`
  which turned out to be a corpus shortage. **Prove which one you have, per type, with a count.**
  `part_of` is a **Dart-only** concept (`src/ast/types.ts:162-190`, `part`/`part of` directives) and `depends`
  has **0 emitters in any analyzer** — do not invent either; record them as such and move on.
- **metadata** the engine consumes: owner/ownerName, receiver types, `declaredOn`, ranges (line AND column),
  visibility, complexity, generic parameters, modifiers, annotations/doc comments, qualified names, claims.
- **grammar audit** — every non-zero `refs`/`unknown`/`unknownFields` is a node shape you are not reading;
  name each and read it or record why not. **`PASS` means no DEAD literals; it cannot see a gap by OMISSION**
  — which is why a lane can read PASS while a whole declaration node goes unread. Cross-check the served
  inventory against your `type === "…"` tests and rule every untested node.
- **fallback rate** — a file that fails to parse returns a **successful** fallback at confidence 0.4/0.5
  (`pool-worker.ts:458/:484`) while `filesFailed` still reads 0, **and no gate can see it**. Measure it:
  parse files directly, count `r.fallback`, tree `hasError`, and throws separately.

### 2. For every gap: measure, then fix if doable

Order by **rows recoverable × correctness confidence**:

- **A defect** (something the store should hold and does not; a spelling no gate could answer; a **fabricated**
  row describing code the source does not contain) → **fix it.** Last wave found four fabrication classes
  (scala `*` 230, kotlin `Global` 1,607, groovy `def <T>` 43/169, swift C-functions 94) and every one was
  invisible in an aggregate.
- **A claim** (a closed vocabulary the corpus cannot declare) → only with `strict-absent`, a census proving
  the corpus declares **none** of the names, **`extFAIL 0`**, and **edges AND resolved both INVARIANT**, a
  fixture each way, and a mutant proving the list cannot swallow a declared name.
  **The safety argument: a claim that can only replace an unresolved row with a verified external one has no
  direction in which it can displace a resolution.**
- **A collision** (declared N ways) → only a receiver/owner channel can separate it. **Price it before
  building it, and check the proof case first** — groovy's receiver channel looked huge and was **1 claimable
  of 804**; it was correctly refused.
- **A floor** (separating information does not exist in a per-file model) → **name it, count it, price the
  instrument that would move it, and stop.** A named floor is a deliverable, not a failure.

### 3. Cross-language

These four lanes have something the last wave did not: **`differential.ts` already covers all four**, and the
cross-language mapper knows them. Use both. Any `<script>` block inside a `.vue`/`.svelte` file is
**TypeScript/JavaScript**, and any `<template>` is **markup** — a cross-language edge that mis-attributes one
of those is a defect, and the framework's own bridge (component → component via `renders`) is a real
cross-language handoff. State what your lane's cross-language story is and prove the parts you claim.

### 4. Docs must match a fresh run

Every section of `docs/analyzers/<lane>.md` must agree with the analyzer as it stands, not with the last
report. The arbiter checks 11 template sections, dead citations, duplicate headings and the digest — **8/11
and 10 dead citations is where solidity and julia start.**

## The bar for every claim

**Not accepted:** "resolved went up" without edges-invariant; a claim without `extFAIL 0`; a fix without a
fixture that fails without it; a mutant whose filter matches nothing; a number projected instead of measured;
a class called "unclassified"; a citation to a file that is not in the repository.

**Accepted:** a named class with a count; a floor with the instrument it would need; a refused remedy with the
arithmetic that refused it; an honest negative with its A/B; a measured limit where an aggregate number used
to be.

## Environment discipline — this box is the binding constraint

15.8 GB total; four whole-population arms took MemAvailable to 370 MB and killed four lane sessions last wave.

- Bounded arms only: contiguous **≤500-file** chunks, or `--repo=<repo>`. Never a whole-corpus stride.
- **≤2 lanes measuring at once.**
- `2>&1 | tee validation/m14/measurements/<lane>-<what>-2026-12-02.txt`
- Run fixtures/mutants when other lanes are **not** measuring.

**Real corpus repos measured by the Lead:** vue → `element-plus`, `vue-core`, `vue-element-admin` ·
svelte → `svelte`, `shadcn-svelte` · solidity → `solidity` · julia → `DataFrames.jl`, `Flux.jl`, `Flux.jl`,
`DifferentialEquations.jl`, `Aqua.jl`, `Documenter.jl`, `Graphs.jl`, `GLM.jl`, `LanguageServer.jl`.

## Commit discipline — ten agents share this checkout

1. **Explicit paths only.** `git add <path>`. **Never** `git add -A`, `git add .`, `git commit -a`.
2. **Never** `git stash`, `git checkout`, `git restore`, `git reset`, `git clean` — not even on your own
   files. To undo your own edit, re-edit the file or use the commit id explicitly.
3. **Never touch** `stash@{0}` (c/dart/rust work, not ours), `.agents/worktrees/*`, `.tools/wt-*`.
4. **Commit after every green unit.** Every lane last wave died 4–9 times; everything that survived survived
   because it was in git.
5. **A commit may be swept into another lane's message** by a concurrent commit of the shared index. If that
   happens: record it, verify by grep, move on. Do not rewrite history. **File contents are the only
   authority; commit-to-lane attribution is advisory on this checkout.**

## Say BOOM only when

Every symbol form checked · every one of the 15 relationship values has a verdict · every residual class
named with a count · mutants exist and all are caught · docs match a fresh run · instruments carry a current
digest · **and you can say, for every remaining row, why it is still there.**
