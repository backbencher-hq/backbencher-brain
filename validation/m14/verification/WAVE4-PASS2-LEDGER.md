# WAVE 4, PASS 2 — CLOSED. The check pass 1 could not make, and it found six real defects.

**The owner's instruction:** *"do another deep review, you and your agents, again the very same languages —
because I will never return to these lanes ever, so we either do it correctly now or never."*

Pass 1 measured **how much resolves**. Pass 2 measured **whether it is RIGHT**, and the difference was six
defects that no resolution gate can see: **a row that was never emitted does not fail to resolve.**

## The final gate state, all four lanes, verified from HEAD

```
lane       fixtures  mutants        differential (40-file sample)                    arbiter
vue        66/66     60/60 caught   MISSING 0 · unexplained 0 · coverage 100%        11/11 · 0 dead · digest ok
svelte     57/57     44/44 caught   MISSING 0 · unexplained 0 · coverage 100%        11/11 · 0 dead · digest ok
solidity   38/38     51/51 caught   MISSING 0 · unexplained 0 · coverage 100%        11/11 · 0 dead · digest ok
julia      12/12     33/33 caught   MISSING 4 (ruled: 4 ORACLE false positives)      11/11 · 0 dead · digest ok
```

**173 fixtures · 188 mutants, all caught.** Pass 1 closed at 169 / 184 — pass 2 added 4 fixtures and 4 mutants
and **closed 21 MISSING + 2 unexplained differential rows to 4 ruled oracle false positives.**

---

## ★ THE INVOCATION THAT WAS THE WHOLE PROLOGUE, AND IT WAS MINE

```
npx tsx script/m14/differential.ts --lang solidity --repo solidity --sample 40   ✓
npx tsx script/m14/differential.ts --lang=solidity --repo=solidity --sample 40   ✗
```

`differential.ts:1011-1016` takes the value from **`argv[i+1]`** — two separate tokens. With the `=` spelling
`ONLY_LANGS` is `null`, the run is **unscoped**, and every missing second-corpus checkout becomes fatal — so the
harness died on `corpus repo missing: …/P3D-Legacy` (a **Visual Basic** corpus for a lane nobody was measuring)
**before reaching a single line of our four languages.**

I then compounded it: I grepped `function derive(Vue|Svelte|Solidity|Julia)…` and concluded the oracles did not
exist. **They are IMPORTED** (`import { deriveJuliaContainsTruth } from "./oracles/julia-contains"`, `:135-146`),
so they never appear as a `function` declaration in that file. **Counted properly: julia NINE oracles, solidity
three, vue two, svelte two** — all registered, several since 2026-10-18, five days before pass 1's closure.

**I wrote a GAP document on that false premise, dispatched four agents against it, and told the owner three of
four lanes had never been correctness-checked.** Corrected in `04dbac7d1`. **Two lanes caught the error before
I did.**

> **The rule, violated twice in one hour by me: a grep that returns nothing is evidence about the PATTERN, never
> about the code. Prefer RUNNING the instrument — it answered this in one command.**

---

## THE SIX DEFECTS PASS 2 FOUND

### 1. solidity — the RECEIVER of a chained member call was dropped (15 rows) · **CLOSED**

```solidity
return uint128(self.accountGasLimits.extract_32_16(0));
```
`self.accountGasLimits` is the **`object:`** of `member_expression(.extract_32_16)`, which is the **`function:`**
of a `call_expression`. At `real-solidity-analyzer.ts:2481`, `claimedCallees.add(fn.id)` claims the **outer**
node, and `isClaimedCallee` climbs **6 ancestors** (`:1441-1448`) — so the **inner** receiver was suppressed as
if it were part of the callee. **But the receiver of a method call is a real read.**

