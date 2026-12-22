# ADVERSARIAL REVIEW A — TOOLS, CLI SURFACE, DOCS

Reviewer: `reviewer-audit` (adversarial lane, delegated). Date: 2026-12-05/06.

HEAD at time of review: `cc64c0f76`. **Re-verified at `729e9675d`** after concurrent agents
committed — all three CONFIRMED findings are still present at the newer HEAD. The cited predicate
lines were re-grepped at `729e9675d`: `index-status.ts:403` (`catch` → zeros),
`cli/index.ts:1076` (unfiltered embedding count), `brain-index-health.ts:1019` (unfiltered
numerator) and `:1040` (`pct`). The text below quotes the line numbers as found at `cc64c0f76`;
only offsets differ by a few lines.

Stores used:
- **Own review index** at `BB_DATA_DIR=$PWD/.bb-reviewA` (never `~/.bb`), built from the tree at
  this HEAD. Two fixtures were indexed into it: `test/fixtures/m45-studio` (17 files, 97 symbols)
  and a 4-file copy of `test/fixtures/m45-demo`. The full-repo index into `.bb-reviewA` was killed
  by the job timeout mid-run before post-processing, so **no finding below depends on it**.
- **Existing live store** `<corpus-root>/.bb/projects/1d3d57103be91b8f9716d70199fe28a3f39245d9/brain.db`
  (3.06 GB, 7,383 files / 217,481 symbols / 775,926 relationships; mtime 2026-12-04 17:45, so it
  **predates** `cc64c0f76` and every fix in the 12-05 wave). Read via
  `sqlite3 "file:…?mode=ro&immutable=1"`. Where a number depends on the store being pre-fix, that
  is stated.

**Environment limitation, stated up front.** `better-sqlite3` — the driver the product itself uses
`BrainDatabase`, `bb stats`, `bb health` and every MCP tool — **cannot open the live store at all:

```
$ cat .tmp-reviewA/tryopen2.mjs   # 4 opens of the live store: default, ?mode=ro, ?mode=ro&immutable=1, {fileMustExist}
$ node .tmp-reviewA/tryopen2.mjs
rw (default) FAIL unable to open database file
ro uri FAIL Cannot open database because the directory does not exist
rw uri immutable FAIL Cannot open database because the directory does not exist
fileMustExist only FAIL unable to open database file
```

while `sqlite3 'file:…?mode=ro&immutable=1' "PRAGMA quick_check"` → `ok`, `PRAGMA journal_mode` →
`delete`, and no `-wal`/`-journal`/`-shm` exists beside the file. `open(2)` on the bytes succeeds
(a shell `cp` of the 3.06 GB file works). So on this machine **every product read path refuses the
live store**, which is precisely the condition that exposes RV-A-1 below: the read paths that
*do* report it (`bb health`, `bb projects`) behave differently from the three that do not.

**Verdict up front.** Three CONFIRMED defects, all of the same family — **a number that is a
fabricated zero or a superset being read as a measurement** — and all three survive the board
(the closest rows, `SEM-2` and `EN-3`, are different sites or different predicates). No P0.

---

# CONFIRMED

## RV-A-1 — `bb stats` and `bb status` report an UNREADABLE index as a measured `0`, exiting 0

| field | value |
|---|---|
| **id** | RV-A-1 |
| **severity** | **P1** — it ships a false statement to a user: "this project has 0 files / 0 symbols", when the index is unreadable and its contents are unknown |
| **what is wrong** | `composeStatus()` catches *every* failure of the count query and returns `{files:0, symbols:0, relationships:0}`. A SQLite open/read failure is therefore indistinguishable from a project with no rows. `cmdStats` and `cmdStatus` then print those zeros with exit code 0. The product already has the correct answer on the same machine, in `bb projects`, which reports the very same store as `UNREADABLE`. Three surfaces disagree about one file; two of them claim a measurement. |
| **board status** | **NOT on the board.** Closest is `SEM-2` (`bb index` headline, fixed at `cli/index.ts:564-572`), a different command and a different predicate. Nothing covers `bb stats`/`bb status` vs an unreadable store. |

