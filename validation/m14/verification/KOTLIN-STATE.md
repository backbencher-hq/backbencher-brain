# KOTLIN — LANE STATE

Written 2026-12-04 on branch `main`. Everything below is re-derivable from **tracked files** alone;
every number names the artifact that carries it and the command that re-measures it. Nothing here
lives only in a chat log.

The lane's older page is `KOTLIN-REVIEW-2026-11-29.md` (the final round that landed KDJ-14 and
KD-C6). **This page is the state after the clause-6 round**, and where the two disagree this one is
current.

---

## 1. The population, and why no committed log carries it

```
BB_CORPUS_ROOT=<corpus-root>/bb_tests/repositories
admitted: 2,346 files across 8 repositories, extensions .kt and .kts, index=no
```

| repository | admitted files |
| --- | --- |
| kotlinx-coroutines | 1,082 |
| Exposed | 849 |
| flutter-packages | 398 |
| dart-http | 9 |
| sampleapp | 4 |
| graphql-java | 2 |
| elixir | 1 |
| otp | 1 |

**Measured, not assumed.** `validation/m14/measurements/kotlin-extended-types-census.json` records
`population.admitted = 2346` and its own `populationString`
(`parsed=2346/2346 admitted=2346 exts=kt,kts index=no`), and
`validation/m14/measurements/kotlin-renders-emission-census.json` is a second independent walk of the
same admission rule. Nine committed `kotlin-*` logs predate this round and **none of them is the whole
population**: five are 849-file Exposed stride samples and four are 300/1,000-file chunks. See §4.

---

## 2. Clause 6 — what was silent, and the two instruments that fixed it

Before this round the lane was **silent about all 14 syntactic kinds**: `node script/m14/kind-audit.mjs`
printed `kotlin 0 0 14`. It read `silent=14` on the sixth BOOM condition while the analyzer emitted
twelve of the fourteen kinds — the silence was in the DECLARATION, not in the analyzer, and the audit
cannot tell those two apart. That is exactly the state clause 6 exists to remove.

Two instruments were added, both measured rather than typed:

### `script/m14/kotlin-vocab-probe.ts` — the refuter's own input

Reads `getParser("kotlin").language` through the **production** parser the gate itself uses
(`incoming-gate.ts:2354-2371`) and asks, per kind, whether the vocabulary carries a candidate node.
**378 node types**, and its negative control PASSES — the scanner returns `false` for all 14 kinds
over a vocabulary constructed to contain none of the candidates, so a scanner that always answered
`true` cannot masquerade as this one.

```
kind           refutable   candidate hits
calls               true   constructor_invocation, call_expression, ...
imports             true   import, wildcard_import, import_list, ...
extends             true   inheritance_modifier
implements          true   interface
uses                true   user_type, _type_reference, ...
references          true   _identifier family (19 hits)
contains            true   _declaration, class_declaration, class_body, ...
instantiates        true   constructor, primary_constructor, ...
overrides           true   override, modifiers (25 hits)
exports             true   package, package_header
decorates           true   annotation, file_annotation, ...
renders        UNREFUTABLE   (0 of 378)
mixes_in       UNREFUTABLE   (0 of 378)
part_of             true   file, package, source_file, ...
```

**Twelve of fourteen are refutable, so twelve `notExpressible` claims are unavailable by construction.**
Only `renders` and `mixes_in` survive the vocabulary — and surviving is **UNREFUTED, never proven**,
which is the word every ruling below uses.

The input is committed as `validation/m14/measurements/kotlin-grammar-vocabulary.json` (produced by
`script/m14/tmp/kotlin-vocab-dump.ts`), so each ruling cites a file a reader can re-read.

### `script/m14/kotlin-bykind.ts` — derive `__byKind`, never type it

Reads a lane's whole-population gate log, derives the clause-6 block **from TABLE 1 only** (a gate log
carries a second per-kind table, TABLE 2, that the gate says is explicitly NOT the verdict), and
refuses on every hollow input:

| refusal | condition |
| --- | --- |
| 2 | no `population:` line · no `degraded (regex fallback):` line · fingerprint underivable |
| 3 | `degraded > 0` · `parse failures > 0` · the log declares itself a CHUNK · a stride sample · not every admitted file parsed |
| 4 | no TABLE 1 header · a kind missing from TABLE 1 · a kind appearing twice inside it |
| 5 | the run's fingerprint ≠ the lane census's · an empty grammar vocabulary |
| 6 | a kind measured 0 with no explanation · a `notExpressible` verdict the grammar vocabulary REFUTES |
| 8 | the 14 kind rows do not sum to TABLE 1's own TOTAL |

**Every refusal was fired by execution, not asserted** — a chunk log, `/dev/null`, a log edited to
`degraded: 3`, a zero with no explanation, and a planted `notExpressible` on `part_of` (8 candidate
hits) each REFUSE with the named code. **And the acceptance arm was run too**, because a guard that
refuses everything is the same failure inverted: a complete spec reaches the end and its 14 rows sum
to TABLE 1's TOTAL exactly.

**ONE REFUSAL WAS WRONG AND IS RECORDED AS WRONG, not quietly deleted from the list.** The first
version also refused any log whose population line said `stride sample)` — and that is what the gate
prints for a **whole-population** run (`incoming-gate.ts:4375`). It therefore refused the one correct
log this lane produced. It is fixed, and §4 records the defect rather than the repaired claim; the
refusal that DOES catch a partial walk is the parse count, which fails a real stride because the
corpus size then exceeds the parsed count.

`--self-check` compares this file's copy of the gate's `KIND_CANDIDATES` against the gate's source
text and fails on drift, plus a two-sided control (false on a barren vocabulary, true on one plainly
carrying three candidates).

### The zero-kind rulings

Only three kinds can measure zero here, and each says WHICH zero it is:

| kind | verdict | why |
| --- | --- | --- |
| `renders` | **produced** | Implemented at R3 and **corpus-unexercised**. The corpus is server-side/library Kotlin, so 0 `@Composable` sites and 0 `androidx.compose` imports. Proof is behavioural, not a population count. |
| `mixes_in` | **notExpressible** (UNREFUTED) | Delegation and extension functions are measured OUT of the value rather than argued out — see §3. |
| `part_of` | **produced** | The old `notExpressible` is **REFUTED by the grammar**: `file`, `package`, `source_file` and 5 more are candidates. No analyzer emits it. |

### The `renders` fixture, and its negative control

`npx tsx script/m14/run-fixtures.ts --lang kotlin` → **75 pass, 0 fail**, including both
`kotlin/composable-renders` and `kotlin/composable-renders-forward`.

**A fixture that cannot fail is not evidence**, so the defect was planted and the fixture fired:
adding `@Composable` to the fixture's plain `NotRendering` function produced

```
FAIL  kotlin/composable-renders
      - forbidden relationship present: {"type":"renders","from":"NotRendering","target":"Badge"}
        (found renders[NotRendering->Badge]@0.9)
summary: {"kotlin":{"pass":74,"fail":1}}
```

so `Screen→Header` and `Screen→Badge` are asserted by a check that can refuse.

---

## 3. Why `mixes_in` is not expressible, argued from two measurements

Kotlin's two mixin-shaped constructs are both measured **out** of the value's contract
(`src/ast/types.ts:156-162`: composing into a supertype chain where conformance is NOT declared):

- **Delegation `class A : B by impl`** — 50 `explicit_delegation` sites over the whole population
  (`validation/m14/measurements/kotlin-extended-types-census.json`), and **every one** sits under a
  `delegation_specifier` inside the class's supertype clause. The class statically conforms and the
  compiler generates the forwarding members, so conformance IS declared. That is `implements`
  territory, which is why the analyzer emits `implements` for it (KDJ-22) rather than `mixes_in`.
- **Extension functions `fun Query.sliceIt()`** — a top-level declaration whose receiver is a
  parameter. It composes nothing into a supertype chain and declares no member.

The 611 `property_delegate` sites are a third construct with no supertype chain at all (parent:
`property_declaration`), so they are not the contract's subject either.

**Consequence stated plainly.** This is an absence of a construct, not a missing emitter: there is
nothing in Kotlin for a `mixes_in` emitter to emit.

---

## 4. The measurement, and the two defects it found in my own instrument

The block landed. The run and its log are the artifact:

```
BB_CORPUS_ROOT=<corpus-root>/bb_tests/repositories \
  npx tsx script/m14/incoming-gate.ts kotlin kt,kts 0
log: validation/m14/measurements/kotlin-arm-2026-12-04/whole.log
population: 2346 parsed of 2346 (corpus has 2346 .kt,kts across 8 repos)
parse failures: 0   degraded (regex fallback): 0
TABLE 1 TOTAL: 263,861 edges
```

| kind | edges | | kind | edges |
| --- | ---: | --- | --- | ---: |
| calls | 105,208 | | overrides | 5,141 |
| references | 53,590 | | extends | 2,391 |
| contains | 34,242 | | exports | 8,064 |
| uses | 20,316 | | decorates | 9,137 |
| imports | 14,047 | | instantiates | 11,121 |
| implements | 604 | | renders / mixes_in / part_of | 0 |

The 14 rows **sum to TABLE 1's own TOTAL exactly** (263,861), the fingerprint equals the census's, and
`node script/m14/kind-audit.mjs` reads **`kotlin 13 1 0`** — silent about none.

### Two inward-facing defects, both found by running the tool on real logs

1. **The gate's two population words were backwards in my first version.** `incoming-gate.ts:4375`
   prints `(rep.isWholePopulation ? "stride sample)" : "CHUNK)")` — so **"stride sample)" labels a
   WHOLE-population run**, and "CHUNK)" labels a slice. I read the word as a warning and refused
   `stride sample)`, which **refused the one log that was correct**. A guard that refuses correct work
   is the same failure as a check that cannot fail, inverted.
2. **A one-repository slice prints the same label as the whole lane.** Measured:

   ```
   population: 849 parsed of 849 sampled (corpus has 849 .kt,kts files across 1 repos; stride sample)
   population: 2346 parsed of 2346 sampled (corpus has 2346 .kt,kts files across 8 repos; stride sample)
   ```

   Structurally identical — neither the CHUNK line nor the parse count can tell them apart, because
   the slice IS a whole population *of what it sampled*. So `--census` is now **required**, not
   optional: it is the only instrument that can distinguish a slice from the population, and without
   it the tool would have written a one-repository declaration labelled as the lane's.

### A third, in the declaration's own shape

The falsifier must live **inside** `expressibility`, not beside it. Written as a sibling, both
readers rejected it in their own words — the gate with `declared NOT EXPRESSIBLE with NO RUN
FALSIFIER`, the audit with `mixes_in!NOFALSIFIER`. **The shape is the contract**: a correct sentence
in the wrong field is an absent sentence. It is now written both ways so neither reader can miss it.

---

## 5. What remains

- **Clause 1 still FAILS** — 112,397 of 263,861 edges resolve. That is the lane's real remaining work
  and it is a *resolution* question, not a clause-6 one. The declared `types` block is a **pre-fix
  reading** (2026-10-26, before KDJ-14/KD-C6/KDJ-22/the `decorates` emitter); it now carries
  `types._about` saying so, because `types.decorates` reads 0 there while the analyzer emits 9,137.
- **One stale artifact reference, recorded rather than quietly fixed.** The declaration's
  `resolution_caveats.rendersCorpusUnexercised` cites
  `validation/m14/measurements/kotlin-renders-emission-census.json`, and **that file is not on disk**
  (measured 2026-12-04). The claim it supported — 0 rendered rows — is now re-measured directly by
  the arm log's `renders` row, and the fixture proof in §2 stands independently.

---

## 6. What this page does NOT claim

- It does not claim `mixes_in` is **proven** inexpressible. It is **UNREFUTED** by a 378-node
  vocabulary, which is a different and weaker statement. The gate's own clause-6 line says
  "UNREFUTED", never "proven".
- It does not claim the counts are *correct*, only that they ARE the measurement: they are derived
  from TABLE 1 by a tool that refuses a chunk, a partial walk, a degraded run, a missing kind, a
  fingerprint that disagrees with the census, an unexplained zero, a refuted `notExpressible`, and a
  partition that does not sum.
- It does not claim a zero count for `renders` means the construct is absent from the language. It
  means the corpus never exercises it; the fixture is the proof that the emission works.
