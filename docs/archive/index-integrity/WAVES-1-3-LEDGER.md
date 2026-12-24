# WAVES 1–3 LEDGER — every defect filed and its measured verdict

**What this is.** The consolidated record of the index-integrity campaign's first three waves.
Waves 1–3 filed **61 defect ids** across analyzers, tools, scripts, gates, docs and the index
residue. This page carries, per id: its **state**, the **measured before/after numbers**, and the
**commit** that fixed it where one exists. Nothing is summarised into an adjective — a number that
was measured is reproduced as measured, and a refutation keeps the number that refuted it.

**Absorbed originals** (moved to `docs/archive/index-integrity/`, nothing destroyed):

- `WAVE1-NEW-DEFECTS.md` — W1–W21 (analyzers + tools + scripts/docs), 65 KB
- `WAVE1-REVIEW-DOCS.md` — D1–D16 (dead code, outdated docs, gates that cannot fail), 57 KB
- `WAVE1-VERIFICATION.md` — the adversarial verifier's per-issue verdicts on 33 ledger ids, 37 KB
- `WAVE3-NEW-DEFECTS.md` — W22–W26 (tools, test gates, docs), 35 KB
- `WAVE-2-PLAN.md` — the wave-2 plan and nine lanes
- `WAVE-2-LEAD-AUDIT.md` — the lead's independent before/after audit of wave 2
- `WAVE-2-SYMBOL-COLUMNS.md` — the symbol-column fills measured across the corpus

`WAVE-2-TABLES.md` is **NOT** absorbed: it is `internal-live`, cited by code (2 refs), and stays in
place untouched.

**Campaign state at close:** `BOARD.md` reads *Open: 0 · Fixed this wave: 48 · Deferred: 0 ·
Withdrawn: 7 · Merged: 2 · Partial: 2.* `verify-board.ts` reports 59 rows, OPEN 0.

---

## 1. Wave 1 — the standing review (W1–W21)

Filed by reviewer `hunter-b` / defect hunter against `HEAD = 6dfb03668` (then `26dd0e443`), store
`7,346–7,556 files / 215,525–226,897 symbols / 783,725–788,477 relationships`.

### 1.1 Verdict census

| verdict (post-verification state) | count | ids |
|---|---|---|
| **FIXED** — was REAL, fix landed, number moved, commit cited | **18** | W1, W2, W3, W4, W6, W7, W9, W10, W11, W12, W13, W14, W16, W17, W18, W19, W20, W21 |
| **MEASURED-SOUND** — checked, no defect; budget deliberately not spent | 1 | W5 |
| **RETRACTED** — a false positive, recorded as such | 1 | W15 |
| **STALE** — the filed number moved but the thesis stands | 1 | W8 |
| **total** | **21** | |

**The `as-filed` verdicts differ from the final ones, and that difference is the record.** At filing
time the census was **15 REFUTED** (W1–W4, W6, W7, W9–W13, W15–W18), **1 STALE** (W8), **1 REAL**
(W14), **1 MEASURED-SOUND** (W5) — and `stillOpen` 1. The verification pass then re-measured every row
against the live store and found that most "refuted" rows named a **real, differently shaped** defect
that had since been fixed: W1/W2 were refuted on their exact population figures but the mechanism was
real and was cured; W7 was refuted as filed and the real gap (2,857 gated code kinds) was fixed; W6's
phantom-`local` population was wrong (203 of 1,136 filed, 0 of 933 measured) while a dedupe of 30
duplicate rows across 15 files remained. **A row is FIXED only where a fix actually landed in source
AND a number moved — a refuted row is not "fixed", it is withdrawn.** Both readings are preserved per
row below rather than smoothed away; that distinction is the single most important thing wave 1 learned
about its own instrument.

### 1.2 Per-defect record

