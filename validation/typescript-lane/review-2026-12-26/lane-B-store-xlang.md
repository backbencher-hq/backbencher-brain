# TS review pass B — store, cross-language, verify

Date: 2026-12-26. Mode: read-only review, verified against current code at HEAD 96cae558a.

| ID | Sev | Area | Description | Evidence | Suggested verification |
|---|---|---|---|---|---|
| TS-B-001 | P1 | store wiring | `applyTypeScriptAliasRebind` and `applyTypeScriptFieldAccessRestore` are only called from `script/apply-guards.ts`; `parallel-indexer.ts` never imports/calls them, so an ordinary `bb index` leaves alias-rebound and refused same-file field-access rows unrepaired | `grep applyTypeScriptAliasRebind src/ast/parallel-indexer.ts` = 0 hits at HEAD; ledger TS-R-001 | wired into runPostProcessing: alias before lib externals; field-access restore after gates; rerun fixtures + idempotence |
| TS-B-002 | P1 | super guard | `super-self-binding-refusal.ts` RECEIVER_EVIDENCE had kotlin/java only; TS `super.*` self-edges (1,884 in the reconciled store) were never scanned, even though the analyzer records `calleeExpression: "super.x"` | `RECEIVER_EVIDENCE` table lines 66-82; probe super.ts showed `calls:dispose->dispose` with `calleeExpression: "super.dispose"` | added typescript/tsx rows (`calleeExpression LIKE 'super.%'`); synthetic DB test shows self-edge withdrawn and parent dispatch kept |
| TS-B-003 | P1 | correctness | Alias pass binds module-level only now; re-measure criterion 7 needs the store run | `typescript-alias-rebind.ts:280-300`; reconciliation §4.4/4.5 | run verifier on rebuilt store (store not present in worktree) |
| TS-B-004 | P2 | cross-language | TS HTTP route/handler linking exists for express/fetch/axios in cross-language-bridges hosts lists; `tsx`/`jsx` are not in the express route host list (`hosts: ["javascript", "typescript"]` only) so a `.tsx` file declaring an express route is not linked | `cross-language-bridges.ts:991` hosts array | confirm whether tsx can declare express routes; add tsx/jsx if so |
| TS-B-005 | P3 | verify | docs/analyzers/typescript.md says `calls` filters `super`; the analyzer actually lets `super.x()` produce a `calls` row with unresolved receiver (store marks it) | `isTypeScriptBuiltinCall` only checks leaf `super` (calleeLeafName returns property `x` not `super`); probe super.ts emitted `calls dispose->dispose` | docs claim vs behavior: either withdraw edge or correct docs |
| TS-B-006 | P3 | verify | Two cross-language host lists in cross-language-bridges omit `tsx` while `mts`/`cts` are mapped to typescript at line 118-121 | cross-language-bridges.ts:118-121 vs 991/1004 | check every host list includes tsx where typescript is listed |
| TS-B-007 | P2 | docs | docs/analyzers/typescript.md "Regex inventory 0" claims 12 scan targets; verify still true at HEAD | run `bun run script/m14/ts-no-regex-count.ts` | run the count |

Baseline verified: `bun run script/m14/run-fixtures.ts --lang typescript` → 130 pass / 0 fail; `npx tsc --noEmit` clean after edits.
