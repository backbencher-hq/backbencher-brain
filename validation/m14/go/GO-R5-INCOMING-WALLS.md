# GO — round-5 incoming walls: measured causes

All figures below are from **bounded runs on one repository or a 1,000-file stride** and are
labelled as such. No whole-population figure appears in this file. The declaration at
`validation/m14/instruments/go/incoming-declaration.json` was measured **2026-10-26** against
analyzer sha256 `f273180c…`; the analyzer at HEAD is `70779863…`, so every count in that file is
a claim about a tree that no longer exists. That is stated here once and is the reason none of
its numbers is carried forward.

Instrument self-test on every run below: **PASS (control fired)**. Parse failures **0**,
degraded **0**.

---

## JOB 1 — `imports` at 4% of 316,504

### The diagnosis is CONFIRMED by execution

`src/ast/real-go-analyzer.ts:742` publishes `target: imp.module || ""`, a Go **module path**.
The gate resolves target strings against **symbol names**, and no Go declaration may contain
`/`, `.` or `-`. Verbatim rows from the dump (`--dump`, 1,000-file stride):

```
imports  unresolved  github.com/hashicorp/boundary/internal/errors      …/service_list_refresh_page.go:11
imports  unresolved  github.com/hashicorp/boundary/internal/listtoken   …/service_list_refresh_page.go:12
imports  unresolved  github.com/mitchellh/mapstructure                  …/tcp_target_attributes.gen.go:10
imports  externalVerified  encoding/json                                …/helloworld.go:19
imports  externalVerified  fmt                                          …/helloworld.go:20
```

So the lead's diagnosis holds: the target is in a space nothing can bind.

### The split, measured on 427 `imports` rows in a 1,000-file stride dump

| class | rows | share | what it is |
| --- | --- | --- | --- |
| **INTERNAL** | **161** | **37.7 %** | the path names a package **inside the project** — a directory of admitted `.go` files under the repo's own module path |
| STDLIB | 158 | 37.0 % | first segment is a Go distribution top-level name |
| THIRD_PARTY | 104 | 24.4 % | domain-shaped path outside the module, not vendored |
| UNDECIDED | 4 | 0.9 % | the project's `go.mod` could not be read; never guessed |

Run twice, byte-identical. **Negative control FIRES**: planting `github.com/mitchellh` as if it
were the project's own module moves 3 rows out of THIRD_PARTY into INTERNAL (104 → 101, 161 →
164) — exactly the three `github.com/mitchellh/*` rows in the dump — and nothing else moves.

### THE FIX THE LEAD PROPOSED WOULD BE LAUNDERING, AND THIS IS THE MEASUREMENT THAT SAYS SO

The lead's step 2(a) proposes retargeting an INTERNAL import to "that package's published
SYMBOL (its package name), which CAN bind". I tested it. **It does not bind.**

Go's analyzer publishes the package clause as a `Module` symbol **once per file**
(`real-go-analyzer.ts:601`, `SymbolKind.Module`). A package is a *directory*; N `.go` files in
it declare their name N times. The gate resolves a bare name only when it is declared
**exactly once in the project**, and counts **declarations**, not kinds. So retargeting moves
each row from `unresolved` into `ambiguous` — the other wall column — and this gate treats both
as walls.

Measured over the same 161 INTERNAL rows:

| outcome if retargeted to the package's published symbol name | rows |
| --- | --- |
| would **RESOLVE** | **3** |
| would **AMBIGUOUS** — the row moves column, it does not resolve | **158** |
| would find no declaration | 0 |

Examples, with the declaration multiplicity that causes it:

| import path | package | declared |
| --- | --- | --- |
| `github.com/hashicorp/boundary/internal/db` | `db` | 24× across 2 dirs |
| `github.com/hashicorp/boundary/internal/iam` | `iam` | 53× across 1 dir |
| `github.com/hashicorp/boundary/internal/auth/oidc/store` | `store` | 55× across 24 dirs |
| `github.com/hashicorp/boundary/internal/errors` | `errors` | 12× across 2 dirs |

**Net effect of the proposed fix: 158 rows move from `unresolved` to `ambiguous`, 3 resolve.**
That is a table that looks better without answering anything — the exact shape the lead's own
trap #3 forbids. It is reported, not shipped.

### Why the package name cannot disambiguate, and what would

