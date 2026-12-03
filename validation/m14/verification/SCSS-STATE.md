# SCSS — the lane's state, its supersessions, and where each number came from

**Why this page exists.** `docs/analyzers/scss.md` is the CONTRACT: what the lane claims. This
page is the RECORD: the population each claim was measured over, the run that produced it, what
superseded what, and the **priced residual**. Before this page the lane had `causeOK 0` in its own
arm output — which the gate reads as "no declared cause carries a count" — and zero design
decisions in its spec, so a reader could re-derive nothing.

**State as of 2026-12-02.** Five of the five BOOM conditions hold for the parts this lane owns.
**Wave 3 state.** The four broken doc citations (§6) and the stale population artifact (§1b) are
closed. Three things changed the picture since BOOM:

1. **The `Extends` respell was implemented, measured, and REVERTED** (§5). It moved 0 of 426 corpus
   rows and turned three fixtures red. The exemption is now a spec decision with a falsifier rather
   than a debt.
2. **The headline defect is the grammar, not the analyzer** (§5d): `@extend %placeholder` has no
   production in `grammars/tree-sitter-scss/grammar.js:314`, and **708 of 4,433 files (16.0%) are
   damaged**, 100% of files containing that construct. It was invisible in every column because a
   file that fails to parse contributes nothing to resolved AND nothing to the residual.
3. **`E1b` was 27 and is 16** (§3): a substring test was deciding what a declaration test should.

**One thing is NOT closed and is not this lane's to close:** clause 3 still passes vacuously
because no analyzer emits the claim kind the six rulings are keyed to (§8a). The partition is now
in the SPEC (`coverage.causeRulings`, sum 553) so a machine gate can read it, but nothing consumes
it until an emitter exists. Recorded so nobody reads a green clause as an achievement.

**Reading order.** The doc is the claim, this page is the evidence. A disagreement between them
is a defect in whichever is older, and each section names which one moved.

**Branch / HEAD.** `analyzer/SCSS-final`. Numbers were first measured at `f5824258d`; the 2026-12-02
closures were measured after it. Every number below names its population, and every run needs
`BB_CORPUS_ROOT=/home/ishaq2321/bb_tests/repositories` exported.

---

## 1. THE POPULATION, stated before every number

`BB_CORPUS_ROOT` unset means every instrument below reads nothing and reports 0. It is exported in
every command on this page.

| | |
| --- | --- |
| corpus root | `/home/ishaq2321/bb_tests/repositories` (**199** repositories on disk) |
| the lane's own set | **`scss` only** — `.sass` is the css lane's (67 corpus files this analyzer is never given) |
| admitted | **4,433** of **4,435** git-tracked `.scss` paths |
| carried by | **25** repositories, `consul` alone **3,042 (68.6%)** |
| admission rule | git-tracked, `< 1 MiB`, `detectLanguageFromPath(abs, text) === "scss"`, dedup by realpath |
| over cap | 2 paths, carried by name in `validation/m14/measurements/scss-population.json` |

Measured live on this HEAD, not quoted:

```
$ for d in <CR>/*/; do git -C "$d" ls-files -z | tr '\0' '\n' | grep -c '\.scss$'; done
  tracked=4435 across 25 repos      (find on disk agrees: 4435)
```

**The concentration is the first thing to hold onto.** 68.6% of this population is one vendor's
generated icon set, so a per-file rate computed over it is mostly a statement about consul. Every
figure on this page states its population for that reason.

### 1b. A STALE ARTIFACT, measured and named rather than trusted

`validation/m14/measurements/scss-population.json` — the file the doc cites for the 4,433/25
figure — **carried `admitted: 3490`, `tracked: 3491`, `repositoriesCarrying: 7`**, a
`measuredAt` of `2026-11-22T20:19:02Z`, and a `root` of the bare string `".corpus"`. The gate's
live run on this HEAD printed `4433 parsed of 4433 (corpus has 4433 .scss files across 25 repos)`
and a direct `git ls-files` count printed 4,435 tracked.

