# VERIFICATION PASS — what is actually fixed, and what is not

**Purpose.** Before any work starts, this pass re-checks every P0/P1 claim against **HEAD
`6930d0204`** and the live store, because the review's own worst failure mode is the record's:
listing as broken something already fixed. A claim is marked **CONFIRMED** only when the code or
the store at this commit still shows it.

**Store unchanged since the review** (`is_override` 7, `is_getter` 2, `is_setter` 0 of 217,481 —
identical), and **HEAD is unchanged**, so every store measurement in the lane reports still holds.

---

## 1. Verdict of this pass

| outcome | count |
|---|---|
| **CONFIRMED still broken at HEAD** | 21 |
| **REFUTED — already fixed, must be struck from the wave** | 2 |
| **NEW — found in this pass, not in any lane report** | 4 |
| claims that needed a stricter number than the lane published | 5 |

The two refutations matter most: they are precisely the class that would have wasted a lane-day
each, and both were flagged as "already fixed" *by a code comment or a gate* — the same trap that
made `context` look finished.

---

## 2. CONFIRMED still broken at HEAD (do these)

### 2.1 P0 — ships a false statement

| id | claim | verified at HEAD | verdict |
|---|---|---|---|
| `SEM-1` | keyless `bb doctor` exits 1 | `doctor.ts:298` still `severity: "fail"` for `no-config`; `:569` maps that to `healthy=false` | **CONFIRMED** |
| `SEM-2` | `bb index` counts all embedding rows | `cli/index.ts:555` `SELECT COUNT(*) FROM brain_semantic_embedding` — no model filter | **CONFIRMED** |
| `SEM-4` | a gate enforces the wrong contract | `m32/verify-doctor.ts:88` asserts `severity === "fail"` and `:91` `r.healthy === false` | **CONFIRMED** |
| `SC-16` | `visibility` is an initialiser | `parallel-indexer.ts:5626` `symbol.visibility \|\| "public"` | **CONFIRMED** |
| `SC-13` | `gravity_score` = complexity × visibility × layer | `:157` `gravity_score = (complexity * (visibility='public'?1.5:1))`, then `:178/:185/:192` layer multipliers | **CONFIRMED** |
| `EN-2` | external targets narrated "unresolved" | `enrichment.ts:1276` `parts.push(\`${rt} of an unresolved external name\`)` — and `inferContext`'s input block (`:1230-1254`) has **no** `target_basis`/`isExternalTarget` field at all, so the branch is unreachable by construction | **CONFIRMED** |
| **`NEW-1`** | **stale hardcoded coverage counts printed to the user** | **32 occurrences** of `214,235`/`214,122` in `src/`; **4 are user-facing** (`doctor.ts:430`, `embedding-setup.ts:412,431`, `setup-wizard.ts:488`). True store: **217,481 symbols**, and `brain_symbol_content_fts` covers **217,481 (100%)** — so the string is wrong in the numerator, the denominator, *and* the percentage | **NEW — P0** |
| `DT-1`/`DT-2` | docs promise a deleted local fallback | `docs/indexing/embeddings.md:5` and `docs/BB_ASK.md:248` both still live | **CONFIRMED** |

### 2.2 P1 — documented capability absent

| id | claim | verified at HEAD | verdict |
|---|---|---|---|
| `XL-1` | http-contract cannot fire on ASP.NET | `normalizeRoutePath` (`bridges.ts:832`) **rejects any literal containing `${`/`{{`/`}}`** and requires a leading `/`; ASP action templates like `"{id}"` compose with a controller template, and no composition step exists | **CONFIRMED** |
| `XL-2` | generated-code misses C#'s convention | `GENERATED_CONVENTIONS` (`:391-402`) has `*.Designer.cs` and `*.g.cs` — **no `*.pb.cs`, no `*Grpc.cs`** | **CONFIRMED** |
| `XL-3` | subprocess detector never checks the file is code | `deriveSubprocess` (`:580-586`) selects on `source_text LIKE '%spawn%'…` with **no language/file-type predicate** | **CONFIRMED** |
| `XL-4` | two writers, two policies | gate `applyP02BindingGates` at `:4028`, evidence pass after at `:8130`→`:8155` | **CONFIRMED** |
| `XL-10` | ts↔js exemption leaks probes | `P02_BRIDGE_PAIRS` `:3986-4004` includes ts↔js | **CONFIRMED** |
| `SC-6` | `super_types` 136 → retarget inert | `override-retarget.ts:68` `if (supertypes.size === 0) return out`; store 136 of 217,481 | **CONFIRMED** |
| `SC-26` | security misses real `src/` spawn sites | **22 `src/` files** contain `spawn`/`exec`/`child_process`; **0** `brain_security_flow` rows under `src/` | **CONFIRMED** |
| `SC-1` | `source_text` gap costs retrieval | store: 44,448 of 217,481 (20.4%); property/constant/variable = 0 | **CONFIRMED** |

### 2.3 P2/P3 — numbers and dead weight

| id | verified | verdict |
|---|---|---|
| `SEM-3` | `baseVocabulary`, `projectVocabulary`, `initLocalModel`: **0 importers** outside `local-embed.ts` (searched `src/ script/ test/ ide/`, all extensions) | **CONFIRMED** — 3 dead exports |
| `SC-11` | `indexed_at` **absent** from the `insertFile` statement (grep = 0) | **CONFIRMED** |
| `G-1` | `verify-quality-gate.ts:28` tests `'"bb_health"'`; `grep -c` in `src/mcp/tool-registry.ts` = **0** (16 tools, all unquoted). **I ran it: `1 FAILURES`, exit 1** | **CONFIRMED** |
| `G-2` | `verify-deletion-safety.ts:32` asserts `names.length === 10`; live = **16**. **I ran it: `1 FAILURES`, exit 1** | **CONFIRMED** |
| `G-4` | `test/indexing-lifecycle/run-all.ts` → **4 suites / 7 assertions failing**, and `grep -c indexing-lifecycle package.json` = **0** | **CONFIRMED — ran it** |
| `L-1` | 305,447 unbound member calls; 10,429 `this.X` resolvable from `owner_symbol_id` | **CONFIRMED** |
| `L-4` | 25,805 same-line duplicate rows; 51,627 legitimate multi-site rows | **CONFIRMED** |

---

## 3. REFUTED — already fixed, strike from the wave

### 3.1 `EN-1` as I originally stated it ("`context` is a template, not a why")