### The measurement

```
$ P=.bb-reviewA/projects/498fd4e5b141be3590b6b7fb2017b39032399dc9

### STEP 0 — the store is healthy and indexed
$ BB_DATA_DIR=$PWD/.bb-reviewA ./bin/bb stats .tmp-reviewA/fx/corrupt
index stats for …/.tmp-reviewA/fx/corrupt:
  files 4 | symbols 18 | relationships 36 | embeddings 0
  db: …/498fd4e5b141be3590b6b7fb2017b39032399dc9/brain.db

### STEP 1 — corrupt the 16-byte SQLite header (nothing else changes)
$ python3 -c "d=open('$P/brain.db','r+b'); h=d.read(16); d.seek(0); d.write(b'NOTSQLITE'+h[9:]); d.close()"

### STEP 2 — bb stats: a MEASURED ZERO, exit 0
$ BB_DATA_DIR=$PWD/.bb-reviewA ./bin/bb stats .tmp-reviewA/fx/corrupt
index stats for …/.tmp-reviewA/fx/corrupt:
  files 0 | symbols 0 | relationships 0 | embeddings 0
  db: …/498fd4e5b141be3590b6b7fb2017b39032399dc9/brain.db
$ echo "exit=$?"
exit=0

### STEP 3 — bb stats --json states it as structured truth
$ BB_DATA_DIR=$PWD/.bb-reviewA ./bin/bb stats .tmp-reviewA/fx/corrupt --json
{
  "dir": "…/.tmp-reviewA/fx/corrupt",
  "projectId": "498fd4e5b141be3590b6b7fb2017b39032399dc9",
  "hasIndex": true,
  "files": 0,
  "symbols": 0,
  "relationships": 0,
  "embeddings": 0,
  "dbPath": "…/498fd4e5b141be3590b6b7fb2017b39032399dc9/brain.db"
}
exit=0

### STEP 4 — bb status repeats it
$ BB_DATA_DIR=$PWD/.bb-reviewA ./bin/bb status .tmp-reviewA/fx/corrupt
index meta: 0 files, 0 symbols, 0 relationships (no recent run)
  db: …/498fd4e5b141be3590b6b7fb2017b39032399dc9/brain.db
exit=0

### STEP 5 — `bb projects` reports the SAME file correctly
$ BB_DATA_DIR=$PWD/.bb-reviewA ./bin/bb projects | grep 498fd4e5
498fd4e5 | UNREADABLE (file is not a database) | 0.6MB | idx n/a |  | (no path recorded) | db: …

### STEP 6 — `bb health` also knows, and exits non-zero
$ BB_DATA_DIR=$PWD/.bb-reviewA ./bin/bb health .tmp-reviewA/fx/corrupt
…
error: [EMPTY_INDEX] no usable index for …: file is not a database. This is an unindexed project,
       not a verified healthy one. …
$ echo "exit=$?"
exit=1
```

So the same store is **unreadable/exit 1** to `bb health`, **UNREADABLE** to `bb projects`, and
**`files 0 | symbols 0 … embeddings 0`/exit 0** to `bb stats`. The disagreement is inside one
product, on one file, in one session.

**The fabricated-part is proven twice over.** (a) `hasIndex: true` is computed from the *file
existing*, while the counts are the `catch` branch — the payload asserts `hasIndex: true` beside
"0 symbols". (b) The corrupted store still holds 18 symbols: `bb projects` reports the same
`brain.db` as unreadable *because it tried*. `bb stats` reports the contents as zero.

This case occurs in practice on this very machine: the live store `1d3d5710…/brain.db` **cannot be
opened by `better-sqlite3`** (see the environment note at the top), so

```
$ ./bin/bb stats <corpus-root>/mcp/backbencher-brain
index stats for <corpus-root>/mcp/backbencher-brain:
  files 0 | symbols 0 | relationships 0 | embeddings 0
  db: <corpus-root>/.bb/projects/1d3d57103be91b8f9716d70199fe28a3f39245d9/brain.db
$ echo "exit=$?"   # 0
```

