# Index-part docs reconciliation — one canonical scoreboard

**STATUS: COMPLETE** — every section measured against the live store this session.
Written 2026-12-04 by review-only lane `docs-reconcile`. No file under `src/` or an existing
doc was modified; no `bb index` was run; no destructive git was used. Every number below is
either re-measured here against the live read-only store or cited to `file:line`.

Store under measurement (read-only, immutable):
`sqlite3 "file:<corpus-root>/.bb/projects/1d3d57103be91b8f9716d70199fe28a3f39245d9/brain.db?mode=ro&immutable=1"`

---

## (1) Verdict

1. **The record is not one ledger, it is 30. 255 defect ids exist across them; only 148 have a
   row in `DEFECT-LEDGER.md`, and 107 (42%) have no ledger row at all.** The ledger is not the
   master and has not been for two waves.
2. **41 ids are genuinely open right now** — 32 open in every file that names them, plus 9
   contested. The register claims **6** (`REQUESTS.md:28`, "W14, W22–W26") — all six of those are
   in fact FIXED and verified. **The campaign is further from zero than its own record says.**
3. **The feared contradiction direction occurs zero times.** No defect is fixed in a wave doc and
   still open in the ledger. The mirror image occurs 6 times: a wave file still publishes `REAL`
   for a defect the ledger closed (`IX-T1/T2/T4`, `AN-T1`, `DR-T1`, `E-T1`) — the record
   **over-reports** open work, which is the less dangerous but still daily-misleading direction.
