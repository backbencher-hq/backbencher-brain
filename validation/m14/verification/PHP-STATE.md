# PHP-STATE — the lane's verified state, from tracked files alone

**Author: Muhammad Ishaq Khan.**
Branch `analyzer/PHP-final`, base `6734aa48e`, merged with `main` at `53ead79e3`. Every number below
was produced by a command recorded beside it, and re-run against the tree this page describes.

## The headline

| | |
|---|---|
| edges | **368,267 = 151,643 resolved + 30,493 amb(decl) + 171,923 otherUnresolved + 14,208 external + 0 unclassed — EXACT** |
| residual | **81,613 ambiguous/unresolved**, priced in §3 |
| clause 3 | **PASSES — 81,613 declared ruling(s) cover 81,613 of the 81,613-edge residual**, partition EXACT |
| clause 6 | **FAILS — 12 of 14 kinds answered, 2 blocked by the clause itself** (§4) |
| fixtures | **32/32** (`php: pass 37, fail 0` across the section counters) |
| mutants | **30/30 caught, 0 survived**, clean baseline 0 problems |
| degraded / failed | **0 / 0** on BOTH runs, TABLE 1 byte-identical (`sha256:92c81466...`) |
| typecheck | **`npx tsc --noEmit` exit 0** |

**The claim this page corrects.** The lane was reported CLOSED at `fa66354fc` with "81,613 priced
over 8 rulings". Re-measured after the shared clause-3/clause-6 machinery landed (R93, R96, R97), the
81,613 is **REAL and still EXACT** — but the "over 8 rulings" described **clause 3 only**. Under
clause 6 the same 8 rulings answer for **0 of the 14 syntactic kinds**, because they are keyed by
CAUSE and clause 6 keys on the KIND names. Both numbers were correct; they were answers to two
different questions, and only one of them was asked.

## 1. The run

```
BB_CORPUS_ROOT=<corpus-root>/bb_tests/repositories \
  BB_DUMP_LIMIT=2000000 bun run script/m14/incoming-gate.ts php 'php,phpt' 0 --index --dump
```

`maxFiles 0` = the whole population, one process, no chunking. **`EXIT=1` is the gate's VERDICT
(clause 1 and clause 6 fail), not a broken arm** — the completion test is the log's own content, a
TABLE 1 plus a population line and no truncation marker.

**THE DECLARED ARM IS `index=yes`, AND IT IS A CHECK THAT CANNOT FAIL FOR THIS LANE — MEASURED, and
now written into the instrument.** php has NO entry in the gate's `INDEX_SPECS`
(`incoming-gate.ts:1054`) and production's own `PROJECT_INDEX_EXTENSIONS`
(`src/ast/parallel-indexer.ts:1834`) carries neither `.php` nor `.phpt`. So `--index` builds **0 repo
indexes over 0 files** and the gate prints exactly that ("project index: USED — 0 repo index(es) (0
built, 0 from cache, 0 damaged) over 0 file(s)"). The `index=yes` and `index=no` arms return a
byte-identical TABLE 1 **for that reason alone**, so their identity proves nothing about the index
and is recorded here as a control that cannot fail rather than quoted as a cross-check.

**A population trap this lane paid a round to, recorded so the next reader does not:** the gate's
`populationFingerprint` (`incoming-gate.ts:3434`) includes `exts=${rep.admittedExts.join(",")}`, so
running `php,phpt,phtml` produces a DIFFERENT fingerprint string than the declaration's
`exts=php,phpt` **even though `phtml` holds 0 files in the corpus and the file set is identical** —
and clause 3 then reads "zero rulings over a 81613-edge residual". Measured: the 3-extension arm and
the 2-extension arm select the same 6,404 files and differ only in the string. **Run the arm the
declaration names.** `.phtml` is 0 of 6,404 on disk, so `php,phpt,phtml` is not a wider population,
only a different spelling.

## 2. Clause 1 — FAILS, and the reason is the fleet's

```
clause 1 FAIL — 81613 ambiguous/unresolved + 0 refuted claim(s) + 0 claim(s) no check can reach
               (ext? 0, bind? 0) — 30493 ambiguous + 51120 unresolved of 368267 edges
```

The composition is the **GATE's** scope (each edge against its OWN project), not the pooled corpus's
47,613 / 47,449 — that second number is about the CORPUS's name collisions and is printed beside it,
never summed with it.

## 3. Clause 3 — PASSES at the whole population, twice

```
clause 3 ok — 81613 declared ruling(s) cover 81613 of the 81613-edge residual
              over this run's population, each with a RUN FALSIFIER, over a run that did not DEGRADE
```

The partition, from `validation/m14/instruments/php/cause-rulings.json` (8 causes):

| cause class | edges |
|---|---:|
| `bareNameDeclaredNowhereMultiRepo` (≥2 repos, external evidence) | 15,366 |
| `bareNameDeclaredNowhereSingleRepo` (the honest remainder) | 9,481 |
| `qualifiedNameDeclaredNowhere` | 3,017 |
| `partOfPathNotClaimable` | 68 |
| `declaredButWithdrawn` (project declares it, production holds NULL) | 23,188 |
| `ambiguousBareName` (>1 declaration in project) | 30,255 |
| `ambiguousQualifiedName` | 218 |
| `ambiguousMemberTarget` | 20 |
| **TOTAL** | **81,613** |

`extFAIL` / `bindFAIL` / `causeFAIL` are **0/0/0** — clause 2 and clause 4 pass.

## 4. Clause 6 — FAILS, and it is a GAP IN THE CLAUSE rather than a missing ruling

```
clause 6 FAIL — 1 problem(s) over 14 syntactic kind(s) (12 answered, 2 declared not-expressible,
                0 REFUTED by grammar) — `contains` and `exports` are NOT ANSWERED FOR
```

