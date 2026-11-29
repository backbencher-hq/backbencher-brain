# FSHARP — FINAL ROUND (2026-11-29). The working list, and the state it was written from.

Lane: `fsharp` · branch `analyzer/FSHARP-final` · worktree `.agents/worktrees/fsharp` ·
corpus root `/home/ishaq2321/bb_tests/repositories` (26 repositories carry F#; the gate's own
header prints the admitted file count, and every number below names it).

**This round is the last one on this language.** The done condition is at the bottom of this file.
Every item says WHY it exists and WHICH instrument proves it fixed. Anything declined gets a
number beside it; a declined item without a measurement is a dropped item.

---

## 0. THE STATE THE REVIEW FOUND, with the command beside every number

All measured at `HEAD = e81e7f307` in this worktree, 2026-11-29, on a machine under a load average
of ~36 (other lanes are running; the wall-clock figures below are not perf claims).

| instrument | command | result |
|---|---|---|
| F3 fixtures | `npx tsx script/m14/run-fixtures.ts --lang fsharp` | **14 pass / 2 FAIL** (`fsharp/import-and-use`, `fsharp/part-of-load/host`); `FIXTURE REGRESSION fsharp: 0 -> 2` |
| F4 mutants | `BB_MUTANT_ONLY="fsharp/" npx tsx script/m14/mutate-analyzer.ts` | **30 CAUGHT / 2 SURVIVED** → **exit 1** |
| analyzer docs gate | `npx tsx script/m14/verify-analyzer-docs.ts --lang fsharp` | **PASS**: 8/8 sections, 0 unexplained cells |
| completeness inventory | `npx tsx script/m14/completeness-inventory.ts --lang fsharp` | **lane-pass 8/8** (A–H), 198 node types classified |
| grammar audit register | `validation/m14/grammar-audit-baseline.json` | fsharp **0** dead literals registered (nothing owed) |
| F5 differential (scoped) | `npx tsx script/m14/differential.ts --lang fsharp` | 2 lanes measured: `fsharp` files=60 MISSING **53** unexplained **69**; `FSharp.Data` files=60 MISSING **2** unexplained **98**. **A DIFFERENT `unexplained` number** than `fsharp.md`'s recorded 68–70 — see item C2. |
| incoming gate | `npx tsx script/m14/incoming-gate.ts fsharp fs,fsi,fsx 0` | **running** (11,807 files, ~100 min on this box). Table recorded in §C1 when it lands. |

### The two things that make the lane RED, and they are ONE cause plus one consequence

1. **`fsharp/part-of-load/host` and `fsharp/import-and-use` fail on their `part_of` row — and the
   rows DO NOT EXIST in the analyzer's output at all.** Measured directly (`.tmp-probe/final/probe-part.mts`),
   `analyze()` on the same bytes with no context publishes `part_of Host -> validation/m14/fixtures/fsharp/part-of-load/Other.fs`.
   So the fixture is not seeing a wrong spelling; it is seeing nothing.
2. **The frozen-configuration tool proves the mechanism**: `fsharp/project-index-refinement-ignored`
   reports `(2 -> 3 failures; new failures: fsharp/fs-p10-project/fs-p10-client)` — **2 failures in
   the baseline arm**, i.e. whenever `#load` is `#r`-like, the fixture fails. The two `load-directive-*`
   mutants **SURVIVE** for the same reason: they match `type === "part_of"` and there is none to touch.
   ⇒ **the two surviving mutants are not a mutant-quality defect, they are the same red gate.**

