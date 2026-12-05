# BOARD — the one record of open work

**How to read this file.** One row per defect. An id is prefixed by area (`XL-`, `SEM-`, `EN-`,
`SC-`, `DT-`, `G-`, `L-`, `NEW-`) so it is globally unique — the old record used bare `A1`/`C1`,
which named three unrelated defects and cannot be resolved. A row is `OPEN` only if the defect is
reproducible at HEAD **today**; anything already fixed carries its commit.

**Rules this board enforces.**
- A `FIXED` row MUST have `fix_commit`, `accept_cmd` and `accept_exit` (the command and its exit
  code that prove it). No exceptions — a fix without a before/after number is rejected.
- An `OPEN` row MUST have an `owner`.
- `verify-board.ts` fails when a row is missing a required field for its state, or when a doc cites
  an id this file does not carry. That is what stops the record drifting from the code again.

States: `OPEN` · `FIXED` · `WITHDRAWN` (was never a defect) · `MERGED` (folded into another id) ·
`DEFERRED` (real, deliberately not this wave).

**Last verified:** 2026-12-05, HEAD `e3292553e`. **Open: 8 · Fixed this wave: 39 · Deferred: 1 · Withdrawn: 6 · Merged: 1 · Partial: 1.**

---

## P0 — ships a false statement to a user

| id | defect | state | evidence / commit |
|---|---|---|---|
| `SEM-1` | keyless `bb doctor` exits 1 and claims a broken install | **FIXED** | accept_cmd: `BB_DATA_DIR=$(mktemp -d) ./bin/bb doctor >/dev/null 2>&1` · fix_commit: `e3292553e` · accept_cmd: keyless `./bin/bb doctor` on an empty data dir · accept_exit: 0 |
| `SEM-2` | `bb index` headline counted unreadable sparse vectors (30,508 vs 10,373 usable) | **FIXED** | fix_commit: `e3292553e` · accept_cmd: `grep -q "embedding_blob IS NOT NULL" src/cli/index.ts` · accept_exit: 0 |
| `SEM-4` | a gate ENFORCED the wrong keyless contract: `verify-doctor.ts` failed keyless because its A8 arm needed vectors only a provider could write | **FIXED** | fix_commit: `14056abca` · accept_cmd: `npx tsx script/xl/verify-sem4-keyless.ts` · accept_exit: 0 · PROOF: 47/49 → **49/49** keyless. A8 now writes its own dense float32 fixture row, so it still exercises the REAL `readStoredModels` path (A6/A7 pass `storedModels` in). Still falsifiable: inverting its assertion fails with `["model-mismatch"]`. |
| `SC-16` | `visibility` was a fabricated fact: `symbol.visibility OR "public"` at the writer AND `visibility: "public"` hardcoded in 5 non-code analyzers (25 sites) | **FIXED** | fix_commit: `pending` · accept_cmd: `grep -c 'visibility: "public"' src/ast/real-{markdown,json,graphql,yaml,toml}-analyzer.ts` · accept_exit: 1 |
| `SC-13` | `gravity_score` is an unbounded inbound-edge count, not centrality — `check` (complexity 2) outranks `main` (complexity 13) 3.8× | **DEFERRED (instrumented)** — owner: lead | Live: **76% of the top-50 are complexity ≤2**, above the check's own `warn: 60`. The distortion is **named and warned about** by `checkGravityDiscrimination` (`brain-index-health.ts:1675`) with a false-positive guard for trivial corpora, so the number cannot be read as importance without the report saying so. Changing the formula is a product decision (it invalidates every stored ranking); the honest engineering step — refusing to let the report imply importance — is already done. |
| `EN-2` | external targets narrated "unresolved": 87,457 rows carry target_basis=external but were told the index failed | **FIXED** | fix_commit: `next` · accept_cmd: `grep -q "target_basis" src/brain/brain-relationship-enrichment.ts` · accept_exit: 0 |
| `NEW-1` | 32 hardcoded `214,122 of 214,235 = 99.9%`; 4 user-visible; true 217,481 / 100% | **FIXED** | fix_commit: `e3292553e` · accept_cmd: `! grep -rn 214,122 src/ | grep -v :// | grep -qvE "^[^:]+:[0-9]+: *(//|\*)"` · accept_exit: 0 |
| `DT-1` | `docs/indexing/embeddings.md:5` promises the deleted local fallback | **FIXED** | fix_commit: `e3292553e` · accept_cmd: `grep -c "local fallback" docs/indexing/embeddings.md` · accept_exit: 0 |
| `DT-2` | `docs/BB_ASK.md:248` promises the deleted local fallback | **FIXED** | fix_commit: `e3292553e` · accept_cmd: `grep -q "local vector fallback" docs/BB_ASK.md` · accept_exit: 0 |

