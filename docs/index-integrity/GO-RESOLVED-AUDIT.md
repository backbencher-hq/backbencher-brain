# GO — RESOLVED-TRUTH, TWO CORPORA AT HEAD

**Store-building commit** `51550b708` (the commit that contains the third guard; stores were built
at `6baf16b24` and finalised under `51550b708` — both stated below per corpus).
**Corpus dirs** `/tmp/go-consul-copy` (copy of `.corpus/consul`), `/tmp/go-nomad-copy`
(copy of `.corpus/nomad`), both `.git` excluded.
**Store status** `complete`; every store was read with **no indexer alive**, `brain.db-wal`
checkpointed to a stable snapshot with `sqlite3 .backup` before every measurement.
**Denominator** Go rows only (`--language go`): rows whose SOURCE file is language `go`.

## The number

| corpus | Go files | resolved (Go) | verifiedOK | wrong | unverifiable | WRONG rate |
|---|---:|---:|---:|---:|---:|---:|
| consul | 2,440 | 176,444 | 119,529 | 13,671 | 43,244 | **7.75%** |
| nomad  | 2,185 | 144,613 |  94,468 | 10,437 | 39,708 | **7.22%** |

Two corpora of different module layout agree within 0.53 points, so this is a *rate*, not a
sample from one repo. **Nomad had never been measured at HEAD before this.**

## The guard that moved it, and why it was missing

`refuteGoBinding` already returned `bare-callee-outside-its-package` — the language rule that a
bare identifier cannot name another package's declaration. The two wired guards have no branch for
that reason, so it was **computed, discarded, and the row kept the binding**. It is now withdrawn.

| corpus | withdrawn | verifiedOK before -> after | WRONG before -> after |
|---|---:|---|---|
| consul | 5,156 | 119,529 -> **119,529** | 7.75% -> **4.97%** |
| nomad  | 5,384 |  94,468 ->  **94,468** | 7.22% -> **3.63%** |

**Zero correct bindings lost on either corpus** — the `verifiedOK` delta is 0 in both, measured on
identical stable snapshots. The guard is idempotent (a second run withdraws 0).

## Confirmed against source, not only against the store

```
agent/featuregate/store_test.go:20   store.Publish(Snapshot{StatusIndex: 10})
  bound to acl/MockAuthorizer.go:234  func (m *MockAuthorizer) Snapshot(...)
```
`Snapshot` is declared in the caller's OWN package (`agent/featuregate/store.go:34`); the leaf was
matched to a same-named METHOD in a different package. Go cannot bind it.

## Instrument defect found and fixed while measuring

`verify-resolved.py` had **no language filter**. It counted `.hcl`, `.js` and `.scss` rows into a
"Go" rate and reported 110 WRONG `exports` rows that were all consul's `.release/ci.hcl`
constructs. The filter resolves SYMBOL id -> FILE id through the symbol table; keying the file map
by the symbol id returned `None` for every row and silently reported zero.

A second defect was caught in the measurement METHOD: copying `brain.db` without checkpointing the
WAL produced a snapshot 5,344 rows behind the live store, and the resulting comparison showed
`verifiedOK` rising by 26 — an impossible direction for a withdrawal. Both arms were re-measured
on `sqlite3 .backup` snapshots.

## Regex

`src/ast/real-go-analyzer.ts` carries **zero** regex literals. The freshly regenerated census
(`npx tsx script/m12/regex-census.ts --head`) does not list the file, and `no-regex-gate.sh`
reports no Go line. The analyzer's last literal was paid off earlier; the "2 literals" figure was
stale.

## What remains

The residual is dominated by `member-access-needs-receiver-typing` and
`member-access-bound-to-package-level-symbol` — both require receiver-type inference, which is a
different instrument, not a package-locality rule. `bare-name-cross-package` in the auditor's
vocabulary is now almost entirely withdrawn: after the guard, consul has 4,138 `references` wrong
rows of which the dominant reason is member-access typing rather than cross-package.
