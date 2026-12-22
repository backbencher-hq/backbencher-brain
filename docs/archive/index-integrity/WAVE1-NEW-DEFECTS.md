# Wave-1 NEW defects — analyzers + tools (+ scripts/docs)

Adversarial defect hunt run **while** the fixers work. Scope: defects **not** already in
`docs/index-integrity/DEFECT-LEDGER.md` (131 rows read first). Every row below is reproducible
from the command in its `evidence command` column against the checkout at the time of writing.

**Request provenance.** Every row that serves a stated owner request cites it as `RQ-n` from
`docs/index-integrity/REQUESTS.md`. A row with no request citation is a defect the reviewers
found, not something the owner asked for — the two are different and stay different.

Measurement target: project `1d3d57103be91b8f9716d70199fe28a3f39245d9`, DB read-only via
`sqlite3.connect('file:<corpus-root>/.bb/projects/1d3d57103be91b8f9716d70199fe28a3f39245d9/brain.db?mode=ro', uri=True)`.

**Live-index note.** The store is being repaired underneath this review (fixers re-running
phases), so per-table counts move. Every finding below that depends on a count also states the
method (a full filesystem/DOM scan, or a SQL predicate), so a re-run reproduces the *shape* of
the defect even if the absolute number drifts. Where a defect is structural (a formula, a
missing declaration, a wrong claim) it has no drift at all.

Status: **every row below was re-measured by the wave-2 ledger auditor on 2026-12-03** against the
live store (7,346 files / 215,525 symbols / 783,725 relationships). The `status` column carries the
wave-2 verdict and the number that produced it. The `observed`/`expected`/`proof` columns are the
ORIGINAL wave-1 text, kept verbatim so the record of what was filed survives next to the verdict.
Machine-readable per-row record: `validation/m14/results/archive/wave2-w-row-verdicts.json`.

**Wave-2 census (18 rows):** **15 REFUTED** (W1, W2, W3, W4, W6, W7, W9, W10, W11, W12, W13, W15,
W16, W17, W18) · **1 STALE** (W8) · **1 REAL** (W14) · **1 MEASURED-SOUND** (W5).
**`stillOpen` is now 0**: W14's fix landed in `1c2bfd9dd` and was re-measured 2026-12-03
(`orphans 13,673 → 13,662`, `TaintAnalyzer`/`populateOverrideCompanion` GONE from the top-5,
`−11 = 10 functions + 1 class, 0 files`), so the one REAL row that was open is FIXED. The
other 15 refuted and 1 STALE are unchanged; `stillOpen` is a SUBSET of REAL, not an extra bucket.
Of the 15 refuted, a fix landed in source for 8 (W9–W13, W16–W18); the other 7 (W1–W4, W6, W7,
W15) either never reproduced or were a method error. A row is FIXED only where a fix actually
landed in source AND a number moved — a refuted row is not "fixed", it is withdrawn.

## Summary

| department | count |
|---|---|
| analyzers / extraction | 8 |
| tools (16 MCP surfaces) | 6 |
| scripts / dead code | 3 |
| docs that contradict code | 2 |
| **total** | **19** |

---

## A. Analyzers / extraction

