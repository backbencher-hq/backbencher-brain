# Baseline pin for the 0.2.4-vs-HEAD differential

The checkout has a CONCURRENT writer (another agent editing src/ for Fix 1a at 17:24).
So the "after" side is pinned to an explicit, reproducible state rather than "whatever is on disk".

| side | what it is | how it is pinned |
|---|---|---|
| before | v0.2.4 (released) | git tag `v0.2.4` = `3f5b670ec`; `.cmp/v024` verified byte-exact (17570/17570, 0 mismatches) |
| after | HEAD **commit `f0f02cbfb`** | the `dist/` used by `bin/bb` was built at **17:06:47** from that commit, BEFORE the concurrent 17:24 edit |

**Proof the concurrent Fix-1a is NOT in any reported number:**
`grep -l "WITHDRAWAL_POLICY_PREFIX\|withdrawn-unproven-receiver" dist/*.js` -> no hits.
Commit `f0f02cbfb` is docs-only on top of `c43e48e71`; no src/ change is in the measured build.

Re-running this differential later MUST re-pin: if `dist/` is rebuilt while src/ is dirty, the
"after" side silently becomes "HEAD + someone's in-progress work".
