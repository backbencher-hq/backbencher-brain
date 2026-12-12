# GO PACKAGE ENTITY — DESIGN NOTE (a schema decision, not a lane decision)

**Status: PROPOSAL. Not implemented, deliberately.** This note exists because a Go import names a
PACKAGE and the store has no entity for one. It is written by the Go lane but must not be decided by
it: the change touches `brain_symbol` and `brain_relationship`, which every language writes.

Store: `.tmp-go-whole/.../brain.db` (nomad, `github.com/hashicorp/nomad`), read-only throughout.
Measured 2026-12-12 against the live store at 405,994 relationship rows.

---

## 1. The measured problem

Go-source `imports` is now exactly two classes, with nothing unexplained:

| class | rows | state |
|---|---:|---|
| outside the module | 10,318 | DECLARED external (6,939 analyzer policy + 3,379 lane provenance) |
| **inside the module** | **5,119** | **GAP — this note's subject** |

The 5,119 are not a resolver failure. They are 5,119 rows over **237 distinct packages**, every one
of which exists on disk (237 of 237). A Go import names a package, a package is every `.go` file in
one directory, and the store's only package-adjacent symbol is `symbol_type='module'`, emitted once
**per file** from the `package` clause (2,185 of them across 271 directories for this corpus).

So each in-module import has a set of equally-valid candidates and no rule to pick one:

| candidates per package | packages |
|---|---:|
| 1 | 49 |
| 2–5 | 121 |
| > 5 | 67 |
| **max** | **429** (`nomad/structs`-class dirs) |
| **mean** | **8.9** |

Binding to one of them would be an arbitrary choice among peers presented as a resolution. That is
worse than the gap, which is why it was refused.

Two facts that make this cheaper than it looks:

- **The 5,119 rows are 5,105 distinct (importing file, package) pairs** — 14 rows are duplicate
  `import` specs in one file. So the real binding population is 5,105.
- **The package NAME is unambiguous for 230 of 237 directories.** The 7 "conflicting" ones are Go's
  own external-test convention (`api` + `api_test`, `client` + `client_test`, …) — the `_test`
  package is a SEPARATE package in the same directory by language rule, not a conflict. So the
  correct package name is the non-`_test` one, and it is determinable in 237 of 237.

---

## 2. Option A — `brain_symbol.symbol_type='package'` owned by a directory

**What it would look like.** A symbol per package directory:

```
name          = "structs"
qualified_name= "github.com/hashicorp/nomad/nomad/structs"   (the import path)
symbol_type   = "package"
```

### What breaks, concretely

**A. `file_id` is `TEXT NOT NULL` with `FOREIGN KEY (file_id) REFERENCES brain_file(id)`.**

There is no directory table and no directory-keyed row in `brain_file` (that table is one row per
FILE, with `path`/`relative_path`/`file_hash`/`size_bytes` — a directory has none of those). A
package symbol owned by a directory therefore cannot satisfy the current DDL, and the options are
both invasive:

- make `file_id` nullable → 81 code sites join `brain_symbol.file_id` to `brain_file` to get a
  language, a path or a freshness verdict. 25 of those joins are `LEFT JOIN` (they degrade to NULL
  safely) but the majority are inner joins that silently DROP the row. Every one would need review,
  and a drop reads to a consumer as "the symbol does not exist".
- point `file_id` at ONE arbitrary file in the directory → that is the arbitrary choice again, now
  baked into the schema instead of the resolver. Rejected.

**B. THE ORPHAN-FK HEAL DELETES IT AT EVERY DATABASE OPEN.**

This is the decisive constraint, and it is not in the DDL — it is in code:

```ts
// src/brain/schema-ddl.ts:1200 cleanupOrphanedFkRows(raw)
DELETE FROM brain_symbol WHERE file_id IN (
  SELECT sy.file_id FROM brain_symbol sy
  LEFT JOIN brain_file f ON f.id = sy.file_id
  WHERE f.id IS NULL
)
```

