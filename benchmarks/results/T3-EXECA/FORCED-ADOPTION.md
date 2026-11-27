# Forced adoption — does bb help when it is actually used?

**The question this answers.** The five-arm benchmark could not answer it, because arm C
made zero bb calls in 10 of 13 cells: a treatment nobody receives cannot be measured. So
this experiment forces the treatment and holds everything else fixed.

**Method.** Same task, same model, same harness, same profile, same workspace. The only
change is `--prompt-override`, which replaces the prompt text and is recorded with its
digest so the run is reproducible. The override mandates three calls, in order, before
any file is read:

1. `bb_search` on the symbol named in the change,
2. `bb_impact` on that symbol,
3. `bb_analyze` (mode `callers`) on that symbol.

**Status: the treatment can be forced reliably; the effect on score is suggestive, not
established.** Two cells are in. More are running.

## 1. The treatment can be forced — reliably

Every forced run made **exactly the three mandated calls, in order**:

| wave | bb calls | which tools |
|---|---|---|
| FORCED1 (`708fed7`) | 3 | `bb_search`, `bb_impact`, `bb_analyze` |
| FORCED-cb8aaf6 | 3 | `bb_search`, `bb_impact`, `bb_analyze` |

This matters on its own: it proves the earlier null result was an **adoption** failure, not
a capability one. The tools work; nothing in the default prompt makes an agent reach for
them.

## 2. On the hardest task, forced bb beats every zero-bb run

`t3-filemap-cb8aaf6` — 6 expected source files, the largest task in the corpus.

| condition | n | bb calls | f1 |
|---|---|---|---|
| no bb | 4 | 0 | 0.857, 0.857, 0.800, 0.857 |
| **forced bb** | **1** | **3** | **1.000** |

The forced run recovered the exact file set; no zero-bb run did. Best zero-bb score is
0.857, i.e. one file short.

## 3. On the 5-file task, no advantage

`t3-filemap-708fed7` — 5 expected files.

| condition | n | bb calls | f1 |
|---|---|---|---|
| no bb | 2 | 0 | 0.909, 0.714 |
| forced bb | 1 | 3 | 0.909 |

Forced bb ties the best zero-bb run. This is the honest counterweight and is why this page
does not claim an effect yet.

## What may and may not be claimed today

**May be claimed:** agents do not use bb unless instructed; when instructed they use it
exactly as intended; on the largest task in the corpus, the instructed run was the only one
to recover the exact file set.

**May not be claimed:** that bb improves scores. n=1 per task. The one perfect score is
consistent with bb helping *and* with the 6-file task simply rewarding more careful work,
since forcing bb also forces three deliberate investigation steps before any reading. Those
two explanations are not separated by this design.

## The confound, stated plainly

The forced prompt asks for `bb_search`, `bb_impact` and `bb_analyze` **and thereby demands a
structured investigation**. A control that demands the same three *thinking* steps without
bb would isolate the tools from the procedure. That control does not exist yet, and without
it a positive result here would be over-claimed.

## Next cells

- the remaining forced tasks (`f5772f3`, `236c831`);
- a **procedure-only control**: the same "investigate three ways first" mandate with the bb
  calls replaced by `grep`/`read` instructions. This is the cell that decides whether any
  advantage belongs to bb or to the checklist.

## Evidence

`benchmarks/.work/FORCED*/runs/<runId>/` — `run-record.json` (with `prompt_override_sha256`),
`trace.ndjson` (every tool call), `probe.ndjson`, `prompt.txt`, `grade.json`.