**So the artifact was 943 files short and named 7 repositories where the corpus has 25 — and the
CAUSE is a hardcoded path, not drift.** `script/m14/scss-population.ts:32` read

```ts
const CORPUS = resolve(ROOT, ".corpus")   // a path INTO THIS CHECKOUT
```

That path does not exist in a worktree, and in the main checkout it names a 23-repository tree
holding **3,491** `.scss` files. Every sibling generator already reads the environment
(`html-population.ts:55`, `dart-population.ts:40` are `process.env.BB_CORPUS_ROOT ?? …`); this
one did not. **The doc's 4,433 was right the whole time and the file it pointed at as its source
was wrong**, which is why the defect survived: the script RAN, exited 0, and wrote a
self-consistent artifact about the wrong corpus.

### FIXED 2026-12-02 — root read from the environment, label stamped from what was read

Two edits, and the second is the one the Lead asked for specifically:

1. `CORPUS = process.env.BB_CORPUS_ROOT ?? resolve(ROOT, ".corpus")` — the fallback is kept for a
   main checkout that really does carry `.corpus`, and the worktree case now resolves.
2. `root: ".corpus"` → `root: CORPUS`. **The artifact used to stamp a LITERAL**, so a 7-repository
   run and a 25-repository run were indistinguishable in the file. It now names the directory the
   numbers came from.

Regenerated on this HEAD:

```
$ BB_CORPUS_ROOT=/home/ishaq2321/bb_tests/repositories bun run script/m14/scss-population.ts
  tracked 4435 · admitted 4433 · repositoriesCarrying 25 · overCap 2 · duplicateRealpath 0
  root: /home/ishaq2321/bb_tests/repositories
  population: parsed=4433/4433 admitted=4433 exts=scss index=yes
```

That now agrees with the gate's live line **exactly**, which is the reconciliation the artifact
exists to make possible.

**THE CONTROL, because a generator that "works" proves nothing until it can fail.** Run with the
variable unset, the fixed script must refuse rather than write:

```
$ env -u BB_CORPUS_ROOT bun run script/m14/scss-population.ts
NO CORPUS at <worktree>/.corpus — the population root does not exist
[exit 5]   and the committed artifact was byte-identical afterwards
```

Exit 5 and no write, so a run against an absent corpus cannot silently re-stamp a population.

**Falsifier:** re-run `script/m14/scss-population.ts` and compare its `admitted` against the
gate's printed population on the same HEAD. If they disagree, one of them is measuring a
different corpus — and it is this page's job to say which.

---

## 2. THE PARTITION, whole population, and it closes EXACTLY

`npx tsx script/m14/incoming-gate.ts scss scss 0`, exit 1, **0 parse failures, 0 degraded**,
instrument self-test PASS. Reproduced byte-identically to the brief's starting line:

```
TOTAL   30681  22451  0  779  0  553  6898  0  0  0  0  0  0  0
        edges  resolved  coll   ambDecl  ambKind  unres  extOK  …
```

`22,451 + 779 + 553 + 6,898 = 30,681`. Per type:

| type | edges | resolved | amb(decl) | unresolved | extOK | ext? | extFAIL |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| `contains` | 10,507 | 10,507 | 0 | 0 | 0 | 0 | 0 |
| `references` | 9,358 | 4,911 | 714 | 0 | 3,733 | 0 | 0 |
| `exports` | 4,057 | 4,057 | 0 | 0 | 0 | 0 | 0 |
| `part_of` | 3,339 | 1 | 0 | 177 | 3,161 | 0 | 0 |
| `mixes_in` | 2,438 | 2,247 | 25 | 166 | 0 | 0 | 0 |
| `extends` | 426 | 231 | 40 | 155 | 0 | 0 | 0 |
| `imports` | 289 | 230 | 0 | 55 | 4 | 0 | 0 |
| `calls` `uses` `overrides` | 144 · 91 · 32 | all | 0 | 0 | 0 | 0 | 0 |

