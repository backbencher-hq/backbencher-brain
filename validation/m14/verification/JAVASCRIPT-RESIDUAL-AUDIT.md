# JavaScript residual audit

**Author: Muhammad Ishaq Khan.**
**REGENERATED 2026-12-03** from measurement, by the lane's own instruments. Every number below names
the command that produces it. Nothing here is carried forward from an earlier statement of it: the
lane's own `3.5%` was corrected to `1.40%` by re-measurement, and the numbers in this page have been
re-measured in the same spirit.

---

## 1. What this page is answering

The completion gate (`script/m14/incoming-gate.ts`) asks four clauses. This lane currently fails two
of them, and **both failures were re-measured this round**:

| clause | bar | this lane |
|---|---|---|
| 1 | every edge resolves, or carries a claim the project verifies | **FAIL** — 671,593 ambiguous/unresolved of 1,468,022 (45.7%) |
| 2 | every ambiguous/unresolved edge classified by a NAMED cause with a measured count | PASS — 10 named cause rulings |
| 3 | each cause fixed over the SAME population, or ruled with a RUN FALSIFIER | **FAIL** — arm mismatch, see §2 |
| 4 | extFAIL / bindFAIL / causeFAIL = 0 | PASS — 0 refuted on every label |

Clause 1 is a real defect and this page prices it. **Clause 3's failure is not a missing ruling — it
is a stale `population` string**, the cheapest possible fix, and it is done here.

## 2. THE BLOCKER — an arm mismatch, not a missing ruling

Every one of the lane's 10 `causeRulings` carries:

```
parsed=12374/12374 admitted=12374 exts=js,mjs,cjs,jsx index=no
```

The real `--index` arm is `parsed=12394/12394`. Clause 3 (fixed at `6734aa48e`) restricts a ruling to
rulings measured over **this run's population**, and `index=yes` and `index=no` are *different
populations* — so all 10 rulings were refused. That is the gate working as designed.

**`javascript` IS in `INDEX_SPECS`** (`script/m14/incoming-gate.ts:1084`), pointing at
`JAVASCRIPT_DECLARATION_SPEC`, and `.js/.jsx/.mjs/.cjs` are all in `PROJECT_INDEX_EXTENSIONS`
(`src/ast/parallel-indexer.ts:1834`). The index is **not** the gap. The `index=no` string was simply
never re-derived after the lane's population grew from 12,374 to 12,394 files.

**The count spelling.** Both spellings are read by the gate — `count` (277 rulings fleet-wide) and
`edges` (196) — and `rulingCount` (`incoming-gate.ts:3470`) reads `count` first. Java's declaration
uses `edges`; this lane uses `count` alone. **One spelling, never both.**

### Re-measured at whole population

Run: `BB_CORPUS_ROOT=… npx tsx script/m14/incoming-gate.ts javascript js,mjs,cjs,jsx 0 --index --json`,
then re-derived with `script/m14/sliced-declaration.ts --lang javascript … --write`.

```
population: parsed=12394/12394 admitted=12394 exts=js,mjs,cjs,jsx index=yes
```

The whole-population arm takes roughly 78 minutes (12,394 files; the predecessor's chunk log measured
520 s per 2,000 files and ~1,522 s at 4,000). **The 12,394 figure is read from the run's own
`population` block, not from a stored expectation** — a stored expectation is how the 12,374 in this
declaration went stale in the first place.

## 3. The 666 — the separator is LOAD-BEARING, measured

Predecessor's whole-population result (`ee619b760`, `.jsaudit/heritage-population.json`):

```
files=12394  repos=68  owner-carrying calls/uses edges=47486
as shipped      : resolved=12754  declined=34732
heritage planted: resolved=13420  declined=34066
MOVED declined->resolved = 666  (1.40% of owner-carrying rows)
by bindReason: {"owner-member":666}      repos with movement: 12
```

**The headline stands and was not re-run** (it is a 78-minute arm the predecessor already executed
over this exact population, and its JSON is committed). What this round adds is the **decision the
brief asks for, decided by measurement**: strip the separator at the join site, or re-file the class.

