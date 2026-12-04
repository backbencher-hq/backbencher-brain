# WAVE4 — QUERY TOOLS: do the four query tools answer honestly?

Standing reviewer lane (task-33). Measured 2026-12-03 on branch `main` at HEAD `940d49824`.
Working tree: `/home/ishaq2321/mcp/backbencher-brain`.

Scope: **the ANSWER four query tools return** — `bb_ask`, `bb_search`, `bb_patterns`,
`bb_security`. Not the health instrument (task-31 owns that) and not their wrappers.

The campaign's named defect class — *"one field being read as the answer to two questions"* —
in a query tool takes four shapes, and each row below is one of them:

1. a `total`/`totalMatches` that is really the **page length**;
2. a result list with no declared bound while a cap was silently applied;
3. a `truncated:false` beside a `total` that proves the set **was** cut;
4. a lexical fallback presented without a declaration that the semantic route failed.

## Method

- **DB read-only, always.** `sqlite3.connect('file:/home/ishaq2321/.bb/projects/1d3d57103be91b8f9716d70199fe28a3f39245d9/brain.db?mode=ro', uri=True)`, `project_id = 1d3d57103be91b8f9716d70199fe28a3f39245d9`.
  The 6.5 GB file was **never copied** (a copy silently fails on this host's 5.9 GB free).
- `unset TMPDIR SQLITE_TMPDIR` before every command. **No `bb index` was run.**
- **Quiet window** confirmed before every measurement:
  `ps -eo args | grep -E 'bin/bb (index|tool)' | grep -v grep | wc -l` = **0**.
- **Every aggregate run TWICE**; the two runs are byte-identical and both are cited.
- **Envelope discipline.** Every probe reads the tool's `{summary, data}` envelope at
  `data.<key>`, never the top level. Reading `parsed.callers` for `parsed.data.callers`
  is the m59 bug; it is not repeated here.
- Ground truth is derived **independently from the store**, by direct SQL with the same
  predicate the tool itself documents — never by re-reading the tool's own output.
- No file under `script/` or `src/` was modified. Write scope: this file only.

## Ground truth at measurement time

Queried read-only, twice, identical both runs:

```
files             7,346      symbols  215,525        relationships  783,725
imports          33,047      of which  9,074 carry resolved_symbol_id
brain_symbol_content_fts 215,525                       brain_taint_flow       0
brain_relationship WHERE is_cross_language=1        2
symbols named `main` (COLLATE NOCASE, line_start>0)  1,898  in 1,893 distinct files
```

---

| id | defect | evidence (tool call + response field + measured mismatch) | status | request |
|---|---|---|---|---|
| Q-T1 | **`bb_ask`'s exact-name route publishes `totalMatches` as the PAGE LENGTH, with `truncated:false`, so a capped page is presented as the complete match set.** The field's own contract (`src/intelligence/search/quick-answer.ts:48-52`) defines `totalMatches` as *"How many matches exist versus how many this answer shows… a declared unknown, never a fabricated total."* On the exact-name route it is set to `sources.length` — the number of rows this answer happens to contain — and `truncated` is hardcoded `false`. Because `sources.length` is bounded by the caller's `limit`, the field tracks the **limit**, not the population: the same name reports 1, 2, 5, 17 and 50 "total matches" as `limit` changes, on a store where 1,898 symbols carry that name. | **Tool call** `bb tool bb_ask --args '{"query":"main","limit":50}'` → `[bounds: returned=50, totalMatches=50, truncated=false]`; `limit=2` → `[bounds: returned=2, totalMatches=2, truncated=false]`; `limit=1` → `[bounds: returned=1, totalMatches=1, truncated=false]`; `limit=17` → `totalMatches=17`. **Response field** `bounds.totalMatches`. **Store holds** `SELECT COUNT(*) FROM brain_symbol WHERE project_id=? AND name=? COLLATE NOCASE AND COALESCE(line_start,0)>0` = **1,898** across **1,893 distinct files**. **Measured mismatch:** at `limit=50` the answer asserts 50 matches exist while **1,848 matching symbols are omitted**, and `truncated:false` tells the reader the opposite of the truth. **Exact code:** `src/intelligence/search/quick-answer.ts:785` — `bounds: boundsWith(sources.length, sources.length, false)` (the second argument is the total; it is the returned page). The page is cut at `src/intelligence/search/quick-answer.ts:640` — `.slice(0, Math.max(0, limit - 1))` (reachable from `:628-629`, the `limit === 1` arm) — so `sources` is structurally a page, then published as a total. **Contrast control that proves the defect is a choice, not a constraint:** on the aggregate route the same field is correctly `null` and renders `totalMatches=unknown` (`quick-answer.ts:581` → `boundsWith(0, null, false)`; its SIBLING aggregate at `:602` is `boundsWith(0, 0, false)` and is the shape NOT to copy; rendered at `src/mcp/tools/bb_ask/handler.ts:84`), so this tool already knows how to declare an unknown total — it simply does not on the exact-name route. **Hostile consequence:** the query `main` is the ordinary entry point an agent uses to find a definition; it is answered with a confident, `truncated:false`, exact-identity claim of 50 total when 1,898 exist, and nothing in the payload marks the truncation. | **REAL** | Make the exact-name route declare the real total or declare the bound: either count the rows matching the exact-name predicate and set `totalMatches` to that count with `truncated = returned < total`, or set `totalMatches: null` (the declared-unknown the aggregate route already uses) and add a limitation naming that only the first `limit` of the name's holders are shown. Do NOT leave `sources.length` in the total slot. Edit together: `src/intelligence/search/quick-answer.ts:750-790`, `docs/tools/bb_ask.md`, `docs/BB_ASK.md`, and `script/m13/verify-ask-honesty.ts` (the gate must go RED on the current `limit=50`/1,898 shape before the fix and GREEN after). |
| Q-T2 | **`bb_search`'s `content` mode reports `truncated:false` in the same payload whose own `total` proves the set was cut — the SAME tool's `symbols` mode reports the same situation correctly, so the field means two different things in two modes of one tool.** In `symbols` mode `truncated` answers *"is this page the whole set?"*; in `content` mode it answers *"did the scan reach its internal cap?"* — a different question. A content answer that returns 3 rows out of 399 therefore carries `total: 399, returned: 3, truncated: false`, which a reader has no way to distinguish from "the complete answer is these 3 rows". | **Tool call** `bb tool bb_search --args '{"mode":"content","query":"get","limit":3}'` → `{ "total": 399, "returned": 3, "truncated": false }` (both runs identical; `{"mode":"content","query":"relationship resolution","limit":3}` → `total: 15364, returned: 3, truncated: false`). **Response field** `truncated`. **Measured mismatch:** `399 - 3 = 396` matches are omitted while `truncated` says `false`. **Same tool, same shape, correct answer:** `bb tool bb_search --args '{"mode":"symbols","query":"get","limit":3}'` → `[match-set] searchMode=symbols totalMatches=2701 returned=3 truncated=true truncationReason=noise-filter`, i.e. `symbols` mode sets `truncated` exactly as the reader expects from `returned < total`. **Exact code:** `src/intelligence/search/content-search.ts:364` — `truncated: matched.truncated` — where `matched.truncated` is populated only when an internal cap fires (`:1006` `const truncated = scored.length > TERMS_FALLBACK_CAP`, `:447`, `:472`, `:497`, `:529`) and is otherwise `false`; on the phrase route it is hardcoded at `:965` — `if (matched.length > 0) return { rows: matched, mode: "phrase", truncated: false }`. The handler then forwards it verbatim at `src/mcp/tools/bb_search/handler.ts:206` — `truncated: results.truncated ?? false` — next to `total` (`handler.ts:196-200`), so the contradiction is emitted in one object. Compare the `symbols` branch that does it right: `src/mcp/tools/bb_search/handler.ts:333` — `truncated: pageLimit === null ? false : pageOffset + page.length < totalMatches`. | **REAL** | In `content` mode, compute `truncated` from the page boundary the same way `symbols` mode does — `truncated = offset + returned < total` — and keep the scan-cap fact in its own field (or `truncationReason: "scan-cap"`), so `total`/`returned`/`truncated` cannot disagree inside one payload. Edit together: `src/intelligence/search/content-search.ts:355-365`, `src/mcp/tools/bb_search/handler.ts:190-215`, `docs/tools/bb_search.md`, and `script/m13/verify-search-honesty.ts` — the gate must assert `truncated === (returned < total)` on every content answer and go RED on the current 399/3/false shape. |
| Q-T3 | **When the embedding provider times out, `bb_ask`'s lexical fallback returns rows AND declares `totalMatches=0` in the same payload — an impossible pair, with `truncated:false`.** The timeout arm builds its retrieval facts from `emptyScan()` (which reports `rankedCandidates: 0`), then hands those facts to `keywordFallback`, which returns real lexical rows whose count is non-zero. The bounds are then computed from the **empty scan's** `rankedCandidates`, not from the rows actually returned, so the answer says three rows were returned from a match set of zero. | **Tool call** `BB_EMBEDDING_TIMEOUT_MS=1 bb tool bb_ask --args '{"query":"relationship resolution","limit":3}'` → `[bounds: returned=3, totalMatches=0, truncated=false]` (identical on both runs). **Response field** `bounds.totalMatches`. **Measured mismatch:** `returned=3` and `totalMatches=0` cannot both be true; `truncated=false` asserts nothing was cut. **Same call, vector path (control):** `BB_EMBEDDING_TIMEOUT_MS=60000 bb tool bb_ask --args '{"query":"relationship resolution","limit":3}'` → `[bounds: returned=3, totalMatches=103, truncated=true, truncationReason=scan cap 20000 reached…]` — so the population is 103 and the timeout path reports 0. **Exact code:** the timeout arm at `src/intelligence/search/semantic-search.ts:345-348` sets `embeddingBound = { waitCeilingMs, timedOut: true, fellBackTo: "keyword-fallback" }` and calls `keywordFallback(… , { comparison: …, scan: emptyScan(), … })` at `:346-348`; `emptyScan()` (`:588-590`) returns `{ cap: VECTOR_SCAN_CAP, scannedRows: 0, filteredRows: 0, rankedCandidates: 0, capped: false }`; the fallback result then reports `truncated: facts.scan.capped` (`:731`), and the vector arm is the one that populates `rankedCandidates` (`:507`, `rankedCandidates: aboveThreshold.length`) — the timeout arm returns before it, so the zero survives; `src/intelligence/search/quick-answer.ts:929` builds the bounds — `bounds: boundsWith(sources.length, retrieval.rankedCandidates ?? null, truncated, truncationReason)` — and the truncation flag at `:921` is `retrieval.scanCapped === true \|\| (retrieval.rankedCandidates ?? 0) > sources.length`, i.e. `0 > 3` = `false`. So a real `content.totalMatches` (the fallback's own match set) is computed by `content-search.ts:361` and then **discarded** by the fallback wrapper, which substitutes the empty scan's zero. | **REAL** | Carry the lexical route's real `totalMatches` through `keywordFallback` into `bounds.totalMatches` (it already exists — `content-search.ts:361` sets `totalMatches: matched.rows.length`), and derive `truncated` from `returned < totalMatches` on this arm exactly as the vector arm does. At minimum, never emit `totalMatches=0` beside `returned>0`: that pair is self-contradictory and must be impossible by construction. Edit together: `src/intelligence/search/semantic-search.ts:691-759` and `:337-352`, `src/intelligence/search/quick-answer.ts:916-931`, `docs/tools/bb_ask.md`, and `script/m13/verify-ask-honesty.ts` — the gate must assert `totalMatches >= returned` on every route and go RED on the current timeout shape. |
| Q-T4 | **`bb_search` `symbols` mode — MEASURED SOUND on every bounds field.** This is the standard the two REAL rows above fall short of, and it is recorded so the fix budget does not go here: on a query with 2,701 matches it states `totalMatches=2701`, `returned=3`, `truncated=true`, names WHY (`truncationReason=noise-filter`) and reports `staleCount`, so the page can never be read as the whole set. The gate value (`returned < totalMatches` ⇒ `truncated=true`) holds on every probe run. | **Tool call** `bb tool bb_search --args '{"mode":"symbols","query":"get","limit":3}'` → `[match-set] searchMode=symbols totalMatches=2701 returned=3 truncated=true staleCount=0 truncationReason=noise-filter`; `limit=100` → `totalMatches=2701 returned=100 truncated=true` (total invariant across limits, only the page moves). **Exact code:** `src/mcp/tools/bb_search/handler.ts:325-335`. | MEASURED-SOUND | — |
| Q-T5 | **`bb_patterns` orphan confidence — MEASURED SOUND (derived, not a constant), and the apparent "everything is 70%" is explained by the population rather than by a placeholder.** All 500 returned orphans report `(70%)`, which looks like a hardcoded label; it is not. The value is computed per finding (`src/intelligence/patterns/orphans.ts:1129-1133`) as `0.5 + (nameAmbiguous ? -0.15 : +0.15) + (fileReferenced ? -0.05 : +0.05)`, clamped to `[0.30, 0.70]`. An orphan is by definition a symbol with no inbound binding edge, so `fileReferenced` is false for the whole returned set, and a name unique in scope scores `0.5 + 0.15 + 0.05 = 0.70` — the ceiling. The band narrows to 0.40/0.30 for ambiguous names, and `:1005-1011` builds file findings on a separate `[0.30, 0.55]` band. So the number is a function of measured inputs; the corpus just happens to supply the ceiling inputs for the top 500. | **Tool call** `bb tool bb_patterns --args '{"scope":"orphaned","limit":500}'` → 500 findings, all `(70%)`; `limit=200` → 200 findings, all `(70%)`; `scope=all limit=100` → `90%`×98, `70%`×1, `60%`×1, i.e. the file band and the symbol band both appear and differ, which a constant could not do. **Exact code:** `src/intelligence/patterns/orphans.ts:1129-1133` (symbol band) and `:1005-1011` (file band). | MEASURED-SOUND | — |
| Q-T6 | **`bb_security`'s default read now DOES disclose that its data-flow input is empty — the L11 defect is settled and this row records that the disclosure holds on the plain read, not only on `recordRun`.** This is recorded as a control, not refiled: L11 was the finding that the `[scan: … taint flow(s) indexed → … lead(s)]` line existed only on the `recordRun` branch. On the current build the default read prints the coverage fact, so a reader of the 60 lexical leads is told the data-flow half produced nothing. | **Tool call** `bb tool bb_security --args '{}'` → line 1 `⚠️  LEXICAL TOKEN CO-OCCURRENCE — NOT DATA FLOW; NOT A VULNERABILITY FINDING`, line 5 `[data-flow input: EMPTY — brain_taint_flow holds 0 rows, so the data-flow half of this tool has no input and produced nothing. The leads below are the ENTIRE output here; none came from data flow. Re-run the derived phases (bb_index mode=post) to derive them.]`, line 6 `security leads: 60 stored lead(s)`, footer `[leads: showing 50 of 60; offset 0; page size 50; tier=leads; more available]`. **Store truth:** `SELECT COUNT(*) FROM brain_taint_flow` = **0**, `brain_security_flow` = **60**, matching the tool's own 60. | MEASURED-SOUND (L11 holds) | — |

---

## Verdict census

| status | count | ids |
|---|---|---|
| **REAL** | **3** | Q-T1, Q-T2, Q-T3 |
| MEASURED-SOUND | 3 | Q-T4, Q-T5, Q-T6 |
| REFUTED | 0 | — |
| NOTE | 0 | — |

**Six rows, not a padded list.** Three REAL and three MEASURED-SOUND: every MEASURED-SOUND
row is a field that one of the REAL shapes could have been blamed for, and the measurement
cleared it. No NOTE rows were filed.

### What the three REAL rows have in common — and it is one bug, not three

All three publish a **bound** that is computed from a different population than the one the
answer actually shows:

| row | field | computed from | should be computed from |
|---|---|---|---|
| Q-T1 | `bb_ask` `bounds.totalMatches` | `sources.length` (the page) | the exact-name match count |
| Q-T2 | `bb_search` content `truncated` | internal scan cap only | `offset + returned < total` |
| Q-T3 | `bb_ask` `bounds.totalMatches` (timeout arm) | `emptyScan().rankedCandidates` = 0 | the lexical route's real total |

Each is individually small and each is individually reproducible with a one-line call. What
makes them the campaign's named defect class is that in every case **a second, correct value
already exists in the same call path** — the real match count, the real `total`, the real
`totalMatches` — and is discarded in favour of a number that answers a different question.
The fix is therefore not new machinery in any of the three; it is routing the value that is
already computed into the field that claims to publish it.

### Reproduce exactly

```bash
unset TMPDIR SQLITE_TMPDIR
ps -eo args | grep -E 'bin/bb (index|tool)' | grep -v grep | wc -l   # must be 0

# Q-T1 — exact-name total is the page length (1,898 holders in the store)
node bin/bb tool bb_ask --args '{"query":"main","limit":50}'    # totalMatches=50
node bin/bb tool bb_ask --args '{"query":"main","limit":2}'     # totalMatches=2

# Q-T2 — content truncated:false beside its own total
node bin/bb tool bb_search --args '{"mode":"content","query":"get","limit":3}'   # 399 / 3 / false
node bin/bb tool bb_search --args '{"mode":"symbols","query":"get","limit":3}'   # 2701 / 3 / true

# Q-T3 — timeout arm returns rows and declares a zero match set
BB_EMBEDDING_TIMEOUT_MS=1     node bin/bb tool bb_ask --args '{"query":"relationship resolution","limit":3}'
BB_EMBEDDING_TIMEOUT_MS=60000 node bin/bb tool bb_ask --args '{"query":"relationship resolution","limit":3}'
```
