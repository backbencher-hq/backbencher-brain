# haskell — second deep review, 2026-11-29

Purpose: the 2026-11-28 pass closed the oracle wiring and the defects it exposed. This review asks a
different question: **which constructs in the tree carry a relationship that the analyzer never emits
at all?** Method: enumerate every named node type the pinned grammar produces over a 400-file cabal
draw, cross it against the node types `real-haskell-analyzer.ts` mentions, then take each unmentioned
type with a real count and either (a) show the relationship it implies with a probe file, or (b) rule
it out with its count.

Probes: `/tmp/hs2/nodetypes.mts` (node census), `/tmp/hs2/usespot.mts` (type-leaf opportunity),
`/tmp/hs2/cls.mts` (class contexts), `/tmp/hs2/ffi2.mts` (FFI), `/tmp/hs2/gadt.mts`,
`/tmp/hs2/count.mts`, `/tmp/hs2/rec.hs` (worked example).

## What the gate measures today (unchanged, for reference)

`incoming-gate.ts haskell hs 0 --repo=cabal,hledger` — 2,337 files, 76,748 edges, resolved 51,564
(67.2%), ambiguous 4,386, unresolved 205, extOK 14,041, **ext? 1,801**, extFAIL 0. Differential 40-file
draw: 0 MISSING / 0 unexplained on both corpora. Fixtures 13, mutants 33.

That green is real, and it is also narrow: the differential compares the analyzer against an oracle
that derives the SAME shapes. A shape neither side derives reads 0/0. This review is about those.

## Gap A — type-level `uses` is almost absent (the largest applicable gap)

`RelationshipType.Uses` is emitted at five sites only (`real-haskell-analyzer.ts:1974, 2011, 2029,
2425`): type synonyms, type/data families, family instances, deriving-via carriers. Nothing else.

MEASURED over 300 cabal files: **3,602 `signature` nodes with 3,678 type-name leaves**, plus 298
record `field` nodes with **702 type-name leaves**, plus GADT constructor signatures. Whole-corpus
`uses` today: **882 rows for 2,151 files**. A worked module (PackageIndex.hs, 110 calls, 43 contains,
35 exports) publishes **7 `uses`**.

So type dependency — the relationship Haskell code is mostly made of — is ~4,400 rows short on a
300-file draw and effectively absent per-file. `uses` also resolved only 394/882 in the gate, which is
a resolution statement about a population that should be an order of magnitude larger.

Applicable sources to cover: function signatures (module, class body, instance body), record field
types, GADT constructor signatures, instance-head type arguments, deriving-clause class ARGUMENTS
(`MonadError SessionError` — only the head is linked today), standalone kind signatures, default
signatures, fundeps' types where named, type-role-bound types.

## Gap B — record construction and field update publish nothing

`record` and `field_update` are mentioned NOWHERE in the analyzer. Worked probe (`/tmp/hs2/rec.hs`):

```haskell
data P = P { a :: Int, b :: Int }
mk x = P { a = x, b = 0 }      -- no `instantiates P`, no reference to `a`/`b`
upd p = p { a = 1 }            -- no edge at all
sel p = a p                    -- no `calls a` (a Property symbol, never a call target)
sec xs = map (`elem` xs) [1]   -- no `calls elem`
view (a -> x) = x              -- no `calls a`
```

Counts over 400 cabal files: **`field_update` 2,704**, `fields` 207, `right_section` 157,
`left_section` 95, `view_pattern` 25. Every one of those is a name reference the graph cannot see.
`Property` symbols exist (16 in one hledger module) and are still unreachable as call targets because
`resolveCallableTarget` consults `declaredFunctions` only.

## Gap C — the import claim preempts resolution of project modules

Every `imports` edge carries `externalTarget: true, externalReason: "module-namespace"` — verified on
PackageIndex.hs, where `Distribution.Compat.Prelude` and `Distribution.Backpack` are PROJECT modules
and still carry the claim. The gate's rule is fail-closed: a module the project carries demotes the
claim to `externalUnverifiable`. Measured consequence: **imports ext? 467**.

The gate already has the correct mechanism for this row and the analyzer's marker preempts it: the
inferred `importPath` claim (`incoming-rule.ts:750`) is consulted only where the edge carries no claim.
Dropping HSA7 from `imports` converts those rows into resolution against the module symbol the analyzer
already publishes (`module:Distribution.Simple.PackageIndex` is a real symbol).

## Gap D — `foreign export` is invisible

`foreign_export` is never matched. Count: 11 sites in cabal (`cabal-testsuite/PackageTests/ForeignLibs`),
each one a C-callable symbol this module EXPORTS — the only outgoing cross-language edge Haskell has.
Today those modules publish no edge for it.

## Gap E — qualified calls to project modules stay in `ext?`

