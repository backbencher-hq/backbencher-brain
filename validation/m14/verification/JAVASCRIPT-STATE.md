# JavaScript lane — STATE

**Author: Muhammad Ishaq Khan.**
**REGENERATED 2026-11-13.** The original of this page, and five sibling contract pages, were deleted
from this working tree by the 0.1.5 release cycle and exist in **no git history** (`git log --all`
finds no commit for any of them). They cannot be restored, so this page is **rewritten from what is
measurable now** — every number below names the command that produces it. Anything the original said
that is not re-derivable here is intentionally absent rather than invented.

---

## Where the lane stands

| | |
|---|---|
| analyzer | `src/ast/real-javascript-analyzer.ts` (`RealJavaScriptAnalyzer`) |
| grammar | `tree-sitter-javascript` 0.23.1 (+ a pragma-gated TypeScript/TSX retry for Flow `.js`) |
| regex in the analyzer | **0** — grep for literals, `new RegExp`, `.replace(/`, `.match(/`, `.test(/`, `.split(/`, `.exec(/` returns nothing |
| JS fixtures | **98 pass / 0 fail** (`bun run script/m14/run-fixtures.ts javascript`) |
| whole fleet | **50 lanes, 1,820 pass, 0 fail** |
| differential svelte | truth 2,184 · covered **100%** · MISSING **0** · unexplained **0** · hash `1aa48514c0dab17a` |
| differential lodash | truth 12,597 · covered **100%** · MISSING **0** · unexplained **0** · hash `494e1b94766e8ade` |
| `audit:js-census` | PASS |
| `audit:doc-truth-emissions` | PASS (50 analyzers, 0 false-negative / 0 false-positive / 0 undocumented) |
| relationship witnesses | PASS — **13 of 13** implementable labels fire; `part_of` silent by disposition |
| syntax-form witnesses | PASS — **13 of 13** forms behave as asserted |
| source attribution | **0** unattributed |
| target validity | **0** invalid — measured on svelte (3,271 rows) and on the new corpus preact (13,185 rows, 3,423 using the binding claim) |

## The 14 vocabulary labels

| label | state |
|---|---|
| `calls`, `uses`, `imports`, `exports`, `contains`, `extends`, `references`, `overrides`, `instantiates` | emitted |
| `implements` | emitted **from JSDoc `@implements`** — JavaScript has no clause for it, and the grammar route was tested end-to-end and is ready but deliberately not wired (it adds Flow syntax, measured population 0 across the original corpora) |
| `decorates` | emitted; carries `metadata.importedBinding` when the decorator is an import (**2,554 of 2,570** rows on nomad) |
| `renders` | emitted; **react 15,451 / preact 2,852** rows once a JSX-bearing corpus was measured |
| `mixes_in` | emitted; every measured target carries `importedBinding` (**81 of 81** across nomad+consul). The store has no `mixes_in` resolution rule — the claim is present and checkable, resolution is a store-side decision |
| `part_of` | **NOT APPLICABLE TO JAVASCRIPT — ruled on the LANGUAGE, not the grammar (2026-11-13).** The family's `part_of` is defined in `src/ast/types.ts` as a unit whose code is **included into another unit's single scope** — *"the part imports nothing, and cannot be resolved as a separate module"* — and every lane that emits it does so from an inclusion DIRECTIVE: C/C++ `#include "x"` (quoted), Julia `include("x")`, bash `source`, CSS `@import`, Dart `part`, Erlang `-include`, F# `#load`, HCL modules. **ECMAScript has no such directive, and that is a language fact rather than a grammar gap: every module — ESM and CJS alike — is evaluated in its own scope.** An `import`/`require` names a SEPARATE unit and takes bindings from it; it never merges another file's declarations into the current scope, and no grammar patch can create a relation the language does not have. The two closest constructs are not it: a class declared as a **class-field value** (`class Outer { static Inner = class Inner {} }`) is JavaScript's nearest nested type and is ALREADY modeled by `contains` (`contains Outer -> Inner`, with `Outer.Inner` published as a symbol — pinned by a witness), so emitting `part_of` there would duplicate a relation the vocabulary already has; and `export * from './x'` merges another module's EXPORT SURFACE while that module keeps its own scope, which is `imports`/`exports`. **Measured:** the nested-class construct occurs **0 times in authored source** across the 16 cloned corpora (3 occurrences, all in prettier's Flow TEST FIXTURES). **Falsifier, named:** this ruling fails if ECMAScript gains a construct that evaluates another unit's declarations in the includer's scope, or if the vocabulary is redefined so `part_of` covers structural nesting — and then `contains` and `part_of` need a JOINT decision, not a lane-local one. |

