# Go: "is resolved true" — round 2, current-code numbers and the `uses` ceiling

Round 1 (`docs/index-integrity/GO-RESOLVED-AUDIT.md`) measured 275 WRONG of 15,798 resolved on a
219-file consul subset. Two resolution fixes landed after that store was built — the r1 scoping
ordering fix (`58fdbac39`) and the C-family linkage guard (`77d5ae910`) — so those numbers were
already stale when reported. This document carries the current-code measurement.

Store provenance, because an undated store is not evidence:
`data-cur219` built 2026-12-07 23:50 at HEAD `e5a53123e`. Round-1 store `data-after` was built
21:01, i.e. **before** both fixes.

## Current-code audit (219-file consul subset)

| type | resolved | verified OK | WRONG | unverifiable |
|---|---:|---:|---:|---:|
| references | 3,590 | 3,431 | 117 | 42 |
| uses | 3,534 | 1,210 | 49 | 2,275 |
| contains | 3,350 | 3,350 | 0 | 0 |
| instantiates | 2,083 | 2,052 | 22 | 9 |
| calls | 1,660 | 1,486 | 0 | 174 |
| exports | 1,388 | 1,358 | 0 | 30 |
| mixes_in / implements / extends / overrides | 32 | 0 | 0 | 32 |
| **total** | **15,637** | **12,887** | **188** | **2,562** |

These supersede an earlier draft of this table that said 183 / 13,020 / 2,434. The difference is
a **false negative in this instrument that the guard exposed**: on
`func (l *Listener) getListener() net.Listener {` the audit scored the BARE receiver-type
`Listener` above the QUALIFIED `net.Listener`, judged the in-package receiver, and returned OK —
never examining the external selector the row is about. A qualified occurrence carries stronger
evidence than a bare one (the qualifier decides the package), so it is now preferred. Five rows
moved from OK to WRONG. The number I should have reported was 188.

### What moved, and why

| type | WRONG before | WRONG now | delta |
|---|---:|---:|---:|
| uses | 84 | 49 | −35 |
| references | 150 | 117 | −33 |
| instantiates | 41 | 22 | −19 |
| calls / contains / exports | 0 | 0 | 0 |
| **total** | **275** | **188** | **−87** |

Resolved total fell 15,798 → 15,637, a drop of exactly **161** — the rows the locality decline
now correctly withdraws instead of leaving a cross-package binding standing. The lead's finding
that this was snapshot-only is confirmed: on current code those rows are no longer bound at all,
so they cannot be counted as either correct or wrong. They moved out of the population, which is
the right repair.

WRONG share of resolved fell from 1.74% to 1.20%.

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

## The `uses` ceiling: 8 of 2,119 name no project member — and 66.7% are ambiguous

The lead ruled receiver typing out permanently (26% reachable ceiling), so the question became:
*is `uses` unverifiable a coverage limit to accept, or a real gap?*

Census: `validation/go-lane/uses-unverifiable-census.py`. Every row of the type accounted for —
3,534 examined, buckets sum to 3,534, reconciles `True`.

```
 2,111  member-access: leaf HAS a member declaration (in principle reachable)
 1,322  bare-resolvable-by-package-rule
    58  only-callee-mention (calls pass owns it)
    35  qualified-by-import
     8  member-access: leaf has NO project MEMBER (coverage limit)

 member-access rows examined            : 2,119
   leaf has NO project MEMBER           :     8   <- coverage limit
   leaf HAS a member declaration        : 2,111   <- in principle reachable
```

**A correction to my own first attempt at this census, recorded because it matters.** My first
version bucketed on "the leaf has no project declaration anywhere" and reported **0**. That zero
was **vacuous**: for a RESOLVED row the bound target *is* a `brain_symbol` row bearing that name —
verified, 0 of 3,534 rows have a target that is missing or whose name disagrees with the leaf. The
bucket could only ever fill from a dangling target id, which is a store-integrity failure, not a
resolution question. Measuring it told the lead nothing.

The answerable question is what KIND the declaration is. A member access can only denote a
property/method/field, so the number that matters is: **how many name a leaf the project declares
only outside any receiver?** That is **8 of 2,119** — and those 8 are the ones a receiver-typing
pass could never reach, which is exactly the ceiling the lead posited.

The remaining 2,111 do have a member declaration to navigate to, but the multiplicity explains why
receiver typing would not have rescued them:

