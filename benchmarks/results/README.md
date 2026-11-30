# Benchmarks — what we measured, and what the numbers mean

There are two tracks, and they answer different questions. Read the one you came for.

### Track B — is the tool correct, complete and compact? (deterministic)

**`TOOL-QUALITY.md`** — the first measurement of what bb *returns*, as opposed to whether an agent
does better with it. Seven axes, every number reproducible by one command with no model involved:
output noise **0.0%**, symbols **3/3 byte-identical**, relationship completeness (bb found **6**
callers where grep found **4**), token efficiency **1,211×–2,290×**, freshness honesty 3/3 with a
documented caveat, findability (reverse dependency in 1 call), and degradation honesty under a
real provider outage. The page also tabulates the **four metric bugs** that produced wrong verdicts
before the right ones, because that is the reason to trust it.

### Track A — does an agent do better with bb? (needs the model; noisy)

0. **`FINAL-VERDICT.md`** — **is bb useful? Yes, on the one question it exists to answer.**
   Measured on 11,875 files: for "which functions call this C macro", grep returns **732 lines
   across 22 files** and no function names; bb returns **48 named callers** at declared depth 5.
   Precision verified against source: **60/60 sampled facts (100%)**, **48/48 callers** (44 direct,
   4 transitive). States plainly what is measured and what is not — an agent-outcome benefit is
   still unproven, and the earlier "no measurable agent benefit" result is not explained away.
0. **`DIFFERENTIATOR.md`** — **does bb have ONE thing nothing else can do? Yes: cross-language
   resolution.** On an 11,875-file polyglot repo bb stores **932 correct C++ → C call edges**
   resolving real calls to real header definitions — an edge no per-language language server can
   produce. It was **not deliverable**: the tool returned `factCount: 0` for a symbol with 722
   stored rows because every `name-resolution` row was discarded. **Fixed and gated** (48/48,
   red-then-green): `DBGERROR_HR` 0 → 200 facts, collisions still excluded and now counted. The
   page's first verdict (FALSIFIED, close the project) was **wrong and is retracted on the page**.
   Not yet shown: that an agent benefits from these facts.
0. **`typescript/TS-ANSWER.md`** — **the answer.** 13 tasks, both arms, pooled and paired: no
   measurable effect (mean Δ −0.049, p=0.33, CI [−0.138, +0.039]), and the sign is stable under
   every single-pair removal. Read its Limits section before quoting any number.
0. **`typescript/TS-WHY.md`** — **why bb did not make the agent better.** Six mechanisms measured
   from the transcripts; four rejected, one confirmed, one supported. Read this before deciding what
   to build next — it says the corpus, not the product, is what has been measured wrong.
0. **`typescript/TS-PAIRED.md`** — the discriminating corpus and the first paired A-vs-C result.
   This is the phase that fixed the saturation problem, and its numbers are current.
1. **`typescript/TS-LANGUAGE.md`** — the per-language answer from the earlier saturated corpus.
2. `typescript/TS-PROJECT4.md` — the per-project state of the execa corpus.
3. `ADOPTION-PRODUCT.md` — why bb went unused, and the product fix that changed it.
4. `PROVIDER-AVAILABILITY.md` — why so much of two days produced no measurement.
5. `ADOPTION-DIAGNOSIS.md` — the prompt-variant experiment.
6. `T3-EXECA/FINDINGS.md` · `T3-EXECA/CELLS.md` · `T3-EXECA/FORCED-ADOPTION.md` — corpus history,
   including the four "advantages" that were controlled and withdrawn.

## The question

Does bb help an agent do code work? Same model, same prompt, same task, with and without bb.

## The answer today

**No effect is detectable, and the corpus is largely unable to detect one.**

```
arm A (no bb)   n=25   mean f1 0.938   perfect 18/25   bb calls 0
arm C (bb)      n=25   mean f1 0.869   perfect 15/25   bb calls 19
                        delta -0.069   permutation p = 0.153
```

The gap is noise. It is also not a fair test of the tool: **11 of the 25 arm-C cells never called
bb**, and 79% of graded cells are perfect, so most tasks cannot move at all. Only 3 of 12 tasks
are classified DISCRIMINATING.

**What the campaign did establish** is a product defect and its fix. The shipped guidance was an
accurate *catalog* of 16 tools that never told the agent to call one, and 35 of 44 cells made zero
bb calls under it. An action-first rewrite produced 4 of 4 cells adopting unprompted — though 3 of
those 4 called `bb_health`, a liveness probe, and 28% of every bb call recorded was `bb_health`.

Four apparent "bb advantages" were controlled and all four dissolved. They remain withdrawn here
rather than quietly deleted, because each would have been a publishable and false claim.

## Waves

| wave | state |
|---|---|
| W0 | harness only |
| W1 | excluded — the workspace sat inside the checkout, so the answer key was reachable |
| W3 / W4 | replay corpus: solvable tasks, all arms 1.0, bb calls 0 (single-file fixes) |
| EXECA-PROBE | 476-file impact question: 15 bb calls, `bb_impact` → 61 functions |
| T3W1 | excluded — the task's own fix commit was reachable from the network |
| T3W2 / T3W3 | excluded — graded against an answer key that included test paths |
| DIAG | adoption experiment; valid runs only, retried until the cell is measured |

## Corpus

| project | repo | size | track | tasks |
|---|---|---|---|---|
| ts-project1 | p-queue @ `7f272ab5` | 27 files | T1 replay | 6 |
| ts-project2 | immer @ `784c86bb` | 169 files | T1 replay | 6 |
| ts-project3 | execa @ `6f856d55` | 686 files | T1 replay | 0 (parked) |
| ts-project4 | execa @ `6f856d55` | 686 files | T3 file-map | **12** |

## How a number becomes publishable

- every arm records its exact prompt, its model, its tool inventory and its embedder;
- every published figure is recomputed from the run records, never from a summary;
- a run is published with its trace, its submission patch and its grade;
- an invalid run is reported as invalid and is never read as a zero.

## Next — the four steps that would produce a real answer

1. **Retire ceiling tasks.** `discriminating.ts` classifies them; 4 of 12 are at ceiling and must
   not be used to compare arms.
2. **Build from commits touching 5+ source files** until baseline sits near 50%. Task size
   predicts difficulty far better than commit subject: 1–2 file tasks are at ceiling, 5–6 file
   tasks score 0.33–0.89.
3. **Deliver the treatment.** A comparison where 11 of 25 treatment cells receive nothing is not
   a comparison. Count adoption per tool and exclude `bb_health`.
4. **Then re-run A-vs-C** on the discriminating subset at n ≥ 10 per arm.

> Method and reproduction: `docs/benchmarks/DESIGN.md`, `HARNESS.md`, `METHODOLOGY.md`,
> `PROTOCOL-VS-EXECUTION.md`. Raw runs: `benchmarks/.work/<wave>/runs/<id>/`.
