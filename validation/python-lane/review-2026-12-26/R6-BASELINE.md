# Python wave-6 baseline (2026-12-30, main 0b8de5dea)

Starting point = end of wave 5 (whole-population verdict artifact: 11,490 files, 1,371,534 edges,
220,316 symbols):
- resolved 338,749 (24.7%), ambiguous 833,414 (60.8%), external 61,472, unresolved 112,835.
- calls 538,427: 29.9% resolved, 54.1% ambiguous; uses 430,058: 12.6% resolved, 81.3% ambiguous.
- decorates 32,257: 4,429 resolved (13.7%), 14,123 ambiguous, 10,453 unresolved -> 65 UNEXPLAINED
  incoming (all `register.simple_tag` / `register.inclusion_tag` in wagtail template tags).
- imports 99,825: 25.1% resolved, 11.6% ambiguous, 39.7% external.
- unresolved causes: calls declared-dynamic 27,582 · declared-external 31,426 · declared-local
  13,048 · not-bound-in-file 54 · builtin 3,057 · star-import-external 170;
  uses declared-dynamic 25,191; references qualified-external 883 · builtin 375 · declared-local 143;
  decorates builtin 6,551 · qualified-external 3,837 · UNEXPLAINED 65.
- verdict gate PASS (0 outgoing unresolved; 65 unexplained within declared ceiling).

## Wave-6 targets
1. Analyzer (PY-R6-A*): fresh review for wrong/missing facts; the 65 UNEXPLAINED decorates reasonCode;
   ambiguity reduction with sound evidence; verify R5 held.
2. Store (PY-R6-0*): colon-target import decoy bind; owner/policy consistency; same-file preference.
3. Cross-language (PY-R6-XL*): verify R5 truthfully on corpora; residual Python shapes; consumers; gates;
   clean-host bridge timings.

## Baseline gates at 0b8de5dea
- python fixtures 102/0; bridge contract 58/58; xl-fixes 9/9; tsc clean.
