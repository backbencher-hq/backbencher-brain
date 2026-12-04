# ERLANG — the lane's state, its supersessions, and where each number came from

**Why this page exists.** `docs/analyzers/erlang.md` cites this file for two things it should not
carry itself: the **supersession table** (which measurement replaced which) and the **store-layer
section** (what the lane publishes versus what the store persists). Both are history rather than
contract, and putting them in the analyzer doc made the doc drift every time a number moved. This
is the declared home for them.

**Reading order.** The analyzer doc is the CONTRACT. This page is the RECORD — what was measured,
when, over what population, and what it superseded. Where the two disagree, the doc is the claim and
this page is the evidence; a disagreement is a defect in whichever one is older.

---

## 1. THE POPULATION, and why there are three of them

A number without its population is not a number. This lane has measured over three, and every
figure below names the one it came from.

| # | population | files | where it lives | status |
|---|---|---|---|---|
| **P1** | the ER3 census draw | 3,939 | `script/m60/erlang-ontology-census.ts` — regenerate with `BB_CORPUS_ROOT=… npx tsx script/m60/erlang-ontology-census.ts` | **SUPERSEDED** for verdicts; retained because many ER-D rulings were made on it and re-deriving them is not free |
| **P2** | the M14 dual lens | 4,326 | superseded by P3 | **SUPERSEDED, not deleted** — its rulings were re-verified on P3 |
| **P3** | **the whole admitted population** | **4,465** (4,471 on disk at R69) | otp · rebar3 · elixir, `.erl`/`.hrl`, one process, untruncated dump | **CURRENT.** Every verdict in the analyzer doc is measured here |

**P3 is a single process over the whole population, not a sum of per-repository runs.** That
distinction matters: a per-repository sum cannot see a target declared in a sibling repository, and
this lane's `B1` class exists precisely because of that.

The artifacts, all committed beside this page:

| artifact | what it is |
|---|---|
| `validation/m14/measurements/erlang-r69b.txt` | **CURRENT** whole-population arm after R69, 140,546 rows, 1,028,057 edges |
| `validation/m14/measurements/erlang-cause-census-r69b.json` | **CURRENT** exact partition of its **19,900**-row residual |
| `validation/m14/measurements/erlang-final-gate-2026-11-29-d4.txt` | the previous arm (34,810 wall), kept so the delta is re-derivable |
| `validation/m14/measurements/erlang-cause-census-d4.json` | its partition (34,810) |
| `validation/m14/measurements/erlang-r69.txt` | the R69 arm with the WRONG two-way split — kept because the correction rests on it |
| `validation/m14/measurements/erlang-cause-census-r69.json` | its partition (33,600) |
| `validation/m14/measurements/erlang-final-gate-2026-11-29-q2.txt` | the previous arm (same 34,810 wall, 8 fewer resolved edges), kept so the delta is re-derivable |
| `validation/m14/measurements/erlang-cause-census-q2.json` | **CURRENT** exact partition of its 34,810-row residual |
| `validation/m14/measurements/erlang-final-gate-2026-11-29-qb.txt` | the previous arm (44,886 wall), kept so the delta is re-derivable |
| `validation/m14/measurements/erlang-cause-census-qb.json` | its partition |
| `validation/m14/measurements/erlang-final-gate-2026-11-29.txt` | the first whole-population arm (265,730 wall) |
| `validation/m14/measurements/erlang-cause-census.json` | its partition |
| `validation/m14/measurements/erlang-extended-census.json` | the declared-name index the cause census resolves against |

---

## 2. THE SUPERSESSION TABLE

Newest first. Nothing here is edited in place: a superseded figure keeps its row and gains a
`superseded by` pointer, because a number that quietly changes value teaches a reader nothing.

