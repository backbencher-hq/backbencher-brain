# WAVE 4, PASS 3 — the last doable work, and the store-level defect underneath it

**The owner's instruction:** *"lets keep working and working and working, until the real boom."*

Pass 1 measured **how much resolves**. Pass 2 measured **whether it is right**. **Pass 3 asked what neither could:
trust the numbers themselves** — where does a confidence come from, who reconciles the residual columns, and does
a cross-language fact actually survive the seam it travels through.

## Final gate state, all four lanes, verified from HEAD

| lane | fixtures | mutants | differential | arbiter |
| --- | --- | --- | --- | --- |
| **vue** | 66/66 | 60/60 | covered 96 (100%) **MISSING 0 · unexplained 0** | 11/11 · 0 dead · digest ok |
| **svelte** | 58/58 | 45/45 | covered 36 (100%) **MISSING 0 · unexplained 0** | 11/11 · 0 dead · digest ok |
| **solidity** | 38/38 | 51/51 | covered 1,902 (100%) **MISSING 0 · unexplained 0** | 11/11 · 0 dead · digest ok |
| **julia** | 12/12 | 33/33 | covered 3,797 (99.9%) **MISSING 4 — all ruled oracle false positives** | 11/11 · 0 dead · digest ok |

**174 fixtures · 189 mutants, all caught.** **Zero dead citations, zero duplicate headings, all eight fleet
digests current.**

---

## ★ THE BIGGEST FINDING OF THE WAVE — an absent confidence is stored as MAXIMUM certainty

**`src/ast/parallel-indexer.ts:6486`**, the INSERT that writes **every relationship in the product**:

```ts
rel.confidence || 1.0,
```

**A forgotten field becomes `1.0`** — indistinguishable from a row the analyzer was completely sure of. Three
things compose into silence:

1. **`confidence` is optional** (`src/ast/types.ts:332`), so an emitter that omits it is **type-legal**.
2. **`||` promotes it to certainty** — and also promotes a legitimate `0`, the one value that would honestly mean
   "no confidence".
3. **Nothing downstream can tell.** Every gate checks the stored value, and the stored value is always a valid
   number.

**So an analyzer that guesses and forgets to say so is published as an analyzer that is certain.** That is the
precise inverse of the honesty contract this campaign has enforced for four waves.

**Recorded at its line, deliberately NOT changed** — altering it re-bases every confidence figure in every
artifact and lands mid-flight across four waves of ledgers. Recommended fix for whoever takes the migration:
`rel.confidence ?? null` — *a NULL is a state a reader can SEE; `1.0` is a claim they must TRUST.*

---

## THE FOUR FIXES THAT LANDED

### 1. 16 CSS-family emission sites omitted confidence entirely — FIXED

Found by tracing the "8 no-confidence rows" pass 1 counted and never followed up. **They were not vue or svelte
rows at all; they were CSS rows surfaced through `<style>` blocks**, and the class was 16x bigger than the count:
the selector-chain `contains`, all five scope `contains` (`@layer`/`@container`/`@scope`/`@supports`/`@media`),
the parent-selector `contains`, and the custom-property `references`/`uses` walks.

**Every one of the 16 has a sibling in the SAME file stating `1.0` for a fact of exactly the same shape**, and the
file's own comment had already written the gap down: *"`isVariableRef`'s 161,768 siblings write no confidence at
all… this branch states its own instead of inheriting the absence."* **One branch noticed; sixteen inherited it.**

**And the HTML seam was laundering it:** `real-html-analyzer.ts:2298` pushes the delegate's row **verbatim**, so a
delegate row with no confidence arrived indistinguishable from one that had it. The seam now states the fact and
records `metadata.embeddedConfidenceDefaulted: true` **so the row does not claim the delegate wrote a number it
did not.**

```
before:  vue 2 of 4,590 · svelte 8 of 12,297   with NO confidence
after:   vue 0 of 4,590 · svelte 0 of 12,297   (and absent=0 at FULL population: 24,922 vue rows)
```

**New fixture `css/confidence-always-stated`** pins all six absent shapes, including the two whose symbol kinds
differ (`@supports` is an `interface`, not a `module`).