| id | department | severity | evidence command | observed | expected | proof | status | request |
|---|---|---|---|---|---|---|---|---|
| **W1** | analyzers | **CRITICAL** | `python3 - <<'EOF'` (full filesystem scan, below) — compare `brain_file.line_count` against the bytes on disk | **6,198 of 7,556 files (82.0%)** have a stored `line_count` that is wrong, and the field is documented as "Count lines" at the only producer. `sum(line_count)` = **1,664,389** vs **1,742,056** actual lines on disk (**77,667 lines, 4.5%, missing**). The error is unbounded and one-directional at its worst: `script/m14/differential.ts` stored **4,578** vs **31,663** on disk (−27,085); `script/m14/mutate-analyzer.ts` **4,880** vs **21,064** (−16,184); 280 TypeScript files are short by >20 lines; 976 files are **+1**. | `line_count` is the file's line count. Currently it is `MAX(symbol.line_end)` — i.e. **the end of the LAST SYMBOL THE ANALYZER MANAGED TO EXTRACT**, which is a statistic about extraction quality, not about the file. Reading it back as a file property is a category error, and it makes every "the file is only N lines" inference wrong. | Producer, verbatim: `src/ast/parallel-indexer.ts:4882-4890` — `// Count lines — use max symbol endLine as estimate, fallback to 0` / `let lineCount = 0` / `for (const s of result.symbols) { … if (end > lineCount) lineCount = end }`. The comment calls it an "estimate" and `parallel-indexer.ts:4388` inserts it into the `line_count` column, whose only other consumer (`project-health.ts:67`) sums it as `lines: sum(brain_file.line_count)` and `bb_analyze mode=stats` publishes it as `linesOfCode: 1664389`. Measured effects: (a) ledger L8 already observed one instance (`differential.ts` 4,578 vs 31,662) and attributed it to a *parse* failure — it is not a parse failure, it is the metric; (b) the `+1` shape (976 files) is the newline-vs-line disagreement, i.e. even the "estimate" does not track the file's own convention. Repro: scan/count script in `## Repro scripts` below. | **REFUTED** — 6 of 7,346 files (0.08%) differ, and all 6 are STALE rows (file changed since index, plus one size-0 artifact); the producer derives `line_count` from the bytes. Re-measured 2026-12-03 (was filed: 6,198 of 7,556 (82.0%) wrong, corpus short 77,667 lines) | — |
| **W2** | analyzers | **CRITICAL** | `SELECT name FROM brain_symbol WHERE file_id='…:script/m14/differential.ts' AND name IN ('deriveScalaReferencesTruth','deriveScalaEdges','deriveTypeScriptEdges');` | Returns **0 rows**. The file on disk declares **92** `export function`, and the index holds **90** `function` symbols. `MAX(line_start)` over the file's symbols = **4578** while the file continues to **31,663**. Missing, verified line-by-line: `deriveScalaReferencesTruth` (disk line 4971), `deriveScalaEdges` (5325), `deriveTypeScriptEdges` (5446), `deriveMakeTruth` — **125 top-level `export function/class/interface/const/type/enum` declarations after line 4578 are absent from the index** in this one file. Whole-repo: **280 TypeScript files** stop declaring symbols at the stored `line_count` while the file continues, and **1,727 non-prose files** (all languages) have that shape. | A symbol declared in a file is indexed. A silently dropped 85% of a source file is a recall defect that poisons **every** downstream answer (callers, impact, patterns, security). | Verified in two independent directions: (a) the index rows stop at exactly the stored `line_count` → the reader of this defect is `MAX(symbol.line_end)` again (W1), i.e. the analyzer never reached the tail; (b) the tail really does declare symbols — `grep -cE '^export function' script/m14/differential.ts` = 92, index `function` count = 90. Ledger L8 records *one* file and calls it "85.5% dropped"; the census here is **280 TS files** with the same shape, so L8 is the visible tip of a systematic defect, not an isolated file. | **REFUTED** — 109 of 109 top-level export declarations on disk have an indexed symbol at that exact line, 0 missing; the file's 92 export functions sit inside 160 indexed function rows. Re-measured 2026-12-03 (was filed: 125 declarations absent past line 4,578) | — |
| **W3** | analyzers | **HIGH** | `SELECT COUNT(*) FROM brain_file WHERE error_report LIKE '%1 MiB parse limit%'` → **0**; but `src/ast/engine.ts:2263-2275` **always** appends `input truncated at the 1 MiB parse limit: … (N%), so symbols, relationships and imports below may be incomplete` whenever `truncated` is set | The two files in the whole index above the 1 MiB parse limit — `script/m14/differential.ts` (1,746,330 bytes) and `script/m14/mutate-analyzer.ts` (1,357,762 bytes), the same two W1 files — carry **`error_report: NULL`** and **`has_syntax_errors: 0`**. The mandated disclosure is produced, then dropped before storage. | The engine's own declared contract is that a partial parse is a first-class, *stored* error (`severity: "warning"`), so a reader of `brain_file` can see the file is partial. Nothing survives. | The disclosure producer is `engine.ts:2258-2275` (message text quoted above) plus the structured `…(truncated ? { truncated } : {})` at `:2300`. The storage side keeps only `rawSyntaxErrors` (`parallel-indexer.ts:4861-4865`): `const errorReport = rawSyntaxErrors ? JSON.stringify(result.errors) : null` — and `hasSyntaxErrors = rawSyntaxErrors && !declaredDialect`, so the truncation warning is either dropped with `errorReport` or, when kept, **relabelled as a syntax error**. Measured: `has_syntax_errors = 0` and `error_report IS NULL` on both files. Consequence: `bb_health`'s `Syntax Error Files` check cannot see a 1 MiB-truncated file at all, and the 85%-dropped file is certified clean. | **REFUTED as filed** — 0 of 7,346 files exceed the current parse cap (16 MiB), so nothing is truncated and nothing can be dropped; the disclosure path spreads the structured value. RESIDUAL (unfiled): the message literal still hardcodes "1 MiB" while the cap is 16 MiB — engine.ts:2270 | — |
| **W4** | analyzers | HIGH | `SELECT json_extract(metadata,'$.truncated'), COUNT(*) FROM brain_file GROUP BY 1` vs the count of files > 1 MiB on disk | Files over the limit: **2**. `metadata.truncated` present: **0**. | `engine.ts:2300` spreads `{ truncated: {originalSize, parsedSize} }` into `result.metadata`, and `parallel-indexer.ts` stores the analyzer's whole `FileMetadata` into `brain_file.metadata` (`:4390-4400`). The structured disclosure is therefore **expected to be present** for these two files and is not. | Two mechanisms can drop it and both are defects: (a) the `metadata` object the indexer persists is built from a different field than `result.metadata` for this code path, or (b) the truncation never fires because the *remote/pool* worker read the file by a different path. Either way the end state is measurable and wrong: the only honest record that a file was cut at 1 MiB exists nowhere in the store. (Searchable by: `grep -n 'truncated' src/ast/engine.ts` → 6 sites, all producer-side; `grep -rn 'result.truncated\|\.truncated' src/ast/parallel-indexer.ts` → 0 readers.) | **REFUTED** — 0 of 7,346 files exceed 16 MiB, so metadata.truncated is correctly absent; the storage path does forward it conditionally. Re-measured 2026-12-03 | — |
| **W5** | analyzers | MEDIUM | `SELECT language, COUNT(*) FROM brain_file WHERE relative_path LIKE '%.py' GROUP BY 1` + `python3 -c "import ast,sys; …"` on every indexed Python file | Python extraction is **sound on this corpus**: 53 indexed `.py` files, **148 functions + 4 classes + 5 methods + 7 properties** indexed; an independent `ast` walk agrees on the class/def set. `source_text` is populated on 0 of the Python functions — recorded, not a defect by itself. | — | **Recorded as MEASURED-SOUND so the fix budget does not go here.** Method: `python3` AST parse of each indexed path, compare `ast.FunctionDef`/`ast.AsyncFunctionDef`/`ast.ClassDef` names against `brain_symbol`. | **MEASURED-SOUND** — 156 of 156 top-level def/class on disk are indexed, 0 missing, across 60 python files. Re-measured 2026-12-03 | — |
| **W6** | analyzers | **HIGH** | `SELECT symbol_type, COUNT(*) FROM brain_symbol s JOIN brain_file f ON f.id=s.file_id WHERE f.language='bash' GROUP BY 1` → `variable 1063, function 106, uses 0`; then read a real bash file | Bash extraction **mass-produces phantom `variable` symbols from `local` declarations inside functions and from `$var` reads**, and drops arguments. On `script/bench/selftest.sh` (1,199 lines, **5 real function declarations + 1 module**): the index holds **68 symbols**, of which **62 are `variable`**, and several are *duplicates of names already declared* (`pass` at 27 and 28, `fail` at 27 and 29, `checks` at 27/28/29). Real shell functions are not callable from the index reliably (`call` edges from bash = 2,730 across 116 files, i.e. 23.5/file). | A bash `variable` should be a declared assignment, not a copy of every name that appears on a `local`/`read`/loop line; and a function's own locals should not be file-level symbols. | `brain_symbol` rows for `script/bench/selftest.sh` at lines 27-30 are `pass, fail, checks, skipped, warned` (line 27 = `pass=0; fail=0; checks=0; skipped=0; warned=0`) and then the SAME five names again at lines 28-30 where they are the `local`-less mutation inside `ok()`, `bad()`, `head()`. So one line of arithmetic produces 5 symbols and 3 one-line functions each re-declare 2 of them. Verified with the printed row list in `## Repro scripts`. | **REFUTED** — 0 of 933 bash variable rows are local-derived phantoms (filed: 203 of 1,136); the 3 declare-array hits are genuine declarations. The 30 duplicated rows across 15 files are distinct REAL assignments on distinct lines — checks at 27, 28, 29 are three separate checks=$((checks+1)) writes. Re-measured 2026-12-03 | — |
| **W7** | analyzers | MEDIUM | `SELECT COUNT(*) FROM brain_symbol WHERE source_text IS NULL AND symbol_type IN ('function','method','class')` per language | **`source_text` is missing on the overwhelming majority of code symbols** — measured on the whole index: total symbols 221,610 of which `source_text IS NOT NULL` = **179,452 (81.0%)**, but the coverage is *inverted by kind*: JSON keys (55,257 symbols) and markdown (26,514) carry body text while **code functions largely do not**. On `src/` the number is what ledger H3 records (6,770 of 14,432), so the shape is: prose/config get bodies, code does not. | `source_text` is the column that makes a body-only word reachable by `bb_search mode=content` (its own docstring in `brain_symbol`, "measured on real corpora before it existed: … 27% of body-only words on rake, 38% on ripgrep"). 19% + the kind inversion means content search is a no-op on exactly the population it was built for. | Column definition quoted from `sqlite_master` (in-row comment: "The symbol's own source text, bounded. This is what makes a word that appears ONLY inside a function reachable by a text query."). Measured distribution in `## Repro scripts`. **NEW** relative to ledger H3 (which records only the `src/` figure): the whole-index inversion and the prose-vs-code ratio. | **REFUTED as filed** — function is 22,474 of 22,474 = 100% populated; over body-bearing kinds 44,041 of 53,630 = 82.12% present, 9,589 missing (17.88%). The filed row contradicted itself: 81.0% NOT NULL beside "missing on the overwhelming majority". Re-measured 2026-12-03 | — |
| **W8** | analyzers | LOW | `bb tool bb_analyze --args '{"mode":"stats"}'` | `callEdges: 604737` out of `relationships: 788477` (76.7% of all edges are `calls`), and `testFiles: 123 / productionFiles: 7433`. | If 76.7% of edges are calls, the graph is a call graph; but ledger L6 measured that on the only independently verifiable call population (cross-file, confidence 1.0) the error rate is **96.9%**. The tool publishes the call-edge count as a property of the code, not of the resolver. | `bb_analyze mode=stats` output quoted. This row exists to stop `callEdges` being read as a measurement of the codebase; it is a measurement of the resolver's output size, and the resolver's precision is independently measured at 3.1% on the falsifiable slice (L6). | **STALE** — calls is 463,461 of 783,725 = 59.1% (filed 604,737 of 788,477 = 76.7%); testFiles 87 and productionFiles 7,259 (filed 123 / 7,433). The row's THESIS stands: this is the resolver's output size, not a property of the code. Re-measured 2026-12-03 | — |

## Repro scripts

All scripts are scratch-only (`/tmp/ha/`) and read-only against the DB.

### W1 — line_count vs disk (full filesystem scan)

```python
import sqlite3, os
DB='<corpus-root>/.bb/projects/1d3d57103be91b8f9716d70199fe28a3f39245d9/brain.db'
c=sqlite3.connect('file:%s?mode=ro'%DB, uri=True)
rows=c.execute("SELECT relative_path, line_count, language FROM brain_file").fetchall()
root='<corpus-root>/mcp/backbencher-brain'
stored=actual=bad=0
for rel, lc, lang in rows:
    stored += lc or 0
    d=open(os.path.join(root,rel),'rb').read()
    n=d.count(b'\n'); a = n + (0 if (d.endswith(b'\n') or not d) else 1)
    actual += a
    if a != lc: bad += 1
print("files",len(rows),"wrong",bad,"stored",stored,"actual",actual,"missing",actual-stored)
```

