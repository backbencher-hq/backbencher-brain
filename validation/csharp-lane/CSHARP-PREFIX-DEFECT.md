# C# — THE JAVA PREFIX DEFECT, FOUND AND FIXED (and why it is 358 rows here, not 2,562)

Store: `.tmp-csharp-lane/bb-head/projects/7353af29…/brain.db` (MEASURED, Dec 14 17:41)
Corpus: `.corpus2/newtonsoft`, commit `52fa3aef`, 951 `.cs` files
Repo HEAD: `652b560dd`

> **MEASURED vs PROJECTED is stated per table.** The fix and the arity pass are both in HEAD and
> both probe-measured; the store has NOT yet been re-posted this round (fleet lock held by
> `ts-guards` from 22:27 onward, and `with-index-lock.sh` correctly refuses).

---

## 1. THE PREFIX TEST THE BRIEF ASKED FOR — run first, on all 2,763

Java's defect: a guard refused a target external when **any declared package was a PREFIX** of it.
The analogous test on C#'s whole GAP, exactly as specified
(*"is the target's OWN namespace declared, or is any PREFIX a project TYPE?"*):

| test | rows |
|---|---:|
| **TOTAL GAP** | **2,763** |
| target's OWN namespace is a declared project namespace | **0** |
| a PREFIX of the target is a project TYPE | **0** |
| target is dotted at all | 435 |

So on the **bare** population the java discriminator adds nothing — those rows are `ConfigureAwait`
260, `Equal` 181, `GetValueOrDefault` 114, `base` 111 (member-position names), not namespaces.

## 2. BUT THE DEFECT IS THERE — in my own guard, on the 358 by_design rows

The brief's phrase *"parent-namespace refusals"* was the right lead. My `csharp-external-declaration`
pass refused a `using` target whenever ANY declared namespace sat **under** it, on the reasoning that
the project "occupies part of the space". Measured, that refused framework code:

| refused target | rows | what sits under it | declared by corpus? |
|---|---:|---|---|
| `System.Runtime.Serialization` | 124 + 124 | `System.Runtime.Serialization.Formatters` | child ONLY |
| `System.Diagnostics` | 54 + 54 | `System.Diagnostics.CodeAnalysis` | child ONLY |
| `System.Runtime` | 1 | `.Formatters`, `.CompilerServices` | children ONLY |

The corpus declares `namespace System.Runtime.Serialization.Formatters` (a polyfill) and declares
**NO exact** `namespace System.Runtime.Serialization` (verified by grepping every `.cs`). C# makes the
old guard wrong twice over:

1. **A `using N;` is NOT transitive to sub-namespaces.** The corpus writes
   `using System.Runtime.Serialization;` and `using System.Runtime.Serialization.Formatters;` as
   SEPARATE directives, on different lines, in different files.
2. **A namespace is not an artifact.** Polyfilling one type into a child does not make the parent
   project code.

## 3. THE FIX — java's rule, applied verbatim

A target is project code iff its **OWN** namespace is declared, OR a **PREFIX** of it is a project
**TYPE**. Implemented as `inProjectNamespaceTree` in `src/ast/csharp-external-declaration.ts`.

**MEASURED ON PROBE** (`.tmp-csharp-lane/probe/jfix.db`, a copy — not the store):

| | rows |
|---|---:|
| refused by the old parent guard, now declared | **358** |
| of which symbol-source `using` rows | 179 |
| of which file-level `using` rows | 179 |
| plus arm-2 qualified rows unblocked | 77 |
| **total newly declared external** | **435** |

## 4. FALSIFICATION — three positive arms, all 100.00%

| arm | population | target name ON the row's own line |
|---|---:|---:|
| newly claimed symbol-source parent rows | 179 | **179 = 100.00%**, 0 off |
| newly claimed file-level parent rows | 179 | **179 = 100.00%**, 0 off |
| arm-2 qualified rows | 269 | **269 = 100.00%**, 0 off |

**Negative control, both directions — the fix must not over-claim:**

| test | result |
|---|---|
| claimed rows whose target IS an exact project namespace | **0** |
| claimed rows naming any of the project's 6 own namespaces (`Newtonsoft.*`, `System.Diagnostics.CodeAnalysis`, `System.Runtime.CompilerServices`, `System.Runtime.Serialization.Formatters`) | **0** |

## 5. THE 677 ARITY-DECIDABLE OVERLOADS — implemented on authorization

The lead authorised reading the cited source line, so the instrument-class change is now in the lane.
It is **isolated in its own module** (`src/ast/csharp-overload-arity-rebind.ts`) so the exception is
visible rather than blended into store-only passes.

**MEASURED ON PROBE:**

| outcome | rows | % of 2,358 |
|---|---:|---:|
| **resolved (arity selects exactly one overload)** | **677** | **28.71%** |
| ambiguous (same arity, differ by TYPE) | 1,300 | 55.13% |
| arity unreadable (multi-line call) | 380 | 16.12% |
| no matching overload | 1 | 0.04% |

**Rebind assertion:** resolved 45,986 → 46,663, **Δ = 677 == `out.resolved`** exactly.

**Falsification:**

| test | result |
|---|---|
| call expression ON the row's own line | **677 / 677 = 100.00%**, 0 off |
| target's OWNER == qualifier class | **677 correct, 0 wrong** |
| PLANTED row repointed to a class with no such overload | stays **UNBOUND** (scanned 2,358→2,357) |

## 6. TASK 3 — `argumentCount` in the analyzer IS a one-line change

Confirmed at `src/ast/real-csharp-analyzer.ts` (~line 2403), inside the block that already builds
`metadata: { csharpCallExpression: callExpr }`:

- `node` is in scope (it is the invocation-expression node), and
- `node.childForFieldName("arguments")` is already used 40 lines below at line 2442 for the
  render-host pass, so the API is proven in this file.

The change is one added metadata key beside the existing one:
`argumentCount: node.childForFieldName("arguments")?.namedChildCount ?? 0`.

**If wired, the arity pass becomes store-only** — all 2,358 become decidable without reading source,
and the 1,300 same-arity rows stay correctly ambiguous (they need types, which no key provides).
That retires this lane's instrument-class exception. **Wiring request is the lead's to make.**

## 7. WHAT IS PROJECTED vs MEASURED

| number | status |
|---|---|
| 358 parent-refused rows now declared | **MEASURED ON PROBE** — not yet in the store |
| 77 arm-2 rows unblocked | **MEASURED ON PROBE** |
| 677 arity rows | **MEASURED ON PROBE** |
| projected store row after a re-post | **PROJECTED** — see below |

PROJECTED store row (do NOT enter in the fleet table until measured):

```
edges 108,258 · resolved 44,166 · external 12,555 · by_design 48,774 · GAP 2,763
```
(resolved +677 from 43,489; external +435 from 12,120; by_design −677 −435.)

Internal coverage stays **40.17% → 40.80%**; NET **51.37% → 52.62%**.
