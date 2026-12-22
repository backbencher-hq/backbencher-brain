# C# — the blank row is gone: a measured store and a measured GAP (12,769 → 10,877)

Store: `.tmp-csharp-lane/bb-head/projects/7353af29b968e61ac89a659cc9bfdac11a6b75c5/brain.db`
Corpus: `.corpus2/newtonsoft` — Newtonsoft.Json, commit `52fa3aef1f2cadcd3a3f874251eddc98d3efbbaa`
(951 `.cs` files, 1,176 files total; a full clone, not a fragment)
Checker: `validation/csharp-lane/verify_csharp_whole_population.py` (pre-existing, reused)
New module: `src/ast/csharp-external-declaration.ts`, wired in `src/ast/parallel-indexer.ts`
Repo HEAD at measurement: `01c07086b`

## Why C# had no row

C# was the only language of the top 15 with no `brain.db` on disk, so the coverage table read
**NO STORE (declared, not measured)**. That is an absence of evidence, not a pass. The prior lane's
figure (`docs/index-integrity/axis-b-registry.json`, 0.0034% of 30,135 judged) was backed by a store
at `.tmp-cs-e2e/…` that was real but sat outside the `.tmp-<lang>-lane` convention every other lane
uses, so it never appeared in the census. It has been re-indexed from scratch through the shipped
binary into the conventional path and re-measured.

## The contract, C#-source rows only

`edges = resolved + external + by_design + GAP` — balances with **residual 0**.

| | edges | resolved | external | by-design | GAP |
|---|---:|---:|---:|---:|---:|
| **before** | 101,831 | 30,135 | **0** | 58,927 | **12,769** |
| **after** | 101,831 | 30,135 | **1,892** | 58,927 | **10,877** |
| Δ | 0 | **0** | **+1,892** | 0 | **−1,892** |

`resolved` did not move by a single row, and that is structural rather than lucky: every statement
in the new pass is scoped `target_symbol_id IS NULL`, so a declared-external claim cannot re-point a
bound edge.

## Per kind, all four components (after the fix)

| kind | edges | resolved | external | by_design | GAP | % resolved |
|---|---:|---:|---:|---:|---:|---:|
| calls | 35,792 | 6,377 | 0 | 27,144 | 2,271 | 17.82% |
| references | 19,177 | 4,128 | **1,892** | 9,772 | **3,385** | 21.53% |
| uses | 15,904 | 4,172 | 0 | 10,367 | 1,365 | 26.23% |
| contains | 13,791 | 13,791 | 0 | 0 | 0 | **100.00%** |
| instantiates | 10,017 | 1,115 | 0 | 6,680 | 2,222 | 11.13% |
| decorates | 5,163 | 94 | 0 | 3,570 | 1,499 | 1.82% |
| overrides | 1,099 | 332 | 0 | 767 | 0 | 30.21% |
| extends | 727 | 88 | 0 | 587 | 52 | 12.10% |
| implements | 161 | 38 | 0 | 40 | 83 | 23.60% |

## What the measurement decided before any code was written

Every one of the 12,769 GAP rows was tested against the project key space:

| test | rows matching |
|---|---:|
| target is a project symbol's **name** | **0** |
| target is a project symbol's **qualified name** | **0** |
| target's **leaf** is a project symbol's name | **0** |
| dotted PREFIX of a project name | 3 — all `using` namespace paths, not symbols |

Not one row had a candidate inside the project. The resolver was not choosing between candidates and
picking wrong — it had nothing to pick. So no row is a missed resolution, and the only question a row
can be asked is whether it PROVES its target is outside the project.

## The defect this round fixed

`real-csharp-analyzer.ts` writes **no** `isExternalTarget` marker anywhere
(`grep -c isExternalTarget src/ast/real-csharp-analyzer.ts` → **0**) while ten or more sibling
analyzers do. So a row that IS a `using System.IO;` directive — the analyzer records this in the
row's own `metadata.isUsingDirective = 1` — sat in `INTERNAL_UNRESOLVED`, the column that means
"nobody has looked", when the analyzer had already said what the construct was.

## Why the claim is a language fact, not a heuristic

A C# `using` directive binds a **namespace** (or an alias target), never a declaration by leaf name.
So a using row whose path no project namespace declares — and which is not a PARENT of one — cannot
have a project target at any confidence. The parent test is load-bearing and costs rows: 179 are
refused because the project does partially occupy the space.

| class | rows | decision |
|---|---:|---|
| using-directive row, path outside the project namespace tree | **1,892** | **declared external** |
| `System.Runtime.Serialization` (parent of a project namespace) | 124 | **refused, ambiguous** |
| `System.Diagnostics` (parent of a project namespace) | 54 | **refused, ambiguous** |
| `System.Runtime` (parent of two project namespaces) | 1 | **refused, ambiguous** |
| non-using-directive bare member/type references | 10,698 | **left in the GAP** |

The 10,698 are left deliberately. Their externality depends on the file's using set **plus** the
assembly reference list, which this store does not model. Claiming them on "the file has a using
directive" would be a per-file blanket — the exact shape the Kotlin lane measured to be wrong.

## Falsified against corpus source, not against the store

The refutation a declared-external claim must survive is "the project ships it". Measured on the
corpus directly:

```
grep -rhoP '^\s*namespace\s+\K[A-Za-z_.]+' .corpus2/newtonsoft --include=*.cs | sort -u | grep '^System'
  System.Diagnostics.CodeAnalysis
  System.Runtime.CompilerServices
  System.Runtime.Serialization.Formatters
```

The project declares exactly three `System.*` namespaces. None of `System.IO`,
`System.Collections.Generic`, `System.Globalization`, `System.Reflection`, `Xunit` — the targets this
pass claims — is among them. The claim is true against the source.

## Correctness is unchanged

`verify_csharp_whole_population.py` before and after the fix, identical:

| | value |
|---|---:|
| examined, C#-source rows | 30,135 |
| decided | 29,709 |
| **WRONG** | **1** |
| wrong rate | **0.003%** |
| UNVERIFIABLE | 426 (1.41%) |

`extends` (88) and `implements` (38) remain UNVERIFIABLE by this instrument and are reported as
undecidable, never as clean. The single WRONG row is the known line-number off-by-one in
`Src/Newtonsoft.Json.Tests/FuzzRegressionTests.cs` (call on line 124, row cites 123) — a citation
defect, not a wrong-target defect.

## Limits, stated rather than smoothed

- One corpus (Newtonsoft.Json, 951 files). No overload resolution, no generics inference, no
  receiver static-type check.
- 10,698 GAP rows remain, and they are the honest residual — not a number this round moved.
- `by_design` 58,927 is dominated by `refused-r1-bare-leaf-unscoped` (57,152), a shared resolver
  decision, not a C#-specific one.
- The 4 derived phases (enrichment, health, integrity, contentFts) failed on one run because another
  lane rebuilt `dist/` mid-run; the phase list printed `✓` for all 11 on the completing run and the
  row counts above are read from the store, not from the status string.
