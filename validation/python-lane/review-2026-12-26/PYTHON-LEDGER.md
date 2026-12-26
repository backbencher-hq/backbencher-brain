# Python analyzer review — issue ledger (2026-12-26)

Scope: `src/ast/real-python-analyzer.ts`, `src/ast/python-receiver-root-refusal.ts`, the Python paths
of store-side resolution (`src/ast/member-owner-resolution.ts`, `import-resolution.ts`,
`parallel-indexer.ts`, `member-call-name-only-refusal.ts`), Python cross-language bridges
(`src/ast/cross-language-*.ts` route/handler arms), Python fixtures, and `docs/analyzers/python.md`
claims.

Legend: `OPEN` = not fixed; `FIXED` = fixed and re-verified; `WONTFIX` = ruled with a reason;
`DUPLICATE` = same issue as another row.

Review passes (read-only, parallel):
- Pass A — symbol extraction, scopes, bindings (validation/python-lane/review-2026-12-26/PASS-A.md)
- Pass B — relationship emission, resolution claims, cross-language
  (validation/python-lane/review-2026-12-26/PASS-B.md)
- Pass C — store-side pipeline, fixtures/differentials/mutants, docs, grammar/perf
  (validation/python-lane/review-2026-12-26/PASS-C.md)
- Pass D — independent oracle differential (script/m14/oracles/python-truth-diff.ts) over the
  fixture corpus and a held-out Python corpus, plus fixture-gap analysis
  (validation/python-lane/review-2026-12-26/PASS-D.md)

| ID | Area | Issue description | Issue (details, file:line, evidence) | Status | Fix/verification |
|---|---|---|---|---|---|
| PY-R-001 | review | (review in progress — findings added as passes land) | — | OPEN | — |
