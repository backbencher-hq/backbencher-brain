# RESOLUTION FIX PLAN — from 36% to 63%, and where the rest actually is

**The goal, stated correctly.** Not "bind more". Binding more by name is exactly how the false
bindings got there (the P0-2 gates exist because of it). The goal is:

> **resolved ∪ declared-external = 100%**, and every remaining row carries a named, typed reason.

An edge is not a failure because it has no target. It is a failure when the index **cannot say
why**. Today 62,119 unresolved edges name a dependency the analyzer already proved external, and **297,065
rows carry a `bindingBasis` for a binding that was then withdrawn** — the store says "I decided" and
"I never decided" about the same row. Those are defects, not gaps.

Measured on the reference store (775,926 relationships · 373,947 unresolved referential).
**Three of the four items below are code; the fourth already shipped and only needs a reindex.**

| # | defect | rows | fix cost |
| --: | --- | --: | --- |
| **0** | **the store is 19 hours / 4 resolver commits behind HEAD** | **128,381** | **a reindex, no code** |
| **1** | **withdrawal leaves the decision visible but the target gone** | **297,065** | one `SET` in each withdrawal path |
| **2** | **a proven external dependency is refused instead of declared** | **62,119** | one statement in one gate |
| **3** | **a member call whose name resolves to exactly one member is still withheld** | **26,325** | one new resolver tier |

---

## Defect 1 — the withdrawal destroys the evidence and leaves the answer blank

`src/ast/member-owner-resolution.ts:224` and `:263` do:

```sql
UPDATE brain_relationship SET target_symbol_id = NULL, is_cross_file = 0 …
```

They null the target and **do not touch `bindingBasis`**. Measured:

| state | rows |
| --- | --: |
| target NULL **and** `bindingBasis` present | **249,823** |
| target present **and** no `bindingBasis` | 118,694 |
| `isExternalTarget` **and** `bindingBasis` present | 47,242 |

The withdrawal itself is **correct** — `resolveMemberTargetsByOwner` refuses a member call whose
receiver type was never proved, which is the right call. The defect is that it throws away a
*decided* answer and produces **no replacement**, and the metric can no longer tell the two apart.
`428,517` rows are mislabelled by one of the three states above.

**Fix 1a — make the withdrawal honest (0 edges, but every number after this becomes readable).**
In both withdrawal statements add `metadata = json_set(json_remove(COALESCE(metadata,'{}'),
'$.bindingBasis'), '$.bindingPolicy', 'withdrawn-unproven-receiver')`. Then the census stops
counting a refused-but-decided row as "the resolver never found it". **This one change is what makes
"how many are resolved" a question the store can answer at all.**

## Defect 2 — an external dependency is refused, not declared (62,128 rows, one statement)

`src/ast/parallel-indexer.ts:4101` refuses rows carrying `importedBinding` with a non-relative specifier:

```sql
SET target_symbol_id = NULL, … ${tag("refused-external-claim")}
```

Measured on those same rows (the `importedBinding` half of the predicate, which is the large one):

| specifier | rows |
| --- | --: |
| `node:*` — proved builtin by `isBuiltinModule`, and the edge already says `isStdlib` | **48,354** |
| bare package (`lodash`, `vitest`, …) | **13,769** |
| relative / absolute (should never be refused — 5 rows are) | 5 |
| **total** | **62,128** |

The gate's other four predicates are smaller and must be handled separately, not swept in:
`isExternalTarget` **23,324**, `isStdlib` **14,482**, `isFieldAccess` **6,355**,
`isPackageQualified` **2** (the five predicates overlap, so they sum to 58,793 refused rows rather
than to five disjoint populations). Every
one of them is *already a claim the analyzer made*; the defect is that the gate turns a decided row
into an undecided one.

The analyzer has *already proved* the binding comes from outside the project and says so on the
edge. Refusing it is correct; **leaving it as "unresolved" is false** — it is the strongest
externality claim the index holds, and 16.6% of the unresolved referential population is that
claim being discarded.

**Fix 2 — declare instead of refuse.** Replace the NULL with:

