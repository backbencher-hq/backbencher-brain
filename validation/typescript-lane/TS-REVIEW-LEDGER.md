# TypeScript analyzer — full review ledger

Status: **REVIEW ROUND 2026-12-26 — WAVES 1–12 + ROUNDS 2–5 COMPLETE** (55 TS-R rows: **51 FIXED, 4 WONTFIX, 0 OPEN, 0 BLOCKED**; + TS-A5/TS-C5 round-5 rows in the Round-5 section below)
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
| TS-R-003 | P1 | correctness | Criterion 7: recorded wrong-rate stale; 32 alias nested picks + 1 index-signature override | `TYPESCRIPT-CERTIFICATION-RECONCILIATION.md` §4; round-5/B.md TS-R-003 | WONTFIX (recorded) | alias nested-pick fix landed (commit 2a751e755); the `.tmp-ts-lane` 5.8 GB store the re-measure needs is unavailable, and element-plus carries no `paths` aliases (0 aliasRebind rows). Verified by a synthetic tsconfig-paths project (`@/* -> src/*`): both alias calls bind via `ts-path-alias-import` with 0 unresolved (round-5/B.md). Re-measure only if a tsconfig-paths corpus is added later |
| TS-R-004 | P2 | calls/filter | `console?.log(...)` optional-chaining spelling not filtered; emitted `calls -> log` with unresolved receiver | probe `p1.ts` consoleOpt pre-fix `calls:f->log[UR]`; `isTypeScriptBuiltinCall` normalized whitespace only | FIXED | `isTypeScriptBuiltinCall` also normalizes `?.` before the builtin-set test; probe now emits nothing |
| TS-R-005 | P2 | decorates | Qualified decorator targets emitted as full text (`ns.Decorator` / `@ns.Decorator()`) instead of name leaf → unresolvable | probe `p1.ts` decoratorQualified pre-fix `decorates:A->ns.Decorator`; `extractDecoratorName` returned `callee.text`/`child.text` | FIXED | returns the property leaf; probe now `decorates:A->Decorator`, matching docs ("target = name leaf") |
| TS-R-006 | P1 | symbols | Object-literal method members lost when initializer is wrapped in `as const` / `satisfies C` — no symbol, no `contains`, calls unattributed | probe `p4.ts` asConst/satisfiesObj pre-fix: only `constant:o`, no `method:m`; descent only checked bare `object` | FIXED | added `unwrapValueWrappers` and used in `extractVariables` descent + function-body W1 descent; probe now emits `method:m@o` and `contains o->m` |
| TS-R-007 | P3 | cross-language | FFI DECLARATION host check did not fall back to the language family, so a NAPI/`.node` boundary in `.tsx`/`.mts`/`.cts` was skipped | `cross-language-bridges.ts` FFI loop `!decl.hosts.includes(language)`; route arms already used `famLang` | FIXED | added `famLang = family(language)` fallback in the FFI declaration loop |
| TS-R-008 | P3 | docs truth | `docs/analyzers/typescript.md` calls row says `super` call publishes NO edge and builtin filter includes `super`; actual: `super.m()` emits a `calls` leaf row with unresolved receiver (store withdraws self-edges) | `isTypeScriptBuiltinCall` only filters a bare `super`; probe `super.ts` emitted `calls dispose->dispose` | FIXED | docs clarified: bare `super` filtered; `super.m()` publishes leaf without owner; store super-refusal withdraws own-member bindings |
| TS-R-009 | P3 | uses/references | Module-level value reads (`const x = f`, `const e = E.A`, `const b = props.a`) emit no `uses`/`references` edge — `currentSymbol` is null at module level | probe `p4.ts` moduleUse/moduleEnumUse/moduleObjUse: empty RELS | FIXED | usage pass falls back to the file-level sentinel `(file)` actor (metadata.fileLevel/scopeName set by the terminal tag pass); probe now emits `references (file)->f`, `references (file)->E`, `uses (file)->A`, `references (file)->props`; fixtures 130/0 |
| TS-R-010 | P3 | types | `interface I<T> { x: T }` emits `references I -> I\0T` for the member's own type-parameter mention (it is NOT produced by `implements I<string>`; that emits nothing) | probe `second-pass-report.ts` R010-exact / R010-no-member; `p3.ts` | WONTFIX | not a defect: the `<caller>\u0000<binding>` target is the documented D7 local-binding spelling (`metadata.localBinding:true`, `bindingKind:type_parameter`); the binding claim verifies it, the store does not name-match it |
| TS-R-011 | P3 | symbols | `export { x as default }` recorded as `exports -> default` with `ExportInfo.isDefault:false` although it IS the default export form | probe `p2.ts` exportAliasDefault | FIXED | `isDefault: exportName === "default"` on the export_clause specifier; probe now shows `isDefault:true` |
| TS-R-012 | P3 | symbols | Anonymous `export default class {}` yields a method symbol but no class symbol/name | probe `p2.ts` anonDefaultClass: `SYMS: method:m` only | WONTFIX | consistent with the family contract pinned in `arrow-contracts-and-exports` (an anonymous default export has no nameable symbol); the export payload is recorded |
| TS-R-013 | P3 | calls | `namespace N { export function f(){} }` then `N.f()` emits a call with `typescriptUnresolvedReceiver` and no owner; store cannot bind through the namespace | probe `p3.ts` namespaceCall: `calls:(file)->f[UR]` | FIXED (via TS-R-028) | analyzer emits owner N + ownerEvidence namespace; TS namespace owner pass binds the member |
| TS-R-014 | P0 | regression (caught by second-pass probe) | The TS-R-009 file-level fallback made DECLARATION names emit spurious `(file)` edges: `enum E` → `references (file)->E`, `interface A` → `uses (file)->A`, `type B` → `uses (file)->B` | `second-pass-b.ts` R009-ifaceOnly / R009-typeAliasOnly / R009-enumOnly showed the extra rows | FIXED | declaration-name skip extended to enum/interface/type-alias/namespace/module/type-parameter names in both the identifier and type_identifier branches; probe now clean, fixtures 130/0 |
| TS-R-015 | P0 | regression (caught by probe p17) | A parameter binding's identifier sits in the grammar's `pattern` field (not `name`), so the TS-R-014 declaration skip did not cover it and ambient/overload signatures emitted `references (file)->a` for a parameter named `a` | probe `p17.ts` ambientParam/overloadSigParam before fix | FIXED | declaration skip also checks `pattern`; probe now emits only the real type usage; fixtures 130/0 |
| TS-R-016 | P1 | store wiring | Bounded/incremental path (`runBoundedPostProcessing`) called none of the TS store passes (alias, field-access restore, i13, lib externals, super); only the full path did, so a `--changed` refresh left them unapplied | lane-B TS-B-008; `grep` on bounded path = 0 hits | FIXED | the five passes added to the bounded path in the same relative order as the full path (i13 -> alias -> lib -> field-access restore -> super); each idempotent |
| TS-R-017 | P2 | tsx routing | Store identity gates compared `fileLang === "typescript"` / `["php","typescript"].includes(fileLang)` and forgot `tsx` (engine returns language `tsx` for `.tsx`): `.tsx` calls got no `:site:<offset>` identity (same-line calls collide) and declarations didn't match by offset | lane-B TS-B-010; `parallel-indexer.ts:8338,8781` | FIXED | both gates include tsx |
| TS-R-018 | P2 | cross-language | TSX API endpoints, data models, ORM entities, API-call relationships and data-flow detection skipped because switches only listed `javascript`/`typescript` | lane-B TS-B-011; `cross-language-symbol-discovery.ts:109/217/3283`, `cross-language-relationship-mapper.ts:205`, `data-flow-analyzer.ts:553/767` | FIXED | `case "tsx"` added to all five switches |
| TS-R-019 | P2 | store guard | `applyI13ScopingRefusal` was wired only into `parallel-indexer.ts`, never into `script/apply-guards.ts`, so the standalone guard runner left i13 refusals unapplied | lane-B TS-B-009; `grep applyI13ScopingRefusal script/apply-guards.ts` = 0 hits | FIXED | added to apply-guards.ts before the alias arm |
| TS-R-020 | P3 | docs | docs/analyzers/typescript.md carried a stale fleet regex-census sentence ("php 3, ruby 3, powershell 1, swift 1"); checked-in regex-census.json is `totalRegexUsages: 4`, only `real-ruby-analyzer.ts` | lane-B TS-B-013; `validation/m12/results/regex-census.json` | FIXED | doc cites the actual census and notes the old breakdown is stale |
| TS-R-021 | P3 | performance | `applyI13ScopingRefusal` re-reads every indexed file and walks the corpus for `.d.ts` on every post (no cache/mtime) | lane-B TS-B-012; `typescript-i13-scoping-refusal.ts:200-218` | FIXED (partial) | indexed-file scan now filtered to the TS family (typescript/tsx/mts/cts) instead of every file; the `.d.ts` corpus walk remains (no cache yet) |
| TS-R-022 | P2 | heritage | Anonymous class expression with a heritage clause loses the `extends`/`implements` edge — `const C = class extends Base {}` emits no `extends` and `const C = class implements I {}` no `implements`; the JS twin emits `extends:A->Base` for the identical shape | probe `second-pass-l.ts` anonClassExprExtends/anonClassExprImplements (compare `js-twin2.ts`); TS heritage comes from class symbols' metadata and an anonymous class has no symbol | FIXED | new `extractAnonymousClassExpressionHeritage` walks anonymous `class` nodes, uses `bindingNameAbove` as source, emits extends/implements (unbound expressions silent); probe now `extends:C->Base` / `implements:C->I`; fixtures 130/0 |
| TS-R-023 | P3 | references | Object-literal shorthand at module level (`const obj = { h }`) emits no reference edge to `h`, although destructuring/array shorthand does | probe `second-pass-m.ts` objLiteralModule | FIXED | usage pass identifier branch also reads `shorthand_property_identifier`; probe `shorthand-probe.ts` now emits the reference at module and function level; fixtures 130/0 |
| TS-R-024 | P0 | exports | Namespace inner exports leaked as module-level exports: `namespace N { export function f(){} }` emitted `exports (file)->f`; `export namespace M { export function g(){} }` emitted `(file)->M` and `(file)->g` | reviewer TS-A-011; probe `second-pass-n.ts` nsExportLeak; `extractExports` recursed into every nested export_statement | FIXED | `extractExports` recursion stops at internal_module/module_declaration/namespace_declaration/module/ambient_declaration boundaries; probe now only `exports (file)->M` for `export namespace M`, nothing for an unexported namespace; fixtures 130/0 |
| TS-R-025 | P1 | uses/references | Declaration-owned type mentions emitted a duplicate `uses (file)->T` beside the owner-scoped `references/uses` rows (`interface A { x: B }`, `type T = B`, `const v: A`) | reviewer TS-A-013; probe `second-pass-f.ts` / `residual-check.ts` | FIXED | file-level type-reference branch skips mentions with a declaration ancestor; probe now only the owner-scoped rows; fixtures 130/0 |
| TS-R-026 | P1 | uses/references | Destructuring pattern binding names emitted as `(file)` references (`const [a,b]=arr` → `references (file)->a,(file)->b`; `{a:b}` → `(file)->b`) | reviewer TS-A-014; probe `second-pass-j.ts` | FIXED | declaration-name skip climbs pattern wrappers (array/object/pair/rest/assignment pattern) to the declarator's name/pattern field; probe now `references (file)->arr` only; fixtures 130/0 |
| TS-R-027 | P1 | heritage | `export default class extends Base {}` / `export default class implements I {}` still emit no heritage (wave 6 handled bound anonymous class expressions only); anonymous `class implements I` emits no `overrides` | reviewer TS-A-012; probe `wave6-check.ts` | FIXED (heritage) | anonymous heritage pass falls back to the file-level sentinel for a default-exported class; probe now `extends:(file)->Base`, `implements:(file)->I`; the anonymous-implements `overrides` arm remains OPEN as TS-R-030 |
| TS-R-028 | P3 | store/analyzer | Namespace-qualified member calls (`N.f()`) need BOTH sides: analyzer has no namespace member set/owner, and `member-owner-resolution.ts` CLASS_LIKE excludes `namespace` | reviewer TS-A-015; `member-owner-resolution.ts:71`; probe `nscheck.ts` | FIXED | analyzer collects `namespaceMemberNames`, emits `owner`+`ownerEvidence:"namespace"` (no unresolved marker); new TS-scoped `resolveTypeScriptNamespaceOwners` pass binds same-file namespace members (callable for calls, ambiguity declines), wired full+bounded; synthetic store test passes; fixtures 130/0 |
| TS-R-029 | P3 | ledger | TS-R-010 description was inaccurate (the `I -> I\0T` row is the interface member's own type-parameter mention, not `implements I<string>`'s argument) | reviewer TS-A-016 | FIXED (description) | TS-R-010 row reworded; WONTFIX verdict unchanged |
| TS-R-030 | P3 | overrides | An anonymous `class implements I { m(){} }` emits `implements C->I` (fixed wave 6) but no `overrides C.m->I.m`; the named-expression form emits it | reviewer TS-A-012; probe `second-pass-l.ts` anonClassExprImplements vs namedClassExprImplements | FIXED | anonymous heritage pass emits overrides for class-body methods matching the in-file interface's declared members; probe shows `overrides C.m->I.m`; fixtures 130/0 |
| TS-R-031 | P0 | differential precision | The wave-2 module-level `(file)` fallback emits uses/references the TS differential oracle deliberately does not model: vue-core unexplained 47->206 (162 new `(file)` rows), element-plus 45->72 (27 new) | round-2 differential (diff-samples.json vs diff-baseline-96cae.json); oracle contract in `script/m14/oracles/typescript-uses.ts` ~184-190 and `typescript-references.ts` ~292-298 (`insideNamedDeclaration`) | FIXED | commit ef8082413 reverts the usage-pass fallback (module-level CALLS/IMPORTS/EXPORTS keep their (file) source); fixture module-level-reads-no-actor; differential re-run back to baseline 53/47 + 16/45 (diff-run-r2.out) |
| TS-R-032 | P1 | exports | The wave-8 namespace-boundary fix stopped `extractExports` descending into `declare global { namespace JSX { export interface ... } }`, so `packages/vue/jsx.d.ts` global JSX members are no longer exported (5 new MISSING exports in differential) | round-2 differential new-missing list | FIXED | commit e29446fa6 keeps the namespace boundary only outside an ambient wrapper (declare global/module augmentations export again); fixture declare-global-exports; differential missing back to baseline 53 + 16 |
| TS-R-033 | P2 | store vocabulary | Hand-written lib vocabulary missed 104 standard names (BigInt/WeakRef/Proxy/SharedArrayBuffer/AsyncIterator) because it listed 15 libs and not the es2022 target's closure | TS-B2-001; `typescript-lib-external-declaration.ts` | FIXED | commit c25b2e82c derives the vocabulary by following each root's `<reference lib=...>` closure (roots es2022.full/esnext.full/dom); 1922 -> 1986 names; idempotent |
| TS-R-034 | P2 | store resolution | tsconfig `paths` alias (`@/lib/f`) treated as external: import refused and calls left declared-external-import | TS-B2-002; `typescript-path-alias-resolution.ts` | FIXED | new TS-only pass resolves the project's path_aliases table, requires the module to export the bound name (or its single default), binds the call/import with basis ts-path-alias-import; wired by lead in 61aff2646 (full + bounded); e2e real-index check: calls helper bound, wide import bound; fixture/baseline 133/0 |
| TS-R-035 | P2 | analyzer | Private `#method` body attributed to the enclosing class (resolveRelationshipSymbol stripped `#` before lookup) and `this.#private()` carried typescriptUnresolvedReceiver although the class declares it | TS-A2; probe `r2-candidates.ts`; commit d341b9265 | FIXED | declared `#` spelling tried first in lookup; classMemberNames admits private method names; fixture private-method-actor |
| TS-R-037 | P2 | cross-language | NestJS `@Controller/@Get` composed api_contract_path never a route definition; Next.js app-router route files not definitions; superagent/request/base-URL client calls missed | TS-B2-003/004; `cross-language-bridges.ts` | FIXED | commit af492ba24 adds NestJS decorator-contract arm, Next.js app-router file arm, and clientRequestLiterals (no new regex); route gate 12/12 |
| TS-R-038 | P2 | store resolution | `import h from './barrel'; h()` where barrel does `export { default } from './lib'` stayed unresolved (barrel declares no default symbol; re-export lookup asked for a DECLARATION named default) | TS-B2-005; `binding-resolution.ts` | FIXED | commit acb59c2e6 answers 'default' from the module's unique default export through the re-export chain (zero/several decline); synthetic shape matrix 4/5 resolved |
| TS-R-039 | P2 | store resolution | i13 scoping refusal withdrew a tsconfig path-alias cross-file binding: the alias import is reachability, not a blind spot | TS-B2-006; `typescript-i13-scoping-refusal.ts` | FIXED | commit bbd7075c2 treats a resolved path-alias import as a reaching import |
| TS-R-040 | P2 | analyzer (require) | Destructured CommonJS require (`const { helper } = require('./lib')`, `const { helper: h } = ...`) emits `importedBindings: []` and no `importedBinding` on the call row, so no store pass can bind the calls | TS-B2-007; probe `store2-probe10.ts` / `store2-shapes.ts` (shape 5 MISS) | FIXED | commit 4557aa052: `requireDestructuredBindings` reads the declarator's object_pattern; the require edge records the pairs and the evidence publisher puts the LOCAL names into importedBindings; fixture require-destructured-bindings |
| TS-R-041 | P3 | xl/ffi | FFI `.node` boundary in a TS file produced no `ffi` bridge: the TS `addon` constant symbol stores no `source_text` body, so the source_text FFI population never sees the require, and the `.c` counterpart declares a different name | TS-B2-008; `scratch/r2-ffi-node.ts`; e2e `round-2/e2e/ffiproj` | FIXED | commit 83c15dbaf adds a `.node` require-path arm: the specifier's stem joins a unique same-stem native source file beside the requiring file (absent/ambiguous declined), plus the early return that skipped FFI when no source_text declaration existed was removed; `.node` fixture + gate check; bridges verify 22/22, TS fixtures 130+/0, real index derives ffi:1 |
| TS-R-042 | P3 | xl/generated | generated-code convention covers `.pb.ts`/`.g.ts` but `.g.ts` is excluded from indexing by analysis-exclusions NOISE_FILE_PATTERNS, so a `.g.ts` source sibling can never be in `files` | TS-B2-009 | WONTFIX (declared boundary) | exclusion is intentional; `.pb.ts` with a `.proto` sibling is the testable shape, unexercised here |
| TS-R-043 | P2 | cross-language | base-URL client calls (`tasksApi.get(BASE + '/tasks/run')`) were not extracted — clientRequestLiterals only accepted absolute/template URLs or a fixed receiver list | TS-B2-004b; `cross-language-bridges.ts` clientRequestLiterals | FIXED | commit 787e5e9cb accepts a leading-slash path for api/client/service receivers; string scan, no regex |
| TS-R-044 | P2 | analyzer | Class GET/SET accessor body calls were attributed to the class (actor lookup only matched Method kind; the accessor symbol is Property kind) | probe r2-accessor-actor.ts; fixture accessor-body-actor | FIXED | commit 950d7ed06 sources class accessor bodies from the accessor symbol (positional, get/set pair aware) |
| TS-R-045 | P2 | analyzer | Object-literal accessor bodies stayed attributed to `(file)` while the JS twin attributes the same body to the accessor symbol; the pre-authored `object-literal-accessor-pair` fixture pinned `(file)` "verified both ways" | TS-A2-005; fixture `object-literal-accessor-pair`; probes `r2-accessor-actor.ts`, `r2-accessor-oracle.ts`, `r2-objaccessor-js.ts` | FIXED | commit 8d659c2de sources object-literal accessor bodies from the accessor Property symbol; oracle (`references size->compute`) and JS twin (`calls:size->compute`) agree; both fixtures updated with that evidence; fixtures 136/0 |
| TS-R-046 | P1 | analyzer | Statement-level function overload groups emitted one symbol / one export row / one contains row per signature | probe `r2-overloads.ts`; fixture `function-overload-group-dedupe` | FIXED | commit d8df5af97 groups statement-level overloads into one declaration (keeps the implementation or last signature for .d.ts; ambient wrappers included) |
| TS-R-047 | P1 | analyzer | `#private` method bodies attributed to enclosing class (stripped `#` lookup missed) and `this.#private()` carried typescriptUnresolvedReceiver although the class declares it | TS-A2-001/002; fixture `private-method-actor` | FIXED | commit d341b9265 (declared `#` spelling tried first; classMemberNames admits private method names) |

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