| figure | old | new | why it moved | superseded by |
|---|---|---|---|---|
| unresolved wall | 265,730 | 44,886 | **Q-B**: a remote call's target spells `<module>:<name>/<arity>`; ER-D1's arity-losing half overturned by measurement | the `qb` arm |
| unresolved wall | 44,886 | 34,810 | **Q2 + D-2 + D-3**: qualified TYPE references spell their arity; remote records name the record; qualified fun values spell theirs | the `q2` arm |
| unresolved wall | 34,810 | **19,900** | **R69**: all 11 predefined macros now carry a priced namespace claim instead of being filed as 'the corpus declares no such name' | the `r69b` arm |
| `B2_bare_declared_nowhere_in_corpus` | 16,693 | **1,783** | R69 — the whole delta, and it is the same number as the wall's | the `r69b` arm |
| verified claims (`extOK`) | 2 | **14,912** | R69 — a claimed edge is counted as verified external, which is what the claim asserts | the `r69b` arm |
| `Q1_qualified_remote_call` | 231,623 | 10,649 | Q-B bound 220,844 of them | both arms |
| the `q2` arm itself | superseded | **superseded by the `d4` arm** | D-4 landed AFTER it and added 8 resolved `calls` edges; a headline measured before a change describes the old code | `erlang-final-gate-2026-11-29-d4.txt` |
| `Q2_qualified_reference` | 10,882 | **942** | Q2's arity-exact type spelling; the residue is the 1,689 rows no repository declares | the `q2` arm |
| `B2_bare_declared_nowhere_in_corpus` | 16,699 | 16,693 | D-2/D-3 respelled 6 `uses` rows out of the bare-name class | the `q2` arm |
| resolved edges | 671,337 | 878,228 | Q-B | the `qb` arm |
| resolved edges | 878,228 | **887,732** | Q2 + D-2 + D-3 | the `q2` arm |
| `amb(decl)` | 90,942 | 104,892 | Q-B: ambiguous is strictly more information than "nothing found" | the `qb` arm |
| `amb(decl)` | 104,892 | 105,505 | Q2 + D-2 + D-3 | the `q2` arm |
| decisions in the spec | 31 | **50** | ER-D32..ER-D50 added; ER-D42..D45 were cited in the analyzer but ABSENT from the spec until the final pass | this page |
| ER-D1 | "target keeps `module:function`" | "keeps the qualifier AND spells the arity" | measurement: 231,623 edges at stake | §3 |

**Two supersessions that are NOT in the table because they were never published as figures:**
the `4,617`-file count (an intermediate read that was never an artifact) and the two killed arms
described in §5.

| `meta.arm` (declaration citation) | `erlang-gate-whole-2026-10-23.log` | **`erlang-r69b.txt`** | the cited log is **NOT ON DISK** — the declaration named a run no reader could open. Repointed, with the old `types` block retained beside `causeRulings.__byKind` rather than silently rewritten | this page, §3e |

---

## 3e. THE CLAUSE-6 KIND VIEW — the same numbers, read a second way

**The defect this section records.** The fleet census `script/m14/kind-audit.mjs` read Erlang at
`silent=14` while this lane carried **seven counted rulings**. Both statements are true because they
are different views of the same data: `causeRulings` is keyed by **CAUSE** (`Q1_qualified_remote_call`,
`Q2_qualified_reference`, `F1_file_inclusion_path`, `B1_…`, `B2_…`, `W1_…`, `U0_…`) because that is what
**clause 3** asks, and **clause 6** matches a key that STARTS with one of the 14 kind names. Seven
rulings, invisible. The fix is a SECOND view in a second namespace — `causeRulings.__byKind` (gate
R112) — never a replacement: the seven cause rulings are all still present and still name their own
counts.

**And the first attempt at that view was itself a defect, caught by measurement.** Kind counts written
as BARE keys land in the same map clause 3 sums, and `declaredRuled` sums every population-matching
ruling. This lane printed `21 declared ruling(s) cover 1,293,784 of the 125,405-edge residual` and
clause 3 PASSED — it only checks `>=`. The sum was seven causes (265,727) plus fourteen kind counts
totalling **1,028,057, the lane's entire edge population**, presented as residual coverage. After the
`__byKind` migration it reads `8 declared ruling(s) cover 265727 of the 125405-edge residual`. This is
recorded rather than quietly fixed: the check could not fail, so nothing but reading the number would
have caught it.

**Measured, not carried forward.** The counts come from TABLE 1 of `erlang-r69b.txt`
(4465/4465 parsed, **degraded 0, failed 0**, 1,028,057 edges) via `node script/m14/kind-block.mjs`.
They are NOT the declaration's older `types` block, whose 14-kind total is 1,023,190 against this
arm's 1,028,057.

