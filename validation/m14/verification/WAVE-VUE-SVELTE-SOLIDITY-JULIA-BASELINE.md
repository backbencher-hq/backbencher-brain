# WAVE 4 BASELINE — vue, svelte, solidity, julia

Measured by the Lead on 2026-12-02, **before any lane was dispatched**, so every later claim has a
before-shot. All figures are live gate runs at HEAD, not readings from stale artifacts.

## The analyzers already exist — this wave is review and repair, not creation

| lang | analyzer | fixtures | mutants | grammar audit | corpus | live gate |
| --- | --- | --- | --- | --- | --- | --- |
| **vue** | 3,815 lines | 132 (64 pass) | **58** | PASS | **1,155** `.vue` | `--repo=element-plus` |
| **svelte** | 3,262 lines | 111 (54 pass) | **41** | PASS | **6,147** `.svelte` | `--repo=svelte` |
| **solidity** | 3,518 lines | 69 (37 pass) | **0** ⚠ | PASS | **421** `.sol` | `--repo=solidity` |
| **julia** | 3,505 lines | 54 (11 pass) | **0** ⚠ | PASS | **2,008** `.jl` | `--repo=DataFrames.jl` |

**Fixtures all pass today: vue 64/64 · svelte 54/54 · solidity 37/37 · julia 11/11.**

## ★ THE FOUR INSTRUMENTS ARE ALL STALE, AND ONE IS MALFORMED

```
vue       digest ABSENT from the instrument          analyzer is 92f9f25f6308472e
svelte    recorded 659c7d46bd650055                  analyzer is c5c1d3f172901aeb   MISMATCH
solidity  recorded f4c684d3…ff7 (64 hex = SHA-256)   analyzer is 6b8f2bde9b09cf53   MISMATCH + wrong length
julia     recorded 7f8562e9…e77 (64 hex)             analyzer is 1b7dff329df8a328   MISMATCH + wrong length
```

**solidity and julia record a FULL 64-character SHA-256 where the fleet convention is the first 16 hex
characters** — so even when the analyzer was current, no reader could have compared them against
`analyzerDigestActual()`. A digest that cannot be compared is worse than no digest: it looks checked.

**svelte's instrument has NO `edges` key at all.** Its per-type rows carry `resolved` / `external` /
`ambiguous` / `otherUnresolved` but no total, so a reader summing `edges` gets `None` — and the
`incoming-declaration` shape every other lane uses is broken here. That is an ARTIFACT defect, not an
analyzer one, and it is the first thing the svelte lane must fix.

## Live gate baselines (TABLE 1, resolved against the file's own project)

**vue — `--repo=element-plus`**
```
calls        7,105 edges · 1,173 resolved · 297 amb(decl) · 154 amb(kind) · 1,839 unresolved · 314 extOK
uses         3,444 edges · 3,252 resolved ·  45 unresolved
references   3,547 edges · 2,054 resolved · 707 unresolved · 371 extOK
renders      1,916 edges · 1,434 resolved · 436 unresolved
```

**svelte — `--repo=svelte`**
```
uses         8,664 edges · 6,908 resolved · 261 amb(decl) · 210 amb(kind) · 177 unres
contains     3,604 edges · 3,604 resolved
calls        2,316 edges ·   942 resolved · 410 amb(decl) · 239 amb(kind) · 324 unres
imports      1,547 edges ·     0 resolved · 630 unres · 890 extOK · **23 unverifiable external claims**
renders      1,020 edges ·    76 resolved · 826 amb(decl) · 323 amb(kind) → the worst renders ratio in the wave
```
**VERDICT: FAIL on clause 1 — 2,788 ambiguous/unresolved + 23 unverifiable external claims of 19,745 edges.**

**solidity — `--repo=solidity`** (the best lane of the four)
```
calls        6,700 edges · 4,561 resolved · 941 amb(decl) · 203 amb(kind) · 1,180 extOK · **18 bindOK**
imports        931 edges ·     0 resolved · 931 extOK
references   1,448 edges · 1,377 resolved · 33 amb(decl) · 38 unres
extends        588 edges ·   550 resolved · 38 unres
```