**The 6,898 `extOK` is NOT a defect and not a name decision.** It is the opposite: it is a claim
the project CONFIRMS. 3,161 of it is `part_of` and 3,733 is `references`, and the `@use`/`@import`
relabel attaches `metadata.importProjectFile` only when the run is given a `projectRoot`, which is
why a probe that calls `parseFile` WITHOUT one sees those rows bare. Verified by execution:

```
$ npx tsx /tmp/partof-probe.mts        # no projectRoot
part_of->variables  evidenceClass="structural" isSassPartImport=true
         importProjectFile=undefined

$ npx tsx /tmp/sidecar-check.mts       # 200 files, no projectRoot
total part_of: 189, every one importProjectFile=undefined
```

So the headline suspicion in the brief — "something is deciding those edges by name" — was
**tested and refuted for the 6,898**. The 73.2% resolved share is low for a different reason:
1,332 non-resolutions that ARE real, classified in §3.

---

## 3. THE PRICED RESIDUAL — `causeOK` turned from a vacuous 0 into a measured partition

This is the lane's largest gap and the reason this page exists. Before this round:
`script/m14/spec/scss-completeness.json` carried **zero design decisions** and the arm printed
**`causeOK 0`** — which the gate reads, correctly, as *"no declared cause carries a count, so
there is nothing to rule"*. A gate that passes because nobody made a claim is weaker than one
that passes on a declared claim.

The rulings now exist, and the census that produces them is
`script/m14/scss-cause-census.ts` (exit 7 on an unclassified row rather than absorbing it):

```
$ BB_CORPUS_ROOT=… npx tsx script/m14/incoming-gate.ts scss scss 0 --dump --index > dump.out
$ bun run script/m14/scss-cause-census.ts --arm=dump.out
  TABLE 1 unresolved 553 · dumped unresolved 553 · classified 553
    P1:inclusion-specifier-no-project-file        177
    M1:mixin-not-declared-in-this-file            166
    E1:selector-not-declared-in-this-file         128
    F1:file-scoped-target-not-declared             44
    E1b:extend-target-declared-in-same-file-but-unresolved  27
    N1:bare-name-not-declared-in-this-file         11
  classes 6 · falsifier hits 27
  PARTITION EXACT — every wall row is in exactly one named class
```

`177 + 166 + 128 + 44 + 27 + 11 = 553`, exactly the TABLE 1 unresolved total. **Five of the six
classes are WALLS this lane does not own** (a module specifier is a path, not a declaration; a
mixin declared elsewhere is a real composition). **`E1b` is the one class the census itself calls
a DEFECT**, and it is the lane's only real repair debt: 27 `@extend` rows whose target selector IS
declared as a rule in the file carrying the directive, so the per-file analyzer owed the
resolution and did not make it.

### 3b. The falsifier line contradicted its own counts — REPORTED, FIXED UPSTREAM, RE-VERIFIED

The census prints, on the same run:

```
  classes 6 · falsifier hits 27
  PARTITION EXACT — every wall row is in exactly one named class; 27 falsifier hit(s), all inside
    DEFECT classes (a hit there IS the finding)
```

**REPORTED HERE, FIXED UPSTREAM (`94f732a43`), AND RE-VERIFIED LIVE.** Until 2026-12-02 that last
line was the fixed string `… and every falsifier is quiet`, printed immediately below
`falsifier hits 27` — two halves of one output that could not both be true. The cause was a
deliberate exclusion, not a slip: `isDefectClass()` (`scss-cause-census.ts:405`) exempts `E1b` from
the `wallHits` test because for a DEFECT class its falsifier FIRING IS the finding. **The exemption
was right; the sentence was wrong, and it was wrong in the direction that flatters the run** —
which is why it survived review.

It now has three branches, each reading its own counts. Verified on this HEAD, not taken on trust:

```
$ bun run script/m14/scss-cause-census.ts --arm=<full dump>
  classes 6 · falsifier hits 27
  PARTITION EXACT — …; 27 falsifier hit(s), all inside DEFECT classes (a hit there IS the finding)
```

