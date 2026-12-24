# CAMPAIGN STATE — the durable handoff (rewritten 2026-12-03 21:09, day 4)

> **ARCHIVED — superseded.** This record was absorbed into `docs/index-integrity/CAMPAIGN-HISTORY.md`; do not read it first after a compaction. Kept for provenance.

Read this first after any compaction. It replaces narration with measured numbers.
Every figure below was produced by a command re-run twice in a quiet window (`procs=0`).

---

## THE GOAL, restated

Drive backbencher-brain's index / analyzers / tools / docs to **zero open defects, in waves**.
Wave 1 = the 70 OPEN ledger items, each fixed, measured, re-verified with **old-vs-fixed evidence
committed to git**. Standing reviewers hunt NEW defects in parallel. The lead supervises, verifies
every claim independently, and **rejects unproven ones**. New finds become the next wave.
Benchmarking stays DEFERRED until the ledger is genuinely empty and the index is clean by
reindex + measurement.

**Status: ACTIVE. Not complete.** The code is ahead of the record; the record is the blocker.

---

## WHERE WE STAND — the three departments, measured 2026-12-03 21:09

| department | measure | value | verdict |
|---|---|---|---|
| **indexer** | files / symbols / edges / imports | **7,346 / 215,525 / 783,725 / 33,047** | STABLE, matches baseline |
| indexer | orphans | **0** | CLEAN |
| indexer | vectors | **215,282 = 99.8873%** (243 uncovered) | by design, W7 |
| indexer | `is_declaration=1` | **3** | W5 = MEASURED-SOUND (population is genuinely tiny) |
| indexer | `docstring` present | **89** | expected: doc-comment-free corpus |
| indexer | `super_types` present | **135** | W5-class, sound |
| indexer | `api_contract_path` present | **38** | W5-class, sound |
| indexer | `has_syntax_errors=1` | **113** | FIXED to 115-recorded identity |
| indexer | `error_report NOT NULL` | **115** | `115 = 113 hard + 2 declared-dialect + 0 unexplained` |
| **enrichment** | `context` populated | **535,621 of 783,725 = 68.34%** | **✅ FIXED `9c32467e1` — 2,274 → 535,621; 1,209 distinct** |
| enrichment | `confidence` = 0.9 exactly | **459,735 of 463,461 calls = 99.20%** | **🟡 literal by design, documented — not a measured claim** |
| enrichment | `metadata` populated | 783,725 = 100.00% | sound |
| **cross-language** | `is_cross_language=1` | **18 of 783,725** | **🔴 18 of 18 are FIXTURES; 0 real product hand-offs** |
| cross-language | `bridge_mechanism` set | 18 (subprocess 12, import-path 2, http-contract 2, generated-code 1, ffi 1) | bridges land, population thin |

**Three hollow fields, one class** — full evidence in `CROSS-LANGUAGE-FIXTURE-ONLY.md`:

| field | looks like | actually is |
|---|---|---|
| `context` | a "why" per edge | **0 of 783,725** — no writer exists at all |
| `confidence` | 100% populated | **99.20% of calls sit at one literal** (`real-typescript-analyzer.ts:5628`) |
| `bridge_mechanism` | 18 real hand-offs | **18 of 18 between fixtures**; 0 in product source |

**The rule that follows: non-NULL is not measured.** A field reporting the constant it was
initialised to is the definition of asserting a measurement never taken.

### The one number that matters most

**`context` = 0.00%.** Enrichment's whole job is the *why* — the sentence that says what a
relation MEANS. W25/W26 fixed the *documentation* of the semantics and the *honesty strings*, but
the column that carries the why is empty on all 783,725 edges. That is RQ-5's enrichment lane and
it is the largest real gap left. **It is not a record defect. It is product work.**

---

## WAVES

| wave | scope | state | commits |
|---|---|---|---|
| **Wave 1** | 123 ids, `DEFECT-LEDGER.md` (A–L, R) | **CLOSED — 0 OPEN** | see ledger |
| **Wave 2** | 2 owner decisions, `WAVE-2-PLAN.md` (RQ-1/2/3) | RQ-1 DONE, RQ-2 DONE, **RQ-3 PARTIAL** | `89b7b4214` |
| **Wave 3** | 5 defects `WAVE3-NEW-DEFECTS.md` + W14 carried | **code DONE, record STALE** | `a507f13ea` `48b6aafac` `78547cf5b` `c77652e7d` |

---

## FIXED — committed and independently re-measured by the lead

| id | defect | commit | old → fixed |
|---|---|---|---|
| **W14** | orphan detector ranked `TaintAnalyzer` #1 though imported+instantiated | `a507f13ea` | `13,673 → 13,662`; both symbols gone from top-5; −11 = 10 fn + 1 cls, **0 files** |
| **W22** | `exactCallers` pinned to `edgeLimit` while `totalsAreLowerBounds` stayed false | `48b6aafac` | `L=200 exact=200 lb=True` · `L=5000 exact=513 lb=False`; identity holds |
| **W23** | published `syntaxErrors 113` vs 115 recorded | `c77652e7d` | `115 = 113 + 2 + 0 unexplained` |
| **W24** | gate passed 7/7 on a comment-only file | `78547cf5b` | 7 → **12 checks**, `0/12` on comments |
| **W25** | `project-stats.ts:175` said "non-blank"; store says PHYSICAL | `c77652e7d` | `engine.ts` 3040/3040 · `doctor.ts` 806/806 |
| **W26** | `BB_ANALYZE.md:192` contradicted `:211` | `c77652e7d` | one sentence, PHYSICAL |
| **instrument** | 3 bugs in my OWN measuring tool | `0b4911dc1` `c395d7edd` `98ac9f915` | incl. `m59:156` = `=== false \|\| === true`, a **tautology** — the reason W22 escaped its own cap gate |

---

## NOT DONE — the todo list

| # | item | why it is not done | done-condition |
|---|---|---|---|
| **T1** | **Enrichment `context` = 0.00%** | the why is empty on every edge; W25/W26 fixed only the docs | a measured non-zero `context`, old-vs-fixed, committed |
| **T2** | **Ledgers still say `REAL`** for 6 fixed defects | WAVE1 W14 + all 5 WAVE3 cells unflipped | every fixed row carries FIXED + its commit id |
| **T3** | **`request` column absent** | I claimed it twice; `grep '| request |'` = 0 across all 3 ledgers | column exists, every row cites `RQ-n` or `—` |
| **T4** | **1,182 vs 1,186 vs 1,191** unresolved relative imports | four candidate values, none reconciled | one number + the command that produced it |
| **T5** | **RQ-3 cross-language 18 of 1,191 real hand-offs** | bridges land but population is thin | marked edges rise toward 1,191, proven on a REAL repo |
| **T6** | m59 8 pre-existing failures | measured identical at HEAD, not regressions | 24/24 |
| **T7** | artifact staleness | 4 times a real fix looked absent because `dist/` was not rebuilt; the parity gate only WARNED and was in no chain | **ENFORCED `26dd0e443`** — now a real `check(...)` and wired into `npm run verify`; RED->GREEN proven by touching src (FAIL 11/12, exit 1) then `npx tsup` (PASS 12/12, exit 0) |

---

## HARD RULES (owner's own words, in force)

1. **English only.** Every reply, summary, recommendation. Never Chinese.
2. **One language = one permanent lane.** Never fork a lane, no replacement, no specialist.
3. **8 slots always full.** A finished lane is refilled with a DIFFERENT language.
4. **`src/ast/parallel-indexer.ts` is LEAD-ONLY.** Lanes message the lead with the exact statement
   and the measurement; the lead edits.
5. **No destructive git** (`checkout`/`restore`/`reset`/`clean`) — other agents write concurrently.
   `git add <explicit paths>` only, never `git add -A`. No agent-attribution footers.
6. **DB read-only:** `sqlite3.connect('file:<corpus-root>/.bb/projects/1d3d57103be91b8f9716d70199fe28a3f39245d9/brain.db?mode=ro', uri=True)`
7. **Never `web_search`/`web_fetch`** — they hang the machine.
8. **Never run `bb index`** from a lane; the lead owns reindex/rebuild.

## THE VERIFICATION RULE — the one that keeps biting

**A number is a statement about a population AND an instant.** Re-measure twice, serial, and quote
the command. Three of my own published numbers were wrong this campaign and one gate was a
tautology. **"Data changed" ≠ "label changed". A gate never seen to fail does not exist. A fix
without a before/after number is rejected.**

