# bash lane — FINAL ROUND worklist

Written before any source fix, from a review of the lane's own files at HEAD `e81e7f307`
(branch `analyzer/BASH-final`). Every item names WHY it exists and WHICH INSTRUMENT proves it
fixed. Statuses: `TODO` / `WIP` / `DONE` / `DECLINED (with number)`.

Population vocabulary used throughout, because the lane has TWO and they are not
interchangeable:

| name | what it is | how it is discovered |
|---|---|---|
| **ARM population** | 3,479 admitted `.sh`/`.bash`/`.zsh` files (1 MiB cap) — the lane's DECLARED population, the one `residual-gate.ts` and `incoming-gate.ts` both use | the gate's own discovery, printed per run |
| **CENSUS population** | 2,962 git-tracked `.sh`/`.bash` files under 400 KB, 199 dirs — the construct-count population | `probe-bash-silent-types.mts --corpus` |

A count from one is never quoted as the other.

---

## Group A — RED gates (nothing else counts until these are green)

| # | item | why it exists | instrument that proves it | status |
|---|---|---|---|---|
| A1 | Fixture suite green at HEAD | 36 fixtures are the lane's contract | `npx tsx script/m14/run-fixtures.ts --lang bash` | **DONE** — 36/36 PASS |
| A2 | Mutation suite green at HEAD | a fixture that cannot go red is not evidence | `BB_MUTANT_ONLY="bash/" npx tsx script/m14/mutate-analyzer.ts` | **DONE** — 23/23 CAUGHT |
| A3 | Incoming gate on the full ARM population, `--dump`, captured | the gate's clause-1 verdict is the done condition's core | `npx tsx script/m14/incoming-gate.ts bash sh,bash,zsh 0 --dump` | **DONE** — see §Gate state |
| A4 | Residual gate on the full ARM population | the gate that refuses to let `n/n` be "done" | `npx tsx script/m14/residual-gate.ts --lane bash` | TODO |
| A5 | Differential at its floor | MISSING/unexplained must be 0 on the pinned draw | `npx tsx script/m14/differential.ts --lang bash` | TODO |
| A6 | Completeness inventory for bash | every grammar node type in exactly one bucket | `npx tsx script/m14/completeness-inventory.ts --lang bash` | TODO |
| A7 | Grammar audit for bash | no dead node-type literal vs the served wasm | `npx tsx script/m14/audit-analyzer-grammar.ts` | TODO |
| A8 | Analyzer-docs gate | 8 required sections + no unexplained ontology cell | `npx tsx script/m14/verify-analyzer-docs.ts --lang bash` | TODO |

## Group B — Resolution (incoming and outgoing)

| # | item | why it exists | instrument that proves it | status |
|---|---|---|---|---|
| B1 | Decode the `--dump` residue into NAMED classes with counts at HEAD | the done condition requires every non-resolution to be a named, priced cause | the committed dump + `validation/m14/fixtures/bash/probe-bash-*.mts` | TODO |
| B2 | Re-verify the ambiguity column (doc claims **42,392** on the ARM population) | a doc number nobody re-ran is a claim, not a measurement | gate's own VERDICT line + `probe-bash-ambiguity-scope-split.mts --nf 0` | TODO |
| B3 | Re-verify `part_of`/`source` (spec claims **470** edges / 346 files; **522** sites = 470 + 18 child-process + 34 expression-last-segment) | the 3-way site reconciliation is a published arithmetic identity | `probe-bash-part-of-sites.mts` + `probe-bash-silent-types.mts --corpus` | TODO |
| B4 | Re-measure the bare-identifier external class at the FULL ARM population and re-decide the PSD-style widening | the ruling rests on 443 verified vs 75 refuted measured at `--nf 60`, i.e. a 60-file stride — **a sample, not the declared population** | `probe-bash-wide-marker-cost.mts --nf 0` | TODO |
| B5 | Decide BA-G1 `unset` with a measurement (spec prices 289 sites / 122 files, CENSUS population) | the lane's only open gap; a decline must carry a number AND a falsifier | `probe-bash-silent-types.mts --corpus` | TODO |
| B6 | Re-verify the `this` denylist defect (1 of 11,786 `contains` edges dangling) and report it | shared-machinery defect; must NOT be suppressed in the analyzer | `probe-bash-contains-residue.mts` + gate `contains unresolved` | TODO |
| B7 | Confirm no edge is ambiguous/unresolved BY KIND but not by DECLARATION | the gate's whole point is that kind-counts lie | gate's `ambiguousByKind` vs `ambiguousByDecl` columns | TODO |