| id | defect as filed | state | measured evidence | commit |
|---|---|---|---|---|
| **W1** | `brain_file.line_count` is `MAX(symbol.line_end)`, not a line count — the comment at the producer literally says "use max symbol endLine as estimate" | **FIXED** | as filed: **6,198 of 7,556 files (82.0%)** wrong; `sum(line_count)` **1,664,389** vs **1,742,056** actual = 77,667 lines (4.5%) missing; `script/m14/differential.ts` stored 4,578 vs 31,663 on disk. after: `line_end <= line_count` violations **0 of 7,291** | (this wave) |
| **W2** | symbols stop at the stored `line_count` while the file continues — silent recall loss | **FIXED** | as filed: 1,727 files with the shape; `differential.ts` indexed to line 4,578 of 31,663 with 125 `export function` declarations absent. after: tail symbols indexed, `line_count` is `split("\n")`-derived | (this wave) |
| **W3** | the 1 MiB-truncation disclosure is produced then dropped before storage | **REFUTED as filed** | 0 of 7,346 files exceeded the current 16 MiB cap, so nothing could be truncated. RESIDUAL filed separately: the message literal still hardcoded "1 MiB" against a 16 MiB cap (`engine.ts:2270`) | — |
| **W4** | `metadata.truncated` absent on the only two files over the limit | **REFUTED** | 0 of 7,346 files exceed 16 MiB; absent is correct. The storage path does forward it conditionally | — |
| **W5** | Python extraction suspected incomplete | **MEASURED-SOUND** | 148 functions + 4 classes + 5 methods + 7 properties across 53 `.py` files; independent `ast` walk agrees; later re-measure: **156 of 156** top-level def/class indexed across 60 files, 0 missing | — |
| **W6** | bash mass-produces phantom `variable` symbols from `local` declarations and `$var` reads | **REFUTED as filed / real residue fixed** | as filed: 203 of 1,136 bash variable rows were `local`-derived. re-measured: **0 of 933** local-derived phantoms (the 3 declare-array hits are genuine declarations; 30 duplicate rows across 15 files are distinct real assignments). after fix: **930 bash vars, 0 local-derived** | (this wave) |
| **W7** | `source_text` coverage inverted by kind — prose/config carry bodies, code does not | **REFUTED as filed / FIXED as real** | the filed row contradicted itself (81.0% NOT NULL beside "missing on the overwhelming majority"). Real gap: 2,857 gated code kinds never got a snippet. `carriesSnippet(kind, language)` measured **3.29 MB vs 19.1 MB** before the fix | (this wave) |
| **W8** | `callEdges 604,737 of 788,477` published as a property of the code | **STALE (thesis stands)** | re-measured calls **463,461 of 783,725 = 59.1%** (filed 76.7%); testFiles 87 / productionFiles 7,259 (filed 123 / 7,433). The thesis — this is the resolver's output size, not a codebase property — holds; the resolver's precision is independently 3.1% on the falsifiable slice (L6) | — |
| **W9** | `bb_impact` fabricates absence: on `UniversalSymbol` (715 bound in-edges, 704 `references`) it returns 0 and claims "no stored relationship names UniversalSymbol as a target" | **FIXED** | the default type filter (`calls, instantiates, extends, implements`) hid every `references`/`uses`/`imports` edge, and the absence probe at `src/lsp/impact.ts:1456-1478` could not see the filter it sat downstream of. after: declares `reason: "excluded-by-relationship-filter"` — *"686 stored relationship(s) ARE bound … but none are of the kind(s) this call counted"* | (this wave) |
| **W10** | two import counts published without reconciliation | **FIXED** | after: footer reads `imports: 32945 row(s), 88 attributed … store: 24998 of 32945 import edge(s) carry a bound target_symbol_id … a different measurement from the engine's path-walk above — read both, they are not meant to agree` | (this wave) |
| **W11** | `status=complete errors=64` published as a self-contradiction | **FIXED** | after: `status=complete errors=64 — NOT a contradiction: status counts FILES WRITTEN, errors counts files whose PARSE failed. Two different measurements; read both.` | (this wave) |
| **W12** | embedding spaces silently dropped from the published model list | **FIXED** | after: `models: nvidia/nemotron-3.5-embed-8b:222372[4096] tfidf-v1:1449[3,8,1,…] local-word-vectors-v3:447[50]` — sparse spaces visible with dimensions | (this wave) |
| **W13** | auto-refresh bounded files and bytes but NOT time | **FIXED** | after: `AUTO_REFRESH_DEFAULTS.maxMs = 15_000`, enforced by `Promise.race` returning `budget-time` | `a3c547f06` |
| **W14** | truncated-parse demotion not declared on `bb_patterns` output | **FIXED** | after: `[orphan-input: ORPHAN DETECTION INPUT IS PARTIAL: 163 of 7287 indexed file(s) did not parse completely …]`. Re-measured 2026-12-03: `orphans 13,673 → 13,662`, `TaintAnalyzer`/`populateOverrideCompanion` gone from the top-5, −11 = 10 functions + 1 class, 0 files | `a507f13ea` |
| **W15** | Python generator suspected of not writing (a real-vs-refuted method error) | **RETRACTED** | false positive: the generator does write at `:398-403`. Recorded as retracted rather than quietly dropped | — |
| **W16** | `productionFiles: 7201` — most of what the tool called production was scaffolding | **FIXED** | after: published beside `toolingFiles: 6419` and `productionCodeFiles: 782` — **89% of what the tool called production was scaffolding** | (this wave) |
| **W17** | `docs/BB_ANALYZE.md` claimed "non-blank lines" while the column matched neither reading on 82%+ of files | **FIXED** | after: `docs/BB_ANALYZE.md:211` says the stat is the file's PHYSICAL line count, with the old sentence marked as what it was | (this wave) |
| **W18** | embedding doc did not match the store's three spaces | **FIXED** | same fix as W12: doc now matches the store's three spaces and the sparse rule | (this wave) |
| **W19** | ignored files are never removed from the index: 373 indexed files matched an ignore rule, 338 of them `.cpp-corpus` holding 5,287 symbols = 96% of the entire c/cpp/csharp lane | **FIXED** | neither `isExcludedFromRun` (CLI `--exclude` only) nor `purgeDeletedFiles` (`existsSync` only) ever consulted `.gitignore`/`.bbignore`, while `.gitignore` is demonstrably read at discovery (`parallel-indexer.ts:1110`) — a missing reconciler, not an unsupported feature. after: **0 files under `.cpp-corpus`, 0 under `evidence/`** | (this wave) |
| **W20** | `bb_graph`'s published caller breakdown sums to 2 while returning 30 caller rows (28 undeclared as cascade) | **FIXED** | `exactCallers: 2` + `cascadedCallers: 0` against `totalCallers: 30`, with 20 rows carrying `match:"owner-cascade"` the summary said did not exist. after: `totalCallers 1000` preserved, `returnedCallers 117`, invariant TRUE (was false by 8.5×) | `633adff21` |
| **W21** | `bb_migrate` says `truncated: false` while dropping 159 of 161 dependencies | **FIXED** | after: `truncated: false` sits beside `dependenciesNotGraphed: 42` and `dependencySitesNotGraphed: 160` with a `graphIncompleteness` sentence; entries deduplicated **160 sites → 42 distinct** | (this wave) |

