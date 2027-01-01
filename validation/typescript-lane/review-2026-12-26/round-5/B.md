# TS round 5 — workstream B: store resolution on the fresh element-plus store (2026-12-31)

Owner: ts-review-b. Worktree: `.agents/worktrees/typescript-round5`, branch
`typescript-round5-2026-12-29`. Store: `.ts-store-r5` (element-plus, 2,583 files, rebuilt by the
lead at HEAD with all round-5 code; index 9m 35s).

Fixtures: `bun run script/m14/run-fixtures.ts --lang typescript` → **150 pass / 0 fail**;
`npx tsc --noEmit` clean; `ts-no-regex-count` 0 patterns.

## Fixes committed on this branch

| ID | Issue | Before → after (fresh store) | Commit |
|---|---|---|---|
| **TS-R-055 residual** | A workspace member whose manifest points at BUILD OUTPUT (`main`/`module`/`types` → `./dist/…`, the `internal/*` tooling packages) keeps its source entry at `src/index.ts`; `bindingCandidateFiles` probed only `base`/`base/index.*`, so `@element-plus/build-utils` 12 + `@element-plus/build-constants` 3 stayed `declared-external-import`. Added a `base/src/index.*` probe after the manifest-path probes. | workspace unresolved rows **244 → 229**; 15 rows bind through the member's star barrels (`execCommand`, `errorAndExit`, `ensureDir`, `writeJson`, `getWorkspacePackages`, `docsDirName`, `REPO_*`), e.g. `execCommand → internal/build-utils/src/log.ts:execCommand:13` | `9490fbf2b` |
| **TS-R-054 (param prototypes)** | The lib-global arm only covers a member call on a lib GLOBAL (`Math.max`). A typed parameter (`components: Plugin[]`, `name: string`, `cls: string`) is equally language-known. New `typescriptLibMemberSets()` (member → lib interfaces that declare it as a method, parsed from the shipped lib files) + a typed-receiver arm in `typescript-external-receiver-disposition.ts`: currently `withdrawn-unproven-receiver`, `calleeExpression` exactly `IDENT.member`, IDENT a parameter annotated `string`/`String`/`X[]`/`Array<X>`/`ReadonlyArray<X>`/tuple, member a method of that interface. Writes `declared-external` + proof, clears the withdrawn policy. | `withdrawn-unproven-receiver` **2,128 → 2,067** (61 declared: `codes.join`, `categories.includes`, `name.startsWith`, …); `declared-external` 896 → 957 | `1e853ef03` |
| **TS-R-054 (local-annotated prototypes)** | Local annotation `const items: string[] = []` / `let excludes: HTMLElement[]` inside the enclosing symbol is the same type evidence as a parameter annotation; `items.push` / `excludes.some` / `days.concat` are lib Array/String/interface methods. New strict arm: callee exactly `IDENT.member` on one line; IDENT not a parameter; body has EXACTLY ONE `const|let|var IDENT: T` annotation and no other untyped declarator of IDENT; no nested `(IDENT:`/`, IDENT:`/`...IDENT:` parameter; T is string/`X[]`/`Array<X>`/`ReadonlyArray<X>`/tuple/lib interface; member a method of that interface. | `withdrawn-unproven-receiver` **2,128 → 2,053** (75 rows: `items.push/join`, `excludes.push/some/includes`, `offsetParents.push/reduce`, `days.concat`, `currentMonthRange.concat`, `classes.push`, `ele.push`, …); rerun 0 | `1a79cd394` |
| **TS-R-054 (owner provenance)** | `withdrawn-owner-without-provable-member` (202) carries `metadata.owner` + `ownerEvidence`; two classes are decidable: (a) the owner IS a TypeScript lib interface (`HTMLElement`, `Element`, `Node`, `WeakMap`, `Date`, `Event`, `KeyboardEvent`, …) and the leaf is a member OF IT, own OR INHERITED through `extends` (`HTMLElement.contains` is `Node.contains`); (b) the owner NAME is imported by the row's own file from an external package (`Dayjs`, `TinyColor`, `MarkdownRenderer` from vitepress, `ShallowRef`). New `typescriptLibInterfaceMembers(owner)` parses all lib interfaces + `extends` bases (string scans, no regex literal) and closes heritage. Writes `declared-external` + `externalReason` `owner-is-lib-interface` / `owner-imported-from-external` + proof; clears withdrawal. | `withdrawn-owner-without-provable-member` **202 → 110** (64 lib-interface + 28 external-import owners); `declared-external` 957 → 1,049; rerun acts 0 | `6582d0230` |

