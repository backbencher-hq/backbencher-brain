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

## Ambiguous / unresolved by analyzer reason (whole population, from the verdict artifact)
- calls (538,427): dispatch-on-receiver AMBIG 140,522 / RESOLVED 16,065 / UNRESOLVED 13,931;
  bare-name-callee AMBIG 74,595 / RESOLVED 88,219; external-member-call AMBIG 42,213 / UNRESOLVED 31,426 /
  RESOLVED 15,389; dispatch-on-parameter AMBIG 34,048 / RESOLVED 41,150 / UNRESOLVED 13,662;
  local-callee UNRESOLVED 13,048.
- uses (430,058): member-read AMBIG 349,219 / RESOLVED 54,695 / UNRESOLVED 25,240.
- decorates (32,257): AMBIG 14,123 / UNRESOLVED 10,453 / EXTERNAL 3,252 / RESOLVED 1,729 / VIA_LEAF 2,700.
- imports (99,825): EXTERNAL 39,628 / RESOLVED 25,100 / MODULE_ITEM 23,506 / AMBIG 11,565.

The dominant ambiguous causes are receiver-type-dependent calls (dispatch-on-receiver, member-read):
the analyzer has no receiver type for most member calls/reads. Static type evidence the analyzer
can still add (annotations, return types, container elements, narrowing) is the lever.

## Host-load note (2026-12-29 09:30)
An index of requests during the wave took 9m48s and dropped `tests/test_requests.py` (73/74
files) with the watchdog deferring (`loadAverage1m: 44` on 8 CPUs, other lanes indexing in
parallel), then `SIGTERM` cancelled it. The requests baseline earlier took 70.9s with the same
tree. So the slow wall-clock is HOST CONTENTION from parallel lane jobs, not a Python analyzer
or store regression — the 30-min sqlalchemy / 25-min cython timings observed in round 4 are
the same contention. No perf fix is warranted without a quiet host; re-measure then.

## Wave-5 measurement on requests (clean host, load 2.16, 2026-12-29 13:12)
Index 74/74 parsed, 0 errors, 0 timeouts, 26.6s (parse 23.1s, derive 3.1s) — the earlier
7-10 min runs were host contention (load 30-44 from other lanes), not code.
Python resolutions now: calls 2070/1140 (was 1138 at round-4 end), uses 1487/1068 (was 1066),
contains 1026/1026, imports 591/255, references 565/267, decorates 142/5, overrides 64/64,
extends 63/43, instantiates 35/35, exports 25/25, implements 3/0.
Wave-5 gains so far: +2 calls, +2 uses via indexed/NamedTuple/isinstance/chained-typed-root
owner evidence (the corpus exercises only a few shapes of each).

## Wave-5 cross-language on requests
import-path facts 279 (round-5 start) -> 284 (after py-xl's PY-R5-XL01 import-path shapes:
bare-dot `from . import x`, star, multi-name, importlib.import_module literals).
No cross-family Python links on requests (no second language pairs by contract).
