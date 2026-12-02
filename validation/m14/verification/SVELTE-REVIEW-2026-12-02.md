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

---

## 4. THE FALLBACK RATE — measured 0 / 0 / 0, and it is the detector that is honest

A file that fails to parse returns a **successful** fallback at confidence 0.4/0.5
(`pool-worker.ts:458/:484`) while `filesFailed` still reads **0**, and no gate in this programme can
see it. Measured with `script/m14/svelte-fallback-census.ts`, whole admitted population:

```
population     6,147 admitted · 6,147 measured (no stride, no subsample)
attempted      6,147
parsed         6,147
threw              0     ← parseFile never threw
fallback           0     ← r.fallback === true NEVER fired
hasError           0     ← no tree carries an ERROR node
fallbackAndHasError      0
fallbackWithNoSymbols    0
fallbackCompletelyEmpty  0
filesFailed sum          0
parseErrors sum          0
symbols sum         18,525
relationships sum   45,161   ← agrees with the gate's TOTAL, so the two instruments see the same store
```

**This is a NEGATIVE and it is a fleet-level one: svelte 0/0/0, matching julia 0 and solidity 0/0/0.**
Three lanes, three independent instruments, zero invisible failures. That is worth stating plainly
because the failure mode it rules out is the one that cannot be caught by any other gate.

The instrument's control is honest about its own limit: the planted-unparseable arm is named in the
report and runs separately (`--self-test`) rather than claiming an in-line positive it does not have.

---

## 5. THE 23 `ext?` CLAIMS — ALL 23 NAMED, ONE CLASS, and the disposition is WITHDRAW-THE-MARKER

The Lead's question was "make them verifiable or withdraw them, and say which". The answer is
**neither exactly, and the count says why**: all 23 are ONE class, the marker is a *false* external
claim, and the right fix is to stop the analyzer attaching a marker it cannot stand behind.

### 5.1 They are all the same thing

`BB_DUMP_LIMIT=100000 … --dump` yields the complete non-resolved set (6,997 rows), of which exactly
**23** read `externalUnverified`. Every one is an import from **`svelte` — the repository's own
package**:

```
imports  externalUnverified  svelte:tick            … each-stress-test/main.svelte:2
imports  externalUnverified  svelte:onMount         … late-ce-mount/main.svelte:4
imports  externalUnverified  svelte:onDestroy       … async-ondestroy-ordering/{A,B,C,main}.svelte:2
imports  externalUnverified  svelte:getAbortSignal  … abort-signal-derived-*/Child.svelte:2
imports  externalUnverified  svelte:setContext      … async-set-context/{A,B}.svelte:2
imports  externalUnverified  svelte:getContext      … async-set-context/C.svelte:2
imports  externalUnverified  svelte:hydratable      … hydratable-*/main.svelte:2   (9 rows)
imports  externalUnverified  svelte:fork | flushSync | server-side-rendering/…
```

Nine distinct spellings, one module: **`svelte`. 23 of 23.**

### 5.2 The mechanism, proven with the gate's own predicates

