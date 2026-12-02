# SVELTE — REVIEW 2026-12-02

Lane: **svelte**. Analyzer: `src/ast/real-svelte-analyzer.ts`. Branch `main`.
This is the last wave for this language. Every number below is a measurement taken today, with the
command that produced it beside it; nothing here is carried forward from an artifact unless the text
says so and says why.

---

## 0. The state inherited, and the state now

| | at wave start | now | evidence |
| --- | --- | --- | --- |
| instrument `edges` key | **ABSENT from all 14 rows** | present on all 14, closure-proven | `validation/m14/instruments/svelte/incoming-declaration.json` |
| instrument digest | `659c7d46…` STALE | current, regenerated per arm | `meta.analyzerDigest` |
| dead citations | **4** | **0** | `npx tsx script/m14/verify-final-round-signoff.ts --lang svelte` |
| template sections | 11/11 | 11/11 | same |
| arbiter verdict | FAIL | **PASS** | same |
| fixtures | 54/54 | **55/55** (+1 written for the fabrication class) | `bun run script/m14/run-fixtures.ts --lang svelte` |
| mutants | 41 | **42** (+1 proven CAUGHT) | `bun run script/m14/mutate-analyzer.ts --lang svelte` |
| `renders` fabrication | **119 edges / 54 targets** | **0** | `script/m14/svelte-renders-channel-probe.ts` |

---

## 1. THE INSTRUMENT WAS MALFORMED — THE SHAPE REPAIR

`validation/m14/instruments/svelte/incoming-declaration.json` had **no `edges` key on any of its
fourteen per-type rows**. The rows carried `resolved` / `external` / `ambiguous` / `otherUnresolved` /
`unclassed`, and `meta.instrumentVersion` advertised the schema as
`edges/resolved/collRes/amb(decl)/…` — naming first the one field the body did not carry. A reader
summing `edges` got `undefined`; the `incoming-declaration` shape every other lane uses was broken on
this lane alone. (`meta.types_eleven` DID carry totals, which is what made the omission invisible:
a file that has the numbers somewhere reads as checked.)

**The repair is derived, not typed.** `script/m14/svelte-declaration.ts` reads the arm's own TABLE 1
and **refuses to write** unless:

- every row's eleven terms sum to its `edges` — `resolved + amb(decl) + unresolved + bindOK + bind? +
  bindFAIL + extOK + ext? + extFAIL + causeOK + causeFAIL`;
- the fleet TOTAL's terms sum to the fleet edge count, and the per-type rows sum to that same total;
- `amb(kind) ≤ amb(decl)` and `collRes ≤ resolved` (both are subsets, never addends);
- the population line is the FULL form (`parsed == corpus`), so a stride sample cannot back a
  population declaration.

Exit codes: 5 on any non-closure, 6 on a non-full population, 2 on a missing arm log. `edges` is
therefore **the sum the generator proved**, not a number typed beside one.

**The prior evidence was preserved, not deleted.** The file this replaced carried reasoning the
generator does not re-measure — the `renders` relabel's cross-check, the four extended-value
dispositions, the census's construct leg, the delegation-seam caveat. It is carried forward under
`meta.priorEvidence` with a `supersededTotals` block stating **prior 45,243 → current 45,281 = +38**
and why. A schema fix should not destroy reasoning it cannot regenerate.

**Measured, whole population** — `BB_CORPUS_ROOT=<root> npx tsx script/m14/incoming-gate.ts svelte
svelte 0`, 6,147 of 6,147 parsed, 0 failures, 0 degraded:

```
type          edges    resolved  collRes  amb(decl)  amb(kind)  unresolved  extOK   ext?  extFAIL  bindOK  bindFAIL
calls         3587     1341      0         416        241        787         264     0     0        779     0
uses          11486    9719      0         261        210        182         252     0     0        1072    0
contains      6260     6260      5781      0          0          0           0       0     0        0       0
imports       8993     0         0         0          0          781         6634    23    0        1555    0
references    752      344       0         0          0          181         74      0     0        153     0
exports       2482     2456      0         18         11         3           0       0     0        5       0
extends       16       6         0         0          0          6           1       0     0        3       0
implements    1        1         0         0          0          0           0       0     0        0       0
overrides     0        0         0         0          0          0           0       0     0        0       0
instantiates  191      68        0         0          0          7           2       0     0        114     0
decorates     1        0         0         1          1          0           0       0     0        0       0
renders       11512    481       0         832        329        9256        943     0     0        0       0
mixes_in      0        0         0         0          0          0           0       0     0        0       0
part_of       0        0         0         0          0          0           0       0     0        0       0
TOTAL         45281    20676     5781      1528       792        11203       8170    23    0        3681    0
```

The `--repo=svelte` arm reproduces the Lead's baseline **exactly** (19,745 edges / 14,039 resolved /
1,513 amb / 1,275 unres / 23 ext?), which is the cross-check that this instrument measures the same
thing the Lead measured.

---

## 2. ★ THE HEADLINE FINDING — `renders` published 119 markup elements as components

### 2.1 The symptom

`renders` resolved 481 of 11,512 — a 4.2% rate, the worst ratio in the wave. The ambiguity was not
diffuse: it concentrated on `Child` (139 declarations), `Widget` (74), `Component` (75), `Nested`
(100) — **the names Svelte's own test suite gives its fixture components**. `find . -name Child.svelte`
returns exactly 139 files, every one under `tests/`.

### 2.2 Measured: it was BOTH, and the split decides it

`script/m14/svelte-renders-channel-probe.ts` (+6 controls, all passing) over the `svelte` repo,
4,462 of 4,462 files:

| question | count |
| --- | --- |
| `renders` edges | 1,020 |
| resolved | 60 |
| ambiguous by declaration | 842 |
| **capitalized / dotted → a component BY NAME** | **896** |
| **lowercase, dot-free → MARKUP by Svelte's own rule** | **124** |
| … of which in the builtin vocabulary (correctly suppressed) | 1 |
| … of which are actual component *symbols* (legal) | 47 |
| … **FABRICATED — markup published as a component** | **76** |

Whole corpus the same instrument gives **119 fabricated edges across 54 distinct targets**.

### 2.3 The cause, proven from the compiler's own source

Svelte does not decide component-vs-markup with a list. It tests the **name**
(`packages/svelte/src/compiler/phases/1-parse/state/element.js:39`, corpus checkout):

```js
export const regex_valid_component_name =
  /^(?:\p{Lu}[$\u200c\u200d\p{ID_Continue}.]*|\p{ID_Start}[$\u200c\u200d\p{ID_Continue}]*(?:\.[$\u200c\u200d\p{ID_Continue}]+)+)$/u;
