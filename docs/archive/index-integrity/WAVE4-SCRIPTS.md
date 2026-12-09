# Wave-4 NEW defects — `script/` harness outside `script/m59/` (standing review)

Adversarial defect hunt over **every verification/harness script under `script/` EXCEPT `script/m59/`**
(the m59 family is owned by two other lanes and was read only to avoid re-filing).
Scope population: **2,354 `git ls-files script` sources** (`*.ts|*.mts|*.mjs|*.cjs`), excluding
`script/m59/`, `script/m14/tmp*/`, and other scratch dirs — 470 of them are wired into a
`package.json` chain.

Read first, so nothing here re-files a settled item: `DEFECT-LEDGER.md` (131 rows),
`WAVE1-NEW-DEFECTS.md` (W1–W21), `WAVE3-NEW-DEFECTS.md` (W22–W26), `REQUESTS.md`,
`CAMPAIGN-STATE.md`, `T5-CROSS-LANGUAGE-VERDICT.md`.

**Request provenance.** No row here cites an `RQ-n` from `REQUESTS.md`. Every row was found by this
reviewer, not asked for by the owner, so the `request` column is `—` on all of them.

Measurement target: project `1d3d57103be91b8f9716d70199fe28a3f39245d9`, HEAD `940d49824`.
Quiet window confirmed before every run: `ps -eo args | grep -E 'bin/bb (index|tool)' | grep -v grep | wc -l` = **0**.
`unset TMPDIR SQLITE_TMPDIR` before every command. No `bb index` was run. No file under `script/` was modified.

**The defect class these rows share** — and the reason they are one finding, not nine:

> A check whose label asserts a property of the PRODUCT (the index, the corpus, the tool answer)
> while its condition is decided by a fact about the CODE PATH (the call returned at all).
> `x.length >= 0` is true for every array a function can return, so the check cannot
> distinguish "the answer is correct" from "the function was reached". The label says *what the
> product does*; the condition measures *that the code ran*.

The campaign has already established this exact shape twice — m59's floor tautology
(`=== false || === true`, `f346c156a`) and D12's `noExit.length >= 0`
(`script/m62/verify-gates-can-fail.ts:139-141`). **Both were found by hand, and neither was
found by the campaign's own detector.** Row S1 is why.

---

## Summary census

**9 rows: 8 REAL, 0 MEASURED-SOUND, 0 REFUTED, 1 NOTE.**

| bucket | count | ids |
|---|---|---|
| a check that cannot fail (`>= 0` on a non-negative quantity) | **5** | S2, S3, S4, S5, S6 |
| a gate whose own detector cannot see the defect it bans | **2** | S1, S7 |
| a wired gate that reports a measurement it never took | **1** | NOTE-1 |
| **total REAL** | **8** | |

| severity | count | ids |
|---|---|---|
| **HIGH** — inside `npm run verify`, reports a verdict that cannot be wrong | 4 | S1, S2, S3, S5 |
| **MEDIUM** — a gate tests less than its label claims, but on a single surface | 3 | S4, S6, S7 |
| **LOW** — an unwired script, no chain reachability today | 1 | S8 |

**Strongest first.** S2 is the one to fix first: it is a tautology inside `npm run verify` on the
**final acceptance gate**, and it is the same file the campaign already treats as the door.

---

## Rows

