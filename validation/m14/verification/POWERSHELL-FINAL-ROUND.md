# POWERSHELL LANE — FINAL ROUND (2026-11-29)

This file is the running worklist for the final round on the powershell analyzer lane. It is
written BEFORE any source fix, per the round's phase 1, and it is updated as each item closes.
A line that says DONE carries the command that proves it; a line that says DECLINED carries the
number that decided it.

Branch: `analyzer/POWERSHELL-final` · worktree `.agents/worktrees/powershell` ·
corpus root `/home/ishaq2321/bb_tests/repositories` · population **1,181 `.ps1`/`.psm1`/`.psd1`
files over 30 repositories** (CONFIRMED at HEAD, see item 1.1).

---

## 0. HEAD state measured before any change (the baseline this list is written against)

Every number below was produced on this worktree at commit `e81e7f307` with no edits.

| # | Instrument | Command | Result at HEAD |
| --- | --- | --- | --- |
| 0.1 | Fixtures | `npx tsx script/m14/run-fixtures.ts --lang powershell` | **30 pass / 0 fail**, exit 0 |
| 0.2 | Mutants | `BB_MUTANT_ONLY="powershell/" npx tsx script/m14/mutate-analyzer.ts` | **90 of 90 caught, 0 survivors**, pool 2,210, exit 0 |
| 0.3 | Incoming gate (whole population) | `npx tsx script/m14/incoming-gate.ts powershell ps1,psm1,psd1 0 --dump` | **FAIL**: 15,672 ambiguous + 16,322 unresolved of **193,820** edges; resolved 104,604; collRes 16,958; extOK 57,062; **ext? 160**; **extFAIL 0**; bind/cause all 0; instrument self-test PASS |
| 0.4 | Completeness inventory | `npx tsx script/m14/completeness-inventory.ts --lang powershell` | 7 of 8 pass; **section E FAIL** (`missing=130, unexplained=45` vs floor row present); section F **PASS at 13.6 ms/file**; A = 154 types / 50 handled / 86 silent / 8 gaps / 13 decisions |
| 0.5 | Analyzer-docs gate | `npx tsx script/m14/verify-analyzer-docs.ts --lang powershell` | **8/8 sections, no unexplained cells, FULLY complete** |
| 0.6 | Grammar pin | `sha256sum wasm/tree-sitter-powershell.wasm` | `df867849137e4e87d326a52dc88d502d366efddd19fff4dce6c83522eccbdfc6`, 1,168,838 B — **matches** `validation/m14/grammar-pins.json` |
| 0.7 | Block-name inventory | `grep -n block_name -A6 grammars/tree-sitter-powershell/grammar.js` | grammar.js:489–495 = `dynamicparam`/`begin`/`process`/`end`. **No `clean`.** PS33 still real at HEAD |
| 0.8 | Vendored-source presence | `ls grammars/tree-sitter-powershell/src/` | **only `scanner.c`** — `parser.c` and `node-types.json` that `grammar-pins.json` records are ABSENT from the worktree |

### What that measurement already contradicts in the tracked documents

These are findings, not yet fixes — they become items 3.x.

- **F1.** `docs/analyzers/powershell.md` "Evidence → Analyzer correctness" reads **23 pass / 0
  fail**; HEAD reads **30**. The same row's neighbours read 65/65, 88/88, 89/89, 90/90 mutants;
  HEAD reads **90**. Three different numbers for the same gate in one document.
- **F2.** The doc's Section-E paragraph says there is **no baseline floor row** for
  `powershell:powershell`; `validation/m14/differential-baseline.json:1694` **has** one
  (`missing 130, unexplained 45, heuristic 6, avgMsPerFile 13.6`). Section E's failure at HEAD is
  therefore a *documented-residual-floor mismatch* without a `floorResidual` ruling, not an absence.
- **F3.** The doc's Section-F paragraph says there is **no `avgMsPerFile`**; the baseline carries
  **13.6 ms/file** and section F **passes**. The doc's only perf figure is 50.7 ms/file measured at
  load 39.42, which is a different instrument on a different day.
