# GO — PACKAGE DISPOSITION DECISION, AND RE-BASELINE ON THE CURRENT INSTRUMENT

**Status: DECISION DOCUMENT. No code written this round.** It answers the three questions the lead
asked, with measured counts, so the choice can be acted on without another design round.

Store: `.tmp-go-whole/.../brain.db` (nomad), read-only throughout. Measured 2026-12-13.

---

## 0. RE-BASELINE — the instrument changed, so the old table is not comparable

The current instrument merges FILE-LEVEL rows (`<projectId>:rel:file:<path>:<target>:<kind>:<line>`)
into each language line. Go gained **1,451** such rows, which is the whole of the growth from
312,849 to 314,300 edges.

    go: 314,300 edges = 94,427 resolved + 53,913 external + 152,063 by_design + 13,897 GAP
    coverage 36.3% of internal

**Per-kind on the CURRENT instrument** (this supersedes every per-kind table I gave before):

| kind | edges | resolved | external | by-design | GAP |
|---|---:|---:|---:|---:|---:|
| calls | 110,940 | 20,341 | 26,704 | 58,679 | 5,216 |
| uses | 77,200 | 20,859 | 4,974 | 49,135 | 2,232 |
| references | 45,409 | 15,158 | 10,725 | 18,564 | 962 |
| instantiates | 29,910 | 2,667 | 1,192 | 25,685 | 366 |
| contains | 23,692 | 23,690 | 0 | 0 | 2 |
| imports | 15,437 | 0 | 10,318 | 0 | **5,119** |
| exports | 10,613 | 10,613 | 0 | 0 | 0 |
| mixes_in | 773 | 773 | 0 | 0 | 0 |
| implements | 281 | 281 | 0 | 0 | 0 |
| extends | 41 | 41 | 0 | 0 | 0 |
| overrides | 4 | 4 | 0 | 0 | 0 |
| **TOTAL** | **314,300** | **94,427** | **53,913** | **152,063** | **13,897** |

Contract closes: 94,427 + 53,913 + 152,063 + 13,897 = 314,300.

**The 1,451 file-level Go rows, by kind:** contains 799 (799 resolved), uses 267 (181),
references 237 (222), instantiates 92 (92), calls 54 (0), implements 2 (2). Of these,
**96 add GAP** — so the GAP rose 13,801 → 13,897, and that rise is entirely file-level rows, not a
regression in the symbol-sourced population. Split of the 13,897: **13,801 symbol-sourced + 96
file-sourced.**

---

## 1. THE MEASURING QUESTION — does `imports_package` satisfy criterion 2?

### Short answer: NO. It satisfies criterion 2 only vacuously, by moving rows into a kind where the criterion is undefined. Use the disposition instead.

### Why

Criterion 2 (`docs/index-integrity/GOAL-STATE.md:14`) reads:

> **NO UNEXPLAINED** — every unresolved row carries a `bindingPolicy` with a committed module

It is a predicate over **rows**, and the `bindingPolicy` is the field it names. A new
`imports_package` relation kind does neither of those things:

1. **It creates rows, it does not re-classify them.** Adopting the kind means writing a SECOND row
   per pair. The original `imports` row keeps `target_symbol_id IS NULL`, no `bindingPolicy` and no
   `externalReason` — so under `gapSql()` it is STILL A GAP ROW, and criterion 2 is still failed on
   it. The 5,119 would remain in the `imports` cell unless the original row is deleted or rewritten,
   and deleting them discards a true fact about the source (the import exists).
2. **It moves the question rather than answering it.** The new kind's rows would carry a
   `bindingBasis` (evidence for WHY the edge exists) but criterion 2 asks for a `bindingPolicy`
   (a decision about why it is not resolved). Those are different fields with different owners in
   this codebase — `bindingBasis` says how a binding was made, `bindingPolicy` says what was decided
   when none was. A `bindingBasis` of `package-directory` on a row with no target is an
   explanation-shaped field where the criterion asks for a decision-shaped one.
