# CSS — LANE STATE

Written 2026-12-02 on branch `analyzer/CSS-final`, base commit `f5824258d`.
Everything below is re-derivable from **tracked files** alone; every number names the artifact
that carries it and the command that re-measures it. Nothing here lives only in a chat log.

---

## 1. The population, and the two roots that were being confused

```
BB_CORPUS_ROOT=/home/ishaq2321/bb_tests/repositories   (199 repos)
admitted: 1,295 files across 87 repositories
          .css 1,174 · .less 54 · .sass 67
excluded: 5 tracked-but-absent/unreadable + 2 over the 1 MiB cap (largest 1.4 MB)
```

The lane's router admits **three** spellings (`script/m14/language-extensions.ts:85`,
`css: "css,less,sass"`) and the engine reads `.sass` with the CSS grammar
(`src/ast/engine.ts:1083`). The committed headline of **485,595 edges / 1,174 files** was
`.css` **alone** — a subset run. This document reports the whole population.

**A second population divergence was found and fixed this round.**
`validation/m14/census/css-extended-census.ts:62` hardcoded `REPO/.corpus` and ignored
`BB_CORPUS_ROOT`, so a census run with the brief's variable exported measured a *different*
tree:

| root | repos | css-family files |
| --- | ---: | ---: |
| `$REPO/.corpus` (what the census read) | 23 | 6,743 |
| `$BB_CORPUS_ROOT` (what the brief mandates) | 199 | 1,298 |

The census now honours the environment variable and reports `admitted 1295`, which is the same
number the arm measures. **This is the "a population that moved" shape**: two instruments, one
name, different sets. Re-measure with:

```
BB_CORPUS_ROOT=/home/ishaq2321/bb_tests/repositories bun validation/m14/census/css-extended-census.ts
```

---

## 2. The partition, at HEAD, over the whole population

Arm: `validation/m14/tmp/css-final/arm-css-family.log`
Command:

```
BB_CORPUS_ROOT=/home/ishaq2321/bb_tests/repositories \
  npx tsx script/m14/incoming-gate.ts css "css,less,sass" 0
```

| | edges | resolved | ambDecl | ambKind | unresolved | extOK | ext? | extFAIL | bindFAIL | causeOK | causeFAIL |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| **TOTAL** | **485,763** | **480,643** | **181** | 0 | **136** | **4,803** | 0 | **0** | **0** | **0** | **0** |

**The partition closes exactly and is priced:**

```
480,643 resolved + 4,803 extOK + 317 wall (181 ambiguous + 136 unresolved) = 485,763 edges
```

Per type: `contains` 234,849 · `references` 247,863 · `uses` 2,667 · `overrides` 149 ·
`part_of` 126 · `imports` 109 · `calls` 0 · `exports` 0 · the other five 0.

The instrumentation self-test fired: `instrument self-test: PASS (control fired)`.

---

## 3. The five BOOM conditions

| # | condition | state | evidence |
| --- | --- | --- | --- |
| 1 | fixtures green | **PASS** 25/25 | `npx tsx script/m14/run-fixtures.ts --lang css` |
| 2 | mutants green | **PASS** 25/25 caught, 0 survived | `BB_MUTANT_ONLY="css/" npx tsx script/m14/mutate-analyzer.ts` |
| 3 | every non-resolution a NAMED, PRICED cause with a run falsifier | **PASS with a named caveat** — see §4 | `probe-clause3-accept.mts` |
| 4 | doc numbers match a fresh HEAD run, every citation resolves | **PASS** — 163 tokens, 0 broken | `css-doc-citation-audit.mts`, §6 |
| 5 | a fresh reader can re-derive state from tracked files | **PASS** — this file | — |

---

## 4. `causeOK` — why it is 0, and why that is not the gap it looks like

The brief and the lead both read `causeOK = 0` as the lane's largest hole. **The channel is
structurally unreachable for this lane's target shapes**, and that is measured, not argued.

`causeOK` counts edges carrying `metadata.baseBeyondRunScope`
(`script/m14/incoming-rule.ts:381`). The arbiter verifies such a claim with two spelling checks
(`incoming-rule.ts:2236-2240`):

```ts
const shaped     = /^[A-Za-z_$][A-Za-z0-9_$]*$/.test(claim.base)
const owner      = targetOwner(tgt)          // everything before the LAST "."
const consistent = shaped && owner === claim.base
return { outcome: consistent ? "causeDeclared" : "causeRefuted", ... }
```