**12 of the 14 kinds ARE answered**, each with a count that is its OWN residual, and the 12 sum to
**81,613 EXACTLY**. The census is DERIVED from TABLE 1 in the generator
(`script/m14/php-declaration.ts`, `meta.kindCensus`), not hand-authored, and it REFUSES to write a
census that does not close.

| kind | edges | residual |
|---|---:|---:|
| calls | 115,351 | 67,595 |
| uses | 157,036 | 7,459 |
| contains | 35,441 | **0** |
| imports | 28,519 | 4,081 |
| references | 10,375 | 1,248 |
| exports | 59 | **0** |
| extends | 3,174 | 254 |
| implements | 1,205 | 175 |
| overrides | 32 | 20 |
| instantiates | 15,261 | 691 |
| decorates | 0 | 0 |
| renders | 0 | 0 |
| mixes_in | 320 | 22 |
| part_of | 1,494 | 68 |
| **TOTAL** | **368,267** | **81,613 EXACT** |

### The two kinds the clause cannot accept, and why NOT ONE SPELLING IS HONEST

`contains` and `exports` are **PRODUCED by this analyzer** (35,441 and 59 edges) and hold **ZERO
residual**. Clause 6 asks a kind for a COUNT, and `rulingCount` (`incoming-gate.ts:3711`) reads
`n > 0 ? n : 0` — so a ruling stating the TRUE count 0 is indistinguishable from one stating none.
Three spellings were **measured by running the gate**, not reasoned about:

| spelling | measured result |
|---|---|
| `count` = the kind's EDGE total | clause 3 reads **449,880 of an 81,613 residual (5.51×)** and the `<` test **STILL PASSES** |
| `count: 0` + `expressibility: produced` | **REFUSED** — "declared PRODUCED with NO edge count — the html defect" |
| `count: 0` + `notExpressible` | `contains` **REFUTED by grammar** (`colon_block`/`match_block`/`switch_block` ⊃ `block`); `exports` survives only because php's 432 ids lack the substring `export` — **while php emits 59 `exports` edges**, so the claim is FALSE where the refuter cannot fire |

⇒ **NO HONEST SPELLING EXISTS**, so **NONE is filed**. A `notExpressible` that survives by absence of
a substring is the hollow pass this programme has produced five times, and naming it would be prose.

### AND THE CALLOUT: two partitions in one map DOUBLE-COUNT clause 3

`clause3Check` sums **every** population-matching ruling. Filing the 14 kind keys beside the 8 cause
keys makes `declaredRuled` read **163,226 against an 81,613 residual — 2.00× — and the `<` test
PASSES it.** Measured, not predicted. That is why the kind census lives in `meta.kindCensus` (a key
space clause 3 does not sum) with each kind's number being its own residual, and why the 8 cause
rulings stay where they were.

### The grammar refuter is DEAD CODE on every lane — measured

`clause6Check` is passed `rep.grammarVocabulary`, and **`grammarVocabulary` has ZERO assignment
sites** in the tree (`grep -rn 'grammarVocabulary:' src/ script/` finds only yaml's unrelated
compare block). So the refuter receives `undefined`, prints "grammar vocabulary UNREADABLE so the
refuter did not run", and **cannot refute anything on any lane**. Proven by plant: wiring it over
php's own 432 ids refutes **3 of the 4** not-expressible claims that would otherwise pass —
`contains`, `decorates`, `renders` (on `attributes`/`element`/`tag` substrings, which are markup and
array nodes, **not** constructs).

**The floor, stated as a number rather than a caveat:** substring matching can REFUTE "not
expressible"; it cannot PROVE one. A SURVIVES verdict is the ABSENCE of a candidate node in the
vocabulary — never a certificate that PHP cannot say it.

## 5. What is NOT claimed

- **Not a BOOM pass.** Clause 1 FAILS (81,613) and clause 6 FAILS (2 kinds). This page is the fresh
  measurement and the two named defects, not a closed lane.
- **The 2 blocked kinds are NOT priced by this lane.** Fixing them requires a clause-6 field for
  "produced with count zero" (an `incoming-gate.ts` change) or making the refuter's zero-vs-absent
  distinction reachable. Both are shared-file work, priced in §6.
- **The `--index` arm is not an index check** for php (§1).
- **`ofWhich` / `collRes`** are untouched by this round; containment was not modified.

## 6. What remains, and its price

| remaining | price |
|---|---|
| clause 6 for `contains`/`exports` | **One field in `incoming-gate.ts`** — clause 6 must distinguish "count stated as 0" from "no count". `rulingCount` returning `n > 0 ? n : 0` is the bug; a `count === 0` is a stated zero. Shared file, not this lane's to change. |
| the grammar refuter never running | **One assignment** — `grammarVocabulary` built from each lane's census and put on the `Report`. Until then every lane's `notExpressible` claim is unrefuted, php's included. Fleet-wide. |
| clause 1 / the 81,613 | the same bar every lane fails; priced by cause in §3, no new work landed here |
| clause 3 arithmetic can be loosened | the `declaredRuled < residual` test accepts a 2× overstatement (§4). A `<` that cannot bound its own numerator is a guard that fails OPEN. |

## Re-run every number here

```bash
export BB_CORPUS_ROOT=<corpus-root>/bb_tests/repositories

BB_DUMP_LIMIT=2000000 bun run script/m14/incoming-gate.ts php 'php,phpt' 0 --index --dump  # the arm
bun run validation/m14/fixtures/php/mutant-check.mts                                    # 30/30 caught
bun run script/m14/run-fixtures.ts --lang php                                           # 37 pass, 0 fail
```