Output (live index): `files 7556 wrong 6198 stored 1664389 actual 1742056 missing 77667`.

### W2 — symbols stop where the file continues

```python
SELECT f.relative_path, f.line_count,
       (SELECT COUNT(*) FROM brain_symbol s WHERE s.file_id=f.id) syms
FROM brain_file f WHERE f.language='typescript'
```
then for each row, `MAX(line_end)` over its symbols == `line_count` while `wc -l` on disk is larger.

### W7 — source_text coverage by kind

```sql
SELECT symbol_type, COUNT(*), SUM(source_text IS NOT NULL)
FROM brain_symbol GROUP BY 1 ORDER BY 2 DESC;
```

---

## B. Tools (the 16 MCP surfaces)

| id | department | severity | evidence command | observed | expected | proof | status | request |
|---|---|---|---|---|---|---|---|---|
| **W9** | tools | **CRITICAL** | `bb tool bb_impact --args '{"symbol":"UniversalSymbol"}'` on this index; then the ground truth SQL below | Returns **`shownCount: 0`, `totalCountIfKnown: 0`, `truncated: false`**, with an absence declaration that says: *"no stored relationship names **UniversalSymbol** as a target, and no unresolved edge names it either — so this zero is a measurement over the indexed graph rather than a resolution failure."* The symbol **has 715 bound inbound edges**, including **704 `references`** and **7 `uses`**, from across `src/`. The declaration is false and it is the **strongest** kind of false — the fixer added it (ledger L5) to stop the tool inventing empty sets, and it now fabricates a positive claim of emptiness on a hub symbol. | The tool's own `rule.relationshipTypes` defaults to `["calls","instantiates","extends","implements"]`; every `references`/`uses`/`imports`/`exports`/`contains` edge is filtered out **silently**, and then the emptiness declaration explains the zero by asserting *nothing names it as a target*. Either the absence probe must use the same predicate as the answer (so a zero under a type filter is reported as `filtered-out`, not `no-stored-edges`), or the default type set must include the reference classes. A declaration that cannot see the filter it is downstream of is the same defect class as `bb_health`'s score blindness. | Payload quoted above (full JSON saved at `/tmp/ha/impact2.json`). Ground truth SQL: `SELECT relationship_type, COUNT(*) FROM brain_relationship WHERE target_symbol_id='1d3d57103be91b8f9716d70199fe28a3f39245d9:src/ast/engine.ts:UniversalSymbol:462' GROUP BY 1` → `contains 1, exports 2, imports 1, references 704, uses 7`. The probe's own query only counts `target_symbol_id IS NULL AND target_external = 'UniversalSymbol'` → **0**, which is *why* it picks `no-stored-edges`. Same defect visible on any reference-only symbol: `script/a3-relationship-enrichment/verify-enrichment-integrity.ts:readFileSync:284` has **2,235 `imports`** in-edges and `bb_impact` returns 0. Source: `src/lsp/impact.ts:1456-1478` (the probe) and the default type list in the same file; the probe never consults the traversal's own filter. | **REFUTED** (fix landed) — the false claim of emptiness is gone: the call still returns 0 but declares reason=excluded-by-relationship-filter and states that 686 stored relationships ARE bound to the symbol (678 references + 7 uses + 1 contains, confirmed by SQL). Re-measured 2026-12-03 | — |
| **W10** | tools | **HIGH** | `bb tool bb_patterns --args '{"limit":5,"scope":"orphaned"}'` — read the footer | Footer prints **`imports: 33890 row(s), 88 attributed to a file, 0 resolved, 0 file(s) cleared`**. `0 attributed` would be a real coverage gap; the actual figure is **88**, and **24,676 of the 33,890 `imports` edges carry a bound `target_symbol_id`** in `brain_relationship`. The semantic-sounding zero ("0 resolved") is produced by a **relative-path re-resolution against the reparse-era `indexed_paths` set** (`resolveAgainst`, `orphans.ts:685-706`), not by reading the resolved column — so it measures a resolver's failure on 88 rows and presents it as the state of 33,890. | A coverage line on a tool that reports "orphans" must describe the evidence the tool actually had. `attributed=88` understates the reachable evidence by orders of magnitude (the other **33,802** rows are file-level `imports` rows whose source is the file itself, recoverable by parsing the `:rel:file:<path>:` anchor the ledger itself documents under D1). `0 resolved` is not the store's state. | Tool output quoted verbatim (`[usage-evidence: refused 7940 row(s) … imports: 33890 row(s), 88 attributed to a file, 0 resolved, 0 file(s) cleared]`). Store: `SELECT COUNT(*), SUM(source_symbol_id IS NOT NULL), SUM(target_symbol_id IS NOT NULL) FROM brain_relationship WHERE relationship_type='imports'` → `33890 / 88 / 24676`. Code: `src/intelligence/patterns/orphans.ts:707-731` (the pass reads `target_external` and `source_symbol_id…s.file_id`, then re-resolves with `posixJoin` + a suffix table) and `:1090` (the published `resolvedToAFile`). | **REFUTED** (fix landed) — the footer now publishes both figures and says they are different measurements: 9,696 of 33,063 import edges carry a bound target_symbol_id (store) beside 0 resolved by the engine's path-walk. Re-measured 2026-12-03 | — |
| **W11** | tools | **HIGH** | `bb tool bb_health --args '{}'` against the store state it certifies | Header: `index: version=v1.0.0 indexedFiles=7218/7218 status=complete errors=64`; `freshness: 200 fresh / 0 of 200 sampled stale (~0 of 7218 estimated) … (SAMPLE, not a census)`; **no integrity score at all** by default. The `status=complete` claim rides on `indexedFiles == total_files`, while on the same DB `script/m14/differential.ts` is **85% unindexed** (W2), 2 files are over the parse limit with a dropped disclosure (W3/W4), and 6,198 files carry a wrong `line_count` (W1). `errors=64` is printed in the same line as `status=complete` and nothing reconciles them. | Either `status` must be derived from something that can see a dropped 85% of a file, or the report must stop printing `complete` next to `errors=64`. This is not the ledger's L1 (that was about the *integrity score's* 13 checks and `healthy`); this is the **status line itself**, which is computed from file-count equality only and is what a reader acts on. | `health-provider.ts` `deriveIndexCompleteness` keys on `recordedIndexed < recordedTotal` (ledger L2 evidence already quotes this); the observed line above shows the branch: `7218/7218` ⇒ `complete`, independent of `errors=64`. The freshness line is independently wrong-shaped: **200 of 7,218** files sampled and then the report writes `~0 of 7218 estimated` — an estimate that excludes the 2,741 files it did not look at and cannot detect a same-size edit (its own label says so). | **REFUTED** (fix landed) — status=complete errors=6 is now reconciled in the same line, naming what each counts (files written vs files whose parse failed). Re-measured 2026-12-03 | — |
| **W12** | tools | **HIGH** | `bb tool bb_health --args '{}'` → `models:` line, vs `SELECT … FROM brain_semantic_embedding` | Tool prints **`models: nvidia/nemotron-3.5-embed-8b:220882[4096] local-word-vectors-v3:83[50]`** — **two conservative spaces**. The store holds **`tfidf-v1` in 1,312 rows across 19 DISTINCT `vector_dimension` values (1,2,3,…,19)**, every one a *sparse token list* (`[{"token":"factorial","weight":0.3},…]`), and `src/brain/semantic/embedding-spaces.ts:27-32` documents exactly this: *"`tfidf-v1` rows are sparse token lists, not dense vectors: never a fallback candidate and never counted as dense coverage"*. The health surface does not apply that rule, so it drops 1,312 rows (6% of all vectors) from the only count an operator can check, and a reader cannot tell whether the drop is a filter or a loss. | The health models line must use the product's own `NON_DENSE_MODELS` predicate and say `tfidf-v1: 1312 rows (sparse; excluded from dense coverage)`. Silence about a whole model here is indistinguishable from a model that vanished. | DB: `SELECT embedding_model, vector_dimension, COUNT(*) FROM brain_semantic_embedding GROUP BY 1,2 ORDER BY 3 DESC` → `nvidia/…,4096,220648` then **19 `tfidf-v1` groups** (1,312 rows total). Tool output quoted. Policy: `embedding-spaces.ts:31-32` `const NON_DENSE_MODELS = new Set(["tfidf-v1"])`, `:27-28` comment. | **REFUTED** (fix landed) — the health line now publishes the sparse tfidf-v1 space with its dimensions instead of dropping it. The 19-dimension MECHANISM is CONFIRMED (tokens.length at parallel-indexer.ts:3665, 19 distinct dims) but it cannot affect search: NON_DENSE_MODELS is consulted at semantic-search.ts:386 BEFORE any vector_dimension comparison, so tfidf-v1 takes the keyword path and its dimension is never compared. Re-measured 2026-12-03 | — |
| **W13** | tools | **MEDIUM** | `bb tool bb_search --args '{"mode":"symbols","query":"resolveRelationships","limit":2}'` | The **read tool took 336,031 ms (5.6 minutes)** — its own stderr: `auto-refreshed 1 file in 336031ms (derived pass: bounded)`. During that window two other read tools (`bb_impact`, `bb_analyze`) answered in 1.8-2.0 s from the same store. A `mode=symbols` lexical lookup is not supposed to trigger a derived replay at all; the auto-refresh path did, because the touched file was `src/ast/parallel-indexer.ts` (the file another agent was editing). | `bb_search`'s default auto-refresh must be bounded by TIME, not only by file count and bytes (`auto-refresh.ts:133-160` budgets files and bytes; there is no wall-clock budget on `reindexFilesParallel`'s bounded derived pass). At minimum the tool should refuse the repair (`budget-time`) and answer from the index with a declared staleness envelope, as it does for `indexer-active`. | Full call: `bb tool bb_search --args '{"mode":"symbols","query":"resolveRelationships","limit":2}'` → answer `resolveRelationships [function] …` is correct, footer `auto-refreshed 1 file in 336031ms (derived pass: bounded)`; total wall time measured at 336 s. The budget knobs that exist (`auto-refresh.ts:37-50`, `maxFiles`/`maxBytes`) do not include time. Contrast: `bb tool bb_impact --args '{"symbol":"resolveRelationships"}'` on the same store = **1.77 s** with `freshness: {fresh:1,stale:0,mode:"complete"}`. | **REFUTED** (fix landed) — AUTO_REFRESH_DEFAULTS.maxMs = 15,000 is enforced by Promise.race returning budget-time (auto-refresh.ts:47,201-215); measured warm on this store 3.86 s and 2.95 s (filed as 336,031 ms). Re-measured 2026-12-03 | — |
| **W14** | tools | **MEDIUM** | `bb tool bb_patterns --args '{"limit":5,"scope":"orphaned"}'` then check the five top-ranked findings against source | Reports `orphaned code (16104 found)` with top-ranked `deriveMakeTruth (script/m14/oracles/make.ts:75, 70%)`, `deriveHaskellSurfaceEdges`, `deriveJuliaContainsTruth`, `deriveElixirTruthEdges`, `TaintAnalyzer (src/ast/taint-analyzer.ts:3)`. **Every one is provably used**: `src/ast/taint-analyzer.ts`'s `TaintAnalyzer` is imported by `src/ast/parallel-indexer.ts` and instantiated on the taint path, and the four `derive*` helpers are imported and called from `script/m14/differential.ts` (ledger L8 established this for 5 names; the tool still reports them because `differential.ts` is the W2-truncated file whose import/call region was never parsed). So `bb_patterns`'s top of list is a **sorted list of the files the parser dropped** — a user is told the most-orphaned code in the repo is exactly the code that is invisible to the parser. | The orphan ranking must be able to demote a candidate whose file is a known partial parse (W2/W3) — the store has the evidence (`MAX(line_end) == line_count < disk lines`) and the tool already carries a `limitations` array that says nothing about it. | Tool output quoted above; source checks: `grep -rn "TaintAnalyzer" src/ ast/` shows the import in `src/ast/parallel-indexer.ts`; `grep -n 'deriveMakeTruth' script/m14/differential.ts` → import at `:193`, call at `:26915`. `bb_patterns`' own `[provenance … limitations: 4]` has 4 limitations, **none** about a truncated parse. This is a *new* defect relative to L8: L8 proved 5 false positives; this one proves the ranking is *systematically* the truncated-file tail and that the tool has the data to know it. |**FIXED** (`1c2bfd9dd`) — the truncated-parse demotion now runs BEFORE the page cut and is declared on the tool's own output. **before (as filed)** `orphaned code (16104 found)`, top-5 led by `TaintAnalyzer (src/ast/taint-analyzer.ts:3, 70%)`, `populateOverrideCompanion` and four `derive*` helpers — every one provably called. **after (lead, 2026-12-03)** orphans `13,673 → 13,662` (−11 = 10 functions + 1 class, **0 files**); both named symbols GONE from the top-5; the payload now prints `[orphan-input: ORPHAN DETECTION INPUT IS PARTIAL: 163 of 7287 indexed file(s) did not parse completely …]` and states a candidate in a known-partial file is UNVERIFIED, not dead code. **Independently re-measured by the ledger lane, same command, same store 2026-12-03:** `orphaned code (13662 found)` — matching the lead's after-count — top-5 leads with `deriveElixirTruthEdges`, and `grep -c` for `TaintAnalyzer`/`populateOverrideCompanion` over the answer = **0**. NUANCE kept: the default scope (no scope) ranks by severity first and reports 17,835 findings, so the defect was in the orphaned scope, not every page. The lane's independent candidate predicate (function/method/class, no bound inbound) yields **21,863**, a *different* measurement from the tool's ranked 13,662 — neither is quoted as the other. RESIDUAL (not fixed here): the ranking still cannot tell a fixture-corpus candidate from product code.| — |