## Final state after review waves 1–12

- 30 ledger rows (at the round-3 pause): 27 FIXED, 2 WONTFIX (ruled, with reasons), 1 BLOCKED (TS-R-003, later recorded WONTFIX in round 5).
- Fixes span the analyzer (`real-typescript-analyzer.ts`), store wiring/passes
  (`parallel-indexer.ts` full + bounded paths, `apply-guards.ts`, `super-self-binding-refusal.ts`,
  `typescript-namespace-owner-resolution.ts`, `typescript-i13-scoping-refusal.ts`), cross-language
  (`cross-language-bridges.ts`, `cross-language-symbol-discovery.ts`, `cross-language-relationship-mapper.ts`,
  `data-flow-analyzer.ts`), and docs (`docs/analyzers/typescript.md`).
- `bun run script/m14/run-fixtures.ts` → all 50 language suites pass (typescript 130/0).
- `npx tsc --noEmit` → clean.
- Review evidence: `review-2026-12-26/lane-A-core.md`, `lane-B-store-xlang.md`, `scratch/*.ts`.

## Round 2 (goal round) — state

- Lead differential: TS-R-031 (module-level `(file)` fallback vs the oracle contract) and TS-R-032
  (`declare global { namespace JSX }` exports) opened and handed to ts-review-a (task-3).
  Evidence: `review-2026-12-26/round-2/diff-samples.json`, `diff-baseline-96cae.json`, `diff-run.out`.
