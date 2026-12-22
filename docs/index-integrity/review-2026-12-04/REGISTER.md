# THE REGISTER — insights, defect ids, and the execution plan

Companion to [MASTER-REVIEW.md](<corpus-root>/mcp/backbencher-brain/docs/index-integrity/review-2026-12-04/MASTER-REVIEW.md).
This file is the thing you open when you want to know *what is wrong, who fixes it, in what order*.

**Review date:** 2026-12-04 · **commit:** `b9c52b002` · **mode:** review only (no `src/` writes, no
reindex, `dist/` untouched).

---

## PART 1 — THE INSIGHTS (what the measurements actually say)

Six things I did not expect, and did not believe until I ran the number twice.

### 1. The record is wrong in the OPTIMISTIC direction, and by 6.8×

`REQUESTS.md:28` says 6 defects remain (W14, W22–W26). All six are actually FIXED. But the true
open count is **41**. 42% of defect ids (107 of 255) have no ledger row at all, so the file named
"DEFECT LEDGER" is not the master of its own campaign. You cannot answer "what is left" from the
record — that is why this register exists.

### 2. The index is a graph of the namespace, not of the calls

67.2% of call edges are member calls. **0.6% of them resolve.** So `bb_graph` answers "who calls
this" from a table that cannot see `store.save()` — only `save()` called bare. The user-visible
consequence is the one that matters: **91.6% of methods look uncalled**, and `bb_patterns` reports
live code as dead.

The subtlety that decides the wave's budget: the *fixable-now* population is only ~10.7k
(`this.`+owner rule: 10,429; same-file name rule: 262). The other 295k need a **receiver type
inferencer** — a different project. A wave scoped from the headline number would have been months
of the wrong work.

### 3. "The why" is a taxonomy label wearing a sentence

`context` looks fixed: 67.9% populated. It is a template with **1,237 distinct values over 527k
rows**, and `context IS NOT NULL` is **exactly** `source_symbol_id IS NOT NULL` — 0 rows in the
mixed cells. It does not measure enrichment. It measures "did the source resolve."

The most damning single number: **`imports` — 32,994 rows, the edge type that carries module
structure — has `context` on 91 rows (0.3%).**

### 4. Cross-language is not thin, it is absent — and the fixture/test inversion proves it

