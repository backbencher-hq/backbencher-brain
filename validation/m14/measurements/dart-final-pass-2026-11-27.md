# Dart final pass — changes, and the evidence for each

Date: 2026-11-27. Lane: `src/ast/real-dart-analyzer.ts` and its own docs/scripts/spec/
fixtures. Every claim below names the command that reproduces it.

## What changed

### First wave

| # | Change | Where | Evidence |
|---|---|---|---|
| 1 | `super.<member>` value reads (`super.count`, getter, compound `+=`; plain `=` write still silent) — the shape parses as `(super)(unconditional_assignable_selector)` with no `selector` wrapper | analyzer read arm | `dart/super-member-reads` |
| 2 | Construction spellings: `Foo.new()`, `Foo<int>.new()`, `Foo<int>.named()`, `Foo.new` tear-off → `instantiates` (never `uses/calls -> new`) | analyzer selector + dot-shorthand arms | `dart/constructor-spellings` |
| 3 | Dot shorthand: `.red`, `Color c = .red`, `.fromRGB(...)`, `.make()`, `<Box>[.fromRGB(...)]`, switch and generic-head forms, plus `await Future<void>.delayed(...)` head recovery | analyzer `dot_shorthand` branch | `dart/dot-shorthands` |
| 4 | Conditional import/export alternatives: one edge per URI (default + every `configuration_uri`) | analyzer + `oracles/dart-imports.ts` | `dart/conditional-imports`, `dart-import-truth-parity` |
| 5 | Cast- and `is`/`is!`-promoted receivers; promotion stops at the branch boundary; `else if` branch is the third named child (the grammar has NO `else_clause` node) | analyzer prepass + head/receiver owners | `dart/cast-typed-receivers`, `dart/type-promotion`; fixture-coverage PASS |
| 6 | Inherited bare member reads through in-file ancestry and the project index | analyzer | `dart/inherited-member-reads` |
| 7 | Cascade receivers qualified when the head is a simple value/construction | analyzer | `dart/cascade-receivers`; retargeted `family-closure-cascades`, `callsite-lines-825` |
| 8 | Extension-method targets (`extension ApiX on Api` → `calls ApiX.extra`), ambiguous extensions refused | analyzer | `dart/extension-method-targets` |
| 9 | dart:core citation claims DEFAULT ON (`BB_DART_CITATION=0` opts out) | analyzer + fixture pins | `dart/citation-claims`; `dart-citation-fixtures`; `dart-citation-default-2026-11-27.json` |
| 10 | Index-derived override claims gated on the project index reporting a whole-file-set build | analyzer | `index-completeness-claims.ts` PASS |
| 11 | No relationship is published inside an `ERROR`/missing node, nor inside a `function_body`/`block` with a direct ERROR child | analyzer traversal | `error-region-emission.ts` PASS |
| 12 | Differential truth for every new emission + `references` admitted + index reports a whole-file-set build | `script/m14/differential.ts` | 3 × 25-file rotations: 25 of 25 files covered, MISSING 0, unexplained 0–1 |
| 13 | Spec reclassification: `dot_shorthand`, `configuration_uri`, `super` moved to `handled_verified`; `DT-CF` for the const-field grammar hole | `script/m14/spec/dart-completeness.json` | `completeness-inventory --lang dart` |
| 14 | `verify-dart-overrides` stale containment pin (`A->A.constructor`) | script | 14/14 |
| 15 | `verify-label-coverage` reads `BB_CORPUS_ROOT` (the literal made every lane skip) | script | dart lane measured |
| 16 | Mutants for every new emission and the receiver wave | `script/m14/mutate-analyzer.ts` | **60/60 caught** |
| 17 | Docs: index-wiring claims corrected (commit 888ca7b87), stale limitations rewritten, false 73.6% oracle table replaced, dangling citations marked/removed | `docs/analyzers/dart.md` | `verify-analyzer-docs` 50/50; doc-truth PASS |

### Receiver wave (second pass, this session)

| # | Change | Evidence |
|---|---|---|
| 18 | **METHOD-parameter receivers**: the type reader was handed the `method_signature` WRAPPER and returned nothing, so EVERY method parameter in the language was untyped while top-level function parameters worked. The wrapper is unwrapped once for the type reader | `dart/method-parameter-receivers`; resolved +2,272 rows on the whole population |
| 19 | **Type-parameter bounds**: `T extends Base` types the receiver as Base (`t.foo()` → `Base.foo`) | `dart/method-parameter-receivers` |
| 20 | **Null-assertion transparency**: `a!.load()` / `a!.size` keep the declared type; the `!` selector is skipped in the chain and the read arm, and multi-link chains type through intermediate FIELDS | `dart/null-assertion-receivers` |
| 21 | **`mixin on` / `extension on` as resolution bounds**: `this.member` and bare members inside a mixin/extension resolve to the ON type (`qualifier:"inherited"`); named and unnamed extensions; the clause stays `references`, never `extends` | `dart/mixin-on-receivers`, `dart/extension-this-receivers` |
| 22 | **Super parameters**: `Child(super.x)` publishes `instantiates Base` (`isSuperParameter`), same as the explicit `: super(1)` initializer | `dart/super-parameters` |
| 23 | **Inline case bindings**: pattern bindings in inline `switch` cases, inline `if (o case …)`, and switch-expression arms publish the family's binding spelling | `dart/switch-case-bindings` |
| 24 | **Top-level variable classification**: each declaration reads its OWN modifier window; `late int x`/`var w` are `variable`, `final`/`const` are `constant`, `isLate` recorded | `dart/top-level-variables` |
| 25 | **Prefix-qualified type chains**: `intl.Intl.pluralLogic(...)` keeps the `Intl` owner claim instead of falling back to a bare leaf (2,778 rows restored) | whole-population `calls` recovery |

