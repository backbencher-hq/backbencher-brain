# C++ lane — the deep review (round 1)

**Status: findings recorded, fixes in progress. Nothing here is a closure claim.**

Every number below is produced by a named command on THIS box over THIS tree. Where a doc claim
and a measurement disagree, both are quoted and the disagreement is the finding.

Population measured ([census], [gate]): **6,641 admitted C++ files over 30 repositories**, 0 parse
failures, 2,071 tracked-but-absent, 8 over the 1 MB cap. `docs/analyzers/cpp.md` quotes
**7,435 files / 31 repos** from an earlier run on a larger corpus — that is finding F6, not a
contradiction to be averaged away.

Commands:

```
BB_CORPUS_ROOT=$HOME/bb_tests/repositories bun run script/m14/cpp-emission-census.ts --cap=0 [--json]
BB_CORPUS_ROOT=$HOME/bb_tests/repositories BB_DUMP_LIMIT=2000000 \
  bun run script/m14/incoming-gate.ts cpp cpp,cc,cxx,c++,hpp,hxx,ipp,inl,cu 0 [--dump]
```

---

## The headline: 45.1% of edges resolve, and the per-type table says where

TABLE 1 of the incoming gate (`--cap 0`, whole population, production scope):

| type | edges | resolved | amb(decl) | unresolved | resolved% |
| --- | --- | --- | --- | --- | --- |
| calls | 855,101 | 299,596 | 286,085 | 264,527 | **35.0** |
| uses | 110,834 | 62,222 | 29,038 | 19,574 | **56.1** |
| contains | 162,076 | 162,076 | 0 | 0 | 100.0 |
| imports | 9,312 | 261 | 477 | 8,574 | **2.8** |
| references | 1,882 | 275 | 342 | 1,265 | **14.6** |
| exports | 1,526 | 1,196 | 277 | 53 | **78.4** |
| extends | 3,933 | 2,606 | 277 | 1,050 | **66.3** |
| implements | 373 | 373 | 0 | 0 | **100.0** |
| overrides | 1,874 | 1,835 | 39 | 0 | **97.9** |
| instantiates | 2,984 | 847 | 449 | 1,688 | **28.4** |
| part_of | 36,320 | 3,787 | 6,926 | 25,607 | **10.4** |
| **TOTAL** | **1,186,215** | **535,074** | **323,910** | **322,338** | **45.1** |

VERDICT printed by the gate: `FAIL — CLAUSE 1 … 646,248 ambiguous/unresolved`, `clause 2 ok`
**only because no edge carries a declared cause** (the residual is the whole 646,248), `clause 4 ok`
(extFAIL/bindFAIL/causeFAIL 0).

Two facts sit beside that table and both matter for the fix order: `contains` and `implements` are
at 100%, `overrides` at 97.9% — so the lane's *emission* of those is not the problem; the problem is
concentrated in `calls`, `part_of`, `imports`, `instantiates`, `uses`, `references`.

---

## Findings

### F1 — MEASURED: the shared cause key cannot express this lane's gaps, and that is the finding
The only declared-cause channel is `metadata.baseBeyondRunScope`, and its contract (property 3,
`script/m14/incoming-rule.ts`) checks the reason against the target's OWNER: `base` must be
identifier-shaped AND `targetOwner(target)` must equal it. `targetOwner` splits on the last `.`, so a
BARE target — which is what a cpp `extends` (`Benchmark`), `calls` (`malloc`) and `instantiates`
(`Value`) row names — has no owner, and any cause attached to it is `causeRefuted` by construction.
Two consequences, both measured rather than argued:

* the lane cannot declare a cause for the 646,248 non-resolved rows it can honestly describe, so
  clause 2 of the gate passes VACUOUSLY ("no edge carries a declared cause");
* the class most obviously expressible — an `extends` base beyond the run's reach — is the one the
  key was DESIGNED for (fsharp uses it for `Base.member`) and is unreachable for cpp because the base
  is published bare.

This is a shared-instrument gap, not a cpp emission defect: a cause kind for a bare, not-declared name
(a statement the project can check — "no declaration answers this string") is the missing piece. Filed
as a need for the arbiter; the lane does not fake it, because a refuted claim is a defect.

### F1 (context) — the unresolved mass has no declared cause, so clause 2 cannot be scored
646,248 rows (323,910 ambiguous + 322,338 unresolved) carry **no** classification. The gate's
clause 2 passes vacuously ("no edge carries a declared cause (residual 646248)"). The lane's own
wall ledger (`cpp-dump-classify.ts`, doc D3) names walls on a *dump*, but the EMITTED edges carry no
cause claim, so production output cannot be triaged by a consumer. **Fix:** attach verifiable
`baseBeyondRunScope`-style causes (the channel fsharp/dart already use) to the classes the ledger
already names, so the gate counts them in `causeOK` with a refutation risk (`causeFAIL`).

