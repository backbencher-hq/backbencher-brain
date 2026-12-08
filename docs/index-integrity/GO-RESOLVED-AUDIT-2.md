# Go: "is resolved true" — round 2, current-code numbers and the `uses` ceiling

Round 1 (`docs/index-integrity/GO-RESOLVED-AUDIT.md`) measured 275 WRONG of 15,798 resolved on a
219-file consul subset. Two resolution fixes landed after that store was built — the r1 scoping
ordering fix (`4b4288db5`) and the C-family linkage guard (`f98c7fa77`) — so those numbers were
already stale when reported. This document carries the current-code measurement.

Store provenance, because an undated store is not evidence:
`data-cur219` built 2026-12-07 23:50 at HEAD `6574bd417`. Round-1 store `data-after` was built
21:01, i.e. **before** both fixes.

## Current-code audit (219-file consul subset)

| type | resolved | verified OK | WRONG | unverifiable |
|---|---:|---:|---:|---:|
| references | 3,590 | 3,446 | 108 | 36 |
| uses | 3,534 | 1,328 | 53 | 2,153 |
| contains | 3,350 | 3,350 | 0 | 0 |
| instantiates | 2,083 | 2,052 | 22 | 9 |
| calls | 1,660 | 1,486 | 0 | 174 |
| exports | 1,388 | 1,358 | 0 | 30 |
| mixes_in / implements / extends / overrides | 32 | 0 | 0 | 32 |
| **total** | **15,637** | **13,020** | **183** | **2,434** |

### What moved, and why

| type | WRONG before | WRONG now | delta |
|---|---:|---:|---:|
| uses | 84 | 53 | −31 |
| references | 150 | 108 | −42 |
| instantiates | 41 | 22 | −19 |
| calls / contains / exports | 0 | 0 | 0 |
| **total** | **275** | **183** | **−92** |

Resolved total fell 15,798 → 15,637, a drop of exactly **161** — the rows the locality decline
now correctly withdraws instead of leaving a cross-package binding standing. The lead's finding
that this was snapshot-only is confirmed: on current code those rows are no longer bound at all,
so they cannot be counted as either correct or wrong. They moved out of the population, which is
the right repair.

WRONG share of resolved fell from 1.74% to 1.17%.

## Shape A survives the r1 fix — 65 rows, and the store query cannot see them

This was the open question: does the r1 scoping pass already cover "stdlib-qualified reference
bound to a project symbol"? It does not. On the current-code store:

```
SHAPE A COUNT: 65   (instantiates 4, references 61)
```

Reproducer: `validation/go-lane/shape-a-repro.py`.

**Why the obvious store query returns 0.** The natural filter is

```sql
WHERE json_extract(metadata,'$.isStdlib')=1 AND target_symbol_id IS NOT NULL
```

which returns **0** on every store — and that zero is **empty by construction, not by absence**.
`isStdlib` / `stdlibPath` are published only on rows the analyzer left *unresolved*. When a row
binds to a project symbol the analyzer never publishes the claim, so the very metadata that would
let a store-side query find the defect is the metadata that is missing. Shape A has to be read
from the source line.

The evidence, verified at source on current code:

```
api/api.go:557    tlsClientConfig := &tls.Config{
                  bound to Config (struct) in api/api.go:350, confidence 0.8
                  qualifier tls imports crypto/tls — stdlib

api/api.go:804    client := &http.Client{
                  bound to Client (struct) in api/api.go:633
                  qualifier http imports net/http — stdlib

api/api.go:650    ret := make(http.Header)
                  bound to Header (property) in api/agent.go:510

api/api.go:209    ctx context.Context
                  bound to Context (method) in api/api.go:226   confidence 0.95

api/api.go:961    if _, ok := err.(net.Error); ok {
                  bound to Error (method) in api/api.go:107
```

Each names a package outside the project while binding a declaration inside it. That is wrong by
construction — the qualifier decides, and no project declaration can be what the line means.

## The `uses` ceiling: the deciding number is ZERO

The lead ruled receiver typing out permanently (26% reachable ceiling; 68.9% of leaves have
multiple declarations), so the question became: *is 2,153 unverifiable a coverage limit to accept,
or a real gap?*

Census: `validation/go-lane/uses-unverifiable-census.py`, every row of the type accounted for
(3,534 examined, buckets sum to 3,534, reconciles `True`).

```
 2,111  member-access: leaf IS a member somewhere (could be correct)
 1,322  bare-resolvable-by-package-rule
    58  only-callee-mention (calls pass owns it)
    35  qualified-by-import
     8  member-access: leaf declared ONLY at package level

 member-access rows examined                     : 2,119
   leaf has NO project declaration anywhere      : 0   <- coverage limit
   leaf IS a member somewhere (could be correct) : 2,111
   leaf declared ONLY at package level           : 8
```

**Zero.** Not one unverifiable `uses` row names a leaf that has no project declaration. Every one
of the 2,111 names something the project actually declares, so there is nothing the index could
point at that it is currently missing — this is a **coverage limit to accept and record**, exactly
as the lead suspected, and not a resolution gap to pursue. The number is stable across both
stores (2,197 pre-fix, 2,111 current).

The 8 rows in the last bucket are a different animal and were checked rather than assumed:
`conf.Autopilot` and `tt.fields.Addr` bind a member access to a name declared ONLY at package
level. **All 8 are corpus artifacts**, not defects: `Autopilot` is a field of
`testutil.TestServerConfig` in `sdk/testutil`, which the 219-file subset omits — the full corpus
contains it. They should disappear on the full-corpus run; if they do not, they are real.

## What this changes about the fix queue

1. **Shape A is the highest-value remaining fix and is not covered by r1.** 65 rows here on
   current code. The guard is a module for the lead to wire: a row whose recorded `qualifiedType`
   (or the qualifier read from the source line) names an import of that file which is a stdlib or
   external path, and whose resolved target is a project symbol, is wrong regardless of confidence.
2. **The locality decline fix worked** — 161 rows withdrawn, −92 WRONG, no new WRONG introduced.
3. **`uses` needs no more resolution work.** Record the ceiling: 2,111 rows are member accesses on
   a leaf the project declares; receiver typing is the only thing that could close them and it is
   ruled out. 0 rows name an undeclared leaf.

## Still open

The 1,731-file full-corpus run on current code is in progress. Round-1 numbers for the old
`/tmp/bb-go-lane` store (47.9% WRONG) are a **pre-fix snapshot and must not be quoted**; the
`data-full` store is an aborted 180-file partial (resolved = 0) and is not evidence of anything.
