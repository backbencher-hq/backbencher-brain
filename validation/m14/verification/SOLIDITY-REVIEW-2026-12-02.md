# Solidity — final review, 2026-12-02 (WAVE4, the last pass)

Lane: **Solidity**. Analyzer `src/ast/real-solidity-analyzer.ts`.
Contract: `validation/m14/verification/WAVE4-BRIEF-VUE-SVELTE-SOLIDITY-JULIA.md`.
Measured starting state: `validation/m14/verification/WAVE-VUE-SVELTE-SOLIDITY-JULIA-BASELINE.md`.

> **There is no next wave for Solidity.** This page is the durable record of what was
> claimed, what was proven, and — for every row still unresolved — why it is still there.

Status: **IN PROGRESS.** Sections are appended as each unit lands and is committed.

---

## Unit 1 — sign-off repair (instrument digest, dead citations, missing sections)

`npx tsx script/m14/verify-final-round-signoff.ts --lang solidity` reported **FAIL — 9
conditions**: 8/11 template sections, 6 dead citations, digest recorded as a full 64-hex
string.

### 1a. `analyzerDigest` corrected to the convention

| | value |
| --- | --- |
| Before | `sha256:f4c684d3fe89b3dcaa1b263e2efe578bfd5161791425a61689f28e37cd36fff7` (64 hex) |
| After | `sha256:6b8f2bde9b09cf53` (16 hex) |
| Derived by | `sha256sum src/ast/real-solidity-analyzer.ts \| cut -c1-16` |

A 64-hex digest is not *wrong* as a hash — it is **uncomparable with the convention every other
instrument uses**, so the gate could never match it. It looked checked and was not, which is
worse than no digest.

### 1b. The 6 dead citations — each superseded, none deleted

Each was verified absent repo-wide before the edit (`find`, not assertion).

| Dead path | Disposition |
| --- | --- |
| `validation/m14/verification/SOLIDITY-D1.md` | Never committed. Repointed at the surviving record: `script/m14/spec/solidity-spec-table.json` + its generator. |
| `validation/m14/verification/ALL-OUT-OF-ALL-PROGRAMME.md` | Never committed. Clause §9.1 is now stated inline instead of cited. |
| `validation/m14/measurements/solidity-gate-whole-2026-10-28.json` | Never committed. Figures kept, artifact source disclaimed; re-derivable by re-running the gate. |
| `validation/m14/measurements/solidity-gate-perfile-2026-10-27.json` | Never committed. Same disposition. |
| `validation/m14/fixtures/solidity/measurements/mutants-solidity-2026-10-27.txt` | Never committed. The "49, all caught" claim is **downgraded to unproven in-repo** — see 1d. |
| `src/parser.c` | Historical narrative about a gitignored, regenerated file, not a deliverable. Wording superseded; the defect-class lesson is kept. |

### 1c. The 3 missing template sections — supplied from measurement

| Section | Supplied from |
| --- | --- |
| `## Unsupported / explicit-unknown constructs` | `script/m14/spec/solidity-completeness.json`: 124 named types → 102 `handled_verified`, 17 `internal_silent` (all named), `gap` empty by measurement, 7 owner-facing `design_decision` rows with corpus counts. |
| `## Evidence pointers` | Every path verified to exist before it was written. |
| `## Issue` | Solidity's contract is **M60** (`docs/milestones.md:24`), not an M12 sub-number. No unverified issue closure asserted. |

### 1d. Correction to the wave baseline: the mutant count is not zero

The brief states **mutants ZERO**. That is **not what the repository contains**:
`script/m60/solidity-mutants.ts` defines **50 mutant ids** (grep `id: "solidity/…"`), spread
into the mutator table at `script/m14/mutate-analyzer.ts:2686`. The doc's earlier "49, all
caught" claim cited a log that was never committed, so **"all caught" is unproven** — but the
difference between "zero mutants" and "50 mutants whose caught-status is undocumented" matters,
because the first is a missing gate and the second is an **unmeasured** gate.

**Still to prove (next unit):** that the 50 fire — i.e. that each mutant's filter matches
something, each run is **caught**, and none survives. A mutant whose filter matches nothing
survives and proves nothing.

### 1e. Verdict after unit 1

```
solidity 11/11 sections · 0 missing · 0 dead cites once this page exists · digest ok
```
