# Index integrity measurement harness

The verification backbone for [`../DEFECT-LEDGER.md`](../DEFECT-LEDGER.md). The
ledger's closing rule is that *a fix with no before/after pair is not accepted*;
these three scripts are what produce that pair.

Everything here is **read-only against the index**: `measure.ts` opens
`brain.db` with `readonly: true` **and** `query_only = ON`, and
`searchContent()` (the content-search path it times) opens its own
byte-read-only handle. Measured: the `brain.db` md5 and `-wal` size are identical
before and after a run.

---

## Commands

```bash
# 1. Baseline / candidate measurement — JSON report on stdout.
npx tsx script/index-integrity/measure.ts --out=after.json

#    With the macro-binding fixture (J1–J4) — a second project index.
npx tsx script/index-integrity/measure.ts \
  --fixture=088b203c1e20bc17ed7f915d679822f7d258bc89 --out=after.json

#    Other forms:
npx tsx script/index-integrity/measure.ts --project-id=<id>          # explicit project
npx tsx script/index-integrity/measure.ts --project-path=.           # derive id from a path
npx tsx script/index-integrity/measure.ts --only=integrity,counts    # subset (fast)
npx tsx script/index-integrity/measure.ts --cli-latency              # also time `bb search`

# 2. Diff two reports — the verdict table.
npx tsx script/index-integrity/diff-measure.ts before.json after.json
npx tsx script/index-integrity/diff-measure.ts before.json after.json --changed   # only differences
npx tsx script/index-integrity/diff-measure.ts before.json after.json --json      # machine-readable
npx tsx script/index-integrity/diff-measure.ts --directions                       # the audit table

# 3. Render a report as the human-readable record.
npx tsx script/index-integrity/report-md.ts before.json --out=before.md
```

Default project id: `1d3d57103be91b8f9716d70199fe28a3f39245d9` (`backbencher-brain`).
Data dir: `BB_DATA_DIR` (default `~/.bb`).

Exit codes — `measure.ts`: `0` report produced (even if some sections recorded an
error), `1` no index at that path. `diff-measure.ts`: `0` nothing regressed, `1`
at least one metric **REGRESSED**, `2` usage/read error.

---

## What it emits

Every section is wrapped in try/catch: a section that cannot be read records
`{"error": "..."}` and the run continues, so a partially-written index still
yields a usable baseline. The top-level `complete` / `section_failures` fields say
which sections failed.

| section | ledger ids | metrics |
|---|---|---|
| `counts` | A1, A2 | files, symbols, relationships, imports, embeddings by model+dimension |
| `resolution` | D1–D4, D9 | per-type resolved/unresolved/percent; typescript-only and `src/`-only breakdowns; import **table** vs import **edges** by language |
| `integrity` | D5, D7, D8 | orphan symbols, dangling targets/sources, sourceless edges, duplicate edge groups, self-edges + per-type |
| `cross_language` | C2, C3, I1, I2 | `is_cross_language` count, `bridge_mechanism` distribution, the "would qualify" predicate and its dominant target-name classes |
| `fts` | B1, B2, B3 | row counts of the content FTS table + `_idx`/`_content`/`_docsize`/`_data`/`_meta`, and the latency of the real content search for the fixed term `stampProvenance` |
| `scope` | A1, A2, A3 | symbols from `docs/*/evidence/`, from json+markdown, `SUM(LENGTH(source_text))` by language |
| `semantics` | E1–E9 | docstring coverage, `is_declaration` coverage, vector coverage by symbol kind, duplicate `content_hash` groups, embeddings older than their symbol, `similarity_threshold` distribution |
| `enrichment` | F1–F5 | criticality / frequency / layerFlow distributions, distinct `inferredAt` count |
| `classification` | G1, G5, G6, G7, G12 | `framework_type` distribution, NULL `is_documentation`/`is_config_file`, `is_test_file` counts + sample, markdown fake classes/types |
| `errors` | A4, H1, H2 | `indexing_errors` by phase/language/message, files with `error_report` by language, "bypassing broken node" count |
| `stores` | B4, C4, C5, F7 | the zero-row tables the ledger names (query cache, taint, analysis, annotations), security flows |
| `status` | A5, G7, G10, G11 | the `brain_index_status` row, `performance_stats` runs, recorded bottlenecks, empty `circular_dependencies`/`contract_drift`, `last_embed_outcome.dropped` |
| `complexity` | G2, G3, G4, G8, G9 | complexity histogram, >5000-line symbols, top files by symbol count, files yielding 0 symbols |
| `confidence` | D10 | confidence distribution |
| `names` | D11, D12 | duplicate `qualified_name` groups, names ≤2 chars |
| `macro_fixture` | J1–J4 | (opt-in) `CHECK()` call edges per caller — which header each binds to, at what confidence and evidence class |

