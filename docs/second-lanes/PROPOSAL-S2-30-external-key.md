# PROPOSAL — one external claim has two spellings, and the store reads one

**Status:** proposed, not applied. Owner decision needed.
**Blocks:** `S2-30`. **1,033 GAP rows in the solidity store alone**; 1,644 rows carrying the unread key
across the three writer lanes (haskell, powershell, solidity), measured. It does **not** cover scala's
4,666 stdlib rows — see §5, which exists precisely so the two populations are not conflated.
**Touches a shared file** (`src/brain/schema-ddl.ts`), which is why this is a proposal and not a commit.

---

## 1. The fact

A relationship row whose target is deliberately NOT bound to a project declaration records **why** in
`metadata`. Two spellings of that one claim exist in the tree:

| key | written by | read by |
|---|---|---|
| `isExternalTarget` | bash, clean, css, go, graphql, typescript, xml, yaml, zig | **`binding-policy-taxonomy.ts`**, the `target_basis` generated column, every census |
| `externalTarget` | **haskell, powershell, solidity** | nothing |

`target_basis` (`src/brain/schema-ddl.ts:139`) tests exactly one of them:

```sql
WHEN metadata IS NOT NULL AND json_extract(metadata, '$.isExternalTarget') = 1 THEN 'external'
```

So a row a lane has already classified external lands in `unresolved` — the "nobody has looked" column —
and every census built on the taxonomy counts it as GAP.

## 2. The measurement (solidity store, re-indexed 2026-13 05:20)

```
rows carrying externalTarget                    1,141
rows carrying externalTarget AND NOT isExternalTarget   1,141     (disjoint: no row has both)
  ...of those, unbound                            1,071
  ...of those, unbound AND with no bindingPolicy  1,033     <- counted as GAP by every census
```

**1,033 rows in this one store are counted as defects while the analyzer has recorded the answer.** The
population is dominated by one real class: `calleeKind: "external"` calls to the forge-std test harness
(`assertEq`, `assume`, `bound`) inherited from `forge-std/Test.sol`, which is outside the admitted corpus.
The lane's own `SOL-26` comment already says so.

Across the three writer lanes (haskell, powershell, solidity) the earlier whole-store survey measured
1,644 rows in the solidity store alone; scala adds a related but distinct class (§5).

## 3. The two candidate fixes

### A. Teach the store both spellings (one place, non-destructive)

```sql
WHEN metadata IS NOT NULL AND (
       json_extract(metadata, '$.isExternalTarget') = 1
    OR json_extract(metadata, '$.externalTarget')   = 1
) THEN 'external'
```

Applied to the two sites in `schema-ddl.ts` (the generated column at `:139`, and the mirror at `:1003`),
and to `declaredExternalSql()` / `gapSql()` in `binding-policy-taxonomy.ts` so the SQL predicates agree
with the column.

- **Cost:** a generated-column change is a schema migration; existing stores take it on next open.
- **Risk:** LOW and one-directional. It can only move a row from `unresolved` to `external` — the bucket
  the row's own analyzer asked for — and it cannot bind anything.
- **Denominator effect:** `external` is subtracted from the coverage denominator, so **coverage falls**
  for the three lanes. That is `R4`'s honest direction and must be stated when it lands.

### B. Make the three lanes write `isExternalTarget`

- **Cost:** three lanes change (`real-solidity-analyzer.ts`, `real-haskell-analyzer.ts`,
  `real-powershell-analyzer.ts`), and **every existing store must be re-indexed** to gain the key.
- **Risk:** LOW per lane, but it is three edits in three write scopes and it leaves any store not
  re-indexed silently wrong — the failure mode this workstream keeps finding.
- **Scope problem:** haskell and powershell are **not ours** (haskell is nobody's here; powershell is a
  standby of this workstream). So this option cannot be completed from this workstream alone.

## 4. Recommendation

**A, then B later if the fleet wants one spelling.** A is one decision in one place, it cannot produce a
wrong binding, and it fixes the population retroactively for stores already on disk — including the ones
the other workstream has. B fixes the vocabulary but only prospectively, and it cannot be finished here
because two of its three lanes are outside this workstream.

Doing nothing is the only option that is certainly wrong: it leaves ~5,700 rows permanently in the defect
column while their evidence sits beside them.

## 5. A related class that is NOT this proposal

Scala's 4,666 GAP rows are **also** external references never flagged — `equal` 498, `map` 125, `flatMap`
50, `assert` 47, i.e. JUnit/Mockito/scala-library. But **no key is written at all**: the scala store has
`isExternalTarget` 798 and `externalTarget` 0, so these rows are not a spelling divergence. Fixing them
means the scala analyzer classifying stdlib references, which is a resolver/corpus decision, not a schema
one. They are listed here only so the two populations are not conflated: **A does not fix scala.**

## 6. What the owner has to decide

1. **A, B, or neither** — and if neither, what should a census do with `externalTarget` rows in the
   meantime? This workstream's current answer is: count them as GAP and **name the reason** (done, §2),
   never quietly reclassify them.
2. If **A**: does the owner want the generated-column migration and the two taxonomy predicates in one
   change, or split?

Nothing in this proposal has been applied. `S2-30` stays open and the rows stay in GAP until it is ruled on.