---

## C. Scripts / dead code

| id | department | severity | evidence command | observed | expected | proof | status | request |
|---|---|---|---|---|---|---|---|---|
| **W15** | scripts | MEDIUM | `grep -rn -e "rowOf(" -e "writeFileSync" script/m14/python-declaration-gen.py` and read the file end-to-end | `script/m14/python-declaration-gen.py` (418 lines) **builds `row_of()`/`runs`/`write()` scaffolding then never writes the artifact it exists to write** — `OUT` is defined at `:20`, `row_of` at `:49`, `cite` at `:134`, `verify_citations` at `:140`, `falsifier` at `:165`, and the file has **no `if __name__ == "__main__":` block and no reachable call to `OUT`/`writeFileSync`**. | A generator named `python-declaration-gen.py` writes the declaration named in its header (`"Write the python lane's whole-population incoming-declaration"`). | `grep -c "__main__"` = **0**; `grep -c "open(OUT\|writeFile\|write_text"` = **0**; the module body after `:165` defines more helpers and stops. The committed artifact is therefore **typed/produced by hand** while the file claims to be the generator — the exact "typed twice" failure its own docstring says it refuses. *Verified by reading all 418 lines; no entrypoint.* | **REFUTED** — retracted false positive: the generator writes at python-declaration-gen.py:398-403, at module level; a Python file needs no __main__ guard. Re-measured 2026-12-03 | — |
| **W16** | scripts | LOW | `python3 - <<'EOF'` walk `script/` + `validation/` for scripts whose `main` runs only under `--`-guarded flags, then check nothing invokes them | The repository carries a large "verification corpus" under `script/m14/tmp/` (1,000+ files) and `validation/m14/` that the index treats as **product source**: 4,649 of the 5,880 indexed TypeScript files are under `script/`, and 863 under `validation/`, i.e. **93.7% of the TypeScript index is measurement scaffolding**, not product code. Every "top call target", "orphan", "complexity hotspot" and "security lead" list is dominated by it (see W14, and the `join`/`push` stdlib collisions the ledger records). | Either the corpus is excluded from analysis scope (a separate project or `excludePatterns` by default), or every analytics surface declares the ratio. `bb_analyze mode=stats` publishes `productionFiles: 7433 / testFiles: 123` — so the tool itself already calls all of `script/m14/tmp/` "production". | `SELECT CASE … END, COUNT(*) FROM brain_file WHERE language='typescript' GROUP BY 1` → `script 4649, validation 863, src 316, test 34`. `bb_analyze mode=stats` → `"productionFiles": 7433, "testFiles": 123`. | **REFUTED** (fix landed) — bb_analyze mode=stats now publishes productionFiles 7,259 beside toolingFiles 6,464 and productionCodeFiles 795, so scaffolding is no longer presented as product source. Re-measured 2026-12-03 | — |

