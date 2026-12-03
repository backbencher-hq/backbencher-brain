# WAVE 2 — plan, ownership contract, and decisions

Owner decisions taken 2026-12-03, recorded here because a brief that lives only in a chat
message is lost when a turn dies (which has happened repeatedly on the throttled model pool).

## The two decisions

1. **Remove `local-word-vectors-v3` entirely.** It covers 367 of 214,235 symbols (0.17%), it
   answers anyway when the provider times out, and the code already has a `keywordFallback()`
   reached from 8 call sites that would query the FTS index covering 214,122 symbols (99.9%).
   Removing it REPLACES a bad fallback with a far better one that already exists.
   Consequence: the CLI/product must expose three honest states — semantic / keyword-only /
   no-key. "No key" is a supported mode, not an error.

2. **Cross-language: go as deep as possible, as many language pairs as possible, proven on
   REAL repositories, and remove the fake bindings.** Cross-language is the product's only
   genuinely differentiated pitch. Currently `is_cross_language=1` on 2 of 776,577 edges, and
   the "conflicting" population is dominated by fake bindings (`cat`→TS, `Number`→markdown).

## POLICY CHANGE IN FORCE THIS WAVE

**Teammates do the work, verify it themselves, and commit it. The lead does NOT do lane work.**

The lead's job this wave is exactly three things:
1. own `src/ast/parallel-indexer.ts` (the shared hot file — see the rule below),
2. keep teammates alive and unblocked,
3. run the final gates and the independent post-wave verification.

## THE ONE HARD RULE: `src/ast/parallel-indexer.ts` is LEAD-ONLY

11,865 lines, and it contains all 31 resolver `UPDATE` statements that every lane depends on.
No teammate may edit it. If a lane needs a change there, it **messages the lead with the exact
statement and the measurement that justifies it**, and the lead makes the edit. This is also
why the fake-binding fix — the single most important cross-language work — is the lead's, not
a lane's.

## File ownership (disjoint by construction)

| agent | owns (write) | must not touch |
|---|---|---|
| **lead** | `src/ast/parallel-indexer.ts` | every lane file |
| **sem-remove** | `src/brain/semantic/*`, `src/intelligence/search/semantic-search.ts`, `src/setup/doctor.ts`, `src/intelligence/health/health-provider.ts` | `src/brain/schema-ddl.ts`, analyzer files |
| **xl-bridges** | `src/ast/cross-language-evidence.ts` | `cross-language-symbol-discovery.ts`, mappers |
| **xl-validate** | `validation/cross-language/**` (new), read-only elsewhere | any `src/` write |
| **enrich** | `src/brain/brain-relationship-enrichment.ts`, `src/lsp/enrichment.ts` | `parallel-indexer.ts` |
| **json-eof** | `src/ast/real-json-analyzer.ts`, `src/ast/pool-worker.ts` | other analyzers |
| **symbol-cols** | individual `src/ast/real-*-analyzer.ts` EXCEPT json/bash/markdown | `pool-worker.ts`, `parallel-indexer.ts` |
| **cli-ux** | `src/cli/index-progress.ts`, `src/cli/index.ts`, `src/cli/terminal-style.ts` | `parallel-indexer.ts` |
| **tables** | `src/brain/schema-ddl.ts`, `src/brain/database.ts`, `src/ast/taint-*.ts`, analysis writers | `src/brain/semantic/*` |

`pool-worker.ts` is owned by **json-eof** alone because two lanes wanted it.
`src/brain/schema-ddl.ts` is owned by **tables** alone because two lanes wanted it.

## The lanes, with their done-condition

Every lane's done-condition is the same shape: **before number, after number, measured
through the built CLI, committed with explicit paths.** A fix without a number is rejected.
"Data changed" is not "label changed". A gate never seen to fail does not exist.

### L1 — lead: fake-binding rejection + cross-language orchestration
- **Defect**: a bash `cat`/`tail`/`dirname` binds to a TypeScript symbol; markdown's literal
  `Number` binds to TS `Number`. Measured: 74 bash→TS and 266 TS→markdown fake calls.
- **Done when**: a bash builtin never binds to a TS symbol, and `bb_cross_language` on a hub
  returns real seams, not string collisions. Before/after counts of each fake class.

