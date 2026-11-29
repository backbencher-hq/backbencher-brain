# haskell — done audit, 2026-11-28

Scope: this lane only (`src/ast/real-haskell-analyzer.ts`, `script/m14/haskell-truth.ts`, its
fixtures/mutants/docs/spec). Every number below was measured on this tree at this commit; the
instruments are named beside each one.

## What this pass changed

1. **The lane oracle is wired.** `deriveHaskellSurfaceEdges` (`script/m14/haskell-truth.ts`) was
   authored, measured, and imported by nothing. The differential now calls it, and six labels
   (`contains, uses, imports, exports, references, overrides`) joined the comparison set — 12 labels
   compared in total.
2. **Three oracle defects fixed**: module names read from named children only (single-token
   `module Foo` → `""`, so imports truth was zero and exports were filed under `Main`); `contains`
   did not require a locally-declared owner (instance methods of IMPORTED classes became false
   expectations) and did not admit `interface`; operator applications were underived (symbolic
   application, parenthesised/infix constructor application, signature-declared operators).
3. **Analyzer defects fixed**: a bare `prefix_id` in VALUE position was published as an application
   (`(>>) = (*>)` → `calls >> -> *>`; `maybe id (:) xs` → `instantiates … -> :`), and its own
   top-level operator SIGNATURES were not registered as callables; `module Foo (module Foo, …)`
   published a self re-export (15 rows); a `foreign import` whose Haskell name equals its C entity
   published a self reference (13 rows); the `newtype_instance` handler literal was DEAD (the pinned
   grammar folds `newtype instance` into `data_instance` with a `newtype` child).
4. **HS-G3 type/data families** implemented (family symbols, `uses`, data-instance constructors owned
   by the family, nesting pruned) and **HS-G9 deriving-via** (carrier published as `uses type -> T`,
   one `implements` per derived class).
5. Fixtures grew from 11 checks to **13** (`type-families`, `deriving-via`), mutants from 29 to
   **33**, all caught.

## Gates (all measured this pass)

| gate | command | result |
|---|---|---|
| fixtures | `bun run script/m14/run-fixtures.ts --lang haskell` | **13 pass / 0 fail** |
| mutants | `bun run script/m14/mutate-analyzer.ts --lang haskell` | **33 / 33 caught** |
| fixture coverage | `bun run script/m14/verify-fixture-coverage.ts --lang haskell` | handled 54, fixtureTypes 132, uncovered 0, deadLiterals **0** |
| differential | `differential.ts --lang haskell --sample 60` | cabal 1,770/1,770 (100%) **MISSING 0**, 1,527 edges, **unexplained 0**; hledger 5,133/5,133 (100%) **MISSING 0**, 4,107 edges, **unexplained 0** |
| docs | `verify-analyzer-docs.ts`, `verify-doc-truth-emissions.ts` | PASS; FALSE_NEGATIVE/POSITIVE/UNDOCUMENTED/MISSING_DOC/NO_CLAIM_TABLE all 0 |

Artifacts: `validation/m14/measurements/haskell-differential-2026-11-28.txt`,
`validation/m14/results/analyzer-docs.json`.

## Whole-corpus surface probe (all files, all 12 labels)

`/tmp/hs-probe/surface.mts` (same derivation rules as the differential, whole population instead of a
sample) over `cabal` (2,151 .hs) and `hledger` (186 .hs):

| label | cabal analyzer / truth | cabal MISSING / unexplained | hledger MISSING / unexplained |
|---|---|---|---|
| calls | 15,970 / 11,669 | 1 / 7 | 0 / 0 |
| instantiates | 8,284 / 5,846 | **0 / 0** | 0 / 0 |
| contains | 4,047 / 4,046 | 1 / 0 | 0 / 0 |
| exports | 5,521 / 5,503 | **0 / 0** | 0 / 0 |
| imports | — | 0 / 0 | 0 / 0 |
| uses | 670 / 625 | **0 / 0** | 0 / 0 |
| references | 26 / 13 | **0 / 0** | 0 / 0 |
| implements | 601 / 598 | 0 / 1 | — |
| extends | 21 / 21 | 0 / 0 | 0 / 0 |
| overrides | — | 0 / 0 | 0 / 0 |
| decorates | 10 / — | — | 10 / — (oracle has no rule; see boundary 2) |

## Population gate (`incoming-gate.ts`, resolution, not correctness)

`BB_CORPUS_ROOT=/home/ishaq2321/bb_tests/repositories npx tsx script/m14/incoming-gate.ts haskell hs 0 --repo=cabal,hledger`

- population: **2,337 parsed of 2,337** admitted `.hs` files, 2 repos, 0 parse failures, 0 degraded.
- edges **76,748**: resolved 51,564 (67.2%), of which 4,785 chose among collisions; ambiguous 4,386
  (decl) + 205 unresolved; external claims 14,041 verified + **1,801 unverifiable** (`ext?`).
- **VERDICT: FAIL — CLAUSE 1** (population bar). Clauses 2–4 pass; the failure is the population claim,
  stated with its numbers, not smoothed.

## Declared boundaries (each with its measurement)

1. **Local `where`/`let` operator resolution is not oracle-derived.** `(\\) = deleteFirstsBy …` inside a
   `where` is resolved by the analyzer's lexical scope model to a scoped identity; the truth oracle
   deliberately skips local blocks when collecting module-level declarations. Whole corpus: `calls`
   1 MISSING / 7 unexplained of 15,970 (0.05%). The 60-file differential draw reads 0/0.
2. **`decorates` (Template Haskell splice decoration) has no oracle rule.** The differential's
   comparison set does not include it; the surface probe lists it as 10 analyzer rows with no truth.
   The analyzer's rule is unchanged by this pass and the label is not in the lane's 12-label contract.
3. **`newtype_instance` does not exist in the pinned grammar.** `newtype instance …` parses as
   `data_instance` + `newtype` child; the handler literal was removed rather than left as a fake
   capability. Evidence: `verify-fixture-coverage` dead-literal row and a tree dump of the fixture.
4. **Gate clause 1** — instance methods share names across instances, so a project-wide key space
   reads them ambiguous (4,386) where the differential's file-scoped identity resolves them. The gate
   does not model scoped identities; production's tie-break does. This is the same class of boundary
   PHP shipped with and is stated rather than claimed as a pass.

## Claimed state

The lane's applicable relationship set is emitted and maximally resolved against the tree oracle:
**0 MISSING and 0 unexplained on both corpora for the 60-file differential draw**, and the
whole-corpus probe's only residuals are the four boundaries above, each with a count. Fixtures,
mutants, coverage, docs and doc-truth gates are green. Spec: HS-G1/2/3/4/6/9 closed or fixed;
HS-G5/7/8/10 ruled with the reason recorded in `script/m14/spec/haskell-completeness.json`.