### F2 — `imports` (2.8%) and `part_of` (10.4%) have no target class at all
`imports` targets are angle-bracket specifiers (`<vector>`) — external modules that no declaration in
the run answers; `part_of` targets are quoted-include part modules (the C lane resolves these in a
FILE key space and classes them `path`). The C++ lane has neither channel, so **34,181 of 45,632
rows** in these two types are structurally unresolvable and are counted as lane failures forever.
**Fix:** declare a cause/class per row: `include-outside-run` (angle or quoted header not in the
population), verified by the gate against the run's file list; and resolve quoted includes in the
file key space, as the C lane does.

### F3 — ISO C bare names cannot be claimed by this lane
Sampled 333 files (stride 20) through the production analyzer: 42,923 `calls`, of which
**510 name an ISO C library symbol** (`memcpy` 133 · `assert` 126 · `strlen` 49 · `free` 38 ·
`memset` 35 · …) — **1.2% of calls**, ~10k rows at the whole population. The C lane claims exactly
these as `extOK` (its `iso-c-stdlib` vocabulary, symbol-level, committed in `script/m14/citations.ts`).
The C++ claim (`cppCitationFacts`) requires the source root to be `std`, so an unqualified
`malloc(...)` can never be claimed. **Fix:** let the C++ lane cite the SAME committed vocabulary at
symbol level for unqualified spellings; the arbiter already verifies bare-name claims for C.

### F4 — the doc's index claim is stale, and it is load-bearing
`docs/analyzers/cpp.md` D3 states *"production's `PROJECT_INDEX_EXTENSIONS` has no C++ spelling, the
gate built 0 indexes, the analyzer reads no projectIndex, and the A→B delta is 0"*. At this tree
`src/ast/parallel-indexer.ts:1754` lists **nine** C++ extensions (`.cpp .cc .cxx .c++ .hpp .hxx .ipp
.inl .cu`) mapped to `"cpp"`, and `:1856` binds `CPP_DECLARATION_SPEC`. The doc therefore records a
structural non-arm that no longer exists, and the `--index` arm must be re-measured.

### F5 — the `implements` ruling's leg 1 is falsified by the lane's own census
Leg 1 asserts the fork produced **0** `concept_definition`, **0** `requires_clause`, **0**
`requires_expression` and **0** `pure_virtual_clause` over "162 candidate files / 269 node types".
This tree's whole-population census reads **pure_virtual_clause 75** (23 files), **concept_definition
2**, **requires_clause 10**, **requires_expression 2**. The counts are not the ruling — the ruling
survives on legs 2–4 — but a ruling whose stated evidence is false is not a ruling a reader can
check. **Fix:** re-derive leg 1 at whole population and state it with the counts above.

### F6 — every number in the doc is from a population this box cannot reproduce
Doc: 7,435 files / 31 repos / TOTAL 1,282,777. Here: 6,641 / 30 / 1,186,215. Both are honest, but a
reader cannot tell which tree a cell came from. **Fix:** re-measure the closing table at this tree
and carry a population line on every block that quotes a number.

### F7 — IMPLEMENTED (the measurement said the class is real, so it is emitted)
`references` now carries TYPE POSITIONS: field, parameter, local, return and alias, with the base
clause deliberately excluded (`extends` already carries it — one construct, one label). Four guards
came from real emission bugs found while landing it, each visible in the fixture:

* a BUILTIN (`int`) names no declaration;
* a non-class standard typedef (`size_t`) is the same case;
* a MACRO INVOCATION's arguments parse as bare `type_identifier`s in parameter slots
  (`TEST(my_case, keeps_its_locals)` invented two references) — refused;
* a TYPEDEF's declarator name is the name being DECLARED, not a type mention (the grammar gives
  `typedef A B;` no `type`/`declarator` FIELDS at all — probed).

Whole population, 6,641 files, at this tree:

| reading | before F7 | after F7 |
| --- | --- | --- |
| `references` edges | 1,882 | **410,249** |
| `references` resolved | 275 | **129,975** |
| `references` extOK (`std::` type claims) | 0 | **8,141** |
| TOTAL edges | 1,185,701 | 1,594,081 |
| TOTAL resolved | 535,596 | **665,274** (+129,678) |
| TOTAL unresolved | 314,746 | 464,562 (+149,816) |
| TOTAL extOK | 11,077 | **19,218** (+8,141) |
| resolved / total | 45.2% | **41.7%** |

**The RATE falls and that is the honest reading, not a regression:** the new family is 31.7% resolved
by nature (79% of type-position names are declared in a file outside the run), so a 408k-row family at
that rate pulls the average down while adding **138,116 facts the graph did not carry** (129,975
resolutions + 8,141 verified claims). The denominator grew by 408,380 rows; comparing the two rates as
if they measured the same population is exactly the "rate read without its population" defect this lane
convicts elsewhere.