| kind | ruling | count | why |
|---|---|---|---|
| `calls` | produced | **481,112** | remote `mod:fun` + local calls |
| `imports` | produced | 314 | `-include`/`-include_lib`, `-import` |
| `implements` | produced | 655 | `-behaviour(X)` — conformance, and it is emitted |
| `uses` | produced | 57,992 | |
| `references` | produced | 201,585 | |
| `contains` | produced | 199,810 | function clauses, records inside a module |
| `instantiates` | produced | 10,644 | |
| `exports` | produced | **71,605** | `-export([...])` — certainly produced, never ruled absent |
| `part_of` | produced | 4,340 | `-include` is FILE INCLUSION (ER-D46) |
| `extends` | notExpressible, **UNREFUTED** | 0 | no inheritance. 0 of 132 named grammar types and 0 of 173 anonymous tokens is an inheritance production; cross-grammar control finds `base_class_clause` in cpp, `superclass` in groovy, `extends_clause` in scala |
| `overrides` | notExpressible, **UNREFUTED** | 0 | a member cannot redefine one it inherits when nothing is inherited. ER-D50 |
| `decorates` | produced, **measured ZERO** | 0 | the refuter REFUTES a blanket claim (`attribute`, `_preprocessor_directive` in vocab). Ontology still rules it out (ER-D47: attributes are compile-time annotation, not an applied callable) — but the CLAIM is the count |
| `renders` | produced, **measured ZERO** | 0 | refuted by `bin_element`. ER-D48: a binary segment, not a render site; 31,256 wx/wxe widget CALLS are the vocabulary's must-not |
| `mixes_in` | produced, **measured ZERO** | 0 | refuted by `include`/`include_lib`. ER-D49: those are file inclusion (`part_of`); `-compile({parse_transform, M})` is a COMPILER AST REWRITE, not a mixin |

**THE FIVE ZEROS ARE THREE DIFFERENT FACTS, and the refuter is what separated them.** A blanket
`notExpressible` over all five is FALSE: probed by execution against the real gate with a planted
declaration, `decorates`, `renders` and `mixes_in` are **REFUTED** by this language's own grammar
vocabulary. Only `extends` and `overrides` survive. The honest field for the three is the measured
zero — because a node list can **refute** an absence claim and never **establish** one, so
`notExpressible` there would be a claim the gate already refuted.

**Verification, both directions** (a check that cannot fail is not evidence):

```
node script/m14/kind-audit.mjs            -> erlang 12 prod · 2 notExp · 0 silent
clause 6 ok  -> 12 produced (9 NON-ZERO, 3 measured ZERO), 2 not-expressible, UNREFUTED by the
                grammar's own 300-node vocabulary
clause 3 ok  -> UNCHANGED, residual 0
CONTROL delete one kind ruling   -> clause 6 FAILs naming `renders`; audit back to silent=1
CONTROL fake `calls` notExpressible -> clause 6 FAILs with 1 REFUTED by grammar (the refuter fires)
```

Fleet after this lane: **5 of 50** answer all 14 as of the last run (css, erlang, html, rust, scss) — the fleet moves as other lanes land, so this is a reading, not a constant.

---

## 3. THE TWO RULINGS THAT CHANGED, with their measurements

### ER-D1 — the qualified CALL spelling

**Old ruling:** a remote target keeps `module:function`; no symbol carries a `qualifiedName` alias.
Recorded "so nobody fixes it".

**The cost, measured:** 231,623 `calls` edges — **87% of the lane's entire residual** — could not
bind, because production's strategy 1 joins `target_external = qualified_name`
(`src/ast/parallel-indexer.ts:6407`) over a table built `GROUP BY qualified_name` (`:6396`), and a
qualified key is indexed only when it DIFFERS from the name (`script/m14/incoming-gate.ts:1611`).

**The arity counter-argument, answered empirically.** Erlang identity is `(name, arity)`, so a
spelling that omits the arity collapses distinct functions. The measurement
(`script/m14/verify-erlang-qualified-call.ts`) decided it:

| shape | resolves | ambiguates |
|---|---|---|
| `module:name` | 101,554 | **119,624** — net NEGATIVE, rejected |
| `module:name/arity` | **221,181** (95.46%) | **0** by construction |