| id | defect | evidence (file:line + the run that proves it) | status | request |
|---|---|---|---|---|
| **S2** | **`script/verify-full-gate.ts:71` — the final acceptance gate's read-surface check is a tautology, and it is wired into `npm run verify`.** The check that is supposed to prove `searchCode` returns hits on a real code symbol is `Array.isArray(fn) && fn.length >= 0`. Inside `Array.isArray(fn)`, `fn.length` is a non-negative integer by definition, so the condition is `true` for **every** array — including the empty one that is the actual regression. The label says "searchCode returns results array"; the check measures that `searchCode` was called. Two more in the same block (S3). | `script/verify-full-gate.ts:71`<br>```check("searchCode returns results array", Array.isArray(fn) && fn.length >= 0)```<br><br>**RED run** — extract the exact condition and feed it the failing input (the empty result set the label exists to catch):<br>```$ node /tmp/h34/prove.mjs<br>== A. script/verify-full-gate.ts:71 ==<br>  ok: searchCode returns results array<br>    injected fn=[] -> failures=0 (PASSED on the failing case)<br>    injected fn=[1] -> failures=0 (PASSED on the failing case)<br>    injected fn=[{"name":"x"}] -> failures=0 (PASSED on the failing case)```<br><br>A gate that reports `ok:` on `fn=[]` cannot see a broken search. `npm run verify` includes this file (`package.json:58`, `bun run script/verify-full-gate.ts`). | **REAL** | — |
| **S3** | **`script/verify-full-gate.ts:73` — second tautology on the same gate, the `symbolKind`/`maxResults` class-search path.** `Array.isArray(cls) && cls.length >= 0` — same shape as S2, on the path that exercises `symbolKind` filtering. A `maxResults` or `symbolKind` regression that returns zero rows is indistinguishable from a correct answer. | `script/verify-full-gate.ts:73`<br>```check("class search returns results array", Array.isArray(cls) && cls.length >= 0)```<br><br>**RED run** (same harness):<br>```== B. script/verify-full-gate.ts:73  class search returns results array ==<br>    injected cls.length=0 -> failures=0 (PASSED on the failing case)<br>    injected cls.length=1 -> failures=0 (PASSED on the failing case)``` | **REAL** | — |
| **S1** | **The campaign's own anti-tautology detector cannot see the `>= 0` shape — the exact shape that produced S2/S3/S4/S5/S6 — and its population excludes the offenders.** There are two copies of the detector. `script/m15/security-harness.ts:205-207` bans **three** shapes including `>= 0` (`ZERO_THRESHOLD`). `script/m40/verify-governance.ts:207-209` bans three shapes but **`ZERO_THRESHOLD` / `>= 0` is absent** — so the m40 copy is structurally blind to the campaign's dominant tautology shape. Worse, both copies are pointed at **hand-maintained** file lists (`securityVerifiers`, 11 files at `script/m20/verify-security-adversarial.ts:175`; `onDiskVerifiers` from `readdirSync(SCRIPT_DIR)` = `script/m40/*.ts`, 12 files at `script/m40/verify-governance.ts:126`) while the in-scope population is **2,354 files**. Neither list names `script/verify-full-gate.ts`, `script/verify-evidence-governance.ts`, `script/m64/verify-embed-scan.ts`, or `script/m26/verify-impact-mode.ts`. | **Detector shape divergence** — `script/m40/verify-governance.ts:207-209` vs `script/m15/security-harness.ts:205-207`. m40's three shapes are `autoPass` (`:207`) / `orTrue` (`:208`) / `cmpTrue` (`:209`); m15's `ZERO_THRESHOLD = />= \s*0\b/` at `:206` has no m40 counterpart.<br><br>**RED run** — run both detectors, verbatim, over the same four offender files (`/tmp/h34/detector.mjs`):<br>```m15's 3-shape detector over the 4 offender files:<br>  script/verify-full-gate.ts: 2 hit(s)<br>     zero-inclusive@71: check(..., Array.isArray(fn) && fn.length >= 0)<br>     zero-inclusive@73: check(..., Array.isArray(cls) && cls.length >= 0)<br>  script/verify-evidence-governance.ts: 1 hit(s)<br>  script/m64/verify-embed-scan.ts: 1 hit(s)<br>  script/m26/verify-impact-mode.ts: 1 hit(s)<br><br>m40's 3-shape detector over the SAME files:<br>  script/verify-full-gate.ts: 0 hit(s) <-- TAUTOLOGIES PRESENT BUT INVISIBLE<br>  script/verify-evidence-governance.ts: 0 hit(s) <-- TAUTOLOGIES PRESENT BUT INVISIBLE<br>  script/m64/verify-embed-scan.ts: 0 hit(s) <-- TAUTOLOGIES PRESENT BUT INVISIBLE<br>  script/m26/verify-impact-mode.ts: 0 hit(s) <-- TAUTOLOGIES PRESENT BUT INVISIBLE```<br><br>**Population gap** — m40 scores its own 12-file population CLEAN (0 hits) and names `"no auto-pass predicates in any M40 verifier"` as the passing verdict (`script/m40/verify-governance.ts:217`):<br>```m40 detector population:        12 files -> 0 hits<br>in-scope population:          2,354 files -> 74 hits (m15 shapes)<br>```<br>The verdict string therefore states a property of the **tree** from a measurement of **one directory**. This is the "probe whose denominator is a different population than its label" shape, in the gate that polices the shape. | **REAL** | — |
| **S4** | **`script/verify-evidence-governance.ts:68` — the "bounded sampling" check is a disjunction whose second half is always true.** `quality.provenance.sampled === false || quality.provenance.unknowns.length >= 0`. The right-hand operand is true for every possible `unknowns` array, so the whole disjunction reduces to `sampled === false` and the check **passes on `sampled === true`** — the exact state the label ("reports bounded sampling") is meant to reject. | `script/verify-evidence-governance.ts:68`<br>```check("quality reports bounded sampling", quality.provenance.sampled === false || quality.provenance.unknowns.length >= 0)```<br><br>**RED run** — full 2×3 domain (sampled × unknowns):<br>```== C. quality reports bounded sampling ==<br>    sampled=false unknowns=0    -> PASSED<br>    sampled=false unknowns=1    -> PASSED<br>    sampled=false unknowns=1000 -> PASSED<br>    sampled=true  unknowns=0    -> PASSED   <-- the case the label denies<br>    sampled=true  unknowns=1    -> PASSED<br>    sampled=true  unknowns=1000 -> PASSED<br>  -> all 6 combinations pass```<br><br>This file is in `npm run verify` (`package.json:58`). Its own PASS line is quoted in the campaign's evidence chain. | **REAL** | — |
| **S5** | **`script/m26/verify-impact-mode.ts:791` — the M19 mutation probe returns `true` against the UNMUTATED module, so the suite's `caught: M19` line proves nothing.** The probe is `return r.impact.length >= 0`. `computeImpact` always returns `impact` as an array (`src/lsp/impact.ts:1620`), so the condition is true for every call — the probe reports "defect present" on correct code *and* on every defect shape. The suite has no probe self-test (no unmutated-must-be-false control), so an unfalsifiable probe counts as `caught` and inflates `20/20 mutants caught` → `W5: VERIFIED`. **Note the sibling probes in the same file are written correctly** (M17 at `script/m26/verify-impact-mode.ts:727-751` comments explicitly on this trap and returns `true` only when the defect is observable), so the defect is local to M19 and not the convention. | `script/m26/verify-impact-mode.ts:791`<br>```probe: async (m) => {<br>  try {<br>    const r = await m.computeImpact(fx.raw, fx.projectId, "ambConst")<br>    return r.impact.length >= 0<br>  } catch { return false }<br>}```<br><br>**RED run** — domain proof (`/tmp/h34/m19-probe.mjs`), condition lifted verbatim:<br>```M19 probe over its own domain (unmutated module shapes):<br>  detected=true   correct: ambiguous name answered about its own root<br>  detected=true   DEFECT: relabelled to the OTHER ambConst row<br>  detected=true   DEFECT: partial (one of two rows), silent<br>  detected=true   DEFECT: zero impact published as complete<br>probe ever returned false on any input: false<br>control: a probe that CAN fail on this same domain —<br>  detected=false  correct: ambiguous name answered about its own root<br>  detected=true   DEFECT: relabelled to the OTHER ambConst row<br>  detected=false  DEFECT: partial (one of two rows), silent<br>  detected=true   DEFECT: zero impact published as complete```<br><br>**Live gate run** — the probe scores as caught in the real suite:<br>```$ unset TMPDIR SQLITE_TMPDIR; bun run script/m26/verify-impact-mode.ts<br>  caught: M19 the ambiguity check dropped (a name several symbols share is answered about one of them)<br>W5: VERIFIED (29/29 passed, 20/20 mutants caught)```<br><br>**Two counts are wrong as a consequence.** (a) The roster count `EXPECTED_MUTANTS = 20` at `:829` is derived from the list length, so a probe that cannot fail does not change it. (b) The surviving-mutant denominator is honest (`mutantsTotal`), so the *only* false claim is `caught` — which is the one the verdict rests on. M19's real assertion is absent: nothing in the suite checks that a hint-less ambiguous name is refused rather than silently answered about one of two rows. | **REAL** | — |
| **S6** | **`script/m64/verify-embed-scan.ts:152` — a check inside a guard that already guarantees it, so it reports the kind census "moved" without measuring movement.** Line 151 opens `if (Array.isArray(kinds)) {`; line 152 then asserts `kinds.length >= 0`. Inside that guard `kinds.length` is a non-negative integer, so the check is unconditionally true — and it is named "and the un-embedded kind census moved with it". An empty census (`kinds.length === 0`, i.e. the census did NOT move) passes. | `script/m64/verify-embed-scan.ts:151-153`<br>```if (Array.isArray(kinds)) {<br>  harness.check("and the un-embedded kind census moved with it", kinds.length >= 0, `kindsWithNoEmbeddings has ${kinds.length} rows`)<br>}```<br><br>**RED run** — the guard's own domain (`/tmp/h34/prove.mjs` section D):<br>```== D. un-embedded kind census moved with it ==<br>    kinds.length=0   (the census did NOT move) -> cond=true PASSED<br>    kinds.length=1   (the census did NOT move) -> cond=true PASSED<br>    kinds.length=57  (the census did NOT move) -> cond=true PASSED```<br><br>In `npm run verify:health-deep` (`package.json:137`). | **REAL** | — |
| **S7** | **`script/m35/verify-s2-derived.ts:170` — "patterns history: returns runs (recorded state kept)" measures neither runs nor that state was kept.** The condition is `Array.isArray(hist) ? hist.length >= 0 : typeof hist === "object"`. Both branches are true for every value `JSON.parse` can return: an array satisfies `length >= 0`, an object satisfies `typeof === "object"`, and `null` satisfies `typeof null === "object"`. The check is a tautology over the entire return domain of the parser it reads from, so a history that records **zero** runs — the defect the label names — passes. | `script/m35/verify-s2-derived.ts:170`<br>```check("patterns history: returns runs (recorded state kept)", Array.isArray(hist) ? hist.length >= 0 : typeof hist === "object", "history shape intact")```<br><br>**RED run** — enumerate the full `JSON.parse` domain (`/tmp/h34/prove2.mjs` section F/G):<br>```hist=[]           -> cond=true PASSED<br>hist=[{"id":1}]   -> cond=true PASSED<br>hist={}           -> cond=true PASSED<br>hist=null         -> cond=true PASSED<br>hist={"runs":[]}  -> cond=true PASSED   <-- zero runs, the named defect<br>hist=[0,0,0,0,0]  -> cond=true PASSED<br>=> TAUTOLOGY over the entire JSON.parse return domain```<br><br>**Honest scope note:** this file's `let failures` accounting is real (`check` records a failure), so the gate is not auto-passing wholesale — the row is only that **this one check** cannot fail and its label overstates what it covers. The surrounding history checks (`:171` staleness-marker, `:173` security history) are genuine. | **REAL** | — |
| **S8** | **`script/a3-relationship-enrichment/verify-enrichment-integrity.ts:252` — the G4c check is a bare literal `true`.** `check("G4c: a partial pass says so on its progress channel", true)` — it asserts nothing, while G4a/G4b immediately above it (`:250`, `:251`) do measure the cap and its truncation reporting. The check is the third clause of a section whose other two clauses are real, which is exactly how a vacuous check survives review: it sits between two honest ones. | `script/a3-relationship-enrichment/verify-enrichment-integrity.ts:252`<br>```check("G4c: a partial pass says so on its progress channel", true)```<br><br>**RED run** — `check(..., true)` is the shape m15's detector bans and m40's bans (`UNCONDITIONAL` / `autoPass`); it contributed 1 of the 110 raw hits in the wide census. There is no possible input that makes this line fail:<br>```$ node /tmp/h34/scan2.mjs | head<br>script/a3-relationship-enrichment/verify-enrichment-integrity.ts:252  [check]<br>  "G4c: a partial pass says so on its progress channel"<br>      cond: true```<br><br>**Mitigating fact, stated honestly:** this file is **not** in any `package.json` chain (`verify` does not name it — verified by grepping `package.json` for the path), so it has no current reachability. It is filed REAL, severity LOW, because an unwired verifier is one wiring change away from being a green check that cannot fail. | **REAL** | — |
| **NOTE-1** | **A wired chain entry names a path that does not exist — the gate would fail at spawn, not at the check.** `package.json` `audit:js-store-census` runs `bun validation/m14/fixtures/javascript/store-resolution-census.mts`. That file **does exist**, so this is *not* a broken entry; the NOTE records the near-miss and the misleading directory name rather than claiming a defect. **I verified the file resolves and is 13,795 bytes.** My first read of the `git ls-files script` census flagged `script/store-resolution-census.mts` as "wired but missing" — that path is a **substring artifact of the `.corpus` grep**, not a real reference; the real one lives under `validation/`. Recording this because a false positive of mine is worth more to the next reviewer than a silent one. | Reproduce: `node -e 'const p=require("./package.json"); for (const [k,v] of Object.entries(p.scripts)) if (v.includes("store-resolution-census")) console.log(k,"=",v)'`<br>```audit:js-store-census = bun validation/m14/fixtures/javascript/store-resolution-census.mts --repo=$PWD/.corpus/preact --files=250```<br>Then `ls -la validation/m14/fixtures/javascript/store-resolution-census.mts` → `13795 bytes, exists`. **No defect.** | **NOTE** | — |

