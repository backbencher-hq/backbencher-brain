# Round-4 Java core review (wave 4) — 2026-12-29

**Reviewer:** `java-deep-core` (work committed under the lane) · **Lead:** integrated and verified.
**Scope:** `src/ast/real-java-analyzer.ts` + Java store passes — the unresolved / absent /
ambiguous populations, all relationship types, and symbols.
**Probe:** `validation/java-lane/review-2026-12-29/probes/core-wave4-probe.ts` (C-001, C-002, C-006).

## Findings

| ID | Sev | Area | Issue | Evidence | State |
|---|---|---|---|---|---|
| JAVA-W4-C-001 | P1 | receiver typing / owner channel | The largest unresolved class was the library-typed receiver: `Text f; f.getText()` with `import org.eclipse.swt.widgets.Text` — the analyzer published `owner: "Text"` and the import, but no claim, so the row stayed NULL. The live `receiverImport` claim kind (JS/Python) was never emitted by Java. | 600-file sample: **3,366 of 7,335** owner-bearing unresolved rows are claimable (45.9%) — ownerAbsent 2,705 · noMember 384 · chainAmbiguous 147 · ownerAmbiguous 130. | **FIXED** `3115454ea` — `attachJavaReceiverImportClaims`: emits `metadata.receiverImport = { specifier, binding }` (+ flat mirrors) on `calls` (dotted expression) and `uses` (field access) rows whose owner is a single-type-imported external type, and `importedBindings`/`module` on the matching import edge. Guards: complete project index, import path not project code (prefix test for nested types), file does not declare the name, plain target ≠ owner. Fixtures `recvimportproject/ReceiverImportClaim`, `Own`, `Holder` (positive + 3 negatives). Gate classifies the claim as `bindingVerified` (bindOK, never resolved). |
| JAVA-W4-C-002 | P3 | receiver typing | Nested `Outer.Inner i = new Outer.Inner(); i.go()` got no owner because dotted owners are dropped. | probe `core-wave3-probe.ts` (wave 3) / nested probe `core-wave4-probe.ts` arm 4 | **FIXED** `1f763b7e8` — `javaNestedOwnerLeaf`: resolves a dotted owner to its simple leaf only when the OWNER's declaration is in this file, the written qualifier chain matches the enclosing type scopes, and the leaf is unique in-file; otherwise the old drop behaviour is kept. |
| JAVA-W4-C-003 | P2 | receiver typing / semantics | A receiver whose type is an imported EXTERNAL name was bound by the owner channel to a same-named PROJECT class (`import org.eclipse.swt.widgets.Text` + project `org.use.Text` → call bound to `org.use.Text:getText`). JLS 6.4.1: a single-type import shadows a type of the same simple name. | probe `.tmp-java-w4/recv-probe.mts`: before `target_symbol_id = org.use.Text:getText`; after NULL. | **FIXED** `eaab94f09` (lead) — owner channel declines rows carrying `receiverImport`; gate mirror returns declined/ownerAbsent. |
| JAVA-W4-C-004 | P2 | store alignment | The store did not know `receiverImport`: it left the row `target_basis='unresolved'` while the gate classified the claim `bindingVerified`. | probe: before `target_basis=unresolved`; after `external`. | **FIXED** `0fe3e4eeb` (lead) — P02 `refused-external-claim` and `declared-external-import` treat `receiverImport` like `importedBinding`. |
| JAVA-W4-C-005 | — | ambiguous / unresolved | Remaining top unresolved classes are the library-typed owner rows without an import (implicit `java.lang` owner: 1,077 of 4,951 unresolved owner rows on a 600-file sample — `StringBuilder` 549, `String` 383, `Class` 51), the `super`/`this` constructor-invocation keyword targets (4,941), and genuine name collisions. | after-arm dump | **SUPERSEDED for the java.lang half by C-006**; the `super`/`this` half is analysed in C-007 (not a defect); genuine name collisions are C-010. |
| JAVA-W4-C-006 | P2 | receiver typing / implicit `java.lang` (JLS 7.3) | `StringBuilder sb; sb.append(...)`, `String s; s.length()` etc. — the owner is a `java.lang` type, which is **implicitly imported into every compilation unit**, so there is NO `import` edge for the `importsByFile` evidence `attachJavaReceiverImportClaims` (C-001) relies on. The claim was therefore never emitted for this 21.8–23.8% slice of the remaining owner-bearing unresolved rows. | 500-file sample of the after-arm (`.tmp-java-w4/core-javalang-probe.ts`): 5,253 owner-bearing unresolved rows, 1,249 with a `java.lang` owner (23.8%) — `StringBuilder` 554 · `String` 396 · `Object` 98 · `Class` 84 · `Number` 78 · `Throwable` 18; lead's 600-file sample: 1,077 of 4,951 (21.8%). No import edge exists (probe: `imports` list is empty for `StringBuilder`/`String`). | **FIXED (emission)** `089dd54c2` — `attachJavaReceiverImportClaims` also claims a receiver whose owner is in the closed `JAVA_LANG_TYPES` vocabulary with the synthesised specifier `java.lang.<Owner>`, under the same fail-closed guards (complete index, no single-type import of the name, the file declares no type of the name — a file-local `class StringBuilder` shadows java.lang and is REFUSED (JLS 6.4.1), the COMPLETE project index declares no type of that name, no project type prefix, plain leaf ≠ owner). Fixture `recvimportproject/ReceiverImportClaim`: `String label; label.length()` → `receiverImport {specifier:"java.lang.String",binding:"String"}`; negative: nested `class StringBuilder` shadows it → no claim. **LEAD ACTION REQUIRED:** the gate verifier `verifyImportedBindingClaim` (`script/m14/incoming-rule.ts`) must accept `specifier === "java.lang." + binding` as implicitly imported (JLS 7.3); without that the emitted claim reads `bindingRefuted` / `bindFAIL` (measured on a clojure repo arm: 618 calls + 1 uses `bindingRefuted`, no move to bindOK). |
| JAVA-W4-C-007 | P3 | calls / constructor delegation | Explicit `super(...)`/`this(...)` constructor invocations emit `calls` with the keyword target (`super` 4,151 · `this` 790 = 4,941 unresolved rows, `relationshipType:"constructor_invocation"`, conf 1.0). They are NOT a lane defect: the store pass `applyJavaExternalDeclaration` classifies them `by_design` (`bindingPolicy:"refused-java-keyword-receiver"`, `reasonCode:"java-reserved-keyword-receiver"` — probe `core-ctor-measure` + `java-external-declaration.ts`), the `ctor-delegation` fixture pins the keyword target, and the store never leaves them NULL. Resolving `super(...)` to the parent constructor is not possible in-file for 99.7% of rows: the parent class is declared in another file for 3,766 of 4,151 `super` rows (in-file 12, 4 with a matching arity after the argument count; 373 no parent clause). | `core-ctor-measure.ts` over the after-arm: super 4,151 (parent in-file 12 · out 3,766 · none 373), this 790 (enclosing class in-file 790). | **NO CHANGE** — keep the structural keyword edge; the gate reads them unresolved only because it does not model `applyJavaExternalDeclaration`'s `by_design` classification (a gate-vs-store measurement split, not a lane gap). |
| JAVA-W4-C-008 | P3 | instantiates / nested type spelling | `instantiates` targets a nested type with its written qualified spelling (`Format.Builder`, `OutputPointer.Int32`, `APersistentVector.Seq` …) — 652 of the 857 unresolved `instantiates` rows are dotted; a dotted target matches no `brain_symbol.name` (the nested symbol's name is the leaf), so the store falls back to the leaf (`resolveTargetStmt.get(targetName) ?? get(targetLeaf)`). The gate does not model that leaf fallback, so these read `unresolved` in the gate while the store binds them by leaf (which can bind a same-named declaration in another file — a pre-existing store strategy, not this lane's change). | after-arm: dotted unresolved `instantiates` 652 (`Format.Builder` 30 · `OutputPointer.Int32` 16 · `APersistentVector.Seq` 5 …); `extends` 73 · `implements` 77 · `decorates` 121 dotted. | **OPEN (report only)** — the analyzer-side fix would be to emit the nested instantiated type's simple leaf like `javaNestedOwnerLeaf` does for receivers (C-002), but the dotted target is pinned for `type-endpoint-base-names` (`Red.Yellow`, `Map.Entry`) and the store/gate leaf fallback already handles it; left for the lead's gate decision. |
| JAVA-W4-C-009 | P3 | imports / static-member imports | 612 of the 5,861 unresolved `imports` rows end in a capitalised leaf (`org.mockito.Mockito.mock` 274, `org.mockito.Mockito.when` 240, `org.junit.Assert.assertEquals` 224 …) — these are `import static` member paths. The gate's inferred `importPath` claim requires a dotted path with a **capitalised** leaf, so these are classified unresolved by the gate; the store's `applyJavaExternalDeclaration` claims the import path (`java-import-path-outside-project`) when the project does not own the package. | after-arm `imports` unresolved 5,861 = 5,249 lowercase-leaf (package wildcards) + 612 capitalised-leaf (static member). | **NO LANE CHANGE** — the store pass already claims them; the gate's `DOTTED_MODULE_TYPE` narrowing is a measurement choice the lead owns. |
| JAVA-W4-C-010 | — | ambiguous | Top ambiguous targets are genuine duplicate class names across the 19-repo corpus (`Log`, `DBCException`, `Vertex`, `String`, `DBNNode`, …) and the `importedFrom`-resolvable ones (`OutputType` etc.) are a gate modelling gap the lead fixed in `5a2aef5e3` (`r1-imported-from` channel). None is analyzer-caused. | after-arm `references ambBoth` 31,450; `calls ambBoth` 12,106 (all owner-less library chains, the C-005 library-receiver class). | **NO LANE CHANGE** (gate channel landed by the lead). |

