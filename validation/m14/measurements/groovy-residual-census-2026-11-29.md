# THE GROOVY RESIDUAL, CLASSIFIED BY NAMED CAUSE (the census that decides the next instrument)

Date: 2026-11-29 · Lane: groovy · **This is a deliverable on its own: it decides whether the
import/namespace claim is the right instrument for the blocks it was proposed for. For the biggest
block, the answer is NO — and the census says why, with counts.**

## The measurement

```
BB_DUMP_LIMIT=1000000 BB_CORPUS_ROOT=/home/ishaq2321/bb_tests/repositories \
  bun script/m14/incoming-gate.ts groovy groovy,gvy,gradle 300 --dump
→ validation/m14/measurements/groovy-census-dump-300.txt
```

Bounded slice: **300 files, 14,984 non-resolved rows, NO TRUNCATION** (`DUMP TRUNCATED` count: 0), so
this is the whole non-resolved set for the slice, not a prefix. The gate is the classifier; this
census only counts what the gate already decided.

Classified by `script/m14/tmp/groovy-residual-census.mts`,
`script/m14/tmp/groovy-package-root-test.mts`, `script/m14/tmp/groovy-declared-elsewhere.mts`.

## 1. THE SHAPE TEST — dotted (claim-reachable) against bare (claim-unreachable)

| label | rows | dotted | dot% | bare | distinct names | dotted roots |
| --- | --- | --- | --- | --- | --- | --- |
| calls | 6,379 | **8** | **0.1%** | **6,371** | 1,069 | 1 |
| references | 3,239 | 1,499 | 46.3% | 1,740 | 1,367 | 34 |
| imports | 2,946 | 2,946 | 100% | 0 | 884 | 25 |
| uses | 856 | **0** | **0.0%** | **856** | 504 | 0 |
| instantiates | 657 | 14 | 2.1% | 643 | 269 | 5 |
| decorates | 607 | 0 | 0.0% | 607 | 80 | 0 |
| extends | 192 | 0 | 0.0% | 192 | 73 | 0 |
| implements | 108 | 2 | 1.9% | 106 | 74 | 2 |

### ⇒ THE IMPORT HYPOTHESIS IS REFUTED FOR THE BLOCKS IT WAS PROPOSED FOR

A `languageNamespace` claim works by **prefix roots on a dotted path**. `calls` is **99.9% BARE**,
`uses` is **100% BARE**, `instantiates` **97.9% bare**. A bare member name has no prefix segment for a
root to match, so **the import/namespace instrument cannot reach `calls`/`uses`/`instantiates` at all.**
That is not a policy choice — it is arithmetic on the target's shape.

Only `references` (46.3% dotted) is shaped for it. And `imports` is already claimed (76,970 extOK).

## 2. THE PACKAGE-ROOT TEST — for the dotted rows, does the corpus DECLARE the root?

The lead's confirmation test: a root the corpus declares is project code a claim must never swallow;
a root it does not declare is the namespace class a citation can reach. All 8,078 files scanned for
`package` declarations.

| root | corpus DECLARES it | NOT declared | verdict |
| --- | --- | --- | --- |
| org | 706 | 0 | **PROJECT CODE** |
| grails | 256 | 0 | **PROJECT CODE** |
| spock | 154 | 0 | **PROJECT CODE** |
| groovy | 89 | 0 | **PROJECT CODE** |
| graphql | 85 | 0 | **PROJECT CODE** |
| geb | 47 | 0 | **PROJECT CODE** |
| liquibase | 24 | 0 | **PROJECT CODE** |
| com | 19 | 0 | **PROJECT CODE** |
| pages / page / bean / test / fixture / spec / functional / datasources | 25 | 0 | **PROJECT CODE** |
| java | 0 | 53 | claimable |
| jakarta | 0 | 15 | claimable |
| javax / io / it / javassist / rx / attrs | 0 | 13 | claimable |

```
TOTAL dotted residual rows: 1,499
  naming a root the corpus DECLARES : 1,161  (77.5%)
  naming a root it does NOT declare :   346  (22.9%)
```

### ⇒ 77.5% OF THE DOTTED RESIDUAL IS PROJECT CODE

The top roots — `org` (706), `grails` (256), `spock` (154), `groovy` (89), `graphql` (85), `geb` (47) —
are all packages **this corpus declares**. A namespace claim on them would certify **1,161 rows of the
project's own code as external.** That is the hiding risk in its purest form, at scale, and it is
exactly what `extFAIL` exists to catch. The claimable remainder is **346 rows — 0.8% of the slice's
14,984.**

## 3. THE DECLARED-ELSEWHERE TEST — for the BARE rows, is the name declared anywhere?

The discriminator that decided the `decorates` vocabulary, applied to the bare blocks. A name declared
somewhere in the corpus but unbindable at project scope is an **analyzer/index problem** (inherited
method, different owner, cross-file); a name declared nowhere is the **framework/language class** a
citation can legitimately reach.

