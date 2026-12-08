# THE STORE GATE — how to look at a store without destroying or misreading it

`validation/js-lane/verify-react-store.py`. Written to the lead's three-step spec, and extended with
the two failure modes this lane hit while learning why that spec exists.

**A table computed from an unusable store is worse than no table**, because it is a clean-looking
number describing passes that did not run. That is the defect shape this campaign spent a session
hunting in `parallel-indexer.ts`; this script refuses to reproduce it in the measurement layer.

## What it enforces, in order

| # | check | why |
| --- | --- | --- |
| 1 | copy with **`Connection.backup()`**, not a file copy | the backup API reads THROUGH the WAL and writes one consistent file |
| 2 | **never** open with `immutable=1` | `immutable=1` SKIPS the WAL, showing a database minus recent transactions — indistinguishable from page corruption |
| 3 | `PRAGMA quick_check` must be `ok` | a damaged store must not produce a table |
| 4 | `brain_index_status.status` must be **`complete`** | a resumed run can be MID-PHASE; an absent marker then means "not yet", not "the pass found nothing" |
| 5 | both binding markers must be **non-zero** | `refused-r1-bare-leaf-unscoped`, `rebound-js-same-file-declaration` — if either is 0 the passes did not commit and the store is unusable for the table |

It exits non-zero with a named reason rather than letting a caller compute.

## Why check 1 is not paranoia — measured

A WAL-mode store with an **uncheckpointed** tail (500 rows, 2.0 MB WAL), copied two ways:

```
rows visible in the live store (through the WAL): 500
NAIVE copy of brain.db alone:                     no such table: t      <-- EVERYTHING lost
BACKUP-API copy:                                  500                   <-- consistent
```

The naive copy did not merely lose the last transactions — **it lost the entire table**, because in WAL
mode the schema pages themselves can live in the WAL. `mode=ro&immutable=1` on the original file has
the same effect, which is exactly why a live store looked "corrupt" to me earlier and would have been
deleted.

## Why check 4 is not paranoia — the lead's addition

The lead's resume path re-runs derived phases, so a resumed store can be mid-phase when inspected.
Waiting for the process to exit is not enough: the process may exit between phases, and the *status
file* is not the verdict either — `brain_index_status.status` is. `phase: indexing` in the status JSON
means derived phases have not finished.

## The gate in action

Both arms proven, not asserted:

**Negative** — the pre-wiring moment store, which has the r1 marker but predates the same-file pass:

```
marker: refused-r1-bare-leaf-unscoped = 16475
marker: rebound-js-same-file-declaration = 0
GATE: FAIL — marker(s) zero: ['rebound-js-same-file-declaration']. The store is unusable for the
table — either the passes did not run (wrong build) or they committed nothing.
```

**Positive** — the same store with the same-file pass applied, copied via the backup API:

```
copy: backup API -> .tmp-js-lane/gate-copy/brain.db (WAL-consistent)
integrity: quick_check = ok
status: complete  totalFiles=663  indexedFiles=663  relationships=103424
marker: refused-r1-bare-leaf-unscoped = 16025
marker: rebound-js-same-file-declaration = 450
rows: table_total=103424  resolved=6320
GATE: PASS — store is complete, undamaged, WAL-consistent, and both passes committed
```

## Usage

```
python3 validation/js-lane/verify-react-store.py <store>/brain.db <projectId> [copy-to.db]
```

Omit the destination to read in place (only safe once the writer has exited). Give it to get a
WAL-consistent copy you can inspect freely.

## The six instrument bugs, as TWO patterns

The lead's sharpening, which is better than listing six anecdotes:

> **Bugs 1, 2, 5 and 6 are one bug: a projection that silently yields a smaller or different set.
> Bug 3 is the inverse — a predicate that silently matches everything. Both produce a clean number
> that looks like a finding.**

| # | bug | pattern |
| --- | --- | --- |
| 1 | `source_symbol_id` JOIN — column NULL for ~87% of JS rows | projection, ~25× deflation |
| 2 | prefix-match instead of whole-receiver | projection, ~4× inflation |
| 3 | `LIKE '%'\|\|char(0)\|\|'%'` — SQLite LIKE stops at NUL, matched every row | **inverse**: predicate matches everything |
| 4 | identifier-token name match (+ row-id formats, `contains` spelling) | narrower vocabulary than the data |
| 5 | reach test read the analyzed edge; resolved fact lives in a sibling table | projection |
| 6 | `immutable=1` with a live WAL | projection — invisible transaction tail |

Every one was caught the same way: **by reading the rows rather than the totals.**
