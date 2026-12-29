# TS round 4 — workstream B: store resolution on a fresh element-plus store (2026-12-28/29)

Owner: ts-review-b. Worktree: `.agents/worktrees/typescript-round4`, branch
`typescript-round4-2026-12-28`. Fresh store: `.ts-store-r4` (element-plus, 2,583 files, 106,235
relationships, 37,337 resolved; built from `/home/ishaq2321/bb_tests/repositories/element-plus`
with `BB_EMBEDDING_DISABLED=1`; index 33m 22s, status phase=complete).

Probes: `validation/typescript-lane/review-2026-12-26/scratch/store4-*.ts`.

## Fixes committed

| ID | Sev | Issue | Measured before -> after | Commit |
|---|---|---|---|---|
| TS-R-055 | P1 | **Workspace-package imports were filed external and never bound.** A monorepo imports its own packages by name: `import { isString } from '@element-plus/utils'` names the sibling `packages/utils` member, but rows were `declared-external-import` / `refused-external-claim` and every call through them stayed unbound (the analyzer claims external; `bindingCandidateFiles` refused every bare specifier as "a package is not a file of the project"; `buildBindingIndex` skipped non-relative specifiers as external). | Fresh element-plus store: unresolved workspace-package rows (`@element-plus/%` specifier, `declared-external-import` + `refused-external-claim`) **912 -> 244**; `resolveImportBoundTargets` attached 2,324 rows across all rows (669 workspace), e.g. `isString -> packages/utils/...`, `provideGlobalConfig -> packages/components/config-provider/...` via `import-star`. `buildBindingIndex` now populates `index.workspacePackages` (16 members) from the project's OWN `package.json#workspaces` + `pnpm-workspace.yaml` (`loadWorkspacePackages`), never a package list; `bindingCandidateFiles` resolves a bare workspace specifier to its member directory (longest-name match, extension+index probe). | `e50578b98` |
| TS-R-054 / TS-R-058 | P1 | **`withdrawn-unproven-receiver` on a language-global receiver.** Largest class in the 2,770-row bucket: `Math.max`, `Object.keys`, `Array.from`, `Number.parseInt`, `document.createElement`, `window.addEventListener`, `JSON.parse`, `Promise.all` — the receiver is a TypeScript standard-library global, so the member's declaration is in the language library and no project symbol can be its target. | On a WAL-safe backup of the fresh store: `withdrawn-unproven-receiver` **2,770 -> 2,189** (581 declared: Math 147, Object 126, Array 84, Number 77, document 73, window 38, Date 10, …), `declared-external` 232 -> 898; rerun acts 0. New lib-global arm in `typescript-external-receiver-disposition.ts` using the exported `typescriptLibVocabulary()` (same derived lib closure as the lib pass, never a hand list); shadowed heads (declared or imported in the same file) stay withdrawn. Proof cites the declaring lib file. No regex literal (plain-identifier walk). | `87b879151` |
| evidence | — | Probe scripts for the bucket measurements, workspace before/after, lib-receiver census, imports/exports gap census, renders census. | — | (this file) |

## Before/after bucket table (TS-source rows, `typescript/tsx/mts/cts`, fresh element-plus store)

| policy | before | after workspace (`e50578b98`) | after lib-global (`87b879151`) |
|---|---:|---:|---:|
| `declared-external-import` | 3,887 | 3,219 | 3,219 |
| `withdrawn-unproven-receiver` | 2,770 | 2,770 | 2,189 |
| `terminal-local-binding` | 1,394 | 1,394 | 1,394 |
| (none — unmarked gap) | 999 | 909 | 914 (74 after disposition arms + 85 owner/barrel declared) |
| `declared-external` | 232 | 232 | 898 |
| `withdrawn-owner-without-provable-member` | 202 | 202 | 202 |
| `refused-non-code-target-language` | 20 | 20 | 20 |
| `refused-external-claim` | 7 | 7 | 7 |
| `refused-cross-language-leaf` | 1 | 1 | 1 |

(Workspace column: `refused-external-claim` rows with a workspace specifier are among the 912 ->
244; the 7 remaining are non-workspace refusals.)

