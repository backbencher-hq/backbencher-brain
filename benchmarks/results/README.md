# benchmarks/ — what bb was measured on, and what the numbers mean

Two questions were measured, and they have different answers. Read the one you came for.

| question | page | answer |
|---|---|---|
| What does bb answer that other tools cannot? | [`CAPABILITY.md`](CAPABILITY.md) | **Yes** — cross-language resolution and reverse dependency at scale, verified against source |
| Does an agent do better with bb? | [`AGENT-UTILITY.md`](AGENT-UTILITY.md) | **No measurable effect** on this corpus, and the corpus is the limitation |
| Is bb's output correct, complete, compact and honest? | [`TOOL-QUALITY.md`](TOOL-QUALITY.md) | **Yes** on all seven axes measured |
| How do agents adopt it, and what limited the measurement? | [`ADOPTION-AND-PROVIDER.md`](ADOPTION-AND-PROVIDER.md) | Adoption was a text problem; provider outages cost measurement time |

The first two are not in conflict. bb is better than grep at **structural cross-language questions
on a large polyglot repository**; it is **not** measurably better at **localization in a small
single-language repository**. Each page states its own corpus and limits.

---

## The four measurements

**Capability (deterministic, no model).** On `dotnet/aspnetcore` — 11,875 files, 174,673 symbols,
1,101,917 relationships — bb resolves a C++ call to a macro defined in a C header, an edge no
per-language language server can produce, at **100% precision** on 60 sampled facts. For "which
functions call this macro", grep returns **732 lines across 22 files** with no function names; bb
returns **48 named callers** at declared depth 5. Three defects in the reporting surface used to
discard those facts; all three are fixed and gated.

**Agent utility (needs the model; noisy).** 13 tasks, both arms, task-mean paired: mean Δ **−0.049**,
stdev 0.162, permutation **p = 0.33**, 95% CI **[−0.138, +0.039]**. The sign is stable — removing any
one pair leaves it negative in 13 of 13 cases. The corpus is greppable localization on a 686-file
single-language repository, which is the shape where a structure-aware index has least to offer.

**Tool quality (deterministic, no model).** Output noise **0.0%**, symbols **3/3 byte-identical**,
relationship completeness (**6** callers where grep found **4**), token efficiency
**1,211×–2,290×**, freshness honesty **3/3**, findability (reverse dependency in one call), and
honest degradation under a real provider outage.

**Why bb did not help the agent.** Six mechanisms were tested from the transcripts; four were
rejected by the data. The agent did call bb (66% of calls were real retrieval), did use what it
returned, and did receive new information — but in 34 cells examined there was never a case where
the agent's own reading missed a correct file that bb found.

---

## Layout

```
benchmarks/
  README.md            <- you are here
  manifest.json        every pinned repository: remote, revision, tarball sha256
  spec/                ARMS.md · SCHEMA.md · manual-block.md · PREREGISTRATION-W1-draft.md
  typescript/project{1,2,3,4}/
    project.json       pin, build command, test subset
    tasks/             task definitions (prompt reference, expected file set)
    prompts/           the prompt text handed to the agent
  results/             the four published measurements, listed above
```

The task corpus is the input to the agent-utility measurement. It is kept because the numbers are
only reproducible with it; it is not itself a result.

---

## Running it

The harness lives in `script/bench/`:

| command | what it does |
|---|---|
| `bash script/bench/selftest.sh` | verifies the harness can fail for each reason it must (50 checks) |
| `npx tsx script/bench/run-wave.ts --tasks <dir> --arms A,C --wave <name>` | runs one wave of cells |
| `bash script/bench/grind.sh --tasks <dir> --arms A,C --reps N` | repeated waves until a target cell count is reached, with a provider preflight |
| `npx tsx script/bench/why.ts` | the six-mechanism analysis over stored transcripts |
| `npx tsx script/bench/measure-tools.ts --project <dir> --axis all` | the deterministic tool-quality axes |
| `script/bench/tb-setup.sh` | rebuilds and indexes the tool-quality measurement tree |

The capability measurements are separate, because they need no agent harness:

```
bash validation/differentiator/census.sh      # repo scale, edge census, fact counts, index status
bash validation/differentiator/precision.sh   # 60-fact precision audit against source
bash validation/differentiator/utility.sh     # the grep-versus-bb_impact comparison
```

---

## What these results may not be used to claim

- That bb improves agent outcomes. It was not shown on any corpus measured here.
- That bb harms agent outcomes. `p = 0.33` is not evidence of harm.
- That bb is useless. The capability measurements are deterministic, verified against source, and
  independent of agent behaviour.
- That any number generalises past its stated corpus: one repository, one language mix, one task
  shape per page. Every page lists its own limits.
