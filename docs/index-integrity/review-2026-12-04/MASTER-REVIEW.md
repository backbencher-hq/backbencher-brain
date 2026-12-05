# MASTER REVIEW — the index, and the plan for the wave

**Date:** 2026-12-04 · **Repo:** `backbencher-brain` @ `main` (`7306597d6`) · **Mode:** REVIEW ONLY.
No `src/` was modified, no `bb index` was run, `dist/` was not rebuilt. Every number came from
SQL against the live store or from reading source; nothing was taken from the committed docs
on trust.

**Lane reports (the evidence):**
[lead](<corpus-root>/mcp/backbencher-brain/docs/index-integrity/review-2026-12-04/LEAD-FINDINGS.md) ·
[sem-embed](<corpus-root>/mcp/backbencher-brain/docs/index-integrity/review-2026-12-04/sem-embed.md) ·
[crosslang](<corpus-root>/mcp/backbencher-brain/docs/index-integrity/review-2026-12-04/crosslang.md) ·
[enrich](<corpus-root>/mcp/backbencher-brain/docs/index-integrity/review-2026-12-04/enrich.md) ·
[schema](<corpus-root>/mcp/backbencher-brain/docs/index-integrity/review-2026-12-04/schema.md) ·
[docs-reconcile](<corpus-root>/mcp/backbencher-brain/docs/index-integrity/review-2026-12-04/docs-reconcile.md) ·
[gates](<corpus-root>/mcp/backbencher-brain/docs/index-integrity/review-2026-12-04/gates.md)

**3,407 lines of evidence. ~90 distinct defect ids. 7 independent lanes.**

---

## 1. The verdict, and why it is different from what the record says

The committed record says: Wave 1 closed at **0 open** of 128, and `REQUESTS.md` says 6 defects
remain (W14, W22–W26) — **all six of which are actually FIXED.** So the record is wrong, but in
the *optimistic* direction.

The measured reality:

| what the record says | what the store says |
|---|---|
| "campaign closed, 0 open" | **41 open** (floor 32) — `docs-reconcile`, 42% of ids have no ledger row at all |
| `context` 68.34% "✅ FIXED — the why" | 67.9% non-NULL but a **1,237-value template**; `context IS NOT NULL` ⟺ `source_symbol_id IS NOT NULL`, **perfect correlation, 0 mixed rows** |
| cross-language "18 of 1,191 real hand-offs, PARTIAL" | **0 product hand-offs**; on a real 7-language repo, **1** real hand-off in 1.1 M edges |
| "vectors 99.8873% coverage" | **4.77%** dense (10,373 / 217,481) — **85 pp** off |
| "tables filled / verified" | `indexed_at` **0/7,383**, `is_dynamic` **0/32,978**, `is_setter` **0**, `visibility` **80,781 rows are an initialiser** |

**41 open defects is 6.8× the record's own claim.** That is the headline, and it is good news in
one sense: the work is knowable now, because every one of them carries a number.

### The three sentences that capture the review

1. **The call graph resolves names, not calls.** 67.2% of call edges are member calls; **0.6%** of
   them have a target. 91.6% of methods look uncalled. The user-facing consequence is that
   `bb_patterns` reports live, called functions as dead code.
2. **The "why" is a taxonomy label.** `context` is a template of columns already stored, and
   `imports` — the edge type where a why matters most — has it on **91 of 32,994 rows (0.3%)**.
3. **Cross-language, as an inter-language feature, does not exist yet.** On aspnetcore —
   127,562 C# symbols, 4,525 TypeScript, indexed and real — 929 of the 930 cross-family edges are
   the C/C++ header graph, i.e. one toolchain under two labels. **C#→TS: 0. C#→F#: 0. TS→JS: 0.**

---

## 2. The board — every open item, ranked by what it costs the product

Severity: **P0** = ships a false statement to a user · **P1** = capability documented but absent ·
**P2** = correctness of a number · **P3** = hygiene/dead weight.

### P0 — the product currently says false things