A Go method's `qualifiedName` is its **bare name** (`qualifiedName === name`; measured on
`caddy/modules/caddyhttp/matchers.go`: `Match` has `qualifiedName: "Match"`, `ownerName:
"MatchHost"`). There is no qualified name space for the gate to resolve a package against.
The package's identity is its **directory**, and directory identity is not a name the gate's
key space holds, nor does production's `qualified_name` resolution hold it.

The one channel in the gate that *could* answer this without a name is the verified external
claim, and it is the wrong instrument: INTERNAL imports are by definition **inside** the
project, and marking them external would be the refuted claim that cost a sibling lane its
clause 4.

**Verdict: NOT FIXED. The fix requires a directory-keyed resolution channel in the gate and
production's `qualified_name`, which this lane does not own.** Reported with the price
(37.7 % of import walls are INTERNAL; 158 of 161 would go ambiguous under the obvious retarget).

---

## JOB 2 — `overrides` at 0 % of 1,001: THE DECLARATION IS STALE, AND THE LIVE RATE IS NOT 0 %

Zero of a thousand is never a wall, and it is not one. Three findings, in order.

### 1. The 0 % is measured against a target the analyzer stopped emitting on 2026-11-04

`git log -S 'target: em.name' -- src/ast/real-go-analyzer.ts` returns exactly one commit:

| | |
| --- | --- |
| commit | `5b3feb738` — "GO NAME-SURFACE AT ZERO: THE OVERRIDE TARGET IS A NAME, AND THE ORACLE MOVES WITH THE ANALYZER" |
| date | **2026-11-04** 18:33 −0500 |
| declaration measured | **2026-10-26** |

The declaration predates the fix by nine days. Before it, the target was `Embedder.Method`
(a dotted selector chain); after it, the target is `em.name`, a **bare member name**. The
declaration's `overrides·no-declaration-in-project: 1001` is a count of dotted targets that the
analyzer no longer produces.

### 2. The live emitter produces name-shaped targets that the gate still cannot bind

Measured by running the production path over `caddy` (361 files, 7 `overrides` rows):

```
target shape: name-shaped=7  dotted=0
under the gate's project-wide DECLARATION count:
  would RESOLVE   0
  would AMBIGUOUS 7
  no declaration  0
```

Every live row is a bare member name and every one is **ambiguous**, not unresolved. The cause
is structural: Go methods have no package-scope name (see JOB 1), so `Match` is declared 29
times in caddy, `UnmarshalCaddyfile` 103 times.

### 3. `overrides` is NOT a broken derivation, but its live resolution is worse than the stride says

The bounded gate run's own TABLE 1 (1,000-file stride) reads `overrides` **15 edges, 15
resolved**. **That figure is an artifact of the stride and is not the honest reading.** The
gate prints the warning itself on this very run:

> *"A stride sample truncates each project's symbol table too, so its project-scoped RESOLVED
> share is biased UP — a name whose collision lives in an unsampled file of the same repository
> reads unique here."*

So the stride resolves `overrides` by truncation, not by evidence. The honest bounded reading is
the **whole-repository** one on caddy (section 2 above): **0 of 7 resolve, 7 of 7 ambiguous.**
The correction runs in the conservative direction and is recorded rather than dropped.

What survives from the stride is only this: `overrides` **fires** (15 rows), so the
declaration's `0 of 1,001` is not a description of a silent kind — it is a description of a
different analyzer revision. The kind is rare (~0.03 edges/file) and its live rows are
ambiguous-by-multiplicity, not missing.

### 4. The remaining live wall, if any, has an existing verified channel

For the rows that do land ambiguous, the metadata names a promotable cause:
`bindReason: promoted_method_recorded_with_its_qualified_owner_whose_declaring_file_is_out_of_scope`,
with `metadata.embedder` and `metadata.targetQualified` carrying the identity the bare name
lost. The gate already has a **verified** `ownerMemberAbsent` claim kind built on exactly this
evidence shape. Re-filing these rows onto it is a candidate fix; it is **not shipped here**
because a claim that moves a wall between columns needs the owner-absence truth table
measured first, and that measurement was not completed in this session.

**Verdict: the 0 % IS A STALE READING, not `overrides` being broken.** The emitter fires, the
target is now a NAME (the 2026-11-04 fix), and the remaining rows are ambiguous-by-multiplicity
because Go methods have no package-scope name. No analyzer change is required; the declaration
must be re-measured at HEAD.

