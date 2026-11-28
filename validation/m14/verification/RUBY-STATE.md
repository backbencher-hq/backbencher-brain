# RUBY-STATE — the lane's current state, with the numbers that say so

**As of 2026-11-28 (deep round).** Every number below was produced by the file named beside it in this
same directory. If a number and its artifact disagree, the artifact is right and this page is stale.

Analyzer: `src/ast/real-ruby-analyzer.ts` (~3,700 lines) · doc `docs/analyzers/ruby.md` · spec
`script/m14/spec/ruby-completeness.json` · fixtures `validation/m14/fixtures/ruby/` ·
grammar `wasm/tree-sitter-ruby.wasm` (sha256 `93a5022855314cdb…`, tree-sitter-ruby 0.23.1).

## 1. The arm

`BB_CORPUS_ROOT=/home/ishaq2321/bb_tests/repositories bun run script/m14/incoming-gate.ts ruby rb 0`
— **958 admitted `.rb` across 14 repositories, 0 parse failures, 0 degraded, `index=no` (arm A)**.
Artifact: `validation/m14/measurements/ruby-arm-2026-11-28-deep.log`.

| type | edges | resolved | collRes | amb(decl) | amb(kind) | unresolved | extOK | causeOK |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| calls | 58,091 | 14,094 | 0 | 16,476 | 9,243 | 27,521 | 0 | 0 |
| uses | 4,760 | 14 | 0 | 0 | 0 | 4,746 | 0 | 0 |
| contains | 10,289 | 10,289 | 5,809 | 0 | 0 | 0 | — | — |
| imports | 1,303 | 30 | 0 | 12 | 10 | 516 | **745** | 0 |
| references | 1,303 | 30 | 0 | 12 | 10 | 516 | **745** | 0 |
| exports | 1,425 | 1,423 | 0 | 2 | 2 | 0 | — | — |
| extends | 1,895 | 1,268 | 0 | 558 | 171 | 69 | — | — |
| implements | 0 | 0 | 0 | 0 | 0 | 0 | — | — |
| overrides | 2,595 | **483** | 0 | 218 | 0 | 1,756 | — | 138 |
| instantiates | 3,425 | 1,831 | 0 | 235 | 15 | **81** | **1,278** | — |
| decorates / renders / part_of | 0 | 0 | 0 | 0 | 0 | 0 | — | — |
| mixes_in | 396 | 322 | 0 | 34 | 10 | 40 | — | — |
| **TOTAL** | **85,482** | **29,784** | 5,809 | **17,547** | 9,461 | **35,245** | **2,768** | **138** |

The closure is exact: `29,784 + 17,547 + 35,245 + 2,768 + 138 = 85,482`. `amb(kind)` is a subset of
`amb(decl)` and `collRes` a subset of `resolved`; both are reported beside and never added.

**Verdict:** clause 2 (named cause per gap) **ok**, clause 3 (cause ruled over the SAME population)
**ok**, clause 4 (`extFAIL / bindFAIL / causeFAIL = 0`) **ok**, clause 1 (everything resolves or
carries a verified claim) **FAIL** — 52,792 ambiguous/unresolved rows. That is the honest wall and
§4 prices it.

## 2. Gates

| gate | command | result |
| --- | --- | --- |
| fixtures | `bun run script/m14/run-fixtures.ts --lang ruby` | **16 / 16 pass** |
| mutants | `bun run script/m14/mutate-analyzer.ts --lang ruby` | **45 / 45 caught**, 0 survivors |
| claim + identity census | `npx tsx validation/m14/fixtures/ruby/claim-census.mts` | **PASS** — 6 files' claims, 8 decoys silent, 778 corpus claims re-checked on disk |
| perf | `bun run script/m14/ruby-perf.ts` | cold **75.2 ms/file** (958 files / 72.1 s) · warm **62.9 ms/file** · p50 45.8 · p90 152.5 · p99 488.9 · max 1,783 ms |
| M12 oracle arm | `bun run script/m14/differential.ts --lang ruby` (journal cleared) | rake **100% truth coverage · MISSING 0 · 2 unexplained (0.1%)** of 2,769 analyzer edges; rack **100% · MISSING 0 · 2 (0.1%)** of 2,960 — `validation/m14/measurements/ruby-differential-2026-11-28-deep.txt` |
| label coverage | `bun run script/m14/verify-label-coverage.ts` | **PASS** — `overrides` is compared, not excused (the `declared_no_truth` entry was false and is removed) |
| doc truth | `bun run script/m14/verify-doc-truth-emissions.ts` | **PASS** — 0 false negatives, 0 false positives, 0 undocumented |
| `tsc` | `npx tsc --noEmit -p tsconfig.json` | **0 errors** |

