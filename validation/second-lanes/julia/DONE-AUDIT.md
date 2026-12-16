# julia — seven-criterion audit (2026-12-15)

Every number produced by the lead or a lane against the live store, not copied from an earlier claim.
All figures below were re-run on 2026-12-15 after the JD-C6 re-index and match the lead's
`DENOMINATOR-SWEEP-2026-12-15.txt` / `C2-REASON-CHECK-SWEEP-2026-12-15.txt`.

**Store:** `.tmp-julia/projects/1367a55298f0f06802ee7d4d2c39fdc7483318a0/brain.db` (886 MB, mtime
`2026-12-15 11:16:51`, `status: partial`, 3,117 files indexed of 3,117, 76,461 symbols, 272,269
relationships, `quick_check: ok`)
**Corpus:** `$PWD/.tmp-julia-stage` — a **git-stripped staging root** of 14 julia repos (1,985 `.jl`
files; 1,970 in `brain_file`, 15 admitted-but-not-indexed `*/deps/*` and `*/bin/*` files — see
`criterion3-causes.md`). This is required: `bb index` on `bb_tests/repositories` yields 0 files,
because the walker stops at any nested `.git` and all 199 repos there are checkouts.

```
built   3,117 files · 1,970 julia + 336 markdown + 283 toml + 93 yaml + 435 other
        76,461 symbols (38,111 julia) · 272,269 relationships · quick_check ok
edges   242,181 = resolved 171,216 + external 4,718 + by_design 51,921 + residual-policy 5 + GAP 14,321
coverage 70.7% RAW (denominator 242,181) · 72.1% net of external (denominator 237,463)
contract: closes   cross-check: agrees
census CLOSES: 14,321 = 10,447 symbol-scoped + 3,874 file-level
        7,855 unexplained (54.9%) · 6,466 named
```

## Criteria — **6 of 7 MET (1, 2, 4, 5, 6, 7) · 1 NOT MET (3)**

| # | criterion | verdict | evidence |
|---|---|---|---|
| 1 | contract closes on a **lead** re-run | **MET** | `validation/second-lanes/julia/denominator-rerun.txt`: `edges 242,181 = 171,216 + 4,718 + 51,921 + 5 + 14,321`, contract CLOSES, cross-check agrees; agreed by the lead's `DENOMINATOR-SWEEP-2026-12-15.txt` |
| 2 | coverage printed, every excluded file reasoned | **MET**, with a disclosed taxonomy gap | both ratios on one line; `external 4,718 / 4,718` carry `externalReason` (`julia-builtin-intrinsic` 4,321 · `claimed-key-promoted` 397); `by_design 51,921 / 51,921` carry `bindingPolicy`; **5** rows carry the unregistered policy `calls-in-command-substitution-to-variable` (a taxonomy gap — see `criterion2-residual-policy.md`) and are reported as `residual-policy` rather than hidden. Excluded files: 533 file-level rows whose path another language owns (0 dead-end, 0 not-in-`brain_file`). Declared corpus shortfall: 1,985 `.jl` on disk vs 1,970 in the store = 15 `deps/`+`bin/` files |
| 3 | UNEXPLAINED = 0 or every row named | **NOT MET** | census closes 14,321 = 10,447 + 3,874 with causes summing, but **7,855 (54.9%) are `unexplained`**; named causes are only 6,466. 0 of 7,855 target names exist anywhere in `brain_symbol`. Mechanism evidence for the largest classes is in `criterion3-causes.md`; it is not a complete assignment and criterion 3 is not claimed |
| 4 | wrong-rate ≥500 decided, 3 control arms | **MET — measurement (D11) + D12 falsification triad** | **store-binding: 17,648 decided · 103 wrong · 0.584%** (ARM1 749/1 · ARM2 16,742/92 · ARM3 157/10 · **ARM4 566** (was 0 before the 11:16 re-index) · WITHDRAWN 0; undecidable 186/2,672/0), `oracle-julia-store-live.out.txt` (live-store re-run 2026-12-15) / `CRITERION4-STORE.md`. Measurement cleared ≥500 floor 35.3×. **D12 falsification triad PASS** (`falsify-julia-oracle.ts`, exit 0, artifact `validation/second-lanes/julia/FALSIFICATION.json`): plant-target **17,541/17,541 caught as WRONG** (748 ARM1 + 16,646 ARM2 + 147 ARM3; 0 refused, 0 false passes, 0 skipped), plant-text **17,541/17,541 stopped reading OK** (147 unverifiable + 17,394 no longer decided; 0 false passes), control-open **17,648/17,648 verdicts identical** (0 extra); originals sha256 unchanged (store `a6cf8ab7…`, corpus `ea928349…`); baseline aggregates unchanged. Under lead D12/D21 both conjuncts are met → criterion 4 **MET**. **The 566 ARM4 rows are a real self-contradiction class** (`strict-absent-restored-r2`: bound to `typeof` 307 / `rethrow` 252 / `hasfield` 7 while carrying `isExternalTarget: 1`), disclosed and not folded into the score; the 10 ARM3 wrong bindings remain a real open defect, not a criterion-4 absence |
| 5 | no regex added (R1) | **MET** | 0 `new RegExp` and 0 regex literals in `src/ast/real-julia-analyzer.ts` at HEAD; 0 added over the last 6 commits touching it; one historical violation (`53925b8d0` added `QUALIFIED_BASE_EXTENSION`, removed by `ba215f8ab`) is disclosed, not hidden |
| 6 | a mutant that fails when the fix is reverted | **MET** | `script/m60/julia-mutants.ts`: 33 mutants, 33 killed, 0 survived (`validation/m14/measurements/julia-mutants-2026-12-02.txt`). JD-C6 fix (`758d66d5e`, 2026-12-15 05:31): `verify-builtin-claims.ts` four runs — GREEN 0 · stamp reverted → RED 1 (0 of 25 claimed) · restore → GREEN 0 · guard `!declaredCallNames.has(callee)` deleted → RED 1 (`throw`/`isa` claimed despite local declaration). Fix stamped 778 builtin call rows in a 400-file window (729 claimed, 93.7%); live store now carries **4,887** `julia-builtin-intrinsic` rows (store mtime 11:16 is AFTER the 05:31 fix commit — the earlier "store predates the fix" note is superseded) |
| 7 | docs match the code | **MET** | `validation/m14/fixtures/julia/doc-tables-check.ts --json validation/second-lanes/julia/census.json`: `cells checked: 312`, **PASS, exit 0**, 0 mismatches, census clean (1,985 of 1,985 analysed, 0 degraded), mutant-count scan 8 current / 6 historical; new run saved to `validation/second-lanes/julia/doc-check.log` after this page's rewrite (the pre-rewrite run had 1 stale cell: incoming-check `calls` unresolved 531 → 502) |