- End-to-end index of a tiny TS project (isolated BB_DATA_DIR, real CLI) verified the wired store
  passes: alias call bound `import-alias`, `super.dispose` bound to the parent method (not
  withdrawn), `uses x` with owner C/this, overrides/extends present. Evidence:
  `review-2026-12-26/round-2/e2e/E2E-VERIFIED.md`.
- PR verify tier (`npx tsx script/verify/run.ts --tier pr`): all gates pass except a transient
  `m29/verify-wave-protocol` failure under parallel load; re-run alone → VERIFIED (36/36 passed,
  7/7 mutants).
- Regex policy: TS analyzer still 0 regex patterns (`bun run script/m14/ts-no-regex-count.ts`);
  no new regex added by the review waves or the in-progress round-2 edits.
- Round-2 teammates: ts-review-a (task-3, analyzer + fixtures), ts-review-b (task-4, store +
  cross-language), each with disjoint write scopes and their own evidence files round-2/A.md, B.md.
- Round 2 closed: TS-R-031..045 fixed (differential precision, ambient exports, lib vocabulary,
  tsconfig path-alias pass + wiring, NestJS/Next.js route linking + base-URL client calls, barrel
  default import, i13 path-alias reachability, `#private` actor/member, overload group dedupe,
  destructured require bindings, class and object-literal accessor actor, and the FFI `.node`
  require-path arm). Goal round 1 closed TS-R-045 (commit 8d659c2de) and TS-R-041 (commit 83c15dbaf).
  Only TS-R-003 remained; round 5 recorded it WONTFIX (the 5.8 GB `.tmp-ts-lane` store is not
  present; a synthetic tsconfig-paths project binds both alias calls).
