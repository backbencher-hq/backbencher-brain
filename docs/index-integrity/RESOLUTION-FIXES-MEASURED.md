# RESOLUTION FIXES — MEASURED RESULT (2026-12-06)

Two fixes implemented, both falsified against a reverted build, both applied to the live store
and measured before/after. One planned fix was **retracted on evidence** before it shipped.

The store: `<corpus-root>/.bb/projects/1d3d57103be91b8f9716d70199fe28a3f39245d9/brain.db`,
rebuilt with `bb index --post` (post-processing only, no re-parse) at HEAD + these two changes.

---

## The result

| metric | before | after | Δ |
| --- | --: | --: | --: |
| relationships | 775,926 | 775,928 | +2 |
| **bound** | 192,811 | **320,221** | **+127,410** |
| **declared external** | 87,457 | **149,554** | **+62,097** |
| **unresolved** | 495,658 | **306,153** | **−189,505 (−38.2%)** |
| resolved ∪ declared-external | 36.1% | **60.5%** | **+24.4 pts** |

**Referential edges only** (`calls`/`uses`/`references`/`instantiates`):

| metric | before | after | Δ |
| --- | --: | --: | --: |
| bound | 141,004 | 150,578 | +9,574 |
| declared external | 67,769 | 129,864 | +62,095 |
| unresolved | 373,947 | 302,280 | **−71,667 (−19.2%)** |
| resolved ∪ declared-external | 208,773 / 582,720 = **35.8%** | 280,442 / 582,720 = **48.1%** | +12.3 pts |

Both fixed populations verified to zero on the live store:

| specific defect | before | after |
| --- | --: | --: |
| unresolved `node:*` builtin imports | 48,354 | **0** |
| unresolved plain `this.member` calls | 10,484 | **59** |
| dangling `contains` edges | 118,032 | **219** |

`this.member` and `contains` dropped because HEAD already contained their fixes
(`e3292553e`, `14217ff4a`) and the old store predated them — not because of this work.

---

## Fix 1a — a withdrawal now says what it did

`src/ast/member-owner-resolution.ts`. Three withdrawal sites nulled `target_symbol_id` and left
`metadata.bindingBasis` untouched, so the store said "I decided this" and "I never decided this"
about the same row. Measured at HEAD on the old store: **297,065 rows carried a basis for a target
that was gone**, while **118,694 bound rows carried none**.

Two module-level constants now define the contract in one place:

- `withdrawMetadataSql(cause)` — `json_remove(…,'$.bindingBasis')` + `bindingPolicy='withdrawn-<cause>'`
- `MARKER_CLEAR_ON_BIND` — applied by every successful bind, so a marker cannot describe a row it
  no longer applies to

Causes are named per site: `owner-without-provable-member`, `unproven-receiver`,
`reconcile-owner-no-member`. On the live store **200,086 unresolved rows now carry a
`withdrawn-*` marker** and **zero rows carry a basis without a target**.

## Fix 2 — a proven external dependency is declared, not refused

`src/ast/parallel-indexer.ts`, new statement 2b immediately after the `refused-external-claim`
gate. The gate correctly refuses to bind a name the analyzer proved came from outside the project
(a `node:fs` `readFileSync` must never land on a local `readFileSync`). But it left the row with
no target **and no external claim**, so 62,119 referential edges read as failures.

Statement 2b re-labels those rows: `isExternalTarget=1`,
`externalReason='imported-from-external-module'`, `externalSpecifier`, `externalProof`,
`bindingPolicy='declared-external-import'`. **No inference** — the claim is already on the row.

Measured on the live store: **62,125 rows** carry `imported-from-external-module`, of which
48,354 are `node:*` builtins and the rest bare packages. The `#…` path aliases (26 rows) are
**excluded** because they resolve inside this project and declaring them external would be false.

## Fix 1b — a refusal marker now names the predicate that fired

`src/ast/parallel-indexer.ts`. The universal P0-2 gate tagged **every** row it refused
`refused-external-claim`, including the rows its last disjunct caught: `isFieldAccess = 1`, which is
a property READ (`this.length`), not an external claim at all. Measured on the live store:
**6,048 rows carried `refused-external-claim` while carrying NO external evidence whatsoever** — no
`isStdlib`, no `isExternalTarget`, no `importedBinding`, no `isPackageQualified`. 937 of them name a
symbol declared **exactly once** in this project, so "external" was not imprecise, it was false.

The predicate is unchanged (refusing a field read by name is still right — a field carries no
declaration identity), but it is now two statements, each naming what it found:
`refused-external-claim` for the four real external predicates, `refused-field-access` for the
field read.

| metric | before | after |
| --- | --: | --: |
| rows tagged external with no external evidence | 6,048 | **0** |
| rows tagged `refused-field-access` | — | 6,053 |
| bound / external / unresolved totals | 320,221 / 149,554 / 306,153 | **identical** |

Totals unchanged is the point: this fix moves no edge. It stops the one column every audit filters
on from asserting something false about 6,048 rows.

## Fix 3 — RETRACTED, and why

