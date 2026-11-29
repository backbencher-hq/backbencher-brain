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
4. Fixtures grew to **15** (macro/operator/FFI shape) and mutants to **26**, all caught.

## Gates (measured this pass)

| gate | result |
|---|---|
| fixtures | **15 / 15** |
| mutants | **26 / 26 caught** |
| fixture coverage | handled 102, fixtureTypes 169, uncovered 0, deadLiterals **0** |
| differential (every file) | **Clyde 2 MISSING / 46 unexplained (1.9%)**, **clean-stdlib 0 / 32 (2.7%)** — from 472/475 and 14/307 |
| population gate (312 files) | 30,887 edges, 21,544 resolved, 3,105 ambiguous, 1,604 unresolved, 4,629 extOK, **extFAIL 0** |
| analyzer hygiene / regex | clean / **0 regex literals** |

## Declared boundaries (each with its count)

1. **`imports` 1/1,560 resolved, 641 ambiguous.** A Clean module has TWO files (`.icl` + `.dcl`), and
   each publishes a module symbol: a project module name is declared twice, so the row is ambiguous by
   construction under a project-scope bare-name model. The module-level edge is the resolvable spelling
   available; the per-item targets (`StdList:map`) resolved ZERO rows and are gone.
2. **`overrides` 2/306 resolved, 304 ambiguous — same cause.** A class member and its instance members
   are declared in both `.icl` and `.dcl` with the same qualified name, so every override endpoint meets
   two declarations per project.
3. **Remaining differential rows** (46 + 32): `calls` 32+15 (nested where-local identity and
   module-level qualified calls), `references` 14+8 (parse-damage shapes around a stranded `xxx` line
   and special blocks in `.dcl` interfaces), `overrides` 7 (polymorphic instance pairing), `implements`
   2 (`derive` over a generic). Each is a named shape, not a class.
4. **`uses`, `contains`, `exports`** are not in the differential's compared set for this lane; their
   population-gate columns are 100%, 100% and 98.6% resolved respectively.
