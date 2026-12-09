# RESOLUTION AUDITS — is "resolved" true, and does the graph mean what it says

**What this is.** The campaign's central question was the owner's: *"and even those you claim works,
do they actually?"* This page is the consolidated answer for **resolution quality** — whether a bound
relationship names the declaration the source line actually means, whether an unresolved edge is a
declared absence or a failure the index cannot explain, and what the honest number is.

**Absorbed originals** (moved to `docs/archive/index-integrity/`, nothing destroyed):

- `RESOLUTION-FIX-PLAN.md` — the four-defect plan and the honest ceiling arithmetic, 13 KB
- `RESOLUTION-FIXES-MEASURED.md` — the fixes applied to the live store, before/after, 10 KB
- `RESOLUTION-REVIEW-2026-12-05.md` — the top-15 analyzer lanes and the metadata contradiction, 18 KB
- `GO-RESOLVED-AUDIT.md` — round 1, source-level audit of bound Go relationships, 6.5 KB
- `GO-RESOLVED-AUDIT-2.md` — round 2, current-code numbers and the `uses` ceiling, 11 KB
- `BASH-RESOLUTION-AUDIT.md` — the bash lane, `source` reachability, command substitution, 10 KB
- `T5-CROSS-LANGUAGE-VERDICT.md` — "878 is not an answer", 4 KB
- `CROSS-LANGUAGE-FIXTURE-ONLY.md` — 18 of 18 marked edges are fixtures, 8 KB

The audit rows below were also retained in `DEFECT-LEDGER.md` where they carry an `RV-`/`L-`/`XL-` id;
that ledger is `internal-live` and stays in place.

---

## 1. The definitional problem, stated first

`target_symbol_id IS NOT NULL` is the index's only definition of "resolved", and **it counts a binding
chosen by NAME the same as one a language fact proves.** Every audit on this page exists because that
single predicate confuses two different things:

- **bound** — the resolver picked a declaration.
- **true** — the declaration it picked is the one the source line means.

The campaign's goal, once stated correctly, was never "bind more". Binding more by name is exactly how
the false bindings got there (the P0-2 gates exist because of it). The goal was:

> **resolved ∪ declared-external = 100%**, and every remaining row carries a named, typed reason.

An edge is not a failure because it has no target. **It is a failure when the index cannot say why.**

---

## 2. The metadata contradiction — the highest-value record defect found

Measured on the live store before the resolution fixes:

| contradiction | rows |
|---|---:|
| bound (target resolved) **and** no `bindingBasis` | **118,694** |
| unresolved (no target) **and** carries a `bindingBasis` | **249,823** |
| declared external **and** carries a `bindingBasis` | **47,242** |
| unresolved and carries a `bindingPolicy` | 159,995 |
| declared external and carries a `bindingPolicy` | 31,142 |

An edge cannot be both unresolved and basis-labelled; a bound edge cannot lack the basis that bound it.
**Any audit that filters on `bindingBasis` is filtering a column that ~40% of rows are wrong about.**
This is the single highest-value *record* defect the review found, because it silently corrupts every
other analysis anyone builds on the graph. It also means the review's ambiguity counts were computed
from the independent name census, **not** from the basis label — and they disagree with it: the
`i13-ranked` and `r2-bare-name` bases admit **zero** ambiguous targets, while the census found
**131,402** across the bound referential population.

`RESOLUTION-FIX-PLAN.md` named this as **defect 1**: *the withdrawal destroys the evidence and leaves
the answer blank* — **297,065 rows**. Three withdrawal sites nulled `target_symbol_id` and left
`metadata.bindingBasis` untouched, so the store said "I decided this" and "I never decided this" about
the same row.

---

## 3. The four defects and what was actually fixed

Measured on the reference store at `775,926 relationships · 373,947 unresolved referential`.

| # | defect | rows | fix cost | outcome |
|--:|---|---:|---|---|
| **0** | the store is 19 hours / 4 resolver commits behind HEAD | **128,381** | a reindex, no code | **done** — folded into the reindex |
| **1** | withdrawal leaves the decision visible but the target gone | **297,065** | one `SET` in each withdrawal path | **FIXED** |
| **2** | a proven external dependency is refused instead of declared | **62,119** | one statement in one gate | **FIXED** |
| **3** | a member call whose name resolves to exactly one member is still withheld | **26,325** | one new resolver tier | **RETRACTED on evidence — see §3.3** |

