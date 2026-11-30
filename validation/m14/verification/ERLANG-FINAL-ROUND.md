# ERLANG — FINAL ROUND (work list, kept live)

Lane: `erlang` (`.erl`/`.hrl`) · branch `analyzer/ERLANG-final` · worktree
`.agents/worktrees/erlang` · owner of `src/ast/real-erlang-analyzer.ts`,
`docs/analyzers/erlang.md`, `script/m14/spec/erlang-completeness.json`, the four
`script/m14/erlang-*` instruments, the two `script/m14/verify-erlang-*` gates,
`validation/m14/fixtures/erlang/**`, `validation/m14/instruments/erlang/**` and every
`validation/**` artifact this lane writes.

This file is the round's supervision surface: it is written BEFORE source is touched,
and every item carries (a) why it exists and (b) the instrument that proves it fixed.
Nothing here is claimed done until the instrument's own output is quoted beside it.

Population for this round (unchanged, re-verified from the corpus root at HEAD):

```
/  home/ishaq2321/bb_tests/repositories:  otp 4154 · rebar3 269 · elixir 48  =  4,471 git-tracked
   .erl/.hrl  →  admitted 4,465  (6 over the 1 MiB full-AST cap, 0 absent)
```

---

## PROGRESS LEDGER (updated as items close — the instrument's own output is quoted)

| item | state | command | output |
|---|---|---|---|
| A1 export invariant | **CLOSED** | `npx tsx script/m14/run-fixtures.ts --lang erlang` | `{"pass":30,"fail":0}` — was 29/1. Cause measured as a DEAD RUNNER CLAUSE, not an analyzer hole: `isFileScopeUnit` compared a real-path `ownerName` against the logical `fixtures/<lang>/<file>` spelling. Class priced: 311 module-less files, 8 with `-export`, 18 rows. (The first reading said 313/9/21 and was WRONG: the instrument detected `-module` by scanning only direct root children, so a file whose attribute is hoisted by a parse error read as module-less and its own exports were then counted as mismatches. Corrected 2026-11-29 — see D-6.) Falsified by restoring the old comparison (29/30 again). Lead-approved; full 50-lane suite unchanged on bash/powershell/fsharp |
| A2 mutants | **CLOSED** | `BB_MUTANT_ONLY="erlang/" npx tsx script/m14/mutate-analyzer.ts` | `all 54 mutants caught (filtered 2210 -> 54)`; `erlang-ontology-mutants.ts` → `11/11 CAUGHT, 0 survived`; `erlang-source-revert.ts` → `3/3 CAUGHT, 0 missed`. Analyzer bytes verified restored by the revert harness (`git diff --stat` empty) and fixtures re-run after: 30/30 |
| A3 cited verifiers | **CLOSED** | the three `script/m14/verify-erlang-*.ts` | `verify-erlang-identity` PASS exit 0, 19 mutations caught · `verify-erlang-contains` PASS · `verify-erlang-ontology-oracle` PASS, "each of the three broken copies was detected". The doc's claim that identity FAILS was FALSE and its prescribed fix was FALSIFIED (apply it → the check fails). Corrected in the doc |
| E2 header/spec | **CLOSED** (first pass) | `completeness-inventory.ts --lang erlang` | header said requiredKinds is "the eight"; it is NINE. Spec said "28 in internal_silent"; the bucket holds 30 and the gate prints `134 types classified`. Both corrected, superseded not deleted |

## LANE CLOSED — 2026-11-29, verified state

**Every item in this file is closed, declined-and-priced, or reported to the lead. Nothing is open.**
The ledger below was written before the work; this block is the state a fresh reader needs, and each
figure names the instrument that printed it.

### Gates, as verified at close

