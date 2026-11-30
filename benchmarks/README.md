# benchmarks/ — the measurement corpus and harness

This directory holds the corpus and the runner used to measure bb. The **published results** are in
[`results/`](results/) — read that first; this page describes the inputs.

## Two measurements, two questions

| question | where it is answered |
|---|---|
| What does bb answer that other tools cannot? | [`results/CAPABILITY.md`](results/CAPABILITY.md) — deterministic, no model |
| Does an agent do better with bb? | [`results/AGENT-UTILITY.md`](results/AGENT-UTILITY.md) — needs the model, noisy |

bb is better than grep at **structural cross-language questions on a large polyglot repository**
(verified against source, 100% precision on a 60-fact sample). It is **not** measurably better at
**localization in a small single-language repository** (mean Δ −0.049, p = 0.33). Both are measured;
neither generalises past its stated corpus.

## What is here

```
benchmarks/
  README.md            <- you are here
  manifest.json        every pinned repository: remote, revision, tarball sha256
  spec/                ARMS.md · SCHEMA.md · manual-block.md · PREREGISTRATION-W1-draft.md
  typescript/project{1,2,3,4}/
    project.json       pin, build command, test subset
    tasks/             task definitions (prompt reference, expected file set)
    prompts/           the prompt text handed to the agent
  results/             the published measurements
```

`spec/` defines the experiment: the arms, the record schema, the manual block appended to arm-C
prompts, and the hypotheses frozen before any data was collected. The pinned repositories in
`manifest.json` are chosen for **scale asymmetry** (27 / 169 / 686 / 2,070 tracked files) so a result
can say *when* bb helps rather than merely *whether* it does.

## Running it

The harness is in `script/bench/`. Entry points and what each is for:

| command | purpose |
|---|---|
| `bash script/bench/selftest.sh` | proves the harness can fail for each reason it must (50 checks) |
| `npx tsx script/bench/run-wave.ts --tasks <dir> --arms A,C --wave <name>` | one wave of cells |
| `bash script/bench/grind.sh --tasks <dir> --arms A,C --reps N` | repeated waves to a target cell count, with a provider preflight |
| `npx tsx script/bench/why.ts` | the six-mechanism analysis over stored transcripts |
| `npx tsx script/bench/measure-tools.ts --project <dir> --axis all` | the deterministic tool-quality axes |
| `script/bench/tb-setup.sh` | rebuilds and indexes the tool-quality measurement tree |

Capability measurements need no agent harness:

```
bash validation/differentiator/census.sh      # repo scale, edge census, fact counts, index status
bash validation/differentiator/precision.sh   # 60-fact precision audit against source
bash validation/differentiator/utility.sh     # the grep-versus-bb_impact comparison
```

## Design of record

The experiment design, the harness recipe and its failure traps, and the machine evidence the design
rests on are in `docs/benchmarks/`:

| document | contents |
|---|---|
| [`DESIGN.md`](../docs/benchmarks/DESIGN.md) | the design of record and what it may not claim |
| [`HARNESS.md`](../docs/benchmarks/HARNESS.md) | the verified harness recipe and its failure traps |
| [`METHODOLOGY.md`](../docs/benchmarks/METHODOLOGY.md) | how to re-run the numbers or swap model/harness/codebase |
| [`OBSERVED-ENVIRONMENT.md`](../docs/benchmarks/OBSERVED-ENVIRONMENT.md) | machine and version evidence |
| [`PROTOCOL-VS-EXECUTION.md`](../docs/benchmarks/PROTOCOL-VS-EXECUTION.md) | a published result checked against what the code actually did |

Every published figure filters on `status == "valid"`. Cells that died mid-run — contaminated by
upstream lookups, starved by an unavailable provider, or excluded by a budget defect — never enter a
mean, and the excluded counts are reported beside the result.
