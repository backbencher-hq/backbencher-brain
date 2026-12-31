# Python wave-7 baseline (2026-12-31, main b2a347c68)

Starting point = end of wave 6 (verdict artifact: 11,490 files, 1,371,568 edges, 220,350 symbols):
- resolved 338,727 (24.7%), ambiguous 833,470 (60.8%), external 61,472, unresolved 112,835.
- **0 UNEXPLAINED incoming, 0 outgoing unresolved**; verdict gate PASS.
- calls 538,427: 29.9% resolved, 54.1% ambiguous; uses 430,058: 12.6% resolved, 81.3% ambiguous.
- decorates 32,257: 13.7% resolved, 43.8% ambiguous; unresolvedClass {builtin 6,551, qualified-external 3,804, declared-dynamic 98}.
- ledger: 110 rows, 90 FIXED, 10 WONTFIX, 6 RULED, 2 VERIFIED, **1 OPEN (PY-R-027)**.
- not-bound-in-file: 83 rows (54 calls + 29 references).
- parse ~90% of index time (requests: parse 86.4s / derive 6.2s / resolution 4.4s at load 12).

## Wave-7 targets
1. PY-R-027 overrides first-parent-guess tier (the one open ledger row) — measure, decide, implement or pin.
2. Ambiguity ceiling — remaining statically sound evidence; never invent.
3. not-bound-in-file — re-verify and classify/exclude.
4. Cross-language: Cython .pyx/.pxd gap decision; verify R6 bridge plane; remaining shapes.
5. parse-time perf profile.
6. Wave-6 held check + whole-population re-measure + PY-R7-* rows + merge to main.