- **F4.** The doc's Provenance section contradicts itself and the artifact: the first paragraph says
  the wasm is "**byte-for-byte** the … `tree-sitter-powershell@0.25.10` npm tarball", and the
  "Language" bullet repeats "the shipped artifact is byte-identical to upstream
  `tree-sitter-powershell@0.25.10`'s prebuilt wasm". The pin is a **local rebuild of 0.26.4 with 8
  patches** — a fact the same document states 20 lines later. One of the two is false.
- **F5.** **Seven citations do not resolve to a tracked file at HEAD** (verified with
  `[ -e ]` over every path the doc names): `validation/m14/verification/POWERSHELL-STATE.md`,
  `…/POWERSHELL-VERDICT-2026-10-20.md`, `…/POWERSHELL-DEPTH-PASS-2026-10-28.md`,
  `reviews/powershell/grammar-worklist.md`, `reviews/m60-powershell-grammar-0264-refused.md`,
  `validation/m14/fixtures/powershell/measurements/` (whole directory),
  `validation/m14/measurements/powershell-dot-source-census-{before,after}.json`. None of them was
  ever committed (`git log -- <path>` = 0 commits for each).
- **F6.** **PSD10 SHIPPED.** The lead's brief lists the externality widening as declined. It is not:
  `src/ast/real-powershell-analyzer.ts:1387` defines `commandReadingOf`, and the doc's own append-only
  PSD10 record (2026-10-28) carries the A/B — `unresolved 48,585 → 19,988`, `markedExternal
  28,707 → 57,304`, `extOK 25,285 → 53,882`, **0 refuted**. The unresolved column fell again after
  that (PSD11–PSD21) to **16,322** at HEAD. The brief's 2,104-edge figure is the *pre-ship* estimate
  at the 60-file sample; the shipped arm is 28,597 rows at the whole population.
- **F7.** The per-type census table (edges/files/corpusBoth/intraBoth/conf<0.7) was built on
  **1,108 files**. The admitted population is **1,181** (item 0.3, and the spec's own
  `coverage._implemented_measured._unit` says so). The table has not been re-derived.
- **F8.** The doc's `PSD8`/`PS-B20` "23 pass" and "17/17 ledger" rows are internally inconsistent
  with the 30 fixtures a reader can count on disk.

---

## 1. GATES — red first (nothing else counts until these are green)

**1.1 — CONFIRM the admitted population.**
WHY: the spec, the doc and the brief all quote a population; a number with no instrument is not a
number, and three tracked files quote three different sizes (1,108 / 1,181 / "1,183").
INSTRUMENT: the incoming gate prints `population: 1181 parsed of 1181 sampled (corpus has 1181 …
across 30 repos)`, plus its own per-repo walk. Cross-check with `git ls-files` + the router.
DONE WHEN: one number in the tracked files, printed by a named command. **DONE — 1,181 / 30.**

**1.2 — Fixtures green and the count in the doc matches the runner.**
WHY: F1. A doc row that reads 23 while the runner prints 30 means nobody re-ran the gate the row cites.
INSTRUMENT: `npx tsx script/m14/run-fixtures.ts --lang powershell`. **DONE — 30/30.**

**1.3 — Mutants green and the count in the doc matches the runner.**
WHY: F1. Four different battery sizes are printed in the same page (65/88/89/90).
INSTRUMENT: `BB_MUTANT_ONLY="powershell/" npx tsx script/m14/mutate-analyzer.ts`. **DONE — 90/90.**

**1.4 — Incoming gate: every clause, with the verdict recorded as it stands.**
WHY: this is the lane's arbitration. It reads FAIL at HEAD and the doc's last recorded arm
(`unresolved 16,221`, wall 31,946) is **stale by 101 rows** against HEAD's 16,322 / 31,994.
INSTRUMENT: the full-population gate + `--dump`. DONE WHEN: the doc carries HEAD's table, and every
clause is either ok or a named cause (items 2.x).

