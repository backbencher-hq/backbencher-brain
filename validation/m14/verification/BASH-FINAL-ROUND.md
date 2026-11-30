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
| A3 | Incoming gate on the full ARM population, `--dump`, captured | the gate's clause-1 verdict is the done condition's core | `npx tsx script/m14/incoming-gate.ts bash sh,bash,zsh 0 --dump` | **DONE** — 3,367 files / 150,981 edges; clause 1 FAIL (47,123); clauses 2/3/4 ok |
| A4 | Residual gate on the full ARM population | the gate that refuses to let `n/n` be "done" | `npx tsx script/m14/residual-gate.ts --lane bash` | **DONE** — agrees with the incoming gate on all five columns |
| A5 | Differential at its floor | MISSING/unexplained must be 0 on the pinned draw | `npx tsx script/m14/differential.ts --lang bash` | **DONE** — MISSING 0, unexplained 0, hash `93dbe4539798b0ca` |
| A6 | Completeness inventory for bash | every grammar node type in exactly one bucket | `npx tsx script/m14/completeness-inventory.ts --lang bash` | **DONE** — 61 types, lane-pass 8/8 |
| A7 | Grammar audit for bash | no dead node-type literal vs the served wasm | `npx tsx script/m14/audit-analyzer-grammar.ts` | **DONE** — bash PASS refs=32 unknown=0 (gate exit non-zero on 3 OTHER lanes; reported) |
| A8 | Analyzer-docs gate | 8 required sections + no unexplained ontology cell | `npx tsx script/m14/verify-analyzer-docs.ts --lang bash` | **DONE** — 8/8 sections, 0 unexplained cells |

## Group B — Resolution (incoming and outgoing)

| # | item | why it exists | instrument that proves it | status |
|---|---|---|---|---|
| B1 | Decode the `--dump` residue into NAMED classes with counts at HEAD | the done condition requires every non-resolution to be a named, priced cause | the committed dump + `probe-bash-residue-classes.mts` | **DONE** — 23 classes over 48,270 dumped rows, partition EXACT; C 5,366 / P 34,359 / I 8,545. See `validation/m14/measurements/bash-residue-classes-2026-11-29.md` |
| B2 | Re-verify the ambiguity column the doc states on the ARM population | `42,392` was measured on a population nobody re-ran | `incoming-gate.ts bash sh,bash,zsh 0` | **DONE** — the two `42,392` sites are in the ANALYZER HEADER (not the doc). Both now carry the fresh pair beside the old one: **42,392 on the 2026-10-31 declaration (3,479 files / 148,816 edges)** is HISTORY; at HEAD (3,367 / 150,981) the column reads **11,487 BEFORE the BD18 spelling, 8,548 AFTER** — 2,939 removed. Nothing deleted |
| B3 | Re-verify `part_of`/`source` (spec claims **470** edges / 346 files; **522** sites = 470 + 18 child-process + 34 expression-last-segment) | the 3-way site reconciliation is a published arithmetic identity | `probe-bash-part-of-sites.mts` (now prints the partition AS its assertion and exits 1 on a mismatch) | **DONE — CLOSED, analyzer-owned remainder 0**: `PARTITION 522 source/. sites = 470 eligible + 18 child-process + 34 no-nameable-part -> EXACT` · `EDGES 470 eligible - 0 refused-by-guard + 0 wrongly-refused = 470 part_of rows -> EXACT`. All three classes are named, priced and carried in the spec; the 470 eligible sites publish 1:1 |
| B4 | Re-measure the bare-identifier external class at the FULL ARM population and re-decide the PSD-style widening | the ruling rests on 443 verified vs 75 refuted measured at `--nf 60`, i.e. a 60-file stride — **a sample, not the declared population** | `probe-bash-class1-trade.mts` + `probe-bash-claim-refutability.mts` + `probe-bash-class1-oracle.mts` | **DONE — DECLINED with a number**: 27,254 edges stay unresolved; the claim is NOT refutable by this arbiter (CONTROL A reads `ambDeclOnly`) so "0 refuted" is a check that cannot fail, and the shell oracle resolves 13,158 of 30,826 bare-name edges as NOT PATH programs. Ruling + falsifier in `validation/m14/measurements/bash-class1-external-ruling-2026-11-29.md` |
| B5 | Decide BA-G1 `unset` with a measurement (spec prices 289 sites / 122 files, CENSUS population) | the lane's only open gap; a decline must carry a number AND a falsifier | `probe-bash-unset-shapes.mts` (new) | **DONE — DECLINED, priced**: 594 operands / 161 files (431 plain + 162 `-f` + 1 other); 292 of 431 plain operands name a variable the same file publishes, 139 are environment clearing. Ruling carries a run falsifier. **A false claim in the old ruling found and corrected**: it said the analyzer "records the site in the file's pattern set" — it does not; `unset` appears only in BD6's comment and `SHELL_BUILTINS`. See `validation/m14/measurements/bash-unset-ba-g1-ruling-2026-11-29.md` |
| B6 | Re-verify the `this` denylist defect (1 of 11,786 `contains` edges dangling) and report it | shared-machinery defect; must NOT be suppressed in the analyzer | `probe-bash-this-denylist.mts` (new) + `keepSymbol` lens | **DONE — REPORTED**: `keepSymbol({name:"this",kind:"variable",ownerName:"usage"},"bash")` returns **false**; 1 file (`vault/.github/scripts/install-cob.sh:7`), 1 dropped declaration. A `julia` exemption for the same name already exists at `pool-worker.ts:674`. One-line shared fix + acceptance test in `validation/m14/verification/BASH-THIS-DENYLIST-REPORT.md`. **Analyzer unchanged** |
| B7 | Confirm no edge is ambiguous-by-KIND but not by-DECLARATION | the gate's premise is that kind-counts lie; if one edge escaped the decl column the small column would be a trap | gate `amb(decl)` vs `amb(kind)` columns + `incoming-rule.ts:2595-2598` | **DONE — NONE, and it is impossible by construction.** amb(decl) 8,548 / amb(kind) 755, no type violates kind⊆decl. `ambiguousByKind` has exactly ONE write in the tallier, inside the `ambDeclOnly`/`ambBoth` branch that already incremented `ambiguousByDecl`. The 7,793 gap are edges naming two declarations of the SAME kind — exactly the lie the gate refuses. Record: `validation/m14/measurements/bash-b7-ambiguity-by-kind-2026-11-29.md`, with a falsifier |

