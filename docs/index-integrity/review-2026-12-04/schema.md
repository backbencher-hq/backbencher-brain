# Index Schema Integrity Review — 2026-12-04

STATUS: COMPLETE

Store reviewed: `file:<corpus-root>/.bb/projects/1d3d57103be91b8f9716d70199fe28a3f39245d9/brain.db?mode=ro&immutable=1` (read-only).
DDL sources of truth: `src/brain/schema-ddl.ts` (1,238 lines), `src/brain/brain.sql.ts` (455 lines).
Indexed commit: `7306597d6` ("scala: the whole-population arm…", 2026-12-04 17:02 -0500), which is **the HEAD** — `git diff 7306597d..HEAD` is empty for `pool-worker.ts` and `parallel-indexer.ts`.

## 1. Verdict

1. **The schema is structurally sound and the live store does not drift from `schema-ddl.ts` on any of the ten tables the DDL defines** — every column, type, NOT NULL, default, generated expression, index and trigger matched when the DDL was executed into a fresh database and diffed. The drift that exists is in the *other* direction: `brain.sql.ts` is stale on three tables, and one table declared REMOVED still lives in the store.
2. **22 columns are populated but LIE about what they hold** (class B) — the worst are `visibility` (80,781 non-code symbols are `"public"` because a `|| "public"` initialiser fired), `gravity_score` (visibility×complexity sold as centrality, consumed by four ranking surfaces), `framework_type` (75.5% the literal string `"unknown"`), and `context` (a resolution-basis sentence, not a source context).
3. **Six read-path columns are effectively empty while their capability is documented**: `super_types` 136, `api_contract_path` 38, `is_override`+`is_getter`+`is_setter` 9 combined, `is_declaration` 3, `docstring` 89, `generic_parameters` 106 — all of 217,481 symbols. In each case the WRITER IS WIRED and the ANALYZERS EXIST; what is missing is emission on real code, so none of these is a seam bug any more.
4. **`source_text` at 20.4% is by design and the design costs real retrieval**: four tokens verified present in the source tree at the indexed commit return 0 rows from the exact content-search predicate because they live only inside excluded `constant` initialisers (`CompletableFuture`, `itertools`, `plaintext`, `tree-sitter-matlab.wasm`), while function-body controls return 5 and 12.
5. **Two tables have no writer and one has no producer**: `brain_query_cache` (0 rows, removed from both DDLs, still in the store with 3 indexes) and `brain_taint_flow` (0 rows, writer env-gated, documented rollback store). `brain_analysis_finding`/`_occurrence` at 6,955 each are REAL `recordRun` output and should be kept and populated.
6. **The worst lie is not an empty column but an empty capability that reports as complete**: `brain_security_flow` holds 57 real leads and **zero** of them are in `src/`, while 22 `src/` files use `child_process`/`execSync`/`spawn(` — the store is populated, the coverage is 0%, and `docs/BB_SECURITY.md` presents findings as the working mode.

## 2. Complete table + column census

Method: column list from the LIVE DB via `PRAGMA table_info` / `table_xinfo`; fill counts by `SELECT count(*) ... WHERE col IS NOT NULL` over every column of every table (233 columns measured, `tmp/schrev/measure.py`). Class letters: **A** populated and correct, **B** populated but the value is a lie, **C** partially filled (gap explained), **D** never/near-never filled while the schema promises it, **E** missing entirely, **F** table with 0 rows while a producer is promised.

The four core tables are below. Tables 5-14 are in section 2.2.

### 2.1 Core tables