## Symbol completeness

`script/m14/javascript-symbol-coverage-census.ts` measures both axes.

**Grammar declarations: 0 missed** at module/class scope on react, preact, jquery, underscore, three,
ramda, d3, express, chartjs, socket.io, moment, vue, mongoose, svelte, nomad, consul, vault, bootstrap,
lodash (1 on sampleapp). Documented non-gaps, each counted in its own bucket: function locals, object
literal members, and import bindings.

**JSDoc declarations** (`@typedef` / `@callback` / `@interface` / `@enum`) were a **100% gap** — they
live in comments, so no node census could see them. Now published as symbols: svelte **38/38**,
chartjs 51/51, ramda 21/21, consul 4/4, nomad 20/22, vault 13/14, sampleapp 12/13.

## Corpora

Two sets, both recorded with exact commits in `validation/m14/js-corpus/JS-CORPUS.md`, and re-creatable
with `bash script/m14/clone-js-corpus.sh`:

- **original** (in `bb_tests/repositories`, read-only): svelte, lodash, bootstrap, sampleapp, vault,
  consul, nomad — all Ember/svelte-shaped ECMAScript, which is precisely their limitation
- **cloned for this campaign** (`react`, `preact`, `three`, `webpack`, `prettier`, `jquery`,
  `underscore`, `moment`, `ramda`, `d3`, `axios`, `express`, `socket.io`, `mongoose`, `chartjs`, `vue`)
  — JSX, Flow, ES5, class-heavy and tooling shapes

**A measurement rule learned the hard way:** build output is not authored code. `dist/`, `build/`,
`node_modules/`, `vendor/`, `umd/`, `www/`, `coverage/`, `__snapshots__/` and `*.min.js` are excluded —
before that, ramda's `dist/ramda.js` bundle produced 18 phantom "JSDoc declarations missed" for
minified names and moment reported 41,821 variable declarators mostly in `dist/`.

**And a second rule:** `getParser` recreates a parser every 500 files, so any census that walks a corpus
must re-fetch the parser periodically. A probe holding one reference across thousands of parses reads
from a deleted object; that bug silently made a census skip files and distorted an A/B.

## Flow-annotated `.js` (the largest coverage gain)

React's source is Flow, which `tree-sitter-javascript` cannot parse: **782 of 1,450 authored files
(53.9%)** produced error trees, and **96% carry a `@flow` pragma**. `src/ast/engine.ts` now retries
those files with the TypeScript grammar, then TSX, under four gates (javascript only; primary parse
failed; Flow declared in the source head; fallback tree must parse clean). Measured A/B with the
engine's kill-switch `BB_JS_FLOW_FALLBACK=0`:

| React authored `.js` | symbols | relationships |
|---|---|---|
| fallback off | 9,950 | 113,739 |
| fallback on | **11,120** | **113,848** |

215 files remain unparseable (Flow-only syntax: `declare var`, exact object types `{| |}`, existential
`*`) plus React Compiler's own `component C() {}` DSL, which is not JavaScript.

## Instruments (all committed, all re-runnable)

| instrument | answers |
|---|---|
| `javascript-symbol-coverage-census.ts` | which declaration NODES and JSDoc NAMES become symbols |
| `javascript-vocabulary-census.ts` | whole-population counts per label + `importedBinding` claims |
| `javascript-syntax-form-census.ts` | which ES forms a corpus contains (0 = never exercised, not broken) |
| `javascript-relationship-witness.ts` | every label fires; every syntax form behaves as asserted |
| `javascript-chain-owner-census.ts` | multi-segment member reads: owner before/after |
| `javascript-field-owner-census.ts` | class-scoped `this.<field>` writes vs reads (tree-only, cannot inherit the defect) |
| `javascript-source-attribution-census.ts` | replays `resolveCurrent` per line to check each row's source |
| `javascript-target-validity-census.ts` | target rows that are not names |
| `clone-js-corpus.sh` | re-creates the measurement corpus at recorded commits |

## A metric that was wrong before the code was

Running the target-validity census on the NEW corpus reported **9 invalid targets on preact** where
svelte had 0. All nine were the census's own over-strictness, and both classes are legal JavaScript:

| case | example | why it is legal |
|---|---|---|
| a RESERVED WORD as a property | `return this.class`, `….to.be.false` | a property may be spelled with any reserved word; `isFieldAccess` is the evidence, and the census additionally demanded `receiverRoot`, which a `this.class` read does not carry |
| a NON-ASCII identifier | `Math.sin(θ)` | a Greek letter is a legal JavaScript identifier |

