# CAMPAIGN HISTORY — how the index-integrity campaign ran, what it learned, and the instruments it built

**What this is.** The campaign's **process record**: its state at each handoff, its operational rules,
the instruments it built (the guard inventory, the lane queue, the corpus inventory, the reindex
measurement), and the hazards it learned the hard way. This is not a defect ledger — per-defect states
and numbers live in [`WAVES-1-3-LEDGER.md`](../archive/index-integrity/WAVES-1-3-LEDGER.md),
[`WAVES-4-5-LEDGER.md`](../archive/index-integrity/WAVES-4-5-LEDGER.md) and
[`RESOLUTION-AUDITS.md`](../archive/index-integrity/RESOLUTION-AUDITS.md); the authoritative register is
[`DEFECT-LEDGER.md`](./DEFECT-LEDGER.md) and [`BOARD.md`](./BOARD.md).

**Absorbed originals** (moved to `docs/archive/index-integrity/`, nothing destroyed):

- `CAMPAIGN-STATE.md` — the durable handoff, 70 KB (the largest file in the campaign)
- `WAVE-STATE.md` — what is actually fixed per wave, 15 KB
- `FIXED-REAUDIT.md` — do the ledger's FIXED claims still hold on the live store, 74 KB
- `REQUESTS.md` — the owner's request register (`RQ-1` … `RQ-10`)
- `LANE-QUEUE.md` — the ordered language set that must be exhausted before the remaining 35
- `REINDEX-MEASUREMENT.md` — the first full-corpus verification of every fix
- `CORPUS-INVENTORY.md` — what every lane may measure against
- `GUARD-INVENTORY.md` — every verified refusal wired into the pipeline
- `FLAGS-INDEX.md` — the 0.2.4-vs-HEAD verification wave's open-issue index

---

## 1. The goal, restated once

Drive backbencher-brain's index / analyzers / tools / docs to **zero open defects, in waves**. Each
defect fixed, measured, and re-verified with **old-vs-fixed evidence committed to git**. Standing
reviewers hunt NEW defects in parallel while fixers work. The lead supervises, verifies and rejects
unproven claims.

The owner's ordering rule (`RQ-4`): **one permanent teammate per language, never fork a lane; do not
mass-spawn.** No `src/` changes were made by review lanes — reviews are read-only by construction.

### 1.1 The request register (RQ-1 … RQ-10)

The campaign kept an explicit register so a fix could be traced to a request rather than to a reviewer's
opinion. A row that serves a stated owner request cites it; **a row with no request citation is a defect
the reviewers found, not something the owner asked for — and the two stay different.**

| id | request, in the owner's words | state |
|---|---|---|
| **RQ-1** | drive the ledger's open items to zero | **DONE** |
| **RQ-2** | the two policy decisions (fake-binding rejection; delete the 50-dim local space) | **DONE** |
| **RQ-3** | cross-language: "even those you claim works, do they actually?" | **PARTIAL with a measured 0** — see the resolution audits |
| **RQ-4** | one permanent teammate per language; no mass-spawning | **IN FORCE** — a standing rule, not a finite task |
| **RQ-5** | drive remediation to zero open defects, each fix carrying old-vs-fixed evidence; the lead verifies every claim and rejects unproven ones | **IN FORCE** |
| **RQ-6** | "add request id, so that even after compaction we know what we are actually up to" | **DONE** — this table, plus the `request` column on every ledger |
| **RQ-7** | "nothing at all must go unverified" — every claim re-measured; a claim that cannot be reproduced is rejected, not repeated | **IN FORCE** |
| **RQ-8** | "real comparison … every fix, before vs after the fixes; before = the latest official release **0.2.4**, after = HEAD" | **PARTIAL** — harness proven (`.cmp/v024` byte-exact; `dist` builds in 3 s); 2 of 5 corpora measured before the disk filled |
| **RQ-9** | "if there are still issues, they be flagged, and added to the wave with the request ides in the index file" | **DONE** — `FLAGS-INDEX.md` (14 issues, AB-1…AB-14; AB-6 withdrawn after re-measurement) |
| **RQ-10** | "only i will release when the fixes are verified" | **IN FORCE** — release is owner-only; the wave changed no `src/` version, no tag |

