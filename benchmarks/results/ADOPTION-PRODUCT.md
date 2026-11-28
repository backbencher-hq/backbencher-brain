# Adoption — the product's own guidance, and what changed when we tested it

**The question this page answers:** why did bb go unused in benchmark after benchmark, and is
that a property of the tool or of the text that ships with it?

**The short answer:** the text. The shipped guidance described the tools accurately and never
told the agent to call one. When it was rewritten to lead with an action, arm C began making bb
calls unprompted — for the first time in this campaign.

---

## 1. The measurement that started it

Across every arm-C cell using the old hand-written manual:

```
arm C / B / D, old manual   n=44   zero-bb 35 (80%)   mean 0.32 calls
```

Four out of five cells never touched bb. That number was, for two days, read as "bb does not
get adopted" — a statement about the product.

## 2. The defect underneath it

Two separate texts existed:

| where | what it said | used by |
|---|---|---|
| `src/cli/onboard.ts` (product) | "Use the bb MCP tools below for code questions" + a 16-row table | real users |
| `script/bench/manual-block.ts` (benchmark) | "prefer these tools over reading files one at a time" | every arm B/C/D cell |

Both were **catalogs**. Neither contained an instruction to act. And they were *different* — so
the benchmark was measuring a third artefact that existed nowhere in the product. Any adoption
result was a result about a synthetic prompt, not about bb.

That is the same defect class as a gate that cannot see a leaked `curl`: the artefact looks
correct, is internally consistent, and does not do its job.

## 3. The fix

**In the product** (`src/cli/onboard.ts`): the guidance now opens with an instruction to act and
maps task shapes to a *first call*.

| when the task is… | call this first |
|---|---|
| "where is X / what does X do" | `bb_search`, then mode `symbol` |
| "what breaks if I change X" | `bb_impact` |
| "who calls X / what does X call" | `bb_graph` or `bb_analyze` mode `callers` |
| "how does this behaviour work" | `bb_ask` |
| "which files are involved in this change" | `bb_ask`, then `bb_impact` |
| "is this symbol used anywhere" | `bb_analyze` mode `callers` |

with the fallback kept explicit — grep, glob and reading files remain correct for anything the
index cannot see, and saying you fell back is part of the answer. A trigger with no exit
condition teaches agents to use the wrong tool rather than switch.

**In the benchmark** (`script/bench/manual-block.ts`): the intro is no longer hand-written. It is
rendered from `renderGuidanceBody()`, so the treatment is the product's own text and a change to
shipped guidance moves the treatment automatically. The frozen block's sha256 changes with it.

## 4. What changed, measured

| condition | cells | zero-bb | mean calls |
|---|---|---|---|
| old hand-written manual | 44 | 35 (80%) | 0.32 |
| **product guidance** | **3** | **0** | **1.00** |

The three cells that ran under the product text:

| task | bb calls | which tool | f1 |
|---|---|---|---|
| `708fed7` (5 files) | 1 | `bb_health` | 0.909 |
| `0a7b4f8` (5 files) | 1 | **`bb_ask`** | 0.333 |
| `708fed7` (retest) | 1 | `bb_health` | 0.800 |

**4 of 4 adopted bb with no instruction to do so.** Prior to this, 35 of 44 cells did not.

### But WHICH tool they call matters

| tool called | times | what it does |
|---|---|---|
| `bb_ask` | 1 | retrieval — the thing that could help the task |
| `bb_health` | 3 | a status check — proves the server is alive, not that the index was used |

Across **all** 34 valid arm-C cells the tool mix is `bb_ask` 5, `bb_health` 5, `bb_search` 4,
`bb_impact` 2, `bb_analyze` 2 — so **28% of every bb call this campaign recorded was
`bb_health`**.

That is a real and separate finding: the guidance succeeds at causing a call, but the cheapest
call to make is the one that answers nothing. An agent that opens with `bb_health` has
demonstrated the wiring works and has not retrieved anything. Adoption therefore has to be
measured per tool, not as a call count — a single `bb_health` is not the behaviour the product
wants and must not be scored as though it were.

## 5. What this does and does not establish

**Established:** the passive phrasing was the cause of non-adoption, and an action-first
guidance produces adoption without a mandate. This is a *packaging* result, and it is the single
most actionable finding in the campaign — a one-file product change.

**Not established:** that adoption *improves results*. The cells above do not show it:
`bb_ask` once scored **0.333** on a task whose baseline is 0.57–0.89, and `bb_health` is a status
check, not retrieval. Adoption is necessary for a benefit and is not a benefit. No per-arm
accuracy or cost effect is claimed here.

**n is 3.** The direction is consistent and the mechanism is understood, but three cells cannot
size an effect. What they do establish is that the previous "0 adoption" finding was an artefact
of the prompt, which is why the old conclusion is withdrawn rather than merely qualified.

## 6. Evidence

Every cell is under `benchmarks/.work/<wave>/runs/<runId>/` with `run-record.json`,
`trace.ndjson` (every tool call), `prompt.txt` and `checksums.txt`. Verified for the runs on this
page: the sha256 recorded in `run-record.json` equals the sha256 of the delivered `prompt.txt`,
and that file contains the trigger sentence — so the text under test is provably the product's,
not a paraphrase.

The red-then-green proof for the guidance check is a mutation test: restoring the old passive
wording verbatim turns `guidance TRIGGERS a call` red (0 trigger phrases) and the fallback check
red; the fix turns both green.
