# SECOND LANES — the plan

This is the plan for the **ten languages the owner assigned to this workstream** (the "second set"),
the rule by which every number about them is stated, and the phase order each lane follows.

It is not a wish list. Every number in it was measured, and every claim carries the file it can be
re-checked against.

Related files, deliberately separate so each has one owner and one update rule:

| file | role | who writes |
|---|---|---|
| `docs/second-lanes/PLAN.md` | this file — the contract: phases, rules, discipline | lead |
| `docs/second-lanes/LEDGER.md` | the durable record: per-lane state, defects, fixes, numbers | lead (lanes file proposals) |
| `validation/second-lanes/instrument/` | the denominator instrument every number runs through | lead |
| `validation/second-lanes/<lane>/` | per-lane evidence (censuses, oracle runs, A/B) | the lane agent |
| `docs/analyzers/<lane>.md` | the canonical analyzer page (8 measured sections) | the lane agent |

---

## 1. The ten languages, and what is NOT ours

**Ours (lead + 4 lanes):**

| lane | analyzer | corpus on disk | live store | why it is in this set |
|---|---|---|---:|---|
| `clojure` | `src/ast/real-clojure-analyzer.ts` | `.corpus3/clojure-clojurescript`, `clojure`, `clj-kondo` | yes (`.tmp-un3/clojure`) | a whole kind (`uses`) at **0 resolved** of 2,724; 1,864 unexplained rows |
| `solidity` | `src/ast/real-solidity-analyzer.ts` | `solidity` (420 `.sol`), `.corpus3/solidity-oz` | yes (`.tmp-un3/solidity`) | 13,630 GAP; `imports` **1,065 edges, 0 resolved** |
| `php` | `src/ast/real-php-analyzer.ts` | `phpmyadmin`, `phpunit` (4,463 `.php`) | no | largest untouched corpus; `$this->`/trait/FQN tiers |
| `erlang` | `src/ast/real-erlang-analyzer.ts` | `otp`, `rebar3` (4,409 `.erl`) | no | `mod:fun` remote binding + `part_of`/`exports` |
| `lua` | `src/ast/real-lua-analyzer.ts` | `lazy.nvim`, `rocks.nvim`, `plenary.nvim` (628) | no | module-table binding; requires a `require` resolver |
| `julia` | `src/ast/real-julia-analyzer.ts` | 1,556 `.jl` across 8 repos | no | dispatch/`include` scoping; `part_of`/`decorates` unverified |
| `graphql` | `src/ast/real-graphql-analyzer.ts` | `gql-*` (1,489 `.graphql`) | no | schema-level `extends`/interface-member supply |
| `protobuf` | `src/ast/real-protobuf-analyzer.ts` | `pb-googleapis`, `pb-grpc` (278 `.proto`) | no | smallest surface; cross-file message/service refs |
| `objective-c` | `src/ast/real-objective-c-analyzer.ts` | `afnetworking`, `sdwebimage` (153) | no | **0 fixtures, 0 differential** — weakest lane in the fleet |
| `scala` | `src/ast/real-scala-analyzer.ts` | `scala3` (18,446 `.scala`) | partial | `mixes_in`/`implements`/given-implicit resolution |

**Standbys if a lane collides or dies:** `fsharp` (73 fixtures), `nim` (5,745 files), `powershell`
(6,098 lines).

**NOT OURS — owned by the top-15 workstream, never touched here:**

```
typescript  dart  java  go  javascript  kotlin  c  csharp  cpp  rust  swift  ruby  python  elixir  r
```

Also not ours: `docs/index-integrity/OPEN-WORK.md`, `DEFECT-LEDGER.md`, `BOARD.md`, `GOAL-STATE.md`,
`docs/index-integrity/axis-b-registry.json`, `script/m14/verify-fleet.ts`, and **any** file under
`src/ast/` whose name belongs to a top-15 language. A finding there is **reported to the owner**, never
fixed here.

---

## 2. THE DISCLOSURE RULE (hard gate — no exceptions)

> **A number about a language is not quotable until the instrument prints all six counts.**

This exists because the previous round published "2,000 resolved" where the population was 60,000. The
denominator was wrong, the sample was a part, and nothing on the page said so.

### 2.1 The six counts, on every claim

```
files      indexed / admitted                      corpus completeness FIRST
edges      attributed by the INDEXER'S OWN ROUTER    <- the denominator, never COUNT(*)
             = resolved + external + refused-with-policy + GAP
GAP        split into named-policy and UNEXPLAINED   <- UNEXPLAINED is the only defect bucket
wrong      WRONG / (OK + WRONG)                      decided only, never over "resolved"
store      lock-free? quick_check ok? status? post-processing ran?
verdict    QUOTABLE | POPULATION-NOT-QUOTABLE (with the reason and the coverage)
```

