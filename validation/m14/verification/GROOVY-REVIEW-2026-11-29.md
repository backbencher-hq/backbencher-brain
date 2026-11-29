# GROOVY — DEEP REVIEW, 2026-11-29 (the last one)

The review that precedes the final round. Every number here was measured on this checkout; the command
that produced it is named beside it. Nothing in this page is a plan — it is what the analyzer IS.

**Headline: the lane is in better shape than its own instrument said, and the instrument was wrong in
two separate directions at once.** The committed declaration reported 24.3% resolved over 515,516 edges.
A fresh whole-population run measures **28.2% over 528,318** — same population, different code — and the
difference is almost entirely in `references` (+10,248) and `contains` (+12,799). Neither the old
percentage nor the new one may be quoted without the digest, which the artifact never recorded.

---

## 1. Population — reconciled, all three numbers

```
BB_CORPUS_ROOT=/home/ishaq2321/bb_tests/repositories \
  bun script/m14/incoming-gate.ts groovy groovy,gvy,gradle 0
→ validation/m14/measurements/groovy-baseline-full-2026-11-29.txt
```

```
population: 8102 parsed of 8102 sampled (corpus has 8102 .groovy,gvy,gradle files across 8 repos)
parse failures: 0    degraded (regex fallback): 0
excluded from that population: 3 tracked-but-absent/unreadable + 0 over the 1 MB cap
```

**THE THREE NUMBERS, RECONCILED.** This lane carries 8,102 in its instrument, 7,114 in its doc, and the
brief says 7,114 with 215 parse failures. They are three different populations and only one is real:

| number | what it actually counts | verdict |
|---|---|---|
| **8,102** | git-tracked `.groovy`+`.gvy`+`.gradle` across 8 repos, minus 3 absent/unreadable | **THE POPULATION.** Reproduced exactly: 8,105 tracked − 3 absent = 8,102. Per repo: grails-core 7,018 · geb 693 · graphql-java 367 · dart-http 13 · pb-grpc 6 · flutter-packages 6 · fmt 1 · Exposed 1. |
| **7,114** | the doc's "corpus pin"; *nothing on this machine produces it* | **UNREPRODUCIBLE.** grails-core at its pinned revision `a83f8748` has 6,564 `.groovy` — not 7,114 — and `.groovy`+`.gradle` is 7,018. No combination of tracked extensions in any checkout on this host yields 7,114. |
| **215 of 7,114 fail to parse** | a parse-failure rate from a population that does not exist | **CONTRADICTED.** Measured today: **0 parse failures in 8,102 files**, at every count tried (10, 60, 300, 500, 4,000, 6,000, 8,102). The grammar A/B's "1,205 ERROR/MISSING" is a *different* measurement (ERROR/MISSING **nodes**, not files) and is not comparable to a file failure count. |

⇒ **The doc's parse-failure sentence must go.** It is the one claim in this lane that a reader is most
likely to act on, and it is false by 7,887 files. The 7,114 → see §6.

## 2. The arm, whole population

| type | edges | resolved | collRes | amb(decl) | amb(kind) | unresolved | extOK | residual |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| calls | 185,292 | 35,465 (19.1%) | 0 | 91,304 | 30,598 | 58,523 | 0 | 149,827 |
| uses | 35,061 | 7,958 (22.7%) | 0 | 15,192 | 8,000 | 11,911 | 0 | 27,103 |
| contains | 57,518 | 57,518 (100%) | 38,317 | 0 | 0 | 0 | — | 0 |
| imports | 81,040 | **0** | 0 | 0 | 0 | 3,744 | **76,970** | 3,744 |
| references | 102,124 | 21,379 (20.9%) | 0 | 6,184 | 2,920 | 74,561 | 0 | 80,745 |
| exports | 9,932 | 9,932 (100%) | 0 | 0 | 0 | 0 | — | 0 |
| extends | 5,138 | 1,941 (37.8%) | 0 | 2,223 | 265 | 974 | 0 | 3,197 |
| implements | 3,007 | 1,629 (54.2%) | 0 | 426 | 55 | 952 | 0 | 1,378 |
| overrides | 5,863 | **5,863 (100%)** | 0 | 0 | 0 | 0 | 0 | **0** |
| instantiates | 25,428 | 5,671 (22.3%) | 0 | 5,802 | 3,249 | 13,955 | 0 | 19,757 |
| decorates | 17,915 | 1,415 (**7.9%**) | 0 | 2,624 | 1,763 | 13,876 | 0 | 16,500 |
| renders | 0 | — | — | — | — | — | — | ruled |
| mixes_in | 0 | — | — | — | — | — | — | ruled |
| part_of | 0 | — | — | — | — | — | — | ruled |
| **TOTAL** | **528,318** | **148,771 (28.2%)** | 38,317 | **123,755** | 46,850 | **178,496** | **76,970** | **302,251** |

