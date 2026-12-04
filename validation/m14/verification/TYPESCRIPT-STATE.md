# TYPESCRIPT — STATE

**Author: Muhammad Ishaq Khan.**
**WRITTEN 2026-12-04, and it is PARTIAL. This page did not exist before this commit** — the lane's
evidence page (`docs/analyzers/typescript.md`, `TYPESCRIPT-FINAL-2026-11-18.md`,
`TYPESCRIPT-D7-WALLS-PROD.md`, `TYPESCRIPT-M12-ADJUDICATION.md`) is tracked and complete, but the
STATE page every sibling lane carries did not. A fresh reader had no single file saying what is
re-measurable and what is only recorded, which is BOOM condition 5's failure. This page fixes that
gap. It does NOT claim a fresh whole-population verdict, because this session did not take one.

---

## 1 · What this session measured, and what it refused to quote

| item | reading | how |
|---|---|---|
| corpus drift vs the declaration | **DRIFTED: 17,372 admitted now against 17,366 declared (+6)**; 41 repos both sides; 0 absent; 1 over cap | `bun run script/m14/ts-r1-corpus-drift.ts` |
| per-repo drift | `sampleapp` 755 → **761** (+6) · `hasura-engine` 2965 → **2964** (−1) | same instrument, `changedRepos` |
| the declaration's own columns | **INCONSISTENT**: per-repo `admitted` sums to **20,258** while `trackedTsFamily` sums to **17,367** and `totals.admitted` says **17,366**. Two repos carry an `admitted` ABOVE their own `trackedTsFamily` — `gql-graphql` 4,152 of 1,678 and `graphql-js` 836 of 418 (exactly 2x each), which is arithmetically impossible | same instrument, `manifestConsistency` |
| per-repo arm on `Grace` | **333 / 333 parsed, 0 failed, 0 degraded**, 15,521 edges, residual **1,021** (369 ambiguous + 652 unresolved), extOK 753, ext? 5, extFAIL 0, bindFAIL 0, causeFAIL 0 | `bun run script/m14/incoming-gate.ts typescript ts,tsx,mts,cts 0 --repo=Grace --index --json` |
| per-repo arm on `Fake` | 1 / 1 parsed, 0 degraded, 5 qualifiedName aliases, 2 owner rows (both resolved) | same command, `--repo=Fake` |
| **whole population (`--index`, 0 cap)** | **NOT TAKEN — PARTIAL, NO VERDICT.** Three invocations were started and each terminated without writing a row; a fourth and final attempt was stopped on the lead's `STOP` because the box was at 10 lanes against a cap of 8 with ~1.4 GB free. The zero-byte artifacts were DELETED rather than committed, so nothing here can be misread as a run | — |

**The per-repo rows are NOT the lane's residual and are not quoted as one.** 333 files of 17,372 is
1.9% of the population, and clause 3 is defined over the whole admitted set. The `Grace` row is
recorded because it is what a *completed* invocation of this gate looks like on this box at this
revision — it proves the instrument runs and the population is real, nothing about the residual.

**The drift is not cosmetic and it is not this lane's to fix.** The declaration's population string
is embedded in every one of its six `causeRulings`; a ruling measured over `parsed=17366/17366` no
longer matches a run over 17,372, so clause 3 must REFUSE those rulings on any fresh arm until the
manifest and the declaration are regenerated together by the canonical sweep (`script/m14/ts-
declaration.ts <arm-log> --served-digest=…`, which is master-owned: this lane may not write its own
input).

## 2 · Clause 3 at this revision

**FAIL, by the gate's own arithmetic, and the reason is the drift above plus the unrun arm.**

The declaration's six rulings (`directory-level-ambiguity`, `declaration-merging`, `mixin-shape`,
`reference-directive`, `grammar-swap-safety`, `no-regex-resolution`) each carry
`population: "parsed=17366/17366 admitted=17366 exts=.ts,.tsx,.mts,.cts index=yes"`. A run that
admits 17,372 produces a different `populationFingerprint`, so `clause3Check`
(`script/m14/incoming-gate.ts:3767`) fails every ruling with "ruled over a DIFFERENT population" —
correctly. The residual the rulings account for is **189,805** (83,355 ambiguous + 106,450
unresolved) plus 3,474 unverifiable external claims, and **that figure is the DECLARATION's, not this
session's measurement.** It is cited here as the recorded state, not as a reading.

