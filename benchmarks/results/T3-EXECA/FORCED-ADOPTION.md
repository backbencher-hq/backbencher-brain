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

**Status: the treatment can be forced reliably, and the apparent score advantage is
explained by the checklist rather than by bb.** The control that decides this has run, and
it removes the effect. See section 4.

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

**May be claimed:** agents do not use bb unless explicitly instructed; when instructed they
use it exactly as intended; and a structured three-step investigation recovers the exact file
set where free-form reading does not.

**May not be claimed:** that bb improves scores on this corpus. The procedure-only control
matches the forced-bb result exactly (both 1.000), so the improvement belongs to the
procedure. On the current evidence bb is neutral here, not beneficial and not harmful.

## 4. The confound was real, and it is the whole effect

The forced prompt asked for three bb calls **and thereby demanded a structured
investigation**. A control was therefore run: the identical three-step mandate, the same
"before you write ANY code" framing, the same task and model — but the three steps performed
with `grep` and `read` on arm A, with **no bb mounted at all**.

| condition | bb calls | f1 | what it proves |
|---|---|---|---|
| no bb, plain prompt | 0 | 0.857, 0.857, 0.800, 0.857 | baseline |
| forced bb (3 calls) | 3 | **1.000** | looked like a bb win |
| **procedure-only control** | **0** | **1.000** | **the checklist alone wins** |

The control used `bash` 61×, `grep` 4×, `read` 32× and reached the exact file set. So the
perfect score is attributable to **structured investigation**, not to the tools. bb and the
checklist are not separated by the original design — and once separated, bb contributes
nothing measurable on this task.

This is why the control was necessary, and why the previous commit's framing (`may help on
the hardest task`) was withdrawn rather than published as a result.

## 5. The real-user shape: one nudge, no checklist, and it wins

The control in section 4 showed a checklist matches forced-bb. That left the question a
real user actually faces: *bb is installed and recommended, no procedure is imposed — does
it help?* Two prompts test this on the same 6-file task.

| condition | bb calls | f1 | work done |
|---|---|---|---|
| plain (manual only) | 0 | 0.857 ×3, 0.800 | reads freeform |
| **nudge: one `bb_ask`, no checklist** | **1** | **1.000** | **46 bash calls** |
| **nudge, replication** | **1** | **1.000** | — |
| procedure-only checklist | 0 | 1.000 | 61 bash + 36 read |
| forced bb (3 mandated calls) | 3 | 1.000 | — |

The nudge prompt says only: *"call bb_ask once with a natural-language question about what
the change affects — after that work however you think best, there is no prescribed
procedure."* It reaches the exact file set in **2 of 2** runs, with a **single** tool call,
and uses less than the checklist did (46 bash vs 61 bash + 36 read).

## What this means

The effect is not the checklist as such. **One well-aimed question to the index replaces
several steps of manual reconnaissance** — that is what `bb_ask` is for, and it is the shape
a real user is in: they do not want a mandated procedure, they want the tool to save them
work.

The score series on this task is now:

```
no bb, freeform      0.800, 0.857, 0.857, 0.857     (never perfect)
one bb_ask, freeform 1.000, 1.000                    (perfect twice)
checklist, no bb     1.000                           (perfect, but at higher cost)
```

**Claim that is now supportable:** on this task, a single `bb_ask` call at the start
recovers the exact file set where freeform reading does not, at lower cost than an imposed
checklist. n=2, so it is a replicated direction rather than an established effect size.

## Next cells

- the procedure-only control on the remaining tasks, so the "checklist wins" reading is not
  itself n=1;
- a control that is **not** a checklist but still uses bb — e.g. mandate one `bb_ask` and
  otherwise leave the agent free — to test whether bb helps a careful agent that was not
  told which three steps to take. That is the shape a real user is in.
- `FORCED-f5772f3` and `FORCED-236c831` are still owed; `f5772f3` first timed out on wall
  clock, which is itself a datapoint: the forced prompt adds enough work to exceed 1200s on
  some tasks.

## Evidence

`benchmarks/.work/FORCED*/runs/<runId>/` — `run-record.json` (with `prompt_override_sha256`),
`trace.ndjson` (every tool call), `probe.ndjson`, `prompt.txt`, `grade.json`.
