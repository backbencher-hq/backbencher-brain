# Benchmarks — where to look, and what the numbers mean

**Read this first, then these three, in order:**

1. `ADOPTION-DIAGNOSIS.md` — why an agent with 16 mounted tools called none of them, and what of
   that is verified vs. lost.
2. `T3-EXECA/FINDINGS.md` — the localization corpus: three defects, all fixed, and **no valid T3
   measurement yet**.
3. `W3-SOLVABLE/FINDINGS.md` — the two defects that made every earlier score meaningless.

## The one-paragraph answer to "is bb any use to agents?"

**Not answered yet, and the campaign now knows why that sentence is the honest one.** On 12
single-file replay tasks the agent never called bb (0 calls in every clean bb-mounted run), and it
was *right* not to: `grep` suffices there. On one execa impact question across 476 files it called
bb **15 times**, including `bb_impact` returning 61 affected functions. So the tools work and agents
do reach for them **when the task shape needs retrieval** — and the corpus, not the product, was the
reason the first waves measured nothing.

The remaining unknown is the one that matters: with adoption achieved, do bb's answers make the work
faster or more correct? That needs a clean T3 wave, which does not exist yet.

## Status of each wave

| wave | state | why |
|---|---|---|
| W0 | harness only | no pinned project, no result |
| W1 | **WITHDRAWN** | 11 of 17 valid runs read their own golden patch — the workspace sat inside the checkout |
| W3 / W4 | clean, no effect size | tasks repaired and solvable; every arm 1.0; bb calls 0 (single-file fixes) |
| EXECA-PROBE | **evidence** | 476-file impact question: 15 bb calls, `bb_impact` → 61 functions |
| T3W1 | **VOID** | 13 of 15 traces fetched the task's own fix commit from GitHub |
| T3W2 / T3W3 | **not publishable** | graded against an answer key that included test files while the prompt said "not tests"; report also published set-F1 as a pass/fail zero |
| DIAG (adoption) | partial | imperative variant verified on disk (3/3 runs adopt); the other three variants' traces were destroyed by a rep-name bug and survive only in a commit message |

## Is the instrument trustworthy?

This is the question that decides whether any number above may be published. **`script/bench/selftest.sh`
is 31 checks, all green, and the load-bearing ones are mutation-tested** — a mutation proves the gate
goes red when the behaviour it guards is removed.

| gate | what it prevents | how it was proved |
|---|---|---|
| golden | admitting a task its own reference fix cannot pass | caught 5 of 6 p-queue tasks being unpassable |
| solvable | a prompt naming tests that are not in the agent's tree | caught every T1 task being unsolvable |
| contamination | an agent reading its own answer key | flags 18 of 27 traces from W1 |
| isolation | the workspace being inside the checkout at all | live run: 32 calls, 0 hits |
| probe | scoring an arm whose tools silently failed to load | separates a dead MCP server from a dead provider |
| placebo | mistaking "any extra context helps" for bb helping | arm E scrambles retrieval args |
| skills leak | arm D being identical to C | reverting the fix showed all five arms with 10 skills |
| verify-record | a record contradicting its own evidence | caught 4 contradictions in pre-repair records |
| chart honesty | a negative value drawn as a positive bar | mutation-tested |
| **T3 answer key** | an answer key that contradicts its own prompt | `10l`: fails if an expected path is a test path |
| **T3 metric** | publishing set-F1 as a pass/fail zero | `10m`: forced f1=0.75 must appear as `f1 0.75` |
| **manual treatment** | recording "manual applied" because the arm says so | `10o`: measured from the delivered prompt |
| **diagnosis rep** | a repeat run overwriting the earlier evidence | `10n`: two reps must not share a wave |
| network gate | the answer being fetchable from the API | `10k`: catches `{"command":"curl …` |

The gate that matters most is not in that table: **every claim traces to a `trace.ndjson` whose
sha256 is recorded in the run record.** Every defect that voided a wave was found by reading
transcripts, not scores.

## Roster

| project | repo | size | track | tasks | state |
|---|---|---|---|---|---|
| ts-project1 | p-queue @ `7f272ab5` | 27 files | T1 replay | 6 | every task passes its own golden |
| ts-project2 | immer @ `784c86bb` | 169 files | T1 replay | 6 | every task passes its own golden |
| ts-project3 | execa @ `6f856d55` | 686 files | T1 replay | 0 | parked: its suite takes ~700 s and keeps proving load-sensitive |
| ts-project4 | execa @ `6f856d55` | 686 files | T3 file-map | 8 | anchored, answer key corrected, **wave pending** |

## What is next, in order

1. Re-run the adoption matrix with the rep fix — three reps of four variants — so the `baseline` /
   `named` / `no-manual` numbers are evidence rather than a commit message.
2. Run the first clean T3 wave (A vs C, 8 tasks, `--jobs 2`, resume-safe) and generate the three
   report levels from it. That is the first T3 number the campaign may publish.
3. Only then argue about effect size. A wave published before those two steps is the mistake this
   harness exists to make impossible.

> Reproduction and full method: `docs/benchmarks/DESIGN.md`, `HARNESS.md`,
> `PROTOCOL-VS-EXECUTION.md` (what the protocol claims vs what the code does).
> Raw evidence: `benchmarks/.work/<wave>/runs/<id>/` (gitignored, regenerable).
