# Python round-7 whole-population re-measure (2027-01-01)

Instrument: `script/m14/python-endpoint-resolution.ts` over the full admitted corpus
(`/home/ishaq2321/bb_tests/repositories`) at the wave-7 head: **11,490 files parsed, 0 failed**,
220,350 symbols, 1,371,568 relationships. Artifact regenerated at
`validation/m14/fixtures/python/resolution-verdict.current.json` (digest refreshed to
`6b336a92…`, analyzer changed by PY-R7-A01); `resolution-verdict-gate.ts` → **PASS: 0 UNEXPLAINED
incoming, 0 outgoing unresolved**.

## Verdict totals are unchanged from R6

| metric | R6 | R7 |
|---|---:|---:|
| edges | 1,371,568 | 1,371,568 |
| resolved (incl. VIA_LEAF) | 338,727 | 338,727 |
| ambiguous | 833,470 | 833,470 |
| external | 61,472 | 61,472 |
| unresolved | 112,835 | 112,835 |

That is the expected shape: R7's changes are the **overrides correctness tier** (a row's
confidence/reasonCode and which symbol an override binds to, not whether it resolves), a
`.items()` value-target owner evidence class (adds owner metadata to existing `uses` rows in a
fixture, not new rows on these corpora), and cross-language extraction. None of them changes the
population resolution census; they change whether the edges are TRUE.

## What R7 fixed (see PYTHON-LEDGER.md for the 15 `PY-R7-*` rows)

- **PY-R-027 — the last OPEN row — DECIDED and FIXED (`be2421c55`)**: the `overrides` pass now
  consults the complete project index (`typeKinds`/`typeMembers`/`typeBases`, inheritance-closed,
  fail-closed without an index). On sqlalchemy the guess tier drops **3,972 → 983 (−75%)** and
  verified rises **682 → 1,518 (+836)**; a base that is resolved-and-absent has its guess
  suppressed instead of fabricated; unknown bases keep the 0.5 guess the family contract allows.
- **PY-R7-01** Python override self-edges refused (`fd391b567`): requests overrides bound 64 → 14,
  self-edges 50 → 0.
- **PY-R7-05** override companion write-back: confirmed rows get their verified metadata
  (`mro-base-declares-method` / `structural`) instead of staying `first-parent-guess` at 0.95
  (660 stale rows on sqlalchemy); refuted first-parse rows are withdrawn (1,863 surviving rows
  measured at the R7 baseline).
- **PY-R7-06** override retarget derives the owner from `owner_symbol_id` (Python method
  `qualified_name` is bare), so the guess-tier retarget actually reaches Python.
- **PY-R7-A02** verified-tier overrides rebind to the declaring ancestor (`1ac659d2a`): on the
  sqlalchemy store copy 1,342 verified rows → 1,021 rebound, 258 already correct, 37 ambiguous
  declined, 26 withdrawn (no declaring ancestor). Probe: `Redirect.send → Base.send` (pkg/base.py),
  `InFile.send → LocalBase.send`, not the sibling class.
- **PY-R7-A03** `for k, v in d.items()` types the value target from the mapping annotation.
- **PY-R7-XL01..06** cross-language: quoted `sh -c` spawns, JS `python -m`, ctypes
  `cdll/windll.LoadLibrary`, Django `include()` imports; Cython `.pyx`/`.pxd` decided as a
  documented gap (no grammar; 59/60 sampled files parse with ERROR nodes under the Python grammar).
- **Perf**: parse remains ~86–90% of index time; no Python-path O(N²) (requests clean-host
  36.6s total: discovery 50ms · parse 31.6s · derive 4.1s · resolution 3.1s).

## Verification at the R7 head

python fixtures **107/0** · typescript 150/0 · javascript 119/0 · oracle differential **0 missing /
0 unexplained, multiplicity agrees** · bridge contract **72/72** · xl-fixes **9/9** · no-regex gate
PASSED · `tsc` clean.
