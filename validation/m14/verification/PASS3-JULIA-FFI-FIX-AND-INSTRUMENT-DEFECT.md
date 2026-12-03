# julia's `ffi` fix — 0 → 1,170 rows carry the documented seam contract, and the instrument that judged it had a HARDCODED verdict

## The fix: the analyzer already knew the fact, and spelled it in a dialect nothing reads

`src/ast/cross-language-evidence.ts:51` defines the bridge as *"a native boundary an analyzer declared
(`metadata.ffi = 1`)"*, and `parallel-indexer.ts:4091,4139` gate on exactly
`json_extract(metadata,'$.ffi') = 1`.

**`real-julia-analyzer.ts` declared the same fact three other ways and never wrote `ffi`:**

```ts
{ juliaSpecific: true, isForeignCall: true, foreignSymbol: foreign.symbol,
  foreignLibrary: foreign.library, via: "ccall" }
```

**So the mapper read 400 correct `ccall` rows and saw nothing.** Now:

```ts
{ juliaSpecific: true, isForeignCall: true, ffi: 1, foreignSymbol: …, foreignLibrary: …, via: "ccall" }
```

**The other keys are KEPT** — `foreignSymbol`/`foreignLibrary` name which C symbol and library, which a bare
`ffi: 1` cannot express. The new key is additive; nothing that read the old keys breaks.

```
before:  rows carrying metadata.ffi in the store, 120-file draw:  0
after:   rows carrying metadata.ffi in the store, 120-file draw:  1,170
         metadata keys now:  evidenceClass, ffi, foreignLibrary, foreignSymbol,
                             isForeignCall, juliaSpecific, via
         confidence on those rows: 1  (unchanged — a syntactic fact of a written call)
```

**Same class as the `__sfcLang` delegate-spelling fix pass 2 landed:** *a fact published in a dialect its only
consumer does not speak is a fact that does not travel.* **julia is now the second POSITIVE cross-language result
of the wave**, after svelte.

## ★ THE INSTRUMENT THAT MEASURED IT PRINTED A HARDCODED VERDICT

The lane's own `julia3-crosslanguage-census.ts:289` read:

```ts
console.log("VERDICT — measured, not projected:")
console.log(`  cross-language rows this arm COULD contribute: 0`)
```

**The `0` is a string literal.** It was a transcription of the state *before* the fix, and it went stale the
moment the analyzer changed — **on the re-run, the census's own armB printed `foreign-with-ffi=1170` on the line
immediately below a verdict still claiming `0`.**

**The output contradicted itself in adjacent lines, and the header said "measured, not projected".** That is the
precise defect class this campaign has spent four waves finding **in analyzers** — a constant wearing the label of
a measurement — **sitting in the instrument that judges them.** The Lead found it only because the fix was
supposed to move the number and the header did not move.

**Fixed:** the verdict now reads `report.armB_symbols.anyForeignRowCarryingFfi`, the same field printed one line
above, so the two cannot disagree. Re-run confirms `COULD contribute: 1170`.

**The transferable rule, and it is the sharpest of the wave:**
> **A verdict must be COMPUTED FROM the evidence printed beside it, never typed in beside it.**

## WHAT WAS PROVEN, AND WHAT WAS **NOT**

**Proven, at the emission site:** the rows now carry `ffi: 1` with the C symbol and library, unchanged confidence,
on a 120-file draw of real corpus (`base/asyncevent.jl`, `base/array.jl`).

**NOT proven — and I will not claim it:** that these rows become `is_cross_language = 1` **in the store**.
The mapper's `ffi` arm additionally requires **`target_symbol_id IS NOT NULL`** — both endpoints must be in-project
symbols — and a `ccall` into `libuv` names a C function that **is not in the corpus**, so its `target_symbol_id`
is NULL by construction. **Whether the 1,170 rows satisfy that join is unmeasured.**

**Why I stopped:** the end-to-end probe needs an index lock under `$HOME/.bb/projects/`, which the file sandbox
refuses (`Read-only file system`) and which I will not escalate outside the workspace for a probe. **The right
next step is a bounded run through the real `bb index` path on a corpus repo, not a scratch harness.**

**So the honest state of julia cross-language is: the SPELLING defect is fixed and measured; the STORE outcome is
not measured, and the `target_symbol_id` requirement is the likely reason it may still read zero.** Recorded at
the mapper's own line so the next reader starts there rather than at the analyzer.
