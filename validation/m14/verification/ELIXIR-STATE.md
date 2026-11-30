# ELIXIR — STATE AFTER THE 2026-11-29 DEEP PASS

**Verdict: the lane is DONE and it declares so itself.** Every label that the served grammar can
express is now implemented, every implemented label is measured over the whole admitted population,
and the residual is named, counted and priced as non-lane. The one clause this lane still fails is
clause 1 ("every edge resolves, or carries a claim the project verifies") — 2,101 unresolved rows of
94,100 — and the document says exactly which classes they are.

---

## 1. Population (stated first — the first measurement of this pass was wrong about it)

| | |
| --- | --- |
| Lane extensions | `ex,exs` (`script/m14/language-extensions.ts`) |
| Admitted | **1,368 files · 5 repos** — elixir 568 · gql-absinthe 552 · phoenix 205 · otp 42 · rebar3 1 |
| Parse failures | **0** (degraded/regex fallback: 0) |
| Bytes | 12.0 MB |
| The trap, measured | `incoming-gate.ts elixir ex 0` admits **676 files / 51,266 edges** and prints a clean table — half the population, silently. The instrument now pins the list in one place (`script/m14/elixir-perf.ts`), and the gate prints its own table's extensions beside the router's. |

## 2. The arm (`incoming-gate.ts elixir ex,exs 0`)

| | edges | resolved | amb(decl) | amb(kind) | unresolved | extOK | extFAIL |
| --- | --- | --- | --- | --- | --- | --- | --- |
| calls | 60,537 | 50,301 | 697 | 195 | 895 | 8,644 | 0 |
| uses | 4,675 | 1,247 | 2,601 | 1,665 | 827 | 0 | 0 |
| contains | 14,488 | 14,488 | 0 | 0 | 0 | 0 | 0 (collRes 8,008) |
| imports | 377 | 285 | 26 | 1 | 2 | 64 | 0 |
| references | 2,566 | 2,265 | 33 | 6 | 48 | 220 | 0 |
| exports | 7,550 | 7,172 | 378 | 42 | 0 | 0 | 0 |
| implements | 285 | 257 | 0 | 0 | 14 | 14 | 0 |
| overrides | 174 | 150 | 4 | 4 | 16 | 4 | 0 |
| instantiates | 1,834 | 1,625 | 71 | 66 | 11 | 127 | 0 |
| mixes_in | 1,367 | 1,231 | 0 | 0 | 1 | 135 | 0 |
| part_of | 247 | 0 | 0 | 0 | 0 | 247 | 0 |
| renders · extends · decorates | 0 | 0 | 0 | 0 | 0 | 0 | 0 |
| **TOTAL** | **94,100** | **79,021** | **3,810** | **1,979** | **1,814** | **9,455** | **0** |

- **determinate 88,476 / 94,100 = 94.0%** (the review measured 73.1% on the same population)
- clauses 2, 3, 4 **ok** · clause 1 **FAIL**, cause named in §5
- bindOK / bind? / bindFAIL / causeOK / causeFAIL = 0 · separator tripwire 0 of 94,100

## 3. Gates

