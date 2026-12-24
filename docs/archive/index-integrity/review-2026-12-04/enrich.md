# ENRICHMENT REVIEW — does `context` answer "why"?

REVIEW DATE: 2026-12-04 · LANE: enrich · INDEX: read-only, `file:<corpus-root>/.bb/projects/1d3d57103be91b8f9716d70199fe28a3f39245d9/brain.db?mode=ro&immutable=1`
SCOPE: relationship enrichment (`context`), `confidence`, `metadata`, `pattern`, and the owner-named TAINTS.
STATUS: complete

## 1. VERDICT (5 lines)

1. **The "why" is not real.** `context` is a deterministic template over 15
   stored inputs, not a per-edge reason: 526,961 populated rows produce
   **1,237 sentences**, and **0 groups** exist where one input tuple yields two
   sentences (`HAVING COUNT(DISTINCT context)>1` → 0).
2. **The coverage number is real but measures the wrong thing.** 67.9% is
   exactly the set of rows whose SOURCE symbol resolved (`source_symbol_id IS
   NOT NULL` ⟺ `context IS NOT NULL`, diff 0); the other 32.1% were never
   considered by the pass.
3. **`confidence` is not a measurement either.** 9 distinct values, 60.1% on one
   literal `0.9` written by analyzer emitters, and the column default is `1.0`
   via `rel.confidence || 1.0`; no consumer filters or ranks on it.
4. **Taints are a disclosure defect, not a producer defect.** The default
   pipeline writes `brain_security_flow` (57 real leads, 4 rules, 35 files, 0
   under `src/`); `brain_taint_flow` is an archived, empty, documented rollback
   path — but `bb_security` still composes its coverage note from the archive.
5. **Recommendation: keep the table, fix the disclosure, and stop selling
   `context` as a reason.** The column should be renamed/treated as a rendered
   description, or the pass should be replaced by something that reads the
   analyzer's edge-identifying facts.

## 2. ENRICHMENT FIELD CENSUS

Population: **brain_relationship = 775,926 rows**, one project
(`1d3d57103be91b8f9716d70199fe28a3f39245d9`). All counts are whole-population
`COUNT(*)`/`COUNT(DISTINCT ...)`, not samples.

### 2.1 Columns

| column | filled (non-NULL) | fill % | distinct | top-5 values |
|---|---:|---:|---:|---|
| `context` | 526,961 | 67.9% | **1,237** | unresolved/contains 117,818 · unresolved/calls/consumer 81,796 · unresolved/calls/i13/consumer 76,446 · unresolved/calls/r1/consumer 50,753 · unresolved/uses/consumer 30,748 |
| `confidence` | 775,926 | 100% | **9** | `0.9` 466,342 (60.1%) · `1.0` 205,416 (26.5%) · `0.8` 34,511 · `0.85` 32,934 · `0.95` 29,567 · then `0.6` 6,741 · `0.7` 344 · `0.5` 65 · `0.75` 6 |
| `metadata` | 775,926 | 100% | 603,743 | free-form JSON; 24 keys carry >1,000 rows (see §5) |
| `is_cross_language` | 775,926 (0/1) | 100% | 2 | `1` → **20 rows only** (0.0026%) |
| `bridge_mechanism` | 20 | 0.0026% | 5 | subprocess 14 · import-path 2 · http-contract 2 · generated-code 1 · ffi 1 |
| `is_cross_file` | 775,926 (default 0) | 100% | 2 | `1` → 50,811 (6.5%) |
| `line_number` | 775,908 | 99.998% | 17,057 | per-file line of the call site; 18 rows NULL |
| `target_basis` (generated) | 775,926 | 100% | 3 | `unresolved` 495,658 · `symbol` 192,811 · `external` 87,457 |
| `evidence_class` (generated = `metadata.evidenceClass`) | 678,229 (NULL on 97,697) | 87.4% | 9 | `usage_contextual` 509,888 · NULL 97,697 · `structural` 74,107 · `reference_qualified` 60,554 · `import_based` 33,235 · `inferred` 426 · `declared_type` 13 · `declared_in_file` 3 · `reference` 2 · `call` 1 |
| `source_symbol_id` | 526,961 | 67.9% | — | **exactly the `context`-non-NULL set** (diff 0 both directions, see §3.4) |
| `target_symbol_id` | 192,811 | 24.8% | — | resolved in-project target |
| `source_external` | 248,965 | 32.1% | — | file-level/attributed source |
| `target_external` | 775,926 | 100% | — | always set; the name the analyzer wrote |

### 2.2 Per relationship-type census