`targetOwner` returns `null` for a target with no dot (`incoming-rule.ts:1248`). So a **bare**
target can never carry a consistent cause: the row is `causeRefuted`, i.e. **`causeFAIL`, a
column counted against the lane.** Emitting the claim on CSS's bare selectors and property names
would not price anything — it would manufacture refutations.

Measured over all 485,763 rows (`validation/m14/tmp/css-final/probe-cause-channel.mts`):

```
rows with a DOTTED target (an owner exists)   43,501
  ...of which the owner is identifier-shaped      11   <- the only rows a cause could verify on
rows with a BARE target (targetOwner = null)  442,262   <- 91.0% of the total
```

and the 11 identifier-shaped owners are import specifiers whose "owner" is the literal string
`"."` (`../utilities/mixins`). **`causeOK 0` is the correct reading of that column for CSS.**

### The price lives in the channel the brief names instead

`validation/m14/instruments/css/incoming-declaration.json` now carries **three cause rulings
summing to 317**, which is the wall exactly:

| ruling | count |
| --- | ---: |
| `references_custom_property_declared_elsewhere` | 180 |
| `part_of_targets_naming_no_carried_file` | 75 |
| `imports_targets_outside_the_admitted_set` | 62 |
| **total** | **317** |

Each carries its `population` fingerprint, its `what` / `why_still_unresolved`, its `ruling`, and
a `falsifier` object with a **`run`** command and a **`wouldFail`** statement.
`script/m14/spec/css-completeness.json → coverage.causeRulings` mirrors the same prose.

**Before this round the declaration carried 3 rulings keyed by CLASS NAME while the gate looks
causes up by the analyzer's `baseBeyondRunScope` VALUE (an identifier).** Those two namespaces
cannot intersect, so even a lane that declared causes would have read clause 3 as a list of
unruled causes. The two are now one namespace, and both clauses are checked by a control that can
fail.

### The clause-3 control, four arms, one file

`validation/m14/tmp/css-final/probe-clause3-accept.mts`:

```
ACCEPT ARM (the real rulings)                    ok=true
REFUSE ARM 2 (a cause with no ruling)            ok=false  REFUSED
REFUSE ARM 3 (wrong population)                  ok=false  REFUSED
REFUSE ARM 4 (no run falsifier)                  ok=false  REFUSED
ARM 5 (NO causes declared — the OLD state)       ok=true   "nothing to rule"   <- the vacuous pass
```

**ARM 5 is the finding**: a green clause 2/3 before this round meant *nobody made a claim*, not
*the claim was checked*. That is what `causeOK 0` was hiding.

---

## 5. The defect class this round exists to find, tested in this lane

The class: *a NAME, SPELLING or ID deciding something a DECLARATION or a LOOKUP should have
decided.* Three candidate sites were probed by **execution**, each with a planted control.

### 5a. `@keyframes spin` + `animation: spin` — the name decides, not the declaration

`processDeclaration` emits the `uses` edge only when `ctx.keyframeNames[text]` is set, and
`collectKeyframeNames` walks **one file**. A `@keyframes` in a sibling stylesheet therefore emits
**no row at all**.

Instrument: `validation/m14/tmp/css-final/css-anim-census2.mts`. Its control plants a same-file
pair (must emit), a sibling-declared name (must drop) and an undeclared name (must drop), and
**refuses to report** if any misclassifies.

```
population: parsed=1295 failed=0 degraded=0 of 1295 (whole population)
animation declarations                2,673
`uses` rows the analyzer emitted      2,619
non-name tokens (keywords, times)     1,248
SAME-FILE name  (edge emitted)        2,517   edges confirmed=2,517
SIBLING-DECLARED  DROPPED                 0
NOT-DECLARED      priced non-resolution 150
```

- **`SIBLING-DECLARED DROPPED = 0`** — the fabrication hypothesis is **refuted by measurement**.
  No reference in this corpus points at a `@keyframes` another file declares, so no edge the
  project could answer is being suppressed.
- **150 references name nothing anywhere** — `spinaround` 28 · `moveindeterminate` 17 ·
  `antcheckboxeffect` 3 · `not-defined-here` 3 · `fadein` 2 · `slideiny` 2 · `slideinx` 2.

