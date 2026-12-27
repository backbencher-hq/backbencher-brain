# TS review round 3 — workstream B (store resolution + cross-language)

Date: 2026-12-27. Owner: ts-review-b. Worktree: `typescript-review-2026-12-26`.
Scope: TS store-side resolution (`src/ast/typescript-*.ts`, `binding-resolution.ts`,
`build-binding-index.ts`) and TS cross-language bridges (`cross-language-bridges.ts`,
`cross-language-evidence.ts`, `cross-language-symbol-discovery.ts`,
`cross-language-relationship-mapper.ts`, `data-flow-analyzer.ts`, `apply-guards.ts`).

Verification baseline: `bun run script/m14/run-fixtures.ts --lang typescript` → **142 pass / 0
fail**; `npx tsc --noEmit` → clean; `npx tsx script/m14/ts-no-regex-count.ts` → analyzer 0
regex patterns (every fix here uses string helpers or the existing per-lane patterns — no new
regex literal); cross-language route gate → 22/22; bridge gate
`script/xl/verify-rvb1-3-bridges.mts` → 13/13.

| ID | Sev | Issue | Evidence (probe / file:line) | Fix commit |
|---|---|---|---|---|
| TS-B3-001 | P1 | **A client `api.get('/path')` was registered as a route DEFINITION.** The JS/TS route-definition regex matched any `api`/`client`/`router` receiver followed by a verb + path literal, so an axios instance call `api.get('/api/orders')` became a definition; a Python `requests.get('/api/orders')` then bridged to the client function — a FALSE cross-language claim. | `scratch/store3` fixture `tmp-fx5`: before 1 `http-contract` bridge (source the Python function, target the TS client `load`); after 0. `cross-language-bridges.ts`: `ROUTE_DEFINITIONS` direct-verb entries carry `needsHandlerArg`, and the scan requires the next non-space char after the path literal to be `,` (a route registration passes a handler); a client call closes at `)`. Route gate still 22/22. | `855dd0f3f` |
| TS-B3-002 | P0 | **A Node stdlib import was refuted and bound to a same-named project symbol.** `import { join } from 'path'` stores `isStdlib:true`, no `externalSpecifier`; `refuteUnprovableExternalClaims` treated the empty specifier as "leaf must name exactly one project declaration", cleared the external claim, and the name arms bound `path:join` → `src/b.js:join`. The row ended with a target AND `refused-external-claim`. | `scratch/store3-refute.ts` (in isolation: stdlib row refuted), fixture `.tmp-fx6` row `…:rel:file:src/a.ts:path:join:imports:1`. Fixed by the lead: `refuteUnprovableExternalClaims` selects `is_stdlib` and skips rows the analyzer marked stdlib. | `b218e287d` (lead) |
| TS-B3-003 | P1 | **Path-alias pass looked up the LOCAL name instead of the ORIGINAL export name.** `import { Foo as Bar } from '@/lib/f'` binds local `Bar` to export `Foo`; a type-position reference `Bar` stayed unresolved (declared-external-import) because the pass asked the export surface for `Bar`. | `scratch/store3-probe1`/`store3-probe2`: before `references Bar → NULL, isExternalTarget 1`; after `references Bar → src/lib/f.ts:Foo:1, basis ts-path-alias-import`. `typescript-path-alias-resolution.ts` maps local→declared from the import edge (`target_external`'s `:declared` and `metadata.alias`). | `a574708f9` |
| TS-B3-004 | P2 | **`import { default as X } from '@/lib/f'` never bound.** The analyzer records `declaredKind: "named"` with `declaredName: "default"`; the pass only treated `declaredKind === "default"` as a default-export lookup. | `scratch/store3-probe6`: before `imports @/lib/f:default → NULL`; after `→ src/lib/f.ts:helper:1`. `resolveExport` now treats a lookup of the name `default` as a default-export query whatever the kind says. | `d24ec2d6d` |
| TS-B3-005 | P2 | **Module-level calls through an alias were skipped.** A call at module scope has `source_symbol_id IS NULL` (`source_external = relative path`); the candidate query INNER JOINed `brain_symbol`, so `X()` at module level stayed unresolved. | `scratch/store3-debug7`: before `calls X → NULL`; after `calls X → src/lib/f.ts:helper:1`. The query is now `LEFT JOIN brain_symbol` with a `source_external`→file fallback. | `d24ec2d6d` |
| TS-B3-006 | P3 | **`generated-code` could not find a schema in a sibling tree.** The filename-convention search only climbed UP from the generated file, so `protos/user.proto` + `src/user.pb.ts` (a normal protobuf layout) never joined, though the artifact was identified as generated. | `scratch/store3-gen2`: before 0 bridges; after `generated-code ← protos/user.proto`; two same-named protos decline (ambiguity). A unique-basename fallback matches the source anywhere in the project, requiring EXACTLY ONE candidate. | `814aa2366` |
| TS-B3-007 | P1 | **Alias rebind ignored a shadowing parameter.** `import { basename as pb } from './path'; function f(pb){ return pb() }` rebound `pb` → `path.ts:basename`, although the parameter is in scope for the whole body by construction (a wrong edge). | `scratch/store3-alias-shadow.ts`: before `rebound=1 → s_base`; after `rebound=0 → NULL` (plain alias call still rebounds). The pass now reads `brain_symbol.parameters` (the same scope-exact shadow guard the binding planner uses) and declines. | `eea9154e1` |

## Verification measurements

- **False-positive fixture (TS-B3-001)**, `scratch/.tmp-fx5`: `api.get('/api/orders')` (axios
  instance in `src/client.ts`) + `requests.get(...)` in `consumer.py`. Before: 1 http-contract
  bridge targeting the client function. After: **0**.
- **Nest + Next + Flask fixture** (`scratch/.tmp-fx3`) still links: `/users/{}`↔`/users/7` →
  `findOne`, `/api/users`↔`/api/users` → `GET`, `/tasks/run`↔`/tasks/run` → `run_task`.
- **Alias fixtures** (`scratch/.tmp-fx2`, `.tmp-fx7`, `.tmp-fx8`): bare, default, default-as,
  member and module-level alias calls all bind with basis `ts-path-alias-import`; the ambiguity
  case (two same-named exports) declines.
- **Route gate** `npx tsx validation/cross-language-fixtures/routes/verify.mts`: 22/22.
- **Bridge gate** `npx tsx script/xl/verify-rvb1-3-bridges.mts`: 13/13.
- **Regex** `npx tsx script/m14/ts-no-regex-count.ts`: 0 patterns for the analyzer.

## Real-store observations (`.ts-store`, element-plus, 2,583 files)

- TS-source unresolved calls: `declared-external-import` 2,680 (external packages: `vue`,
  `@element-plus/utils`, `lodash-unified`, `@vueuse/core`, `dayjs`, `path`, `fs` — correctly
  external, not gaps); `withdrawn-unproven-receiver` 2,650; `terminal-local-binding` 973;
  unmarked gap 236 (stdlib lib names such as `Number`, `setTimeout`, `isArray`, `isString`,
  `beforeAll`, `afterAll`, `requestAnimationFrame` — see TS-B3-008 below).
- Cross-language bridges in the real store: `import-path` 651 (all vue→typescript; no
  same-family TS→TS rows), `include-chain` 33; no `http-contract`/`subprocess`/`ffi`/
  `generated-code` (this corpus has none).
- No policy+target contradiction remains after the lead's TS-B3-002 fix (the 2,273
  policy+target rows are `refused-external-claim` / `refused-non-code-target-language` /
  `refused-cross-language-leaf` on vue/bound rows, pre-existing shared-store state).