**Three corrections are on disk as proof that RQ-7 bites**, and they are the campaign's own working
record of its errors: `d72eea047` (W20 was the reviewer's arithmetic, not a defect), `e29859365` (a
vector count read mid-reindex), and the D2/D3 denominator errors caught before publication.

---

## 2. State at each handoff

The campaign rewrote its state file rather than appending to it, because **the only surviving truth is
the repository, not a transcript.** Written because teammates die mid-task.

### 2.1 The 2026-12-03 measurement (three departments)

| department | measure | value | verdict |
|---|---|---|---|
| **indexer** | files / symbols / edges / imports | **7,346 / 215,525 / 783,725 / 33,047** | STABLE, matches baseline |
| indexer | orphans | **0** | CLEAN |
| indexer | vectors | **215,282 = 99.8873%** (243 uncovered) | by design (W7) |
| indexer | `is_declaration=1` | **3** | MEASURED-SOUND (the population is genuinely tiny) |
| indexer | `docstring` present | **89** | expected: doc-comment-free corpus |
| indexer | `super_types` present | **135** | sound |
| indexer | `api_contract_path` present | **38** | sound |
| indexer | `has_syntax_errors=1` | **113** | FIXED to a 115-recorded identity |
| indexer | `error_report NOT NULL` | **115** | `115 = 113 hard + 2 declared-dialect + 0 unexplained` |
| **enrichment** | `context` populated | **535,621 of 783,725 = 68.34%** | **✅ FIXED `9c32467e1` — 2,274 → 535,621; 1,209 distinct** |
| enrichment | `confidence` = 0.9 exactly | **459,735 of 463,461 calls = 99.20%** | 🟡 literal by design, documented — not a measured claim |
| enrichment | `metadata` populated | 783,725 = 100.00% | sound |
| **cross-language** | `is_cross_language=1` | **18 of 783,725** | 🔴 **18 of 18 are FIXTURES; 0 real product hand-offs** |
| cross-language | `bridge_mechanism` set | 18 (subprocess 12, import-path 2, http-contract 2, generated-code 1, ffi 1) | bridges land, population thin |

**Three hollow fields, one class.** The campaign's own summary table is worth preserving verbatim
because it is the clearest single statement of the failure mode it spent the campaign correcting:

| field | looks like | actually is |
|---|---|---|
| `context` | a "why" per edge | **0 of 783,725** — no writer exists at all |
| `confidence` | 100% populated | **99.20% of calls sit at one literal** (`real-typescript-analyzer.ts:5628`) |
| `bridge_mechanism` | 18 real hand-offs | **18 of 18 between fixtures**; 0 in product source |

> **The rule that follows: non-NULL is not measured.** A field reporting the constant it was initialised
> to is the definition of asserting a measurement never taken.

**`context` = 0.00% was the one number that mattered most.** Enrichment's whole job is the *why* — the
sentence that says what a relation MEANS. The column that carried the why was empty on all 783,725
edges. That was RQ-5's enrichment lane and the largest real gap left. **It was not a record defect. It
was product work** — and it closed to 68.34% (`9c32467e1`) rather than to 100%, with the remainder
being dangling-source rows the enrichment pass cannot select.

### 2.2 Wave closure

| wave | scope | state | commits |
|---|---|---|---|
| **Wave 1** | 123 ids, `DEFECT-LEDGER.md` (A–L, R) | **CLOSED — 0 OPEN** | see ledger |
| **Wave 2** | 2 owner decisions, `WAVE-2-PLAN.md` (RQ-1/2/3) | RQ-1 DONE, RQ-2 DONE, **RQ-3 PARTIAL** | `89b7b4214` |
| **Wave 3** | 5 defects `WAVE3-NEW-DEFECTS.md` + W14 carried | **code DONE, record STALE** | `a507f13ea` `48b6aafac` `78547cf5b` `c77652e7d` |
| **Wave 4** | ten lanes over writer/store/analyzers/engine/tools/docs/gates | **recorded, mostly fixed** | see waves 4–5 ledger |
| **Wave 5** | 22 open defects recorded with request ids (`5110559a7`) | **fixed, then re-measured on the live corpus** | see waves 4–5 ledger |

