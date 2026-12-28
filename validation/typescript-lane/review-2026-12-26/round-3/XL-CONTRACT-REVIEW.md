# Cross-language bridge contract — TypeScript lane review (2026-12-27)

Scope: the two-plane cross-language model merged into main (`f004929ce`, `9c3d3cf17`):
`docs/CROSS-LANGUAGE-BRIDGE-CONTRACT.md`, `src/ast/bridge-contract.ts`,
`src/ast/bridge-extract.ts`, `src/ast/bridge-pairing.ts`, `brain_bridge_fact` /
`brain_bridge_link`, `script/xl/verify-bridge-contract.mts`.

Gate: `npx tsx script/xl/verify-bridge-contract.mts` → 19/19 passed (was 15/15 before this review).

## What changed for the TypeScript lane

The cross-language hand-off is no longer a synthetic `brain_relationship` row. It is a
**bridge fact** (`brain_bridge_fact`) extracted from the AST, paired by a contract key into
`brain_bridge_link`. The shared extractor (`bridge-extract.ts`) covers TypeScript/TSX/JS/JSX
through `extractJsRoutesAndRequests`, `extractJsSubprocess` and `extractImportFacts`; it runs
for every parsed file from `engine.ts` (`extractBridgeFacts(...)` appended to
`ParseResult.bridgeFacts`) and the indexer stores the facts + runs `pairStoredBridgeFacts`.

## Fixes in this review

1. **Client `api.get('/x')` was a route DEFINITION fact** (commit 239ad6acc). The JS/TS arm
   matched any receiver in `app|router|server|fastify|api|routes?` followed by a verb and a
   path literal, so a client call `api.get('/api/b')` registered a definition fact — the same
   false claim TS-B3-001/JA-038 fixed in the relationship plane. A definition now requires a
   handler argument (>=2 named children in the arguments node) and `api` is no longer a
   server-router name; the client arm emits the request fact instead. Gate gained a
   negative + a positive check (15/15 → 17/17).

2. **NestJS decorator routes** (commit 1f5ce7a3d). `@Controller('users')` + `@Get(':id')`
   on a method produced 0 facts. In the TS grammar a method decorator is a SIBLING of the
   member in `class_body` (not a child of `method_definition`); the extractor now attaches the
   pending decorator to the next member, composes the path (`/users/{}`) and emits
   `http-contract defines GET /users/{} -> findOne`. Gate check added (17/17 → 18/19).

3. **CommonJS `require('./tool.py')` import fact** (commit 1f5ce7a3d). Only `import_statement`
   produced `import-path` facts, so a `require(...)` handed to a Python script was invisible.
   The AST callee must be the bare identifier `require` (a member call `foo.require(...)` is
   excluded). Gate check added.

## TypeScript gaps still open (recorded)

- **FFI for TS**: the new shared extractor has no TS arm for `napi` / `require('./x.node')`
  facts; only the old relationship-plane `.node` arm covers it (TS-R-041). Needs a
  `BridgeFact` for the `.node` boundary.
- **generated-code for TS**: the shared extractor has no `generated-code` arm; the old
  deriveBridgeEdges handles `.pb.ts`/sibling schemas.
- **TS decorator routes only NestJS** (`@Controller`/`@Get`/`@Post`/`@Put`/`@Patch`/`@Delete`
  on classes); decorators on exported classes are wrapped by `export_statement` and handled.
- **Old + new planes run side by side** (same finding as the Python review): both
  `applyCrossLanguageEvidence` (old, writes `is_cross_language` rows) and
  `pairStoredBridgeFacts` (new, writes `brain_bridge_link`) are live; a consumer of
  `brain_bridge_link` is not wired yet.

## Verification

- `npx tsx script/xl/verify-bridge-contract.mts` → 19/19
- `bun run script/m14/run-fixtures.ts --lang typescript` → pass/0
- `npx tsc --noEmit` → clean
- End-to-end fixture `round-3/fixtures/xl-bridge` (TS `fetch` + Flask route): bridge fact
  pair + link derived (typescript ↔ python, `GET /api/users/{}`).