### 2.2 The contract must close, printed on every run

```
edges    = resolved + external + refused_named + gap
coverage = resolved / (edges - external)          internal only
wrong_rate = wrong / (ok + wrong)                 decided only
COVERAGE = resolved_files / admitted_files        printed beside every rate
```

If the buckets do not sum to `edges`, the run is INVALID and the number is not reported. The contract is
the instrument's self-test.

### 2.3 What `COUNT(*)` is guilty of, measured

Two stores I measured today. "Store-wide `COUNT(*)`" is the number a naive script prints; "router" is
the same store attributed through `detectLanguageFromPath` — the function the indexer itself uses.

| store | naive `COUNT(*)` | router-attributed | what the naive count stole |
|---|---:|---:|---:|
| clojure | 44,730 | 42,729 | 2,001 |
| solidity | 96,427 | 40,684 | 55,743 |

The solidity store is 899 files of which 457 are `.sol`; **36,453 rows have `source_symbol_id IS NULL`**
and are therefore invisible to any `INNER JOIN` through the symbol. A population that is not counted
cannot be fixed — and, historically, was silently reported as resolved.

**Therefore: one instrument, `validation/second-lanes/instrument/denominator.ts`, is the only permitted
source of a per-language number.** It attributes through `detectLanguageFromPath`, merges file-level
rows by parsing the id (`<projectId>:rel:file:<path>:<target>:<kind>:<line>`), and prints the contract.
No lane may hand-count, and no lane may quote a `COUNT(*)`.

### 2.4 The denominator must be able to disagree with itself

The instrument runs a **cross-check arm**: the same store counted two ways (map-based attribution, and
SQL predicates built from the canonical taxonomy). When the two disagree the run is invalid.

This arm has now caught **four** defects, none of them by reading code:

| # | where | symptom |
|---|---|---|
| 1 | instrument arm 2 | `NULL IN (...)` is NULL → named-policy read **10** where the truth was **2,573** |
| 2 | instrument arm 2 | assigned instead of added `gap` → **137** file-level GAP rows dropped |
| 3 | instrument arm 2 | residual by negation over nullable predicates → **1,727** phantom rows where truth was **0** |
| 4 | clojure census | mis-aliased `target_external` as the bound target → **137** rows dropped, census said 1,727 for 1,864 |

### 2.5 ONE taxonomy, imported, never restated

`src/ast/binding-policy-taxonomy.ts` is the single place that decides whether an unresolved row is a
**result** (`external` / `by_design`) or a **GAP**. Its header documents the *same* NULL trap this
workstream's instrument hit independently, in the same shape, with the same symptom.

**Therefore every census for these ten lanes imports it** — `isByDesignPolicy`, `byDesignPolicySql`,
`declaredExternalSql`, `gapSql`, `unattributedRowsSql` — and no lane may re-spell the predicate. The
instrument's four buckets are `resolved | external | by_design | residualPolicy | gap`, where
`residualPolicy` is a policy the taxonomy recognises as neither (currently **0** in both live stores)
and is derived **by subtraction over the closed partition**, never by a negation a NULL can defeat.

A **census must agree with the instrument to the row, or name why it does not.** Both P1 censuses close
exactly.

---

## 3. Rules that bind every lane (stated once, here)