It runs from `src/brain/database.ts:272` and again at `:395` on every open. Any symbol whose
`file_id` does not resolve to a `brain_file` is **deleted**. So a directory-owned package symbol is
not merely unsupported — it would be created and then silently destroyed on the next process start,
with no error. A design that depends on `file_id` pointing nowhere is refuted by this function
alone.

**C. Symbol deletion is FILE-SCOPED, so a package symbol has no owner to be deleted by.**

Every delete path is `DELETE FROM brain_symbol WHERE file_id = ?` (parallel-indexer `:1482`, `:5912`,
`:14130`, `:14774`). A package symbol has no file, so an incremental reindex of one file cannot
delete it — but a package can DISAPPEAR without any single file being deleted (the last file in the
directory moves away). Nothing in the current delete machinery would ever remove it, so package
symbols would leak and go stale. A schema change here needs a *reconciliation pass over directories*,
which does not exist.

**D. `contains` is derived from file containment.** A package symbol with no file has no `contains`
parent, so it would be a root with no containment edge — reachable by name but not by traversal, and
`exports`/`gravity`/`layer` all assume a file.

### Verdict on Option A

**Not viable as stated.** It is not the nullability that kills it (that is 81 reviewable sites); it is
that the store's whole ownership model is "a file owns its symbols", and `cleanupOrphanedFkRows`
enforces that at every open. A directory-owned row is an alien object in this schema.

---

## 3. Option B — a `package` row in `brain_file`, with symbols pointing at it

**What it would look like.** Add a row to `brain_file` whose `path` is the directory and whose new
`kind`/`is_directory` flag is set; package symbols then have a REAL `file_id`.

This satisfies every constraint in §2 at once: `file_id` stays `NOT NULL`, the FK holds,
`cleanupOrphanedFkRows` finds a parent, and the existing cascade/delete machinery reaches it.

**What it breaks.**

- Every discovery/count/freshness query that treats `brain_file` rows as files. `brain_index_health`,
  content search (`source_text`), `size_bytes`, `line_count`, `file_hash` — a directory has none of
  these, so ~40 queries that say "files indexed" would need an exclusion predicate.
- Language attribution: what is `brain_file.language` for a directory that holds `.go` files
  plus a `README.md` plus a `testdata/` subdir with a different package? This is the same
  build-tag problem as §1, deferred.
- Incremental indexing keys on file mtime/hash; a directory has neither, so it would be re-derived
  every run or never.

**Verdict:** cleaner than A but a much wider blast radius than the 5,119 rows justify. It is the
right shape if the product ever wants directory-level entities for another reason (module graph,
package docs); it is not worth it for one language's import edges.

---

## 4. Option C — a dedicated relation kind, `imports_package` (RECOMMENDED)

**What it would look like.** The `imports` row keeps its current identity and target
(`target_external = 'github.com/hashicorp/nomad/nomad/structs'`, genuinely unresolved because the
target is a package). A **second, additive** row records the package-level fact:

```
relationship_type = "imports_package"
source_symbol_id  = <the importing file's symbol>
target_symbol_id  = NULL
target_external   = "github.com/hashicorp/nomad/nomad/structs"
metadata.packageDir      = "nomad/structs"
metadata.packageName     = "structs"
metadata.packageFiles    = 117          (the evidence, counted)
metadata.bindingBasis    = "package-directory"
metadata.evidenceClass   = "structural"
```

### Why this is the honest shape

1. **It does not fabricate a symbol.** The package has no row, and the edge does not pretend one
   exists. `target_symbol_id IS NULL` with a stated `bindingBasis` is already a first-class state in
   this store (that is what `refused-*`/`withdrawn-*` prove).
2. **It is additive.** No existing row changes; `imports` keeps its 5,119 GAP rows until the fleet
   decides what they mean. Nothing regresses if the new kind is ignored.
3. **It carries the fact that actually generalises.** "This file's code depends on package X, which
   this project contains and which is 117 files" answers a real question — package-level dependency
   analysis, the thing `bb_graph` cannot do for Go today — without claiming a symbol identity it
   cannot have.
