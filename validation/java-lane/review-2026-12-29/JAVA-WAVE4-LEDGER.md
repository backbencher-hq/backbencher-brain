# Java analyzer — WAVE-4 ledger (2026-12-29)

**Branch:** `java-wave4-2026-12-29` · **Worktree:** `.agents/worktrees/java-wave4-2026-12-29`
**Base:** `main` at `a6f924306` (after wave-3 merge `f2a3f2c30`).

Previous ledgers (all in main): `review-2026-12-26/JAVA-REVIEW-LEDGER.md` (round 1),
`review-2026-12-26/JAVA-ROUND2-LEDGER.md` (round 2), `review-2026-12-26/JAVA-WAVE3-LEDGER.md`
(wave 3). Reports: `ROUND2-CORE.md`, `ROUND2-XLANG.md`, `ROUND3-CORE.md`, `ROUND3-XLANG.md`.

**Mission of this wave:** work Java to as close to perfect as evidence allows — every relationship
type (`calls`/`uses`/`references`/`extends`/`implements`/`overrides`/`instantiates`/`imports`/
`exports`/`decorates`/`contains`), the unresolved / absent / unexplained / ambiguous populations,
and Java's cross-language relationships with every other language.

## Baseline (measured at wave start, 2026-12-29)

- Java fixtures **125/125** · `tsc --noEmit` exit 0.
- Whole-population arm (`.tmp-java-w4/arm-before.txt`) — in flight; numbers appended when it lands.

## Work items carried from wave 3 (open)

| ID | Sev | Area | Item | State |
|---|---|---|---|---|
| JAVA-W3-X-010 / R2-L-008 | P2 | xlang perf | bounded-path read narrowing — rejected as unsafe in wave 3 (withdrawal is endpoint-scoped); needs shared design | OPEN |
| JAVA-W3-X-006 | P2 | bridge facts | Java gRPC new-plane extraction — convention name-guess the contract refuses; needs generated-code binding or candidate fact | OPEN (design) |
| JAVA-W3-C-004 | P2 | receiver typing | library fluent chains have no safe analyzer owner (no JDK signature table) | OPEN (design) |
| JAVA-W3-C-005 | P3 | receiver typing | nested `Outer.Inner` receiver leaf when in-file unique | OPEN |
| JAVA-R-B-015 | P2 | xlang discovery | endpoint/model discovery wiring — shared decision | BLOCKED |

## New wave-4 items

_To be filled from the new arm dump and the two review tracks._

## Verification gates

```
bun run script/m14/run-fixtures.ts --lang java
npx tsc --noEmit -p tsconfig.json
npx tsx script/xl/verify-bridge-contract.mts
npx tsx script/xl/verify-bridge-langs.mts
npx tsx script/xl/verify-bridge-broker.mts
npx tsx script/xl/verify-bridge-schema.mts
npx tsx script/xl/verify-graph-bridges.mts
npx tsx script/xl/verify-resolution-fixes.mts
npx tsx script/xl/verify-xl-admission.ts
npx tsx validation/cross-language-fixtures/routes/verify.mts
npx tsx script/java-lane/guard-import-precedence.ts
npx tsx script/java-lane/guard-static-receiver.ts
npx tsx script/java-lane/guard-c5-cross-file-receiver.ts
npx tsx script/tools/verify-regex-policy.ts
```