| # | id | what | the measurement | file |
|---|---|---|---|---|
| 1 | SEM-1 | keyless `bb doctor` **exits 1** and prints the retired 50-dim sentence | exitCode=1; two mechanisms: `no-config` severity stays `fail` → `healthy=false` → `exit 1`; string comes from stale `dist/` | `doctor.ts:298`, `index.ts:1447` |
| 2 | EN-1 | `context` is a template sold as a why | 526,961 rows → **1,237** distinct, 0.7% name the target; the writer's own comment says "neither name goes into the sentence" | `brain-relationship-enrichment.ts:1230` |
| 3 | EN-2 | external targets narrated **"unresolved"** | **37,664** rows say unresolved; they are `target_basis='external'`; no `external` branch in the head clause | `enrichment.ts:1276` |
| 4 | SC-W | `visibility` is an initialiser read as a fact | **80,781/80,781** non-code symbols are `'public'` via `|| "public"`; `doc-engine.ts:1313` calls that "exported" | `parallel-indexer.ts:5641` |
| 5 | SC-G | `gravity_score` is visibility×complexity sold as centrality | 100% populated; feeds `bb_visualize` node size, `bb_doc` order, graph root pick, IDE symbols | `parallel-indexer.ts:5647` |
| 6 | SEM-2 | `bb index` headline counts **all** embedding rows | prints **30,508** where usable is **10,373** — **2.94×**; a keyless run prints 100% tfidf | `cli/index.ts:555` |
| 7 | DT-1 | two docs promise a **deleted** local fallback | `BB_ASK.md:248`, `indexing/embeddings.md:5` name `local-embed.ts` as truth; its own body says it was removed, 38 lines below | docs |
| 8 | SEM-4 | a gate **enforces the wrong contract** | `verify-doctor.ts:88-91` asserts keyless must be `fail` + `healthy===false` — locks in #1 | `script/m32` |

### P1 — documented capability that does not exist

| # | id | what | measurement |
|---|---|---|---|
| 9 | XL-1 | **http-contract bridge cannot fire on ASP.NET** | 541 route attributes, 7 fetch sites → **0 rows**; the detector is implemented and called, but compares exact path literals while ASP routes are relative to a controller template; **no endpoint-resolution step exists** |
| 10 | XL-2 | generated-code misses the real C# convention | `FooGrpc.cs` / `*.pb.cs` not in `GENERATED_CONVENTIONS`; sibling lookup is same-dir only → **0 rows** on 16 `.g.cs` + 25 `.proto` |
| 11 | XL-3 | doc code-blocks become "hand-offs" | **3 rows** bind markdown `code_block.bash` → `src/ast/engine.ts:wasmCleanupHooked` et al.; `deriveSubprocess` never checks the file is code |
| 12 | XL-4 | two writers, two admission policies, same columns | **16** rows survive that violate the gate's own `P02_BRIDGE_PAIRS`; all `xlDerived=1`, written **after** the gate |
| 13 | XL-10 | the ts↔js exemption leaks the probe-script population | **1,918** `src/`↔`script/`+`validation/` rows survive; a declared-pair allowlist cannot tell `import "./widget.js"` from a throwaway `.mjs` probe |
| 14 | XL-5 | the mechanism that *does* fire has no fixture | `include-chain` produces **929 of 930** real cross-family edges and is the one mechanism absent from `FIRED`; its only gate asserts non-empty |
| 15 | L1 | member calls unresolvable | 305,447 unbound; only **262** provable from stored data by name rule, **10,429** by `this.`+owner rule — the rest needs receiver typing |
| 16 | SC-S | `super_types` 136 of 13,418 classes | `override-retarget.ts:68` returns early on empty map → cross-file override retargeting **inert** outside 143 symbols; why 2 of 50 overrides are `first-parent-guess` self-loops |
| 17 | SC-SEC | security pass finds **0 of 22** real `src/` spawn sites | 57 leads, all in `script/`/`validation/`/`ide/`; largest rule is `typescript.cmd.child_process` |
| 18 | SC-R | `source_text` 20.4% costs real retrieval | 4 tokens verified present at HEAD return **0** rows (`CompletableFuture`, `itertools`, `plaintext`, `tree-sitter-matlab.wasm`) — they live only in excluded `constant` initialisers; controls return 5 and 12 |
| 19 | L2 | containment is 76.8% dangling | **110,792** non-edges: json 85,956 (100%) + markdown 24,836 (100%) — inflates a headline number, contributes to no graph |

