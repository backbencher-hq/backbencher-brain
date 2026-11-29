# Does an agent do better with bb?

**The answer, from every valid cell this campaign has measured: no measurable difference, and the
sign is stable negative but not statistically distinguishable from zero.**

| | arm A (no bb) | arm C (bb) | difference |
|---|---|---|---|
| every valid cell pooled | n=38, mean **0.8070**, median 0.940 | n=31, mean **0.8151**, median 0.947 | **+0.008** |
| task-mean paired (13 tasks, each once) | mean **0.7734** | mean **0.7240** | **−0.049** |

The pooled numbers and the task-mean numbers disagree in sign, and which one is right matters. The
**task-mean paired** figure is the one to trust: pooling lets one task with seven cells outvote a
task with one, so the pooled mean is dominated by whichever tasks happened to be re-run, not by bb.
Every conclusion below uses the task-mean paired figure.

---

## The headline

```
13 tasks, both arms measured
  bb better on  3
  tie           3
  bb worse on   7
  mean delta   -0.049
  stdev         0.162
  permutation p (two-sided)  0.330
  95% CI       [-0.138, +0.039]
```

**What this says:** there is no detectable benefit from bb on this corpus, and no detectable harm
either. The confidence interval is centred slightly negative and comfortably spans zero. A fair
statement is *"if there is an effect, it is smaller than ±0.09 on this metric and this corpus, and
the point estimate leans against bb."*

**What it does not say:** that bb makes agents worse. p=0.33 is not evidence of harm.

### The sign is stable, which is the part that is new

An earlier version of this campaign reported n=3 and n=4 with a mean that **changed sign when one
pair landed** (−0.036 → +0.065). That was correctly withdrawn. At n=13 the situation is different:

| check | result |
|---|---|
| remove any **one** pair, does the mean turn positive? | **no, 0 of 13** |
| how many of 13 tasks favour bb? | 3 |
| how many favour the control? | 7 |

The sign no longer depends on a single cell. That is what makes −0.049 reportable at all — and its
*p*-value is what stops it being reported as an effect.

---

## What the 13 tasks look like

| task | arm A | arm C | Δ (C−A) | task shape |
|---|---|---|---|---|
| `355d917` | 1.000 | 1.000 | 0.000 | ceiling — nothing to improve |
| `80b01e9` | 1.000 | 1.000 | 0.000 | ceiling |
| `cb8aaf6` | 0.989 | 1.000 | +0.011 | ceiling |
| `2ef9186` | 0.924 | 0.947 | +0.024 | near ceiling |
| `08eb743` | 0.000 | 0.000 | 0.000 | **unsolvable** — see below |
| `580b250` | 1.000 | 0.833 | −0.167 | ceiling for A |
| `523cf9b` | 1.000 | 0.880 | −0.120 | ceiling for A |
| `708fed7` | 0.856 | 0.823 | −0.033 | discriminating |
| `0a13f2b` | 0.871 | 0.824 | −0.048 | discriminating |
| `5f80cde` | 0.667 | 0.560 | −0.107 | discriminating |
| `6925cc3` | 0.600 | 0.471 | −0.129 | discriminating |
| `0a7b4f8` | 0.737 | 0.333 | −0.403 | discriminating |
| `d3ec10d` | 0.410 | 0.741 | **+0.331** | discriminating |

Two things are worth noticing, and both limit the result:

- **Five of thirteen tasks are at or near the ceiling** for the control arm (A ≥ 0.95). On those,
  bb has no room to help and any difference is noise. Excluding them leaves **n=8, mean Δ = −0.046**,
  essentially unchanged — so the ceiling tasks are not what produces the negative lean, but they also
  contribute no information.
- **One task is unsolvable** (`08eb743`: prompt says "upgrade tsd and c8", answer key is generated
  `.d.ts` files — 10 attempts, 0 every time). It contributes 0 to both arms and no information.

**Only 7 of 13 tasks are both discriminating and solvable.** That is the honest population.

---

## Reproduce

```
npx tsx script/bench/why.ts          # the six mechanisms behind the result
```

Every number above is computed from `benchmarks/.work/*/runs/*/run-record.json`, filtered to
`status == "valid"`. Records excluded by the contamination, budget and provider guards never enter
any mean on this page.

---

## Limits — read these before quoting anything

1. **The corpus is localization-only.** Every task asks "which source files does this change touch".
   That is the one task shape where `grep` is near-optimal, and bb is a structure-aware index. The
   campaign measured the shape where the product has the least to offer.
2. **The repository is small.** 686 files is small enough that an agent can read much of it. The
   premise of an index is a repository too large to hold in context; that premise was not tested.
3. **n=13 tasks, 69 cells.** Enough to say "no effect larger than ±0.09", not enough to resolve
   smaller effects, and not enough to speak to any other language or repository.
4. **Almost all tasks are JavaScript/TypeScript from one project family.** Nothing here generalises
   to Go, Rust, Python or a polyglot repository.

Given those limits, the result is not "bb does not work". It is **"bb does not change the outcome on
greppable localization tasks in a small repository"** — which is what the companion page
[`TS-WHY.md`](TS-WHY.md) explains mechanically, and what defines the corpus the product must be
measured on next.
