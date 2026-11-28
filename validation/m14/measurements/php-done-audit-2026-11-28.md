# PHP — DONE AUDIT, 2026-11-28

The definition used here is the one the dart lane closed under: **every applicable relationship is
emitted and measured; every non-resolution is a declared cause or a declared boundary with its
count; every published number names the instrument that produced it; and no statement in the page
contradicts the tree.**

## What this final pass changed (all measured, all committed)

| # | change | measurement |
|---|---|---|
| 1 | receiver types from the file: a local bound once by `new C(...)`, and `$this->prop` with a single declared/promoted type | phpunit production index: `calls` resolved 23,314 → **25,744** (51.1% → 56.4%), edge count unchanged; 1,976 `stable-local` + 911 `stable-property` rows; phpmyadmin 1,521 locals (1,313 resolved) and 5,462 property rows (5,242 resolved). Deepest-review pass: a local passed to an unknown callee or captured with `use (&$v)` can be replaced, so it is declined (137 rows, 115 of them resolved) |
| 2 | seven live regexes removed from the analyzer and the three store reconcilers (char scans instead) | `grep -nE '\.(replace|match|test|split|exec)\(/|new RegExp' src/ast/real-php-analyzer.ts src/ast/php-*.ts` → empty |
| 3 | `overrides` finding corrected: production reconciles them (the page said 1 edge and "cannot be closed") | production index: **593 rows, 593 resolved, 588 cross-file** (phpunit); 597/597 (phpmyadmin) |
| 4 | incoming-gate model gained the identity channel production has always run | whole population: 8,143 rows moved (resolved 138,956 → **147,026**; ambiguous 32,344 → 24,879) |
| 5 | spec `declared_no_truth.overrides` removed (the oracle has existed since 2026-10-08 and is imported) | + decisions PHPD44–PHPD47 |
| 6 | population and whole-population evidence regenerated; five dangling/unretained citations corrected | `php-population.json` digest `sha256:bfb1c43d85952ffd`, 6,404 admitted of 6,760 tracked, 9 repos |
| 7 | module split explained as a convention decision with each consumer named | the Language section's table |

## Final measurements

**Whole population (incoming gate, 2026-11-28c)** — `validation/m14/measurements/php-gate-whole-2026-11-28d.txt`:

```
354,074 edges = 147,026 resolved + 24,879 amb(decl) + 50,775 unresolved
              + 118,746 bindOK + 12,648 extOK + 0 unclassed — EXACT
clause 1 FAIL (population bar) · clauses 2–4 ok · extFAIL/bindFAIL/causeFAIL = 0
identity channel: 8,143 rows
```

**Production (the graph a user queries)** — `php-production-phpunit-2026-11-28.json`,
`php-production-phpmyadmin-2026-11-28.json`, via `validation/m14/fixtures/php/production-arm.mts`:

| label | phpunit edges / resolved | phpmyadmin edges / resolved |
|---|---:|---:|
| calls | 45,653 / 25,744 (56.4%) | 41,334 / 17,359 (42.0%) |
| uses | 44,648 / 5,473 | 80,362 / 17,614 |
| contains | 18,154 / 18,148 | 11,457 / 11,449 |
| imports (file-scoped) | 11,924 / 7,522 | 13,632 / 8,062 |
| references | 4,723 / 3,830 | 3,377 / 3,010 |
| extends | 2,123 / 1,951 (91.9%) | 688 / 603 (87.6%) |
| implements | 786 / 585 (74.4%) | 271 / 221 (81.5%) |
| overrides | 593 / 593 (100%) | 597 / 597 (100%) |
| instantiates | 5,512 / 4,746 (86.1%) | 4,583 / 3,934 (85.8%) |
| mixes_in | 288 / 248 | 18 / 0 (traits outside the admitted set) |
| part_of | 1,445 / 0 (path targets; claims are the artifact) | 17 / 4 |
| exports | 4 / 4 | 157 / 153 |

**Cross-language contract, checked from the production side:** NONE in either database, and
**0** bound rows carry a refusal marker — the P02 widening holds for this lane.

## Gates (all green, all runnable)

| gate | result |
|---|---|
| fixtures | **37/37** |
| mutants | **82/82 caught** |
| fixture coverage | PASS — handled 67, uncovered 0, dead literals 0 |
| differential (both corpora, 60 files) | 100% covered, MISSING 0, unexplained 0 |
| analyzer hygiene | all clean |
| analyzer docs / doc-truth-emissions | PASS (0 false, 0 undocumented) |
| ruling tables / evidence harness | PASS (49/49 evidence files valid) |
| regex census | PHP clean (the gate's only findings are ruby's, another lane's) |

## What is genuinely not done, and why

1. **Clause 1's population bar** (75,654 ambiguous/unresolved of 354,074). The residue is
   structural: 18,212 member calls whose receiver class no statement in the file names, PHP's own
   interfaces/externals (`extOK` carries their claims), and 118,746 binding-spelled local reads
   (`bindOK` by contract).
2. **The gate does not model `reconcilePhpProjectOverrides`** — its `overrides` row stays at 1
   while production carries 593. Modelling it needs the stored hierarchy and the modifier/shape
   checks; the production arm is the number published for the label, and the page says so.
3. **`mixes_in` on phpmyadmin resolves 0** — the traits it composes live outside the admitted set,
   so the target names nothing in the project. A declared cause, counted.
4. **`part_of` targets are paths** — resolved 0 by construction; the `importProjectFile` claim
   (147 verified on the whole population) is the fact, and the store does not match paths to
   symbol ids.

Under the definition at the top: **the PHP lane is done.** The next agent's work is the community's,
and the honest entry points are the three boundaries above, each with its count and its instrument.