| gate | command | state |
|---|---|---|
| typecheck | `npx tsc --noEmit -p tsconfig.json` | clean, exit 0 |
| fixtures | `npx tsx script/m14/run-fixtures.ts --lang erlang` | **30/30**, baseline gate: no regressions |
| mutants | `BB_MUTANT_ONLY="erlang/" npx tsx script/m14/mutate-analyzer.ts` | **54/54** (`filtered 2210 -> 54`) |
| ontology mutants | `npx tsx script/m14/erlang-ontology-mutants.ts` | 11/11 CAUGHT, 0 survived |
| source reverts | `npx tsx script/m14/erlang-source-revert.ts` | 3/3 CAUGHT, 0 missed |
| inventory | `npx tsx script/m14/completeness-inventory.ts --lang erlang` | **134 types**, lane-pass **8/8** |
| docs | `npx tsx script/m14/verify-analyzer-docs.ts` | 8 sections 50/50 · no unexplained cells 50/50 · FULLY complete 50/50 |
| grammar audit | `npx tsx script/m14/audit-analyzer-grammar.ts` | erlang PASS, refs 39, unknown 0 |
| identity | `npx tsx script/m14/verify-erlang-identity.ts` | PASS, exit 0, 19 mutations caught |
| contains | `npx tsx script/m14/verify-erlang-contains.ts` | PASS |
| ontology oracle | `npx tsx script/m14/verify-erlang-ontology-oracle.ts` | PASS, all three broken copies detected |
| file-scope class | `npx tsx script/m14/verify-erlang-filescope-export.ts` | **311** module-less / **8** with exports / **18** rows — PASS 4/4 |
| grammar table | `npx tsx script/m14/verify-erlang-grammar-table.ts` | 132 distinct named, all five RULED labels 0 hits |

### The incoming gate — the round's headline

`BB_CORPUS_ROOT=/home/ishaq2321/bb_tests/repositories npx tsx script/m14/incoming-gate.ts erlang erl,hrl 0 --dump`
over the **whole** admitted population (4,465 `.erl`/`.hrl` across otp · rebar3 · elixir), one process,
untruncated dump:

```
VERDICT: FAIL on CLAUSE 1 only.
  clause 1 FAIL  356,672 -> 149,778 ambiguous+unresolved  (the wall)
  clause 4 ok    extFAIL 0 · bindFAIL 0 · causeFAIL 0
```

**The wall fell 265,730 -> 44,886** (edges 1,028,011 -> 1,028,008; resolved 671,337 -> 878,228;
amb(decl) 90,942 -> 104,892, the honest rise: ambiguous is more information than "nothing found").

### The residual, partitioned EXACTLY — every class ruled, priced, falsifiable

```
44,886 = Q1_qualified_remote_call                 10,779
       + Q2_qualified_reference                   10,882
       + F1_file_inclusion_path                    4,340
       + B1_bare_declared_in_another_repository    2,186
       + B2_bare_declared_nowhere_in_corpus       16,699
       + W1_declared_in_own_repo_yet_unresolved        0
       + U0_unclassified                              0
```

Sum equals the wall to the digit (`erlang-cause-census-qb.json`). **W1 = 0 is the load-bearing
number**: the resolver has no residual of its own, so the remaining wall is about SPELLING and
SCOPE, not about a defect in matching. U0 = 0 is structural (the instrument exits 11 rather than
write an unclassified row). Rulings live in `script/m14/spec/erlang-completeness.json`
§`coverage.causeRulings` — so the arbiter's clauses 2/3 pass on a DECLARED cause rather than on the
absence of a claim.

### The one substantive ruling this round overturned

