# SCSS — the lane's state, its supersessions, and where each number came from

**Why this page exists.** `docs/analyzers/scss.md` is the CONTRACT: what the lane claims. This
page is the RECORD: the population each claim was measured over, the run that produced it, what
superseded what, and — the reason it is being written last — the **priced residual** the analyzer
doc has never had. Before this page the lane had `causeOK 0` in its own arm output, which the
gate reads as "no declared cause carries a count", and a reader could re-derive nothing.

**Reading order.** The doc is the claim, this page is the evidence. A disagreement between them
is a defect in whichever is older, and the supersession table below is where to look.

**Branch / HEAD.** `analyzer/SCSS-final`, measured at `f5824258d`. Every number below was
produced on that commit, in this worktree, with
`BB_CORPUS_ROOT=/home/ishaq2321/bb_tests/repositories`.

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
figure — **carries `admitted: 3490`, `tracked: 3491`, `repositoriesCarrying: 7`** and a
`measuredAt` of `2026-11-22T20:19:02Z`. The gate's live run on this HEAD prints
`4433 parsed of 4433 (corpus has 4433 .scss files across 25 repos)`, and a direct `git ls-files`
count prints 4,435 tracked.

So the artifact is **943 files short and names 7 repositories where the corpus has 25**. It is
recorded here rather than edited, because a number that quietly changes value teaches a reader
nothing — and because the DOC's 4,433 is the live figure and correct; it is the artifact the
doc points at as its source that is stale.

```
$ npx tsx script/m14/incoming-gate.ts scss scss 0
population: 4433 parsed of 4433 (corpus has 4433 .scss files across 25 repos; stride sample)
```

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

### 3b. The falsifier line CONTRADICTS its own counts, and that is recorded not edited

The census prints, on the same run:

```
  classes 6 · falsifier hits 27
  PARTITION EXACT — every wall row is in exactly one named class and every falsifier is quiet
```

**"falsifier hits 27" and "every falsifier is quiet" are the same line's two halves and they
cannot both be true.** The cause is a deliberate exclusion in the code, not a random slip:
`isDefectClass()` (`script/m14/scss-cause-census.ts:405`) exempts `E1b` from the `wallHits` test
that would put it in `problems`, because `E1b` is a DEFECT class and its falsifier firing IS the
finding. The exemption is right; the printed sentence is wrong, because it is a fixed string that
never reads `wallHits`.

**Price:** the verdict is still correct (exit 0, partition exact, 27 rows in exactly one class);
the SENTENCE beside it over-claims. Left in place rather than patched this round because changing
a verdict string is a shared-instrument edit and `script/m14/` is another lane's surface — named
here so a reader does not read the sentence as a measured zero.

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

## 5. THE FIX THAT IS STILL OWED — `Extends` is absent from the respell set

`publishScssFileScopedIdentities` (`src/ast/real-scss-analyzer.ts:782-790`) rewrites a row's
target to its file-scoped identity for six relationship types. `Extends` is not one of them, and
neither is `Contains`:

```ts
const REWRITABLE = new Set<string>([
  Relationships.References, Exports, Calls, Uses, Overrides, MixesIn,
])
```

Measured consequence over the WHOLE population (4,435 files, no `projectRoot`, so this is the
respell's own effect and not the file-claim pass's):

```
$ npx tsx /tmp/p5.mts
  extends :  426 total,   0 carry ::
  mixes_in: 2438 total, 237 carry ::
```

**0 of 426 against 237 of 2,438** — the respell runs for the type it was extended to and never for
`extends`. So an `@extend %badge` resolves by BARE NAME into a key space where bulma's 10-12 theme
builds each declare `%badge`, which is precisely the collision `E1b`'s 27 rows and the 40
`extends` ambiguous rows describe.

**Not repaired this round.** `E1b` requires the same-file declaration to be *chosen*, not merely
present, and choosing needs the line/order tie-break the delegate owns; a respell without it would
move 27 genuine non-resolutions into a wrong-but-resolved bucket — the `fsharp` "closed EXACTLY
while doubled" shape. The price is stated: **27 edges** of `E1b` plus **40** `extends` ambiguous
rows, i.e. **67 of 426** `extends` rows (15.7%) unresolved-or-ambiguous for a mechanism this lane
can reach.

**Falsifier:** add `Extends` to `REWRITABLE` and re-run the arm. If `E1b` does not reach 0 and
`extends` resolved does not rise, the respell is not the mechanism. If it reaches 0 but the
fixture `placeholder-selectors-and-extend` starts forbidding an edge it currently expects, the
respell has broken a real cross-file extension — which is why the 27 are counted, not closed.

---

## 6. CITATIONS — measured, and four of the six broken ones were mine

Every path cited from `docs/analyzers/scss.md` was checked for existence on this HEAD. Ten did
not resolve; **four were foreign-tree paths** (`src/grammar.json`, `src/parser.c`, `src/list` are
inside the vendored grammar checkout, and `docs/_sass/docs/code.scss` is a corpus path — not this
repo's). The remaining six:

| citation | state | disposition |
| --- | --- | --- |
| `validation/m12/results/scss-complexity.json` | absent; the doc ITSELF says so at line 175 | self-disclosed absence, correct |
| `validation/m12/results/scss-grammar-ab.json` | **wrong directory** — the artifact is `validation/m14/results/archive/scss-grammar-ab.json` | real broken citation |
| `validation/m14/measurements/scss-population.json` | **exists but STALE** (3,490/7 vs 4,433/25) | §1b |
| `validation/m14/measurements/incoming-whole.tsv` | does not exist under any spelling | real broken citation |
| `validation/m14/measurements/firing-sweep-26-lanes.ndjson` | does not exist under any spelling | real broken citation |
| `validation/m14/verification/SCSS-EXTENDED-TYPES.md` | does not exist | real broken citation |

**The instruments that DO exist and were run to produce this page** are
`script/m14/incoming-gate.ts`, `script/m14/scss-cause-census.ts`,
`script/m14/run-fixtures.ts`, `script/m14/mutate-analyzer.ts`, and
`script/m14/fixtures/scss/scss-lane-probe.mts` (added with this page).

The four broken artifact citations are **not edited this round** — the doc is append-only and the
round's rule is that history is recorded, not rewritten. They are named here so the next reader
does not read a missing file as a measured zero.

---

## 7. WHAT WOULD FALSIFY THIS PAGE

- **The gate's population line stops reading 4,433/25** → §1 is stale and the artifact in §1b may
  have been regenerated; re-run the `git ls-files` count.
- **`scss-cause-census.ts` exits 7** → the partition no longer reconciles and §3's six classes
  are wrong by definition.
- **`falsifier hits` and `every falsifier is quiet` stop disagreeing** → §3b has been fixed, and
  that line should be removed from this page rather than left claiming a defect that is gone.
- **`E1b` reaches 0 without a respell change** → §5's price is wrong.
- **`extend-target-recovered-from-broken-node` or `placeholder-selectors-and-extend` goes red** →
  the traps in §4 were measured on source that no longer represents the grammar.
- **Any instrument above without `BB_CORPUS_ROOT` exported** → it reads nothing and every number
  it prints is about an empty corpus. This is the one mistake that makes the whole page wrong at
  once, and it is the first line of this file for that reason.