**julia — `--repo=DataFrames.jl`**
```
calls        6,007 edges · 1,061 resolved · 550 amb(decl) · 116 amb(kind) · 4,359 unresolved
references   2,343 edges ·   606 resolved · 70 amb(decl) · 65 amb(kind) · 1,667 unresolved
uses         1,308 edges ·   323 resolved · 110 amb(decl) · 54 amb(kind) ·   875 unresolved
imports        216 edges ·    39 resolved · 30 unres · 147 extOK
```

## The tooling gaps that change how each lane must work

1. **`solidity` and `julia` have ZERO mutants.** `mutate-analyzer.ts` has 58 for vue, 41 for svelte, and
   **none for either of the other two** — so on those two lanes a fixture suite that passes proves *nothing
   about whether the gate can fail*. **Building mutants is not optional work in those lanes; it is the
   precondition for every claim they will make.**
2. **`verify-final-round-signoff.ts` does not know these four lanes** — `LANES = ["scala","kotlin","swift",
   "groovy"]`. The arbiter must be extended before any BOOM can be verified.
3. **No review page exists for any of the four** under `validation/m14/verification/`. This wave writes them.
4. **The grammar audit and the differential already cover all four** — `audit-analyzer-grammar.ts` and
   `differential.ts` both name vue, svelte, solidity and julia. That is leverage the last wave did not have:
   correctness comparison is available from day one.

## What "last time" means for this wave

The owner's standing instruction carries over unchanged: **these are done once.** Every lane must finish its
whole analyzer — every symbol form, every one of the vocabulary values with a verdict, every residual class
named and counted, mutants proving the gates can fail, and docs matching a fresh run. A `0` is never a fact
until it is proven to be one of the three things it can be.

---

## CORRECTION (2026-12-02, found by the solidity lane, verified by the Lead) — the mutant counts were WRONG

My baseline table said **"solidity 0 mutants"** and **"julia 0 mutants"** with a ⚠. **That was false**, and the
query that produced it was the wrong query.

**What I ran:** `grep -cE 'id: "<lane>/' script/m14/mutate-analyzer.ts` — an **inline** mutant search.
**What the repo actually does:** seven lanes **spread their mutants in from `script/m60/`**:

```
script/m14/mutate-analyzer.ts:85   import { JULIA_MUTANTS }    from "../m60/julia-mutants"
script/m14/mutate-analyzer.ts:88   import { SOLIDITY_MUTANTS } from "../m60/solidity-mutants"
script/m14/mutate-analyzer.ts:2683 ...JULIA_MUTANTS,
script/m14/mutate-analyzer.ts:2686 ...SOLIDITY_MUTANTS,
```

**The real counts, and the Lead measured that they FIRE rather than just exist:**

| lane | mutants (declared) | **mutant run, from HEAD** |
| --- | --- | --- |
| **solidity** | **50** (`script/m60/solidity-mutants.ts`) | **all 50 caught, 0 survived** |
| **julia** | **32** (`script/m60/julia-mutants.ts`) | **all 32 caught, 0 survived** |

So the precondition I built the wave's sequencing on ("solidity and julia have no mutants, so build them
first") **was already satisfied**. The lanes should go straight to the analyzer review, not to a mutant
build — and the solidity lane was right to push back with the file and line numbers instead of accepting my
brief.

### What this changes, and what it does not

- **Unchanged:** the review contract, the three-way zero test, the claim bar, and the requirement that every
  *new* fix gets its own fixture + mutant. A suite that is all-green today still proves nothing about a
  behavior nobody pinned.
- **Changed:** sequencing. Mutant *maintenance* is now "prove the existing battery still covers the behavior
  you touch", not "build a battery".
- **A second, larger lesson:** **this is the third time in two waves that a count was wrong because the query
  was wrong, not because the fact was.** scala's `renders` (grepped the artifact name `scalajs-dom` instead
  of the package `scalajs.dom`), kotlin's `withRange 0.0%` (read `s.range` when the analyzer uses top-level
  `startLine`), and now this (grepped for inline ids when the table is composed from spread imports).
  **State the query beside the count, and prefer running the thing to searching for it** — `mutate-analyzer.ts
  --lang solidity` answers "do the mutants fire" in one command and cannot be fooled by how they are
  registered.

### The one thing my error did not excuse

The solidity doc's own claim — *"49 mutants, all caught"* — cited **a log that was never committed.** The
lane found that while checking my numbers and fixed it. **A claim whose evidence is missing is not made true
by being plausible**, and the delivered state is 50 mutants that fire, now measured.