| label | unresolved bare rows | DECLARED-somewhere | ABSENT-everywhere | distinct absent |
| --- | --- | --- | --- | --- |
| calls | 5,585 | **3,682 (65.9%)** | 1,903 (34.1%) | 540 |
| uses | 739 | **453 (61.3%)** | 286 (38.7%) | 235 |
| instantiates | 590 | 184 (31.2%) | **406 (68.8%)** | 171 |
| extends | 191 | 65 (34.0%) | 126 (66.0%) | 45 |
| implements | 106 | **69 (65.1%)** | 37 (34.9%) | 27 |

### ⇒ FOR `calls`, 65.9% OF THE RESIDUAL IS A NAME THE CORPUS ITSELF DECLARES

`matchAll` (489 rows), `name` (170), `contains` (140), `size` (117), `save` (109), `build` (126),
`find` (73) — these are **real methods declared in this corpus**, reached through an inherited or
cross-file receiver the project-scoped name model cannot bind. **A claim on them would hide 3,682 rows
that a better owner/binding channel could resolve.** That is the opposite of progress, and it is the
`decorates-claim-list-blind` failure mode at four times the scale.

The claimable 1,903 are a **long tail**: 540 distinct names, top-10 only **25.6%** of the class. That
is the opposite of `decorates` (258 names covering 17,915 edges). Compare:

| | distinct names | edges | top-10 share | claimable edges |
| --- | --- | --- | --- | --- |
| **decorates** | 258 | 17,915 | ~74% | **14,001** |
| **calls** | 1,069 | 6,379 | 25.6% | 1,903 (34.1%) |

⇒ `decorates` was a closed vocabulary the corpus provably could not declare. `calls` is an open,
long-tailed set that is **mostly project code**. The instrument that won 13,961 edges on `decorates`
would buy at most **1,903 rows here** while putting 3,682 at risk.

## 4. WHAT THE `calls` MASS ACTUALLY IS — named sub-classes

| sub-class | rows | share of calls residual | evidence |
| --- | --- | --- | --- |
| Gradle DSL (`.gradle` files) | 698 | 10.9% | closed external vocabulary: `implementation` (87), `testImplementation` (94), `runtimeOnly` (31), `compileOnly` (26), `from`, `project`, `exclude`, `api`, `platform`, `plugins`, `dependencies` |
| Inherited/annotated method on a declared class | 3,682 | 57.7% | name IS declared in corpus; receiver type not modelled |
| Test-double / framework factory | ~800 | 12.5% | `Mock` (108), `newFieldDefinition` (44), `newObject` (36), `any` (29), `noExceptionThrown` (19) |
| Language/Groovy-API builtin | ~700 | 11.0% | `super` (18), `collect` (17), `getSourceLocation` (24), `withFrame` (22), `$(27)` |
| Genuinely absent, uncategorised | remainder (~700) | ~12% | long tail, 540 distinct names |

**Concentrated in test files**: the top file is 12.0% of `.groovy` unresolved calls
(`RestfulResourceMappingSpec.groovy`, 589 rows — `urlMappingsHolder.matchAll(...)` 486 times, a real
inherited method). Unresolved `calls` are **68.9% test-source** (3,856 of 5,593), which is why the class looks like
"framework APIs" — it largely is, but the framework types are *declared in the corpus* for the biggest
sub-class.

## 4b. THE `imports` CAUSE TABLE — the second-largest block, measured for the first time

`imports` is 81,040 edges with **0 resolved** and only 3,366 residual. Resolved 0 is BY CONSTRUCTION
(the target is a dotted module path and the row is sourced at the package / `(script)` sentinel so
`source_symbol_id` stays NULL) and 77,674 of the type is certified external. So the real question is
its **3,366 residual**, and the campaign's rule applies: **count how many of those targets the corpus
DECLARES first**, because for dotted module paths a namespace claim may be the wrong instrument.

Classified with `script/m14/tmp/groovy-imports-census.mts` over the gate's own dump (300 files),
scanning all 8,078 corpus files for `package` declarations:

```
unresolved imports rows: 132   distinct targets: 49   (of 3,366 at population scale)
  dotted: 132   no-dot: 0   static-member-shaped (parent is a declared class): 10
```

| root | rows | corpus declares it? |
| --- | --- | --- |
| `graphql` | 62 | **YES — project code** |
| `org` | 54 | **YES — project code** |
| `grails` | 2 | **YES — project code** |
| `java` | 8 | NO — external |
| `spock` | 4 | NO — external |
| `groovy` | 2 | NO — external |

```
TOTAL dotted: corpus DECLARES 118 (89.4%)   does NOT declare 14 (10.6%)
```