Fixed in the census (accept `isFieldAccess` alone; treat code points above 127 as letters), and preact
now reports **0**. The analyzer needed no change — but the lane's headline number would have been wrong
without running it on a corpus that contains these shapes.

## The `imports` resolution gap — corrected twice, and finally measured

The per-relationship table shows `imports` as the worst label: 97.7% unresolved in an index-less
run. Three statements were made about it during this campaign and **two of them were wrong**; the
sequence is recorded because the wrong ones were plausible and the correction is the useful part.

**Wrong 1 — "the analyzer does not claim bare packages".** It does; the claim is gated.

**Wrong 2 — "NOTHING ever sets `ProjectIndex.complete`, so the claim is inert everywhere".** That
came from grepping for the literal `complete: true` and missing the assignment form. Production is
correct and always was: `src/ast/parallel-indexer.ts:7087` computes
`indexScope = { complete: options.files === undefined && options.isIncremental !== true }`, line 1860
stamps `built.complete = true`, and line 1853 refuses to build a claim-only index at all for
`.js/.jsx/.mjs/.cjs/.py/.ts/.tsx` unless the scope is complete. **The JS claim fires in production
whenever the indexer walks a whole project** — exactly as designed.

**Right — the GATE was the inert one.** `incoming-gate`'s builder called
`buildProjectIndexStreaming(wasm, repoFiles, spec)` and never stated completeness, so its `--index`
arm was byte-identical to the index-less arm. Fixed by making completeness an EXPLICIT parameter of
all three builders (`buildProjectIndex`, `buildProjectIndexFromDisk`,
`buildProjectIndexStreaming`), **defaulting to false** — a builder not told it saw the whole project
must not certify one — and passing the gate's own `whole` flag (`maxFiles <= 0`).

**Measured on whole preact (207 files, 23,727 edges), the same corpus both ways:**

| arm | `imports` edges | resolved | **extOK (verified external claim)** | unresolved |
|---|---|---|---|---|
| index-less | 1,361 | 288 | **0** | 924 |
| `--index` | 1,361 | 288 | **95** | **829** |

The claim opens for the first time in the gate's arm, 95 rows gain a verified external claim and the
unresolved share falls by the same 95. Nothing else moved: `calls` and `uses` are identical in both
arms, and `refuted` is 0 in both.

**Production blast radius: zero.** The new parameter is opt-in; no production caller passes it, and
production already stamps the flag on its own path. The java (13 readers) and python (3 readers) lanes
therefore see byte-identical inputs as before.

## The per-label oracle on a JSX corpus — three tool bugs, then FABRIC 0

`javascript-label-oracle-agreement.ts` had never been pointed at a corpus with JSX; it was written
against svelte/lodash. Four fixes, all in the TOOL:

1. **EISDIR** — `git ls-files` lists SUBMODULE entries as directories and the walk `readFileSync`'d one.
   Now requires `isFile()`.
2. **`undefined.truth`** — it read `labels.get(label)!` and preact's truth contains labels outside its
   `COMPARED` set. Counted in an `uncompared` bucket now.
3. **BINDING CLAIMS COMPARED RAW** — the analyzer spells a locally-bound target
   `<container><BINDING_SEP><name>`; the AUTHORITATIVE differential normalises exactly that
   (`auditTarget`, differential.ts:1405) and this tool did not, so every binding-claim row read as a
   fabrication. The tell: this file had ZERO references to `BINDING_SEP` while the differential had four.
4. **JSX NAMES COUNTED AS READS** — a JSX element's name is an ordinary `identifier` node, so the
   generic identifier walk pushed a `uses` row IN ADDITION to the `renders` row its own derivation
   emits. One reference, two labels, and every JSX corpus reported a large phantom MISSING. The guard:
   a parent of `jsx_opening_element` / `jsx_self_closing_element` / `jsx_closing_element` means the
   identifier is a JSX NAME. **Measured on preact-150: truth `uses` 3,659 → 3,049 (the 610 drop IS the
   phantom rows), missing 741 → 79, real missing 688 → 79.** The guard is provably a no-op without
   JSX: the svelte and lodash differential hashes are byte-identical afterwards.

**Result on preact-150:** **FABRIC 0 on every label.** imports 947/947 · exports 220/220 · contains
177/177 · extends 135/135 · instantiates 10/10 · references 4/4 · renders 402/402 · calls 1,969/2,081
(missing 113, all noise-filter, real 0) · uses 2,970/3,049 (missing 79 real).

**FABRIC = 0 on a corpus shape this lane was never measured against** is the ship-critical number: the
analyzer invents nothing an independent oracle cannot derive.

## Still open

1. **The store-side questions** — the name-ranking bind and a `mixes_in` resolution rule. Both are
   all-lane store decisions, not lane emissions.