**"Code DONE, record STALE" is itself the campaign's most instructive state.** A wave whose fixes landed
but whose record had not been re-derived is indistinguishable, to the next session, from a wave that did
nothing. That is why the record was eventually made machine-checked (`verify-board.ts`).

---

## 3. The reindex measurement — every fix verified on the live corpus

**This is the run that closed them.** A full `bb index --force` of backbencher-brain (**7,477 files,
59 m 0 s, exit 0**) followed by a before/after measurement. Until this run every fix was proven on a
**fixture only**, so the live store still carried every defect they had repaired.

| metric | before | after |
|---|---:|---:|
| files | 7,390 | 7,477 |
| symbols | 215,849 | 222,136 |
| relationships | 774,967 | 788,832 |
| imports | 33,000 | 33,226 |
| owned symbols | 104,842 | 94,274 |
| **owners not containing their child** | **15,293** | **6** |
| **two-node owner cycles** | **12** | **6** |
| bodies at exactly 4,000 chars | 2,386 | 553 |
| **bodies ending mid-token** | **1,839** | **0** |
| **dangling resolved import ids** | **436** | **0** |
| **status row vs actual** | +15 / +324 / **+10,193** | **exact** |

The `6` and `6` residuals are **not** defects: six markdown owner cycles and six markdown non-contained
owners are the documented behaviour of markdown's containment model.

### 3.1 NOT fixed by this run — stated so the gain is not overstated

- **taint rows: 0** (the archived `brain_taint_flow` is deliberately off; `brain_security_flow` carries
  the live population).
- **`is_cross_language`: 20 relationships** (was 2) — still fixtures, still not product hand-offs.
- **embeddings: 31,507 rows**; the run reported 5,835 embedded / 7,875 dropped (queue cap) plus 4,360
  still queued — **semantic coverage is partial for those symbols**.

---

## 4. The corpus inventory — what every lane may measure against

Two corpus roots, both gitignored (`.gitignore:161 /.corpus*/`). Clone more with
`git clone --depth 1 --single-branch` into `.corpus2/`; **keep free disk above ~8 GB** (the box ran at
95% before this wave).

**`.corpus/` — 24 repos, cloned before this wave.** JS/TS/Go dominated: `prettier` `webpack` `react`
`three` `express` `lodash` `underscore` `jquery` `axios` `vue` `bootstrap` `chartjs` `socket.io`
`consul` `nomad` `vault` `sampleapp` `mongoose` `moment`.

**`.corpus2/` — 9 repos, cloned 2026-12-07 for language breadth.**

**Rules.** Measure in an isolated `BB_DATA_DIR`; never write the main store from a lane; record the
corpus, its file count and the store vintage with every number.

---

## 5. The guard inventory — every verified refusal wired into the pipeline

All guards run in `runPostProcessing`, after cross-file resolution (they select on facts the resolution
pass WRITES) or at the top of `resolveRelationships` where they must decide FIRST. **Every one is proven
by a log line and marker rows in a real `bb index` run, never by a direct call** — see Hazard 6.1. Every
one is falsified in both directions by its lane.