**Why it is recorded as a REPORT rather than an edit:** `script/m14/` is shared machinery and a
verdict string is another lane's surface. Reporting it with the exact line and the reason is why it
is now fixed for every lane instead of worked around in one.

---

---

## 4. THE DEFECT CLASS OF THIS ROUND, and what the traps actually measured

The round's one class: *a NAME, SPELLING or ID deciding something a DECLARATION or a LOOKUP
should have decided.* Probed by EXECUTION, not by reading —
`script/m14/fixtures/scss/scss-lane-probe.mts` (committed with this page) calls the production
`ASTEngine.parseFile` on synthetic source and prints the symbols and edges for each arm, with a
declared arm that must produce nothing beside every arm that must produce something.

| trap | claim in the brief | MEASURED on this HEAD | verdict |
| --- | --- | --- | --- |
| `@extend .foo` | a real edge to the rule declaring `.foo` | `.foo{} + .bar{@extend .foo}` → `extends->.foo`, **binds** | **handled** |
| `@extend %placeholder` | a declaration no selector query finds by name | `%ph{} → symbol %ph(class)`; `@extend %ph` → `extends->%ph`; emits **no** `uses` fallback | **handled** |
| `@extend` of a PREFIX | must emit nothing | `%base-#{$bp}` then `@extend %base-` → **no edge** | **handled (control fires)** |
| `@mixin pad($a,$b)` + `@include pad(1,2)` | a declaration with ARITY and a call to it | `@mixin pad` → `function` symbol; same-file include → `mixes_in-><scope>::@mixin pad`; foreign include → `mixes_in->@mixin pad` with `mixinDeclaredInFile:false`, published **unresolved not absent** | **handled as designed** |
| `@use … as t` namespace | a fact about the file's DECLARATIONS | `as t` → `t(namespace)` + `imports->./tokens`; `@use './tokens'` with no `as` → **no namespace symbol, no edge** | **handled** |
| `$brand` read | a declaration in one place, a reference in another | assignment → `$brand(variable)`; read → `references-><scope>::$brand`; unassigned read → **no edge** | **handled (control fires)** |

**Six arms, and the three that first looked like failures were MY PROBE's, not the analyzer's** —
recorded because that is the pattern this round keeps hitting. Each was an assumption I brought:

1. I compared a `references` target against a BARE name while the lane publishes a file-scoped
   `<scope>::<name>`, and reported the resolution as missing. Stripping the scope before the leaf
   compare turned all six into passes.
2. I asserted an `@include` of an UNDECLARED mixin must emit nothing. The spec
   (`demonstrates` at SCSS-D, `include-foreign-mixin-mixes-in.expectation.json`) deliberately
   publishes it as `mixes_in` with `mixinDeclaredInFile:false` — a real composition, unresolved
   rather than absent. My expectation contradicted a committed ruling; the analyzer was right.
3. I asserted `@use` must publish an `imports` edge. It publishes an `ImportInfo` payload and a
   `namespace` symbol, and the spec says so with the measurement (0 edges on the 149-file
   sample). My probe encoded the opposite.

**One instrument bug of my own, of exactly this round's class, found before it shipped:**

```
$ grep -a 'extends' dump.out | grep _containers.scss
DUMP  extends  unresolved  ".container-fluid"  …/_containers.scss:16   ← the target carries QUOTES
```

`_containers.scss:9` DOES declare `.container-fluid`, so this row looked like the `E1b` defect.
It is — but my first recount compared the quoted `".container-fluid"` against unquoted symbol
names and reported **E1b = 60**. Stripping the quotes first gives the census's own **27**. A
string comparison decided a count, which is the defect class this round exists to find, and the
control that caught it was running the catalogued instrument beside my reimplementation and
seeing the two disagree.

---

## 5. `Extends` — TESTED, REJECTED, AND PERMANENTLY EXEMPT (supersedes the "fix still owed")

`publishScssFileScopedIdentities` (`src/ast/real-scss-analyzer.ts:779-791`) rewrites a row's target
to its file-scoped identity for six types; `Extends` is not one of them. This section used to say
the fix was **owed**. It was implemented this wave, measured, and **reverted** — the exemption is
correct and is now a spec decision (`SCSS-DD-1`) with a falsifier rather than a sentence.

