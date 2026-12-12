# GO LANE — DECLARED-EXTERNAL DECLARATION, AND WHAT THE GAP ACTUALLY IS

Store: `.tmp-go-whole/data/projects/a34162e6b12cabecb3e7286e0bce59652cbf1331/brain.db`
Corpus: `.corpus/nomad` (module `github.com/hashicorp/nomad`)
Measurement: `script/m14/go-qualifier-declaration-measure.ts` (runs the passes on a COPY of the
store, so the numbers exist without a 40-minute reindex)
Instrument: the bucket predicate of `script/m14/axis-b-type-coverage.ts`, applied verbatim

## Result — GAP 33,866 -> 13,801 (-20,065, -59.3%), resolved UNCHANGED

    CONTRACT: edges = resolved + external + by_design + GAP
    BEFORE:  93,131 + 33,830 + 152,022 + 33,866 = 312,849  PASS
    AFTER:   93,131 + 53,895 + 152,022 + 13,801 = 312,849  PASS

| kind | edges | resolved | external | by-design | GAP before | GAP after | moved |
|---|---:|---:|---:|---:|---:|---:|---:|
| calls | 110,886 | 20,341 | 13,373 → **26,699** | 58,638 | 18,534 | **5,208** | 13,326 |
| uses | 76,933 | 20,678 | 3,991 → **4,969** | 49,135 | 3,129 | **2,151** | 978 |
| references | 45,172 | 14,936 | 9,173 → **10,717** | 18,564 | 2,499 | **955** | 1,544 |
| instantiates | 29,818 | 2,575 | 354 → **1,192** | 25,685 | 1,204 | **366** | 838 |
| imports | 15,437 | 0 | 6,939 → **10,318** | 0 | 8,498 | **5,119** | 3,379 |
| contains | 22,893 | 22,891 | 0 | 0 | 2 | 2 | 0 |
| exports | 10,613 | 10,613 | 0 | 0 | 0 | 0 | 0 |
| mixes_in | 773 | 773 | 0 | 0 | 0 | 0 | 0 |
| implements | 279 | 279 | 0 | 0 | 0 | 0 | 0 |
| extends | 41 | 41 | 0 | 0 | 0 | 0 | 0 |
| overrides | 4 | 4 | 0 | 0 | 0 | 0 | 0 |
| **TOTAL** | **312,849** | **93,131** | **33,830 → 53,895** | **152,022** | **33,866** | **13,801** | **20,065** |

Coverage moves 33.4% → 36.0% of internal — and that number is NOT the point. Not one row was
resolved. The whole move is a RELABEL of rows that were already correctly unresolved, from "nobody
has looked" to "declared outside the project". The `resolved` column is identical before and after
by construction: every statement in both passes is scoped `target_symbol_id IS NULL`.

## What was actually broken — 2 of the 6 kinds the brief named were never Go's

The brief listed `decorates` (0.4%) and `overrides` (0.5%) as Go failures. They are not Go rows.
Measured on the source language of every edge of those kinds in this store:

| kind | source language | edges | resolved |
|---|---|---:|---:|
| decorates | **javascript** | 2,556 | 10 |
| decorates | go | **0** | — |
| overrides | **javascript** | 1,653 | 0 |
| overrides | go | **4** | **4 (100%)** |
| overrides | bash | 3 | 3 |
| overrides | json | 1 | 1 |

Go's own `overrides` cell is 4 rows at 100% and emits **no** `decorates` rows at all. The
whole-store figures (2,556 / 1,661) are another language's population credited to Go by a
language-scoped denominator. Chasing them inside `src/ast/real-go-analyzer.ts` would have been work
on a language that does not produce the rows.

## The three real classes, and what each is

### 1. A qualified reference whose qualifier is an EXTERNAL import — 16,686 rows (the bulk)

Go's analyzer is per-file, so a selectored call is stored as its LEAF plus the expression text:
`metrics.MeasureSince` publishes `target_external = 'MeasureSince'`. The resolver tries the leaf by
name, finds no declaration, and leaves the row with no target and NO policy. The census reads that
combination as INTERNAL UNRESOLVED.

But the calling file's own import block already says where the qualifier comes from, and Go's
grammar makes the conclusion total: `pkg.Leaf` names a member of the package bound to `pkg`; if
`pkg` is an import of an external package, no project declaration can be what the line means.

    main.go:27                        "github.com/hashicorp/cli"
    main.go:107                       cli.BasicHelpFunc("nomad")     <- declared external

    client/client_stats_endpoint.go:9  metrics "github.com/hashicorp/go-metrics"
    client/client_stats_endpoint.go:21 metrics.MeasureSince(...)      <- declared external