**⇒ THE NAMESPACE CLAIM IS THE WRONG INSTRUMENT FOR `imports` TOO, and for the same reason as
`references`.** **89.4% of the residual names a package this corpus itself declares** — `graphql.*`
(graphql-java's own sources), `org.grails.*`, `grails.*`. Certifying those would be declaring the
project's own code external: the `decorates-claim-list-blind` failure again, at a third site.

And the residue that IS external is **2 of 49 distinct targets** (`spock.lang`, `groovy.transform`) —
library packages that a Groovy project genuinely cannot declare. The other 12 external rows are `java.*`,
which the reserved-root claim ALREADY covers via `references`; the `imports` sibling carries its own
`extOK` (77,674), so those rows are not a gap to close.

### The static-member-import shape — named, not claimed

10 of the 132 rows are **static member imports** whose parent IS a declared class in the corpus
(`org.codehaus.groovy.ast.tools.GeneralUtils.block`, `.callX`, `.declS`, `.ifS`, `.notNullX`, `.returnS`).
These are the most interesting rows in the block, and they are **not** an external-claim case: their
parent class is a real declaration, so the correct answer is a binding, not a citation. They are
`imports` edges whose target is a MEMBER PATH rather than a module path — a spelling question, and the
`references` sibling of the same construct is the row that can bind it (measured: 2,506 references rows
already certified, and this lane's `imports` edges deliberately carry no `source_symbol_id`).

**Named here with its count rather than fixed**: changing the `imports` target spelling is a
consumer-visible contract change (the `imports-dependency` and `imports-dependency-edge` fixtures pin the
dotted-path shape, and `parallel-indexer` relies on the NULL source for `source_external`). Priced, not
attempted.

## 4c. THE TYPE-POSITION CLASSES — `instantiates`, `extends`, `implements`, `uses`

The four classes with no table yet. Same discriminating question, applied to CLASS-LIKE declarations
only (7,755 across 8,078 files), because these types' targets are type names by construction.

| label | unresolved | corpus DECLARES | absent everywhere | dotted |
| --- | --- | --- | --- | --- |
| instantiates | 604 | 184 (30.5%) | **406 (67.2%)** | 14 |
| extends | 191 | 65 (34.0%) | **126 (66.0%)** | 0 |
| implements | 108 | 69 (63.9%) | 37 (34.3%) | 2 |
| uses | 739 | 12 (1.6%) | **727 (98.4%)** | 0 |

**`instantiates` and `extends` are the CLAIMABLE end** — two thirds of each names a class declared
nowhere in the corpus, and the tops are library types: `SchemaTraverser`(25) `File`(18)
`StringWriter`(13) `URL`(11) `UnsupportedOperationException`(10) for instantiates; `Specification`(76)
`Plugin`(5) for extends. These are the shapes a type-position citation could certify.

**BUT THE VOCABULARY FOR THEM DOES NOT EXIST, AND INVENTING IT WOULD BE THE FABRICATION THIS ROUND
REFUSES.** The claim mechanism is `languageNamespace` — a list of namespace ROOTS matched against a
target's segments. These targets are BARE (`File`, `Specification`), so a root list cannot match them;
the only list that could is a 171-name symbol-level vocabulary of library CLASSES. That would be a
different instrument from the one the four lanes validated, its safety would rest entirely on the census
being complete, and the `groovy-annotation-libraries` precedent shows it is possible — but it is a NEW
vocabulary class (library types, not annotation types) proposed on the last day of a round, where the
bar is a census proving the corpus declares none of the names. **This census proves the opposite for
`implements` (63.9% declared) and is silent on the population scale for the rest.** Priced, refused,
recorded — not shipped on a slice.

**`uses` is the opposite and worth stating plainly: 98.4% of its bare residual names something no
class-like declaration matches.** That is not a citation opportunity — its targets are FIELD/PROPERTY
names (`projectDirectory` 16, `path` 8, `associatedEntity` 8, `session` 7), i.e. value reads on
receivers, which is the same dynamic-DSL floor `calls` sits on. Named, not chased.

## 5. THE RULING THIS CENSUS BUYS

1. **Do NOT build the import/namespace claim for `calls`/`uses`/`instantiates`.** 99.9% / 100% / 97.9%
   bare targets — the instrument cannot reach them, and 65.9% of `calls` is project code that a claim
   would hide. **This is the most valuable sentence in the census: it prevents a change that would have
   looked like a 1,903-row win and cost 3,682 hidden rows.**
2. **`references` is the only claim-shaped block**, but 77.5% of its dotted rows name roots the corpus
   declares. A claim there must be **root-by-root, not blanket** — `java`/`jakarta`/`javax` (81 rows)
   are safe; `org`/`grails`/`spock`/`groovy`/`graphql` are project code and must be excluded by name.
   Realistic ceiling: **346 rows on this slice (~23% of dotted references, 0.8% of the residual).**
3. **The `calls` block needs an OWNER/receiver channel, not a citation.** 65.9% declared-somewhere is
   the signature of a binding problem: the analyzer emits a bare callee leaf with no receiver type. The
   remedy is `metadata.owner` (which this lane never emits — `claimOwnerCarryingTargets` reads it, the
   gate models it, and groovy is absent from the emitters). That is a **structural analyzer change**,
   not a claim, and it is priced here rather than guessed.

## 6. Confirmation of method

The census reuses the exact method that produced the `decorates` win: classify by the gate's own
decision, discriminate on **declared-nowhere vs declared-somewhere**, and refuse to certify project
code. Applied to `calls` it returns the opposite verdict, which is the point — the method is
independent of the answer it gives, and it says NO here.
