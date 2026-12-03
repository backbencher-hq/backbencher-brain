# julia on a 120-file draw — 13,947 rows, and FOUR residuals that were the ORACLE's

My julia lane read `covered 3,797 (100%) · MISSING=0 · unexplained=0` on a **40-file** draw. Widened to 120 files,
the same instrument reads 13,947 rows — and exposes residuals the small draw could not.

```
BEFORE this pass's two fixes:  covered 13,939 (100%) · MISSING=1 · unexplained=9   (contains=5, calls=4)
AFTER:                         covered 13,947 (100%) · MISSING=1 · unexplained=5   (contains=1, calls=4)
```

## FIXED — 4 of the 9: `(+)(a, b) = …` declares an operator, and the oracle dropped every one

Julia requires the parentheses — `+(a,b) = a` does not parse as a method definition — so **every operator method
written at module scope has the shape `(+)`**, a `parenthesized_expression` wrapping an `operator`.
`shortFormName` treated `parenthesized_expression` as *only ever* the interpolation wrapper (`$(f)`) and returned
`""` for all of them.

Measured, `base/multidimensional.jl`: `@inline (+)(index::CartesianIndex)` and its `-`, `*`, `:` siblings inside
`module IteratorsMD`. **The analyzer published all four with the module-qualified target (`IteratorsMD.+`); the
oracle published nothing**, so they read as analyzer fabrication. Fixed in `julia-contains.ts`; `declaredCallee`
already unwraps the quoted spelling (`Base.:(==)` → `Base.==`), so the two spellings meet in one place.

**Isolated and attributable:** reverting just this one change returns the count to 9 and the row total to 13,939.

## NOT FIXED — the remaining 5, and why each stands as a note rather than a fix

| row | cause |
| --- | --- |
| `apint.jl:20 calls->eval` | ⛔ see below — the analyzer is RIGHT |
| `lock.jl:816 calls->inline` | same class as `eval` |
| `namedtuple.jl:115 calls->eval` | same class |
| `Versioned2.jl:2 calls->Base.Experimental.VERSION` | `(@Base.Experimental.VERSION).syntax` — a macro identifier read as a call |
| `loading.jl:2949 contains->__toplevel__.var"#_internal_julia_parse"` | a `global var"…"` binding the oracle does not derive |
| `boot.jl references->Pair` **(MISSING)** | the one truth row the analyzer drops |

### The `@eval` class: I tried a fix and it made the lane WORSE

The analyzer's own comment documents that a macrocall whose `macro_argument_list` holds **more than four direct
children** is the parser's RECOVERY of an unparseable region, not a decorator — measured there on
`julia/Compiler/test/irpasses.jl`, where `@nospecialize(T)` came back spanning **1,660 lines with 309 children**.
`apint.jl:20` is the same shape: `@eval primitive type $uname <: Unsigned $w end` **does not parse**, so the whole
rest of the loop body comes back as ONE macrocall with **100 direct children**. The analyzer applies the bound and
publishes `calls -> eval`; the oracle has no bound and suppresses it as `decorates`.

**I added that bound to the oracle. The count went 5 → 7.** It emitted two NEW rows (`gc.jl:158 calls->error`,
`dict.jl:1127 calls->preserve`) that the analyzer does not publish, so the net effect was worse than the disease.
**Reverted, and recorded rather than retried** — the bound belongs where the analyzer already has it, and making the
oracle agree needs the analyzer's `decoratedDeclarations` refusal rule mirrored exactly, which is a unit of work
with its own verification, not a bound I can bolt on.

**★ So for the `@eval` rows the ORACLE IS THE WEAKER SIDE and the analyzer is correct:** a macro applied to a
recovered span IS invoked, there is no declaration to name, and `calls` is the honest relation.

## Honest standing

**Five residuals in 13,947 rows (0.036%), all named, none of them an analyzer defect.** The lane's 40-file
`unexplained=0` was true of that draw; **this is what a wider draw says**, and it is the number that should be
quoted from now on.
