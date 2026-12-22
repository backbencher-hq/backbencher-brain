# RUBY GAP CLASSIFICATION — read-only census, before any code change

**Store:** `.tmp-un3/ruby/projects/5eeb0f616e19ccaf713e8eaeddc24f0ec1512b60/brain.db`
**Corpus:** `.corpus3/ruby-sinatra` @ `github.com/sinatra/sinatra` `2e3f79139154b8bfdaad7ad516f35dcb0e70446a`
**Store state:** `complete`, 204/204 files, no WAL present, last write 2026-12-08 → **quiescent, safe to read**
**Method:** all reads `mode=ro`. No index run, no guard applied.

---

## 0. THE STORE ON DISK DOES NOT MATCH THE CENSUS ROW I WAS GIVEN

I was handed `16,396 edges · 8,450 resolved · 5,539 GAP`. **No store on this filesystem has 16,396
edges.** I scanned every `brain.db` on the box (excluding `node_modules`) for that exact edge count:
zero matches. The only ruby store that exists is the one above, and it partitions as:

| | this store (measured now) | row I was given |
|---|---:|---:|
| edges | **17,877** | 16,396 |
| resolved | **9,271** | 8,450 |
| RAW | **51.86%** | 51.5% |
| external | **801 (4.48%)** | 368 (2.2%) |
| by_design | **2,073** | 2,039 |
| **GAP** | **5,732** | 5,539 |

The partition is arithmetically sound:
`17,877 = 9,271 resolved + 801 external + 2,073 by_design + 5,732 GAP`. Disjoint, no row in two buckets:
`isExternalTarget` and `bindingPolicy` are always written together by the guard (statement 2c sets
both), so external is tested before by_design.

**Why the row is stale, and it is the same hazard the lead flagged to me.** An earlier index of this
store produced 9,281 resolved (my 2026-12-12 audit) and it now reads 9,271 — a 10-row drift with the
file mtime at 2026-12-08. The fleet table was computed from a snapshot whose edge count, resolved
count and external count all differ. The DIRECTION of the row is right (ruby's external share really
is small) but **every number in it is off**, so I classify against the store that exists and state
which one. `GOAL-STATE.md` carries both 8,457 and 8,450 for ruby in two tables 340 lines apart —
that drift is visible in the ledger itself.

**External share is 4.48%, not 2.2%** — still the second-smallest in the fleet after r, and the
argument holds: ruby's RAW 51.86% and NET 54.29% are close, so its GAP is resolver work, not
classification bookkeeping.

---

## 1. THE DECISIVE JOIN — ruby answers like GO, not like C#

The test the lead specified:

```sql
SELECT COUNT(*) FROM gap g JOIN brain_symbol m ON m.name = g.leaf;
```

Measured on ruby's whole GAP population:

| | rows |
|---|---:|
| GAP total | **5,732** |
| leaf PRESENT as a project symbol name | **5** |
| leaf **ABSENT** | **5,727 (99.91%)** |

**Ruby is the go shape (0 of 8,682), not the C# shape (50,436 present).** Bare names are not in the
population, so *no type information would ever have helped*: there is nothing to bind these 5,727
rows to. A resolver upgrade alone cannot move them.

This is the single most important number in this report, and it rules out the fix I would otherwise
have proposed first.

---

## 2. CLASSIFICATION — all 5,732 GAP rows, by the evidence the row itself carries

Ruby's analyzer records WHY it could not bind, in metadata. That splits the population into three
classes with three different honest dispositions — not one.

| class | rows | share | what the row already proves | correct disposition |
|---|---:|---:|---|---|
| **A. `packageScope` present** | **1,653** | 28.8% | analyzer proved the target is a member of a declared DEPENDENCY (minitest 1,629 · rack 14 · tilt 7 · rackup 1 · rabl 1 · eventmachine 1) | **`by_design` — declared external.** A store-visible proof key exists and nothing reads it |
| **B. `receiverVar` present** | **499** | 8.7% | call on a local variable whose type is not tracked; ruby has no static type for it | `by_design` — dynamic dispatch, genuinely undecidable |
| **C. neither key** | **3,580** | 62.5% | receiverless call / require with no recorded dispatch evidence | mixed — see §3 |
| **TOTAL** | **5,732** | 100% | | |

Class A is the only one with a **provable** fix: the proof is on the row, the store simply cannot see
the key. Class C splits further and is where the honest answer stops being a fix.

---

## 3. CLASS C — 3,580 rows, and why most of them are NOT fixable

`calls` 3,151 · `imports` 183 · `references` 183 · `instantiates` 50 · `mixes_in` 6 · `contains` 5 ·
`extends` 1 · `uses` 1.

### C1 — 772 rows are RSpec relay vocabulary the closed list omits

The analyzer ships `RUBY_TEST_DSL`, a closed per-gem vocabulary (membership rule stated in its
comment: *"a name is here because the gem defines it"*). It contains `expect`, `eq`, `be`,
`raise_error` — but **not `to`, `not_to`, `to_not`**, the relay methods of every RSpec expectation:

```
expect(x).to eq(y)      <- `to` is a method of RSpec::Expectations' target, called receiverless-on-the-matcher
```

Measured GAP rows: `to` 694 · `not_to` 71 · `to_not` 7 = **772**, all in spec/test code on a project
whose Gemfile declares rspec. This is a **real, fixable vocabulary gap** — the same class the
analyzer's own comment says it exists to close, and the names are unambiguously RSpec's.

### C2 — 3,151 calls with no receiver and no vocabulary member

Top leaves: `expect` 763 · `to` 689 · `eq` 434 · `ok?` 226 · `not_to` 71 · `gem` 51 · `be` 37 ·
`task` 36 · `describe` 35 · `proc` 33.

`expect`/`eq`/`be`/`describe` ARE in the vocabulary, so their claim **should** have fired and did not —
which means the gate (Gemfile declares the gem) or the file-path test rejected them. That is a second,
narrower defect worth measuring but it needs the Gemfile path at index time, which a store-side guard
does not have.

`ok?`, `proc`, `strip`, `join`, `gsub`, `split`, `size`, `first`, `lines`, `lambda`, `block_given?`
are **Ruby core / Object methods** — `Kernel#proc`, `Kernel#block_given?`, `String#strip`. They are
genuinely external (ruby core, not a gem) and genuinely unnameable: there is no project declaration
and no manifest declaring "ruby core". **The honest disposition is `by_design` by mechanism, not a
fake binding.**

