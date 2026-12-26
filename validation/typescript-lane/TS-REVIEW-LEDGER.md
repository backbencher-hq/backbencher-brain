# TypeScript analyzer — full review ledger

Status: **REVIEW ROUND 2026-12-26 — IN PROGRESS** (review + first fix wave)
Scope: `src/ast/real-typescript-analyzer.ts`, the TypeScript store-side resolution passes,
TypeScript cross-language bridges, fixtures, docs and lane evidence.
This file is the durable tracking record. Every issue gets an id, a description, the issue
itself (evidence), a fix state and the commit that resolved it.

Review branch: `typescript-review-2026-12-26`. Review evidence pages:
`validation/typescript-lane/review-2026-12-26/lane-A-core.md` (core semantics probes) and
`lane-B-store-xlang.md` (store / cross-language / verify). Probe scripts: `.../scratch/p1..p4.ts`.

## Legend

- State: `OPEN` — not fixed; `FIXED` — fixed and verified; `WONTFIX` — rejected with reason;
  `BLOCKED` — cannot be fixed in this lane.
- Severity: `P0` wrong edge / contract break · `P1` real recall or honesty defect ·
  `P2` coverage gap / missing feature · `P3` hygiene / doc truth.

## Issues

| ID | Sev | Area | Description | Issue (evidence) | State | Fix commit |
| --- | --- | --- | --- | --- | --- | --- |
| TS-R-001 | P1 | store wiring | `applyTypeScriptAliasRebind` and `applyTypeScriptFieldAccessRestore` are not wired into `parallel-indexer.ts` post-processing — only `script/apply-guards.ts` calls them | `parallel-indexer.ts:18` imported only `applyTypeScriptLibExternalDeclaration`; grep for both returned 0 hits | FIXED | wired in `runPostProcessing`: alias before TS lib externals, field-access restore after gates (see commit) |
| TS-R-002 | P1 | store guard | `super-self-binding-refusal.ts` has no TypeScript row; 1,884 `super.*` self-edges bound to same-class declarations remain in the store | `RECEIVER_EVIDENCE` table supported kotlin/java only; probe `super.ts` emits `calls dispose->dispose` with `calleeExpression: "super.dispose"` | FIXED | added `typescript`/`tsx` rows using `calleeExpression LIKE 'super.%'`; called with langs `["kotlin","java","typescript","tsx"]`; synthetic DB test: self-edge withdrawn, parent dispatch kept |
| TS-R-003 | P1 | correctness | Criterion 7: recorded wrong-rate stale; 32 alias nested picks + 1 index-signature override | `TYPESCRIPT-CERTIFICATION-RECONCILIATION.md` §4 | OPEN | alias nested-pick fix landed (commit 2a751e755); re-measure needs the store (not in worktree) |
| TS-R-004 | P2 | calls/filter | `console?.log(...)` optional-chaining spelling not filtered; emitted `calls -> log` with unresolved receiver | probe `p1.ts` consoleOpt pre-fix `calls:f->log[UR]`; `isTypeScriptBuiltinCall` normalized whitespace only | FIXED | `isTypeScriptBuiltinCall` also normalizes `?.` before the builtin-set test; probe now emits nothing |
| TS-R-005 | P2 | decorates | Qualified decorator targets emitted as full text (`ns.Decorator` / `@ns.Decorator()`) instead of name leaf → unresolvable | probe `p1.ts` decoratorQualified pre-fix `decorates:A->ns.Decorator`; `extractDecoratorName` returned `callee.text`/`child.text` | FIXED | returns the property leaf; probe now `decorates:A->Decorator`, matching docs ("target = name leaf") |
| TS-R-006 | P1 | symbols | Object-literal method members lost when initializer is wrapped in `as const` / `satisfies C` — no symbol, no `contains`, calls unattributed | probe `p4.ts` asConst/satisfiesObj pre-fix: only `constant:o`, no `method:m`; descent only checked bare `object` | FIXED | added `unwrapValueWrappers` and used in `extractVariables` descent + function-body W1 descent; probe now emits `method:m@o` and `contains o->m` |
| TS-R-007 | P3 | cross-language | FFI DECLARATION host check did not fall back to the language family, so a NAPI/`.node` boundary in `.tsx`/`.mts`/`.cts` was skipped | `cross-language-bridges.ts` FFI loop `!decl.hosts.includes(language)`; route arms already used `famLang` | FIXED | added `famLang = family(language)` fallback in the FFI declaration loop |
| TS-R-008 | P3 | docs truth | `docs/analyzers/typescript.md` calls row says `super` call publishes NO edge and builtin filter includes `super`; actual: `super.m()` emits a `calls` leaf row with unresolved receiver (store withdraws self-edges) | `isTypeScriptBuiltinCall` only filters a bare `super`; probe `super.ts` emitted `calls dispose->dispose` | FIXED | docs clarified: bare `super` filtered; `super.m()` publishes leaf without owner; store super-refusal withdraws own-member bindings |
| TS-R-009 | P3 | uses/references | Module-level value reads (`const x = f`, `const e = E.A`, `const b = props.a`) emit no `uses`/`references` edge — `currentSymbol` is null at module level | probe `p4.ts` moduleUse/moduleEnumUse/moduleObjUse: empty RELS | FIXED | usage pass falls back to the file-level sentinel `(file)` actor (metadata.fileLevel/scopeName set by the terminal tag pass); probe now emits `references (file)->f`, `references (file)->E`, `uses (file)->A`, `references (file)->props`; fixtures 130/0 |
| TS-R-010 | P3 | types | `class C implements I<string>` emits a spurious `references: I->I\0T` self-reference (type parameter leaked into type-argument reference target) | probe `p3.ts` typeParamLeak: `references:"I"->"I\u0000T"` | WONTFIX | not a defect: the `<caller>\u0000<binding>` target is the documented D7 local-binding spelling (see `applyLocalBindingSpellings` / docs §"BINDING SPELLING"); the binding claim verifies it, the store does not name-match it |
| TS-R-011 | P3 | symbols | `export { x as default }` recorded as `exports -> default` with `ExportInfo.isDefault:false` although it IS the default export form | probe `p2.ts` exportAliasDefault | FIXED | `isDefault: exportName === "default"` on the export_clause specifier; probe now shows `isDefault:true` |
| TS-R-012 | P3 | symbols | Anonymous `export default class {}` yields a method symbol but no class symbol/name | probe `p2.ts` anonDefaultClass: `SYMS: method:m` only | WONTFIX | consistent with the family contract pinned in `arrow-contracts-and-exports` (an anonymous default export has no nameable symbol); the export payload is recorded |
| TS-R-013 | P3 | calls | `namespace N { export function f(){} }` then `N.f()` emits a call with `typescriptUnresolvedReceiver` and no owner; store cannot bind through the namespace | probe `p3.ts` namespaceCall: `calls:(file)->f[UR]` | OPEN | give a namespace-qualified call to an in-file namespace member an owner |
| TS-R-014 | P0 | regression (caught by second-pass probe) | The TS-R-009 file-level fallback made DECLARATION names emit spurious `(file)` edges: `enum E` → `references (file)->E`, `interface A` → `uses (file)->A`, `type B` → `uses (file)->B` | `second-pass-b.ts` R009-ifaceOnly / R009-typeAliasOnly / R009-enumOnly showed the extra rows | FIXED | declaration-name skip extended to enum/interface/type-alias/namespace/module/type-parameter names in both the identifier and type_identifier branches; probe now clean, fixtures 130/0 |
| TS-R-015 | P0 | regression (caught by probe p17) | A parameter binding's identifier sits in the grammar's `pattern` field (not `name`), so the TS-R-014 declaration skip did not cover it and ambient/overload signatures emitted `references (file)->a` for a parameter named `a` | probe `p17.ts` ambientParam/overloadSigParam before fix | FIXED | declaration skip also checks `pattern`; probe now emits only the real type usage; fixtures 130/0 |
| TS-R-016 | P1 | store wiring | Bounded/incremental path (`runBoundedPostProcessing`) called none of the TS store passes (alias, field-access restore, i13, lib externals, super); only the full path did, so a `--changed` refresh left them unapplied | lane-B TS-B-008; `grep` on bounded path = 0 hits | FIXED | the five passes added to the bounded path in the same relative order as the full path (i13 -> alias -> lib -> field-access restore -> super); each idempotent |
| TS-R-017 | P2 | tsx routing | Store identity gates compared `fileLang === "typescript"` / `["php","typescript"].includes(fileLang)` and forgot `tsx` (engine returns language `tsx` for `.tsx`): `.tsx` calls got no `:site:<offset>` identity (same-line calls collide) and declarations didn't match by offset | lane-B TS-B-010; `parallel-indexer.ts:8338,8781` | FIXED | both gates include tsx |
| TS-R-018 | P2 | cross-language | TSX API endpoints, data models, ORM entities, API-call relationships and data-flow detection skipped because switches only listed `javascript`/`typescript` | lane-B TS-B-011; `cross-language-symbol-discovery.ts:109/217/3283`, `cross-language-relationship-mapper.ts:205`, `data-flow-analyzer.ts:553/767` | FIXED | `case "tsx"` added to all five switches |
| TS-R-019 | P2 | store guard | `applyI13ScopingRefusal` was wired only into `parallel-indexer.ts`, never into `script/apply-guards.ts`, so the standalone guard runner left i13 refusals unapplied | lane-B TS-B-009; `grep applyI13ScopingRefusal script/apply-guards.ts` = 0 hits | FIXED | added to apply-guards.ts before the alias arm |
| TS-R-020 | P3 | docs | docs/analyzers/typescript.md carried a stale fleet regex-census sentence ("php 3, ruby 3, powershell 1, swift 1"); checked-in regex-census.json is `totalRegexUsages: 4`, only `real-ruby-analyzer.ts` | lane-B TS-B-013; `validation/m12/results/regex-census.json` | FIXED | doc cites the actual census and notes the old breakdown is stale |
| TS-R-021 | P3 | performance | `applyI13ScopingRefusal` re-reads every indexed file and walks the corpus for `.d.ts` on every post (no cache/mtime) | lane-B TS-B-012; `typescript-i13-scoping-refusal.ts:200-218` | OPEN | cache ambient/global sets by corpus+hash or read only `.d.ts`/ambient files |
| TS-R-022 | P2 | heritage | Anonymous class expression with a heritage clause loses the `extends`/`implements` edge — `const C = class extends Base {}` emits no `extends` and `const C = class implements I {}` no `implements`; the JS twin emits `extends:A->Base` for the identical shape | probe `second-pass-l.ts` anonClassExprExtends/anonClassExprImplements (compare `js-twin2.ts`); TS heritage comes from class symbols' metadata and an anonymous class has no symbol | OPEN | emit heritage from the anonymous class expression's binding name (and `implements`); pin a fixture |
| TS-R-023 | P3 | references | Object-literal shorthand at module level (`const obj = { h }`) emits no reference edge to `h`, although destructuring/array shorthand does | probe `second-pass-m.ts` objLiteralModule | OPEN | check whether the shorthand-property identifier is skipped as a declaration-looking name |