calls ext? **1,243**. `T.unpack` carries the alias's module as a namespace claim; when that module is a
project module but the leaf is not declared in its file (re-export, class method, record selector) the
claim demotes to ext? and no other channel applies. Part of this becomes reachable once Gap A adds the
declarations the module channel looks for; the rest needs a decision (claim only for genuinely absent
modules, which a per-file analyzer cannot know) and must be declared if it remains.

## Gap F — small, real, and cheap

- `decorates` 10 rows, no oracle rule → either derive it in `haskell-truth.ts` or rule the label.
- `part_of` 3 rows (CPP `#include`), **0 resolved** → resolve to the included header or declare.
- Instance-head type arguments (`instance C (Maybe a)`) publish no `uses` to `Maybe`.
- `class` method DEFAULT bodies (`class C a where f = expr`): probe a real class to confirm whether the
  body's calls are walked; the class-body signature path `continue`s.
- `type_role` (3), `role_annotation` (1), `fundep`/`fundeps` (5/3), `prefix_tuple` (17): counts say rule
  them out with their numbers, not silently.

## Plan

Phase 1 — emission (the big one)
1. `uses` from every type-bearing declaration (signatures module/class/instance/local, record fields,
   GADT constructors, instance heads, deriving arguments, kind signatures), with the target line.
2. Record CONSTRUCTION → `instantiates`; field names in construction/update → `references` to the
   Property symbol (or `calls` where the selector is applied).
3. Selector application → `calls` (Property symbols become call targets).
4. Sections (left/right) → `calls` to the operator when declared, else reference.
5. View patterns → `calls` to the view function.
6. `foreign export` → `exports` (and the entity as a cross-language reference), mirroring
   `foreign import`.
7. `deriving` clause arguments → `uses` for the argument types.

Phase 2 — resolution
8. Drop the unconditional import claim; let `importPath` decide (Gap C) — re-measure imports ext?.
9. Re-run the qualified-call ext? split after Phase 1 and classify what remains.
10. `part_of` (CPP include): resolve to the header file target or declare why not.

Phase 3 — oracle and gates
11. Extend `haskell-truth.ts` for every new shape (construction, update, sections, view patterns,
    foreign export, signature uses) so the differential actually compares them.
12. New fixtures (one per shape) + expectations + a mutant per emission class; keep the fixture
    coverage gate dead-literal-free.
13. Re-run whole-population gate: expect resolved share to rise materially from 67.2% and the
    ambiguous count to change; state whatever it is.

Phase 4 — docs/spec/evidence
14. Docs: every new rule with its measured before/after; the ruled-out node types with counts.
15. Spec: close/extend the gap list with the newly measured ones (type uses, record fields, sections,
    view patterns, foreign export, import claim).
16. Done audit update with the new numbers, then declare the lane shipped for real.

## Honest statement

The 2026-11-28 green was true for the shapes both sides derived and false as a completeness claim:
type-level uses alone is short by thousands of rows, and record/section/view-pattern references are
absent by construction. This is the work that remains.

---

## Outcome (same day, after the work)

All six classes are emitted, derived independently by the oracle, and pinned by fixtures and mutants.
Three further defects were found by scanning the WHOLE corpus instead of a 60-file draw and are fixed
too (HSA24–HSA26): `newtype instance` record fields, visible type applications (`@(…)` hosting an
`apply` spelled like a call), and an instance's class being read from its CONSTRAINT.

Final gates (`validation/m14/measurements/haskell-gate-2026-11-29.txt`,
`haskell-differential-2026-11-29.txt`):

| gate | result |
|---|---|
| fixtures | **15 / 15** |
| mutants | **43 / 43 caught** |
| fixture coverage | dead-literals **0**, uncovered **0** |
| differential (60/corpus) | cabal 2,285/2,285 truth covered, **0 MISSING / 0 unexplained**; hledger 8,536/8,536, **0 / 0** |
| population gate (2,337 files) | 124,399 edges, 73,341 resolved, 191 unresolved, **23,906 ambiguous**, 20,412 external verified, 1,796 ext?, **extFAIL 0 / bindFAIL 0** |

Baseline before the pass, same population: 76,748 edges, 51,564 resolved, 205 unresolved, 14,041
external verified. The `uses` label alone went 882 → 38,886.

Remaining boundaries, with counts: imports `ext?` 1,796 (the module-namespace claim fail-closed by
design; the narrowing experiment was reverted with its measurement in HS-G15), `uses` 19,089
ambiguous (bare type names genuinely collide project-wide), `decorates` (no oracle rule), `part_of`
3 CPP includes at 0 resolved, and one tuple-headed instance's method containment in hledger
(`instance HasAmounts (Text, PeriodicReport a b, Bool)` — its methods are walked, its containment
owner is the class name the lane gave that instance).