### 3.1 The measured result

Store rebuilt with `bb index --post` (post-processing only, no re-parse) at HEAD + the changes.

| metric | before | after | Δ |
|---|---:|---:|---:|
| relationships | 775,926 | 775,928 | +2 |
| **bound** | 192,811 | **320,221** | **+127,410** |
| **declared external** | 87,457 | **149,554** | **+62,097** |
| **unresolved** | 495,658 | **306,153** | **−189,505 (−38.2%)** |
| resolved ∪ declared-external | 36.1% | **60.5%** | **+24.4 pts** |

**Referential edges only** (`calls` / `uses` / `references` / `instantiates`):

| metric | before | after | Δ |
|---|---:|---:|---:|
| bound | 141,004 | 150,578 | +9,574 |
| declared external | 67,769 | 129,864 | +62,095 |
| unresolved | 373,947 | 302,280 | **−71,667 (−19.2%)** |
| resolved ∪ declared-external | 208,773 / 582,720 = **35.8%** | 280,442 / 582,720 = **48.1%** | +12.3 pts |

Three specific fixed populations verified to zero on the live store:

| specific defect | before | after |
|---|---:|---:|
| unresolved `node:*` builtin imports | 48,354 | **0** |
| unresolved plain `this.member` calls | 10,484 | **59** |
| dangling `contains` edges | 118,032 | **219** |

`this.member` and `contains` dropped because HEAD already contained their fixes (`e3292553e`,
`14217ff4a`) and the old store predated them — **not** because of this work. Stated so the gain is not
double-counted.

### 3.2 Fix 1a — a withdrawal now says what it did

`src/ast/member-owner-resolution.ts`. Two module-level constants now define the contract in one place:

- `withdrawMetadataSql(cause)` — `json_remove(…,'$.bindingBasis')` + `bindingPolicy='withdrawn-<cause>'`
- `MARKER_CLEAR_ON_BIND` — applied by every successful bind, so a marker cannot describe a row it no
  longer applies to.

Causes are named per site: `owner-without-provable-member`, `unproven-receiver`,
`reconcile-owner-no-member`. On the live store **200,086 unresolved rows now carry a `withdrawn-*`
marker** and **zero rows carry a basis without a target**.

### 3.3 Fix 2 — a proven external dependency is declared, not refused

`src/ast/parallel-indexer.ts`, new statement 2b immediately after the `refused-external-claim` gate.
The gate correctly refused to bind a name the analyzer proved came from outside the project (a
`node:fs` `readFileSync` must never land on a local `readFileSync`) — but it left the row with no
target **and no external claim**, so 62,119 referential edges read as failures. Statement 2b re-labels
those rows: `isExternalTarget=1`, `externalReason='imported-from-external-module'`,
`externalSpecifier`, `externalProof`, `bindingPolicy='declared-external-import'`. **No inference** — the
claim was already on the row.

Measured on the live store: **62,125 rows** carry `imported-from-external-module`, of which **48,354**
are `node:*` builtins and the rest bare packages. The `#…` path aliases (**26 rows**) are **excluded**
because they resolve inside this project and declaring them external would be false.

### 3.4 Fix 1b — a refusal marker now names the predicate that fired

The universal P0-2 gate tagged **every** row it refused `refused-external-claim`, including the rows its
last disjunct caught: `isFieldAccess = 1`, which is a property READ (`this.length`), not an external
claim at all. Measured: **6,048 rows carried `refused-external-claim` while carrying NO external
evidence whatsoever** — no `isStdlib`, no `isExternalTarget`, no `importedBinding`, no
`isPackageQualified`. **937 of them name a symbol declared exactly once in this project**, so "external"
was not imprecise, it was false.

The predicate is unchanged (refusing a field read by name is still right — a field carries no
declaration identity), but it is now two statements, each naming what it found:
`refused-external-claim` for the four real external predicates, `refused-field-access` for the field
read.

| metric | before | after |
|---|---:|---:|
| rows tagged external with no external evidence | 6,048 | **0** |
| rows tagged `refused-field-access` | — | 6,053 |
| bound / external / unresolved totals | 320,221 / 149,554 / 306,153 | **identical** |

**Totals unchanged is the point.** This fix moves no edge; it stops the one column every audit filters
on from asserting something false about 6,048 rows.