is what a user gets for a 3.06 GB store holding 217,481 symbols — while
`sqlite3 'file:…?mode=ro&immutable=1' "SELECT COUNT(*) FROM brain_symbol"` returns **217481** and
`bb projects` would report that project's store state honestly.

### Where

| file:line | what |
|---|---|
| `src/ast/index-status.ts:396-406` (`catch` at `:403`) | `composeStatus()` — `catch { return { files: 0, symbols: 0, relationships: 0 } }`, then `hasIndex: … || dbStats.files > 0` |
| `src/cli/index.ts:1059-1102` | `cmdStats()` — prints `s.dbStats.*` and exits 0; the `hasIndex` guard above it cannot fire because `hasIndex` is `true` from the file's existence |
| `src/cli/index.ts:1160-1201` | `cmdStatus()` — same source, same zero |
| `src/cli/index.ts:1144-1146` | the project's OWN rule, stated one function away: *"An unreadable database is reported as UNREADABLE, never as `0 files 0 syms` — a measured zero and an unmeasured one must not look alike."* |

### Proposed fix

Give `ComposedIndexStatus` a third state. `catch` must not return zeros; it must return
`dbStats: null` plus `dbStatsProblem: <message>`, and `cmdStats`/`cmdStatus` must print
`UNREADABLE (<message>)` and set `process.exitCode = 1` — the same contract `cmdProjects` already
implements at `:1142`. `hasIndex` must be derived from a successful count, not from
`existsSync(getPath())`. A gate should corrupt a header byte and assert that `bb stats` exits
non-zero and that the output does not contain `files 0`.

---

## RV-A-2 — `bb stats` counts the RETIRED, UNREADABLE `tfidf-v1` vectors as embeddings (the `SEM-2` fix never reached this site)

| field | value |
|---|---|
| **id** | RV-A-2 |
| **severity** | **P2** — a reported number is wrong; and it is the same number three surfaces show three different values for |
| **what is wrong** | `SEM-2` fixed the `bb index` headline to count only readable dense vectors (`WHERE embedding_blob IS NOT NULL`, `cli/index.ts:568`). The `bb stats` command still runs the **unfixed** query `SELECT COUNT(*) c FROM brain_semantic_embedding` (`cli/index.ts:1076`). `tfidf-v1` rows are sparse token lists no query path can read (`src/intelligence/search/semantic-search.ts:160` `NON_DENSE_MODELS = new Set(["tfidf-v1"])` routes them straight to the keyword fallback), so `bb stats` reports a coverage number for a space that cannot answer. |
| **board status** | **NOT on the board as a row.** `SEM-2` is marked FIXED and its `accept_cmd` is a `grep` against `cli/index.ts` — which passes while line 1076 is still the old query. This is the "a fix that only applies to one of two sites" class (§21 of the campaign log), not a duplicate of `SEM-2`'s own row. |

### The measurement

Live store, ground truth by model:

```
$ sqlite3 "file:$DB?mode=ro&immutable=1" \
  "SELECT embedding_model, COUNT(*) c, SUM(embedding_blob IS NOT NULL) readable
     FROM brain_semantic_embedding GROUP BY 1;"
embedding_model               c      readable
nvidia/nemotron-3.5-embed-8b  10373  10373
tfidf-v1                      20135  0
```

- `bb index` headline (post-`SEM-2`): **10,373** — correct.
- `bb health`: `embeddings: 30508 rows …` — labels the superset honestly as "library-wide" (see
  RV-A-3 for where that label is then misused).
- `bb stats`: **30,508** — the unfixed query.

Reproduced on a fixture so the A/B is controlled (the 2 seeded rows are `tfidf-v1` with
`embedding_blob IS NULL`):

```
$ sqlite3 "$FIXTURE_DB" "INSERT INTO brain_semantic_embedding (…, embedding_model, embedding_blob, …)
                         VALUES ('revA1', …, 'tfidf-v1', NULL, …), ('revA2', …, 'tfidf-v1', NULL, …);"

$ BB_DATA_DIR=$PWD/.bb-reviewA ./bin/bb stats .tmp-reviewA/fx/m45-studio | head -2
  files 17 | symbols 97 | relationships 304 | embeddings 2        ← 2 unreadable vectors

$ sqlite3 -header -column "file:$FIXTURE_DB?mode=ro&immutable=1" \
  "SELECT embedding_model, COUNT(*) c, SUM(embedding_blob IS NOT NULL) usable FROM brain_semantic_embedding GROUP BY 1;"
embedding_model  c  usable
tfidf-v1         2  0
```

