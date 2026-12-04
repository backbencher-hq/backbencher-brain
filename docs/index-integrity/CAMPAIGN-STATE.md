# CAMPAIGN STATE — the durable handoff (rewritten 2026-12-03 21:09, day 4)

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
| **enrichment** | `context` populated | **535,621 of 783,725 = 68.34%** | **✅ FIXED `8bda1014d` — 2,274 → 535,621; 1,209 distinct** |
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
| **Wave 2** | 2 owner decisions, `WAVE-2-PLAN.md` (RQ-1/2/3) | RQ-1 DONE, RQ-2 DONE, **RQ-3 PARTIAL** | `631151bec` |
| **Wave 3** | 5 defects `WAVE3-NEW-DEFECTS.md` + W14 carried | **code DONE, record STALE** | `b987af1d4` `229adbf78` `027d71288` `cfd6fbf5d` |

---

## FIXED — committed and independently re-measured by the lead

| id | defect | commit | old → fixed |
|---|---|---|---|
| **W14** | orphan detector ranked `TaintAnalyzer` #1 though imported+instantiated | `b987af1d4` | `13,673 → 13,662`; both symbols gone from top-5; −11 = 10 fn + 1 cls, **0 files** |
| **W22** | `exactCallers` pinned to `edgeLimit` while `totalsAreLowerBounds` stayed false | `229adbf78` | `L=200 exact=200 lb=True` · `L=5000 exact=513 lb=False`; identity holds |
| **W23** | published `syntaxErrors 113` vs 115 recorded | `cfd6fbf5d` | `115 = 113 + 2 + 0 unexplained` |
| **W24** | gate passed 7/7 on a comment-only file | `027d71288` | 7 → **12 checks**, `0/12` on comments |
| **W25** | `project-stats.ts:175` said "non-blank"; store says PHYSICAL | `cfd6fbf5d` | `engine.ts` 3040/3040 · `doctor.ts` 806/806 |
| **W26** | `BB_ANALYZE.md:192` contradicted `:211` | `cfd6fbf5d` | one sentence, PHYSICAL |
| **instrument** | 3 bugs in my OWN measuring tool | `e37676d0f` `aa0a1504b` `c00367664` | incl. `m59:156` = `=== false \|\| === true`, a **tautology** — the reason W22 escaped its own cap gate |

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
| **T7** | artifact staleness | 4 times a real fix looked absent because `dist/` was not rebuilt; the parity gate only WARNED and was in no chain | **ENFORCED `940d49824`** — now a real `check(...)` and wired into `npm run verify`; RED->GREEN proven by touching src (FAIL 11/12, exit 1) then `npx tsup` (PASS 12/12, exit 0) |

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