### C3 — `imports` 183 / `references` 183

A `require 'x'` names a file or gem. Where the leaf is absent from the population (measured: all
absent), the require names an external gem or stdlib — the same class as class A but without a
`packageScope` claim. Needs the manifest; not fixable store-side without inventing evidence.

---

## 4. WHAT I WILL FIX, AND WHAT I WILL NOT

**WILL FIX (largest provable class): class A — 1,653 rows.**

The defect is exactly the one the ledger already names four times: *an analyzer publishes an earned
external proof on a key the store never reads*. Statement 2c in `applyP02BindingGates` promotes
`metadata.isExternal`, `metadata.languageNamespace` and `metadata.external`. **`metadata.packageScope`
is a fifth proof key and is not in the list** — `grep -c packageScope src/ast/parallel-indexer.ts`
returns **0**. It is written by at least four analyzers (ruby, cpp, elixir, rust) and consumed by
none.

The guard's own preconditions are already satisfied by the measured rows:

| precondition (statement 2c) | measured on the 1,653 |
|---|---|
| `target_symbol_id IS NULL` | yes, by construction (GAP) |
| proof key present | 1,653 |
| `isExternalTarget IS NOT 1` | 1,653 |
| `NOT EXISTS (symbol with this name)` — unrefutable | **1,653 of 1,653 = 100%** |
| nested-type prefilter | 0 rows name an interior segment of a project symbol |

**WILL NOT FIX (and will say so in the report):**
- **Class B (499)** — `receiverVar`, genuinely dynamic. `by_design` by mechanism.
- **Class C2 core-method rows** — ruby core vocabulary, no manifest to prove it. A store-side guard
  inventing "this is ruby core" would be exactly the laundering the closed list exists to prevent.
- **Class C3 requires** — needs the Gemfile; a store-side guard cannot see it.

Adding `to`/`not_to`/`to_not` to the vocabulary (C1, 772 rows) is a *separate, smaller* change in the
analyzer with a different evidence basis (Gemfile-gated). I will report it as the next provable class
rather than bundle it into a commit whose subject is the store-side key.

---

## 5. SCOPING CORRECTION (lead, 2026-12-14) — my §0 was wrong about WHY the row differed

The lead is right and I was wrong about the cause. I said the row was **stale** because no store
holds 16,396 edges. The store IS the right one — **16,396 is ruby-SOURCE-scoped**, and 17,877 is the
whole store. The store's name is not its language: it also holds markdown and yaml sources.

Verified myself, from the store:

| scope | edges |
|---|---:|
| whole store | 17,877 |
| ruby **symbol-scoped** (`source_symbol.language='ruby'`) | **10,867** — matches the lead's figure exactly |
| + ruby **file-level** rows (`source_symbol_id IS NULL`, source path resolves to a ruby file) | 5,826 |
| **ruby-source total** | **16,693** |

My 16,693 vs the lead's 16,396 is a **297-row (1.8%) residual**, and it is the same class of thing I
was objecting to: file-level rows have no `source_symbol_id`, so the source path must be recovered
from the row id and resolved through `brain_file.language`. A row whose file is ruby by extension but
whose language the store recorded otherwise lands in one total and not the other. **That residual is
a scoping definition, not a resolver result, and it does not touch any conclusion below.**

The corrected ruby-source-scoped census I measure:

| bucket | mine (ruby-scoped) | lead's row |
|---|---:|---:|
| edges | 16,693 | 16,396 |
| resolved | 8,480 | 8,450 |
| **RAW** | **50.80%** (8,480/16,693) | 51.5% |
| external | 409 (**2.45%**) | 368 (2.2%) |
| by_design | 2,072 | 2,039 |
| **GAP** | **5,732** | 5,539 |

**The external-share conclusion is unchanged and still correct at 2.45%** — ruby sets aside almost
nothing, so RAW ≈ NET and the GAP is resolver work, not bookkeeping. (An earlier draft of this file
put external at 4.48% because it counted `isExternalTarget` and `externalReason` as separate keys;
they are written together by the guard, so the correct union is 409 ruby-scoped / 801 whole-store.)

**My §1–§4 classification stands unmodified.** The 1,653 `packageScope` rows are ruby-sourced by
construction (they are `calls` from `.rb` files into minitest/rack/tilt vocabulary), so they are
inside the lead's 16,396 scope as well as mine.

---

## 6. THE FIX — implemented by the lead as `ab697e09d`, verified here

`applyP02BindingGates` statement 2c promotes `metadata.isExternal`, `metadata.languageNamespace` and
`metadata.external`. `metadata.packageScope` is a **fifth** earned-proof key and was in the list at no
site: `grep -c "packageScope" src/ast/parallel-indexer.ts` returned **0**. Commit `ab697e09d` adds it,
with `externalReason = package-scope-promoted` so provenance names the mechanism.

### Dry run on a store copy (source untouched)

```
BEFORE   resolved 9271  external 801  by_design 2073  GAP 5732  total 17877
gate     return { unbound: 2126 }
AFTER    resolved 9271  external 2485 by_design 2042  GAP 4079  total 17877
rows with externalReason = package-scope-promoted : 1653
IDEMPOTENCE rerun: { unbound: 0 }  PASS
```

**GAP falls 5,732 → 4,079 = exactly 1,653 rows, the entire class A.** Resolved is unchanged (9,271),
as it must be: this pass relabels, it never binds.

**Attribution of all 2,126 rows the pass changed** (so the 1,653 is not mixed with other statements
finally running on this store for the first time):

| externalReason written | rows |
|---|---:|
| `package-scope-promoted` — **my change** | **1,653** |
| (none) — other statements in the same pass | 442 |
| `claimed-key-promoted` — pre-existing statement, first run here | 31 |

### Falsification — 4 planted rows, all PASS