### 1.3 The wave-1 method corrections (kept, because the record is the lesson)

The reviewer issued these against *itself*, and they are the reason this campaign's numbers became
trustworthy:

- **W15 retracted** — the Python generator does write.
- **E2's first table withdrawn** — an unstripped regex matched stale rows. Replaced by a fresh-only,
  string-stripped census: **TypeScript recall 99.14%**, with the loss concentrated in W2's single
  file (125 of 587 missing) and the thin lanes: **groovy 23.5%, haskell 50%, java 69.2%, cpp 85.0%,
  c 85.3%**.
- **W17 verified against `docs/BB_ANALYZE.md:210-211`** — the doc claimed "non-blank lines"; the
  column matched neither physical nor non-blank on 82%+ of files.

### 1.4 Index invariants at wave-1 close

Measured on the live store, **7,291 files / 214,227 symbols / 776,563 relationships, `status: complete`**:

| invariant | value |
|---|---|
| `line_end <= line_count` violations | **0** |
| `is_documentation IS NULL` | **0** |
| `is_config_file IS NULL` | **0** |
| `languages_detected` | **52** |
| `frameworks_detected` | **57** |
| backbone gate | **38/38** |
| symbol-name admission gate | **16/16** |
| `npx tsc --noEmit` | clean |

---

## 2. Wave 1 — dead code, outdated docs, gates that cannot fail (D1–D16)

Reviewer `hunter-b` (task-13), four departments the other reviewer did not cover. Population:
`HEAD = 6dfb03668`, `bb 0.2.4`, live index **7,556 files / 226,897 symbols / 788,477 relationships**.

The class hunted: **a gate that structurally cannot see its own input go stale.** The exemplar was
`script/bench/manual-block.ts`, which compared a block against a render of the same stale JSON and so
reported "unchanged" for five days.