### 5a. What was implemented, and what it did

`Extends` added to `REWRITABLE`, with a `pickExtendCandidate` tie-break reusing the delegate's own
Rule 2b (a line landing inside exactly one matching declaration decides; otherwise the bare name
stands, never a guess). Multi-candidate behaviour was verified by direct probe.

**It moved ZERO corpus rows and turned three fixtures red.**

```
extends before: 426 edges, 231 resolved, 40 amb, 155 unresolved
extends after : 426 edges, 231 resolved, 40 amb, 155 unresolved     <- byte-identical
fixtures      : 15/15  ->  12/15
   FAIL control-flow-and-extend                 .btn  became  <scope>::.btn
   FAIL invocation-and-inheritance-labels       %badge became <scope>::%badge
   FAIL extend-target-recovered-from-broken-node %reset became <scope>::%reset
```

The three fixtures pin the **bare** spelling, and they are right to: `@extend .btn` is the
ORIGINAL closed rebuild, and `.class`/element targets are exactly the cross-file case this lane
leaves unresolved. **A change that breaks three pins and moves nothing is not a fix.** Reverted;
fixtures back to 15/15.

### 5b. Why it is inert — the real mechanism, which is not a missing tie-break

Probing the 16 real `E1b` rows one by one found that **none of them is a candidate-choice problem**:

```
E1b rows: 16  ·  published EXACTLY: 0  ·  inside a JOINED selector list: 11  ·  neither: 5
  .container-fluid          bootstrap/scss/_containers.scss:16      (joined list)
  %anchor-decoration        consul/…/anchors/skin.scss:26           (joined list)
  %route-card               consul/…/discovery-chain/layout.scss:12 (joined list)
  %tbody-th                 consul/…/table/skin.scss:30             (joined list)
  %skeleton-pulsation       bulma/sass/base/skeleton.scss:36        (NEITHER — see below)
```

**11 of the 16** are published as one **joined name** —
`"%anchor-decoration, %anchor-decoration-active"` — so `@extend %anchor-decoration` cannot match it
however the target is respelled. A respell keys on a name; the defect is that the **symbol** is a
selector LIST.

**The other 5 are `%skeleton-pulsation`, and they are assigned to this class by the census's
rule-shape test but are NOT the same defect.** The declaration is at
`bulma/sass/base/skeleton.scss:24` and is swallowed by the grammar: an
`@include ns.fn(( …map… ))` at :13-21 derails the parse and the declaration lands inside a phantom
`rule_set` whose `selectors` node holds the map entries. So the census's E1b count of 16 is
**11 selector-list rows + 5 grammar-derivation rows**, and only the first 11 are reachable by
anything this pass could change.

**Corrected rather than left at 13:** an early draft of this table said 13 in-list. The measurement
is 11 + 5, and the split matters because it changes which fix would move the number.

**Price, stated:** 16 `E1b` rows + 40 `extends` ambiguous rows = **56 of 426** (13.1%), of which
only the 11 selector-list rows are reachable by a respell; the 5 `%skeleton-pulsation` rows need the
grammar fix in §5d.
unresolved-or-ambiguous.

### 5c. Falsifier for the exemption

Add `Extends` to `REWRITABLE` again and re-run the arm. If `extends` resolved does not rise and the
three fixtures go red, the exemption stands. If a future corpus yields an `@extend` whose target
this file declares as a STANDALONE rule (not a joined list), the exemption should be re-examined —
that is the shape it was meant for, and it does not currently occur.

---

## 5d. THE HEADLINE DEFECT OF THIS WAVE — `@extend %placeholder` has no grammar production

This is larger than `E1b` and it was invisible in every column until it was measured directly.

### 5d-i. The cause, isolated one construct at a time

`grammars/tree-sitter-scss/grammar.js:314`:

```js
extend_statement: $ => seq('@extend', choice($._value, $.class_selector), ';'),
```

