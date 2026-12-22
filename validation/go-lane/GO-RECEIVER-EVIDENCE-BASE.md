# GO — THE RECEIVER-TYPING EVIDENCE BASE, AND THE NO-EXPRESSION CONSTRUCTS

**Measured 2026-12-14 on a copy of the live nomad store** (`.tmp-go-probe/fresh.db`, 405,994 rows).
Read-only; the fleet index lock was held by other lanes for this whole window, so nothing below is a
store write.

Two classifications the lead asked for, plus **one defect found in the wired module while doing them**.

---

## PART 1 — THE RECEIVER POPULATION: 7,004 rows, five shapes, five different needs

Scope: unbound Go rows carrying a `callExpression`/`selectorText` (so a receiver exists to analyse).

| shape | rows | % of 7,004 | what the analyzer would need |
|---|---:|---:|---|
| `receiver_undeclared` | **3,195** | 45.6 | **LOCAL-VARIABLE TYPING** — a parameter, `:=` local or chained selector. The declaration is inside a function body and the store carries no local scope at all. |
| `receiver_declared_ambiguous` | **2,045** | 29.2 | **THE CALLING SITE'S TYPE** — several fields share this name with different types, so only local-scope typing (or a per-file symbol table) can choose. |
| `receiver_declared_unique` | **1,113** | 15.9 | **NO NEW EVIDENCE** — the receiver name has exactly one declared type project-wide, so the field table already proves it. |
| `receiver_is_call_result` | **521** | 7.4 | **A RETURN-TYPE INDEX** — the receiver is a call, so its type is that call's declared result. `brain_symbol.return_type` already exists on functions/methods. |
| `receiver_is_package_import` | **125** | 1.8 | **ALREADY ANSWERABLE** — the qualifier is an import; `brain_import.is_external` decides it. |
| `no_receiver` | 5 | 0.1 | not a receiver question |

### The headline for the schema decision

**Only 4,756 of 7,004 (67.9%) need anything the store lacks** (local scope + calling-site typing +
a return-type index). **1,113 need no new evidence at all** — they are resolvable with the field table
the store already has, and their presence means the ambiguity guard is conservatively broad for that
subset. A receiver-type column would not help the 3,195 undeclared receivers, because their type is
not merely unrecorded — it is *not in the store's model*.

### Representative examples, read from the rows themselves

| shape | examples |
|---|---|
| undeclared | `tc.allowOps` · `tc.denyOps` · `tc.Allow` · `tc.claim` |
| ambiguous | `a.namespaces.Root` · `logger.Named` · `c.logger.Named` |
| unique | `a.nodePools.Root` · `a.variables.Root` · `iter.SeekPrefix` |
| call result | `a.namespaces.Root().Walk` · `radix.Root().Walk` · `c.logger.Named("node_updater").With` |
| package import | `json.Unmarshal` · `fmt.Errorf` |

---

## PART 2 — THE NO-EXPRESSION CONSTRUCTS: 1,734 rows, and the module is wrong about 920 of them

The wired pass counts **1,734** rows as `unresolved` — its test is "no `callExpression` AND no
`selectorText`". That test is **incomplete**, and the gap is measurable:

```
1,734  total counted as unresolved by the module
  920  DO carry metadata.qualifiedType — a recorded shape, ignored by the module's test
  814  carry no shape at all (the true analyzer debt)
```

### The 814 true analyzer debt, by construct

| construct | kind | rows |
|---|---|---:|
| `identifier_usage` | uses | 399 |
| `go_builtin_type_argument` | references | 312 |
| `go_type_argument` | references | 62 |
| `declared_type` | references | 22 |
| `return_type` | references | 9 |
| `go_channel_operation` | uses | 5 |
| `go_type_switch_case` | references | 3 |
| `go_struct_field` | contains | 2 |

All 814 carry a `line_number`, so the source position is known. **What each needs at emission**, read
from `real-go-analyzer.ts`, is the same one-line fix for every construct: the expression text is
available at the call site and is not written into metadata.

### The 920 the module **should not** be calling unresolved

They carry `qualifiedType`, e.g. `glint.TerminalRenderer`, `hcl.DiagnosticWriter`, `tc.serverEnabled`.
903 have a dotted qualifier. This is a **recorded** shape, and the module's `unresolved` counter
should not include it — the module is under-reporting its own resolvable population. See Part 3.

---

## PART 3 — A DEFECT IN THE WIRED MODULE, FOUND WHILE CLASSIFYING

`applyGoStdlibPromotedMethods` selects:

```sql
COALESCE(json_extract(metadata,'$.callExpression'),
         json_extract(metadata,'$.selectorText')) AS expr
...
if (!expr.trim()) { out.unresolved++; continue }
```

It never reads `metadata.qualifiedType`. So the 920 type-reference rows — which are not "no shape",
they are "a DIFFERENT shape" — are bucketed as analyzer debt alongside the 814 that genuinely have
nothing recorded.

**Consequence:** the reported `unresolved: 1,734` overstates analyzer debt by 920 rows, and the
genuinely unresolvable count is **814**. This does not move the GAP (neither class is dispositioned
either way), but it misdirects the analyzer work: a lane told "1,734 rows need emission fixes" would
look for 920 fixes that are not needed.

**The fix is a one-line widening of the expression picker**, and it belongs in the Lead's file — I have
not touched `src/ast/go-stdlib-promoted-method.ts`.

---

## PART 4 — WHAT I DID NOT DO

- **Did not run the store write.** The lock was held from 19:11 (ts-lib → s2-php-r1b) through this
  window. Every number above is read from a copy.
- **Did not disposition any of the 7,004 or 1,734.** These are classifications of what evidence would
  be *needed*, not claims that it exists. Writing a policy for a receiver whose type is unknown is the
  exact over-claim I reported in the Lead's first reconstruction.
- **Did not edit `dist/`.** The ambiguity fix (`2481ef2cd`) is in source but `dist/` still holds the
  previous winner-picking build; a `--post` right now would run stale code, and the build guard
  correctly refused a rebuild while an index held the lock.

---

## PART 5 — THE NUMBER THE RUN SHOULD PRODUCE

From the Lead's corrected copy proof: `1,163 declared` → GAP `8,778 − 1,163 = 7,615`.
My own prediction of 6,790 was wrong and I accept it: it counted 1,892 rows, of which 729 were
unprovable and ~23 provably false (the `*structs.*` rows marking nomad's own package external).

**7,615 is projected. It becomes measured with one run once the lock frees and `dist/` is rebuilt.**