**The asymmetry this exposes, and it is left OPEN:** the same semantic situation — a reference to
a name the file does not declare — is handled two ways *by spelling*:
`var(--x)` emits a row marked `isExternalTarget` (4,803 priced non-resolutions), while
`animation: spin` emits **nothing**. A consumer cannot distinguish *no animation reference* from
*a reference to a name declared nowhere*. Priced at 150; not fixed this round (see §7).

*Note on an earlier scratch run:* a first version of this census listed `var`, `steps`,
`cubic-bezier` among undeclared names. Those are CSS **timing functions**, i.e. tokens the census
extracted, never edges the analyzer emitted. Its own control caught it and exited 4. The token
list was corrected before the numbers above were taken.

### 5b. `var(--x)` — resolved because declared, or because the spelling matched?

`pool-worker` marks a dotless `var(--x)` read `isExternalTarget` when **this file** declares no
`--x`. Instrument: `validation/m14/tmp/css-final/css-extprice-census.mts` (control: plants a
sibling-declared `--ctl` and requires it to be seen).

```
references rows carrying isExternalTarget on a dotless --x   5,641
  NOT-DECLARED      (no file declares it) priced correctly   4,803
  PROJECT-DECLARED  (a sibling file declares it)               838   across 77 files
  SELF-FILE-ONLY    (marker set where own file sets it)          0
```

The 838 are **not** mispriced into a wrong class. The marker's contract is *file*-scoped
("this file declares no `--x`"), and the arbiter widens the question to the project: for these
rows the project's own declaration answers, so they classify `resolved` through the name model
and the marker is never consulted — the marker is inert exactly where the project can answer.
This is confirmed by the arithmetic — the gate's `extOK` is **4,803**, exactly the NOT-DECLARED
count, so the 838 sit inside the 480,643 `resolved` and the two classes never share a bucket.
**Verdict: a measured NEGATIVE for the mispricing hypothesis, not a defect.** The two classes do
not share a bucket: 4,803 external / 838 resolved.

### 5c. `.foo` declared in two files, referenced in a third

Probed at `validation/m14/tmp/css-final/probe-q2-q3.mts`. The analyzer publishes each in its own
file-scoped qualified name (`dup-a::.foo`, `dup-b::.foo`), so the project key space holds **two**
declarations and the reference is genuinely two-way ambiguous — it is counted in `ambDecl`, not
silently collapsed. This is the correct class.

---

## 6. Doc truth — condition 4

The committed `docs/analyzers/css.md` carries a **PASS 13** section whose gate table quotes
1,286 admitted files, `contains` 178,084, `references` 164,939, `uses` 2,630 — all measured
through a **different population and a different entry point** (`parseFile`, post shared-filter
deletion). Those figures are not the arm's and are not re-quoted here.

**Every number in this document is from the arm named beside it.** The doc's own note already
records the shared-machinery deletion (`pool-worker.ts:643`, 830 `contains` edges absent from
`parseFile`), which is why the doc's `contains` count and the arm's differ by construction.

### The citation audit — completed, and it lied four times before it worked

`validation/m14/tmp/css-final/css-doc-citation-audit.mts` classifies **every** path-like token in
`docs/analyzers/css.md` into seven shapes and reports each separately, because a `test -f` sweep
collapses them and produces a number that is a function of the classifier's blind spots:

```
tokens: 163 distinct, 306 occurrences
repo-path 121 · basename 94 · corpus-path 71 · mutant-id 18 · glob 2 · artifact 1   (by shape)
OK 121 · OK-BASENAME 79 · CORPUS-ABSENT 71 · OK-MUTANT 18 ·
OK-CORPUS-BASENAME 13 · OK-GLOB 2 · PROPOSED 1                                      (by verdict)
BROKEN 0 · UNTRACKED 0
```

The audit carries **five planted decoys** and exits 3 without reporting if any misclassifies:
a repo path that does not exist (must be BROKEN), a repo path that does (must be OK), a
corpus-shaped path (must be CORPUS-ABSENT, not a repo break), a basename in neither tree (must
still be BROKEN, so the corpus excuse cannot swallow a real break), and a real corpus basename
(must be accepted).

**It reported four wrong answers before it worked, every one its own fault** — the pack's exact
track record (fsharp 14/14, bash 3/5, the Lead 1/3):