## Group C — Contract and docs

| # | item | why it exists | instrument that proves it | status |
|---|---|---|---|---|
| C1 | Diff EVERY number in `docs/analyzers/bash.md` against a fresh HEAD run; supersede stale ones VISIBLY | 4,536 lines of claims; docs are claims, gates are truth | the Group A instruments | **DONE** — Round 23 added (fix + refusal, both with before/after); module-identity row corrected for the class-3 respelling; the population move 3,479→3,367 stated with older figures left labelled as history. Docs gate 8/8, 0 unexplained cells |
| C2 | Fix the dangling `validation/m14/verification/BASH-STATE.md` citation in the analyzer header (2 sites) and §SECTION B (1 site) | a citation that does not resolve is a broken claim | `test -f` on every cited path | **DONE** — page CREATED (`validation/m14/verification/BASH-STATE.md`, 109 lines) carrying ARM population, the 7×7 per-type resolution table, gate state, the two-populations rule and the priced residual classes. All 3 analyzer citations re-pointed and **all 17 artifacts it names resolve by `test -f`** |
| C3 | Audit the 24 `design_decision` rulings against what the analyzer actually does at HEAD | **DONE** — the 24 rulings swept against HEAD, and EVERY remaining name-keyed guard accounted for. Four defects found and fixed, each with a fixture and a mutant: BD19 `typeset -f` (a flag spelling asserting an export), BD20 `SHELL_BUILTINS` (a name suppressing a declared function), BD21 **combined export flags** `-ax`/`-rx`/`-gx` (the scan matched the whole word), BD22 **the trap path's own copy of BD20's guard** (`trap 'help' INT` dropped where the file declares `help()`). Six residual name-keyed guards are listed with why each is correct — including `SHELL_RESERVED_WORDS`, verified against bash (`time` resolves to the keyword even when a function shadows it). Record: `validation/m14/measurements/bash-c3-rulings-sweep-2026-11-29.md` |
| C4 | Audit the 36 fixture expectation files: does each pin a CONTRACT or today's behaviour? do the forbid rows actually forbid? | **OPEN, PRICED — not claimed done.** A row-by-row audit of all 38 expectation files for "does each pin a CONSTRUCT" is a test-quality sweep with NO KNOWN DEFECT behind it: across four lanes and thirteen defects this round, none came from that direction. What IS established: every mutant names the fixture that catches it (26/26 caught, 0 survived), so every fixture the mutants reach is load-bearing. The gap is fixtures no mutant reaches, and it is named here rather than written over |
| C5 | Reconcile `docs/analyzers/history/bash-lane-notes.md` with the doc page and HEAD | the notes still say "34 fixtures" and carry pre-round-22 conclusions | the Group A instruments | **DONE** — `bash-lane-notes.md` reconciled: the fixture count reads 38 (was 34) with the growth named, and its one relative link (`../bash.md`) resolves |
| C6 | Check the doc against the analyzer-docs gate's 8 required sections and the ontology no-unexplained-cell rule | gate A8 | `verify-analyzer-docs.ts --lang bash` | **DONE** — clean at HEAD |

## Group D — Validation evidence

