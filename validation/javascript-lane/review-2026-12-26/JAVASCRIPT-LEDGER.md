# JavaScript analyzer review — issue ledger (2026-12-26)

**Lane:** JavaScript (`src/ast/real-javascript-analyzer.ts`, `src/ast/js-*.ts`, JS store-side
resolution in `member-owner-resolution.ts` / `import-resolution.ts` / `parallel-indexer.ts`,
JS cross-language bridges in `cross-language-*.ts`, JS fixtures/gates/docs).
**Branch:** `javascript-review-2026-12-26` (own worktree; commit only JS-lane work).
**Phase 1:** REVIEW — id, description, evidence, fixed?, fix commit.

Legend: `OPEN` · `FIXED` (fixed + re-verified) · `BLOCKED` · `WONTFIX` (ruled) · `DUPLICATE`.
Severity: `P0` wrong edge/contract break · `P1` real recall or honesty defect · `P2` coverage
gap/missing feature · `P3` hygiene/doc truth.

Baseline (2026-12-26): `bun run script/m14/run-fixtures.ts --lang javascript` → 110 pass / 0 fail.

## Review passes (read-only, parallel)
- Pass A — core analyzer (`src/ast/real-javascript-analyzer.ts`) — lead probing + subagent probe.
- Pass B — store-side resolution + cross-language + wiring/docs/verification.
- Pass C — adversarial probes (lead): direct `analyze()` probes on synthetic JS shapes.

## Ledger

| ID | Sev | Area | Issue description | Issue (evidence) | State | Fix commit |
|---|---|---|---|---|---|---|
| JA-001 | P1 | store wiring | `applyJsFileLevelSameFileRebind` was built, measured and NEVER CALLED — the whole file-level (source_symbol_id NULL) JS wrong-binding population (measured 19,336 of 20,023 wrong; 12,704 fixable) was invisible to the wired `applyJsSameFilePreference`, whose SELECT joins `brain_symbol ss ON ss.id = r.source_symbol_id` | `src/ast/js-file-level-same-file-rebind.ts:106` exported; zero import sites (`grep -rn js-file-level-same-file-rebind src/ script/` before fix → 0); contrast `js-import-provable-rebind` wired at `parallel-indexer.ts:14576`, `js-same-file-preference.ts` wired at `:14584`. Reconciliation §3.5 documents the population; §6 says unposted | FIXED | (this commit) |
| JA-002 | P2 | core analyzer | Named class expression heritage emits a dangling source: `const Named = class Inner extends Base {}` emits `extends Inner -> Base` while the symbol table has only `Named:constant` (no symbol named `Inner`); the fixture's own rationale says "the expression's own name wins over the const binding", contradicting X11 (binding is identity) and containerOwnerName; the sibling `contains`/member-owner use the binding | probe: `.tmp-probe/clexp2.js` → `SYMBOLS: Named:constant, go:method@Named` + `REL extends Inner -> Base`; code `real-javascript-analyzer.ts:1553` `const ownName = node.childForFieldName("name")?.text ?? bindingNameAbove(node)`; `containerOwnerName` uses `bindingNameAbove` (line 815). Fixture `class-expression-heritage.expectation.json` pins the inconsistent form | OPEN | — |
| JA-003 | P2 | core analyzer | `this` calls inside class EXPRESSIONS receive no `metadata.owner` and are withdrawn as `receiver-not-typable`, so `this.m()` inside `const K = class { m(){} run(){ this.m() } }` is never resolved to the class's own members even though the analyzer already publishes members with `ownerName=K` and the store resolves `this.` by its own class owner (source_owner) when the row carries no `javascriptUnresolvedReceiver` marker | probe `.tmp-probe/ce-this.js` → `calls init -> render {"javascriptUnresolvedReceiver":true}`; `enclosingThisClass` (line 3488) only accepts `class_declaration` and returns null for `class expression`; comment cites "class expression names no class-like symbol" but members DO carry `ownerName` = binding (X11) and store `this.` channel uses source owner | OPEN | — |
| JA-004 | P2 | core analyzer | JSX member-tag components (`<Foo.Bar/>`, `<A.B.C/>`) emit NO `renders` row — the JS analyzer reads only `opening.namedChild(0)` when its type is `identifier`; the same construct emits `uses` chain rows instead. The TypeScript twin (comment at `real-typescript-analyzer.ts:10033`: `Foo.Bar via nested_identifier`) intends to cover member tags, but on tree-sitter-typescript 0.25.9 the TSX grammar leaves `<Foo.Bar/>` inside an ERROR node with `nested_identifier` | probe `.tmp-probe/jsx.js` → no renders row for `<Foo.Bar/>`; `real-javascript-analyzer.ts:3850` requires `identifier.type === "identifier"`; TS probe emitted no renders either (tsx fixture was inside a function body where the ts grammar errored). Compare JS fixture `jsx-usage.js` only covers simple identifiers | OPEN | — |
| JA-005 | P3 | hygiene | `src/ast/premerge-js-analyzer.ts` (5,855 lines, class `RealJavaScriptAnalyzerPreMerge`) is dead code: no import sites anywhere (only a comment reference in `real-graphql-analyzer.ts`), not in tsup entries; it has drifted from `real-javascript-analyzer.ts` by ~495 diff lines (missing `jsLiteralReceiverBase` etc.) and could mislead a reader | `grep -rn "premerge-js-analyzer" src/ script/ tsup.config.ts` → 1 comment; `diff real-javascript-analyzer.ts premerge-js-analyzer.ts` → 495 lines of drift | OPEN | — |
| JA-006 | P3 | docs truth | `docs/analyzers/javascript.md` "Open findings" still describes the arbiter's `declaredKind` gap and claims a 12/14 emitted ontology while `script/m14/spec/javascript-completeness.json` lists `implements` excluded then re-added via JSDoc; doc counts are stale against current code (e.g. `calls` table says `ownerEvidence ∈ {new, assignment, this, jsdoc}` — code now also has `class-static`, `this-alias`, `cast`) | `docs/analyzers/javascript.md` calls row vs `real-javascript-analyzer.ts:34` header listing 6 evidence kinds | OPEN | — |

