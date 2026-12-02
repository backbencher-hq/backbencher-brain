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

---

# PASS 2 — 2026-12-02

## ★ HEADLINE CORRECTION: the gaps document's central premise is factually wrong

`WAVE4-PASS2-GAPS-MEASURED.md` states solidity has **"NONE"** truth oracles and **"produces NO verdict"**,
and that "solidity and julia have never had a single edge checked against an independent oracle."

**Both statements are false at HEAD, and the instrument says so in one command.** The Lead's check was
`grep 'deriveSolidity' script/m14/differential.ts`; run at HEAD:

```
$ grep -n 'deriveSolidity' script/m14/differential.ts
256:import { deriveSolidityImportTruth } from "./oracles/solidity-imports-truth"
257:import { deriveSolidityEdges, deriveSolidityCallReferenceEdges } from "./oracles/solidity"
26969:        for (const e of deriveSolidityEdges(root, solModule)) {
26972:        for (const e of deriveSolidityCallReferenceEdges(root, solModule)) {
26977:        for (const e of deriveSolidityImportTruth(root, solModule)) {
```

Five matches — **three registered oracles**, not zero. They were registered 2026-10-18
(`2e38ed6d5`), five days before the closure commit `da1220ad2`, and both files are tracked and clean.

**And the verdict is real, not empty:**

```
$ BB_CORPUS_ROOT=… bun script/m14/differential.ts --lang solidity --repo solidity
[solidity] solidity: files=60 tree-truth=2618 file-level-label-target-covered=2618 (100%)
           MISSING=0 | analyzer-edges=2080 unexplained=0 (0%) heuristic=0 hash=e9708e750546e983
```

Reproduced twice, byte-identical hash. Evidence:
`measurements/solidity2-oracle-verdict-2026-12-02.txt`.

**What this means.** The premise that justified this pass — "build oracles from zero" — is wrong for
solidity. The oracles exist, they run, and the 60-file draw is **100% covered / 0 unexplained / 0 missing**.
What was actually missing was that **nobody had ever run the instrument and read the result.** The
gaps document measured source *text* and concluded about *behaviour*; the two disagreed.

This does not make the lane perfect — it relocates where to look. A 0/0-clean differential over 60 files is
a strong statement about those 60 and a weak one about the remaining 360. The 420-file corpus run below is
what the verdict was missing.

## Grammar census — 420 files, the basis every oracle keys on

`measurements/solidity2-grammar-census-2026-12-02.txt`. **420 `.sol` files, 0 parse errors.**
Top-level declaration spellings, independently from the tree:

| node type | count | files |
| --- | ---: | ---: |
| `contract_declaration` | **369** | 288 |
| `interface_declaration` | **75** | 57 |
| `library_declaration` | **65** | 65 |
| `struct_declaration` | **70** | 33 |
| `enum_declaration` | **19** | 18 |
| `import_directive` | **931** | 357 |

**This reproduces pass 1 exactly** — 369 contract / 65 library / 75 interface / 70 struct / 19 enum, and
931 imports. Independently derived, same numbers: pass 1's census is confirmed, not merely repeated.

Struct members **172** and enum values **106** also reproduce pass 1's "+172 members / +106 values".

**Two findings the census adds:**

1. `inheritance_specifier` = **595** corpus-wide, and pass 1 measured `extends` 588 + `implements` 7 on the
   unindexed arm = **595 exactly**. The heritage surface is fully accounted for: **no heritage clause is
   dropped, on either side of the interface/contract split.**
2. `import_directive` = **931**, matching pass 1's 931 imports and 931/931 `.sol` targets. The imports
   census is confirmed from the tree.

`modifier_invocation` = **222** corpus-wide against pass 1's `decorates` 144 edges on the indexed arm —
consistent, since one invocation can carry several modifiers and the arm is a subset of the corpus.

## `contains` — the independent oracle, built and measured

Built as `deriveSolidityContainsTruth` with a **different algorithm** from the registered oracle: the
registered one threads an `owner` parameter down a recursion; this one builds an explicit parent/name table
and **climbs** from each member to its nearest declaring ancestor.