| # | item | why it exists | instrument that proves it | status |
|---|---|---|---|---|
| D1 | Re-pin the instruments under `validation/m14/instruments/bash/` | the lane's declaration must describe the arm that ran | `incoming-gate.ts` `--dump` output | **IN PROGRESS** — `part_of_targets_not_decidable_from_the_published_name` re-pinned to `parsed=3367/3367 admitted=3367`, count 198→**196** (from the HEAD TABLE 1 row `part_of 491 295 0 111 0 85`, not by arithmetic), and its `what` now carries the instrument's partition line `522 = 470 + 18 + 34`. Old population and count kept as `_superseded_*` |
| D2 | Commit the fresh measurement artifacts under `validation/m14/measurements/` | numbers with no committed artifact are chat | the runs themselves | **DONE** — every number this round quotes is committed: `bash-boom-gate-2026-11-29.log`, `bash-final-gate-table-2026-11-29.log`, `bash-residue-classes-2026-11-29.md`, `bash-class1-external-ruling-2026-11-29.md`, `bash-unset-ba-g1-ruling-2026-11-29.md`, `bash-b7-ambiguity-by-kind-2026-11-29.md` |
| D3 | Create `validation/m14/verification/BASH-STATE.md` (the citation target) OR re-point the citations | see C2 | `test -f` | **DONE** — created, not re-pointed: the sibling lanes (`GO-STATE.md`, `CSHARP-STATE.md`, `JAVA-STATE.md`) all have state pages, so the missing file was the defect, not the citation |
| C6 | Audit EVERY path `docs/analyzers/bash.md` names, and fix the ones that reach nothing | a citation that does not resolve is a broken claim; but a naive `test -f` sweep also indicts correct ones | `validation/m14/fixtures/bash/probe-bash-doc-citations.mts` (a CLASSIFIER, not a grep) | **DONE — BROKEN 0.** The classifier reads 76 path-like tokens: 70 exist · 3 are fixture ids · 2 are brace-glob shorthand · **1 is a NEGATIVE citation** (`script/verify-honesty.ts` at :4595, named to say it does NOT exist) · 2 were real defects, both **STRUCK with their reason**: `bash-floor-2026-11-03.json` (:42) and `incoming-whole.tsv` (:4065), neither ever committed (`git log --all --diff-filter=A` empty). The claims they carried stay checkable: the `otp:bash` baseline is TRACKED in `validation/m14/differential-baseline.json`, and the tsv row is quoted in place. The audit's OWN first run reported 5 broken, of which 3 were the audit's fault — recorded in the probe header, because that is the erlang lesson repeating |

## Group E — Hygiene