| type | rows | ctx non-NULL | ctx % | target resolved | source resolved |
|---|---:|---:|---:|---:|---:|
| calls | 457,302 | 265,514 | 58.1% | 78,678 | 265,514 |
| contains | 153,733 | 153,569 | 99.9% | 35,677 | 153,569 |
| references | 64,545 | 55,941 | 86.7% | 40,685 | 55,941 |
| uses | 56,461 | 49,015 | 86.8% | 18,908 | 49,015 |
| **imports** | **32,994** | **91** | **0.3%** | 9,790 | 91 |
| exports | 6,246 | 144 | 2.3% | 6,167 | 144 |
| instantiates | 4,412 | 2,458 | 55.7% | 2,733 | 2,458 |
| implements | 82 | 82 | 100% | 78 | 82 |
| extends | 81 | 81 | 100% | 40 | 81 |
| overrides | 50 | 50 | 100% | 48 | 50 |
| decorates | 10 | 9 | 90% | 1 | 9 |
| mixes_in | 5 | 5 | 100% | 3 | 5 |
| part_of | 3 | 0 | 0% | 1 | 0 |
| renders | 2 | 2 | 100% | 2 | 2 |

Two things fall out of this table and both matter:

1. **`context` is a property of the SOURCE-resolved rows, not of the edge.**
   `source_symbol_id IS NOT NULL` ⟺ `context IS NOT NULL` over all 775,926 rows
   (0 rows in either asymmetric direction). The enrichment pass INNER JOINs
   `brain_symbol` on the source, so the 248,965 rows whose source did not
   resolve are skipped entirely — they cannot get a "why" no matter what the
   edge means.
2. **`imports` — the edge type a reader most needs a reason for — is 0.3%.**
   32,994 import edges carry 91 sentences. A "why" layer that skips imports is
   not answering the question the product claims to answer.

## 3. IS `context` A "WHY"?

**Answer: no. `context` is a deterministic rendering of facts already stored in
`metadata`, and it adds no edge-specific information.**

### 3.1 The template test — the mechanism

`inferContext()` (`src/brain/brain-relationship-enrichment.ts:1230-1329`) builds
one sentence from 15 inputs. Every input is either a column on the row or an
enrichment key the same pass just wrote. It never sees the relationship's
endpoints as *content*: the names are deliberately excluded (comment at
`:1317-1329`, "THE NAMES ARE NOT IN THE SENTENCE").

**Measured determinism.** Group the 526,961 context-bearing rows by the COMPLETE
input tuple — `relationship_type`, the target's symbol kind, `target_basis`,
`metadata.bindingBasis`, `metadata.layerFlow`, `metadata.frequency`,
`metadata.pattern`, `metadata.role`, `is_cross_file`, `is_cross_language`,
`bridge_mechanism`, `metadata.isTestCode`, `isGeneratedCode`,
`isFrameworkContract`, `isDependencyInjection`:

```
WITH g AS (SELECT ...15 inputs..., COUNT(*) n, COUNT(DISTINCT context) c
           FROM brain_relationship WHERE context IS NOT NULL GROUP BY 1..15
           HAVING c>1) SELECT COUNT(*), SUM(n) FROM g;
-- groups_ambig = 0
```

**Zero groups with more than one sentence.** Over 526,961 rows and 1,237 distinct
sentences the tuple is a perfect determinant: 1,237 = the number of distinct
input tuples that occurred. The column is a pure function of stored fields.

**Every clause has a backing column, with zero exceptions:**

| clause | backing | rows where clause present but key absent |
|---|---|---:|
| `<rt> of a <kind>` | `relationship_type` + joined `brain_symbol.symbol_type` | 0 |
| `bound by <basis>` | `metadata.bindingBasis` | **0** (166,209 rows) |
| `src→tgt` | `metadata.layerFlow` | **0** (127,544 rows) |
| `N referring rows of this type` | `metadata.frequency` | **0** |
| `<pattern> shape` / `<role> role` | `metadata.pattern` / `metadata.role` | 0 / 0 |
| `across files` | `is_cross_file` | **0** both directions |
| `test code` | `metadata.isTestCode` | **0** |
| `cross-language via <m>` | `is_cross_language` + `bridge_mechanism` | 0 |

So a reader who opens `context` and then opens `metadata` sees the same facts
twice, in two spellings. The column is a **rendering**, not a measurement.

### 3.2 What 15 random rows actually teach a reader

Deterministic sample (`rowid IN (1001, 50003, 99001, ...)`, 15 of the 526,961):

```
contains | contains of an unresolved external name                                 | 1.0 | TGT-null
contains | contains of an unresolved external name                                 | 1.0 | TGT-null
calls    | calls of an unresolved external name, bound by i13-ranked, consumer role  | 0.9 | TGT-null
uses     | uses of an unresolved external name, consumer role                        | 0.85| TGT-null
calls    | calls of an unresolved external name, bound by i13-ranked, consumer role  | 0.9 | TGT-null
uses     | uses of an unresolved external name, consumer role                        | 0.85| TGT-null
calls    | calls of an unresolved external name, bound by i13-ranked, consumer role  | 0.9 | TGT-null
calls    | calls of an unresolved external name, consumer role                       | 0.9 | TGT-null
calls    | calls of a function, core→core, 2 referring rows of this type, consumer role | 0.9 | TGT-set
contains | contains of a property, core→core, 1 referring row of this type          | 1.0 | TGT-set
contains | contains of an unresolved external name                                 | 1.0 | TGT-null
calls    | calls of an unresolved external name, bound by i13-ranked, consumer role  | 0.9 | TGT-null
```