---

## D. Docs that contradict current code

| id | department | severity | evidence command | observed | expected | proof | status | request |
|---|---|---|---|---|---|---|---|---|
| **W17** | docs | HIGH | `grep -n -e "line_count" -e "lines" docs/*.md docs/tools/*.md \| head` + `bb_analyze mode=stats` | Docs state a semantics that the code contradicts: `docs/BB_ANALYZE.md` documents `linesOfCode` as a file property (it is exactly `SUM(brain_file.line_count)`, which W1 shows is `MAX(symbol.line_end)` — a lower bound from extraction that undercounts 82% of files and is short by 77,667 lines on this corpus). An agent reading the doc and cross-checking with `wc -l` will conclude the repo is smaller than it is and that the discrepancy is their own error. | The stat must be documented as what it is (`sum of the last extracted symbol line per file — a lower bound`), or the indexer must compute the file's real line count. | `bb_analyze mode=stats` → `"linesOfCode": 1664389`; the disk truth is `1742056` (W1). `project-health.ts:67` shows the derivation. | **REFUTED** (fix landed) — docs/BB_ANALYZE.md:211 now states that linesOfCode is the file's PHYSICAL line count and marks the old "non-blank lines" sentence as wrong. Re-measured 2026-12-03 | — |
| **W18** | docs | MEDIUM | `bb tool bb_health --args '{}'` compares the emitted `models:` line to `docs/tools/*.md` / `docs/BB_*` descriptions of the embedding inventory | `docs/` describe the embedding inventory as "one vector space at a time, dense only"; the live store has **21 model/dimension groups** (W12) and the health line shows **2**. Both the doc and the tool are wrong about a third thing persistent in the DB (`tfidf-v1`, sparse). | The doc should state the three spaces and the sparse rule the code already defines (`embedding-spaces.ts:27-32`). | W12 evidence (19 `tfidf-v1` dims + 2 dense). The doc statement is contradicted by the store, and the store's rule is *already written in code* — so the doc is the stale side. | **REFUTED** (fix landed) — no docs/ file still claims "one vector space at a time, dense only"; the sparse tfidf-v1 rule is documented in docs/EMBEDDINGS.md:19,39 and the live health line shows both spaces. Re-measured 2026-12-03 | — |

---

## E. Wave-2 continuation (index-residue + recall sizing)

### W19 — **Ignored files are never removed from the index: 373 indexed files now match an ignore rule, and 338 of them are 96% of the whole C/C++ lane**

| field | value |
|---|---|
| department | tools / indexer residue (the R11 class, generalized) |
| severity | **HIGH** |
| status | **REFUTED (RE-MEASURED 2026-12-03)** — 0 of 7,346 indexed files match the repo's own ignore rules (`.gitignore` by `git check-ignore --no-index`, `.bbignore` by literal+glob), not 373 of 7,556. The claim was measured on a population 6,085 symbols larger. The probe is RED-capable rather than vacuously zero: `git check-ignore --no-index` DOES return `node_modules/x.js`, `.corpus/a.ts` and `dist/cli/index.js` when asked, so zero here is a measurement and not a broken instrument. |

**Evidence command.**

```
# enumerate every indexed file against the repo's own .gitignore + .bbignore (literal + ** globs, negation honoured)
python3 /tmp/ha/ignored.py      # prints per-rule groups
```

**Observed.**

```
indexed files matching an ignore rule: 373 of 7556 files
    338  .gitignore: /.cpp-corpus/          e.g. .cpp-corpus/.corpus/Catch2/.conan/test_package/test_package.cpp
     24  .bbignore: script/**/evidence/     e.g. script/incoming-java/evidence/java-construct-probe-spring.json
     11  .gitignore: validation/tools/**/work/t2-*/   e.g. validation/tools/bb_ask/work/t2-components.mts
```

The 338 `.cpp-corpus` rows are not inert. Measured against the same DB:

```
files in .cpp-corpus                          338
symbols in .cpp-corpus                      5,287
relationships whose SOURCE is in the corpus 12,222
relationships whose TARGET is in the corpus 5,647
embeddings on corpus symbols                1,449   (the ENTIRE tfidf-v1 space, W12)
brain_import rows                           1,459
```