## What the remaining unresolved calls are (after-arm, for the lead's accounting)

After C-001 the after-arm shows `calls unresolved` 48,867: owner-bearing 43,926 by the owner channel
(`ownerAbsent` 29,028 · `chainAmbiguous` 5,396 · `noMember` 5,178 · `ownerAmbiguous` 4,324) + 4,941
owner-less keyword rows (`super` 4,151 · `this` 790, C-007). Of the owner-bearing remainder, a 415-file
sample found 531 rows (11.8%) whose owner is a single-type-imported NON-`java.lang` external type and
carries no `receiverImport`; of those, **522 are PROJECT-DECLARED types** whose simple name appears in the
repo's `.java` file set (`CustomSashForm`, `DatabaseNavigatorTree`, `JDBCPreparedStatement` …) — the
fail-closed refusal is correct (the owner channel resolves those) — and only **9** are a genuinely external
single-imported owner still unclaimed (`ScriptsExportWizardPage.java:72 isDisposed` owner `Text` — the same
edge also carries a `bindingVerified` row, so it is a duplicate-emission leftover of the gate's per-origin
shape, not a missing claim; plus nested-type imports like `AssociationPart.CircleDecoration`, which the
prefix test refuses by design). The bulk of the rest is owners with **no import at all** in the file
(project classes from the same file, or the ambiguous project types `Symbol`, `Frame`, `GeneratorAdapter`
the owner channel declines), and the wildcard-import owner path measured 0 of 200 files.