```
  706 rows name a leaf with 1 declaration
  372 rows             2        138 rows        3
  134 rows             4        769 rows       5+
  -> 706 of 2,119 (33.3%) name a UNIQUE declaration
  -> 1,413 of 2,119 (66.7%) are AMBIGUOUS
```

66.7% ambiguous reproduces the lead's own 68.9% figure independently, from a different store and
a different method.

The 8 coverage-limit rows were checked rather than assumed, and **all 8 are corpus artifacts**:
`conf.Autopilot` is a field of `testutil.TestServerConfig` in `sdk/testutil`, which the 219-file
subset omits. The full corpus contains it, so on a complete index this bucket should be **0** —
a hard zero, not a vacuous one, because the bucket is now shown able to fill (see falsification).

**Falsification of the census.** Demoting the member declarations of three frequent leaves
(`c`, `LastIndex`, `params`) to a non-member kind moved **296 rows** from "HAS a member
declaration" into "NO project MEMBER" (8 → 304). The census responds to the store in the direction
its own rule predicts, so its 8 is a measurement and not an artifact of the bucketing.

## The guard, and why the rule was dead code

`src/ast/go-qualified-external-guard.ts`, committed as `5048b31f7`, not yet wired into the indexer.

The decisive finding is not that Shape A exists — it is **why a correct fix did not remove it**.
`refuteGoBinding` in `src/ast/go-package-locality.ts` already returns
`qualified-by-external-import` for this exact shape, and unit-tests confirm it does. But:

- **no file in `src/` or `script/` imports `go-package-locality.ts`.** The module is dead code.
  `parallel-indexer.ts` mentions it in a comment — "the pure decision logic lives in
  `go-package-locality.ts` so a gate can call it" — but nothing calls it.
- the wired `applyGoPackageLocality` **skips every expression containing a dot**, on the stated
  belief that "`pkg.X` is decided by the qualifier's import path and belongs to a different
  rule". That rule was never written.

So a tested, committed predicate was unreachable. The guard supplies only the missing half — the
row query, the per-file import map, and the verdict application — and calls `refuteGoBinding` so
the two call sites cannot drift. Undecidable imports are counted `noProof` and left alone; `null`
is never treated as a refutation.

End-to-end on a copy of the real store:

```
scanned 10,860   withdrawn 75   otherPackage 57   noProof 6,027   noExpression 4,701
resolved 15,637 -> 15,562     WRONG 188 -> 120     verifiedOK 12,887 -> 12,887
verifiedOK lost: 0
```

**Zero correct bindings lost, 68 wrong removed.** `otherPackage: 57` is counted but not withdrawn
— an in-module qualifier naming the wrong package is a different shape.

## What this changes about the fix queue

1. **Shape A is the highest-value remaining fix and is not covered by r1.** 65 rows here on
   current code. The guard is a module for the lead to wire: a row whose recorded `qualifiedType`
   (or the qualifier read from the source line) names an import of that file which is a stdlib or
   external path, and whose resolved target is a project symbol, is wrong regardless of confidence.
2. **The locality decline fix worked** — 161 rows withdrawn, −92 WRONG, no new WRONG introduced.
3. **`uses` needs no more resolution work.** Record the ceiling: of 2,119 member-access rows,
   **8** name no project member at all (and all 8 are `sdk/testutil` artifacts expected to vanish
   on the full corpus), while 1,413 are ambiguous across multiple declarations. Receiver typing
   was the only thing that could have closed them and it is ruled out — this is a coverage limit,
   not a gap.

## Scope: what this table covers, and what it deliberately does not

**The table above is the 219-file consul subset, built 2026-12-07 23:50 at `e5a53123e`.** Every
number in it is dated, reproducible from a committed store snapshot path, and reconciled to its
own denominator.

**The full-corpus (1,731-file) row is ABSENT, on purpose.** A run was started on current code and
abandoned at 322/1,731: at load 19–24 with a dozen competing indexers on 8 cores it projected 4.7
hours, and the machine had ~6 GB free. That number would have been superseded by the next guard
landing, so publishing it would have cost hours to produce something already stale. An explicitly
absent row is honest; a population table measured three commits ago is not.

Two stores remain quarantined and must not be quoted: `/tmp/bb-go-lane` (pre-fix, 47.9% WRONG) and
`data-full` (an aborted 180/1,731 partial whose `resolved` count was 0 — a zero from a store that
resolved nothing is empty by construction, and it was cited once as evidence before being
withdrawn).