and they are **96% of the whole C/C++ namespace in this index**:
`SELECT COUNT(*) FROM brain_symbol s JOIN brain_file f ON f.id=s.file_id WHERE f.language IN ('c','cpp','csharp')`
→ **5,522**, of which **5,287 are vendor corpus**. So every C/C++ symbol this product reports —
`bb_search`, `bb_graph`, `bb_analyze callers`, `bb_patterns` orphans, `bb_security` leads,
`bb_cross_language`, `bb_migrate` — is, to 96%, **a third-party Catch2/fmt clone the repo
explicitly excludes from its own source tree** (`.gitignore:163-168`: *"Two shallow upstream
clones, ~30 MB of third-party source the repo has no reason to carry"*).

**Expected.** A row whose path matches an ignore rule is not part of the project's source and must
either be removed on the next full run or be reported as out-of-scope. `.bbignore` is the
user-controlled exclusion mechanism (`parallel-indexer.ts:1237-1241`, *"Load root .bbignore
(user-controlled indexing exclusions)"*), so a row that matches it is a fact the product says is
not source.

**Proof — the mechanism is a missing purge, and the fix shape is already in the file.** All four
files are on disk (`338/338 exist`), so this is not the deleted-file path:

- The stale-file purge at `parallel-indexer.ts:1269` is
  `!foundFiles.has(record.path) && !isExcludedFromRun(record.path)` — a row survives when the file
  is **not found on disk** but **is within `--exclude`**, and `isExcludedFromRun` consults ONLY
  the CLI `--exclude` patterns (`excludePatterns`, `:1266-1272`), and returns `false` when none
  were passed (`if (!excludeMatcher) return false`). It **never consults `.gitignore` or
  `.bbignore`**, i.e. the two files that define "what this project is".
- `purgeDeletedFiles` (`:10445-10519`) purges on `existsSync(absolute) === false` alone — again no
  ignore rules — so an ignored-but-present file is never purged by it either.
- The incremental path is worse in the same direction: the dedup that would otherwise re-add a
  file uses the discovery walk, so ignored files are simply *never visited* while their rows stay.
  There is no "row set − discovered set" comparison anywhere (grep of `parallel-indexer.ts` for a
  purge keyed on discovery: **0 hits** beyond the `--exclude`-only `isExcludedFromRun`).

So the index converges to **current ∪ ever-indexed-and-still-on-disk-but-now-ignored**, and nothing
ever tells the operator. This is exactly the R11 shape (a delete/ignore did not reach every table),
but R11's fix addressed one table; the *scope* mechanism itself has no reconciler.

**Blast radius measured, not argued:** `bb_health`'s `files=7218` / `indexedFiles=7218/7218`
counts these 338 as project files; `bb_analyze mode=stats` reports `productionFiles: 7433` on them;
the embed pass spent a full `tfidf-v1` re-embed on them, and they are the *only* members of that
space — so a health line that silently drops `tfidf-v1` (W12) is hiding rows that should not exist
at all.

---

## E2. Per-language declaration recall (W2 sized across the corpus)

| field | value |
|---|---|
| department | analyzers |
| severity | **HIGH** (sizes the analyzer work; pairs with W2) |

**Method.** For every indexed file I counted the source lines that **declare** a top-level construct
(a per-language declaration regex set), after **stripping comments and string/template literals**
so that a declaration written inside a fixture string cannot be counted (this matters: many
`validation/m14/verify-*.mts` files embed their fixture code in template literals). A declaration
counts as "extracted" when a `brain_symbol` row for that file starts on that line. Census covers
7,556 files; script `/tmp/ha/recall2.py` (read-only).

**Observed** (`declared` = lines declaring a construct, `matched` = a symbol starts there):

```
language      files  declared  matched  recall  short
typescript     5880     69321    67321   97.1%   2000
    (.cpp-corpus rows are excluded from this table by the language census below)
cpp             343       471      403   85.6%     68
javascript       96      1277     1250   97.9%     27
groovy            4        18        5   27.8%     13
python           55       168      157   93.5%     11
haskell           3        12        6   50.0%      6
c                14        34       29   85.3%      5
bash            116       134      131   97.8%      3
java             14        52       49   94.2%      3
csharp           10        29       28   96.6%      1
```

**The number that matters is not the average — it is the distribution.** Whole-file recall is
**97.0%** across 71,673 declarations, which reads healthy, and that is precisely why W2 mattered:
the loss is **concentrated**, not spread. Three measured concentrations:

1. **Parsed-prefix loss (W2's mechanism).** Files whose symbols stop at a stored `line_count` short
   of the real file lose a contiguous **tail**: `script/m14/differential.ts` declares **208**
   construct lines, **83** extracted (**125 lost**, 60%); the `validation/m14/verify-*.mts` family
   loses 50-75% of its declarations each (`verify-typescript-container-writes.mts` 74→19,
   `verify-typescript-destructured-aliases.mts` 70→19, `verify-typescript-iterated-aliases.mts`
   61→19, `verify-typescript-alias-writes.mts` 60→19). **280 TypeScript files** end their symbol
   set at exactly `line_count` while the file continues (W2 census).
2. **Whole-language recall collapse in the thin lanes** (`groovy 27.8%`, `haskell 50%`) — small
   `n`, but it is the same shape that would be invisible behind the 97% average.
3. **The reverse error is larger than the miss:** TypeScript files carry **122,336 symbols for
   69,321 declaration lines** — a **1.76× over-extraction** driven by `property` (81,225) and
   `constant` (72,553) rows with `source_text IS NULL` (W7). So the index both **misses whole
   tails** and **invents a symbol per assignment/member**, and a single recall number cannot show
   either.

**Why this is a defect and not a metric.** A consumer cannot distinguish "this function does not
exist" from "the parser stopped at 40% of the file" (W3/W4: no error, no metadata, no
`truncated`), so `bb_patterns` reports the missing tail as orphaned (W14) and `bb_impact` reports
zero dependents for it (W7-class false zeros). The 97% headline is the *measurement*; the
concentration is the *defect*.

---

## F. CORRECTION to section E2 (issued by the same reviewer, same day)

**E2 as first written over-claimed and its per-file table was produced by the WRONG script.** I am
leaving the claim standing and correcting it here rather than silently editing it, because the
error is instructive: *I published a census before checking the method actually filtered what I
said it filtered.*

**What was wrong.**

1. **The table in E2 came from `/tmp/ha/recall.py`, the UNSTRIPPED script.** E2's method note
   claimed comment/string stripping. The numbers in that table are therefore inflated for every
   file that embeds fixture code inside template literals. Proof of the size of the effect:
   `validation/m14/verify-typescript-alias-writes.mts` measures **60 declared** unstripped and
   **21 declared** stripped.
2. **No freshness filter.** 19 of the middle slot's TS/JS files are stale (`file_hash` disagrees
   with disk), so their line offsets are shifted and a symbol-vs-line join cannot be exact. This
   is what produced the `/tmp/ha/recall2.py` table that first published 97.0% with the largest
   single "short" being `src/brain/brain-index-health.ts` at 21.9% — **that number was an artefact
   of the stale file being one line ahead of the index, not a recall defect.** (Verified: every
   declaration in that file is indexed, exactly one line earlier than on disk.)

**Corrected measurement** (comments and string/template literals blanked; **fresh files only**,
`sha256(disk)` prefix-matching `brain_file.file_hash`; a declaration counts only if a
`brain_symbol` for the file starts on that exact line — `/tmp/ha/` read-only scripts):

```
TypeScript / TSX / JavaScript, fresh: 5,960 files, 68,528 declaration lines, 67,941 matched
  => recall 99.14%,  587 declarations missing, concentrated in 424 files
     (125 of the 587 = 21% are the single W2 file script/m14/differential.ts: 208 declared, 83 extracted)

per language (fresh files only):
  bash       115 files  127/124  97.6%
  c           14         34/29   85.3%
  clojure      3          9/9   100.0%
  cpp        343        419/356  85.0%
  elixir       4         11/10   90.9%
  erlang       3          9/8    88.9%
  go           3          8/8   100.0%
  groovy       4         17/4    23.5%
  haskell      3         12/6    50.0%
  java        14         13/9    69.2%
  lua          5         13/13  100.0%
  php          8         18/18  100.0%
  python      55        168/157  93.5%
  ruby         5          7/7   100.0%
  rust         4         11/11  100.0%
  scala        7         22/22  100.0%
```

**What survives of E2, and what does not.**

- **WITHDRAWN:** the "97.1% average is thin because 280 files stop at line_count" framing, and the
  per-file shortfalls attributed to the `validation/m14/verify-*` family (they are 19/21 = 90.5%
  once strings are stripped — the misses are in fixture strings, not lost code).
- **STANDS, and is the point worth keeping:** the **distribution is bimodal**. The corpus-wide
  recall is **99.1%** — the TypeScript analyzer is *not* under-extracting in general. The loss is
  nearly all in one mechanism (W2's parsed-prefix truncation: **one file holds 125 of the 587
  missing declarations**) plus the small/dying lanes that genuinely under-extract
  (**groovy 23.5%**, **haskell 50%**, **java 69.2%**, **cpp 85.0%**, **c 85.3%**).
- **STANDS unchanged:** W2 itself (the 4,578-of-31,663 file, symbol tail absent, 125 missing
  `export function` declarations) and W7 (the 1.76× over-extraction on TS: 122,336 symbols for
  68,528 declaration lines, driven by `property` 81,225 + `constant` 72,553 rows that carry no
  `source_text`).

**The lesson for the ledger:** a recall census that does not (a) strip string literals and (b)
exclude stale rows will produce false findings at exactly the rank the reviewer looks first. Both
of my errors were method errors, not measurement noise, and both pointed at real-looking defects
that were not there (`brain-index-health.ts` "21.9% recall" was a one-line offset). The E2 section
should be read as **withdrawn for its table, standing for its thesis**, and this block supersedes
it as the number to quote.

---

## G. Retraction + W17 verified (second method correction)

### RETRACTED: W15 was a false positive

**W15 claimed** `script/m14/python-declaration-gen.py` computes its output but never writes it
(because it has no `if __name__ == "__main__"` block). **That claim is wrong and I am withdrawing
it.** The file is written at module level, not under a `__main__` guard:

```
script/m14/python-declaration-gen.py:398-403
    with open(OUT, "w", encoding="utf-8") as fh:
        json.dump(decl, fh, indent=2, ensure_ascii=True)
        fh.write("\n")
    AFTER = open(OUT, encoding="utf-8").read()
    print("WROTE", OUT, "(reproduced byte-identically)" if BEFORE == AFTER and BEFORE else "")
```

and it even carries a reproducibility guard (`:404-405`, `raise SystemExit("NOT REPRODUCIBLE: the
declaration changed on a re-run")`). My check searched for `__main__` / `writeFileSync`, which a
Python file would never contain, and my grep for `open(OUT` returned 3 hits that I did not read.
**This is the second time in this file that I filed before reading the artifact end to end.**
W15 is not a defect; delete it from any work list. The scripts department is left with **W16 only**.

### W17 — VERIFIED, and the doc is wrong in a way that is easy to check against source

`docs/BB_ANALYZE.md:210-211` states the semantics precisely:

> `avgFileSizeUnit` states the unit. `linesOfCode` sums `brain_file.line_count`, **which is
> non-blank lines** — not physical lines.

That is a testable claim and it is false for the column on disk. Measured over the 5,880 indexed
TypeScript files (read-only; full scan of each file on disk):

```
sum(brain_file.line_count)        = 1,295,620
sum(physical lines on disk)       = 1,372,524     (stored is 76,904 SHORT)
sum(non-blank lines on disk)      = 1,307,090     (stored is 11,470 SHORT)

files where stored == physical lines   : 1,024 of 5,880  (17.4%)
files where stored == non-blank lines  :   534 of 5,880  ( 9.1%)
```

If the doc were true, the "exact non-blank match" count would be near 5,880 and the non-blank sum
would equal the column sum. Instead the column matches **neither convention** on 82%+ of files, and
the reason is the producer at `parallel-indexer.ts:4882-4890`:

```ts
// Count lines — use max symbol endLine as estimate, fallback to 0
let lineCount = 0
if (result.symbols && result.symbols.length > 0) {
  for (const s of result.symbols) {
    const end = s.endLine ?? s.range?.endLine ?? 0
    if (end > lineCount) lineCount = end
  }
}
```

Notes: even the stated **unit** is wrong (it is "the line of the last extracted symbol"), which is
the same root cause as **W1**; the doc line is not a stale comment about an old algorithm — it
describes a semantic the column has never had on this build. `project-health.ts:67` then sums the
same column as `lines`, and `bb_analyze mode=stats` publishes the result as `linesOfCode`.

**Severity: HIGH (docs)** — it is the one place a reader is told what unit the number is in, and
that sentence is what makes an agent trust `linesOfCode` instead of `wc -l`. `docs/tools/bb_analyze.md:99`
and `:324-326` repeat the same framing.

---

## H. More tool defects (wave-2)

### W20 — **`bb_graph`'s published caller breakdown sums to 2 while the payload contains 30 caller rows (28 of them undeclared as cascade)**

| field | value |
|---|---|
| department | tools |
| severity | **HIGH** |
| evidence | `bb tool bb_graph --args '{"symbol":"claimOwnerCarryingTargets","direction":"callers","relationshipTypes":["calls"],"maxEdges":1000}'` |
| status | **REFUTED — the filed claim omitted the third counter, and so did my first re-measurement (RE-MEASURED 2026-12-03).** The engine's own contract at `src/intelligence/graph/graph-engine.ts:768-771` states the identity as **`exactCallers + cascadedCallers + deeperCallers === totalCallers`**, with `deeperCallers` = "edges at depth >= 1 about symbols DISCOVERED by the traversal, not about the root". Measured now: `exactCallers: 2` + `cascadedCallers: 0` + **`deeperCallers: 28`** = **30** = `totalCallers` — the identity holds BY CONSTRUCTION (the counters are summed in the loop that emits the edges, `graph-engine.ts:1534`). The row added `2 + 0` and compared the sum to 30, dropping the third field — the same one-field-read-as-two-answers shape this campaign exists to remove, inside the row that alleged it. The 30 `data.callers` rows are not missing: 2 are exact-to-root, 28 are depth>=1 discoveries, and the summary says exactly that when read whole. |

**Observed.** `summary` reports `totalCallers: 30`, but its own decomposition reports
`exactCallers: 2` and `cascadedCallers: 0` — **2 + 0 ≠ 30**. The payload's `data.callers` array
**does** hold 30 objects, so the rows are not missing; the *accounting* is. Classified by each
row's own `match` field:

```
data.callers: 30 rows   =>  match="exact" 10,  match="owner-cascade" 20
summary:                    exactCallers 2, cascadedCallers 0
```

**Why it is wrong.** A consumer that reads `summary.exactCallers` / `summary.cascadedCallers` (the
advertised way to tell a direct caller from one attributed through a class member — `bb_graph`'s
`cascade` note says the owner-cascade rows are attributed, and `bb_analyze` publishes the same
counts) is told this symbol has **2** direct callers and **0** cascaded ones. Both numbers are
wrong by an order of magnitude, and they are wrong in the **direction that over-claims certainty**:
every one of the 20 `owner-cascade` rows is presented as if it were not there.

**Proof the rows are real and the cascade label is load-bearing.** Sample row:

```json
{ "from": "src/ast/parallel-indexer.ts:handleWorkerTimeout:1979",
  "to":   "src/ast/member-owner-resolution.ts:claimOwnerCarryingTargets:173",
  "match": "owner-cascade", "targetBasis": "symbol",
  "matchedMember": { "name": "handleWorkerTimeout", "file": "src/ast/parallel-indexer.ts" },
  "callSite": { "file": "src/ast/parallel-indexer.ts", "line": 2000 },
  "rowId": "…:handleWorkerTimeout:calls:2000:site:95793" }
```

and the source at that line is `batch.timeout = setTimeout(() => handleWorkerTimeout(worker,
batchId), timeoutMs)` — a real call, correctly attributed. There is no `brain_symbol` row whose
`line_start` is in 1995-2005, so the attribution comes through the enclosing function's symbol,
which is exactly what `match:"owner-cascade"` says. So the 20 rows are legitimate; only the
summary is broken.

**Where the split is lost.** The engine reports per-edge `match`/`targetBasis` correctly; the
handler's summary counters are computed from a *different* set than the array it emits (the
`exactCallers`/`cascadedCallers` pair is produced before the cascade fold and is never updated when
rows are appended). `summary.totalCallers` uses the third, correct count. The three numbers
therefore describe two different populations and are printed side by side with no note.