3. **THE CAUSE, measured, not inferred.** `script/m14/run-fixtures.ts:1036-1045` resolves
   `"projectRoot": true` from the expectation, and the runner hands the analyzer an ABSOLUTE real path
   (`path.join(dir, src)`). Both were measured by A/B over four fixtures
   (`.tmp-probe/final/ab-projectroot.mts`): `projectRoot` changes **only** the two path spellings
   (`part_of` target and the file-scoped module symbol's qualifiedName) and NOTHING else — every
   other relationship row and symbol is byte-identical. So a fixture CAN pin a project-relative path;
   it just cannot pin the harness's `fixtures/...` pseudo-path, which no real `analyze()` call produces.
   **VERDICT: the fixture is wrong, not the analyzer's root discovery.** The analyzer is right to
   refuse a `part_of` row when it cannot place the file; the corpus arm is unaffected.

---

## A. RED GATES FIRST (nothing counts until green)

- [ ] **A1. Fix the `part_of` target spelling the two fixtures pin.** WHY: they are the lane's only
      red gate and they are red on a row the analyzer never emits. The contract becomes
      "project-relative to the fixture's project root, which the harness's real absolute path makes
      REACHABLE (it resolves, it does not dangle)". PROVED BY: `run-fixtures.ts --lang fsharp` 16/16.
      DECIDED-BY: the A/B above; the alternative (pseudo-path) is not producible by any real call.
- [ ] **A2. Give `part-of-load` a real `Other.fs`.** WHY: the directive names a file; a fixture whose
      named file does not exist cannot distinguish "resolved to a project file" from "a path string".
      PROVED BY: the same fixture run, plus the file appearing in the fixture directory listing.
- [ ] **A3. Re-run the mutation suite and require 32/32.** WHY: the two survivors are the red gate's
      shadow (§0.2). PROVED BY: `BB_MUTANT_ONLY="fsharp/"` exit 0, `fsharp/load-directive-published-as-an-import`
      and `fsharp/load-directive-direction-reversed` both CAUGHT.
- [ ] **A4. Check the forbid rows actually forbid.** WHY: a relabel that ADDS `part_of` and KEEPS
      `imports` must fail; an expect-only fixture would pass it. PROVED BY: mutant A3 (it injects
      exactly that) + the fixture's own forbid rows.
- [ ] **A5. Re-read all 16 expectation files for "pins today's behaviour" vs "pins a contract".** WHY:
      a fixture that was re-authored to match output pins nothing. PROVED BY: each fixture's
      `authoredBeforeAnalyzerRun` claim checked against its rationale, and the bail/forbid rows
      demonstrated to fire (mutant evidence).

## B. RESOLUTION — the three structural zeros

- [ ] **B1. Classify the whole-population unresolved set by CAUSE, from the gate's own dump.**
      WHY: 42,116 edges / 28,862 unresolved / **0 marked, 0 extOK, 0 extFAIL** means a genuinely
      external target (FSharp.Core, `System.*`) and a broken edge are INDISTINGUISHABLE — the one
      thing this workstream forbids. PROVED BY: `incoming-gate.ts --dump` with `BB_DUMP_LIMIT=400000`
      + a committed splitter under `validation/m14/fixtures/fsharp/`, printing counts per cause and
      per label, summed back to the gate's own unresolved total.
- [ ] **B2. Price every claim kind the shared rule can VERIFY, and ship the ones that clear the bar.**
      WHY: `incoming-rule.ts` already implements `owner` (needs a dotted owner, §pass-13 measured
      28.0% for F#), `importPath` (capitalised leaf), `namespace` (`languageNamespace` — refutable
      against the analyzer's OWN root list, which is exactly the "not a declaration" shape F# has),
      `binding` (already shipped: `localBinding`), `projectFacts` (`.fsproj` `PackageReference` and
      `paket.dependencies` are BOTH read by `manifest-reader.ts`; all 26 corpus repos carry one).
      PROVED BY: a priced table (population → verified → refuted per class) committed under
      `validation/m14/measurements/`, and `extFAIL 0` in the gate after the change.
      **The pre-registered falsifier: any `extFAIL` produced REFUTES the emission rule and it is
      removed, not tuned.**
- [ ] **B3. Every remaining non-resolution becomes a NAMED cause with a measured count** in
      `script/m14/spec/fsharp-completeness.json`, each with a run falsifier. WHY: "unresolved" as a
      single number is the finding this round exists to eliminate. PROVED BY: the spec table
      reproducing the gate's total exactly.
- [ ] **B4. Re-derive the canonical draw table at HEAD.** WHY: `fsharp.md` says its tables are
      "the pass-6/7 HEAD's numbers" (357,591) while the mutual-type-group fix moved the shipped arm
      to 357,242 (a 351-edge delta) — a doc claiming numbers from an arm it does not ship.
      PROVED BY: one fresh instrumented run at HEAD, both arms on the same model, the old table
      SUPERSEDED in place (never edited).

## C. CONTRACT AND DOCS

- [ ] **C1. Regenerate the numbers the gates print** and put them in `fsharp.md` with the command
      beside each, superseding the pass-19/20 tables where they differ. WHY: docs are claims, gates
      are truth. PROVED BY: every fresh figure traceable to a command in this round.
- [ ] **C2. Fix the differential record.** `fsharp.md` records `MISSING 10, unexplained 68–70`; a
      fresh scoped run at HEAD reads `MISSING 53, unexplained 69` for the `fsharp` repo and `2 / 98`
      for `FSharp.Data`. The cold-pool rotation moved the sample (`--lang fsharp` now measures TWO
      lanes and a different 60-file draw), so the two are NOT comparable. WHY: a stale number read as
      a current one is the same defect as the "0 regexes" claim in §Regex inventory.
      PROVED BY: the fresh run's log committed as the measurement, and the old row labelled with its
      population and superseded.
- [ ] **C3. The 12 measurement artifacts `docs/analyzers/history/fsharp-lane-notes.md` cites DO NOT
      EXIST.** `measurements/residual-gate-fsharp.txt`, `fs-unresolved-split-full.log`,
      `fs-unresolved-same-project-split.txt`, `dangling-contains-targets.txt`,
      `local-binding-size.txt`, `differential-before.txt`, `binding-respell-matching.txt`,
      `differential-step1.txt`, `differential-step2.txt`, `local-binding-set-diff.txt`,
      `pipeline-callee-size.txt`, `pipeline-callee-after.txt` — all `find`-ed for, none present.
      WHY: every number in that page rests on one of them, so a fresh reader cannot re-derive the
      lane. PROVED BY: re-run what is re-runnable and write the artifact; for what is not, replace
      the citation with this round's measurement and say the population changed.
- [ ] **C4. Every citation in `fsharp.md` must resolve to a file that exists** (line numbers too):
      `real-fsharp-analyzer.ts:1962`, `:1147`, `:383`, `types.ts:170-183`, `pool-worker.ts:2041`,
      `run-fixtures.ts:1471`, `differential.ts:23153`, `fsharp-truth-oracle.ts:589-593`.
      PROVED BY: a citation checker over the page (`script/m14/citations.ts` if it takes a page).
- [ ] **C5. `base.X` re-measured at the current population.** WHY: the 0 is LOAD-BEARING (the `uses`
      row and the unsupported table both rest on it) and it was measured on 6,619 files of a corpus
      that has since grown to 11,807 admitted. PROVED BY: a whole-population walk counting `base.`
      member-access nodes, committed as a measurement.
- [ ] **C6. `member _ : IFoo with …` settled with a fixture or ruled with a number.** WHY: the doc
      says the question was settled as a GRAMMAR gap (32 declarations / 24 files), but a reader
      cannot re-run it and the instrument is not committed. PROVED BY: a fixture that pins what the
      analyzer DOES emit for the shape (Enum + EnumMember, no `implements`), so the gap is a pinned
      fact rather than prose — or a re-measured count if the grammar moved.
- [ ] **C7. Both grammar patches still load-bearing at HEAD.** WHY: `fsharp.md` §Grammar claims two
      patches over upstream and gives parse-health numbers measured on an older build.
      PROVED BY: a committed probe that parses the discriminating construct with and without the
      patch behaviour the analyzer depends on, plus the current parse-health count at the admitted
      population.

## D. EVIDENCE RE-PIN

- [ ] **D1. Every number this round claims gets an artifact** under
      `validation/m14/measurements/` or `validation/m14/fixtures/fsharp/measurements/`, with the
      command in the file header and the population on the first line.
- [ ] **D2. Re-pin the instruments** the lane's evidence pointers name, and mark any that cannot be
      re-run as SUPERSEDED with the reason.

## E. HYGIENE

- [ ] **E1. Spec bucket truthfulness** — the 5 gaps (`FS-A1`…`FS-A5`) each checked against HEAD: is
      the gap still OPEN, did it move, or is it a stale worklist item? WHY: "every gap entry names a
      real worklist" is the spec's own contract. PROVED BY: the completeness gate plus a per-gap
      re-measure.
- [ ] **E2. The `_reclassified` claim** (2026-10-17, three corrections) verified against the current
      bucket split: 198 named types + ERROR/MISSING in exactly one bucket, no stale row.
      PROVED BY: `completeness-inventory.ts --lang fsharp --list`.
- [ ] **E3. The coverage block's 11-type denominator** (`implemented 11 / excluded 3 / n=11`)
      recomputed by the gate and reproduced in the doc.
- [ ] **E4. Analyzer header + co-edit lists** current: the header's contract statements match what
      the code does this round (especially anything B2 changes).

---

## DONE CONDITION (the definition, not a vibe)

1. Every fixture and every mutant green at HEAD, with the command printed.
2. `incoming-gate.ts` clause-1 residual: every edge resolved or carrying a claim the project
   VERIFIES; refuted claims zero.
3. Every remaining non-resolution is a named, priced cause in `script/m14/spec/fsharp-completeness.json`
   with a run falsifier.
4. The doc's numbers match a fresh run at HEAD and every citation resolves to a file that exists.
5. A fresh reader re-derives this state from tracked files alone — this file plus the doc plus the
   measurements, no transcript.
