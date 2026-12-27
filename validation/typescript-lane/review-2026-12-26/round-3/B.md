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
| TS-B3-009 | P2 | **TSX `renders` of a default-imported `.vue` component never bound.** A `<script setup>` SFC has an IMPLICIT default export (the component itself), which no script statement spells, so the store's `defaultExportNames` was empty for these files; `renders` was also absent from `BINDING_LABELS`/the row loader. | Fixture `round-3/fixtures/vue-sfc`: before `renders StepCard → NULL`; after `renders StepCard → src/Step.vue:ElStepCard:1`, basis `import-binding`. Options-API TS seam (`TypedPanel`) and renamed JS Options SFC (`ActualName`) bind the same way. Vue 66/0, svelte 58/0, TS 142/0. | `b2f1cc621` (vue implicit default export + `localName` on every default-export row) · `0b78481a1` (`renders` in `BINDING_LABELS` + row loader) |
| TS-B3-008 | P3 | **Unmarked-gap call on an externally-typed receiver / barrel-to-external leaf.** 261 TS rows were unbound with no policy at all (census INTERNAL_UNRESOLVED). Decidable: 61 calls whose `metadata.owner` the same file imports from an external package (`Dayjs`, `TinyColor`, …), 21 whose leaf comes from a project barrel re-exporting an external package (`../types` → `@vue/shared`). | WAL-safe backup of the element-plus store: before 261 unmarked gaps; run1 `{scanned:261, declared:82, ownerExternal:61, barrelExternal:21}`; run2 0; after 179. `typescript-external-receiver-disposition.ts`; wired in `apply-guards.ts:218`. | `1e2f6f5bb` |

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

- **TS-B3-008 (P3, DONE — see table row above): unmarked gap on externally-typed receivers.**
  The real store had 261 TS-source rows unbound with NO `bindingPolicy`/`isExternalTarget`/
  `externalReason` (the census INTERNAL_UNRESOLVED bucket). The decidable classes were 61 calls
  whose `metadata.owner` the SAME file imports from an external package (`Dayjs`, `TinyColor`,
  `MarkdownRenderer`, `VueWrapper`, …) and 21 calls whose leaf the same file imports from a
  project barrel that re-exports it from an external package (`../types` → `@vue/shared`,
  `../strings` → `@vue/shared`). New pass `typescript-external-receiver-disposition.ts` writes
  `bindingPolicy: declared-external` + `externalReason` + an `externalProof` citing the hop
  (owner not shadowed; barrel hops only through re-export clauses, depth-bounded, to an
  external specifier); never binds and only selects unmarked rows. On a WAL-safe backup:
  261 → run1 declared 82 (owner 61 + barrel 21) → run2 0 → 179 remain. Wired into
  `apply-guards.ts` (`1e2f6f5bb`).
  **Residual (179 rows, undecidable by this rule):** 150 have no `metadata.owner` and name
  project-barrel or type-parameter symbols (`CascaderNode`, `FormItem`, `Aside`,
  `UseNamespaceReturn` members like `is`/`commit`, `K`), 21 have an owner the file does not
  import externally as a type (`Store`, `FlushList`, `DayOrDays`) — these need receiver typing
  or a barrel-to-type analysis and remain an open honesty item.
- **TS-B3-011 (P3, stdlib gap):** stdlib calls still unmarked without owner: `Number` (11),
  `setTimeout` (10), `expect` (16), `requestAnimationFrame` — they carry no `importedBinding`
  so `typescript-lib-external-declaration` (which reads `target_external` only for non-owned
  rows) does not claim them; the analyzer's `isExternalTarget` covers `Number`/`setTimeout`
  (`runtime-global`) but `expect` (test frameworks) and `requestAnimationFrame` in the unmarked
  set are worth a lib/test-runner arm. Not fixed (would touch the shared gap classifier).
- **TS-B3-009 (P2, DONE — see table row above):** the TSX→vue `renders` chain is fixed by
  `b2f1cc621` (vue `<script setup>` implicit default export + `localName` on default-export
  rows) and `0b78481a1` (`renders` in `BINDING_LABELS` + row loader). Verified on fixture
  `round-3/fixtures/vue-sfc`: `renders StepCard → src/Step.vue:ElStepCard:1`, basis
  `import-binding`; Options-API TS seam (`TypedPanel`) and renamed JS Options SFC
  (`ActualName`) bind the same way.
  **Residual ordering note for the lead:** `script/apply-guards.ts --apply` (which runs
  `applyP02BindingGates`) refuses a *bound* TSX→vue `renders` row as
  `refused-non-code-target-language` (`vue` is in `NON_CODE_LANGUAGES`); a plain
  `bb index --force` or `--post` binds it and leaves it bound (measured both ways), so the
  shipped `bb index` flow is fine. Only a guard pass run after indexing would un-bind it;
  an exemption for `renders` with target language `vue`/`svelte` whose target file is the
  module the source's own import names (or `isVueComponent`/`isSfc` metadata) would make the
  guard pass agree. Not requested as a blocker.
