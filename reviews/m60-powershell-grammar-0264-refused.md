# PowerShell — tree-sitter-powershell 0.26.4 refusal review

Reviewed under `script/m60/powershell-0264-repro-battery.ts`.
Adjudication: `validation/m60/grammar-adjudications.json`.
Evidence: the repro battery's own numbers, recorded in the adjudication.

## This verdict has NO F11 A/B, and the reason is the corpus

Every other refusal in this series rests on `script/m14/verify-grammar-leaves.ts`.
This one does not, and the omission is stated rather than papered over.

The PowerShell repository's **553 tracked `.ps1`** files cannot carry an A/B verdict:

- 182 carry grammar errors, and **166 of those are the repository's OWN
  intentionally-invalid parser-error test fixtures** (`unexpectedErrorFiles: 0`);
- G1's "newly damaged" would therefore fire on a file *designed* to fail, for either
  grammar;
- the discriminating population is instead the **16 named limits**.

F11 still gained a `powershell` lane so a gated verdict stays available; it is simply
not the right first instrument here. The battery is, and it is what this ruling rests on.

## Provenance, on both sides

- **Candidate** `tree-sitter-powershell@0.26.4`: fetched, rebuilt from source with
  tree-sitter CLI 0.26.9, and the rebuild reproduced the published prebuilt
  **byte-for-byte** (`79612413…`, 1,088,467 B) — so the adjudicated artifact is
  provably upstream's own.
- **Pinned** `wasm/tree-sitter-powershell.wasm` sha256 `1d30b5a2…`, 983,236 B, is
  **byte-identical** to the npm tarball wasm of `tree-sitter-powershell@0.25.10`
  (2025-12-08). The lane shipped its whole life with no version recorded anywhere;
  that debt is now closed and written into `docs/analyzers/powershell.md`.

## The battery

| reading | value |
|---|---:|
| cases | 24 |
| named limits reproducing | 12 |
| controls | 9 |
| controls held | 9/9 |
| fixed by 0.26.4 | **0** |
| regressions | 0 |
| still broken | 12 |
| misattributed in the M12 artifact | 6 |

The controls are what make the 12 a measurement rather than a list: 9/9 held.

The 6 **misattributed** cases are a second, separate defect — 6 of the constructs the
M12 artifact names for a file PARSE STANDALONE, so the construct recorded as that
file's cause is not what breaks it. They are excluded from the denominator, because
counting them would inflate the limit count and flatter any candidate.

## Recovery reading

Across 121 files with zero files losing material structure: median file delta 0%,
aggregate named-node delta +0.1%, error lines −3.3% — neutral to marginally better on
the broad corpus. That is the same "not worse, not different" shape F# 0.3.12 showed.

**Verdict: `refused`.** Being behind is not the problem; the newer release does not
contain the constructs this lane fails on.
