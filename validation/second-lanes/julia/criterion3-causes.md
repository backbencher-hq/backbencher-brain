# julia criterion 3 — the GAP census, and what is (and is not) explained (2026-12-15)

**Verdict: criterion 3 is NOT MET.** The GAP census closes — GAP 14,321 = 10,447 symbol-scoped +
3,874 file-level, causes sum to 14,321 — but **7,855 rows (54.9%) are `unexplained`**. Criterion 3
asks that UNEXPLAINED = 0 or that every remaining row carries a named policy with committed
evidence. 7,855 rows carry no causal name from the census, and this file does not claim to have named
them. It records what the store and source do say about the largest classes so the next round starts
from evidence rather than a guess.

## The census on the live store

Store: `.tmp-julia/projects/1367a55298f0f06802ee7d4d2c39fdc7483318a0/brain.db` (886 MB, mtime
`2026-12-15 11:16:51`; 3,117 files; 1,970 julia; 76,461 symbols; 272,269 relationships;
`status: partial`; `quick_check: ok`).

```
npx tsx validation/second-lanes/julia/p1-census.ts <store> julia
  GAP population 14321 (symbol-scoped 10447 + file-level 3874) -> CLOSES
  causes sum to 14321 -> CLOSES
  excluded from this lane: 533 file-level rows whose path is another language,
    0 dead-end rows with no path in the id, 0 whose path is in NO brain_file row
```

Artifact: `validation/second-lanes/julia/p1-census-rerun.txt` (exit 0).

### Assigned causes

| cause | rows | share |
|---|---:|---:|
| **`unexplained`** | **7,855** | **54.9%** |
| `member-of-receiver` | 3,771 | 26.3% |
| `foreign-c-symbol` | 1,526 | 10.7% |
| `module-qualified-reference` | 588 | 4.1% |
| `macro-call` | 257 | 1.8% |
| `supertype-outside-project` | 238 | 1.7% |
| `type-parameter` | 81 | 0.6% |
| `owner-member-key-unbound` | 5 | 0.0% |
| **total** | **14,321** | |

Named causes sum to 6,466; the unexplained remainder is **7,855**. (The census's first-match rule
puts `member-of-receiver` etc. first; a row with a stronger discriminator never reaches
`unexplained`.)

### GAP composition

By relationship type: calls 5,344 · references 4,326 · uses 3,771 · extends 319 · exports 277 ·
decorates 181 · imports 98 · contains 5.

By metadata discriminator: `<none>` 7,652 · `isFieldRead` 3,771 · `isForeignCall` 1,456 ·
`isImport,importForm` 490 · `isQualifiedReference` 446 · `isMacroCall` 257 · `isExternal,importForm`
98 · `isWhereBound` 81 · `isForeignCall,ffi` 70.

## The unexplained population: 7,855

Re-derived by `validation/second-lanes/julia/c3-unexplained-probe.ts` under the census's own
first-match rule: **7,855** (`c3-unexplained-probe.out.txt`). By shape
(`c3-shapes-probe.out.txt`):

| shape | rows |
|---|---:|
| sym \| references \| isTypeReference | 3,174 |
| sym \| calls \| `<none>` | 2,300 |
| file \| calls \| `<none>` | 1,238 |
| sym \| references \| isQualifiedReference | 227 |
| file \| references \| isQualifiedReference | 219 |
| file \| references \| isTypeReference | 216 |
| sym \| exports \| exportForm,declaresNothing | 181 |
| sym \| decorates \| decoratorName,decoratedKind,isMacroDecorator | 181 |
| file \| exports \| exportForm,declaresNothing | 96 |
| file \| calls \| isBroadcastCall | 12 |
| sym \| calls \| isBroadcastCall | 11 |
| **total** | **7,855** |