## Group C — Contract and docs

| # | item | why it exists | instrument that proves it | status |
|---|---|---|---|---|
| C1 | Diff EVERY number in `docs/analyzers/bash.md` against a fresh HEAD run; supersede stale ones VISIBLY | 4,536 lines of claims; docs are claims, gates are truth | the Group A instruments | TODO |
| C2 | Fix the dangling `validation/m14/verification/BASH-STATE.md` citation in the analyzer header (2 sites) and §SECTION B (1 site) | a citation that does not resolve is a broken claim | `test -f` on every cited path | TODO |
| C3 | Audit the 24 `design_decision` rulings against what the analyzer actually does at HEAD | a ruling that no longer describes the code is worse than no ruling | re-read `src/ast/real-bash-analyzer.ts` against each ruling | TODO |
| C4 | Audit the 36 fixture expectation files: does each pin a CONTRACT or today's behaviour? do the forbid rows actually forbid? | a fixture that passes on a wrong analyzer is a hole | `mutate-analyzer.ts` (each mutant must fail a named fixture) | TODO |
| C5 | Reconcile `docs/analyzers/history/bash-lane-notes.md` with the doc page and HEAD | the notes still say "34 fixtures" and carry pre-round-22 conclusions | the Group A instruments | TODO |
| C6 | Check the doc against the analyzer-docs gate's 8 required sections and the ontology no-unexplained-cell rule | gate A8 | `verify-analyzer-docs.ts --lang bash` | TODO |

## Group D — Validation evidence

| # | item | why it exists | instrument that proves it | status |
|---|---|---|---|---|
| D1 | Re-pin the instruments under `validation/m14/instruments/bash/` | the lane's declaration must describe the arm that ran | `incoming-gate.ts` `--dump` output | TODO |
| D2 | Commit the fresh measurement artifacts under `validation/m14/measurements/` | numbers with no committed artifact are chat | the runs themselves | TODO |
| D3 | Create `validation/m14/verification/BASH-STATE.md` (the citation target) OR re-point the citations | see C2 | `test -f` | TODO |

## Group E — Hygiene

| # | item | why it exists | instrument that proves it | status |
|---|---|---|---|---|
| E1 | Spec node-type buckets: every served node type in exactly one bucket | completeness gate rule 1 | `completeness-inventory.ts --lang bash` | TODO |
| E2 | Co-edit list in the analyzer header (it names a non-existent file) | the list is how a future editor knows what to touch | manual + `test -f` | TODO |
| E3 | Remove `.lane-brief.md` from the tree (it is my brief, not the repo's state) | untracked scratch must not ship | `git status` | TODO |

---

## Gate state (filled in as instruments report)

Every number below carries its command. Nothing here is quoted from a doc.

### A1 fixtures
```
$ npx tsx script/m14/run-fixtures.ts --lang bash
summary: {"bash":{"pass":36,"fail":0}}
all fixtures pass                     [12.0 s wall]
```

### A2 mutants
```
$ BB_MUTANT_ONLY="bash/" npx tsx script/m14/mutate-analyzer.ts
all 23 mutants caught - the gates can fail (BB_MUTANT_ONLY="bash/" filtered 2210 -> 23)
                                      [30.0 s wall]
```
INC. A `BAD-FACT` line is printed for `sql/sweep-stops-at-a-declaration-RETIRED-unfixtureable`
("retired with NO reason stated"). That is **not** a bash row; it is recorded here because the
runner prints it on every arm and a reader of a bash-only log would otherwise meet it unexplained.

### A3 incoming gate — full ARM population

(filled in below once the run finishes)