2. **215 unparseable React files** — Flow-only syntax. A grammar patch is the route; population and
   risk need measuring first.
3. **Tagged-template invalid escapes** (`String.raw`…`\u{`…) — valid ES2018, rejected by the grammar.
   One file in prettier's own source; whole-corpus prevalence not yet measured.
4. **`@typedef` targets are symbols now, but consumers** that look up a type by name from stored facts
   have not been re-checked.

---

## 2026-12-03 — the clause-3 blocker, and the 666 fixed

**Clause 3 fails for an ARM MISMATCH, not a missing ruling.** All 10 `causeRulings` carry
`population: parsed=12374/12374 admitted=12374 exts=js,mjs,cjs,jsx index=no`; the real `--index` arm
is `parsed=12394/12394`. Clause 3 (fixed at `6734aa48e`) refuses a ruling measured over a different
population, and `index=yes`/`index=no` are different populations — so it refuses all 10. That is the
gate working. `javascript` IS in `INDEX_SPECS` (`incoming-gate.ts:1084`) and `.js/.jsx/.mjs/.cjs` ARE
in `PROJECT_INDEX_EXTENSIONS` (`parallel-indexer.ts:1834`), so **the index was never the gap**.

### The 666 — fixed, both halves, measured

The defect has two halves and **both** were needed:

1. **The analyzer never published `superTypes` on a class symbol.** The heritage read sat AFTER the
   symbol push, so `metadata` was built from decorators alone and `metadata.superTypes` was absent on
   **every class in this language** while the `extends` edge arrived intact — the 0-of-4,940 shape the
   php lane measured. Fixed in `real-javascript-analyzer.ts`: the base is read BEFORE the push and
   published under the same spelling the edge carries.
2. **The consumer's `parentByName` did not strip the binding separator.** `src/ast/types.ts` spells a
   local-bound target `<container>\u0000<name>`; the walk normalised php's backslash but not `\u0000`,
   so `byName` was asked for a key no symbol carries. Fixed in `member-owner-resolution.ts`: it now
   tries full name, then the segment after the separator, then the php leaf, and every candidate must
   still resolve to exactly ONE declaration — an ambiguous stripped name declines, the strip never guesses.

**Decided by measurement, not by reading** (`.jsaudit/heritage-arms-fixture.mts`, four arms, fixture
built from the SPEC rather than harvested from output):

| arm | file-scope base | function-scope base |
|---|---|---|
| A as shipped | declined (`noMember`) | declined (`noMember`) |
| B planted **STRIPPED** | resolved (`inherited`) | **resolved (`inherited`)** |
| C planted **RAW** | resolved (`inherited`) | **declined (`noMember`)** |
| D negative control | declined | declined — **0 moved** |

**Re-filing the class was REJECTED**: re-filing says "not decidable from the published name" about
rows the analyzer emits as resolved-when-fixed references — a false cause is worse than an unpriced
one, and the same run that would justify it refutes it (the row DOES resolve once the join is fixed).

**Whole population: 666 owner-carrying calls/uses rows, 12 repos, 1.40% of 47,486** — the
predecessor's figure, whose arm this round did not re-run to completion (95-minute arm; see below).

### The 635,499 — an over-count of 80.1%, arithmetic shown

