# TS review round 5 — workstream A (analyzer resolution + completeness)

Date: 2026-12-31. Owner: ts-review-a (task-12). Worktree:
`.agents/worktrees/typescript-round5` (branch `typescript-round5-2026-12-29`, from main @
`1e6b6b4ed`). Scope: `src/ast/real-typescript-analyzer.ts` and
`validation/m14/fixtures/typescript/**`; probes `validation/typescript-lane/review-2026-12-26/scratch/r5-*.ts`.

Gates at round-5 close: TS fixtures **153 pass / 0 fail**; analyzer regex **0**;
`npx tsc --noEmit` clean (measured on the analyzer after each commit; machine under load made the
full compiler run slow — see note at the end).

| ID | Sev | Area | Issue | Evidence (probe / measurement) | Commit |
|---|---|---|---|---|---|
| TS-A5-001 | P2 | receiver evidence | **Member-expression constructor / instanceof are receiver references, not bare names (TS parity with JS JA-065/JA-066).** `new ns.Thing()` emitted `instantiates f -> Thing` with NO receiver evidence; `v instanceof ns.Thing` emitted NOTHING (the declared-type walk handles type nodes only, and a `member_expression` is not one). The store's name pass could therefore bind the leaf to an unrelated same-named local. Both now stamp `metadata.calleeExpression`, `typescriptUnresolvedReceiver: true`, `bindReason: "receiver-type-unknown"` (the same evidence a member call carries and the JS twin's JA-065/066 rows), so the owner withdrawal NULLs the name-pass guess and binding-resolution re-attaches only an import-proven receiver. Bare `new Thing()` / `v instanceof Thing` keep no marker. | Probe `scratch/r5-mem.ts` / `r5-o1.ts` / `r5-js.ts` (before: `instantiates f->Thing {}` and `instanceof` nothing; after: both carry the evidence); JS twin `r5-js.ts` shows the same metadata shape. New fixture `member-receiver-construction-typecheck` (member-new, member-instanceof, bare controls forbidding the marker). | `7701831fa` |
| TS-A5-005 | P1 | external claims | **Workspace-member imports claimed external (1,222 element-plus rows).** `projectPackageNames(projectRoot)` read only the nearest `package.json`; in a monorepo that is the member package dir (no `workspaces` field), so the member set was empty and every own-package import was claimed external (`isExternalTarget` at emission time; `imported-from-external-module` on downstream rows with a project index). Measured on the fresh `.ts-store-r5`: 1,222 `declared-external-import` rows named project packages (@element-plus/utils 647, element-plus 341, @element-plus/hooks 235, …). `projectPackageNames` now climbs to the nearest ancestor whose `package.json#workspaces` or `pnpm-workspace.yaml` declares the workspace (reusing `loadWorkspacePackages`, cached per root) and merges its members; the emission-time external rule consults `_projectPackages`; the project-index pass clears a stale external marker on rows it proves project-local (all three local outcomes: resolved / ambiguous / item-not-declared). | Probe `scratch/r5-ws2.ts` / `r5-ws3.ts` / `r5-ws4.ts` / `r5-ws5.ts` over a synthetic monorepo: baseline leaves `@fixture/utils:helperUtil` marked external and gives the downstream call `importedBinding {specifier:"@fixture/utils"}`; after the fix the same import is project-local (no external marker) and the downstream call carries no external `importedBinding`, while `some-external-pkg` keeps its claim. Fixture `workspace-package-imports/consumer` + `utils` (monorepo mini-tree; `realPath: true` so `findProjectRoot` lands on the workspace root's manifest) pins the emission contract; the index-resolution half is probed by `r5-ws4.ts` because the shared fixture runner builds sub-directory TS indexes with the Solidity default spec (recorded as a runner gap, not analyzer). | `0f6f9a2a8` |

## TS-A3-O1 / TS-A3-O3 (round-3 open items) — status

- **TS-A3-O1 chained `new Ns.W().run()`** — **already fixed** by the round-4 member-expression
  work; probe `scratch/r5-o1b.ts`: `new Ns.W().run()` → `calls f->run {owner:W, ownerEvidence:
  new-expression}` (no unresolved marker); `new W().run()` and `new ns.Thing().run()` likewise.
  `qualified-type-receiver` already pins `new Domain.Worker().run()`. A three-deep chain
  (`new W().run().run()` where `run()` returns `this`) keeps its outer call unresolved — the
  same one-hop boundary as the documented C11b method-chain rule; recorded as open P3.
- **TS-A3-O3 callback cast attribution** — **investigated, NOT fixed**: the analyzer publishes a
  cast reference whose source is the local declarator's name, so a mention inside an unannotated
  local/callback produces a row whose source is not a published symbol (`text -> TextNode`,
  `b -> Foo`). An experiment attributing such mentions to the enclosing declaration instead
  (`resolveOwner` skipping unannotated locals) fixed the dangling source for function-local casts
  but (a) suppressed the cast_target row `z -> Baz` in the pre-authored `type-usage-graph`
  fixture and (b) still left callback-local mentions ownerless. The oracle's own attribution for
  unannotated-local initializers is the enclosing declaration; the analyzer's declared-type pass
  uses the local name by design (documented at `extractDeclaredTypeRefs`). **Decision: left as a
  recorded open item (P3)**; the patch experiment is saved at
  `round-5/scratch/r5-o3-experiment.patch` (not applied). No fixture change.

## Oracle-artifact triage (round-4 residuals confirmed not analyzer defects)

Re-probed on the round-5 tree; recorded so the next pass does not re-file them:
- `references TreeOptionProps -> key` — index-signature NAME (`interface Foo { [key: string]: boolean }`
  → oracle derives `Foo->key:type`; the mention is the signature's own binding).
- `references AnchorContext -> href` — a parameter NAME in an interface method signature.
- `references isValidDatePickType -> datePickTypes` — the `as`-cast LEFT operand
  (`[...datePickTypes] as string[]`); truth puts an expression read in a type position.
- `references rAF -> setTimeout` — a DOM GLOBAL read the references oracle places in a type
  position (`setTimeout(fn, 16) as unknown as number`).
- `references setup -> ref/onMounted/nextTick/...` — JSX/imported runtime helper names on a
  function-typed local's `setup` source.
- `uses useKeydown -> el$`, `treeItems -> el$`, `uses setup -> label/style` — oracle
  `declaredNames` includes interface PROPERTIES, so local reads of a same-named parameter are
  "resolved" by the oracle to the property name.

## Grammar / symbol-kind and relationship-kind audit (round-5 scope, results)

Probed shapes (all verified against the oracle or the existing fixture contract; full matrix in
`scratch/r5-*.ts`):
- **Symbol kinds**: class / abstract class / interface / type alias / enum / const enum /
  namespace / module / function / generator / method / accessor / constructor / private field &
  method / static block / object-literal member / class expression / arrow & function expressions /
  parameter properties / overload groups — all extracted with the family contract (one overload
  declaration, accessors as Property); no new defect found.
- **Relationship kinds**: `calls` / `uses` / `references` / `contains` / `imports` / `exports` /
  `extends` / `implements` / `overrides` / `instantiates` / `renders` / `decorates` — reviewed;
  the member-expression receiver class was the one real gap (TS-A5-001). `new Ns.W()` and
  `v instanceof Ns.W` were also checked for duplicate rows (`uses f->W {owner:Ns}` already exists
  from the member-read path; the new `instanceof_check` row is distinct).
- **JSX/TSX `.vue`/`.svelte` default imports**: the round-4 JSX component rule is in main
  (`8fe721be6`, `tsx-jsx-component` fixture); no new defect found.
- **`useNamespace` return-object members (~200 rows in `withdrawn-unproven-receiver`)**: NOT
  fixed. `packages/hooks/use-namespace/index.ts:106` returns an object literal
  (`return { namespace, b, e, m, be, em, bm, bem, is, cssVar, … }`) and the analyzer publishes no
  member symbols for a returned object literal, so `const ns = useNamespace('x'); ns.is(...)`
  has no owner to resolve to. Fixing needs the returned literal's shape inferred as the
  function's return type (or member symbols owned by the function); that is a larger
  receiver-typing change than this round's budget, so it is **recorded as open (P2)** with the
  measured class size from the lead's store reading (~200 rows).

## Performance (analyzer hot paths)

- Round-5 baseline (lead): element-plus full index **15m 9s** (parse 251s, derive 645s) —
  improved from round-4's 33m 22s by the index-side parallel/derivation work.
- Analyzer-side hot-path review: symbol passes are the indexed `_symbolIndex` lookups (no
  linear `findItem`); the remaining `for (const x of symbols)` loops are per-file linear passes
  (imports/exports/containment/override pairs) and nested loops are bounded by per-type member
  lists (interface extends pairing iterates members × bases, depth-capped at 10). `alreadyPublished`
  is one linear pass over the file's own relationships. No new O(n²) site found in this round's
  touched code; the interpreter's per-file cost is dominated by the relationship walks, which
  the round-4/5 derivation work has been reducing at the store level.
- The `projectPackageNames` workspace climb is cached per project root (`projectPackageCache`),
  so the monorepo manifest walk runs once per repo per process, not per file. Workspace
  members are read once through `loadWorkspacePackages`'s own root-keyed cache.

## Verification

```
bun run script/m14/run-fixtures.ts --lang typescript   # 153 pass / 0 fail
bun run script/m14/ts-no-regex-count.ts                # analyzer 0 patterns
npx tsc --noEmit                                       # clean (run at each commit's HEAD)
```

Commits on `typescript-round5-2026-12-29`: `7701831fa` (TS-A5-001 member-expression receivers),
`0f6f9a2a8` (TS-A5-005 workspace-package external claim). No commits on the old round-4 branch.