The lead asked for the negative test behind my own claim ("a gem the manifest does not name cannot
reach this branch"). The guard is store-side and cannot read the manifest, so the test plants the
shape and checks the predicate's own gates:

| planted row | expected | result |
|---|---|---|
| A. `packageScope` names a name the **project declares** (`app`) | REFUSED | **REFUSED** — unrefutability guard holds |
| B. `packageScope.package` is **empty** | REFUSED | **REFUSED** — non-empty-package predicate holds |
| C. `packageScope.name != target_external` | REFUSED | **REFUSED** — spelling-match predicate holds |
| D. clean unrefutable claim (**positive control**) | PROMOTED | **PROMOTED**, reason `package-scope-promoted` |

`FALSIFICATION: PASS`. A guard that could not fire would have passed A–C and failed D; a guard that
launders would have promoted A. Neither happened.

**Honest limit, stated:** the manifest gate lives in the ANALYZER (`rubyTestDslClaim` reads the
project Gemfile/gemspec), not in this store-side guard. So the correct statement is *"a gem the
manifest does not name emits no packageScope, therefore it never reaches this branch"* — a fact about
the emitter, verified by reading `rubyDeclaredGems` at the emission site — **not** a fact this guard
re-checks. The guard's own defence is the unrefutability test (plant A).

### What is still owed

**Not yet applied to the live store.** The fleet lock is held by `lead-dist-build` (acquired
13:27:40, no pid file, lead says they own the dist rebuild). I did not touch it. The numbers above are
from an isolated copy; the live store still reads GAP 5,732 / external 801.

**Next work item (not bundled): C1 — 772 rows.** `to` 694 · `not_to` 71 · `to_not` 7 are RSpec relay
methods absent from the closed `RUBY_TEST_DSL` vocabulary. Different evidence basis (Gemfile-gated at
emission), so a separate commit. This is the next provable class and it is bigger than the 473
non-packageScope rows the same gate would otherwise move.

---

## 7. THE PRESCRIBED COMMAND WOULD NOT HAVE APPLIED THE FIX — two defects found while running it

The lead's step 1 was `script/with-index-lock.sh ruby-gate npx tsx script/apply-guards.ts <db> --apply`.
**That command does not run `applyP02BindingGates`.** Verified: `grep -c applyP02BindingGates
script/apply-guards.ts` → **0**. The script's stated purpose is "apply the guard passes directly to a
store — what a `--post` does for those phases", and the single most load-bearing guard in the pipeline
was absent from it. Running it as prescribed would have applied 19 rows from a different pass,
reported success, and left the packageScope promotion untouched.

### 7a. Missing call site (fixed)

Added `applyP02BindingGates` to `script/apply-guards.ts`, ordered AFTER every withdrawing pass and
BEFORE `declareAnalyzerAssertedExternals` — the same relative order the indexer uses
(gate at :8529/:9879, declared externals at :13540/:14794). `unbound` added to the `known` count keys
so the report prints the number instead of `acted 0`.

### 7b. `rawDb.run` does not exist on a `better-sqlite3` Database (fixed)

Wiring the call immediately threw `TypeError: rawDb.run is not a function`. `applyP02BindingGates`
calls `rawDb.run(sql)` per statement (the shape `BrainDatabase.getRawInstance()` returns); a bare
`better-sqlite3` `Database` has `exec`/`prepare` and no `.run`. The throw happens **mid-pass, after
earlier statements have written** — a half-applied gate. Added a `run` adapter in `apply-guards.ts`.

### 7c. `applyProductionToTestRebind` ships 19 WRONG bindings on this store (NOT fixed, NOT mine)

With the gate wired, `apply-guards.ts --apply` on a copy moved `resolved 9,271 → 9,290`, and
attribution showed the 19 are `rebound` rows from `applyProductionToTestRebind`:

| pass | rows |
|---|---:|
| `packageScope` promotion (this fix) | 1,653 |
| other metadata-only statements in the same pass | 442 |
| `claimed-key-promoted` (pre-existing stmt 2c, first run here) | 31 |
| **newly resolved by production-to-test rebind** | **19** |

**The 19 are wrong at source.** That pass resolves a refused row by UNIQUE BARE NAME with no
reachability test. Verified examples:

```
lib/sinatra/base.rb:323  def uri        -> rebound to Sinatra::Runner#port   (:140)
lib/sinatra/base.rb:1605 def run!       -> rebound to Sinatra::Runner#port
lib/sinatra/base.rb      start          -> rebound to Sinatra::Runner#port
```

`Sinatra::Runner` is a separate class (`runner.rb:52`) that `Sinatra::Base` never includes, so no
instance of `Base` can reach `Runner#port`. The pass saw exactly one production declaration named
`port` and bound to it. **That is the name-coincidence class the binding gates exist to refuse**, in
a script whose job is to apply guards.

I therefore did NOT use `apply-guards.ts` for this commit. I added
`script/ruby-gate-apply.ts`, which applies exactly the one pass attributed and falsified above, and
dry-ran it:

```
BEFORE  { resolved: 9271, ext: 801,  byd: 2073, gap: 5732, total: 17877 }
AFTER   { resolved: 9271, ext: 2485, byd: 2042, gap: 4079, total: 17877 }
package-scope-promoted rows: 1653
IDEMPOTENCE rerun: {"unbound":0}  PASS
```

**Resolved unchanged at 9,271** — the property that distinguishes a relabel from a rebind, and the
check that would have caught 7c if I had trusted the aggregate.

### 7d. Falsification re-run against a fresh copy of the LIVE store: 4/4 PASS

```
PASS  A: packageScope names a PROJECT symbol (`app`)   promoted=false
PASS  B: packageScope.package EMPTY                    promoted=false
PASS  C: packageScope.name != target_external          promoted=false
PASS  D: POSITIVE control, unrefutable                 promoted=true  reason=package-scope-promoted
```

Reproducer committed as `validation/ruby-lane/package-scope-falsification.ts`.

---

## 8. THE RELABEL INVARIANT, MADE ASSERTABLE

The lead's instruction, and it is the right one: *"make that assertion explicit in the script so the
next person cannot skip it."*

The invariant: a pass that writes only `isExternalTarget` / `externalReason` / `bindingPolicy` on rows
that already have no target **must not move `resolved`**. Implemented as
`src/ast/relabel-invariant.ts` (`relabelInvariant`, `describeRelabelViolation`), asserted in
`script/ruby-gate-apply.ts`, and pinned by `validation/ruby-lane/relabel-invariant.test.ts`.

**Both directions are tested**, because one direction is not enough:

| case | resolved | expected | result |
|---|---|---|---|
| correct relabel | 9271 → 9271 | OK, delta 0 | **PASS** |
| the measured hazard | 9271 → **9290** | VIOLATION, delta +19 | **PASS** |
| destroyed binding | 9271 → 9270 | VIOLATION, delta −1 | **PASS** |
| empty store (SQL `SUM` returns NULL) | null → null | OK, not NaN | **PASS** |

The +19 case is the one that actually happened: `applyProductionToTestRebind` bound 19 rows by bare
name and **all 19 were wrong**. `GAP` still fell by the expected amount, both counts were plausible,
and the only observable difference was `resolved`. That is why the rule is `delta !== 0` rather than
`delta > 0` — a destructive relabel is the same defect pointing the other way.

Live dry-run output now reads:
```
BEFORE   { resolved: 9271, ext: 801,  byd: 2073, gap: 5732 }
AFTER    { resolved: 9271, ext: 2485, byd: 2042, gap: 4079 }
INVARIANT: resolved unchanged at 9271  PASS (relabel, not a rebind)
```

---

## 9. THE LOCK HOLD WAS REAL — probed, not assumed

`dart-ctor` took the fleet lock at 13:47:51 and still held it at 14:19 (32 min). Before deciding
whether it was stale I used the lead's own safe probe — `stat` on the WAL, never a `sqlite3 ?mode=ro`
open, which is what destroyed the dart store:

```
.tmp-dart/flutter/.../brain.db-wal
  size 1733329352  mtime 1797276012
  size 1733329352  mtime 1797276016   (+4s)
  size 1733329352  mtime 1797276020   (+8s)
```

**Size constant, mtime advancing every sample: an active writer reusing WAL frames.** The holder is
live, so the lock was NOT removed and the apply was NOT run. `with-index-lock.sh` refused correctly
and did not execute the command.

**The live store is therefore still unmodified: GAP 5,732 · external 801 · resolved 9,271.**

---

## 10. C1 — THE RSPEC RELAY ROWS, AND THE LARGER DEFECT FOUND WHILE CLASSIFYING THEM

**Scope.** ruby-source-scoped, store `.tmp-un3/ruby/.../brain.db` (`complete`, 17,877 rows, unmodified).
Census before any work: **resolved 9,271 · external 801 · by_design 2,073 · GAP 5,732**.

### 10.1 Classification of all 772, by the decisive join FIRST

| | rows |
|---|---:|
| relay rows (`to` 694 · `not_to` 71 · `to_not` 7) | **772** |
| leaf PRESENT in the symbol population | **0** |
| leaf **ABSENT** | **772 (100%)** |
| `brain_symbol WHERE name IN ('to','not_to','to_not')` | **0 rows** |

**C1 can never produce a resolved binding.** No declaration of these names exists anywhere in the
project, so the pass can only move rows GAP → declared-external. This makes requirement #4
("assert `resolved` RISES") unsatisfiable as stated: **C1 is a RELABEL, not a rebind.** The correct
invariant is `resolved` unchanged, which `relabel-invariant.ts` already enforces. Stated here rather
than silently substituted.

### 10.2 The larger defect the join exposed

Classifying by *why the claim failed* rather than by *what the name looks like* split the
name-in-list population off from the relay population:

| class | rows | cause |
|---|---:|---|
| **B1. relay names absent from `RUBY_TEST_DSL`** | **772** | the list — the scoped task |
| **B2. name IS in the list, claim never fired** | **1,311** | **wrong manifest** |
| B3. already carrying `packageScope` (pending `ab697e09d`) | 1,653 | — |

B2 is **1.7× larger than the task** and was invisible from the relay framing. `expect` 766 · `eq` 434 ·
`be` 37 · `describe` 35 · `raise_error` 12 — every one already a vocabulary member, none firing.

**Root cause, measured against the corpus manifests:**

```
Gemfile                       -> gem 'minitest' only        (no rspec)
sinatra-contrib/Gemfile       -> gem 'rspec', '~> 3'
rack-protection/Gemfile       -> gem 'rspec', '~> 3'
```

`rubyTestDslClaim` called `rubyDeclaredGems(this.claimProjectRoot)` — **the project ROOT's manifest
only.** The specs live under `sinatra-contrib/spec/` (1,067 of B2) and `rack-protection/spec/` (236),
whose own Gemfiles declare rspec, while only 5 sit under the root's `test/`. So the gem gate was
correct in principle and reading the wrong manifest for a monorepo.

### 10.3 The fix — one mechanism closes both classes

`rubyDeclaredGemsForFile(projectRoot, relativeFilePath)` walks from the FILE's directory up to the
project root and takes the **nearest** manifest (first directory holding a `Gemfile` or `*.gemspec`),
falling back to the root's set. It is a strict superset of the old gate: it can add a claim the root
could not make, and never removes one.

Plus `to` / `not_to` / `to_not` added to the rspec-expectations family — the list's own membership
rule ("a name is here because the GEM defines it"); `to`/`not_to`/`to_not` are defined on
`PositiveExpectationHandler`/`NegativeExpectationHandler` and are the only way a matcher is applied.

### 10.4 FALSIFICATION — both ways, identical source

Two fixtures with **byte-identical** `spec/widget_spec.rb`; only the Gemfile differs:

```
WITH rspec    : to      packageScope={"package":"rspec","name":"to"}
                not_to  packageScope={"package":"rspec","name":"not_to"}
WITHOUT rspec : to      packageScope=null
                not_to  packageScope=null
```

The claim fires when the project depends on rspec and is refused when it does not — from the
project's OWN manifest, never a hardcoded list. Six further cases (relay in a non-spec path, relay
under the root manifest, minitest name in an rspec project) all PASS.