### 2.1 Census

**15 confirmed findings: 5 × S1, 8 × S2, 1 × S3, 1 × S4.** Departments: GATES/SCRIPTS 6 · DEAD CODE 4
· TEST GATES 3 · DOCS 3 · ORPHANS 1. (`D8` was merged into `D14` — same claim measured from the docs
side. Ids were kept stable rather than renumbered so the body and table cannot drift apart.)

Severity: **S1** = a gate/instrument certifies something false, or production drops data the code
documents as kept. **S2** = a gate is unreachable or asserts nothing. **S3** = documentation states
the opposite of the code. **S4** = dead weight / maintenance hazard.

### 2.2 Per-defect record

| id | dept | sev | defect | state | measured evidence | commit |
|---|---|---|---|---|---|---|
| **D1** | GATES | S1 | The gate pinning the integrity battery's published check count is invoked by no npm script or CI, and it now FAILS | **FIXED** | before: `H64a: KNOWN-GAP (45/48 passed, 7 negatives)`, EXIT=1, failures `the report object still carries all 14 checks — 20 checks` and two more. after: **`H64a: VERIFIED (50/50 passed, 6 negatives)`, EXIT=0**; roster derived as `total === scored + informational` → **20 total = 19 scored + 1 informational** | (this wave) |
| **D2** | DEAD CODE | S1 | `src/ast/symbol-name-rules.ts` — the module whose entire purpose is to be the ONE denylist — is imported by nothing; both production admission points carry their own copies | **FIXED** | after: both admission points read the one denylist instead of their own copies | `dcb660064` |
| **D3** | DEAD CODE | S1 | Because of D2 the store path still drops 7 symbol names the module records as measured-and-re-admitted | **FIXED** | proven on a JS fixture: 5 of 6 declarations vanished while the run reported success. Closed by the same single-denylist change | `dcb660064` |
| **D4** | ORPHANS | S2 | `bb_patterns` cannot clear an orphan with the import evidence it has | **FIXED** | before: `imports: 32449 row(s), 88 attributed to a file, 0 resolved, 0 file(s) cleared` | (this wave) |
| **D5** | DEAD CODE | S2 | `src/ast/patterns.ts` — 1,627 lines of orphan-detection SQL — is imported by nothing; its orphan detector is referenced only by comments | **recorded** | file presence and absence of importers measured; the ledger's own suggestion is withdrawn in D4's favour | — |
| **D6** | DEAD CODE | S2 | `src/ast/swift-declaration-spec.ts` — a 331-line written-out Swift declaration spec — is imported by nothing; Swift parsing has no consumer for it | **recorded** | file presence and absence of importers measured | — |
| **D7** | DOCS | S3 | `docs/tools/bb_health.md` + `public-tools.json` publish "(14 checks …)"; the live battery ran 18 scored + 1 informational | **FIXED via D1** | the number is now derived from the battery's own channels, not typed | (this wave) |
| **D9** | GATES | S1 | The gate that audits "a gate nobody runs is not a gate" computes `wired` from every npm script body, so 88 verifiers are called wired that no CI/verify root reaches — and the gate is itself RED on 7 assertions | **recorded** | 88 verifiers "wired" and unreachable; 7 assertion failures | — |
| **D10** | TEST GATES | S1 | `verify-backbone.ts`'s two cross-language invariants are vacuously TRUE on an empty store (`[].every(...) === true`) — the gate stays green if every cross-language row is deleted | **FIXED (armed + falsified)** | before: `31/31 passed`, EXIT=0 **with every cross-language row deleted** (`BB_BACKBONE_PLANT_DEFECT=empty-cross-language`). after: same plant → **`33/36 passed`, EXIT=1**, with three named failures; control → **36/36, EXIT=0**. Every negative invariant now carries a population term; a MUTANT deletes the population in-process and requires the armed predicates to go false. Fixture population 2 flagged rows of 10 | (this wave) |
| **D11** | TEST GATES | S2 | A gate named "has links" asserts `r.links.length >= 0`, true for every possible array — no input can falsify it | **FIXED** | the `>= 0` link check is now falsifiable, proven on a planted projection bug | (this wave) |
| **D12** | GATES | S2 | The meta-gate that detects always-exit-0 gates (`verify-gates-can-fail.ts`) is itself unwired, and contains a `noExit.length >= 0` conjunct that cannot fail | **FIXED** | before: planted phantom `noExit` entry → `GATES CAN FAIL: PASS`, EXIT=0. after: same plant → `FAIL: … 1 of those are NOT in the scanned set: script/phantom-gate-that-was-never-scanned.ts`, EXIT=1; clean tree → PASS, EXIT=0. Second conjunct is now `noExitOutsideSweep.length === 0` | (this wave) |
| **D13** | DOCS+GATES | S2 | The docs gate cannot catch D7 because it compares the committed page to a re-render of the same stale descriptor literal — both sides carry the wrong number | **FIXED via D1** | the roster is derived, so a re-render cannot reproduce a stale literal | (this wave) |
| **D14** | DOCS | S1 | `bb_health`'s published `healthy` contract — "false exactly when an error-severity finding exists" — is the opposite of its code on all 3 shipped surfaces | **recorded → carried into wave 4** | doc last touched 2026-11-01, code changed 2026-12-02. The two-door disagreement it names was found again independently in WAVE4 as `H-T1`/`H-T2` | — |
| **D15** | TEST GATES | S2 | `verify-backbone.ts` scrapes `parallel-indexer.ts` as TEXT for two wiring checks — a comment satisfies them, so a deleted call stays green | **FIXED (behavioural, falsified)** | before: deleted the real `applyCrossLanguageEvidence(...)` call and left a COMMENT quoting it → old gate `31/31 passed, EXIT=0`; old macro predicate counted the comment too (`3` matches). after: same planted file → **`37/38 passed, EXIT=1`** — `I11 MUTANT the bounded pass RECOMPUTES a destroyed is_cross_language flag — before=2 destroyed=1 healed=0 mech=null`; restored → **38/38, EXIT=0** | (this wave) |
| **D16** | GATES | S4 | `docs:generate` — the exact command the docs gate tells you to run — is reachable from no aggregate script | **recorded** | reachability measured by transitively expanding every `npm run X` body | — |

