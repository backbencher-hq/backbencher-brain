# SCALA — LANE STATE

Written 2026-12-04 on branch `main`. Everything below is re-derivable from **tracked files** alone;
every number names the artifact that carries it and the command that re-measures it. Nothing here
lives only in a chat log.

**This page exists because the lane had no STATE page and instead had a page headed "BOOM — scala is
closed".** A heading is not a state. This is the state.

---

## 1. The population moved, and the declared fingerprint is unreproducible

```
BB_CORPUS_ROOT=<corpus-root>/bb_tests/repositories   (199 entries)
admitted: 19,345 files across 3 repositories
          scala3 18,616 · cats-effect 462 · gql-sangria 267
extensions: .scala, .sc, .sbt      index: no (the per-file population)
```

| | files | repos | fingerprint |
|---|---|---|---|
| as declared 2026-10-23 | 19,347 | 4 | `parsed=19347/19347 admitted=19347 exts=scala,sc,sbt index=no` |
| **reproducible now** | **19,345** | **3** | `parsed=19345/19345 admitted=19345 exts=scala,sc,sbt index=no` |

**The `pixie` repository is gone from `BB_CORPUS_ROOT`**, and its 2 files are the whole delta. The
declared 19,347 fingerprint cannot be produced on this box, and clause 3 compares a ruling's
`population` against the run's fingerprint — so any ruling quoting 19347 is refused by name. The
declaration's `meta.populationDrift20261204` records this; **every ruling in the file now carries the
19,345 fingerprint.**

⚠ **`exts=` IS ORDER-SENSITIVE in the fingerprint.** `'scala,sbt,sc'` and `'scala,sc,sbt'` are two
different strings, so a run invoked with the wrong order cannot match a ruling even over the same
files. The declared order is `scala,sc,sbt`.

---

## 2. The six conditions

| # | condition | state | evidence |
|---|---|---|---|
| 1 | every edge resolves, or carries a claim the project verifies | **FAIL** | 456,914 ambiguous/unresolved of 1,096,088 edges (618,520 resolved, 56.4%) |
| 2 | no covered claim is REFUTED | **ok** | `extFAIL` 0 · `bindFAIL` 0 · `causeFAIL` 0 |
| 3 | every ambiguous/unresolved edge ruled over the same population | **ok** | 13 rulings cover **456,914 of 456,914** |
| 4 | `extFAIL`/`bindFAIL`/`causeFAIL` = 0 | **ok** | same run |
| 5 | a fresh reader re-derives state from tracked files | **ok** | this page + the instrument + the logs |
| 6 | all 14 syntactic kinds answered for | **ok** | 14 produced (12 non-zero, 2 measured zero), 0 silent |

**Clause 1 fails and is not claimed.** Pricing the residual answers clause 3's question, not clause
1's: the edges are still ambiguous.

---

## 3. The measurement, and the runner that cannot make it

```
export BB_CORPUS_ROOT=<corpus-root>/bb_tests/repositories
npx tsx script/m14/incoming-gate.ts scala 'scala,sc,sbt' 0
```

Two whole-population runs, **byte-identical** (md5 `b87983a749dcf3b4568cfc9ed4828234`), both
`degraded 0`, `parse failures 0`:
`validation/m14/measurements/scala-r4/gate1.txt` · `gate2.txt`.
Analyzer digest `sha256:d314224c9f1542a3`.

⚠ **`script/m14/chunked-incoming.cjs` CANNOT MEASURE THIS LANE at its default `--width 4000`.** It
slices scala3 into five 4,000-file chunks, and `--offset` shrinks the project-scoped key space each
slice is classified against. Measured on cats-effect, whole vs three slices:

| | edges | resolved | collRes |
|---|---|---|---|
| whole | 54,933 | **27,208** | 7,929 |
| 3 slices summed | 54,933 | **27,682** | 7,643 |

The edge count is invariant; **the resolution is not.** Clause 6 is unaffected (kinds sum the same) —
clause 3 and every rate are not. One process, or nothing.

---

## 4. Clause 6 — all 14 kinds

| kind | edges | | kind | edges |
|---|---|---|---|---|
| references | 322,249 | | instantiates | 77,580 |
| calls | 247,710 | | exports | 57,636 |
| contains | 236,819 | | overrides | 15,601 |
| uses | 64,394 | | decorates | 13,891 |
| imports | 31,614 | | mixes_in | 5,742 |
| extends | 22,281 | | **renders** | **0** |
| implements | 571 | | **part_of** | **0** |

