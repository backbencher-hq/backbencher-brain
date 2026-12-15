# GO — STANDING HAZARD: AN IMPORT ALIAS IS NOT ITS PACKAGE NAME

**Recorded 2026-12-15. Applies to every Go pass, not only the ones shipped so far.**

## The hazard

Go renames imports. A file may write:

```go
import log "github.com/hashicorp/go-hclog"
```

So the qualifier in `logger.Named` / `log.Logger` is **not** necessarily the standard-library package of
that name. In the nomad corpus:

| qualifier | binds to | files |
|---|---|---:|
| `log` | `github.com/hashicorp/go-hclog` | **110** |
| `log` | real stdlib `log` | **6** |

**`log` means hclog in 110 files and the standard library in 6.** Any pass that decides externality from
the qualifier's SPELLING is relying on a coincidence in 110 of 116 files.

Measured over 15,437 Go import bindings: **1,048 are aliased**, and **2 are dangerous** in this sense —
the alias spells a stdlib top-level while the path is a different package:

```
log    -> github.com/hashicorp/go-hclog     110 files
plugin -> github.com/hashicorp/go-plugin     33 files
```

## The rule

**Resolve a qualifier through the file's own `brain_import` edge. Never classify on the spelling.**

A pass that reads the import edge gets the right answer for `log`, `plugin`, `iradix`, `memdb`,
`multierror` and every other alias for free. A pass that reads the spelling is wrong in 110 files for
one name and cannot know it.

## Where this has already bitten, and where it was handled

| pass | exposure | outcome |
|---|---|---|
| `go-stdlib-promoted-method` (1,150 claims) | reads a declared TYPE's first segment | **0 tainted** — no `log.*` or `plugin.*` type survived into the landed set; verified by re-deriving each claim's binding from `brain_import` |
| `go-same-package-rebind` (15,271) | none — never consults a qualifier | **0 wrong**; every target is in the caller's own directory (15,271/15,271) |
| `go-external-qualifier` (5,962) | reads the qualifier | **0 wrong**; `externalSpecifier` matches the file's actual import binding for **5,962/5,962**, including the **391** rows that DO use an aliased qualifier (`iradix` → go-immutable-radix/v2, `memdb` → go-memdb, `multierror` → go-multierror) |

## The corroboration that makes this worth recording

The alias test and the ownership test are **independent instruments**: one derives the binding from
`brain_import` (the file's own import statement), the other from the project's package/type table.
Run against the pre-ownership-fix store, the alias test found **13 false claims** — `structs.AllocMetric`
×6, `structs.CSIVolume` ×6, `structs.Evaluation` ×1 — which are **the same 13 rows** the ownership fix
targeted. Two instruments, one answer.

## Related rules, for the same reason

1. **A shared first segment is not ownership** (the `structs.*` defect): `GO_STDLIB_TOP_LEVEL` contains
   `structs`, and nomad has 117 directories named `structs`. Ownership is package **and** type.
2. **A namespace suffix is not ownership** (java's defect): a declared package that is a PREFIX of a
   target does not own targets under it.
3. **A same-file name is not ownership** (go's inverse): a declaration in the file does not own a member
   reached through a base variable.
4. **An alias is not its natural name** (this document): the qualifier's spelling does not identify the
   package.

All four are the same error wearing different clothes: **inferring ownership from a name instead of
reading the evidence that records it.**