---

## OPERATIONAL STATE — 2026-12-07, cross-corpus wave

Written because these facts were being lost in chat and cost cycles.

### The main store is EMPTY of derived data, and it is the lead's fault, not corruption

`~/.bb/projects/1d3d57103be91b8f9716d70199fe28a3f39245d9/brain.db` measured 2026-12-07 15:36:

| table | rows |
|---|---|
| brain_file | 19,606 |
| brain_symbol | 826,459 |
| **brain_relationship** | **0** |
| brain_import | 0 |

`quick_check` = ok; `freelist_count` = 1,224,958 of 1,738,063 pages (~70% free, i.e. rows deleted,
pages not reclaimed); `brain_index_status.status` = `partial`, `last_full_index` = 2026-12-04.
**7.1 GB on disk for an empty relationship table.**

CAUSE: the lead ran `bb index --force` on the main store. The wipe phase completed; the rebuild died
under `database is locked` contention from orphaned index processes the lead had left behind after
killing runs that were in fact healthy. **This is a process error, not corruption.**

CONSEQUENCE: **every resolution number quoted before 2026-12-07 is unreproducible from the main
store and must not be cited.** Re-measure on isolated stores. Nobody is currently rebuilding the main
store — verified by checking every `bb index` process on the box; the other agent is indexing
`.cmp/snap2`, a different project.

### The 15 GB `.cmp` corpus polluted every earlier number

`.cmp/` is byte-exact copies of released trees plus snapshots (untracked, regenerable). It was being
self-indexed: **12,114 of 19,606 files were `.cmp`, carrying 1,462,162 of 2,271,686 relationships —
63% of the graph.** Every number computed from that index described vendored copies of code this
repository already indexes. Excluded in `9b6d1a13b` via `.bbignore`. Same class as the `.corpus*/`
rule already there.

### Lane isolation recipe (CORRECTED)

`BB_DATA_DIR` isolates a lane's store. **Do NOT assume `/tmp` persists** — it differs per sandbox
(one lane measured it wiped between tool calls, another measured it persisting). The workspace path
is always safe and is gitignored by `.gitignore:162 /.tmp-*/`:

```
mkdir -p <repo>/.tmp-<lane>/corpus
export BB_DATA_DIR=<repo>/.tmp-<lane>/bb-data
./bin/bb index <repo>/.tmp-<lane>/corpus          # corpus copy under the same dir too
```

Indexing cost measured: **76 files ≈ 5m 21s** (parse 205 s, derive 61 s). Size corpora accordingly;
`--skip-post-processing` then one `--post` avoids re-deriving five phases per experiment.

### The canonical unresolved definition (all lanes must report against this)

```sql
SELECT COUNT(*) FROM brain_relationship
WHERE relationship_type IN ('calls','uses','references','instantiates')
  AND target_symbol_id IS NULL
  AND json_extract(metadata,'$.isExternalTarget') IS NOT 1;
```

### FIVE metadata keys can carry an external claim; the store reads ONE

`brain_relationship.target_basis` (`src/brain/schema-ddl.ts:134`) tests **only**
`json_extract(metadata,'$.isExternalTarget')`. The arbiter's `EXTERNAL_KEYS`
(`script/m14/incoming-rule.ts:56`) accepts several. Keys found INVISIBLE to the store, each with a
lane that emits it:

| key | found by | promoted by statement 2c? |
|---|---|---|
| `isExternal` | bash lane | yes |
| `languageNamespace` | java + graphql lanes | yes |
| `external` (integer 1 only) | lua/r lane | yes, `= 1` ONLY — the same key is a TEXT marker elsewhere |
| `remoteRef` | data-langs lane | no — yaml lane dual-publishes instead |
| **`isStdlib`** | **go lane** | **NO, and must not be** |

**`isStdlib` is deliberately excluded, on measurement.** On the go lane's 472-file consul corpus,
`isStdlib=1 AND target_symbol_id IS NULL` = 3,951 rows, of which **1,839 are REFUTABLE** — the corpus
declares a symbol with that exact name: `T` (791), `Errorf` (228), `Context` (199), `Duration` (82),
`New` (66), `Join`, `Contains`, `Unmarshal`. Promoting them wholesale would convert 1,839 rows from
"unresolved" to **wrong external claims** — a resolved-but-INCORRECT result, which the owner has
stated is worse than unresolved.