Ruled in `validation/m14/instruments/scala/incoming-declaration.json` → `causeRulings.__byKind`.

**Both zeros are MISSING EMITTERS, and the grammar refuter refutes any other reading.** Scala's
433-node vocabulary carries 10 candidates for `renders` and 12 for `part_of`; and
`grep -c 'RelationshipType.Renders\|RelationshipType.PartOf' src/ast/real-scala-analyzer.ts` returns
**0** — no emission site exists. Both are ruled `produced`, measured zero.

**The substance arguments are true and answer a different question.** `renders`: scala's XML literals
are markup names in expressions, not references to component declarations, and the 4 `toHTML`
declarations live in one file and build DOM elements. `part_of`: the fleet's `PartOf` names another
unit AS A PART with a mandatory `metadata.partRole` (`types.ts:162-190`); the rust precedent
`L-2026-10-21-06` put module composition in **ownership**, and a Scala `package` clause is ownership.
Both say *the shape has no referent here* — not *scala cannot express it*.

⚠ **`mixes_in` (5,742) and `implements` (571) both carry real counts.** Trait linearization and
self-types are expressible in Scala, so a zero on either would have been a real defect. Only the two
above are zero.

---

## 5. Clause 3 — the residual, priced

Instrument: `script/m14/scala-residual-partition.ts` (TRACKED — its predecessor was untracked
scratch, which is why round 3's numbers were unreproducible). Input: the gate's own `--dump`
(477,568 rows, **0 BOUND markers**).

| cause | edges | % |
|---|---|---|
| `companionObjectPair` | 189,326 | 41.44 |
| `nameCollisionAcrossFiles` | 130,902 | 28.65 |
| `dottedNotDeclared` | 50,994 | 11.16 |
| `typeParameterShadow` | 25,840 | 5.66 |
| `memberLeafOrLocal` | 22,737 | 4.98 |
| `bareTypeNotDeclared` | 21,474 | 4.70 |
| `annotationNameCollisionWithProjectDeclaration` | 10,154 | 2.22 |
| `overloadInOneFile` | 4,335 | 0.95 |
| `annotationExternalToProject` | 1,132 | 0.25 |
| `kindProjectorPlaceholder` | 20 | 0.004 |
| **SUM** | **456,914** | **100** |

**The partition closes EXACTLY, and closure is not completeness.** A *truncated* dump also closes
perfectly over the rows it contains — that is why the instrument reports `dumpTruncated` separately,
and this run reads `false`.

★ **Round 3 labelled the `decorates` rows wrongly.** It called all 11,286 `externalAnnotation`,
including the 10,154 the same dump records as `ambBoth`/`ambDeclOnly`. **An ambiguous row is one the
project demonstrably declares two or more times**, so "external" contradicted the column it came
from; the compiler sources declare `Test`, `inline`, `deprecated`, `tailrec` themselves.

---

## 6. The negative controls

`validation/m14/measurements/scala-r4/controls.txt` — five, by execution. Two of my own attempts at
the class-disjointness control were the defect they were meant to catch:

1. pooled names **across repos** — a name declared once in cats-effect and twice in scala3
   legitimately lands in scala3's collision class;
2. counted `files.size===1 && kinds.size===1` as singly-declared while **the gate counts
   DECLARATIONS** (two `def options` in one file is `n=2`);
3. the corrected version then reported **"0 checked, 0 failures"** — it filtered on a field that did
   not exist and silently verified nothing.

**A check that cannot fail is not evidence, and a population of 0 is how it hides.** It now reads
**61,315 checked, 0 bad**.

---

## 7. What is open

| open item | price | instrument it would need |
|---|---|---|
| 189,326 companion-object collisions | product: `_res_name` counts by name and strategy 2 binds only `cnt = 1` (`parallel-indexer.ts:6717`/`:6879`/`:6998`) | a receiver/owner identity channel that dedupes a class+companion pair BEFORE counting — product code, not a lane patch |
| 130,902 cross-file collisions + 22,737 member leaves | the receiver's INFERRED type | a type-checker; an AST cannot supply it. Groovy's equivalent proof case was 1 of 804 rows claimable |
| **`renders` and `part_of` emitters** | **no lane work done** | an emitter each. `part_of` additionally needs the fleet to decide whether packages are parts — the rust precedent says no |
| 10,154 annotation/declaration collisions | genuinely ambiguous in a compiler checkout | nothing; the name is overloaded by design |

**Clause 1 is the honest headline: 56.4% resolved.** The residual is priced, which is clause 3; it is
not resolved, which is clause 1.