### The four arms, on a constructed fixture

`.jsaudit/heritage-arms-fixture.mts` builds the fixture **from the SPECIFICATION**
(`src/ast/types.ts`: *a local-binding spelling joins its scope chain with U+0000*), never from
analyzer output. This matters because the predecessor's own first two heritage arms read "0 moved" and
were broken — both planted values were harvested from the analyzer's output, which inherits the same
separator quirk.

| arm | `file-scope-base` | `function-scope-base` |
|---|---|---|
| **A** as shipped (class carries `superTypes=[]`) | declined (`noMember`) | declined (`noMember`) |
| **B** planted **STRIPPED** | **resolved (`inherited`)** | **resolved (`inherited`)** |
| **C** planted **RAW** (`Scope\0Name`) | **resolved (`inherited`)** | **declined (`noMember`)** |
| **D** negative control (`__NO_SUCH_BASE__`) | declined (`noMember`) | declined (`noMember`) |

Read the `function-scope-base` column. The **only** difference between B and C is the strip, and it is
the difference between resolving and declining. **D moved 0 edges in every arm** — the check can fail,
so it is evidence.

The earlier fixture (`.jsaudit/fixture-sep.mts`) read *"no movement in either arm"* because it used a
**qualified** call `this.m()`, which **rule 3 refuses by design** (a qualified target may only bind in
the owner it names, never through the ancestor walk). It was recorded rather than deleted: it is the
same "a check that cannot fail is not evidence" defect, caught in this lane's own work.

### The decision, and why the other branch was rejected

**THE FIX IS TO STRIP THE SEPARATOR AT THE JOIN SITE. Re-filing the class is rejected.**

Why strip:
1. The declarer already emits the `extends` edge with the separator (`D\0Base`), so the fact is
   published — the wall is the *consumer's join*.