Disposition pass on the fresh store backup, both arms together:
`{scanned:154, declared:85 (owner 64, barrel 21), notDecidable:69, libReceiver:581, libReceiverScanned:2770}`,
rerun acts 0; unmarked gaps 159 -> 74.

## Verification

- `npx tsc --noEmit`: 0 errors.
- `npx tsx script/m14/ts-no-regex-count.ts`: analyzer 0 patterns; the new disposition arm uses a
  char-code plain-identifier walk (no new regex literal anywhere in this workstream).
- `bun run script/m14/run-fixtures.ts --lang typescript`: **143 pass / 4 fail at HEAD** — the 4
  failures (`type-alias-mentions-own-alias`, `type-alias-refs`, `type-reference-uses-surfaces`,
  `unnamed-signature-members`) are NOT caused by this workstream: `git checkout f6591b9bf^1 --
  src/ast/real-typescript-analyzer.ts` gives **147/0**; HEAD's analyzer (the merge f6591b9bf from
  main, adding `typeMentionInsideNamedDeclaration` / a "one label: uses only" branch at ~line
  6040) gives 143/4. Reported to the lead; `real-typescript-analyzer.ts` is lead-owned.
- `npx tsx script/apply-guards.ts <db>` dry run: includes "typescript external receivers".

## Wiring needed in `src/ast/parallel-indexer.ts` (lead-owned)

`applyTypeScriptExternalReceiverDisposition` is wired in `script/apply-guards.ts:218` but NOT in
`parallel-indexer.ts`, so a full `bb index` applies neither the owner/barrel arm (64+21 rows) nor
the lib-global arm (581 rows). Snippet (full path: after `resolveImportBoundTargets` at ~14850 and
after the alias/path-alias/lib passes, ~15000; bounded path: near `bFar`, ~16614):

```ts
import { applyTypeScriptExternalReceiverDisposition } from "./typescript-external-receiver-disposition"
...
try {
  const tsExt = applyTypeScriptExternalReceiverDisposition(rawDb as any, projectId)
  if (tsExt.declared + tsExt.libReceiver > 0) {
    _log.log(`        typescript external receivers: declared ${tsExt.declared} (owner ${tsExt.ownerExternal}, barrel ${tsExt.barrelExternal}), lib-global ${tsExt.libReceiver} of ${tsExt.libReceiverScanned} scanned`)
  }
} catch (tsExtErr: any) {
  log.warn("typescript external receiver disposition failed", { error: tsExtErr?.message })
}
```

Order matters only in that the workspace fix must run first (`resolveImportBoundTargets` must
attach workspace rows before this pass could label them external); it only selects unmarked or
`withdrawn-unproven-receiver` rows.

## Full vs bounded parity (TS passes)

| pass | full | bounded |
|---|---|---|
| i13 scoping, alias rebind, namespace owners, path-alias, lib externals, field-access restore, super self-binding | yes | yes |
| `resolveImportBoundTargets` / `buildBindingIndex` (including TS-R-055 workspace binding) | **yes only** | **no** (bounded path has only `applyFileClaimResolution`) |
| `applyTypeScriptExternalReceiverDisposition` | **no** | **no** (only `apply-guards.ts`) |
| super guard language list | `["kotlin","java","typescript","tsx","python"]` | `["kotlin","java","typescript","tsx"]` (python missing) |

## Other target measurements (fresh element-plus store)

- **TS-R-057 residual unmarked gaps** (after disposition arms): 74 rows. No-owner project symbols
  (`CascaderNode` 10, `K` 9, `JSX.IntrinsicAttributes` 4, `key` 4, `AvatarGroup` 3, `P` 3,
  `DatePickerPanel` 2, `bm`/`call`/`has` 2, …) plus owner-not-external cases (`Store` 3,
  `UseNamespaceReturn` 2 — the latter IS exported from the workspace `@element-plus/hooks`, so the
  workspace map reaches it once `resolveImportBoundTargets` runs; `Store` is a local type).
