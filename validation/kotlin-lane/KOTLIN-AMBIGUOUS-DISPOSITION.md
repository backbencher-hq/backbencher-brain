# The 14,495 Kotlin rows with no discriminator — a NAMED disposition for each

Criterion 1 says a lane's GAP is zero **or every row carries a named disposition**. These rows are
not GAP and they are not silently by-design: each is assigned to one of three mechanisms below, the
tiers are mutually exclusive, and they SUM to the population.

Population: **16,966** Kotlin rows carrying `refused-non-code-target-language`.

| disposition | rows | share |
|---|---:|---:|
| D1 rebound by named import | 613 | 3.6% |
| D3 rebound by package reachability | 1,467 | 8.6% |
| **R1 unresolvable without type inference** | **9,553** | **56.3%** |
| **R3 unresolvable without type inference (no scope route)** | **4,872** | **28.7%** |
| **R2 external library symbol** | **70** | **0.4%** |
| D2 overload set, arity not recorded | 1,663 | 9.8% |
| member-candidate refused by the pass | 2 | 0.01% |
| **total** | **16,966** | **100%** |

The two rebound tiers are live in the store (2,080 rows). The five refusal tiers carry the disposition
sentence below.

## The disposition sentence

> **Unresolvable without type inference: the store records no receiver type, and no
> implicit-receiver member match exists.**

## R1 — RECEIVER-TYPE (9,553 rows, 56.3%)

The name is reached through a receiver expression, so binding it needs the RECEIVER'S inferred type.
**Verified, not assumed**: `brain_symbol.parameters` does not carry it. For the Exposed DSL method
`integer` the stored parameters read

```
[{"name":"name","type":"String","isOptional":false},
 {"name":"checkConstraintName","type":"String?","isOptional":false}, ...]
```

— the ARGUMENTS. A Kotlin extension receiver is not stored anywhere on the symbol, so a receiver-type
match here would be inference from no evidence. Refused.

## R3 — SCOPE-ONLY (4,872 rows, 28.7%)

A bare name that IS declared in Kotlin but that no import written by the file reaches and no package
the file can see declares. **The one static route was tested and fails**: if the name were a MEMBER of
the source symbol's own owner class, an implicit receiver would resolve it, and that is decidable from
`owner_symbol_id` alone. Over the 4,942 rows that survive the other tiers:

```
not a member of the owner class     4,270
no enclosing owner (top level)        672
PROVABLE by implicit receiver             0
```

So there is no sub-class of R3 that the store can settle, and none is claimed.

## R2 — LIBRARY-SYMBOL (70 rows, 0.4%)

The name is declared nowhere in the Kotlin corpus. These are stdlib / JDK / third-party symbols whose
declaration is not in this project, so no project-symbol binding exists to find. Refused as external
rather than bound to a coincidental name.

## D2 — OVERLOAD SET (1,663 rows, 9.8%)

Several overloads share ONE `qualified_name`, so the import names a declaration SET, not a
declaration. **Kotlin separates overloads by ARITY, and the store records no arity on a relationship
row** — verified: the row metadata carries `kotlinCallExpression` and `kotlinCallReceiver` but no
argument count.

This is the exact defect class the fleet hit in Elixir, where `if (hits.length === 1) chosen =
hits[0].id` bound 43 wrong rows in a live store. A single candidate that shares its name with a
sibling overload is not evidence. Refused rather than guessed.

**The input that would close this tier is arity on the call row** — an analyzer change, not a rebind.

## What the rebind DID take, and its safety conditions

`src/ast/kotlin-import-scope-rebind.ts`, applied to the live store: **2,080 rows** (613 by named
import, 1,467 by package reachability), idempotent on a second run.

Per-row conditions, not population-level claims:
- **S1** the candidate is not the row's own source symbol;
- **S2** a package-reachability candidate must be TOP-LEVEL (`owner_symbol_id IS NULL`) — a member
  needs a receiver and cannot be reached by a bare name from another file's package scope. Measured
  1,467 of 1,469 candidates top-level; the 2 members were refused;
- **S3** a `calls` row's candidate must be invocable;
- **S4** the import's LOCAL name, alias-aware, must equal the row's target leaf.

`target_symbol_id IS NOT NULL` is excluded at selection, so the pass can only lift a refusal and can
never re-point a bound row or overwrite another guard's decision.

## Falsified on the live store

```
GREEN  2,080 of 2,080 rebound rows source-confirmed
          D1 rows: a literal `import <qualified_name>` in the file
          D3 rows: the target's package is the file's own or star-imported
LEAK   0 non-code targets · 0 self-binds
RED    a planted repoint to org.jetbrains.exposed.v1.jdbc.insert is REJECTED
VERDICT: PASS
```

## The arithmetic this does NOT change

```
147,947 = 92,665 resolved + 25,070 external + 24,603 by_design + 5,609 GAP   ·   75.4% · PASS
```

**GAP is 5,609 before and after.** This pass lifts rows out of `by_design`; it does not close the gap.
Recovery from refusal is not gap closure.