```sql
SET target_symbol_id = NULL,
    metadata = json_set(COALESCE(metadata,'{}'),
                        '$.isExternalTarget', 1,
                        '$.externalReason', 'imported-from-external-module',
                        '$.externalSpecifier', json_extract(metadata,'$.importedBinding.specifier'),
                        '$.bindingPolicy', 'declared-external-import')
```

**Expected: 373,947 → 311,828 unresolved referential (−16.6%)** — 62,119 of the 62,128 rows are
referential and the other 9 are `imports`/other types, which the same statement moves too. No new inference, no new false
binding: the row moves from "we failed" to "we proved this is outside the project", which is what
the analyzer already wrote in the metadata. **This is the single highest-yield change in the plan
and it is one statement.**

## Defect 3 — a member name that resolves to exactly one declaration is withheld anyway

The name model only ever asks *"how many symbols in the whole project have this name"*. For a
method it never asks *"how many **members** have it"*. Measured across 167,345 unresolved member
calls:

| class | rows |
| --- | --: |
| callee leaf is **not a member anywhere** | 68,964 |
| leaf **is a member**, and the name is declared **exactly once** among members | **26,325** |
| leaf is a member, declared in **exactly one file** | 35,574 |
| leaf is a member declared in the **calling file** | 11,960 |

`push` has 12 declarations and stays ambiguous — correctly. But 26,325 calls name a member that
exists once in the entire project, and the store's name model cannot see that because it counts
`brain_symbol` by `name`, not `owner_symbol_id`. That is the same evidence class as `r2-bare-name`,
one level down.

**Fix 3 — add a member tier to the resolver, ranked below `r2-bare-name` and above withdrawal:**
bind when the leaf matches the name of exactly **one** symbol with `owner_symbol_id IS NOT NULL`.
Write `bindingBasis = 'member-unique'`. **Estimated +18–26k**, the spread being rows that also
resolve through `this` (defect 4) — measure, do not add.

## Defect 4 — ALREADY FIXED IN HEAD; it is a REINDEX, not code

**This one I got wrong in the first draft of this plan, and the correction matters more than the
original claim.** `this.member` binding shipped at `e3292553e` (2026-12-05 12:22) in
`src/ast/member-owner-resolution.ts:671-745`. The channel walks
`source_symbol_id → owner_symbol_id` and binds through the caller's own enclosing class. Its own
commit message measures it on a copy of the live store: **`this.method` bound 0 → 10,425, unbound
10,484 → 59.**

The 10,484 I measured as "unresolved `this.member`" is **exactly that population** — the fix exists,
the store predates it. The store was indexed **2026-12-04 22:03**; four resolver commits landed
after it:

| commit | landed | what it fixes | rows waiting |
| --- | --- | --- | --: |
| `e3292553e` | 12-05 12:22 | `this.method` via `owner_symbol_id` | ~10,484 |
| `14217ff4a` | 12-05 16:32 | L-2 containment (non-code guard) | **117,897** |
| `0a1076000` | 12-05 18:44 | L-4 duplicate containment | — |
| `032adf70a` | 12-06 00:24 | RV-B-2 same-file scope | — |

**So Phase 0 is a reindex, and it is worth 128,381 rows before a single line is written.**

## The plan, in four phases

**Phase 0 — REINDEX. No code.** The store is 19 hours and four resolver commits behind HEAD. Against
it: 117,897 containment rows refused by a guard L-2 already scoped, and 10,484 `this.member` calls a
channel already built. A fresh `bb index` re-derives both. **Cost: ~1 hour. Expected: −128,381
unresolved with zero code risk.** Any plan that starts with code and skips this is measuring the old
resolver.

**Phase 1 — Fix 1a, the instrument. One `SET` clause. ~0 edges, unblocks everything.**
`member-owner-resolution.ts:263` nulls the target but leaves `bindingBasis`. Measured at HEAD:
297,065 rows carry a basis for a target that is gone, and 118,694 bound rows carry none. Today the
store cannot distinguish *"withdrawn on purpose"* from *"never resolved"* — which is why every count
in this campaign has needed a hand-written caveat. Two statements, both in the withdrawal paths
(`:224`, `:263`): clear `bindingBasis`, write `bindingPolicy='withdrawn-unproven-receiver'`.
**This is not hygiene — it is the measurement instrument Phases 2 and 3 are judged with.**