**This was the same defect the file already documents and fixed once, for the identifier case** (`:1450-1471`: *"the
RECEIVER of a method call is a real read that the lane was dropping corpus-wide"*). That fix created
`isClaimedCalleeDirect` and applied it **to bare identifiers only**; the member branch kept the 6-hop climb.

**Fix:** `isClaimedCalleeOrWrapper` stops the climb the moment the node is reached through a `member_expression`'s
`object:` field — member branch only. **Edges +3 exactly, `resolved` unchanged, no other label moved.**
```
before: MISSING=15 · after: MISSING=0 (100% coverage) · 60-file draw: 3174/3174 MISSING=0 — holds OFF-SAMPLE
```

### 2. solidity — the ORACLE had a DEAD GUARD, and that is the fleet-level lesson · **CLOSED**

The last 3 rows were `emit IERC1967.Upgraded(x)`: the analyzer **correctly** emitted `calls -> Upgraded`; **the
oracle emitted `uses -> Upgraded`.** Two causes, and the second is the finding:

1. `isEmitName` climbed only `expression`/`struct_expression`, never `member_expression`.
2. **Even after widening it, nothing changed** — because the *member* branch claims the row and `continue`s
   **before** the guard is reachable.

> **A guard that exists downstream of a branch which has already claimed the row is DEAD CODE, and it looks
> implemented.** A reader checking "is the emit case handled?" finds `isEmitName`, sees it called, and concludes
> yes.

**This oracle has now produced three truth-side falsehoods of the same kind; in all three the ANALYZER was right
and the TRUTH was wrong** — the direction that silently inflates a lane's defect count and, acted on blindly,
would make an analyzer **worse.**

### 3. julia — the 4 "MISSING" rows were ALL ORACLE FALSE POSITIVES · **CLOSED AS NOT-DEFECTS**

| row | truth | verdict |
| --- | --- | --- |
| `calls -> missing` | `@test_throws "…Missing are not callable" missing(1)` — the source **asserts it is not callable** | `missing` is in `IMPLICIT_OR_CONSTANT` (`:187`); analyzer correct |
| `contains $(gensym()) -> …` | `@eval module $(gensym())` — an **interpolation** read as a name | oracle FP |
| `uses -> :\n6` / `:\n30` | an **IR-snapshot dump**, not Julia source; `pathText` is `.trim()` with no identifier test | oracle FP |
| `calls` with `from: ""` | **my misread** — `differential.ts:12227` emits `from: ""` by design; the comparator keys on **label\|target** | not a defect at all |

**I reported these as analyzer defects. They were not.** Sixth wrong-query error of the campaign, and mine.

**And the rate measurement found one real oracle bug:** every one of 30 bad `imports` targets is `using .Core:`
making the oracle publish `".Core"` while the analyzer publishes `"Core"` — `pathText` never strips the leading
dot (`julia-imports.ts:97-99`). **One `stripPrefix(".")` takes 23.3% → ~0.** *Floor: the 0.626% overall rate is
on an **80-file arm**; the 300-file arm was OOM-killed at 1.8 GB free with 10+ agents on the box, and the lane
said so rather than quoting it as the corpus rate.*

### 4. vue — one `imports` edge, counted TWICE, from three defects · **CLOSED**

`Header.vue:4` is `import { downloadProject } from './download/download'` — a **plain static named import**. My
hypothesis (dynamic import) was **disconfirmed by the source.**

**The two differential rows were not two facts: they were one edge spelled two ways.**
- **Defect A (ANALYZER).** The vue seam re-spelled every colon-free target as `<module>:<item>` — right for a
  package specifier, **wrong for relative/absolute**, where JSD53 deliberately publishes the **bare declared
  name** because that is the only spelling a resolver can bind. **The seam undid the delegate's own contract.**
  **Class rate with production `parseFile`: 40 of 80 element-plus `.vue` files, 3 of 11 vue-core — 100 + 10 rows.**
- **Defect B (ORACLE).** The JS oracle's **default**-import branch skipped `isProjectSpecifier` while its named
  branch applied it — so for a relative default the oracle and analyzer agreed on a row **neither derived from
  the rule.** *(See defect 6 — this "fix" was itself wrong and I had to revert it.)*
- **Defect C (ORACLE).** Package imports used the LOCAL ALIAS (`vMousewheel`) where the analyzer publishes the
  DECLARED name (`Mousewheel`, alias in metadata).

**Result: vue-core 100%; element-plus `imports` unexplained 47 → 0, coverage 74.9% → 81.9%.**

**And a fixture encoded the defect:** `script-relations.expectation.json` pinned `./helper:helper` — **the fixture
asserted defect A was correct.** Same shape as julia's *"the qualified path is the identity of the binding"*: **a
comment or fixture stating the bug as a rule.**

### 5. svelte — a REGISTERED custom element IS a component, and pass 1's rule needed a third branch · **CLOSED**

From the corpus fixture, verbatim:
```svelte
22:  window.customElements.define('my-custom-element', MyCustomElement);
25:  <my-custom-element camelCase={{ text: 'World' }} />
```
`customElements.define` **requires a hyphen** — it is the spec's own marker for a user-defined element — and the
tag then **constructs the class**. Pass 1's rule (uppercase-first or dotted ⇒ component) is right about the
grammar and **incomplete about the relation.**

**The gate is REGISTRATION, not the hyphen:** pass 1's 119 removed rows (`marquee`, `x`, `y`, `custom-element`,
`menuitem`, `f:table`) are **none of them registered**, so **the 119-row closure is re-measured and still 0
fabricated.** Negative control in the fixture: `<unregistered-element>` with no `define` must not emit.