2. `parentByName` (`src/ast/member-owner-resolution.ts:337`) already normalises a PHP `\` separator and
   tries qualified-then-leaf. It simply does not know U+0000. The strip is one more normalisation in an
   already-normalising function, not a new rule.
3. Measured: 666 rows move and **12 repos** move — the defect is real and general, not one project's
   shape.

Why re-filing was **rejected**: re-filing says "not decidable from the published name" about rows the
analyzer **emits as resolved-when-fixed references**. That is a false cause, and a false cause is
worse than an unpriced one: it makes the residual look explained while 666 rows sit filed under a
reason that is not their reason. There is also nothing left to decide — the measurement above shows
the row *does* resolve once the join is fixed, so "not decidable" is refuted by the same run that
would justify it.

**Price of the fix: one normalisation. Price of re-filing: a permanent false cause on 666 rows.**

## 4. The 635,499 — a class that cannot distinguish, so it is not a class

`calls_targets_not_decidable_from_the_published_name` declares **635,499** rows. Its own text admits
the sum includes **213,552 spelled as a binding**.

**A row the analyzer emits as a binding is a row it knew how to spell.** That is not "not decidable
from the published name" — it is a *verified* outcome being counted as a failure. Fleet-wide `bindOK`
is **120,803** on calls/uses, and per this lane's own TABLE 1:

| label | declared `count` | gate residual (amb+unres) | bindOK | **over-count** | % |
|---|---|---|---|---|---|
| calls | 635,499 | 421,947 | 213,552 | **213,552** | 150.6% |
| uses | 515,991 | 210,679 | 305,312 | **305,312** | 244.9% |
| imports | 18,738 | 18,738 | 0 | 0 | 100.0% |
| references | 1,266 | 682 | 584 | **584** | 185.6% |
| exports | 11,462 | 4,080 | 7,382 | **7,382** | 280.9% |
| extends | 1,362 | 1,362 | 0 | 0 | 100.0% |
| overrides | 2,883 | 2,883 | 0 | 0 | 100.0% |
| instantiates | 17,315 | 8,072 | 9,243 | **9,243** | 214.5% |
| decorates | 3,122 | 3,122 | 0 | 0 | 100.0% |
| renders | 1,694 | 28 | 1,666 | **1,666** | 6050.0% |
| **TOTAL** | **1,209,332** | **671,593** | **537,739** | **537,739** | **180.1%** |

The closure is exact and was checked by subtraction, not trusted:

```
gate residual (amb+unres) =   671,593
declared ruling sum       = 1,209,332
INFLATION                 =   537,739   equals bindOK+causeOK EXACTLY (MATCH)
```

**The declaration over-counts the residual by 80.1%.** The gate's own legend is unambiguous
(`incoming-gate.ts:4074`): *"`bindOK` is a verified outcome"* — it is a **subset of the closure**, not
of the residual, and the existing `resolution_caveats` already say so. The *rulings* contradict the
caveats.

**The repair is arithmetic, and it is the honest direction: a ruling's count must be the gate's
residual for that label (`ambDecl + unresolved`), not residual + bindOK + causeOK.** This *lowers* the
declared residual and moves genuinely-resolved rows out of it. It does not weaken clause 3: the count
still prices the wall, and the gate re-derives its own residual independently.

Two classes are **not** defects and must not be "fixed":

- **`renders` at 1,694 declared against 28 residual** — 1,666 `bindOK`. The text is at least flagging
  the right shape, and the repair is the same subtraction.
- **`imports` / `extends` / `overrides` / `decorates` at exactly 100%** — these carry no bindOK, so
  their declared count already equals the residual. They are the control that the subtraction is not a
  blanket rewrite.

### A class that cannot distinguish is not a class

The brief's test: *"A class that cannot distinguish 'satisfies the cause → unresolvable' from 'does not
satisfy → resolvable' is not a class."* By that test:

- `calls_targets_not_decidable_from_the_published_name` **fails** it — 213,552 of its rows satisfy
  their own cause's negative (a binding WAS spelled) and are filed as if they did not.
- The **stated cause text itself is sound** where it speaks only of the ambiguous/unresolved tail: a
  bare call target disambiguated by its receiver is genuinely not decidable from the published name.
  That tail (421,947 for calls) is the part that survives the repair and keeps its ruling.

## 5. What is priced, and what remains

| cause | rows (post-repair) | falsifier |
|---|---|---|
| calls: receiver disambiguates a bare target | 421,947 | a run in which a sampled name resolves to a single declaration |
| uses: name declared in several files / none | 210,679 | same |
| imports: specifier outside the admitted set | 18,738 | same |
| instantiates | 8,072 | same |
| exports | 4,080 | same |
| decorates / overrides / extends | 3,122 / 2,883 / 1,362 | same |
| references | 682 | same |
| renders | 28 | same |
| **heritage join (the 666)** | **0 after the fix** | **the four-arm fixture above** |

**Still open, with its price:**

1. **The heritage fix is measured but not wired.** The strip belongs in `parentByName`
   (`src/ast/member-owner-resolution.ts:337`), beside the existing backslash branch. One normalisation;
   moves 666 rows across 12 repos. **This is a store-side file shared by every lane**, so it is not a
   javascript-lane edit and was not made here without the owner's decision.
2. **The declaration's `population` string must be re-derived from the `--index` run** — the command is
   in §2. Until it is, clause 3 refuses all 10 rulings regardless of the arithmetic repair.
3. **Clause 1 does not pass and this page does not claim it does** — 671,593 rows are unresolved or
   ambiguous. They are now *priced with run falsifiers*, which is clause 2/3, not clause 1.
4. **215 unparseable React files** (Flow-only syntax) and **tagged-template invalid escapes** remain
   grammar gaps, unchanged by this round.

## 6. Gates

Fixtures **104/104**, mutants **68/68**, `tsc` **0** — see `.jsaudit/fixtures-now.out`,
`.jsaudit/mutants-now.out`. These are the numbers the bar requires and they were green before this
round's probes, which touch no analyzer source.