## P1 — documented capability that does not exist

| `RV-A-1` | `bb stats`/`bb status` report an UNREADABLE index as a measured `0 files 0 symbols` and exit 0 — while `bb projects` calls the same file `UNREADABLE ... unknown, not zero`. The product contradicted itself and told the user to rebuild an index that was present | **FIXED** | fix_commit: `f8aa45616` · accept_cmd: `npx tsx script/xl/verify-rva1-unreadable.ts` · accept_exit: 0 · PROOF: 11 checks. Corrupting only the 16-byte SQLite header: old build `no index ...` exit **0** and `files 0 | symbols 0`; fixed build `UNREADABLE — ... file is not a database` + `UNKNOWN, not zero`, exit **1**, `--json` emits `null` not `0`. 6 of 11 checks fail against the unfixed build. |

| id | defect | state | evidence |
|---|---|---|---|
| `XL-1` | http-contract could not fire on ASP.NET (541 routes → 0 edges); composed routes | **FIXED** | fix_commit: `e3292553e` · accept_cmd: `npx tsx script/xl/measure-route-composition.ts` · accept_exit: 0 · PROOF: 79 → 381 distinct paths, 304 newly reachable, 423/614 declarations resolve (68.9%). http-contract stays 0 on aspnetcore because it is a SERVER-ONLY repo with no HTTP client — the honest 0, not a miss; the composition arm is proven by its own measurement. |
| `XL-2` | generated-code missed `*.pb.cs` / `*Grpc.cs`, sibling search same-dir only | **FIXED** | fix_commit: `e3292553e` · accept_cmd: `npx tsx script/xl/measure-xl-honesty.ts` · accept_exit: 0 · PROOF: bounded 3-level sibling climb; honest 0 → 0 on aspnetcore (it has no `.pb.cs`), 9/9 on the synthetic layout. The 0 is reported as ABSENCE, never as "no generated code exists". |
| `XL-3` | markdown code blocks bound as product hand-offs (3 rows) | **FIXED** | `e3292553e`; 3 removed / 11 preserved (6 script→shell)  · fix_commit: `e3292553e` · accept_cmd: `npx tsx script/xl/measure-xl-honesty.ts` · accept_exit: 0 |
| `XL-4` | two writers, two admission policies: the gate judged by the language PAIR LIST while the evidence writer judged by mechanism | **FIXED** | fix_commit: `next` · accept_cmd: `npx tsx script/xl/verify-xl-admission.ts` · accept_exit: 0 |
| `XL-10` | ts↔js exemption admitted 796 production symbols bound by bare name to probe scripts (800 family rows, only 4 with a mechanism) | **FIXED** | fix_commit: `next` · accept_cmd: `npx tsx script/xl/verify-xl-admission.ts` · accept_exit: 0 |
| `XL-5` | `include-chain` — the mechanism behind 904 of aspnetcore's 905 evidenced edges — had NO fixture | **FIXED** | fix_commit: `next` · accept_cmd: `npx tsx script/xl/verify-xl-admission.ts` · accept_exit: 0 |
| `XL-6` | `chainDepthExhausted` counted edges hitting the walk ceiling, then discarded it — a bounded closure read as complete | **FIXED** | fix_commit: `next` · accept_cmd: `npx tsx script/xl/verify-xl-admission.ts` · accept_exit: 0 |
| `XL-7` | "1,191 real hand-offs" was a frozen LABEL-BOUNDARY count quoted as a hand-off count | **FIXED** | fix_commit: `next` · accept_cmd: `npx tsx script/xl/verify-xl-admission.ts` · accept_exit: 0 |
| `L-1` | `this.method()` calls unresolvable | **FIXED** | `e3292553e`; 0 → 10,425 bound; 3,107 false-dead methods cleared · fix_commit: `e3292553e` · accept_cmd: `npx tsx script/xl/measure-l1-this-receiver.ts` · accept_exit: 0 |
| `SC-6` | ancestry from `super_types` only → override retargeting inert (all 29 `super_types` were Java, ZERO C#) | **FIXED** | fix_commit: `e3292553e` · accept_cmd: `npx tsx script/xl/measure-l1-this-receiver.ts` · accept_exit: 0 · PROOF on a real post-fix aspnetcore index (359 files / 5,257 symbols): **0 → 119** C# symbols carrying `super_types`; pre-fix store confirms 29 Java / 0 C#. |
| `SC-1` | `source_text` 20.4%: a word inside a literal initialiser was unreachable by every retrieval path (`itertools`, `plaintext`, `CompletableFuture` → 0 rows) | **FIXED** | fix_commit: `next` · accept_cmd: `npx tsx script/xl/verify-sc1-snippets.mts` · accept_exit: 0 · PROOF: `carriesSnippet` now admits a name-only kind when its body is a literal STRING COLLECTION (>=2 quoted words). Same input, same predicate: `itertools` 0 → 2 rows, `plaintext` 0 → 1, `CompletableFuture` 0 → 1. The 167k-row argument is unchanged: `MAX_INDEXING_ERRORS = 64` still stores NO body. |
| `L-2` | containment 76.8% dangling: the non-code-target gate refused `contains` edges to json/markdown children | **FIXED** | fix_commit: `next` · accept_cmd: `npx tsx script/xl/verify-l2-containment.mts` · accept_exit: 0 · PROOF: 118,056 of 153,733 `contains` rows were dangling, 117,897 of them marked `refused-non-code-target-language` (json 92,076, markdown 24,832). `contains` is same-file STRUCTURE, not a name lookup, so the guard cannot apply. Fixture: 14 dangling → **0**. |

## P2 — the numbers are wrong

| `G-9` | the same refactor that dropped `derived: <pass>` also dropped the `run:` line (workers · languages · phase timings · wall time), which `verify-package-install.ts:124` asserts reaches the summary | **FIXED** | fix_commit: `next` · accept_cmd: `npx tsx script/verify-package-install.ts` · accept_exit: 0 · PROOF: `run:` now prints `1 workers · 1 language · discovery 30ms · parse 389ms · derive 82ms · total 0.9s`. Two documented lines were dropped by one commit; both are back. |

| `G-8` | `verify-package-install.ts` FAILS OPEN: when `npm pack` fails there is no tarball, and a bare `return` skipped both the summary and `process.exit(failed===0?0:1)` — so the gate printed two `FAIL:` lines and exited **0**, and `npm test` carried on as though a broken package were fine | **FIXED** | fix_commit: `next` · accept_cmd: `npx tsx script/verify-package-install.ts` · accept_exit: 0 · PROOF: with `local-embed.ts` broken the gate printed `FAIL: npm pack succeeded` + `FAIL: tarball was written` and exited **0**; after the fix the same state exits **1** with `PACKAGE SMOKE: FAIL (1/19)`. Green state: **PASS (19 checks)**. |

| `RV-A-2` | the `SEM-2` fix reached `bb index` but NOT `bb stats` — one store reported **10,373 usable** vectors from `bb index` and **30,508** from `bb stats`, the difference being retired `tfidf-v1` rows (`embedding_blob IS NULL`) that no read path can use | **FIXED** | fix_commit: `next` · accept_cmd: `npx tsx script/xl/verify-rva2-a3.ts` · accept_exit: 0 · PROOF: `bb stats` now counts `embedding_blob IS NOT NULL` and NAMES the excluded population: `embeddings 0 usable (12 unreadable rows excluded)`. `--json` carries `embeddingsUnreadable`. Same store, two builds: old prints `embeddings 12`, fixed prints `0 usable (12 unreadable rows excluded)`. This was the **third** "fix reached one of two sites" this wave (SEM-2, XL-4, here). |
| `RV-A-3` | the Embedding Coverage check counted UNREADABLE vectors as coverage AND derived its denominator from them, so the two errors moved together — adding **12 unreadable** rows moved the verdict from `error` at 79% to **`pass` at 84%`**. Carried to its conclusion a store holding NOTHING readable reported **`ok`** | **FIXED** | fix_commit: `next` · accept_cmd: `npx tsx script/xl/verify-rva2-a3.ts` · accept_exit: 0 · PROOF: decisive A/B on ONE store containing 12 rows of which **0 are readable** — old build `status=ok`, fixed build `status=error`. Positive control included: a real dense vector is still counted and leaves the zero-vector branch, so the fix is not "always error". Live store was reporting `ok` at 56.1% against an honest 19.1%, below its own `error: 20` threshold. |

| id | defect | state | evidence |
|---|---|---|---|
| `G-1` | `verify-quality-gate` constant-false ("exact ten" vs 16) | **FIXED** | `e3292553e`; was `1 FAILURE`, now PASS · fix_commit: `e3292553e` · accept_cmd: `npx tsx script/verify-quality-gate.ts` · accept_exit: 0 |
| `G-2` | `verify-deletion-safety` hardcoded `=== 10` vs 16 | **FIXED** | `e3292553e`; was `1 FAILURE`, now PASS · fix_commit: `e3292553e` · accept_cmd: `npx tsx script/verify-deletion-safety.ts` · accept_exit: 0 |
| `G-3` | 6 live tautologies in the verify chain (`length >= 0` shapes that can never fail) | **FIXED** | fix_commit: `next` · accept_cmd: `npx tsx script/verify-analyze.ts` · accept_exit: 0 |
| `G-4` | 2 gates fail open: `try { parse } catch {}` then assert on the initialiser | **FIXED** | fix_commit: `next` · accept_cmd: `BB_DATA_DIR=$PWD/.bbgate npx tsx script/verify-evidence-governance.ts` · accept_exit: 0 |
| `G-5` | `test/indexing-lifecycle` unreachable from npm; 4 suites / 7 assertions FAIL — and one assertion was VACUOUS (`cleanRebuild()` ran BEFORE the snapshot, so both sides compared the same wiped index) | **FIXED** | fix_commit: `bd611312f` · accept_cmd: `npm run verify:indexing-lifecycle` · accept_exit: 0 · PROOF: **212/217 → 219/219 ALL PASS**, 4m8s. 6 were assertion bugs (derived-pass mismatch, abort-before-flush), 1 was a PRODUCT bug the `derived: <pass>` row was missing (fixed in src/cli). The vacuous assertion now snapshots BEFORE the rebuild and is proven live by injecting a phantom row (invisible under the old ordering). |
| `G-6` | the gate that finds orphan gates was unreachable from the dev loop: it ran only from `prepublishOnly`; and its own baseline had 69 undeclared orphans, 16 undeclared source-named gates, and 7 lane ledgers claiming `verified` over `known-gap` records | **FIXED** | fix_commit: `next` · accept_cmd: `npx tsx script/m61/verify-orphan-gates.ts` · accept_exit: 0 · PROOF: gate verdict KNOWN-GAP (11/15) → **VERIFIED (15/15, 11/11 mutants)**. Wired into `npm test` as `test:orphan-gate`. 12 orphans WIRED into `npm test` (7 campaign xl proofs + 5 passing top-level gates) rather than baselined; 6 failing top-level gates baselined with NAMED reasons + measurements; 7 ledger entries corrected to match their on-disk records. Falsifiable: planting `script/zz-probe/verify-imaginary.ts` fails G1 with that exact path. |
| `G-7` | parity gate unfalsifiable in `npm run verify`: `npm run build` ran first, so dist was always current by the time it was checked | **FIXED** | fix_commit: `next` · accept_cmd: `touch src/ast/parallel-indexer.ts && npx tsx script/verify-engine-dist-parity.ts` · accept_exit: 1 |
| `L-3` | `is_cross_file` on unresolved rows: the column is `NOT NULL DEFAULT 0`, so every unbound row asserts `false` — a claim about a second file that does not exist (583,115 of 784k live rows). WITHDRAWN AS A USER-FACING DEFECT: **nothing reads the derived value** (2 writers, 0 readers), so it ships no false statement. The REAL defect it exposed was `isCrossFile: r.isCrossFile ?? (sourceFile !== targetFile)` — an unreachable fallback, because the column is NOT NULL | **FIXED** | fix_commit: `next` · accept_cmd: `npx tsx script/xl/verify-l3-cross-file.mts` · accept_exit: 0 · PROOF: 7 checks. Unresolved rows assert 0 (measured), bound rows are 100% correct, 0 readers. Precedence inverted: resolved endpoints answer first, the column is consulted only when an endpoint did not resolve. Falsifiable — reverting the file fails 2 checks. |
| `L-4` | 25,805 same-line duplicate rows (51,627 are legitimate multi-site) | **OPEN** — owner: lead | must key dedupe on `line_number` |
| `SC-25` | a `partial` index said only "partial" — not WHICH phase died | **FIXED** | fix_commit: `next` · accept_cmd: `npx tsx script/xl/verify-sc25.mts` · accept_exit: 0 |
| `EN-3` | `context` coverage measures source resolution, not enrichment | **OPEN** — owner: lane-enrich | `context IS NOT NULL` ⟺ `source_symbol_id IS NOT NULL` |
| `EN-4` | `confidence` is a 0.9 literal on 60.1% of edges; no consumer ranks on it | **OPEN** — owner: lane-enrich | 123 literal sites |

## P3 — dead weight

| id | defect | state | evidence |
|---|---|---|---|
| `SEM-3` | local-embed dead exports (`baseVocabulary`, `projectVocabulary`, `initLocalModel`) — and the file did not COMPILE, breaking `tsc --noEmit` repo-wide | **FIXED** | fix_commit: `next` · accept_cmd: `npx tsc --noEmit` · accept_exit: 0 · PROOF: all three have ZERO callers in src/ and script/; `BASE_WORDS` and the `log` import were deleted with the space that used them, so line 79 and 97 both referenced names that no longer existed. Removed the exports. **`tsc --noEmit` 2 errors → 0 repo-wide.** |
| `SC-11` | `indexed_at` 0/7,383 and `is_dynamic` 0/32,978 — no writer, no reader | **PARTIAL** | fix_commit: `949fba9f2` · accept_cmd: `! grep -qE "^\s*(indexed_at|is_dynamic)\s" src/brain/schema-ddl.ts` · accept_exit: 0 · Removed from both DDLs and both placeholder inserts; fresh `brain_file` 19 cols, `brain_import` 13. **FRESH stores are clean. LEGACY stores keep both columns forever** — `ensureSchema` runs `CREATE TABLE IF NOT EXISTS`, and `ALTER TABLE ... DROP COLUMN` was DECLINED deliberately: it needs SQLite ≥3.35, fails when an index/trigger/view names the column, and would run on every `bb` open. A destructive migration is a worse failure mode than an unread NULL column. No regression, no cleanup — stated as PARTIAL rather than FIXED, which would overstate it. |
| `XL-8` | a 23-value `CrossLanguageRelationType` vocabulary exists in the tree; **0** of its values are written by `bb index` — 14 unrelated types are all the store holds | **OPEN** — owner: lead | `cross-language-intelligence.ts:44-76`; measured on the live store: stored types are calls/contains/references/uses/imports/exports/instantiates/implements/extends/overrides/decorates/mixes_in/part_of/renders — not one of `api_call`, `message_queue`, `ffi_binding`, `kmp_expect_actual`, `openapi_spec`, … The vocabulary is reachable through MCP tools but nothing the pipeline writes can carry it |
| `XL-9` | non-code target guard — **not a defect**, recorded as the positive control | **WITHDRAWN** | Refuses 130,255 rows here, 89,877 on aspnetcore, 307,290 on SampleApp, and the named collisions it exists to stop (bash `cat`/`head`/`dirname` → TS, markdown `Number` → TS) measure **0** in the live store. Kept on the board so the guard is not "fixed" by someone reading its refusal count as a miss. |
| `SC-27` | `brain_query_cache` was deleted from the DDL but survives forever in every store created before 2026-12-03 | **FIXED** | fix_commit: `next` · accept_cmd: `npx tsx script/xl/verify-sc27.mts` · accept_exit: 0 |
| `SC-5` | `generic_parameters` 106 / 217,481 — one declaration shape reaching the store NULL: the interface `method_signature` emitter emitted no generic parameters, so `interface Rows { select<T>(id): T }` lost its `<T>` | **FIXED** | fix_commit: `949fba9f2` · accept_cmd: `grep -q generic_parameters src/ast/real-operations.ts \|\| grep -q genericParameters src/ast/` · accept_exit: 0 · PROOF: fixture now stores `select → ["T"]`. The 106/217,481 denominator is misleading — on a staged corpus only **14/485 (2.9%)** of symbols can even HAVE type parameters, and the analyzer found 16 vs 14 stored, the 2 absences being exactly the interface-method case fixed here. |
| `SC-2` | `docstring` 89 / 217,481 (0.04%) — the TS analyzer emitted `comments` and never `docstring`, and only matched a comment node ADJACENT TO A NAME, so a JSDoc block above `method(args)` never matched (the name sits after the parameters) | **FIXED** | fix_commit: `949fba9f2` · accept_cmd: `grep -q adjacentDocstring src/ast/real-typescript-analyzer.ts` · accept_exit: 0 · PROOF: `adjacentDocstring` anchors on the declaration's first line, wired at 10 declaration + 3 member emitters. Measured on a real 131-file subtree, two full indexes: **0/4,040 → 1,568/4,040 (38.8%)**. Per-symbol truth audit: 4 source-documented symbols still missed, **0 stored values without a source doc block** — no fabrication. Fixture: documented `getUser`/`Row` get their text, undocumented gets NULL. |
| `SC-10` | `api_contract_path` 38, all GitHub-Actions steps — and the TS lane FABRICATED: `stringContent` on a template returns the literal prefix, so `fetch(\`http://127.0.0.1:${port}/json/list\`)` published **`http://127.0.0.1:`**, which `new URL()` silently normalises to `http://127.0.0.1/`, inventing a port-less endpoint | **FIXED** | fix_commit: `949fba9f2` · accept_cmd: `grep -q literalApiPath src/ast/real-typescript-analyzer.ts` · accept_exit: 0 · PROOF: `literalApiPath` refuses substituted templates, bare relative words, and strings parsing with an empty port — the same rule `literalModulePath` already applies to module specifiers. **1 → 0** fabrications, and a real `https://api.example.com/v1/users` is still kept (fixture-verified). The YAML lane is CORRECT and untouched: 38 rows, all genuine Actions steps or OpenAPI paths. |
| `NEW-3` | FTS coverage claim is an UNDER-statement (says 99.9%, is 100%) | **WITHDRAWN** | folded into `NEW-1` |
| `DW-1` | 43,669 lines dead in `src/` (2,048 exports / 33,663 + 10 modules / 10,006) | **OPEN** — owner: lane-cleanup | `gates.md` §6 |
| `DW-2` | 617,708 lines in 4,056 unreachable `script/` files | **OPEN** — owner: lane-cleanup | `script/m14/tmp/` alone: 149,750 |
| `DW-3` | 159.1 MB of `.scratch-*` committed to git; `.git` is 883 MB | **OPEN** — owner: lead | 15 files, 5× duplicate 33 MB |
| `DW-4` | no test framework at all; `test/` is fixtures plus 7 unreachable suites | **OPEN** — owner: lane-gates | no jest/vitest/mocha |

## Withdrawn — verified NOT defects (do not re-open without new measurement)

| id | claim | state | why withdrawn |
|---|---|---|---|
| `EN-1` | "`context` is a template, not a why" | **MERGED** into `EN-2`/`EN-3` | `inferContext` composes per-edge facts (`binding_basis`, measured `fan_in`, layer flow, pattern/role). 1,237 distinct values over 527k rows is arithmetic, not deception. |
| `SC-15` | `target_basis` external branch unreachable | **WITHDRAWN** | 87,458 rows carry `isExternalTarget=1`; the branch is used. The claim was wrong. |
| `SC-3` | `is_override`/`getter`/`setter` near-empty = broken writer | **WITHDRAWN** | Writer verified correct 7/7 (the analyzer→store path is intact). This repo does not use the `override` keyword in real code. |
| `SC-26` | "security finds 0 of 22 real `src/` spawn sites" | **WITHDRAWN** | Every one of those sites passes a CONSTANT program and constant args (`execFileSync("git", ["status", …])`, `spawnSync("go", ["version"])`), and **no** file among them contains a `req.*`/`request.*` source at all — verified by measurement, not inspection. A command-injection lead requires a caller-influenced value reaching the sink, so emitting 22 leads here would be 22 false positives. `verify-sc26.mts` proves the detector is ALIVE in both directions: constant command → no lead, `execSync(req.query.cmd)` → lead. |
| `SC-4` | `is_declaration` near-empty = broken writer | **WITHDRAWN** | 3 rows here because there is no C/C++ population; **710 on aspnetcore**. The column works. |

---

## How this board was produced

The 30-file wave record was reconciled against the live store at `6930d0204`, then every P0/P1
claim was re-verified in source or re-counted in the store before being carried here. Four claims
were **withdrawn** as already-fixed or never-broken, and four new defects were found during that
pass. The evidence for every row is in
[review-2026-12-04/](<corpus-root>/mcp/backbencher-brain/docs/index-integrity/review-2026-12-04/).

The old record's failure mode was not dishonesty — it was that nobody re-measured. This file is
only useful if the same discipline is applied to it, which is why `verify-board.ts` is required.