What the reader learns beyond the other columns: **nothing that is not already
in a column.** The identity of the caller and the callee — the only two facts
that would answer "why does THIS edge exist" — are absent. Two different call
sites into two different symbols, in two different languages, receive the same
sentence if they share a binding basis.

Compare what a real answer would contain: the calling expression, the argument
that led to the sink, the call site line. `metadata.callSiteStartIndex` (446,181
rows) and `metadata.calleeExpression` (451,559 rows) already hold more
edge-specific truth than `context` does — and they are the analyzer's writes, not
this pass's.

### 3.3 The ONE real contradiction (not the one that was refuted)

The refuted hypothesis was "claims `unresolved` on rows later bound"; that is
genuinely 0. The surviving contradiction is a **vocabulary** one:

```
SELECT COUNT(*) FROM brain_relationship
 WHERE target_basis='external' AND context LIKE '%unresolved%';
-- 37,664   (all 37,664 carry metadata.isExternalTarget = 1)
```

`target_basis='external'` is the generated column's own declaration that the
target IS a known external (a named third-party symbol), and `isExternalTarget=1`
says the same. `inferContext` narrates every non-resolved target as "an
unresolved external name" (`:1276`) regardless. So 37,664 edges that the schema
positively classifies as *external/resolved-to-a-known-name* are narrated to the
user as *unresolved*. The head clause only has two branches: resolved → kind,
else → "unresolved external name". The `external` middle case that
`target_basis` distinguishes does not exist in the sentence vocabulary.

Severity: the sentence contradicts a column on the same row, and "unresolved"
reads to a user as "we could not figure this out" when the index knows exactly
what it is.

### 3.4 Why 248,965 rows have no `context` at all

`source_symbol_id IS NOT NULL` ⟺ `context IS NOT NULL`, **diff 0 in both
directions** over all 775,926 rows. The pass selects rows with an
`INNER JOIN brain_symbol` on the source, so any row whose source symbol was not
resolved is never considered. Coverage is therefore a property of the *source
resolution*, not of whether a reason exists to state.

### 3.5 Writer locations

| file:line | what it writes |
|---|---|
| `src/brain/brain-relationship-enrichment.ts:398` | the ONLY `UPDATE brain_relationship SET metadata = ?, context = ?` |
| `...:1230-1329` | `inferContext()` — the whole sentence |
| `...:1272` | `` `${rt} of a ${kind}` `` — resolved-target head |
| `...:1276` | `` `${rt} of an unresolved external name` `` — the branch that over-claims (see 3.3) |
| `...:1278` | `` `${rt} whose target is not in the index` `` |
| `...:1284` | `` `bound by ${binding_basis}` `` |
| `...:1289` | `` `${source_layer}→${target_layer}` `` |
| `...:1295` | `` `1 referring row of this type` `` / `` `${fan_in} referring rows of this type` `` |
| `...:1299` | `` `${pattern} shape` `` |
| `...:1300` | `` `${role} role` `` |
| `...:1304` | `` `cross-language via ${bridge_mechanism}` `` |
| `...:1306` | `"across files"` |
| `...:1311-1315` | `"test code"`, `"generated"`, `"framework contract"`, `"dependency injection"` |
| `src/ast/cross-language-intelligence-persister.ts:304,450` | the other two `context` writes — in a module `bb index` does not call (ledger I4) |

### 3.6 Construction rule for the 1,237 values

`[head] [, bound by <basis>] [, <sl>→<tl>] [, <n> referring row(s) of this type]
[, <pattern> shape | <role> role] [, cross-language via <m> | , across files]
[, <flags joined by ", ">]`

Clause presence is gated only by input nullability; the distinct count is the
product of the options that actually occurred, i.e. a **template instantiation
count**, not an information count. The five largest values (117,818 / 81,796 /
76,446 / 50,753 / 30,748) alone are 357,561 rows = 67.9% of the populated column.

## 4. `confidence`: WRITERS, MEANINGS, CONSUMERS

**Answer: `confidence` is NOT a measurement of correctness. It is a per-analyzer
constant chosen at emit time. 60% of all edges carry one literal, `0.9`.**

### 4.1 The 0.9 mass is one tier of one analyzer family

```
SELECT EV_CLASS, COUNT(*) FROM brain_relationship WHERE confidence=0.9 GROUP BY 1;
-- usage_contextual 466,061 · import_based 243 · reference_qualified 19 · structural 18 · inferred 1
```
99.94% of the 0.9 mass is `usage_contextual`. Decomposed by type and target basis:

| rt | target_basis | evidence_class | rows |
|---|---|---|---:|
| calls | unresolved | usage_contextual | 323,770 |
| calls | symbol | usage_contextual | 77,039 |
| calls | external | usage_contextual | 52,737 |
| uses | symbol | usage_contextual | 11,919 |
| uses | unresolved | usage_contextual | 474 |