`bb stats` says **2 embeddings**; **0** of them can be read by any query path. The doc this
contradicts is `docs/indexing/embeddings.md:25-26`, which promises *"the summary's embedding count,
`bb stats` and `bb health` agree with the database"* — on this store `bb stats` and `bb health`
report 2 and "2 rows … 2 entities … 2.1% of symbols" while `bb index` and `bb doctor` report
**0 usable**.

### Where

| file:line | what |
|---|---|
| `src/cli/index.ts:1076` | `embeddings = (r.prepare("SELECT COUNT(*) c FROM brain_semantic_embedding").get() …)` — **no** `embedding_blob IS NOT NULL` filter |
| `src/cli/index.ts:564-572` | the FIXED twin, 500 lines above in the same file, with a 10-line comment explaining exactly why the unfiltered query is dishonest |
| `src/intelligence/search/semantic-search.ts:160` | `NON_DENSE_MODELS` — proof that a `tfidf-v1` row is unreadable |

### Proposed fix

Replace `:1076` with the same predicate used at `:568`, and — because `bb stats` is a
one-line-per-metric surface — print the unreadable remainder beside it, e.g.
`embeddings 10,373 readable (20,135 legacy sparse vectors not counted — they carry no readable vector)`,
reusing the exact wording `cli/index.ts:681-682` already uses for the `bb index` headline.

Then extend `SEM-2`'s `accept_cmd`. Its current command
`grep -q "embedding_blob IS NOT NULL" src/cli/index.ts` is satisfied by the **fixed** site alone and
cannot see the second one — it passes today (`exit 0`) with `:1076` still unfiltered. Make it
discriminating: assert that the raw count appears **at most once** (the legitimate `embTotal` at
`:571`, which exists only to disclose the remainder), e.g.

```
test "$(grep -c 'COUNT(\*) c FROM brain_semantic_embedding"' src/cli/index.ts)" -le 1
```

That is falsifiable — it fails at HEAD (count = 2) and passes after the fix (count = 1).

---

## RV-A-3 — the `Embedding Coverage` integrity check scores unreadable vectors as coverage, and an index with ZERO readable vectors can score `ok`/100%

| field | value |
|---|---|
| **id** | RV-A-3 |
| **severity** | **P2** — a reported number is wrong, in the one report whose entire job is to tell the user whether their index is sound. It is a gated number too: this check feeds the `integrity: N%` headline. |
| **what is wrong** | `checkEmbeddingCoverage` computes `embedded = COUNT(DISTINCT entity_id) FROM brain_semantic_embedding` with **no model and no `embedding_blob` filter**, and derives the verdict from `embedded / targetSymbols`. A row written by the retired `tfidf-v1` space counts as full credit although no read path can use it (`NON_DENSE_MODELS`). The check therefore reports **more coverage** on a store that can answer **less**. |
| **board status** | **NOT on the board.** `EN-3` is a different predicate (`context IS NOT NULL ⟺ source_symbol_id IS NOT NULL`). `SEM-2` is `bb index`'s headline. No row covers the integrity battery's embedding check. |

### The measurement — an A/B where the bug moves the number the wrong way

Same fixture store, 97 symbols, same command, one variable: what is in
`brain_semantic_embedding`.

```
############ A) table EMPTY — the battery correctly reports the gap
$ BB_DATA_DIR=$PWD/.bb-reviewA ./bin/bb health .tmp-reviewA/fx/m45-studio --integrity
integrity: 79% (2 errors, 2 warnings, 19 scored + 1 informational checks)
  ERROR Embedding Coverage: The embedding table exists for this project but holds no vectors, so
        semantic search is keyword-only. -> Generate embeddings with the bb_index tool …

############ B) 12 rows added — ALL of them unreadable (tfidf-v1, embedding_blob NULL)
$ ./bin/bb health .tmp-reviewA/fx/m45-studio --integrity
integrity: 84% (1 errors, 2 warnings, 19 scored + 1 informational checks)
  … no Embedding Coverage line at all: THE CHECK PASSED
```

