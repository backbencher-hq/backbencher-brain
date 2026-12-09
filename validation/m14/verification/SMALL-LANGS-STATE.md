# SMALL-LANGUAGES LANE — lua, rust, scala, r

Four languages owned together because each is individually too small for a teammate:
lua 71 unresolved, rust 54, scala 45, r 39 — ~209 edges together.

All numbers below are **full-population** over the store's own corpus for each language
(`brain_file` where `language = ?`), read-only, and reproducible with
`npx tsx src/ast/small-langs-claim-census.ts`.

Measured 2026-12-06 against
`<corpus-root>/.bb/projects/1d3d57103be91b8f9716d70199fe28a3f39245d9/brain.db`.

---

## 1. The measured composition (before)

Rows with `target_symbol_id IS NULL`, by claim key actually present:

| language | unresolved | no claim at all | claim on a **store-visible** key | claim on a key **only the gate** reads |
|---|---|---|---|---|
| lua   | 71 | 54 | 0 | 17 (`metadata.external`) |
| rust  | 55 | 42 | 13 (`languageNamespace`) | 0 |
| scala | 45 | 23 | 22 (`languageNamespace`) | 0 |
| r     | 39 | 39 | 0 | 0 |

Re-parsing the same corpus with `HEAD`'s analyzers reproduced the store exactly
(per-row join on `(file, source, relationship_type, target)`), so the store is **not stale**
relative to the analyzers and every number below is a fact about the code.

### The two defects found

**lua — THE THIRD SPELLING.** `real-lua-analyzer.ts` publishes its complete Lua 5.4
standard-library proof on `metadata.external` (`markStdlibExternal`). That spelling is
*listed in the arbiter's `EXTERNAL_KEYS`*, so `script/m14/incoming-rule.ts` verifies the row
and returns `externalVerified` — but it is in **neither** store-visible key space.
`brain_relationship.target_basis` is a generated column testing only `$.isExternalTarget`,
and the shared promotion at `parallel-indexer.ts` statement 2c promotes only
`$.isExternal` and `$.languageNamespace`. So 17 lua rows are **proven external at the gate
and reported as resolution failures by the store**. This is the same defect class the bash,
java and graphql lanes found, one spelling further left. Cross-lane scope, measured: this
key is the *only* claim on 17 lua rows + 4 php rows = 21 rows project-wide.

**r — NO CLAIM AT ALL.** The R analyzer publishes package-namespace claims for
`library(x)` / `pkg::fn` (660-row class) but has **no base-package claim**, so
`paste`, `as.character`, `tryCatch`, `is.na`, `nzchar` and the rest of base R — names every R
session has in scope before any file runs — read `unresolved`. 25 of the 39 rows name a
spelling the project declares **nowhere**.

### rust and scala: no key fix needed, and the residual is honest

Both already publish `languageNamespace` with `languageNamespacePolicy: "strict-absent"`,
which statement 2c already promotes. Their unresolved rows are **method-call leaves**:

* rust — `unwrap_or_default`, `into_iter`, `is_ok`, `read_text_file`, `to_string`, `for_worktree`,
  `Failed`, `sort` (in `bb-lsp.rs`), plus `par_iter`, `body`, `bind`, `route`, `to` (in
  `server.rs`). Each is a method on a receiver whose **type a one-file analyzer cannot know**
  (`settings.binary`, `Command { … }`, `Worktree`, `HttpResponse`).
* scala — `println` (a `Predef` method, no receiver to test) and `List` in
  `scala.collection.immutable.List` / `new Greeter(List(...))`.

Binding those by leaf name is **the exact guess this programme retracted** (measured and
reverted project-wide). scala already declares
`SCALA_JVM_PLATFORM_ROOTS = {java, javax, sun}` and refuses the `scala` root **by documented
measurement** (1,015 scala3 files declare under `package scala.*`, so the namespace belongs to
the corpus); adding `Predef`'s methods to a namespace list would be the same widening that
decision refused, at 1 row. **No fix is correct here.**

---

## 2. What was changed

### lua — publish the earned proof where the store can read it

`publishGateExternalKey()` is called at both lua marking sites (stdlib fields and basic-library
globals). It writes `isExternal: true` **only where `external === true` already holds**, plus
`externalReason: "lua-stdlib-marked"` for provenance.

It deliberately writes `isExternal` and not `isExternalTarget` directly: statement 2c is the
one promotion rule this defect class has, and it verifies `isExternal`. Writing the key 2c
reads keeps **one** promotion mechanism in the codebase rather than a second copy in an
analyzer.

**The marking rule is untouched.** `markStdlibExternal`'s one-sided shadowing guard (a Lua
local is visible from its declaration line, not hoisted) decides what is marked, exactly as
before. Not one edge was added, removed or re-targeted.

### r — a closed base-package namespace claim

`R_BASE_NAMESPACE_NAMES` — 173 names transcribed from R's base package, one per line so a
reader can check any single entry. `certifyBaseNamespaces()` applies four guards:

1. **`calls` and `uses` only** — the two edge types whose target is a search-path lookup.
2. **Exact spelling in the closed list** — no prefix rule, no case folding.
3. **No second claim** — an edge already certified keeps its mechanism.
4. **Not a name this file declares** — the second line of defence behind `strict-absent`.

Emitted as `languageNamespace: [target]` + `languageNamespacePolicy: "strict-absent"` +
`languageClaimSet: "r-base-namespace"` — byte-identical in shape to the rust prelude claim.

`strict-absent` is the safety: `classifyEdge` honours the claim **only** where the run declares
nothing for the target (`incoming-rule.ts:2145`), so it can only turn an `unresolved` row into
a verified-external one. It has no direction in which it can displace a resolution.

---

## 3. Before / after (measured)

Store-visible claims and their refutability, full population:

| language | store-visible before | store-visible after | unrefutable | refuted | hidden resolutions |
|---|---|---|---|---|---|
| lua   | 0  | **38** | 17 | 0 | 0 |
| rust  | 13 | 13     | 8  | 0 | 0 |
| scala | 22 | 22     | 22 | 0 | 0 |
| r     | 0  | **38** | 25 | 0 | 0 |

Gate-side outcomes (`classifyEdge`), full population:

| language | outcome | before | after |
|---|---|---|---|
| r | `unresolved` | 25 | **0** |
| r | `externalVerified` | 0 | **25** |
| lua | `externalVerified` | 17 | 17 (unchanged — the gate already read `external`) |