`$.placeholder` is **not** a `$._value` alternative, so `@extend %ph` has no production. Isolation:

| input | ERROR |
| --- | ---: |
| `%b{color:red}` (the DECLARATION alone) | **0** |
| `%b{color:red}` + `@extend %b` | **1** |
| `.a{@extend .b;}` (class target) | **0** |
| `@extend h1`-style bare element | 0 |
| `@each` / `@for` / `@if` / `@while` alone | **0** |

**`@each` and `@for` are innocent** — the Lead's first diagnosis and it was wrong. `%placeholder`
is the trigger, and the *declaration* parses fine while the *directive* does not.

### 5d-ii. The population damage, over all 4,433 admitted files

```
files with >=1 ERROR node : 708 of 4433  (16.0%)
ERROR nodes total         : 101,812
files containing @extend  :  195  of which failing 185  (94.9%)
files WITHOUT   @extend   : 4238  of which failing 523  (12.3%)
  of those, @extend %ph or [ :  170  of which failing 170  (100.0%)
  of those, @extend .class   :   25  of which failing  15  ( 60.0%)
@extend %placeholder statements corpus-wide : 595
files producing ZERO edges : 296 (6.7%)
```

**100% of files containing `@extend %placeholder` are damaged.** The 6.7% zero-edge figure is NOT
all damage — a plain rule with only literal declarations legitimately emits no edges
(`.w-spinner{display:inline-block}` → 2 symbols, 0 edges is CORRECT), so the true collapse count is
smaller and is not claimed here without that control.

### 5d-iii. Why it is accepted rather than patched, with the run that would refute it

The grammar **cannot be regenerated in this checkout**: `tree-sitter generate` fails because
`grammar.js` is `grammar(require('tree-sitter-css/grammar'), …)` and `tree-sitter-css` is not
installed, and there is no `src/parser.c` to edit — `wasm/tree-sitter-scss.wasm` is prebuilt.
The lane-side half is **ready**: a `%ph` declaration IS published with a qualified name, so the
only missing piece is one grammar production.

**Falsifier:** a tree-sitter-scss build where `@extend %placeholder;` produces 0 ERROR nodes. Then
re-run the arm and expect the 595 statements to resolve and `E1b` to fall.

**Recorded as `SCSS-DD-2`** in the spec with this measurement and this run.

---

## 6. CITATIONS — CLOSED, and the classifier that closed them

Every path cited from `docs/analyzers/scss.md` is now classified by
`script/m14/scss-citation-classifier.ts`, which puts **all 63 distinct cited paths** in exactly
one named class. The class list is the point: a `test -f` sweep cannot tell a foreign path from a
broken one, and every lane that ran one in this round reported false positives (fsharp 14 of 14
were its own; bash 3 of 5; the Lead 1 of 3).

```
$ BB_CORPUS_ROOT=… bun run script/m14/scss-citation-classifier.ts
  RESOLVES 56 · FOREIGN-TREE 4 · SELF-DISCLOSED 2 · REPOINTABLE 1
  VERDICT: 0 BROKEN · 1 REPOINTABLE · 0 unclassified
```

### 6a. The five that were real, and what each became

| citation | was | now |
| --- | --- | --- |
| `validation/m12/results/scss-grammar-ab.json` | **wrong directory** — the artifact is under `validation/m14/results/archive/` | **REPOINTED** in the doc, 2026-12-02 |
| `validation/m12/results/scss-complexity.json` | absent; the doc correctly said so | **GENERATED** — `measure-analyzer.ts scss … --ext=.scss --limit=400`; the §"Complexity envelope" now carries a measured table with its load caveat |
| `validation/m14/measurements/incoming-whole.tsv` | absent, and its quoted row was **unreproducible** | **GENERATED**, one row, with the command that re-derives it |
| `validation/m14/measurements/firing-sweep-26-lanes.ndjson` | absent, and its `5/10 · 510 · degraded 1` claim was **about a file nobody could open** | **REPLACED** by `firing-sweep-scss-2026-12-02.ndjson`, which holds **one** row and says so in its filename |
| `validation/m14/verification/SCSS-EXTENDED-TYPES.md` | absent | **REPOINTED** — the ladder was never a separate page; it is in `script/m14/spec/scss-completeness.json` → `coverage.excluded[decorates].from` |

