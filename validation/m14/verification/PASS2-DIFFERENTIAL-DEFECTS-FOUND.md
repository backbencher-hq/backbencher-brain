# PASS 2 — the differential speaks, and it names four real defects pass 1 never saw

**This is what pass 2 is for.** Pass 1 measured *how much resolves*. The differential measures *whether it is
right*, and it had never been run against these four lanes with the correct invocation.

## ★ THE INVOCATION THAT WAS THE WHOLE PROBLEM — and it is mine

```
npx tsx script/m14/differential.ts --lang solidity --repo solidity --sample 40
```

`--lang` takes its value as the **NEXT ARGV TOKEN** (`differential.ts:1011-1016`:
`process.argv.indexOf("--lang")` then `argv[i+1]`). It is **not** `--lang=solidity`.

With the wrong spelling `ONLY_LANGS` is `null`, the run is **not scoped**, and every missing second-corpus
checkout becomes fatal — so the harness died on `corpus repo missing: …/P3D-Legacy` (a VISUAL BASIC corpus for a
lane nobody was measuring) **before reaching a single line of our four languages.** That is why my first
attempts printed nothing, and why I concluded in `WAVE4-PASS2-GAPS-MEASURED.md` that three lanes "produce NO
verdict". **The oracles were never absent. The command was malformed.**

I then made it worse: I ran `grep -oE "function derive(Vue|Svelte|Solidity|Julia)…"` and concluded the
functions did not exist. **They are IMPORTED** — `import { deriveJuliaContainsTruth } from
"./oracles/julia-contains"` at `:135-146` — so they never appear as a `function` declaration in that file.
**Corrected in `04dbac7d1`.** Counted properly: **julia 9 oracles, solidity 3, vue 2, svelte 2.**

**The rule, violated twice in one hour by me: a grep that returns nothing is evidence about the PATTERN, never
about the code. Prefer RUNNING the instrument — it answered this in one command.**

---

## What the differential says, all four lanes, at HEAD

```
lane       files  tree-truth  covered        MISSING  analyzer-edges  unexplained
solidity   40     1,905       1,890 (99.2%)      15   1,433           0 (0%)
vue        11        96          95 (99%)         1      96           1 (1%)   imports=1
julia      40     3,801       3,797 (99.9%)       4   3,719           1 (0%)   calls=1
svelte     40        36          35 (97.2%)       1      35           0 (0%)
```

**21 MISSING edges and 2 unexplained across four lanes that had all declared BOOM.** Every one is a row the
tree proves exists and the analyzer does not publish, or a row the analyzer publishes that the tree cannot
derive. **None of them was visible to any resolution gate, because a missing edge does not fail to resolve — it
does not exist.**

---

## DEFECT 1 — solidity drops the RECEIVER of a chained member call (15 rows, the wave's largest)

```
uses verificationGasLimit -> accountGasLimits   (contracts/account/utils/ERC4337Utils.sol)
uses maxPriorityFeePerGas -> gasFees            (contracts/account/utils/ERC4337Utils.sol)
uses set -> _keys                               (contracts/utils/structs/EnumerableMap.sol)
uses upgradeToAndCall -> Upgraded               (contracts/proxy/ERC1967/ERC1967Utils.sol)
uses changeAdmin -> AdminChanged                (contracts/proxy/ERC1967/ERC1967Utils.sol)
uses upgradeBeaconToAndCall -> BeaconUpgraded   (contracts/proxy/ERC1967/ERC1967Utils.sol)
```

**Verified by the Lead from the tree, not from the report.** The source is:

```solidity
return uint128(self.accountGasLimits.extract_32_16(0));
```

The tree is `member_expression(self.accountGasLimits)` wrapped twice, sitting as the **object** of
`member_expression(.extract_32_16)`, which is the `function:` of a `call_expression`. Verified shapes:

```
line 234: member_expression <- expression <- call_expression <- ... <- return_statement
  object of extract_32_16 = expression text=self.accountGasLimits
```

**The mechanism, at `real-solidity-analyzer.ts:2481`:**

```ts
case "call_expression": {
  const fn = node.childForFieldName("function")
  if (fn) claimedCallees.add(fn.id)      // SOL-9: claim the callee subtree so SOL-2 does not also read it
  ...
```

`fn` is the **outer** `member_expression` (`.extract_32_16`), and claiming it makes `isClaimedCallee` — which
climbs **6 ancestors** (`:1441-1448`) — true for the **inner** `member_expression` too. So
`self.accountGasLimits` is suppressed as if it were part of the callee, when it is the **receiver**, and a
receiver is a real read.