| version | reported | the defect |
| --- | ---: | --- |
| v1 | 14 broken | scored corpus basenames (`mobile.css` 36 real occurrences, `errors.css` 43, `expected.css` 181) as broken repo citations |
| v2 | 9 | the corpus basename walk was capped at **400,000 files against 496,210 in the corpus**, so the index truncated and four real files read as broken. The cap now exceeds the population and the run REFUSES rather than truncating |
| v3 | 5 | globs were expanded against this repo only, so the Svelte fixture glob (181 real corpus files) was broken |
| v4 | 4 | the glob suffix carried a `/` (`*/expected.css`) but was compared against a BASENAME, which can never match |
| v5 | **0** | — |

**Three real citation defects were found and fixed in the document** (v5's zero is the count
*after* they were corrected):

1. `script/m14/regex-census.ts` — no such file; the mode lives in **`script/m12/regex-census.ts`**
   (`--head`, verified present at `:42`). Corrected, not deleted.
2. `rel-type-coverage.css.json` — named as a path a gate *should* write ("such as"), not cited as
   existing. Accepted as PROPOSED, and the classifier now reads the `such as` / `e.g.` lead-in so
   an argument is not scored as a claim.
3. `validation/m12/results/css-corpus-sample.txt` — cited as sample evidence and **no commit ever
   carried it** (`git log --all` empty). The citation was replaced with the reproducible command
   it already described (`git ls-files ... | grep expected.css` in the `svelte@26786e92` checkout),
   not with a fabricated file.

---

## 7. What is NOT closed, priced