| # | rule | why it is a rule |
|---|---|---|
| **R1** | **NO REGEX over source text.** Edges are emitted from the tree-sitter AST only. A regex may not decide a name, a visibility, a target, or a kind. | `script/m14/no-regex-gate.sh` → the AST census. Regex matches comments and strings, misses nesting, and breaks silently on the next grammar. |
| **R2** | **No fabricated number.** A count either has a command that re-derives it or it is not written down. A measured zero and an unknown are different, and the word `UNKNOWN` is used when nothing measured it. | The campaign's recurring defect. |
| **R3** | **A refusal is a RESULT.** An unresolved edge carrying a named `bindingPolicy` + evidence is finished work. An unresolved edge with no policy is a bug. | `GOAL-STATE` criterion 2, and the `refused-` vs `declared-external` distinction (0.73 pts of coverage in the go precedent). |
| **R4** | **Refusals must not inflate coverage.** Moving a row to `external` or `by_design` shrinks the denominator; that is allowed only on the merits and must be argued in the ledger row. | go's package disposition took coverage DOWN on purpose. |
| **R5** | **One root cause, all sites.** A fix that reaches one of N call sites is not a fix. Grep for siblings before claiming done, and write the count of sites. | The board carries "first fix reached 2 of 6", "0 of 2 readers" — three separate times. |
| **R6** | **Wired is not executed.** A guard with no call site, or a store built with `--skip-post-processing`, reads as done while carrying the defect. Every fix is proven **from the store**. | R's guard never ran for weeks; kotlin's `decorates` guard had no call site. |
| **R7** | **Gates must be able to go red.** A new check ships with a mutant/falsifier that makes it fail. A check that cannot fail is decoration. | Fleet rule, and `verify-fleet`'s whole purpose. |
| **R8** | **Pinned build.** Each lane indexes from a build it pinned; `dist/` is shared, and a concurrent rebuild silently degrades a store. | JS's store was damaged exactly this way mid-run. |
| **R9** | **Serial indexing, under the fleet mutex.** `script/index-lock.sh acquire <label>` / `release <label>` / `status`. Never two index runs at once. A lock is cleared only when its holder is provably dead **and** it is older than a real index run — `status` reports holder + age and never clears automatically. | Four lanes racing corrupted nothing by luck, one held a lock 34 min doing nothing. **Corrected 2026-12-13**: this row named `script/m14/fleet-index-mutex.ts`, which does not exist; the real mechanism is `script/index-lock.sh`. A plan that cites a nonexistent script is the doc-vs-code defect this workstream exists to prevent, found in its own plan. |
| **R10** | **Disjoint write scopes.** A lane owns its analyzer file, its `<lang>-*.ts` helpers, `validation/second-lanes/<lane>/`, and `docs/analyzers/<lang>.md`. Nothing else. | Four agents share one filesystem; overlap loses edits silently. |
| **R11** | **Corpus completeness is disclosed, not assumed.** `files indexed / admitted` is printed before any rate. | TypeScript's rate is unquotable at 91.7% coverage, and that is the honest treatment. |
| **R12** | **No deletion of another agent's work.** Existing uncommitted edits on `main` are the top-15 lane's; leave them. | 470+ commits of work live here. |
| **R13** | **Commit by PATH, and check `git diff --cached --name-only` before every commit.** Never `git add -A`, `git add .`, or `git commit -a`. | Two agents share one index and it costs both ways: our commits `0eb39c624`/`665ef78ed` staged named paths, but their `705d5d6dd` swept **7 of our files** into their commit, and one of our own `git add` calls picked up **2 of theirs** (`validation/r-lane/…`) before it was caught. No code was lost; both commits carry work under the wrong message, and the next reader bisects the wrong change. |

### 3.1 Code-heavy, but the docs are part of the deliverable

This workstream is **code-heavy by design**: the output is resolver arms, refusal policies, oracle
checks and gates — not prose. But a lane is **NOT DONE** until its documentation states what its code
now does. Concretely, every lane closes with all four:

1. **the code** — the resolver/refusal/oracle change;
2. **the evidence** — `validation/second-lanes/<lane>/` with the census, the A/B, and the contract
   printed both before and after;
3. **the ledger row** — in `docs/second-lanes/LEDGER.md`, with the command that re-derives each number;
4. **the canonical page** — `docs/analyzers/<lang>.md` carries the eight measured sections
   (`TEMPLATE.md`), and its **relationship-ontology table leaves no cell unexplained**. A new or changed
   resolver arm changes that table in the same commit.

Docs are not a summary of the code; they are the declaration of the ontology the code implements. A
lane that changes what `overrides` means and does not change the page has left the two disagreeing.

---

## 4. The phase order (identical for all ten lanes)

Each phase produces a file. Each phase is falsifiable only after the one before it — P2 without P1 is
guessing, P3 without P2 certifies a defect.

### P0 — DENOMINATOR + REGISTRY ROW `[A]`
Run `denominator.ts` on the lane's corpus. Print the six counts and the contract. Write the row in the
ledger with `verdict` and `coverage`.
**Exit:** contract closes; cross-check arm agrees; `COVERAGE` printed.
**This phase requires no fix and is not expected to change any number.** It exists so the number is
never wrong in the way that forced a hand-fix last round.

### P1 — FAULT CENSUS: every row into a named cause `[A]`
Not "unresolved: 5,000". Each GAP row and each suspect binding gets a cause:

| cause | meaning | fixable by |
|---|---|---|
| `absent-target` | target declared in a file not in the corpus | corpus widening (measured, never assumed) |
| `truncated-region` | the kind is emitted but never bound (e.g. `uses` 0/2,724) | resolver work |
| `needs-entity` | a package/module/dir has no symbol to point at | a disposition decision (fleet-level, escalated) |
| `should-be-external` | a third-party name that never got the flag | analyzer flag fix |
| `ambiguous` | N equally valid candidates | a tie-break basis, or a refusal |
| `wrongly-bound` | bound, and wrong (receiver provenance proves it) | refuse, or bind correctly |
| `unexplained` | nothing above — no policy, no flag | this is the defect population |

