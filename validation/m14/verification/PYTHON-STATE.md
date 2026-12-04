# PYTHON lane — state

**As of:** 2026-12-04 (R1, STOPPED PARTIAL)
**Analyzer:** `src/ast/real-python-analyzer.ts`
**Spec:** `script/m14/spec/python-completeness.json`
**Lane doc:** `docs/analyzers/python.md`
**Declaration:** `validation/m14/instruments/python/incoming-declaration.json` (6 rulings)
**Worklist / partial record:** `validation/m14/verification/PYTHON-R1-PARTIAL-2026-12-04.md`
**Prior full review:** `validation/m14/verification/PYTHON-FINAL-REVIEW-2026-11-27.md` (870 lines)

> **This page was named by the lane's assignment but did not exist until this commit.** The
> assignment cites it at a path that resolved to nothing; a reader following that citation from a
> fresh checkout got `No such file or directory` and could not re-derive the lane's state at all
> (BOOM bar 5). It is written now as a **state record**: every number below is either EXECUTED in
> this round (with its command and log) or labelled as the prior round's, and the two are never
> blended.

---

## 1. Where the lane stands, honestly

| | |
|---|---|
| BOOM bar | **NOT met — 1 of the 6 conditions is unmet and 2 are unproven** |
| last complete whole-population run | **2026-11-27** (prior round). NOT re-run this round. |
| this round's runs | **2 started, 0 completed** — run 1 PARTIAL (timeout), run 2 killed |
| python residual | **NOT MEASURED THIS ROUND.** No number is quoted. |
| python rulings | **6** in the declaration (`W1`,`W2`,`W3`,`W4`,`W5`,`W12`) |
| index arm declared | **`index=no`** — the fail-closed control; `--index` correctly NOT passed |

**The residual is deliberately absent from this table.** A residual exists only as the output of a
run that printed `degraded 0` and `failed 0` **and** a final TABLE 1. Neither run this round
reached TABLE 1, so quoting any figure — including the prior round's — as *this lane's current
residual* is exactly the carried-forward number the programme forbids. The prior round's figures
remain readable in `PYTHON-FINAL-REVIEW-2026-11-27.md` and belong to that run.

## 2. This round's runs, in full

Command (identical for both, and the DECLARED arm):

```
BB_CORPUS_ROOT=<corpus-root>/bb_tests/repositories \
  bun run script/m14/incoming-gate.ts python 'py,pyi,pyw' 0
```

| run | log | outcome | last line |
|---|---|---|---|
| 1 | `validation/m14/measurements/py-r1/declared-arm-run1.log` | **PARTIAL — timeout, exit 124** | `… 8000/11489 parsed (0 failed, 0 degraded) 1628s` |
| 2 | `validation/m14/measurements/py-r1/declared-arm-run2.log` | **EMPTY — killed pre-progress** | (0 bytes) |

Measured rate: **1,628 s / 8,000 files = 0.20 s/file** ⇒ whole population **~39 min**, which exceeds
the 2,400 s ceiling each run was given. `failed 0`, `degraded 0` through 8,000 files — but a clean
prefix is not a clean population.

**Why the ceiling was exceeded:** the lane was dispatched into the top-15 wave while the documented
priority queue (php, julia, scala) was still open — 10 lanes on a cap-8 box at ~2 GB free. Running
two arms sequentially on that box doubles the wall-clock. The re-arm must run on an idle box, or
shard with `--repo=`.

## 3. Two defects proven this round by EXECUTION

### DEFECT A — the declaration names a population its numbers did not come from

`meta.corpusRoot` reads `$PWD/.corpus`. Executed, log kept at
`validation/m14/measurements/py-r1/corpus-root-lies-dotcorpus.log:10-11` (a first capture in `/tmp`
was wiped between tool calls — an ephemeral log is not evidence, so it was re-run into the workspace):

```
corpus root: <corpus-root>/mcp/backbencher-brain/.corpus (OVERRIDDEN by BB_CORPUS_ROOT —
  a DIFFERENT population from the default <corpus-root>/bb_tests/repositories; a rate measured
  here is not comparable with a rate measured there)
population: 158 parsed of 158 sampled (corpus has 158 .py,pyi,pyw files across 2 repos; stride sample)
```

while the admitted set the declaration's numbers describe is **11,489 across 49 repos** under
`<corpus-root>/bb_tests/repositories` (same gate, same extensions). The gate prints it in its own
words: an overridden root is *"a DIFFERENT population from the default
`<corpus-root>/bb_tests/repositories`; a rate measured here is not comparable"*. And the gate's
`DEFAULT_CORPUS_ROOT` (`incoming-gate.ts:311`) is the literal placeholder string
`"<corpus-root>/bb_tests/repositories"` — so the correct root is only ever named by env var.

