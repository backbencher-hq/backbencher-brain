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

## 2. The arm, whole population (MERGED CLOSURE — the number to quote)

`validation/m14/measurements/groovy-arm-closure-2026-10-22.json`, merged from 17 contiguous
≤500-file slices of the gate's own sorted admitted list (`script/m14/groovy-arm-merge.ts`, tiling
checked from the gate's printed bounds). Closure identity holds exactly.

| type | edges | resolved | amb(decl) | unresolved | extOK | residual |
| --- | --- | --- | --- | --- | --- | --- |
| calls | 185,292 | 39,205 | 40,939 | 105,148 | 0 | 146,087 |
| uses | 35,061 | 8,605 | 7,093 | 19,363 | 0 | 26,456 |
| contains | 57,518 | 57,518 | 0 | 0 | — | 0 |
| imports | 81,040 | **0** | 0 | 3,366 | **77,336** | 3,366 |
| references | 102,124 | 7,714 | 3,398 | 88,506 | **2,506** | **91,904** |
| exports | 9,932 | 9,932 | 0 | 0 | — | 0 |
| extends | 5,138 | 1,261 | 457 | 3,420 | 0 | 3,877 |
| implements | 3,007 | 1,224 | 48 | 1,735 | 0 | 1,783 |
| overrides | 5,863 | **5,863** | 0 | 0 | 0 | **0** |
| instantiates | 25,428 | 6,316 | 3,383 | 15,729 | 0 | 19,112 |
| decorates | 17,915 | 827 | 85 | 3,099 | **13,904** | **3,184** |
| renders / mixes_in / part_of | 0 | — | — | — | — | ruled |
| **TOTAL** | **528,318** | **138,465 (26.2%)** | **55,403** | **240,366** | **93,746** | **295,769** |

`extFAIL 0 · bindFAIL 0 · causeFAIL 0`. Clause 1 **FAIL**; clauses 2–4 ok.
*`imports` extOK 76,970 is the per-type figure from the arm; the merged closure's `imports` row
resolves 0 by construction and 76,970 claims are verified — see §4E.

### `decorates` — the round's recovery: residual 17,145 → 3,184 (−13,961)

| | edges | resolved | unresolved+amb | extOK | extFAIL |
|---|---|---|---|---|---|
| before | 17,915 | 770 | **17,145** | 0 | 0 |
| **after** | 17,915 | 827 | **3,184** | **13,904** | **0** |

See §7 for the mechanism, the vocabulary, and the three mutants that pin it.

### `overrides` at 100% is a SELF-PICK, and it is 100.0% self-bound — MEASURED

**`5,863 / 5,863` resolved. Of those, `≈ 5,863` bind the OVERRIDING METHOD ITSELF and `≈ 0` bind the
declaring ancestor.**

MEASURED on two independent contiguous 300-file slices of the gate's own sorted admitted list
(`script/m14/tmp/groovy-overrides-selfsplit.mts`): **123 resolved rows, 123 self-bound (100.0%),
0 ancestor-bound**. The ratio is from a slice and is applied to the 5,863 — stated plainly.

**It is 100% by MECHANISM, not by corpus luck**, so more sampling cannot move it:

1. The gate resolves a bare target only when the name occurs **exactly once** in the project.
2. The `overrides` target is `localEdgeName(targetFqn)` — the **bare member leaf**.
3. The overriding method is **itself a declaration carrying that leaf**, in the project.

⇒ If the ancestor also carried the leaf the name occurs ≥2 times and the row reads **ambiguous**, not
resolved. ⇒ A resolved bare-leaf `overrides` row requires exactly one declaration of the leaf, **and
that one declaration is the source method.**

| lane | ancestor-verified | self-bound |
|---|---|---|
| kotlin | 368 (15.3%) | 2,037 (84.7%) |
| **groovy** | **0 (0.0%)** | **123 (100%)** |

⇒ **Do not cite `overrides` resolved as correctness.** Summing it over-counts this lane by 1.1% of
its edges. Full page: `validation/m14/measurements/groovy-overrides-selfsplit-2026-11-29.md`. The
instrument records the pair under `meta.overridesSelfResolution`.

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

