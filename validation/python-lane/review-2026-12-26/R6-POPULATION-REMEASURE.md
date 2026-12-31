# Python round-6 whole-population re-measure (2026-12-31)

Instrument: `script/m14/python-endpoint-resolution.ts` over the full admitted corpus
(`/home/ishaq2321/bb_tests/repositories`) at wave-6 head: **11,490 files parsed, 0 failed**,
220,350 symbols, 1,371,568 relationships. Artifact regenerated at
`validation/m14/fixtures/python/resolution-verdict.current.json` (analyzer digest matches);
`resolution-verdict-gate.ts` → **PASS with 0 UNEXPLAINED incoming targets and 0 outgoing unresolved**
(was 65 UNEXPLAINED at wave-5).

## The headline: the UNEXPLAINED axis is now zero

The 65 UNEXPLAINED incoming targets in the R5 verdict were all `@register.simple_tag` /
`@register.inclusion_tag` dotted decorators over a module-level VALUE (`register = template.Library()`
in wagtail template tags). PY-R6-A01 emits `reasonCode: dispatch-on-receiver` on those rows, so the
instrument's classifier now places them in `declared-dynamic`:

| corpus scope | R5 | R6 |
|---|---:|---:|
| decorates unresolvedClass | builtin 6,551 · qualified-external 3,837 · **UNEXPLAINED 65** | builtin 6,551 · qualified-external 3,804 · declared-dynamic 98 |
| total incoming UNEXPLAINED | 65 | **0** |

## Delta vs the wave-5 artifact (11,490 files, 220,316 symbols, 1,371,534 rels)

| type | edges R5 → R6 | resolved R5 → R6 | ambiguous R5 → R6 |
|---|---:|---:|---:|
| calls | 538,427 | 160,807 → 160,805 (−2) | 291,405 → 291,407 (+2) |
| uses | 430,058 | 54,241 → 54,228 (−13) | 349,722 → 349,735 (+13) |
| contains | 136,357 → 136,391 (+34) | 37,113 → 37,106 (−7) | 99,012 → 99,053 (+41) |

Totals: edges 1,371,534 → 1,371,568; resolved 338,749 → 338,727; ambiguous 833,414 → 833,470;
external 61,472; unresolved 112,835. All 11 labels present; 0 outgoing unresolved.

## Reading the small deltas

- **contains +34 / symbols +34** is PY-R6-A02: a class that BOTH annotates a field and lists it in
  `__slots__` now publishes the slot name per-site as well (previously the class-body annotation
  shadowed the slot declaration). That adds the slot symbols and their `contains` edges.
- **uses −13 resolved, +13 ambiguous** follows from those new class-attribute symbols: member reads
  whose target name now has one more declaration are ambiguous rather than resolved by name. No bind
  was invented and the oracle differential on the fixture corpus is 0 missing / 0 unexplained.
- The decorates change is a REASON-CODE change only (the row's resolution state is unchanged): it
  moves 65 rows from the defect axis into the declared-dynamic class, which is exactly what the
  verdict's own rules ask for.
- PY-R6-A03 (local alias receiver) and PY-R6-01 (colon-target imports) are correctness/coverage fixes
  that show on probes/fixtures rather than on the whole-population resolved count.

## Scope of the remaining residual (unchanged in character)

The dominant population is still Python's runtime dispatch: calls 54.1 % ambiguous, uses 81.3 %
ambiguous — member calls/reads whose receiver type the source never states. Every remaining
unresolved target is now classified (declared-dynamic, declared-external, declared-local,
qualified-external, builtin, not-bound-in-file, star-import-external, shipped-submodule,
stale-export); none is unexplained.