### 3.5 Fix 3 — RETRACTED, and why

The plan proposed a "member-unique" tier: bind a member call when exactly one member in the project
carries that name. **It was withdrawn before shipping**, because measurement showed it would bind
guesses:

Of **51,290** member calls that would have qualified, **42,957 (83.7%) carry
`typescriptUnresolvedReceiver = 1`** — the analyzer explicitly recorded that it could not prove the
receiver's type. The withdrawal pass refuses exactly those, and its own source states the rule:

> "A method/property spelling on an untyped receiver cannot identify a declaration, **even when the
> project has only one same-named candidate.**"

Binding them would raise the resolved count and lower the graph's honesty — the L-1 defect class
(`errors.New` → `session.New`). The fixture now asserts the **opposite**: an unproven receiver stays
unresolved *and named*.

### 3.6 AB-15 — the gate had the same defect, and a sibling lane closed it

Fix 1a fixed the three WITHDRAWAL paths. It did not touch the P0-2 gate — **this campaign's most
repeated defect shape, a fix that landed at one of N sites.** The gate only ADDED a policy tag, so a row
bound by `r2-bare-name` and then refused still carried `bindingBasis: "r2-bare-name"` with a NULL target:
the store claiming to know how it chose a binding it had just removed. Closed in `d5cb08276` (`tag()`
and Fix 2's declaration now `json_remove` the basis as they write the policy).

Live store after both: **1** contradictory row remains (a `calls`/`trim` row whose basis survived a
non-gate path), **down from 297,065**.

### 3.7 Falsification — every arm proven load-bearing

`script/xl/verify-resolution-fixes.mts` — 10 checks, all passing. Each arm proven by reverting the
change and confirming the gate goes red:

| reverted | result |
|---|---|
| Fix 2 (`AND 1=0` on statement 2b) | **2 FAIL** — `isExternalTarget` null, reason null |
| Fix 1a (drop `json_remove` of basis) | **1 FAIL** — 1 contradictory row |
| Fix 1b (fold field-access back under the external tag) | **1 FAIL** — 1 row tagged external with no external evidence |
| neither | 12 pass |

**A vacuous arm was caught and repaired.** The first Fix 1b arm passed on the BROKEN build, because the
fixture emitted no `isFieldAccess` row at all — a check that cannot fail is not evidence. Adding a
field-read case (`Box.length`) to the fixture made the arm fail on the reverted build and pass on the
fixed one. **Recorded because the same trap is waiting for every future arm.**

Each fix also carries a negative control that passes on a broken build: a relative import must never be
declared external, and a `twice`-declared member must stay unresolved.

### 3.8 Regression check

`script/m65/verify-refresh-resolution.ts` reports 56 failures and
`script/m65/verify-edge-kind-scoping.ts` reports 2. **Both fail with an identical failure set on clean
HEAD** (verified by stashing the work and re-running) — pre-existing and unrelated.
`verify-graph-blindspots.ts` and `verify-import-resolution.ts` pass.

---

## 4. The ambiguous / absent split — why the remaining work is not a resolver rule

The unresolved 306,153 partition by **why** the name did not bind, which is the distinction that decides
whether any name-space rule can touch it:

| verdict | rows | meaning |
|---|---:|---|
| **ambiguous** — the name has 2+ declarations in this project | 184,373 | a name rule may not choose between them |
| **absent** — the name is declared nowhere in this project | 91,517 | nothing to choose |
| **repairable-unique** — exactly one declaration exists | 26,390 | *looks* bindable, and is not |

**The last row is the important one.** Of those 26,390, **24,539 carry a `withdrawn-*` marker** — the
receiver was never proved, so binding by unique name is the guess Fix 3 refused. Only **1,851** lack a
withdrawal marker, and inspecting those shows **1,850 are deliberate gate refusals** (1,214
`refused-external-claim`, 329 `refused-non-code-target-language`, 307 `refused-cross-language-leaf`).

> **The name-space resolver is exhausted: there is no leftover correct binding reachable by name.**

That is why the remaining work is not a resolver rule. The **184,373 ambiguous rows need the receiver's
type** (`arr.push` vs `path.join`); the **91,517 absent rows are mostly platform methods on local
receivers** (`stack.push`, `text.includes`, `"x".padStart`) that a type would also resolve.

---

## 5. The honest ceiling, and the arithmetic that was never reached

`RESOLUTION-FIX-PLAN.md` budgeted a target of 63%. The two partitions **must not be added together**:
the 117,897 containment rows Phase 0 re-derives are NOT in the referential population — they are a
separate type. Only 10,484 of Phase 0's gain is referential.

**Referential only** (582,720 edges, 141,004 bound · 67,769 declared-external · 373,947 unresolved):

| phase | unresolved | resolved + external | share |
|---|---:|---:|---:|
| today | 373,947 | 208,773 | **35.8%** |
| Phase 0 reindex (−10,484) | 363,463 | 219,257 | 37.6% |
| Phase 1 (instrument, −0 rows) | 363,463 | 219,257 | 37.6% |
| Phase 2 external declared (−62,119) | 301,344 | 281,376 | **48.3%** |
| Phase 3 member tier (−16,000) | 285,344 | 297,376 | **51.0%** |

**Whole graph** (775,926 relationships), which is the number a user sees in `bb stats`:

| phase | resolved + external | share |
|---|---:|---:|
| today | 280,268 | 36.1% |
| Phase 0 reindex (+128,381) | 408,649 | **52.7%** |
| Phase 2 (+62,128) | 470,777 | 60.7% |
| Phase 3 (+16,000) | 486,777 | **62.7%** |

**The measured outcome (60.5% whole graph, 48.1% referential) landed where Phase 2 predicted, and Phase
3 — the 63% term — was retracted on evidence (§3.5).** So the honest ceiling reached without guessing
receivers is **~60.5% whole graph / 48.1% referential**, and the arithmetic above is why the remaining
gap needs type inference rather than a name rule.

---

## 6. Go: is "resolved" true? Round 1 → round 2

Instrument: `validation/go-lane/verify-resolved.py`. Corpus: a **219-file consul subset**, module
`github.com/hashicorp/consul`, stores built by the current Go analyzer.

**The receipt discipline, stated first because a join through `source_symbol_id` silently measures a
minority:** `brain_relationship` total **23,730**; every run printed table total, both NULL counts,
resolved-in-table, resolved-surviving-join and JOIN ROW LOSS.

### 6.1 Round 1 — 275 WRONG of 15,798 resolved

Store `data-after`, built before two resolution fixes landed.

| type | resolved | verified OK | WRONG | unverifiable |
|---|---:|---:|---:|---:|
| references | 3,634 | 3,447 | 150 | 37 |
| uses | 3,632 | 1,328 | 84 | 2,220 |
| contains | 3,350 | 3,350 | 0 | 0 |
| instantiates | 2,102 | 2,052 | 41 | 9 |
| calls | 1,660 | 1,486 | 0 | 174 |
| exports | 1,388 | 1,358 | 0 | 30 |
| mixes_in / implements / extends / overrides | 32 | 0 | 0 | 32 |
| **total** | **15,798** | **13,021** | **275** | **2,502** |

`mixes_in`/`implements`/`extends`/`overrides` were reported but labelled **unverifiable by this pass**
rather than folded into a number that would misdescribe them — their semantics differ enough that
borrowing the usage-site rule would produce a confident fiction.

**Every bad binding is a name collision, not a leaf/link confusion:** of 11,021 rows carrying a dotted
expression, **0** bind a target whose name differs from the leaf the source wrote. The resolver picked
the right *name* and the wrong *declaration*.

### 6.2 Round 2 — 188 WRONG of 15,637, and a false negative in the instrument

Round 1's numbers were stale: two fixes landed after that store was built — the r1 scoping ordering fix
`4b4288db5` and the C-family linkage guard `f98c7fa77`. Round 2 measured current code. Store provenance,
because an undated store is not evidence: `data-cur219` built 2026-12-07 23:50 at HEAD `6574bd417`;
round-1 store `data-after` built 21:01, i.e. **before both fixes**.

| type | resolved | verified OK | WRONG | unverifiable |
|---|---:|---:|---:|---:|
| references | 3,590 | 3,431 | 117 | 42 |
| uses | 3,534 | 1,210 | 49 | 2,275 |
| contains | 3,350 | 3,350 | 0 | 0 |
| instantiates | 2,083 | 2,052 | 22 | 9 |
| calls | 1,660 | 1,486 | 0 | 174 |
| exports | 1,388 | 1,358 | 0 | 30 |
| mixes_in / implements / extends / overrides | 32 | 0 | 0 | 32 |
| **total** | **15,637** | **12,887** | **188** | **2,562** |

**These supersede an earlier draft of this table that said 183 / 13,020 / 2,434.** The difference is a
**false negative in this instrument that the guard exposed**: on
`func (l *Listener) getListener() net.Listener {` the audit scored the BARE receiver-type `Listener`
above the QUALIFIED `net.Listener`, judged the in-package receiver, and returned OK — never examining
the external selector the row is about. **A qualified occurrence carries stronger evidence than a bare
one** (the qualifier decides the package), so it is now preferred. Five rows moved from OK to WRONG.
**The number I should have reported was 188**, and the correction is published rather than swapped in
silently.

### 6.3 What moved, and why

| type | WRONG before | WRONG now | delta |
|---|---:|---:|---:|
| uses | 84 | 49 | −35 |
| references | 150 | 117 | −33 |
| instantiates | 41 | 22 | −19 |
| calls / contains / exports | 0 | 0 | 0 |
| **total** | **275** | **188** | **−87** |

Resolved total fell **15,798 → 15,637**, a drop of exactly **161** — the rows the locality decline now
correctly withdraws instead of leaving a cross-package binding standing. The lead's finding that this
was snapshot-only is confirmed: on current code those rows are no longer bound at all, so they cannot be
counted as either correct or wrong. **They moved out of the population, which is the right repair.**

**WRONG share of resolved fell from 1.74% to 1.20%.**

### 6.4 Shape A survives the r1 fix — 65 rows, and the store query cannot see them

The open question was whether the r1 scoping pass already covers "stdlib-qualified reference bound to a
project symbol". **It does not.** On the current-code store: `SHAPE A COUNT: 65` (instantiates 4,
references 61). Reproducer: `validation/go-lane/shape-a-repro.py`.