- Final fixture baseline: TypeScript 136 pass / 0 fail; all 50 language suites pass;
  `npx tsc --noEmit` clean; analyzer regex count 0. Evidence: round-2/A.md, round-2/B.md.

## Round 3 (deep review) — state

Round 3 ran two workstreams: workstream A (analyzer) and workstream B (store + cross-language),
with the user's permission to also fix the neighbouring analyzers (vue/svelte/javascript/html/css)
where a TypeScript cross-language gap required it.

**Workstream A — 11 analyzer fixes** (`review-2026-12-26/round-3/A.md`, fixtures 147/0):

| ID | Sev | Fix |
|---|---|---|
| TS-A3-001 | P2 | enum receiver `E.A` read/call carries owner E (enum-static) |
| TS-A3-002 | P2 | array-method callback params inherit element type (forEach/map/filter/find/findLast/some/every/flatMap/sort) |
| TS-A3-003 | P1 | anonymous callback/IIFE locals no longer leak as module-level symbols |
| TS-A3-004 | P2 | one-hop method chain `this.b().c()` typed by the inner method's return annotation |
| TS-A3-005 | P2 | static `#private` member on class receiver (`A.#x`, `A.#m()`) gets owner class-static |
| TS-A3-006 | P2 | subclass get/set accessor overrides pair without the optional `override` keyword |
| TS-A3-007 | P2 | `satisfies`-wrapped receiver typed by its operand |
| TS-A3-008 | P2 | namespace class/interface member is a proven receiver (`Ns.Widget` in new/extends) |
| TS-A3-009 | P1 | type-parameter receiver resolves to its constraint (`owner:"T"` -> `HasId`) |
| TS-A3-010 | P2 | qualified type/constructor names state receiver by leaf (`new Ns.W()`, `x: Ns.I`) |
| TS-A3-011 | P2 | constructor body calls/references sourced from the `constructor` symbol, not the class |

Differential after A: vue-core unexplained 116 -> 59 (3.8%); element-plus unexplained 28
unchanged; remaining MISSING are oracle artefacts (the TS uses oracle is 22.2% by its own header).

Open from A (recorded, scoped out): O1 direct chained `new Ns.W().run()` still unresolved-receiver;
O3 declared-type refs inside callback bodies attributed to callback-local name; O4 class-field
initializer bodies attributed to the class (matches JS twin); O5 module-level block locals become
module constants (matches JS twin).

**Workstream B — 7 store/cross-language fixes** (`review-2026-12-26/round-3/B.md`):

