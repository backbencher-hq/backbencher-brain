# GO — THE REMAINING 8,778: WHAT A RECEIVER TYPE WOULD AND WOULD NOT BUY

**Measured 2026-12-13 on the live nomad store after the disposition re-post.** Read-only throughout;
no index run, no build.

Store: `.tmp-go-whole/.../brain.db` · corpus `.corpus/nomad` (`github.com/hashicorp/nomad`)
Row: **314,300 edges = 131,307 resolved + 53,913 external + 120,302 by_design + 8,778 GAP**

---

## 0. THE ROW IS CONFIRMED AND THE DISPOSITION LANDED

    go 314,300 = 131,307 resolved (50.4%) + 53,913 external + 120,302 by_design + 8,778 GAP

    imports cell: 15,437 edges = 0 resolved + 10,318 external + 5,119 by_design + 0 GAP

`imports` GAP is **0**. The 5,119 dispositions are in the store with the arity split the lead's fix
produced — **433 single-file-note rows + 4,686 multi-file-note rows**, matching the count I reported
and the rows verified on disk (`api/contexts/contexts.go`, `helper/testlog/testlog.go`).

Predicted 8,778; symbol-scoped store read 8,682; the 96 difference is exactly the file-level GAP
rows. **8,682 + 96 = 8,778**, which is the derivation, not a coincidence.

---

## 1. FOREIGN-ATTRIBUTION SURVEY — no number moved

Re-run after the re-post. Symbol-sourced rows (comparable to every prior round):

| kind | edges | go rows | % foreign | vs last round |
|---|---:|---:|---:|---|
| **decorates** | 2,556 | **0** | **100.0** | unchanged |
| **part_of** | 106 | **0** | **100.0** | unchanged |
| **overrides** | 1,661 | **4** | **99.8** | unchanged |
| **extends** | 525 | 41 | **92.2** | unchanged |
| contains | 45,043 | 22,893 | 49.2 | unchanged |
| uses | 95,294 | 76,933 | 19.3 | unchanged |
| exports | 11,906 | 10,613 | 10.9 | unchanged |
| mixes_in | 849 | 773 | 9.0 | unchanged |
| calls | 120,142 | 110,886 | 7.7 | unchanged |
| references | 47,339 | 45,172 | 4.6 | unchanged |
| imports | 15,712 | 15,437 | 1.8 | unchanged |
| instantiates | 30,020 | 29,818 | 0.7 | unchanged |

The re-post touched only Go `imports` metadata, so this is the expected result — but it is measured
rather than assumed, which is the point of re-running it.

---

## 2. THE 8,778 BY SHAPE — and one finding that changes the answer

| bucket | rows | % of 8,778 |
|---|---:|---:|
| A. selector on a variable — receiver type is the theoretical key | 7,699 | 87.7 |
| B. package-rooted method chain (`time.Now().Add(...)`) | 237 | 2.7 |
| C. no expression recorded at all | 814 | 9.3 |
| D. bare name (scope only, never typed) | 17 | 0.2 |
| E. path-shaped | 11 | 0.1 |

By kind, bucket A: calls 4,993 · uses 1,823 · references 534 · instantiates 349.

### THE FINDING: a receiver type would resolve ZERO of them in this store

I asked the question the schema decision actually needs — *of these rows, how many name a symbol that
exists in the project at all?* — and measured it directly rather than inferring it from shape:

```sql
SELECT COUNT(*) FROM gap g JOIN brain_symbol m ON m.name = g.leaf;
-- 0
```

**All 8,778 gap rows name a leaf that appears NOWHERE in `brain_symbol`** (63,269 symbols, 41,229 of
them Go). 1,784 distinct leaf names, zero hits.

That is not a broken query. I verified the lookup against names I know the store holds:

| leaf | in brain_symbol | note |
|---|---:|---|
| `aclCache` | **2** | a Go struct field, stored as `property` |
| `ResolveToken` | **4** | a Go method |
| `Allow` | **0** | gap leaf — and `grep 'func .*) Allow('` over the corpus finds **0** declarations |
| `Unlock` | **0** | gap leaf (793 rows) — `sync.Mutex` promoted method |
| `RLock` | **0** | gap leaf (180 rows) — `sync.RWMutex` promoted method |
| `UnixNano` | **0** | gap leaf (160 rows) — `time.Time` method |
| `ADSConfig` | **0** | gap leaf — verified at source as an ANONYMOUS NESTED STRUCT FIELD inside a function |

Two independent oracles agree: the store lookup returns 0, and the corpus grep returns 0 declarations.

### What the leaves actually are — three distinct causes, none of them "needs a type"

Verified at source, not assumed:

1. **Function-local anonymous structs.** `envoy_bootstrap_hook_test.go:294` declares
   `ADSConfig struct { ... }` nested inside another anonymous struct inside a function body. The
   store has no symbol for a function-local type, so `x.ADSConfig` has no declaration to name. A
   receiver type would tell the resolver the struct's *shape* but there is still no symbol row to
   bind to.
2. **Promoted methods from the standard library / embedded interfaces.** `Unlock` (793 rows) and
   `RLock` (180) are `sync.Mutex`/`sync.RWMutex` methods reached through embedding; `UnixNano` (160)
   is `time.Time`. These are declared in the Go standard library, which is not in the corpus and
   never will be. **A receiver type resolves nothing here — the target does not exist in the
   population.** This is the same class my `stdlib-module-path-import` declaration already covers at
   the import level.
3. **Test-harness members.** `Skip` (101), `Fatal` (206) — `testing.T` methods, likewise outside the
   corpus.

**Split: 2,957 rows are sourced from test files, 4,701 from production code.** The test share is
consistent with causes 1 and 3 dominating there.

---

## 3. THE NUMBER FOR THE SCHEMA DECISION

The lead asked: *how many would resolve with a receiver type vs without one at all?* The measured
answer is the opposite of what my earlier classification implied:

| population | rows | closes with a receiver type? |
|---|---:|---|
| leaf declared in this project (a type would let us pick) | **0** | — |
| leaf declared nowhere in the project | **7,699** | **no — nothing to bind to** |
| no expression recorded (no shape at all) | 814 | no |
| package-rooted chain | 237 | no (the inner receivers are stdlib values) |
| bare / path-shaped | 28 | no |
| **total** | **8,778** | **0 resolvable by typing** |

**A receiver-type schema would move 0 of the 8,778.** That is a schema decision measured before the
cost is paid, and it is the answer the lead asked for: receiver typing is a real wall in four
languages, but in Go it is not the wall in front of these rows.

**I had this wrong last round.** I classified the 8,778 as "receiver typing" from the *shape* of the
expressions — 87.7% are selectors, and a selector on a variable does need a receiver's static type.
Shape told me what the resolver would need; it did not tell me whether a target exists for it to
find. Measuring resolvability instead of inferring it from shape reverses the conclusion for the
whole population. Recording that because the distinction — *what would the resolver need* vs *would
the resolver find anything* — is the one that matters for any schema decision built on a gap
classification.

---

## 4. WHAT THE 8,778 ACTUALLY NEED

Three dispositions, each cheap and none needing a schema change. Proposed, not implemented:

| cause | rows (approx) | honest disposition |
|---|---:|---|
| stdlib/embedded promoted method (`Unlock` 793, `Fatal` 206, `RLock` 180, `UnixNano` 160, `Skip` 101) | **1,440 verified at source** | `declared-external` — the target is in the Go standard library, which is outside the corpus by construction. This is the same claim `stdlib-module-path-import` already makes at the import level, applied to the method reached through a value. |
| function-local anonymous struct field (`ADSConfig`, `APIRegion`, …) | unknown, needs census | `refused-local-type-not-in-population` — the declaration exists only inside a function body and the store carries no symbol for it. |
| no expression recorded (814) | 814 | needs the analyzer to record the expression; not a resolver question at all |

The stdlib arm is genuinely declarable on evidence I already use at the import level.

**A FLATTERING NUMBER I REJECTED.** Summing a wider guessed list of plausible stdlib names
(`Unlock, RLock, Lock, UnixNano, UTC, Skip, Fatal, String, Error, Len, Bytes, Named, ResultIterator,
ErrorOrNil, MessageOf, LoadMessageInfo, StoreMessageInfo, WatchSet`) gives **2,726**. That is a
name-guess, not a measurement — several of those (`String`, `Error`, `Len`) are also names a PROJECT
type may declare, so the list over-claims silently. The **1,440** above is the set I checked
individually at source; the remaining rows need a real census against a Go standard-library method
set, which is a fleet asset that does not exist. Reporting 1,440 with its method rather than 2,726
with a guess.

---

## 5. LIMITS

1. **This is a read-only measurement.** Nothing was re-indexed; the 8,778 are exactly what the
   instrument reports on the current store.
2. **The leaf-absence result is a property of THIS store.** It says nothing about a Go project with
   fewer function-local structs and less stdlib embedding. The method — "join the gap's leaves
   against the symbol table before proposing a type-based fix" — generalises; the 0 does not.
3. **I did not attempt a stdlib method set.** Identifying `Unlock` as `sync.Mutex`'s is a judgement
   from the Go language's own semantics, and every row I cite for it was verified at source. A
   complete census needs a real stdlib method list, which is a fleet asset that does not exist.
4. **The 237 package-rooted chains** (`time.Now().Add(-1*time.Hour).UTC`) would be correctly handled
   by a chain-aware resolver that types the ROOT and then walks the chain — but each step still lands
   on a stdlib type, so they are the same disposition as cause 1.