15,039 qualified spellings in this corpus are declared at more than one arity
(`elixir_tokenizer:tokenize` at {1,3,4,5}), which is why the arity-free form loses.

**Verdict:** the COMPOSITION half survives (flattening to a bare leaf would conflate every module's
`map/2`); the ARITY-LOSING half is overturned.

### ER-D31 + Q2 — the qualified TYPE spelling

I declined this last round on a principle: *"a type has no arity so the collapse risk does not
transfer, but it still needs its own collision measurement — an unmeasured remedy is a guess."*
**The final pass took the measurement and it contradicted the premise.** A parameterised type is
`-type dict(K, V)` and its application is `dict(atom(), term())` — the arguments ARE the arity.

| | rows |
|---|---|
| declared at exactly one arity | 8,982 |
| declared at more than one arity | 211 |
| declared in no repository | 1,689 |

So for TYPES the arity-free form is **net-positive** where for CALLS it was net-negative — the
same arithmetic, opposite sign, because most type names are declared once. The arity-exact form is
used anyway: it binds the same rows, costs nothing, and cannot collapse `maps:iterator/0` with
`maps:iterator/2`. Measured by `script/m14/verify-erlang-qualified-type.ts`; after the fix Q2 fell
**10,882 → 942**, and the residue is exactly the 1,689 admitted by the partition.

---

## 3b. D-4 — a BIF name decided whether a call edge existed at all

**The defect:** `SPAWN_BIFS.has(callee.text)` returned BEFORE any edge was emitted, so a module
declaring its own `spawn/1` published the declaration and then produced **no call edge for the call
to it** — the analyzer contradicting itself within one file. Fourth instance this round of the fleet's
identified class: a NAME deciding an edge instead of the declaration it resolves against.

**The fix:** the test is `ctx.declaredFnKeys.has(fnKey(name, arity))` — the file's own table. An
undeclared `spawn*` is the runtime BIF and keeps the old behaviour.

**What it actually bought, measured rather than estimated:** the `d4` arm reports **1,028,057 edges
against the `q2` arm's 1,028,049 — +8, every one resolved, and the 34,810 wall is UNCHANGED.** The
eight are `erlang.erl` (2) and `proc_lib.erl` (6).

**My own estimate was wrong and is corrected here rather than quietly dropped.** I published "5 files,
37 sites" from a regex. The analyzer's own output is 8, and the arm agrees exactly. A regex over
`spawn\s*\(` counts definition heads, remote calls and arities the file never declares; only the
analyzer knows which `(name, arity)` pairs are local. **The lesson is the one this page exists for: an
estimate is not a measurement, and +8 resolved edges against a 34,810 wall is proportionate to a defect
with 8 real sites — not to one with 37.**

---

## 3c. R69 — the predefined macros, and the arithmetic that reconciles

**The defect.** Erlang's preprocessor defines 11 macros for every compilation unit. All 11 were
emitted as plain `references` edges with no claim, so the arbiter filed them under
`B2_bare_declared_nowhere_in_corpus` — a statement that the corpus declares no such name — when the
true statement is that this name is not a declaration and cannot be.

**A wrong row is worse than a missing one.** A missing row is invisible to every column; this row
was visible and believed, which is how it survived a full BOOM.

### The measurement, three ways

The delta was cross-checked against the same number in three independent columns of the arm, so a
reader does not have to trust a single subtraction:

| column | before (`d4`) | after (`r69b`) | delta |
|---|---:|---:|---:|
| unresolved wall | 34,810 | **19,900** | **−14,910** |
| `B2_bare_declared_nowhere_in_corpus` | 16,693 | **1,783** | **−14,910** |
| verified claims (`extOK`) | 2 | **14,912** | **+14,910** |

All three are one number. The partition still closes exactly:

```
19,900 = Q1 10,649 + Q2 942 + F1 4,340 + B1 2,186 + B2 1,783     W1 0 · U0 0
```

### Two subtractions a reader will do, and why neither is a discrepancy

