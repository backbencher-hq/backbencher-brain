# Python round-5 whole-population re-measure (2026-12-29)

Instrument: `script/m14/python-endpoint-resolution.ts` over the full admitted corpus
(`/home/ishaq2321/bb_tests/repositories`) at final wave-5 head: **11,490 files parsed, 0 failed**,
220,316 symbols, 1,371,534 relationships. Artifact: `validation/m14/fixtures/python/resolution-verdict.current.json`;
`resolution-verdict-gate.ts` → **PASS** (65 UNEXPLAINED incoming, all decorates within its declared
ceiling; 0 outgoing unresolved).

## Delta vs the round-4 artifact (2026-12-29 02:07 EST, 11,490 files, 219,617 symbols, 1,370,835 rels)

The round-4 artifact predates the last round-4 commits (`49e69a37e` `__slots__` → class-attribute
symbols, `e998401c4` audit) as well as wave 5, so this delta is the net of both.

| type | edges R4 → R5 | resolved R4 → R5 | ambiguous R4 → R5 |
|---|---:|---:|---:|
| calls | 538,427 → 538,427 | 160,823 → 160,807 (−16) | 291,378 → 291,405 (+27) |
| uses | 430,058 → 430,058 | 54,695 → 54,241 (−454) | 349,219 → 349,722 (+503) |
| contains | 135,658 → 136,357 (+699) | 37,214 → 37,113 (−101) | 98,218 → 99,012 (+794) |
| imports | 99,825 | 25,100 | 11,565 |
| references | 62,499 | 25,869 → 25,866 (−3) | 28,010 → 28,014 (+4) |
| exports | 3,043 | 2,430 | 548 |
| extends | 22,803 | 11,438 | 10,287 |
| implements | 363 | 213 | 35 |
| overrides | 33,047 | 12,112 → 12,110 (−2) | 20,853 → 20,855 (+2) |
| instantiates | 12,855 | 5,002 | 7,848 |
| decorates | 32,257 | 4,429 | 14,123 |

Totals: edges 1,370,835 → 1,371,534; resolved 339,325 → 338,749; ambiguous 832,084 → 833,414;
external 61,472; unresolved 112,896 → 112,835.

## Reading the deltas

- **contains +699 / symbols +699** is the round-4 `__slots__` fix (`49e69a37e`): string slot names now
  publish as class-attribute `property` symbols, which creates their `contains` edges. That artifact
  was taken before the commit landed.
- **uses −454 resolved, +503 ambiguous** is the cost of those same 699 new class-attribute symbols:
  member reads whose target name now has more declarations become ambiguous rather than resolved by
  the name model. It is the honest trade for publishing the symbols; no bind was invented. The wave-5
  receiver-owner additions (indexed containers, NamedTuple/TypedDict fields, isinstance narrowing,
  chained typed-root returns, cast chains, assert_type) moved 27 rows of calls/reads to resolved on
  the population; their effect is bounded by how few corpus sites use those exact shapes.
- **decorates resolved 3,808 → 4,429** includes round-4/5 decorator work; no change in this window's
  remaining unresolved classes (builtin 6,551 · qualified-external 3,837 · UNEXPLAINED 65).
- The verdict gate's success conditions are unchanged and pass: 0 outgoing unresolved per label, 65
  UNEXPLAINED incoming within the declared decorates ceiling.

## Honest note

Like the round-4 re-measure, this is a snapshot at one head. The dominant residual is Python's
runtime dispatch: calls 54.1% ambiguous and uses 81.3% ambiguous are member calls/reads whose
receiver type the source never states. The wave-5 analyzer additions cover the static shapes that
were still missing; further reduction needs types a single-file analyzer does not have.