```

A tag is a `Component` node **iff it starts with an uppercase letter, or contains a dot**. Anything
else is a `RegularElement`. The analyzer filtered with a hardcoded vocabulary
(`HTML_BUILTIN_TAGS` ∪ `SVELTE_BUILTIN_TAGS`) — a rule of the wrong kind. A list can only approximate
"valid HTML", so **every valid element it omits becomes a fabricated component**: `marquee` (8),
`custom-element` (9), `x` (10), `y` (6), `menuitem` (2), `f:table` (2), `my-thing` (2), and the
CSS-test alphabet. The list also omitted **no** tag it should have kept, which is why no existing
fixture failed: the class is invisible to every aggregate.

### 2.4 The fix

`isSvelteComponentTag(tag)` (`src/ast/real-svelte-analyzer.ts`) implements **the compiler's rule**:
dotted → component; uppercase-first (read by code point, so astral-plane capitals are judged
correctly) → component; otherwise markup. `svelte:` primitives stay on their own reserved-namespace
branch. The vocabulary sets are retained (the vue parity gate holds the two tag sets identical, and
`svelte:` handling references them) but **are no longer the decision**.

Because the rule is about the name, **an element HTML invents tomorrow is markup by construction** —
this class cannot reopen.

### 2.5 The proof chain (all four legs)

| leg | evidence |
| --- | --- |
| **fails without the fix** | reverting to the vocabulary rule turns `svelte/markup-tags-are-not-components` RED with **all 8** forbid targets present (`marquee`, `menuitem`, `custom-element`, `my-thing`, `x`, `y`, `z`, `f:table` @0.95) |
| **passes with it** | 55/55 fixtures, `svelte/markup-tags-are-not-components` PASS |
| **mutant exists and is CAUGHT** | `svelte/vocabulary-rule-restored` — `CAUGHT (0 -> 1 failures)`, new failures: `svelte/markup-tags-are-not-components` **only** |
| **corpus moves as predicted** | `renders` 1,020 → **901** edges; fabrication **119 → 0**; legal components **exactly preserved** (891 capitalized + 10 dotted, both unchanged) |

The mutant is deliberately faithful to the **pre-fix rule** rather than to "publish every lowercase
tag": an over-catching mutant lights up `svg-filter-builtin-tags` and `renders-component-tags` for
the wrong reason and its catch becomes unattributable. The first version did exactly that (4 fixtures)
and was corrected — recorded because an unattributable catch is not a proof.

### 2.6 The over-suppression guard

`Widget` (uppercase) must keep rendering. A fix that widened the reserve until nothing was a
component fails the fixture rather than passing it. The dotted branch is pinned separately by
`svelte/namespace-component-tags`, so it is not duplicated here.

### 2.7 What remains ambiguous, and why it is a FLOOR

The 842 ambiguous edges are a **genuine collision, not a defect** — 690 of them are claimable through
an import/component channel:

```json
ambiguousDisposition: { claimable: 690, claimableTargetsMissing: 0, notSvelteSpec: 46, noBinding: 106 }
```

Every one of those 690 has an `import Child from './Child.svelte'` in the file whose relative
specifier **resolves to a real project file** carrying the component symbol. So a file-identity
channel is available — and it is a **floor**, not a fix, because the per-file analyzer does not hold
the project's declaration table. Priced in §6.

---

## 3. `imports` — 0 resolved of 1,547 (repo) / 8,993 (corpus): BY CONSTRUCTION, and documented

`imports` resolves **nothing**, and that is correct, not a defect. An import edge's target is spelled
`${module}:${item}` (`svelte/store:writable`, `./Child.svelte:Child`) or is a bare module path. **No
declaration in any file can answer a module path** — the target names a module, not a symbol in the
current file's scope. Verified from the live worklist:

```
imports  unres  svelte/store:writable
         unres  svelte:untrack
         unres  ./Child.svelte:Child
```

This is the same shape Groovy's lane documented. The column's meaning is stated in the artifact
(`meta.rules` / `resolution_caveats`): **`imports.resolved` is 0 BY CONSTRUCTION and is expected to
stay 0**; the meaningful columns are `extOK` (verified external) and `bindOK` (spelled as a binding,
which no declaration can answer).

The **23 `ext?`** are the real finding — §4.

---

(continues: §4 the 23 `ext?` claims · §5 the fifteen vocabulary values · §6 floors · §7 fallback rate)