## Bucket table (TS-source rows, `typescript/tsx/mts/cts`, fresh element-plus store)

| policy | baseline (lead, c4512cb9c) | after round-5 arms (on a store copy) |
|---|---:|---:|
| `declared-external-import` | 3,259 | 3,259 |
| `withdrawn-unproven-receiver` | 2,128 | 2,067 (after param-prototype) |
| `terminal-local-binding` | 1,403 | 1,403 |
| `declared-external` | 997 | 1,089 |
| (none — unmarked) | ~82 | ~82 |
| `withdrawn-owner-without-provable-member` | 202 | 110 |
| `refused-non-code-target-language` | 21 | 21 |
| `refused-external-claim` | 12 | 12 |

Measured on a WAL-safe backup of `.ts-store-r5` (`store5-typed-run.ts`, `store5-owner-run.ts`):
disposition pass `{declared:92 (ownerLibInterface 64, ownerExternalImport 28), libMemberReceiver:61}`;
rerun acts 0. (The store itself is the lead's baseline; re-indexing applies both arms.)

## Measured-but-not-fixed (recorded with evidence)

- **`useNamespace` return-object members (~200 rows)** — largest remaining receiver class:
  `ns.is` / `ns.e` / `ns.b` / `ns.be` / `ns.cssVarBlockName` …; the analyzer publishes no member
  symbols for a returned object literal (`packages/hooks/use-namespace/index.ts:106`), so the
  store side cannot bind until the analyzer emits the literal's shape (owner: ts-review-a).
- **`props.*` receivers (91 rows)** — e.g. `use-date-table.ts` `props.startOf`, `props.subtract`:
  props are a destructured local from `defineProps` / `useProps` with no per-parameter type in
  `brain_symbol.parameters` and no `metadata.owner`, so no typed-receiver proof exists.
- **`this.*` receivers (53)** — 32 are chains (`this.getFlattedNodes(leafOnly).find`); the
  simple `this.<leaf>` rows (1: `dispatchEvent` on `mockImageEvent`) have a member that is not
  declared under the enclosing symbol's owner id (test util), so no provable member.
- **`withdrawn-owner-without-provable-member` residual 110** — project types whose member
  lookup failed: `Table.emit` (18, `cast` evidence; `Table` is an interface with no member
  symbols), `SelectProps.*` (29; `SelectProps` is a type with no member symbols in the store),
  `FlattenVNodes.push`, `AnyColumns.push`, `FormInstance.validate`, `FlushList.*`,
  `Shortcut.*`, `DialogProps.beforeClose`, `Node.key`/`data` (a project `Node` class? — the
  rows' owner name matches the DOM `Node`, but the leaf is a data property not in the DOM
  interface). All need analyzer-side member evidence for interfaces/returned objects.
- **`terminal-local-binding` (1,403)** — probe `store5-tlb2.ts`: **0** rows have a leaf that is
  ALSO imported by the same file, and **0** have a same-file symbol of that leaf name (the
  analyzer's `localBinding:true` rows are parameters/locals with no project symbol). The policy
  is registered as by-design in `binding-policy-taxonomy.ts`; no relabel possible from the
  store's evidence.
- **Unmarked gaps (TS-R-057 / TS-B3-008 residual)**: 82 rows, all with no `metadata.owner`
  and no external claim. They split into (a) no-owner project names whose declaration is a
  TYPE or a generic parameter (`CascaderNode` 10 — a `type` alias that is only a default
  import, `K` 9 / `P` 3 generic params, `JSX.IntrinsicAttributes` 4, `DatePickerPanel` 2) and
  (b) member calls on receivers whose owner IS present but the member is not a project symbol
  (`Store.commit` 3 — `Store` has no member symbol, `UseNamespaceReturn` members `bm`/`is` 5,
  `FlushList` `nodeList.has`, `cb.call`). Both classes need analyzer-side evidence (type-alias
  symbols, interface member symbols, returned object-literal members); no store-decidable class
  remains. Note: the workspace `@element-plus/hooks` unresolved rows are now **0** — the
  workspace map + the derived `useNamespace` import binds them.
- **TS-R-060 unbound imports/exports** — on the earlier store: 506 rows (298 imports + 72
  exports + renders). Of 290 relative unresolved imports, **261 target files have NO `exports`
  row at all** (dominant: `packages/locale/lang/*.ts` default-export objects with no analyzer
  symbols/exports, and `locale/index.ts` re-exporting `default as xx` where the target files
  have no default export symbol) — analyzer-side. `exports` row side: 61 of 72 unbound exports
  have a re-export clause (`isReExport:1`, `exportedAs`), but the target file publishes no
  symbol (`CascaderNode` type alias is a `default` import re-exported as a named type — no
  symbol in the store for `CascaderNode`).
- **TS-R-003 criterion-7 re-measure** — synthetic tsconfig-paths project
  (`scratch/.tmp-r5-alias`: `paths {"@/*":["src/*"]}`, `src/client.ts` importing `helper`/`OBJ`
  from `@/lib/f`): both calls bind (`helper → src/lib/f.ts:helper:1`,
  `OBJ.member → src/lib/f.ts:member:2`, basis `ts-path-alias-import`), 0 unresolved. No
  alias-nested-pick or index-signature override appears (element-plus has no `paths` aliases
  and no index signatures targeted). The criterion-7 alias measurement therefore remains
  **not reproducible on available corpora** — the synthetic project shows the alias arm working;
  the 32-nested-pick figure needs the original vscode `.tmp-ts-lane` store.
- **Workspace/analyzer false-external (`findProjectRoot` nearest-package.json)**: 1,222 rows
  (all languages) still claim `@element-plus/*` or `element-plus` external. Root cause is in
  real-typescript-analyzer.ts (`findProjectRoot` stops at the nearest package.json). Assigned to
  ts-review-a; store-side the workspace index now resolves these to member files, so once the
  analyzer stops claiming external the binding pass binds them (probe `store5-ws3.ts` shows the
  workspace specifier now resolves to the member entry).
- **Full/bounded parity** — both paths now run the TS passes including
  `resolveImportBoundTargets` (bounded at 16774) and `applyTypeScriptExternalReceiverDisposition`
  (bounded at 16824), and the super guard language list matches (`["kotlin","java","typescript","tsx","python"]`
  on both). No parity gap found for the TS passes on this tree.
- **Precision audit** (`store5-precision.ts`): sampled the new classes — workspace build-*
  targets are the declaring file's symbol (`execCommand → internal/build-utils/src/log.ts`,
  `REPO_BRANCH → internal/build-constants/src/repo.ts`); typed-receiver proofs quote the
  parameter annotation (`components: "Plugin[]"`, `name: "string"`); owner lib-interface rows
  are `HTMLElement.contains`, `WeakMap.get/set`, `Element.getBoundingClientRect`; owner
  external-import rows are `Dayjs.add`, `TinyColor.isDark`, `ShallowRef.value`, `Router.push`.
  No `bindingPolicy` is left on a bound row (0 contradictions).

## Open / wiring

- Nothing in `parallel-indexer.ts` or `real-typescript-analyzer.ts` was edited by this
  workstream. Both new arms are already invoked on full and bounded paths (wired in round 4 by
  the lead).
- Remaining decidable classes are analyzer-side (returned object-literal members for
  `useNamespace`, interface member symbols for `SelectProps`/`Table`, `defineProps` per-prop
  types, default-export symbols for locale/lang files).
