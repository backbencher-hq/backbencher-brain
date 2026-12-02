# ⛔ CORRECTION — GAP 1 OF THIS FILE IS WRONG, AND THE ERROR WAS THE LEAD'S

**Written 2026-12-02 minutes after dispatch, from a lane's pushback, and verified by the Lead.**

This file's GAP 1 claims *"solidity and julia have NO independent truth oracle"* and that *"correctness was
only ever independently checked on svelte."* **Both statements are false.** Measured correctly:

```
vue       2 oracles   deriveVueComponentUsages, deriveVueContainsTruth
svelte    2 oracles   deriveSvelteComponentUsages, deriveSvelteSnippetCalls
solidity  3 oracles   deriveSolidityEdges, deriveSolidityCallReferenceEdges, deriveSolidityImportTruth
julia     9 oracles   deriveJulia{Contains,Calls,Uses,References,Imports,Exports,Extends,Instantiates,Overrides}Truth
```

registered from dedicated modules under `script/m14/oracles/` (`julia-contains.ts`, `julia-calls.ts`,
`julia-refs.ts`, `julia-imports.ts`, `julia-exports.ts`, `julia-overrides.ts`, `julia-type-edges.ts`, …), each
imported at `differential.ts:135-146`.

### How I got it wrong — the fifth wrong-query error of the campaign, and mine again

I ran `grep -cE "deriveVue|deriveSolidity|deriveJulia|derivesvelte" script/m14/differential.ts`, got `23`, then
ran `grep -oE "function derive(Vue|Svelte|Solidity|Julia)[A-Za-z]*"` and got three hits, and concluded the rest
did not exist. **The second pattern required the literal word `function`** — but the julia oracles are
**imported**, so they appear as `import { deriveJuliaContainsTruth } from "./oracles/julia-contains"`, never as
a `function` declaration in that file. **I then wrote a GAP document, dispatched four agents against it, and
told the owner that three of four lanes had never been correctness-checked.**

**The rule I have now violated in both directions:** *prefer RUNNING the thing to SEARCHING for it.* I had a
`differential.ts --lang <lane>` command that would have answered "is there an oracle" empirically, and instead
I grepped for a spelling the codebase does not use. **A grep that returns nothing is evidence about the
pattern, never about the code.**

### What the four lanes were actually asked to do, and what stands

**Stands, and is worth doing:** the second-opinion oracles (a NEW independent derivation per label, not a
re-registration), the cross-language measurement (GAP 2 — genuinely unmeasured), the confidence-column audit
(GAP 3 — genuinely unaudited, the template has no such section), and the per-type `otherUnresolved − bindOK`
reconciliation (GAP 4 — genuinely not done).

**Does not stand:** the framing that correctness was never checked. **Julia has nine oracles and the campaign
has been comparing against them; the `differential.ts` verdict line for julia simply was not printed by the
invocation I used.** The lanes should extend and stress the existing oracles, not build a first one.

---

# WAVE 4, PASS 2 — what the first pass did NOT do, measured before any lane was dispatched

The owner asked for a second, deeper review of the same four languages, on the grounds that **there is no
third visit.** So the first job is not to re-run the same checklist — it is to find the surfaces the first pass
never touched. Four do exist, and one of them is serious.

## ★ GAP 1 — CORRECTNESS WAS ONLY EVER INDEPENDENTLY CHECKED ON SVELTE

`script/m14/differential.ts` is the only instrument in the campaign that answers *"are these edges RIGHT"*
rather than *"how many resolved"*. Measured at HEAD, with `BB_CORPUS_ROOT` set:

```
vue       -> produces NO verdict (needs a per-repo map; errors out on unrelated repos)
svelte    -> files=60 tree-truth=79 covered=71 (89.9%) MISSING=8 | analyzer-edges=73 unexplained=3 (4.1%)
solidity  -> produces NO verdict
julia     -> produces NO verdict
```

**Why, at the source:** the differential's truth is accumulated per-language by explicit `derive*` calls
(`differential.ts:25837+`). What exists for this wave's four lanes:

| lane | truth oracles registered |
| --- | --- |
| **svelte** | `deriveSvelteComponentUsages`, `deriveSvelteSnippetCalls` — two, and they produce a real verdict |
| **vue** | `deriveVueComponentUsages` — **one**, and only for template component usage |
| **solidity** | **NONE** |
| **julia** | **NONE** |