---

## WAVE 4 — ALL FOUR LANES CLEAR THE ARBITER (2026-12-02, ~90 minutes in)

```
  lane     sections   dead cites  dup headings  digest
  vue      11/11      0           0             ok
  svelte   11/11      0           0             ok
  solidity 11/11      0           0             ok
  julia    11/11      0           0             ok
```
**From a starting state of 8/11 and 10/11 with twenty-four dead citations and four stale-or-absent digests
to four clean passes.** Four lanes, four artifacts, one wave — and the wave's four agent sessions died **six
times between them** while doing it, so this is a measure of what survived, not of what was attempted.

### What each lane actually did to get here

- **solidity** (`4d7fb3ceb`) — 8/11 → 11/11, 6 dead cites → 0. Verified every dead path absent **repo-wide
  with `find`, not by assertion**, then **superseded rather than deleted**: two paths were never committed
  and were repointed at the real `script/m14/spec/solidity-spec-table.json`; two gate JSONs kept their
  figures with the missing source disclaimed and re-derivable; `src/parser.c` reworded as historical
  (a gitignored regenerated file, not a deliverable). Supplied the 3 missing sections **from measurement** —
  a 124-type unsupported census reduced to 102 handled with 17 `internal_silent` individually named.
- **svelte** (`5e52516de`) — the hardest artifact defect of the wave: the instrument had **no `edges` key at
  all**, so every total was `None`. Restored the column for **14/14 rows by derivation with a closure proof**
  rather than by inventing a number. Also 4 dead cites → 0 and a stale digest → ok.
- **julia** (`4cff33bc1`) — 8/11 → 11/11, 0 dead cites, and it **corrected a differential figure it had
  fabricated itself** rather than keep a plausible number.
- **vue** (`64be44f9a`) — 4 dead cites → 0, and it closed them **by making the artifacts REAL, not by
  striking them**: one "path" was never a path (it is the construct-census key `script:class-with-implements`,
  spelled like a filename); one corpus sample was **regenerated from its own stated selection rule**
  (164 + 62 + first-174 = 400, verifying the arithmetic); and the two dated measurement files were
  **re-measured at the current digest and committed under the dates they were actually run** — it explicitly
  refused to write a Dec-2 run into an Oct-25 filename. **That refusal is the single best decision any lane
  made today.**

### The lead's own errors, logged so the record is usable

Three wrong-query errors in two waves, all mine:
1. **scala `renders`** — grepped the artifact name `scalajs-dom`, not the package `scalajs.dom`.
2. **kotlin `withRange 0.0%`** — read `s.range` when the analyzer uses top-level `startLine`.
3. **this wave's "zero mutants"** — grepped `id: "<lane>/` inline when **seven lanes spread their tables in
   from `script/m60/`**. Corrected by *running* it: **solidity 50/50 caught, julia 32/32 caught.**

**The rule: prefer RUNNING the thing to SEARCHING for it, and always state the query beside the count.**

### Vue's re-verified whole-population baseline (the wave's first full arm)

1,155 `.vue` files, 6 repos, one process, `index=no`:
```
calls        7,956 edges · 1,364 resolved · 303 amb(decl) · 154 amb(kind) · 2,244 unresolved · 427 extOK
uses         5,601 edges · 4,123 resolved
contains     1,469 edges · 1,469 resolved
imports      3,898 edges ·     0 resolved · 1,086 unres · 1,205 extOK · **1,605 ext?**  ← unverifiable claims
references   3,569 edges · 2,070 resolved
exports        146 edges ·     2 resolved
renders      2,261 edges · 1,501 resolved · 709 unresolved
TOTAL       24,926 edges · 10,536 resolved · 394 amb(decl) · 175 amb(kind) · 5,176 unresolved
```
`extFAIL 0 · bindFAIL 0 · causeFAIL 0`, closure EXACT. **Delta from the committed record: +17 rows, all in
`uses`** — every other type byte-identical, so it is one emitter's rows rather than a structural change, and
the lane wrote the delta into the page instead of silently restating the old total.

**★ `imports` carries 1,605 `ext?` — external claims no gate can reach.** That is the same defect svelte
found (23 of them) and it is now the wave's shared open question: **a claim that cannot be verified is worse
than no claim.** Every lane must either make them verifiable (`extFAIL 0`) or withdraw them, and say which.
