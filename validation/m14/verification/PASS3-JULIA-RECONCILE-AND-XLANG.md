# julia pass 3 — the residual column is nearly EXACT, and cross-language is a near-miss with the data already present

## 1. `otherUnresolved` decomposed, per type — inflation is 1.01x, the best of the four lanes

```
type             edges resolved ambig ext  otherUnres  =  unresolved  bindOK  bindFAIL  cause  REAL  inflated
calls            6,007    1,820  1,445   0       2,742   =     2,709      33        0      0   2,709      +33
uses             1,308      528    144   0         636   =       636       0        0      0     636     exact
references       2,343      648    213   0       1,482   =     1,482       0        0      0   1,482     exact
contains           147      139      0   0           8   =         8       0        0      0       8     exact
imports            216       38      0 147          31   =        31       0        0      0      31     exact
instantiates        70       70      0   0           0   =         0       0        0      0       0     exact
exports             66       43     15   0           8   =         8       0        0      0       8     exact
decorates           51        0      0   0          51   =        51       0        0      0      51     exact
extends             44       20      1   0          23   =        23       0        0      0      23     exact
part_of             35        0      0   0          35   =        35       0        0      0      35     exact
```

**Total inflation 1.01x — only 33 rows of `bindOK` charged to the residual**, against svelte's **+3,681 of
14,834 (1.33x)** and solidity's **9,068 reported against 145 real (62x)**. **julia is the lane where the column
was almost honest by accident**, and that is worth stating precisely rather than rounding into the fleet pattern.

**The subsets behave as documented:** `_ambKind ⊂ ambiguous` and `_collRes ⊂ resolved` are strictly smaller than
their supersets in every type that has them (`calls` ambKind 213 of 1,445; `uses` 59 of 144; `references` 65 of
213; `exports` 7 of 15). **Every type's five buckets PARTITION its edges, `unclassed` is 0 by construction.**
`imports` is the one type with `external` 147 — a third of its rows name outside the corpus, which is correct for
a stdlib-heavy language.

## 2. ★ Cross-language — the analyzer DOES emit the foreign facts, and the seam does not map them

**The verdict number is zero, and the reason is a genuine near-miss rather than an absence.**

**What the analyzer already produces:** `ccall` / `@ccall` sites are emitted as ordinary `calls` rows carrying a
six-key foreign metadata set —

```
evidenceClass · foreignLibrary · foreignSymbol · isForeignCall · juliaSpecific · via
```

with samples like `allocatedinline -> jl_stored_inline` (`julia/base/array.jl:190`) and
`Timer -> uv_timer_start` (`julia/base/asyncevent.jl:142`). **400 rows on a 120-file draw target `ccall` itself**,
and the paired `foreignSymbol` rows name the C symbol.

**What the cross-language mapper looks for:** a row carrying **`metadata.ffi`**. It gets **0**, because the julia
analyzer spells the same fact three different ways (`foreignLibrary` / `foreignSymbol` / `isForeignCall`) and never
writes `ffi`. **So the data exists, is correct, and is invisible to the only consumer built to read it.**

**The census that proves it is not an absence:**
```
rows carrying isForeignCall:     400+
rows carrying metadata.ffi:        0
pyimport / PyCall / PythonCall:    0
part_of targets not ending .jl:    0
files whose TEXT contains ccall:   0   ← the seam cannot see text, only rows, and the rows are there
```

**A control proves the detector fires:** six planted cases — `ccall` / `@ccall` / `pyimport` / `PythonCall` /
`PythonCall.jl` / a plain julia call — **all six classified correctly**, so the zero is a measurement.

**Honest state: the seam is spelling-blind, not the analyzer.** The fix is a one-line bridge that reads
`isForeignCall`/`foreignSymbol` where it reads `ffi` — **not attempted here**, because it is a mapper change that
touches every lane's cross-language output and belongs to a unit of its own, exactly as the
`rel.confidence || 1.0` promotion does. **Recorded with the exact metadata key names so whoever takes it has the
contract, not a hint.**