3. **Criterion 2 is not yet defined for the new kind.** There is no committed module that produces
   it, so criterion 2 would be satisfied only by declaring the kind exempt — which is precisely the
   vacuous reading the lead warned about, and the one the R lane already recorded flipping
   PASS→FAIL when read strictly (`validation/r-lane/R-DONE-DECISION.md:109-112`).

### The answer that costs least and defends most

**Give the 5,119 a `bindingPolicy` (see §2). Do not adopt `imports_package` for this round.**

| approach | criterion 1 (NO UNKNOWN) | criterion 2 (NO UNEXPLAINED) | cost | reversible |
|---|---|---|---|---|
| `imports_package` kind | needs the original rows relabelled too | **fails** — kind has no policy vocabulary, no committed module | new enum + consumers + fleet agreement | hard (vocabulary) |
| **`bindingPolicy` + provenance** | **satisfied** — GAP → by_design, a RESULT | **satisfied** — a real policy string from a committed, tested module | one pass in an existing wired module | **trivial** (a metadata update) |
| do nothing | fails | fails | 0 | n/a |

The disposition is strictly cheaper AND strictly stronger: it satisfies both criteria with one
metadata write, and it does not require any other language to agree to anything.

**One important consequence, stated plainly:** this disposition claims the rows are
*correctly unresolved*, not *resolved*. Coverage stays at 36.3%. That is the honest result — a
package is not a declaration and pretending otherwise would be the fabricated identity the design
note refused.

---

## 2. THE CHEAPEST HONEST DISPOSITION — is a `bindingPolicy` defensible?

### Yes, and it is the same shape as three policies already in the store.

Proposed policy and metadata, on all 5,119 rows:

```
metadata.bindingPolicy   = "refused-go-import-names-a-package-with-no-entity"
metadata.packageDir      = "nomad/structs"       (the directory on disk)
metadata.packageName     = "structs"             (unambiguous for 230 of 237; _test-suffixed otherwise)
metadata.packageFiles    = 117                   (the candidate count — the EVIDENCE)
metadata.packageExists   = true                  (237 of 237 verified on disk)
metadata.bindingBasis    = "package-directory"   (kept; says the target IS a package)
metadata.refusalModule   = "go-qualifier-external-declaration.ts"
```

### Why `refused-` and not `declared-external`

This is the decisive point and it was measured rather than assumed:

| if the 5,119 carry | bucket | coverage | honest? |
|---|---|---:|---|
| `refused-…` (by-design) | by_design | **36.26%** | **yes** — the rows are internal, unexplained-by-declaration but explained-by-structure |
| `declared-external` | external | **36.99%** | **no** — it moves `edges - external` from 260,387 to 255,268 and RAISES coverage by 0.73 points **without resolving anything** |

These packages are INSIDE the project's own module — `github.com/hashicorp/nomad/nomad/structs` is
nomad. Calling them external is false. `declared-external` is the wrong bucket on the merits, and it
would also happen to flatter the coverage number, which is exactly the pattern this campaign has
ruled against. `refused-` keeps every number where it belongs: GAP 13,897 → **8,778**, by_design
152,063 → **157,182**, external unchanged, coverage unchanged.

### Is it defensible? Yes, on four counts

1. **It is a decision, not an assertion.** "This import names a package, and no declaration in this
   project can be its single target, because a package is N files" is a true, checkable statement.
   Every row names a package directory that was verified to exist.
2. **It has existing precedent.** The store already carries `refused-no-callable-candidate` (1,035
   rows), `refused-ambiguous-candidates` (103), `refused-non-code-target-language` (931) — all of
   the form "the target cannot be the thing this edge kind requires". This is that class.
3. **It is produced by a committed, tested module.** It belongs in
   `src/ast/go-qualifier-external-declaration.ts` beside `applyGoImportExternalDeclaration`, which is
   wired at `parallel-indexer.ts:12379` (verified in HEAD). Same file, same store phase, one extra
   statement — no new wiring risk.
4. **It is reversible in one UPDATE.** If the fleet later adopts `imports_package`, the policy is
   removed and the kind is written instead. No schema change, no consumer change.

