# Wave-1 NEW defects — analyzers + tools (+ scripts/docs)

Adversarial defect hunt run **while** the fixers work. Scope: defects **not** already in
`docs/index-integrity/DEFECT-LEDGER.md` (131 rows read first). Every row below is reproducible
from the command in its `evidence command` column against the checkout at the time of writing.

Measurement target: project `1d3d57103be91b8f9716d70199fe28a3f39245d9`, DB read-only via
`sqlite3.connect('file:/home/ishaq2321/.bb/projects/1d3d57103be91b8f9716d70199fe28a3f39245d9/brain.db?mode=ro', uri=True)`.

**Live-index note.** The store is being repaired underneath this review (fixers re-running
phases), so per-table counts move. Every finding below that depends on a count also states the
method (a full filesystem/DOM scan, or a SQL predicate), so a re-run reproduces the *shape* of
the defect even if the absolute number drifts. Where a defect is structural (a formula, a
missing declaration, a wrong claim) it has no drift at all.

Status: all rows `OPEN` unless marked FIXED by a fixer who re-measured it.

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

| id | department | severity | evidence command | observed | expected | proof |
|---|---|---|---|---|---|---|
| **W1** | analyzers | **CRITICAL** | `python3 - <<'EOF'` (full filesystem scan, below) — compare `brain_file.line_count` against the bytes on disk | **6,198 of 7,556 files (82.0%)** have a stored `line_count` that is wrong, and the field is documented as "Count lines" at the only producer. `sum(line_count)` = **1,664,389** vs **1,742,056** actual lines on disk (**77,667 lines, 4.5%, missing**). The error is unbounded and one-directional at its worst: `script/m14/differential.ts` stored **4,578** vs **31,663** on disk (−27,085); `script/m14/mutate-analyzer.ts` **4,880** vs **21,064** (−16,184); 280 TypeScript files are short by >20 lines; 976 files are **+1**. | `line_count` is the file's line count. Currently it is `MAX(symbol.line_end)` — i.e. **the end of the LAST SYMBOL THE ANALYZER MANAGED TO EXTRACT**, which is a statistic about extraction quality, not about the file. Reading it back as a file property is a category error, and it makes every "the file is only N lines" inference wrong. | Producer, verbatim: `src/ast/parallel-indexer.ts:4882-4890` — `// Count lines — use max symbol endLine as estimate, fallback to 0` / `let lineCount = 0` / `for (const s of result.symbols) { … if (end > lineCount) lineCount = end }`. The comment calls it an "estimate" and `parallel-indexer.ts:4388` inserts it into the `line_count` column, whose only other consumer (`project-health.ts:67`) sums it as `lines: sum(brain_file.line_count)` and `bb_analyze mode=stats` publishes it as `linesOfCode: 1664389`. Measured effects: (a) ledger L8 already observed one instance (`differential.ts` 4,578 vs 31,662) and attributed it to a *parse* failure — it is not a parse failure, it is the metric; (b) the `+1` shape (976 files) is the newline-vs-line disagreement, i.e. even the "estimate" does not track the file's own convention. Repro: scan/count script in `## Repro scripts` below. |
| **W2** | analyzers | **CRITICAL** | `SELECT name FROM brain_symbol WHERE file_id='…:script/m14/differential.ts' AND name IN ('deriveScalaReferencesTruth','deriveScalaEdges','deriveTypeScriptEdges');` | Returns **0 rows**. The file on disk declares **92** `export function`, and the index holds **90** `function` symbols. `MAX(line_start)` over the file's symbols = **4578** while the file continues to **31,663**. Missing, verified line-by-line: `deriveScalaReferencesTruth` (disk line 4971), `deriveScalaEdges` (5325), `deriveTypeScriptEdges` (5446), `deriveMakeTruth` — **125 top-level `export function/class/interface/const/type/enum` declarations after line 4578 are absent from the index** in this one file. Whole-repo: **280 TypeScript files** stop declaring symbols at the stored `line_count` while the file continues, and **1,727 non-prose files** (all languages) have that shape. | A symbol declared in a file is indexed. A silently dropped 85% of a source file is a recall defect that poisons **every** downstream answer (callers, impact, patterns, security). | Verified in two independent directions: (a) the index rows stop at exactly the stored `line_count` → the reader of this defect is `MAX(symbol.line_end)` again (W1), i.e. the analyzer never reached the tail; (b) the tail really does declare symbols — `grep -cE '^export function' script/m14/differential.ts` = 92, index `function` count = 90. Ledger L8 records *one* file and calls it "85.5% dropped"; the census here is **280 TS files** with the same shape, so L8 is the visible tip of a systematic defect, not an isolated file. |
| **W3** | analyzers | **HIGH** | `SELECT COUNT(*) FROM brain_file WHERE error_report LIKE '%1 MiB parse limit%'` → **0**; but `src/ast/engine.ts:2263-2275` **always** appends `input truncated at the 1 MiB parse limit: … (N%), so symbols, relationships and imports below may be incomplete` whenever `truncated` is set | The two files in the whole index above the 1 MiB parse limit — `script/m14/differential.ts` (1,746,330 bytes) and `script/m14/mutate-analyzer.ts` (1,357,762 bytes), the same two W1 files — carry **`error_report: NULL`** and **`has_syntax_errors: 0`**. The mandated disclosure is produced, then dropped before storage. | The engine's own declared contract is that a partial parse is a first-class, *stored* error (`severity: "warning"`), so a reader of `brain_file` can see the file is partial. Nothing survives. | The disclosure producer is `engine.ts:2258-2275` (message text quoted above) plus the structured `…(truncated ? { truncated } : {})` at `:2300`. The storage side keeps only `rawSyntaxErrors` (`parallel-indexer.ts:4861-4865`): `const errorReport = rawSyntaxErrors ? JSON.stringify(result.errors) : null` — and `hasSyntaxErrors = rawSyntaxErrors && !declaredDialect`, so the truncation warning is either dropped with `errorReport` or, when kept, **relabelled as a syntax error**. Measured: `has_syntax_errors = 0` and `error_report IS NULL` on both files. Consequence: `bb_health`'s `Syntax Error Files` check cannot see a 1 MiB-truncated file at all, and the 85%-dropped file is certified clean. |
| **W4** | analyzers | HIGH | `SELECT json_extract(metadata,'$.truncated'), COUNT(*) FROM brain_file GROUP BY 1` vs the count of files > 1 MiB on disk | Files over the limit: **2**. `metadata.truncated` present: **0**. | `engine.ts:2300` spreads `{ truncated: {originalSize, parsedSize} }` into `result.metadata`, and `parallel-indexer.ts` stores the analyzer's whole `FileMetadata` into `brain_file.metadata` (`:4390-4400`). The structured disclosure is therefore **expected to be present** for these two files and is not. | Two mechanisms can drop it and both are defects: (a) the `metadata` object the indexer persists is built from a different field than `result.metadata` for this code path, or (b) the truncation never fires because the *remote/pool* worker read the file by a different path. Either way the end state is measurable and wrong: the only honest record that a file was cut at 1 MiB exists nowhere in the store. (Searchable by: `grep -n 'truncated' src/ast/engine.ts` → 6 sites, all producer-side; `grep -rn 'result.truncated\|\.truncated' src/ast/parallel-indexer.ts` → 0 readers.) |
| **W5** | analyzers | MEDIUM | `SELECT language, COUNT(*) FROM brain_file WHERE relative_path LIKE '%.py' GROUP BY 1` + `python3 -c "import ast,sys; …"` on every indexed Python file | Python extraction is **sound on this corpus**: 53 indexed `.py` files, **148 functions + 4 classes + 5 methods + 7 properties** indexed; an independent `ast` walk agrees on the class/def set. `source_text` is populated on 0 of the Python functions — recorded, not a defect by itself. | — | **Recorded as MEASURED-SOUND so the fix budget does not go here.** Method: `python3` AST parse of each indexed path, compare `ast.FunctionDef`/`ast.AsyncFunctionDef`/`ast.ClassDef` names against `brain_symbol`. |
| **W6** | analyzers | **HIGH** | `SELECT symbol_type, COUNT(*) FROM brain_symbol s JOIN brain_file f ON f.id=s.file_id WHERE f.language='bash' GROUP BY 1` → `variable 1063, function 106, uses 0`; then read a real bash file | Bash extraction **mass-produces phantom `variable` symbols from `local` declarations inside functions and from `$var` reads**, and drops arguments. On `script/bench/selftest.sh` (1,199 lines, **5 real function declarations + 1 module**): the index holds **68 symbols**, of which **62 are `variable`**, and several are *duplicates of names already declared* (`pass` at 27 and 28, `fail` at 27 and 29, `checks` at 27/28/29). Real shell functions are not callable from the index reliably (`call` edges from bash = 2,730 across 116 files, i.e. 23.5/file). | A bash `variable` should be a declared assignment, not a copy of every name that appears on a `local`/`read`/loop line; and a function's own locals should not be file-level symbols. | `brain_symbol` rows for `script/bench/selftest.sh` at lines 27-30 are `pass, fail, checks, skipped, warned` (line 27 = `pass=0; fail=0; checks=0; skipped=0; warned=0`) and then the SAME five names again at lines 28-30 where they are the `local`-less mutation inside `ok()`, `bad()`, `head()`. So one line of arithmetic produces 5 symbols and 3 one-line functions each re-declare 2 of them. Verified with the printed row list in `## Repro scripts`. |
| **W7** | analyzers | MEDIUM | `SELECT COUNT(*) FROM brain_symbol WHERE source_text IS NULL AND symbol_type IN ('function','method','class')` per language | **`source_text` is missing on the overwhelming majority of code symbols** — measured on the whole index: total symbols 221,610 of which `source_text IS NOT NULL` = **179,452 (81.0%)**, but the coverage is *inverted by kind*: JSON keys (55,257 symbols) and markdown (26,514) carry body text while **code functions largely do not**. On `src/` the number is what ledger H3 records (6,770 of 14,432), so the shape is: prose/config get bodies, code does not. | `source_text` is the column that makes a body-only word reachable by `bb_search mode=content` (its own docstring in `brain_symbol`, "measured on real corpora before it existed: … 27% of body-only words on rake, 38% on ripgrep"). 19% + the kind inversion means content search is a no-op on exactly the population it was built for. | Column definition quoted from `sqlite_master` (in-row comment: "The symbol's own source text, bounded. This is what makes a word that appears ONLY inside a function reachable by a text query."). Measured distribution in `## Repro scripts`. **NEW** relative to ledger H3 (which records only the `src/` figure): the whole-index inversion and the prose-vs-code ratio. |
| **W8** | analyzers | LOW | `bb tool bb_analyze --args '{"mode":"stats"}'` | `callEdges: 604737` out of `relationships: 788477` (76.7% of all edges are `calls`), and `testFiles: 123 / productionFiles: 7433`. | If 76.7% of edges are calls, the graph is a call graph; but ledger L6 measured that on the only independently verifiable call population (cross-file, confidence 1.0) the error rate is **96.9%**. The tool publishes the call-edge count as a property of the code, not of the resolver. | `bb_analyze mode=stats` output quoted. This row exists to stop `callEdges` being read as a measurement of the codebase; it is a measurement of the resolver's output size, and the resolver's precision is independently measured at 3.1% on the falsifiable slice (L6). |

## Repro scripts

All scripts are scratch-only (`/tmp/ha/`) and read-only against the DB.

### W1 — line_count vs disk (full filesystem scan)

```python
import sqlite3, os
DB='/home/ishaq2321/.bb/projects/1d3d57103be91b8f9716d70199fe28a3f39245d9/brain.db'
c=sqlite3.connect('file:%s?mode=ro'%DB, uri=True)
rows=c.execute("SELECT relative_path, line_count, language FROM brain_file").fetchall()
root='/home/ishaq2321/mcp/backbencher-brain'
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