### L2 — sem-remove: delete the 50-dim local space
- **Defect**: 0.17% coverage answering as if semantic; measured provider latency
  425/4304/700 ms against a 2000 ms ceiling.
- **Done when**: `local-word-vectors-v3` is unreachable, all 8 fallback sites route to
  `keywordFallback`, doctor says "keyword-only (no key)" explicitly, and no code path can
  return a local-space ranking. Before/after: a timed-out query returns FTS results over
  214k symbols instead of 367.

### L3 — xl-bridges: implement the four declared-but-absent bridges
- **Defect**: six mechanisms declared, **two implemented** (`import-path`, `include-chain`).
  `ffi`, `subprocess`, `http-contract`, `generated-code` have no marking call site.
- **Done when**: each of the four has a real detector with a fixture and a measured count on
  a real polyglot repo. Each bridge gets its own before/after.

### L4 — xl-validate: the polyglot proving ground
- **Defect**: this repository is 95% TS/JS/MD/JSON, so cross-language cannot be validated on
  it. No harness exists.
- **Done when**: `bettercap` (Go+JS), `aspnetcore` (C#+F#+TS+JS) and `Android` (Kotlin+Java+C++)
  are indexed, and per-bridge precision/recall is measured against a hand-checked sample.
  This lane produces the number that decides whether the product has a pitch.

### L5 — enrich: the "why" (pattern is 0.3%)
- **Defect**: `layerFlow` 68.3% ok, `role` 48.4%, `criticality`/`frequency` 17.6%,
  **`pattern` 0.3%** — effectively dead. Of 238,131 fully-bound edges only 41.1% carry a role.
- **Done when**: `pattern` is non-trivial with a measured distribution, and enrichment coverage
  on bound edges is reported per field. This is the differentiation axis.

### L6 — json-eof: 60 parse timeouts
- **Defect**: 60 JSON files time out, **58 are absent from the index entirely**; this is why
  `status=partial`. All under 534 KB.
- **Done when**: those files parse (or the refusal is declared and bounded), and
  `status` reaches `complete` legitimately. Before/after: 58 missing → 0.

### L7 — symbol-cols: the empty columns
- **Defect**: `is_override`/`is_getter`/`is_setter`/`api_contract_path` **0%**,
  `super_types` **12**, `is_declaration` **2**, `docstring` **89**, `generic_parameters` **104**.
- **Done when**: each column is either populated with a measured rate or documented as
  deliberately unpopulated with the reason. Start with `super_types` and `is_declaration`
  because the graph logic depends on them.

### L8 — cli-ux: the index UI
- **Defect**: ETA covers only the parse phase, so it reports `0s` / `finishing` while
  relationships/enrichment/gravity/taint/embeddings still run (22m19s total, most of it after
  the progress bar hits 100%). No closing summary of what was built.
- **Done when**: progress covers all 10 phases with a truthful ETA and a closing summary
  (files, symbols, relationships, languages, time per phase), and an empty project prints
  "nothing to index" rather than a zero progress bar.

### L9 — tables: the five empty tables
- **Defect**: `brain_analysis_finding`, `brain_analysis_occurrence`, `brain_analysis_run`,
  `brain_query_cache`, `brain_taint_flow` all 0 rows.
- **Done when**: each table is either written by a real producer (with a measured row count)
  or removed from the schema. A table that lies is worse than no table.

## Anti-collision rules

1. `git add <explicit paths>` — never `git add -A` (a lane once swallowed another's commits).
2. `git commit -F file` — backticks in `-m` get shell-expanded.
3. No agent-attribution footers (AGENTS.md).
4. Only the **lead** builds `dist/`, announced, in a verified-quiet window. A stale dist has
   already produced one false "fix does not work" result.
5. Never destructive git: no checkout/restore/reset/clean — other lanes are writing.
6. Every lane commits incrementally. Work held only in an agent's head is lost; committed
   work survives. Deaths are expected and are not a reason to stop.

## The decision this wave feeds

If L3+L4 prove genuine cross-language edges on real polyglot repos, the product has its pitch
and the owner continues. If they cannot, that is the answer to "should I keep working on
backbencher" — learned in weeks rather than years. Either way the index and tools become
honest, which is worth releasing on its own.
