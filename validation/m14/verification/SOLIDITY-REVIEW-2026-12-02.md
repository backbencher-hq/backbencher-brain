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

---

## Unit 2 — the index arm: solidity's real resolution is 5,077, not 4,561

**This is the finding of the lane, and it is the one correction in four waves that moves a
number UP.**

### The measurement

Same gate, same 420 files in `--repo=solidity`, two arms differing only in `--index`:

| type | index-less | indexed | delta |
| --- | --- | --- | --- |
| `calls` | 6,700 · **4,561** resolved · 941 amb | 6,587 · **5,075** resolved · 314 amb | −113 edges · **+514 resolved** |
| `extends` | 588 · 550 | 488 · 450 | −100 edges |
| `implements` | 7 · 7 | 107 · 107 | **+100 edges** |
| `decorates` | 31 · 31 | 144 · 144 | **+113 edges** |
| uses / imports / references | — | — | **identical** |

The whole-population instrument arm (`--json solidity sol 0 --index`, 421 files across 2
repos) reads **`calls` 6,590 edges · 5,077 resolved · 314 ambiguous**.

### Why it matters

The gate builds a project index for **eleven** languages and says for those *"this population
IS production's."* Solidity is one of them. Every solidity figure quoted before today — including
this lane's own instrument — described a code path **the product does not take for this
language**. The index-less arm is not merely conservative; it is a different code path.

`if (projectIndex && ...)` gates every receiver-separating pass in the analyzer: **W7**
(receiver-typed member), **W14** (container element type), **W14b** (conversion receiver),
**W15** (implicit-`this` inherited call), and the modifier discriminator that decides
`decorates` vs `calls` (`projectMember`/`projectSymbol`). With no index those channels are
switched **off**, and their rows surface as ambiguity.

### The 113 is a reclassification, not a loss — proven row by row

The exactness of `calls −113 / decorates +113` was suggestive; the row diff is the proof.
`script/m14/solidity-index-diff.ts` runs both arms through `pool-worker.parseFile` (the gate's
own parse path) and joins on `(source, target, line)`:

```
calls rows that left arm A                 1,322
  → reappear as decorates, same source+line   113   (113 of 113 matched, 0 unmatched)
  → reappear as calls, target REWRITTEN      1,209
net edge change                          1,322 − 1,209 = 113   ← closes exactly
```

**Zero calls rows were lost.** The 1,209 are the same call sites with an index-qualified target
(`_msgSender` → `Context._msgSender`); on the indexed arm **not one bare `_msgSender` row remains
in the non-resolved set** (measured: 0 of 1,512 dumped rows).

Worked examples of the 113 (all modifier applications, matching the `decorates` discriminator):

| source : line | before (`calls`) | after (`decorates`) |
| --- | --- | --- |
| `transferOwnership:43` | `onlyOwner` | `onlyOwner` |
| `beginDefaultAdminTransfer:195` | `onlyRole` | `onlyRole` |
| `installModule:139` | `onlyEntryPointOrSelf` | `onlyEntryPointOrSelf` |

### `extends −100` → `implements +100`: the same rule, the other direction

Also an exact mirror, and correct: Solidity's `contract X is IY` where `IY` is an **interface**
is interface *implementation*, not class extension. The index supplies the declaration kind that
the file alone cannot know. All 100 lost `extends` rows target `I`-prefixed interfaces
(measured 60/60 in the sampled artifact, 0 non-interface targets).

### Correction to the instrument

The instrument declared `index=yes` in `meta.population` but carried numbers from
**2026-11-14** describing an older analyzer — `calls` 4,467 resolved / 924 ambiguous. A reader
checking the flag against the numbers would have found them irreconcilable. Regenerated with
`script/m14/arm-declaration.ts` from a fresh whole-population indexed arm, digest re-truncated to
the 16-hex convention, and `meta.arm` now names the arm file so **every number can name its arm**.

Artifacts: `validation/m14/measurements/solidity-gate-baseline-2026-12-02.txt` (index-less) ·
`solidity-gate-indexed-2026-12-02.txt` (indexed) ·
`solidity-gate-whole-indexed-2026-12-02.json` (instrument arm) ·
`solidity-index-row-diff-2026-12-02.json` (the row diff).

### The census: is the remaining ambiguity separable?

Of the **941** index-less ambiguous `calls` rows (`amb(kind)` 203 is a **subset** of `amb(decl)`
— the two are not added; the column sum closes 4,561 + 941 + 1,180 + 18 = 6,700 exactly):

| evidence available on the row | rows |
| --- | --- |
| a **dotted receiver** written in source | **585** (62%) |
| a bare callee (`_msgSender()`, `emit X()`) | 340 |
| not on the row's line (modifier applications) | 16 |

**585 of 941 is not a floor — it is the work the index arm already does.** The indexed arm takes
ambiguity from 941 to **314**, and the residual 314 is what remains after every receiver channel
has fired. That residual is the real floor, and it is 3× smaller than the number this lane was
briefed with.

---

## BOOM — solidity

Verified by the Lead from HEAD. Full record: `BOOM-SOLIDITY-AND-JULIA-2026-12-02.md`.

```
arbiter        11/11 sections · 0 dead cites · 0 dup headings · digest ok · PASS
digest         sha256:6b8f2bde9b09cf53 == the analyzer bytes on disk
fixtures       37/37 pass, 0 fail
mutants        50/50 caught, 0 survived
declaration    12 forms match the grammar count EXACTLY; the function surface reconciles both sides
15 values      15/15 with a verdict + count
fabrication    1 latent class (EVM_BUILTIN_NAMES, 7 opcodes absent), 0 active rows — recorded, NOT patched
fallback       0 / 0 / 0 over 420 files
arm            index=yes — the production population for this language
```

**Contributions, in order of campaign value:**

1. **`otherUnresolved` charges VERIFIED rows to a column named the opposite** — found at
   `arm-declaration.ts:119-127`, measured fleet-wide at **55,813 rows across eight lanes**. Every
   "share resolved" figure this campaign has published is a **floor, not a rate**.
2. **The index arm IS production**, and it moves the number **UP**: `calls` resolves **5,077, not 4,561**
   (+11.3%). **The first correction in the campaign that improved a lane rather than reducing it.**
3. **The 113-row swap was a RECLASSIFICATION**, proved row-by-row with zero loss — and the generalisable
   lesson: *a `--dump` prints only non-resolved rows, so **a filtered artifact cannot answer an unfiltered
   question**.*
4. **`EVM_BUILTIN_NAMES` latent class refused** — 7 opcodes absent, **0 active rows**, and it declined to
   patch: *a fix that moves no measured row is a fix no gate can check.*
5. **The instrument was lying about its own arm** — declaring `index=yes` while carrying 2026-11-14 numbers.
   Fixed; `meta.arm` now names the artifact, so **every number can name its arm**.

**Solidity is closed.**