**1.5 — Re-verify each of the 8 closed defects' pins still fail when reverted.**
WHY: the spec's `gap.gaps` are closed defects "recorded with their fix and their pin rather than
deleted". A pin that cannot fail is decoration. The lane already has two proof scripts
(`mutant-proof.sh`, `mutant-proof-psb12/14.sh`) and 90 mutants; this item asks whether **each of
PS-G1…PS-G8** is still pinned, by id.
INSTRUMENT: map each gap record to a mutant id and a fixture forbid/expect row; run both.
DONE WHEN: 8/8 have (fixture row + mutant) and the mapping is written in the spec.

**1.6 — Audit the 30 expectation files: contract or today's behaviour?**
WHY: a fixture that would pass on a wrong analyzer is a hole. The brief asks this explicitly, and
the lane has already caught itself twice on vacuous fixtures (PS-B14's revert proof).
INSTRUMENT: read all 30; for each `expect*` row ask "what wrong analyzer does this catch", and for
each `forbid*` row confirm it has a positive twin (a forbid whose shape can never occur is dead).
DONE WHEN: each file carries a one-line verdict in the lane notes, and any dead forbid row is
either given a twin or removed with the reason.

**1.7 — Build the PS34 fixture: `overrides` AT DEPTH.**
WHY: PS34 records the hop-2+ chain branch as **UNTESTED AT DEPTH** — an admitted hole, not a
limitation. The corpus has 0 classes at depth ≥3. A href the brief calls it out by name.
INSTRUMENT: a new fixture `<name>-psbNN.ps1` with `D : C : B : A` where the matching member is two
or three hops up, plus a twin where the nearest hop wins (the `break`), plus a `forbid` row for the
transitive edge the probe once reported as a false positive. A mutant that walks the whole chain and
publishes at every hop must be CAUGHT.
DONE WHEN: fixture green, its mutant red, and PS34's "UNTESTED AT DEPTH" sentence replaced by the
count of sites the fixture exercises.

**1.8 — Decide the interface-with-no-members gap.**
WHY: the analyzer declares an `interface` symbol with no members because bodiless signatures are not
`class_method_definition` nodes. That is either a publishable gap (members are a real fact the file
states) or a ruled limitation. It cannot stay undeclared.
INSTRUMENT: a probe over the population: how many `interface` symbols exist, and how many signatures
the tree holds inside them. If both are non-zero the members are derivable.
DONE WHEN: either a fixture + mutant ship them, or the spec carries a PSD record with the measured
count and the reason the tree cannot supply the members.

## 2. RESOLUTION — the incoming/outgoing side, by DECLARATION

**2.1 — Split the 15,672 ambiguous by DECLARATION and re-verify PSD9's "irreducible" ruling.**
WHY: the brief asks whether PS38's/PSD9's ruling is stale. HEAD's ambiguous is 15,672 (was 1,192 at
the 60-file sample, 17,030 after PSD14, 15,565 after PSD20). The bucket split has not been re-run
since.
INSTRUMENT: `validation/m14/fixtures/powershell/incoming-split.mts --all` against HEAD's analyzer,
same rule as the gate.
DONE WHEN: the four buckets carry HEAD counts and the ruling either stands or moves.

**2.2 — Name every remaining non-resolution with a measured count and a run falsifier.**
WHY: the gate's clause 2 reads ok, but the doc's PSD17 wall table (12,614 bare `uses`, 749
scope-qualified, 73 quoted keys, 2,646 dotted, 6,055 `calls`) is a 2026-10-28 snapshot. HEAD's
unresolved is 16,322 across labels; PSD19-PSD21 moved three of those classes.
INSTRUMENT: the gate's `--dump` per label at full population, counted.
DONE WHEN: a per-class table in the spec, each row carrying count + why + falsifier.