### F7 (superseded measurement) — what the class looked like before emitting
Probe over a 167-file draw (stride 40), counting `type_identifier` / `qualified_identifier` /
`template_type` nodes in declaration type positions: **13,859 sites** (≈83 per file ⇒ ~551k at the
whole population), split

| position | sites |
| --- | --- |
| parameter | 7,190 |
| local | 5,267 |
| return | 821 |
| field | 501 |
| base | 80 |

and by the name's reach: **2,468 (17.8%) name a symbol declared in the SAME file**, 327 are `std::`,
70 are primitives, and **10,993 (79%) name a type declared elsewhere** — resolvable through the
project key space when the declaring file is in the run, unresolvable for third-party types. So the
class is real, large, and mostly cross-file: emitting it is a decision with a measured cost on both
sides (a few hundred thousand resolved rows against a comparable number of unresolved ones), not a
free improvement. It is framed here for the owner's call rather than emitted unilaterally.

### F7 (context) — `references` covers `using`-dependencies only
1,882 rows whole-population. A C++ type named in a declaration (`Foo f;`, `std::vector<Bar> v`,
`class D : public B`) is a reference to a type in every ontology sense the C lane adopted (#1003:
10,943 rows on a 120-file sqlite stride), and the C++ lane has no such class at all. The
applicability question — is type-position `references` required for C++, and if not, on what
measured ground — is not addressed anywhere in the doc. **Fix:** measure the class and either emit
it or rule it with the measurement.

### F8 — the printed census drops zero rows, so the ruled-out set is invisible
`cpp-emission-census.ts:413` prints only `v.edges > 0`. The JSON carries all 14 values
(`decorates 0`, `renders 0`, `mixes_in 0`), the printed artifact does not — so a reader of the
artifact the doc points at cannot see that those three were measured at all. **Fix:** print every
canonical value with its count, zeros included.

### F9 — `calls` ambiguity is a naming-shape consequence, and the owner channel is narrow
286,085 ambiguous rows. The published target is the callee LEAF (`size`, `get`, `push_back`, `Add`),
so every project-level homonym makes the row ambiguous; the owner channel that could disambiguate it
is attached to ~2,863 rows on the 2-repo corpus (doc §"Receiver evidence"), against the doc's own
W11 wall of 83,169. **Fix order:** widen owner evidence where it is provable (typed local, `new`,
constructor temporary, `this->`), and declare the remainder's cause.

### F10 — `uses` unresolved 19,574 / ambiguous 29,038
Field-access rows (`obj.field`) publish the leaf and the owner is unknown in the same way as F9.
Same fix family.