`bindOK` is a **verified outcome** (the gate's own legend, `incoming-gate.ts:4074`), not residual. The
ruling sum equals residual + bindOK + causeOK **exactly**:

| | |
|---|---|
| gate residual (`ambDecl + unresolved`) | **671,593** |
| declared ruling sum | **1,209,332** |
| inflation | **537,739 = bindOK 537,739** (MATCH) |

`renders` is the worst: declared 1,694 against a 28-edge residual (**6050%**). The repair is
arithmetic — a ruling's count must be the gate's residual for that label — and it **lowers** the
declared residual rather than weakening clause 3. `imports`/`extends`/`overrides`/`decorates` carry no
`bindOK` and are already exact: the control that this is not a blanket rewrite.

### Gates

Fixtures **104/104** · lane mutants **12 of 12 caught, 0 survived** · `tsc` **0**.

### What this round did NOT finish, and its price

1. **DONE, and by the lead's route not mine.** The `--index` arm COMPLETED once the box was quiet.
   My three attempts died at 2,000 / 4,000 / 10,000 of 12,394 — **all three were memory pressure, not
   the lane**, and the chunked runner could not reach the arm until the lead wired `--index` through
   it at `a1822c747`. **Two independent clean runs completed and agree digit-for-digit**
   (1,655,324 edges · 233,355 resolved · 25,003 collRes · 105,320 ambDecl · 51,618 ambKind ·
   448,657 unres · 124,138 extOK · 743,854 bindOK · 0 causeOK · **degraded 0**). The declaration is
   re-derived from that arm and clause 3 passes: see §7. Evidence:
   `.jsaudit/solo-verify.out` and `.jsaudit/index-arm/clean-rerun.out`.
2. **The 666 was verified on the fixture, not re-counted at whole population** this round.
3. **A second instrument gap, measured:** `script/m14/chunked-incoming.cjs:63` invokes the gate as
   `[lang, ext, "0", --repo=…]` and **never passes `--index`** — so the chunked fallback runner
   *cannot* produce the index arm at all. Wiring it is a one-line change; not made here.
3b. **MY OWN DERIVER WAS THE DEFECT, TWICE, AND BOTH WERE FOUND AFTER THE "PASS".**
   `sliced-declaration.ts:196` hardcoded `index=no`, so every declaration this generator ever wrote
   claimed the indexless arm whatever arm was measured (fixed). `:246` computed
   `wall = ambDecl + unres + bindOK + causeOK` — an over-count of 723,062 (133.0%) that priced six
   labels with a residual of ZERO (fixed). **The `clause 3 ok` this lane reported was measured on a
   DEGRADED run and that is the sixth way this round's own instrument lied.** See §7.

4. **Fixtures contain a real, filed cause for bash** (`bash/array-element-binding` etc., **7 failures**)
   that is **pre-existing at HEAD** — proved by reverting my two files in a single call and re-running.
   Not this lane's defect; reported so it is not mistaken for one.

---

## 7. THE SIXTH MAGNITUDE, AND THE ONE THAT CLEARED US

**The 543,851 was the regex fallback. The 553,977 is the analyzer. The difference is one 889 KB
minified vendor file.** Said plainly, because the brief asked for it plainly:

```
wagtail/wagtail/contrib/table_block/static/table_block/js/vendor/handsontable-6.2.2.full.min.js
  889,211 bytes · 159 KB UNDER the 1 MiB cap · parses cleanly and deterministically in isolation
  that file alone: 33,819 edges · 995 symbols · root=program · errors=false
```

It was **not** size. The regex fallback fired under **memory pressure** (12 of 15 GB used), and
`incoming-gate.ts:1578` records the asymmetry in its own words: *"regex fallback EMITS ROWS -> INFLATES
the residual; basic parse result (on timeout) EMITS NOTHING -> DEFLATES the population."* **Both were
live in that one file.** The degraded run emitted 33,819 regex-shaped edges and **10,126 of them
landed in the wall**, making 543,851 look like complete coverage of a population **33,819 edges
smaller than the real one**.

| arm | degraded | files | edges | residual | clause 3 |
| --- | ---: | ---: | ---: | ---: | --- |
| `index-arm.out` | **1** | 12,394 | 1,621,505 | 543,851 | ok — **the pass I reported, and it was not a pass** |
| `solo-verify.out` | **0** | 12,394 | 1,655,324 | **553,977** | see §8 |
| solo (repeat) | **0** | 12,394 | 1,655,324 | 553,977 | identical |

The subtraction is exact on every column, and it was one file both times:
`1,655,324 − 1,621,505 = 33,819` edges and `553,977 − 543,851 = 10,126` residual.

### The rule this round earns, and it is against the lead and against this lane

**A number that ACCUSES the analyzer is not audited by anyone. A number that CLEARS it is not audited
either.** FIVE magnitudes this round were **too high** — css "150"→11, scss "27"→16, html "9"→1,
JS "3.5%"→1.40%, and the declaration's **1,209,332→553,977** (over-count 655,355, 118.3%). **The one
that was too LOW was erlang's 1,210→14,910 — and it was the one nobody audited.**

**The 543,851 is NOT a sixth too-high magnitude — it is too LOW, by 10,126 (1.83%).** The lead's
message said "the sixth magnitude that was too high" and that is the one sentence in it the
arithmetic refuses: `543,851 < 553,977`, so the degraded run CAME IN UNDER the analyzer and **cleared
it** rather than accusing it. The too-high magnitude is the OLD declaration
(**1,209,332 → 553,977**, over-count 655,355, 118.3%), which is the fifth on the list, not a sixth.

⇒ **So the count is FIVE too-high and TWO too-low — erlang's 1,210→14,910 and this lane's
543,851→553,977 — and the two too-low ones are the two that CLEARED work.** That is the sharper
form of the lead's own rule, and it is the one worth keeping:

**A number that accuses the analyzer is not audited by anyone. A number that clears it is not
audited either — and it is the one everybody stops reading at.**

### The standing rule, from here

**`degraded: 0` and `clause 3 ok` must both come from the SAME run, or the number is not quoted.**
Every number in this page now names its `degraded` count beside it.

### The 666's own artifact never recorded its arm — it is arm-honest, but it could not SAY so

`.jsaudit/heritage-population.json` carries `population: {files: 12394, repos: 68}` and **no `index`
and no `degraded` key** — the same omission the lead just named, sitting in this lane's own artifact.
The figure happens to be sound for a reason the file does not state: **the probe never runs a gate
arm.** It builds `superTypes` itself, from the analyzer's `extends` edges, and calls
`ownerChannelVerdict` directly over its own key space — so no `index`/`index=no` population and no
regex fallback is involved, and a degraded gate run cannot move it. **But a reader of that file cannot
tell that, and "the number is fine, trust me" is exactly the claim this round has now refused twice.**
Recorded here rather than left implicit; the count itself was not re-run and is not re-quoted as a
population measurement.

### Two defects in THIS lane's own deriver, found after the "pass"

1. **`sliced-declaration.ts:196` hardcoded `index=no`** — so every declaration this generator ever
   wrote claimed the indexless arm whatever arm was actually measured. Re-deriving could not fix the
   blocker it was supposed to fix. Now read from the gate's own `project index:` **text** line (the
   `--json` payload does not carry the field — measured), with a **REFUSAL** on a slice that does not
   state its arm and on a union that **mixes** arms.