## Review areas

1. **core** — `real-typescript-analyzer.ts` semantics (symbols, relationships, scope,
   type inference, framework detection, builtin filters, unresolved-receiver withdrawal).
2. **store** — `typescript-alias-rebind.ts`, `typescript-field-access-restore.ts`,
   `typescript-lib-external-declaration.ts`, `typescript-i13-scoping-refusal.ts`,
   `super-self-binding-refusal.ts`, wiring in `parallel-indexer.ts` / `script/apply-guards.ts`,
   post-pass ordering and interaction.
3. **xl** — TypeScript cross-language bridges (`cross-language-bridges.ts`,
   `cross-language-evidence.ts`, `binding-resolution.ts`, route/HTTP linking, tsx/jsx routing,
   framework bridges) and TS↔JS/Python/etc. relationships.
4. **verify** — fixtures, gates, scripts, docs and evidence truth; lane reproductions.

## Verification commands

```
bun run script/m14/run-fixtures.ts --lang typescript       # 130 pass / 0 fail (baseline)
npx tsc --noEmit                                            # clean
npx tsx script/m14/incoming-gate.ts typescript ts,tsx,mts,cts 0
npx tsx script/m14/axis-b-type-coverage.ts
npx tsx script/verify/run.ts --tier pr
```

## Verified state (2026-12-26)

- `bun run script/m14/run-fixtures.ts --lang typescript` → 130 pass / 0 fail (before and after fixes).
- `npx tsc --noEmit` → clean after fixes.
- Probes `p1-p4.ts` re-run confirm TS-R-004, TS-R-005, TS-R-006 fixed.
- Synthetic SQLite test confirms the super guard withdraws TS super self-edges, keeps parent dispatch, leaves `this.`.
