# julia pass 2 — the truth oracles, and the rate behind the 4 MISSING rows

Measured at HEAD `2b96ac9ed`, 2026-12-02, by the julia lane's second pass.
Corpus: `/home/ishaq2321/bb_tests/repositories/julia` (941 tracked `.jl`), `DataFrames.jl` (73).

## 0. THE CORRECT DIFFERENTIAL INVOCATION

`--lang` takes its value as a **separate argv token**, never `--lang=julia`:

```
BB_CORPUS_ROOT=/home/ishaq2321/bb_tests/repositories \
  npx tsx script/m14/differential.ts --lang julia --repo julia --sample 40
```

Measured output, byte-identical to the Lead's:

```
[julia] julia: files=40 tree-truth=3801 file-level-label-target-covered=3797 (99.9%)
        MISSING=4 | analyzer-edges=3719 unexplained=1 (0%) heuristic=0
        hash=ecef1a0f0244ce6f | unexplained-by-label: calls=1
```

## 1. CORRECTION TO THE PASS-2 GAP FILE: julia ALREADY HAD NINE REGISTERED ORACLES

`WAVE4-PASS2-GAPS-MEASURED.md` GAP 1 states **"julia: NONE"**. That is a **wrong query**, not a
missing oracle. `grep 'deriveJulia' script/m14/differential.ts` at the gaps file's own commit
`2b96ac9ed` returns **16 lines**, and the truth block at `differential.ts:26667-26745` registers
**nine** derivations:

```
deriveJuliaContainsTruth        deriveJuliaExtendsTruth     deriveJuliaInstantiatesTruth
deriveJuliaCallsTruth           deriveJuliaUsesTruth        deriveJuliaReferencesTruth
deriveJuliaImportsTruth         deriveJuliaExportsTruth     deriveJuliaOverridesTruth
```

all imported from `script/m14/oracles/julia-*.ts`, and all admitted to the compared set at
`differential.ts:27463-27478`. **The oracles are imported, so a grep for `function deriveJulia`
finds nothing** — this is the campaign's fifth wrong-query error, and it is the Lead's again.

## 2. THE FOUR MISSING ROWS ARE ORACLE DEFECTS, NOT ANALYZER DEFECTS

MISSING is the **truth → analyzer** direction: the row was derived by an oracle and the analyzer
refused it. Each was traced to its source line and to the oracle that emits it.

| row | oracle | source line | verdict |
| --- | --- | --- | --- |
| `calls -> missing` | `julia-calls` | `test/missing.jl:633` `@test_throws "MethodError: objects of type Missing are not callable" missing(1)` | **ORACLE FALSE POSITIVE.** `missing` is in the analyzer's `IMPLICIT_OR_CONSTANT` set (`real-julia-analyzer.ts:187`). The line is a test asserting `missing` is **not callable** — the fixture's own text says so. The oracle reads a call expression whose callee is a constant. |
| `contains $(gensym()) -> MyAbstractParent` | `julia-contains` | `stdlib/InteractiveUtils/test/runtests.jl:1197-1200` inside `@eval module $(gensym())` | **ORACLE FALSE POSITIVE.** The module's name is an **interpolation**, not an identifier. `declaredName` falls through to raw child text. |
| `uses -> :\n    6` | `julia-refs` | `JuliaLowering/test/generators_ir.jl` | **ORACLE FALSE POSITIVE.** The file is a *snapshot dump with embedded IR listings*; `:` + newline + a line number is not a name. `pathText` returns raw text. |
| `uses -> :\n30` | `julia-refs` | same file | same |

**Direction matters and the Lead's brief had it inverted.** These are not "the analyzer emitting
rows with empty and garbage targets" — the analyzer emits **none** of them. They are the **oracles**
fabricating names, which is the failure mode a lane-owned oracle is most exposed to and the reason
a truth row is not automatically a fact.

Two of the four are the **same corpus shape** (`generators_ir.jl` is not ordinary Julia source) and
two are the **same oracle bug** (raw node text used where an identifier is required).

## 3. THE RATE — measured on a bounded arm, not projected

`npx tsx .lead-probe/julia-rate.ts` walks **80 of the 941 tracked files** and tests every truth row's
target (and every non-empty `from`) against a Julia-name grammar. A **300-file arm was run first and
was OOM-killed** (1.8 GB free, 10+ agents); the 80-file arm is the largest that completed.

```
files=80 of 941 tracked .jl
label              rows  badTarget  badSource   rate
calls              6979         24          0   0.344%
uses               3227          5          0   0.155%
references         2208         28          0   1.268%
contains           1606          4          0   0.249%
instantiates        340          0          0   0.000%
extends             177          0          1   0.565%
imports             129         30          0  23.256%
exports              22          0          0   0.000%
overrides             1          0          0   0.000%
TOTAL             14689         91          1   0.626%
```

**`from: ""` is BY DESIGN** for `calls`/`uses`/`references`: the comparator matches those on
`label|target` only, so an empty source is not a row with no source. Counting it as garbage is what
made the Lead's sample read as "empty source" on a `calls` row that is, in fact, a **legitimate
edge to a real call**. The `badSource` column here is therefore near-empty by construction and the
`extends` row is the only real one.

**THE OUTLIER IS `imports` AT 23.3%,** and it is one bug with one spelling:

```
  12x  ".Compiler"     5x ".Inner"     2x ".Core"     1x each: .EA .EscapeAnalysis .EAUtils
                                                            .ReExportBitCast .CC .MiniCassette
                                                            .ExportMutableGlobal .RMWGlobalImportSource
                                                            .B58257 .TrimVerifier .JuliaSyntax
```

`using .Core: SimpleVector, CodeInfo` (`Compiler/src/bindinginvalidations.jl:8`) — a **relative**
module path. The oracle publishes the leading `.` as part of the name; the analyzer publishes
`Core`. **This is a name-spelling disagreement between the two, and it is the one place the
`imports` audit is measuring the instrument rather than the analyzer.** At 23.3% it is 2 orders of
magnitude above every other label and it is a single `stripPrefix('.')` from being correct.

## 4. THE ONE UNEXPLAINED `calls` ROW

`unexplained=1`, by label `calls=1`. The harness prints MISSING samples but not UNEXPLAINED
samples, so this row is **not yet attributed** — recorded here as an open measurement rather than
guessed at. Both directions matter and this one is the analyzer claiming an edge the tree does not
derive.

## 5. WHAT THIS UNIT DELIVERS

- **The correct invocation**, written down so the next reader does not repeat the `--lang=` error.
- **The gap file's GAP 1 corrected**: julia had nine registered oracles; the claim "NONE" was a
  `function`-declaration grep over an `import`ed symbol.
- **The four MISSING rows re-attributed from analyzer defects to oracle defects**, each pinned to
  its source line and its emitting oracle, with the analyzer's own constant set as the evidence.
- **A measured rate**, 0.626% over 14,689 truth rows on 80 files, with `imports` isolated at 23.3%
  and named as the one label whose audit is currently measuring the instrument.
