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
