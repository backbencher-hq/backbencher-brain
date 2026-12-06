# py-r3 — the four-lane final round, python lane

## Population

Whole admitted population, `index=no` (the declared arm):
`parsed=11489/11489 admitted=11489 exts=py,pyi,pyw index=no`, **0 parse failures, 0 degraded**.

Command (IDENTICAL for both runs):

```
BB_CORPUS_ROOT=<corpus-root>/bb_tests/repositories BB_DUMP_LIMIT=2000000 \
  npx tsx script/m14/incoming-gate.ts python 'py,pyi,pyw' 0 --dump > whole-pop-run<N>.log 2> whole-pop-run<N>.err
```

## The run-twice rule

`whole-pop-run1.log` and `whole-pop-run2.log` are **byte-identical** (`cmp` clean, 129,255,784 B each).
Both report `parse failures: 0   degraded (regex fallback): 0`. Every number below was re-derived from
run 2 by the same instrument and compared byte-for-byte with run 1 (`wall-split-run{1,2}.json`,
`owner-decline-run{1,2}.log` — both `cmp` clean).

## The raw dumps are NOT committed

Each run log is 124 MB because it carries one `DUMP` line per non-resolved edge (750,160 rows). They are
regenerable from the command above and are excluded from git by this file's sibling `.gitignore` rule.
**Every committed artefact is a DERIVED census** that names the log it was derived from — the logs are
reproducible, the derivations are the evidence.

## Files

| file | what it is |
| --- | --- |
| `wall-split-run1.txt` / `.json` (and run2) | `script/m14/py-wall-split.ts` — the gate's own wall partition, and the three-term defect control |
| `owner-decline-run1.log` / `.json` (and run2) | `script/m14/py-owner-decline.ts` — why the owner channel declines, by mechanism, evidence class, and what the name model would have said |
| `nomember-probe-run1.txt` | `script/m14/py-owner-nomember-probe.py` — does the declined member exist in the SOURCE, and in what shape |
| `ancestor-boundary-run1.txt` | `script/m14/py-owner-ancestor-boundary.py` — is the `noMember` decline the ancestor walk leaving the project |
| `whole-pop-run1.err` / `run2.err` | the gate's stderr: the owner channel's own totals, progress, and the population |