Negative control for the multiplicity probe, FIRED by execution (`npx tsx .tmp-go/ov-control.ts`):
a planted target absent from caddy reads **`no declaration`** (decls=0), and a planted target
caddy declares exactly once (`testCertMagicStorageOverride`) reads **`would RESOLVE`** (decls=1).
The probe therefore counts declarations correctly in both directions.

---

## JOB 3/4 — `calls` / `uses` / `references` walls: the same-file defect split

> **⚠ RETRACTED IN ROUND 6 — READ `GO-R6-USES-SAMEFILE.md` FIRST.**
>
> The DEFECT and ambInFile columns below are **wrong**, and they are wrong because the instrument
> that produced them used a *pure declaration-count* test for "wall" (`projectDecl(target) !== 1`)
> while the gate resolves by declaration count **plus an own-file tie-break**
> (`classifyEdge`, `script/m14/incoming-rule.ts:2343`; production `_res_name_own`,
> `src/ast/parallel-indexer.ts:7280-7301`).
>
> Measured whole-repo on caddy: **all 1,200 `uses` DEFECT rows are RESOLVED by the gate**
> (intersection with the gate's 3,628 non-resolved rows = **0**). The arithmetic says the same
> thing: `5,080 − 3,628 = 1,452 = 1,200 DEFECT + 252 ambInFile`. The class does not exist.
>
> What survives from this table: the **`crossFile`** and **`nothingAnywhere`** columns. The real
> `uses` residual is `crossFile 1,885 + nothingAnywhere 1,743 = 3,628`, reproducing both exactly.
> Those are *not* same-file defects and were never claimed to be.
>
> The numbers below are kept as written so the correction is auditable rather than silent.

The brief asks: for the no-declaration half, how many targets have a declaration in the **SAME
FILE** — those are defects. Measured over `caddy` (361 files) by running the production
`parseFile` path per file and asking, for every wall, whether the row's own file declares the
target **exactly once**.

| kind | edges | walls | **DEFECT (own file declares it exactly once)** | ambInFile | crossFile | nothingAnywhere | extClaim |
| --- | --- | --- | --- | --- | --- | --- | --- |
| calls | 14,420 | 9,529 | **571** | 198 | 3,301 | 2,382 | 3,077 |
| uses | 8,134 | 5,080 | **1,200** | 252 | 1,885 | 1,743 | 0 |
| references | 7,318 | 4,270 | **637** | 233 | 1,037 | 275 | 2,088 |
| instantiates | 3,561 | 1,525 | **132** | 121 | 785 | 83 | 404 |
| imports | 2,802 | 2,698 | 0 | 0 | 0 | 958 | 1,740 |
| overrides | 7 | 7 | 0 | 7 | 0 | 0 | 0 |

Ran twice, byte-identical. **Negative control FIRES**: planting a synthetic wall naming a name
the own file declares exactly once (`decodeBase64DERCert`, planted on 3 files) raises the
`calls` DEFECT column from **571 to 574**, exactly +3, and leaves every other column byte-identical.

**`uses` carries the largest same-file defect class — 1,200 rows (23.6 % of its walls) name a
declaration sitting in the same file.** That is a file-scope resolution failure, not a language
wall.

**(RETRACTED, round 6: it is not.)** Those 1,200 rows are all resolved by the gate's own-file
tie-break. See `GO-R6-USES-SAMEFILE.md` §2–§4 for the join, the arithmetic that closes exactly, and
the control that fires in both directions.

These are single-repository figures. They are not extrapolated, and the per-kind ratios are
what is claimable, not the counts.

---

## JOB 5 — `causeRulings.__byKind`: what the clause-6 refuter will and will not accept

The refuter (`kindHasGrammarCandidate`, `incoming-gate.ts:3622`) REFUTES a `notExpressible`
claim when the language's own grammar carries a node whose name CONTAINS any candidate string.
Measured against **Go's live grammar vocabulary, 216 node names**:

| kind | candidate hit | a `notExpressible` ruling would be… |
| --- | --- | --- |
| extends | none (`extends`/`superclass`/`heritage`/`inherit`) | **SURVIVES** |
| overrides | none (`override`/`modifier`) | **SURVIVES** |
| decorates | none (`decorator`/`annotation`/`attribute`/`directive`) | **SURVIVES** |
| mixes_in | none (`mixin`/`trait`/`include`) | **SURVIVES** |
| **part_of** | `package`~`package_clause`, `file`~`source_file` | **REFUTED — cannot be ruled** |
| calls · imports · uses · references · contains · instantiates · exports · renders | hit | n/a (produced) |

### `part_of` is NOT RULED — it is EXPRESSIBLE and expensive to emit

The previous documentation's ruling ("Go has no `part`/`include`/`#load` construct") is true
about *include* syntax and wrong about the relationship: **a Go file belongs to exactly one
package, declared by its own `package` clause.** That is `part_of` in the plainest sense.

The reason it is silent is cost, and it is measurable. Measured on caddy (361 `.go` files):

| if `part_of(source_file -> packageName)` were emitted | files |
| --- | --- |
| would **RESOLVE** | 11 |
| would **AMBIGUOUS** — the package name is declared once per FILE | 350 |

The package name is a `Module` symbol in **every** file of the package, so emitting the edge
naively adds 350 walls to fix 11. **This is a GAP (Go has the relationship and the analyzer does
not emit it), and it is a priced GAP**, not a regulated absence. It is left unruled rather than
declared `notExpressible`, because the grammar refuter refuses that claim and — more importantly
— because it would be false.

### `decorates` is a genuine NOT-EXPRESSIBLE candidate, and the grammar confirms WHY

Go has no annotations in the C#/Java sense. Measured against Go's 216-node vocabulary
(`npx tsx .tmp-go/deco.ts`):

| candidate token | node names containing it |
| --- | --- |
| `decorator` | **(none)** |
| `annotation` | **(none)** |
| `attribute` | **(none)** |
| `directive` | **(none)** |
| `tag` · `pragma` | (none) |
| `comment` | `comment` |

The only candidate family present is **`comment`** — and that is the point, not a refutation.
`//go:build`, `//go:embed` and `//go:generate` are *comments* in the grammar; they carry no
applied callable, no symbol to decorate, and no argument list. A struct tag is a string literal
on a field, likewise not an applied callable. So the ruling is:

- the relationship `decorates` (an applied callable that modifies a declaration's behaviour) is
  **not expressible in Go**, and
- the primitive Go actually has for the same job (build constraints, embed directives) is a
  *comment*, which is exactly the shape the ontology's `decorates` does **not** describe.

A `notExpressible` ruling for `decorates` survives the grammar refuter (no candidate matches)
and is true of the language. It is the one zero-edge Go kind that will carry that verdict.

### The `__byKind` block is NOT yet written for all 14 kinds

Writing it requires each kind's count to equal what a **single-process whole-population run**
measures (clause 6, `incoming-gate.ts:3756`, compares only when the population fingerprint
matches). This session's runs are bounded stride samples, and this lane's arm is historically a
**union of 51 disjoint slices** — a chunked run yields a different fingerprint and its counts
are refused. The machine had **1–3 GB available** of 15 GB throughout, so no whole-population
run was attempted.

Therefore no `__byKind` block is committed. A block whose counts came from a stride would be
refused by the gate's own check and, worse, would look like a measurement. **The blocker is
memory, and the requirement is one single-process run with ≥6 GB available.**

---

## Commands that produced every figure above

```bash
export BB_CORPUS_ROOT=<corpus-root>/bb_tests/repositories

# the bounded gate run with per-edge dump (6m31s, exit 1 = VERDICT FAIL, expected)
BB_DUMP_LIMIT=4000 npx tsx script/m14/incoming-gate.ts go go 1000 --dump > .tmp-go/bounded1.log 2>&1

# JOB 1 — the split and its negative control
node .tmp-go/import-split.mjs .tmp-go/bounded1.log
node .tmp-go/import-split.mjs .tmp-go/bounded1.log --plant=github.com/mitchellh   # control fires
node .tmp-go/import-multiplicity.mjs .tmp-go/bounded1.log

# JOB 2 — overrides
git log -S 'target: em.name' -- src/ast/real-go-analyzer.ts
npx tsx .tmp-go/ov-gate.ts caddy
npx tsx .tmp-go/ov-control.ts                                                      # control fires

# JOB 3/4 — the same-file defect split and its control
npx tsx .tmp-go/wallsplit.ts caddy
npx tsx .tmp-go/wallsplit.ts caddy --plant=decodeBase64DERCert                     # control fires

# JOB 5 — grammar vocabulary, part_of cost
npx tsx .tmp-go/vocab.ts
npx tsx .tmp-go/deco.ts
npx tsx .tmp-go/partof.ts caddy
```