The gate's own source agrees and says why (`incoming-rule.ts:1589`): `isExternalTarget` means "my
file cannot see this", while `isStdlib` means something about the **name's origin** — and
`verifyExternalClaim` asks "does the project declare the target?", a question about this project's
declarations, posed to claims that are not about them. The correct Go-side fix is a **qualified**
proof: dual-publish only where the edge is package-qualified to a stdlib import in the same file
(`fmt.Errorf` cannot be the project's bare `Errorf`), which refuses the bare-read collisions by
construction.

---

## ORDERING AND INSTRUMENT HAZARDS — learned the hard way, 2026-12-07

Four separate defects this session had the same shape: **a fact that is true but unread, or a
measurement that is a sample wearing a population's clothes.** They are recorded together because
each one cost a cycle and none is specific to the lane that found it.

### 1. Never rebuild `dist/` while a `bb index` run is in flight

`npx tsup` rewrites the hashed chunk filenames (`chunk-XXXX.js`, `framework-intelligence-XXXX.js`).
Workers forked by a RUNNING index import those names at load time, so a rebuild mid-run makes them
import modules that no longer exist:

```
ENGINE_EMPTY: Cannot find module '.../dist/framework-intelligence-DA5OI7XL.js'
```

Measured by the javascript lane on webpack: **10,473 files failed**, 10,808 across the store. The
store is then partly built from failed loads and its relationship counts are not trustworthy. The
indexer is correct to report this and to require `--post`; the fault is procedural. **Rule: check for
a live index before `tsup`** (`ps -eo args | grep "bin/bb index"`). The lead broke this at least four
times as well.

### 2. A JOIN through `source_symbol_id` is not a census of the table

`brain_relationship.source_symbol_id` is **NULL for 87% of a JavaScript store** (moment: 103,424 rows,
90,001 NULL). An instrument that JOINs through it measures the minority that DID bind a source symbol
while reporting the result as the population:

```
calls rows carrying calleeExpression, WITH the join:   5,148
calls rows carrying calleeExpression, NO join:        81,231   <- the real population
```

This inverted a correct finding into a wrong one by ~25x and was only caught by an independent
ground-truth count (`builtin-prototype-member` claims = 3,460 whole-store, matching the original
number exactly). **Rule: every population number carries a receipt — rows the query touched vs the
table's own total.** A sample is never a population, and a JOIN can silently make one look like one.

### 3. A guard added to one of N sites is not a guard

The nested-type external claim (`import com.foo.LocalCache.Strength` where `LocalCache` is project
code) had to be blocked in BOTH statement 2b (`metadata.importedBinding`) and statement 2c
(`metadata.isExternal`). Guarding only 2b left the fixture failing, because an analyzer publishing
`isExternal: true` bypasses 2b entirely. Disabling either guard alone turns the test red. This is the
campaign's most repeated defect shape and it now has a fixture.

### 4. `OUTER` is a reserved SQL word, and the error reads like a structural bug

Aliasing a correlated subquery `outer` makes the whole statement fail to prepare with
`near "WHERE": syntax error`, which looks like broken clause structure rather than a naming problem.
Two falsification attempts were spent hunting a structural cause before the alias was renamed to
`pfx`. If a big SQL statement fails near a clause boundary it did NOT write, suspect an identifier.

---

## THE CENSUS: `calls` IS TWO POPULATIONS, AND MOST MEMBER CALLS HAVE NO PROJECT TARGET

Every lane in this campaign reported ONE aggregate unresolved number, and it hid the whole
structure. Measured across four corpora by the javascript lane and reproduced independently by
the lead on the typescript store, the split is consistent:

| corpus | bare `fn()` unresolved | member `a.b()` unresolved |
|---|---|---|
| moment | 0.9% | 92.3% |
| lodash | 20.3% | 98.4% |
| express | 41.5% | 98.3% |
| react | 11.5% | 90.9% |
| vue (TS, lead-verified) | 3.6% | 49.3% |

**A bare call is essentially solved; a member call is essentially unsolved.** That is the real
state of the resolver, and no aggregate number could have shown it.

### But "member calls are unsolved" is NOT the same as "member calls are fixable"

Decomposing the vue store's 5,155 unresolved member calls by whether a project member of that
leaf name exists at all (receipt: 35,695 table rows, 5,155 read, no JOIN through
`source_symbol_id` — that column is NULL for 22,359 of 35,695):

```
leaf names NO project member at all    3,247   external / host / assertion chain - unanswerable
leaf names a UNIQUE project member     1,273   would need RECEIVER PROOF to bind
leaf names MANY project members          635   never safe to bind by name
```

**63% of the "unsolved" member calls can never be answered by this resolver at all**, because no
declaration exists to point at. They are not a defect and no amount of receiver typing fixes them.
Only 1,273 rows are reachable, and every one of them requires knowing the receiver's type — which
is the receiver-typing redesign, not a gate.

The receiver IS sometimes knowable (`Vue.extend` where `extend` is a real member), but the honest
answer today is already produced: those rows carry `typescriptUnresolvedReceiver: true` and
`bindingPolicy: withdrawn-unproven-receiver`, which is correct. Refusing to guess is the right
behaviour; the gap is that the analyzer cannot type the receiver, and inventing a type would be a
wrong binding.

### WHERE THE WORK ACTUALLY IS, per the censuses

The extended mission asked for ALL applicable relationship types. The censuses (moment/react/
lodash/express, redis/newtonsoft, ggplot2/lua-kong/scalatra/ripgrep, vue/vscode) say the
non-`calls` types are largely HEALTHY on modern corpora:

- `overrides` 1,720/1,720 resolved (react) · `renders` 3.4% unresolved · `extends` 3.5%
- `contains` 0% unresolved on js, 2% on c (after the containment repair)
- `implements` produces ZERO rows on JavaScript; on C# its 48% "failure" is entirely .NET
  interfaces outside the replacement catalogue
- `instantiates` is the one non-`calls` type with a real gap: 58% on Scala, 31.6% on react,
  96% on go BEFORE the package-locality fix (which bound 1,488)

So the owner's instruction to cover all applicable types was right to state, and the census
proves the answer: the types are mostly fine, and `calls` (specifically member calls) plus
`instantiates` are where the remaining work is.

### The purest wrong-binding class found in the whole campaign

The javascript lane's Fix 5: a row whose own metadata said `bindReason: receiver-not-typable`
was **bound by name anyway**. The receiver-typing chain has three outcomes; two paired their
reason with the marker the store withdraws on (`javascriptUnresolvedReceiver`), and the third
wrote the reason and returned WITHOUT the marker. `resolveMemberTargetsByOwner` selects for
withdrawal by that key alone, so the row recorded its own failure to prove a type and then got
a target regardless.

```
moment  724 bound while claiming receiver-not-typable  -> 0
react   164                                            -> 0
lodash   69                                            -> 0
express   3                                            -> 0
```
718 of moment's 724 are `this` inside an OBJECT LITERAL method (a class body binds `this`, an
object literal's does not). Verified against source: `this.hours()` bound to the `hours`
VARIABLE in a different module.

**The general lesson, which applies to every lane:** a reason and the marker that acts on it are
TWO writes. A pass that emits one without the other produces a row that says it failed and is
then treated as resolved. When adding a refusal, add the reason AND the marker, and check that
the consumer selects on the marker you actually wrote.

---

## THE VERIFICATION PASS: WHAT "RESOLVED" ACTUALLY MEANS

Every number this campaign produced until now treated `target_symbol_id IS NOT NULL` as
"resolved". **Nothing verified the target was the right symbol.** The campaign's own rule — a
wrong resolution is worse than an unresolved one — was therefore unenforced by any instrument.

A verification pass now exists (`script/xl/verify/`). It reads the source file at each resolved
row's line and asks whether that line can only mean the bound target. Four verdicts, and the
distinction between the last two is the point:

```
OK            the source line can only mean the bound target
WRONG         the source line refers to something else
UNVERIFIABLE  the line cannot decide it (NEVER counted as OK)
NO_SOURCE     no readable source at that line (index drift, not a verdict)
```

### The instrument must itself be falsified, and mine failed first
The first version checked "does the target's name appear on the source line". It passed 28,317 of
28,317 and was worthless: a same-named binding to the WRONG FILE has the name on the line by
definition, so the check could not fail. Name presence is not evidence. That is the third
vacuous-arm failure in this campaign and the most expensive, because a green verification pass
would have been trusted by everyone downstream.

The python lane then found a false-positive class in the corrected rule: `import flask` binds no
name for `app_context` yet makes `flask.app_context` reachable, so module-qualifier reachability
is part of the rule, not an extra. My 1,735 WRONG fell to its honest 1,204.

### What it found — one resolver defect, in every language
Strategy 1 (`r1-qualified-name`) JOINs `target_external = _res_qname.qualified_name`, and
`_res_qname` is PROJECT-WIDE. For any symbol whose qualified name is just its own name — every
python module-level function, every JS/TS method whose owner is not published in the qualified
name — that matches a **bare leaf with no file scoping at all**.

Measured on every store on disk, counting r1 rows with no dot in the target spelling and
`is_cross_file=1`, then asking whether the source file has ANY import reaching the target's file:

| store | r1 bare+cross | no reaching import |
|---|---:|---:|
| python | 11,392 | 3,352 |
| javascript | 10,879 | 6,217 |
| typescript | 4,042 | 3,238 |
| C (redis) | 249 | — |

Fixed in `705b7630c`. Withdrawals, and **zero** of them had a same-file candidate the resolver
should have preferred — so withdrawal, not rebinding, was right. There was nothing correct to
point them at.

### Per-language results so far
| lane | corpus | resolved | verified OK | WRONG |
|---|---|---:|---:|---:|
| markdown + data | chartjs, socket.io, consul | 21,902 | 21,898 | **4** |
| bash | consul + nomad | 4,304 | 3,309 | **11** |
| python | pygments+rich | 28,317 | 7,130 | **1,204** |

The markdown WRONG rows are one mechanism: a heading appearing twice (`### X` at 110, `#### X` at
285) where GitHub numerals the second `#x-1`; the row's own `line_number` says 285 while the
resolver picked the first heading at 110 — **the row contradicts itself**.

The bash WRONG rows are POSIX binaries bound to shell variables of the same name:
`hostname=$(hostname)` → the variable, `$(id -u)` → a variable named `id` in an unrelated script.

### What this pass is and is not
It does NOT resolve anything and does NOT shrink the unresolved count. It reclassifies
confidently-wrong rows out of "resolved", which will RAISE the unresolved count. That is the
correct direction under this campaign's own rule, and any report that shows unresolved going down
after a verification pass should be suspected of converting UNVERIFIABLE into OK.

---

## HAZARD 5: `source_symbol_id` IS NULL FOR MOST OF THE ROWS YOU NEED IT FOR

The r1 scoping fix (`705b7630c`) joined `brain_relationship.source_symbol_id` to reach the source
file. On the react store that column is NULL for **33,078 of the 39,416** rows the pass exists to
examine. The pass therefore scanned 6,338 rows, withdrew 0, and reported `withdrawn: 0` — and the
defect looked closed. It was not.

This is the SAME instrument bug this campaign had already documented twice, committed by the lead
in the fix written to address it. The general statement, which should now be treated as a rule
rather than a warning:

> **A pass whose purpose is to examine unresolved or mis-resolved rows CANNOT join through
> `source_symbol_id`.** Those rows are exactly the population where it is NULL. Read the source
> from the ROW ID instead, which carries it in two shapes:
> - `<project>:rel:file:<relativePath>:<name>:<relType>:<line>` — source is a FILE
> - `<project>:rel:<sourceSymbolId>:<targetName>:<relType>:<line>` — source is a symbol

Fixed in `8f16e9299`: 39,416 scanned, 29,180 withdrawn, 10,236 kept. The kept rows all have an
import reaching the target's file, which is the evidence the filter discriminates rather than
refuses wholesale.

**How this was caught:** lane-javascript reported that `r1-qualified-name` accounted for 15,622 of
15,622 wrong calls on moment — a two-orders-of-magnitude disagreement with my own pass's
"withdrawn: 0" on the same strategy. Two instruments disagreeing is the only reason this was
found. A consistent story from one instrument would have shipped.

### The lesson for the remaining lanes
When a lane's measurement disagrees with the lead's, **do not reconcile it by assuming one is
sloppy**. Re-derive. Here the lead was wrong and the lane was right, and the disagreement was the
single most valuable signal of the session.

---

## WHAT HAS NO CORPUS (stated as absence, not as a pass)

**C++ has no corpus and therefore no verification table.** All 8 `.cpp` files in `.corpus2/redis`
live under `deps/`, which the indexer skips by pattern; the store holds 0 cpp files and 0 cpp
rows. The c-family lane correctly refused to produce a table from 8 vendored files. C++ is
UNMEASURED, and every C/C++/C# aggregate that includes it is really a C + C# aggregate.

**Kotlin, Swift, Dart, Elixir, Clojure, Solidity** (six of the owner's top-16) have **no corpus,
no lane, and no store**. They are queued, not done, and must not be counted in any "top-15
complete" claim.

## THE SETTLED VERIFICATION POSITION

Twelve lanes now have a verification table and every one of them found wrong bindings. The
campaign can no longer claim that "resolved" means correct, and the consolidated table is in
`docs/index-integrity/measurements/RESOLVED-TRUTH-CONSOLIDATED.md`.

Three of the findings are invariants with real fix upside, and all were confirmed against source:

| lane | shape | confirmed |
|---|---|---|
| lua | other modules' calls bound to a file-local alias | `json_rpc_v2.lua:1` is literally `local assert = assert` |
| scala | `instantiates` bound to a value | `Swagger.scala:346` is `val File = Value("file")` |
| c / c# | `static`/`private` target bound across a linkage boundary | `server.h:3459` declares `mstime` publicly; the bound copy is `static` in another TU |

The Lua one is the sharpest: the analyzer-side guard works, the resolver does not, and 499 of the
affected rows carry `bindingBasis: i13-ranked` — a strategy with 7,328 cross-file rows on that
store, 7,178 of them with no import reaching the target. `i13-ranked` is a tiered pick
(same-file, then same-language, then anywhere) whose last two tiers have no scoping, exactly like
the r1 defect fixed this session.

---

## HAZARD 6: THE CORRECT PREDICATE CAN EXIST, BE TESTED, AND BE UNREACHABLE

Two independent instances in one session, both found by lanes rather than by the lead:

**`refuteGoBinding`** in `go-package-locality.ts` returned the right verdict
(`qualified-by-external-import`) for the Shape-A defect, was unit-tested against the real rows, and
**no file in `src/` or `script/` imported the module**. The wired locality pass skipped every
dotted expression with the comment "belongs to a different rule", and that rule was never written.
75 wrong bindings survived a correct fix.

**The python import planner** had three real defects correctly diagnosed and fixed — and applying
the fixes changed nothing, because `loadImportInputs` required a colon in `target_external` and a
python row carries the item alone with its specifier in `metadata.module`. Every python row was
dropped before the planner saw a specifier. Once admitted: **3,459 -> 4,140 imports bound (+681)**.

### The rule
> A pass is not evidenced by its unit tests, by a direct call to the function, or by a store you
> built and then stamped. It is evidenced by **a log line and a marker row in a real
> `bb index` run.**

Three lead-owned instances of this failure class now: Hazard 5 (scanning 16% of the population),
the r1 ordering defect (scanning a population that did not exist), and this one (never being
called at all). All three produced a confident clean zero that read as success. The only reliable
detector was an independent measurement disagreeing.

### What to do instead
- After wiring any guard, run `bb index` on a real corpus and **grep the log for its line**.
- Count the rows carrying the guard's own `bindingPolicy` marker in that store. Zero rows with a
  non-zero expected withdrawal means it did not run.
- Never cite a number from a function called directly as a number about the product.

## THE TWO GATES THAT HID A LANGUAGE
`loadImportInputs` required `instr(target_external, ':') > 0` and `splitImportTarget` required a
path part — both javascript row-shape assumptions. A python import row has the ITEM alone in
`target_external` and the SPECIFIER in `metadata.module`. Neither gate is wrong for the lanes it
was written for; both silently excluded a whole language. When a lane reports that its language
resolves nothing, check the LOADER before the resolver.

---

## HAZARD 7: THE CHECKER READS THE ANALYZED EDGE WHEN THE RESOLVED FACT LIVES IN A SIBLING TABLE

Six independent false accusations in one session, every one produced by an instrument rather than
by the code it was judging. Named by lane-javascript after the sixth:

> **The checkers keep reading the ANALYZED edge when the RESOLVED fact lives in a sibling table.**

| # | the checker said | the truth |
|---|---|---|
| 1 | python: 28,317 of 28,317 OK | vacuous — a wrong FILE satisfies "name is on the line" |
| 2 | markdown ordinal check passed 4 -> 0 | compared against `line_number`, which the analyzer always writes correctly |
| 3 | javascript same-file module was buggy (720 rows) | the classifier ignored the module's two exclusions (269 `exports`, 1 `contains`) |
| 4 | go: "0 rows name a leaf with no project declaration" | vacuous — a RESOLVED row's target IS a declaration of that name |
| 5 | javascript: 6 new wrong rows after a rebind | reach test read `brain_relationship.imports`, which is UNRESOLVED for that population; the fact is in `brain_import.resolved_symbol_id` |
| 6 | javascript: react store corrupt ("invalid page number") | opened with `immutable=1`, which IGNORES a live WAL — reading a database minus its committed tail. `quick_check: ok` |

Two of these were vacuous rather than wrong (1, 4): a check that cannot fail is not evidence.
One was actively dangerous (6): it nearly caused a working store to be deleted.

### The rules this produced
- **A check that cannot fail is not evidence.** Before trusting a verdict count, ask what input
  would produce the opposite verdict. If nothing would, the check measures nothing.
- **Never open a live store with `immutable=1`.** A WAL means the main file is missing its
  committed tail. Copy the store, or wait for the run to exit.
- **An after-number measured with a different instrument than the before-number is not a
  before/after.** Re-take the baseline with the corrected checker.
- **Treat an error in the direction that flatters the thing under test as a warning sign**, and
  re-derive it. Lane-javascript retracted moment's WRONG count from 297 to 97 for exactly this
  reason, after correcting its own checker.

## CORRECTED JAVASCRIPT POST-FIX TABLE (baseline re-taken with the corrected checker)

```
corpus    resolved          OK              WRONG
moment    22,345 -> 5,943   6,041 -> 5,728    ->  97   (71.1% -> 1.6%)
express    1,069 -> 1,004     727 ->   925    ->  62
lodash     2,351 -> 2,341     695 ->   702    -> 152
react     UNAVAILABLE - three attempts lost to disk/lock; the fourth is running serialised on its
          own BB_DATA_DIR. Not zero, not unchanged.
```

The 71.1% figure with which this campaign opened was inflated by a checker defect in the same
direction as the pass it was judging. The defect it identified was real; its size was overstated by
three times.

---

## LANGUAGE LANE SCOREBOARD (dated, with the instrument that produced each number)

| language | wrong rate | status |
|---|---:|---|
| markdown / data | 0.02% | verified, fix landed |
| python | 0.04% | re-measured on current code |
| **typescript** | **0.21%** | corrected from 0.59% — see the retraction below |
| c | 0.06% | 290 -> 6 after the linkage guard |
| bash | 0.00% | 11 -> 0, refusal wired |
| c# | 0.75% | 683 -> 67 after the private-owner guard |
| go | ~0.4% | 188 -> 63 after two guards |
| rust | 1.36% | no fix attempted; receiver typing ruled out on arithmetic |
| scala / lua / r | 0.85% / 2.7% / 2.93% | refusals wired, not re-measured |
| java | 9.00% (STALE) | 116,000+ rows moved; table predates every fix |
| javascript | **1.6%** | 71.1% -> 1.6%, moment, corrected checker |
| c++ | UNMEASURED | no corpus: all 8 .cpp files under deps/, skipped |
| kotlin, swift, ruby, elixir, dart, clojure, solidity | UNMEASURED | analyzers exist, no corpus, no lane, never verified |

## THE TYPESCRIPT RETRACTION: A TABLE CAN BE WRONG IN THE FLATTERING DIRECTION

The lane reported 2,296 wrong (0.59%) and then retracted to **802 (0.21%)** after finding three bugs
in its own instrument:

1. **`run-verify.mts` imported a STALE SCRATCH COPY of the library** (`.tmp-ts-lane/tsverify-lib.mts`,
   untracked), snapshotted before the ambient guards, barrel walk and inheritance rule were committed.
   So fixes were reported as applied while the runner executed code without them. 2,296 -> 1,599.
2. **The verifier did not clamp at the root.** `path.posix.normalize` preserves leading `..`, so an
   over-climbing specifier resolved to a path outside the project and the row was called WRONG.
   1,112 of the 1,599 were in ONE SUBTREE for this reason. **The shipped module clamped correctly;
   the verifier and the module disagreed, and the module was right.**
3. **The corpus staging flattened a directory level.** `rsync src/vs/{base,platform,editor,workbench/api}`
   turned `workbench/api` into `api/`, one level shallower than its imports were written against.
   386 of 5,895 files carried real contents but false relative paths.

### The rules
- **A verifier and the module it verifies must be compared, not assumed to agree.** Every disagreement
  found tonight was resolved in the module's favour at least once.
- **A scratch copy of a library is not the library.** If the runner imports a snapshot, every fix
  committed after that snapshot is invisible to the measurement.
- **A staged corpus can be wrong in a way file counts do not reveal.** Relative paths are the thing
  under test; flattening one level invalidates the import graph for a whole subtree.

## OWNER-MEMBER: REFUSED BY MEASUREMENT, NOT UNMEASURED

The `Set.add` -> `env.ts` class was 18 wrong rows, not 657 (the 657 was stale-library output). And the
proposed uniqueness rule is unsound on its own terms:

    leaf declared MULTIPLE times   39,385 rows   302 wrong
    leaf declared EXACTLY ONCE     22,481 rows     1 wrong

A "multi-declaration implies refute" rule fires on 39,385 rows to catch 302 — **0.77% precision,
~39,083 correct bindings withdrawn.** The motivating case does not isolate either: `add` is declared
81 times project-wide, so uniqueness says nothing about it.

This class is CLOSED. Do not re-open it with receiver typing, which is separately ruled out: `uses`
has a 26% reachable ceiling and 68.9% of its unresolved rows name a leaf with multiple declarations.

---

## THE NINTH SILENT PROJECTION: AN ALIASED EXPORT LOSES ITS DECLARED NAME — **CLOSED**

> **STATUS: FIXED in `2f30be078` by lane-javascript.** One condition widened in
> `collectExportStatement`: `localName` is now recorded on ANY aliased export specifier, not only
> `as default`. `name` still publishes the alias, `isDefault` is untouched, `viaAliasDefault`
> remains exactly default-only, and an UNALIASED `export { x }` still writes no metadata (or every
> plain export would look aliased to a consumer reading presence-of-`localName`).
>
> **Falsified both directions on the full 49-language fixture suite:** with the fix javascript is
> 110 pass / 0 fail; with it stashed, 109 / 1 — the one failure is the new fixture
> `export-alias-local-name`. `export-claim-default-alias` and `export-alias` pass in BOTH states, so
> the pinned alias forms are byte-identical.
>
> **CORPUS DELTA IS STRUCTURALLY ZERO ON THREE OF FOUR CORPORA, measured not assumed:** moment,
> express and lodash contain **0** non-default export aliases; react contains **70**. The fix
> therefore cannot move the other three, and react's store was `partial` this session so its delta
> is not yet priced. Do not expect a corpus-wide jump from this change — it is a correctness fix for
> a shape those corpora do not contain.

Found by the go lane while measuring the local-export-alias route it had just been approved to
write. The route is correct and falsified six ways, and it decides **zero** rows:

    `export { var_builder as var }` in builders.js
    -> exports edge published as `var`, target_symbol_id NULL, metadata.localName NULL
    -> `var_builder` appears on NO exports edge in the store

`collectExportStatement` at `src/ast/real-javascript-analyzer.ts:4386` records the local name ONLY
when the alias is the literal `default`:

    metadata: isAsDefault ? { viaAliasDefault: true, localName: spec.childForFieldName("name")?.text } : undefined

The three svelte files with genuine local aliases carry 26 aliases between them and contribute zero
resolvable rows today. The route is one line of analyzer work away from being live.

### The refusal that made this findable
The route *appeared* to fire on 37 rows. Every one resolved through `metadata.localName` written by a
DEFAULT DECLARATION (`export default function fuzzymatch`) — a different fact wearing the same name.
The lane checked what they were instead of reporting the 37, and reported the true population as 0.
**That is the fifth time tonight the honest number was smaller than the available one.**

### Same family as the other eight
| # | projection | effect |
|---|---|---|
| 1 | `source_symbol_id` JOIN | NULL for 87% of rows; population deflated |
| 2 | `brain_import.imported_as` | NULL on 100% of rows; pass could not attach |
| 3 | `imports` source forms | symbol-level form unparsed; namespace bindings vanished |
| 4 | `exports` edges keyed by symbol | `source_symbol_id` NULL on every one; surface empty |
| 5 | star re-exports | no `metadata.module`; specifier leads `target_external` |
| 6 | named re-export clauses | `reexportsByFile` empty for every barrel |
| 7 | python colon gate | excluded every python import row before the planner |
| 8 | TS `path.normalize` | did not clamp at root; resolved outside the project |
| 9 | aliased export specifier | declared name dropped unless the alias is `default` | **FIXED `2f30be078`** |

Every one yields a SMALLER set and reports a clean zero. The test for a new candidate is:
**does a smaller-than-expected map turn into a passing result?**

---

## JAVA, MEASURED SEQUENTIALLY ON THE REAL STORE (the stale 9.00% is dead)

Run on a copy of the 807,197-row guava store, all four guards in the wired order:

```
before                                   resolved 435,933
g1 static-import precedence   withdrawn   5,530   (agreed kept 31,349)
g2 override self-edge         withdrawn  19,354   (cross-symbol kept 826)
g3 cross-reactor              withdrawn  88,822   (same-reactor kept 298,275,
                                                   held back 1,323 - no local twin)
g4 override declaring rebind      bound     +45
after                                    resolved 322,272
```

**Net: 113,661 rows removed from `resolved`, 45 rebound.** The published Java figure of 37,205
wrong out of 413,304 (9.00%) was measured against a store built before any of these guards existed.
It cannot be corrected by arithmetic - the wrong count has to be re-measured on a store where the
guards have run - but the population those 37,205 sat in is now 22% smaller and the specific rows
carrying the defect classes are gone.

Note g3 withdraws 88,822 here rather than the 91,640 measured standalone: g1 and g2 run first and
remove some rows it would otherwise have seen. The guards are sequential and not double-counted.

**Java remains the fleet's largest unmeasured block.** The table stays marked STALE until the lane
rebuilds and re-verifies.

---

## FLOW-ONLY SYNTAX: A NAMED, BOUNDED COVERAGE LIMIT (react corpus)

The react store is `partial` with 7,004 of 7,008 files, and **the 4 unwritten files are not an
accident of my `dist` rebuild**. They are React's own source, they fail every grammar, and they are
heavily imported:

| file | size | imported by |
|---|---:|---:|
| `packages/react-client/src/ReactFlightClient.js` | 192 KB | 59 files |
| `packages/react-server/src/ReactFizzServer.js` | 234 KB | 23 files |
| `packages/react-server/src/ReactFlightServer.js` | 242 KB | 58 files |
| `packages/react-dom-bindings/src/server/ReactFizzConfigDOM.js` | 244 KB | 16 files |

### The engine already handles Flow, and correctly refuses these
`maybeFlowFallback` (engine.ts:3065) re-parses a failing `.js` file under the TypeScript and then
TSX grammar when it carries `@flow` — and GATE 4 requires the fallback tree to parse **CLEAN**.
All four files carry `@flow` and fail **all three grammars**, so the gate does its job: an ordinary
broken file keeps its error-recovery tree rather than being traded for a different failure.

### The blockers are Flow-only type syntax
```
export opaque type Request = {        <- `opaque` is Flow-only; TS has no such keyword
  ...
  ...                                  <- Flow EXACT object type `{...}`; TS parses `...` only in
};                                          function params and object literals, not in a type body
```
`opaque` accounts for three of the four; the exact-object `{...}` accounts for the fourth.

### Why this is recorded as a LIMIT and not a defect
Any react relationship figure is measured over a project with 156 cross-file holes concentrated in
its most-imported server files. That mostly affects `renders` / `extends` / `overrides` — exactly
the types react is the only corpus for. **Do not publish a react wrong-rate.** The store is marked
`partial` honestly, and `--post` cannot repair it (verified: re-running phases leaves it at
7,004/7,008 with all phases reporting success).

Making these four parse would need either a Flow grammar (not present in the wasm set) or a
pre-strip pass for `opaque` and exact-object types. Neither is in scope for a resolution campaign,
and the honest disposition is to state the limit so no future session reads the react table as
complete.

### CORRECTION TO THE CORRECTION: the Flow gap also produces WRONG bindings

The lane measured the four Flow-only files as "590 rows, 0 resolved" and recommended recording Flow
as a coverage limit that leaves rows unresolved. That is half the picture.

Matching more broadly (`target_external LIKE` on the module name rather than last-segment equality)
gives **803 rows, of which 141 ARE resolved**. Classified:

    99  LEGITIMATE re-export forks
        (ReactFizzConfigMarkup.js imports from ReactFizzConfigDOM and re-exports;
         ReactFizzConfigDOMLegacy.js does the same; ReactNoopServer/ReactNoopFlightClient fork it)
    42  GENUINELY WRONG
        bound to `flow-typed/environments/serviceworkers.js` and other files that never declare
        the imported name — the classic fallback-tail match when the real target is absent

So the Flow gap is not a pure "unresolved" cost. **When the true target file is missing from the
store, the resolver falls back to a project-wide name match and attaches the import to an unrelated
declaration.** 42 wrong bindings out of 803 rows, produced by absence rather than by a bad rule.

This is the same family as Hazard 7 and the nine silent projections, from the other end: a target
that is missing from the store does not just stay unresolved, it gets *mis-bound* to whatever else
carries the name. Worth remembering when a corpus is `partial` — the wrong-binding rate can rise
because files are absent, not because a rule is wrong.

Also: my earlier "156 files import the four" was wrong. Deduplicated it is **90** (16 + 52 + 23 +
14, with overlaps); I summed per-module counts without deduplicating and the lane caught it.

---

## HAZARD 6, FOURTH INSTANCE: JAVA GUARDS 1, 2 AND 4 RAN IN THE WRONG PHASE

The java lane found this while rebuilding. Guards 1, 2 and 4 were called from `storeResults`, which
runs **before** `resolveRelationships` populates `target_symbol_id`. They select on that column, so:

- guard 1 inspected `metadata.importedFrom` with no bound target to compare it against
- guard 2 saw no self-edges at all, because no row had a target yet
- guard 4 had nothing to rebind

**They withdrew ZERO on every pipeline run.** Only guard 3, already in `runPostProcessing`, fired.

Proven on a copy of the same store, calling the identical functions after resolution:

    BEFORE resolved           310,522
    guard1 withdrawn            2,194 of  16,213
    guard2 withdrawn           19,354 of  20,180
    guard4 bound                   45 of  19,354
    AFTER  resolved           289,019

This is the fourth instance of one defect in one file this session:

| # | pass | phase defect |
|---|---|---|
| 1 | r1 scoping | wired into `storeResults`, before the rows it selects on existed |
| 2 | import resolver | ran after the name passes had already claimed its rows |
| 3 | `refuteGoBinding` | module imported by nothing at all |
| 4 | java guards 1/2/4 | wired into `storeResults`, same as #1 |

**It is always the same shape: a pass whose population is determined by an earlier pass, placed
before it.** And it always reports clean. The only detector that has ever worked is calling the same
function after resolution and comparing.

### The rule, now enforced by comment at the site
- A pass that selects on `target_symbol_id` MUST run in `runPostProcessing`, after resolution.
- A pass that REBINDS from the source file's own evidence (go package locality) may run before.
- After moving a pass, run `bb index` and grep for its log line. Zero markers with a non-zero
  expected withdrawal means it did not run.

---

## JAVA: THE MOVED GUARDS, PROVEN IN A REAL PIPELINE

`bb index .corpus2/guava --force` after moving guards 1/2/4 into `runPostProcessing`. The job hit
the outer `timeout` during a late phase, but resolution completed and every guard logged and marked:

```
java static-import precedence: withdrew  4,563 of  32,836  (agreed kept 28,273)
java override self-edge      : withdrew 19,354 of  20,180  (cross-symbol kept 826)
java cross-reactor           : withdrew 79,157 of 369,273  (same-reactor kept 288,954,
                                                           held back 1,162 - no local twin)
java override rebind         : bound         45 of  19,354  (ambiguous name 14,270,
                                                           unknown type 4,977,
                                                           not-an-ancestor 21)
```

Marker rows in that store confirm it independently of the log:

    refused-java-cross-build-reactor        79,157
    refused-java-static-import-precedence    4,563
    refused-override-self-edge              19,309

Store totals: 807,197 rows, **311,632 resolved** (from 413,304 before any guard).

### What this proves and what it does not
- PROVEN: all four guards run in the pipeline and mark the rows they withdraw. Before this move
  three of the four were logging nothing and withdrawing nothing.
- NOT PROVEN: a wrong-rate. The 7-row figure the java lane reported came from its own verifier on
  its own store; I have not re-run the javac oracle here, and guard 1 covers only a subset of the
  `lenientFormat` shape. **Do not quote Java as "0% wrong"** - quote "0.00% on the build-tree
  instrument, javac oracle not re-run".
- The counts differ slightly from the lane's direct-call numbers (4,563 vs 2,194 for guard 1;
  79,157 vs 81,480 for guard 3) because they were measured on a different rebuild and the guards
  are sequential, so earlier withdrawals change what later ones see. Both are real; neither is a
  correction of the other.

---

## ROUND 76: THE UNMEASURED SEVEN GET CORPORA, AND TWO SERIOUS FINDINGS

`.corpus2` had been deleted by disk cleanup. Re-cloned guava, redis, newtonsoft, flask, requests.
New corpora cloned to `.corpus3` for the seven top-15 languages that had never been indexed once:
kotlin-exposed (985 .kt), swift-alamofire (102 .swift), ruby-sinatra (147 .rb), elixir-plug (42 .ex),
dart-http (354 .dart), clojure-clojurescript (266 .clj/.cljs), solidity-oz (457 .sol).

### FIRST-EVER MEASUREMENTS (python and small-langs lanes)

| language | resolved | verdict |
|---|---|---|
| Elixir | 4,062 / 5,561 (73%) | **no defect found.** `mixes_in` correctly captures `use`; cross-file sample verified clean |
| Clojure | 20,903 / 44,730 | coverage complete — but **10,332 of 18,635 platform-namespace claims (55.4%) are refuted** by `(ns …)` forms the repo declares itself |
| Solidity | 36,043 / 96,427 | **three structural gaps, not resolution errors** (below) |
| Ruby | 9,281 / 17,877 | indexed, not yet verified |
| Dart | 14,472 / 30,435 | indexed, `partial`, not verified |

### SOLIDITY: the unresolved bulk is a MISSING CLAIM SPACE, not a resolution failure
1. `imports` never resolves a symbol — 0 of 1,065 bound, and **zero `brain_import` rows** exist for
   Solidity. It emits file claims only (`importProjectFile` 900, `sourcePathClaim` 165).
2. The analyzer writes **ZERO external claims** across 40,684 rows (`isExternal=0`). So
   `block.timestamp`, `msg.sender`, `abi.encode`, `.length`, `.push` can never read as anything but
   unresolved. **This alone explains most of the 47,096.**
3. `uses` 53.7% unresolved, and the remainder are inherited members needing an inheritance graph.

Publishing a wrong-rate here would measure the instrument, so the lane refused to — correct call.

### CLOJURE: a claim whose stated evidence is never checked
18,635 rows carry `language-platform-namespace` claiming the namespace is external; **10,332 are
refuted** by `(ns …)` forms in this very repo (`cljs.reader`, `cljs.closure`, `clojure.string` all
declared locally). The inference never consults the project's own namespace declarations.
Caveat: this corpus IS the ClojureScript implementation, so it vendors `cljs.core` — the finding is
about the rule, not about corpus realism.

### KOTLIN: THE 0.3% RESOLUTION RATE WAS MY OWN FAULT
First index reported 386,609 relationships with only 1,133 resolved (0.3%), zero `calls`/`uses`/
`references`/`imports` bound and **zero rows carrying any `bindingBasis`**, while Dart on the same
binary had 7,000+. Root cause in the logs: `SQLITE_BUSY` / `database is locked` on the resolution
phase — because **I ran up to seven `bb index` jobs concurrently**, and two of them targeted the same
`.tmp-un3/kotlin` path after a `timeout` killed only the shell wrapper and left the real process
alive. The lock then blocked resolution, phases were marked failed, and the store completed
`partial` with an unbound relationship table.

This is Hazard 6 again from a new angle: the pipeline reported success, wrote 386k rows, and the
numbers looked like a catastrophic language defect. **A `database is locked` inside one phase does
not fail the run — it silently degrades it.**

RULE: `bb index` runs are SERIAL PER STORE, and a `timeout` kill must be verified with `ps` because
it kills the wrapper and not the node child.

### CORRECTION TO THE KOTLIN PARAGRAPH ABOVE

The 0.3% figure was **my own concurrency**, not a language defect. After one clean serial run with no
concurrent indexers and the lock swept:

    uses        215,205 rows   160,165 resolved   74.4%
    contains    154,928        153,693            99.2%
    references   33,203         20,459            61.6%
    instantiates  4,943          3,085            62.4%
    imports      10,563          5,755            54.5%
    calls        62,230         26,137            42.0%

**Kotlin resolves at a normal rate and there is no Kotlin defect.** Publishing the 0.3% figure would
have sent a lane chasing a language bug that does not exist — and I had already written it into the
measurement table before re-running.

This is Hazard 7 applied to the PIPELINE rather than to a checker: a `SQLITE_BUSY`-degraded phase
writes a smaller set, marks itself failed internally, and the run still reports success with
`partial` status that nobody reads.

`calls` at 42.0% is the one rate worth a lane's attention — 49,201 of its unbound targets DO name a
project symbol, so the gap is resolution rather than analyzer coverage.

---

## ROUND 77: A HYPOTHESIS FALSIFIED AT SOURCE (solidity engine-member bindings)

I formed a hypothesis from a count and then checked it against source, and **it was wrong three
times in a row**. Recording the negative result because the counting was seductive:

**The claim I almost published:** 643 solidity rows are bound to "engine member" names
(`length`, `push`, `value`, `sender`, `timestamp`…), so they are builtin array/global accesses
wrongly attached to project declarations.

**What the source actually shows:**
- `length(deque)` at `DoubleEndedQueue.sol:221` bound to `length` declared at `:268` is a
  **CORRECT** call to a real library function of that name — not a `.length` property access.
- `length` at `Strings.t.sol:41` bound to the local `uint256 length` declared at `:29` is
  **CORRECT** — a local variable used on a later line of the same function.
- 134 of the 643 are on the SAME LINE as the declaration, which is the signature of a correct
  local-variable binding, not a coincidence.

**The one genuinely wrong class I did find**, and it is small: a `member_expression` whose receiver
is a builtin array/bytes value (`selectors.length`) binding to a same-file state variable named
`length`. Witness `GovernorTimelockAccess.sol:135` → variable declared at `:46`. The count of that
exact shape is small enough that a refusal is not obviously worth a predicate; **it is unquantified
and I am not claiming a number for it.**

### The rule this reinforces
A name being on a curated "engine member" list is NOT evidence that a binding is wrong. The same
name is routinely a legitimate project function (`length` is a real library API in OpenZeppelin's
`DoubleEndedQueue` and `CircularBuffer`). **Counting rows by target name and inferring a defect
measures the name list, not the resolution.** The refutation has to read the source line — which is
what the `Verdict` discipline requires and what I skipped when the count looked convincing.

Solidity's real gaps remain the ones the small-langs lane measured structurally: no symbol-level
`imports` resolution, and zero external claims across 40,684 rows.

### KOTLIN FINAL (clean serial run, two passes of resolution)

    exports       4,262 rows    3,995 resolved   93.7%
    instantiates  4,943         3,585            72.5%
    references   33,203        22,655            68.2%
    imports      10,563         7,141            67.6%
    calls        62,230        31,630            50.8%
    uses        215,205        48,560            22.6%
    contains    154,928       153,520            99.1%

Store: 494,388 relationships, 275,956 resolved. Marked `partial` for **two HTML doc files** that
stalled the worker (`docs/api/*/navigation.html`, reason `stall-too-short`) — not a Kotlin source
problem.

**Note the variance across my own three runs of the SAME corpus on the SAME binary:**
0.3% → 74.4%/42.0% (first serial run, resolution still mid-flight when sampled) → this table.
`uses` reads 74.4% in the earlier sample and 22.6% here. The difference is that the earlier number
was taken while resolution was STILL RUNNING — I sampled a store mid-phase twice and both times
believed I had a final number.

RULE, and it is the third time: **a store sampled while `ps` shows the indexer alive is not a
measurement.** Check the process is gone AND `brain_index_status.status` is `complete` before
reading any count.

---

## ROUND 78: THE "NUL BYTE DEFECT" IS NOT A DEFECT — CHECKED BEFORE REPORTING IT

A lane reported, as its last act, that relationship target names contain a NUL byte
(`\0` + a parameter name) and set out to find the parser write site. The counts are real:

    solidity   96,427 rows   15,980 carry a NUL   0 resolved
    clojure    44,730         1,329               0 resolved
    kotlin    494,388         6,098               0 resolved
    dart       30,435         5,919               0 resolved

**29,326 rows across four languages, and none of them ever resolves.** That looks like a severe
defect. It is not, and the record needs to say why so nobody "fixes" it later.

### What it actually is
`BINDING_SEP = "\u0000"` (`src/ast/types.ts:321`). It is the fleet's deliberate spelling for a
FUNCTION-SCOPE BINDING CLAIM: a local variable or parameter has no published declaration, so the
analyzer publishes `<declaring callable>\0<binding name>` plus `metadata.localBinding: true`. The
separator exists precisely so the spelling can NEVER match a declaration — the claim is verified by
the gate in its own column and is never folded into `resolved`.

Verified, not assumed:
- **every one** of the 15,980 solidity NUL rows carries `localBinding: 1` (no exceptions)
- **zero** of them have `target_symbol_id IS NOT NULL`, so they do not inflate any resolved count

### The rule this reinforces
A row that does not resolve is not automatically a defect row. Before treating an unresolvable
population as waste, read what the row IS. Here the "unresolvable" property is the feature: making
these match would be the bug, because a local variable has no project declaration to point at.
This is the inverse of the nine silent projections — a set that looks BROKEN but is complete.

Kotlin's store was left at 494,388 rows / 275,956 resolved and killed after 84 minutes of 95% CPU
with no writes; `quick_check` on a copy returned `ok`, so the store is sound but `partial`.

---

## ROUND 79: THREE CLAIMS VERIFIED, ONE REFUSAL UPHELD, ONE ESTIMATE RETRACTED

The small-langs lane delivered in a non-English report; restated here in English with my independent
verification of each claim.

### 1. STORE PROVENANCE — verified, no table came from a partial store
Checked every store's `brain_index_status.status` myself:

    clojure  complete    <- reported
    elixir   complete    <- reported
    solidity complete    <- reported
    ruby     complete    <- NOT reported
    dart     partial     <- NOT reported
    swift    partial     <- NOT reported
    kotlin   partial     <- NOT reported

The three tables the lane published all came from `complete` stores. **No published small-langs number
needs retracting for provenance.** (The kotlin store is `partial` and was never reported by this lane;
it is mine, from round 77.)

### 2. THE SOLIDITY "47,096 UNRESOLVED" WAS WRONG — corrected by the lane itself
The lane re-derived the bucket and found it had merged three populations:

    resolved                          35,885
    external claim                    13,288
    BINDING_SEP localBinding (design) 15,980
    genuinely unresolved              31,274

And of that 31,274: 20,085 have no source symbol, 6,776 are JS chai/ethers matchers, leaving
**solidity itself only 3,793** — not 47,096. So the earlier claim that the external-claim gap
"explains most of" the unresolved bulk was also wrong. The lane retracted both, unprompted.

### 3. THE ENGINE-MEMBER FIX WAS BUILT, MEASURED, AND REFUSED — correctly
The lane implemented the emission change I asked for: 248 rows published, all with external claims,
0 bound, every other type's count unchanged. Then it ran the fixtures and reverted:

    FAIL all-kinds-sol      forbidden: uses[onlyOracle->sender]
    FAIL call-shapes-sol9   forbidden: uses[everyShape->max]
    solidity 38/0  ->  36/2

I read the fixture rationale myself. `all-kinds-sol.expectation.json` carries an explicit SOL-7
forbid row with the reasoning written down:

> "SOL-7. `msg.sender` — the measured residue of the naive member-read pass, now silent. Present as an
> `expectRelationships` row above with the same shape so the difference is visible: the row above
> documents what the rule DOES emit for a real member (`oracle`), this row forbids what it must not."

**So the emission is suppressed BY CONTRACT, deliberately, with a named rationale.** The patch did not
fix a spec violation; it contradicted an existing one. Reverting was the correct call and I endorse it.
Publishing these rows would require rewriting two fixture expectations — a contract change, not a fix,
and not worth 248 rows.

The lane also caught, before committing, that a qualified spelling (`msg.sender`) produces **66 wrong
bindings**, because the union resolver splits on `.` and matches the tail — binding `msg.sender` to
`IERC4337.sender`. Bare name + `isExternalTarget` was the correct shape.

### 4. THE CLOJURE DEFECT IS SHARED, AND I VERIFIED THE COUNT
Mechanism: `strict-absent` at `script/m14/incoming-rule.ts:2145` carries a `decls > 0` fall-through —
a namespace claim may not displace a name-model answer when the project DOES declare the name. Gate 2
does not implement that test.

Measured on the clojure store myself:

    refused-external-claim rows                13,145   (lane said 13,114)
    ... naming a symbol the project declares    4,552   (lane said 4,535)

Same order, same conclusion: the two readers of one key disagree. **This is a shared inference defect,
not a Clojure defect**, and the lane reported rather than patched it — correct, because the same key
governs `strict-absent` rows in other lanes (rust 6,296, r 2,718, scala 1,402 per the lane's census).

The lane also **retracted its own 55.4% estimate** to the defensible exact-name figure of 4,535; the
difference is namespaces where the project uses the ROOT but does not declare the exact name, which is
a weaker claim. Retracting an inflated number in the direction that shrinks your own finding is the
third time this session a lane has done that, and it is why the remaining numbers are trustworthy.

---

## ROUND 82: THE SHARED-DEFECT CLAIM WAS OVERSTATED — IT IS CLOJURE-SPECIFIC IN PRACTICE

I claimed the `strict-absent` fix would collect ~10,000 further rows from rust (6,296 census), r
(2,718) and scala (1,402). **Measured on fresh corpora rebuilt with current HEAD, that is false.**

    language  strict-absent rows   refused-external-claim rows   restored by the guard
    clojure   18,635               8,603  (was 13,114 pre-restore)       4,535
    rust       7,702                   0                                0
    r          2,718                   0                                0

Rust and R DO carry the `languageNamespacePolicy: strict-absent` marker — 7,702 and 2,718 rows — but
**none of those rows is refused by `refused-external-claim`**, because that refusal selects on
`isExternalTarget = 1` and the rust/r analyzers publish the policy marker without setting that flag.
Their strict-absent rows are decided by entirely different refusals:

    rust, strict-absent rows naming a project declaration  3,119
      resolved                                             1,448
      refused-r1-bare-leaf-unscoped                        1,664
      other refusals                                          13

So the fix's true population is **Clojure only**: 4,535 rows. The census figure of 6,296 rust /
2,718 r / 1,402 scala counted strict-absent ROWS, not strict-absent rows REFUSED AS EXTERNAL — and I
extrapolated across that distinction without checking whether the same refusal path applied.

### The rule
**A shared mechanism is not a shared population.** Before claiming a fix generalises across languages,
verify the same REFUSAL PATH fires on each lane — not just that the same marker is present. This is
the fourth time this session a claim survived a marker count and failed on the code path.

The rust/r rows are not lost, but they need their own rule: a strict-absent row bound to a name the
project declares should fall through to the name model regardless of which refusal caught it. That is
a second, separate fix and it must be measured on its own before anyone claims it.

---

## ROUND 88: EN-4 — WHERE THE FIX ACTUALLY GOES, SETTLED BY TRACING THE WRITE PATH

Three different answers were offered for EN-4 (confidence is a per-analyzer literal, 0.9 on ~50-60%
of edges). I traced the write path end to end rather than accepting any of them.

### The write path, in order
1. An ANALYZER builds a `UniversalRelationship` with a hardcoded `confidence: 0.9` (235 literal sites
   across `src/ast/real-*.ts`; 104 of them are exactly `0.9`).
2. `parallel-indexer.ts:7747` inserts it verbatim: `rel.confidence || 1.0`. **The indexer does not
   compute, adjust or override it.** The analyzer's literal IS the stored value.
3. Resolution then runs ~8 UPDATE statements that set `target_symbol_id` and stamp
   `metadata.bindingBasis`. **Not one of them touches `confidence`.**

So the stored confidence describes the EDGE KIND (decided by the analyzer), and the stored basis
describes the BINDING (decided by the indexer). They are two independent facts about one row.

### The decisive measurement
If confidence were a binding-quality score, a stronger strategy could not score lower than a weaker
one. On the clojure store:

    r1-qualified-name      (strongest)  0.8 ×45    0.9 ×136   1.0 ×35
    r2-bare-name-same-file (weaker)     0.8 ×557   0.9 ×10,209  1.0 ×35

`r1-qualified-name` — an exact qualified-name match — appears at 0.8, and `r2-bare-name-same-file`
appears at 1.0. The column is NOT measuring binding quality; it is measuring what kind of edge the
analyzer thought it was emitting. Both are correct facts, and the docs' framing ("uninformative") is
itself imprecise: it is informative about a DIFFERENT axis than the one readers sort on.

### Verdict on the three proposals
- **"62 occurrences across analyzers"** — the site count is real but the number is wrong (235 literal
  sites, 104 at 0.9), and replacing them would DESTROY authored meaning. `real-python-analyzer.ts:4066`
  is `confidence: 0.95` with a written rationale: an annotation "is a claim by the author about a
  type, and a claim is not a declaration." That distinction is real and belongs in the analyzer.
  **Not the fix.**
- **"6-line fix in the database"** — `confidence` is a plain stored `REAL NOT NULL` column
  (`schema-ddl.ts:149`), not a view or generated column, so no schema-level fix exists. A backfill
  could rewrite old rows but every new index would re-write the literals. **Not the fix.**
- **The indexer** — this is where BOTH facts converge: one place sees `bindingBasis` and
  `confidence` on the same row, and it is the only place that can give readers a sort key that
  combines an edge-role prior with a binding-strength.

### THE ACTUAL DEFECT, precisely stated
Readers sort by `confidence` alone. `confidence` is an EDGE-ROLE literal. Binding strength lives in
`bindingBasis`. **The sort asks one column a question it was never built to answer** — and the
`0e1212f5d` tiebreak patched that at two readers instead of fixing the column that readers sort on.

That is why the reader-side patch keeps going inert: each time this campaign adds a basis
(`owner-member`, `solidity-member-field-rebind`, `strict-absent-restored-r2`, `js-same-file-declaration`,
`markdown-file-identity`, `r2-bare-name-same-file`), the CASE falls to `ELSE` and the tiebreak silently
stops discriminating — measured at 93.8% (clojure), 91.1% (solidity), 69.4% (requests) of 0.9 rows.

### THE FIX, and it is genuinely in the indexer
Add ONE derived column alongside resolution — a binding-confidence that combines the analyzer's
edge-role prior with the basis tier — and let readers sort on it:

    binding_confidence = GREATEST(basis_floor, min(confidence, basis_ceiling))

computed in the same UPDATE statements that already stamp `bindingBasis` (8 sites, all in
`parallel-indexer.ts`). Readers then sort `ORDER BY r.binding_confidence DESC, r.confidence DESC,
r.id` and stop depending on a CASE that must be kept in sync with every new strategy forever.

### BUT THE LARGER, SEPARATE DEFECT — and it must be fixed too
**The indexer does not stamp `bindingBasis` on every resolved row.** Kotlin has 201,304 resolved rows
with NO basis at all (73%): `contains` 152,336, `uses` 40,918, `references` 6,417, `imports` 1,616,
`calls` 17. Those paths — containment repair, package locality, receiver-type, owner-declaration —
resolve rows without recording how. A sort key built from basis cannot rank what is not written, so
the indexer fix must cover these paths first or it inherits the same blind spot one level down.

This is the same defect family as the nine silent projections: a population that resolves and reports
a clean zero for the evidence behind it.