Proof basis: `brain_import.is_external` for THIS file and THIS path, computed by
`goImportExternality` from the project's own `go.mod` — not from path shape (`github.com/...` is a
project's own module path too, which is the bug `go-module.ts` exists to end).

Top qualifiers: `must` 6,851 (github.com/shoenig/test/must), `require` 2,140
(stretchr/testify/require), `protoimpl` 660, `msgpackrpc` 521, `time` 487 (stdlib).

### 2. An import outside the project's module — 3,379 rows

An `imports` row's target is a module PATH, not a symbol. `goImportExternality` decided every one of
these against `go.mod` and wrote the verdict to `brain_import.is_external`; the relationship row never
received it. All 3,379 already carried `is_external = 1` beside them — the proof existed the whole
time, in the one table the relationship layer does not read.

### 3. An import INSIDE the project's module — 5,119 rows: NOT a resolver failure

These are `github.com/hashicorp/nomad/acl`, `/nomad/structs`, `/ci`, … and every one maps to a real
directory in the project (5,119 of 5,119; zero dangling). They stay in the GAP deliberately.

A Go import names a PACKAGE — every `.go` file in one directory. The store has no package entity:
`brain_symbol` carries one `module` symbol PER FILE, 2,185 of them across 271 directories, so
`nomad/structs` alone has 117 symbols that are all equally "the package". Binding the edge to one of
them would be an arbitrary pick among peers presented as a resolution — the fabricated identity this
campaign treats as worse than an unresolved row. This is a **missing package entity**, and it is
recorded as such rather than dressed up as a resolver miss.

## The residual GAP after both passes — every row explained

| kind | GAP | classification |
|---|---:|---|
| imports | 5,119 | structural: package has no entity to bind to (class 3 above) |
| calls | 5,208 | 5,000 qualifier is not an import of the file (a VARIABLE receiver: `s.Save()`); 338 qualifier is shadowed by a file-local declaration; 27 qualifier names an IN-MODULE import (receiver-typing question); shape residual 5 bare + 7 path-shaped |
| uses | 2,151 | field/selector reads whose receiver type is unresolved — `GO_SUB_UNIT_REASON` already names this class |
| references | 955 | declared-type leaves whose declaring file is out of the per-file analyzer's scope |
| instantiates | 366 | composite-literal types declared in another file |
| contains | 2 | containment repair edge cases |

No residual row is an unexamined resolver miss. The 5,000 "qualifier is not an import" rows are the
receiver-typing problem the language's own reason code already records
(`field_leaf_read_whose_receiver_type_is_not_resolved_per_file`) — a different fix, not this one.

## Falsification

Run: `npx tsx script/m14/go-qualifier-declaration-measure.ts .tmp-go-probe/after.db --apply`

| control | result |
|---|---|
| contract closes before | 93,131 + 33,830 + 152,022 + 33,866 = 312,849 **PASS** |
| contract closes after | 93,131 + 53,895 + 152,022 + 13,801 = 312,849 **PASS** |
| `resolved` unchanged | 93,131 → 93,131 **PASS** (the pass must never move a binding) |
| idempotence, qualifier pass | second run declared **0** (must be 0) **PASS** |
| idempotence, imports pass | second run declared **0** (must be 0) **PASS** |
| proof re-check | all 16,686 labelled rows re-derived against `brain_import` independently: **0 REFUTED** **PASS** |
| leaf collision | 0 of 16,686 labelled leaves are declared anywhere in the project — no row claimed external whose leaf is a project declaration |

Three guards make the claim unfalsifiable-by-accident in the other direction:

1. **Every binding is untouched** — all statements scoped `target_symbol_id IS NULL`.
2. **The qualifier must be the ONLY binding of that name in the file, and EVERY binding must be
   external.** 27 rows were left alone because the file bound the qualifier both internally and
   externally — contradictory evidence, so no claim.
3. **A file-local declaration shadows the qualifier.** 87 rows were left alone because the calling
   file declares a symbol under the qualifier's own name; there the selector is a member access on a
   value, not a package selector. The guard costs 87 rows and removes the only way the proof could
   be wrong.

I also re-derived every declared row from the CORPUS rather than the store, because three lanes this
campaign built their oracle from `brain_symbol` and could not fail:

    main.go:107              cli.BasicHelpFunc("nomad")   + line 27 "github.com/hashicorp/cli"     OK
    client_stats_endpoint.go:21 metrics.MeasureSince(...) + line 9  metrics "…/go-metrics"       OK
    client_stats_endpoint_test.go:27 require.Nil(...)     + stretchr/testify/require            OK