**Adding 12 vectors that no query can read raised the integrity score from 79% to 84% and turned
the only error about embedding coverage into a pass.** The semantic state of the store did not
improve — it cannot answer either way. Ground truth for that store:

```
$ sqlite3 -header -column "file:$FIXTURE_DB?mode=ro&immutable=1" \
  "SELECT embedding_model, COUNT(*) rows, SUM(embedding_blob IS NOT NULL) readable
     FROM brain_semantic_embedding GROUP BY 1;"
embedding_model  rows  readable
tfidf-v1         12    0
```

The check's own arithmetic, replicated verbatim from `brain-index-health.ts:1018-1067`:

```
$ node .tmp-reviewA/healthcheck2.mjs "$FIXTURE_DB" c584a59073c80e3f08ed0e946785eaef621b2a10
AS THE CHECK COMPUTES IT
  embedded  = COUNT(DISTINCT entity_id) over every model : 12
  targetSymbols (kind join)                              : 12
  pct                                                    : 100.00% -> status: ok

GROUND TRUTH (a query can only read a dense blob)
  rows by model : [{"m":"tfidf-v1","c":12,"readable":0}]
  readable dense DISTINCT entities : 0
  pct over the same targetSymbols  : 0.00% -> status SHOULD BE: error
```

### The same thing on the live store (pre-fix store, 2026-12-04 17:45)

```
$ node .tmp-reviewA/healthcheck2.mjs "<corpus-root>/mcp/backbencher-brain/.tmp-reviewA/live-copy.db" 1d3d57103be91b8f9716d70199fe28a3f39245d9
AS THE CHECK COMPUTES IT
  embedded  = COUNT(DISTINCT entity_id) over every model : 30508
  targetSymbols (kind join)                              : 54343
  pct                                                    : 56.14% -> status: ok
GROUND TRUTH
  rows by model : [{"m":"nvidia/nemotron-3.5-embed-8b","c":10373,"readable":10373},
                   {"m":"tfidf-v1","c":20135,"readable":0}]
  readable dense DISTINCT entities : 10373
  pct over the same targetSymbols  : 19.09% -> status SHOULD BE: error
```

So on the real index the battery says **`ok` at 56.1%**; the honest figure against its own
denominator is **19.1%**, which is below its own `error: 20` threshold. **The verdict is inverted**
— the check ships a pass where its own declared threshold demands a failure.

### Why this one is a superset-instead-of-a-measurement, not a rounding dispute

`checkEmbeddingCoverage`'s doc comment (`brain-index-health.ts:994-1015`) states the design
principle it breaks: it re-derives its denominator so that the number is "the population it can
actually act on". The numerator was left as the one population that includes rows the act of
"reindex" cannot keep. The same store, the same question, two numbers — and the printed one is the
larger.

### Where

| file:line | what |
|---|---|
| `src/brain/brain-index-health.ts:1018-1021` (numerator at `:1019`; `embedded` at `:1021`) | `SELECT COUNT(DISTINCT entity_id) as count FROM brain_semantic_embedding WHERE project_id = ?` — no `embedding_blob` filter, no model filter |
| `src/brain/brain-index-health.ts:1040` (verdict at `:1067`) | `const pct = targetSymbols > 0 ? (embedded / targetSymbols) * 100 : 0` |
| `src/brain/brain-index-health.ts:1044-1053` | the `embedded === 0` early return — the ONLY path on which the check can report the true positive, which is why the empty store is handled and a store full of unreadable rows is not |
| `src/intelligence/search/semantic-search.ts:160` | `NON_DENSE_MODELS = new Set(["tfidf-v1"])` — the read path's own statement that these rows are unusable |
| `src/intelligence/health/health-provider.ts:1982` | the same superset printed one line above the battery as `12 rows / 12 entities / 12.4% of symbols (library-wide, …)` — the label says library-wide, which is honest, but nothing beside it says **0 of those rows are readable**, so the two lines of one report contradict each other |