- **TS-R-059 renders**: fresh store: 84 renders total, 76 bound, 8 unbound. Of the 8 unbound:
  4 carry `declared-external-import` (`Fragment`, `ArrowRight`, `SortUp`, `SortDown` — external
  icon/utility imports) and 4 are unmarked (`CommonPicker`, `Component`, `List`, `Panel` — TSX
  generic/union component references and workspace component imports). 0 are
  `refused-non-code-target-language` in this store (the markdown-doc-heading refusal class from
  the vscode store is not present here; only 20 non-code refusals total, 19 refs + 1 call).
  Applying the workspace fix + disposition on the backup does not change the renders counts
  (76 bound, 8 unbound): the 4 unmarked ones are not member-of-import bindings the workspace map
  reaches, so they remain an open analyzer-side item.
- **TS-R-060 unbound imports/exports**: 506 rows (298 imports + 72 exports + …); of the 290
  unresolved imports with a relative specifier, 261 target files have NO `exports` row at all
  (vue SFC default-export files / barrels without an exports edge) — analyzer-side; 26 have an
  exports row whose symbol is unbound; 3 have a target symbol that exists (resolvable).
- **TS-R-003 re-measure**: the fresh element-plus store has **0 `aliasRebind` rows** (no
  tsconfig `paths` alias pattern in this corpus), so the criterion-7 alias nested-pick count
  cannot be re-measured here; it needs a tsconfig-paths corpus (the earlier `.tmp-ts-lane`
  vscode store). Index-signature overrides: 15 overrides total, none targeting an index
  signature in metadata. Still BLOCKED on corpus.
- **TS-R-056 terminal-local-binding**: 1,394 rows, all `localBinding: true` with
  `reasonCode: name-bound-in-a-local-scope-...`; the policy is already a by-design standalone
  claim in `binding-policy-taxonomy.ts` (registered), so these are correctly counted and need
  no relabel. Samples: `setup` 21, `useTree` 21, `useSelect` 20, `load` 16 — local functions.
  Probe `store4-tlb-check.ts`: of the 1,394 rows, **0** have a leaf that is ALSO imported by the
  same file, so there is no local-const-of-imported-value class to track; the bucket is genuine
  local bindings.
- **TS-R-055 residual 244 workspace rows** after the pass: `@element-plus/utils` 219
  (`isArray` 71, `isFunction` 51, `isString` 33, `isObject` 28, `hasOwn` 17, …). These are
  re-exported by `packages/utils/types.ts` FROM `@vue/shared`, an external package: the workspace
  entry `packages/utils/index.ts` does `export * from './types'`, the star walk reaches
  `types.ts`, and `types.ts`'s clause for `isArray` names external `@vue/shared` (no project
  declaration) — so these stay external, correctly. `@element-plus/build-utils` 12 and
  `@element-plus/build-constants` 3 are workspace members (`internal/*`, declared in
  `pnpm-workspace.yaml`) whose `package.json#main`/`module`/`types` point at `dist/...` (not
  indexed) while the source entry is `src/index.ts`; the candidate probe only tries
  `base`, `base/index.*`, so no entry file is found. No `src/index.ts` fallback was added
  (conservative: a manifest heuristic, left open). Then `@element-plus/constants` 5,
  `@element-plus/icons-vue` 4 (external), `@element-plus/locale/lang/en` 1.
  Total unresolved workspace rows 244 (912 before), of which 232 genuinely external
  (`@vue/shared` re-exports + icon package) and 12 resolvable only with a `src/` entry probe.

## Open items

1. **Lead-owned blocker**: analyzer regression in merge `f6591b9bf` blocks the 147/0 fixture
   gate (4 TS fixtures). Revert the "one label" hunk or update the 4 expectations.
2. **Lead wiring**: add `applyTypeScriptExternalReceiverDisposition` to full + bounded post
   processing; add `resolveImportBoundTargets` to the bounded path; align super guard language
   lists.
3. **TS-R-003** still needs a tsconfig-paths corpus for the criterion-7 alias measurement.
4. **TS-R-060** 261 relative imports to files with no `exports` row (vue SFC default exports) —
   analyzer-side; the `tsx/jsx` default-export handling for `.vue` files is the known TS-B3-009
   chain.