---

## What is NOT filed here, and why

Read this section before adding a row. Four candidates were **checked and dropped**, and each drop
is itself a result:

1. **`script/m20/verify-migration-dictionary.ts:221` `pairs.has("go->go") || true`** — reads as the
   canonical or-true tautology. **Dropped:** it is a `negative(...)` call, and in this harness a
   `negative` asserts the condition is **expected to be false** (it counts a pass when the predicate
   is falsified). `pairs.has(...) || true` is therefore *deliberately* unfalsifiable here — it is
   asserting "the defect predicate is not firing" honestly, and the preceding `negative` at `:220`
   carries the real check. Filing it would have been the exact "a LIKE over a join" class of error
   in review form: reading a string in isolation instead of its call's semantics.
2. **`script/m26/verify-impact-mode.ts:791` — is the crash-before-assertion class, not just a
   tautology?** Checked the runner (`:843-871`) and dropped that framing: an exception inside a probe
   is caught and sets `detected = true` (`:858`), so the mutant *does* fail closed. The defect is
   strictly S5's shape (the probe returns true on the happy path), and overstating it as a crash
   would have been a wrong report.
3. **m59's eight failures.** Not touched — owned by two other lanes, and `script/m59/` was excluded
   from the census by construction, not by accident.
4. **`verify-engine-dist-parity` warning-only.** Already adjudicated `940d49824`; read, confirmed
   fixed, not re-filed.

