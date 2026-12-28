# Python lane — remaining work at park (2026-12-28)

All committed work is in `main` at `e4bdcea8b` (merge of `python-review-2026-12-26`):
- `PYTHON-LEDGER.md`: 0 OPEN, 53 FIXED, 11 `PY-R3-*` rows.
- `XL-CONTRACT-REVIEW.md`: full two-plane bridge review + round-3 closures + reconciliation.
- The single stash of this lane (`py-core pending`) was verified subsumed by committed work and dropped.

## Parked items (open, for the next round)

1. **Re-run the new extractor against the legacy routes fixture.** With
   `BB_XL_RETIRE_SYNTHETIC=1`, `validation/cross-language-fixtures/routes/verify.mts` is
   7/24 because the new extractor lacks mounted routers, `router.route().get()` chains and
   Express middleware. Close those shapes, then the legacy synthetic writer can be retired
   by default (flip condition recorded in XL-CONTRACT-REVIEW.md § Reconciliation).
2. **RV-B-1 link-based check.** `script/xl/verify-rvb1-3-bridges.mts` asserts a bridge row's
   SITE line; a link has no line. Give the gate a link-based equivalent so the legacy row
   can be removed.
3. **Finding 6 (open, ruled WONTFIX):** same-family `import-path` facts are counted in
   cluster coverage; keep unless the coverage definition changes.
4. **Read surfaces:** `src/brain/bridge-links.ts` (project-scoped, unwired) vs main's
   `src/lsp/bridge_facts.ts` (symbol-scoped, wired into hover + `bb_cross_language`). Decide
   whether to wire the project-scoped one or fold its filters in.
5. **Cross-language Python limits (documented):** `PyInit_*` / pybind11, Cython `.pyx`/`.pxd`
   (unindexed language), `sh -c 'python x.py'`, bare `python script.py` without a path literal
   are still unpaired.
6. **Whole-population resolution re-measure** (1.33M-edge instrument) after rounds 2–3 —
   needs the corpus root which was not present on this worktree.
7. **R2 carry-overs already in ledger as WONTFIX/documented:** plain instance-attribute
   receiver typing (pinned `meta.owner: null`), intermediate receiver `uses` (pinned),
   Python→Python http-contract (same-family invariant), `@overload`-adjacent multiplicity
   extends rows (PY-R-003/007 fixed for the local-namesake case).