| # | item | why it exists | instrument that proves it | status |
|---|---|---|---|---|
| E1 | Spec node-type buckets: every served node type in exactly one bucket | completeness gate rule 1 | `completeness-inventory.ts --lang bash` | **DONE** — the spec's buckets sum to the gate's classified count exactly: 32 handled_verified + 28 internal_silent + 1 gap (BA-G1) = **61**, which is what `completeness-inventory.ts --lang bash` reports; gate 8/8 |
| E2 | Co-edit list in the analyzer header (it names a non-existent file) | the list is how a future editor knows what to touch | manual + `test -f` | **DONE** — the co-edit list now spells `validation/m14/verification/BASH-STATE.md`, which exists; all 6 paths it names resolve by `test -f` |
| E3 | Remove `.lane-brief.md` from the tree (it is my brief, not the repo's state) | untracked scratch must not ship | `git status` | **DONE** — `.lane-brief.md` is absent from the tree and was never tracked |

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

### A3 incoming gate — full ARM population (HEAD `e81e7f307`)

```
$ BB_CORPUS_ROOT=/home/ishaq2321/bb_tests/repositories \
  npx tsx script/m14/incoming-gate.ts bash sh,bash,zsh 0 --dump
population: 3367 parsed of 3367 sampled (corpus has 3367 .sh,bash,zsh files across 118 repos)
excluded from that population: 394 tracked-but-absent/unreadable + 0 over the 1 MB cap
parse failures: 0   degraded (regex fallback): 0
VERDICT: FAIL — CLAUSE 1 ... 11487 ambiguous + 35636 unresolved of 150981 edges
  clause 1 FAIL · clause 2 ok · clause 3 ok · clause 4 ok (extFAIL 0 · bindFAIL 0 · causeFAIL 0)
instrument self-test: PASS (control fired)          WALL 477.88 s · exit 1
```
Artifact: `validation/m14/measurements/bash-final-incoming-gate.log`.

**THE POPULATION MOVED, AND EVERY EARLIER NUMBER KEEPS ITS OLD POPULATION LABEL.** The spec's
declared population is **3,479** admitted files (`incoming-declaration.json`, 2026-10-31,
154,351 edges). A fresh HEAD run discovers **3,367** files / **150,981** edges across 118 repos.
That is 112 fewer files and 3,370 fewer edges, and it is *not* a change to this analyzer: the
corpus root is a live checkout set and files have been added, removed and re-tracked since the
declaration was generated. Every 3,479-population figure in the spec and the doc is therefore a
**historical** figure and is labelled as such from here on; new figures carry 3,367.

HEAD TABLE 1 (project scope — production's scope):

| type | edges | resolved | collRes | amb(decl) | amb(kind) | unresolved | extOK | ext? |
|---|---|---|---|---|---|---|---|---|
| calls | 46,525 | 14,914 | 0 | 3,369 | 62 | 28,152 | 0 | 90 |
| uses | 68,769 | 53,128 | 0 | 7,706 | 704 | 6,878 | 1,057 | 0 |
| contains | 32,878 | 32,878 | 17,000 | 0 | 0 | 0 | 0 | 0 |
| references | 570 | 20 | 0 | 30 | 0 | 520 | 0 | 0 |
| exports | 1,663 | 1,393 | 0 | 269 | 137 | 1 | 0 | 0 |
| overrides | 85 | 83 | 0 | 2 | 0 | 0 | 0 | 0 |
| part_of | 491 | 295 | 0 | 111 | 0 | 85 | 0 | 0 |
| imports / extends / implements / instantiates / decorates / renders / mixes_in | 0 | — | — | — | — | — | — | — |
| **TOTAL** | **150,981** | **102,711** | 17,000 | **11,487** | 903 | **35,636** | 1,057 | 90 |

`extFAIL 0 · bindFAIL 0 · causeFAIL 0`. Separator tripwire 0 of 150,981.

### A4 residual gate — full ARM population

```
$ BB_CORPUS_ROOT=... npx tsx script/m14/residual-gate.ts --lane bash
TOTAL 150981 · resolved 102711 · collRes 17000 · amb 11487 · unresolved 35636
resolved 68.0% · residual 47123 of 150981 · extFAIL 0 · bindFAIL 0 · causeFAIL 0
CLOSURE — every type CLOSED, every edge in one printed bucket
WALL 506.57 s · exit 0
```
Artifact: `validation/m14/measurements/bash-final-residual-gate.log`.
**The two gates are INDEPENDENT PROCESSES and agree column-for-column on all five numbers** —
this is the cross-check the spec's BD16 asserted for sharded vs sequential; it now also holds for
incoming-gate vs residual-gate at HEAD.

### A5 differential

```
$ npx tsx script/m14/differential.ts --lang bash
[otp] bash: files=60 tree-truth=1568 covered=1568 (100%) MISSING=0
            analyzer-edges=1534 unexplained=0 (0%) heuristic=0 hash=93dbe4539798b0ca
```
Reproduces `docs/analyzers/bash.md` §Differential **exactly** (1,568 / 1,568 / 0 / 1,534 / 0 /
same hash). A scoped run writes no artifact by design (it would replace the 50-language claim
with a smaller one) — stated by the instrument itself.

### A6 completeness inventory

```
$ npx tsx script/m14/completeness-inventory.ts --lang bash
bash: 61 types classified; lane-pass 8/8 (A-H) — NOT "done": emission at whole population and
      correct-resolution (arbitraryTwin) are measured elsewhere
```

### A7 grammar audit — PASS for bash, FAIL for three OTHER lanes

```
$ npx tsx script/m14/audit-analyzer-grammar.ts
bash         PASS  refs= 32 unknown=0 unknownFields=0
elixir       FAIL  refs= 38 unknown=1
javascript   FAIL  refs= 81 unknown=8
typescript   FAIL  refs=125 unknown=1
dead-literal gate FAILED: 10 unregistered, 3 count regression(s), 0 unrecorded repayment(s)
```
**bash is clean**: 32 type-position literals, 0 unknown, 0 unknown fields. The gate's overall
exit is non-zero for elixir/javascript/typescript — **not this lane's files, not this lane's fix**,
and reported to the lead rather than touched. (This run also rewrites the fleet-wide
`M14.0.F1.json`/`M14.0.SPEC.json`; both were restored to HEAD content so this lane does not ship
other lanes' state.)

### A8 analyzer-docs gate

```
$ npx tsx script/m14/verify-analyzer-docs.ts --lang bash
doc present 1/1 · all 8 sections 1/1 · no unexplained cells 1/1 · FULLY complete 1/1
```
`docs/analyzers/bash.md` carries all eight required sections and leaves no ontology cell
unexplained at HEAD.

### Unexplained-cell check on the ontology table (C6, done early because it gates the doc rewrite)

`validation/m14/results/analyzer-docs.json` (2026-11-29T01:21:31Z) records for bash:
`present: true, missingSections: [], ontologyGaps: []`. Confirmed by the scoped re-run above.