| table.column | rows non-null / total | class | writer (file:line) or NO WRITER | what it means for the product |
|---|---|---|---|---|
| `brain_file.error_report` | 116 / 7383 = 1.6% | **A** | parallel-indexer.ts insertFile | 116 non-null. Minor inconsistency: 2 rows carry a report while has_syntax_errors=0. |
| `brain_file.file_hash` | 7383 / 7383 = 100.0% | **A** | parallel-indexer.ts insertFile | The freshness contract (freshness.ts:52). |
| `brain_file.framework_type` | 7383 / 7383 = 100.0% | **B** | parallel-indexer.ts insertFile / analyzer FileMetadata | 100% non-null but 5,571/7,383 = 75.5% are the literal string 'unknown', and 689 more are 'Markdown' plus 118 'Bash Script' and 'Standard C' -- a language, not a framework. Genuine JS/TS framework attribution is drizzle 256, zustand 234, vue 122, sveltekit 39, jest 35, react 19, nextjs 14: 5.5% of the corpus. The column name promises detection and delivers 'unknown'. See SC-12. |
| `brain_file.has_syntax_errors` | 7383 / 7383 = 100.0% | **A** | parallel-indexer.ts insertFile | 114 true, consistent with error_report on 116 rows. |
| `brain_file.id` | 7383 / 7383 = 100.0% | **A** | parallel-indexer.ts insertFile (:4580) | FK root. |
| `brain_file.indexed_at` | 0 / 7383 = 0.0% | **D** | NO WRITER (real INSERT omits it) | 0 of 7,383. VERIFIED NO WRITER: the only two assignments in the tree are cross-language-intelligence-persister.ts:784 and cross-language-intelligence.ts:884, and both write a SYNTHETIC `cross_lang_file_*` placeholder row, never a real indexed file. The real statement, parallel-indexer.ts:4580 insertFile, names 19 columns and does not include this one. No reader names it either (freshness.ts reads file_hash/size_bytes/last_modified). Dead column: never written, never read. See SC-11. |
| `brain_file.is_config_file` | 7383 / 7383 = 100.0% | **A** | parallel-indexer.ts | 265 true; consistent with the config file population. |
| `brain_file.is_documentation` | 7383 / 7383 = 100.0% | **A** | parallel-indexer.ts | 689 true -- exactly the 689 markdown files. |
| `brain_file.is_test_file` | 7383 / 7383 = 100.0% | **A** | parallel-indexer.ts isTestFileCandidate() | 87 true of 7,383. Accurate: test-classification.ts is the canonical predicate, and the repo has 242 test-ish paths of which only 87 are test sources. |
| `brain_file.language` | 7383 / 7383 = 100.0% | **A** | parallel-indexer.ts insertFile | 100%; the filter every tool exposes. |
| `brain_file.last_modified` | 7383 / 7383 = 100.0% | **A** | parallel-indexer.ts insertFile | Freshness. |
| `brain_file.layer` | 7383 / 7383 = 100.0% | **B** | parallel-indexer.ts:5122 fileLayer, classifier :4996 | 100% non-null, 7,290/7,383 = 98.7% 'core'. Same unreachable-segment classifier as brain_symbol.layer: test 81, db 7, service 5, ui 0 -- 'ui' is NEVER produced on this corpus. |
| `brain_file.line_count` | 7383 / 7383 = 100.0% | **A** | pool-worker.ts W1 (stat/read derived) | 7,382 non-zero. This used to be MAX(symbol.endLine) and was wrong on 82% of files; W1 fixed it, and the fix is visible in the data. |
| `brain_file.metadata` | 7383 / 7383 = 100.0% | **A** | pool-worker.ts -> parallel-indexer insertFile | 100%, json_valid() on 7,383/7,383. Carries complexity, linesOfCode, patterns, detectedFrameworks, architecturalInsights, codeQuality. This is the real file-intelligence column and it is genuinely good. |
| `brain_file.path` | 7383 / 7383 = 100.0% | **A** | parallel-indexer.ts insertFile | Absolute path; read by freshness.ts:301. |
| `brain_file.project_id` | 7383 / 7383 = 100.0% | **A** | parallel-indexer.ts insertFile | Single project. |
| `brain_file.relative_path` | 7383 / 7383 = 100.0% | **A** | parallel-indexer.ts insertFile | The display key of every tool. |
| `brain_file.size_bytes` | 7383 / 7383 = 100.0% | **A** | parallel-indexer.ts insertFile | 7,381 non-zero (2 real zero-byte files). |
| `brain_file.time_created` | 7383 / 7383 = 100.0% | **A** | DDL default | Timestamps. |
| `brain_file.time_updated` | 7383 / 7383 = 100.0% | **A** | parallel-indexer.ts insertFile | Timestamps. |
| `brain_import.file_id` | 32978 / 32978 = 100.0% | **A** | parallel-indexer.ts:4604 | 0 orphans. |
| `brain_import.id` | 32978 / 32978 = 100.0% | **A** | parallel-indexer.ts:4604 insertImport | Row key. |
| `brain_import.import_path` | 32978 / 32978 = 100.0% | **A** | parallel-indexer.ts:4604 | 100%. |
| `brain_import.import_type` | 32978 / 32978 = 100.0% | **A** | parallel-indexer.ts:4604 | named / default / namespace / side-effect. |
| `brain_import.imported_as` | 3994 / 32978 = 12.1% | **C** | parallel-indexer.ts:4604 | 12.1% = 3,994. Only a rename (`import {a as b}`) has an alias; absence correctly means 'no alias'. |
| `brain_import.imported_name` | 32978 / 32978 = 100.0% | **A** | parallel-indexer.ts:4604 | 100%. |
| `brain_import.is_dynamic` | 0 / 32978 = 0.0% | **D** | NO WRITER | 0 of 32,978. VERIFIED NO WRITER: the identifier appears in src/ ONLY in brain.sql.ts:198 and schema-ddl.ts:158. No INSERT names it, no UPDATE names it, no reader names it. A dead column, exactly like brain_file.indexed_at. See SC-11. |
| `brain_import.is_external` | 32978 / 32978 = 100.0% | **A** | parallel-indexer.ts:4604 + analyzer classification (M60/#910) | 100%; 22,210 external. Uses the analyzer-DECLARED classification rather than the bare-specifier heuristic, so C `#include "sibling.h"` is internal. |
| `brain_import.line_number` | 32978 / 32978 = 100.0% | **A** | parallel-indexer.ts:4604 | 100%. |
| `brain_import.package_name` | 22210 / 32978 = 67.3% | **C** | import-resolution.ts:2075 UPDATE ... WHERE package_name IS NULL | 67.3% = 22,210 -- EXACTLY the external rows, and the two sets are the same set. By design: only an external import has a package root. |
| `brain_import.project_id` | 32978 / 32978 = 100.0% | **A** | parallel-indexer.ts:4604 | Single project. |
| `brain_import.resolved_symbol_id` | 8968 / 32978 = 27.2% | **C** | import-resolution.ts:2072 resolveImportTargets | 27.2% = 8,968. The resolver is wired and runs; of the 72.8% unresolved, 22,210 are external rows that CANNOT resolve, so the effective internal resolution rate is high and the raw percentage understates it. |
| `brain_import.time_created` | 32978 / 32978 = 100.0% | **A** | DDL default | Timestamps. |
| `brain_import.time_updated` | 32978 / 32978 = 100.0% | **A** | DDL default | Timestamps. |
| `brain_relationship.bridge_mechanism` | 20 / 775926 = 0.0% | **C** | cross-language phase | 20 non-null = exactly the 20 flagged rows. Perfect correlation, tiny population. |
| `brain_relationship.confidence` | 775926 / 775926 = 100.0% | **A** | per-analyzer tiers | 100%; spreads 0.3-1.0 and the tiers are meaningful (structural / import_based / usage_contextual / inferred). |
| `brain_relationship.context` | 526961 / 775926 = 67.9% | **B** | parallel-indexer.ts + enrichment | 67.9% non-null, EXACTLY the rows that have a source symbol. The name promises a call context; the value is a resolution-basis sentence ('calls of an unresolved external name, bound by r1-qualified-name, consumer role'). It is metadata.evidenceClass spelled as prose. See SC-18. |
| `brain_relationship.id` | 775926 / 775926 = 100.0% | **A** | parallel-indexer.ts:4620 insertRelationship | Stable row key. |
| `brain_relationship.is_cross_file` | 775926 / 775926 = 100.0% | **A** | parallel-indexer.ts | 50,811 true (6.5%). Low for a graph of this size but consistent with 75% unresolved targets. |
| `brain_relationship.is_cross_language` | 775926 / 775926 = 100.0% | **A** | cross-language phase | 20 true of 775,926 = 0.0026%. The flag is honest (the 20 rows carry bridge_mechanism and match project_meta last_cross_language_phase totalFlagged=20); the near-zero DETECTION is the finding, not the column. See SC-19. |
| `brain_relationship.line_number` | 775908 / 775926 = 100.0% | **A** | parallel-indexer.ts | 99.9998%; 18 rows missing. |
| `brain_relationship.metadata` | 775926 / 775926 = 100.0% | **A** | parallel-indexer.ts | 100% non-null JSON; carries evidenceClass, reasonCode, layerFlow, recursive, role, criticality. This is the real evidence store and it is good. |
| `brain_relationship.project_id` | 775926 / 775926 = 100.0% | **A** | parallel-indexer.ts:4620 | Single project. |
| `brain_relationship.relationship_type` | 775926 / 775926 = 100.0% | **A** | parallel-indexer.ts | 14 distinct kinds with a sensible long tail (calls 457,302 ... renders 2). |
| `brain_relationship.source_external` | 248965 / 775926 = 32.1% | **C** | parallel-indexer.ts | 32.1%; the counterpart of a NULL source_symbol_id. |
| `brain_relationship.source_symbol_id` | 526961 / 775926 = 67.9% | **C** | parallel-indexer.ts:4620 | 67.9% = 526,961; 248,965 NULL is the BY-DESIGN external-source representation (the name lives in source_external). MEASURED: source_symbol_id IS NULL iff context IS NULL, 0 mixed rows (enrichment lane). Cannot be filled without inventing a symbol. |
| `brain_relationship.target_external` | 775926 / 775926 = 100.0% | **B** | parallel-indexer.ts:4620 | 100% non-null INCLUDING all 192,811 rows that also have a resolved target_symbol_id. So a name in target_external does NOT mean 'unresolved': 24.8% of the table carries both an id and a name. target_basis ranks the id first and therefore reports 'symbol' correctly, but any consumer that reads target_external as 'the name this edge failed to resolve' is wrong on 192,811 rows. See SC-17. |
| `brain_relationship.target_symbol_id` | 192811 / 775926 = 24.8% | **C** | parallel-indexer.ts:4620 plus 5 resolution passes | 24.8% = 192,811. 583,115 rows (75%) carry NO resolved target, so three quarters of this graph is a name string, not an identity edge. The generated target_basis reports the split honestly: symbol 192,811 / unresolved 583,115 / external 0. |
| `brain_relationship.time_created` | 775926 / 775926 = 100.0% | **A** | DDL default | Timestamps. |
| `brain_relationship.time_updated` | 775926 / 775926 = 100.0% | **A** | DDL default | Timestamps. |
| `brain_symbol.annotations` | 83753 / 217481 = 38.5% | **B** | parallel-indexer.ts:5650 `JSON.stringify(symbol.metadata)` | 83,753 non-null (38.5%). The name promises decorators/annotations; the value is the analyzer's whole metadata object (nodeType, isExported, layerFlow, ...). real-java-analyzer and others also put real decorators in it, but so does everything else. A consumer expecting a decorator list gets a metadata bag. See SC-14. |
| `brain_symbol.api_contract_path` | 38 / 217481 = 0.0% | **D** | pool-worker.ts:1904/2155 -> parallel-indexer.ts:5646 | 38 of 217,481. ALL 38 are GitHub-Actions `item_N` workflow-step symbols in .github/workflows/*.yml, plus 1 fixture. Zero TypeScript or Java route symbols even though both analyzers publish it (real-java-analyzer.ts:1637). docs/BB_DOC.md:176 already admits the api mode is empty on the indexed corpora. See SC-10. |
| `brain_symbol.byte_end` | 216791 / 217481 = 99.7% | **C** | parallel-indexer.ts:5639 | 99.7%; same 690 rows. |
| `brain_symbol.byte_start` | 216791 / 217481 = 99.7% | **C** | parallel-indexer.ts:5638 | 99.7%; 690 rows have no byte range (symbols from fallback/regex sources that publish no offsets). Gap is by design. |
| `brain_symbol.complexity` | 217481 / 217481 = 100.0% | **A** | parallel-indexer.ts:5645 `symbol.complexity || 1` | 100% non-null, but the `|| 1` initialiser makes 197,514 rows the literal 1. That is CORRECT for properties/constants/types (no branches) -- function mean 8.57, method mean 12.99, max 1,062 prove callables are really measured. Caveat (SC-8): a callable the analyzer failed to measure is indistinguishable from a genuinely trivial one, so complexity is safe as a ranking input and unsafe as an absolute claim. |
| `brain_symbol.docstring` | 89 / 217481 = 0.0% | **D** | pool-worker.ts:1981 `docstring: s.docstring ?? null` -> parallel-indexer.ts:5681 | 89 of 217,481 = 0.04%. The writer IS wired and the value IS carried; 19 of 50 analyzers publish a docstring. The 89 rows are python 41, graphql 18, yaml 16, r 11, solidity 3. The TypeScript analyzer (131,134 symbols = 60% of the corpus) publishes it but extracts nothing on this corpus. Product consequence: docs/BB_SEARCH.md:32 promises content search over 'docstring + stored bounded body' and bb_doc promises a docstring fact. See SC-2. |
| `brain_symbol.file_id` | 217481 / 217481 = 100.0% | **A** | parallel-indexer.ts:5632 | FK to brain_file; 0 orphans measured. |
| `brain_symbol.generic_parameters` | 106 / 217481 = 0.0% | **D** | pool-worker.ts:1943 -> parallel-indexer.ts:5665 | 106 of 217,481 = 0.05%. Typescript's own source holds 6; the corpus rows are dominated by script/ fixtures. This repo uses generics pervasively (Promise<T>, Map<K,V>, Set<T>), so 106 is not a population limit -- it is a writer gap. See SC-5. |
| `brain_symbol.gravity_score` | 217481 / 217481 = 100.0% | **B** | parallel-indexer.ts:5647 `complexity * (public?1.5:1)` then :177-193 layer multipliers | 100% non-null and 100% > 0. The value measures VISIBILITY x COMPLEXITY (then x2 core / x1.5 service / x0.5 test), not 'gravity' as reference centrality, and the layer multiplier is x2.0 for 99.6% of rows so it is effectively a constant. Every ranking surface consumes it as importance: bb_visualize node size (visualization-engine.ts:500), bb_doc ordering (doc-engine.ts:697), graph root pick (graph-engine.ts:1640), IDE symbols (lsp/symbols.ts:598). 60% of TS symbols are private, so the ranking systematically prefers private complexity. See SC-13. |
| `brain_symbol.id` | 217481 / 217481 = 100.0% | **A** | parallel-indexer.ts:5630 symbolStorageId | Stable symbol key; every edge, embedding and annotation joins on it. |
| `brain_symbol.is_abstract` | 217481 / 217481 = 100.0% | **B** | parallel-indexer.ts:5657 `symbol.isAbstract ? 1 : 0`; source pool-worker.ts:1966 | 100% non-null, 10 true (java 2, typescript 2, plus single digits). Same collapse as is_static. The C# analyzer publishes isAbstract ONLY inside metadata (real-csharp-analyzer.ts:2273) and C# contributes 0 of the 10, while java (a top-level publisher) contributes 2 of 82. See SC-7. |
| `brain_symbol.is_async` | 217481 / 217481 = 100.0% | **A** | parallel-indexer.ts:5655 `symbol.isAsync ? 1 : 0` | 100% non-null but that is a boolean binding, so the informative rate is 3,619/217,481 = 1.7% true. Correct and accurate: async is rare, and the analyzers that support it emit it. |
| `brain_symbol.is_declaration` | 3 / 217481 = 0.0% | **D** | pool-worker.ts:2015 -> parallel-indexer.ts:5702 `? 1 : null` | 3 of 217,481 -- all fixtures (2 .c drafts, 1 rust). C, C++, Rust, Zig, F#, Nim, Clean and PowerShell all publish isDeclaration, and production src/ still contributes 0. import-resolution.ts:639/1294 reads it as a name-resolution tie-breaker, so the tie-breaker never fires on this store. See SC-4. |
| `brain_symbol.is_getter` | 2 / 217481 = 0.0% | **D** | pool-worker.ts:1936 -> parallel-indexer.ts:5662 | 2 of 217,481, both `name` in fixtures/wave2-symbol-cols/inherit.dart. Only the Dart analyzer publishes isGetter (real-dart-analyzer.ts:1641). NO WRITER for TypeScript, Python, Java or C#, which is what the read paths need. See SC-3. |
| `brain_symbol.is_override` | 7 / 217481 = 0.0% | **D** | pool-worker.ts:1934 (two-seam read) -> parallel-indexer.ts:5661 `=== true ? 1 : null` | 7 of 217,481 = 0.003%. The writer is wired TWICE (top-level and metadata seam) and the INSERT binds it; the analyzers publish it (real-typescript-analyzer.ts:5125, real-csharp-analyzer.ts:2273, dart 1641). The 7 rows are 6 C#/TS fixtures under script/m14/tmp/ plus fixtures/wave2-symbol-cols/inherit.ts -- ZERO from production src/. Since the store, the policy and the analyzers are all present, the remaining drop is upstream (the analyzers rarely emit the key on real code). See SC-3. |
| `brain_symbol.is_setter` | 0 / 217481 = 0.0% | **D** | pool-worker.ts:1937 -> parallel-indexer.ts:5663; NO PRODUCER | 0 of 217,481. The only analyzer that publishes isSetter is Dart (real-dart-analyzer.ts:1641) and this corpus holds 2 Dart files. The column is declared, bound and permanently empty. See SC-3. |
| `brain_symbol.is_static` | 217481 / 217481 = 100.0% | **B** | parallel-indexer.ts:5656 `symbol.isStatic ? 1 : 0`; source pool-worker.ts:1964 | 100% non-null, 155 true. The `? 1 : 0` binding writes 0 where the analyzer said NOTHING, collapsing 'explicitly not static' and 'never classified' into one value -- the very tri-state the same file argues for at :5640 for is_override. 117 of 155 are TypeScript. See SC-7. |
| `brain_symbol.layer` | 217481 / 217481 = 100.0% | **B** | parallel-indexer.ts:5636 `symbol.layer || fileLayer`; classifier :4996 | 100% non-null but 216,627/217,481 = 99.6% 'core'. The classifier fires only on path segments (/ui/, /db/, /services/...) that this repo does not use, so db=67, service=27, test=760 and ui=0: four of five values are unreachable on this corpus. It then feeds a gravity multiplier and the layerFlow evidence string ('core->core' on ~99% of edges). |
| `brain_symbol.line_end` | 217481 / 217481 = 100.0% | **A** | parallel-indexer.ts:5637 | Bounds for snippets and citations; 100%. |
| `brain_symbol.line_start` | 217481 / 217481 = 100.0% | **A** | parallel-indexer.ts:5636 | Bounds for snippets and citations; 100%. |
| `brain_symbol.name` | 217481 / 217481 = 100.0% | **A** | parallel-indexer.ts:5633 | Primary lexical key; the bb_search surface. |
| `brain_symbol.owner_symbol_id` | 90537 / 217481 = 41.6% | **C** | parallel-indexer.ts:5634 ownerName/scope resolution | 41.6% = 90,537, 0 orphans. Top-level declarations legitimately have no owner. Indexed by brain_symbol_project_owner_idx. |
| `brain_symbol.parameters` | 28599 / 217481 = 13.2% | **C** | parallel-indexer.ts:5642 | 13.2% non-null (9.7% non-empty). Only callables carry parameters, and TS properties+constants are 149,265 of 217,481 rows. Analyzer-dependent for the long tail. |
| `brain_symbol.project_id` | 217481 / 217481 = 100.0% | **A** | parallel-indexer.ts:5631 | Single-project store; a constant that is correct by construction. |
| `brain_symbol.qualified_calls` | 21833 / 217481 = 10.0% | **C** | pool-worker.ts:1938 -> parallel-indexer.ts:5644 | 21,833 = 10.0%. Read by orphans.ts:817 (orphan detection) and cross-language-symbol-discovery.ts:1564. Solidity, Go, Java and Vue publish it; TypeScript does not, which is why the orphan census under-reports. |
| `brain_symbol.qualified_name` | 217481 / 217481 = 100.0% | **B** | parallel-indexer.ts:5634 (`symbol.qualifiedName || symbol.name`) | 100% non-null, but the fallback means it is NOT always a qualified path: where an analyzer published no FQN the column silently holds the bare name. Any reader that treats non-NULL qualified_name as 'a namespace path exists' is wrong on the fallback population. See SC-9. |
| `brain_symbol.return_type` | 145237 / 217481 = 66.8% | **C** | parallel-indexer.ts:5643 (`symbol.returnType || null`) | 66.8%. Population limit, not a seam defect: 75,003 properties, 74,262 constants and 2,026 interfaces legitimately have no return type. Code-bearing kinds are near 100%. |
| `brain_symbol.scope_kind` | 211622 / 217481 = 97.3% | **A** | parallel-indexer.ts:5690 `symbol.scope || null` | 97.3%; the 5,859 NULLs are scope-less top-level declarations. Bound by the M60.P1 enumeration. |
| `brain_symbol.source_text` | 44448 / 217481 = 20.4% | **C** | parallel-indexer.ts:5689 `boundSourceText(symbol.snippet, ...)` | 44,448/217,481 = 20.4%. BY DESIGN (W7 snippet-kind rule, pool-worker.ts:1495/1515): function, class, method, interface, impl, struct, constructor plus a language-gated set are admitted; property, constant, variable, enum_member, module are excluded BY NAME. Consequence MEASURED (SC-1): a token that exists only inside an excluded kind's initialiser is unreachable by content search. |
| `brain_symbol.super_types` | 136 / 217481 = 0.1% | **D** | pool-worker.ts:2150 allowlist -> parallel-indexer.ts:5705 | 136 of 217,481 = 0.06%. THE most consequential empty read-path column: member-owner-resolution.ts:263 and override-retarget.ts:64 walk it to resolve inherited members and retarget override edges, and override-retarget.ts:68 returns immediately when the map is empty. Only 11 of 50 analyzers publish superTypes, and the 136 stored rows are fixtures/validation rows or one symbol per analyzer file. See SS3.2 and SC-6. |
| `brain_symbol.symbol_type` | 217481 / 217481 = 100.0% | **A** | parallel-indexer.ts:5635 symbolKind | Drives the kind filter every tool exposes. |
| `brain_symbol.time_created` | 217481 / 217481 = 100.0% | **A** | DDL default | Timestamps; not a semantic field. |
| `brain_symbol.time_updated` | 217481 / 217481 = 100.0% | **A** | parallel-indexer.ts INSERT (resets on every file reindex) | Timestamps. Used by freshness/content-fts marker invalidation, NOT by incremental indexing (which keys on brain_file.file_hash). |
| `brain_symbol.visibility` | 217481 / 217481 = 100.0% | **B** | parallel-indexer.ts:5641 `symbol.visibility || "public"` | 100% non-null, but 31,651+ rows are the `|| "public"` INITIALISER rather than a measured fact. json 46,339 + markdown 29,437 + graphql 4,203 + yaml 741 + toml 61 = 80,781 non-code symbols are all 'public' because the fallback fired. doc-engine.ts:1313 treats visibility==='public' as 'exported', so data symbols become documentation exports. See SC-16. |


### 2.2 The remaining ten tables

| table.column | rows non-null / total | class | writer (file:line) or NO WRITER | what it means for the product |
|---|---|---|---|---|
| `brain_index_status.status` | 1/1 = 'partial' | **A** | parallel-indexer.ts updateIndexStatus | Honest: the store carries 7,383 files from a run whose `performance_stats` second entry records `totalFiles 7383, successFiles 9` for a 1-worker run, and `last_incremental_index` is NULL. See §3.7. |
| `brain_index_status.last_incremental_index` | 0/1 | **C** | parallel-indexer.ts (only on an incremental run) | No incremental run has happened yet. Correct: `last_full_index` is set, the incremental timestamp is not. |
| `brain_index_status.indexing_errors` | 1/1, `[]` | **A** | parallel-indexer.ts | Empty array = no errors recorded. Consistent with `performance_stats.counts.errorFiles=0`. |
| `brain_index_status.codebase_fingerprint` | 1/1 | **D** (schema side) | `migrateSchemaColumns` (schema-ddl.ts:1160) | The column exists and is populated ONLY because `migrateSchemaColumns` adds it on every open. It is absent from `DDL` and absent from `brain.sql.ts`. Functionally fine, but the schema has an undocumented "column added by migration only" state — see SC-20. |
| `brain_index_status.codebase_git` | 1/1 | **D** (schema side) | same | Same as above: `git rev-parse` result, persisted, not in either DDL declaration. |
| `brain_project_health.complexity_score` | 1/1 = 57 | **A** | cross-language-intelligence-persister.ts:686 | A real computed score. |
| `brain_project_health.maintainability_score` | 1/1 = 83 | **A** | idem | Real. |
| `brain_project_health.code_quality_score` | 1/1 = 47 | **A** | idem | Real. |
| `brain_project_health.technical_debt_score` | 1/1 but 0 | **B** | cross-language-intelligence.ts:1096 `Math.min(100, cycles*10 + drifts*5)` then persister:689 | The value is 0 because BOTH inputs are 0 — `circularDependencies` is hardcoded `[]` at persister:698 ("Not currently gathered in metrics natively") and `contractDrift` is `flatMap` over a `serviceTopology.services` that is EMPTY. So "0 technical debt" is the initialiser, not a measurement. See SC-21. |
| `brain_project_health.service_metrics` | 1/1, `[]` | **B** | persister:696 | Empty because `serviceTopology.services` is empty: no service endpoints were detected on a TypeScript library repo. The column name promises service metrics; it stores an empty array. |
| `brain_project_health.circular_dependencies` | 1/1, `[]` | **B** | persister:698 hardcoded `[]` | A literal, with the comment saying it is not gathered. The column is a lie by construction: it can never be non-empty. |
| `brain_project_health.contract_drift` | 1/1, `[]` | **B** | persister:681 | Derived from an empty service list, so empty for the same reason. |
| `brain_project_health.dependency_metrics` | 1/1 = `{"total":217481,"external":22210}` | **B** | cross-language-intelligence.ts:1099 | `total` is 217,481 — that is the SYMBOL count, not the dependency count. A row named "dependency_metrics" whose `total` is the symbol census answers a different question than its name. |
| `brain_project_health.language_distribution` | 1/1, 53 languages | **A** | idem | Genuinely good: file and line counts per language, percentages. |
| `brain_project_health.performance_bottlenecks` | 1/1, 20 entries | **A** | idem | Real: `main (complexity: 1046) in script/m14/differential.ts` etc. |
| `brain_semantic_embedding.embedding_model` | 30,508/30,508 | **A** | embed pipeline | Two families coexist: `tfidf-v1` (20,135 rows, dims 1..28, sparse token lists) and `nvidia/nemotron-3.5-embed-8b` (10,373 rows, dim 4096, dense blobs). |
| `brain_semantic_embedding.embedding_vector` | 30,508 non-null, but 10,373 are `''` | **B** | idem | The dense rows store the EMPTY STRING here (schema comment says so deliberately) — so "100% non-null" hides that 34% of the column is a placeholder. `embedding_blob` carries the real vector for those. Any consumer that treats a non-null `embedding_vector` as "there is a JSON vector" gets `JSON.parse('')` on 10,373 rows. |
| `brain_semantic_embedding.embedding_blob` | 10,373/30,508 = 34.0% | **C** | embed pipeline | Exactly the dense rows. Correct: sparse tfidf rows have no blob by design. |
| `brain_semantic_embedding.vector_dimension` | 30,508 | **A** | idem | Honest per-row dimension (1..28 for tfidf, 4096 for the dense model). |
| `brain_semantic_embedding.content_hash` | 30,508 | **A** | idem | Invalidation key. |
| `brain_semantic_embedding.semantic_context` | 30,508 | **A** | idem | `{"name":"measure","kind":"function"}` — a real, useful payload. |
| `brain_semantic_embedding.similarity_threshold` | 30,508 (0.15 or 0.7) | **B** | idem | Two values only: 0.15 on all 20,135 tfidf rows and 0.7 on all 10,373 dense rows. It is a per-MODEL default stamped onto every row, not a per-embedding calibrated threshold. A consumer that reads it as a per-row quality gate is reading a constant. |
| `brain_annotation.*` | 1 row | **A** | annotation-store.ts | One real agent note. Provenance columns (`author_class`, `tool_identity`) are enforced by a BEFORE trigger, so they cannot lie. |
| `brain_analysis_run.*` | 2 rows | **A** | run-history.ts | Two completed runs: `patterns` (finding_count 6,895, engine m10.04) and `security` (60, engine m72-security-spec). `completed_at` set on both, `error` NULL on both. Real. |
| `brain_analysis_finding.*` | 6,955 rows | **A** | run-history.ts:172 | 6,895 `patterns` + 60 `security`. Severity: info 6,895 / critical 39 / high 15 / medium 6. Every row has evidence JSON, location, engine_version m10.04. These are REAL analysis runs persisted by `recordRun`. |
| `brain_analysis_finding.limitations` | 6,955 non-null but 60 non-empty | **B** | run-history.ts | `json(limitations)` is called with `[]`, so the column is a 2-character array on 6,895 rows and a real disclosure on the 60 security rows. "Non-null" overstates disclosure by 99%. |
| `brain_analysis_finding.evidence_class` | 60/6,955 = 0.9% | **C** | run-history.ts:172 | Only the security lane sets it; the patterns lane leaves it NULL on 6,895 rows. The column is optional by design but is the 99% case that is empty. |
| `brain_analysis_finding.engine` | 60/6,955 = 0.9% | **C** | run-history.ts:172 | Same split: `m72-security-spec` on 60 rows, NULL on the 6,895 patterns rows. The patterns findings therefore cannot be attributed to an engine except by `engine_version`. See SC-22. |
| `brain_analysis_finding.resolved_at / suppressed_at / mitigated_at` | 0 / 0 / 0 | **C by design** | run-history.ts state machine | All findings are `state='open'`; nothing has been resolved or suppressed yet. Correctly empty. |
| `brain_analysis_occurrence.*` | 6,955 | **A** | run-history.ts | One occurrence per finding, `observed_at` set, run_id set. Consistent cardinality with findings (6,955 = 6,955) because each finding was seen once. |
| `brain_security_flow.*` | 57 rows | **A** | spec engine store.ts | 35 files, 4 rules, all `state='leads'`/`tier='leads'`, severity critical 36 / high 15 / medium 6. source+sink set on 57/57. See §3.8 for the coverage defect. |
| `brain_project_meta.*` | 3 rows | **A** | project-registry / go-module / embed | `path_aliases`, `last_cross_language_phase`, `last_embed_outcome`. Real project facts, correctly keyed. |
| `brain_schema_version.*` | 1 row: v1, m13-universal-brain | **B** | ensureSchema:1204 `INSERT OR IGNORE` | The version is 1 and has been 1 through ~21 additive migrations. It answers "which base schema", not "which schema is this" — see SC-23. |
| `brain_query_cache.*` | 0 rows | **F** | NO WRITER, NO READER | Dropped from `schema-ddl.ts` (line 167 note) and from `brain.sql.ts`, but STILL PRESENT in the live DB because `CREATE TABLE IF NOT EXISTS` removal does not drop anything. Its 3 indexes still exist. See §4. |
| `brain_taint_flow.*` | 0 rows | **F** | gate: security/rebuild/store.ts:49-51 `BB_SECURITY_LEGACY=1` | Producer exists, is wired, and is OFF by default. Documented as an archived rollback store. See §4. |

### 2.3 Every remaining column (complete the 233-column census)

The rows above cover the read-path columns in prose. This table classifies **every other column in the live store** so the census is complete at 233 columns. Timestamps and surrogate keys are class **A** unless stated.

| column | rows non-null / total | class | writer (file:line) or NO WRITER | what it means for the product |
|---|---|---|---|---|
| `brain_analysis_finding.confidence` | 6895 / 6955 = 99.1% | **A** | run-history.ts:172 | 6,895 of 6,955 non-null (99.1%). |
| `brain_analysis_finding.engine_version` | 6955 / 6955 = 100.0% | **A** | run-history.ts:172 | m10.04 on all 6,955 rows. |
| `brain_analysis_finding.evidence` | 6955 / 6955 = 100.0% | **A** | run-history.ts:172 | Real JSON evidence array on 100%. |
| `brain_analysis_finding.fingerprint` | 6955 / 6955 = 100.0% | **A** | run-history.ts:172 | Identity across runs; unique with (project_id,kind). |
| `brain_analysis_finding.first_seen_at` | 6955 / 6955 = 100.0% | **A** | run-history.ts:172 | — |
| `brain_analysis_finding.id` | 6955 / 6955 = 100.0% | **A** | run-history.ts:172 | Finding key. |
| `brain_analysis_finding.kind` | 6955 / 6955 = 100.0% | **A** | run-history.ts:172 | 'patterns' 6,895 / 'security' 60. |
| `brain_analysis_finding.last_seen_at` | 6955 / 6955 = 100.0% | **A** | run-history.ts:172 | — |
| `brain_analysis_finding.location` | 6955 / 6955 = 100.0% | **A** | run-history.ts:172 | file:line of the finding. |
| `brain_analysis_finding.mitigated_at` | 0 / 6955 = 0.0% | **C** | run-history.ts state machine | NULL on all 6,955: nothing has been resolved or suppressed yet. Correctly empty. |
| `brain_analysis_finding.occurrence_count` | 6955 / 6955 = 100.0% | **A** | run-history.ts:172 | 1 on every row (one run seen). |
| `brain_analysis_finding.project_id` | 6955 / 6955 = 100.0% | **A** | run-history.ts:172 | Project scope. |
| `brain_analysis_finding.resolved_at` | 0 / 6955 = 0.0% | **C** | run-history.ts state machine | NULL on all 6,955: nothing has been resolved or suppressed yet. Correctly empty. |
| `brain_analysis_finding.rule` | 6955 / 6955 = 100.0% | **A** | run-history.ts:172 | Rule id that produced the finding. |
| `brain_analysis_finding.severity` | 6955 / 6955 = 100.0% | **A** | run-history.ts:172 | info 6,895 / critical 39 / high 15 / medium 6. |
| `brain_analysis_finding.state` | 6955 / 6955 = 100.0% | **A** | run-history.ts | All 'open'. |
| `brain_analysis_finding.suppressed_at` | 0 / 6955 = 0.0% | **C** | run-history.ts state machine | NULL on all 6,955: nothing has been resolved or suppressed yet. Correctly empty. |
| `brain_analysis_finding.time_created` | 6955 / 6955 = 100.0% | **A** | run-history.ts:172 | Timestamps. |
| `brain_analysis_finding.time_updated` | 6955 / 6955 = 100.0% | **A** | run-history.ts:172 | Timestamps. |
| `brain_analysis_finding.title` | 6955 / 6955 = 100.0% | **A** | run-history.ts:172 | Human title. |
| `brain_analysis_occurrence.engine` | 60 / 6955 = 0.9% | **C** | run-history.ts | 60/6,955 = 0.9%: only the security lane sets it. |
| `brain_analysis_occurrence.engine_version` | 6955 / 6955 = 100.0% | **A** | run-history.ts | m10.04 on all 6,955. |
| `brain_analysis_occurrence.evidence` | 6955 / 6955 = 100.0% | **A** | run-history.ts:172 | Real JSON evidence. |
| `brain_analysis_occurrence.evidence_class` | 60 / 6955 = 0.9% | **C** | run-history.ts:94 | 60/6,955 = 0.9%: only the security lane sets it. |
| `brain_analysis_occurrence.finding_id` | 6955 / 6955 = 100.0% | **A** | run-history.ts:172 | FK to the finding; 6,955 rows for 6,955 findings (seen once each). |
| `brain_analysis_occurrence.id` | 6955 / 6955 = 100.0% | **A** | run-history.ts:172 | Occurrence key. |
| `brain_analysis_occurrence.limitations` | 6955 / 6955 = 100.0% | **B** | run-history.ts | Non-null on 6,955 but '[]' on 6,895: an empty array is not a disclosure. |
| `brain_analysis_occurrence.location` | 6955 / 6955 = 100.0% | **A** | run-history.ts:172 | — |
| `brain_analysis_occurrence.observed_at` | 6955 / 6955 = 100.0% | **A** | run-history.ts:172 | — |
| `brain_analysis_occurrence.run_id` | 6955 / 6955 = 100.0% | **A** | run-history.ts:172 | FK to the run that observed it. |
| `brain_analysis_occurrence.state` | 6955 / 6955 = 100.0% | **A** | run-history.ts:172 | Mirrors the finding state. |
| `brain_analysis_occurrence.time_created` | 6955 / 6955 = 100.0% | **A** | run-history.ts:172 | Timestamps. |
| `brain_analysis_occurrence.time_updated` | 6955 / 6955 = 100.0% | **A** | run-history.ts:172 | Timestamps. |
| `brain_analysis_run.completed_at` | 2 / 2 = 100.0% | **A** | run-history.ts | Set on both runs (25 ms and 35 ms duration). |
| `brain_analysis_run.engine_version` | 2 / 2 = 100.0% | **A** | run-history.ts | m10.04 on both rows. |
| `brain_analysis_run.error` | 0 / 2 = 0.0% | **C** | run-history.ts | NULL on both: no run has errored yet. Correctly empty. |
| `brain_analysis_run.finding_count` | 2 / 2 = 100.0% | **A** | run-history.ts | 6,895 (patterns) + 60 (security) = matches the finding table exactly. |
| `brain_analysis_run.id` | 2 / 2 = 100.0% | **A** | run-history.ts:150 | Run key. |
| `brain_analysis_run.input_hash` | 2 / 2 = 100.0% | **A** | run-history.ts | sha256 of the analysed input; enables skip-if-unchanged. |
| `brain_analysis_run.kind` | 2 / 2 = 100.0% | **A** | run-history.ts | 'patterns' / 'security'. |
| `brain_analysis_run.project_id` | 2 / 2 = 100.0% | **A** | run-history.ts | Project scope. |
| `brain_analysis_run.started_at` | 2 / 2 = 100.0% | **A** | run-history.ts | Real epoch ms. |
| `brain_analysis_run.status` | 2 / 2 = 100.0% | **A** | run-history.ts | Both runs 'completed'. |
| `brain_analysis_run.time_created` | 2 / 2 = 100.0% | **A** | run-history.ts | Timestamps. |
| `brain_analysis_run.time_updated` | 2 / 2 = 100.0% | **A** | run-history.ts | Timestamps. |
| `brain_annotation.author_class` | 1 / 1 = 100.0% | **A** | annotation-store.ts + BEFORE trigger (schema-ddl.ts:604) | 'agent' | 'human', enforced by a trigger so it cannot lie. |
| `brain_annotation.body` | 1 / 1 = 100.0% | **A** | annotation-store.ts | The note text. |
| `brain_annotation.id` | 1 / 1 = 100.0% | **A** | annotation-store.ts | Annotation key. |
| `brain_annotation.project_id` | 1 / 1 = 100.0% | **A** | annotation-store.ts | Project scope. |
| `brain_annotation.symbol_name` | 1 / 1 = 100.0% | **A** | annotation-store.ts | The annotated symbol name (matched by name AND path). |
| `brain_annotation.symbol_path` | 1 / 1 = 100.0% | **A** | annotation-store.ts | File scope of the note. |
| `brain_annotation.time_created` | 1 / 1 = 100.0% | **A** | annotation-store.ts | — |
| `brain_annotation.time_updated` | 1 / 1 = 100.0% | **A** | annotation-store.ts | — |
| `brain_annotation.tool_identity` | 1 / 1 = 100.0% | **A** | annotation-store.ts | Which tool wrote the note. |
| `brain_index_status.frameworks_detected` | 1 / 1 = 100.0% | **A** | parallel-indexer.ts | 57 entries, but heavily polluted with language names ('Markdown','Bash Script','Standard C') — same defect as framework_type (SC-12). |
| `brain_index_status.indexed_files` | 1 / 1 = 100.0% | **A** | parallel-indexer.ts | 7,383 — matches. |
| `brain_index_status.indexing_version` | 1 / 1 = 100.0% | **A** | parallel-indexer.ts | 'v1.0.0'. |
| `brain_index_status.languages_detected` | 1 / 1 = 100.0% | **A** | parallel-indexer.ts | 53 languages, real. |
| `brain_index_status.last_full_index` | 1 / 1 = 100.0% | **A** | parallel-indexer.ts | 1796421803983. |
| `brain_index_status.performance_stats` | 1 / 1 = 100.0% | **A** | parallel-indexer.ts | Two run records with phase timings; the only place an incomplete phase is visible (SC-25). |
| `brain_index_status.project_id` | 1 / 1 = 100.0% | **A** | parallel-indexer.ts updateIndexStatus | Project key. |
| `brain_index_status.time_created` | 1 / 1 = 100.0% | **A** | parallel-indexer.ts | Timestamps. |
| `brain_index_status.time_updated` | 1 / 1 = 100.0% | **A** | parallel-indexer.ts | Timestamps. |
| `brain_index_status.total_files` | 1 / 1 = 100.0% | **A** | parallel-indexer.ts | 7,383 — matches brain_file count exactly. |
| `brain_index_status.total_relationships` | 1 / 1 = 100.0% | **A** | parallel-indexer.ts | 775,926 — matches brain_relationship exactly. |
| `brain_index_status.total_symbols` | 1 / 1 = 100.0% | **A** | parallel-indexer.ts | 217,481 — matches brain_symbol exactly. |
| `brain_project_health.project_id` | 1 / 1 = 100.0% | **A** | persister:671 | Project key. |
| `brain_project_health.time_created` | 1 / 1 = 100.0% | **A** | persister:701 | Timestamps. |
| `brain_project_health.time_updated` | 1 / 1 = 100.0% | **A** | persister:702 | Timestamps. |
| `brain_project_meta.key` | 3 / 3 = 100.0% | **A** | project-registry / go-module / embed | path_aliases | last_cross_language_phase | last_embed_outcome. |
| `brain_project_meta.project_id` | 3 / 3 = 100.0% | **A** | ensureProjectMetaTable users | Project scope. |
| `brain_project_meta.time_updated` | 3 / 3 = 100.0% | **A** | idem | — |
| `brain_project_meta.value` | 3 / 3 = 100.0% | **A** | idem | JSON payload; all 3 parse. |
| `brain_query_cache.cache_expires_at` | 0 / 0 = (empty) | **F** | NO WRITER, NO READER | Table removed from both DDLs but still present in the live store; every column is 0 rows because nothing writes it (SC-27). |
| `brain_query_cache.computation_time_ms` | 0 / 0 = (empty) | **F** | NO WRITER, NO READER | Table removed from both DDLs but still present in the live store; every column is 0 rows because nothing writes it (SC-27). |
| `brain_query_cache.confidence` | 0 / 0 = (empty) | **F** | NO WRITER, NO READER | Table removed from both DDLs but still present in the live store; every column is 0 rows because nothing writes it (SC-27). |
| `brain_query_cache.hit_count` | 0 / 0 = (empty) | **F** | NO WRITER, NO READER | Table removed from both DDLs but still present in the live store; every column is 0 rows because nothing writes it (SC-27). |
| `brain_query_cache.id` | 0 / 0 = (empty) | **F** | NO WRITER, NO READER | Table removed from both DDLs but still present in the live store; every column is 0 rows because nothing writes it (SC-27). |
| `brain_query_cache.project_id` | 0 / 0 = (empty) | **F** | NO WRITER, NO READER | Table removed from both DDLs but still present in the live store; every column is 0 rows because nothing writes it (SC-27). |
| `brain_query_cache.query_hash` | 0 / 0 = (empty) | **F** | NO WRITER, NO READER | Table removed from both DDLs but still present in the live store; every column is 0 rows because nothing writes it (SC-27). |
| `brain_query_cache.query_params` | 0 / 0 = (empty) | **F** | NO WRITER, NO READER | Table removed from both DDLs but still present in the live store; every column is 0 rows because nothing writes it (SC-27). |
| `brain_query_cache.query_type` | 0 / 0 = (empty) | **F** | NO WRITER, NO READER | Table removed from both DDLs but still present in the live store; every column is 0 rows because nothing writes it (SC-27). |
| `brain_query_cache.result_data` | 0 / 0 = (empty) | **F** | NO WRITER, NO READER | Table removed from both DDLs but still present in the live store; every column is 0 rows because nothing writes it (SC-27). |
| `brain_query_cache.time_created` | 0 / 0 = (empty) | **F** | NO WRITER, NO READER | Table removed from both DDLs but still present in the live store; every column is 0 rows because nothing writes it (SC-27). |
| `brain_query_cache.time_updated` | 0 / 0 = (empty) | **F** | NO WRITER, NO READER | Table removed from both DDLs but still present in the live store; every column is 0 rows because nothing writes it (SC-27). |
| `brain_schema_version.applied_at` | 1 / 1 = 100.0% | **A** | ensureSchema:1204 | First-application time; never updated. |
| `brain_schema_version.migration_name` | 1 / 1 = 100.0% | **B** | ensureSchema:1204 | 'm13-universal-brain' — names the base schema, not the current one (SC-23). |
| `brain_schema_version.version` | 1 / 1 = 100.0% | **B** | ensureSchema:1204 INSERT OR IGNORE | Always 1, through ~21 additive migrations (SC-23). |
| `brain_security_flow.evidence` | 57 / 57 = 100.0% | **A** | store.ts | Real spec-engine evidence. |
| `brain_security_flow.file_id` | 57 / 57 = 100.0% | **A** | store.ts | 35 distinct files; 0 in src/ (SC-26). |
| `brain_security_flow.id` | 57 / 57 = 100.0% | **A** | security/rebuild/store.ts | Lead key. |
| `brain_security_flow.project_id` | 57 / 57 = 100.0% | **A** | store.ts | Project scope. |
| `brain_security_flow.rule_id` | 57 / 57 = 100.0% | **A** | store.ts | 4 rules: typescript.cmd.child_process 36, bash.sink.command_substitution 9, javascript.sink.child-process 6, javascript.sink.file-path 6. |
| `brain_security_flow.severity` | 57 / 57 = 100.0% | **A** | store.ts | critical 36 / high 15 / medium 6. |
| `brain_security_flow.sink_line` | 57 / 57 = 100.0% | **A** | store.ts | — |
| `brain_security_flow.sink_symbol_id` | 57 / 57 = 100.0% | **A** | store.ts | Set on 57/57. |
| `brain_security_flow.source_line` | 57 / 57 = 100.0% | **A** | store.ts | — |
| `brain_security_flow.source_symbol_id` | 57 / 57 = 100.0% | **A** | store.ts | Set on 57/57. |
| `brain_security_flow.state` | 57 / 57 = 100.0% | **A** | store.ts | All 'lead' — the store's default and its declared lowest tier. |
| `brain_security_flow.tier` | 57 / 57 = 100.0% | **A** | store.ts | All 'leads'. |
| `brain_security_flow.time_created` | 57 / 57 = 100.0% | **A** | store.ts | Timestamps. |
| `brain_security_flow.time_updated` | 57 / 57 = 100.0% | **A** | store.ts | Timestamps. |
| `brain_security_flow.vulnerability_type` | 57 / 57 = 100.0% | **A** | store.ts | command-injection / file-path / etc. |
| `brain_semantic_embedding.entity_id` | 30508 / 30508 = 100.0% | **A** | embed pipeline | Symbol id; 0 orphans after deleteFileEmbeddings. |
| `brain_semantic_embedding.entity_type` | 30508 / 30508 = 100.0% | **A** | embed pipeline | function 14,918 / class 8,973 / method 3,563 / type 1,486 / interface 1,371 / ... |
| `brain_semantic_embedding.id` | 30508 / 30508 = 100.0% | **A** | embed pipeline | Embedding key. |
| `brain_semantic_embedding.last_updated` | 30508 / 30508 = 100.0% | **A** | embed pipeline | — |
| `brain_semantic_embedding.project_id` | 30508 / 30508 = 100.0% | **A** | embed pipeline | Project scope. |
| `brain_semantic_embedding.time_created` | 30508 / 30508 = 100.0% | **A** | embed pipeline | Timestamps. |
| `brain_semantic_embedding.time_updated` | 30508 / 30508 = 100.0% | **A** | embed pipeline | Timestamps. |
| `brain_taint_flow.cross_language_boundaries` | 0 / 0 = (empty) | **F** | insertTaintSource (parallel-indexer.ts:4617), gated by BB_SECURITY_LEGACY=1 at security/rebuild/store.ts:49-51 | 0 rows by default. Producer exists, is wired, and is env-gated; documented as an archived rollback store with a dated removal condition. |
| `brain_taint_flow.flow_path` | 0 / 0 = (empty) | **F** | insertTaintSource (parallel-indexer.ts:4617), gated by BB_SECURITY_LEGACY=1 at security/rebuild/store.ts:49-51 | 0 rows by default. Producer exists, is wired, and is env-gated; documented as an archived rollback store with a dated removal condition. |
| `brain_taint_flow.id` | 0 / 0 = (empty) | **F** | insertTaintSource (parallel-indexer.ts:4617), gated by BB_SECURITY_LEGACY=1 at security/rebuild/store.ts:49-51 | 0 rows by default. Producer exists, is wired, and is env-gated; documented as an archived rollback store with a dated removal condition. |
| `brain_taint_flow.is_mitigated` | 0 / 0 = (empty) | **F** | insertTaintSource (parallel-indexer.ts:4617), gated by BB_SECURITY_LEGACY=1 at security/rebuild/store.ts:49-51 | 0 rows by default. Producer exists, is wired, and is env-gated; documented as an archived rollback store with a dated removal condition. |
| `brain_taint_flow.mitigation_steps` | 0 / 0 = (empty) | **F** | insertTaintSource (parallel-indexer.ts:4617), gated by BB_SECURITY_LEGACY=1 at security/rebuild/store.ts:49-51 | 0 rows by default. Producer exists, is wired, and is env-gated; documented as an archived rollback store with a dated removal condition. |
| `brain_taint_flow.project_id` | 0 / 0 = (empty) | **F** | insertTaintSource (parallel-indexer.ts:4617), gated by BB_SECURITY_LEGACY=1 at security/rebuild/store.ts:49-51 | 0 rows by default. Producer exists, is wired, and is env-gated; documented as an archived rollback store with a dated removal condition. |
| `brain_taint_flow.severity` | 0 / 0 = (empty) | **F** | insertTaintSource (parallel-indexer.ts:4617), gated by BB_SECURITY_LEGACY=1 at security/rebuild/store.ts:49-51 | 0 rows by default. Producer exists, is wired, and is env-gated; documented as an archived rollback store with a dated removal condition. |
| `brain_taint_flow.sink_symbol_id` | 0 / 0 = (empty) | **F** | insertTaintSource (parallel-indexer.ts:4617), gated by BB_SECURITY_LEGACY=1 at security/rebuild/store.ts:49-51 | 0 rows by default. Producer exists, is wired, and is env-gated; documented as an archived rollback store with a dated removal condition. |
| `brain_taint_flow.sink_type` | 0 / 0 = (empty) | **F** | insertTaintSource (parallel-indexer.ts:4617), gated by BB_SECURITY_LEGACY=1 at security/rebuild/store.ts:49-51 | 0 rows by default. Producer exists, is wired, and is env-gated; documented as an archived rollback store with a dated removal condition. |
| `brain_taint_flow.source_symbol_id` | 0 / 0 = (empty) | **F** | insertTaintSource (parallel-indexer.ts:4617), gated by BB_SECURITY_LEGACY=1 at security/rebuild/store.ts:49-51 | 0 rows by default. Producer exists, is wired, and is env-gated; documented as an archived rollback store with a dated removal condition. |
| `brain_taint_flow.source_type` | 0 / 0 = (empty) | **F** | insertTaintSource (parallel-indexer.ts:4617), gated by BB_SECURITY_LEGACY=1 at security/rebuild/store.ts:49-51 | 0 rows by default. Producer exists, is wired, and is env-gated; documented as an archived rollback store with a dated removal condition. |
| `brain_taint_flow.time_created` | 0 / 0 = (empty) | **F** | insertTaintSource (parallel-indexer.ts:4617), gated by BB_SECURITY_LEGACY=1 at security/rebuild/store.ts:49-51 | 0 rows by default. Producer exists, is wired, and is env-gated; documented as an archived rollback store with a dated removal condition. |
| `brain_taint_flow.time_updated` | 0 / 0 = (empty) | **F** | insertTaintSource (parallel-indexer.ts:4617), gated by BB_SECURITY_LEGACY=1 at security/rebuild/store.ts:49-51 | 0 rows by default. Producer exists, is wired, and is env-gated; documented as an archived rollback store with a dated removal condition. |
| `brain_taint_flow.vulnerability_type` | 0 / 0 = (empty) | **F** | insertTaintSource (parallel-indexer.ts:4617), gated by BB_SECURITY_LEGACY=1 at security/rebuild/store.ts:49-51 | 0 rows by default. Producer exists, is wired, and is env-gated; documented as an archived rollback store with a dated removal condition. |


Census completeness: **233 of 233 columns** in the live DB appear in this document (109 classified in the 2.1/2.2 tables, 124 here). Final distribution over the 233: **A 149, B 22, C 24, D 10, F 26** (the 26 F rows are the two empty tables' columns, counted per column; as tables there are **2**).

## 3. Read-path columns in depth

Each of these is a column whose emptiness or wrongness is visible to a user of a tool.

### 3.1 `source_text` — 44,448 / 217,481 = 20.4%, and the gap IS a user-visible defect

The record says 20.4% is by design because only "snippet kinds" store a body. That is HALF right and the half that is wrong matters.

The design is real: `carriesSnippet()` (pool-worker.ts:1531) admits `function, class, method, interface, impl, struct, constructor` plus a language-gated set (`type/enum/namespace/module` for TS, etc.). The comment at pool-worker.ts:1515 states the exclusion deliberately: "property / variable / constant / enum_member — 167,684 symbols whose name and qualified name already carry all the signal a one-line body would add."

The measurement says that claim is FALSE for some of those bodies, and content search is where it shows. Content search matches on `name LIKE ? OR qualified_name LIKE ? OR docstring LIKE ? OR source_text LIKE ?` (content-search.ts:449-455 bounded path, :347 classic path). A symbol whose kind is excluded has NULL `source_text`, so **every word that appears only inside that symbol's body is unreachable**, even though the word is genuinely in the file and genuinely describes the system.

MEASURED on four tokens, each verified present in the source tree at the indexed commit `7306597d`, each living ONLY inside a `constant` array initialiser, each returning **0 rows** from the exact content-search predicate:

| token | the constant it lives in (line at 7306597d:src/ast/…) | content-search rows |
|---|---|---|
| `CompletableFuture` | `JAVA_STDLIB_TYPES`, engine.ts:2615 | **0** |
| `itertools` | `PYTHON_STDLIB_TYPES`, engine.ts:2622 | **0** |
| `plaintext` | `NON_CODE_LANGUAGES`, analysis-exclusions.ts | **0** |
| `tree-sitter-matlab.wasm` | `PATCHED_GRAMMAR_SHA256`, engine.ts | **0** |

Controls proving the predicate works and that these four are not merely absent from the corpus: `resolveSpecifierPath` (inside a function body, `source_text` present) returns 5; `isHardNoisePath` returns 12. So the retrieval machinery is healthy; the *body column* is what is missing.

Consequence, stated as the user sees it: an agent asking "which languages does bb treat as non-code?" cannot find `plaintext` by content search; an agent asking "does bb support CompletableFuture?" cannot find the Java stdlib list. This is SC-1. The fix is not "store every body" (the comment's cost estimate — ~167k bodies — is real); it is to admit `constant`/`property` bodies **when the initialiser is a literal array/object/string**, which is exactly the shape whose words are unreachable and whose size is small.

### 3.2 `super_types` — 136 / 217,481. (a) Which number is wrong: NOT the 136.

The two numbers measure different things and both are correct:

- **136** = symbols whose `super_types` column is non-null (120 classes + 16 interfaces).
- **213 heritage edges** = `extends` 81 + `implements` 82 + `overrides` 50.

The join proves the 136 is CONSISTENT: of the 204 distinct source symbols behind the 163 extends/implements edges, 143 carry `super_types` (78 of 81 extends sources, 65 of 82 implements sources). Of the 50 `overrides` edges, **0** sources carry `super_types` — which is correct, because an override is on a METHOD and methods do not declare supertypes; the hierarchy lives on the method's OWNER.

What is wrong is neither number — it is that **the 136 is 0.06% of the corpus**, and the production surface is not covered. `src/` alone contains 71 symbols with `super_types` (TypeScript is the one analyzer that publishes it reliably, real-typescript-analyzer.ts:4238/4257), and Python (2), C# (15), PHP (6) and Java (4) are near-empty even though their analyzers publish the key. The stored 136 rows sit overwhelmingly in `fixtures/`, `validation/` and `script/` — 89 distinct files, most contributing exactly 1 row.

**Consequence in one sentence:** `override-retarget.ts:64-68` builds its project-wide hierarchy only from `super_types IS NOT NULL` and returns `{scanned:0}` the moment that map is empty, so for 265,564 of 265,564 symbols written by the production path outside `src/` the override-retarget pass cannot run at all — which is why the 50 `overrides` rows are still name-resolved and 2 of them are self-loops on `first-parent-guess` (SC-24), and why `member-owner-resolution.ts` (which walks the same map at :371) resolves inherited members only for the 143 symbols that made it in.

Note the honest degradation: the code says so. `override-retarget.ts:39` states NULL means "no heritage or pre-SDJ-8 row" and that the fallback is the previous name-only behaviour. That is a *declared* absence, not a silent one — but it means the capability the column exists for is operating at 0.06% of the corpus.

### 3.3 `is_override` 7 · `is_getter` 2 · `is_setter` 0 · `is_abstract` 10 · `is_static` 155

**Which languages should populate them, and do they?**

| flag | should populate | publishers that exist | rows stored | production `src/` rows |
|---|---|---|---|---|
| `is_override` | TS, Java, C#, Dart, Kotlin, Scala, Rust, F#, PHP | TS (metadata.isOverride :5125), C# (:2273), Dart (:1641), F# (:1530) | 7 | **0** |
| `is_getter` | TS (get accessor), C#, Dart, Kotlin | Dart only (:1641) | 2 | **0** |
| `is_setter` | TS (set accessor), C#, Dart, Kotlin | Dart only (:1641) | 0 | **0** |
| `is_abstract` | Java, C#, TS, Dart | Java (:1330), C# (metadata only), Dart | 10 | **8** |
| `is_static` | TS, Java, C#, Dart, Python | TS, Java (:1638), C#, Dart, Python (:2692) | 155 | **117** |

The writers are all present and correctly wired — this is NOT a seam defect any more. `pool-worker.ts:1934-1937` reads both seams (top-level and `metadata`), `pool-worker.ts:2152-2154` carries them through the allowlist, and `parallel-indexer.ts:5661-5663` binds them with the correct tri-state policy (`=== true ? 1 : null`). The record's "DB-T1 fixed this" is TRUE as a code fact.

What the data shows is the NEXT hop: **the analyzers do not emit these keys on real code**. TypeScript's `isOverride` lives at real-typescript-analyzer.ts:5125 inside a branch whose condition is rarely reached on this codebase; the C# rows are 6 hand-written fixture files under `script/m14/tmp/`; the only `is_getter` rows are 2 Dart fixture properties. And `is_abstract`/`is_static`, though bound with `? 1 : 0`, write **0 rather than NULL where the analyzer said nothing** — collapsing "explicitly not static" and "never classified", the exact tri-state the same file argues for at :5640 for `is_override`. That is why `is_static` reads 100% non-null: it is 217,481 booleans, 155 of them true.

**Consequence:** any read path that wants "show me the overrides" or "show me the accessors" has 9 rows to work with in a 217,481-symbol corpus. SC-3 and SC-7.

### 3.4 `is_declaration` — 3 / 217,481, all fixtures

The writer is wired (`pool-worker.ts:2015` → `parallel-indexer.ts:5702`), the producers publish it (C `real-cpp-analyzer.ts:5181`, Rust, Zig, F# `:1744`, Nim `:653`, Clean `:2923`, PowerShell), and the consumers are real: `import-resolution.ts:639` and `:1294` use it as a `COALESCE(is_declaration,0) ASC` tie-breaker so a definition wins over a prototype of the same name. The 3 stored rows are 2 `.c` drafts and 1 rust fixture. **Consequence:** the declaration/definition tie-breaker never fires on this store; every name collision resolves by the older file-proximity rule instead. SC-4.

### 3.5 `docstring` — 89 / 217,481. Is the documented promise held? NO.

The documented guarantee exists and is explicit:

- `docs/BB_SEARCH.md:32` — the `content` mode searches "name + qualified name + **docstring + stored bounded body**".
- `docs/BB_DOC.md:121` — the `symbol` mode returns "…signature, bounds, **docstring**, inbound/outbound relationships…".
- `docs/BB_DOC.md:124` — the `feature` mode is a "lexical match over name, qualified name, **docstring**".
- `docs/EMBEDDINGS.md:151` — the corpus is "symbol + docstring, not full file text".

The column is populated on 89 rows = 0.04%, and the 19 analyzers that publish a docstring are python 41 / graphql 18 / yaml 16 / r 11 / solidity 3 / the rest. The TypeScript analyzer — 131,134 symbols, 60% of the corpus — publishes the key but extracts nothing on this codebase. Python, which should extract docstrings from every `"""…"""`, yields 41.

So the promise holds **structurally** (the column exists, is bound, is indexed into the trigram FTS, is selectable) and fails **in practice** (there is almost nothing in it). A grep for a docstring phrase in a tool's documentation therefore cannot find the implementation more than 0.04% of the time. SC-2.

### 3.6 `api_contract_path` — 38 / 217,481. A stub that knows it is a stub.

Purpose: a deterministic route/URL binding so a backend handler and a frontend fetch can be joined without name guessing (`brain.sql.ts:107`, `engine.ts:522`). Readers: `doc-engine.ts:883` (the `api` documentation mode), `:1155`, `:1289`, `:1633`, and `:1793` (the coverage census).

All 38 rows are GitHub-Actions workflow-step symbols (`item_0`…`item_5`) in `.github/workflows/*.yml`, assigned `github-actions:<job>#<n>` by the YAML analyzer, plus 1 fixture. **Zero TypeScript and zero Java route symbols**, despite `real-java-analyzer.ts:1637` publishing it and the TS analyzer doing the same.

`docs/BB_DOC.md:176` already states the honest position: "`api_contract_path` and route-ish types have been empty on the indexed corpora". `doc-engine.ts:1771` repeats it ("the `api` mode was measured against 8 corpora and found `api_contract_path` empty"). So this is a **declared stub, not a lying capability** — the tool tells the user the mode is empty. SC-10 severity low: the only defect is that the three workflow rows make the census non-zero, which could read as "the feature works somewhere".

### 3.7 `brain_index_status.status = 'partial'` — honest

Verified. `performance_stats.runs` holds two entries:

1. `totalFiles 7477, processedFiles 7477, successFiles 7477, workerCount 7, parseMs 1,724,427, dbFlushMs 1,943,039, totalWallMs 3,224,479`.
2. `generatedAt …421803570, mode worker-pool, counts {totalFiles 7383, processedFiles 7383, successFiles 9, workerCount 1, parsedFiles 9}` with no `postProcessingMs`.

So the second run re-walked 7,383 files, parsed 9 and, crucially, did **not** complete its post-processing phase. `total_files=7,383`, `indexed_files=7,383`, `last_full_index` set, `last_incremental_index` NULL. The status is `partial` because the last run did not complete every phase — that is R6 working as designed: it refuses to certify `complete` after a run that died. **Honest.** The one thing which is not reflected is *which* phase is incomplete; the column is a three-state word where a phase list would be actionable. SC-25 severity low.

### 3.8 `brain_security_flow` — 57 rows, and ZERO of them in `src/`

The store is real: 57 leads, 35 files, 4 rules (`typescript.cmd.child_process` 36, `bash.sink.command_substitution` 9, `javascript.sink.child-process` 6, `javascript.sink.file-path` 6), every row with source and sink symbol ids and line numbers.

The defect is COVERAGE, and it is a schema-adjacent finding because the table is the only place the capability can be observed: **every one of the 57 rows is in `script/`, `validation/` or `ide/`**. Not one of the **22 `src/` files that use `child_process`/`execSync`/`spawn(`** produced a lead, in a store whose largest rule is `typescript.cmd.child_process`. `brain_security_flow.file_id` is set on all 57 rows, so the schema is not the obstruction — the spec engine's path filter is. SC-26 severity high (an empty security read path is a lying capability).

## 4. Tables: keep / populate / drop

| table | rows | producer exists? | wired? | documented? | recommendation |
|---|---|---|---|---|---|
| `brain_analysis_finding` | 6,955 | yes — `run-history.ts:172` | yes, via `recordRun:true` | `docs/TOOLS_OVERVIEW.md:66` promises exactly this | **KEEP + POPULATE.** It is the only durable evidence store, and it works: 6,895 patterns + 60 security findings with evidence and confidence. Add: populate `engine` on the patterns lane (currently NULL on 6,895) and stop writing `limitations` as `[]`. |
| `brain_analysis_occurrence` | 6,955 | yes — `run-history.ts:76` | yes | `docs/TOOLS_OVERVIEW.md:66` | **KEEP.** One row per finding per run, cardinality correct. |
| `brain_analysis_run` | 2 | yes — `run-history.ts` | yes | `docs/TOOLS_OVERVIEW.md:66` | **KEEP.** Two completed runs with real input hashes and durations. Under-populated only because `recordRun` defaults to false — that is a tool-default question, not a schema defect. |
| `brain_security_flow` | 57 | yes — security/rebuild/store.ts | **yes**, on by default | `docs/BB_SECURITY.md`, `docs/TOOLS_OVERVIEW.md:66` | **KEEP + FIX COVERAGE.** The store works; the engine misses 100% of `src/`. |
| `brain_taint_flow` | **0** | yes — `parallel-indexer.ts:4617 insertTaintSource` | **NO — gated** at `src/intelligence/security/rebuild/store.ts:49-51` (`env.BB_SECURITY_LEGACY === "1"`) | yes — declared an archived rollback store in `schema-ddl.ts:277-292` and `docs/BB_SECURITY.md:328/580` | **KEEP (agreeing with the enrichment lane, for a different reason).** The DDL comment carries a dated, checkable removal condition (ship 0.3.0 OR no code path sets the gate for a release) and a proven fixture that the gate writes 2 rows. An empty table with a named, env-gated, fixture-proven rollback writer is a deliberate state, not a defect — the failure mode a schema review must guard against is an empty table whose writer does not exist, which this is not. What I would ADD to the removal ledger: the table carries 5 indexes (`brain_taint_project_idx`, `_source_idx`, `_sink_idx`, `_vuln_idx`, `_severity_idx`) that no read path can exercise while the gate is off, so it is 5 explicit indexes (plus the PK autoindex) of pure write-amplification on every fresh DB. |
| `brain_query_cache` | **0** | **NO WRITER** | no | **NO — removed from both DDLs** | **DROP from the live DB.** This is the one table where the schema and the store disagree in the direction that matters: `schema-ddl.ts:167` and `brain.sql.ts:369` both say "REMOVED", and the live DB still has the table *and its three indexes*, because dropping a `CREATE TABLE IF NOT EXISTS` never drops anything. Two hits remain — `parallel-indexer.ts:10231` (the wipe list) and `project-registry.ts:404` (the re-key list) — and both are cheap dead work. The DDL note says the removal already happened; the store proves it did not. SC-27. |
| `brain_project_health` | 1 | yes — cross-language-intelligence-persister.ts:671 | yes | implied by bb_health | **KEEP but STOP LYING IN IT.** Four of its twelve value columns are constants or empty arrays (§2.2). Either populate `circular_dependencies`/`contract_drift`/`service_metrics` from a real pass, or drop those three columns; keep `language_distribution`, `complexity_score`, `maintainability_score`, `code_quality_score`, `performance_bottlenecks` which are genuinely computed. |
| `brain_semantic_embedding` | 30,508 | yes | yes | `docs/EMBEDDINGS.md` | **KEEP.** Two model families coexist correctly; `embedding_blob` covers the dense rows. Only `similarity_threshold` is a stamped constant. |
| `brain_annotation` | 1 | yes — annotation-store.ts | yes | `docs/BB_ANNOTATE.md` | **KEEP.** Provenance is trigger-enforced. |
| `brain_project_meta` | 3 | yes | yes | new (P1-1) | **KEEP.** Key/value is the right shape and it is being used. |
| `brain_symbol_content_fts` | 217,481 (shadow `_content`/`_docsize` = 217,481) | yes — `rebuildContentSearchIndex` | yes, marker present and current | `docs/BB_SEARCH.md:32` | **KEEP.** Indexed exactly the eligible population (217,481 of 217,481). Note: `SELECT count(*) FROM brain_symbol_content_fts` **fails** under `sqlite3` because the CLI has no FTS5 module; the shadow tables are the read-safe proxy. |

## 5. Missing columns / tables vs the documented product surface

**No missing table was found** for a documented capability. I checked the 16 tools against the schema: every one reads only `brain_file`, `brain_symbol`, `brain_relationship`, `brain_import`, `brain_security_flow`, `brain_analysis_*`, `brain_annotation`, `brain_semantic_embedding` and `brain_project_meta`, and each of those exists and is populated. Specifically:

- `bb_test_intel` / `bb_test_quality` — `docs/BB_TEST_INTEL.md:21` says "Static, evidence-based test intelligence over the current `brain_*` tables" and `:168` says both modes "publish the denominators". It needs **no** table of its own: it derives from `brain_relationship` (`calls`, `instantiates`) joined to `brain_file.is_test_file`. That is what `test-intel.ts:567` does. **No missing table.**
- `bb_visualize` regions/gravity — `docs/BB_VISUALIZE.md` documents regions as a *rendering* of `relative_path` and node size from "the index's own gravity score". Both come from stored columns (`brain_symbol.gravity_score`, `brain_file.relative_path`). No `brain_region` table is documented or needed. **No missing table** — but see SC-13: the gravity it renders measures visibility×complexity, not centrality.
- `bb_doc` docstring quality — `docs/BB_DOC.md:121` promises a "docstring" fact, not a *quality score*. There is no `docstring_quality` column promised anywhere, so its absence is not a drift. What IS a drift is the 89-row content behind the promise (§3.5). **No missing column; a missing population.**
- The honesty contract's "declared absence" — `docs/IDE-HONESTY-CONTRACT.md` requires absences be DECLARED to the user, and every declaration I traced is computed at request time (`relations.ts:380` groups by `target_basis`; `content -search` reports `bodyCoverage`; `brain_health` reports `structuralVoids`). None of them needs a stored row. **No missing table.** A `brain_declared_absence` table would be an anti-pattern: it would let a stale declaration outlive the fact it declares.
- `brain_symbol_content_fts_meta` — exists and is the marker that gates the trigram fast path. Correct.

Two things that ARE missing at the column level, both below the "documented capability" bar and both reported as defects rather than gaps:

- **No `brain_index_status.completed_phases`** (or equivalent). R6 can only record `partial`; it cannot say which phase died, and the `performance_stats` blob is the only place that information exists (and for the second run the `postProcessingMs` key is simply absent). SC-25.
- **No index on `brain_symbol(project_id, name COLLATE NOCASE, symbol_type)` that a content search with a kind filter can use.** `brain_sym_proj_name_nocase_idx` exists, so the name phase is covered; the symbol_kind filter is applied on top. NOT MEASURED with EXPLAIN QUERY PLAN — see §8.

## 6. Schema drift: `schema-ddl.ts` vs `brain.sql.ts` vs live DB

**No drift between `schema-ddl.ts` and the live DB for the ten tables the DDL defines.** Verified by executing the real `DDL` constant into a fresh database and diffing `PRAGMA table_xinfo`, `index_list`, `index_info` and `sqlite_master` trigger SQL against the live store: every column, type, NOT NULL, default, generated-column expression, index and trigger matched. That is a positive finding and it is not the usual outcome.

Drift exists in three other directions:

1. **Live DB carries a table both DDLs declare REMOVED.** `brain_query_cache` (+ `brain_cache_project_idx`, `brain_cache_query_type_idx`, `brain_cache_hash_idx`) is absent from `schema-ddl.ts` (removed at line 167) and from `brain.sql.ts` (line 369), and present in the live DB with 0 rows. `CREATE TABLE IF NOT EXISTS` cannot express a drop, and no `DROP TABLE` migration exists for it. SC-27.
2. **Live DB carries two no-longer-declared indexes on a declared table.** `brain_cache_project_idx`/`brain_cache_query_type_idx`/`brain_cache_hash_idx` are the cache table's; nothing to reconcile. No other stale index was found — the drift check reported 0 index differences on every other table, and `brain_symbol_type_cover_idx` (dropped by `ensureRelationshipEvidenceClassColumn`) is correctly gone.
3. **`brain.sql.ts` diverges from BOTH `schema-ddl.ts` and the live DB** — the drizzle mirror is stale:
   - `BrainIndexStatusTable` declares 15 columns and omits `codebase_fingerprint` and `codebase_git`, which `schema-ddl.ts:1160-1161` adds by `ALTER TABLE` and which the live DB has. Anyone writing through drizzle loses these two columns silently.
   - `BrainAnalysisFindingTable` declares 17 columns; `schema-ddl.ts:1214-1220` and the live DB define 23, and `run-history.ts:90-94` adds `location`, `limitations`, `evidence_class`, `engine`, `engine_version` by ALTER. Drizzle cannot see them.
   - `BrainAnalysisOccurrenceTable` declares the same 5-column shortfall.
   - `BrainAnalysisFindingTable` declares `index("brain_analysis_finding_fingerprint_idx")` — **that index does not exist in the live DB**, and `schema-ddl.ts` does not create it. Drizzle's mirror invents an index.
   The exact differing statements are `src/brain/brain.sql.ts:402` (`BrainIndexStatusTable`), `:321` (`BrainAnalysisFindingTable`), `:349` (`BrainAnalysisOccurrenceTable`). SC-20.
4. **Live DB is at `brain_schema_version` 1 / `m13-universal-brain` while `SCHEMA_VERSION = 1`** and ~21 additive migrations have landed since. The version column is not a migration ledger. SC-23.

## 7. DEFECTS

Severity: **HIGH** = a documented capability returns wrong or empty answers; **MED** = a column misleads a consumer or hides a real gap; **LOW** = dead schema or cosmetic.

| id | where | what is wrong | measurement | severity |
|---|---|---|---|---|
| **SC-1** | `src/ast/pool-worker.ts:1495-1537` (`SNIPPET_KINDS` / `carriesSnippet`) | `property`/`constant`/`variable`/`enum_member`/`module` bodies are never stored, and content search has no other field that can reach a word inside them. A word that exists only in a literal initialiser is unreachable by every retrieval path. | 4 tokens verified present at `7306597d` and each returning **0** rows from the exact content predicate (`CompletableFuture`, `itertools`, `plaintext`, `tree-sitter-matlab.wasm`); 2 function-body controls return 5 and 12. `source_text` 44,448/217,481. | **HIGH** |
| **SC-2** | `parallel-indexer.ts:5681` (bound) but analyzers emit nothing | `docstring` promised by 4 doc pages, populated on 89 of 217,481 rows (0.04%). TS (60% of corpus) and Python (41 rows) extract essentially nothing. | 89 rows; python 41, graphql 18, yaml 16, r 11, solidity 3. | **HIGH** |
| **SC-3** | `pool-worker.ts:1934-1937` + `parallel-indexer.ts:5661-5663` | `is_override` 7, `is_getter` 2, `is_setter` 0 of 217,481. The store is correctly wired; the analyzers do not emit the keys on real code, and only Dart emits getter/setter at all. | 9 rows total, all fixtures (`fixtures/wave2-symbol-cols/*`, `script/m14/tmp/csdeep19-*.cs`); 0 in `src/`. | **HIGH** |
| **SC-4** | `parallel-indexer.ts:5702` bound; producers publish | `is_declaration` = 3 of 217,481. The declaration/definition tie-breaker in `import-resolution.ts:639/1294` never fires. | 3 rows: 2 `.c` drafts + 1 rust fixture. | **MED** |
| **SC-5** | `pool-worker.ts:1943` → `parallel-indexer.ts:5665` | `generic_parameters` = 106 of 217,481 (0.05%) in a repo that uses `Promise<T>`/`Map<K,V>` everywhere. | 106 rows, dominated by `script/`. | **MED** |
| **SC-6** | `pool-worker.ts:2150` allowlist | `super_types` = 136 of 217,481 (0.06%). Only 11 of 50 analyzers publish it; `override-retarget.ts:68` returns early when the map is empty, so cross-file override retargeting cannot run for the 99.94% of symbols outside it. | 136 = 120 class + 16 interface; 143 of 204 heritage-edge sources covered; 0 of 50 `overrides` sources covered (correct — methods carry no heritage). Only 71/217,481 in `src/`. | **HIGH** |
| **SC-7** | `parallel-indexer.ts:5656-5657` (`? 1 : 0`) | `is_static`/`is_abstract` write **0** where the analyzer said nothing, collapsing "explicitly not" with "never classified" — the opposite of the tri-state policy the same file applies to `is_override` at :5640. 100% non-null is therefore meaningless. | 217,481 non-null, 155 true / 10 true. | **MED** |
| **SC-8** | `parallel-indexer.ts:5645` `symbol.complexity \|\| 1` | 197,514 of 217,481 complexity values are the `\|\| 1` initialiser. Correct for properties/constants, but a callable the analyzer failed to measure is indistinguishable from a trivial one. | 197,514 = 1; function mean 8.57, method mean 12.99, max 1,062. | **LOW** |
| **SC-9** | `parallel-indexer.ts:5634` `qualifiedName \|\| symbol.name` | `qualified_name` is 100% non-null only because it falls back to the bare name; it is not always a qualified path. | 100% non-null, no way to distinguish a real FQN from the fallback. | **MED** |
| **SC-10** | `pool-worker.ts:1904/2155` → `parallel-indexer.ts:5646` | `api_contract_path` = 38, ALL of them GitHub-Actions workflow steps in `.github/workflows/*.yml`. Zero TS/Java routes. The doc already declares it empty, so the capability is honest, but 38 non-zero rows disguise a stub as a working feature. | 38 rows, 5 distinct files (`ci.yml`, `os-matrix.yml`, `lane-protection.yml`, `java-analyzer-verification.yml`, +1). | **LOW** |
| **SC-11** | `parallel-indexer.ts:4580` (insertFile) and `:4604` (insertImport) | Two columns have **no writer at all**: `brain_file.indexed_at` (0/7,383) and `brain_import.is_dynamic` (0/32,978). `indexed_at` is also read by nothing; `is_dynamic` likewise. | grep: `indexed_at` assignments exist only in two cross-language placeholder inserts (`cross-language-intelligence-persister.ts:784`, `cross-language-intelligence.ts:884`) that write synthetic `cross_lang_file_*` rows; `is_dynamic` appears only in `brain.sql.ts:198` and `schema-ddl.ts:158`. | **MED** |
| **SC-12** | `parallel-indexer.ts` insertFile / analyzer FileMetadata | `framework_type` is 100% non-null but 5,571/7,383 = 75.5% are the literal string `"unknown"`, plus 689 `"Markdown"`, 118 `"Bash Script"`, 13 `"Standard C"` — languages misreported as frameworks. | Genuine framework attribution 5.5% of files. | **MED** |
| **SC-13** | `parallel-indexer.ts:5647` + `:177-193` | `gravity_score` is `(complexity\|\|1) × (public?1.5:1) × layerWeight`, i.e. visibility×complexity, not reference centrality; the layer multiplier is a constant ×2.0 for 99.6% of rows. Every ranking surface (bb_visualize node size, bb_doc order, graph root pick, IDE symbols) consumes it as importance. | 100% non-null, 100% > 0; 60% of TS symbols private so the ranking prefers private complexity. | **MED** |
| **SC-14** | `parallel-indexer.ts:5650` `JSON.stringify(symbol.metadata)` | `brain_symbol.annotations` stores the entire analyzer metadata bag, not annotations/decorators. A consumer expecting a decorator list receives `nodeType`/`isExported`/`layerFlow`/… | 83,753 non-null (38.5%). | **MED** |
| **SC-15** | `schema-ddl.ts:912` generated `target_basis` | The `external` branch is unreachable: it requires `metadata.isExternalTarget=1` and no row carries it. The basis consequently reports only `symbol` (192,811) and `unresolved` (583,115). | 0 of 775,926 rows have `isExternalTarget`. | **LOW** |
| **SC-16** | `parallel-indexer.ts:5641` `visibility \|\| "public"` | 80,781 non-code symbols (json/markdown/graphql/yaml/toml) are all `"public"` because the fallback fired; `doc-engine.ts:1313` reads `visibility==="public"` as "exported". | 80,781 of 80,781 non-code symbols public; only 31,651 of 217,481 rows have a measured visibility. | **MED** |
| **SC-17** | `parallel-indexer.ts:4620` (insertRelationship) | `target_external` is 100% non-null **including** the 192,811 rows that already have a resolved `target_symbol_id`, so the name in it does not mean "unresolved". | 192,811/775,926 rows carry both an id and a name. | **MED** |
| **SC-18** | `parallel-indexer.ts` + enrichment | `context` (67.9%) is not a source context; it is a human-prose resolution-basis sentence, and it is non-null exactly where `source_symbol_id` is non-null (0 mixed rows). | 526,961 = 526,961; values like "calls of an unresolved external name, bound by r1-qualified-name, consumer role". | **LOW** |
| **SC-19** | cross-language phase | `is_cross_language` = 20 of 775,926 (0.0026%) on a repo whose entire purpose is cross-language intelligence; `is_cross_file` = 50,811 (6.5%) is likewise low against 75% unresolved targets. | 20 rows, `project_meta.last_cross_language_phase.totalFlagged = 20`. | **HIGH** |
| **SC-20** | `src/brain/brain.sql.ts:321`, `:349`, `:402` | The drizzle mirror is stale: it omits `location`/`limitations`/`evidence_class`/`engine`/`engine_version` (both analysis tables) and `codebase_fingerprint`/`codebase_git` (`brain_index_status`), and it declares `brain_analysis_finding_fingerprint_idx`, an index the live DB does not have. Writing through drizzle silently drops those columns. | table_xinfo diff vs `brain.sql.ts` declarations; `sqlite_master` has no `*fingerprint_idx` on finding. | **MED** |
| **SC-21** | `cross-language-intelligence-persister.ts:681-699` | `brain_project_health.circular_dependencies` is hardcoded `[]` (comment: "Not currently gathered"), and `service_metrics`/`contract_drift`/`technical_debt_score` are all derived from an empty `serviceTopology.services`, so they are literals too. `dependency_metrics.total` is the SYMBOL count (217,481), not a dependency count. | 4 of 10 value columns are constant/empty; `dependency_metrics = {"total":217481,"external":22210}`. | **MED** |
| **SC-22** | `run-history.ts:172` | `brain_analysis_finding.engine` and `.evidence_class` are populated on only the 60 security findings; the 6,895 patterns findings carry NULL. `limitations` is `[]` on 6,895 rows, so "non-null" overstates disclosure by 99%. | 60/6,955 = 0.9%. | **LOW** |
| **SC-23** | `schema-ddl.ts:471` + `ensureSchema:1204` | `brain_schema_version` is v1/`m13-universal-brain` and never moves, through ~21 additive migrations. It records the base schema, not the applied schema; no reader can use it to decide whether a column exists. | 1 row, version 1 since `1791513227000`. | **MED** |
| **SC-24** | `override-retarget.ts:64-68` (+ `real-java-analyzer.ts` first-parent-guess) | Cross-file override retargeting is inert because the hierarchy map it needs is 136 rows. 10 of the 50 `overrides` rows are self-loops; the `first-parent-guess` ones (e.g. `compareTo` @0.5) point at the symbol itself because only one parent name was available. | 50 overrides, 48 resolved, 2 of them self-referential on `first-parent-guess`. | **MED** |
| **SC-25** | `parallel-indexer.ts` status write | `brain_index_status.status='partial'` is honest but uninformative: nothing records WHICH phase did not complete. The evidence lives only inside the `performance_stats` JSON. | 2 runs; run 2 has no `postProcessingMs` and `successFiles 9 of 7383`. | **LOW** |
| **SC-26** | security spec engine (via `brain_security_flow`) | 0 of 22 `src/` files that use `child_process`/`execSync`/`spawn(` produced a lead, while `typescript.cmd.child_process` is the largest rule with 36 of 57 rows — all in `script/`, `validation/`, `ide/`. | 57 rows / 35 files / 0 in `src/`. | **HIGH** |
| **SC-27** | `schema-ddl.ts:167`, `brain.sql.ts:369` | `brain_query_cache` is declared REMOVED in both DDLs and still exists in the live DB with 3 indexes, because no `DROP TABLE` migration exists and `CREATE TABLE IF NOT EXISTS` cannot express a drop. Two dead code paths clear/re-key it. | table present, 0 rows, 3 indexes; only touches are `parallel-indexer.ts:10231` and `project-registry.ts:404`. | **LOW** |

## 8. What I could not verify

1. **Whether the `is_override`/`is_getter`/`is_setter` drop is upstream or at the mapper**, on real code. I proved the store binding is present (`parallel-indexer.ts:5661-5663`) and that the analyzers publish the keys, and I observed 0 production rows. Distinguishing "the analyzer's branch is never reached" from "the branch is reached and the key is lost" needs one targeted re-index of a TS file containing the `override` keyword; this lane is read-only and did not run `bb index`.
2. **Explain-query-plan evidence for the hot query paths.** I inventoried every index (`90` in the live DB) and confirmed the ones each tool's SQL names (`brain_sym_proj_name_nocase_idx`, `brain_symbol_gravity_idx`, `brain_rel_pattern_cover_idx`, `brain_symbol_project_owner_idx`) exist, but I did **not** run `EXPLAIN QUERY PLAN` on the tool statements, so "no missing index on a hot path" is a catalog-level conclusion, not a plan-level one.
3. **`brain_symbol_content_fts` row count.** `SELECT count(*) FROM brain_symbol_content_fts` fails with `no such module: fts5` in the `sqlite3` CLI and `better-sqlite3` refuses the read-only URI. I used the shadow tables (`_content` and `_docsize` = 217,481 each) plus the marker row as the proxy. That establishes row COUNT but not that a `MATCH` query returns the right rows.
4. **Why `docstring` is 89 rather than ~0.** The TS and Python analyzers both publish the key; I did not isolate whether they extract on declaration nodes the corpus actually contains or whether extraction is gated behind a flag.
5. **The full 1,438 self-loop population.** I verified 1,381 `calls` + 43 `references` + 10 `overrides` carry `recursive:1` (1,434 of 1,438) and are real recursion, and that 4 rows (`decorates` 1, `exports` 3, `uses` 1 — 5 rows minus overlap) carry no such flag. I did not adjudicate those 4 individually.
6. **Whether `brain_project_health` is read by `bb_health` at all.** Its writers are clear; I did not trace every reader of the four constant columns, so the product impact of SC-21 is inferred from the column names, not from a tool response.
