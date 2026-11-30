# CLOJURE-STATE — the lane's durable state, its rulings and its remaining work

Written 2026-11-29, at the end of the final review wave. **This page is the handoff**: everything a next reader needs is here or is
cited from here, and nothing that lives only in a chat transcript is treated as state.

- Analyzer: `src/ast/real-clojure-analyzer.ts` (the file's header carries the co-edit list)
- Docs: `docs/analyzers/clojure.md`
- Spec / rulings: `script/m14/spec/clojure-completeness.json` (CLJ-D1 … CLJ-D79)
- Declaration (what the completion gate reads): `validation/m14/instruments/clojure/incoming-declaration.json`
- **Arm of record** (2026-11-29): `validation/m14/measurements/clojure-gate-d76fix-2026-11-29.txt`
- **The arm before the last two fixes**: `validation/m14/measurements/clojure-gate-cap0-2026-11-29.txt`
- **Arm before this wave**: `validation/m14/measurements/clojure-gate-arm-A-baseline-2026-11-29.txt`

> **A citation repaired.** Several older proposals and one shared script comment cite
> `validation/m14/verification/CLOJURE-VERDICT-2026-10-20.md` §3.1/§4. **That file is not in this repository** — a dangling evidence
> pointer is the opposite of evidence — so every citation that could be repaired now points HERE (§4 carries the 768-row account and
> §1 the population correction). The dated proposals under `validation/m14/proposals/` are left as written: they are records of what
> was proposed on their own date, not current claims.

## 1. Where the lane stands

**THE OWNER'S SIX DONE CONDITIONS: 6 of 6 PASS** — `bun run script/m14/clojure/completion-conditions.ts` reads each one from a
committed artifact and prints the evidence that answered it (A implemented 11/11 · B whole population 646/646, one population string
across all 10 cause rulings · C the per-type buckets sum to the arm's TOTAL 43,413 · D 10/10 walls carry a count AND a falsifier ·
E fixtures 84/0 · F zero regex literals). `completion-gate.ts` answers the same six with the same code, and it cannot print ANY row
today because its positive control is pinned to the ruby lane's live declaration (`completion-gate.ts:656`) and that lane is
mid-flight; the gate is re-read at closure, and this instrument exists so a lane's verdict is not unreadable because of another lane.

| measure | value | instrument |
|---|---|---|
| applicable / implemented / excluded vocabulary | **11 / 11 / 3** (`decorates`, `mixes_in`, `part_of` ruled) | `coverage-block-gate.ts`, 0 block problems |
| fixtures | **84 pass / 0 fail** | `run-fixtures.ts --lang clojure` |
| mutants | **108 caught / 0 survived** | `mutate-analyzer.ts --lang clojure` |
| core-surface derivation | **655 derived + 70 extras = 725**, 0 MISSING / 0 UNDECLARED / 0 STALE | `m49/verify-clj-core-list.ts` |
| regex in the analyzer | **0** | `script/m14/no-regex-gate.sh`, `validation/m12/results/regex-census.json` (regenerated from HEAD) — **this wave's own defect, caught by the census: the CLJ-D70 class table shipped 3 literals** (`/^.*\./` twice, `/[A-Z]/` once). `completion-gate`'s condition F fails on ONE, so they became `lastSegmentOf` / `startsUppercase` scans, and the field-marker lookahead in the dot form became `stripFieldMarker`. Equivalence proven by population, not by reading: the class-import census still reports 470 rows / 333 classes |
| arm: edges | **43,413** | `incoming-gate.ts` (whole population, below) |
| arm: resolved / external / ambiguous / unresolved | **30,227 / 9,886 / 770 / 2,530** (the five classes sum to 43,413; `amb(kind)` 121 is a SUBCOUNT of the 770, carried beside it and never added) | same |
| arm: ambiguous + unresolved | **3,300** (was **5,388** at the same population before this wave; 3,280 before the last two fixes) | same |
| arm: `extFAIL` / `bindFAIL` / `causeFAIL` | **0 / 0 / 0** | same |
| arm: rows the project CONFIRMS as external | **8,051** | same |
| arm: rows spelled as local bindings (`bindOK`) | **983** | same |
| emission F5 (lane's own oracles, 10 of 11 labels) | clojure 15,034/15,098 covered (64 MISSING, 50 unexplained) · clj-kondo 13,620/13,753 (133 / 124) | `tmp/clj-full-f5.ts` |

**Population (every number above):** 646 admitted files in 3 repositories (`clj-kondo` 503 · `clojure` 142 · `nvim-treesitter` 1),
extensions `.clj,.cljs,.cljc,.edn` (the router's set), 0 over the 1 MiB cap, 0 parse failures, over the **default corpus root**
`bb_tests/repositories` — the root the checkout carries. `.edn` files emit nothing by contract (CLJ-EX3).

```
BB_CORPUS_ROOT=/home/ishaq2321/bb_tests/repositories \
  npx tsx script/m14/incoming-gate.ts clojure clj,cljs,cljc,edn 646
```

## 2. What this wave changed (analyzer), each with its measured effect

| ruling | change | measured effect on the arm |
|---|---|---|
| CLJ-D61 | `overrides` both ends re-spelled as the language's member identity `<qualifier>/<method>` | 86 unresolved → resolved; `overrides` 140/144 resolved |
| CLJ-IN1b | `exports` target is the exported **identity** (`ns/name`), not the leaf | ambiguous 69 → 96-of-4,585 (remainder = one namespace name declared by several files) |
| CLJ-IN1b (qualifiedName) | a name that already carries its namespace is not re-qualified (`:ns/kw` no longer `ns/:ns/kw`) | double-qualified identities removed |
| CLJ-D62 | an impl of a **foreign** type is qualified by the type's written name, not by this file's namespace | truthful member identities; `contains`/`overrides` agree |
| CLJ-D63 | a `reify`'s arity overloads are not redefinitions | 8 fabricated `overrides` → 0 |
| CLJ-D64/D69 | namespace-level = the symbol's OWN namespace; exports deduped by (ns, name, kind) | a two-`ns` file exports both namespaces' names |
| CLJ-D65 | `isPublishableName` accepts `#` inside a name (only a LEADING reader marker is refused) | the legal var `f2:+><->!#%&*|b` is published |
| CLJ-D66 | the override join takes the protocol that **declares the method** | real overrides restored (cljs reader types) |
| CLJ-D67 | a spec qualified by ANOTHER namespace annotates that namespace's var — not this file's entity | 2 foreign exports removed |
| CLJ-D68 | a nameless `(deftest)` publishes nothing | placeholder export removed |
| CLJ-D70 | class identity: the file's `:import` table + a closed `java.lang` list | `instantiates` 469 → 26 unresolved; `extends` 25 → 10; `implements` 49 → 2 |
| CLJ-D71 | `Class/member` (no dot) is a static member access when the prefix is not an alias | 350 dangling `calls` → 0 |
| CLJ-D72 | `(map->Rec …)` is an `instantiates`, not a dangling call | 44 rows |
| CLJ-D73 | a call to a LOCAL binding is the family's binding spelling + `localBinding` | 980 rows into `bindOK`; `calls` ambiguous 690 → 242 |
| CLJ-D74 | `(. target (method args))` member lists are `uses`, not `calls` | ~90 dangling calls removed |
| CLJ-D75 | a `(declare x)` the file also defines is ONE declaration | the `declare`+`defn` ambiguity class removed |
| CLJ-D76 | `is` operators (`thrown?`, `thrown-with-msg?`, `thrown-with-cause-msg?`, `fails-with-cause?`) are not calls | 315 fabricated calls → 0 |
| CLJ-D77 | `gen-class :annotations` is data | 12 fabricated calls → 0 |
| CLJ-D78 | the interop wall: the bucket-3 cause channel was implemented, measured (2,314/2,314 REFUTED) and **withdrawn** | see §3 |
| CLJ-D79 | `defmulti` is a defining head in the core-surface derivation | `print-dup`, `print-method` added; 40 dangling calls → 0 |
| CLJ-D76 (2nd half) | the operator head was skipped with `continue`, so the whole form left the walk and the exception body's real call was LOST. Head skipped, arguments walked | **+109 real edges** (calls +45 · uses +22 · contains +41): 66 resolve · 20 residual (named) · 20 extOK · 3 bindings |
| CLJ-D80 | cross-file protocol overrides through the file's alias/refer/import tables — built, measured, **withdrawn** | `overrides 144 → 386`: +10 resolved, +73 extOK, **+159 unresolved** (third-party protocol namespaces). 10 bought with 159 |
| CLJ-D81 | class-grain `:import` edges — **ruled out** with the population priced (`clojure/class-import-census.ts`) | 470 class rows = 406 language-root (free) · **6 project-declared** · 58 third-party (added residual) |

## 3. The wall — stated, measured, and NOT laundered

**77 % of the remaining residual is one class**: `uses` rows naming Java MEMBER names (`append`, `getName`, `charAt`, …). For the
instance interop spellings the receiver's class is not written in the source, so a per-file analyzer cannot name it. The static
spellings DO write the class, and those class edges verify (`extOK`).

**Bucket 3 (`metadata.baseBeyondRunScope`) was tried and withdrawn on measurement.** Its property 3 requires
`targetOwner(target) === base` (`script/m14/incoming-rule.ts:1234` — "everything before the final dot"), and a Clojure interop target
is a bare member or a bare class, so **all 2,314 declared causes were refuted** (`causeFAIL 2,314`, clause 4 FAIL). The emission was
removed rather than tuned; the ruling is recorded in the analyzer (CLJ-D78) so the next reader knows the contract before trying.

**The rest of the residual, by type, each with its cause:**

| type | residual | cause |
|---|---|---|
| `calls` | 243 ambiguous | one name genuinely declared in two namespaces (often the SAME namespace name declared by several corpus files) |
| `calls` | 181 unresolved | names no project declaration carries: clj-kondo's own test helpers, `corpus/` dialect fixtures, protocol fns called through an unresolved alias |
| `uses` | 2,295 unresolved + 278 ambiguous + 50 amb(kind) | the interop wall above |
| `exports` | 96 ambiguous | the implicit `user` namespace and one namespace name declared by several files |
| `imports` / `references` | 58 / 105 | corpus fixtures requiring namespaces nobody declares (`foo`, `bar`, `corpus.cljc.test-cljc`) |
| `extends` / `implements` / `instantiates` | 10 / 2 / 26 | out-of-project JVM classes (`org.objectweb.asm.*`, `jsr166y.*`) and cljs protocols (`IPrintWithWriter`) |
| `overrides` | 4 | a redefinition whose name is declared in two namespaces |

## 4. The join — the qualified-name channel (asked often, so the answer is here)

The analyzer publishes every symbol's `qualifiedName` (`<scope>/<name>`), and every qualified target it emits — `exports`,
`overrides`, `implements`, `extends`, `calls` through an alias, `references` — is spelled in that key space, so production's
project-scoped qualified lookup binds it exactly. The **bare-name** case is the one the count model decides (a name declared exactly
once in the project), and the lane removes ambiguity where it *can* be removed per file: an in-file declaration is never published as
an ambiguous bare name where the file's own namespace can qualify it (CLJ-D73's binding spelling and the `:refer` post-pass), and
`exports`/`overrides` name identities rather than leaves.

The lane's own probe for this channel (`validation/m14/fixtures/clojure/clojure-project-index-probe.ts`) measured **1 of 768** rows as
answerable by the declaration spec *alone*; the 767 are: 119 declarations the spec does not carry, 469 real project-level ambiguity,
106 non-bare targets, 73 files with no namespace. Those numbers are the probe's and they are unchanged by this wave; the channel's
value is that **the targets the analyzer publishes are now in its key space**, which is what makes the qualified lookup bind them.

## 5. Scripts — what each instrument is, and the state of each

| instrument | what it does | state |
|---|---|---|
| `script/m14/incoming-gate.ts` (shared) | the arbiter's closure per type | runs; arm recorded |
| `script/m14/clojure-census.ts` | the 14-value absolute census | runs (`bun`); JSON committed |
| `script/m14/clojure-wall-census.ts` | non-resolved rows classified by the analyzer's own metadata | runs (`bun`); JSON committed |
| `script/m14/clojure-declaration.ts` | generates the declaration from the arm + wall census | runs (`bun`); refuses on a closure that does not add up |
| `script/m14/clojure-declaration.ts`'s inputs | arm + census populations | now the SAME 646-file set (the generator cross-checks) |
| `script/m49/verify-clj-core-list.ts` | re-derives the clojure.core surface and fails in both directions | PASS (655+70) |
| `script/m14/tmp/clj-full-f5.ts` | the lane's own two-direction emission F5, **ten labels** | runs; wired to the lane's oracles |
| `script/m14/clojure-truth.ts` | the lane's truth oracle (calls/uses/contains/imports/exports/overrides/instantiates/type-relations/references) | mirrors the analyzer's rules |
| `script/m14/clojure/resolution-census.ts` | the residual classified by TARGET SHAPE (interop / ns-call / class / binding / synthetic) | new; runs |
| `script/m14/clojure/bare-class-census.ts` | the bare capitalised class targets and whether their file imports them | new; the evidence for CLJ-D70's closed list |
| `script/m14/run-fixtures.ts` | the fixture battery | 82/82 |
| `script/m14/mutate-analyzer.ts` | the mutation battery | clojure mutants all caught (see §6) |
| `script/m14/clojure/class-import-census.ts` | **new** — the class-grain `:import` population (470 rows: 406 language-root · 6 project-declared · 58 third-party) with each class's destination | CLJ-D81's evidence |
| `script/m14/clojure-cell.ts` | generates the lane's cell (arm + before-arm + census) | **fixed**: its default inputs pointed at a previous session's run logs that are not in the repository; they are now the two COMMITTED arms, and the optional join-column artifact reads as `null` instead of aborting |
| `script/m14/clojure-{declaration,edn-data-rule,extended-types-census,grammar-binding-probe,join-discriminating-column,name-hygiene,oracle-contract,overrides-probe,publication-gap,remedy-census,renders-mutation,type-construct-census,unresolved-census,wall-census,whole-inventory-census}.ts` | the lane's per-question instruments | each documents its own population; the counts they carry are from the populations they name, and where they still cite the farm root they say so |
| `script/m14/clojure-ontology-census.ts` | **RETIRED (deleted 2026-11-29)** — it resolved `<corpus-root>/backbencher-brain/src/ast/pool-worker.ts`, a literal placeholder that exists nowhere, so it could not run at all; its job is done by `script/m14/clojure-census.ts` (all 14 values, whole population, the grammar's own inventory) and `script/m14/clojure/ontology-census.ts`. A broken instrument that duplicates a working one is noise, and its numbers were unreachable. |

**A note on how the lane's scripts run.** The lane's instruments use `import.meta.dir`, which is Bun-only: run them with `bun run`, not `npx tsx` (the fleet's own chain already does for the ones it calls). A script invoked under `npx tsx` fails with `paths[0] must be of type string` before it measures anything — that is a runtime mismatch, not a finding.

**A note on the corpus root.** The lane's older instruments default to `$PWD/.corpus` (a symlink farm that is not in this checkout).
The arm, the census, the declaration and this page use the **default root** so that every number here can be re-walked by a reader.
An instrument still defaulting to the farm root is not wrong — it is measuring a population a reader may not have, which is why the
arm files name their root.

## 6. What remains (the honest list)

0. **CLOSED 2026-11-29** (kept here so the list is not shorter than the work): the cross-file protocol override
   (CLJ-D80 — measured and withdrawn) and the class-grain import edge (CLJ-D81 — priced and ruled), the CLJ-D76
   over-suppression (109 real edges recovered), two SURVIVING mutants (a symbol-loss defect no fixture could see, and
   a mutant whose filter still named a pre-CLJ-D70 spelling), and six mutants for rules that shipped with none.

1. **The interop wall** (§3): 2,623 `uses` rows. Not fixable per file; the fleet's instrument cannot spell it (§3). A project-index
   arm could bind a receiver's type through the caller's declarations — that is an INDEX-ARM experiment, priced as such, not a lane fix.
2. **Out-of-project heritage/ctor classes** (38 rows): a `packageScope` claim would need the manifest to declare `org.objectweb.asm`
   and `jsr166y`; the projects do not.
3. **The `references` oracle drift** (declared in `tmp/clj-full-f5.ts`): the truth derives the class a member head writes, the analyzer
   publishes the package an `(:import (java.io …))` names. Both are true; the comparator cannot say so. Closing it means making the
   truth read the analyzer's import table the same way — a truth change, not an analyzer change.
4. **Lambda-name attribution** in the F5 comparison (a call inside nested anonymous fns is attributed to a different generated name by
   the truth than by the analyzer) — 60-ish rows on `clojure`.
5. **`are`-style macro operands**: `clojure.test/are` expands its template per row; the reference resolves only when the `:refer` is
   read before the use (the positional refer table does that) — the remaining rows are the `not-in-file` case.

## 6b. THE CORRECTNESS ARM (2026-11-29, after the owner refused the first DONE)

**Resolution was never the question the owner asked**, and the incoming gate says so in its own header.
Two instruments now measure whether a resolved row points at the RIGHT declaration, both over the same
646-file population:

| instrument | question | first measurement | now |
|---|---|---|---|
| `script/m14/clojure/false-resolution-census.ts` | is the binding POSSIBLE in the file's own scope? | **1,325** wrong-bound | **485** (calls 447 · implements 1 · references 37) |
| `script/m14/clojure/edge-truth-audit.ts` | does each row's own claim hold? | 703 (235 after the audit's own false positives were removed) | **1** (+383 undecidable per file, reported and not charged) |

`script/m14/clojure/correctness-ratchet.ts` turns both into a GATE: down is a pass, equal is a pass,
UP fails with the class named, and `--update` is the only way to move the baseline. **Its teeth were
verified** — a baseline planted at 400 against a measured 485 made the gate exit 1 with
`wrong-bound rows 485 (baseline 400, UP 85)`, and the real baseline was then restored.

Fourteen rules came out of it (CLJ-D82 … CLJ-D97), each with a fixture in both directions and a mutant:
qualified defining macros, `import-vars`, nested destructuring, method-impl params + `are`, class-qualified
static member reads, the owner channel's refusal for an unwritten receiver, keyword spec keys vs exports,
`:refer-clojure :exclude/:only/:rename`, cljs.core protocols, Clojure's default imports, referred protocols,
prefix-list refers, the `nil` type as an edge source, duplicate rows, foreign override sources and heritage
source identities. The full account with every number is
`validation/m14/verification/CLOJURE-DEEP-REVIEW-2026-11-29.md`.

**The arm moved DOWN and that is the record**: 43,589 edges · 30,083 resolved · 8,413 extOK · 1,044
bindOK · 470 ambiguous · 2,768 unresolved. 608 rows the name model had bound to a stranger are now
honest NULLs (2,577 member reads the owner channel refuses, 347 that became verified-external because
they now name their class, 61 binding-spelled).

**Parity** (`script/m14/clojure/parity.ts`, which replaces the F5 harness that stopped finishing):
clojure calls 97.90 % · uses 87.47 % · contains 97.04 % · instantiates 96.96 % · types 87.43 % ·
exports 99.96 % · overrides 100 % · imports 100 %; clj-kondo calls 96.84 % · uses 92.51 % · contains
99.57 % · instantiates 96.40 % · types 77.87 % · exports 99.91 % · overrides 100 % · imports 100 %.
The residual is named per label in the instrument's own samples, and the truth's two lags (cljs.core
dialect, `(s/defrecord …)` at 3 sites) are declared in its source rather than absorbed.

**Three questions closed without a change, each with its evidence:**
- *Out-of-project class targets* (extends/implements/instantiates residual) are already dispositioned by
  the declaration's `java-jvm-interop` (4,570) and `library-dependency` (6,658) causes, each with a count
  and a falsifier — no new claim is invented for them.
- *Duplicate symbols* (`inline_def.clj` publishes five `foo`): the model is ONE SYMBOL PER DECLARATION
  (ids carry the line), and `contains`/`exports` dedupe to one row (CLJ-D33/D69) — the decision is stated
  rather than the rows collapsed.
- *`references slingshot -> log`* is CORRECT: the file has three `ns` forms and the require is under the
  third. The audit reports 0 unattributed sources; the census's `references` residue is a corpus fixture
  requiring a namespace nobody declares.

## 7. DONE — the lane's verdict, and what it does NOT claim

The lane is **DONE** on the owner's six conditions (§1), and the resolution residual is **stated, counted and ruled** rather than
silenced. What DONE does not claim, in the fleet's own words: a PASS is a statement about THIS population, THIS analyzer digest and
resolution only — it does not say the edges point at the RIGHT declaration, which is the differential's question, and it does not
promise the 2,623 `uses` rows the interop wall accounts for.

**The lane's own DONE test, and how a reader reproduces it:**

```
BB_CORPUS_ROOT=/home/ishaq2321/bb_tests/repositories \
  bun run script/m14/clojure/completion-conditions.ts     # 6/6, one line per condition with its evidence
BB_CORPUS_ROOT=/home/ishaq2321/bb_tests/repositories \
  npx tsx script/m14/incoming-gate.ts clojure clj,cljs,cljc,edn 646   # the arm of record
npx tsx script/m14/run-fixtures.ts --lang clojure          # 84 / 0
BB_CORPUS_ROOT=/home/ishaq2321/bb_tests/repositories \
  bun run script/m14/mutate-analyzer.ts --lang clojure     # 108 caught / 0 survived
bun run script/m14/coverage-block-gate.ts                  # clojure 11 / 11 / 3, 0 problems
BB_CORPUS_ROOT=/home/ishaq2321/bb_tests/repositories \
  bun run script/m14/clojure-oracle-contract.ts            # imports/exports/overrides 100 % of analyzer rows
```

## 8. Falsifiers — what would prove this page wrong

- Any `extFAIL`, `bindFAIL` or `causeFAIL` row in an arm over this population: a claim the project REFUTES is charged to the lane.
- A `uses` row carrying `baseBeyondRunScope`: the emission was withdrawn; one appearing again is a regression of CLJ-D78.
- A fixture that fails, or a mutant that survives (`mutate-analyzer.ts`).
- `m49/verify-clj-core-list.ts` reporting MISSING/UNDECLARED/STALE-EXTRA: the core surface has drifted from the language.
- A coverage-gate block problem for `clojure`, or `renders` losing its counted-zero evidence.
- A number on this page that the committed arm/census artifacts do not contain.