### Proposed fix

Count only readable vectors, exactly as `SEM-2` already does:
`SELECT COUNT(DISTINCT entity_id) FROM brain_semantic_embedding WHERE project_id = ? AND embedding_blob IS NOT NULL`.
Keep the every-model figure as a separate, explicitly-labelled field (the `models: tfidf-v1:12[2]`
line already carries it) so the retired population stays visible without being scored. Extend the
`embedded === 0` early return into a general rule: if *readable* is 0, status is `error` regardless
of how many rows exist. Gate: seed N `tfidf-v1`/NULL-blob rows and assert the check's `status` is
`error`, and that `summary.percentage` does not rise when they are added.

---

# SUSPECTED (could not settle — say what blocked it)

## RV-A-4 — `bb health`'s `schema: … N tables` counts FTS shadow tables as schema

`bb health` printed `schema: 1 (m13-universal-brain), 22 tables` for a store whose
`sqlite_master` holds **24** tables — 18 real tables and 6 FTS5 shadow rows
(`*_content_fts_content`, `_data`, `_docsize`, `_idx`, `_config`, `_meta`). The code is
`SELECT COUNT(*) c FROM sqlite_master WHERE type='table' AND name LIKE 'brain_%'`
(`health-provider.ts:1036`), so `sqlite_stat1`/`sqlite_stat4` (which do not match `brain_%`) are
excluded but the `brain_symbol_content_fts_*` shadows are counted.

```sql
$ sqlite3 "file:$FIXTURE_DB?mode=ro&immutable=1" "SELECT COUNT(*) FROM sqlite_master WHERE type='table';"
24
$ sqlite3 "file:$FIXTURE_DB?mode=ro&immutable=1" \
  "SELECT COUNT(*) FROM sqlite_master WHERE type='table' AND name NOT LIKE 'brain_symbol_content_fts_%';"
18
```

**Why SUSPECTED and not CONFIRMED:** the number is a bare count with no stated definition, and
"tables" is a defensible name for a virtual table plus its five shadow tables. It only becomes a
defect if a doc promises a specific meaning — I could not find one that does (the `bb_health`
descriptor documents `summary.scored`/`summary.informational` but not the table count). If a doc
***does*** claim "N tables" means the schema's tables, this is a P3 miscount of 22 vs 18.

## RV-A-5 — a health warning and a live measurement in ONE report disagree about the same number

`bb health` on the live-shape store, one report, two lines that cannot both be read as a fact:

```
embeddings: 0 rows / 0 entities / 0% of symbols (library-wide, 0/97 across 0 space(s)) ·
            last run: 0 embedded, 58 failed (at 2026-12-05 22:28Z; the LIVE coverage above is n/a)
warning: [EMBEDDING_RUN_INCOMPLETE] the last index run's embedding pass was incomplete: 58 failed
         (58 queued, 0 embedded) …
```

The `last run:` clause is reset **once per process** — it is written from
`backgroundEmbedMetrics` at `parallel-indexer.ts:10230-10234`, and every later no-op run of the
same project re-persists the *same* timestamp. Measured, three consecutive identical runs:

```
run1 @ 22:43:17 → last_embed_outcome time_updated = 1796509…  (22:43:17)
run2 @ 22:43:24 → last_embed_outcome time_updated = 1796509…  (22:43:17)   ← UNCHANGED
run3 @ 22:43:56 → last_embed_outcome time_updated = 1796509…  (22:43:17)   ← UNCHANGED
  while each run reported:  breakdown: 0 newly parsed | 3 unchanged | … | 0 errors
```

**Why SUSPECTED:** the field is named `last run` and the newer runs did enqueue and fail the same
9 rows, so the *values* are not wrong — only the timestamp, and the help text hedges with
"treat the count as the last persisted run, not a live one". To call it a defect I would need a doc
that promises the timestamp advances per run, or a case where the *counts* differ between runs; I
did not construct the second. Left here so the next reviewer does not re-derive the timestamp
behaviour as new.

