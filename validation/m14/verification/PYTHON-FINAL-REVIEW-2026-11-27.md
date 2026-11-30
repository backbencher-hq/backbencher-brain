# PYTHON — FINAL REVIEW (2026-11-27)

Scope: `src/ast/real-python-analyzer.ts`, its decision record, its instruments and its fixtures.
This is the last review of the lane. Everything below is a measurement with the command that
produced it; nothing is asserted from a document that is not in this checkout (see §8).

## 0. Where the lane stands, in one screen (read this first)

**Numbers on the tree that ships** — arbiter over 11,489 files (`python-gate-type-alias-2026-11-27.log`):

| | |
|---|---|
| edges | **1,328,464** |
| resolved | **578,304** |
| ambiguous (declaration-level) | 368,245 |
| unresolved | 208,546 |
| extOK / ext? / **extFAIL** | 131,499 / 28,824 / **0** |
| bindOK / bind? / **bindFAIL** | 13,046 / 0 / **0** |
| causeOK / **causeFAIL** | 0 / **0** |

**Accuracy, not just resolution** — the independent oracle over five real applications:
`wagtail` 1,316 files · `gql-saleor` 4,333 · `ansible` 590 · `sqlalchemy` 258 · `cython/Cython` 125 —
**0 missing / 0 unexplained in every label, ~550,000 edges**, plus the 80-file fixture corpus and
`requests/src`.

**Closed this round, each with its price**: PY-D36 (four emission rules) · PY-D37/38 (`case` binders, the
match-parse boundary) · PY-D39 (cross-file `super()`) · PY-D40 (dotted decorators) · PY-D41 (`contains`
identity, **53 → 0**) · PY-D42 (conditional imports, 79 rows) · PY-D44 (`cast`/`TypeVar`, **+534 edges**)
· PY-D45 (PEP 695 aliases) · three instrument repairs (verdict staleness, mutant pre-flight, the D3
classifier) · one-command verification.

**Landed on the INDEXED arm this round** (measured, not argued): PY-D47 — a qualified base claimed only
where the index proves it ambiguous (`extends` ambiguous 2,226 → 2,086, bindOK 83 → 223, bindFAIL 0) ·
PY-D50 — a relative import's binding claimed only where the name model has no answer (ambiguous
152,635 → **150,847**, bindOK 12,489 → **14,277**, resolved unchanged, bindFAIL 0, after two refuted
iterations and a gate fix) · PY-D51 — a `super()` owner that names no single class is withheld
(resolved **+11**, unresolved −34).

**Declined with their populations** — PY-D46 (type comments: not in the tree) · PY-D48 (function-local
imports: 23 rows). §3.20 states the single wall the rest of them shared before the indexed arm was run.