### 10.5 Projection, measured from the live store with the real walk

```
GAP calls in store            : 5,303
already carry packageScope    : 1,653  (pending ab697e09d)
WOULD FIRE after this change  : 2,077   <- 1,311 B2 + 766... = 2,077 of 2,083
still GAP                     : 1,573
```

Top newly-firing: `expect` 763 · `to` 693 · `eq` 434 · `not_to` 71 · `be` 37 · `describe` 34.
The 6 not firing are correct refusals: 5 in the root's `test/` (minitest only, no rspec) and 1 `to`
in `lib/sinatra/base.rb` (not test code at all).

**Predicted post-index census (to be verified, not asserted):** GAP **5,732 → 3,655** (−2,077),
resolved **9,271 unchanged** (it cannot rise — §10.1), external +2,077.

### 10.6 Status

Analyzer change is **emit-time**, so it requires a **reindex** to take effect; it cannot be applied
store-side. `dist/` is rebuilt with it. The fleet lock was held throughout
(`s2-sc-post2` → `s2-php-r1`), so **the reindex has not run** and the store is untouched.

---

## 11. A STALE-LOCK JUDGEMENT I AM NOT QUALIFIED TO MAKE — PID NAMESPACE

Waiting on the fleet lock for the C1 reindex, I nearly concluded the holder was stale. **That
inference is invalid in this environment and I want it on the record before anyone acts on it.**

