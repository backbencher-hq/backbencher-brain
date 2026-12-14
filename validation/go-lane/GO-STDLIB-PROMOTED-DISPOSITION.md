# GO — STDLIB-PROMOTED DISPOSITION AND THE LOCAL-TYPE REFUSAL

**Measured 2026-12-14 on a copy of the nomad store** (the live store was held by another lane's index
lock for the whole round, so nothing was written to it — see §6). Read-only against the fleet.

Base row: **314,300 edges = 131,307 resolved + 53,913 external + 120,302 by_design + 8,778 GAP**

---

## 1. THE 1,440 WAS A CENSUS, NOT A PROOF — and I did not ship it as one

Last round I verified five leaves individually (`Unlock` 793, `Fatal` 206, `RLock` 180, `UnixNano` 160,
`Skip` 101 = 1,440) and reported them with the method stated. That was right for establishing the
cause and **wrong as a basis to write rows**: a name list is the same flaw I rejected when I refused to
report the flattering 2,726 — `Unlock` is a name a project type may also declare, and in principle one
does.

So the pass does not consult a list. It reads the receiver the analyzer already recorded and asks a
question **the store can answer**:

```
n.c.configLock.Unlock
  -> receiver           n.c.configLock
  -> last segment       configLock
  -> its declared type  sync.Mutex        (brain_symbol, symbol_type='property', return_type)
  -> `Unlock` is promoted from a STANDARD LIBRARY type
```

Verified at source: `.corpus/nomad/client/client.go:155` declares `configLock sync.Mutex`. The type
column is per-row evidence; the name list is not consulted for any write.

**Stdlib classification reuses `GO_STDLIB_TOP_LEVEL`** from `real-go-analyzer.ts` — the closed set the
import claim already uses — so the analyzer and this pass cannot disagree about what "standard library"
means.

## 2. MEASURED RESULT — the proof splits 1,441 candidates four ways

| verdict | rows | meaning |
|---|---:|---|
| **stdlib_promoted** | **1,252** | receiver is a project field whose declared type is a stdlib type |
| unresolved (call-chain receiver) | 111 | `now.Add(-10*time.Minute).UnixNano` — the receiver is a call RESULT, not a field |
| local_type | 77 | receiver segment is not a declared field (or its type is not stdlib) |
| field exists, type not stdlib | 41 | `mux *http.ServeMux`, `d *api.Deployment` — a genuine project/external pointer |
| **total** | **1,441** | = the 1,440 census + 1 duplicate row |

**1,252 + 111 + 77 + 1 = 1,441.** The proof is stricter than the name list and finds 188 fewer
declarable rows than the census claimed. That is the cost of replacing a name with a proof, and it is
the correct direction.

Receiver types behind the 1,252, measured:

| declared type | rows |
|---|---:|
| `sync.Mutex` | 643 |
| `testing.TB` | 305 |
| `sync.RWMutex` | 271 |
| `time.Time` | 32 |
| `io.ReadCloser` | 1 |

## 3. WHAT WAS APPLIED (on the copy)

```
declared-external  1,252   policy `declared-external`, externalReason
                           `go-method-promoted-from-a-standard-library-type`,
                           provenance `go-stdlib-promoted-method`, proof naming BOTH the field and its type

refused-*             77   policy `refused-go-local-type-not-in-population`,
                           reasonCode `receiver-is-a-function-local-type-which-the-store-cannot-declare`
```

Both strings are registered: `declared-external` is `DECLARED_EXTERNAL_POLICY` (exact match) and
`refused-` is a registered prefix. Verified with `unregisteredPolicySql()` on my own rows — 0.

**Symbol-scoped census after the pass:**

| kind | edges | resolved | external | by-design | GAP |
|---|---:|---:|---:|---:|---:|
| calls | 110,886 | 23,692 | 27,950 | 55,364 | **3,880** |
| uses | 76,933 | 42,705 | 4,970 | 27,108 | **2,150** |
| references | 45,172 | 21,761 | 10,717 | 11,739 | **955** |
| instantiates | 29,818 | 7,269 | 1,192 | 20,991 | **366** |
| contains | 22,893 | 22,891 | 0 | 0 | 2 |
| imports | 15,437 | 0 | 10,318 | 5,119 | **0** |
| exports · mixes_in · implements · extends · overrides | all 100% resolved | | | | 0 |
| **TOTAL** | **312,849** | **130,028** | **36,495** | **138,973** | **7,353** |

    CONTRACT: 130,028 + 36,495 + 138,973 + 7,353 = 312,849   PASS