## A defect this lane found in its OWN instrument, twice

The census first reported `GAP 0` against a true gap of 33,866, and the contract check failed by
exactly that amount. Cause: SQL three-valued logic. `json_extract` on a missing path returns NULL,
`NULL OR NULL` is NULL, and `NOT (NULL)` is NULL — so a row with no `bindingPolicy` fell out of BOTH
the by-design bucket and the gap bucket and vanished. The first fix coalesced each TERM but left the
disjunction nullable, so it reproduced the same zero.

This is the same class `src/ast/binding-policy-taxonomy.ts` documents, and it is why the contract
check is PRINTED and asserted rather than assumed: a census that loses rows still sums to a
plausible total. Every bucket expression in the measurement script is now wrapped whole in
`COALESCE(..., 0)`.

## What changed in src/

| file | change | wired | measured |
|---|---|---|---|
| `src/ast/go-qualifier-external-declaration.ts` | NEW: `applyGoQualifierExternalDeclaration` (16,686 rows) + `applyGoImportExternalDeclaration` (3,379 rows) | **yes** | **yes** |
| `src/ast/parallel-indexer.ts` | +5 lines: the call to `applyGoImportExternalDeclaration` beside the existing qualifier call (the qualifier call was already wired at `12356` by the Lead) | **yes** | **yes** |
| `script/m14/go-qualifier-declaration-measure.ts` | NEW: the measurement + falsification harness | n/a | n/a |

Both passes fail closed: no module path in `brain_project_meta` → the imports pass declares NOTHING
rather than calling every import external, and a row with no recorded expression is left alone
rather than guessed at.

## MEASURED ON THE LIVE STORE — the projection is now a fact

The figures above were first produced on a store COPY. A real reindex has since been run and the
live store reads the SAME numbers, to the row:

    BB_DATA_DIR=$PWD/.tmp-go-whole/data ./bin/bb index <corpus>/nomad --post

    live store, fleet instrument (script/m14/axis-b-type-coverage.ts):
      go: 312,849 edges = 93,131 resolved + 53,895 external + 152,022 by_design + 13,801 GAP  PASS
      coverage 36.0% of internal

    16,686 rows carry externalProvenance = 'go-qualifier-external-declaration'
     3,379 rows carry externalProvenance = 'go-import-external-declaration'
    0 of those 20,065 rows carries a target   (the pass never binds)
    independent re-derivation against brain_import: 0 refuted, on BOTH passes

Projection and measurement agree exactly, which is the only thing that makes the earlier number
worth having.

**Two corrections to how that reindex is run, both of which cost time here:**

1. `BB_DATA_DIR` must point at the directory that CONTAINS `projects/`, i.e. `.tmp-go-whole/data`,
   not `.tmp-go-whole`. The wrong value makes `--post` fail with "no index for project a34162e6"
   while the store it means sits one level away.
2. `bin/bb` runs the COMPILED `dist/`, so a source change is invisible to a reindex until
   `npm run build` runs. Skipping the build reproduces the old numbers with no error at all — the
   exact silent-stale failure this campaign keeps finding.

## One instrument bug, in the falsifier this time

The live-store re-check first reported 3,360 of the 16,686 rows REFUTED. That was the CHECKER, not
the pass: the verification query read only `metadata.callExpression`, but 3,360 of the labelled rows
carry their expression in `selectorText` (978) or `qualifiedType` (2,382) — and the pass reads all
three, in that fallback order. Re-running the check with the same fallback chain the pass uses gives
**0 refuted**. A verifier that reads a narrower surface than the thing it verifies will always
manufacture a failure; this one did, and it is recorded rather than quietly dropped.

## Limits

1. **Four derived phases failed on both post runs** (`enrichment`, `health`, `integrity`,
   `contentFts`) with `ERR_MODULE_NOT_FOUND` on `dist/*.js` chunk hashes. Cause: another lane
   rebuilt `dist/` while the index was running, so the chunk names in the running process's import
   graph no longer existed on disk. The RELATIONSHIPS phase — where both passes live — completed
   both times, and the store reads `status = complete`. None of the four is a relationship pass, so
   none affects these numbers; they are stated because the CLI printed them.
2. **`resolved` does not move, and that is the honest result.** Go's 93,131 resolved of 312,849 is
   unchanged. The 13,801 residual gap needs receiver typing (5,000 rows) and a package entity
   (5,119 rows), neither of which is a declaration pass.
3. **The 5,119 in-module imports are a schema gap, not a resolver gap.** Closing them needs a
   package-level symbol the store does not have; claiming them with today's per-file `module` symbols
   would be a wrong binding, which is worse than the gap.