### P2 — the numbers are wrong

| # | id | what | measurement |
|---|---|---|---|
| 18 | XL-7 | "1,191 real hand-offs" | a **label-boundary** count; the record's own source comment says "genuinely different languages", the register says "real hand-offs". Live re-derivation **871**, product hand-offs **0** |
| 19 | EN-4 | `confidence` is a constant read as evidence | 0.9 = 466,342 (60.1%), 99.94% `usage_contextual`, from 121 literal `confidence: 0.9` sites; **no consumer ranks on it** |
| 20 | EN-3 | `context` coverage measures source resolution | perfect identity: `context IS NOT NULL` ⟺ `source_symbol_id IS NOT NULL`; 248,965 rows unreachable by construction |
| 21 | L3 | `is_cross_file` is wrong on unresolved rows | unbound `contains` rows all store `is_cross_file=1` — the recompute pass only runs on rows it binds |
| 22 | SC-P | `partial` status does not say **which** phase died | run 2: re-walked 7,383, parsed 9, no `postProcessingMs`; only `performance_stats` JSON knows |
| 23 | L4 | 25,805 rows are true double-emission | must key cleanup on `line_number`: 3,648 groups / 51,627 rows are **real** multi-site calls; naive dedupe would destroy them |
| 24 | gates | parity gate unfalsifiable **in its own chain** | real check, standalone **FAIL 11/12** (delta 73,049 s); `verify` = `npm run build && … verify-engine-dist-parity` |
| 25 | G-1 | **two gates are permanently RED and nobody reads them** | `verify-quality-gate.ts:28` asserts `"bb_health"` is quoted in `tool-registry.ts` — it is **not** (file has 16 tools, unquoted), so it is **constant-false**; `verify-deletion-safety.ts:32` asserts surface size `=== 10` when it has been **16** for months. Both verified RED by me |
| 26 | G-2 | **8 live tautologies in the chain** | `length >= 0` shapes at `verify-evidence-governance.ts:68`, `verify-analyze.ts:46,81`, `m35/verify-s2-derived.ts:170`, `m13/verify-visualize-options.ts:217`, `m24/verify-navigation.ts:1246` |
| 27 | G-3 | **two gates fail open** | `m13/verify-analyze-docs.ts:79`, `m13/verify-ask-docs.ts:121` parse inside empty `catch {}` then assert on the initialiser |
| 28 | G-4 | **a real test suite is unreachable and 4 suites FAIL** | `test/indexing-lifecycle/run-all.ts` → **4 suites failing / 7 assertions** (`checkpoint-durability`, `incremental-changed` ×3, `pool-fallback`). `grep -c indexing-lifecycle package.json` → **0**. Verified by running it |
| 29 | G-5 | the gate that finds orphaned gates is itself orphaned | `verify:gate-wiring` is in no chain; 55 npm scripts are in no chain |

### P3 — dead weight (the owner's explicit ask)

| # | what | measurement |
|---|---|---|
| 30 | dead exports in `src/` | **2,048 symbols / 33,663 own lines** across 199 files (+ 8 gate-only modules, 1,404 lines, absent from `dist/`); **10 dead modules = 10,006 lines** — **43,669 lines total in `src/`** |
| 31 | dead scripts | **617,708 lines across 4,056 `script/` files** that no chain and no doc cites (`script/m14/tmp/` alone: 2,056 files / 149,750 lines) |
| 32 | dead columns | `indexed_at` 0/7,383 (**no reader**), `is_dynamic` 0/32,978, `is_setter` 0, `is_getter` 2, `is_override` 7, `is_declaration` 3, `api_contract_path` 38, `generic_parameters` 106 |
| 33 | local-embed dead code | **62 lines** (BASE_WORDS 27 + 3 unused exports + 2 constants); the file's own comment at `:82-86` is false |
| 34 | empty tables | `brain_query_cache` (declared REMOVED in both DDLs, **still live with 3 indexes**), `brain_taint_flow` (0, env-gated `BB_SECURITY_LEGACY=1`) |
| 35 | **tracked scratch debris** | **159.1 MB committed to git** (15 files) — five near-identical **33 MB** PHP gate dumps; `.git` is **883 MB**; **176.9 MB loose at root**; plus **4.4 GB of gitignored `.tmp-*`** |
| 36 | no unit tests in the chain | `test/` = 35 files / 7 real suites, **zero** test framework; the one real indexing suite is unreachable and **4 of its suites FAIL** |
| 37 | stale `dist/` | **20h 17m**, 26 src files newer, **20 commits** behind `bin/bb` — and the parity gate uses `git ls-files`, so an untracked src file is invisible to it |

