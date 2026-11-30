# FINAL ROUND — scala · kotlin · swift · groovy (2026-11-29)

The owner's instruction, verbatim: *"we are here to work one last time on these languages and then we
will never work on them until any issues is reported by the community, so we will do all the workable
work now, all the doable work now or never."*

This page is the campaign's **rubric and ledger**, not a narrative. It defines what "done" means for
each of the four lanes before any of them was allowed to start, so that a lane cannot be signed off on
a feeling. Every row is filled from gate output the Lead re-ran, never from an agent's report.

Four lanes run concurrently, one permanent teammate per language (the owner's standing rule: a language
gets ONE teammate, never a fork). The Lead owns the shared files and the sign-off.

---

## 1. Files the Lead owns (lanes may not edit these)

| File | Why it is shared | Who edits |
| --- | --- | --- |
| `src/ast/project-index.ts` | holds every `DeclarationSpec`; one file, four pending specs | Lead, wiring the four lane-authored spec files |
| `script/m14/incoming-gate.ts` | `INDEX_SPECS` registry + the resolution arbiter for all 50 lanes | Lead |
| `script/m14/language-extensions.ts` | THE router's extension table, read (never copied) by every instrument | Lead |
| `docs/analyzers/README.md` | the 50-page index and the measured docs-debt tables | Lead |
| `script/m14/differential.ts` | the shared differential for all lanes | Lead (out of scope for this round) |

Each lane writes **its own new spec file** (`src/ast/<lang>-declaration-spec.ts`) and asks the Lead to
wire it. This keeps the four `write_scopes` genuinely disjoint instead of advisory.

---

## 2. The rubric — a lane is DONE only when all eight hold, with numbers

Every item is a measurement, and the command is named so a reader can falsify it.

| # | Condition | Evidence required | How the Lead checks |
| --- | --- | --- | --- |
| 1 | **Population closed** — every admitted file parsed, 0 failures, 0 size-capped, 0 missed | the arm's own TOTAL row + the discovery count | re-run the gate; compare the two counts |
| 2 | **Every non-resolved edge carries a NAMED CAUSE with a count** — no undifferentiated residual | one row per cause class, with the row count | `--dump`, read the classes |
| 3 | **Each cause is either FIXED or RULED with a run falsifier** — a ruling without a command that could refute it is prose | the falsifier command verbatim | run at least one falsifier per lane |
| 4 | **Doc ↔ instrument agreement at zero** — every number and every supported/absent verdict in `docs/analyzers/<lang>.md` matches a fresh run | the diff, claim by claim | spot-check 10 claims per lane + the ones in §3 below |
| 5 | **Dead citations at zero** — every `validation/…` / `script/…` path cited by the page exists in the tree, or the sentence is gone | `grep` of cited paths vs `test -e` | re-run the citation sweep |
| 6 | **Contract complete** — the page carries all 11 `TEMPLATE.md` sections, not only the 8 the docs gate asserts | the section list | read `TEMPLATE.md` headings vs the page |
| 7 | **Fixtures + mutants green, and every FIXED defect has a RED PROOF** — a fixture or mutant that fails before the fix and passes after | the mutant id and its CAUGHT line | run `mutate-analyzer.ts --lang <l>` |
| 8 | **Provenance recorded** — the instrument names the analyzer digest it describes | `meta.analyzerDigest` = `sha256(analyzer)[:16]` | `sha256sum` vs the instrument |

Plus the honest-limits clause: **the review page must state what was NOT attempted and why.** A lane
that cannot reach clause 1 of the incoming gate says so with its residual arithmetic; it does not
imply a PASS it did not earn.

---

## 3. Starting state, measured by the Lead on this checkout (2026-11-29)

These are the numbers the lanes start from. They are the baseline the sign-off is compared against — a
lane that ends worse than this has regressed, regardless of what it fixed.

### 3.1 Gates that are already green (so greenness is not the signal)

| Gate | scala | kotlin | swift | groovy |
| --- | --- | --- | --- | --- |
| `run-fixtures.ts --lang` | 84 / 0 | 71 / 0 | 22 / 0 | 82 / 0 |
| `mutate-analyzer.ts --lang` | **47/47 caught** | **49/49** | **70/70** | **73/73** |
| `audit-analyzer-grammar.ts` | PASS (94 refs) | PASS (74) | PASS (115) | PASS (75) |
| `verify-analyzer-docs.ts --lang` (its 8 sections) | PASS | PASS | PASS | PASS |
| `coverage-block-gate.ts` | 11 impl / 11 appl / 3 excl | same | same | same |

239 mutants, all caught. The frontier is therefore not "is it wired" but **"is what it publishes true,
and does the evidence still describe the code"**.

### 3.2 The open gate — clause 1 FAILS on all four

`validation/m14/instruments/<lang>/incoming-declaration.json`:

| | edges | resolved | ambiguous | other unresolved | resolved % |
| --- | --- | --- | --- | --- | --- |
| scala | 1,039,857 | 513,138 | 390,565 | 120,487 | **49.3%** |
| kotlin | 257,582 | 98,335 | 66,478 | 81,879 | **38.2%** |
| swift | 139,595 | 49,501 | 63,086 | 19,395 | **35.5%** |
| groovy | 515,516 | 125,245 | 85,092 | 227,675 | **24.3%** |

Largest recoverable blocks, by non-resolved count:

- **scala** — references 249,556 · calls 123,226 · instantiates 50,346 · uses 46,012 · imports 17,078
- **kotlin** — calls 86,240 · references 34,740 · instantiates 8,006 · imports 6,271
- **swift** — calls 35,818 · uses 30,738 · instantiates 10,973 · implements 2,435 · extends 1,270
- **groovy** — calls 149,013 · references 90,993 · uses 27,163 · instantiates 19,681 · decorates 17,145

`overrides` is the special case: **15,601 / 5,101 / 820 / 5,863** edges at **0 / 7 / 0 / 5,863**
resolved. Every lane spells the target `Owner.method → Parent.method`; the gate's key space is bare
names, so a name-set lookup returns 0 for all of them. This is a shape question that needs the project
index (below), not a spelling patch.

### 3.3 CORRECTION (2026-11-29, same day) — the index arm is NOT the lever, and the first brief was wrong

The brief originally handed to the four lanes said production builds a project index for these four
and that the only reason the gate could not measure it was a missing `INDEX_SPECS` entry. **That was
wrong, and it was checked before any of it was acted on.** The facts, from the two files that decide:

- `PROJECT_INDEX_EXTENSIONS` (`src/ast/parallel-indexer.ts:1754`) carries
  `.sol .fs .proto .scss .java .dart .py .ts .tsx .js .jsx .mjs .cjs .cpp .cc .cxx .c++ .hpp .hxx .ipp
  .inl .cu .rb .clj .cljs .cljc` — **`.scala`, `.kt`, `.swift`, `.groovy` are absent.**
- `specByLang` (`:1820`) therefore has no entry for them either.
- Only 12 analyzers read `context.projectIndex` at all, and **scala, kotlin and groovy are not among
  them** (`real-swift-analyzer.ts` is — it already reads the channel and goes inert when absent).

So adding an `INDEX_SPECS` entry for these four would build an index that **production never builds**
and **three of the four analyzers never read**. It would change the gate's number without changing the
product, which is precisely the "a lane wired in the instrument only" shape this repo treats as a fake
green. It is **demoted, not forbidden**: a lane may still author a spec if it can show the index moves
rows through a code path it actually consumes, and the Lead will not wire a spec that only moves the
gate.

### 3.3b The REAL structural lever: three lanes never received the 2026-10-12 override-leaf fix

`overrides` is the one type where the difference between lanes is not a modelling question but a
**finished, committed, proven remedy that three of our four lanes never received.**

| lane | `overrides` edges | resolved | `localEdgeName` adopted? |
| --- | --- | --- | --- |
| java | 33,720 | 33,720 (**100%**) | yes |
| python | 33,541 | 33,541 (**100%**) | yes |
| **groovy** | 5,863 | 5,863 (**100%**) | **yes — commit `9dbbbd52a`, 2026-10-12** |
| csharp | 14,514 | 14,514 | yes |
| **scala** | 15,601 | **0** | **no** |
| **kotlin** | 5,101 | **7** | **no** |
| **swift** | 820 | **0** | **no** |

`src/ast/override-context.ts:175` documents the whole finding: *"across javascript (1,012 edges), python
(3,433) and java (4,728), 100% of `overrides` targets are dotted `Owner.member` … and 100% classify as
`unresolved` … A naming problem, not a mechanism problem."* `localEdgeName` strips the owner and keeps
the leaf, carrying the owner in `metadata.declaringType`. Commit `9dbbbd52a` — *"fix(overrides,cpp,perl,
groovy): the leaf spelling in three more lanes, WITH the owner carried in metadata"* — applied it to
groovy, cpp and perl. **scala, kotlin and swift were never in that commit**, and they still spell the
target `${owner}.${name}`:

```
scala   real-scala-analyzer.ts:1023, :1062, :1086   target: `${declaringInFile}.${s.name}`
kotlin  (same shape)
swift   (same shape — swift.md:197 records "every `overrides` edge is spelled `Owner.method ->
         Parent.method`" and calls it "a problem with the probe, not the graph")
```

That last line is itself a defect worth quoting: swift's page concluded the *gate* was wrong. The gate
was reading bare names because the other twelve lanes had been fixed to publish bare leaves. **The
defect was in the analyzer, and it was recorded as a defect in the instrument.**

**Recoverable: 15,601 + 5,094 + 820 = 21,515 edges**, against a documented, already-reviewed remedy
with a per-lane precedent and a metadata contract to copy. This is the campaign's largest single
lever, it needs no shared-file edit, and it is entirely inside three lanes' own write scopes.

### 3.4 Evidence staleness — the actual theme of this round

| | analyzer last changed | instrument generated | `analyzerDigest` claimed | matches today? |
| --- | --- | --- | --- | --- |
| scala | 2026-11-01 | 2026-10-23 | `sha256:348a48e3afbfd0c9` | **STALE** (now `77110709484f8a97`) |
| kotlin | 2026-11-10 | 2026-10-26 | `sha256:62ec3a744aaec78f` | **STALE** (now `135b0bee30331845`) |
| swift | 2026-11-12 | — (undated) | **none recorded** | unverifiable |
| groovy | 2026-11-08 | 2026-10-22 | **none recorded** | unverifiable |

**20 cited paths across the four pages do not exist anywhere**, and `git log --all -- <path>` shows
they were **never committed** — every `validation/m14/tmp/*` provenance artifact plus both scala
verification pages:

```
scala  (3): validation/m12/results/scala-corpus-sample.txt
            validation/m14/measurements/scala-arm-whole-2026-10-23.txt
            validation/m14/verification/SCALA-CENSUS.md
            validation/m14/verification/SCALA-IMPLEMENTS-R3.md
kotlin (6): script/m14/tmp/kotlin-mutant-run.ts
            validation/m12/results/kotlin-corpus-sample.txt
            validation/m14/tmp/kotlin-census-strata2400-final.json
            validation/m14/tmp/kotlin-imports-exports-oracle.json
            validation/m14/tmp/kotlin-payload-latency-after-fixes.json
            validation/m14/tmp/kotlin-r7-endpoints-after.log
swift (10): script/m14/tmp/swift-mutant-run.ts
            validation/m14/measurements/swift-renders-arm-2026-10-25.txt
            validation/m14/tmp/{swift-dangling-endpoints,swift-determinism,
              swift-ontology-census,swift-overrides-premise,swift-payload-before,
              swift-payload-verify,swift-r7-endpoints,swift-uncovered-oracle}.json
groovy (1): validation/m12/results/groovy-corpus-sample.txt
```

`.gitignore:111-112` (`.tmp-*/`, `.tmp-*`) does not cover `validation/m14/tmp/`, so these were simply
never added. None of the four lanes has a `validation/m14/verification/` page, while 12 other lanes do.

### 3.5 Gates that are green without reading anything

`coverage-block-gate.ts` prints
`NO CORPUS (entry present, run had nothing to read) 19: … groovy … kotlin … scala … swift …` — the
default corpus root is the literal placeholder `<corpus-root>/bb_tests/repositories`
(`incoming-gate.ts:310`, 811 scripts carry it), and `.corpus/` in this checkout holds only 23 JS
libraries. So the four lanes' `11/11` is a declaration check, not a population check. Every population
run in this round MUST pass `BB_CORPUS_ROOT=/home/ishaq2321/bb_tests/repositories`.

### 3.6 Docs-gate scope mismatch

`docs/analyzers/TEMPLATE.md` prescribes **11** sections; `verify-analyzer-docs.ts:90` asserts **8**.
Measured across the 50 canonical pages, **44 are short of all 11** while `docs/analyzers/README.md:112`
prints `fully complete 50/50`. Inside this round's four:

| lane | sections short (of 11) | duplicate headings |
| --- | --- | --- |
| scala | — | — |
| kotlin | `## Issue` | — |
| groovy | — | — |
| **swift** | `Unsupported / explicit-unknown`, `Evidence pointers`, `Issue` | **Corpus validation** (:154,:809) · **Complexity envelope** (:805,:1038) · regex/differential ×3 |

---

## 4. Defects found by the Lead before the lanes started (handed to the owners to verify)

These are starting points, not settled findings — a lane verifies each one and reports back.

| # | lane | defect | evidence |
| --- | --- | --- | --- |
| D1 | groovy | the instrument's `overrides` row and its `causeRulings["overrides:"]` entry ARE FROM DIFFERENT RUNS — see the refinement in §4.1, which downgrades this from "logical contradiction" to "provenance mismatch" | `types.overrides` = `{edges 5863, resolved 5863}` vs `causeRulings["overrides:"].count` = 5863, i.e. the ruling's count equals the type's ENTIRE edge count; and the ruling's falsifier names `--index` while the declared population is `index=no` |
| D2 | swift | one page, two contradictory contracts, four lines apart | `swift.md:143` "extends/implements/overrides/instantiates are ruled absent on measurement" vs `:183-186` publishing 1,336 / 2,977 / 281 / 10,754 |
| D3 | scala | `exports` is a GAP with 0 edges in one table and a supported contract in another, while the instrument counts 57,557 | `scala.md:53` ✅ vs `:270` GAP vs instrument `exports {edges 57557, resolved 57136}`; the analyzer pushes `RelationshipType.Exports` at two sites |
| D4 | kotlin | the doc's reason for not running the canonical differential is false | `kotlin.md:520` "Exposed … is not present on this machine"; `/home/ishaq2321/bb_tests/repositories/Exposed` exists @ `1be6647` |

