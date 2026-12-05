# Nim — clause 6, and the two artifacts the lane cited that never existed

Measured 2026-12-04 against the corpus at `<corpus-root>/bb_tests/repositories`.

## The population, re-derived rather than carried

The declaration's `meta.population` is `parsed=6063/6063 admitted=6063 exts=nim,nims,nimble index=no`.
Re-derived by executing `git ls-files` per repository — the same rule the gate uses, not a copy
of the number:

| repo | tracked `.nim`/`.nims`/`.nimble` |
| --- | --- |
| nim | 3,968 |
| nimony | 1,508 |
| nim-lang-nimble | 435 |
| graphql-nim | 55 |
| nimterop | 45 |
| bigints | 21 |
| dom96-jester | 19 |
| Aporia | 12 |
| **total** | **6,063** |

6,063 of 6,063, 8 repositories. The declared population is correct and the extension set is the
one the run must be given; a different set produces a fingerprint the gate correctly refuses.

## Both artifacts the declaration's `meta` cites under the arm are MISSING

This is the finding that made a fresh run unavoidable rather than merely desirable:

```
MISSING  validation/m14/measurements/nim/nim-gate-whole-2026-10-23.txt   <- meta.armLog
MISSING  validation/m14/measurements/nim-cause-census.json              <- meta.artifacts.causeCensus
EXISTS   validation/m14/measurements/nim-population.json
EXISTS   validation/m14/measurements/nim-extended-census.json
EXISTS   validation/m14/measurements/nim-grammar-nodes.json
EXISTS   validation/m14/verification/NIM-EXTENDED-TYPES.md
```

`git log --all --diff-filter=A --name-only -- 'validation/m14/measurements/nim/*'` returns **0
paths**: the `measurements/nim/` directory has never existed in this repository's history. So the
declaration's twelve per-kind edge counts were sourced from a log that was never committed, and the
cause census that prices the wall was never committed either. A count whose log is not in the tree
cannot be re-checked, and the programme's own rule is that a carried count is not a measurement.

**This is why the counts below are re-measured rather than transcribed.** The stated magnitudes may
well be right — they are plausible against a 6,063-file Nim population — but plausibility is not
what a number in a tracked file is for.

## The grammar refuter, measured per kind rather than assumed

`getParser("nim").language` enumerates **321 distinct node types** (377 ids). The gate's own
`kindHasGrammarCandidate` was applied to that vocabulary for all fourteen kinds, by executing the
gate's candidate table rather than reading it:

| kind | candidate found | verdict for a `notExpressible` claim |
| --- | --- | --- |
| calls | `call`, `dot_generic_call`, `_call_argument_list` | REFUTED |
| imports | `import_statement`, `import_from_statement`, `include` | REFUTED |
| extends | — | survives (a FLOOR, never a proof) |
| implements | — | survives |
| uses | `except_clause` | REFUTED |
| references | `identifier`, `blank_identifier`, `variable_declaration` | REFUTED |
| contains | `_block_statement_list`, `_field_declaration_list`, `_declaration` | REFUTED |
| instantiates | `array_construction`, `curly_construction`, `tuple_construction` | REFUTED |
| overrides | — | survives |
| exports | `export_statement`, `exported_symbol`, `_want_export_marker` | REFUTED |
| decorates | — | survives |
| renders | `template`, `template_declaration` | REFUTED |
| mixes_in | `mixin`, `mixin_statement`, `include`, `include_statement` | REFUTED |
| part_of | `source_file` | REFUTED |

### The one ruling this refutes by name

The task brief suggested `renders` was "likely a clean `notExpressible`". **It is not**, and the
refuter says so in one word: `template`. The probe that settles it — `template` is an anonymous
keyword token (id 28, `named=false`) while `template_declaration` (id 180, `named=true`) is Nim's
**metaprogramming** construct, which names a template, not markup. Likewise `mixin` (id 15,
anonymous) and `mixin_statement` (id 165, named) are the `mixin` statement, which names symbols open
for generic overload resolution — it composes no supertype chain, as the lane already measured
(75 statements / 95 operands).

A substring hit is not evidence of the construct. But the gate is right to refuse the claim anyway,
because Nim's grammar genuinely CAN say "applies a callable to a declaration" (that is exactly what
`template_declaration` + a pragma is), and the honest state is the one below.

## Clause 6's two states, tested in BOTH directions before either was written

Run against a 1-file population (so the counts are not compared — clause 6 does not gate on
population, which is what makes this probe free):

1. **`notExpressible` for `renders` and `mixes_in` -> REFUSED, 2 refutations.**
   `clause 6 FAIL — ... 2 declared not-expressible, 2 REFUTED by grammar · refuter: grammar
   vocabulary READ, 321 node types`.
2. **The same two as `count: 0` + `verdict: "produced"` -> ACCEPTED.**
   `clause 6 ok — every one of the 14 syntactic kinds is PRODUCED with a count, or declared NOT
   EXPRESSIBLE ...`
3. **One kind deleted from `__byKind` -> REFUSED.**
   `clause 6 FAIL — ... 1 of 14 syntactic kind(s) are NOT ANSWERED FOR at all: decorates`.

Arm 3 is the negative control: without it, "clause 6 ok" could be a guard that accepts anything.
Arms 1 and 2 together are the discrimination that matters — the same two zeros are refused under one
verdict and accepted under the other, so the verdict is what the gate reads, not merely the presence
of a key.

The resulting ruling for both zeros is `verdict: "produced"`, `count: 0`, with the reason naming what
the refuter's candidate actually IS. That is the same shape php (`renders`), java (`renders`,
`part_of`) and powershell (`renders`) already publish, and it is the state the gate has for "the
construct family exists, the analyzer emits nothing for it, the corpus exercises zero of it".