**2.3 — Re-measure the externality claim columns at HEAD and withdraw or re-claim the 160 `ext?`.**
WHY: `ext?` is "a claim no check can reach" — 160 rows. PSD13/PSD14 already named them
(83 `ownerMemberAbsent` + 54 `owner` + 13 `moduleNamespace`), but HEAD's dump is the only thing that
says whether that breakdown still holds.
INSTRUMENT: the gate's claim-carrying section + a per-row dump of `ext?`.
DONE WHEN: 160 is decomposed into named shapes at HEAD, and each shape is either re-claimed
checkably or declared with a falsifier.

**2.4 — Decide whether ANY of the remaining `ext?` can become verified.**
WHY: the brief's headline lever was externality widening; it shipped (F6). What is left is 160 rows
of unverifiable claim, which is a different (smaller) lever. This item is the measured answer to
"is there anything else".
INSTRUMENT: the same dump; each candidate class tested against `verifyExternalClaim` before shipping.
DONE WHEN: either +N verified with 0 refuted (and pinned), or a per-class refusal with its price.

**2.5 — `contains`: re-decide PS31's 950/35,474 semantic half at HEAD.**
WHY: PS31 declined a scope model for `contains` on design grounds (no synthetic scope symbol) and
measured 950 of 35,474 declaration sites. HEAD's `contains` is 28,493 edges, and the population grew
from 1,108 to 1,181 files, so the 950 has to be re-derived or explicitly superseded.
INSTRUMENT: `validation/m14/fixtures/powershell/pass3-probes.ts --only P12`, whole population.
DONE WHEN: HEAD count, and PS31's ruling either restated on it or the number superseded visibly.

## 3. CONTRACT AND DOCS — every number from a gate at HEAD

**3.1 — Regenerate the per-type census table on the 1,181-file population.**
WHY: F7. The table is the document's centrepiece and it describes a population that no longer exists.
INSTRUMENT: `validation/m14/fixtures/powershell/census.ts` (production `parseFile`, sharded, whole
admitted set), writing a NEW artifact under `validation/m14/measurements/`.
DONE WHEN: the table carries HEAD edges/files/resolution columns, and its population line says
1,181. The old table is superseded in place with a visible note, never silently overwritten.

**3.2 — Fix the Provenance contradiction (F4) and make it true at HEAD.**
WHY: the same document says the artifact is byte-identical to upstream 0.25.10 and that it is a
local rebuild of 0.26.4 with 8 patches. Only one can be true; the pin file says the second.
INSTRUMENT: `sha256sum` + `validation/m14/grammar-pins.json` + the vendored `grammar.js` patch
markers.
DONE WHEN: one provenance statement, with the hash, the size, the base version, the patch list and
the command that prints it.

**3.3 — Resolve all seven dangling citations (F5).**
WHY: a citation that resolves to nothing is worse than no citation — it reads as evidence.
INSTRUMENT: an `[ -e ]` sweep over every `validation/…`, `script/…`, `reviews/…` path in the doc.
DONE WHEN: zero missing, or the ones that stay missing are marked "not committed — measurement
recorded here" in place, with their numbers inlined.

**3.4 — Correct the Evidence table's stale gate counts (F1) and every other stale figure.**
WHY: the doc's own rule is "never edit a superseded measurement in place — supersede it".
INSTRUMENT: a per-claim diff of doc vs HEAD (fixtures, mutants, gates 0.1–0.4, census, zero-regex,
surface measure).
DONE WHEN: every quoted count is either HEAD or marked superseded with its date and reason.