## Verified-clean (checked, no defect found)
- `super.m()`: emitted with `javascriptUnresolvedReceiver: true` by the analyzer (waiting for store), which is correct because the store's `super.` channel resolves it by source owner (`member-owner-resolution.ts:933`) before/independent of the JS withdrawal; both JS withdrawal and the super channel operate in `resolveMemberTargetsByOwner` and the super resolver runs after the set-based withdrawal. Probe verified emission.
- `this.m()` inside class declaration gets `metadata.owner` + `ownerEvidence:this`; `this-alias` (`const self = this`), `class-static` (`Base.s()`), `jsdoc` `@type` and constructor-param `this.dep = dep`, `assignment` (`w = new W()`), `new` (`new Foo().bar()`) all probe-resolved.
- ESM/CJS export surface: `module.exports = function`, `exports.x =`, `module.exports = { baz, qux(){} }`, deep `module.exports.bar` all emit exports with forms; re-exports `export { a as b } from` emit per-member rows with `isReExport`.
- `mixes_in` heritage call-shaped, decorates, overrides (method/accessor), contains, `#private` fields/methods, optional chaining and destructuring probes behave as the doc states.
- store `applyJsImportProvableRebind` and `applyJsSameFilePreference` are wired (after fixing JA-001 all three JS passes are wired).

## Fix log
- **JA-001** — wired `applyJsFileLevelSameFileRebind` into `runPostProcessing` immediately after `applyJsSameFilePreference` (`src/ast/parallel-indexer.ts`: import + call with result logging, catch-wrapped like siblings). `npx tsc --noEmit` 0; `bun run script/m14/run-fixtures.ts --lang javascript` 110 pass / 0 fail; mini end-to-end index of a 2-file JS project runs the pass without error (log line gated on `rebound > 0`).