### 6.5 The `uses` ceiling — 8 of 2,119 name no project member, 66.7% ambiguous

`uses` is the lane where the residue is genuinely hard: **8 of 2,119** `uses` rows name no project
member at all, and **66.7%** of the remainder are ambiguous. This is the type where the ceiling is a
property of the language's namespace semantics, not of the resolver.

---

## 7. Bash: is "resolved" the right symbol, and can `source` reachability decide it

Two questions, both measured on external corpora in isolated stores. Corpora: **consul (287 shell
files)** and **nomad (77)**, extracted under `.tmp-bash-lane/` from `.corpus/`, indexed with
`BB_DATA_DIR` pointing at a workspace-local store — **the main store was never written**. Rebuilt with
the current binary (`--force` then `--post`) before measuring, because earlier stores predated 8+ landed
fixes.

### 7.1 Why bash needs its own verifier

A command is a **bare word**: `run_it` at line start is a call, `x=run_it` an assignment, `echo run_it`
an argument. A substring test is therefore worthless, **and it was measured to be exactly worthless** —
"name appears on the line" returns **4,304 of 4,304 (100%)**, the signature of a test that cannot fail.
The checker asks a positional question instead: is the name in **command position** (line start, or
after `; & | ( { ! ?` backtick `$(` `then do else elif if while until`, or a case arm's `)`).

### 7.2 The measurement

| corpora | resolved | verified OK | WRONG | unverifiable |
|---|---:|---:|---:|---:|
| consul | 4,304 | 3,309 (76.9%) | 11 | 984 |
| nomad | 948 | 916 (96.6%) | 6 | 26 |

Per type, consul: `uses` 1729/1717/3/9 · `contains` 1022/1022/0/0 · `calls` 1498/518/8/972 · `exports`
29/26/0/3 · `part_of` 22/22/0/0 · `references` 4/4/0/0.

**Unverifiable carries a named reason, never a silent OK:** `cross-file-call-needs-source-chain` 970,
`arithmetic-or-test-context` 9, `trap-handler-command-string` 2, `line-is-not-an-export-statement` 3.

**Receipt discipline:** every run prints table total, both NULL counts, resolved-in-table,
resolved-surviving-join and JOIN ROW LOSS. **Measured join loss: 0 of 4,304.** This matters because
`source_symbol_id` is NULL for a large share of rows in a general store and a silent join there measures
a minority.

### 7.3 The WRONG population — one defect class

All **17** rows are a **POSIX binary bound to a shell variable of the same name**:

- `CONSUL_RELEASE_DATE="…$(date +%Y)"` → `date` (variable) in an unrelated release script — 5 rows
- `hostname=$(hostname)` → `hostname` (variable), `ip=$(ip route get 1)` → `ip` — 4 rows
- `$(id -u)` → `id` (variable) in a JIRA script — 3 rows

A second shape (a `uses` binding a FUNCTION while a same-file `local` of that name exists but was never
published — `ui_version`, `ui_logo_type`) is a **publication** bug, not a binding bug, and is out of
scope for this lane. Stated so it is not silently folded in.

### 7.4 Falsification, including the checker catching itself

1. Neutralizing every WRONG verdict fails **6** self-test arms and reports 0 WRONG on the corpus.
2. Seeding 3 known-wrong rows into a store copy moves WRONG **11 → 14**, exactly +3.
3. **The corpus cross-check caught the checker itself**: 17 of an early 20 `uses` WRONG were bare names
   inside `(( ))`/`[[ ]]`; the trap-handler and backtick rows were bound *correctly*. Each is now a
   self-test **NEGATIVE control**, so the WRONG column cannot grow by misreading a valid construct.

Also fixed while measuring: `isAssignmentTo` and `isSourceLine` anchored on `^` and so missed every
indented body line (**202** and **12** rows). After: `contains`/`part_of`/`references` verify **100%**.

### 7.5 The command-substitution refusal

**Invariant.** `$(cmd)` or a backtick invokes a COMMAND, never a variable. `$(x)` runs the command `x`
off PATH; it does not expand the variable `x` (that needs `$x`). So a `calls` row whose reference site
is inside a command substitution and whose target symbol is a `variable`/`constant` is **provably
wrong** — decidable from the source line plus the target's symbol type, with no receiver typing, no
PATH, no execution.

### 7.6 The `source` reachability prize, decomposed — and why it is not a "verified" stamp

The lane's third section measured the `source` reachability prize and decomposed it. **It was
deliberately NOT wired as a "verified" stamp**, and the reason is recorded there: reachability narrows
the candidate set but does not decide a binding, and stamping it verified would be the same class of
defect as `confidence` = the literal 0.9.

---

## 8. Cross-language: "878" is not an answer, and 18 of 18 are fixtures

### 8.1 The claim that was published

Six commits reported cross-language as landed, with a closed vocabulary of eight bridge mechanisms and
"21/21 fixtures RED". The live store marks **18** of 783,725 edges `is_cross_language=1`:

```
import-path                2
subprocess                12
http-contract              2
generated-code             1
ffi                        1
include-chain              0
macro-include-binding      0
macro-expansion            0
```

That table was read as "five mechanisms work". **It does not say that.**

### 8.2 The measurement that settles it

Every one of the 18 marked rows, joined to both endpoint files:

```
import-path      typescript->javascript  test/fixtures/polyglot/ts-js/src/checkou…
import-path      typescript->javascript  test/fixtures/polyglot/ts-js/src/checkou…
generated-code   python->protobuf        validation/cross-language-fixtures/bridg…
subprocess       typescript->bash        script/m14/completion-gate.ts
subprocess       typescript->bash        script/m14/erlang-extended-census.ts
subprocess       typescript->bash        script/m14/javascript-arm.ts  (×2)
subprocess       typescript->bash        script/m14/javascript-overrides-scope.ts
subprocess       typescript->bash        script/m14/php-population.ts
subprocess       javascript->typescript  script/m14/refresh-incoming-lane.cjs
subprocess       python->typescript      script/m14/python-implements-mutants.py  (×2)
subprocess       typescript->javascript  script/m25/run-vscode-e2e.mts
subprocess       markdown->typescript    validation/m14/proposals/clean-residual-…
subprocess       typescript->python      validation/cross-language-fixtures/bridg…
ffi              csharp->c              validation/cross-language-fixtures/bridg…
http-contract    python->csharp          validation/cross-language-fixtures/bridg…  (×2)
```

```
marked rows touching fixture/validation/script paths:  18 of 18
marked rows in REAL product source:                     0 of 18
```

**18 of 18 are fixtures. 0 are product source.** The languages are genuinely different (18/18 `DIFF`,
0 `SAME`, 0 `UNKNOWN`) — so the *label* is not lying about the pair. **The population is lying about the
product.** Every hand-off the detector reports is between two files that exist to test the detector.

### 8.3 The trap: 878 looks like the answer

An ancestor query counts **878 edges whose two endpoints are BOTH resolved and name DIFFERENT known
languages**:

```
calls 718 · instantiates 89 · references 39 · uses 31 · implements 1  =  878
```

**878 is not the answer.** Measured against the evidence a bridge must cite:

```
878 real different-language edges
...source file HAS an import row naming the target file:   0
...carry any bridge_mechanism other than name-resolution: 876 name-resolution only
```

**Zero of the 878 is named by an import row of its source file.** They are edges between symbols whose
*names* coincide across a language boundary — the exact class the campaign already named and refused
(`crossLanguageStorable`, `parallel-indexer.ts:4385`: a mechanism must rest on a record the index
actually holds, and `name-resolution` is deliberately withheld). **Marking those 878 would be the
defect, not the fix** — the same shape as `confidence` = the literal 0.9 and `context` = 0.00% before
`8bda1014d`. **The correct number is 0, and 0 is honest.**

### 8.4 Why the real population is 0 — the measured precondition

A cross-language bridge needs include-shaped import rows to walk:

```
brain_import total rows                          33,047
...resolved to a symbol                           9,074
...include-shaped (.h/.hpp/.inc)                      5
C/C++ files in the index                             20   (c 15, cpp 5)
```

**5 include rows across 20 C/C++ files in a 7,346-file corpus.** `include-chain`,
`macro-include-binding` and `macro-expansion` are 0 for a structural reason, not a code defect: there is
nothing to walk. This matches the ledger's own note that on aspnetcore, of 941 cross-language edges only
**14** are named by a direct include while **889** are reached by a chain — the chain is the backbone,
and here the precondition for it does not exist.

### 8.5 What is therefore TRUE, stated as a verdict

| claim | verdict |
|---|---|
| "cross-language works" | **REFUTED** — 0 product hand-offs |
| "18 marked edges are real" | **REFUTED** — all 18 are fixtures (`91ca1307b`) |
| "878 real different-language edges exist" | **NOT an evidence claim** — 0 of 878 named by an import row |
| the four bridges are implemented and their fixtures go RED | **TRUE** |
| the product detects real product hand-offs | **FALSE — 0** |

### 8.6 What a fix actually requires

Not a bridge edit — a **resolver precondition**. Either:

1. record include-shaped `brain_import` rows for the 20 C/C++ files (needs the C/C++ analyzer to emit
   `#include` as an import row), then `include-chain` can walk them; or
2. state cross-language as **0 and unsupported on this corpus**, and stop counting fixture rows as
   coverage.

Option 2 is the honest default until option 1 exists. **RQ-3 is PARTIAL with a measured 0.** It must
never again be summarised as "18 edges" or "1,191 hand-offs".

### 8.7 The same question asked of `confidence` — and it is the same answer

The cross-language finding explicitly re-asked the owner's question of the `confidence` column and got
the same shape: `confidence` was populated on 100% of calls while **459,735 of 463,461 (99.20%)** sat at
the literal `0.9` (`real-typescript-analyzer.ts:5628`) — **a field reporting the constant it was
initialised to**, which is the definition of asserting a measurement never taken. The general defect
this exposes is **the campaign's own named class, at the top level**: a field's label and a field's
content are two different populations.

---

## 9. The top-15 lanes, and the one claim that store cannot verify

`RESOLUTION-REVIEW-2026-12-05.md`. Lanes ranked by **unresolved referential edges** — name-lookup edges
the resolver had to decide about and did not.

| # | lane | edges emitted | bound | external | unresolved | unres % | referential | repairable | ambiguous | absent |
|--:|---|--:|--:|--:|--:|--:|--:|--:|--:|--:|
| 1 | **typescript** | 617,870 | 174,742 | 84,999 | 358,129 | 58.0% | **358,059** | 30,501 | 240,891 | 83,226 |
| 2 | **javascript** | 13,523 | 1,551 | 1,485 | 10,487 | 77.5% | **10,486** | 538 | 5,824 | 3,987 |
| 3 | **graphql** | 12,524 | 8,436 | 0 | 4,088 | 32.6% | **4,088** | 1 | 23 | 4,064 |
| 4 | **bash** | 7,776 | 5,574 | 0 | 2,202 | 28.3% | **2,202** | 109 | 1,239 | 854 |
| 5 | **python** | 2,619 | 643 | 733 | 1,243 | 47.5% | **1,243** | 156 | 590 | 493 |
| 6 | **markdown** | 25,300 | 3 | 0 | 25,297 | 100.0% | **458** | 268 | 15 | 175 |
| 7 | **java** | 791 | 223 | 220 | 348 | 44.0% | **345** | 20 | 67 | 256 |
| 8 | **lua** | 579 | 337 | 0 | 242 | 41.8% | **166** | 6 | 73 | 87 |
| 9 | **rust** | 98 | 39 | 0 | 59 | 60.2% | **58** | 2 | 27 | 25 |
| 10 | **groovy** | 70 | 20 | 0 | 50 | 71.4% | **50** | 4 | 18 | 25 |
| 11 | **c** | 454 | 415 | 0 | 39 | 8.6% | **39** | 0 | 11 | 28 |
| 12 | **r** | 72 | 33 | 0 | 39 | 54.2% | **39** | 6 | 8 | 25 |
| 13 | **csharp** | 175 | 130 | 0 | 45 | 25.7% | **34** | 0 | 2 | 22 |
| 14 | **scala** | 78 | 49 | 0 | 29 | 37.2% | **29** | 1 | 1 | 26 |
| 15 | **cpp** | 27 | 12 | 0 | 15 | 55.6% | **15** | 0 | 2 | 8 |

Lanes 16–20, same columns, so the cut at 15 is visible rather than implied: `php` 14 → 12 referential
(1 repairable) · `ruby` 13 → 12 (1) · `tsx` 12 → 11 (0) · `haskell` 12 → 10 (1) · `go` 11 → 7 (1).

**The fleet total, reconciled:** 775,926 edges = 495,658 unresolved + 192,811 bound + 87,457 external.
The unresolved population splits **118,032 `contains`** + **373,947 referential** + **3,612 other types**
(imports/exports/extends/overrides/implements). The 373,947 splits **31,626 repairable** + **248,831
ambiguous** + **93,482 absent** (8 rows unclassified).

### 9.1 Store vintage — the one caveat that changes how to read the table

The live store was written *before* the Dec-5 resolution wave: `brain_index_status.generatedAt` =
**2026-12-04 22:03Z**. Every figure in this section is therefore a measurement of the resolver **as it
was**, not as HEAD is. **R166 already established that the wave produced +0.0% resolution on 7 of 8
lanes and +1.0% on java as an arm-population artifact**, so the ranking survives; but **any lane
claiming headroom must re-measure after a fresh index.**

### 9.2 The one claim that store cannot verify: L-2 containment

`RESOLUTION-REVIEW-2026-12-05.md` §5 states plainly what it cannot verify. L-2 containment was
subsequently fixed (`14217ff4a`) and independently confirmed — **118,032 dangling `contains` edges → 219**
(§3.1) — but the *review* could not confirm it, and the distinction between "fixed and verified" and
"fixed and claimed" is the one this campaign kept having to make.

---

## 10. What this audit set established

1. **A resolution count is not a quality measure.** "Bound" counts a name guess and a proven fact
   identically; only a source-level re-read separates them, and on the Go lane that separation found
   **188 wrong of 15,637** — a number invisible to every store query.
2. **An instrument can lie in the direction of reassurance.** The Go audit's own first draft scored a
   qualified external selector as OK because it preferred the bare receiver; the fix moved **five rows
   from OK to WRONG**, and the correction was published rather than quietly applied. The bash verifier's
   substring test was **100% wrong and 100% silent** (4,304 of 4,304), because it could not fail.
3. **The honest number is sometimes 0.** Cross-language has 0 product hand-offs; 0 is the correct answer
   and marking the 878 name-collision edges would have been the defect. A campaign that reports a
   measured zero is more trustworthy than one that reports an unmeasured 18.
4. **A retracted fix is a successful measurement.** Fix 3 would have raised the resolved count by 16,000
   and bound guesses on 83.7% of its population. Withdrawing it on evidence is the campaign working.
5. **The remaining gap is a type-inference problem, not a name-resolution problem.** 184,373 ambiguous
   rows need the receiver's type; 91,517 absent rows are mostly platform methods that a type would
   resolve. **The name-space resolver is exhausted** — there is no leftover correct binding reachable by
   name.