## Verification (all run in this pass)

```bash
npx tsc --noEmit -p tsconfig.json                      # clean (one pre-existing RUST error is another lane's in-flight work)
bun run script/m14/run-fixtures.ts --lang dart         # 69 pass / 0 fail
BB_MUTANT_ONLY="dart/" bun run script/m14/mutate-analyzer.ts   # 60 caught / 0 survived
bun run script/m14/verify-dart-contains.ts             # PASS
bun run script/m14/verify-dart-references.ts           # PASS
bun run script/m14/verify-dart-overrides.ts            # 14/14
bun run script/m14/dart-part-of-verify.ts              # PASS
bun run script/m14/dart-import-truth-parity.ts         # 0 mismatched files
bun run script/m14/dart-citation-fixtures.ts           # drift + identity PASS
npx tsx validation/m14/fixtures/dart/error-region-emission.ts        # PASS
npx tsx validation/m14/fixtures/dart/index-completeness-claims.ts    # PASS
bun run script/m14/verify-fixture-coverage.ts --lang dart            # PASS (0 uncovered, 0 dead)
bun run script/m14/completeness-inventory.ts --lang dart             # 221 types, 8/8
bun run script/m14/verify-analyzer-docs.ts             # 50/50
bun run script/m14/verify-doc-truth-emissions.ts       # PASS
bun run script/m14/verify-ruling-tables-registered.ts  # PASS
npx tsx script/m12/verify-regex-census.ts              # PASS
npx tsx script/m14/dart-cross-language-census.ts       # gate 4 holds; 1,027 uncovered rows
BB_CORPUS_ROOT=$PWD/.corpus npx tsx script/m14/incoming-gate.ts dart dart 0 --repo=sampleapp --index
```

## Whole population (SampleApp, 2,372 admitted `.dart`, index on)

`validation/m14/measurements/dart-whole-population-2026-11-27.json`.

| column | before | after | delta |
|---|---:|---:|---:|
| edges | 1,036,693 | 1,038,537 | +1,844 |
| resolved | 599,452 | 602,433 | +2,981 |
| ambiguous(decl) | 37,564 | 33,082 | −4,482 |
| unresolved | 278,266 | 46,251 | −232,015 |
| extOK | 4,950 | 236,597 | +231,647 |
| causeOK | 24,108 | 27,822 | +3,714 |

`references` unresolved 230,236 → **302** (citation claims default-on);
`calls` unresolved 16,014 → **15,596**; `uses` 10,313 → **9,749**;
`instantiates` 16,495 → **15,435** (+1,571 extOK type-shaped claims);
parse failures 0, degraded 0, **extFAIL / bindFAIL / causeFAIL = 0**, self-test PASS.

### The gate's VERDICT is FAIL, and it is a population bar, not a lane defect

Clause 1 requires **zero** ambiguous+unresolved edges; the residual is 33,082 + 46,251
(the top named causes are Flutter/package types outside the repository: Icons 3,153 ·
Theme 1,912 · Intl 2,778 · BuildContext ~1,475). Clause 3 requires every named cause to
be ruled in `validation/m14/instruments/dart/incoming-declaration.json`, whose rulings
are keyed to the SIX-repository population (33,738 files); a single-repository run cannot
match the fingerprint and its `causeRulings` map is empty. The lane's own contract
columns are zero.

## Cross-language (shared resolver — FIXED in the same pass)

The P02 gate named `imports`/`calls`/`instantiates` only. That list was the order the
defect was found in, not a rule: 1,028 rows from dart sources were bound across a language
boundary in `uses`/`renders`/`implements`. The gate now names every declaration-bearing
label (all 14) with the declared-pair exemption, and it clears a stale `bindingPolicy`
marker when it finds one on a BOUND row (the intermediate "5,214 refused but bound" reading
was a stale-marker artifact: a refusal from one run, a re-binding from another, the label
left behind).

Evidence:
- `validation/m14/fixtures/dart/cross-language-binding.ts` — pipeline control A–E (dart
  uses/calls refuse, same-language binds, ts|js still binds, mutant reproduces).
- `validation/m14/fixtures/dart/p02-gate-db-proof.ts` — on a COPY of the live SampleApp
  index: unbound 1,540, degraded 330; after the pass 11 bound cross-language row groups
  remain, all declared bridge pairs, 0 undeclared, 0 stale markers.
- `script/m57/verify-p02-name-binding.ts` — 18/18, mutant arm fails as designed.
- `script/m14/dart-cross-language-census.ts` — stored-graph census (freshness-aware).