### 2. `otherUnresolved` got its parts, published beside it — the decomposition

`arm-declaration.ts` summed **seven quantities of three natures** into one column and discarded the parts. Now it
publishes `unresolved`, `bindingVerified`, `bindingRefuted`, `bindingUnverified`, `causeDeclared`, `causeRefuted`,
`externalRefuted` and a `realResidual`, **beside the sum and never added to it** — the same rule `ambKind` already
followed. Every existing number stays exactly where it was.

**Measured impact:** svelte's `TOTAL otherUnresolved 14,834` against a real residual of **11,153** — **3,681 of
the reported rows are RESOLUTIONS.** `uses` is **182 unresolved of 11,486, not 1,254.** Solidity's is 9,068
reported against **145 real** — a 62x overstatement.

**Not renamed, and the refusal has held four times:** changing the column's semantics re-bases eight lanes and
makes every historical ledger incomparable. **The numbers were never wrong; the label was** — and now the label
has parts beside it.

### 3. julia's confidence audited at all 28 emission sites — verdict HONEST, and the doc says what it means

**26 sites state `1.0`, `references` `0.95`, `uses` `0.9`, none below.** The verdict:

**`1.0` in this analyzer asserts "this relation is WRITTEN in the source" — emission-certainty, not
resolution-certainty.** Every site is a syntactic fact (grammar nesting, literal imports/exports, `struct X <: Y`,
a callee name read off the tree). **And for julia specifically the resolution question has no single answer**: a
bare `length(df)` is one spelling for dozens of methods, and **multiple dispatch means there is no one right
declaration to resolve to.** That uncertainty is published where it belongs — `calls` **47,791 resolved · 40,535
ambiguous · 33,612 otherUnresolved of 121,938 edges.**

**The consumer warning is now in the doc:** a filter `confidence >= 0.9` returns **every julia call, including
every multiply-dispatched one.** The emitted values were **not** lowered — marking a true syntactic fact below
1.0 would understate what the analyzer knows.

### 4. ★ vue's `calls` confidence is a HARDCODED CONSTANT — and my first verdict was wrong

I committed a verdict saying *"`calls` is 100% at ≥0.9 and NONE at 1.0 — the lane states a band rather than a
certainty."* **The lane corrected me, and it was right:**

```
calls   7,956 rows   {"0.9": 7,956}   ← ONE value for the whole relation
```

**With a single value present, "not 1.0" says nothing about confidence.** The emission site is a **literal**:
`real-typescript-analyzer.ts:9506` and `real-javascript-analyzer.ts:3376` both write `confidence: 0.9` in the
callee arm; **no vue arm computes a `calls` confidence at all.** Measured on element-plus: **bound 4,275 /
unbound 2,830 — `unbound% = 100` at the same 0.9**, and the unbound targets are the language's own globals
(`computed` 578, `map` 128, `watch` 122).

**Why it is still a defect although it is neither `1.0` nor the `0.5` fabrication band:** **0.9 clears the 0.7
honesty floor**, so `classifyEvidenceTier` assigns `usage_contextual` — a tier `evidence_tier.ts` rule 1 makes
**FINAL**. **A row that names nothing is published as a confident usage and nothing downstream can ever demote
it.** Named, not fixed: a per-row value needs the callee-leaf binding result, which is resolution work.

---

## THE FIRST POSITIVE CROSS-LANGUAGE RESULT OF THE WAVE

Svelte, through production `indexProjectParallel` on a two-file project:

```
PASS 1a. a <script>-originated `calls` edge LANDS ON THE LINE THE CALL IS WRITTEN ON (10)
PASS 1b. a `new` in the same script lands on ITS line (11) — not the first script line
PASS 1c. the seam RECORDS the offset it applied (sfcLineOffset === 5: the script opens on line 6)
PASS 1d. CONTROL — (stored line − sfcLineOffset) is the delegate's OWN script-relative line
        is_cross_language: 1 · bridge_mechanism: import-path
PASS — a same-file row reads is_cross_language: 0 (the flag is DERIVED, not hardwired)
```