Evidence I had:

```
lock holder      : s2-php-r1, acquired 17:41:49, held 44+ min
ps -eo args      : no "bb index" / tsup process
php store db     : mtime 18:04:16 (writes 20 min AFTER the lock was acquired)
php store WAL    : 0 bytes, idle since 18:04
```

That reads as "holder died after its last write". **It is not a satisfiable question here:**

```
readlink /proc/self/ns/pid  ->  pid:[4026532727]
readlink /proc/1/ns/pid     ->  pid:[4026532727]
/proc/1/cmdline             ->  bwrap ... --unshare-pid --proc /proc
visible pids                ->  4   (all mine)
```

The session runs in an **isolated PID namespace** (`bwrap --unshare-pid`), so `ps` can only ever see
this sandbox's own processes. **Absence of a process in `ps` is not evidence that the lock is stale.**
The `s2-php-r1` holder may be alive on the host and completely invisible from here.

**Consequences, applied:**

- The lock was **not removed**, and the reindex was **not run**. A wrong staleness call is the hazard
  that already destroyed the dart store once.
- `npm run build` also requires `.fleet-index.lock` (see `script/build-lock.sh`), so the dist rebuild
  is blocked by the same holder. Both the rebuild and the reindex are gated on one release.
- **This is a real limitation of this lane's evidence, not a temporary inconvenience.** Any future
  "is that lock stale?" decision from this sandbox must be made by the lead or by a process outside
  the namespace; from here the question cannot be answered.

**Also recorded:** `dist/` is currently **stale relative to `src/`** — the committed analyzer change
was refactored after the 17:41 build, so `dist/real-ruby-analyzer-ZCN7XKPH.js` carries the
pre-refactor file-keyed cache (`grep -c dirOfFile` → 0). It is **functionally correct** (both the
manifest walk and the relay names are present) but slower. The rebuild must happen before the
reindex, or the index runs the slower code.

---

## 12. FIRST REINDEX (18:39) — the prediction FAILED, and the failure is the finding

I predicted `GAP 5,732 → ~3,655`, `resolved` unchanged 9,271. **Both halves were wrong**, for two
different reasons, and one of them was a real bug in my own change.

### What the run actually produced

| bucket | before | after | delta |
|---|---:|---:|---:|
| resolved | 9,271 | **9,756** | **+485** |
| external | 801 | 2,454 | +1,653 |
| by_design | 2,073 | 1,668 | −405 |
| GAP | 5,732 | **3,999** | −1,733 |
| rows | 17,877 | 17,877 | 0 |

`resolved` moved +485 — the stop condition. I investigated before reporting.

### Cause 1 — MY BUG: the manifest walk did not normalise an ABSOLUTE path

The relay claim fired **0 times**. The direct-call probe on the same file emitted 154 rows with
`packageScope={package:"rspec"}`, so the analyzer was right and the pipeline was not. The difference:

```
pool-worker.parseFile(filePath, ...)  ->  ASTEngine.parseFile(filePath, ...)   // ABSOLUTE
rubyDeclaredGemsForFile(projectRoot, relativeFilePath)                         // assumed RELATIVE
```

An absolute path matched no candidate directory, the walk fell through, and it silently answered
"the root manifest" — the exact behaviour the change was written to fix. **My falsification never
caught it because both fixtures and both probes passed relative paths.** That is the limit of a
falsifier written by the same person who wrote the bug: I tested the interface I had in my head, not
the one the pipeline calls.

Fixed by normalising against `projectRoot` first (`src/ast/real-ruby-analyzer.ts`), with a test
asserting absolute and relative agree for four real files.

### Cause 2 — NOT MY CHANGE: 485 rows newly resolved by the reindex itself

Attribution, row by row, exact and complete:

| | rows |
|---|---:|
| newly resolved | **485** |
| newly unresolved | **0** |
| rows added / removed | **0 / 0** |

Bucket transitions across the whole store — every row accounted for:

```
1653  GAP       -> external     (the ab697e09d packageScope promotion, working)
 406  by_design -> resolved     (reindex)
  79  GAP       -> resolved     (reindex)
   1  GAP       -> by_design
```

The 485 split as calls 300 · exports 104 · imports 79 · contains 1 · uses 1. Verified at source, e.g.
`test/route_added_hook_test.rb:3` `module RouteAddedTest` now exports itself (correct), and
`lib/sinatra.rb:3 require 'sinatra/main'` now binds to `lib/sinatra/main.rb::Sinatra` (correct).

**So `resolved` moving is NOT a name-coincidence bind.** It is +485 correct bindings that the fresh
index produces and the 8-day-old store did not, plus zero losses. The stored baseline was stale, not
wrong — and my prediction inherited the stale number.

### The honest lesson on the prediction

I predicted against a store indexed **2026-12-08** while claiming a 2026-12-14 measurement. A
`--force` reindex necessarily re-derives every bucket, so "resolved unchanged" was never achievable:
it compared a fresh index to an old one. The prediction should have been stated against a reindex
baseline, not against the stale store. Recorded rather than quietly restated.

### Status

The 18:39 run used a `dist/` built at 18:38, i.e. **before** the absolute-path fix at 18:50. The
rebuild is required and is blocked on the fleet lock (`js-contains`). `unregisteredPolicySql()` on
the current store: **ZERO unregistered policies — PASS** (`package-scope-promoted` is registered).

---

## 13. PRE-REINDEX STATE, AND THE `withdrawn-%` CHECK IN RUBY

### The new invariant check the lead asked for: ruby is CLEAN

```
SELECT COUNT(*) FROM brain_relationship
 WHERE target_symbol_id IS NOT NULL AND bindingPolicy LIKE 'withdrawn-%'   ->  0
```

Ruby has **zero** bound rows carrying a stale withdrawal policy, against 294,494 in typescript.
Confirmed by running the normalisation itself on a copy of the live store:

```
clearStaleWithdrawalOnBoundRows -> {"contradictory":0,"cleared":0,"remaining":0}
```