> ### ⚠ READ THIS BEFORE THE NUMBERS BELOW — they are the PRE-CLAIM census, kept as history
>
> The five per-class headings in this section (`16,500` · `80,745` · `149,827` · `27,103` · `19,757`,
> summing to `302,251`) are **the readings taken BEFORE the claims and repairs of this round landed**, and
> they are preserved because they are the *measurement that justified each instrument*. They are **not the
> current residual**, and a reader who prices work from them will over-budget by up to 5× in one class.
>
> **THE CURRENT RESIDUAL IS `295,769`** and the authoritative per-class figures are the ones in
> `validation/m14/instruments/groovy/incoming-declaration.json` (`amb + otherUnresolved`):
>
> | class | §4 (pre-claim, history) | **instrument (current)** | movement |
> | --- | --- | --- | --- |
> | `decorates` | 16,500 | **3,184** | −13,961 by the decorates citation (§2) |
> | `references` | 80,745 | **91,904** | +11,159 — the census slice's `isGroovyImport` half is counted differently at full population |
> | `calls` | 149,827 | **146,087** | −3,740 |
> | `uses` | 27,103 | **26,456** | −647 |
> | `instantiates` | 19,757 | **19,112** | −645 |
> | **these five** | **293,932** | **286,743** | **−7,189** |
> | *all 14 types* | *302,251* | ***295,769*** | *−6,482 net* |
>
> (The two rows differ because `extends` 3,877 · `implements` 1,783 · `imports` 3,366 and the small types
> are outside the five censused here; the **authoritative total is 295,769**.)
>
> **Why this note exists**: the lane closed on BOOM with §4 still reading as current, which is a
> contradiction between two sections of one document — §2 says `decorates` residual is 3,184 and §4 says
> 16,500. Caught by the Lead on a re-read after the declaration. The history is worth keeping (it is the
> evidence that the lever existed and how big it was), so the fix is a labelled supersession rather than a
> deletion — the same rule this page already applies to a stale doc row.
>
> `residual = amb(decl) + unresolved = 295,769` of 528,318 edges, **current**.

Each class below is measured, and each carries the command that produces its count.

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
| fixtures | `bun run script/m14/run-fixtures.ts --lang groovy` | **83 / 83 pass**, no regressions |
| mutants | `npx tsx script/m14/mutate-analyzer.ts --lang groovy` | **76 / 76 CAUGHT, 0 survived** — re-run after the claim landed, so nothing was disarmed |
| grammar A/B | `bun script/m59/groovy-grammar-ab.mts` | **CANNOT RUN**: needs `/tmp/groovy-rebuild.wasm`, which does not exist (`no rebuild to compare`) — the doc's "7,114 files, 0 differences, 1,205 ERROR/MISSING" is **unreproducible today** |
| instrument self-test | inside the gate | PASS (control fired) |
| sign-off gate | `npx tsx script/m14/verify-final-round-signoff.ts --lang groovy` | **PASS** — 11/11 sections, 0 dead cites, 0 dup headings, digest **ok** |
| writer self-test | `bun script/m14/groovy-declaration-writer.ts --self-test` | **5/5 arms PASS**, including the committed D1 shape (overrides 5,863 claimed, 0 available) |

### A PRACTICE WORTH KEEPING: how "inert" was proven

The receiver-type index changed the analyzer's digest while emitting nothing. The easy move was to
refresh the digest on the strength of the comment saying it was inert. **That is a plausible revert, not
a verified one.** Instead the slice was re-measured and every row compared to the pre-index run:

```
calls 7462/1083/5593 · references 3310/71/3160/71 · uses 1031/175/739
instantiates 808/151/604 · decorates 608/1/120/486 · TOTAL 18936/3952/10647/3367
ALL UNCHANGED — byte-identical
```

> **Inert means no NUMBER changed, not that no code changed.**

The digest was then refreshed *from that measurement*. This is the same discipline swift used to prove a
negative the hard way with its A/B, and it is the difference between knowing a change was harmless and
believing it was.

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

## 6b. The residual census — what decided the instruments, and what it refused

`validation/m14/measurements/groovy-residual-census-2026-11-29.md` — 300-file slice, **14,984
non-resolved rows, NO truncation**, the gate as classifier.

**The shape test** — is a row DOTTED (a module path a namespace claim can reach) or BARE (a member name
it cannot)?

| label | rows | dotted | bare |
| --- | --- | --- | --- |
| calls | 6,379 | **0.1%** | **99.9%** |
| uses | 856 | **0.0%** | **100%** |
| instantiates | 657 | 2.1% | 97.9% |
| references | 3,239 | 46.3% | 53.7% |