**3.5 — Re-describe the grammar battery's broken cases at HEAD (the "5 of 34 + 2").**
WHY: the brief asks whether the seven descriptions are still accurate; two of them (PS27's name
split, PS33's `clean`) were never IN the battery, and limit 2 claims the wired wasm predates G10.
With the wasm pinned at a 0.26.4+8-patch rebuild, that claim needs re-testing rather than restating.
INSTRUMENT: `script/m60/powershell-0264-repro-battery.ts` + `powershell-patch-liveness.ts`.
DONE WHEN: the table's "Errors" and "Cause" columns are HEAD-truth and G10's liveness is stated
with its probe output.

**3.6 — Section E and F: record them as they read at HEAD (F2/F3).**
WHY: the doc says both sections are red for stated reasons; the gate says E fails on a floor-row
mismatch and F passes. A reader who trusts the doc is misled in two directions at once.
INSTRUMENT: `npx tsx script/m14/completeness-inventory.ts --lang powershell`.
DONE WHEN: the doc's E/F paragraphs match the gate's detail lines, and any "cannot be pinned"
claim is replaced by what the instrument actually reports.

**3.7 — State the population change inside the census table itself.**
WHY: the brief's explicit instruction — the table was built on 1,108, and the population moved.
DONE WHEN: the table's caption names both populations and the direction.

## 4. VALIDATION EVIDENCE — re-pinned under `validation/m14/`

**4.1 — Re-run and commit the measurement artifacts the doc cites.**
WHY: three of the cited measurement files were never committed (F5) and two more (`dot-source-census`)
live only in prose. A claim whose artifact is absent is a claim with no instrument.
INSTRUMENT: the owning scripts; artifacts written to `validation/m14/measurements/`.
DONE WHEN: every `validation/m14/measurements/powershell-*` path the doc names exists and carries a
population + a control line.

**4.2 — Re-pin the ADMITTED-population facts the spec's `coverage` block asserts.**
WHY: `coverage.excluded[].population` says `parsed=1181/1181`; that is consistent with HEAD. What is
NOT re-measured is the `count` half of `renders`/`mixes_in`/`decorates` after three more passes.
INSTRUMENT: `script/m14/powershell-extended-census.ts` + `decorates-census.mts`.
DONE WHEN: the three exclusion counts are HEAD numbers or explicitly dated to the population they
were measured on.

**4.3 — Write the missing lane-notes page.**
WHY: every other mature lane has `docs/analyzers/history/<lang>-lane-notes.md`; this lane has none,
and the brief names it as the only home for accumulated knowledge.
INSTRUMENT: none — it is a document, and it must cite the gates for every number in it.
DONE WHEN: `docs/analyzers/history/powershell-lane-notes.md` exists, is indexed the way its
siblings are, and lets a fresh reader re-derive the lane's state without this chat.

## 5. HYGIENE

**5.1 — Re-check the spec's node-type buckets against the live 154.**
WHY: PS-B27's own last line says "spec-shape audit PASS (152 named types)" while the registry reads
154 — a stale denominator inside a PASS sentence.
INSTRUMENT: the inventory's section A, plus `validation/m14/measurements/powershell-grammar-nodes.json`.
DONE WHEN: every count in the spec and doc reads 154 and the arithmetic 50+86+18 closes.

**5.2 — Analyzer header / co-edit list.**
WHY: `completeness-inventory.ts` section G checks the head comment for author, docs/spec pointer,
relationship kinds and the co-edit list. It passes today; this item is to confirm the co-edit list is
TRUE — it is what a future contributor follows.
INSTRUMENT: section G + reading the list against the files it names.

**5.3 — `PSD11` id collision check.**
WHY: the spec has two things called PSD11 — a `design_decision` record (the relative-path rule) and an
append-only doc record (`$env:NAME`). The doc's records are numbered PSD10…PSD21 in a sequence that
does not line up with the spec's PSD1…PSD13. A reader reconciling the two will mis-cite.
INSTRUMENT: a listing of both id spaces.
DONE WHEN: a naming note in the doc (and the lane notes) says which space is which, or the ids are
reconciled.

---

## Progress log

- 0.1 fixtures 30/30 · 0.2 mutants 90/90 · 0.3 gate full population captured · 0.4 inventory E FAIL /
  F PASS · 0.5 docs 8/8 · 0.6 pin hash matches · 0.7 no `clean` in grammar · 0.8 vendored src/ has
  only scanner.c.