**15,887 vs 14,910.** The disk holds **15,887** `?MACRO` occurrences; the analyzer emits **14,910**
reference edges. The 977 difference is sites where the macro is not a standalone reference —
either a call TARGET (`?MODULE:g()` becomes `calls -> mod:g/0` on the remote-call path, the half
that already worked) or a module attribute (`-module(?FILE_SUITE)`).

**Why the residual delta is the whole 14,910 and not a fraction.** A hypothesis that most of these
were already resolving — `?MODULE` against the file's own `module` symbol — was tested against the
pre-fix arm and REFUTED: `?MODULE` alone showed **11,032 unresolved** and `?FUNCTION_NAME` **2,668**,
out of 14,910 predefined reference rows of which 14,910 were unresolved and **zero** resolved. The
mechanism: the macro's TEXT is `MODULE` while the declaration is called `elixir`, so emitting the
literal text names nothing; emitting the expanded value instead would manufacture a synthetic
self-edge (`f -> f` for `?FUNCTION_NAME`) that no reader asked for.

### The treatment, and why it is not a blanket waiver

All 11 carry `languageNamespace: [...11]` + `languageNamespacePolicy: "strict-absent"`, verified by
the arbiter against the declared list rather than the symbol table. Falsifiable in **four**
directions, each checked:

1. the fixture `erlang/predefined-macros-r69` goes **RED** when the claim is removed from the code
   (verified: 33/34);
2. its `forbid ?MYMAC … strict-absent` row fails the fixture if the analyzer claims every `?THING`;
3. a name NOT in the list is **refuted** by the arbiter rather than sheltered (`externalRefuted`);
4. over the whole corpus **zero** files `-define` a predefined name, so no site is silently excused
   that is really a user macro.

The first attempt split `?MODULE`/`?FUNCTION_NAME` out as "self-naming" so they would resolve. The
arm proved that wrong (they still read 11,032 / 2,668) and it was collapsed into one rule. **The
split arm is kept** (`erlang-r69.txt`, wall 33,600) because the correction rests on it.

---

## 3d. THE SWEEP for the same shape — what is NOT a defect, and why

The owner asked whether anything else is treated as a name that is really a compiler-provided
token. Four constructs were checked; **three are not defects and one is a different shape
entirely.** Recording the NEGATIVE result matters as much as the positive one, because the
temptation after R69 is to claim the next name-shaped builtin and be wrong.

| construct | verdict | evidence |
|---|---|---|
| `-include` / `-include_lib` path | **not a name** — already `part_of` with `partRole: "library"` and `isInclude`, so no column reads it as a declaration | ER-D46; `verify-erlang-filescope-export.ts` |
| `-define` body | **not a name** — a user macro may be defined here, in an `-include`d header, or nowhere, so its edge is the honest statement | R69's `?MYMAC` control |
| record field (`#rec.field`) | **not a name** — emitted as `uses`/`contains` against the record, never as a free reference | probed: `f(R) -> R#r.a.` emits `uses:r`, `uses:a`, no bare `a` |
| **builtin TYPE (`atom()`, `term()`, `string()`)** | **THE TRAP — must NOT be claimed** | **see below** |

### Why builtin types look identical and are not

They are the closest visual match in the language: 23,270 reference rows, of which **21,932 are
AMBIGUOUS** rather than unresolved, which is the signal. The reason is decisive and was measured,
not assumed: **`erlang.erl` itself declares them.**

```erlang
-type any()    :: any().
-type arity()  :: arity().
-type atom()   :: atom().
-type binary() :: <<_:_*8>>.
```

`RECORDS`/types are DECLARABLE, so a claim asserting "no declaration can exist" would be **false**,
and the arbiter would refute it the moment a project ships the declaration — which `erlang.erl`
does, deliberately, because that is how OTP documents the builtin datatypes. **Six files in this
corpus declare a builtin-named type.** A predefined MACRO cannot be declared by anything; a builtin
type can, and in this corpus is.

So the sweep's honest answer to "is there a second occurrence of this shape?" is **no**. The
distinction is exactly the one the programme keeps arriving at: the question is not whether a name
looks builtin, it is whether **a declaration of it is possible**. For the 11 macros it is not. For
the builtin types it is, and the corpus proves it.

---

## 4. THE STORE LAYER — what the lane publishes versus what is persisted

