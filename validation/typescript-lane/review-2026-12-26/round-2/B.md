# TS review round 2 — workstream B (store resolution + cross-language bridges)

Date: 2026-12-26. Owner: ts-review-b. Worktree: `typescript-review-2026-12-26`.
Scope: TS store-side resolution (`src/ast/typescript-*.ts`, `binding-resolution.ts`,
`build-binding-index.ts`) and TS cross-language bridges (`cross-language-bridges.ts`,
`cross-language-symbol-discovery.ts`, `cross-language-relationship-mapper.ts`,
`data-flow-analyzer.ts`, `apply-guards.ts`).

Verification baseline: `bun run script/m14/run-fixtures.ts --lang typescript` → **130 pass / 0
fail**; `npx tsc --noEmit` → clean for every file in this workstream (the 4 tsc errors seen at
one checkpoint were in concurrently-edited `real-typescript-analyzer.ts`); route gate
`npx tsx validation/cross-language-fixtures/routes/verify.mts` → **12/12**;
`npx tsx script/m14/ts-no-regex-count.ts` → analyzer 0 patterns (no regex literal added by
any commit here; the client-request helper uses string index scanning).

| ID | Sev | Issue | Evidence (probe / file:line) | Fix commit |
|---|---|---|---|---|
| TS-B2-001 | P2 | **Stdlib vocabulary missed 104 standard names.** The hand-written `LIB_FILES` listed 15 libs and not the default es2022 target's closure, so `BigInt`, `WeakRef`, `FinalizationRegistry`, `Proxy`, `SharedArrayBuffer`, `Atomics`, `AsyncIterator` and 97 others fell to `notInVocabulary` instead of being declared external. | `scratch/store2-libvocab.ts` (104 missing of 2026 declared); `scratch/store2-libvocab2.ts` before: `declared 0, notInVocabulary 5`; after: vocabulary 1922→1986, 4/5 declared with lib citation, non-lib name declined; `scratch/store2-libvocab3.ts` rerun declared 0 (idempotent). `typescript-lib-external-declaration.ts` `LIB_ROOTS` + `libClosure()` follow each root's `<reference lib=…>` edges. | `c25b2e82c` |
| TS-B2-002 | P2 | **tsconfig `paths` alias treated as external.** `@/lib/f` is project code, but the analyzer's locality test knows only relative/absolute/workspace packages, so the import edge got `isExternalTarget: true` + `refused-external-claim` and every call bound to the alias got `declared-external-import` with NULL target. | `scratch/store2-pathalias.ts` on a 3-file fixture: before `calls def/helper/member → NULL, declared-external-import`; after `run: {scanned:3, bound:4, importRowsCleared:3}` (bare, default, + member call through resolved export), rerun acts 0. New pass `typescript-path-alias-resolution.ts`: resolves the project's own `path_aliases`, requires the module to EXPORT the bound name (or its single default), member resolution needs the owner to declare exactly one member; ambiguity declines. Wired into `apply-guards.ts:180` and by the lead in `parallel-indexer.ts:14666/16268`. | `1433cdf71` |
| TS-B2-003 | P2 | **NestJS decorator routes never became definitions.** `@Controller('users')` + `@Get(':id')` composes to `brain_symbol.api_contract_path = /users/:id`, exactly the shape ASP.NET has, but `deriveHttpContract` had no arm for it. | `scratch/store2-bridge-fixture.ts` on `scratch/.tmp-fx3` (Nest controller + Python `requests.get`): before http-contract 0; after `composed 3`, `/users/{}` pairs with `/users/7` → `findOne`. Guard: only files carrying `@Controller(` so a client `fetch('/api/users/5')` symbol (also stamped `api_contract_path`) is NOT mistaken for a definition. | `af492ba24` |
| TS-B2-004 | P2 | **Next.js App Router route files never became definitions.** `app/api/users/route.ts` exporting `GET` IS the route `/api/users`; the bridge table had no filename-based arm, so a client calling it linked to nothing. | `scratch/store2-bridge-fixture.ts`: after the fix `GET` at `/api/users` pairs with `/api/users` (both TS and Python request sites); route groups dropped, `[param]` → `{}`. | `af492ba24` |
| TS-B2-004b | P2 | **base-URL client call on an api/client/service receiver missed.** `tasksApi.get(BASE + '/tasks/run')` extracted `/tasks/run` but the helper's acceptance test only allowed absolute (`://`) or template (`${`) literals, so the Nest/Flask route stayed unlinked. | `scratch/store2-bridge-fixture.ts`: before no `/tasks/run` row; after `/tasks/run` pairs with Flask `run_task`. `clientRequestLiterals` accepts a leading-slash path for a receiver ending in `api`/`client`/`service` (no regex). | `787e5e9cb` |
| TS-B2-005 | P2 | **Default import through a barrel never resolved.** `import h from './barrel'; h()` where the barrel does `export { default } from './lib'` left `h` NULL: the barrel declares no default symbol and the re-export chain looked for a *declaration* named `default` (the analyzer records the default under the target's declared name). | `scratch/store2-shapes.ts` synthetic matrix: before `default import via barrel → null`; after `→ s_helper` (4/5 shapes resolved; see TS-B2-010 for the destructured-require gap). `binding-resolution.ts`: `resolveThroughReexports` answers `default` from the module's unique default export; the default-import route follows the chain when the direct default is absent; zero/several decline. | `acb59c2e6` |
| TS-B2-006 | P1 | **i13 withdrew a correct path-alias binding.** The reachability BFS resolved RELATIVE specifiers only, so a call bound through `import { helper } from '@/lib/f'` was judged "no import reaches" and withdrawn as a name coincidence. | `scratch/store2-i13-probe.ts`: before `alias: withdrawn 1`; after `alias: withdrawn 0`; barrel and namespace kept; negative control (`import './other'` + call bound to `src/lib/f.ts`) still `withdrawn 1`. `typescript-i13-scoping-refusal.ts`: `aliasTargets()` reads the project's `path_aliases` and contributes candidates alongside `specifierTargets` (no new regex literal). | `bbd7075c2` |

## Second-pass review: what was checked and what remains open

### Verified working (no change needed)
- **Store pass wiring/order** — `applyTypeScriptAliasRebind` → `resolveTypeScriptNamespaceOwners`
  → `applyTypeScriptPathAliasResolution` → `applyTypeScriptLibExternalDeclaration` →
  `applyTypeScriptFieldAccessRestore`, on both full (`parallel-indexer.ts:14638..`) and bounded
  (`:16260..`) paths; each idempotent; path-alias pass wired by the lead at `:21`, `:14666`,
  `:16268`.
- **Route linking** — express/fastify/generic router definitions, fetch/axios/instance requests,
  template/base-URL spellings, module-level and function-nested routes; `routes/verify.mts` 12/12.
- **TS↔JS / family handling** — `mts`/`cts` map to `typescript`, `tsx` is a real language id in
  every switch (`cross-language-symbol-discovery.ts`, `cross-language-relationship-mapper.ts`,
  `data-flow-analyzer.ts`), and host checks use the family fallback (FFI `:920`, req/def routes
  `:1735/:1760`).
- **subprocess bridge** — `spawnSync('python3', ['scripts/tool.py'])` links the TS caller to the
  Python script with the site line (`scratch/.tmp-fx4`).

### Open / out of scope (recorded, not fixed here)
- **TS-B2-007 (P2, store recall, analyzer-side):** destructured CommonJS require
  (`const { helper } = require('./lib')` / `const { helper: h } = …`) emits
  `importedBindings: []` and no `importedBinding` on the call row, so no store pass can bind it.
  `scratch/store2-probe10.ts`; synthetic matrix shape 5 MISS. The fix belongs in
  `real-typescript-analyzer.ts` (`extractImportRelationships` require branch) — outside this
  workstream's write scope.
- **TS-B2-008 (P3, xl):** FFI `.node` boundary in `scratch/.tmp-fx4/src/addon.ts` produced no
  `ffi` bridge — the `declarations` population requires a callable/constant symbol whose body
  carries `napi`/`.node`, but `require('./native.node')` binds a bare `constant` with no body,
  and the far side (.c/.rs) has no same-named definition. Needs a native counterpart fixture to
  validate before changing the detector.
- **TS-B2-009 (P3, xl):** generated-code convention covers `.pb.ts`/`.g.ts` but `.g.ts` is
  excluded from indexing by `analysis-exclusions.ts:33` (NOISE_FILE_PATTERNS), so a `.g.ts`
  source sibling can never appear in `files` for `deriveGeneratedCode`. Not a bug in the bridge
  (the exclusion is intentional); a `.pb.ts` fixture with a `.proto` sibling is the testable
  shape and was not exercised here.
- **TS-B2-010 (P3, docs/ledger):** path-alias pass was initially measured at
  `vocabularySize 1986`; the store's own lib vocabulary is derived at call time so a project
  without `typescript` installed declines cleanly (no change needed).

## Indexer wiring note for the lead (TS-B2-002)

The lead already added the pass after the alias arm. Exact snippet/position as it stands:

```ts
// parallel-indexer.ts imports (near the other TS store passes)
import { applyTypeScriptPathAliasResolution } from "./typescript-path-alias-resolution"

// runPostProcessing, AFTER resolveTypeScriptNamespaceOwners and BEFORE applyTypeScriptLibExternalDeclaration
try {
  const tsPathAlias = applyTypeScriptPathAliasResolution(rawDb as any, projectId)
  if (tsPathAlias.bound > 0 || tsPathAlias.importRowsCleared > 0) {
    _log.log(
      `        typescript path-alias resolution: bound ${tsPathAlias.bound}, cleared ${tsPathAlias.importRowsCleared} ` +
        `of ${tsPathAlias.scanned} scanned (ambiguous ${tsPathAlias.ambiguous}, not exported ${tsPathAlias.notExported})`,
    )
  }
} catch (tsPathErr: any) {
  log.warn("typescript path-alias resolution failed", { error: tsPathErr?.message })
}
```

It runs BEFORE the lib arm because it BINDS; the lib arm only re-labels rows no resolver could
bind. Same call is on the bounded path; `apply-guards.ts:180` has it too.

## Probe inventory (all `validation/typescript-lane/review-2026-12-26/scratch/`)

| probe | what it proves |
|---|---|
| `store2-libvocab.ts` / `store2-libvocab2.ts` / `store2-libvocab3.ts` | vocabulary gap, fix coverage, idempotency |
| `store2-pathalias.ts` | path-alias pass binds 4 rows / clears 3 false external claims / rerun 0 |
| `store2-bridge-fixture.ts` | Nest + Next route definitions pair with Python/TS requests |
| `store2-shapes.ts` | import-shape matrix (barrel alias, default-via-barrel, require-equals, type-only alias, destructured require) |
| `store2-i13-probe.ts` | alias reachability kept + negative control withdraws |
| `store2-probe1..11.ts`, `store2-binding*.ts`, `store2-ns-binding.ts`, `store2-ns-crossfile.ts`, `store2-fixture-resolve.ts`, `store2-route-debug.ts`, `store2-bridge-debug.ts` | analyzer emission shapes used to decide the above |