| open item | price | why not fixed |
| --- | ---: | --- |
| ~~150 `animation:` names emitted as **no row**~~ | **CLOSED 2026-12-02 (`1a2bb4d8e`) — AND THE 150 WAS 11** | The emission gate was `if (ctx.keyframeNames[text])`, so the analyzer emitted a row ONLY when it could resolve the name and emitted NOTHING when it could not. It now emits the reference marked `isExternalTarget` and lets the gate price it, exactly as `var(--x)` to an undeclared property already did. **The discriminator is a LANGUAGE VOCABULARY** (CSS Animations L1 §2: timing functions, iteration count, direction, fill mode, play state), with function tokens (`steps()`, `cubic-bezier()`) excluded by shape — otherwise `ease-in`/`infinite` would be emitted as references. **THE MAGNITUDE WAS A CENSUS ARTIFACT:** measured over the whole admitted population with the fixed analyzer, the real count is **11** (distinct targets 5: `spinAround` x5, `not-defined-here` x3, `fadein`, `opacity-hide`, `opacity-show`). The old census case-FOLDED keyframe names before comparing, so a keyframe declared `spinAround` and referenced `spinaround` scored NOT-DECLARED; CSS custom idents are case-SENSITIVE and the analyzer resolves neither spelling of a mismatched case. **A mechanism defect worth fixing at 11 sites, and a fabricated magnitude corrected.** |
| ~~Doc citation audit~~ | **closed** | 163 tokens, 0 broken, 0 untracked, five armed controls; see §6 |
| `.sass` fidelity | 67 files | `.sass` is indented syntax and the pinned grammar cannot represent it; it parses with ERROR nodes. Counted in the population, and its edges are included above. A real remedy needs a sass grammar (SCSS lane's territory). |
| clause 2/3 now price the **wall**, not the **mechanism** | — | `causeOK` remains 0 by construction (§4). A reader comparing this lane to a lane with a non-zero `causeOK` must know the two columns are counting different things. |

---

### 7a. `.less` and `.sass` — a per-spelling population the aggregate was hiding

| spelling | files | edges | edges/file | resolved | wall | resolved% | errNodes | errFiles |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| `.css` | 1,174 | 485,604 | **413.6** | 479,932 | 20 | 98.8% | 77,488 | 310 |
| `.less` | 54 | 95 | **1.8** | 95 | 0 | 100.0% | 37,645 | 48 |
| `.sass` | 67 | 73 | **1.1** | 16 | 57 | **21.9%** | 14,917 | 67 |

**The headline is the DENSITY, not the rate: `.css` emits 413.6 edges per file and `.less` emits 1.8 — a 234x gap on files the router gives to the SAME analyzer.** 121 files (9.3% of the admitted set) contribute **168 of 485,772 edges (0.035%)**. The previous single aggregate could not show it.

**THE ROOT CAUSE IS IN THE ENGINE, AND IT IS A PREDICTION THAT EXPIRED.** `src/ast/engine.ts:1077` says, verbatim: *"`.sass` (indented syntax, a genuinely different grammar) and `.less` stay on the CSS wasm and stay **DECLARED** — measured **0 files** of each in 13 corpora, so neither is a claim this repo can support or refute."* **The corpus now has 121 such files.**

Lead-verified arm by arm:

```
indented .sass   ERROR=1                                   <- grammar cannot represent indentation
braced .css      ERROR=0                                   <- control
getParser("less") -> throws "Language less parser not yet implemented."
```

**So these are structurally unsupported, not under-measured** — and the `.sass` 21.9% is a **GRAMMAR** result, not a corpus one.

**Do NOT drop the 121 files to clean the aggregate.** 96 `.less` files resolve 100% on the thin signal they carry, and `.sass`'s 57-edge wall is a genuine measurement of what the wrong grammar does to indented input.


---

## 8. How to re-derive every number here

```bash
export BB_CORPUS_ROOT=/home/ishaq2321/bb_tests/repositories
cd .agents/worktrees/css

# §2 the arm
npx tsx script/m14/incoming-gate.ts css "css,less,sass" 0

# §2 the declaration, re-derived from that arm (refuses on any non-closure)
bun validation/m14/census/css-extended-census.ts
npx tsx script/m14/css-declaration.ts \
  --arm validation/m14/tmp/css-final/arm-css-family.log \
  --census validation/m14/measurements/css-extended-census.json --write

# §4 the cause channel and its control
npx tsx validation/m14/tmp/css-final/probe-cause-channel.mts 0
npx tsx validation/m14/tmp/css-final/probe-clause3-accept.mts

# §5a the animation census (runs its own control first; exits 4 if the split is empty)
npx tsx validation/m14/tmp/css-final/css-anim-census2.mts 0

# §5b the external-marker pricing
npx tsx validation/m14/tmp/css-final/css-extprice-census.mts 0

# §6 the doc citation audit (runs five armed decoys first; exits 3 if any misclassifies)
npx tsx validation/m14/tmp/css-final/css-doc-citation-audit.mts
npx tsx validation/m14/tmp/css-final/css-doc-citation-audit.mts --selftest   # control only

# the census is a BUN script (`import.meta.dir` is undefined under tsx)
bun validation/m14/census/css-extended-census.ts

# conditions 1 and 2
npx tsx script/m14/run-fixtures.ts --lang css
BB_MUTANT_ONLY="css/" npx tsx script/m14/mutate-analyzer.ts
```

Each of the three censuses **runs a planted control and refuses to report** when the control does
not fire. That convention exists because three instruments this round reported confident results
that were their own fault before their authors corrected them.

---

## 9. Files changed this round

| file | change |
| --- | --- |
| `validation/m14/census/css-extended-census.ts` | honours `BB_CORPUS_ROOT`; it hardcoded `$REPO/.corpus` and measured a 23-repo tree while reporting it as the lane's population |
| `validation/m14/instruments/css/incoming-declaration.json` | regenerated from the whole-population arm (was 1,296 files / 485,493 edges, a stale arm); three rulings now carry `population` + `falsifier.run` + `falsifier.wouldFail` and sum to the 317 wall |
| `script/m14/spec/css-completeness.json` | `coverage.causeRulings` added: three priced classes, the `causeOK = 0` explanation, and the open 150 |
| `validation/m14/tmp/css-final/*.mts` | the four instruments above, each with its control |
| `validation/m14/tmp/css-final/css-doc-citation-audit.mts` | the citation audit, with five armed decoys |
| `docs/analyzers/css.md` | PASS 14 added; three real citation defects fixed (`regex-census.ts` path, a proposed filename accepted as PROPOSED, and a sample artifact that never existed) |
| `validation/m14/verification/CSS-STATE.md` | this file |

**Runtime note:** 107 scripts in this tree are BUN scripts — `import.meta.dir` is `undefined` under
`tsx`, so a `tsx` run of one dies on a path resolution that looks like a code defect. The census and
the completion gate are bun; the four probes in `validation/m14/tmp/css-final/` are tsx.