## Verification

- `npx tsc --noEmit -p tsconfig.json` → exit 0 (after every commit)
- `bun run script/m14/run-fixtures.ts --lang java` → **128/128** pass (suite unchanged after C-006: the new
  `java.lang` positives/negatives are inside the existing `recvimportproject/ReceiverImportClaim` fixture)
- `npx tsx script/tools/verify-regex-policy.ts` → PASS (0 new)
- C-001 after-arm (lead): resolved **663,891 → 702,030** (+38,139) · unresolved **140,142 → 98,718** ·
  bindOK **2,780 → 54,359** · extOK 565,377 → 553,589 · edges unchanged 1,539,312. Only two transitions:
  `unresolved → bindingVerified` 39,295 and `externalVerified → bindingVerified` 11,514 — no row moved to a
  worse outcome.
- C-006 local check (clojure repo arm before/after the java.lang emission): `calls unresolved` 1,495 → 1,065,
  `calls externalVerified` 810 → 742, and **`calls bindingRefuted` 0 → 618** — the emitted `java.lang.<Owner>`
  claim is `bindingRefuted` until the verifier accepts the implicit import (the shared-file action above).

## Commits (this lane, wave 4)

- `3115454ea` — JAVA-W4-C-001 receiver-position import claim (`receiverImport` + `importedBindings` evidence; all four owner-channel decline reasons).
- `1f763b7e8` — JAVA-W4-C-002 in-file nested `Outer.Inner` receiver resolves to its simple owner leaf.
- `089dd54c2` — JAVA-W4-C-006 implicit `java.lang` receiver-import claim (JLS 7.3; specifier `java.lang.<Owner>`, file-declared shadow refused).
- Probe `validation/java-lane/review-2026-12-29/probes/core-wave4-probe.ts` (4 arms: C-001, C-006 positive, C-006 shadow negative, C-002).

## Shared-file asks for the lead

1. **C-006 verifier** — `verifyImportedBindingClaim` in `script/m14/incoming-rule.ts`: treat
   `claim.specifier === "java.lang." + claim.binding` as implicitly imported (JLS 7.3) when the file has no
   single-type import that shadows the name; and the gate's `importsByFile` evidence map needs no row for it.
2. **C-008 / C-009 gate modelling** (optional) — leaf fallback for dotted type targets and the capitalised-leaf
   `importPath` narrowing are measurement choices for the gate, matching what the store already does.