Metadata keys present across the 7,855 (census probe): `juliaSpecific` 7,855; `evidenceClass` 7,674;
`isTypeReference` 3,390; `isQualifiedReference` 446; `exportForm` 277; `declaresNothing` 277;
`decoratorName` 181; `decoratedKind` 181; `isMacroDecorator` 181; `isBroadcastCall` 23;
`isTypeConstruction` 0.

### The decisive negative: 0 of 7,855 target names resolve or even exist in the store

`c3-target-existence-probe.ts` (`c3-target-existence-probe.out.txt`) checked every unexplained row's
`target_external` against the store:

- exact `brain_symbol.name` match: **0 of 7,855**
- leaf-name match: **0 of 7,855**
- `qualified_name` match: **0**
- plain calls (3,538 rows) whose exact target name is in `brain_symbol.name`: **0 of 3,538**
- also checked independently against all 10,447 symbol-scoped GAP rows: **0** exact-name matches.

So no unexplained row names a declaration this lane published anywhere. Whatever class it is
(builtin, external, runtime-generated, test-local, or an analyzer emission gap), it is not a
resolvable in-store symbol that a naive resolver could bind.

### Evidence-backed subclasses (not a complete assignment)

These counts are measured facts about subsets of the 7,855. They are **evidence about mechanisms**,
not a partition that sums to 7,855 and not a licence to call criterion 3 met.

**1. Kernel / primitive / `Base` type names — 1,903 rows.** Targets whose leaf is one of julia's
kernel/primitive/base type names: `AbstractString` 884, `Vararg` 369, `Any` 345, `DataType` 169,
`TypeEgal` 30, `GenericMemory` 30, `TypeName` 19, `TypeEq` 18, `AnyType` 12, `DenseArray` 9,
`AddrSpace` 3. Many of these types are declared **only in C or commented out in `boot.jl`**:
`julia/base/boot.jl` has `#abstract type Any <: Any end`, `#struct TypeEq`, `#abstract type Vararg{T} end`,
`#abstract type AbstractArray{T,N} end`, `#abstract type DenseArray{T,N} <: AbstractArray{T,N} end`,
`#abstract type Ref{T} end`, `#primitive type Ptr{T} <: Ref{T} {32|64} end`, `#primitive type Bool <: Integer 8 end`
— the file says "commented-out definitions are implemented in C". `AbstractString` has **no
declaration anywhere in the staged corpus** (grep over `.tmp-julia-stage` → 0) while
`julia/base/exports.jl:18` re-exports it. In the live store: `AbstractString` 0 symbols, `Vararg` 0,
`Any` 0, `DataType` 0, `MethodInstance` 0, `DenseArray` 0.

**2. Runtime-generated symbols absent from `brain_symbol` — 57 rows target 7 names.** The
store has **0** symbols named `maximum!`, `minimum!`, `extrema!`, `redirect_stdio`, `redirect_stderr`,
`redirect_stdout`, `redirect_stdin`. Each is created at runtime by generated code:
- `julia/base/reducedim.jl:990-1012` generates `maximum!`/`minimum!`/`extrema!` in a
  `for (fname, op) in (...)` loop with `@eval`.
- `julia/base/stream.jl:1930-1937`: `for (f, writable, unix_fd) in ((:redirect_stdin, …), (:redirect_stdout, …), (:redirect_stderr, …)); @eval const ($f) = RedirectStdStream($unix_fd, $writable); end` — `redirect_stdio` is a macro-generated name; the store's symbols in `stream.jl` jump from `_redirect_io_global` (line 1957) to `resolve` (line 2118), with none of the generated names published.
- `julia/base/stream.jl:2052/2110` defines `redirect_stdio(...)`; the store has 0 symbols for it.