**Two things the record got right, and I confirm:** the fake-binding guard (`applyP02BindingGates`)
genuinely works — bash-builtin→TS and TS→markdown `Number` collisions measure **0** in all four
live stores; and self-loops are **not** a defect (1,362 of 1,381 are real recursion).

**And one claim of mine the lane corrected:** I had classed cross-language mechanisms as
"declared but absent". That is wrong. **All six are implemented, with real detectors and real call
sites.** The defect is not absence — it is that the two mechanisms that would matter cannot fire on
the corpus that matters, and the one that does fire is the one with no fixture. That is a different
and harder problem: not "write the detector", but "resolve the indirection the detector assumed away".

### 2.1 Two findings that arrived after the first synthesis
**(a) A third live store carries stale pre-fix cross-language rows.** bettercap holds **125**
`is_cross_language=1` rows whose `bridge_mechanism` is the literal **`name-resolution`** — the
retired pre-fix stamp that survives only in comments in the shipping source
(`cross-language-evidence.ts:14,24`). Its `brain_index_status` records **no cross-language phase
at all**. So those 125 rows are artifacts written before the fix and never re-derived, sitting in a
store a user may query today. SampleApp has the same shape (1,769 rows). This means the
"20 marked edges" figure is not a property of the product — it is a property of *this* store being
re-indexed and the others not.

**(b) 97.7% of real cross-family rows carry no mechanism.** Of the 871 cross-family rows in this
repo, **851 have no `bridge_mechanism`** — they were bound by the ordinary resolver and merely
happen to cross a language label (`script/` 712 · `validation/` 125 · `src/` 17 · `test/` 15 ·
`docs/` 2). Only 20 carry evidence. So the population the product counts and the population it can
*explain* differ by two orders of magnitude, and the record's "1,191" was neither.

---

## 3. What I got WRONG in this review, and corrected

Recording these because the campaign's rule is that a withdrawal is a result.

