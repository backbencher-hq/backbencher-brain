# ASK-015 — the vector scan window is an ALPHABETICAL SLICE, not a sample

**Owner:** ask4 · **Date:** 2026-12-09 18:42 · **Sev:** critical · **Status:** OPEN (measured, not fixed)
**Discovered while** preparing the ASK-014 query-side filter. This is a **second, independent** cause
of the 0/12 vector-route hit rate — and it survives the ASK-014 fix.

---

## The finding

`src/intelligence/search/semantic-search.ts:611-618` builds the candidate scan as:

```sql
SELECT rowid, entity_id, embedding_vector, embedding_blob, embedding_model
FROM brain_semantic_embedding
WHERE project_id = ? AND embedding_model = ? AND vector_dimension = ?
ORDER BY entity_id LIMIT ?          -- ? = VECTOR_SCAN_CAP = 20,000
```

`entity_id` is **`<projectId>:<filePath>:<symbolName>:<line>`**. Checked directly:

```
7baab08fedafaf...:.copilot-tools/M12_MONEY_HANDOFF.md:.copilot-tools/M12_MONEY_HANDOFF.md:1
7baab08fedafaf...:.copilot-tools/M12_MONEY_HANDOFF.md:Before any potentially shared edit:32
```

So `ORDER BY entity_id` sorts the corpus **by file path, alphabetically**. `LIMIT 20000` therefore
takes the first twenty thousand symbols **in lexicographic file-path order** — a contiguous slice of
the filesystem from `.` to somewhere in `t`, not a sample and not a ranking.

The code documents this as *"a deterministic prefix of the embedding table"* and publishes
`scan.capped: true`. That declaration is **true and does not save it**: a deterministic prefix of a
path-sorted table is a biased slice, and the answer it produces is a verdict about `.`–`t` presented
as a verdict about the corpus.

## Measurement (SampleApp, 263,102 symbols, 262,817 embeddings, one model, 4096-dim)

| fact | value |
|---|---:|
| embedding rows sorting **before** `lib/` in `entity_id` order | **64,984** |
| `VECTOR_SCAN_CAP` | **20,000** |
| `lib/` rows in the scan window | **0** |
| **first `lib/` row within a CODE-ONLY ordering** | **20,053** |

**Even after filtering to code, `lib/` is out of reach by 53 rows.** The cap and the path-alphabet
conspire: `.copilot-tools`, `_dev`, `functions`, `database`, `_local` and `integration_test` consume
the entire window.

Corroborated on the delivered answers — every slot of every vector-route answer, by first character
of file path:

| route | slots | from `lib/` | first-char histogram |
|---|---:|---:|---|
| **vector** | **25** | **0** | `.` 16, `_` 5, `R` 2, `C` 1, `F` 1 |
| keyword-fallback (FTS, no window) | 17 | **5** | `d` 8, `l` 5, `f` 3, `.` 1 |

**Not one vector-route result starts with a letter after `l`.** The keyword route, which does not use
the window, returns `lib/` normally. The route split in `QUALITY-REMEASURED.md` §2.1 (vector 0/12,
lexical 2/7) is **this defect**, not a property of the embedding model.

## Why this answers the Lead's question

The Lead asked why the vector route scores 0/12 when 27.3% of vectors are code — expecting either
(a) prose scores higher on cosine, or (b) ranking prefers it. **The answer is neither.** The code is
not *losing* the ranking. It is **absent from the candidate set before any comparison happens**:
`lib/` is 64,984 rows deep, the window is 20,000 deep, and the window is path-sorted.

This also explains the composition exactly:

- vector slots are `.copilot-tools/`, `_dev/`, `.github/`, root `README.md` — **all paths starting
  with `.` or uppercase letters**, i.e. the front of the alphabetical window;
- the vector route never returned `docs/` (which sorts at `d`) either — it returned *root* `.md`
  files, not `docs/*.md`;
- 5 of 42 slots came from `lib/`, and **all 5 came from the lexical route**.

## Consequence for ASK-014

**ASK-014 (query-side code filter) is necessary but NOT sufficient.** Measured: a code-only
`WHERE` clause with the same 20,000 cap still places `lib/` at rank 20,053 — out of reach. A fix
that only filters will report an improvement from dropping prose, and will still never surface the
application source.

The scan must stop being an alphabetical prefix. Options (for the Lead/owner, not applied):

1. **Raise the cap so the window covers the corpus** — 262,817 rows at 4096 dims is ~4.3 GB of
   float32 to score per query; that is the 36 s latency, and it would grow it. Not viable alone.
2. **Order the window by something unbiased** — e.g. `ORDER BY (rowid % N)` or a stable hash, so the
   prefix is a random sample of the corpus rather than the front of the alphabet. Cheap, no schema
   change, and it fixes the bias without raising the cap.
3. **Filter in SQL and let the cap apply after filtering**, so the window is 20,000 *code* rows — but
   per the measurement above, code-only ordering still puts `lib/` at 20,053, so 2 must happen as
   well (or the cap must rise modestly).
4. **Push the ranking into the database** (vector index / ANN). Largest change; correct long-term.

## Reproduction

```bash
source validation/tools/bb_ask/work/ask-env.sh
# rows that sort before lib/
askdb "SELECT COUNT(*) FROM brain_semantic_embedding WHERE project_id='$SAMPLEAPP_ID' AND entity_id < '$SAMPLEAPP_ID:lib/'"
# → 64984
# first lib/ row within a code-only ordering
askdb "WITH code AS (SELECT e.entity_id, ROW_NUMBER() OVER (ORDER BY e.entity_id) rn
  FROM brain_semantic_embedding e JOIN brain_symbol s ON s.id=e.entity_id JOIN brain_file f ON f.id=s.file_id
  WHERE e.project_id='$SAMPLEAPP_ID' AND (f.relative_path LIKE '%.dart' OR f.relative_path LIKE '%.ts'
    OR f.relative_path LIKE '%.tsx' OR f.relative_path LIKE '%.js' OR f.relative_path LIKE '%.py'))
  SELECT MIN(rn) FROM code WHERE entity_id LIKE '$SAMPLEAPP_ID:lib/%'"
# → 20053
```

Round-trip guard: the same run also re-read the corpus before and after the 19 questions with no
change (263,102 symbols / 262,817 embeddings), so this is a stable property of the store, not a
transient.
