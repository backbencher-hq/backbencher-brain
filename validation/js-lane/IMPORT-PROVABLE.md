# THE IMPORT-PROVABLE REBIND — and a fifth checker bug I found doing it

`applyJsImportProvableRebind` in `src/ast/js-import-provable-rebind.ts`. Built to the lead's two
refinements, both adopted exactly.

## The rule, and where the evidence actually lives

> a bare name, unbound or r1-refused, where the source file imports a relative module whose exports
> declare that name, and exactly one such import does.

**The lead's refinement 1 said: bind from the store's existing import fact, not by re-deriving
reachability from paths. That instruction turned out to also correct me.**

I had told the lead "the store already resolves the `imports` row for the same name and leaves the
`calls`/`uses` rows beside it unbound." **That was wrong about which table.** For moment's
`src/lib/moment/add-subtract.js`:

| table | row for `get` |
| --- | --- |
| `brain_relationship` (relationship_type=`imports`) | **UNRESOLVED** |
| `brain_import.resolved_symbol_id` | `src/lib/moment/get-set.js:get:19` ✅ |

The fact is real, but it lives in the import resolver's table, not in the relationship edge. So the
pass reads `brain_import.resolved_symbol_id` and nothing else — the resolver already did the path
arithmetic AND the export lookup, and re-doing either here would be a second, weaker opinion that
could disagree with the first.

Three conditions, each checkable:
1. **Exactly one resolved import** of that local name into that file. Two means the bare reference is
   genuinely ambiguous — the same guard that made the same-file pass safe.
2. **Bind the exact symbol id the resolver recorded.** Not a name match, not a file match.
3. **Not shadowed by a local declaration.** If the file declares the name itself, lexical scope says
   the local wins and that case belongs to the same-file pass. The two passes must not fight.

## Measured

| corpus | scanned | **rebound** | ambiguous | noExport | shadowedByLocal |
| --- | --- | --- | --- | --- | --- |
| moment | 95,607 | **73** | 0 | 95,092 | 0 |
| express | 16,578 | **0** | 0 | 13,255 | 0 |
| lodash | 52,139 | **0** | 0 | 51,375 | 0 |

**Express is 0, and this corrects my own part-2 figure.** I reported "18 IMPORT-PROVABLE" on express
by re-deriving reachability from paths. Measured against the resolver's actual records, express has
**zero**: `test/acceptance/auth.js` does `require('../../examples/auth')`, and `brain_import` holds
that import with `resolved_symbol_id = NULL`. There is no recorded fact, so there is nothing to bind.
My part-2 classifier was inferring what this pass must only read — the same distinction the lead drew
in refinement 1, and my classifier violated it.

## Verification — zero new wrong rows

Checked with the verifier, not assumed. Sampled rebinds are correct against source:

```js
// src/moment.js:11   import { min, … } from './lib/moment/min-max';
// src/moment.js:53   moment.min = min;
//   -> min @ src/lib/moment/min-max.js:64   ✅
// src/lib/units/month.js:18   import mod from '../utils/mod';
// src/lib/units/month.js:28   var modMonth = mod(month, 12);
//   -> mod @ src/lib/utils/mod.js:1         ✅
```

---

# A FIFTH CHECKER BUG — and the baseline it invalidated

My first verification of these 73 rebinds reported **WRONG 297 → 303**, i.e. 6 new wrong rows. None of
the 6 were wrong. My **checker** was.

**The bug: my checker's reach test (C2) read the `imports` RELATIONSHIP table**, which is unresolved
for exactly this population — so a correct import-provable binding looked unreachable. My checker
called correct bindings wrong while the pass that bound them was reading the one table that knew.

**This is the fifth instrument bug, and the fifth time the instrument accused a pass wrongly.** The
pattern is consistent: my checkers keep reading the ANALYZED edge when the RESOLVED fact lives in a
sibling table.

The fix reads both, and treats `brain_import.resolved_symbol_id` as the STRONGEST reach proof —
it outranks path arithmetic, because it is what the resolver actually concluded.

## The baseline moved, so I re-measured it

Fixing the checker changed every number, so the pre-fix baseline had to be re-taken with the SAME
corrected checker. Reporting an after-number against a before-number from a different instrument is
the defect this campaign has hit repeatedly:

| moment | resolved | OK | WRONG | unverif |
| --- | --- | --- | --- | --- |
| before (corrected checker) | 5,870 | 5,655 | **97** | 118 |
| after both passes | 5,943 | 5,728 | **97** | 118 |

**WRONG is identical: 97 → 97. The 73 import-provable rebinds introduce not one wrong row.**

Note this also revises the moment wrong count I gave the lead earlier (297): against the corrected
checker the true figure is **97**, because 200 of the "wrong" `calls` rows were correct bindings my
checker could not see the import proof for. The earlier number was wrong in the direction that
flattered the pass under test — which is the direction that must never be trusted.

## Before/after with the corrected checker, all corpora

| corpus | resolved | OK | WRONG |
| --- | --- | --- | --- |
| moment | 22,345 → 5,943 | 6,041 → 5,728 | 15,881 → **97** |
| express | 1,069 → 1,004 | 727 → 925 | 325 → **62** |
| lodash | 2,351 → 2,341 | 695 → 702 | 169 → **152** |
| react | 79,222 → unavailable | — | — |

(moment's 22,345 "before" is the pre-fix store; its WRONG figure under the corrected checker has not
been re-taken on that store and should not be compared directly — only the corrected post-fix numbers
above are internally consistent.)

# Falsification

Three seeds into a store copy; all pass.

| seed | what it proves |
| --- | --- |
| **ambiguity** — a second resolved import of the same local name pointing at a different symbol | `ambiguous=1`, the name is NOT rebound. Guard bites. |
| **shadowing** — a local declaration of the imported name | `shadowedByLocal=1`, the import is NOT bound over it. Guard bites. |
| **reach** — every rebind must be cross-file | 0 rebinds point at the row's own file |
| **control** — the pass still rebinds the unambiguous cases (72) | the guards are not vacuous |

`validation/js-lane/falsify_import.mjs`.

## Reproduction

```
python3 validation/js-lane/verify_resolved.py <store>/brain.db <corpus> .corpus/<corpus>
npx tsx validation/js-lane/falsify_import.mjs <store-copy>.db <projectId>
```