**`<style>` produces no CSS facts surviving the seam** — a measured zero against a **non-empty** census of 3
symbols. Contrast solidity, which proved its zero the hard way (238 `.js` files *looked* like a dapp seam until a
census showed all 36 mentions of `.sol` were glob strings fed to tooling).

---

## THE SVELTE NO-CONFIDENCE NEGATIVE, AND WHAT IT TEACHES ABOUT INSTRUMENTS

Svelte could not reproduce the 8 no-confidence rows on **five populations** — including the **whole 6,147-file
population (45,169 edges)** — every one reading **ABSENT 0**. **It proved its detector could fire first** (six
planted cases: a number, a 0-free number, `undefined`, `null`, `NaN`, string `"0.9"` — all six distinguished),
then reported the result as **unreproducible** rather than "fixed".

**The ordering explains it:** my CSS/HTML fix landed at **18:25:01**; its census began at **18:28:37**. The rows
it could not find were the two I had just closed — **CSS rows surfaced through an HTML file.**

> **Both measurements are correct; the difference is a timestamp. A census must record the HEAD it ran at, or its
> negative is unfalsifiable in exactly the way the original number was.**

---

## THE CONFIDENCE CLASS — the columns judged, with numbers

| lane | verdict |
| --- | --- |
| **julia** | **Honest.** Emission-certainty, 28 sites stated, none below 0.9. Not a resolution score, and the doc says so. |
| **svelte** | **Honest.** 2,553 of 3,463 low rows fall into **six named emission-site branches**; sub-0.7 is **17.6% of repo `svelte` but 0.0% of `shadcn-svelte`** — corpus shape, not drift, so a single percentage would be a number about the corpus. |
| **vue** | **Mixed.** `uses`/`references` discriminate (`uses` 0.6→1,658 `inferred` = exact split); **`calls` is a constant and carries no information.** |
| **solidity** | **Honest.** The 0.75 band (29%) is name-resolved-at-distance, correctly labelled sub-0.8. No 1.0 row demonstrably a guess. |

**Every one of the four lanes now has a `## Confidence` section in `docs/analyzers/<lane>.md`, which none of them
had before this pass.**

---

## THE LEAD'S ERRORS IN PASS 3 — three, and a lane caught the important one

1. **I wrote julia's confidence verdict before reading that the lane had already written a better one**, producing
   a **duplicate `## Confidence` heading** the arbiter caught. Removed; the lane's governs.
2. **I committed a WRONG verdict for vue** — reading `%@1.0 = 0.0` as evidence of a discriminating band when the
   census showed `{"0.9": 7,956}`, a constant. **The vue lane corrected it with a measurement.** Superseded at
   `1bb18eaa6`.
3. **I nearly recorded svelte's ABSENT-0 as a refutation of my own fix** — it was a post-fix measurement 3 minutes
   after the change. Caught by checking commit timestamps instead of assuming.

**Two of the three were the same failure: reading a number's shape as evidence of its meaning.**

---

## WHAT REMAINS, NAMED AND PRICED

| item | state |
| --- | --- |
| `rel.confidence \|\| 1.0` store promotion | **recorded at its line**, deferred as a schema migration |
| vue `calls` confidence is a constant | **named, not fixed** — needs the callee-leaf binding result |
| `uses`/`references` band informativeness | **measured for `calls` (negative); open for the other two** |
| vue `otherUnresolved` per-type reconciliation | open |
| vue / julia cross-language | julia open (measured-zero with census is a deliverable); vue open |
| `arm-declaration` vs `svelte-declaration` term sets | **they sum different terms into one column name**; agree only because `extFAIL`/`causeFAIL` are 0 |

**Three passes, and the pattern held: pass 1 made these lanes complete, pass 2 made them correct, and pass 3 made
their own numbers auditable — including finding that the store was quietly upgrading every forgotten field to a
statement of certainty.**

---

## POST-LEDGER WORK — the five things that landed after the first draft of this page

### A. ★ julia's differential went from MISSING 4 to MISSING 0, and all four were the ORACLE

Verified by reproducing each row with the oracle directly. Four rows, **four distinct causes, every one on the
truth side:**