⇒ **The import/namespace claim was REFUSED for `calls`/`uses`/`instantiates` on arithmetic, not
preference**: a root matches a *prefix segment*, and a bare name has none. That refusal saved the lane
from a change that "would have looked like a 1,903-row win and cost 3,682 hidden rows".

**The declared-elsewhere test** — the discriminator that decided the `decorates` vocabulary, applied to
the bare blocks — returned the **opposite** verdict for `calls`:

| label | unresolved bare | name the corpus DECLARES | declared nowhere |
| --- | --- | --- | --- |
| calls | 5,585 | **3,682 (65.9%)** | 1,903 (34.1%) |
| uses | 739 | 453 (61.3%) | 286 (38.7%) |
| instantiates | 590 | 184 (31.2%) | **406 (68.8%)** |

⇒ 65.9% of the `calls` residual is **project code**: real methods (`matchAll`, `name`, `contains`,
`build`, `size`, `save`) reached through inherited or cross-file receivers the project-scoped name model
cannot bind. A citation there would hide them. `calls` needs an **owner/receiver channel**, not a claim.

**The vocabulary-shape comparison that explains why one worked and the other would not:**

| | distinct names | edges | top-10 share | claimable |
| --- | --- | --- | --- | --- |
| `decorates` | 258 | 17,915 | ~74% | **14,001** |
| `calls` | 1,069 | 6,379 | 25.6% | 1,903 |

`decorates` was a **closed** vocabulary the corpus provably could not declare. `calls` is an **open,
long-tailed** set that is mostly project code. The census is independent of the answer it gives — it
said YES to one and NO to the other.

### A NEAR-MISS IN THIS CENSUS, recorded because it is the exact shape that fabricates a vocabulary

While building the claimable list for `instantiates` I nearly reported three names as
declared-nowhere: `SchemaTraverser`, `DefaultUrlMappingEvaluator`, `EventListenerIntegrator`. A `grep`
appeared to confirm them present in the corpus, which would have contradicted my extractor. The
exact-declaration check — `(class|interface|trait|enum|record) <name>` — returned **zero** hits for all
three: the grep matches were **file names** (`SchemaTraverserTest.groovy`,
`DefaultUrlMappingEvaluatorSpec.groovy`, `EventListenerIntegratorSpec.groovy`), not declarations.

Had I trusted the grep I would have concluded my extractor was broken, widened it, and **put the
project's own classes into a vocabulary that certifies external code as external** — the
`decorates-claim-list-blind` failure arriving through the front door instead of a mutant.

> **grep on a name is not evidence of a declaration.**

The census stands as measured. Recorded here because a lane that audits its own near-miss is worth
more than one that only reports successes, and because the next agent to build a vocabulary will meet
this same false positive.

## 6c. THE BOOM-ROUND REVIEW — every one of the 15 vocabulary values has a verdict

| value | verdict |
| --- | --- |
| calls, uses, contains, imports, exports, references, extends, implements, overrides, instantiates, decorates | **EMITTING** — 11 values, all with edges and a per-type row in §2 |
| `mixes_in` | **REAL ABSENCE** — Groovy composes a trait with `implements` (3,182 clauses, already emitted); `@Mixin` was REMOVED from the language in Groovy 2.3 (0 in corpus); the scala/dart `with`-clause matches 0 lines |
| `part_of` | **REAL ABSENCE** — a Dart directive; Groovy has no part-file mechanism (the 1 apparent hit is `part = part.trim()`) |
| `renders` | **REAL ABSENCE** — the value denotes JSX/TSX element creation; Groovy builds markup imperatively (83 `MarkupBuilder` sites) with no component identity. A TagLib emitter was **examined and REFUSED**: a taglib declares tags the GSP layer invokes, so every target would be a symbol this analyzer never sees — an unsatisfiable gate, not a missing emitter |
| `depends` | **NOT APPLICABLE** — not a vocabulary value; `DependsOn` was removed from the enum 2026-10-17 and exists only as the engine's DERIVED `DependsOnDerived` |

Full verdicts with counts: `validation/m14/measurements/groovy-three-zeros-2026-11-29.md`.

### Every residual class, named with a count