`extFAIL 0 · bindFAIL 0 · causeFAIL 0 · ext? 326`. Clause 1 **FAIL**; clauses 2–4 ok. Instrument
self-test PASS (control fired).

### `overrides` at 100% is not health — it is a self-pick

`resolveOverrides` emits `target: localEdgeName(targetFqn)` — the **bare member leaf**. The overriding
method's own symbol carries that same leaf, so the edge resolves to *a declaration named `speak` in the
project*, almost always the **overriding method itself** rather than the declaring parent the edge
claims. The gate's own header states it cannot tell a right pick from a wrong one.

⇒ This is the single most misleading row in the table, and it is the row the committed instrument
contradicted itself about (§3). It is also why **the residual is 302,251 and not 296,388**: `overrides`
contributes 0 to the residual while being the one type whose 5,863 edges are, in the gate's terms,
unverified by construction. Its 100% is not evidence of work done and must not be cited as such.

## 3. The contradiction (D1) — resolved, and the `types` channel is the TRUE one

The committed instrument published the same 5,863 edges as fully resolved **and** fully unresolved.
Traced to three broken links; two are fixed here, one was the Lead's (now fixed, `643a9c71b`):

- **D1a** — the gate's marker table printed the SIGNATURE in the column its header promised as TYPE, so
  `groovy-arm-merge.ts`'s `if (!TYPES.includes(m[1])) continue` rejected every row silently.
  **Measured: 17 marker rows printed, 0 parsed.** Every merge produced `walls.classes = []`.
- **D1b** — the closure file the writer reads (`groovy-arm-closure-2026-10-22.json`) **is not in HEAD and
  never was**: `git ls-tree -r HEAD | grep measurements/groovy` returns only `groovy-grammar-nodes.json`.
  ⇒ the committed instrument was **unregenerable**, which is why the ruling drifted unobserved.
- **D1c** — `resolve(import.meta.dir, "../..")` is bun-only; under tsx/node it is `undefined` and
  `node:path.resolve` throws `ERR_INVALID_ARG_TYPE`, so the writer was unreachable from its documented
  entry.
- **The reconciliation the writer never had**: the two channels were never compared. The rule is that a
  ruling dispositions *unresolved* edges, so a type's rulings can never exceed its own
  `ambiguous + otherUnresolved`. **On the committed file exactly one type violates it — `overrides`,
  5,863 claimed against 0 available.** The other six rulings pass.

Full trail: `validation/m14/measurements/groovy-D1-contradiction-2026-11-29.md`.

## 4. The residual, by NAMED CAUSE

`residual = amb(decl) + unresolved = 302,251` of 528,318 edges. Each class below is measured, and each
carries the command that produces its count.

### A. `decorates` — 16,500 residual, and 78.2% of it is a name no file in the corpus declares

```
bun script/m14/tmp/groovy-decorates-cause.mts
→ validation/m14/measurements/groovy-decorates-cause-2026-11-29.txt
```
```
files analysed: 8078   decorates edges: 17915   distinct targets: 258
  DECLARED in corpus :  3914 edges (21.8%)
  UNDECLARED anywhere: 14001 edges (78.2%)   <- the namespace/external class
```

**The cause, named**: `decorates` targets a bare annotation LEAF, and the annotations Groovy code
actually uses are **library types the project never declares** — `@Override` 6,010,
`@CompileStatic` 1,996, `@Unroll` 572, `@Shared` 559, `@Issue` 461, `@Generated` 366, `@Autowired` 313,
`@Transactional` 308, `@AutoCleanup` 270. The whole population is **115 distinct targets for 3,616 edges
at 1,200 files; 258 distinct targets for 17,915 edges at full population** — a closed vocabulary.