⇒ **solidity and julia have never had a single edge checked against an independent oracle.** Their entire
correctness case rests on fixtures written by the same lane that wrote the analyzer — which proves the
analyzer does what its author expected, not that it does what the language means.

**This is the largest untested surface left in the four languages, and it is exactly what a second pass is
for.** For comparison, javascript/typescript/java/python/dart/hcl/toml all have multiple registered oracles,
including `contains` and `calls` — the two classes this campaign found the most defects in.

## ★ GAP 2 — CROSS-LANGUAGE IS ESSENTIALLY UNMEASURED

```
mentions of cross-language in the review pages:  vue 0 · svelte 2 · solidity 0 · julia 0
cross-language mappers that name these lanes:   relationship-mapper 2 · symbol-discovery 1
```

`verify-cross-language.ts` exists and runs (the 0.2.4 release note cites `48/48 (8/8 mutants)`), but **none of
the four lanes measured what its own file contributes to it.** The specific untested claim, which the brief
named and the lanes did not answer:

- A `.vue` / `.svelte` file is a **multi-language container**. Its `<script>` is TypeScript/JavaScript; its
  `<template>` is markup. **A cross-language edge that mis-attributes either block is a defect**, and the
  delegation seam (`metadata.sfcDelegated`, `sfcLineOffset`) is what makes provenance recoverable — svelte
  documented the seam, but **no lane verified that a cross-language fact survives it.**
- Solidity ↔ JavaScript (a dapp: contract ABI and the JS that calls it) and Julia ↔ Python (PyCall) are the
  two natural cross-language pairs in this set. **Neither was tested for a single edge.**

## GAP 3 — THE CONFIDENCE COLUMN IS NOT IN THE TEMPLATE, SO NOBODY AUDITED IT

`docs/analyzers/TEMPLATE.md`'s 11 sections are Language · Symbol contract · Relationship ontology · Supported
constructs · Unsupported/explicit-unknown · Regex inventory · Complexity envelope · Differential ground truth
· Corpus validation · Evidence pointers · Issue. **There is no confidence section**, so a lane could be
entirely honest about `resolved` and never state how many of its rows are heuristics.

Measured per type on a 150-file draw:

```
julia      calls 6,007  100% at confidence 1.0
           references 2,342  98% at 1.0
           uses 1,308   100% at 0.9
solidity   calls 3,541? 1.0 · 1,755 at 0.75 · 931 at 0.9
svelte     has a real distribution (858 rows at 0.6)
vue        has a real distribution
```

**julia marking 100% of its `calls` at confidence 1.0 needs a verdict**: either the analyzer genuinely knows
every call it emits (possible — a bare name it found a declaration for), or **the column is decoration** and
the honesty contract's §4 definition (a sub-0.7 distribution is a heuristic, not a fact) is being met by
never emitting below 0.7. **This is a measurement question with a cheap answer, and no lane has asked it.**

## GAP 4 — THE `bindOK` SPLIT IS STATED BUT NOT RECONCILED PER TYPE

Every lane was told to state the `bindingVerified` split beside `otherUnresolved`. **Stating is not
reconciling.** Nobody checked that `otherUnresolved − bindOK` is actually the residual a lane claims, type by
type, for all 14 types. Vue did it for its own table; the other three did not.

---

## What pass 2 is therefore for

1. **Build truth oracles for solidity and julia**, and extend vue's beyond component usage. This is the only
   thing that answers "is the analyzer RIGHT" and it does not exist for three of four lanes.
2. **Measure cross-language for all four**, including the SFC delegation seam.
3. **Give the confidence column a verdict** per lane, using the honesty contract's sub-0.7 rule.
4. **Reconcile `otherUnresolved − bindOK` per type** against each lane's claimed residual.
5. Then re-audit every symbol form against **the grammar's own node list**, not against the analyzer's switch
   statements — the first pass asked "does the analyzer publish what I expected", pass 2 asks "what does the
   grammar have that the analyzer never mentions", which is the question that found `decorates` in four lanes
   last wave.

**Pass 1's work is sound and stays. Pass 2 is not a re-run; it is the check pass 1 could not make.**