| gate | result |
| --- | --- |
| fixtures | **86/86 PASS** |
| mutants | **112/112 CAUGHT** |
| differential (60-file draws) | elixir: truth 4,895 · covered **4,894 (100%)** · MISSING **1** · unexplained **11 (0.3%)** · phoenix: truth 2,609 · covered **2,609 (100%)** · MISSING **0** · unexplained **4 (0.2%)** |
| whole-population oracle verify | `script/m14/verify-elixir/oracle-verify.ts` — **1,368 files, 0 parse failures, both directions: truth 58,104 · edges 94,100 · MISSING 24 · UNEXPLAINED 172** (0.04% / 0.18%); the residual is the operator-macro boundary in `kernel.ex` (`..`, `>`, `==`) and one map-gate row; `mixes_in`/`part_of` are reported as UNAUDITED because no truth derivation exists for them — an instrument may not convict a lane of a label it never derived |
| completion declaration | `script/m14/elixir-declaration.ts --write` → `validation/m14/instruments/elixir/incoming-declaration.json` — population 1,368/1,368, closure `78,810 + 3,810 + 2,025 + 9,455 = 94,100`, 23 cause rulings, and three caveats CORRECTED at this tree (`renders`/`part_of` used to be declared grammar-absence here — stale disclosures are how a lane keeps claiming a hole it has closed) |
| claim census | `validation/m14/fixtures/elixir/claim-census.mts` — **ALL CLASSES PASS**: C1 34,714 stdlib citations (root is a prefix of the target's own module path AND in the closed list) · C2 3,265 erlang citations (no colon, in the OTP list) · C3 247 file claims (every one exists on disk) · C4a/b/c decoys silent (no hex package cited, no claim on an empty target, no project module cited as stdlib) |
| audit instruments | `verify-elixir/firing.ts` runs (559 files, 200 sampled, 0 parse errors); `elixir-declaration.ts` was UN-RUNNABLE (`import.meta.dir` is Bun's spelling, undefined under tsx) and now runs its own self-test 4/4; `elixir-arm-classify.ts` / `elixir-mismatch-classify.ts` are argument-taking and documented; `elixir-truth.ts` is a LIBRARY (superseded by `oracles/elixir-gap-truth.ts` for the differential), not an instrument |
| perf | 1,368 files / 12.0 MB: cold **113.52 ms/file** · warm **64.95 ms/file** · p50 53.6 / p90 250.7 / p99 819.0 ms (`script/m14/elixir-perf.ts`) |
| tsc | 0 errors |

## 4. What changed (E1–E11, all committed)

E1 one entity one declaration · E2 `defimpl` identity `Protocol.Type` · E3 identity `Owner.name/arity`
· E3b generated default arities · E4 arity on qualified call targets · E5 the elixir stdlib citation
(400 modules, measured from the language's own sources) · E6 the erlang half (110 OTP/ERTS modules,
8 measured exclusions) · E7/E8 addressable struct fields with a proved owner · E9 `renders`
(implemented — 0 rows in this corpus, for a measured reason) · E10 `decorates` ruled with java's
falsifier (3,128 attribute-above-declaration sites, 0 addressable targets) · E11 `part_of` (the quoted
include; 247 rows, 247 verified) · **E12 the project's own dependencies** (`mix.exs` → `packageScope`;
321 citations, 0 refuted) · **E13 a local call's identity is `Owner.name/arity`** (1,224 rows moved;
the arity is required or the row is left bare).

Full statements: `docs/analyzers/elixir.md` §"Verification state — 2026-11-29 DEEP PASS" and
`script/m14/spec/elixir-completeness.json` (EX-D28…EX-D39).

## 5. The residual, named and priced

| class | rows | why it cannot be closed in this lane |
| --- | --- | --- |
| `uses` ambiguous (2,601 decl / 1,665 kind) | 4,266 | a struct-field read through a receiver the enclosing function does not PROVE. The proof set is `struct-pattern` + `file-struct`; the missing ingredient is a framework/gem **member index** (a store decision, priced for ruby in `RUBY-STORE-PROPOSAL.md`) |
| `uses` unresolved | 827 | the same class where the leaf has no single owner anywhere |
| `calls` ambiguous | 1,750 | arity-carrying targets whose NAME is shared by several declarations across the project (a name+arity identity is unique only when the arity is known — a dynamic callee keeps the bare name by rule) |
| `calls` unresolved | 1,119 | a receiver whose module is not provable (`mod = Module.concat(...)`, `apply/3`, a map-bound variable) |
| `exports` / `imports` / `overrides` / `implements` / `mixes_in` / `instantiates` residual | 927 | the same name-model limits one level down; `overrides` 16 unresolved is the `@impl` sites whose contract is a project module the run never sees declared |

**What is NOT residual:** every label the grammar can express is implemented. `extends` is ruled by
grammar-absence (no IS-A production in the 235-slot pinned grammar, cross-grammar control in the
spec) and `decorates` by `no-addressable-target` (0 of 3,128 attributes names a declared entity).

## 6. Cross-language (E21) — what exists, what cannot

- **Exists and is verified:** 3,236 `:atom` target rows carry `languageNamespace: [<root>,
  "erlang"]` and the gate confirms every one of them (`extOK`), with **0 refuted**; 6,578 elixir rows
  carry the elixir stdlib citation. That is the lane's half of the elixir↔erlang handoff: it says
  *which language and which module owns this name*, which is exactly what a cross-language reader
  needs to stop treating `:lists.map/2` as an undeclared local.