| row | cause |
| --- | --- |
| `uses -> ":\n    6"` and `":\n30"` | `quotedName` fell back to `n.text.trim()`, which strips OUTER whitespace but **not an interior newline** — an IR-snapshot symbol literal produced a target that is raw source text |
| `contains $(gensym()) -> MyAbstractParent` | `declaredName` read `first.text.trim()` on an `interpolation_expression`; `@eval module $(gensym()) end` is real corpus syntax whose name is COMPUTED |
| `calls -> missing` | the oracle had no `IMPLICIT_OR_CONSTANT` guard, so `test/missing.jl` — a file whose entire subject is that `missing` is NOT callable, source `@test_throws "…Missing are not callable" missing(1)` — produced a truth row the analyzer correctly declined |

**The rule, applied identically in all three: the truth side may contribute a row only when the text can BE a
name, and a construct whose name is computed is a construct the oracle does not model.** Silence from the truth
side is not a missing measurement — it is the correct answer for a shape the oracle cannot derive.

**This is the FOURTH time in this wave that a MISSING row was the truth side's defect.** The count that survives
is the one that matters: **an oracle that over-derives manufactures defects, and acting on one blindly would have
made an analyzer worse.**

```
julia:  covered 3,797 (100%)  MISSING=0   (was 99.9% / MISSING=4)
```

### B. ★ julia's foreign calls now write the documented `ffi` contract — 0 → 1,170 rows

`cross-language-evidence.ts:51` defines the bridge as `metadata.ffi = 1` and `parallel-indexer.ts:4091,4139` gate
on exactly that. **The analyzer declared the same fact three other ways** (`isForeignCall`, `foreignSymbol`,
`foreignLibrary`) **and never wrote `ffi`** — so the mapper read 400 correct `ccall` rows and saw nothing.

```
before:  rows carrying metadata.ffi, 120-file draw:  0
after:   rows carrying metadata.ffi, 120-file draw:  1,170
```

**The old keys are KEPT** — they name which C symbol and library, which a bare `ffi: 1` cannot express. **Same
class as the `__sfcLang` delegate-spelling fix pass 2 landed:** *a fact published in a dialect its only consumer
does not speak is a fact that does not travel.*

**NOT claimed:** that these rows become `is_cross_language = 1` in the store. The mapper's `ffi` arm also requires
**`target_symbol_id IS NOT NULL`**, and a `ccall` into `libuv` names a C function not in the corpus — so its
target is NULL by construction and the join may still fail. **The spelling defect is fixed and measured; the store
outcome is not.** The boundary is recorded at the mapper's own line.

### C. ★★ THE INSTRUMENT THAT JUDGED THAT FIX PRINTED A HARDCODED VERDICT

`julia3-crosslanguage-census.ts:289`:

```ts
console.log("VERDICT — measured, not projected:")
console.log(`  cross-language rows this arm COULD contribute: 0`)   // ← a string literal
```

**On the re-run, armB printed `foreign-with-ffi=1170` on the line immediately below a verdict still claiming
`0`.** A constant wearing the label of a measurement, **in the instrument that judges the analyzers** — the exact
defect class this campaign has spent four passes finding in analyzers. It went stale the moment the fix landed.

**Fixed:** the verdict now reads `report.armB_symbols.anyForeignRowCarryingFfi`, the same field printed beside it,
so the two cannot disagree.

> **A verdict must be COMPUTED FROM the evidence printed beside it, never typed in beside it.**

### D. julia's residual column is the CLOSEST TO EXACT of the four lanes

```
calls   2,742 otherUnresolved  =  2,709 unresolved + 33 bindOK      →  1.01x inflation
```
**Against svelte's 1.33x (+3,681 of 14,834) and solidity's 62x (9,068 reported / 145 real).** Every type's five
buckets partition its edges, `unclassed` 0 by construction, and both declared subsets are strictly smaller than
their supersets. **julia is the lane where the column was nearly honest by accident**, and that is worth stating
precisely rather than rounding into the fleet pattern.

### E. A SHARED-CHECKOUT HAZARD THAT KILLED EVERY TOOL

