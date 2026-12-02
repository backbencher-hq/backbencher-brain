# The `renders` markup question, answered from three directions — and the answer differs by lane

The Lead flagged `renders` as the place a fabrication would hide: **a `renders` edge to `<div>` is not a
component render.** Two lanes measured it independently and reached **opposite conclusions, both correct**, and
the Lead re-measured one of them from scratch. This is the wave's cleanest example of why a cross-lane question
needs a per-lane answer.

## svelte: 119 FABRICATED rows, now 0 — the fifth fabrication class of the campaign

```
                        before          after
renders edges           11,512    ->    11,392     (-120)
  capitalized|dotted       896    ->       901     (891 capitalized + 10 dotted, UNCHANGED)
  lowercase dot-free       124    ->         4
    in builtin vocabulary    1    ->         1     (correctly suppressed)
    actual component symbols 47   ->        47     (legal)
    FABRICATED               76   ->         0     (119 corpus-wide, 54 distinct targets)
```

**THE CAUSE IS A RULE OF THE WRONG KIND, PROVEN FROM THE COMPILER** —
`packages/svelte/src/compiler/phases/1-parse/state/element.js:39` (corpus checkout, verified by the Lead):

```js
regex_valid_component_name = /^(?:\p{Lu}[$\u200c\u200d\p{ID_Continue}.]*|…(?:\.[…]+)+)$/u
```

Uppercase-first **or dotted** → `Component`; anything else → `RegularElement`. The analyzer filtered with a
**hardcoded vocabulary**, and **a list can only approximate "valid HTML", so every valid element it omits
becomes a fabricated component**: `marquee` 8, `custom-element` 9, `x` 10, `y` 6, `menuitem` 2, `f:table` 2.

**It omitted no tag it should have kept — which is exactly why no fixture failed and no aggregate could see it.**
That is the signature of every fabrication class this campaign has found.

**The single best piece of evidence is the −2 resolved decomposition:** `<dir>` and `<frame>` in svelte's own
a11y validator sample are valid HTML **elements** that resolved to an element symbol and a variable of the same
name. **Markup wearing a real symbol's name is the shape an aggregate never shows.**

## vue: ZERO fabricated rows — verified independently by the Lead

The vue lane measured every `renders` row by parsing all 1,008 element-plus files through production
`parseFile`; **the Lead re-derived it independently over 400 files**:

```
                              lane (1,008 files)   Lead (400 files)
capitalized component refs         1,888  98.5%          715
lowercase (one word)                  28   1.5%            7
HTML/SVG/builtin tag-name targets      0   0.0%            0   <- the fabrication class
```

**No `div`, `span`, `svg`, `path`, `component`, `template` or `slot` appears as a `renders` target from either
run.** vue's builtin filter holds.

**And the 28 lowercase rows are not markup either** — all carry `isComponentUsage: true`, and six name
**icon components from `@element-plus/icons-vue`** rendered through a locally-registered lowercase alias
(`<minus/>`, `<plus/>`, `<loading/>`). This is the documented F31 rule's deliberate deviation
(`real-vue-analyzer.ts:223-235`): a single all-lowercase word is published **as written**, because Vue tries the
written spelling first.

**That deviation was measured rather than assumed: capitalizing one word would GAIN 8 and LOSE 20 edges.**
A "fix" that capitalized them would have **regressed the lane by 12.** Nothing was changed.

## Why the two answers differ, and why that is right

| | svelte | vue |
| --- | --- | --- |
| markup/component rule | **syntactic** — uppercase-first or dotted | **resolution** — try the written spelling, else PascalCase |
| a lowercase one-word tag means | markup, **by construction** | **a real component alias** (icons) |
| the analyzer's mistake | enumerated a vocabulary instead of applying the rule | none |
| verdict | **119 fabricated → 0** | **0 fabricated, 28 legal** |

**A lowercase one-word tag is markup in Svelte and a component in Vue.** An analyzer that used one rule for
both would fabricate in one language and lose real edges in the other. **This is the transferable finding:
"is this name a component?" is answerable only from the language's own resolution semantics, and for svelte
those semantics are literally a regex in the compiler.**

## What each lane owes next

- **vue** — the symbol-surface census: `defineProps`/`defineEmits`/`defineExpose`/`defineSlots`, SFC blocks
  (`<script setup>` / `<template>` / `<style>`), composables, directives; then the fallback rate and the
  58-mutant audit. Its `calls` tail is already a documented FLOOR (2,136 rows: 71.3% declared nowhere, 13.7%
  outside the admitted `.vue` population, 15.1% declared of which 303/322 are honest collisions and 19/19
  remaining are prototype methods).
- **svelte** — the 23 `ext?` claims (a claim no gate can reach is worse than no claim), the 15-value
  three-way zero test, and the fallback rate. Its `renders` collision is a **named FLOOR with a priced
  instrument**: 690 of 842 ambiguous edges are claimable through an import/component channel, but `Child` has
  139 declarations against 139 `Child.svelte` files all under `tests/`, and a per-file analyzer does not hold
  the project's declaration table. **Correctly refused, correctly priced.**