**This is the exact defect the lane already fixed once, for a different shape.** The comment at `:1450-1471`
records it:

> *"`isClaimedCallee` climbs the whole ancestor chain, and that is right for a `member_expression` … and WRONG
> for a bare identifier read. In `stringMap[key].getStringSlot().value` the `array_access` base `stringMap` is
> an `expression` that is an ANCESTOR of the claimed callee … **the RECEIVER of a method call is a real read
> that the lane was dropping corpus-wide.** The differential reported it as 20 MISSING rows … every one was
> correct and every one was absent."*

**The fix that solved it for identifiers (`isClaimedCalleeDirect`, immediate-parent only) was never applied to
the member case**, and `member_expression` still uses the 6-hop climb. **The same class, the same file, one
shape left unfixed** — and it survived a full review wave because no resolution gate can see a row that was
never emitted.

**The correct rule:** a `member_expression` is suppressed only when it **IS** the claimed callee (or a wrapper
on the direct path to it) — **never when it is the callee's `object:` field**, because that position is the
receiver.

---

## DEFECT 2 — julia emits `contains`/`uses` rows with EMPTY or garbage targets (4)

```
calls     -> missing                        (test/missing.jl)
contains  $(gensym()) -> MyAbstractParent   (stdlib/InteractiveUtils/test/runtests.jl)
uses      -> :\n6                            (JuliaLowering/test/generators_ir.jl)
uses      -> :\n30                           (JuliaLowering/test/generators_ir.jl)
```

Three distinct shapes:
- **`calls` with an EMPTY source** — a call whose enclosing declaration is unnamed. A row with no source is not
  an edge.
- **`contains` whose source is the interpolation text `$(gensym())`** — a macro-interpolated name read
  literally.
- **`uses` whose target is a raw `:\n6`** — a symbol-literal (`:`) followed by a newline and a line number,
  i.e. **source text captured as a target name**. This is the fabrication class in its purest form: a row whose
  target is not a name at all.

**These are 4 rows in a 40-file sample of a 2,008-file corpus.** The rate matters and is not yet extrapolated —
the lane must measure it on a bounded whole-corpus arm before sizing it.

## DEFECT 3 — vue: 1 MISSING + 1 unexplained, both `imports`

```
MISSING     imports (module) -> downloadProject   (packages-private/sfc-playground/src/Header.vue)
unexplained imports (1)
```
A dynamic import or a module-block import that the analyzer does not publish while the tree does — **and the
symmetric case, an `imports` row the oracle cannot derive.** Both sides of an `imports` disagreement in one
file.

## DEFECT 4 — svelte: 1 MISSING `renders`, and it is a lowercase custom element

```
renders (expr) -> my-custom-element  (tests/runtime-legacy/samples/attribute-casing-custom-element/main.svelte)
```

**This one is subtle and it is pass 1's finding revisited.** Pass 1 replaced a tag-list filter with svelte's
compiler regex, where **uppercase-first or dotted ⇒ component, everything else ⇒ markup**. `my-custom-element`
is lowercase and dot-free, so under the compiler's rule it **is** a `RegularElement` — yet the tree oracle says
a `renders` edge exists and the analyzer does not publish it.

**So either the oracle is wrong (it should not derive a render for a custom element) or the analyzer is wrong
(the file name says `custom-element`, and a hyphenated lowercase tag with a dash is a legal custom element that
svelte DOES instantiate at runtime).** **This must be settled by reading the svelte compiler's own handling of
custom elements,** not by preference — and if the compiler instantiates it, then pass 1's "lowercase ⇒ markup"
rule is too strong for hyphenated custom elements and the fix needs narrowing.

---

## What each lane must do

| lane | defect | required proof |
| --- | --- | --- |
| **solidity** | receiver dropped by the 6-hop callee climb, 15 rows | fixture that **fails without the fix** (`self.field.method()` must emit `uses -> field`), mutant restoring the climb, **edges +resolved INVARIANT except the new rows**, then re-run the differential to show MISSING 15 → 0 |
| **julia** | 4 rows with empty/garbage targets | a guard + fixture per shape; measure the rate on a bounded whole-corpus arm; **a row with no source or a non-name target is never legitimate** |
| **vue** | `imports` both directions | name the import form, rule both rows, fix with fixture + mutant |
| **svelte** | `my-custom-element` | **settle against the compiler source** before changing either side; if the analyzer is right, the ORACLE needs fixing and that must be said |

**And all four: pin the differential invocation in the lane's evidence page so the next reader does not repeat
my error** — `--lang <value> --repo <value>`, two separate argv tokens.