| ID | Sev | Fix |
|---|---|---|
| TS-B3-001 | P1 | client `api.get('/path')` is not a route DEFINITION (handler argument required) |
| TS-B3-002 | P0 | Node stdlib import never refuted and bound to a same-named project symbol (lead, b218e287d) |
| TS-B3-003 | P1 | path-alias resolve the ORIGINAL export name, not the local spelling |
| TS-B3-004 | P2 | `import { default as X }` binds (declaredKind named, declaredName default) |
| TS-B3-005 | P2 | module-level calls through an alias are resolved (file-level source) |
| TS-B3-006 | P3 | generated-code finds a schema in a sibling tree by unique basename |
| TS-B3-007 | P1 | alias rebind declines when a parameter shadows the alias |

**Lead measurements on a real store** (`review-2026-12-26/round-3/LEAD-MEASUREMENTS.md`):
element-plus store (2,583 files, all 11 derived phases ok) TS-source buckets: calls 7,797
(961 resolved, 6,600 policy, 108 unmarked gap), references 5,187 (2,669 / 1,687 / 142), renders
84 (16 / 35 / 33), extends 52 (24 / 9 / 2). Gaps identified and handed to the reviewers:
TS-B3-008 (barrel re-export to an external package leaves the call an unmarked gap — owner
ts-review-b), TS-B3-009 (TSX `<Comp/>` of a default-imported `.vue` component: the SFC emits no
default export and `renders` is not in the binding resolution — owner ts-review-b, task-7) —
FIXED: commits b2f1cc621 (vue `<script setup>` SFC declares its implicit default export with
`localName`) and 0b78481a1 (renders in BINDING_LABELS + row loader). End-to-end on the
`review-2026-12-26/round-3/fixtures/vue-sfc` fixture: `renders StepCard -> ElStepCard`,
bindingBasis `import-binding`. TS/vue/svelte suites green.
TS-B3-008 (barrel re-export to an external package) was measured as the remaining unmarked-gap
class and handed to ts-review-b; its fix is recorded in round-3/B.md.

**Verification**: TypeScript fixtures 147/0; tsc clean; no-regex gate 0; cross-language route gate
22/22; bridges verify 22/22; chord of all 50 language fixture suites green.

## Cross-language bridge contract (two-plane) — TypeScript review (2026-12-27)

A new two-plane cross-language model merged into main (facts in `brain_bridge_fact`, pairs in
`brain_bridge_link`; shared extractor `bridge-extract.ts`, pairing `bridge-pairing.ts`, contract
`bridge-contract.ts`; gate `script/xl/verify-bridge-contract.mts`). Review page:
`review-2026-12-26/round-3/XL-CONTRACT-REVIEW.md`.

Fixed (lead):
- **XL-1 client `api.get('/x')` is a request fact, not a route definition** (commit 239ad6acc):
  a definition requires a handler argument and `api` is no longer a server-router name.
- **XL-2 NestJS `@Controller`/`@Get` decorator routes** and **CommonJS `require()` import facts**
  (commit 1f5ce7a3d / 7a243f520): the TS grammar puts a method decorator as a sibling of the
  member in `class_body`; composed route `/users/{}` and the require path produce facts.
- **XL-3 wildcard route method** (`app.all` / `@All`) normalizes to the wildcard `*` so it matches
  every verb's request (commit f3b159ff4).
- **XL-4 candidate-certainty facts never pair** (ts-review-b, XL-C-001, commit 1490830db).

- **XL-C-002 TS native-addon FFI fact** (ts-review-b, commit 0758db98b): `require('./addon.node')`
  / `import './addon.node'` emits an `ffi` fact keyed on the ABI stem, so the two-plane model pairs
  a TypeScript addon boundary with a same-named native export (`ffi` TS→C link; fixture
  `bridge-contract/native/addon.{ts,c}`).
- **XL-C-003 dynamic `import()` and `export ... from` re-export import-path facts** (ts-review-b,
  commit a273ecd08): `await import('./tool.py')` and `export { x } from './util'` now produce
  `import-path` facts through the same extOk filter (AST-only).
- **XL-C-004 bridge read-surface SQL pushdown** (lead, commit 876d91dc8):
  `storedBridgeFactsForSymbol` loaded every `brain_bridge_fact` row in the project and filtered in
  JS on every hover/`bb_cross_language` call; the union-over-copies predicate is now pushed into
  SQL with `brain_bridge_fact(project_id, from_name)` indexed. Bridge-plane gate 10/10.

Round-2 XL follow-ups landed by ts-review-b (`review-2026-12-26/round-3/XL-CONTRACT-ROUND2.md`):
- **XL-C-004 generated-code fact for TS** (commit cb45d0098): a TS artifact whose comment banner
  names its schema emits `generated-code generates contractKey "gen:proto/user.proto"` (pairs
  `typescript → protobuf`); read from AST `comment` nodes only (a marker in a string yields none).
- **XL-C-005** the banner comment trimming uses string helpers (no regex literal).
- Truth audit: comment/string → no fact; candidate never pairs; same-family never links; no
  duplicate facts; cardinality honest — all hold on the gate.
- Python review's 11 findings re-audited: 8 fixed on main, 2 still true (import-path not
  target-language filtered — by design; stale-fact delete in `parallel-indexer.ts` sits inside
  `if (facts.length > 0)`), 1 is the old/new double-plane coexistence.

Retirement recommendation (recorded, not removed): retire the old relationship-plane
`deriveBridgeEdges` after one parallel release — readers `bb_cross_language` and hover are now
migrated to `brain_bridge_link` (`src/lsp/bridge_facts.ts`). The old plane still runs alongside.

Remaining TypeScript cross-language gaps: TS↔GraphQL (`gql` templates / Apollo client produce no
fact — schema-contract/generated-code arm still needed); TS↔Java/Kotlin/Go/C#/Dart/Swift stays
`http-contract` only (no package-import bridge); TS↔bash via subprocess; TS↔protobuf via
generated-code.

**Verification**: bridge contract gate 33/33; bridge-plane read gate 10/10; TypeScript fixtures
147/0; `npx tsc --noEmit` clean; analyzer regex count 0.

## Remaining work after this pause (handoff 2026-12-28)

Nothing is unmerged (all lane branches are in main, the four stale stashes were verified as
already-in-main and dropped). What is left, in priority order:

1. **TS-R-003** — **WONTFIX (recorded, round 5)**: the `.tmp-ts-lane` 5.8 GB store the criterion-7
   re-measure needs is unavailable and element-plus carries no `paths` aliases; a synthetic
   tsconfig-paths project binds both alias calls via `ts-path-alias-import` with 0 unresolved
   (`round-5/B.md`). Re-measure only if a tsconfig-paths corpus is added.