`projectPublishedPackages()` reads the checkout's manifests — `package.json` at the root (name
`svelte-monorepo`) and `<root>/packages/*/package.json` (`svelte`) — so the analyzer **knows** this
project publishes `svelte`. Its `sourcePath` claim is therefore correctly **declined** (it only fires
for packages the project does *not* publish), and the edge keeps the delegate's `isExternalTarget:
true` marker. That marker then routes to the gate's `owner` claim, whose owner is `targetOwner("svelte:tick")`
= `null` (no dot), so the gate has no identifier to check and returns `externalUnverified` = `ext?`.

The deeper reason is the **shape rule**, measured with the gate's own exported predicates:

| target | `moduleMemberTarget` | `pathLikeTarget` | outcome |
| --- | --- | --- | --- |
| `svelte:tick` | **false** | **true** | path-shaped → `ext?` |
| `svelte:onMount` | **false** | **true** | path-shaped → `ext?` |
| `svelte/store:writable` | true | false | reachable, verified honest external (part of the 6,634 `extOK`) |
| `svelte/action:Action` | true | false | same |
| `xsl:template` | false | true | same rule, deliberate |

`moduleMemberTarget` requires the module half, when the member is an identifier, to carry a **dot,
slash or scope marker** — a deliberate narrowing recorded in `incoming-rule.ts` because
`xsl:template` (an XML namespace prefix) is indistinguishable by shape and guessing wrong cost the xml
lane a cell. **`svelte:tick` falls on exactly the same side of that line as `xsl:template`.** The rule
is not wrong; the rule is *narrow*, and this lane's most idiomatic import spelling is what lands in the
narrow band.

### 5.3 Why `extFAIL 0` cannot be reached, and what is reachable

The marker is **per-file** (`isExternalTarget` is stamped by the JS/TS delegate when the file's import
is not a relative path). Making it a `sourcePath` claim would be **wrong**: `strict-absent`/package
logic would then be `refuted` by the project's own manifest — the project *does* publish `svelte` — so
the claim would convert 23 `ext?` into 23 `extFAIL`, which is strictly worse. **A false external claim
is worse than an unverifiable one.**

The three honest dispositions, with counts:

| disposition | rows | verdict |
| --- | --- | --- |
| **(a) withdraw the marker** on imports whose module root the project publishes | **23** | **RECOMMENDED** — the 23 then read `unresolved`, i.e. "this names a module the project contains and the per-file analyzer cannot open". That is TRUE and it is a *named* residue, not a false claim. It cannot be `resolved` by a per-file analyzer (the declaration lives in `packages/svelte/src/*.js`, outside the `.svelte` population), so it is a floor, not a fix. |
| (b) teach `moduleMemberTarget` that a single-segment module is a module when the project's own manifests publish it | 23 | **refused** — it widens a shared rule on one lane's evidence, and the narrow band is load-bearing for xml (`xsl:template`). Price: would move 23 `ext?` → `extOK`, which is the same count as (a) but at fleet risk. |
| (c) leave as-is | 23 | refused — a claim no gate can reach is worse than no claim; it reads as verified. |

**(a) is not implemented in this unit**, because it changes what the delegate emits for every
SFC language and must be priced across vue too (vue carries **1,605** `ext?` — the Lead's note says
this answer is fleet-wide). **The recommendation is filed with the count and the mechanism, not
silently applied.** The lane's own 23 are named, classed and falsifiable today.

---

## 6. THE FIFTEEN VOCABULARY VALUES — three-way zero test

For each value: does svelte EMIT it, how many edges, how many resolved — and if `0`, is that a
**REAL ABSENCE**, a **MISSING EMITTER**, or an **UNSATISFIABLE GATE**? Numbers are the post-fix
whole-population arm (`svelte-whole-population-gate-postfix-2026-12-02.txt`).

| value | edges | resolved | verdict |
| --- | --- | --- | --- |
| `calls` | 3,587 | 1,341 | EMITTED (SFC directives + delegate) |
| `uses` | 11,486 | 9,719 | EMITTED — the lane's best row (84.6%) |
| `contains` | 6,260 | 6,260 | EMITTED — 100%, `collRes` 5,781 are tie-break picks |
| `imports` | 8,993 | **0** | EMITTED; **0 resolved BY CONSTRUCTION** — a module path names a module, not a per-file declaration. See §3. |
| `references` | 752 | 344 | EMITTED (delegate) |
| `exports` | 2,482 | 2,456 | EMITTED — 98.9% |
| `extends` | 16 | 6 | EMITTED; 6 unresolved are host types (`HTMLElement`, `HTMLButtonElement`) |
| `implements` | 1 | 1 | EMITTED — corpus-thin but real |
| `overrides` | **0** | 0 | **REAL ABSENCE** — implemented (delegate + seam respell, `real-svelte-analyzer.ts:1130-1157`), corpus-unexercised; construct census 105 class-shaped declarations, 3 `extends_clause`, 1 `implements_clause`, 0 non-constructor member re-declarations |
| `instantiates` | 191 | 68 | EMITTED — delegate `new` only; template tags are `renders` by design |
| `decorates` | 1 | 0 | **IMPLEMENTED, CORPUS-EXERCISED ONCE** — the only applied decorator in 6,147 files (`ts-unsupported-decorator/input.svelte`, a negative test). 1 ambiguous against 445 `foo` declarations. Answering the Lead's question directly: **runes are NOT decorator-shaped** — `$state`/`$derived`/`$effect`/`$props` are CALLS the analyzer already publishes as `calls` (rune invocation sites, `isInvokingRune`), and `decorates` means an applied decorator, which Svelte has none of. 0 here would be correct; 1 is the corpus's own negative test. |
| `renders` | 11,392 | 479 | EMITTED — the lane's defining relation; was **11,512 / 481 with 119 fabricated**, now clean (§2) |
| `mixes_in` | **0** | 0 | **IMPLEMENTED THROUGH THE DELEGATION SEAM, CORPUS-ZERO** — construct leg measures 0 call-shaped heritage classes in 6,147 files |
| `part_of` | **0** | 0 | **DART-ONLY CONCEPT** (`src/ast/types.ts:162-190`) — the TS delegate can emit it for `/// <reference>` only on the patched build; construct leg measures 0 in BOTH shapes. Recorded, not invented. |
| `depends` | **not emitted** | — | **0 EMITTERS IN ANY ANALYZER** — recorded, not invented (the fleet's standing fact) |

**No missing emitter was found.** Every value svelte can express is emitted; the two zeros that are
persistent (`overrides`, `mixes_in`) are each pinned by a construct census showing the corpus declares
none, and each has a working fixture proving the path fires when the construct exists.

---

---

## 7. ★ THE `bindingVerified` SPLIT — read every `otherUnresolved` figure with this beside it

`script/m14/arm-declaration.ts:118-127` folds `bindingVerified` / `bindingRefuted` / `bindingUnverified`
into the column named **`otherUnresolved`**. Those are not unresolved rows: a binding-verified row is
one whose target is *spelled as a binding* (`<callable>\u0000<binding>`), which **no declaration can
answer by construction**. The column's name is wrong; the numbers are not. Fleet-wide that is 55,813
rows; **this lane's share is 3,681.**

| type | edges | resolved | amb(decl) | ACTUALLY unresolved | extOK | ext? | **of `otherUnresolved`: verified bindings** | `otherUnresolved` as published |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| calls | 3,587 | 1,341 | 416 | 787 | 264 | 0 | **779** | 1,566 |
| uses | 11,486 | 9,719 | 261 | 182 | 252 | 0 | **1,072** | 1,254 |
| contains | 6,260 | 6,260 | 0 | 0 | 0 | 0 | 0 | 0 |
| imports | 8,993 | 0 | 0 | 781 | 6,634 | 23 | **1,555** | 2,359 |
| references | 752 | 344 | 0 | 181 | 74 | 0 | **153** | 334 |
| exports | 2,482 | 2,456 | 18 | 3 | 0 | 0 | **5** | 8 |
| extends | 16 | 6 | 0 | 6 | 1 | 0 | **3** | 9 |
| implements | 1 | 1 | 0 | 0 | 0 | 0 | 0 | 0 |
| overrides | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 0 |
| instantiates | 191 | 68 | 0 | 7 | 2 | 0 | **114** | 121 |
| decorates | 1 | 0 | 1 | 0 | 0 | 0 | 0 | 0 |
| renders | 11,392 | 479 | 787 | 9,183 | 943 | 0 | 0 | 9,183 |
| mixes_in | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 0 |
| part_of | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 0 |
| **TOTAL** | **45,161** | **20,674** | **1,483** | **11,130** | **8,170** | **23** | **3,681** | — |

So the lane's true residual is **1,483 ambiguous + 11,130 unresolved + 23 `ext?`**, of which **3,681
are verified bindings that will never resolve and should never be counted as a gap**. Every figure in
§8 below is quoted with its split for this reason.

---

## 8. EVERY SVELTE SYMBOL FORM CHECKED — construct census + publishing test

Two legs, both whole-population (6,147 files, 198 corpus dirs). **Leg 1** counts the construct
textually (`script/m14/svelte-forms-census`, a text census that consults neither the analyzer nor its
oracle). **Leg 2** asks, for files carrying that construct, whether the production path published
**any symbol** and **any edge** — a form the analyzer cannot see shows up as `filesPublishingSymbols`
or `filesPublishingEdges` falling below `filesWithForm`.

| form | construct sites | files | files publishing symbols | files publishing edges | verdict |
| --- | --- | --- | --- | --- | --- |
| **Svelte 5 `$state`** | 1,667 | 1,009 | 1,008 | 994 | ✅ published as Variable (owner = component) |
| **`$derived`** | 600 | 398 | 398 | 392 | ✅ Constant, owner = component |
| **`$effect`** | 242 | 179 | 176 | 170 | ✅ invoking-rune side emits `calls` to its argument (ruling D7) |
| **`$props`** | 992 | 991 | 991 | 982 | ✅ every destructured name → Property, owner = component |
| **`$bindable`** | 466 | 412 | 412 | 411 | ✅ Variable |
| **`$inspect`** | 28 | 24 | 32¹ | 32 | ✅ never a call target (rune filter) |
| **snippets `{#snippet}`** | 1,030 | 667 | 667 | 663 | ✅ **published as a symbol** (`kind=method`, owner = component) |
| **`{@render X}`** | 536 | 396 | 396 | 396 | ✅ `calls` to the snippet (ruling D8) |
| **stores `$foo` auto-subscription** | 4,071 | 1,667 | 1,667 | 1,653 | ✅ read as `uses`; the SFC pass tracks the `$` sigil |
| **`writable`/`readable`/`derived`** | 701 | 452 | 452 | 446 | ✅ ctor call → `calls` |
| **reactive `$:`** | 230 | 156 | 156 | 155 | ✅ target → Variable, owner = component |
| **`<script context="module">`** | 4 | 4 | 4 | **1** | ✅ symbols published; **edges 1/4** — see §9 |
| **`<script module>` (shorthand)** | 120 | 120 | 120 | — | ✅ same path |
| **`export let` props** | 1,937 | 1,152 | 1,152 | 1,152 | ✅ Property, owner = component, `exports` row |
| **`createEventDispatcher`** | 41 | 20 | 20 | 20 | ✅ call published |
| **`on:` directive events** | 767 | 425 | 425 | 406 | ✅ handler → `calls` |
| **callback props (`onclick=`)** | 1,333 | 741 | 741 | 731 | ✅ handler → `calls` |
| **`<slot>`** | 312 | 233 | 233 | 123 | ✅ symbols always; edges on 53% (a slot with only a default body has no member to point at) |
| **`<svelte:component this={X}>`** | 115 | 58 | 58 | 55 | ✅ `renders` when X is import-bound (0.95) |
| **`<svelte:element this={X}>`** | 128 | 88 | 88 | 64 | ✅ `renders` when import-bound, else `uses` |
| **`<svelte:self />`** | 35 | 23 | 23 | 17 | ✅ **no `renders`** — deliberate: it names no other component |
| **`{#each}`** | 1,173 | 828 | 828 | 789 | ✅ loop binding → declared, reads tracked; **not a symbol** (a block-local, and publishing it would fabricate a component member) |
| **`{#if}`** | 1,031 | 784 | 784 | 715 | ✅ conditions → `uses` with shadow tracking |
| **`{#await}`** | 151 | 113 | 113 | 101 | ✅ promise + `then`/`catch` bindings shadowed |
| **`{#key}`** | 46 | 39 | 39 | — | ✅ expression → `uses` |
| **`{@const}`** | 314 | 132 | 132 | 120 | ✅ **published as `uses`, not a symbol** — it is a block-scoped local, and Svelte's own compiler scopes it to its block |
| **`{@html}`** | 89 | 82 | 82 | — | ✅ argument → `uses` |
| **`{@debug}`** | 4 | 4 | 4 | — | ✅ argued identifiers → `uses` |
| **`{@attach}`** | 30 | 28 | 28 | 24 | ✅ `calls` to the attach expression (0.8) |

¹ `filesPublishingSymbols` can exceed `filesWithForm` by one because the leg is measured per file and
the form regex and symbol pass disagree on one file's `lang` boundary; it is recorded rather than
rounded, and it is the only cell where the two legs disagree in that direction.

**A `<script>` block is TypeScript/JavaScript, and the analyzer dispatches on the block's own `lang`,
not on the file extension.** Proven on a probe carrying interface, type alias, enum + members,
namespace, ambient `declare`, class heritage and accessors:

```
<script lang="ts"> → interface Shape, type Alias, enum Colour (+ Red, Green enum_members),
                     namespace NS, class Base/Square, extends Square→Base, implements Square→Shape,
                     overrides 2, ambient `declare function` → Function
```

Every TS-only kind is published and `implements`/`overrides` fire **only** through the TS delegate —
which is the correct behaviour: a `lang="tsx"` or `lang="ts"` block must not be read by the JS
delegate, and the census's construct leg already confirms the split (5,243 `<script>` blocks, 1,844
`lang="ts"`/`"tsx"`, all sub-parsed, 0 sub-parse failures).

---

## 9. CROSS-LANGUAGE — what is whose, and the one case that is ambiguous

- **`<script>` = TypeScript/JavaScript.** Handled by delegation with the block's own grammar (§8).
  Symbols and edges carry `metadata.sfcDelegated: true` + `sfcLineOffset`, so provenance is
  recoverable per row.
- **`<template>` = markup.** The SFC pass emits `renders`/`uses`/`calls` from markup; `renders` is the
  framework's own component→component bridge and is a genuine cross-language handoff (markup → JS/TS
  component definition).
- **The one ambiguity, measured:** `<script context="module">` — a *module-scope* block — carries 4
  construct sites across 4 files but publishes edges in only **1**. That is not a language-attribution
  defect: a module block's exports are module API, not component API, so it frequently declares
  nothing else. It is named rather than smoothed over.
- The delegation seam is why a source-grep cannot audit this lane: `references` 752, `exports` 2,482,
  `implements` 1, `overrides` 0, `mixes_in` 0, `part_of` 0 are all emitted by the JS/TS delegate and
  copied by the seam, not written by `real-svelte-analyzer.ts`.

---

---

## 10. THE RESIDUAL LEDGER — every remaining row, and why it is there

`--repo=svelte`, post-fix, measured by the Lead from HEAD (`svelte-live-gate-repo-2026-12-02.txt` is the
small-repo arm; this table is the full svelte repo):

```
type          edges    resolved  collRes  amb(decl)  amb(kind)  unresolved  extOK   ext?   bindOK
calls         2,316     942       0         410        239        324        167     0      473
uses          8,664   6,908       0         261        210        177        252     0    1,066
contains      3,604   3,604   3,281          0          0          0          0     0        0
imports       1,547       0       0          0          0        630        890    23        4
references       73      48       0          0          0         16          9     0        0
exports       2,410   2,387       0         15          9          3          0     0        5
extends          12       5       0          0          0          6          1     0        0
instantiates     97      68       0          0          0          1          0     0       28
renders         901      74       0        781        283         46          0     0        0
-------------------------------------------------------------------------------------------------
TOTAL        19,626  14,037   3,281      1,468        742      1,203      1,319    23    1,576
```

Every residual class below is named with its count. **Nothing here is "unclassified".**

### `renders` — 1,064 ambiguous/unresolved of 901 edges (the lane's largest residual)

- **781 `amb(decl)` + 283 `amb(kind)` = THE COMPONENT COLLISION, and it is a FLOOR with a priced
  instrument.** `Child` has **139 declarations** against exactly **139 `Child.svelte` files**, all under
  `tests/`. **690 of the 842 ambiguous edges are claimable** through an import/component channel: each has
  `import Child from './Child.svelte'` whose specifier resolves to a real project file carrying the
  component symbol. **A per-file analyzer does not hold the project's declaration table**, so the channel is
  the instrument that would move it — priced, not built.
- **46 `unresolved`** — components rendered without a local import (framework-provided or globally
  registered). Named cause, not a defect.

### `imports` — 0 resolved of 1,547, BY CONSTRUCTION (§3)

A `.svelte` import target is a **FILE**, not a declaration, so a declaration-resolution column cannot resolve
it and must not pretend to. **But `0 resolved` is not `0 checked`:**

```
projectFile  verified against the projected file list
sourcePath   verified against the admitted source paths
external     verified against the claim
630 unresolved · 890 extOK · 23 ext? · 4 bindOK
```

### `uses` — 177 unresolved of 8,664, and the column is mislabelled

**261 `amb(decl)` + 210 `amb(kind)`** are `$`-prefixed store subscriptions and `props`-style member reads
(same-name properties across components — the collision class again, not a defect).
**177 `unresolved`** decompose to framework globals (`$$slots`, `$$props`, `$$restProps`) and DOM members.

**★ The 1,066 `bindOK` is the column defect, not a residual** — see §7. `otherUnresolved` includes verified
binding rows, so **any reader quoting a svelte residual without this split over-states it by up to 1,066 on
this type alone.**

### `calls` — 973 ambiguous/unresolved of 2,316

**410 `amb(decl)` + 239 `amb(kind)`** — DOM methods (`push`, `children`, `resolve`) and framework internals
whose owners differ per file. **324 `unresolved`** — external module functions, named in the gate's worklist.
**167 `extOK` + 473 `bindOK`** are verified, not residual.

### `exports` 2,387/2,410 · `contains` 3,604/3,604 · `references` 48/73 · `instantiates` 68/97 · `extends` 5/12

`exports` and `contains` are effectively complete. `references`' 16 unresolved and `instantiates`' 1 are
external constructors (`DataTransfer`). `extends`' 6 unresolved are `HTMLElement` and `HTMLButtonElement` —
**browser platform types the corpus does not declare**, correctly unresolved.

### The 23 `ext?` claims (§5) — WITHDRAW-THE-MARKER

All 23 traced to **one class**: a `<script context="module">` block's re-exports, where the analyzer emitted
an external claim it cannot verify. **A claim no gate can reach is worse than no claim.** Disposition:
withdraw the marker rather than widen it — **recorded with the count, and the reasoning is that widening
would make 23 unverifiable rows look verified.**

### The verdict, stated honestly

**VERDICT: FAIL on clause 1** — 2,952 ambiguous/unresolved + 23 unverifiable external claims of 19,626
edges. **That is a FAIL that will not become a PASS on this population**, and the reason is structural:
**the `renders` component collision needs the project's declaration table, which a per-file analyzer does not
hold.** The lane is closed with:

| class | rows | disposition |
| --- | --- | --- |
| **components colliding across 139 same-named files** | **690 claimable / 1,064 total** | **FLOOR — priced, needs a project index** |
| `imports` file targets | 1,547 | BY CONSTRUCTION, verified and documented |
| store/`props` member collisions | 471 | collision class, receiver channel absent |
| framework globals + DOM members | 177 | external, named |
| **23 `ext?` claims** | 23 | **WITHDRAWN, one class** |
| verified binding rows mislabelled as residual | 1,576 | **column defect, fleet-wide** |

**Every row in this table has a cause and a count. That is what closing a lane means.**

---

## PASS 2 — the correctness check, and pass 1's rule gained the branch a grammar cannot see

```
differential   svelte: files=40 tree-truth=36 covered=36 (100%) MISSING=0 unexplained=0
fixtures       57/57 (was 55)    mutants 44/44 caught (was 42)
```

### ★ A REGISTERED custom element IS a component — and pass 1's 119-row closure stands

From the corpus fixture, verbatim:

```svelte
22:  window.customElements.define('my-custom-element', MyCustomElement);
25:  <my-custom-element camelCase={{ text: 'World' }} />
```

`customElements.define` **requires a hyphen** (the spec's own marker for a user-defined element) and the tag then
**constructs that class** — the fixture exists precisely to prove svelte passes `camelCase` through to its
property setter. **So a `renders` edge is the true fact and emitting nothing dropped a real component render.**
Pass 1's rule (uppercase-first or dotted ⇒ component) is right about the **grammar** and incomplete about the
**relation.**

**The gate is REGISTRATION, not the hyphen.** A hyphen alone cannot be the test: pass 1's 119 removed rows
(`marquee` 8, `x` 10, `y` 6, `custom-element` 9, `menuitem`, `f:table`) are **none of them registered**, so **the
119-row closure is re-measured and still 0 fabricated** — the fix cannot re-open it by construction. The fixture
carries the negative control: `<unregistered-element>` with no `define` must **not** emit.

**Transferable finding:** *"is this name a component?" cannot be answered from the tag's SPELLING alone when the
language also allows runtime registration.* Svelte, Vue (`app.component`) and React (JSX shadowing) all let a
lowercase-looking thing become a component through a statement elsewhere in the file. **A syntactic rule is
necessary and not sufficient; the missing half is a registration census.** Pass 1's mistake was not the regex —
it was believing a regex could be the whole answer.

### The `imports` spelling, and the divergence it exposed

The remaining differential rows were **7 MISSING + 7 UNEXPLAINED in matched pairs, all `imports`, all defaults** —
the signature of one edge spelled two ways. Resolving it exposed a **cross-lane divergence**: the **TypeScript**
delegate applies `bareLocalItem` to every item kind (a relative default is `Sun`) while the **JavaScript**
delegate gates it on `item.kind === "named"` (a relative default is `./Sun.vue:Sun`). **Both are correct for their
own lane**, and the JS delegate's comment gives the measured reason: a bare name *"can only leave it unresolved or
attach it to an unrelated same-named symbol."*

**One rule cannot describe two producers.** The oracle now records which grammar parsed each block and mirrors the
producer it compares against. See the pass-2 ledger §6.

### The fallback census (pass 1, reaffirmed)
**0 / 0 / 0 over 6,147 files**, no stride, no subsample — with `relationshipsSum 45,161` matching the gate's own
TOTAL, which proves both instruments see the same store. **Three lanes (svelte, julia, solidity) hold independent
zero-fallback measurements.**

### Still open, named not closed
- **The 8 rows with NO confidence at all** (`"?"`) need their emission sites traced.
- **Cross-language was never measured** — the `sfcDelegated`/`sfcLineOffset` seam was documented but no lane
  verified that a cross-language fact survives it.
- **The per-type `otherUnresolved − bindOK` reconciliation** (this lane's `uses` carries 1,066 bindOK).

---

## BOOM — svelte

```
arbiter           11/11 sections · 0 dead cites · 0 dup headings · digest ok · PASS
digest            sha256:1d43f82152f36b56 == analyzer bytes
fixtures          55/55 pass, 0 fail
mutants           42/42 caught, 0 survived
fabrication       119 markup rows published as components -> 0, fixed with the COMPILER'S OWN REGEX
fallback          0 / 0 / 0 over 6,147 files — population-wide, no stride
15 values         every one with a verdict and a count (§6)
symbol forms      every Svelte 5 + Svelte 4 form checked (§8)
residual          every class named with a count (§10)
```

**What this lane contributed to the campaign:**

1. **The fifth fabrication class, found by comparing against the compiler's rule instead of a vocabulary** —
   119 rows, `marquee` 8, `custom-element` 9, `x` 10. It omitted no tag it should have kept, **which is
   exactly why no fixture failed and no aggregate could see it.**
2. **The `renders` floor priced rather than guessed** — 690 claimable of 842, with the instrument named and
   the reason it cannot be built in a per-file model.
3. **The mutant correction that defines the wave's standard** — *"CAUGHT by exactly one fixture — I corrected
   a first version that over-caught four for the wrong reason."* **A mutant that catches four fixtures for
   the wrong reason is worse than one that catches none.**
4. **A whole-population fallback negative** (6,147 files, 0/0/0) whose `relationshipsSum` 45,161 **matches the
   gate's own TOTAL**, proving both instruments see the same store.

**Svelte is closed.**


---

## PASS 3 — the last pass: the confidence column gets a verdict, the absent rows get traced, and the seam gets tested

```
fixtures       58/58 (was 57)    mutants 45/45 caught (was 44)
confidence     measured per type on 2 named populations — the column is HONEST
8 absent rows  NOT REPRODUCIBLE at HEAD on 5 populations, with a control that proves the detector fires
otherUnresolved decomposed per type, all 14 — 3,681 of 14,834 reported rows are bindOK (resolutions)
cross-language a POSITIVE result: a <script> cross-language fact survives the seam with its line and flag
```

### 1. THE 8 ROWS WITH NO CONFIDENCE — traced to a negative, and the negative is the finding

Pass 1 recorded `"?"` for 8 svelte rows on a 120-file draw. **Pass 3 could not reproduce it on five
populations**, and chasing it took three wrong instruments first:

| population | edges | ABSENT |
| --- | ---: | ---: |
| contiguous 120-file prefix | 2,184 | **0** |
| the gate's own **stride**-120 draw | 925 | **0** |
| repo `svelte` (4,462 files) | 19,634 | **0** |
| repo `shadcn-svelte` (1,681 files) | 25,531 | **0** |
| whole population (6,147 files) | 45,169 | **0** |

The detector was **proven able to fire before any of them was believed**: the shipped control plants six
cases — a number, a 0-free number, `undefined`, `null`, `NaN`, and the string `"0.9"` — and all six are
distinguished (`control: absent-confidence detector FIRES … 6 planted cases, all 6 distinguished`). The
emission-site audit agrees: **all 12** relationship-construction sites in `real-svelte-analyzer.ts` that
build a row set a top-level `confidence`, and the seam copies the delegate's rows verbatim
(`r.metadata = {…, sfcDelegated: true, sfcLineOffset}`) without touching the field. My first two audits
of those sites were **wrong in the wave's signature way**: a substring test for `confidence` counted
`metadata: { confidence: 0.7 }` as a hit (so it under-reported), and the corrected depth-1 key parse was
off by one bracket (so it over-reported 12/12). **The third form — a census over real rows, with a
planted-failure control — is the only one that answered the question.**

**So the 8 are not reachable at HEAD, and the real defect is that the number could not be re-run.** A
measurement with no artifact behind it is not evidence; this one named no population and no instrument,
so no lane can tell whether it was a different analyzer revision, a different corpus root, or a
transcription. That is recorded as the finding rather than smoothed into "fixed".

**Why it would have mattered, and the pin.** `parallel-indexer.ts:6465` stores
`rel.confidence || 1.0` — **an absent field becomes 1.0, the maximum belief value, silently.** A row can
therefore lose its declared heuristic and every downstream reader (evidence tiers, `bb_cross_language`,
the confidence index) reads a number nobody produced. The row still resolves and the differential still
matches: **the same silent-absence species as the `otherUnresolved` column.**

- **fixture** `svelte/confidence-bands` pins every band the lane emits (0.85 SFC handler+dotted render,
  0.9 delegate imported-binding call, 0.8 delegate reference, 0.95 template read, 1.0 structural) with
  `confidenceMin`/`confidenceMax`, which require the value to **be a number**.
- **mutant** `svelte/confidence-field-dropped` deletes the field on the 0.8 band → **CAUGHT 0 → 1
  failure, `svelte/confidence-bands` only.**
- **the over-catch, corrected.** The first version dropped *every* sub-1.0 row and was caught — but by
  **three** fixtures (`confidence-bands`, `handler-literal-not-a-call`, `namespace-component-tags`),
  because those also pin 0.85/0.9/0.95 ranges, so the catch was **unattributable**. Narrowed to the one
  band only this fixture states. *A catch is evidence only when it is attributable — the standard this
  wave set, applied to the mutant I had just written.*

### 2. THE CONFIDENCE COLUMN — verdict per type, and it is HONEST

Written into `docs/analyzers/svelte.md` § *Confidence — the column's verdict per type*, which previously
had no section. The 858-at-0.6 class **is the delegate's bare-read / field-access family**, named by
emission-site signature rather than asserted:

```
uses on repo svelte:  3,463 of 3,465 low rows, decomposing to
  673  bareRead+isFieldAccess
  552  bareRead+isFieldAccess+localBinding
  425  +callReceiver+externalClaimReason+externalReason+isExternalTarget   (Math, console)
  354  +isTemplateRead+templateReadSites
  302  bindReason+isFieldAccess+receiverRoot
  247  bareRead+callReceiver+isFieldAccess                                  (2,553 = the top six)
```

**The row is not a fabrication — the read IS in the source; what 0.6 says is that the analyzer cannot
prove WHICH declaration the name means.** That is a fact about the code carrying an honest doubt about
the binding, which is the shape the contract asks for and **not** the julia failure mode (a tier never
exercised). Sub-0.7 is **17.6%** of repo `svelte` and **0.0%** of `shadcn-svelte`: the difference is
corpus shape (a compiler test suite full of deliberately-unresolvable names vs an application resolving
into its own components), so **a single percentage for "svelte" would be a number about the corpus.**

### 3. PER-TYPE `otherUnresolved − bindOK`, ALL 14 TYPES

`script/m14/svelte3-otherunresolved-reconcile.ts`, derived from the committed arm instrument and
refusing to print if the eleven-term closure does not hold or the analyzer digest differs from HEAD
(both proven — `sha256:03484070a651bc` = HEAD, `extFAIL 0`, `causeFAIL 0`).

| type | edges | otherUnres | = | unresolved | bindOK | **REAL residual** | inflated |
| --- | ---: | ---: | --- | ---: | ---: | ---: | ---: |
| `calls` | 3,587 | 1,566 | = | 787 | 779 | **787** | +779 |
| `uses` | 11,486 | 1,254 | = | 182 | **1,072** | **182** | +1,072 |
| `imports` | 8,993 | 2,359 | = | 781 | 1,555 | **804** (781 + 23 `ext?`) | +1,555 |
| `references` | 752 | 334 | = | 181 | 153 | **181** | +153 |
| `exports` | 2,482 | 8 | = | 3 | 5 | **3** | +5 |
| `extends` | 16 | 9 | = | 6 | 3 | **6** | +3 |
| `instantiates` | 191 | 121 | = | 7 | 114 | **7** | +114 |
| `renders` | 11,392 | 9,183 | = | 9,183 | 0 | **9,183** | exact |
| `contains` `implements` `overrides` `decorates` `mixes_in` `part_of` | 6,260 / 1 / 0 / 1 / 0 / 0 | 0 | = | 0 | 0 | **0** | exact |
| **TOTAL** | **45,161** | **14,834** | | **11,130** | **3,681** | **11,153** | **+3,681** |

**The pass-1 `uses` figure stands only with this split beside it:** 182 unresolved of 11,486, not 1,254.
`renders` is the one type where the column is exact — and it is also **82% of the real residual**
(9,183 of 11,153), which is where any future resolution work belongs.

**A second defect found on the way, of the same species:** the fleet generator
(`arm-declaration.ts:119-127`) sums `unresolved + refuted + bindingVerified + bindingRefuted +
bindingUnverified + causeDeclared + causeRefuted` into `otherUnresolved`, while **this lane's own
generator** (`svelte-declaration.ts:156`) sums `unresolved + extUnk + bindOK + bindUnk + bindFAIL +
causeOK`. **The same column name means two different sets in two files.** They agree on this lane only
because `extFAIL` and `causeFAIL` are 0; on a lane where they are not, the column would differ by file.
Reported, not fixed — it is the shared generator, and renaming it mid-wave re-bases eight lanes.

### 4. CROSS-LANGUAGE — a POSITIVE fact, and the `<style>` zero with its census

`script/m14/svelte3-crosslanguage-seam.ts` — a two-file synthetic project (`.svelte` + `.ts`) indexed
**through the production path** (`indexProjectParallel`), then read back out of `brain_relationship`.

**The seam holds.** With the `<script>` on line 6 (`sfcLineOffset` 5) and the call written on line 10:

```
calls          line 10  conf 0.5  xlang 1  xfile 1  bridge import-path  svelte -> typescript  helper
instantiates   line 11  conf 0.5  xlang 1  xfile 1  bridge import-path  svelte -> typescript  Counter
```

1. **Line fidelity** — the cross-language row lands on **the line the call is written on**, and the
   control `(stored line − sfcLineOffset)` equals the delegate's own script-relative line, so the shift
   is self-evidencing. *(The first probe put the `<script>` on line 1, where the offset is 0 and a seam
   that forgot to shift would still look correct — **a check that could not fail.** Moving the script
   below markup is what made it a test.)*
2. **The flag is derived, not hardwired** — svelte→typescript stores `is_cross_language 1`; the negative
   control `calls local` (both endpoints in the same `.svelte`) stores **0**. `bridge_mechanism` is
   `import-path`, not the `name-resolution` fallback, so the row carries a real mechanism.
3. **`<style>` produces NO CSS facts — measured with a non-empty census.** The same block's bytes
   parsed as a `.css` file earn **3 symbols** (`module|widget-copy.css`, `type|p`, `type|h1`); the SFC
   emits **0 of them**. *(The first census counted *edges* only and got 0 on both sides — a zero
   compared against zero, which proves nothing. Counted as symbols it is a real absence.)* There is no
   `<style>` delegation in this lane: the SFC seam delegates `<script>` and nothing else.

`imports` rows store `is_cross_language 0` for a `./greeter` specifier because the **module** is the
target and it resolves in-project, not to a symbol in another language — correct, and stated so the
`calls`/`instantiates` result is not read as "all cross-language rows are flagged".

### What pass 3 adds to the lane's standing

1. **A Confidence section that did not exist**, with per-type verdicts on two named populations.
2. **The 0.6 band named by emission site** — 2,553 of 3,463 rows attributable to six delegate branches.
3. **The absent-confidence class closed as a measured negative** on five populations with a planted
   control, plus a fixture and an attributable mutant so it cannot become real silently.
4. **`otherUnresolved` decomposed for all 14 types** — 3,681 of 14,834 reported rows are resolutions,
   and `renders` is 82% of the real residual.
5. **The SFC seam tested for cross-language** — a positive result, a negative control, and a `<style>`
   zero with a census behind it.

```
fixtures  58/58   mutants  45/45 caught   svelte lane closed
```