**Phase 2 — Fix 2, the external claim. One statement. −62,119.**
`parallel-indexer.ts:4101` refuses rows carrying `importedBinding` from a non-relative specifier
instead of declaring them external. Measured: **48,354 are `node:*` builtins** the analyzer already
proved via `isBuiltinModule` and already stamped `isStdlib`; 13,743 are bare packages; **26 are
`#…` path aliases that must NOT be swept in** (they are project-local). Declare instead of refuse:
`isExternalTarget=1`, `externalReason='imported-from-external-module'`, keep the specifier.
**Zero new inference — the claim is already on the row.** Reference defeats: if a declared-external
row later resolves to a project symbol, the gate was right and the analyzer's claim was wrong; the
proof must check that no `node:*` row binds.

**Phase 3 — Fix 3, the member tier. ~−16,000 net.** The name model asks "how many symbols in the
project have this name" and never "how many *members*". Measured on 167,345 unresolved member calls:
**26,325 name a member declared exactly once project-wide** (net of Phase 0's `this.` recoveries,
~16,000). Add `bindingBasis='member-unique'` ranking below `r2-bare-name`.

### What is NOT in this plan, and why

- **The 190,116 `push`/`slice`/`filter` calls need receiver TYPING**, not a tier. `push` has 12
  declarations; no name-space rule can pick one. JavaScript, PHP and Go already have a
  `receiver-type` channel (`php-receiver-types.ts`, `go-receiver-types.ts`); **TypeScript — 95.8% of
  the fleet's referential unresolved volume — has none.** That is the real prize and the real work,
  and it must not be sequenced before Phase 1, or its results will land in a store that cannot
  report them.
- **`032adf70a` (RV-B-2 same-file scope) is already live and is in Phase 0, not a new tier.** It
  is named here only so nobody re-plans it as work.

### The honest ceiling, and the arithmetic

**Two partitions, and they must not be added together.** The `117,897` containment rows Phase 0
re-derives are NOT in the referential population — they are a separate type. Only `10,484` of
Phase 0's gain is referential.

**Referential only** (`calls/uses/references/instantiates` = 582,720 edges, currently
141,004 bound · 67,769 declared-external · 373,947 unresolved):

| phase | unresolved | resolved + external | share |
| --- | --: | --: | --: |
| today | 373,947 | 208,773 | **35.8%** |
| Phase 0 reindex (−10,484) | 363,463 | 219,257 | 37.6% |
| Phase 1 (instrument, −0 rows) | 363,463 | 219,257 | 37.6% |
| Phase 2 external declared (−62,119) | 301,344 | 281,376 | **48.3%** |
| Phase 3 member tier (−16,000) | 285,344 | 297,376 | **51.0%** |

**Whole graph** (775,926 relationships), which is the number a user sees in `bb stats`:

| phase | resolved + external | share |
| --- | --: | --: |
| today | 280,268 | 36.1% |
| Phase 0 reindex (+128,381) | 408,649 | **52.7%** |
| Phase 2 (+62,128) | 470,777 | 60.7% |
| Phase 3 (+16,000) | 486,777 | **62.7%** |

**So the honest answer to "most resolved correctly" is: 62.7% of the graph, 51.0% of referential
edges, after three phases.** Phase 0 alone — a reindex, no code — takes the whole graph from 36% to
53%, and it is the largest single move in this plan.

**What survives all three:** the 190,116 ambiguous-target calls (`push`, `slice`, `filter`, `get`).
`push` has 12 declarations; no name-space tier can pick one. **The step from 51% to a defensible
"most" is TypeScript receiver typing** — a per-lane analyzer programme, not a resolver tweak. It is
stated here so it cannot arrive as a surprise at the end of Phase 3.

**Rules for this work, unchanged:** lead-owned `parallel-indexer.ts`; `sqlite3` read-only for
measurement; every fix carries a before/after number on the live store, and a fixture that fails
when the fix is reverted. **No re-index is needed to measure Fixes 1a and 2** — both are statements
over existing rows, so they can be proven by re-running the census. That is the fastest path from
"no work moved" to a measured improvement.