On aspnetcore (127,562 C# symbols, 4,525 TypeScript, 1.1M edges, indexed here): **930 cross-family
edges = 0.084%**, of which **929 are the C/C++ header graph** — one toolchain under two labels.
**1** real inter-language hand-off. C#→TS: 0. C#→F#: 0. TS→JS: 0.

The inversion that explains why nobody caught it: the mechanism producing 929 of 930 edges
(`include-chain`) is **the only one with no fixture**, while the four mechanisms with fixtures
produce 18 rows, all under `validation/`.

### 5. The verification chain cannot catch a regression today — but not for the reason it looks

The parity gate is genuinely good: it fails hard, standalone, on exactly the right condition
(`FAIL 11/12`, delta 73,049 s). It is defeated by **one line of ordering** — `verify` starts with
`npm run build`.

Worse, and invisible until I ran them: **two gates have been permanently RED** and nobody noticed,
because a red gate that is always red reads as noise. `verify-quality-gate.ts:28` asserts the
string `"bb_health"` appears quoted in a file that lists 16 tools **unquoted** — constant-false.
`verify-deletion-safety.ts:32` asserts a surface size of `10` when it has been **16** for months.

And the one real integration suite — `test/indexing-lifecycle/run-all.ts` — has **4 failing suites
/ 7 assertions** and is reachable from **no npm script**. The indexing regressions are sitting in a
harness nobody runs.

### 6. Every lane independently found the same defect class: a claim that stops one layer short

- `context` asks "did the source resolve", reported as "is there a why".
- `confidence` is `0.9` on 60% of edges, read as evidence strength.
- `visibility` is `|| "public"` on 80,781 data symbols, read as "exported".
- `gravity_score` is complexity×visibility, read as centrality by four ranking surfaces.
- `source_text` 20.4% is by design, and the design makes `CompletableFuture` unsearchable.
- The parity gate asks "is dist newer than src", while `verify` rebuilds dist first.

**The campaign's own diagnosis was right and it is still happening.** The wave should not chase
bugs; it should make each of these fields either measure the thing or stop claiming it.

---

## PART 2 — THE REGISTER (every id, with its owner)

**78 distinct ids.** Each links to its lane file for the full evidence and the command.

Legend: **P0** ships a false statement to a user · **P1** documented capability absent ·
**P2** a number is wrong · **P3** dead weight.

### P0 — the product currently says false things (8)

| id | what | number | file |
|---|---|---|---|
| `SEM-1` | keyless `bb doctor` exits 1 and prints the retired 50-dim sentence | exitCode=1 | [sem-embed](<corpus-root>/mcp/backbencher-brain/docs/index-integrity/review-2026-12-04/sem-embed.md) |
| `EN-1` | `context` is a template sold as a why | 1,237 distinct / 526,961 rows | [enrich](<corpus-root>/mcp/backbencher-brain/docs/index-integrity/review-2026-12-04/enrich.md) |
| `EN-2` | external targets narrated "unresolved" | 37,664 rows | enrich |
| `SC-16` | `visibility` is an initialiser read as "exported" | 80,781 / 80,781 non-code | [schema](<corpus-root>/mcp/backbencher-brain/docs/index-integrity/review-2026-12-04/schema.md) |
| `SC-13` | `gravity_score` is visibility×complexity sold as centrality | 100% populated, 4 consumers | schema |
| `SEM-2` | `bb index` headline counts all embedding rows | prints 30,508 vs 10,373 usable (**2.94×**) | sem-embed |
| `DT-1`/`DT-2` | two docs promise a **deleted** local fallback | `embeddings.md:5` (DT-1), `BB_ASK.md:248` (DT-2) | [docs-reconcile](<corpus-root>/mcp/backbencher-brain/docs/index-integrity/review-2026-12-04/docs-reconcile.md) |
| `SEM-4` | a gate **enforces** the wrong contract | `verify-doctor.ts:88-91` | sem-embed |

### P1 — documented capability that does not exist (11)

| id | what | number | file |
|---|---|---|---|
| `XL-1` | http-contract cannot fire on ASP.NET — no endpoint resolution | 541 routes + 7 fetches → **0** | [crosslang](<corpus-root>/mcp/backbencher-brain/docs/index-integrity/review-2026-12-04/crosslang.md) |
| `XL-2` | generated-code misses C#'s real convention | 16 `.g.cs` + 25 `.proto` → **0** | crosslang |
| `XL-3` | doc code-blocks become hand-offs | 3 rows | crosslang |
| `XL-4` | two writers, two admission policies | 16 rows | crosslang |
| `XL-10` | ts↔js exemption leaks the probe population | 1,918 rows | crosslang |
| `XL-5` | the firing mechanism has no fixture | 929/930 | crosslang |
| `L-1` | member calls unresolved | 305,447 unbound; 262 + 10,429 fixable | [lead](<corpus-root>/mcp/backbencher-brain/docs/index-integrity/review-2026-12-04/LEAD-FINDINGS.md) |
| `SC-6` | `super_types` 136 → override retargeting inert | 136 of 13,418 classes | schema |
| `SC-26` | security finds 0 of 22 real `src/` spawn sites | 57 leads, 0 in `src/` | schema |
| `SC-1` | `source_text` 20.4% costs real retrieval | 4 tokens → 0 results | schema |
| `L-2` | containment 76.8% dangling | 110,792 non-edges | lead |

### P2 — the numbers are wrong (12)

| id | what | number |
|---|---|---|
| `XL-7` | "1,191 real hand-offs" is a label-boundary count | live 871 → **0** product |
| `EN-4` | `confidence` is a constant | 0.9 = 60.1%, from 121 literal sites |
| `EN-3` | `context` coverage measures source resolution | identity, 0 mixed rows |
| `L-3` | `is_cross_file` wrong on unresolved rows | all unbound `contains` |
| `SC-25` | `partial` does not say which phase died | run 2: parsed 9 of 7,383 |
| `L-4` | 25,805 rows are true double-emission | 51,627 rows are **legitimate** |
| `G-1` | parity gate unfalsifiable in its chain | standalone FAIL 11/12 |
| `G-2` | two gates permanently RED | 16 tools vs asserted 10 |
| `G-3` | 8 live tautologies | `length >= 0` shapes |
| `G-4` | two gates fail open | parse inside `catch {}` |
| `G-5` | a real suite unreachable, 4 suites FAIL | 7 assertions |
| `G-6` | the orphan-gate-finder is orphaned | 55 scripts in no chain |

### P3 — dead weight (12)

`SC-11` `indexed_at` 0/7,383 **and** `is_dynamic` 0/32,978 (two columns, no writer) · `SC-3` `is_setter` 0 /
`is_getter` 2 / `is_override` 7 · `SC-4` `is_declaration` 3 · `SC-10` `api_contract_path` 38 ·
`SC-5` `generic_parameters` 106 · `SC-2` `docstring` 89 · `SC-27` `brain_query_cache` still live ·
`SEM-3..SEM-15` local-embed dead code **62 lines** · **43,669 lines** dead in `src/` ·
**617,708 lines** in 4,056 unreachable `script/` files · **159.1 MB** tracked scratch debris.

**Full per-id detail lives in the six lane files.** This register names them; the lanes prove them.

---

## PART 3 — THE PLAN (revised against the verified 35-item board)

This replaces the earlier draft. The verification pass struck 8 claims and added 4, so scope is
**35 items: 9 P0, 8 P1, 8 P2, 10 P3** — and every one was re-read in source or re-counted at
`e2a330a84`.

### 3.1 The constraint that shapes the plan

`src/ast/parallel-indexer.ts` is **12,055 lines** with **31 resolver `UPDATE` statements**, and the
standing rule makes it **lead-only**. `SC-6`, `L-1`, `L-4` and `XL-4` all route through it or the
two files that read its output (`member-owner-resolution.ts`, `override-retarget.ts`).

**Four of the nine P1 items serialize through one owner.** The plan parallelizes *around* the
resolver — Phase 1 is serial and mine; Phases 2+ fan out across 7 lanes with disjoint files.

### 3.2 The team — 7 lanes + lead, disjoint write scopes

| who | owns (write) | ids | dependency |
|---|---|---|---|
| **lead** | `parallel-indexer.ts`, `member-owner-resolution.ts`, `override-retarget.ts` | `SC-6`, `L-1`, `L-4`, `XL-4`, `SC-16` | **Phase 1, serial** |
| **lane-cli** | `src/cli/*`, `src/setup/*` | `SEM-1`, `SEM-2`+`NEW-2`, `SEM-4`, `NEW-1` | none — can start in Phase 0 |
| **lane-enrich** | `brain-relationship-enrichment.ts`, `lsp/enrichment.ts` | `EN-2`+`NEW-4`, `EN-3`, `EN-4` | none |
| **lane-bridges** | `cross-language-bridges.ts`, `cross-language-evidence.ts` | `XL-1`, `XL-2`, `XL-3`, `XL-10` | none (XL-4 is lead's) |
| **lane-schema** | `schema-ddl.ts`, `brain.sql.ts` | `SC-11`, `SC-27`, drift | **must land before Phase 5 reindex** |
| **lane-ts** | `real-typescript-analyzer.ts` + neighbours | `SC-5`, `SC-2` | none |
| **lane-gates** | `script/verify-*.ts`, `test/indexing-lifecycle/*` | `G-1`, `G-2`, `G-3`, `G-4`, `G-5` | Phase 0 (the chain must be meaningful first) |
| **lane-docs** | 30 wave files, `docs/BB_*.md`, `BOARD.md` | `DT-1`..`DT-16`, the board | Phase 0 |

One language = one permanent lane. `lane-ts` is that lane for TypeScript and is never forked.

### 3.3 Phase 0 — unblock (half a day, lead + lane-cli + lane-gates + lane-docs)

Nothing else may be measured until this lands, because `dist/` is 20h and 20 commits behind.

1. **Rebuild `dist/`** and announce it (lead, alone, verified-quiet window).
2. **Freeze the record:** move the 30 wave files to `docs/index-integrity/waves/` (evidence,
   untouched) and publish **`BOARD.md`** — 2 files, 12 fields, prefixed ids.
3. **The four one-line lies** — `SEM-1` (no-config severity → `info`, exit 0), `NEW-1` (read the
   counts at print time, not 32 hardcoded strings), `DT-1`/`DT-2` (delete the false fallback
   sentence), `SC-16` (stop writing `|| "public"` for non-code symbols — lead, hot file).
4. **Repair the two permanently-RED gates** (`G-1`, `G-2`) so a red gate means something again.

**Stop condition:** keyless `bb doctor` exits **0** and prints no local-vector sentence;
`verify-quality-gate` and `verify-deletion-safety` both PASS against the true count of 16;
parity gate **fails before** the build and passes after.

### 3.4 Phase 1 — resolver core (lead, serial, ~2 days)

The highest-value block, and it cannot be parallelized.

| id | change | stop condition |
|---|---|---|
| `SC-6` | `member-owner-resolution.ts` builds ancestry from `super_types` **only**; add the `extends`/`implements` **relationship rows** as the fallback source | cross-file overrides go **0 → hundreds** on aspnetcore (today 7,005 of 7,005 resolve inside their own file) |
| `L-1` | resolve `this.X` from `owner_symbol_id` | orphan count drops ≥3,000; the 3,301 falsely-dead methods clear |
| `L-4` | dedupe **keyed on `line_number`** | 25,805 duplicate-at-same-line rows gone; the 51,627 legitimate multi-site rows untouched |
| `XL-4` | one admission policy for the gate and the derived-bridge writer | 16 policy-violating rows → 0 |

Then **one reindex** (background, ~54 min measured) so Phase 2 measures real data.

### 3.5 Phase 2 — the 7 lanes in parallel, on the reindexed store

| lane | work | stop condition |
|---|---|---|
| **lane-bridges** | `XL-1` endpoint resolver: compose controller template ∘ action template (**675 composed routes** are the target; 97 already consumable) | aspnetcore C#→TS edges go **0 → hundreds**; if under 50, withdraw the pitch |
| | `XL-2` add `*.pb.cs`/`*Grpc.cs`; `XL-3` require the source file to be code; `XL-10` stop exempting probe scripts | 25 `.proto` produce edges; the 3 doc rows vanish |
| **lane-cli** | `SEM-2`+`NEW-2`: filter to readable dense models; `SEM-4`: flip the gate to assert the *supported* contract | keyless `bb index` summary reports 10,373 not 30,508 |
| **lane-enrich** | `EN-2`+`NEW-4`: pass `target_basis`/`isExternalTarget` into `inferContext` (5-line call-site fix) + branch; `EN-3` stop coupling coverage to source resolution; `EN-4` make confidence mean something | 37,664 "unresolved" external rows → 0; `imports` context > 0.3% |
| **lane-schema** | `SC-11` drop or write `indexed_at`/`is_dynamic`; `SC-27` drop `brain_query_cache` | no column without a writer or a reader |
| **lane-ts** | `SC-5` `generic_parameters` 106; `SC-2` `docstring` 89 | each column has a rate and a reason |
| **lane-gates** | `G-4` wire `test/indexing-lifecycle` and fix its 4 failing suites; `G-3` the 8 tautologies; `G-5` orphan the orphan-finder back in | 24/24 on the lifecycle suite, from a chain that runs it |

### 3.6 Phase 3 — P2 numbers (lane-enrich + lane-bridges + lead)

`EN-3`, `EN-4`, `XL-7` (rewrite the 1,191 claim as the 871 label-boundary count it actually is),
`SC-25` (record *which* phase died), `L-3` (`is_cross_file` on unresolved rows).

**Stop condition:** every figure in the record has a command that reproduces it.

### 3.7 Phase 4 — P3 dead weight (2 lanes)

**43,669 lines** dead in `src/` (2,048 dead exports / 33,663 lines across 199 files + 10 dead
modules / 10,006), **617,708 lines** in 4,056 unreachable `script/` files, **159.1 MB** of tracked
scratch debris → `validation/`, `.scratch-*` into `.gitignore`.

**Stop condition:** repo shrinks by a stated number and `npm run verify` is still green.

### 3.8 Phase 5 — reindex + verify (1 day)

Full reindex, new gates green, `bb health` twice in a quiet window.

**Stop condition:** `BOARD.md` reads **0 open**, and every closed id cites a commit + a command +
the old-vs-fixed numbers.

### 3.9 The instruments — what each one is for

- **Goal** — one, so the wave survives compaction: *"every P0/P1 closed with an old-vs-fixed number
  committed; the record replaced by a board whose ids all resolve."*
- **Todos** — the live board, 35 items, one per id. If this lives only in chat, the wave fails.
- **Team tasks** — one per lane, `write_scopes` set, so overlap is caught before a conflict.
- **7 subagents** — briefed from the lane files, not from a summary.
- **Background jobs** — the reindex, the aspnetcore census, `npm run verify`. Nothing I need inline.
- **One scheduled task** — a daily `bb health` + drift check to catch record rot. Lanes report on
  completion; polling them is waste.
- **bb tools** — `bb_graph`/`bb_impact` before every hot-file edit; `bb_edit` for analyzer changes;
  `bb_index` after each file lands. **`bb_edit` never on `parallel-indexer.ts`** — hand edits plus a
  targeted re-measure, because its edit surface is larger than any AST-bounded tool can promise.
- **Gates** — every fix ships with a gate **I have seen fail**. The ones that matter:
  cross-language population on aspnetcore (pinned to the falsifiable `import-path`/C#→TS arm),
  dense-embedding floor at 10,373, context-is-edge-specific, and dist-parity-before-build.

### 3.10 The rule I hold the wave to

Every fix ships **the old number, the new number, and the command** — run twice in a quiet window.
A fix without a before/after is rejected. And **verify one layer below the claim**: this review
refuted 8 of its own claims at exactly that depth, and so did the record's three biggest.

## PART 4 — WHAT I RECOMMEND YOU DECIDE

Per our standing arrangement, one recommendation each, not a survey.

**1. Cross-language — BUILD THE ENDPOINT RESOLVER, NARROWLY.**
The arithmetic: `XL-1` is one detector in one file, and the corpus is **already indexed**
(aspnetcore, 1.1M edges). The target is falsifiable in a day: 541 real ASP.NET route definitions
should produce hundreds of C#→TS edges; today they produce 0. That single number either creates a
pitch or ends the question. If it lands under ~50 edges, withdraw the claim in `Step 4` and ship the
C/C++ header graph as what it is. **Do not fund this as a research project — fund it as one
detector with a pass/fail gate (G2).**

**2. Record first — YES, freeze and rebuild the board in Step 0.**
41-open vs 6-open is the reason nobody could answer "what is left". If the wave starts from the old
record, day 3 will rediscover this. The board is 2 files, 12 fields, and one gate that fails when a
wave file contains an id the board lacks.

**3. `brain_taint_flow` — KEEP it. `brain_query_cache` — DROP it.**
Two lanes independently reached "keep" for the taint table (emptiness is declared, rollback proven,
0.3.0 removal condition written). `brain_query_cache` is the dangerous shape: removal already
declared in both DDLs while the table still lives in the store with 3 indexes. Dropping it is a
migration, not a code change, and belongs in Step 6.

---

## PART 5 — WHAT WAS NOT VERIFIED

- **No reindex** — every number is from the store at `b9c52b002`.
- **No `dist/` rebuild** — so every claim the record inherited through `bin/bb` is about a 20h-old
  bundle. That is exactly why Step 0 exists.
- `npm run verify` was **not** run in full (it rebuilds `dist/`).
- `brain_symbol_content_fts` counts are a shadow-table proxy — this node's `sqlite3` lacks fts5, so
  `MATCH` correctness is unproven.
- The 1,182 / 1,186 / 1,187 / 1,191 figures are **unreproducible**: they describe a store snapshot
  (783,725 edges) that no longer exists. `T4` is moot, not merely unresolved.
- Anything marked "NOT MEASURED" in a lane file — each states its own reason.