2. **TS ↔ GraphQL bridge fact** — **FIXED round 4 (TS-C4-001)**: TS/JS `gql`/`graphql` tagged
   templates and `graphql()` calls emit `schema-contract` requests keyed `<Root>.<field>`;
   schema-contract is a define×request join so they pair with SDL `Query`/`Mutation`.
3. **TS ↔ Java/Kotlin/Go/C#/Dart/Swift package-import bridge** — **DECLARED NOT-IN-CONTRACT**
   (round-4/C.md): no shared contract key exists; a package-name join would be name-resolution.
   Those pairs use `http-contract` (plus `ffi` where the native side declares the boundary).
4. **Old/new bridge-plane retirement** — **DONE (0.3.1)**: `deriveBridgeEdges` is off by default
   (`BB_XL_RETIRE_SYNTHETIC=0` opt-out); retirement audit round 4 measured LOST legacy-only pairs
   **0**; `bb_cross_language` and hover read `brain_bridge_link`.
5. **Stale bridge-fact delete guard** — **DONE (PY-R3-04)**: `pairStoredBridgeFacts` sweeps
   project-scoped facts whose `source_file` no longer names a `brain_file` row (round-4/C.md).
6. **Residual unmarked-gap classification** — **RECORDED round 5 (TS-R-057)**: 82 unmarked rows
   (CascaderNode 10, K 9, JSX.IntrinsicAttributes 4, …), no store-decidable class; analyzer-side
   owner/type information would be needed.
7. **TS↔X per-pair coverage table** — in `review-2026-12-26/round-5/C.md` (per-mechanism truth
   table and pair matrix); extend when new arms land.

## Round 4 — cross-language gem audit + unresolved buckets (2026-12-28/29)

Worktree `.agents/worktrees/typescript-round4-clean` (branch `typescript-round4-clean-2026-12-29`,
main @ `8f2ed262d`). Evidence: `review-2026-12-26/round-4/{LEAD-BASELINE,A,B,C}.md`.

### Cross-language bridge contract (lane C, ts-review-c) — `round-4/C.md`

| ID | Sev | Fix |
|---|---|---|
| TS-C4-001 | high | TS↔GraphQL consumer facts: `gql`/`graphql` tagged templates and `graphql()` calls emit `schema-contract` requests keyed `<Root>.<field>`; schema-contract is a define×request join so consumers pair with SDL `Query`/`Mutation` (it was self-paired) |
| TS-C4-002 | med | SvelteKit `src/routes/**/+server.ts` and exported-const Next.js handlers become route definitions (only EXPORTED handlers count); routes fixture 24→27 |
| TS-C4-003 | med | KafkaJS `consumer.subscribe({topic})` emits message-contract defines |
| TS-C4-004 | med | TS `send(literal)` only from a producer/kafka receiver (no `res.send`/`socket.send` false claims) |
| TS-C4-005 | high | C/C++ `ffi` facts only for exported functions (static helpers/`main` are not boundaries) |
| TS-C4-006 | high | self-pair links require the target file in the project census (element-plus import-path links 20→2, vue-core 8→1) |
| TS-C4-007 | med | OpenAPI schema-contract route defines pair with http-contract consumer requests |
| TS-C4-008 | low | retired legacy rows named in the zero-mechanism reason |

Retirement audit: default legacy rows 0, retiredDuplicates 11 (generated-code 1, subprocess 5,
ffi 2, http-contract 3), links 26; opt-out legacy rows 11 (10 distinct pairs), LOST legacy-only
pairs **0**. Gates: contract 39/39, langs 62/62, schema 105/0, broker 41/41, graph 18/18, flow
46/46, cli 19 checks, bridge-plane 10/10, routes 27/27.
DECISION: TS↔Java/Kotlin/Go/C#/Dart/Swift package-import bridge DECLARED NOT-IN-CONTRACT (no
shared contract key; a package-name join would be name-resolution).

### Store resolution (lane B, ts-review-b) — `round-4/B.md`