⇒ **This is the cleanest available lever in the lane**, for three reasons: the vocabulary is closed and
small; every one of those rows is TRUE about the source (the annotation really is applied); and the only
thing missing is the *claim* that the target is outside the project. The lane has **no claim mechanism
at all** — `isExternalTarget`, `languageNamespace`, `isStdlib`, `externalTarget` all occur **0 times** in
the analyzer, while java emits `isExternalTarget`/`languageNamespace` on the same JVM family.

⇒ **Why it is not done in this round**: see §7 and §8. It needs a slot to measure the before/after, and
the fleet has no measurement slot for this lane right now.

### B. `references` — 80,745 residual, 74,561 of it `unresolved`

Marker table (`groovy-baseline-full-2026-11-29.txt`, line 50ff): `declaredOn+relationshipType` carries
**34,029 unresolved**, `isGroovyImport` **38,575**. The second is the *import mention* half: a
`references` row whose target is a dotted module path (`java.util.List`), which by construction names no
declaration. 38,575 of these are carried by `isGroovyImport` — the same rows whose `imports` sibling
carries `fileLevel`, and the same class `imports` solves with `extOK` 76,970.

⇒ **Named cause**: the import MENTION channel has no claim even though its dependency sibling does. The
`references`/`isGroovyImport` rows and the `imports`/`fileLevel` rows are the *same source construct*
(`handleImportDeclaration` pushes both), yet only the second is claimed external. This is a one-flag
asymmetry, and it is measurable by subtraction.

### C. `calls` — 149,827 residual, 91,304 of it `amb(decl)`

Sample from the gate's worklist: `of`, `apply`, `create`, `add` — bare method leaves with 4, 6, 9, 10
declarations. **Named cause**: `calls` publishes the bare callee LEAF with no receiver type, so any name
declared more than once in a project is ambiguous by construction. The lane has **no owner channel** —
`metadata.owner` is never emitted (`claimOwnerCarryingTargets` reads it, the gate models it, and groovy
is not among the emitters). `contains` in the same run resolves **100% with collRes 38,317**, which is
what a lane looks like when the key space has an owner.

⇒ Largest residual class, and the most expensive to fix (needs receiver typing the analyzer does not
have). Named, counted, not attempted.

### D. `uses` — 27,103 residual; `instantiates` — 19,757 residual

Same leaf-shaped cause as `calls` (`isFieldAccess` 11,053 unresolved; `isNew+relationshipType` 13,955).

### E. `imports` — 0 resolved, and that is CORRECT

81,040 edges, **76,970 verified external (`extOK`)**, 326 unverifiable (`ext?`), 3,744 unresolved,
**0 extFAIL**. The target is a dotted module path; by the lane's own contract (the `imports` row is
`sourced at the package / "(script)"` so that `source_symbol_id` stays NULL and `parallel-indexer` writes
`source_external`) it **must not** resolve to a symbol. The 3,744 unresolved are the project-internal
imports that name a module the project does not publish under that spelling.

⇒ The scala doc's argument holds here: the carrier *is* the real channel. **`imports`' 0% is not a
defect and must not be counted into a "resolution rate" without this sentence.**

## 5. Checks that PASS, measured

| check | command | result |
|---|---|---|
| fixtures | `bun run script/m14/run-fixtures.ts --lang groovy` | **82 / 82 pass**, no regressions |
| mutants | `npx tsx script/m14/mutate-analyzer.ts --lang groovy` | **73 / 73 CAUGHT** — the gates can fail |
| grammar A/B | `bun script/m59/groovy-grammar-ab.mts` | **CANNOT RUN**: needs `/tmp/groovy-rebuild.wasm`, which does not exist (`no rebuild to compare`) — the doc's "7,114 files, 0 differences, 1,205 ERROR/MISSING" is **unreproducible today** |
| instrument self-test | inside the gate | PASS (control fired) |

## 6. Doc vs instrument — the divergences, all measured

`docs/analyzers/groovy.md` (490 lines) passes the section gate 11/11 but is **wrong on four measured
claims**:

| claim in the doc | measured | verdict |
|---|---|---|
| `215 of 7,114 files fail to parse` (:9) | **0 parse failures in 8,102 files** | **FALSE** by 7,887 files |
| grammar A/B: `7,114 files, 0 differences, 1,205 ERROR/MISSING` (:11) | the script cannot run — its rebuild wasm is absent | **UNREPRODUCIBLE** |
| differential `130/130, precision 1.000, 3 FP` (:409,:444) | **TP 111 / FP 78 / FN 19, precision 0.587, recall 0.854** | **FALSE** — and false against the repo's own committed `validation/m12/results/groovy-differential.json`, whose `passing.passed` is `false` with exactly these metrics |
| `geb … has no checkout anywhere on this machine; the pin was removed, so the lane is single-corpus and its two-corpus gate is not running` (:474-475) | geb **is** checked out (646 `.groovy`), **is** pinned at `script/m14/differential.ts:892`, and a scoped run measures **both** corpora | **FALSE** — and the differential *was* run: grails-core 60 files / 888 edges / 4 unexplained / 0 MISSING; geb 60 files / 804 edges / 16 unexplained / **1 MISSING** |
| corpus pin `7,114 tracked .groovy in grails-core` (:467) | grails-core at `a83f8748` has **6,564** `.groovy` | **FALSE** |
| dead citation `validation/m12/results/groovy-corpus-sample.txt` (:486) | never committed: `git log --all --` returns nothing, `git ls-files` refuses | **DEAD** |
| `analyzerDigest` | absent entirely | **ABSENT** — the writer records it now, but the instrument cannot be rewritten until a measurement slot produces its closure file (§3 D1b) |

⇒ The doc's "Differential status" table is the worst of these: it reports a **clean pass** for a lane
whose committed differential artifact says `passed: false`. A reader checking either one alone is
misled, and the doc is the one they read first.

**All four are corrected in this round** (`docs/analyzers/groovy.md`), each with the measurement that
contradicts it named in place and the withdrawn sentence kept visible rather than silently deleted — a
correction a reader cannot see is a correction they cannot check. The line number of the parse-failure
claim is in the doc's own section, and the withdrawn "now" row of the differential table remains in the
table as a labelled history row next to the measured one, because the two differ and the difference is
the finding.

**Sign-off gate, after the corrections:**
```
npx tsx script/m14/verify-final-round-signoff.ts --lang groovy
groovy   11/11 sections · 0 dead cites · 0 dup headings · digest ABSENT
VERDICT: PASS on the four conditions this gate owns.
```
The digest stays ABSENT until the instrument is regenerable (§3 D1b) — the writer records it, but no
closure file exists to write from.

## 7. Repairs landed this round

| # | defect | file | proof it can fail |
|---|---|---|---|
| D1b | a wall table that printed rows and parsed to zero classes produced a confident empty | `groovy-arm-merge.ts` | signature-first table → **exit 7, "17 marker-table row(s) printed and 0 parsed"**; type-first table → 18 classes, total_unres 1,482, exit 0 |
| D1c | `import.meta.dir` is bun-only, so the writer was unreachable from its documented entry | `groovy-declaration-writer.ts` | derived from `import.meta.url`; refuses with a sentence when a runtime has neither |
| D1 | the two channels were never reconciled | `groovy-declaration-writer.ts` | `--self-test` **5 arms PASS**; fires on the committed shape (overrides 5,863 vs 0) and does NOT fire on an agreeing one |
| D3 | no `analyzerDigest`, so no reader could tell which code the numbers describe | `groovy-declaration-writer.ts` | records `sha256:` + 16 hex, the fleet's spelling |

## 8. WHAT I DID NOT ATTEMPT, AND WHY

- **The `decorates` namespace claim** (§4A) — the highest-value lever, ~14,001 edges in one closed
  258-name vocabulary. **Not attempted because there was no measurement slot**: the fleet runs one
  heavy arm at a time, kotlin held it, and a claim change must be measured before→after on the whole
  population to be worth anything. The census is committed so the change is priced, not guessed.
- **`references`/`isGroovyImport` claim** (§4B, 38,575 rows) — same reason, and it should land *with*
  the decorates claim so the two are separable by one subtraction.
- **The `calls` owner channel** (§4C, 149,827 residual) — the largest class and the most expensive:
  it needs receiver typing the analyzer does not do. Named with a count and a falsifier so it is a
  priced decision rather than an open wound.
- **Re-running the grammar A/B** — blocked on an artifact (`/tmp/groovy-rebuild.wasm`) that does not
  exist and that this lane did not build.
- **`analyzerDigest` in the committed instrument** — the writer now records it, but the declaration
  still cannot be regenerated until a measurement slot produces a closure file (§3, D1b).
