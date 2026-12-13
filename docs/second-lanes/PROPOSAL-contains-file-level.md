# PROPOSAL — the `contains` repair drops every file-level row, and that is the majority

**Status:** proposed, not applied. Owner decision needed.
**Found by:** lua lane, `S2-50`. Measured on the lua plenary store.
**Touches a shared file** (`src/ast/parallel-indexer.ts`), which is why this is a proposal and not a commit.
I edited it, saw the rule, **reverted my own edit**, and wrote this instead.

---

## 1. The fact

`repairContainsTargets` (`src/ast/parallel-indexer.ts:4708`) is the pass that binds a `contains` edge to
the child it names. Its query is:

```sql
SELECT r.id, r.target_external AS name, r.source_symbol_id AS sid
  FROM brain_relationship r
  JOIN brain_symbol ss ON ss.id = r.source_symbol_id      -- ← INNER JOIN
 WHERE r.project_id = ?
   AND r.relationship_type = 'contains'
   AND r.target_symbol_id IS NULL
   AND ss.id IS NOT NULL
```

An **INNER JOIN on `source_symbol_id` excludes every row whose source is a FILE rather than a
declaration.** The loop below then even has `if (!r.sid) continue`, which can never fire — the join already
removed those rows.

This is the same defect shape `validation/second-lanes/instrument/denominator.ts` documents for the whole
store:

> An `INNER JOIN` through `source_symbol_id` DROPS every file-level row. The solidity store has 36,453 rows
> with `source_symbol_id IS NULL` — 38% of the store, invisible to that join.

## 2. The measurement (lua plenary store, 122 files)

```
contains rows with no source symbol : 1,254
  ...of those, target already bound  :   564
  ...of those, target UNRESOLVED     :   690     ← the population this pass cannot see
contains rows with a source symbol  : 1,101
```

Every sampled unbound row names a symbol **declared in that same file**:

```
id = …:rel:file:lua/plenary/popup/init.lua:Border:contains:8
  source_external = "global"      target_external = "Border"
  brain_symbol: name=Border file=lua/plenary/popup/init.lua type=variable
```

So the binding is a **provable same-file fact** the store already holds — exactly the shape the pass's own
header describes as "a true fact nobody read, not a resolution that failed".

## 3. The proposed change (what I wrote, then reverted)

```sql
SELECT r.id, r.target_external AS name, r.source_symbol_id AS sid,
       r.source_external AS sfile
  FROM brain_relationship r
  LEFT JOIN brain_symbol ss ON ss.id = r.source_symbol_id
 WHERE r.project_id = ?
   AND r.relationship_type = 'contains'
   AND r.target_symbol_id IS NULL
```

plus a file-level branch in the loop:

```ts
if (!r.sid) {
  // a file-level `contains` binds against the FILE's own declarations; the row's
  // `source_external` is the file path (that is how a file-level row spells its source)
  const cands = findByFile.all(projectId, r.sfile, r.name)
  if (cands.length !== 1) continue        // 0 or 2+ stays unresolved — "which one" is not answerable
  setTarget.run(cands[0].id, r.id, projectId)
  continue
}
```

**Nothing is loosened for the symbol case.** That branch still requires a candidate whose
`owner_symbol_id` IS the source symbol. The new branch requires exactly ONE same-file declaration with that
name; zero or several stay unresolved.

## 4. Why it is a proposal and not a commit

`src/ast/parallel-indexer.ts` is one of the three shared files the workstream may not edit without owner
approval. I wrote the change, ran `tsc --noEmit` (exit 0), then **reverted it** rather than commit — the
rule is not "be careful with shared files", it is "do not edit them".

## 5. Scope beyond lua

The pass is **language-agnostic** — it runs over every project. A file-level `contains` exists wherever an
analyzer states "this file declares X", so the same 690-row class is present in other lanes' stores. I have
only measured lua, and I am not claiming a fleet number I have not measured.

## 6. What the owner has to decide

1. **Apply, modify, or decline.** If applied, the lua lane can prove it in a store and report the A/B.
2. Whether the file-level branch should require the candidate's `owner_symbol_id` to be NULL (a file-level
   `contains` may plausibly mean "a TOP-LEVEL declaration of this file", which would exclude members).

Nothing has been applied. The lua store currently reads **690 unresolved `contains` rows** that this pass
cannot reach.