2. **`:246` computed `wall = ambDecl + unres + bindOK + causeOK`** — an over-count of **723,062
   (133.0%)** that emitted **10 rulings, 6 of them pricing a residual of ZERO** (`contains`,
   `implements`, `overrides`, `decorates`, `mixes_in`, `part_of`). `bindOK` is a **verified outcome**
   (the gate's own legend) and `causeOK` is bucket 3 — **a stated cause is not a wall.** The repaired
   formula is the residual only: **8 rulings, 553,977, EXACT.**

---

## 2026-12-03 (late) — R92 CORRECTED: the +3 is a FLIP, and the arm it blamed moves 1 of 3

**R92 is WRONG ABOUT THE QUANTITY AND WRONG ABOUT THE MECHANISM, and both are corrected here.**
Everything else in R92 stands (both arms kept, the heritage read moved before the symbol push, the
join-site separator strip, `--index` passed through `chunked-incoming.cjs`, `M14.0.F3.json` not
touched).

**The merge did NOT "GROW the residual by exactly 3 — 3 new `calls` edges".** Measured twice at HEAD
over the whole admitted population, **both runs byte-identical** (`degraded 0`, `failed 0`, `parse
failures 0`, 12,394/12,394 parsed, 93 repos):

| | declaration | HEAD run 1 | HEAD run 2 | delta |
| --- | --- | --- | --- | --- |
| `calls` **edges** | 740,325 | 740,325 | 740,325 | **0** |
| `calls` resolved | 109,723 | 109,720 | 109,720 | **−3** |
| `calls` unresolved | 278,327 | 278,330 | 278,330 | **+3** |
| `calls` amb(decl) | 73,884 | 73,884 | 73,884 | 0 |
| five buckets vs edges | EXACT | EXACT | EXACT | — |

**Three rows stopped RESOLVING; no row was added.** A flip at a constant edge count is a different
finding from a fabrication: the merge took three bindings away. The number was right; the quantity
named beside it was not.

**Clause 3, verbatim from the gate's own verdict line (identical on both runs):**

```
FAIL — CLAUSE 3 (every ambiguous/unresolved edge is fixed or RULED over the SAME population, each
ruling with a RUN FALSIFIER, over a run that did not DEGRADE) FAILS — 1 problem(s): 553977 ruled of
553980 — the lane's declared rulings account for 553977 edge(s) of a 553980-edge residual — 3 are
UNRULED; clause 3 requires every unresolved/ambiguous edge priced
```

### R92's named cause accounts for 1 of the 3, measured by A/B

R92 named HEAD's **call-shaped heritage arm**. `.jsaudit/merge-ab.mjs` runs **`04475c42d`'s analyzer
blob verbatim** beside **HEAD's** over the **same 12 repos** the declaration's own `perRepo` names,
one parser, one tree per file, each tree's records through `ownerChannelVerdict` for that tree's
edges — so the difference between the two verdict sets IS the merge's movement, by construction:

```
12 repo(s), 6,038 files parsed, 0 failed
  pre-merge (04475c42d): resolved 5,766      HEAD: resolved 5,765
  rows that flip: 1 — redwood `calls` Category.build,
                      resolved/inherited -> declined/chainAmbiguous
```

**The arm R92 blamed moves 1 row, through the ANCESTOR WALK (`chainAmbiguous`), not through a new
edge.** The remaining **2 of 3 are NOT attributed** by either merged arm. The declaration is
therefore **left at 553,977 and not re-trued to 553,980** — raising a ruling's count to cover rows no
mechanism accounts for is the same defect as the 543,851, a green over a population nobody measured.

**The probe's first version was DISCARDED, not reported.** It read `r.callShaped` on a record that
never carries the field, so its "drop the call-shaped `superTypes`" arm was **dead** and printed
**0 moved for every config** — a check that could not fail. The shipped probe has **no config
switches**: there is nothing to toggle, so nothing to be dead. Recorded because this is the same
defect class this lane found in its own `sliced-declaration.ts` twice.

**Gates, post-merge, at HEAD: fixtures 104/104 · mutants 68/68 · `tsc` 0 · self-test PASS (control
fired).** Evidence: `.jsaudit/head-run1.out`, `.jsaudit/head-run2.out` (identical),
`.jsaudit/merge-ab.json`, `.jsaudit/merge-ab.mjs`.

---

## 2026-12-04 — CLAUSE 6 ANSWERED (silent=6 → silent=0). The 3 edges remain OPEN, and the degrading file is NAMED.

### Clause 6: all 14 syntactic kinds answered

The defect was structural and the brief named it exactly: the 8 rulings were keyed by **kind prefix**
(`calls_…`, `uses_…`), which answers clause 6's first 8 and leaves 6 kinds **totally unstated** —
`implements`, `contains`, `overrides`, `decorates`, `mixes_in`, `part_of`. A prefix-keyed ruling cannot
cover a kind; `causeRulings.__byKind` can, and it is a separate namespace (R112) so a cause name that
begins with a kind cannot be misread as a rival count.

**Every count is READ FROM THE LOG, never typed.** `.jsaudit/write-bykind.mjs` takes them from
`script/m14/kind-block.mjs` over the committed whole-population log `.jsaudit/head-run1.out`
(`degraded 0`, `failed 0`, sha `53a089c1…`):

| kind | count | | kind | count |
| --- | ---: | --- | --- | ---: |
| `uses` | 787,386 | | `overrides` | 8,759 |
| `calls` | 740,325 | | `decorates` | 4,814 |
| `imports` | 43,812 | | `extends` | 1,806 |
| `contains` | 31,700 | | `renders` | 1,759 |
| `instantiates` | 17,543 | | `references` | 1,459 |
| `exports` | 15,877 | | `mixes_in` | 83 |
| `implements` | 1 | | `part_of` | **0** |

⇒ **14 of 14: 13 with a NON-ZERO count, 1 MEASURED ZERO.** The existing 8 prefixed rulings are
**untouched** (they still sum to 553,977) because `__byKind` is authoritative only for the kinds it
names and the rest fall back to the prefix lookup. The diff is additive: 132 insertions, 0 deletions.

**`part_of` is `produced` with `count: 0` — NOT `notExpressible`, and the REFUTER decided it.**
`.jsaudit/vocab-probe.mjs` runs the gate's **own** `KIND_CANDIDATES` table against this grammar's real
vocabulary — 271 raw node ids of which 12 are exact duplicates, i.e. **259 distinct names**, the size
the gate's `grammarVocabulary` dedupes to. It reports `part_of: REFUTED`: the vocabulary carries `_module_export_name` (plus
`namespace_export` / `namespace_import`), and `part_of`'s candidates are
`["module","namespace","package","file"]`. An inexpressibility ruling would therefore be refused **by
the grammar** however good its prose — writing one would have repeated the css mistake, where three
`notExpressible` rulings were refuted and the honest state was "producible, measured zero". The reason
field still records WHY the count is zero (ECMAScript has no inclusion directive and every module keeps
its own scope), but the verdict is the one the evidence supports.