> **The transferable finding: "is this name a component?" cannot be answered from the tag's SPELLING alone when
> the language also allows runtime registration.** Svelte, Vue (`app.component`) and React (JSX shadowing) all let
> a lowercase-looking thing become a component through a statement elsewhere in the file. **A syntactic rule is
> necessary and not sufficient; the missing half is a registration census.** Pass 1's mistake was not the regex —
> it was believing a regex could be the whole answer.

### 6. ★ THE CROSS-LANE DIVERGENCE — the two delegates spell a relative DEFAULT import differently, and BOTH are right

**This is the defect that only a second pass could find, and it was found by one lane's fix breaking another.**

After fixing the svelte differential (7 matched MISSING/UNEXPLAINED pairs, all defaults), I patched the shared
import oracle to publish `${modPath}:${c.text}` for a relative default. **Svelte went to 0 — and vue went from 0
to 9 MISSING.** Measured from the producers:

| delegate | rule | relative default `import Sun from './icons/Sun.vue'` |
| --- | --- | --- |
| **TypeScript** (`:11015`) | `bareLocalItem` on **every** item kind | `Sun` |
| **JavaScript** (`:2083`) | gated `item.kind === "named"` | `./icons/Sun.vue:Sun` |

The JS delegate's own **measured** comment gives the reason the default must stay qualified: a bare `Widget`
*"can only leave it unresolved or attach it to an unrelated same-named symbol"*, the resolver *"reads
`<module>:<item>` rows only"* — on its two-file probe the qualified spelling gave **1 scanned / 1 resolved**
while the bare one **bound to the wrong symbol**.

**So one rule cannot describe two producers.** The fix is not to pick a winner: `deriveEmbeddedScriptTrees` now
records **which grammar parsed each block** (`__sfcLang`) and the oracle mirrors the producer it compares
against. **The grammar is an INPUT property of the pipeline, so the truth side is entitled to it; the derivation
over it stays independent.**

**Result: vue 0/0 · svelte 0/0 · solidity 0/0 · julia 4 ruled.**

---

## THE CONFIDENCE COLUMN — first audit, and it is honest

`docs/analyzers/TEMPLATE.md` has **no confidence section**, so pass 1 never asked. Measured per type:

```
julia      calls 6,007 rows — 100% at 1.0   |  uses 1,308 — 100% at 0.9
solidity   calls 3,540 at 1.0 · 1,755 at 0.75 · 931 at 0.9 · 248 at 0.8 · 199 at 0.85 · 38 at 0.7
svelte     1,278 at 1.0 · 858 at 0.6 · 804 at 0.9 · 45 at 0.85 · 3 at 0.95 · 8 with NO confidence
vue        3,215 at 1.0 · 448 at 0.9 · 63 at 0.95 · 35 at 0.8 · 21 at 0.85 · 8 at 0.6
```

**solidity's verdict: the spread is honest** — the 0.75 band (29%) is name-resolved-at-distance, correctly
labelled sub-0.8, and **no 1.0 row is demonstrably a guess.** Not the julia failure mode.

**The 8 rows with NO confidence at all remain to be traced to their emission sites** — named, not closed.

---

## THE COLUMN DEFECT IS 62×, NOT A ROUNDING ERROR

From the production index arm, all 14 types, **35,099 edges**:

```
reported otherUnresolved  9,068  (25.8%)
REAL residual                145  ( 0.41%)
```