---

# Things I attacked and could NOT break (recorded so they are not re-attacked)

| attack | result |
|---|---|
| `bb_analyze mode=stats` `callEdges` vs SQL | **exact** — fixture 211 = `calls 67 + references 56 + uses 44 + imports 34 + instantiates 9 + implements 1`; the "known duplication" of `COUPLING_RELATIONSHIP_TYPES` between `project-stats.ts:45` and `complexity.ts:60` is currently in sync (both 11 types, byte-identical bodies) |
| `bb_analyze mode=stats` `productionFiles` / `toolingFiles` / `productionCodeFiles` (W16) | **exact on the fixture** (17/0/17) and on the live store (7,296 / 6,472) — the W16 fix holds |
| `bb_analyze mode=stats` `linesOfCode` vs physical lines | **exact** — 411 stored = 411 `wc -l` on all 17 fixture files; the W1 `line_count` fix holds |
| `bb_analyze mode=stats` `avgFileSize` + unit | **exact** — 12,335 bytes / 17 = 725.588, matching `stat -c %s` |
| `bb_analyze mode=complexity` `couplingEdges` | **exact** — reported 74 for `target:"src/services"`; SQL over edges touching the scope's symbols = 74 (source-only = 56) |
| `bb_visualize` `offset` paging determinism | **exact** — offsets 0/10/20 returned 10 disjoint node ids each, ranks 1-10/11-20/21-30, no repeats, `considered.page.offset` echoed |
| `bb_visualize` summary vs body | **exact** — `returnedNodes 97 / returnedLinks 145` = `len(data.nodes) 97 / len(data.links) 145` |
| `bb_search` unknown language filter | **refuses** (exit 1, names the indexed languages) — the documented behaviour holds |
| `bb_search` `refresh` on `mode:"file"` | **refuses** with the accepted-option list — matches its descriptor's stated exception |
| `bb_health` `limit` without `history` | **refuses** — matches its stated contract |
| `bb_health` `checkUnindexed` | **runs** (67 ms) and reports `none — all 17 indexable file(s) on disk are in the index` |
| `bb_search mode=content` body-only word | **found** (`VOLUME_DISCOUNT_THRESHOLD`, a constant) — `SC-1`'s fix holds; `bodyCoverage` declares 58/97 with bodies |
| `bb_patterns` census vs page | **consistent** (`[scan: 15 finding(s) …; showing 15]`, per-rule split sums to 15) |
| `bb_security` empty result | **declared absence** ("none stored for this project — declared empty, not a clean result") plus the per-tier analyzer census |
| `bb_ask` keyless | **honest** — "keyword match on ONE word", `confidence: 0.2 (declared floor; no score was computed on that path)` |
| `bb_health --integrity` check roster | **matches its own declaration** — `19 scored + 1 informational` is derived, not hardcoded, and the help text says so |
| `bb_analyze` `limit` bounds/refusals | **refuse, never clamp** (`limit:0`, above ceiling, irrelevant mode all exit 1 with the reason) |

---

# Board cross-reference

| id | already on the board? |
|---|---|
| `RV-A-1` | **No.** No row covers `bb stats`/`bb status` on an unreadable store. `SEM-2` is a different command (P0, FIXED). |
| `RV-A-2` | **No.** `SEM-2` is marked FIXED and its accept_cmd (`grep -q "embedding_blob IS NOT NULL" src/cli/index.ts`) passes **while the second unfixed site remains at `:1076`**. This is the same class the campaign log names in §21 ("a fix that only applies to NEW state"), not a re-report of `SEM-2`. |
| `RV-A-3` | **No.** Distinct from `EN-3` (context/enrichment) and from `SEM-2` (the `bb index` headline). The integrity battery's embedding check has no board row. |
| `RV-A-4` | No — and SUSPECTED only. |
| `RV-A-5` | No — and SUSPECTED only. |

**Nothing in this report overturns or duplicates a BOARD row.** The nearest OPEN rows
(`EN-3`, `EN-4`, `L-3`, `G-5`, `G-6`, `DW-*`) were read first and are different sites.
