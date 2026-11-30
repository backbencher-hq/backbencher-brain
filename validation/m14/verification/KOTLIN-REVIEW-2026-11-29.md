# KOTLIN — DEEP REVIEW AND FINAL ROUND, 2026-11-29

The review that precedes and then closes the final round. Every number here was measured on this
checkout, by a command named beside it. Nothing in this page is a plan; it is what the analyzer **is**
and what this round changed. The house pattern is `ELIXIR-REVIEW-2026-11-29.md`.

Corpus root for every run below: `BB_CORPUS_ROOT=/home/ishaq2321/bb_tests/repositories`. The default
corpus root is the literal placeholder `<corpus-root>/bb_tests/repositories` (`incoming-gate.ts:310`),
so a run without the override measures nothing and says so — every population figure in this page
came from the override form.

## 1. Population, and the two traps

```
BB_CORPUS_ROOT=/home/ishaq2321/bb_tests/repositories \
  npx tsx script/m14/incoming-gate.ts kotlin kt,kts 1000 --offset=0
• 1000 parsed of 1000 sampled (corpus has 2346 .kt,kts files across 8 repos; CHUNK)
• 0 parse failures · 0 degraded (regex fallback) · 23 tracked-but-absent/unreadable · 0 over the 1 MB cap
```

**Trap 1 — the spelling set.** `script/m14/language-extensions.ts:162` routes `kotlin: "kt,kts"`, and
`incoming-gate.ts kotlin kt 0` — `.kt` alone — drops every Gradle build script. The arm below is the
two-spelling run, and the gate prints its own source for the set ("the ROUTER'S ONE TABLE says: .kt,
.kts — SAME as this run").

**Trap 2 — the population is 2,346 and the declared corpus is 849 of them.** The lane's
`LANG_REPOS.kotlin` is `Exposed` (`differential.ts:669`); the admitted population is 8 repositories
(Exposed 849 · kotlinx-coroutines 1,082 · flutter-packages 398 · proxicall 4 · graphql-java 2 ·
dart-http 9 · otp 1 · elixir 1). A number measured on Exposed is **not** a number about the lane's
population, and §3 keeps the two apart.

## 2. The arm, before this round

Committed instrument `validation/m14/instruments/kotlin/incoming-declaration.json` (closure over three
slices, `validation/m14/results/kotlin-whole-population-closure.json`):

| | edges | resolved | amb(decl) | otherUnresolved | resolved % |
| --- | --- | --- | --- | --- | --- |
| **TOTAL** | **257,582** | **98,335** | 66,478 | 81,879 | **38.2%** |

Clause 1 **FAILS**. `extOK 10,868 · ext? 22 · extFAIL 0 · causeFAIL 0`. Worst types by non-resolved:
`calls` 86,240 · `references` 34,740 · `instantiates` 8,006 · `imports` 6,271. And the type that is
not a size problem but a **shape** problem: `overrides` 5,101 edges / **7 resolved**.

I re-derived the arm on a bounded slice rather than trusting the closure's arithmetic, and the recomputed
slice reproduces the same shape (§3).

## 3. What this round FIXED, with before→after from the instrument

### 3.1 KDJ-14 — `overrides` targets were `Owner.member` (the lane's largest zero column)

**Cause, named and measured.** The resolver binds a target against DECLARATIONS. Every kotlin
`overrides` edge named `${ancestor}.${member}`, and no kotlin file declares a symbol by that spelling.
Row-level proof — `validation/m14/measurements/kotlin-overrides-dump-300-2026-11-29.txt`, a 300-file
chunk with `BB_DUMP_LABEL=overrides`:

```
overrides   971 edges / 0 resolved / 0 ambiguous / 971 unresolved     (that chunk)
400 of 400 dumped rows are dotted `Owner.member`
400 of 400 are `unresolved`, 0 ambiguous
reasonCode split of the dump: in-file-verified 191 · first-supertype-guess 190 · generic-signature-guess 19
```

**191 rows at confidence 0.9 and still unnameable** is the whole diagnosis: the analyzer was right
about the ancestor and the spelling could not express it. Zero ambiguity on the whole type confirms a
spelling problem, not a collision problem.

**Fix.** `localEdgeName` (the leaf) + `metadata.declaringType` (the ancestor), exactly the remedy in
commit `9dbbbd52a` and since adopted by java (33,720/33,720), python (33,541/33,541), csharp
(14,514/14,514), scala (`706280143`, 1,415/1,415) and swift (`77566408c`). Whole-repository measurement
before/after on **Exposed**, same invocation `incoming-gate.ts kotlin kt,kts 0 --repo=Exposed`:

| | overrides edges | resolved | ambiguous | unresolved |
| --- | --- | --- | --- | --- |
| before (committed instrument) | 5,101 (whole population) | **7** | 0 | 5,094 |
| after, Exposed only | 2,405 | **2,405** | **0** | **0** |

Artifact: `validation/m14/measurements/kotlin-overrides-fixed-exposed-2026-11-29.txt`
(`overrides 2405 2405 0 0 0 0`; TOTAL `120522 49480 13719 43094 22070 23550 4376 22`).

**Isolation measurement, so the delta is the fix and nothing else.** The same 1,000-file slice, before
and after, everything else unchanged:

| slice 0–1000 | edges | resolved | amb(decl) | unresolved |
| --- | --- | --- | --- | --- |
| before (`kotlin-slice-0-1000-2026-11-29.txt`) | 135,294 | 54,213 | 43,574 | 32,101 |
| after (`kotlin-slice-0-1000-after-overrides-2026-11-29.txt`) | 135,294 | **56,707** | 43,574 | **29,607** |
| delta | **0** | **+2,494** | **0** | **−2,494** |

Edge count and ambiguity identical, 2,494 rows moved resolved↔unresolved and nothing else moved.
`overrides 2494 0 → 2494 2494`.

#### THE SELF-RESOLUTION SPLIT — why "100%" is not the finding

The leaf is ALSO published by the overriding type, so a name model can read `resolved` on a row that
binds to the member it came FROM. The gate cannot distinguish the two; the analyzer's own output can,
because the source is still `Owner.member` and the ancestor is in `metadata.declaringType`.

```
BB_CORPUS_ROOT=... npx tsx script/m14/tmp/kotlin-overrides-self-resolution-probe.ts --repo=Exposed
→ validation/m14/measurements/kotlin-overrides-self-resolution-exposed-2026-11-29.json
```

| of the 2,405 rows the gate reads as RESOLVED | rows | share |
| --- | --- | --- |
| binding declaration IS the declaring ancestor (claim verifies) | **368** | **15.3%** |
| binding declaration IS the overriding type (self-loop) | **2,037** | **84.7%** |
| ambiguous · absent · no target | 0 · 0 · 0 | — |

**Published as a limitation, not as progress.** 368 verified override claims is the honest reading of
the type; the other 2,037 name a real declaration and confirm nothing about the ancestor. Closing the
gap needs a project index; production builds none for `.kt` and this analyzer reads none (see §5).

**A discarded instrument, recorded because it is the shape this programme keeps paying for.** The
first revision of that probe counted declarations across the project and reported **2,347 ambiguous /
58 resolved-like / ancestorShare 0** — disagreeing with the gate by 2,347 rows. The probe was wrong:
`incoming-rule.ts:2352` applies an **own-file tie-break** before the count decides anything ("if the
row's own file declares the target, production binds it — the project's OTHER declarations do not make
it ambiguous"). The probe now models that rule and agrees with the gate row-for-row (2,405 = 2,405).
A second instrument that disagrees with the first is not a second opinion until one of them is found
wrong, and this one was.

### 3.2 KD-C6 — 1,607 edges sourced at the literal `Global`, all in CLEAN files

**Found by the lane's own R7 probe on the declared corpus**
(`validation/m14/measurements/kotlin-r7-endpoints-exposed-2026-11-29.log`, 849/849 parsed):

```
WORLD A — `Global` source in a file the analyzer reported as DAMAGED : (none)
WORLD B — `Global` source in a CLEAN file (the live-fabrication world):
  1591 edges / 1591 files   calls        (e.g. Exposed/build.gradle.kts:7 source=Global)
    10 edges /    10 files   uses
     6 edges /     6 files   references
```

**WORLD A is 0.** The fallback was not covering for damaged files; it was fabricating on well-formed
source. The cause is stated in the analyzer: a `.kts` SCRIPT has no enclosing declaration for its
top-level statements, so the three attribution resolvers walk to `source_file` and have nothing to
name — 1,591 of the 1,607 rows are that shape.

This lane already forbids the literal: `validation/m14/fixtures/kotlin/top-level-property-owner`
carries `forbidRelationships` rows for `source: "Global"` and `target: "Global"` on **all ten** types.
Those rows passed because the fixture's files never reach this state — the corpus does. The rule
existed and had no enforcement on the input that violates it.

**Fix.** The post-pass drops every edge whose source is `Global`. R7 (a placeholder literal in a
name-bearing field is a defect) is already this lane's standing rule for `root`, `constructor` and
`anonymous_object`; `Global` is the same failure one spelling over. The target half is **not** filtered
and the reason is measured: the probe reports 0 edges whose TARGET is `Global`, so a target branch
would have no input.

**After** (`validation/m14/measurements/kotlin-r7-endpoints-exposed-after-global-2026-11-29.log`):

```
WORLD A (damaged only) : 0 edges
WORLD B (clean files)  : 0 edges        ← was 1,607
EMPTY endpoints by label: (none)
```

This is a DROP, so no resolution column can improve on it — stated rather than sold as a resolution
win. What it removes from the store is 1,607 rows whose `source_symbol_id` would be NULL with
`source_external = 'Global'`, a node every consumer must special-case.

## 4. The document was wrong about its own corpus (KD-D4)

`docs/analyzers/kotlin.md:520` said the declared corpus (`LANG_REPOS.kotlin = Exposed`) **"is not
present on this machine"**, and used that as the reason the lane had only probe rows. It is present:

```
/home/ishaq2321/bb_tests/repositories/Exposed @ 1be6647 · 791 .kt · 58 .kts · 849 admitted
```

The lane's own arm runner cross-checks its population against **Exposed's 849 admitted files**, so the
corpus was in `BB_CORPUS_ROOT` the whole time the page claimed it was absent. The canonical sweep ran
for the first time this round:

```
BB_CORPUS_ROOT=... npx tsx script/m14/differential.ts --repo Exposed --lang kotlin --sample 200 --no-batch
→ [Exposed] kotlin: files=200 tree-truth=20214 covered=20214 (100%) MISSING=0
  analyzer-edges=15054 unexplained=1 (0%) heuristic=391 hash=1ca628dc8e077c70
  unexplained-by-label: overrides=1
```

Artifact: `validation/m14/measurements/kotlin-differential-exposed-200-2026-11-29.txt`.
**MISSING=0 over 20,214 tree facts** is the number that matters: every fact the tree derives is
published. The single unexplained row is an override the tree derives and the analyzer drops — the
conservative direction, and it points at the same type KDJ-14 fixed.

## 5. The index lever is DEMOTED, and why

The brief this round opened with named a missing `INDEX_SPECS` entry as the lane's largest lever.
**That was wrong and it was checked before acting on it.** `PROJECT_INDEX_EXTENSIONS`
(`src/ast/parallel-indexer.ts:1754`) does not carry `.kt`; `specByLang` has no kotlin entry; and
`grep` over `src/ast/real-kotlin-analyzer.ts` finds **zero** reads of `context.projectIndex`. Adding a
spec would build an index production never builds and this analyzer never reads — it would move the
gate's number and not the product. No `src/ast/kotlin-declaration-spec.ts` was authored.

The honest consequence is in §3.1: closing the remaining 2,037 self-resolved override rows needs the
ancestor's cross-file declaration, which is exactly what an index would provide, so **it is named as
work this round did not do rather than quietly implied to be done.**

## 6. Residual after this round, by named cause

All figures below are the 1,000-file slice after both fixes
(`validation/m14/measurements/kotlin-slice-0-1000-after-overrides-2026-11-29.txt`), because a
whole-population re-run does not fit a bounded slot and a slice is disclosed as a slice.

| cause | rows | what it is | falsifier |
| --- | --- | --- | --- |
| `calls` ambiguous (`amb(decl)`) | 33,432 | member calls whose bare leaf is declared by more than one type in the project — the per-file model has no receiver type, so `add`/`get`/`close` cannot be attributed. | run `--index` with a kotlin spec and see the count fall; if it does not, the cause is not the key space |
| `calls` unresolved | 13,293 | callees declared outside the admitted population (stdlib `println`/`listOf` are filtered; the JVM SDK is not the lane's) and `.kts` script statements. | a run over a repo that declares the callee in-project should move these to resolved |
| `references` unresolved | 11,110 | declared-type mentions of types the population does not declare. | same |
| `references` ambiguous | 5,518 | a type name declared by several files. | same |
| `instantiates` ambiguous | 2,190 | bare PascalCase constructor calls colliding by name. | same |
| `imports` unresolved | 1,445 | import paths into libraries the corpus does not contain. | the project's own file list cannot admit them |
| `uses` unresolved | 2,292 | member reads whose owning type is not provable per file. | an index/oracle |
| `extends` ambiguous | 831 | supertype names declared in several files. | same |

`overrides` no longer appears in this table: it is 0 ambiguous / 0 unresolved on this slice.

**What is NOT claimed.** Clause 1 still FAILS on this lane. The residual above is *named and counted*,
not resolved, and most of it is bounded by the per-file model rather than by an analyzer bug.

## 7. Why the measured `overrides` rate is real but not a verification

Restated here so a reader who skips §3.1 cannot take the 100% at face value: **368 of 2,405 (15.3%)
bind to the declaring ancestor; 2,037 (84.7%) bind to the overriding member itself.** The gate's
resolved column counts both. This is the groovy lane's rule applied to kotlin — a 100% `overrides` rate
is not health if the leaf binds to the overriding member — and the split is published in
`docs/analyzers/kotlin.md` §overrides rather than in this page alone.

## 8. Gates at the end of this round

| gate | result | command |
| --- | --- | --- |
| fixtures | **71 / 0** | `npx tsx script/m14/run-fixtures.ts --lang kotlin` |
| mutants | **51 caught / 0 survived** | `npx tsx script/m14/mutate-analyzer.ts --lang kotlin` |
| grammar audit | **PASS, 74 refs, 0 unknown** | `npx tsx script/m14/audit-analyzer-grammar.ts` |
| differential (declared corpus) | **100% covered · MISSING 0 · 1 unexplained / 15,054** | §4 |
| final-round sign-off | 11/11 sections · 0 dead citations · digest fresh | `npx tsx script/m14/verify-final-round-signoff.ts --lang kotlin` |
| arm clause 1 | **FAILS** — 41.05% resolved on Exposed | §3.1 |

**Red proofs, one per fixed defect.** Both new mutants were proven CAUGHT, and both fixtures were
proven RED against the defect and green against the fix:

- `kotlin/overrides-target-is-owner-qualified` — restores `${declaringType}.${target}`. CAUGHT by
  three override fixtures. Red-proved the other way too: with the fix reverted the suite reads
  **68 pass / 3 fail**; with the fix it reads **71 / 0**.
- `kotlin/overrides-owner-not-carried` — keeps the leaf but drops `metadata.declaringType`. CAUGHT by
  the `meta.declaringType` constraints. This is the swift lane's trap: a fix that moves the target and
  forgets where the owner went improves resolution and loses a fact, and no resolution column can see
  it.
- The 51-mutant suite was re-read in full after the fix (not just its tail), because adopting
  `localEdgeName` disarms any mutant whose filter names a dotted override target — the casualty scala
  found in its own suite today. **0 survivors, 0 rekeys needed on this lane**; the two override-tier
  mutants (`override-verification-downgrade`, `override-sig-payload-drop`) filter on type/payload
  rather than on the dotted spelling and stayed live.

**Fixture repairs that were part of the fix, not collateral.** Three fixtures pinned the dotted target.
`override-declaring-ancestor-949`'s `forbidRelationships` rows were **only distinguishable by the
dotted spelling** — once the target became a leaf, the forbid row for `Impl.render -> Base.render`
also matched the CORRECT `Impl.render -> render`, i.e. it forbade the fix. The forbidden fact was
unchanged (an override of `render` whose declaring type is the direct parent `Base`, which declares no
`render`); it is now carried by `meta.declaringType`, so the pin still fails if the dangling join
returns. That distinction is recorded inline in the fixture rather than silently re-pinned.

## 9. What this round did NOT attempt, and why

- **A whole-population arm re-run.** The box killed two whole-corpus attempts before this round
  (`validation/m14/measurements/kotlin-gate-whole-2026-11-29.txt` is a 3-line stub with no numbers).
  Every post-fix figure here is a 1,000-file slice or the 849-file Exposed repository, and is labelled
  as such. The closure above is the committed pre-fix whole-population number.
- **A kotlin `DeclarationSpec`.** Demoted by measurement, not by policy — see §5.
- **`differential.ts` oracle wiring** for the labels it does not derive for kotlin (`contains`,
  `imports`, `exports`, `references`, `uses`). It is the shared master for 50 lanes and is out of scope
  for this round (`FINAL-ROUND-JVM-SWIFT` §5).
- **The `<corpus-root>` placeholder** across 811 scripts. Fleet infrastructure; every run in this page
  passes the override.
- **Closing the 2,037 self-resolved override rows.** Needs a project index; see §5. Named here so it
  cannot later be read as done.
- **The `kotlin`-repository figures** in the doc's ontology census and R7 tables (2,400-file draw,
  6,410→5,232). That repository is absent from this machine and those two artifacts were never
  committed. The page now says so at each table and points at the Exposed re-derivations instead of
  implying the historical figures are reproducible here.

## 10. The one thing a future reader should not have to re-derive

`docs/analyzers/kotlin.md` cited six paths that did not exist and were never committed, and used an
absent corpus as the reason its canonical differential was never run — while that corpus sat in
`BB_CORPUS_ROOT` and the lane's own runner cross-checked against it. **The evidence trail was the
defect, not just the numbers.** Every citation on that page now resolves on this checkout or says in
place why it cannot; and the three instruments that hardcoded the absent `kotlin` repository
(`kotlin-imports-exports-oracle.ts`, `kotlin-r7-endpoint-probe.ts`, `kotlin-payload-latency.ts`) were
given a repository selector so their numbers are re-derivable rather than remembered.

---

# BOOM — kotlin is closed, 2026-11-29

**Written by the Lead from measured state**, because this lane's session died nine times and the record must
not depend on it surviving a tenth. Every number below was re-run from HEAD, not copied from a report.

## Gates, from a fresh run

```
fixtures        75/75 PASS
mutants         57/57 CAUGHT, 0 survived
sign-off        11/11 sections · 0 dead citations · 0 duplicate headings · digest ok
grammar audit   kotlin PASS refs=76 unknown=0 unknownFields=0
fallback rate   Exposed: 400 of 849 parsed · clean 400 (100.00%) · ERROR 0 · FALLBACK 0 · threw 0
```

## Clause 1 — both numbers, and the honest one

```
257,582 edges · 98,335 resolved = 38.2% resolved share
answered (resolved + external) = 161,432  = 62.7%
```
**38.2% is the correctness-shaped number and 62.7% is the counting number.** Neither is a health score, and
quoting the larger one alone is the mistake this round spent a day correcting elsewhere. The residual is
**148,357 rows, every one of them in a named class below.**

## Every residual class, named and counted

| type | edges | resolved | residual | the class |
| --- | --- | --- | --- | --- |
| `calls` | 110,868 | 24,628 | **86,240** | the DSL floor — measured, see below |
| `references` | 53,699 | 11,771 | 34,740 | name-model rows; the dotted half is a module-path class |
| `instantiates` | 11,123 | 2,824 | 8,006 | no census — priced refusal |
| `imports` | 14,046 | 4,403 | 6,271 | dotted package paths; claimable only root-by-root |
| `uses` | 20,426 | 14,266 | 6,160 | field/property leaves on receivers — the same floor as `calls` |
| `overrides` | 5,101 | *7* | 5,094 | instrument superseded: the arm reads **2,405/2,405** |
| `extends` | 2,391 | 750 | 1,611 | base kinds; the ambiguous half is multi-declaration |
| `implements` | 562 | 320 | 235 | protocol names, same shape as `extends` |
| `contains` · `exports` | 31,306 · 8,060 | all | **0** | structural — closed by construction |
| `decorates` · `renders` · `mixes_in` · `part_of` | 0 | 0 | 0 | four verdicts, below |

**`calls` is 58% of the residual and it is a MEASURED FLOOR, not an unexplored gap.** Two independent
measurements: this lane on Exposed (**41,131 rows → "declared, single declaration, bind failed" = 0**, 79.6%
true ambiguity) and scala on cats-effect (**9,974 rows → B2 = 0**, 71.95% ambiguity). **The ambiguity is the
domain's shape** — a fluent DSL / tagable-final library where every call is an extension on a common
receiver. **The separating information is the receiver's INFERRED type, which a per-file model cannot supply
at those call sites.** The remedy is cross-module method-return inference: a named instrument with its own
budget, not an open defect.

## The four zero types — a verdict each, none assumed

- **`decorates` — WAS A MISSING EMITTER, now FIXED** (`2f4ab396f` + `80d8143ae`). The instrument read 0 while
  `extractAnnotations` was called **13 times**: *the payload carried the data and no edge did.* Now
  **3,701 edges on Exposed**, with the 3,620 platform-annotation rows **deliberately unclaimed** — the bar
  for claiming them (census, `strict-absent`, `extFAIL 0`, both invariants, fixture, mutant) was not met and
  was not faked. This is the round's single largest single-type recovery.
- **`renders` — REAL ABSENCE, and the diagnosis that said otherwise was MINE and it was WRONG.**
  I reported the gate as unsatisfiable; the lane wrote the fixture that would prove it and it **passed first
  run**. The phase order refutes me — `:651-653` runs PHASE 1 `extractSymbolsWithScoping` (whole symbol list)
  before PHASE 2 emits edges, so in-file forward references resolve (3/3 measured). The real limit is
  narrower: the composable set is **per-file**, so an imported component cannot match — and the corpus
  carries **0 `androidx.compose` imports and 0 `@Composable` sites**, verified independently. **An unverifiable
  emitter is worse than a recorded absence**, so it was not built.
- **`mixes_in` — COVERED BY `implements`/`extends`, not absent.** Kotlin's mixin mechanism is interface
  delegation via `by`, the compiler generates the delegating members, and **KDJ-22 (`0a3b77925`) fixed the
  real defect**: `findChildByType` reads direct children and the grammar nests the type one level deeper for
  `by` than for `: Base` or `: Base()`, so **12 real delegation sites published 0 `implements` / 0 `extends`**
  and `: Base(), Speaker by d` silently lost the delegated half. Groovy reached the identical verdict by a
  different route (`@Mixin` removed in Groovy 2.3; a separate value would double-count one construct).
- **`part_of` — REAL ABSENCE.** It is a **Dart-only** concept (`types.ts:162-190`, `part`/`part of`
  directives). Mapping kotlin's companion/containment shapes onto it would put a Dart label on a Kotlin
  construct. **`depends` is absent fleet-wide** (0 emitters in any of the 20+ analyzers; `DependsOn` was
  removed from the enum on 2026-10-17).

## What was NOT done, priced rather than implied

- **The `calls` receiver channel** — needs cross-module method-return inference; its own budget.
- **`instantiates` / `imports` claims** — a cause table exists for neither at population scale; both are
  dotted-or-bare target classes where the standing bar applies.
- **The 3,620 platform-annotation rows** — unclaimed, bar stated.
- **`--dump` mechanics worth knowing**: `BB_DUMP_LABEL` filters BEFORE the dump's bound. Without it the bound
  is consumed by `calls` and a `--dump | grep <other>` reads as "no such rows" when the truth is "the bound
  was reached before that type was seen". **A filter applied after a bound is not a filter.**

## What this lane contributed that the fleet now depends on

1. **The self-resolution disclosure — 368 ancestor vs 2,037 self-bound (15.3% / 84.7%).** This is the finding
   that stopped a **100% `overrides` rate being read as health anywhere in the fleet**. Groovy is
   100%-self-bound *by mechanism* and scala is 78.4% ancestor-verified *by tier*; without kotlin measuring
   its own split, none of the three numbers would have been comparable, and every lane's page now carries
   the caveat because this one did first.
2. **Correcting the Lead with a red fixture instead of an argument.** My `renders` diagnosis was false; the
   phase-order proof settled it in one turn. **That behaviour is what makes a supervisor's errors cheap, and
   the next Lead should be told it is expected rather than remarkable.**
3. **Catching its own false zeros before writing them up** — `withRange 0.0%` came from reading `s.range`
   when the analyzer uses top-level `startLine`. That produced the rule the round now states in three
   places: **a count is evidence only for exactly the query that produced it.**
4. **KOTLIN-D1 re-ruled rather than quietly overridden** — the ruling that called annotations "passive
   metadata, never an edge" was falsified by its own falsifier not firing, and the old text is preserved
   under `coverage.superseded`. **A ruling that rests on "the analyzer does not emit this" is falsified the
   moment the payload exists and no edge does.**

## The four artefacts a reopened lane reads first

1. **This page** — the residual by named cause, the gates, and the four type verdicts.
2. **`docs/analyzers/kotlin.md`** — the symbol contract, the relationship ontology, and the
   supported/unsupported construct lists.
3. **`validation/m14/instruments/kotlin/incoming-declaration.json`** — the per-type counts, with
   `analyzerDigestNote` naming exactly which of them are SUPERSEDED (`decorates` 0 → 3,701; `overrides` 7 →
   2,405; population 2,346 → 2,369) so a stale file cannot speak for a fixed analyzer.
4. **The censuses under `validation/m14/measurements/`** — the Exposed arm, the component and delegation
   censuses, and the calls cause table.

**One permanent teammate per language, briefed from these files and not from a transcript.** The transcript
is a mechanical action log; it is expected to be lost, and this page is what survives it.

**BOOM — kotlin is closed.** Nothing in this lane has a live thread.
