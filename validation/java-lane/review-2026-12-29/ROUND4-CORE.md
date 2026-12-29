# Round-4 Java core review (wave 4) — 2026-12-29

**Reviewer:** `java-deep-core` (work committed under the lane) · **Lead:** integrated and verified.
**Scope:** `src/ast/real-java-analyzer.ts` + Java store passes — the unresolved / absent /
ambiguous populations, all relationship types, and symbols.

> **Honest status note:** the core reviewer was interrupted repeatedly by provider errors
> (403/499/502) after committing its two fixes and its fixtures. It never wrote its own closing
> report. This report is reconstructed from the committed diff and the lead's probes and
> measurements; everything below is either a committed change (hash given) or a lead measurement.

## Findings

| ID | Sev | Area | Issue | Evidence | State |
|---|---|---|---|---|---|
| JAVA-W4-C-001 | P1 | receiver typing / owner channel | The largest unresolved class was the library-typed receiver: `Text f; f.getText()` with `import org.eclipse.swt.widgets.Text` — the analyzer published `owner: "Text"` and the import, but no claim, so the row stayed NULL. The live `receiverImport` claim kind (JS/Python) was never emitted by Java. | 600-file sample: **3,366 of 7,335** owner-bearing unresolved rows are claimable (45.9%) — ownerAbsent 2,705 · noMember 384 · chainAmbiguous 147 · ownerAmbiguous 130. | **FIXED** `3115454ea` — `attachJavaReceiverImportClaims`: emits `metadata.receiverImport = { specifier, binding }` (+ flat mirrors) on `calls` (dotted expression) and `uses` (field access) rows whose owner is a single-type-imported external type, and `importedBindings`/`module` on the matching import edge. Guards: complete project index, import path not project code (prefix test for nested types), file does not declare the name, plain target ≠ owner. Fixtures `recvimportproject/ReceiverImportClaim`, `Own`, `Holder` (positive + 3 negatives). Gate classifies the claim as `bindingVerified` (bindOK, never resolved). |
| JAVA-W4-C-002 | P3 | receiver typing | Nested `Outer.Inner i = new Outer.Inner(); i.go()` got no owner because dotted owners are dropped. | probe `core-wave3-probe.ts` (wave 3) / nested probe | **FIXED** `1f763b7e8` — `javaNestedOwnerLeaf`: resolves a dotted owner to its simple leaf only when the OWNER's declaration is in this file, the written qualifier chain matches the enclosing type scopes, and the leaf is unique in-file; otherwise the old drop behaviour is kept. |
| JAVA-W4-C-003 | P2 | receiver typing / semantics | A receiver whose type is an imported EXTERNAL name was bound by the owner channel to a same-named PROJECT class (`import org.eclipse.swt.widgets.Text` + project `org.use.Text` → call bound to `org.use.Text:getText`). JLS 6.4.1: a single-type import shadows a type of the same simple name. | probe `.tmp-java-w4/recv-probe.mts`: before `target_symbol_id = org.use.Text:getText`; after NULL. | **FIXED** `eaab94f09` (lead) — owner channel declines rows carrying `receiverImport`; gate mirror returns declined/ownerAbsent. |
| JAVA-W4-C-004 | P2 | store alignment | The store did not know `receiverImport`: it left the row `target_basis='unresolved'` while the gate classified the claim `bindingVerified`. | probe: before `target_basis=unresolved`; after `external`. | **FIXED** `0fe3e4eeb` (lead) — P02 `refused-external-claim` and `declared-external-import` treat `receiverImport` like `importedBinding`. |
| JAVA-W4-C-005 | — | ambiguous / unresolved | Remaining top unresolved classes are the library-typed owner rows without an import (implicit `java.lang` owner: 1,077 of 4,951 unresolved owner rows on a 600-file sample — `StringBuilder` 549, `String` 383, `Class` 51), the `super`/`this` constructor-invocation keyword targets (4,941), and genuine name collisions. | after-arm dump | **OPEN** — see the wave-4 ledger's remaining items. |

## Verification (lead, after the core commits)

- `npx tsc --noEmit -p tsconfig.json` → exit 0
- `bun run script/m14/run-fixtures.ts --lang java` → **128/128** pass (was 125; 3 receiver-import fixtures added)
- wave-4 whole-population after-arm: resolved **663,891 → 702,030** (+38,139) · unresolved **140,142 →
  98,718** · bindOK **2,780 → 54,359** · extOK 565,377 → 553,589 · edges unchanged 1,539,312.
  The outcome diff over the same row keys shows only two transitions: `unresolved → bindingVerified`
  39,295 and `externalVerified → bindingVerified` 11,514 (JVM-library receiver calls now covered by
  the more specific `receiverImport` claim) — no row moved to a worse outcome.
