# TS review pass A — core analyzer semantics (`src/ast/real-typescript-analyzer.ts`)

Date: 2026-12-26. Mode: read-only review + probe verification (probes under `scratch/p1..p4.ts`).
The two subagent reviewers failed on provider transport errors mid-run; their recovered probe
scripts are the evidence base and were re-run here.

| ID | Sev | Area | Description | Evidence | Suggested verification |
|---|---|---|---|---|---|
| TS-A-001 | P2 | calls/filter | `console?.log(...)` optional-chaining spelling not filtered as builtin; emits `calls -> log` with unresolved receiver | probe `p1.ts` consoleOpt: pre-fix `calls:f->log[UR]`; `isTypeScriptBuiltinCall` only normalized whitespace, not `?.` | re-run `p1.ts` consoleOpt → no edge (fixed) |
| TS-A-002 | P2 | decorates | Qualified decorator targets emitted as full text (`ns.Decorator`, `@ns.Decorator()`) instead of name leaf; docs say target = name leaf, unresolved in store | probe `p1.ts` decoratorQualified pre-fix `decorates:A->ns.Decorator`; `extractDecoratorName` returned `callee.text`/`child.text` | re-run `p1.ts` decoratorQualified → `decorates:A->Decorator` (fixed) |
| TS-A-003 | P1 | symbols | Object-literal method members lost when initializer is wrapped in `as const` or `satisfies C`; no symbol, no `contains`, calls unattributed | probe `p4.ts` asConst/satisfiesObj pre-fix: `SYMS: constant:o` only, no `method:m`; `extractVariables`/descent only checked bare `object` | re-run `p4.ts` asConst → `method:m@o`, `contains o->m` (fixed) |
| TS-A-004 | P3 | symbols | Anonymous `export default class {}` yields method symbol but no class symbol/name; default export recorded | probe `p2.ts` anonDefaultClass: `SYMS: method:m` only | decide whether an anonymous default class should get a default-named container symbol |
| TS-A-005 | P3 | symbols | `export { x as default }` recorded as `exports -> default`; `ExportInfo` has `isDefault:false` although it IS the default export form | probe `p2.ts` exportAliasDefault: `isDefault:false` | check export-alias default semantics |
| TS-A-006 | P2 | uses/references | Module-level value reads (`const x = f`, `const e = E.A`, `const b = props.a`) emit no `uses`/`references` edge — `currentSymbol` is null at module level and the usage pass skips (`if (n.type === "identifier" && currentSymbol)`) | probe `p4.ts` moduleUse/moduleEnumUse/moduleObjUse: empty RELS; usage pass line ~10568 | either attribute to file-level sentinel `(file)` (imports/exports/calls already do) or document as intentional |
| TS-A-007 | P3 | types | `class C implements I<string>` emits a spurious `references: I->I\0T` self-reference (type parameter leaked into type-argument reference target) | probe `p3.ts` typeParamLeak: `references:"I"->"I\u0000T"` | check `extractDeclaredTypeRefs` type-argument emission for own type param |
| TS-A-008 | P3 | calls | `namespace N { export function f(){} }` then `N.f()` call via namespace qualifier is emitted with `typescriptUnresolvedReceiver` and no owner, so the store cannot bind it | probe `p3.ts` namespaceCall: `calls:(file)->f[UR]`; same shape namespaceTwo | should a namespace-qualified call to an in-file namespace member get an owner (`N`)? |
| TS-A-009 | P3 | symbols | `static {}` block emits no dedicated symbol, calls inside attributed to the class | probe `p1.ts` staticBlock: `calls:A->init`; acceptable contract, recorded | — |
| TS-A-010 | P3 | symbols | destructured binding then call `const { m } = obj; m()` — call attributed to enclosing function, not a receiver; expected for destructuring | probe `p2.ts` destructuredMethodCall | — |

Notes: exhaustive fixtures baseline `bun run script/m14/run-fixtures.ts --lang typescript` = 130 pass / 0 fail both before and after fixes. Probe scripts are the reproducible evidence.