`usage_contextual` is the TS/JS/JVM family's classification for "an identifier
was READ at a call site" (`premerge-js-analyzer.ts:5745-5752`,
`real-typescript-analyzer.ts:5890-5910`), and 0.9 is the literal those emitters
attach to it — e.g. `real-typescript-analyzer.ts:9563` (`calls`, member call),
`:9686`, `:10128`; `:5628` (`uses` of a type declared in this file). It is a
**constant in the emitter**, not a computed score.

### 4.2 Every writer that can move the value

| file:line | operation | meaning |
|---|---|---|
| `src/ast/*-analyzer.ts` (121 exact literal `confidence: 0.9,` sites; e.g. `real-typescript-analyzer.ts:9563,9686,10128`) | emit at INSERT | "how confident this analyzer is that it saw this syntax" — a fixed tier per surface, not per edge |
| `src/ast/parallel-indexer.ts:6671` (`rel.confidence \|\| 1.0`) | INSERT | the column's default: **`1.0` when the analyzer said nothing**, via `\|\|` so a 0 becomes 1.0 |
| `src/ast/parallel-indexer.ts:4169`, `:4218` | UPDATE | floor any value `>0.5` to `0.5` for name-only bridges / cross-language over-claims |
| `src/ast/macro-include-binding.ts:377` | UPDATE | same floor for C macro bindings |
| `src/ast/parallel-indexer.ts:9267` | UPDATE | override repair writes a recomputed value |

Nothing recomputes `confidence` when **resolution** later succeeds or fails. That
is the structural reason the ledger's K11 case exists: 505,448 of 536,417
unresolved-target edges (94.2%) carry `>= 0.9` (`graph-engine.ts:562-568`), i.e.
the number describes the *call site*, never the *binding*.

### 4.3 Do consumers actually use it?

| consumer | reads `confidence`? | used to FILTER / RANK? |
|---|---|---|
| `src/intelligence/graph/graph-engine.ts:1091,1287,1312,1213,1445` | yes — selects and publishes per edge | **No.** `CALLER_ORDER`/`CALLEE_ORDER` = `"kindRank, fileRel, lineNumber, rowId"` (`:869-870`). No confidence term, and no `WHERE confidence` anywhere. |
| `src/lsp/evidence_tier.ts:185` (`classifyTier`) | yes | **Yes, but only one branch:** for STRUCTURAL relationship kinds with no stored `evidenceClass`, `confidence >= STRUCTURAL_FLOOR (0.7)` → `structural`, else `inferred`. Measured population in that branch: the only such rows are **97,629 `contains` rows at 1.0** — so the floor never demotes anything on this index. Behaviourally inert; structurally still a decision made from a constant. |
| `src/lsp/impact.ts:291-314,1554-1601` | yes — publishes and labels | **No filtering.** It computes `confidenceCalibration` (how many shown entries are `>= 0.99`) and emits a CAUTION naming the measured 96.9% error rate on that class. This is the one consumer that tells the truth about the field. |
| `bb_edit` / `src/intelligence/edit/` | **no** | — |

So no consumer drops or orders edges by `confidence`. The defect is therefore
**not** that the mass is hidden from a filter; it is that the column is
*displayed* to readers as if it were edge quality, and 60% of it is one
analyzer's literal. `bb_impact` compensates with prose; `bb_graph` publishes the
bare number.

### 4.4 Verdict on the claim "confidence is a measurement"

**Refuted.** A real measurement varies with the thing measured. Here:
- 9 distinct values total, 4 of which hold 99.9% of the rows;
- the median edge's value is produced by a literal in an emitter, not a
  computation over evidence;
- the value is not updated when the graph fact it supposedly describes changes
  (target resolution);
- and the largest population it labels (unresolved targets, 495,658 rows) carries
  *high* confidence at the same rate as the resolved population.

The honest reading, which `bb_impact` already states and `bb_graph` does not:
`confidence` is **the analyzer's syntactic-certainty tier**, not a probability
the edge is right.

## 5. `metadata`: MEASURED VS CONSTANT, PER KEY

`metadata` is 100% populated on all 775,926 rows (603,743 distinct JSON strings).
But it is **two different things fused into one column**: analyzer provenance
(written at INSERT) and enrichment derivations (written by the post-pass). They
are separable by the `inferredAt` key, which only the enrichment pass writes.

- rows WITH `inferredAt` = **526,961** — the enrichment pass ran on these
- rows WITHOUT = **248,965** — analyzer-only; these are also exactly the
  `context IS NULL` set

### 5.1 The enrichment-owned keys (`ENRICHMENT_OWNED_KEYS`, `enrichment.ts:418`)