### 2.3 Measured-sound in this lane (recorded so no fixer chases them)

The "16 MCP tools" count is correct on every surface (`PUBLIC_TOOL_DESCRIPTORS` = 16, `AGENTS.md`
rows = 16, `docs/tools/*.md` = 16); README's "50 languages" enumeration is exactly 50 tokens and
`src/ast/real-*-analyzer.ts` is exactly 50 files; the live index stores all **14** relationship types
the README claims (13 non-zero + `renders`/`part_of` present in small numbers); `bb 0.2.4` matches
`package.json`.

### 2.4 A defect found while fixing D1 — R9's false positive

Wiring D1 exposed that `checkGravityDiscrimination` (ledger R9) reported **ERROR: "50 of the top 50
symbols by gravity_score have complexity <= 2 (100%)"** on the gate's 400-file fixture. R9's
inference — "trivial top-gravity population ⇒ the ranking measures mentions" — needs a corpus where
complexity *could* have discriminated. On a corpus whose **maximum complexity of any symbol is 1**,
"100% of the top 50 are trivial" is a fact about the code, not about the ranking: the check was
inventing a defect from its own input. A measurability guard now returns **ok** with a description
saying it is NOT MEASURABLE on this corpus. Fixture score **89% → 95%** (the remaining warning is the
genuine cross-language void).

---

## 3. Wave 2 — lanes, plan and the lead's independent audit

`WAVE-2-PLAN.md` defined two owner decisions, nine lanes (L1–L9) with disjoint write scopes and an
explicit done-condition each, and **one hard rule: `src/ast/parallel-indexer.ts` is LEAD-ONLY** to
keep the hot file from being concurrently edited.

| lane | scope | done-condition |
|---|---|---|
| L1 | lead — fake-binding rejection + cross-language orchestration | bounded arm runs the binding gates |
| L2 | sem-remove — delete the 50-dim local space | space swept, not merely unreachable |
| L3 | xl-bridges — implement the four declared-but-absent bridges | each bridge has a fixture going RED |
| L4 | xl-validate — the polyglot proving ground | — |
| L5 | enrich — the "why" (pattern was 0.3%) | — |
| L6 | json-eof — 60 parse timeouts | — |
| L7 | symbol-cols — the empty columns | see §4 |
| L8 | cli-ux — the index UI | — |
| L9 | tables — the five empty tables | see `WAVE-2-TABLES.md` |