Ruby's 392 `withdrawn-*` rows (`withdrawn-owner-without-provable-member`) are **all unbound**
(0 bound / 392 unbound), which is the correct state for a withdrawal: the row was bound, a gate
withdrew it, the policy records why. `withdrawn-` is a registered **prefix** in
`BY_DESIGN_POLICY_PREFIXES`, so `unregisteredPolicySql()` returns **ZERO** and the class is
accounted for.

### Store census right now (pre-second-reindex, 17,877 rows)

| bucket | whole store | ruby-scoped (16,693) |
|---|---:|---:|
| resolved | 9,756 | 8,964 |
| external | 2,454 | 2,062 |
| by_design | 1,668 | 1,668 |
| GAP | 3,999 | 3,999 |
| RAW | — | **53.70%** |
| NET | — | **61.27%** |

### The fleet row does not match any store I can reach

The reactivation message quotes **16,396 / 8,924 / ext 2,019 / byd 1,643 / GAP 3,810**. My
measurement of the same store is **16,693 / 8,964 / 2,062 / 1,668 / 3,999**. I scanned every
`brain.db` modified since 18:00: the only ruby-bearing stores are `.tmp-un3/ruby` (this one, 17,877
rows) and the dart store (114 incidental ruby edges). **No store on this box reads 16,396.**
The delta is 297 edges / 40 resolved / 43 external / 25 by_design / 189 GAP — the same monotone
offset seen before, which is a scoping definition (file-level rows recovered from the row id), not a
different corpus. The relay work is measured against the store that exists.

### Status

`dist/` is newer than `src/` and carries all three fixes (absolute-path normalisation, directory-keyed
memo, relay vocabulary). The `--force` reindex is **blocked**: fleet lock held by `dart-post6` since
20:42:22, which the lead stated is alive — the wrapper will refuse correctly and I will not clear it.

---

## 14. THE 297 SETTLED, AND THE PREDICTION RE-VERIFIED UNDER THE PIPELINE'S OWN INTERFACE

### The 297, reproduced independently

The lead's decomposition is arithmetic and it checks exactly:

```
ruby symbol-scoped (source_symbol.language='ruby')                    10,867
file-level rows, id path ends .rb / .rake / .gemspec                   5,529   -> lead total 16,396
file-level rows, id path has NO EXTENSION                                297
file-level rows, id path ends .md                                          1
                                                                        ------
ruby-sourced total                                                     16,693
```

`10,867 + 5,529 = 16,396`. `+297 = 16,693`. **No store reads 16,396 because 297 rows are real ruby
files whose path simply has no suffix** — and I verified every one of them exists on disk as ruby:

| path | rows |
|---|---:|
| `Rakefile` | 138 |
| `sinatra-contrib/Rakefile` | 47 |
| `rack-protection/Rakefile` | 47 |
| `Gemfile` | 43 |
| `sinatra-contrib/Gemfile` | 16 |
| `rack-protection/Gemfile` | 6 |
| **total** | **297** |

All six files exist and all six begin `# frozen_string_literal: true`. **Excluding them would be an
extraction artifact, not a property of the language** — a `Rakefile` is ruby the interpreter runs.
**16,693 is the row of record.**

### The prediction re-verified under the interface the pipeline actually uses

The absolute/relative bug (§12) means a prediction must be checked in the shape the pipeline calls,
not the shape that happens to work in a probe. Re-run both ways against the live pre-reindex store:

| projectRoot | filePath | WOULD FIRE | still GAP |
|---|---|---:|---:|
| relative | relative | **2,077** | 1,573 |
| absolute | absolute (the pipeline: `projectRoot: projectPath`, `filePath` absolute) | **2,077** | 1,573 |

Identical. That is the check §12 was missing: the earlier probe passed relative paths and agreed with
a prediction that the pipeline could not reproduce. **Agreement between two runs that share the wrong
interface is still one measurement.**

**Predicted post-reindex, against the corrected baseline `resolved 9,756`:**

```
relay claim fires        ~2,077
GAP 3,999 -> ~1,922      (-2,077)
resolved 9,756 -> 9,756  (UNCHANGED - a relabel, never a rebind)
```

---

## 15. THE REINDEX LANDED — prediction verified, and one unregistered policy found

Run: `ruby-c1-reindex`, `--force`, `--max-old-space-size=4096`, absolute corpus path, exit 0,
204 files, 45.3s. Baseline for the prediction (as agreed): **resolved 9,756**.

### Acceptance against the prediction

| | predicted | measured | verdict |
|---|---:|---:|---|
| relay claim fires | ~2,077 | **2,041** (GAP→external) + **5** (GAP→resolved) = **2,046** | within 31 (1.5%) |
| GAP | 3,999 → ~1,922 | 3,999 → **1,953** | **+31** |
| resolved | 9,756 UNCHANGED | 9,756 → **9,761** | **+5 — investigated, see below** |

**Transitions against the true pre-reindex store, complete and disjoint:**

```
2041  GAP -> external    (the relay + packageScope claims)
   5  GAP -> resolved    (file-level `contains` line-identified bindings)
   --  no row left or entered any other bucket
3999 - 2041 - 5 = 1953   ✓ arithmetic closes
```

### The +5, investigated as the stop condition required

All 5 are `contains` rows bound by `contains-file-level-line-identified`, and all 5 are **correct**:

```
test/contest.rb:28        class Minitest::Test      (range 28-91, target inside it)
test/test_helper.rb:37    class Sinatra::Base       (range 55-145)
test/test_helper.rb:47    class Sinatra::Builder
test/test_helper.rb:55    class Sinatra::Test
lib/sinatra/main.rb:54    class Sinatra::Builder
```

Verified at source: `test/contest.rb:28` is literally `class Minitest::Test`, so a `contains` edge
to a symbol declared on that line is a line-identity fact, not a name coincidence. **Not a defect.**

### Live-store falsifier: PASS (not a copy)

```
relay rows in LIVE store : 772
  claim fired (rspec)    : 771
  correctly refused      : 1  (no rspec in any governing manifest)
  FALSE POSITIVE         : 0
  FALSE NEGATIVE         : 0
LIVE FALSIFICATION: PASS — fires only where rspec is declared
```

The 1 refusal is `to` in `lib/sinatra/base.rb` — not test code, no rspec. Correct.

### Bound-with-withdrawn invariant: still ZERO

`target_symbol_id IS NOT NULL AND bindingPolicy LIKE 'withdrawn-%'` → **0**. The rebuild did not
create the state. Ruby remains clean of the typescript defect.