| key | rows | of the 526,961 enriched | verdict | why |
|---|---:|---:|---|---|
| `layerFlow` | 526,961 | 100% | **CONSTANT-ish** | only 17 distinct values; `core→unresolved` alone is **398,743 (75.7%)**, `core→core` 126,953. A "layer" vocabulary of `core/test/db/service/ui` that almost every file receives as `core`. |
| `inputVersions` | 526,961 | 100% | **MEASURED (real)** | 10,083 distinct. Shape `{"layer":"src:<ts>,tgt:<ts>"}`, plus `criticality`/`frequency` sub-keys. Records the INPUT clocks. |
| `inferredAt` | 526,961 | 100% | **MEASURED (real, and it is not one stamp per run)** | 371 distinct values spanning 7,137,917 ms. It equals `max(source.time_updated, target.time_updated)` on **517,892 of 526,961 (98.3%)**; the remaining 9,069 include the fan-in group's newest row, which is the documented intent (`enrichment.ts:566-590`, `EN-T1`). The "one timestamp per run" hypothesis is **refuted**. |
| `role` | 373,238 | 70.8% | **DERIVED, near-constant** | 9 values but 2 hold 99.9%: `consumer` 370,344 (99.2% of populated), `producer` 2,458. `inferRole` is a function of `relationship_type` alone for the calls/uses/references mass — it is "the edge is a call, so the caller is a consumer". Adds ~0 bits over `relationship_type`. |
| `frequency` | 127,544 | 24.2% | **MEASURED, and now genuinely the in-degree** | `one_of_N`; **127,544 of 127,544 match the recomputed `COUNT(*)` over `(target_symbol_id, relationship_type)` — 100%**. The record's claim that this was "a second copy of in-degree" is **STILL TRUE BY DESIGN, and that is now correct rather than defective**: it is scoped to the edge's own (target, type) group, not the target's global fan-in (the K2/K4 fix). |
| `criticality` | 127,544 | 24.2% | **a bucket of the same number** | 3 values, derived by thresholding the identical in-degree `frequency` already stores (`>= high` / `>= medium` / else `low`, plus an `occ` cap). Zero independent information. |
| `pattern` | **2,303** | **0.44%** | **EFFECTIVELY DEAD — confirmed** | 7 values: callback 1,036 · factory_consumer 654 · adapter 293 · observer 148 · event_handler 78 · override 50 · delegate 44. The record's 0.3% is now 0.44% and still dead: 99.6% of enriched edges get no pattern, because `inferPattern` needs a segment match on a small name list. |
| `isTestCode` | 1,039 | 0.20% | present only when TRUE | set only for `true`, so absence = false |
| `isFrameworkContract` | 213 | 0.04% | present only when TRUE | |
| `isGeneratedCode` | **0** | **0%** | **DEAD** | `mergeMetadata` writes it only when true; the path test (`/generated/`, `.pb.`, `.g.dart`, `/gen/`) never fires on this corpus. Zero rows. |
| `isDependencyInjection` | **0** | **0%** | **DEAD** | requires `instantiates` into interface/trait/protocol/abstract; 0 of 4,412 instantiates rows satisfy it under the current gate. |

So of 10 enrichment keys, **4 carry a real measurement** (`inferredAt`,
`inputVersions`, `frequency`, `criticality`-as-a-bucket) and **6 are constants,
dead, or a restatement of the relationship type** (`layerFlow`, `role`,
`pattern`, `isTestCode`, `isGeneratedCode`, `isDependencyInjection`).

### 5.2 The analyzer-owned keys (the bulk of the column)

| key | rows | writer | classification |
|---|---:|---|---|
| `evidenceClass` | 678,229 | per-language analyzers (`premerge-js-analyzer.ts:5745`, `real-bash-analyzer.ts:518`, …) | **MEASURED** — the analyzer's own evidence tier per edge |
| `line` | 518,911 | analyzers | **MEASURED** — call-site line |
| `calleeExpression` | 451,559 | `binding-resolution.ts`, `premerge-js-analyzer.ts` | **MEASURED** — the actual callee text |
| `callSiteStartIndex` | 446,181 | `parallel-indexer.ts`, analyzers | **MEASURED** — byte offset, edge-identifying |
| `bindingBasis` | 371,182 | `binding-resolution.ts`, `macro-include-binding.ts` | **MEASURED** — HOW the target was bound (6 values) |
| `typescriptUnresolvedReceiver` | 269,636 | `member-owner-resolution.ts` | **MEASURED** (boolean fact per edge) |
| `fileLevel` | 226,470 | `import-resolution.ts` | boolean fact |
| `scopeName` | 226,468 | `parallel-indexer.ts` post-pass | **MEASURED** — 5,653 distinct scopes |
| `bindingPolicy` | 191,137 | `parallel-indexer.ts` | 3 values — a policy enum |
| `isExternalTarget` | 87,458 | analyzers | boolean fact |
| `externalReason` | 68,134 | analyzers | 12 values |
| `importedBinding` / `importedBindingName` / `importedBindingSpecifier` | 62,143 / 61,501 / 61,501 | analyzers | **MEASURED** (218 / 159 / 56 distinct) |
| `owner` / `ownerName` / `ownerEvidence` | 54,211 / 46,061 / 54,189 | `member-owner-resolution.ts` | **MEASURED** (ownerEvidence 17 values) |
| `fullPath` | 46,789 | `parallel-indexer.ts` | 46,789 distinct — a per-row path, i.e. unique per row |
| `endpoints` | 46,107 | api-contract analyzers | single literal — **CONSTANT** |

### 5.3 The one real remaining defect in this column