- **TS-B3-010 (P3):** `refused-non-code-target-language` `renders` rows (162) bind to markdown
  doc headings (`docs/.../tour.md`) — the gate refused them correctly; the row could stay a
  GAP or bind through the import (same family, shared with the gap classifier).

## Cross-language TS↔X coverage (mechanisms that exist vs. missing)

Closed mechanism vocabulary (`cross-language-evidence.ts`): `import-path`, `include-chain`,
`ffi`, `subprocess`, `http-contract`, `generated-code` (+ `DECLARED` metadata channels `ffi`,
`generatedFrom`, `bridgeMechanism`).

| TS ↔ X | mechanism(s) present | where | missing / not covered |
|---|---|---|---|
| TS ↔ JS / JSX / MJS / CJS | same family (aliased; no cross-language claim); `import-path` for `.ts`↔`.js` require/ESM pairs | `cross-language-evidence.ts` `LANG_FAMILY_*` | dual-package interop beyond import edges not modelled (by design, same family) |
| TS ↔ TSX / MTS / CTS / Vue / Svelte | same family (aliased to typescript everywhere: `LANG_FAMILY_*`, route hosts, symbol discovery, data flow); `import-path`; `renders` via `<script setup>` default export (TS-B3-009) | `LANG_FAMILY_SF/TF`; `binding-resolution.ts` | `.vue`/`.svelte` `exports → default` row stays target NULL by design (the component Class is reached via `defaultExportNames`) |
| TS ↔ Python | `http-contract` (TS fetch/axios/express/Nest/Next ↔ Flask/FastAPI requests), `subprocess` (`spawnSync`/`exec`/`execFile`/`child_process` ↔ `.py`), `ffi` (`.node` addon ↔ native) | `ROUTE_*`, `SPAWN_CALL`, `FFI_DECLARATIONS`, `.node` require arm | GraphQL (gql tagged templates ↔ schema) missing; TS→Python direct call/gRPC missing; Python-wheel/package import missing |
| TS ↔ GraphQL | **MISSING** — only `generated-code` filename convention (`.g.ts`) and `/graphql` endpoint discovery mention GraphQL | `GENERATED_CONVENTIONS`; `cross-language-symbol-discovery.ts` | a TS `gql\`…\`` template or Apollo/`useQuery` client call does NOT link to a `.graphql` field; schema↔resolver not linked |
| TS ↔ C / C++ / Rust / Zig / ObjC | `ffi` (declaration host `.node`/`napi`/`node-addon-api`; far-side unique same-name definition over `NATIVE_LANGS`) | `FFI_DECLARATIONS` hosts js/ts; `NATIVE_LANGS` = c,cpp,rust,zig,objective-c,csharp,swift,go,julia,java | no JNI/WASM bridge; far side must be unique same-name (ambiguous declines); napi-rs only via `.node` require |
| TS ↔ Go / Java / Kotlin / C# / Dart / Swift | `http-contract` (client ↔ their route defs), `ffi` (java NIO / csharp DllImport / swift `@_silgen_name` / go cgo / julia ccall / kotlin) | `ROUTE_DEFINITIONS`/`ROUTE_REQUESTS`, `FFI_DECLARATIONS` | no TS↔Go/Java package-import bridge; no gRPC; no GraphQL |
| TS ↔ bash / shell | `subprocess` (spawn/exec of `.sh`/`.bash` literal) | `SPAWN_CALL` + `SCRIPT_EXTS` | no HTTP bridge; no `import-path` |
| TS ↔ protobuf / `.proto` | `generated-code` (`.pb.ts`/`.pb.js` ↔ `.proto`; sibling tree via unique basename, TS-B3-006) | `GENERATED_CONVENTIONS` + unique-basename fallback | `.g.ts` excluded from indexing (declared boundary, TS-R-042); `.graphql` codegen only by filename |
| TS ↔ HTML / CSS / SCSS / YAML / JSON / Markdown | — (non-code; `refused-non-code-target-language`) | `NON_CODE_LANGUAGES` | not bridges; out of scope |

Not in the vocabulary at all: **gRPC**, **GraphQL client↔schema**, **WASM host/guest**,
**napi-rs TS↔Rust** (only `.node` require recognised).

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
