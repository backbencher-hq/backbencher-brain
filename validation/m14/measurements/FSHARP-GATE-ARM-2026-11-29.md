# FSHARP — THE WHOLE-POPULATION ARM (2026-11-29), and what it is NOT

**THIS IS A PER-PROJECT SUM. IT IS NEVER A SINGLE-POPULATION VERDICT, AND NOTHING IN THIS ROUND
READS IT AS ONE.** Two structural reasons, both measured rather than asserted:

1. `script/m14/chunked-incoming.cjs` reads the gate's `TOTAL` row by FIXED COLUMN POSITION, and
   that parser's own header records the defect it was built to survive: `collRes` was inserted
   after `resolved` and the list was not updated, so every column after it shifted by one and
   `extFAIL` silently read `ext?` — a whole-fleet run reported 82 refuted claims where the truth
   was 0 refuted and 82 unverifiable. A fixed-position parser is a parser that can mislabel.
2. The gate's VERDICT is computed PER POPULATION, and its **clause 3** compares each named cause's
   ruling against the run's own population string (`parsed=N/N admitted=N exts=… index=…`). A
   per-repository arm has `admitted=33`, a cause ruling recorded at `admitted=11809` does not match
   it, and clause 3 therefore fails for every cause — correctly. So a per-repo arm's VERDICT line is
   **not** the lane's verdict and must not be quoted as one.

What a per-repo arm IS: the same scope production resolves in. `parallel-indexer.resolveRelationships`
resolves each edge against its OWN PROJECT (`WHERE s.project_id = ?`), so summing per-project rows is
the lane's whole-population reading of the columns that are project-scoped. That is what the table
below is.

## Population, stated exactly