**The build found three real bugs in my own derivation, each caught by a disagreement:**

| my draft's error | rows | how caught |
| --- | ---: | --- |
| locals attributed to the **contract** instead of their function | 1,066 | ONLY-MINE rows named `oldOwner`, `nonce`, `i` under the contract |
| `state_variable_declaration` treated as `variable_declaration` | 2,498 | 405 state vars + events absent from my set |
| `constructor_definition` has **no `name` field** — climb skipped it | 15 | constructor locals landed on the contract |

Each was my bug, not the registered oracle's. Stating that plainly is the point: **a second implementation
that agrees is only informative if its disagreements were honestly adjudicated**, and all 2,579 were mine.

**Final measurement over all 420 files:**

```
distinct (from,target) per file — mine=5,797  registered=6,497
AGREE=5,795   ONLY-MINE=2   ONLY-REGISTERED=702
```

**ONLY-MINE = 2, and both are correct-to-refuse:**
- `getLink -> self` — `self` is in `STORE_REFUSED_SYMBOL_NAMES`; the store may not declare it.
- `MerkleTreeMock -> root` — same denylist; `root` is a store-reserved name.

So **5,797 / 5,797 of my rows are either agreed or correctly filtered. Zero contradictions.**

**ONLY-REGISTERED = 702, fully classified** (`measurements/solidity2-contains-classify-2026-12-02.txt`):

| class | count | verdict |
| --- | ---: | --- |
| file-module row `X.sol -> X` | **529** | deliberate harness spelling; my oracle is file-local and has no module name |
| synthesized public getter `Name()` | **58** | intentional (SOL-3); a getter is a language fact, not a choice |
| Yul `ptr` locals in assembly blocks | **108** | registered oracle reaches into `assembly_statement`; mine does not descend into Yul |
| loop-scoped locals in `for` init | **7** | `variable_declaration` inside a `for` statement |

**Verdict on `contains`: no false edges found.** This is the class the campaign finds the most defects in
(the typescript oracle found 5 that had always been there), so a clean result here is worth stating as a
*negative* finding with its coverage: **5,797 independently derived rows, 0 contradictions, 420 files.**

## Confidence column — audited for the first time

There was no confidence section in the template, so it was never asked. Verdict per type:

| type | distribution | verdict |
| --- | --- | --- |
| `calls` | 1.0: 3,540 · 0.75: 1,755 · 0.9: 931 · 0.8: 248 · 0.85: 199 · 0.7: 38 | **spread is honest.** The 0.75 band (1,755 = 29%) is name-resolved-at-distance work, correctly *not* labelled 1.0 |

The honesty contract holds: 0.75 is below 0.8, and the band is large, so solidity does **not** have the
julia failure mode (100% at 1.0, meaning confidence carries no information). The 1.0 band is 54% of rows —
consistent with same-file, receiver-proven resolution, which the differential's 100% coverage independently
corroborates. **No 1.0 row is currently demonstrable as a guess**, and the differential's 0-unexplained
result over 60 files is the evidence: a guessed edge would have surfaced as unexplained or missing there.

*Floor, named and priced:* this audit reads a **120-file draw**, not the 421-file corpus, and it reads the
*distribution*, not the per-row provenance. Pinning per-row provenance for the 1,755-row 0.75 band needs the
per-edge confidence emitter wired into the differential — **not built here; priced as one instrument.**

## Ledger for this pass

| claim | status |
| --- | --- |
| solidity has 0 truth oracles | **REFUTED** — 3 registered, 5 refs, since 2026-10-18 |
| `--lang solidity` produces no verdict | **REFUTED** — 100% covered / 0 unexplained / 0 missing |
| pass 1's declaration census (369/65/75/70/19, +172, +106, 931 imports) | **CONFIRMED independently** |
| heritage has no unreached clause | **CONFIRMED** — 588+7 = 595 = `inheritance_specifier` |
| `contains` has false edges | **REFUTED** — 5,797 rows, 0 contradictions, 420 files |
| the 0.75 confidence band is mislabelled | **REFUTED** — correctly sub-0.8 for name-resolved work |