**What is left, and how it is priced**: the indexed arm was run this round (§3.21) — `--repo=` re-measures
whole repositories, so it costs ~25 minutes rather than a fleet slot — and it moved resolved
**+10,100**, ext? −7,458, extFAIL 0 on two repositories. The remaining residual is dominated by the
42,241-row `imports` class (86.8% external modules that need the complete index to claim, 12.9% project
code that needs the store's module channel, §3.16) and by name-model ambiguity in a runtime-typed
language.

**How to verify any of this in one command**: `bash script/m14/python-verify-all.sh`
(`--with-mutants`, `--with-arbiter` for the expensive halves) → `GREEN — 14 instrument(s) passed`.

## 1. The population, and why two runs are enough

| | |
|---|---|
| corpus root | `/home/ishaq2321/bb_tests/repositories` (199 repositories, 11,312 `.py` files) |
| admitted | `python py,pyi,pyw` — **11,489 parsed of 11,489 sampled**, 49 repos, 0 parse failures, 0 degraded |
| excluded | 2,533 tracked-but-absent/unreadable + 1 over the 1 MB cap |
| arbiter | `script/m14/incoming-gate.ts` (production's resolution rules, modelled; project-scoped) |
| before | `validation/m14/measurements/python-gate-before-2026-11-27.log` |
| after | `validation/m14/measurements/python-gate-after-2026-11-27.log` |

Command, identical for both runs:

```
BB_CORPUS_ROOT=/home/ishaq2321/bb_tests/repositories \
  bun run script/m14/incoming-gate.ts python py,pyi,pyw 0
```

The gate's own self-test passed in both runs ("control fired"), and both report `extFAIL 0 ·
bindFAIL 0 · causeFAIL 0` — no claim anywhere in the lane was refuted by the project.

## 2. Before / after, per label (project scope — the scope production resolves in)

| type | edges | resolved | ambiguous | unresolved | extOK | ext? |
|---|---|---|---|---|---|---|
| calls | 535,016 → **535,420** | 190,149 → **190,448** | 161,969 → 161,969 | 99,015 → 99,120 | 54,354 → 54,354 | 16,483 → 16,483 |
| uses | 389,979 → 389,979 | 132,031 → 132,029 | 187,835 → 187,835 | 49,466 → 49,468 | 16,735 → 16,735 | 3,912 → 3,912 |
| contains | 135,658 → 135,658 | 135,605 → 135,605 | 0 → 0 | 53 → 53 | — | — |
| imports | 99,825 → 99,825 | 26,458 → 26,458 | 8,814 → 8,814 | 42,241 → 42,241 | 22,243 → 22,243 | 69 → 69 |
| references | 61,955 → 61,955 | 26,455 → 26,455 | 5,968 → 5,968 | 2,357 → 2,357 | 20,452 → 20,452 | 6,723 → 6,723 |
| exports | 3,043 → 3,043 | 2,751 → 2,751 | 279 → 279 | 13 → 13 | — | — |
| extends | 22,803 → 22,803 | 15,984 → 15,984 | 2,640 → 2,640 | 55 → 55 | 3,815 → 3,815 | 309 → 309 |
| implements | 363 → 363 | 209 → 209 | 0 → 0 | 3 → 3 | 41 → 41 | 110 → 110 |
| overrides | 33,483 → 33,483 | 33,483 → 33,483 | 0 → 0 | 0 → 0 | — | — |
| instantiates | 13,134 → 13,134 | 13,134 → 13,134 | 0 → 0 | 0 → 0 | — | — |
| decorates | 32,257 → 32,257 | 1,468 → 1,468 | 651 → 651 | 15,317 → 15,317 | 13,678 → 13,678 | 1,143 → 1,143 |
| **TOTAL** | 1,327,516 → **1,327,920** | 577,727 → **578,024** | 368,156 → 368,156 | 208,520 → 208,627 | 131,318 → 131,318 | 28,749 → 28,749 |

The owner channel, whose rows are the ones this round moved:

```
before  owner rows 156,264 · resolved 96,404 · declined 59,860 (direct 69,700 · noMember 47,139
        · inherited 20,695 · chainAmbiguous 9,852 · sameKindDuplicate 6,009 · ownerAmbiguous 2,763)
after   owner rows 157,111 · resolved 97,144 · declined 59,967 (direct 70,433 · noMember 47,139
        · inherited 20,695 · chainAmbiguous 9,852 · sameKindDuplicate 6,016 · ownerAmbiguous 2,870)
```

**Read honestly.** The round adds 404 relationships that did not exist (+2,198 explicit dunder
call sites were priced; 404 is the subset whose owning class this file can PROVE), converts 732
owner-carrying rows from a name coincidence to a proven member, and costs 107 rows
(`ownerAmbiguous` 2,763 → 2,870) where the DECLARING class's name is declared more than once in
the project, so the store's owner channel declines a name it cannot disambiguate. Ambiguity is
unchanged. `contains` and `overrides` remain fully resolved; `extFAIL` remains 0.

## 3. The four rules this round added, each priced before it was written

### 3.1 `super().member` carries `metadata.owner` (`ownerEvidence: "super"`)

`super()` is an instruction to continue the MRO after the enclosing class, so the member it names
is decided by the hierarchy — and in one file that hierarchy is closed. The analyzer publishes the
first class after the enclosing declaration (base order, depth first, positional like
`exactBaseKey`) that DECLARES the member.

Price (corpus grep, whole admitted set): **2,807 `super().` sites**, **1,322** of them
`super().__init__(`, **2,198** explicit dunder-member calls of any spelling. None produced an
edge before (see 3.2). Of the 2,807, **404** get an owner: the rest name a member of a base this
file does not declare (Django/SQLAlchemy/`unittest` hierarchies), which is the refusal that keeps
a wrong owner out of the store.

Refusals: a QUALIFIED base (`unittest.TestCase`) is never walked (another module, unread); a base
this file does not declare is never walked; a member no in-file class in the chain declares gets
no owner; `super(C, self)` continues after `C`.

Fixture `python/super-method-owner` (7 rows: four owned, one chained through a base that declares
nothing, three refusals — including a LOCAL `class TestCase`, which is what makes the
qualified-base refusal falsifiable rather than vacuous). Mutants
`round19/super-owner-dropped`, `round19/super-chain-shallow`, `round19/super-qualified-base-walked`
— all CAUGHT.

### 3.2 An EXPLICIT dunder call is a call where its owner is proven

`if (targetName.startsWith("__") && targetName.endsWith("__")) return` dropped 2,198 explicit
magic-method calls. Its justification — a dunder is protocol surface invoked BY the interpreter —
is true of an implicit invocation and false of `super().__init__(a)`, which names a method this
lane publishes as a symbol. The rule now emits the edge when the owner is proven (the `super()`
proof names the declaring class; for `self`/`cls` the enclosing declaration or an in-file ancestor
must carry the method) and keeps the old refusal otherwise. `self.__class__()` is refused
entirely: `__class__` is interpreter-provided, declared by nothing, and an owner-carrying row for
it makes the store withdraw the name binding and then decline.

Fixture `python/super-method-owner`; mutant `round19/dunder-callee-filter-restored` — CAUGHT.

### 3.3 An enum member is a VALUE EXPRESSION, not a literal

CPython asked first:

```
class E(Enum): A = 1; C = ~1; D = "x".upper(); F = len([1,2]); G = 1 + 2
list(E.__members__)              -> ['A', 'C', 'D', 'F', 'G']
class F2(Flag): r = 1; w = 2; rw = r | w   -> ['r','w','rw']
class P(Enum): v = 1; p = property(...); s = staticmethod(...); c = classmethod(...)  -> ['v']
class Fn(Enum): x = lambda: 1; y = 3      -> ['y']
```

The lane's old rule was a closed allowlist of LITERAL node types (plus a signed numeric and the
container spellings), so every COMPUTED value — including `rw = r | w`, the commonest non-literal
enum value in python — published no member and no `contains` edge. The rule is now the
interpreter's: any assignment in an enum body is a member unless the name is
`__dunder__`/`_sunder_` or the value is a DESCRIPTOR or a FUNCTION. The two predicates the old
rule needed (`signedNumeric`, `literalContainer`) were deleted rather than left reading as if they
still decided something. The fixture that pinned the WRONG side of this boundary
(`reserved-endpoint-qualification`'s `inverted`/`negated` forbids) was corrected and now pins both
halves — computed values ARE members, descriptors are NOT. Mutants
`round19/enum-value-allowlist-restored`, `round19/enum-descriptor-rule-dropped` — CAUGHT.

### 3.4 A binding in a class HEADER is not a member

Python evaluates a class's base list and decorators in the ENCLOSING scope, so
`class Aliased(x := make_base())` binds `x` for the module and `Aliased.x` does not resolve. The
walk enters the class node before it descends the header, so the walrus target was published as a
class Property with a `contains` edge the source does not support. Found by the lane's own
independent differential — the one instrument that can see a FABRICATED member. The binding is now
published where the language puts it (module Variable, or a Property of the enclosing CLASS when
the class is nested in another class's body; nothing at all inside a function).
Price: `grep -rnE '^class [A-Za-z_][A-Za-z0-9_]*\([^)]*:='` over the corpus is **0** sites and a
walrus in a decorator is **0** more, so the fixture is the whole observed population. Mutant
`round19/class-header-binding-is-a-member` — CAUGHT.

### 3.5 A `case` pattern binds names — and a grammar boundary found while pinning it (PY-D37, PY-D38)

A `match` written directly in a module or class body binds its captures in that namespace, exactly
as a `for` target does; round 12 priced `for`/`with`/`except` and stopped there. `case` captures
published nothing, so a read of `direction` had no declaration and `C.px` did not exist.

Price, before the rule was written: an `ast.parse` walk of the whole admitted corpus visiting only
MODULE and CLASS bodies reads **0 sites** (the construct appears 464 times and every one is inside
a function, where a capture is a local this lane never publishes). So the fixture is the entire
observed population and the blast radius is declared rather than assumed.

The reader handles the pinned wasm's own shapes: a one-identifier `dotted_name` is a capture; a two
identifier one (`Color.RED`) is an ATTRIBUTE pattern and binds nothing; `splat_pattern` covers `*x`
and `**x`; `as_pattern`'s last child is the alias; `class_pattern`'s first child is the CLASS being
matched and a `keyword_pattern`'s first child is the LABEL — neither binds; `_` is the wildcard.
Ground truth is CPython `exec` + `vars()` on the fixture, every subject chosen so it MATCHES.

**The boundary this fixture exposed.** The first draft used `match ["go", "north"]:` with a case
body starting with a call — and `direction` silently vanished. The cause is the grammar, not the
rule: the parser reads `match[...]` as a SUBSCRIPT and the statement becomes an annotated
assignment, so there is no `match_statement` node at all and `hasError` is **false**. Declared, not
patched, after measuring both arms independently (CPython `ast` vs `ASTEngine.parseTree`): **81
`match` nodes, 81 `match_statement` nodes, 0 loss** over the corpus, with subject kinds
Name/Attribute/Call/Dict/Subscript/ListComp/NamedExpr and no list or tuple display. The exit
condition is an instrument, `script/m14/python-match-parse.py`, which exits 1 the moment the counts
diverge.

**Two numbers that moved and the one thing not closed.** The regenerated artefact reads
**208,126 symbols** against 208,124 in the previous one (+2) with the SAME 1,327,920 relationships.
Both candidate mechanisms were checked against the CPython-parseable population and BOTH are zero
there: no module/class-scope `match` node exists (0 sites) and no `Enum`-body value newly passes
the widened rule (0 sites). The only population where a mechanism could fire unmeasured is the five
corpus files CPython REJECTS that carry `match`/`case` text — Cython's `test_patma.py`,
`test_tstring.py`, `test_templatelib.py`, and nvim-treesitter's `match_case.py` and
`pattern_matching.py` — and probing those five for `boundByBinder` symbols returns none either. So
the +2 is DECLARED OPEN rather than explained: it is two symbols across 11,489 files with every
relationship count identical, and naming a cause I have not measured would be the kind of
plausible-sounding attribution this lane's contract forbids.

Checks this item added to the record: fixtures **78 pass / 0 fail**; mutants **75 caught / 0
survived / 0 not applied** (one SURVIVOR was found and fixed *in the fixture* rather than excused:
the attribute-pattern refusal was only visible at module scope, where the runner compares no
relationship — the fixture gained a class-scope copy); the differential reads **0 / 0 on all 42
corpus files containing a `match` statement** (5,955 edges).

### 3.6 The file boundary was the last cause of a silent `super()` owner

The owner channel proved `super().m()`'s class by walking the hierarchy **inside one file**, which
is where `super()` is decided and where the evidence is complete. It stopped there for a reason
that was never a reason: a class whose base is IMPORTED has an empty in-file chain, so the walk had
nothing to descend. Priced on the corpus: **2,807 `super().` sites, 404 proving an owner inside
their own file** — the other **2,403** were silent because of the file boundary and nothing else.

`context.projectIndex` already holds the project's declarations, so the walk continues through
`typeMembers`/`typeBases` under four guards, each one a refusal rather than a guess:

| guard | what it stops |
|---|---|
| `complete === true` | a sampled index cannot prove a base is absent from the files it never saw |
| `symbolCounts === 1` | a name declared twice identifies no single class — the false-binding class this lane already refused |
| `typeKinds === "class"` | a name the project declares as a function, or a kind it could not settle, is never named |
| bare names only | the maps are bare-name keyed and carry no module identity, so `mod.Base` stays refused even when the project declares exactly one `Base` |

Breadth-first over `typeBases`, depth-bounded at 8 and cycle-safe; an in-file base that declares the
member always wins, because the project arm answers only where the file could not.

**The probe is proved fail-able, guard by guard.** `project-index-super-owner.mts` (13 checks over a
synthetic 6-file project) was run against four mutations, one guard removed at a time, and each
failed its OWN check: complete → G, uniqueness → D, kind → H, qualified → E. A fifth mutation
deleted an ancestor-hop line that looked necessary and changed **nothing** — 13/13 either way,
because the recursion already hands the question to the project at the first base the file does not
declare. The line was **deleted** rather than kept as decoration, and the measurement sits in a
comment where it stood. That is the useful direction for a mutation: a survivor is evidence about
the CODE, not just about the test.

NO-INDEX OUTPUT IS BYTE-IDENTICAL, and this is not a claim from reading the guard: the flat
fixtures are 78 pass, and the independent differential reads **0 missing / 0 unexplained on all
eleven types** over the fixtures (975 edges), `requests/src` (19 files, 2,433 edges) and
`sqlalchemy/lib/sqlalchemy/orm` (38 files, 21,338 edges) — the corpus arms build no complete index,
so what they exercised here is the no-op path, and the no-op path is what they measured.

What this does NOT do, declared: the store's owner channel is still the place the owner becomes an
edge (`src/ast/member-owner-resolution.ts`, Lead-owned), and this arm only supplies the evidence
class the emission site already reads. The 2,403 sites are priced, not counted as closed, until the
indexed arm (§10) is run on a real project and the arbiter prices the owner channel again.

### 3.7 Dotted decorators: the claim was wrong for the SHAPE, not for the dependency

Every dotted decorator (`@t.overload`, `@patch.object`, `@timeout.timeout`) is a member of a MODULE, and
its target is the chain as written — so the arbiter verified it through the target's OWNER, the module
root. Any project that publishes a symbol spelled `t` then refuted a claim that was true, and on the
whole-population indexed arm that produced **4,370 refuted claims, every refuted claim in this lane**.
The lane's answer was to stop claiming, which left **15,317** dotted decorator rows unresolved.

The claim that fits the shape is `moduleNamespace` — the kind the imports pass already uses — because a
module is a file/directory space rather than a declaration space. Its arbitration is
**verify-never-refute**: a module the project turns out to ship reads `ext?`, never a refutation, so
`extFAIL` cannot rise by construction. It fires only with both pieces of evidence: the root is bound by
an import in this file (not conditional, not shadowed at the decorator's line), **and** a complete index
proves the imported module is `third-party`.

`project-index-dotted-decorator.mts` pins it with **8 checks**, proved fail-able in both directions:
removing the third-party gate fails C, B and all three fail-closed checks; restoring the blanket refusal
fails A and F. Case **F** is the exercise's point — the fixture project declares a symbol named exactly
`t`, which is precisely what refuted the old owner claim, and the module claim is unaffected.

**Priced, not closed.** On a 225-file, three-directory sample, **30 of 298** dotted decorators (10.1%)
gain the claim. That number is **sample-scoped and declared as such**: each index saw one directory of a
repository, so a module the project ships elsewhere reads `third-party` here and a full-population arm
would demote that row to `ext?`. Without the indexed arm (§10) the honest statement is that the rule is
in place, fail-closed, and its yield on the real population is unmeasured.

### 3.8 The whole population, re-read after both arms landed

The arbiter was re-run on the FULL population with the code as it now stands:

```
BB_CORPUS_ROOT=<corpus-root>/bb_tests/repositories bun run \
  script/m14/incoming-gate.ts python py,pyi,pyw 0 --dump
```

Log: `validation/m14/measurements/python-gate-after-projarm-2026-11-27.log`. The reading is
**byte-identical to the pair recorded in §2**: 1,327,920 edges, **578,024 resolved**, 368,156
ambiguous, 208,627 unresolved, extOK 131,318, ext? 28,749, **extFAIL 0**, bindFAIL 0, causeFAIL 0.
That is the no-regression statement for PY-D39 and PY-D40 at whole-population scope, and it is stronger
than the fixture run because it covers 11,489 files rather than 78.

Two things in that reading are worth naming rather than leaving to a future reader:

- **clause 1 still FAILS, by design.** 576,783 rows are ambiguous-or-unresolved and 28,749 carry a
  claim no check can reach. That is this lane's standing residual, not a regression: the clauses that
  a lane CAN close (2, 3 and 4 — every row classified by a named cause, every cause ruled with a run
  falsifier, and extFAIL/bindFAIL/causeFAIL zero) all read ok. A "PASS" here was never the target of
  these rounds; the target was that no row is unexplained-and-unnamed.
- **`decorates` reads 32,257 edges / 13,678 extOK / 1,143 ext? / 15,317 unresolved**, which is the
  pre-PY-D40 state exactly — as it must be, because this arm builds no project index and PY-D40 is
  fail-closed. The dotted-decorator claim can only move rows on the indexed arm; §3.7 prices the
  sample, and §10 keeps the real number open.

### 3.9 The `contains` residual: 53 → 0, and the widening that was refused

`contains` for a member whose name is a RESERVED endpoint is spelled `Owner.member` (PY-23's fix for a
member literally named `unknown` colliding with the indexer's synthetic-scope list) — and no symbol was
ever published under that path, so 53 rows named a declaration that did not exist anywhere. A corpus
walk confirmed the target was right: 52 such targets, **52 of 52** with a member symbol in their own
file. Python was the only analyzer here with the qualified TARGET and no qualified IDENTITY.

The first fix published `qualifiedName` for EVERY member. It closed the 53 rows and moved `decorates`
**1,468 → 1,599** resolved: 27 real (`@_DirectCall.mark` on a module-level instance of a class that
declares `mark`), the rest rows whose dotted target happens to equal a `Class.member` key in ANOTHER
file (`@register.init` against a class named `register` declaring `init`). That is a name-model
coincidence, not a resolution, so the widening was **refused on its own measurement** and the rule
narrowed to the members whose target the analyzer already spells qualified.

Final whole-population reading with the narrowed rule (`python-gate-contains-fix-2026-11-27.log`):

```
contains   135,658 edges   resolved 135,605 -> 135,658   unresolved 53 -> 0
TOTAL                      resolved 578,024 -> 578,077   unresolved 208,627 -> 208,574
collRes 95,585 -> 95,606   (21 of the 53 landed where the qualified key has >1 declaration)
every other label byte-identical · extOK 131,318 · ext? 28,749 · extFAIL 0
```

Probe `member-qualified-identity.mts`, **7 checks**, proved fail-able. Mutants on the same tree: 75
caught / 0 survived / 0 not applied.

### 3.10 A conditional import proves its name inside its own block — and the fixture found a second bug

The conditional-import refusal is right for a use OUTSIDE the branch and wrong for a use INSIDE it.
`ansible/_internal/_yaml/_loader.py` imports each parse class in the same branch that extends it, so
every one of those claims was refused; `action_type` and `TraversableResources` elsewhere were the
same shape. The refusal is now scoped by the block holding the import.

Writing the probe found a second, older defect: a name bound in BOTH branches carried ONE specifier
(first-wins, and the walk is LIFO, so "first" is not source order), so `class A(Thing)` inside
`if FLAG: from ext_one import Thing` was claimed with the **else** branch's module. A claim states a
specifier, so `importSpecifierAt` now returns the one in force at the use.

Whole-population reading (`python-gate-conditional-import-2026-11-27.log`): unresolved **208,574 →
208,495**, extOK **131,318 → 131,384**, ext? 28,749 → 28,762, with resolved 578,077, ambiguous
368,156 and **extFAIL 0** all unchanged. Every moved row left `unresolved` for a verified claim (66)
or an honest `ext?` (13); none became ambiguous.

### 3.11 The relative-import claim: implemented, measured, REFUSED — and the refusal is the finding

Every claim in §3.5–§3.10 was additive: it changed a row's CLASS without taking an answer away. This
one was not, and the difference is worth more than the rows it would have won.

A target bound by a RELATIVE import (`from .utils import urlparse`) names nothing its own file
declares, and 711 files / 3,163 unresolved rows were measured to depend on it. The `importedBinding`
claim is the instrument built for that shape, and the gate was taught the one fact it lacked (a bare
import target is a bound name). Implemented, then measured on the whole population:

```
resolved   578,077 -> 504,786   (-73,291)      imports resolved  26,458 -> 614
ambiguous  368,156 -> 346,602   (-21,554)      calls resolved   190,448 -> 157,034
unresolved 208,495 -> 205,481   ( -3,014)      references        26,455 -> 17,258
bindOK      13,046 ->  14,767   ( +1,721)      exports            2,751 ->  1,146
extFAIL          0 ->       0                  extOK / ext? unchanged
```

The charge is structural, not a tuning error: the arbiter reads a verified `importedBinding` claim as
authoritative OVER the name model — correct for a claim that carries evidence — so a row that resolved
by NAME starts reporting `bindOK` instead, and a per-file analyzer cannot know which of its rows the
name model would have answered. **73,291 resolutions for ~3,000 claims** is refused, not narrowed.

The emission was reverted and the revert verified to restore the baseline EXACTLY (1,327,920 · 578,077
· 368,156 · 208,495 · extFAIL 0). The gate-side change was KEPT, because that same revert run is the
proof it moves nothing on its own, and because it can only ever remove a false refutation.

The refusal is pinned by a probe that asserts the claim is ABSENT where it would displace
(`relative-import-binding-claim-refused.mts`, 3 checks, with the ordinary imported-name claim on an
absolute import as the control). It becomes admissible the day a COMPLETE project index can say which
targets the name model already answers — and not before.

### 3.12 The 712 files that return nothing are empty FOR A REASON

An audit over the whole corpus (11,303 parsed files) counted every file whose analysis produces **no
symbol and no relationship**: **712**. The cause census is structural rather than sampled, because the
top-level statement kinds were read for each one:

- **34** carry a single `expression_statement` — a module docstring;
- **29** carry only `comment` nodes — a licence header or a placeholder module;
- **7** carry only control flow (`if`/`while`/`try`) over `pass`, i.e. indentation and grammar fixtures
  (`nvim-treesitter/tests/indent/python/…`);
- **3** are files CPython itself rejects, whose parse carries `ERROR` nodes;
- **0** carry a top-level `function_definition` or `class_definition`.

That last line is the one that matters, and it is a property rather than a sample: a file that
DECLARES anything produces at least one symbol, so no declaring file can be silently dropped. The
`raise_from.py` case that looked most like a hole is not one — its `print(1 / 0)` is a BUILTIN call
and `raise RuntimeError from None` names a name rather than calling one, both of which this lane
deliberately refuses to publish as edges.

### 3.13 The 9,002 "self-loops" are the leaf convention, not fabricated rows

D5 of the endpoint-defect probe counts a row whose TARGET leaf equals the reading symbol's own name
(750 `uses` rows). The question that matters is whether a consumer mis-binds them, so the whole
population was split by owner evidence:

| label | with `metadata.owner` | without | what the row actually is |
|---|---|---|---|
| `calls` | 967 | 5,336 | recursion (`def debug(): … debug()`) and same-named members called on another receiver |
| `uses` | 20 | 730 | a member read whose leaf coincides with the reading function's name (`self.result.changed` inside `def changed`) |
| `extends` | 0 | 1,880 | `class HTTPRedirectHandler(urllib.request.HTTPRedirectHandler)` — a QUALIFIED base whose leaf equals the class name, one of python's most ordinary idioms |
| `references` | 0 | 68 | a class naming itself in its own body (`class Response: … Response`) |
| `instantiates` | 0 | 1 | one occurrence |

These are consequences of the lane's LEAF convention (`self.model.save()` publishes `save`), not
fabrications, and the independent differential is the evidence that they point at real declarations:
across 6,594 files and ~507,000 edges — including 5,336 no-owner call self-loops — the oracle agrees
on membership **and multiplicity** with 0 missing / 0 unexplained. A row that were invented here would
appear as `unexplained` on the file that wrote it.

The owner split is also the useful half for a consumer: 987 of these rows carry an owner proof and are
therefore immune to a name-model mis-binding, and the 8,015 without one are exactly the class the
store's name model has to arbitrate.

### 3.14 The twelve lane instruments, smoke-run on this checkout

A rule that survives a fixture and fails an application is not a rule; an instrument that cannot RUN is
not an instrument. Each of this lane's twelve stand-alone instruments was executed on the current
checkout:

| instrument | result |
|---|---|
| `python-firing-check.mts` | **11/11 production relationship types fired** at NFILES=500 |
| `python-construct-census.mts` | ran to completion over 11,330 files |
| `python-ontology-census.ts` | ran; 203 distinct node types |
| `python-ruled.ts` | ran (its table is superseded and says so) |
| `python-star-axis.ts` | ran |
| `verify-python-oracle-labels.ts` | **PASS — declared == observed, both directions, 400 files** |
| `python-guess-accuracy.ts` | runs with `--limit 60 --workers 4` (it spawns one interpreter per file; the default is 1 worker and the whole population does not finish in 15 minutes) |
| `python-heritage-probe.ts`, `python-heritage-source-spelling-probe.ts` | whole-population and slow by design (no `--limit`); both produce output, neither was run to completion here |
| `python-declaration-gen.py` | runs, but **rewrites EVERY lane's declaration under `validation/m14/instruments/`** — the two files it touched outside this lane (clojure, swift) were reverted; that cross-lane write is a defect of the generator, recorded rather than fixed |
| `preservation-audit.py` | **exits 2**: the checkout carries a corrupt agent ref (`refs/agents/cd2f75e3-…/checkpoints/turn/0` points at a missing object, so `git rev-list --objects --all` fails). Not this lane's state to delete |
| `py-resolution-classify.ts` | **three defects, all fixed this round** — an outcome it did not know (`bindingVerified`, 13,046 rows), a NUL strip that corrupted exactly those targets (join misses 13,046 → 0), and a two-way partition where the gate's is three-way (`claim-reported-on-ambiguous`, 66,443 rows). All three controls now PASS |

`bash script/m14/python-verify-all.sh` runs the fast half of everything above that is lane-owned and
exits non-zero if any of it fails; the two slow instruments and the two cross-lane ones are named here
rather than folded in.

### 3.15 The ORACLE now has mutants of its own, and two of them survived until the corpus could see them

Every mutant in this lane until now mutated the ANALYZER or the INDEXER, because the fixture suite reads
the analyzer's return value. The independent differential is the only instrument that can see the ORACLE
be wrong — and it had no mutants at all, which is how its class-body comprehension gap survived to a
4,333-file application.

The harness gained a third target (`oracle`) and a third checker (`differential`: run
`python-truth-diff.ts` over the fixture corpus and count every label with a non-zero `missing` or
`unexplained`), plus **five mutants of the oracle's own rules**:

| mutant | caught by |
|---|---|
| `oracle/contains-target-always-bare` | contains(missing=2,unexplained=2), uses(missing=2,unexplained=2) |
| `oracle/class-body-comprehension-walk-removed` | calls(unexplained=1) |
| `oracle/enum-descriptor-exclusion-everywhere` | contains(unexplained=1) |
| `oracle/type-alias-value-not-read` | references(unexplained=1) |
| `oracle/cast-mirror-disabled` | references(unexplained=2) |

**Two of the five SURVIVED on the first run**, and both for the same honest reason: the fixture corpus
had no shape that could tell a working mirror from a disabled one. A descriptor in an ORDINARY class
(`active_history = property(...)`) existed nowhere, and no `.py` fixture called `cast`. Two fixtures were
added (`call-type-positions-and-descriptors.py`, plus the class-body comprehension case lifted from
wagtail) and the suite reads **5 caught / 0 survived / 0 not applied**; the full suite is 80 mutants with
the same zero.

### 3.16 The 42,241 `imports` residual, classified row by row against the corpus

The 2026-10-17 proposal asked for a module-namespace claim over 64,462 unresolved `imports` edges. That
claim LANDED (`externalReason: "module-namespace"`, 22,243 `imports` rows now read `extOK`), and the
residual is 42,241. Every one of those rows was classified by the only question that decides whether
anything can still be claimed: **does the row's own repository ship that module as a file?**

| bucket | rows | what it means |
|---|---|---|
| absent from the repo | **36,648** (86.8%) | a genuine external dependency — and the module-namespace claim that would say so requires a COMPLETE index, which this arm does not build |
| the repo ships it | **5,458** (12.9%) | project-local: no external claim is true, and the row needs the STORE's module channel |
| relative | 130 | a bare local item (`from . import x`); not a module claim at all |
| stdlib root | 5 | **mis-bucketed**: bare local items that happen to be spelled like stdlib modules (`_json`, `typing`, `_collections`) |

So the class is **index-dependent end to end**: the external 86.8% cannot be claimed without the
complete index that proves the project does not ship the module, and the internal 12.9% is a store-side
resolution, not an analyzer rule. That is why no further in-lane rule was written — and the five
"stdlib" rows are recorded because they LOOKED like a defect for exactly one measurement and were not
one.

### 3.17 The fleet documents need no change, and that is a finding rather than an omission

`docs/analyzers/EXPORTS-CONTAINS-RULING.md` and `docs/analyzers/INBOUND-EDGE-MODEL.md` were read against
everything this round changed, in both directions:

- **The exports ruling stands as written.** Its clause 4 says the unresolved column keeps its number:
  an export name with no symbol cannot resolve against a symbol key space. Python's 13 unresolved
  `exports` rows are exactly that class (4 shipped-submodule + 1 stale `__all__` + 8 whose provider is an
  import the file re-states), each re-checked by `export-residual-gate.mts` against CPython's `ast`.
- **The contains ruling is STRENGTHENED, not contradicted.** Its clause 1 calls `contains` membership —
  membership of a DECLARATION — and PY-D41 makes the reserved-endpoint member's `Owner.member` target
  name a published identity instead of a spelling nothing answers to. 135,658 of 135,658 `contains` rows
  now resolve.
- **The inbound model needs nothing either**, and this round feeds it: the store's reverse walk keys on
  identity, and PY-D41 publishes `qualifiedName`, while PY-D36/PY-D39 publish `metadata.owner` +
  `ownerEvidence` for `self`/annotation/assignment/field/`super` receivers — the "resolution basis" that
  document rests on.

### 3.18 `extends` ambiguity: 55% of it is evidence the analyzer already publishes

2,640 `extends` rows are ambiguous. Joined row by row against the analyzer's own output on the same
files:

| shape | rows | what it means |
|---|---|---|
| **QUALIFIED** — the source wrote `_legacy.Encoder`, `multiprocessing_context.Process`, `datetime.date`, `unittest.TestCase` | **1,461 (55%)** | `metadata.qualified` ALREADY carries the spelling; the resolution channel does not read it for this label |
| **BARE** — `class CLI(CLI)` written as a bare name | 1,179 | this file has nothing more to say |

So the next lever here is a channel, not a rule — with one measured constraint that rules out the
obvious implementation: a claim is authoritative over the name model at the arbiter (PY-D43 priced that
at **−73,291 resolutions**), so claiming a QUALIFIED base unconditionally would displace the real
resolution of every dotted base whose leaf is declared once. Using the qualifier only where the row is
**ambiguous** requires the project key space — a COMPLETE index — which is the same wall as §3.16 and
§3.17.

### 3.19 The owner channel's declined rows are the mechanism working, not a cost to recover

The arbiter models production's owner rule and prints its ledger (`python-gate-type-alias-2026-11-27.log`):
**157,111 rows carried `metadata.owner` → 97,144 resolved, 59,967 declined** (direct 70,433 · noMember
47,139 · inherited/other), against the name model **4,724 rows the channel resolves that the name count
called ambiguous or unresolved**, and **11,802 the channel DECLINED whose name would have resolved**.

The 11,802 are the one number that looks like a cost and is not. The channel declines when the PROVEN
owner type does not declare the member; the name model would then bind the leaf to whatever same-named
declaration the project happens to have — a statement about the code the evidence contradicts. Recovering
those rows means preferring a name coincidence over an owner proof, which is the false-binding class this
lane refused at its first review (the 5 python / 432 typescript / 276 javascript items that bind to a
project symbol merely sharing a name). So the answer to "price the owner-channel cost" is that the cost
BOUGHT 4,724 resolutions the name count could not make and 47,139 refusals that would otherwise have been
guesses, and the only way to "recover" the 11,802 is to lie on purpose.

### 3.20 The one wall behind four declined levers

Four levers were priced this round and declined, and they are the SAME wall seen from four sides:

| lever | population | why it cannot land |
|---|---|---|
| `importedBinding` for a RELATIVE import (PY-D43) | 3,163 rows | an unconditional claim cost **−73,291 resolutions**; the model has already answered those rows |
| `# type:` comments (PY-D46) | 304 sites (≈60 project types) | not in the tree — both instruments would share one text scan |
| the qualified `extends` base (PY-D47) | **1,461** of 2,640 ambiguous | **LANDED** once the indexed arm could be measured: 140 rows converted on two repositories, bindFAIL 0 (§3.22) |
| a claim for a FUNCTION-LOCAL import (PY-D48) | 23 rows (+5 in a CPython-rejected file) | same unconditional-claim wall, for a 23-row class |

The statement they share: **an import-evidence or module claim is AUTHORITATIVE over the name model at
the arbiter, so it may only be emitted where the model has nothing — and a per-file analyzer cannot know
which rows those are.** That is why every one of these becomes correct on the indexed arm and none of
them is correct before it. Recording the wall once, with four populations, is worth more than four
paragraphs that make the same point separately.

### 3.21 THE INDEXED ARM, run: +10,100 resolutions, extFAIL still 0

The one measurement this lane kept deferring — because a whole-population `--index` was assumed to need a
resource slot — turns out to be cheap when scoped: `--repo=ansible,sqlalchemy` re-measures TWO whole
repositories, and the indexed arm finishes in about 25 minutes. Same population, 2,536 files:

| column | no index | `--index` | |
|---|---|---|---|
| resolved | 241,211 | **251,311** | **+10,100** |
| ambiguous (declaration) | 160,964 | 152,775 | −8,189 |
| unresolved | 57,578 | **56,125** | −1,453 |
| extOK | 30,679 | 31,534 | +855 |
| ext? | 12,210 | **4,752** | **−7,458** |
| bindOK | 6,047 | 12,349 | +6,302 |
| **extFAIL** | **0** | **0** | — |

and the per-label attribution says which lever earned what:

| label | movement | lever |
|---|---|---|
| `imports` | resolved 5,938 → **9,165**, unresolved 14,361 → 10,158 | the `projectIndex` item retarget |
| `decorates` | unresolved 5,775 → **4,790**, extOK 4,004 → **4,989**, ext? 597 → **0** | **PY-D40**'s module claim, exactly as designed |
| `references` | ext? 5,731 → 1,055, bindOK 0 → **4,504** | the `importedName` claim |
| `calls` / `uses` | resolved 72,978 → 76,425 / 56,997 → 60,423 | the owner + import channels |

One asymmetry is recorded rather than smoothed: `calls` unresolved rises 10,737 → 12,858 because the
`imports` retarget changes a few target spellings; the lane total falls by 1,453, so the arm is a net
improvement and the per-label rise is stated.

Both logs are committed (`python-indexed-arm-{noidx,idx}-ansible-sqlalchemy-2026-11-27.log`), so the
claim "the index-gated levers work and never refute" is now a measurement on real repositories rather
than a design argument — and the four levers declined in §3.20 can be implemented against this arm.

### 3.22 PY-D47 landed, and it took three versions to be TRUE

With the indexed arm cheap enough to run, the qualified-base lever was implemented against it. Two
versions were refuted before the third held, and each refutation was a factual error in the CLAIM rather
than in the scoping rule:

| version | claim shape | arbiter |
|---|---|---|
| v1 | `importedBinding {specifier, binding: <leaf>}` | **bindFAIL 0 → 810** — `import pkg.mod as m` binds `m`, not the leaf |
| v2 | `receiverImport {specifier, binding: <root>}` | 808 verified, **2** refuted (`RelationshipProperty.Comparator`: the root is an imported CLASS) |
| v3 | v2 + the root must be bound as a **NAMESPACE** | **bindFAIL 0**, and 140 rows converted |

Shipped reading (`python-indexed-arm-idx-qualbase-ansible-sqlalchemy-2026-11-27.log`): `extends`
ambiguous 2,226 → **2,086**, bindOK 83 → **223**, and **every other label byte-identical** on the same
population and the same index. The namespace guard costs 668 conversions (bindOK 13,157 → 12,489) and
buys bindFAIL 810 → 0, which is the trade this programme takes without argument.

### 3.23 The relative-import claim: refused twice, then landed — 1,788 rows, zero refutations

PY-D43 refused this claim because emitted unconditionally it took **73,291 resolutions**. The indexed arm
made the scope it needed available, so it was retried three times and each attempt failed for a DIFFERENT
reason:

| iteration | scope | reading on ansible+sqlalchemy with `--index` |
|---|---|---|
| 1 | skip names the index declares exactly once | `resolved 251,311 → 245,184` (**−6,127**): the index's declaration spec records FEWER names than the analyzer publishes (222 analyzer-only in requests, 1,034 in sqlalchemy/orm), so "count 0/absent" does not mean the arbiter cannot answer |
| 2 | `count > 1` — sound about the name model | resolved unchanged, ambiguous −1,788, and **bindFAIL 0 → 1,687** |
| 3 (shipped) | `count > 1` **+ the gate records a bare import target as a bound name** | resolved unchanged, ambiguous −1,788, bindOK +1,788, **bindFAIL 0** |

The third iteration's gate fix is the interesting one: `verifyImportedBindingClaim` refuted 1,687 claims
because the evidence map had no entry for a BARE relative target — the gate built one only when an import
edge carried `importedBindings`, an `importedAs` alias or a `module:item` pair, and `from .utils import
urlparse` publishes the item as a bare target with `metadata.module: ".utils"`. Recording a bare
identifier target as a bound name can only ever VERIFY a claim that names it under the file's own
specifier, so the fix is additive by construction.

Shipped (`python-indexed-arm-relative-claim-lands-2026-11-27.log`): ambiguous 152,635 → **150,847**,
bindOK 12,489 → **14,277**, resolved 251,311 unchanged, extFAIL 0. Probe:
`relative-import-claim-index-scoped.mts`, 5 checks, proved fail-able (loosening the scope fails C;
disabling the pass fails A).

### 3.24 An owner that names no single class is withheld (PY-D51)

The owner channel declines a row whose owner's NAME is carried by more than one class
(`chainAmbiguous`, 8,812 on the two-repository indexed arm). Publishing such an owner buys nothing and
costs the row its name-model chance, so the `super()` closure now withholds a resolved owner whose
project count exceeds 1 — the same rule PY-D39 and PY-D50 apply on their channels, reached here through
the index's own counts.

Reading on ansible+sqlalchemy with `--index`: `metadata.owner` rows 72,911 → **72,877** (−34 withheld),
lane **resolved 251,311 → 251,322 (+11)**, unresolved 56,125 → 56,091, ambiguous and bindOK unchanged,
extFAIL 0, bindFAIL 0. Small, and positive in both directions — which is the only kind of change this
lane ships.

### 3.25 The `uses` wall is censused, and the member index that would reach it costs 20× what it buys

`uses` is the largest non-resolved class on the indexed arm (27,145). A whole-set dump
(`BB_DUMP_LABEL=uses BB_DUMP_LIMIT=200000`, 80,814 rows) shows every one of them is a BARE member-read
leaf with no owner claim, and the receivers split:

| receiver | rows | share | example |
|---|---|---|---|
| implicit `self`/`cls` | 16,579 | 61.1% | `self._authkey` |
| parameter / local | 6,852 | 25.2% | `args.artifacts` (an argparse Namespace) |
| call result | 2,032 | 7.5% | `dsa_pn.public_numbers` |
| imported name's member | 1,497 | 5.5% | `C.DEFAULT_LOCAL_TMP` |

82.7% of the leaves are names their own file never declares. Pricing the self/cls half against its
**declaration site** — the only thing a member index could reach — gives **13,149 of 15,305 (85.9%) with
no declaration site anywhere in the file** (framework-injected, or inherited from a base in another
file), and 2,156 (14.1%) reachable.

So the instance-attribute member index was written and measured (PY-D53): a Property per
`self.x = ...`, owner-bound and qualified. Fixtures 80/80, analyzer clean — and the arm read
**resolved 251,322 → 207,569 (−43,753)**, because instance attributes are spelled with the language's
most collision-prone vocabulary (`x`, `name`, `data`, `context`) and thousands of `Class.x` members
destroy the name uniqueness the model resolves on. Reverted; every column restored byte-for-byte.

That is the strongest statement this lane can make about its remaining unresolved population: it is not
unexplored, it is **priced**, and the obvious next rule costs twenty times what it buys.

### 3.26 The decorator residual is censused, and its last claim shape is refuted

4,790 `decorates` rows unresolved on the indexed arm — 4,789 dotted, **4,664 (97.4%) with an import-bound
root** (`testing` 3,401, `util` 452, `dataclasses` 192, `reflection` 78, `cython` 70). They fall out
because the locality rule refuses to call a module external when any file stem or directory segment in the
project is spelled like its root, so PY-D40's `moduleNamespace` claim (which requires `third-party`) never
fires. The receiver sentence — "this root IS the module the file imported" — was written as PY-D47's
`receiverImport` claim, scoped to rows the name model cannot answer: **unresolved −196, bindFAIL +196**,
i.e. every claimed row refuted. Reverted.

Worth recording with it: only **196** rows were ever in scope, not 4,664, because the guard refuses to
claim a leaf the name model declares exactly once. The decorator residual is therefore a locality fact
about large repositories, not a missing rule.

## 4. The independent differential is clean on all eleven types — now on 921 files it never saw

The two-instrument differential (`script/m14/oracles/python-truth.ts`, an independent implementation
derived from the file's own imports) runs label by label and reports missing / unexplained / multiplicity
per type. On **921 files of code that was never open while any rule in this lane was written** —
`graphql-core` (354), `proxicall` (157), `pb-grpc` (145), `hasura-engine` (79), `requests` (37),
`redis` (48):

| type | agreed | missing | unexplained |
|---|---|---|---|
| contains | 10,004 | 0 | 0 |
| extends | 911 | 0 | 0 |
| implements | 21 | 0 | 0 |
| overrides | 134 | 0 | 0 |
| calls | 24,607 | 0 | 0 |
| instantiates | 798 | 0 | 0 |
| uses | 10,922 | 0 | 0 |
| references | 7,178 | 0 | 0 |
| imports | 8,868 | 0 | 0 |
| exports | 1,485 | 0 | 0 |
| decorates | 1,353 | 0 | 0 |

**0 missing / 0 unexplained on all eleven labels, 66,281 edges**, with the record now at ~12,400 files and
~600k edges across nine applications.

One honest two-instrument disagreement class is worth naming because it is not an error on either side:
**767 `overrides` rows the analyzer labels UNCERTAIN and the file-scoped oracle cannot confirm** — a
method of a class whose base lives in ANOTHER module (`PrintAstVisitor.leave_name` overriding
`Visitor.leave_name`). The analyzer publishes them as declared guesses with a confidence below 1 rather
than as claims, and the oracle — which is deliberately file-scoped — reports them as refuted guesses.
Zero of the 767 are refuted by the project; that check needs the index (`§3.21`), not this instrument.


## 5. Fixtures and mutants

- `bun run script/m14/run-fixtures.ts --lang python` → **77 pass / 0 fail** (was 76).
- `python3 script/m14/python-implements-mutants.py` → **71 caught / 0 survived / 0 not applied**
  (was 59 declared; three of them had gone stale against `main` and were repaired, two were
  retired as subsumed, and nine were added for this round).
- Three pre-existing stale mutants (`round18/row-id-per-statement-restored`,
  `owner/uses-owner-dropped`, `round14/getattr-non-identifier-literal-published`) did **not apply**
  at `HEAD` before this round; they were anchored to code that had changed. Repairing them is part
  of this commit.

## 6. Scripts repaired

- `validation/m14/fixtures/python/resolution-verdict-gate.ts`: `EXPECTED_LABELS` held **ten**
  labels and the analyzer emits **eleven** — `decorates` was absent, so the gate whose first
  clause is "a lane that stops emitting a label must not fail quietly" could not see the eleventh
  disappear. Fixed, with the artefact regenerated (§7).
- `script/m14/oracles/python-truth.ts`: six parity rules (§4).
- `script/m14/python-implements-mutants.py`: three stale anchors repaired, three runners added.

## 7. The verdict artefact

`validation/m14/fixtures/python/resolution-verdict.current.json` was stale (dated 2026-11-15 and
predating `decorates` and the import-evidence claim). Regenerated on the same population:

```
BB_CORPUS_ROOT=/home/ishaq2321/bb_tests/repositories bun run \
  script/m14/python-endpoint-resolution.ts --out validation/m14/fixtures/python/resolution-verdict.current.json
```

11,489 files · 208,124 symbols · **1,327,920 relationships** — the SAME edge total the arbiter
reports, from two instruments that share no code, which is the cross-check that makes either
number usable. The gate then reads **PASS — 65 UNEXPLAINED incoming targets, each within a named
ceiling, and 0 outgoing unresolved**, including the newly-added `decorates` row (65, cause named:
a decorator written as a member of a module-level VALUE, `@register.inclusion_tag` on
`register = template.Library()`; 6,551 more rows are `builtin` and 4,062 `qualified-external`,
both explained). The two sibling gates over the same artefact were re-run and pass:
`star-import-axis-gate.mts` (PASS, 181 rows on the axis) and `export-residual-gate.mts` (PASS,
4 shipped-submodule + 1 stale-export, re-checked against CPython's `ast`).

`not-bound-in-file-gate.mts` also **crashed** on this checkout — it wrote its scratch rows to
`.tmp-py/`, a directory that was an agent's working directory and was never committed, so the gate
died with `ENOENT` on a clean tree and looked like a broken predicate. Fixed (`mkdirSync` with
`recursive: true`) and it now reads **PASS — 43 rows agreed by CPython, 42 in files CPython itself
rejects, 0 DISAGREE**.

## 8. Documents that do not exist, and are no longer cited as if they do

Nine paths the analyzer header and `docs/analyzers/python.md` cited as evidence are not in this
checkout and were never committed (`git rev-list --all --objects | grep -c PYTHON-FIX` reads 0):
`validation/m14/verification/PYTHON-FIX.md`, `PYTHON-STATE.md`,
`PYTHON-RESOLUTION-CLASSIFICATION.md`, `PYTHON-APPLICABLE-SET.md`,
`PYTHON-CLASSIFICATION-2026-10-21.md`, `PYTHON-D7-WALLS.md`, `PYTHON-DEPTH-D7.md`,
`reviews/m60-01-python-extended-values.md`, `measurements/python-cell-noindex-2026-10-21.txt`.
The header now says so in its own words and points at the files that DO carry those claims
(`docs/analyzers/python.md`, `script/m14/spec/python-completeness.json`,
`validation/m14/measurements/python-type-census-2026-10-21.json`). The lane doc's ontology table
cited the review document for the three ruled-absent values; those rows now cite the spec block.

## 9. The residual inventory — what is left, with its mechanism and size

Refreshed against the tree that now ships (`python-gate-conditional-import-2026-11-27.log`,
11,489 files, 1,327,920 edges, resolved **578,077**, extOK **131,384**, ext? **28,762**, **extFAIL 0**).
Nothing below is a defect any more; each line names WHICH mechanism keeps the row where it is.

| rows | label | mechanism |
|---|---|---|
| **0** | contains | CLOSED this round (PY-D41). 135,658 / 135,658 resolve; the 53 that did not were reserved-endpoint members whose `Owner.member` target had no published identity |
| 42,241 | imports | `module:item` targets whose module is not a file of the project (third-party, relative, `import a.b` spellings). Needs a store-side module channel, not a wider analyzer rule |
| 15,317 | decorates | dotted decorators (`@app.route`, `@t.overload`). PY-D40 gives the qualifying class a `moduleNamespace` claim on the indexed arm (30 of 298 in the sample); the rest have no import-bound root |
| 99,056 | calls | `bare-name-callee` bound in an enclosing function (`localBinding`, 13,046) or injected (pytest fixtures, C-extension attributes), plus receivers no static evidence types |
| 49,463 | uses | `member-read` on a receiver whose type no static evidence pins. Python has no other static proof |
| 28,762 | (all) ext? | claims that could not be checked in this run's key space. 13 of them arrived this round from PY-D42 and read `ext?` rather than a refutation, which is the honest direction |
| 13 | exports | 4 shipped-submodule + 1 stale `__all__` (PY-D29/D30, each re-checked by `export-residual-gate.mts`) and 8 whose provider is an import the file's `__all__` re-states |
| 49 | extends | measured families: bases bound by a RELATIVE import alias (`from .json import JSON as _MSJson`, sqlalchemy), bases bound only under `if TYPE_CHECKING:` (requests' `TypedDict`), runtime-assigned bases in tests (`dump_cls`, `cls_`, `mixin_cls`), and 5 in `cython/tests/run/test_patma.py` (a file CPython itself rejects) |
| 3 | implements | the same cython test file (`Protocol`, `Mapping`, `Sequence`) |
| 2,353 | references | names whose only provider is outside the run's reach (C-extension attributes, `__datatag__`-style runtime members) |
| 11,802 | calls+uses | rows the OWNER CHANNEL declines although the name model would resolve them (`member-owner-resolution` withdraws the binding). Store-side, Lead-owned |
| 107 | calls | `ownerAmbiguous`: the `super()` declaring class's name is declared more than once in the project |
| 0 | contains (enum kinds) | `class X(IntEnum)`/`(Flag)` bodies publish through the CLASS-BODY path; a corpus walk finds 0 `_sunder_`/`__dunder__` assignments in such bodies, so the difference is a KIND label rather than a relationship |

The `extends` family above is the next real lever and it is measured rather than guessed: a
relative-import alias needs the item's project identity (`from .json import JSON as _MSJson` — the
target names `_MSJson`, the declaration is `JSON`), and a `TYPE_CHECKING`-only binding needs a
declared cause rather than a claim. Both are per-family decisions with their own populations, which
is why they are listed here instead of being folded into one "extends" rule.

## 10. What was NOT done, and why

- **The indexed arm was not re-measured.** `--index` builds a full project index per repository;
  the lane's own history records that the last such run needed the Lead's resource slot. Every
  claim that only fires with a complete index (`importedName`, `ownerMemberAbsent`,
  `projectIndex` import retargeting) is fail-closed and byte-identical without one, so the
  no-index before/after above is a complete statement about the code this commit changes.
- **No grammar change.** The three ruled-absent values (`renders`, `mixes_in`, `part_of`) are
  ruled on semantics and the interpreter's own node inventory, not on a missing spelling; the
  pinned `wasm/tree-sitter-python.wasm` cannot express them and patching a node in would define
  syntax python does not have. Every applicable label is emitted (11 of 11).
- **The store's owner fallback** (§9 row 5) is `src/ast/member-owner-resolution.ts` — shared,
  Lead-owned, and outside this lane's file scope.

## 11. The round in one page — what the tree now reads, and where the next lever is

Six rules and three instrument repairs landed on top of the four in §3, every one of them priced
before it was written and verified against an instrument that could fail:

| record | rule | evidence |
|---|---|---|
| PY-D36 | `super()` owner, narrowed dunder filter, enum value expressions, class-header scope | arbiter before/after, 4 fixtures, 9 mutants |
| PY-D37/38 | a `case` pattern binds a scope name; the `match`-parse grammar boundary | CPython `vars()` ground truth, 81/81 node parity instrument |
| PY-D39 | cross-file `super()` owner through a COMPLETE project index | 13-check probe, 4 guards mutation-proved |
| PY-D40 | dotted decorators carry a `moduleNamespace` claim, never an owner claim | 8-check probe, sample-priced 30/298 |
| PY-D41 | `contains` publishes the member identity it already spells (`Owner.member`) | 53 → 0 unresolved, whole population, every other label byte-identical |
| PY-D42 | a conditional import proves its name inside its own block, with the specifier in force | 79 rows moved, extFAIL 0, probe found a wrong-specifier bug |

**The reader's numbers, on the tree as it now ships** (`python-gate-conditional-import-2026-11-27.log`,
11,489 files): 1,327,920 edges · resolved **578,077** · ambiguous 368,156 (161,969 declaration-level on
`calls` alone) · unresolved **208,495** · extOK **131,384** · ext? 28,762 · **extFAIL 0**. The lane's
own independent differential reads **0 missing / 0 unexplained on all eleven labels** over the
fixtures, `requests/src` and `sqlalchemy/lib/sqlalchemy/orm`; flat fixtures **78/78**; mutants
**75 caught / 0 survived / 0 not applied**.

**Where the next lever is, with its measured size and its measured caveat.** A probe over the whole
corpus finds **62,797 rows that name a binding introduced by a RELATIVE import** (`from .utils import
select_proxy`) and are not declared in their own file — 13,981 `references`, 2,649 `extends`, 1,893
`exports`, 951 `uses`, 723 `decorates` and the rest `calls`. That is an **upper bound, not a residual**:
most of those names ARE declared somewhere in the project, so the name model already resolves them
(`Response` from `.models` resolves to `Response`). The only honest way to size the recoverable subset
is a `--dump` joined per file against the relative-binding set, and the claim shape that would close
it (`metadata.importedBinding {specifier, binding}`) is verifiable by the arbiter from the run's own
import edges — with one named risk: `verifyImportedBindingClaim` answers `bindingRefuted` when the
file has no entry in the evidence map, so an emission that outruns the map would raise `extFAIL`, the
one column this lane treats as must-not-rise. That is why it is written down here rather than shipped
in the same round.