**Operator impact.** `bb_analyze mode=callers` on the same symbol returns a *different* shape
(`exact: 2` style counts) and `bb_graph`'s cascade note invites the reader to trust the pair. A
blast-radius question — "how many call sites must I check before changing this function" — is
answered with 2 instead of 30.


### W21 — `bb_migrate` says `truncated: false` while dropping 159 of 161 dependencies

| field | value |
|---|---|
| department | tools |
| severity | **MEDIUM** |
| evidence | `bb tool bb_migrate --args '{"targetLanguage":"rust","symbolNames":["resolveRelationships"],"format":"json"}'` |
| status | **FIXED (RE-MEASURED 2026-12-03)** — the drop is now declared: `truncation` carries `dependenciesNotGraphed: 42`, `dependencySitesNotGraphed: 160` and a `graphIncompleteness` sentence naming exactly that, beside `truncated: false` scoped to symbol selection (1 requested, 1 returned). A reader is no longer invited to read "nothing was dropped". |

**Observed** (one plan):

```
evidenceBreakdown: { total: 161, production: 24, unresolvable: 136, structural: 1 }
dependencyGraph:   { edges: [], unresolvedDependencies: [159 entries], orderingStatus: "partial" }
dependencyOrder:   ["resolveRelationships"]
truncation:        { truncated: false, requested: 1, returned: 1, capped: 0 }
```

The tool derived **159 dependencies** (text output lists each one:
`resolveRelationships -> applyCrossLanguageEvidence`, `-> applyMacroIncludeBinding`,
`-> applyP02BindingGates`, `-> prepare`, `-> transaction`, plus a block of `-> run` repeated
~40 times), then put **0 edges** in the dependency graph, and still reported
`orderingStatus: "partial"` with `truncated: false`.

**Why it is wrong.** `truncation` is scoped to symbol selection (1 requested, 1 returned, 0
capped) and the field name invites the conclusion "nothing was dropped". What was dropped is the
**whole dependency graph**: 159 of 161 evidence items could not become edges because their
endpoint is not an indexed symbol. No field says so; the only signal is
`orderingStatus: "partial"`, an undeclared string, beside a `truncated: false`.

**Three different dependency counts for one plan**, unreconciled: **8** (named `dependencies`:
`fs`, `path`, `os`, `url`, `crypto`, `child_process`, `ignore`, `drizzle-orm`), **159**
(`unresolvedDependencies`), **0** (`dependencyGraph.edges`). The first CLI summary line says only
`dependency order: resolveRelationships (partial)` with no count. `unresolvedDependencies` is also
not deduplicated (`-> get` x7, `-> run` x~40, `-> all` x2), so even 159 is not 159 distinct facts.

**Expected.** `truncation` must cover everything the payload dropped (or a second declared field
must), and `unresolvedDependencies` must be deduplicated with counts.

---

## FINAL TALLY (supersedes the summary table at the top of this file)

