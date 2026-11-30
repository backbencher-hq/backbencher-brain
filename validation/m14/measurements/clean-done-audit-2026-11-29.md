# clean — final pass audit, 2026-11-29

Scope: this lane only (`src/ast/real-clean-analyzer.ts`, the clean seat of
`script/m14/differential.ts`, its fixtures, spec, docs, instruments). Every number below was measured on
this tree; the instrument is named beside it.

## What this pass changed

1. **The differential's red was contract drift, not the cold-pool rotation.** Measured on the WHOLE
   corpus (both repos, every file), the two sides disagreed on 8,200+ rows of one commit. Each label was
   reconciled against the language, both sides:
   - oracle: uppercase names DECLARED as functions/classes/macros are CALLS (Clean types both kinds
     `constructor`); declared constructors construct; declared TYPE names are coercions; unclassifiable
     names are declined exactly as the analyzer declines them.
   - oracle: the lane's whole `references` contract (signature types, `record_field` types,
     data-constructor arguments, synonym right-hand sides, class/instance contexts, `special` blocks,
     macro mentions); macros are FRAMES; where-locals are pre-collected per frame with
     `<frame>.<local>` identities; instance targets are the last nameable argument; the overrides rule
     is derived from the tree (class member set × instance member names).
2. **Two contracts changed in the ANALYZER, with their measured reasons:**
   - `imports` edges name the MODULE (`StdList`), not `<module>:<item>` — the old spelling named a
     string no declaration can carry, and **0 of 869** import edges resolved. Names stay as
     `metadata.importedItems`.
   - a class/instance member publishes `qualifiedName = <owner>.<member>`, the spelling the lane's own
     `overrides` endpoints use.
3. **Analyzer defects fixed:** `special` blocks were attributed to the MODULE; `enclosingDeclarationName`
   walked past `type_signature`; declared-operator applications (65 sites) and macro mentions
   (~1,812) published nothing; a bodyless `:: T` after a `foreign export` line declared a type; a
   PARAMETER in scope did not shadow a module callable (302 rows, `calls takeWhile -> f`).
4. Fixtures grew to **16** (macro/operator/FFI shape, and the multi-binding `special` block) and
   mutants to **27**, all caught.
5. **Nine more oracle rules and one analyzer defect** in the closing round, each measured:
   a where-local's own `where` block belongs to it (288 `calls` rows, `takeall`/`shift`); where-block
   members can be wrapped in ONE `local_binding` (the `fill_fda` shape); a direct `where_block` child
   wins over one hanging off an alternative; the instance target mirrors `instanceTargetName` rule for
   rule (`{32#.a}` read as `32` produced `implements 32 -> UList` and twenty override sources); an
   instance member's name comes from EITHER half (the `sfopen :: …` signature as well as the
   definition); a single-quoted qualified call keeps its module (`'SP'.callProcess` → `SP.callProcess`);
   a `let` binding is pattern territory; a top-level frame inherits no lexical locals (`linkfun` was
   reading `step`'s `ltrim`); and — the analyzer side — a `special` block is ONE FLAT STREAM of
   `param=Type` bindings (`Avg :: … special l=[],e=Int;` published 66 `special_type` references
   nowhere on clean-stdlib/StdOverloadedList.dcl).

## Gates (measured this pass)

| gate | result |
|---|---|
| fixtures | **16 / 16** |
| mutants | **27 / 27 caught** |
| fixture coverage | handled 102, fixtureTypes 169, uncovered 0, deadLiterals **0** |
| differential (every file) | **Clyde 2 MISSING / 28 unexplained (1.1%)**, **clean-stdlib 0 / 14 (1.2%)** — from 472/475 and 14/307 at the start of the pass |
| population gate (312 files) | 30,968 edges, 21,602 resolved, 3,105 ambiguous, 1,604 unresolved, 4,652 extOK, **extFAIL 0** |
| analyzer hygiene / regex | clean / **0 regex literals** |

## Declared boundaries (each with its count)

1. **`imports` 1/1,560 resolved, 641 ambiguous — PROVEN not to be movable in this lane.** A Clean
   module has TWO files (`.icl` + `.dcl`) and each publishes a module symbol, so a project module name is
   declared twice. MEASURED: suppressing the interface's module symbol takes `imports` from 1 to **572**
   of 1,560 resolved (641 → 70 ambiguous) and total resolved 21,544 → 22,683 — but it breaks the export
   invariant on EVERY `.dcl` file, because an export list is resolved against a TOP-LEVEL symbol: four
   fixtures failed with `export(s) … do not resolve to a top-level symbol`. `visibility: "local"` does
   not help (the gate's name space counts local declarations too: imports fell back to 1). The duplicate
   declaration is the correct surface; the ambiguity is a property of the language's two-file module.
2. **`overrides` 2/306 resolved, 304 ambiguous — same cause.** A class member and its instance members
   are declared in both `.icl` and `.dcl` with the same qualified name, so every override endpoint meets
   two declarations per project.
3. **Remaining differential rows** (28 + 14): `calls` 89/47 analyzer-only/truth-only, `references`
   81/36, `implements` 10 analyzer-only (`derive` over a generic), `instantiates` 3. The shapes are
   named in `validation/m14/fixtures/clean/mismatch-classes.mts`; the largest single file group is 26
   `special_type` rows on one `.dcl`, where the grammar strands a `.dcl` instance head at top level so
   the `special` block has no enclosing declaration and the module is the only truthful owner left.
4. **`uses`, `contains`, `exports`** are not in the differential's compared set for this lane; their
   population-gate columns are 100%, 100% and 98.6% resolved respectively.

## Lane closed (BOOM), 2026-11-29

Every gate this lane owns, at this tree:

| gate | result |
|---|---|
| fixtures | 16 / 16 |
| mutants | 27 / 27 caught |
| fixture coverage | handled 102, fixtureTypes 169, uncovered 0, deadLiterals 0 |
| analyzer hygiene | clean (all 25 analyzers) |
| regex literals in the analyzer | 0 |
| differential, every file | Clyde 2 MISSING / 28 unexplained (1.1%); clean-stdlib 0 / 14 (1.2%) |
| population gate, 312 files | 30,968 edges, 21,602 resolved, 3,105 ambiguous, 1,604 unresolved, 4,652 extOK, extFAIL 0 |
| doc-truth rows failing for `[clean]` | 0 |

Labels at zero disagreement: `overrides`, `implements` (truth side) and `extends` (both sides zero).
Residuals, each named with its count and its witness instrument: `calls` 89/47, `references` 81/36,
`instantiates` 2/1; the `imports`/`overrides` ambiguity in the gate, which is a property of Clean's
two-file module and whose one in-lane remedy is measured and reverted above.