---

## 5. Out of scope for this round, and why

Named here so "done" cannot quietly expand to include them.

| Excluded | Why | Where it is tracked |
| --- | --- | --- |
| `script/m14/differential.ts` oracle wiring for the untested labels (`contains`, `imports`, `exports`, `references`, `uses`) | the shared master for all 50 lanes; four lanes inside it would serialise everyone | `validation/m60/rel-type-coverage-baseline.json` (107 DERIVATION findings; 9 are our four) |
| the fleet-wide `verify-orphaned-mutants` failure (`TS_DERIV_MUTANTS`, 3 mutants, never run) | not our lanes | `script/m14/verify-orphaned-mutants.ts` |
| the `<corpus-root>` placeholder across 811 scripts | fleet infrastructure, not a lane | this page §3.5 |
| the 8-of-11 docs-gate scope, fleet-wide | needs one shared decision + a full re-baseline of 44 pages | this page §3.6 — the Lead fixes our four pages, not the gate |

Each lane's own review page must repeat this list with its lane-scoped slice, so no reader mistakes an
exclusion for an oversight.

---

## 6. Ledger (filled by the Lead from gate output; lanes never self-sign)

Every figure below was re-run by the Lead. A lane's report is a claim; this row is the check.

| lane | Phase 0 review | clause-1 before | clause-1 after | doc↔instrument | dead cites | contract 11/11 | mutants | digest | verdict |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| scala | **delivered** (SCALA-REVIEW-2026-11-29.md) | 49.3% (committed, `analyzerDigestAtClosure` 348a48e3afbfd0c9) | overrides **0 → 1,415/1,415** on the 729-file arm, of which **1,110 (78.4%) ancestor-verified / 305 (21.6%) self-bound**; TOTAL unresolved 37,324 → **35,918**; type params now published (`references` −4,019 class) | **exports row FIXED** (was a stale GAP; 57,557/57,136 = 99.3%), six emission sites recorded | **0** | **11/11** | **48/48** | **ok** (a003da8ae1460b8a) | **PASS on the four arbiter conditions** |
| kotlin | **delivered** (KOTLIN-REVIEW-2026-11-29.md) | 38.2% (committed, `analyzerDigestAtClosure` 62ec3a744aaec78f) | **41.05%** on whole Exposed; overrides **5,101/7 → 2,405/2,405** on the same slice, +2,494 resolved — of which **368 (15.3%) bind the ancestor and 2,037 (84.7%) self-bind** | **0 dead cites**, `## Issue` added, false corpus-absence replaced by a real sweep (100% covered, MISSING 0) | **0** | **11/11** | **51/51** | **ok** (0df8858c1b721de6) | **PASS on the four arbiter conditions; clause 1 still 41.05%** |
| swift | **delivered** (SWIFT-REVIEW-2026-11-29.md) | **53.7%** from the arm (§9.2), not the instrument's 35.5% | overrides **0 → bindable**; receiver typing published (40,207-row class); **extends 452/1,336 wrong labels now disclosed** | contradiction FIXED, duplicates consolidated | **0** | **11/11** | **75/75** | **ok** | **PASS on the four arbiter conditions** |
| groovy | D1 evidence delivered | 24.3% | not yet measured; D1 resolved (table true, ruling false) and the writer now REFUSES the shape | open | 1 | 11/11 | 73/73 | recorded | **in progress** |

### 6.1 What has actually moved (verified, not reported)