## 3. What changed on 2026-11-28 (and why each change is a fact, not a preference)

| # | statement | before | after |
| --- | --- | --- | --- |
| RUBY-D2 | a member's published identity is `Owner.member` (`qualifiedName`) | 16 `qualifiedName` aliases; every member's column degenerated to its bare name | **7,704** aliases; `overrides` can match its own spelling |
| RUBY-D3 | `overrides` target keeps the base it names, and a VERIFIED one names it exactly | 0 of 2,595 resolved (2,424 unresolved) | **483 resolved**, 218 ambiguous, 1,756 unresolved (the base is genuinely outside the corpus), 138 declared causes |
| RUBY-D4 | `require_relative`/`require`/`load`/`autoload` carry a **file claim** when the file is in the project | 1,261 unresolved `imports` AND 1,261 `references` | **745 extOK each**, 516 unresolved (a path that names no admitted file) |
| RUBY-D5 | a file-scope constant is a declaration | 62 sites published **no symbol and no export** | symbol + `exports` row (`exports` 1,367 → 1,425) |
| RUBY-D6 | heritage is published where the resolver reads it (`metadata.superTypes`) | heritage only in `metadata.superClass`, which nothing on the resolution side reads | 1,895 class symbols carry ancestry (written path + leaf) |
| RUBY-D7 | a call whose receiver the source SPELLS carries `metadata.owner` | constant/`self` receivers threw the type away (8,537 + 701 sites) | owner attached in the key-space spelling (leaf), written path kept in `ownerWritten`; the owner channel resolves **748** rows |
| RUBY-D8 | `Hash.new` / `Set.new` cite the language instead of being filed as undeclared | 1,359 `instantiates` rows unresolved (Class 578, OpenStruct 187, Hash 109, StringIO 83, Object 64, Set 46) | **1,278 extOK**, 81 unresolved, `extFAIL 0` |
| RUBY-D9 | the cause rulings name the population this lane actually measures | 105 rulings fingerprinted `989/989` — clause 3 failed every run for a bookkeeping reason | re-fingerprinted `958/958`; clause 3 **ok** |
| RUBY-D10 | the oracle and the analyzer use ONE rule | oracle derived `__method__` as a call (5 MISSING rows) · oracle said a file-scope constant is not an export · `overrides` declared as having no truth while its oracle existed | MISSING **5 → 0** on rack, 100% truth coverage on both sampled repositories, `overrides` admitted to adjudication |

### The trade, stated rather than hidden

`calls` resolved **15,171 → 14,094** (−1,077) and unresolved **24,544 → 27,521** (+2,977). The cause
is RUBY-D7 and it is the store's own rule, not a preference: `claimOwnerCarryingTargets`
(`src/ast/member-owner-resolution.ts`) **withdraws** every owner-carrying row from the insert-time
rank and re-resolves it through the owner channel, so 5,181 owner-carrying rows became
`resolved 748 · declined 4,433` and **1,172 name-model bindings were withdrawn** to be replaced by 748
owner-channel resolutions. Those 1,172 were bare-name binds of a method leaf for a call on a type the
PROJECT does not declare (`Minitest::Spec#setup`, `File.expand_path`) — the `arbitraryTwin` class this
programme prices at ~75% wrong. **Determinate rows moved the other way:** `resolved + extOK` is
**30,319 → 32,552 (+2,233)**.

## 4. The residual, priced

| class | rows | why it is not a lane emission |
| --- | --- | --- |
| `calls` | 27,521 | dominated by framework DSL called on a receiver whose type the source never writes (`assert_equal` 4,797 · `it` 3,242 · `must_equal` 1,695 · `describe` 1,412 · `let` 946 — RSpec/Minitest), then by members of a variable/`@ivar`/call-chain receiver (27,799 sites). A per-file analyzer holds no evidence for either; the honest instruments are a gem member index and a DSL/macro pass — a STORE decision. |
| `uses` | 4,746 | all instance-variable reads (`@app`, `@fh`, `@schema`). An ivar is a member of ONE object and the family publishes no ivar symbol, so no key space can hold it. |
| `overrides` | 1,756 | the base is genuinely outside the corpus (`Minitest::Spec`, `Rack::TestCase` in another gem); 138 of them declare the cause on the edge (`baseBeyondRunScope`), the rest are silent because their base is spelled with a scope. |
| `imports` / `references` | 516 each | a path that names no admitted file (`spec_helper` is in the repository's 191 tracked-but-absent files, or the file is over the 1 MB admission cap). |
| `ambiguous` | 17,547 | a key-space property of this corpus: 1,149 `.rb` over 14 repositories, and `initialize`/`call`/`handle` are declared in dozens of classes each. |