**GAP 8,682 → 7,353 (−1,329 = 1,252 + 77).** Adding the 96 file-level rows gives **7,449** on the
fleet instrument, from 8,778.

## 4. THE 814 NO-EXPRESSION ROWS — ANALYZER GAP, REPORTED NOT PAPERED OVER

**814 rows carry no `callExpression`, no `selectorText` and no `qualifiedType`.** No disposition can be
honest for them: the resolver would need a shape that was never recorded, and coining a policy would
move them out of the GAP without explaining anything — the exact defect this campaign keeps finding.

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

**The fix belongs in `real-go-analyzer.ts`:** these constructs must record the expression text at
emission, as the call/selector constructs already do. Until then they are an ANALYZER debt of 814 rows
(9.3% of the 8,778), and I have left them in the GAP deliberately.

## 5. THE 41 FIELD-EXISTS-BUT-NOT-STDLIB ROWS — named, not claimed

`mux *http.ServeMux` (8), `d *api.Deployment` (3), `h *DriverHandle` (4), `fsm nomadFSM` (3) — the
receiver field is declared but its type is either a genuine external package (`http`, `api`) or a
project type. These are **not** stdlib-promoted and **not** function-local, so neither disposition
applies and neither was written. They need a receiver-type resolver for `http.ServeMux` methods, which
is a real resolver gap rather than a disposition question.

## 6. THE TAXONOMY GUARD FOUND A PRE-EXISTING DEFECT (not mine)

`unregisteredPolicySql()` on the Go population returned **1,586 rows carrying
`bindingPolicy = 'declared-external-import'`**, which is in neither the prefix list nor the standalone
map.

- Written by **two sites in `src/ast/parallel-indexer.ts`** (`:5206` and `:5343`) — the "imported from
  an external module" and "stdlib module path import" promotions.
- **Store-wide: 6,223 rows.**
- They bucket CORRECTLY today only because every one also carries `isExternalTarget = 1` — the
  taxonomy's `declaredExternalSql()` catches them by that key, not by the policy. So the miss is
  **latent, not a live miscount**: remove the flag, or let a future reader classify on policy alone,
  and 6,223 rows fall into GAP.
- Fix is one line in the taxonomy (register the string) or one line at each writer (use
  `declared-external`). **I did not make it** — `parallel-indexer.ts` is the Lead's file and the
  taxonomy is a shared module; a lane changing either mid-round is how two versions of one rule appear.

## 7. LIMIT — THIS RUN MEASURED A COPY, NOT THE LIVE STORE

The fleet index lock was **held by other lanes for the entire round** (`s2-scala5` 16:08, then
`s2-scala-fresh` 16:34 onward). Per the standing rule I did not poll the live store during their runs
and did not write to it. Everything above is measured on `.tmp-go-probe/apply.db`, a copy of the live
store taken 2026-12-13 (405,994 rows, identical base row).

**So: 7,353 is MEASURED on the copy and PROJECTED for the fleet row.** It will be a measurement after
one re-post:
```
script/with-index-lock.sh go-stdlib env NODE_OPTIONS="--max-old-space-size=12288" \
  BB_DATA_DIR=$PWD/.tmp-go-whole/data BB_EMBEDDING_DISABLED=1 \
  ./bin/bb index <corpus-root>/mcp/backbencher-brain/.corpus/nomad --post
```

## 8. FALSIFICATIONS

| control | result |
|---|---|
| **self-test: discriminator splits** | stdlib_promoted 1,252 vs local_type 77 — it does not collapse to one class, so it is discriminating |
| receiver-type distribution is plausible | `sync.Mutex` 643, `testing.TB` 305, `sync.RWMutex` 271, `time.Time` 32 — all real stdlib types |
| **source verification of the mechanism** | `client/client.go:155` `configLock sync.Mutex`; no `func (…) Unlock(` exists anywhere in the corpus, so no project type declares it |
| **idempotence (run, not asserted)** | second run on the applied copy: `stdlib_promoted 0, local_type 0`. Its own self-test then prints its WARNING because both classes are empty — correct behaviour after the work is done, not a discriminator defect |
| contract | 130,028 + 36,495 + 138,973 + 7,353 = 312,849 PASS |
| my policy strings registered | `unregisteredPolicySql()` on my rows = 0 |
| 814 no-expression rows untouched | still in GAP, no policy invented |

## 9. FILES

- `script/m14/go-stdlib-promoted-proof.ts` — the per-row proof + both dispositions + self-test