The plan proposed a "member-unique" tier: bind a member call when exactly one member in the
project carries that name. **It was withdrawn before shipping**, because measurement showed it
would bind guesses:

Of 51,290 member calls that would have qualified, **42,957 (83.7%) carry
`typescriptUnresolvedReceiver = 1`** — the analyzer explicitly recorded that it could not prove
the receiver's type. The withdrawal pass refuses exactly those, and its own source states the rule:

> "A method/property spelling on an untyped receiver cannot identify a declaration,
> **even when the project has only one same-named candidate.**"

Binding them would raise the resolved count and lower the graph's honesty — the L-1 defect class
(`errors.New` → `session.New`). The fixture now asserts the **opposite**: an unproven receiver
stays unresolved *and named*.

## AB-15 — the gate had the same defect, and a sibling lane closed it

Fix 1a fixed the three WITHDRAWAL paths. It did not touch the P0-2 gate — this campaign's most
repeated defect shape, a fix that landed at one of N sites. The gate only ADDED a policy tag, so a
row bound by `r2-bare-name` and then refused still carried `bindingBasis: "r2-bare-name"` with a NULL
target: the store claiming to know how it chose a binding it had just removed. Closed in `d5cb08276`
(`tag()` and Fix 2's declaration now `json_remove` the basis as they write the policy).

Live store after both: **1** contradictory row remains (a `calls`/`trim` row whose basis survived a
non-gate path), down from 297,065 at HEAD before this work.

## Falsification

`script/xl/verify-resolution-fixes.mts` — 10 checks, all passing. Every arm was proven
load-bearing by reverting the change and confirming the gate goes red:

| reverted | result |
| --- | --- |
| Fix 2 (`AND 1=0` on statement 2b) | **2 FAIL** — `isExternalTarget` null, reason null |
| Fix 1a (drop `json_remove` of basis) | **1 FAIL** — 1 contradictory row |
| Fix 1b (fold field-access back under the external tag) | **1 FAIL** — 1 row tagged external with no external evidence |
| neither | 12 pass |

**A vacuous arm was caught and repaired.** The first Fix 1b arm passed on the BROKEN build, because
the fixture emitted no `isFieldAccess` row at all — a check that cannot fail is not evidence. Adding
a field-read case (`Box.length`) to the fixture made the arm fail on the reverted build and pass on
the fixed one. Recorded here because the same trap is waiting for every future arm.

Each fix also carries a negative control that passes on a broken build: a relative import must
never be declared external, and a `twice`-declared member must stay unresolved.

## Regression check

`script/m65/verify-refresh-resolution.ts` reports 56 failures and
`script/m65/verify-edge-kind-scoping.ts` reports 2. **Both fail with an identical failure set on
clean HEAD** (verified by stashing this work and re-running) — they are pre-existing and unrelated
to resolution. `verify-graph-blindspots.ts` and `verify-import-resolution.ts` pass.

---

## The ambiguous / absent split (the goal's remaining terms)

The unresolved 306,153 partition by **why** the name did not bind, which is the distinction that
decides whether any name-space rule can touch it:

| verdict | rows | meaning |
| --- | --: | --- |
| **ambiguous** — the name has 2+ declarations in this project | 184,373 | a name rule may not choose between them |
| **absent** — the name is declared nowhere in this project | 91,517 | nothing to choose |
| **repairable-unique** — exactly one declaration exists | 26,390 | *looks* bindable, and is not |

The last row is the important one. Of those 26,390, **24,539 carry a `withdrawn-*` marker** — the
receiver was never proved, so binding by unique name is the guess Fix 3 refused. Only **1,851** lack
a withdrawal marker, and inspecting those shows **1,850 are deliberate gate refusals**
(1,214 `refused-external-claim`, 329 `refused-non-code-target-language`, 307
`refused-cross-language-leaf`). **The name-space resolver is exhausted: there is no leftover
correct binding reachable by name.**

That is why the remaining work is not a resolver rule. The 184,373 ambiguous rows need the receiver's
type (`arr.push` vs `path.join`); the 91,517 absent rows are mostly platform methods on local
receivers (`stack.push`, `text.includes`, `"x".padStart`) that a type would also resolve.

## What this does NOT fix

**302,280 referential edges remain unresolved.** Named breakdown on the live store:

| state | rows |
| --- | --: |
| `withdrawn-*` (receiver never proved) | 200,086 |
| refused by a gate | 13,617 |
| unresolved with no reason recorded | 92,450 |

The 200,086 withdrawn rows are the real target, and they need **receiver typing**, not a
name-space rule: `arr.push`, `path.join`, `str.slice`. JavaScript, PHP and Go each have a
`receiver-type` channel (`php-receiver-types.ts`, `go-receiver-types.ts`); **TypeScript has none**,
and TypeScript is 95.8% of the referential unresolved volume. The variant that would help is a
receiver-type pass in `real-typescript-analyzer.ts` — a per-lane analyzer programme, not a
resolver tweak.

Also unchanged: **81,988 bound referential rows still carry no `bindingBasis`**, because they were
bound by the eager insert-time path rather than a deferred resolver strategy. Fix 1a covers the
withdrawal paths; labelling the eager path is separate work.
