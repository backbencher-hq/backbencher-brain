# Python wave-5 baseline (2026-12-29, main f8712fa20)

Starting point after round 4 (whole-population verdict artifact, 11,490 files, 1,370,835 edges):
- resolved 339,325 (24.8%), ambiguous 832,084 (60.7%), external 61,472, unresolved 112,896, module 25,058.
- calls: 538,427 edges, 29.9% resolved, 54.1% ambiguous, 14.0% unresolved.
- uses: 430,058 edges, 12.7% resolved, 81.2% ambiguous.
- imports: 99,825, 25.1% resolved, 11.6% ambiguous, 39.7% external.
- decorates: 32,257, 5.4% resolved (+VIA_LEAF 13.7%), 43.8% ambiguous, 32% unresolved.
- Verdict gate PASS: 65 UNEXPLAINED incoming (decorates within ceiling), 0 outgoing unresolved.

## Wave-5 targets (scopes)
1. Analyzer (PY-R5-A*): calls/uses ambiguous cause — receiver/type evidence the analyzer has but drops.
2. Store (PY-R5-0*): import-bound reach beyond round 4 (re-export chains, namespace member calls, aliases in
   more row types), owner-resolution for all evidence kinds, ambiguity handling.
3. Cross-language (PY-R5-XL*): close parked items (routes fixture new-extractor shapes, rvb1-3 link arm),
   re-measure coverage, remaining Python bridge shapes, perf profile.

## Requests corpus baseline (wave-5 start)
Indexed requests: 74 files, 8 languages, 70.9s total (parse 66.5s, derive 3.8s — the 30-min
sqlalchemy time observed earlier was worker contention across parallel lanes, not a fixed cost).
Python: calls 2070/1138 resolved, uses 1487/1066, contains 1026/1026, imports 591/255,
references 565/267, decorates 142/5, overrides 64/64, extends 63/43, instantiates 35/35,
exports 25/25, implements 3/0.
XL facts: import-path 279 only; links 0 (no cross-family counterpart in requests).