## 3 · Clause 6 at this revision

**FAIL, and the gate says which 14 kinds in one line: `0 produced, 0 declared not-expressible`.**

The declaration carries six `causeRulings` and **no per-kind applicability surface** — the
`expressibility` field clause 6 added in `647b61b3e` is absent from every one of them. So the gate
reads all fourteen syntactic kinds (`calls imports extends implements uses references contains
instantiates overrides exports decorates renders mixes_in part_of`) as NOT ANSWERED FOR.

This is a REAL DEFECT in this lane's declaration, not a gate artefact, and the TypeScript grammar
makes the suspicion sharp: the language HAS classes, interfaces, decorators, namespaces and modules,
so the zeroes on `extends` / `implements` / `decorates` / `mixes_in` / `exports` / `part_of` are
almost certainly defects rather than absence. The recorded state says `implements` 275, `decorates`
2,119, `mixes_in` 2, `part_of` 49 are PRODUCED at HEAD — i.e. the analyzer publishes them and only
the declaration fails to answer for them. That is exactly the shape clause 6 exists to catch.

**The refuter's floor, stated because it is what clause 6 can and cannot do:** the grammar-vocabulary
check (`language.nodeTypeCount` / `nodeTypeForId`) can REFUTE a `notExpressible` claim when the
grammar carries a candidate node. Substring matching against a vocabulary can refute; it CANNOT
prove. Absence of a candidate is not evidence the language cannot say a thing.

## 4 · What is re-measurable, with the exact command

```bash
export BB_CORPUS_ROOT=$HOME/bb_tests/repositories

# the drift, first — a residual over a different population is not a residual
bun run script/m14/ts-r1-corpus-drift.ts

# ONE repository, the honest unit for a receiver question (completes on this box)
bun run script/m14/incoming-gate.ts typescript 'ts,tsx,mts,cts' 0 --repo=Grace --index --json

# the WHOLE population — the only run clause 3 may be ruled over
# (dies with exit 134 / OOM in a single process at this lane's scale: see chunked-incoming.cjs's
#  own header. Run it chunked, one repo at a time, in the FOREGROUND, and commit each chunk.)
node script/m14/chunked-incoming.cjs typescript 'ts,tsx,mts,cts' --index --json
```

**A measurement rule this session re-learned:** on a loaded box, `nohup … &` and backgrounded
`execFileSync` invocations here were reaped before writing, leaving 0-byte logs under a completed
exit code. **A run whose artifact is 0 bytes is UNMEASURED, never a pass and never a zero** — check
the file size before reading a number out of it.

## 5 · Open items this session did not close

1. **Whole-population arm not taken.** Clause 3 and 6 cannot be ruled from this page.
2. **The declaration's per-repo `admitted` column contradicts its own total** (20,258 vs 17,366) and
   two repos exceed their own tracked count. Master-owned re-derivation.
3. **No `expressibility` surface on any of the six rulings** — clause 6's whole bar.
4. **`verify-honesty.ts` and `verify-analyzer-hygiene.ts` are fleet-red for reasons recorded in
   `TYPESCRIPT-FINAL-2026-11-18.md` §2** and were NOT re-run this session; that page is the only
   source for those readings and says so.

## 6 · Evidence

- `script/m14/ts-r1-corpus-drift.ts` — this session's instrument (drift + manifest consistency).
- `validation/m14/instruments/typescript/corpus-manifest.json` — the declared population.
- `validation/m14/instruments/typescript/incoming-declaration.json` — the declared residual + six
  rulings.
- `validation/m14/verification/TYPESCRIPT-FINAL-2026-11-18.md` — the last completed whole-population
  round, with its own command beside every number.
- `validation/m14/verification/TYPESCRIPT-D7-WALLS-PROD.md` — the wall ledger.
- `validation/m14/verification/TYPESCRIPT-M12-ADJUDICATION.md` — the differential adjudication.
- `docs/analyzers/typescript.md` — the lane's contract page.