**Exit:** every GAP row carries exactly one cause, the causes sum to `GAP`, and the census names the
`fixable` count per cause. **This is the file that tells the owner what is fixable before any effort is
spent on it.**

### P2 — RESOLVER WORK, ordered by population × yield `[B]`
Convert refusals to bindings only where the language justifies it; keep the refusal where it cannot.
Every new binding carries an `evidenceClass` and a basis tier. Every new refusal carries a policy name
and evidence. Order strictly by `population × expected yield` from P1, never by what is easy.

**Exit:** a real re-index, the contract reprinted, GAP down by the claimed amount, wrong-rate not up.

### P3 — ORACLE + DIFFERENTIAL `[B]`
Outside the top-15 the guard matrix is empty — `validation/m14/differential-baseline.json` carries
**0** entries for php, erlang, lua, objective-c, graphql, protobuf, julia, powershell, zig, haskell.
A fix with no independent oracle is a claim. Each lane builds a checker on its own toolchain:

`clojure` reader/`clj-kondo` · `solidity` solc/ABI · `php` `php -l` + reflection · `erlang` `erlc` +
`xref` · `lua` `luac`/`luacheck` · `julia` `--startup-file` + `Base.@which` · `graphql` schema parse ·
`protobuf` `protoc` descriptor set · `objective-c` `clang -fsyntax-only` · `scala` `scalac`/`scalap`.

**Exit:** OK / WRONG / UNVERIFIABLE per row, with a **plant-target**, a **plant-text** and a
**control-open** arm (the registry's own three-arm standard), and a denominator ≥ 500 decided rows.

### P4 — PROVE + WIRE `[B]`
Re-index from the pinned build; print the contract; A/B the wrong-rate on the **same** population.
Then mutants and fixtures so the lane can go red, and the canonical page updated.

**Exit:** ledger row updated with before/after; a mutant exists that fails when the fix is reverted.

---

## 5. How four lanes run (not six)

The owner's constraint: **this workstream has 4 agents at a time** (the top-15 workstream has 6). So
lanes run in waves of **four, never five**, and the lead itself is the fifth pair of hands.

```
wave 1  clojure      solidity     protobuf     graphql        <- two with stores, two smallest/structural
wave 2  php          erlang       lua          julia
wave 3  objective-c  scala        (+ fsharp, nim standbys if a lane dies)
```

**Why this order.** Wave 1 opens with the two lanes whose stores already exist (clojure, solidity), so
P0 can be validated against a known store and the instrument is proven before it is trusted on nine
other languages; and with protobuf and graphql, which are the smallest and most structural, so the
*shape* of a finished lane is established early. Wave 3 ends with the two hardest (objective-c has no
fixtures at all; scala's corpus is 18,446 files and its store is partial).

**Supervision is the lead's job, not a passive one:**

- the lead runs every P0 and P1 itself (they are measurement, and a measurement done by an interested
  party is how a wrong denominator ships);
- a lane may not start P2 until its P1 census is reviewed and the fixable count is agreed;
- the lead re-runs the lane's own command before accepting a number — **accepting a number without
  running it is the defect this whole plan exists for**;
- a lane that is blocked is **unblocked or retired**, never left idle claiming progress;
- an index run is started by the lead only, under the mutex, from a pinned build.

---

## 6. Sequencing inside a wave

1. Lead: P0 for all four lanes (one instrument run each) → ledger rows, verdicts.
2. Lead + lanes: P1 census per lane → **the fixable table**.
3. Lead picks the order from `population × yield`; lanes then own P2 → P4 independently in disjoint paths.
4. Failing that, a lane that finds its fixable count is small is **closed as finished** rather than
   given busywork — "no defect" is a result when it is measured.

---

## 7. Definition of DONE for a lane

All seven, simultaneously:

1. contract closes on a re-run the lead executed;
2. `COVERAGE` printed (`indexed / admitted`) with a stated reason for every excluded file;
3. **UNEXPLAINED = 0**, or every remaining row carries a named policy with committed evidence;
4. wrong-rate measured on ≥ 500 decided rows with all three control arms;
5. no regex added (AST census unchanged or improved);
6. a mutant exists that fails when the fix is reverted;
7. `docs/analyzers/<lang>.md` matches the code, with no unexplained ontology cell.

A lane missing any of the seven is `IN PROGRESS` in the ledger, and the ledger names which one.