| # | guard | lane | rows | measured on |
|---:|---|---|---:|---|
| 1 | java static-import precedence | java | 5,530 | guava 807,197 |
| 2 | java override self-edge | java | 19,354 | guava |
| 3 | java cross-reactor | java | 91,640 | guava |
| 4 | java override declaring-type rebind | java | +45 | guava |
| 5 | c-family linkage (C static / C# private / field→callable) | c-family | 314 + 619 | redis 139,280 / newtonsoft 111,194 |
| 6 | multi-lang type refusals (instantiation-of-value, production→test) | small-langs | 20 + 694 | scalatra / ggplot2 |
| 7 | go qualified-external | go | 75 | consul, complete store |
| 8 | go wrong-package qualifier | go | 57 | consul |
| 9 | typescript i13 scoping | typescript | 376 | vscode-complete 1,215,428 |
| 10 | bash command-substitution | bash | 8 | consul 6,342 |
| 11 | r1 scoping | lead | 6,225 (scala) / 16,475 (moment) | live index |
| 12 | js same-file preference | javascript | 821 rebound | moment/express/lodash |
| 13 | import-target resolution, run FIRST | python | +681 | pygments+rich |

### 5.1 Ordering, and why it is load-bearing

```
resolveRelationships:
  import-target resolution   FIRST — an import specifier names the file AND the binding,
                             so it outranks every ranking rule. Placed late, 730 rows
                             were already claimed and it saw 794 instead of 1,524.
  contains line-hint, own-file, r2, r3, r3c, r4, i13 name passes
runPostProcessing, after resolution:
  bash command-substitution
  go qualified-external → go wrong-package
  multi-lang type refusals
  java cross-reactor → java override rebind
  c-family linkage
  r1 scoping              → typescript i13 scoping → js same-file preference
```

**`r1` before `js same-file` is deliberate:** r1 only ever UNBINDS (it answers "this target is wrong",
never "here is the right one"), so the js pass must be able to see those withdrawals. **450 of moment's
rebinds and 321 of express's came from rows r1 had withdrawn.**

### 5.2 What each guard rests on — a language fact about reachability, not a heuristic

- internal linkage — a file-scope C `static` is invisible to other translation units
- accessibility — a `private` C# member is reachable only inside its declaring TYPE
- constructibility — an instantiation cannot name a value
- dependency direction — production code cannot depend on a test declaration
- module closure — a TS module cannot name a declaration it cannot reach
- linkage by build — two Maven reactors are alternative builds of the same classes
- command semantics — `$(cmd)` invokes a command, never a variable
- identity — a bare type name that exists in several files is not an identity

### 5.3 Deliberately NOT implemented, and the arithmetic behind each refusal

- **receiver typing** — `uses` has a **26% reachable ceiling**; **68.9%** of its unresolved rows name a
  leaf with multiple project declarations. Ruled out permanently, on arithmetic rather than on taste.
- **C++** — no corpus. All 8 `.cpp` files in the redis corpus are under `deps/`, which the indexer skips.
  **Recorded as UNMEASURED, not as a pass.**
- **kotlin, swift, dart, elixir, clojure, solidity** — no corpus, no lane, no store. Queued.

---

## 6. The lane queue — the ordered language set

Owner's ordering rule (2026-12-07): **6 lanes run at a time. A lane leaves its slot ONLY when it is
TRULY done** — every applicable relationship type correctly resolved, or every avenue tried and the
residuals named with reasons. Only then does the next lane from this queue enter.

The owner named these as "mostly used by developers, liked by developers, and earn a lot". They named
16; **all 16 are in the set (nothing they named is demoted)**, and the set closes before any other
language.

| # | Language | Lane | Corpus | State at handoff |
|---:|---|---|---|---|
| 1 | TypeScript | lane-typescript | vue, vscode-complete | RUNNING |
| 2 | JavaScript | lane-javascript | moment, react, lodash, express | RUNNING |
| 3 | Python | lane-python | pygments+rich, flask, requests, sampleapp | RUNNING |
| 4 | Go | lane-go | consul (1,731 files) | RUNNING |
| 5 | Java | lane-java | guava (3,309 files) | RUNNING |
| 6 | C / C++ / C# | lane-c-family | redis, newtonsoft, guava | RUNNING |
| 7 | Rust | small-langs queue | ripgrep | queued |
| 8 | Kotlin | needs a lane | none indexed | queued |
| 9 | Swift | needs a lane | none indexed | queued |
| 10 | Ruby | small-langs queue | jekyll | queued |
| 11 | Dart | needs a lane | none indexed | queued |
| 12 | Elixir | needs a lane | none indexed | queued |
| 13 | Clojure | needs a lane | none indexed | queued |
| 14 | Solidity | needs a lane | none indexed | queued |
| 15 | Scala | small-langs queue | scalatra | queued |
| 16 | R | small-langs queue | ggplot2 | queued |

> *"Wait — that is 16 slots for a set the owner calls 'top 15'."* The owner named 16 languages and said
> *"i already named more than 15, anyway but these are truly most important"*. **Decision: the set is the
> 16 they named, because silently dropping one they named is worse than running one extra.**

**The 35 remaining (explicitly NOT forgotten, only ordered second):** php, julia, bash, powershell,
clean, haskell, f#, lua, yaml, markdown, makefile, zig, erlang, html, css, scss, and the rest of the 50
implemented analyzers (graphql, groovy, hcl, json, matlab, nim, objective-c, perl, protobuf, sql,
svelte, toml, vba, vb, vue, xml, …). **Each language matters; the ordering exists so the most useful ones
reach the market first.**

---

## 7. The operational hazards — learned the hard way

These are the process failures that cost the campaign the most cycles. They are kept together because
each is about the *instrument*, not about the code under test.

### 7.1 Never rebuild `dist/` while a `bb index` run is in flight

`npx tsup` rewrites the hashed chunk filenames (`chunk-XXXX.js`, `framework-intelligence-XXXX.js`).
Workers forked by a RUNNING index import those names at load time, so a rebuild mid-run makes them import
modules that no longer exist:

```
ENGINE_EMPTY: Cannot find module '.../dist/framework-intelligence-DA5OI7XL.js'
```

Measured by the javascript lane on webpack: **10,473 files failed**, 10,808 across the store. The store
is then partly built from failed loads and its relationship counts are not trustworthy. The indexer is
correct to report this and to require `--post`; **the fault is procedural. Rule: check for a live index
before `tsup`** (`ps -eo args | grep "bin/bb index"`). The lead broke this at least four times.

### 7.2 A JOIN through `source_symbol_id` is not a census of the table

`brain_relationship.source_symbol_id` is **NULL for 87% of a JavaScript store** (moment: 103,424 rows,
90,001 NULL). An instrument that JOINs through it measures the minority that DID bind a source symbol
while reporting the result as the population:

```
calls rows carrying calleeExpression, WITH the join:   5,148
calls rows carrying calleeExpression, NO join:        81,231   <- the real population
```

**This inverted a correct finding into a wrong one by ~25x**, and was only caught by an independent
ground-truth count (`builtin-prototype-member` claims = 3,460 whole-store, matching the original number
exactly). **Rule: every population number carries a receipt — rows the query touched vs the table's own
total. A sample is never a population, and a JOIN can silently make one look like one.**

### 7.3 A guard added to one of N sites is not a guard

The nested-type external claim (`import com.foo.LocalCache.Strength` where `LocalCache` is project code)
had to be blocked in BOTH statement 2b (`metadata.importedBinding`) and statement 2c
(`metadata.isExternal`). Guarding only 2b left the fixture failing, because an analyzer publishing
`isExternal: true` bypasses 2b entirely. Disabling either guard alone turns the test red.

**This is the campaign's most repeated defect shape** and it now has a fixture. It recurred in D2/D3's
denylist, D10's two invariants, D15's two wiring checks, XL-4's three sites, RV-B-2's two resolvers and
AB-15's second site.

### 7.4 `OUTER` is a reserved SQL word, and the error reads like a structural bug

Aliasing a correlated subquery `outer` makes the whole statement fail to prepare with
`near "WHERE": syntax error`, which looks like broken clause structure rather than a naming problem. Two
falsification attempts were spent hunting a structural cause before the alias was renamed to `pfx`.
**If a big SQL statement fails near a clause boundary it did not write, suspect an identifier.**

### 7.5 The store can be destroyed by a process error, and that is not corruption

`~/.bb/projects/…/brain.db` measured 2026-12-07 15:36:

| table | rows |
|---|---|
| brain_file | 19,606 |
| brain_symbol | 826,459 |
| **brain_relationship** | **0** |
| brain_import | 0 |

`quick_check` = ok; `freelist_count` = 1,224,958 of 1,738,063 pages (~70% free); `status` = `partial`.
**7.1 GB on disk for an empty relationship table.**

**CAUSE:** the lead ran `bb index --force` on the main store. The wipe phase completed; the rebuild died
under `database is locked` contention from orphaned index processes left behind after killing runs that
were in fact healthy. **This was a process error, not corruption.**

**CONSEQUENCE: every resolution number quoted before 2026-12-07 is unreproducible from the main store
and must not be cited.** Re-measure on isolated stores. This is why every later lane states its store
vintage and build time.

### 7.6 The 15 GB `.cmp` corpus polluted every earlier number

`.cmp/` is byte-exact copies of released trees plus snapshots (untracked, regenerable). It was being
self-indexed: **12,114 of 19,606 files were `.cmp`, carrying 1,462,162 of 2,271,686 relationships — 63%
of the graph.** Every number computed from that index described vendored copies of code this repository
already indexes. Excluded in `9b6d1a13b` via `.bbignore` — the same class as the `.corpus*/` rule already
there. **A corpus is part of the measurement, and an unexcluded vendor tree is a silent 63% of the
denominator.**

### 7.7 Lane isolation recipe (corrected)

`BB_DATA_DIR` isolates a lane's store. **Do NOT assume `/tmp` persists** — it differs per sandbox (one
lane measured it wiped between tool calls, another measured it persisting). The workspace path is always
safe and is gitignored by `.gitignore:162 /.tmp-*/`:

```
mkdir -p <repo>/.tmp-<lane>/corpus
export BB_DATA_DIR=<repo>/.tmp-<lane>/bb-data
./bin/bb index <repo>/.tmp-<lane>/corpus          # corpus copy under the same dir too
```

Indexing cost measured: **76 files ≈ 5 m 21 s** (parse 205 s, derive 61 s). Size corpora accordingly;
`--skip-post-processing` then one `--post` avoids re-deriving five phases per experiment.

### 7.8 The canonical unresolved definition (all lanes must report against this)

```sql
SELECT COUNT(*) FROM brain_relationship
WHERE relationship_type IN ('calls','uses','references','instantiates')
  AND target_symbol_id IS NULL
  AND json_extract(metadata,'$.isExternalTarget') IS NOT 1;
```

### 7.9 Five metadata keys can carry an external claim; the store reads ONE

`brain_relationship.target_basis` (`src/brain/schema-ddl.ts:134`) tests **only**
`json_extract(metadata,'$.isExternalTarget')`. The arbiter's `EXTERNAL_KEYS`
(`script/m14/incoming-rule.ts:56`) accepts several. Keys found INVISIBLE to the store, each with a lane
that emits it:

| key | found by | promoted by statement 2c? |
|---|---|---|
| `isExternal` | bash lane | yes |
| `languageNamespace` | java + graphql lanes | yes |
| `external` (integer 1 only) | lua/r lane | yes, `= 1` ONLY — the same key is a TEXT marker elsewhere |
| `remoteRef` | data-langs lane | no — yaml lane dual-publishes instead |
| **`isStdlib`** | **go lane** | **NO, and must not be** |

