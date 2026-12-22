# TWO FLEET-WIDE DEFECTS IN LANE INSTRUMENTS, WITH THE EXACT SQL TO REPLACE

Both were found in the Go lane's own tooling. Neither is Go-specific — they are properties of how a
census is written, so every lane's census can carry them.

---

## 1. `NOT (nullable predicate)` — a census that reads GAP 0 against a real gap

### What goes wrong, mechanically

`json_extract` returns SQL NULL when the path is missing. A row whose `metadata` has no
`bindingPolicy` is therefore not "not-by-design"; it is UNKNOWN. Under three-valued logic:

    NULL LIKE 'refused-%'   -> NULL
    NULL OR NULL            -> NULL
    NOT NULL                -> NULL          <- the row is not SELECTED by the negation either

A `CASE WHEN <pred> THEN ... ELSE 0 END` hides this in the POSITIVE direction (it counts as 0, so
totals still close). It is fatal in the NEGATIVE direction, because the gap column is usually
written as "not by-design and not external" — and every NULL-policy row fails that test.

### Proof, on a four-row stand-in

    metadata
    {"bindingPolicy":"refused-x"}      -> by-design
    {"externalReason":"y"}             -> external
    {}                                 -> NOTHING DECLARES IT: this is the GAP row
    NULL                               -> NOTHING DECLARES IT: this is the GAP row

    SUM(CASE WHEN NOT (json_extract(metadata,'$.bindingPolicy') LIKE 'refused-%') THEN 1 ELSE 0 END)
      -> 0      (must be 3 — the two gap rows plus the external one)

    SUM(CASE WHEN NOT COALESCE(json_extract(metadata,'$.bindingPolicy') LIKE 'refused-%',0) THEN 1 ELSE 0 END)
      -> 3      (correct)

### What it looked like in the Go lane

The first census reported `GAP 0` against a true gap of **33,866**, and the contract check failed by
exactly that amount (278,983 vs 312,849 edges). The second attempt coalesced each TERM but left the
DISJUNCTION nullable — `COALESCE(a,0) OR COALESCE(b,0)` is still NULL when both are missing — and
reproduced the same zero. Two attempts, same bug, because the fix looks done after the first patch.

### The rule

**Coalesce the WHOLE expression, not its terms.** `NOT COALESCE(<disjunction>, 0)`.

### Where it was actually found

| location | had the bug | note |
|---|---|---|
| `script/m14/go-qualifier-declaration-measure.ts` | **yes, twice** | my own instrument; fixed, and the contract check is now asserted rather than assumed |
| `script/m14/axis-b-type-coverage.ts` | cleaned up in `bd18d26e5` | the fleet instrument now uses `WHEN ... IS NOT NULL` ordering instead, which is also safe |
| `src/ast/binding-policy-taxonomy.ts` | **yes** | documented in its header; another lane is fixing it to coalesce every disjunct |
| `validation/kotlin-lane/gapcensus.py` | **no** | classifies in Python, where `None` takes the explicit `else` branch — safe by construction |
| `validation/java-lane/`, `validation/js-lane/`, `validation/swift-lane/` | not traced | their censuses read `bindingPolicy` as a COLUMN and branch in Python; the pattern is safe where the branch is explicit |

**The safe patterns are:** classify in a host language with an explicit `else` (Python `if pol is
None: bucket = "gap"`), or order the SQL `CASE` so the NULL case is reached by falling through
(`WHEN json_extract(..,'$.bindingPolicy') IS NOT NULL THEN 1 ELSE 0`). **The unsafe pattern is any
`NOT (...)` or `... IS NULL` conjunction over more than one `json_extract`.**

---

## 2. LANGUAGE SCOPING — the store is not the language

A store holds several languages and up to tens of thousands of rows with no resolvable source
symbol. A census that scopes only on `project_id` credits a language with every other language's
rows.

### What it cost here

The brief handed the Go lane two kinds at <1% resolved:

| kind | whole store | actually `go`-sourced | what it really is |
|---|---:|---:|---|
| decorates | 2,556 edges, 10 resolved (0.4%) | **0** | all JavaScript |
| overrides | 1,661 edges, 8 resolved (0.5%) | **4 edges, 4 resolved (100%)** | 1,653 JavaScript, 3 bash, 1 json |

Go's `overrides` cell was never broken and Go emits no `decorates` rows at all. Chasing either
inside `real-go-analyzer.ts` would have been work on a language that does not produce the rows.

### The query every lane should use

Language-scoped by the SOURCE file, with the whole-expression COALESCE from §1 applied, and the
`declared-external%` prefix tested so a policy that IS the external bucket cannot also be by-design:

```sql
SELECT r.relationship_type                                   AS kind,
       COUNT(*)                                              AS edges,
       SUM(CASE WHEN r.target_symbol_id IS NOT NULL THEN 1 ELSE 0 END) AS resolved,

       -- EXTERNAL: a target the row itself declares outside the project.
       SUM(CASE WHEN r.target_symbol_id IS NULL AND COALESCE(
                  (json_extract(r.metadata,'$.isExternalTarget') = 1)
               OR (json_extract(r.metadata,'$.externalReason')   IS NOT NULL)
               OR (json_extract(r.metadata,'$.bindingPolicy') LIKE 'declared-external%'), 0) = 1
             THEN 1 ELSE 0 END)                              AS external,

       -- BY DESIGN: a row that carries a policy and is not the external bucket.
       SUM(CASE WHEN r.target_symbol_id IS NULL
                 AND COALESCE(
                       (json_extract(r.metadata,'$.isExternalTarget') = 1)
                    OR (json_extract(r.metadata,'$.externalReason')   IS NOT NULL)
                    OR (json_extract(r.metadata,'$.bindingPolicy') LIKE 'declared-external%'), 0) = 0
                 AND json_extract(r.metadata,'$.bindingPolicy') IS NOT NULL
             THEN 1 ELSE 0 END)                              AS by_design,

       -- GAP: nothing on the row declares anything. THIS is "nobody has looked".
       SUM(CASE WHEN r.target_symbol_id IS NULL
                 AND json_extract(r.metadata,'$.bindingPolicy')  IS NULL
                 AND json_extract(r.metadata,'$.isExternalTarget') IS NULL
                 AND json_extract(r.metadata,'$.externalReason')   IS NULL
             THEN 1 ELSE 0 END)                              AS gap

  FROM brain_relationship r
  JOIN brain_symbol ss ON ss.id = r.source_symbol_id
  JOIN brain_file   sf ON sf.id = ss.file_id
 WHERE COALESCE(sf.language,'') = :lang      -- the language being measured
 GROUP BY 1 ORDER BY 2 DESC;
```

Read it as: `edges = resolved + external + by_design + gap`, and ASSERT that identity. A census that
loses rows still sums to a plausible total, so the check is what makes it an instrument.

Two properties worth keeping:

- **`gap` is defined POSITIVELY** (`everything IS NULL`) rather than as the negation of the other
  buckets. That is what makes it immune to §1: a null-test cannot be defeated by a NULL, and a new
  metadata key invented by a future lane lands in `by_design` rather than silently in the gap.
- **Rows with no resolvable source symbol are excluded, and COUNTED SEPARATELY.** In the Go store
  that population is 34,562 rows — 8.5% of the store. Folding them into a language inflates it;
  dropping them silently makes coverage look better than it is.

```sql
-- report this BESIDE the language line, never inside it
SELECT COUNT(*) AS unattributed
  FROM brain_relationship r
 WHERE r.project_id = :project
   AND NOT EXISTS (SELECT 1 FROM brain_symbol s WHERE s.id = r.source_symbol_id);
```

---

## Why this note exists

Both defects are of one kind: **an instrument that cannot fail**. The nullable predicate returns a
confident zero; the unscoped query returns a confident number about the wrong population. Neither
raises an error, and both look like a measurement. Every lane in this campaign runs a census, so
both are worth the same warning.

---

## 3. THE SCOPING SURVEY EVERY LANE SHOULD RUN (added 2026-12-12)

Finding one mis-scoped kind by hand is luck. This query finds ALL of them at once, and it was run
on the live Go store. Read it as: **a kind whose rows are mostly another language's population is
not a defect in that language.**

```sql
SELECT kind, edges, go_rows, ROUND(100.0*foreign_rows/edges,1) AS pct_foreign
  FROM (SELECT r.relationship_type AS kind,
               COUNT(*) AS edges,
               SUM(CASE WHEN f.language = :lang THEN 1 ELSE 0 END) AS go_rows,
               COUNT(*) - SUM(CASE WHEN f.language = :lang THEN 1 ELSE 0 END) AS foreign_rows
          FROM brain_relationship r
          JOIN brain_symbol s ON s.id = r.source_symbol_id
          JOIN brain_file   f ON f.id = s.file_id
         GROUP BY 1)
 WHERE pct_foreign > 0 ORDER BY pct_foreign DESC;
```

### Result on the live Go store (405,994 rows)

| kind | edges | go rows | % foreign | verdict |
|---|---:|---:|---:|---|
| **decorates** | 2,556 | **0** | **100.0** | NOT GO AT ALL — all javascript |
| **part_of** | 106 | **0** | **100.0** | NOT GO AT ALL — scss 96, bash 9, make 1 |
| **overrides** | 1,661 | **4** | **99.8** | Go's own cell is 4/4 at 100%; 1,653 javascript |
| **extends** | 525 | 41 | **92.2** | mostly javascript (482) |
| contains | 45,043 | 22,893 | 49.2 | mixed deliberately (containment is per document) |
| uses | 95,294 | 76,933 | 19.3 | |
| exports | 11,906 | 10,613 | 10.9 | |
| mixes_in | 849 | 773 | 9.0 | |
| calls | 120,142 | 110,886 | 7.7 | |
| references | 47,339 | 45,172 | 4.6 | |
| imports | 15,712 | 15,437 | 1.8 | |
| instantiates | 30,020 | 29,818 | 0.7 | |

Four kinds were mis-attributed to Go by a language-agnostic denominator: `decorates` (100%),
`part_of` (100%), `overrides` (99.8%), `extends` (92.2%). Two of them — `decorates` and `part_of` —
have **zero** Go rows, so no amount of work in `real-go-analyzer.ts` could ever have moved them.

The rule to standardise: **before a lane accepts a per-kind defect, run this survey and confirm the
kind is that language's population at all.** A kind at 0% is a census error, not an analyzer defect.
