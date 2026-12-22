# REBIND CHECK — does the r1 import-rebind do harm on a real python corpus?

**Corpus:** `pallets/flask` (`.corpus2/flask`, 83 `.py`, 133 files indexed)
**Store head:** `35615bedc` (store built by `./bin/bb index .corpus2/flask --force`, `dist/` at 03:44:55)
**Instrument:** `script/m14/python-declaration-gen.py` is not involved; the store is read with
`tmp/py-lane/verify-python-v3.mts` for the wrong-rate and with direct SQL for the rebound audit.
**Date:** 2026-12-09

## The four required numbers

| what | value |
|---|---|
| `r1 scoping:` log line (verbatim) | `r1 scoping: withdrew 1556, rebound 78, of 2008 unscoped bare-leaf bindings` |
| `SELECT status FROM brain_index_status` | `complete` |
| resolved `calls` (`target_symbol_id IS NOT NULL`) | **441** |
| rows with `bindingBasis='import-rebound'` | **78** |
| `pragma integrity_check` | `ok` |

The scanned population is 2,008 `r1-qualified-name` bare-leaf bindings: 1,556 withdrawn,
78 rebound onto the file their own import names, 374 left alone by another rule.

## THE FALSIFIER — 10 rebound rows verified at source

A diverse sample (one per relationship type and per source file, not ten copies of one pattern).
For each row the check is: (a) does the TARGET FILE declare that name, and (b) does the SOURCE
FILE import it from that module.

| # | relationship | location | rebound target | declared | imported | verdict |
|---|---|---|---|---|---|---|
| 1 | calls | `src/flask/__main__.py:3` | `main` @ `src/flask/cli.py` | yes | yes | **OK** |
| 2 | calls | `examples/tutorial/tests/test_auth.py:19` | `get_db` @ `examples/tutorial/flaskr/db.py` | yes | yes | **OK** |
| 3 | calls | `tests/test_testing.py:268` | `jsonify` @ `src/flask/json/__init__.py` | yes | yes | **OK** |
| 4 | calls | `tests/test_helpers.py:340` | `get_debug_flag` @ `src/flask/helpers.py` | yes | yes | **OK** |
| 5 | extends | `tests/test_async.py:22` | `View` @ `src/flask/views.py` | yes | yes | **OK** |
| 6 | references | `src/flask/json/provider.py:38` | `App` @ `src/flask/sansio/app.py` | yes | yes | **OK** |
| 7 | references | `src/flask/logging.py:58` | `App` @ `src/flask/sansio/app.py` | yes | yes | **OK** |
| 8 | references | `src/flask/json/__init__.py:138` | `Response` @ `src/flask/wrappers.py` | yes | yes | **OK** |
| 9 | calls | `examples/tutorial/tests/test_db.py:10` | `get_db` @ `examples/tutorial/flaskr/db.py` | yes | yes | **OK** |
| 10 | calls | `examples/tutorial/tests/test_db.py:11` | `get_db` @ `examples/tutorial/flaskr/db.py` | yes | yes | **OK** |

**TALLY: 10 correct / 0 wrong / 0 unverifiable.**

Row 3 was first recorded UNVERIFIABLE by my checker's own regex, which required the import's
module tail to equal the target file's stem. The source line is
`from flask.json import jsonify` and the target stem is `json`, so the regex missed it. Read at
source, the import is present and the binding is right. The checker was wrong, not the store.
That correction is recorded here because a falsifier that under-reports agreement is the same
class of defect as one that over-reports disagreement.

## Structural corroboration (not a sample)

Every one of the 78 rebound rows was also checked by SQL: **78 of 78** name a symbol their
TARGET FILE declares. No rebound row points at a file that does not declare the bound name.

And the converse — did any rebound row appear in the WRONG column of the full verification?

    WRONG rows on this store                 : 44 of 3,947 resolved (1.11%)
    WRONG rows that are also import-rebounds : 0

**The rebind does no harm on this corpus.** It moved 78 rows onto the declaration their own import
names, and not one of them is refuted at source or by the verifier.

## A limit worth recording, not fixing here

The rebind reads RESOLVED `imports` EDGES to find the candidate file, and those are bound at
**263 of 699 (38%)** on this store. Separately measured: **342** withdrawn rows have a
correct import-scoped target available by `brain_import` module semantics, but only 78 were
rebound. The difference is that ceiling, not a defect in the rebind: widening it to read
`brain_import` rather than resolved `imports` edges is a change in `parallel-indexer.ts`,
which is lead-only. Recorded so the number is not mistaken for the rebind's full reach.

## Not attempted this round

Full wrong-rate re-derivation across four corpora. It killed the previous attempt; the four
numbers and the falsifier above are the durable result.