### What it does NOT claim

It does not claim a target, does not move `resolved`, and does not say the import is unimportant. It
says these rows cannot be resolved **by a symbol resolver**, and names why. The package-level
dependency FACT is recorded in the metadata (`packageDir`, `packageFiles`) where a future
`imports_package` adoption can read it without re-measuring.

### The remaining 13,897 − 5,119 = 8,778

| class | rows | disposition available? |
|---|---:|---|
| **in-module imports** | **5,119** | **yes — this proposal** |
| calls: qualifier not an import (variable receiver) | ~5,000 | no — receiver typing, a real resolver gap |
| calls: shadowed / in-module qualifier / shape residual | ~216 | partial |
| uses: receiver-typed field reads | 2,232 | partial (`GO_SUB_UNIT_REASON` names the class but no policy is emitted) |
| references: declared-type leaves | 962 | partial |
| instantiates | 366 | no |
| contains | 2 | cosmetic |
| file-level rows (uses/calls/references) | 96 | no — local-variable reads with no `localBinding` flag |

So this proposal closes **5,119 of 13,897 (36.8%)** of Go's GAP, and the rest needs receiver typing —
a different problem with no cheap disposition.

---

## 3. FOREIGN-ATTRIBUTION SURVEY — re-run on the CURRENT store

Unchanged, all four confirmed:

| kind | edges | go rows | % foreign | vs last round |
|---|---:|---:|---:|---|
| **decorates** | 2,556 | **0** | 100.0 | unchanged |
| **part_of** | 106 | **0** | 100.0 | unchanged |
| **overrides** | 1,661 | **4** | 99.8 | unchanged |
| **extends** | 525 | 41 | 92.2 | unchanged |
| contains | 45,043 | 22,893 | 49.2 | unchanged |
| uses | 95,294 | 76,933 | 19.3 | unchanged |
| exports | 11,906 | 10,613 | 10.9 | unchanged |
| mixes_in | 849 | 773 | 9.0 | unchanged |
| calls | 120,142 | 110,886 | 7.7 | unchanged |
| references | 47,339 | 45,172 | 4.6 | unchanged |
| imports | 15,712 | 15,437 | 1.8 | unchanged |
| instantiates | 30,020 | 29,818 | 0.7 | unchanged |

**No number moved.** Note the counts here are over SYMBOL-sourced rows only (the survey joins
`source_symbol_id`), so they are directly comparable to the previous round and are deliberately NOT
the file-level-merged instrument numbers in §0. Both are stated so neither is mistaken for the other.

---

## 4. RECOMMENDATION

**Take the disposition, not the kind.** Specifically:

1. Extend `applyGoImportExternalDeclaration` (or add a sibling in the same committed module) to write
   `bindingPolicy = "refused-go-import-names-a-package-with-no-entity"` plus
   `packageDir`/`packageName`/`packageFiles`/`packageExists` on the 5,119 in-module rows.
2. Re-measure: GAP 13,897 → 8,778; by_design 152,063 → 157,182; external and resolved unchanged;
   coverage unchanged at 36.26%.
3. Record `imports_package` as the ADOPTED FUTURE SHAPE in the design note (it already recommends
   Option C) but do not build it. When the fleet adopts it, this policy is the thing it replaces —
   the metadata already carries what the new kind would need.

This satisfies criterion 1 and criterion 2 on the strict per-row reading, invents no symbol, coins no
relationship kind, and needs no other language to agree. It is the cheapest thing that turns 5,119
unexplained rows into named ones, and it defends because every row can state which package it names
and that the package exists.

## 5. What I am NOT recommending, and why

- **Not `imports_package` this round** — §1: it does not satisfy criterion 2, and the code exists
  only in a decision doc.
- **Not `declared-external`** — §2: false on the merits (these packages are IN the module) and it
  would raise coverage 0.73 points without resolving a row.
- **Not deleting the 5,119** — they are true facts about the source.
- **Not binding to a file symbol** — 8.9 mean candidates, 429 max; an arbitrary pick presented as a
  resolution.