### The verdict directions are explicit data, not a guess

`diff-measure.ts` carries a `DIRECTION` table mapping `(section, metric pattern)`
to *which way is IMPROVED*, with a one-line reason per row. Print it with
`--directions`. A metric with no declared direction is reported **UNCHANGED**
(not scored) rather than guessed — an invented direction is an invented
acceptance criterion. Some highlights:

* lower is better — `sourceless_edges`, `duplicate_edge_*`, `self_edges`,
  `symbols_from_evidence_dirs`, `is_*_null` in `classification`, everything in
  `errors`, `edges_bound_to_decoy_h`
* higher is better — `percent_resolved`, `is_cross_language_flagged`,
  `bridge_mechanism_nonnull`, `fts_main_rows`, `docstring*`,
  `class_vector_coverage_percent`, `inferred_at_distinct_count`,
  `edges_bound_to_util_h`

---

## The baseline: `measurements/before.json`

Captured **2026-12-02T03:29Z** against the unfixed index (project
`1d3d5710…`, 9,830,608,896-byte `brain.db`, 8,213 files / 566,491 symbols /
1,577,443 edges). `complete: true`, no section failures. Rendered for reading as
[`measurements/before.md`](measurements/before.md).

It reproduces the ledger's figures, which is what makes it a trustworthy
baseline rather than just a snapshot:

| ledger claim | baseline value |
|---|---|
| D4 calls 45.4% global unresolved | 45.44% |
| D4 TS 57.0% resolved / `src/` 65.7% | 57.02% / 65.83% |
| D2 imports 82.3% unresolved, 0 resolved | 82.33% unresolved, 0 resolved |
| D1 31,824 TS import rows, 0 TS `imports` edges | 31,824 rows, 0 edges |
| D5 241,786 sourceless edges | 241,786 (15.33%) |
| D7 405,102 duplicate groups | 445,235 (key definition differs — see note) |
| D8 2,488 self-edges incl. 672 `contains` | 2,488 / 672 |
| C2/C3 cross-language 0 of 1.58M, bridge NULL | 0 / all NULL |
| I2 52,023 edges would qualify | 52,023 (`join` 12,581 dominates) |
| B1 FTS table + all shadow tables 0 rows | 0 / 0 / 0 / 0 |
| A2 196,443 evidence / 426,120 json+md | 196,443 / 426,120 |
| A3 44.9 MB JSON vs 22.0 MB TS | 44,937,900 / 21,990,346 |
| E1/E2 89 docstrings, 2 `is_declaration` | 89 / 2 |
| E6 6,141 dup `content_hash` groups | 7,056 (live store grew) |
| F1 1,335,657 edges share one `inferredAt` | distinct count **1** |
| G1 3,184 fake classes + 8,764 fake types | 3,184 / 8,764 |
| G6 `is_documentation`/`is_config_file` NULL on all 8,213 | 8,213 / 8,213 |
| A4 64 parse errors, 100% JSON | 64, all `phase: parse`, all `json` |
| H1 24 files "bypassing broken node", 133 error_report files | 24 / 133 |
| D12 30,727 names ≤2 chars | 30,727 |
| G8 55 symbols >5,000 lines (max 18,725) | 55 (max 18,724 — off by one on the line base) |

### Two measurement notes (recorded, not hidden)

1. **D7's duplicate count depends on the key's NULL handling.** SQLite groups
   NULLs together, so all sourceless edges sharing `(NULL target, type, line)`
   collapse into giant pseudo-groups. The report emits **both**: the
   NULL-inclusive key (`duplicate_edge_redundant_rows` = 693,783) and the
   NULL-excluded one that measures real redundancy
   (`duplicate_edge_redundant_rows_sourced_only` = **502,257**). The ledger's
   405,102 sits below both because it was measured at a different commit.
2. **The macro fixture was re-indexed by another agent mid-capture.** The
   `macro_fixture` section was read at ~03:30Z and already shows the *fixed*
   binding (`a.c` → `util.h` at 0.95 `structural`/`include-graph`, `d.c` →
   `decoy.h`, only `b.cpp` still `name-only` at 0.5). That is why
   `edges_bound_to_decoy_h` is **1**, not the ledger's J1 count of 3. The main
   project index was unchanged across the capture window (all counts verified
   identical before and after), so every other section is a true pre-fix
   baseline. **The macro fixture baseline must be re-captured against an unfixed
   fixture** before J1–J4 can be diffed; do not treat the number above as the
   J1 "before".