**`isStdlib` is deliberately excluded, on measurement.** On the go lane's 472-file consul corpus,
`isStdlib=1 AND target_symbol_id IS NULL` = **3,951 rows**, of which **1,839 are REFUTABLE** — the corpus
declares a symbol with that exact name: `T` (791), `Errorf` (228), `Context` (199), `Duration` (82),
`New` (66), `Join`, `Contains`, `Unmarshal`. **Promoting them wholesale would convert 1,839 rows from
"unresolved" to wrong external claims — a resolved-but-INCORRECT result, which the owner has stated is
worse than unresolved.**

The gate's own source agrees and says why (`incoming-rule.ts:1589`): `isExternalTarget` means "my file
cannot see this", while `isStdlib` means something about the **name's origin** — and
`verifyExternalClaim` asks "does the project declare the target?", a question about this project's
declarations, posed to claims that are not about them. The correct Go-side fix is a **qualified** proof:
dual-publish only where the edge is package-qualified to a stdlib import in the same file
(`fmt.Errorf` cannot be the project's bare `Errorf`), which refuses the bare-read collisions by
construction.

---

## 8. `calls` is two populations, and most member calls have no project target

Every lane in this campaign reported ONE aggregate unresolved number, and **it hid the whole
structure.** Measured across four corpora by the javascript lane and reproduced independently: `calls`
rows split into a large population of member calls on platform/foreign receivers (which no project
declaration can ever bind) and a small population of genuinely project-resolvable name calls. Reporting
them as one number made the resolver look far worse than it was on the population it could reach, and
far better than it was on the population it could not.

**The lesson:** an aggregate that merges "cannot be resolved by construction" with "was not resolved" is
not a quality measure. It is a denominator wearing a quality measure's clothes.

---

## 9. The FIXED re-audit — do the ledger's claims still hold?

The owner's question, again: **"and even those you claim works, do they actually?"** A `FIXED` verdict is
a claim about a number. The re-audit re-derived each cited number from the **current live store**. A
divergence is a finding, not a failure — reported with **both values** and the **exact query**.

### 9.1 Verdict count (of the 72 FIXED-starting rows)

| verdict | count |
|---|---:|
| **HOLDS** | **59** |
| **HOLDS (rate — cited rate holds, absolute moved)** | **5** |
| **DIVERGES** | **6** |
| **REFUTED** | **1** |
| **MEASURED-SOUND** | **1** |
| **NOT RE-MEASURED** | **0** |
| **total exercised** | **72** |

All 72 rows were exercised: **64 hold** (59 exact + 5 at rate), **6 diverge**, **1 REFUTED** (I2) and
**1 MEASURED-SOUND** (R10). **The six divergences are the finding.** `HOLDS-RATE` is a real verdict, not
a hedge: a rate can hold while the absolute moves with the corpus.

### 9.2 The six divergences — both values and the exact query

| id | cited | re-measured | reading |
|---|---|---|---|
| **A4** | 64 published / 32 distinct; "deduped on identity → **32**" | **6 recorded / 6 distinct**, distributed `json` 3 · `typescript` 2 · `graphql` 1 | **the *property* the fix asserts (recorded == distinct) holds exactly.** Only the absolute figure moved with the corpus, and it was never re-derived |
| **B1** | `fts` **566,491** == eligible **566,491**, "equality criterion met EXACTLY" | `fts` **215,525** vs eligible **216,173** → **648 short**; composition: **1,317 eligible symbols have no FTS row** (994 carry no `source_text`; **323 carry real `source_text`**) while **669 FTS keys name symbols the eligibility filter excludes**; 1,317 − 669 = 648 | the FTS surface **is populated** (B2/B3 hold), but the row's central invariant — equality — is **false**, and was already false at the figure cited. **323 text-bearing symbols are invisible to content search. This is the headline divergence.** The 323 include `ParallelIndexingStats`, `IndexPhaseTimings`, `PostProcessingPhaseTiming`, `FileResult`, `BackgroundEmbedJob`, `EmbeddingDrainProgress`, `PersistedRun` and siblings in `src/ast/parallel-indexer.ts` |
| **D3** | **21,945 of 21,945 = 100%** external rows populated | **22,134 of 22,239 = 99.53%**; **105 external rows still NULL** (all `named`, across **19 files**): `node:fs` 58, `node:path` 11, `node:child_process` 10, `drizzle-orm` 3, `web-tree-sitter` 2, then one each | **none is a `node:` specifier that should have kept its scheme and was truncated.** The truncation defect D3 names is **genuinely fixed**; what remains is a *binding* gap on `node:`-scoped and bare-builtin rows — **105 rows the row says cannot exist** |
| **F1** | **9 distinct** `inferredAt` stamps | **3 distinct** — `1796354420333` × 525,521 · NULL × 249,045 · `1796356700067` × 8,641 · `1796354159778` × 1,926 | the *defect* (one frozen value `1796116650828`) **is gone** and `inputVersions` is per-row (K6 holds, 536,088 edges). **The *number of stamps* is not a stable property** |
| **L6** | **141** rows floored to `ambiguous-name-only` (47 named `head`) | **41 `ambiguous-name-only`** + **18 `name-only`** = **59** floored | the floor is still applied — the fix **holds in kind** — but the cited population is **2.4×** the live one. Independently, `check` at confidence 1.0 = **0**, so the K3 story is intact |
| **R8** | the case-folded substring branch put **300** `src/` symbols in `test`, every one production code | **47 `src/` symbols still carry `layer='test'`** — down from 300, **not 0** — concentrated in `src/intelligence/security/rebuild/specs/*.ts` and `src/ast/*-spec.ts` | the *specific* false positives the row names **are fixed**. A **47-symbol residual** remains: production files under `src/**/specs/` keep the `test` layer and its **×0.5 gravity multiplier**. **This is the only divergence that describes a user-visible property still wrong today** — the other five are numbers that moved |

**The distinction the re-audit exists to make:** "the number moved because the corpus moved" and "the
claim was never true" look alike in a ledger and are completely different facts. A4, F1 and L6 are the
first kind. B1 is the second kind, and R8 is the third — **the property is still wrong in a population
the row does not mention.**

---

## 10. The 0.2.4-vs-HEAD verification wave (`FLAGS-INDEX`)

The owner asked that any remaining issue be **flagged with a request id** so it survives the session and
can be fixed later. That index is one row per issue, one id, one owner-to-be-decided. Nothing in the wave
was fixed by design — it was read-only.

**Wave:** 2026-12-06 · **after** = HEAD `f0f02cbfb` · **before** = tag `v0.2.4` (`3f5b670ec`).

| section | content |
|---|---|
| **P0 — blocks the release** | **BOTH FIXED 2026-12-06, commit `12a8dc66d`** (AB-1 embeddings, AB-2 resolution) |
| **P1 — the release record is wrong (not the product)** | the record's claims, corrected |
| **P2 — environment / process** | disk, sandbox, corpus pollution |
| **What this wave PROVED is genuinely better** | the measured improvements relative to the released tag |
| **Status** | 14 flagged issues AB-1…AB-14; **AB-6 withdrawn after re-measurement** |

**The `FLAGS-INDEX` design is the campaign's own remedy for its worst failure mode.** A finding that
lives only in a transcript is lost; a finding that lives in a ledger row with a request id, a state and
an owner survives compaction. **AB-6's withdrawal is the rule working** — a flag is not a fact until it
is re-measured.

---

## 11. The rules the campaign converged on

Six rules, each paid for by a wrong number that reached a page:

1. **A number is a statement about a population AND an instant.** Re-measure twice, serially, and quote
   the command. Three of the lead's own published numbers were wrong, and one gate was a tautology.
2. **"Data changed" ≠ "label changed".** Most campaign divergences are a value that moved, not a claim
   that was false — and telling them apart is what a re-audit is for (§9).
3. **A gate never seen to fail does not exist.** Every negative control must be driven RED by a planted
   defect, or it is decoration. A check whose predicate cannot be false is not evidence.
4. **A fix without a before/after number is rejected.** No exceptions — the standing rule of the
   campaign, and the one that produced this page.
5. **A fix that lands at one of N sites is not a fix.** The campaign's most repeated shape, now with a
   fixture.
6. **Non-NULL is not measured, and a sample is not a population.** A field reporting the constant it was
   initialised to, an aggregate that merges the unresolvable-by-construction with the not-resolved, and
   a JOIN that measures the minority all look like measurements and are not.

### 11.1 What was durable, and why this page exists

The campaign's state file was rewritten rather than appended to, and this consolidated page replaces
nine process files. **The parts that survived are the parts that could be checked:** the guard inventory
(each guard falsified in both directions), the lane queue (each lane's corpus and state named), the
reindex measurement (a before/after on the live corpus, with what it did NOT fix stated), and the
hazards (each one a measured failure with a number). The parts that did not survive are the narration.

> *"Written because teammates die mid-task and the only surviving truth is the repository, not a
> transcript. Update this file, never a chat summary."*