### DEFECT B — clause 6's grammar refuter NEVER RUNS for this lane

`clause6Check` reads `(rep as any).grammarVocabulary` (`incoming-gate.ts:3971`) — one read site, **no
assignment site anywhere in the tree**. Probe, executed and saved at
`validation/m14/measurements/py-r1/probe-grammarVocabulary.txt`:

```
rep.grammarVocabulary ASSIGNED anywhere: NO
read sites: 1
planted assignment detected: YES (probe can fire)
```

The third line is the **negative control**: the probe is shown to be capable of reporting `YES` when
an assignment is planted, so its `NO` is evidence rather than a blind zero. `KIND_CANDIDATES` carries
all **14** kinds and `grammarVocabulary()` (`:3573`) is correct — nothing feeds them. Independently
confirmed: the only `grammarVocabulary:` assignment in the tree is
`script/m12/yaml-node-types-compare.ts:88`, which is yaml's and a different script.

Consequence, in the gate's own words at `:3562`: an `undefined` vocabulary is reported as **"the
refuter did not run"**. A refuter that does not run cannot refute — and cannot certify. Clause 6
therefore rests on `reason`/`falsifier` **presence** alone, with its only falsifiable arm inert.

## 4. The 6 rulings do not currently count, and the reason is mechanical

`meta.population` reads `parsed=11559/11559 admitted=11559 exts=py,pyi,pyw index=no`; this corpus is
**11,489 admitted / 49 repos**. `populationFingerprint()` (`:3434`) builds exactly that string, and
`declaredRuled` (`:3951`) counts **only rulings whose `population` equals it exactly** — otherwise
clause 3 falls to `unruled`/`vacuous`. So on the live corpus all 6 contribute **0**.

Even on the declaration's OWN population they do not partition the residual. Computed from the
declaration's `types` closure, executed:

| | |
|---|---|
| declared residual `amb(decl)+unresolved` | **577,375** |
| sum of all 6 ruling counts | 264,246 |
| **of those, counted INSIDE the residual** (`W1` 149,274 + `W2` 42,424) | **191,698** |
| of those, NOT a residual edge (`W3` ext? 29,136 · `W5` bindOK 13,217 · `W12` decorates.resolved 1,469 · `W4` 28,726 rows MOVED *OUT* of ambiguity by the tie-break, per its own `countFrom`) | 72,548 |
| **residual left UNPRICED** | **385,677** |

The 72,548 is the subtler half: `W3` counts `ext?`, `W5` counts `bindOK` and `W12` counts
`decorates.resolved` — none of them is a residual edge. Adding them to reach the residual would
double-count a resolution as a non-resolution. **The priced-inside figure is 191,698 of 577,375, and
385,677 residual edges carry no named cause.** Re-issue the population string from a fresh run
*before* re-issuing any ruling, then price the uncovered 385,677.

## 5. Clause 6 — none of the 14 was answered this round

`calls imports extends implements uses references contains instantiates overrides exports decorates
renders mixes_in part_of` — **0 of 14 ANSWERED FOR this round.** The declaration carries six
`W*`-keyed causes and zero kind-keyed rulings, so under clause 6's key space it reads 0 produced / 0
not-expressible. It is not a pass and is not written as one.

Python HAS classes, multiple inheritance (`extends`), mixins (`mixes_in`), decorators (`decorates`)
and module imports — so zeroes there are almost certainly REAL DEFECTS, not absence.
**`implements` is the one kind where a genuine `notExpressible` may survive** — it still needs a
reason and a run falsifier, and it must survive the grammar refuter, which DEFECT B currently leaves
inert. Substring matching against the vocabulary can REFUTE "not expressible"; it cannot prove one.
That is the floor and it is stated wherever the claim is made.

## 6. Re-arm checklist (in order)

1. Fix `meta.corpusRoot` → `<corpus-root>/bb_tests/repositories`.
2. Fix DEFECT B: assign `rep.grammarVocabulary` from the python grammar's `nodeTypeCount`/
   `nodeTypeForId`, so clause 6's refuter can fire. (Probe result is already recorded; re-run it and
   require `ASSIGNED anywhere: YES` **and** a planted-failure control that still REFUSES.)
3. Run the whole population **twice on an idle box**, require `degraded 0` / `failed 0` / identical
   residual / TABLE 1 present. Budget ≥45 min or shard with `--repo=`.
4. Re-issue `meta.population` from the fresh run **before** rulings, so clause 3 can count them.
5. Price the uncovered residual into named causes, each with a run falsifier that FIRES; require the
   counts to partition the residual exactly.
6. Answer for all 14 kinds — produced-with-count or not-expressible-with-reason-and-falsifier.
7. Update `docs/analyzers/python.md` numbers from that run only; then re-check BOOM bar 4/5.