**`package.json` was overwritten, uncommitted, with another project's 127-byte manifest** (`tree-sitter-scss`),
removing `"type": "module"`. Every `.ts` entry point then loaded as CommonJS and **`differential.ts` failed to load
entirely**, with an error naming an innocent vue oracle. **Restored from HEAD** (32,271 bytes, verified
`name=@backbencher/brain`, `type=module`) and recorded in
`CROSS-LANE-HAZARD-PACKAGE-JSON-OVERWRITTEN.md` with a recommended one-line pre-flight.

**Third instance of the class:** a `git add` sweeping other lanes' files; a stale digest naming a vanished
analyzer; and now a truncated manifest. **The detector is the same each time: when a tool fails, check that the
TOOL is itself intact before believing the error.**

---

## FINAL STATE, VERIFIED FROM HEAD AFTER ALL OF THE ABOVE

```
fixtures   vue 66/66 · svelte 58/58 · solidity 38/38 · julia 12/12   (+ css 26 · html 20 · scss 15)
mutants    vue 60/60 · svelte 45/45 · solidity 51/51 · julia 33/33   (189, all caught)
differential
           vue      covered    96 (100%)  MISSING=0  unexplained=0
           svelte   covered    36 (100%)  MISSING=0  unexplained=0
           solidity covered 1,902 (100%)  MISSING=0  unexplained=0   off-sample 3,174/3,174
           julia    covered 3,797 (100%)  MISSING=0  unexplained=1
arbiter    all 8 lanes 11/11 · 0 dead · 0 dup headings · all digests ok
```

**All four wave-4 lanes: 100% differential coverage, MISSING 0.**

---

## ★ THE LAST ROW — julia's differential is now PERFECT, and the analyzer was the fabricator

After the ledger above was written, one unexplained edge remained in julia's 3,797-row differential. **It was the
analyzer, and it was the last one in the wave.**

```
calls  term -> MIME"text/plain"     (stdlib/Markdown/src/render/terminal/render.jl:210)
```

`fieldPath` returned `node.text.trim()` for **every** `prefixed_string_literal`, so a string-**macro**
construction was published as a callable name. **A target carrying a quote character cannot be an identifier.** The
oracle had the rule right — it returns `""` for every prefix but `var` — **so the analyzer was the side
fabricating.**

**The same file already stated the correct rule 80 lines earlier** (`:2999`): *"`var"#_internal…"` is a NAME in
Julia, not a string expression."* One branch applied narrowly what another applied to every prefix — the same
one-rule-two-meanings shape as the `isEmitName` dead guard and the `__sfcLang` delegate spellings.

**New fixture `julia/string-macro-is-not-a-binding` pins BOTH halves**, so it cannot pass by refusing every
prefixed string: `MIME"text/plain"` must produce no `calls` row, **and** `var"#oddly-named#"` — a genuine binding
whose legal name carries quotes — must still be called.

### FINAL: no lane has a single unexplained edge

```
lane      fixtures   mutants   differential
vue       66/66      60/60     covered    96 (100%)  MISSING=0  unexplained=0
svelte    58/58      45/45     covered    36 (100%)  MISSING=0  unexplained=0
solidity  38/38      51/51     covered 1,902 (100%)  MISSING=0  unexplained=0
julia     13/13      33/33     covered 3,797 (100%)  MISSING=0  unexplained=0   ← was MISSING=4 / unexplained=1
--------------------------------------------------------------------------------
         175        189                              MISSING=0  unexplained=0
```

**175 fixtures · 189 mutants, all caught · zero missed truth rows · zero unexplained analyzer edges · arbiter
11/11 on all eight lanes · all digests current.**

**This is the real BOOM.** Not "the counts are good" — **the two sides of the differential now agree completely,
in both directions, on every lane.** A MISSING row would mean truth the analyzer dropped; an unexplained row would
mean an edge the analyzer invented. **There are none of either.**

**And the last one was ours, not the oracle's** — after four passes in which the majority of "defects" turned out
to be the truth side over-deriving, the final unexplained edge was a genuine fabrication in the analyzer, found
only because the lane kept measuring after its counts looked clean.