**3. 358 zero-symbol files carry 311 of the unexplained rows.** `brain_file` has 358 julia files
with no `brain_symbol` row at all (e.g. `base/exports.jl`, `base/public.jl`, `test/checked.jl`,
`test/bitset.jl`, `test/filesystem.jl`, `test/combinatorics.jl`), and 311 unexplained rows live in
those files (`file` population). `julia/base/exports.jl` itself has 0 symbols; it contains only two
export statements (lines 4 and 42) and yields 294 store rows from them (line 4: 120, line 42: 173,
line 3: 1); the store-wide base/stdlib export vocabulary read from store `exports` rows is 1,398
names. `julia/test/checked.jl` (391 lines of `@testset` calls) has 0 symbols.

**4. Plain calls: 3,538 rows** (`sym|calls|<none>` 2,300 + `file|calls|<none>` 1,238), split by
`c3-plain-calls-probe.ts` (`c3-plain-calls-probe.out.txt`): qualified 1,211, bare 2,327.
Buckets: `call-unclassified` 1,765 · `call-qualified-elsewhere` 1,115 · `call-base-export-vocab`
379 · `call-src-line-binding` 156 · `call-enclosing-symbol-binding` 123. Bare targets not in the
base/stdlib export vocabulary: 1,929 rows over 883 distinct names; the 40 most frequent are
`cglobal` 57, `has_free_typevars` 47, `StableRNG` 35, `Not` 29, `testdigraphs` 24, `redirect_stderr`
19, `llvmcall` 19, `redirect_stdout` 19, `SHA1` 18, `All` 18, `Hermitian` 18, `BenchmarkGroup` 18,
`Symmetric` 17, `categorical` 15, `/` 14, `cpu_device` 14, `PooledArray` 14, `uweights` 14,
`columnindex` 14, `memoryrefset!` 13, `gpu_device` 13, `memoryrefget` 12, `AutoZygote` 12,
`ByRow` 12, `PriorityQueue` 12, `Between` 11, `filepath2uri` 11, `checksquare` 11,
`memoryrefoffset` 10, `remotecall_fetch` 10, `zext_int` 10, `sext_int` 10, `CategoricalArray` 10,
`memoryrefnew` 9, `this` 9, `missings` 9, `Transpose` 9, `myid` 8, `Tf` 8, `W` 8.

**5. The missing-stdlib (upstream sparse checkout) class.** The upstream julia checkout is a
`*.jl` sparse checkout (`git sparse-checkout list` → `*.jl`), so 16 stdlib entries exist only as
`<Name>.version` files and were never materialized: `LinearAlgebra`, `Statistics`, `SparseArrays`,
`Distributed`, `Downloads`, `StyledStrings`, `ArgTools`, `DelimitedFiles`, `LazyArtifacts`,
`NetworkOptions`, `SHA`, `SuiteSparse`, `Tar`, `Pkg`, `LibCURL`, `JuliaSyntaxHighlighting` (a
separate `Pkg.jl` repository is staged, so the `Pkg` stdlib in-checkout is absent but the Pkg.jl
package is present). The staging root faithfully carries the same 46 `stdlib/` entries and the same
absence. Top absent call names include `Hermitian` 33, `Symmetric` 29, `checksquare` 11,
`columnindex` 14, `remotecall_fetch` 10, `myid` 8 — LinearAlgebra/Statistics/Distributed exports.
This is an upstream corpus limitation, not a staging bug; the store has 0 symbols matching
`LinearAlgebra`. The staged other packages do reference these stdlibs (e.g. `Flux.jl`, `GLM.jl`,
`DataFrames.jl`), which is why the names surface as unresolved in the store.

**6. Local-binding / test-local classes.** `increment = Fix1(+, 1)` in
`julia/test/functional.jl:249` is a local assignment inside `function test_fix1`, called at lines
250–253; the analyzer's binding collector (`real-julia-analyzer.ts` ~760–800) collects
`signature`/`assignment` parameters but this row is `calls|none`, so it landed `unexplained`.
`julia/test/generic_map_tests.jl:15` `for` loop locals (`arg_typ`, `typ`) are of the same shape.
The store has 1,038 rows marked `localBinding` (all unresolved, all by-design `terminal-local-binding`
if labelled; here they are not marked). These are analyzer emission gaps, not external claims.

