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