This is a REPORT, not a defect in the lane. It is here because a reader tracing an `exports` row
will otherwise conclude the analyzer did not emit it.

| published by the analyzer | reaches the store as | reaches a consumer |
|---|---|---|
| `relationships[]` (all nine labels) | `brain_relationship` rows | yes — the graph |
| `symbols[]` with `metadata.fqn` | `brain_symbol.qualified_name` via `pool-worker.ts:1694` | yes — strategy 1's join |
| `imports[]` | `brain_import` | yes — the dependency pass |
| **`exports[]` (`ExportInfo`)** | **nothing writes it** | one consumer, `src/lsp/graph_usages.ts:523` |
| `patterns[]` | nothing | `engine.ts:2319` only |

`ExportInfo` has four readers — `pool-worker.ts:2100` and `engine.ts:2254` pass it through,
`lsp/graph_usages.ts:523` is the only real consumer — and **no store writer**. The persisted
public-surface fact is the `exports` RELATIONSHIP (ER-D40), which is why that label exists.

**Consequence for a reader:** the `exports` relationship is the durable claim; the `ExportInfo`
payload is an in-process detail with one consumer. Reporting this rather than "fixing" it is
deliberate — the store's shape is shared machinery, and a lane may not decide it.

---

## 5. ARMS THAT WERE KILLED, and why that is recorded

Two whole-population arms were started and killed during the final pass rather than reported.
Both would have described a state that no longer existed by the time they finished:

1. an arm launched **before D-2 and D-3 landed**;
2. an arm launched **before D-2's declaration side landed**.

Their partial output was **deleted, not committed**, and no figure from either appears anywhere on
this page. Three log lines from a killed run is not a measurement, and a committed partial reads as
one. This is the same discipline as refusing a zero-population row.

---

## 6. INSTRUMENTS — every one is runnable, and this is the list

A ruling that cannot be re-tested is a belief. Each of these was used to produce a figure above.

| instrument | answers |
|---|---|
| `script/m14/verify-erlang-qualified-call.ts` | the Q-A / Q-B / Q-C trade for CALLS |
| `script/m14/verify-erlang-qualified-type.ts` | the collision structure for TYPES (Q2) |
| `script/m14/verify-erlang-b2-vocabulary.ts` | the B2 vocabulary trade, X/Y/Z with its controls |
| `script/m14/verify-erlang-grammar-table.ts` | the pinned grammar's node table; the five RULED labels |
| `script/m14/verify-erlang-filescope-export.ts` | the module-less file-scope export class |
| `script/m14/erlang-cause-census.ts` | the exact cause partition (exits 11 rather than absorb a row) |
| `script/m14/incoming-gate.ts` | the five-clause arbiter over the whole population |
| `script/m60/erlang-ontology-census.ts` | the P1 census draw (regenerates `erlang-ontology-census.json`) |
| `script/m60/erlang-construct-probe.ts` | the construct inventory |
| `script/m60/erlang-override-construct-probe.ts` | the `overrides` absence evidence |
| `script/m60/erlang-parsefile-drop.ts` | per-rule parsefile drop |
| `script/m60/erlang-lane-payload.ts` | the 200-file stratified draw |

**The `validation/m14/tmp/` artifacts this page and the analyzer doc once cited no longer exist** —
that directory is scratch and was cleaned. Every figure they carried is reproducible by running the
instrument named beside it; where a figure could not be reproduced it was removed rather than left
pointing at nothing.

---

## 7. WHAT WOULD FALSIFY THIS PAGE

- **The wall falls further** without a corresponding change in an instrument → suspect the census.
- **A predefined macro reappears in `B2`** → the claim was dropped from `processMacroUse`; the
  fixture `erlang/predefined-macros-r69` fails, and `verify-erlang-macros.ts` prints the count.
- **`W1` becomes non-zero** → the residual moved into the resolver and every "declined" class must
  be re-derived; `erlang-cause-census.ts` has `--fail-nonzero-w1` for exactly this.
- **`U0` becomes non-zero** → the partition is no longer exact; the instrument exits 11.
- **A cited line number stops naming its construct** → the doc's site list is stale; every one was
  verified at HEAD on 2026-11-29.
- **A cited path stops resolving** → this page's §6 is the check.
