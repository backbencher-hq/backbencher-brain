# Java analyzer — WAVE-5 ledger (2026-12-31)

**Branch:** `java-wave5-2026-12-31` · **Worktree:** `.agents/worktrees/java-wave5-2026-12-31`
**Base:** `main` at `3eedca9df` (after the wave-4 merge `b7a4c97d5` and the 0.3.2 release).

Previous ledgers (in main): `review-2026-12-26/JAVA-REVIEW-LEDGER.md` (r1),
`review-2026-12-26/JAVA-ROUND2-LEDGER.md` (r2), `review-2026-12-28/JAVA-WAVE3-LEDGER.md` (w3),
`review-2026-12-29/JAVA-WAVE4-LEDGER.md` (w4, with ROUND4-CORE.md + ROUND4-XLANG.md).

**Mission of this wave (from the 2026-12-31 state-of-the-lane report):**
1. Model in the gate what the STORE already classifies — `applyJavaExternalDeclaration`
   (import_declaration_mention references ~41.6k + dotted imports ~5.9k) and the keyword-receiver
   refusal (`super`/`this` calls ~4.9k) — so the reported unresolved reflects production.
2. Close the remaining analyzer gaps: project-declared single-imported owners (~10% of owner calls),
   `@GetMapping({"/a","/b"})` array values (X-08), `@HttpExchange`/`@GetExchange` coverage (X-14).
3. Decide/implement the wildcard-import owner class (~43% of owner calls) from the shared contract
   side: a JDK type table or a namespace-import claim — only with evidence, never a guess.
4. Cross-language: JVM dotted imports new-plane fact (X-11), schema↔http implementer join (X-13).
5. Fresh whole-population arm after the java.lang claim (C-006) — measure its real effect.

## Baseline (measured at wave start, 2026-12-31)

- Java fixtures **128/128** · `tsc --noEmit` exit 0.
- Whole-population arm `.tmp-java-w5/arm-before.txt` — started at wave open; numbers below.
- Prior wave-4 after-arm (2026-12-29, before the java.lang claim): edges 1,539,312 · resolved
  702,030 · ambiguous 130,616 · unresolved 98,718 · extOK 553,589 · bindOK 54,359.

## Verification gates

```
bun run script/m14/run-fixtures.ts --lang java
npx tsc --noEmit -p tsconfig.json
npx tsx script/xl/verify-bridge-contract.mts
npx tsx script/xl/verify-bridge-langs.mts
npx tsx script/xl/verify-bridge-broker.mts
npx tsx script/xl/verify-bridge-schema.mts
npx tsx script/xl/verify-graph-bridges.mts
npx tsx script/xl/verify-bridge-flow.mts
npx tsx script/xl/verify-resolution-fixes.mts
npx tsx script/xl/verify-xl-admission.ts
npx tsx validation/cross-language-fixtures/routes/verify.mts
npx tsx script/java-lane/guard-import-precedence.ts
npx tsx script/java-lane/guard-static-receiver.ts
npx tsx script/java-lane/guard-c5-cross-file-receiver.ts
npx tsx script/tools/verify-regex-policy.ts
```


## W5-L-001 (lead, P1) — gate models the store's Java external-declaration pass (fixed)

**Finding.** The largest reported unresolved class was rows the STORE already declares external:
`applyJavaExternalDeclaration` (src/ast/java-external-declaration.ts) promotes an unbound Java row
to `target_basis='external'` when its own evidence proves the target names a dependency — an
import path outside the project's package/type space (`java-import-path-outside-project`) or a
primitive type keyword (`java-primitive-type-keyword`). The gate had no model of that pass, so
41,639 `references` (all dotted `import_declaration_mention` paths: `org.jkiss.code.NotNull`
4,156, `Nullable` 2,644, `org.jkiss.dbeaver.DBException` 1,959, …) and 5,861 dotted `imports`
(`org.eclipse.swt.widgets` 408, `org.mockito.Mockito.mock` 274, …) read `unresolved`.

**Fix `58c8f70a4`.** New `script/m14/java-store-external-channel.ts` mirrors the store rule from
the gate's OWN key space (never the store's rows): the project key space (name / qualified name /
leaf), the precise package/type declaration test (`isJavaProjectDeclared`: the target's OWN package
is one the project ships a class into, or a prefix is a project TYPE — so `com.google.common.truth`
under `com.google.common` is NOT project code), and the excluded by-design refusals (reserved
keyword receivers `super`/`this`/`X.super`, anonymous-class containers — those are not external
claims). `classifyEdge` gains a `storeExternalChannel` verdict (after the owner/importedFrom
channels, before the claims) returning `externalVerified` with `verifiedBy: "storeDeclaration"`;
`incoming-gate.ts` feeds the pools from the same symbol loop as the name key space and passes the
verdict; the gate discloses the count; three self-test control arms added.

**Verified.** 2-file corpora: `import org.thirdparty.Widget` + `import java.util.List` →
`store-external channel: 6 rows`, `TOTAL 12: resolved 3 · extOK 9 · unresolved 0`; wildcard
`import org.eclipse.swt.widgets.*` + static `import static org.mockito.Mockito.mock` →
`channel: 6`, `TOTAL 8: resolved 2 · extOK 6`; negative corpus (project-package import
`org.own.Widget` + `super.toString()` + `(int)` cast) → `channel: 0` (project key-space guard
holds; the by-design keyword/primitive rows are not mis-reported as external). Self-test PASS.

Early estimate of movement on the whole-population arm: the ~47.5k unresolved import-path rows
(the 41.6k mention references + 5.9k imports) become `extOK`. A fresh whole-population arm is
running (the box is heavily loaded; the first attempt timed out at 4000/11152).