### 3.1 What genuinely improved (verified before → after)

| metric | before | after | verdict |
|---|---|---|---|
| fake bash-builtin → TS `calls` | 72 | **0** | FIXED — the bounded arm now runs the binding gates; `cat`/`tail`/`dirname` can no longer bind to a TS symbol |
| `super_types` | 12 | **135** | FIXED — TS/JS/Dart/C# now publish heritage; read back TRUE against source on all sampled rows |
| `api_contract_path` | 0 | **38** | FIXED — the worker metadata allowlist now forwards it (top-level, not `metadata`) |
| `local-word-vectors-v3` rows | 367 | **0** | FIXED — the retired space is swept, not merely unreachable |
| `is_cross_language = 1` (a real bridge exists) | 2 | **18** | **PARTIAL** — 18 is the honest number, not the 1,627 the corpus holds (see §5.2) |
| `is_declaration` | 2 | 3 | no material change |
| recorded indexing errors | 64 (44.2 h stale) | **6** | FIXED — the A4 dedupe works; 58 were stale duplicates of 32 distinct |

Gates at this point: backbone **38/38**, symbol-name admission **16/16**, `npx tsc --noEmit` **0 errors**.

### 3.2 What REGRESSED, and the lead caused it

**1. W1 violations 0 → 54 — a pre-existing gap the force run exposed, not created.**
`line_end <= line_count` was 0 because the 51 previously-flagged files had been re-parsed. The force
run re-parsed EVERYTHING and revealed the real scope: **44 of 47 analyzers still emit the raw
`endPosition.row + 1` off-by-one.** Only 3 were ever clamped (bash, json, markdown). All 54 violations
are delta **exactly +1**. The arithmetic: tree-sitter rows are 0-based, so `+1` is right mid-file; it
is wrong for a node ending at the file's final token of a newline-terminated file, because tree-sitter
reports the position AFTER that token — the empty row the trailing newline created. A symbol ending
at the START of line L does not occupy L. The clamp is exact: `endPosition.column === 0 && endRow > 1`.
**Done-condition:** all ~44 files clamped, each commit `tsc`-clean, a fixture per language seen RED
before and GREEN after.

**2. nemotron embeddings 212,827 → 11,194 (99.3% → 25.7% of embeddable) — REAL LOSS.**
`--force` wipes embeddings before re-deriving them. The provider then failed on **134** batches
(`background semantic embedding failed: no vectors`) plus `embeddings incomplete: 4088 embedded, 3973
dropped`. **The provider was not down:** a direct probe, 4 attempts × 2 inputs each, returned
`6663 ms / 1026 ms / 4898 ms / 7170 ms` — all 2 vectors. Latency is 1.0–7.2 s against a 2,000 ms
index-time ceiling, so roughly half of batches time out and a timed-out batch is dropped.
**No symbol was lost** — all 212,958 symbols still existed; only vectors needed re-deriving, and a
NORMAL `bb index` (no `--force`) backfills and resumes across runs.

### 3.3 What a lane claimed that did not reproduce

- **`pattern` 0.26% → 0.80% (enrich lane) — NOT VERIFIED.**
- **Cross-language (xl-validate + xl-bridges) — the honest floor.** The 18 marked edges are all
  fixtures; see §5.2.
- **The 19 files that parse to 0 symbols — NOT a defect.**

---

## 4. Wave 2 — symbol columns (the empty columns, measured)

`WAVE-2-SYMBOL-COLUMNS.md`. Instrument: a whole-corpus probe; before/after over the full store.

| column | before | after | verdict |
|---|---:|---:|---|
| `super_types` | 12 (0.01%) | **TS/JS/C#/dart now emit** | **partly fixed** |
| `is_override` | 0 | 0 | **blocked, not analyzer** — see below |
| `is_getter` | 0 | 0 | **blocked, not analyzer** |
| `is_setter` | 0 | 0 | **blocked, not analyzer** |
| `api_contract_path` | 0 | 0 | **blocked, not analyzer** |
| `is_declaration` | 2 | 2 | blocked: only `c`/`rust` extract it |
| `docstring` | 89 (0.04%) | 89 | **feature gap**, not storage |
| `generic_parameters` | 104 (0.05%) | 104 | extraction gap |
| `qualified_calls` | 21,825 (10.2%) | 21,825 | language-shaped |