| change | commit | verified by |
| --- | --- | --- |
| scala overrides leaf: **0 → 1,415/1,415**, total unresolved −1,406 on the 729-file arm, red-proved by reverting only the analyzer | `706280143` | Lead, same-invocation before/after; fixtures 84/84 both ways |
| swift overrides leaf + owner to `metadata.overriddenOwner`, red-proved (fixture fails 21/22 dotted, 22/22 fixed) | `77566408c` | Lead, `run-fixtures --lang swift` = 22/22 |
| swift doc: contradiction gone, 2 duplicate families consolidated, 3 template sections added, digest recorded | `680adcb16` | Lead, sign-off gate: 11/11 · 0 dup · digest ok |
| marker table prints the `type` column its header promised — unblocked every merge's wall table | `643a9c71b` | Lead, 0/2 rows parsed before vs 2/2 after |
| sign-off arbiter + this rubric | `643a9c71b` | self-test 7/7 arms |
| four lanes' evidence preserved across OOM deaths | `77d43f532` | Lead, artifacts in tree |
| groovy writer+merge: the two channels must agree (rules ⊆ ambiguous+unresolved), a parser that matches nothing must REFUSE, bun-only ROOT fixed, digest recorded | `d092c24ac` | Lead, `--self-test` = **5/5 arms**, incl. the committed 5,863-vs-0 shape firing |
| scala's SDJ-14 mutant + swift's two rekeyed mutants, both proven | `5f280ad97` | Lead, `--lang scala` **48/48**, `--lang swift` **71/71** |
| swift: receiver typing (the receiver's declared type, with four refusals + a conflict-withdraws rule) | `1c749c69d` | Played forward honestly — but its "cannot move a count" claim was WRONG (§10.1) |
| swift: the base-kind presumption disclosed — 452 of 1,336 `extends` edges were PROTOCOL types wearing the superclass label at confidence 1.0 | `95a339e5a` | Lead: signoff PASS, fixtures 24/24, mutants **75/75** |
| groovy: the page claimed a differential pass its OWN cited artifact denies (TP 111 / FP 78 / FN 19, precision 0.587, `passed: false`) | `229d86d73` | Lead, read the artifact directly |

### 6.2 Known-open, and who owns each

| item | owner | why it matters |
| --- | --- | --- |
| intent-closure gap (820 short = exactly the overrides count) | **Lead**, `incoming-gate.ts` | an instrument defect that hides a whole class; swift diagnosed it |
| kotlin + groovy `analyzerDigest` absent/stale | lane | no reader can tell which code the numbers describe |
| scala `exports` row says GAP; instrument says 57,557 | lane | doc↔instrument disagreement, condition 4 |
| kotlin `## Issue` section; 6 dead cites | lane | sign-off conditions 5, 6 |
| groovy: unregenerable instrument (closure file absent), bun-only ROOT in the writer | lane | an instrument that cannot be re-run is not evidence |
| **production never builds a project index for these four** | **decision, not a task** | §3.3: wiring the gate alone would be a fake green |



---

## 7. MEASUREMENT DISCIPLINE (added 2026-11-29 after three agent deaths)

**THREE OF THE FOUR LANE SESSIONS DIED IN PHASE 0, and the cause was the box, not the work.**
`/proc/meminfo` at the time: `MemTotal 15.8 GB · MemAvailable 370–610 MB · Swap used 9.8 GB of 19.9`.
Node's default heap is 4.1 GB and each whole-population arm holds a project key space in memory, so
**four concurrent whole-population walks on a 15.8 GB box is an OOM, not a race.** The three deaths:

| lane | died on | left behind |
| --- | --- | --- |
| scala (×2) | arm started, nothing written | `.scala-tmp/arm-noidx.txt` (0 bytes) |
| kotlin | arm started, nothing written | `validation/m14/measurements/kotlin-gate-whole-2026-11-29.txt` (3 lines, startup only) |
| swift | arm started, nothing written | a **260-line arm** + a **330-line draft spec** — real work, recovered |

⇒ **THE RULE, and it is not optional:**

1. **Never run a whole-corpus arm.** `merge-arm-slices.ts` records the measured ceiling: *"width 2,000
   -> DIED … width 1,000 -> DIED … width 500 -> OK"*. Use `--offset=N` slices of **≤500 files** and
   `merge-arm-slices.ts` to turn them into a closure, or `--repo=` to measure named repositories
   (measured working: scala `--repo=cats-effect,gql-sangria` = 729 files, 111,583 edges, self-test
   PASS). A stride of `40` also completes (swift, 2,378 edges, self-test PASS) and is the cheap probe.
2. **Write to disk as the run prints.** `... | tee validation/m14/measurements/<lane>-arm-...txt`.
   A run whose output exists only in a transcript is a run that did not happen.
3. **At most TWO lanes measure at once.** The other two read source, write docs, and author fixtures.
4. **The Lead stops running gates while two lanes measure.** My own `incoming-gate` invocations
   competed with the agents for the same memory and made their deaths more likely.

Recovered work that survives and must not be redone: swift's arm at
`validation/m14/measurements/swift-arm-2026-11-29.txt` (1,507 files, **149,952 edges, 61,837
ambiguous+unresolved**, and — importantly — it is a **NEWER population than the committed instrument**,
which recorded 139,595 edges), plus a draft `src/ast/swift-declaration-spec.ts`.

### 4.1 D1 REFINED — my first reading of the groovy contradiction was too strong

I first reported that groovy publishes the same 5,863 `overrides` edges as fully resolved AND fully
unresolved. That is the arithmetic, but **the mechanism is provenance, not a live contradiction**, and
the difference decides who fixes what. Measured:

- `types.overrides` = `{edges 5863, resolved 5863, ambiguous 0, otherUnresolved 0}` — a lane at **100%**.
- `causeRulings["overrides:"].count` = **5863** — exactly the type's ENTIRE edge count, which is
  suspicious on its face: a wall class is a SUBSET of unresolved rows, so a class count that equals the
  whole type's edge count can only be true if the type were 100% unresolved.
- The ruling's own falsifier names `bun script/m14/incoming-gate.ts groovy groovy,gvy,gradle 2000 --index
  --offset=N`, while the declaration's own `meta.population` line says **`index=no`**.

⇒ **The causeRulings block was derived from an INDEXED run and the types table from a non-indexed one**,
or one of the two was never regenerated. The writer builds both from a single `arm` object
(`groovy-declaration-writer.ts:113-128`), so a single run cannot produce both shapes — the file on disk
is a **mix of two runs**, and nothing in it says so. The five-bucket closure check at `:73` passes
because both halves are internally consistent; the defect is that they are not the SAME measurement.

**Consequence for groovy's owner:** do not "reconcile" the two numbers by editing one. Re-derive both
from one run and record the population line and the digest. And the check to add to the writer is not
"do the buckets sum" (they do) but "does any ruling's count exceed that type's unresolved+ambiguous
total" — which is exactly this defect and would have caught it.

### 4.2 THE OVERRIDES LEVER, TESTED ACROSS ALL 39 INSTRUMENTS

Rather than trust the three-lane anecdote, I tested the hypothesis against every instrument in the tree:
**does target spelling predict override resolution?** Result — it is near-binary:

```
java        33,720 /  33,720   100.0%     python     33,541 /  33,541   100.0%
groovy       5,863 /   5,863   100.0%     csharp     14,514 /  14,514   100.0%
rust         2,910 /   2,910   100.0%     c            4,763 /   4,552    95.6%
cpp          5,784 /   5,534    95.7%     dart       288,840 / 273,191   94.6%
------------------------------------------------------------------ the cliff
perl         1,419 /       9     0.6%     kotlin      5,101 /       7    0.1%
scala       15,601 /       0     0.0%     swift         820 /       0    0.0%
go           1,001 /       0     0.0%     objc          786 /       0    0.0%
yaml            32 /       0     0.0%
```

Nothing sits between 0.6% and 94.6%. A lane is either publishing bare leaves (≈100%) or dotted
`Owner.member` targets (≈0%). **Seven lanes are on the wrong side; four of them are in this round or
adjacent to it, and the remedy already exists and has shipped twice**: `localEdgeName()` in
`src/ast/override-context.ts:175`, commit `9dbbbd52a` (2026-10-12) for cpp/perl/groovy and the older
java/csharp/python/rust wave.

**Total recoverable across the fleet: 24,744 edges** (`scala 15,601 · kotlin 5,094 · perl 1,410 ·
go 1,001 · swift 820 · objc 786 · yaml 32`). Inside this round's four lanes: **21,515**.

`perl`, `go`, `objc` and `yaml` are NOT this round's lanes and are not assigned here — but this table
is the evidence a future owner needs, and leaving it in the campaign record is cheaper than
re-deriving it.

---

## 8. LANE FINDINGS THAT SURVIVED THEIR SESSION'S DEATH

Recorded here because four sessions were killed by the box (§7) and their evidence would otherwise be
lost with the transcript. Each is stated with the command that produced it, and each is the LANE's
finding, not the Lead's.

### 8.1 kotlin — the overrides defect, proven from the raw dump (D1-confirming)

`BB_CORPUS_ROOT=/home/ishaq2321/bb_tests/repositories bun script/m14/incoming-gate.ts kotlin kt,kts 300 --dump`
→ `validation/m14/measurements/kotlin-overrides-dump-300-2026-11-29.txt`, **403 rows**:

```
dotted targets 400 / 403      (99.3%)
outcome        unresolved 400   (+1 "REACHED" row, 2 blank)
reasonCode     first-supertype-guess on the sampled head
```

Every dotted target is `Owner.member` (`Table.primaryKey`, `IntEntity.searchQuery`, …), and 191 of them
carry `in-file-verified` at confidence **0.9** — i.e. the analyzer is confident and the spelling is
still unnameable. This is §4.2's cliff measured directly inside the lane, and it replaces inference
with a dump.

### 8.2 kotlin — the Exposed differential RAN, and the doc's excuse was false

```
[Exposed] kotlin: files=200 tree-truth=20214 covered=20214 (100%) MISSING=0
         analyzer-edges=15054 unexplained=1 (0%) heuristic=391  hash=1ca628dc8e077c70
         unexplained-by-label: overrides=1
```
`validation/m14/measurements/kotlin-differential-exposed-200-2026-11-29.txt`

`docs/analyzers/kotlin.md:520` says the declared corpus is "not present on this machine" and therefore
that only probe rows exist. **It is present and the sweep runs**: 100% coverage, 0 MISSING, 1
unexplained edge in 15,054 (0.007%). D4 is confirmed and the page's escape hatch can be deleted.

### 8.3 swift — the arm that must replace the committed instrument

`validation/m14/measurements/swift-arm-2026-11-29.txt`, 1,507 files / 14 repos:
**149,952 edges**, 41,133 ambiguous + 20,704 unresolved = **61,837**, self-test PASS.

- **`renders` is NOT zero**: the arm reads `renders 15, resolved 0, otherUnresolved 1`. The committed
  instrument says 0; the page says 15 edges / 13 files and cites an artifact that was never committed.
  The PAGE was right and the COMMITTED INSTRUMENT is stale — the reverse of what a reader would assume.
- **INTENT CLOSURE FAILS**: 9 types carry unaccounted edges (`calls 29,636 · uses 18,006 · imports
  3,697 · references 3,947 · exports 21 · extends 1,232 · implements 2,258 · instantiates 9,779 ·
  renders 14`) and the gate itself says *"A class is missing from the classification."* That is an
  instrument defect, and it is worth more than a resolution point.

### 8.4 groovy — D1 resolved, and it overturns my own first reading

The groovy owner proved the two channels are not both live: `types.overrides` is TRUE (197/197 on a
300-file probe, 100% at every file count tried) and `causeRulings["overrides:"]` is FALSE. The
mechanism it found — and I verified the first link in `script/m14/incoming-gate.ts` — is three broken
links:

- **D1a (Lead's file, confirmed)**: the `EDGES A MARKER SET EXPLAINS` header (`incoming-gate.ts:3905`)
  declares a `type` column, and `show()` (`:3917-3929`) **never prints one** — it emits `w(m.sig, …)`
  first. `groovy-arm-merge.ts:96` then reads `m[1]` as the type and rejects it unless it is in `TYPES`,
  so **`walls.classes` is always `[]`**. The gate's own promise is unmet and every merge written
  against this table inherits the blind spot.
- **D1b**: the closure file the writer reads
  (`validation/m14/measurements/groovy-arm-closure-2026-10-22.json`) is not in HEAD or history — only
  `groovy-grammar-nodes.json` is tracked. **The committed groovy instrument is unregenerable**, which
  is why the ruling drifted unobserved.
- **D1c**: `groovy-declaration-writer.ts:30` uses bun-only `import.meta.dir`, so the writer is
  unreachable from its documented entry.

⇒ **D1 is WITHDRAWN as a "logical contradiction"** and replaced by the above. The lesson is the one
this campaign keeps relearning: a lane that resolves 100% of `overrides` is not healthy if the target
is a bare leaf, because the leaf resolves to the OVERRIDING method itself — the gate's header already
says it "cannot tell a right pick from a wrong one". **A high overrides rate is not evidence of
progress on this type, in any lane.**

---

## 9. CROSS-LANE FINDINGS (verified by the Lead, not taken on report)

### 9.1 THE FALLBACK CONTAMINATION — it affects all four lanes, and no gate can see it

Swift's owner found that its `calls` census carried confidences `{0.95: 16,703, 0.5: 5,404, 0.4:
1,158}` while the Swift analyzer can emit exactly **one** value for a `calls` edge. I verified the
mechanism in `src/ast/pool-worker.ts`:

- `:458` and `:484` emit `confidence: 0.4` / `0.5` from the **regex fallback** path, and `:502
  extractFallback` marks its output `fallback: true`.
- The fallback fires on `sizeBytes > FULL_AST_LIMIT` (1 MB, `:1442`) **and** on a grammar crash —
  `parseFile` catches the crash and returns the fallback rather than an error.
- The Swift analyzer's own only `0.5` is the overrides first-parent guess (`:2240`), so a `0.5` on a
  `calls` edge cannot be the analyzer's.

⇒ **Any lane that measures through `parseFile` over a whole corpus has some of its "analyzer output"
that is not the analyzer's.** 6,562 Swift `calls` edges were fallback-produced. The census reported
`filesFailed: 0` because a crashed file returns a *successful* fallback — so in every published counter
a crashed file is indistinguishable from a clean parse that declared nothing.

**What each lane must do:** run its census with the fallback columns (or `BB_`-flag the fallback
off), separate fallback edges from analyzer edges, and state the split. No lane may quote a
resolution rate over a mixed population without saying so.

### 9.2 THE INSTRUMENTS ARE PRE-FIX READINGS, AND SWIFT'S ARM SUPERSEDES ITS OWN

Swift measured 1,507 files / 14 repos at **149,952 edges** against the committed instrument's
**139,595** on the same pinned revisions. Five types moved and five did not — which rules out a corpus
change (that would move all ten). The moved five are the ones whose emission path changed in SHARED
code after the instrument was written (`engine.ts`, 2026-11-25, `f5309c9ff`; `incoming-rule.ts`,
2026-11-28, `ecab37bcf`).

⇒ **The clause-1 "before" for swift is 80,502/149,952 = 53.7%, not the 49,501/139,595 = 35.5% in §3.2.**
I am keeping both numbers visible rather than replacing one with the other, because the 35.5% is what
the committed artifact says and the 53.7% is what the code does — and the difference between them is
itself the finding.

### 9.3 apple/swift HAS LEFT THE CORPUS ROOT

Measured today: 199 repo directories under `/home/ishaq2321/bb_tests/repositories`, **none is
apple/swift**, and **no repo there holds >5,000 tracked `.swift` files**. Five of the lane's probes
hard-pinned it and exited 2 on absence — so a reader following the page's commands got **no artifact
and could not tell a missing corpus from a broken probe.** The owner patched all five to skip-and-record
into `corpus.missingRepos`.

⇒ **Every 1,256-file figure in `docs/analyzers/swift.md` is a HISTORICAL reading.** They must be
labelled as such, not deleted — a labelled historical number is evidence; an unlabelled one is a lie
about the present.

### 9.4 THE INTENT-CLOSURE GAP — diagnosed, and it is the Lead's file

9 types fail to close in swift's arm (`calls 29,636 · uses 18,006 · imports 3,697 · references 3,947 ·
exports 21 · extends 1,232 · implements 2,258 · instantiates 9,779 · renders 14`). Swift's owner
measured the four intent classes summing to 119,132 against a resolved side of a different total, and
narrowed the gap to: the intent table does not carry the `causeOK`/`bindOK` columns, and for swift the
residual looks like **149,132 vs TABLE 1's 149,952 — exactly 820 short, which is the overrides count.**
That is `incoming-gate.ts`, i.e. mine, and it is queued.

Note the sequencing: swift's overrides fix makes those 820 rows *bindable*; the intent table must then
actually count them. Two different defects that happened to wear the same number.

---

## 10. LEAD RULINGS THIS ROUND (so a later reader does not re-litigate them)

### 10.1 The owner channel IS authoritative — a lane may not claim "metadata only"

Swift's receiver-typing commit initially said the change "cannot move a resolution or ambiguity count
because no target spelling changes". That is wrong, and I sent the correction: `incoming-gate.ts:2074`
routes every `calls`/`uses` row carrying `metadata.owner` through `ownerChannelVerdict`, and `:1778`
reads `md.owner`. The rule at `:2071-2073` is explicit — for those rows *"the channel is AUTHORITATIVE:
the store withdraws the name binding, so a name-count outcome is not what production holds."*

So publishing the receiver can move rows in **both** directions: UP where the owner disambiguates a
collision, and **DOWN** where production deliberately nulls a row whose owner does not own the member.
The second direction is the one a lane would be tempted to omit, and it is legitimate for this lane's
headline number to get *slightly worse* while the graph gets more correct.

**A 45-file stride run cannot test this.** The owner pools are filled from the files a run PARSED
(`:1646-1658`), so a sample starves them: swift's first attempt read `declined 137, ownerAbsent 118` —
the sample missing the owner, not production declining it. The gate discloses the bias itself at
`:3759`. Owner-channel questions need whole repositories or contiguous chunks, never strides.

### 10.2 A 100% `overrides` rate is not health in ANY lane

Groovy established it and the whole campaign now carries it: after `localEdgeName`, the target is the
bare member leaf, and the overriding method publishes under that same leaf. So the edge can resolve to
**the overriding method itself** — a self-pick. Every lane's page must say which it has:
`scala 1,415/1,415` and `groovy 5,863/5,863` are 100% and are NOT evidence of correctness; the gate's
own header has always said it *"cannot tell a right pick from a wrong one."*

### 10.3 Adopting `localEdgeName` disarms mutants, and the suite still reads green

Scala found two of its OWN mutants reporting `SURVIVED (0 -> 0)` after the fix, because they filtered
on the dotted spelling; swift's two had the same shape. **Every lane that adopts the leaf spelling must
re-run its FULL mutant suite** — not just the new mutant — and rekey any survivor onto (bare target,
`metadata`-carried owner). Broadcast to all four lanes; scala 48/48, swift 75/75 verified after rekey.

### 10.4 Scala's two decisions

- **Class A (type parameters): GO.** Verified the probe myself — 6 declared, 0 published as symbols,
  10 of 12 `references` rows naming one. Java's `emitJavaTypeParameterSymbols` (`:6885`) is the shipped
  precedent, including its own measurement (1,588 rows naming a declaration that existed nowhere).
  Conditions: name stays BARE, `kind: Type`, range on the variable's own line, and fixture movement
  reported with reasons rather than silently absorbed.
- **Class B (platform roots): split.** `scala` joins `SCALA_JVM_PLATFORM_ROOTS` (keeps all four guards);
  widening to BARE platform words is **refused** — a bare target cannot be distinguished from a project
  declaration by spelling, and the hiding risk makes an external claim worse than an honest unresolved
  row.

---

## 11. THE OWNER CHANNEL IS NET-NEGATIVE FOR SWIFT — a negative result, verified, and it is a PRODUCTION defect

Swift measured the receiver channel on a whole repository (554 of 554 swift-nio files, no stride) and
the answer is negative. I asked for this measurement after correcting a 45-file run that could not
support its conclusion; the corrected run is what produced the finding.

| | count |
| --- | --- |
| rows carrying `metadata.owner` | 6,905 |
| resolved by the owner channel | **0** |
| declined | 6,905 (`noMember` 3,406 · `ownerAbsent` 3,288 · `ownerAmbiguous` 211) |
| **name-resolved rows the channel makes UNRESOLVED** | **1,583** |

So the channel is **−1,583 with no compensating gain**, and the 40,207 ambiguous rows it was meant to
attack are not reduced by one. Shipping it as a win would be exactly the unmeasured claim this round
exists to remove.

### 11.1 The causes are in PRODUCTION, not only in the model

The gate's `OWNER_CLASS_LIKE` (`script/m14/owner-channel.ts:57`) is `{class, interface, trait, enum}`.
Swift publishes **struct, actor and extension** as symbol kinds (`real-swift-analyzer.ts:114-119`), and
measured over a 45-file production-parser sample of another repo, **173 of 210 type declarations
(82.4%) were kinds the channel cannot see** (extension 124 · struct 49 · class 20 · enum 15 ·
interface 2).

**I verified this is production's own list, not an artefact of the model:** `src/ast/member-owner-
resolution.ts:69` declares `const CLASS_LIKE = ["class", "interface", "trait", "enum"] as const`, and
`:263-273` selects owner candidates with `symbol_type IN (…)` over exactly that set. So for Swift the
production owner pass cannot see 82% of the types that own members, and the model is faithful to it.

**Blast radius, measured, not assumed:** twelve analyzers publish `struct`/`actor`/`extension` kinds
(c, cpp, csharp, dart, elixir, erlang, fsharp, go, nim, objective-c, rust, solidity) plus swift and
kotlin. Any of those languages whose owners are typically structs is exposed the same way.

### 11.2 RULING — reported, not fixed, and why that is the right call

Swift declined to widen the shared set and brought me the evidence instead. **That was correct, and I
am not widening it in this round either.** `FILTER_KINDS`' own comment records the reason the list must
not drift casually: it is *"MIRRORED from `validation/m14/fixtures/php/reason-census.mts`'s
`FILTER_KINDS` rather than re-derived, because that table is what the 24,223 + 2,756 were priced with:
a pass whose filter differed from the price would move a DIFFERENT number than the one the lane
published, and the difference would look like a measurement."* Adding three strings to a set that php,
dart, python and the TS lanes also read would silently re-price every one of their published numbers.

⇒ This is a **fleet decision with a fleet re-measure attached**, filed here with its falsifier
(`script/m14/tmp/swift-owner-probe.ts --repo=swift-nio`, which runs the same data through the model
twice — as shipped, and with `{struct, actor, extension}` added — and prints both reason breakdowns).
It is deliberately NOT done inside a four-language final round.

### 11.3 What this cost, and what it bought

Cost: one lane's receiver-typing work is recorded fact with a net-negative consumer for now.
Bought: a production defect that was invisible from inside any single lane — the gate said `declined`
and the analyzer was right, and only a whole-population measurement with the reason breakdown showed
that the *shared* rule cannot see the language's dominant owner form. **A lane that had "fixed" its
own analyzer to make this number move would have hidden the real defect.**

---

## 12. KOTLIN CLOSED — and the self-resolution split is the campaign's most important number

Kotlin is complete: sign-off **PASS** (11/11 sections, 0 dead cites, 0 dup headings, digest ok),
fixtures **71/0**, mutants **51/51**, grammar audit PASS, and the declared-corpus differential run for
the first time ever (200 files, tree truth 20,214, 100% covered, MISSING 0, 1 unexplained in 15,054).
All four of those I re-ran myself.

### 12.1 KDJ-14, the overrides lever, with a clean isolation delta

Same 1,000-file slice, **edges identical at 135,294 and ambiguity identical at 43,574**, so only the
spelling moved: `overrides 2,494/0 → 2,494/2,494`, total resolved `54,213 → 56,707`. Whole Exposed:
`2,405/2,405` and total **49,480/120,522 = 41.05%**. Red proof both directions: reverted 68 pass/3 fail,
fixed 71/0.

### 12.2 THE NUMBER THAT REFRAMES THE WHOLE LEVER

Kotlin measured what no other lane did: of the **2,405 rows the gate reads resolved**, only
**368 (15.3%) bind to the declaring ancestor**; **2,037 (84.7%) bind to the overriding member itself.**

⇒ This is §10.2 proven rather than argued. The four-language overrides lever recovers ~21,515 edges of
*spelling*, and for the majority of them the binding is a **self-loop** — the row "resolves" to the very
method that declared it. Scala's 1,415/1,415 and groovy's 5,863/5,863 have not been split this way yet,
and on this evidence they should be assumed to contain the same mixture until measured.

**The gate was never wrong to count them resolved** — production's resolver does bind them. What was
wrong was reading the number as correctness. Closing the 2,037 needs a project index to name the
ancestor, and kotlin independently confirmed the index is demoted (no `.kt` in
`PROJECT_INDEX_EXTENSIONS`, zero `context.projectIndex` reads). So this residue is a **known, measured,
correctly-attributed limit**, not an open defect — and the page says so where a reader will see it.

### 12.3 Two rulings I gave kotlin

1. **The ledger records BOTH numbers side by side** (`2,405/2,405` and `368 verified claims`), exactly as
   the lane recommended. One column would let the lane be credited for a self-resolved column; the pair
   tells a reader what was gained and what it means. Recorded that way in §6.
2. **The two historical tables stay LABELLED, not re-derived.** They were measured on a `kotlin` repo
   that is absent from this box; relabelling a measurement as a historical record is honest, and
   spending a slot to re-derive tables nobody's conclusion now depends on is not how a final round
   should spend its last hours.

### 12.4 Kotlin's own new defect — a DROP, correctly claimed as one

**KD-C6**: 1,607 edges sourced at the literal `Global`, **every one in a file the analyzer reported
CLEAN**. That is fabrication on well-formed source, not damage cover — all 1,591 of them `.kts` script
statements with no enclosing declaration. The lane's fixture already forbade `Global` on all ten types;
the fixture's files simply never reached that state. Dropped; WORLD B now 0.
**No resolution column improves and the lane does not claim one.** That distinction — a fix that removes
lies without inflating a metric — is exactly what this round is for.

### 12.5 The dead-citation root cause, which is shared

Three of four instruments hardcoded `CR/kotlin`, so their artifacts **could never have been produced on
this box** regardless of who ran them. The same class of defect as D4 (the page claiming the corpus was
absent when it was present) and as the `<corpus-root>` placeholder across 811 scripts. Two instruments
now take a repo selector and were re-run on Exposed; the citations resolve to real artifacts.

---

## 13. A CLAIM'S ROOTS MUST BE NAMESPACES THE CORPUS CANNOT DECLARE

Scala reversed my ruling on widening `SCALA_JVM_PLATFORM_ROOTS` to `scala`, and **the reversal is
correct — my ruling was wrong.** I had conditioned it on the invariant "0 resolved-or-ambiguous among the
candidate rows", measured on cats-effect where it holds. The owner checked the corpus where the ROOT
lives, which is the check I skipped:

- **1,001 files** under scala3 declare `package scala.*`.
- `library/src/scala/collection/immutable/List.scala` opens `package scala / package collection /
  package immutable` — the corpus declares inside the very namespace the claim would mark external.
- **309 files** name `scala.collection.immutable` while sitting outside the library, and guard 4 cannot
  refuse them: `ownModuleHead` comes from the EDGE'S OWN FILE (`real-scala-analyzer.ts:2992-2996`), so a
  compiler file with `package dotty.tools` passes the guard and then certifies a name its own project
  declares.

⇒ **THE RULE, and it outranks the invariant test I wrote: a claim's roots must be namespaces the
admitted corpus CANNOT declare.** `java`/`javax`/`sun` pass on scala3 (one file writes `package java.lang`,
which guard 4 does refuse). `scala` fails by a thousand files. Cost of omitting it: 358 honest
unresolved rows on one corpus. Cost of adding it: a class of hidden resolutions across 309 files on the
largest corpus in the lane.

**This is the second lane-correction of the round** (swift's owner channel was the first), and both were
worth more than the instruction they overrode. The pattern to keep: a Lead condition stated on one corpus
is not a condition — the invariant has to be tested where the mechanism is most dangerous.

---

## 14. GROOVY'S `decorates` LEVER — the largest single recovery of the round, and it is a CITED VOCABULARY

`decorates` was the lane's second-largest residual: 17,915 edges, 770 resolved. The census split it
**21.8% declared / 78.2% declared-nowhere** (Override 6,010 · CompileStatic 1,996 · Unroll 572 …), and
the lane emitted **zero** claim keys of any kind while java emits them on the same JVM family.

MEASURED over the whole admitted population (17 contiguous 500-file chunks, 8,102 files, merged):

```
decorates  edges 17,915  resolved 827  unresolved 3,099  extOK 13,904  extFAIL 0
unresolved+amb  17,145  ->  3,184        (-13,961)
TOTAL      edges 528,318  resolved 138,465  residual 298,275
```

### 14.1 Why this one is safe, when a namespace claim usually is not

Three properties, each of which a reader should check before trusting the number:

1. **The list is the census's COMPLEMENT, not a guess.** Every name in it was measured as declared by
   no file in the population; the 21.8% that IS declared is deliberately absent, so the list cannot
   even look like it claims project code.
2. **It is emitted `strict-absent`** (`incoming-rule.ts:715`): honoured ONLY where the run declares
   nothing for the target. A project that vendors its own `@Override` still resolves to its own
   declaration and the claim falls through. Without that marker the list would be an excuse rather than
   a citation.
3. **`extFAIL` is 0** — the pre-registered falsifier. A claim that REFUTES rows would be worse than the
   gap it fills.

And three names are excluded on purpose: `package`, `class`, `name` are error-recovery artefacts lexed
as annotation names, and certifying them would launder a parse defect into `extOK`. This is the line
between a citation and a fabrication.

Contrast with §13: the `scala` platform root was REFUSED because the corpus declares inside that
namespace. Here the corpus provably declares outside it. **Same mechanism, opposite answer, and the
difference is the measurement, not the taste.**

### 14.2 The mutant that matters

Three mutants, all caught (76/76 total): claim dropped · claim list blind · artifact certified. The
middle one is the hiding risk — **a name the corpus DOES declare added to the list** — pinned so the
list cannot silently grow into project code. Any future lane adding a name to this vocabulary has to
get past that mutant.

### 14.3 D1b closed, and the closure is now regenerable

The merge produced the artifact the committed instrument was derived from and that had **never existed
in HEAD**: `validation/m14/measurements/groovy-arm-closure-2026-10-22.json`, 8,102 files across 8
repos, coverage OK, closure "ADDS UP EXACTLY" per type, **27 wall classes**. That is why the D1 ruling
drifted unobserved — nobody could re-run the instrument — and it is now re-derivable from committed
chunks. The 27 classes are the first honest wall table this lane has had, because the gate's marker
table never printed the type column its header promised (fixed in `643a9c71b`).

---

## 15. GROOVY CLOSED — and its self-resolution is 100% BY MECHANISM, which means sampling cannot move it

Sign-off **PASS** (11/11 · 0 dead cites · 0 dup · digest **ok**, `sha256:34d2adae0ddf54f3` now that the
instrument finally regenerates), fixtures **83/83**, mutants **76/76 caught 0 survived**, writer
self-test **5/5**.

### 15.1 The split, and why it is the extreme of kotlin's finding

Two INDEPENDENT contiguous 300-file slices (not strides), 123 resolved rows sampled:

```
slice    [0, 300)      28 resolved → 28 self-bound (100.0%), 0 ancestor
slice [3000, 3300)     95 resolved → 95 self-bound (100.0%), 0 ancestor
```

And the owner gave the reason it is exactly 100%, which I verified in the arbiter rather than accepting:

1. the gate resolves a bare target only when the name occurs **exactly once** in the project
   (`incoming-rule.ts`, the `decls > 1` ambiguity branch, with `decls <= 1` returning `resolved`);
2. this lane's target is `localEdgeName(targetFqn)` — the **bare member leaf**;
3. the overriding method is itself a declaration carrying that leaf.

⇒ If the ancestor ALSO carried the leaf, the name would occur ≥2 times and the row would read
**ambiguous, not resolved**. So a resolved bare-leaf `overrides` row *requires* exactly one declaration
of that leaf, and that declaration IS the source method. **Self-binding is the only route to `resolved`
for this edge shape** — so more sampling cannot change the ratio, and the population was not needed.

kotlin measured 15.3%/84.7% because some of its rows still carry `Owner.member`; groovy's never do.
Same defect, two mixtures, and the ratio is a **property of the target's spelling**, not of the corpus.

Published in three places as required: instrument `meta.overridesSelfResolution` (with
`measuredOn`/`resolvedRowsMeasured` so the ratio's basis travels with it), the review page §2, and a new
doc section titled "`overrides` AT 100% IS NOT HEALTH".

### 15.2 The correction groovy made to MY merged figure, and it is accepted

I recorded TOTAL `138,465 resolved`. Groovy pointed out that figure **includes the 5,863 self-picks**,
so the honest "verified resolution" figure is **≈132,600**. That correction stands and this page carries
it: *"resolved" is what the gate measured; it is not a count of verified bindings.* Every lane's total in
§6 should be read with that same caveat — kotlin 41.05% and scala's arm figure each include their own
self-picks.

⇒ **New rule for any future summary of this campaign: never quote a `resolved` total without saying how
much of it is ancestor-verified.** That is the single most important lesson of the round, and it came
from a lane volunteering a correction against its own credit.

### 15.3 D1b closed from both ends

Your printer fix (`643a9c71b`), groovy's merge refusal, and the writer reconciliation now agree: the
instrument regenerates, carries 27 wall classes / **26 rulings with a count, a population and a
falsifier**, records the digest, and records **the corpus root the gate itself printed** rather than a
default the merge assumed — *a rate is only comparable to another on the same root.* The pre-fix digest
is preserved at `validation/m14/measurements/groovy-instrument-prefix-2026-11-29.json` so the isolation
is auditable.

### 15.4 Dropped with a real handoff, not a gap

The import-mention channel (`references`/`isGroovyImport` **38,575**; `references` unresolved 91,012) is
NOT attempted. It is in the page's "did NOT attempt" section with its count, its proposed mechanism, and
the guard stated verbatim: count how many targets the corpus DOES declare first (for dotted module paths
the namespace claim may be the wrong instrument, and that measurement is itself the deliverable), narrow
to names the corpus cannot declare, hold `extFAIL` at 0, and add a mutant proving the list cannot
swallow a declared name — the `decorates-claim-list-blind` shape.

**Why it was dropped rather than started:** the lane lost two arms to the box, and a half-finished claim
is worse than a named, priced, un-started one. A priced handoff is a deliverable; a truncated claim is a
lie with a number attached.

---

## 16. SCALA CLOSED — the highest ancestor-verified share of the four, and the doc reversal that matters most

Sign-off **PASS** (11/11 · 0 dead cites · 0 dup · digest ok `4b7ed91cf998e1bd`), fixtures **85/85**,
mutants **48/48**. Verified independently: the 729-file arm reads `overrides 1,415 / 1,415 / 0 / 0`.

### 16.1 The split is 78.4% ancestor-verified — the best of the four lanes

```
1,415 resolved → 1,110 ancestor-verified (78.4%) / 305 self-bound (21.6%)
```

And the mechanism is principled rather than lucky: **all 888 `exact-in-file` rows are ancestor-verified
by construction** (the tier matches on the SIGNATURE, so the ancestor really declares that member), and
the self-bound residue is entirely the 527 guess-tier rows (222 verified, 305 self-bound) — external JDK
ancestors (`ThreadLocal`, `Thread`, `ClassValue`) and inherited `equals`/`hashCode` from `Any` that a
per-file walk cannot see. The owner labels 305 a **CEILING**, not a floor, which is the right direction.

Compare the four and the number stops being a curiosity and becomes a diagnosis:

| lane | ancestor-verified | self-bound | why |
| --- | --- | --- | --- |
| **scala** | **78.4%** | 21.6% | keeps a signature-exact tier, so the ancestor is provable in-file |
| kotlin | 15.3% | 84.7% | mixed target shapes |
| **groovy** | **0.0%** | 100% | 100% **by mechanism** — §15.1: a resolved bare-leaf row *requires* exactly one declaration of the leaf, and that one is the source |

⇒ **The lesson is not "self-binding is bad" — it is that the RATIO IS A PROPERTY OF THE TIER STRUCTURE.**
A lane that resolves overrides by signature can prove the ancestor; a lane that resolves by bare name
cannot, and no amount of resolution-rate improvement will change that. Scala's 78.4% is the argument for
why its `exact-in-file` tier should be preserved, and groovy's 0.0% is the argument for why its rate must
never be quoted as correctness.

### 16.2 The doc reversal that mattered most — the analyzer was blamed for the instrument's defect

`scala.md` said `overrides` "resolves at 0.0% against symbol NAMES, and that is a shape not a defect",
reasoning that the column measured "does the target equal a published bare name", which is "the wrong
question for `overrides`". **That is a true sentence about the MEASUREMENT and a false conclusion about
the ANALYZER.** The target spelling WAS the defect: a declaration is keyed by its own name and its
container-chain `qualifiedName` (`Outer.Inner.member`), never `DeclaringType.member`, so **no gate and no
production store could ever have answered the old spelling.**

This is the third time this round a lane found the page blaming the instrument for an analyzer defect
(swift's `swift.md:197` did the same for its overrides, and kotlin's page blamed an absent corpus). The
owner rewrote the section as a visible **supersession** with the old reading kept — a correction a reader
can see beats a silent rewrite, because the reader can then check the reasoning, not just the conclusion.

Also fixed: the `exports **GAP** | 0 on relationships` row. The analyzer publishes `exports` at **six**
emission sites and the instrument counts **57,557 / 57,136 (99.3%)**. The old text conflated the absent
`exports[]`/`ExportInfo` **channel** with the absent **label** — only one of them was ever true, and the
relationship channel is the one `graph-engine.ts:45` and `import-resolution.ts:404` actually read.

### 16.3 Scala's two self-corrections, both accepted

1. **Class B reversed on measurement** (§13): the `scala` platform root is refused because scala3
   declares inside that namespace in 1,001 files, and 331 files outside `library/` name
   `scala.collection.<lower>.Type` where guard 4 cannot reach. My initial YES was withdrawn.
2. **The three dead citations were REDIRECTED, not deleted**, because the sentences were still true:
   `scala-corpus-sample.txt` → `validation/m12/results/scala-corpus-errors.json`;
   `scala-arm-whole-2026-10-23.txt` → the instrument's own `types.mixes_in` row (authoritative);
   `SCALA-CENSUS.md` → the `self_type` census in `validation/m14/measurements/scala-construct-census.json`.
   Repointing a true sentence at a real artifact is better than deleting a true sentence.

### 16.4 One residual left deliberately, and it is named

`SCALA-IMPLEMENTS-R3.md` is still cited in the lane's NOTES and was not repointed (the sign-off gate
does not scan that file). Recorded rather than quietly ignored — **a dead citation is dead wherever it is
written**, and a future reader of the notes will hit it.

---

## 17. THE SECOND WAVE — claims that hold, a feature that was correctly reverted, and two floors worth knowing

Everything below is verified by the Lead: the gate output re-run, or the source read directly.

### 17.1 groovy: the reserved-root claim holds exactly, and the shape of its safety is the reusable part

```
references  edges 3,310 (INVARIANT)  resolved 71 → 71  unresolved 3,231 → 3,160
            extOK 0 → 71            extFAIL 0 → 0
TOTAL       edges 18,936 → 18,936    resolved 3,952 → 3,952
```
The census predicted **71 rows**; the claim certified **71 rows**. Every other type byte-identical.

**The safety argument is the sentence to reuse in any future external-claim review:** *a claim that can
only replace an UNRESOLVED row with a verified external one has no direction in which it can displace a
resolution.* Measured difference from the owner channel, which turned **1,583 of swift's resolved rows
into unresolved** (`§11`). Resolved-unchanged-and-edges-invariant is what a safe claim looks like;
resolved-up may be a win or may be a displacement, and the two are indistinguishable without an A/B.

The claim is **root-by-root, not blanket**: `java`/`javax`/`jakarta` only. The census measured that
**77.5% of the dotted half names roots this corpus declares** (`org` 706 · `grails` 256 · `spock` 154 ·
`groovy` 89 · `graphql` 85 · `geb` 47), so a blanket claim would have certified **1,161 rows of the
project's own code** as external. The exclusion list is evidence, not taste.

### 17.2 swift: a feature built, measured NET-NEGATIVE, and reverted — the discipline worth naming

Receiver typing moved **812 rows ambiguous → unresolved** and **lost 164 resolved rows**, on a clean
same-analyzer / same-98-file A/B: `delta -164 resolved · -648 ambiguous · +812 unresolved`. The lane
reverted it and kept the reasoning in a source comment so the next engineer does not rebuild the same
losing feature.

Almost nobody ships the revert. This is the second time swift measured its own work to a negative
result and landed it honestly (`§11` was the first), and both times the negative was worth more than a
manufactured gain would have been.

### 17.3 kotlin: `calls` has NO analyzer-defect class — and the reason is the domain's shape

41,131 residual `calls` rows, Exposed, 849 whole files, joined against a declared-name census:

```
B1. declared, AMBIGUOUS             32,748  79.6%
A2. undeclared: Kotlin/JVM stdlib    4,456  10.8%
A6. undeclared: external member      3,168   7.7%
A4. undeclared: test framework         759   1.8%
B2. declared, single decl, BIND FAILED   0   ← the class the round was aimed at DOES NOT EXIST
```

Classes sum exactly; no unclassified bucket. **The zero is the finding**: the analyzer-defect class does
not exist on this corpus, so the receiver channel has nothing to fix here.

And the best sentence in the census came from verifying the top targets by per-target dump rather than
inferring from the aggregate: `assertEquals`/`selectAll` looked like ordinary name collisions until the
lane checked and found they are **Exposed's own test helpers and query DSL** — so the ambiguity is the
*domain shape* (every fluent call an extension on a common receiver), not a name-collision artifact. A
receiver-type index cannot separate them, because on such a DSL the receiver usually carries no written
type at all. I verified `assertEquals` myself: 4 declaration sites, all extension functions in
Exposed's own `Assert.kt`.

⇒ `calls` is a **measured floor** for kotlin, not an open defect. That is a complete answer.

### 17.4 scala: `*` was 230 fabricated rows, fixed without moving a single resolution

`*` is the **kind-projector placeholder** (`Kleisli[F, B, *]`) — the third spelling of the same wildcard
as `?` and `_`. It parsed as a bare `type_identifier "*"`, so the existing wildcard guard never saw it.
230 rows, and the project declares `*` **nowhere**.

```
references 18,002 → 17,772 edges   resolved UNCHANGED at 7,365
```
Edges down 230, resolution unmoved — the signature of a defect fix rather than a metric move. Scala said
so explicitly instead of claiming a win.

**The stale-comment lesson is general:** the old comment justified omitting `*` because *"193 `*` targets
resolve, `def *` is declared in Char.scala"*. That was **true of the method and applied to the wrong
position** — a method `*` arrives via `method_value` and never reaches that branch. A justification can
be correct when written and silently stop applying to the branch it guards; that is a defect class worth
looking for in any long-lived comment that explains an absence.

---

## 18. THE THIRD WAVE — two more claims at population scale, and both floors proven

### 18.1 groovy: the references claim at POPULATION scale — 2,506 rows, both invariants held

```
references  edges 102,124 (INVARIANT)   resolved 7,714 (INVARIANT)
            unresolved 91,012 → 88,506   extOK 0 → 2,506   extFAIL 0
TOTAL       edges 528,318 (invariant)   residual 298,275 → 295,769
```
Fresh 17-chunk whole-population arm, because the analyzer changed and the digest went STALE — which is
the sign-off gate doing exactly its job.

**The slice projection was LOW** (predicted ~1,900 by density, measured 2,506). The lane recorded the
reason rather than smoothing it: its census slice's alphabetical head is test-heavy and loads `java.*`
less than the corpus's full tail. *A projection from a slice is a hypothesis; the population is the
measurement, and where they disagree the disagreement is a finding about the slice.*

### 18.2 scala: the bare platform names — 3,023 certified, and why this is safe where the dotted root was refused

```
references  edges 17,772 (INVARIANT)   resolved 7,365 (INVARIANT)
            extOK 0 → 3,023   extFAIL 0   unresolved 7,979 → 4,956
```
Closed list, spelling by spelling: `Unit · Int · Long · Throwable · Boolean · String · Any · Nothing ·
Byte · AnyRef · Double · Short · Float · Char`. **0 of the 2,865 census rows were declared in the
project** — which is the whole difference from §13's refused `scala` DOTTED root: scala3 declares inside
`scala.*` in 1,001 files, so a dotted claim would hide real resolutions, while **no project can declare
`Int`**. Same mechanism, opposite answer, and the difference is a measurement.

### 18.3 Both lanes' floors: `calls` has NO analyzer-defect class in either language

Scala's census, built kotlin's way (gate dump JOINED against a declared-name census over the same repo),
cats-effect 462/462 files, 9,974 rows, classes summing exactly with no unclassified bucket:

```
B1  declared, AMBIGUOUS            7,176  71.95%
A6  undeclared: external member    1,257  12.60%
A4  undeclared: test framework       556   5.57%
A2  undeclared: scala/JVM stdlib     555   5.56%
A1  undeclared: sbt build DSL        331   3.32%
A7  undeclared: .sbt script other     94   0.94%
A5  undeclared: third-party            5   0.05%
B2  declared, single decl, BIND FAILED 0    ← ZERO, as on kotlin's Exposed
```

**Two independent languages, two independent corpora, the same zero.** The class this campaign was
aimed at — "the name is declared exactly once and the edge still fails to bind" — does not exist in
either. So no spelling fix, no resolver fix, and no analyzer change can move `calls` in these lanes.

And the top-ten verification is what makes the floor credible rather than a shrug. Scala's B1 is
**one method implemented once per typeclass instance**, which is what a tagless-final library IS:
`flatMap 673 = 22 declarations over 22 owners` (IO, IOAsync, SyncIO, OptionTAsync, EitherTAsync,
KleisliAsync, …), `pure 321 = 26/25`, `raiseError 180 = 23/23`, `sleep 274 = 24`. Kotlin's is the same
diagnosis on a fluent DSL (`assertEquals`/`selectAll` = its own test helpers and query DSL).

⇒ **The separating information is the receiver's INFERRED type, and a per-file model cannot supply it
at these call sites.** That is a named, priced, correctly-attributed limit — not an open defect.

### 18.4 A near-miss that is worth more than a win

Groovy almost reported three `instantiates` names as "declared nowhere". A grep found hits — but they
were **file names** (`SchemaTraverserTest.groovy`), not declarations. The exact-declaration check
returned zero, so the census stood and nothing was mis-certified.

**"grep on a name is not evidence of a declaration."** That is the exact failure shape that would have
put project code into an external vocabulary and certified the project's own classes as external — the
hiding risk that `extFAIL` and the `*-claim-list-blind` mutants exist to catch. The lane audited its own
near-miss and published it; that is worth more than the 2,506 rows.

---

## 19. ARBITER STATUS — all four lanes PASS the four conditions this gate owns

```
  lane     sections   dead cites  dup headings  digest
  scala    11/11      0           0             ok
  kotlin   11/11      0           0             ok
  swift    11/11      0           0             ok
  groovy   11/11      0           0             ok
```

Re-run by the Lead after the last digest fix. What this means, and what it does NOT:

- **CONDITION 5 (template's 11 sections): PASS ×4.** The gate reads `docs/analyzers/TEMPLATE.md` itself
  rather than a copy, so the day the template grows a twelfth section this gate fails without anyone
  editing it — the docs gate asserts eight, which is why 44 of 50 fleet pages are short and
  `docs/analyzers/README.md:112` still prints `fully complete 50/50`.
- **CONDITION 6 (no dead citations): PASS ×4**, from 20 dead citations at the start (scala 3, kotlin 6,
  swift 10, groovy 1) to 0. Every one was a path that had **never been committed** — the artifacts did
  not exist and no reader could have produced them.
- **CONDITION 7 (no duplicate headings): PASS ×4**, from 2 (swift's `## Corpus validation` and
  `## Complexity envelope`) to 0. A duplicated contract is one a reader can satisfy twice and violate
  once.
