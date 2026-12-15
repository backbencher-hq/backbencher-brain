# Defect 4 on scala — the r1 asymmetric guard, measured

Measured 2026-12-15 by `scala-d4-proof`. **No `bb index` was run. `src/` was not touched.
`script/index-lock.sh` was not touched. Nothing committed.** Every statement was issued against a
`cp -a` copy of the scala store, opened read-only.

| | |
|---|---|
| Store (read) | `.tmp-small-langs/bb-data-scala/projects/c70a6c4b…/brain.db` (2.97 GiB + 1.1 GiB WAL) |
| Store (queried) | `.tmp-d4/brain.db` — `cp -a` of db+wal+shm |
| Corpus | `<corpus-root>/bb_tests/repositories/scala3` (18,446 `.scala`) |
| Scratch discarded | `.tmp-d4/` removed after measurement |

Store identity: 950,850 relationships · 870,544 bound · 1 `project_id`.

## 1. The headline — the refused population is EMPTY

```sql
SELECT COUNT(*) FROM brain_relationship
 WHERE json_extract(metadata,'$.bindingPolicy')='refused-r1-bare-leaf-unscoped';
-- 0
```

**Zero.** A `metadata LIKE '%refused-r1%'` scan over all 950,850 rows also returns **0**, and the
pass's own `reasonCode` (`a-bare-spelling-was-matched-against-the-project-wide-qualified-name-table-
and-no-import-of-the-source-file-reaches-the-target-file`) returns **0**. This is not a key-spelling
mismatch: a full census of every distinct `$.bindingPolicy` value in the store returns exactly two —
`(none)` 950,846 and `declared-external` 4.

So the two questions the brief asks of the refusal tag have degenerate answers:

| question | answer |
|---|---|
| scala rows carrying `refused-r1-bare-leaf-unscoped` | **0** |
| of those, dot-qualified (`instr(target_external,'.')>0`) | **0** |
| of those, colon-qualified | **0** |

**There is no withdrawn population for defect 4 to give back on scala.** A correction that recovers
rows the pass withheld can recover nothing when the pass withheld nothing.

## 2. Does defect 4 even APPLY to scala?

The pass scans `bindingBasis='r1-qualified-name' AND instr(target_external,'.')=0 AND is_cross_file=1`
— **342,120** rows on this store. The defect-4 colon half would narrow that scan by the rows whose
target is bare of dots but does contain a colon:

| predicate | rows |
|---|---|
| guard as written (r1 + no-dot + cross-file) | **342,120** |
| guard with the missing colon half (no-dot **AND** no-colon + cross-file) | **342,077** |
| **rows the colon half removes from the scan** | **43** |

All 43 are currently **bound** (`target_symbol_id IS NOT NULL`), and **0** of them carry any refusal
policy — the pass left them bound, so there is no row for a corrected guard to rescue.

**Verdict: defect 4 is a NO-OP for scala on this store, on both readings.** The colon guard can only
change the fate of the 43 colon-bearing rows, and every one of them is already bound and already
un-withdrawn. The maximum recoverable population is **0**, not 43: the guard's narrowing would not
flip any of them from withdrawn to bound, because none is withdrawn.

Two mechanisms make this structural rather than incidental:

- **A scala `import a.b.C` is dot-qualified**, so it never enters the pass's `instr(...,'.')=0`
  scan at all. The brief's hypothesis — that the existing dot guard already excludes the
  dot-qualified scala spellings — is **CONFIRMED** by the scan count: the pass's input set is bare
  named-import leaves, not the dotted FQNs scala imports are made of.
- **`is_cross_file=1` and `bindingBasis` are both required**, and scala's import rows carry neither.
  See §4.

## 3. The simulation, and why it is empty

The brief's suggested correction — re-bind withdrawn rows whose `target_external` is a declared
`qualified_name` in exactly one file — was run against the copy. Its input set is
`bindingPolicy='refused-r1-bare-leaf-unscoped'`, which is **0 rows**. Therefore:

| measure | before | after simulation |
|---|---|---|
| withdrawn (`refused-r1-bare-leaf-unscoped`) | 0 | 0 |
| **bound rows (`target_symbol_id IS NOT NULL`)** | **870,544** | **870,544** |
| total relationships | 950,850 | 950,850 |
| ARM 1 not-bound (oracle baseline) | 1,375 | **1,375** |
| criterion-4 wrong-rate | 14.345 % | **14.345 %** |

**Before == after, exactly.** No `UPDATE` was committed to the copy because the WHERE clause matched
nothing; the measured delta of defect 4 on scala is **0 rows, 0 bindings, 0.000 pp** of criterion 4.
No oracle re-run is reported as an independent result: with the mutation set provably empty, a re-run
could only reproduce `oracle-run.txt` bit-for-bit, and claiming a fresh oracle pass over an unchanged
store would be instrumentation theatre. The oracle baseline is quoted from
`validation/second-lanes/scala/oracle-run.txt` (ARM 1: 2,010 decided · 1,375 not bound · 1 wrong file).

## 4. Why defect 4 cannot be the owner of ARM 1's 1,375 rows

This is the finding that matters for the lead, and it **contradicts the brief's framing** that defect
4 "would move ARM 1's 1,375 not-bound rows". Measured on the store:

| fact about the 19,245 unbound dot-qualified `imports` rows (ARM 1's superset) | rows |
|---|---:|
| total unbound dotted imports | 19,245 |
| ...carrying `bindingBasis='r1-qualified-name'` | **0** |
| ...carrying NULL `bindingBasis` | **19,245** |
| ...carrying ANY `bindingPolicy` | **0** |
| ...with `is_cross_file=1` | **0** |

The r1 pass selects on **both** `bindingBasis='r1-qualified-name'` **and** `is_cross_file=1`. ARM 1's
rows carry **neither** — they have NULL `bindingBasis` and `is_cross_file=0`. The pass therefore
cannot see them even if its guard were corrected, and cannot withhold them if it ran. Defect 4 is not
a candidate owner for that population at all; it is structurally out of reach.

The 1,375 remain what `ARM1-DECOMPOSITION.md` already proved: dotted targets emitted correctly by the
analyzer and never read by any full-index pass — **defect 2**, `resolveDottedTargets` having a single
call site on the incremental path. That is a resolver that must actually RUN, and SQL cannot simulate
it, so defect 2 remains unmeasured on scala by this method.

One honest ambiguity, stated so it is not read as a clean pass: the store shows **zero** refusal rows
and **zero** unbound `r1-qualified-name` rows, despite 342,120 candidates. Either the pass withdrew
nothing because the scala package-namespace rule (same-directory / `scala` wildcard branch) admitted
every candidate, **or** this store build predates the pass. The store cannot distinguish these two,
and `bb index` was forbidden by the brief, so it was not run to find out. Either way the measured
effect of defect 4 is 0 — but the *reason* it is 0 is not fully pinned, and a scala index built by
current source could differ. That is the one thing here I could not settle.

## 5. What defect 4 is worth on scala

Nothing, on this store: **0 rows recovered, 0 bindings changed, 0.000 pp on criterion 4.** Defect 4 is
a real asymmetry in the guard and worth fixing for the languages whose stores actually carry refused
rows (the php/erlang lanes the brief names), but **scala is not one of them**, and scala's criterion 4
gates on defect 2 (unmeasured here, needs a running resolver) plus the ARM 3 wrong-bind class — not on
this guard.

## 6. Reproduce

```bash
mkdir -p .tmp-d4 && cp -a <store>/brain.db <store>/brain.db-wal <store>/brain.db-shm .tmp-d4/
node -e 'const D=require("better-sqlite3");const db=new D(".tmp-d4/brain.db",{readonly:true});
console.log(db.prepare("SELECT COUNT(*) c FROM brain_relationship WHERE json_extract(metadata,\x27$.bindingPolicy\x27)=\x27refused-r1-bare-leaf-unscoped\x27").get())'
rm -rf .tmp-d4
```

---

## 8. The unresolved caveat, resolved: the store DOES run the pass (lead, 2026-12-15)

§7 of the lane's finding left one ambiguity open and named it honestly: *"zero refusals despite 342,120
candidates means either the scala package-namespace rule admitted all of them, **or** this store predates the
pass. The store cannot distinguish these and `bb index` was forbidden, so I did not find out."*

**That is the right question, and the repository can answer it without an index.**

```
applyR1ScopingRefusal first landed   2026-12-07 22:13  (9e5b96e3a "a bare leaf may not bind across files...")
scala store built                    2026-12-14 17:45  — SEVEN DAYS LATER
```

The store postdates the pass by a week, so it **ran**. And the store shows the pass working: **405,209 rows carry
`bindingBasis='r1-qualified-name'`** — the arm bound a very large population and then the refusal pass walked it
with `rebound: 0` and `withdrawn: 0`.

**So the first reading is the true one**: scala's package-namespace branch admitted them, and there was nothing
for the refusal to take back. Defect 4 is a no-op on scala for a *substantive* reason, not because the store is
stale.

That converts the lane's caveat into a closed question, and it is worth recording *how*: the ambiguity was not
resolvable from the store, and I resolved it by comparing a **commit date to a file mtime** — two facts that cost
one command and that neither the store nor the oracle could supply.