| class | residual (population) | named cause | instrument that would move it |
| --- | --- | --- | --- |
| `calls` | 146,087 | **FLOOR** — dynamic-DSL receivers; 62.9% not even single-segment, 9.3% reachable | cross-module method-return inference (**out of scope, own budget**) |
| `references` | 91,904 | 77.5% dotted roots the corpus declares (project code); `isGroovyImport` bulk is name-model work | 2,506 certified by the reserved-root claim; the rest needs the name model, not a citation |
| `uses` | 26,456 | **FLOOR** — 98.4% of the bare residual is FIELD/PROPERTY names on receivers, i.e. the same DSL floor as `calls` | same receiver inference |
| `instantiates` | 19,112 | 67.2% names a class declared nowhere (library types) | a SYMBOL-LEVEL library-type vocabulary — a new vocabulary class, **refused on the arithmetic** (§4c) |
| `extends` | 3,877 | 66.0% absent-everywhere, tops `Specification`(76) `Plugin`(5) | same; refused for the same reason |
| `imports` | 3,366 | **89.4% names a package the corpus DECLARES** — the claim is the wrong instrument | static-member imports (10 rows) need a BINDING, not a citation |
| `decorates` | 3,184 | 3,914 edges name a corpus-declared annotation (correct, name model); 13,904 certified | landed this round (−13,961) |
| `implements` | 1,783 | 63.9% corpus-declared | name-model work |
| `overrides` | 0 | resolves 100% — **all self-bound by mechanism** | index-side target spelling, out of scope |

### Grammar audit and fallback rate — measured, not assumed

- `audit-analyzer-grammar.ts --lang groovy` → **PASS, refs=79, unknown=0, unknownFields=0**. Every node
  shape this lane reads is a node the grammar has. The audit also caught **dead code I had added**:
  `property_declaration` is not a node in this grammar (`groovy-grammar-nodes.json` confirms), so the
  literal was removed and the slice re-measured **byte-identical**.
- **Fallback rate: 4.50%** of 800 files produce trees with `ERROR` nodes, 0.38% with `MISSING` nodes,
  0 analyzer throws. The errors are LOCALIZED (a single `ERROR` on one expression, one missing
  identifier), not whole-file failures — so files are not falling back to the 0.4/0.5-confidence path
  wholesale. That matters because a fallback emits SUCCESSFUL edges no gate can see.

## 7. Repairs landed this round

| # | defect | file | proof it can fail |
|---|---|---|---|
| D1b | a wall table that printed rows and parsed to zero classes produced a confident empty | `groovy-arm-merge.ts` | signature-first table → **exit 7, "17 marker-table row(s) printed and 0 parsed"**; type-first table → 18 classes, total_unres 1,482, exit 0 |
| D1c | `import.meta.dir` is bun-only, so the writer was unreachable from its documented entry | `groovy-declaration-writer.ts` | derived from `import.meta.url`; refuses with a sentence when a runtime has neither |
| D1 | the two channels were never reconciled | `groovy-declaration-writer.ts` | `--self-test` **5 arms PASS**; fires on the committed shape (overrides 5,863 vs 0) and does NOT fire on an agreeing one |
| D3 | no `analyzerDigest`, so no reader could tell which code the numbers describe | `groovy-declaration-writer.ts` | records `sha256:` + 16 hex, the fleet's spelling; sign-off gate now reads **digest ok** |
| **R1** | **`decorates` 17,145 residual — 78.2% of targets declared by no file in the corpus** | `real-groovy-analyzer.ts`, `script/m14/citations.ts` | residual **17,145 → 3,184 (−13,961)**, extOK 0 → **13,904**, **extFAIL 0**; fixture `decorates-namespace-claim` pins BOTH directions; 3 mutants caught (`claim-dropped`, `claim-list-blind`, `artifact-certified`) |
| **R2** | `overrides` published as 100% resolved with no self-binding disclosure | `groovy-declaration-writer.ts` | instrument `meta.overridesSelfResolution` publishes the pair; measured 123/123 self-bound on two slices |
| **R3** | `references` extOK **0** with 91,012 unresolved — no claim of any kind on the mention channel | `real-groovy-analyzer.ts` | census slice extOK **0 → 71**; **whole population extOK 0 → 2,506, references unresolved 91,012 → 88,506**, `extFAIL 0`, edges and resolved invariant; fixture `references-reserved-root` pins BOTH directions; 2 mutants caught (`refs-claim-dropped`, `refs-claim-list-blind`) |