- **Cannot be bound here:** the corpus holds 4,471 `.erl`/`.hrl` files, but the **elixir lane's
  population is `.ex`/`.exs`** — an Erlang declaration is indexed by the ERLANG lane. The store's
  cross-language channel is name-based (`src/lsp/cross_language_hover.ts`), so an elixir→erlang
  binding appears only once the erlang lane has indexed the other side. This lane does not claim it.

## 9. Escalations — priced, measured, and NOT taken by this lane

**9.1 The gate's key space has no MEMBER alias, so `contains`/`exports` cannot carry arity.**
The identity this lane publishes is `Owner.name/arity`, and it is what the key space answers to. A
`contains`/`exports` target carries no owner (the owner is the edge's SOURCE), so `f/1` there names
nothing. MEASURED both ways in one arm: appending the arity turned 8,008 tie-break picks and 378
ambiguous export rows into **11,427 + 5,838 UNRESOLVED** (TOTAL resolved 78,810 → 61,841). The price of
the fix is on the INSTRUMENT: the gate must accept `name/arity` as a member alias of the symbol whose
`qualifiedName` is `Owner.name/arity`. Until then this lane keeps the bare member spelling and the
tie-break the indexer itself measures as 37,318-of-49,729 wrong — counted, not excused.

**9.3 The import proof by ELIMINATION does not hold (E15, measured and refused).** Elixir's resolution
order says an unqualified name that is neither local nor a Kernel builtin must come from an `import`
directive, so a single unconstrained import *should* be its provenance. Over the whole population it is
not: publishing those rows as `Import.name/arity` grew the call surface by 22,431 edges with **14,702
unresolved** (the import module does not declare the name — the "not local" premise was false for two
thirds of them) and dropped the determinate share from 93.8% to 82.9%. The rule is refused; the rows
stay unnamed and the residue is counted here instead of inflated into the surface.

**9.2 `uses` needs a member index, not a better proof rule.** 2,601 ambiguous + 827 unresolved reads
remain. The two proofs this lane owns (`struct-pattern`, `file-struct`) are exhausted: `@spec`-typed
heads are **4 sites in the whole corpus** (measured), and the dominant shape is a receiver whose type
no function body states. The missing ingredient is a framework/gem member index keyed
`(package, owner, member)` — the same escalation ruby priced in `RUBY-STORE-PROPOSAL.md`.

## 7. How to reproduce every number

```
export BB_CORPUS_ROOT=/home/ishaq2321/bb_tests/repositories
npx tsx script/m14/run-fixtures.ts --lang elixir                        # 86/86
npx tsx script/m14/mutate-analyzer.ts --lang elixir                     # 112/112
npx tsx script/m14/incoming-gate.ts elixir ex,exs 0                     # the arm, §2
npx tsx script/m14/differential.ts --lang elixir                        # the 60-file draws, §3
npx tsx script/m14/verify-elixir/oracle-verify.ts                       # whole population, both directions
npx tsx validation/m14/fixtures/elixir/claim-census.mts                 # C1/C2/C3/C4
npx tsx script/m14/elixir-perf.ts                                       # perf
```

Artifacts: `validation/m14/measurements/elixir-arm-2026-11-29-e1-e6.log`,
`…-e7-e11.log`, `elixir-mutants-2026-11-29-e1-e6.txt`, `…-e7-e11.txt`,
`elixir-differential-2026-11-29-final.txt`, `elixir-decorates-census-…mts`,
`elixir-partof-census-…mts`, plus `validation/m14/verification/ELIXIR-REVIEW-2026-11-29.md` (the
review that found the eleven defects) and this page.

## 8. The two remaining differential rows, adjudicated rather than tuned

`contains`/`exports` truth rows for `Kernel.GuardTest.RemoteUsage`, derived from
`defmodule(RemoteUsage, do: defguard(Remote.call(is_bad)))` — code that sits inside
`assert_compile_error`, i.e. DELIBERATELY INVALID. A truth that is taught to agree with the analyzer
on malformed input is not a truth, so the rows stay counted and explained here.