`layerFlow` is written for **100% of enriched rows but has 17 distinct values**
and asserts a layer that the layer-detector assigns almost universally to
`core`. 398,743 rows say `core→unresolved` — that is not a fact about the flow,
it is the default outcome. The pass's own header (`:40-44`) admits layerFlow is
`unresolved` when the target did not resolve; what it does not say is that this
covers 75.7% of all rows, so the key reads as a measurement and functions as a
constant.

## 6. TAINTS: ARCHITECTURE, WIRING, DECISION

The owner named taints explicitly. The measured state is not "taints are broken";
it is "there are two taint stores, one is archived by design, and the live one
covers 0.5% of the file population".

### 6.1 (a) Does a taint pass run during `bb index`? — YES, but not the named one

Two producers exist and the pipeline picks one by environment variable:

| path | gate | runs by default | writes |
|---|---|---|---|
| spec engine (`src/intelligence/security/rebuild/engine.ts`) | `BB_SECURITY_LEGACY` unset | **YES** | `brain_security_flow` |
| legacy `TaintAnalyzer` (`src/ast/taint-analyzer.ts`) | `BB_SECURITY_LEGACY=1` | no | `brain_taint_flow` |

`securityLegacyEnabled()` = `env[SECURITY_LEGACY_ENV] === "1"`
(`src/intelligence/security/rebuild/store.ts:49-51`). The dispatch is
`src/ast/pool-worker.ts:1716-1785`: `if (securityLegacyEnabled())`
→ `TaintAnalyzer.enrichSymbols(...)`, `else` → `analyzeSymbol(...)` per symbol
from the spec engine, attaching `symbol.securityFlows`.

So: **a security/taint pass runs. The pass that populates the table named
`taint` does not, and that is deliberate and documented.**

### 6.2 (b) Which table does the default pipeline write?

`brain_security_flow` — 57 rows on this index. `brain_taint_flow` = **0 rows**.

`brain_taint_flow` is retained as an ARCHIVED ROLLBACK store, and the schema
says so with a dated removal condition (`src/brain/schema-ddl.ts:274-300`):
remove when `bb` ships 0.3.0, or when no path sets `BB_SECURITY_LEGACY=1` for a
full release cycle. The rollback path was proven live on a fixture (2 rows).

### 6.3 (c) Are the 57 `brain_security_flow` rows real leads?

**Yes — they are real lexical leads, and they are the real output of the
pipeline. But they are NOT a "restricted corpus" artifact.**

```
SELECT COUNT(*), COUNT(DISTINCT file_id), COUNT(DISTINCT rule_id) FROM brain_security_flow;
-- 57 | 35 | 4
SELECT state, tier, COUNT(*) FROM brain_security_flow GROUP BY 1,2;
-- lead | leads | 57
rules: typescript.cmd.child_process 36 · bash.sink.command_substitution 9
     · javascript.sink.child-process 6 · javascript.sink.file-path 6
source_symbol_id set on 57/57; sink_symbol_id set on 57/57; both-null 0
files: script/ (48) · validation/ (8) · ide/ (1)   —  **src/ = 0**
```

Every row is a `source → sink` pair inside one symbol with a
`process.env`/`$VAR` source and a `child_process`/command-substitution sink
(read from `evidence` JSON). They are genuine leads of the documented kind
("lexical lead, not a dataflow proof", `bb_security/handler.ts:420`).

**The defect is coverage, not validity:** `src/` contains 313 indexed `.ts`
files and real `child_process`/`execFile` call sites (`brain-surgical-patcher.ts:34`
imports `execFile`; `fingerprint.ts`, `real-typescript-analyzer.ts`,
`cross-language-bridges.ts` all spawn), yet **0 of the 57 rows have a `file_id`
under `:src/`**. The index's 7,364 files are 5,169 `script/`, 1,287
`validation/`, 377 `docs/` — the corpus is dominated by scripts, and the security
engine published leads only where its 4 rules matched. That is consistent with
the rules being narrow (4 rules total), not with a deliberately restricted run.

### 6.4 (d) Does `bb_security`'s documented behaviour match the store?

Partly, and the mismatch is in the tool's own prose. `bb_security/handler.ts:206-243`
still composes its coverage note from **`brain_taint_flow`** (0 rows) and only
mentions the M72 engine at `:335`. So on this index `bb_security` will report
"data-flow input: EMPTY — brain_taint_flow holds 0 rows ... the leads below are
the ENTIRE output here", while the store that the pipeline actually writes
(`brain_security_flow`, 57 rows) is what it reads for the leads. The note is
true about the archive and misleading about the live table. Contrast
`brain-index-health.ts:1398-1420`, which got this right and names both counts
separately (`archiveNote`).

### 6.5 (e) ARCHITECTURAL DECISION

**Recommendation: KEEP `brain_taint_flow` (do not drop), and do NOT give it a
default-on producer. Instead close the loop by (i) removing `bb_security`'s
dependence on the archive in its user-facing note, and (ii) recording the live
table's coverage in the health check.**

Reasoning, in order of weight:

1. **It does not lie — it is empty and every reader says so.** `brain_taint_flow`
   at 0 rows is a *declared* absence: the health check reads it separately and
   the schema names it "archived legacy store". The record's rule "a table that
   lies is worse than no table" is about tables that are *populated with false
   claims*. This one is populated with nothing and labelled.
2. **A real, proven rollback depends on it.** The DDL records a live fixture
   where `BB_SECURITY_LEGACY=1 bb index` populated it and the new table stayed 0.
   Dropping it now removes the only rollback for a detector migration that is one
   release old, and the removal cost is 5 indexes + a writer + 2 readers.
3. **A second default-on producer would create the worse defect.** Both stores
   write the same conceptual fact with different vocabularies and different
   severities; running both would double-count findings and make two tables
   disagree about the same code. The project already has the identical defect
   documented for cross-language writes (ledger I4: two writers on one identity).
   One producer, one store is the rule this repo has already paid for.
4. **The defects worth fixing are coverage and disclosure, not table count.**
   The 4 rules / 35 files / 0 `src/` coverage is the user-visible weakness; the
   stale `brain_taint_flow` note in `bb_security` is the honesty defect.

If the owner prefers the opposite, the cheaper reversal is to DELETE the legacy
path when 0.3.0 ships (the condition is already written) — that removes the
table, the writer, and both readers in one change, and is strictly less work
than keeping a second producer alive.

## 7. DEFECTS

Severity: **S1** = the product claim is false and a reader is misled now;
**S2** = a field/escalation is wrong or dead and a consumer can be misled;
**S3** = dead key / measurement hygiene.

| id | file:line | defect | measurement | sev |
|---|---|---|---|---|
| **EN-1** | `src/brain/brain-relationship-enrichment.ts:1230-1329` | `context` is a **template rendering of `metadata`**, not a per-edge reason. It adds no fact that is not already stored in another column of the same row. | 526,961 rows, 1,237 distinct sentences, **zero groups where the 15-input tuple maps to more than one sentence**. All 7 clause families have 0 rows where the clause exists without its backing key (166,209 `bound by`, 127,544 arrows, 1,039 flags). Top 5 values = **67.9%** of the column. | **S1** |
| **EN-2** | `enrichment.ts:1276` | **37,664 edges are narrated "unresolved external name" although the schema classifies them `target_basis='external'` with `metadata.isExternalTarget=1`.** The head clause has only 2 branches (resolved→kind / else→unresolved) and has no `external` case. | `SELECT COUNT(*) FROM brain_relationship WHERE target_basis='external' AND context LIKE '%unresolved%'` → **37,664** (calls 26,634 · references 10,601 · uses 306 · imports 62 · extends 31 · contains 24 · instantiates 6) | **S2** |
| **EN-3** | `enrichment.ts` row selection (`INNER JOIN brain_symbol` on source) | **`context` is impossible for 248,965 rows (32.1%) by construction.** `source_symbol_id IS NOT NULL` ⟺ `context IS NOT NULL`, diff 0 both ways. Coverage measures source resolution, not whether a reason exists. | 775,926 − 526,961 = 248,965 skipped; `imports` coverage **91 of 32,994 = 0.3%** | **S2** |
| **EN-4** | `src/ast/*-analyzer.ts` (121 exact `confidence: 0.9,` literal sites, e.g. `real-typescript-analyzer.ts:9563,9686,10128`) + `parallel-indexer.ts:6671` (`rel.confidence \|\| 1.0`) | **`confidence` is an analyzer constant, not a measurement.** 9 distinct values; 0.9 = 60.1% (466,342), of which **99.94% is `usage_contextual`**. `1.0` is the column DEFAULT via `\|\|`. Nothing re-measures when resolution changes. | `GROUP BY confidence` → 0.9:466,342 · 1.0:205,416 · 0.8:34,511 · …; 0.9 by class → usage_contextual 466,061 | **S1** |
| **EN-5** | `src/lsp/evidence_tier.ts:185` | `classifyTier` decides structural-vs-inferred from `confidence >= 0.7`. Behaviourally inert here (the whole applicable population is 97,629 `contains` at 1.0), but it is a rank built on EN-4's constant. | only rows in that branch: `contains \| 1.0 \| evidenceClass NULL` = 97,629 | **S3** |
| **EN-6** | `enrichment.ts:418-424, 546-557` | **4 of 10 enrichment keys are dead or constant:** `pattern` 2,303 rows (0.44%), `isGeneratedCode` **0**, `isDependencyInjection` **0**, `isTestCode` 1,039, `isFrameworkContract` 213. `role` has 9 values of which `consumer` is 99.2% of populated. | `json_each` counts: pattern 2,303 · isGeneratedCode 0 · isDependencyInjection 0 · isTestCode 1,039 · isFrameworkContract 213 · role 373,238 | **S2** |
| **EN-7** | `enrichment.ts:650-655` (`layerFlow` computed for every enriched row) | **`layerFlow` is written on 100% of enriched rows with 17 distinct values**, `core→unresolved` = 398,743 (75.7%). It reads as an architectural measurement and functions as a default. | `GROUP BY metadata.layerFlow` → core→unresolved 398,743 · core→core 126,953 · test→unresolved 561 | **S2** |
| **EN-8** | `src/mcp/tools/bb_security/handler.ts:206-243` | `bb_security`'s coverage note is composed from **`brain_taint_flow`** (0 rows, archived) while its leads come from `brain_security_flow` (57 rows, live). The note tells the reader the tool produced nothing while the tool produced 57 leads. | `brain_taint_flow` 0 · `brain_security_flow` 57 · handler greps only the archive at `:226-230`, engine mentioned only at `:335` | **S2** |
| **EN-9** | `src/intelligence/security/rebuild/specs/*` (rule registry) | **Security coverage is 35 files of 7,364 (0.5%), 4 rules, and 0 rows under `src/`** despite 313 indexed `src/*.ts` files and real `child_process` call sites there. | `COUNT(DISTINCT file_id)` = 35 · `COUNT(DISTINCT rule_id)` = 4 · `file_id LIKE '%:src/%'` = **0** | **S2** |
| **EN-10** | `enrichment.ts:566-590` (`EN-T1` stamp) | **Verified FIXED, recorded so it is not re-raised:** `inferredAt` is not one stamp per run — 371 distinct values over 7.14e6 ms, equal to `max(endpoint.time_updated)` on 517,892/526,961 (98.3%). | `COUNT(DISTINCT json_extract(metadata,'$.inferredAt'))` = 371 | ok |
| **EN-11** | `enrichment.ts:1272` | Grammar defect in the emitted English: the article is hardcoded `a`, so every vowel-initial kind renders "**of a interface**", "of a enum_member". Visible to users verbatim in the enrichment text. | `SELECT COUNT(*) FROM brain_relationship WHERE context LIKE '% a interface%'` → **8,982**; sampled values: `implements of a interface, ...`, `implements of a enum_member, ...` | **S3** |