| my claim | refuted by | the truth |
|---|---|---|
| `context` is *stale* — 527k strings claim "unresolved" on bound rows | measurement | **0 rows.** The writer is careful; my hypothesis was wrong |
| member calls: 305,447 unbound ≈ a defect count | measurement | only **262** provable by name, **10,429** by owner; the rest needs a type inferencer — a different project |
| 1,438 self-loop rows are reconstruction artifacts | measurement | **1,362 are real recursion** |
| "11,756 groups distinguishable only by line_number" | precise re-count | polarity **inverted**: 11,756 are the ones duplicated *at the same line*; **25,805** excess rows, and 51,627 rows are legitimate |
| "2 real `src/` hand-offs" (a lane's correction to me) | one layer down | both are **markdown prose binding to `src/`** — the fake-binding bug, not a hand-off |

Five corrections. The pattern is consistent: **the first reading of a number was wrong about as
often as the record was** — which is exactly why the lane reports carry commands, not conclusions.

---

## 4. THE PLAN — how I will run this wave

The owner asked for a plan for using the tools. Here it is concretely, then the ordering.

### 4.1 The constraint that shapes everything

`src/ast/parallel-indexer.ts` is **12,055 lines** and holds **31 resolver `UPDATE` statements**.
Under the standing rule it is **lead-only**. Items 13, 14, 23 and most of 12 route through it.
**Four of the top-16 defects serialize through one file and one owner.** Any plan that assumes
parallelism across the resolver is wrong; the plan must parallelize *around* it.

### 4.2 The structural decision: 8 lanes, but only 2 file scopes

The measured fixable population splits cleanly:

| scope | owner | items | why it can be parallel |
|---|---|---|---|
| **resolver core** (`parallel-indexer.ts`) | **lead only** | 10,429 `this.` edges, super_types writer, dedupe, XL-4 gate/writer unification | serial by rule; each change is one `UPDATE` + one measurement |
| **copy/enrichment** (`brain-relationship-enrichment.ts`, `lsp/enrichment.ts`) | 1 lane | EN-1/2/3/4, layerFlow, dead keys | disjoint file, no resolver dependency |
| **bridges** (`cross-language-bridges.ts`, `cross-language-evidence.ts`) | 1 lane | XL-1/2/3/5/6 | disjoint file; **XL-1 is the product decision** |
| **analyzers** (`real-*-analyzer.ts`) | 2 lanes by language (one language = one permanent lane) | is_override/getter/setter/docstring/generic_parameters emission | disjoint files by construction |
| **CLI + doctor** (`cli/*`, `setup/*`) | 1 lane | SEM-1..SEM-15, three honest states | disjoint; **highest user-visible value** |
| **schema/migration** (`schema-ddl.ts`, `brain.sql.ts`) | 1 lane | dead columns, `brain_query_cache` drop, drift | disjoint, but **must land before any reindex** |
| **docs truth** (30 files + `docs/BB_*.md`) | 1 lane | DT-1..DT-16, the board replacement | fully disjoint, zero code risk |

That is **7 lanes + lead**, inside the 8 slots, with **no two lanes sharing a write file**.

### 4.3 The tool plan — what each instrument is for

- **Goals** — one goal for the wave, objective: *"every P0 and P1 item closed with an old-vs-fixed
  number committed; the record replaced by a board whose ids all resolve"*. Because the wave is
  multi-day and will survive compaction.
- **Todos** — I will run the todo list as the **live board** (one item per numbered defect above,
  34 items), because the wave fails if the list lives only in a transcript.
- **Team tasks** — one per lane, with `write_scopes` set to the file scope above, so overlap is
  detectable *before* it happens rather than after a merge conflict.
- **Six parallel subagents** — the file-scope split above. The lane briefs will be the lane
  reports themselves; that is what these 3,407 lines are for.
- **Background jobs** — for the long measurements only: the reindex (~54 min measured
  `totalWallMs` 3,224,479), the aspnetcore cross-language census, the `npm run verify` chain.
  Never for anything I need to read inline.
- **Scheduled tasks** — **not** used for lane supervision (lanes report on completion). One
  scheduled task only: a daily `bb health` + drift check to catch record rot while the wave runs.
- **bb tools** — `bb_graph`/`bb_impact` on the resolver symbols before every hot-file edit (they
  answer from the store I am about to change, which is the only cheap regression oracle here);
  `bb_edit` for analyzer changes; `bb_index` after each file lands so the next measurement is
  cheap. **`bb_edit` never on `parallel-indexer.ts`** — that file gets hand edits + a targeted
  re-measure, because its edit surface is bigger than any AST-bounded tool can safely promise.
- **Gates** — every fix ships with a gate that I have **seen fail**. The gates lane proposed 7;
  the three that matter most are: cross-language population on aspnetcore, context-is-edge-specific,
  and dist-parity-before-build.

### 4.4 The ordering — 7 steps, each with a stop condition

**Step 0 — freeze the record, rebuild `dist/` (30 min).** Rebuild and announce it; every
subsequent CLI measurement is meaningless before that. Move the 30 wave files to
`docs/index-integrity/waves/` (evidence, untouched) and publish **one** `BOARD.md` from the 34
items above. Fix the 4 one-line user-facing lies (SEM-1, DT-1, EN-2, SC-W) in the same window —
they are cheap, independent, and stop the product lying while the wave runs.

**Step 1 — the resolver's free win (1 lane-day).** Resolve the **10,429** `this.X` edges from
`owner_symbol_id`. Done when: `bb_patterns` orphan count drops by ≥3,000 and the 3,301 falsely-dead
methods lose that status. *No new inference required — the constraint is already stored.*

**Step 2 — the constraint writers (2 lanes, parallel to Step 1's measurement).**
`super_types` + `is_declaration` + `is_override`/`getter`/`setter` emission in the top-3 language
analyzers. Done when each column has a rate and `override-retarget.ts` stops returning early.

**Step 3 — CLI and the three honest states (1 lane, highest user value).** SEM-1…SEM-15. Done
when a keyless `bb index` and `bb doctor` **both exit 0**, print no local-vector sentence, and the
closing summary reports what exists rather than what was attempted.

**Step 4 — the cross-language decision (lead + 1 lane).** This is the fork in the road, and the
review says the owner must decide it. Two honest options:
  - **(a) Build endpoint resolution** — compose controller template ∘ action template, so
    541 ASP.NET routes produce real edges. One detector, measurable, ~2 days. Turns XL-1 from
    "cannot fire" into "fires on the canonical corpus".
  - **(b) Withdraw the pitch** — stop claiming cross-language and ship the C/C++ header graph as
    what it is.
  **My recommendation is (a), narrowly**: it is the only item in the review that could move the
  product's differentiator from 930→thousands of edges on a corpus we already have indexed, and it
  is one file. If it does not reach a real number, (b) becomes the honest answer.

**Step 5 — enrichment's "why" (1 lane).** Not a template fix — a **redesign**: decide what a
per-edge why would even contain, then write it. Done when `COUNT(DISTINCT context)/COUNT(context)`
clears a floor and `imports` stops being 0.3%.

**Step 6 — the honesty sweep (2 lanes).** Dead columns dropped or given producers; `brain_query_cache`
dropped from the live store; `source_text` kind rule re-asked per (kind, language); the 159 MB of
tracked debris moved to `validation/` and `.gitignore`d; `dist/` parity gate moved before the build.

**Step 7 — reindex + verify.** Full reindex (background, ~54 min), then the new gate set green,
then `bb health` twice in a quiet window. Everything measured before Step 0 is invalidated by the
reindex — that is stated here so nobody re-uses these numbers as a baseline.

### 4.5 The rule I will hold the wave to

Every fix ships **with three things**: the old number, the new number, and the command that
produced both, run in the same quiet window. A fix without a before/after is rejected. And —
the lesson of this review — **the fix must be verified one layer below its own claim**, because
five of my own first readings, and the record's `context`/`cross-language`/`vectors` claims, were
all wrong at exactly that depth.

---

## 5. What I recommend you decide before the wave starts

1. **Cross-language: build the endpoint resolver, or withdraw the pitch?** (§4.4 Step 4.) This is
   the only strategic decision in the list; everything else is repair.
2. **Does the wave fix the record first?** My recommendation: yes, Step 0 — 30 files of evidence
   freeze into one board. The 41-open vs 6-open gap is the reason nobody could answer "what is
   left", and it will happen again on day 3 of the wave if the board is not rebuilt first.
3. **Is `brain_taint_flow` kept or dropped?** Two lanes independently recommended **keep** (the
   emptiness is declared, a rollback path is proven, a 0.3.0 removal condition is already written)
   while `brain_query_cache` is the dangerous shape — removal already declared, store still live.
   I agree, and it is a one-line decision for you.

---

## 6. Method — what was NOT verified

- **No reindex.** All numbers are from the existing store at `7306597d6`.
- **No `dist/` rebuild**, so every claim the record inherited through `bin/bb` is a claim about a
  20-hour-old bundle. This is why Step 0 exists.
- `npm run verify` was **not** run in full (it rebuilds `dist/`, which the review forbids).
- `brain_symbol_content_fts` row count is a shadow-table proxy — this node's `sqlite3` has no
  fts5, so `MATCH` correctness is unproven.
- The 1,191 / 1,186 / 1,182 / 1,187 import figures are **unreproducible** — they describe a store
  snapshot (783,725 edges) that no longer exists; the live store is 775,926. The lane correctly
  refused to reconstruct it without a reindex.