- **CONDITION 8 (digest matches the analyzer): PASS ×4.** Swift went stale twice mid-round, groovy was
  ABSENT, scala and kotlin were stale — each time because the lane changed the analyzer after recording
  the digest, which is exactly the drift this condition exists to catch.

**AND NONE OF THIS MEANS THE LANGUAGES ARE SOLVED.** The gate states it in its own output: *"A lane can
pass here with a wrong analyzer and fail here with a right one."* Clause 1 still FAILS all four lanes,
and that is the honest end state of this round — the residuals are now **named, counted and
correctly-attributed** rather than aggregate numbers, which is the difference between a floor and a
mystery.

---

## 20. GROOVY CLOSED — and the receiver channel is a NEGATIVE the round paid for and got right

Sign-off **PASS** (11/11 · 0 dead cites · 0 dup · digest ok), fixtures **84/84**, mutants **78/78**, writer
self-test **5/5**. Lane clean, nothing uncommitted.

### 20.1 The receiver channel does not exist on this corpus, and the proof case settled it in one file

```
RestfulResourceMappingSpec.groovy — 804 calls edges
  claimable (receiver type written in-file) :   1
  not claimable                            : 803
  top targets: matchAll(486) link(99) find(42) getUrlMappingsHolder(25) size(25)
```
The 486 `matchAll` rows are unreachable and three lines of source say why:
```groovy
def urlMappingsHolder = getUrlMappingsHolder { ... }   // bound to a CALL, not `new Foo()`
urlMappingsHolder.matchAll('/api/work', 'GET')         // the receiver has no WRITTEN type
```
I verified this directly. And the owner strengthened it: `getUrlMappingsHolder` is declared in **several
competing modules** with the same signature (`BaseDomainClassRendererSpec:155`,
`HalJsonRendererSpec:932`, `VndErrorRenderingSpec:143`, `AnsiConsoleUrlMappingsRendererSpec:126`), so even
a return-type instrument faces an **ambiguity-resolution problem on top of the reachability one**.

