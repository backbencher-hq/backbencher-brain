# PYTHON WRONG RATE — one quotable number

**Corpus:** `pallets/flask` (`.corpus2/flask`) — 133 files indexed, 83 `.py`, 2,326 symbols
**Store:** `.tmp-py-lane/bb-head` · `status = complete` · `indexed_files 133/133` ·
`indexing_errors []` · `pragma integrity_check = ok`
**Built at:** HEAD `b20d27df4`, `./bin/bb index .corpus2/flask --force`
with `BB_SQLITE_TEMP_STORE=MEMORY BB_SQLITE_CACHE_MB=512 BB_EMBEDDING_DISABLED=1`
**Instrument:** `validation/python-lane/verify_resolved.py` (today, adapted from
`validation/js-lane/verify_resolved.py`)
**Date:** 2026-12-09

## THE NUMBER

> **9 WRONG of 3,947 resolved rows = 0.23%**
> corpus `pallets/flask` · denominator = every row with `target_symbol_id IS NOT NULL` ·
> instrument `verify_resolved.py` · measured 2026-12-09 at HEAD `b20d27df4`.

## The tallies, which must sum exactly

```
type            resolved       OK   WRONG    UNVER   NOSRC  wrong%
contains            2120     1751       1      368       0   0.05%
uses                 586      581       2        3       0   0.34%
calls                441      439       2        0       0   0.45%
imports              263      263       0        0       0   0.00%
references           256      255       0        1       0   0.00%
decorates            104      100       4        0       0   3.85%
instantiates          80       80       0        0       0   0.00%
overrides             45       45       0        0       0   0.00%
extends               43       43       0        0       0   0.00%
implements             7        7       0        0       0   0.00%
exports                2        2       0        0       0   0.00%
TOTAL               3947     3566       9      372       0   0.23%
```

`OK + WRONG + UNVER + NOSRC = 3566 + 9 + 372 + 0 = 3947` — equals the denominator. The checker
asserts this and exits non-zero if it does not hold.

**UNVERIFIABLE is 372 (9.4%) and is NOT folded into OK.** It is dominated by `contains` rows in
yaml/xml/svg, whose symbol names are POSITIONAL (`item_0`, `g`) rather than textual: the
declaration line is confirmed, but no spelling test can be applied, so the honest verdict is
undecidable.

## THE FALSIFICATION CONTROL — passed 30/30

The rule that governs this campaign: **four lanes found the checker, not the store, was the largest
source of false WRONGs.** So the control ran BEFORE the number was recorded, and it caught two
real holes.

**Method.** Copy the store; read the checker's own per-row dump; take the rows it CURRENTLY calls
OK; sample offsets FIRST (120 drawn, 30 planted) and plant at exactly those rows; for each, repoint
`target_symbol_id` at a REAL symbol of a DIFFERENT IDENTIFIER NAME in a REAL `.py` file, never the
current target's file. Then re-run.

```
planted 30 known-wrong bindings on pre-verified-OK rows   (17 contains, 4 calls, 4 uses,
                                                           2 imports, 2 references, 1 overrides)
first run : 28 WRONG / 2 MISSED   <- CONTROL FAILED
after fix : 30 WRONG / 0 MISSED   <- CONTROL PASSED
```

**The 2 misses were a genuine hole, not a bad control.** Both were `imports` rows on
`src/flask/typing.py:8` and `:17`. A python import statement is frequently written ACROSS LINES
(`from werkzeug.datastructures import (\n  Headers,\n)`), so the target's name sits up to two lines
from the row's own line; the checker used a span of 0 and could not see it. Worse, when the name was
genuinely absent it returned UNVERIFIABLE — but an import line names a DIFFERENT identifier, that
binding is REFUTED, not undecidable. Degrading it is what let a planted wrong row survive.
Fixed: span 2, and the verdict is WRONG.

## Three checker bugs I found in my own instrument before publishing

Each was found by auditing the rows the checker accused, and each would have inflated the number.

1. **`contains` on non-textual languages.** First run: 1.77% (70 wrong), 62 of them `item_0`/`item_1`
   in `.pre-commit-config.yaml`. Those names match an identifier regex, so the identifier test did
   not save me — the error was asking a SPELLING question of a language that does not spell its
   symbols. Fix: a language guard, the fleet instrument's own ninth lesson. 70 → 11.
2. **`contains` span containment.** Next run accused 3 SVG rows where the row's line was INSIDE the
   member's declaration span (`g` spans 8-14; rows at 8 and 9). Exact equality was the wrong
   predicate; the store's own `line_start`/`line_end` is the fact. 11 → 9.
3. **`imports` span/verdict**, above — found by the control, not by inspection.

## One residual WRONG worth naming as genuine

`docs/_static/flask-name.svg:10` binds `g` to the `g` at lines 13-17, but line 10 is inside the
OUTER `g` (lines 4-19). Two same-named elements, the inner one chosen. That is a real wrong pick
between two declarations, exactly the class this instrument exists to find.

## What this number does NOT claim

It is a per-row binding check on ONE corpus. It says: of the 3,947 rows this store calls resolved,
9 point at a declaration the source line cannot be referring to. It does not say the remaining 3,566
are each individually correct — a row that passes every necessary condition is VERIFIED, and
"passes necessary conditions" is not "proven right". The fleet sentence applies: `resolved` is a
FLOOR on correct resolution, and this instrument measures how far below the floor the store falls.