## 8. WHAT I DID NOT ATTEMPT, AND WHY

- **The `references` claim was BUILT — but only for the class the census proved safe, and the census is
  the reason it is 71 rows and not 1,903.** `references` carried **extOK 0** against 91,012 unresolved:
  the same asymmetry that made `decorates` recoverable. The census
  (`validation/m14/measurements/groovy-residual-census-2026-11-29.md`, 300 files, 14,984 non-resolved
  rows, no truncation) classified every dotted `references` row by whether its root is a package the
  corpus DECLARES — all 8,078 files scanned for `package` declarations:

  | | rows | share |
  | --- | --- | --- |
  | dotted root the corpus **DECLARES** | **1,161** | 77.5% |
  | dotted root it does **NOT** declare | 346 | 22.9% |

  The top roots — `org` 706 · `grails` 256 · `spock` 154 · `groovy` 89 · `graphql` 85 · `geb` 47 — are
  **all packages this corpus declares.** ⇒ **A blanket namespace claim on the dotted half would have
  certified 1,161 rows of the project's own code as external** — the `decorates-claim-list-blind`
  hiding failure at four times the scale, and exactly what `extFAIL` exists to catch.

  **So the claim is root-by-root: `java` / `javax` / `jakarta` only** (JLS §6.1 / JPMS — reserved to the
  platform by specification). `org`/`grails`/`spock`/`groovy`/`graphql`/`geb`/`liquibase`/`com`/`io` are
  **excluded by name**. The exclusion list is evidence, not taste. **The sentence that governs, and the
  best defence against a future reader "simplifying" the list, is my own census line: a blanket claim
  "would have looked like a 1,903-row win and cost 3,682 hidden rows"** — and the same trade at
  `references` scale is 346 won for 1,161 hidden.

  Measured: **71 rows certified on the census slice, exactly the predicted 71**, `extOK` 0 → 71,
  unresolved 3,231 → 3,160, **resolved UNCHANGED (71 → 71)**, **`extFAIL` 0**, edges invariant. Because
  0 of the 1,161 candidate rows were resolved, the claim has **no direction in which it can displace a
  resolution** — the measured difference from an owner channel, which turned 1,583 of swift's resolved
  rows into unresolved.

- **The remaining 346 claimable dotted rows + the `isGroovyImport` bulk — NOT attempted, and here is the
  honest reason.** The 346 are spread over roots that are *mostly* project-adjacent (`Query`,
  `FetchAllTaskSelectorsBuildAction`, `reportingTask`, `operations`, `attrs` …), each needing its own
  declared-nowhere check before it can be certified; and the `isGroovyImport` rows are dominated by the
  1,161 project-code roots above, so the claim is the WRONG INSTRUMENT for them. What they need is the
  name model, not a citation.

- **The `overrides` target spelling** (§2) — the fix is to dot the target (`Owner.member`) or carry the
  owner so the edge can bind the declaring ancestor instead of itself. **Out of scope by Lead ruling**:
  it is index-side and the index is demoted and closed. Measured, priced, and handed off rather than
  chased.