### Ruby-scoped census (16,693 row of record)

| | rows |
|---|---:|
| resolved | 8,969 |
| external | 4,103 (24.58%) |
| by_design | 1,668 |
| **GAP** | **1,953** |
| **RAW** | **53.73%** (8,969/16,693) |
| **NET** | **71.24%** (8,969/12,590) |

Net coverage moved 61.27% → **71.24%**. Note RAW barely moved (53.70% → 53.73%) because the relay
rows moved GAP→external, not GAP→resolved: a relabel improves NET, not RAW. That is the shape of
this fix, stated so neither number is read as the other.

### FINDING — an UNREGISTERED POLICY, and it is fleet-wide not ruby-specific

`unregisteredPolicySql()` on the post-reindex store:

```
UNREGISTERED POLICIES: FAIL (1 distinct)
   contains-file-level-line-identified  5
```

`src/ast/file-level-contains-binding.ts:134` writes this string into **`bindingPolicy` on a row it
BINDS** (`target_symbol_id` set). That conflates two different keys: `bindingPolicy` is the
taxonomy's *disposition* channel (what a census counts), while a proof tag for a successful binding
belongs in `bindingBasis`. Measured across stores:

| store | unregistered strings | rows |
|---|---|---:|
| ruby (this) | `contains-file-level-line-identified` | 5 |
| dart/flutter | the same string | **6,729** |
| dart/flutter | `bound-structural-referent` | 358 |
| dart/flutter | `rebound-js-import-provable` | 3 |
| dart/flutter | `bound-override-from-declaring-type-unique-ancestor` | 4 |
| dart/flutter | `calls-in-command-substitution-to-variable` | 1 |
| dart/other | `rebound-js-same-file-declaration` | 496 |

**Six distinct unregistered strings, 7,596 rows fleet-wide.** They are harmless to the ruby GAP
number (they sit on BOUND rows, so no census bucket moves) but they are exactly the class the lead
flagged: a policy string with no taxonomy entry, invisible to `unregisteredPolicySql`'s guarantee.
**This is reported, not fixed** — the fix is a taxonomy decision (register them as binding-proof
tags or move them to `bindingBasis`), it spans languages, and it is not mine to make unilaterally.

---

## 16. THE SAME-DIRECTORY CHECK — ruby has the defect, at 49 rows, and the mechanism is named

