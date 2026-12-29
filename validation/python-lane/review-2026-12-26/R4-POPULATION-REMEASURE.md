# Python round-4 whole-population re-measure (2026-12-29)

Instrument: `script/m14/python-endpoint-resolution.ts` over the full admitted corpus
(`/home/ishaq2321/bb_tests/repositories`): **11,490 files parsed, 0 failed**, 219,617 symbols,
1,370,835 relationships. Artifact: `validation/m14/fixtures/python/resolution-verdict.current.json`
(commit `e890defe8`); `resolution-verdict-gate.ts` → **PASS** (65 UNEXPLAINED incoming targets, all
decorates within its declared ceiling; 0 outgoing unresolved).

## Delta vs the committed baseline artifact (2026-11-30, 11,489 files, 1,328,464 rels)

| metric | baseline | now | delta |
|---|---:|---:|---:|
| edges | 1,328,464 | 1,370,835 | +42,371 |
| resolved (target, incl. VIA_LEAF) | 334,525 (25.2%) | 339,325 (24.8%) | +4,800 |
| ambiguous (target) | 797,264 (60.0%) | 832,084 (60.7%) | +34,820 |
| external (target) | 63,080 | 61,472 | −1,608 |
| unresolved (target) | 108,562 | 112,896 | +4,334 |

Per type (resolved includes VIA_LEAF; baseline → now):

| type | edges | resolved | ambiguous |
|---|---:|---:|---:|
| calls | 535,420 → 538,427 | 163,599 → 160,823 | 285,687 → 291,378 |
| uses | 389,979 → 430,058 | 46,923 → 54,695 | 321,261 → 349,219 |
| contains | 135,658 | 37,624 → 37,214 | 97,808 → 98,218 |
| imports | 99,825 | 25,228 → 25,100 | 10,828 → 11,565 |
| references | 62,499 | 25,961 → 25,869 | 27,476 → 28,010 |
| exports | 3,043 | 2,493 → 2,430 | 483 → 548 |
| extends | 22,803 | 11,473 → 11,438 | 10,251 → 10,287 |
| implements | 363 | 213 → 213 | 35 → 35 |
| overrides | 33,483 → 33,047 | 12,139 → 12,112 | 21,262 → 20,853 |
| instantiates | 13,134 → 12,855 | 5,064 → 5,002 | 8,065 → 7,848 |
| decorates | 32,257 | 3,808 → 4,429 | 14,108 → 14,123 |

## Reading the deltas

- **Edge growth (+42,371) is mostly `uses` (+40,079)** — the round-2/3 analyzer fixes that now
  publish module/class-body member reads (PY-R-022) and write-target exclusions; the added rows are
  member reads whose receiver type is not statically known, so they land in AMBIGUOUS (+27,958) —
  an honest bucket, not a regression.
- **+4,800 resolved overall** (uses +7,772, decorates +621 from PY-R4-A01/A02/A03 owner evidence on
  receiver-qualified decorator routes), offset by small drops in calls (−2,776) / contains (−410) /
  imports (−128) etc. which track the analyzer changes between the 2026-11-30 snapshot and now
  (overload dedup, dotted-callee-as-call, qualified base refusals, `@overload` multiplicity rule).
  The baseline artifact predates rounds 1-3; per-type movements above are the net of all of them,
  not a single PR.
- **The defined pass condition still holds**: 0 outgoing unresolved per label; 65 incoming
  UNEXPLAINED (decorates, `@register.inclusion_tag`-shaped module-value decorators — the declared
  ceiling); every other unresolved target is classified (declared-dynamic / declared-external /
  declared-local / not-bound-in-file / builtin / star-import-external / qualified-external /
  shipped-submodule / stale-export).

## Unresolved-class breakdown (now, project scope, target)

calls: declared-dynamic 27,593 · declared-external 31,426 · declared-local 13,048 · not-bound-in-file 54 · builtin 3,057 · star-import-external 170.
uses: declared-dynamic 25,240.
references: qualified-external 883 · builtin 375 · declared-local 143 · not-bound-in-file 29 · star-import-external 8 · declared-dynamic 3.
exports: shipped-submodule 3 · stale-export 1.
extends: qualified-external 312 · builtin 72 · declared-local 15.
implements: qualified-external 11.
decorates: builtin 6,551 · qualified-external 3,837 · UNEXPLAINED 65.