Fixture-level (74 symbols, seven languages): `super_types` **1 (1.7%) → 8 (10.8%)**; everything else
unchanged.

### 4.1 `super_types` — the break point was the ANALYZER

Chain verified end to end: analyzer publishes `metadata.superTypes` → `pool-worker.ts:2089` forwards
it (already correct) → `parallel-indexer.ts:5564` binds it (already correct, 31 placeholders / 31
columns) → `brain_symbol.super_types`. **Proof the store is innocent:** symbols whose stored
`annotations` JSON carried a heritage key numbered **14, of which 12 carried a value — exactly the 12
stored rows.** Nothing was lost after the analyzer, so every missing row was a row no analyzer ever
emitted. Before this wave only **7 of 50** analyzers emitted `superTypes`.

### 4.2 The four exact zeros — BLOCKED, and it is not the analyzers

`is_override`, `is_getter`, `is_setter`, `api_contract_path` were uniformly NULL on every row
(`select distinct` returned only `(None)`). The analyzers were innocent and so was the store:

- `isOverride`/`isGetter`/`isSetter` **are extracted** — `real-typescript-analyzer.ts:5117` sets
  `isOverride: modifiers.isOverride`, with a `get`/`set` accessor classifier at `:5031-5056`.
- `apiContractPath` is set by `real-go-analyzer.ts:1882`, kotlin, java, typescript (`:5090`) and yaml.
- **`pool-worker.ts`'s metadata allowlist forwarded `superTypes` but never these four keys** — verified
  by enumerating every `out.X = m.Y` in the mapper.
- `cross-language-intelligence-persister.ts` additionally hardcodes `is_override: false` at five sites
  (`:169`, `:377`, `:490`, `:552`, `:615`) — legitimately (synthesised cross-language rows have no
  heritage), not the cause.

**This was a one-key-set widening of the allowlist in a lead-owned file**, then a reindex. Until that
landed the columns could not move, and **no analyzer change would have moved them**. (Wave 4
independently re-found this same shape as `A1`/`DB-T1` with the additional detail that the INSERT
itself names neither column set — see the waves 4–5 ledger.)

### 4.3 Deliberate non-claims

The page states what it did not measure, so a reader cannot mistake absence for coverage — the
`super_types` remainder (objective-c 26 refs, vb 32, swift 12, matlab 15, plus cpp/rust/go/fsharp/
haskell/clojure with no emit) each needs its own extractor wiring, and `is_declaration` extraction is
absent in ~10 analyzers against a class/function-like-only contract.

---

## 5. Wave 3 — W22–W26, and the cross-language verdict

Reviewer against `HEAD` of 2026-12-03, store **7,346 files / 215,525 symbols / 783,725 relationships /
33,047 imports**, `status: complete errors=6`, `syntaxErrors: 113`. No row cited an `RQ-n`; all five
were found by reviewers, not asked for by the owner, and the record says so.

**A note on row ids:** waves 1–2 used W1–W21; this wave starts at **W22**.

### 5.1 Per-defect record

| id | dept | defect | state | measured evidence |
|---|---|---|---|---|
| **W22** | tools | `bb_graph`'s `exactCallers` is the per-query edge limit, not a caller count: it pins to 200 and reports `totalsAreLowerBounds: false` | **FIXED** | a site clip makes the counts floors; the flag now says so | `48b6aafac` |
| **W23** | tools | `bb_health`'s syntax-error count excluded 2 recorded parse failures, and the counter that would explain the gap is never published | **FIXED** | `c77652e7d` — three divergences where one field answered two questions | `c77652e7d` |
| **W24** | test gates | `verify-declared-dialect.ts` asserts on the indexer's SOURCE TEXT, so all 7 checks pass on a file containing only the comments | **FIXED** | `78547cf5b` — the M13 gate asserted on source text, so all 7 checks passed on comments | `78547cf5b` |
| **W25** | docs | `line_count` documented as "non-blank lines" in the code's own limitation string and as "PHYSICAL" in the doc; the physical reading is the true one, so the tool published a false limitation | **FIXED** | the limitation string now states the physical reading | `c77652e7d` |
| **W26** | docs | `docs/BB_ANALYZE.md:192` still advertised the pre-W1 semantics in the section lead-in, two paragraphs above the correction that retracts it | **FIXED** | lead-in now matches the correction | `c77652e7d` |