## Open / out of scope (recorded, not fixed here)

- **TS-B3-008 (P3, xl/store honesty): unmarked gap on project-side or stdlib names.** In the
  real store, ~236 TS `calls` are unbound with NO `bindingPolicy` and name things like
  `Number`, `setTimeout`, `isArray`, `isString`, `requestAnimationFrame`, `beforeAll`,
  `afterAll`, `use`, `writeProjectManifest`. Some are lib/stdlib (`Number`, `setTimeout`,
  `requestAnimationFrame`) and some are project functions whose import sits behind a barrel
  that re-exports from an external package (`./types` → `@vue/shared`). They should be
  disposed by the existing `declared-external`/lib vocabulary arms or a named policy rather
  than left as an unmarked GAP. This is mostly the lib vocabulary/barrel-reach question; a
  fix would touch `typescript-lib-external-declaration.ts` or the shared gap classifier.
- **TS-B3-009 (P2, TSX→vue `renders` gap, analyzer/vue side):** `tour.test.tsx` renders
  `TourStep` (default import from `../src/step.vue`) and `CarouselItem` (7) etc.; the `.vue`
  SFC symbol is `ElTourStep`, the `.vue` file has NO `exports` row, and `renders` is not in
  `BINDING_LABELS`, so the binding resolution cannot solve it. Belongs to the vue analyzer /
  render resolution (not in this workstream's write scope).
- **TS-B3-010 (P3):** `refused-non-code-target-language` `renders` rows (162) bind to markdown
  doc headings (`docs/.../tour.md`) — the gate refused them correctly; the row could stay a
  GAP or bind through the import (same family, shared with the gap classifier).

## Probe inventory (`validation/typescript-lane/review-2026-12-26/scratch/`)

| probe | what it proves |
|---|---|
| `store3-refute.ts` | stdlib import refuted by `refuteUnprovableExternalClaims` (TS-B3-002) |
| `store3-probe1.ts` / `store3-probe2.ts` | alias-in-type-position and barrel-chain shapes (TS-B3-003) |
| `store3-probe6.ts` | default-as alias + ambiguity decline (TS-B3-004) |
| `store3-debug5/7.ts`, `.tmp-fx8` | module-level call through alias (TS-B3-005) |
| `store3-gen.ts` / `store3-gen-debug.ts` / `store3-gen2.ts` | generated-code sibling-tree (TS-B3-006) |
| `store3-alias-shadow.ts` | alias rebind shadowing-parameter guard (TS-B3-007) |
| `store3-i13-workspace.ts`, `store3-i13-types.ts` | workspace-package / namespace i13 reachability (no false withdrawal) |
| `store3-subproc.ts` / `store3-subproc2.ts` | subprocess bridge spawnSync / exec / execFile forms |
| `store3-probe7.ts` | tsx/mts/cts family handling (langs, calls, routes) |
| `.tmp-fx3`, `.tmp-fx5`, `.tmp-fx6`, `.tmp-fx7`, `.tmp-fx8` | end-to-end fixtures (gitignored `.tmp-*`) |