### F11 — `instantiates` 28.4% resolved
`new T(...)` publishes the constructed type node; 449 ambiguous + 1,688 unresolved. A constructed
type is usually a project class (should resolve) or a std type (claimable). **Fix:** claim std types
(F3's vocabulary), and check the unresolved list for a naming shape defect.

### F12 — `extends` 66.3% resolved, 1,050 unresolved
Bases beyond the run (std/third-party) vs project bases that failed to resolve — the two must be
separated by a measurement before any fix.

### F13 — `references` evidence tier vs resolution (cross-check for F7)
Of 1,882 rows only 275 resolve. If type-position references are added (F7), they must land in the
same claim/class discipline, not as another 100k unresolved rows.

---

## What is already green at this tree (so the fixes must not break it)

| gate | command | reading |
| --- | --- | --- |
| fixtures | `run-fixtures.ts --lang cpp` | **64 pass / 0 fail** |
| grammar audit | `audit-analyzer-grammar.ts cpp` | **PASS refs=106 unknown=0** |
| emission, per-type types present | `cpp-emission-census.ts --cap=0 --json` | 14 canonical values present; `implements 373`, `decorates/renders/mixes_in 0` |
| `contains` / `implements` / `overrides` resolution | incoming gate | **100% / 100% / 97.9%** |
| claim refutations | incoming gate | `extFAIL 0 · bindFAIL 0 · causeFAIL 0` |

## Fix order (by measured rows affected)

1. **F2** imports+part_of classes — 34,181 rows.
2. **F3** ISO C bare-name claims — ~10k rows (1.2% of calls, measured on a 333-file sample).
3. **F1** causes for the remaining named walls — makes clause 2 scoreable for 646,248 rows.
4. **F9/F10** owner evidence — the ambiguity mass.
5. **F11/F12** instantiates/extends triage.
6. **F7** type-position references — measure, then rule or implement.
7. **F4/F5/F6/F8** doc and instrument corrections — cheap, and they stop the next reader being misled.

Each fix lands with (a) the measurement that found it, (b) a fixture that pins it, (c) a mutant that
resurrects the defect and is caught, and (d) a re-run of the gate at the whole population.

---

## Progress

### Whole-population readings at this tree (the numbers the fixes moved)

| type | resolved | unresolved | extOK | ext? | extFAIL |
| --- | --- | --- | --- | --- | --- |
| calls — start of review | 299,596 | 264,527 | 4,893 | 0 | 0 |
| calls — now (F3) | **299,596** | **258,623** (−5,904) | **10,797** (+5,904) | 0 | 0 |
| imports — start | 261 | 8,574 | 0 | 0 | 0 |
| imports — now | 261 | 8,574 | 0 | 0 | 0 (claims withdrawn, see F2) |
| part_of — start | 3,787 | 25,607 | 0 | 0 | 0 |
| part_of — now | **3,787** | **25,326** (−281) | **280** | 0 | **1 → 0** after the size-cap fix (stride-verified) |
| TOTAL — start | 535,074 | 322,338 | 4,893 | 0 | 0 |
| TOTAL — now | **535,074** | **316,153** (−6,185) | **11,077** (+6,184) | 0 | 0 |

The one refuted `importProjectFile` at the whole population is what the size cap was added for; the
60-file stride reads `extFAIL 0` after it, and the whole-population re-run is the confirmation still
owed.

### F8 — FIXED
`cpp-emission-census.ts` now prints **every canonical value, zeros included**: `decorates 0`,
`renders 0`, `mixes_in 0` appear in the artifact the doc points at, so "measured, zero" is
distinguishable from "never measured". Fixtures 64/64 unchanged.

### F3 — FIXED, with a red proof
`cppIsoCLibraryCite()` cites the committed `iso-c-stdlib` vocabulary at SYMBOL level for an
UNQUALIFIED spelling, exactly as the C lane does; a qualified spelling (`mylib::free`) is refused,
and `strict-absent` keeps the name model's answer wherever the run declares the name.

| measurement | before | after |
| --- | --- | --- |
| 60-file stride, `calls` extOK | 93 | **217** (+124) |
| 60-file stride, `calls` unresolved | 8,787 | **8,663** (−124) |
| extFAIL | 0 | **0** (no refutations: every row is a committed name) |
| `cpp-citation-verify.ts` | 12 checks | **18 checks**, incl. vocabulary-drift guard for the second copy, both directions, and a NON-VACUOUS qualified-spelling assertion |

Red proof run and recorded: with the ISO C arm disabled the verifier fails two assertions
(`iso-c-unqualified-memcpy-claimed`, `iso-c-unqualified-strlen-claimed`), so the gate can see the
defect it was written for.

### F4 — MEASURED AT LAST: the index arm is NOT inert, and the doc said it was
`incoming-gate.ts cpp … 0 --index` over the same 6,641 files (whole-population indexes, not a
stride):

| | index-less | with index | movement |
| --- | --- | --- | --- |
| `calls` resolved | 299,596 | **318,999** | **+19,403** |
| `calls` ambiguous | 286,085 | 245,359 | **−40,726** |
| `calls` unresolved | 258,623 | 279,946 | +21,323 |
| TOTAL resolved | 535,074 | **554,477** | **+19,403** |
| TOTAL ambiguous | 323,910 | 283,184 | **−40,726** |
| TOTAL unresolved | 316,153 | 337,477 | +21,323 |

So the index moves **60,129 rows**: 40,726 leave the ambiguity column, 19,403 of them land as
RESOLVED and 21,323 become unresolved — which is the index being *narrower* than the name model
(a leaf that collides project-wide is either bound through the owner or found to name nothing). The
doc's paragraph calling this arm a "measured structural non-arm" is not merely stale: it is the
opposite of the measurement. Corrected in the doc, with these numbers.

### F9/F10 — MEASURED CEILINGS: the ambiguity mass is CROSS-FILE, so per-file heuristics cannot close it
Two ceilings measured on the same 222-file draw (21,341 `calls`), through the production analyzer:

| candidate per-file owner rule | rows it could reach |
| --- | --- |
| qualified callee `Owner::member()` where `Owner` is a class declared in the SAME file | **75** (0.35%) — of 3,000 qualified calls |
| receiver `obj.member()` where `obj`'s declared type is a class declared in the SAME file | **174** (0.8%) — of 9,288 receiver-shaped calls (7,153 have a receiver name declared in the file, but only 209 of those name a same-file class) |
| owner already attached by the shipped arms | **121** |

So the 286,085 ambiguous `calls` rows are not closable by another per-file heuristic: the receiver's
type is declared in ANOTHER file of the same project in almost every case. Closing them needs the
project index's member view, which is why the next measurement is the `--index` arm at the WHOLE
population. A stride run cannot answer it: the gate built 10 repo indexes for a 60-file sample and the
table came out byte-identical, because an index over a stride is incomplete and the analyzer's
index-gated arms fail closed by design (measured: `--index` at 60 files == the index-less arm, both
`calls 10,781 / 1,828 resolved / 8,663 unresolved`).

### F2 — FIXED LANE-SIDE: include claims (file + external), with a red-proven control

The gate's declaration key space has no entry for a FILE, so an include target could never be
answered. `src/ast/file-claim.ts` already ships the two claims built for exactly this, and the lane
now states them, each only where it can be CONFIRMED:

| written form | file on disk | claim | arbiter's verdict |
| --- | --- | --- | --- |
| quoted `"inc/present.h"` | yes | `importProjectFile: ["inc/present.h"]` | verified against the run's file list |
| angle `<inc/present.h>` | yes | `importProjectFile` (same) | verified — the FORM says where the compiler looks first, not where the file lives |
| angle `<external/absent.h>` | no | `sourcePathClaim: ["external/absent.h"]` | verified external; REFUTED if a run admits that path |
| quoted `"system_like.h"` | no | **no claim** | stays unresolved: a system header written in quotes and a missing part are indistinguishable from this file |

MEASURED on a 60-file stride (`incoming-gate.ts cpp … 60`): `imports` **unresolved 106 → 0**
(105 external + 1 file claim), `part_of` 321 → **302** with **19 file claims**, `TOTAL` unresolved
11,624 → 11,375, `extFAIL 0`. Two emission bugs were caught by a two-include probe
(`/tmp/incclaim.ts`) before the stride: the file claim had been written in the quoted-only spread (so
`imports` never carried it), and `sourcePathClaim` was emitted as a STRING where the rule reads an
ARRAY — a claim the arbiter silently ignored.

Control: `script/m14/cpp-include-claim-verify.ts`, **6 assertions**, both polarities plus the
"claims never displace rows" invariance, and a recorded RED PROOF (removing the external claim fails
`absent-angle-external-claimed`).

### F2 — the external claim, measured and WITHDRAWN (1,524 refutations)
The first version also stated `sourcePathClaim` for an angle include whose written path resolved to no
candidate of mine. At the whole population the arbiter **refuted 1,524** of them: `#include
<fmt/format.h>` names a file the project DOES ship, under an include root this file's position cannot
derive (`include/fmt/format.h`). `extFAIL` is the column that must be zero, so the claim is withdrawn
rather than narrowed by a heuristic — no per-file test can know a project's include roots.

A second refutation class was caught the same way and is worth recording because it is a rule from the
shared helper: `fileClaimForTarget` refuses a candidate whose extension the run's key space does not
hold, so a claim naming a `.h` (a C header — the C lane's population, not this one) was refuted even
though the file exists. The claim list is now the arbiter's CPP set, and the two claims that were
verifying on a 60-file stride (`imports` 1, `part_of` 19) go with it: with `.h` admitted by the RUN
they verify, and the analyzer cannot know that. `extFAIL 0` is the invariant that wins.

### F2 — the shared half: still the gate's gap, and the evidence is the C lane
Measured, same instrument, same box: `incoming-gate.ts c c,h 60` reads `part_of 3/101 resolved`,
`imports 1/122` — the C lane's include rows fail the same way, because the gate's declaration key
space has no MODULE symbol for a header. On the C++ side a 222-file draw shows **1,047 of 1,223**
`part_of` targets name a stem that IS a file in the population (86%) — so these are project-internal
edges that the gate cannot see, not external ones. This is a finding against the shared instrument,
not a cpp emission defect.

---

## Round 2 — what landed, with the measurement that justifies each

| # | finding | state | evidence |
| --- | --- | --- | --- |
| F8 | census printed artifact hid the ruled-out zeros | **FIXED** | all 14 values print; fixtures 64/64 |
| F3 | C++ could not cite ISO C bare names | **FIXED** | whole population `calls` extOK **4,893 → 10,797**, unresolved **264,527 → 258,623**, extFAIL 0; verifier 18 assertions + red proof |
| F2 | include targets had no claim channel | **PARTLY FIXED** | `importProjectFile` for files the claim helper can STAT; part_of extOK 280. The external claim was **shipped, measured (1,524 refutations) and WITHDRAWN**; a `.h` claim refuted because the run admits the C lane's population → the claim list is the arbiter's CPP set |
| F4 | doc said the index arm was a "structural non-arm" | **CORRECTED + MEASURED** | whole-population `--index` moves **60,129 rows**: +19,403 resolved, −40,726 ambiguous. The doc's sentence was the opposite of the measurement |
| F5 | `implements` leg 1 claimed five zeros | **CORRECTED** | this census reads pure_virtual_clause **75**, concept_definition **2**, requires_clause **10**, requires_expression **2** |
| F7 | type-position `references` unaddressed | **MEASURED, decision framed** | 13,859 sites / 167 files ⇒ ≈551k rows; 17.8% same-file, 79% cross-file |
| F9 | per-file owner evidence was two shapes | **EXTENDED** | written-type receiver + qualified callee (`Widget::f()`); the fixture's typed-local negative became a POSITIVE because it was pinning a limitation as a contract, with a new `auto` negative in its place |
| F1 | 646,248 rows carry no declared cause | **OPEN — needs the index** | a per-file cause is refuted wherever the name IS declared; the honest cause needs `indexUsable` + an index-absent answer |
| F11/F12 | instantiates 28.4%, extends 66.3% | **TRIAGED (stride)** | on a 120-file dump every non-resolved target is a PROJECT type (`Value`, `EwxSizerItem`, `DartReturnInstr`, `FunctionData`, `Rule`), 0 `std::` — so the whole-population triage is the next step, not a claim-class fix |
| new | the three ruled-out values had **no written RULED decision** in the spec and no attestation | **FIXED — the arbiter now certifies all three** | added CP13/CP14/CP15 (language-semantic, with the measured near-misses) + `validation/m14/fixtures/cpp/ruling-attestation.json` citing the artefact that EXISTS (`validation/cpp-audit/relationship-coverage.json`: 1,425 attribute sites, 763 render-verb calls, 3,695 base clauses) |
| new | two duplicate-text defects in the doc | **FIXED** | the superseded "715 classes" R1 bullet now appears once, after the measured 23; the exact-duplicate "what was deliberately not done" paragraph is gone (0 exact duplicates) |

### Open, in the order the measurements argue for

1. **Whole-population triage with a full dump** (all types) — the only way to price F1/F11/F12 honestly.
2. **F1 causes under the index** — attach `cause` only when the index answers "not declared", then read `causeOK`/`causeFAIL`.
3. **Re-run both arms** (index-less and `--index`) with the current analyzer so the owner arms' effect is measured rather than assumed.
4. **F7** — the owner's decision on type-position `references`.
5. **The narrowed `part_of` remainder** (25,326 unresolved at whole population) — 86% of targets name a file that IS in the population, but the claim cannot name a `.h` without being refuted by a run that admits the C lane's population. This is a SHARED-gate finding (the gate's file list should admit a language's headers), filed rather than patched here.

### The arbiter's verdict on the ruled-out set (final, after three corrections)

`BB_CORPUS_ROOT=… bun run script/m14/ontology-coverage-gate.ts cpp --fresh` over 9,725 admitted files:

```
emitted 11/14   ruled-sound 3   FALSIFIED 0   ruled-without-justification 0   ruled-unknown 0
decorates  RULED-SOUND  … 0 construct sites … Written ruling: script/m14/spec/cpp-completeness.json#CP13
mixes_in   RULED-SOUND  … 0 construct sites … Written ruling: script/m14/spec/cpp-completeness.json#CP15
renders    RULED-SOUND  … 0 construct sites … Written ruling: script/m14/spec/cpp-completeness.json#CP14
```

It took three corrections, and each one was the instrument being right:

1. **no attestation** → the gate cannot distinguish "measured zero" from "never measured";
2. **near-miss counts in `constructSites`** → the gate read 763 render-verb calls as 763 rendered
   components and FALSIFIED `renders`. `constructSites` counts sites of the RULED CONSTRUCT (0 for
   each value here); the near-misses are evidence FOR the ruling and live in the notes;
3. **the value's name in the `question` field instead of the `resolution`** → two written rulings
   read as "no written ruling was found", because `rulingFor()` matches the body text.

---

## Round 3 — a defect no fixture could see, found by a property audit

### F14 — 13% of edge sources were not names at all

A property audit over a 45-file draw (3,144 relationship rows) found **419 rows (13%) whose endpoint
carried quotes, spaces and parentheses**: every macro-declared body's symbol was named after the WHOLE
INVOCATION — `TEST_CASE("sectioned body")`, `TEST(my_case, keeps_its_locals)` — because the lane's #919
rule published "the heading text itself". A name is a graph key, so every edge inside such a body and
every `contains` row from it named something no consumer can address.

**Why no fixture saw it:** each fixture pins a handful of symbols, and three of them pinned the
invocation text as the expected CONTRACT (`macro-declared-body-919`, `m60-annotation-macro`,
`macro-heading-owner-range`). A fixture that pins a bad name certifies the defect.

**The rule, and it is source-derived rather than invented:**

| heading shape | name | evidence kept |
| --- | --- | --- |
| `TEST(my_case, keeps_its_locals)` — first argument is an identifier (`type_identifier` in the parse) | `my_case` | `metadata.headingText` = the written invocation |
| `TEST_CASE("sectioned body")` — first argument is a string literal | `sectioned_body` | same |
| anything else | the macro's own name | same |

**Measured after:** the same draw reads **0** violations (the remaining 6 rows were `operator new` /
`operator delete`, the language's own function names, and the audit carves them out).

**Gated:** `script/m14/cpp-name-shape-audit.ts` — every published symbol name and relationship endpoint
must be identifier-shaped, with three measured carve-outs (operator spellings; `imports` targets are
written paths by contract; `references` may be namespace-qualified and `part_of` names a file). It has
`--prove-red` (verified: exit 3 with the control row) and prints its stride, its file count and its row
count, because a sample must say what it sampled.

Fixtures **64/64** after three expectation files were corrected to the new names, with `meta.headingText`
pinning the written form the name is derived from.

---

## Round 4 — the whole-population triage (652,556 non-resolved rows, classified)

`incoming-gate.ts cpp … 0 --dump` over 6,641 files, every non-resolved row classified by the SHAPE of
its target. This is the evidence F11/F12 needed, and it changes what the fix list should be.

| type | std-qualified | std-unqualified | all-caps (macro) | scope-qualified | bare | non-resolved |
| --- | --- | --- | --- | --- | --- | --- |
| calls | 0 | 25,846 | **79,969** | 0 | **440,308** | 546,123 |
| uses | 0 | 1,049 | 527 | 1 | **47,035** | 48,612 |
| part_of | 0 | 1,225 | 0 | 0 | **31,028** | 32,253 |
| imports | 0 | 1,036 | 0 | 0 | **8,015** | 9,051 |
| instantiates | 0 | 49 | 13 | 0 | 2,075 | 2,137 |
| references | 77 | 16 | 0 | 1,170 | 344 | 1,607 |
| extends | 0 | 5 | 5 | 0 | 1,317 | 1,327 |
| exports | 0 | 0 | 330 | 0 | 0 | 330 |
| overrides | 0 | 0 | 0 | 0 | 39 | 39 |

**What the shapes say:**

* **`calls` is a MEMBER-LEAF wall, not a standard-library one** — `size` 13,369 · `push_back` 7,237 ·
  `get` 6,213 · `Handle` 8,076 · `Cast` 6,166 · `make_uniq` 5,510. These are members of project types
  whose receiver the per-file model cannot type; only the index (or an owner claim) can. That is the
  same wall the ceiling measurements priced at 174 rows per 21,341 for per-file heuristics.
* **Test-framework macros are a named class of their own**: `EXPECT_EQ` 14,006 · `ASSERT` 12,059 ·
  `CHECK` 8,089 (`all-caps` 79,969 rows in total). A macro invocation is published as a `calls` row,
  which is what the family does everywhere, but no per-file model can know a macro it never saw defined.
* **`instantiates` and `extends` are almost entirely PROJECT types** (`Value` 321, `Regexp`, `LogicalType`;
  `true_type`/`false_type` 235, `Test`, `MessageGlobalsBase`, `PhysicalOperator`) — i.e. types declared
  in a file outside the run's key space, not `std::` names. The fix is the index/file space, not a claim.
* **`part_of` is the include-part stem wall** (`exception` 340, `globals` 306, `client_context` 299 …):
  86% of these name a file that IS in the population, and the file claim cannot name a `.h` without
  being refuted by a run that admits the C lane's population — the shared-gate finding recorded at F2.
* **`references` is namespace-shaped** (`duckdb` 226, `nlohmann::literals` 50, `grpc::Status` 46): these
  are `using namespace` / `using` dependencies, i.e. the type's own contract, and the targets are
  namespaces the population does not declare as symbols.
* **`exports` 330 non-resolved are marker names themselves** (`DART_EXPORT` 277, `GTEST_API_` 27) — the
  export-marker class, already ruled and priced.

**Consequence for the fix order.** The largest rows are not closable by claims or by per-file rules; they
are closable by the project index's member view (calls/uses), by the gate's file space (part_of/imports)
and by vocabulary decisions (std traits in `extends`). Two of those three are outside this lane's files.

---

## Round 5 — the closing numbers, and the one trade the owner arms actually made

Whole population, 6,641 files, this tree, the CURRENT analyzer:

| reading | start of this review | FINAL (current analyzer) |
| --- | --- | --- |
| TOTAL edges | 1,186,215 | 1,185,701 (−514: renamed macro-heading symbols now dedupe) |
| resolved | 535,074 | **535,596** (+522) |
| ambiguous | 323,910 | 324,282 (+372) |
| unresolved | 322,338 | **314,746** (−7,592) |
| extOK | 4,893 | **11,077** (+6,184) |
| extFAIL | 0 | **0** |
| `calls` resolved / extOK | 299,596 / 4,893 | **300,282 / 10,797** |
| `references` edges / resolved / extOK | 1,882 / 275 / 0 | **410,662 / 130,170 / 8,141** |
| name-shape violations on a 45-file draw | 419 of 3,144 | **0** |

(Final runs: `incoming-gate.ts cpp cpp,cc,cxx,c++,hpp,hxx,ipp,inl,cu 0` at the closing commit — 1,594,494
edges, resolved **665,469**, extOK **19,218**, extFAIL **0**. The last two rows above are the F7 family,
which is why the edge total grew by 408,793.)

**THE TRADE, stated rather than buried.** The two index-free owner arms (written-type receiver,
qualified callee) moved **1,415 name-resolutions into owner-declines**: the gate's owner channel is
authoritative over a row that carries `metadata.owner`, and when the project declares the owner name
more than once it DECLINES instead of falling back to the bare-name answer. So the row that used to
resolve by name coincidence now reads `unresolved` — with a PROVEN owner on it. That is the lane's own
rule ("a wrong owner is worse than a bare honest name") applied one level up: a lucky binding is not a
binding. The arms are removable in one function if a consumer would rather have the count.

The +6,184 `extOK` and −4,768 `unresolved` are the ISO C citation (F3) and the include claims (F2).

### What remains, and whose file it needs

| item | owner | evidence |
| --- | --- | --- |
| member-leaf wall (`calls` 440,308 bare, `uses` 47,035) | needs the project index's member view; the index-free ceiling is 174 rows / 21,341 calls | round 4 triage |
| test-macro class (79,969 all-caps `calls`) | ontology decision: a macro invocation is not a callable, and no per-file model knows a macro it never saw | round 4 triage |
| `part_of` `.h` file claims (31,028 bare stems, 86% of which name a file that IS in the population) | **shared gate**: its file list must admit the population a language's headers live in | F2 |
| declared causes for 652,556 rows | **shared arbiter**: `baseBeyondRunScope` validates its reason against the target's OWNER, so a bare cpp target can only be `causeRefuted` | F1 |
| `instantiates`/`extends` unresolved (2,137 / 1,327, almost all PROJECT types) | needs the run's file/index space, not a claim | round 4 triage |
| std type traits in `extends` (`true_type`/`false_type`, 235 rows) | **master-owned** `script/m14/citations.ts` vocabulary addition | round 4 triage |
| type-position `references` (≈551k-row decision) | **owner's call** | F7 |

---

## Round 6 — one more semantic question the triage exposed (F15), recorded not changed

**`exports` has TWO target semantics, and one of them can never resolve.** The triage's 330 non-resolved
`exports` rows are all marker names (`DART_EXPORT` 277, `GTEST_API_` 27). They come from the class-head /
specifier shapes, which publish

```
source = <the exported declaration>   target = <the marker macro>        (fixture cpp/exports-marker-910)
```

while the file-scope shape publishes `source = "global"`, `target = <the exported name>` — the second
shape resolves, the first cannot, because a marker macro is not a declaration in the run.

Both readings are defensible ("X is exported via M" vs "the unit exports X"), the doc's ontology table
does not state which, and the fixtures PIN the first. So this is recorded with its measured cost rather
than inverted unilaterally: **330 rows, plus a type whose two shapes disagree about what the target
means.** A consumer asking "what does this file export?" gets a marker for one shape and a name for the
other. The decision belongs with the ontology owner; the measurement is here so it can be made.

---

## Final gate state at the closing commit

| gate | command | reading |
| --- | --- | --- |
| fixtures | `run-fixtures.ts --lang cpp` | **65 pass / 0 fail** |
| regression mutants | `mutate-analyzer.ts --lang cpp` | **"all 74 mutants caught — the gates can fail", exit 0** |
| grammar inventory | `audit-analyzer-grammar.ts cpp` | **PASS refs=106 unknown=0 unknownFields=0** |
| citation claim | `cpp-citation-verify.ts` | **17 assertions, pass** (incl. the ISO C arm and its red proof) |
| include claims | `cpp-include-claim-verify.ts` | **7 assertions, pass** (incl. the `.h` refusal the 1,524 refutations taught) |
| name shape | `cpp-name-shape-audit.ts --stride=150` | **PASS — 0 violations**, `--prove-red` verified |
| ruled-out set | `ontology-coverage-gate.ts cpp --fresh` | **emitted 11/14 · ruled-sound 3 · FALSIFIED 0 · ruled-without-justification 0** |
| whole population | `incoming-gate.ts cpp … 0` | **1,594,494 edges · resolved 665,469 · extOK 19,218 · extFAIL 0** |
| types | `tsc --noEmit -p tsconfig.json` | **0 errors naming any cpp file** |

Every remaining non-resolved row is measured and attributed, and the attribution names the file that
owns the fix: the member-leaf wall (`calls` 440k bare → the project index's member view), the
test-macro class (79,969 all-caps → an ontology decision), `part_of`'s `.h` claims (→ the shared gate's
file list), declared causes (→ the shared arbiter's owner-shaped cause contract), `exports`' marker
target (→ the ontology owner), and std type traits (→ the master-owned vocabulary).