Slice confirms it: of 3,228 bare `calls`, **2,028 (62.9%) are not even single-segment receivers** (chains,
literals, free calls), **898 (27.8%)** have a receiver with no written type, **300 (9.3%)** are reachable.

⇒ **THE 65.9% "corpus-declared" FIGURE WAS NEVER A RECEIVER-TYPING DEFICIT.** It is a dynamic-DSL surface
where Groovy deliberately writes no receiver type: `def x = factory { ... }`, builder DSLs, `Mock(...)`,
Spock/Gradle closures. **The real wall is that most receivers are not single-segment at all.** That
sentence exists to stop a future round building the same cheap instrument.

### 20.2 The 300 reachable rows were REFUSED, deliberately

9.3% reachable, where a wrong attribution produces a **false binding** rather than an honest unresolved
row. That is the same trade refused everywhere else this round (§13's `scala` root, every claim's
`extFAIL 0` requirement, the `*-claim-list-blind` mutants). **Three claims at `extFAIL 0` beat one that
lies about receivers.**

The index is in the tree and INERT, so a later round starts from a working base rather than from zero.
`calls` is a **named permanent residual** with its remedy precisely identified — *cross-module
method-return inference* — and named **out of scope with its own budget**.

### 20.3 A new practice, proven rather than asserted: "inert" means no NUMBER changed

The index changed the analyzer hash, so the digest went STALE — correct behaviour. The lane did not
refresh it on the strength of a comment; it **re-measured the slice and compared every row**:

```
calls 7462/1083/5593 · references 3310/71/3160/71 · uses 1031/175/739
instantiates 808/151/604 · decorates 608/1/120/486 · TOTAL 18936/3952/10647/3367
ALL UNCHANGED — byte-identical
```
That is the difference between a verified revert and a plausible one, and it is the second lane (with
swift's receiver-typing A/B) to prove a negative the hard way rather than asserting it.

### 20.4 Groovy's final account

| | change | proof |
| --- | --- | --- |
| `decorates` | residual 17,145 → **3,184** (−13,961) | extOK 0 → 13,904, extFAIL 0, 3 mutants |
| `overrides` | 100% published **as a self-pick, not health** | 123/123 self-bound, 0 ancestor, by mechanism |
| `references` | unresolved 91,012 → **88,506** (−2,506) | edges AND resolved both invariant, extFAIL 0, 2 mutants |
| D1 channels | both closed | writer self-test 5/5, merge refusal exit 7 |

Plus the census that **refused a fake win** ("would have looked like a 1,903-row win and cost 3,682 hidden
rows"), the **grep-is-not-a-declaration** near-miss, and the priced `calls` handoff. Four claims, every
one carrying a fixture pinning both directions and a mutant proving the list cannot swallow a declared
name.

**A lane that stops when its own measurement says stop is the most useful thing in a campaign like this.**

---

## 21. A DECLARED TYPE PARAMETER THAT EXISTS NOWHERE — and the per-grammar trap that made the first fix wrong

Found by the Lead after four lane kills on the same change, and finished here so it stopped being
re-attempted. **swift fixture `swift/type-parameters` now 25/25; mutants 75/75; A/B measured on
swift-nio (554 files).**

### 21.1 The defect is the same one java measured and scala fixed

`hasGenerics` read `type_parameters`, but **no `SymbolKind.Type` symbol was ever published for `T` /
`Element` / `K` / `V`**. Every `references`/`uses` edge naming one pointed at a declaration the store did
not hold. Java measured **1,588** such rows (`real-java-analyzer.ts:6885`); scala moved **3,963 of a
predicted 4,019 (98.6%)** with the identical fix (`fb78f4ca0`).

### 21.2 ★ The trap: `childForFieldName("name")` answers the BOUND on this grammar

The first attempt preferred `tp.childForFieldName("name")` with a direct-child walk as its fallback —
which is what java's reader does. The pinned wasm answers:

```
struct Bounded<T: Equatable>
  childForFieldName("name") -> "Equatable" [user_type]   <- THE BOUND
  direct child[0]  type_identifier "T"                    <- THE VARIABLE
  direct child[1]  user_type "Equatable"                  <- THE BOUND
```

The field is **truthy and wrong**, so `if (!nameNode)` never reached the fallback and `Equatable` was
published as a type parameter. Java can prefer that field safely because **java's `type_parameter` carries
no name field on the bound**; Swift's does. **That single per-grammar difference is why a copied reader is
wrong even when it was right for the language it was copied from** — and why "copy the precedent" is not
the same instruction as "port the precedent".

### 21.3 Second shape: a generic FREE FUNCTION is a declaration too

`func identity<U>(_ x: U) -> U` declares `U` exactly as `struct Box<T>` declares `T`, and it has no type
container to hang the symbol on — the one shape a class-only reader misses. Java has the identical pair of
call sites (`:1667` functions, `:6885` types) for precisely this reason. The fixture caught it as
"expected symbol not found: U" *after* the type paths were green, which is the fixture doing its job a
second time in one run.

### 21.4 A/B: additive, measured, and honestly small

```
uses        edges 17,043 → 17,108 (+65, ALL resolved)   resolved 9,456 → 9,521
calls       edges 26,050 → 26,050 (invariant)           resolved 8,558 → 8,562
references  edges  1,751 →  1,751 (invariant)           resolved     3 →     3
```
Measured by disabling the three call sites, running the gate, restoring the file, verifying the restore
byte-identical, and re-running. **Small numbers, stated as measured rather than projected**: swift-nio
declares few generics relative to its size, and the win is *correctness of the store* — a declared type
parameter that now EXISTS — not a percentage.

### 21.5 The fixture earned its pins

`swift/type-parameters` pins nine shapes and caught **two real bugs in one run** — the bound leak and the
missed free function — before either could be committed. Covered: `<T>`, `<T: Equatable>`, multi-param
`<T: Equatable, U: Hashable>`, the bound must NOT be a parameter, `where` clauses (`type_constraints` is a
**sibling** of `type_parameters`, never inside it), generic free functions, `init<T>`, `subscript<T>`, and
nested generics. Names stay **bare** because the edges already spell the leaf; the range is the variable's
own line so the symbol and its `contains` edge cannot disagree (M59 #825 applied to position).

**A fixture written before the code caught two bugs the code's author believed were handled. That is what
a pin is for — and it is why "the suite is green" is only evidence when the suite was written by someone
trying to break the change.**

---

## 22. KOTLIN — the same defect, a DIFFERENT grammar, and the guard that was deliberately not ported

Landed by the Lead after five kills on the probe. fixtures **72/72**, mutants **54/54** (51 prior + 3 new,
none rekeyed), A/B on Exposed (849 files).

### 22.1 The defect, identical in shape to java's, scala's and swift's

`extractTypeParameters` returned a `string[]` used only as metadata, so `class Box<T>` declared **no
symbol named `T`** — every `references`/`calls`/`uses` edge naming `T`/`E`/`K`/`V` pointed at a declaration
the store could not hold. Java measured **1,588** such rows; scala moved **3,963 of 4,019**; swift landed
the same fix in §21. Four of the four lanes in this round had it.

### 22.2 ★ The grammar was probed, and the answer CONTRADICTED the precedent

Swift's first attempt preferred `type_parameter.childForFieldName("name")`, and the pinned wasm answered
**the bound** — truthy and wrong — so its fallback walk never ran and `Equatable` became a parameter.
Kotlin's field is **null**, and its shape differs in the same direction:

```
class Plain<T>          type_parameter > type_identifier "T"                    field(name) = null
class Bounded<T : Any>  type_parameter > type_identifier "T" + user_type "Any"   (bound is a CHILD)
class Box<out T>        type_parameter > variance_modifier "out" + type_identifier "T"
fun star(x: List<*>)    type_projection "*"   — never a `type_parameter` at all
fun <T> f() where T : Comparable<T>   `type_constraint` is a SIBLING of the declaration node
```

⇒ **Swift's guard was deliberately NOT ported: there is no condition here to guard.** Adding a guard
against a trap a grammar does not have is how a reader acquires rules nobody can justify later. The
variable is the first DIRECT `type_identifier`; the bound is a `user_type` child never consulted; variance
is a separate modifier child, so `out T` cannot come out as `outT`; and wildcards are excluded
**structurally** rather than by a `"?"` string test, which is what stops scala's 230-row
fabricated-placeholder class from reappearing under any spelling.

### 22.3 A/B — additive signature holds

```
references  edges 24,749 → 24,749 (INVARIANT)   resolved 7,678 → 9,507
uses        edges  8,322 →  8,322 (INVARIANT)   resolved 5,494 → 5,596
contains    edges 15,114 → 16,641 (+1,527 — the new Box → T rows)
calls       unchanged
TOTAL       ambiguous+unresolved 65,084 → 63,157 (−1,927)
```
`references` and `uses` edges **invariant with resolved up** — nothing displaced. Measured by disabling all
five call sites, running the gate, restoring, verifying the restore byte-identical, re-running.

### 22.4 Two honest notes, and one of them is a fleet finding

1. **NO GENERIC OBJECT SHAPE EXISTS.** Kotlin forbids a type parameter on an `object`, and the pinned wasm
   parses `object O<T>` as a `call_expression` with an ERROR node — the grammar agreeing with the spec. The
   object path is wired for symmetry; the fixture documents why it cannot be exercised. This was found by
   writing the fixture, not by reading the spec.
2. **A lane whose grammar has an optional keyword before type parameters can lose the whole generic-method
   path SILENTLY.** Groovy found this on its own grammar: `def <T> T id(T x)` mis-parses as a
   `field_declaration` with **ZERO ERROR nodes**, so the declaration becomes a field and nothing looks
   wrong — an ERROR-count check cannot catch it, only a structural assert on the node type. **That is a
   fleet-level hazard, not a groovy defect**, and it belongs beside §9.1's fallback-contamination entry as
   a class of failure no gate currently sees.

### 22.5 The fixtures that pin the forbids

Eleven expected symbols, six forbids — and the forbids are the valuable half: `Any` and `Comparable` (the
bound, including the **recursive** `T : Comparable<T>` case where the parameter's own name sits inside its
own bound), `outT`/`inT` (variance leaking into the name), `*` (the star-projection sink), and `Box.T` (a
qualified spelling, which would leave every edge unresolved again). Three mutants restore the three failure
shapes: symbol dropped (invisible in any resolution count, because the store simply lacks the declaration),
bound-as-variable, and wildcard-fabricated.

### 22.6 A staging race, recorded because it will happen again

This commit's content was swept into another lane's commit (`bd8c72c6a`, an elixir change) by a concurrent
`git add` on a shared index. **Nothing was lost** — the files are in HEAD, verified by grep, and the fixtures
and sign-off pass from HEAD — but the attribution is wrong and no future reader should trust commit
boundaries in this repository as authorship boundaries. The mechanism is worth naming: explicit-path
`git add` narrows what a lane stages, but it cannot stop a DIFFERENT process from committing the index
underneath it. **On a shared checkout with eight concurrent lanes, commit-to-lane attribution is advisory,
and file contents are the only authority.**

---

## 23. THE ROUND'S FINAL STATE — measured, and honest about what is NOT done

Everything below was re-verified from HEAD by the Lead after the last commit, not accumulated from lane
reports.

### 23.1 The four gates, all four lanes

```
fixtures   scala 87/87   kotlin 72/72   swift 25/25   groovy 85/85      all green
signoff    scala 11/11   kotlin 11/11   swift 11/11   groovy 11/11       PASS x4
           0 dead citations · 0 duplicate headings · 0 stale/absent digests
```

### 23.2 What the round actually changed — every number measured, none projected

| lane | lever | measured result | falsifier |
| --- | --- | --- | --- |
| **groovy** | `decorates` citation | residual **17,145 → 3,184** (−13,961) | extFAIL 0 |
| groovy | `references` reserved roots | unresolved **91,012 → 88,506** (−2,506) | edges + resolved both **invariant**, extFAIL 0 |
| groovy | type-parameter symbols | `references` resolved **+11**, edges invariant; `contains` +13 | — |
| **scala** | `overrides` target spelling | **0 → 1,415/1,415**; TOTAL unresolved 37,324 → 35,918 | 1,110 ancestor / 305 self-bound disclosed |
| scala | `*` kind-projector placeholder | **230 fabricated rows removed**, resolved **unchanged** | edges −230, resolution unmoved |
| scala | bare platform names | extOK **0 → 3,023** | edges + resolved **invariant**, extFAIL 0 |
| scala | type-parameter symbols | moved **3,963 of 4,019** (98.6%) | — |
| **swift** | `overrides` target spelling | **0 → 820/820** on its arm | — |
| swift | receiver typing | **BUILT, MEASURED NET-NEGATIVE, REVERTED** (−164 resolved, +812 unresolved) | honest negative |
| swift | type-parameter symbols | `uses` +65 edges all resolved, `calls` +4 | edges invariant |
| **kotlin** | `overrides` target spelling | **7 → 2,405/2,405** | **368 ancestor / 2,037 self-bound** |
| kotlin | `Global` fabricated rows | **1,607 dropped** | — |
| kotlin | type-parameter symbols | `references` resolved **7,678 → 9,507**, edges invariant | — |
| **all four** | type parameters | a declared parameter that **existed nowhere** now exists | additive, nothing displaced |

### 23.3 The load-bearing findings of the round

1. **§10.2 — a 100% `overrides` rate is not health.** kotlin: of 2,405 rows the gate reads RESOLVED, **368 (15.3%) bind the declaring ancestor, 2,037 (84.7%) self-bind**. groovy is **100% self-bound by mechanism** (a resolved bare-leaf row *requires* exactly one declaration of the leaf, and that one is the source). scala is **78.4% ancestor-verified** because its `exact-in-file` tier matches on the SIGNATURE.
   ⇒ **Never quote a `resolved` total without saying how much of it is ancestor-verified.** groovy volunteered this correction against its own credit.
2. **§7 — the box is the binding constraint.** Four whole-population arms took MemAvailable to 370 MB and killed four lane sessions. Discipline that worked: contiguous ≤500-file chunks, ≤2 lanes measuring at once, tee everything, commit after each unit.
3. **Two claims that hold, one that would have lied.** Safe claims report **edges invariant, resolved invariant, extOK up, extFAIL 0** — *a claim that can only replace an unresolved row with a verified external one has no direction in which it can displace a resolution.* The owner channel is the opposite: **authoritative in both directions**, and swift measured it turning **1,583 resolved rows into unresolved**. A claim is safe because of its structure, not its motivation.
4. **`calls` has NO analyzer-defect class in any lane.** kotlin (Exposed) and scala (cats-effect) independently found **"declared, single declaration, bind failed" = ZERO**, with 79.6% / 71.95% true ambiguity. The ambiguity is **the domain's shape** — a fluent DSL / tagless-final library where every call is an extension on a common receiver. **The separating information is the receiver's inferred type, and a per-file model cannot supply it at those call sites.** `calls` is a **named, priced, permanent residual** in both lanes.
5. **The receiver channel is a negative the round paid for and got right.** groovy's proof case: **1 of 804** calls edges claimable; the 486 `matchAll` rows are bound to a cross-module call with no written type. **The 65.9% "corpus-declared" figure was never a receiver-typing deficit** — 62.9% of the residual is not even single-segment receivers. The 300 reachable rows were **refused**, because a wrong attribution produces a false binding rather than an honest gap.
6. **A justification can be correct when written and silently wrong about its branch.** scala's comment justified omitting `*` because *"193 `*` targets resolve, `def *` is declared in Char.scala"* — true of the METHOD, applied to the wrong POSITION. 230 fabricated rows resulted.
7. **`grep` on a name is not evidence of a declaration.** groovy nearly certified three project classes as external because the hits were **file names** (`SchemaTraverserTest.groovy`), not declarations.
8. **"Inert" means no NUMBER changed.** groovy proved its receiver index inert by comparing every row of a re-measured slice, not by asserting it in a comment. swift proved receiver typing harmful by a same-analyzer A/B and reverted it.

### 23.4 ★ CLAUSE 1 STILL FAILS ALL FOUR LANES — and that is the honest end state

| lane | edges | residual | resolved share |
| --- | --- | --- | --- |
| scala | 1,039,857 | 511,052 | **50.9%** |
| kotlin | 257,582 | 148,357 | **42.4%** |
| swift | 139,595 | 82,481 | **40.9%** |
| groovy | 528,318 | 295,769 | **44.0%** |

**No lane is resolved, and no gate in this round can make it so.** What changed is that every residual is
now **named, counted, and correctly attributed** — a measured floor rather than an aggregate mystery.
That is the difference between "we do not know" and "we know exactly why, and here is the instrument that
would be needed".

### 23.5 What was NOT attempted, named rather than implied

- **Scoping the cross-module return-type instrument** (groovy's remedy for `calls`): real work, needs its own budget. The cheap index is in the tree and inert, so a later round starts from a working base.
- **Widening the shared `OWNER_CLASS_LIKE`** (falsifier: `script/m14/tmp/swift-owner-probe.ts`): a fleet decision that re-prices php/dart/python. swift and kotlin both measured their exposure and **reported rather than edited**, which is the correct boundary.
- **Ancestor verification for scala** (needs an index production does not build), **companion narrowing** (refused: production's `_res_name.cnt = 1` leaves those rows NULL, so a gate-only fix would report resolved rows the product still leaves NULL — the fake-green shape), and **`swift-declaration-spec.ts` wiring / `differential.ts` oracle / the `<corpus-root>` placeholder across 811 scripts / the fleet 8-of-11 docs-gate scope** — all outside this round and recorded in each lane's page.

### 23.6 The round in one sentence

**Four lanes went from aggregate residual numbers to measured floors, and the round's most valuable
outputs were three things it refused: a receiver channel that would have lied about 803 of 804 rows, a
companion narrowing that would have made the gate green while the product stayed NULL, and an import
claim that would have looked like a 1,903-row win and hidden 3,682 rows of the project's own code.**

---

## 24. THE BOOM ROUND — the zeros were the work

The owner's framing: *"we will never work on these languages again until someone reports issues, so we
either do all the work now or never."* The brief (`BOOM-ROUND-BRIEF-2026-11-29.md`) reframed the pass from
"reduce the residual" to **"review the whole analyzer"** — and the instruction that found the most was:

> **A `0` in the instrument is one of three things, and you must prove which: a real absence, a MISSING
> EMITTER, or an UNSATISFIABLE GATE.**

Before this round, all four lanes carried `decorates: 0`. All four now emit it.

### 24.1 `decorates` was a missing emitter in ALL FOUR lanes

| lane | before | after | proof |
| --- | --- | --- | --- |
| scala | 0 | **416** | `07f88114e` (SDJ-20), cats-effect, 359 annotated declarations |
| swift | 0 | **1,913** | `6ab0ae935`, alamofire; census 567 attribute occurrences / 11 names |
| kotlin | 0 | **3,701** | `2f4ab396f` + `80d8143ae`, Exposed 849 files |
| groovy | 13,904 extOK | (already emitted) | the mechanism every other lane copied |

**The diagnosis was identical in three lanes and it is the round's reusable sentence** (scala's words):
*the PAYLOAD carried the data while no EDGE did.* `grep -c "RelationshipType.Decorates"` returned **0** in
the analyzer while `extractAnnotations` was called **13 times** in kotlin's. A `0` read off an instrument
that only counts edges cannot distinguish "the language has no such concept" from "nobody built the edge".

Kotlin's extra insight is worth keeping as a technique: **take the edge's source from the published
`symbols` list rather than spelling it from the tree**, so "the metadata and the edge agree" is a
guarantee rather than a coincidence.

### 24.2 ★ I WAS WRONG ABOUT KOTLIN'S `renders`, AND THE LANE PROVED IT WITH A RED FIXTURE

I diagnosed kotlin's `renders` as an **unsatisfiable gate**, reasoning that `composableNames` is built from
`symbols` already emitted so a forward reference could not match. **Kotlin wrote the fixture that would
prove it — two components declared AFTER the renderer — and it PASSED FIRST RUN.** The phase order refutes
me: `:651-653` runs **PHASE 1 `extractSymbolsWithScoping` (the whole symbol list)** before **PHASE 2
`analyzeRelationships`** emits edges. Measured 3/3: `ForwardScreen->LaterHeader`, `->LaterBadge`,
`BackwardUser->LaterHeader`.

**The real limit is narrower and different:** the composable set is **per-file**, so an *imported* or
*cross-file* component can never match (probed: 0 edges across a file boundary). And the whole corpus
carries **0 `androidx.compose` imports and 0 `@Composable` sites** — I verified both independently. So
`renders` is **class (1), real absence**, with an implemented and behaviourally-proven emitter.

**The lane did not build the cross-file channel, and that was the right call:** it could not be verified
against a single real row. *An unverifiable emitter is worse than a recorded absence.* The correction is
kept inside the fixture as `superseded_diagnosis {claim · measured · real_limit · why_not_fixed}` rather
than deleted — **the red proof that turned green is itself the evidence.**

### 24.3 And I was wrong a second time — on scala's `renders` count

I reported scala's `renders` as a real absence after grepping **`scalajs-dom`** (the artifact name) and
getting 1 hit. **Scala disagreed and was right.** Re-measured against the package name `scalajs.dom`:
**13 files**, and one of them is genuine rendering code (`scaladoc-js/.../SearchbarComponent.scala` imports
`utils.HTML._` and declares `def toHTML`). The honest scale is small — **3 `def toHTML` declarations across
22 `scaladoc-js` files, out of 19,182 corpus files** — so the verdict may still be "recorded absence", but
the *number* I gave was measured against the wrong string.

⇒ **Two failures of the same kind, in one round, by the Lead: a measurement that reads the wrong thing
produces a defect that isn't there, and an absence that isn't one.** Kotlin hit the identical trap on its
own census (`withRange 0.0%` — it was reading `s.range.startLine` when the analyzer uses `startLine` at top
level) and **corrected it before writing any finding up**.

**The rule, now with three witnesses: a count is evidence only for exactly the query that produced it.**
`grep "scalajs-dom"` is not `grep "scalajs.dom"`; `s.range` is not `s.startLine`; a `0` for `decorates` is
not a fact about the language. **State the query beside the count, always.**

### 24.4 groovy: all 15 vocabulary values now have a verdict

```
EMITTING (11): calls uses contains imports exports references extends implements overrides instantiates decorates
REAL ABSENCE (3): mixes_in · part_of · renders        NOT APPLICABLE (1): depends
```
And each absence is proven by **the language's own mechanism**, not by a zero count:
- **`mixes_in`** — Groovy composes a trait with `implements` (3,182 clauses, **already emitted as
  `implements`**), and `@Mixin` was **removed from the language in Groovy 2.3** (0 occurrences). Emitting
  `mixes_in` for the same clause would **double-count one construct under two values**.
- **`part_of`** — a **Dart** directive (`types.ts:162-190`); Groovy has no part-file mechanism. Its one
  apparent hit is ordinary code (`part = part.trim()`).
- **`renders`** — the value is JSX/TSX element creation; Groovy builds markup imperatively (83
  MarkupBuilder sites) with no component identity to point at. **A TagLib emitter was examined and
  refused**: the GSP layer invokes tags the analyzer never sees, so every target would be a symbol the
  store cannot hold — an unsatisfiable gate, not a missing emitter.
- **`depends`** — `DependsOn` was **removed from the enum on 2026-10-17**; it exists only as the engine's
  derived `DependsOnDerived`. **Fleet-wide: 0 emitters in any analyzer.**

### 24.5 groovy's type-position census — a claim REFUSED on its own arithmetic

```
instantiates  604 unres ·  184 (30.5%) declared · 406 (67.2%) absent
extends       191 unres ·   65 (34.0%) declared · 126 (66.0%) absent
implements    108 unres ·   69 (63.9%) declared ·  37 (34.3%) absent
uses          739 unres ·   12 ( 1.6%) declared · 727 (98.4%) absent
```
`instantiates`/`extends` look claimable — but **the instrument does not exist and was refused rather than
invented**: `languageNamespace` matches namespace **ROOTS**, and these targets are **bare** (`File`,
`Specification`), which a root list cannot match. The only thing that could reach them is a 171-name
**symbol-level library-class vocabulary** — a new vocabulary class proposed on the last day of a round whose
bar is a census proving the corpus declares none of the names. **The census proves the opposite for
`implements` (63.9% declared), and it is a 300-file slice for the rest. Priced and refused rather than
shipped on partial evidence.**

`uses` is stated plainly as the opposite: **98.4% of its residual names no class-like declaration** because
its targets are field/property names on receivers — the same dynamic-DSL floor `calls` sits on, not a
citation opportunity.

### 24.6 Engineering hygiene the round actually enforced

- **A dead grammar literal caught by the audit.** groovy had added `property_declaration` to its
  receiver-index field arm; the pinned inventory has **only `field_declaration` and
  `constant_declaration`** — the node does not exist in that grammar. Removed; audit then reads
  `groovy PASS refs=79 unknown=0 unknownFields=0`. **An audit run against the grammar inventory caught code
  that reviewed clean.**
- **Fallback rate measured, not assumed.** groovy: 800 files → **764 clean (95.50%)**, 36 with ERROR nodes
  (4.50%), 3 MISSING (0.38%), **0 analyzer throws**; errors are LOCALIZED (one ERROR node on one
  expression), so files are not falling back wholesale to the 0.4/0.5-confidence path. kotlin: **fallback
  rate 0.000%** on Exposed, so `filesFailed: 0` is truthful there — plus **17 files with 61 ERROR nodes that
  do NOT fall back**, i.e. partial parses worth one line in the doc.
- **A ruling re-ruled when its own falsifier had not fired.** KOTLIN-D1 ruled `decorates`
  EXCLUDED-ONTOLOGICAL because annotations are "passive metadata, published on the symbol, never as an
  edge" — which describes an *implementation*, not a language fact. Re-ruled to R3-implemented
  (`a6b6dd00e`) with the old text kept under `coverage.superseded`. **The lesson: a ruling that rests on
  "the analyzer does not emit this" is falsified the moment the payload exists and no edge does.**

### 24.7 A near-miss worth more than a win: the `def <T>` misparse (groovy)

`def <T> T f(T x)` **does not parse as a method** on the pinned wasm — with **ZERO ERROR NODES** it becomes
`field_declaration "def <T> T"` + `constructor_declaration "f(T x)"`. The analyzer published a FIELD whose
declared type is `def` and whose NAME is the type parameter, plus a `references <owner> -> T` edge.
**Measured: 43 fabricated field symbols and 169 references edges, from 95 declarations in 56 files.** The
guard is sound rather than heuristic: **`def` is a Groovy keyword and can never be a type name.** The
prior guard caught the same misparse only when the phantom field was NAMED `def` — this shape names it
after the parameter, which is exactly why it slipped through.

⇒ **FLEET-LEVEL HAZARD: a grammar with an optional keyword before type parameters can lose the whole
generic-method path SILENTLY, and an ERROR-count check cannot see it — only a structural assert on the node
type catches it.** Any lane whose grammar puts an optional token where a type would go must test this.

---

## 25. swift's grammar audit — the two "gaps" were a fleet convention and a corpus absence, not defects

The lane cross-checked the served wasm's own **178 named grammar types** against every `type === "..."`
test in its analyzer, found **20 declaration/expression nodes never tested**, and ruled each one instead of
assuming a gap. Both nodes the audit had flagged **by name** closed:

**`operator_declaration` — 0 corpus instances, and the mechanism is already complete.** I verified both
halves independently:
```
grep -rE "^(infix |prefix |postfix )?operator "  --include=*.swift   ->  0 files   (confirmed)
grep -rhE "static func (\+|==|!=|<|>)"           --include=*.swift   ->  262 sites
probe: Request.swift publishes  method "operator =="  owner=Request
```
Swift's operator **implementations** are ordinary `static func` declarations, and the analyzer already
publishes them as `method` symbols with the right owner. `precedencegroup` is likewise 0.

**★ The `operator ` PREFIX IS THE FLEET'S CONVENTION, NOT A POLLUTED NAME** — and this is the part worth
keeping. The grammar gives an operator function **no name node at all** (probe: the function's named
children are `parameter`/`parameter`/`user_type`/`function_body`), which is exactly why synthesising the
prefix is the only available spelling — and dart's analyzer returns the identical
`operator ${opTok.text}` (`real-dart-analyzer.ts:6467`). The lane's first read of `"operator +"` looked
like a defect; **the probe said it is the only spelling the grammar permits and that it matches the
fleet.** A reader who "fixes" that prefix would break four lanes.

The defect the code actually guards is different and already fixed: named `custom_operator` forms (`~=`,
`!==`) used to fall through to the parameter comma and mint **`operator ,`** — measured in the corpus on
`ApplySite.swift`. The remaining 18 nodes are expression wrappers.

### 25.1 What this establishes about the grammar audit's own limits

`audit-analyzer-grammar.ts` PASSes all four lanes (`scala refs=95`, `kotlin refs=76`, `swift refs=116`,
`groovy refs=79`, `unknown=0`, `unknownFields=0`). **It proves every node literal an analyzer READS exists
in the grammar — it cannot see a gap by OMISSION.** That is precisely how swift could read PASS while
`operator_declaration` and `precedence_group_declaration` were untested: the audit checks the literals that
are written, not the grammar types nobody mentions. **The cross-check the lane added — served inventory
against `type ===` tests, every untested node ruled — closes that hole, and it should be the template for
any future "is this analyzer complete" question.**

**Its PASS is necessary and not sufficient, and both facts now travel together in the doc.**

---

## 26. THE BOOM DECLARATIONS — two closed, two close, and what each one means

The owner's word for it: **BOOM = this analyzer and its docs are done.** Said once, as a commitment, not a
status. What follows is the Lead's independent verification of each, run from HEAD rather than read from a
report.

### 26.1 swift — BOOM (`29ff6174f`)

```
fixtures 27/27 · mutants 78/78 caught · sign-off 11/11 · 0 dead · 0 dup · digest ok
grammar PASS refs=116 · fallback 0.000% on alamofire · extFAIL/bindFAIL/causeFAIL 0/0/0
```

**Two residual types closed by verdict rather than by work, and both verdicts are correct:**

- **`implements` — REFUSED as priced.** 130 unresolved rows / 32 names, all stdlib/Foundation protocols.
  **The lane's own first two drafts of the vocabulary were WRONG and it says so:** `Encoder` *is* declared
  (`struct Encoder: MessageToByteEncoder`), and `Error` *is* declared (`public enum Error: Swift.Error`).
  And it found the rule that inverts the naive reading — **`Sequence` (6 hits) and `View` (5 hits) look
  declared and are not: every hit is an `extension`, so a grep hit of the form `extension X` is evidence X
  is EXTERNAL.** 130 rows do not justify an instrument whose failure mode is certifying a project's own
  conforming type as external. **The 13-name list was DELETED rather than shelved**, so no half-finished
  claim can be shipped later by mistake.
- **`extends` — closed as by-design.** The residual follows from `95a339e5a`'s deliberate disposition: a
  Swift base that is neither declared nor a known protocol is **presumed a class and left UNRESOLVED**
  rather than guessed, and that choice is what bought **452 fabricated labels to zero**.

**Both numbers stay side by side:** the instrument reads **35.5%** resolved, the lane's own arm reads
**53.7%** over the same 1,507 files. **The difference is the finding** — it is the round's clearest case of
an instrument superseded by its own lane's arm, and swift was the first lane to write that disclosure down
(`analyzerDigestNote`) instead of letting a stale file speak for it.

### 26.2 scala — BOOM (`7a6764262`)

```
fixtures 88/88 · mutants 50/50 caught · sign-off 11/11 · 0 dead · 0 dup · digest ok
grammar PASS refs=95 · fallback 0.000% on cats-effect
```
**Scala closes at 49.3% — the highest resolved share of the four lanes** — and its `imports` refusal is the
sharpest census of the round: **`cats` is a SHARED ROOT** (`cats.effect` is this project, `cats.syntax` is
cats-core), so a root-level claim would certify 124 correct rows and 198 wrong ones. **Same structural test
as groovy's `java`/`javax`/`jakarta` claim, opposite answer, and only a measurement separates them.**

**The lane's durable contribution is a tier, not a number:** scala is the **only** lane whose `overrides`
tier can PROVE the ancestor — **78.4% ancestor-verified** against kotlin's 15.3% and groovy's
0.0%-by-mechanism — and the reason is the `exact-in-file` **signature** tier. **A future optimization that
dropped that tier would silently turn 78.4% into 0.0% and no total in any instrument would show it.**

### 26.3 What the two closed lanes have in common

**Neither closed by reaching a target. Both closed by being able to say, for every remaining row, why it
is still there.** swift's last two types were a refusal with arithmetic and a disposition it had chosen
deliberately months earlier; scala's were a shared-root proof and three censuses. **The deliverable was
never the percentage — it was that the residual became a set of named, counted, priced classes instead of
an aggregate.** That is the difference between "we do not know" and "we know exactly why, and here is the
instrument that would be needed."

### 26.4 Still open

**kotlin** — the last lane. Everything else in this round is closed.

---

## 27. THE ROUND IS CLOSED — four BOOM declarations, every gate re-run from HEAD

The owner's word, and what it means: **BOOM = this analyzer and its docs are done.** All four have said it,
and every number below was re-run by the Lead from HEAD after the last commit — **not collected from lane
reports**, because four of these lanes died a combined twenty-plus times and a report is not a measurement.

### 27.1 The final gate table

| lane | fixtures | mutants | sign-off | digest vs disk | grammar audit | fallback | BOOM |
| --- | --- | --- | --- | --- | --- | --- | --- |
| **scala** | 88/88 | 50/50 | 11/11 · 0/0 | `82d08f92…` ✓ | PASS refs=95 | 0.000% | `7a6764262` |
| **kotlin** | 75/75 | 57/57 | 11/11 · 0/0 | `a9564e37…` ✓ | PASS refs=76 | 0.000% | `01274501d` |
| **swift** | 27/27 | 78/78 | 11/11 · 0/0 | `976e6e84…` ✓ | PASS refs=116 | 0.000% | `29ff6174f` |
| **groovy** | 86/86 | 82/82 | 11/11 · 0/0 | `8e0a15ed…` ✓ | PASS refs=79 | 0.000% | `d39f17349` |

**267 mutants, 267 caught, 0 survived — the gates can fail.** 0 dead citations, 0 duplicate headings, 0
stale digests, and all four `analyzerDigest` values match the analyzer bytes on disk.

### 27.2 The clause-1 numbers, stated with their caveats rather than alone

| lane | edges | resolved | share | what the share does NOT say |
| --- | --- | --- | --- | --- |
| scala | 1,039,857 | 513,138 | **49.3%** | highest of the four, and its `exact-in-file` SIGNATURE tier is why |
| groovy | 528,318 | 138,465 | **26.2%** (44.0% answered) | 5,863 resolved are SELF-PICKS ⇒ honest verified ≈ **132,602** |
| kotlin | 257,582 | 98,335 | **38.2%** (62.7% answered) | 2,037 of 2,405 `overrides` SELF-BIND |
| swift | 139,595 | 49,501 | **35.5%** | its own arm reads **53.7%** over the same 1,507 files |

**Every one of those four numbers is a floor, not a failure, and none is a health score.** The round's rule
holds to the end: **never quote a `resolved` total without saying how much is ancestor-verified.**

### 27.3 What the round actually produced

**Four fabrication classes removed** — rows that described code the source does not contain:

| lane | fabrication | rows |
| --- | --- | --- |
| scala | `*` kind-projector read as a type | **230** |
| kotlin | edges sourced at the literal `Global` | **1,607** |
| groovy | `def <T>` misparse read as a field | **43 symbols / 169 edges** |
| swift | C functions read as constructions | **94** |

**Four missing emitters found and built** — the same defect in all four lanes, each proved by the same test:
*does the grammar have the node, does the analyzer already read the payload, is the construct common?*

| lane | `decorates` before | after |
| --- | --- | --- |
| scala | 0 | **416** |
| swift | 0 | **1,913** |
| kotlin | 0 | **3,701** |
| groovy | 13,904 extOK | (already emitted; the mechanism the others copied) |

**Plus**, across the four: type-parameter symbols in **all four** (a declared parameter that existed nowhere),
scala's bare-platform claim **3,023** rows at both invariants, groovy's `references` **2,506** and
`decorates` **−13,961**, swift's XCTest **728** and attribute citation **1,573**, kotlin's delegation fix
(**12 sites, 0 heritage edges**), and **six instruments refused on arithmetic** where the evidence did not
support them.

### 27.4 The three things the round refused, which were worth more than the rows it recovered

1. **groovy's receiver channel** — the proof case was **1 claimable of 804**, and 62.9% of the residual was
   not even single-segment receivers. 300 reachable rows were refused: a wrong attribution is a false
   binding, not an honest gap.
2. **scala's companion narrowing** — production's `_res_name.cnt = 1` leaves class+companion rows NULL, so a
   gate-only fix would report resolved rows the product still leaves NULL. **Fake-green in one line.**
3. **An import claim that looked like 1,903 rows of win and would have hidden 3,682 rows of the project's own
   code** — and the same instrument was refused three separate times, in three lanes, on its own arithmetic.

### 27.5 The two errors the Lead made, recorded because they are the method working

**I was wrong twice about `renders`, and both times a lane's measurement corrected me:**
- **kotlin's gate** — I reported it unsatisfiable from reading the set's construction; the lane wrote the
  fixture that would prove it and **it passed first run**, because PHASE 1 completes the symbol list before
  PHASE 2 emits edges.
- **scala's count** — I grepped `scalajs-dom` (the artifact) instead of `scalajs.dom` (the package), got 1
  hit, and reported a real absence. Re-measured: **13 files**, and one is genuine rendering code.

**And kotlin hit the identical trap on its own census** (`withRange 0.0%` from reading `s.range` when the
analyzer uses top-level `startLine`) and corrected it **before** writing it up.

⇒ **A count is evidence only for exactly the query that produced it.** State the query beside the count,
always. Three witnesses in one round, and the rule is now in four documents.

### 27.5b The A/B logs are tracked, because a number whose log is missing is a number nobody can check

The BEFORE/AFTER gate logs for three of this round's published moves lived in the Lead's scratch directory
and no checkout would have contained them. Now at
`validation/m14/measurements/ab-evidence-2026-11-29/` with a README, and **verified before committing** rather
than merely moved:

```
kotlin type parameters
  BEFORE  uses  edges 8,322  resolved 5,494     references  edges 24,749  resolved 7,678
  AFTER   uses  edges 8,322  resolved 5,596     references  edges 24,749  resolved 9,507
              ^^^ INVARIANT                                ^^^^^^ INVARIANT
```
**Edges invariant, resolved up** — the additive signature that the feature displaced nothing, which is the
round's acceptance test for a symbol-level addition, shown as evidence rather than stated as a conclusion.
Also preserved: scala's `overrides` **0/15,601 → 1,415/1,415** before-shot, swift's type-parameter pair, and
the two logs that settled `decorates`-vs-`renders` (swift's reads **decorates 1,913 / renders 1**, which is
the evidence that `renders` is a corpus shortage; scala's reads **416 with 343 deliberately unclaimed**).

### 27.6 What a reopened lane must read first

**One permanent teammate per language, briefed from the repo and not from a transcript.**

1. `validation/m14/verification/{SCALA,KOTLIN,SWIFT,GROOVY}-REVIEW-2026-11-29.md` — residual by named cause,
   the gates, and the type verdicts.
2. `docs/analyzers/<lang>.md` — symbol contract, relationship ontology, supported/unsupported constructs.
3. `validation/m14/instruments/<lang>/incoming-declaration.json` — per-type counts, **with
   `analyzerDigestNote` naming which of them are SUPERSEDED**, so a stale file cannot speak for a fixed
   analyzer.
4. The censuses under `validation/m14/measurements/`.

**A transcript is a mechanical action log; it is expected to be lost. These four files are what survives it.**

### 27.7 The round in one sentence

**Four lanes went from aggregate residual numbers to measured floors, and the most valuable things they
produced were refusals with arithmetic, negatives with A/Bs, and four absent emitters that no total had ever
shown — because a `0` in an instrument is never a fact about a language until someone proves which of the
three things it is.**

---

## 28. THE GATE HAS A DEAD-CITATION BLIND SPOT — it reads the doc, never the page

Found while auditing "is anything uncommitted or uncited" after the four BOOM declarations. It is a defect in
**the arbiter I wrote**, not in any lane.

### 28.1 The defect

`script/m14/verify-final-round-signoff.ts:157` reads:

```ts
const docPath = path.join(ROOT, `docs/analyzers/${lane}.md`)
const text = existsSync(docPath) ? readFileSync(docPath, "utf8") : ""
```

**That is the only text `deadCitations()` ever sees.** The four lanes' actual evidence lives in
`validation/m14/verification/{LANE}-REVIEW-2026-11-29.md`, and **the gate never opens those files.** So the
verdict `dead citations 0` is true of the docs and says **nothing** about the 400–1,000-line pages where every
census and measurement is cited.

### 28.2 What a scan of the pages actually finds — and why most of it is benign

A backtick-path sweep over the four pages plus the ledger returns 30 untracked paths. They fall into three
classes, and the classes are the finding:

1. **A REPAIR LOG, not live citations.** `SCALA-REVIEW` §"dead citation → redirected to" is a table of
   citations that were ALREADY repaired, listing the dead path beside its replacement. Both replacement
   targets are tracked (`validation/m12/results/scala-corpus-errors.json`,
   `validation/m14/measurements/scala-construct-census.json`) and the struck-through
   `SCALA-IMPLEMENTS-R3.md` row is explicitly annotated as never committed and discharged. **A repair log
   must cite the dead path to be a repair log** — flagging these would be flagging the fix.
2. **CORPUS-RELATIVE PATHS, not repository paths.** `src/scala/collection/immutable/List.scala`,
   `src/spec/test/SyntaxTest.groovy`, `src/main/groovy/...CliBuilderInternal.groovy` are files **inside the
   analysed corpora**, not in this repo. They are named to point a reader at the evidence's subject matter
   and can never be `ls`-able here.
3. **MEASUREMENT ARTIFACTS THAT WERE NEVER COMMITTED** — the real gaps, and there is a handful
   (`validation/m14/measurements/kotlin-gate-whole-2026-11-29.txt`,
   `validation/m14/tmp/{kotlin,swift}-*.json`, `script/m14/tmp/{kotlin,swift}-mutant-run.ts`). These are
   exactly what the dead-citation rule exists to catch: **a number presented as checkable whose artifact is
   not in the repository.**

### 28.3 What was fixed, and what is recorded

- **Fixed:** the probes cited from **source comments** are now tracked —
  `real-kotlin-analyzer.ts:1438` pointed at `.lead-probe/ann-shape.ts`, a scratch path, so *the code cited a
  file a checkout would not contain*. That is worse than no citation because it reads as proven. Moved to
  `script/m14/tmp/lead-probe/` and repointed (`f6d4c2d2c`).
- **Fixed:** swift's `calls` cause table existed only under two filenames that were **shell mistakes**
  (`--repo=alamofire`, `--repo=duckdb`). Renamed to
  `validation/m14/measurements/swift-calls-cause-{alamofire,duckdb}-2026-11-29.json`; the junk filenames and
  two empty artifacts removed.
- **Recorded, not fixed:** the class-3 artifacts above. They are **named rather than quietly left**, because
  the round's rule is that an unverifiable citation is a defect even when the number behind it is right —
  and the honest statement is that **class 3 exists and the gate cannot see it.**

### 28.4 The gate's true scope, stated so nobody over-reads it

**`audit:final-round-signoff` answers four questions about `docs/analyzers/<lane>.md`: are the template's 11
sections present, are its citations alive, are its headings duplicated, does its digest match the analyzer on
disk.** It answers **none** of those for the review pages, the measurement files, or the ledger.

⇒ Two consequences worth carrying:
1. A page can accumulate dead citations while the gate reads **0**, and the four pages here did accumulate
   three classes of them.
2. **The same "necessary and not sufficient" caveat now applies to two gates in this round** — the grammar
   audit cannot see a gap by omission (§25.1), and this one cannot see a citation outside the doc. Both were
   found the same way: by running the check the gate does NOT run.

**Extending the sweep to `validation/m14/verification/*.md` is a one-line change**, and it should NOT be made
in this round: it would light up the repair logs and the corpus-relative paths, and distinguishing those from
class 3 requires knowing which page section a path sits in. **That is a design decision for whoever owns the
gate next, and it is recorded here rather than guessed at.**
