# julia criterion 2 — the five residual-policy rows (2026-12-15)

Criterion 2 ("COVERAGE printed, every excluded file reasoned" — RAW and net-of-external ratios
on one line) is **MET** on the live store, with one disclosed taxonomy shortfall: the store holds
**5** unresolved rows that carry a named `bindingPolicy` the canonical taxonomy does **not**
classify. They are `residualPolicy` in the denominator instrument, not `by_design`, not `external`
and not `GAP`.

## The live criterion-2 numbers (all re-run 2026-12-15 on the store of record)

Store: `.tmp-julia/projects/1367a55298f0f06802ee7d4d2c39fdc7483318a0/brain.db`
(886 MB, mtime `2026-12-15 11:16:51`, `status: partial`, 3,117 files indexed of 3,117,
76,461 symbols, 272,269 relationships, `quick_check: ok`).

```
edges 242,181 = resolved 171,216 + external 4,718 + by_design 51,921 + residual-policy 5 + GAP 14,321
coverage 70.7% RAW (denominator 242,181) · 72.1% net of external (denominator 237,463, 4,718 set aside)
contract: closes   cross-check: agrees
```

`validation/second-lanes/julia/denominator-rerun.txt` carries the run; the lead's sweep
(`validation/second-lanes/DENOMINATOR-SWEEP-2026-12-15.txt`) prints the same partition.

**External rows, all reasoned:** `validation/second-lanes/julia/c2-reason-check-rerun.txt` and the
lead's `C2-REASON-CHECK-SWEEP-2026-12-15.txt` both print
`external 4,718, extWithReason 4,718`. The reasons are two, both non-empty:

| reason | rows |
|---|---:|
| `julia-builtin-intrinsic` | 4,321 |
| `claimed-key-promoted` | 397 |

The store holds **4,887** `julia-builtin-intrinsic` rows in total: 4,077 symbol-scoped with a NULL
target, 244 file-level with a NULL target (= **4,321** unresolved, all counted in the criterion-2
external column), plus 409 symbol-bound and 157 file-bound rows whose targets were restored by the
`strict-absent` contradiction path. The criterion-2 instrument counts only unresolved external rows,
so the external column is **4,321** builtin + **397** `claimed-key-promoted` = **4,718**.

**By-design rows, all with a policy:** `by_design 51,921, bdWithPolicy 51,921` — every one carries
a `bindingPolicy` from the canonical taxonomy. The live distribution of julia unresolved
non-external rows by policy is:

| policy | rows |
|---|---:|
| `<none>` (GAP) | 14,321 |
| `refused-r1-bare-leaf-unscoped` | 41,719 |
| `refused-non-code-target-language` | 4,253 |
| `refused-production-to-test-declaration` | 2,956 |
| `refused-cross-language-leaf` | 1,745 |
| `terminal-local-binding` | 734 |
| `refused-reflexive-edge` | 468 |
| `refused-cross-file-contains` | 43 |
| `calls-in-command-substitution-to-variable` | 5 |
| `refused-bare-module-name-import` | 3 |

by-design = 41,719 + 4,253 + 2,956 + 1,745 + 734 + 468 + 43 + 3 = **51,921**.
residual-policy = the `calls-in-command-substitution-to-variable` rows whose target is NULL and which
carry no external claim = **5**. (The other 64 rows with this policy carry `isExternalTarget: true`
plus `externalReason: julia-builtin-intrinsic`, so they classify as `external`, not residual.)

## The five residual rows

All five are `calls` rows. Each carries `bindingPolicy:
"calls-in-command-substitution-to-variable"` and a `refusalEvidence` string, and all five have
`target_symbol_id IS NULL`:

```
1367a55298f0f06802ee7d4d2c39fdc7483318a0:julia/stdlib/Random/src/DSFMT.jl:dsfmt_jump:193:CharPoly:calls:194
1367a55298f0f06802ee7d4d2c39fdc7483318a0:Documenter.jl/src/DocMeta.jl:initdocmeta!:44:METATYPE:calls:47
1367a55298f0f06802ee7d4d2c39fdc7483318a0:StaticArrays.jl/src/SHermitianCompact.jl:_hermitian_compact_indices:99:tuple:calls:114
1367a55298f0f06802ee7d4d2c39fdc7483318a0:StaticArrays.jl/src/lu.jl:tailindices:201:tuple:calls:202
1367a55298f0f06802ee7d4d2c39fdc7483318a0:Documenter.jl/src/utilities/JSDependencies.jl:RequireJS:93:typeof:calls:94
```

### Why they are residual, and the actual cause — the rule fired on Julia string interpolation