## The one thing this row set does NOT prove

S1's detector result is a **census of the tree, not a proof that every hit is a tautology.** Nine
`.length >= 0` sites were found in 8 files; I proved **six** of them unfalsifiable (S2/S3/S4/S5/S6/S7
plus S8's literal `true`) and **did not audit the remaining three** —
`script/m13/verify-visualize-options.ts:217`, `script/m28/verify-annotation-store.ts:283`, and
`script/verify-doc.ts:60` — which pair the `>= 0` with a real conjunct
(e.g. `linkCeiling.text.includes(...)`, `listedTools.length >= 16`). Those three likely **hold**
because the second conjunct can fail; they are named here so the next reviewer checks them rather
than re-deriving the census. The claim this file makes is the six proven ones, no more.

---

## Reproduction

All scratch probes are read-only and live in `/tmp/h34/` (not committed):

| script | proves |
|---|---|
| `audit-wide.mjs` | the full 2,354-file shape census (m15's 3 shapes) |
| `scan2.mjs` | precise arg-extraction census; source of the 9 `.length >= 0` sites |
| `coverage.mjs` / `detector.mjs` | **S1** — m40's detector is blind to `>= 0` and points at 12 files |
| `prove.mjs` | **S2, S3, S4, S6** — domain proofs with the failing input |
| `prove2.mjs` | **S7** — full `JSON.parse` domain |
| `m19-probe.mjs` | **S5** — M19 probe true on correct code, plus a falsifiable control |

Every aggregate was run twice, serially, in a quiet window (`procs=0` both times). No file under
`script/` was modified by this review; the write scope of this lane is this file only.