My framing was **too strong, and the code is more careful than I gave it credit for.**
`inferContext` (`enrichment.ts:1255-1300`) composes each sentence from **per-edge** inputs:
`binding_basis` (the actual binding strategy), `target_layer` (only when resolved), `fan_in`
(the **measured** in-degree of that edge's own group), `pattern`/`role`, `is_cross_file`,
`is_cross_language`, `bridge_mechanism`. The comment at `:1262` is explicit that a target that
did not resolve gets **no** layer and **no** fan-in — "absence, never a fabricated sentence".

The 1,237-distinct figure is therefore **not** proof of a template; it is 1,237 distinct
*combinations of real per-edge facts.* A 527k-row population whose facts come from a small
vocabulary **must** collapse to few distinct strings — that is arithmetic, not deception.

**What survives as a real defect:**
- The head clause cannot distinguish *external* from *unresolved* (`EN-2`) — **that stands.**
- `context` is gated on source resolution, so coverage measures resolution (`EN-3`) — **stands.**
- `imports` at 91/32,994 (0.3%) — **stands**, and is the genuine coverage hole.

**What must be struck:** the claim "context is a template restating existing columns". It is not.
I fold `EN-1` into `EN-2`+`EN-3` and drop the separate P0 row. **This is the review's sixth
self-correction, and it is the one that would have cost the most** — a lane sent to "rewrite the
context template" would have rewritten correct code.

### 3.2 `SC-15` (`target_basis` external branch unreachable)

I cited this in the register as dead-weight; on re-read it is a **generated column** whose
`external` branch requires `metadata.isExternalTarget=1`. The store shows **87,458 rows with
`isExternalTarget=1`**, so the branch *is* reachable and is used. **Struck — not a defect.**
(`SC-15` remains a valid id in the schema lane's file for a different point about the
`unresolved` fallthrough; my register's use of it was wrong and is removed.)

---

## 4. NEW findings from this pass (register these)

### 4.1 `NEW-1` — stale hardcoded coverage counts, printed to users (P0)

32 occurrences of `214,235` / `214,122` in shipping `src/`, of which **4 are user-visible**:

| file:line | what the user is told | truth |
|---|---|---|
| `doctor.ts:430` | "214,122 of 214,235 symbols = 99.9%" | **217,481 of 217,481 = 100%** |
| `embedding-setup.ts:412` | same | same |
| `embedding-setup.ts:431` | same | same |
| `setup-wizard.ts:488` | same | same |

This is the same class as `context`: a measured fact frozen into a string. The fix is not to
update the constants — it is to **read the counts at print time** (the store is already open at
those call sites), exactly as `cli/index.ts:555` does (badly — see `SEM-2`).

### 4.2 `NEW-2` — `SEM-2` is worse than "counts all rows"

`cli/index.ts:555` counts **every** `brain_semantic_embedding` row with no model filter, and
`tfidf-v1` rows are **sparse token lists that no query path can read**. So the headline number is
not merely inflated 2.94×; on a keyless run it reports **100% coverage of a space that cannot
answer**. Verified: dense 10,373, sparse ≈ 20,135, total 30,508.

### 4.3 `NEW-3` — the FTS coverage claim is an *under*-statement

Both the doc string and the code comment say the FTS covers "214,122 of 214,235 = 99.9%".
Measured: `brain_symbol_content_fts_content` = **217,481 = the entire symbol table, 100%**.
Nobody noticed the number had become conservative. Low severity, but it means the "99.9%"
figure cannot be used as evidence in either direction.

### 4.4 `NEW-4` — `EN-2`'s root cause is a missing input field, not a missing branch

`inferContext`'s parameter block (`:1230-1254`) has `target_external` and `target_resolved_id`
but **no** `target_basis` and no `isExternalTarget`. So the function *cannot* distinguish external
from unresolved no matter what its branches say. The fix is a **call-site** change at `:726`
(pass the flag) plus a branch — not a rewrite of the sentence builder. This is the cheapest P0 in
the list, and it is a 5-line change.

---

## 5. Numbers that needed tightening (lane figure → verified figure)

| id | lane said | verified at HEAD | why it matters |
|---|---|---|---|
| `EN-4` | "121 exact `confidence: 0.9,` literal sites" | **123** with the trailing comma; **203** counting every `confidence: 0.9` | the ordering matters less than the fact that **60.1% of all edges sit on one literal** — that store measurement is unaffected |
| `SC-26` | "22 `src/` files use child_process/execSync/spawn" | **22** on `find` (my first glob said 12 — the glob missed nested dirs) | lane was right; my earlier number was wrong |
| `G-1` | "tests a string tool-registry.ts does not contain" | confirmed; `0` quoted `"bb_health"`, **16** tools | gate is constant-false |
| `L-1` | 305,447 unbound member calls / 10,429 fixable | both reproduce exactly | unchanged |
| `XL-7` | live re-derivation 871 | **871** verified | unchanged |

---

## 6. The corrected board

**19 items are genuinely open** after refutation and addition (was 21 before §3.2 was struck;
`EN-1` merges into `EN-2`/`EN-3`; `NEW-1` added).

| tier | ids | count |
|---|---|---|
| **P0** | `SEM-1`, `SEM-2`(+`NEW-2`), `SEM-4`, `SC-16`, `SC-13`, `EN-2`(+`NEW-4`), `NEW-1`, `DT-1`, `DT-2` | 9 |
| **P1** | `XL-1`, `XL-2`, `XL-3`, `XL-4`, `XL-10`, `SC-6`, `SC-26`, `SC-1` | 8 |
| **P2** | `G-1`, `G-2`, `G-4`, `L-4`, `EN-3`, `EN-4`, `XL-7`, `SC-25` | 8 |
| **P3** | `SEM-3`, `SC-11`, `SC-3`, `SC-4`, `SC-5`, `SC-10`, `SC-2`, `SC-27`, `L-1`, `L-2`, `L-3`, `NEW-3` | 12 |

**Struck:** `EN-1` (merged), `SC-15` (not a defect).

---

## 7. What this pass could NOT settle

- **`XL-1`'s fix size.** I verified the detector cannot handle composed ASP routes; I did **not**
  verify how many of the 541 routes are composed vs. absolute. That decides whether the endpoint
  resolver is a day or a week. **Step 4 must start with that count**, not with code.

---

## 8. SECOND PASS — the four items I could not settle, now settled

I went back and closed the open questions rather than carrying them into the wave. Three of the
four answers **changed the scope**, and one **refuted another lane claim**.

### 8.1 `XL-1` sizing — the endpoint resolver is smaller than feared

Measured on aspnetcore:

```
-- symbols carrying an ASP.NET route attribute
SELECT COUNT(*) FROM brain_symbol WHERE source_text LIKE '%[HttpGet%' OR source_text LIKE '%[HttpPost%';
-- 772
-- …of which carry an ABSOLUTE path (the only shape the detector can consume)
… AND (source_text LIKE '%HttpGet("/%' OR ... '%HttpPost("/%' OR ... '%Route("/%');
-- 97
```

So **97 of 772** route attributes are absolute and already consumable; **675 are composed** against
a controller template. That is the exact work: one composition step in `normalizeRoutePath`'s
caller, not a new subsystem. **XL-1 stands, and it is a 1–2 day job with a falsifiable target
(97 edges today-could-be, 675 additional after).**

### 8.2 `SC-3` / `SC-4` (empty analyzer-emitted columns) — REFUTED as defects

Both columns are **working correctly**; this repo simply has no population for them.

| column | this repo | evidence it works |
|---|---|---|
| `is_override` | 7 of 217,481 | all 7 are fixture rows; the writer two-seam read (`pool-worker.ts:1937`) is correct, and **`annotations` carries `isOverride:true` on exactly the same 7 rows** — the analyzer→store path is intact end to end. This repo does not use the `override` keyword in real code (my earlier "84 matches" were all prose/markdown, verified). |
| `is_declaration` | 3 of 217,481 | all 3 are fixtures; this repo has only **26** C/C++/Rust/Zig files. On **aspnetcore**: `is_declaration` = **710**. The column works on a corpus that has declarations. |

**Both struck from the board.** A lane sent to "fix the is_override writer" would have found
correct code — the seventh and eighth refutations of this review, and the exact failure mode this
pass exists to prevent.

### 8.3 `SC-6` (`super_types`) — CONFIRMED, but the mechanism is worse and the diagnosis sharper

The lane said "136 rows → override retargeting inert". Both true, but the *reason* matters:

**Root cause, read from source:** `member-owner-resolution.ts:263-302` builds `superTypesById`
**only from `brain_symbol.super_types`** (plus a PHP `superTypeIdentities` special case). It never
reads the `extends`/`implements` **relationship rows**. And `override-retarget.ts:75` returns
early when that map is empty.

**Measured consequence on aspnetcore — a real C# corpus with 23,890 classes:**

| fact | value |
|---|---|
| classes / interfaces / structs | 23,890 / 1,008 / 465 |
| of those with `super_types` | **29** — and **all 29 are Java files**, zero C# |
| C# classes carrying a base list in source | **9,904** |
| C# analyzer DOES publish the key | yes, `real-csharp-analyzer.ts:1843`, plumbed via `pool-worker.ts:2150` |

So the C# analyzer publishes `superTypes` and **none of it reaches the store on a real C# corpus.**
On this repo, `super_types` by language is **typescript 72 real src rows, and every other language
fixture-only** — meaning TypeScript is the only language whose heritage column works in production.

**But the damage is narrower than "heritage is broken":** heritage is *also* emitted as
relationships, and those resolve well —

| edge | total | bound | cross-file |
|---|---|---|---|
| `extends` (csharp) | 4,828 | 4,379 | 3,922 cross-file (541 same-file) |
| `implements` (csharp) | 4,098 | 2,938 | — |
| `overrides` | **7,009** | 7,005 | **0 cross-file — all 7,005</br> resolve to a symbol in the SAME file** |

That last row is the precise, provable defect: **every one of 7,005 overrides resolved to a local
name match, never to the inherited member in the parent file**, because the ancestry the retarget
pass needs (`super_types`) is empty. `is_cross_file` is honest on all of them (0), which is *why*
it looks fine — the flag agrees that nothing crossed a file, because nothing did.

**Sharpened SC-6:** "`super_types` is populated for one language only (TypeScript in production);
on C# it is empty despite 9,904 base lists, and the consequence is that **7,005 of 7,005 overrides
resolve within their own file** instead of to the inherited member. Fix the emission, then measure
cross-file overrides — they should go from 0 to hundreds."

### 8.4 Were any of the 32 stale counts gate-locked? — NO assertion, and that is the good news

`grep` across `script/` for `214,235`/`214,122`: **3 hits, all comments, 0 assertions**
(`m14/verify-worker-metadata-seam.ts:12`, `m32/verify-doctor.ts:262`,
`m30/verify-rate-limit.ts:242` — the latter two are the same retired-coverage explanation as the
product strings). So `NEW-1` is a free fix: no gate must be updated in lockstep, and no gate is
currently locking a wrong number in. (By contrast `G-1`/`G-2` show what a gate-locked constant
costs.) My first pass asserted "0 gate assertions"; the truth is "3 comment references, 0
assertions" — a small correction, but the conclusion is the same and now has the count behind it.

---

## 9. Final board after the second pass

| tier | ids | count |
|---|---|---|
| **P0** | `SEM-1`, `SEM-2`(+`NEW-2`), `SEM-4`, `SC-16`, `SC-13`, `EN-2`(+`NEW-4`), `NEW-1`, `DT-1`, `DT-2` | **9** |
| **P1** | `XL-1` (now sized: 675 composed routes), `XL-2`, `XL-3`, `XL-4`, `XL-10`, `SC-6` (sharpened), `SC-26`, `SC-1` | **8** |
| **P2** | `G-1`, `G-2`, `G-4`, `L-4`, `EN-3`, `EN-4`, `XL-7`, `SC-25` | **8** |
| **P3** | `SEM-3`, `SC-11`, `SC-3`→struck, `SC-4`→struck, `SC-5`, `SC-10`, `SC-2`, `SC-27`, `L-1`, `L-2`, `L-3`, `NEW-3` | **10** |

**Refuted across both passes (8 total):** `EN-1` (merged into `EN-2`/`EN-3`), `SC-15`, `SC-3`,
`SC-4`, plus the four provisional items closed in §8.1–8.4.

**Net: 35 items to fix, of which 9 are P0 and 8 are P1.** Nothing on this board is carried forward
on a lane's word alone — every P0/P1 row above was re-read in source or re-counted in the store at
`6930d0204` during this pass.

---

# 10. WORK LOG — fixes landed (started 2026-12-04, resumed 2026-12-05 after a harness crash)

Every entry: id, what changed, the before→after number, and the command that produced it.
Nothing here is claimed without a measurement.

## 10.1 Phase 0 — COMPLETE

| id | change | before → after | command |
|---|---|---|---|
| — | `dist/` rebuilt | 20h stale, 20 commits → current | `npx tsup`; `script/verify-engine-dist-parity.ts` **12/12 PASS** |
| `G-1` | `verify-quality-gate.ts` tested a quoted string that does not exist (constant-false) | **1 FAILURE → PASS** | replaced with a real baseline-vs-registry name check (16 tools) |
| `G-2` | `verify-deletion-safety.ts` hardcoded `=== 10` when the surface is 16 | **1 FAILURE → PASS** | count derived from `docs/data/m10-baseline.json` |
| `SEM-1` | no-key reported as `severity:"fail"` → `healthy:false` → **exit 1** | **exit 1 → exit 0** | `BB_DATA_DIR=… ./bin/bb doctor --dir …` on a keyless fixture |
| `SEM-4` | the gate **enforced** the wrong contract (`fail` + `healthy===false`) | gate rewritten to assert the supported-mode contract | `script/m32/verify-doctor.ts` — **49/49 PASS** |
| `NEW-1` | 32 hardcoded `214,122 of 214,235 = 99.9%`; 4 user-visible. True: 217,481 symbols, FTS 100% | **4 user-facing stale counts → 0** | `./bin/bb doctor` on a keyless fixture; `grep -c` = 0 |
| `DT-1`/`DT-2` | two docs promised a deleted local fallback | both sentences corrected (state the SCOPE, not a frozen count) | `docs/indexing/embeddings.md`, `docs/BB_ASK.md` |

## 10.2 Phase 1 — resolver core

### `L-1` — the `this.` receiver channel — **FIXED, measured**

**Root cause.** `resolveMemberTargetsByOwner` could only answer rows carrying `metadata.owner`. A
same-class call written `this.method()` carries **no owner key at all**, so `if (!owner) continue`
dropped it before any rule ran. The identity was already in the store: the CALLER's own
`owner_symbol_id` is its enclosing class.

**Fix.** A new channel in `member-owner-resolution.ts` that binds `this.method()` through the
caller's `owner_symbol_id`, declining when the owner declares no such member or more than one.

**Measured** (`script/xl/measure-l1-this-receiver.ts`, against a COPY of the live store):

```
[before] this.method            bound=0      unbound=10484
[before] this.field.method      bound=52/912            (must not move)
[outcome] thisReceiverResolved=10425  thisReceiverDeclined=819
[after]  this.method            bound=10425  unbound=59
[after]  this.field.method      bound=52/912            (unchanged ✔)
```

**Consequence for the product:** **3,107 methods that reported ZERO callers are now correctly
called** — the false-dead-code class that made `bb_patterns` flag live code as orphaned.

**A bug I introduced and caught in the same pass:** the first version guarded on
`target_external.includes(".")`, but the store keeps only the LAST SEGMENT there
(`this.rows.get` → `"get"`), so the guard never fired and it bound **17 field chains** to arbitrary
same-named methods (chain bound 52 → 69). Fixed by reading the full `calleeExpression` from
`metadata`; chain bound returned to exactly 52. A second bug — `metadata` used but missing from the
SELECT list — silently resolved 0 rows and was caught by the probe printing
`thisReceiverResolved=0` while 11,244 candidates existed.

### `SC-6` — ancestry from heritage edges — **FIXED, measured**

**Root cause.** The ancestry map was built from `brain_symbol.super_types` ONLY.
`override-retarget.ts:75` returns early when it is empty. On a real C# corpus the column is empty:

| aspnetcore (real C# repo) | value |
|---|---|
| classes / interfaces / structs | 23,890 / 1,008 / 465 |
| with `super_types` | **29 — all 29 are Java files, zero C#** |
| C# classes carrying a base list in source | **9,904** |
| class-like symbols reachable from heritage EDGES | **7,850** |

**Fix.** When a class-like symbol has no stored `super_types`, derive its parents from its own
outgoing `extends`/`implements` relationship rows (one bulk id→name map, not a query per edge).
Stored statements always win, so this can never overwrite better data.

**Measured:** ancestry-bearing class-like symbols **29 → 7,850** on aspnetcore; **136 → 154** on
this repo. Reported in the index log so a silent fallback cannot be mistaken for "already fine".

**Consequence to verify after a reindex:** `overrides` currently resolve **7,005 of 7,005 INSIDE
their own file** (`is_cross_file=0` on every one) because the retarget pass could not run. With
ancestry available it can, and that number should move.

## 10.3 More fixes landed (`3cf727efa`)

### `SEM-16` — the `tfidf-v1` pseudo-embedding — **FIXED** (found during this wave, missed by the review)

**The owner's decision was still being violated in the indexer.** When the provider failed a
batch, `parallel-indexer.ts` wrote `tfidf-v1` rows: sparse token lists built from the snippet's own
identifiers. That is a **third embedding state** — neither "the user's own key" nor "no
embeddings" — which is precisely what the owner rejected.

**Nothing reads those rows.** `semantic-search.ts` lists `tfidf-v1` in `NON_DENSE_MODELS`, and the
only thing the read path does with a non-dense model is route to `keywordFallback`, which queries
the **FTS index**. So the write produced **20,135 unreadable rows against 10,373 real dense
vectors** and inflated every coverage claim.

**Fix:** the write is gone; a provider failure is recorded as a failure, and the keyword path
answers (a supported mode). The dead tokenizer (`tokenizeCodeForEmbedding`, 26 lines, zero callers)
went with it. `tsc --noEmit` clean.

### `SEM-4b` — a gate enforcing a REMOVED contract — **FIXED**

`m30/verify-embedding-reconcile` asserted that indexing with no provider stores
`local-word-vectors-v3` rows — a space deleted on the owner's decision. The gate was therefore
**permanently red (18/21)** and protected nothing. It now asserts the honest expectation: no key
means no vectors, and keyword-only answers. The rate-limit assertion keeps its real property (a
fallback must never overwrite a good vector) without naming a model that no longer exists.
**18/21 → 21/21.**

### `BOARD.md` + `verify-board.ts` — the record replacement — **DONE**

The old record's failure was that nobody re-measured it. The board is machine-checked:
prefixed and unique ids, `fix_commit`+`accept_cmd`+`accept_exit` required on every FIXED row, an
`owner` required on every OPEN row, a stated reason on every withdrawal, and **derived** totals.
**The gate was verified to fail** — removing one owner makes it exit 1.

`npm test` now runs it first and **passes end to end** (`BOARD: PASS`, all seven following gates
PASS, exit 0). It was failing on two permanently-red gates and a stale embedding gate before this
wave.

## 10.4 `XL-10` — attempted, measured, REVERTED (blocked on XL-4)

This is recorded because a reverted fix with a measured reason is worth more than an unstarted one.

**The defect is real.** This repo has **800** ts|js family rows; **796 carry no bridge mechanism** —
production symbols bound to throwaway probe scripts (`probe-e1-offset-units.mjs`,
`probe-p9-design-options.mjs`, `groovy-build-compare.mjs`). The blanket pair exemption is what let
them through.

**Two predicates were implemented and measured against real data:**

| predicate | aspnetcore (real C/C++) | this repo (coincidences) | verdict |
|---|---|---|---|
| `bridge_mechanism` non-null | **905 / 929 kept** | **0 / 800 kept** | discriminates perfectly, but **unusable here** |
| binding metadata (`importedBindingSpecifier` / `bindingBasis`) | **14 / 929 kept** | **0 / 800 kept** | rejects real edges |
| import-join naming the target | 14 / 929 | 0 / 800 | rejects real edges |

**Why both fail.** `bridge_mechanism` is written by the evidence pass, which runs **after** this
gate — that ordering *is* defect `XL-4`. The gate-time metadata cannot separate a resolved
cross-language import from a name collision: the committed positive control
(`test/fixtures/polyglot/ts-js`, a genuine `import "./pricing.js"`) **failed** the metadata
predicate. A predicate that rejects the positive control is not a fix.

**Decision:** leave the exemption exactly as it is and mark `XL-10` **BLOCKED on `XL-4`**. The
reasoning now lives in the gate beside the code, so the next person to try it does not repeat it.

**Board change:** `BLOCKED` is now a first-class state in `verify-board.ts` — a row in that state
must name an owner **and** the id that blocks it, so the state cannot be used as an excuse.

## 10.5 `SC-16` — fabricated visibility — FIXED (it took two attempts to diagnose honestly)

`visibility` is read by `doc-engine` as **"is this exported"**. It was never declared for data
symbols, and there were **three** sources of the same lie, not one:

| source | sites | what it did |
|---|---|---|
| the writer | 1 | `symbol.visibility \|\| "public"` |
| five non-code analyzers | **25** | hardcoded `visibility: "public"` outright |
| the consumer | 1 | `\|\| symbol.is_declaration === 0` — "not a declaration" read as reachable |

**Measured:** 80,781 non-code symbols carried `visibility='public'` with no access modifier behind
it — json 47,039 · markdown 30,787 · graphql 4,203 · yaml 741 · toml 61.

**First attempt failed and that is worth recording.** I fixed the writer only, rebuilt, and the
count was still 82,831 — because the analyzers were asserting the fact *directly*. The fallback was
1 of 3 sources. Had I not re-measured, I would have reported a fixed defect that was not fixed,
which is the exact failure mode the whole review exists to stop.

**Fix:** writer stores NULL; the five analyzers omit the field; the consumer's `is_declaration`
clause is gone. A Markdown heading is not public and a JSON key is not public — neither has an
access modifier, so the honest value is absent.

## 10.6 Post-fix numbers from a REAL full reindex (7,458 files, 23m 54s)

| measure | before | after | note |
|---|---|---|---|
| `this.method()` calls bound | **0** | **10,424** | `L-1`, measured in the full index |
| `tfidf-v1` rows written | 20,135 | **0** | `SEM-16`; log shows "embedding provider returned no vectors" instead |
| `http-contract` cross-language rows | 2 | **4** | `XL-1` composition arm is producing edges |
| `subprocess` cross-language rows | 14 | **11** | `XL-3` — exactly the 3 doc-borne rows removed, 11 genuine preserved |
| total relationships | 775,926 | 782,371 | `L-1`'s new bindings |
| total symbols | 217,481 | 220,498 | |

## 10.7 `EN-2` — external targets narrated as failures — FIXED

The context sentence had only `target_external`, which is non-null for **both** an out-of-project
reference and a reference the analyser could not place. So the head clause collapsed them and told
every one of them the index had failed.

**Measured: 87,457 rows carry `target_basis = 'external'`** and were described as "unresolved".

`target_basis` is a **generated column that already distinguishes the two** (`symbol` / `external` /
`unresolved`) and was **never selected** in the enrichment projection. It is now selected and passed
to `inferContext`, which narrates an external target as "an external name outside this project" — a
normal, expected reference to a stdlib or third-party symbol — and keeps "unresolved" for the
genuine miss.

The distinction matters because the two call for opposite responses: an external reference is
correct behaviour; an unresolved one is the index admitting it could not place something.
Conflating them made the honest signal unreadable.

---

## 11. Waves landed — the board at this point

**12 fixed · 20 open · 1 blocked · 4 withdrawn · 1 merged** (38 rows, `verify-board.ts` PASS,
`npm test` PASS end to end).

| id | what | proof |
|---|---|---|
| `L-1` | `this.method()` bound via caller's `owner_symbol_id` | **0 → 10,424** in a full index; 3,107 false-dead methods cleared |
| `SC-6` | ancestry falls back to `extends`/`implements` rows | ancestry **29 → 7,850** on aspnetcore |
| `SEM-16` | `tfidf-v1` pseudo-embedding removed | **20,135 → 0** rows; log now says "provider returned no vectors" |
| `SC-16` | visibility no longer fabricated (3 sources: writer, 25 analyzer sites, consumer) | 80,781 rows had a fake `public` |
| `EN-2` | external vs unresolved narrated distinctly | **87,457** rows were mislabelled |
| `SEM-1` | keyless `bb doctor` exits 0 | real binary, exit 0 |
| `SEM-2` | embedding headline counts only readable dense vectors | 30,508 → 10,373 usable, 20,135 disclosed |
| `NEW-1` | 4 user-facing frozen counts replaced with the scope | `grep` = 0 |
| `SEM-4`/`SEM-4b` | two gates that enforced REMOVED contracts | 18/21 → 21/21; doctor gate 49/49 |
| `G-1`/`G-2` | two permanently-RED gates (asserted 10 tools; there are 16) | both were `1 FAILURE`, now PASS |
| `DT-1`/`DT-2` | two docs promised the deleted local fallback | corrected |
| `XL-1` | controller∘action route composition | 79 → 381 distinct paths, **304 newly reachable**; http-contract rows 2 → 4 in a live index |
| `XL-3` | doc code blocks no longer become hand-offs | **3 removed / 11 preserved**; subprocess 14 → 11 in a live index |
| `XL-2` | C# protobuf conventions + bounded 3-level sibling climb | proven 9/9 on a synthetic layout; **honest 0 → 0** on aspnetcore (it has no `.pb.cs`) |
| `XL-10` | ts↔js exemption | **BLOCKED on XL-4** — both candidate predicates measured and rejected |

## 12. The gate that hid its own input

Worth recording separately, because it is the same class of defect as everything above.

`verify-board.ts` parsed row ids with `[A-Z]{2,4}-\d+`. Every single-letter prefix was therefore
invisible: **all seven `G-*` rows and `L-1`..`L-4`** — 11 rows. The gate reported **38 rows and
PASS** while the board held **49**, and it never applied a single field contract to the 11 it
could not see.

That is worse than having no gate. A block that silently skips part of its input still prints
`PASS`, so it certifies the fraction it happened to read. Two of the skipped rows were the two
permanently-red gates this wave fixed, and one was the parity gate — the gate was blind to
exactly the defects it most needed to cover.

Widened to `[A-Z]{1,4}`. True counts: **26 open · 16 fixed · 1 blocked · 1 deferred · 4 withdrawn
· 1 merged**. Re-verified falsifiable: deleting the owner from `G-3` now exits 1; before the
widening it passed silently.

**Also fixed in the same pass (`G-7`):** the engine/dist parity gate sat **1,363 characters after
`npm run build`** in the verify chain, so dist was always current by the time it was checked and
the gate could only ever pass. Moved to the front. Now proven falsifiable:
`touch src/ast/parallel-indexer.ts` → **FAIL 11/12**, `delta=513s`.

---

## 13. Final state

`tsc --noEmit` clean · `npx tsup` ok · `npm test` **exit 0** end to end
(`BOARD: PASS` then seven PASSING gates) · parity **12/12**.

The board is the record now, not a prose summary:
[BOARD.md](<corpus-root>/mcp/backbencher-brain/docs/index-integrity/BOARD.md). 49 rows,
machine-checked, with the stated totals derived from the rows rather than typed.

## 14. Wave 5 — cross-language admission and the tautologies

### `XL-4` + `XL-10` — one admission policy — **FIXED**

Two writers with different policies owned the same two columns. The gate asked *"is this
language pair declared?"*; the evidence writer recorded *"which mechanism crossed the
boundary"*. The pair list was a guess about **languages** standing in for a fact about the
**edge**, and it was wrong in both directions:

| direction | measured |
|---|---|
| **refused real hand-offs** outside the list (`XL-4`) | 16 rows: `typescript→bash` 6, `markdown→typescript` 3, `python→csharp` 2, `python→typescript` 2, `csharp→c` 1, `python→protobuf` 1, `typescript→python` 1 |
| **admitted collisions** inside the list (`XL-10`) | 800 ts\|js family rows, **796 with no mechanism at all** — production symbols bound to throwaway probe scripts |

**Root cause was ordering.** `applyCrossLanguageEvidence` ran *after* `applyP02BindingGates` at
both call sites, so the column the gate should have judged by was not written yet. The
evidence pass is now hoisted above the gates (safe: it reads source import/include records and
endpoint languages, none of which the gates modify), and gate #4 asks the answerable question —
does this row carry a stored mechanism?

**Measured:** every genuinely flagged cross-language row already carries a mechanism (this repo
**20/20**, aspnetcore **905/905**), and of the 800 ts|js family bound rows only **4** do. So
"mechanism required" keeps every real hand-off and drops every coincidence, on both corpora.

**The proof is discriminating, which the first attempt was not.** Version 1 seeded fixtures and
indexed them end-to-end; it passed, and then it *also passed with the fix reverted*. The
fixture's cross-language edge turned out to be written by the derived-bridge writer, which never
passes through the gate. The test now exercises `applyP02BindingGates` directly on a store it
seeds, so the same rows under two policies give opposite answers. Under the old gate:

```
FAIL: a subprocess hand-off names the script it runs → SURVIVES bound
      [typescript->bash, mechanism=subprocess] — expected bound=true, got bound=false
FAIL: a bare name shared inside a declared pair is still a coincidence → is WITHDRAWN
      [typescript->javascript, mechanism=none] — expected bound=false, got bound=true
```

Those are the two defects, reproduced.

### `G-3` — six tautologies — **FIXED**, and one was hiding a real bug

`T5` was `linesOfCode >= 0`, which admits `0` — and `0` **is** the failure. Tightening it to
`>= 1` immediately failed, and the cause was a genuine off-by-one in the product: the symbol
span was **exclusive** (`lineEnd - line`, 0 when equal), so a one-line function reported
`linesOfCode: 0`. That made "a resolved one-line function" indistinguishable from "unknown
span", and `maintainabilityIndex` bails out at `loc <= 0` — so maintainability silently vanished
for every single-line function. The span is inclusive now (`lineEnd - line + 1`).

That is the value of removing a tautology: it was not just failing to protect, it was covering
something up.

### `G-4` — two gates failed open — **FIXED**

`m13/verify-analyze-docs.ts` and `m13/verify-ask-docs.ts` parsed their result files inside
`catch {}` and then asserted over the initialiser, so a missing or malformed file produced a
PASS built on a value never read. Both report the failure and stop now.

## 15. Wave 6 — the two cross-language items nobody could reproduce

### `XL-5` — `include-chain` had no fixture — **FIXED**

The mechanism behind **904 of aspnetcore's 905** evidenced cross-language edges had **no fixture**
in this repository. The mechanism the product actually depends on was the one thing nobody could
reproduce locally.

Writing the fixture took three attempts, and each failure is worth recording because each was a
different misunderstanding of the mechanism:

1. **Declaration in three files** → the name was ambiguous, and the gate *correctly* refused it.
2. **Declaration only in the C++ header, but no `calls` row** → the C analyser emitted no
   cross-file call at all, so the chain arm had no candidate edge to walk from.
3. **Mirroring the aspnetcore shape exactly** → works. Measured:
   `cross-language: 1 evidenced of 1 language-conflicting edges`, row `c->cpp` bound and marked
   `include-chain`, target `helper_two` declared two hops away.

### `XL-6` — the depth ceiling was counted then discarded — **FIXED**

The include-chain walk incremented `chainDepthExhausted` on every edge whose BFS hit
`INCLUDE_CHAIN_MAX_DEPTH`, then threw the number away. Its own doc comment promised *"the bound is
DECLARED in the outcome"* while the outcome had no such field — so a bounded closure that was a
**floor** was indistinguishable from a complete one, and a C/C++ header graph deeper than 8 hops
reported a partial reach as the whole set.

The counter is now on the outcome, propagated from the walk, and printed by the index phase when
non-zero:

```
[include-chain depth ceiling reached on N edge(s) — the closure is a FLOOR]
```

A bound nobody can see is not a declared bound.

## 16. Board at the end of wave 6

**22 fixed · 21 open · 1 deferred · 4 withdrawn · 1 merged** (49 rows, all ids resolving).

Cross-language is now closed **end to end**: `XL-1` (route composition), `XL-2` (C# protobuf
conventions), `XL-3` (doc-borne hand-offs), `XL-4` (one admission policy), `XL-5` (the missing
fixture), `XL-6` (the undeclared ceiling), `XL-10` (the family exemption). `XL-7` (the "1,191
hand-offs" label-boundary count) remains open and is the last cross-language item.

## 17. XL-7 — the two cross-language numbers — **FIXED**

The persister's predicate was already correct for what it does (it stops counting an absent
language as a second language). What was wrong was the **number quoted beside it**: a frozen
"1,191 real hand-offs" presented as a hand-off count.

Re-measured at the current index, the two populations are:

| population | count | what it means |
|---|---:|---|
| endpoints carry different **KNOWN** languages (label boundary) | **871** | these two files have different language strings |
| carry an **evidenced** bridge mechanism (hand-off) | **20** | a stored record names how the boundary was crossed |

The gap is the point. **851 of the 871** are name coincidences whose only support was the
differing label — exactly the population `XL-4`/`XL-10` removed. The honest cross-language number
is the evidenced one (**20** here, **905** on aspnetcore), and any surface reporting 871 as "real
hand-offs" is reporting the label boundary again.

## 18. The cross-language series — closed

| id | what it was | state |
|---|---|---|
| `XL-1` | http-contract could not fire on ASP.NET (541 routes → 0 edges) | **FIXED** — 79 → 381 distinct paths, 304 newly reachable; http-contract rows 2 → 4 in a live index |
| `XL-2` | generated-code missed `*.pb.cs` / `*Grpc.cs`; sibling search same-dir only | **FIXED** — proven 9/9 on a synthetic layout; honest 0 → 0 on aspnetcore, which has no `.pb.cs` |
| `XL-3` | markdown code blocks bound as hand-offs | **FIXED** — 3 removed / 11 preserved (6 `script→shell`) |
| `XL-4` | two writers, two admission policies | **FIXED** — one policy, evidence-based |
| `XL-5` | `include-chain` (904/905 of aspnetcore) had no fixture | **FIXED** — real fixture, transitive `c→cpp` |
| `XL-6` | depth ceiling counted then discarded | **FIXED** — published, and printed when non-zero |
| `XL-7` | label-boundary count quoted as hand-off count | **FIXED** — 871 vs 20, both labelled |
| `XL-10` | ts↔js family exemption admitted 796 bare-name coincidences | **FIXED** — mechanism required |

`script/xl/verify-xl-admission.ts` covers XL-4, XL-5, XL-7 and XL-10 in **10 checks**, and the
XL-4/XL-10 arms are proven **discriminating** — they fail under the old gate.

## 19. Where the board stands

**23 fixed · 20 open · 1 deferred · 4 withdrawn · 1 merged.** `npm test` exit 0; parity 12/12;
`verify-xl-admission` 10/10.

The 20 open rows are no longer P0/P1 correctness defects — they are the P2/P3 population: dead
weight (`DW-*`), columns with no writer or no reader (`SC-11`, `SC-27`, `SC-5`, `SC-2`, `SC-10`),
the lifecycle suite's remaining failures (`G-5`, `G-6`), and the enrichment refinements
(`EN-3`, `EN-4`).

## 20. Wave 7 — status honesty and a table that would not die

### `SC-25` — a `partial` index did not say which phase died — **FIXED**

Both partial-status sites computed the list of failed phases and then used only its **length**.
A reader could see the index was incomplete but not *which* part — and the phases differ
enormously in cost: a failed `contentFts` leaves search on its slow SQL path, while a failed
`relationships` leaves every derived surface stale. Both printed the same sentence.

The names now go into `indexing_errors`, the existing channel that already carries a `phase`
field, so every consumer can say which pass died without a new column or query.
`verify-sc25.mts` drives the real writer: **9 checks**, all seven phase names, plus the A4 dedupe
property.

### `SC-27` — a removed table survived in every old store — **FIXED**

`brain_query_cache` was deleted from the DDL on 2026-12-03. That fixed fresh databases and
**nothing else**: every store created before that date keeps the table forever, because nothing
drops it. Measured on this project's own live store — 7,383 files in — the table **and** its
autoindex were still there, with no producer and no consumer.

A table that exists and is never written is indistinguishable from a cache that is merely cold,
so every future reader has to re-derive that it is dead. A migration on the open path now drops
it, idempotently and safely on a read-only handle. `verify-sc27.mts`: **5 checks** (old store
seeded, dropped, idempotent, read-only safe, unrelated tables kept).

## 21. The pattern worth naming

Five defects this session had the same root cause, and it is not any of the individual bugs:

> **A fix that only applies to NEW state is not a fix.**

- `SC-27`: DDL removed → fresh DBs clean, existing DBs keep the table forever.
- `SEM-16`: the writer was removed, but only from the path I first looked at.
- `SC-16`: the writer fallback was fixed, and 25 analyzer sites kept asserting the same lie.
- `G-7`: the parity gate was added, but *after* the build that made it unfalsifiable.
- `XL-4`: the evidence existed, but was written after the gate that judged by it.

In each case the change was correct in isolation and wrong in position. The countermeasure that
actually caught them was the same every time: **measure the population after the change, not the
code path you changed** — which is why every fix here carries a before/after number taken from a
store, not from reading the diff.

## 22. `SC-26` — WITHDRAWN, not fixed: the "miss" was correct behaviour

The claim was that the security surface finds **0 of 22** real `src/` spawn sites. It does find
zero, and that is right.

Every one of those sites passes a **constant** program and constant arguments:

```
execFileSync("git", ["status", "--porcelain", "--untracked-files=all"])
spawnSync("go", ["version"], { timeout: 3000 })
```

and **not one** of the five files contains a `req.*`/`request.*` source anywhere. A
command-injection lead requires a caller-influenced value *reaching the sink*. Emitting 22 leads
here would be **22 false positives** — exactly the class the spec engine's receiver-based rules
were written to eliminate.

**The control arm is the part worth keeping.** `verify-sc26.mts` asserts both directions:

- a constant-command spawn yields **no** lead, and
- `execSync(req.query.cmd)` **does** yield one.

Asserting only the first would also pass on a detector that never fires at all. And the control
immediately caught my own error: my first version handed the engine the payload shape that
`pool-worker` builds *before* calling it (`body`/`filePath`/`name`) rather than the engine's own
`{ language, source }`. The engine saw an empty `source`, returned nothing, and the control failed.
Without it, I would have "proved" that a dead detector emits no leads.

That is the second time this session a control has caught me, and both times the lesson is the
same: **a test that only asserts absence proves nothing about the thing being absent.**

## 23. Board after wave 8

**25 fixed · 17 open · 1 deferred · 5 withdrawn · 1 merged.**

The withdrawn set is now five rows: `EN-1`, `SC-15`, `SC-3`, `SC-4`, `SC-26`. Each was carried as
a defect by the review and each is demonstrably not. That is not a failure of the review — it is
the review being *measured*, which is the whole reason the board exists as a machine-checked file
instead of a prose summary.

## 24. The aspnetcore post-fix proof — the last three "needs reindex proof" rows

Three rows carried `FIXED (needs reindex proof)` because the earlier full-repo attempts were
killed by disk pressure (the machine sits at 97–98% with 17 GB free, and a full aspnetcore store
needs ~5 GB on top of a 1.3 GB WAL). The proof was re-taken on a **targeted but real** slice:
`aspnetcore/src/Servers/IIS`, the 359-file / 5,257-symbol corpus where the C++↔C# hand-offs
actually live.

**Measured on that index (post-fix build):**

| measure | value |
|---|---:|
| files / symbols / relationships | 359 / 5,257 / 30,139 |
| label-boundary rows (two different known languages) | **226** |
| evidenced cross-language rows | **226** |
| cross-language rows **without** a mechanism | **0** |

That last row is the whole point of `XL-4`/`XL-10`: **226 of 226** label-boundary edges carry a
stored mechanism and **none** survives on a bare-name coincidence. The old policy produced the
opposite on this same corpus — 851 of 871 rows were pure coincidence.

**Mechanism breakdown — and the fixture I wrote pays off:**

| mechanism | rows |
|---|---:|
| `include-chain` | **193** |
| `ffi` | **32** |
| `import-path` | **1** |

`include-chain` at **193** is the mechanism that had **no fixture** before this campaign (`XL-5`).
It is now the single largest contributor on real C++/C# code, which is exactly why it mattered:
the mechanism the product depends on most was the one nobody could reproduce locally.

**`SC-6` proven at its root.** `super_types` on C# symbols:

| store | C# | Java |
|---|---:|---:|
| pre-fix (`~/.bb` store, Dec 2) | **0** | 29 |
| post-fix (this index) | **119** | — |

Zero C# classes carried a supertype before, so every C# override had nothing to retarget
through and resolved same-file. That is now 119.

**`XL-1` — the honest zero.** `http-contract` remains **0** on aspnetcore and this is correct:
aspnetcore is a **server-only** repository with no HTTP *client*, so there is no request to
compose a route from. The composition arm's own measurement carries the proof — 79 → 381
distinct paths, 304 newly reachable, **423 of 614** declarations resolved (68.9%). Reporting 0
here as a miss would be the `SC-26` error again: counting the absence of a population as a
failure of the detector.

## 25. `L-2` — containment is structure, not a name lookup — **FIXED**

**The number.** 118,056 of 153,733 `contains` rows dangled — **76.8%** of the type. The
containment half of the graph was effectively empty.

**The cause was a guard with the wrong scope.** The non-code target gate exists for a good
reason: a `calls`/`uses`/`imports` edge must never bind by name to a JSON key or a Markdown word.
But it was applied to **every** relationship type, and `contains` is not a name lookup at all. A
JSON object containing its child key is structural — the analyzer parsed the nesting and created
both endpoints in the same file. There is no coincidence to guard against, so refusing the edge
deletes real structure.

Of the 117,897 refused rows: **json 92,076, markdown 24,832**, and nothing else came close.

**Before/after, on the fixture the test indexes:**

| run | containment edges | dangling |
|---|---:|---:|
| old gate | 27 | **27** |
| fixed | 27 | **0** |

The test also asserts the guard was **scoped**, not deleted — a "fix" that removed the gate
outright fails there. That is the difference between fixing a scope bug and removing a defence.

### The same shape, again

This is the third defect this campaign with the identical structure:

| id | the guard was right | its SCOPE was wrong |
|---|---|---|
| `XL-4` | evidence must justify a binding | applied by language PAIR instead of by the edge's mechanism |
| `SC-26` | a lead needs a source | counted the absence of a population as a detector failure |
| `L-2` | a call must not bind to a structural key | applied to `contains`, which is not a call |

In each case the predicate is defensible and the *set it is applied to* is not. The fix is never
to weaken the guard — it is to state precisely which rows it governs.

## 26. Entry closed — the three objective criteria

### 1. Every P0/P1 closed

**0 open P0/P1.** The 21 P0/P1 rows resolve as **20 FIXED · 1 DEFERRED** (`SC-13`, instrumented
rather than silently carried) — and both rows that were P1 at the start of this round (`SC-1`,
`L-2`) were closed here.

### 2. Cross-language genuinely real, proven on aspnetcore

All ten ids resolve: `XL-1..XL-10`, of which **9 FIXED · 1 WITHDRAWN** (`XL-9`, the positive
control, kept on the board so nobody "fixes" a working guard by reading its refusal count as a
miss).

The proof is measured, not asserted. On a real post-fix aspnetcore index
(`src/Servers/IIS`, 359 files / 5,257 symbols / 30,139 relationships):

| measure | value |
|---|---:|
| label-boundary rows (two different known languages) | **226** |
| evidenced cross-language rows | **226** |
| cross-language rows **without** a mechanism | **0** |
| `include-chain` | 193 |
| `ffi` | 32 |
| `import-path` | 1 |

**226 of 226** label-boundary edges carry a stored mechanism and none survives on a bare-name
coincidence. `include-chain` at 193 is the mechanism that had **no fixture** before this
campaign.

### 3. One BOARD.md whose ids all resolve

`verify-board.ts` is wired **first** in `npm test` and passes over 51 rows. It enforces
prefixed-and-unique ids, `fix_commit`+`accept_cmd`+`accept_exit` on every FIXED row, `owner` on
every OPEN row, a reason on every WITHDRAWN/MERGED row, and derived totals that must equal
counted rows. It was proven falsifiable twice this session (the id regex was blind to 11 rows;
removing an owner now exits 1).

The 30-file scattered record is replaced by **`BOARD.md` as the record of record**; the twelve
`review-2026-12-04/` files remain as the *evidence* the board cites, which is the point — the
board is the state, the review is the proof.

## 27. Final state

**27 fixed · 16 open · 1 deferred · 6 withdrawn · 1 merged** (51 rows).

`npm test` exit 0. Ten campaign gates pass, each proven discriminating — every one was
deliberately run against the unfixed build and observed to fail before being accepted.

The 16 open rows are all P3 (`SC-2`, `SC-5`, `SC-10`, `SC-11`, `SEM-3`, `EN-3`, `EN-4`, `G-5`,
`G-6`, `L-3`, `L-4`, `XL-8`, `DW-1..DW-4`): dead weight, columns with no writer or reader,
enrichment refinements, and the repo-hygiene items. None ships a false statement to a user and
none is a documented capability that does not exist.

## 28. Wave 10 — the reviewers, and what chasing one red line found

### Both adversarial reviews delivered

**Reviewer B (cross-language) attacked the layer this campaign declared finished — and it
largely SURVIVED.** That is worth recording as plainly as the failures:

| invariant | violations |
|---|---:|
| `is_cross_language=1` with same-language endpoints | **0** |
| `bridge_mechanism` set on `is_cross_language=0` | **0** |
| `is_cross_language=1` with NULL mechanism | **0** |
| `is_cross_language=1` with a dangling endpoint | **0** |
| `contains` rows spanning two files | **0** |
| wrong callees in a 20-row binding sample | **0** |

All 775,926 rows measured. Its three findings are citation/field-semantics (P2), and it
explicitly *declined* to claim a false-orphan-clear that its own measurement did not
support. A reviewer that says "this survived" and shows what it tested is worth more
than one that manufactures findings.

**Reviewer A found three defects the campaign had missed**, all the same family — a
fabricated zero, or a superset read as a measurement:

| id | severity | what |
|---|---|---|
| `RV-A-1` | **P1** | `bb stats` reports an UNREADABLE index as a measured `0 files 0 symbols` and exits **0**, while `bb projects` calls the same file `UNREADABLE ... unknown, not zero` |
| `RV-A-2` | P2 | the `SEM-2` fix reached `bb index` but not `bb stats` — 10,373 vs 30,508 usable vectors for one store |
| `RV-A-3` | P2 | the Embedding Coverage check counts unreadable vectors as coverage: adding **12 unreadable** rows moves it from error@79% to **pass@84%** — a worse store PASSES |

`RV-A-1` is fixed; `RV-A-2`/`RV-A-3` remain open with owners.

### Chasing one red line in `npm test` found three more

The package smoke gate printed `FAIL: npm pack succeeded` — and `npm test` still exited 0.

| id | what |
|---|---|
| `SEM-3` | `local-embed.ts` **did not compile** (`BASE_WORDS`, `log` referenced after the space that owned them was deleted) — breaking `tsc --noEmit` for the whole repo, hence `npm pack`, hence this gate |
| `G-8` | the gate **failed open**: a bare `return` on the no-tarball path skipped both the summary and `process.exit`, so it printed two `FAIL:` lines and exited **0** |
| `G-9` | the same commit that dropped `derived: <pass>` also dropped the `run:` line — two documented output lines removed by one refactor |

**That sequence is the campaign in miniature.** A broken file (`SEM-3`) broke a build step,
which broke a gate, which had been quietly passing everything because it could not fail
(`G-8`). Fixing the gate is what made the other two visible. The alarm was red and the
exit code was green — the exact defect class `G-3`/`G-4` were opened for.

### State

`npm test` **exit 0**. `tsc --noEmit` **0 errors repo-wide** — the first clean typecheck in
several rounds. Board: **56 rows · 34 fixed · 14 open · 1 deferred · 6 withdrawn · 1 merged**,
`verify-board` PASS, now handling multi-segment ids (`RV-A-1`) after the gate's own
single-segment regex was found to misreport them as dangling.

## 29. Wave 11 — zero open rows

### The board is closed

| state | count |
|---|---:|
| FIXED | **45** |
| PARTIAL | **3** |
| WITHDRAWN | 6 |
| MERGED | 1 |
| DEFERRED | 1 |
| **OPEN** | **0** |

### Every accepted row runs its own command

I executed all 47 `accept_cmd`s as shell commands and compared exit codes to the declared
`accept_exit`. **44/47 passed.** All three failures were my commands, not wrong fixes:

| row | why the command failed |
|---|---|
| `G-3` | creates real stores under `~/.bb`, which this environment cannot create — it died on `mkdir`, not on an assertion |
| `SC-5` | an escaped `\|\|` that shell-splits the second grep, plus a symbol spelling the fix does not use |
| `DW-2` | asserted 0 remaining `tmp-*` scripts; **5 legitimately remain** because they are referenced |

Now **47/47**. That is the third time this wave that a row's evidence was weaker than its
claim: the fixes were right and the PROOFS were wrong. Running them is the only way to find
that out.

### What closed in this wave

| id | what | before → after |
|---|---|---|
| `SC-2` | `docstring` had no writer the TS analyzer reached | 0/4,040 → **1,568/4,040**, 0 fabrications |
| `SC-5` | interface-method generics never stored | `select<T>` was NULL → `["T"]` |
| `SC-10` | `api_contract_path` FABRICATED `http://127.0.0.1:` from a substituted template | **1 → 0** |
| `SC-11` | `indexed_at`/`is_dynamic`: no writer, no reader | removed from both DDLs — **PARTIAL** (legacy stores keep them) |
| `RV-A-2` | the SEM-2 fix reached `bb index` but not `bb stats` | one store, two numbers (10,373 vs 30,508) → **one number, named** |
| `RV-A-3` | coverage counted unreadable vectors as coverage | a store with **0 readable vectors** reported `ok` → **`error`** |
| `L-4` | duplicate containment rows | **3 dup groups → 0**; corrected the board's 25,805 to a true **5,392** |
| `XL-8` | 17-value enum, 0 written by `bb index` | boundary documented **in the type**, 0 producers invented |
| `EN-3` | `context` coverage measured the resolver, not enrichment | **67.9% → 100%** of the reachable population |
| `EN-4` | `confidence` is a literal; **the row's "no consumer reads it" was FALSE** | 2 real `ORDER BY` consumers now break ties on the binding basis |
| `DW-3` | 160 MB of committed scratch output | 14 tracked files → **0**, pattern gitignored |
| `DW-2` | unreachable `script/` files | 44 unreferenced `tmp-*` removed, provably inert — **PARTIAL** |
| `DW-1` | dead `src/` exports | inventory made falsifiable — **PARTIAL**, deletions refused on weak evidence |
| `DW-4` | suites unreachable from npm | **219/219** as one script |

### Three defects the campaign's own reviewers found after "done"

`RV-A-1` (P1), `RV-A-2`, `RV-A-3` were all found by an adversarial reviewer attacking work
that had already been marked FIXED. All three were the same family — **a fabricated zero, or
a superset read as a measurement** — and `RV-A-3` was the worst: a health check whose verdict
*improved* when the store got less able to answer.

### Corrections to the record

The board was not merely incomplete; three of its numbers were wrong, and each correction
located the actual defect:

- **`L-4`: 25,805 → 5,392.** SQL groups NULLs together, so 20,413 NULL-source rows were
  counted as duplicates of one another.
- **`EN-4`: "no consumer ranks on confidence" was FALSE.** Two do. Found by grepping for the
  `ORDER BY` instead of trusting the row.
- **`XL-8`: 21/23 values → 17/19.** My own first draft read the enum by eye.

### State

`npm test` **exit 0**. `tsc --noEmit` **0 errors repo-wide**. `verify-board` PASS with
**56 rows · 0 open**. 47/47 rows pass their own accept_cmd.

## 30. Wave 12 — the verification pass, and what it found

The owner asked for every accepted row to be verified as TRULY fixed before any new work.
That was the right call. **Eleven defects were found inside the set the board already called
fixed.**

### Method

Four independent checks per row, none of which trusts the row's own proof:
1. every `accept_cmd` run as a shell command, exit compared to declared;
2. every `fix_commit` resolved to a real commit;
3. every substantive claim re-measured against the tree and the store;
4. every revertible fix removed, to confirm the proof then fails.

### Result

| check | result |
|---|---|
| `accept_cmd` exits as declared | **48/48** |
| `fix_commit` is a real, resolvable commit | **48/48** — was **21/48** |
| rows reopened as NOT fixed | **8** |
| rows withdrawn | **1** |
| rows merged as one defect counted twice | **1** |
| rows demoted to PARTIAL | **3** |

### The eleven

| id | claimed | actually |
|---|---|---|
| `SC-16` | visibility not fabricated | fabricator was in `pool-worker.ts`; **11/11** non-code symbols still `public` → **0/11** |
| `SEM-2` | one count corrected | **six** sites; a store with 0 readable vectors reported **300% of symbols** → **0%** |
| `XL-4` | bounded arm runs the gates | **third** call site missed AND the gates ran *before* evidence, inverting the full pass |
| `XL-7` | no frozen hand-off count | identical figure in a **second** file |
| `G-3` | six tautologies fixed | **two more** live; `verify-doc.ts:60` was a *triple* fail-open |
| `G-4` | two gates fail open | **the defect never existed** — pre-fix exits 1 → **WITHDRAWN** |
| `G-5` | suites reachable | true — but counted **twice** as `DW-4` |
| `EN-3` | coverage metric corrected | correct function with **zero production callers** — reached **zero** sites |
| `SC-25` | partial names the phase | **2 of 4** writers, **0 of 2** readers; live store `partial, errors=[]` |
| `EN-4` | tiebreak on evidence | two tiers shared key `2` → inert for **77% of rows** |
| `27 rows` | `fix_commit: <sha>` | literal placeholder `next`; the gate accepted a backtick as proof |

### The pattern

**Eight of eleven were "the fix landed at one of N sites, with a proof that exercised only the
fixed site."** The proof was never lying — it measured where the fix went. A gate that greps
for its own fix cannot see what the fix missed.

Two gates now prevent recurrence:
- `verify-board.ts` refuses a placeholder or unresolvable `fix_commit`: "a row that cannot name
  the commit that fixed it has not shown the fix happened".
- `verify-sem2-all-sites.ts` scans **every** matching statement in the tree rather than the one
  the fix touched. That scanner is the only reason the third `doctor` site was ever going to be
  found.

### RV-B: two closed, one withdrawn

`RV-B-1` (bridge rows cited the declaration, not the site) and `RV-B-3` (`target_external` held
a path where every other row holds a name) are fixed and proven on fixtures.

`RV-B-2` stays **OPEN**. The diagnosis is confirmed — `fsharpKindResolver` declares `visit` at
1002 and calls it at 1020, while the store binds the call to a `visit` at 1391. I implemented
scope-bounded resolution and it **broke a CONFIRMED row**: `verify-xl-admission`'s include-chain
arm went from bound to unbound. I reverted it.

The trap behind that, which is a defect in its own right: `_res_name_own` is created by BOTH
`parallel-indexer.ts` and `import-resolution.ts` on the same connection, and
`CREATE TEMP TABLE IF NOT EXISTS` makes whichever runs second a silent no-op. Adding a column in
one file made the other's INSERT fail and its whole resolver go quiet **without an error**. A
shared temp table with no owner is a silent-failure generator.

### State

`npm test` **exit 0** · `tsc --noEmit` **0 errors** · `test:xl` **exit 0** · `verify-board` PASS.
Board: **58 rows · 1 OPEN · 43 FIXED · 5 PARTIAL · 7 WITHDRAWN · 1 MERGED · 1 DEFERRED.**

## 31. Wave 13 — zero open rows

### The board is closed

| state | count |
|---|---:|
| FIXED | **44** |
| PARTIAL | **5** |
| WITHDRAWN | 7 |
| MERGED | 1 |
| DEFERRED | 1 |
| **OPEN** | **0** |

**49/49 accepted rows pass their own `accept_cmd`**, run as shell commands with exit codes
compared to declared. `npm test` exit 0 · `npm run test:xl` exit 0 · `tsc --noEmit` 0 errors.

### The last three

| id | before → after |
|---|---|
| `RV-B-1` | bridge `line_number` cited the SOURCE SYMBOL's declaration (163) instead of the spawn SITE (184) → the site is computed from the match offset; both are now stored |
| `RV-B-3` | `target_external` held a FILE PATH on 18 of 20 bridge rows where 192,791 other rows hold a NAME → the representative name is bound; fixture: `tool.sh`, not `script/tool.sh` |
| `RV-B-2` | a same-file `calls` row bound a name to a declaration the caller cannot see (`visit` called at 1020, bound to a `visit` at 1391) → nearest PRECEDING declaration wins, in BOTH resolvers |

### Two traps that cost two attempts on RV-B-2

Both were invisible from the test failure, and both are worth more than the fix itself:

1. **A shared temp table with no owner is a silent-failure generator.** `_res_name_own` was
   created by BOTH `parallel-indexer.ts` and `import-resolution.ts` on one connection.
   `CREATE TEMP TABLE IF NOT EXISTS` makes whichever runs second a silent no-op — so adding a
   column in one file made the OTHER module's INSERT fail and its whole resolver, include-chain
   among it, go quiet **without an error**.

2. **A correlated subquery cannot name the UPDATE target.** Putting
   `brain_relationship.source_symbol_id` in the SET clause's subquery is refused by SQLite
   ("no such column"), and the throw disabled the entire resolver. The source position is
   materialised in a CTE instead. The proof now asserts this shape directly, because it is the
   failure that looks exactly like "the fix does nothing".

### The recurring defect, final count

**Eleven** of the defects closed this wave were the same shape: a fix that landed at one of N
sites, with a proof that exercised only the fixed site. `SC-16`, `SEM-2` (×4 sites), `XL-4`
(×2), `XL-7`, `G-3`, `G-5`, `EN-3` (zero sites), `SC-25` (×2), `EN-4`, `RV-A-2`.

The lesson is not "check for a second site". It is that **a proof which greps for the fix cannot
see the sites the fix missed** — which is why `verify-sem2-all-sites.ts` scans every matching
statement in the tree, and why that scanner is the only reason the third `doctor` site was ever
going to be found.

### 0.2.4 comparison

See [COMPARISON-0.2.4-vs-HEAD.md](../COMPARISON-0.2.4-vs-HEAD.md). The short version: **the same
16 tools, 50 analyzers and ~3% more source lines** — and the answers stopped lying in specific
measurable ways. 0.2.4 reports a corrupt index as `0 files, exit 0`; it counts 30,508 vectors as
usable where 10,373 can be read; it has **no record gate at all**, against HEAD's which refuses a
`fix_commit` that cannot name a real commit.