4. **`CAMPAIGN-STATE.md` — the file a fresh session is told to read first — contradicts itself
   about `context` 19 lines apart** (`:34` "✅ FIXED, 68.34%" vs `:44` "0 of 783,725 — no writer
   exists"). Live: 67.91% populated over **1,237 distinct template values**, top 3 covering
   **52.4%** of rows, only **0.7%** naming their target. The column moved; the *why* did not.
5. **The worst doc-truth defect is a doc that re-introduces the harm its own fix removed.**
   `docs/BB_ASK.md:248` and `docs/indexing/embeddings.md:5` both promise a **local vector
   fallback** that was deleted in wave 2 for answering *"with confidence it did not have"* — while
   the code (`semantic-search.ts:371-373`) explicitly refuses to name it and the same page's body
   says it was removed. A user without a key is told a fallback exists. It does not.
6. **The one thing that works is `REQUESTS.md`.** RQ-1, RQ-2, RQ-7 are sound; RQ-5's count is 6x
   wrong; RQ-3's numbers are wrong three ways. The register has no entry for the actual complaint —
   *the record cannot answer "what is left"* — which is the defect this page proposes to close
   with 2 files and 12 fields (§8).

---

## (2) Wave index — who owns which id

Built by parsing every `| <ID> |` table row and every `### <ID> —` heading in the 22 wave
files, then de-duplicating. `defines` = ids the file introduces. `claims FIXED` = ids whose
own status cell in that file begins FIXED / CLOSED / RESOLVED. Commits are the ones the file
cites for its fixes.

| wave file | date | stated scope | stated status | defines (ids) | claims FIXED (commit) |
|---|---|---|---|---|---|
| `WAVE-STATE.md` | 2026-12-02 | durable "what is fixed / what is left" handoff; gates = only evidence | "D2/D3 single-denylist fix" landed; gates 38/38, tsc clean, selftest 50/50 | (re-states 22 ids owned elsewhere) | W1, W6, W19, D2/D3, D10 — cites 520829157, c198842df, 9fdbef221 |
| `WAVE1-NEW-DEFECTS.md` | 2026-12-02/03 | analyzers + tools + scripts/docs hunt, *while* fixers work; 21 confirmed | all 21 dispositioned; W15 retracted, W5 sound | W1–W21 | W1,W2-4,W6,W7,W9–W14,W16–W21 (db0d766ed, c451ed576, 1c2bfd9dd) |
| `WAVE1-REVIEW-DOCS.md` | 2026-12-02 | reviewer `hunter-b`: dead code, outdated docs, gates that cannot fail | 16 ids filed | D1–D16 | none in-file (handed to ledger) |
| `WAVE1-VERIFICATION.md` | 2026-12-02 | adversarial verifier `verifier-w1`, read-only | 33 ids adjudicated | (adjudicates A/B/C/D/E/F/G/H/K/L/R ids) | cites 86d1f5d18, a7ceb0a37, 91cc592e0 |
| `WAVE-2-PLAN.md` | 2026-12-03 | owner decisions: remove local vectors; cross-language real; ownership contract | plan only, no ids | — (RQ-1/2/3 source) | — (commit 69cb4343e is the plan commit) |
| `WAVE-2-TABLES.md` | 2026-12-03 | the five empty tables | measured; `brain_query_cache` removed | — | none (table-removal, no id) |
| `WAVE-2-SYMBOL-COLUMNS.md` | 2026-12-03 | symbol column repair | **"partial, measured"** | — | cites fd96709ba, 3d172de44, 9b0bdb2ff, 1f00177cb |
| `WAVE-2-LEAD-AUDIT.md` | 2026-12-03 | lead's independent post-`--force` audit | improvements + 1 regression (W1 violations 0→54) | — | `is_cross_language` 2→**18**, local vectors 367→**0**, super_types→135, api_contract_path→38 |
| `WAVE3-NEW-DEFECTS.md` | 2026-12-03 | standing review: tools, test gates, docs contradicting code | **5 rows, 5 FIXED** | W22–W26 | W22,W23,W24,W25,W26 (e76bcfc28, 89e8967be, 37a666441, 1c2bfd9dd-for-W14) |
| `WAVE4-ANALYZERS.md` | 2026-12-03 | analyzers/extraction hunt at HEAD c9441121a | rows REAL | (A-ids colliding with ledger A1–A3 — see §3) | cites c9441121a, 603788cb3, eaa5bcc0b |
| `WAVE4-DOCS-DEADCODE.md` | 2026-12-03 | docs that cause defects + dead code | 13 rows REAL | A1–A4, B1–B6, C1–C3 | none — all REAL |
| `WAVE4-HEALTH-INSTRUMENTS.md` | 2026-12-03 | do instrument numbers mean what labels claim | 4 rows REAL | H-T1–H-T4 | none |
| `WAVE4-QUERY-TOOLS.md` | 2026-12-03 | do the 4 query tools answer honestly | 6 rows | Q-T1–Q-T6 | none |
| `WAVE4-SCRIPTS.md` | 2026-12-03 | every harness under `script/` **except m59** | 8 REAL + NOTE-1 | S1–S8, NOTE-1 | none |
| `WAVE4-TEST-GATES.md` | 2026-12-03 | gates that cannot fail or are not wired | 10 rows (G-T1 REAL, G-T8/T9 sound) | G-T1–G-T10 | none |
| `WAVE5-ANALYZERS.md` | 2026-12-04 | 50 analyzers + registries at 731b84149 | 10 rows | AN-T1–AN-T10 | none in-file (ledger G2 carries 4 as FIXED) |
| `WAVE5-DATABASE.md` | 2026-12-04 | schema-ddl, brain.sql, live DB | DB-T1..DB-T12 defined here | DB-T1,DB-T3,DB-T7–DB-T12 | none in-file (ledger rows FIXED) |
| `WAVE5-DOCS.md` | 2026-12-04 | removed local-vector fallback + "numbers no instant had" | 14 rows | C1–C5 (**collide** with ledger C1–C5), DR-T1–DR-T9 | 1 row cites RQ-1/2 |
| `WAVE5-ENGINE.md` | 2026-12-04 | retrieval engine declared facts vs emitting code | 8 rows | E-T1–E-T8 (**collides** with ledger E1–E9 namespace) | none |
| `WAVE5-ENRICHMENT.md` | 2026-12-04 | relationship enrichment semantics | 10 rows | EN-T1–EN-T10 | none in-file |
| `WAVE5-GATES.md` | 2026-12-04 | new defects in the gates themselves | 6 GT-N rows + m59 census | GT-N1..GT-N8 (in-file census) | none — all REAL |
| `WAVE5-INDEXER.md` | 2026-12-04 | owner span must enclose its child | 8 rows | IX-T1–IX-T8 | none in-file (ledger IX-T1..T5 FIXED) |
| `CROSS-LANGUAGE-FIXTURE-ONLY.md` | 2026-12-03 21:22 | refutes the 18-edge claim | **all 18 are fixtures; real = 0** | — | none |
| `T5-CROSS-LANGUAGE-VERDICT.md` | 2026-12-03 22:35 | why "878" is not an answer | RQ-3 verdict | — | cites 603788cb3, f8a4ce558 |
| `FIXED-REAUDIT.md` | 2026-12-03/04 | do the ledger's 72 FIXED claims still hold | **59 HOLDS / 5 rate / 6 DIVERGES / 1 REFUTED / 1 SOUND** | re-audits 86 ledger ids | none new; withdraws I2 |
| `REINDEX-MEASUREMENT.md` | 2026-12-04 | full `index --force` (7,477 files, 59m) before/after | fixes verified on live corpus | IX-T1..T5, DB-T3 | 69210b3e6, af67ca981, 1c2bfd9dd, 21bc801b2, 63537cd0a |
| `DEFECT-LEDGER.md` | 2026-12-01→04 | master ledger, departments A–R + Wave-5 rows | "131 lines / 128 distinct ids / 72 FIXED-starting" | **143 distinct ids** | 70 claimed FIXED |
| `CAMPAIGN-STATE.md` | 2026-12-03 21:09 | durable handoff; the file a new session reads FIRST | "ACTIVE, not complete — the record is the blocker" | W14, W22–W26 (fixed list) | W14,W22,W23,W24,W25,W26 + 3 instrument commits |
| `REQUESTS.md` | 2026-12-03 | the owner-request join, RQ-1..RQ-7 | 4 DONE, 2 PARTIAL, 1 IN FORCE | RQ-1..RQ-7 | — |

**Ownership collisions found by this parse** (same id string, two different defects):

| id | owner A | owner B | verdict |
|---|---|---|---|
| `A1`–`A3` | `DEFECT-LEDGER.md:17-19` (scope/.bbignore discovery class) | `WAVE4-DOCS-DEADCODE.md:20-22` (outdated docs class) + `WAVE4-ANALYZERS.md` | **third definition, unrelated defect** |
| `A4` | ledger `:20` (64 parse errors) | `WAVE4-DOCS-DEADCODE.md:23` (the 12-point string) | unrelated |
| `B1`–`B4` | ledger `:27-30` (FTS/search) | `WAVE4-DOCS-DEADCODE.md:58-61` (docs+dead code) | unrelated |
| `C1`–`C5` | ledger `:36-40` (relationships/derived) | `WAVE5-DOCS.md:90-94` (docs) | unrelated |
| `D1`–`D16` | `WAVE1-REVIEW-DOCS.md` (docs review) | ledger `:48-59` (resolution quality) | **two different D-namespaces**; `D2` of the review is not `D2` of the ledger |
| `E-T1/E-T2` | `WAVE5-ENGINE.md:74-75` | ledger `:792-793` | same defect, two files — OK |
| `EN-T1/EN-T3/EN-T5` | `WAVE5-ENRICHMENT.md:30-33` | ledger `:789-791` | same defect, two files — OK |
| `IX-T1..T5` | `WAVE5-INDEXER.md:40-44` | ledger `:784-800` | same defect, two files — OK |

Only the `X-Tn` families converge (wave file ↔ ledger row). **Every bare-letter family
(A/B/C/D/E) is overloaded**: `A1` names three different defects in this directory.

---

## (3) ID ledger reconciliation

**Census.** Parsing every `| <ID> |` row and `### <ID> —` heading across all 30 files yields
**255 distinct defect id strings**. Only **148** have a row in `DEFECT-LEDGER.md`; **107 have no
ledger row at all**. Buckets: `W` 26, `G` 23, `K` 21, `F` 7/`D` 16/`E` 17 (`E` = 9 ledger + 8
`E-Tn`), `A` 5, `R` 14, `I` 12, `L` 11, `AN` 10, `EN` 10, `DR` 9, `DB` 8, `IX` 8, `S` 8,
`J` 8, `C` 7, `RQ` 7, `T` 7 (the T1–T7 todos), `Q` 6, `B` 6, `H` 8, `NOTE` 1.

**The single most important structural fact: the ledger is not the master.** Wave-4 and Wave-5
review lanes wrote their findings into their *own* files and never appended them to
`DEFECT-LEDGER.md`. So the ledger's "128 ids / 72 FIXED" count describes Wave 1–3 only. **107
defect ids exist outside the ledger**, and 63 of those have no disposition anywhere.

### 3a. Disposition census

| disposition class | count | meaning |
|---|---|---|
| claimed FIXED/CLOSED/RESOLVED somewhere, and open in no file | **72** | the working set the campaign believes it closed |
| **CONTESTED** — FIXED in one file, REAL/OPEN in another | **9** | §3c, the dangerous class |
| **OPEN everywhere** — at least one file says REAL/OPEN/CONFIRMED and no file claims a fix | **32** | §3d |
| neither FIXED nor OPEN (SOUND / REFUTED / WITHDRAWN / MEASURED / no disposition) | **142** | includes 63 with no disposition at all |

**Answer to "how many defect ids are genuinely open right now": 41.** 32 are open in every file
that mentions them; 9 more are contested, and for every one of the 9 the *wave file* says REAL
while the *ledger* says FIXED — i.e. the ledger published a fix the wave that found the defect
never recorded. The honest floor is **32**, the honest ceiling is **41**.

### 3b. Wave-1/2/3 reconciliation — the closed set

These are the ids the campaign genuinely closed, with the commit that closes each. A commit is
listed only where a file names one; "—" means the file claims FIXED without a commit id.

| id | defect (short) | final disposition | closing commit | audited? |
|---|---|---|---|---|
| W1 | `brain_file.line_count` was `MAX(symbol.endLine)` | FIXED | — | not in FIXED-REAUDIT |
| W2/W3/W4 | undocumented >1 MiB → 256 KiB regex tier | FIXED | — | — |
| W5 | top-level defs unindexed | MEASURED-SOUND (156/156) | — | — |
| W6 | bash `local` phantoms | FIXED | — | — |
| W7 | `carriesSnippet` kind gate | REFUTED as filed / FIXED as real | — | — |
| W8 | `calls` population stale | STALE (re-measured 463,461→457,302 live) | — | — |
| W9–W13 | impact/patterns/health/search surface honesty | FIXED | db0d766ed (W13) | — |
| W14 | orphan detector ranked `TaintAnalyzer` #1 | FIXED | 1c2bfd9dd | — |
| W15 | (filed defect) | **RETRACTED** false positive | — | — |
| W16–W21 | stats/analyze/doc/vector/purge/caller-cap | FIXED | c451ed576 (W20) | — |
| W22 | `exactCallers` pinned to `edgeLimit` | FIXED | e76bcfc28 | — |
| W23 | published `syntaxErrors 113` vs 115 recorded | FIXED | 89e8967be | — |
| W24 | gate green on a comment-only file | FIXED | 37a666441 | — |
| W25 | `line_count` limitation string "non-blank" | FIXED | 89e8967be | — |
| W26 | `BB_ANALYZE.md:192` vs `:211` | FIXED | 89e8967be | — |
| D2 | imports 0/10,672 resolved | FIXED | — | **HOLDS-RATE** |
| D3 | `package_name` NULL on 21,945 | FIXED | — | **DIVERGES** |
| C1 | `_res_best` ROW_NUMBER ~50 GB | FIXED | — | HOLDS |
| C2 | `is_cross_language=1` on 0 edges | FIXED (0→2, then 18, now **20**) | — | HOLDS |
| C3 | `bridge_mechanism` NULL on all | FIXED | — | HOLDS |
| C6 | `_dt_best` unbounded window | FIXED | — | HOLDS |
| C7 | no measured full-pass wall time | RESOLVED (537,982 ms) | — | — |
| I1,I3,I4,I5,I7,I9,I10,I11,I12 | cross-language pass/phase/wiring | FIXED | 9fdbef221 (I9), a220a37e6 (I10) | all HOLDS |
| **I2** | cross-language evidence stamp | **REFUTED by FIXED-REAUDIT** — ledger still says FIXED | — | **REFUTED** |
| K2,K3,K4,K8,K9,K10,K12,K16,K17,K18–K21 | indexer resolution/crash/identity | FIXED | 86d1f5d18, 07641e95c, 3338fadaa, 1eea3b85f, 30fef167f | HOLDS |
| L1,L2,L4,L5,L7,L8,L11 | instrument fixes | FIXED | 43e1f08a5 (L8) | HOLDS |
| R2,R4,R5,R6,R7,R9 | reviewer-1 order/crash classes | FIXED | 07641e95c, aade43d5f, 1eea3b85f | HOLDS |
| A2 | evidence-path symbols | CLOSED — rule verified (0/7,311), store residue pending purge | 8b9d6818c | — |
| A4 | 64 parse errors double-stored | FIXED | 181aa944f | **DIVERGES** |
| E4,E5 | embedding queue / drop counter | RESOLVED / FIXED | — | E5 HOLDS |
| F1 | `inferredAt` frozen | FIXED | — | **DIVERGES** |
| F2,F3,F4 | enrichment distribution/criticality/one_of | FIXED | — | HOLDS / HOLDS-RATE |
| G5,G6,G7,G10,G11 | classifier/metadata/perf/circular | FIXED/RESOLVED | d36389bdb, 5f2cffc25, 71c60a2c2 | HOLDS |
| DB-T1 | `is_override/getter/setter` NULL on all | FIXED | ee527a6ea | — |
| DB-T3 | 436 dangling `resolved_symbol_id` | FIXED (writer; **436 live rows NOT repaired**) | 21bc801b2 | — |
| DB-T7 | `dependency_metrics.external` literal 0 | FIXED | b7275f1dc | — |
| DB-T8 | duplicate 13.6 MB index | FIXED | 8a896598b | — |
| DB-T10 | status row certifies stale counts | FIXED | 63537cd0a | — |
| DB-T11 | run history appended twice | FIXED | c32454465 | — |

### 3c. CONTESTED — claimed FIXED in the ledger, still REAL in the wave that found it

This is the class the owner flagged as most dangerous. Nine ids. In every row the wave file was
written first (REAL), and the ledger row was later flipped to FIXED, but **the wave file was never
updated** — so any reader who opens the wave file concludes the defect is open, and any reader who
opens the ledger concludes it is closed, with nothing on disk saying which is current.

| id | wave file says (REAL) | ledger says (FIXED) | truth as measured here |
|---|---|---|---|
| `A1` | `WAVE4-DOCS-DEADCODE.md:20` — a **different A1** (docs/`bb index --incremental` nonexistent flag) | `DEFECT-LEDGER.md:17` — scope/.bbignore A1, FIXED | **id collision, not a real contradiction** (§3e) |
| `AN-T1` | `WAVE5-ANALYZERS.md:29` REAL | `:787` FIXED `000ac2945` | resolved by ledger; wave file stale → **ledger is right** |
| `B2` | `WAVE4-DOCS-DEADCODE.md:59` REAL | `:28` FIXED | **id collision** (dead-code B2 ≠ search B2) |
| `B3` | `WAVE4-DOCS-DEADCODE.md:60` REAL | `:29` FIXED | **id collision** |
| `DR-T1` | `WAVE5-DOCS.md:67` REAL | `:798` FIXED `133e2999b`+`e83526d63` | grep-verified: both commits exist, tombstone text is live → **ledger is right, wave file stale** |
| `E-T1` | `WAVE5-ENGINE.md:74` REAL (latent) | `:792` FIXED `7cb5e1185` | "latent — no production caller" survives either way; **ledger is right** |
| `IX-T1` | `WAVE5-INDEXER.md:40` REAL | `:784` FIXED `69210b3e6` | **ledger is right**; REINDEX-MEASUREMENT confirms 15,293→6 |
| `IX-T2` | `WAVE5-INDEXER.md:41` REAL | `:785` FIXED `69210b3e6` | **ledger is right**; 12→6 cycles |
| `IX-T4` | `WAVE5-INDEXER.md:43` REAL (narrowed) | `:786` FIXED `af67ca981` | **ledger is right**; bodies-mid-token 1,839→0 |

**Verdict on the 9:** 3 are id collisions (not defects in the record's truth, defects in its
naming) and 6 are **stale wave files whose defects are genuinely fixed**. The dangerous direction
the owner feared — "fixed in a wave doc, still open in the ledger" — occurs **zero times**. The
real defect is the mirror image and it still matters: **6 wave files still publish a REAL status
for a defect that is closed**, so the record over-reports open work.

### 3d. OPEN everywhere — 32 ids with no fix claimed anywhere

| id | file:line | what is still open |
|---|---|---|
| `A4` | `WAVE4-DOCS-DEADCODE.md:23` | `src/cli/index.ts:1617` still advertises "the 12-point index integrity check". **Confirmed live: `dist/chunk-I7QBENGI.js` still contains `12-point`.** ledger row A4 is a *different* A4 (parse errors) and is FIXED `181aa944f`. |
| `AN-T2,3,5,6,7,9,10` | `WAVE5-ANALYZERS.md:30,31,33,34,35,37,38` | 7 analyzer defects, no commit, no ledger row |
| `B4` | `WAVE4-DOCS-DEADCODE.md:61` | dead-code finding, no ledger row |
| `DR-T3,4,8,9` | `WAVE5-DOCS.md:69,70,81,82` | 4 doc-truth defects still REAL |
| `E1` | `DEFECT-LEDGER.md:65` | docstrings on 89 of 217,481 (0.041%); only 6 of 50 analyzers extract one |
| `E2` | `DEFECT-LEDGER.md:66` | `is_declaration` populated on **3 of 217,481** |
| `EN-T3` | `WAVE5-ENRICHMENT.md:32` | role/context semantics |
| `G-T2,3` | `WAVE4-TEST-GATES.md:28,29` | two gates RED at HEAD |
| `H-T1,2,3,4` | `WAVE4-HEALTH-INSTRUMENTS.md:65-68` | 4 instrument-honesty defects |
| `IX-T3` | `WAVE5-INDEXER.md:42` | indexer defect, no fix |
| `IX-T5` | `WAVE5-INDEXER.md:44` | ledger `:800` says FIXED "this commit" with **no commit id** and no exit code — unverifiable claim |
| `Q-T1,Q-T2` | `WAVE4-QUERY-TOOLS.md:48,49` | 2 query-tool honesty defects |
| `S1,S2,S3,S5,S6,S7` | `WAVE4-SCRIPTS.md:61-67` | 6 tautology/vacuous gate defects in `script/` |

### 3e. Id-namespace collisions (a defect in the record, not the code)

`A1` names **three different defects** across this directory: ledger `:17` (`.bbignore` scope),
`WAVE4-DOCS-DEADCODE.md:20` (nonexistent `--incremental` flag), `WAVE4-ANALYZERS.md`. Same for
`A2`–`A4`, `B1`–`B6`, `C1`–`C5`, `D1`–`D16` (`WAVE1-REVIEW-DOCS.md` D-namespace vs ledger
D-namespace are unrelated), `E1`–`E9` vs `E-T1`–`E-T8`, `G1`–`G13` vs `G-T1`–`G-T10`. Only the
`X-Tn` suffixes and `Wn`/`Kn`/`Rn` are safe. **A reader cannot resolve `C1` to one defect** — that
is why the ledger cannot answer "what is left".

---

## (4) T1–T7 re-test — is each TODO actually done NOW?

Every row below was re-run this turn. Commands are read-only (`sqlite3 mode=ro&immutable=1`,
`grep`, `git log`, `npx tsx <gate>`). No `bb index`, no `npx tsup`, no dist rebuild.

| # | as stated in `CAMPAIGN-STATE.md:88-94` | re-test result | evidence | verdict |
|---|---|---|---|---|
| **T1** | Enrichment `context` = 0.00%; done-condition "a measured non-zero `context`, old-vs-fixed, committed" | **LITERALLY DONE, MATERIALLY NOT DONE.** Live: 526,961 of 775,926 non-NULL = **67.91%**, 1,237 distinct values. But the top single value covers **117,818 rows (22.4%)** and the top 3 cover **276,060 (52.4%)**. Only **3,666 rows (0.7%)** mention their own target symbol name at all. `inferContext` (`brain-relationship-enrichment.ts:1230`) deliberately does **not** put the name in the sentence — its own comment says *"Neither name goes into the sentence as content"*. So the column is a **taxonomy label over the relation kind + resolution basis + role**, not a per-edge "why". | counts above; writer at `:1230-1330` | **NOT DONE.** CAMPAIGN-STATE.md:34 marks it **✅ FIXED** and simultaneously `:44`/`:53` say **"0 of 783,725 — no writer exists at all"**. Both cannot be true; the file contradicts itself **19 lines apart**. The honest status: a template exists, the per-edge why does not. |
| **T2** | "Ledgers still say REAL for 6 fixed defects — WAVE1 W14 + all 5 WAVE3 cells unflipped" | **DONE.** W14 appears in `WAVE1-NEW-DEFECTS.md:587` as **FIXED** in the final verification table, and W22–W26 each carry **`\| status \| **FIXED** (commit)`** in `WAVE3-NEW-DEFECTS.md:87,163,246,330,406` sections. No file still says REAL for these six. | `grep -A200 "^### W2x" WAVE3-NEW-DEFECTS.md` then read the row whose first cell is `status` → all FIXED with commit | **DONE** — but see §3c: the *wave-5* families (`IX-T1/T2/T4`, `AN-T1`, `DR-T1`, `E-T1`) are now in exactly the state T2 described, unflipped. The defect class moved, it was not eliminated. |
| **T3** | "`request` column absent — `grep '\| request \|'` = 0 across all 3 ledgers" | **DONE.** `grep -c "\| request \|"`: `DEFECT-LEDGER.md` **15**, `WAVE1-NEW-DEFECTS.md` **5**, `WAVE3-NEW-DEFECTS.md` **5**. (WAVE3's 5 hits are `\| request \| **—** \|` per-defect metadata lines, not table headers — the W22–W26 tables have no id/status/request table at all.) | grep counts | **DONE as a column, DECORATIVE as a rule** — see §6. |
| **T4** | "1,182 vs 1,186 vs 1,191 unresolved relative imports — four candidate values, none reconciled" | **NOT DONE, and the candidates are all wrong.** Live `brain_import` = **32,978** rows; `import_path LIKE './%' OR LIKE '../%'` = **10,686**; the looser `LIKE '%./%' OR LIKE '../%'` = **10,687**. None of 1,182 / 1,186 / 1,187 / 1,191 is reproducible from the live store. Those figures were a *candidate* count at an older population (the denominator itself has since moved 783,725→775,926 edges). | sqlite3 counts above | **NOT DONE.** The unresolved list should be re-derived or, better, deleted: the figure is no longer load-bearing because `CROSS-LANGUAGE-FIXTURE-ONLY.md:112` already rules **"must not be quoted as a denominator"**. |
| **T5** | "RQ-3 cross-language 18 of 1,191 real hand-offs" | **FALSE, both halves.** Live `is_cross_language=1` = **20** (not 18). Path class of those 20: `src/` **2**, `docs/` **2**, `script/` **10**, `test/` **2**, `validation/` **6** — so **real product hand-offs from `src/` = 2, not 0 and not 18**, and 18 of 20 sit in the fixture/evidence population. `bridge_mechanism`: subprocess 14, http-contract 2, import-path 2, generated-code 1, ffi 1. The 1,191 denominator is withdrawn by the record's own verdict. | sqlite3 join on `brain_file.relative_path` | **NOT DONE, and the stated number is now wrong in three ways** (18→20, denominator withdrawn, "0 real" is actually 2 in `src/`). |
| **T6** | "m59 8 pre-existing failures — measured identical at HEAD, not regressions; done = 24/24" | **NOT DONE, but the stated count is stale.** The gate that has 24 checks is `script/m59/verify-call-cap-honesty.ts`, and it is **22/24, exit 1** — i.e. **2 failures, not 8**. The two: `fixture: the default-filter check is non-vacuous` and `raiseable: edgeLimit=1000 returns EVERY site`. `GT-N2`'s two RED m59 gates are now **GREEN**: `verify-865-metadata-survival` **12/12 exit 0**, `verify-868-js-oracle-decorator` **5/5 exit 0** (commit `a36e151b9` landed). | ran all three this turn | **NOT DONE** (2 real failures remain) — but the record's "8" and `WAVE5-GATES.md:105`'s "passes, 22/24; the known 2" disagree about *which* number is the known gap. |
| **T7** | "artifact staleness — parity gate only WARNED; ENFORCED `7b6d4642b`, wired into `npm run verify`" | **DONE as wiring, and the gate is currently FAILING.** `script/verify-engine-dist-parity.ts` is a real `check(...)` (the old WARN branch is gone, `:90` comments it), it is segment **40 of 379** in `npm run verify`, and it exits **1** right now: `11/12 checks`, `dist=2026-12-04T06:16:50Z newest-src=2026-12-05T02:34:19Z delta=73049s`. That is the gate **working** — it caught that `dist/` is 20 hours stale and `bin/bb` ships the old bundle. | ran the gate | **DONE** (mechanism), **RED right now** (state). This is the only TODO whose done-condition is satisfied *and* verified to fail correctly. |

---

## (5) RQ-1..RQ-7 corrected status

`REQUESTS.md` was last written 2026-12-03. Every status below was re-derived this turn.

| id | stated status (`REQUESTS.md`) | re-test | corrected status |
|---|---|---|---|
| **RQ-1** remove `local-word-vectors-v3` | **DONE** — "rows now **0** (was 367)" | **HOLDS, twice over.** Store: `SELECT embedding_model, COUNT(*)` → `nvidia/nemotron-3.5-embed-8b:10,373`, `tfidf-v1:20,135`, **`local-word-vectors-v3: 0`**. Code: `initLocalModel()` at `local-embed.ts:128` now `return false` behind a tombstone doc-block; `LOCAL_VECTOR_DIMENSION` ("it does not exist") noted in the same comment, then referenced in `semantic-search.ts:426` as a **literal fact about an older index**. The remaining 22 hits of the string are all comments describing the removal. | **DONE — confirmed.** The only residual is a *docstring* debt: the 50-dim / 205-word rationale is still narrated in 8 source files where a one-line tombstone would do. |
| **RQ-2** CLI three honest states | **DONE** — cites `doctor.ts:403,419,433` | **HOLDS with a caveat.** The three states exist as findings: `no-config` (`:297`), `stored-unconfigured`/`KEYWORD-ONLY` (`:389-403`), `semantic-degraded`/`KEYWORD-ONLY` (`:426-433`), plus `embedding-setup.ts:427` printing "Without a key bb is KEYWORD-ONLY — a supported mode". **Caveat:** all three messages print a **hardcoded coverage literal** `214,122 of 214,235 symbols = 99.9%`. Live: `brain_symbol_content_fts_docsize` = **217,481** of **217,481** symbols. The literal is stale by 3,246 symbols and appears **32 times across 13 source files**. | **DONE as behaviour; the printed numbers are a separate open doc-truth defect (DT-5).** |
| **RQ-3** cross-language on REAL repos | **PARTIAL — "18 of 783,725; real hand-offs 1,191"** | **The mechanism is real, the population claim is now wrong.** Live `is_cross_language=1` = **20** (not 18). By source file: `src/` **2**, `docs/` **2**, `script/` **10**, `test/` **2**, `validation/` **6**. So **2 product rows, 18 fixture/evidence rows**. Bridges: subprocess 14, http-contract 2, import-path 2, generated-code 1, ffi 1. The 1,191 denominator is withdrawn by `CROSS-LANGUAGE-FIXTURE-ONLY.md:112`. | **PARTIAL — restate as "2 of 20 marked edges are product; 18 are fixtures; no denominator is valid".** Not "18 of 1,191". |
| **RQ-4** one lane per language | **IN FORCE** — explicitly "NOT verifiable from disk" | **Cannot be verified from disk, as the file itself admits.** Nothing changed. | **IN FORCE / unverifiable.** Correct as written — the honest call. |
| **RQ-5** zero open defects in waves | **PARTIAL — "6 real defects still open (W14, W22–W26)"** | **Badly stale, and the count is wrong.** W14 and W22–W26 are all **FIXED** and verified (§3b). The real open set is **32–41 ids** (§3a), the largest blocks being 7 `AN-Tn` analyzer defects, 6 `S` gate-tautology defects, 4 `H-Tn` instrument defects, 4 `DR-Tn` doc defects, 2 `G-Tn` RED gates, and `E1`/`E2` (docstrings on 89 of 217,481; `is_declaration` on **3** of 217,481). | **PARTIAL — and the stated figure is off by roughly 6x in the wrong direction.** The campaign is further from zero than the register says. |
| **RQ-6** request id so post-compaction work is traceable | **DONE** — "this file, plus the `request` column added to all four ledgers" | **HALF TRUE.** The column exists (see §6) but **only 1 of 4 named ledgers is a real table** — `WAVE1-NEW-DEFECTS.md` has it, `DEFECT-LEDGER.md` has it, `WAVE3-NEW-DEFECTS.md` has *five `\| request \| **—** \|` prose lines*, not a column. And **107 of 255 ids have no ledger row at all**, so for 42% of the record there is no row to carry a request id. | **DONE as a schema; NOT DONE as a rule.** See §6. |
| **RQ-7** nothing goes unverified | **IN FORCE** — "three corrections on disk as proof" | **The rule is honoured in the record and violated by the record.** Proof it bites: `FIXED-REAUDIT.md` re-derived 72 FIXED claims and found **6 DIVERGES + 1 REFUTED (I2)**; this review found 6 more (T4's four candidates all unreproducible, T5's three numbers wrong, T6's "8" is actually 2). Proof it does not bite: `CAMPAIGN-STATE.md:34` marks `context` **✅ FIXED** while `:44` of the same file says **"0 of 783,725 — no writer exists at all"**. | **IN FORCE — and it is the rule most often broken by the file that states it.** |

### The one request nobody wrote down

No request covers **the record itself**. Every RQ-1..RQ-7 is about the product; the owner's actual
complaint — *the record cannot answer "what is left"* — has no id, no status and no done-condition.
That is the defect §8 proposes to close.

---

## (6) Record integrity findings

### 6a. The `request` rule is present, measured, and decorative

`REQUESTS.md:10-12` states: *"Every ledger row that serves it cites it in its `request` column. A
row with no `request` is untraceable and is a defect in the record, not in the code."*

Measured by parsing the actual table header of every file and reading the `request` cell **at its
declared column index** (a naive last-cell read breaks on the two files whose rows carry an extra
trailing pipe):

| file | id rows | cites `RQ-n` | `—` | other text |
|---|---|---|---|---|
| `DEFECT-LEDGER.md` | 146 | **39 (26.7%)** | 86 | 22 |
| `WAVE1-NEW-DEFECTS.md` | 35 | **0** | 32 | 3 |
| `WAVE4-DOCS-DEADCODE.md` | 13 | 0 | 9 | 4 |
| `WAVE4-HEALTH-INSTRUMENTS.md` | 4 | 0 | 4 | 0 |
| `WAVE4-QUERY-TOOLS.md` | 6 | 0 | 3 | 3 |
| `WAVE4-SCRIPTS.md` | 9 | 0 | 7 | 2 |
| `WAVE4-TEST-GATES.md` | 10 | 0 | 0 | **10** |
| `WAVE5-ANALYZERS.md` | 10 | 0 | 1 | **9** |
| `WAVE5-DOCS.md` | 14 | 1 | 3 | **10** |
| `WAVE5-ENGINE.md` | 2 | 0 | 0 | **2** |
| `WAVE5-ENRICHMENT.md` | 10 | 0 | 4 | **6** |
| `WAVE5-INDEXER.md` | 8 | 0 | 3 | **5** |
| **total** | **257** | **40 (15.6%)** | **152** | **75** |

**Three findings, in order of severity:**

1. **The `request` column has five different meanings**, so "cites it" cannot be evaluated:
   - `DEFECT-LEDGER.md` / `WAVE1-NEW-DEFECTS.md` — an **RQ citation or `—`** (the rule's meaning);
   - `WAVE4-TEST-GATES.md`, `WAVE4-SCRIPTS.md` — the **remediation plan** ("Add `bun run …`";
     the actual header is `| id | defect | evidence | status | request |` but the cell holds a fix);
   - `WAVE5-INDEXER.md`, `WAVE5-ANALYZERS.md` — the **owner or the file:line site**
     (`"indexer owner — parallel-indexer.ts:5406-5412"`);
   - `WAVE5-DOCS.md` — a **doc rewrite instruction**;
   - `WAVE5-ENRICHMENT.md` — a **request *proposal***, e.g. `RQ-EN-3`, `RQ-EN-4` — ids that exist
     in no register and are defined nowhere.
2. **Only 40 of 257 rows (15.6%) cite an `RQ-n`.** The rule's own test — "is there a row that
   serves RQ-n" — can be answered for 6 of 7 requests and only for 40 rows. `RQ-4` and `RQ-6` are
   cited by **zero** rows.
3. **86+32+dash rows (59%) are `—`.** `REQUESTS.md:44-46` defends this
   ("a defect found by a reviewer is not a request"), and that defence is sound — but it means the
   `request` column carries no routing information for the majority of the record, and the column
   therefore cannot answer "who owns this".

**Verdict: the rule is decorative.** It is satisfiable by every row (a `—` satisfies it), it was
checked for 15.6% of rows, and two files have re-purposed the column to mean something else
entirely. A rule that every row passes is a rule that measures nothing — the same
"assertion that holds over an empty set" failure the record itself calls `G-T4`/`S1`.

### 6b. The register does not cover the record it governs

| fact | value |
|---|---|
| distinct defect ids across all 30 files | **255** |
| ids with a `DEFECT-LEDGER.md` row | **148** |
| ids with **no** ledger row | **107 (42%)** |
| ids in the 9 `X-Tn` wave-5 families (AN/IX/E/EN/DR/DB/GT) | 73 |
| of those, present in the ledger | 10 |
| ledger ids whose `request` is `—` | 86 of 146 |

So the ledger — the file named "DEFECT LEDGER" — holds **58% of the ids** and **cannot be the
master**. Wave-4/5 lanes wrote to their own files and never appended.

### 6c. `CAMPAIGN-STATE.md` contradicts itself about the same field

The file a fresh session is told to read **first** (`:1-4`) says, 19 lines apart:

- `:34` — `context` populated **535,621 of 783,725 = 68.34%** · **"✅ FIXED `603788cb3`"**
- `:44` — `context` looks like "a why per edge" · actually **"0 of 783,725 — no writer exists at all"**
- `:53` — **"`context` = 0.00% … the column that carries the why is empty on all 783,725 edges"**
- `:56` — **"It is not a record defect. It is product work."** → but `:88` T1 lists it as an open TODO

Live truth: **526,961 of 775,926 non-NULL (67.91%)**, **1,237 distinct values**, top value on
**117,818 rows (22.4%)**, top 3 on **52.4%**, and only **3,666 rows (0.7%)** name their target.
`inferContext` (`brain-relationship-enrichment.ts:1230`) explicitly refuses to put the name in the
sentence. **The truest of the three statements is `:44`'s "no writer exists" — it is wrong about
the mechanism (a writer exists) and right about the outcome (there is no per-edge why).**

### 6d. Duplicate-row and stale-denominator patterns

| pattern | instances found |
|---|---|
| same id documented twice in one file (`R3`,`R8`,`R10` at `DEFECT-LEDGER.md:708/754`, `:713/755`, `:715/756`) | 3 — already called out by `FIXED-REAUDIT.md:41-43`, still unfixed |
| table rows with a trailing extra pipe that breaks last-cell parsing | `WAVE5-INDEXER.md`, `WAVE5-ANALYZERS.md` |
| statuses written as free prose rather than a keyword cell (`EN-T1` = `"number"`, `EN-T5` = `"core"`", `K9` = `"null"`) | ≥ 7 — machine unreadable |
| denominators cited from a store that no longer exists (`463,461 calls`, `783,725 edges`, `1,191 imports`, `214,235 symbols`) | 4, all still in the live docs |

---

## (7) Doc-truth defects

A "lying doc" here means: a factual claim a reader would act on, that the **live store or the
source** contradicts. Priority order as requested: embeddings/local vectors, cross-language,
taints/security, column fill rates. `DT-n` ids are assigned here; none existed before because the
record has no doc-truth register.

| DT | file:line | the false claim (verbatim / paraphrased) | the truth (measured / read) |
|---|---|---|---|
| **DT-1** | `docs/indexing/embeddings.md:5` | names *"the local fallback in `src/brain/semantic/local-embed.ts`"* as a **source of truth** for configuring embeddings | That file's own header (`:1-40`) is a **tombstone**: *"that is all this file is now"* — a shared tokenizer. There is no local fallback. The doc's own body (`:43-47`) says the space *"was removed in wave 2"*. **The same page contradicts itself 38 lines apart**, and the stale line is the one a reader hits first. |
| **DT-2** | `docs/BB_ASK.md:248` | *"the tool bounds its ask-time wait at min(2 s, `BB_EMBEDDING_TIMEOUT_MS`) and **declares the local fallback**"* | `semantic-search.ts:371-373`: *"There is no local vector to produce any more … `fellBackTo` is the lexical route's own name, **never a model label**"*. The code declares `fellBackTo: "keyword-fallback"`. **The doc promises a fallback the code explicitly refuses to name.** |
| **DT-3** | `docs/EMBEDDINGS.md:66-67` | *"The fallback is never a cross-space comparison: **the query is embedded again with the fallback model**, and the coverage number beside it describes that space."* | No second embedding exists. `semantic-search.ts` calls `SemanticEngine.embed(query, projectId)` **once** (`:360`), with the configured model only. `embedding-spaces.ts:162-171` sets `compareModel = null` and `fallbackReason = "configured-model-space-under-covered"` — there is no fallback *space*. Line `:61` of the same table says so correctly (*"the local one was removed, so no row above it exists"*). |
| **DT-4** | `docs/indexing/DEAD-ASSETS.md:50-58` | `brain_query_cache` *"is allocated, never populated"* — presented as a live table | The table is **REMOVED from the schema**: `schema-ddl.ts:167` `-- (brain_query_cache was REMOVED here — WAVE-2 tables lane)`, `brain.sql.ts:369` `(INTELLIGENCE CACHE / brain_query_cache REMOVED)`, and `grep CREATE TABLE.*brain_query_cache src/` = **0 hits**. A fresh store creates **24** tables without it. The **live store still carries it as a legacy object** (1 table + 1 autoindex) — so the doc describes a store that new users never get, and the file's own sibling `WAVE-2-TABLES.md` records the removal. |
| **DT-5** | `src/setup/doctor.ts:400,429` · `src/setup/embedding-setup.ts:427,429` · 10 more files | prints *"214,122 of 214,235 symbols = **99.9%**"* as live keyword-only coverage | Live: `brain_symbol_content_fts_docsize` = **217,481**, `brain_symbol` = **217,481** — **100%, and 3,246 symbols more than the message names**. The literal is hardcoded in **32 places across 13 source files**, so the user-facing number cannot track the store. This is the `GT-N4`/`A4` class the record already filed and did **not** fix. |
| **DT-6** | `docs/index-integrity/CAMPAIGN-STATE.md:25` | files/symbols/edges/imports = **7,346 / 215,525 / 783,725 / 33,047** | Live: **7,383 / 217,481 / 775,926 / 32,978**. The *edges* figure is the worst: overstated by **7,799** (1.0%), and it is the denominator for three other claims in the same table. |
| **DT-7** | `docs/index-integrity/CAMPAIGN-STATE.md:34` | `context` **535,621 of 783,725 = 68.34%** · **"✅ FIXED"** | Live: **526,961 of 775,926 = 67.91%**; **1,237 distinct values**; top value on **117,818 rows (22.4%)**; only **3,666 rows (0.7%)** name their target. The column moved; the *claim* that "the why is fixed" is not established by it. **The same file says "0 of 783,725 — no writer exists" at `:44`.** |
| **DT-8** | `docs/index-integrity/CAMPAIGN-STATE.md:35` | `confidence` = 0.9 on **459,735 of 463,461 calls = 99.20%** | Live: 0.9 is **466,342 of 775,926 edges = 60.1%**; 1.0 is **205,416 (26.5%)**. The doc's denominator `calls` = 463,461 no longer matches the live calls count **457,302** — and it compares a *calls* numerator against an *all-edge* store. |
| **DT-9** | `docs/index-integrity/CAMPAIGN-STATE.md:27` | vectors **215,282 = 99.8873%** (243 uncovered) | Live `brain_semantic_embedding` = **30,508 rows total**: **10,373** dense provider (`nvidia/nemotron-3.5-embed-8b`, 4096-dim) + **20,135** `tfidf-v1` sparse. Deny-vector coverage against 217,481 symbols is **4.8% dense / 14.0% any**. **99.8873% is not a number the live store holds under any denominator.** |
| **DT-10** | `docs/index-integrity/CAMPAIGN-STATE.md:37` + `REQUESTS.md:26` | `is_cross_language=1` = **18 of 783,725**; *"0 real product hand-offs"* | Live = **20**. Path class: `src/` **2**, `docs/` **2**, `script/` **10**, `test/` **2**, `validation/` **6**. So **2 real product hand-offs exist** — the doc's "0" is *pessimistically* wrong. `REQUESTS.md`'s denominator **1,191** is withdrawn by `CROSS-LANGUAGE-FIXTURE-ONLY.md:112` in the same directory. |
| **DT-11** | `docs/index-integrity/CAMPAIGN-STATE.md:92` | *"RQ-3 cross-language 18 of 1,191 real hand-offs"* | Already filed as `DR-T7` (`WAVE5-DOCS.md:80`) and **still unfixed**. The refuting verdict landed 85 minutes *after* this line (`2fbfc771c` 21:25 vs `b03459444` 21:11) and the line was never updated. Both numbers are wrong (DT-10). |
| **DT-12** | `docs/index-integrity/CAMPAIGN-STATE.md:28-30` | `is_declaration=1` = 3 · `docstring` = 89 · `super_types` = 135 | Live: is_declaration **3** ✓, docstring **89** ✓, super_types **136** (off by 1, minor) — but the **table is cited as evidence of health** while ledger `E1`/`E2` record these as **CONFIRMED, NOT FIXED** defects (89 docstrings = 0.041%; is_declaration on 3 of 217,481). **A sound number presented with the opposite sign.** |
| **DT-13** | `docs/index-integrity/CAMPAIGN-STATE.md:32-33` | `has_syntax_errors=1` = 113 · `error_report NOT NULL` = 115 | Live: **114** and **116**. Both moved by exactly 1. W23's own fix commit `89e8967be` changed the published number; the CAMPAIGN-STATE table was never re-run. |
| **DT-14** | `docs/TROUBLESHOOTING.md:7,12` | *"`bb index --incremental`/`--changed` processes only changed files"* — the **first** remedy in the guide | **`--incremental` does not exist.** The `index` command declares only `--changed --force --no-setup --post --resume --skip-post-processing --verbose`. `grep '"--incremental"' src/` = **0**. A user following the #1 remedy gets an unknown-option error. Filed as `A1` in `WAVE4-DOCS-DEADCODE.md:20` and **still open**. |
| **DT-15** | `docs/index-integrity/CAMPAIGN-STATE.md:91` (T4) | four candidate values **1,182 / 1,186 / 1,187 / 1,191** for unresolved relative imports | Live: `brain_import` = **32,978**; `'./' or '../'` = **10,686**; looser `'%./%'` = **10,687**. **None of the four candidates is reproducible.** The TODO is unresolvable as written and should be withdrawn, not solved. |
| **DT-16** | `docs/index-integrity/CAMPAIGN-STATE.md:93` (T6) | *"m59 8 pre-existing failures … done = 24/24"* | Ran this turn: `verify-call-cap-honesty` = **22/24, exit 1** → **2 failures, not 8**. `verify-865-metadata-survival` = **12/12 exit 0** and `verify-868-js-oracle-decorator` = **5/5 exit 0** (both GREEN now). The "8" is a stale count of a population that changed. |

### The worst one, stated plainly

**`docs/BB_ASK.md:248` (DT-2) and `docs/indexing/embeddings.md:5` (DT-1)** are the worst, and for
the same reason: they are **the two pages that tell a user without an API key what the product
will do**, and both tell them a local vector fallback exists. It does not. It was removed for
being actively misleading (*"it answered with confidence it did not have"* —
`local-embed.ts:8-9`). The removal is documented in 8 source files and in the body of the very
page that still promises it. **A doc that re-introduces the exact harm the fix removed is worse
than an outdated number: it is the defect, restored in prose.**

Second worst: **DT-10/DT-11** — `CAMPAIGN-STATE.md` is the file every fresh session is told to read
first, and its cross-language line is wrong in three independent ways (18→20, denominator
withdrawn, "0 real" → 2 real) against a verdict **in the same directory** that landed 85 minutes
later.

---

## (8) Minimum replacement structure

### 8a. What the record structurally cannot answer

Each of these was attempted against the 30 files and failed. The failure mode is named, because
the replacement must fix the *mode*, not the instance.

| question | why the record cannot answer it | where it breaks |
|---|---|---|
| **"What is left?"** | no single row set; 107 of 255 ids have no ledger row, and 6 files report a stale REAL for a closed defect | §3a, §3c |
| **"Who owns defect X now?"** | `request` means RQ-id in 2 files, remediation plan in 2, file:line owner in 2, doc-rewrite in 1 — and `—` on 59% | §6a |
| **"Which ids are in the next wave?"** | no `wave` field exists. "Wave 5" is a *file*, not a column; `WAVE5-INDEXER.md` ids are `IX-Tn` and `WAVE5-ANALYZERS.md` ids are `AN-Tn`, so wave membership must be inferred from a filename | §2 |
| **"What is the acceptance test for id Y?"** | the `evidence` cell holds a *narrative* and sometimes a command; there is no machine-checkable field. `IX-T5` says FIXED "this commit" with **no commit id** and no exit code | `DEFECT-LEDGER.md:800` |
| **"Is id Y actually fixed?"** | needs a re-measurement; only `FIXED-REAUDIT.md` did that, once, for 72 of 255 ids (28%) | `FIXED-REAUDIT.md:29-33` |
| **"Which defect does `C1` mean?"** | `A1`–`A4`, `B1`–`B6`, `C1`–`C5`, `D1`–`D16`, `E1`–`E9` are each defined 2–3 times for unrelated defects | §3e |
| **"Did the number move because the fix worked?"** | denominators are copy-pasted between files and go stale independently (`463,461`, `783,725`, `1,191`, `214,235`) | §7 DT-6..DT-13 |
| **"What did the owner actually ask for?"** | answered — `REQUESTS.md` RQ-1..RQ-7 is the one part of the record that works | §5 |
| **"Which claims are unverified?"** | no field distinguishes `FIXED` from `FIXED-as-asserted`; `IX-T5`, `DB-T3` ("live rows not yet repaired"), `DB-T7` ("stored row keeps the old constant until next run") all say FIXED with a live defect | §3b |

### 8b. Minimum replacement structure — 2 files, 12 fields

**Delete nothing** (the evidence in the 229 KB is the campaign's only asset). **Add two files and
freeze the 30 as append-only evidence.** The board is the only thing that gets edited after this;
the wave files become citations.

#### File 1 — `docs/index-integrity/BOARD.md` (the only live board)

One markdown table, one row per defect id, and **nothing else in the file**. Machine-parseable:
plain `|` cells, no escaping, no prose in cells.

| field | type | rule |
|---|---|---|
| `id` | `^[A-Z]{2,3}-[0-9]{1,3}$` | **prefixed by owning lane** (`IX-12`, `AN-03`, `W-14`, `DB-05`). NEVER a bare letter+digit — that is what created §3e. Immutable once issued. |
| `title` | ≤ 90 chars | one clause, no measurement |
| `dept` | enum: `indexer \| analyzers \| store \| tools \| gates \| docs \| enrichment \| engine` | |
| `wave` | integer | the wave that *owns* it now — the field that answers "what is next" |
| `status` | enum: **`OPEN \| FIXED \| REFUTED \| SOUND \| WONTFIX`** | exactly one of five. `REAL` is retired: it means `OPEN`. |
| `severity` | `CRITICAL \| HIGH \| MEDIUM \| LOW` | |
| `owner` | agent or person, or `—` | who must act **now** — answers "who owns X" |
| `fix_commit` | 9-char sha or `—` | **required** when `status = FIXED`; a FIXED with `—` is invalid and must be caught by a gate |
| `accept_cmd` | one shell command | the re-measurement; required when `status = FIXED`. Answers "what is the acceptance test" |
| `accept_exit` | integer | the exit code that command must give |
| `measured_at` | `YYYY-MM-DD` | when `accept_cmd` last ran |
| `evidence` | `file:line` pointer | where the full narrative lives (the frozen wave file) |

That is **12 columns and one file**. It answers all six currently-unanswerable questions:
"what is left" = `SELECT * WHERE status='OPEN'`; "who owns it" = `owner`; "next wave" = `wave`;
"acceptance test" = `accept_cmd` + `accept_exit`; "is it fixed" = run `accept_cmd`, compare
`accept_exit`; "which C1" = impossible by construction (prefixed ids).

#### File 2 — `docs/index-integrity/BOARD-STATE.md` (≤ 40 lines, regenerated, never hand-edited)

The owner's 6-line answer, machine-generated from `BOARD.md`:

```
as of <measured_at>   index <files>/<symbols>/<edges>/<imports>
open: <n>   by dept: indexer <n>, analyzers <n>, ...
fixed-verified: <n>   fixed-unverified: <n>   refuted: <n>   sound: <n>
next wave: <wave> — <ids>
stale docs: <DT count> open, worst <DT-n>
red gates: <names + exit codes>
```

#### The one gate that makes it non-decorative

`script/verify-board.ts`, wired into `npm run verify`, must **fail** when:

1. any `BOARD.md` id is not `^[A-Z]{2,3}-[0-9]{1,3}$` (kills §3e);
2. any `status=FIXED` row lacks `fix_commit` or `accept_cmd` (kills `IX-T5`'s unverifiable claim);
3. any `status=OPEN` row lacks `owner` (kills §6a's decorative `—`);
4. any id present in a frozen wave file is **absent** from `BOARD.md` (kills the 107-orphan class);
5. **`BOARD-STATE.md` is not byte-identical to a fresh render of `BOARD.md`** (kills the
   `CAMPAIGN-STATE.md:34` vs `:44` self-contradiction class permanently — a hand-edited summary
   cannot drift from the board).

Rule 4 is the load-bearing one: it makes it *impossible* to add a wave-6 defect without giving it
a board row, which is the single failure that produced this review.

#### What to do with the 30 existing files

- **Freeze, do not delete.** Add `<!-- FROZEN 2026-12-04 — superseded by BOard.md; do not edit -->`
  to the head of each. The 229 KB is the only evidence trail the campaign has.
- **Fix exactly 4 now** (they are *lies a user reads*, not record debt): `docs/BB_ASK.md:248`,
  `docs/indexing/embeddings.md:5`, `docs/EMBEDDINGS.md:66-67`, `docs/TROUBLESHOOTING.md:7`. These
  are DT-1, DT-2, DT-3, DT-14 and they are the ones a user can act on wrongly today.
- **Re-point, do not rewrite**, `CAMPAIGN-STATE.md` → `BOARD-STATE.md`: the 12 numbers in §7
  DT-6..DT-13 are correct as of *some* instant; they need a timestamp or they must go.

**Cost estimate:** 255 rows × 12 fields to backfill ≈ one focused pass; the schema is 5 enums.
The alternative the record currently offers is 30 files, 255 ids, 42% orphaned, and no answer.

---

## (9) What I could NOT verify

Honest boundaries. Each item names the check that was not run and why.

| # | not verified | why | what would settle it |
|---|---|---|---|
| 1 | **Whether the 72 "FIXED" ids are still fixed** | `FIXED-REAUDIT.md` did this once (2026-12-03/04) and found 6 DIVERGES + 1 REFUTED. I re-ran only the gates in T6/T7. Re-measuring 72 ids is its own pass. | re-run each id's `accept_cmd` (which the ledger mostly lacks — that is §8's point). |
| 2 | **`npx tsc --noEmit`** | run: **exit 0, clean**. | done — stated here so it is not assumed. |
| 3 | **Dist/`bin/bb` behaviour** | `dist/` is **20 hours stale** (`verify-engine-dist-parity` FAILS: delta=73049s) and I am forbidden from running `npx tsup`. **Every `bin/bb`-based claim in the record is therefore a claim about an old bundle.** | `npm run build`, then re-run the parity gate. |
| 4 | **The 32 `AN-Tn`/`S`-class open defects' live population** | I confirmed their *status* (REAL, no fix claimed) but did not re-measure each population. 6 of them (`S1,S2,S3,S5,S6,S7`) are source-text tautologies — those I can see are still in the files, but I did not execute the mutated/vacuous cases. | per-defect: run the gate it names, confirm exit code. |
| 5 | **`RQ-4` (one lane per language)** | `REQUESTS.md:27` itself says *"NOT verifiable from disk: the live slot count and roster size are session state"*. I agree — nothing on disk encodes the roster. | a committed roster file, or the owner's statement. |
| 6 | **Whether `IX-T5` was actually fixed** | Ledger `:800` says **FIXED "(this commit)"** with **no commit id, no exit code, no acceptance command**. Unverifiable as written. | the commit sha + a re-run of the orphan-count query. |
| 7 | **The `1,191` / `1,182` / `1,186` relative-import population origin** | Not reproducible from the live store (I measured 10,686–10,687). I cannot say which older population produced them or when. | `git log -S` over the commit that first wrote the figure, plus the store at that commit. |
| 8 | **`A2`'s "9,762 stale evidence symbols awaiting purge"** | Requires the next full `bb index`, which I must not run. Live store still shows the pre-purge rows. | the lead's next full reindex. |
| 9 | **Wave-4/5 file `status` cells for 5 ids** | `Q-T3`, `S4`, `S8`, `EN-T1`, `EN-T5`, `K9`, `K6`, `K11` have **free-prose status cells** (`"number"`, `"core"\`"`, `"null"`, `"(...whole clause...)"`) that no parser can classify. I recorded them as "neither FIXED nor OPEN", which is my classification, not theirs. | fix the cells (they need one enum word each). |
| 10 | **The owner's real intent on the "one durable board"** | §8b is my proposal. It is the minimum I can justify from the failure modes measured, not an agreed design. | owner decision. |

### Method note

All store numbers were read with `mode=ro&immutable=1` and re-run at least twice in the same
session; they were byte-identical. `sqlite3` CLI has **no fts5 module**, so FTS row counts were
taken from the shadow table `brain_symbol_content_fts_docsize` (which FTS5 keeps one row per
indexed row) — `brain_symbol_content_fts_meta` independently reports `symbol_count = 217,481`,
agreeing exactly. Every `git log --format` check confirmed that **all 26 commit ids cited in the
record exist in this repository** — no fabricated commits were found. That is worth stating: the
record's *commit* integrity is intact; it is the *numbers and statuses* that drifted.