### 7.1 The number that decides the verdict

The product claim is "relationship enrichment answers WHY this relationship
exists". The test of a "why" is that it distinguishes edges that differ. Here:

- the sentence is a **deterministic function** of 15 stored inputs (0 ambiguity
  groups);
- **1,237** distinct sentences over **526,961** edges, with the top 5 covering
  **67.9%**;
- **0.7%** (3,847 at `length >= 4`) mention the target's name at all, and those
  matches are spurious template words (`name`, `resolved`, `type`) per
  `enrichment.ts:1317-1329`;
- the only edge-identifying facts (`calleeExpression`, `callSiteStartIndex`,
  `line`) are written by the **analyzers**, not by this pass.

An honest single number: **the why column carries ~1,237 bits-worth of
distinctions for 526,961 edges, i.e. 0.0023 sentences per edge — and every one
of them is reconstructible from `metadata` without the column.**

## 8. WHAT I COULD NOT VERIFY

1. **`bb index` was never run by this lane** (the lane is read-only, and the
   index is 3 GB behind a serialized reindex). Everything about *what a fresh
   run would write* is inferred from source + the stored rows, not from a
   controlled re-run. The exception is `frequency` — the stored values were
   recomputed from the stored rows and matched 127,544/127,544.
2. **Which analyzer wrote any individual 0.9 row is not provable from the store.**
   `metadata` carries no analyzer id. The 121 exact `confidence: 0.9,` literal sites
   across `src/ast/*-analyzer.ts` are ranked by population fit
   (`usage_contextual` calls dominate), not by a per-row trace.
3. **The 248,965 source-unresolved rows cannot be checked for "would a why have
   existed"** — the pass never considered them, and the analyzer that emitted
   them is not recorded either.
4. **`brain_analysis_finding` (6,955 rows: patterns 6,895 / security 60) was not
   audited** beyond its counts; it is a different store from the enrichment
   fields this lane was asked about, and its 60 security findings vs 57
   `brain_security_flow` rows were not reconciled.
5. **`brain_query_cache` = 0 rows and `brain_taint_flow` = 0 rows** were measured
   but their *producers* were only read, not executed; I did not verify that a
   `BB_SECURITY_LEGACY=1` run still repopulates the archive on this tree (that
   was proven on a fixture in WAVE-2, cited in `schema-ddl.ts:284-289`, not
   re-proven here).
6. **The `top-5` of each metadata key was taken over the whole table with
   `json_each`; keys appearing on fewer than ~1,000 rows (roughly 250 of them)
   are listed with counts but I did not attribute a writer file to each
   individually** — the 15 largest analyzer keys were attributed by grep on the
   key name, which can miss a second writer that spells it dynamically.
7. **`bb_security`'s runtime output was not exercised** (that would need a tool
   call against the live index with a write-capable path); only its handler
   source and the stored rows were read.
8. **Whether `external` targets should get their own context branch** is a
   product decision I recommended (EN-2) but did not design; the fix needs a
   vocabulary for named-external edges that the current `target_basis` supports
   and `inferContext` does not read.

---
*Lane: enrich · read-only · no `src/` modification, no `bb index`, no commits.*