**7. Exports / decorates shapes.** 277 `exports|exportForm,declaresNothing` rows (181 sym + 96
file) name things like `DepC`, `DiffC`, `Any`, `TypeEq`, `DataType`, `Vararg`, `DenseArray`,
`GenericMemory` — `@eval`-generated deprecation exports in `test/deprecation_exec.jl` and the
`export Core, Any, TypeEq, …` list in `base/exports.jl`; none has a store declaration (e.g. `DepC`
0 symbols). 181 `decorates|decoratorName,decoratedKind,isMacroDecorator` rows target macro
decorators (`everywhere`, `@inline`, …) emitted as `decorates` edges with no declaration.

## Why this is NOT criterion 3

- The census *closes* arithmetically (causes sum to GAP), but the criterion requires **every row
  named**. 7,855 rows are named `unexplained`, which is not a cause.
- The subclasses above are partial evidence. They overlap (a `runtime-generated` call may sit in a
  zero-symbol file; a type reference may also be qualified), and they have not been turned into a
  first-match classifier in `p1-census.ts`. Turning them into causes would require assigning each of
  the 7,855 to exactly one named mechanism with committed evidence — for example: a
  `julia-builtin-type` / `julia-runtime-generated` / `upstream-sparse-checkout-absent` /
  `local-binding-unmarked` / `macro-generated-export` vocabulary — and re-running the census. That
  work has not been done here and is not claimed.
- Accordingly the lane records **criterion 3 NOT MET** with the exact residual **7,855**, and leaves
  the lead's `DONE-AUDIT.md` (`❌ 7,855`) as the current ruling.

## Store / corpus reconciliation notes

- **1,985** `.jl` files are on disk in `.tmp-julia-stage`; **1,970** julia files are in `brain_file`;
  the 15-file gap is admitted-but-not-indexed `*/deps/*` / `*/bin/*` test projects under
  `Pkg.jl/test/test_packages/*/deps/build.jl` and `julia/test/project/{deps,bin}/*` (the indexer's
  default skip patterns include `/deps/` and `/bin/`; the store has 0 rows for `*/deps/*`).
- `census.json` admitted **1,985** files; `p1-census-rerun.txt` analysed **1,985 of 1,985** admitted
  files. The census uses the corpus census (all 1,985), while the store holds 1,970 — the 15
  `deps`/`bin` files are the only difference and are declared, not silent.
- `p1-census.ts` excludes file-level rows whose path another language owns: **533** (live count;
  an earlier `p0-store-baseline.txt` said 651, which was the pre-JD-C6 store and is superseded).
- Store metadata is `partial` with recorded indexing errors: one css parse timeout (Documenter theme),
  two toml worker crashes (`Pkg.jl` test packages), and post-processing enrichment/health/integrity/
  contentFts failures. The julia file population (1,970) and `quick_check` are intact; those errors
  are in non-julia file types or post-processing phases and are disclosed, not hidden.

## Reproduce

```bash
DB=.tmp-julia/projects/1367a55298f0f06802ee7d4d2c39fdc7483318a0/brain.db
npx tsx validation/second-lanes/julia/p1-census.ts "$DB" julia > p1-census-rerun.txt
npx tsx validation/second-lanes/julia/c3-unexplained-probe.ts "$DB" "$PWD/.tmp-julia-stage"
npx tsx validation/second-lanes/julia/c3-shapes-probe.ts "$DB"
npx tsx validation/second-lanes/julia/c3-target-existence-probe.ts "$DB"
npx tsx validation/second-lanes/julia/c3-plain-calls-probe.ts "$DB" "$PWD/.tmp-julia-stage"
```

The four probes are investigative and read only the store and staged source; their outputs are
committed beside them as `c3-*.out.txt`.