**Invariants held**: edge counts unchanged (lua 579, rust 99, scala 86, r 71); every `resolved`
count unchanged; **zero** `externalRefuted` rows in all four languages; **zero**
`externalVerified` rows naming a project declaration (the programme's hiding-risk invariant).

The r change moves 25 edges out of the honest residual; the lua change moves **0 edges at the
gate** and 17 rows at the **store**, which is exactly what the defect was: a gate-visible proof
the store could not read.

### Rows the guards correctly refused

`strict-absent` keeps the name model's answer where the project declares the name. Names
present in the list *and* declared by the project, where the claim was therefore withheld
or superseded: `length` 4 · `c` 3 · `list` 1 · `print` 1 · `exists` 1 · `identical` 1 ·
`invisible` 1 · `assign` 1 · `format` 2 (rust) · `vec` 2 (rust) · `Result` 1 (rust) ·
`floor` 1 (lua) · `insert` 4 (lua) · `type` 2 (lua) · `pairs` 1 (lua). None of these was
laundered.

---

## 4. Falsification

The check is `src/ast/small-langs-claim-census.ts`'s numbers plus three assertions that CAN
fail: (1) a store-visible claim exists, (2) no `externalVerified` row names a project
declaration, (3) no `externalRefuted` row exists.

* **Revert the r call** (`this.certifyBaseNamespaces(...)` commented out) → `r:
  storeVisibleClaims=0` → **CHECK FAIL**. Restored → **CHECK PASS**.
* **Revert the lua publication** (both `publishGateExternalKey` call sites commented out) →
  `lua: storeVisibleClaims=0` → **CHECK FAIL**. Restored → **CHECK PASS**.

Both reverts were applied to the committed files and then restored; the green run after
restoration is the state that was committed.

Fixture suites for all four languages pass: **lua 16/0, r 24/0, rust 43/0, scala 88/0**
(`npx tsx script/m14/run-fixtures.ts`). (The run's `markdown` 1 and `bash` 7 failures come from
other lanes' uncommitted edits and are untouched by this lane — no markdown/bash file is in this
lane's diff.)

---

## 5. What this lane refused

1. **Binding any rust or scala method leaf by name.** `unwrap_or_default`, `to_string`,
   `into_iter`, `is_ok`, `read_text_file`, `for_worktree`, `println`, `getStock`, `restock` all
   have 0–6 project declarations and would bind "successfully" by unique name. That is the
   retracted guess: a member call's receiver type is not knowable from one file. Left unresolved
   **with the reason named**.
2. **Adding `Predef`'s methods or the `scala` root to scala's namespace list.** Both are
   documented refusals in `real-scala-analyzer.ts` (the `scala` root because 1,015 scala3 files
   declare under it). Adding `println` alone would be the same widening at 1 row.
3. **A vim/Neovim namespace claim for lua.** The lua residuals (`vim.fn.filereadable`,
   `client:request_sync`, `vim.NIL`, `vim.inspect`) are real and tempting, but
   `real-lua-analyzer.ts` **already priced and rejected** an external owner claim for this class
   (5,485 marked / 1,560 REFUTED, because `imports lapis.application` has owner `lapis` and the
   project declares `lapis`). Re-adding it at 4 rows would repeat a measured mistake. The
   module-file claim (`importProjectFile`) is that lane's answer and is untouched.
4. **Widening the lua mark onto stdlib *fields*.** `table.insert` arrives as target `insert`
   and a bare `insert(x)` is indistinguishable — the lane's own comment records this as a
   name-match guess (16,195 edges, 4.1× the honest rule). Untouched.
5. **Editing `parallel-indexer.ts` to add `$.external` to statement 2c.** That file is
   lead-owned. **Lead: the promotion predicate at `parallel-indexer.ts:4222` tests `isExternal`
   and `languageNamespace` but NOT `metadata.external`.** After this lane's fix, lua no longer
   needs it, but **4 php rows carry `metadata.external` as their only claim** (measured: 22 rows
   project-wide carry that key — 17 lua, now fixed; 4 php; 1 sql row that already also carries
   `isExternal = 1` and so is covered). Of the 4 php rows, **3 are unrefutable**
   (`strtoupper`, `strtolower`, `RuntimeException`); `trim` names a project declaration and
   correctly stays out. Adding `$.external` to statement 2c would close the 3 centrally rather
   than with a fifth analyzer edit.
6. **Guessing at the store's own reindex.** Landed the analyzer fix and the read-only census;
   `bb index` is the lead's to run.

---

## 6. Files

* `src/ast/real-lua-analyzer.ts` — `publishGateExternalKey()` + two call sites (+40 lines)
* `src/ast/real-r-analyzer.ts` — `R_BASE_NAMESPACE_NAMES`, `R_BASE_NAMESPACE_SET`,
  `certifyBaseNamespaces()` + one call site (+155 lines)
* `src/ast/small-langs-claim-census.ts` — new, read-only instrument (+183 lines)

Committed as `4958bc5e5`.

`npx tsc --noEmit` clean (ignoring the pre-existing `src/ast/python-lane-probe.ts` error, which
is another lane's file).

---

# ROUND 2 — external corpora, and an audit of statement 2c

Reviewed 2026-12-07. Two parts, per the owner's brief.

## The honest constraint, confirmed independently

The 24 corpora at `.corpus/` carry **no** lua, scala or r, and 1 `.java` / 0 `.c` / 4 `.cpp`. My four
languages have essentially no external corpus. I re-measured rather than taking this on trust, and it
holds. So Part 1 constructs one, and Part 2 (the higher-value work) audits lead code on real corpora.

## Part 2 — the audit of statement 2c (VERIFIED, not asserted)

Two independent real corpora indexed with the current binary, in separate `BB_DATA_DIR` stores:

| corpus | files | relationship rows | promoted by 2c | **refutable among them** | TEXT-`external` promoted | ordering gap |
|---|---|---|---|---|---|---|
| lodash (JS) | 66 | 54,281 | 640 | **0** | **0** | **73** |
| express (JS) | 190 | — | 123 | **0** | **0** | **3** |

Instrument: `npx tsx src/ast/small-langs-claim-census.ts --promotion` (read-only; `BB_STORE=<db>`).

### Q1 — are there rows carrying a claim key the promotion did NOT include?

**Yes, one, and it is correctly excluded.** `metadata.hostGlobal` appears on 53 unresolved lodash rows
and 149 on express. It is **not** a claim: the writer at `premerge-js-analyzer.ts:3526` pairs it with
`bindReason: "host-global-receiver"` — it is a *diagnostic reason* for why a call was left unresolved,
not a statement that the target is outside the project. Promoting it would be a category error.
Every other claim-like key found (`isExternal`, `isExternalTarget`, `languageNamespace`, `external`,
`isStdlib`, `externalRef`, `stdlibModule`) is either already promoted, already refused with a
measurement, or absent from these corpora. **No key is missing from 2c.**

`isExternalTarget` occurs in two JSON types — `true` (analyzer-written) and `integer 1` (2c's own
`json_set`) — and both are read identically by `target_basis`. Not a defect.

### Q2 — does the `NOT EXISTS` guard protect rows whose name IS declared?

**Yes, completely.** 640/640 (lodash) and 123/123 (express) promoted rows name **zero** project
declarations. Measured directly:

```sql
SELECT COUNT(*) FROM brain_relationship r
WHERE json_extract(r.metadata,'$.externalReason') = 'claimed-key-promoted'
  AND r.target_symbol_id IS NULL
  AND EXISTS (SELECT 1 FROM brain_symbol bs WHERE bs.name = r.target_external);
-- lodash 0 · express 0
```

Rows the guard withheld are real: `test`, `parseInt`, `max`, `min`, `concat`, `indexOf` all name
project declarations in lodash and were left alone.

### Q3 — is the `= 1` rule behaving for TEXT-valued `external`?

**Yes.** I tested all four shapes by inserting synthetic rows into a **copy** of the store and running
2c's predicate verbatim:

| metadata.external | promoted? | correct? |
|---|---|---|
| `"providedFunction"` (TEXT) | **no** | ✅ |
| `"providedFunction"` + `isExternal:1` | yes (via `isExternal`) | ✅ |
| `1` (integer) | yes | ✅ |
| `true` (JSON bool) | yes | ✅ |

Store confirmations: `json_type='text' AND isExternalTarget=1` → **0 rows** on both corpora. The
`sql` lane's `"providedFunction"` marker is exactly what the `= 1` (not "presence") choice protects.

### FINDING — a statement-ordering defect in 2c (lead's call, not mine to fix)

**2c runs before statement 4, and statement 4 unbinds rows.** 2c requires
`target_symbol_id IS NULL`; statement 4 (`parallel-indexer.ts:4353`) sets `target_symbol_id = NULL`
and stamps `bindingPolicy = 'refused-cross-language-leaf'` on rows that were **still bound** when 2c
ran. Every row 4 unbinds on a pass is therefore invisible to 2c on that same pass: it keeps its
earned proof and its unbound state, and the store reports it unresolved.

**Proved by controlled experiment** on a copy of the lodash store, same rows, only the order varied:

| arm | order | promoted | rows left stranded |
|---|---|---|---|
| A (production) | 2c → 4 | **0** | **73** |
| B (reversed) | 4 → 2c | **73** | **0** |

The predicate itself is **correct** — run alone on a fresh copy it promotes 73/73. The defect is
purely that it runs on the wrong side of statement 4. `bb index --post` does **not** heal it (measured:
73 before, 73 after), because the bounded gate runs only when `touchedFileIds.length > 0`, which is
empty on a post-only pass.

**Suggested fix (lead-owned file, not edited by me):** move statement 2c after statement 4 in the
`statements` array at `parallel-indexer.ts:4096`. Any statement with the `target_symbol_id IS NULL`
precondition that means "gate 4 already refused this" must run after the gate that unbinds.

## Part 1 — a CONSTRUCTED corpus (stated plainly: constructed, not external)

**Why constructed:** the on-disk corpora contain zero R, lua and scala files, so there is nothing to
measure those analyzers against. The corpus is at `.tmp-small-langs/corpus/small-langs` — 9 files,
**not** a substitute for an external corpus and not reported as one.

**Rust** (4 files + Cargo.toml): 3-module crate with `use` imports, a trait with two `impl`s,
`Vec`/`HashMap`/`Arc<Mutex<>>`, iterator chains (`iter/map/collect`, `filter_map`), closures, a
derive macro, `#[from]` conversion, and receiver-typed method calls. Declares 4 real dependencies.

**R** (5 files): `data.frame` shaping, native pipe `|>`, `subset`/`transform` pipelines, S3
`UseMethod` dispatch, `library()` calls, `source()` across files.

### Measured result on the constructed corpus

| language | canonical unresolved (before) | after | store-visible claims | refutable |
|---|---|---|---|---|
| rust | 33 calls + 4 refs | unchanged (correct) | 47 (`prelude` 37, `std-path` 6, `builtin-attribute` 4) | **0** |
| r | 16 | **9** | 41 → **48** | **0** |

Rust was **not** changed. Its residual is method leaves on receiver types a one-file analyzer cannot
know (`to_string`, `map`, `iter`, `collect`, `lock`, `unwrap`, `insert`) plus the declared-dependency
names (`Deserialize`, `Serialize`, `HashMap`, `Arc`, `Mutex`, `serde`). Binding those by leaf name is
the retracted guess. `serde::{Deserialize, Serialize}` are `use`-imported and *do* carry
`importedName`/`packageScope` claims — they stay unresolved because the arbiter cannot verify a
specifier with no import evidence in a fixture-only tree, which is honest.

### The defect the constructed corpus found — in MY OWN list

Eleven `package:base` names were missing from `R_BASE_NAMESPACE_NAMES`: `dim`, `nrow`, `ncol`,
`rownames`, `colnames`, `structure`, `subset`, `transform`, `UseMethod`, `stopifnot`, `list.files`.
Added. `read.csv` (**utils**) and `aggregate` (**stats**) were **refused** — the list is
`package:base` by construction, and widening it to "whatever the corpus uses" is the laundering shape
it exists to prevent.

**Paired falsification, from source, same corpus, same store:**

| list | claims | refuted |
|---|---|---|
| 184 names (with the eleven) | **48** | 0 |
| 173 names (reverted) | **41** | 0 |

Store-level: canonical unresolved **56 → 49** with the fix, back to **56** when reverted.

## What I refused this round

1. **Editing `parallel-indexer.ts`** — the ordering defect is real and proven, but that file is
   lead-owned. Reported with a controlled experiment and a one-line suggested fix instead.
2. **Promoting `metadata.hostGlobal`** — measured to be a diagnostic (`bindReason:
   host-global-receiver`), not a claim. Promoting it would be a category error, and the brief's own
   `isStdlib` refusal is the same reasoning.
3. **Binding rust's method leaves** — receiver type is unknowable from one file.
4. **Adding `read.csv`/`aggregate` to the R list** — they are `utils` and `stats`, not `base`.
5. **Treating the constructed corpus as external evidence** — it is constructed, and labelled as such.

## Commits

`76bcd9f6f` — the R list extension + the `--promotion` audit in the census instrument.

---

# ROUND 3 — REAL external corpora (the constructed-corpus caveat is retired)

Measured 2026-12-07 against corpora cloned for exactly the languages that had none.
Every store was built with `--force` **then** `--post`, in an isolated `BB_DATA_DIR`; the
first `--force` run of both big corpora reported `derived: partial`, so the post-pass is not
optional and no number below is read off a partial run.

| language | repo | files | referential edges | unresolved | external claims |
|---|---|---|---|---|---|
| R | ggplot2 | 360 | 7,640 | 2,466 (32.3%) | 2,615 |
| Lua | lua-kong | 1,309 | 59,989 | 10,612 (17.7%) | 1,316 |
| Scala | scala-small (scalatra) | 239 | 13,581 | 4,479 (33.0%) | 643 |
| Rust | ripgrep (cloned by me) | 104 | 22,704 | 3,244 (14.3%) | 3,298 |

## The promotion audit on real code — 9,294 rows, zero defects

`npx tsx src/ast/small-langs-claim-census.ts --promotion` against all four stores:

| corpus | promoted by 2c | refutable among them | TEXT-`external` promoted | ordering gap |
|---|---|---|---|---|
| ggplot2 | 2,910 | **0** | **0** | **0** |
| lua-kong | 1,121 | **0** | **0** | **0** |
| scalatra | 774 | **0** | **0** | **0** |
| ripgrep | 4,489 | **0** | **0** | **0** |

The 2c ordering fix (`81c861318`) is **confirmed on real corpora**: the ordering gap I measured at
73 on lodash is now **0 on all four**. The `NOT EXISTS` guard and the `= 1` rule hold at 9,294 rows
of real code, not 763 of fixture code.

## R (ggplot2) — my base list on 360 real tidyverse files

**The refutability question, answered.** Of my 2,730 `r-base-namespace` claims on real ggplot2:

| outcome | count | correct? |
|---|---|---|
| promoted external, unrefutable | **2,210** | ✅ the claim was true and now counts |
| project declares the name → **left to the name model** | **520** | ✅ `strict-absent` refused to hide a resolution |
| of those, actually bound to the project declaration | 488 | ✅ resolution preserved, not overwritten |
| of those, still unresolved after refusal | 31 | see below |
| **promoted AND refuted (the dangerous class)** | **0** | ✅ |

**Zero false external claims.** That is the property that matters: my list never turned a name
ggplot2 declares into an external.

### My eleven added names, each measured on real code

| name | ggplot2 decls | claims | promoted | verdict |
|---|---|---|---|---|
| `dim` | 0 | 6 | 6 | ✅ correct |
| `rownames` | 0 | 6 | 6 | ✅ correct |
| `colnames` | 0 | 8 | 8 | ✅ correct |
| `UseMethod` | 0 | 20 | 20 | ✅ correct |
| `subset` / `stopifnot` / `list.files` | 0 | 0 | 0 | not exercised (R's `subset`/`stopifnot` never called here) |
| `nrow` | 1 | 38 | **0** | ⚠️ refused — and the 1 decl is a TEST-LOCAL, see the defect below |
| `ncol` | 1 | 10 | **0** | ⚠️ same |
| `structure` | 1 yaml | 11 | **0** | ⚠️ refused by a YAML key named `structure` |
| `transform` | 649 xml | 5 | **0** | ⚠️ refused by 649 SVG `transform` properties |

The four ⚠️ are the **guard doing its job on a language-blind name space**, not my list being wrong:
`strict-absent` refuses whenever ANY symbol in the project bears the name, regardless of language.
The consequence is under-claiming (5 + 11 + 38 + 10 = 64 edges stay unresolved that are genuinely
base R), never over-claiming. Under-claiming is the safe direction and I did not widen the guard.

### Paired falsification on the real corpus (source-level, same store)

| list | claims | unrefutable | refuted |
|---|---|---|---|
| 184 names (my eleven present) | **2,730** | 2,210 | 520 |
| 173 names (my eleven reverted) | **2,626** | 2,170 | 456 |

The eleven names add **104 claims**, **40 unrefutable** (genuine recoveries) and 64 refutable
(guarded). They never add a promoted false claim.

## Lua (kong) — the fourth key on 1,309 real files

My `publishGateExternalKey` fix fired: **2,560 rows** carry `externalReason: "lua-stdlib-marked"`.

| status | count |
|---|---|
| promoted external, unrefutable | **60** |
| **refused — name bound by the file's own declaration** | **2,500** |

The 2,500 refusals are **correct and important**: Kong writes `local assert = assert`,
`local type = type`, `local pairs = pairs` at the top of nearly every module — aliasing the Lua
standard library into a local for speed. My guard (a declaration at or before the edge withholds the
mark) catches every one. Without it, 2,500 false external claims would have been promoted.
**This is the first evidence that the lua shadowing guard works on real code**, not fixtures.

## Scala (scalatra) and Rust (ripgrep)

Accepted with **no change** — both already publish `languageNamespace` and `strict-absent`.
Real-corpus results: scalatra 774 promoted / 0 refuted; ripgrep 4,489 promoted / 0 refuted. The
rust residual (3,244) is method leaves on receiver types plus `use`-imported crate items whose
specifier the arbiter cannot verify without import evidence; the scala residual (4,479) is the same
class in a JVM codebase. **Binding either by leaf name remains the retracted guess.**

## A DEFECT FOUND IN THE NAME MODEL (not mine, reported not fixed)

While checking refutability I found false cross-file bindings in ggplot2:

> `R/compat-plyr.R:101` calls `nrow(.variables)` — base R. It is bound at **confidence 1.0** to a
> `variable` named `nrow` declared at `tests/testthat/test-legend-draw.R:199`, a test-local.

Measured scope: **438 production `calls` rows bound to a symbol whose only declaration is in
`tests/`** (97 rows in the opposite direction are correct — tests calling production code). The
class is **independent of my list**: 51 of the 438 target names are not in my base list at all
(`formals`, `gpar`, `cut`, `expand.grid`, `unit.c`, …, and `grDevices::as.raster` — a *qualified*
call bound to an unqualified declaration). So this is a general name-model defect, not a
consequence of my claims, and fixing it is outside my scope (`binding-resolution.ts` /
the resolver). Reported with the reproduction above.

## What remains unverified / refused

1. **Rust is no longer fixture-only** — ripgrep gives it a real corpus (104 files, 22,704 edges).
   The earlier caveat is retired for all four languages.
2. **I did not widen `strict-absent` to be language-aware**, though it costs 64 under-claims on
   ggplot2. Widening a guard to gain recall is how the `isStdlib` mistake happened.
3. **I did not touch** `parallel-indexer.ts`, `binding-resolution.ts`, or any language not mine.
4. The 31 refuted-but-still-unresolved R claims (`structure` 11, `matrix` 11, `transform` 5,
   `stop` 4) are names declared **only in yaml/xml files**; refusing them is correct but the edge
   stays unbound because no R declaration answers it. Honest residual, named.

---

# ROUND 4 — SPECIFICATION: the production→test false-binding class

For the lead. This is a **specification, not a fix**: the defect lives in the resolver, which is
lead-owned. Everything below is measured on the four real corpora built in round 3
(`--force` then `--post`, isolated `BB_DATA_DIR`).

## 1. THE PREDICATE

Use the **STORED `brain_file.is_test_file` column**. Do not re-derive it from paths.

```sql
-- a production file cannot reference a symbol whose declaration lives in a test file
sf.is_test_file = 0   -- source (caller) is production
AND tf.is_test_file = 1   -- target (callee) declaration is in a test file
```

**Why the stored column and not a path test.** `src/ast/test-classification.ts` is the ONE
definition (`isTestFileCandidate`): a non-code file is never a test file; a code file is a test
file on a `test|tests|__tests__|spec|specs|e2e` **directory segment**, a `.test.`/`.spec.` infix, a
`test_|spec_` prefix, a `_test.`/`_spec.` infix (Go/Rust), or a `Tests?` stem suffix. Its own header
records that two detectors previously disagreed. The indexer already stores the result, so the
resolver should read the column rather than re-implement the rule.

**Confirmed not corpus-specific.** The flag is populated correctly on all four:

| language | flagged | files | sample flagged paths |
|---|---|---|---|
| R | 147 | 360 | `tests/testthat/helper-density.R` |
| Lua | 699 | 1,309 | `spec/helpers.lua`, `spec/01-unit/…_spec.lua` |
| Scala | 107 | 239 | `core/src/test/scala/…Spec.scala` |
| Rust | 17 | 104 | `tests/tests.rs`, `tests/util.rs` |

My round-3 query used a hand-rolled `relative_path LIKE 'tests/%'`. **That was a strict subset**
and would have missed Lua's `spec/` (699 files) and Scala's `src/test/scala` entirely. The corrected
numbers below are larger than the ones I reported in round 3.

## 2. THE POPULATION, PER CORPUS

Of production→test referential bindings (`calls`/`uses`/`references`/`instantiates`), split by
whether a **production declaration of the same name** exists:

| corpus | prod→test bound | only test declares it | unique prod decl (**rebindable**) | multiple prod decls (ambiguous) |
|---|---|---|---|---|
| ggplot2 (R) | 569 | 533 | 19 | 17 |
| lua-kong (Lua) | 2,548 | 438 | 145 | 1,965 |
| scalatra (Scala) | 122 | 111 | 1 | 10 |
| ripgrep (Rust) | 27 | 26 | 1 | 0 |

### By relationship type (the brief asked for types, not one total)

| corpus | type | prod→test | only-test-decl | rebindable | ambiguous |
|---|---|---:|---:|---:|---:|
| R | calls | 438 | 434 | 0 | 4 |
| R | uses | 131 | 99 | 19 | 13 |
| R | implements | 3 | 3 | 0 | 0 |
| Lua | references | 1,129 | 229 | 58 | 842 |
| Lua | uses | 915 | 103 | 29 | 783 |
| Lua | calls | 504 | 106 | 58 | 340 |
| Lua | imports | 7 | 3 | 1 | 3 |
| Scala | uses | 78 | 69 | 1 | 8 |
| Scala | calls | 42 | 40 | 0 | 2 |
| Scala | references | 2 | 2 | 0 | 0 |
| Rust | calls | 21 | 21 | 0 | 0 |
| Rust | references | 4 | 3 | 0 | 1 |
| Rust | uses | 2 | 2 | 0 | 0 |
| Rust | imports | 1 | 0 | 1 | 0 |

## 3. DOES THE DIRECTION MATTER? — YES, STRICTLY

The rule is **production→test only**. Test→production is CORRECT and must never be withdrawn: a test
file legitimately calls production code. Measured in the reverse direction:
R 137 · Lua 1,834 · Scala 2,031 · Rust 147 rows — all legitimate.

**Falsification by reversing the predicate** (withdraw test→production instead of production→test),
on the ggplot2 store: the wrong direction withdraws **137** rows while the right direction withdraws
**572**. The asymmetry is the proof the direction is load-bearing.

Semantic corroboration that production→test is impossible in each language:

- **R** — `tests/` is executed by testthat separately; no `R/` file sources a test file (grep: 0).
- **Lua** — only `spec/` files `require("spec.…")`; no production `kong/` file does (grep: 0).
- **Rust** — `tests/` is a separate test target (`[[test]] path = "tests/tests.rs"`), not in the lib.
- **Scala** — sbt separates `src/test/scala` from `src/main/scala`.

## 4. IS IT LANGUAGE-INDEPENDENT? — YES

Present in **all four** languages, including Rust (27) and Scala (122). This is a resolver defect,
not an R-specific one. **Fix it in the resolver.**

## 5. SIMULATED FIX — before/after (applied to store COPIES)

Predicate as §1, applied to all referential types including `imports`/`exports`/`extends`/
`implements`/`overrides`:

| corpus | withdrawn | referential bound before → after | unresolved before → after |
|---|---:|---|---|
| R | **572** | 2,559 → 1,990 | 2,466 → 3,035 |
| Lua | **2,555** | 48,061 → 45,513 | 10,612 → 13,160 |
| Scala | **122** | 8,459 → 8,337 | 4,479 → 4,601 |
| Rust | **28** | 16,162 → 16,135 | 3,244 → 3,271 |

**Safety verified on the copies:** after the fix, test→production stays bound (R 142, Lua 1,839),
same-file test→test is untouched (R 25, Lua 6,225), and production→test is **0**.

**Honest cost:** this *increases* unresolved counts. It removes false bindings — it does not find
true ones. That is the correct trade (a wrong binding is worse than no binding), but it is a
regression in the unresolved metric and should be reported as such, not hidden.

**Recovery available** — of the withdrawn rows, these name a **unique** production declaration and
could be provably re-bound rather than merely unbound:

| corpus | recoverable | not recoverable |
|---|---:|---:|
| R | **15** | 557 |
| Lua | **145** | 2,410 |
| Scala | **1** | 121 |
| Rust | **0** | 28 |

## 6. INTERACTION WITH MY R BASE-NAMESPACE LIST (relevant to me)

Withdrawing the false test bindings **unblocks 392 rows on ggplot2 whose names are in my base list**
(`c`, `all`, `nrow`, `match`, `range`, `rev`, `ncol`, `mean`, `file.path`). The other 180 withdrawn
rows name 71 non-base names. So the resolver fix and my `strict-absent` under-claiming are the same
defect seen from two sides: `strict-absent` refuses my claim because *something* declares the name —
and here that something is a test-local that production code can never reach. **I am not changing my
analyzer**; fixing the resolver makes those 392 rows claimable for free.

## 7. APPLICABLE-TYPE CENSUS (unresolved by type, all four corpora)

**ggplot2 (R)** — referential total 7,640

| type | total | unresolved | bound | external |
|---|---:|---:|---:|---:|
| calls | 6,255 | **2,018** | 2,047 | 2,190 |
| uses | 1,060 | **439** | 491 | 130 |
| implements | 115 | **46** | 69 | 0 |
| imports | 346 | 9 | 17 | 320 |
| references | 325 | 9 | 21 | 295 |
| contains | 16,182 | 1 | 16,181 | 0 |
| exports | 667 | 0 | 667 | 0 |
| extends | 9 | 0 | 9 | 0 |

**lua-kong (Lua)** — referential total 59,989

| type | total | unresolved | bound | external |
|---|---:|---:|---:|---:|
| contains | 48,890 | **8,527** | 40,363 | 0 |
| references | 15,763 | **5,470** | 10,257 | 36 |
| calls | 21,033 | **2,942** | 17,891 | 200 |
| uses | 23,148 | **2,174** | 19,894 | 1,080 |
| imports | 3,252 | **763** | 2,331 | 158 |
| exports | 1,467 | **271** | 1,196 | 0 |
| instantiates | 45 | 26 | 19 | 0 |
| implements | 13 | 11 | 0 | 2 |
| decorates | 24 | 8 | 7 | 9 |
| extends | 70 | 8 | 62 | 0 |
| mixes_in | 23 | 5 | 0 | 18 |
| part_of | 3 | 2 | 1 | 0 |
| overrides | 48 | 0 | 48 | 0 |

**scalatra (Scala)** — referential total 13,581

| type | total | unresolved | bound | external |
|---|---:|---:|---:|---:|
| calls | 5,871 | **1,813** | 4,058 | 0 |
| references | 5,081 | **1,456** | 3,115 | 510 |
| instantiates | 1,555 | **914** | 637 | 4 |
| imports | 810 | **297** | 374 | 139 |
| uses | 1,074 | **296** | 649 | 129 |
| extends | 383 | **56** | 311 | 16 |
| mixes_in | 134 | 30 | 104 | 0 |
| decorates | 46 | 21 | 25 | 0 |
| contains | 4,039 | 100 | 3,939 | 0 |
| exports | 567 | 1 | 566 | 0 |
| implements | 26 | 1 | 25 | 0 |
| overrides | 248 | 0 | 248 | 0 |

**ripgrep (Rust)** — referential total 22,704

| type | total | unresolved | bound | external |
|---|---:|---:|---:|---:|
| calls | 15,137 | **2,731** | 10,462 | 1,944 |
| references | 3,097 | **344** | 2,103 | 650 |
| imports | 788 | **191** | 475 | 122 |
| uses | 3,795 | **169** | 2,922 | 704 |
| implements | 149 | **25** | 71 | 53 |
| decorates | 1,122 | 14 | 433 | 675 |
| mixes_in | 628 | 10 | 259 | 359 |
| extends | 8 | 3 | 2 | 3 |
| contains | 4,553 | 5 | 4,548 | 0 |
| exports | 222 | 1 | 221 | 0 |
| instantiates | 675 | 0 | 675 | 0 |
| overrides | 174 | 0 | 174 | 0 |

## 8. A SECOND ANOMALY FOUND WHILE CENSUSING — `contains` with a NULL SOURCE

`contains` should essentially always bind. On Lua it does not: **8,517 of 8,527 unresolved
`contains` rows have `source_symbol_id IS NULL`** — the edge names a child with no parent at all.

| corpus | contains total | null source | null target |
|---|---:|---:|---:|
| R | 16,182 | **2,613** | 1 |
| Lua | 48,890 | **13,214** | 8,527 |
| Scala | 4,039 | 0 | 100 |
| Rust | 4,553 | 22 | 5 |

R and Lua share the shape (R 2,613 / Lua 13,214); Scala and Rust do not. Reported, not diagnosed —
I have not established whether these are table/field containment rows that legitimately have no
symbol parent, and I am not going to guess.

---

# ROUND 5 — IS "RESOLVED" ACTUALLY TRUE? (four verifiers, each falsified)

The campaign has treated `target_symbol_id IS NOT NULL` as "resolved". This round asks, for R, Lua,
Scala and Rust: **is the target the RIGHT symbol?** Four verifiers, one per language, each built on
a language FACT rather than name presence, each falsified in both directions before reporting.

Verifiers: `script/xl/verify/run-r.mts`, `run-lua.mts`, `run-scala.mts`, `run-rust.mts`
(the lead's `lib-verify.mts` four-outcome contract; these four keep its receipt discipline).

## THE RECEIPTS (rule 1 — a join through `source_symbol_id` measures a minority)

| corpus | table rows | resolved | **resolved with NULL source** | attributable |
|---|---:|---:|---:|---:|
| R (ggplot2) | 24,959 | 19,502 | **3,346** (17.2%) | 16,156 |
| Lua (kong) | 113,779 | 92,069 | **25,943** (28.2%) | 66,126 |
| Scala (scalatra) | 19,834 | 14,051 | **1,274** (9.1%) | 12,777 |
| Rust (ripgrep) | 30,348 | 22,345 | **623** (2.8%) | 21,722 |

The Lua store is the warning the rule was written for: **28% of its resolved rows cannot be
attributed to a source symbol at all**, so any query joining `brain_symbol ss ON ss.id =
r.source_symbol_id` silently measures 72% of the language while reporting it as the population.
Every number below uses LEFT JOINs and counts the unattributable rows as NO_SOURCE.

## THE FOUR TABLES

### R — ggplot2

| type | resolved | OK | WRONG | UNVERIFIABLE | NO_SOURCE |
|---|---:|---:|---:|---:|---:|
| contains | 16,181 | 2 | 0 | 13,567 | 2,612 |
| calls | 2,047 | 348 | **438** | 1,231 | 30 |
| exports | 667 | 0 | 0 | 0 | 667 |
| uses | 491 | 0 | **131** | 357 | 3 |
| implements | 69 | 1 | **3** | 65 | 0 |
| references | 21 | 0 | 0 | 4 | 17 |
| imports | 17 | 0 | 0 | 0 | 17 |
| extends | 9 | 0 | 0 | 9 | 0 |
| **TOTAL** | **19,502** | **351** | **572** | **15,233** | |

### Lua — kong

| type | resolved | OK | WRONG | UNVERIFIABLE | NO_SOURCE |
|---|---:|---:|---:|---:|---:|
| contains | 40,363 | 18,315 | 0 | 17,351 | 4,697 |
| uses | 19,894 | 65 | **915** | 12,733 | 6,181 |
| calls | 17,891 | 4,995 | **1,254** | 4,135 | 7,507 |
| references | 10,257 | 8 | **1,130** | 4,838 | 4,281 |
| imports | 2,331 | 0 | **7** | 101 | 2,223 |
| exports | 1,196 | 55 | 0 | 108 | 1,033 |
| extends | 62 | 0 | 0 | 55 | 7 |
| overrides | 48 | 29 | 0 | 8 | 11 |
| instantiates | 19 | 7 | 0 | 9 | 3 |
| decorates | 7 | 7 | 0 | 0 | 0 |
| part_of | 1 | 0 | 0 | 1 | 0 |
| **TOTAL** | **92,069** | **23,481** | **3,306** | **39,339** | |

### Scala — scalatra

| type | resolved | OK | WRONG | UNVERIFIABLE | NO_SOURCE |
|---|---:|---:|---:|---:|---:|
| calls | 4,058 | 1,166 | **22** | 2,837 | 33 |
| contains | 3,939 | 2,514 | **1** | 1,424 | 0 |
| references | 3,115 | 108 | **2** | 2,706 | 299 |
| uses | 649 | 265 | **75** | 306 | 3 |
| instantiates | 637 | 269 | **20** | 346 | 2 |
| exports | 566 | 2 | 0 | 1 | 563 |
| imports | 374 | 0 | 0 | 0 | 374 |
| extends | 311 | 72 | 0 | 239 | 0 |
| overrides | 248 | 210 | 0 | 38 | 0 |
| mixes_in | 104 | 10 | 0 | 94 | 0 |
| implements | 25 | 0 | 0 | 25 | 0 |
| decorates | 25 | 0 | 0 | 25 | 0 |
| **TOTAL** | **14,051** | **4,616** | **120** | **8,041** | |

### Rust — ripgrep

| type | resolved | OK | WRONG | UNVERIFIABLE | NO_SOURCE |
|---|---:|---:|---:|---:|---:|
| calls | 10,462 | 5,902 | **295** | 4,264 | 1 |
| contains | 4,548 | 4,529 | 0 | 0 | 19 |
| uses | 2,922 | 2,690 | **3** | 229 | 0 |
| references | 2,103 | 1,008 | **4** | 1,087 | 4 |
| instantiates | 675 | 650 | 0 | 25 | 0 |
| imports | 475 | 55 | **1** | 46 | 373 |
| decorates | 433 | 13 | 0 | 420 | 0 |
| mixes_in | 259 | 33 | 0 | 226 | 0 |
| exports | 221 | 0 | 0 | 0 | 221 |
| overrides | 174 | 174 | 0 | 0 | 0 |
| implements | 71 | 21 | 0 | 45 | 5 |
| extends | 2 | 0 | 0 | 2 | 0 |
| **TOTAL** | **22,345** | **15,075** | **303** | **6,344** | |

## SUMMARY — is "resolved" true?

| language | resolved | OK | WRONG | **wrong rate** | UNVERIFIABLE |
|---|---:|---:|---:|---:|---:|
| R | 19,502 | 351 | **572** | **2.93%** | 15,233 |
| Lua | 92,069 | 23,481 | **3,306** | **3.59%** | 39,339 |
| Scala | 14,051 | 4,616 | **120** | **0.85%** | 8,041 |
| Rust | 22,345 | 15,075 | **303** | **1.36%** | 6,344 |
| **total** | **147,967** | **43,523** | **4,301** | **2.91%** | **68,957** |

**4,301 of 147,967 "resolved" rows are provably bound to the wrong symbol.** Two thirds of all
resolved rows (68,957) are UNVERIFIABLE and are deliberately **not** counted as passes.

## RULE 2 — FALSIFICATION (each checker goes RED on exactly the seeded rows)

Every checker was run twice on a store copy: once with a seeded KNOWN-WRONG row and once with a
seeded KNOWN-GOOD row, and the WRONG count had to move by exactly +1 and +0.

| checker | baseline | +known-wrong seed | +known-good seed |
|---|---:|---|---|
| R | 572 | **574** (exactly +2 seeds) ✅ | **572** (unchanged) ✅ |
| Lua | 3,306 | **3,307** ✅ | unchanged ✅ |
| Scala | 120 | **121** ✅ | unchanged ✅ |
| Rust | 303 | **304** ✅ | unchanged ✅ |

A seed only counts when it lands on a line that actually carries the name — my first Lua seed did
not (line 20 of `kong/init.lua` has no `assert`), the checker correctly declined to judge it, and I
moved the seed to line 648 which does. An unreadable line is NO_SOURCE/UNVERIFIABLE, never WRONG.

## RULE 3 — ONE FALSE-POSITIVE CLASS REMOVED FROM MY OWN CHECKER

The Scala checker first reported **143** WRONG. Twenty-three were false positives: the target
`test/src/main/scala/org/scalatra/test/ClientResponse.scala` is PRODUCTION code in a module that
happens to be NAMED `test`. The stored `is_test_file` flag is right by the shared classifier (a
`test` directory segment is a marker), but the JVM classpath fact is what decides reachability and
`test/src/main` IS on the main classpath. Requiring `.../src/test/...` or `.../src/est/...`-style
test-classpath positions dropped 143 → **120**. Twenty-three true bindings were saved from being
reported as wrong.

## THE WRONG POPULATIONS — shapes, with what the line actually meant

### R (572) — all one shape: production code bound to a test-only declaration

```
R/bin.R:3          bound 'c'     -> tests/testthat/test-facet-grid-.R
R/bin.R:147        bound 'range' -> tests/testthat/test-geom-smooth.R
R/annotation-raster.R:49  'raster' -> tests/testthat/test-annotation-raster.R
```
Nothing in `R/` sources `tests/`; testthat runs the test tree separately. This is the same class
I specified for the lead in round 4, now verified by an independent checker at 572 rows.

### Lua (3,306) — two shapes

1. **spec-only target (2,555).**
   `kong/global.lua:31 'ctx' -> spec/fixtures/custom_plugins/…/handler.lua` — no production module
   `require`s anything under `spec/`.
2. **file-local alias (751).** This is the shadowing question the lead asked, answered **in the
   store**: the analyzer's marking guard still refuses correct marks, but the RESOLVER still binds
   other files to those aliases.
   `kong/api/api_helpers.lua:441 'assert' -> kong/clustering/rpc/json_rpc_v2.lua`, whose line 1 is
   `local assert = assert` — a file-scoped alias that is **never exported**, so no other module can
   resolve to it. Verified against source: `spec/helpers/http_mock/asserts.lua:3` is
   `local pairs = pairs` and the module never returns those names.

### Scala (120) — two shapes

1. **test-classpath target (100).** `core/src/main/scala/org/scalatra/CorsSupport.scala:142
   'filter' -> core/src/test/scala/…/AkkaSupportAfterFilterForFiltersSpec.scala`.
2. **`instantiates` bound to a CONSTANT (20).** `File` in `Swagger.scala:346` is
   `val File = Value("file")` — a **value**, not a type. `File(...)` constructs nothing; the store
   recorded an instantiation. Same disease as the python bare-leaf class.

### Rust (303) — two shapes

1. **cross-file method whose owner type the file cannot name (295).** These are the trait-method
   traps the lead predicted, and they are decidable in Rust because a method call requires the
   receiver's type to be in scope by name:
   `crates/core/flags/config.rs:26 'Captures.is_empty' -> crates/matcher/src/lib.rs` — that line is
   `if config_path.is_empty() {`, a `Path`, in a file that never names `Captures`.
   `tests/util.rs:386 'Captures.is_empty'`, `crates/core/flags/doc/help.rs:115`, and ~290 more.
2. **tests/-target (8).** `crates/core/flags/doc/help.rs:186 'repeat' -> tests/util.rs` — ripgrep
   declares `[[test]] path = "tests/tests.rs"` as a separate target; the library cannot see it.

## WHAT I REFUSED / DID NOT CLAIM

1. **Enum variants are constructible in Rust** — I checked before writing the rule: `Match(&'a
   FlagInfo)` is constructed via `Match::new(..)`, so the 40 `instantiates` rows targeting
   `enum_member` are NOT flagged, unlike Scala's `val File`. A rule copied across languages would
   have produced 40 false positives.
2. **UNVERIFIABLE is never a pass.** 68,957 rows (47% of resolved) could not be decided and are
   reported as such. R is the extreme case: `x$method()` dispatches on a runtime class, so 15,233
   of 19,502 R rows cannot be statically decided, and an R verifier reporting a high OK rate would
   be lying.
3. **I did not fix anything.** All four defects are resolver-side and lead-owned.

---

# ROUND 6 — FIXES: what was implemented, what was refused and why

Every number is A/B on the same corpus with the same binary apart from the stated change, each
store built `--force` then `--post`, isolated `BB_DATA_DIR`, LEFT JOINs throughout.

## FIX 1 (IMPLEMENTED) — Lua: the external claim was on a key no gate reads

**Commit `f4e0d8edd`** in `src/ast/real-lua-analyzer.ts`.

### The defect, measured

The analyzer proved **2,368 rows** external on the kong corpus and the store bound **every one of
them** to a project symbol. The cause is a key-space split, not a bad marking rule:

| key | written by | read by |
|---|---|---|
| `metadata.external` | this analyzer (always) | the arbiter's incoming gate |
| `metadata.isExternal` | this analyzer (round 1) | statement 2c — **but only for `target_symbol_id IS NULL`** |
| `metadata.isStdlib` / `metadata.isExternalTarget` | — | the external-claim refusal in `applyP02BindingGates` |

The fleet's name resolvers (`i13-ranked`, `r2-bare-name`) bind these rows **before** 2c runs. 2c
skips a bound row; the refusal reads only the two keys this analyzer never wrote. So a PROVEN
external claim on a bound row was invisible to every gate and shipped as a confident binding.
**Exactly 0 of the 2,368 carried either key the refusal reads.**

The witness the lead cited, verified against source: `kong/admin_gui/init.lua:28` binds
`pairs(configs)` to `spec/helpers/http_mock/asserts.lua`, whose line 3 is `local pairs = pairs` —
a file-local alias, never exported, so no other module can resolve to it.

### The fix, and its A/B

One line: also publish `md.isExternalTarget = true`. No new rule anywhere; the existing refusal
gains sight of a claim the analyzer had already earned. The marking rule (`declaredAt` shadowing
guard) is **untouched**.

| arm | `isExternal=1` rows | **still bound (contradiction)** | total bound |
|---|---:|---:|---:|
| reverted (`isExternal` only) | 7,397 | **3,316** | 114,509 |
| **fixed** | 7,397 | **0** | 111,193 |

**Delta by type (bound rows):** `calls` −2,700 · `references` −587 · `uses` −29 · every other type 0.

**Independent instrument agrees.** The round-5 verifier on the same two stores:
**WRONG 4,218 → 3,035** (3.68% → 2.73%). The alias-shaped rows it reported (`local assert = assert`
targets) are gone; the surviving WRONG population is the spec-only-target class plus **one** alias
row in `spec/fixtures/mock_cp.lua:110`, which my analysis-side guard misses because a table key
`type = typ` at line 147 is counted as a declaration. That is under-claiming, the safe direction.

**Falsification (both directions).**
- Revert the one line → re-index → contradictions return to **3,316** and bound returns to
  **114,509**. RED, exactly the pre-fix population. Re-apply → 0. Reproduced on three separate builds.
- **No legitimate row is withdrawn:** every row the fix unbinds carries `isExternal = 1` by
  construction (3,316 of them). The 142 test→production rows and all same-file rows are untouched.
- Lua fixtures: **16/0**, unchanged.

**Guard correctness re-measured.** The `declaredAt` shadowing guard holds on **2,269 of 2,272**
marked rows. The 3 apparent misses are receiver calls — `table.insert(...)` at
`kong/runloop/wasm.lua:696` — which a local `insert` at line 55 correctly does **not** shadow. The
guard is right; my audit script's bare-name test was the thing that was wrong.

## FIX 2 (REFUSED — predicate supplied) — Scala: `instantiates` to a value

**Predicate for `parallel-indexer.ts`** (belongs beside the other P0-2 statements):

```sql
UPDATE brain_relationship
SET target_symbol_id = NULL, is_cross_file = 0, is_cross_language = 0,
    metadata = json_set(COALESCE(metadata,'{}'),
      '$.bindingPolicy', 'refused-instantiation-of-value',
      '$.bindingRefusal', 'an instantiation constructs a type; this target is a value')
WHERE relationship_type = 'instantiates'
  AND target_symbol_id IS NOT NULL
  AND EXISTS (SELECT 1 FROM brain_symbol ts
              WHERE ts.id = brain_relationship.target_symbol_id
                AND ts.symbol_type NOT IN ('class','interface','type','module','struct','enum','trait','object'));
```

Simulated on a copy of the scalatra store: withdraws **exactly 20** and leaves every valid kind
(class 156, module 25, interface 16, type 11). The witnesses are real —
`Swagger.scala:346 val File = Value("file")`, `:370 val Date = DataType(...)`; production
`CookieSupport.scala:80` writes `new Date(ms)` (a `java.util.Date`) and was bound to that `Date`
value.

**Why I did not implement it in my analyzer.** I built the marker, re-indexed, and measured: the
current binary had **already** reduced the class from 20 to 2 on a fresh index, and the marker moved
**zero** bindings — because the predicate needs the TARGET's symbol kind, which the analyzer cannot
see (resolution is the store's job). Shipping an analyzer flag that changes no binding would be a
no-op dressed as a fix. I reverted it (`git diff` on `real-scala-analyzer.ts` is empty) and supplied
the predicate instead. The 2 survivors are genuinely wrong —
`UrlCodingUtils.scala:88` binds `HexUpperCaseChars(...)` to
`private val HexUpperCaseChars = (0 until 16) map {...}`.

**Rust is deliberately excluded from this rule.** `Match(&'a FlagInfo)` IS constructed, via
`Match::new(..)` — a Rust enum VARIANT is constructible, and applying this predicate there would
create **40 false positives**. Verified against source before writing the rule.

## FIX 3 (REFUSED — predicate supplied) — R: production → test declarations

**Predicate** (same class I specified in round 4, now confirmed by an independent verifier):

```sql
UPDATE brain_relationship
SET target_symbol_id = NULL, is_cross_file = 0, is_cross_language = 0,
    metadata = json_set(COALESCE(metadata,'{}'),
      '$.bindingPolicy', 'refused-production-to-test-declaration',
      '$.bindingRefusal', 'a production file cannot reference a symbol declared only in a test file')
WHERE target_symbol_id IS NOT NULL
  AND relationship_type IN ('calls','uses','references','instantiates','imports','exports','extends','implements','overrides')
  AND EXISTS (SELECT 1 FROM brain_symbol ss JOIN brain_file sf ON sf.id = ss.file_id
              WHERE ss.id = brain_relationship.source_symbol_id AND COALESCE(sf.is_test_file,0) = 0)
  AND EXISTS (SELECT 1 FROM brain_symbol ts JOIN brain_file tf ON tf.id = ts.file_id
              WHERE ts.id = brain_relationship.target_symbol_id AND COALESCE(tf.is_test_file,0) = 1);
```

Simulated on a copy of the ggplot2 store: withdraws **exactly 572**; the 142 test→production rows
stay bound. Composition: `calls` 438, `uses` 131, `implements` 3; targets are `variable` 562,
`function` 9, all test-only.

**Why I did not implement it in the R analyzer.** Same reason as Scala: `is_test_file` lives on
`brain_file` rows the analyzer never sees, so the analyzer would have to re-derive the shared test
classifier — the exact duplication `test-classification.ts`'s header warns about ("two detectors
disagreed"). The predicate reads the stored column; the analyzer cannot.

## RECEIPT SUMMARY

| corpus | table rows | resolved | WRONG (pre-fix) | after fix |
|---|---:|---:|---:|---:|
| Lua (kong) | 144,435 | 114,509 | 4,218 (3.68%) | **3,035 (2.73%)** |
| R (ggplot2) | 24,959 | 19,502 | 572 (2.93%) | awaiting resolver predicate |
| Scala (scalatra) | 19,834 | 14,051 | 120 (0.85%) | awaiting resolver predicate |
| Rust (ripgrep) | 30,348 | 22,345 | 303 (1.36%) | out of scope per lead |

## WHAT I DELIBERATELY DID NOT DO

1. **Did not ship a no-op.** The Scala analyzer flag moved zero bindings; I measured it, reverted it,
   and handed over the predicate instead.
2. **Did not apply the "must be a type" rule to Rust** — 40 enum-variant constructions would have
   been false positives.
3. **Did not touch `parallel-indexer.ts` / `import-resolution.ts`** — lead-owned; predicates above.
4. **Did not widen the Lua marking rule** — it was measured correct (2,269/2,272); the defect was
   downstream of it.
5. **The Rust trait-method trap (303 rows) is out of scope** per the lead; it needs receiver typing.

---

# ROUND 7 — THREE LANGUAGES NEVER INDEXED: Clojure, Elixir, Solidity

Store commit: **`7b08069fa`** (clean tree, `dist/` built from it). Every store built
`--force` **then** `--post`, `BB_EMBEDDING_DISABLED=1`, own `BB_DATA_DIR` under `.tmp-un3/`.
Counts first; the wrong-rate question is last and only partial, per the order the lead set.

## 1. RAW COUNTS

**Clojure** (`.corpus3/clojure-clojurescript`, 382 files / 299 clojure sources)

| | |
|---|---:|
| files (all languages) | 382 |
| clojure sources — `.clj` 85 · `.cljc` 29 · `.cljs` 177 · `.edn` 8 | **299** |
| symbols | 10,090 |
| relationships | 44,730 |
| resolved | 20,903 |
| unresolved | 5,002 |
| external claims | 18,825 |
| resolved with NULL source | 280 |

Both extensions ARE picked up (`.clj` 85, `.cljs` 177) — the dual-extension question is answered
**yes**. `.edn` files are correctly classified `clojure` (they are data, not code).

**Elixir** (`.corpus3/elixir-plug`, 84 files / 78 elixir)

| | |
|---|---:|
| elixir sources (`.ex` + `.exs`) | 78 |
| symbols | 1,194 |
| relationships | 5,561 |
| resolved | 4,062 (73.0%) |
| unresolved | 459 |
| external claims | 1,040 |
| resolved with NULL source | **1** |

**Solidity** (`.corpus3/solidity-oz`, 899 files / 457 solidity)

| | |
|---|---:|
| solidity sources (`.sol`) | 457 |
| symbols | 16,128 |
| relationships | 96,427 |
| resolved | 36,043 (37.4%) |
| unresolved | **47,096** |
| external claims | 13,288 |
| resolved with NULL source | **2,748** |

## 2. RELATIONSHIPS BY TYPE — resolvable vs unresolved vs external

### Clojure

| type | total | resolved | unresolved | external |
|---|---:|---:|---:|---:|
| calls | 21,542 | 11,507 | 1,855 | 8,180 |
| contains | 8,116 | 7,992 | 124 | 0 |
| references | 6,007 | 158 | 130 | 5,719 |
| uses | 3,257 | 209 | 2,792 | 256 |
| exports | 1,601 | 184 | 7 | 1,410 |
| imports | 1,235 | 38 | 50 | 1,147 |
| instantiates | 1,091 | 528 | 19 | 544 |
| implements | 1,015 | 258 | 25 | 732 |
| overrides | 863 | 28 | 0 | 835 |
| extends | 2 | 0 | 0 | 2 |
| renders | 1 | 1 | 0 | 0 |

### Elixir

| type | total | resolved | unresolved | external |
|---|---:|---:|---:|---:|
| calls | 2,648 | 1,379 | 390 | 879 |
| contains | 1,155 | 1,155 | 0 | 0 |
| uses | 796 | 740 | 31 | 25 |
| exports | 431 | 431 | 0 | 0 |
| references | 200 | 124 | 27 | 49 |
| instantiates | 142 | 99 | 0 | 43 |
| mixes_in | 70 | 34 | 0 | 36 |
| imports | 61 | 55 | 0 | 6 |
| overrides | 36 | 36 | 0 | 0 |
| implements | 22 | 9 | 11 | 2 |

### Solidity

| type | total | resolved | unresolved | external |
|---|---:|---:|---:|---:|
| calls | 43,390 | 8,146 | **24,237** | 11,007 |
| uses | 33,121 | 10,585 | **21,052** | 1,484 |
| contains | 12,697 | 12,697 | 0 | 0 |
| imports | 2,511 | 572 | **1,372** | 567 |
| references | 2,184 | 1,828 | 134 | 222 |
| exports | 939 | 721 | 218 | 0 |
| extends | 595 | 544 | 48 | 3 |
| overrides | 593 | 571 | 22 | 0 |
| instantiates | 161 | 143 | 13 | 5 |
| decorates | 132 | 132 | 0 | 0 |
| implements | 104 | 104 | 0 | 0 |

## 3. DOES THE ANALYZER EMIT THE TYPES IT SHOULD?

This is the section the lead asked to keep separate from any percentage.

### Clojure — COVERAGE COMPLETE, one claim-space defect

All ten applicable types are emitted. Clojure semantics check out:

- **`extends` is 2, and that is CORRECT.** `deftype`/`defrecord` implement protocols and
  interfaces; they do not extend classes. The corpus has 39 files with `deftype`/`defrecord` and
  they land in **`implements` (1,015)** and **`overrides` (863)** — the right buckets.
- **`imports` fires on 229 of the 222 files carrying `:require`** — full coverage.
- Proto-`is`-assignment, `defmulti`/`defmethod` (26 files), and `defprotocol` (29 files) all map.

**DEFECT — the `language-platform-namespace` claim is refutable at scale.** 18,635 rows carry it.
Measured against the namespaces this repo declares with `(ns …)`:

| | |
|---|---:|
| claim rows | 18,635 |
| **project declares that namespace → REFUTABLE** | **10,332 (55.4%)** |
| genuinely outside the project | 8,303 |
| project namespaces discovered | 310 |

Top refuted: `cljs.core` 1,712 · `clojure.string` 1,075 · `cljs.analyzer` 967 · `cljs.pprint` 497 ·
`cljs.util` 495 · `cljs.test-util` 410 · `cljs.js` 358 · `cljs.test` 316.

**Witness, verified against source:** `cljs.reader` is declared at
`src/main/cljs/cljs/reader.cljs`, `cljs.closure` at `src/main/clojure/cljs/closure.clj`,
`cljs.nodejs` at `src/main/cljs/cljs/nodejs.cljs`, `clojure.string` at
`src/main/cljs/clojure/string.cljs` — and every one of them is claimed external.

**Caveat I must state rather than smooth over:** this repository IS the ClojureScript
implementation, so `cljs.core` and `clojure.string` are names it *vendors* and users normally
consume from a published jar. So "refutable" here means "the claim is false about THIS corpus",
not necessarily "the rule is wrong in general". The honest conclusion is narrower and still
actionable: **a claim whose stated evidence is "the project does not declare this namespace" must
check the project's own `(ns …)` forms, and it does not.**

### Elixir — COVERAGE COMPLETE, no defect found

Ten types emitted; `mixes_in` correctly captures Elixir's `use` macro (ExUnit.Case 31,
Plug.Builder 19, Plug.Router 9, Plug.ErrorHandler 4), and `imports` targets are the module names
(`Plug.Conn` 27, `Plug.Test` 22). 459 unresolved of 5,561 (8.3%) is the lowest of the three.
**Sample verified correct**, including the risky cross-file shape:

> `lib/plug/logger.ex:38` calls `Conn.register_before_send(conn, …)`. `logger.ex:22` has
> `alias Plug.Conn`, and `conn.ex:1892` defines `register_before_send`. **Binding correct.**

### Solidity — COVERAGE PRESENT BUT THREE STRUCTURAL GAPS

Types are emitted, but the numbers say the emission is not doing resolution work:

**GAP 1 — `imports` never resolves a symbol, by construction.** All 1,065 Solidity `imports`
rows are unresolved, and the store has **zero `brain_import` rows for Solidity** (JS 1,105,
TS 272, json 46, yaml 32 — every other language populates the import lane). The analyzer emits a
**path** as the target with `pathTarget: true`, plus a file claim; 900 carry `importProjectFile`
and 165 `sourcePathClaim`. So this is a **design choice, not a crash** — but it means
`imports` resolution and everything downstream of it (import-based evidence tiers, cross-file
reachability) cannot work for Solidity. Stated as a coverage fact, not a wrong-rate.

**GAP 2 — Solidity's `uses` is 53.7% unresolved (10,807 of 20,131).** Split:

| | |
|---|---:|
| name IS declared somewhere in the project | 910 |
| name absent from the project entirely | 9,897 |

The witness is a real miss: `GovernorVotesSuperQuorumFraction.sol:61` reads
`superQuorumNumerator`, which the SAME FILE declares at line 53 and which is a stored `method`
symbol — yet the row is unresolved. (I checked the strict same-file contradiction and it is 0,
so this is not a same-file lookup bug; it is the cross-contract/inherited-member case: the
remaining names are inherited members from base contracts, which needs the inheritance graph.)

**GAP 3 — the Solidity analyzer writes ZERO external claims.** Across 40,684 Solidity-sourced rows:
`isExternal = 0`, `external = 0`; the only 92 `claimed-key-promoted` rows are 2c promoting a key
someone else wrote. Solidity's own vocabulary (`block.timestamp`, `msg.sender`, `abi.encode`,
`.length`, `.push`, `.slot`, `type(X).max`) is therefore never claimed — it can only ever read as
unresolved. **This is the single largest reason Solidity's unresolved count is 47,096.**

**GAP 4 (receipt hazard) — 2,748 resolved rows have no source symbol, and 17,058 unresolved rows
(`calls`) have none either.** Any Solidity analysis that joins on `source_symbol_id` measures a
minority. This is the Hazard-5 shape again, on a bigger corpus.

## 4. CORRECTNESS SAMPLE (NOT a wrong-rate)

Per the lead's ordering I am not publishing a percentage. Verified by hand against source:

| language | sampled | OK | WRONG | notes |
|---|---:|---:|---:|---|
| Elixir | 8 | **8** | 0 | incl. the cross-file `Conn.register_before_send` case |
| Clojure | — | — | — | not sampled: the claim defect above dominates the picture |
| Solidity | 3 | 1 | 2 | `uses` rows unresolved despite a same-file declaration (GAP 2) |

An Elixir wrong-rate is defensible (1,040 claim rows, 1 NULL-source row, sample clean). A Clojure
or Solidity wrong-rate is **not** worth publishing until GAP 1 and GAP 3 are addressed, because
in both cases the unresolved population is dominated by a missing claim space rather than by a
resolution error — which is exactly the instrument-measuring-itself failure the lead warned about.

## 5. WHAT I DID NOT DO

1. **Did not publish a wrong-rate for Clojure or Solidity** — the unresolved bulk is a coverage
   fact, not a correctness fact.
2. **Did not "fix" the Clojure namespace claim.** Its refutability depends on a whole-corpus
   `(ns …)` scan, and 10,332 of 18,635 being refutable on the ClojureScript repo specifically may
   be corpus-specific vendoring. Specified, not fixed.
3. **Did not touch** any resolver or indexer file.
4. **Deleted scratch stores** after collecting these numbers (one store per corpus retained).

---

# ROUND 8 — store provenance audit, a self-correction, and a REFUSED Solidity fix

## 1. STORE PROVENANCE — which tables came from a `complete` store

Answer to the lead's direct question. Checked with both gates (`ps` shows no indexer AND
`brain_index_status.status`), then **re-read every count and compared it to what I published**:

| store | status | reported in round 7? |
|---|---|---|
| clojure | **complete** | yes |
| elixir | **complete** | yes |
| solidity | **complete** | yes |
| ruby | complete | **no** — never reported |
| dart | `partial` | **no** — never reported |
| swift | `partial` | **no** — never reported |
| kotlin | `partial` | **no** — never reported |

**No table in my round-7 report came from a partial store.** Re-reading the three stores now,
quiescent, reproduces every published number exactly: clojure 44,730/20,903/5,002 · elixir
5,561/4,062/459 · solidity 96,427/36,043/47,096 (the last has since moved — see §2).

## 2. SELF-CORRECTION — my round-7 Solidity "unresolved" number was wrong

Round 7 reported **47,096 unresolved** for Solidity and said the external-claim gap explained
"most of" it. **Both parts were wrong, and I found it while building the fix.** The number
conflated three different things:

| bucket | count |
|---|---:|
| resolved | 35,885 |
| external claim | 13,288 |
| **`BINDING_SEP` localBinding rows** (by design — see the lead's `BINDING_SEP` finding) | **15,980** |
| **genuine unresolved** | **31,274** |

The 15,980 are function-scope binding claims, not failures. Of the 31,274 genuine:
`<no source symbol>` 20,085 · javascript 6,776 · **solidity 3,793** · typescript 465 · other 155.

So Solidity's own unresolved count is **3,793, not 47,096** — an order of magnitude smaller. And
of the JS rows, the bulk are chai/ethers test matchers (`equal` 2,690, `withArgs` 1,133,
`connect` 1,073) in `.js` test files the corpus happens to contain, not Solidity at all.

The 158-row drift between my round-7 `resolved` (36,043) and the current store (35,885) is the
lead's own commit `306089037` (member-vs-variable refusal), not store drift.

**Lesson applied:** "unresolved" is not one bucket. A row with `target_symbol_id IS NULL` can be
external-claimed, a local-binding claim, or a genuine miss, and reporting the sum measures the
instrument.

## 3. THE SOLIDITY ENGINE-MEMBER FIX — BUILT, MEASURED, AND REFUSED

The lead asked for an emission change at `:2757`: publish engine-member reads with an external
claim instead of `break`. **I built it, measured it, and reverted it.** Three findings, in order.

### 3a. The population is 248 rows, not a corpus-wide rescue

Published per the lead's instruction to measure first. On openzeppelin-contracts, comment-stripped
source census: **328** `msg|block|tx.member` occurrences and **184** `type(…).member` occurrences.
The built patch published **248** rows, all `isExternalTarget=1`, **0 bound** — exactly the safe
shape. A/B against a clean baseline built from the same HEAD with only this change reverted:

| type | base bound | fix bound | Δ |
|---|---:|---:|---:|
| calls · contains · decorates · exports · extends · implements · imports · instantiates · overrides · references | — | — | **0 each** |
| uses | 10,427 | 10,426 | −1 |

The −1 is accounted for: `ERC2771Forwarder.sol:138` is `if (msg.value != request.value)`, the
analyzer emits `value` three times on that line, and the pipeline's dedupe keeps one per
`(source,type,target,line)`. Publishing `msg.value` re-identified which row survives; **no fact
was lost** — `request.value` remains bound at 139.

### 3b. My first version produced 66 FALSE BINDINGS, caught before commit

Publishing the **qualified** spelling (`msg.sender`) was the first attempt, reasoning from the
`abi.`/`type.` precedent. It failed: the store's resolvers split on `.` and match the TAIL, so
`msg.sender` bound to **`IERC4337.sender`** — a project property in an unrelated interface — 66
times. The bare name plus `isExternalTarget` is the correct shape because gate 2 refuses a
**bound** row whose claim it can see, before the name model votes. This is the second time this
campaign that a qualified spelling looked safe and was not.

### 3c. The FIXTURES forbid this emission by design — so I reverted

`npx tsx script/m14/run-fixtures.ts solidity` went **38/0 → 36/2**:

```
FAIL solidity/all-kinds-sol
  forbidden relationship present: uses[onlyOracle->sender]
  "SOL-7. `msg.sender` — the measured residue of the naive member-read pass, now silent."
FAIL solidity/call-shapes-sol9
  forbidden relationship present: uses[everyShape->max]
  "SOL-7's second half: `type(X).max` names a member of the META TYPE, not of the project."
```

These are **negative expectations with written rationale** — the lane deliberately decided that
`msg.sender` must emit nothing. My change is not a bug fix against a spec; it contradicts one.
Reverted; fixtures back to **38/0**. **Round-7's "three structural gaps" for Solidity therefore
stand unchanged**, minus the corrected §2 magnitude.

If the lead wants this emission after all, the decision is: (a) flip two fixture expectations
with the SOL-7 rationale rewritten, or (b) leave it suppressed. I recommend **(b) leave it** — 248
rows is not worth contradicting a documented contract, and the lead's own reasoning already
noted the predicate is correct.

## 4. THE CLOJURE DEFECT IS SHARED — REPORTED, NOT FIXED

The lead asked whether "a claim whose evidence is 'the project does not declare this', that never
consults local declarations" exists in other lanes. **Yes — and I found the mechanism.**

`strict-absent` is implemented in **`script/m14/incoming-rule.ts:2145`**:
```ts
if (claim !== null && claim.kind === "namespace" && !(claim.strictAbsent === true && decls > 0)) {
```
That is: with `decls > 0` the claim falls through and the name-model answer wins. Correct.

**Gate 2 (`parallel-indexer.ts` ~4812) does not implement it.** Its predicate refuses on the
key alone:
```sql
OR json_extract(metadata, '$.isExternalTarget') = 1
```
No `decls` test, no policy test. So a `strict-absent` claim is honoured by the arbiter and
**not** honoured by gate 2 — the two readers of the same key disagree.

Measured on the clojure store:

| | |
|---|---:|
| rows refused by gate 2 as namespace claims | 13,114 |
| **of those, the target name IS a project declaration** (should have fallen through) | **4,535** |
| clojure `isExternalTarget` contradiction with a declared name | 4,535 of 18,635 |

Witness, verified against source: `cljs.reader` is a stored `module` symbol at
`src/main/cljs/cljs/reader.cljs`, yet 98 rows naming it carry `refused-external-claim` with
`languageNamespacePolicy: strict-absent`.

**This is a shared-inference bug, not a Clojure bug**, reported to the lead rather than fixed
per-language. My round-7 figure was **55.4% (10,332 of 18,635)**; the defensible exact-name
figure is **4,535** — the difference is that 5,797 rows claim a namespace whose *root* the project
uses but whose *exact name* it does not declare, which is a weaker claim and I withdraw the larger
number.

**Scope check across my other stores** — none is affected yet, because none has been through the
arbiter (`refused-external-claim` = 0 in all three):

| store | `strict-absent` rows | refused by gate 2 |
|---|---:|---:|
| rust | 6,296 | 0 |
| scala | 1,402 | 0 |
| r | 2,718 | 0 |
| clojure | 18,635 | 13,114 (**4,535 refutable**) |

## 5. RECEIPTS

| store | status | rows | note |
|---|---|---:|---|
| clojure | complete | 44,730 | reported round 7, re-verified identical |
| elixir | complete | 5,561 | reported round 7, re-verified identical |
| solidity | complete | 96,427 | buckets corrected in §2 |
| solidity-fix (reverted) | complete | 96,671 | the REFUSED patch, measured then discarded |

All stores kept to one per corpus; scratch stores deleted after measurement.

---

# ROUND 9 — the regex paydown (Unit 1), store provenance (Unit 2), and the strict-absent scope (Unit 3)

## UNIT 1 — the 31 regex literals in my four analyzers: ZERO

**Fleet census: 31 → 0.** Verified with the authoritative instrument, not a grep:

```
$ npx tsx script/m12/regex-census.ts --head
scanned 50 analyzers, found 0 regex usages
describes: HEAD blobs (git show HEAD:src/ast/...)
TOTAL: 0
perFile: []

$ bash script/m14/no-regex-gate.sh
scope: src/ast — 50 of 50 scanned analyzers in scope
  TOTAL 0 in scope  (whole tree: 0)
PASS — 0 regex literals, by AST census
regex census gate PASSED
```

The delta trail, read from each commit's own census artifact:

| commit | census TOTAL | what happened |
|---|---:|---|
| `0d0aecd3c~1` | **31** | ruby 17 · elixir 9 · swift 3 · groovy 2 — exactly the population I was given |
| `0d0aecd3c` (mine) | 31 → source 17→0 | **ruby: 17 → 0, via one shared lexical-name module** |
| `05cfc5c45` (lead) | **14** | elixir 9 · swift 3 · groovy 2 |
| `4b9149c02` (lead) | **0** | the last 14 |

My commit rewrote **all 17 ruby literals**, and that is the piece of this paydown in my lane:

- **11 × `/^::/`** → `stripLeadingScopeOperator()` in the new `src/ast/lexical-name-normalisation.ts`.
  These were eleven copies of one operation (`removePrefix("::")`), not eleven problems.
- **2 × `/\\/g`** → `normalisePathSeparators()` — character substitution, not matching.
- **1 × `/\/$/`** → `stripTrailingSlash()`, **1 × `/\.rb$/`** → `stripExtension(name, ".rb")`.
- **1 × `/\r?\n/`** → `splitLines()`, which handles CRLF by dropping a `\r` only when it precedes
  a `\n`, so a lone `\n` and a lone `\r` still split.
- **2 Gemfile/gemspec regexes → a tree-sitter walk of the manifest.** This is the one that was a
  real grammar question: `gem "rack"` is a `call` node whose `method` field is the identifier `gem`
  and whose first argument is a string. The old line regex required the call to start the line and
  the name to be quoted on the same line, and it matched `gem 'x'` **inside a comment** and the
  string `"gem 'x'"` inside a description — the exact failure the no-regex policy exists to prevent.

### The one thing I had to fix that was not a regex

The AST manifest parse reads a **sibling file** (`Gemfile`) from a synchronous `analyze()`, so it
uses `ASTEngine.getCachedParser` — the yaml lane's precedent, correct in production where the engine
has already loaded the ruby grammar. **The M14 fixture runner is not that caller**: it parses with its
own `web-tree-sitter` instance and calls `analyze()` directly, so the cache was empty, the manifest
was never read, and `ruby/dsl-package-claim_test` lost six expectations. Ruby read **25/1**.

Commit `1e734ba37` adds `primeCachedParser(language, parser)` so a caller can *lend* the parser it
already owns. It does not create one, so it cannot become a second loading path.

**The primed parser lives in a SEPARATE map, and that is load-bearing.** My first version stored into
`parsers`, the engine's own cache; `cleanupParsers` evicts from that map by calling `parser.delete()`
and `getParser` recycles one every 500 parses, so the engine freed a parser the runner still held and
the very next fixture died with `RuntimeError: memory access out of bounds` inside
`ts_parser_parse_wasm`. With the separate map, `getCachedParser` sees primed parsers, eviction governs
only what the engine loaded, and the owner keeps sole responsibility for disposal.

**Proven by reverting it:** with `primeCachedParser` stashed, ruby is **25/1**; restored, **26/0**.
No regex was added — the census stays at 0.

## UNIT 2 — STORE PROVENANCE: which of my numbers are trustworthy

Both gates checked for every store: `ps` shows no indexer (verified `0` before each reading), and
`brain_index_status.status`.

| corpus | store | status | rows | **published by me?** |
|---|---|---|---:|---|
| clojure | `.tmp-un3/clojure` | **complete** | 44,730 | yes |
| elixir | `.tmp-un3/elixir` | **complete** | 5,561 | yes |
| solidity | `.tmp-un3/solidity` | **complete** | 96,427 | yes |
| ruby | `.tmp-un3/ruby` | **complete** | 17,877 | indexed, **never reported** |
| scala | `.tmp-un5/scala` | **complete** | 19,874 | this round |
| rust | `.tmp-sa/rust` | **complete** | 35,229 | lead's own store |
| dart | `.tmp-un3/dart` | `partial` | 30,435 | **no** |
| swift | `.tmp-un3/swift` | `partial` | 105,161 | **no** |
| kotlin | `.tmp-un3/kotlin` | `partial` | 494,388 | **no** |
| r | `.tmp-un7/r` | `partial` | 24,959 | marks only — see below |

**No table in any report of mine came from a `partial` store**, except the R row of the Unit-3 table
below, where I name the caveat explicitly.

### The one disclosure I owe: two OLD stores were partial

My **round-7/8 reports** on R and Rust were read from `.tmp-small-langs/bb-data-real` and
`bb-data-rust`, and I never checked their status at the time. On audit, **both are `partial`**:

- `bb-data-real` (R): `enrichment`, `health`, `integrity`, `contentFts` failed. **`relationships`
  succeeded**, which is the phase every resolution number depends on — so its *resolved/unresolved*
  figures stand, but its enrichment/health/health-check figures would not have.
- `bb-data-rust`: one **parse timeout**, `crates/core/flags/defs.rs`, which is **absent from that
  store** — so its symbol and relationship counts were short by that file. My round-5 Rust
  wrong-rate (303 rows) was computed on the populated rows and is not affected by one missing file
  in a way I can still measure.

I am flagging this rather than burying it: the rule you broke twice, I also broke, and by luck the
failed phases were not the ones my published numbers came from.

### R specifically

R resists `complete` on this machine. Three attempts, each parse-clean and each leaving the store
`partial` with `relationships` fine but the derived tail missing:

| attempt | parse | rows | resolved | status |
|---|---|---:|---:|---|
| `.tmp-un6/r` | 809/809 | 24,959 | 19,500 | partial |
| `.tmp-un7/r` | 809/809 | 24,959 | 19,500 | partial |

The two runs reproduce **identically**, which is why I trust the numbers even though the status is
`partial`: the phase that matters for these figures (`relationships`) completed, and the counts are
stable across runs. Treat the R *resolution* numbers as usable, its derived/enrichment numbers as
absent.

## UNIT 3 — the strict-absent fix is CLOJURE-ONLY. Confirmed independently.

Measured on my own stores, with the same two-marker predicate the guard uses
(`languageNamespacePolicy: strict-absent` **AND** `bindingPolicy: refused-external-claim`):

| language | strict-absent rows | refused by `refused-external-claim` | restored by the guard |
|---|---:|---:|---:|
| clojure | 18,635 | **8,579** | **4,535** |
| scala | 1,402 | **0** | 0 |
| rust | 7,702 | **0** | 0 |
| r | 2,718 | **0** | 0 |
| elixir | 1,013 | **0** | 0 |
| ruby | 485 | **0** | 0 |
| swift | 1,615 | **0** | 0 |
| dart | 458 | **0** | 0 |
| solidity | 0 | 0 | 0 |

**Your correction is confirmed on every lane I own, including scala — the one you asked me to check.**
Scala carries 1,402 strict-absent rows and **none** is refused by `refused-external-claim`; its rows
are caught by `refused-r1-bare-leaf-unscoped` (990) and `declared-external` (412).

Clojure: resolved **20,903 → 24,578**, matching your measurement exactly.

### The second rule you asked me to measure before proposing — I am NOT proposing it

You suggested a strict-absent row naming a declared name should fall through regardless of which
refusal caught it. **Measured, and it would corrupt more than it fixes.**

Scala's 990 strict-absent rows that r1 refused name **only Scala primitive types**:

| name | rows | the sole project declaration of that name |
|---|---:|---|
| `String` | 705 | `val String = DataType("string")` — Swagger.scala:363 |
| `Boolean` | 102 | `val Boolean = DataType("boolean")` — :369 |
| `Int` | 91 | `val Int = DataType("integer", Some("int32"))` — :365 |
| `Long` | 37 | `val Long = DataType("integer", Some("int64"))` — :366 |
| `Byte` · `Double` · `Float` | 55 | same shape |

The use site is `case class ActionResult(status: Int, body: Any, headers: Map[String, String])` —
those are **types**, and the only project symbols with those names are swagger `DataType` **values**.
Falling through binds a type to a value: **990 false bindings**.

Rust shows the identical shape: its 1,664 r1-refused strict-absent rows are `Ok` (531), `Some` (473),
`Result` (300), `Debug` (214) — std prelude variants, whose only project declarations are an
`enum_member` in `lowargs.rs` / `parse.rs` and a `struct Debug` in `defs.rs`. `return Ok(true)` at
`crates/core/flags/config.rs:95` names the prelude variant, not those.

**r1 exists precisely to prevent this.** Implementing the proposed rule would trade ~2,654 false
bindings for zero measured gain. Recommendation: **do not implement it.**

## RECEIPTS

| item | result |
|---|---|
| fleet regex census (HEAD) | **0** · gate PASS |
| my four analyzers | ruby 17→0 (mine, `0d0aecd3c`); elixir/swift/groovy closed by `05cfc5c45` |
| ruby fixtures | **26/0** (25/1 without `1e734ba37`) |
| strict-absent population | clojure only |
| r1-fallthrough proposal | **refused**, 990 scala / 1,664 rust false bindings measured |