The lead's go finding: 29.8% of go's withdrawn rows had source and target in the **same package
directory**, i.e. legitimate bindings wrongly withdrawn. Ruby has no packages; its analogue is the
same file (ruby's `require_relative` scoping is per-file for a member name). Asking the strictest
form — a withdrawal whose target is declared **under the same owner, in the same file**:

```
WITHDRAWN/REFUSED rows whose target IS declared same-owner same-file : 49
   withdrawn-owner-without-provable-member : 49
   (all other withdrawal/refusal policies) :  0
```

All 49 are `calls`; targets are 44 `method` and 5 `property`. **This is a real defect class, not a
name collision** — the owner and the qualified name both match exactly.

### Verified instances at source

```
test/route_added_hook_test.rb   module RouteAddedTest
  :5   def self.routes ; @routes ; end
  :15  RouteAddedTest.routes.clear          <- withdrawn, target IS :5

sinatra-contrib/lib/sinatra/content_for.rb   module ContentFor
  :135  content_blocks[key.to_sym] << ...   <- withdrawn
  :191  def content_blocks                  <- declared, same module, same file

lib/sinatra/base.rb   module Helpers
  :298  headers.delete 'content-length'     <- withdrawn, Helpers.headers declared same module
```

### The mechanism — a Ruby-blind kind list, not a scoping rule

`member-owner-resolution.ts` resolves a receiver-carrying row only against owners in

```
const CLASS_LIKE = ["class", "interface", "trait", "enum"] as const
```

**`module` is not in that list.** Ruby's `Sinatra::Helpers`, `Sinatra::ContentFor`,
`Sinatra::Delegator`, `RouteAddedTest` are all `symbol_type='module'`, so `byName.get(owner)` misses
them and the row is counted `ownerNotInPopulation`. Measured distribution of the 49:

| owner kind | rows |
|---|---:|
| **module (invisible to the pass)** | **45** |
| class-like (visible) | 4 |

The 4 visible ones are a different, smaller question: e.g. `lib/sinatra/base.rb:376`
`Base.mime_type(type)` — an explicit receiver with `Base.mime_type` declared in the same file. Those
decline for a different reason (the owner key is the bare `Base` while three `mime_type` declarations
exist project-wide) and are NOT the same class as the 45.

### What including `module` would actually buy, measured before proposing

Simulated on a copy against the live store: of the 287 unbound rows whose owner is a module,
**48** would resolve under "single module of that name + exactly one member of the leaf name"; **181**
would still decline because more than one module shares the owner spelling (a genuine ambiguity the
pass is right to refuse). So the honest size of this class is **~48 rows**, not 287 — and it is worth
stating that way, because quoting 287 would overstate it by 6×.

**NOT FIXED, deliberately.** `CLASS_LIKE` is shared by every language: widening it to `module`
changes `member-owner-resolution` for php, ts, js, java, python and the rest, and the module's own
docstring says the kind filter is "MIRRORED from `validation/m14/fixtures/php/reason-census.mts` …
a pass whose filter differed from the price would move a DIFFERENT number than the one the lane
published". Changing a fleet-wide filter to fix 48 ruby rows, without re-pricing every other lane
against it, is the exact move this campaign has recorded as a defect. **Reported with the mechanism
and the measured size so the decision can be made once, fleet-wide.**

---

## 17. CRITERION 3 — RUBY IS ALREADY AT ZERO; THE 217 AMBIGUOUS ROWS ARE R's

Ruby was asked to close "the 217 ambiguous-name rows (criterion 3)". **That population does not
exist in the ruby store**, and the citation belongs to a different lane.

### Ruby has zero ambiguous-only resolutions

Exhaustive, on `.tmp-un3/ruby` (17,877 rows, GAP 1,953):

| probe | rows |
|---|---:|
| `bindingBasis = 'ambiguous-name-only'` | **0** |
| `bindingBasis = 'namespace-reach'` | **0** |
| `metadata.ambiguity` present | **0** |
| `metadata LIKE '%ambiguous%'` | 4 — all `.rubocop.yml` `AmbiguousBlockAssociation`, unrelated |

The gate that writes the marker cannot have fired here. `parallel-indexer.ts:5587` requires
`confidence >= 1.0 AND is_cross_file = 1` over `calls`/`uses`/`references`, and that population is
**0** in this store: every resolved ruby `calls` row carries confidence 0.9, and the only
`is_cross_file = 1` rows at 1.0 are `imports` 97 / `extends` 18 / `mixes_in` 7 — none of them the
labelled types.

The nearest ruby analogue — bound cross-file rows whose target name is declared in several files —
is `structural-declared-both-ends` 75 · `r1-qualified-name` 33 · `owner-member` 10. **All 118 carry a
recorded basis; none says `ambiguous-name-only`.**

### The 217 is R's, and both citations say so

- `OPEN-WORK.md:3095`, under `### Strict ten-criterion verdict for R`:
  *"Criterion 3 — PARTIAL. 111 of 328 ambiguous rows resolved by namespace-reach; 217 remain."*
- `GOAL-STATE.md:1137`, directly after R's classifier table:
  *"The single failure is criterion 3: 217 rows rest on ambiguous-name-only with no tie-break"*
- `GOAL-STATE.md:1362`: **`| r | 2,406 | 48.3% | … criterion 3 (217 ambiguous) is the one failure |`**

Git confirms it: `e66af350c "ledger §44: R 1.241% -> 0.558%"`.

**Criterion 3 as written** — *"ambiguous-only resolutions zero, **or** a recorded tie-break basis per
row"* — is satisfied by the first branch. **Ruby passes criterion 3.**

### A second mismatch worth recording

The reactivation quoted ruby **GAP 1,764**; this store reads **1,953** post-relay. A scan of every
`brain.db` on the box finds no store reading 1,764 — the same monotone offset as the 297
Rakefile/Gemfile scoping split (§14), not a different corpus.

---

## 18. THE MODULE-OWNER FIX — 29 bound, ruby-path only, `CLASS_LIKE` untouched

### The change

New pass `src/ast/ruby-module-owner-resolution.ts`, wired into the pipeline immediately after
`resolveMemberTargetsByOwner`. **`CLASS_LIKE` was not touched**, so php/typescript/javascript/java/
python cannot move. The only door into the new pass is `lower(sf.language) = 'ruby'`, asserted in its
SQL, and a store with no ruby rows costs one indexed query.

Rule (deliberately narrower than "a module declares it"):
1. `calls`, ruby-sourced, unbound, carries `metadata.owner`;
2. **exactly one** `symbol_type='module'` carries that name;
3. **exactly one** member of it carries the leaf name, and its kind is callable
   (`method`/`function`/`constructor`).

On binding it **removes** `bindingPolicy` (a bound row carrying `withdrawn-%` is the contradiction the
typescript lane paid for: 294,494 rows) and records `bindingBasis='ruby-module-owner'`, where a
binding's evidence belongs.

### Applied to the live store — invariant asserted, not observed

```
BEFORE resolved: 9,761
pass: {"scanned":528,"bound":29,"ownerNotAModule":279,"ownerAmbiguous":177,
       "noSuchMember":30,"memberAmbiguous":0,"notCallable":13}
AFTER  resolved: 9,790
INVARIANT: resolved rose by exactly bound (+29)  PASS
bound rows still carrying a withdrawn-% policy: 0  PASS
IDEMPOTENCE rerun: bound=0  PASS
```

### Why 29, not 48 — the reconciliation, stated rather than smoothed

§16 measured **48** withdrawn rows whose target is declared same-owner same-file. The pass binds
**29**. Every step is accounted for:

| | rows |
|---|---:|
| matched (§16) | **48** |
| owner is a `module` (the remaining 1 is class-like, a different question) | 47 |
| **declined: several modules share the owner spelling** | **−14** |
| boundable by the single-module rule | 33 |
| **declined: the only member is a `property` (`attr_accessor`), not callable** | **−4** |
| **BOUND** | **29** |

The 4 declined are all `Sinatra::Delegator.target`, declared `attr_accessor :target` at
`lib/sinatra/base.rb:2120`. Admitting a property into a `calls` resolution is the rule the ts lane
already priced (TS-T1: only when the stored `return_type` declares a callable type); **ruby publishes
no `return_type` for an `attr_accessor`**, so these 4 stay declined and are NAMED here rather than
given an invented rule.

The 14 declined on shared spelling are the 181-class the §16 note predicted (`Helpers` is both
`Sinatra::Helpers` and `Sinatra::RespondWith::Helpers`); a shared owner name is a guess and this pass
does not guess.

### Source-verified bindings

```
RouteAddedTest.procs        :16 uses,  :6  'def self.procs ; @procs ; end'
ContentFor.content_blocks   :135 uses, :191 'def content_blocks'
IntegrationStartHelper.wait_timeout :62 uses, :52 'def wait_timeout'
```

### Falsification: 7/7 PASS, and proven able to FAIL

`validation/ruby-lane/module-owner-falsification.ts`, four arms on a copy of the live store:

| arm | planted | expected | result |
|---|---|---|---|
| A | single module, one callable member | BIND | **PASS**, landed on the intended declaration, cleared the policy, recorded its basis |
| B | owner names **two** modules | refuse | **PASS** |
| C | module declares no such member | refuse | **PASS** |
| D | only a `property` member | refuse | **PASS** |

**Mutation test (a falsifier that cannot fail is decoration).** I removed the ambiguity guard and made
the pass bind any member of the module — a guessing pass. The falsifier then **FAILED on C and D while
still passing A**, exactly as it must. The pass was restored and re-verified.

*One harness correction worth recording:* the first version planted its rows on whatever module the
store returned first, which was a **yaml** module (`.rubocop.yml`), so the POSITIVE arm failed for the
harness's reason rather than the pass's. The harness now selects a **ruby** source explicitly — the
same "test the interface the code actually sees" lesson as §12.

### Final ruby-scoped census (16,693 row of record)

| | rows |
|---|---:|
| resolved | **8,998** |
| external | 4,103 |
| by_design | 1,639 |
| **GAP** | **1,953** |
| **RAW** | **53.90%** |
| **NET** | **71.47%** |

The 29 bindings moved `by_design` → `resolved`, leaving GAP unchanged at 1,953 — a rebind improves
coverage, and GAP is the "nobody looked" column, which this pass does not clear.
