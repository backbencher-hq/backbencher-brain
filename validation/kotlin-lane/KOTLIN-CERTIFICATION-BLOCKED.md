# KOTLIN — TWO FINDINGS THAT BLOCK THE TEN-CRITERION CERTIFICATION

Both were found while running the strict ten-criterion test the R lane ran for itself. Neither is a
number I was asked to produce; both are things the certification would have asserted wrongly.

---

## FINDING A — 1,370 `contains` rows cross a FILE boundary, which Kotlin cannot do

A `contains` edge asserts that one declaration lexically encloses another. Both ends of a Kotlin
containment are in the SAME FILE by construction — a declaration cannot enclose a symbol that lives
in another source file.

```
cross-file `contains` rows, kotlin sources        1,370
  ... of which counted as RESOLVED                1,370   (all of them)
  ... target line inside the source's span          301
  ... distinct source files involved               357
  ... distinct target files involved               343
```

`contains` is the second-largest resolved kind (21,368 of 22,619), so **6.4% of it rests on a
relationship Kotlin cannot express**. Every one of these rows is inside the `resolved` column and
therefore inside the 84.0% coverage figure.

### What the rows actually are

Duplicate declarations across parallel module trees, bound across the boundary by qualified name.
The corpus contains `documentation-website/Writerside/snippets/exposed-dao-relationships/…` and
`…/exposed-dao-r2dbc-relationships/…`, each declaring `org.example.entities.ActorEntity`:

```
src  org.example.entities.ActorEntity.ActorEntity   .../exposed-dao-relationships/src/.../ActorEntity.kt
tgt  org.example.entities.ActorEntity.ActorEntity   .../exposed-dao-r2dbc-relationships/src/.../ActorEntity.kt
row  line_number 8, both line_start 8
```

The qualified names are identical, the files are different. The resolver matched on the qualified
name and produced a containment edge between two independent copies.

### The production → test subset

13 of the 1,370 are production → test, the direction the R lane made its round-1 defect:

| kind | rows | same name | cross file |
|---|---:|---:|---:|
| `contains` | 8 | 8 | 8 |
| `decorates` | 5 | 0 | 5 |

The 5 `decorates` are a different, sharper error. `ExposedAutoConfiguration.kt:35` is

```kotlin
@Role(BeanDefinition.ROLE_INFRASTRUCTURE)
```

with `import org.springframework.context.annotation.Role` at line 16 — but the store bound `@Role` to
a class named `Role` declared inside `ForeignIdEntityTest.kt`, a TEST file. The import says where
`Role` comes from; the binding ignores it.

**This matters for criterion 5.** The R lane passed "both directions" by requiring production→test
resolved = 0. Kotlin has 13, and they are not legitimate cross-direction dependencies — they are
same-name coincidences and one ignored import.

### Why my own external pass did not catch the 5

The named-import proof is applied only where a row is UNRESOLVED. These 5 resolved first (by name,
to the wrong declaration), so the pass never saw them. A resolved-by-name row whose own import
contradicts the binding is not reachable by any of my three proofs, and that is a real limit of the
declared-external arm rather than an oversight in its guard.

### Reproduce

```sql
SELECT COUNT(*) FROM brain_relationship r
  JOIN brain_symbol ss ON ss.id=r.source_symbol_id
  JOIN brain_file   sf ON sf.id=ss.file_id
  JOIN brain_symbol ts ON ts.id=r.target_symbol_id
 WHERE r.relationship_type='contains' AND sf.language='kotlin' AND ss.file_id <> ts.file_id;
-- 1370
```

---

## FINDING B — the `overrides` same-line fix is inert, and 2 rows need a third disjunct

Detailed in `KOTLIN-OVERRIDE-GUARD-INERT.md`. Summary, measured on a copy of the live store by
calling the shipped function:

```
bound before 17 · bound after 17 · {"withdrawn":0,"scanned":15,"crossSymbol":15}
```

The WHERE clause selects the 15; the loop skips them because the `selfEdge` CASE still tests only
`source_symbol_id = target_symbol_id`. Folding the same-line test into the CASE withdraws all 15
(proven). The remaining 2 bind a member of their OWN class, which an owner disjunct catches.

---

## What this means for the ten criteria

| # | criterion | verdict on the current store |
|---|---|---|
| 1 | no unknown | **FAIL** — GAP 5,168 plus 1,370 structurally impossible `contains` rows reported as resolved |
| 2 | no unexplained | PASS — every row buckets; contract closes at 144,291 |
| 3 | no ambiguous | PASS with a caveat — basis histogram exists, `i13-ranked` 35,571 is the largest tier |
| 4 | no absent | PASS — 0 dangling targets |
| 5 | both directions | **FAIL** — 13 production→test resolved, incl. 5 `decorates` bound against their own import |
| 6 | all kinds implemented | **PASS with named rungs** — 11 kinds emitted. The kinds Kotlin emits ZERO of are ruled, not missing: `mixes_in` is a NAMED RUNG (`real-kotlin-analyzer.ts:3615-3621` — Kotlin's `by` delegation is `implements`, because the vocabulary defines `mixes_in` as conformance NOT declared and `by` declares it), and it FIRES: 15 of the 280 `implements` rows come from a `by` delegation line, verified against source (`ConnectionSpy : Connection by connection` -> `implements Connection`). `renders`/`part_of` are not Kotlin constructs. |
| 7 | resolved correctly | **FAIL** — the 15 self-override rows; Finding A adds 1,370 more |
| 8 | no regex | **PASS** — 0 live regex uses in `real-kotlin-analyzer.ts` (`.test(`/`.match(`/`.exec(`/`new RegExp`), comment lines excluded |
| 9 | perf | PASS — 1,215/1,215 files, 0 errors, 0 timeouts, parse 167s |
| 10 | coverage stated | 84.0% measured; needs the registry field |

**Verdict: Kotlin is NOT certifiable yet.** Three criteria fail on the CURRENT store, and two of the
three are the findings above. The lead predicted a criterion-6 failure; **the prediction was wrong in
the useful direction** — criterion 6 PASSES, because the `mixes_in` zero has a named rung that was
already written and already fires. The actual failures are 1, 5 and 7, and the largest single term is
Finding A at 1,370 rows.

Score: **7 PASS, 3 FAIL** (criteria 1, 5, 7) — and the three failures are TWO root causes: the
cross-file containment binding (1,370 + 13) and the inert override guard (17).

Corrected coverage if Finding A's 1,370 are refused rather than resolved:
`resolved 100,160 → 98,790`, i.e. **84.0% → 82.8%**. That is the honest number until the resolver
stops binding containment across a file boundary.