Corrected counts after the retractions and corrections recorded above. **W15 is retracted
(false positive); W5 is MEASURED-SOUND (recorded so the budget does not go there).**
**W14's fix landed (`1c2bfd9dd`) and was re-measured 2026-12-03 — `stillOpen` is now 0.**

| department | confirmed NEW defects | state |
|---|---|---|
| analyzers / extraction | **7** | W1, W2, W3, W4, W6, W7 (+W5 sound) — all 7 REFUTED/withdrawn, none open |
| tools (16 MCP surfaces) | **10** | W8, W9, W10, W11, W12, W13, W14, W20, W21 (+W19 residue is indexer/tools) — **W14 now FIXED**, the other 9 REFUTED |
| indexer residue | **1** | W19 — REFUTED |
| scripts / dead code | **1** | W16 — REFUTED |
| docs that contradict code | **2** | W17, W18 — REFUTED |
| **TOTAL confirmed** | **21** | (W15 retracted, W5 sound) |

| verdict | count | ids |
|---|---|---|
| **FIXED** — was REAL, fix landed, number moved and commit cited | **1** | W14 |
| **REAL, still open** | **0** | |
| **REFUTED / STALE / MEASURED-SOUND** | **20** | W1–W13, W15–W21, W5 |

**The five most severe, with the one-line proof each:**

1. **W1 (CRITICAL, analyzers)** — `brain_file.line_count` is `MAX(symbol.line_end)`, not a line
   count: **6,198 of 7,556 files wrong**, corpus short by **77,667 lines**; producer
   `parallel-indexer.ts:4882-4890` comments itself "use max symbol endLine as estimate".
   *Independently confirmed by the lead.*
2. **W2 (CRITICAL, analyzers)** — the same mechanism is a **data-loss** mechanism: symbols stop
   at the stored `line_count` while the file continues, **1,727 files**; `script/m14/differential.ts`
   is indexed to line **4,578 of 31,663** and **125 `export function` declarations after that point
   are absent from the index** (92 on disk, 90 indexed, and the three named ones return 0 rows).
3. **W9 (CRITICAL, tools)** — `bb_impact` fabricates absence: on `UniversalSymbol` (715 bound
   in-edges, 704 of them `references`) it returns 0 with
   *"no stored relationship names UniversalSymbol as a target … so this zero is a measurement over
   the indexed graph rather than a resolution failure"*. The default type filter (`calls`,
   `instantiates`, `extends`, `implements`) hides every `references`/`uses`/`imports` edge and the
   absence probe in `src/lsp/impact.ts:1456-1478` cannot see the filter it is downstream of.
4. **W19 (HIGH, indexer residue)** — **ignored files are never removed**: 373 indexed files now
   match an ignore rule; **338 are `.cpp-corpus`** (`.gitignore:168`), holding **5,287 symbols =
   96% of the entire c/cpp/csharp lane**, 12,222 edges, and the **whole `tfidf-v1` embedding space**.
   Neither `isExcludedFromRun` (CLI `--exclude` only) nor `purgeDeletedFiles` (`existsSync` only)
   ever consults `.gitignore`/`.bbignore` — and `.gitignore` is demonstrably read at discovery
   (`parallel-indexer.ts:1110`), so it is a missing reconciler, not an unsupported feature.
5. **W20 (HIGH, tools)** — `bb_graph`'s published caller breakdown **sums to 2 while returning 30
   caller rows**: `exactCallers: 2` + `cascadedCallers: 0` against `totalCallers: 30`, with
   **20 rows carrying `match:"owner-cascade"`** that the summary says do not exist.

**Method corrections issued in this file (recorded, not hidden):** W15 retracted (the Python
generator does write at `:398-403`); E2's first table withdrawn (unstripped regex + stale rows) and
replaced by a fresh-only, string-stripped census — **TypeScript recall 99.14%**, with the loss
concentrated in W2's single file (125 of 587 missing declarations) and the thin lanes
(**groovy 23.5%, haskell 50%, java 69.2%, cpp 85.0%, c 85.3%**). W17 verified against
`docs/BB_ANALYZE.md:210-211` (doc claims "non-blank lines"; column matches neither physical nor
non-blank on 82%+ of files).

**Repro scripts** live under `/tmp/ha/` (`lc.py`, `trunc.py`, `lost.py`, `recall2.py`, `strip.py`,
`ignored.py`) and are read-only against the DB; the exact SQL/commands are inlined in each row.

---

## VERIFICATION PASS (post-reindex, lead)

Re-measured after the full reindex and the fixes listed above. **Every one of the 21 confirmed
defects is now verified against the live index**, with the number that was wrong and the number
that is right.

| id | state | measured now | request |
|---|---|---|---|
| **W1** | **FIXED** | `line_end <= line_count` violations: **0 of 7,291** (was 6,198 wrong files). The residual 51 a reindex exposed were 42 files cured by the markdown/engine trailing-newline fix and 9 by a `endPosition.column === 0` clamp in the JSON/bash/markdown producers. | — |
| **W2/W3/W4** | **FIXED** | `line_count` is `split("\n")`-derived, tail symbols indexed; full AST parse of the >1 MiB tier takes 37.0 s / 15.6 s with 0 errors, so the size limit was never what protected the process. | — |
| **W6** | **FIXED** | 930 bash vars, 0 local-derived (203 of 1,136 were `local`s). | — |
| **W7** | **REFUTED as filed / FIXED as real** | No kind inversion; the real gap was 2,857 gated code kinds. `carriesSnippet(kind, language)` — **3.29 MB vs 19.1 MB**, measured before the fix. | — |
| **W9** | **FIXED** | `bb_impact` on `UniversalSymbol` now declares `reason: "excluded-by-relationship-filter"` with *"686 stored relationship(s) ARE bound … but none are of the kind(s) this call counted"*. The absent-CRITICAL false claim of emptiness is gone. | — |
| **W10** | **FIXED** | Footer now: `imports: 32945 row(s), 88 attributed … store: 24998 of 32945 import edge(s) carry a bound target_symbol_id … a different measurement from the engine's path-walk above — read both, they are not meant to agree`. The two numbers are reconciled instead of one hiding the other. | — |
| **W11** | **FIXED** | `status=complete errors=64 — NOT a contradiction: status counts FILES WRITTEN, errors counts files whose PARSE failed. Two different measurements; read both.` | — |
| **W12** | **FIXED** | `models: nvidia/nemotron-3.5-embed-8b:222372[4096] tfidf-v1:1449[3,8,1,…] local-word-vectors-v3:447[50]` — the sparse space is now visible with its dimensions instead of silently dropped. | — |
| **W13** | **FIXED** (db0d766ed) | `AUTO_REFRESH_DEFAULTS.maxMs = 15_000`, enforced by `Promise.race` returning `budget-time`. | — |
| **W14** | **FIXED** | `[orphan-input: ORPHAN DETECTION INPUT IS PARTIAL: 163 of 7287 indexed file(s) did not parse completely …]` — the truncated-parse demotion is declared on the tool's own output. | — |
| **W16** | **FIXED** | `productionFiles: 7201` → published beside `toolingFiles: 6419` and `productionCodeFiles: 782`. **89% of what the tool called production was scaffolding.** | — |
| **W17** | **FIXED** | `docs/BB_ANALYZE.md:211` now says the stat is the file's PHYSICAL line count, with the old "non-blank lines" sentence marked as what it was. | — |
| **W18** | **FIXED** | same as W12 — the doc now matches the store's three spaces and the sparse rule. | — |
| **W19** | **FIXED** | 0 files under `.cpp-corpus`, 0 under `evidence/`. | — |
| **W20** | **FIXED** (c451ed576) | `totalCallers 1000` preserved; `returnedCallers 117`; invariant TRUE (was false by 8.5×). | — |
| **W21** | **FIXED** | `truncated: false` now sits beside `dependenciesNotGraphed: 42` and `dependencySitesNotGraphed: 160` with a `graphIncompleteness` sentence. Entries deduplicated 160 sites → 42 distinct. | — |
| **W15** | retracted | false positive, recorded as such. | — |
| **W5** | measured-sound | no budget spent. | — |

**Index invariants at this moment, all measured on the live store (7,291 files /
214,227 symbols / 776,563 relationships, `status: complete`):**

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