## Criterion 4 — two true numbers, and neither corrects the other

```
emission fidelity (source oracle)   12,913 decided ·  86 wrong · 0.666%   over 941 files
store binding  (store oracle)       17,648 decided · 103 wrong · 0.584%   over 1,612 scored files
```

**Live-store correction (2026-12-15, after the 11:16 re-index).** The store was rebuilt at
`11:16:51` (5h41m, `status: partial`), **after** the 05:08 oracle artifact. A fresh re-run of the
real oracle against the live store reads **17,648 decided · 103 wrong · 0.584%** (ARM3 157/**10**,
was 11) and **ARM4 566** bound-and-external rows (was 0), all `strict-absent-restored-r2`:
`typeof` 307 · `rethrow` 252 · `hasfield` 7. The live re-run is committed as `oracle-julia-store-live.out.txt`; the annotated `oracle-julia-store.out.txt` (05:08, 104/0.589%/ARM4 0) is kept as the pre-re-index record. The 566 are a contradiction class to fix, not a scoring change (ARM4 is never
folded into DECIDED or WRONG).

The store scores **671 more files**, so the populations differ by 4,735 rows and the "improvement"
is **dilution, not resolution**. The store measure is better in kind: three of its wrong rows are
store-only facts the emission pass cannot observe at all — `Core.IR` → `julia/base/boot.jl:IR` (×9)
and `LinearAlgebra.norm` → StaticArrays `norm`, confident binds to the **wrong** declaration.

**Criterion-4 arm clause (lead D12, now MET):** the three arms above are the oracle's *measurement*
strata (plant-target / plant-plant / control-open). The registry's *falsification* triad — plant-target
repoint, plant-text blank evidence, control-open clean re-read — is implemented for julia by
`falsify-julia-oracle.ts`, which re-runs `oracle-julia-store.ts --verdicts` on copies of store + corpus
(SQLite `.backup` + `fs.cpSync`) and exits 0:

```
plant-target  17,541 / 17,541 caught as WRONG   (0 refused, 0 false passes, 0 skipped)
              by arm: arm1 748 · arm2 16,646 · arm3 147
plant-text    17,541 / 17,541 stopped reading OK (147 unverifiable + 17,394 no longer decided, 0 false passes)
control-open  17,648 / 17,648 verdicts identical (0 extra)
baseline      DECIDED 17,648 · WRONG 103 · 0.584% — unchanged; originals sha256 unchanged
```

The verdict map is 17,648 keys = 17,541 `ok` · 105 `wrong` · 2 `unverifiable`. The 2 unverifiable are
ARM 2 sites whose cited clean-line index falls on a blank raw line (`julia/base/loading.jl` 1922
`CacheFlags` / 2029 `ImageTarget`); 103 of the 105 wrong verdicts are the scored wrong rows and 2 are
ARM 2 sites whose cited raw line does not name the declaration (`loading.jl` 2888 `PkgOrigin` / 3913
`CacheHeaderIncludes`) — both the clean-line/raw-line indices diverge after a stripped
backslash-newline. A blank cited line reads `unverifiable`, never `ok`, so there is no false pass.
Plant-target plants each OK verdict on the store object it rests on (ARM 1: rename `metadata.partPath`
+ `target_external` on the `part_of` hit rows, 751 rows; ARM 2: rename `brain_symbol.name` on every row
of the (file, name) pair, 19,236 rows; ARM 3: bind each control `imports` row to a symbol in another
file, 147 rows). Artifact: `validation/second-lanes/julia/FALSIFICATION.json`. Per LEDGER D21
(uniform criterion-4 rule) criterion 4 is **MET**.

## What is NOT met, and the shortest path

1. **Criterion 3 — NOT MET (7,855 unexplained = 54.9% of GAP 14,321).** The census closes
   arithmetically; the residue is real. Evidence-backed subclasses in `criterion3-causes.md`:
   kernel/primitive type names 1,903 rows (many declared only in C or commented out in `boot.jl`;
   `AbstractString` has no declaration anywhere in the staged corpus), 57 rows targeting 7
   runtime-generated names (`maximum!`, `minimum!`, `extrema!`, `redirect_stdio`, `redirect_stderr`,
   `redirect_stdout`, `redirect_stdin` — 0 such symbols in the store), 311 rows in 358 zero-symbol
   files, 3,538 plain calls, plus names from the 16 stdlibs absent from the upstream `*.jl` sparse
   checkout (`LinearAlgebra`, `Statistics`, `SparseArrays`, `Distributed`, …). Closing criterion 3
   requires assigning each of the 7,855 to one named mechanism with committed evidence
   (e.g. `julia-builtin-type`, `julia-runtime-generated`, `upstream-sparse-checkout-absent`,
   `local-binding-unmarked`, `macro-generated-export`) and re-running the census; that is not done.
2. **Criterion 4 — MET** (measurement 17,648/103/0.584% + D12 falsification triad PASS,
   `FALSIFICATION.json`); the 10 ARM3 wrong bindings and the 566 ARM4 self-contradictions are real open
   defects, and D11 rules that a rate above zero does not turn a measurement into an absence.
3. **Criterion 2 taxonomy gap (disclosed, not a fail)** — 5 residual rows carry the unregistered
   `calls-in-command-substitution-to-variable` policy written by the bash command-substitution
   refusal pass, which fired on Julia `$( ... )` string interpolation in `julia/stdlib/Random`,
   `Documenter.jl`, `StaticArrays.jl`. Registering the policy / gating the bash pass to shell
   languages is a shared-code fix in `src/ast/` (outside this lane's scope); see
   `criterion2-residual-policy.md`.
4. **Store health disclosed:** `status: partial`; recorded indexing errors are 1 css parse timeout
   (Documenter theme), 2 toml worker crashes (`Pkg.jl` test packages), and post-processing
   enrichment/health/integrity/contentFts failures. The julia file population (1,970) and
   `quick_check` are intact; the errors are non-julia or post-processing and are stated, not hidden.

## Re-run artifacts (all committed beside this audit)

- `denominator-rerun.txt` — live partition 242,181 = 171,216 + 4,718 + 51,921 + 5 + 14,321
- `c2-reason-check-rerun.txt` — `julia {edges:242181, resolved:171216, external:4718, extWithReason:4718, byDesign:51921, bdWithPolicy:51921, residual:5, gap:14321, gapUnexplained:14321}`
- `p1-census-rerun.txt` — GAP 14,321 = 10,447 sym + 3,874 file, causes sum, unexplained 7,855
- `c3-unexplained-probe.out.txt` · `c3-shapes-probe.out.txt` · `c3-target-existence-probe.out.txt` · `c3-plain-calls-probe.out.txt` — the four criterion-3 probes
- `criterion2-residual-policy.md` — the 5 residual rows and the bash-on-julia finding
- `criterion3-causes.md` — the census and the evidence-backed subclasses
- `doc-check.log` — the doc gate PASS run (312 cells, 0 mismatches, exit 0)
- `CRITERION4-STORE.md` / `oracle-julia-store.out.txt` — criterion 4 store-binding oracle
- `FALSIFICATION.json` / `falsify-julia-oracle.out.txt` — D12 falsification triad (plant-target / plant-text / control-open) on copies of store + corpus, `falsify-julia-oracle.ts` exit 0