`bindingVerified` is a **RESOLUTION** — *a binding that was tried and SUCCEEDED* — and it is summed into a column
named `otherUnresolved`. **8,923 successful resolutions were reported as unresolved work.**

| type | reported | REAL | inflated |
| --- | ---: | ---: | ---: |
| `uses` | 9,010 | **105** | 8,905 |
| `calls` | 18 | **0** | 18 |
| `references` / `overrides` | 39 / 1 | 39 / 1 | exact |
| 10 others | 0 | 0 | exact |

**Not renamed in this wave** — changing that generator's semantics re-bases eight lanes mid-flight and makes
every historical ledger incomparable. **The numbers are not wrong; the LABEL is.** That is a schema migration
and it gets its own unit.

---

## CROSS-LANGUAGE — a measured ZERO, and it is STRUCTURAL

| direction | imports | naming the other language |
| --- | ---: | ---: |
| `.sol` → anything | 931 | **0** (931/931 end `.sol`) |
| js/ts → `.sol` | 1,037 | **0** |

Solidity appears in **no** cross-language mapper and declares **no** bridge mechanism. **The trap that was
checked and refused:** the corpus has **238 `.js` + 51 `.ts` files**, which looks exactly like a dapp JS↔ABI
seam. All 36 that mention `.sol` mention it as a **glob string** fed to tooling (`'contracts/**/*.sol'` for
solhint, git filters, the hardhat manifest). **A glob names no symbol, so no edge exists to mark** — a less
careful census counts those 36 and invents a surface.

**Yul opcode → EVM: NO.** The 87-name list was diffed against the authoritative Yul builtin set: 8 missing
(`clz`, `codecopy`, `codesize`, `datacopy`, `jump`, `jumpdest`, `jumpi`, `pc`) — **all 8 extras are ObjectYul
builtins, not EVM opcodes.** The EVM is not a file in the project, has no language and no symbol to point at.
**An edge to it is a target nothing can resolve — the exact fabrication class the closed vocabulary exists to
delete.** Pass 1's *"latent class, 0 active rows, do not patch"* ruling **stands**.

---

## THE LEAD'S ERRORS IN PASS 2 — six, and four were caught by lanes

1. **The malformed invocation** (`--lang=` instead of `--lang <value>`) that made me conclude three lanes had no
   oracles. **Solidity and julia both caught it.**
2. **The `function derive…` grep** — oracles are imported, not declared. Same false conclusion. **Julia caught it.**
3. **"solidity and julia have NO independent truth oracle"** — **julia nine, solidity three, both since 2026-10-18.**
4. **Reading `from: ""` as an empty source** — it is the truth row's default shape and the comparator keys on
   label|target. **Julia caught it.**
5. **Calling julia's 4 MISSING rows analyzer defects** — all four were oracle false positives.
6. **My own oracle patch that fixed svelte and broke vue by 9** — reverted and replaced with a delegate-aware
   rule. **The regression was mine, the diagnosis was the producers'.**

**Four of six corrected by lanes. That is the method working.**

---

## WHAT PASS 2 PRODUCED THAT PASS 1 COULD NOT

1. **21 MISSING + 2 unexplained differential rows closed to 4 ruled oracle false positives.**
2. **Three analyzer defects fixed** (solidity receiver 12 rows, vue relative-specifier 110 rows, svelte custom
   element) — each with a fixture failing without the fix and a mutant restoring it.
3. **Four ORACLE defects found**, and the distinction matters: **in every one the analyzer was right and the
   truth was wrong.** Acting on those blindly would have made three analyzers worse.
4. **The dead-guard class** (`isEmitName` unreachable behind a claiming branch) — *a guard that exists downstream
   of a branch that already claimed the row is dead code, and it looks implemented.*
5. **The producer-divergence class** — *one spelling rule cannot describe two delegates; the grammar is an input
   property, so the truth side must mirror the producer it compares against.*
6. **The registration class** — *a syntactic rule is necessary and not sufficient when the language also allows
   runtime registration.*
7. **Two fixture expectations corrected in opposite directions**, because both encoded a spelling rather than the
   rule — and one of them had **encoded a defect as correct.**

**Pass 1's work stands in full. Pass 2 did not re-run it; it made the check pass 1 could not.**