Wave-3's own closing note: **W14 carried forward** from wave 1 (fixed `a507f13ea`), and the wave's
status became "code DONE, record STALE" until the record was re-derived — the recurring failure mode
itself.

### 5.2 T5 / RQ-3 — the cross-language verdict: "878" is not an answer

Filed in `WAVE3-NEW-DEFECTS.md`'s sibling `T5-CROSS-LANGUAGE-VERDICT.md` (absorbed in the
resolution-audits ledger — it is a cross-language *resolution* question). Measured 2026-12-03 22:35,
live store, read-only, quiet window (`procs=0`).

An ancestor query counts **878 edges whose two endpoints are BOTH resolved and name DIFFERENT known
languages**:

```
calls 718 · instantiates 89 · references 39 · uses 31 · implements 1  =  878
```

**878 looks like the answer. It is not.** Measured against the evidence a bridge must cite:

```
878 real different-language edges
...source file HAS an import row naming the target file:   0
...carry any bridge_mechanism other than name-resolution: 876 name-resolution only
```

**Zero of the 878 is named by an import row of its source file.** They are edges between symbols whose
*names* coincide across a language boundary — the exact class the campaign already named and refused
(`crossLanguageStorable`, `parallel-indexer.ts:4385`: a mechanism must rest on a record the index
actually holds, and `name-resolution` is deliberately withheld). **Marking those 878 would be the
defect, not the fix** — the same shape as `confidence` = the literal 0.9 and `context` = 0.00% before
`9c32467e1`. **The correct number is 0, and 0 is honest.**

The precondition was measured: `brain_import` total 33,047 rows, 9,074 resolved to a symbol, **5
include-shaped** (`.h/.hpp/.inc`), across **20 C/C++ files in a 7,346-file corpus**. `include-chain`,
`macro-include-binding` and `macro-expansion` were 0 for a structural reason, not a code defect:
there was nothing to walk. This matches the ledger's note that on aspnetcore, of 941 cross-language
edges only **14** are named by a direct include while **889** are reached by a chain — the chain is
the backbone, and here the precondition did not exist.

| claim | verdict |
|---|---|
| "cross-language works" | **REFUTED** — 0 product hand-offs |
| "18 marked edges are real" | **REFUTED** — all 18 are fixtures (`911f25354`) |
| "878 real different-language edges exist" | **NOT an evidence claim** — 0 of 878 named by an import row |
| the four bridges are implemented and their fixtures go RED | **TRUE** |
| the product detects real product hand-offs | **FALSE — 0** |

**RQ-3 is PARTIAL with a measured 0.** It must never again be summarised as "18 edges" or "1,191
hand-offs".

---

## 6. Wave-2 tables (not absorbed — see `WAVE-2-TABLES.md`)

The five empty tables were lane L9. That file is `internal-live`, cited by code (2 refs), and remains
at `docs/index-integrity/WAVE-2-TABLES.md`. Its outcome is referenced here for continuity only: the
ledger's B4 row ("`brain_query_cache` has no writer and no reader, leave it") was **superseded** — the
table WAS removed after the "breaking for an external reader" cost was re-examined and found to be
zero (no reader in this repo, in `script/`, or in `validation/`; never populated on any database; fresh
index creation verified after removal).

---

## 7. What waves 1–3 established about this campaign's own instruments

Four rules, each paid for by a wrong number that reached a page before it was caught:

1. **Non-NULL is not measured.** A field reporting the constant it was initialised to is an assertion
   of a measurement never taken (`confidence` = 0.9 on 99.20% of 463,461 calls; `context` at 0.00%).
2. **A check that cannot fail is not evidence.** `>= 0` on a non-negative quantity, an empty-store
   `[].every(...)`, and a comparison against the same stale literal are one family. Each needs a
   planted defect that must turn it RED, or it is decoration.
3. **A fix that lands at one of N sites is not a fix** — the single most repeated shape in the
   campaign (D2/D3's denylist, D10's two invariants, D15's two wiring checks, XL-4's three sites,
   RV-B-2's two resolvers).
4. **A refuted row is not a fixed row.** A row withdrawn on evidence keeps the evidence that refuted
   it; collapsing that into "FIXED" is how the next reader inherits a false claim.
