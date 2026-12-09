# fixture-real — the 21 SampleApp files that produced the 42 audited leads

These are verbatim copies of the real corpus files that emitted every lead in
`work/raw/leads-census.json`, taken so the SEC-003..008 fixes can be re-measured
WITHOUT reindexing SampleApp (SYS-014: it is a live project another session is
editing, and a reindex would make the before/after incomparable).

Corpus identity at copy time: <corpus-root>/SampleApp, projectId
7baab08fedaf7aa67a927f3908243a282e890c15, 5,718 files / 262,997 symbols /
980,903 relationships, index `partial`.

3,242 files sit in a "leads"-tier language that produced no leads; this fixture
holds only the 21 files that DID produce leads, so it measures PRECISION change,
not recall. Recall is measured on the live index.

## How to re-derive the fixture (needed to reproduce any census figure)

The fixture's index is NOT committed (no lane tracks a generated `bbdata`). To
reproduce `42 -> 9` or re-run any probe that reads stored rows:

```bash
export BB_DATA_DIR=$PWD/validation/tools/bb_security/work/bbdata-sec006
mkdir -p "$BB_DATA_DIR"
npx tsx src/cli/index.ts index $PWD/validation/tools/bb_security/work/fixture-real --force
BB_NO_AUTO_REFRESH=1 npx tsx src/cli/index.ts tool bb_security \
  --dir $PWD/validation/tools/bb_security/work/fixture-real --args '{"limit":200}'
```

Getting the fixture project's id (needed by `dump-leads.ts` and the probes):

```bash
BB_DATA_DIR=... npx tsx src/cli/index.ts projects    # prints the short id
ls "$BB_DATA_DIR/projects/"                          # the full id is the directory name
```

**The index is ~19 MB and is regenerated, not preserved.** A census figure in the
ledger is only comparable to another figure derived from a freshly indexed copy
of these same 21 files (SYS-014: SampleApp itself is LIVE and must not be
reindexed for a measurement).
