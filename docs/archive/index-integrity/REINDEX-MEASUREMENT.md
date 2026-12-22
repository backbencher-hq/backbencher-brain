# Reindex measurement: every fix verified on the live corpus

A full `index --force` of backbencher-brain (7,477 files, 59m 0s, exit 0) followed by a
before/after measurement. Until this run, every fix in the campaign was proven on a
fixture only, so the live store still carried every defect they repaired. This is the
measurement that closes them.

| metric | before | after |
| --- | --- | --- |
| files | 7,390 | 7,477 |
| symbols | 215,849 | 222,136 |
| relationships | 774,967 | 788,832 |
| imports | 33,000 | 33,226 |
| owned symbols | 104,842 | 94,274 |
| **owners not containing their child** | **15,293** | **6** |
| **two-node owner cycles** | **12** | **6** |
| bodies at exactly 4,000 chars | 2,386 | 553 |
| **bodies ending mid-token** | **1,839** | **0** |
| **dangling resolved import ids** | **436** | **0** |
| **status row vs actual** | +15 / +324 / **+10,193** | **exact** |

## What each number closes

IX-T1 (69210b3e6): the bare-name owner fallback now requires containment. 15,293 -> 6. All
six survivors are markdown headings whose owner is a section heading — the markdown
contract, where a heading owns the section that FOLLOWS it, verified by filename.

IX-T2 (same commit): 12 -> 6, and the remaining 6 are exactly those markdown cycles.

IX-T4 (af67ca981): bodies ending mid-token 1,839 -> 0. Bodies at exactly 4,000 chars drop to
553 because the cap now backs off to whitespace, so most land just under it.

DB-T3 (21bc801b2): dangling resolved import ids 436 -> 0. The resolver can now correct a
row whose target moved lines, instead of only ever writing it once.

DB-T10 (63537cd0a): the status row is now byte-identical to the store on all three counts.
It had overstated by 10,193 relationships while being NEWER than the data it described.

## Verified independently

DB-T7: `dependency_metrics` reads `{"total":222136,"external":22317}` and the store holds
exactly 22,317 external imports. It was the literal 0 before.

DB-T1 flag seam: is_override=1 on 7 rows, is_static=1 on 155, is_abstract=1 on 10. All
three were 0 of 215,849 before the fix.

B1 (FTS coverage): `brain_symbol_content_fts` now holds 222,136 rows for 222,136 symbols —
the delta that used to run 324 short is zero.

EN-T1: `inferredAt > source time_updated` fell from 526,705 of 526,705 (100.00%) to 9,111
of 537,698 (1.7%). Those 9,111 are NOT residual defects: `inferredAt` is
`max(source, target, fan-in)` by design, so it is correct for it to exceed the source
clock alone. Verified on 400 sampled rows — **400/400 equal that formula exactly**.

## Not fixed by this run

- taint rows: 0
- is_cross_language: 20 relationships (was 2)
- embeddings: 31,507 rows, and the run reported 5,835 embedded / 7,875 dropped (queue cap)
  plus 4,360 still queued — semantic coverage is partial for those symbols
- 6 markdown owner cycles and 6 markdown non-contained owners, which are the documented
  behaviour and not defects