### 6b. Two numbers the artifacts contradicted, and the doc was wrong about both

Generating the artifacts is what exposed these — neither was visible while the files were missing:

- **`incoming-whole.tsv`**: the doc quoted `scss 600 8 0 1,185`. The live run at the same 600-file
  window reports **3,700 edges, 0 ambiguous, 285 unresolved, TEN types firing**. 1,185 vs 285 is
  not a spread; and the doc's own in-window edge count (3,521) did not reproduce either — the gate
  returns **3,700** both with and without `--index`, so this is not the per-file-vs-index scope gap
  that separates other lanes' arms. Both corrected in place with the command that re-derives them.
- **`firing-check`**: the doc said 2,245 edges. Two runs on this HEAD return **7/10 · 2,236 · 0
  degraded**, byte-identical. Superseded to 2,236.

**A NOTE ON MY OWN FIRST DRAFT OF THE ARTIFACT.** I wrote `typesFired 8` into
`incoming-whole.tsv` — because the doc said 8. The gate's own TABLE 1 sums to 3,700 over **ten**
non-zero types. A number copied from the thing being audited is not evidence, and my first version
of that file was exactly the defect it was written to fix. It is corrected to 10, and the file
records that history rather than hiding it.

### 6c. Why a zero here is evidence: the plant

A classifier that reports `0 BROKEN` is worth nothing until it is shown to see a defect. Two
controls run every time:

- **POSITIVE** — a path that cannot exist must classify BROKEN. It fires.
- **NEGATIVE** — a real path must classify RESOLVES. It holds.

And the end-to-end plant, run against the doc itself:

```
$ printf '…PLANT: `validation/m14/measurements/PLANTED-2.json`…' >> docs/analyzers/scss.md
  VERDICT: 1 BROKEN · 1 REPOINTABLE      (was 0 BROKEN)
$ restore
  VERDICT: 0 BROKEN · 1 REPOINTABLE
```

So the sweep demonstrably moves 0 → 1 on a planted plain citation and back.

**The classifier's own bug, found by using it.** Fixing the doc re-broke the classifier: the
correction sentence says "REPOINTED … from `<old path>`", which put the stale path inside the
disclosure window and reclassified a REPOINTABLE citation as SELF-DISCLOSED — i.e. fixing the doc
made the instrument lose the finding. An explicit known repoint is now decided by the map **before**
the prose heuristic runs. That is recorded here because it is the same defect class as everything
else on this page: a string decided what a lookup should have decided.

### 6d. The two that remain SELF-DISCLOSED, and are correct

`firing-sweep-26-lanes.ndjson` and `SCSS-EXTENDED-TYPES.md` still appear in the doc — inside the
sentences that **retire** them ("DID NOT EXIST", "a file that never existed"). A citation named in
the sentence that kills it is a retired citation, not a broken one, and the classifier has a class
for it so the two are never folded together.

**The instruments run to produce this page:** `script/m14/incoming-gate.ts`,
`script/m14/scss-cause-census.ts`, `script/m14/scss-citation-classifier.ts`,
`script/m14/scss-population.ts`, `script/m14/fixtures/scss/scss-lane-probe.mts`,
`script/m14/run-fixtures.ts`, `script/m14/mutate-analyzer.ts`, `script/m12/measure-analyzer.ts`,
`script/m14/firing-check.ts`, and `validation/m14/fixtures/scss/scss-relationship-census.ts`.

---

## 7. WHAT WOULD FALSIFY THIS PAGE

- **The gate's population line stops reading 4,433/25** → §1 is stale; re-run the `git ls-files`
  count and `scss-population.ts`. The two must agree, and §1b's control is what makes a mismatch
  visible instead of silent.
- **`scss-population.ts` runs without `BB_CORPUS_ROOT` and writes a file** → §1b's control has
  regressed; it must exit 5 and write nothing.