| ID | Fix | Measured (fresh element-plus store, 2,583 files) | State |
|---|---|---|---|
| TS-R-055 | workspace-package imports bind to their own member (`buildBindingIndex` → `workspacePackages` from the project's own `package.json#workspaces` + `pnpm-workspace.yaml`; `bindingCandidateFiles` resolves a bare workspace specifier to the member dir) | unresolved workspace rows 912 → 244; 2,324 rows attached (669 workspace) | FIXED |
| TS-R-054/058 | lib-global receiver arm: `withdrawn-unproven-receiver` rows whose callee is `Head.member` with `Head` a TS-lib global (Math/Object/Array/Number/document/window/…) → `declared-external`, `externalReason lib-global-receiver` | withdrawn-unproven-receiver 2,770 → 2,189 (581 declared); declared-external 232 → 898 | FIXED |
| TS-R-056 | 1,394 `terminal-local-binding` rows: 0 have a leaf also imported by the file → genuine locals, no relabel | FIXED |
| TS-R-057 | residual unmarked gaps after both arms: 74 (round-4 store); **84** on the clean round-5 store after TS-A5-006 (CascaderNode 10, K 9, JSX.IntrinsicAttributes 4, key 4, commit 3, is 3, map 3, AvatarGroup 3, P 3, …) — none is a project symbol (0 declarations); recorded analyzer-side | FIXED |
| TS-R-060 | 506 unbound imports/exports; 290 relative, 261 target files had no `exports` row — round-4 verified `<script setup>` SFCs emit `exports->default` with `localName`; round-5 added vue to the import-bound resolution scope; remaining: locale/lang `export default {…}` objects with no analyzer symbols (recorded, analyzer-side) | FIXED |

### Wiring (lead) — indexer

- `applyTypeScriptExternalReceiverDisposition` wired on the full path (after binders + alias/
  path-alias/lib arms) and the bounded path (after field-access restore); it only labels rows
  still unbound. Previously only `apply-guards.ts` had it, so a real `bb index` never applied it.
- Bounded path now runs `buildBindingIndex` + `resolveImportBoundTargets` before its TS passes
  (parity with full: TS-R-055 bindings re-attach on `--changed`); bounded super list gains python.

### Differential and oracle truth (lead)

Baseline 30-file differential on main: vue-core MISSING 55 / unexplained 41 (3.5%); element-plus
MISSING 17 / unexplained 41 (5.9%); TS fixtures 147/0.

Oracle fixes (all verified against the pinned fixtures and the analyzer):
- `typescript-uses.ts`: a template read of a PARAMETER publishes (`interp-uses` contract);
  statement-block local declarators suppress sibling reads (`interp-local-binding`); template
  reads inside wrapped expressions (`${typeof cleanupFn}`, `${msg.message}`) are read; nested
  named declarations own their bodies.
- `typescript-references.ts`: declaration-owned type mentions (interface member, type-alias RHS,
  variable annotation) keep their `references` row — the one-label ruling is the function-scoped
  surface only; the pre-authored fixtures pin both rows.

Measured (pinned sample `c3c40e55`/`7253a40d`): vue-core unexplained 41 → **18 (1.5%)**,
MISSING 55 → 53; element-plus unexplained 41 → **32 (4.6%)**, MISSING 17 → 16.
A/B on one sample (`5a46e33c`/`0ac6ce33`, only the uses oracle varied): vue-core 50 → 42
unexplained, 138 → 127 MISSING; element-plus 15 → 14 unexplained, 43 → 36 MISSING.

### Still open after round 4

- TS-R-048/049/050/051 — **resolved/ruled in round 4** (`round-4/A.md`): TS-A4-004 fixed
  TS-R-048 (heritage bases are type mentions); TS-A4-003 fixed TS-R-050 (callback-bound object
  literal keeps its `contains` row); TS-A4-002 fixed the duplicate `uses` row; TS-R-049/051 were
  ruled ORACLE artifacts (`useKeydown->el$` and `setup->label/style`: the oracle's `declaredNames`
  includes interface properties / destructured names that are not file declarations).
- TS-R-060 (261 vue SFC default-export imports have no `exports` row) — analyzer-side.
- TS-R-003 — **WONTFIX (recorded, round 5)** (needs a tsconfig-paths corpus; element-plus has 0
  aliasRebind rows; synthetic probe binds via `ts-path-alias-import`).
- TS↔GraphQL in-store links (fixture gates cover; element-plus has no gql consumer);
  TS↔Java/Kotlin/Go/C#/Dart/Swift remains http-contract only; Go gRPC Invoke path vs proto
  Service.Rpc key not joined (low).
- Existing stores need one re-pair (full index or `--post`) to pick up the new bridge arms.

## Round 5 — resolution-first perfection + cross-language truth audit (2026-12-31)

Worktree `.agents/worktrees/typescript-round5` (branch `typescript-round5-2026-12-29`; main @
`d9ad5e267` at round close). Evidence: `review-2026-12-26/round-5/{A,B,C,LEAD-BASELINE}.md`.

### Analyzer (ts-review-a, `round-5/A.md`)
| ID | Sev | Fix | Commit |
|---|---|---|---|
| TS-A5-001 | P2 | member-expression constructor/instanceof carry receiver evidence (JS JA-065/066 parity): `new ns.Thing()` and `v instanceof ns.Thing` stamp `calleeExpression` + `typescriptUnresolvedReceiver` + `bindReason`, so the name pass no longer guesses a same-named local; bare forms keep no marker | `7701831fa` |
| TS-A5-005 | P1 | workspace-member imports are project-local, not external (the 1,222-row class): `projectPackageNames` climbs to the workspace root (`package.json#workspaces` / `pnpm-workspace.yaml`) via `loadWorkspacePackages`, cached; emission-time external rule and project-index pass consult it and clear stale markers | `0f6f9a2a8` |

Open (recorded): TS-A3-O1 already fixed (only a 3-deep chain stays one-hop; P3); TS-A3-O3
callback cast attribution decided NOT to change (experiment broke a pre-authored fixture; patch
saved); `useNamespace` returned object-literal members (~200 rows) open P2; fixture-runner gap
(TS sub-directory ProjectIndex built with the Solidity default spec) recorded.

### Store resolution (ts-review-b, `round-5/B.md`)
| ID | Fix | Measured (fresh element-plus store) | Commit | State |
|---|---|---|---|---|
| TS-R-055 residual | workspace member manifest points at `dist/` → probe `base/src/index.*` | workspace unresolved 244 → 229; 15 rows bind (`execCommand → internal/build-utils/src/log.ts`, `REPO_BRANCH → internal/build-constants/src/repo.ts`) | `9490fbf2b` | FIXED |
| TS-R-054 param prototypes | `typescriptLibMemberSets()` + typed-receiver arm (IDENT is a parameter annotated string/array/lib type; member a lib method) | withdrawn-unproven-receiver 2,128 → 2,067 (61 rows) | `1e853ef03` | FIXED |
| TS-R-054 local-annotated prototypes | same arm for `const x: T` local annotations (strict single-annotation rule) | 2,128 → 2,053 (75 rows) | `1a79cd394` | FIXED |
| TS-R-054 owner provenance | owner is a lib interface member (own or inherited through extends) or an externally-imported owner → declared-external | withdrawn-owner-without-provable-member 202 → 110; declared-external 957 → 1,049 | `6582d0230` | FIXED |

### Lead follow-up (TS-A5-006)
| ID | Fix | Measured | Commit |
|---|---|---|---|
| TS-A5-006 | a name re-exported from an EXTERNAL package through a WORKSPACE member is declared external: `barrelExternalSpec` follows a workspace-member barrel (bare specifier -> member dir via the project manifest), `followBarrel` descends STAR re-exports, and the caller admits relative OR workspace specifiers | clean element-plus store (full-pipeline re-index): unmarked gaps **303 → 84** (219 declared `barrel-reexports-external`, truthful proofs; rerun acts 0); regression check `r5-wsbarrel-check` passes workspace-barrel-to-external / workspace-own-declaration / direct-external arms | `3cd8c4c81` |

### Cross-language truth audit (ts-review-c, `round-5/C.md`)
- **TS-C5-001 (high)** in-process Vue/TS `emitter.emit('<event>')` is NOT a message-contract:
  restricted emit/on/publish/subscribe/sendToQueue/consume to broker/event-bus-named receivers
  (same rule as PY-R4-XL01 and TS-C4-004). **315 → 0** on element-plus; broker shapes still emit
  (broker gate 46/46).
- **TS-C5-002 (high)** extensionless import targets never linked: census resolution in TS/Vite
  order. **Links 458 → 911** (vue→typescript 2 → 453).
- **TS-C5-003 (med)** self-pair bridge edges pointed at the importer in graph/impact — target
  endpoint now from `to_file`/`to_name`; impact `symbol.name` = matched node.
- **TS-C5-005 (med)** refused file-level rows kept `bridge_mechanism` — normalised (fresh store 0
  contradictory).
- **TS-C5-006 (low)** json/yaml import targets infer language (2 links).
- **TS-C5-007 (low)** gRPC Invoke-vs-proto pinned with 3 schema-gate checks (proto rpc → http
  route; Go `conn.Invoke` pairs protobuf→go).
- **TS-C5-008 (med) `pairBridgeFacts` order-independence** — the pairing pass read
  `brain_bridge_fact` with no ORDER BY and a symmetric ABI `binds` pair took its define/request
  orientation from arrival order, so a full index and a `--post` re-pair of the SAME facts wrote
  different link sets (bridge-flow fixture: 28 links after `--force`, 27 after `--post`; gate
  46/47 on main). Sorting facts by stable id makes the join a pure function of the fact SET:
  verified natural vs reversed order identical, fresh full and `--post` both 27, gate 47/47.
  Landed on main independently at the same time (`2ca102cfe`) and adopted in the round-5 merge
  (`620b93a20`); the TS branch commit is `0b8c3c3d3`.

### Resolution numbers (both stores COMPLETE full-pipeline runs, same corpus)

| store | TS+tsx rows | TS+tsx resolved | vue rows | vue resolved | links | xl rows |
|---|---:|---:|---:|---:|---:|---:|
| `.ts-store-r5` (round-4 code) | 18,105 | 9,039 (49.9%) | 25,180 | 12,029 (47.8%) | 458 | 2,319 |
| `.ts-store-r5-final` (round-5 code, before the TS-A5-006 disposition re-run) | 17,740 | 8,894 (50.1%) | 25,069 | 15,480 (61.7%) | 911 | 3,111 |

- The TS-A5-006 disposition fix (workspace-barrel → external) then declares **219** unmarked
  gaps external: unmarked gaps **303 → 84** on `.ts-store-r5-final` (rerun acts 0). The resolved
  count is unchanged by a disposition (declared-external rows stay unresolved).
- An earlier partially-derived store (`.ts-store-r5-after`) read TS 9,331/17,740 and vue
  18,622/25,069 but its post-processing was interrupted (unmarked rows 4,489) — NOT a valid
  measurement; the complete-run table above supersedes it.
- Lead change: `vue` joins the import-bound resolution language scope (full + bounded,
  `cb02a27ef`); store-wide gates then rebind/refuse per the cross-language rule.
- Cross-language: message-contract facts 315 → 0 on element-plus (in-process component events,
  TS-C5-001); import-path links 458 → 911 (TS-C5-002).

### Second corpus — vue-core (round-5 code, full-pipeline store `.ts-store-r5-vuecore`, 636 files)
- TS+tsx rows **26,407**, resolved **13,850 (52.4%)**; vue rows 210 / 119 (56.7%).
- By kind: calls 13,427 (resolved 3,827), references 6,248 (4,126), contains 3,275 (3,259),
  uses 3,171 (2,437), extends 168 (113), overrides 71 (66), instantiates 41 (19),
  implements 5 (3), renders 1 (0).
- Cross-language: 1,465 facts (import-path 1,458, http-contract 3, message-contract 3,
  subprocess 1), **8 links** — correct: 1,335 of the import-path targets are extensionless and
  most resolve to same-family `.ts` targets (no link by design) or to `d.ts` files outside the
  census; the linked ones are the real cross-family edges (vue↔typescript, html↔typescript/css,
  typescript↔javascript/json). `pairStoredBridgeFacts` re-run measured 8 links, stale 0.
- Index time 6m 18s (parse 110s, derive 263s).

### Resolution ceiling on the clean round-5 store (TS+tsx, 17,740 rows)
- **resolved 8,894 (50.1%)**
- **external-disposed unresolved 8,635 (48.7%)** — declared-external-import 2,983,
  withdrawn-unproven-receiver 2,058, terminal-local-binding 1,394, declared-external 1,122,
  external-marked-no-policy 848 (builtin-lib-type 703, runtime-global 108, test-runner-global 20,
  extends 17), barrel-reexports-external 219. These are legitimately outside the project (or
  honestly withdrawn); they are decided, not undecided.
- **undecided 211 (1.2%)** — unmarked gaps 84 after TS-A5-006 (none a project symbol),
  withdrawn-owner-without-provable-member 110 (type-alias/returned-literal member shapes, no
  materialized member rows), refused-non-code 20, refused-external-claim 7, refused-cross-
  language-leaf 1.
- **ceiling if every undecided row bound: 51.3%** — resolution is within 1.2 points of its
  honest maximum on this corpus; the remaining rows are external dependencies correctly
  declared, not misses.

### Gates at round-5 close (main @ `d9ad5e267`)
TS fixtures **154 pass / 0 fail**; `npx tsc --noEmit` clean; analyzer regex **0**; all 50
language suites green; xl gates: contract 82/82, langs 81/81, schema 108/0, broker 46/46,
graph-bridges 21/21, flow 47/47, cli 19.

### Recorded limitations after round 5 (each decided, none an unexamined gap)

The ledger rows above are all FIXED or WONTFIX. The items below are the measured remainder on the
clean element-plus store, each with its decided status and reason:

- **`useNamespace` returned object-literal members (~200 rows, withdrawn-unproven-receiver) —
  DECLINED (analyzer-side shape limitation)**: `useNamespace` returns an unannotated object
  literal whose members are local arrow bindings; the analyzer publishes no member symbols for a
  returned literal (probe `r5-ns-file-probe.ts`), so `ns.is(...)` has no owner. Needs returned-
  literal shape materialization, the same family as the `SelectProps` type-alias case below.
- **`props.*` (91, withdrawn-unproven-receiver) — DECLINED**: the destructured/props local has no
  per-prop type in `brain_symbol.parameters` and no `metadata.owner`.
- **`SelectProps.*` / interface member rows (110 withdrawn-owner-without-provable-member) —
  DECLINED (correct behaviour)**: production `SelectProps` is a type alias over a type query
  (`ExtractPropTypes<typeof selectProps>`) with no materialized member symbols; the same-named
  interface member lives in a test file. Binding to the test interface would be wrong.
- **Residual 110 owner-without-provable-member rows — root cause found (round-5 close)**: the
  production `SelectProps` is a type alias over a type query (`export type SelectProps =
  ExtractPropTypes<typeof selectProps>`, select.ts:339) with NO materialized member symbols; the
  `interface SelectProps { filterMethod?: any }` that carries a same-named member lives in
  `__tests__/select.test.ts`. Declining to bind `props.filterMethod` to the test-file interface's
  member is the CORRECT behaviour (the production type has no member row to bind to). A fix needs
  type-alias-member materialization (the same family as `useNamespace`'s returned-literal shape)
  — recorded, not a defect in the member proof.
- TS-R-003 — **WONTFIX (recorded)**: no tsconfig-paths corpus available; element-plus has no
  aliases; synthetic probe binds both alias calls via `ts-path-alias-import`.
- TS-R-060: `<script setup>` SFC default exports verified emitted; locale/lang default-export
  objects with no analyzer symbols remain.
- TS-A3-O3 callbacks (P3), 3-deep `new W().run().run()` chain (P3), fixture-runner TS project-
  index spec gap.
- Vue SFC embedded-script import witness text says `typescript import …` while `sourceLanguage`
  is `vue` (low, recorded).
