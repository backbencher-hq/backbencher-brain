# F# — tree-sitter-fsharp 0.3.12 refusal review

Reviewed under M14.0.F11 (`script/m14/verify-grammar-leaves.ts --lang fsharp --sample 250`),
pre-screened by `script/m60/fsharp-0312-repro-battery.ts`.
Evidence: `validation/m14/results/M14.0.F11.fsharp.json` (claim level L3).
Adjudication: `validation/m60/grammar-adjudications.json`.

Pinned build: **0.3.11, patched** (module_val_declaration, nullable_type).
Candidate: the wasm shipped inside the `tree-sitter-fsharp` 0.3.12 npm tarball,
`language.version` 15 — the same ABI as the pinned build.

## The three F11 criteria, all failed

| criterion | measured (sample 250) |
|---|---|
| G1 no newly-damaged file | damaged 23 → 28, sites 363 → 456, ERROR lines 16,570 → 17,334 |
| G2 clean files keep a byte-identical s-expression | 12 of 227 clean files differ |
| G3 no lost symbol / qualifier / (label,target) pair | residue = 4,127 symbols, 253 qualifiers, 4,576 pairs; raw vanished 4,129, lost 4,593; **repaired 2 / 0 / 0 / 0 / 0** |

At `--sample 100` the same direction is steeper (damaged 12 → 18, sites 404 → 1,168;
G2 7 of 88), so the result is not a sample artefact.

G3's repair panel is the load-bearing number: moved 2, keyword 0, predefine 0,
not-a-declaration 0, pairs-retired 17. The loss is **residue**, not a diff the repair
rules can account for.

## The battery carries the weight, and this is why

The A/B is 0.3.12 against **our patched** 0.3.11, so part of G3 measures the absence
of our two rules rather than 0.3.12's own quality. That confound is the reason the
verdict does not rest on F11 alone.

The triage's own 24 minimal reproducers were run unmodified
(`validation/m14/results/fsharp-error-repro.json`):

- breaking under the pinned grammar: **8**
- fixed by 0.3.12: **0**
- regressions: **0**
- controls held: **16/16**

0.3.12 shipped 2026-09-12, twelve days **before** this repository's own F# triage
(commit `344f176b`) named the six gaps — and it closes none of them. It adds nothing
worth porting the patch onto, so the patch would stay on 0.3.11 either way.

## Known limit, recorded so two runs stay comparable

`--sample 400` does not complete: the G2 s-expression comparison dies with
`call_indirect to a signature that does not match` at `C._ts_node_to_string_wasm`.
This is **not** an ABI mismatch — all three wasms report `language.version` 15 and
`toString()` succeeds on all three for a trivial parse. It is input-dependent: the
grammar exhausts the fixed web-tree-sitter heap on the compiler's largest files, the
same fragility that appears as a `ts_malloc_default` abort when walking the 6,627-file
corpus. Future F# grammar decisions are therefore gated at `--sample 250` or below,
with the sample stated.

## Recovery reading — reported, not counted as the failure

Across 121 files with zero files losing material structure: median file delta 0%,
aggregate named-node delta +0.7%, error lines +180.6%. The error-node reading is not
treated as damage because for this grammar error-node count is a known-bad proxy (a
previous build hid ~1,000 errors inside one 1,900-line ERROR node), while F11's
per-file error-line figure is the usable one.

**Verdict: `refused`.** The newer release does not contain the constructs this lane
fails on, and it loses material structure the pinned build keeps.