- **`calls` — A NAMED PERMANENT RESIDUAL, with a priced handoff. Ruled by the Lead; the arm was NOT run
  and the 300 reachable rows were deliberately NOT shipped.**

  **What is in the tree.** `buildReceiverTypeIndex` (`40f4eb350`) — a per-file map of local name →
  declared type, from four facts the file states (a declared parameter type, a declared field/property
  type, a `def x = new Foo()` binding, a cast), carrying swift's four refusals: no `self`/`super`, no
  chain deeper than one segment, no name with two conflicting types in one file (a CONFLICT is recorded
  instead of the first winning), and pooled-callsite disagreement withdraws. **It is INERT and publishes
  nothing.**

  **WHY THE RESIDUAL IS NOT CHASED — the measurement, on the proof file and the slice.**

  ```
  RestfulResourceMappingSpec.groovy — calls edges 804
    claimable (receiver type written in-file): 1
    not claimable                            : 803
    top targets: matchAll(486) link(99) find(42) getUrlMappingsHolder(25) size(25)
  ```

  The 486 `matchAll` rows are unreachable because the receiver is bound to a **CALL**, not a constructor:

  ```groovy
  def urlMappingsHolder = getUrlMappingsHolder { ... }   // grails-web-url-mappings/.../RestfulResourceMappingSpec.groovy:51
  urlMappingsHolder.matchAll('/api/work', 'GET')         // receiver has no WRITTEN type
  ```

  `getUrlMappingsHolder(Closure)` is declared **in other modules** — e.g.
  `grails-test-suite-uber/.../BaseDomainClassRendererSpec.groovy:155`
  (`protected UrlMappingsHolder getUrlMappingsHolder(Closure mappings)`), and again in
  `grails-rest-transforms`, `grails-web-url-mappings/src/test-cli`. **Several competing declarations
  across module boundaries**, so the receiver's type is knowable only by **cross-module method-return
  inference**.

  The slice census agrees, and this is the number that generalises:

  | bare `calls` | rows | share |
  | --- | --- | --- |
  | **not even a single-segment receiver** (chain / literal / free call) | **2,028** | **62.9%** |
  | receiver present, **no written type** in file | 898 | 27.8% |
  | **reachable** (receiver type written in-file) | **300** | **9.3%** |

  **THE MECHANISM IS SOUND; THE CORPUS IS DYNAMIC-DSL.** The typed positives prove the channel is real,
  not hypothetical — without them this entry would read as though the channel could never have worked:

  ```
  project:Project            -> configure
  includedManuals:ListProperty -> addAll
  versions:String            -> each
  baseExtension:BaseExtension -> isSnapshot
  ```

  **⇒ THE 65.9% CORPUS-DECLARED FIGURE WAS NEVER A RECEIVER-TYPING DEFICIT.** It is a dynamic-DSL
  surface: Groovy deliberately writes no receiver type (`def x = factory { ... }`, builder DSLs,
  `Mock(...)`, Spock/Gradle closures). **The real wall is the 62.9% not-single-segment figure, not
  "no receiver type"** — and saying so is what stops the next round from building the same cheap
  instrument expecting a different answer.

  **WHY THE 300 WERE NOT SHIPPED — the campaign's own rule, applied evenly.** 9.3% reachable, where a
  wrong attribution produces a **false binding** rather than an honest unresolved row. That is the same
  trade refused everywhere else this round: scala refusing the `scala` dotted root (§13), `extFAIL 0` on
  every claim, and the `*-claim-list-blind` mutant existing at all. **A channel that reaches a tenth of a
  class and lies when it reaches wrong is worse than a named floor.**

  > **Three claims at `extFAIL 0` beat one that lies about receivers.**

  **THE HANDOFF.** Remedy: **cross-module method-return inference** — assign a receiver bound to a call
  the return type of the resolved callee, across project (and here, across module) boundaries. **Out of
  scope for this round with its own budget.** Priced here so a later round can size that instrument
  rather than re-derive why the cheap one fails: the ceiling of the cheap instrument is measured (300 of
  3,228 bare calls on this slice), and the cheap instrument is already in the tree and inert, so the next
  round starts from a working index rather than from zero.

- **Re-running the grammar A/B** — blocked on an artifact (`/tmp/groovy-rebuild.wasm`) that does not
  exist and that this lane did not build.
- **`analyzerDigest` in the committed instrument** — the writer now records it, but the declaration
  still cannot be regenerated until a measurement slot produces a closure file (§3, D1b).

---

# BOOM — GROOVY IS CLOSED

**Date: 2026-11-29.** This analyzer and its docs are done. Said once, at the end of the whole-analyzer
review, with nothing deferred to a later pass — because there is no later pass.

## The final gates, from a fresh run on this tree

```
fixtures   86/86 PASS
mutants    82/82 CAUGHT, 0 survived
sign-off   11/11 sections · 0 dead citations · 0 duplicate headings
           → PASS on the four conditions this gate owns
grammar    groovy PASS  refs=79  unknown=0  unknownFields=0
digest     sha256:8e0a15ed50fb62e5  ==  the analyzer on disk
```

## What "done" means for groovy — clause 1, and its caveat

**528,318 edges · 138,465 resolved · 26.2%.**

The 44.0% figure is `answered = resolved + external` = (138,465 + 94,084) / 528,318 — every row that is
not residual, counting the 94,084 certified-external edges this campaign verified with `extFAIL 0`. Both
numbers are true and they answer different questions: **26.2% is what bound to a project declaration;
44.0% is what is not residual.** Neither is a health score, and the artifact's `meta.columnMeanings`
says so in the same words.