The policy string is written by `src/ast/bash-command-substitution-refusal.ts` (`WITHDRAWN_REASON`,
line 55) and applied by `applyBashCommandSubstitutionRefusal`, which is wired unconditionally into
`src/ast/parallel-indexer.ts:12544`. The rule's premise is sound for bash: a name inside `$( ... )`
or backticks in a **shell** line is executed as a command, so a `calls` row bound to a shell
`variable`/`constant` is provably wrong. But the pass is language-agnostic (`WHERE r.project_id = ?
AND r.relationship_type = 'calls' AND ts.symbol_type IN ('variable', 'constant')`), and Julia uses
`$( ... )` for **string interpolation**, not command substitution.

Every one of the five rows is that shape — Julia interpolation inside a string or a quoted AST
expression, calling a real `Base` function or constant:

| row | source line |
|---|---|
| `CharPoly` | `julia/stdlib/Random/src/DSFMT.jl:194` — `degree(CharPoly())` inside `"… $(degree(CharPoly())) …"` |
| `METATYPE` | `Documenter.jl/src/DocMeta.jl:47` — `Core.eval(m, :(… $(METATYPE())))` (quoted expression, not a string) |
| `tuple` | `StaticArrays.jl/src/SHermitianCompact.jl:114` — `return $(tuple(indexmat...))` inside a quoted block |
| `tuple` | `StaticArrays.jl/src/lu.jl:202` — `:(SVector{$(M-1),Int}($(tuple(2:M...))))` |
| `typeof` | `Documenter.jl/src/utilities/JSDependencies.jl:94` — `"… $(typeof.(libraries))"` |

The withdrawal did **not** remove a true binding by accident in the sense of the bash rule: in each
case the analyzer had bound (or would have bound) the call to an in-file `const`/`variable` symbol
(`CharPoly` at `DSFMT.jl:165`, `METATYPE` at `DocMeta.jl:29`, a `const tuple` in
`REPL/test/replcompletions.jl:150` — a *different file* — and a `const typeof` in
`julia/test/syntax.jl:3482`), and the pass withdrew the target. All five now have
`target_symbol_id IS NULL` and are `residualPolicy` (the fifth, `typeof`, also carries
`isBroadcastCall: true`); none of them is counted in GAP, because `gapSql()` requires the policy to
be absent and the policy is present.

So the honest reading is two-sided and both halves are measured:

1. **Taxonomy gap:** `calls-in-command-substitution-to-variable` is registered nowhere in
   `src/ast/binding-policy-taxonomy.ts`. Store-wide, two policy strings are unregistered by
   `unregisteredPolicySql()`: `calls-in-command-substitution-to-variable` (69 rows) and
   `bound-structural-referent` (24 rows). The denominator instrument therefore classifies these 5
   julia rows (and any other non-external row with the policy) as `residualPolicy`s — a bucket the
   PLAN's contract did not originally carry. That is why the partition line has a `+ 5` term at all.
2. **Cross-language false refusal:** because the pass is not restricted to shell files, it fired on
   Julia's `$(...)` interpolation and withdrew four/five genuine Julia `calls` rows. The right fix is
   in shared code (`src/ast/`, outside this lane's write scope): either gate the pass to shell
   languages, or register the policy in the taxonomy as a by-design `withdrawn-`/`refused-` family
   that names the language precondition. This lane does **not** edit `src/` and does not paper over
   it by reclassifying the rows in the census.

Store-wide the pass wrote the policy on 69 rows, all of them julia (`by language: { julia: 69 }`);
64 of the 69 carry `isExternalTarget: true` + `externalReason: julia-builtin-intrinsic` and thus
classify as external; the remaining 5 are the residual rows above. That is also why the lead's
`DONE-AUDIT.md` (lines 88–89) names this as "a taxonomy gap" for julia.

## What is NOT claimed

- No claim that the 5 rows are by-design: 4 of the 5 are reopened `calls` rows created by a
  bash-only rule firing on Julia, and the taxonomy does not yet name them.
- No claim that the taxonomy gap is fixed: it is a finding reported to the lead and to the owner of
  `src/ast/binding-policy-taxonomy.ts` / `src/ast/parallel-indexer.ts` (outside this lane's scope).
- No edit to `src/**`, `script/**`, or another lane's files.

## Reproduce

```bash
DB=.tmp-julia/projects/1367a55298f0f06802ee7d4d2c39fdc7483318a0/brain.db
npx tsx validation/second-lanes/instrument/denominator.ts "$DB" julia
npx tsx validation/second-lanes/instrument/c2-reason-check.mts
npx tsx validation/second-lanes/julia/p1-census.ts "$DB" julia
```

The `denominator.ts` line is the source of `residual-policy 5`; `c2-reason-check.mts` prints the
matching `"residual":5` on the `julia` row; `p1-census.ts` reads `gapSql()` so the 5 policy-carrying
rows are outside its GAP population (the GAP is 14,321 and does not include them).