**Verified by EXECUTION, not by reading the declaration:**

```
  bun .jsaudit/clause6-harness.mjs
    CLAUSE 6 PASS — 14 produced (13 with a NON-ZERO count, 1 measured ZERO),
                    0 declared not-expressible, UNREFUTED by the 259-name vocabulary
  bun .jsaudit/clause6-harness.mjs --plant
    NEGATIVE CONTROL (kind "contains" removed): FIRED — the harness can fail
  node script/m14/kind-audit.mjs | grep javascript
    javascript      14       0       0
```

The harness **runs the gate's own functions**, extracted from `script/m14/incoming-gate.ts` at run time
and with the 14-kind list computed from the shipped `RelationshipType` enum, so it cannot drift from the
rule it tests. It refused three times before it ran — the kind list sliced to 0 names, the function
slicer taking a return annotation's `{` for the body and extracting `clause6Check` with no body, and a
kind count of 0 being indistinguishable from an empty extraction. Each is now a refusal with its own
message, so a broken harness cannot read as a broken declaration.

### Clause 3: the 3 edges are LOCALISED and still NOT ATTRIBUTED

Two clean runs (`degraded 0`, `failed 0`, byte-identical) leave exactly ONE cell pair moved across all
14 types: `calls` resolved 109,723 → 109,720 and unresolved 278,327 → 278,330. The owner channel's
per-reason breakdown gives their shape — **`inherited` −3, `chainAmbiguous` +3, every other reason
FLAT**. `chainAmbiguous` means the ancestor chain yielded MORE THAN ONE declaration for one member
name, i.e. those rows GAINED a name rather than losing a base.

