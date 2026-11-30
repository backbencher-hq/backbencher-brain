# B7 — is any edge ambiguous by KIND but not by DECLARATION? **No, and it is impossible by construction.**

The gate's whole reason for existing is that kind-counts lie. `amb(kind)` reads **755** where
`amb(decl)` reads **8,548**, a factor of 11. A reader who took the small column as "the ambiguity"
would understate the lane's residual by 7,793 edges. This page records why the small column can never
contain an edge the large one lacks.

## The measurement (fresh HEAD run)

`npx tsx script/m14/incoming-gate.ts bash sh,bash,zsh 0`
Log: `validation/m14/measurements/bash-final-gate-table-2026-11-29.log`

| type | amb(decl) | amb(kind) | kind ⊆ decl |
| --- | ---: | ---: | --- |
| `calls` | 3,369 | 62 | ✓ |
| `uses` | 4,992 | 693 | ✓ |
| `contains` | 0 | 0 | ✓ |
| `references` | 30 | 0 | ✓ |
| `exports` | 44 | 0 | ✓ |
| `overrides` | 2 | 0 | ✓ |
| `part_of` | 111 | 0 | ✓ |
| **TOTAL** | **8,548** | **755** | ✓ |

**No type violates the subset relation.** The gap is 7,793 edges that are ambiguous by DECLARATION
and not by KIND.

## Why it is impossible, not merely unobserved

Three independent statements, from weakest to strongest:

1. **The gate prints it as an invariant.** Its own footnote: *"amb(kind) is a SUBSET of amb(decl),
   printed beside it for comparison."*
2. **The counting code makes it structural** (`script/m14/incoming-rule.ts:2595-2598`):
   ```ts
   case "ambDeclOnly":
   case "ambBoth":
     out.ambiguousByDecl++
     if (c.outcome === "ambBoth") out.ambiguousByKind++
   ```
   `ambiguousByKind` is incremented **only inside** the branch that already incremented
   `ambiguousByDecl`. There is no other write to that field anywhere in the tallier, so an edge cannot
   reach the kind counter without passing the declaration counter.
3. **The outcomes are nested sets by definition.** `ambBoth` is "the target names more than one
   declaration AND those declarations differ in kind"; `ambDeclOnly` is "more than one declaration,
   same kind". `ambBoth ⊆ ambDeclOnly ∪ ambBoth` is true of the definitions themselves, not of any
   measurement.

## What the 7,793 actually are

An edge whose target names **two or more declarations of the SAME kind** — typically several
`function`s of one name in different files. The kind column cannot see these as ambiguous because
"which kind?" has a single answer, and that is exactly the lie the gate was built to refuse: the
question a consumer asks is "which declaration?", not "which kind of declaration?".

## Falsifier

This claim would be refuted by a run in which any type's `amb(kind)` EXCEEDS its `amb(decl)`, or in
which `incoming-rule.ts` gains a second write to `ambiguousByKind` outside the `ambDeclOnly`/`ambBoth`
branch. Both are checkable from tracked files:

```
npx tsx script/m14/incoming-gate.ts bash sh,bash,zsh 0   # read the two columns per type
grep -n "ambiguousByKind" script/m14/incoming-rule.ts    # must remain one increment, inside the branch
```