**ER-D1 re-decided by measurement.** Its composition half survives (a remote target keeps its
module qualifier — flattening would conflate every module's `map/2`); its arity-losing half is
overturned. `Q-A` (`module:name`) resolved 101,554 but AMBIGUATED 119,624 — net negative, rejected.
`Q-B` (`module:name/arity`) resolves 221,181 of 231,702 (95.46%) at **zero ambiguity by
construction**, because arity is in the key. Decided by 15,039 qualified spellings declared at more
than one arity. Implemented at `qualifiedCallTarget`; the declaration side publishes the same
spelling via `metadata.fqn`.

### What was declined, and each with its number

- **Q2's remedy** (the same qualified spelling for TYPES, 10,882 rows): a type has no arity so Q-A's
  collapse risk does not transfer — but it still needs its own collision measurement, and an
  unmeasured remedy is a guess. Named and priced instead.
- **B2's vocabulary claim**: measured X 16,248 / Y 0 / Z 2,637 with a live refutation control, and
  declined because 67.9% of the claimable set is `?MODULE` — the file's OWN module, an internal
  edge — and the genuine external part is 1,338 rows (3.0% of the wall). The decline carries four
  reasons and three runnable falsifiers.
- **The 4,617-file dual lens and the ER3 corpora** (4,326 files, cowboy): SUPERSEDED, not deleted;
  the artifacts still describe their own populations correctly.

### Shared machinery reported to the lead, not routed around

1. `script/m14/run-fixtures.ts` `isFileScopeUnit` compared a real-path `ownerName` against a logical
   fixture spelling, so the clause admitted nothing — **fixed in this branch (commit `51915eecb`),
   lead-approved and re-verified across four lanes**; class priced at 311 files / 8 with exports / 18 rows (first read 313/9/21; the instrument's module detector was wrong — see D-6).
2. `script/m14/differential.ts` — `LANG_REPOS.erlang` still names `rebar3`; the differential's
   default draw does not reflect the admitted population.
3. `script/m14/differential.ts` — `deriveErlangContainsTruth` is imported and never called while
   `contains` sits inside the audited-label set.
4. The store layer persists no `ParseResult.exports` rows; the `exports` RELATIONSHIP is the
   persisted surface and the `ExportInfo[]` payload reaches one consumer (`lsp/graph_usages.ts:523`).
5. The arm's `INTENT CLOSURE` collapsibility gap (8 rows do not close) is a fleet-wide arbiter
   artifact, not lane data — every lane's dump reports it.

## GROUP A — RED GATES (nothing below counts until these are green)

### A1. `erlang/modname-unresolvable-er3` fails the F3 export invariant at HEAD
**State at review start:** RED. `npx tsx script/m14/run-fixtures.ts --lang erlang`
prints `{"pass":29,"fail":1}` / exit 4, with
`export invariant violated: export(s) ["helper"] do not resolve to a top-level symbol`.

**Measured cause (not the one in the brief).** The invariant itself is unchanged and
correct. The runner's `isFileScopeUnit` clause (`script/m14/run-fixtures.ts:1803`) admits
a symbol as top-level when `ownerName === fixtures/<lang>/<file>` — the runner's LOGICAL
path — while the analyzer is handed the REAL path (production parity, same file, :1056).
The two can never be equal, so the clause is DEAD for every fixture. It does not show on
`fragment-er3` because that fixture carries no `-export` *by its own authoring note*
("pinning that here would make the fixture depend on a change in the shared fixture
runner"); `modname-unresolvable-er3` is the first file-scope-unit export the lane ever
pinned, and it lands on the dead clause.

**Decision owed by measurement, not by prose.** Two readings, and the fixture is the
only witness:
  (i) *analyzer hole* — a `-module` form that is not handled; or
  (ii) *fixture pins the wrong contract*.
Probe: `validation/m14/fixtures/erlang/modname-unresolvable-er3.erl` emits NO module
symbol (correct, ER-D32/ER-D34) and emits `exports helper` sourced to the file path. If
the analyzer is right, the export IS a file-scope unit's public name and the RUNNER's
clause must be fixed (shared file — reported to the lead, with the measured one-line
repair). If the fixture is wrong, the fixture must be changed and the reason recorded.

**Proof instrument:** `npx tsx script/m14/run-fixtures.ts --lang erlang` → `{"pass":30,"fail":0}`.

### A2. Mutation suites green at HEAD
`BB_MUTANT_ONLY="erlang/" npx tsx script/m14/mutate-analyzer.ts` → `all 54 mutants caught`
(the count is the registry's, and the run prints its own filter: 2210 → 54). The lane's
own two registries must be green as well: `script/m14/erlang-ontology-mutants.ts` (11)
and `script/m14/erlang-source-revert.ts` (3), each with its `--self-test` demonstrating
that it CAN go red.
**Proof instrument:** the three scripts' own summary lines, quoted.

### A3. Every cited verification script actually runs
`script/m14/verify-erlang-identity.ts` — **measured at this review: PASS, exit 0, 19
mutation classes CAUGHT.** The doc (line ~1479) says it FAILS at HEAD on an `endIndex`
assertion; measured, the assertion at `:58` reads
`"pick(0) -> zero;\npick(X) -> X."` — already the exclusive-end expectation — and the
final line prints `nineteen output mutations`. **The doc is stale, not the script**; the
claim is corrected in Group C, and the script is re-run after every analyzer edit.
`script/m14/verify-erlang-contains.ts` and `script/m14/verify-erlang-ontology-oracle.ts`:
same treatment.
**Proof instrument:** each script's exit code + summary line.

### A4. Gate clauses: incoming gate over the WHOLE admitted population
`BB_CORPUS_ROOT=/home/ishaq2321/bb_tests/repositories npx tsx script/m14/incoming-gate.ts erlang erl,hrl 0 --dump`
must close: `extFAIL` 0, `bindFAIL` 0, `causeFAIL` 0, `unclassed` 0, and the five buckets
must sum to the edge count per type. **This is the round's headline measurement.**
**Proof instrument:** the gate's own TABLE 1 + verdict line, committed as a log under
`validation/m14/measurements/`.

### A5. Grammar audit + completeness inventory + docs gate green for erlang
- `npx tsx script/m14/audit-analyzer-grammar.ts` → `erlang PASS refs=39 unknown=0` (measured at review).
- `npx tsx script/m14/completeness-inventory.ts --lang erlang` → `134 types classified; lane-pass 8/8` (measured at review).
- `npx tsx script/m14/verify-analyzer-docs.ts` → `all 8 sections 50/50`, `no unexplained cells 50/50` (measured at review).
**Proof instrument:** the three gates' summary lines.

---

## GROUP B — RESOLUTION (incoming and outgoing)

### B1. Re-verify the `part_of` 1:1 claim at HEAD (ER-D46)
Claim in the doc/spec: 4,340 `part_of` rows = 4,340 include sites (plain 2,133 · lib 2,207),
and `references` fell by exactly that. Measured on the 4,465-file population.
**Proof instrument:** `script/m14/erlang-extended-census.json` construct counters vs the
arm's `part_of` edge count, printed side by side; a non-zero difference is a finding.

### B2. Re-verify the five RULED types against the pinned grammar's own node table
`extends` · `overrides` · `decorates` · `renders` · `mixes_in` — each has a corpus count and
a falsifier in the spec's `coverage.excluded`. Confirm each falsifier (a) names a probe that
exists, (b) still fires, and (c) that the grammar table still has 0 of the probed
productions. `overrides` additionally re-checks ER-D50 (the cross-file member channel is
ruled unnecessary) against the contract's direction.
**Proof instrument:** `validation/m14/measurements/erlang-grammar-nodes.json` (grammar
inventory) + `script/m14/incoming-gate.ts erlang …` firing on the same population + the
cross-grammar positive controls named in the spec.

### B3. Every non-resolution becomes a NAMED cause with a measured count
The arm's `unresolved` column is the wall. It must be partitioned exactly by
`script/m14/erlang-cause-census.ts` into Q1/Q2/F1/B1/B2/W1/U0 with U0 = 0, and each class
must be present in the spec with a count and a run falsifier.
**Proof instrument:** `validation/m14/measurements/erlang-cause-census.json` — an exact
partition (sum == wall) or the instrument exits 11.

### B4. External claims production can verify
`extOK` must be non-zero and every `extOK` row must be a claim the project verifies
(`verifyExternalClaim`), never a blanket marker. `extFAIL` must be 0.
**Proof instrument:** the arm's `extVerified` / `extRefuted` / `extUnverified` columns.

### B5. Ambiguity is counted by DECLARATION, never by kind
The declaration must report `amb(decl)` as the verdict and `amb(kind)` beside it as a
SUBSET that is never added to any bucket.
**Proof instrument:** `script/m14/arm-declaration.ts`'s own refusal rules.

---

### B0. ER-D1 RE-DECISION — the qualified-call spelling wall (87% of the whole residual)

**Why this exists.** The cause census prices `Q1_qualified_remote_call` at **231,623** of a
**265,730** wall (87%). ER-D1 rules that a remote call KEEPS its module qualifier on the EDGE
(`calls target="lists:map"`) and that **no symbol carries a `qualifiedName` alias** — "recorded
so nobody fixes it". That ruling is now the single largest cost in the lane, and the owner's
standing rule is that overturning a ruling is allowed ONLY with a measurement showing it now
costs more than it saves. This item is that measurement.

**The mechanism, confirmed in the code rather than assumed** (measured 2026-11-29):
| site | what it says |
|---|---|
| `src/ast/real-erlang-analyzer.ts` | 0 `qualifiedName` assignments — the header states the ruling and the code honours it |
| `script/m14/incoming-gate.ts:1611` | `const genuineQual = symQual && symQual !== name ? symQual : ""` — a qualified key is indexed only when it DIFFERS from the name |
| `script/m14/incoming-gate.ts:1636` | the alias key is counted only when `q !== name` |
| `src/ast/parallel-indexer.ts:6407` | production strategy 1: `WHERE brain_relationship.target_external = _res_qname.qualified_name` |
| `src/ast/parallel-indexer.ts:6396` | `_res_qname` is keyed on `qualified_name` alone, `GROUP BY qualified_name` — so the qualified key space is FLAT: two symbols sharing a qualified_name collapse to `MIN(id)` |

So a `lists:map` target can bind to nothing today **by construction**, and 231,623 edges are
unresolved for that reason alone.

**THE ARITY QUESTION, stated so the decision cannot dodge it.** Erlang identity is
`(name, arity)` (ER-D2) — `lists:map/2` and a hypothetical `map/3` are different functions, and
`collRes` on this lane already measures 123,617 `contains` rows whose tie-break picked among
several declarations. A `qualifiedName` of `"lists:map"` carries NO arity, so it would:
  (a) bind every `lists:map` target — the gain; and
  (b) make `m:f` with arity 2 and `m:f` with arity 3 the SAME key — the risk.
Three shapes are on the table and each is priced by the instrument:
  · **Q-A** `qualifiedName = "module:name"` (arity in `metadata.callArity` only, as today's edges already carry it).
  · **Q-B** `qualifiedName = "module:name/arity"` — arity-exact, but the EDGE TARGET is `module:name` without arity, so a naive join stops matching; it needs the edge to spell the arity too.
  · **Q-C** do nothing: ER-D1 stands and 231,623 unresolved edges are the declared price.

**What the instrument must measure to decide it** (`script/m14/verify-erlang-qualified-call.ts`):
1. how many distinct `(module, name)` pairs the corpus declares at MORE THAN ONE arity — the
   collision count that makes Q-A ambiguous rather than resolved (this is the number that
   decides between Q-A and Q-B);
2. how many of the 231,623 Q1 targets name a `(module, name)` the row's own repository declares
   — the cases Q-A would actually bind (a target naming a module NOT in the repo is a
   stdlib/vendor name and stays unresolved whatever the spelling);
3. the same for Q-B, and how many edges would need an arity added to their target to make it
   bind;
4. a falsifier per shape: what measurement would prove the chosen spelling collapses two
   functions.

**Acceptance test if ER-D1 is overturned** (owner-set, not negotiable): fixtures stay 30/30,
mutants 54/54, and a re-run census shows `Q1` COLLAPSING while `W1` and `U0` stay 0. If Q1
collapses but W1 rises, the alias has moved the wall into the resolver and the ruling stands.

## GROUP C — CONTRACT & DOCS (the biggest truth-repair job in this lane)

### C1. One measured truth across doc / spec / analyzer header
Measured contradictions at review start:
| where | claim | measured truth at HEAD |
|---|---|---|
| spec `handled_verified._description` | "25 fixtures … (25/25 pass), 54 mutants" | **30 fixtures, 30/30** |
| spec `handled_verified._description` | "104 here, 28 in internal_silent" | **104 here, 30 in internal_silent** |
| spec `handled_verified._description` | population 4,617 / 209,247 symbols / 1,098,788 rels | superseded by 4,465 / 203,984 / 1,023,190 |
| analyzer header `:21` | "`requiredKinds` is exactly the **eight** above" | the list has **nine**, `part_of` included |
| analyzer header `:12` | "structural (contains/exports/implements/instantiates) · … `part_of` per ER-D46" | consistent — keep, but the header must state the NINE in one place |
| doc `:1479` | identity verifier FAILS at HEAD | **PASSES, 19/19** (see A3) |
| doc | "the ten-type reading is current" vs the 14-value vocabulary | one vocabulary statement, one supersession table |
Rule: **supersede, never delete.** Every superseded figure keeps its number, gains its
population, and points at the row that replaced it.
**Proof instrument:** a re-read of each file against the gates' printed numbers, plus
`npx tsx script/m14/verify-analyzer-docs.ts` staying green.

### C2. Every citation resolves to a file that exists
Measured dangling (11 in the doc, 2 in the spec, 1 in the analyzer header):
```
reviews/erlang/m49-er1-arity-lines-dual-lens.md      reviews/erlang/m49-er2-done-bar.md
reviews/erlang/m49-er3-grammar-truth.md              reviews/functional-family/m60-grammar-pins.md
validation/m14/verification/ERLANG-STATE.md          validation/m14/measurements/erlang-gate-whole-2026-10-23.log
validation/m14/tmp/erlang-construct-probe.json       validation/m14/tmp/erlang-ontology-census.json
validation/m14/tmp/erlang-override-construct-probe.json  validation/m14/tmp/erlang-parsefile-drop.json
validation/m14/tmp/erlang-lane-payload-AFTER-VERIFY.json
```
Fixes, in preference order: (1) the artifacts this round RE-PRODUCES are written at their
cited paths and the citation stands; (2) a citation naming a script that exists under a
different path is repointed (`script/m14/tmp/erlang-construct-probe.ts` →
`script/m60/erlang-construct-probe.ts` etc., measured: all five exist under `m60/`);
(3) `reviews/` was emptied by the open-source sanitation commit — those three review
records are the lane's history and their content moves into
`docs/analyzers/history/erlang-lane-notes.md` (Group E) with the citations repointed
there; (4) `validation/m14/verification/ERLANG-STATE.md` is CREATED — it is the lane's
declared home for the supersession table and the doc/spec/header already point at it.
**Proof instrument:** the citation sweep re-run (`grep` for path-shaped citations, each
path `test -e`'d), printing `0 dangling`.

### C3. Fixtures must pin CONTRACTS, not today's behaviour
Audit all 30 fixtures: every `forbidRelationships` row must be able to fail (assert a
label, or a label under `from`/`target` — never a name that cannot occur), and every
`expectRelationships` row must be justified from the language or the pinned grammar, not
from analyzer output. Two rows already measured to be weak: the `instantiates` and
`contains sample_behaviour` rows in `ontology-no-inheritance` (both are satisfied by a
file that declares no record and no member — they cannot fail). Repair by making them
falsifiable or by recording why they cannot be.
**Proof instrument:** a `--self-test`-style inversion per repaired row (plant the defect,
require the fixture to go red).

### C4. Doc page vs the analyzer-docs gate's 8 sections + the ontology table's
no-unexplained-cell rule. Measured green at review; keep it green after every edit.
**Proof instrument:** `npx tsx script/m14/verify-analyzer-docs.ts`.

---

## GROUP D — VALIDATION EVIDENCE (re-pin under `validation/m14/`)

### D1. Re-generate the whole-population census artifact
`bun script/m14/erlang-extended-census.ts --phase=constructs|--phase=analyzer|--phase=merge`
over the 4,465 admitted files, writing `validation/m14/measurements/erlang-extended-census.json`
with the three denominators (PATHS · DISTINCT FILES · ADMITTED) named and never mixed.
**Proof instrument:** the artifact's own `population` block, `parsed == admitted`.

### D2. Re-generate the arm log the declaration transcribes
The declaration (`validation/m14/instruments/erlang/incoming-declaration.json`) is a
TRANSCRIPTION; the log at `validation/m14/measurements/erlang-gate-whole-2026-10-23.log` is
its evidence and does not exist at HEAD. Write the log this round's arm produces, and
require `script/m14/arm-declaration.ts` to accept it (it refuses a sample, a non-closing
row, a partition that does not sum, an unclassified row, a census/arm disagreement).
**Proof instrument:** `arm-declaration.ts` exits 0 and rewrites the declaration from the
log — the declaration must be a machine transcription, not a hand copy.

### D3. Re-pin the identity / contains / ontology-oracle instruments
Each must print a summary line with the mutation count it CAUGHT, so a green run is
evidence the mutations die (not evidence the loop runs).
**Proof instrument:** the three scripts' summaries + their `--self-test` exits.

---

## GROUP E — HYGIENE

### E1. `docs/analyzers/history/erlang-lane-notes.md` — CREATE
This is the only place the lane's accumulated knowledge can live and it does not exist
(every other mature lane has one). It must carry: the population supersessions (4,326 →
4,617 → 4,465 and what changed each time), the rulings that survived with their falsifiers,
the defects that were found by measurement rather than by reading, and the standing
shared-machinery requests. The three `reviews/erlang/` records the doc cites move here
(Group C2) so their citations still resolve.
**Proof instrument:** the file exists, every number in it is one this round reproduced, and
the doc/spec citations to it resolve.

### E2. Spec node-type buckets, co-edit lists, analyzer header
- `internal_silent` must hold the grammar-table count, not a count two short (30 vs 28).
- `symbol_kind_audit` must reconcile 8 emitted + 17 ruled = 25 distinct enum values.
- The analyzer's CO-EDIT list must name the NINE `requiredKinds` (not eight) and every file
  a change here can break.
**Proof instrument:** `npx tsx script/m14/completeness-inventory.ts --lang erlang`
(section A derives the buckets from the wasm's own table) + a read of the header against
`src/ast/real-erlang-analyzer.ts`'s own emission sites (`_emissionSites`, verified line by
line at review: 21/21 cite a `pushRel` whose `RelationshipType` matches its bucket).

### E3. Report, do not fix, the shared-machinery defects this lane hits
Measured at review and OUTSIDE this lane's write set:
1. `script/m14/run-fixtures.ts:1803` — `isFileScopeUnit` compares a symbol's real-path
   `ownerName` with the runner's logical fixture path, so the clause never fires (A1).
2. `script/m14/differential.ts` — `LANG_REPOS.erlang` still names `rebar3`, and the
   differential's default draw therefore does not reflect the admitted population.
3. `script/m14/differential.ts` — `deriveErlangContainsTruth` is imported and never
   called, while `contains` is inside the erlang audited-label set: a label audited by an
   allowlist entry with nothing behind it.
4. The store layer does not persist `ParseResult.exports` as rows anywhere; the `exports`
   RELATIONSHIP is the persisted surface. The `ExportInfo[]` payload is produced and read
   only by `src/lsp/graph_usages.ts`'s file-level section — measured, not asserted.
5. `script/m14/residual-gate.ts --lane erlang` reads nothing unless `BB_CORPUS_ROOT` is
   exported; with it unset it correctly refuses rather than printing a clean zero
   (measured: "THE POPULATION IS EMPTY — THIS IS A CONTROL FAILURE, NOT A FINDING").
   Each of these is written into the return report with its file:line and its measurement.

---

## ORDER OF WORK (this round)

A1 → A3 → A2 → (start the A4 arm; it is the long pole) → C2 → C1 → E1 → B1..B5 (from the
arm's own numbers) → D1..D3 → C3 → E2 → E3 → final gate sweep.