**Three candidate mechanisms were refuted by their own negative controls, and are recorded rather than
deleted:**

1. **the missing `BINDING_SEP` strip** — the divergence is REAL (HEAD publishes `Child\u0000Base`;
   `ownerChannelVerdict`'s `parentByKey` strips only PHP's backslash while production's
   `member-owner-resolution.ts:352` strips `BINDING_SEP`), and planting the strip moves the row
   `declined/noMember → resolved/inherited` with the control **FIRED**. But that moves `noMember`,
   which is FLAT, so the reason signature does not match. **Attribution withdrawn.**
2. **the call-shaped mixin arm** — `.jsaudit/gap3-fixture.mjs` / `gap3-mechanism.mjs`: the control did
   NOT fire, so they attribute nothing.
3. **`.jsaudit/merge-ab.mjs`'s "before" arm was the wrong blob** — it used the merge's BRANCH parent
   `04475c42d`, but the declaration was measured at 16:04:56 and the merge landed at 16:13:12, so the
   branch the declaration measured is the MAINLINE parent `2c14eec40` (`6f11c80a…` vs `969484a8…`).
   `.jsaudit/gap3-ab.mjs` re-runs it against the correct blob and does NOT reproduce the single
   redwood row. Its "1 of 3" is withdrawn with it.

**The declaration stays at 553,977 and clause 3 stays FAILING by 3.** Raising a count to 553,980 would
price rows no mechanism accounts for — the 543,851 defect again. **Price of closing it:** a per-edge
dump keyed to the owner channel's verdict (the gate prints only aggregates and a bounded `--dump` of
NON-RESOLVED rows, so the 3 rows cannot currently be named individually), then a store-side question:
what makes the ancestor chain yield two declarations for one member name.

### The degrading file, NAMED — an INSTRUMENT finding, not a lane defect

The `degraded (regex fallback): 1` arm is `.jsaudit/index-arm/index-arm.out`, and its stderr names one
file:

```
[ERROR] [03:04:10] [ast-engine] analyzer timeout - forcefully aborting
  {"filePath":"…/wagtail/wagtail/contrib/table_block/static/table_block/js/vendor/handsontable-6.2.2.full.min.js"}
```

**`wagtail/wagtail/contrib/table_block/static/table_block/js/vendor/handsontable-6.2.2.full.min.js`**
— 889,211 bytes, **159 KB UNDER** the 1 MiB cap (so it is admitted), a **vendored minified bundle** and
the only file in its `vendor/` directory.

**It is not the file and not its size.** That file parses cleanly in isolation (33,819 edges, 995
symbols, 0 errors), and 0 of the 50 tracked JS files between 256 KB and the cap degrade when parsed
alone. The fallback fires on an **analyzer TIMEOUT under whole-population memory pressure**. In this
lane's history the two arms differ by exactly that file's contribution: `1,655,324 − 1,621,505 =
33,819` edges and `553,977 − 543,851 = 10,126` residual — and the too-LOW one is the degraded run.

⇒ **A degraded run CLEARS work that was not done.** It is not a slow measurement; it is a different
population printed with the SAME fingerprint (`populationFingerprint` carries no degrade count), so the
only thing distinguishing the two is the separate `degraded` line. Three concurrent lanes are enough to
trigger it.

### Gates and open items

| item | state |
| --- | --- |
| clause 6 | **PASS — 14 of 14 answered**, verified by `.jsaudit/clause6-harness.mjs` and `kind-audit.mjs` |
| clause 3 | **FAILS by 3** — localised to one `calls` cell pair; mechanism NOT attributable with the current instruments |
| declaration | 553,977 — **unchanged**, deliberately not inflated to 553,980 |
| degraded file | **named above**; an instrument-pressure finding, not an analyzer defect |
| open | the store-side ancestor-chain question, and a per-edge owner-channel dump to name the 3 rows |
