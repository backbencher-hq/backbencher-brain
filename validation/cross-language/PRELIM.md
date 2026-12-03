# Cross-language validation — working notes (preliminary)

Status: IN PROGRESS. aspnetcore + Android NDK indices still running.

## bettercap (COMPLETE, authoritative)

Command: `cd /home/ishaq2321/bettercap && BB_DATA_DIR=/tmp/xl-bettercap bb index --no-setup`
then `BB_DATA_DIR=/tmp/xl-bettercap bb index --post` (the first run died mid post-processing
when another lane rebuilt `dist/` at 00:44:18; the `--post` re-run completed clean).

| metric | value |
|---|---|
| files | 1,985 |
| symbols | 54,799 |
| relationships | 92,665 |
| resolved (target_symbol_id bound) | 17,784 (19.2%) |
| **edges whose endpoints are in different language families** | **0** |
| `is_cross_language = 1` | **0** |
| bridge_mechanism distribution | `{}` (none) |
| cross-language phase outcome | `{"outcome":"ok","totalFlagged":0}` |

Languages: xml 1526, go 384, css 26, scss 18, javascript 10, yaml 9, markdown 4,
python 1, objective-c 1, make 1, json 1, html 1.

**The finding is upstream of the mechanism salience.** bb's own predicate
(`LANG_FAMILY_SF <> LANG_FAMILY_TF`, cross-language-evidence.ts:708) selects
**zero** edges in this repository. There is no population for a bridge to mark.
The markers cannot be "not firing" here — they are being asked to mark an empty set.

Cause is visible in the edge table: `imports` 2,017 rows, **0 resolved**. Go is the
dominant real language (384 files, 1,991 imports) and its imports never bind to a
stored symbol, so a Go->JS/Go->Python edge can never be materialised as a
relationship with two endpoint files at all.