4. **It is language-neutral by construction.** Any language with directory-as-package semantics
   (Java packages, Kotlin, Scala, C# namespaces, Python packages) has the same shape, and can adopt
   the same kind. That is the reason this must not be decided by the Go lane.
5. **`target_basis` already handles it.** The generated column yields `'unresolved'` for this row
   because `target_symbol_id IS NULL` and `isExternalTarget` is not 1 — which is accurate, and it
   means no consumer that reads `target_basis` needs a special case until the semantics are agreed.

### What it costs

- One new enum member in `src/ast/types.ts` `RelationshipType` (the authoritative one; three
  enums have historically diverged — see the 2026-10-04 note in that file).
- Consumers that enumerate `relationship_type` need to decide whether to read it. Those that ignore
  unknown kinds are safe; the census already groups by kind, so a new kind appears as a new line and
  cannot corrupt an existing total.
- **It does not move `resolved`.** The 5,119 stay in the GAP under the coverage contract, because the
  contract asks "did this row bind to a declaration". It would move them only if the fleet agrees
  that a package edge is a *different* row, not a resolution of the `imports` row.

### The one open question I will not answer for the fleet

Does `imports_package` **replace** the unresolved `imports` row or **sit beside** it?

- Replace: the 5,119 leave the `imports` cell entirely and become an `imports_package` cell at 100%
  resolved-by-construction. That makes Go's coverage look better without resolving anything, which
  this campaign has repeatedly ruled is a false improvement.
- Sit beside: the `imports` GAP stays 5,119 and the fleet sees both facts. Safer, but leaves an
  apparent gap that a reader must know is already explained.

**My recommendation is "sit beside", and the `imports` GAP of 5,119 should be relabelled in the
coverage report as a declared structural class** — the same treatment `decorates`/`part_of` get for
being another language's population. That is a census change, not a schema change, and it is cheaper
than either of the above.

---

## 5. How many rows each option would actually close

| option | rows closed | genuinely external (should be DECLARED, not bound) | verdict |
|---|---:|---:|---|
| A — package symbol, directory-owned | 5,119 | 0 | **rejected**: `cleanupOrphanedFkRows` deletes it at every open (§2B) |
| B — package row in `brain_file` | 5,119 | 0 | viable but ~40 file-semantics queries to review; not worth it for one language |
| C — `imports_package` relation kind | 5,105 pairs (+14 duplicate rows) | 0 | **recommended**, additive, language-neutral |
| relabel the 5,119 as a structural class | 5,119 in the census | 0 | cheapest; no schema change |

**Zero of the 5,119 name a package that does not exist on disk.** All 237 directives resolve, so
none of these is a mis-declared external that should be DECLARED instead. The DECLARE path was
already applied to the other class: 3,379 rows *were* genuinely outside the module and are now
declared external on `brain_import.is_external` proof. The split is exhaustive and was verified:

```
in_module  GAP              5,119
external   declared_by_lane 3,379
external   policy           6,939
                            -----
                           15,437  = every Go import row in the store
```

---

## 6. What I did NOT do, and why

- **Did not add the symbol.** §2B is a hard refutation, not a preference.
- **Did not add `imports_package`.** It is a fleet-wide vocabulary change; one lane owning Go must
  not coin a relationship kind other languages will have to live with.
- **Did not pick a file to bind to.** 67 of 237 directories have >5 equally-valid candidates and the
  maximum is 429. Any pick is noise dressed as a resolution.
- **Did not rewrite the 5,119 `imports` rows.** They are a true statement about the source (the
  import exists and its target is a package) whose only defect is a missing entity.

## 7. Recommendation in one line

**Relabel first, schema later.** The 5,119 are a declared structural class (a package with no
entity), not a gap; that is a report change and is free. If the fleet wants package-level dependency
edges for real, add `imports_package` as an additive kind (Option C) — and do not put a symbol in
`brain_symbol` whose `file_id` is NULL, because `cleanupOrphanedFkRows` will delete it on the next
open without an error.