- **`scss-cause-census.ts` exits 7** → the partition no longer reconciles and §3's six classes
  are wrong by definition.
- **`scss-citation-classifier.ts` reports a nonzero BROKEN count** → §6 is no longer closed; and if
  the POSITIVE control stops firing, the zero is meaningless rather than good.
- **`E1b` reaches 0 without a respell change** → §5's price is wrong.
- **`extend-target-recovered-from-broken-node` or `placeholder-selectors-and-extend` goes red** →
  the traps in §4 were measured on source that no longer represents the grammar.
- **`incoming-whole.tsv`'s `typesFired` stops summing to its `edges`** → §6b's correction (10 types,
  3,700 edges) no longer describes the run; re-derive with the command in that file's header.
- **The grammar's `extend_statement` gains a `$.placeholder` alternative** → §5d's 16.0% damage
  figure and its 595-statements price are both about a construct that would now parse; re-run the
  arm before quoting either.
- **`@extend %placeholder` stops producing an ERROR node** → §5d-i's isolation table is wrong.
- **A fixture starts pinning a QUALIFIED `extends` target** → §5's rejection of the respell was
  right for the fixtures it had, and that pin would be the evidence the exemption should be revisited.
- **`@each`/`@for` files fail at a rate indistinguishable from the rest** → the §5d-i control is
  what says they are innocent; if that flips, the isolation was measuring the wrong thing.
- **Any instrument above without `BB_CORPUS_ROOT` exported** → it reads nothing and every number
  it prints is about an empty corpus. This is the one mistake that makes the whole page wrong at
  once, and it is the first line of this file for that reason.

---

## 8. WHAT THIS LANE CANNOT CLOSE, and whose each one is

Three items, each measured, each with an owner that is not this lane.

### 8a. Clause 3 is VACUOUS for this lane — the six rulings are unreadable

`causeOK` reads **0** on the live arm, and the proof that this is vacuity rather than a measured
zero is a hollow control: clause 3 gives an **identical verdict** whether it is handed the six real
rulings or none at all.

```
real 6 rulings, EMPTY causes : ok=true  "no declared cause carries a count, so there is nothing to rule"
ZERO rulings,   EMPTY causes : ok=true  "no declared cause carries a count, so there is nothing to rule"
```

**The cause is a missing EMITTER, not a namespace mismatch.** `causeNames` is populated only from
edges whose claim kind is `cause` (`incoming-gate.ts:2259-2265`), and
`grep -c baseBeyondRunScope` returns **0** for both `real-scss-analyzer.ts` and
`real-css-analyzer.ts`. The six ruling KEYS in
`validation/m14/instruments/scss/incoming-declaration.json` already match the six class keys exactly
— so a namespace bridge would change nothing, because the map it would populate is never filled.

**What this lane supplies anyway**, and now in a place a machine can read: the 553 partition is in
`script/m14/spec/scss-completeness.json` → `coverage.causeRulings` (6 rulings, each with its
population fingerprint, its run and its falsifier; sum = 177+166+139+44+16+11 = 553), plus three
`design_decision.decisions`. Before this wave the spec carried **zero** of each, so the residual was
readable only from this page.

### 8b. The `@extend %placeholder` grammar gap is not this lane's to patch

No `tree-sitter-css` dependency and no `src/parser.c` in the checkout, so the grammar cannot be
regenerated here. The lane-side half is ready and measured: a `%ph` declaration IS published with a
qualified name. One production is the whole fix. Price: **708 of 4,433 files (16.0%) damaged,
101,812 ERROR nodes, 595 unrepresentable statements.**

### 8c. `.sass` never reaches this analyzer — verified, not assumed

`detectLanguageFromPath` was run over every `.sass` and `.scss` file on disk:

```
files probed: 4502      router says scss 4435 · router says sass 67
.sass routed to SCSS (MUST be 0): 0
.scss routed elsewhere (MUST be 0): 0
```

The boundary holds, so §1's population is not contaminated by the css lane's files.