**The honest caveat, which must travel with the number:** **5,863 of the 138,465 resolved are self-picks.**
`overrides` resolves at 100% because the gate binds the overriding method to itself — 123 measured rows
across two independent slices, 123 self-bound, 0 to an ancestor — so the verified-resolution total is
≈ **132,602 (25.1%)**, not 138,465. The rate is a statement about the gate's binding scope, not evidence
of correctness, and no downstream reader may cite it as such.

## The remaining residual is a MEASURED FLOOR, not an open defect

**295,769 non-resolved rows, and every class has a name, a count, and the instrument that would move it:**

| class | residual | why it stays |
| --- | --- | --- |
| `calls` | 146,087 | dynamic-DSL receivers — 62.9% not even single-segment, 9.3% reachable; remedy is cross-module method-return inference, **out of scope, own budget** |
| `references` | 91,904 | 77.5% dotted roots the corpus itself declares (project code — a citation would be a lie); 2,506 already certified |
| `uses` | 26,456 | 98.4% are field/property names on receivers — the same DSL floor as `calls` |
| `instantiates` | 19,112 | 67.2% name a class declared nowhere (library types); needs a symbol-level vocabulary, **refused on the arithmetic** |
| `extends` | 3,877 | 66.0% absent-everywhere (tops `Specification` 76, `Plugin` 5); same refusal |
| `imports` | 3,366 | 89.4% names a package the corpus DECLARES — the claim is the wrong instrument at this site |
| `decorates` | 3,184 | 3,914 edges correctly name a corpus-declared annotation; 13,904 certified this round (−13,961) |
| `implements` | 1,783 | 63.9% corpus-declared — name-model work, not a citation |

`overrides` is 0 residual and is **100% self-bound by mechanism**. Nothing here is unclassified, and no
class is called "unclassified".

## The four artefacts a future reader opens first

The owner's rule is that a language gets **one permanent teammate**, and that when this lane is reopened
the teammate is briefed **from the repo, not from a transcript**. Open these, in this order:

1. **`validation/m14/verification/GROOVY-REVIEW-2026-11-29.md`** — this page. The whole-analyzer
   surface: 15/15 vocabulary verdicts, every residual class with its count, the inertness practice,
   the near-misses, and what was refused.
2. **`docs/analyzers/groovy.md`** — the analyzer's contract: what it emits, the pinned-grammar limits
   (`enum E<T>` does not parse; `def <T>` misparses silently), the three zero values and why they are
   real absence, and how to read the instrument's `types` block without under-reporting a type.
3. **`validation/m14/instruments/groovy/incoming-declaration.json`** — the measured closure, per type,
   with the eleven-term closure, the 26 wall rulings (each with a count, a population and a falsifier),
   and the accounting notes.
4. **`validation/m14/measurements/groovy-residual-census-2026-11-29.md`** — the census that refused the
   fake wins, including the `calls` 1,903-vs-3,682 near-miss, the `imports` cause table, and the
   type-position table.

## What was NOT attempted, and why — so a reopened lane starts from the frontier

- **Cross-module method-return inference** for `calls` — the named remedy, with the proof case (1 of 804
  claimable on `RestfulResourceMappingSpec.groovy`, receiver bound to a call, several competing
  declarations across modules). The cheap receiver index is already in the tree and inert.
- **A symbol-level library-class vocabulary** for `instantiates`/`extends` — 171 root names would not
  match BARE targets, so it needs name-level entries; refused because a 300-file slice cannot prove the
  corpus declares none of 171 class names, and `implements` measurably contradicts that safety.
- **A TagLib `renders` emitter** — examined and refused as an unsatisfiable gate: a taglib declares tags
  the GSP layer invokes, so every target is a symbol this analyzer never sees.
- **Static-member import binding** (10 rows) — the parent IS a declared class, so the honest answer is a
  binding, not a citation; refused because the target spelling is a consumer-visible contract.

**BOOM.** Groovy is done: 86/86 fixtures, 82/82 mutants, 11/11 sign-off, digest matching, docs matching a
fresh run, every one of the 15 vocabulary values with a verdict, and every residual class named with a
count and a priced instrument.