| | count | source |
|---|---:|---|
| repositories carrying F# in the corpus | **26** | `git ls-files` per corpus checkout, `.fs`/`.fsi`/`.fsx` |
| admitted files (whole lane) | **11,809** | the same walk (the gate's own discovery rule: 1 MiB cap, git-tracked) |
| repositories measured HERE | **15 so far** (Argu · Bolero · buckaroo · core · dark · Deedle · elmish · equinox · expecto · Fabulous · Fake · Falco · fantomas · FsAutoComplete · FsCheck) | the ledger's own repo column |
| admitted files measured HERE | **3,428** of 11,809 | the ledger's `parsed of N` per line |

So this artifact is **NOT the whole population**. It is a complete, per-project measurement of the
fifteen projects listed, and it is append-only: the arm resumes and never re-does a finished project
(`.tmp-probe/final/arm.sh`). The raw per-repo lines are beside this file:
`fsharp-arm-repos-2026-11-29.txt` (one line per project: its own TABLE 1 TOTAL row + its population).

## The reading (15 of 26 projects, 3,428 of 11,809 files)

| repo | files | edges | resolved | amb(decl) | unresolved | extOK | ext? | **extFAIL** |
|---|---:|---:|---:|---:|---:|---:|---:|---:|
| Argu | 33 | 4,307 | 2,103 | 609 | 1,127 | 41 | 0 | **0** |
| Bolero | 57 | 9,719 | 4,531 | 1,674 | 2,672 | 216 | 5 | **0** |
| buckaroo | 77 | 6,362 | 2,729 | 330 | 903 | 54 | 0 | **0** |
| core | 422 | 93,314 | 40,345 | 24,656 | 14,203 | 366 | 7 | **0** |
| dark | 284 | 73,170 | 36,186 | 13,249 | 7,356 | 283 | 3 | **0** |
| Deedle | 125 | 33,328 | 16,056 | 5,067 | 8,165 | 159 | 0 | **0** |
| elmish | 17 | 1,166 | 564 | 118 | 290 | 27 | 1 | **0** |
| equinox | 97 | 15,699 | 7,366 | 2,952 | 3,787 | 106 | 4 | **0** |
| expecto | 41 | 7,636 | 4,070 | 540 | 1,409 | 69 | 1 | **0** |
| Fabulous | 1,045 | 61,315 | 26,711 | 14,040 | 15,954 | 2,137 | 41 | **0** |
| Fake | 447 | 53,085 | 28,402 | 5,579 | 10,260 | 248 | 16 | **0** |
| Falco | 31 | 5,372 | 2,179 | 230 | 2,211 | 151 | 6 | **0** |
| fantomas | 312 | 48,803 | 12,183 | 14,357 | 16,978 | 451 | 9 | **0** |
| FsAutoComplete | 376 | 39,873 | 13,246 | 11,673 | 6,991 | 547 | 5 | **0** |
| FsCheck | 64 | 10,687 | 5,368 | 1,518 | 2,399 | 77 | 1 | **0** |
| **SUM** | **3,428** | **463,836** | **202,039 (43.6%)** | **96,592** | **94,705** | **4,932** | **99** | **0** |

`collRes` 21,875 · `bindOK` 11,882 · `bindFAIL` 0 · `causeOK` 53,587 · `causeFAIL` 0.

**THE PARTITION IS PRINTED SO IT CAN BE CHECKED, not asserted.** `collRes` and `amb(kind)` are
SUB-COUNTS reported BESIDE their parents and are NOT terms of the identity — adding `collRes` to the
sum is the arithmetic error a reader will make if the formula is left implicit (the lead made it
while reviewing this file). The identity this table satisfies, and which `arm-sum.py` refuses the sum
without:

```
resolved + amb(decl) + unresolved + bindOK + bind? + bindFAIL
         + extOK + ext? + extFAIL + causeOK + causeFAIL   =   edges
```

checked per project, so a single row that does not close aborts the sum rather than averaging into a
total that looks fine.

## The question this run exists to answer: does the claim HOLD at scale, or does it move?

The externality claim (`FS-P21`, `198f519ad`) was priced on ONE project: Argu, 41 verified /
0 refuted. A claim verified on one 33-file project and refuted at population scale is exactly what
the pre-registered falsifier exists to catch, so here is the reading on fifteen whole projects:

| | 9 projects | **15 projects** |
|---|---:|---:|
| verified (`extOK`) | 1,321 | **4,932** |
| **refuted (`extFAIL`)** | 0 | **0** |
| uncheckable (`ext?`) | 21 | **99** |

**It HOLDS and it does not move: 4,932 verified, 0 refuted, 99 uncheckable across fifteen whole
projects.** The verified count grew 3.7× and the refuted count stayed at exactly zero — which is the
direction the falsifier was written to catch the opposite of. The falsifier was "any
`extFAIL` refutes the rule"; there are none across fifteen projects, and the uncheckable column is 99
rather than 0 — which is the honest number rather than a blank: an `ext?` row is a claim some check
could not reach, and it is reported beside the verified ones exactly so the two are never confused.

The `ext? 99` rows are NOT swept under the sum. They are named in the raw lines, and the reason the
class exists at all is the contract's: a claim on a target with no identifier-shaped owner cannot be
verified or denied by any project lookup, so it is neither a pass nor a failure.

## What the 311 verified claims actually are

The classes that carry the claim are the five bucket-3 classes (`external-type-or-module`,
`external-namespace`, `module-member`, `base-member-external`, `interface-member-external`), and the
claim is honoured only under `languageNamespacePolicy: "strict-absent"` — that is, only where the
run's key space declares NOTHING for the target. So every one of the 4,932 is an edge whose target
names nothing in its own project, whose root is one of the declared platform roots (`System`,
`Microsoft`, `FSharp`), and which the project therefore CONFIRMS as outside itself.

**Not claimed, and still in `unresolved`:** `bare-external` (`printfn`, `failwith`, `Some`,
`ignore` — no root for any list to reach) and the NuGet-dependency surface (Expecto, FsUnit,
Newtonsoft — a project fact a single-file analyzer cannot know). Those are named causes, not claims.

## Reproducing

```bash
export BB_CORPUS_ROOT=/home/ishaq2321/bb_tests/repositories
npx tsx script/m14/incoming-gate.ts fsharp fs,fsi,fsx 0 --repo=Argu     # one project = production's scope
bash .tmp-probe/final/arm.sh                                            # the resumable whole-lane arm
python3 .tmp-probe/final/arm-sum.py                                     # the SUM, refusing a partial as whole
```

`npx tsx script/m14/incoming-gate.ts fsharp fs,fsi,fsx 0` (no `--repo`) is the single-population
form. It was started on 2026-11-29 02:04 and had reached 2,000 of 11,807 files at 865 s when the
process was lost to a host restart at ~03:00; on this 8-core box under a load average of 25-36 with
other lanes running, that is a ~1.5-2 hour run. **A single-process whole-population arm is still
OWED and is named as owed here** rather than implied by the sum.
