# GO — THE RETURN-TYPE AND AMBIGUITY POPULATIONS, MEASURED BEFORE ANY BUILD

**Measured 2026-12-15 on a copy of the live nomad store** (`.tmp-go-probe/fresh.db`, 405,994 rows).
The fleet lock was held by another lane for the whole window; nothing below is a store write.
Companion scripts: `script/m14/go-return-type-measure.ts`, `go-samefile-discriminator.ts`,
`go-samefile-soundness.ts`, `go-alias-hazard.ts`.

---

## 0. THE FLEET-WIDE HAZARD — GO IS CLEAN

```sql
SELECT COUNT(*) FROM brain_relationship
WHERE target_symbol_id IS NOT NULL
  AND json_extract(metadata,'$.bindingPolicy') LIKE 'withdrawn-%';
-- 0
```

**Go: 0** bound rows carrying a withdrawal policy. TypeScript's 294,494 is not a Go shape; Go matches
ruby and kotlin at zero. No action.

---

## 1. THE 521 CALL-RESULT RECEIVERS — ONLY 6 ARE DECLARABLE

The lead expected the return-type index to bind all 521. I measured the whole receiver population
(7,004 rows) and split the call-result class precisely. **517 rows have a call-shaped receiver**
(the earlier 521 counted anything containing a paren; 4 were selector uses inside an argument list).

| verdict | rows | % of 517 | meaning |
|---|---:|---:|---|
| **resolvable_stdlib → DECLARABLE** | **6** | 1.2 | callee name unique in project, its declared return type is stdlib |
| resolvable_project_type | 131 | 25.3 | callee returns a PROJECT type (`*Set[T]`, `*colorstring.Colorize`) — correctly NOT external |
| ambiguous_return | 140 | 27.1 | several project callables share the callee name with DIFFERENT return types |
| no_callee_symbol | 238 | 46.0 | no project symbol carries the callee name — the callee is EXTERNAL |
| callee_has_no_return_type | 2 | 0.4 | the callee exists but declares none |

### Why it is 6 and not 521

The dominant shapes are not resolvable this way:

- `a.namespaces.Root().Walk` — `Root` is **external** (`go-radix`). The store has no symbol for it,
  so there is no return type to read. 238 rows.
- `now.Add(-10*time.Minute).UnixNano` — `Add` is a **method name shared by six project callables**
  with disagreeing return types (`time.Time`, `int64`, `error`, `*BlockedResourcesStats`, …). The
  receiver's real type is `time.Time`, but the store cannot tell WHICH `Add` this is without typing
  `now`. 140 rows. This is the ambiguity rule doing its job.

The 6 declarable rows are `f.T().Skip` / `f.T().Fatal` (`T` → `*testing.T`), `parsed.Addr().IsLoopback`
(`Addr` → `net.Addr`), and `alloc.DisconnectTimeout(now).After` (`DisconnectTimeout` → `time.Time`) —
each with a unique callee and a stdlib return type.

**Verdict: implementing the return-type pass is worth 6 rows, not 521.** I have not built it; a pass
that exists to move 6 rows is not worth the wiring and the regression surface. Reporting the
measurement, as instructed, rather than building to a number that the evidence does not support.

---

## 2. THE AMBIGUOUS 2,126 — THE SAME-FILE DISCRIMINATOR IS 39.8% EFFECTIVE, AND MOSTLY UNSOUND

### The broad test (as the lead proposed it)

| outcome | rows |
|---|---:|
| ambiguous receiver rows examined | 2,126 |
| narrowed to ONE type by a same-file declaration | 847 (39.8%) |
| ... and that type is stdlib (looked declarable) | 633 |
| file has NO declaration of the name | 1,270 |
| file declares it MORE THAN ONCE (still ambiguous) | 9 |

### Why 633 is wrong — the java defect mirrored

I split the 847 by receiver SHAPE before trusting them, and the split is the finding:

| receiver shape | ambiguous rows | narrowed | narrowed+stdlib | sound? |
|---|---:|---:|---:|---|
| **bare** (`l.Unlock`, `logger.Named`) | 1,231 | 136 | **54** | **SOUND** |
| **selector** (`h.lock.Unlock`, `c.allocLock.RLock`) | 895 | 711 | 579 | **UNSOUND** |

A declaration in the FILE does not own a member reached through a BASE variable. `h.lock` is a field
of `h`'s type; the file happening to declare some symbol named `lock` is a coincidence until proven
otherwise. That is precisely the java defect inverted — there a namespace PREFIX was mistaken for
ownership; here a same-file NAME is mistaken for ownership.

**Sound population: 54 rows, not 633.** That is the implementable count.

---

## 3. A NEW HAZARD I FOUND WHILE CHECKING: GO IMPORT ALIASES

Go renames imports: `log "github.com/hashicorp/go-hclog"`. So a qualifier that SPELLS a stdlib
top-level need not BIND to it. Measured over 15,437 Go import bindings:

```
aliased (qualifier != path's last segment):  1,048
DANGEROUS (alias spells a stdlib top-level but the path is not that package):  2
    log    -> github.com/hashicorp/go-hclog     110 files
    plugin -> github.com/hashicorp/go-plugin     33 files
```

**`log` means hclog in 110 files and real stdlib `log` in 6.** Any pass that decides externality from
the qualifier's SPELLING is relying on a coincidence here.

### Cross-check of the landed claims — and it CONFIRMS the ownership fix

Run against the applied copy (pre-ownership-fix, 1,164 claims), the alias test finds **13 false
claims** — and they are the SAME 13 `structs.*` rows the ownership fix targets, reached by a
completely different evidence path (the file's actual `brain_import` binding rather than the project's
package/type table):

```
*structs.Evaluation   ×1        qualifier 'structs' binds to github.com/hashicorp/nomad/nomad/structs
*structs.AllocMetric  ×6        ditto
*structs.CSIVolume    ×6        ditto
```

Two independent instruments agreeing on the same 13 rows is the strongest corroboration available
for the ownership fix (`64898eec5`), which reports 1,150 declared and 0 `structs.*` claims.

**No `plugin.*` or `log.*` claim survived into the landed set**, so the alias hazard has not poisoned
the 1,150. It is a hazard for the NEXT pass that reads a qualifier, not a defect in this one.

---

## 4. WHAT I DID AND DID NOT BUILD

| population | measured | built? | why |
|---|---:|---|---|
| return-type chain (521 expected) | **6 declarable** | **no** | 6 rows does not justify a new pass; the other 511 need external-callee or receiver typing |
| same-file discriminator (633 expected) | **54 sound** of 2,126 | **no** | 579 of the 633 are unsound by the same rule that fixed the field table |
| alias hazard | 2 dangerous aliases, 0 landed claims tainted | **n/a** | reported as a hazard for future qualifier readers |

Neither number matches the projection, and both differences are the finding. I did not build a pass to
make a count look larger.

---

## 5. THE POST DID NOT RUN

`script/with-index-lock.sh go-post` **REFUSED** — `erlang-first` took the fleet lock at 00:50:10. The
mutex did its job and no write occurred. `dist/` is current (rebuilt 00:50, carries `ambiguousType` and
`projectTypeNames`), the store has no `.index.lock`, and the post is ready to run the moment the lock
frees.

**Acceptance unchanged: `go GAP 8,778 → 7,628`** (1,150 declared). My measured extras, if they are ever
built, would take it to 7,628 − 6 − 54 = 7,568, and I do not recommend building for 60 rows.
